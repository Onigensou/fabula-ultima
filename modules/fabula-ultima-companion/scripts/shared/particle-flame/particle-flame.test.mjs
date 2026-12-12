// Particle flame (shared/particle-flame) unit tests. Run: node --test particle-flame.test.mjs
// Cost table (crystal-core orb, low / default / medium / high): PF_BENCH=1 node --test particle-flame.test.mjs
// The lab-parity tests need tools/handoffs/flame-particle-lab/ (a local folder, not shipped); they skip without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import {
  makeParticleFlame, orbSource, silhouetteSource, arcSource, FlameSim, FlameField, LAB_KNOBS, LAB_PRESET, SOUL_RAMP, STRENGTH,
  DT, makePerlin, mulberry32, scaleParams, clampBox,
} from "./index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, "../../../../..");
const LAB_DIR = join(DATA, "tools/handoffs/flame-particle-lab");
const HAS_LAB = existsSync(join(LAB_DIR, "flame-sim.js")) && existsSync(join(LAB_DIR, "flame-render.js"));

const frameOf = (w, h, ox = 0, oy = 0) => ({ w, h, ox, oy, color: new Uint32Array(w * h), light: new Uint32Array(w * h) });
const hash = (...arrs) => { let h = 2166136261 >>> 0; for (const a of arrs) for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
const CORE_BOX = { x0: -90, y0: -170, w: 180, h: 230 };   // the crystal's copy box round the core (crystal-render.js)
const DTS = [1 / 60, 1 / 60, 1 / 30, 0.004, 0.02, 1 / 60, 0.05, 1 / 144, 1 / 60, 0.1, 1 / 60, 1 / 60];
function runHash(o, n = 40) {
  const fl = makeParticleFlame(o), f = frameOf(260, 300);
  for (let i = 0; i < n; i++) fl.step(DTS[i % DTS.length]);
  fl.paint(f, 130, 230);
  return { h: hash(f.color, f.light), fl, f };
}
const flamePx = (f) => { let n = 0; for (let i = 0; i < f.color.length; i++) if (f.color[i]) n++; return n; };
const topRow = (f) => { for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.color[y * f.w + x]) return y; return f.h; };

test("ramp: the soul fire FH, hot first (same nine colours as soul-ball-fire and soul-fx-lib)", async () => {
  const a = await import(pathToFileURL(join(HERE, "../../sealing-crystal/soul-ball-fire.js")).href);
  const b = await import(pathToFileURL(join(HERE, "../../conflict-event/soul-fx/soul-fx-lib.js")).href);
  assert.deepEqual([...SOUL_RAMP], a.FH.map((c) => c >>> 0));
  assert.deepEqual([...SOUL_RAMP], b.FH.map((c) => c >>> 0));
});

test("determinism: same seed + same dt calls = same pixels; another seed differs", () => {
  const o = { source: orbSource({ r: 19 }), box: CORE_BOX, seed: 4 };
  const a = runHash(o), b = runHash({ ...o, source: orbSource({ r: 19 }) }), c = runHash({ ...o, source: orbSource({ r: 19 }), seed: 5 });
  assert.ok(flamePx(a.f) > 300, "a flame is drawn");
  assert.equal(a.h, b.h);
  assert.notEqual(a.h, c.h);
  // every air mode is deterministic too
  for (const air of ["exact", "grid"]) assert.equal(runHash({ ...o, air }).h, runHash({ ...o, source: orbSource({ r: 19 }), air }).h);
});

