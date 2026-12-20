// scripts/battle-director/card-mutations.js
//
// In-flight action mutations driven by accepted pre-resolve reactions.
// Centralizes the "what changes when a third-party reaction is applied"
// logic so:
//   1. CONFIRM-stage write site mutates ar.targets / ar.perTargetResults
//      before RESOLVE applies damage. Damage lands on the redirected
//      target.
//   2. Action-card recompute hook reads the same mutations and patches
//      the per-target row DOM at Apply-click time so the player sees
//      the redirect before they confirm.
//
// First effect_kind handled: `redirect_target`. The structure is
// deliberately extensible — future card-mutation kinds (change-element,
// replace-damage, free-add-modifier, etc.) drop in as additional cases
// in `applyOneRow`. Order across kinds is intentional: redirect runs
// FIRST so the target identity is final before damage / element steps
// recompute against it.
//
// Why not run the reaction's effect_table directly? Two reasons:
//   - The legacy `redirect_target` handler in reaction-system/reaction-
//     grant.js targets Foundry ChatMessage cards via the `oni.Reaction
//     RedirectPendingAction` helper. BD action cards are DOM overlays
//     with their data in `director.ctx.actionResult` — different
//     surface, different mutation strategy.
//   - Authors specify the EFFECT (redirect_target) in the skill's
//     effect_table; the BD engine decides WHEN and HOW to apply the
//     in-card mutation. Centralizing it here keeps the per-skill
//     effect rows declarative.
//
// Author contract (effect_kind: "redirect_target"):
//   target_ref       — kept for forward-compat; currently unused (the
//                      subject slot is derived from the candidate's
//                      `subjectActorUuid` which the third-party
//                      dispatcher already stamped).
//   destination_ref  — kept for forward-compat; currently fixed to
//                      "self" (the reactor's actor). Future variants
//                      could redirect to a chosen ally.

import { log, warn } from "./logger.js";
import { resolveTargetRef as resolveBdTargetRef, makeChainContext as makeBdChainContext, tokenMatchesTargetCategory } from "./skill-targeting.js";
import { deriveCheck, decideHit, checkHitChance } from "./check.js";
import { resolvesVsMagicDefense, applyAffinityToDamage as applyAffinityToOverflow, actionMpSurchargeFor } from "./snapshot.js";
import { canInsertTarget, actionIsHarmful } from "./target-insert-guard.js";
import { redirectSlotIndex, coverableTargets, rowsChooseOwnTarget } from "./chain-strikes.js";
import { applyKeywordAffinity } from "./damage-ruleset.js";
import {
  composeGmRoll, gmDamageInput, composeGmDefenseOverrides, gmHitOverrideMap,
  applyGmDamageOverrides, recomputeHitTokenUuids, gmOverrideDeltaRows, isGmOverrideEmpty,
  applyGmTargetRemovals, gmTargetsToAdd, dropGmRemovedReactions,
} from "./gm-card-override.js";
import { massiveJoinTables, isMassiveJoinRowKey, rowsHaveNegate, rowsHaveBlockableNegate, phase0NegateVerdict, hasMassive } from "./massive-keyword.js";

const FLAG_NS = "fabula-ultima-companion";

// Look up the effect_table associated with a pre-pass candidate.
// `carrierKind: "item"` → item.system.props.effect_table.
// `carrierKind: "ae"`   → ae.flags[FLAG_NS].reactionConfig.effect_table.
async function readEffectTableForCandidate(cand) {
  // Built-in rows (the Massive join card) live in code, not on the carrier.
  const builtin = massiveJoinTables(cand?.rowKey);
  if (builtin) return builtin.effect_table;
  if (!cand?.carrierUuid) return null;
  try {
    const doc = await fromUuid(cand.carrierUuid);
    if (!doc) return null;
    if (cand.carrierKind === "ae") {
      // AE reactionConfigs use the legacy key `reaction_effect_table` (see
      // Acceleration et al.); newer ones may use `effect_table`. Accept both,
      // mirroring firePreAcceptedCandidate's fallback.
      const rc = doc?.flags?.[FLAG_NS]?.reactionConfig;
      return rc?.effect_table ?? rc?.reaction_effect_table ?? null;
    }
    // item carrier (default)
    return doc?.system?.props?.effect_table ?? null;
  } catch (e) {
    warn("card-mutations: readEffectTableForCandidate threw", e);
    return null;
  }
}

// Walk the chain reachable from the candidate's effect_ref. A `chain`
// row expands into its `chain_steps`; everything else is a leaf. Mirrors
// the recursive walk in skill-effects.applyChainEffect but reads-only.
function expandEffectChain(effectTable, startLabel) {
  const out = [];
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const lbl = String(r.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  const seen = new Set();
  (function walk(label) {
    if (!label || seen.has(label)) return;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row) return;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "chain") {
      const steps = String(row.chain_steps ?? "")
        .split(/[,\n]+/g).map((s) => s.trim()).filter(Boolean);
      for (const s of steps) walk(s);
      return;
    }
    out.push(row);
  })(startLabel);
  return out;
}

// A "when targeted" reaction that picks for itself whom to cover. Its scan-time subject is only the first
// creature it matched on, so the offer and the pick follow whoever is left instead. False when the carrier
// cannot be read, and when the reactor answers for its own slot (Magic Mirror): those keep their subject.
export async function choosesOwnTarget(cand) {
  const reactor = cand?.reactorActorUuid ?? null;
  if (!reactor || reactor === (cand.payloadAtFire?.subjectActorUuid ?? cand.subjectActorUuid)) return false;
  const table = await readEffectTableForCandidate(cand);
  return !!table && rowsChooseOwnTarget(table, expandEffectChain(table, cand.ref));
}

// Creatures the OTHER accepted redirects picked. Phase 1 walks card order, not accept order, so one further
// down the list has not moved its slot yet. (shield_redirect is no claim: the defended ally keeps its slot.)
async function claimedByOthers(ctx, cand) {
  const out = [];
  for (const c of ctx.accepted ?? []) {
    const picks = c?.pickedSubjectActorUuids ?? (c?.pickedSubjectActorUuid ? [c.pickedSubjectActorUuid] : []);
    if (c === cand || !picks.length) continue;
    const rows = expandEffectChain(await readEffectTableForCandidate(c), c.ref);
    if (rows.some((r) => String(r.effect_kind ?? "").trim().toLowerCase() === "redirect_target")) out.push(...picks);
  }
  return out;
}

// A redirect that moved no slot. One that chooses its own target leaves the accepted set (dropInsertRefused),
// so it spends nothing; any other stays accepted. The pick is kept: when the reaction that got there first is
// taken back, the next pass finds the slot again.
const NO_LONGER_TARGETED = "No longer targeted";
async function failNoSlot(cand) {
  if (await choosesOwnTarget(cand)) { cand.dropReason = NO_LONGER_TARGETED; cand._insertRefused = true; }
  return "failed";
}
function clearRefusal(cand) {
  cand._insertRefused = false;
  if (cand.dropReason === NO_LONGER_TARGETED) cand.dropReason = null;
}

// Like expandEffectChain, but ALSO descends into the player's CHOSEN
// open_action_menu option(s), matched by display label from `picks`
// (cand.chosenMenuPicks). Mirrors the menu-follow in
// skill-effects.computeSenderDamageBonuses so a picked menu OPTION's effect is
// reachable at the card-mutation phase — used to fold an overcharge tier's
// adjust_cost into the spell's cost (Cataclysm). With no picks it descends into
// no menus, so the menu-only rows are exactly the chosen option's chain.
// `keep(row)` false drops a row and everything under it.
function expandEffectChainWithPicks(effectTable, startLabel, picks, resolveLabel = null, keep = null) {
  const out = [];
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const lbl = String(r.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  const pickSet = (Array.isArray(picks) ? picks : []).map((p) => String(p).trim().toLowerCase());
  const splitRefs = (raw) => String(raw ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  (function walk(label) {
    if (!label || seen.has(label)) return;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row || (keep && !keep(row))) return;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "chain") {
      for (const s of splitRefs(row.chain_steps)) walk(s);
      return;
    }
    if (kind === "open_action_menu" && pickSet.length) {
      const optRefs = splitRefs(row.menu_option_refs);
      const optLabels = (row.menu_option_labels == null || String(row.menu_option_labels).trim() === "")
        ? [] : String(row.menu_option_labels).split("|").map((s) => s.trim());
      const labelToRef = new Map();
      for (let oi = 0; oi < optRefs.length; oi++) {
        const oref = optRefs[oi];
        const orow = byLabel.get(oref);
        const lbl = (optLabels[oi] && optLabels[oi] !== "")
          ? optLabels[oi] : String(orow?.menu_label ?? orow?.effect_label ?? oref);
        const rawKey = String(lbl).trim().toLowerCase();
        labelToRef.set(rawKey, oref);
        // `chosenMenuPicks` stores the DISPLAYED label, which buildMenuOptions
        // INTERPOLATES (`${...}` → live values), but `menu_option_labels` here is the
        // RAW template — so a dynamic-label option (Lucky Seven's "First die (DEX):
        // 3 → 7") never matched → its set_check_die/adjust_cost silently no-oped. Also
        // key on the interpolated label when the caller supplies a resolver built from
        // the SAME reaction context the menu used. Static labels are unaffected
        // (interp == raw); no-resolver callers keep the raw-only behavior.
        if (typeof resolveLabel === "function") {
          try {
            const interpKey = String(resolveLabel(lbl) ?? "").trim().toLowerCase();
            if (interpKey && interpKey !== rawKey) labelToRef.set(interpKey, oref);
          } catch (_e) { /* keep raw key only */ }
        }
      }
      for (const pk of pickSet) {
        const oref = labelToRef.get(pk);
        if (oref) walk(oref);
      }
      return;
    }
    out.push(row);
  })(startLabel);
  return out;
}

// Map damage element names → affinity slot index on PC/NPC templates.
// PC v3 + NPC v.2 templates store affinities as `affinity_1` (Physical)
// through `affinity_9` (Poison). Mirrors the order used by every other
// engine site that reads element-based affinities.
const ELEMENT_TO_AFFINITY_SLOT = {
  physical: 1,
  air:      2,
  bolt:     3,
  dark:     4,
  earth:    5,
  fire:     6,
  ice:      7,
  light:    8,
  poison:   9,
};

// Recompute hit + damage for a new target slot, using the action's
// existing roll context. Mirrors the Attack DECLARE branch's per-target
// math (state-handlers.js ~line 2566). Spells / skills with isCheck=false
// don't have a defense check; their hit defaults to true.
function recomputePerTargetForRedirect({ ar, reactor, reactorTok, applyAffinityToDamage }) {
  // Defense prop: CSB stores the final derived `defense` (and
  // `magic_defense`). Spells + MDEF-tagged Skills target MDEF; others
  // target DEF.
  const props = reactor.system?.props ?? {};
  const isMagicCheck = resolvesVsMagicDefense({
    defenseTargetType: ar.defenseTargetType,
    isSpell: String(ar.kind ?? "").toLowerCase() === "spell"
          || String(ar.skillType ?? "").toLowerCase() === "spell",
  });
  // Exploit keyword (weapon or skill `action_keywords`): the redirected check
  // targets the lower of the new target's DEF / MDEF, same as the hit test.
  const _kwOf = (raw) => String(raw ?? "").split(/[,\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  // The action's inherent keywords (weapon + skill item) — Exploit below, and
  // Crush / Expose / the "ignores X" clamps on the redirected hit's affinity.
  const _actionKw = _kwOf(ar.weapon?.actionKeywords);
  if (ar.skillUuid) {
    try { _actionKw.push(..._kwOf(globalThis.fromUuidSync?.(ar.skillUuid)?.system?.props?.action_keywords)); } catch (_) {}
  }
  const _exploit = _actionKw.includes("exploit");
  const _mdefVal = Number(props.magic_defense ?? props.base_magic_defense ?? 10);
  const _defVal = Number(props.defense ?? props.base_defense ?? 10);
  const newDef = _exploit ? Math.min(_defVal, _mdefVal) : (isMagicCheck ? _mdefVal : _defVal);

  const total = Number(ar.roll?.total ?? 0);
  const isFumble = !!ar.roll?.isFumble;
  const isCrit   = !!ar.roll?.isCrit;
  const hasRoll  = ar.roll && typeof ar.roll?.total === "number";

  // For unchecked actions (heals, status-only) the redirect doesn't
  // re-roll — keep hit=true (the original would-be effect lands on
  // the reactor).
  const newHit = !hasRoll
    ? true
    : isCrit ? true : (!isFumble && total >= newDef);

  const elementKey = String(ar.damage?.element ?? "Physical").toLowerCase();
  const slot = ELEMENT_TO_AFFINITY_SLOT[elementKey];
  const rawAff = slot ? String(props[`affinity_${slot}`] ?? "NA") : "NA";
  // CSB stores "NA" for "no special affinity"; the rest of the engine
  // reads "NE" (Neutral). Normalize.
  const affinityCode = applyKeywordAffinity(
    (rawAff === "NA" || rawAff === "" || rawAff == null) ? "NE" : rawAff, _actionKw);

  const damageBonus = Number(ar.damage?.base ?? 0);
  const ignoreHR   = !!ar.damage?.ignoreHR;
  const hr = isCrit
    ? Math.max(0, total - Number(ar.roll?.checkBonus ?? 0))
    : (ignoreHR ? 0 : Math.max(0, total - newDef));
  const rawDamage = newHit ? (hr + damageBonus) : 0;
  const finalDamage = newHit ? applyAffinityToDamage(rawDamage, affinityCode) : 0;

  return {
    tokenUuid: reactorTok.uuid,
    actorUuid: reactor.uuid,
    name: reactor.name,
    tokenImg: reactorTok.texture?.src ?? reactor.img,
    disposition: reactorTok.disposition,
    defense: newDef,
    hit: newHit,
    crit: isCrit && newHit,
    rawDamage,
    damage: finalDamage,
    affinity: affinityCode,
    studied: false,
    // Fickle: a redirect (Protect) moves the action onto a DIFFERENT defence, so
    // the odds are re-derived for the new defender. This row is hand-built rather
    // than run through buildPerTarget, so the stamp has to be repeated here — the
    // alternative is a redirected row that reveals HIT/MISS on a concealed action.
    ...(() => {
      const c = checkHitChance(ar.roll, total, newDef);
      return c == null ? {} : { hitChance: c };
    })(),
  };
}

// Re-derive ONE target's per-target row through the REAL per-target pipeline
// (buildPerTarget, via computeActionProfile) so a redirected hit respects the
// reactor's DR / crit scaling / weapon efficiency / affinity exactly like a
// direct hit — instead of recomputePerTargetForRedirect's simplified clone
// (which skipped DR/crit/efficiency). Single source of truth = buildPerTarget.
//
// `targetSnap` is a snapshotTargetForToken() snapshot for the destination.
// Reaction damage ops are NOT folded here (no acceptedReactions): the caller's
// add_damage pass (recomputePerTargetDamages) folds them uniformly across ALL
// rows, so folding here too would double-count. Returns a flat perTargetResults
// row, or null if the profile can't be rebuilt (caller falls back to the clone).
async function rederiveTargetRow(ar, targetSnap) {
  try {
    if (!ar || !targetSnap) return null;
    const ap = await import("./action-profile.js");
    const isAttack = String(ar.kind ?? "").toLowerCase() === "attack";
    let view;
    if (isAttack) {
      view = { kind: "Attack", check_mode: "opposed", effect_table: {}, fire_points: {}, source: null };
    } else {
      const skill = ar.skillUuid ? await fromUuid(ar.skillUuid).catch(() => null) : null;
      if (skill) {
        const sr = await import("./skill-recipes.js");
        view = sr.getRuntimeActionView(skill);
      } else {
        view = { kind: ar.kind ?? "Skill", effect_table: {}, fire_points: {}, source: null };
      }
    }
    const dice = (ar.roll && typeof ar.roll.rA === "number")
      ? { rA: ar.roll.rA, rB: ar.roll.rB }
      : null;
    const profile = await ap.computeActionProfile({
      view, ar, attacker: ar.attacker, weapon: ar.weapon ?? null,
      targets: [targetSnap], dice,
      ctx: { round: ar.round ?? 0, attackMode: ar.attackMode },
    });
    const delta = ap.projectProfileToActionResult(profile, ar, [targetSnap]);
    const row = Array.isArray(delta?.perTargetResults) ? delta.perTargetResults[0] : null;
    return row ?? null;
  } catch (e) {
    warn("card-mutations.rederiveTargetRow threw — falling back to redirect clone", e);
    return null;
  }
}

// Resolve the redirect's "source slots" — which targets on the action
// card get moved to the reactor. Reads `target_ref` from the redirect_target
// row, looks up the corresponding targeting row on the carrier item, and
// runs it through the **BD-native** resolver (`skill-targeting.js`).
// The resolver honors:
//   - auto_confirm_when_obvious (1 valid candidate → auto-pick)
//   - exclude_self (the reactor isn't a valid source slot for themselves)
//   - **BD-native target picker** prompt when multiple candidates match
//     and `mode: "exact"` with a count constraint (same UI as Attack's
//     TARGET state). `mode: "all"` resolves to every matching target
//     automatically without a picker — Prophetic Defender's "take the
//     place of all threatened allies" rides on this.
// Returns an ARRAY of actor uuids:
//   - Protect's single-target targeting row → [oneActorUuid]
//   - Prophetic Defender's mode:"all" targeting row → [...allUuids]
// Results are cached on the candidate (`pickedSubjectActorUuids`) so a
// re-recompute (e.g. another pill toggled afterwards) doesn't re-prompt.
// The legacy single-uuid cache (`pickedSubjectActorUuid`) is preserved
// for snapshotReactionDecisions round-trip when N === 1.
//
// SINGLE-FLIGHT per candidate (`cand._subjectPick`). Every recompute re-walks
// EVERY accepted reaction, and recomputes overlap: the action card only waits
// for the one in flight, so two queued recomputes (another pill's Skip, an
// Invoke, then the Apply's own) run side by side. Both used to reach this pick
// for the same still-unpicked Protect and open TWO pickers — and the one owned
// by the recompute that was not the Apply carried no routing, so it opened on
// the GM only. Measured 2026-11-08 (bug list item 2): Rinri applied Hina's
// Protect, the GM held two pickers, Rinri got none until the GM's answered.
// Now the first caller opens the one picker and every other caller awaits it.
// A cancel stays sticky until action-card rewinds the decision (clears
// `_subjectPick`), so a queued recompute cannot re-prompt a player who just
// backed out.
async function resolveRedirectSubjects(args) {
  const { cand } = args;
  if (Array.isArray(cand.pickedSubjectActorUuids) && cand.pickedSubjectActorUuids.length) {
    return cand.pickedSubjectActorUuids;
  }
  if (cand.pickedSubjectActorUuid) {
    // Backwards-compat: prior session cached a single-target pick.
    return [cand.pickedSubjectActorUuid];
  }
  if (!cand._subjectPick) {
    const p = pickRedirectSubjects(args).catch((e) => {
      warn(`redirect: subject pick threw for ${cand.carrierName}`, e);
      return { uuids: cand.subjectActorUuid ? [cand.subjectActorUuid] : [], cancelled: false };
    });
    Object.defineProperty(cand, "_subjectPick", { value: p, writable: true, configurable: true, enumerable: false });
    // Success leaves the answer in the pick cache above; only a cancel is kept.
    p.then((r) => { if (!r.cancelled && cand._subjectPick === p) cand._subjectPick = null; });
  }
  const r = await cand._subjectPick;
  if (r.cancelled) { cand._pickerCancelled = true; return []; }
  return r.uuids;
}

// Whose screen a candidate's picks open on. The routing belongs to the
// CANDIDATE — action-card stamps `_remotePrompt` when a player applies it — not
// to whichever recompute happens to resolve it (another pill's Skip, an Invoke,
// the CONFIRM commit all recompute with no routing of their own). Falls back to
// the pass's routing, then local.
function pickRouteFor(cand, ctx) {
  return cand?._remotePrompt ?? ctx?.remotePrompt ?? null;
}

// The pick itself: { uuids, cancelled }. Called only through
// resolveRedirectSubjects (single-flight).
async function pickRedirectSubjects({ cand, row, reactor, reactorTok, ctx }) {
  const done = (uuids) => ({ uuids, cancelled: false });
  const targetRef = String(row?.target_ref ?? "").trim();
  if (!targetRef) {
    warn(`redirect: row "${row?.effect_label}" missing target_ref; falling back to scan-time subject`);
    return done(cand.subjectActorUuid ? [cand.subjectActorUuid] : []);
  }
  const item = await fromUuid(cand.carrierUuid);
  if (!item) {
    warn(`redirect: cannot resolve carrier item ${cand.carrierUuid}; falling back`);
    return done(cand.subjectActorUuid ? [cand.subjectActorUuid] : []);
  }
  // Build a BD-native chain ctx. `action_targets` candidate_source reads
  // ctx.actionTargetUuids; we feed the action's full target list from
  // arSnapshot. isPassive:false → the resolver prompts when multiple
  // valid candidates exist and mode requires a pick. `skill` carries the
  // carrier item so the picker title can show the skill name.
  // A reaction that chooses whom to cover is offered only what it can still
  // cover: not a creature the GM took off, nor one another redirect took.
  const choosing = await choosesOwnTarget(cand);
  let pool = !choosing ? (ctx.ar?.targets ?? []) : coverableTargets(
    applyGmTargetRemovals(ctx.ar?.targets ?? [], [], ctx.ar?.gmOverride ?? null).targets,
    { claimed: await claimedByOthers(ctx, cand) });
  // "When an ally is targeted" covers allies only: an enemy on the same card is never listed.
  if (choosing && cand.reactionSource === "ally") {
    pool = pool.filter((t) => {
      const tok = t?.tokenUuid ? (globalThis.fromUuidSync?.(t.tokenUuid) ?? null) : null;
      return !tok || tokenMatchesTargetCategory(tok, "ally", { reactorToken: reactorTok });
    });
  }
  if (choosing && !pool.length) return done([]);
  const allTargetTokenUuids = pool
    .map((t) => t?.tokenUuid)
    .filter(Boolean);
  const chainCtx = makeBdChainContext({
    reactorActor: reactor,
    reactorToken: reactorTok,
    skill: item,
    actionTargetUuids: allTargetTokenUuids,
    payload: {
      targetTokenUuids: allTargetTokenUuids,
      sourceActorUuid: ctx.ar?.attackerActorRef ?? null,
    },
    isPassive: false,
    remotePrompt: pickRouteFor(cand, ctx),
  });
  // The redirect runs at the card-mutation phase — OUTSIDE applyEffectRow's
  // _skipTargetConfirm scope — so without this an ASSURED redirect source
  // (pool ≤ count: Protect's single incoming attacker, the common case) would
  // pop a redundant locked Confirm the player already implied by accepting the
  // reaction. Set it so the assured set auto-resolves; a GENUINE multi-source
  // pick (pool > count → promptBdPick, which ignores autoTarget) still prompts.
  // Action-level twin of 2ff6e919's effect-level ctx._skipTargetConfirm.
  chainCtx._skipTargetConfirm = true;
  const resolved = await resolveBdTargetRef(targetRef, chainCtx);
  if (!resolved?.ok || !resolved.tokens?.length) {
    if (resolved?.cancelled) {
      log(`redirect: player cancelled target pick for ${cand.carrierName}`);
      return { uuids: [], cancelled: true };
    }
    // Nobody left it may cover: the scan-time subject is gone too, so no fallback.
    if (choosing && (resolved?.ok || resolved?.reason === "no-candidates")) return done([]);
    warn(`redirect: BD target resolver failed (${resolved?.reason}); falling back to scan-time subject`);
    return done(cand.subjectActorUuid ? [cand.subjectActorUuid] : []);
  }
  const pickedUuids = resolved.tokens
    .map((t) => t?.actor?.uuid)
    .filter(Boolean);
  if (!pickedUuids.length) {
    warn(`redirect: resolver returned tokens with no actor uuids`);
    return done(cand.subjectActorUuid ? [cand.subjectActorUuid] : []);
  }
  // Cache so the next recompute pass doesn't re-prompt. Mirror the
  // single-uuid field when N === 1 so snapshotReactionDecisions'
  // existing round-trip continues to work for Protect.
  cand.pickedSubjectActorUuids = pickedUuids;
  if (pickedUuids.length === 1) cand.pickedSubjectActorUuid = pickedUuids[0];
  return done(pickedUuids);
}

// Apply a single redirect_target mutation to ctx.
//
// redirect_target is ONE symmetric operation: replace the slot(s) of SOURCE with
// DESTINATION. Both are DECLARED by the row's refs — the direction is never
// inferred from "who happens to be a target" (that proxy mis-fired on an
// all-target AoE, where a reactor-owned Protect's protector is ALSO a target):
//   - SOURCE  = `target_ref` resolved → the action slot(s) to move. Absent → the
//               REACTOR is the source (a target-owned reaction whose answering
//               target redirects its OWN slot — Condemn/Torment).
//   - DEST    = `destination_ref` resolved → the replacement creature. Absent →
//               the REACTOR ("you take their place" — plain Protect shorthand).
// So Protect (target_ref = the protected ally, dest = protect_self → the Guardian)
// moves the ally's slot to the Guardian whether or not the Guardian is also caught
// in the AoE; Torment (no target_ref, dest = a chosen ally) moves the answering
// target's own slot to that ally. No branching, no discriminator.
//
// Returns "applied" | "cancelled" (player aborted a picker) | "failed".
async function applyRedirectTargetMutation(ctx, cand, row) {
  clearRefusal(cand);   // set by the insert guard / failNoSlot below; read by applyCardMutations (moves it out of the accepted set)
  const reactorUuid = cand.reactorActorUuid;
  if (!reactorUuid) { warn(`redirect: missing reactor on candidate`); return "failed"; }
  const reactor = await fromUuid(reactorUuid);
  if (!reactor) { warn(`redirect: reactor actor ${reactorUuid} not resolvable`); return "failed"; }
  const reactorTok = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === reactor.uuid)?.document
    ?? reactor?.getActiveTokens?.()?.[0]?.document
    ?? null;
  if (!reactorTok) { warn(`redirect: no token for reactor ${reactor.name}`); return "failed"; }

  const targetRef = String(row?.target_ref ?? "").trim();
  const destRef   = String(row?.destination_ref ?? "").trim();

  // ── SOURCE: which slot(s) to move ──
  // target_ref → the chosen/auto-resolved subject(s); absent → the reactor's own
  // slot (target-owned reaction). resolveRedirectSubjects caches the pick so a
  // re-recompute pass doesn't re-prompt.
  let sourceActorUuids;
  // redirect_source "all_targets" (Soul Mirror, Hunter): EVERY slot of the action moves to the destination (with
  // redirect_merge: the performer's own spell lands on itself once). The candidate is the performer's own
  // (creature_performs_action); Phase 1 hands it in with the performer as its reactor.
  if (String(row?.redirect_source ?? "").trim().toLowerCase() === "all_targets") {
    sourceActorUuids = [...new Set((ctx.targets ?? []).map((t) => t?.actorUuid).filter(Boolean))];
  } else if (targetRef) {
    cand._pickerCancelled = false;
    sourceActorUuids = await resolveRedirectSubjects({ cand, row, reactor, reactorTok, ctx });
    if (cand._pickerCancelled) return "cancelled";
  } else {
    sourceActorUuids = [reactorUuid];
  }
  if (!sourceActorUuids.length) return failNoSlot(cand);

  // ── DESTINATION: the replacement creature ──
  // destination_ref → resolved (cached); absent → the reactor.
  let destActor = reactor, destTokDoc = reactorTok;
  if (destRef) {
    let destActorUuid = cand.pickedDestActorUuid ?? null;
    if (!destActorUuid) {
      const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
      const chainCtx = makeBdChainContext({
        reactorActor: reactor,
        reactorToken: reactorTok,
        skill: carrier,
        actionTargetUuids: (ctx.ar?.targets ?? []).map((t) => t?.tokenUuid).filter(Boolean),
        // The attacker's TOKEN too: `trigger_attacker` reads attackerTokenUuid and
        // `trigger_actor` sourceTokenUuid, so without them a destination of "the
        // caster" (Mirror: the spell is redirected onto whoever cast it) resolved
        // no token and the redirect failed. Every earlier destination_ref pointed
        // at a targeting label, which never read these.
        payload: {
          sourceActorUuid: ctx.ar?.attackerActorRef ?? null,
          sourceTokenUuid: ctx.ar?.attacker?.tokenUuid ?? null,
          attackerTokenUuid: ctx.ar?.attacker?.tokenUuid ?? null,
          // Destination pickers must not LIST a Nox Servant for a harmful action (skill-targeting).
          _harmfulInsertion: actionIsHarmful(ctx.ar),
        },
        isPassive: false,   // a real choice — prompt when ambiguous
        remotePrompt: pickRouteFor(cand, ctx),
      });
      // Assured destination (pool ≤ count: Protect's dest = the Guardian itself)
      // auto-resolves without a redundant locked Confirm; an ambiguous pick
      // (pool > count) still prompts. See the redirect SOURCE site above.
      chainCtx._skipTargetConfirm = true;
      const resolved = await resolveBdTargetRef(destRef, chainCtx);
      if (resolved?.cancelled) { cand._pickerCancelled = true; return "cancelled"; }
      const destTok = resolved?.tokens?.[0];
      if (!resolved?.ok || !destTok?.actor) {
        log(`redirect: no destination for ${cand.carrierName} (${resolved?.reason ?? "empty"})`);
        return "failed";
      }
      destActorUuid = destTok.actor.uuid;
      destTokDoc = destTok.document ?? destTok;
      cand.pickedDestActorUuid = destActorUuid;
    } else {
      destTokDoc = null;   // resolve from the cached uuid below
    }
    const a = await fromUuid(destActorUuid).catch(() => null);
    if (a) destActor = a;
    if (!destTokDoc) {
      destTokDoc = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === destActorUuid)?.document
        ?? destActor?.getActiveTokens?.()?.[0]?.document ?? null;
    }
    if (!destActor || !destTokDoc) { warn(`redirect: destination actor/token unresolved`); return "failed"; }
  }

  // Insert guard: an untargetable creature (cannot_be_targeted_by: any) can't be swapped in.
  { const g = canInsertTarget(destActor, ctx.ar, { tokenUuid: destTokDoc?.uuid });
    if (!g.ok) { cand.dropReason = g.reason; cand._insertRefused = true; cand.pickedDestActorUuid = null; warn(`redirect: refused — ${g.reason}`); return "failed"; } }

  // ── SWAP each source slot → destination ──
  // Re-derive the destination's row ONCE through buildPerTarget (its defense/
  // affinity/DR is identical across slots); clone per slot (redirectedFrom differs
  // so the card can show "via Protect, originally targeting Hina"). Fall back to
  // the legacy clone only if the profile can't be rebuilt.
  const { applyAffinityToDamage, snapshotTargetForToken } = await import("./snapshot.js");
  const destSnap = snapshotTargetForToken(destTokDoc);
  const destRowBase = (destSnap && await rederiveTargetRow(ctx.ar, destSnap)) ?? null;

  // redirect_merge (Iron Colossus Auto Protect, 2026-12-12): the destination is hit ONCE per action.
  // A slot that would make it a second (third…) target is dropped instead of swapped, so a
  // multi-target attack on its allies does not land every hit on it (smoke run: 3x Glacies/bow).
  const merge = row?.redirect_merge === true || String(row?.redirect_merge ?? "").toLowerCase() === "true";
  const destHeld = () => ctx.targets.some((t) => t?.actorUuid === destActor.uuid);
  let touchedSlots = 0;
  for (const srcUuid of sourceActorUuids) {
    // Its own slot first: a creature that already took an ally's place holds two.
    const idx = redirectSlotIndex(ctx.targets, srcUuid);
    if (idx === -1) {
      warn(`redirect: source ${srcUuid} not found in ar.targets — skipping slot`);
      continue;
    }
    const originalName = ctx.targets[idx]?.name ?? "?";
    // The source slot's token: a Chain's pre-assigned strikes (pick) name tokens and follow it (chain-plan).
    const originalTokenUuid = ctx.targets[idx]?.tokenUuid ?? null;
    // Who the slot was FIRST aimed at: kept when the same slot is swapped a second time.
    const originTokenUuid = ctx.targets[idx]?.redirectedFrom?.originTokenUuid ?? originalTokenUuid;
    if (merge && destHeld()) {
      // targets / perTargets are index-aligned (the swap below writes both at idx): splice both at idx.
      ctx.targets.splice(idx, 1);
      if (idx < ctx.perTargets.length) ctx.perTargets.splice(idx, 1);
      touchedSlots += 1;
      log(`redirect: slot ${originalName} folded into ${destActor.name} (via ${cand.carrierName}, merge)`);
      continue;
    }
    const per = destRowBase
      ? { ...destRowBase }
      : recomputePerTargetForRedirect({ ar: ctx.ar, reactor: destActor, reactorTok: destTokDoc, applyAffinityToDamage });
    per.redirectedFrom = { actorUuid: srcUuid, name: originalName, via: cand.carrierName ?? "redirect", reactorName: destActor.name };
    ctx.targets[idx] = {
      ...(destSnap ?? {
        actorUuid: destActor.uuid, tokenUuid: destTokDoc.uuid, name: destActor.name,
        tokenImg: destTokDoc.texture?.src ?? destActor.img, disposition: destTokDoc.disposition, defense: per.defense,
      }),
      redirectedFrom: { actorUuid: srcUuid, tokenUuid: originalTokenUuid, originTokenUuid, name: originalName, via: cand.carrierName ?? "redirect" },
    };
    ctx.perTargets[idx] = per;
    touchedSlots += 1;
    log(`redirect: slot ${idx} ${originalName} → ${destActor.name} (via ${cand.carrierName})`);
  }

  if (touchedSlots === 0) {
    warn(`redirect: no matching source slots for [${sourceActorUuids.join(", ")}]`);
    return failNoSlot(cand);
  }
  return "applied";
}

