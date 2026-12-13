// pix-layer.js: a low-res full-screen pixel layer for animation scripts (Army's / Soul Confluence's "PixLayer"),
// with three cost savers that can each be switched off on their own (pilot 2026-12-13, Soul Confluence first).
//
//   1. STEP CLOCK  paint + upload at most `hz` times a second on a fixed time grid, whatever the display refresh
//                  (a 144 Hz screen paints 60, not 144). hz follows the client option fxFrameRate (30/60). Motion stays
//                  time based (the caller still reads its own elapsed ms); between steps nothing is painted or uploaded.
//   2. DIRTY RECT  the layer tracks the box it painted this step; the CPU clear only zeroes last step's box and the
//                  GPU upload is ONE texSubImage2D of (this box U last box) instead of the whole texture.
//   3. MERGE       colour and light live interleaved in ONE texture (texel 2i = colour, 2i+1 = light) drawn by ONE
//                  mesh whose shader does colour (NORMAL) + light (ADD) in a single pass: one upload, one draw.
//                  RGB on screen equals the two-sprite version (both blends are premultiplied ONE-based; clamping
//                  commutes); only destination ALPHA differs (two-pass adds the light's alpha), see the handoff.
//
// Switches, in priority order: globalThis.__ONI_PIX = { hz, dirty, merge } (debug / measurement), then the
// script's cfg.pix, then the defaults (hz = fxFrameRate, dirty on, merge on). hz: 24 / 30 / 60 / any > 0, or
// "legacy" = the old throttle (steps at fxFrameRate with the 0.75 rule, i.e. 72 steps/s on a 144 Hz screen).
// All three off ({ hz: "legacy", dirty: false, merge: false }) reproduces the old PixLayer exactly.
//
// Scripts reach it like the other shared code: await import(foundry.utils.getRoute(
//   "modules/fabula-ultima-companion/scripts/shared/pix-layer.js")). No PIXI at import time (node tests import it).

const BPP = 4;   // RGBA8

// ── options ──
export function resolvePixOpts(fxHz, cfgPix) {
  const g = (globalThis.__ONI_PIX && typeof globalThis.__ONI_PIX === "object") ? globalThis.__ONI_PIX : {};
  const c = cfgPix && typeof cfgPix === "object" ? cfgPix : {};
  const pick = (k) => (g[k] !== undefined ? g[k] : c[k]);
  const base = Number(fxHz) === 30 ? 30 : 60;
  const h = pick("hz");
  const hz = h === "legacy" ? "legacy" : Number(h) > 0 ? Number(h) : base;
  return { hz, fxHz: base, dirty: pick("dirty") !== false, merge: pick("merge") !== false };
}

// ── 1. step clock ──
// tick(el) -> null (no step this render) or { el, dt } (dt in s, first step = one step). Grid mode steps on the first
// render at or past each grid line k x stepMs (minus a slack of a quarter step for the prerender clock's 1-4 ms
// jitter), so the average is exactly hz with no drift on any display rate; two steps are never < half a step apart.
export function stepClock(hz, o = {}) {
  const legacy = hz === "legacy";
  const rate = legacy ? (Number(o.fxHz) === 30 ? 30 : 60) : Math.max(1, Number(hz) || 60);
  const stepMs = 1000 / rate;
  const slack = o.slackMs != null ? o.slackMs : stepMs * 0.25;
  const maxDt = o.maxDt != null ? o.maxDt : 0.05;
  let lastEl = -1, lastIdx = -Infinity;
  const C = { hz: rate, legacy, stepMs, steps: 0, renders: 0 };
  C.tick = (el) => {
    C.renders++;
    if (legacy) {
      if (lastEl >= 0 && el - lastEl < stepMs * 0.75) return null;
    } else {
      const idx = Math.floor((el + slack) / stepMs);
      if (lastEl >= 0 && (idx <= lastIdx || el - lastEl < stepMs * 0.5)) return null;   // + never two steps closer than half a step (a jittery high-Hz display)
      lastIdx = idx;
    }
    const dt = lastEl < 0 ? stepMs / 1000 : Math.min(maxDt, Math.max(0, (el - lastEl) / 1000));
    lastEl = el; C.steps++;
    return { el, dt };
  };
  C.reset = () => { lastEl = -1; lastIdx = -Infinity; C.steps = 0; C.renders = 0; };
  return C;
}

