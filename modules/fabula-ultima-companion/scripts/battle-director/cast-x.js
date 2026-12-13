// ============================================================================
// Cast X: an action that is declared now and goes off later.
//
//   Declare   targets locked, cost paid, the turn is spent (kind "CastStart").
//   Tick      a round is worth 10 points, split over its turns (cast-x-rules.js).
//   Full      it goes off before the acting creature's turn, as a normal action
//             with the normal hooks. The caster keeps a turn it has not taken.
//   Activate  a caster that takes its turn with the bar up spends the turn on it
//             (+5 points) and it goes off at once if that fills it.
//   Break     damage rolls MIG + WLP once per damage instance; a status that
//             blocks the action and KO break it with no roll. No refund.
//
// ── Where the state lives ───────────────────────────────────────────────────
//
// The Cast is one Active Effect on the caster. Foundry persists it, F5 and the
// rewind restore it with the actor, and every client draws the bar from it with
// no socket (cast-bar.js). The free-action queue is memory only, so a full Cast
// that was queued and lost to an F5 is simply queued again at the next tick. The
// round clock is on DirectorCombat (dc.castClock) and is saved with it.
// ============================================================================

import { log, warn } from "./logger.js";
import { freeActionQueue } from "./free-action-queue.js";
import { getStack } from "./continuation-stack.js";
import { getBlockedActionLabels } from "./snapshot.js";
import { SimMode } from "./sim/sim-mode.js";
import { endAllGauges, gaugeReactor, payGaugesAtRoundEnd, tickGaugesAtTurnStart } from "./gauge.js";
import {
  FLAG_NS, SPEED_KEY, FOCUS_KEY, POINTS_PER_FREE_ROUND, POINTS_PER_ROUND, ACCELERATE_POINTS,
  addPoints, castCheck, castCheckDL, castSpeed, castTimeOf, damageOfInstance, isFull, newClock,
  rollDie, sumChanges, syncClock, takeRest, takeTurn, turnsLeftEstimate,
} from "./cast-x-rules.js";

export { castTimeOf } from "./cast-x-rules.js";

export const CAST_AE_NAME = "Casting";
/** The Casting entry of the Debuff library: icon, text and status id. */
const CAST_AE_SOURCE = { item: "XVOWOq9oUmEECGrU", effect: "LHEX0HGXQNLxQxTF" };
const FALLBACK_IMG = "icons/svg/clockwork.svg";
/** The bar's slide, and the finish it plays when full (cast-bar.js); the action starts at FINISH_LEAD of it. */
export const SLIDE_MS = 1350;
export const FINISH_MS = 1150;
export const FINISH_LEAD = 0.72;
const _movedAt = new Map();   // Cast effect id -> when its bar last moved (GM)
export const START_TRIGGER = "creature_starts_casting";

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const propsOf = (actor) => actor?.system?.props ?? {};
const actorOfCombatant = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const effectsOf = (actor) => (actor?.appliedEffects ? Array.from(actor.appliedEffects) : (actor?.effects?.contents ?? []));

// ── Reading ─────────────────────────────────────────────────────────────────

export function isCastEffect(effect) {
  return !!effect?.flags?.[FLAG_NS]?.cast;
}

/** The actor's Cast effect, or null. */
export function castEffectOf(actor) {
  try { return actor?.effects?.find?.((e) => isCastEffect(e) && !e.disabled) ?? null; }
  catch { return null; }
}

/** The actor's Cast data ({ x, points, skillName, ... }), or null. */
export function castOf(actor) {
  return castEffectOf(actor)?.flags?.[FLAG_NS]?.cast ?? null;
}

export function castSpeedOf(actor) {
  const p = propsOf(actor);
  return castSpeed({ dex: p.dex_current ?? p.dex_base, ins: p.ins_current ?? p.ins_base, bonus: sumChanges(effectsOf(actor), SPEED_KEY) });
}

export function castFocusOf(actor) {
  return num(propsOf(actor).cast_focus) + sumChanges(effectsOf(actor), FOCUS_KEY);
}

const commandLabel = (cast) => (String(cast?.command ?? "").toLowerCase() === "spell" ? "Spell" : "Skill");

