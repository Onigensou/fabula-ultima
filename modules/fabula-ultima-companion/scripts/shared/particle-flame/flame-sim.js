// Particle flame: the simulation. Ported from the flame particle lab (tools/handoffs/flame-particle-lab/flame-sim.js,
// 2026-12-11) with a pluggable SOURCE instead of the lab's hard-coded cases.
//
// The model (the lab's, unchanged): flame matter is EMITTED at the source only, then belongs to the AIR. One air field
// moves everything: buoyant rise + wind(t) + a coherent curl-noise turbulence whose eddies ride the air + entrainment
// toward the hot column (a coarse blurred heat grid) + the moving source's wake. Particles cool, swell and drop under
// the band cut; nothing is spawned away from the source and nothing fades by alpha. Emission is sub-stepped: birth
// instants are spread across each 1/60 s step, each particle is born where the source was at that instant, then
// advanced for the rest of the step.
//
// Pure: no DOM, no Foundry, no canvas. Runs on the main thread, in a Worker and in Node.
// Units: art pixels and seconds, y down (negative = up). Positions are in SIM space: the source's origin is (0, 0)
// plus its offset (setSourceOffset); the field box is a fixed rectangle of sim space.
export const DT = 1 / 60;

const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 3D gradient (Perlin) noise, smooth enough for a curl field (the lab's, byte for byte) ----
export function makePerlin(seed) {
  const rnd = mulberry32(seed), p = new Uint8Array(512), a = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const s = a[i]; a[i] = a[j]; a[j] = s; }
  for (let i = 0; i < 512; i++) p[i] = a[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const N = function (x, y, z) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    x -= X; y -= Y; z -= Z;
    const xi = X & 255, yi = Y & 255, zi = Z & 255, u = fade(x), v = fade(y), w = fade(z);
    const A = p[xi] + yi, AA = p[A] + zi, AB = p[A + 1] + zi, B = p[xi + 1] + yi, BA = p[B] + zi, BB = p[B + 1] + zi;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u), lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u), lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v), w);
  };
  // the same noise with its exact x and y derivatives (o.dx, o.dy): the curl in 2 reads instead of 8 finite differences
  const GX = new Float64Array(16), GY = new Float64Array(16);
  for (let h = 0; h < 16; h++) {
    const su = h & 1 ? -1 : 1, sv = h & 2 ? -1 : 1;
    GX[h] = (h < 8 ? su : 0) + (h === 12 || h === 14 ? sv : 0); GY[h] = (h < 8 ? 0 : su) + (h < 4 ? sv : 0);
  }
  N.d = function (x, y, z, o) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    x -= X; y -= Y; z -= Z;
    const xi = X & 255, yi = Y & 255, zi = Z & 255, u = fade(x), v = fade(y), w = fade(z);
    const du = 30 * x * x * (x * (x - 2) + 1), dv = 30 * y * y * (y * (y - 2) + 1);
    const A = p[xi] + yi, AA = p[A] + zi, AB = p[A + 1] + zi, B = p[xi + 1] + yi, BA = p[B] + zi, BB = p[B + 1] + zi;
    const h0 = p[AA] & 15, h1 = p[BA] & 15, h2 = p[AB] & 15, h3 = p[BB] & 15, h4 = p[AA + 1] & 15, h5 = p[BA + 1] & 15, h6 = p[AB + 1] & 15, h7 = p[BB + 1] & 15;
    const n0 = grad(h0, x, y, z), n1 = grad(h1, x - 1, y, z), n2 = grad(h2, x, y - 1, z), n3 = grad(h3, x - 1, y - 1, z);
    const n4 = grad(h4, x, y, z - 1), n5 = grad(h5, x - 1, y, z - 1), n6 = grad(h6, x, y - 1, z - 1), n7 = grad(h7, x - 1, y - 1, z - 1);
    // trilinear in the k-form: k0 + k1 u + k2 v + k3 w + k4 uv + k5 uw + k6 vw + k7 uvw
    const k1 = n1 - n0, k2 = n2 - n0, k3 = n4 - n0, k4 = n3 - n2 - n1 + n0, k5 = n5 - n4 - n1 + n0, k6 = n6 - n4 - n2 + n0, k7 = n7 - n6 - n5 - n3 + n1 + n2 + n4 - n0;
    const tri = (a0, a1, a2, a3, a4, a5, a6, a7) => {
      const b1 = a1 - a0, b2 = a2 - a0, b3 = a4 - a0, b4 = a3 - a2 - a1 + a0, b5 = a5 - a4 - a1 + a0, b6 = a6 - a4 - a2 + a0, b7 = a7 - a6 - a5 - a3 + a1 + a2 + a4 - a0;
      return a0 + b1 * u + b2 * v + b3 * w + b4 * u * v + b5 * u * w + b6 * v * w + b7 * u * v * w;
    };
    o.v = n0 + k1 * u + k2 * v + k3 * w + k4 * u * v + k5 * u * w + k6 * v * w + k7 * u * v * w;
    o.dx = tri(GX[h0], GX[h1], GX[h2], GX[h3], GX[h4], GX[h5], GX[h6], GX[h7]) + du * (k1 + k4 * v + k5 * w + k7 * v * w);
    o.dy = tri(GY[h0], GY[h1], GY[h2], GY[h3], GY[h4], GY[h5], GY[h6], GY[h7]) + dv * (k2 + k4 * u + k6 * w + k7 * u * w);
    return o;
  };
  return N;
}

