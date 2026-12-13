// ============================================================================
// Soul Tithe FX — the in-game host (every client).
//
// Plays the user-approved round-end effects (soul-fx-effects.js) on the battle
// view, and keeps every Soul Fragment burning (soul-fx-lib.js makeSoulFlame).
// The rules (events/soul-tithe.js) run on the GM; they call presentSoulFx(),
// which broadcasts the show and hands back the beat clock the writes follow.
//
// DENSITY: one effect pixel = one screen pixel at the scene's default battle
// view, the pixel-entrance rule (pixel-entrance-fx.js): drawn on CPU frames,
// uploaded as NEAREST textures, scaled with the camera, never re-rasterised.
//
// SPACE: the cross-field effects draw in "field space": E = D x the world point
// where the 3D camera draws it (drawnMap), so a silhouette is captured at
// D x its drawn scale and lines up 1:1 with its mesh. One field container per
// show (position 0, scale 1/D), at the depth of the frontmost token involved.
// Each fragment's idle fire rides its own token instead (two containers, just
// behind and just in front of its mesh), so it follows it wherever it goes.
//
// THE APPROVED CUTBACKS (2026-11-09):
//   - Idle fire is BAKED: it loops every 2 s and is a pure function of the
//     clock, so every live frame drawn at a 1/30 s slot is kept (run-length
//     packed) and replayed from then on. Live drawing only while it is
//     igniting, flaring or not yet baked.
//   - Everything updates at 30 fps; the simulation still sub-steps at 1/120 s.
//   - Tight textures: every layer of every effect is its own small texture
//     that follows what it draws (soul-fx-effects `layers`).
//   - The idle fire's big soft lights (halo, column, floor pool) are GPU
//     sprites, not pixels.
//   - Per-silhouette data is built once per art (cached) at the start.
//   - Draws are spread across display frames under a per-frame budget, so a
//     30 fps tick never lands as one long frame on a fast screen.
//
// A NEW fragment is spawned hidden (token flag soulFxHoldUntil, server time):
// every client keeps it invisible until its own Soul Tithe arrival reveals it,
// or the hold runs out (a client that missed the show, an F5). Nothing here
// writes a document.
// ============================================================================

import { warn, log } from "../../battle-director/logger.js";
import { restViewFor } from "../../battle-director/director-camera.js";
import { shadowSpriteFor, STYLE as SHADOW_STYLE } from "../../sprite-shadow/sprite-shadow-renderer.js";
import { shouldRender, hasOtherViewers } from "../../battle-director/presentation-clock.js";
import { registerExternalDefeat } from "../../battle-director/defeat-fx.js";
import { getClientOption } from "../../shared/client-options.js";
import { createFrame, clearFrame, painterFor } from "../../battle-director/pixel-entrance/pixelfx/core/index.js";
import { makeSil, placeSil, makeSoulFlame, FLAME_LOOP, SOUL } from "./soul-fx-lib.js";
import { makeTithe, makeCalling, makeDestroy, TITHE, CALLING, DESTROY } from "./soul-fx-effects.js";
import { SOUL_SFX, SOUL_SFX_URLS, STACK_VOL } from "./soul-fx-sfx.js";
import { makeCueTrack } from "../../shared/sfx-cues.js";
import { playSfx, preloadSfx } from "../../battle-director/director-sfx.js";
import { readLingerLook, sameLook, sameIntake, resolveToward, lingerAmount, actorConcernsToken } from "./soul-fx-linger.js";
import { IntakeLoop, INTAKE_K, liveIntakeLoops, dropAllIntakeLoops, warmIntakeTextures } from "./soul-fx-intake.js";
// the A/B switch only (a tiny pure module); the bake and its Worker load on demand, never while the mode is off
import { wantsParticle } from "../../shared/particle-flame/trial-switch.js";
import { flameTexture, flameReplay, flameUploadStraight } from "./soul-fx-upload.js";

const MODULE_ID = "fabula-ultima-companion";
const ACTION_PLAY = "FU_SOUL_FX_PLAY";
export const HOLD_FLAG = "soulFxHoldUntil";
/** How long a new fragment stays hidden waiting for its arrival (ms of server time). */
export const HOLD_MS = 9000;

/** The fragment's look: the token's own tint and alpha (written by the rules) and this lift on top. */
export const FRAGMENT_LOOK = Object.freeze({ tint: "#a6ff9c", alpha: 0.9, lift: 1.6, screen: [0.07, 0.19, 0.08] });

// Two rates (2026-11-09 "is 60 viable?"): FX_HZ = the transient shows and any LIVE
// fire (igniting, flaring), each user's "Effects frame rate" option (60 or 30, Party
// Menu > Config > Graphic); BAKE_HZ = the idle fire's baked loop, fixed at 30 (at 60 its
// memory doubles and it bakes slower; measured in tools/staging-world/soul-fx-hz.mjs).
let FX_HZ = 30;
let BAKE_HZ = 30;
function applyRateOption() {
  const v = Number(getClientOption("fxFrameRate"));
  FX_HZ = v === 30 || v === 60 ? v : 60;
  _lastFx = -1;
}
const SUB_DT = 1 / 120;
const BUDGET_MS = 4;          // draw work per display frame before the rest waits a frame
const MASK_ALPHA = 96;
const TOKEN_WAIT_MS = 1500;
let BAKE_SLOTS = Math.round(FLAME_LOOP * BAKE_HZ);

const isFragmentDoc = (doc) => doc?.flags?.[MODULE_ID]?.soulFragment === true;
/** The fragment's destruction is already recorded on its mark AE (announceDestroyed writes soulDestroyedFired before any refund or delete). */
const isDoomed = (t) => { try { return !!t?.actor?.effects?.some((e) => e?.flags?.[MODULE_ID]?.soulDestroyedFired === true); } catch { return false; } };
const DOOM_HIDE_MS = 10000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const serverNow = () => { try { return game.time.serverTime; } catch { return Date.now(); } };

/* ── Geometry ───────────────────────────────────────────────────────────── */

function densityFor(scene) {
  try { const v = restViewFor(scene); if (v?.scale > 0) return v.scale; } catch { /* no stage */ }
  return canvas.stage?.scale?.x || 1;
}
function mapOf(token) { try { return globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(token) ?? null; } catch { return null; } }
/** Where a 2D point placed against the token's spot is drawn (world px), and the drawn scale. */
function drawn(token, p) {
  const m = mapOf(token);
  return m ? { x: m.bx + (p.x - m.fx) * m.m, y: m.by + (p.y - m.fy) * m.m, m: m.m } : { x: p.x, y: p.y, m: 1 };
}
// The mesh's 2D box in primary space (outside a render getBounds gives the 2D spot).
function meshGeometry(token) {
  const mesh = token.mesh;
  try {
    const b = mesh.getBounds(false);
    if (b && b.width > 0 && b.height > 0) {
      const inv = (x, y) => canvas.primary.worldTransform.applyInverse(new PIXI.Point(x, y));
      const tl = inv(b.x, b.y), br = inv(b.x + b.width, b.y + b.height);
      return { x0: tl.x, y0: tl.y, w: br.x - tl.x, h: br.y - tl.y, flip: (mesh.scale?.x ?? 1) < 0 ? -1 : 1 };
    }
  } catch { /* fall through */ }
  const w = Math.abs(mesh.width) || token.w, h = Math.abs(mesh.height) || token.h;
  return { x0: token.center.x - w / 2, y0: token.center.y - h / 2, w, h, flip: (mesh.scale?.x ?? 1) < 0 ? -1 : 1 };
}
function tokenArt(token) {
  const tex = globalThis.__ONI_CREATURE_RIG__?.paintedTexture?.(token) ?? token.mesh?.texture;   // painted art, not a creature rig's live canvas
  const src = tex?.baseTexture?.resource?.source ?? null;
  if (!src) return null;
  const video = typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement;
  const w = video ? src.videoWidth : (src.naturalWidth ?? src.width), h = video ? src.videoHeight : (src.naturalHeight ?? src.height);
  if (!(w > 0 && h > 0)) return null;
  // (ascension-flame-pose) the frame the mesh shows: a battler-pose strip shows one frame of a wider image (a strip's
  // frames share one shape, so the key stays the URL and a new frame never re-captures); a whole image: the whole source
  const f = tex.frame, rs = tex.baseTexture?.resolution || 1;
  const crop = tex.valid !== false && f && f.width > 0 && f.height > 0 && (Math.round(f.width * rs) < w || Math.round(f.height * rs) < h)
    ? { x: f.x * rs, y: f.y * rs, w: f.width * rs, h: f.height * rs } : null;
  return { src, w, h, crop, key: src.currentSrc || src.src || token.document?.texture?.src || "" };
}
/** (ascension-flame-pose) The art the token's mesh shows NOW (its URL: the battler-pose pose art or the own image), or null.
 *  Cheap (no capture): a fire baked from the token compares it with the art its bake was shaped from (loop.art). */
export function tokenArtKey(token) { try { return token && !token.destroyed && token.mesh && !token.mesh.destroyed ? tokenArt(token)?.key || null : null; } catch { return null; } }
/** The float the TokenMagic filters draw this frame (idle Float + hover lift), world px, + = down. */
function floatDy(token) {
  const mesh = token?.mesh, fs = mesh?.filters;
  if (!fs?.length) return 0;
  let t = 0, pad = 0;
  for (const f of fs) {
    const ty = Number(f?.translationY);
    if (!f?.filterId || !Number.isFinite(ty) || ty === 0) continue;
    t += ty; pad = Math.max(pad, Number(f.padding) || 0);
  }
  if (!t) return 0;
  // a positive translation draws the body HIGHER (sprite-shadow-airborne FLY.sign, verified
  // live); the frame is the mesh plus its padding, the shadow's own lift formula
  return -t * (Math.abs(mesh.height) + 2 * pad) * (mapOf(token)?.m ?? 1);
}
function tokenReady(token) {
  return !!(token && !token.destroyed && token.mesh && !token.mesh.destroyed && tokenArt(token));
}
async function waitTokens(ids) {
  const t0 = performance.now();
  for (;;) {
    const ts = ids.map((id) => canvas?.tokens?.get?.(id) ?? null);
    if (ts.every(tokenReady)) return ts;
    if (performance.now() - t0 > TOKEN_WAIT_MS) return ts.map((t) => (tokenReady(t) ? t : null));
    await new Promise((r) => setTimeout(r, 40));
  }
}

/* ── Colour ─────────────────────────────────────────────────────────────── */