// ── Shield redirect (effect_kind: "shield_redirect") — Illusory Shield ────────
// A Phantasm "takes the place" of a threatened ally. Unlike redirect_target
// (which REPLACES the victim's slot), this ADDS the phantasm as a new target
// slot (re-derived vs its own affinity, like add_target) AND keeps the defended
// slot, recording a `shieldLink` between them. The actual PV-capped split —
// phantasm soaks damage up to its remaining PV (= current HP), overflow passes
// to the defended creature, and the defended creature's on-hit statuses are
// nullified — is applied in applyShieldSplit AFTER the per-target recompute,
// because it depends on the recomputed phantasm damage (its affinity/DR).
//   row: { effect_kind: "shield_redirect",
//          target_ref: <threatened ally>, destination_ref: <own_summons phantasm> }
// Returns "applied" | "cancelled" (player aborted a picker) | "failed".
async function applyShieldRedirectMutation(ctx, cand, row) {
  clearRefusal(cand);
  const reactorUuid = cand.reactorActorUuid;
  if (!reactorUuid) { warn("shield_redirect: missing reactor on candidate"); return "failed"; }
  const reactor = await fromUuid(reactorUuid);
  if (!reactor) { warn(`shield_redirect: reactor ${reactorUuid} not resolvable`); return "failed"; }
  const reactorTok = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === reactor.uuid)?.document
    ?? reactor?.getActiveTokens?.()?.[0]?.document ?? null;

  const targetRef = String(row?.target_ref ?? "").trim();
  const destRef   = String(row?.destination_ref ?? "").trim();
  if (!targetRef || !destRef) {
    warn(`shield_redirect: row "${row?.effect_label}" needs both target_ref (defended) and destination_ref (phantasm)`);
    return "failed";
  }

  // ── DEFENDED: the threatened ally (the slot we shield). Reuse the redirect
  // subject resolver (caches the pick so a re-recompute pass doesn't re-prompt). ──
  cand._pickerCancelled = false;
  const defendedUuids = await resolveRedirectSubjects({ cand, row, reactor, reactorTok, ctx });
  if (cand._pickerCancelled) return "cancelled";
  const defendedUuid = defendedUuids[0];
  if (!defendedUuid) return failNoSlot(cand);
  const defIdx = ctx.targets.findIndex((t) => t?.actorUuid === defendedUuid);
  if (defIdx === -1) { warn(`shield_redirect: defended ${defendedUuid} not in target set`); return failNoSlot(cand); }

  // ── PHANTASM: pick one own summon (cache on the candidate like redirect dest). ──
  let phantActorUuid = cand.pickedShieldPhantasmUuid ?? null;
  let phantTokDoc = null;
  if (!phantActorUuid) {
    const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
    const chainCtx = makeBdChainContext({
      reactorActor: reactor,
      reactorToken: reactorTok,
      skill: carrier,
      actionTargetUuids: (ctx.ar?.targets ?? []).map((t) => t?.tokenUuid).filter(Boolean),
      payload: { sourceActorUuid: ctx.ar?.attackerActorRef ?? null },
      isPassive: false,   // a real choice — prompt when more than one phantasm
      remotePrompt: pickRouteFor(cand, ctx),
    });
    // A single own-phantasm (the assured case) auto-resolves without a redundant
    // locked Confirm; >1 phantasm still prompts. See the redirect SOURCE site.
    chainCtx._skipTargetConfirm = true;
    const resolved = await resolveBdTargetRef(destRef, chainCtx);
    if (resolved?.cancelled) { cand._pickerCancelled = true; return "cancelled"; }
    const tok = resolved?.tokens?.[0];
    if (!resolved?.ok || !tok?.actor) {
      log(`shield_redirect: no phantasm available for ${cand.carrierName} (${resolved?.reason ?? "empty"})`);
      return "failed";
    }
    phantActorUuid = tok.actor.uuid;
    phantTokDoc = tok.document ?? tok;
    cand.pickedShieldPhantasmUuid = phantActorUuid;
  }
  if (!phantTokDoc) {
    phantTokDoc = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === phantActorUuid)?.document
      ?? (await fromUuid(phantActorUuid).catch(() => null))?.getActiveTokens?.()?.[0]?.document ?? null;
  }
  const phantActor = await fromUuid(phantActorUuid).catch(() => null);
  if (!phantActor || !phantTokDoc) { warn("shield_redirect: phantasm actor/token unresolved"); return "failed"; }

  // Don't interpose the same phantasm twice (e.g. a re-recompute pass, or the
  // phantasm is itself an action target).
  if (ctx.targets.some((t) => t?.tokenUuid === phantTokDoc.uuid)) {
    log(`shield_redirect: ${phantActor.name} already in the target set — skipping`);
    return "failed";
  }

  { const g = canInsertTarget(phantActor, ctx.ar, { tokenUuid: phantTokDoc?.uuid });
    if (!g.ok) { cand.dropReason = g.reason; cand._insertRefused = true; warn(`shield_redirect: refused — ${g.reason}`); return "failed"; } }

  // remaining PV = the phantasm's current HP.
  const pv = Math.max(0, Number(phantActor?.system?.props?.current_hp ?? 0));

  // ── ADD the phantasm as a new slot, re-derived vs its own affinity/DR ──
  const { applyAffinityToDamage, snapshotTargetForToken } = await import("./snapshot.js");
  const phantSnap = snapshotTargetForToken(phantTokDoc);
  const per = (phantSnap && await rederiveTargetRow(ctx.ar, phantSnap))
    ?? recomputePerTargetForRedirect({ ar: ctx.ar, reactor: phantActor, reactorTok: phantTokDoc, applyAffinityToDamage });
  const defendedName = ctx.targets[defIdx]?.name ?? "?";
  const shieldedVia = { via: cand.carrierName ?? "Illusory Shield", reactorName: reactor.name, shielding: defendedName };
  per.shieldedVia = shieldedVia;
  ctx.targets.push({
    ...(phantSnap ?? {
      actorUuid: phantActor.uuid, tokenUuid: phantTokDoc.uuid, name: phantActor.name,
      tokenImg: phantTokDoc.texture?.src ?? phantActor.img, disposition: phantTokDoc.disposition, defense: per.defense,
    }),
    shieldedVia,
  });
  ctx.perTargets.push(per);

  // ── DAMAGE danger vs. pure CHECK/STATUS danger ───────────────────────────
  // RAW: the Phantasm "takes their place"; "any Checks that are part of the
  // danger will be performed against the Phantasm"; and for the defended creature
  // "all status effects related to the attack are nullified".
  //  • DAMAGE danger (Attack / damaging Spell): the phantasm soaks up to its PV
  //    and the OVERFLOW spills to the defended creature — so the defended KEEPS
  //    its slot (to receive that overflow) but is dropped from the hit list
  //    (statuses nullified). Recorded as a shieldLink → applyShieldSplit below.
  //  • CHECK / STATUS danger with NO damage (O'lmek's Stone Gaze: a DL 11 check →
  //    Petrify, delivered by the danger's OWN `save_check → apply_ae` chain over
  //    `action_targets`, not by the card's damage/hit pipeline): there is nothing
  //    to split. The phantasm — already added as a target above — takes the whole
  //    danger, so the chain's save is rolled against the PHANTASM; the defended is
  //    removed from the target set entirely, so it escapes both the check and the
  //    status. `action_targets` at RESOLVE is derived straight from `ar.targets`
  //    (state-handlers), so splicing the defended out here is exactly what drops
  //    it from the save. A shieldLink is NOT recorded (no damage → no split).
  const defTokenUuid = ctx.targets[defIdx]?.tokenUuid ?? null;
  const arKind = String(ctx.ar?.kind ?? "").toLowerCase();
  const arDmgType = String(ctx.ar?.damageType ?? "").trim().toLowerCase();
  // A weapon Attack always deals damage; a Skill/Spell deals damage iff it
  // declares a damage type (incl. the "Null" element — a non-empty type that
  // still deals damage). An empty type_damage (Stone Gaze) = a non-damage danger.
  const isDamageDanger = arKind === "attack" || (!!arDmgType && arDmgType !== "none");

  if (isDamageDanger) {
    (ctx.shieldLinks ??= []).push({
      phantasmTokenUuid: phantTokDoc.uuid,
      phantasmActorUuid: phantActor.uuid,
      phantasmName: phantActor.name,
      defendedTokenUuid: defTokenUuid,
      defendedActorUuid: defendedUuid,
      defendedName,
      pv,
      via: cand.carrierName ?? "Illusory Shield",
      // DEGRADED fallback only. The overflow's affinity code is derived by the engine
      // (deriveShieldOverflowAffinities: the defended's row re-derived as a forced hit),
      // so it never depends on the defended's own accuracy roll. If that derivation
      // fails, applyShieldSplit reads this map (snapshot.readAffinities: lowercase
      // element keys) for the action's element.
      defendedAffinities: ctx.targets[defIdx]?.affinities ?? null,
      element: String(ctx.ar?.damageType ?? "").trim().toLowerCase() || null,
    });
    // The defended KEEPS its target slot so applyShieldSplit can route the
    // phantasm's overflow damage into its perTargetResults row (RESOLVE's damage
    // loop reads perTargetResults, independent of action_targets). But RAW
    // nullifies EVERY OTHER consequence for it — statuses, saves, and any
    // `action_targets`-driven chain effect (a damaging attack that ALSO forces a
    // save / applies a rider). The on-hit rider path already skips it (dropped
    // from ar.hitTokenUuids by the split); this marks it so RESOLVE also drops it
    // from the `action_targets` consequence chain. See state-handlers ~L513.
    // REPLACE the slot, never mutate the element. `ctx.targets` is a SHALLOW
    // copy of `arSnapshot.targets` (see applyAcceptedCardMutations), and the
    // snapshot came from `freezeActionResult`, which deep-freezes every target
    // object. Assigning a property to one therefore throws in strict mode (ES
    // modules always are) — observed 4x in a single battle, each throw aborting
    // the whole recomputeTargetPreviews pass, so the card silently stopped
    // repainting for the shield. The array itself is a fresh copy, so writing
    // the INDEX is safe.
    const dMark = ctx.targets.findIndex((t) => t?.actorUuid === defendedUuid);
    if (dMark !== -1) ctx.targets[dMark] = { ...ctx.targets[dMark], shieldedOutOfChain: true };
    log(`shield_redirect: ${phantActor.name} (PV ${pv}) interposes for ${defendedName}; overflow → ${defendedName} forced, other effects nullified (via ${shieldedVia.via})`);
  } else {
    // Full redirect: drop the defended from the action's target set so its own
    // save_check/apply_ae chain no longer sees it (the check goes to the phantasm,
    // which stays in the set). Splice both parallel arrays by the defended's ids.
    const dIdx = ctx.targets.findIndex((t) => t?.actorUuid === defendedUuid);
    if (dIdx !== -1) ctx.targets.splice(dIdx, 1);
    const pIdx = ctx.perTargets.findIndex(
      (p) => (defTokenUuid && p?.tokenUuid === defTokenUuid) || p?.actorUuid === defendedUuid,
    );
    if (pIdx !== -1) ctx.perTargets.splice(pIdx, 1);
    log(`shield_redirect: ${phantActor.name} takes ${defendedName}'s place vs a non-damage danger — check performed against the Phantasm; ${defendedName} removed from the action (via ${shieldedVia.via})`);
  }
  return "applied";
}