test("strength dial: 1 = the preset exactly; marks; default between LOW and MEDIUM; more strength = bigger flame", () => {
  const P = scaleParams(LAB_PRESET, 1);
  for (const k of Object.keys(LAB_KNOBS)) assert.equal(P[k], LAB_KNOBS[k], k);
  assert.deepEqual([STRENGTH.LOW, STRENGTH.MEDIUM, STRENGTH.HIGH], [0.6, 1, 1.4]);
  assert.ok(STRENGTH.DEFAULT > STRENGTH.LOW && STRENGTH.DEFAULT < STRENGTH.MEDIUM);
  const fl = makeParticleFlame({ source: orbSource({ r: 19 }), box: CORE_BOX, prewarm: 0 });
  assert.equal(fl.strength, STRENGTH.DEFAULT);
  const size = (s) => {
    const g = makeParticleFlame({ source: orbSource({ r: 19 }), box: CORE_BOX, strength: s }), f = frameOf(260, 300);
    let px = 0, top = 0, n = 0;
    for (let i = 0; i < 120; i++) { g.step(DT); if (i % 4) continue; f.color.fill(0); f.light.fill(0); g.paint(f, 130, 230, { embers: false }); px += flamePx(f); top += topRow(f); n++; }
    return { px: px / n, top: top / n, particles: g.stats().particles };
  };
  const lo = size(STRENGTH.LOW), md = size(STRENGTH.MEDIUM), hi = size(STRENGTH.HIGH);
  assert.ok(lo.px < md.px && md.px < hi.px, `drawn px grow: ${lo.px} ${md.px} ${hi.px}`);
  assert.ok(lo.top > md.top && md.top > hi.top, `crown rises: ${lo.top} ${md.top} ${hi.top}`);
  // setStrength takes effect and is clamped
  fl.setStrength(99); assert.equal(fl.strength, STRENGTH.MAX); fl.setStrength(-1); assert.equal(fl.strength, STRENGTH.MIN);
});

test("caps: the particle cap holds (emission skipped), the box is cut to the area cap", () => {
  const fl = makeParticleFlame({ source: orbSource({ r: 19 }), box: CORE_BOX, strength: 1.4, caps: { particles: 300 } });
  for (let i = 0; i < 60; i++) { fl.step(DT); assert.ok(fl.stats().particles <= 300); }
  assert.ok(fl.stats().dropped > 0, "emission was skipped at the cap");
  const { box, clamped } = clampBox({ x0: -100, y0: -300, w: 200, h: 400 }, 200 * 100);
  assert.ok(clamped); assert.equal(box.w * box.h, 20000); assert.equal(box.y0 + box.h, 100, "the bottom (the source) is kept");
  const g = makeParticleFlame({ source: orbSource({ r: 19 }), box: { x0: -100, y0: -300, w: 200, h: 400 }, caps: { area: 20000 } });
  assert.ok(g.stats().areaClamped); assert.equal(g.box.w * g.box.h, 20000);
  // painting near / past the frame's edges never writes outside it (the typed arrays would grow nothing, but check
  // nothing throws and only in-frame pixels are touched)
  const f = frameOf(50, 40, 10, 20);
  g.paint(f, 15, 30); g.paint(f, -500, -500); g.paint(f, 2000, 2000);
  assert.equal(f.color.length, 2000);
});

test("clock: whole 1/60 steps, catch-up capped at 6, a long gap is not replayed, pause, reset", () => {
  const fl = makeParticleFlame({ source: orbSource({ r: 8 }), prewarm: 0 });
  assert.equal(fl.step(1 / 120), 0); assert.equal(fl.step(1 / 120), 1);
  assert.equal(fl.step(0.2), 6, "catch-up capped");
  assert.equal(fl.step(5), 1, "a 5 s gap is one step, not 300");
  assert.equal(fl.stats().rebased, 1);
  const t = fl.stats().t;
  fl.pause(true); assert.equal(fl.step(0.1), 0); assert.equal(fl.stats().t, t); assert.ok(fl.stats().paused);
  fl.pause(false); assert.equal(fl.step(DT), 1);
  const p = makeParticleFlame({ source: orbSource({ r: 8 }) });
  assert.ok(p.stats().particles > 0, "prewarmed: not empty on the first frame");
  assert.ok(Math.abs(p.stats().t - 0.7) < 1e-9);
  const f = frameOf(120, 160); p.paint(f, 60, 130); assert.ok(flamePx(f) > 0);
  p.step(0.5); p.reset(); assert.ok(Math.abs(p.stats().t - 0.7) < 1e-9, "reset = fresh + prewarm");
  // msBudget: a budget of 0 stops a catch-up after its first step (and counts it)
  const b = makeParticleFlame({ source: orbSource({ r: 8 }), prewarm: 0, caps: { msBudget: 0 } });
  assert.equal(b.step(0.1), 1); assert.equal(b.stats().overBudget, 1);
});