/** Why this caster can no longer finish its Cast (a status name, "KO"), or null. */
export function castBlockReason(actor, cast = castOf(actor)) {
  if (!actor || !cast) return null;
  if (num(propsOf(actor).current_hp, 1) <= 0) return "KO";
  try { return getBlockedActionLabels(actor).get(commandLabel(cast)) ?? null; }
  catch (e) { warn("cast-x: blocked-action read threw", e); return null; }
}

function* casters(director) {
  for (const c of director?.dCombat?.combatants ?? []) {
    const actor = actorOfCombatant(c);
    const ae = castEffectOf(actor);
    if (ae) yield { c, actor, ae, cast: ae.flags[FLAG_NS].cast };
  }
}

// ── The clock ───────────────────────────────────────────────────────────────

function clockOf(dc) {
  dc.castClock ??= newClock();
  return syncClock(dc.castClock, { round: dc.round, free: !!dc.freeRound });
}

/** The round clock now: { full, left }. A gauge started mid-round scales its fill by it (gauge.js startGauge). */
export function roundClockNow(dc) {
  if (!dc) return null;
  const clock = clockOf(dc);
  return { full: clock.free ? POINTS_PER_FREE_ROUND : POINTS_PER_ROUND, left: num(clock.left) };
}

/** Turns this round still has, the current one included. */
export function turnsLeftThisRound(dc) {
  let n = 0;
  for (const c of dc?.combatants ?? []) {
    if (c.isDefeatedLive?.()) continue;
    n += Math.max(0, Math.floor(num(c.turnsRemaining)));
  }
  return n;
}

function turnsPerRound(dc) {
  let n = 0;
  for (const c of dc?.combatants ?? []) if (!c.isDefeatedLive?.()) n += Math.max(0, Math.floor(num(c.turnsPerRound)));
  return Math.max(1, n);
}

/** "About N turns left" for one caster. */
function estimateFor(dc, actor, x, points) {
  const clock = clockOf(dc);
  const turnsLeft = Math.max(0, turnsLeftThisRound(dc) - (clock.open ? 1 : 0));
  return turnsLeftEstimate({ points, x, left: clock.left, turnsLeft, turnsPerRound: turnsPerRound(dc), speedPct: castSpeedOf(actor) });
}

/** TURN_END: the next TURN_START pays again. */
export function closeCastTurn(dc) {
  if (dc?.castClock) dc.castClock.open = false;
}

// ── Declaring ───────────────────────────────────────────────────────────────

/** Why this actor may not start this skill as a Cast, or null. */
export function cannotStartCast(actor, skill) {
  if (!castTimeOf(skill?.system?.props)) return null;
  return castOf(actor) ? "Already casting" : null;
}

/**
 * RESOLVE of a declared Cast: pay, put the Cast on the caster, announce it.
 * `ar` is the "CastStart" action result built in TARGET.
 */
