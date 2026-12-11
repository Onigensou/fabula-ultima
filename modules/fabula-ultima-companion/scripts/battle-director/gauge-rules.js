// Gauges: the pure rules. No Foundry globals, so node can test it (gauge-rules.test.mjs).
// The engine is gauge.js; the bar is cast-bar.js (kind "gauge").
//
// A gauge is a bar a creature fills without spending turns, that sets off one
// named action when it is ready: a boss's Overdrive, a limit break, a charge-up.
// It is the modular sibling of Cast X (cast-x-rules.js) and shares its round
// clock: a round is worth 10 points, paid turn by turn, the rest at round end.
//
//   fill     time    points from the round clock (x speed, 1 = 10 a round)
//            turn    flat points when the bearer itself takes a turn
//            hit     flat points each time the bearer takes damage (per instance)
//            damage  points per point of HP lost (e.g. 0.1 = 1 point per 10 HP)
//            Any mix: "time" only, "hits" only, "time + hits", ...
//   release  on_full    goes off as soon as it is full
//            round_end  goes off at the end of the round it is full in
//   at_round_end  "full" (only a full gauge goes off) | "always" (goes off at round
//            end however far it got: a timed finisher)
//   lock     unbreakable: no damage check, no status stops it, only KO / battle end
//   repeat   after going off: false = the gauge is gone, true = it starts again at 0

export const GAUGE_KEY = "gauge";          // flags.fabula-ultima-companion.gauge
export const GAUGE_AE_NAME = "Overdrive";  // default effect / bar name
export const DEFAULT_X = 10;
export const GAUGE_MAX = 100;

const EPS = 1e-3;
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const round4 = (n) => Math.round(n * 1e4) / 1e4;
const bool = (v) => v === true || ["true", "1", "yes", "on"].includes(String(v ?? "").trim().toLowerCase());

export const RELEASES = ["on_full", "round_end"];
export const AT_ROUND_END = ["full", "always"];

/** A whole size from lo..hi (both included). `rand` = () => [0, 1), for tests; Math.random by default. */
export function rollX(lo, hi, rand) {
  const r = typeof rand === "function" ? rand() : Math.random();
  return Math.min(hi, lo + Math.floor(Math.max(0, Math.min(0.999999, r)) * (hi - lo + 1)));
}

/**
 * Normalise a gauge spec (from an effect row or a script). Unknown keys are kept
 * out; every number is clamped. `fill` may be given as an object or as the row's
 * flat fields (gauge_fill_time, gauge_fill_turn, gauge_fill_hit, gauge_fill_damage).
 */
export function normalizeSpec(raw = {}) {
  const f = raw.fill ?? {};
  const fill = {
    time: Math.max(0, num(f.time ?? raw.gauge_fill_time, 1)),
    turn: Math.max(0, num(f.turn ?? raw.gauge_fill_turn, 0)),
    hit: Math.max(0, num(f.hit ?? raw.gauge_fill_hit, 0)),
    damage: Math.max(0, num(f.damage ?? raw.gauge_fill_damage, 0)),
  };
  const release = RELEASES.includes(String(raw.release ?? raw.gauge_release ?? "").trim())
    ? String(raw.release ?? raw.gauge_release).trim() : "round_end";
  const atEnd = AT_ROUND_END.includes(String(raw.atRoundEnd ?? raw.gauge_at_round_end ?? "").trim())
    ? String(raw.atRoundEnd ?? raw.gauge_at_round_end).trim() : "full";
  const clampX = (v) => Math.min(GAUGE_MAX, Math.max(1, Math.floor(v)));
  // A random size (Dragon's Gate, user 2026-12-11: Gate Crash comes 1.5 to 2 rounds after each reset): xMin..xMax,
  // rolled every time the gauge starts, so a repeating gauge rolls again on each restart. Kept on the spec for that.
  const xMin = num(raw.xMin ?? raw.gauge_x_min, NaN), xMax = num(raw.xMax ?? raw.gauge_x_max, NaN);
  const ranged = Number.isFinite(xMin) && Number.isFinite(xMax) && xMax > xMin;
  const x = ranged ? rollX(clampX(xMin), clampX(xMax), raw.rand) : clampX(num(raw.x ?? raw.gauge_x, DEFAULT_X));
  // A different size after it has gone off once (Dragon's Gate, user 12-11: first Gate Crash 2.5-3 rounds, then
  // 1.5-2): repeatXMin..repeatXMax, rolled on every restart (gauge.js startGauge, fires > 0).
  const rMin = num(raw.repeatXMin ?? raw.gauge_repeat_x_min, NaN), rMax = num(raw.repeatXMax ?? raw.gauge_repeat_x_max, NaN);
  const rRanged = Number.isFinite(rMin) && Number.isFinite(rMax) && rMax >= rMin;
  return {
    id: String(raw.id ?? raw.gauge_id ?? "").trim() || "overdrive",
    name: String(raw.name ?? raw.gauge_name ?? "").trim() || GAUGE_AE_NAME,
    skill: String(raw.skill ?? raw.action_ref ?? "").trim(),
    x, ...(ranged ? { xMin: clampX(xMin), xMax: clampX(xMax) } : {}),
    ...(rRanged ? { repeatXMin: clampX(rMin), repeatXMax: clampX(rMax) } : {}), fill, release, atRoundEnd: atEnd,
    lock: raw.lock === undefined && raw.gauge_lock === undefined ? true : bool(raw.lock ?? raw.gauge_lock),
    repeat: bool(raw.repeat ?? raw.gauge_repeat),
    targetFocus: String(raw.targetFocus ?? raw.gauge_target_focus ?? "").trim(),
    // Goes off even with no legal target (Dragon's Gate, user 12-11: Gate Crash on an empty bridge): the move's
    // animation plays with no targets, nobody is hit, and it counts as fired (resets / repeats).
    emptyFire: bool(raw.emptyFire ?? raw.gauge_empty_fire),
    // Heals as it fills (Iron Scrap Pile, user 2026-12-12): over the whole bar the bearer recovers this % of its
    // max HP, a slice on every fill step, so an untouched bearer that started at (100 - regenPct)% is exactly full
    // the moment the bar is. 0 = no heal.
    regenPct: Math.max(0, num(raw.regenPct ?? raw.gauge_regen_pct, 0)),
  };
}

