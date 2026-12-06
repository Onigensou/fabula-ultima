// ============================================================================
// Soul FX — the INTAKE loop: the sustained "being drawn" extras (the Wailing Inhale
// linger) on a fragment whose AE asks for a look with intake numbers
// (soul-fx-linger.js LINGER_LOOKS.drawn.intake, read by readLingerLook / readIntake).
//
// Owned by the runtime's FragmentFire (soul-fx-runtime.js): built in its step once the
// look's target and mouth anchor (`lEnd`, the AE's static `at`) are known, updated every
// visible display frame, released when the AE goes (fades out over fadeOutS), destroyed
// with the fire, when the target token goes, or when the scene is torn down.
//
// Look pass 3 (2026-12-06, the user's verdict on look gate 2): the one-shot Wailing Inhale
// show's GATHERING simply goes on, and the inhaled fragment visibly feeds it:
//   mouth     the show's own air (wailing-inhale.inner.js placeAir + its vortex): 40 streaks
//             spiralling into his open mouth round a fan facing the fragment, 3 small rings of
//             dots turning at the mouth, the mouth's soft halo. Same formulas, same numbers, the
//             same 1 px soul-green lines (a half-alpha row under each), faded the show's way (whole
//             pixels dropped by an ordered dither, never a translucent line), so the hand-over from
//             the show's last frame has no change of style. His jaw is held OPEN meanwhile (the hold
//             seam below; inhaleHold takes the show's kept gape over in place).
//   fragment  the EJECTION as a PINWHEEL (look 7; the user's verdict on look 6: the leaving streaks came in waves and
//             had no shape, unlike the clear spiral at his mouth). The air's own streak (1 px dithered line pairs, soul
//             green, a hot head on some, the tail fading by segment) is born just inside the fragment's outline, ALL ROUND
//             it (head to feet, even by arc length, crevices skipped), and curls outward on its own spiral about the body
//             centre: face-on (the screen plane, y a little squashed), the radius growing while the angle turns the SAME
//             way for every streak, the air's spin way (the show's ROT). It fades out about a body height off the
//             outline, a ragged edge. CONSTANT FLOW: every streak on its own clock, births an even stream (no burst on
//             the pull, no gap), neighbours at different ages (no rings, no bands). The rim crackles white (stronger on
//             the pull) and the edge facing him frays (dark pixels eating into it). Nothing heads into the mouth: a path
//             nearing it is cut short. A soft glow over the
//             body, a modest pool + ring at its feet; its paleness breathes and flickers (the runtime
//             adds brightPulse() to the mesh lift).
//
// Space: the air and the shedding are drawn in the show's own tile space (E px =
// world px x D, the camera's rest scale): the top holder sits at 0, 0 with scale 1 / D, so
// the show's numbers (radii in E px, x kM the dragon's drawn scale) carry over verbatim.
// The pool / ring / glow ride the fragment's own fire containers (its local effect px).
//
// Cost: INTAKE_SPRITE_MAX GPU sprites a loop, made once, from one tiny NEAREST atlas (dithered 1 px
// line strips at 8 densities, their half-density under row; a single pixel), a ring and the
// runtime's radial glow texture; the strip frames are made once with the atlas. No raster job, no pixelfx painter, nothing in the draw queue, no allocation per frame
// (typed arrays, positional arguments, preallocated scratch). At most MAX_LOOPS loops at once.
//
// STEP-3 SEAM: the target's held rig pose. A loop acquires a hold on its target when it
// is built and releases it when it is released or destroyed; holds are ref-counted per
// target token, and setIntakeHoldDriver({ start, stop }) receives the first acquire / last
// release (creature-rig/rig-intake-hold.js sets it at boot).
//
// Pure parts (layouts, timing, hold bookkeeping) are exported for Node tests.
// ============================================================================

/** The look's fixed shape numbers. Air / swirl / shedding in E px (the show's), the rest in the fire's local px. */
export const INTAKE_K = Object.freeze({
  // the air: the show's placeAir (AN 40, airR 120..320 x kD, a fan of +/- 2.1 rad round the fragment's side, a spin
  // of 1.6..3 rad, 8 points 0.022 apart, a streak's segment n at alpha env x (1 - 0.12 n); 25 % have a hot head)
  airN: 40, airPts: 8, airLag: 0.022, airR0: 120, airR1: 320, airRate0: 0.6, airRate1: 0.95, airFan: 2.1, airW0: 1.6, airW1: 3.0,
  airHot: 0.25, airHotSegs: 3, airInner: 8, airSegFade: 0.12, sq: 0.55, rcMock: 284.0, kdMin: 0.4, kdMax: 4,
  // the rings at the mouth: the show's vortex (SWIRL_RINGS), 3 arms of 9 dots 0.085 rad apart (here 3 lines an arm)
  swirlArms: 3, swirlDots: 9, swirlStep: 0.085, swirlSegs: 3, swirlGain: 1.6,
  // the mouth's halo + its inner glow (the show's halo 40 kM x 0.5 x mouthK 0.9, held glow 22 kM x 0.32)
  haloR: 40, haloA: 0.45, coreR: 22, coreA: 0.29, haloBreath: 0.12, haloHz: 1.1,
  // the frame geometry's outflow numbers (the source O half way from the body centre to the chest, its direction bent
  // straight up as the mouth gets closer than outUpNear, its reach)
  outReachK: 0.85, outReachMin: 70, outReachMax: 170, outUpNear: 140, outFrom: 0.5,
  // the rim (look 5): rimN points on the outline with outward normals; a crevice (the normal runs back into the body within
  // shedOpen px: between the legs, under the chin) is never picked; a point FACES him when f > shedFace. A weighted pick keeps a
  // point with weight B + (1 - B) x max(0, f) (sparks rimBack: mostly his side)
  shedOpen: 10, shedFace: -0.15, rimBack: 0.12, rimN: 64, rimWin: 2,
  // the EJECTION (look 7): a face-on PINWHEEL round the fragment's body. ejectN streaks of ejectPts points ejectLag apart in
  // u (the head first; a point not yet born sits at the start, so a streak grows out of the body). CONSTANT FLOW: streak j
  // lives once per ejectCycle s at phase j / ejectN (a life lasts ejectLive0..1 of it), so the births are an even stream and
  // the number drawn is flat (nothing rides the pull). Life k (cycle x ejectN + j: the birth order) leaves from the open rim
  // point at arc fraction frac(k x the golden ratio): all round the outline, neighbours at different ages. Its path starts
  // ejectInset x FK inside that point; about the body centre (y squashed ejectSqY) its radius grows r0 -> r0 + Rr u^ejectRp
  // (Rr = ejectR0..1 x the body height H: fading out about a body height off, a ragged edge) while its angle turns the air's
  // spin way (rot, the same for every streak) at a CONSTANT PITCH: a = a0 + rot x tan(pitch) x ln(r / r0), pitch ejectPitch0..1
  // degrees off the radial (a log spiral: look round 1's 0.55..0.85 turns at a growing pitch, ~80 deg out there, read as rings
  // round her at 1x, not a spiral; this reads as a pinwheel, ~0.3..0.5 of a turn a life), pushed off along its normal by
  // ejectPush x H (1 - (1 - u)^3). Caps (the path cut short in u, checked at ejectCapN points, cached): never
  // nearer the mouth than (1 - ejectNear) x min(its rim point's, the body centre's) distance to it; never higher than
  // ejectUpRoom x H over the head (the HP number). Envelope in over ejectIn, whole until ejectHold, then dithering away;
  // segment n at env x (1 - ejectSegFade n), a hot head (ejectHotSegs pale segments) on ejectHot of them: the air's colours
  ejectN: 44, ejectPts: 6, ejectLag: 0.05, ejectSegFade: 0.12, ejectHot: 0.45, ejectHotSegs: 2, ejectCycle: 1.35, ejectLive0: 0.88, ejectLive1: 1,
  ejectR0: 0.8, ejectR1: 1.25, ejectPitch0: 60, ejectPitch1: 68, ejectRp: 1.1, ejectSqY: 0.85, ejectPush: 0.12,
  ejectInset: 4, ejectNear: 0.6, ejectUpRoom: 0.6, ejectIn: 0.12, ejectHold: 0.6, ejectCapN: 24, ejectMinU: 0.15,
  //   sparks   sparkN pixels crackling on the whole rim (re-rolled sparkHz), sparkOn + sparkPull at the pull
  //   fray     frayN dark pixels (half 2 x 2) just inside the facing rim (frayIn0..1 px in), flickering at frayHz: the edge being eaten
  sparkN: 40, sparkHz: 12, sparkOn: 0.35, sparkPull: 0.45, sparkOut: 2, sparkWhite: 0.7,
  frayN: 28, frayHz: 8, frayOn: 0.45, frayPull: 0.35, frayIn0: 1, frayIn1: 3,
  // the fragment (its local px): the feet pool + an expanding ring each pull, a glow over the body
  poolR: 54, poolSq: 0.32, poolA: 0.32, poolPulse: 0.25, poolW: 0.25,
  footR0: 24, footR1: 72, footRunS: 0.75, footA: 0.55,
  auraA: 0.22, auraPulse: 0.12, auraFlick: 0.08, auraRx: 0.75, auraRy: 0.6,
  flickerAmp: 0.05, flickerHz: 14,
  kmDiv: 824.64,                                // kM = the target box's drawn width x D / (the show's ART.w 859 x 0.96)
  kmDefault: 0.75, fkH: 170,
  freshRampS: 0.2,                              // a loop found on a fire's first read (an F5) ramps this fast
  tetherCore: 0.45,                             // the runtime's straight tether, kept faint under the loop (which fragment, at a glance)
  interior: 48, minAlpha: 0.01,
  ditherLevels: 8, ditherMaxLen: 48,            // a line's alpha -> 1 of 8 pixel densities (the show's ordered dither); strips up to 48 px
  buildChunk: 120,                              // line / pixel sprites built a frame while the loop starts (none in its start frame, then 5 frames for 595)
});
/** The show's vortex rings: [radius (x kM), spin (rad/s, x the spin side), alpha]. */
export const SWIRL_RINGS = Object.freeze([Object.freeze([16, 3.1, 0.7]), Object.freeze([27, -2.3, 0.55]), Object.freeze([40, 1.7, 0.45])]);