// ── 2. dirty box (inclusive layer px) ──
export class DirtyBox {
  constructor() { this.reset(); }
  reset() { this.x0 = Infinity; this.y0 = Infinity; this.x1 = -Infinity; this.y1 = -Infinity; return this; }
  get empty() { return this.x1 < this.x0; }
  add(i, j) { if (i < this.x0) this.x0 = i; if (i > this.x1) this.x1 = i; if (j < this.y0) this.y0 = j; if (j > this.y1) this.y1 = j; return this; }
  copy(b) { this.x0 = b.x0; this.y0 = b.y0; this.x1 = b.x1; this.y1 = b.y1; return this; }
}
// the rect { x, y, w, h } covering every non-empty box given, or null
export function unionRect(...boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) { if (!b || b.empty) continue; x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const joinRect = (a, b) => {
  if (!a) return b ? { ...b } : null; if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

// ── the CPU side (no PIXI): buffers, the painters, the boxes, the upload rect ──
// Layout: separate (merge off) = col and lit, each w x h RGBA, pixel stride ps 4, light offset lo 0.
// merged = ONE buffer of 2w x h RGBA, col === lit, ps 8, lo 4 (colour at byte (j*w+i)*8, light 4 bytes after it).
export class PixBuffer {
  constructor(w, h, o = {}) {
    this.w = w; this.h = h; this.merge = o.merge !== false; this.dirty = o.dirty !== false;
    this.ps = this.merge ? 8 : 4; this.lo = this.merge ? 4 : 0;
    if (this.merge) { this.col = this.lit = new Uint8Array(w * h * 8); }
    else { this.col = new Uint8Array(w * h * 4); this.lit = new Uint8Array(w * h * 4); }
    this.texW = this.merge ? 2 * w : w;                    // texture width in texels
    this.box = new DirtyBox(); this.prev = new DirtyBox();
    this.stats = { steps: 0, uploads: 0, skipped: 0, reqBytes: 0, clearBytes: 0, calls: 0, bytes: 0, full: 0 };
  }
  get used() { return !this.box.empty; }
  // the old putRGB / lightRGB, same maths byte for byte (alpha-over on colour; light keeps the strongest)
  putRGB(i, j, r, g, b, a) {
    i |= 0; j |= 0;
    if (i < 0 || j < 0 || i >= this.w || j >= this.h || a <= 0.01) return;
    const X = this.box; if (i < X.x0) X.x0 = i; if (i > X.x1) X.x1 = i; if (j < X.y0) X.y0 = j; if (j > X.y1) X.y1 = j;
    const o = (j * this.w + i) * this.ps, B = this.col, da = B[o + 3] / 255;
    if (a >= 0.999 || da <= 0) { B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = Math.round(Math.max(a, da * (1 - a) + a) * 255); return; }
    const oa = a + da * (1 - a), f = a / oa;
    B[o] = B[o] + (r - B[o]) * f; B[o + 1] = B[o + 1] + (g - B[o + 1]) * f; B[o + 2] = B[o + 2] + (b - B[o + 2]) * f; B[o + 3] = oa * 255;
  }
  lightRGB(i, j, r, g, b, k) {
    i |= 0; j |= 0;
    if (i < 0 || j < 0 || i >= this.w || j >= this.h || k <= 0.01) return;
    const X = this.box; if (i < X.x0) X.x0 = i; if (i > X.x1) X.x1 = i; if (j < X.y0) X.y0 = j; if (j > X.y1) X.y1 = j;
    const o = (j * this.w + i) * this.ps + this.lo, B = this.lit, a = Math.min(1, k) * 255;
    if (a > B[o + 3]) { B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = a; }
  }
  // read back (tests, probes): [r, g, b, a] of the colour / light at a layer px
  colAt(i, j) { const o = (j * this.w + i) * this.ps; return Array.from(this.col.subarray(o, o + 4)); }
  litAt(i, j) { const o = (j * this.w + i) * this.ps + this.lo; return Array.from(this.lit.subarray(o, o + 4)); }
  // start of a step: zero what the buffer holds (last step's box, or everything in legacy mode), remember that box
  clear() {
    const b = this.box;
    if (!b.empty) {
      if (this.dirty) {
        const ps = this.ps, w = this.w, sep = this.lit !== this.col;
        for (let j = b.y0; j <= b.y1; j++) {
          const s = (j * w + b.x0) * ps, e = (j * w + b.x1 + 1) * ps;
          this.col.fill(0, s, e); if (sep) this.lit.fill(0, s, e);
        }
        this.stats.clearBytes += (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) * 8;   // colour + light, 4 bytes each
      } else {
        this.col.fill(0); if (this.lit !== this.col) this.lit.fill(0);
        this.stats.clearBytes += this.w * this.h * 8;
      }
    }
    this.prev.copy(b); b.reset();
  }
  // after painting: the LAYER rect to upload, or null (empty now AND last step: the GPU already holds zeros).
  // dirty off = the whole layer whenever the old rule (used || shown) asked for an upload.
  uploadRect() {
    const b = this.box, p = this.prev;
    if (b.empty && p.empty) return null;
    if (!this.dirty) return { x: 0, y: 0, w: this.w, h: this.h };
    return unionRect(b, p);
  }
  // the same rect in TEXTURE texels (merged: x and w doubled)
  texRect(r) { return r && this.merge ? { x: r.x * 2, y: r.y, w: r.w * 2, h: r.h } : r; }
  // the bytes one upload of rect costs (both textures when separate)
  rectBytes(r) { return r ? r.w * r.h * 8 : 0; }
}

// ── the GPU side: a sub-rectangle upload ──
// One texSubImage2D of rect (texels) out of a full-texture Uint8Array `data` (texW texels per row). WebGL2: the
// unpack row length / skip state picks the rows straight out of data (no copy); WebGL1: rows copied to a scratch.
// Full-width rects go as one contiguous subarray. Returns { calls, bytes }. Leaves the unpack skips at 0.
export function uploadSubRect(gl, a) {
  const { target, format, type, data, texW, rect } = a;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, a.alignment || 4);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!a.premultiply);
  const { x, y, w, h } = rect, bytes = w * h * BPP;
  if (x === 0 && w === texW) {
    gl.texSubImage2D(target, 0, 0, y, w, h, format, type, data.subarray(y * texW * BPP, (y + h) * texW * BPP));
    return { calls: 1, bytes, path: "rows" };
  }
  if (typeof gl.UNPACK_ROW_LENGTH === "number") {
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, texW); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    try { gl.texSubImage2D(target, 0, x, y, w, h, format, type, data); }
    finally { gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); }
    return { calls: 1, bytes, path: "webgl2" };
  }
  let s = a.scratch && a.scratch.length >= bytes ? a.scratch : new Uint8Array(bytes);
  for (let j = 0; j < h; j++) s.set(data.subarray(((y + j) * texW + x) * BPP, ((y + j) * texW + x + w) * BPP), j * w * BPP);
  gl.texSubImage2D(target, 0, x, y, w, h, format, type, s.subarray(0, bytes));
  return { calls: 1, bytes, path: "copy", scratch: s };
}

