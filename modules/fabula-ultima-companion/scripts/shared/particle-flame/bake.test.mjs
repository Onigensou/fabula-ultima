// P3: the fragment preset + the seamless loop baker. node --test bake.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { bakeFlameLoop, bakeFragmentLoop, bakeFragmentSteps, despeckle, rlePack, rleUnpack, maxParticleLife, seedFromId, isFrontParticle } from "./bake.js";
import { FRAGMENT_PRESET, FRAGMENT_STRENGTH, fragmentSource, fragmentBox } from "./preset-fragment.js";
import { FlameSim, FlameField, DT, orbSource, SOUL_RAMP } from "./index.js";
import * as IDX from "./index.js";

// a small body: a 24 x 60 capsule (head 16 px round over a torso), feet at the origin
function body(w = 24, h = 60) {
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const head = Math.hypot(x + 0.5 - w / 2, y + 0.5 - 8) < 8, torso = y >= 14 && Math.abs(x + 0.5 - w / 2) < w / 2 - Math.max(0, (y - 40) * 0.1);
    if (head || torso) mask[y * w + x] = 1;
  }
  return { x: -Math.round(w / 2), y: -h, w, h, mask };
}
const hash = (slots) => { let h = 2166136261; for (const s of slots) for (const a of [s.color, s.light]) for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return h >>> 0; };
const unpack = (s, n) => rleUnpack(s.color, new Uint32Array(n));
const delta = (a, b) => { let x = 0, u = 0; for (let i = 0; i < a.length; i++) { const p = a[i] !== 0, q = b[i] !== 0; if (p || q) { u++; if (p !== q) x++; } } return u ? x / u : 0; };

test("index re-exports the fragment preset and the baker", () => {
  assert.equal(IDX.FRAGMENT_PRESET, FRAGMENT_PRESET);
  assert.equal(IDX.bakeFragmentLoop, bakeFragmentLoop);
  assert.equal(IDX.fragmentSource, fragmentSource);
});

test("despeckle clears blobs under minPx only", () => {
  const w = 10, h = 6, c = new Uint32Array(w * h);
  const put = (x, y) => { c[y * w + x] = 0xff00ff00; };
  put(1, 1); put(2, 1);                                   // a 2 px bead
  for (let x = 5; x < 9; x++) { put(x, 2); put(x, 3); }   // an 8 px blob
  put(0, 5);                                              // 1 px
  assert.equal(despeckle(c, w, h, 5), 3);
  assert.equal(c[1 * w + 1], 0); assert.equal(c[5 * w + 0], 0); assert.notEqual(c[2 * w + 5], 0);
  assert.equal(c.filter((v) => v).length, 8);
});

test("bakeFragmentSteps gives the same slots in small pieces", () => {
  const S = body(), it = bakeFragmentSteps(S, { seed: 4 });
  let r, pieces = 0; const ms = [];
  for (;;) { const a = performance.now(); r = it.next(); ms.push(performance.now() - a); if (r.done) break; pieces++; }
  ms.sort((a, b) => a - b); const p95 = ms[Math.floor(ms.length * 0.95)];   // p95, not worst: a GC pause or a parallel test can land in any piece
  assert.equal(hash(r.value.slots), hash(bakeFragmentLoop(S, { seed: 4 }).slots));
  assert.ok(pieces > 200, `pieces ${pieces}`);
  assert.ok(p95 < 8, `p95 piece ${p95.toFixed(1)} ms`);
});

test("rlePack / rleUnpack round trip", () => {
  const a = new Uint32Array(1000); for (let i = 0; i < 1000; i += 7) a[i] = i * 2654435761 >>> 0; a[999] = 5; a[0] = 0;
  assert.deepEqual(rleUnpack(rlePack(a), new Uint32Array(1000)), a);
  assert.deepEqual(rleUnpack(rlePack(new Uint32Array(64)), new Uint32Array(64)), new Uint32Array(64));
});

test("bakes N = loop x hz slots in the fragment geometry, deterministic per seed", () => {
  const S = body();
  const a = bakeFragmentLoop(S, { seed: 4 }), b = bakeFragmentLoop(S, { seed: 4 }), c = bakeFragmentLoop(S, { seed: 5 });
  assert.equal(a.N, 60); assert.equal(a.slots.length, 60);
  assert.deepEqual(a.frame, { w: S.w + 80, h: S.h + 204 + 16, ox: S.x - 40, oy: S.y - 204 });
  assert.equal(hash(a.slots), hash(b.slots));
  assert.notEqual(hash(a.slots), hash(c.slots));
  assert.ok(a.stats.bytes > 0 && a.stats.particles.avg > 0);
  assert.ok(a.slots.every((s) => unpack(s, a.frame.w * a.frame.h).some((v) => v !== 0)), "every slot draws");
});

