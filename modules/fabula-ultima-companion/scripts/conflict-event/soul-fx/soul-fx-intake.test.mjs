// The intake loop (soul-fx-intake.js) on its own and inside the runtime's FragmentFire, in bare Node.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-intake.test.mjs [--perf]
// Part A: the pure maths (the show port: air / rings point for point against wailing-inhale.inner.js; the ejection off the
// fragment's rim: the pinwheel); the frame geometry, fade timing, pulses, hold bookkeeping).
// Part B: the real runtime with stub PIXI (as soul-fx-linger.test.mjs): the AE starts a loop of 600 sprites, the top holder sits
// above the fragments in the show space, nothing is made per frame, every piece stays where it belongs, the AE going fades it
// out over 0.25 s and then everything is destroyed; two fragments are independent; the third waits for a slot; the
// target / fragment token going, a hidden fire and a scene tear-down all release everything. Nothing is seen on screen.
import { makeSil, placeSil } from "./soul-fx-lib.js";

const PERF = process.argv.includes("--perf");
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const NS = "fabula-ultima-companion";
const RUNTIME = process.env.SOUL_FX_RUNTIME || "./soul-fx-runtime.js";

// ── stubs (the linger test's, with construction counters) ──
const hooks = new Map();
let hookCalls = 0, capture = false;
globalThis.Hooks = { on(n, fn) { hookCalls++; if (capture) { if (!hooks.has(n)) hooks.set(n, []); hooks.get(n).push(fn); } return hookCalls; }, once() {}, off() {} };
const fire = (n, ...a) => { for (const fn of hooks.get(n) ?? []) fn(...a); };
globalThis.document ??= { createElement: () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }) };
const made = { sprite: 0, container: 0, texture: 0, point: 0 };
class Pt { constructor(x = 0, y = 0) { made.point++; this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor() { this.position = new Pt(); this.scale = new Pt(1, 1); this.anchor = new Pt(); this.visible = true; this.alpha = 1; this.parent = null; this.destroyed = false; this.children = []; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild(c); c.parent = this; this.children.push(c); } return cs[0]; }
  addChildAt(c, i) { c.parent?.removeChild(c); c.parent = this; this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  destroy(o) { this.destroyed = true; if (o?.children) for (const c of [...this.children]) c.destroy(o); this.children = []; }
}
class Container extends DO { constructor() { super(); made.container++; } }
const allSprites = [];
class Sprite extends DO { constructor(t) { super(); made.sprite++; this.texture = t; allSprites.push(this); } }
class TilingSprite extends Sprite { constructor(t, w, h) { super(t); this.width = w; this.height = h; this.tilePosition = new Pt(); this.rotation = 0; } }
class Texture { constructor(base, frame) { made.texture++; this.baseTexture = base ?? { resource: { update() {} } }; this.frame = frame ?? null; } static fromBuffer() { return new Texture(); } static from() { return new Texture(); } }
class Rectangle { constructor(x = 0, y = 0, width = 0, height = 0) { Object.assign(this, { x, y, width, height }); } }
globalThis.PIXI = {
  Container, Sprite, TilingSprite, Point: Pt, Texture, Rectangle,
  SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, WRAP_MODES: { REPEAT: 2 }, UPDATE_PRIORITY: { LOW: -25 },
  ColorMatrixFilter: class { constructor() { this.matrix = null; } }, Ticker: { shared: { add() {}, remove() {} } },
};
const placeables = [];
const primary = Object.assign(new DO(), { sortDirty: false, worldTransform: { applyInverse: (p) => new Pt(p.x, p.y) } });
globalThis.canvas = { ready: true, scene: { id: "scene" }, stage: { scale: { x: 1 } }, primary, app: { renderer: { resolution: 1 } },
  tokens: { placeables, get: (id) => placeables.find((t) => t.id === id) ?? null } };
globalThis.game = { modules: { get: () => null }, settings: { get: () => 60 }, time: { serverTime: Date.now() } };

const IN = await import(process.env.SOUL_FX_INTAKE || "./soul-fx-intake.js");
const K = IN.INTAKE_K;

// ══ Part A: pure ══
const INNER = process.env.WI_INNER || new URL("../../../../../tools/anim-studio/lib/nidhogg-shots/wailing-inhale.inner.js", import.meta.url);
let innerSrc = "";
try { innerSrc = (await import("node:fs")).readFileSync(INNER, "utf8"); } catch { innerSrc = ""; }
{
  const S = IN.INTAKE_SPRITES;
  ok("budget: air 40 x 7 + rings 3 x 3 x 3 + ejection 44 x 5 + 40 rim sparks + 28 fray + 5 glows = 600", S.air === 280 && S.swirl === 27 && S.out === 220 && S.sparks === 40 && S.fray === 28 && S.glows === 5 && !("wisps" in S) && IN.INTAKE_SPRITE_MAX === 600, JSON.stringify(S));
  // the show's fade: an alpha drops whole pixels by ordered dither (painter.put), never a translucent line
  ok("dither: alpha -> density 1..8 (0 below minAlpha; full at 1)", IN.ditherLevel(0) === 0 && IN.ditherLevel(0.005) === 0 && IN.ditherLevel(0.02) === 1 && IN.ditherLevel(0.125) === 1 && IN.ditherLevel(0.13) === 2 && IN.ditherLevel(0.5) === 4 && IN.ditherLevel(1) === 8 && IN.ditherLevel(3) === 8);
  ok("dither: density k keeps k of every 8 pixels, each step a superset of the last", [1, 2, 3, 4, 5, 6, 7, 8].every((k) => IN.DITHER.filter((r) => r < k).length === k) && new Set(IN.DITHER).size === 8);
  ok("dither: a line covers its longer axis + 1 pixels (Bresenham), capped at the strip", IN.linePixels(0, 0) === 1 && IN.linePixels(5, -2) === 6 && IN.linePixels(-1.6, 7.2) === 8 && IN.linePixels(400, 0) === K.ditherMaxLen);
  ok("budget: at most 2 loops", IN.MAX_LOOPS === 2);

  // the port: the show's own air / rings (wailing-inhale.inner.js), same numbers
  if (innerSrc) {
    ok("port: the show's air formula is the loop's (radius, angle, 8 points 0.022 apart)", innerSrc.includes("rad = s.r * kD * Math.pow(1 - v, 1.5) + 8 * kM, a = Ac + s.a0 + ROT * s.w * v * v") && innerSrc.includes("for (let n = 0; n <= 7; n++)") && innerSrc.includes("const v = clamp1(u - n * 0.022)"));
    ok("port: the show's air numbers (40 streaks, 120..320, fan 2.1, rate 0.6..0.95, spin 1.6..3, 25 % hot)", innerSrc.includes("const AIR_R = Array.isArray(cfg.airR) ? cfg.airR : [120, 320];") && innerSrc.includes("a0: R.range(-2.1, 2.1), r: R.range(AIR_R[0], AIR_R[1]), rate: R.range(0.6, 0.95), ph: j / Math.max(1, AN), w: R.range(1.6, 3.0), hot: R.chance(0.25)") && K.airN === 40 && K.airR0 === 120 && K.airR1 === 320 && K.airFan === 2.1);
    ok("port: the show's segment alpha / hot head", innerSrc.includes("const al = Math.min(1, env * (1.0 - n * 0.12));") && innerSrc.includes("s.hot && n < 3 ? AIR_HI : AIR") && K.airSegFade === 0.12 && K.airHotSegs === 3);
    ok("port: the show's rings", innerSrc.includes("[[16, 3.1, 0.7, 3], [27, -2.3, 0.55, 3], [40, 1.7, 0.45, 3]]") && innerSrc.includes("const aa = b0 + ROT * m * 0.085") && IN.SWIRL_RINGS.map((r) => r.join()).join("|") === "16,3.1,0.7|27,-2.3,0.55|40,1.7,0.45");
    ok("port: the show's scales (SQ 0.55, RC_MOCK, kD clamp 0.4..4, KM0 / 0.96)", innerSrc.includes("const SQ = 0.55;") && innerSrc.includes("const RC_MOCK = Math.hypot(271, 47 / SQ);") && innerSrc.includes("kD = Math.max(0.4, Math.min(4, Rc / RC_MOCK));") && near(K.rcMock, Math.hypot(271, 47 / 0.55), 0.5) && near(K.kmDiv, 859 * 0.96, 1e-6));
  } else ok("port: the show's inner is readable (set WI_INNER)", false, String(INNER));

  // the frame geometry: mouth on the left of the fragment, far away
  const g = IN.frameGeo(IN.makeGeo(), 0, 0, 300, 40, 300, 0, 120);
  ok("geo: spin side +1 with the mouth on the left (the show's ROT)", g.rot === 1 && IN.frameGeo(IN.makeGeo(), 400, 0, 300, 40, 300, 0, 120).rot === -1);
  ok("geo: the fan faces the fragment (floor-squashed), kD = Rc / RC_MOCK", near(g.ac, Math.atan2(40 / 0.55, 300)) && near(g.kd, Math.hypot(300, 40 / 0.55) / K.rcMock));
  const toM = [-300, -20], tl = Math.hypot(...toM);
  ok("geo: the outflow source is half way from the body centre to the chest; far away it heads straight at the mouth", near(g.ox, 300) && near(g.oy, 20) && near(g.dx, toM[0] / tl, 1e-6) && near(g.dy, toM[1] / tl, 1e-6));
  ok("geo: reach 0.85 x the distance, clamped 70..170", near(g.reach, 170) && near(IN.frameGeo(IN.makeGeo(), 0, 0, 60, 0, 60, 0, 120).reach, 70));
  const gNear = IN.frameGeo(IN.makeGeo(), 10, 0, 0, 30, 0, 10, 120);
  ok("geo: a fragment standing on the jaw sends it UP (dy < -0.9)", gNear.dy < -0.9, `${gNear.dx.toFixed(2)},${gNear.dy.toFixed(2)}`);
  ok("geo: FK = body height / 170 in 0.7..1.8", near(g.fk, 120 / 170) && near(IN.frameGeo(IN.makeGeo(), 0, 0, 1, 1, 1, 1, 60).fk, 0.7) && near(IN.frameGeo(IN.makeGeo(), 0, 0, 1, 1, 1, 1, 255).fk, 1.5));

  // the air: the show's formula, point for point; it ends in the mouth (8 kM)
  const ST = IN.makeStreaks(IN.rngFor("x")), A = ST.air, pts = new Float64Array(16), kM = 0.75;
  const ok01 = A.a0.every((v) => Math.abs(v) <= 2.1) && A.r.every((v) => v >= 120 && v <= 320) && A.rate.every((v) => v >= 0.6 && v <= 0.95) && A.w.every((v) => v >= 1.6 && v <= 3);
  ok("air: 40 streaks with the show's ranges, seeded", ok01 && A.n === 40 && IN.makeStreaks(IN.rngFor("x")).air.r[7] === A.r[7] && IN.makeStreaks(IN.rngFor("y")).air.r[7] !== A.r[7]);
  let same = true;
  for (let j = 0; j < 40; j += 7) for (const t of [0.13, 1.7, 3.33]) {
    const env = IN.airStreak(A, j, t, g, kM, pts), u = ((t * A.rate[j] + A.ph[j]) % 1 + 1) % 1;
    if (!near(env, Math.sin(Math.PI * u), 1e-9)) same = false;
    for (let n = 0; n <= 7; n++) {
      const v = Math.max(0, Math.min(1, u - n * 0.022)), rad = A.r[j] * g.kd * Math.pow(1 - v, 1.5) + 8 * kM, a = g.ac + A.a0[j] + g.rot * A.w[j] * v * v;
      if (!near(pts[2 * n], Math.cos(a) * rad, 1e-6) || !near(pts[2 * n + 1], Math.sin(a) * rad * 0.55, 1e-6)) same = false;
    }
  }
  ok("air: point for point the show's placeAir (radius r kD (1-v)^1.5 + 8 kM, angle Ac + a0 + ROT w v^2, squashed 0.55)", same);
  // the rings
  const sl = {}; IN.swirlLine(1, 2, 0, 0.7, g, kM, sl);
  const b0 = g.rot * 0.7 * -2.3 + (2 * 2 * Math.PI) / 3;
  ok("rings: line 0 of an arm runs from the show's dot 0 to dot 8/3 on the squashed ring (r x kM)", near(sl.xa, Math.cos(b0) * 27 * kM) && near(sl.ya, Math.sin(b0) * 27 * kM * 0.55) && near(sl.xb, Math.cos(b0 + g.rot * (8 / 3) * 0.085) * 27 * kM) && sl.ra === 0.55 && sl.hi === 0);
  IN.swirlLine(0, 0, 2, 0.7, g, kM, sl);
  ok("rings: the last line is the hot one, fading along the arm", sl.hi === 1 && sl.a < 0.6 && sl.a > 0.4);

  // the ejection (look 7): a face-on PINWHEEL: born all round the outline, every streak curling out the same way (the air's
  // spin way) on its own spiral about the body centre, a steady stream (nothing on the pull), fading about a body height off
  const O = ST.out;
  ok("eject: 44 streaks on their own clocks (phase j / n: an even stream), no burst / curl numbers, seeded", O.n === 44 && O.ph.every((v, j) => v === j / 44) && !("burst" in O) && !("curl" in O) && IN.makeStreaks(IN.rngFor("x")).out.hot.join() === O.hot.join());
  // a body: head + torso + legs (the runtime test's), placed with its feet at the fragment point (300, 40)
  const RS = (() => {
    const w = 64, h = 142, mask = new Uint8Array(w * h), pixels = new Uint32Array(w * h);
    const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inE(x, y, 32, 26, 15, 16) || inE(x, y, 32, 72, 17, 30) || inE(x, y, 25, 115, 6, 26) || inE(x, y, 39, 115, 6, 26)) { mask[y * w + x] = 1; pixels[y * w + x] = 0xff808080; }
    return placeSil(makeSil({ x: 0, y: 0, w, h, mask, pixels }), 268, -102);
  })();
  const RL = IN.rimPoints(RS);
  let onEdge = true, outward = 0;
  for (let i = 0; i < RL.n; i++) {
    const X = RL.x[i] - RS.x, Y = RL.y[i] - RS.y;
    if (!(RS.in(X, Y) && (!RS.in(X - 1, Y) || !RS.in(X + 1, Y) || !RS.in(X, Y - 1) || !RS.in(X, Y + 1)))) onEdge = false;
    if (!near(Math.hypot(RL.nx[i], RL.ny[i]), 1, 1e-5)) onEdge = false;
    if (!RS.in(Math.round(X + 3 * RL.nx[i]), Math.round(Y + 3 * RL.ny[i]))) outward++;
  }
  ok("rim: 64 points ON the silhouette's edge, unit normals pointing out of the body", RL.n === 64 && onEdge && outward >= 58, `${RL.n} ${outward}`);
  ok("rim: no silhouette, no rim", IN.rimPoints(null).n === 0);
  { let crev = 0, openOk = true;
    for (let i = 0; i < RL.n; i++) { const X = RL.x[i] - RS.x, Y = RL.y[i] - RS.y; let clear = true; for (let r = 2; r <= K.shedOpen; r++) if (RS.in(Math.round(X + RL.nx[i] * r), Math.round(Y + RL.ny[i] * r))) clear = false; if (!!RL.open[i] !== clear) openOk = false; if (!RL.open[i]) crev++; }
    ok("rim: crevices marked (the normal runs back into the body within shedOpen px: between the legs, under the chin), the rest open", openOk && crev >= 4 && crev <= 24, String(crev)); }
  const inBody = (x, y) => RS.in(Math.round(x - RS.x), Math.round(y - RS.y));
  const mkRim = (gg, seed) => { const r = IN.makeRimFrame(64, seed); r.n = RL.n; r.x.set(RL.x); r.y.set(RL.y); r.nx.set(RL.nx); r.ny.set(RL.ny); r.open.set(RL.open); IN.rimFacing(r, gg); return r; };
  // three mouths round the body (from the probes, E px from the body centre): Keren's down-left, Hina's far below, Blanche's at her side
  const bc = [RS.x + 32, RS.y + 71], GEO = { keren: [-50, 108], hina: [45, 192], blanche: [38, 40] };
  const geoOf = (k) => IN.frameGeo(IN.makeGeo(), bc[0] + GEO[k][0], bc[1] + GEO[k][1], bc[0], bc[1], bc[0], bc[1] - 14, 142);
  const gd = geoOf("keren"), rim = mkRim(gd, 777);
  let faceOk = true;
  for (let i = 0; i < rim.n; i++) { const vx = gd.mx - rim.x[i], vy = gd.my - rim.y[i], l = Math.hypot(vx, vy), f = (rim.nx[i] * vx + rim.ny[i] * vy) / l; if (!near(rim.f[i], f, 1e-5) || !near(rim.d[i], l, 1e-3) || !!rim.ok[i] !== (f > K.shedFace && !!rim.open[i])) faceOk = false; }
  ok("rim: each point's facing f, its way to the mouth d, the open facing half marked", rim.nf > 16 && rim.nf < 52 && faceOk, String(rim.nf));
  let picks = 0, pickOk = true;
  for (let key = 0; key < 400; key++) { const i = IN.rimPick(rim, 11, key); if (rim.ok[i]) picks++; if (IN.rimPick(rim, 11, key) !== i) pickOk = false; }
  ok("rim: a fray pick lands on the facing rim (deterministic)", picks === 400 && pickOk, String(picks));
  const opn = (pred) => [...rim.f.subarray(0, rim.n)].filter((f, i) => rim.open[i] && pred(f)).length, nFace = opn((f) => f > 0.3), nBack = opn((f) => f < -0.3);
  { let wFace = 0, wBack = 0, wOk = true, wCrev = 0;
    for (let key = 0; key < 4000; key++) { const i = IN.rimPickW(rim, 11, key); if (IN.rimPickW(rim, 11, key) !== i) wOk = false; if (!rim.open[i]) wCrev++; else if (rim.f[i] > 0.3) wFace++; else if (rim.f[i] < -0.3) wBack++; }
    ok("rim: a spark pick (rimBack) lands anywhere on the open outline, his side favoured (per point >= 3x the far side), never a crevice", wOk && wBack > 0 && wFace / nFace >= 3 * (wBack / nBack) && wCrev === 0, `${wFace}/${nFace} vs ${wBack}/${nBack}, crevices ${wCrev}`); }
  ok("rim: the open count and the outline's top", rim.no === [...rim.open.subarray(0, rim.n)].filter((v) => v === 1).length && rim.top === Math.min(...rim.y.subarray(0, rim.n)), `${rim.no} ${rim.top}`);
  { const hit = new Map(); let nthOk = true;
    for (let k = 0; k < rim.no; k++) { const i = IN.rimNthOpen(rim, (k + 0.5) / rim.no); if (i < 0 || !rim.open[i]) nthOk = false; hit.set(i, (hit.get(i) ?? 0) + 1); }
    ok("rim: rimNthOpen walks the open points in order (each once over q = (k + 0.5) / no), never a crevice", nthOk && hit.size === rim.no && IN.rimNthOpen(IN.makeRimFrame(64, 1), 0.3) === -1, `${hit.size}/${rim.no}`); }
  // the births: life k (its birth order) leaves from arc fraction frac(k golden + offset) of the open outline
  const H0 = gd.bh, life = { id: 0 }, P0 = 1.2;
  { const cnt = new Float64Array(rim.n); let nL = 0, upper = 0, nOpenUp = 0, far = 0, consecOk = true, prevF = null;
    for (let i = 0; i < rim.n; i++) if (rim.open[i] && rim.y[i] < gd.fy - 0.2 * H0) nOpenUp++;
    for (let id = 0; id < 44 * 60; id++) {
      const f = ((id * IN.GOLDEN + IN.hash01(rim.seed + 50, 0)) % 1 + 1) % 1, i = IN.rimNthOpen(rim, f);
      cnt[i]++; nL++; if (rim.y[i] < gd.fy - 0.2 * H0) upper++; if (rim.f[i] < 0) far++;
      if (prevF !== null) { const d = Math.abs(f - prevF), dd = Math.min(d, 1 - d); if (dd < 0.3) consecOk = false; }
      prevF = f;
    }
    const used = [...cnt].filter((c, i) => rim.open[i]), mean = nL / rim.no, mx = Math.max(...used), mn = Math.min(...used);
    ok("eject: births cover the whole open outline evenly by arc length (every open point within 0.75..1.25 of its share), none on a crevice", used.length === rim.no && mn >= 0.75 * mean && mx <= 1.25 * mean && [...cnt].every((c, i) => rim.open[i] || c === 0), `${mn}..${mx} mean ${mean.toFixed(1)}`);
    ok("eject: the upper body (head and shoulders) gets its share of births, so does his far side (no bias)", Math.abs(upper / nL - nOpenUp / rim.no) < 0.04 && Math.abs(far / nL - opn((f) => f < 0) / rim.no) < 0.04, `${(upper / nL).toFixed(3)} vs ${(nOpenUp / rim.no).toFixed(3)}`);
    ok("eject: births in a row land far apart on the outline (>= 0.3 of it: no clumps, no arms)", consecOk); }
  // every path, every open rim point, reach and turn ends, three geometries
  const tp = { x: 0, y: 0 }, pp = {};
  let nP = 0, nFull = 0, startIn = 0, endOut = 0, clear = 0, sameWay = true, spiralOut = true, mouthOk = true, upOk = true, turnSum = 0, reachSum = 0, cutOk = true, minTurn = 9, umSum = 0, nDead = 0, pitchOk = true;
  const deadBy = { keren: 0, hina: 0, blanche: 0 };
  const nearRimD = (r, x, y) => { let dm = 1e9; for (let i = 0; i < r.n; i++) dm = Math.min(dm, Math.hypot(x - r.x[i], y - r.y[i])); return dm; };
  for (const k of Object.keys(GEO)) {
    const g = geoOf(k), r = mkRim(g, 31), H = g.bh, yTop = r.top - K.ejectUpRoom * H;
    for (let i = 0; i < r.n; i++) for (const q of [K.ejectR0, (K.ejectR0 + K.ejectR1) / 2, K.ejectR1]) for (const pitch of [K.ejectPitch0, K.ejectPitch1]) {
      if (!r.open[i]) continue;
      IN.ejectPath(r, i, g, q, pitch, pp); nP++;
      const sx = r.x[i] - r.nx[i] * K.ejectInset * g.fk, sy = r.y[i] - r.ny[i] * K.ejectInset * g.fk;
      IN.ejectAt(pp, 0, tp); if (near(tp.x, sx, 1e-9) && near(tp.y, sy, 1e-9) && inBody(tp.x, tp.y)) startIn++;
      const clr = (1 - K.ejectNear) * Math.min(r.d[i], Math.hypot(g.mx - g.fx, g.my - g.fy));
      let lastR = -1, lastA = null, turned = 0, dmin = 1e9, ymin = 1e9, lx = 0, ly = 0;
      for (let u = 0; u <= 1.00001; u += 1 / 120) {
        IN.ejectAt(pp, u, tp);
        const ex = tp.x - g.fx, ey = (tp.y - g.fy) / K.ejectSqY, rr = Math.hypot(ex, ey), aa = Math.atan2(ey, ex);
        if (rr < lastR - 0.5) spiralOut = false;
        if (lastA !== null) { let da = aa - lastA; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; if (da * g.rot < -0.03) sameWay = false; turned += da * g.rot; }
        if (u > 0.6 && pp.um === 1) { const vx = ex - lx, vy = ey - ly, vl = Math.hypot(vx, vy), cr = (ex * vy - ey * vx) / (rr * vl || 1), dr = (ex * vx + ey * vy) / (rr * vl || 1), ang = (Math.atan2(cr * g.rot, dr) * 180) / Math.PI; if (vl > 0.05 && (ang < K.ejectPitch0 - 9 || ang > K.ejectPitch1 + 9)) pitchOk = false; }
        lx = ex; ly = ey; lastR = rr; lastA = aa; dmin = Math.min(dmin, Math.hypot(tp.x - g.mx, tp.y - g.my)); ymin = Math.min(ymin, tp.y);
      }
      if (dmin < clr - 3) mouthOk = false;
      if (ymin < yTop - 3) upOk = false;
      if (!(pp.um >= 0 && pp.um <= 1)) cutOk = false;
      umSum += pp.um; if (pp.um < K.ejectMinU) { nDead++; deadBy[k]++; }
      if (pp.um < 1) continue;
      nFull++;
      IN.ejectAt(pp, 1, tp);
      if (!inBody(tp.x, tp.y)) endOut++;
      const dEnd = nearRimD(r, tp.x, tp.y);
      if (dEnd >= 20) clear++;
      reachSum += dEnd / H; turnSum += turned / (2 * Math.PI); minTurn = Math.min(minTurn, turned / (2 * Math.PI));
    }
  }
  ok("eject: every path starts just INSIDE the outline (ejectInset x FK in from its rim point)", startIn === nP, `${startIn}/${nP}`);
  ok("eject: EVERY streak turns the same way, the air's spin way (rot), never back (angle about the body centre)", sameWay);
  ok("eject: its radius about the body centre only grows (it spirals OUT)", spiralOut);
  ok("eject: a constant pitch out there (past 0.6 of its life the motion runs ejectPitch0..1 deg off the radial, +/- 9 for the push): a pinwheel arm, not a ring", pitchOk);
  ok("eject: the caps hold: never nearer the mouth than (1 - ejectNear) x min(rim, centre distance); never more than ejectUpRoom x H above the head", mouthOk && upOk && cutOk, `${mouthOk} ${upOk} ${cutOk}`);
  ok("eject: the caps cut little (mean path kept >= 0.75; too short to draw: <= 2 % for Keren / Hina, <= 20 % for Blanche, whose mouth is at her side); uncut paths end outside the body (>= 95 %) and clear of it by 20+ px (>= 90 %)", umSum / nP >= 0.75 && deadBy.keren <= 0.02 * nP / 3 && deadBy.hina <= 0.02 * nP / 3 && deadBy.blanche <= 0.2 * nP / 3 && endOut >= 0.95 * nFull && clear >= 0.9 * nFull, `kept ${(umSum / nP).toFixed(2)} dead ${JSON.stringify(deadBy)}/${nP} uncut ${nFull} ${endOut} ${clear}`);
  ok("eject: a clear curl (uncut paths turn 0.2+ of a turn, mean 0.3..0.6) and a reach of about one body height off the outline (mean 0.6..1.4 H)", minTurn >= 0.2 && turnSum / nFull >= 0.3 && turnSum / nFull <= 0.6 && reachSum / nFull >= 0.6 && reachSum / nFull <= 1.4, `turn min ${minTurn.toFixed(2)} mean ${(turnSum / nFull).toFixed(2)} reach ${(reachSum / nFull).toFixed(2)} H`);
  // the lives: a steady stream, nothing on the pull
  ok("eject: the life clock has no pull period in it", IN.ejectLife.length === 5 && IN.ejectStreak.length === 7);
  const tmpE = { x: 0, y: 0, u: 0, id: 0 }, EC = IN.makeEjectCache(), pts2 = new Float64Array(16);
  { const counts = [], bins = new Float64Array(6), binN = new Float64Array(6); let lifeOk = true;
    for (let t = 50; t < 56; t += 1 / 60) {
      let n = 0; for (let j = 0; j < O.n; j++) { const u = IN.ejectLife(O, j, t, 777, life); if (u > 1) lifeOk = false; if (IN.ejectStreak(O, j, t, gd, rim, pts, tmpE, EC) > K.minAlpha) n++; }
      counts.push(n); const b = Math.floor((((t % P0) + P0) % P0) / P0 * 6) % 6; bins[b] += n; binN[b]++;
    }
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length, mx = Math.max(...counts), mn = Math.min(...counts), bm = [...bins].map((v, i) => v / binN[i]);
    ok("eject: the number of streaks drawn is FLAT over 6 s (within +/- 4 of its mean, mean >= 28): no beat, no gap", lifeOk && mx - mean <= 4 && mean - mn <= 4 && mean >= 28, `${mn}..${mx} mean ${mean.toFixed(1)}`);
    ok("eject: nothing follows the 1.2 s pull (the count by pull phase differs by < 1.5 streaks)", Math.max(...bm) - Math.min(...bm) < 1.5, bm.map((v) => v.toFixed(1)).join(" "));
    // ages: at any moment the drawn lives are spread over their lives (no rings, no bands)
    let agesOk = true;
    for (const t of [50.3, 51.7, 53.05]) { const h = new Float64Array(5); let n = 0; for (let j = 0; j < O.n; j++) { const u = IN.ejectLife(O, j, t, 777, life); if (u >= 0) { h[Math.min(4, Math.floor(u * 5))]++; n++; } } if (Math.max(...h) > n / 5 + 3 || Math.min(...h) < n / 5 - 3) agesOk = false; }
    ok("eject: the lives alive at once are spread over every age (5 bins within +/- 3 of even)", agesOk); }
  ok("eject: envelope in over ejectIn, whole to ejectHold, dissolved at its end", IN.ejectEnv(0) === 0 && IN.ejectEnv(K.ejectIn) === 1 && IN.ejectEnv(0.5) === 1 && IN.ejectEnv(0.8) > 0 && IN.ejectEnv(0.8) < 1 && IN.ejectEnv(0.999) < 0.01 && IN.ejectEnv(1) === 0);
  let cacheSame = true, grow = 0, grown = 0, lives = 0, followOk = true;
  const EC2 = IN.makeEjectCache();
  for (let t = 3; t < 9; t += 1 / 60) for (let j = 0; j < O.n; j += 3) {
    const e1 = IN.ejectStreak(O, j, t, gd, rim, pts, tmpE, EC2), u1 = tmpE.u;
    const e2 = IN.ejectStreak(O, j, t, gd, rim, pts2, tmpE);
    if (e1 !== e2 || (e1 > 0 && pts.subarray(0, 12).some((v, n) => !near(v, pts2[n], 1e-9)))) cacheSame = false;
    if (e1 <= 0) continue;
    lives++;
    const p = EC2.p[j];
    if (u1 < K.ejectLag * (K.ejectPts - 1) && near(pts[2 * K.ejectPts - 2], p.sx, 1e-9) && near(pts[2 * K.ejectPts - 1], p.sy, 1e-9)) grow++;   // young: its tail still at the start
    if (u1 > 0.5 && Math.hypot(pts[0] - pts[2 * K.ejectPts - 2], pts[1] - pts[2 * K.ejectPts - 1]) >= 12) grown++;
  }
  { // a streak that has left does not follow the body: the cached path keeps its centre when the body moves
    const g2 = geoOf("keren"), r2 = mkRim(g2, 777), EC3 = IN.makeEjectCache();
    IN.ejectStreak(O, 5, 50.2, g2, r2, pts, tmpE, EC3); const cx0 = EC3.p[5].cx, id0 = EC3.id[5];
    IN.frameGeo(g2, g2.mx + 40, g2.my, g2.fx + 40, g2.fy, g2.fx + 40, g2.fy - 14, 142);
    IN.ejectStreak(O, 5, 50.21, g2, r2, pts, tmpE, EC3); if (EC3.id[5] !== id0 || EC3.p[5].cx !== cx0) followOk = false; }
  ok("eject: a streak grows out of its start (young: the tail still there), the cached path draws the same points, a left streak keeps its path", cacheSame && grow > 0 && followOk, `${cacheSame} ${grow} ${followOk}`);
  ok("eject: a grown streak is long (head to tail >= 12 E px past mid-life, as the air's)", grown > 0.5 * lives * 0.4, `${grown}/${lives}`);
  ok("eject: the air's own colours (soul green, a pale hot head); the fray dark", K.ejectHotSegs === 2 && IN.INTAKE_COLOURS.air === IN.FH_RGB[3] && IN.INTAKE_COLOURS.airHi === IN.FH_RGB[1] && IN.INTAKE_COLOURS.fray === IN.FH_RGB[7]);
  const empty = IN.makeRimFrame(64, 1);
  ok("eject: none without a rim", [0, 13, 40].every((j) => [3.7, 4.1, 50.5].every((t) => IN.ejectStreak(O, j, t, gd, empty, pts, tmpE) === 0)));

