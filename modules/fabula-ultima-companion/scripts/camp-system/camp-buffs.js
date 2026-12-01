// ============================================================================
// Camp buffs — asking the holder, and spending the buff
//
// Used by the Battle Director (skill-effects.js) and by everything outside a
// battle (apply-damage-core, dungeon tiles, the healing menu, held statuses).
// The rules of each buff are in camp-buffs-rules.js.
//
// Contract: a question is only asked when a yes would change something, a "no"
// (or no answer) never spends the buff, and nothing here cancels somebody
// else's document write: the caller asks BEFORE it writes. The hooks this
// replaces cancelled the actor update itself, which lost a rest's HP (Pep Talk)
// and left the engine believing in damage that had not landed (Daydream).
//
// Massage in a battle is not here: it is a reaction row on its own effect.
// ============================================================================
import * as rules from "./camp-buffs-rules.js";
import {
  NS, findCampBuff, campBuffsOf, readCampBuff, daydreamLoss, boostedRecovery, massageDiscount,
  meditateDiscount, recoveryGain, trainingMayBlock, pickCurse,
} from "./camp-buffs-rules.js";
import { classifyEffect, TIER } from "../battle-director/status-classifier.js";

const TAG = "[CampBuffs]";
const USE = 1, NOT_NOW = 0, NOT_THIS_BATTLE = -1;
const PROMPT_Z = 140;   // above the healing menu (120)

const activeDirector = () => globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;

async function noOneToAsk() {
  if (typeof document === "undefined") return true;
  if (globalThis.__FU_HARNESS_HEADLESS__ === true) return true;
  try { return !!(await import("../battle-director/sim/sim-mode.js")).SimMode.active; }
  catch { return false; }
}

// Tests answer here: async ({ actor, buff, body }) => 1 use | 0 not now | -1 not this battle.
let _decider = null;
export function setCampBuffDecider(fn) { _decider = typeof fn === "function" ? fn : null; }

// "Not this battle" answers: effect uuid → the battle's id. Memory only.
const _muted = new Map();
// One question per answering player at a time: two open picks to one player can
// answer each other (remotePick matches a reply by user, not by request).
const _turn = new Map();

function ownerUserIdOf(actor) {
  if (!globalThis.game?.users) return null;
  const S = globalThis.FUCompanion?.api?.Spectator;
  if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor);
  return (game.users?.contents ?? [])
    .filter((u) => !u.isGM && u.active && actor.testUserPermission?.(u, "OWNER"))
    .sort((a, b) => a.id.localeCompare(b.id))[0]?.id ?? null;
}

async function promptHolder({ actor, buff, body, useLabel }) {
  if (_decider) return await _decider({ actor, buff, body });
  if (await noOneToAsk()) return NOT_NOW;
  const director = activeDirector();
  const name = buff.ae.name;
  const options = [
    { primary: useLabel, value: USE, imageUrl: buff.ae.img ?? null, cardHtml: `<p>${body}</p>` },
  ];
  // In a battle the question docks in the command drawer, where "no" is a row of its own.
  if (director) options.push({ primary: "Not now", value: NOT_NOW, cardHtml: `<p>Keep ${name} for later.</p>` },
    { primary: "Not this battle", value: NOT_THIS_BATTLE, cardHtml: `<p>Keep ${name} and stop asking until this battle ends.</p>` });
  const spec = {
    title: buff.charges > 1 ? `${name} (${buff.charges} uses left)` : name,
    subtitle: body, options, cancelLabel: "Not now", zIndex: PROMPT_Z,
  };
  const ownerId = game.user?.isGM ? ownerUserIdOf(actor) : null;
  if (ownerId) {
    const [{ remotePick, REMOTE_PICK_KINDS }, { getIntentChannel }] = await Promise.all([
      import("../battle-director/remote-pick.js"), import("../battle-director/intent-channel.js"),
    ]);
    return await remotePick({
      channel: getIntentChannel(), targetUserId: ownerId, combatId: director?.combatId ?? null,
      kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: NOT_NOW, spec,
    });
  }
  const { pickFromList } = await import("../battle-director/list-picker.js");
  return await pickFromList(spec);
}

