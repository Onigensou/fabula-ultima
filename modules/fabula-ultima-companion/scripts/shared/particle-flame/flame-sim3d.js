// Particle flame, 3D: the simulation for one or more moving BALLS in world space. Ported from the flame particle lab
// (tools/handoffs/flame-particle-lab/flame-sim3d.js, case 5) with the orbit-only parts left behind: the lab's one fixed
// orbit case becomes a list of balls { r(t), pos(t, o), vel?(t, o), sizeK?(t) }.
//
// Same model as flame-sim.js, only the space is 3D (x right, y UP, z away from the camera): matter is emitted at the
// balls only, then belongs to ONE air = buoyant rise + curl-noise turbulence riding the air + entrainment toward the
// hot column + each ball's wake. One rng stream, one particle pool, balls processed in index order.
//
// Pure: no DOM, no Foundry, no canvas. Runs on the main thread, in a Worker and in Node.
// With one ball, air "exact" and grid.box the lab's grid, every particle array is bit-identical to the lab's FlameSim3D.
import { DT, mulberry32, scaleParams, DIAL, LAB_KNOBS } from "./flame-sim.js";

/** The sim knobs (the lab's) + the dash look knobs, all OFF by default so lab parity holds (read by the field, not here). */
export const FLAME3D_KNOBS = Object.freeze({
  ...LAB_KNOBS,
  depthGap: 14,         // sim units: matter this far behind the visible front surface of a pixel is hidden (soft)
  occlude: 0.44,        // the band level on F' at which matter becomes opaque to what is behind it
  nearFade: null,       // [a, b] (field)
  endOn: 0,             // (field)
  splatMaxPx: Infinity, // (field)
});

// ---- 3D Perlin noise: the same permutation and value as flame-sim.js makePerlin, plus the exact gradient .g ----
export function makePerlin3(seed) {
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
  // gradient-direction coefficients of each of the 16 hash classes (d grad(h, x, y, z) / dx, dy, dz)
  const GXT = new Float64Array(16), GYT = new Float64Array(16), GZT = new Float64Array(16);
  for (let h = 0; h < 16; h++) {
    const su = h & 1 ? -1 : 1, sv = h & 2 ? -1 : 1;
    GXT[h] = (h < 8 ? su : 0) + (h === 12 || h === 14 ? sv : 0);
    GYT[h] = (h < 8 ? 0 : su) + (h < 4 ? sv : 0);
    GZT[h] = h >= 4 && h !== 12 && h !== 14 ? sv : 0;
  }
  const tri = (a0, a1, a2, a3, a4, a5, a6, a7, u, v, w) => {
    const b1 = a1 - a0, b2 = a2 - a0, b3 = a4 - a0, b4 = a3 - a2 - a1 + a0, b5 = a5 - a4 - a1 + a0, b6 = a6 - a4 - a2 + a0, b7 = a7 - a6 - a5 - a3 + a1 + a2 + a4 - a0;
    return a0 + b1 * u + b2 * v + b3 * w + b4 * u * v + b5 * u * w + b6 * v * w + b7 * u * v * w;
  };
  // value + exact partial derivatives: o.v, o.dx, o.dy, o.dz
  N.g = function (x, y, z, o) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    x -= X; y -= Y; z -= Z;
    const xi = X & 255, yi = Y & 255, zi = Z & 255, u = fade(x), v = fade(y), w = fade(z);
    const du = 30 * x * x * (x * (x - 2) + 1), dv = 30 * y * y * (y * (y - 2) + 1), dw = 30 * z * z * (z * (z - 2) + 1);
    const A = p[xi] + yi, AA = p[A] + zi, AB = p[A + 1] + zi, B = p[xi + 1] + yi, BA = p[B] + zi, BB = p[B + 1] + zi;
    const h0 = p[AA] & 15, h1 = p[BA] & 15, h2 = p[AB] & 15, h3 = p[BB] & 15, h4 = p[AA + 1] & 15, h5 = p[BA + 1] & 15, h6 = p[AB + 1] & 15, h7 = p[BB + 1] & 15;
    const n0 = grad(h0, x, y, z), n1 = grad(h1, x - 1, y, z), n2 = grad(h2, x, y - 1, z), n3 = grad(h3, x - 1, y - 1, z);
    const n4 = grad(h4, x, y, z - 1), n5 = grad(h5, x - 1, y, z - 1), n6 = grad(h6, x, y - 1, z - 1), n7 = grad(h7, x - 1, y - 1, z - 1);
    const k1 = n1 - n0, k2 = n2 - n0, k3 = n4 - n0, k4 = n3 - n2 - n1 + n0, k5 = n5 - n4 - n1 + n0, k6 = n6 - n4 - n2 + n0, k7 = n7 - n6 - n5 - n3 + n1 + n2 + n4 - n0;
    o.v = n0 + k1 * u + k2 * v + k3 * w + k4 * u * v + k5 * u * w + k6 * v * w + k7 * u * v * w;
    o.dx = tri(GXT[h0], GXT[h1], GXT[h2], GXT[h3], GXT[h4], GXT[h5], GXT[h6], GXT[h7], u, v, w) + du * (k1 + k4 * v + k5 * w + k7 * v * w);
    o.dy = tri(GYT[h0], GYT[h1], GYT[h2], GYT[h3], GYT[h4], GYT[h5], GYT[h6], GYT[h7], u, v, w) + dv * (k2 + k4 * u + k6 * w + k7 * u * w);
    o.dz = tri(GZT[h0], GZT[h1], GZT[h2], GZT[h3], GZT[h4], GZT[h5], GZT[h6], GZT[h7], u, v, w) + dw * (k3 + k5 * u + k6 * v + k7 * u * v);
    return o;
  };
  return N;
}