  // timing, pulses, the feet ring (kept)
  const rr = { r: 0 };
  IN.footRing(12.05, 1.2, rr); const f0 = rr.r; const fa1 = IN.footRing(12.4, 1.2, rr), f1 = rr.r;
  ok("feet ring: expands from the feet as the pull starts, then fades", f1 > f0 && fa1 > 0 && IN.footRing(12.0 + K.footRunS + 0.01, 1.2, rr) === 0);
  ok("fade: 0 at start, full after rampS", IN.loopAmount(1000, 1000, 0.35, null, 0.25) === 0 && near(IN.loopAmount(1175, 1000, 0.35, null, 0.25), 0.5) && IN.loopAmount(1400, 1000, 0.35, null, 0.25) === 1);
  ok("fade: out over fadeS from the release, frozen in-amount", near(IN.loopAmount(2125, 1000, 0.35, 2000, 0.25), 0.5) && IN.loopAmount(2250, 1000, 0.35, 2000, 0.25) === 0 && near(IN.loopAmount(1300, 1000, 0.35, 1100, 0.25), (100 / 350) * (1 - 200 / 250)));
  ok("fade: fadeS 0 = gone at release", IN.loopAmount(2000, 1000, 0.35, 2000, 0) === 0);
  ok("pulses: the feet / body pulse peaks as a pull starts", near(IN.rimPulse(2.4, 1.2), 1) && IN.rimPulse(0.6, 1.2) < 0.01);
  let bmin = 9, bmax = -9;
  for (let t = 0; t < 1.2; t += 0.01) { const v = IN.brightPulse(t, 1.2, 0.08); bmin = Math.min(bmin, v); bmax = Math.max(bmax, v); }
  ok("pulses: paleness breathes +/- pulseBright at the pull period", near(bmax, 0.08, 1e-4) && near(bmin, -0.08, 1e-3) && near(IN.brightPulse(0, 1.2, 0.08), IN.brightPulse(1.2, 1.2, 0.08)));
  let fmin = 9, fmax = -9;
  for (let t = 0; t < 2.4; t += 0.005) { const v = IN.brightPulse(t, 1.2, 0.12, 0.05); fmin = Math.min(fmin, v); fmax = Math.max(fmax, v); }
  ok("pulses: the flicker stays within +/- (amp + flick) and is deterministic", fmax <= 0.17 + 1e-9 && fmin >= -0.17 - 1e-9 && fmax - fmin > 0.24 && IN.brightPulse(1.234, 1.2, 0.12, 0.05) === IN.brightPulse(1.234, 1.2, 0.12, 0.05));
  const r1 = IN.rngFor("x"), r2 = IN.rngFor("x");
  ok("seeded (same id, same streaks on every client)", r1() === r2() && r1() === r2());
  ok("mixRGB", IN.mixRGB(0x000000, 0xffffff, 0.5) === 0x808080 && IN.mixRGB(0x102030, 0x102030, 0.7) === 0x102030);