test("dispose: everything released, later calls are no-ops", () => {
  const fl = makeParticleFlame({ source: orbSource({ r: 8 }) });
  const sim = fl.sim; fl.dispose();
  assert.equal(sim.x, null); assert.equal(fl.sim, null); assert.equal(fl.field, null);
  assert.equal(fl.step(DT), 0); fl.paint(frameOf(10, 10), 5, 5); fl.setStrength(1); fl.setSourceOffset(1, 1); fl.reset(); fl.dispose();
  const s = fl.stats(); assert.ok(s.disposed); assert.equal(s.particles, 0);
});

test("emission only at the source; sub-stepped along a moved source", () => {
  const sim = new FlameSim({ source: orbSource({ r: 10, weight: "uniform" }), box: { x0: -80, y0: -160, w: 200, h: 200 }, params: LAB_KNOBS });
  for (let i = 0; i < 30; i++) sim.step();
  // a fresh particle's birth point (px, py set to the birth point) lies in the orb (r + 0.3)
  let n = 0;
  for (let k = 0; k < sim.n; k++) if (sim.kind[k] === 0 && sim.age[k] < DT) { n++; assert.ok(Math.hypot(sim.px[k], sim.py[k]) <= 10.3 + 1e-4); }
  assert.ok(n > 10);
  // move the source 30 px in one step: births spread along the path, not in one clump at the end
  sim.beginSpan(sim.t, sim.t + DT); sim.setOffset(30, 0); sim.step(); sim.endSpan();
  let lo = 1e9, hi = -1e9, sum = 0, cnt = 0;
  for (let k = 0; k < sim.n; k++) if (sim.kind[k] === 0 && sim.age[k] < DT + 1e-6) { lo = Math.min(lo, sim.px[k]); hi = Math.max(hi, sim.px[k]); sum += sim.px[k]; cnt++; }
  // all at the end would span 19.7..40.3 (mean 30); spread along the path: about -10..40, mean about 15
  assert.ok(hi - lo > 35, `births span the path: ${lo.toFixed(1)}..${hi.toFixed(1)}`);
  assert.ok(Math.abs(sum / cnt - 15) < 5, `mean birth x ${(sum / cnt).toFixed(1)}`);
  // the api does the span itself
  const fl = makeParticleFlame({ source: orbSource({ r: 10 }) });
  fl.setSourceOffset(20, 0); fl.step(DT); assert.equal(fl.sim.offFromX, 20);
});

test("silhouette source: rim of the body, top 70 % only, flame above the head", () => {
  const w = 30, h = 60, mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const head = Math.hypot(x + 0.5 - 15, y + 0.5 - 10) < 8, body = y >= 16 && x >= 6 && x < 24;
    if (head || body) mask[y * w + x] = 1;
  }
  const src = silhouetteSource({ x: -15, y: -60, w, h, mask });
  assert.ok(src.rim > 60);
  const rng = mulberry32(1), s = {};
  let kept = 0;
  for (let i = 0; i < 4000; i++) {
    if (!src.sample(0, rng, s)) continue; kept++;
    const X = Math.floor(s.x + 15), Y = Math.floor(s.y + 60);
    assert.ok(!(X >= 0 && Y >= 0 && X < w && Y < h && mask[Y * w + X]), "born outside the body");
    assert.ok((Y - 2) / 60 <= 0.7 + 1e-9, "not from the lowest 30 %");
    assert.ok(Math.abs(Math.hypot(s.nx, s.ny) - 1) < 1e-5);
  }
  assert.ok(kept > 400);
  // the duck-typed in(X, Y) form (soul-fx-lib's makeSil) gives the same rim
  const src2 = silhouetteSource({ x: -15, y: -60, w, h, in: (X, Y) => X >= 0 && Y >= 0 && X < w && Y < h && mask[Y * w + X] === 1 });
  assert.equal(src2.rim, src.rim);
  const fl = makeParticleFlame({ source: src, strength: 1 }), f = frameOf(140, 260);
  fl.step(0.1); fl.paint(f, 70, 220);
  assert.ok(flamePx(f) > 100); assert.ok(topRow(f) < 220 - 60, "the flame rises above the head");
});

