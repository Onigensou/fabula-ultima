/**
 * Derived-Status Reactor — generalizes crisis-reactor.js to DATA-AUTHORED rules
 * of the form "while <when> → grant status <grant>". Two-pronged supervision:
 *
 *   A) settle-loop reactor  — in-combat, fires on resource/status ledger events
 *      (registerBuiltinReactor) + a conflict_start sweep.
 *   B) updateActor/updateItem/AE safety net — BD-INDEPENDENT standing hooks, so
 *      manual HP/status edits, out-of-combat changes, and non-combatants all
 *      reconcile (the gap Crisis has today; see docs/derived-status-reactor.md).
 *
 * Reconcile is idempotent + non-stacking: the reactor owns at most ONE tagged
 * instance of each derived status per actor, never clobbers an independently
 * applied copy, and refcounts the providing rules in `byRules`.
 *
 * Phase 1: authored rules only (Crisis stays on crisis-reactor). Migration of
 * Crisis onto a `core-crisis` rule is Phase 2 (spec §7).
 */
import { log, warn } from "./logger.js";
import { crisisThreshold, announceCrisisTransition } from "./crisis-reactor.js";
import { deleteEffectsOnce } from "../shared/ae-delete-once.js";

const FLAG_NS = "fabula-ultima-companion";

// Engine-seeded built-in rules — applied to EVERY actor (no carrier AE, no equip
// gate). Phase 2: Crisis migrates here so its reconcile ALSO runs through Prong B
// (manual HP edits / out of combat / non-combatants) — the coverage crisis-reactor
// lacked. Built-in rules use a JS `predicate(actor)` (vs authored rules' `when`
// formula) and may name an explicit `grantTemplateUuid` (Crisis isn't in a hub).
const CRISIS_TEMPLATE_UUID = "Item.0gIBYzSpjdXS6f25.ActiveEffect.4ldx00srGNv5AJBr";
const BUILTIN_RULES = [{
  ruleKey: "core-crisis",
  grant: "Crisis",
  grantTemplateUuid: CRISIS_TEMPLATE_UUID,
  extraFlags: { bdCrisis: true },   // so isCrisisAE / aeWhen("Crisis") gates recognise it
  predicate: (actor) => {
    const cur = Number(actor?.system?.props?.current_hp);
    const t = crisisThreshold(actor);
    return Number.isFinite(cur) && t != null && cur <= t;
  },
}];

// ── rule collection ──────────────────────────────────────────────────────────
// Rules live in `flags[NS].deriveStatus` on an AE — on the actor directly, or on
// an item (equip-gated by the carrier item's isEquipped when requireEquipped).
// Scanning item.effects directly (not appliedEffects) so a flag-only carrier AE
// with no `changes` is still found.
function collectRules(actor) {
  const rules = [];
  const consider = (e, carrierItem) => {
    if (!e || e.disabled) return;
    const spec = e.flags?.[FLAG_NS]?.deriveStatus;
    if (!spec) return;
    for (const r of (Array.isArray(spec) ? spec : [spec])) {
      if (!r?.when || !r?.grant) continue;
      const requireEquipped = r.requireEquipped !== false; // default true
      if (requireEquipped && carrierItem && !carrierItem.system?.props?.isEquipped) continue;
      rules.push({
        when: String(r.when),
        grant: String(r.grant),
        ruleKey: String(r.ruleKey || `${e.id}:${r.grant}`),
      });
    }
  };
  for (const e of (actor?.effects?.contents ?? [])) consider(e, null);
  for (const it of (actor?.items ?? [])) for (const e of it.effects) consider(e, it);
  for (const b of BUILTIN_RULES) rules.push({ ...b });   // engine-seeded, always
  return rules;
}

// ── canonical status template (activeEffectContainer hubs — Buff/Debuff) ─────
function findHubTemplate(name) {
  const want = String(name).trim().toLowerCase();
  for (const it of (game.items ?? [])) {
    if (it.type !== "activeEffectContainer") continue;
    for (const e of it.effects) if (String(e.name).trim().toLowerCase() === want) return e;
  }
  return null;
}

