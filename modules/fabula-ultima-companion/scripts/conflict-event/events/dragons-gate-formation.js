// Dragon's Gate side lines (user 12-10: "the party sits too tightly packed when people move around").
// Pure geometry, no Foundry: the event's applyLayout and the placement page run this same file.
//
// Coordinates are the director's reference stage (1682 x 788), x measured from the wall (GATE_REF_X), y from the
// stage top; a point is a battler's feet (centre x, foot y). Each side of the bridge, per facing, has one line with two
// ends (top = toward the rail, bot = toward the near edge). Like the normal party line (formation.js partyLine), the
// heroes spread evenly from end to end in party order: few heroes use the whole line, a crowd closes up (user 12-10,
// placement r8: "more space = spread out, more actors = closer together"). One hero stands mid-line.
// Summons and guests then take the first clean spot near their caster / leader (no body piled on another body, no
// name label under someone's feet), the same rule the shared party planner uses on normal battles.

export const REF_W = 1682, REF_H = 788;
export const FLOOR_Y = REF_H - 20;   // feet stay this far above the bridge's near edge
export const RAIL_Y = 330;           // ...and below the back rail
export const TOP_Y = RAIL_Y + 20;
export const WALL_CLEAR = 120;       // nobody stands closer to the wall than this
export const LINE_LEN = 370;         // a default line: the normal party line's length (formation.js P0..P1)

// [front][side] = { a, b } (today's two tuned stands, placement page r7) and optional { top, bot } (the tuned line
// ends). Without ends the line is LINE_LEN long, centred on a..b, along a->b, kept between TOP_Y and FLOOR_Y.
export const SIDE_LINES = {
  right: { right: { a: [874, 429], b: [966, 572] }, left: { a: [-936, 375], b: [-973, 454] } },
  left: { right: { a: [796, 409], b: [828, 552] }, left: { a: [-926, 390], b: [-1011, 471] } },
};

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (v) => Math.hypot(v[0], v[1]);

/** The line's two ends: the tuned ones, else LINE_LEN centred on a..b and slid back onto the floor. */
export function lineEnds(L) {
  if (L.top && L.bot) return { top: L.top, bot: L.bot };
  const d = sub(L.b, L.a), n = Math.max(1e-6, len(d)), u = [d[0] / n, d[1] / n];
  const m = [(L.a[0] + L.b[0]) / 2, (L.a[1] + L.b[1]) / 2], h = LINE_LEN / 2;
  let top = [m[0] - u[0] * h, m[1] - u[1] * h], bot = [m[0] + u[0] * h, m[1] + u[1] * h];
  const slide = (dy) => { const k = u[1] ? dy / u[1] : 0; top = [top[0] + u[0] * k, top[1] + u[1] * k]; bot = [bot[0] + u[0] * k, bot[1] + u[1] * k]; };
  if (bot[1] > FLOOR_Y) slide(FLOOR_Y - bot[1]);
  if (top[1] < TOP_Y) slide(TOP_Y - top[1]);
  if (bot[1] > FLOOR_Y && u[1]) { const k = (FLOOR_Y - top[1]) / u[1]; bot = [top[0] + u[0] * k, FLOOR_Y]; }   // too long for the floor
  return { top: L.top ?? top, bot: L.bot ?? bot };
}

/** Hero feet for n heroes on one side (top to bottom = party order), spread evenly end to end. */
export function heroLine(L, n) {
  if (!L || n <= 0) return [];
  const { top, bot } = lineEnds(L);
  const at = (t) => [top[0] + (bot[0] - top[0]) * t, top[1] + (bot[1] - top[1]) * t];
  if (n === 1) return [at(0.5)];
  return Array.from({ length: n }, (_, i) => at(i / (n - 1)));
}