  // the step-3 hold seam (ref-counted per target)
  const calls = [];
  IN.setIntakeHoldDriver({ start: (tok, motion) => { calls.push(["start", tok.id, motion]); return { h: tok.id }; }, stop: (hd, tok) => calls.push(["stop", hd?.h, tok.id]) });
  const tk = { id: "NIDNIDNIDNIDNIDN" };
  IN.holdAcquire(tk, "inhaleHold"); IN.holdAcquire(tk, "inhaleHold");
  ok("hold: two loops, one start", calls.length === 1 && calls[0][0] === "start" && calls[0][2] === "inhaleHold" && IN.intakeHolds()[0].n === 2);
  IN.holdRelease(tk);
  ok("hold: one left, no stop", calls.length === 1);
  IN.holdRelease(tk); IN.holdRelease(tk);
  ok("hold: the last release stops it once, with its handle", calls.length === 2 && calls[1][0] === "stop" && calls[1][1] === tk.id && IN.intakeHolds().length === 0);
  IN.setIntakeHoldDriver({ start() { throw new Error("rig absent"); }, stop() { throw new Error("x"); } });
  const _w = console.warn; let warned = 0; console.warn = () => { warned++; };
  IN.holdAcquire(tk, "inhaleHold"); IN.holdRelease(tk);
  console.warn = _w;
  ok("hold: a throwing driver is contained", warned === 2 && IN.intakeHolds().length === 0);
  IN.setIntakeHoldDriver(null);
}

