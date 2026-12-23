// ============================================================================
// Field monsters — pure brain (no Foundry). Used by field-monsters.js on the
// primary GM, and by field-core.test.mjs.
//
// Units: positions in pixels, speeds in grid squares / second (× gridSize).
// States: idle → notice → chase → giveup → (return) idle
//                notice → flee (overlevel)            ; stunned after an escape
// Patterns (M2): stalker, charger, hopper, patroller. Spec: binder M2_SYSTEMS §2.
// ============================================================================

export const PATTERNS = Object.freeze(["stalker", "charger", "hopper", "patroller"]);

/** Tunables [TUNE]. Party walk 3 sq/s, run 4.8 sq/s (movementControl-cameraRuntime). */
export const TUNE = Object.freeze({
  wanderSpeed: 1.4,      // idle drift around home
  returnSpeed: 3.2,      // walking home after giving up
  noticeMs: 650,         // "!" telegraph before the chase
  giveUpNoSightMs: 1600, // line of sight broken this long → give up
  cooldownMs: 3000,      // after giving up, cannot notice again
  stunMs: 4000,          // after the party escapes a battle
  fleeMargin: 5,         // party avg level ≥ group level + margin → flee
  fleeSpeed: 4.0,        // slower than the party's run (4.8): can be caught
  stalker: { speed: 6.0 },
  charger: { walk: 3.0, windupMs: 700, dashSpeed: 11, dashMaxSq: 7, recoverMs: 900, triggerSq: 6 },
  hopper: { hopSq: 2.6, hopMs: 320, restMs: 520 },
  patroller: { walk: 2.0, chase: 5.6, coneDeg: 100 },
});

const len = (v) => Math.hypot(v.x, v.y);
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const norm = (v) => { const l = len(v) || 1; return { x: v.x / l, y: v.y / l }; };
const dot = (a, b) => a.x * b.x + a.y * b.y;

/** Overlevel QoL: the group runs from a much stronger party. */
export function shouldFlee(partyAvgLevel, groupLevel, margin = TUNE.fleeMargin) {
  if (!Number.isFinite(partyAvgLevel) || !Number.isFinite(groupLevel)) return false;
  return partyAvgLevel >= groupLevel + margin;
}

/** Can the monster see the party? (radius, optional cone, line of sight given) */
export function canSee({ mPos, facing, pPos, radiusPx, coneDeg = 0, los = true }) {
  const d = sub(pPos, mPos);
  if (len(d) > radiusPx || !los) return false;
  if (!coneDeg || coneDeg >= 360) return true;
  const ang = Math.acos(Math.max(-1, Math.min(1, dot(norm(d), norm(facing)))));
  return ang <= (coneDeg * Math.PI / 180) / 2;
}

/**
 * Battle start option from how the touch happened (M2_SYSTEMS §2.5, LOCKED):
 *   party hits an unaware / fleeing monster from behind → "preemptive" (party Free Round)
 *   a chasing monster catches the party from behind       → "ambush" (enemies' Free Round)
 *   otherwise                                              → "normal"
 * facing / partyMove are unit-ish vectors; mState is the monster's state.
 */
export function engagementFor({ mPos, mFacing, mState, pPos, partyMove }) {
  const toParty = norm(sub(pPos, mPos));
  const unaware = mState === "idle" || mState === "patrol" || mState === "giveup" || mState === "flee" || mState === "stunned";
  if (unaware && len(mFacing) > 0 && dot(norm(mFacing), toParty) < -0.25) return "preemptive";
  if (mState === "chase" || mState === "notice") {
    const pm = len(partyMove || { x: 0, y: 0 }) > 0.01 ? norm(partyMove) : null;
    if (pm && dot(pm, { x: -toParty.x, y: -toParty.y }) < -0.25) return "ambush"; // party moving away from it
  }
  return "normal";
}