test("the loop is seamless: the wrap step changes the outline like any other step", () => {
  const S = body(), r = bakeFragmentLoop(S, { seed: 9, look: { embers: false } }), n = r.frame.w * r.frame.h;
  const f = r.slots.map((s) => unpack(s, n)), d = [];
  for (let i = 1; i < r.N; i++) d.push(delta(f[i - 1], f[i]));
  const wrap = delta(f[r.N - 1], f[0]), s = [...d].sort((x, y) => x - y), mean = d.reduce((p, q) => p + q, 0) / d.length;
  assert.ok(wrap <= s[Math.floor(0.95 * (s.length - 1))] + 1e-9, `wrap ${wrap} > p95 ${s[Math.floor(0.95 * (s.length - 1))]}`);
  assert.ok(wrap < mean * 1.6 && wrap > mean * 0.4, `wrap ${wrap} vs mean ${mean}`);
});

test("frame 0 is the real state one loop on; plain frames are the real states", () => {
  // the same sim run by hand and painted directly: frame i >= window is the state at Ts + i/hz, frame 0 the state at Ts + L
  const S = body(), box = fragmentBox(S), P = { ...FRAGMENT_PRESET, embers: 0 };
  const r = bakeFlameLoop({ source: fragmentSource(S), preset: P, seed: 3, strength: 1, box, hz: 30, loop: 2, pack: false });
  const sim = new FlameSim({ source: fragmentSource(S), params: P, seed: 3, box, cap: 2500, strength: 1 });
  const field = new FlameField(box), fr = { w: box.w, h: box.h, ox: box.x0, oy: box.y0, color: new Uint32Array(box.w * box.h), light: new Uint32Array(box.w * box.h) };
  const paint = () => { fr.color.fill(0); fr.light.fill(0); field.splat(sim, sim.P); field.finish(sim.P); field.paint(fr, 0, 0, sim.P, { ramp: SOUL_RAMP, bands: P.bands, outline: P.outline, glowColor: P.glowColor, sim }); despeckle(fr.color, fr.w, fr.h, P.minBlob); return fr.color.slice(); };
  const warm = Math.round(r.stats.warmS / DT);
  for (let k = 0; k < warm; k++) sim.step();
  assert.ok(Math.abs(r.stats.startT - sim.t) < 1e-9);
  const XN = r.stats.window.frames, iPlain = XN + 3;
  assert.ok(iPlain < 60);
  let plain = null;
  for (let k = 0; k < 120; k++) { if (k === iPlain * 2) plain = paint(); sim.step(); }
  const zero = paint();
  const diff = (a, b) => { let d = 0, u = 0; for (let i = 0; i < a.length; i++) { if (a[i] || b[i]) u++; if (a[i] !== b[i]) d++; } return d / Math.max(1, u); };
  assert.equal(diff(plain, r.slots[iPlain].color), 0, "a plain frame is the real state");
  assert.ok(diff(zero, r.slots[0].color) < 0.005, "frame 0 is the real state at Ts + L (but for particles born in its last 1e-5 s)");
});

test("nothing is drawn below the source's cut or far off the body; the flame rises over the head", () => {
  const S = body(), r = bakeFragmentLoop(S, { seed: 2 }), { w, h, ox, oy } = r.frame, n = w * h;
  let top = Infinity, low = 0, far = 0;
  for (const s of r.slots) {
    const c = unpack(s, n);
    for (let i = 0; i < n; i++) {
      if (!c[i]) continue;
      const x = (i % w) + ox, y = Math.floor(i / w) + oy;   // px round the feet
      if (y < top) top = y;
      if (y > -0.2 * S.h) low++;                            // the lowest 20 % of the body: nothing should burn there
      if (Math.abs(x) > S.w / 2 + 30) far++;
    }
  }
  assert.ok(top < S.y - 15, `crown ${top} not above the head ${S.y}`);
  assert.equal(far, 0, "pixels far to the side");
  assert.ok(low < 60 * 4, `pixels low on the body: ${low}`);
});

test("clearBody (default) leaves the body's own pixels empty; clearBody false may draw on them", () => {
  const S = body(), on = bakeFragmentLoop(S, { seed: 8, hz: 10, loop: 1 }), off = bakeFragmentLoop(S, { seed: 8, hz: 10, loop: 1, clearBody: false });
  const { w, h, ox, oy } = on.frame, onBody = (r) => { let n = 0; for (const q of r.slots) { const c = unpack(q, w * h); for (let i = 0; i < w * h; i++) { const X = (i % w) + ox - S.x, Y = Math.floor(i / w) + oy - S.y; if (c[i] && X >= 0 && Y >= 0 && X < S.w && Y < S.h && S.mask[Y * S.w + X]) n++; } } return n; };
  assert.equal(onBody(on), 0);
  assert.ok(onBody(off) > 0);
  assert.ok(on.stats.bytes < off.stats.bytes);
});

