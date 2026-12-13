// Dirty frames (fx.js trackFrame / frameTexture, painter.js box tracking): node frame-dirty.test.mjs
// 1. tracking never changes a pixel; 2. the box holds every non-zero pixel, the box clear leaves all zeros;
// 3. GPU mirror: a stub PIXI + WebGL (1 and 2) whose texture must equal the CPU buffer after every render, with moving
// paint, empty steps, steps whose update() never reached the GPU, a straight blit marked with Painter.mark, and the
// kill switch flipped mid-run; 4. frameTexture options mirror PIXI.Texture.fromBuffer; 5. the savings.

import { createFrame, clearFrame, painterFor, trackFrame, frameTexture, frameResourceClass, frameUploadRect, FRAME_STATS } from "./fx.js";
import { Painter } from "./painter.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log("FAIL " + name, extra !== undefined ? JSON.stringify(extra) : ""); } };
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const col = () => (0xff000000 | ((rnd() * 0xffffff) >>> 0)) >>> 0;

// a busy draw around (cx, cy): every painter path (put via shade/line/rect/text, blendPx via disc, add via glow*)
function draw(p, cx, cy, s, t) {
  p.place(cx, cy, t % 2 === 1, t * 0.37);
  p.fade = 0.6 + 0.4 * ((t * 7) % 3) / 2;
  p.circle(0, 0, 3 + s, col(), (d) => 1 - d * 0.7);
  p.ring(4, -2, 5 + s, 2, col(), 0.8);
  p.line(-10, -5, 12 + s, 6, col(), (u) => 1 - u);
  p.disc(-6, 4, 4 + s / 2, col(), (d) => 0.6 * (1 - d));
  p.glow(2, 1, 6 + s, col(), 0.5);
  p.glowLine(-8, 0, 8, 3, 3, col(), 0.4);
  p.glowRing(0, 0, 6, 3, col(), 0.3);
  p.rect(-3, 5, 4, 3, col());
  p.text("A1", -4, -9, col());
  p.light(5, 5, col(), 0.8);
}
const boxHolds = (f) => {
  let bad = 0;
  for (const [B, b] of [[f.color, f.cbox], [f.light, f.lbox]])
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++)
      if (B[y * f.w + x] && !(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) bad++;
  return bad;
};

// ── 1 + 2. tracking is pixel-neutral; the box holds every pixel; the box clear = a whole clear ──
{
  const A = createFrame(90, 70, 10, 20), B = createFrame(90, 70, 10, 20);
  trackFrame(B);
  ok("untracked frame has no box (old frames unchanged)", A.cbox === undefined && painterFor(A).cb === null);
  let same = true, holds = 0, zero = true;
  for (let t = 0; t < 40; t++) {
    clearFrame(A); clearFrame(B);
    for (const f of [A, B]) zero = zero && f.color.every((v) => v === 0) && f.light.every((v) => v === 0);
    const s0 = seed;
    for (let k = 0; k < 3; k++) draw(painterFor(A), 10 + 20 + t * 2 + k * 15, 20 + 30 + 18 * Math.sin(t / 4), t % 5, t);
    seed = s0;
    for (let k = 0; k < 3; k++) draw(painterFor(B), 10 + 20 + t * 2 + k * 15, 20 + 30 + 18 * Math.sin(t / 4), t % 5, t);
    for (let i = 0; i < A.color.length; i++) if (A.color[i] !== B.color[i] || A.light[i] !== B.light[i]) { same = false; break; }
    holds += boxHolds(B);
  }
  ok("tracked frame paints the same pixels as untracked", same);
  ok("box holds every non-zero pixel (color + light)", holds === 0, holds);
  ok("box clear leaves the whole frame zero", zero);
  ok("box clear touched less than the whole frame", FRAME_STATS.clearPx < 40 * 2 * 90 * 70, FRAME_STATS.clearPx);
  // a subclass that does not call reset and an Object.create wrapper (fragment-core roundPainter) still track
  const C = createFrame(40, 40); trackFrame(C); clearFrame(C);
  const base = painterFor(C), q = Object.create(base); q.put = function (sx, sy, c, a) { return Painter.prototype.put.call(this, Math.floor(sx), Math.floor(sy), c, a); };
  q.put(30.7, 31.2, 0xff00ff00, 1);
  ok("Object.create wrapper grows the frame box", C.cbox.x0 === 30 && C.cbox.y1 === 31, C.cbox);
  // straight writes marked with Painter.mark
  clearFrame(C); const pp = painterFor(C); pp.C[5 * 40 + 7] = 0xff0000ff; pp.mark(7, 5, 7, 5, "color");
  ok("Painter.mark grows only the asked box", C.cbox.x0 === 7 && C.cbox.y0 === 5 && C.lbox.x1 < C.lbox.x0, [C.cbox, C.lbox]);
  // never uploaded: the cleared whole-frame first box is still owed; once consumed, only this step's box remains
  const R1 = frameUploadRect(C, 0), R2 = frameUploadRect(C, 0), L2 = (frameUploadRect(C, 1), frameUploadRect(C, 1));
  ok("upload rect = (cleared boxes U this box), then consumed", R1.w === 40 && R1.h === 40 && R2.x === 7 && R2.y === 5 && R2.w === 1 && R2.h === 1 && L2 === null, [R1, R2, L2]);
}