// ══ Part B: inside the runtime ══
const rt = await import(RUNTIME);
const T = rt.__soulFxTest;
function body() {
  const w = 64, h = 142, mask = new Uint8Array(w * h), pixels = new Uint32Array(w * h);
  const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = inE(x, y, 32, 26, 15, 16) || inE(x, y, 32, 72, 17, 30) || inE(x, y, 13, 70, 5, 22) || inE(x, y, 51, 70, 5, 22) || inE(x, y, 25, 115, 6, 26) || inE(x, y, 39, 115, 6, 26);
    if (on) { mask[y * w + x] = 1; pixels[y * w + x] = 0xff808080; }
  }
  return makeSil({ x: 0, y: 0, w, h, mask, pixels });
}
const SIL = body();
let uid = 0;
const id16 = (p) => (p + String(++uid).padStart(16, "0")).slice(-16);
function mkToken({ x, y, frag = true, name, hp = 50, w = 64, h = 142 }) {
  const id = id16(frag ? "F" : "N"), actor = { id: id16("A"), name, system: { props: { current_hp: hp } }, effects: [] };
  const mesh = Object.assign(new DO(), { filters: null, getBounds: () => ({ x, y, width: w, height: h }) });
  const t = { id, name, destroyed: false, visible: true, alpha: 1, w, h, center: { x: x + w / 2, y: y + h / 2 }, mesh, actor, renderFlags: { set() {} },
    document: { id, x, y, width: 1, height: 1, actorLink: false, actorId: actor.id, texture: { scaleX: 1, scaleY: 1 }, flags: frag ? { [NS]: { soulFragment: true } } : {} } };
  primary.addChild(mesh);
  placeables.push(t);
  return t;
}
function mkFire(tok) {
  const f = new T.FragmentFire(tok);
  f.assemble({ x0: 0, y0: 0, w: SIL.w, h: SIL.h, sil: SIL, geo: { x0: tok.document.x, y0: tok.document.y, w: SIL.w, h: SIL.h, flip: 1 } }, 1);
  T.fires.set(tok.id, f);
  return f;
}
const inhaledAE = (toward) => ({ id: id16("E"), name: "Soul Inhaled", disabled: false, origin: toward, parent: null, flags: { [NS]: { soulFx: { look: "drawn", toward: "origin", at: [0.13, 0.636] } } } });
const addAE = (tok, ae) => { ae.parent = Object.assign(tok.actor, { documentName: "Actor" }); tok.actor.effects.push(ae); fire("createActiveEffect", ae); return ae; };
const delAE = (tok, ae) => { tok.actor.effects.splice(tok.actor.effects.indexOf(ae), 1); fire("deleteActiveEffect", ae); };
const killTok = (tok) => { tok.destroyed = true; placeables.splice(placeables.indexOf(tok), 1); primary.removeChild(tok.mesh); fire("deleteToken", tok.document); };