const hexRgb = (h) => { const n = parseInt(String(h).replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const TINT = hexRgb(FRAGMENT_LOOK.tint);
const C6 = [SOUL[6] & 255, (SOUL[6] >>> 8) & 255, (SOUL[6] >>> 16) & 255];
/** What the mesh shows for an art pixel: tint (the document), then the lift (our filter). */
function fragmentColour(r, g, b) {
  const L = FRAGMENT_LOOK.lift, S = FRAGMENT_LOOK.screen;
  const f = (v, t, s) => Math.round(clamp(((v * t) / 255 / 255) * L * (1 - s) + s, 0, 1) * 255);
  return [f(r, TINT[0], S[0]), f(g, TINT[1], S[1]), f(b, TINT[2], S[2])];
}
/** The lift as a ColorMatrix, mixed toward the soul's pale step by `bright`. */
export function liftMatrix(bright = 0) {
  const L = FRAGMENT_LOOK.lift, S = FRAGMENT_LOOK.screen, b = clamp(bright, 0, 1), k = 1 - b;
  const g = (i) => L * (1 - S[i]) * k, o = (i) => S[i] * k + (C6[i] / 255) * b;
  return [g(0), 0, 0, 0, o(0), 0, g(1), 0, 0, o(1), 0, 0, g(2), 0, o(2), 0, 0, 0, 1, 0];
}
/** The owner drained toward a cold ash of their own value (the mock's ash()). */
function ashMatrix(k) {
  const a = clamp(k, 0, 1), q = 1 - a, R = [0.299, 0.587, 0.114], T = [0.8, 0.9, 0.86];
  const row = (i) => [0, 1, 2].map((j) => (i === j ? q : 0) + a * T[i] * R[j]);
  return [...row(0), 0, 0, ...row(1), 0, 0, ...row(2), 0, 0, 0, 0, 0, 1, 0];
}
const CMF = () => PIXI.ColorMatrixFilter ?? PIXI.filters?.ColorMatrixFilter;
/** Keep `filter` on the mesh (TokenMagic rewrites the whole array: put it back when it does). */
function ensureFilter(mesh, filter) {
  if (!mesh || mesh.destroyed || !filter) return;
  const fs = mesh.filters ?? [];
  if (!fs.includes(filter)) mesh.filters = [...fs, filter];
}
function dropFilter(mesh, filter) {
  if (!mesh || mesh.destroyed || !filter) return;
  const fs = mesh.filters ?? [];
  if (fs.includes(filter)) mesh.filters = fs.filter((f) => f !== filter).length ? fs.filter((f) => f !== filter) : null;
}

/* ── Silhouettes (cached per art and size) ──────────────────────────────── */

const _artCache = new Map();
function captureArt(token, dens, fragment) {
  const geo = meshGeometry(token), art = tokenArt(token);
  if (!art) return null;
  const W = Math.max(1, Math.round(geo.w * dens)), H = Math.max(1, Math.round(geo.h * dens));
  const key = `${art.key}|${W}x${H}|${geo.flip}|${fragment ? 1 : 0}`;
  let a = _artCache.get(key);
  if (!a) {
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    if (geo.flip < 0) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    if (art.crop) ctx.drawImage(art.src, art.crop.x, art.crop.y, art.crop.w, art.crop.h, 0, 0, W, H); else ctx.drawImage(art.src, 0, 0, W, H);
    let data;
    try { data = ctx.getImageData(0, 0, W, H).data; } catch (e) { warn("soul-fx: token art cannot be read (CORS)", e); return null; }
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > MASK_ALPHA) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h), pixels = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * W + x0 + x) * 4;
      if (data[i + 3] <= MASK_ALPHA) continue;
      mask[y * w + x] = 1;
      const [r, g, b] = fragment ? fragmentColour(data[i], data[i + 1], data[i + 2]) : [data[i], data[i + 1], data[i + 2]];
      pixels[y * w + x] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    a = { x0, y0, w, h, sil: makeSil({ x: 0, y: 0, w, h, mask, pixels }) };
    if (_artCache.size > 48) _artCache.delete(_artCache.keys().next().value);
    _artCache.set(key, a);
  }
  return { ...a, geo };
}
/** The token's silhouette in field space (effect px of where it is drawn now, un-floated). */
export function fieldSil(token, D, fragment) {
  const m = mapOf(token)?.m ?? 1, dens = D * m;
  const a = captureArt(token, dens, fragment);
  if (!a) return null;
  const d = drawn(token, { x: a.geo.x0 + a.x0 / dens, y: a.geo.y0 + a.y0 / dens });
  return placeSil(a.sil, Math.round(d.x * D), Math.round(d.y * D));
}
/**
 * (2026-12-12, oath-particle-flame) `token`'s art as a Soul Fragment's fire sees it: captured at the fragment density D
 * (densityFor: the rest view's scale), fragment-coloured, placed with the feet at the origin as FragmentFire.assemble
 * places it. The Oath show bakes its heroes' loops from this (sealing-crystal/oath-fragment-fire.js).
 * -> { sil, W, H, x0, y0, flip, key, D } (W x H: the mesh's whole 2D box at D; x0, y0: the art's opaque box in it) | null.
 */
export function fragmentSilOf(token, D = densityFor(canvas.scene)) {
  if (!tokenReady(token) || !(D > 0)) return null;
  const a = captureArt(token, D, true);
  if (!a) return null;
  const W = Math.max(1, Math.round(a.geo.w * D)), H = Math.max(1, Math.round(a.geo.h * D));
  const art = tokenArt(token)?.key ?? "";   // the art this capture is shaped from (ascension-flame-pose: loop.art)
  return { sil: placeSil(a.sil, -Math.round(a.w / 2), -a.h), W, H, x0: a.x0, y0: a.y0, flip: a.geo.flip, D, art, key: `${art}|${W}x${H}|${a.geo.flip}` };
}
/**
 * (2026-12-12, oath-particle-flame) One fragment-loop bake on the fragments' own shared on-demand Worker (made here, ended
 * when no bake waits). sil = the placed { x, y, w, h, mask }; opts as FragmentFire.pfBegin's (+ ring: the foot ring merged in
 * the Worker); hz / loop default to the fragments' own. cb(err, data, crashed). -> cancel(). Throws when no Worker can start.
 */
export function askFragmentBake(sil, opts, cb) {
  const id = pfAsk({ sil, opts: { hz: BAKE_HZ, loop: FLAME_LOOP, pack: true, ...opts } }, cb);
  return () => pfCancelAsk(id);
}
/**
 * (2026-12-12, oath-v5-fix) A REAL fragment's fire as it burns now, for a show whose stand-in takes its place (the Oath's
 * look-alike from the collapse on): the loop it replays (every slot baked: the particle loop, or a lingering look's own),
 * its frame, its art capture, and slotNow() = the slot the fire shows at this moment (its own clock and rule). The stand-in
 * replays the same slots on the same clock, so nothing changes at the swap. The slot arrays are the fire's own: read only.
 * -> { slots, frame, hz, N, light, flight, sil, cap, slotNow, via } | null (no fire built, or its loop not all baked).
 */
export function fragmentFireLoop(tokenId) {
  const f = _fires.get(tokenId), a = f?.art, fr = f?.frames?.back;
  if (!f?.built || !a || !fr || !f.sil) return null;
  const bake = f.linger ? f.bakedL : f.baked;
  if (!bake || bake.length !== BAKE_SLOTS || bake.some((b) => !b)) return null;
  const hz = BAKE_HZ, N = BAKE_SLOTS, D = f.D;
  const slotNow = () => { const t = ((_clock() / 1000) % FLAME_LOOP + FLAME_LOOP) % FLAME_LOOP; return Math.floor(t * hz) % N; };
  return { slots: bake, frame: { w: fr.w, h: fr.h, ox: fr.ox, oy: fr.oy }, hz, N,
    light: bake.some((s) => s[1].length > 2), flight: bake.some((s) => s[3].length > 2),
    // sil.x / cap.W, H unrounded: the feet exactly where step() puts this fire's origin (feet2d), not half an effect px off
    sil: { x: -a.w / 2, y: f.sil.y, w: f.sil.w, h: f.sil.h, pixels: null },
    cap: { W: a.geo.w * D, H: a.geo.h * D, x0: a.x0, y0: a.y0, flip: a.geo.flip, D },
    slotNow, via: f.linger ? "linger" : f.pfState === "ready" ? "particle" : "baked" };
}
/** The token's feet (bottom centre of its art) in 2D world px, for a silhouette captured at `dens`. */
function feet2d(a, dens, dx = 0, dy = 0) {
  return { x: a.geo.x0 + (a.x0 + a.w / 2) / dens + dx, y: a.geo.y0 + (a.y0 + a.h) / dens + dy };
}
/**
 * The token's 2D foot point as it is held THIS frame, written into `out` (no allocation). A Foundry move animation (the
 * turn-start step, a walk) moves token.position every frame while the document keeps its final x/y, and the 3D camera's
 * 2D spot (drawnMap fx/fy) follows that same position. The art geometry (geo) was captured once, at build: the fire rides
 * the DIFFERENCE between this and the foot taken at build, so it moves with the sprite and comes home with it.
 * False when the token has no position (a bare stub): the fire then stays where it was built.
 */
function liveFoot(token, out) {
  const m = mapOf(token);
  if (m && Number.isFinite(m.fx) && Number.isFinite(m.fy)) { out.x = m.fx; out.y = m.fy; return true; }
  const p = token?.position;
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  out.x = p.x + (token.w ?? 0) / 2; out.y = p.y + (token.h ?? 0);
  return true;
}

/* ── Depth (the pixel-entrance rule: at the token's own depth, never above every token) ── */

function copyDepth(c, mesh) {
  c.elevation = mesh.elevation; c.sortLayer = mesh.sortLayer; c.sort = mesh.sort; c.zIndex = mesh.zIndex;
}
function sameDepth(c, mesh) {
  return c.elevation === mesh.elevation && c.sortLayer === mesh.sortLayer && c.sort === mesh.sort && c.zIndex === mesh.zIndex;
}
/** Put `c` directly before (where = 0) or after (1) the mesh, sharing its sort keys. */
function placeBy(c, mesh, where) {
  const prim = canvas.primary;
  if (!prim || !mesh || mesh.destroyed) return;
  const i = prim.children.indexOf(mesh), j = prim.children.indexOf(c);
  const want = where ? i + 1 : i;
  if (!sameDepth(c, mesh)) { copyDepth(c, mesh); prim.sortDirty = true; }
  if (i < 0) { if (j < 0) prim.addChild(c); return; }
  if (where ? j === i + 1 : j === i - 1) return;
  // a foreign unkeyed layer between the fire and its mesh (a move's back layer) is fine: re-adding here dirties the
  // primary sort every frame and the two fight (requiem-flicker-diag.md). A token mesh or another fire between still re-places.
  if (j >= 0 && (where ? j > i : j < i)) {
    const lo = Math.min(i, j) + 1, hi = Math.max(i, j);
    let clean = true;
    for (let n = lo; n < hi; n++) { const nm = prim.children[n]?.name; if (typeof nm === "string" && (nm.startsWith("Token.") || nm.startsWith("fud-soul-fire:"))) { clean = false; break; } }
    if (clean) return;
  }
  if (j >= 0) prim.removeChild(c);
  const k = prim.children.indexOf(mesh);
  prim.addChildAt(c, where ? k + 1 : k);
}
const depthKey = (m) => [m.elevation ?? 0, m.sortLayer ?? 0, m.sort ?? 0, m.zIndex ?? 0];
const depthCmp = (a, b) => { const A = depthKey(a), B = depthKey(b); for (let i = 0; i < 4; i++) if (A[i] !== B[i]) return A[i] - B[i]; return 0; };

