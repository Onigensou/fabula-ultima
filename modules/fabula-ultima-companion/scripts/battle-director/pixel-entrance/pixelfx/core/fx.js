// Frames and live effect instances.

import { Painter, markFrame } from "./painter.js";
import { uploadSubRect } from "../../../../shared/pix-layer.js";
import { clamp } from "./math.js";
import { stockActor } from "./actor.js";
import { fit, toHex } from "./color.js";

/**
 * A frame: w x h pixels whose top-left sits at (ox, oy) in world space. `color` holds opaque pixels,
 * `light` additive glow; composite() puts them together. Same shape as Sprite Fusion's VFX frames.
 */
export function createFrame(w, h, ox = 0, oy = 0) {
  const f = { w, h, ox, oy, color: new Uint32Array(w * h), light: new Uint32Array(w * h) };
  BUFS.set(f.color, f); BUFS.set(f.light, f);
  return f;
}
/**
 * Zero the frame. A tracked frame (trackFrame / frameTexture) zeroes only the box its painters wrote since the last
 * clear (every non-zero pixel lies in it), and remembers that box for the next upload. Kill switch
 * globalThis.__ONI_PIX.dirty === false: the whole buffers, as before.
 */
export function clearFrame(f) {
  const cb = f.cbox;
  if (!cb) {
    f.color.fill(0);
    f.light.fill(0);
    return f;
  }
  const part = dirtyFramesOn();
  clearBuf(f.color, f.w, f.h, cb, f.cacc, part);
  clearBuf(f.light, f.w, f.h, f.lbox, f.lacc, part);
  return f;
}

