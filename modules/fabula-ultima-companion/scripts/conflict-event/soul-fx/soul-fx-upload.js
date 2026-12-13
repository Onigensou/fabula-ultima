// ============================================================================
// Soul-flame texture uploads without the browser's premultiply (2026-12-13, soul-flame-upload).
//
// The idle fire of a Soul Fragment (soul-fx-runtime.js FragmentFire.replay) and every view of a hero's baked loop
// (oath-fragment-fire.js OathFireView: the post-Oath servant look, the Oath show) replay an RLE-packed 30 Hz loop into
// a pixel buffer and re-upload it per slot. They uploaded STRAIGHT alpha with UNPACK_PREMULTIPLY_ALPHA on, so Chrome
// converted every texel of the whole buffer on the main thread (the BufferResource.upload line of the 12-12 profiles:
// 0.8-1.1 ms a frame). This is the crystal host's pattern (crystal-host-lib.js bufferSprite + crystal-painter.js
// premultiply, measured -2.6 ms a frame on the crystal, 2026-11-10):
//   1. each baked slot is premultiplied ONCE (lazily, the first time it is replayed; cached per packed array), with the
//      crystal's rounding (v * a + 127) / 255, so the upload converts nothing (alphaMode PMA);
//   2. only the box of (this slot's pixels U the last slot's pixels) is cleared, written and uploaded
//      (shared/pix-layer.js subRectResourceClass: WebGL2 UNPACK_ROW_LENGTH / SKIP_*), and nothing at all when both
//      slots are empty.
// The GPU texture is the same premultiplied image either way, so the look is the same (to the rounding of a texel's
// premultiply). Anything unusual (first upload, a live / straight frame, a resize, a lost context, WebGL1) uploads the
// whole buffer, which is always exact.
// Kill switch for the Staging A/B: globalThis.__ONI_FLAME_UPLOAD = "legacy" -> the old path (straight unpack of the
// whole buffer, full upload, browser premultiply), read on every slot change.
// Without a real PIXI BufferResource (node test stubs) the textures are the old fromBuffer ones and every call takes
// the old path, so those tests see the old behaviour.
// ============================================================================
import { subRectResourceClass } from "../../shared/pix-layer.js";

/** The kill switch (read per call: the A/B can flip it live). */
export const legacyUpload = () => globalThis.__ONI_FLAME_UPLOAD === "legacy";

/** Premultiply one ABGR word (r in the low byte), the crystal painter's rounding. */
export function premulWord(v) {
  if (v === 0) return 0;
  const a = v >>> 24;
  if (a === 255) return v >>> 0;
  if (a === 0) return 0;
  const r = ((v & 255) * a + 127) / 255 | 0, g = (((v >>> 8) & 255) * a + 127) / 255 | 0, b = (((v >>> 16) & 255) * a + 127) / 255 | 0;
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

const _pm = new WeakMap();   // straight RLE (Uint32Array) -> { W, rle: premultiplied RLE, box: [x0, y0, x1, y1] | null }
let _pmBytes = 0;
/**
 * A packed slot (rlePack: [zeros, n, n literal words]...) premultiplied, with the box of its literal words in a frame
 * W texels wide (a run that wraps a row widens the box to the full width; never too small). Made once per array.
 */
export function pmaOf(rle, W) {
  const hit = _pm.get(rle);
  if (hit && hit.W === W) return hit;
  const out = new Uint32Array(rle.length);
  let o = 0, i = 0, x0 = W, y0 = Infinity, x1 = -1, y1 = -1;
  const n = rle.length;
  while (o < n) {
    const z = rle[o]; out[o++] = z; i += z;
    const l = rle[o]; out[o++] = l;
    if (l > 0) {
      const ya = (i / W) | 0, yb = ((i + l - 1) / W) | 0;
      if (ya === yb) { const xa = i - ya * W, xb = xa + l - 1; if (xa < x0) x0 = xa; if (xb > x1) x1 = xb; }
      else { x0 = 0; x1 = W - 1; }
      if (ya < y0) y0 = ya;
      if (yb > y1) y1 = yb;
      for (const e = o + l; o < e; o++) out[o] = premulWord(rle[o]);
      i += l;
    }
  }
  const ent = { W, rle: out, box: x1 < 0 ? null : [x0, y0, x1, y1] };
  _pm.set(rle, ent);
  _pmBytes += out.byteLength;
  return ent;
}
/** Rigs: bytes of premultiplied copies made so far (a cumulative counter; the copies go with their slots). */
export const pmaBytesMade = () => _pmBytes;

/* ── The texture ─────────────────────────────────────────────────────────── */

const _cls = new WeakMap();   // PIXI -> the resource class (or false: no real BufferResource, i.e. a test stub)
function flameResClass() {
  const P = globalThis.PIXI;
  if (!P) return null;
  let C = _cls.get(P);
  if (C !== undefined) return C || null;
  C = false;
  try {
    if (typeof P.BufferResource === "function" && typeof P.BufferResource.prototype?.upload === "function" && typeof P.BaseTexture === "function" && typeof P.Texture === "function") {
      const Base = subRectResourceClass(P);
      // full: the next upload sends the whole buffer whatever rect is pending (a straight frame, the first PMA frame)
      C = class FlameBufferResource extends Base {
        constructor(data, opts) { super(data, opts); this.flameFx = true; this.full = true; this.box = undefined; this.uploads = 0; this.bytes = 0; }
        upload(renderer, baseTexture, glTexture) {
          const r = this.full ? null : this.pending;
          if (this.full) { this.full = false; this.pending = null; }
          this.uploads++; this.bytes += r ? r.w * r.h * 4 : baseTexture.realWidth * baseTexture.realHeight * 4;
          return super.upload(renderer, baseTexture, glTexture);
        }
      };
    }
  } catch { C = false; }
  _cls.set(P, C);
  return C || null;
}

/**
 * A NEAREST texture over the frame buffer `buf` (a Uint32Array view of w x h texels). With a real PIXI it uploads only
 * dirty boxes of premultiplied bytes (flameReplay); else (node stubs) the old straight fromBuffer texture.
 */
export function flameTexture(buf, w, h) {
  const u8 = new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4), P = PIXI, C = flameResClass();
  if (!C) return P.Texture.fromBuffer(u8, w, h, { scaleMode: P.SCALE_MODES.NEAREST, alphaMode: P.ALPHA_MODES.UNPACK });
  const res = new C(u8, { width: w, height: h });
  const base = new P.BaseTexture(res, { scaleMode: P.SCALE_MODES.NEAREST, alphaMode: P.ALPHA_MODES.UNPACK });
  return new P.Texture(base);
}
const resOf = (sprite) => sprite?.texture?.baseTexture?.resource ?? null;