let clockMs = 50000;
T.setClock(() => clockMs);
const step = (ms) => { clockMs += ms; T.frame(true); };
const run = (s) => { for (let i = 0; i < Math.round(s * 60); i++) step(1000 / 60); };
const _warn = console.warn;
let threw = 0;
console.warn = (...a) => { if (a.some((x) => /threw/.test(String(x)))) threw++; };
capture = true;
try { rt.initSoulFx(); } catch (e) { ok("initSoulFx boots under stubs", false, e.stack); }
capture = false;
const hooksAfterInit = hookCalls;
let timers = 0;
const _st = globalThis.setTimeout, _si = globalThis.setInterval;
globalThis.setTimeout = (...a) => { timers++; return _st(...a); };
globalThis.setInterval = (...a) => { timers++; return _si(...a); };

const holdCalls = [];
IN.setIntakeHoldDriver({ start: (tok, motion, info) => { holdCalls.push({ op: "start", id: tok.id, motion, info }); return { tok: tok.id }; }, stop: (hd, tok) => { holdCalls.push({ op: "stop", id: tok.id, hd }); } });

const nid = mkToken({ x: 100, y: 200, frag: false, name: "Nidhogg", w: 400, h: 380 });
const nidUuid = `Actor.${nid.actor.id}.Item.${"I".repeat(16)}`;
const A = mkToken({ x: 900, y: 400, name: "Frag A" }), B = mkToken({ x: 1100, y: 420, name: "Frag B" }), C = mkToken({ x: 1300, y: 380, name: "Frag C" });
const fA = mkFire(A), fB = mkFire(B), fC = mkFire(C);
run(0.5);
const loopSprites = (L) => [L.auraC, L.poolC, L.holder].flatMap((c) => c?.children ?? []).filter((s) => s instanceof Sprite);

