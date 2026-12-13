// Round-banner scroll: the ONE timeline + the off-thread bakes (gate 3; ported from tools/handoffs/ascension-banner-gate2
// timeline.js, flame.js and motion.html's static layers — the approved gate-2 look, not a redesign).
// Pure: no DOM, no PIXI, no Foundry. Runs in flame-bake-worker.js (kind "scroll-flame" / "scroll-sheet"), and in Node.
// Effect px = 2 stage px; stage = 1920x1080; origin = the plate's centre-bottom, stage (960, 422).
import { DT, FlameSim } from "../shared/particle-flame/flame-sim.js";
import { FlameField } from "../shared/particle-flame/flame-field.js";
import { FRAGMENT_PRESET } from "../shared/particle-flame/preset-fragment.js";
import { despeckle, rlePack } from "../shared/particle-flame/bake.js";

export const PX = 2, OX = 960, OY = 422, HW = 245, PH = 68, ROLL_W = 7, ROLL_TOP = -PH - 9;
export const REGION = Object.freeze({ x0: 400, y0: 230, w: 1120, h: 340 });            // the sheet's stage region
export const FLAME_FRAME = Object.freeze({ w: 600, h: 350, ox: -300, oy: -280 });      // effect px round the origin
export const KEY_RANGE = Object.freeze({ min: -0.6, span: 2 });                       // the key texture's 16-bit encoding
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutCubic = (p) => 1 - Math.pow(1 - clamp01(p), 3);
const easeOutSine = (p) => Math.sin((clamp01(p) * Math.PI) / 2);
const inOutSine = (p) => -(Math.cos(Math.PI * clamp01(p)) - 1) / 2;
export const smooth = (a, b, x) => { const p = clamp01((x - a) / (b - a)); return p * p * (3 - 2 * p); };

/* ── the timeline (B = cfg.timings) ── */
export function rollHalf(t, B) {
  const R0 = ROLL_W + 1, RT = 200;
  if (t < B.burstEnd) return R0;
  if (t < B.openFast) return R0 + (RT - R0) * easeOutCubic((t - B.burstEnd) / (B.openFast - B.burstEnd));
  const p = clamp01((t - B.openFast) / (B.holdEnd - B.openFast));
  return RT + (HW - RT) * (0.5 * p + 0.5 * easeOutSine(p));
}
export const rollSpeed = (t, B) => (rollHalf(t + 0.004, B) - rollHalf(t - 0.004, B)) / 0.008;
export function burnF(t, B) {
  if (t < B.exitStart) return -9;
  const p = clamp01((t - B.exitStart) / (B.exitEnd - B.exitStart));
  return -0.38 + 1.4 * (0.25 * inOutSine(p) + 0.75 * p);
}
const burnRate = (t, B) => (t < B.exitStart || t > B.exitEnd ? 0 : (burnF(t + 0.004, B) - burnF(t - 0.004, B)) / 0.008);
const seamClimb = (t, B) => burnRate(t, B) / (0.55 / PH);
export function rollBurn(t, B) {
  return smooth(B.burstEnd - 0.06, B.burstEnd + 0.08, t) * (1 + 0.35 * (1 - smooth(B.openFast - 0.25, B.openFast + 0.35, t)))
    * (1 - 0.3 * smooth(B.openFast, B.holdEnd - 0.4, t))
    * (1 + 0.9 * smooth(B.charge, B.exitStart, t)) * (1 - smooth(B.exitStart + 0.1, B.exitStart + 0.35, t));
}
export const burstK = (t, B) => smooth(0, 0.04, t) * (1 - smooth(B.burstEnd - 0.02, B.burstEnd + 0.1, t));
/** The sheet's per-frame uniforms (motion.html renderFrame): burn front, exit charge, reveal glow. */
export function sheetState(t, B) {
  return { R: rollHalf(t, B) * PX, f: burnF(t, B), charge: smooth(B.charge, B.exitStart, t) * (1 - smooth(B.exitStart, B.exitStart + 0.15, t)),
    fresh: 1 - smooth(B.openFast + 0.4, B.holdEnd, t), fr: Math.floor(t * 60) };
}