/* ── Textures from pixelfx frames ────────────────────────────────────────── */

function bufTexture(buf, w, h) {
  return PIXI.Texture.fromBuffer(new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4), w, h, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
}
function upload(sprite) { try { sprite.texture.baseTexture.resource.update(); } catch { /* gone */ } }
/** A frame shown as two sprites (colour, then additive light) in `parent`. */
function frameSprites(parent, frame) {
  const color = new PIXI.Sprite(bufTexture(frame.color, frame.w, frame.h));
  const light = new PIXI.Sprite(bufTexture(frame.light, frame.w, frame.h));
  light.blendMode = PIXI.BLEND_MODES.ADD;
  parent.addChild(color, light);
  return { color, light };
}
/** The idle fire's two layers (soul-flame-upload): textures that take premultiplied dirty-box replays (soul-fx-upload.js). */
function fireSprites(parent, frame) {
  const color = new PIXI.Sprite(flameTexture(frame.color, frame.w, frame.h));
  const light = new PIXI.Sprite(flameTexture(frame.light, frame.w, frame.h));
  light.blendMode = PIXI.BLEND_MODES.ADD;
  parent.addChild(color, light);
  return { color, light };
}
function destroySprites(s) {
  for (const sp of [s?.color, s?.light]) { if (!sp) continue; try { sp.parent?.removeChild(sp); sp.destroy({ texture: true, baseTexture: true }); } catch { /* gone */ } }
}

/** A tight, growing, moving frame for one effect layer. */
class DynLayer {
  constructor(parent) { this.parent = parent; this.frame = null; this.sp = null; this.cap = [0, 0]; }
  hide() { if (this.sp) { this.sp.color.visible = false; this.sp.light.visible = false; } }
  draw(b, fn) {
    if (!b) { this.hide(); return; }
    const x0 = Math.floor(b.x0) - 1, y0 = Math.floor(b.y0) - 1;
    const w = Math.ceil(b.x1) - x0 + 2, h = Math.ceil(b.y1) - y0 + 2;
    if (!(w > 0 && h > 0 && w < 4096 && h < 4096)) { this.hide(); return; }
    if (!this.frame || !this.sp || w > this.cap[0] || h > this.cap[1]) {
      const W = Math.ceil(Math.max(w, this.cap[0]) / 32) * 32, H = Math.ceil(Math.max(h, this.cap[1]) / 32) * 32;
      destroySprites(this.sp);
      this.frame = createFrame(W, H);
      this.sp = frameSprites(this.parent, this.frame);
      this.cap = [W, H];
    }
    const f = this.frame;
    f.ox = x0; f.oy = y0;
    clearFrame(f);
    fn(painterFor(f));
    for (const s of [this.sp.color, this.sp.light]) { s.position.set(x0, y0); s.visible = true; upload(s); }
  }
  destroy() { destroySprites(this.sp); this.sp = null; this.frame = null; this.cap = [0, 0]; }
}

/* ── Glow sprites (the idle fire's big soft lights, on the GPU) ─────────── */

let _glowTex = null, _poolTex = null;
function radialTexture() {
  const N = 128, cv = document.createElement("canvas");
  cv.width = N; cv.height = N;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5 - N / 2) / (N / 2), dy = (y + 0.5 - N / 2) / (N / 2), d = dx * dx + dy * dy;
    const f = d >= 1 ? 0 : (1 - Math.sqrt(d)) ** 2, v = Math.round(f * 255), i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = v;
  }
  ctx.putImageData(img, 0, 0);
  return PIXI.Texture.from(cv);
}
function glowTexture() { return (_glowTex ??= radialTexture()); }
function poolTexture() { return (_poolTex ??= radialTexture()); }
/** (servant-look) The fire's placement helpers + the shared glow texture, for fires drawn outside this runtime (sealing-crystal/servant-look.js). */
export const soulFireGeometry = Object.freeze({ meshGeometry, drawn, floatDy, placeBy, glowTexture });
// The lingering look's tether: a 2 px soul-green line (a cooler row under it) with one bead every TETHER_W px,
// tiled along its length and scrolled toward the anchor (one quad, NEAREST: one texel = one effect px).
const TETHER_W = 32;
let _tetherTex = null;
/**
 * Compile PIXI's TilingSprite shader once per canvas, off screen: its first use is compiled on the frame that draws it, and
 * the linger tether is the first TilingSprite most boards draw, so that frame (the Wailing Inhale hand-back) cost one
 * dropped vsync, 33 ms (recorder real-time pass, look gate 2026-12-06; CPU profile: TilingSpriteRenderer generateProgram).
 */
let _warmedRenderer = null;
function warmTilingShader() {
  try {
    const R = canvas?.app?.renderer, TS = PIXI.TilingSprite, RT = PIXI.RenderTexture;
    if (!R || R === _warmedRenderer || !TS || !RT?.create || typeof R.render !== "function") return;
    _warmedRenderer = R;
    const rt = RT.create({ width: 4, height: 4 }), ts = new TS(tetherTexture(), 4, 2);
    R.render(ts, { renderTexture: rt, clear: true });
    ts.destroy(); rt.destroy(true);
  } catch (e) { warn("soul-fx: tiling shader warm-up failed", e); }
}
function tetherTexture() {
  if (_tetherTex) return _tetherTex;
  const buf = new Uint8Array(TETHER_W * 2 * 4), put = (x, y, c, a) => { const o = (y * TETHER_W + x) * 4; buf[o] = c & 255; buf[o + 1] = (c >>> 8) & 255; buf[o + 2] = (c >>> 16) & 255; buf[o + 3] = Math.round(a * 255); };
  const LINE = hexRgb("#3cd66c"), LOW = hexRgb("#178066"), BEAD = hexRgb("#dcffd2"), rgb = (c) => c[0] | (c[1] << 8) | (c[2] << 16);
  for (let x = 0; x < TETHER_W; x++) {
    const bead = x >= TETHER_W - 3;
    put(x, 0, rgb(bead ? BEAD : LINE), bead ? 1 : 0.8);
    put(x, 1, rgb(LOW), bead ? 0.6 : 0.4);
  }
  _tetherTex = PIXI.Texture.fromBuffer(buf, TETHER_W, 2, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  try { _tetherTex.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT; } catch { /* older core */ }
  return _tetherTex;
}
function glowSprite(parent) {
  const s = new PIXI.Sprite(glowTexture());
  s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.visible = false;
  parent.addChild(s);
  return s;
}
function setGlow(s, g) {
  if (!g || g.k <= 0.004) { s.visible = false; return; }
  s.texture = g.kind === "pool" ? poolTexture() : glowTexture();
  s.position.set(g.x, g.y);
  s.width = g.r * 2; s.height = (g.ry ?? g.r) * 2;
  s.tint = ((g.c & 255) << 16) | (((g.c >>> 8) & 255) << 8) | ((g.c >>> 16) & 255);
  s.alpha = clamp(g.k, 0, 1);
  s.visible = true;
}

// The intake loop's handles on the runtime (soul-fx-intake.js stays free of canvas imports).
const INTAKE_ENV = Object.freeze({ placeBy, glowTexture });
/**
 * What the intake holder is placed right after: the target's mesh, or a fragment fire drawn later than it. Fragments spawn
 * round the dragon's head (soul-tithe ANCHORS), and the slot-2 one stands right in front of his mouth: placed after his mesh
 * alone, the mouth glow and swirl went BEHIND that fragment (look gate 2026-12-06). Additive glow on top reads as the intake.
 */
function intakeAnchor(mesh) {
  const prim = canvas.primary;
  if (!prim || !mesh || mesh.destroyed) return mesh;
  let best = mesh, bi = prim.children.indexOf(mesh);
  if (bi < 0) return mesh;
  for (const f of _fires.values()) {
    const c = f.front;
    if (!c || c.destroyed || c.parent !== prim) continue;
    const i = prim.children.indexOf(c);
    if (i > bi) { best = c; bi = i; }
  }
  return best;
}

/* ── Baked loop frames: run-length packed (zeros / literals) ─────────────── */

function rlePack(src) {
  const n = src.length, out = new Uint32Array(n + 2 * Math.ceil(n / 2) + 2);
  let o = 0, i = 0;
  while (i < n) {
    let z = 0;
    while (i < n && src[i] === 0) { z++; i++; }
    const s = i;
    while (i < n && src[i] !== 0) i++;
    out[o++] = z; out[o++] = i - s;
    out.set(src.subarray(s, i), o); o += i - s;
  }
  return out.slice(0, o);
}
function rleUnpack(rle, dst) {
  dst.fill(0);
  let o = 0, i = 0;
  while (o < rle.length) {
    i += rle[o++];
    const l = rle[o++];
    dst.set(rle.subarray(o, o + l), i);
    i += l; o += l;
  }
}

/* ── Particle flame trial: the idle loop baked off the main thread (P5) ───── */
// Only reached when wantsParticle("fragments", id) is true. The bake module (shared/particle-flame/bake.js) is imported
// on first use and the module Worker made on first bake; the Worker is terminated as soon as no bake is waiting. A Worker
// that cannot start (or crashes) hands the bake to the main thread, a few pieces a display frame under BUDGET_MS.
let _pfLoad = () => import("../../shared/particle-flame/bake.js");
let _pfMakeWorker = () => new Worker(new URL("../../shared/particle-flame/flame-bake-worker.js", import.meta.url), { type: "module" });
let _pfMod = null, _pfModP = null, _pfWorker = null, _pfNextId = 0, _frameStart = 0, _frameAll = false;
const _pfPending = new Map();   // ask id -> cb(err, data, crashed)
function pfModule() { return (_pfModP ??= _pfLoad().then((m) => (_pfMod = m), (e) => { _pfModP = null; throw e; })); }
function pfIdle() {
  if (_pfPending.size || !_pfWorker) return;
  const w = _pfWorker; _pfWorker = null;
  try { w.terminate(); } catch { /* gone */ }
}
function pfCrash(w, e) {
  if (_pfWorker === w) _pfWorker = null;
  try { w.terminate(); } catch { /* gone */ }
  const cbs = [..._pfPending.values()]; _pfPending.clear();
  for (const cb of cbs) cb(e instanceof Error ? e : new Error(String(e?.message ?? e ?? "bake worker failed")), null, true);
}
/** Post one bake to the shared on-demand Worker (made here). Throws when no Worker can start. Returns the ask id. */
function pfAsk(msg, cb) {
  if (!_pfWorker) {
    const w = _pfMakeWorker();
    w.onmessage = (ev) => {
      const d = ev?.data, f = _pfPending.get(d?.id);
      if (!f) return;
      _pfPending.delete(d.id); pfIdle();
      f(d.error ? new Error(String(d.error)) : null, d, false);
    };
    w.onerror = (e) => pfCrash(w, e);
    _pfWorker = w;
  }
  const id = ++_pfNextId;
  _pfPending.set(id, cb);
  try { _pfWorker.postMessage({ ...msg, id }); } catch (e) { _pfPending.delete(id); pfIdle(); throw e; }
  return id;
}
function pfCancelAsk(id) { _pfPending.delete(id); pfIdle(); }   // the last waiting bake gone: the Worker (and its work) with it

/* ── The scheduler: 30 fps ticks, draws spread under a frame budget ─────── */

const _fires = new Map();   // tokenId -> FragmentFire
const _runs = new Set();
const _queue = new Map();   // job key -> job, oldest first: what a frame over budget leaves for the next
let _ticker = null, _tickerOwner = null, _lastFx = -1;

// On the canvas app's own ticker, just before its render (LOW): after Foundry has
// applied this frame's token refreshes, so a hidden mesh cannot flash back for a frame.
function startTicker() {
  if (typeof PIXI === "undefined") return;
  const tk = canvas?.app?.ticker ?? PIXI.Ticker.shared;
  if (_ticker && _tickerOwner === tk) return;
  if (_ticker) { try { _tickerOwner.remove(_ticker); } catch { /* gone */ } }
  _ticker = () => { try { frame(); } catch (e) { warn("soul-fx: frame threw", e); } };
  _tickerOwner = tk;
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 1);
}
// The show's clock. A rig may replace it to step a show frame by frame (setClock).
const REAL_CLOCK = () => performance.now();
let _clock = REAL_CLOCK;
function frame(all = false) {
  if (!canvas?.ready) return;
  const tStart = performance.now();
  _frameStart = tStart; _frameAll = all;
  const now = _clock(), fxTick = Math.floor((now / 1000) * FX_HZ), isTick = fxTick !== _lastFx;
  if (isTick) _lastFx = fxTick;
  const jobs = [];
  for (const run of _runs) run.step(now, isTick, jobs);
  for (const f of _fires.values()) f.step(now, isTick, jobs);
  // a main-thread particle bake (the Worker could not start) goes last: it only uses what the frame has left
  for (const f of _fires.values()) if ((f.pfIt || f.pfRing) && !_queue.has(f.pfKey)) jobs.push({ key: f.pfKey, run: () => f.pfPump() });
  // a newer job for the same layer replaces the waiting one, in its place in the line
  for (const j of jobs) { if (_queue.has(j.key)) _dropped++; _queue.set(j.key, j); }
  // the transient layers come first (they are the beat); at least one job a frame
  const t0 = performance.now();
  let n = 0;
  for (const [k, j] of _queue) {
    if (!all && n++ > 0 && performance.now() - t0 > BUDGET_MS) break;
    _queue.delete(k);
    try { j.run(); } catch (e) { warn("soul-fx: draw threw", e); }
    _drawn++;
  }
  if (_queue.size && (_runs.size || _fires.size)) _deferredFrames++;
  // what this cost the frame (status(): the last ~10 s, for rigs and the console)
  if (_runs.size || _fires.size) {
    _cost[_costAt] = performance.now() - tStart; _costAt = (_costAt + 1) % _cost.length;
    if (_costN < _cost.length) _costN++;
  }
}
const _cost = new Float32Array(1200);
let _costAt = 0, _costN = 0;
// jobs drawn / replaced before they were drawn (a layer that skipped an update) / frames that left work for the next
let _drawn = 0, _dropped = 0, _deferredFrames = 0;
function costStats() {
  if (!_costN) return null;
  const a = Array.from(_cost.subarray(0, _costN)).sort((x, y) => x - y), sum = a.reduce((s, v) => s + v, 0);
  return { drawn: _drawn, dropped: _dropped, deferredFrames: _deferredFrames, frames: _costN, avg: +(sum / _costN).toFixed(2), p95: +a[Math.floor(_costN * 0.95)].toFixed(2), max: +a[_costN - 1].toFixed(2) };
}