async function spend(buff) {
  const ae = buff.ae;
  try {
    if (buff.chargeFlag && buff.charges > 1) await ae.update({ [`flags.${NS}.${buff.chargeFlag}`]: buff.charges - 1 });
    else await ae.delete();
    return true;
  } catch (e) { console.warn(TAG, `could not spend ${ae?.name}`, e); return false; }
}

// Ask about one buff, and spend it on a yes. `describe(buff)` returns the
// question, or null when using it would change nothing. Resolves to the buff
// that was spent, or null.
async function offer(actor, kind, describe) {
  const first = findCampBuff(actor, kind);
  if (!first) return null;
  const key = first.ae.uuid ?? first.ae.id;
  const line = ownerUserIdOf(actor) ?? "local";
  const prev = _turn.get(line) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const buff = findCampBuff(actor, kind);      // an earlier question may have spent it
    if (!buff) return null;
    const battle = activeDirector()?.combatId ?? null;
    if (battle && _muted.get(key) === battle) return null;
    const q = describe(buff);
    if (!q) return null;
    const answer = await promptHolder({ actor, buff, ...q });
    if (answer === NOT_THIS_BATTLE && battle) _muted.set(key, battle);
    if (answer !== USE) return null;
    const live = findCampBuff(actor, kind);      // gone while the question was open
    if (!live || !(await spend(live))) return null;
    console.log(TAG, `${actor.name} used ${live.ae.name}`);
    return live;
  });
  _turn.set(line, run);
  try { return await run; }
  catch (e) { console.warn(TAG, `${kind} question failed`, e); return null; }
  finally { if (_turn.get(line) === run) _turn.delete(line); }
}

/**
 * HP about to be lost (after Shield). Resolves to the HP that will be lost.
 * Not asked when it would leave the holder at 0 either way.
 */
export async function askDaydream(actor, loss) {
  const n = Math.max(0, Math.floor(Number(loss) || 0));
  if (n <= 0) return n;
  const used = await offer(actor, "daydream", (b) => {
    const to = daydreamLoss(n, b.pct);
    if (to >= n || to >= (Number(actor.system?.props?.current_hp) || 0)) return null;
    return {
      body: `${actor.name} is about to lose ${n} HP. Use Daydream to lose ${to} instead?`,
      useLabel: `Use: ${n} → ${to} HP`,
    };
  });
  return used ? daydreamLoss(n, used.pct) : n;
}

/** HP / MP about to be recovered. Resolves to the amount that will be recovered. */
export async function askRecovery(actor, resource, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  const kind = resource === "hp" ? "doublePortion" : resource === "mp" ? "pepTalk" : null;
  if (!kind || n <= 0) return amount;
  const R = resource.toUpperCase();
  const used = await offer(actor, kind, (b) => {
    const p = actor.system?.props ?? {};
    if (recoveryGain({ current: p[`current_${resource}`], max: p[`max_${resource}`], amount: n, buff: b }) <= 0) return null;
    const to = boostedRecovery(n, b);
    return {
      body: `${actor.name} is about to recover ${n} ${R}. Use ${b.ae.name} to recover ${to} instead?`,
      useLabel: `Use: ${n} → ${to} ${R}`,
    };
  });
  return used ? boostedRecovery(n, used) : amount;
}

/**
 * An MP cost about to be paid outside a battle: Massage, then Meditate.
 * Massage never applies to a Ritual. Resolves to the MP taken off.
 */
export async function askMpDiscount(actor, cost, { ritual = false } = {}) {
  const n = Math.max(0, Math.floor(Number(cost) || 0));
  const off = ritual ? 0 : await askMassage(actor, n);
  return off + await askMeditate(actor, n - off);
}

export async function askMeditate(actor, cost) {
  const n = Math.max(0, Math.floor(Number(cost) || 0));
  if (n <= 0) return 0;
  const used = await offer(actor, "meditate", (b) => ({
    body: `${actor.name} is about to pay ${n} MP. Use Meditate to pay ${n - meditateDiscount(n, b.flat)} instead?`,
    useLabel: `Use: ${n} → ${n - meditateDiscount(n, b.flat)} MP`,
  }));
  return used ? meditateDiscount(n, used.flat) : 0;
}