// 1) no AE: no loop
ok("plain: no loop, no holder", !fA.intake && IN.liveIntakeLoops() === 0 && fA.lPulse === 0);

// 2) the AE starts it: 600 sprites, the top holder above the fragments in the show's space, the glow in the fire's front, the pool in its back, ramps in over 0.35 s
IN.warmIntakeTextures();   // the runtime does this on canvasReady
const texWarm = made.texture;
const aeA = addAE(A, inhaledAE(nidUuid));
step(1000 / 60);
const LA = fA.intake;
const texStart = made.texture;
ok("on: the rim is not scanned in the start frame", LA && LA.rimL === null && LA.rim.n === 0, String(LA?.rim?.n));
{
  const n0 = loopSprites(LA).length, m0 = made.sprite;
  let frames = 1;
  while (!LA.built && frames < 8) { step(1000 / 60); frames++; }
  ok("on: the sprites are built over the first frames (none in the busy start frame, then buildChunk a frame)", n0 === 4 && LA.built && frames === 1 + Math.ceil((IN.INTAKE_SPRITE_MAX - 5) / K.buildChunk) && LA.rimL === null, `${n0} ${frames} ${made.sprite - m0}`);
}
ok("on: the first loop makes no texture once warmed (the atlas: 8 x (48 + 24) strips + a pixel, made on canvasReady)", texStart === texWarm, `${texStart - texWarm}`);
const ADD = (s) => s.blendMode === 1, NORMAL = (s) => s.blendMode !== 1;
ok("on: a loop built from the AE", !!LA && IN.liveIntakeLoops() === 1 && LA.target === nid);
ok("on: 600 sprites: the lines and pixels in normal blend (the show's colour frame), the glows additive", !!LA && loopSprites(LA).length === 600 && [...LA.air, ...LA.out, ...LA.swirl, ...LA.sparks, ...LA.fray].every(NORMAL) && [LA.halo, LA.core, LA.pool, LA.foot, LA.aura].every(ADD));
{
  const ix = (c) => primary.children.indexOf(c);
  const top = Math.max(ix(nid.mesh), ...[fA, fB, fC].filter(Boolean).map((f) => (f.front?.parent === primary ? ix(f.front) : -1)));
  ok("on: the top holder right after the latest of the target's mesh and the fragment fronts (as the show's layer: above them)", LA.holder.parent === primary && ix(LA.holder) === top + 1, `holder ${ix(LA.holder)} top ${top} nid ${ix(nid.mesh)}`);
}
ok("on: the body glow rides the fragment's front container; the feet pool is first in its back container", LA.auraC.parent === fA.front && LA.poolC.parent === fA.back && fA.back.children[0] === LA.poolC);
ok("on: the hold acquired once, motion inhaleHold", holdCalls.length === 1 && holdCalls[0].op === "start" && holdCalls[0].id === nid.id && holdCalls[0].motion === "inhaleHold" && holdCalls[0].info?.fresh === false);
ok("on: starts faded out", LA.k < 0.1, String(LA.k));
step(1000 / 60);
ok("on: the rim scanned on the next frame (64 edge points)", LA.rimL !== null && LA.rim.n === 64, String(LA.rim.n));
run(0.2);
// the extras ride the look's own 0.5 s fade too (k = loop ramp 0.35 s x the look amount), so they never outshine it
ok("on: part way in after ~0.2 s (holderRampS 0.35 x the look's 0.5 s fade)", LA.k > 0.1 && LA.k < 0.6, String(LA.k));
run(0.4);
ok("on: fully in once both ramps are done", LA.k === 1, String(LA.k));
ok("on: the top holder in the show's space (0, 0, scale 1 / D)", LA.holder.position.x === 0 && LA.holder.position.y === 0 && near(LA.holder.scale.x, 1 / fA.D) && LA.D === fA.D);