// ── Life Thread (Tailor · Shared Attribution, effect_kind "life_thread") ──────
// A foe's damaging action targets the Tailor or the Tailor's Model (not both).
// RAW: reduce the incoming damage by SL BEFORE affinities, then split it evenly
// between the two. Approved order (plan pick sa-order): −SL, then the hit's own
// target's affinities, then the HP loss is split; an odd point stays on the target.
// Here (Phase 1): a "reduce SL" op on the defended row (Spiritual Fortress's path:
// folded into resolveIncomingReduction, so before affinities) and the PARTNER added
// as a new slot, marked out of the consequence chain. The split itself runs after
// the recompute (applyLifeThreadSplit), on the defended row's final number.
// Massive actions fail safe (no split), like the shield.
async function applyLifeThreadMutation(ctx, cand, row) {
  cand._insertRefused = false;
  const reactor = cand.reactorActorUuid ? await fromUuid(cand.reactorActorUuid).catch(() => null) : null;
  if (!reactor) return "failed";
  const R = await import("../tailor/tailor-rules.js");
  const model = R.modelOf(reactor);
  if (!model) { log(`life_thread: ${reactor.name} has no Model`); return "failed"; }
  const subj = cand.subjectActorUuid ?? cand.payloadAtFire?.subjectActorUuid ?? null;
  const defendedUuid = subj === model.uuid ? model.uuid : subj === reactor.uuid ? reactor.uuid : null;
  if (!defendedUuid) return "failed";
  const partner = defendedUuid === reactor.uuid ? model : reactor;
  if (await actionIsMassive(ctx.ar)) { log("life_thread: Massive action — no split"); return "failed"; }
  const defIdx = ctx.targets.findIndex((t) => t?.actorUuid === defendedUuid);
  if (defIdx === -1) return "failed";
  if (ctx.targets.some((t) => t?.actorUuid === partner.uuid)) { log(`life_thread: ${partner.name} is already a target`); return "failed"; }
  const partnerTok = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === partner.uuid)?.document
    ?? partner?.getActiveTokens?.()?.[0]?.document ?? null;
  if (!partnerTok) { warn(`life_thread: ${partner.name} has no token`); return "failed"; }
  { const g = canInsertTarget(partner, ctx.ar, { tokenUuid: partnerTok.uuid });
    if (!g.ok) { cand.dropReason = g.reason; cand._insertRefused = true; warn(`life_thread: refused — ${g.reason}`); return "failed"; } }

  const sl = R.slOf(reactor, R.SKILLS.shared) || 1;
  const via = cand.carrierName ?? "Life Thread";
  // −SL before affinities on the defended row (re-entrant: a second pass replaces its own op).
  const { applyAdjustOp } = await import("./skill-formulas.js");
  const pt = ctx.perTargets[defIdx];
  if (pt) {
    const prior = pt.damageOverride ?? null;
    const priorOps = (Array.isArray(prior?.ops) ? prior.ops : []).filter((o) => o?.via !== "Life Thread");
    const oldDmg = Math.max(0, Number(pt.damage ?? 0) || 0);
    const newDmg = Math.max(0, Math.floor(applyAdjustOp(oldDmg, "reduce", sl)));
    const baseFrom = prior ? Number(prior.from ?? oldDmg) : oldDmg;
    ctx.perTargets[defIdx] = { ...pt, damage: newDmg,
      damageOverride: { from: baseFrom, to: newDmg, op: "reduce", amount: sl, ops: [...priorOps, { op: "reduce", amount: sl, via: "Life Thread" }], via: "Life Thread", reactorName: reactor.name } };
  }
  // The partner joins as a slot; its number is set by the split, never by its own Defense or affinity.
  const { applyAffinityToDamage, snapshotTargetForToken } = await import("./snapshot.js");
  const snap = snapshotTargetForToken(partnerTok);
  const per = (snap && await rederiveTargetRow(ctx.ar, snap))
    ?? recomputePerTargetForRedirect({ ar: ctx.ar, reactor: partner, reactorTok: partnerTok, applyAffinityToDamage });
  const defendedName = ctx.targets[defIdx]?.name ?? "?";
  per.lifeThreadOf = defendedName;
  ctx.targets.push({
    ...(snap ?? { actorUuid: partner.uuid, tokenUuid: partnerTok.uuid, name: partner.name, tokenImg: partnerTok.texture?.src ?? partner.img,
      disposition: partnerTok.disposition, defense: per.defense }),
    lifeThreadOf: defendedName, shieldedOutOfChain: true,
  });
  ctx.perTargets.push(per);
  (ctx.lifeLinks ??= []).push({
    defendedTokenUuid: ctx.targets[defIdx]?.tokenUuid ?? null, defendedActorUuid: defendedUuid, defendedName,
    partnerTokenUuid: partnerTok.uuid, partnerActorUuid: partner.uuid, partnerName: partner.name, sl, via,
  });
  log(`life_thread: ${reactor.name} sews ${defendedName} ↔ ${partner.name} (−${sl} before affinities, then split)`);
  return "applied";
}

// Life Thread split, AFTER the per-target recompute: the defended row's final damage
// (−SL and its own affinity already in) is halved; the partner takes the floor half,
// FORCED (no Defense, no affinity of its own), and is kept off the hit list so the
// action's on-hit statuses don't reach it. A miss / immune / absorb splits nothing.
// Pure — exported for the headless harness.
export function applyLifeThreadSplit(perTargetResults, hitTokenUuids, lifeLinks) {
  const rows = Array.isArray(perTargetResults) ? perTargetResults.map((r) => ({ ...r })) : [];
  let hits = Array.isArray(hitTokenUuids) ? [...hitTokenUuids] : null;
  for (const link of lifeLinks ?? []) {
    const def = rows.find((r) => r.tokenUuid === link.defendedTokenUuid);
    const par = rows.find((r) => r.tokenUuid === link.partnerTokenUuid);
    if (!par) continue;
    const code = String(def?.affinity ?? "NE").toUpperCase();
    const total = def?.hit && code !== "AB" ? Math.max(0, Number(def.damage) || 0) : 0;
    const half = Math.floor(total / 2);
    if (def && half > 0) {
      def.damage = total - half;
      def.damageModParts = [...(Array.isArray(def.damageModParts) ? def.damageModParts : []).map((p) => ({ ...p })),
        { source: `Life Thread (${link.partnerName} takes half)`, amount: -half }];
      def.lifeThread = { partner: link.partnerName, kept: total - half, shared: half };
    }
    par.damage = half;
    par.rawDamage = half;
    par.hit = half > 0;
    par.affinity = "NE";
    if (def?.element) par.element = def.element;
    par.damageModParts = half > 0 ? [{ source: `Life Thread: half of ${link.defendedName}'s hit`, amount: half }] : [];
    par.lifeThread = { with: link.defendedName, shared: half };
    if (hits) hits = hits.filter((u) => u !== link.partnerTokenUuid);
    log(`life_thread split: ${link.defendedName} ${total} → ${total - half}; ${link.partnerName} takes ${half} (forced, no statuses)`);
  }
  return { perTargetResults: rows, hitTokenUuids: hits };
}

// PV-capped split for every shield_redirect link, applied AFTER the per-target
// recompute (it needs the recomputed phantasm damage). For each link:
//   - the phantasm takes the hit NORMALLY (its DEF/MDEF + affinity already applied
//     by the recompute) and soaks min(incoming, PV); overflow = max(0, incoming −
//     PV). It stays in the hit list, so as the new hit target it can take the
//     attack's on-hit statuses.
//   - the OVERFLOW passes to the DEFENDED creature ("remaining damage goes to the
//     defended creature"), applied FORCED: a forced hit (bypasses the defended
//     creature's own DEF/MDEF — the attack rolled against the phantasm, not it), but
//     the defended creature's OWN affinity applies to the overflow (ruling 2026-12-06:
//     Resist halves, Immune zeroes, Vulnerable doubles, Absorb heals), exactly as its
//     own row would be treated. Ruling 2026-12-06 (2): its OWN FLAT damage reduction also
//     applies to the overflow (link.overflowReductionParts, derived by the engine in
//     deriveShieldOverflowAffinities), in the order a normal row runs: Massive share ->
//     flat/% reduction -> ... -> affinity. So the order here is: overflow -> flat
//     reduction (clamp 0) -> affinity. Percent reduction / class mults are NOT re-run.
//     The defended creature is dropped from the hit list so the attack's on-hit
//     statuses are nullified for it (only-defended-escapes-statuses).
// Returns fresh { perTargetResults, hitTokenUuids }.
// Exported for the headless unit harness (pure function — no Foundry deps).
export function applyShieldSplit(perTargetResults, hitTokenUuids, shieldLinks) {
  const rows = Array.isArray(perTargetResults) ? perTargetResults.map((r) => ({ ...r })) : [];
  let hits = Array.isArray(hitTokenUuids) ? [...hitTokenUuids] : null;
  for (const link of shieldLinks ?? []) {
    const phantRow = rows.find((r) => r.tokenUuid === link.phantasmTokenUuid);
    if (!phantRow) continue;
    const incoming = phantRow.hit ? Math.max(0, Number(phantRow.damage) || 0) : 0;
    const absorbed = Math.min(incoming, Math.max(0, Number(link.pv) || 0));
    const overflow = Math.max(0, incoming - absorbed);
    // The defended's OWN flat reduction parts (negative amounts = reduction), engine-derived.
    const redParts = (Array.isArray(link.overflowReductionParts) ? link.overflowReductionParts : [])
      .filter((p) => p && Number.isFinite(Number(p.amount)) && Number(p.amount) !== 0)
      .map((p) => ({ source: String(p.source ?? "Reduction"), amount: Number(p.amount) }));
    const reduced = overflow > 0 ? Math.max(0, overflow + redParts.reduce((s, p) => s + p.amount, 0)) : 0;
    // Phantasm soaks up to its PV (stays in the hit list → can take statuses).
    phantRow.damage = absorbed;
    phantRow.shieldAbsorbed = absorbed;
    // Defended creature: takes the overflow, FORCED (bypasses its DEF/MDEF) with ITS OWN
    // affinity applied to that amount; statuses nullified (dropped from the hit list).
    const defRow = rows.find((r) => r.tokenUuid === link.defendedTokenUuid);
    if (defRow) {
      // Flat rows carry `element` only when a reaction overrode it (flattenRow).
      const element = phantRow.element ?? defRow.element ?? null;
      // The code comes from the engine: the defended's row re-derived as a FORCED hit
      // (deriveShieldOverflowAffinities), i.e. the same resolver a hit row uses — element
      // affinity, status folds, reaction element override, Crush/Expose pass, class
      // absorb. It does not depend on the defended's own accuracy roll.
      let code = link.overflowAffinity ? String(link.overflowAffinity) : null;
      if (!code) {
        // Degraded fallback (the derivation failed): a hit row's own code is still the
        // resolver's output; otherwise the snapshot's map (lowercase element keys).
        const key = String(element ?? link.element ?? "").trim().toLowerCase();
        code = (defRow.hit && defRow.affinity)
          ? String(defRow.affinity)
          : String(link.defendedAffinities?.[key] ?? defRow.affinity ?? "NE");
        warn(`shield_redirect split: no engine-derived affinity for ${link.defendedName}; fallback ${code}`);
      }
      defRow.damage = applyAffinityToOverflow(reduced, code);   // AB keeps the amount; RESOLVE heals by the code
      defRow.affinity = code;
      defRow.hit = reduced > 0;      // forced hit bypasses the defended's DEF/MDEF
      if (element) defRow.element = element;
      // Card breakdown: the overflow was sized on the PHANTASM's hit, so the defended's
      // own parts (its unshielded share) no longer describe it. Show the phantasm's
      // parts, its affinity step if it moved the number, and what it absorbed, so
      // rawDamage (pre-affinity for the defended) = the overflow.
      const parts = (Array.isArray(phantRow.damageModParts) ? phantRow.damageModParts : []).map((p) => ({ ...p }));
      const phantPre = Number(phantRow.rawDamage);
      if (Number.isFinite(phantPre) && phantPre !== incoming) {
        parts.push({ source: `${link.phantasmName} affinity (${phantRow.affinity ?? "NE"})`, amount: incoming - phantPre });
      }
      if (absorbed > 0) parts.push({ source: `Absorbed by ${link.phantasmName} (${link.via})`, amount: -absorbed });
      // The defended's own flat reduction on the overflow (its real source labels). Only the
      // part that actually bit is listed, so the tooltip still adds up when it clamps at 0.
      if (overflow > 0) {
        let left = overflow;
        for (const p of redParts) {
          const amt = Math.max(-left, p.amount);
          if (amt !== 0) parts.push({ source: p.source, amount: amt });
          left += amt;
        }
      }
      defRow.damageModParts = parts;
      defRow.rawDamage = reduced;   // pre-affinity for the defended
      defRow.shieldedBy = { name: link.phantasmName, absorbed, overflow, via: link.via, ...(redParts.length ? { reduced } : {}) };
      if (hits) hits = hits.filter((u) => u !== link.defendedTokenUuid);
    }
    log(`shield_redirect split: ${link.phantasmName} soaks ${absorbed}/${link.pv}; overflow ${overflow}${reduced !== overflow ? ` (after own reduction ${reduced})` : ""} → ${link.defendedName} (forced, ${defRow ? defRow.affinity : "n/a"}); statuses nullified`);
  }
  return { perTargetResults: rows, hitTokenUuids: hits };
}

// The affinity code each shielded creature's OWN row gets when this action hits it,
// derived by the engine: the defended's row is re-derived alone as a FORCED hit
// (gmHitOverrides) with the same accepted reactions, so it runs the same resolver a
// hit row runs (element affinity incl. status folds, reaction element override,
// Crush/Expose pass, class absorb). One path for every case, so the overflow's code
// never depends on the defended's own accuracy roll (a missed flat row reads "NE").
// Also yields the defended's own FLAT reduction parts (ruling 2026-12-06 (2)): the parts of
// that same forced row's `incomingBreakdown` which are flat damage reduction. Returns
// Map(defendedTokenUuid -> { code, reductionParts }); a link with no entry falls back in
// applyShieldSplit (and logs it).
// `recompute` is the SAME recomputeActionProfile the caller's full re-derive used
// (one import seam, so a test fork that stubs it covers this pass too).
// The flat damage-reduction parts on the defended's forced row. Nothing is re-implemented:
// the row's own `incomingBreakdown` (its real parts, after the Massive share) is the source
// of truth for WHAT applied (so Crush, which skips reduction, yields none). To tell the flat
// reduction parts from crit / efficiency / Vulnerable parts (labels are AE names, so no
// string rule works) each is matched against what the engine's own resolveIncomingReduction
// reports for this actor (range unknown here -> null/melee/ranged, max multiplicity) minus
// the percent part (`Reduction (N%)`: depends on the raw size, left alone).
async function deriveFlatReductionParts(profile, link) {
  const eff = profile?.perTarget?.[0]?.effects?.find?.((x) => x?.type === "resource_delta" && x.damageClass === "primary");
  const incoming = Array.isArray(eff?.incomingBreakdown) ? eff.incomingBreakdown : [];
  if (!eff || !incoming.length || eff.resource === "mp") return [];
  const actor = await fromUuid(link.defendedActorUuid).catch(() => null);
  if (!actor) return [];
  const { resolveIncomingReduction } = await import("./skill-formulas.js");
  const key = (p) => `${p.source}|${p.amount}`;
  const cand = new Map();
  for (const range of [null, "melee", "ranged"]) {
    const here = new Map();
    for (const p of resolveIncomingReduction({ actor, elementType: eff.element, range, raw: Number(eff.outgoing) || 0 }).parts) {
      if (/^Reduction \(-?\d+(\.\d+)?%\)$/.test(String(p.source))) continue;
      here.set(key(p), (here.get(key(p)) ?? 0) + 1);
    }
    for (const [k, n] of here) cand.set(k, Math.max(cand.get(k) ?? 0, n));
  }
  const out = [];
  for (const p of incoming) {
    const k = key(p);
    if ((cand.get(k) ?? 0) > 0) { cand.set(k, cand.get(k) - 1); out.push({ source: p.source, amount: p.amount }); }
  }
  return out;
}

async function deriveShieldOverflowAffinities({ recompute, ar, targets, links, accepted, round = 0, grantOverride = null }) {
  const out = new Map();
  if (typeof recompute !== "function" || !ar || !Array.isArray(links) || !links.length) return out;
  for (const link of links) {
    const tok = link?.defendedTokenUuid;
    if (!tok || out.has(tok)) continue;
    const target = (targets ?? []).find((t) => t?.tokenUuid === tok);
    if (!target) continue;   // the GM removed the defended: nothing to route the overflow to
    try {
      const d = await recompute({
        ar, targets: [target], acceptedReactions: accepted, round, grantOverride,
        gmHitOverrides: { [tok]: true }, withProfile: true,
      });
      const row = Array.isArray(d?.perTargetResults) ? d.perTargetResults[0] : null;
      if (row?.hit && row.affinity) {
        let reductionParts = [];
        try { reductionParts = await deriveFlatReductionParts(d?._profile, link); }
        catch (e) { warn(`shield_redirect: flat-reduction derivation for ${link.defendedName} threw`, e); }
        out.set(tok, { code: String(row.affinity), reductionParts });
      }
      else warn(`shield_redirect: forced-hit derivation for ${link.defendedName} returned no hit row`);
    } catch (e) { warn(`shield_redirect: forced-hit derivation for ${link.defendedName} threw`, e); }
  }
  return out;
}

// ── Accuracy adjustment (effect_kind: "adjust_accuracy") ─────────────────
// Action-level mutation: rewrite the in-flight Accuracy Check total, then
// recompute every target's hit/miss against the new total. The accuracy
// equivalent of `adjust_damage`, but action-scoped (one roll) rather than
// per-target. Crossfire `set`s it to 0 so a ranged attack "fails
// automatically against all targets".
//   { effect_kind: "adjust_accuracy",
//     accuracy_operation: "set" | "add" | "subtract",   // default "set"
//     accuracy_amount:    <number | formula> }          // the operand
const ACCURACY_OPS = new Set(["set", "add", "subtract"]);
function applyAccuracyOp(total, op, amount) {
  switch (op) {
    case "add":      return total + amount;
    case "subtract": return total - amount;
    case "set":      return amount;
    default:         return total;
  }
}

// Resolve the reactor + carrier SKILL for a performer/self OR third-party
// card-mutation reaction, so a formula in the row (`SL`, payload-derived ids)
// evaluates against the right actor + skill. Performer-side (self) reactions
// carry NO `reactorActorUuid` (only the third-party scan stamps it) — the
// reactor IS the action-taker. The carrier is an Item (skill/weapon reaction)
// or an AE; an AE-carried reaction resolves its origin skill via
// `directorAppliedBy.skillUuid` (then the AE's parent item). Mirrors
// firePreAcceptedCandidate's skill resolution. Shared by adjust_accuracy +
// adjust_grant so `SL` doesn't fall back to 1.
async function resolveReactionReactorSkill(ctx, cand) {
  let reactor = cand?.reactorActorUuid
    ? await fromUuid(cand.reactorActorUuid).catch(() => null)
    : null;
  if (!reactor) {
    const takerUuid = ctx?.ar?.attackerActorRef ?? ctx?.ar?.attacker?.actorUuid ?? null;
    if (takerUuid) reactor = await fromUuid(takerUuid).catch(() => null);
  }
  const carrier = cand?.carrierUuid
    ? await fromUuid(cand.carrierUuid).catch(() => null)
    : null;
  let skill = null;
  if (carrier?.documentName === "Item") {
    skill = carrier;
  } else if (carrier?.documentName === "ActiveEffect") {
    const sUuid = carrier.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.skillUuid;
    skill = (sUuid ? await fromUuid(sUuid).catch(() => null) : null)
      ?? (carrier.parent?.documentName === "Item" ? carrier.parent : null);
  }
  return { reactor, skill };
}

// Override the action's Accuracy total and recompute hit/miss for every
// existing target against its own defense. Damage is only re-derived on the
// MISS side (zeroed) — Crossfire's `set 0` makes everything miss, which is the
// only operation in use today. (A future `add`/positive that flips a miss to a
// hit would need full HR/damage recompute; left out until a skill needs it.)
// Records `ctx.accuracyOverride` so the caller + card UI can show "Blocked".
async function applyAdjustAccuracyMutation(ctx, cand, row) {
  // No accuracy check → the action auto-hits every target (roll is null,
  // hitTokenUuids = all targets). Rewriting a non-existent total to compare
  // against defense would flip those guaranteed hits to misses, so bail — the
  // same guard check_reroll / set_check_die already use.
  if (!ctx.ar?.roll) { log("adjust_accuracy: no accuracy roll on this action — skipping (auto-hit)"); return "failed"; }

  const { readAdjustment } = await import("./skill-formulas.js");
  const { op, amountFormula } = readAdjustment(row, "accuracy", { defaultOp: "set" });
  if (!ACCURACY_OPS.has(op)) {
    warn(`adjust_accuracy: unknown accuracy_operation "${op}" — skipping`);
    return "failed";
  }

  // Resolve the operand. A bare number short-circuits; otherwise evaluate the
  // formula against the reactor + the candidate's fire-time payload (so e.g.
  // SL / payload-derived values work).
  let amount = Number(amountFormula);
  if (!Number.isFinite(amount)) {
    try {
      const { reactor, skill: skillForResolver } = await resolveReactionReactorSkill(ctx, cand);
      const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
      const resolver = buildSkillResolver({
        actor: reactor,
        payload: cand?.payloadAtFire ?? null,
        skill: skillForResolver,
        round: ctx.ar?.round ?? 0,
      });
      amount = Number(evaluateFormula(amountFormula, resolver)) || 0;
    } catch (e) {
      warn("adjust_accuracy: formula eval threw — treating amount as 0", e);
      amount = 0;
    }
  }

  // Compose with any prior adjust_accuracy this card-mutation pass: the op
  // applies to the RUNNING total (prior `to`), not the raw roll, so multiple
  // sources stack. `from` stays the original roll total; `parts` itemizes each
  // source so the hover breakdown renders them like checkBonusParts / damage
  // bonus. (A `set`/block op — Crossfire — isn't an additive part.)
  const prev = ctx.accuracyOverride;
  const baseTotal = Number(prev?.from ?? ctx.ar?.roll?.total ?? 0);
  const runningTotal = Number(prev?.to ?? ctx.ar?.roll?.total ?? 0);
  const newTotal = applyAccuracyOp(runningTotal, op, amount);
  const stepDelta = newTotal - runningTotal;
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";
  const isCrit = !!ctx.ar?.roll?.isCrit;

  for (let i = 0; i < ctx.perTargets.length; i++) {
    const pt = ctx.perTargets[i];
    if (!pt) continue;
    const def = Number(pt.defense ?? 10);
    // Decide this target's hit against the composed total (shared rule: crit
    // hits, fumble misses, else total ≥ def — and a checkless action auto-hits).
    const newHit = decideHit(ctx.ar?.roll, newTotal, def);
    // Fickle: the % this row shows moves with the composed total. Absent on a
    // normal action (checkHitChance returns null), so the row shape is unchanged.
    const newChance = checkHitChance(ctx.ar?.roll, newTotal, def);
    const nextRow = {
      ...pt,
      hit: newHit,
      crit: isCrit && newHit,
      rawDamage: newHit ? pt.rawDamage : 0,
      damage: newHit ? pt.damage : 0,
      accuracyBlocked: !newHit,
    };
    if (newChance == null) delete nextRow.hitChance; else nextRow.hitChance = newChance;
    ctx.perTargets[i] = nextRow;
  }

  const parts = Array.isArray(prev?.parts) ? [...prev.parts] : [];
  if (op !== "set" && stepDelta !== 0) parts.push({ source: via, amount: stepDelta });
  ctx.accuracyOverride = {
    from: baseTotal,
    to: newTotal,
    blocked: newTotal <= 0,
    via,
    reactorName: cand?.reactorActorName ?? null,
    parts,
    // A dice swap earlier in the pass (Divination) stays on record, so the card still shows the new dice.
    ...(prev?.rerolled && prev?.newRoll ? { rerolled: true, newRoll: prev.newRoll } : {}),
  };
  log(`adjust_accuracy: ${op} ${amount} — total ${runningTotal} → ${newTotal} (via ${via})`);
  return "applied";
}

// A dice swap (check_reroll / set_check_die) REPLACES the dice, never the additive
// bonuses the pass already folded (Spellweave "+1 Accuracy per Resonance"): those
// stay in `parts` and on top of the new dice's total. Before, the swap rebuilt the
// override from scratch, so a bonus read before it was lost from the total, and the
// card's breakdown (rerolled branch) never listed a bonus read after it (Keren,
// session 2026-12-19: right total, Spellweave missing from the breakdown).
export function diceSwapOverride(prev, { from, to, via, reactorName = null, newRoll }) {
  const parts = Array.isArray(prev?.parts) ? prev.parts.filter((p) => p && !p.gm) : [];
  const add = parts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const total = Number(to) + add;
  return {
    from: Number(prev?.from ?? from),
    to: total,
    blocked: total <= 0,
    via,
    reactorName,
    rerolled: true,
    newRoll,
    ...(parts.length ? { parts } : {}),
  };
}

// The accuracy fieldset's roll after a dice swap: the new dice, plus every additive
// part the pass carried (listed in the breakdown and counted in the total).
export function rerolledAccuracyRoll(ov) {
  const base = { ...(ov?.newRoll ?? {}) };
  const parts = Array.isArray(ov?.parts) ? ov.parts.filter((p) => p && Number(p.amount) !== 0) : [];
  if (!parts.length) return base;
  const sum = parts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return {
    ...base,
    checkBonus: (Number(base.checkBonus) || 0) + sum,
    checkBonusParts: [...(base.checkBonusParts ?? []), ...parts],
    total: Number.isFinite(Number(ov?.to)) ? Number(ov.to) : (Number(base.total) || 0) + sum,
  };
}