/* ── A fragment's own fire, look and hold ───────────────────────────────── */

class FragmentFire {
  constructor(token) {
    this.id = token.id; this.token = token;
    this.built = false; this.failed = 0;
    this.override = null;          // { k, flare, bright, hideMesh } from a running show
    this.released = false;         // its arrival has shown it on this client
    this.slot = -1; this.dirty = true; this.baked = new Array(BAKE_SLOTS).fill(null); this.nBaked = 0;
    this.filter = null;
    this.lz = [false, false];       // [back, front] LIGHT buffer is known all-zero with its sprite hidden (replay skips it)
    // the lingering look an AE asks for (soul-fx-linger.js): re-read when a hook marks it stale, never on a timer
    this.linger = null; this.lingerDirty = true; this.fresh = true;   // fresh: a look found on the first read shows at once (an F5)
    this.lT0 = null; this.lAmt = 0; this.lWind = 0; this.lSign = 0; this.lTarget = null; this.lBox = null;
    this.bakedL = null; this.tether = null;
    this.lBoxKey = [NaN, NaN, NaN, NaN, NaN, NaN]; this.lEnd = { x: 0, y: 0, ok: false, face: 1, kM: INTAKE_K.kmDefault };
    // the intake loop (soul-fx-intake.js), its slow paleness breathing, the lift matrices made for this fire
    this.intake = null; this.lPulse = 0; this._mats = null;
    // the particle flame trial (pfSync): off = none of this is ever touched
    this.pfWant = false; this.pfState = "none"; this.pfVia = null; this.pfGen = 0; this.pfAsk = 0; this.pfIt = null; this.pfArgs = null; this.pfRing = null;
    this.pfEmpty = null; this.pfStats = null; this.pfKey = `pfbake:${token.id}`;
  }
  /** Read the trial switch (mode and per-token override) and follow a change: a change drops the loop and re-bakes it, or returns to the current flame. */
  pfSync() {
    const want = wantsParticle("fragments", this.id);
    if (want === this.pfWant) return;
    this.pfWant = want;
    this.pfCancel();
    this.baked = new Array(BAKE_SLOTS).fill(null); this.nBaked = 0; this.dirty = true;   // until the bake arrives the current flame draws (and bakes) live
    if (want) this.pfStart();
  }
  pfStart() {
    const gen = ++this.pfGen;
    this.pfState = "loading";
    pfModule().then((mod) => { if (gen === this.pfGen) this.pfBegin(mod, gen); }, (e) => { if (gen === this.pfGen) this.pfFail("module", e); });
  }
  pfBegin(mod, gen) {
    const S = this.sil;
    if (!this.built || !S?.mask) { this.pfFail("silhouette", new Error("no silhouette")); return; }
    const sil = { x: S.x, y: S.y, w: S.w, h: S.h, mask: S.mask };
    const opts = { seed: mod.seedFromId(this.id), hz: BAKE_HZ, loop: FLAME_LOOP, pack: true };
    this.pfArgs = { sil, opts };
    try {
      this.pfState = "baking-worker";
      this.pfAsk = pfAsk({ sil: { ...sil, mask: S.mask.slice() }, opts }, (err, d, crashed) => {
        if (gen !== this.pfGen) return;
        this.pfAsk = 0;
        if (err) { if (crashed) this.pfMain(mod); else this.pfFail("bake", err); return; }
        this.pfInstall(d, "worker");
      });
    } catch { this.pfAsk = 0; this.pfMain(mod); }   // no Worker here: the budgeted main-thread bake
  }
  pfMain(mod) {
    try { this.pfIt = mod.bakeFragmentSteps(this.pfArgs.sil, this.pfArgs.opts); this.pfState = "baking-main"; }
    catch (e) { this.pfFail("bake", e); }
  }
  /** One main-thread job: pieces of the bake until this frame's budget is spent (at least one). */
  pfPump() {
    if (this.pfRing) { this.pfRingPump(); return; }
    const it = this.pfIt;
    if (!it) return;
    try {
      // a piece is 1-2 ms (p95 ~3): stop when the NEXT one (as long as the longest seen this call) would pass the budget
      let last = 0;
      for (;;) {
        const a = performance.now(), r = it.next(), b = performance.now();
        if (r.done) { this.pfIt = null; this.pfInstall(r.value, "main"); return; }
        if (b - a > last) last = b - a;
        if (!_frameAll && b - _frameStart + last > BUDGET_MS) return;
      }
    } catch (e) { this.pfFail("bake", e); }
  }
  /**
   * The bake arrived. Before it replaces the loop, the current flame's own FRONT shell (the thin burning outline that
   * rings the lower body and the feet, which the particle source leaves unburnt) is drawn once per slot by the
   * current flame's own front draw and merged into the slot's front layer (pfRingPump, a few slots a frame).
   */
  pfInstall(d, via) {
    const f = this.frames?.back, fr = d?.frame;
    if (!this.built || !f || !fr || d.slots?.length !== BAKE_SLOTS || fr.w !== f.w || fr.h !== f.h || fr.ox !== f.ox || fr.oy !== f.oy) { this.pfFail("geometry", new Error("bake frame does not match the fire's frame")); return; }
    this.pfRing = { d, via, i: 0, scratch: createFrame(f.w, f.h, f.ox, f.oy), tmp: new Uint32Array(f.w * f.h), n: 0 };
    this.pfState = "ringing"; this.pfStats = d.stats ?? null; this.pfArgs = null;
  }
  /** Foot ring of slot R.i, then the next while the frame budget lasts (at least one a frame). */
  pfRingPump() {
    const R = this.pfRing;
    if (!R) return;
    try {
      const f = this.frames.back, zero = () => 0;
      while (R.i < BAKE_SLOTS) {
        const a = performance.now(), sl = R.d.slots[R.i];
        clearFrame(R.scratch);
        this.flame.draw(painterFor(R.scratch), R.i / BAKE_HZ, zero, 1, 0, 1);
        if (sl.fcolor) rleUnpack(sl.fcolor, R.tmp); else R.tmp.fill(0);
        R.n += _pfMod.ringIntoFront(this.sil, f, R.scratch.color, R.tmp);
        sl.fcolor = rlePack(R.tmp);
        R.i++;
        if (!_frameAll && performance.now() - _frameStart + (performance.now() - a) > BUDGET_MS) break;
      }
      if (R.i >= BAKE_SLOTS) this.pfRingDone();
    } catch (e) { this.pfFail("ring", e); }
  }
  pfRingDone() {
    const { d, via, n } = this.pfRing, f = this.frames.back;
    this.pfRing = null;
    const empty = (this.pfEmpty ??= rlePack(new Uint32Array(f.w * f.h)));
    this.baked = d.slots.map((s) => [s.color, s.light, s.fcolor ?? empty, s.flight ?? empty]);
    this.nBaked = BAKE_SLOTS; this.dirty = true;
    this.pfState = "ready"; this.pfVia = via; this.pfRingPx = n;
    log(`soul-fx: ${this.token?.name} particle idle fire baked (${via}, ${this.bakedBytes()} bytes, ${Math.round(d.stats?.ms ?? 0)} ms)`);
  }
  pfFail(what, e) {
    this.pfCancel(); this.pfState = "failed";   // the current flame stays; a flip of the switch tries again
    warn(`soul-fx: particle flame ${what} failed for ${this.token?.name}`, e);
  }
  /** Stop any bake in flight and forget it (no Worker work, no iterator, no queued job). */
  pfCancel() {
    this.pfGen++;
    if (this.pfAsk) { pfCancelAsk(this.pfAsk); this.pfAsk = 0; }
    if (this.pfIt) { try { this.pfIt.return?.(); } catch { /* gone */ } this.pfIt = null; }
    this.pfRing = null;
    _queue.delete(this.pfKey);
    this.pfState = "none"; this.pfVia = null; this.pfArgs = null;
  }
  /** The window's rate changed (setRate): the loop was dropped; a wanted bake starts over at the new rate. */
  pfRestart() { this.pfCancel(); if (this.pfWant && this.built) this.pfStart(); }
  held() {
    if (this.released) return false;
    const until = Number(this.token?.document?.flags?.[MODULE_ID]?.[HOLD_FLAG]);
    return Number.isFinite(until) && serverNow() < until;
  }
  build() {
    const token = this.token;
    if (!tokenReady(token)) return false;
    const D = densityFor(canvas.scene);
    const a = captureArt(token, D, true);
    if (!a) return false;
    return this.assemble(a, D);
  }
  /** Build from a captured art (`a.sil`, `a.w`, `a.h`, `a.geo`): the flame, its frames and sprites. */
  assemble(a, D) {
    this.D = D; this.art = a;
    // the token's 2D foot at the moment the art's geometry was taken: step() moves the fire by how far the foot has gone since
    this.foot0 = liveFoot(this.token, { x: 0, y: 0 }) ? { x: 0, y: 0 } : null;
    if (this.foot0) liveFoot(this.token, this.foot0);
    this.footNow = { x: 0, y: 0 };
    // local frame: effect px, the feet at (0, 0)
    const S = placeSil(a.sil, -Math.round(a.w / 2), -a.h);
    this.sil = S;
    this.flame = makeSoulFlame(S, { gpuGlow: true });
    const e = this.flame.extent, w = e.x1 - e.x0, h = e.y1 - e.y0, ox = S.x + e.x0, oy = S.y + e.y0;
    this.frames = { back: createFrame(w, h, ox, oy), front: createFrame(w, h, ox, oy) };
    this.lz = [false, false];
    this.back = new PIXI.Container(); this.front = new PIXI.Container();
    for (const c of [this.back, this.front]) { c.eventMode = "none"; c.name = `fud-soul-fire:${this.id}`; }
    this.spBack = fireSprites(this.back, this.frames.back);
    this.backGlow = glowSprite(this.back);
    this.spFront = fireSprites(this.front, this.frames.front);
    for (const s of [this.spBack.color, this.spBack.light, this.spFront.color, this.spFront.light]) s.position.set(ox, oy);
    this.glows = Array.from({ length: 5 }, () => glowSprite(this.front));
    this.built = true;
    this.pfSync();   // the trial switch, read here and again every step
    return true;
  }
  destroy() {
    // a bake in flight is cancelled (its Worker ends with the last waiting bake); a particle loop is dropped with the frames it was sized to
    const hadLoop = this.pfState === "ready";
    this.pfCancel(); this.pfWant = false;
    if (hadLoop) { this.baked = new Array(BAKE_SLOTS).fill(null); this.nBaked = 0; this.dirty = true; }
    // The frame sprites first, with their own textures: they are children of back/front, and once the container
    // destroy has run they have no texture left to free (a second destroy throws inside the try), so their
    // 4 buffer textures leaked until texture GC (found 2026-11-12). The containers keep texture:false because the
    // glow sprites share the singleton glow textures.
    if (this.intake) { this.intake.destroy(); this.intake = null; }   // its holder sits in canvas.primary, not in back/front
    this.lPulse = 0;
    destroySprites(this.spBack); destroySprites(this.spFront);
    for (const c of [this.back, this.front]) { try { c?.parent?.removeChild(c); c?.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ } }
    try { dropFilter(this.token?.mesh, this.filter); } catch { /* gone */ }
    this.tether = null;   // a child of `back`: destroyed with it (its texture is the shared one)
    this.linger = null; this.lTarget = null; this.bakedL = null; this.lingerDirty = true;
    this.built = false;
  }
  /** Re-read the AE's look (a hook marked it stale). Starting: a fade in on a live fire, at once on a fresh one. */
  refreshLinger(now) {
    this.lingerDirty = false;
    const next = readLingerLook(this.token?.actor);   // the LIVE actor: an unlinked token's actor is rebuilt on updates
    const fresh = this.fresh;
    this.fresh = false;
    if (!next) { this.stopLinger(); return; }
    const was = this.linger;
    if (!was) this.lT0 = fresh ? null : now;
    if (!was || next.toward !== was.toward || !this.lTarget || this.lTarget.destroyed) {
      this.lTarget = resolveToward(next.toward, canvas?.tokens?.placeables, this.token);
      this.lBox = null; this.lEnd.ok = false;
    }
    if (!sameLook(was, next)) { this.bakedL = null; this.lSign = 0; this.lBox = null; this.lEnd.ok = false; }
    this.linger = next; this.dirty = true;
    // the intake extras move sprites only: new numbers go to the live loop (never a re-bake); a look without them lets it go
    if (this.intake && !this.intake.released) { if (!next.intake) this.intake.release(now); else if (!sameIntake(this.intake.params, next.intake)) this.intake.setParams(next.intake); }
  }
  /** Back to the plain fire, at once: no wind, no tether, no paleness, its own baked loop. The intake extras fade out (fadeOutS). */
  stopLinger() {
    if (this.intake) this.intake.release();   // intakeFrame destroys the loop once it has faded
    this.lPulse = 0;
    if (!this.linger && !this.tether && !this.lWind) return;
    this.linger = null; this.lTarget = null; this.lBox = null; this.lEnd.ok = false;
    this.bakedL = null; this.lSign = 0; this.lAmt = 0; this.lT0 = null;
    if (this.lWind) { this.flame?.setWind(0); this.lWind = 0; }
    if (this.tether) { try { this.tether.parent?.removeChild(this.tether); this.tether.destroy({ texture: false, baseTexture: false }); } catch { /* gone */ } this.tether = null; }
    this.dirty = true;
  }
  /**
   * The look this frame: where its target's anchor is drawn (local effect px of the fire's containers), the
   * tether to it, and the wind toward it (returned). No allocation: the anchor box is captured once per target
   * place / size, the rest is arithmetic on fields.
   */
  lingerFrame(now, d, dy, k, amt) {
    const L = this.linger, T = this.lTarget, E = this.lEnd;
    if (!T || T.destroyed || !T.mesh) { E.ok = false; if (this.tether) this.tether.visible = false; if (T?.destroyed) this.lingerDirty = true; return 0; }
    const doc = T.document ?? {}, key = this.lBoxKey, sx = Number(doc.texture?.scaleX) || 1;
    if (!this.lBox || key[0] !== doc.x || key[1] !== doc.y || key[2] !== doc.width || key[3] !== doc.height || key[4] !== sx || key[5] !== (Number(doc.texture?.scaleY) || 1)) {
      this.lBox = meshGeometry(T);
      key[0] = doc.x; key[1] = doc.y; key[2] = doc.width; key[3] = doc.height; key[4] = sx; key[5] = Number(doc.texture?.scaleY) || 1;
    }
    const B = this.lBox, fx = sx < 0 ? 1 - L.at[0] : L.at[0];
    const px = B.x0 + fx * B.w, py = B.y0 + L.at[1] * B.h, m = mapOf(T);
    const ax = m ? m.bx + (px - m.fx) * m.m : px, ay = (m ? m.by + (py - m.fy) * m.m : py) + floatDy(T);
    const s = d.m / this.D, ox = d.x, oy = d.y + dy;
    E.x = (ax - ox) / s; E.y = (ay - oy) / s; E.ok = true; E.face = fx >= 0.5 ? 1 : -1;   // the anchor on the box's right half = facing right
    E.kM = clamp((B.w * (m ? m.m : 1) * this.D) / INTAKE_K.kmDiv, 0.3, 3);              // the target's drawn scale in E px (the intake loop's kM, the show's KM0)
    const dx = ax - ox;
    if (Math.abs(dx) > 2 && Math.sign(dx) !== this.lSign) { this.lSign = Math.sign(dx); this.bakedL = null; }
    if (L.tether > 0) {
      let a = L.tether * amt * k;
      // the intake loop's bead stream takes over: the straight line settles to a faint core as the loop comes in
      if (this.intake && !this.intake.released) a += (Math.min(a, INTAKE_K.tetherCore * amt * k) - a) * this.intake.amount(now);
      if (a > 0.01) {
        if (!this.tether) {
          const TS = PIXI.TilingSprite;
          if (TS) { this.tether = new TS(tetherTexture(), TETHER_W, 2); this.tether.eventMode = "none"; this.tether.name = "fud-soul-tether"; this.tether.anchor?.set?.(0, 0.5); this.back.addChild(this.tether); }
        }
        const tt = this.tether;
        if (tt) {
          const c0x = this.sil.soul[0], c0y = this.sil.soul[1], vx = E.x - c0x, vy = E.y - c0y;
          tt.position.set(c0x, c0y); tt.rotation = Math.atan2(vy, vx); tt.width = Math.max(1, Math.hypot(vx, vy)); tt.height = 2;
          tt.alpha = a; tt.visible = true;
          if (tt.tilePosition) tt.tilePosition.x = ((now / 1000) * L.flow) % TETHER_W;
        }
      } else if (this.tether) this.tether.visible = false;
    }
    return this.lSign * L.lean * amt;
  }
  /** This look's own baked loop (lazily: a look that never goes steady never allocates one). */
  bakedLinger() { return (this.bakedL ??= new Array(BAKE_SLOTS).fill(null)); }
  /** The lift matrix for a paleness. Values on the 0.01 grid (the look's, its breathing included) are made once per fire. */
  liftFor(b) {
    const q = Math.round(b * 100);
    if (Math.abs(q - b * 100) > 1e-6) return liftMatrix(b);
    const M = (this._mats ??= new Map());
    let m = M.get(q);
    if (!m) { if (M.size > 128) M.clear(); m = liftMatrix(b); M.set(q, m); }
    return m;
  }
  /**
   * The intake loop (soul-fx-intake.js): built once the look's target and mouth anchor are known (at most MAX_LOOPS at
   * once; another fragment keeps the plain look until one ends), released with the AE (stopLinger), destroyed once it has
   * faded, or at once when the look's target changed or went.
   */
  intakeFrame(now, k, amt) {
    const L = this.linger, T = this.lTarget, E = this.lEnd;
    let loop = this.intake;
    if (loop && (loop.target?.destroyed || (L && (loop.released || loop.target !== T || !L.intake)))) { loop.destroy(); loop = this.intake = null; }
    const ok = !!(L?.intake && T && !T.destroyed && T.mesh && E.ok);
    if (!loop && ok && IntakeLoop.canStart()) {
      loop = this.intake = new IntakeLoop({ parent: this.front, back: this.back, sil: this.sil, target: T, params: L.intake, now, fresh: this.lT0 == null, seed: this.id, D: this.D, env: INTAKE_ENV });
    }
    if (!loop) return;
    if (loop.frame(now, ok, this.sil.soul[0], this.sil.soul[1], E.x, E.y, k * amt, this.front, intakeAnchor((T ?? loop.target)?.mesh ?? null), E.face, E.kM)) { loop.destroy(); this.intake = null; }
  }
  /** Off screen: the loop hides (its holder is not inside the fire's containers) and still ends when it would have. */
  intakeHidden(now) {
    const loop = this.intake;
    loop.hide();
    if (loop.target?.destroyed || (this.linger && loop.target !== this.lTarget) || (loop.released && loop.amount(now) <= 0)) { loop.destroy(); this.intake = null; }
  }
  /** The look, the hold and the position every display frame; the fire on 30 fps ticks. */
  step(now, isTick, jobs) {
    const token = this.token;
    if (!token || token.destroyed || !token.mesh) return;
    if (!this.built) {
      if (!isTick || this.failed > 90) return;
      if (!this.build()) { this.failed++; this.applyMesh(true); return; }
    }
    this.pfSync();
    if (this.lingerDirty) this.refreshLinger(now);
    // the fade in, in 16 steps: the wind (and so the drawn frame) changes at most 16 times, never per display frame
    const L = this.linger, amt = (this.lAmt = L ? Math.floor(lingerAmount(this.lT0, now, L.rampS) * 16) / 16 : 0);
    this.lPulse = L && this.intake && this.intake.target === this.lTarget ? this.intake.brightPulse(now, amt) : 0;   // the intake's slow paleness breathing (applyMesh)
    const ov = this.override;
    // a show hid this fragment and its destruction is already recorded: it stays hidden until its token goes (bounded)
    if (!this.doomAt && ov?.hideMesh && isDoomed(token)) this.doomAt = now;
    const doomed = !!this.doomAt && now - this.doomAt < DOOM_HIDE_MS;
    const hide = this.held() || !!ov?.hideMesh || doomed;
    this.doomedNow = doomed;
    this.applyMesh(hide);
    // ride the token: where the camera draws its feet, plus its float
    const mesh = token.mesh, fn = this.footNow, f0 = this.foot0, moved = !!f0 && liveFoot(token, fn);
    const f2 = moved ? feet2d(this.art, this.D, fn.x - f0.x, fn.y - f0.y) : feet2d(this.art, this.D), d = drawn(token, f2), dy = floatDy(token);
    for (const c of [this.back, this.front]) { c.position.set(d.x, d.y + dy); c.scale.set(d.m / this.D); }
    placeBy(this.back, mesh, 0); placeBy(this.front, mesh, 1);
    const vis = mesh.visible !== false && token.visible !== false && shouldRender();
    this.back.visible = this.front.visible = vis;
    if (!vis) { if (this.intake) this.intakeHidden(now); return; }
    const mute = doomed && !!ov?.suppressed;   // a show's hold must not draw a reform flame on a doomed token; a destroy show's own override is untouched
    const k = (hide && !ov) || mute ? 0 : clamp(ov?.k ?? 1, 0, 1), flare = mute ? 0 : clamp(ov?.flare ?? 0, 0, 2);
    // the lingering look: the same fire leaning toward whoever draws on it (its wind), and the tether
    const wind = L ? this.lingerFrame(now, d, dy, k, amt) : 0;
    if (wind !== this.lWind) { this.flame.setWind(wind); this.lWind = wind; }
    if (this.intake || L?.intake) this.intakeFrame(now, k, amt);
    // the soft lights follow the breath every frame (cheap)
    const t = ((now / 1000) % FLAME_LOOP + FLAME_LOOP) % FLAME_LOOP;
    // (oath-v5-fix) a show's override may keep the soft lights apart from the fire (glow: their k; the fire itself off)
    const gk = ov && ov.glow != null ? clamp(ov.glow, 0, 1) : k;
    const gl = this.flame.glows(t, gk, flare, L ? 1 - L.glowDim * amt : 1).map((g) => ({ ...g, x: g.x, y: g.y }));
    setGlow(this.backGlow, gl.find((g) => g.back));
    const fg = gl.filter((g) => !g.back);
    this.glows.forEach((s, i) => setGlow(s, fg[i]));
    // steady = the baked loop at BAKE_HZ; igniting / flaring = live at the shows' FX_HZ
    // (a lingering look is steady once faded in: its own baked loop, kept apart from the plain one)
    const steady = k >= 0.999 && flare <= 0.001 && (!L || amt >= 1), hz = steady ? BAKE_HZ : FX_HZ;
    const slot = Math.floor(t * hz) % Math.round(FLAME_LOOP * hz);
    // a show taking over (or letting go) changes what this slot must show, even mid-slot
    const look = L ? `${steady ? "b" : "l"}${slot}|${k.toFixed(3)}|${flare.toFixed(3)}|w${wind.toFixed(3)}` : `${steady ? "b" : "l"}${slot}|${k.toFixed(3)}|${flare.toFixed(3)}`;
    if (look === this.look && !this.dirty) return;
    this.slot = slot; this.look = look; this.dirty = false;
    const tt = slot / hz, key = `fire:${this.id}`;
    if (k <= 0.02) { _queue.delete(key); this.clearFire(); return; }
    const bake = L ? this.bakedLinger() : this.baked;
    if (steady && bake[slot]) { const b = bake[slot]; jobs.push({ key, run: () => this.replay(b) }); return; }
    jobs.push({ key, run: () => this.live(tt, k, flare, steady ? slot : -1, bake) });
  }
  applyMesh(hide) {
    const token = this.token, mesh = token?.mesh;
    if (!mesh || mesh.destroyed) return;
    if (hide) {
      this.hiding = true;
      try { mesh.alpha = 0; } catch { /* gone */ }
      holdShadow(token, 0);
    } else if (this.hiding) {
      this.hiding = false;
      showMesh(token);
    }
    const F = CMF();
    if (!F) return;
    if (!this.filter) { this.filter = new F(); this.filter.resolution = canvas.app?.renderer?.resolution ?? 1; }
    // a lingering look's paleness is a floor under a show's own bright (so a show handing back cannot dip it)
    const ob = this.override?.bright ?? 0, b = this.linger ? Math.max(ob, Math.round((this.linger.bright * this.lAmt + this.lPulse) * 100) / 100) : ob;
    if (this._bright !== b) { this.filter.matrix = this.liftFor(b); this._bright = b; }
    ensureFilter(mesh, this.filter);
  }
  clearFire() {
    for (const s of [this.spBack, this.spFront]) { s.color.visible = false; s.light.visible = false; }
  }
  live(tt, k, flare, keepSlot, bake = this.baked) {
    const { back, front } = this.frames, zero = () => 0;
    clearFrame(back); clearFrame(front);
    this.flame.drawBack(painterFor(back), tt, zero, k, flare);
    this.flame.draw(painterFor(front), tt, zero, k, flare, 1);
    if (keepSlot >= 0 && !bake[keepSlot]) {
      bake[keepSlot] = [rlePack(back.color), rlePack(back.light), rlePack(front.color), rlePack(front.light)];
      if (bake === this.baked && ++this.nBaked === BAKE_SLOTS) log(`soul-fx: ${this.token?.name} idle fire baked (${this.bakedBytes()} bytes)`);
    }
    this.lz[0] = this.lz[1] = false;   // live() draws real light; show() uploads all four
    this.show();
  }
  replay(entry) {
    // (soul-flame-upload) each slot premultiplied once, and only its dirty box written and uploaded (soul-fx-upload.js
    // flameReplay). globalThis.__ONI_FLAME_UPLOAD = "legacy" (or an old texture) = the whole buffer unpacked straight and
    // uploaded with the browser's premultiply, as before.
    const [bc, bl, fc, fl] = entry, { back, front } = this.frames, W = back.w;
    flameReplay(this.spBack.color, back.color, bc, W); flameReplay(this.spFront.color, front.color, fc, W);
    this.spBack.color.visible = this.spFront.color.visible = true;
    // the light layers are EMPTY with the particle loop (an all-zero pack is [n, 0]): no unpack, no upload, sprite hidden.
    // Bit-identical: an empty ADD layer draws nothing. A layer with light (the old flame) goes through as before.
    for (let i = 0; i < 2; i++) {
      const rle = i ? fl : bl, layer = i ? front.light : back.light, sp = i ? this.spFront.light : this.spBack.light;
      if (rle.length > 2) { flameReplay(sp, layer, rle, W); sp.visible = true; this.lz[i] = false; }
      else if (!this.lz[i]) { layer.fill(0); flameUploadStraight(sp); sp.visible = false; this.lz[i] = true; }
    }
  }
  show() {
    // a live frame is drawn STRAIGHT: the whole buffer, the browser's premultiply (as before)
    for (const s of [this.spBack, this.spFront]) { s.color.visible = true; s.light.visible = true; flameUploadStraight(s.color); flameUploadStraight(s.light); }
  }
  bakedBytes() { return this.baked.reduce((n, b) => n + (b ? b.reduce((m, a) => m + a.byteLength, 0) : 0), 0); }
}