async function buildStatusData(status, byRules, opts = {}) {
  let tpl = null;
  if (opts.templateUuid) { try { tpl = await fromUuid(opts.templateUuid); } catch { /* fall through */ } }
  if (!tpl) tpl = findHubTemplate(status);
  if (!tpl) { warn(`derived-status: no template for "${status}" (hub or ${opts.templateUuid ?? "—"})`); return null; }
  const data = tpl.toObject();
  delete data._id;
  data.origin = tpl.uuid;
  data.transfer = false;
  data.disabled = false;
  data.duration = {};                                  // indefinite — reconcile owns lifetime
  data.flags = data.flags ?? {};
  data.flags[FLAG_NS] = {
    ...(data.flags[FLAG_NS] ?? {}),
    ...(opts.extraFlags ?? {}),
    derivedStatus: { forStatus: status, byRules: [...byRules] },
  };
  return data;
}

function isStatusAe(e, status) {
  return String(e?.name ?? "").trim().toLowerCase() === String(status).trim().toLowerCase();
}
function isDerived(e) { return !!e?.flags?.[FLAG_NS]?.derivedStatus?.forStatus; }

// ── reconcile ONE actor ──────────────────────────────────────────────────────
// Per-actor serialization: Prong A (settle) and Prong B (hooks) can both fire on
// the same event; without this, two overlapping reconciles race (double-apply /
// stale-id delete). A busy actor's caller awaits the in-flight run, then re-runs
// once (idempotent → no-op if nothing changed meanwhile).
const _chain = new Map();   // actorId -> tail Promise (serialize per actor)
export async function evaluateDerivedStatuses(actor) {
  if (!actor?.id) return { changed: false, events: [] };
  const prev = _chain.get(actor.id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => _reconcile(actor));
  _chain.set(actor.id, next);
  try { return await next; }
  finally { if (_chain.get(actor.id) === next) _chain.delete(actor.id); }
}

// CASCADE FIXPOINT — a rule whose condition reads a status that ANOTHER rule
// derives (core-crisis's "Crisis" vs King Gorger's "grant Flying while
// AE_COUNT_CRISIS == 0"; Jetpack's "Flying -> Swift" when that Flying is itself
// derived) cannot settle in one pass: every rule is evaluated against the
// snapshot taken at the TOP of the pass, and the writes land after it. The
// safety-net hook cannot rescue it either — onAeChange deliberately ignores our
// own derived writes (loop guard), so the dependent rule stayed exactly one
// event behind: in Crisis he was still Flying, and healing out of Crisis
// grounded him. Measured 2026-09-22.
//
// So re-run until nothing changes. Each pass re-reads actor.effects and rebuilds
// the resolver, so pass N+1 sees pass N's writes. Bounded: two rules that each
// undo the other would otherwise spin forever — the cap turns that authoring
// error into one warning instead of a hang.
const MAX_RECONCILE_PASSES = 6;

// Net the per-pass events into what actually HAPPENED across the whole reconcile.
// A cascade routinely applies a status in pass 1 and removes it in pass 2 (pass 1
// still sees "no Crisis", so it grants Flying; pass 2 sees the Crisis it just
// applied and withdraws it). Reporting that pair would emit
// creature_status_applied + creature_loses_status for a status nobody ever kept —
// and those two triggers are LEDGER_FAMILY, i.e. fanned out OBSERVER-AWARE to
// every combatant, so a single unfiltered listener anywhere in the world would
// react to a status that never existed. Only the net transition is real.
// Per status the passes alternate (you cannot apply what is already there), so
// the state it STARTED in is readable from the first event and the state it
// ENDED in from the last: a first "removed" means it was present before this
// reconcile began, a last "applied" means it is present now. Emit only when
// those differ — a status applied in pass 1 and withdrawn in pass 2 began absent
// and ended absent, so nothing happened and nothing should be announced.
function netEvents(events) {
  const first = new Map(), last = new Map();
  for (const [status, dir] of events) {
    if (!first.has(status)) first.set(status, dir);
    last.set(status, dir);
  }
  const out = [];
  for (const [status, lastDir] of last) {
    const startedPresent = first.get(status) === "removed";
    const endedPresent = lastDir === "applied";
    if (startedPresent !== endedPresent) out.push([status, lastDir]);
  }
  return out;
}