// ── Baked dice (a roll-changing reaction an Invoke was built on) ──────────
// check_reroll / set_check_die REPLACE dice, and the mutation pass re-applies them
// from the action's base roll on every preview and again at CONFIRM. An Invoke
// (Trait reroll / Bond bonus) rewrites that base roll — so an invoke made AFTER
// Lucky Seven started from the pre-swap dice and the card reverted the swap, and
// Divination's memoized roll overwrote a later Trait reroll at commit. Order
// matters for a dice REPLACEMENT, so the invoke must start from the dice on the
// card: bakeReactionRoll folds the reaction-mutated roll into the base, and the
// baked reactions stop touching the dice on later passes. Their deferred durable
// writes (Lucky Seven's old-face writeback) are carried on the bake record and
// still commit exactly once. Keyed like the card's decision map.
function reactionKey(cand) {
  return `${cand?.rowKey ?? ""}:${cand?.carrierUuid ?? ""}`;
}

// A baked reaction's dice are already in ctx.ar.roll: re-queue its deferred
// writes and report it applied without touching the roll. Null when not baked.
// `bakedRollReactions` is an ARRAY of { key, chargeWrites }, not a map keyed by
// reaction: the keys embed UUIDs, and the actionResult is persisted through
// setFlag, whose expandObject would split a dotted key into nested objects.
function replayBakedRollReaction(ctx, cand) {
  const key = reactionKey(cand);
  const list = Array.isArray(ctx.ar?.bakedRollReactions) ? ctx.ar.bakedRollReactions : [];
  const baked = list.find((b) => b?.key === key);
  if (!baked) return null;
  const writes = Array.isArray(baked.chargeWrites) ? baked.chargeWrites : [];
  if (writes.length) (ctx.chargeWrites ??= []).push(...writes);
  return "applied";
}

function noteRollChanger(ctx, cand) {
  const key = reactionKey(cand);
  if (!(ctx.rollChangers ??= []).includes(key)) ctx.rollChangers.push(key);
}

// Fold the dice-replacing reactions of a mutation pass (applyTargetSetMutation's
// `reactionRoll` / `rollChangers` / `chargeWrites`) into the action's base roll.
// Pure — returns `ar` itself when there is nothing to bake.
export function bakeReactionRoll(ar, mutation) {
  const changers = Array.isArray(mutation?.rollChangers) ? mutation.rollChangers : [];
  if (!ar?.roll || !mutation?.reactionRoll || !changers.length) return ar;
  const writes = Array.isArray(mutation.chargeWrites) ? mutation.chargeWrites : [];
  const baked = (Array.isArray(ar.bakedRollReactions) ? ar.bakedRollReactions : [])
    .filter((b) => !changers.includes(b?.key));
  for (const key of changers) {
    baked.push({ key, chargeWrites: writes.filter((w) => w?.reactionKey === key) });
  }
  return { ...ar, roll: mutation.reactionRoll, bakedRollReactions: baked };
}

// Memoized reroll results. check_reroll's rerollDice is RANDOM, and the mutation
// runs at least twice for one reaction — once for the card PREVIEW (each pill
// toggle) and again at the CONFIRM COMMIT. Rolling fresh each time makes the card
// show one result and the target take another. We cache the first rolled result
// per (action-instance, reaction) and reuse it for every later pass, so preview ==
// commit == applied. Key = actionResult._instanceId (stable across re-freezes) +
// the reaction's identity. Entries are self-retiring (a resolved card's _instanceId
// never recurs); a hard cap bounds the map as a backstop. Reusing it on a
// decline→re-accept is also correct RAW — one reroll yields one result, no
// re-rolling until you like it.
// Stored on globalThis so it is SHARED across module instances: the preview and the
// commit each dynamic-import card-mutations.js with a different `?cb=<Date.now()>`
// (the BD live-edit cache-bust pattern), so a plain module-scoped Map would give each
// pass its OWN cache and defeat the memo. The global survives the re-imports.
const _checkRerollCache = (globalThis.__fudCheckRerollCache ??= new Map());
const CHECK_REROLL_CACHE_CAP = 128;
function checkRerollKey(ctx, cand) {
  const inst = ctx?.ar?._instanceId ?? "";
  return `${inst}::${cand?.rowKey ?? ""}::${cand?.carrierUuid ?? ""}::${cand?.reactorActorUuid ?? ""}`;
}

// ── Check reroll (effect_kind: "check_reroll") ───────────────────────────
// Divination (Entropist): a reactor forces the ACTION-TAKER to reroll BOTH
// accuracy dice. Its ONE job is to reroll the Check and reflect the new result —
// it swaps the action's roll, recomputes each target's hit/miss against the new
// total, and reports the change through the SAME `accuracyOverride` channel as
// adjust_accuracy (so the card re-renders identically — now showing the REAL new
// dice, carried on `newRoll`). It deliberately does NOTHING else: charges are the
// carrier AE's concern (its lifetimeMode "on_activation" tick in
// firePreAcceptedCandidate is the sole consumer — one tick per accepted reroll),
// not this mutation's. RAW gate: cannot reroll a Critical or a Fumble (self-guarded
// → "failed"; the pill's condition also hides it, so it's never accepted there). NB:
// damage/HR is NOT recomputed from the new dice (the hit→miss flip is the meaningful
// effect); a still-hitting reroll keeps the original HR.
async function applyCheckRerollMutation(ctx, cand, row) {
  const baked = replayBakedRollReaction(ctx, cand);
  if (baked) return baked;
  const roll = ctx.ar?.roll;
  if (!roll) { warn("check_reroll: no accuracy roll on this action — skipping"); return "failed"; }
  // `allow_fumble` (row opt-in): gear whose text rerolls a Fumble (Gambler's Dice,
  // 2026-11-25). A Critical is still never rerolled.
  const allowFumble = row?.allow_fumble === true || String(row?.allow_fumble ?? "").toLowerCase() === "true";
  if (roll.isCrit || (roll.isFumble && !allowFumble)) { log("check_reroll: roll is a Critical/Fumble — cannot reroll (RAW)"); return "failed"; }

  // The action-taker owns the dice being rerolled (fumble threshold etc.).
  const attackerUuid = ctx.ar?.attackerActorRef ?? ctx.ar?.attacker?.actorUuid ?? null;
  let attacker = null;
  try { attacker = attackerUuid ? await fromUuid(attackerUuid) : null; } catch {}

  // Roll ONCE per (action-instance, reaction) and reuse — see _checkRerollCache.
  // The preview and the commit are separate calls; a fresh random roll in each
  // would desync the card from what's applied.
  const cacheKey = checkRerollKey(ctx, cand);
  const haveInstance = !!ctx?.ar?._instanceId;
  let newRoll = haveInstance ? _checkRerollCache.get(cacheKey) : null;
  if (!newRoll) {
    try {
      const { rerollDice } = await import("./invoke/invoke-core.js");
      newRoll = await rerollDice({ roll, choice: "AB", actor: attacker });
    } catch (e) {
      warn("check_reroll: rerollDice threw — skipping", e);
      return "failed";
    }
    // `keep_fumble_fp` (Gambler's Dice): rerolling a Fumble still pays the Fabula
    // Point the Fumble earned — the ledger only sees the FINAL roll, which is no
    // longer a fumble. Inside the roll-once block, so preview + commit pay once.
    const keepFp = row?.keep_fumble_fp === true || String(row?.keep_fumble_fp ?? "").toLowerCase() === "true";
    if (roll.isFumble && allowFumble && keepFp && attacker) {
      try { await globalThis.FabulaLedger?.api?.fumble?.(attacker, { via: "reroll" }); }
      catch (e) { warn("check_reroll: fumble FP award threw", e); }
    }
    if (haveInstance) {
      if (_checkRerollCache.size >= CHECK_REROLL_CACHE_CAP) {
        const oldest = _checkRerollCache.keys().next().value;
        if (oldest !== undefined) _checkRerollCache.delete(oldest);
      }
      _checkRerollCache.set(cacheKey, newRoll);
    }
  }

  const newTotal = Number(newRoll?.total ?? 0);
  const via      = cand?.carrierName ?? cand?.reactorActorName ?? "Divination";

  // Swap the action's roll to the rerolled one — and stop there. applyTargetSetMutation
  // feeds THIS roll into recomputeActionProfile (the shared, built-in recalc), which
  // re-derives total / HR / crit / fumble / hit / damage for EVERY target from the new
  // dice. So we deliberately do NOT touch ctx.perTargets here — the recompute owns the
  // result, exactly like an accuracy adjustment; a reroll just hands it different dice.
  // accuracyOverride carries `newRoll` for the accuracy fieldset display + `to` for the
  // blocked/negated check. A reroll REPLACES the dice (not an additive modifier), so it
  // has no `parts`.
  ctx.ar = { ...ctx.ar, roll: newRoll };
  ctx.accuracyOverride = diceSwapOverride(ctx.accuracyOverride, {
    from: Number(roll.total ?? 0),
    to: newTotal,
    via,
    reactorName: cand?.reactorActorName ?? null,
    newRoll,
  });
  noteRollChanger(ctx, cand);

  log(`check_reroll:${roll.rA}+${roll.rB}=${roll.total} → ${newRoll.rA}+${newRoll.rB}=${newTotal} (via ${via})`);
  return "applied";
}

// ── Set check die (effect_kind: "set_check_die") ─────────────────────────
// Replace ONE of the action's rolled dice with a value, then let the shared
// recompute re-derive the whole card from the new dice. A GENERIC check-mutation
// primitive (no skill hardcoded): the value can be a literal/formula, or — when
// the formula is blank — the CARRIER AE's own charge, which turns that AE into a
// stored "die value". With `writeback_carrier_charge`, the replaced die's OLD face
// is written back to the carrier's charge, so the stored value MUTATES on each use
// (a die that "remembers" its swaps). The set is DETERMINISTIC (unlike
// check_reroll's random reroll), so no result memo is needed; the only
// non-card-state effect — the charge writeback — is DEFERRED to the commit path via
// the generic `ctx.chargeWrites` channel (applied EXACTLY once, never on a preview
// pass). Reports through the same `accuracyOverride` (`rerolled`) channel as
// check_reroll so the card repaints accuracy + headline damage + per-target result
// from the new dice via the one shared recompute.
//
// First user: Hina's Lucky Seven (carrier = a permanent "Lucky Number" AE whose
// charge starts at 7 — replace a die with it; the old face becomes the new lucky
// number). RAW-impossible values (a 7 on a d6) are allowed — no clamp to die faces.
//
//   { effect_kind: "set_check_die",
//     which_die: "A" | "B",                  // which rolled die to replace
//     die_value: <number|formula>,           // value to set; blank → carrier charge
//     writeback_carrier_charge: <bool> }     // old face → carrier AE charge (mutate)
// RAW gate (also enforced by the reaction condition): a rolled, non-crit,
// non-fumble Check.
async function applySetCheckDieMutation(ctx, cand, row) {
  // Before the crit/fumble gate: a baked swap may itself have made the crit.
  const baked = replayBakedRollReaction(ctx, cand);
  if (baked) return baked;
  const roll = ctx.ar?.roll;
  if (!roll) { warn("set_check_die: no accuracy roll on this action — skipping"); return "failed"; }
  if (roll.isCrit || roll.isFumble) { log("set_check_die: roll is a Critical/Fumble — cannot replace a die (RAW)"); return "failed"; }

  // Which die to replace (menu pick → row.which_die). Fall back to the LOWER die.
  let which = String(row?.which_die ?? "").trim().toUpperCase();
  if (which !== "A" && which !== "B") which = (Number(roll.rB) || 0) < (Number(roll.rA) || 0) ? "B" : "A";

  // The carrier AE — its charge is both the default value source and the writeback
  // sink (so a charge-bearing AE doubles as a self-contained stored die value).
  const carrier = cand?.carrierUuid ? await fromUuid(cand.carrierUuid).catch(() => null) : null;
  const carrierCharge = Number(carrier?.flags?.[FLAG_NS]?.charges);

  // The value to set: explicit number/formula, else the carrier's charge.
  const valSpec = String(row?.die_value ?? "").trim();
  let value;
  if (valSpec === "") {
    value = Number.isFinite(carrierCharge) ? carrierCharge : 0;
  } else {
    value = Number(valSpec);
    if (!Number.isFinite(value)) {
      try {
        const { reactor, skill } = await resolveReactionReactorSkill(ctx, cand);
        const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
        const resolver = buildSkillResolver({ actor: reactor, payload: cand?.payloadAtFire ?? null, skill, round: ctx.ar?.round ?? 0 });
        value = Number(evaluateFormula(valSpec, resolver)) || 0;
      } catch (e) { warn("set_check_die: die_value formula eval threw — treating as 0", e); value = 0; }
    }
  }

  // The action-taker owns the dice (fumble threshold / crit props).
  const attackerUuid = ctx.ar?.attackerActorRef ?? ctx.ar?.attacker?.actorUuid ?? null;
  const attacker = attackerUuid ? await fromUuid(attackerUuid).catch(() => null) : null;
  const props = attacker?.system?.props ?? null;
  const fumbleThreshold = Math.max(1, Number(props?.fumble_threshold ?? 1) || 1);

  // Replace the chosen die — NO clamp to die faces (RAW allows an impossible value
  // like a 7 on a d6). deriveCheck re-derives total/HR/crit/fumble on the result: a
  // value > 6 never matches a real die so it can't fabricate doubles, but a value
  // that DOES match the other die (e.g. set a die to 6 to pair an existing 6)
  // legitimately crits.
  const oldFace = which === "A" ? (Number(roll.rA) || 0) : (Number(roll.rB) || 0);
  const rA = which === "A" ? value : (Number(roll.rA) || 0);
  const rB = which === "B" ? value : (Number(roll.rB) || 0);
  const derived = deriveCheck({ rA, rB, props, fumbleThreshold, checkBonus: Number(roll.checkBonus) || 0, anyDoubles: roll.anyDoubles === true });
  const newRoll = { ...roll, ...derived, opportunities: derived.isCrit && !derived.isFumble };

  const newTotal = Number(newRoll.total ?? 0);
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";

  // Swap the roll + report via accuracyOverride (rerolled channel) — same as
  // check_reroll, so the shared recompute owns the result. A die SET replaces the
  // dice (not an additive modifier) → no `parts`.
  ctx.ar = { ...ctx.ar, roll: newRoll };
  ctx.accuracyOverride = diceSwapOverride(ctx.accuracyOverride, {
    from: Number(roll.total ?? 0),
    to: newTotal,
    via,
    reactorName: cand?.reactorActorName ?? null,
    newRoll,
  });

  // Deferred durable charge write (generic): the replaced die's old face → the
  // carrier AE's charge, committed EXACTLY once by the commit path (never on a
  // preview pass). The mutation only RECORDS the intent here.
  if (row?.writeback_carrier_charge === true && cand?.carrierUuid) {
    (ctx.chargeWrites ??= []).push({ aeUuid: cand.carrierUuid, charges: oldFace, reactionKey: reactionKey(cand) });
  }
  noteRollChanger(ctx, cand);

  log(`set_check_die: die ${which} ${oldFace} → ${value} (writeback=${row?.writeback_carrier_charge === true}); ${roll.rA}+${roll.rB}=${roll.total} → ${newRoll.rA}+${newRoll.rB}=${newTotal} (via ${via})`);
  return "applied";
}

// ── Defense adjustment (effect_kind: "adjust_defense") ───────────────────
// The DEFENDER-side twin of adjust_accuracy: a `creature_targeted_by_action`
// reaction on the TARGET raises ITS OWN effective defense for the in-flight
// action, then recomputes only ITS hit/miss against the (possibly accuracy-
// adjusted) roll total. Per-target — only the reactor's slot — unlike accuracy,
// which rewrites the action-wide total. Raising defense flips a hit→miss; a
// subtract / set (Terror Gaze: a Frightened target's MDEF → 0) can flip a
// miss→hit, whose damage this row cannot know — the recompute that always follows
// (applyTargetSetMutation → recomputeActionProfile) threads the override into
// buildPerTarget, which derives hit AND damage against the new defence. The bumped
// `defense` is whatever the action checks against (DEF for an attack, MDEF for a
// spell), so it works for any action kind. First user: Matador "Verónica".
//   { effect_kind: "adjust_defense",
//     defense_operation: "add" | "subtract" | "set",   // default "add"
//     defense_amount:    <number | formula> }
// raise_to: the score becomes the amount only if that is higher ("you may still use
// your normal score if better" — Psychic Shield).
const DEFENSE_OPS = new Set(["set", "add", "subtract", "raise_to"]);
function applyDefenseOp(def, op, amount) {
  switch (op) {
    case "add":      return def + amount;
    case "subtract": return def - amount;
    case "set":      return amount;
    case "raise_to": return Math.max(def, amount);
    default:         return def;
  }
}

async function applyAdjustDefenseMutation(ctx, cand, row) {
  // No accuracy check → the action auto-hits (roll is null). Raising the
  // reactor's defense can only flip a hit→miss when there's a total to compare;
  // with no roll the comparison is against 0 and would wrongly negate a
  // guaranteed hit. Bail, matching adjust_accuracy / check_reroll / set_check_die.
  if (!ctx.ar?.roll) { log("adjust_defense: no accuracy roll on this action — skipping (auto-hit)"); return "failed"; }

  // Resolve the reactor (the creature raising its OWN defense). Third-party
  // reactions (Protect/Grappling, reaction_source ally/enemy) carry a stamped
  // `reactorActorUuid`; a SELF reaction (Verónica, reaction_source "self") comes
  // through the target's own item/AE scan and has NO stamp — the reactor is then
  // the carrier's owning actor (the item/AE bearer). Verónica is the first self
  // card-mutation, so this fallback is new.
  let reactorUuid = cand?.reactorActorUuid ?? null;
  if (!reactorUuid) {
    const carrier = cand?.carrierUuid ? await fromUuid(cand.carrierUuid).catch(() => null) : null;
    reactorUuid = carrier?.parent?.uuid ?? null;
  }
  if (!reactorUuid) { warn("adjust_defense: could not resolve reactor — skipping"); return "failed"; }

  const { readAdjustment } = await import("./skill-formulas.js");
  const { op: _op, amountFormula } = readAdjustment(row, "defense", { defaultOp: "add" });
  // The column's select default is "" (a blank option), which `??` lets through.
  const op = _op || "add";
  if (!DEFENSE_OPS.has(op)) {
    warn(`adjust_defense: unknown defense_operation "${op}" — skipping`);
    return "failed";
  }

  // Resolve the operand (a bare number short-circuits; otherwise evaluate the
  // formula against the reactor + the candidate's fire-time payload so SL etc. work).
  let amount = Number(amountFormula);
  if (!Number.isFinite(amount)) {
    try {
      const { reactor, skill: skillForResolver } = await resolveReactionReactorSkill(ctx, cand);
      const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
      const resolver = buildSkillResolver({
        actor: reactor,
        payload: cand?.payloadAtFire ?? null,
        skill: skillForResolver,
        round: ctx.ar?.round ?? 0,
      });
      amount = Number(evaluateFormula(amountFormula, resolver)) || 0;
    } catch (e) {
      warn("adjust_defense: formula eval threw — treating amount as 0", e);
      amount = 0;
    }
  }

  // defense_slot "ally_targets": every target slot that is the reactor or one of
  // the reactor's allies (Psychic Field's shield: "you and every ally ... against
  // that Check"). One fire, many slots; blank = the reactor's own slot (below).
  if (String(row?.defense_slot ?? "").trim().toLowerCase() === "ally_targets") {
    const reactorDoc = await fromUuid(reactorUuid).catch(() => null);
    const sideOf = (actorUuid, tokenUuid) => {
      const tok = (tokenUuid ? fromUuidSync(tokenUuid) : null)
        ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actorUuid)?.document ?? null;
      return Number(tok?.disposition ?? 0);
    };
    const mySide = sideOf(reactorUuid, null) || Number(reactorDoc?.prototypeToken?.disposition ?? 0);
    const accuracyTotalA = Number(ctx.accuracyOverride?.to ?? ctx.ar?.roll?.total ?? 0);
    const viaA = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";
    for (let i = 0; i < ctx.targets.length; i++) {
      const t = ctx.targets[i], pt = ctx.perTargets[i];
      if (!t || !pt) continue;
      if (t.actorUuid !== reactorUuid && (!mySide || sideOf(t.actorUuid, t.tokenUuid) !== mySide)) continue;
      const oldDef = Number(pt.defense ?? 10);
      const newDef = applyDefenseOp(oldDef, op, amount);
      if (newDef === oldDef) continue;
      const newHit = decideHit(ctx.ar?.roll, accuracyTotalA, newDef);
      const newChance = checkHitChance(ctx.ar?.roll, accuracyTotalA, newDef);
      const next = { ...pt, defense: newDef, hit: newHit, crit: !!ctx.ar?.roll?.isCrit && newHit,
        rawDamage: newHit ? pt.rawDamage : 0, damage: newHit ? pt.damage : 0,
        defenseOverride: { from: oldDef, to: newDef, via: viaA, reactorName: cand?.reactorActorName ?? null } };
      if (newChance == null) delete next.hitChance; else next.hitChance = newChance;
      ctx.perTargets[i] = next;
      log(`adjust_defense(ally_targets): ${op} ${amount} on ${pt.name ?? t.actorUuid} — DEF ${oldDef} → ${newDef}; hit ${pt.hit ? "Y" : "N"}→${newHit ? "Y" : "N"} (via ${viaA})`);
    }
    recordCarrierConsume(ctx, cand, row);
    return "applied";
  }

  // Locate the reactor's own per-target slot (targets / perTargets are parallel).
  // No slot YET is not a failure: a creature the add_target splash or the GM
  // brings in gets its row after this pass — see placeDefenderMutation.
  const idx = ctx.targets.findIndex((t) => t?.actorUuid === reactorUuid);
  if (idx < 0) {
    log(`adjust_defense: reactor ${reactorUuid} not among the action's targets (yet) — no-op`);
    return "unplaced";
  }
  const pt = ctx.perTargets[idx];
  if (!pt) return "failed";

  // Compare the (possibly accuracy-adjusted) roll total to the NEW defense.
  const accuracyTotal = Number(ctx.accuracyOverride?.to ?? ctx.ar?.roll?.total ?? 0);
  const isCrit = !!ctx.ar?.roll?.isCrit;
  const oldDef = Number(pt.defense ?? 10);
  const newDef = applyDefenseOp(oldDef, op, amount);
  const newHit = decideHit(ctx.ar?.roll, accuracyTotal, newDef);
  // Fickle: re-derive the shown odds against the RAISED defence (see adjust_accuracy).
  const newChance = checkHitChance(ctx.ar?.roll, accuracyTotal, newDef);
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";

  const nextDefRow = {
    ...pt,
    defense: newDef,
    hit: newHit,
    crit: isCrit && newHit,
    rawDamage: newHit ? pt.rawDamage : 0,
    damage: newHit ? pt.damage : 0,
    defenseOverride: { from: oldDef, to: newDef, via, reactorName: cand?.reactorActorName ?? null },
  };
  if (newChance == null) delete nextDefRow.hitChance; else nextDefRow.hitChance = newChance;
  ctx.perTargets[idx] = nextDefRow;
  log(`adjust_defense: ${op} ${amount} on ${pt.name ?? reactorUuid} — DEF ${oldDef} → ${newDef}; hit ${pt.hit ? "Y" : "N"}→${newHit ? "Y" : "N"} (via ${via})`);
  // A one-shot defence change spends its carrier at CONFIRM, the same opt-in
  // the incoming-damage twin has (`consume_carrier_charge`): Hunter's Mark
  // lowers the marked creature's DEF for the next attack, then is gone.
  recordCarrierConsume(ctx, cand, row);
  return "applied";
}