export async function resolveCastStart(director, ar, { debitCost, playSpend } = {}) {
  const tokenDoc = ar.attacker?.tokenUuid ? await fromUuid(ar.attacker.tokenUuid).catch(() => null) : null;
  const actor = tokenDoc?.actor ?? await fromUuid(ar.attackerActorRef).catch(() => null);
  const spec = ar.castStart;
  if (!actor || !spec) { warn("cast-x: CastStart without a caster"); return false; }
  if (castOf(actor)) { warn(`cast-x: ${actor.name} is already casting; nothing started`); return false; }

  let paid = {};
  if (!spec.freeOfCost) {
    const costMap = new Map(Object.entries(spec.costSerialized ?? {}));
    if (costMap.size) {
      const r = await debitCost(actor, costMap);
      if (!r?.ok) { warn("cast-x: cost debit failed; nothing started"); return false; }
      paid = r.debited ?? {};
      for (const [resource, amount] of Object.entries(paid)) {
        if (num(amount) > 0) playSpend?.({ tokenUuid: ar.attacker?.tokenUuid, resource, amount: num(amount) });
      }
      if (spec.command === "Spell" && num(paid.mp) > 0) director.dCombat?.addSpellMpSpent?.(actor.id, num(paid.mp));
    }
  }

  let src = null;
  try {
    const item = game.items?.get?.(CAST_AE_SOURCE.item);
    src = item?.effects?.get?.(CAST_AE_SOURCE.effect)?.toObject?.() ?? null;
  } catch { /* the library entry is optional */ }

  const points = 0;
  const cast = {
    x: spec.x, points,
    command: spec.command, skillUuid: spec.skillUuid, sourceItemUuid: spec.sourceItemUuid ?? null,
    skillName: ar.skillName ?? "Cast", skillImg: ar.skillImg ?? null, skillType: ar.skillType ?? "",
    element: spec.element ?? "", targetUuids: [...(spec.targetUuids ?? [])],
    namedPicks: spec.namedPicks ?? null,
    costSerialized: spec.costSerialized ?? {}, paid, freeOfCost: !!spec.freeOfCost,
    vismagusHpPaid: !!spec.vismagusHpPaid,
    tokenUuid: ar.attacker?.tokenUuid ?? null,
    turnsLeft: estimateFor(director.dCombat, actor, spec.x, points),
  };
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: CAST_AE_NAME,
    img: src?.img ?? FALLBACK_IMG,
    description: src?.description ?? "",
    statuses: src?.statuses ?? [],
    // Not tagged buff or debuff: a cleanse or dispel must not end a Cast.
    system: { tags: [] },
    changes: [], disabled: false, transfer: false, duration: {},
    flags: { [FLAG_NS]: { cast } },
  }]);
  log(`cast-x: ${actor.name} starts casting ${cast.skillName} (Cast ${cast.x})`);

  // creature_starts_casting: an onlooker may answer (LEDGER_FAMILY, instance-settle.js).
  if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
  const skill = await fromUuid(cast.skillUuid).catch(() => null);
  director.ctx._postResolveTriggers.push({
    casterActor: actor,
    trigger: START_TRIGGER,
    payload: {
      sourceActorUuid: actor.uuid, sourceTokenUuid: cast.tokenUuid,
      subjectActorUuid: actor.uuid, subjectTokenUuid: cast.tokenUuid,
      targets: cast.targetUuids, targetTokenUuids: cast.targetUuids,
      actionKind: "Skill", actionSkillType: String(cast.skillType).toLowerCase(),
      skillType: cast.skillType, skillUuid: cast.skillUuid,
      skillName: cast.skillName, actionName: cast.skillName, sourceSkillName: cast.skillName,
      skillTags: String(skill?.system?.props?.skill_tags ?? ""),
      castTime: cast.x,
    },
  });
  return true;
}

// ── Ticking ─────────────────────────────────────────────────────────────────

const onStack = (ctx, aeId) => (getStack(ctx) ?? []).some((f) => f?.extra?.request?.castRelease?.aeId === aeId);
const inQueue = (aeId) => freeActionQueue.snapshot().some((r) => r?.castRelease?.aeId === aeId);

function queueRelease(director, { c, actor, ae, cast }) {
  if (inQueue(ae.id) || onStack(director.ctx, ae.id)) return;
  const label = commandLabel(cast);
  freeActionQueue.enqueue({
    reactorActorId: actor.id,
    reactorActorUuid: c.actorUuid ?? actor.uuid,
    reactorTokenUuid: c.tokenUuid ?? cast.tokenUuid,
    enabledLabels: [label],
    checkBonus: 0, damageBonus: 0, maxMpCost: null, lockedTargetTokenUuid: null,
    freeOfCost: !!cast.freeOfCost,
    sourceLabel: cast.skillName,
    sourceItemUuid: cast.skillUuid,
    preset: {
      command: label, skillUuid: cast.skillUuid, sourceItemUuid: cast.sourceItemUuid ?? null,
      targetUuids: [...(cast.targetUuids ?? [])], skipTargetConfirm: true,
    },
    castRelease: {
      aeId: ae.id, actorUuid: actor.uuid, paid: cast.paid ?? {}, costSerialized: cast.costSerialized ?? {}, namedPicks: cast.namedPicks ?? null,
      vismagusHpPaid: !!cast.vismagusHpPaid,
    },
  });
  log(`cast-x: ${actor.name}'s ${cast.skillName} is full; it goes off`);
}