/** Point on a closed route at distance `s` along it. route = [{x,y}...] */
export function routePoint(route, s) {
  if (!route?.length) return null;
  if (route.length === 1) return { ...route[0] };
  const segs = route.map((p, i) => [p, route[(i + 1) % route.length]]);
  const total = segs.reduce((t, [a, b]) => t + len(sub(b, a)), 0) || 1;
  let r = ((s % total) + total) % total;
  for (const [a, b] of segs) {
    const l = len(sub(b, a));
    if (r <= l) { const k = l ? r / l : 0; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dir: norm(sub(b, a)) }; }
    r -= l;
  }
  return { ...route[0] };
}

/**
 * One think step. Mutates `m` (state machine) and returns the movement wish:
 *   { goal: {x,y} | null, speedSq: number, emote?: "Exc"|"Sweat"|"Que", startBattle?: false }
 * sense = { now, pPos, see, partyInTerritory, flee, rng }
 * m = { pattern, state, home, pos, facing, t (state start ms), lastSeen, cooldownUntil, route, routeS, charge }
 */
export function think(m, sense, grid) {
  const { now, pPos } = sense;
  const T = TUNE;
  const at = (st) => { m.state = st; m.t = now; };
  const sq = (n) => n * grid;
  if (sense.see) m.lastSeen = now;

  switch (m.state) {
    case "stunned":
      if (now - m.t >= T.stunMs) at("giveup");
      return { goal: null, speedSq: 0 };

    case "idle":
    case "patrol": {
      if (now >= (m.cooldownUntil ?? 0) && sense.see && sense.partyInTerritory) {
        at("notice");
        m.fleeing = !!sense.flee;
        return { goal: null, speedSq: 0, emote: sense.flee ? "Sweat" : "Exc" };
      }
      if (m.pattern === "patroller" && m.route?.length > 1) {
        m.state = "patrol";
        m.routeS = (m.routeS ?? 0) + T.patroller.walk * grid * (sense.dt ?? 0.1);
        const p = routePoint(m.route, m.routeS);
        return { goal: p, speedSq: T.patroller.walk };
      }
      // idle drift around home
      if (!m.wander || now >= m.wander.until || len(sub(m.wander.goal, m.pos)) < grid * 0.2) {
        const rng = sense.rng ?? Math.random;
        const a = rng() * Math.PI * 2, r = sq(0.5 + rng() * 1.8);
        m.wander = { goal: { x: m.home.x + Math.cos(a) * r, y: m.home.y + Math.sin(a) * r }, until: now + 2500 + rng() * 2500 };
      }
      return { goal: m.wander.goal, speedSq: T.wanderSpeed };
    }

    case "notice":
      if (now - m.t < T.noticeMs) return { goal: null, speedSq: 0 };
      at(m.fleeing ? "flee" : "chase");
      m.charge = null;
      return { goal: null, speedSq: 0 };

    case "flee": {
      if (!sense.partyInTerritory || now - (m.lastSeen ?? 0) > T.giveUpNoSightMs * 1.5) { at("giveup"); m.cooldownUntil = now + T.cooldownMs; return { goal: m.home, speedSq: T.returnSpeed }; }
      const away = norm(sub(m.pos, pPos));
      return { goal: { x: m.pos.x + away.x * sq(2), y: m.pos.y + away.y * sq(2) }, speedSq: T.fleeSpeed };
    }

    case "chase": {
      const lost = now - (m.lastSeen ?? 0) > T.giveUpNoSightMs;
      if (!sense.partyInTerritory || lost) {
        at("giveup"); m.cooldownUntil = now + T.cooldownMs; m.charge = null;
        return { goal: m.home, speedSq: T.returnSpeed, emote: "Que" };
      }
      return chaseStep(m, sense, grid);
    }

    case "giveup":
    default: {
      if (len(sub(m.home, m.pos)) < grid * 0.3) { at(m.pattern === "patroller" ? "patrol" : "idle"); return { goal: null, speedSq: 0 }; }
      return { goal: m.home, speedSq: T.returnSpeed };
    }
  }
}