// a PIXI BufferResource that uploads only the pending rect (union of every rect asked since the last real upload,
// so a step whose render never bound the texture is not lost). No pending rect, or a texture not yet allocated at
// this size = the stock full upload.
const RES_CACHE = new WeakMap();
export function subRectResourceClass(PIXI) {
  const hit = RES_CACHE.get(PIXI); if (hit) return hit;
  class SubRectBufferResource extends PIXI.BufferResource {
    constructor(data, opts) { super(data, opts); this.pending = null; this.stats = (opts && opts.stats) || null; this.scratch = null; }
    addRect(r) { this.pending = joinRect(this.pending, r); }
    upload(renderer, baseTexture, glTexture) {
      const r = this.pending; this.pending = null;
      const W = baseTexture.realWidth, H = baseTexture.realHeight;
      if (!r || glTexture.width !== W || glTexture.height !== H) {
        if (this.stats) { this.stats.calls++; this.stats.bytes += W * H * BPP; this.stats.full++; }
        return super.upload(renderer, baseTexture, glTexture);
      }
      const out = uploadSubRect(renderer.gl, { target: baseTexture.target, format: baseTexture.format, type: glTexture.type, data: this.data,
        texW: W, rect: r, premultiply: baseTexture.alphaMode === PIXI.ALPHA_MODES.UNPACK, alignment: this.unpackAlignment, scratch: this.scratch });
      if (out.scratch) this.scratch = out.scratch;
      if (this.stats) { this.stats.calls += out.calls; this.stats.bytes += out.bytes; }
      return true;
    }
  }
  RES_CACHE.set(PIXI, SubRectBufferResource);
  return SubRectBufferResource;
}

// ── 3. the merged draw: one quad, colour NORMAL + light ADD in one pass (premultiplied, as the sprites were) ──
export const MERGE_VERT = `precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vUv;
void main(void) {
  vUv = aTextureCoord;
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
}`;
// t = the layer texel a NEAREST sprite would sample (floor(uv x size)); colour at atlas texel 2t, light at 2t + 1.
// out = Cpm + Lpm with alpha Ca: blended ONE, 1 - Ca this is dst(1 - Ca) + Cpm + Lpm, the two-sprite RGB.
export const MERGE_FRAG = `precision highp float;
varying vec2 vUv;
uniform sampler2D uSampler;
uniform vec2 uLayer;
uniform float uAlpha;
void main(void) {
  vec2 t = min(floor(vUv * uLayer), uLayer - 1.0);
  float v = (t.y + 0.5) / uLayer.y;
  vec4 c = texture2D(uSampler, vec2((t.x + 0.25) / uLayer.x, v));
  vec4 l = texture2D(uSampler, vec2((t.x + 0.75) / uLayer.x, v));
  gl_FragColor = vec4(c.rgb + l.rgb, c.a) * uAlpha;
}`;