/** The name on a gauge's bar and tooltip: the move it sets off (user 2026-12-05), else its own name. */
export function barLabel(g) {
  return String(g?.skillName ?? "").trim() || String(g?.name ?? "").trim() || GAUGE_AE_NAME;
}

/**
 * The fill a restarted gauge keeps (user 2026-12-05, Deva's Enlightenment swaps her finisher mid-round): a gauge
 * replacing one with the same id in the same round keeps its points, capped at the new x; anything else starts at 0.
 */
export function carriedPoints(old, x, round) {
  if (!old || old.firing || round === null || round === undefined || old.round !== round) return 0;
  return Math.min(Math.max(0, num(old.points)), Math.max(1, num(x, DEFAULT_X)));
}

/** Which fill sources are on: "time", "time + hits", ... (for the tooltip and logs). */
export function fillLabel(fill = {}) {
  const parts = [];
  if (num(fill.time) > 0) parts.push("time");
  if (num(fill.turn) > 0) parts.push("turns");
  if (num(fill.hit) > 0 || num(fill.damage) > 0) parts.push("hits");
  return parts.join(" + ") || "none";
}

/** Points a round-clock share is worth to this gauge (+ its own-turn bonus). `scale` = the gauge's late-start fill scale. */
export function timePoints(fill, share, own = false, scale = 1) {
  return num(share) * num(fill?.time, 0) * Math.max(1, num(scale, 1)) + (own ? num(fill?.turn, 0) : 0);
}

/**
 * A gauge started mid-round still fills by round end (user 2026-12-05, Deva's Overdrive now starts on her first action
 * of an Offense round, not at round start): its time fill is scaled by the round clock's full size over what is left of
 * it. Started at round start the scale is 1. Returns null when nothing is left of the round (started at round end): the
 * caller starts that gauge full.
 */
export function lateStartScale(full, left) {
  if (!(num(left) > EPS)) return null;
  return Math.max(1, num(full) / num(left));
}

/** Points one damage instance is worth (hit + per-HP). */
export function hitPoints(fill, damage) {
  if (!(num(damage) > 0)) return 0;
  return num(fill?.hit, 0) + num(damage) * num(fill?.damage, 0);
}

export function addTo(points, x, add) {
  return round4(Math.min(num(x), num(points) + num(add)));
}

export const isFull = (points, x) => num(points) >= num(x) - EPS;

/** Should the gauge go off now? `phase` = "tick" (mid-round) | "round_end". */
export function shouldRelease(g, phase) {
  if (!g || g.firing) return false;
  const full = isFull(g.points, g.x);
  if (phase === "round_end") return full || g.atRoundEnd === "always";
  return full && g.release === "on_full";
}

/** What can end a gauge before it goes off. A locked gauge only ends on KO. */
export function breaksOn(g, { ko = false, blockedBy = null } = {}) {
  if (ko) return "KO";
  if (g?.lock) return null;
  return blockedBy || null;
}