test("look: outline pass in FH6, halo only into light, bands from the ramp", () => {
  const preset = { ...LAB_PRESET, outline: 6 };
  const fl = makeParticleFlame({ source: orbSource({ r: 19 }), box: CORE_BOX, preset, strength: 1 }), f = frameOf(260, 300);
  fl.paint(f, 130, 230);
  const used = new Set(); for (const c of f.color) if (c) used.add(SOUL_RAMP.indexOf(c));
  assert.ok(used.has(6), "outline colour drawn"); assert.ok(![...used].some((i) => i < 0 || i === 5 || i > 6), `only bands 0..4 + outline: ${[...used]}`);
  let lit = 0; for (const c of f.light) if (c) lit++; assert.ok(lit > flamePx(f), "the halo spreads past the flame");
  // the written rectangles cover every written pixel
  const rc = fl.field.rectC, rl = fl.field.rectL;
  for (let i = 0; i < f.color.length; i++) {
    const x = i % f.w, y = (i / f.w) | 0;
    if (f.color[i]) assert.ok(x >= rc.x0 && x <= rc.x1 && y >= rc.y0 && y <= rc.y1, "colour inside rectC");
    if (f.light[i]) assert.ok(x >= rl.x0 && x <= rl.x1 && y >= rl.y0 && y <= rl.y1, "light inside rectL");
  }
  const g = frameOf(260, 300); fl.paint(g, 130, 230, { light: false }); assert.ok(g.light.every((c) => c === 0));
  const k = frameOf(260, 300); fl.paint(k, 130, 230, { glowK: 2 }); let s1 = 0, s2 = 0; for (let i = 0; i < f.light.length; i++) { s1 += f.light[i] & 255; s2 += k.light[i] & 255; } assert.ok(s2 > s1 * 1.5);
});

test("air: the analytic curl equals the noise's derivative; within a few % of the lab's finite differences", () => {
  const N = makePerlin(18), o = {}, r = mulberry32(3);
  for (let i = 0; i < 3000; i++) {
    const x = r() * 40 - 20, y = r() * 40 - 20, z = r() * 10, e = 1e-5;
    N.d(x, y, z, o);
    assert.ok(Math.abs(o.v - N(x, y, z)) < 1e-12);
    assert.ok(Math.abs((N(x + e, y, z) - N(x - e, y, z)) / (2 * e) - o.dx) < 1e-6);
    assert.ok(Math.abs((N(x, y + e, z) - N(x, y - e, z)) / (2 * e) - o.dy) < 1e-6);
  }
  const sim = new FlameSim({ source: orbSource({ r: 19 }), box: CORE_BOX }); sim.ox = 13.7; sim.oy = -55.2;
  const a = {}, b = {}; let se = 0, sv = 0;
  for (let i = 0; i < 5000; i++) { const x = -38 + 76 * r(), y = -148 + 176 * r(); sim.airExact(x, y, 1.3, a); sim.airAnalytic(x, y, 1.3, b); se += (a.tx - b.tx) ** 2 + (a.ty - b.ty) ** 2; sv += a.tx ** 2 + a.ty ** 2; }
  assert.ok(Math.sqrt(se / sv) < 0.06, `rel RMS ${Math.sqrt(se / sv)}`);
});