// 3) steady: counts, places, no construction per frame, paleness breathing on the 0.01 grid without new matrices
{
  const m0 = { ...made };
  let maxVis = 0, minAir = 999, minOut = 999, maxOut = 0, minSwirl = 999, minSparks = 999, maxSparks = 0, minFray = 999, maxFray = 0, airOk = true, outOk = true, sparkOk = true, frayOk = true, glowOk = true;
  const brights = new Set(), mats = new Set();
  for (let i = 0; i < 300; i++) {
    step(1000 / 60);
    const vis = loopSprites(LA).filter((s) => s.visible);
    maxVis = Math.max(maxVis, vis.length);
    minAir = Math.min(minAir, LA.air.filter((s) => s.visible).length);
    const nOut = LA.out.filter((s) => s.visible).length; minOut = Math.min(minOut, nOut); maxOut = Math.max(maxOut, nOut);
    const nSp = LA.sparks.filter((s) => s.visible).length; minSparks = Math.min(minSparks, nSp); maxSparks = Math.max(maxSparks, nSp);
    minSwirl = Math.min(minSwirl, LA.swirl.filter((s) => s.visible).length);
    const nFr = LA.fray.filter((s) => s.visible).length; minFray = Math.min(minFray, nFr); maxFray = Math.max(maxFray, nFr);
    const g = LA.geo, E = fA.lEnd, s0 = fA.front.scale.x, D = fA.D;
    const mx = (fA.front.position.x + E.x * s0) * D, my = (fA.front.position.y + E.y * s0) * D;
    if (!near(g.mx, mx, 1e-6) || !near(g.my, my, 1e-6)) glowOk = false;
    const R = K.airR1 * g.kd + K.airInner * LA.kM + 2;
    for (const s of LA.air) if (s.visible && Math.hypot(s.position.x - g.mx, (s.position.y - g.my) / K.sq) > R) airOk = false;
    // the ejection stays by the fragment: every drawn piece within the outline's reach + ejectR1 x H (+ the push) of the body centre, never in the mouth
    const RR = LA.rim; let rimR = 0; for (let i = 0; i < RR.n; i++) rimR = Math.max(rimR, Math.hypot(RR.x[i] - g.fx, (RR.y[i] - g.fy) / K.ejectSqY));
    const pad = rimR + (K.ejectR1 + K.ejectPush) * g.bh + 3;
    for (const s of LA.out) if (s.visible && (Math.hypot(s.position.x - g.fx, (s.position.y - g.fy) / K.ejectSqY) > pad || Math.hypot(s.position.x - g.mx, s.position.y - g.my) < 3)) outOk = false;
    for (const s of LA.fray) if (s.visible) { let ok1 = false; for (let i = 0; i < RR.n; i++) if (RR.ok[i] && Math.hypot(s.position.x - RR.x[i], s.position.y - RR.y[i]) <= K.frayIn1 + 1.5) ok1 = true; if (!ok1) frayOk = false; }
    { const R = LA.rim; for (const s of LA.sparks) if (s.visible) { let dm = 1e9; for (let i = 0; i < R.n; i++) dm = Math.min(dm, Math.hypot(s.position.x - R.x[i], s.position.y - R.y[i])); if (dm > K.sparkOut * g.fk + 1.5) sparkOk = false; } }
    if (LA.halo.visible && (LA.halo.position.x !== g.mx || LA.halo.position.y !== g.my)) glowOk = false;
    if (LA.pool.visible && (LA.pool.position.x !== 0 || LA.pool.height >= LA.pool.width)) glowOk = false;
    if (LA.aura.visible && (LA.aura.position.x !== fA.sil.x + fA.sil.w / 2 || LA.aura.position.y !== fA.sil.y + fA.sil.h / 2)) glowOk = false;
    brights.add(fA._bright); mats.add(fA.filter.matrix);
  }
  ok("steady: at most 600 visible sprites, most of the air drawn", maxVis <= 600 && maxVis > 200, String(maxVis));
  ok("steady: the air always flowing (>= 150 of 280 lines), the ejection a steady stream (>= 120 of 220 lines, max - min <= 40), the rings drawn, the rim crackling, the edge fraying", minAir >= 150 && minOut >= 120 && maxOut - minOut <= 40 && maxOut <= 220 && minSwirl >= 20 && minSparks >= 4 && maxSparks <= 40 && minFray >= 1 && maxFray <= 28, `${minAir} ${minOut}..${maxOut} ${minSwirl} ${minSparks}..${maxSparks} ${minFray}..${maxFray}`);
  ok("steady: the air inside its spiral round the mouth (r1 x kD + 8 kM)", airOk);
  ok("steady: the ejection streaks by the fragment (within the pinwheel's reach of its body centre), none in the mouth", outOk);
  ok("steady: the fray just inside the facing rim", frayOk);
  ok("steady: the rim sparks on the fragment's rim (pushed out at most sparkOut x FK)", sparkOk && LA.rim.n === 64 && LA.rim.nf > 0, `${LA.rim.n} ${LA.rim.nf}`);
  { const ix = (s) => LA.holder.children.indexOf(s), hi = (a) => Math.max(...a.map(ix)), lo = (a) => Math.min(...a.map(ix));
    ok("steady: the ejection drawn ON TOP of the air and the rings (streaks, fray, sparks), under the core", lo(LA.out) > hi(LA.air) && lo(LA.out) > hi(LA.swirl) && lo(LA.fray) > hi(LA.out) && lo(LA.sparks) > hi(LA.fray) && ix(LA.core) > hi(LA.sparks)); }
  ok("steady: the mouth = the look's anchor in E px; halo on it, the feet pool flat at the feet, the glow on the body", glowOk);
  ok("steady: kM from the target's drawn box (400 px x D / 824.64)", near(LA.kM, Math.max(0.3, Math.min(3, (400 * fA.D) / K.kmDiv)), 1e-6), String(LA.kM));
  ok("steady: nothing constructed per frame (sprites, containers, textures, points)", made.sprite === m0.sprite && made.container === m0.container && made.texture === m0.texture && made.point === m0.point, JSON.stringify({ m0, made }));
  const bl = [...brights];
  ok("steady: paleness 0.5 breathes +/- (0.12 + 0.05 flicker) on the 0.01 grid", bl.length >= 12 && bl.every((b) => b >= 0.33 - 1e-9 && b <= 0.67 + 1e-9 && near(b * 100, Math.round(b * 100))), bl.join(","));
  ok("steady: one cached matrix per paleness step (no allocation after the first period)", mats.size === bl.length && fA._mats.size <= 64, `${mats.size} ${bl.length} ${fA._mats.size}`);
  ok("steady: the straight tether kept faint under the loop (tetherCore)", !!fA.tether?.visible && near(fA.tether.alpha, Math.min(0.55, K.tetherCore), 0.02), String(fA.tether?.alpha));
  ok("steady: the fire's wind / bake untouched by the loop", near(fA.lWind, -0.6) && fA.bakedL !== null);
  ok("steady: status reports the geometry", LA.status().air > 20 && LA.status().geo.kD > 0 && LA.status().sprites === 600);
}

// 4) a second fragment is independent; a third waits for a slot (MAX_LOOPS 2)
const aeB = addAE(B, inhaledAE(nidUuid));
run(0.6);
const LB = fB.intake;
ok("two: B has its own loop and holder", !!LB && LB !== LA && LB.holder !== LA.holder && IN.liveIntakeLoops() === 2);
ok("two: one hold for the shared target", holdCalls.filter((c) => c.op === "start").length === 1 && IN.intakeHolds()[0]?.n === 2);
ok("two: a different seed draws different streaks", LB.streaksP.air.r[3] !== LA.streaksP.air.r[3]);
const aeC = addAE(C, inhaledAE(nidUuid));
run(0.3);
ok("cap: the third keeps the plain drawn look (no loop)", fC.linger?.look === "drawn" && !fC.intake && IN.liveIntakeLoops() === 2);

// 5) the AE goes: the loop fades out over 0.25 s, then everything is destroyed; the waiting fragment takes the slot
{
  const kBefore = LA.k, spritesA = loopSprites(LA), holderA = LA.holder, auraA = LA.auraC, poolA = LA.poolC;
  delAE(A, aeA);
  step(1000 / 60);
  ok("off: the fire is plain at once (wind 0, tether gone, bright 0)", fA.linger === null && fA.lWind === 0 && fA.tether === null && fA._bright === 0);
  ok("off: the loop is released and fading, still drawn", fA.intake === LA && LA.released && LA.k < kBefore && LA.k > 0.5, String(LA.k));
  ok("off: B keeps its loop", fB.intake === LB && !LB.released && LB.k === 1);
  ok("off: the hold stays while B holds it", holdCalls.filter((c) => c.op === "stop").length === 0);
  run(0.27);
  ok("off: after 0.25 s the loop is gone", fA.intake === null && LA.dead);
  ok("off: all 600 sprites destroyed, the three containers out of the scene", spritesA.length === 600 && spritesA.every((s) => s.destroyed) && holderA.destroyed && auraA.destroyed && poolA.destroyed && !primary.children.includes(holderA) && !fA.front.children.includes(auraA) && !fA.back.children.includes(poolA));
  ok("off: the waiting fragment took the slot", !!fC.intake && IN.liveIntakeLoops() === 2);
}

