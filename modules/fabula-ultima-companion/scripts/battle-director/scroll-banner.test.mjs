// Round-banner scroll (gate 3): presets, the pure bakes, the Worker dispatch, and the renderer's lifecycle on stubs.
// node --test modules/fabula-ultima-companion/scripts/battle-director/scroll-banner.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { presetFor, bannerSfxUrls, BANNER_PRESETS, numeralCount } from "./round-banner-presets.js";
import { bakeScrollFlame, buildScrollSheet, flameBakeKey, keyAt, scrollBannerWork, REGION, KEY_RANGE, FLAME_FRAME } from "./scroll-banner-bake.js";
import { rleUnpack } from "../shared/particle-flame/bake.js";

test("presetFor: the resolver table", () => {
  const rows = [
    [{ numeral: 3 }, "ascension-III", "The Ascension Cometh", "III", "Ascension · III", "#4ae277", 0, 4.5],
    [{ numeral: "II", roundLabel: "Crystal Round" }, "ascension-II", "The Ascension Cometh", "II", "Ascension · II", "#4ae277", 0.22, 4.5],
    [{ numeral: 1 }, "ascension-I", "The Ascension Is Upon Thee", "I", "Ascension · I", "#ff2a2a", 0.42, 4.0],
    [{ numeral: "7" }, "ascension-VII", "The Ascension Cometh", "VII", "Ascension · VII", "#4ae277", 0, 4.5],
    [{ roundLabel: "Crystal Round" }, "crystal-round", "Crystal Round", null, "Crystal Round", "#4ae277", 0, 4.5],
    [{ bannerId: "crystal-round" }, "crystal-round", "Crystal Round", null, "Crystal Round", "#4ae277", 0, 4.5],
    [{ roundLabel: "Blood Moon II" }, "blood-moon-ii", "Blood Moon II", "II", "Blood Moon II", "#4ae277", 0, 4.5],
    [{ numeral: 0, roundLabel: "Crystal Round" }, "crystal-round", "Crystal Round", null, "Crystal Round", "#4ae277", 0, 4.5],
  ];
  for (const [q, id, title, numeral, docked, hem, edge, end] of rows) {
    const c = presetFor(q);
    assert.deepEqual([c.id, c.title, c.numeral, c.dockedLabel, c.colors.hem, c.colors.edgeGlow, c.timings.end], [id, title, numeral, docked, hem, edge, end], JSON.stringify(q));
    assert.deepEqual(c.sfx.burst, [], "user 12-13: no burst cue");
    assert.equal(bannerSfxUrls(c).length, 2);
  }
  for (const q of [{}, { roundLabel: "" }, { roundLabel: "  " }, { bannerId: "nope" }, { numeral: null }]) assert.equal(presetFor(q), null, JSON.stringify(q));
  const I = presetFor({ numeral: 1 });
  assert.deepEqual(I.colors.seal, { body: "#b3121a", highlight: "#ff4a4a", ribbon: "#5a0608" });
  assert.deepEqual([I.colors.hemShadow, I.colors.hemWidth, I.flame.heat, I.flame.rise, I.flame.hemFlame, I.sfx.burn.vol, I.sfx.consume[0].vol], ["#5a0608", 2, 1.3, 1.12, true, 0.25, 0.43]);
  assert.equal(presetFor({ numeral: 3 }).colors.seal, undefined, "III keeps the soul-green wax");
  assert.deepEqual([numeralCount("iv"), numeralCount(2), numeralCount("x"), numeralCount(-1)], [4, 2, null, null]);
  const a = presetFor({ numeral: 3 }); a.colors.hem = "#000"; a.timings.end = 9;
  assert.equal(presetFor({ numeral: 3 }).colors.hem, "#4ae277", "fresh objects");
  assert.equal(presetFor({ numeral: 3 }).timings.end, 4.5);
});

test("flameBakeKey: three bakes cover every preset (std seal / last round / no seal)", () => {
  const keys = new Set(Object.values(BANNER_PRESETS).map((f) => flameBakeKey(f())));
  assert.equal(keys.size, 3);
  assert.equal(flameBakeKey(presetFor({ numeral: 3 })), flameBakeKey(presetFor({ numeral: 2 })));
});