test("pure: no DOM / Foundry names in the source; runs inside a Worker with the same pixels", async () => {
  for (const f of ["flame-sim.js", "flame-field.js", "flame-sources.js", "index.js"]) {
    const src = readFileSync(join(HERE, f), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const bad of [/\bdocument\b/, /\bwindow\b/, /\bHTMLCanvas/, /\bOffscreenCanvas\b/, /\bgame\./, /\bHooks\b/, /\bfoundry\b/, /\bImageData\b/, /getContext/]) assert.ok(!bad.test(src), `${f} uses ${bad}`);
  }
  const url = pathToFileURL(join(HERE, "index.js")).href;
  const code = `
    const { parentPort } = require("node:worker_threads");
    import(${JSON.stringify(url)}).then((M) => {
      const fl = M.makeParticleFlame({ source: M.orbSource({ r: 19 }), box: { x0: -90, y0: -170, w: 180, h: 230 }, seed: 4 });
      const f = { w: 260, h: 300, ox: 0, oy: 0, color: new Uint32Array(260 * 300), light: new Uint32Array(260 * 300) };
      const D = ${JSON.stringify(DTS)};
      for (let i = 0; i < 40; i++) fl.step(D[i % D.length]);
      fl.paint(f, 130, 230);
      let h = 2166136261 >>> 0; for (const a of [f.color, f.light]) for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; }
      parentPort.postMessage({ h, hasDocument: typeof document !== "undefined" });
    }).catch((e) => parentPort.postMessage({ err: String(e && e.stack || e) }));`;
  const msg = await new Promise((res, rej) => { const w = new Worker(code, { eval: true }); w.once("message", (m) => { res(m); w.terminate(); }); w.once("error", rej); });
  assert.ok(!msg.err, msg.err); assert.equal(msg.hasDocument, false);
  assert.equal(msg.h, runHash({ source: orbSource({ r: 19 }), box: CORE_BOX, seed: 4 }).h);
});

// ---- parity with the flame particle lab (cases 1 and 3) ----
async function labCases() {
  const L = await import(pathToFileURL(join(LAB_DIR, "flame-sim.js")).href);
  const mk = (id, air, seed = 7) => {
    const c = L.makeCase(id), box = { x0: 0, y0: 0, w: c.W, h: c.H };
    const src = id === 1 ? arcSource({ x: c.cx, y: c.cy, rx: c.rx, ry: c.ry, surface: 15, salt: 1 }) : orbSource({ r: c.r, y: c.cy, weight: "uniform", path: { xAt: c.xAt, vAt: c.vAt }, salt: 3 });
    return { c, box, sim: new FlameSim({ source: src, params: LAB_KNOBS, seed, box, cap: 40000, air }), field: new FlameField(box), lab: new L.FlameSim(id, { ...L.DEFAULTS }, seed) };
  };
  return { L, mk };
}

test("lab parity: exact air = the lab's particles, bit for bit, every step (cases 1 and 3)", { skip: !HAS_LAB && "lab folder absent" }, async () => {
  const { mk } = await labCases();
  const keys = ["x", "y", "vx", "vy", "age", "life", "mass", "size", "kind"];
  for (const id of [1, 3]) {
    const { c, sim, lab } = mk(id, "exact");
    let steps = 0;
    while (lab.t < c.T_END - 1e-9) {
      lab.step(); sim.step(); steps++;
      assert.equal(sim.n, lab.n, `case ${id} step ${steps}: count`);
      assert.equal(sim.t, lab.t);
      for (const k of keys) for (let i = 0; i < lab.n; i++) if (!Object.is(sim[k][i], lab[k][i])) assert.fail(`case ${id} step ${steps}: ${k}[${i}] ${sim[k][i]} vs ${lab[k][i]}`);
    }
  }
});