export async function askMassage(actor, cost) {
  const n = Math.max(0, Math.floor(Number(cost) || 0));
  if (n <= 0) return 0;
  const used = await offer(actor, "massage", (b) => {
    const off = massageDiscount(n, b.pct);
    if (off <= 0) return null;
    return {
      body: `${actor.name} is about to pay ${n} MP. Use Massage to pay ${n - off} instead?`,
      useLabel: `Use: ${n} → ${n - off} MP`,
    };
  });
  return used ? massageDiscount(n, used.pct) : 0;
}

// Training answers, so one source asks once: key → { block: Promise, at, pending }.
const _trainingAnswers = new Map();
const SAME_SOURCE_MS = 4000;       // a chain outside an action has no id to key on
const ACTION_KEEP_MS = 10 * 60_000;

function rememberedAnswer(key) {
  const now = Date.now();
  for (const [k, v] of _trainingAnswers) if (!v.pending && now - v.at > ACTION_KEEP_MS) _trainingAnswers.delete(k);
  const hit = _trainingAnswers.get(key);
  if (!hit) return null;
  const keep = key.includes("|action:") ? ACTION_KEEP_MS : SAME_SOURCE_MS;
  return hit.pending || now - hit.at <= keep ? hit : null;
}

/**
 * A status about to land on `actor`. Resolves true when Training stops it.
 *   effect      the effect (document, data, or { name, statuses })
 *   applierIds  ids / uuids of whoever causes it; empty = a hazard or an event
 *   sourceKey   every status of one source shares ONE question and one charge
 */
export async function askTraining({ actor, effect, applierIds = [], sourceKey = "", sourceName = "", unblockable = false } = {}) {
  if (!actor) return false;
  const key = `${actor.uuid}|${sourceKey}`;
  const hit = rememberedAnswer(key);          // its last charge may have gone on this very source
  if (!hit && !findCampBuff(actor, "training")) return false;
  const isDebuff = classifyEffect(effect) === TIER.DEBUFF && String(effect?.name ?? "").trim().toLowerCase() !== "crisis";
  const standing = effect?.flags?.[NS]?.directorPermanent === true;
  if (!trainingMayBlock({ actorIds: [actor.uuid, actor.id], applierIds, standing, unblockable, isDebuff })) return false;
  if (hit) { hit.at = Date.now(); return await hit.block; }
  const entry = { at: Date.now(), pending: true, block: null };
  entry.block = offer(actor, "training", () => ({
    body: `${actor.name} is about to suffer ${effect.name}${sourceName ? ` from ${sourceName}` : ""}. Use Training to suffer no status from this?`,
    useLabel: `Block ${effect.name}`,
  })).then((used) => !!used).finally(() => { entry.pending = false; entry.at = Date.now(); });
  _trainingAnswers.set(key, entry);
  return await entry.block;
}

/** The Battle Director's call: the source is read off the chain context. */
export async function trainingBlocksInChain(actor, effect, ctx, { unblockable = false } = {}) {
  if (ctx?.captureMode || ctx?.mode === "preview") return false;
  const director = ctx?.director ?? activeDirector();
  const inst = director?.state === "RESOLVE" ? director.ctx?.actionResult?._instanceId ?? null : null;
  // A status somebody else put on the holder reacts AS the holder: whoever
  // applied that status is the one causing what it does next.
  const applier = ctx?.appliedByActorUuid ?? ctx?.reactorActor?.uuid ?? null;
  return await askTraining({
    actor, effect, applierIds: [applier], unblockable,
    sourceKey: inst ? `action:${inst}|${applier ?? ""}` : `chain:${applier ?? ""}|${ctx?.sourceUuid ?? ctx?.skill?.uuid ?? ""}`,
    sourceName: ctx?.sourceLabel ?? ctx?.skill?.name ?? ctx?.reactorActor?.name ?? "",
  });
}