// ---- knobs: the lab's defaults (the values its clips were recorded with) + the port's look extras ----
export const LAB_KNOBS = Object.freeze({
  rate: 34,          // flame particles per px of source surface per second (at full source weight)
  perPx: 6,          // extra particles per px the source travels along its path (keeps a dash tail continuous)
  dashMass: 0.3,     // heat each of those carries vs a normal particle
  life: 0.5,         // s, mean particle life (+-30 %)
  rise: 88,          // px/s, buoyant rise once the gas is fully hot-air (accelerates from 35 % of this at birth)
  riseAccel: 0.22,   // s to reach full rise speed
  riseAge: 0.6,      // extra rise (x rise) gained over a particle's life
  tau: 0.075,        // s, how fast a particle's velocity is captured by the air (inertia)
  inherit: 0.12,     // share of the source surface's velocity a particle keeps at birth
  wake: 0.3,         // the moving source drags the air along its path: air speed = this x source speed
  wakeTime: 0.22,    // s, how long the dragged air keeps moving after the source has passed
  wakeTurb: 0.2,     // turbulence coupling added per 100 px/s of wake speed
  emitOut: 14,       // px/s, push out of the surface along its normal at birth
  turb: 38,          // px/s, turbulence strength
  turbScale: 12,     // px, size of the big eddies (small ones are 0.42x)
  turbAge: 0.16,     // s, age at which a particle feels the full turbulence (calm root)
  turbEvolve: 0.9,   // how fast the eddy pattern changes in its own frame (1/s)
  fine: 1.1,         // weight of the small eddies against the big ones
  pulse: 0.55,       // emission breathing (smooth noise ~7 Hz): bulges that climb and neck off
  converge: 36,      // px/s, entrainment: air drawn sideways into the hot column
  splat: 2.7,        // px, splat radius at birth
  stretch: 0.03,     // s, splats are stretched back along velocity by velocity * this
  gain: 0.3,         // field compression: F' = 1 - exp(-gain * sum)
  th0: 0.97, th1: 0.86, th2: 0.66, th3: 0.44, th4: 0.22,   // band cuts on F': white, pale, mid, deep, rim
  glow: 0.32,        // halo strength (kept to 35 % on flame pixels)
  embers: 10,        // embers per second (ride the same air)
});

/**
 * The strength dial: ONE number scales these knobs together (fire.md section 6: calm and violent are the same recipe
 * at different rates). knob x strength^exponent, so strength 1 is the preset exactly. A preset may carry its own
 * `dial` to override the exponents.
 */
export const DIAL = Object.freeze({ rate: 1, rise: 0.5, life: 0.35, turb: 0.75, turbEvolve: 0.5 });