async function advance(director, entry, share, flat = 0) {
  const { actor, ae, cast } = entry;
  const reason = castBlockReason(actor, cast);
  if (reason) { await breakCast(actor, { reason }); return; }
  if (!isFull(cast.points, cast.x)) {
    const points = addPoints(cast.points, share, castSpeedOf(actor), flat);
    if (points !== cast.points) {
      _movedAt.set(ae.id, performance.now());
      await ae.update({
        [`flags.${FLAG_NS}.cast.points`]: points,
        [`flags.${FLAG_NS}.cast.turnsLeft`]: estimateFor(director.dCombat, actor, cast.x, points),
        [`flags.${FLAG_NS}.cast.boost`]: flat > 0 ? num(cast.boost) + 1 : num(cast.boost),
      });
    }
  }
  const now = castOf(actor);
  if (now && isFull(now.points, now.x)) queueRelease(director, { ...entry, cast: now });
}

/**
 * TURN_START, before the turn_start window. Pays this turn's share to every
 * caster; the acting creature also gets the +5. Returns true when the turn is
 * spent on the Cast (the caller routes past DECLARE).
 */
export async function tickCastsAtTurnStart(director) {
  const dc = director?.dCombat;
  if (!dc || dc.ended) return false;
  const clock = clockOf(dc);
  const fresh = !clock.open;
  const share = takeTurn(clock, turnsLeftThisRound(dc));
  const acting = dc.current ?? null;
  let spent = false;
  for (const entry of [...casters(director)]) {
    const own = !!acting && entry.c === acting;
    try {
      // F5 on a turn that was already paid: spend it the same way, pay nothing twice.
      if (fresh) await advance(director, entry, share, own ? ACCELERATE_POINTS : 0);
      else if (isFull(entry.cast.points, entry.cast.x)) queueRelease(director, entry);
    } catch (e) { warn(`cast-x: tick threw for ${entry.actor?.name}`, e); }
    if (own) spent = true;
  }
  // Gauges (gauge.js) ride the same clock; they never spend the turn.
  if (fresh) {
    try { await tickGaugesAtTurnStart(director, share, acting); }
    catch (e) { warn("cast-x: gauge tick threw", e); }
  }
  if (spent) dc.currentTurnResolved = true;   // a reload must not hand the turn back
  return spent;
}

/** ROUND_END: what the round still owes (turns lost to KO, an early cut). */
export async function payCastsAtRoundEnd(director) {
  const dc = director?.dCombat;
  if (!dc || dc.ended) return;
  const rest = takeRest(clockOf(dc));
  for (const entry of [...casters(director)]) {
    try { await advance(director, entry, rest); }
    catch (e) { warn(`cast-x: round-end tick threw for ${entry.actor?.name}`, e); }
  }
  try { await payGaugesAtRoundEnd(director, rest); }
  catch (e) { warn("cast-x: gauge round-end payout threw", e); }
}

// ── Ending a Cast ───────────────────────────────────────────────────────────

/** Delete the Cast. `how` reaches every client in the delete options (cast-bar.js plays it). */
async function removeCast(actor, how, extra = {}) {
  const ae = castEffectOf(actor);
  if (!ae) return false;
  try { await actor.deleteEmbeddedDocuments("ActiveEffect", [ae.id], { fuCast: how, ...extra }); }
  catch (e) { warn(`cast-x: removing ${actor?.name}'s Cast threw`, e); return false; }
  return true;
}

export async function breakCast(actor, { reason = "" } = {}) {
  const cast = castOf(actor);
  if (!cast) return false;
  log(`cast-x: ${actor.name}'s ${cast.skillName} breaks (${reason || "damage"})`);
  return removeCast(actor, "broken", { fuCastReason: reason });
}

/** ANIMATION of the released action: the bar bursts as the action starts, not after it (cast-bar.js). */
export async function castGoesOff(release) {
  const actor = release?.actorUuid ? await fromUuid(release.actorUuid).catch(() => null) : null;
  const ae = castEffectOf(actor);
  if (!ae || ae.id !== release.aeId) return;
  const slide = Math.max(0, SLIDE_MS + 80 - (performance.now() - (_movedAt.get(ae.id) ?? -1e9)));
  _movedAt.delete(ae.id);
  try { await ae.update({ [`flags.${FLAG_NS}.cast.firing`]: true }); }
  catch (e) { warn("cast-x: going-off mark threw", e); return; }
  // Let the bar fill and flare on every screen before the action starts.
  if (!SimMode.stripsPresentation) await new Promise((r) => setTimeout(r, slide + FINISH_MS * FINISH_LEAD));
}