/** Sprites a loop owns (all made at once, hidden until used). */
export const INTAKE_SPRITES = Object.freeze({
  air: INTAKE_K.airN * (INTAKE_K.airPts - 1), swirl: SWIRL_RINGS.length * INTAKE_K.swirlArms * INTAKE_K.swirlSegs,
  out: INTAKE_K.ejectN * (INTAKE_K.ejectPts - 1), sparks: INTAKE_K.sparkN, fray: INTAKE_K.frayN, glows: 5,
});
export const INTAKE_SPRITE_MAX = Object.values(INTAKE_SPRITES).reduce((a, b) => a + b, 0);
/** At most this many loops at once (another inhaled fragment keeps the plain `drawn` look until one ends). */
export const MAX_LOOPS = 2;

/** The soul-fire ramp, hot first, 0xRRGGBB (soul-fx-lib.js FH: FH[0] white .. FH[8]); the show's AIR = FH[3], AIR_HI = FH[1]. */
export const FH_RGB = Object.freeze([0xffffff, 0xdcffd2, 0xa6ff9c, 0x5dff6e, 0x3cd66c, 0x22a86c, 0x178066, 0x11524a, 0x0c2c28]);
const COL = Object.freeze({
  air: FH_RGB[3], airHi: FH_RGB[1], glow: 0x79ef91 /* the show's GLOW */, core: FH_RGB[1], pool: 0x5dff6e, foot: 0xa6ff9c, aura: 0xa6ff9c,
  // the ejection: the air's own colours (soul green, a pale hot head); the rim sparks white / pale; the fray the soul fire's darkest teal
  shedHi: FH_RGB[0], bead: FH_RGB[1], fray: FH_RGB[7],
});
export const INTAKE_COLOURS = COL;
/** The ring texture's radius as a fraction of its half size (a ring sprite of radius r is 2r / RING_AT wide). */
export const RING_AT = 0.8;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const mod = (v, m) => ((v % m) + m) % m;
const frac = (v) => v - Math.floor(v);
const outCubic = (u) => 1 - (1 - u) ** 3;
/** A stateless integer hash -> [0, 1) (seeded per fragment: every client and every recording draws the same streaks). */
export function hash01(a, b) {
  let x = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
/** A string -> 32-bit seed (FNV-1a). */
export function seedOf(s) {
  let h = 2166136261;
  for (const ch of String(s ?? "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
/** A small seeded generator (the same id draws the same streaks on every client and in a recorded clip). */
export function rngFor(seed) {
  let a = seedOf(seed) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
/** 0xRRGGBB a -> b by k. */
export function mixRGB(a, b, k) {
  const q = clamp01(k), r = (a >> 16) & 255, g = (a >> 8) & 255, bl = a & 255;
  return (Math.round(r + (((b >> 16) & 255) - r) * q) << 16) | (Math.round(g + (((b >> 8) & 255) - g) * q) << 8) | Math.round(bl + ((b & 255) - bl) * q);
}

/* ── Timing ─────────────────────────────────────────────────────────────── */

/** The loop's strength at `now` (ms): in over rampS from t0; once released (tRel), the in-amount freezes and fades out over fadeS. */
export function loopAmount(now, t0, rampS, tRel, fadeS) {
  const tIn = tRel == null ? now : Math.min(now, tRel);
  const a = rampS > 0 ? clamp01((tIn - t0) / (rampS * 1000)) : 1;
  if (tRel == null) return a;
  return fadeS > 0 ? a * (1 - clamp01((now - tRel) / (fadeS * 1000))) : 0;
}
/** A pulse of width w (s) peaking as a pull starts (t mod P = 0): the feet pool and the body glow. */
export function rimPulse(t, P, w = INTAKE_K.poolW) { const tm = mod(t, P), d = Math.min(tm, P - tm); return Math.exp(-((d / w) ** 2)); }
/** The paleness breathing: +/- amp at the pull period (palest as a pull leaves), plus a stepped flicker of +/- flick at flickerHz. */
export function brightPulse(t, P, amp, flick = 0) {
  const b = amp * Math.cos((2 * Math.PI * mod(t, P)) / P);
  return flick ? b + flick * (hash01(0x51f7, Math.floor(t * INTAKE_K.flickerHz)) * 2 - 1) : b;
}
/** The ring expanding from the fragment's feet as a pull starts: radius footR0 -> footR1 over footRunS. Writes out.r; returns its alpha. */
export function footRing(t, P, out) {
  const K = INTAKE_K, q = mod(t, P) / K.footRunS;
  if (q >= 1) { out.r = K.footR1; return 0; }
  out.r = K.footR0 + (K.footR1 - K.footR0) * (1 - (1 - q) * (1 - q));
  return K.footA * (1 - q) ** 1.2 * smooth(q / 0.08);
}

/* ── The geometry of one frame (E px) ───────────────────────────────────── */

export function makeGeo() { return { mx: 0, my: 0, fx: 0, fy: 0, ac: 0, rc: 1, kd: 1, rot: 1, fk: 1, bh: 140, ox: 0, oy: 0, dist: 0, dx: 0, dy: -1, reach: 70 }; }
/**
 * The frame's anchors: the mouth M, the fragment's body centre F, the outflow's source O (half way from the body centre to
 * the chest) and its direction (dx, dy, unit: toward the mouth, bent straight up as the mouth gets closer than outUpNear),
 * the show's fan angle Ac (mouth -> fragment, floor-squashed), its distance scale kD, the spin side rot (the show's ROT:
 * +1 when the mouth is left of the fragment), the outflow's reach, the fragment scale FK and its body height bh. Writes g; returns it.
 */
export function frameGeo(g, mx, my, fx, fy, cx, cy, bodyH) {
  const K = INTAKE_K, sq = K.sq;
  g.mx = mx; g.my = my; g.fx = fx; g.fy = fy;
  g.ac = Math.atan2((fy - my) / sq, fx - mx);
  g.rc = Math.hypot(fx - mx, (fy - my) / sq) || 1;
  g.kd = clamp(g.rc / K.rcMock, K.kdMin, K.kdMax);
  g.rot = mx < fx ? 1 : -1;
  g.fk = clamp(bodyH / K.fkH, 0.7, 1.8); g.bh = bodyH > 0 ? bodyH : K.fkH;
  const ox = fx + (cx - fx) * K.outFrom, oy = fy + (cy - fy) * K.outFrom;
  g.ox = ox; g.oy = oy;
  const vx = mx - ox, vy = my - oy, dist = Math.hypot(vx, vy);
  g.dist = dist;
  const w = smooth(dist / K.outUpNear);
  const dx = dist > 1e-6 ? (vx / dist) * w : 0, dy = dist > 1e-6 ? (vy / dist) * w - (1 - w) : -1;
  const dl = Math.hypot(dx, dy) || 1;
  g.dx = dx / dl; g.dy = dy / dl;
  g.reach = clamp(dist * K.outReachK, K.outReachMin, K.outReachMax);
  return g;
}

/** Per-streak numbers, drawn once per loop from its seed: the show's AIRS (a0, r, rate, phase, spin, hot), and the ejection's (phase j / n: an even stream; hot). */
export function makeStreaks(rng) {
  const K = INTAKE_K, f32 = (n) => new Float32Array(n);
  const A = { n: K.airN, a0: f32(K.airN), r: f32(K.airN), rate: f32(K.airN), ph: f32(K.airN), w: f32(K.airN), hot: new Uint8Array(K.airN) };
  for (let j = 0; j < A.n; j++) {
    A.a0[j] = (rng() * 2 - 1) * K.airFan; A.r[j] = K.airR0 + (K.airR1 - K.airR0) * rng(); A.rate[j] = K.airRate0 + (K.airRate1 - K.airRate0) * rng();
    A.ph[j] = j / A.n; A.w[j] = K.airW0 + (K.airW1 - K.airW0) * rng(); A.hot[j] = rng() < K.airHot ? 1 : 0;
  }
  const O = { n: K.ejectN, ph: new Float64Array(K.ejectN), hot: new Uint8Array(K.ejectN) };
  for (let j = 0; j < O.n; j++) { O.ph[j] = j / O.n; O.hot[j] = rng() < K.ejectHot ? 1 : 0; }
  return { air: A, out: O };
}

/** An air streak's envelope at t (sin(pi u)). */
export function envOf(A, j, t) { return Math.sin(Math.PI * frac(t * A.rate[j] + A.ph[j])); }
/**
 * Air streak j at t: its 8 points (pts[0..15], x / y, the head first) and its envelope (returned): the show's placeAir,
 * point n at v = u - 0.022 n, radius r x kD x (1 - v)^1.5 + 8 kM, angle Ac + a0 + rot x w x v^2, floor-squashed.
 */
export function airStreak(A, j, t, g, kM, pts) {
  const K = INTAKE_K, u = frac(t * A.rate[j] + A.ph[j]), R = A.r[j] * g.kd, a0 = g.ac + A.a0[j], w = g.rot * A.w[j], inner = K.airInner * kM;
  for (let n = 0; n < K.airPts; n++) {
    const v = clamp01(u - n * K.airLag), rad = R * (1 - v) ** 1.5 + inner, a = a0 + w * v * v;
    pts[2 * n] = g.mx + Math.cos(a) * rad; pts[2 * n + 1] = g.my + Math.sin(a) * rad * K.sq;
  }
  return Math.sin(Math.PI * u);
}

/* ── The ejection: the fragment's soul flying off its outline, the air in reverse ── */

/**
 * Up to n points ON a placed silhouette's edge (a mask pixel with a 4-neighbour outside), evenly picked along the scan,
 * each with its outward normal (away from the mask mass in a (2 win + 1)^2 window) and whether it is open (its normal
 * clears the body for shedOpen px; 0 = a crevice), in its local px. Made once a loop.
 */
export function rimPoints(sil, n = INTAKE_K.rimN, win = INTAKE_K.rimWin) {
  const R = { x: new Float32Array(n), y: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), open: new Uint8Array(n), n: 0 };
  if (!sil || typeof sil.in !== "function" || !(sil.w > 0) || !(sil.h > 0)) return R;
  const W = sil.w, H = sil.h, M = sil.mask instanceof Uint8Array && sil.mask.length === W * H ? sil.mask : null;
  const inside = M ? (X, Y) => X >= 0 && Y >= 0 && X < W && Y < H && M[Y * W + X] === 1 : (X, Y) => sil.in(X, Y);   // the mask itself when it has one (the scan runs once a loop, ~10k px)
  const edge = (X, Y) => inside(X, Y) && (!inside(X - 1, Y) || !inside(X + 1, Y) || !inside(X, Y - 1) || !inside(X, Y + 1));
  let total = 0;
  for (let Y = 0; Y < sil.h; Y++) for (let X = 0; X < sil.w; X++) if (edge(X, Y)) total++;
  if (!total) return R;
  const step = total / n;
  let idx = 0, k = 0, next = step / 2;
  for (let Y = 0; Y < sil.h && k < n; Y++) for (let X = 0; X < sil.w && k < n; X++) {
    if (!edge(X, Y)) continue;
    if (idx >= next) {
      let sx = 0, sy = 0;
      for (let b = -win; b <= win; b++) for (let a = -win; a <= win; a++) if (inside(X + a, Y + b)) { sx -= a; sy -= b; }
      const l = Math.hypot(sx, sy);
      R.x[k] = sil.x + X; R.y[k] = sil.y + Y; R.nx[k] = l > 1e-6 ? sx / l : 0; R.ny[k] = l > 1e-6 ? sy / l : -1;
      let open = 1;   // a crevice when the normal runs back into the body within shedOpen px
      for (let r = 2; r <= INTAKE_K.shedOpen && open; r++) if (inside(Math.round(X + R.nx[k] * r), Math.round(Y + R.ny[k] * r))) open = 0;
      R.open[k] = open;
      k++; next += step;
    }
    idx++;
  }
  R.n = k;
  return R;
}
/** The rim in E px for one frame: positions, normals, how much each faces the mouth (f, -1..1), which do (ok). Made once a loop (typed arrays). */
export function makeRimFrame(n = INTAKE_K.rimN, seed = 0) {
  return { x: new Float32Array(n), y: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), f: new Float32Array(n), d: new Float32Array(n), open: new Uint8Array(n).fill(1), ok: new Uint8Array(n), n: 0, nf: 0, no: 0, top: 0, seed };
}
/** Each rim point's facing f (outward normal . the unit way to the mouth) and distance d to the mouth; ok = f > shedFace on an open point; also the open count no and the outline's top. Returns how many face him. */
export function rimFacing(rim, g) {
  let nf = 0, no = 0, top = Infinity;
  for (let i = 0; i < rim.n; i++) {
    if (rim.open[i] === 1) no++;
    if (rim.y[i] < top) top = rim.y[i];
    const vx = g.mx - rim.x[i], vy = g.my - rim.y[i], l = Math.sqrt(vx * vx + vy * vy), f = l > 1e-6 ? (rim.nx[i] * vx + rim.ny[i] * vy) / l : 1;
    rim.f[i] = f; rim.d[i] = l;
    const ok = f > INTAKE_K.shedFace && rim.open[i] === 1;
    rim.ok[i] = ok ? 1 : 0; if (ok) nf++;
  }
  rim.nf = nf; rim.no = no; rim.top = rim.n > 0 ? top : 0;
  return nf;
}
/** A FACING rim point for `key` (a clump's pull, a fray pixel's tick): hashed over the whole rim, re-drawn (up to 8 times) until it faces the mouth (then the next facing point along the scan), so the pick holds while that point keeps facing him. -1 = no rim. */
export function rimPick(rim, salt, key) {
  if (rim.n <= 0) return -1;
  let i = 0;
  for (let r = 0; r < 8; r++) { i = Math.min(rim.n - 1, Math.floor(hash01(rim.seed + salt + r * 131, key) * rim.n)); if (rim.ok[i]) return i; }
  for (let s = 1; s < rim.n; s++) { const j = (i + s) % rim.n; if (rim.ok[j]) return j; }   // none drawn: the next facing point along the scan
  return i;
}
/** A rim point ANYWHERE on the outline for `key` (open points only), the facing side favoured: a draw is kept with weight B + (1 - B) x max(0, f) (up to 6 draws, then the next open point along the scan). -1 = no rim. */
export function rimPickW(rim, salt, key, B = INTAKE_K.rimBack) {
  if (rim.n <= 0) return -1;
  let i = 0;
  for (let r = 0; r < 6; r++) {
    i = Math.min(rim.n - 1, Math.floor(hash01(rim.seed + salt + r * 131, key) * rim.n));
    const f = rim.f[i];
    if (rim.open[i] && hash01(rim.seed + salt + 977 + r * 131, key) < B + (1 - B) * (f > 0 ? f : 0)) return i;
  }
  for (let s = 0; s < rim.n; s++) { const j = (i + s) % rim.n; if (rim.open[j]) return j; }   // none kept: the next open point along the scan
  return i;
}
/** The open rim point at arc fraction q (0..1) of the open outline (rim points are even by arc length; crevices skipped). -1 = none. */
export function rimNthOpen(rim, q) {
  const no = rim.no | 0;
  if (rim.n <= 0 || no <= 0) return -1;
  let k = Math.min(no - 1, Math.floor(frac(q) * no));
  for (let i = 0; i < rim.n; i++) if (rim.open[i] === 1 && k-- === 0) return i;
  return -1;
}
export const GOLDEN = 0.6180339887498949;
/**
 * Ejection streak j's life at t: once per ejectCycle s at its own phase (j / n), lasting ejectLive0..1 of the cycle. The
 * pull plays no part: the births are an even stream. Writes out.id (the life's key, its birth order: cycle x n + j);
 * returns its u (0..1), or -1 between lives.
 */
export function ejectLife(O, j, t, seed, out) {
  const K = INTAKE_K, cy = K.ejectCycle, sh = t - O.ph[j] * cy, cyc = Math.floor(sh / cy), s = sh - cyc * cy, id = cyc * O.n + j;
  const tr = cy * (K.ejectLive0 + (K.ejectLive1 - K.ejectLive0) * hash01(seed + 52, id));
  out.id = id;
  return s < tr ? s / tr : -1;
}
/** The ejection's envelope at u: in over ejectIn, whole until ejectHold, then dithering away to 0 at its end. */
export function ejectEnv(u) { const K = INTAKE_K; return u <= 0 || u >= 1 ? 0 : smooth(u / K.ejectIn) * (1 - smooth((u - K.ejectHold) / (1 - K.ejectHold))); }
/** A path's point at path parameter v (0..1, not cut). Writes out.{x, y}. */
function spiralAt(p, v, out) {
  const K = INTAKE_K, r = p.r0 + p.rr * v ** K.ejectRp, a = p.a0 + p.w * Math.log(r / p.r0), q = 1 - v, push = p.pb * (1 - q * q * q);
  out.x = p.cx + Math.cos(a) * r + p.nx * push; out.y = p.cy + Math.sin(a) * r * K.ejectSqY + p.ny * push;
  return out;
}
/**
 * The spiral path of one life from rim point i (E px): its start S0 = the rim point ejectInset x FK inside the body; about
 * the body centre C (g.fx, g.fy; y squashed ejectSqY) S0 sits at radius r0 (>= 4), angle a0; the radius grows by rr = q x H,
 * the angle turns the air's spin way at a constant pitch (pitch degrees off the radial: a = a0 + w ln(r / r0), w = rot x
 * tan(pitch)), pushed off along the normal by pb. The caps cut it short: um is
 * the last path parameter kept (never nearer the mouth than (1 - ejectNear) x min(the rim point's, C's) distance to it;
 * never above the head by more than ejectUpRoom x H). Writes out.{cx, cy, r0, a0, rr, w, nx, ny, pb, um, sx, sy}; returns it.
 */
export function ejectPath(rim, i, g, q, pitch, out) {
  const K = INTAKE_K, H = g.bh, nx = rim.nx[i], ny = rim.ny[i], ins = K.ejectInset * g.fk;
  const sx = rim.x[i] - nx * ins, sy = rim.y[i] - ny * ins, ex = sx - g.fx, ey = (sy - g.fy) / K.ejectSqY;
  out.cx = g.fx; out.cy = g.fy; out.r0 = Math.max(4, Math.sqrt(ex * ex + ey * ey)); out.a0 = Math.atan2(ey, ex);
  out.rr = q * H; out.w = g.rot * Math.tan((pitch * Math.PI) / 180); out.nx = nx; out.ny = ny; out.pb = K.ejectPush * H; out.sx = sx; out.sy = sy; out.um = 1;
  const dM = Math.min(Math.hypot(g.mx - rim.x[i], g.my - rim.y[i]), Math.hypot(g.mx - g.fx, g.my - g.fy)), clr = (1 - K.ejectNear) * dM;
  const yTop = (rim.n > 0 ? rim.top : g.fy - H / 2) - K.ejectUpRoom * H, N = K.ejectCapN, pt = _capPt;
  for (let k = 1; k <= N; k++) {
    spiralAt(out, k / N, pt);
    if (Math.hypot(pt.x - g.mx, pt.y - g.my) < clr || pt.y < yTop) { out.um = (k - 1) / N; break; }
  }
  return out;
}
const _capPt = { x: 0, y: 0 };
/** A path's point at u (0..1 of the life; the cut path: v = u x um). Writes out.{x, y}. */
export function ejectAt(p, u, out) { return spiralAt(p, (u <= 0 ? 0 : u >= 1 ? 1 : u) * p.um, out); }
/**
 * Ejection streak j at t: its ejectPts points (the head first, ejectLag apart in u; points not yet born sit at the start, so
 * a streak grows out of the body) on this life's spiral (the open rim point at arc fraction frac(id x golden + a seed offset),
 * reach ejectR0..1 x H and pitch ejectPitch0..1 hashed per life; the path cached per life in C, so a streak that has left does
 * not follow the body). Writes tmp.u; returns its envelope, 0 between lives, for a life the caps cut under ejectMinU, or
 * without a rim.
 */
const mkPath = () => ({ cx: 0, cy: 0, r0: 0, a0: 0, rr: 0, w: 0, nx: 0, ny: 0, pb: 0, um: 0, sx: 0, sy: 0, i: -1 });
export function makeEjectCache(n = INTAKE_K.ejectN) { return { id: new Float64Array(n).fill(NaN), p: Array.from({ length: n }, mkPath) }; }
export function ejectStreak(O, j, t, g, rim, pts, tmp, C = null) {
  const K = INTAKE_K, seed = rim.seed, u = ejectLife(O, j, t, seed, tmp);
  if (u < 0 || rim.n <= 0) return 0;
  const id = tmp.id;
  const p = C ? C.p[j] : (tmp.path ??= mkPath());
  if (!C || C.id[j] !== id) {
    const i = rimNthOpen(rim, id * GOLDEN + hash01(seed + 50, 0));
    if (i < 0) return 0;
    const q = K.ejectR0 + (K.ejectR1 - K.ejectR0) * hash01(seed + 53, id), pi = K.ejectPitch0 + (K.ejectPitch1 - K.ejectPitch0) * hash01(seed + 54, id);
    ejectPath(rim, i, g, q, pi, p);
    p.i = i;
    if (C) C.id[j] = id;
  }
  if (p.um < K.ejectMinU) return 0;
  for (let n = 0; n < K.ejectPts; n++) { ejectAt(p, u - n * K.ejectLag, tmp); pts[2 * n] = tmp.x; pts[2 * n + 1] = tmp.y; }
  tmp.u = u;
  return ejectEnv(u);
}
/** Ring i, arm q, line s at t: the show's vortex dots (3 lines over its 9 dots). Writes out.{xa, ya, xb, yb, a (the dots' fade along the arm), ra (the ring's alpha), hi}. */
export function swirlLine(i, q, s, t, g, kM, out) {
  const K = INTAKE_K, R = SWIRL_RINGS[i], r = R[0] * kM, b0 = g.rot * t * R[1] + (q * 2 * Math.PI) / K.swirlArms;
  const per = (K.swirlDots - 1) / K.swirlSegs, m0 = s * per, m1 = (s + 1) * per;
  const aa = b0 + g.rot * m0 * K.swirlStep, ab = b0 + g.rot * m1 * K.swirlStep;
  out.xa = g.mx + Math.cos(aa) * r; out.ya = g.my + Math.sin(aa) * r * K.sq;
  out.xb = g.mx + Math.cos(ab) * r; out.yb = g.my + Math.sin(ab) * r * K.sq;
  out.a = 1 - ((m0 + m1) / 2) * 0.07; out.ra = R[2]; out.hi = m1 > 6 ? 1 : 0;
  return out;
}

/* ── The step-3 seam: the target's held pose, ref-counted per target token ── */

let _holdDriver = null;
const _holds = new Map();   // target token id -> { n, handle, token, motion }
/** Step 3: `{ start(token, motion, info) -> handle, stop(handle, token) }` (both optional, errors swallowed). null clears it. */
export function setIntakeHoldDriver(driver) { _holdDriver = driver && typeof driver === "object" ? driver : null; }
export function holdAcquire(token, motion, info = null) {
  const id = token?.id;
  if (!id) return;
  let h = _holds.get(id);
  if (!h) {
    h = { n: 0, handle: null, token, motion };
    _holds.set(id, h);
    try { h.handle = _holdDriver?.start?.(token, motion, info) ?? null; } catch (e) { console.warn("soul-fx intake: hold start threw", e); }
  }
  h.n++;
}
export function holdRelease(token) {
  const id = token?.id, h = id ? _holds.get(id) : null;
  if (!h) return;
  if (--h.n > 0) return;
  _holds.delete(id);
  try { _holdDriver?.stop?.(h.handle, h.token); } catch (e) { console.warn("soul-fx intake: hold stop threw", e); }
}
export function intakeHolds() { return [..._holds].map(([id, h]) => ({ id, n: h.n, motion: h.motion })); }

/* ── Textures, made once ────────────────────────────────────────────────── */

/** The 1-D ordered-dither rank of x (period 8): a pixel of a density-k strip is on when DITHER[x & 7] < k. */
export const DITHER = Object.freeze([0, 4, 2, 6, 1, 5, 3, 7]);
/** A line's alpha -> its dither density 1..levels (0 = not drawn): the show's put() keeps a pixel when a > its Bayer rank. */
export function ditherLevel(al, levels = INTAKE_K.ditherLevels) { return al > INTAKE_K.minAlpha ? Math.min(levels, Math.max(1, Math.ceil(al * levels - 1e-6))) : 0; }
/** The pixel count a line from a to b covers (Bresenham: the longer axis + 1), capped at the strip length. */
export function linePixels(dx, dy) { return Math.min(INTAKE_K.ditherMaxLen, Math.max(1, Math.round(Math.max(Math.abs(dx), Math.abs(dy))) + 1)); }
// One NEAREST atlas (one texel = one E px): 8 dithered LINE strips, 2 rows each (row 0 at density k / 8, row 1 under it at
// half that: the show's p.line pair at al and al x 0.5, both dropped by its ordered dither) and a single
// PIXEL (a rim spark, a fray pixel). Every strip frame (density k, n px) is made here once, so a line only swaps its
// texture per frame.
let _px = null;
function pxAtlas() {
  if (_px) return _px;
  const L = INTAKE_K.ditherLevels, N = INTAKE_K.ditherMaxLen, W = N + 4, H = L * 2, buf = new Uint8Array(W * H * 4);
  const put = (x, y, v = 255) => { const o = (y * W + x) * 4; buf[o] = buf[o + 1] = buf[o + 2] = v; buf[o + 3] = 255; };
  for (let k = 1; k <= L; k++) {
    const k2 = (k + 1) >> 1;
    for (let x = 0; x < N; x++) { if (DITHER[x & 7] < k) put(x, 2 * (k - 1)); if (DITHER[(x + 4) & 7] < k2) put(x, 2 * (k - 1) + 1); }
  }
  put(N + 1, 0);
  const base = PIXI.Texture.fromBuffer(buf, W, H, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  const strips = (y0, nMax) => { const s = [null]; for (let k = 1; k <= L; k++) { const row = [null]; for (let n = 1; n <= nMax; n++) row.push(new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(0, y0 + 2 * (k - 1), n, 2))); s.push(row); } return s; };
  _px = { base, lines: strips(0, N), pixel: new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(N + 1, 0, 1, 1)) };
  return _px;
}
/**
 * Make the shared textures now (the atlas: 8 x 48 strip frames + a pixel; the feet ring). The first loop of a page
 * otherwise builds them in the frame its AE arrives, on top of its 600 sprites and the AE's own document work: measured, that
 * frame missed a vsync (33 ms) in about half the takes. The runtime calls this on canvasReady, outside any animation.
 */
export function warmIntakeTextures() { pxAtlas(); ringTex(); }
// The feet ring (32x32 LINEAR, radius RING_AT of its half size).
let _ring = null;
function ringTex() {
  if (_ring) return _ring;
  const N = 32, buf = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x + 0.5 - 16, y + 0.5 - 16) / 16, a = d >= 1 ? 0 : Math.exp(-(((d - RING_AT) / 0.11) ** 2)), o = (y * N + x) * 4;
    buf[o] = buf[o + 1] = buf[o + 2] = 255; buf[o + 3] = Math.round(clamp01(a) * 255);
  }
  _ring = PIXI.Texture.fromBuffer(buf, N, N, { scaleMode: PIXI.SCALE_MODES.LINEAR ?? 1 });
  return _ring;
}

