// Cast X: the pure rules. No Foundry globals, so node can test it
// (cast-x-rules.test.mjs). The engine is cast-x.js; the bar is cast-bar.js.
//
// A round is always worth 10 cast points, split evenly over the turns it still
// has. Cast X goes off at X points. Rules locked 2026-12-01.

export const FLAG_NS = "fabula-ultima-companion";

export const POINTS_PER_ROUND = 10;
export const POINTS_PER_FREE_ROUND = 5;
/** Added when the caster activates with a bar up. Not scaled by Cast Speed. */
export const ACCELERATE_POINTS = 5;
export const CAST_MAX = 30;
export const SPEED_MIN = 50;
export const SPEED_MAX = 200;
export const SPEED_DICE_STANDARD = 16;   // d6 + d10
export const SPEED_PER_DIE_POINT = 5;    // % per point of die size

/** Active Effect change keys the engine reads (numbers; they add up). */
export const SPEED_KEY = "cast_speed";   // percent points
export const FOCUS_KEY = "cast_focus";   // flat bonus to the check

const EPS = 1e-3;
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
/** A die field may hold 8, "8" or "d8". */
export const die = (v, d = 8) => {
  const n = parseInt(String(v ?? "").replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : d;
};
const round4 = (n) => Math.round(n * 1e4) / 1e4;

/** X of a skill's props, 0 when it is not a Cast move. */
export function castTimeOf(props) {
  const n = Math.floor(num(props?.cast_time, 0));
  return n > 0 ? Math.min(CAST_MAX, n) : 0;
}

export function castSpeed({ dex, ins, bonus = 0 } = {}) {
  const pct = 100 + SPEED_PER_DIE_POINT * (die(dex) + die(ins) - SPEED_DICE_STANDARD) + num(bonus);
  return Math.max(SPEED_MIN, Math.min(SPEED_MAX, pct));
}

export function sumChanges(effects, key) {
  let total = 0;
  for (const ae of effects ?? []) {
    if (ae?.disabled) continue;
    for (const ch of ae?.changes ?? []) if (ch?.key === key) total += num(ch.value);
  }
  return total;
}

// ── The round clock ─────────────────────────────────────────────────────────

export const newClock = () => ({ round: null, free: false, left: 0, open: false });

/** Reset the clock when the round (or Free Round) is a new one. Mutates. */
export function syncClock(clock, { round, free = false }) {
  if (clock.round !== round || !!clock.free !== !!free) {
    clock.round = round;
    clock.free = !!free;
    clock.left = free ? POINTS_PER_FREE_ROUND : POINTS_PER_ROUND;
    clock.open = false;
  }
  return clock;
}

/** What this turn pays, taken out of the clock. `turnsLeft` counts this turn. */
export function takeTurn(clock, turnsLeft) {
  if (clock.open) return 0;
  const share = clock.left / Math.max(1, Math.floor(num(turnsLeft, 1)));
  clock.left = round4(Math.max(0, clock.left - share));
  clock.open = true;
  return share;
}

/** What the end of the round still owes. */
export function takeRest(clock) {
  const rest = clock.left;
  clock.left = 0;
  return rest;
}

export function addPoints(points, share, speedPct, flat = 0) {
  return round4(num(points) + num(share) * num(speedPct, 100) / 100 + num(flat));
}

export const isFull = (points, x) => num(points) >= num(x) - EPS;

/** Would activating now fire it? (the turn's own share, then the +5) */
export function wouldDetonate({ points, x, share, speedPct }) {
  return isFull(addPoints(points, share, speedPct, ACCELERATE_POINTS), x);
}

/** "About N turns left" on the bar. `turnsLeft` = turns still to START this round. */
export function turnsLeftEstimate({ points, x, left, turnsLeft, turnsPerRound, speedPct = 100 }) {
  let need = num(x) - num(points), n = 0;
  if (need <= EPS) return 0;
  const speed = num(speedPct, 100) / 100;
  const per = Math.max(1, Math.floor(num(turnsPerRound, 1)));
  if (turnsLeft > 0 && left > 0) {
    const share = left / turnsLeft * speed;
    const here = Math.min(turnsLeft, Math.ceil(need / share - EPS));
    n += here;
    need -= here * share;
  }
  if (need > EPS) n += Math.ceil(need / (POINTS_PER_ROUND / per * speed) - EPS);
  return n;
}

// ── The break check ─────────────────────────────────────────────────────────

export function castCheckDL(damage, level) {
  return 5 + Math.ceil(num(damage) * 4 / Math.max(1, num(level, 1)));
}

/** MIG + WLP. A fumble always breaks, a critical always holds. */
export function castCheck({ a, b, focus = 0, dl }) {
  if (a === 1 && b === 1) return { endured: false, fumble: true, crit: false, total: 2 + num(focus) };
  const crit = a === b && a >= 6;
  const total = a + b + num(focus);
  return { endured: crit || total >= dl, fumble: false, crit, total };
}

export function rollDie(size, rng = Math.random) { return 1 + Math.floor(rng() * die(size)); }

/** HP one damage instance cost `subject`, over every event of the batch. */
export function damageOfInstance(batch, subjectUuid, instance) {
  let sum = 0;
  for (const ev of batch ?? []) {
    const p = ev?.payload;
    if (ev?.trigger !== "creature_lose_resource" || !p?.isDamage) continue;
    if (p.resource !== "hp" || p.subjectActorUuid !== subjectUuid || p.damageInstance !== instance) continue;
    sum += num(p.amount);
  }
  return sum;
}

// ── Targets at release ──────────────────────────────────────────────────────

/**
 * The declared targets that are still legal, each lost one replaced by the next
 * legal creature in list order. Never doubles a target, never adds slots.
 * `preferred` (Provoke / taunt pins) fill an empty slot first.
 */
export function retarget({ declared = [], eligible = [], preferred = [] } = {}) {
  const legal = new Set(eligible);
  const want = [...new Set(declared)];
  const out = want.filter((u) => legal.has(u));
  for (const u of [...preferred, ...eligible]) {
    if (out.length >= want.length) break;
    if (legal.has(u) && !out.includes(u)) out.push(u);
  }
  return out;
}
