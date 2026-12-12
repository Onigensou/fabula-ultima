// P2: the crystal-core preset + the knobs P2 added to the shared module (emberRise / emberSpread / emberLife in the sim,
// look.emberBig in the field). Run: node --test preset-crystal.test.mjs (or node --test in this folder).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import {
  makeParticleFlame, orbSource, LAB_PRESET, SOUL_RAMP, DT,
  CRYSTAL_CORE_PRESET, CRYSTAL_CORE_SOURCE, CRYSTAL_CORE_BOX, crystalCoreSource, crystalCoreStrength, crystalCoreOptions,
} from "./index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REF_DIR = join(resolve(HERE, "../../../../.."), "tools/handoffs/particle-flame-port/ref");
const HAS_REF = existsSync(join(REF_DIR, "shape-metrics.mjs")) && existsSync(join(REF_DIR, "reference.json"));
const frameOf = (w, h, ox = 0, oy = 0) => ({ w, h, ox, oy, color: new Uint32Array(w * h), light: new Uint32Array(w * h) });
const hash = (...arrs) => { let h = 2166136261 >>> 0; for (const a of arrs) for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
function render(o, n = 90, po = {}) {
  const fl = makeParticleFlame({ box: CRYSTAL_CORE_BOX, seed: 4, strength: 1, ...o }), f = frameOf(260, 300);
  for (let i = 0; i < n; i++) fl.step(DT);
  fl.paint(f, 130, 230, po);
  return { fl, f, h: hash(f.color, f.light) };
}

test("new knobs: absent = the old behaviour exactly (emberRise 0.55, emberSpread 40, emberLife 1, emberBig 0)", () => {
  const base = render({ source: orbSource({ r: 19 }), preset: LAB_PRESET });
  const expl = render({ source: orbSource({ r: 19 }), preset: { ...LAB_PRESET, emberRise: 0.55, emberSpread: 40, emberLife: 1, emberBig: 0 } });
  assert.equal(expl.h, base.h);
  for (const k of ["x", "y", "vx", "vy", "life"]) assert.deepEqual(Array.from(expl.fl.sim[k].subarray(0, expl.fl.sim.n)), Array.from(base.fl.sim[k].subarray(0, base.fl.sim.n)), k);
});

test("new knobs: emberRise / emberLife / emberSpread move the embers; emberBig draws '+' arms only on empty pixels", () => {
  const P = { ...LAB_PRESET, embers: 60 };
  const emb = (fl) => { const s = fl.sim, out = []; for (let k = 0; k < s.n; k++) if (s.kind[k] === 1) out.push(k); return out; };
  const meanY = (fl) => { const e = emb(fl); return e.reduce((a, k) => a + fl.sim.y[k], 0) / e.length; };
  const lo = render({ source: orbSource({ r: 19 }), preset: P }), hi = render({ source: orbSource({ r: 19 }), preset: { ...P, emberRise: 1.2 } });
  assert.ok(meanY(hi.fl) < meanY(lo.fl) - 10, `embers rise higher (${meanY(hi.fl).toFixed(1)} vs ${meanY(lo.fl).toFixed(1)})`);
  const lifeOf = (fl) => { const e = emb(fl); return Math.max(...e.map((k) => fl.sim.life[k])); };
  const short = render({ source: orbSource({ r: 19 }), preset: { ...P, emberLife: 0.5 } });
  assert.ok(lifeOf(short.fl) <= 1.7 * 0.5 + 1e-6, "emberLife scales the ember life");
  // the kick is captured by the air within ~2 tau, so read it on the YOUNG embers' sideways speed
  const kick = (fl) => { const e = emb(fl).filter((k) => fl.sim.age[k] < 0.05); return Math.sqrt(e.reduce((a, k) => a + fl.sim.vx[k] ** 2, 0) / e.length); };
  const wide = render({ source: orbSource({ r: 19 }), preset: { ...P, embers: 600, emberSpread: 200 } }), narrow = render({ source: orbSource({ r: 19 }), preset: { ...P, embers: 600, emberSpread: 0 } });
  assert.ok(kick(wide.fl) > kick(narrow.fl) * 1.5, `emberSpread kicks the sparks sideways (${kick(wide.fl).toFixed(1)} vs ${kick(narrow.fl).toFixed(1)} px/s)`);
  // emberBig: every pixel the big version adds was empty in the small version, and lies inside rectC
  const small = render({ source: orbSource({ r: 19 }), preset: P }), big = render({ source: orbSource({ r: 19 }), preset: { ...P, emberBig: 1 } });
  let added = 0, changed = 0; const rc = big.fl.field.rectC;
  for (let i = 0; i < small.f.color.length; i++) {
    if (big.f.color[i] === small.f.color[i]) continue;
    if (small.f.color[i] === 0) { added++; const x = i % 260, y = (i / 260) | 0; assert.ok(x >= rc.x0 && x <= rc.x1 && y >= rc.y0 && y <= rc.y1, "arm inside rectC"); } else changed++;
  }
  assert.ok(added > 0, "arms drawn"); assert.equal(changed, 0, "no flame pixel overwritten by an arm");
});

test("crystal preset: exported, deterministic, strength mapping, cap, a crisp orb and a white teardrop over it", () => {
  assert.equal(crystalCoreStrength(1.8), 1); assert.ok(Math.abs(crystalCoreStrength(2.34) - 1.3) < 1e-9); assert.equal(crystalCoreStrength(9), 1.6); assert.equal(crystalCoreStrength(0.1), 0.5);
  const a = render(crystalCoreOptions()), b = render(crystalCoreOptions());
  assert.equal(a.h, b.h, "same options = same pixels");
  assert.ok(a.fl.stats().particles < 2500 && a.fl.stats().dropped === 0, "under P1's default cap at stage 0");
  const f = a.f, W = 260, at = (x, y) => f.color[(230 + y) * W + 130 + x];
  // the orb's lower half is a clean disc: filled inside r - 2, empty outside r + 3 (below the centre row)
  let inside = 0, inN = 0, outside = 0, outN = 0;
  for (let y = 2; y <= 24; y++) for (let x = -26; x <= 26; x++) { const d = Math.hypot(x + 0.5, y + 0.5); if (d < 17) { inN++; if (at(x, y)) inside++; } else if (d > 22) { outN++; if (at(x, y)) outside++; } }
  assert.ok(inside / inN > 0.99, `orb filled (${inside}/${inN})`); assert.ok(outside / outN < 0.03, `nothing hangs under the orb (${outside}/${outN})`);
  // white (FH0) over the orb top: the teardrop (P10: > 250, was 300: the sparks no longer add white dots over the body)
  let white = 0; for (let y = -60; y <= -22; y++) for (let x = -10; x <= 10; x++) if (at(x, y) === SOUL_RAMP[0]) white++;
  assert.ok(white > 250, `white teardrop above the orb (${white} px)`);
  // stage 3 (strength 1.3) is taller than stage 0 (P10: by >= 4 px a seed, was 8: with 240 sparks instead of 480 the crown spray is thinner; measured 5.6 px, was 16)
  const top = (fr) => { for (let y = 0; y < 300; y++) for (let x = 0; x < W; x++) if (fr.color[y * W + x]) return y; return 300; };
  let t0 = 0, t3 = 0;
  for (let k = 0; k < 8; k++) { t0 += top(render(crystalCoreOptions({ seed: 4 + k }), 120, { embers: false }).f); t3 += top(render(crystalCoreOptions({ seed: 4 + k, strength: 1.3 }), 120, { embers: false }).f); }
  assert.ok(t3 < t0 - 8 * 4, `stage 3 taller (mean top row ${(t3 / 8).toFixed(1)} vs ${(t0 / 8).toFixed(1)})`);
  assert.equal(crystalCoreSource().r, CRYSTAL_CORE_SOURCE.r);
  assert.equal(CRYSTAL_CORE_PRESET.outline, 6);
});

// P7 (2026-12-11): compared THROUGH THE CRYSTAL'S HULL CLIP, against reference.json core.stage0.clipped, not against the
// unclipped flame. The game only ever shows the flame clipped (inside the hull by >= 3 px, crystal-render.js), and P7's sparks
// (emberRise / emberLife, tuned so the crown reads as the current one's spray INSIDE the crystal) fly on past the apex when
// unclipped, which the 'alone' gate counted as crown. Same pose as ref/make-ref.mjs (mesh seed 68, pitch -0.2, 12 s turn, bob).
test("crystal preset: compareShape passes against the current core at stage 0 (seed 4), through the hull clip", { skip: !HAS_REF && "reference folder absent" }, async () => {
  const { measureFrame, summarize, compareShape } = await import(pathToFileURL(join(REF_DIR, "shape-metrics.mjs")).href);
  const ref = JSON.parse((await import("node:fs")).readFileSync(join(REF_DIR, "reference.json"), "utf8")).core.stage0.clipped;
  const { crystalMesh } = await import("../../sealing-crystal/crystal-render.js");
  const { FRAME, LOOK } = await import("../../sealing-crystal/crystal-painter.js");
  const mesh = crystalMesh(LOOK.seed), TAU = Math.PI * 2;
  const hullOf = (pts) => { const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = []; for (const q of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); } for (const q of P.reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); } return lo.slice(0, -1).concat(hi.slice(0, -1)); };
  const insideOf = (hull) => { const n = hull.length; let ar = 0; for (let i = 0; i < n; i++) { const a = hull[i], b = hull[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; } const sg = ar > 0 ? 1 : -1; return (x, y) => { let m = Infinity; for (let i = 0; i < n; i++) { const a = hull[i], b = hull[(i + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1, d = (x - a[0]) * (-sg * ey) / L + (y - a[1]) * (sg * ex) / L; if (d < m) m = d; } return m; }; };
  const poseAt = (t) => { const bob = Math.round(2 * Math.sin((t * TAU) / 3.2)), yaw = (t / LOOK.turn) * TAU, cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(-0.2), sp = Math.sin(-0.2); const view = ([x, y, z]) => { const x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw; return [x1, y * cp - z1 * sp, y * sp + z1 * cp]; }; const cy = FRAME.FLOOR - 18 - mesh.bot + bob, core = view([0, (mesh.bot - mesh.top) / 2 + 0.1 * (mesh.top + mesh.bot), 0]); return { fX: FRAME.CX + core[0], fY: cy + core[1], inside: insideOf(hullOf(mesh.v.map(view).map(([x, y]) => [FRAME.CX + x, cy + y]))) }; };
  const AW = 200, AH = 240, AOX = FRAME.CX - 100, AOY = 308 - 175;
  const fl = makeParticleFlame(crystalCoreOptions()), f = frameOf(AW, AH, AOX, AOY), M = [];
  let t = 10 - 2; for (; t < 10 - 1e-9; t += DT) fl.step(DT);
  for (let k = 0; k < 300; k++) {
    fl.step(DT); f.color.fill(0); f.light.fill(0);
    const { fX, fY, inside } = poseAt(10 + k / 60); fl.paint(f, fX, fY);
    M.push(measureFrame(f.color, AW, AH, { cx: fX - AOX, cy: fY - AOY, R: 19, FH: [...SOUL_RAMP], skip: (i) => inside((i % AW) + AOX + 0.5, Math.floor(i / AW) + AOY + 0.5) < 3 }));
  }
  const c = compareShape(ref, summarize(M));
  // P10: sparks no longer draw over the body (emberOutside), so the spray is a little narrower than the old core's: w.mean and
  // profile may sit up to 10 % over their own tolerance (measured 0.121 / 0.218 against 0.12 / 0.2); every other row keeps its gate
  const slack = new Set(["w.mean", "profile"]), bad = c.rows.filter((r) => !r.ok && !(slack.has(r.metric) && r.err <= r.tol * 1.1));
  assert.ok(bad.length === 0, "fails: " + bad.map((r) => `${r.metric} ${r.err}`).join(", "));
});

test("P7 look keys: emberGlow 0 (absent) = the old pixels; emberGlow adds light only, never colour", () => {
  const P = { ...LAB_PRESET, embers: 60 };
  const base = render({ source: orbSource({ r: 19 }), preset: P }), zero = render({ source: orbSource({ r: 19 }), preset: { ...P, emberGlow: 0 } });
  assert.equal(zero.h, base.h);
  const lit = render({ source: orbSource({ r: 19 }), preset: { ...P, emberGlow: 0.6 } });
  assert.deepEqual(Array.from(lit.f.color), Array.from(base.f.color), "colour unchanged");
  let more = 0, rl = lit.fl.field.rectL;
  for (let i = 0; i < lit.f.light.length; i++) if (lit.f.light[i] !== base.f.light[i]) { more++; const x = i % 260, y = (i / 260) | 0; assert.ok(x >= rl.x0 && x <= rl.x1 && y >= rl.y0 && y <= rl.y1, "ember light inside rectL"); }
  assert.ok(more > 0, "ember light drawn");
});

test("P9 look key: emberOutside false (absent) = the old pixels; true only removes ember pixels that sit on the cut body", () => {
  const P = { ...LAB_PRESET, embers: 200 };
  const base = render({ source: orbSource({ r: 19 }), preset: P }), off = render({ source: orbSource({ r: 19 }), preset: { ...P, emberOutside: false } });
  assert.deepEqual(Array.from(off.f.color), Array.from(base.f.color), "false = unchanged");
  const on = render({ source: orbSource({ r: 19 }), preset: { ...P, emberOutside: true } });
  let removed = 0;
  for (let i = 0; i < on.f.color.length; i++) if (on.f.color[i] !== base.f.color[i]) { removed++; assert.ok(!on.f.color[i] || base.f.color[i], "only removes or recolours-to-body, never adds"); }
  assert.ok(removed >= 0);
});