// ── Incoming-damage adjustment (effect_kind: "adjust_damage", DEFENDER) ───
// The damage twin of adjust_defense: a `creature_targeted_by_action` reaction
// on the TARGET reduces the damage IT is about to take from the in-flight
// action, folded into the card's predicted per-target damage so the player
// sees the soak BEFORE Apply (same surface as Verónica's DEF bump). Per-target
// — only the reactor's own slot. ONLY the INCOMING stage is owned here; the
// sender/outgoing stage rides computeSenderDamageBonuses at RESOLVE, so an
// outgoing row is ignored (returns "skipped"). First user: Ninja Log
// ("first time you take damage in a conflict → reduce that damage to 0").
//   { effect_kind: "adjust_damage",
//     damage_stage:     "incoming",                            // required
//     damage_operation: "set"|"add"|"subtract"|"multiply"|"cap"|"floor",
//     damage_amount:    <number | formula> }
// ── Deferred one-shot carrier consumption (generic) ──────────────────────
// The Apply→Spent half of a card-previewed reaction. A row opts in with
// `consume_carrier_charge: true`; this RECORDS the intent to spend one charge
// off the carrier AE. It deliberately does NOT write: the card mutation runs
// many times during preview, so the only safe write site is the CONFIRM path
// (state-handlers), which drains this exactly once — meaning a cancelled action
// never spends the buff (the consume-at-commitment rule).
//
// Deduped by carrier uuid: a multi-target action, or any re-preview pass, must
// still queue a SINGLE consume. Only AE carriers are eligible — an item carrier
// has no per-use charge to spend.
//
// Sibling of the `writeback_carrier_charge` → `ctx.chargeWrites` channel; that
// one SETS a value-dependent charge, this one CONSUMES one and lets the shared
// charges API delete the AE at zero (the "ready AE vanishes on use" idiom).
function recordCarrierConsume(ctx, cand, row) {
  if (row?.consume_carrier_charge !== true) return;
  const uuid = cand?.carrierUuid;
  if (!uuid || cand?.carrierKind !== "ae") return;
  const list = (ctx.carrierConsumes ??= []);
  if (list.some((c) => c.aeUuid === uuid)) return;
  list.push({ aeUuid: uuid, count: 1, deleteWhenEmpty: true });
  log(`carrier consume queued: ${cand?.carrierName ?? uuid} (commits at CONFIRM)`);
}

// Spiritual Fortress (Monk): the apply click stored the split on the payload's chain vars (mk_fort = [{ tokenUuid, n }],
// mk_per = SL × 2). Each chosen target gets op "reduce" (n × per) on its damageOverride.ops: the recompute folds it into
// resolveIncomingReduction, so it lands BEFORE affinities (book). Re-entrant: a second pass replaces its own op.
async function applyMonkFortressMutation(ctx, cand) {
  const v = cand?.payloadAtFire?._chainVars ?? {};
  let split = null;
  try { split = typeof v.mk_fort === "string" ? JSON.parse(v.mk_fort) : v.mk_fort; } catch { split = null; }
  if (!Array.isArray(split) || !split.length) return "skipped";
  const per = Math.max(0, Number(v.mk_per) || 0);
  const { applyAdjustOp } = await import("./skill-formulas.js");
  let n = 0;
  for (const s of split) {
    const idx = ctx.targets.findIndex((t) => t?.tokenUuid === s.tokenUuid);
    const pt = idx >= 0 ? ctx.perTargets[idx] : null;
    if (!pt) continue;
    const amount = Math.max(0, Number(s.n) || 0) * per;
    if (!amount) continue;
    const prior = pt.damageOverride ?? null;
    const priorOps = (Array.isArray(prior?.ops) ? prior.ops : []).filter((o) => o?.via !== "Spiritual Fortress");
    const oldDmg = Math.max(0, Number(pt.damage ?? 0) || 0);
    const newDmg = Math.max(0, Math.floor(applyAdjustOp(oldDmg, "reduce", amount)));
    const baseFrom = prior ? Number(prior.from ?? oldDmg) : oldDmg;
    ctx.perTargets[idx] = { ...pt, damage: newDmg,
      damageOverride: { from: baseFrom, to: newDmg, op: "reduce", amount, ops: [...priorOps, { op: "reduce", amount, via: "Spiritual Fortress" }], via: "Spiritual Fortress", reactorName: cand?.reactorActorName ?? null } };
    log(`monk_fortress: −${amount} (before affinities) on ${pt.name ?? s.tokenUuid}`);
    n++;
  }
  return n ? "applied" : "skipped";
}

async function applyAdjustDamageMutation(ctx, cand, row) {
  const { readAdjustment, applyAdjustOp } = await import("./skill-formulas.js");
  const { op, amountFormula, stage } = readAdjustment(row, "damage");
  // Defender card-mutation owns ONLY the incoming stage. Outgoing/sender
  // adjustments are handled by computeSenderDamageBonuses at RESOLVE.
  if (stage !== "incoming") return "skipped";

  // Resolve the reactor (the creature reducing its OWN incoming damage). A
  // `creature_targeted_by_action` reaction stamps `reactorActorUuid`; fall back
  // to the carrier's owning actor (AE-on-equipped-gear → item → actor) for safety.
  let reactorUuid = cand?.reactorActorUuid ?? null;
  if (!reactorUuid) {
    const { reactor } = await resolveReactionReactorSkill(ctx, cand);
    reactorUuid = reactor?.uuid ?? null;
  }
  if (!reactorUuid) { warn("adjust_damage: could not resolve reactor — skipping"); return "failed"; }

  // Resolve the operand (a bare number short-circuits; otherwise evaluate the
  // formula against the reactor + the candidate's fire-time payload).
  let amount = Number(amountFormula);
  if (!Number.isFinite(amount)) {
    try {
      const { reactor, skill: skillForResolver } = await resolveReactionReactorSkill(ctx, cand);
      const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
      const resolver = buildSkillResolver({
        actor: reactor,
        payload: cand?.payloadAtFire ?? null,
        skill: skillForResolver,
        round: ctx.ar?.round ?? 0,
      });
      amount = Number(evaluateFormula(amountFormula, resolver)) || 0;
    } catch (e) {
      warn("adjust_damage: formula eval threw — treating amount as 0", e);
      amount = 0;
    }
  }

  // Locate the reactor's own per-target slot (targets / perTargets are parallel).
  let idx = ctx.targets.findIndex((t) => t?.actorUuid === reactorUuid);
  // A BYSTANDER reactor (the Field actor's "all fire damage +5" aura, or a
  // guardian's "an ally you can see takes less damage") is not a target at all —
  // its row is about the SUBJECT the scan stamped on the candidate. Fall back to
  // that slot. Audited 2026-09-19: no authored non-self row reached this branch,
  // so nothing dormant starts firing.
  if (idx < 0 && cand?.subjectActorUuid) {
    idx = ctx.targets.findIndex((t) => t?.actorUuid === cand.subjectActorUuid);
  }
  // No slot YET is not a failure either — see placeDefenderMutation.
  if (idx < 0) {
    log(`adjust_damage: neither reactor ${reactorUuid} nor subject ${cand?.subjectActorUuid ?? "—"} among the action's targets (yet) — no-op`);
    return "unplaced";
  }
  const pt = ctx.perTargets[idx];
  if (!pt) return "failed";

  const oldDmg = Math.max(0, Number(pt.damage ?? 0) || 0);
  const newDmg = Math.max(0, Math.floor(applyAdjustOp(oldDmg, op, amount)));
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";

  // Mirror the reduction onto `rawDamage` so a later sender-side damage recompute
  // (which re-derives damage = affinity(rawDamage + bonus)) can't resurrect the
  // soaked damage. For the canonical "set 0", both go to 0; for a partial reduce
  // we scale rawDamage by the same ratio (best-effort).
  let newRaw = Math.max(0, Number(pt.rawDamage ?? 0) || 0);
  if (newDmg <= 0) newRaw = 0;
  else if (oldDmg > 0) newRaw = Math.max(0, Math.floor(newRaw * (newDmg / oldDmg)));

  // ACCUMULATE the op onto a per-row LIST — the recompute rebuilds each row's
  // damage from scratch and re-runs these ops IN ORDER, so two incoming-damage
  // reductions on the SAME target both survive (a single stored op/amount silently
  // dropped every earlier source: two −5 soaks yielded −5, not −10). `from` stays
  // the ORIGINAL pre-any-reduction damage for the display line; the single op/amount
  // are kept for back-compat with any reader that predates `ops`.
  const priorOverride = pt.damageOverride ?? null;
  const priorOps = Array.isArray(priorOverride?.ops) ? priorOverride.ops : [];
  const ops = [...priorOps, { op, amount, via }];
  const baseFrom = priorOverride ? Number(priorOverride.from ?? oldDmg) : oldDmg;
  ctx.perTargets[idx] = {
    ...pt,
    damage: newDmg,
    rawDamage: newRaw,
    // `ops` is the authoritative multi-source list; op/amount/from/to describe the
    // COMPOSITE (original → latest) for the card's Damage-Mods line + NULLIFIED check.
    damageOverride: { from: baseFrom, to: newDmg, op, amount, ops, via, reactorName: cand?.reactorActorName ?? null },
  };
  log(`adjust_damage: ${op} ${amount} on ${pt.name ?? reactorUuid} — damage ${oldDmg} → ${newDmg} (via ${via})`);
  recordCarrierConsume(ctx, cand, row);
  return "applied";
}

// ── Defender changes that arrive before their creature's row ─────────────────
// adjust_defense / adjust_damage change the REACTOR's own slot, but Phase 2 runs
// before the Phase 3 add_target splash and before the GM's added targets. A
// creature brought in by either had no row yet, so its own "when targeted" change
// was dropped while the rest of its chain still ran at RESOLVE: Ninja Log on a hit
// the GM moved onto Zarg was spent and the damage landed anyway (2026-11-04). Such
// a change comes back `unplaced` and is placed here once the row exists — after
// Phase 3 for the splash, and after the GM's additions in applyTargetSetMutation.
// Placing it on the row is all it takes: the override lists the recompute
// re-applies are read off the rows.
function placeDefenderMutation(ctx, u) {
  return u.kind === "adjust_defense"
    ? applyAdjustDefenseMutation(ctx, u.cand, u.row)
    : applyAdjustDamageMutation(ctx, u.cand, u.row);
}

// The `creature_check_adjusted` causer of one applied mutation: the reactor for a
// third-party reaction, else the action-taker (a performer-side one like Magical
// Artillery / Cognitive Focus, which carries no reactorActorUuid).
function checkAdjusterOf(ar, cand, mechanism) {
  const causerActorUuid = cand?.reactorActorUuid
    ?? ar?.attacker?.actorUuid ?? ar?.attackerActorRef ?? null;
  const causerTokenUuid = cand?.reactorTokenUuid
    ?? ar?.attacker?.tokenUuid ?? null;
  return causerActorUuid ? { causerActorUuid, causerTokenUuid, mechanism } : null;
}

// A per-target override list (defenseOverride / damageOverride), as the recompute
// takes it: keyed by token, falling back to actor.
function overridesOf(rows, key) {
  return (rows ?? [])
    .filter((p) => p?.[key])
    .map((p) => ({ tokenUuid: p.tokenUuid, actorUuid: p.actorUuid, ...p[key] }));
}

