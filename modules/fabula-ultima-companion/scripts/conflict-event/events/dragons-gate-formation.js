// Dragon's Gate side lines (user 12-10: "the party sits too tightly packed when people move around").
// Pure geometry, no Foundry: the event's applyLayout and the placement page run this same file.
//
// Coordinates are the director's reference stage (1682 x 788), x measured from the wall (GATE_REF_X), y from the
// stage top; a point is a battler's feet (centre x, foot y). Each side of the bridge, per facing, has one line:
//   a, b       the two stands tuned on the placement page (2 heroes stand exactly there)
//   top, bot   how far the line may run each way (the rail and the bridge's near edge)
// Heroes keep party order down the line, a stand apart (|a-b|), starting at `a`; a crowd that would run past `bot`
// slides back toward `top`, and only when the whole line is too short does the spacing shrink (never below MIN_GAP).
// Summons and guests then take the first clean spot near their caster / leader (no body piled on another body, no
// name label under someone's feet), the same rule the shared party planner (formation.js) uses on normal battles.

export const REF_W = 1682, REF_H = 788;
export const MIN_GAP = 110;          // the normal party line's spacing with four members, rounded (formation.js P0..P1 / 3)
export const FLOOR_Y = REF_H - 20;   // feet stay this far above the bridge's near edge
export const RAIL_Y = 330;           // ...and below the back rail
export const WALL_CLEAR = 120;       // nobody stands closer to the wall than this

// [front][side] = { a, b } (+ optional top, bot). a/b = today's tuned stands (placement page r7). Without top/bot the
// line runs from the rail (TOP_Y) to the near edge (FLOOR_Y) along a->b.
export const SIDE_LINES = {
  right: { right: { a: [874, 429], b: [966, 572] }, left: { a: [-936, 375], b: [-973, 454] } },
  left: { right: { a: [796, 409], b: [828, 552] }, left: { a: [-926, 390], b: [-1011, 471] } },
};
export const TOP_Y = RAIL_Y + 20;
/** The line's two ends ({ top, bot }), the tuned ones or the a->b line cut at TOP_Y and FLOOR_Y. */
export function lineEnds(L) {
  const d = sub(L.b, L.a);
  const at = (y) => (Math.abs(d[1]) < 1e-6 ? null : [L.a[0] + d[0] * (y - L.a[1]) / d[1], y]);
  return { top: L.top ?? at(Math.min(TOP_Y, L.a[1])) ?? L.a, bot: L.bot ?? at(FLOOR_Y) ?? L.b };
}

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (v) => Math.hypot(v[0], v[1]);

/** Hero feet for n heroes on one side (top to bottom = party order). */
export function heroLine(L, n) {
  if (!L || n <= 0) return [];
  const d = sub(L.b, L.a), gap0 = Math.max(1, len(d)), u = [d[0] / gap0, d[1] / gap0];
  const along = (p) => (p[0] - L.a[0]) * u[0] + (p[1] - L.a[1]) * u[1];   // distance from a, along the line
  const E = lineEnds(L), uTop = Math.min(0, along(E.top)), uBot = Math.max(gap0, along(E.bot));
  // two heroes stand exactly on the tuned stands; a crowd keeps at least the normal party spacing
  let gap = n <= 2 ? gap0 : Math.max(gap0, MIN_GAP), start = 0;
  if (n > 1 && start + (n - 1) * gap > uBot) {
    start = Math.max(uTop, uBot - (n - 1) * gap);
    if (start + (n - 1) * gap > uBot) { gap = Math.max(MIN_GAP, (uBot - uTop) / (n - 1)); start = uTop; }
  }
  const out = [];
  for (let i = 0; i < n; i++) { const t = start + i * gap; out.push([L.a[0] + u[0] * t, L.a[1] + u[1] * t]); }
  return out;
}

// A unit: { key, w (body width), h (body height), label (name label width, 0 = none), feet: [x, y] once placed }.
const LABEL_H = 26;
function bodyRect(u, p) { const hw = u.w * 0.5 * 0.62; return { x0: p[0] - hw, x1: p[0] + hw, y0: p[1] - u.h * 0.9, y1: p[1] }; }
function labelRect(u, p) { return u.label > 0 ? { x0: p[0] - u.label / 2, x1: p[0] + u.label / 2, y0: p[1] + 2, y1: p[1] + 2 + LABEL_H } : null; }
const hits = (a, b) => !!a && !!b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function overlapShare(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}
/** Does unit u at p clash with placed unit v at q? Bodies may touch (a party reads as a group), not pile up. */
export function clash(u, p, v, q) {
  const bu = bodyRect(u, p), bv = bodyRect(v, q);
  // feet within a row of each other and bodies overlapping by more than a third = standing on top of one another
  if (Math.abs(p[1] - q[1]) < 45 && overlapShare(bu, bv) > 0.33) return true;
  if (hits(labelRect(u, p), bv) || hits(labelRect(v, q), bu)) return true;
  return false;
}
function inside(p, side) {
  const away = side === "right" ? p[0] : -p[0];
  return away >= WALL_CLEAR && p[1] <= FLOOR_Y && p[1] >= RAIL_Y && Math.abs(p[0]) <= REF_W;
}

/**
 * A follower's spot by its leader (feet lf). kind "summon": right behind the owner (away from the wall, the owner's
 * row), else the next clean spot round the back; "guest": its tuned offset (guestOff, toward the back) first.
 */
export function followerSpot(side, kind, lead, lf, u, placed, { guestOff = null } = {}) {
  const away = side === "right" ? 1 : -1;
  const gap = 0.85 * (lead.w + u.w) / 2;
  const go = guestOff ?? [94, -72];
  const base = kind === "summon"
    ? [[gap, -10], [gap * 0.8, -75], [gap * 0.8, 70], [gap * 1.9, -10], [gap * 1.7, -80], [gap * 1.7, 75], [gap * 2.8, -10]]
    : [[go[0], go[1]], [go[0], -go[1]], [go[0] * 1.8, go[1]], [go[0] * 1.8, -go[1]], [go[0] * 2.6, 0]];
  const cands = base.map(([dx, dy]) => [lf[0] + away * dx, lf[1] + dy]);
  for (const p of cands) {
    if (!inside(p, side)) continue;
    if (placed.some((v) => clash(u, p, v, v.feet))) continue;
    return p;
  }
  // nothing clean: the first spot that stays on the floor (a pile beats standing in the Gate)
  const p = cands.find((c) => inside(c, side)) ?? cands[0];
  return [p[0], Math.min(FLOOR_Y, Math.max(RAIL_Y, p[1]))];
}

/**
 * One side, everyone: heroes (party order) on the line, then followers by their leaders.
 * followers = [{ unit, kind: "summon"|"guest", leader: hero key }]. Returns Map key -> feet.
 */
export function planSide(L, side, heroes, followers = [], { guestOff = null } = {}) {
  const out = new Map(), placed = [];
  heroLine(L, heroes.length).forEach((p, i) => { out.set(heroes[i].key, p); placed.push({ ...heroes[i], feet: p }); });
  for (const f of followers) {
    const lead = placed.find((v) => v.key === f.leader);
    if (!lead) continue;
    const p = followerSpot(side, f.kind, lead, lead.feet, f.unit, placed, { guestOff });
    out.set(f.unit.key, p); placed.push({ ...f.unit, feet: p });
  }
  return out;
}