/** Hand the mesh back to Foundry: its own alpha (the document's), its shadow. */
function showMesh(token) {
  if (!token || token.destroyed) return;
  try { if (token.mesh) token.mesh.alpha = token.alpha ?? 1; } catch { /* gone */ }
  holdShadow(token, 1);
  try { token.renderFlags?.set?.({ refreshState: true }); } catch { /* older core */ }
}
function holdShadow(token, k) {
  try {
    const sh = shadowSpriteFor(token.id);
    if (!sh || sh.destroyed) return;
    const a = SHADOW_STYLE.alpha * k;
    if (sh.fudBase) sh.fudBase.alpha = a;
    sh.alpha = a;
  } catch { /* no shadow */ }
}

function syncFires() {
  if (!canvas?.ready) return;
  const seen = new Set();
  for (const t of canvas.tokens?.placeables ?? []) {
    if (!isFragmentDoc(t.document)) continue;
    seen.add(t.id);
    const f = _fires.get(t.id);
    if (f && f.token !== t) { f.destroy(); _fires.delete(t.id); }
    if (!_fires.has(t.id)) _fires.set(t.id, new FragmentFire(t));
  }
  for (const [id, f] of _fires) if (!seen.has(id)) { f.destroy(); _fires.delete(id); }
  if (_fires.size) startTicker();
}
function dropAllFires() { for (const f of _fires.values()) f.destroy(); _fires.clear(); dropAllIntakeLoops(); }
/** An AE / actor hook touched `actor`: the fires of its tokens re-read their lingering look on the next frame. */
function markLinger(actor) {
  if (!actor) return;
  for (const f of _fires.values()) if (actorConcernsToken(actor, f.token)) f.lingerDirty = true;
}