// A token actor whose token is gone (a Missile Fist that Detonated and was
// consumed, any summon despawned) can still be queued: the safety net hooks
// updateActor, the HP drop that killed it fires that hook, and the drain runs a
// microtask later, after the token was deleted. Writing a status onto it then
// throws "<token id> does not exist in the EmbeddedCollection collection" as a
// red toast (playtest 11-28). Nothing to reconcile on a creature that left.
function actorGone(actor) {
  if (!actor?.isToken) return false;
  const td = actor.token;
  if (!td?.id) return true;
  const scene = td.parent;
  return !scene?.tokens?.get?.(td.id);
}

async function _reconcile(actor) {
  if (!actor?.createEmbeddedDocuments) return { changed: false, events: [] };
  if (actorGone(actor)) return { changed: false, events: [] };
  let changed = false;
  const events = [];
  for (let pass = 1; pass <= MAX_RECONCILE_PASSES; pass++) {
    const r = await _reconcileOnce(actor);
    if (r.events?.length) events.push(...r.events);
    if (!r.changed) return { changed, events: netEvents(events) };
    changed = true;
  }
  // Exhausted the budget while still changing: the state is NOT settled (a deeper
  // legitimate chain would have converged well inside it), so two rules are
  // almost certainly undoing each other.
  warn(`derived-status: ${actor.name} still changing after ${MAX_RECONCILE_PASSES} passes — ` +
       "state may be unsettled; two rules are probably undoing each other (check their condition formulas)");
  return { changed, events: netEvents(events) };
}