test("lab parity: exact = the lab renderer's pixels (colour exact, halo within 1 per channel)", { skip: !HAS_LAB && "lab folder absent" }, async () => {
  // the lab renderer draws to a canvas: stub the few DOM calls it makes and catch its ImageData
  let captured = null;
  const ctx = { createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img) => { captured = img; }, drawImage() {}, fillRect() {}, fillText() {} };
  const fake = () => ({ width: 0, height: 0, getContext: () => ctx });
  const had = "document" in globalThis; globalThis.document = { createElement: fake };
  try {
    const { L, mk } = await labCases();
    const LR = await import(pathToFileURL(join(LAB_DIR, "flame-render.js")).href), R = LR.RAMPS.green;
    for (const id of [1, 3]) {
      const { c, sim, field, lab } = mk(id, "exact"), W = c.W, H = c.H, rend = LR.createRenderer(fake(), 1);
      const P0 = { ...L.DEFAULTS, glow: 0 }, P1 = { ...L.DEFAULTS };
      // the lab panel's ground and lump (cases 1/2), rebuilt here to composite the module's layers the same way
      const base = (D, t, front) => {
        const put = (x, y, col) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const j = (y * W + x) * 4; D[j] = col >> 16; D[j + 1] = (col >> 8) & 255; D[j + 2] = col & 255; };
        if (front === null) { for (let y = 0; y < H; y++) { const u = y / H, col = ((7 + 5 * u) << 16) | ((9 + 5 * u) << 8) | (15 + 6 * u); for (let x = 0; x < W; x++) put(x, y, col); } return; }
        if (c.kind !== "ember") return;
        const cx = c.cx, cy = c.cy + 2, rx = 8.5, ry = 3.6;
        for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
          const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy > 1 || (dy > 0.2) !== front) continue;
          put(x, y, dy < -0.45 && Math.abs(dx) < 0.8 ? R.H[Math.sin(t * 6 + x * 1.3) > 0 ? 3 : 4] : R.char);
        }
      };
      const blit = (fr, D) => { for (let i = 0; i < W * H; i++) { const v = fr.color[i]; if (v) { D[i * 4] = v & 255; D[i * 4 + 1] = (v >>> 8) & 255; D[i * 4 + 2] = (v >>> 16) & 255; } } };
      const look = { ramp: SOUL_RAMP, glowColor: LAB_PRESET.glowColor, sim };
      let frames = 0;
      while (lab.t < c.T_END - 1e-9) {
        lab.step(); sim.step(); frames++;
        rend.render(lab, P0, ["green"], false); const A = captured.data.slice();
        rend.render(lab, P1, ["green"], false); const Ag = captured.data;
        const D = new Uint8ClampedArray(W * H * 4), fb = frameOf(W, H), fe = frameOf(W, H);
        field.splat(sim, sim.P).finish(sim.P);
        field.paint(fb, 0, 0, sim.P, { ...look, embers: false }); field.paint(fe, 0, 0, sim.P, { ...look, flame: false, light: false });
        base(D, sim.t, null); base(D, sim.t, false); blit(fb, D); base(D, sim.t, true); blit(fe, D);
        for (let i = 0; i < W * H * 4; i++) if ((i & 3) !== 3 && D[i] !== A[i]) assert.fail(`case ${id} frame ${frames}: pixel ${i >> 2} differs`);
        for (let i = 0; i < W * H; i++) for (let ch = 0; ch < 3; ch++) {
          const j = i * 4 + ch; if (Ag[j] === 255) continue;   // clamped in the lab: not comparable
          const m = (fb.light[i] >>> (8 * ch)) & 255;
          // the lab rounds (Uint8ClampedArray), pixelfx light truncates: at most 1 apart
          assert.ok(Math.abs(Ag[j] - A[j] - Math.min(255 - A[j], m)) <= 1, `case ${id} frame ${frames}: light at ${i}`);
        }
      }
      assert.ok(frames > 200);
    }
  } finally { if (!had) delete globalThis.document; }
});