/** Node tests only (soul-fx-linger.test.mjs): the fire class, the live map and one frame. Not an API. */
export const __soulFxTest = Object.freeze({ placeBy, FragmentFire, DynLayer, fires: _fires, frame: (all = true) => frame(all), markLinger,
  // the particle trial (soul-fx-particle.test.mjs): swap the bake loader / Worker maker, and see what is pending
  setParticleLoader: (fn) => { _pfLoad = fn; _pfMod = null; _pfModP = null; },
  setBakeWorkerFactory: (fn) => { _pfMakeWorker = fn; },
  pfInfo: () => ({ modLoaded: !!(_pfMod || _pfModP), worker: !!_pfWorker, pending: _pfPending.size, queued: [..._queue.keys()].filter((k) => String(k).startsWith("pfbake:")).length }), setClock: (fn) => { _clock = typeof fn === "function" ? fn : REAL_CLOCK; _lastFx = -1; } });

/** Longest an animation may hold a fragment's idle fire off; the restore always runs by then. */
export const SUPPRESS_MAX_MS = 8000;

/**
 * Switch one fire off and return a restore function. By default the token stays visible;
 * `hideMesh: true` also hides the token mesh (the per-frame applyMesh does it every frame, so it
 * survives a token refreshState) and makes isHeld(tokenId) true, which hides the HP badge.
 * The returned function also has `.hideMesh(bool)` to change that while held.
 * It also has `.look({ k, flare, bright })` to drive the fire's look while held (each field optional; k is the
 * fire's strength, flare 0..2, bright 0..1). A no-op once restored/timed out, when a foreign override replaced ours, or when a
 * NEWER holder of the same fire is still active (holders share one override; among holders that write through `.look`,
 * the newest live one, by call order, is the only writer. When it restores, the next-newest live holder writes again.
 * Code that mutates `fire.override` directly (e.g. the anim-studio fragment core) is NOT bound by this rule).
 * Overlapping calls on one fire share one override (hidden if any holder asks for it); the fire
 * goes back to the override that was there before the FIRST call once the LAST holder has
 * restored or timed out. A newer show's own override (one that replaced ours) is left alone.
 * Idempotent; a timer restores each call after `maxMs` so it can never stay stuck. Null fire: a no-op.
 */