/** The preset's knobs at a strength (a new object; strength 1 returns the preset's values exactly). */
export function scaleParams(P0, s, dial = P0.dial ?? DIAL) {
  const P = { ...P0 };
  for (const k in dial) if (typeof P0[k] === "number") P[k] = P0[k] * Math.pow(s, dial[k]);
  return P;
}

// Catmull-Rom weights (w) and their derivatives (d) for the four taps -1, 0, 1, 2 at fraction t
function crW(t, o) {
  const t2 = t * t, t3 = t2 * t;
  o[0] = 0.5 * (-t3 + 2 * t2 - t); o[1] = 0.5 * (3 * t3 - 5 * t2 + 2); o[2] = 0.5 * (-3 * t3 + 4 * t2 + t); o[3] = 0.5 * (t3 - t2);
  o[4] = 0.5 * (-3 * t2 + 4 * t - 1); o[5] = 0.5 * (9 * t2 - 10 * t); o[6] = 0.5 * (-9 * t2 + 8 * t + 1); o[7] = 0.5 * (3 * t2 - 2 * t);
}

/**
 * A source (see flame-sources.js) is a plain object, positions RELATIVE to the source origin:
 *   salt            number mixed into the rng seed (default 0)
 *   surface(t)      px of emitting surface (emission = surface x rate x pulse; sample() may reject to thin it)
 *   speed(t)        px/s along its own path (adds perPx x speed particles per second); 0 for a still source
 *   sample(t, rng, o) fill o.x, o.y, o.nx, o.ny (outward normal), o.vx, o.vy (surface velocity); false = rejected
 *   bounds(t0, t1)  { x0, y0, x1, y1 } where it can emit in that span (for the air grid)
 *   wakeAt?(t, o)   a moving source: o.x, o.y, o.vx, o.vy, o.rw (drag radius)
 *   heat?(t, put, back)  its own hot matter, added to the raw field: put(x, y, v) in source-relative px
 *
 * opts: { source, params (knobs), seed = 7, box { x0, y0, w, h } (integers, sim space), cap (particles),
 *         air "analytic" (default) | "exact" (the lab's finite differences, bit-identical to the lab) | "grid" (psi on
 *         nodes every airCell px, cheapest, coarse), airCell (px, grid mode), killMargin (px outside the box where a particle is dropped),
 *         wind (px/s number or f(t)) }
 */
