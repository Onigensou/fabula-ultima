// ============================================================================
// Boss rules — a boss's own fight rules, pinned to the boss, read by the engine
// at a few fixed seams. Generic: nothing here names a boss (like undying.js).
// First user: the Boss Cycle (boss-cycle.js — a boss with a core; Nidhogg's crystal).
//
// Why not a conflict event: the conflict-event slot is the scene's, and events
// do not stack (Nidhogg's arena already runs Soul Tithe). A boss rule rides on
// top of whatever event the scene runs.
//
// A rule: {
//   id,
//   claims(director)               -> true when this battle is this rule's
//   ownsFall?(actor, director)     -> true: the rule plays this actor's fall itself
//                                     (defeat-reactor skips the Champion fall + KO
//                                     status; on-defeat reactions still fire)
//   onConflictStart?(director)     -> awaited once, at conflict start (GM)
//   pendingBeat?(director, where)  -> awaited at a state boundary: where =
//                                     "turn_end" (before nextTurn) | "turn_start" |
//                                     "round_start"; returns { cut: true } when it
//                                     ended the round early (every turn spent), or null
//   roundEndTrigger?(director)     -> "none" to fire no round_end reactions this time
//   skipsRoundEndSweep?(director)  -> true: "until end of round" effects carry over
//   holdsConflictEvent?(director)  -> true: the conflict event's round-end beat is
//                                     skipped at this boundary
//   holdsSideWipe?(director, side) -> true: this side's wipe is held (it is NOT over yet;
//                                     sync). Called from sideIsWiped and nextTurn's
//                                     "nobody has a turn" end with a { dCombat } view
//                                     (no ctx). Must never hold forever.
//   roundBoundary?(director)       -> awaited at ROUND_START before the new round's
//                                     turns are dealt; may return { label } for the
//                                     round banner
//   onActorUpdate?(director, actor, change) -> awaited from a GM updateActor hook (boss-cycle.js initBossCycle)
//   stage?(director)               -> the fight's stage as a number (sync), read by
//                                     the BOSS_STAGE formula identifier — a boss kit
//                                     escalates on it (Nidhogg: his crystal's cracks)
//   phaseTag?(director, tag)       -> { c, cycle, phaseRound, showItem } while the named phase tag is on
//                                     (a dragon phase in the tag's cycle range), else null (sync)
//   cycle?(director)               -> completed cycles so far (dragon phase N reads N-1; sync), read by
//                                     the BOSS_CYCLE formula identifier
//   closesExtraActivations?(director) -> true while the round takes NO new activation outside the
//                                     turn order (free actions, take_turn_next, positive modify_turns,
//                                     queued releases). Sync, GM. Nidhogg: his dragon at 0 HP, through
//                                     the fall, until the next round starts (pending-activations.js)
// }
// Every seam is `rule?.x(...) ?? <the old value>`: with no rule claiming the
// battle, nothing changes. A rule that throws is logged and ignored.
// ============================================================================

import { warn } from "../logger.js";

const RULES = new Map();

export function registerBossRule(rule) {
  if (!rule?.id || typeof rule.claims !== "function") { warn("boss-rules: a rule needs an id and claims()"); return; }
  RULES.set(rule.id, rule);
}
export const bossRuleIds = () => [...RULES.keys()];

/** The rules claiming this battle. */
export function activeBossRules(director) {
  const out = [];
  for (const r of RULES.values()) {
    try { if (r.claims(director)) out.push(r); } catch (e) { warn(`boss-rules: ${r.id}.claims threw`, e); }
  }
  return out;
}

const some = (director, fn, name) => {
  for (const r of activeBossRules(director)) {
    if (typeof r[name] !== "function") continue;
    try { if (fn(r)) return true; } catch (e) { warn(`boss-rules: ${r.id}.${name} threw`, e); }
  }
  return false;
};

/** Does a boss rule play this actor's fall itself? */
export function bossRuleOwnsFall(actor, director) {
  if (!actor || !director) return false;
  for (const r of activeBossRules(director)) {
    if (typeof r.ownsFall !== "function") continue;
    try { if (r.ownsFall(actor, director)) return true; } catch (e) { warn(`boss-rules: ${r.id}.ownsFall threw`, e); }
  }
  return false;
}

export async function runBossConflictStart(director) {
  for (const r of activeBossRules(director)) {
    if (typeof r.onConflictStart !== "function") continue;
    try { await r.onConflictStart(director); } catch (e) { warn(`boss-rules: ${r.id}.onConflictStart threw — the battle goes on without it`, e); }
  }
}