/**
 * The buffer was written STRAIGHT (a live draw, the legacy replay): upload all of it with the browser's premultiply,
 * as before. Old textures: just update().
 */
export function flameUploadStraight(sprite) {
  try {
    const res = resOf(sprite);
    if (!res) return;
    if (res.flameFx) { sprite.texture.baseTexture.alphaMode = PIXI.ALPHA_MODES.UNPACK; res.full = true; res.box = undefined; res.pending = null; }
    res.update();
  } catch { /* gone */ }
}

/** The old unpack (cleared first; no subarray per run). */
function unpackAll(rle, dst) {
  dst.fill(0);
  let o = 0, i = 0;
  const n = rle.length;
  while (o < n) { i += rle[o++]; const l = rle[o++], e = o + l; while (o < e) dst[i++] = rle[o++]; }
}

/**
 * Show the packed slot `rle` (straight, as baked) in `sprite`, whose texture is over `dst` (W texels a row).
 * New path: the slot's premultiplied copy, only the union box cleared / written / uploaded, nothing when both empty.
 * Legacy (switch, or an old texture): the whole buffer unpacked straight and uploaded. -> true when an upload was asked.
 */
export function flameReplay(sprite, dst, rle, W) {
  const res = resOf(sprite);
  if (!res) return false;
  if (!res.flameFx || legacyUpload()) { unpackAll(rle, dst); flameUploadStraight(sprite); return true; }
  const p = pmaOf(rle, W), prev = res.box, cur = p.box;
  if (prev === null && cur === null) return false;   // empty then, empty now: the texture already is this slot
  // clear what the last slot drew (whole rows: the rest of each row is already zero); unknown = all of it
  if (prev === undefined) dst.fill(0); else if (prev) dst.fill(0, prev[1] * W, (prev[3] + 1) * W);
  const s = p.rle, n = s.length;
  let o = 0, i = 0;
  while (o < n) { i += s[o++]; const l = s[o++], e = o + l; while (o < e) dst[i++] = s[o++]; }
  try {
    const bt = sprite.texture.baseTexture;
    if (prev === undefined || bt.alphaMode !== PIXI.ALPHA_MODES.PMA) { bt.alphaMode = PIXI.ALPHA_MODES.PMA; res.full = true; }
    else {
      const a = prev ?? cur, b = cur ?? prev;
      const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[2], b[2]), y1 = Math.max(a[3], b[3]);
      res.addRect({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    res.box = cur;
    res.update();
  } catch { /* gone */ }
  return true;
}