function chaseStep(m, sense, grid) {
  const { now, pPos } = sense;
  const T = TUNE;
  const dist = len(sub(pPos, m.pos));
  switch (m.pattern) {
    case "charger": {
      const C = T.charger;
      const c = m.charge;
      if (!c) {
        if (dist <= C.triggerSq * grid) { m.charge = { phase: "windup", t: now, aim: { ...pPos } }; return { goal: null, speedSq: 0, shake: true }; }
        return { goal: pPos, speedSq: C.walk };
      }
      if (c.phase === "windup") {
        if (now - c.t < C.windupMs) return { goal: null, speedSq: 0, shake: true };
        const dir = norm(sub(c.aim, m.pos)); // dash to where you WERE, and past it
        c.phase = "dash"; c.t = now; c.from = { ...m.pos };
        c.end = { x: m.pos.x + dir.x * C.dashMaxSq * grid, y: m.pos.y + dir.y * C.dashMaxSq * grid };
      }
      if (c.phase === "dash") {
        const done = len(sub(m.pos, c.from)) >= C.dashMaxSq * grid - 2 || m.blocked;
        if (!done) return { goal: c.end, speedSq: C.dashSpeed, dash: true };
        c.phase = "recover"; c.t = now;
      }
      if (c.phase === "recover") {
        if (now - c.t < C.recoverMs) return { goal: null, speedSq: 0 };
        m.charge = null;
      }
      return { goal: pPos, speedSq: C.walk };
    }
    case "hopper": {
      const H = T.hopper;
      const h = m.hop ?? (m.hop = { phase: "rest", t: now - H.restMs });
      if (h.phase === "rest") {
        if (now - h.t < H.restMs) return { goal: null, speedSq: 0 };
        const dir = norm(sub(pPos, m.pos));
        const n = Math.min(H.hopSq * grid, dist);
        h.phase = "hop"; h.t = now; h.goal = { x: m.pos.x + dir.x * n, y: m.pos.y + dir.y * n };
      }
      if (h.phase === "hop") {
        if (now - h.t >= H.hopMs || len(sub(h.goal, m.pos)) < 2 || m.blocked) { h.phase = "rest"; h.t = now; return { goal: null, speedSq: 0 }; }
        return { goal: h.goal, speedSq: (H.hopSq / (H.hopMs / 1000)), hop: true };
      }
      return { goal: null, speedSq: 0 };
    }
    case "patroller":
      return { goal: pPos, speedSq: T.patroller.chase };
    case "stalker":
    default:
      return { goal: pPos, speedSq: T.stalker.speed };
  }
}

/** Move `pos` toward `goal` by at most speedSq·grid·dt. Returns { pos, moved, facing }. */
export function advance(pos, goal, speedSq, dt, grid) {
  if (!goal || !speedSq) return { pos: { ...pos }, moved: 0, facing: null };
  const d = sub(goal, pos);
  const L = len(d);
  if (L < 0.5) return { pos: { ...pos }, moved: 0, facing: null };
  const step = Math.min(L, speedSq * grid * dt);
  const f = { x: d.x / L, y: d.y / L };
  return { pos: { x: pos.x + f.x * step, y: pos.y + f.y * step }, moved: step, facing: f };
}

/** Party average level from member levels (ignores blanks). */
export function averageLevel(levels) {
  const xs = (levels ?? []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

/**
 * A group that only walks the map at some times (spec §2.8, e.g. the rain-only Puddle Prowlers).
 * when = { weather?: ["rain","storm"], periods?: ["evening","night"], fog?: true|false } — every key given must match.
 * No `when` = always out. ctx = FU.Time.context().
 */
export function groupActive(when, ctx) {
  if (!when || typeof when !== "object") return true;
  if (!ctx) return false;
  if (Array.isArray(when.weather) && when.weather.length && !when.weather.includes(ctx.weather)) return false;
  if (Array.isArray(when.periods) && when.periods.length && !when.periods.includes(ctx.period)) return false;
  if (typeof when.fog === "boolean" && !!ctx.fog !== when.fog) return false;
  return true;
}