test("bakes: the flame is deterministic and burns; the sheet and its burn keys", () => {
  const cfg = presetFor({ numeral: 3 });
  const a = bakeScrollFlame(cfg, { until: 0.4 }), b = bakeScrollFlame(cfg, { until: 0.4 });
  assert.equal(a.N, 13);
  assert.deepEqual(a.slots.map((s) => s.color.length), b.slots.map((s) => s.color.length));
  const px = rleUnpack(a.slots[12].color, new Uint32Array(FLAME_FRAME.w * FLAME_FRAME.h)).filter((v) => v).length;
  assert.ok(px > 200, `the burst burns (${px} px)`);
  assert.equal(rleUnpack(a.slots[0].color, new Uint32Array(FLAME_FRAME.w * FLAME_FRAME.h)).filter((v) => v).length, 0, "nothing at t = 0");
  const W = REGION.w * REGION.h, s = buildScrollSheet(cfg, { title: new Uint8Array(W), numeral: new Uint8Array(W) });
  const at = (x, y) => s.parch[((y - REGION.y0) * REGION.w + (x - REGION.x0)) * 4 + 3];
  assert.deepEqual([at(960, 350), at(960, 250), at(1460, 350)], [255, 0, 0]);
  assert.ok(s.seal && s.roll, "seal + roll");
  for (const [ex, ey] of [[0, -40], [-200, -10], [120, 30], [-280, -96]]) {
    const o = ((ey + 96) * s.keyW + (ex + 280)) * 4, k = ((s.key[o] << 8) | s.key[o + 1]) / 65535 * KEY_RANGE.span + KEY_RANGE.min;
    assert.ok(Math.abs(k - keyAt(ex, ey)) < 1e-4, `key (${ex}, ${ey})`);
  }
  assert.equal(buildScrollSheet(presetFor({ roundLabel: "Crystal Round" }), { title: new Uint8Array(W), numeral: null }).seal, null);
  assert.equal(scrollBannerWork({ id: 4, kind: "scroll-flame", cfg, opts: { until: 0.1 } }).reply.N, 4);
});

test("the existing bake Worker answers the scroll kinds", async () => {
  const w = new Worker(new URL("../shared/particle-flame/flame-bake-worker.js", import.meta.url), { type: "module" });
  const ask = (m) => new Promise((r) => { w.once("message", r); w.postMessage(m); });
  try {
    const f = await ask({ id: 1, kind: "scroll-flame", cfg: presetFor({ numeral: 1 }), opts: { until: 0.2 } });
    assert.deepEqual([f.id, f.N, f.hz, f.lightScale, f.error], [1, 7, 30, 2, undefined]);
    const W = REGION.w * REGION.h, s = await ask({ id: 2, kind: "scroll-sheet", cfg: presetFor({ numeral: 1 }), masks: { title: new Uint8Array(W), numeral: new Uint8Array(W) } });
    assert.deepEqual([s.id, s.parch.length, s.keyW, s.keyH, !!s.seal], [2, W * 4, 560, 170, true]);
  } finally { await w.terminate(); }
});

/* ── the renderer on stubs ── */
function stubWorld() {
  const made = { objs: [], tex: [], filters: [], uploads: 0, sfx: [], beds: [], tick: new Set(), timers: new Set() };
  class Rect { constructor(x = 0, y = 0, w = 1, h = 1) { Object.assign(this, { x, y, width: w, height: h }); } }
  class Base { constructor() { this.resource = { update: () => { made.uploads++; } }; } destroy() { this.destroyed = true; } }
  class Tex {
    constructor(base, frame) { this.baseTexture = base ?? new Base(); this.frame = frame ?? new Rect(); made.tex.push(this); }
    updateUvs() {} destroy(b) { this.destroyed = true; if (b) this.baseTexture.destroy(); }
    static fromBuffer(_b, w, h) { return new Tex(new Base(), new Rect(0, 0, w, h)); }
    static from(c) { return new Tex(new Base(), new Rect(0, 0, c.width, c.height)); }
  }
  class Container {
    constructor() { this.children = []; this.parent = null; this.alpha = 1; this.visible = true; this.x = 0; this.y = 0; made.objs.push(this);
      const self = this; this.position = { set(x, y) { self.x = x; self.y = y; } }; this.scale = { x: 1, y: 1, set(a, b = a) { this.x = a; this.y = b; } }; this.anchor = { set() {} }; }
    addChild(c) { c.parent?.removeChild(c); this.children.push(c); c.parent = this; return c; }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parent = null; }
    destroy(o) { this.destroyed = true; for (const c of [...this.children]) if (o?.children) c.destroy(o); this.children = []; }
  }
  class Sprite extends Container {
    constructor(t) { super(); this.texture = t; }
    set width(v) { this.scale.x = v / this.texture.frame.width; } set height(v) { this.scale.y = v / this.texture.frame.height; }
  }
  class Filter { constructor(_v, src, u) { this.src = src; this.uniforms = u; made.filters.push(this); } destroy() { this.destroyed = true; } }
  globalThis.PIXI = { Container, Sprite, Texture: Tex, Rectangle: Rect, Filter, BLEND_MODES: { SCREEN: 3 }, SCALE_MODES: { NEAREST: 0, LINEAR: 1 }, ALPHA_MODES: { UNPACK: 1 } };
  const g2d = new Proxy({}, { get: (_t, k) => (k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) };
  const parent = new Container();
  return { made, parent };
}