const GC = 4;                  // entrainment cell size (sim units)
const HDR = 16;                // snapshot header bytes: u32 n, u32 pad, f64 t
const WAKE_CHUNK = 8;          // wake entries per bounding box (a fast ball's whole history box covers every particle: the chunks do not)
const WAKE_FS = [0, 0.5];      // the lab pushes a wake entry at the step start and the step middle

function makeGrid(x0, x1, y0, y1, z0, z1, extra) {
  const GX = Math.ceil((x1 - x0) / GC) + 2 + extra, GY = Math.ceil((y1 - y0) / GC) + 2 + extra, GZ = Math.ceil((z1 - z0) / GC) + 2 + extra;
  const G = new Float32Array(GX * GY * GZ);
  return { gx0: x0, gy0: y0, gz0: z0, GX, GY, GZ, G, G2: new Float32Array(G.length), box: null, ix0: 1e9, ix1: -1, iy0: 1e9, iy1: -1, iz0: 1e9, iz1: -1 };
}

export class FlameSim3D {
  constructor({ balls, params = FLAME3D_KNOBS, seed = 7, cap = 12000, air = "analytic", grid = { perBall: { side: 30, down: 30, up: 90 } }, strength = 1, t0 = 0 }) {
    this.P0 = params; this.dial = params.dial ?? DIAL; this.P = scaleParams(params, strength, this.dial); this.strength = strength;
    this.seed = seed; this.cap = cap; this.air = air === "exact" ? "exact" : "analytic"; this.t0 = t0;
    this.balls = balls.map((b) => {
      const P0 = {}, P1 = {};
      const vel = b.vel || ((t, o) => {   // central difference of pos, the lab's e = 1e-3
        const e = 1e-3; b.pos(t - e, P0); b.pos(t + e, P1);
        o.vx = (P1.x - P0.x) / (2 * e); o.vy = (P1.y - P0.y) / (2 * e); o.vz = (P1.z - P0.z) / (2 * e); return o;
      });
      return { r: b.r, pos: b.pos, vel, sizeK: b.sizeK || null, salt: b.salt || 0 };
    });
    const nb = this.balls.length, F = Float32Array, C = cap;
    this.x = new F(C); this.y = new F(C); this.z = new F(C); this.vx = new F(C); this.vy = new F(C); this.vz = new F(C);
    this.mass = new F(C); this.age = new F(C); this.life = new F(C); this.size = new F(C); this.kind = new Uint8Array(C); this.owner = new Uint8Array(C);
    // compaction order; the lab's eleven arrays first, then owner
    this.arrs = [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.age, this.life, this.size, this.kind, this.mass, this.owner];
    // entrainment grids
    this.cleanG2 = !grid.box || !!grid.cleanG2;   // grid.box = the lab's stale-G2 quirk (parity) unless grid.cleanG2
    if (grid.box) {
      const b = grid.box; this.perBall = false;
      this.grids = [makeGrid(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, 0)];
    } else {
      const g = grid.perBall || { side: 30, down: 30, up: 90 }; this.perBall = true; this.pb = g;
      this.grids = this.balls.map(() => makeGrid(0, 2 * g.side, 0, g.down + g.up, 0, 2 * g.side, 2));
    }
    // wake: one history ring per ball (Float64 so the arithmetic matches the lab's plain numbers)
    const wc = Math.ceil(this.P.wakeTime * 3 * 2 / DT) + 8;
    this.W = this.balls.map(() => ({
      cap: wc, head: 0, count: 0, x: new Float64Array(wc), y: new Float64Array(wc), z: new Float64Array(wc),
      vx: new Float64Array(wc), vy: new Float64Array(wc), vz: new Float64Array(wc), rw: new Float64Array(wc), t: new Float64Array(wc),
      x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, rmax: 0,
      ck: new Float64Array(Math.ceil(wc / WAKE_CHUNK) * 7),   // per chunk of WAKE_CHUNK entries (oldest first): x0 x1 y0 y1 z0 z1 rmax
    }));
    this.acc = new Float64Array(nb); this.eAcc = new Float64Array(nb);
    this.A = {}; this.S = {}; this.G3 = {}; this.G4 = {}; this.tmp = {};
    this.onBirth = null;   // optional debug hook (k, ballIndex, tau, S), called right after a particle is placed
    this.jumps = 0;
    this.reset();
  }
  reset() {
    this.n = 0; this.t = this.t0; this.oy = 0; this.acc.fill(0); this.eAcc.fill(0);
    for (const g of this.grids) { g.G.fill(0); g.box = null; }
    for (const w of this.W) { w.head = 0; w.count = 0; }
    this.rng = mulberry32(this.seed * 7919 + 5); this.noise = makePerlin3(this.seed + 11);
  }
  dispose() {
    this.arrs = null; this.x = this.y = this.z = this.vx = this.vy = this.vz = this.mass = this.age = this.life = this.size = this.kind = this.owner = null;
    this.grids = null; this.W = null; this.balls = null; this.n = 0;
  }
  setStrength(s) { this.strength = s; this.P = scaleParams(this.P0, s, this.dial); }