// ---- dirty frames (2026-12-13): clear and upload only what the painters touched ----
// A frame made by createFrame can be TRACKED (trackFrame, or frameTexture which tracks it): the Painter then grows
// f.cbox (color writes: put, blendPx) and f.lbox (light writes: add) by every pixel it writes, frame px, inclusive.
// clearFrame zeroes only those boxes and folds them into f.cacc / f.lacc (what changed since the GPU last got the
// buffer); the texture frameTexture made uploads (acc U box) in ONE texSubImage2D (shared/pix-layer.js uploadSubRect)
// when PIXI uploads it, i.e. on the caller's existing resource.update() + the next render that binds it. Nothing
// changed since the last upload = no GL call. The rect is computed at upload time from what the buffer holds then,
// so steps whose update() never reached the GPU are not lost.
// Invariant: every non-zero pixel lies in the box. Code that writes f.color / f.light (painter.C / .L) straight must
// mark what it CREATES (Painter.mark / markFrame); changing or zeroing an already non-zero pixel needs no mark.
// Kill switch: globalThis.__ONI_PIX = { dirty: false } -> whole clears + whole uploads (read on every call: live A/B).
const BUFS = new WeakMap();   // frame.color / frame.light -> frame
const emptyBox = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const growBox = (a, b) => { if (b.x0 < a.x0) a.x0 = b.x0; if (b.y0 < a.y0) a.y0 = b.y0; if (b.x1 > a.x1) a.x1 = b.x1; if (b.y1 > a.y1) a.y1 = b.y1; };
const resetBox = (b) => { b.x0 = b.y0 = Infinity; b.x1 = b.y1 = -Infinity; };
export const dirtyFramesOn = () => { const g = globalThis.__ONI_PIX; return !(g && typeof g === "object" && g.dirty === false); };
export { markFrame };
/** The frame a createFrame buffer (frame.color / frame.light) belongs to, or null. */
export const frameOf = (buf) => BUFS.get(buf) || null;
/** Start tracking a frame's write boxes (idempotent). The first box is the whole frame: it may hold pixels already. */
export function trackFrame(f) {
  if (!f.cbox) {
    f.cbox = { x0: 0, y0: 0, x1: f.w - 1, y1: f.h - 1 }; f.lbox = { x0: 0, y0: 0, x1: f.w - 1, y1: f.h - 1 };
    f.cacc = emptyBox(); f.lacc = emptyBox();
    const p = painters.get(f);   // a painter made before: let it see the boxes now (painterFor re-reads them anyway)
    if (p) { p.cb = f.cbox; p.lb = f.lbox; }
  }
  return f;
}
function clearBuf(B, w, h, b, acc, part) {
  if (b.x1 >= b.x0) {
    if (part) {
      const x0 = Math.max(0, b.x0), x1 = Math.min(w - 1, b.x1), y0 = Math.max(0, b.y0), y1 = Math.min(h - 1, b.y1);
      if (x0 === 0 && x1 === w - 1) B.fill(0, y0 * w, (y1 + 1) * w);
      else for (let y = y0; y <= y1; y++) B.fill(0, y * w + x0, y * w + x1 + 1);
      FRAME_STATS.clearPx += Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
    }
    growBox(acc, b); resetBox(b);
  }
  if (!part) { B.fill(0); FRAME_STATS.clearPx += w * h; }
}
/** The rect { x, y, w, h } of one buffer (which: 0 color, 1 light) that changed since its last upload, or null; consumes it. */
export function frameUploadRect(f, which) {
  const b = which ? f.lbox : f.cbox, a = which ? f.lacc : f.cacc;
  if (!b) return { x: 0, y: 0, w: f.w, h: f.h };
  const x0 = Math.max(0, Math.min(a.x0, b.x0)), y0 = Math.max(0, Math.min(a.y0, b.y0));
  const x1 = Math.min(f.w - 1, Math.max(a.x1, b.x1)), y1 = Math.min(f.h - 1, Math.max(a.y1, b.y1));
  resetBox(a);
  return x1 < x0 || y1 < y0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** What the frame textures cost so far (also globalThis.__pxFrameStats once a frameTexture exists). fullBytes = the old whole uploads. */
export const FRAME_STATS = { textures: 0, uploads: 0, sub: 0, full: 0, skipped: 0, bytes: 0, fullBytes: 0, clearPx: 0 };
const RES = new WeakMap();
/** PIXI.BufferResource that uploads only the frame's changed rect (cached per PIXI). */
export function frameResourceClass(PIXI) {
  const hit = RES.get(PIXI); if (hit) return hit;
  class FrameBufferResource extends PIXI.BufferResource {
    constructor(data, o) { super(data, o); this.frame = o.frame; this.which = o.which ? 1 : 0; this.scratch = null; }
    upload(renderer, baseTexture, glTexture) {
      const f = this.frame, S = FRAME_STATS, W = baseTexture.realWidth, H = baseTexture.realHeight;
      const r = frameUploadRect(f, this.which);
      S.uploads++; S.fullBytes += W * H * 4;
      if (!dirtyFramesOn() || glTexture.width !== W || glTexture.height !== H || W !== f.w || H !== f.h) {
        S.full++; S.bytes += W * H * 4;
        return super.upload(renderer, baseTexture, glTexture);
      }
      if (!r) { S.skipped++; return true; }
      const out = uploadSubRect(renderer.gl, { target: baseTexture.target, format: baseTexture.format, type: glTexture.type, data: this.data, texW: W, rect: r,
        premultiply: baseTexture.alphaMode === PIXI.ALPHA_MODES.UNPACK, alignment: this.unpackAlignment, scratch: this.scratch });
      if (out.scratch) this.scratch = out.scratch;
      S.sub++; S.bytes += out.bytes;
      return true;
    }
  }
  RES.set(PIXI, FrameBufferResource);
  return FrameBufferResource;
}
/**
 * PIXI.Texture.fromBuffer for a frame's own buffer (frame.color or frame.light, w x h = the frame's), same options and
 * defaults, whose resource.update() uploads only what changed. Tracks the frame. null if buf is not a createFrame
 * buffer of that size (the caller then makes its stock texture).
 */
export function frameTexture(PIXI, buf, w, h, opts) {
  const f = BUFS.get(buf);
  if (!f || f.w !== w || f.h !== h || !PIXI || !PIXI.BufferResource) return null;
  trackFrame(f);
  const Res = frameResourceClass(PIXI);
  const res = new Res(new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4), { width: w, height: h, frame: f, which: buf === f.light });
  res.internal = true;
  const bt = new PIXI.BaseTexture(res, Object.assign({ scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.NPM },
    { type: PIXI.TYPES.UNSIGNED_BYTE, format: PIXI.FORMATS.RGBA }, opts));
  FRAME_STATS.textures++;
  globalThis.__pxFrameStats = FRAME_STATS;
  return new PIXI.Texture(bt);
}

const painters = new WeakMap();
/** The painter for a frame (one per frame, reused). */
export function painterFor(frame) {
  let p = painters.get(frame);
  if (!p) painters.set(frame, (p = new Painter(frame)));
  return p.reset();
}

const FADE = 0.3;