/** Outside a battle: the actors that still take the status. */
export async function trainingFilter(actors, effects, { sourceKey, sourceName = "" } = {}) {
  const debuff = [].concat(effects ?? []).find((e) => classifyEffect(e) === TIER.DEBUFF);
  if (!debuff) return [...actors];
  const key = sourceKey || `field:${Date.now()}:${Math.random()}`;
  const blocked = await Promise.all(actors.map((actor) => askTraining({ actor, effect: debuff, sourceKey: key, sourceName })));
  return actors.filter((_, i) => !blocked[i]);
}

// ── outside a battle: apply-damage-core asks here before it writes ──────────

/** Does this actor hold a buff that could touch this kind of write? */
export function mayReact(actor, { valueType = "hp", isRecovery = false } = {}) {
  if (valueType === "hp") return !!(findCampBuff(actor, "daydream") || findCampBuff(actor, "doublePortion"));
  return valueType === "mp" && isRecovery && !!findCampBuff(actor, "pepTalk");
}

/** Decide once from a dry run's record: { hpLossCut } | { recoverBonus } | null. */
export async function decideField(actor, record) {
  const key = String(record?.changeKey ?? "");
  if (key === "hpReduction") {
    if (!((Number(record.hp?.from) || 0) > (Number(record.hp?.to) || 0))) return null;
    // The whole hit past Shield, overkill included: the same number a battle cuts.
    const loss = (Number(record.finalValue) || 0) - ((Number(record.shield?.from) || 0) - (Number(record.shield?.to) || 0));
    const to = await askDaydream(actor, loss);
    return to < loss ? { hpLossCut: loss - to } : null;
  }
  const res = key === "hpRecovery" ? "hp" : key === "mpRecovery" ? "mp" : null;
  if (!res) return null;
  const amount = Math.abs(Number(record.finalValue) || Number(record.resolvedBase) || 0);
  const to = await askRecovery(actor, res, amount);
  return to > amount ? { recoverBonus: to - amount } : null;
}

/** The actor's player picks one option ({ primary, secondary?, imageUrl?, value, disabled? }). Null = no pick. */
export async function pickAs(actor, { title, subtitle = "", options }) {
  const v = await openPick(actor, { title, subtitle, options });
  // Another open question to the same player can answer this one (see _turn):
  // only an option that was really on offer counts.
  return options.some((o) => !o.disabled && o.value === v) ? v : null;
}

async function openPick(actor, { title, subtitle, options }) {
  if (_decider) return (await _decider({ actor, title, options })) ?? null;
  if (await noOneToAsk()) return null;
  const spec = { title, subtitle, options, cancelLabel: "Cancel", zIndex: PROMPT_Z };
  const ownerId = game.user?.isGM ? ownerUserIdOf(actor) : null;
  if (ownerId) {
    const [{ remotePick, REMOTE_PICK_KINDS }, { getIntentChannel }] = await Promise.all([
      import("../battle-director/remote-pick.js"), import("../battle-director/intent-channel.js"),
    ]);
    return await remotePick({ channel: getIntentChannel(), targetUserId: ownerId, kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null, spec });
  }
  const { pickFromList } = await import("../battle-director/list-picker.js");
  return await pickFromList(spec);
}

// ── Magic Lesson ────────────────────────────────────────────────────────────

/** The spells an actor may cast from its lessons: [{ spell, buff, teacher }]. */
export function lessonSpells(actor) {
  const out = [];
  for (const buff of campBuffsOf(actor, "magicLesson")) {
    const teacher = game.actors?.get(buff.teacherId) ?? null;
    let spell = null;
    try { spell = fromUuidSync(buff.spellUuid); } catch { spell = null; }
    // A reloaded save can give the teacher's copy a new id: find it by name.
    if (!spell?.system) spell = (teacher?.items?.contents ?? []).find((i) => i.name === buff.spellName && String(i.system?.props?.skill_type ?? "").toLowerCase() === "spell") ?? null;
    if (spell?.system) out.push({ spell, buff, teacher: spell.parent ?? teacher });
  }
  return out;
}