  // ---- air: the curl of a 3-component, 2-octave noise potential that rides the air ----
  _psi(i, X, Yy, Z, ev1, ev2, s1, s2, fn) {
    const N = this.noise, o = i * 31.7;
    return s1 * N(X / s1 + o + 0.37 * ev1, Yy / s1 - 0.61 * ev1, Z / s1 + o * 0.5 + 0.7 * ev1)
      + fn * N(X / s2 + 41.7 + o, Yy / s2 + 0.53 * ev2, Z / s2 - o - 0.8 * ev2);
  }
  _airExact(x, y, z, t, out) {
    const P = this.P, s1 = P.turbScale, s2 = s1 * 0.42, e = 0.6, fn = P.fine * s2;
    const Y = y - this.oy, ev1 = t * P.turbEvolve, ev2 = t * P.turbEvolve * 2.1;
    const a0 = this._psi(0, x, Y, z, ev1, ev2, s1, s2, fn), a1 = this._psi(1, x, Y, z, ev1, ev2, s1, s2, fn), a2 = this._psi(2, x, Y, z, ev1, ev2, s1, s2, fn);
    const d0y = (this._psi(0, x, Y + e, z, ev1, ev2, s1, s2, fn) - a0) / e, d0z = (this._psi(0, x, Y, z + e, ev1, ev2, s1, s2, fn) - a0) / e;
    const d1x = (this._psi(1, x + e, Y, z, ev1, ev2, s1, s2, fn) - a1) / e, d1z = (this._psi(1, x, Y, z + e, ev1, ev2, s1, s2, fn) - a1) / e;
    const d2x = (this._psi(2, x + e, Y, z, ev1, ev2, s1, s2, fn) - a2) / e, d2y = (this._psi(2, x, Y + e, z, ev1, ev2, s1, s2, fn) - a2) / e;
    const k = P.turb * 0.8;
    out.tx = (d2y - d1z) * k; out.ty = (d0z - d2x) * k; out.tz = (d1x - d0y) * k;
  }
  // the same field with exact derivatives: d psi / d(x) = g1.dx + fine * g2.dx (the 1/s1 and 1/s2 chain factors fold into 'fine')
  _airAnalytic(x, y, z, t, out) {
    const P = this.P, s1 = P.turbScale, s2 = s1 * 0.42, g = this.noise.g, G = this.G3, H = this.G4, fine = P.fine;
    const Y = y - this.oy, ev1 = t * P.turbEvolve, ev2 = t * P.turbEvolve * 2.1;
    const X1 = x / s1 + 0.37 * ev1, Y1 = Y / s1 - 0.61 * ev1, Z1 = z / s1 + 0.7 * ev1, X2 = x / s2 + 41.7, Y2 = Y / s2 + 0.53 * ev2, Z2 = z / s2 - 0.8 * ev2;
    // component i has offset o = i * 31.7 in the first octave's x (+o), z (+o/2) and the second's x (+o), z (-o)
    let o = 0;
    g(X1, Y1, Z1, G); g(X2, Y2, Z2, H);
    const d0y = G.dy + fine * H.dy, d0z = G.dz + fine * H.dz;
    o = 31.7; g(X1 + o, Y1, Z1 + o * 0.5, G); g(X2 + o, Y2, Z2 - o, H);
    const d1x = G.dx + fine * H.dx, d1z = G.dz + fine * H.dz;
    o = 63.4; g(X1 + o, Y1, Z1 + o * 0.5, G); g(X2 + o, Y2, Z2 - o, H);
    const d2x = G.dx + fine * H.dx, d2y = G.dy + fine * H.dy;
    const k = P.turb * 0.8;
    out.tx = (d2y - d1z) * k; out.ty = (d0z - d2x) * k; out.tz = (d1x - d0y) * k;
  }
  // ---- wake: every ball's history, summed and normalised once; a history is scanned only near its box ----
  _wake(x, y, z, t, out) {
    let wx = 0, wy = 0, wz = 0, ws = 0; const P = this.P, W = this.W;
    for (let i = 0; i < W.length; i++) {
      const w = W[i]; if (!w.count) continue;
      const g = 2.01 * w.rmax;
      if (x < w.x0 - g || x > w.x1 + g || y < w.y0 - g || y > w.y1 + g || z < w.z0 - g || z > w.z1 + g) continue;
      const ck = w.ck, cap = w.cap, nch = (w.count + WAKE_CHUNK - 1) / WAKE_CHUNK | 0;
      for (let ch = 0; ch < nch; ch++) {   // a chunk whose box (grown by 2 rw) misses the particle holds no entry within 2 rw: skipped, same sums, same order
        const o = ch * 7, gc = 2.01 * ck[o + 6];
        if (x < ck[o] - gc || x > ck[o + 1] + gc || y < ck[o + 2] - gc || y > ck[o + 3] + gc || z < ck[o + 4] - gc || z > ck[o + 5] + gc) continue;
        const c0 = ch * WAKE_CHUNK, c1 = Math.min(w.count, c0 + WAKE_CHUNK); let j = w.head + c0; if (j >= cap) j -= cap;
        for (let c = c0; c < c1; c++, j = j + 1 === cap ? 0 : j + 1) {
          // the x term alone already past 2 rw: d2 (a sum of non-negative floats) is too, so the entry is skipped exactly as before
          const rw = w.rw[j], r2 = rw * rw, q4 = 4 * r2, ex = (x - w.x[j]) ** 2; if (ex > q4) continue;
          const d2 = ex + (y - w.y[j]) ** 2 + (z - w.z[j]) ** 2; if (d2 > q4) continue;
          const K = Math.exp(-d2 / r2), dec = Math.exp(-(t - w.t[j]) / P.wakeTime);
          wx += w.vx[j] * K * dec; wy += w.vy[j] * K * dec; wz += w.vz[j] * K * dec; ws += K;
        }
      }
    }
    const nrm = P.wake / Math.max(1, ws); out.wx = wx * nrm; out.wy = wy * nrm; out.wz = wz * nrm;
  }
  // entrainment: air drawn HORIZONTALLY (x and z) toward the hot column, from the blurred 3D heat grid of the particle's owner
  _pull(x, y, z, out, g) {
    const ix = Math.round((x - g.gx0) / GC), iy = Math.round((y - g.gy0) / GC), iz = Math.round((z - g.gz0) / GC);
    out.px = 0; out.pz = 0;
    if (ix < 1 || iz < 1 || iy < 0 || ix >= g.GX - 1 || iz >= g.GZ - 1 || iy >= g.GY) return;
    const GX = g.GX, GXY = GX * g.GY, i = iz * GXY + iy * GX + ix, G = g.G;
    let dx = (G[i + 1] - G[i - 1]) * 1.2, dz = (G[i + GXY] - G[i - GXY]) * 1.2;
    const m = Math.hypot(dx, dz); if (m > 1) { dx /= m; dz /= m; }
    out.px = this.P.converge * dx; out.pz = this.P.converge * dz;
  }
  _buildGrids(t0) {
    const grids = this.grids, tmp = this.tmp;
    for (let gi = 0; gi < grids.length; gi++) {
      const g = grids[gi], G = g.G, GXY = g.GX * g.GY;
      if (g.box) {
        const b = g.box, G2 = g.G2;
        for (let z = b[4]; z <= b[5]; z++) for (let y = b[2]; y <= b[3]; y++) {
          G.fill(0, z * GXY + y * g.GX + b[0], z * GXY + y * g.GX + b[1] + 1);
          // the lab never clears G2: its blur reads stale G2 one cell outside the new box. Kept for parity (grid.box); perBall is clean.
          if (this.cleanG2) G2.fill(0, z * GXY + y * g.GX + b[0], z * GXY + y * g.GX + b[1] + 1);
        }
      }
      g.box = null; g.ix0 = 1e9; g.ix1 = -1; g.iy0 = 1e9; g.iy1 = -1; g.iz0 = 1e9; g.iz1 = -1;
      if (this.perBall) {   // re-anchor on the ball, snapped to the cell size (cell edges stay on a fixed world lattice)
        const b = this.balls[gi], pb = this.pb; b.pos(t0, tmp);
        g.gx0 = Math.floor((tmp.x - pb.side) / GC) * GC; g.gy0 = Math.floor((tmp.y - pb.down) / GC) * GC; g.gz0 = Math.floor((tmp.z - pb.side) / GC) * GC;
      }
    }
    const perBall = this.perBall, kind = this.kind, owner = this.owner, xs = this.x, ys = this.y, zs = this.z, age = this.age, life = this.life, mass = this.mass;
    for (let k = 0; k < this.n; k++) {
      if (kind[k] !== 0) continue;
      const g = perBall ? grids[owner[k]] : grids[0];
      const ix = Math.round((xs[k] - g.gx0) / GC), iy = Math.round((ys[k] - g.gy0) / GC), iz = Math.round((zs[k] - g.gz0) / GC);
      if (ix < 0 || iy < 0 || iz < 0 || ix >= g.GX || iy >= g.GY || iz >= g.GZ) continue;
      g.G[iz * g.GX * g.GY + iy * g.GX + ix] += (1 - age[k] / life[k]) * mass[k];
      if (ix < g.ix0) g.ix0 = ix; if (ix > g.ix1) g.ix1 = ix; if (iy < g.iy0) g.iy0 = iy; if (iy > g.iy1) g.iy1 = iy; if (iz < g.iz0) g.iz0 = iz; if (iz > g.iz1) g.iz1 = iz;
    }
    for (const g of grids) {
      if (g.ix1 < 0) { g.box = null; continue; }
      const GX = g.GX, GY = g.GY, GZ = g.GZ, GXY = GX * GY, G = g.G, G2 = g.G2;
      const x0 = Math.max(0, g.ix0 - 1), x1 = Math.min(GX - 1, g.ix1 + 1), y0 = Math.max(0, g.iy0 - 1), y1 = Math.min(GY - 1, g.iy1 + 1), z0 = Math.max(0, g.iz0 - 1), z1 = Math.min(GZ - 1, g.iz1 + 1);
      g.box = [x0, x1, y0, y1, z0, z1];
      const at = (A, x, y, z) => (x < 0 || y < 0 || z < 0 || x >= GX || y >= GY || z >= GZ ? 0 : A[z * GXY + y * GX + x]);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = z * GXY + y * GX + x; G2[i] = (2 * G[i] + at(G, x - 1, y, z) + at(G, x + 1, y, z)) / 4; }
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = z * GXY + y * GX + x; G[i] = (2 * G2[i] + at(G2, x, y - 1, z) + at(G2, x, y + 1, z)) / 4; }
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = z * GXY + y * GX + x; G2[i] = (2 * G[i] + at(G, x, y, z - 1) + at(G, x, y, z + 1)) / 4; }
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = z * GXY + y * GX + x; G[i] = 1 - Math.exp(-G2[i] * 1.3 / 4); }
    }
  }
  _move(k, h, t, A) {
    const P = this.P, a = this.age[k], kd = this.kind[k], x = this.x[k], y = this.y[k], z = this.z[k];
    if (this.air === "exact") this._airExact(x, y, z, t, A); else this._airAnalytic(x, y, z, t, A);
    this._wake(x, y, z, t, A);
    this._pull(x, y, z, A, this.perBall ? this.grids[this.owner[k]] : this.grids[0]);
    const wm = Math.hypot(A.wx, A.wy, A.wz);
    let cpl = Math.min(1, a / P.turbAge); cpl = Math.min(1, cpl * cpl + wm * P.wakeTurb / 100);
    const riseK = kd === 1 ? 0.55 : 0.35 + 0.65 * Math.min(1, a / P.riseAccel) + P.riseAge * a / this.life[k];
    const txv = A.px + A.tx * cpl + A.wx, tyv = P.rise * riseK + A.ty * cpl + A.wy, tzv = A.pz + A.tz * cpl + A.wz;
    const tau = kd === 1 ? P.tau * 2 : P.tau, f = Math.exp(-h / tau);
    const nvx = txv + (this.vx[k] - txv) * f, nvy = tyv + (this.vy[k] - tyv) * f, nvz = tzv + (this.vz[k] - tzv) * f;
    this.x[k] = x + 0.5 * (this.vx[k] + nvx) * h; this.y[k] = y + 0.5 * (this.vy[k] + nvy) * h; this.z[k] = z + 0.5 * (this.vz[k] + nvz) * h;
    this.vx[k] = nvx; this.vy[k] = nvy; this.vz[k] = nvz; this.age[k] = a + h;
  }
  // a point in the ball's body (not only its surface), uniform direction; false = rejected
  _sample(b, tau, rng, o) {
    const r = b.r(tau); if (!(r > 0)) return false;
    const zz = 2 * rng() - 1, ph = rng() * Math.PI * 2, q = Math.sqrt(1 - zz * zz);
    const nx = q * Math.cos(ph), ny = q * Math.sin(ph), nz = zz, rr = (r + 0.3) * (0.35 + 0.65 * Math.cbrt(rng()));
    b.pos(tau, o); b.vel(tau, o);
    o.x += rr * nx; o.y += rr * ny; o.z += rr * nz; o.nx = nx; o.ny = ny; o.nz = nz;
    return true;
  }
  _spawn(bi, kind, tau, t1, A, S, mass = 1) {
    if (this.n >= this.cap) return;
    const P = this.P, rng = this.rng, b = this.balls[bi];
    if (!this._sample(b, tau, rng, S)) return;
    const k = this.n++;
    this.kind[k] = kind; this.owner[k] = bi; this.x[k] = S.x; this.y[k] = S.y; this.z[k] = S.z;
    const out = P.emitOut * (0.6 + 0.8 * rng());
    this.vx[k] = S.vx * P.inherit + S.nx * out + (rng() - 0.5) * 6;
    this.vy[k] = S.vy * P.inherit + S.ny * out + (rng() - 0.5) * 6;
    this.vz[k] = S.vz * P.inherit + S.nz * out + (rng() - 0.5) * 6;
    if (kind === 1) { this.vx[k] += (rng() - 0.5) * 40; this.vz[k] += (rng() - 0.5) * 40; this.vy[k] += 20 + 30 * rng(); }
    this.age[k] = 0; this.mass[k] = mass;
    this.life[k] = kind === 1 ? 0.8 + 0.9 * rng() : P.life * (0.7 + 0.6 * rng());
    this.size[k] = kind === 1 ? 1 : 0.75 + 0.5 * rng();
    if (kind === 0 && b.sizeK) this.size[k] *= b.sizeK(tau);
    if (this.onBirth) this.onBirth(k, bi, tau, S);
    this._move(k, t1 - tau, tau, A);   // finish the rest of this step from its birth instant
  }
  /** One DT. frozen: t advances, nothing moves, nothing is born (wake, grids and accumulators stay as they were). */
  step({ frozen = false } = {}) {
    const t0 = this.t, t1 = t0 + DT;
    if (frozen) { this.t = t1; return; }
    const P = this.P, A = this.A, S = this.S, nb = this.balls.length, tmp = this.tmp, W = this.W;
    this._buildGrids(t0);
    for (let i = 0; i < nb; i++) {
      const b = this.balls[i], w = W[i];
      for (let q = 0; q < WAKE_FS.length; q++) {
        const f = WAKE_FS[q], tt = t0 + f * DT, r = b.r(tt); if (!(r > 0)) continue;
        if (w.count === w.cap) { w.head = (w.head + 1) % w.cap; w.count--; }
        const j = (w.head + w.count) % w.cap; w.count++;
        b.pos(tt, tmp); b.vel(tt, tmp);
        w.x[j] = tmp.x; w.y[j] = tmp.y; w.z[j] = tmp.z; w.vx[j] = tmp.vx; w.vy[j] = tmp.vy; w.vz[j] = tmp.vz; w.rw[j] = r * 1.8; w.t[j] = tt;
      }
      while (w.count && t0 - w.t[w.head] > P.wakeTime * 3) { w.head = (w.head + 1) % w.cap; w.count--; }
      if (w.count) {   // box of the history, for the cheap reject in _wake
        let x0 = 1e30, x1 = -1e30, y0 = 1e30, y1 = -1e30, z0 = 1e30, z1 = -1e30, rm = 0;
        const ck = w.ck;
        for (let c = 0, j = w.head; c < w.count; c++, j = j + 1 === w.cap ? 0 : j + 1) {
          if (w.x[j] < x0) x0 = w.x[j]; if (w.x[j] > x1) x1 = w.x[j]; if (w.y[j] < y0) y0 = w.y[j]; if (w.y[j] > y1) y1 = w.y[j];
          if (w.z[j] < z0) z0 = w.z[j]; if (w.z[j] > z1) z1 = w.z[j]; if (w.rw[j] > rm) rm = w.rw[j];
          const o = (c / WAKE_CHUNK | 0) * 7;
          if (c % WAKE_CHUNK === 0) { ck[o] = ck[o + 1] = w.x[j]; ck[o + 2] = ck[o + 3] = w.y[j]; ck[o + 4] = ck[o + 5] = w.z[j]; ck[o + 6] = w.rw[j]; }
          else {
            if (w.x[j] < ck[o]) ck[o] = w.x[j]; if (w.x[j] > ck[o + 1]) ck[o + 1] = w.x[j]; if (w.y[j] < ck[o + 2]) ck[o + 2] = w.y[j]; if (w.y[j] > ck[o + 3]) ck[o + 3] = w.y[j];
            if (w.z[j] < ck[o + 4]) ck[o + 4] = w.z[j]; if (w.z[j] > ck[o + 5]) ck[o + 5] = w.z[j]; if (w.rw[j] > ck[o + 6]) ck[o + 6] = w.rw[j];
          }
        }
        w.x0 = x0; w.x1 = x1; w.y0 = y0; w.y1 = y1; w.z0 = z0; w.z1 = z1; w.rmax = rm;
      }
    }
    let w = 0; const arrs = this.arrs, na = arrs.length;
    for (let k = 0; k < this.n; k++) {
      if (this.age[k] + DT >= this.life[k]) continue;
      if (w !== k) for (let a = 0; a < na; a++) arrs[a][w] = arrs[a][k];
      this._move(w, DT, t0, A); w++;
    }
    this.n = w;
    this.oy += P.rise * 0.55 * DT;   // the eddies rise with the mean gas (world up)
    const tm = t0 + DT / 2, N = this.noise;
    for (let i = 0; i < nb; i++) {
      const b = this.balls[i], r = b.r(tm); if (!(r > 0)) continue;
      const pn = 17.7 * i, br = Math.max(0.05, 1 + P.pulse * (N(tm * 7, 3.3 + pn, 9.1) * 1.6 + 0.6 * N(tm * 13, 7.7 + pn, 1.3)));
      b.vel(tm, tmp);
      const base = 2 * Math.PI * r * P.rate * br, dash = Math.hypot(tmp.vx, tmp.vy, tmp.vz) * P.perPx, rate = base + dash;
      const mass = (base + dash * P.dashMass) / Math.max(1e-6, rate);
      this.acc[i] += rate * DT; let m = Math.floor(this.acc[i]); this.acc[i] -= m;
      for (let q = 0; q < m; q++) this._spawn(i, 0, t0 + DT * (q + this.rng()) / m, t1, A, S, mass);
      this.eAcc[i] += P.embers * DT; m = Math.floor(this.eAcc[i]); this.eAcc[i] -= m;
      for (let q = 0; q < m; q++) this._spawn(i, 1, t0 + DT * this.rng(), t1, A, S);
    }
    this.t = t1;
  }
  /** Whole steps up to t. frozenAt(t0) -> bool freezes a step. More than maxCatchUp behind: jump (time skips, matter is dropped). */
  advanceTo(t, frozenAt, maxCatchUp = 3) {
    if (t < this.t - 1e-9) { this.seek(t); return; }
    let steps = Math.floor((t - this.t) / DT + 1e-9);
    if (steps > maxCatchUp) { this.t += (steps - maxCatchUp) * DT; steps = maxCatchUp; this.jumps++; this._clearMatter(); }
    for (let i = 0; i < steps; i++) this.step({ frozen: frozenAt ? !!frozenAt(this.t) : false });
  }
  _clearMatter() {
    this.n = 0; for (const g of this.grids) { g.G.fill(0); g.box = null; } for (const w of this.W) { w.head = 0; w.count = 0; }
  }
  /** reset() and step from t0 to t: deterministic, the same as having stepped there. */
  seek(t) { this.reset(); while (this.t < t - 1e-9) this.step(); }

  /** The live slice packed into one ArrayBuffer: header (u32 n, f64 t at byte 8), x y z vx vy vz age life size mass (f32), kind, owner (u8). */
  snapshot(buf) {
    const n = this.n, need = HDR + 40 * n + 2 * n;
    if (!buf || buf.byteLength < need) buf = new ArrayBuffer(need);
    const dv = new DataView(buf); dv.setUint32(0, n, true); dv.setUint32(4, 0, true); dv.setFloat64(8, this.t, true);
    let o = HDR;
    for (const a of [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.age, this.life, this.size, this.mass]) { new Float32Array(buf, o, n).set(a.subarray(0, n)); o += 4 * n; }
    new Uint8Array(buf, o, n).set(this.kind.subarray(0, n)); o += n;
    new Uint8Array(buf, o, n).set(this.owner.subarray(0, n));
    return buf;
  }
  /** Views over a snapshot buffer: { n, t, x, y, z, vx, vy, vz, age, life, size, mass, kind, owner }. */
  static unpack(buf) {
    const dv = new DataView(buf), n = dv.getUint32(0, true), out = { n, t: dv.getFloat64(8, true) }; let o = HDR;
    for (const k of ["x", "y", "z", "vx", "vy", "vz", "age", "life", "size", "mass"]) { out[k] = new Float32Array(buf, o, n); o += 4 * n; }
    out.kind = new Uint8Array(buf, o, n); o += n; out.owner = new Uint8Array(buf, o, n);
    return out;
  }
}
