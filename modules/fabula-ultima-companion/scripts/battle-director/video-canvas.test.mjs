// video-canvas.js: the size rule + the share / linger / release lifecycle, on a minimal fake DOM.
import assert from "node:assert/strict";

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.error("FAIL", name, e.message); } };

// ── fake DOM ──
const videos = [];
class FakeVideo {
  constructor() { this.tagName = "VIDEO"; this.attrs = {}; this.listeners = {}; this.readyState = 0; this.videoWidth = 0; this.videoHeight = 0;
    this.paused = true; this.currentTime = 0; this.cbs = new Map(); this.nextId = 1; this.loads = 0; videos.push(this); }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; if (k === "src") this._src = ""; }
  set src(v) { this._src = v; this.attrs.src = v; } get src() { return this._src; }
  addEventListener(k, f) { (this.listeners[k] ??= new Set()).add(f); }
  removeEventListener(k, f) { this.listeners[k]?.delete(f); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() { this.loads++; }
  requestVideoFrameCallback(f) { const id = this.nextId++; this.cbs.set(id, f); return id; }
  cancelVideoFrameCallback(id) { this.cbs.delete(id); }
  // test helpers
  frame(w = 110, h = 254) { this.readyState = 4; this.videoWidth = w; this.videoHeight = h; const fs = [...this.cbs.values()]; this.cbs.clear(); for (const f of fs) f(); }
  fire(k) { for (const f of this.listeners[k] ?? []) f(); }
}
class FakeCanvas {
  constructor() { this.tagName = "CANVAS"; this.width = 300; this.height = 150; this.dataset = {}; this.isConnected = true; this.draws = 0; this.clears = 0; }
  getContext() { const c = this; return { clearRect() { c.clears++; }, drawImage(v, x, y, w, h) { c.draws++; c.lastDraw = [w, h]; } }; }
  querySelectorAll() { return []; }
  setAttribute(k, v) { (this.attrs ??= {})[k] = v; }
}
globalThis.document = { createElement: (tag) => (tag === "video" ? new FakeVideo() : new FakeCanvas()) };
globalThis.performance ??= { now: () => Date.now() };

const VC = await import("./video-canvas.js");

await t("canvasSizeFor: real sizes, floors, and rejects unknown ones", () => {
  assert.deepEqual(VC.canvasSizeFor(110, 254), { width: 110, height: 254 });
  assert.deepEqual(VC.canvasSizeFor(110.7, "254"), { width: 110, height: 254 });
  for (const [w, h] of [[0, 254], [110, 0], [NaN, 1], [undefined, undefined], [-5, 10]]) assert.equal(VC.canvasSizeFor(w, h), null);
});

await t("a canvas starts empty (no 300x150 backing) and paints once the first frame exists", () => {
  const c = VC.createVideoCanvas("a.webm");
  assert.equal(c.width, 0); assert.equal(c.height, 0);
  assert.ok(VC.isVideoCanvas(c));
  const v = videos.at(-1);
  assert.equal(v.muted, true); assert.equal(v.loop, true); assert.equal(v.paused, false, "the hidden video plays");
  v.fire("loadeddata");   // nothing decoded yet: readyState 0 -> no draw
  assert.equal(c.draws, 0);
  v.frame(110, 254);
  assert.equal(c.width, 110); assert.equal(c.height, 254); assert.equal(c.draws, 1);
  assert.equal(c.clears, 1, "cleared before each draw (keeps alpha, no smear)");
  assert.equal(v.cbs.size, 1, "re-armed for the next frame");
  VC.releaseAllVideoCanvases();
});

await t("one hidden video per file; a second canvas gets the current frame at once", () => {
  const n0 = videos.length;
  const a = VC.createVideoCanvas("b.webm"); const v = videos.at(-1); v.frame(192, 248);
  const b = VC.createVideoCanvas("b.webm");
  assert.equal(videos.length, n0 + 1, "shared source");
  assert.equal(b.width, 192); assert.equal(b.draws, 1, "drawn on creation: no blank frame");
  v.frame(192, 248);
  assert.equal(a.draws, 2); assert.equal(b.draws, 2);
  VC.releaseAllVideoCanvases();
});

await t("release: the source lingers, is reused by a rebuild, then is freed", async () => {
  const c = VC.createVideoCanvas("c.webm"); const v = videos.at(-1); v.frame();
  VC.releaseVideoCanvas(c);
  assert.equal(VC.isVideoCanvas(c), false); assert.equal(c.width, 0, "backing dropped");
  assert.equal(VC.videoCanvasSources().length, 1); assert.equal(VC.videoCanvasSources()[0].lingering, true);
  const d = VC.createVideoCanvas("c.webm");   // rebuild within the linger window
  assert.equal(videos.at(-1), v, "same video picked up"); assert.equal(d.draws, 1);
  assert.equal(VC.videoCanvasSources()[0].lingering, false);
  VC.releaseVideoCanvas(d);
  await new Promise((r) => setTimeout(r, 2150));
  assert.equal(VC.videoCanvasSources().length, 0, "freed after the linger");
  assert.equal(v.paused, true); assert.equal(v.src, ""); assert.ok(v.loads >= 1, "decoder released via load()");
  assert.equal(v.cbs.size, 0, "frame callback cancelled");
});

await t("the sweep releases a canvas detached on two sweeps in a row", async () => {
  const c = VC.createVideoCanvas("d.webm"); videos.at(-1).frame();
  c.isConnected = false;
  await new Promise((r) => setTimeout(r, 2200));
  assert.equal(VC.isVideoCanvas(c), false, "released by the sweep");
  VC.releaseAllVideoCanvases();
  assert.equal(VC.videoCanvasSources().length, 0);
});

await t("releaseVideoCanvasesIn finds canvases under a root", () => {
  const c1 = VC.createVideoCanvas("e.webm"), c2 = VC.createVideoCanvas("f.webm");
  const root = { querySelectorAll: () => [c1, c2, new FakeCanvas()] };
  VC.releaseVideoCanvasesIn(root);
  assert.equal(VC.isVideoCanvas(c1) || VC.isVideoCanvas(c2), false);
  VC.releaseAllVideoCanvases();
});

await t("hydrateVideoCanvases swaps matching <video> for a canvas, keeping class/style/title/data-*", () => {
  const attrs = [{ name: "src", value: "g.webm" }, { name: "title", value: "T" }, { name: "data-x", value: "1" }, { name: "autoplay", value: "" }];
  const el = { tagName: "VIDEO", className: "pic big", getAttribute: (k) => (k === "src" ? "g.webm" : k === "style" ? "width:5px" : null), attributes: attrs,
    replaced: null, replaceWith(n) { this.replaced = n; } };
  const img = { tagName: "IMG", replaceWith() { throw new Error("must not touch"); } };
  const root = { querySelectorAll: () => [el, img] };
  assert.equal(VC.hydrateVideoCanvases(root, "video"), 1);
  const c = el.replaced;
  assert.ok(VC.isVideoCanvas(c)); assert.equal(c.className, "pic big");
  assert.equal(c.attrs.style, "width:5px"); assert.equal(c.attrs.title, "T"); assert.equal(c.attrs["data-x"], "1"); assert.equal(c.attrs.autoplay, undefined);
  VC.releaseAllVideoCanvases();
});

console.log(`video-canvas: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