/** The lesson a cast of `spellUuid` by `actor` uses, else null (its own spell). */
export function lessonFor(actor, spellUuid) {
  if (!actor || !spellUuid) return null;
  return lessonSpells(actor).find((l) => l.spell.uuid === spellUuid && l.spell.parent?.uuid !== actor.uuid) ?? null;
}

export async function spendLesson(actor, spellUuid) {
  const l = lessonFor(actor, spellUuid);
  if (!l) return false;
  const ok = await spend(l.buff);
  if (ok) console.log(TAG, `${actor.name} used ${l.buff.ae.name}`);
  return ok;
}

/** A buff whose reaction was applied to a card that is now settled (Martial Practice). */
export async function settleConfirmSpends(uuids, { confirmed }) {
  if (!confirmed) return;
  for (const u of new Set(uuids ?? [])) {
    const ae = await fromUuid(u).catch(() => null);
    const buff = readCampBuff(ae);
    if (buff) await spend(buff);
  }
}

// ── Curse ───────────────────────────────────────────────────────────────────

/** Conflict start: each curse a combatant carries lands on one enemy Villain. */
export async function sweepCurses(director) {
  const list = director?.dCombat?.combatants ?? [];
  const actorOf = (c) => c?.actorDoc ?? c?.actor ?? null;
  const villains = list.filter((c) => c?.side === "enemy" && !c?.defeated && (c?.isVillain || actorOf(c)?.system?.props?.isVillain === true));
  if (!villains.length) return;
  const SE = await import("../battle-director/skill-effects.js");
  const seen = new Set();
  for (const c of list) {
    const caster = actorOf(c);
    if (c?.side === "enemy" || !caster || seen.has(caster.uuid)) continue;
    seen.add(caster.uuid);
    for (const buff of campBuffsOf(caster, "curse")) {
      const target = villains[Math.floor(Math.random() * villains.length)];
      const victim = actorOf(target);
      const tokenUuid = target.tokenUuid ?? target.tokenDoc?.uuid ?? null;
      if (!victim || !tokenUuid) continue;
      const names = pickCurse(buff.tier, {
        canTake: (n) => SE.getConditionAffinityFor(victim, { statuses: [n.toLowerCase()], name: n }) !== "IM",
      });
      if (!names.length) { console.log(TAG, `${victim.name} is immune to every curse debuff: ${buff.ae.name} waits`); continue; }
      const table = {
        c: { effect_label: "curse", effect_kind: "chain", chain_steps: ["said", ...names.map((_, i) => `s${i}`)].join(",") },
        n: { effect_label: "said", effect_kind: "notify", notify_type: "card", notify_message: `Curse: ${names.join(" + ")}`, notify_abort: false },
      };
      names.forEach((n, i) => { table[`s${i}`] = { effect_label: `s${i}`, effect_kind: "apply_ae", ae_template_ref: n, target_ref: "action_targets" }; });
      const casterToken = c.tokenDoc ?? (c.tokenUuid ? await fromUuid(c.tokenUuid).catch(() => null) : null);
      const res = await SE.applyEffectByLabel("curse", {
        director, dCombat: director.dCombat, reactorActor: caster, reactorToken: casterToken, skill: null,
        carrierImg: buff.ae.img, payload: {}, effect_table: table, runtimeEffectTable: table,
        actionTargetUuids: [tokenUuid], hitActionTargetUuids: [tokenUuid], sourceLabel: "Curse", sourceUuid: buff.ae.uuid,
      });
      if (res?.ok) {
        console.log(TAG, `${caster.name}'s curse: ${names.join(" + ")} on ${victim.name}`);
        await spend(buff);
      }
    }
  }
}

const api = {
  askDaydream, askRecovery, askMassage, askMeditate, askMpDiscount, askTraining, trainingFilter, mayReact, decideField,
  findCampBuff, campBuffsOf, readCampBuff, setCampBuffDecider, lessonSpells, lessonFor, spendLesson, sweepCurses, spend, pickAs, rules,
};
globalThis.FUCompanion = globalThis.FUCompanion ?? {};
globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
globalThis.FUCompanion.api.campBuffs = api;
