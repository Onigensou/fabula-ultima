// ============================================================================
// Oath of Servitude: the heroes' PARTICLE fragment fire (2026-12-12, oath-particle-flame).
//
// The user on the recorded show: the summoned look-alike fragments (0.5-3.4 s) had no fire, and the heroes burning as
// souls (10.4-31.6 s, BodyFire) still had the OLD flame. Both now burn with the fire a real Soul Fragment has on the
// field since the particle flame was adopted (soul-fx-runtime.js pfStart .. pfRingDone): the same bake (bake.js
// bakeFragmentLoop, the fragment preset, front layer, seeded per token), the same foot ring (bake-ring.js, the runtime's
// pfRingPump steps, run in the Worker here), the same 30 Hz slots, replayed the same way (RLE slot -> frame buffer ->
// NEAREST texture, uploaded once per slot change). No smoke (the particle back layer has none).
//
// ONE loop per hero: its art captured at a fragment's pixel density (fragmentSilOf), baked on the fragments' shared
// Worker (askFragmentBake) while the battle is on (the transition's prepare) or, failing that, at the show's start.
// The summoned fragment and the soul body each get a VIEW of it (their own buffers and sprites).
// Switch: wantsParticle("fragments", hero token id); off = nothing here runs (the show's old paths, unchanged).
// Not ready when needed: the caller keeps the old look (bodies: the old BodyFire flame; a summon: no fire, as before)
// and it is logged.
// ============================================================================
import { warn, log } from "../battle-director/logger.js";
import { fragmentSilOf, askFragmentBake } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import { wantsParticle } from "../shared/particle-flame/trial-switch.js";
import { createFrame } from "../battle-director/pixel-entrance/pixelfx/core/index.js";
import { flameTexture, flameReplay } from "../conflict-event/soul-fx/soul-fx-upload.js";

const _loops = new Map();   // hero token id -> { id, name, key, state, t0, ms, cancel, cap, loop, err, from }
const now = () => (globalThis.performance?.now ? performance.now() : Date.now());