/** RESOLVE of the released action: the Cast is over, its effects follow. */
export async function castFired(release) {
  const actor = release?.actorUuid ? await fromUuid(release.actorUuid).catch(() => null) : null;
  if (actor && castEffectOf(actor)?.id === release.aeId) await removeCast(actor, "fired");
}

/** The release frame closed without resolving (no legal target): it fizzles. */
export async function castFizzled(release) {
  const actor = release?.actorUuid ? await fromUuid(release.actorUuid).catch(() => null) : null;
  if (!actor || castEffectOf(actor)?.id !== release.aeId) return;
  const name = castOf(actor)?.skillName;
  ui.notifications?.info?.(`${actor.name}: ${name} fizzles.`);
  await removeCast(actor, "fizzled");
}

/** FREE_ACTION_WINDOW, before it starts: may this release still go off? */
export async function releaseAllowed(release) {
  const actor = release?.actorUuid ? await fromUuid(release.actorUuid).catch(() => null) : null;
  if (!actor || castEffectOf(actor)?.id !== release.aeId) return false;
  const reason = castBlockReason(actor);
  if (reason) { await breakCast(actor, { reason }); return false; }
  return true;
}

/** Battle over, or a new conflict on the same field: end every Cast and give the cost back. */
export async function endAllCasts(director, { settleCostDelta } = {}) {
  try { await endAllGauges(director); }
  catch (e) { warn("cast-x: ending gauges threw", e); }
  for (const { actor, cast } of [...casters(director)]) {
    const back = {};
    for (const [res, amt] of Object.entries(cast.paid ?? {})) if (num(amt) > 0) back[res] = -num(amt);
    try {
      if (Object.keys(back).length && settleCostDelta) await settleCostDelta(actor, back);
      await removeCast(actor, "ended");
      log(`cast-x: ${actor.name}'s ${cast.skillName} ends with the battle (${JSON.stringify(back)})`);
    } catch (e) { warn(`cast-x: ending ${actor?.name}'s Cast threw`, e); }
  }
}

// ── Breaking: the built-in settle reactor ───────────────────────────────────

/**
 * Registered with the other built-in reactors. Runs for every ledger event:
 * a blocking status or KO ends the subject's Cast; damage rolls the check once
 * per damage instance, on that instance's total.
 */
export async function castReactor(director, cfg, extra) {
  if (!game.user?.isGM || !director?.dCombat?.started || director.dCombat.ended) return;
  const actor = cfg?.casterActor;
  try { await gaugeReactor(director, cfg, extra); }
  catch (e) { warn("cast-x: gauge reactor threw", e); }
  const ae = castEffectOf(actor);
  if (!ae) return;
  const p = cfg.payload ?? {};
  if (p.subjectActorUuid && p.subjectActorUuid !== actor.uuid) return;

  const cast = ae.flags[FLAG_NS].cast;
  const reason = castBlockReason(actor, cast);
  if (reason) { await breakCast(actor, { reason }); return; }

  if (cfg.trigger !== "creature_lose_resource" || !p.isDamage || p.resource !== "hp") return;
  if (isFull(cast.points, cast.x)) return;   // it is already going off
  const key = `castcheck:${actor.uuid}:${p.damageInstance}`;
  if (extra?.firedKeys?.has?.(key)) return;
  extra?.firedKeys?.add?.(key);

  const damage = damageOfInstance(extra?.batch ?? [cfg], actor.uuid, p.damageInstance);
  if (!(damage > 0)) return;
  const props = propsOf(actor);
  const dl = castCheckDL(damage, props.level);
  const r = castCheck({
    a: rollDie(props.mig_current ?? props.mig_base), b: rollDie(props.wlp_current ?? props.wlp_base),
    focus: castFocusOf(actor), dl,
  });
  log(`cast-x: ${actor.name} took ${damage} while casting ${cast.skillName}: ${r.total} vs DL ${dl}${r.crit ? " (critical)" : r.fumble ? " (fumble)" : ""}, ${r.endured ? "endures" : "breaks"}`);
  if (!r.endured) { await breakCast(actor, { reason: "damage" }); return; }
  try { await ae.update({ [`flags.${FLAG_NS}.cast.endured`]: num(cast.endured) + 1 }); }
  catch (e) { warn("cast-x: endure mark threw", e); }
}

export { POINTS_PER_FREE_ROUND, POINTS_PER_ROUND, ACCELERATE_POINTS };