test("playScrollBanner: plays, docks once, and tears down every node, texture, listener and sound", async () => {
  const { made, parent } = stubWorld();
  const mod = await import("./scroll-banner.js"), D = mod.__scrollBannerDeps;
  let now = 0; const W = REGION.w * REGION.h;
  Object.assign(D, {
    shouldRender: () => true, preloadSfx: () => {}, registerAnimation: () => {}, now: () => now,
    playSfx: (u, v) => { made.sfx.push([u, v]); return {}; },
    playBed: (u) => { const b = { u, vols: [], stopped: false, setVolume(v) { this.vols.push(v); }, stop() { this.stopped = true; } }; made.beds.push(b); return b; },
    textLayers: async () => ({ masks: { title: new Uint8Array(W), numeral: new Uint8Array(W) }, cool: { width: REGION.w, height: REGION.h }, hot: { width: REGION.w, height: REGION.h }, hot0: 0 }),
    makeWorker: () => { const w = { terminated: false, postMessage(m) { queueMicrotask(() => { const r = scrollBannerWork(m.kind === "scroll-flame" ? { ...m, opts: { until: 0.3 } } : m); w.onmessage({ data: r.reply }); }); }, terminate() { this.terminated = true; } }; return w; },
    ticker: () => ({ add: (f) => made.tick.add(f), remove: (f) => made.tick.delete(f) }),
    renderer: () => ({ screen: { width: 1600, height: 900 }, resolution: 1 }),
    parent: () => parent,
  });
  const cfg = presetFor({ numeral: 1 });
  let docks = 0;
  await mod.prepareScrollBanner(cfg);
  const p = mod.playScrollBanner(cfg, { onDock: () => docks++ });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(parent.children.length, 1, "the banner layer is up");
  assert.equal(made.filters.length, 1);
  assert.ok(!made.filters[0].src.includes("${"), "the shader string is fully built");
  while (made.tick.size && now < 6000) { now += 1000 / 60; for (const f of [...made.tick]) f(); }
  await p;
  assert.equal(docks, 1, "docked once");
  assert.equal(parent.children.length, 0, "layer removed");
  assert.equal(made.tick.size, 0, "ticker listener removed");
  assert.ok(made.objs.filter((o) => o !== parent).every((o) => o.destroyed), "every container / sprite destroyed");
  assert.ok(made.tex.every((t) => t.destroyed), "every texture destroyed");
  assert.ok(made.filters.every((f) => f.destroyed), "the burn filter destroyed");
  assert.ok(made.uploads >= 2, "flame slots uploaded");
  assert.deepEqual(made.sfx.map(([u, v]) => [u.split("/").pop(), v]), [["SE_HITFIRE.wav", 0.43]], "the consume cue, once");
  assert.equal(made.beds.length, 1); assert.ok(made.beds[0].stopped, "the burn bed stopped");
  assert.ok(Math.max(...made.beds[0].vols) > 0.25, "the bed follows the roll flames");   // burn bed -6 dB 2026-12-13 (was > 0.5 at vol 0.5)
  // a hidden window: nothing is drawn, the round still docks
  D.shouldRender = () => false; const before = made.objs.length; let d2 = 0;
  await mod.playScrollBanner(cfg, { onDock: () => d2++ });
  assert.deepEqual([d2, made.objs.length], [1, before]);
  mod.releaseScrollBanners();
});