const isRamp = (v) => Array.isArray(v) && v.length > 0 && v.every((c) => typeof c === "number" || /^#[0-9a-f]{3,8}$/i.test(c));

/**
 * An effect's options: its defaults with the caller's on top. Any color ramp (palette, or another ramp option
 * like dust or smoke) of a different length than its default is resampled to the default's length, so effects
 * can index steps by number whatever a caller passes.
 */
export function resolveOptions(meta, o = {}) {
  const opts = { ...(meta.options ?? {}), ...o };
  for (const [k, def] of Object.entries(meta.options ?? {}))
    if (isRamp(def) && isRamp(o[k]) && o[k].length !== def.length) opts[k] = fit(o[k], def.length).map(toHex);
  if (meta.actor && !opts.actor) opts.actor = stockActor(meta.actor === 2 ? 2 : 1);
  return opts;
}

/**
 * A live instance of an effect module: { update(dt), draw(frame, layer), stop(), done() }.
 * o: { x, y, flip, angle, seed, palette, light (glow strength), actor, ...the effect's own options }.
 * draw(frame, "back") draws what goes behind a character, "front" what goes in front, nothing both.
 */
export function createFx(mod, o = {}) {
  const meta = mod.meta ?? {};
  const opts = resolveOptions(meta, o);
  const impl = mod.create ? mod.create(opts) : mod;
  const D = meta.duration ?? 1;
  let t = 0, stopAt = Infinity;
  return {
    meta,
    options: opts,
    get t() {
      return t;
    },
    update(dt) {
      t += dt;
      if (!impl.update) return;
      // simulations step at 120 Hz or finer whatever the caller's frame rate, so they look the same everywhere
      const n = Math.max(1, Math.ceil(dt * 120 - 1e-9));
      for (let i = 0; i < n; i++) impl.update(dt / n, opts);
    },
    draw(frame, layer) {
      const p = painterFor(frame);
      p.place(opts.x ?? 0, opts.y ?? 0, !!opts.flip, opts.angle ?? 0);
      p.fade = stopAt === Infinity ? 1 : clamp(1 - (t - stopAt) / FADE);
      p.lightK = opts.light ?? 1;
      const tt = meta.loop ? t % D : Math.min(t, D);
      if (layer !== "front" && impl.drawBack) {
        p.layer = "back";
        impl.drawBack(p, tt, opts);
      }
      if (layer !== "back") {
        p.layer = "front";
        impl.draw(p, tt, opts);
      }
    },
    /** Let it end: loops fade out, one-shots cut short. */
    stop() {
      if (stopAt === Infinity) stopAt = t;
    },
    done() {
      return t - stopAt >= FADE || (!meta.loop && t >= D);
    },
  };
}

/**
 * Color over a background, plus light, into RGBA bytes (a Uint8ClampedArray or Buffer, w * h * 4).
 * bg: null for transparent, a color number, or a Uint32Array of the frame's size. Over transparency, light
 * becomes color with alpha (its brightest channel), which reads as additive over dark backgrounds.
 */
export function composite(f, out, bg = null, lightK = 1) {
  const n = f.w * f.h, C = f.color, L = f.light, flat = typeof bg === "number";
  for (let i = 0; i < n; i++) {
    const c = C[i], l = L[i] & 0xffffff;
    let r, g, b, a;
    const ca = c >>> 24;
    if (ca === 255) {
      r = c & 255; g = (c >>> 8) & 255; b = (c >>> 16) & 255; a = 255;
    } else if (bg === null) {
      // translucent color over nothing keeps its alpha
      r = c & 255; g = (c >>> 8) & 255; b = (c >>> 16) & 255; a = ca;
    } else {
      const k = flat ? bg : bg[i], f = ca / 255;
      r = (c & 255) * f + (k & 255) * (1 - f); g = ((c >>> 8) & 255) * f + ((k >>> 8) & 255) * (1 - f);
      b = ((c >>> 16) & 255) * f + ((k >>> 16) & 255) * (1 - f); a = 255;
    }
    if (l) {
      const lr = (l & 255) * lightK, lg = ((l >>> 8) & 255) * lightK, lb = ((l >>> 16) & 255) * lightK;
      if (a < 255) {
        // over transparency: premultiply what's there, add the light, divide by the new alpha
        const pa = a / 255, pr = r * pa + lr, pg = g * pa + lg, pb = b * pa + lb;
        const na = Math.min(1, Math.max(pa, Math.max(lr, lg, lb) / 255));
        if (na > 0) { r = Math.min(255, pr / na); g = Math.min(255, pg / na); b = Math.min(255, pb / na); a = na * 255; }
      } else {
        r = Math.min(255, r + lr); g = Math.min(255, g + lg); b = Math.min(255, b + lb);
      }
    }
    const j = i * 4;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = a;
  }
  return out;
}