// ── Cost adjustment (effect_kind: "adjust_cost", card-mutation path) ──────
// Performer/self reaction that reduces the in-flight SPELL's resource cost
// (Hypercognition: "−SL MP, −SL×2 if the focus is the only target"). Action-level
// (cost is not per-target): records ctx.costOverride as a per-resource signed
// DELTA map (negative = discount), composing across sources. RESOLVE applies the
// delta to BOTH the in-chain consume_resource debit (skill-effects) AND the
// native-cost debit (resolveAction), each clamped >= 0. Unlike accuracy/grant the
// override changes a COST, consumed at resolve rather than read off perTargets.
//   { effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add",
//     cost_amount: "-(SL + SL * FOCUS_IS_ONLY_TARGET)" }
async function applyAdjustCostMutation(ctx, cand, row) {
  const { readAdjustment, buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
  const { op, amountFormula } = readAdjustment(row, "cost");
  const resource = String(row.cost_resource ?? "mp").trim().toLowerCase();
  const { reactor, skill } = await resolveReactionReactorSkill(ctx, cand);
  const resolver = buildSkillResolver({
    actor: reactor,
    payload: cand?.payloadAtFire ?? null,
    skill,
    round: ctx.ar?.round ?? 0,
  });
  // Optional secondary gate on the effect row itself (the reaction row already
  // gates firing; this is a safety / extra scoping hook).
  const cond = String(row.condition_formula ?? "").trim();
  if (cond) {
    let pass = 0;
    try { pass = Number(evaluateFormula(cond, resolver, 0)) || 0; } catch { pass = 0; }
    if (!pass) return "skipped";
  }
  // The operand is a signed delta added to the cost (a discount is negative).
  let delta = 0;
  try { delta = Number(evaluateFormula(amountFormula, resolver, 0)) || 0; } catch { delta = 0; }
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";
  // multiply: a FACTOR (Ceaseless Battlefield 0.5), applied after every additive delta.
  if (op === "multiply") {
    const { composeCostFactor } = await import("./skill-cost.js");
    if (delta === 1 || delta < 0) return "skipped";
    ctx.costOverride = composeCostFactor(ctx.costOverride, {
      resource, factor: delta, source: via, label: String(row.effect_label ?? "").trim() || null,
      isFreeCast: cand?.payloadAtFire?.actionIsFreeCast === true,
    });
    return "applied";
  }
  if (op === "subtract") delta = -Math.abs(delta);
  else if (op !== "add") warn(`adjust_cost: unsupported cost_operation "${op}" — treating as add`);
  if (delta === 0) return "skipped";
  // Arithmetic lives in skill-cost.composeCostDelta — the SAME composer the
  // resolve-time chain handler uses, so `adjust_cost` cannot mean two different
  // things depending on where it was authored.
  const { composeCostDelta } = await import("./skill-cost.js");
  ctx.costOverride = composeCostDelta(ctx.costOverride, {
    resource, delta, source: via, label: String(row.effect_label ?? "").trim() || null,
    // Same rule as the resolve-time path — a discount on a cast that pays
    // nothing is dropped, a surcharge still counts. Read off the payload the
    // candidate fired with, which carries CONFIRM's `actionIsFreeCast`.
    isFreeCast: cand?.payloadAtFire?.actionIsFreeCast === true,
  });
  return "applied";
}

// Menu picks are stored as the INTERPOLATED display label, so the matcher must
// interpolate the raw `${...}` option templates with the SAME context the menu
// was built from (the reaction's reactor + payloadAtFire) — else a dynamic-label
// option (Lucky Seven) never matches and its set_check_die silently no-ops.
async function menuLabelResolver(ctx, cand) {
  try {
    const { interpolateMenuText } = await import("./skill-effects.js");
    const { reactor, skill } = await resolveReactionReactorSkill(ctx, cand);
    const interpCtx = {
      reactorActor: reactor,
      payload: cand.payloadAtFire ?? null,
      skill,
      dCombat: ctx.dCombat ?? { round: ctx.ar?.round ?? 0 },
    };
    return (raw) => interpolateMenuText(raw, interpCtx);
  } catch (e) {
    warn("card-mutations: menu-label interp ctx build failed — falling back to raw match", e);
    return null;
  }
}

// The rows a candidate runs: its plain chain, the menu options it picked, and the one option a price
// check is trying (`_tryOption`, see gateAddOn).
async function candidateRows(ctx, cand, effectTable, keep = null) {
  const picks = Array.isArray(cand.chosenMenuPicks) && cand.chosenMenuPicks.length ? cand.chosenMenuPicks : null;
  const rows = expandEffectChainWithPicks(effectTable, cand.ref, picks, picks ? await menuLabelResolver(ctx, cand) : null, keep);
  return cand._tryOption ? [...rows, ...expandEffectChainWithPicks(effectTable, cand._tryOption, null, null, keep)] : rows;
}

// Compose ONLY the `adjust_cost` rows of the given candidates into an override map,
// touching nothing else. Same rows, same evaluator as the commit (Phases 2 / 2b / 2c),
// so a price check can't disagree with what gets debited.
export async function composeCostOverride(arSnapshot, cands) {
  const ctx = { ar: arSnapshot, targets: [], perTargets: [] };
  for (const cand of cands ?? []) {
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    for (const row of await candidateRows(ctx, cand, effectTable)) {
      if (String(row.effect_kind ?? "").trim().toLowerCase() !== "adjust_cost") continue;
      try { await applyAdjustCostMutation(ctx, cand, row); }
      catch (e) { warn("composeCostOverride: adjust_cost row threw", e); }
    }
  }
  return ctx.costOverride ?? null;
}

// ── The bill: what one creature owes on a card that has not resolved yet ──
// An add-on's benefit is folded in at CONFIRM but its price is taken at the END of RESOLVE, after the
// action's own cost. So until RESOLVE every "can they pay?" must count the action and the add-ons applied
// before this one, or the benefit comes free.
// ⚠ ONLY BEFORE RESOLVE. From RESOLVE on the cost has left the pool; reserving it would count it twice.

// A `keep` for rows whose condition_formula holds now (a failed one is skipped when it fires, so costs nothing).
function rowConditionHolds(evaluateFormula, resolver) {
  return (row) => {
    const cond = String(row?.condition_formula ?? "").trim();
    if (!cond) return true;
    try { return !!(Number(evaluateFormula(cond, resolver, 0)) || 0); } catch { return false; }
  };
}

// Sum of the `consume_resource` rows a creature spends on itself. A drain takes what is left: not a price.
function addSelfSpends(bill, rows, { effectTable, actor, resolver, evaluateFormula, se, discount = null }) {
  const byLabel = new Map(Object.values(effectTable ?? {}).filter((r) => r && !r.$deleted)
    .map((r) => [String(r.effect_label ?? "").trim(), r]));
  for (const row of rows) {
    if (String(row.effect_kind ?? "").trim().toLowerCase() !== "consume_resource") continue;
    if (!se.targetRefIsSelf(row.target_ref, byLabel)) continue;
    if (String(row.on_empty ?? "").trim().toLowerCase() === "drain") continue;
    const res = String(row.consume_resource ?? row.grant_resource ?? "").trim().toLowerCase();
    let n = 0;
    try { n = Number(evaluateFormula(row.consume_amount ?? row.grant_amount, resolver, 0)) || 0; } catch { n = 0; }
    // An adjust_cost discount also lowers the skill's own in-chain price (consumeResourceApply).
    if (n > 0 && Number(discount?.[res]) < 0) {
      const cut = Math.min(n, -Number(discount[res]));
      n -= cut; discount[res] += cut;
    }
    if (res === "ip") n = se.ipReducedAmount(n, actor);
    if (n > 0) bill[res] = (bill[res] ?? 0) + n;
  }
}

/**
 * What `actor` owes on this card: { mp, ip, hp, … }.
 *   ar        the action result (its costSerialized / costOverride, as RESOLVE will read them)
 *   accepted  the add-ons applied so far (any reactor's)
 *   freeCast  the action itself costs nothing (free_of_cost); its add-ons still do
 * The action's own cost is counted for the creature performing it; anyone else owes only their own add-ons.
 */
export async function actionBill({ ar, actor, accepted = [], freeCast = false } = {}) {
  const bill = {};
  if (!ar || !actor) return bill;
  const { evaluateFormula, buildSkillResolver } = await import("./skill-formulas.js");
  const se = await import("./skill-effects.js");
  const takerUuid = ar.attackerActorRef ?? ar.attacker?.actorUuid ?? null;
  const round = ar.round ?? 0;
  if (takerUuid && actor.uuid === takerUuid) {
    const { computeEffectiveCost, mergeCostOverrides } = await import("./skill-cost.js");
    const override = mergeCostOverrides(ar.costOverride ?? null, await composeCostOverride(ar, accepted));
    // 1. The native cost and the surcharges on it (RESOLVE step 1).
    if (!freeCast) {
      Object.assign(bill, computeEffectiveCost(ar.costSerialized, override));
      if (ar.itemSelection?.mode === "create" && (Number(ar.costSerialized?.ip) || 0) > 0) bill.ip = Math.max(1, bill.ip ?? 0);
      const tax = actionMpSurchargeFor(actor, ar.kind, ar.skillType ?? "");
      if (tax > 0) bill.mp = (bill.mp ?? 0) + tax;
      for (const [res, paid] of Object.entries(ar.castRelease?.paid ?? {})) bill[res] = Math.max(0, (bill[res] ?? 0) - (Number(paid) || 0));
    }
    // 2. The price inside the skill's own chain (Strike's 10 MP; RESOLVE step 3). A menu not answered yet counts 0.
    const uuid = ar.skillUuid ?? (ar.kind === "Attack" ? ar.weapon?.uuid : null) ?? null;
    const skill = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (skill?.system?.props) {
      const { getRuntimeSkillView } = await import("./skill-recipes.js");
      const view = getRuntimeSkillView(skill);
      const label = String(view?.fire_points?.on_activate_effect_ref ?? "").trim();
      if (label) {
        const targets = (ar.targets ?? []).map((t) => t?.tokenUuid).filter(Boolean);
        const payload = {
          targets, targetTokenUuids: targets, hitTargets: ar.hitTokenUuids ?? targets,
          hr: ar.roll?.hr ?? 0, total: ar.roll?.total ?? 0, isCrit: !!ar.roll?.isCrit, isFumble: !!ar.roll?.isFumble,
          actionIntent: ar.actionIntent, _chainVars: ar.preActivateVars ?? {},
        };
        const resolver = buildSkillResolver({ actor, payload, skill, round });
        const interp = { reactorActor: actor, payload, skill, dCombat: { round } };
        const rows = expandEffectChainWithPicks(view.effect_table, label, Object.values(ar.preActivateMenuPicks ?? {}).flat(),
          (raw) => se.interpolateMenuText(raw, interp), rowConditionHolds(evaluateFormula, resolver));
        addSelfSpends(bill, rows, { effectTable: view.effect_table, actor, resolver, evaluateFormula, se, discount: override ? { ...override } : null });
      }
    }
  }
  // 3. What each add-on of THIS creature spends when it fires (RESOLVE step 6). Surcharges are in 1.
  for (const cand of accepted ?? []) {
    if ((cand?.reactorActorUuid ?? takerUuid) !== actor.uuid) continue;
    if (Array.isArray(cand.appliesToTargetUuids) && !cand.appliesToTargetUuids.length) continue;   // hit nobody: never fires
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    const { skill } = await resolveReactionReactorSkill({ ar }, cand);
    const resolver = buildSkillResolver({ actor, payload: cand.payloadAtFire ?? null, skill, round });
    const rows = await candidateRows({ ar }, cand, effectTable, rowConditionHolds(evaluateFormula, resolver));
    addSelfSpends(bill, rows, { effectTable, actor, resolver, evaluateFormula, se });
  }
  return bill;
}

// The options of a menu this add-on has not answered yet; [null] = nothing to choose (or a list built
// at runtime, which cannot be priced here).
async function openMenuOptions(cand, actor, round) {
  if (Array.isArray(cand.chosenMenuPicks)) return [null];
  const effectTable = await readEffectTableForCandidate(cand);
  if (!effectTable) return [null];
  const { evaluateFormula, buildSkillResolver } = await import("./skill-formulas.js");
  const { skill } = await resolveReactionReactorSkill({}, cand);
  const holds = rowConditionHolds(evaluateFormula, buildSkillResolver({ actor, payload: cand.payloadAtFire ?? null, skill, round }));
  const menus = expandEffectChainWithPicks(effectTable, cand.ref, null, null, holds)
    .filter((r) => String(r.effect_kind ?? "").trim().toLowerCase() === "open_action_menu" && r.free_mode !== true);
  const rowOf = (ref) => Object.values(effectTable).find((r) => r && !r.$deleted && String(r.effect_label ?? "").trim() === ref);
  const refs = menus.flatMap((m) => String(m.menu_option_refs ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean))
    .filter((ref) => { const r = rowOf(ref); return r && holds(r); });
  return refs.length ? refs : [null];
}

/**
 * Can `actor` pay for add-on `cand` on top of the action and `accepted`? Compares the whole bill, but only in
 * the resources this add-on raises. A menu still to be answered is payable when ANY of its options is.
 * → { ok, badge, short: [{ resource, required, current }] }
 */
export async function gateAddOn({ ar, actor, accepted = [], cand, freeCast = false } = {}) {
  const fits = { ok: true, badge: null, short: [] };
  if (!ar || !actor || !cand) return fits;
  const rows = Object.values((await readEffectTableForCandidate(cand)) ?? {});
  if (!rows.some((r) => /^(consume_resource|adjust_cost)$/i.test(String(r?.effect_kind ?? "").trim()))) return fits;   // has no price at all
  const { resourceShortfalls, lowResourceBadge } = await import("./skill-effects.js");
  const others = (accepted ?? []).filter((c) => c !== cand);
  const before = await actionBill({ ar, actor, accepted: others, freeCast });
  let short = null;
  for (const option of await openMenuOptions(cand, actor, ar.round ?? 0)) {
    const after = await actionBill({ ar, actor, accepted: [...others, option ? { ...cand, _tryOption: option } : cand], freeCast });
    const raised = Object.fromEntries(Object.entries(after).filter(([res, n]) => n > (before[res] ?? 0)));
    const miss = resourceShortfalls(actor, raised);
    if (!miss.length) return fits;
    short ??= miss;
  }
  return { ok: false, badge: lowResourceBadge(short), short };
}

// The add-ons of `accepted` that do not fit the bill, first applied first kept. A discount, a `force` row
// (a surcharge the creature cannot refuse) and an extra target already on the card (`fixed`, `_addTarget`)
// are never dropped; they count first. → [{ cand, badge }]
export async function unpayableAddOns({ ar, accepted, fixed = [], attackerActor = null, freeCast = false }) {
  const actors = new Map();
  const gate = async (cand, others) => {
    const uuid = cand.reactorActorUuid ?? attackerActor?.uuid ?? null;
    if (!actors.has(uuid)) actors.set(uuid, uuid && uuid !== attackerActor?.uuid ? await fromUuid(uuid).catch(() => null) : attackerActor);
    return gateAddOn({ ar, actor: actors.get(uuid), accepted: others, cand, freeCast });
  };
  const all = [...fixed, ...(accepted ?? [])];
  const over = [];
  for (const cand of accepted ?? []) {
    if (cand?.mode === "force" || cand?._addTarget) continue;
    if (!(await gate(cand, all)).ok) over.push(cand);
  }
  const kept = all.filter((c) => !over.includes(c));
  const out = [];
  for (const cand of over) {
    const g = await gate(cand, kept);
    if (g.ok) kept.push(cand); else out.push({ cand, badge: g.badge });
  }
  return out;
}

/**
 * CONFIRM, after every scan: mark the add-ons the bill leaves no room for. The auto ones that fit (`on`,
 * `force`) count as applied. `unavailableKind: "bill"` = dimmed, but the card lifts it when the bill drops.
 */
export async function gateCardAddOns({ ar, cands, attackerActor, freeCast = false } = {}) {
  const live = (cands ?? []).filter((c) => c && c.available !== false);
  const mark = (c, badge) => {
    c.available = false; c.unavailableKind = "bill"; c.unavailableReason = badge;
    log(`gateCardAddOns: ${c.carrierName ?? c.carrierUuid} does not fit the bill — ${badge}`);
  };
  const auto = live.filter((c) => c.mode === "on" || c.mode === "force");
  for (const { cand, badge } of await unpayableAddOns({ ar, accepted: auto, attackerActor, freeCast })) mark(cand, badge);
  const accepted = auto.filter((c) => c.available !== false);
  for (const cand of live.filter((c) => c.mode === "ask")) {
    const actor = cand.reactorActorUuid && cand.reactorActorUuid !== attackerActor?.uuid
      ? await fromUuid(cand.reactorActorUuid).catch(() => null) : attackerActor;
    const g = await gateAddOn({ ar, actor, accepted, cand, freeCast });
    if (!g.ok) mark(cand, g.badge);
  }
}

// ── Grant adjustment (effect_kind: "adjust_grant", card-mutation path) ───
// The heal/restore counterpart of adjust_accuracy: a performer/self reaction
// (Cognitive Focus "+SL×2 healing to my focus") adjusts the in-flight action's
// PER-TARGET grant amount on the card, so RESOLVE applies the boosted heal from
// the frozen profile (Phase 4 — no re-exec). `scope: per_target` (default) gates
// each target by the row's condition_formula (the focus target only); `per_action`
// boosts every grant target. Composes across sources via ctx.grantOverride; the
// boosted amount surfaces in the per-target "HEALED N" chip like a damage chip.
//   { effect_kind: "adjust_grant",
//     grant_operation: "add"|"multiply"|"set"|"cap"|"floor",  // default add
//     grant_amount:    <number|formula>,                       // operand (e.g. "SL * 2")
//     grant_scope:     "per_target"|"per_action",              // default per_target
//     grant_resource:  "hp"|"mp"|""|"all",                     // optional resource filter
//     condition_formula: "TARGET_HAS_MY_FOCUS == 1" }          // per-target gate
async function applyAdjustGrantMutation(ctx, cand, row) {
  const { readAdjustment, applyGrantAdjust, buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
  const { op, amountFormula, scope, round } = readAdjustment(row, "grant");
  const { reactor, skill } = await resolveReactionReactorSkill(ctx, cand);
  const resFilter = String(row.grant_resource ?? "").trim().toLowerCase();
  const cond = String(row.condition_formula ?? "").trim();
  const via = cand?.carrierName ?? cand?.reactorActorName ?? "reaction";

  // The operand formula (e.g. "SL * 2") is target-independent — resolve it ONCE
  // against the reactor + carrier skill. The per-target gate (condition_formula)
  // is what varies per target, evaluated below with the target as subject.
  let amount = Number(amountFormula);
  if (!Number.isFinite(amount)) {
    try {
      const resolver = buildSkillResolver({
        actor: reactor, payload: cand?.payloadAtFire ?? null, skill, round: ctx.ar?.round ?? 0,
      });
      amount = Number(evaluateFormula(amountFormula, resolver)) || 0;
    } catch (e) { warn("adjust_grant: amount formula eval threw — treating as 0", e); amount = 0; }
  }

  const prevOv = ctx.grantOverride ?? { perToken: {} };
  const perToken = { ...prevOv.perToken };
  let mutated = 0;
  for (let i = 0; i < ctx.perTargets.length; i++) {
    const pt = ctx.perTargets[i];
    if (!pt || typeof pt.grantAmount !== "number") continue;        // grant/heal targets only
    const ptRes = String(pt.grantResource ?? "").trim().toLowerCase();
    if (resFilter && resFilter !== "all" && ptRes && resFilter !== ptRes) continue;
    // per_target: gate each candidate by the row condition with the TARGET as
    // subject (TARGET_HAS_MY_FOCUS reads payload.subjectActorUuid). per_action:
    // every grant target qualifies.
    if (scope !== "per_action" && cond) {
      try {
        const gateResolver = buildSkillResolver({
          actor: reactor, skill, round: ctx.ar?.round ?? 0,
          payload: { ...(cand?.payloadAtFire ?? {}), subjectActorUuid: pt.actorUuid, sourceActorUuid: reactor?.uuid ?? null },
        });
        if (!(Number(evaluateFormula(cond, gateResolver, 0)) > 0)) continue;
      } catch { continue; }
    }
    const from = Number(pt.grantAmount) || 0;
    const to = Math.max(0, applyGrantAdjust(from, { op, value: amount, round }));
    if (to === from) continue;
    // REPLACE the row (the frozen actionResult's rows are read-only — mutating in
    // place throws, exactly like adjust_accuracy replaces rather than mutates).
    // The recompute re-applies the op authoritatively; this is the card-mutation-
    // time value + the fallback when recompute returns nothing.
    ctx.perTargets[i] = { ...pt, grantAmount: to };
    const prevTok = perToken[pt.tokenUuid];
    const parts = Array.isArray(prevTok?.parts) ? [...prevTok.parts] : [];
    parts.push({ source: via, amount: to - from });
    // ACCUMULATE the op onto a per-token LIST so the recompute (which rebuilds the
    // grant from the BASE formula) re-runs EVERY source in order — two heal boosts
    // on one target both survive (a single stored op/value dropped the earlier one).
    const priorOps = Array.isArray(prevTok?.ops) ? prevTok.ops : [];
    const ops = [...priorOps, { op, value: amount, round }];
    perToken[pt.tokenUuid] = { from: prevTok?.from ?? from, to, ops, op, value: amount, round, parts };
    mutated += 1;
  }
  ctx.grantOverride = { perToken };
  log(`adjust_grant: ${op} ${amount} (scope ${scope}) — boosted ${mutated} grant target(s) (via ${via})`);
  return mutated ? "applied" : "skipped";
}

// Phase dispatch — orchestrates accepted card-mutations against an
// action's targets / perTargetResults. Returns NEW arrays (caller
// re-freezes ar with them) and a count for diagnostics.
//
// Ordering:
//   1. redirect_target — rewrites target identity
//   2. (future) change_damage_element / replace_damage / etc.
//   3. (future) add_damage handled separately via computeSenderDamageBonuses
//      so element / damage adjustments compose with Cheap Shot-style
//      bonuses computed against the (possibly redirected) target.
// ── Add target (effect_kind: "add_target", card-mutation path) ───────────
// Grappled "shared space" splash (rule #1): the grappler's "Grappling" AE
// hosts a creature_targeted_by_action reaction whose add_target row resolves
// `grappled_by_self` and APPENDS the grappled victim(s) to the action. They
// share the attacker's already-locked roll, each recomputed against its own
// defense/affinity (same per-target math as a redirect). The collector
// excludes the attacker, so a grappled unit attacking its own grappler doesn't
// splash onto itself. See [[project_grappled_advanced_debuff]].
//
// NOTE: distinct from Barrage's add_target, which is an ATTACKER-side
// (creature_performs_action) reaction committed at Apply-click via
// onAddTargetApply + the _preRoll sink — those candidates are tagged
// `_addTarget` and excluded from the card-mutation `applied` list, so they
// never reach here. This path handles TARGET-side add_target only.
async function applyAddTargetMutation(ctx, cand, row, effectTable) {
  cand._insertRefused = false;
  const reactorUuid = cand.reactorActorUuid;
  if (!reactorUuid) { warn("add_target: missing reactor on candidate"); return "failed"; }
  const reactor = await fromUuid(reactorUuid);
  if (!reactor) { warn(`add_target: reactor ${reactorUuid} not resolvable`); return "failed"; }

  // target_ref may be a labelled targeting row OR an inline object (sugar).
  // For an AE-carried reaction the labelled row lives in the AE's effect_table
  // (flags.reactionConfig.effect_table), NOT system.props — pass it as
  // runtimeEffectTable so the resolver can find a string label.
  const rawRef = row?.target_ref;
  const isObjRef = !!rawRef && typeof rawRef === "object";
  const targetRef = isObjRef ? rawRef : String(rawRef ?? "").trim();
  if (!isObjRef && !targetRef) { warn(`add_target: row "${row?.effect_label}" missing target_ref`); return "failed"; }

  // The grappler's EXACT token = the slot being attacked (precise for unlinked
  // NPC tokens that share a base actor); fall back to a canvas lookup.
  const slot = ctx.targets.find((t) => t?.actorUuid === reactorUuid);
  const reactorTok = (slot?.tokenUuid ? await fromUuid(slot.tokenUuid).catch(() => null) : null)
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === reactor.uuid)?.document
    ?? reactor?.getActiveTokens?.()?.[0]?.document
    ?? null;

  // Feed the attacker into the payload so candidate_source "grappled_by_self"
  // can drop a victim who IS the attacker (the spec's "someone OTHER than the
  // grappled unit" clause).
  const attackerActorUuid = ctx.ar?.attackerActorRef ?? ctx.ar?.attacker?.actorUuid ?? null;
  const attackerTokenUuid = ctx.ar?.attacker?.tokenUuid ?? null;
  const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
  const chainCtx = makeBdChainContext({
    reactorActor: reactor,
    reactorToken: reactorTok,
    skill: carrier,
    runtimeEffectTable: effectTable ?? null,
    payload: { attackerActorUuid, attackerTokenUuid, _harmfulInsertion: actionIsHarmful(ctx.ar) },
    isPassive: true,
    remotePrompt: pickRouteFor(cand, ctx),
  });
  // Assured add_target (pool ≤ count) auto-resolves without a redundant locked
  // Confirm; a genuine extra-target pick (pool > count) still prompts. Consistent
  // with the redirect sites — the card-mutation phase is outside applyEffectRow.
  chainCtx._skipTargetConfirm = true;
  const resolved = await resolveBdTargetRef(targetRef, chainCtx);
  const tokens = resolved?.tokens ?? [];
  if (!resolved?.ok || !tokens.length) {
    log(`add_target: no extra targets for ${cand.carrierName ?? "?"} (${resolved?.reason ?? "empty"})`);
    return "failed";
  }

  const { applyAffinityToDamage, snapshotTargetForToken } = await import("./snapshot.js");
  let added = 0;
  for (const tok of tokens) {
    const victim = tok?.actor;
    if (!victim) continue;
    // Dedup — skip a victim already in the target list (incl. the original).
    if (ctx.targets.some((t) => t?.tokenUuid === tok.uuid || t?.actorUuid === victim.uuid)) continue;
    { const g = canInsertTarget(victim, ctx.ar, { tokenUuid: tok.uuid });
      if (!g.ok) { cand.dropReason = g.reason; cand._insertRefused = true; warn(`add_target: refused — ${g.reason}`); continue; } }
    // Re-derive the splashed victim's row through buildPerTarget (full pipeline);
    // fall back to the legacy clone if the profile can't be rebuilt.
    const victimSnap = snapshotTargetForToken(tok);
    const per = (victimSnap && await rederiveTargetRow(ctx.ar, victimSnap))
      ?? recomputePerTargetForRedirect({ ar: ctx.ar, reactor: victim, reactorTok: tok, applyAffinityToDamage });
    const addedVia = { via: cand.carrierName ?? "Grappling", reactorName: reactor.name,
      ...(isMassiveJoinRowKey(cand.rowKey) ? { massive: true } : {}) };
    per.addedVia = addedVia;
    ctx.targets.push({
      ...(victimSnap ?? {
        actorUuid: victim.uuid, tokenUuid: tok.uuid, name: victim.name,
        tokenImg: tok.texture?.src ?? victim.img, disposition: tok.disposition, defense: per.defense,
      }),
      addedVia,
    });
    ctx.perTargets.push(per);
    added += 1;
    log(`add_target: +${victim.name} splashed in (via ${cand.carrierName ?? "Grappling"})`);
  }
  if (added) cand._insertRefused = false;   // partial success still spends: only an all-refused add_target leaves
  return added ? "applied" : "failed";
}

// Shared add_target dispatch — append every accepted candidate's add_target
// victims into ctx (targets + perTargets). Returns the count applied. Used by
// both the full card-mutation pipeline (post-confirm) and applyAddTargetSplices
// (the pre-card pre-splice for FORCE add_target, so the card shows the victim).
async function runAddTargetPhase(ctx, cands) {
  let count = 0;
  for (const cand of cands ?? []) {
    if (!cand?.reactorActorUuid) continue;
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    const rows = expandEffectChain(effectTable, cand.ref);
    for (const row of rows) {
      const kind = String(row.effect_kind ?? "").trim().toLowerCase();
      if (kind === "add_target") {
        const result = await applyAddTargetMutation(ctx, cand, row, effectTable);
        if (result === "applied") count += 1;
      }
    }
  }
  return count;
}

// Pre-card splice for FORCE add_target reactions (the Grappled shared-space
// splash). CONFIRM calls this BEFORE postActionCard so the spliced victim(s)
// render as normal target rows on the card. Idempotent vs the post-confirm
// pass: applyAddTargetMutation dedups against ctx.targets, so re-running over
// the same accepted candidates adds nothing. Returns
// { targets, perTargetResults, mutationsApplied }.
export async function applyAddTargetSplices(arSnapshot, cands) {
  const targets = Array.isArray(arSnapshot.targets) ? [...arSnapshot.targets] : [];
  const perTargets = Array.isArray(arSnapshot.perTargetResults) ? [...arSnapshot.perTargetResults] : [];
  const ctx = { ar: arSnapshot, targets, perTargets };
  const mutationsApplied = await runAddTargetPhase(ctx, cands);
  return { targets: ctx.targets, perTargetResults: ctx.perTargets, mutationsApplied };
}

// ── Single target-set mutation entrypoint ────────────────────────────────────
// The ONE place a card's target set + per-target rows are mutated post-decision.
// Composes the three steps that BOTH recompute callers (action-card preview +
// CONFIRM) previously ran inline, so they can't drift in order or arguments:
//   1. applyAcceptedCardMutations — redirect / accuracy / add_target rewrite the
//      target SLOTS (which actor is in each slot, redirectedFrom, accuracyOverride).
//   2. refreshReactionSubjects — re-resolve each accepted will_deal_damage
//      reaction's subject list against the MUTATED target set (so element/damage
//      ops reach an add_target/redirect slot added after the original dispatch).
//   3. recomputeActionProfile — re-derive ALL per-target rows for the mutated set
//      with the accepted reactions folded in, through buildPerTarget (the single
//      per-target math path). The accuracy override is re-applied inside.
//
// Returns the FINAL { targets, perTargetResults, accuracyOverride, negated,
// cancelled, mutationsApplied, hitTokenUuids }. `cancelled` (a picker cancel)
// short-circuits before any recompute so the caller can revert the pill decision.
// `negated` returns the real (display-only) rows — RESOLVE honors ar.negated.
// The per-target rebuild is adopted only when non-empty; a pure no-damage skill
// keeps the mutated rows (which still carry the redirect markers).
// `_cb` is a TEST-ONLY cache-bust token for the dynamic imports (headless
// harness iteration). Production callers omit it → plain boot-cached imports.
// `billAr` / `freeCast`: the action result the price is read from (the card preview's `ar` is a trimmed copy)
// and whether the action itself is free; see actionBill.
export async function applyTargetSetMutation({ ar, accepted, costOnlyAccepted = null, attackerActor = null, round = 0, _cb = null, remotePrompt = null, billAr = ar, freeCast = false } = {}) {
  const sfx = _cb ? `?cb=${_cb}` : "";
  // A GM target removal can make an accepted reaction MOOT — see
  // dropGmRemovedReactions. Applied FIRST, before the card-mutation half runs,
  // because that half commits its effects here and the RESOLVE half fires from
  // `acceptedCardReactions`: filtering in only one of the two would leave the
  // benefit banked and the price still charged, or the reverse. Both halves now
  // read the same list, and because this is the single entrypoint the card
  // preview and the CONFIRM commit share, they cannot drift.
  // `ar.targets` is still the PRE-removal list here (this runs at the top, and
  // applyGmTargetRemovals only fires inside the recompute below), which is what
  // makes the token→actor map able to judge an actor-keyed candidate at all.
  const gmReactionCut = dropGmRemovedReactions(
    accepted, ar?.gmOverride ?? null, ar?.attacker?.tokenUuid ?? null,
    {
      targets: ar?.targets ?? null,
      attackerActorUuid: ar?.attackerActorRef ?? ar?.attacker?.actorUuid ?? null,
    });
  if (gmReactionCut.unclassified?.length) {
    warn(`GM target edit: reaction trigger(s) [${gmReactionCut.unclassified.join(", ")}] are not in `
      + `GM_REMOVAL_MOOT_RULE (gm-card-override.js) — judged by the conservative fallback. `
      + `Classify them so a removal prunes deliberately rather than by default.`);
  }
  if (gmReactionCut.dropped.length) {
    log(`GM target edit: ${gmReactionCut.dropped.length} accepted reaction(s) dropped — their reactor or every subject was removed`
      + ` (${gmReactionCut.dropped.map((c) => c?.carrierName ?? "?").join(", ")})`);
  }
  // An applied add-on the bill has outgrown (a GM edit, a lost discount): out BEFORE its benefit is folded in,
  // so benefit and price go together. Same pattern as the two refusals below.
  try {
    for (const c of gmReactionCut.kept) if (String(c?.dropReason ?? "").startsWith("Low ")) c.dropReason = null;   // last pass's verdict
    const low = await unpayableAddOns({ ar: billAr, accepted: gmReactionCut.kept, fixed: costOnlyAccepted ?? [], attackerActor, freeCast });
    if (low.length) {
      const gone = new Set(low.map((x) => x.cand));
      for (const { cand, badge } of low) { cand.dropReason = badge; log(`${cand.carrierName ?? cand.carrierUuid}: dropped — ${badge}`); }
      gmReactionCut.kept = gmReactionCut.kept.filter((c) => !gone.has(c));
      gmReactionCut.dropped = [...gmReactionCut.dropped, ...gone];
    }
  } catch (e) { warn("applyTargetSetMutation: add-on price check threw — nothing dropped", e); }
  accepted = gmReactionCut.kept;
  const mut = await applyAcceptedCardMutations(ar, accepted, remotePrompt, costOnlyAccepted);
  if (mut.cancelled) return { cancelled: true };
  // Taken off here so the candidate objects never ride out with the result.
  const unplaced = mut.unplacedDefenderMutations ?? [];
  delete mut.unplacedDefenderMutations;
  // A negate Massive refused at Phase 0: move that candidate OUT of the accepted set
  // (the gmReactionCut pattern) so RESOLVE neither fires the rest of its chain nor
  // consumes its AE (consume_self); the card marks it moot via gmDroppedReactions.
  const massiveRefused = mut.massiveRefused ?? [];
  delete mut.massiveRefused;
  // Same for an insertion the guard refused (blocked Servant): its dropReason is already stamped.
  const insertRefused = mut.insertRefused ?? [];
  delete mut.insertRefused;
  if (insertRefused.length) {
    const gone = new Set(insertRefused);
    gmReactionCut.kept = gmReactionCut.kept.filter((c) => !gone.has(c));
    gmReactionCut.dropped = [...gmReactionCut.dropped, ...insertRefused];
    accepted = gmReactionCut.kept;
  }
  if (massiveRefused.length) {
    const gone = new Set(massiveRefused);
    gmReactionCut.kept = gmReactionCut.kept.filter((c) => !gone.has(c));
    for (const c of massiveRefused) if (c && typeof c === "object") c.dropReason = "Massive: cannot be negated";
    gmReactionCut.dropped = [...gmReactionCut.dropped, ...massiveRefused];
    // Keep the working set in step so the refused candidate never reaches
    // refreshReactionSubjects / recomputeActionProfile below.
    accepted = gmReactionCut.kept;
  }
  let mutatedTargets = mut.targets;
  let perTargetResults = mut.perTargetResults;
  if (mut.negated) {
    // Spread the core result so every override bag it produced (accuracy/grant/
    // cost/…) flows through; only the fields THIS layer transforms are overridden.
    return {
      ...mut,
      targets: mutatedTargets, perTargetResults,
      accuracyOverride: null, hitTokenUuids: null,
      // Carried on this path too — CONFIRM reads it unconditionally, and a
      // negated action that also had a GM removal would otherwise re-admit the
      // dropped candidates.
      acceptedAfterGm: gmReactionCut.kept,
      gmDroppedReactions: gmReactionCut.dropped,
      negated: true, cancelled: false,
    };
  }
  // ── Manual GM overrides (gm-card-override.js) ──────────────────────────────
  // Composed onto the engine's own override channels BEFORE the recompute, so
  // the single shared re-derivation honors them by construction. Ordering is the
  // authority model: the reaction engine has already had its say above; the GM
  // layer overrules it here, and nothing after this re-derives the verdict.
  // Absolute (set-to-value) semantics make the whole layer idempotent, so the
  // preview recompute and the CONFIRM commit can both apply it without drift.
  const gmOverride = ar?.gmOverride ?? null;
  const hasGmOverride = !isGmOverrideEmpty(gmOverride);
  let accuracyOverride = mut.accuracyOverride ?? null;
  const gmHitOverrides = hasGmOverride ? gmHitOverrideMap(gmOverride) : null;
  const gmDamage = hasGmOverride ? gmDamageInput(gmOverride) : null;
  // A hand-set accuracy REPLACES the dice rather than adjusting a total, so it
  // rides the same replaced-roll path check_reroll uses: total, Highest Roll,
  // crit and fumble all re-derive from the new pair. Editing a total instead
  // would leave HR — and therefore damage — describing dice nobody rolled.
  // The attacker's own crit range / fumble threshold are honoured when we have
  // the live actor; without it deriveCheck falls back to the standard rules.
  const gmRoll = hasGmOverride
    ? composeGmRoll(ar, gmOverride, deriveCheck,
        attackerActor?.system?.props ?? null,
        Number(attackerActor?.system?.props?.fumble_threshold) || 1)
    : null;
  // Publish the hand-set roll's TOTAL as an accuracyOverride as well.
  //
  // Replacing ar.roll alone is not enough: the recompute rebuilds `check.total`
  // from the dice plus the ATTACKER'S OWN bonus (computeCheck derives bonusParts
  // from the actor), so a GM's bonus-accuracy field would be shown on the card
  // and then silently ignored when deciding hit/miss. accuracyOverride.to is the
  // engine's existing "the effective to-hit total is not the natural roll" input
  // and is folded in BEFORE the per-target pass, so hit and damage derive
  // together. The dice still flow through ar.roll, which is what drives Highest
  // Roll (and therefore damage), crit and fumble.
  if (gmRoll) {
    const natural = Number(ar?.roll?.total ?? 0);
    accuracyOverride = {
      ...(accuracyOverride ?? {}),
      from: natural,
      to: Number(gmRoll.total),
      blocked: false,
      parts: [...(accuracyOverride?.parts ?? []),
              { source: "GM adjustment", amount: Number(gmRoll.total) - natural, gm: true }],
      gm: true,
    };
  }
  const grantOverride = mut.grantOverride ?? null;
  // Per-target defense overrides (adjust_defense / Verónica): collected from the
  // core mutation and THREADED INTO the recompute (like accuracyOverride), so the
  // recompute itself honors them — one place re-derives hit/miss for every override
  // kind, instead of patching the result after the recompute clobbers it.
  let defenseOverrides = overridesOf(mut.perTargetResults, "defenseOverride");
  // GM-set DEF/MDEF joins the same list (composed at its FRONT, so it wins on a
  // slot a reaction also bumped — the consumer resolves by first match) and
  // rides the existing per-target re-apply. COMPOSED
  // BELOW, after the GM target-set edit — it reads each slot's existing row for
  // the `from` value and the actorUuid, and a GM-ADDED creature has no row in
  // `mut.perTargetResults` at all. Composing here gave that slot
  // `actorUuid: null` and a `from` of the placeholder 10.
  // Per-target incoming-damage overrides (adjust_damage / Ninja Log): collected
  // like defenseOverrides and THREADED INTO the recompute so the rebuilt damage
  // is re-soaked, instead of the recompute clobbering the reduction.
  let damageOverrides = overridesOf(mut.perTargetResults, "damageOverride");
  let hitTokenUuids = null;
  let massiveRederived = false;   // the full per-target re-derive adopted (Massive fail-safe below)
  let recomputeAr = null;         // the post-mutation ar the recompute ran on (shield overflow affinity)
  let recomputeFn = null;         // the recompute itself, reused for the shield's forced-hit affinity pass
  // The recomputed action-level (headline) damage. When a mutation changed the roll
  // (check_reroll), the COMPUTE-time payload.damage has the STALE HR baked into
  // finalIfHit — the card must show THIS instead, sourced from the same recompute as
  // the per-target rows so headline + per-target agree.
  let recomputedDamage = null;
  try {
    // GUARDRAIL: recompute from the POST-mutation action state, never the raw input.
    // Targets + perTargets already come from `mut`; the ROLL must too — otherwise a
    // mutation that changed the dice (check_reroll) would re-derive the whole card
    // (total / HR / crit / hit / damage) from the STALE original dice, so the value
    // updates but the result doesn't. Sourcing the roll from `mut.roll` makes the
    // single shared recompute (recomputeActionProfile) honor any roll change by
    // construction — a new roll-mutating effect just writes ctx.ar and gets correct
    // recalculation for free, no per-effect recompute logic.
    // GM roll wins over the engine's (a reroll mutation) — the table's hand-set
    // dice are the final word, and everything the recompute derives (HR →
    // damage, crit, per-target hit) must come from them.
    // ── GM target-set edit ─────────────────────────────────────────────────
    // Applied HERE — after every reaction mutation, before `mutatedAr` — so the
    // single recompute below derives each surviving and each added row itself.
    // Patching the target list after the recompute would leave an added target
    // with no damage and a removed one still in hitTokenUuids, which is the same
    // failure mode the accuracy fold-in documents.
    //
    // Both operations are idempotent: this rebuilds from the engine's own target
    // set every pass and re-applies the GM's absolute add/remove sets on top, so
    // a preview and the CONFIRM commit land on the same answer.
    if (hasGmOverride) {
      const cut = applyGmTargetRemovals(mutatedTargets, perTargetResults, gmOverride);
      if (cut.removed > 0) {
        mutatedTargets = cut.targets;
        perTargetResults = cut.perTargets;
        log(`GM target edit: removed ${cut.removed} target(s)`);
      }
      const toAdd = gmTargetsToAdd(mutatedTargets, gmOverride);
      if (toAdd.length) {
        // Same builders the engine's own add_target uses (snapshotTargetForToken
        // + rederiveTargetRow → buildPerTarget), so a hand-added target goes
        // through the full pipeline: its own DEF/MDEF, affinity and damage
        // reduction all apply. Anything less would be a target the rules never
        // actually saw.
        const { snapshotTargetForToken } = await import("./snapshot.js" + sfx);
        const addedTargets = [...mutatedTargets];
        const addedRows = [...perTargetResults];
        for (const tokenUuid of toAdd) {
          const tok = await fromUuid(tokenUuid).catch(() => null);
          if (!tok?.actor) { warn(`GM target edit: ${tokenUuid} not resolvable — skipped`); continue; }
          const snap = snapshotTargetForToken(tok);
          const per = snap ? await rederiveTargetRow(ar, snap) : null;
          if (!snap || !per) { warn(`GM target edit: could not derive a row for ${tok.name} — skipped`); continue; }
          const addedVia = { via: "GM adjustment", gm: true };
          per.addedVia = addedVia;
          addedTargets.push({ ...snap, addedVia });
          addedRows.push(per);
          log(`GM target edit: +${tok.actor.name}`);
        }
        mutatedTargets = addedTargets;
        perTargetResults = addedRows;
      }
      // A defender reaction of a creature the GM just added found no row in the
      // reaction pass (placeDefenderMutation): place it on the added row now so it
      // joins the override lists. The GM's own DEF edit (composed next, at the
      // front) and hand-set damage (applied last) still overrule it.
      if (unplaced.length && toAdd.length) {
        const placeCtx = {
          ar: { ...ar, roll: gmRoll ?? mut.roll ?? ar.roll },
          targets: mutatedTargets,
          perTargets: [...perTargetResults],
          accuracyOverride,
          carrierConsumes: mut.carrierConsumes ?? null,
        };
        let placed = 0;
        for (const u of unplaced) {
          if (await placeDefenderMutation(placeCtx, u) !== "applied") continue;
          placed += 1;
          if (u.kind === "adjust_defense") {
            const a = checkAdjusterOf(placeCtx.ar, u.cand, "adjust_defense");
            if (a) (mut.checkAdjusters ??= []).push(a);
          }
        }
        if (placed) {
          perTargetResults = placeCtx.perTargets;
          mut.carrierConsumes = placeCtx.carrierConsumes ?? null;
          mut.mutationsApplied = (mut.mutationsApplied ?? 0) + placed;
          defenseOverrides = overridesOf(perTargetResults, "defenseOverride");
          damageOverrides = overridesOf(perTargetResults, "damageOverride");
        }
      }
      // NOW compose the GM's DEF/MDEF edits — against the POST-edit rows, so a
      // hand-added creature's slot resolves to its own actorUuid and its own
      // engine defence rather than to a null actor and a placeholder `from`.
      defenseOverrides = composeGmDefenseOverrides(gmOverride, defenseOverrides, perTargetResults ?? []);
    }
    const mutatedAr = { ...ar, roll: gmRoll ?? mut.roll ?? ar.roll, targets: mutatedTargets, perTargetResults };
    recomputeAr = mutatedAr;
    if (attackerActor) {
      const { refreshReactionSubjects } = await import("./skill-effects.js" + sfx);
      try { await refreshReactionSubjects({ acceptedCardReactions: accepted, ar: mutatedAr, attackerActor }); }
      catch (e) { warn("applyTargetSetMutation: refreshReactionSubjects threw", e); }
    }
    const { recomputeActionProfile } = await import("./action-profile.js" + sfx);
    recomputeFn = recomputeActionProfile;
    const delta = await recomputeActionProfile({
      ar: mutatedAr, targets: mutatedTargets, acceptedReactions: accepted, round, accuracyOverride, grantOverride, defenseOverrides, damageOverrides, gmHitOverrides, gmDamage,
    });
    if (Array.isArray(delta?.perTargetResults) && delta.perTargetResults.length) {
      perTargetResults = delta.perTargetResults;
      hitTokenUuids = delta.hitTokenUuids ?? null;
      massiveRederived = true;
    }
    // Forward the recomputed headline damage (new HR + reactions + element folded
    // in by projectProfileToActionResult). The card uses it when the roll changed.
    recomputedDamage = delta?.damage ?? null;
  } catch (e) { warn("applyTargetSetMutation: recompute threw", e); }
  // Massive fails SAFE: only the full re-derive divides the damage over the grown
  // target set (an added row is derived alone, as if it were the only target). If
  // that re-derive did not land, a joiner would take the undivided damage and the
  // original targets keep their old share — more damage than the action deals.
  // Drop the joiners instead: the action stays exactly as it was before the join.
  if (!massiveRederived && (mutatedTargets ?? []).some((t) => t?.addedVia?.massive)) {
    const gone = new Set((mutatedTargets ?? []).filter((t) => t?.addedVia?.massive).map((t) => t.tokenUuid));
    warn(`applyTargetSetMutation: Massive re-derive failed — ${gone.size} joiner(s) dropped so no target takes undivided damage`);
    mutatedTargets = mutatedTargets.filter((t) => !gone.has(t?.tokenUuid));
    perTargetResults = (perTargetResults ?? []).filter((r) => !gone.has(r?.tokenUuid));
    if (Array.isArray(hitTokenUuids)) hitTokenUuids = hitTokenUuids.filter((u) => !gone.has(u));
    // The join decisions go too: CONFIRM stamps `acceptedAfterGm` onto acceptedCardReactions
    // (the pill's "Applied" readout), and the card marks `gmDroppedReactions` pills moot.
    const joins = gmReactionCut.kept.filter((c) => isMassiveJoinRowKey(c?.rowKey));
    if (joins.length) {
      gmReactionCut.kept = gmReactionCut.kept.filter((c) => !isMassiveJoinRowKey(c?.rowKey));
      gmReactionCut.dropped = [...gmReactionCut.dropped, ...joins];
    }
  }
  // Illusory Shield PV-split — applied AFTER the recompute because it depends on
  // the recomputed phantasm damage (its affinity/DR). Caps each interposing
  // phantasm at its remaining PV, spills the overflow to the defended creature,
  // and drops the defended creature from the hit list (nullifying the attack's
  // on-hit statuses for it; the phantasm, as the new hit target, can still get
  // them). See applyShieldRedirectMutation + applyShieldSplit.
  let shieldLinks = Array.isArray(mut.shieldLinks) ? mut.shieldLinks : [];
  // Shield fails SAFE on a Massive action too: without the full re-derive, the
  // phantasm's row is the provisional one rederiveTargetRow built for it ALONE
  // (undivided), so splitting it would spill nearly the whole action onto the
  // defended. Drop the shield instead, exactly like the joiners above: the phantasm
  // slot and row go, the defended is back in the action as before, and the shield
  // decision moves to the dropped list (no cost, card pill moot).
  if (!massiveRederived && shieldLinks.length && (mutatedTargets ?? []).some((t) => t?.shieldedVia)
      && await actionIsMassive(ar)) {
    const gone = new Set((mutatedTargets ?? []).filter((t) => t?.shieldedVia).map((t) => t.tokenUuid));
    const phantActors = new Set(shieldLinks.map((l) => l?.phantasmActorUuid).filter(Boolean));
    const defended = new Set(shieldLinks.map((l) => l?.defendedTokenUuid).filter(Boolean));
    warn(`applyTargetSetMutation: Massive re-derive failed — ${gone.size} Illusory Shield slot(s) dropped so no phantasm splits an undivided row`);
    mutatedTargets = mutatedTargets
      .filter((t) => !gone.has(t?.tokenUuid))
      .map((t) => {
        if (!defended.has(t?.tokenUuid) || !t?.shieldedOutOfChain) return t;
        const { shieldedOutOfChain: _drop, ...rest } = t;
        return rest;
      });
    perTargetResults = (perTargetResults ?? []).filter((r) => !gone.has(r?.tokenUuid));
    if (Array.isArray(hitTokenUuids)) hitTokenUuids = hitTokenUuids.filter((u) => !gone.has(u));
    const shields = gmReactionCut.kept.filter((c) => c?.pickedShieldPhantasmUuid && phantActors.has(c.pickedShieldPhantasmUuid));
    if (shields.length) {
      for (const c of shields) if (c && typeof c === "object") c.dropReason = "Massive re-derive failed";
      const s = new Set(shields);
      gmReactionCut.kept = gmReactionCut.kept.filter((c) => !s.has(c));
      gmReactionCut.dropped = [...gmReactionCut.dropped, ...shields];
    }
    mut.mutationsApplied = Math.max(0, (mut.mutationsApplied ?? 0) - shields.length);
    shieldLinks = [];
  }
  if (shieldLinks.length) {
    const codes = await deriveShieldOverflowAffinities({
      recompute: recomputeFn, ar: recomputeAr, targets: mutatedTargets, links: shieldLinks, accepted, round, grantOverride,
    });
    shieldLinks = shieldLinks.map((l) => (codes.has(l?.defendedTokenUuid)
      ? { ...l, overflowAffinity: codes.get(l.defendedTokenUuid).code, overflowReductionParts: codes.get(l.defendedTokenUuid).reductionParts }
      : l));
    const split = applyShieldSplit(perTargetResults, hitTokenUuids, shieldLinks);
    perTargetResults = split.perTargetResults;
    hitTokenUuids = split.hitTokenUuids;
  }
  // Tailor's Life Thread — after the shield (a phantasm soak comes first; the thread splits what lands).
  const lifeLinks = Array.isArray(mut.lifeLinks) ? mut.lifeLinks : [];
  if (lifeLinks.length) {
    const split = applyLifeThreadSplit(perTargetResults, hitTokenUuids, lifeLinks);
    perTargetResults = split.perTargetResults;
    hitTokenUuids = split.hitTokenUuids;
  }
  // GM absolute damage — applied LAST, after every engine pass including the
  // shield split, because a hand-set number is the final figure and must not be
  // re-soaked by anything downstream. Hit/DEF were threaded into the recompute
  // above; only damage is patched here (it is a leaf — see gm-card-override.js).
  // The hit list is then rebuilt from the final rows so on-hit rider AEs follow
  // a GM-forced verdict instead of the pre-override victim set.
  let gmOverrideRows = [];
  if (hasGmOverride) {
    perTargetResults = applyGmDamageOverrides(perTargetResults, gmOverride);
    hitTokenUuids = recomputeHitTokenUuids(perTargetResults, hitTokenUuids);
    gmOverrideRows = gmOverrideDeltaRows(perTargetResults, gmOverride);
  }
  // Itemized accuracy roll — computed ONCE here, the single mutation entry every
  // card recompute funnels through, so EVERY consumer (GM card, player mirror,
  // any reaction-driven update) renders the same composed accuracy. Mirrors how
  // perTargetResults flows. A NON-blocking adjust_accuracy (Cognitive Focus
  // "+SL vs my focus") folds its `parts` into the base roll's checkBonus /
  // checkBonusParts / total; the card re-renders the accuracy fieldset from it
  // via the SAME builder the initial card uses. Blocking overrides (Crossfire)
  // carry no parts → null → the "Negated" treatment owns the display.
  let accuracyRoll = null;
  if (gmRoll) {
    // Hand-set dice: render them directly, exactly as a reroll does. Placed
    // first so a GM edit is what the accuracy fieldset shows even when a
    // reaction also adjusted the check.
    accuracyRoll = { ...gmRoll };
  } else if (accuracyOverride?.rerolled && accuracyOverride.newRoll) {
    // check_reroll REPLACES the dice — render the new roll directly (new rA/rB +
    // total), keeping its modifier breakdown (a reroll leaves checkBonus untouched).
    // The SAME builder the initial card uses then repaints the fieldset, so a reroll
    // displays exactly like an accuracy adjustment, only with the real new dice.
    accuracyRoll = rerolledAccuracyRoll(accuracyOverride);
  } else if (accuracyOverride && !accuracyOverride.blocked
      && Array.isArray(accuracyOverride.parts) && accuracyOverride.parts.length && ar?.roll) {
    const sumParts = accuracyOverride.parts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    accuracyRoll = {
      ...ar.roll,
      checkBonus: (Number(ar.roll.checkBonus) || 0) + sumParts,
      checkBonusParts: [...(ar.roll.checkBonusParts ?? []), ...accuracyOverride.parts],
      total: Number(accuracyOverride.to),
    };
  }
  // Fickle (see check.js): the concealment fields ride `ar.roll`. The GM-roll and
  // check_reroll branches above build a FRESH object from a different source, so
  // they would drop them — and the card re-renders its accuracy fieldset FROM
  // this object, so the panel would un-hide itself the moment a reaction touched
  // the check. That is precisely the failure mode "Fickle must survive reactions"
  // names, so re-graft here rather than at each branch.
  //
  // The shown RANGE moves with any check bonus the override added: the
  // distribution was enumerated at the base bonus, a reroll leaves the bonus (and
  // so the range) alone, and an accuracy bump shifts the whole curve.
  if (accuracyRoll && ar?.roll?.fickle) {
    const shift = (Number(accuracyRoll.checkBonus) || 0) - (Number(ar.roll.checkBonus) || 0);
    const baseRange = ar.roll.fickleRange ?? null;
    accuracyRoll = {
      ...accuracyRoll,
      fickle: true,
      fickleDist: ar.roll.fickleDist ?? null,
      fickleRange: baseRange ? { min: baseRange.min + shift, max: baseRange.max + shift } : null,
    };
  }
  // DEF vs MDEF for the re-rendered accuracy fieldset (icon + "vs Defense" text).
  // Must match buildSkillCard's initial `vsMDef` — i.e. respect an explicit
  // `defense_target_type: "mdef"` on a NON-Spell action (Soul Steal / Pillage /
  // Arc Wand). A bare `skillType === "spell"` check reverted those to the Strike
  // icon + "vs Defense" the moment any check-adjust (accuracy bump / reroll /
  // set_check_die) re-rendered the fieldset, while the per-target rows kept MDEF.
  const accuracyIsSpellish = resolvesVsMagicDefense({
    defenseTargetType: ar?.defenseTargetType,
    isSpell: String(ar?.skillType ?? "").toLowerCase() === "spell",
  });
  // Spread the core mutation result FIRST so every override bag it returns
  // (accuracyOverride, grantOverride, costOverride, mutationsApplied, and any
  // future kind) is forwarded automatically — then override only the fields this
  // layer genuinely transforms (recomputed perTargets, the assembled accuracyRoll
  // display object, hit list). Avoids the "added an override to the core but the
  // wrapper silently dropped it" footgun.
  return {
    ...mut,
    targets: mutatedTargets,
    perTargetResults,
    // The GM-composed accuracy override, NOT `mut.accuracyOverride` — the spread
    // above carries the engine's, which the GM layer may have overruled. The
    // commit path persists whatever this returns, so leaving the spread's value
    // here would drop a hand-set accuracy at Confirm.
    accuracyOverride,
    // The hand-set roll REPLACES the action's roll for every consumer (commit,
    // RESOLVE, crit handling, the post-commit card). Rides out as `roll` so the
    // existing reroll plumbing carries it with no new branch.
    ...(gmRoll ? { roll: gmRoll } : {}),
    // The REACTION-mutated roll, before any GM hand-set dice — the roll an Invoke
    // builds on (bakeReactionRoll). The GM layer is absolute and re-applies on top.
    reactionRoll: mut.roll ?? null,
    // Lets the commit adopt the recomputed headline damage for a damage-only
    // edit, which changes no dice and so would fail a roll-changed test.
    gmDamageApplied: !!gmDamage,
    // What the GM changed, for the card delta / mirror repaint. Empty when the
    // card was never hand-edited.
    gmOverrideRows,
    // The accepted list AFTER the GM's removals pruned it. CONFIRM stamps this
    // onto `acceptedCardReactions`, which is what RESOLVE fires from — stamping
    // the caller's original list would re-admit exactly the candidates this pass
    // just refused to run, and RESOLVE would charge for them.
    acceptedAfterGm: gmReactionCut.kept,
    gmDroppedReactions: gmReactionCut.dropped,
    accuracyRoll, accuracyIsSpellish,
    // Recomputed headline damage (used by the card when the roll changed — reroll).
    // `mut.roll` (post-mutation roll) rides through the `...mut` spread for HR.
    recomputedDamage,
    hitTokenUuids,
    // The links the split actually used (affinity code stamped; empty after the Massive fail-safe).
    shieldLinks: shieldLinks.length ? shieldLinks : null,
    negated: false, cancelled: false,
  };
}

// `costOnlyAccepted` — candidates whose chain already ran at Apply-click (Barrage's
// `_addTarget` splice) and must NOT re-run here, but whose `adjust_cost` surcharge
// still belongs to this action's cost. Phase 2 folds their cost rows into
// ctx.costOverride and touches nothing else. The card-preview path passes none: its
// `accepted` list already carries every applied candidate, and Phases 1/3 skip a
// performer-side candidate anyway (they gate on `reactorActorUuid`, which a
// self-reaction doesn't have) — so the preview and the commit compose the SAME
// surcharge from the same rows.
// Massive "cannot be Negated" — shared by the OFFER and APPLY points.
async function actionIsMassive(ar) {
  try {
    const { actionKeywordsForActionResult } = await import("./action-profile.js");
    return hasMassive(await actionKeywordsForActionResult(ar));
  } catch (e) { warn("card-mutations: Massive keyword read threw", e); return false; }
}

// OFFER side: remove from `cardReactions` (in place) every candidate whose
// UNCONDITIONAL chain (no menu descended) holds a negate_action row, when the
// action is Massive. A negate behind a menu option keeps the card — its other
// options stay playable; Phase 0 below refuses the negate if that option is
// picked. Returns the dropped candidates.
export async function dropNegatesForMassive(ar, cardReactions) {
  const dropped = [];
  if (!Array.isArray(cardReactions) || !cardReactions.length) return dropped;
  if (!(await actionIsMassive(ar))) return dropped;
  for (let i = cardReactions.length - 1; i >= 0; i--) {
    const cand = cardReactions[i];
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    if (rowsHaveBlockableNegate(expandEffectChain(effectTable, cand.ref))) {
      dropped.unshift(cand);
      cardReactions.splice(i, 1);
      log(`card-mutations: massive: cannot be negated — ${cand.carrierName ?? cand.carrierUuid} not offered`);
    }
  }
  return dropped;
}

// Unreflectable (2026-12-13): a boss's signature spell can carry the action keyword
// `unreflectable`. A Mirror (Magic Mirror / Mirror Shield) is not offered against it.
// A "reflect" = a redirect_target row whose destination is the action's performer
// (a targeting row with candidate_source "trigger_attacker"). OFFER-side only: the
// mirror is never shown, so it is never spent. Returns the dropped candidates.
export const UNREFLECTABLE_KEYWORD = "unreflectable";
export function rowsHaveReflect(effectTable, rows) {
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    const lbl = String(r?.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  return (Array.isArray(rows) ? rows : []).some((r) => {
    if (String(r?.effect_kind ?? "").trim().toLowerCase() !== "redirect_target") return false;
    const dest = byLabel.get(String(r.destination_ref ?? "").trim());
    return String(dest?.candidate_source ?? "").trim().toLowerCase() === "trigger_attacker";
  });
}
export async function dropReflectsForUnreflectable(ar, cardReactions) {
  const dropped = [];
  if (!Array.isArray(cardReactions) || !cardReactions.length) return dropped;
  let unreflectable = false;
  try {
    const { actionKeywordsForActionResult } = await import("./action-profile.js");
    const { parseKeywordList } = await import("./massive-keyword.js");
    unreflectable = parseKeywordList(await actionKeywordsForActionResult(ar)).includes(UNREFLECTABLE_KEYWORD);
  } catch (e) { warn("card-mutations: Unreflectable keyword read threw", e); return dropped; }
  if (!unreflectable) return dropped;
  for (let i = cardReactions.length - 1; i >= 0; i--) {
    const cand = cardReactions[i];
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    if (rowsHaveReflect(effectTable, expandEffectChain(effectTable, cand.ref))) {
      dropped.unshift(cand);
      cardReactions.splice(i, 1);
      log(`card-mutations: unreflectable — ${cand.carrierName ?? cand.carrierUuid} not offered`);
    }
  }
  return dropped;
}

export async function applyAcceptedCardMutations(arSnapshot, acceptedCardReactions, remotePrompt = null, costOnlyAccepted = null) {
  const targets = Array.isArray(arSnapshot.targets) ? [...arSnapshot.targets] : [];
  const perTargets = Array.isArray(arSnapshot.perTargetResults) ? [...arSnapshot.perTargetResults] : [];
  // `remotePrompt` rides on the mutation ctx so the redirect/add_target chain
  // ctxs (makeBdChainContext below) route their target picks to the reaction
  // owner's client. Null = local (GM/NPC). See remote-pick.js.
  const ctx = { ar: arSnapshot, targets, perTargets, remotePrompt };
  let mutationsApplied = 0;
  let cancelled = false;

  // Check-adjusting interventions applied this pass (reroll / +accuracy /
  // −DEF·MDEF) — the raw material for the `creature_check_adjusted` event the
  // commit path emits. Records WHO caused each (the reactor for a third-party
  // reaction; the action-taker for a performer-side one like Magical Artillery /
  // Cognitive Focus, which carry no reactorActorUuid) and WHICH mechanism. The
  // commit path diffs baseline-vs-final hits to decide resultChanged + direction.
  const checkAdjusters = [];
  const pushAdjuster = (cand, mechanism) => {
    const a = checkAdjusterOf(ctx.ar, cand, mechanism);
    if (a) checkAdjusters.push(a);
  };
  // Defender changes whose creature had no row yet (placeDefenderMutation).
  const unplaced = [];

  // Phase 0: negate_action — a performer/self reaction (Shadow Possession's
  // Creeped block variant) nullifies the WHOLE action: no hit, no damage, no
  // effects, no reactions. Scans EVERY accepted candidate (not just third-party
  // reactorActorUuid ones — the negate reaction is the actor's OWN). When found,
  // mark `negated`, zero every per-target hit/damage, and set a Blocked accuracy
  // override for the card UI. RESOLVE honors `ar.negated` to skip the outcome +
  // effect/reaction firing. Short-circuits the other phases (they're moot).
  let negated = false;
  let massiveAction = null;   // lazy: only read once a negate_action row shows up
  const massiveRefused = [];  // candidates whose negate Massive blocked (moved out of the accepted set)
  for (const cand of acceptedCardReactions ?? []) {
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    // Walk the CHOSEN menu option(s) too: a negate_action behind a picked
    // option negates (Pressure's "Lose the effect"). With no picks this is
    // exactly expandEffectChain — no menu is descended.
    const rows = expandEffectChainWithPicks(effectTable, cand.ref, cand.chosenMenuPicks);
    if (rowsHaveNegate(rows)) massiveAction ??= await actionIsMassive(arSnapshot);
    const verdict = phase0NegateVerdict(massiveAction, rows);
    if (verdict === "refused") {
      // Defence in depth: Massive attacks cannot be Negated.
      log(`card-mutations: massive: cannot be negated — ignoring negate_action from ${cand.carrierName ?? cand.carrierUuid}`);
      massiveRefused.push(cand);
      continue;
    }
    if (verdict === "negate") {
      negated = true;
      break;
    }
  }
  if (massiveRefused.length) {
    // Out of the accepted set for the rest of this pass too (its cost/chain rows must not apply).
    const gone = new Set(massiveRefused);
    acceptedCardReactions = (acceptedCardReactions ?? []).filter((c) => !gone.has(c));
  }
  if (negated) {
    ctx.negated = true;
    // Keep the REAL accuracy / damage / per-target results on the card — the UI
    // shows them dimmed with a red "Negated" overlay (NOT "Blocked"/zeroed). The
    // outcome is still fully nullified at RESOLVE via ar.negated, so these values
    // are display-only. No accuracyOverride (that drives the "Blocked" treatment).
    return {
      targets: ctx.targets,
      perTargetResults: ctx.perTargets,
      mutationsApplied: 1,
      cancelled: false,
      accuracyOverride: null,
      negated: true,
      checkAdjusters: [],
      massiveRefused,
    };
  }

  // Phase 1: redirect_target (only third-party candidates produce these
  // today — `reactorActorUuid` is the discriminator). A cancelled
  // picker short-circuits the whole pipeline so the caller can revert
  // the provisional pill decision.
  ctx.accepted = acceptedCardReactions ?? [];   // read by claimedByOthers
  for (const cand of acceptedCardReactions ?? []) {
    // A performer-side reflect (Soul Mirror: the bearer's own offensive spell turns on itself) carries no
    // reactorActorUuid: its redirect_source "all_targets" rows run with the performer as the reactor; nothing else does.
    let selfReflect = false;
    if (!cand?.reactorActorUuid) {
      const perf = ctx.ar?.attackerActorRef ?? ctx.ar?.attacker?.actorUuid ?? null;
      const t0 = perf ? await readEffectTableForCandidate(cand) : null;
      if (!t0 || !expandEffectChain(t0, cand.ref).some((r) => String(r?.effect_kind ?? "").trim().toLowerCase() === "redirect_target"
        && String(r?.redirect_source ?? "").trim().toLowerCase() === "all_targets")) continue;
      selfReflect = true;
    }
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    const rows = expandEffectChain(effectTable, cand.ref);
    for (const row of rows) {
      const kind = String(row.effect_kind ?? "").trim().toLowerCase();
      if (selfReflect) {
        if (kind !== "redirect_target" || String(row?.redirect_source ?? "").trim().toLowerCase() !== "all_targets") continue;
        const result = await applyRedirectTargetMutation(ctx, { ...cand, reactorActorUuid: ctx.ar?.attackerActorRef ?? ctx.ar?.attacker?.actorUuid }, row);
        if (result === "applied") mutationsApplied += 1;
        continue;
      }
      if (kind === "redirect_target") {
        const result = await applyRedirectTargetMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
        else if (result === "cancelled") { cancelled = true; break; }
      } else if (kind === "shield_redirect") {
        // Illusory Shield — a Phantasm interposes for a threatened ally. Adds the
        // phantasm slot + records a shieldLink; the PV-capped split runs in
        // applyShieldSplit (post-recompute, in applyTargetSetMutation).
        const result = await applyShieldRedirectMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
        else if (result === "cancelled") { cancelled = true; break; }
      } else if (kind === "life_thread") {
        // Tailor's Life Thread — the partner joins as a slot + a lifeLink; the split runs post-recompute.
        const result = await applyLifeThreadMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
      }
    }
    if (cancelled) break;
  }
  // An insertion the guard refused (a blocked Servant picked as destination / added victim): move the
  // candidate OUT of the accepted set, like massiveRefused, so no cost / charge / consume is spent and
  // the rest of its chain never fires. (add_target's own phase runs later; handled after it.)
  const insertRefused = [];
  const dropInsertRefused = () => {
    const bad = (acceptedCardReactions ?? []).filter((c) => c && c._insertRefused === true);
    if (!bad.length) return;
    for (const c of bad) { insertRefused.push(c); log(`card-mutations: insertion refused — ${c.carrierName ?? c.carrierUuid}: ${c.dropReason ?? ""}`); }
    const gone = new Set(bad);
    acceptedCardReactions = (acceptedCardReactions ?? []).filter((c) => !gone.has(c));
  };
  dropInsertRefused();

  // Phase 2: adjust_accuracy. Action-level — overrides the roll total and
  // recomputes hit/miss for every target. Runs AFTER redirect so it recomputes
  // against the final target identities. BOTH third-party (Crossfire, defender-
  // side `creature_targeted_by_action`) AND performer-side (Cognitive Focus,
  // `creature_performs_action` on the attacker's own action) reactions apply
  // here — the latter carry no `reactorActorUuid` (only a carrier), so gate on
  // having a carrier and let the reactor fall back to the action-taker inside
  // applyAdjustAccuracyMutation.
  for (const cand of acceptedCardReactions ?? []) {
    if (!cand?.reactorActorUuid && !cand?.carrierUuid) continue;
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    const rows = expandEffectChain(effectTable, cand.ref);
    for (const row of rows) {
      const kind = String(row.effect_kind ?? "").trim().toLowerCase();
      if (kind === "adjust_accuracy") {
        const result = await applyAdjustAccuracyMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "adjust_accuracy"); }
      } else if (kind === "check_reroll") {
        // Divination: reroll the action-taker's accuracy dice, recompute hits.
        const result = await applyCheckRerollMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "check_reroll"); }
      } else if (kind === "set_check_die") {
        // set_check_die authored as a DIRECT chain row (e.g. an auto-pick or
        // fixed-value variant, no menu). A build that lets the player choose the
        // die via open_action_menu is reached in Phase 2b instead; this handles the
        // menuless authoring too.
        const result = await applySetCheckDieMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "set_check_die"); }
      } else if (kind === "adjust_defense") {
        // Defender-side: the targeted creature raises its own DEF for this action
        // (Verónica). Per-target; only the reactor's slot recomputes hit/miss.
        const result = await applyAdjustDefenseMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "adjust_defense"); }
        else if (result === "unplaced") unplaced.push({ cand, row, kind });
      } else if (kind === "adjust_damage") {
        // Defender-side: the targeted creature reduces the damage IT is about to
        // take (Ninja Log → 0). Per-target; only the reactor's own slot. Skips
        // the outgoing stage (sender bonuses own that at RESOLVE).
        const result = await applyAdjustDamageMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
        else if (result === "unplaced") unplaced.push({ cand, row, kind });
      } else if (kind === "adjust_grant") {
        // Performer/self reaction heal-boost (Cognitive Focus). Reaction-context
        // adjust_grant ONLY — Potion Rain's in-chain adjust_grant never appears as
        // an accepted reaction candidate, so the two paths never collide.
        const result = await applyAdjustGrantMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
      } else if (kind === "adjust_cost") {
        // Performer/self reaction cost discount (Hypercognition). Records a signed
        // per-resource delta on ctx.costOverride; consumed at RESOLVE by the
        // consume_resource + native-cost debit paths.
        const result = await applyAdjustCostMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
      } else if (kind === "monk_fortress") {
        // Spiritual Fortress: a flat cut per bead on each creature the Monk split beads onto, before affinities.
        const result = await applyMonkFortressMutation(ctx, cand);
        if (result === "applied") mutationsApplied += 1;
      }
    }
  }

  // Phase 2b: menu-option cost adjustment (Cataclysm-style overcharge). A picked
  // open_action_menu option's adjust_cost is NOT reached by Phase 2 above
  // (expandEffectChain stops at the menu row), so walk the player's CHOSEN
  // option(s) and fold the surcharge into ctx.costOverride — the same override
  // Hypercognition's discount writes, applied to the spell's single cost debit at
  // RESOLVE (so the overcharge becomes part of the spell's MP cost, not a side
  // debit). ONLY adjust_cost is taken from the menu expansion — the picked
  // option's adjust_damage is handled by computeSenderDamageBonuses, and rows
  // already reachable via the plain chain were handled in Phase 2 (skipped here).
  for (const cand of acceptedCardReactions ?? []) {
    if (!Array.isArray(cand?.chosenMenuPicks) || !cand.chosenMenuPicks.length) continue;
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    const plainLabels = new Set(expandEffectChain(effectTable, cand.ref).map((r) => r.effect_label));
    const resolveLabel = await menuLabelResolver(ctx, cand);
    const rows = expandEffectChainWithPicks(effectTable, cand.ref, cand.chosenMenuPicks, resolveLabel);
    for (const row of rows) {
      if (plainLabels.has(row.effect_label)) continue;   // already handled in Phase 2
      const kind = String(row.effect_kind ?? "").trim().toLowerCase();
      if (kind === "adjust_cost") {
        const result = await applyAdjustCostMutation(ctx, cand, row);
        if (result === "applied") mutationsApplied += 1;
      } else if (kind === "set_check_die") {
        // A build may let the player pick WHICH die to replace via the reaction's
        // open_action_menu (die A vs die B), so set_check_die lives ONLY in the
        // picked option's chain — unreachable by Phase 2's plain expansion. Apply it
        // here and credit the adjuster (causer falls back to the action-taker for a
        // self reaction) so `creature_check_adjusted` feeds dependent reactions free.
        const result = await applySetCheckDieMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "set_check_die"); }
      } else if (kind === "check_reroll") {
        // A menu that offers "reroll" vs "improve" (My Trust in You: invoke a
        // Trait vs a Bond) keeps each in its own option chain — same handling
        // as Phase 2's direct rows.
        const result = await applyCheckRerollMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "check_reroll"); }
      } else if (kind === "adjust_accuracy") {
        const result = await applyAdjustAccuracyMutation(ctx, cand, row);
        if (result === "applied") { mutationsApplied += 1; pushAdjuster(cand, "adjust_accuracy"); }
      }
    }
  }

  // Phase 2c: cost-only candidates (Barrage). Their chain ran at Apply-click, so
  // re-firing it would re-prompt the picker / re-splice the target — but the
  // extra-target purchase is part of what THIS action costs, so its adjust_cost
  // still has to compose. Take the cost rows and nothing else.
  for (const cand of costOnlyAccepted ?? []) {
    const effectTable = await readEffectTableForCandidate(cand);
    if (!effectTable) continue;
    for (const row of expandEffectChain(effectTable, cand.ref)) {
      if (String(row.effect_kind ?? "").trim().toLowerCase() !== "adjust_cost") continue;
      const result = await applyAdjustCostMutation(ctx, cand, row);
      if (result === "applied") mutationsApplied += 1;
    }
  }

  // Phase 3: add_target (Grappled "shared space" splash). Runs AFTER redirect
  // + accuracy so the appended victims reflect the final target identities and
  // the locked roll. The grappler's Grappling AE (self reaction on
  // creature_targeted_by_action) is the only producer today; Barrage's
  // attacker-side add_target is tagged `_addTarget` and excluded upstream.
  mutationsApplied += await runAddTargetPhase(ctx, acceptedCardReactions);
  dropInsertRefused();

  // Phase 3b: a defender change whose creature arrived with the Phase 3 splash
  // lands on its new row now. Anything still without a row waits for the GM's
  // added targets (applyTargetSetMutation).
  const stillUnplaced = [];
  for (const u of unplaced) {
    const result = await placeDefenderMutation(ctx, u);
    if (result !== "applied") { stillUnplaced.push(u); continue; }
    mutationsApplied += 1;
    if (u.kind === "adjust_defense") pushAdjuster(u.cand, "adjust_defense");
  }

  return {
    targets: ctx.targets,
    perTargetResults: ctx.perTargets,
    mutationsApplied,
    cancelled,
    // Defender changes still without a row — candidate + effect row pairs, for
    // applyTargetSetMutation only (it takes them off before returning).
    unplacedDefenderMutations: stillUnplaced,
    // Candidates whose negate Massive blocked — applyTargetSetMutation takes them off.
    massiveRefused,
    insertRefused,
    accuracyOverride: ctx.accuracyOverride ?? null,
    grantOverride: ctx.grantOverride ?? null,
    costOverride: ctx.costOverride ?? null,
    shieldLinks: ctx.shieldLinks ?? null,
    lifeLinks: ctx.lifeLinks ?? null,
    // The POST-mutation roll. A mutation that changes the dice (check_reroll)
    // reassigns ctx.ar, so this is the authoritative roll the recompute must read
    // — NOT the caller's original `ar`. Surfacing it here is what lets
    // applyTargetSetMutation re-derive total/HR/crit/hit/damage from the new dice
    // via the SAME recomputeActionProfile every other mutation uses. Any future
    // roll-changing mutation is reflected automatically by writing ctx.ar.
    roll: ctx.ar?.roll ?? null,
    // Reactions that REPLACED dice this pass (check_reroll / set_check_die) — what
    // bakeReactionRoll folds into the base before an Invoke.
    rollChangers: ctx.rollChangers ?? [],
    negated: false,
    // Check-adjusting interventions applied (causer + mechanism per applied
    // accuracy/reroll/defense mutation). Rides through applyTargetSetMutation's
    // `...mut` spread; the commit path turns these into creature_check_adjusted.
    checkAdjusters,
    // Generic deferred durable AE-charge writes requested by a mutation (e.g.
    // set_check_die's old-face writeback) — applied EXACTLY once by the commit
    // path, never on a preview pass. [{ aeUuid, charges }].
    chargeWrites: ctx.chargeWrites ?? null,
    // Generic deferred ONE-SHOT carrier consumption (`consume_carrier_charge`) —
    // the Apply→Spent half of a card-previewed reaction. Same commit-once
    // contract as chargeWrites. [{ aeUuid, count, deleteWhenEmpty }].
    carrierConsumes: ctx.carrierConsumes ?? null,
  };
}