/** Run every claiming rule's pending beat at this boundary. -> { cut } */
export async function runBossPendingBeat(director, where) {
  let cut = false;
  for (const r of activeBossRules(director)) {
    if (typeof r.pendingBeat !== "function") continue;
    try { const res = await r.pendingBeat(director, where); if (res?.cut) cut = true; }
    catch (e) { warn(`boss-rules: ${r.id}.pendingBeat (${where}) threw — the battle goes on`, e); }
  }
  return { cut };
}

/** The round_end trigger a rule wants this time, or null (the engine's own). */
export function bossRoundEndTrigger(director) {
  for (const r of activeBossRules(director)) {
    if (typeof r.roundEndTrigger !== "function") continue;
    try { const t = r.roundEndTrigger(director); if (t) return t; } catch (e) { warn(`boss-rules: ${r.id}.roundEndTrigger threw`, e); }
  }
  return null;
}
export const bossSkipsRoundEndSweep = (director) => some(director, (r) => r.skipsRoundEndSweep(director), "skipsRoundEndSweep");
export const bossHoldsConflictEvent = (director) => some(director, (r) => r.holdsConflictEvent(director), "holdsConflictEvent");
/** Does a boss rule hold this side's wipe? (sync; director may be a { dCombat } view) */
export const bossHoldsSideWipe = (director, side) => some(director, (r) => r.holdsSideWipe(director, side), "holdsSideWipe");
/**
 * Has a boss rule closed this round's extra activations? (sync, never throws; null director = false)
 * User rule 2026-12-13: when a cutRound boss's form reaches 0 HP, whatever is still pending in that
 * round is cancelled and the next round starts fresh. Read by every gate that would grant an action
 * outside the turn order (skill-effects.js findPassiveCandidates / firePreAcceptedCandidate /
 * take_turn_next / modify_turns, state-handlers.js FREE_ACTION_WINDOW and TURN_START).
 */
export const extraActivationsClosed = (director) =>
  !!director && some(director, (r) => r.closesExtraActivations(director), "closesExtraActivations");

/** The fight's stage (BOSS_STAGE): the highest any claiming rule reports, 0 with none. Sync, never throws. */
export function bossStage(director) {
  if (!director) return 0;
  let best = 0;
  for (const r of activeBossRules(director)) {
    if (typeof r.stage !== "function") continue;
    try { const n = Number(r.stage(director)); if (Number.isFinite(n) && n > best) best = n; }
    catch (e) { warn(`boss-rules: ${r.id}.stage threw`, e); }
  }
  return best;
}

/** A named phase tag (rule `phaseTag`): the first claiming rule's non-null answer, else null. Sync, never throws. */
export function bossPhaseTag(director, tag) {
  if (!director) return null;
  for (const r of activeBossRules(director)) {
    if (typeof r.phaseTag !== "function") continue;
    try { const t = r.phaseTag(director, tag); if (t) return t; }
    catch (e) { warn(`boss-rules: ${r.id}.phaseTag threw`, e); }
  }
  return null;
}

/** The cycle count (BOSS_CYCLE): the highest any claiming rule reports, 0 with none. Sync, never throws. */
export function bossCycle(director) {
  if (!director) return 0;
  let best = 0;
  for (const r of activeBossRules(director)) {
    if (typeof r.cycle !== "function") continue;
    try { const n = Number(r.cycle(director)); if (Number.isFinite(n) && n > best) best = n; }
    catch (e) { warn(`boss-rules: ${r.id}.cycle threw`, e); }
  }
  return best;
}

/** At ROUND_START, before the turns are dealt. -> { label } | null */
export async function runBossRoundBoundary(director) {
  let label = null, numeral = null;
  for (const r of activeBossRules(director)) {
    if (typeof r.roundBoundary !== "function") continue;
    try { const res = await r.roundBoundary(director); if (res?.label) { label = res.label; numeral = res.numeral ?? null; } }
    catch (e) { warn(`boss-rules: ${r.id}.roundBoundary threw`, e); }
  }
  return label ? { label, ...(numeral ? { numeral } : {}) } : null;
}

/** Banner preset ids the active boss rules can show (for the every-client warm-up at conflict start). */
export function bossBannerWarm(director) {
  const ids = new Set();
  for (const r of activeBossRules(director)) {
    try { for (const id of r.bannerWarm?.(director) ?? []) ids.add(id); }
    catch (e) { warn(`boss-rules: ${r.id}.bannerWarm threw`, e); }
  }
  return [...ids];
}

/** An actor update seen by the GM while a battle runs (a watcher: a boss rule reacts to an outside write). */
export async function runBossActorUpdate(director, actor, change) {
  for (const r of activeBossRules(director)) {
    if (typeof r.onActorUpdate !== "function") continue;
    try { await r.onActorUpdate(director, actor, change); } catch (e) { warn(`boss-rules: ${r.id}.onActorUpdate threw`, e); }
  }
}