// 6) the AE coming back during a fade: a new loop, ramping in again
{
  delAE(B, aeB); step(1000 / 60);
  const old = fB.intake;
  ok("again: B fading", old?.released === true);
  addAE(B, aeB); step(1000 / 60);
  ok("again: a fresh loop replaced the fading one", fB.intake && fB.intake !== old && old.dead && !fB.intake.released && fB.intake.k < 0.2);
  run(0.5);
}

// 7) the target token deleted: every loop on it goes at once, the hold stops; it comes back: loops again
{
  const holders = [fB.intake.holder, fC.intake.holder];
  killTok(nid);
  step(1000 / 60);
  ok("target gone: loops destroyed at once, holders out of primary", !fB.intake && !fC.intake && IN.liveIntakeLoops() === 0 && holders.every((h) => h.destroyed && !primary.children.includes(h)));
  ok("target gone: the hold stopped once", holdCalls.filter((c) => c.op === "stop").length === 1 && IN.intakeHolds().length === 0);
  ok("target gone: fragments still pale, upright", fB._bright === 0.5 && fB.lWind === 0);
  nid.destroyed = false; placeables.push(nid); primary.addChild(nid.mesh); fire("createToken", nid.document);
  run(0.5);
  ok("target back: loops again", !!fB.intake && !!fC.intake && IN.liveIntakeLoops() === 2);
}

// 8) a hidden fire hides its holder too; released while hidden, it still ends on time
{
  const L = fB.intake;
  B.mesh.visible = false; step(1000 / 60);
  ok("hidden: the holder hidden with the fire", L.holder.visible === false && fB.back.visible === false);
  delAE(B, aeB); run(0.3);
  ok("hidden: released off screen, destroyed after the fade", fB.intake === null && L.dead && L.holder === null);
  B.mesh.visible = true; run(0.1);
}

// 9) the fragment token deleted mid-loop: loop, holder, sprites gone with the fire
{
  const L = fC.intake, h = L.holder, sp = loopSprites(L);
  killTok(C); step(1000 / 60);
  ok("fragment gone: fire dropped, loop destroyed, holder out of primary", !T.fires.has(C.id) && L.dead && h.destroyed && !primary.children.includes(h) && sp.every((s) => s.destroyed));
  ok("fragment gone: no loop left, no hold left", IN.liveIntakeLoops() === 0 && IN.intakeHolds().length === 0);
}

// 10) F5 / late joiner: a fire first built with the AE already on shows the look at once, extras ramp in 0.2 s
{
  const D = mkToken({ x: 1500, y: 400, name: "Frag D" });
  addAE(D, inhaledAE(nidUuid));
  const fD = mkFire(D);
  step(1000 / 60);
  ok("F5: look at once, a loop with the fresh ramp", fD.lAmt === 1 && !!fD.intake && fD.intake.rampS === K.freshRampS && holdCalls.at(-1).info?.fresh === true);
  run(0.22);
  ok("F5: extras fully in after 0.2 s", fD.intake.k === 1);
}

// 11) a scene tear-down: every fire and loop dropped, nothing left in primary
{
  const L = [...T.fires.values()].map((f) => f.intake).filter(Boolean);
  fire("canvasTearDown");
  ok("tear-down: all loops destroyed, no holder left", L.length === 1 && L.every((l) => l.dead) && IN.liveIntakeLoops() === 0 && !primary.children.some((c) => /fud-soul-intake/.test(c.name ?? "")));
  ok("tear-down: no hold left", IN.intakeHolds().length === 0);
}

ok("no 'threw' warning in any frame", threw === 0, String(threw));
ok("no hook registered by the loop (all at boot)", hookCalls === hooksAfterInit);
ok("no timer made by the loop", timers === 0, String(timers));
globalThis.setTimeout = _st; globalThis.setInterval = _si;

// ── cost: one steady drawn fire per frame, with the loop vs without (the loop's numbers off), 1000 frames @60 ──
{
  const P = mkToken({ x: 1700, y: 400, name: "Frag P" }), Q = mkToken({ x: 1900, y: 400, name: "Frag Q" });
  const fP = mkFire(P), fQ = mkFire(Q);
  addAE(P, inhaledAE(nidUuid));
  const noLoop = inhaledAE(nidUuid); addAE(Q, noLoop);
  run(7);
  const qLoop = fQ.intake; if (qLoop) { qLoop.destroy(); fQ.intake = null; }
  const blockQ = IN.IntakeLoop.canStart; let blocked = false;
  const time = (f, n = 1000) => {
    const kept = []; for (const [id, g] of T.fires) if (g !== f) { T.fires.delete(id); kept.push([id, g]); }
    const a = []; for (let i = 0; i < n; i++) { clockMs += 1000 / 60; const t0 = performance.now(); T.frame(true); a.push(performance.now() - t0); }
    for (const [id, g] of kept) T.fires.set(id, g);
    a.sort((x, y) => x - y); return { avg: a.reduce((s, v) => s + v, 0) / n, p50: a[Math.floor(n / 2)], p95: a[Math.floor(n * 0.95)], max: a[n - 1] };
  };
  IN.IntakeLoop.canStart = () => { if (!blocked) return blockQ(); return false; };
  blocked = true;   // Q stays loop-less (the plain drawn look) for the comparison
  time(fP, 300); time(fQ, 300);
  const withLoop = time(fP), without = time(fQ);
  IN.IntakeLoop.canStart = blockQ;
  const f = (r) => `avg ${r.avg.toFixed(3)} / p50 ${r.p50.toFixed(3)} / p95 ${r.p95.toFixed(3)} / max ${r.max.toFixed(3)} ms`;
  console.log(`  steady drawn fire frame (1000 @60): with loop ${f(withLoop)} | without ${f(without)} | added p50 ${(withLoop.p50 - without.p50).toFixed(3)} ms`);
  ok("cost: the loop adds under 0.25 ms per frame (median, stubbed sprites)", !!fP.intake && !fQ.intake && withLoop.p50 - without.p50 < 0.25, `${(withLoop.p50 - without.p50).toFixed(3)}`);
  if (PERF) console.log(`  loop status: ${JSON.stringify(fP.intake.status())}`);
}

// the boot path (initSoulFx runs on "ready", after the first canvasReady) warms the TilingSprite program too: unwarmed, the
// tether's first draw linked it inside the hand-back frame (10.7 ms generateProgram, the one 33 ms frame; 2026-12-06)
{
  let rtSrc = "";
  try { rtSrc = (await import("node:fs")).readFileSync(new URL(RUNTIME, import.meta.url), "utf8"); } catch { rtSrc = ""; }
  const boot = rtSrc.split("\n").find((l) => /^\s*if \(canvas\?\.ready\)/.test(l)) ?? "";
  ok("boot: an already-ready canvas warms the tiling shader and the intake textures", /warmTilingShader\(\)/.test(boot) && /warmIntake\(\)/.test(boot), boot.trim());
  ok("boot: canvasReady still warms both", /Hooks\.on\("canvasReady"[^\n]*warmTilingShader\(\)[^\n]*warmIntake\(\)/.test(rtSrc));
}

console.warn = _warn;
console.log(`soul-fx-intake: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