async function _reconcileOnce(actor) {
  if (!actor?.createEmbeddedDocuments) return { changed: false, events: [] };
  const rules = collectRules(actor);
  const own = actor.effects?.contents ?? [];

  // status -> { wanted:Set(ruleKey), templateUuid, extraFlags }. Seed from every
  // status any rule grants PLUS any we already derived (so a removed carrier /
  // recovered HP gets cleaned up).
  const byStatus = new Map();
  const ensure = (s) => {
    if (!byStatus.has(s)) byStatus.set(s, { wanted: new Set(), templateUuid: null, extraFlags: null });
    return byStatus.get(s);
  };
  for (const r of rules) {
    const info = ensure(r.grant);
    if (r.grantTemplateUuid) info.templateUuid = r.grantTemplateUuid;
    if (r.extraFlags) info.extraFlags = { ...(info.extraFlags ?? {}), ...r.extraFlags };
  }
  for (const e of own) if (isDerived(e)) ensure(e.flags[FLAG_NS].derivedStatus.forStatus);

  // Evaluate conditions — predicate for built-ins, `when` formula for authored.
  const formulaRules = rules.filter((r) => !r.predicate && r.when);
  let evaluateFormula = null, resolver = null;
  if (formulaRules.length) {
    const sf = await import("./skill-formulas.js");
    evaluateFormula = sf.evaluateFormula;
    resolver = sf.buildSkillResolver({ actor });
  }
  for (const r of rules) {
    let ok = false;
    try {
      if (r.predicate) ok = !!r.predicate(actor);
      else if (r.when) ok = Number(evaluateFormula(r.when, resolver, 0)) > 0;
    } catch (e) { warn(`derived-status: rule "${r.ruleKey}" condition threw`, e); }
    if (ok) ensure(r.grant).wanted.add(r.ruleKey);
  }

  let changed = false;
  const events = [];
  // Decide for every status FIRST, then issue at most three document calls.
  // Each createEmbeddedDocuments / deleteEmbeddedDocuments / update is one full
  // parent re-derive (~0.5s on a 100-item PC), so doing them per-status inside
  // the loop made the cost linear in "how many statuses changed at once" — which
  // is exactly the multi-AE stutter players feel. Foundry batches N documents in
  // one operation for the price of one derive.
  //
  // Safe to decide against a single snapshot: each status only ever inspects AEs
  // matching THAT status, so no iteration can invalidate another's lookup.
  const list = actor.effects?.contents ?? [];
  const toCreate = [], toDelete = [], toUpdate = [];
  for (const [status, info] of byStatus) {
    const derived = list.find((e) => e.flags?.[FLAG_NS]?.derivedStatus?.forStatus === status);
    const independent = list.find((e) => isStatusAe(e, status) && !isDerived(e));
    const wantedBy = [...info.wanted];

    if (wantedBy.length) {
      if (independent) {
        // Real status already present from another source (incl. crisis-reactor's
        // own Crisis during the coexist phase) — never add a second; drop a stale dupe.
        if (derived) { toDelete.push(derived.id); changed = true; }
        continue;
      }
      if (!derived) {
        const data = await buildStatusData(status, wantedBy, { templateUuid: info.templateUuid, extraFlags: info.extraFlags });
        if (data) {
          toCreate.push(data);
          changed = true; events.push([status, "applied"]);
          log(`derived-status: applied "${status}" to ${actor.name} (by ${wantedBy.join(", ")})`);
        }
      } else {
        const cur = [...(derived.flags?.[FLAG_NS]?.derivedStatus?.byRules ?? [])].sort();
        if (JSON.stringify(cur) !== JSON.stringify([...wantedBy].sort())) {
          toUpdate.push({ _id: derived.id, [`flags.${FLAG_NS}.derivedStatus.byRules`]: wantedBy });
        }
      }
    } else if (derived) {
      toDelete.push(derived.id);
      changed = true; events.push([status, "removed"]);
      log(`derived-status: removed "${status}" from ${actor.name} (no rule satisfied)`);
    }
  }

  // Deletes before creates: a stale-dupe delete and a fresh create never target
  // the same status in one pass, but ordering this way keeps the icon row from
  // briefly showing two of anything.
  // Prong A, Prong B and crisis-reactor can all remove the same status in one
  // frame; deleteEffectsOnce sends each delete once (no "does not exist!" toast).
  // Re-checked here: buildStatusData / the formula import awaited, and the token
  // can be deleted in that gap.
  if (actorGone(actor)) return { changed: false, events: [] };
  if (toDelete.length) await deleteEffectsOnce(actor, toDelete);
  if (toCreate.length) await actor.createEmbeddedDocuments("ActiveEffect", toCreate);
  if (toUpdate.length) await actor.updateEmbeddedDocuments("ActiveEffect", toUpdate);
  return { changed, events };
}

// ── Prong A — settle-loop reactor + conflict_start sweep ─────────────────────
function queueStatusEvent(director, actor, status, direction, srcPayload) {
  if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
  const tokenUuid = srcPayload?.subjectTokenUuid ?? srcPayload?.sourceTokenUuid ?? null;
  // Crisis has a second announcer (crisis-reactor). Both go through its
  // announced-state record so the ledger carries each transition exactly once.
  if (status === "Crisis") { announceCrisisTransition(director, actor, tokenUuid, direction); return; }
  director.ctx._postResolveTriggers.push({
    casterActor: actor,
    trigger: direction === "applied" ? "creature_status_applied" : "creature_loses_status",
    payload: {
      status, direction,
      statusTags: [],   // vocabulary parity with apply_ae / remove_ae (STATUS_HAS_TAG_<X>)
      sourceActorUuid: actor.uuid, sourceTokenUuid: tokenUuid,
      subjectActorUuid: actor.uuid, subjectTokenUuid: tokenUuid,
      originLabel: status,
    },
  });
}