test("strength: LOW draws less than MEDIUM; maxParticleLife; seedFromId", () => {
  const S = body(), n = (s) => { const r = bakeFragmentLoop(S, { seed: 1, strength: s, hz: 10, loop: 1 }); let k = 0; for (const q of r.slots) k += unpack(q, r.frame.w * r.frame.h).filter((v) => v).length; return k; };
  assert.ok(n(0.6) < n(1.0));
  assert.equal(maxParticleLife({ life: 0.5, embers: 0 }), 0.65);
  assert.equal(maxParticleLife({ life: 0.5, embers: 3 }), 1.7);
  assert.equal(seedFromId("abc"), seedFromId("abc")); assert.notEqual(seedFromId("abc"), seedFromId("abd"));
  assert.equal(FRAGMENT_STRENGTH, 0.8);
});

test("hz must divide 60; a source and a box are required", () => {
  const S = body(), box = fragmentBox(S), source = fragmentSource(S);
  assert.throws(() => bakeFlameLoop({ source, box, hz: 25 }));
  assert.throws(() => bakeFlameLoop({ box }));
  assert.throws(() => bakeFlameLoop({ source }));
  const r = bakeFlameLoop({ source, box, hz: 60, loop: 0.5 });
  assert.equal(r.N, 30);
  void orbSource;
});

test("the bake worker returns the same slots as the main thread", async () => {
  const S = body();
  const main = bakeFragmentLoop(S, { seed: 6, hz: 15, loop: 1 });
  const w = new Worker(new URL("./flame-bake-worker.js", import.meta.url), { type: "module" });
  const res = await new Promise((ok, no) => {
    w.once("message", ok); w.once("error", no);
    w.postMessage({ id: 1, sil: { x: S.x, y: S.y, w: S.w, h: S.h, mask: S.mask }, opts: { seed: 6, hz: 15, loop: 1 } });
  });
  await w.terminate();
  assert.equal(res.id, 1); assert.equal(res.error, undefined);
  assert.equal(res.slots.length, main.slots.length);
  assert.equal(hash(res.slots), hash(main.slots));
  assert.deepEqual(res.frame, main.frame);
});

test("front layer: slots have a non-empty front, the same seed gives the same slots, front + back wrap seamlessly", () => {
  const S = body(), a = bakeFragmentLoop(S, { seed: 12 }), b = bakeFragmentLoop(S, { seed: 12 }), n = a.frame.w * a.frame.h;
  const hashF = (r) => { let h = 2166136261; for (const s of r.slots) for (const k of ["color", "light", "fcolor", "flight"]) for (let i = 0; i < s[k].length; i++) h = Math.imul(h ^ s[k][i], 16777619); return h >>> 0; };
  assert.equal(hashF(a), hashF(b), "same seed, same back and front slots");
  assert.ok(a.slots.every((s) => s.fcolor && unpack({ color: s.fcolor }, n).filter((v) => v).length > 20), "every front slot draws");
  const off = bakeFragmentLoop(S, { seed: 12, frontShare: 0 });
  assert.ok(off.slots.every((s) => s.fcolor === undefined), "frontShare 0: no front layer");
  // the front layer alone, and back + front together, wrap like any other step
  for (const which of ["fcolor", "both"]) {
    const f = a.slots.map((s) => { const q = unpack({ color: s.fcolor }, n); if (which === "both") { const bk = unpack(s, n); for (let i = 0; i < n; i++) if (!q[i]) q[i] = bk[i]; } return q; }), d = [];
    for (let i = 1; i < a.N; i++) d.push(delta(f[i - 1], f[i]));
    const wrap = delta(f[a.N - 1], f[0]), srt = [...d].sort((x, y) => x - y), mean = d.reduce((p, q) => p + q, 0) / d.length;
    assert.ok(wrap <= srt[Math.floor(0.95 * (srt.length - 1))] + 1e-9 || which === "fcolor" && wrap < mean * 1.8, `${which}: wrap ${wrap} p95 ${srt[Math.floor(0.95 * (srt.length - 1))]} mean ${mean}`);
    assert.ok(wrap < mean * 1.6 || which === "fcolor" && wrap < mean * 1.8, `${which}: wrap ${wrap} vs mean ${mean}`);
  }
  // the coin is stable per particle and about the share
  let k = 0; for (let i = 0; i < 4000; i++) if (isFrontParticle(0.75 + 0.5 * ((i * 0.6180339) % 1), 0.15)) k++;
  assert.ok(k > 450 && k < 750, `front share ${k / 4000}`);
});