/** A token id -> a seed (FNV-1a): the same as particle-flame/bake.js seedFromId (kept here so the show never loads the bake). */
export function seedOf(id) {
  let h = 0x811c9dc5;
  for (const ch of String(id ?? "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % 100000;
}

/**
 * (ascension-flame-pose) Does the hero rest in its pose (battler-pose.js shownArtOf: its lasting pose's art is on the mesh, no
 * one-shot flinch / attack / cast playing)? A capture is only worth baking then: a bake (~1 s) outlasts a one-shot. No pose
 * system on this client: settled.
 */
export function poseSettled(tok) {
  try { return globalThis.__ONI_BATTLER_POSE__?.shownArt?.(tok)?.settled !== false; } catch { return true; }
}

/** Is the particle fire wanted for this hero (the trial switch: mode, then the per-token override)? */
export function oathWantsParticle(tokenId) { try { return wantsParticle("fragments", tokenId); } catch { return false; } }

/**
 * Ask for each hero's loop (idempotent: a loop baked or baking for the same art and size is kept). from: "prepare" |
 * "show" (logged). opts.spread: one hero per macrotask (the show's first frame stays free of the art captures).
 */
export function requestOathFires(tokens, from = "prepare", opts = {}) {
  const list = (tokens ?? []).filter((t) => t && !t.destroyed && oathWantsParticle(t.id));
  if (!opts.spread) { for (const t of list) requestOne(t, from); return list.length; }
  list.forEach((t, i) => setTimeout(() => { try { requestOne(t, from); } catch (e) { warn("nidhogg-oath: particle fire request threw", e); } }, 16 * i));
  return list.length;
}
function lagCounters() { return (globalThis.__oathLag ??= { jumps: 0, catchUpSteps: 0, rebakes: 0 }); }
function requestOne(tok, from) {
  if (!tok || tok.destroyed) return;
  const id = tok.id, was = _loops.get(id);
  let c = null;
  try { c = fragmentSilOf(tok); } catch (e) { c = null; warn("nidhogg-oath: hero art capture failed", e); }
  if (!c) { if (!was || was.state === "failed") _loops.set(id, { id, name: tok.name, state: "failed", err: "no silhouette", from }); return; }
  if (was && was.key === c.key && (was.state === "baking" || was.state === "ready")) return;
  // (ascension-flame-pose) a loop stands while the hero is mid one-shot: never bake a passing pose over it
  if (was && (was.state === "baking" || was.state === "ready") && !poseSettled(tok)) return;
  // (oath-lag-fix) NO show-time re-bake: a loop the prepare already baked (or is baking) stands even if the hero's art key moved since
  // (a turn or a size change; the views read loop.cap.flip and the mask, so it still lays right). Baking again in the show's first
  // seconds competes with the dash and was ready ~9 s in, after the bodies needed it. Changed art is picked up by the next prepare.
  if (from === "show" && was && (was.state === "ready" || was.state === "baking")) { const L = lagCounters(); L.showKeptStale = (L.showKeptStale | 0) + 1; return; }
  try { was?.cancel?.(); } catch { /* gone */ }
  if (was) lagCounters().rebakes++;
  const S = c.sil;
  const ent = { id, name: tok.name, key: c.key, state: "baking", t0: now(), ms: 0, cancel: null, cap: c, loop: null, from };
  _loops.set(id, ent);
  try {
    ent.cancel = askFragmentBake({ x: S.x, y: S.y, w: S.w, h: S.h, mask: S.mask.slice() }, { seed: seedOf(id), ring: true }, (err, d) => {
      if (_loops.get(id) !== ent) return;
      ent.cancel = null;
      if (err) { failEnt(ent, "bake", err); return; }
      installEnt(ent, d);
    });
  } catch (e) { failEnt(ent, "worker", e); }
}
function failEnt(ent, what, e) {
  ent.state = "failed"; ent.err = `${what}: ${String(e?.message ?? e)}`; ent.cancel = null;
  warn(`nidhogg-oath: ${ent.name}'s particle fire ${what} failed (the old flame stands in)`, e);
}
function installEnt(ent, d) {
  const S = ent.cap.sil, f = d?.frame;
  if (!f || !Array.isArray(d.slots) || !d.slots.length || d.slots.length !== d.N || !d.ring) { failEnt(ent, "reply", new Error("bad bake reply")); return; }
  const slots = d.slots.map((s) => [s.color, s.light, s.fcolor, s.flight]);
  const light = slots.some((s) => s[1].length > 2), flight = slots.some((s) => s[3].length > 2);
  ent.loop = { slots, frame: { w: f.w, h: f.h, ox: f.ox, oy: f.oy }, hz: d.hz, N: d.N, light, flight,
    sil: { x: S.x, y: S.y, w: S.w, h: S.h, pixels: S.pixels }, cap: { W: ent.cap.W, H: ent.cap.H, x0: ent.cap.x0, y0: ent.cap.y0, flip: ent.cap.flip, D: ent.cap.D },
    art: ent.cap.art ?? null,   // (ascension-flame-pose) the art URL the shape was captured from (soul-fx-runtime tokenArtKey)
    bytes: slots.reduce((n, s) => n + s.reduce((m, a) => m + a.byteLength, 0), 0) };
  ent.state = "ready"; ent.ms = now() - ent.t0; ent.stats = { bakeMs: Math.round(d.stats?.ms ?? 0), ringMs: Math.round(d.stats?.ringMs ?? 0), ringPx: d.stats?.ringPx ?? 0 };
  log(`nidhogg-oath: ${ent.name}'s particle fire baked (${ent.from}, ${ent.loop.bytes} bytes, bake ${ent.stats.bakeMs} ms + ring ${ent.stats.ringMs} ms in the Worker, ready after ${Math.round(ent.ms)} ms)`);
}

/** The hero's baked loop, or null (not wanted, baking, failed, or never asked). */
export function oathFireLoop(tokenId) { const e = _loops.get(tokenId); return e?.state === "ready" ? e.loop : null; }
/** Why there is no loop now ("off" | "baking" | "failed: .." | "none"). */
export function oathFireWhy(tokenId) {
  if (!oathWantsParticle(tokenId)) return "off";
  const e = _loops.get(tokenId);
  return !e ? "none" : e.state === "failed" ? `failed: ${e.err}` : e.state;
}
/** Stop every bake in flight; keep=false also forgets the baked loops. */
export function releaseOathFires({ keep = false } = {}) {
  for (const [id, e] of _loops) {
    if (e.state === "baking") { try { e.cancel?.(); } catch { /* gone */ } _loops.delete(id); }
    else if (!keep) _loops.delete(id);
  }
}
/** Rigs. */
export function oathFireStatus() {
  return [..._loops.values()].map((e) => ({ name: e.name, id: e.id, state: e.state, from: e.from, ms: Math.round(e.ms ?? 0), err: e.err ?? null, stats: e.stats ?? null, bytes: e.loop?.bytes ?? 0, art: e.loop?.art ?? e.cap?.art ?? null, frame: e.loop?.frame ?? null, sil: e.cap?.sil ? [e.cap.sil.w, e.cap.sil.h] : null }));
}
/** Node tests: a loop installed as the Worker's reply would install it. */
export const __oathFireTest = Object.freeze({ loops: _loops, install: (ent, d) => installEnt(ent, d) });

/* ── A view of a loop: two layers (back, front) of NEAREST sprites, one slot shown at a time ────────────────── */

// (the slot unpack, without a subarray view per run (oath-v5-fix: no garbage per slot), is soul-fx-upload.js flameReplay's)
function bufSprite(buf, w, h, parent, add, flame = false) {
  // flame (soul-flame-upload): a slot layer, replayed premultiplied with dirty-box uploads (soul-fx-upload.js); the body stays a plain texture
  const tex = flame ? flameTexture(buf, w, h) : PIXI.Texture.fromBuffer(new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4), w, h, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
  const s = new PIXI.Sprite(tex);
  if (add) s.blendMode = PIXI.BLEND_MODES.ADD;
  parent.addChild(s);
  return s;
}

/**
 * Containers `back` and `front` in local effect px (the feet at the origin): the caller puts them round its body and
 * moves them with set(). body: the hero's fragment-coloured pixels between them (the soul bodies; a summon has its own
 * tinted sprite). phase: slots ahead (the heroes' loops apart); half: see below.
 */
export class OathFireView {
  constructor(loop, { body = false, phase = 0, half = false, name = "oath-fire", clock = null } = {}) {
    // half: its slots change half a slot later than the others' (their uploads land on different display frames at 60 Hz)
    // clock (oath-v5-fix): () => the slot to show now, instead of the show time's (a real fragment's loop on its own clock)
    this.loop = loop; this.phase = phase; this.offS = half ? 0.5 / loop.hz : 0; this.slot = -1; this.uploads = 0; this.clock = clock;
    const f = loop.frame;
    this.back = new PIXI.Container(); this.front = new PIXI.Container();
    for (const [c, n] of [[this.back, "back"], [this.front, "front"]]) { c.name = `${name}:${n}`; c.eventMode = "none"; c.visible = false; }
    this.fb = createFrame(f.w, f.h, f.ox, f.oy); this.ff = createFrame(f.w, f.h, f.ox, f.oy);
    // (the fragment preset bakes no light: glow 0; a light sprite only when the loop has any)
    this.sp = [bufSprite(this.fb.color, f.w, f.h, this.back, false, true), loop.light ? bufSprite(this.fb.light, f.w, f.h, this.back, true, true) : null,
      bufSprite(this.ff.color, f.w, f.h, this.front, false, true), loop.flight ? bufSprite(this.ff.light, f.w, f.h, this.front, true, true) : null];
    for (const s of this.sp) s?.position.set(f.ox, f.oy);
    if (body && loop.sil.pixels) {
      const S = loop.sil, px = S.pixels;
      this.bodySp = bufSprite(px, S.w, S.h, this.back);
      this.bodySp.position.set(S.x, S.y);
    }
  }
  /** Show the slot of second t (uploaded only when it changes) with the feet at (X, Y), sx (negative = mirrored) / sy screen px per effect px. */
  set(t, X, Y, sx, sy, alpha = 1, backAlpha = alpha) {
    // a primed view uploads its new slot here, on the frame it changes (not at the next frame that draws it: a view not
    // drawn for a while would otherwise owe every texture at once on its first drawn frame)
    if (this.#show(this.slotAt(t)) && this.renderer) this.#bindAll();
    const b = this.back, f = this.front;   // (no per-frame arrays: oath-v5-fix)
    b.visible = f.visible = true;
    b.position.set(X, Y); f.position.set(X, Y); b.scale.set(sx, sy); f.scale.set(sx, sy); f.alpha = alpha; b.alpha = backAlpha;
  }
  /** The slot shown at show time t (or by the view's own clock). */
  slotAt(t) {
    const L = this.loop;
    return this.clock ? this.clock() : (((Math.floor((t + this.offS) * L.hz) + this.phase) % L.N) + L.N) % L.N;
  }
  #show(slot) {
    if (slot === this.slot) return false;
    this.slot = slot;
    // (soul-flame-upload) the slot's premultiplied copy, only its dirty box written and uploaded; nothing when it and the
    // last slot are both empty. globalThis.__ONI_FLAME_UPLOAD = "legacy" (or a stub texture): the whole buffer, as before.
    const e = this.loop.slots[slot], fb = this.fb, ff = this.ff, W = fb.w;
    for (let k = 0; k < 4; k++) {
      const s = this.sp[k];
      if (!s) continue;
      if (flameReplay(s, k === 0 ? fb.color : k === 1 ? fb.light : k === 2 ? ff.color : ff.light, e[k], W)) this.uploads++;
    }
    return true;
  }
  /**
   * (oath-v5-fix) Ahead of its first showing, while hidden: the slot of show time t unpacked and its textures made and
   * uploaded on the GPU now (renderer.texture.bind), so the frame that first draws it pays no texture allocation.
   */
  prime(renderer, t = 0) {
    this.#show(this.slotAt(t));
    if (!renderer?.texture?.bind) return false;
    this.renderer = renderer;
    this.#bindAll(true);
    this.primed = true;
    return true;
  }
  /** Bind = upload when dirty (PIXI's TextureSystem tracks what is bound per unit: the next batch re-binds what it needs). */
  #bindAll(body = false) {
    const T = this.renderer?.texture;
    if (!T || T.gl?.isContextLost?.()) return;
    for (const s of this.sp) { const bt = s?.texture?.baseTexture; if (bt && !bt.destroyed) try { T.bind(bt, 0); } catch { /* gone */ } }
    if (body && this.bodySp) { const bt = this.bodySp.texture?.baseTexture; if (bt && !bt.destroyed) try { T.bind(bt, 0); } catch { /* gone */ } }
  }
  hide() { this.back.visible = this.front.visible = false; }
  destroy() {
    for (const s of [...this.sp, this.bodySp]) { if (!s) continue; try { s.parent?.removeChild(s); s.destroy({ texture: true, baseTexture: true }); } catch { /* gone */ } }
    for (const c of [this.back, this.front]) { try { c.parent?.removeChild(c); c.destroy({ children: true }); } catch { /* gone */ } }
    this.sp = []; this.bodySp = null; this.fb = this.ff = null;
  }
}