export function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, s = 0, oct = 4) {
  let v = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
/** When an effect cell lets go on exit: feet up + ends in + ragged, so the title's centre-top burns last. */
export function keyAt(ex, ey) {
  const h = -ey / PH, u = Math.min(1.08, Math.abs(ex) / HW);
  return 0.55 * h + 0.25 * (1 - u) + 0.16 * (vnoise(ex * 0.07, ey * 0.07, 5) - 0.5) + 0.025 * (hash2(ex, ey, 9) - 0.5);
}
const SEAL = { cx: 0, cy: 35, r: 25 };
const inPlate = (ex, ey, R) => ey >= -PH && ey < 0 && Math.abs(ex) < R;
const inRoll = (ex, ey, R) => { const ax = Math.abs(ex); return ey >= -PH - 9 && ey < 9 && ax >= R - ROLL_W && ax < R + ROLL_W; };
const inSeal = (ex, ey) => Math.hypot(ex - SEAL.cx, ey - SEAL.cy) < SEAL.r + 1.5 || (ey >= 0 && ey < SEAL.cy && (Math.abs(ex - 10) < 1.5 || Math.abs(ex + 10) < 1.5));

/** Configs that share this key share one flame bake (the title never touches the flame): III/II/IV-VII, I, Crystal. */
export function flameBakeKey(cfg) {
  const B = cfg.timings, F = cfg.flame;
  return [cfg.numeral ? "seal" : "noseal", F.heat, F.rise, F.hemFlame ? 1 : 0, B.burstEnd, B.openFast, B.holdEnd, B.charge, B.exitStart, B.exitEnd, B.end].join("|");
}

/* ── the flame bake (flame.js, gate 2 behaviour; one sim step = 1/60 s, one slot every 60/hz steps) ── */
export function bakeScrollFlame(cfg, { hz = 30, until = null } = {}) {
  const t0 = Date.now(), B = cfg.timings, hot = cfg.flame.heat, riseK = cfg.flame.rise, end = until ?? B.end;
  const cells = [];
  for (let ey = -PH - 4; ey < SEAL.cy + SEAL.r + 2; ey++) for (let ex = -HW - ROLL_W; ex < HW + ROLL_W; ex++) {
    if (inPlate(ex, ey, HW) || inRoll(ex, ey, HW) || (cfg.numeral && inSeal(ex, ey))) cells.push(ex, ey, keyAt(ex, ey));
  }
  const CELLS = Float32Array.from(cells), NC = CELLS.length / 3;
  const comp = { c: 0, rl: 0, seam: 0, hem: 0, R: 0, vR: 0, f: -9, climb: 0 };
  let seam = new Int16Array(4096), seamN = 0;
  const buildSeam = (t) => {
    comp.f = burnF(t, B); seamN = 0; comp.climb = seamClimb(t, B);
    if (comp.f < -1) return;
    for (let i = 0; i < NC; i++) {
      const d = CELLS[3 * i + 2] - comp.f; if (d < 0.004 || d >= 0.05) continue;
      if (2 * seamN + 2 > seam.length) { const s2 = new Int16Array(seam.length * 2); s2.set(seam); seam = s2; }
      seam[2 * seamN] = CELLS[3 * i]; seam[2 * seamN + 1] = CELLS[3 * i + 1]; seamN++;
    }
  };
  const source = {
    kind: "round-banner-scroll", salt: 3, speed: () => 0,
    bounds: () => ({ x0: -HW - 10, y0: -PH - 10, x1: HW + 10, y1: 60 }),
    surface(t) {
      comp.c = burstK(t, B) * 520 * hot; comp.rl = rollBurn(t, B) * 210 * hot;
      comp.R = rollHalf(t, B); comp.vR = rollSpeed(t, B);
      buildSeam(t); comp.seam = seamN;
      comp.hem = cfg.flame.hemFlame ? smooth(B.openFast, B.openFast + 0.4, t) * (1 - smooth(B.exitStart, B.exitStart + 0.2, t)) * comp.R * 1.6 : 0;
      return comp.c + 2 * comp.rl + comp.seam + comp.hem;
    },
    sample(tau, rng, s) {
      const tot = comp.c + 2 * comp.rl + comp.seam + comp.hem; if (tot <= 0) return false;
      let r = rng() * tot; s.vx = 0; s.vy = 0;
      if ((r -= comp.c) < 0) {                                   // the closed scroll bursts, its top strongest
        const y = -PH - 4 + rng() * (PH + 6), hgt = -y / PH;
        if (rng() > 0.2 + 0.8 * hgt * hgt) return false;
        const a = rng() + rng() - 1; s.x = a * 22; s.y = y - 4 * (1 - Math.abs(a)); s.nx = a; s.ny = -0.9; s.vy = -520 * hot * (1 - 0.5 * Math.abs(a)) / (0.85 / 0.12);
        return true;
      }
      for (const side of [-1, 1]) {                              // a roll + the sheet's leading edge beside it
        if ((r -= comp.rl) >= 0) continue;
        const y = ROLL_TOP + 5 + rng() * (PH + 6), hgt = Math.max(0, -y / PH);
        if (rng() > 0.03 + 0.97 * Math.pow(hgt, 2.2)) return false;
        s.x = side * (comp.R - ROLL_W - 7 + rng() * (2 * ROLL_W + 7)); s.y = y; s.nx = side * 0.6; s.ny = -0.8; s.vx = side * comp.vR;
        return true;
      }
      if ((r -= comp.seam) < 0) {                                // seam tongues, in clumps of mixed size
        if (!seamN) return false;
        const i = Math.floor(rng() * seamN), cx = seam[2 * i];
        const clump = smooth(0.45, 0.75, 0.65 * vnoise(cx * 0.028, tau * 3, 31) + 0.35 * vnoise(cx * 0.09, tau * 7, 33));
        if (rng() > 0.03 + 0.97 * clump) return false;
        s.x = cx + rng(); s.y = seam[2 * i + 1] + rng(); s.nx = 0; s.ny = -1; s.vy = -comp.climb;
        return true;
      }
      s.x = (rng() - 0.5) * 2 * comp.R; s.y = -PH - 0.5; s.nx = 0; s.ny = -1;   // the last round's hem
      return rng() < smooth(0.5, 0.75, vnoise(s.x * 0.035, tau * 2.5, 37));
    },
  };
  const P0 = { ...FRAGMENT_PRESET, glow: 0.3, embers: 0, splat: 3.1, gain: 0.3, inherit: 0.85 };
  const box = { x0: -300, y0: -280, w: 600, h: 350 };
  const sim = new FlameSim({ source, params: P0, seed: 21, box, cap: 14000, air: "analytic", strength: 1 });
  const field = new FlameField(box);
  sim.wk = [{ t: 0, x: 0, y: 0, vx: 0, vy: 0, rw: 1 }];        // keeps wake() called: the rolls' dragged air + the seam updraft
  sim.wake = function (x, y, t, out) {
    let wx = 0, wy = 0; const v = comp.vR;
    if (Math.abs(v) > 0.5) for (const side of [-1, 1]) {
      const dx = x - side * comp.R; if (dx > 40 || dx < -40) continue;
      const hy = ROLL_TOP - y; wx += side * v * Math.exp(-(dx * dx) / 196) * (hy <= 0 ? 1 : Math.exp(-hy / 26));
    }
    if (comp.f > -1 && Math.abs(x) < HW + ROLL_W && y > ROLL_TOP - 30 && y < SEAL.cy + SEAL.r) {
      const d = keyAt(Math.round(x), Math.round(y)) - comp.f;
      if (d > -0.08 && d < 0.22) wy -= (comp.climb * 1.05 + 30) * smooth(-0.08, 0, d) * (1 - smooth(0.12, 0.22, d));
    }
    out.wx = wx; out.wy = wy;
  };
  sim.P.wakeTurb = 0.05;
  const starve = () => {                                         // flame gas over burnt-out sheet has no fuel: it cools fast
    if (comp.f < -1) return;
    for (let k = 0; k < sim.n; k++) {
      if (sim.kind[k] !== 0) continue;
      const x = sim.x[k], y = sim.y[k];
      if (y > SEAL.cy + SEAL.r || Math.abs(x) > HW + ROLL_W) continue;
      const d = keyAt(Math.round(x), y < -PH ? -PH : Math.round(y)) - comp.f;
      if (d < -0.03) sim.age[k] += DT * (y < -PH ? 3 : 5) * smooth(0.03, 0.12, -d);
    }
  };
  const tuneP = (t) => {
    const burst = 1 - smooth(B.burstEnd, B.burstEnd + 0.25, t), burn = smooth(B.exitStart, B.exitStart + 0.1, t) * (1 - smooth(B.exitEnd, B.exitEnd + 0.15, t)), P = sim.P;
    P.rise = P0.rise * (1 + 1.5 * burst * hot + 0.4 * burn) * riseK;
    P.life = P0.life * (1 + 0.25 * burst) * (1 - 0.45 * burn);
    P.emitOut = P0.emitOut * (1 + 2 * burn); P.riseAccel = P0.riseAccel * (1 - 0.6 * burn);
    P.turb = P0.turb * (1 + 0.9 * burn + 0.8 * burst) * hot;
    P.converge = P0.converge * (1 + 1.4 * burn);
    P.stretch = P0.stretch * (1 - 0.7 * smooth(B.burstEnd - 0.05, B.burstEnd + 0.05, t) * (1 - smooth(B.openFast - 0.2, B.openFast + 0.1, t))) * (1 - 0.6 * burn);
    P.embers = (5 + 60 * burst + 190 * burn) * hot;
  };
  const SOUL = ["#ffffff", "#dcffd2", "#a6ff9c", "#5dff6e", "#3cd66c", "#22a86c", "#178066", "#11524a", "#0c2c28"]
    .map((h) => { const v = parseInt(h.slice(1), 16); return ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0; });
  const look = { ramp: SOUL, bands: P0.bands, outline: P0.outline, glowColor: P0.glowColor, glowK: 0.85, sim, emberBig: 0.25, emberGlow: 0.5 };
  const F = FLAME_FRAME, frame = { ...F, color: new Uint32Array(F.w * F.h), light: new Uint32Array(F.w * F.h) };
  const N = Math.floor(end * hz + 1e-9) + 1, slots = new Array(N), half = new Uint32Array((F.w / 2) * (F.h / 2));
  let bytes = 0, peak = 0;
  for (let i = 0; i < N; i++) {
    const t = i / hz;
    while (sim.t < t - 1e-9) { tuneP(sim.t); sim.beginSpan(sim.t, sim.t + DT); sim.step(); sim.endSpan(); starve(); }
    if (sim.n > peak) peak = sim.n;
    frame.color.fill(0); frame.light.fill(0);
    if (t > 0) {
      field.splat(sim, sim.P); field.finish(sim.P);
      field.paint(frame, 0, 0, sim.P, { ...look, embers: false });
      despeckle(frame.color, F.w, F.h, 5, field.rectC);
      field.paint(frame, 0, 0, sim.P, { ...look, flame: false, light: false });
    }
    paintAsh(frame.color, t, B);
    halfLight(frame.light, half);
    slots[i] = { color: rlePack(frame.color), light: rlePack(half) };
    bytes += slots[i].color.byteLength + slots[i].light.byteLength;
  }
  sim.dispose(); field.dispose();
  return { slots, N, hz, frame: { ...F }, lightScale: 2, stats: { ms: Date.now() - t0, bytes, peak } };
}
/** The light is a soft halo: kept at half resolution (2x2 mean, LINEAR on screen) — 19 MB -> ~5 MB a bake (round I). */
function halfLight(L, out) {
  const W = FLAME_FRAME.w, w = W / 2, h = FLAME_FRAME.h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * W + 2 * x, a = L[i], b = L[i + 1], c = L[i + W], d = L[i + W + 1];
    if (!(a | b | c | d)) { out[y * w + x] = 0; continue; }
    let v = 0xff000000;
    for (let s = 0; s < 24; s += 8) v |= ((((a >>> s) & 255) + ((b >>> s) & 255) + ((c >>> s) & 255) + ((d >>> s) & 255)) >> 2) << s;
    out[y * w + x] = v >>> 0;
  }
}
/** motion.html ash(): dark flakes + soul sparks, on effect px, only where the flame left the pixel empty (flame on top). */
function paintAsh(C, t, B) {
  const age0 = t - B.exitStart, F = FLAME_FRAME;
  if (age0 < 0.1) return;
  const put = (ex, ey, a, r, g, b) => { const x = ex - F.ox, y = ey - F.oy; if (x < 0 || y < 0 || x >= F.w || y >= F.h || C[y * F.w + x]) return; C[y * F.w + x] = ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0; };
  for (let i = 0; i < 70; i++) {
    const born = hash2(i, 5, 91) * 0.6; if (age0 < born) continue;
    const a = age0 - born, life = 1 - a / 1.1; if (life <= 0) continue;
    const x = 480 + hash2(i, 6, 91) * 960 + Math.sin(a * 5 + i) * 10, y = 420 - hash2(i, 7, 91) * 120 - a * (50 + 40 * hash2(i, 8, 91));
    const ex = Math.round(x / 2) - 480, ey = Math.round(y / 2) - 211, s = 1 + Math.floor(hash2(i, 9, 91) * 3);
    if (hash2(i, 10, 91) > 0.5) put(ex, ey, life, 93, 255, 110);
    for (let dy = 0; dy < s - 1; dy++) for (let dx = 0; dx < s; dx++) put(ex + dx, ey + dy, 0.9 * life, 10, 14, 12);
  }
}