export class FlameSim {
  constructor(opts) {
    const { source, params = LAB_KNOBS, seed = 7, box, cap = 2500, air = "analytic", airCell = 3, killMargin = 80, wind = 0, strength = 1 } = opts;
    if (!source) throw new Error("FlameSim: a source is required");
    if (!box) throw new Error("FlameSim: a box is required");
    this.src = source; this.P0 = params; this.seed = seed | 0; this.box = box; this.CAP = Math.max(1, cap | 0);
    this.airMode = air === "exact" || air === "grid" ? air : "analytic"; this.airCell = airCell; this.killMargin = killMargin;
    this.wind0 = wind; this.strength = strength; this.P = scaleParams(params, strength);
    const F = Float32Array, CAP = this.CAP;
    this.x = new F(CAP); this.y = new F(CAP); this.vx = new F(CAP); this.vy = new F(CAP); this.px = new F(CAP); this.py = new F(CAP);
    this.mass = new F(CAP); this.age = new F(CAP); this.life = new F(CAP); this.size = new F(CAP); this.kind = new Uint8Array(CAP);
    this.arrs = [this.x, this.y, this.vx, this.vy, this.px, this.py, this.age, this.life, this.size, this.kind, this.mass];
    // entrainment heat grid (the lab's: 3 px cells over the whole box)
    this.GC = 3; this.GW = Math.ceil(box.w / 3) + 2; this.GH = Math.ceil(box.h / 3) + 2;
    this.G = new Float32Array(this.GW * this.GH); this.G2 = new Float32Array(this.GW * this.GH);
    // the air grid (grid mode): the noise potential psi sampled on nodes, curl taken from a Catmull-Rom interpolant
    this.ag = { g: new Float64Array(0), nw: 0, nh: 0, i0: 0, j0: 0 };
    this.cw = new Float64Array(8); this.cv = new Float64Array(8);
    this.offX = 0; this.offY = 0; this.offFromX = 0; this.offFromY = 0; this.spanA = 0; this.spanB = 0; this.stepOffX = 0; this.stepOffY = 0;
    this.reset();
  }
  reset() {
    this.wk = []; this.n = 0; this.t = 0; this.acc = 0; this.eAcc = 0; this.ox = 0; this.oy = 0;
    this.dropped = 0; this.airMiss = 0;
    this.offFromX = this.offX; this.offFromY = this.offY; this.spanA = this.spanB = 0; this.stepOffX = this.offX; this.stepOffY = this.offY;
    this.rng = mulberry32(this.seed * 7919 + (this.src.salt | 0)); this.noise = makePerlin(this.seed + 11);
  }
  setStrength(s) { this.strength = s; this.P = scaleParams(this.P0, s); }
  setWind(w) { this.wind0 = w; }
  windAt(t) {
    const w = typeof this.wind0 === "function" ? this.wind0(t) : this.wind0;
    const lean = this.P.lean;
    return lean ? w + lean * this.noise(t * 0.67, 5.5, 2.2) : w;
  }
  /**
   * The source offset for the NEXT advance: offsets are interpolated across the span of time that advance covers,
   * so a moving source sheds evenly (sub-stepped), not in one clump per call. span(a, b) is set by the caller.
   */
  setOffset(x, y) { this.offX = x; this.offY = y; }
  beginSpan(a, b) { this.spanA = a; this.spanB = b; }
  endSpan() { this.offFromX = this.offX; this.offFromY = this.offY; }
  offAt(tau, o) {
    if (this.offFromX === this.offX && this.offFromY === this.offY) { o.ox = this.offX; o.oy = this.offY; return o; }
    const d = this.spanB - this.spanA, f = d > 1e-9 ? Math.min(1, Math.max(0, (tau - this.spanA) / d)) : 1;
    o.ox = this.offFromX + (this.offX - this.offFromX) * f; o.oy = this.offFromY + (this.offY - this.offFromY) * f;
    return o;
  }