// Build the `creature_check_adjusted` event objects for a committed action.
// PURE — no actor resolution, no dispatch; the commit path (state-handlers)
// resolves actors + queues them onto the post-resolve ledger.
//
//   ar           — the PRE-mutation action result (baseline hits + roll + attacker)
//   finalPerTargets — the post-mutation per-target rows (final hits)
//   finalRoll    — the post-mutation roll (check_reroll changes the dice)
//   accuracyOverride — present when an accuracy/reroll override set a new total
//   adjusters    — [{ causerActorUuid, causerTokenUuid, mechanism }] from the mutation
//
// Returns ONE event per distinct causer (mechanisms merged), each carrying
// before/after number snapshots + resultChanged. Empty when nothing adjusted.
//
// resultChanged is a CARD-LEVEL fact (did any per-target hit move). It is exact
// when a single causer adjusted the check (the overwhelmingly common case — a
// performer's own +accuracy, a single reroll). With multiple distinct causers on
// one card it is attributed to each contributor (a minor, documented over-credit;
// the "1 per card" + resource hardMax keep the economy impact negligible).
export function buildCheckAdjustedEvents({ ar, finalPerTargets, finalRoll, accuracyOverride, adjusters } = {}) {
  if (!Array.isArray(adjusters) || !adjusters.length) return [];
  const subjectActorUuid = ar?.attacker?.actorUuid ?? ar?.attackerActorRef ?? null;
  const subjectTokenUuid = ar?.attacker?.tokenUuid ?? null;

  const keyOf = (r) => String(r?.tokenUuid ?? r?.actorUuid ?? "");
  const baseHit = new Map((ar?.perTargetResults ?? []).map((r) => [keyOf(r), !!r?.hit]));
  const finalHit = new Map((finalPerTargets ?? []).map((r) => [keyOf(r), !!r?.hit]));
  const finalActor = new Map((finalPerTargets ?? []).map((r) => [keyOf(r), r?.actorUuid ?? null]));

  // Per-target hit crossings (present on both sides with a changed hit bool).
  const flipped = [];
  for (const [k, fh] of finalHit) {
    if (baseHit.has(k) && baseHit.get(k) !== fh) flipped.push({ key: k, to: fh });
  }
  const resultChanged = flipped.length > 0;

  const before = {
    total: Number(ar?.roll?.total) || 0,
    rA: ar?.roll?.rA ?? null, rB: ar?.roll?.rB ?? null, hr: ar?.roll?.hr ?? null,
    isCrit: !!ar?.roll?.isCrit, isFumble: !!ar?.roll?.isFumble,
    perTarget: [...baseHit].map(([targetUuid, hit]) => ({ targetUuid, hit })),
  };
  const afterTotal = Number(accuracyOverride?.to ?? finalRoll?.total ?? ar?.roll?.total) || 0;
  const after = {
    total: afterTotal,
    rA: finalRoll?.rA ?? ar?.roll?.rA ?? null, rB: finalRoll?.rB ?? ar?.roll?.rB ?? null,
    hr: finalRoll?.hr ?? ar?.roll?.hr ?? null,
    isCrit: !!(finalRoll?.isCrit ?? ar?.roll?.isCrit), isFumble: !!(finalRoll?.isFumble ?? ar?.roll?.isFumble),
    perTarget: [...finalHit].map(([targetUuid, hit]) => ({ targetUuid, hit })),
  };

  // Direction relative to the SUBJECT's success: more hits / higher total = improved.
  const hitsBefore = [...baseHit.values()].filter(Boolean).length;
  const hitsAfter  = [...finalHit.values()].filter(Boolean).length;
  let direction = null;
  if (hitsAfter > hitsBefore) direction = "improved";
  else if (hitsAfter < hitsBefore) direction = "worsened";
  else if (afterTotal > before.total) direction = "improved";
  else if (afterTotal < before.total) direction = "worsened";

  // Single flipped target → name it (so CHECK_ADJUST_AGAINST_ME can match).
  const targetActorUuid = flipped.length === 1
    ? (finalActor.get(flipped[0].key) ?? null) : null;

  // Group adjusters by causer, merging mechanisms.
  const byCauser = new Map();
  for (const a of adjusters) {
    if (!a?.causerActorUuid) continue;
    const e = byCauser.get(a.causerActorUuid) ?? { causerActorUuid: a.causerActorUuid, causerTokenUuid: a.causerTokenUuid ?? null, mechanism: new Set() };
    e.mechanism.add(a.mechanism);
    if (!e.causerTokenUuid && a.causerTokenUuid) e.causerTokenUuid = a.causerTokenUuid;
    byCauser.set(a.causerActorUuid, e);
  }

  return [...byCauser.values()].map((e) => ({
    trigger: "creature_check_adjusted",
    subjectActorUuid, subjectTokenUuid,
    // sourceActorUuid mirrors subjectActorUuid so the legacy reaction_source
    // (self/ally/enemy) filter — which keys off payload.sourceActorUuid — scopes
    // against the checker, like every other bridged trigger.
    sourceActorUuid: subjectActorUuid, sourceTokenUuid: subjectTokenUuid,
    causerActorUuid: e.causerActorUuid, causerTokenUuid: e.causerTokenUuid,
    mechanism: [...e.mechanism],
    before, after, resultChanged, direction,
    scope: "target", targetActorUuid,
  }));
}

// Nox B5: read-only access for target-insert-guard.dropBlockedInsertions (lazy import, no cycle).
export const readCandidateEffectTable = readEffectTableForCandidate;
export const expandCandidateEffectChain = expandEffectChain;