test("lab parity: the default (analytic) air draws the lab's flame (per-frame overlap, crown, width)", { skip: !HAS_LAB && "lab folder absent" }, async () => {
  const { mk } = await labCases();
  const masks = (id, air, seed) => {
    const { c, sim, field, box } = mk(id, air, seed), out = [];
    while (sim.t < c.T_END - 1e-9) {
      sim.step(); field.splat(sim, sim.P).finish(sim.P);
      const m = new Uint8Array(box.w * box.h); for (let i = 0; i < m.length; i++) m[i] = field.F[i] > sim.P.th4 ? 1 : 0;
      out.push(m);
    }
    return out;
  };
  const iou = (A, B) => { let s = 0; for (let f = 0; f < A.length; f++) { let I = 0, U = 0; for (let i = 0; i < A[f].length; i++) { if (A[f][i] & B[f][i]) I++; if (A[f][i] | B[f][i]) U++; } s += U ? I / U : 1; } return s / A.length; };
  for (const id of [1, 3]) {
    const lab = masks(id, "exact", 7), an = masks(id, "analytic", 7), other = masks(id, "exact", 8);
    const a = iou(lab, an), o = iou(lab, other);
    assert.ok(a > 0.95, `case ${id}: analytic vs lab IoU ${a.toFixed(3)}`);
    assert.ok(o < a - 0.3 || id === 3, `case ${id}: (another seed of the lab itself is far less alike: ${o.toFixed(3)})`);
  }
  // the port's still orb (default knobs, strength 1) vs the lab's case-3 orb after its stop (1.5..12 s): crown and
  // width of the cut flame within 1 px
  const measure = (sim, field, box, cx, cy) => {
    let top = 0, wd = 0, k = 0;
    while (sim.t < 12 - 1e-9) {
      sim.step(); if (sim.t <= 1.5) continue;
      field.splat(sim, sim.P).finish(sim.P);
      let t = 1e9, x0 = 1e9, x1 = -1e9;
      for (let y = field.by0; y <= field.by1; y++) for (let x = field.bx0; x <= field.bx1; x++) if (field.F[y * box.w + x] > sim.P.th4) { const X = x + box.x0 - cx, Y = y + box.y0 - cy; if (Y < t) t = Y; if (X < x0) x0 = X; if (X > x1) x1 = X; }
      top += t; wd += x1 - x0 + 1; k++;
    }
    return { crown: -top / k, w: wd / k };
  };
  const L3 = mk(3, "exact", 7), labM = measure(L3.sim, L3.field, L3.box, 330, 104);
  const box = { x0: -60, y0: -110, w: 120, h: 140 }, fl = makeParticleFlame({ source: orbSource({ r: 6, weight: "uniform" }), strength: 1, seed: 7, box, prewarm: 0 });
  const orbM = measure(fl.sim, new FlameField(box), box, 0, 0);
  assert.ok(Math.abs(orbM.crown - labM.crown) < 1, `crown ${orbM.crown.toFixed(2)} vs lab ${labM.crown.toFixed(2)}`);
  assert.ok(Math.abs(orbM.w - labM.w) < 1, `width ${orbM.w.toFixed(2)} vs lab ${labM.w.toFixed(2)}`);
});

// ---- cost (opt-in) ----
test("cost: crystal-core orb (r 19, its 180 x 230 box) at LOW / DEFAULT / MEDIUM / HIGH", { skip: !process.env.PF_BENCH && "set PF_BENCH=1" }, () => {
  const st = (a) => { const s = [...a].sort((x, y) => x - y), avg = a.reduce((x, y) => x + y, 0) / a.length; return `${avg.toFixed(2)} / ${s[Math.floor(s.length * 0.95)].toFixed(2)} / ${s[s.length - 1].toFixed(2)}`; };
  const airs = (process.env.PF_AIRS ?? "analytic").split(",");
  const rows = [];
  for (const air of airs) for (const [name, s] of [["LOW", STRENGTH.LOW], ["DEFAULT", STRENGTH.DEFAULT], ["MEDIUM", STRENGTH.MEDIUM], ["HIGH", STRENGTH.HIGH]]) {
    // warm the JIT on a throwaway flame first, so the first row is not the cold one
    const w = makeParticleFlame({ source: orbSource({ r: 19 }), strength: s, box: CORE_BOX, air }), fw = frameOf(608, 548);
    for (let i = 0; i < 240; i++) { w.step(DT); w.paint(fw, 304, 300); }
    const fl = makeParticleFlame({ source: orbSource({ r: 19 }), strength: s, box: CORE_BOX, air, seed: 4 }), f = frameOf(608, 548);
    const sim = [], fld = [], pnt = [], n = [];
    for (let i = 0; i < 660; i++) {
      fl.step(DT); f.color.fill(0); f.light.fill(0); fl.paint(f, 304, 300);
      const S = fl.stats(); if (i >= 60) { sim.push(S.simMs); fld.push(S.fieldMs); pnt.push(S.paintMs); n.push(S.particles); }
    }
    const both = sim.map((v, i) => v + fld[i] + pnt[i]);
    rows.push(`${air.padEnd(8)} ${name.padEnd(7)} s ${s.toFixed(1)}  particles ${Math.round(n.reduce((a, b) => a + b) / n.length)} (max ${Math.max(...n)})  sim ${st(sim)}  field ${st(fld)}  paint ${st(pnt)}  total ${st(both)}  ms avg/p95/worst`);
  }
  console.log("\n" + rows.join("\n"));
});