export function suppressFire(fire, { maxMs = SUPPRESS_MAX_MS, hideMesh = false } = {}) {
  if (!fire) return () => {};
  let s = fire._supp;
  if (!s || fire.override !== s.ov) {
    // first holder, or a foreign show replaced our override: a fresh session over what is there now
    s = fire._supp = { holders: new Set(), prev: fire.override ?? null, ov: { k: 0, flare: 0, bright: 0, hideMesh: false, suppressed: true } };
    fire.override = s.ov;
  }
  const holder = { hide: !!hideMesh, seq: s.seq = (s.seq || 0) + 1 };
  const sync = () => {
    let any = false;
    for (const h of s.holders) any = any || h.hide;
    if (s.ov.hideMesh !== any) { s.ov.hideMesh = any; fire.dirty = true; }
  };
  s.holders.add(holder);
  sync();
  fire.dirty = true;
  let done = false, timer = null;
  const restore = () => {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    s.holders.delete(holder);
    if (fire.override !== s.ov) return;       // a newer show owns it now
    sync();
    if (!s.holders.size) {
      fire.override = s.prev; fire.dirty = true;
      if (fire._supp === s) fire._supp = null;
    }
  };
  restore.hideMesh = (on) => { if (done) return; holder.hide = !!on; if (fire.override === s.ov) sync(); };
  restore.look = ({ k, flare, bright, glow } = {}) => {
    if (done || fire.override !== s.ov) return;
    for (const h of s.holders) if (h.seq > holder.seq) return;   // a newer holder is live: it drives the look
    if (k != null) s.ov.k = k;
    if (flare != null) s.ov.flare = flare;
    if (bright != null) s.ov.bright = bright;
    if (glow !== undefined) s.ov.glow = glow;   // (oath-v5-fix) the soft lights' own k (null = follow k)
    fire.dirty = true;
  };
  timer = setTimeout(restore, Math.max(0, Number(maxMs) || 0));
  timer?.unref?.();
  return restore;
}

/**
 * An animation's hook: this fragment token's idle soul fire off for its duration.
 * `opts`: { maxMs, hideMesh } as suppressFire. Returns the restore function (call it when the animation ends). A token that is not
 * a fragment (no fire on this client) gets a harmless no-op.
 */
export function suppressFragmentFire(tokenId, opts) {
  return suppressFire(_fires.get(tokenId) ?? null, opts);
}

/* ── A show: one or more effects in one field container ─────────────────── */

const MAKERS = { tithe: makeTithe, calling: makeCalling, destroy: makeDestroy };
let _runUid = 0;

class Run {
  /** `pending`: [{ row, owner, frag }] items still to build, in order, one a frame (a destroy show's items start 0.08 s apart; building all at once cost 40-72 ms in one frame). */
  constructor(spec, items, D, pending = []) {
    this.spec = spec; this.items = items; this.D = D; this.uid = ++_runUid;
    this.pending = pending;
    items.forEach((it, n) => { it.n = n; });
    this.root = new PIXI.Container();
    this.root.name = `fud-soul-fx:${spec.kind}`; this.root.eventMode = "none";
    this.root.scale.set(1 / D);
    this.t0 = _clock();
    this.end = this.endOf();
    this.done = new Promise((r) => { this.resolve = r; });
    // the later items' tokens count from the start too: the drift is measured from the show's first frame
    const live = (t) => t && !t.destroyed && t.mesh && !t.mesh.destroyed;
    this.anchor0 = new Map([...this.tokens(), ...pending.flatMap((p) => [p.owner, p.frag]).filter(live)].map((t) => [t.id, this.footOf(t)]));
    this.placeRoot();
    canvas.primary.addChild(this.root);
    this.placeRoot();
  }
  /** The show's end: built items by their own length, unbuilt ones by the kind's length. */
  endOf() {
    const len = SOUL_FX_LENGTH[this.spec.kind] ?? 0;
    return Math.max(...this.items.map((it) => it.delay + it.fx.D), ...this.pending.map((p) => (Number(p.row.delay) || 0) + len)) + 0.1;
  }
  /**
   * Build the waiting items: ONE a frame (a build is 10-18 ms), plus any whose start has already come.
   * An item joins `items` only when whole, so nothing reads a half-built one.
   */
  buildPending(el) {
    if (!this.pending.length || this.finished) return;
    let first = true;
    while (this.pending.length && (first || (Number(this.pending[0].row.delay) || 0) <= el)) {
      first = false;
      const p = this.pending.shift();
      try {
        const it = makeItem(this.spec.kind, p.row, this.D, p.owner, p.frag);
        if (it) { it.n = this.items.length; this.items.push(it); }
      } catch (e) { warn(`soul-fx: "${this.spec.kind}" could not be built for ${p.frag?.name}`, e); }
    }
    this.end = this.endOf();
  }
  tokens() { return this.items.flatMap((it) => [it.owner, it.frag]).filter((t) => t && !t.destroyed && t.mesh && !t.mesh.destroyed); }
  footOf(t) { const g = meshGeometry(t); return drawn(t, { x: g.x0 + g.w / 2, y: g.y0 + g.h }); }
  /** How far the camera has carried the tokens since the start (the mean of their own drift). */
  drift() {
    let x = 0, y = 0, n = 0;
    for (const t of this.tokens()) {
      const a = this.anchor0.get(t.id);
      if (!a) continue;
      const d = this.footOf(t);
      x += d.x - a.x; y += d.y - a.y; n++;
    }
    return n ? { x: x / n, y: y / n } : (this.lastDrift ?? { x: 0, y: 0 });
  }
  /** At the depth of the frontmost token involved, right after its mesh. */
  placeRoot() {
    const ms = this.tokens().map((t) => t.mesh);
    if (!ms.length || !canvas.primary) return;
    const front = ms.reduce((a, b) => (depthCmp(a, b) >= 0 ? a : b));
    placeBy(this.root, front, 1);
  }
  step(now, isTick, jobs) {
    const el = (now - this.t0) / 1000;
    const a = (this.lastDrift = this.drift());
    this.root.position.set(a.x, a.y);
    this.buildPending(el);
    if (isTick) this.placeRoot();
    for (const it of this.items) {
      const local = el - it.delay;
      if (local < 0) { if (it.preHide) it.applyState({ frag: { hideMesh: true, flameK: 0 } }); continue; }
      // its sounds, on the show's own clock (soul-fx-sfx.js); a second show of the batch plays them quieter
      it.cues?.step(local, (c, url) => playSfx(url, c.vol * (it.n ? STACK_VOL : 1)));
      if (isTick || !it.started) {
        it.started = true;
        // the simulation sub-steps at 1/120 s whatever the frame rate
        const target = Math.min(local, it.fx.D + 0.05);
        let n = 0;
        while (it.t + SUB_DT <= target + 1e-9 && n++ < 240) { it.fx.update(SUB_DT); it.t += SUB_DT; }
        for (const L of it.fx.layers) {
          let lay = it.dyn.get(L.id);
          if (!lay) it.dyn.set(L.id, (lay = new DynLayer(this.root)));
          jobs.push({ key: `run:${this.uid}:${it.n}:${L.id}`, run: () => lay.draw(L.bounds(), (p) => L.draw(p)) });
        }
      }
      it.applyState(it.fx.state());
    }
    if (el >= this.end) this.finish();
  }
  finish() {
    if (this.finished) return;
    this.finished = true;
    this.pending.length = 0;   // a show cut short stops building
    _runs.delete(this);
    for (const it of this.items) it.cleanup();
    for (const it of this.items) for (const L of it.dyn.values()) L.destroy();
    for (const k of [..._queue.keys()]) if (k.startsWith(`run:${this.uid}:`)) _queue.delete(k);
    try { this.root.parent?.removeChild(this.root); this.root.destroy({ children: true }); } catch { /* gone */ }
    this.resolve();
  }
}

function makeItem(kind, row, D, owner, frag) {
  const fragment = fieldSil(frag, D, true), ownerSil = fieldSil(owner, D, false);
  if (!fragment || !ownerSil) return null;
  // whole effect px, as the mock's bob: raw pixel writes (blendPx) drop a fractional coordinate
  // the owner floats too when it flies (Flying hover + bob) or has an idle Float: the
  // effects move its body with it (soul-fx-effects ownerFloat)
  const S = { owner: ownerSil, frag: fragment, bob: () => (frag.destroyed ? 0 : Math.round(floatDy(frag) * D)), ownerBob: () => (owner.destroyed ? 0 : Math.round(floatDy(owner) * D)) };
  const fx = MAKERS[kind](S, { merge: !!row.merge, bodyAlpha: FRAGMENT_LOOK.alpha });
  const fire = () => _fires.get(frag.id) ?? null;
  let ownerFilter = null;
  const it = {
    fx, owner, frag, delay: Math.max(0, Number(row.delay) || 0), t: 0, started: false, dyn: new Map(),
    cues: makeCueTrack(SOUL_SFX[kind] ?? []),
    preHide: kind === "tithe" && !row.merge,
    applyState(st) {
      const f = fire();
      if (f) {
        if (kind === "tithe" && !row.merge) f.released = true;   // this show decides now, not the hold
        f.override = { k: st.frag?.flameK ?? 1, flare: st.frag?.flare ?? 0, bright: st.frag?.bright ?? 0, hideMesh: !!st.frag?.hideMesh };
      } else if (st.frag?.hideMesh && !frag.destroyed && frag.mesh) { try { frag.mesh.alpha = 0; } catch { /* gone */ } }
      const k = st.owner?.desat ?? 0, F = CMF();
      if (F && owner?.mesh && !owner.mesh.destroyed) {
        if (k > 0.01) {
          if (!ownerFilter) { ownerFilter = new F(); ownerFilter.resolution = canvas.app?.renderer?.resolution ?? 1; }
          ownerFilter.matrix = ashMatrix(k);
          ensureFilter(owner.mesh, ownerFilter);
        } else if (ownerFilter) dropFilter(owner.mesh, ownerFilter);
      }
    },
    cleanup() {
      try { dropFilter(owner?.mesh, ownerFilter); } catch { /* gone */ }
      const f = fire();
      if (f) {
        f.override = null; f.dirty = true;
        // destroyed: it stays hidden until its token goes (the removal follows this show)
        if (kind === "destroy") { f.override = { k: 0, flare: 0, bright: 0, hideMesh: true }; setTimeout(() => { if (_fires.get(frag.id) === f && !frag.destroyed && Number(frag.actor?.system?.props?.current_hp) > 0) f.override = null; }, 4000); }
      } else if (kind === "destroy" && frag?.mesh && !frag.destroyed) { try { frag.mesh.alpha = 0; } catch { /* gone */ } }
    },
  };
  return it;
}