// ── 3. GPU mirror through a stub PIXI + WebGL ──
function makeGL(webgl2) {
  const st = {}, tex = new Map(); let bound = null;
  const gl = {
    UNPACK_ALIGNMENT: 3317, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441, TEXTURE_2D: 3553, RGBA: 6408, UNSIGNED_BYTE: 5121,
    calls: 0, bytes: 0,
    bind(t) { bound = t; },
    pixelStorei(k, v) { st[k] = v; },
    texImage2D(target, lvl, ifmt, w, h, border, fmt, type, data) { const g = new Uint8Array(w * h * 4); g.set(data.subarray(0, w * h * 4)); tex.set(bound, { w, h, g }); gl.calls++; gl.bytes += w * h * 4; },
    texSubImage2D(target, lvl, x, y, w, h, fmt, type, data) {
      const T = tex.get(bound), rl = st[3314] || 0, sp = st[3316] || 0, sr = st[3315] || 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const s = (rl ? ((sr + j) * rl + sp + i) : (j * w + i)) * 4, d = ((y + j) * T.w + x + i) * 4;
        for (let c = 0; c < 4; c++) T.g[d + c] = data[s + c];
      }
      gl.calls++; gl.bytes += w * h * 4;
    },
    gpu: (t) => tex.get(t),
  };
  if (webgl2) Object.assign(gl, { UNPACK_ROW_LENGTH: 3314, UNPACK_SKIP_ROWS: 3315, UNPACK_SKIP_PIXELS: 3316 });
  return gl;
}
function makePIXI() {
  class BufferResource {
    constructor(data, o) { if (!o || !o.width || !o.height) throw new Error("size"); this.data = data; this.width = o.width; this.height = o.height; this.unpackAlignment = 4; this.dirtyId = 0; }
    update() { this.dirtyId++; }
    // PIXI 7.4.2 BufferResource.upload
    upload(renderer, bt, glt) {
      const gl = renderer.gl; gl.pixelStorei(gl.UNPACK_ALIGNMENT, this.unpackAlignment); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, bt.alphaMode === 1);
      const W = bt.realWidth, H = bt.realHeight;
      if (glt.width === W && glt.height === H) gl.texSubImage2D(bt.target, 0, 0, 0, W, H, bt.format, glt.type, this.data);
      else { glt.width = W; glt.height = H; gl.texImage2D(bt.target, 0, 0, W, H, 0, bt.format, glt.type, this.data); }
      return true;
    }
  }
  class BaseTexture { constructor(res, o) { this.resource = res; this.options = o; this.realWidth = res.width; this.realHeight = res.height; this.target = 3553; this.format = o.format; this.alphaMode = o.alphaMode; } }
  class Texture { constructor(bt) { this.baseTexture = bt; } static fromBuffer(data, w, h, o) { return new Texture(new BaseTexture(new BufferResource(data, { width: w, height: h }), Object.assign({ scaleMode: 0, alphaMode: 0 }, { type: 5121, format: 6408 }, o))); } }
  return { BufferResource, BaseTexture, Texture, SCALE_MODES: { NEAREST: 0, LINEAR: 1 }, ALPHA_MODES: { NPM: 0, UNPACK: 1, PMA: 2 }, TYPES: { UNSIGNED_BYTE: 5121 }, FORMATS: { RGBA: 6408 } };
}
// one texture as PIXI drives it: upload when bound (render) and the resource is dirty
function driver(gl, tex) {
  const bt = tex.baseTexture, res = bt.resource, glt = { width: 0, height: 0, type: 5121, dirtyId: -1, key: {} };
  return { glt, render() { gl.bind(glt.key); if (glt.dirtyId !== res.dirtyId) { res.upload({ gl }, bt, glt); glt.dirtyId = res.dirtyId; } },
    same(buf) { const T = gl.gpu(glt.key); if (!T) return false; const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.length * 4); for (let k = 0; k < u8.length; k++) if (T.g[k] !== u8[k]) return false; return true; } };
}
for (const webgl2 of [true, false]) {
  const PIXI = makePIXI(), gl = makeGL(webgl2);
  const W = 128, H = 128, f = createFrame(W, H, 256, 128);
  const tc = frameTexture(PIXI, f.color, W, H, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
  const tl = frameTexture(PIXI, f.light, W, H, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
  const dc = driver(gl, tc), dl = driver(gl, tl);
  const s0 = { ...FRAME_STATS };
  let bad = 0, renders = 0, flips = 0, blits = 0;
  delete globalThis.__ONI_PIX;
  for (let step = 0; step < 120; step++) {
    if (step === 50) { globalThis.__ONI_PIX = { dirty: false }; flips++; }
    if (step === 70) { delete globalThis.__ONI_PIX; flips++; }
    clearFrame(f);
    const p = painterFor(f);
    const empty = step % 9 === 4;
    if (!empty) {
      const cx = 256 + ((step * 3) % 150) - 10, cy = 128 + 64 + 50 * Math.sin(step / 6);
      draw(p, cx, cy, step % 6, step);
      if (step % 4 === 1) draw(p, cx + 40, cy - 30, 2, step + 1);
      if (step % 5 === 2) {   // a straight blit of a scratch frame (fragment-core blitScratch), marked
        const x0 = 256 + ((step * 7) % 100), y0 = 128 + ((step * 5) % 100);
        for (let y = y0; y < y0 + 12; y++) for (let x = x0; x < x0 + 9; x++) if ((x + y) & 1) { p.C[(y - p.oy) * p.w + (x - p.ox)] = 0xff3366cc; p.L[(y - p.oy) * p.w + (x - p.ox)] = 0xff101010; }
        p.mark(x0, y0, x0 + 8, y0 + 11, "both"); blits++;
      }
    }
    tc.baseTexture.resource.update(); tl.baseTexture.resource.update();
    if (step % 7 === 3) continue;   // this step's update() never reached the GPU (no render bound it)
    dc.render(); dl.render(); renders++;
    if (!dc.same(f.color) || !dl.same(f.light)) bad++;
  }
  const d = (k) => FRAME_STATS[k] - s0[k];
  ok(`GPU mirror == CPU buffer after every render (${webgl2 ? "webgl2" : "webgl1"}; ${renders} renders, ${blits} blits, kill switch flipped ${flips}x)`, bad === 0, bad);
  ok(`sub-rect uploads used, a few whole ones (${webgl2 ? "webgl2" : "webgl1"})`, d("sub") > 50 && d("full") >= 2, { sub: d("sub"), full: d("full"), skipped: d("skipped") });
  console.log(`  ${webgl2 ? "webgl2" : "webgl1"}: uploads ${d("uploads")} (sub ${d("sub")}, whole ${d("full")}, skipped ${d("skipped")}), bytes ${d("bytes")} of ${d("fullBytes")} whole`);
  ok(`upload bytes well under whole uploads (${webgl2 ? "webgl2" : "webgl1"}): ${d("bytes")} of ${d("fullBytes")} (${Math.round(100 - 100 * d("bytes") / d("fullBytes"))}% saved)`, d("bytes") < d("fullBytes") * 0.6);
}
// nothing changed since the last upload -> no GL call; a hidden-then-reused tile (fragment-core Layer) stays right
{
  const PIXI = makePIXI(), gl = makeGL(true), f = createFrame(64, 64);
  const t = frameTexture(PIXI, f.color, 64, 64, {}), d = driver(gl, t);
  clearFrame(f); painterFor(f).circle(0, 0, 0, 0); t.baseTexture.resource.update(); d.render();
  clearFrame(f); t.baseTexture.resource.update(); d.render();   // the whole-frame first box is cleared here
  const c0 = gl.calls; clearFrame(f); t.baseTexture.resource.update(); d.render();
  ok("empty step after empty step: no GL call", gl.calls === c0, gl.calls - c0);
  painterFor(f).place(20, 20).circle(0, 0, 5, 0xff00ffff); t.baseTexture.resource.update(); d.render();
  // hidden for 3 steps (no clear, no update), then reused: clear + paint elsewhere
  clearFrame(f); painterFor(f).place(50, 50).circle(0, 0, 4, 0xffff0000); t.baseTexture.resource.update(); d.render();
  ok("reused tile: GPU == CPU", d.same(f.color));
}

// ── 4. frameTexture: options mirror fromBuffer; foreign buffers refused ──
{
  const PIXI = makePIXI(), f = createFrame(16, 8), o = { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK };
  const a = frameTexture(PIXI, f.color, 16, 8, o), b = PIXI.Texture.fromBuffer(new Uint8Array(f.color.buffer, 0, 16 * 8 * 4), 16, 8, o);
  ok("baseTexture options equal fromBuffer's", JSON.stringify(a.baseTexture.options) === JSON.stringify(b.baseTexture.options), [a.baseTexture.options, b.baseTexture.options]);
  ok("resource is the frame resource, internal", a.baseTexture.resource instanceof frameResourceClass(PIXI) && a.baseTexture.resource.internal === true);
  ok("frame tracked by frameTexture", !!f.cbox);
  ok("foreign buffer -> null", frameTexture(PIXI, new Uint32Array(128), 16, 8, o) === null);
  ok("wrong size -> null", frameTexture(PIXI, f.light, 8, 16, o) === null);
  ok("class cached per PIXI", frameResourceClass(PIXI) === frameResourceClass(PIXI));
}

console.log(`frame-dirty: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