// ── the layer: PixBuffer + its display objects ──
// new PixLayer(PIXI, parent, { w, h, k, merge, dirty, name }). Paint with putRGB / lightRGB (layer px), then per
// step: clear() BEFORE painting, upload(ox, oy) after (positions the display and asks for the rect).
export class PixLayer extends PixBuffer {
  constructor(PIXI, parent, o) {
    super(o.w, o.h, o);
    this.name = o.name || "pix"; this.k = o.k || 1;
    const Res = subRectResourceClass(PIXI);
    const mkTex = (data, tw) => {
      const res = new Res(data, { width: tw, height: this.h, stats: this.stats });
      const bt = new PIXI.BaseTexture(res, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK, mipmap: PIXI.MIPMAP_MODES.OFF,
        format: PIXI.FORMATS.RGBA, type: PIXI.TYPES.UNSIGNED_BYTE, width: tw, height: this.h });
      return { res, tex: new PIXI.Texture(bt) };
    };
    this.res = []; this.views = [];
    if (this.merge) {
      const { res, tex } = mkTex(this.col, this.texW);
      const W = this.w, H = this.h;
      const geom = new PIXI.Geometry()
        .addAttribute("aVertexPosition", new Float32Array([0, 0, W, 0, W, H, 0, H]), 2)
        .addAttribute("aTextureCoord", new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)
        .addIndex(new Uint16Array([0, 1, 2, 0, 2, 3]));
      const shader = PIXI.Shader.from(MERGE_VERT, MERGE_FRAG, { uSampler: tex, uLayer: new Float32Array([W, H]), uAlpha: 1 });
      shader.update = function () { this.uniforms.uAlpha = this.alpha != null ? this.alpha : 1; };
      const mesh = new PIXI.Mesh(geom, shader);
      mesh.blendMode = PIXI.BLEND_MODES.NORMAL;
      this.res.push(res); this.views.push(mesh); this._tex = [tex]; this._geom = geom;
    } else {
      const a = mkTex(this.col, this.w), b = mkTex(this.lit, this.w);
      const sc = new PIXI.Sprite(a.tex), sl = new PIXI.Sprite(b.tex);
      sl.blendMode = PIXI.BLEND_MODES.ADD;
      this.res.push(a.res, b.res); this.views.push(sc, sl); this._tex = [a.tex, b.tex];
    }
    for (const v of this.views) { v.scale.set(this.k); v.eventMode = "none"; v.name = "oni-pix-" + this.name; parent.addChild(v); }
  }
  upload(ox, oy) {
    for (const v of this.views) v.position.set(ox, oy);
    this.stats.steps++;
    const r = this.uploadRect();
    if (!r) { this.stats.skipped++; return null; }
    const tr = this.texRect(r);
    for (const res of this.res) { try { res.addRect(tr); res.update(); } catch (e) {} }
    this.stats.uploads++; this.stats.reqBytes += this.rectBytes(r);
    return r;
  }
  // allocate + upload the whole texture once, off the busy frames (the old warm-up's LB.upload)
  warm(ox = 0, oy = 0) {
    for (const v of this.views) v.position.set(ox, oy);
    for (const res of this.res) { try { res.addRect({ x: 0, y: 0, w: this.texW, h: this.h }); res.update(); } catch (e) {} }
  }
  destroy() {
    for (const v of this.views) { try { v.parent && v.parent.removeChild(v); } catch (e) {} }
    if (this.merge) { try { this.views[0].destroy(); } catch (e) {} try { this._geom.destroy(); } catch (e) {} try { this._tex[0].destroy(true); } catch (e) {} }
    else for (const v of this.views) { try { v.destroy({ texture: true, baseTexture: true }); } catch (e) {} }
    this.views = []; this.res = [];
  }
}

// one line for a probe / the measurement: what the layers cost so far
export function pixReport(opts, clock, layers) {
  const L = layers.map((l) => ({ name: l.name, merge: l.merge, dirty: l.dirty, ...l.stats }));
  return { opts, hz: clock ? clock.hz : null, steps: clock ? clock.steps : null, renders: clock ? clock.renders : null, layers: L,
    uploadBytes: L.reduce((n, l) => n + l.bytes, 0), uploadCalls: L.reduce((n, l) => n + l.calls, 0), clearBytes: L.reduce((n, l) => n + l.clearBytes, 0) };
}