const _destroyRuns = new Map();   // frag tokenId -> Promise (what the external defeat waits for)

/**
 * Play a show on THIS client. Resolves when it has finished (or could not play).
 *   { kind: "tithe"|"calling"|"destroy", sceneId, items: [{ ownerTokenId, fragTokenId, merge, delay }] }
 */
export function playSoulFxLocal(spec = {}) {
  const p = (async () => {
    if (!MAKERS[spec.kind] || !canvas?.ready || typeof PIXI === "undefined" || !shouldRender()) return;
    if (spec.sceneId && canvas.scene?.id !== spec.sceneId) return;
    const rows = (spec.items ?? []).filter((r) => r?.ownerTokenId && r?.fragTokenId);
    if (!rows.length) return;
    syncFires();
    const ts = await waitTokens(rows.flatMap((r) => [r.ownerTokenId, r.fragTokenId]));
    const D = densityFor(canvas.scene), items = [];
    // a destroy show builds its first item now and the rest one a frame (each starts 0.08 s after the last)
    const staged = spec.kind === "destroy";
    const pending = [];
    rows.forEach((r, i) => {
      const owner = ts[i * 2], frag = ts[i * 2 + 1];
      if (!owner || !frag) return;
      if (staged && (items.length || pending.length)) { pending.push({ row: r, owner, frag }); return; }
      try { const it = makeItem(spec.kind, r, D, owner, frag); if (it) items.push(it); }
      catch (e) { warn(`soul-fx: "${spec.kind}" could not be built for ${frag?.name}`, e); }
    });
    // the first item failed or was empty: the next one is the first
    while (staged && !items.length && pending.length) {
      const q = pending.shift();
      try { const it = makeItem(spec.kind, q.row, D, q.owner, q.frag); if (it) items.push(it); }
      catch (e) { warn(`soul-fx: "${spec.kind}" could not be built for ${q.frag?.name}`, e); }
    }
    if (!items.length) return;
    const run = new Run(spec, items, D, pending);
    _runs.add(run);
    startTicker();
    // a ticker that stops (a hidden window) must not strand it; a rig's stepped clock is not real time
    const real0 = performance.now();
    const failsafe = setInterval(() => { if (_clock === REAL_CLOCK && performance.now() - real0 > (run.end + 3) * 1000) run.finish(); }, 1000);
    await run.done;
    clearInterval(failsafe);
  })().catch((e) => warn(`soul-fx: "${spec?.kind}" threw`, e));
  if (spec.kind === "destroy") for (const r of spec.items ?? []) if (r?.fragTokenId) _destroyRuns.set(r.fragTokenId, p.finally(() => _destroyRuns.delete(r.fragTokenId)));
  return p;
}

/** Durations the rules wait for, in seconds, per kind (one item, no delay). */
export const SOUL_FX_LENGTH = Object.freeze({ tithe: TITHE.END, titheMerge: TITHE.END_MERGE, calling: CALLING.END, destroy: DESTROY.END });

/**
 * GM: start a show on every client and return its clock, or null when nobody is
 * watching (the rules then run at once, as before). `at(i, s)` resolves when item
 * i reaches its own second s; `done` when the whole show is over. A REAL clock:
 * the writes follow it whether or not this window draws.
 */
export function presentSoulFx(spec) {
  try {
    if (!shouldRender() && !hasOtherViewers()) return null;
  } catch { return null; }
  try { _socket?.executeForOthers?.(ACTION_PLAY, spec); } catch (e) { warn("soul-fx: broadcast failed", e); }
  const local = shouldRender() ? playSoulFxLocal(spec) : null;
  const t0 = performance.now();
  const items = spec.items ?? [];
  const lenOf = (r) => (spec.kind === "tithe" ? (r.merge ? TITHE.END_MERGE : TITHE.END) : spec.kind === "calling" ? CALLING.END : DESTROY.END);
  const end = Math.max(0, ...items.map((r) => (Number(r.delay) || 0) + lenOf(r)));
  const until = (s) => new Promise((r) => setTimeout(r, Math.max(0, t0 + s * 1000 - performance.now())));
  return {
    at: (i, s) => until((Number(items[i]?.delay) || 0) + s),
    done: Promise.all([until(end), local ?? Promise.resolve()]).then(() => {}),
  };
}

/** For the external defeat style: the destroy show playing for this fragment on this client. */
export function awaitSoulRelease(tokenUuid) {
  const id = String(tokenUuid ?? "").split(".").pop();
  return _destroyRuns.get(id) ?? Promise.resolve();
}

/* ── Boot ───────────────────────────────────────────────────────────────── */

let _socket = null, _hooked = false;
export function initSoulFx() {
  if (!_socket) {
    try {
      if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
        _socket = socketlib.registerModule(MODULE_ID);
        _socket.register(ACTION_PLAY, (spec) => playSoulFxLocal(spec));
      } else warn("soul-fx: socketlib unavailable — the Soul Tithe show stays GM-local");
    } catch (e) { warn("soul-fx: socket registration failed", e); }
  }
  if (_hooked) return;
  _hooked = true;
  applyRateOption();
  preloadSfx(SOUL_SFX_URLS).catch(() => {});
  Hooks.on("fuClientOptionChanged", ({ key } = {}) => { if (key === "fxFrameRate") applyRateOption(); });
  registerExternalDefeat("soul-release", ({ tokenUuid }) => awaitSoulRelease(tokenUuid));
  const later = () => setTimeout(() => { try { syncFires(); } catch (e) { warn("soul-fx: sync threw", e); } }, 0);
  // the intake loop's shared textures, made outside any animation (the first loop's AE frame missed a vsync building them)
  const warmIntake = () => { try { warmIntakeTextures(); } catch (e) { warn("soul-fx: intake texture warm-up failed", e); } };
  // initSoulFx runs on "ready", AFTER the first canvasReady: warm both here too, or the first scene never gets them. Without
  // this the TilingSprite program was linked in the Wailing Inhale hand-back frame (the tether's first draw): measured
  // 10.7 ms generateProgram (5.8 ms of it the link-status read) inside that frame's render, its one 33 ms frame (2026-12-06)
  if (canvas?.ready) { warmTilingShader(); warmIntake(); }
  Hooks.on("canvasReady", () => { dropAllFires(); later(); warmTilingShader(); warmIntake(); });
  Hooks.on("canvasTearDown", () => { dropAllFires(); for (const r of [..._runs]) r.finish(); });
  Hooks.on("drawToken", (t) => { if (isFragmentDoc(t?.document)) later(); });
  Hooks.on("createToken", (doc) => {
    if (isFragmentDoc(doc)) later();
    else for (const f of _fires.values()) if (f.linger && !f.lTarget) f.lingerDirty = true;   // the look's target may have arrived
  });
  Hooks.on("updateToken", (doc, ch) => {
    const f = _fires.get(doc?.id);
    if (f) f.lingerDirty = true;   // an unlinked fragment's AEs and HP live in its token's delta
    if (isFragmentDoc(doc) || ch?.flags?.[MODULE_ID]?.soulFragment !== undefined) later();
  });
  Hooks.on("deleteToken", (doc) => {
    const f = _fires.get(doc?.id);
    if (f) { f.destroy(); _fires.delete(doc.id); }
    for (const g of _fires.values()) if (g.lTarget?.id === doc?.id) g.lingerDirty = true;
  });
  // the lingering looks (soul-fx-linger.js): any AE / actor change on a fragment marks its look stale; the next frame re-reads it
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(h, (eff) => { if (eff?.parent?.documentName === "Actor") markLinger(eff.parent); });
  Hooks.on("updateActor", (actor) => markLinger(actor));
  globalThis.__FU_SOUL_FX__ = {
    isHeld: (tokenId) => { const f = _fires.get(tokenId); return !!f && (f.held() || !!f.override?.hideMesh || f.doomedNow); },
    resetCost: () => { _costN = 0; _costAt = 0; _drawn = 0; _dropped = 0; _deferredFrames = 0; },
    /** Rigs: the two update rates (Hz). A new bake rate re-bakes every fire. */
    setRate: ({ fx, bake } = {}) => {
      if (Number(fx) > 0) FX_HZ = Number(fx);
      if (Number(bake) > 0 && Number(bake) !== BAKE_HZ) {
        BAKE_HZ = Number(bake); BAKE_SLOTS = Math.round(FLAME_LOOP * BAKE_HZ);
        for (const f of _fires.values()) { f.baked = new Array(BAKE_SLOTS).fill(null); f.nBaked = 0; f.bakedL = null; f.dirty = true; f.pfRestart(); }
      }
      _lastFx = -1;
      return { fx: FX_HZ, bake: BAKE_HZ, slots: BAKE_SLOTS };
    },
    /** Rigs: replace the show clock (ms; null = real time), and run one frame with no budget. */
    setClock: (fn) => { _clock = typeof fn === "function" ? fn : REAL_CLOCK; _lastFx = -1; },
    frame: (all = true) => frame(all),
    /** Rigs: make fragments behave as freshly spawned (their hold applies again). */
    __runs: () => [..._runs],
    __unrelease: (ids) => { for (const id of ids ?? []) { const f = _fires.get(id); if (f) f.released = false; } },
    status: () => ({
      rate: { fx: FX_HZ, bake: BAKE_HZ, slots: BAKE_SLOTS },
      cost: costStats(),
      intakeLoops: liveIntakeLoops(),
      fires: [..._fires.values()].map((f) => ({ id: f.id, name: f.token?.name, built: f.built, baked: f.nBaked, bytes: f.bakedBytes(), held: f.held(), override: f.override,
        linger: f.linger ? { look: f.linger.look, amount: f.lAmt, wind: f.lWind, toward: f.linger.toward, target: f.lTarget?.name ?? null, baked: f.bakedL ? f.bakedL.filter(Boolean).length : 0 } : null, intake: f.intake ? f.intake.status() : null })),
      runs: [..._runs].map((r) => ({ kind: r.spec.kind, items: r.items.length, t: (_clock() - r.t0) / 1000, end: r.end })),
    }),
    play: playSoulFxLocal,
  };
  if (canvas?.ready) later();
}