// Overlap is judged on the PLAYER'S SCREEN (user 12-10, placement r10: Kalina hidden behind the party): each side is
// watched through a fixed side camera, and the floor onto that screen is this homography (fitted to 63 points measured
// in game, max error 0.01 px; side "right" = the right camera). A sprite's bottom sits FOOT_DY below its token's feet.
export const CAM_H = {
  right: [1.148271757, 0.0883752898, 523.8467887, -0.001694252693, 1.130633785, 96.08694308, 0.000004738717048, 2.988291399e-7, 1],
  left: [1.171857241, 0.8933250056, 1098.523223, -0.007289487422, 1.121303672, 93.52969187, 0.00002033497973, 0.00001416953623, 1],
};
export const FOOT_DY = 38;
/** Feet (reference px) -> the sprite's bottom centre on that side's player screen. */
export function toScreen(side, p) {
  const H = CAM_H[side] ?? CAM_H.right, w = H[6] * p[0] + H[7] * p[1] + H[8];
  return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w + FOOT_DY];
}
/** Battlers grow lower on screen (the battle stage's depth scale, measured 12-10). */
export const depthAt = (y) => Math.max(0.3, Math.min(1.35, 1 + 0.00119 * (y - 455)));

// A unit: { key, sw, sh (its sprite's size on screen when its bottom is at screen y y0), label (name label width on
// screen, 0 = none), feet: [x, y] once placed }. Without sw/sh it is guessed from w/h (reference px).
const LABEL_H = 28;
function spriteRect(side, u, p) {
  const s = toScreen(side, p), y0 = u.y0 ?? 580, k = depthAt(s[1]) / depthAt(y0);
  const w = (u.sw ?? (u.w ?? 110) * 1.05) * k, hh = (u.sh ?? (u.h ?? 150) * 0.95) * k;
  // the art's own transparent margins: 18% each side, 8% on top
  return { x0: s[0] - w * 0.32, x1: s[0] + w * 0.32, y0: s[1] - hh * 0.92, y1: s[1], cx: s[0], foot: s[1] };
}
function labelRect(u, r) { return u.label > 0 ? { x0: r.cx - u.label / 2, x1: r.cx + u.label / 2, y0: r.foot + 2, y1: r.foot + 2 + LABEL_H } : null; }
const hits = (a, b) => !!a && !!b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function overlapShare(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}
/** How much of u (at p) is covered by v (at q), or covers it, on that side's screen (0..1 of the smaller sprite). */
export function screenOverlap(side, u, p, v, q) { return overlapShare(spriteRect(side, u, p), spriteRect(side, v, q)); }
/** Does unit u at p clash with placed unit v at q? Bodies may touch (a party reads as a group), not pile up. */
export function clash(u, p, v, q, share = 0.3, side = "right") {
  const a = spriteRect(side, u, p), b = spriteRect(side, v, q);
  if (overlapShare(a, b) > share) return true;
  if (hits(labelRect(u, a), b) || hits(labelRect(v, b), a)) return true;
  return false;
}
// What each side camera shows (player screen, 1920x1080): a follower's feet stay this far from the wall at most (its
// sprite inside the screen edge), and above the party HUD bar along the bottom (measured on the 12-10 side cameras).
export const MAX_AWAY = { right: 1060, left: 1240 };
export const FOLLOW_MAX_Y = 700;
// the whole sprite (and its name label) must be on the player's screen, not only the feet (r10: Kalina cut at the edge)
const SCREEN_W = 1920, EDGE = 24;
function inside(p, side, u = null) {
  const away = side === "right" ? p[0] : -p[0];
  if (!(away >= WALL_CLEAR && away <= MAX_AWAY[side] && p[1] <= FOLLOW_MAX_Y && p[1] >= RAIL_Y)) return false;
  if (!u) return true;
  const r = spriteRect(side, u, p), half = Math.max((r.x1 - r.x0) / 2, (u.label ?? 0) / 2);
  return r.cx - half >= EDGE && r.cx + half <= SCREEN_W - EDGE;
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
  // ...and when the back is full (a short camera), round the front of the owner, toward the Gate
  const all = [...base.map(([dx, dy]) => [lf[0] + away * dx, lf[1] + dy]), ...base.map(([dx, dy]) => [lf[0] - away * dx, lf[1] + dy])];
  const cands = all.filter((c) => inside(c, side, u));
  const p = pickSpot(side, u, cands, placed, 0.3) ?? all[0];
  return [p[0], Math.min(FOLLOW_MAX_Y, Math.max(RAIL_Y, p[1]))];
}