/* ── the static sheet layers (motion.html 1-4), RGBA bytes ── */
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
function blur(src, r, W, H, passes = 2) {
  const a = Float32Array.from(src), b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x <= r; x++) s += a[o + Math.max(0, Math.min(W - 1, x))];
      for (let x = 0; x < W; x++) { b[o + x] = s / (2 * r + 1); s += a[o + Math.min(W - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, Math.min(H - 1, y)) * W + x];
      for (let y = 0; y < H; y++) { a[y * W + x] = s / (2 * r + 1); s += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x]; } }
  }
  return a;
}
/**
 * masks: { title: Uint8Array (REGION w*h alpha of the title drawn in black, motion.html maskOf), numeral: same for the
 * seal's numeral or null }. -> { parch (REGION RGBA), roll (32x190 RGBA, its centre x 15, top stage y 262), seal
 * (140x136 RGBA at stage (890, 418)) | null, key (REGION/2 RGBA: R,G = the 16-bit burn key of each effect cell) }
 */
export function buildScrollSheet(cfg, masks) {
  const { x0: RX0, y0: RY0, w: RW, h: RH } = REGION, idx = (x, y) => (y - RY0) * RW + (x - RX0);
  const C = { top: hex("#10301c"), mid: hex("#071a0e"), bot: hex("#04110a"), char: hex("#040604"), deep: hex("#2bd96b"), hot: hex("#5dff6e"), mint: hex("#dcffd2"),
    ink: hex(cfg.colors.ink), hem: hex(cfg.colors.hem), hemShadow: cfg.colors.hemShadow ? hex(cfg.colors.hemShadow) : null };
  const AGED = hex("#1b1f15"), PL = { y0: 286, y1: 422, cx: 960 };
  const M = Float32Array.from(masks.title, (v) => v / 255), Mb6 = blur(M, 6, RW, RH);
  const notch = (x, s) => { const h = hash2(x >> 4, s, 4); return h > 0.86 ? (h - 0.86) * 40 * Math.sin(((x & 15) / 16) * Math.PI) : 0; };
  const edgeT = (x) => PL.y0 + 4.5 * (fbm(x * 0.025, 1.5, 3) - 0.5) * 2 + notch(x, 1), edgeB = (x) => PL.y1 + 4.5 * (fbm(x * 0.025, 7.5, 3) - 0.5) * 2 - notch(x, 2);
  const parch = new Uint8ClampedArray(RW * RH * 4), hw = cfg.colors.hemWidth ?? 1;
  for (let y = RY0 + 1; y < RY0 + RH - 1; y++) for (let x = RX0 + 1; x < RX0 + RW - 1; x++) {
    if (Math.abs(x - PL.cx) >= 2 * HW) continue;
    const et = edgeT(x), eb = edgeB(x); if (y < et || y >= eb) continue;
    const v = (y - PL.y0) / 136;
    let c = v < 0.55 ? mix(C.top, C.mid, v / 0.55) : mix(C.mid, C.bot, (v - 0.55) / 0.45);
    c = mul(mix(c, AGED, 0.3), 1.45 * (0.5 + 0.95 * fbm(x / 70, y / 40, 1)));
    const st = fbm(x / 26, y / 22, 13); if (st > 0.62) c = mul(c, 1 - 1.6 * (st - 0.62));
    c = mul(c, 1 + 0.34 * (fbm(x * 0.5, y * 0.07, 3, 3) - 0.5) + 0.12 * (hash2(x, y, 6) - 0.5));
    c = mul(c, 1 + 0.12 * Math.sin(((x - PL.cx) / 150) * Math.PI + 2 * fbm(x / 300, 3, 8)));
    const dE = Math.min(y - et, eb - y);
    c = mix(c, mix(hex("#2a2210"), C.char, smooth(4, 0, dE)), 0.9 * Math.exp(-dE / 9));
    if (dE < 1.6 && hash2(x, y >> 1, 12) > 0.965) c = C.hot;
    c = mul(c, 1 - 0.5 * Mb6[idx(x, y)]);
    const dt = Math.round(y - et), db = Math.round(eb - y), stitch = ((x + 3) % 12) < 7;
    if (stitch && ((dt >= 11 && dt < 11 + hw) || (db >= 12 && db < 12 + hw))) c = C.hem;
    else if (stitch && (dt === 11 + hw || db === 11)) c = C.hemShadow ? mix(c, C.hemShadow, 0.8) : mul(c, 0.45);
    const i = idx(x, y) * 4; parch[i] = c[0]; parch[i + 1] = c[1]; parch[i + 2] = c[2]; parch[i + 3] = 255;
  }
  const roll = new Uint8ClampedArray(32 * 190 * 4); {
    const r = 13, yt = 272, yb = 436, cx = 15, RSY = 262;
    for (let y = yt - 5; y < yb + 5; y++) for (let x = 0; x < 32; x++) {
      const nx = (x - cx) / r; if (Math.abs(nx) > 1) continue;
      const nz = Math.sqrt(1 - nx * nx), cap = y < yt + 4 * nz ? -1 : y > yb - 4 * nz ? 1 : 0;
      if (y < yt - 4 * nz || y > yb + 4 * nz) continue;
      const lam = Math.max(0, -nx * 0.6 + nz * 0.7) + 0.06, spec = Math.pow(Math.max(0, 1 - Math.abs(nx + 0.35) * 4), 3);
      let c = add(mul(mix(hex("#2a3a26"), AGED, 0.4), 0.45 + lam), [90, 110, 85], 0.35 * spec);
      c = mul(c, 0.86 + 0.28 * fbm(x / 4, y / 30, 7));
      if (cap) { const ry = (y - (cap < 0 ? yt : yb)) / 4, d = Math.hypot(nx, ry); c = mul(hex("#20281b"), 0.7 + 0.5 * Math.abs(Math.sin(d * 14 + Math.atan2(ry, nx) * 0.5))); }
      const ch = fbm(x / 5, y / 8, 21) + (yb - y) / (yb - yt) * 0.42;
      if (ch > 0.8) c = mix(c, C.char, 0.88);
      if (ch > 0.88 && hash2(x, y, 23) > 0.86) c = mix(C.hot, C.mint, hash2(x, y, 24));
      const i = ((y - RSY) * 32 + x) * 4; roll[i] = c[0]; roll[i + 1] = c[1]; roll[i + 2] = c[2]; roll[i + 3] = 255;
    }
  }
  let seal = null;
  if (cfg.numeral && masks.numeral) {
    const W = { body: "#1d7d3b", highlight: "#b4ffba", ribbon: "#123a20", ...(cfg.colors.seal ?? {}) };
    const cx = 960, cy = 492, r0 = 50, H = new Float32Array(RW * RH), nm = Float32Array.from(masks.numeral, (v) => v / 255), nmb = blur(nm, 1, RW, RH);
    const rad = (x, y) => r0 + 3.2 * (fbm(Math.atan2(y - cy, x - cx) * 2 + 9, 2, 31) - 0.5) * 2;
    for (let y = cy - 58; y < cy + 58; y++) for (let x = cx - 58; x < cx + 58; x++) {
      const d = Math.hypot(x - cx, y - cy), rr = rad(x, y); if (d >= rr) continue;
      let h = 3 * Math.sqrt(1 - (d / rr) ** 2) + (d < rr - 7 ? 1.6 : 0);
      const ring = Math.abs(d - (rr - 11));
      if (ring < 2.2) h += 1.4 * (1 - ring / 2.2) * (0.6 + 0.4 * Math.abs(Math.sin(Math.atan2(y - cy, x - cx) * 9)));
      H[idx(x, y)] = h - 2.6 * nmb[idx(x, y)];
    }
    const Lv = (() => { const v = [-0.5, -0.7, 0.62], l = Math.hypot(...v); return v.map((q) => q / l); })();
    seal = new Uint8ClampedArray(140 * 136 * 4);
    const put = (x, y, c) => { const i = ((y - 418) * 140 + (x - 890)) * 4; seal[i] = c[0]; seal[i + 1] = c[1]; seal[i + 2] = c[2]; seal[i + 3] = 255; };
    for (const sx of [940, 980]) for (let y = 420; y < 448; y++) for (let x = sx - 2; x <= sx + 2; x++) put(x, y, mul(hex(W.ribbon), (((x + y) % 5) < 2 ? 0.7 : 1) * (1.1 - Math.abs(x - sx) * 0.2)));
    for (let y = cy - 58; y < cy + 58; y++) for (let x = cx - 58; x < cx + 58; x++) {
      const i = idx(x, y); if (H[i] <= 0 && Math.hypot(x - cx, y - cy) >= rad(x, y)) continue;
      const dx = (H[i + 1] - H[i - 1]) * 0.9, dy = (H[i + RW] - H[i - RW]) * 0.9, l = Math.hypot(dx, dy, 1), n = [-dx / l, -dy / l, 1 / l];
      const lam = Math.max(0, n[0] * Lv[0] + n[1] * Lv[1] + n[2] * Lv[2]), spec = Math.pow(Math.max(0, 2 * lam * n[2] - Lv[2]), 24);
      let c = add(mul(hex(W.body), 0.32 + 0.9 * lam), hex(W.highlight), 0.55 * spec);
      if (nm[i] > 0.05) c = mix(c, mix(C.deep, C.ink, smooth(0.5, 1, nm[i])), nm[i] * (cfg.flame.heat > 1 ? 0.95 : 0.75));
      put(x, y, c);
    }
  }
  const KW = RW / 2, KH = RH / 2, key = new Uint8ClampedArray(KW * KH * 4);
  for (let j = 0; j < KH; j++) for (let i = 0; i < KW; i++) {
    const u = Math.round(clamp01((keyAt(i + (RX0 - OX) / 2, j + (RY0 - OY) / 2) - KEY_RANGE.min) / KEY_RANGE.span) * 65535), o = (j * KW + i) * 4;
    key[o] = u >> 8; key[o + 1] = u & 255; key[o + 3] = 255;
  }
  return { parch, roll, seal, key, keyW: KW, keyH: KH };
}

/** The Worker's entry (flame-bake-worker.js): -> { reply, transfer }. */
export function scrollBannerWork(msg) {
  if (msg.kind === "scroll-flame") {
    const r = bakeScrollFlame(msg.cfg, msg.opts ?? {}), transfer = [];
    for (const s of r.slots) transfer.push(s.color.buffer, s.light.buffer);
    return { reply: { id: msg.id, ...r }, transfer };
  }
  const r = buildScrollSheet(msg.cfg, msg.masks);
  return { reply: { id: msg.id, ...r }, transfer: [r.parch.buffer, r.roll.buffer, r.key.buffer, ...(r.seal ? [r.seal.buffer] : [])] };
}