// Built-in reactor — settleInstance invokes per ledger event. Reconcile the
// subject actor when a condition input (resource / status) may have changed.
export async function derivedStatusReactor(director, cfg) {
  if (!director?.ctx) return;
  const actor = cfg?.casterActor;
  if (!actor) return;
  if (!/resource|status/.test(String(cfg?.trigger ?? ""))) return;
  const { changed, events } = await evaluateDerivedStatuses(actor);
  if (changed) for (const [status, dir] of events) queueStatusEvent(director, actor, status, dir, cfg?.payload);
}

// One-time sweep at conflict_start — seeds combatants (event-driven reactor only
// fires on subsequent changes).
export async function sweepDerivedStatuses(director) {
  const combatants = director?.dCombat?.combatants ?? director?.dCombat?.turns ?? [];
  for (const c of combatants) {
    const actor = c.actor ?? (c.actorUuid ? await fromUuid(c.actorUuid).catch(() => null) : null);
    if (!actor) continue;
    const { changed, events } = await evaluateDerivedStatuses(actor);
    if (changed) for (const [status, dir] of events) queueStatusEvent(director, actor, status, dir, { subjectTokenUuid: c.tokenUuid ?? null });
  }
}

// ── Prong B — BD-independent safety net (manual edits / out of combat) ───────
let _installed = false;
let _draining = false;
const _pending = new Set();

function queueReconcile(actor) {
  if (!actor?.id) return;
  // Multi-GM dedupe: this safety net installs on EVERY client at ready and its
  // hooks (updateActor/AE) fire on BOTH GM clients — in AND out of combat. A
  // plain isGM gate lets both GMs reconcile → both check-then-act → both
  // createEmbeddedDocuments → two Crisis AEs. Restrict to the single primary GM.
  // (Prong A / BD settle stays ungated — its host is the director-holding GM,
  // which may be the Co-DM.) Fail-open to isGM if the helper isn't loaded.
  const primary = globalThis.FUCompanion?.isPrimaryGM;
  if (primary ? !primary() : !game.user?.isGM) return;     // primary GM authority only
  if (actorGone(actor)) return;
  _pending.add(actor);
  if (_draining) return;
  _draining = true;
  queueMicrotask(drain);
}

async function drain() {
  const batch = [..._pending]; _pending.clear();
  for (const actor of batch) {
    try { await evaluateDerivedStatuses(actor); }         // idempotent; loop-safe
    catch (e) { warn("derived-status(safety-net): evaluate threw", e); }
  }
  _draining = false;
  if (_pending.size) { _draining = true; queueMicrotask(drain); }
}

// Ignore our OWN reconcile writes (loop guard); a real second pass is a no-op
// anyway (evaluate is idempotent → changed:false → no further writes).
const onAeChange = (effect) => {
  if (isDerived(effect)) return;
  const p = effect?.parent;
  const actor = p?.documentName === "Actor" ? p
    : (p?.parent?.documentName === "Actor" ? p.parent : null);
  if (actor) queueReconcile(actor);
};

export function installDerivedStatusSafetyNet() {
  if (_installed) return;
  _installed = true;
  Hooks.on("updateActor", (actor) => queueReconcile(actor));               // HP / props
  Hooks.on("updateItem", (item) => { if (item?.parent?.documentName === "Actor") queueReconcile(item.parent); }); // equip / carrier props
  // The carrier left while worn (sold, moved to the stash).
  Hooks.on("deleteItem", (item) => { if (item?.parent?.documentName === "Actor") queueReconcile(item.parent); });
  Hooks.on("createActiveEffect", onAeChange);                              // a status landed
  Hooks.on("deleteActiveEffect", onAeChange);                              // a status left
  log("derived-status: safety-net hooks installed (updateActor/updateItem/AE)");
}

// Self-install at ready so Prong B works even if BD combat never starts.
Hooks.once("ready", () => {
  try { installDerivedStatusSafetyNet(); }
  catch (e) { warn("derived-status: safety-net install failed", e); }
});