  // ---- the air ----
  // exact (the lab's): wind + curl of a 2-octave noise potential that rides the air (offset ox, oy), 8 noise reads
  airExact(x, y, t, out) {
    const P = this.P, s1 = P.turbScale, s2 = s1 * 0.42, N = this.noise, e = 0.6;
    const X = x - this.ox, Y = y - this.oy, z1 = t * P.turbEvolve, z2 = t * P.turbEvolve * 2.1 + 17.3;
    const psi = (xx, yy) => s1 * N(xx / s1, yy / s1, z1) + P.fine * s2 * N(xx / s2 + 41.7, yy / s2, z2);
    const dy = (psi(X, Y + e) - psi(X, Y - e)) / (2 * e), dx = (psi(X + e, Y) - psi(X - e, Y)) / (2 * e);
    out.tx = dy * P.turb * 1.1; out.ty = -dx * P.turb * 1.1;
  }
  // analytic (the default): the same potential, its curl from the noise's exact derivatives (2 reads, not 8). Differs
  // from the lab's finite differences (e = 0.6 px) by their truncation error only (measured in the unit test)
  airAnalytic(x, y, t, out) {
    const P = this.P, s1 = P.turbScale, s2 = s1 * 0.42, D = this.noise.d, o = this.nd || (this.nd = {});
    const X = x - this.ox, Y = y - this.oy, z1 = t * P.turbEvolve, z2 = t * P.turbEvolve * 2.1 + 17.3;
    D(X / s1, Y / s1, z1, o); let gx = o.dx, gy = o.dy;
    D(X / s2 + 41.7, Y / s2, z2, o); gx += P.fine * o.dx; gy += P.fine * o.dy;
    out.tx = gy * P.turb * 1.1; out.ty = -gx * P.turb * 1.1;
  }
  // grid: psi on nodes every airCell px over the occupied region (2 noise reads a node, once a step), the curl from
  // the derivative of a Catmull-Rom interpolant, so the interpolated air stays divergence-free
  buildAir(t, rx0, ry0, rx1, ry1) {
    const P = this.P, c = this.airCell, s1 = P.turbScale, s2 = s1 * 0.42, N = this.noise, fine = P.fine;
    const z1 = t * P.turbEvolve, z2 = t * P.turbEvolve * 2.1 + 17.3;
    // region in noise space (x - ox); padded for the offset shift within the step and the 4-tap stencil
    const pad = 4;
    const i0 = Math.floor((rx0 - this.ox - pad) / c) - 2, i1 = Math.ceil((rx1 - this.ox + pad) / c) + 2;
    const j0 = Math.floor((ry0 - this.oy - pad) / c) - 2, j1 = Math.ceil((ry1 - this.oy + pad) / c) + 2;
    const nw = i1 - i0 + 1, nh = j1 - j0 + 1, A = this.ag;
    if (A.g.length < nw * nh) A.g = new Float64Array(Math.ceil(nw * nh * 1.5));
    const g = A.g;
    for (let j = 0; j < nh; j++) {
      const Y = (j0 + j) * c, y1 = Y / s1, y2 = Y / s2;
      for (let i = 0; i < nw; i++) {
        const X = (i0 + i) * c;
        g[j * nw + i] = s1 * N(X / s1, y1, z1) + fine * s2 * N(X / s2 + 41.7, y2, z2);
      }
    }
    A.nw = nw; A.nh = nh; A.i0 = i0; A.j0 = j0; A.k = P.turb * 1.1 / c;
  }
  airGrid(x, y, t, out) {
    const A = this.ag, c = this.airCell, fx = (x - this.ox) / c - A.i0, fy = (y - this.oy) / c - A.j0;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    if (!(ix >= 1 && iy >= 1 && ix <= A.nw - 3 && iy <= A.nh - 3)) { this.airMiss++; return this.airExact(x, y, t, out); }
    const wx = this.cw, wy = this.cv; crW(fx - ix, wx); crW(fy - iy, wy);
    const g = A.g, nw = A.nw;
    let gx = 0, gy = 0;
    for (let j = 0; j < 4; j++) {
      const r = (iy - 1 + j) * nw + ix - 1, a = g[r], b = g[r + 1], cc = g[r + 2], d = g[r + 3];
      const sw = wx[0] * a + wx[1] * b + wx[2] * cc + wx[3] * d, sd = wx[4] * a + wx[5] * b + wx[6] * cc + wx[7] * d;
      gx += sd * wy[j]; gy += sw * wy[4 + j];
    }
    out.tx = gy * A.k; out.ty = -gx * A.k;
  }
  // the wake: air the source dragged along its recent path, still moving, decaying with time since it passed
  wake(x, y, t, out) {
    let wx = 0, wy = 0, ws = 0; const P = this.P;
    for (const h of this.wk) {
      const d2 = (x - h.x) ** 2 + (y - h.y) ** 2, r2 = h.rw * h.rw; if (d2 > 4 * r2) continue;
      const K = Math.exp(-d2 / r2), dec = Math.exp(-(t - h.t) / P.wakeTime);
      wx += h.vx * K * dec; wy += h.vy * K * dec; ws += K;
    }
    const nrm = P.wake / Math.max(1, ws); out.wx = wx * nrm; out.wy = wy * nrm;
  }
  // entrainment: the air is drawn sideways toward the hot column (gradient of the blurred heat grid)
  pull(x, y) {
    const GW = this.GW, gx = Math.round((x - this.box.x0) / this.GC), gy = Math.round((y - this.box.y0) / this.GC);
    if (gx < 1 || gy < 0 || gx >= GW - 1 || gy >= this.GH) return 0;
    const i = gy * GW + gx, d = this.G[i + 1] - this.G[i - 1];
    return this.P.converge * Math.max(-1, Math.min(1, d * 1.6));
  }
  buildGrid() {
    const G = this.G, G2 = this.G2, GW = this.GW, GH = this.GH, gc = this.GC, bx = this.box.x0, by = this.box.y0;
    G.fill(0);
    for (let k = 0; k < this.n; k++) {
      if (this.kind[k] !== 0) continue;
      const gx = Math.round((this.x[k] - bx) / gc), gy = Math.round((this.y[k] - by) / gc); if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) continue;
      G[gy * GW + gx] += (1 - this.age[k] / this.life[k]) * this.mass[k];
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; G2[i] = (G[i] * 2 + (x > 0 ? G[i - 1] : 0) + (x < GW - 1 ? G[i + 1] : 0)) / 4; }
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; G[i] = (G2[i] * 2 + (y > 0 ? G2[i - GW] : 0) + (y < GH - 1 ? G2[i + GW] : 0)) / 4; }
    }
    for (let i = 0; i < G.length; i++) G[i] = 1 - Math.exp(-G[i] / 4);
  }
  // advance one particle by h seconds (exact exponential capture toward the air's target velocity)
  move(k, h, t, A) {
    const P = this.P, a = this.age[k], kd = this.kind[k];
    const am = this.airMode;
    if (am === "analytic") this.airAnalytic(this.x[k], this.y[k], t, A); else if (am === "grid") this.airGrid(this.x[k], this.y[k], t, A); else this.airExact(this.x[k], this.y[k], t, A);
    if (this.wk.length) this.wake(this.x[k], this.y[k], t, A); else { A.wx = 0; A.wy = 0; }
    const wm = Math.hypot(A.wx, A.wy);
    let cpl = Math.min(1, a / P.turbAge); cpl = Math.min(1, cpl * cpl + wm * P.wakeTurb / 100);
    const wind = this.windAt(t) + this.pull(this.x[k], this.y[k]) + A.wx;
    const riseK = kd === 1 ? (P.emberRise ?? 0.55) : 0.35 + 0.65 * Math.min(1, a / P.riseAccel) + P.riseAge * a / this.life[k];
    const txv = wind + A.tx * cpl, tyv = -P.rise * riseK + A.ty * cpl + A.wy;
    const tau = kd === 1 ? P.tau * 2 : P.tau, f = Math.exp(-h / tau);
    const nvx = txv + (this.vx[k] - txv) * f, nvy = tyv + (this.vy[k] - tyv) * f;
    this.px[k] = this.x[k]; this.py[k] = this.y[k];
    this.x[k] += 0.5 * (this.vx[k] + nvx) * h; this.y[k] += 0.5 * (this.vy[k] + nvy) * h;
    this.vx[k] = nvx; this.vy[k] = nvy; this.age[k] = a + h;
  }
  spawn(kind, tau, t1, A, S, mass = 1) {
    if (this.n >= this.CAP) { this.dropped++; return; }
    const src = this.src, P = this.P, rng = this.rng;
    if (!src.sample(tau, rng, S)) return;
    const O = this.offAt(tau, this.oo || (this.oo = {}));
    S.x += O.ox; S.y += O.oy;
    const k = this.n++;
    this.kind[k] = kind;
    this.x[k] = S.x; this.y[k] = S.y;
    const out = P.emitOut * (0.6 + 0.8 * rng());
    this.vx[k] = S.vx * P.inherit + S.nx * out + (rng() - 0.5) * 6;
    this.vy[k] = S.vy * P.inherit + S.ny * out + (rng() - 0.5) * 6;
    if (kind === 1) { this.vx[k] += (rng() - 0.5) * (P.emberSpread ?? 40); this.vy[k] -= 20 + 30 * rng(); }
    this.age[k] = 0; this.mass[k] = mass;
    this.life[k] = kind === 1 ? (0.8 + 0.9 * rng()) * (P.emberLife ?? 1) : P.life * (0.7 + 0.6 * rng());
    this.size[k] = kind === 1 ? 1 : 0.75 + 0.5 * rng();
    // finish the rest of this step from its birth instant
    this.move(k, t1 - tau, tau, A);
    this.px[k] = S.x; this.py[k] = S.y;
  }
  step() {
    const t0 = this.t, t1 = t0 + DT, src = this.src, P = this.P, A = this.A || (this.A = {}), S = this.S || (this.S = {});
    const O = this.offAt(t0, this.oS || (this.oS = {}));
    this.stepOffX = O.ox; this.stepOffY = O.oy;
    // 1. existing particles: age out (and drop strays far outside the box), then move with the air
    this.buildGrid();
    if (src.wakeAt) {
      // path history every half step (sub-sampled so a dash leaves no gaps in the dragged air)
      for (const f of [0, 0.5]) {
        const h = {}, tt = t0 + f * DT; src.wakeAt(tt, h); const Oh = this.offAt(tt, this.oW || (this.oW = {}));
        h.x += Oh.ox; h.y += Oh.oy; h.t = tt; this.wk.push(h);
      }
      while (this.wk.length && t0 - this.wk[0].t > P.wakeTime * 3) this.wk.shift();
    }
    const B = this.box, m = this.killMargin, kx0 = B.x0 - m, ky0 = B.y0 - m, kx1 = B.x0 + B.w + m, ky1 = B.y0 + B.h + m;
    let w = 0, rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    for (let k = 0; k < this.n; k++) {
      if (this.age[k] + DT >= this.life[k]) continue;
      const x = this.x[k], y = this.y[k];
      if (x < kx0 || x > kx1 || y < ky0 || y > ky1) continue;
      if (w !== k) for (const a of this.arrs) a[w] = a[k];
      if (x < rx0) rx0 = x; if (x > rx1) rx1 = x; if (y < ry0) ry0 = y; if (y > ry1) ry1 = y;
      w++;
    }
    this.n = w;
    if (this.airMode === "grid") {
      // the region: every live particle + where the source can emit this step (offset included)
      const sb = src.bounds(t0, t1), O1 = this.offAt(t1, {});
      rx0 = Math.min(rx0, sb.x0 + Math.min(O.ox, O1.ox)); rx1 = Math.max(rx1, sb.x1 + Math.max(O.ox, O1.ox));
      ry0 = Math.min(ry0, sb.y0 + Math.min(O.oy, O1.oy)); ry1 = Math.max(ry1, sb.y1 + Math.max(O.oy, O1.oy));
      this.buildAir(t0, rx0, ry0, rx1, ry1);
    }
    for (let k = 0; k < w; k++) this.move(k, DT, t0, A);
    // eddies ride the air: the noise frame drifts with the wind and rises with the mean gas
    this.ox += this.windAt(t0) * DT; this.oy -= P.rise * 0.55 * DT;
    // 2. emission, sub-stepped: birth instants spread evenly across the step, each born where the source was then
    const tm = t0 + DT / 2, br = Math.max(0.05, 1 + P.pulse * (this.noise(tm * 7, 3.3, 9.1) * 1.6 + 0.6 * this.noise(tm * 13, 7.7, 1.3)));
    const base = src.surface(tm) * P.rate * br, dash = Math.abs(src.speed(tm)) * P.perPx, rate = base + dash;
    const mass = (base + dash * P.dashMass) / Math.max(1e-6, rate);
    this.acc += rate * DT; let n = Math.floor(this.acc); this.acc -= n;
    for (let i = 0; i < n; i++) this.spawn(0, t0 + DT * (i + this.rng()) / n, t1, A, S, mass);
    this.eAcc += P.embers * DT; n = Math.floor(this.eAcc); this.eAcc -= n;
    for (let i = 0; i < n; i++) this.spawn(1, t0 + DT * this.rng(), t1, A, S);
    this.t = t1;
  }
  /** Step until sim time t (the lab's advanceTo; a rewind resets). */
  advanceTo(t) {
    if (t < this.t - 1e-9) this.reset();
    while (this.t < t - 1e-9) this.step();
  }
  dispose() {
    for (const k of ["x", "y", "vx", "vy", "px", "py", "mass", "age", "life", "size", "kind", "G", "G2"]) this[k] = null;
    this.arrs = []; this.wk = []; this.ag = null; this.n = 0;
  }
}

export { now as clockMs };