/* ── The loop ───────────────────────────────────────────────────────────── */

const _loops = new Set();
/** Loops alive now (built and not yet destroyed, fading ones included). */
export function liveIntakeLoops() { return _loops.size; }
/** Destroy every loop (a safety net; the owning fires already destroy theirs). */
export function dropAllIntakeLoops() { for (const l of [..._loops]) l.destroy(); }

export class IntakeLoop {
  static canStart() { return _loops.size < MAX_LOOPS; }
  /**
   * parent  the fire's front container (the body glow rides the fragment there)
   * back    the fire's back container (the feet pool + ring, under the fragment's body); optional
   * sil     the fire's placed silhouette (body centre, its rim points: the ejection leaves there)
   * target  the token drawing on it (the top holder goes above it and every fragment fire)
   * params  the look's intake numbers (readIntake)
   * fresh   found on the fire's first read (an F5 / late joiner): ramp freshRampS instead of holderRampS
   * D       the camera's rest scale (E px = world px x D: the show's space)
   * env     { placeBy(c, mesh, where), glowTexture() } from the runtime
   */
  constructor({ parent, back = null, sil, target, params, now, fresh = false, seed = "", D = 1, env }) {
    this.env = env; this.target = target; this.params = { ...params }; this.seed = String(seed); this.seedN = seedOf(this.seed);
    this.D = D > 0 ? D : 1;
    this.t0 = now; this.rampS = fresh ? INTAKE_K.freshRampS : params.holderRampS; this.tRel = null;
    this.lastNow = now; this.k = 0; this.kFire = 0; this.dead = false; this.hasGeo = false;
    this.c0x = 0; this.c0y = 0; this.ex = 0; this.ey = 0; this.face = 1; this.kM = INTAKE_K.kmDefault;
    this.sx = 0; this.sy = 0; this.ss = 1;   // the fire front's position / scale (world), for local -> E px
    this.nAir = 0; this.nOut = 0; this.nSwirl = 0; this.nSparks = 0; this.nFray = 0;
    const P = pxAtlas(), glowTex = env.glowTexture(), S = INTAKE_SPRITES;
    const box = (name) => { const c = new PIXI.Container(); c.eventMode = "none"; c.name = name; return c; };
    const spr = (c, tex, tint, ax, ay, add) => {
      const s = new PIXI.Sprite(tex);
      if (add) s.blendMode = PIXI.BLEND_MODES.ADD;
      s.visible = false; s.tint = tint; s.eventMode = "none";
      if (ax || ay) s.anchor.set(ax, ay);
      c.addChild(s);
      return s;
    };
    this.auraC = box(`fud-soul-intake-aura:${this.seed}`);
    parent.addChild(this.auraC);
    this.poolC = box(`fud-soul-intake-pool:${this.seed}`);
    const pc = back ?? parent;   // first in the back container: under the fragment's body and its back flame
    if (typeof pc.addChildAt === "function") pc.addChildAt(this.poolC, 0); else pc.addChild(this.poolC);
    this.holder = box(`fud-soul-intake:${this.seed}`);   // into canvas.primary by placeBy, above the target and every fragment fire
    this.holder.visible = false;
    this.pool = spr(this.poolC, glowTex, COL.pool, 0.5, 0.5, true);
    this.foot = spr(this.poolC, ringTex(), COL.foot, 0.5, 0.5, true);
    this.aura = spr(this.auraC, glowTex, COL.aura, 0.5, 0.5, true);
    // the top holder, back to front: the halo, the air, the rings, then the EJECTION on top of them (its streaks, the fray,
    // the rim sparks), the halo's core (lines / pixels: normal blend, as the show's colour frame). The line / pixel
    // sprites are BUILT OVER THE FIRST FRAMES (buildSome): none in the start frame, then buildChunk a frame. The loop starts in
    // the frame the runtime takes the fire back from the show, already a full one: 600 sprites built there missed a vsync in
    // most takes (and 200 still did on Keren). Its strength is ~0 meanwhile, so nothing visible waits.
    this.halo = spr(this.holder, glowTex, COL.glow, 0.5, 0.5, true);
    const L0 = P.lines[INTAKE_K.ditherLevels][1];
    this.air = []; this.swirl = []; this.out = []; this.fray = []; this.sparks = []; this.core = null; this.built = false;
    this._spr = spr; this._glowTex = glowTex; this._qi = 0; this.nStart = 0;
    this._queue = [
      { key: "air", n: S.air, tex: L0, tint: COL.air, ax: 0, ay: 0.25 }, { key: "swirl", n: S.swirl, tex: L0, tint: COL.air, ax: 0, ay: 0.25 },
      { key: "out", n: S.out, tex: L0, tint: COL.air, ax: 0, ay: 0.25 }, { key: "fray", n: S.fray, tex: P.pixel, tint: COL.fray, ax: 0.5, ay: 0.5 },
      { key: "sparks", n: S.sparks, tex: P.pixel, tint: COL.shedHi, ax: 0.5, ay: 0.5 },
    ];
    this.tints = new Uint32Array(S.air + S.out + S.swirl + S.sparks + S.fray).fill(COL.air);
    this.texK = new Uint16Array(S.air + S.out + S.swirl).fill(INTAKE_K.ditherLevels * 64 + 1);   // the strip each line shows (k x 64 + n)
    this.lines = P.lines;
    this.pts = new Float64Array(INTAKE_K.airPts * 2);
    this.geo = makeGeo(); this.tmp = { x: 0, y: 0, u: 0, e: 0, id: 0, r: 0, xa: 0, ya: 0, xb: 0, yb: 0, a: 0, ra: 0, hi: 0 };
    this.streaksP = makeStreaks(rngFor(this.seed));
    // the body: its centre, height and its RIM (edge points + outward normals: the ejection leaves there), local px; placed in E px each frame
    this.bw = sil?.w > 0 ? sil.w : 64; this.bh = sil?.h > 0 ? sil.h : 140; this.bcx = (sil?.x ?? -this.bw / 2) + this.bw / 2; this.bcy = (sil?.y ?? -this.bh) + this.bh / 2;
    // the rim is scanned on the frame after the sprites are built (not in the busy start frame; the loop is ~0 then)
    this.sil = sil; this.rimL = null; this.nFrames = 0; this.rim = makeRimFrame(INTAKE_K.rimN, this.seedN);
    this.eC = makeEjectCache();
    _loops.add(this);
    this.holding = true;
    holdAcquire(target, this.params.hold, { fresh, fragmentId: this.seed });
  }
  /** Build up to n more of the queued sprites (in draw order); the core glow last, then the loop is `built`. */
  buildSome(n = INTAKE_K.buildChunk) {
    const Q = this._queue;
    if (!Q || this.dead) return this.built;
    while (n > 0 && this._qi < Q.length) {
      const q = Q[this._qi], arr = this[q.key];
      while (n > 0 && arr.length < q.n) { arr.push(this._spr(this.holder, q.tex, q.tint, q.ax, q.ay, false)); n--; }
      if (arr.length >= q.n) this._qi++;
    }
    if (this._qi >= Q.length) { this.core = this._spr(this.holder, this._glowTex, COL.core, 0.5, 0.5, true); this.built = true; this._queue = null; this._spr = null; this._glowTex = null; }
    return this.built;
  }
  get released() { return this.tRel != null; }
  setParams(p) { this.params = { ...p }; }
  amount(now) { return loopAmount(now, this.t0, this.rampS, this.tRel, this.params.fadeOutS); }
  /** The AE went: fade out over fadeOutS (geometry and strength freeze), let the hold go. */
  release(now = this.lastNow) {
    if (this.tRel != null || this.dead) return;
    this.tRel = now;
    if (this.holding) { this.holding = false; holdRelease(this.target); }
  }
  /** What the runtime adds to the mesh paleness now (x the look's own fade `amt`); 0 once released. */
  brightPulse(now, amt) {
    if (this.tRel != null || this.dead) return 0;
    return brightPulse(now / 1000, this.params.pullPeriodS, this.params.pulseBright, INTAKE_K.flickerAmp) * amt * this.amount(now);
  }
  hide() { if (this.auraC) this.auraC.visible = false; if (this.poolC) this.poolC.visible = false; if (this.holder) this.holder.visible = false; }
  /** A fire-local point -> E px (the fire front's last transform). */
  toEx(lx) { return (this.sx + lx * this.ss) * this.D; }
  toEy(ly) { return (this.sy + ly * this.ss) * this.D; }
  /**
   * One display frame. ok: the owner's geometry is live (chest c0, mouth e in the fire's local effect px, `kFire` its
   * strength, `src` the fire's front container (its transform places local px in the world), `face` the dragon's facing,
   * `kM` his drawn scale in E px); else the last ones are kept (a fade-out). `mesh` = what the top holder goes after (the
   * latest of the target's mesh and every fragment fire). Returns true once faded out: destroy it.
   */
  frame(now, ok, c0x, c0y, ex, ey, kFire, src, mesh, face = this.face, kM = this.kM) {
    if (this.dead) return true;
    this.lastNow = now;
    if (ok) {
      this.c0x = c0x; this.c0y = c0y; this.ex = ex; this.ey = ey; this.kFire = kFire; this.face = face < 0 ? -1 : 1; this.hasGeo = true;
      if (Number.isFinite(kM) && kM > 0) this.kM = kM;
      if (src) { this.sx = src.position.x; this.sy = src.position.y; this.ss = src.scale.x || 1; }
    }
    const a = this.amount(now);
    if (this.tRel != null && a <= 0) { this.hide(); return true; }
    if (!this.hasGeo) { this.hide(); return false; }
    this.place(mesh);
    const K = INTAKE_K, kk = (this.k = a * this.kFire), p = this.params, t = now / 1000, P = p.pullPeriodS, km = this.kM, tmp = this.tmp, pts = this.pts, min = K.minAlpha;
    this.auraC.visible = true; this.poolC.visible = true; this.holder.visible = true;
    this.holder.position.set(0, 0); this.holder.scale.set(1 / this.D, 1 / this.D);
    // the anchors in E px
    const m = this.ss * this.D, g = frameGeo(this.geo, this.toEx(this.ex), this.toEy(this.ey), this.toEx(this.bcx), this.toEy(this.bcy), this.toEx(this.c0x), this.toEy(this.c0y), this.bh * m);
    // the fragment (local px): the feet pool + ring, the glow over the body
    this.glow(this.pool, 0, -1, K.poolR, K.poolR * K.poolSq, (K.poolA + K.poolPulse * rimPulse(t, P)) * kk);
    const fa = footRing(t, P, tmp) * kk;
    this.glow(this.foot, 0, -1, tmp.r / RING_AT, (tmp.r * K.poolSq) / RING_AT, fa);
    this.glow(this.aura, this.bcx, this.bcy, this.bw * K.auraRx, this.bh * K.auraRy, (K.auraA + K.auraPulse * rimPulse(t, P) + K.auraFlick * (hash01(0x7a11, Math.floor(t * K.flickerHz)) * 2 - 1)) * kk);
    // the mouth's halo (behind the streaks) and its core (in front)
    const br = 1 + K.haloBreath * Math.sin(2 * Math.PI * K.haloHz * t);
    this.glow(this.halo, g.mx, g.my, K.haloR * km, K.haloR * km, K.haloA * br * kk);
    if (!this.built && (this.nStart++ === 0 || !this.buildSome())) return false;   // building (none in the start frame, then buildChunk a frame): the glows only
    this.glow(this.core, g.mx, g.my, K.coreR * km, K.coreR * km, K.coreA * br * kk);
    const S = this.streaksP, NP = K.airPts, NS = NP - 1, DP = K.ejectPts, DS = DP - 1, wa = clamp01(kk), pull = rimPulse(t, P);
    // the rim in E px this frame (flipped with the fire), how much each point faces the mouth
    if (!this.rimL && this.nFrames++ >= 1) { this.rimL = rimPoints(this.sil); this.rim.n = this.rimL.n; this.rim.open.set(this.rimL.open); this.sil = null; }
    const R = this.rim, RL = this.rimL, sgn = this.ss < 0 ? -1 : 1;
    for (let i = 0; i < R.n; i++) { R.x[i] = this.toEx(RL.x[i]); R.y[i] = this.toEy(RL.y[i]); R.nx[i] = RL.nx[i] * sgn; R.ny[i] = RL.ny[i]; }
    rimFacing(R, g);
    let ti = 0, live = 0;
    // the ejection: the air's streaks curling OFF the whole outline on the pinwheel (a steady stream), the head leading, its tail back at the body (each line head -> tail, as the air)
    for (let j = 0; j < S.out.n; j++) {
      const env = kk > min ? ejectStreak(S.out, j, t, g, R, pts, tmp, this.eC) * kk : 0;
      if (env <= min) { for (let n = 1; n < DP; n++, ti++) this.out[j * DS + n - 1].visible = false; continue; }
      for (let n = 1; n < DP; n++, ti++) {
        this.line(this.out[j * DS + n - 1], ti, pts[2 * n - 2], pts[2 * n - 1], pts[2 * n], pts[2 * n + 1], S.out.hot[j] && n <= K.ejectHotSegs ? COL.airHi : COL.air, Math.min(1, env * (1 - n * K.ejectSegFade)));
      }
      live++;
    }
    this.nOut = live; live = 0;
    // the air: the show's streaks spiralling into his mouth
    for (let j = 0; j < S.air.n; j++) {
      if (envOf(S.air, j, t) * kk <= min) { for (let n = 1; n < NP; n++, ti++) this.air[j * NS + n - 1].visible = false; continue; }
      const env = airStreak(S.air, j, t, g, km, pts) * kk;
      for (let n = 1; n < NP; n++, ti++) {
        this.line(this.air[j * NS + n - 1], ti, pts[2 * n - 2], pts[2 * n - 1], pts[2 * n], pts[2 * n + 1], S.air.hot[j] && n < K.airHotSegs ? COL.airHi : COL.air, Math.min(1, env * (1 - n * K.airSegFade)));
      }
      if (env > min) live++;
    }
    this.nAir = live;
    // the rings of dots turning at the mouth (the show's alpha: min(1, strength x ring alpha x 1.6) x the fade along the arm)
    let si = 0;
    for (let i = 0; i < SWIRL_RINGS.length; i++) for (let q = 0; q < K.swirlArms; q++) for (let s = 0; s < K.swirlSegs; s++, si++, ti++) {
      swirlLine(i, q, s, t, g, km, tmp);
      this.line(this.swirl[si], ti, tmp.xa, tmp.ya, tmp.xb, tmp.yb, tmp.hi ? COL.airHi : COL.air, kk > min ? Math.min(1, kk * tmp.ra * K.swirlGain) * tmp.a : 0);
    }
    this.nSwirl = si;
    live = 0;
    // the rim sparks: pixels crackling on the whole outline (facing side favoured), more of them on the pull
    const sOn = K.sparkOn + K.sparkPull * pull;
    for (let i = 0; i < K.sparkN; i++) {
      const sp = this.sparks[i], tick = Math.floor(t * K.sparkHz + hash01(this.seedN + 20, i)), key = i * 997 + tick;
      const ri = kk > min && hash01(this.seedN + 21, key) < sOn ? rimPickW(R, 23, key) : -1;
      if (ri < 0) { sp.visible = false; continue; }
      const off = Math.round(hash01(this.seedN + 22, key) * K.sparkOut * g.fk), col = hash01(this.seedN + 24, key) < K.sparkWhite ? COL.shedHi : COL.bead;
      sp.position.set(Math.round(R.x[ri] + R.nx[ri] * off), Math.round(R.y[ri] + R.ny[ri] * off));
      if (this.tints[ti + i] !== col) { sp.tint = col; this.tints[ti + i] = col; }
      sp.alpha = wa; sp.visible = true; live++;
    }
    ti += K.sparkN;
    this.nSparks = live; live = 0;
    // the fray: dark pixels eating into the facing edge, just inside it (more on the pull)
    const fOn = K.frayOn + K.frayPull * pull;
    for (let i = 0; i < this.fray.length; i++) {
      const sp = this.fray[i], tick = Math.floor(t * K.frayHz + hash01(this.seedN + 25, i)), key = i * 1009 + tick;
      const ri = kk > min && hash01(this.seedN + 26, key) < fOn ? rimPick(R, 29, key) : -1;
      if (ri < 0 || !R.ok[ri]) { sp.visible = false; continue; }
      const dep = K.frayIn0 + Math.round(hash01(this.seedN + 27, key) * (K.frayIn1 - K.frayIn0));
      sp.position.set(Math.round(R.x[ri] - R.nx[ri] * dep), Math.round(R.y[ri] - R.ny[ri] * dep));
      const fz = (i & 1) === 0 ? 2 : 1; sp.scale.set(fz, fz);   // half of them 2 x 2 holes
      sp.alpha = wa; sp.visible = true; live++;
    }
    this.nFray = live;
    return false;
  }
  /** Depth: the top holder right after `mesh` (the latest of the target's mesh and every fragment fire's front). */
  place(mesh) {
    const tm = this.target?.mesh, after = mesh && !mesh.destroyed ? mesh : tm && !tm.destroyed ? tm : null;
    if (after) this.env.placeBy(this.holder, after, 1);
  }
  /**
   * A 1 px line sprite from (xa, ya) to (xb, yb), the show's p.line pair: alpha al becomes a dither density (whole opaque
   * pixels dropped, not a translucent line) and the strip of that density covering the line's pixels; tint / strip cached in slot ti.
   */
  line(s, ti, xa, ya, xb, yb, col, al) {
    const k = ditherLevel(al);
    if (!k) { s.visible = false; return; }
    const dx = xb - xa, dy = yb - ya, len = Math.sqrt(dx * dx + dy * dy), n = linePixels(dx, dy), key = k * 64 + n;
    if (this.texK[ti] !== key) { s.texture = this.lines[k][n]; this.texK[ti] = key; }
    s.position.set(Math.round(xa), Math.round(ya)); s.rotation = len > 0.01 ? Math.atan2(dy, dx) : 0; s.scale.set((len + 1) / n, 1);
    if (this.tints[ti] !== col) { s.tint = col; this.tints[ti] = col; }
    s.alpha = 1; s.visible = true;
  }
  glow(s, x, y, rx, ry, al) {
    if (al <= INTAKE_K.minAlpha) { s.visible = false; return; }
    s.position.set(x, y); s.width = rx * 2; s.height = ry * 2; s.alpha = clamp01(al); s.visible = true;
  }
  /** Everything gone: the three containers and their sprites (the textures are shared and stay), the hold let go. */
  destroy() {
    if (this.dead) return;
    this.dead = true;
    _loops.delete(this);
    if (this.holding) { this.holding = false; holdRelease(this.target); }
    for (const c of [this.auraC, this.poolC, this.holder]) {
      try { c?.parent?.removeChild(c); c?.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    }
    this.auraC = null; this.poolC = null; this.holder = null;
    this.air = []; this.out = []; this.swirl = []; this.sparks = []; this.fray = []; this.aura = null; this.pool = null; this.foot = null; this.halo = null; this.core = null;
  }
  status() {
    const g = this.geo, r = (v) => Math.round(v);
    return { k: +this.k.toFixed(3), released: this.tRel != null, air: this.nAir, out: this.nOut, sparks: this.nSparks, fray: this.nFray, swirl: this.nSwirl, rim: this.rim.n, facing: this.rim.nf, target: this.target?.name ?? null, sprites: INTAKE_SPRITE_MAX,
      geo: { M: [r(g.mx), r(g.my)], F: [r(g.fx), r(g.fy)], O: [r(g.ox), r(g.oy)], dist: r(g.dist), dir: [+g.dx.toFixed(2), +g.dy.toFixed(2)], reach: r(g.reach), kM: +this.kM.toFixed(3), kD: +g.kd.toFixed(3), rot: g.rot, fk: +g.fk.toFixed(2), D: +this.D.toFixed(3), face: this.face } };
  }
}