/**
 * One side, everyone: heroes (party order) on the line, then followers by their leaders.
 * followers = [{ unit, kind: "summon"|"guest", leader: hero key }]. Returns Map key -> feet.
 */
/**
 * A guest's spot (user 12-10, placement r9: "the guest must move with the formation too"): behind the hero line, in a
 * gap between two heroes (or past an end), nearest the middle of the line, at the first depth where it is clean of
 * everyone already standing (heroes and summons). Same idea as the normal party's support row (formation.js).
 */
export const GUEST_SHARE = 0.1;   // a guest may touch someone, never be hidden behind them
export function guestSpot(side, heroFeet, u, placed) {
  const away = side === "right" ? 1 : -1;
  const F = heroFeet.slice().sort((p, q) => p[1] - q[1]);
  if (!F.length) return null;
  const gaps = [];
  if (F.length === 1) gaps.push({ p: [F[0][0], F[0][1] - 60], k: 0 }, { p: [F[0][0], F[0][1] + 60], k: 0 });
  for (let i = 0; i + 1 < F.length; i++) gaps.push({ p: [(F[i][0] + F[i + 1][0]) / 2, (F[i][1] + F[i + 1][1]) / 2], k: i + 0.5 });
  if (F.length >= 2) {
    const a = F[0], b = F[1], c = F[F.length - 1], d = F[F.length - 2];
    gaps.push({ p: [a[0] - (b[0] - a[0]) / 2, a[1] - (b[1] - a[1]) / 2], k: -0.5 }, { p: [c[0] + (c[0] - d[0]) / 2, c[1] + (c[1] - d[1]) / 2], k: F.length - 0.5 });
  }
  const mid = (F.length - 1) / 2;
  gaps.sort((x, y) => Math.abs(x.k - mid) - Math.abs(y.k - mid) || x.k - y.k);
  const step = 0.6 * (u.w ?? 110), cands = [];
  // behind the line first (lanes further back), then between the line and the Gate (no room behind on a short camera)
  for (const dir of [1, -1]) for (let lane = 1; lane <= 6; lane++) for (const g of gaps) for (const dy of [0, -45, 45]) {
    const p = [g.p[0] + away * dir * step * lane, g.p[1] + dy];
    if (inside(p, side, u)) cands.push(p);
  }
  return pickSpot(side, u, cands, placed, GUEST_SHARE);
}
/** The first candidate clean of everyone; else the one least covered (and covering least). */
function pickSpot(side, u, cands, placed, share) {
  let best = null, bw = Infinity;
  for (const p of cands) {
    if (!placed.some((v) => clash(u, p, v, v.feet, share, side))) return p;
    const w = Math.max(0, ...placed.map((v) => screenOverlap(side, u, p, v, v.feet)));
    if (w < bw) { bw = w; best = p; }
  }
  return best;
}

export function planSide(L, side, heroes, followers = [], { guestOff = null } = {}) {
  const out = new Map(), placed = [];
  heroLine(L, heroes.length).forEach((p, i) => { out.set(heroes[i].key, p); placed.push({ ...heroes[i], feet: p }); });
  // summons first (their spot is right behind the owner), then guests round them
  const order = [...followers].sort((x, y) => (x.kind === "summon" ? 0 : 1) - (y.kind === "summon" ? 0 : 1));
  for (const f of order) {
    const lead = placed.find((v) => v.key === f.leader);
    if (!lead) continue;
    const heroFeet = heroes.map((x) => out.get(x.key)).filter(Boolean);
    const p = (f.kind === "guest" ? guestSpot(side, heroFeet, f.unit, placed) : null)
      ?? followerSpot(side, f.kind, lead, lead.feet, f.unit, placed, { guestOff });
    out.set(f.unit.key, p); placed.push({ ...f.unit, feet: p });
  }
  return out;
}
