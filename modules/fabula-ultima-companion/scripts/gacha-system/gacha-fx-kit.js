// ============================================================================
// Gacha System — Reveal FX kit
// ----------------------------------------------------------------------------
// Everything the three-phase reveal draws with: its stylesheet, the effect clip
// player, the particle canvas and the timing helper the phases await on.
// gacha-fx.js owns the sequence; this owns the materials. Every tunable number
// lives in gacha-const.js (FX / FX_TIER), copied from the approved mockup.
//
// COLOUR RULE. Nothing here is gold unless the prize is. The chest's glow, rune
// circle and pops follow the SHAKE NUMBER; the burst, whiteout and reveal follow
// the RARITY. Dust is grey. (Before 2026-11-30 the beam, spray, dust and
// whiteout were gold for every result, which read as a 5-star.)
//
// Performance rules, same as the rest of the system:
//   * animate transform / opacity / filter only — never layout properties
//   * every animation and clip is ended by dispose() before its node leaves the
//     page: an un-cancelled fill stays on the document timeline, serviced every
//     frame, until a full garbage collection (to-do 13)
//   * one canvas for all particles; its frame loop runs only while some are alive
//   * orchestration uses timers, never rAF: rAF stalls on a background tab and
//     has left this codebase's overlays wedged before
// ============================================================================

import { FX_CLIP_BASE, RARITY, MAP_OVERLAY_LAYERS } from "./gacha-const.js";
import { ensureTheme } from "./gacha-theme.js";

export const FX_ROOT_ID = "gacha-fx";
const STYLE_ID = "gacha-fx-style";

// Split into lid and body by two clip-paths, so it can open. The cut line is in
// the sprite's own 104 x 91 pixels; new art needs a new line (SEAM and the two
// polygons in the stylesheet).
export const CHEST_SRC = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/Gold_Chest.png";
export const BACKDROP_SRC = `${FX_CLIP_BASE}gacha_reveal_backdrop.jpg`;

/** The tier's colour, by SHAKE NUMBER during the shakes and by rarity after. */
export const TIER_TINT = [RARITY.three.color, RARITY.four.color, RARITY.five.color];
export const TIER_PALE = ["#dbe7ff", "#f1deff", "#fff3cc"];
export const TIER_KEY = ["three", "four", "five"];

export const reducedMotion = () => {
  try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

// ── timing ──────────────────────────────────────────────────────────────────

/**
 * Await `ms`, unless the sequence has been skipped.
 *
 * Resolvers are handed to the state so a skip can settle every pending phase at
 * once — clearing the timers alone would leave the sequence's async frame
 * permanently parked.
 */
export function phase(ms, state) {
  return new Promise((resolve) => {
    if (state.skip) return resolve();
    state.timers.push(setTimeout(resolve, ms));
    state.pending.push(resolve);
  });
}

/** Settle every in-flight phase immediately. */
export function flush(state) {
  for (const t of state.timers ?? []) clearTimeout(t);
  state.timers = [];
  for (const r of state.pending ?? []) { try { r(); } catch {} }
  state.pending = [];
}

export const rgba = (hex, a) => {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Blend two hex colours. Used for the nudge's half-shift toward the next tier. */
export function mixHex(a, b, t) {
  const A = parseInt(String(a).replace("#", ""), 16);
  const B = parseInt(String(b).replace("#", ""), 16);
  const ch = (s) => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const [ar, ag, ab] = ch(A), [br, bg, bb] = ch(B);
  const m = (x, y) => Math.round(x + (y - x) * t);
  return `#${[m(ar, br), m(ag, bg), m(ab, bb)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** An animation that HOLDS its last frame. dispose() is what ends it. */
export const hold = (el, frames, ms, opts = {}) =>
  el.animate(frames, { duration: ms, fill: "both", easing: "ease-out", ...opts });
/** An animation that lets go when it finishes. */
export const once = (el, frames, ms, opts = {}) => el.animate(frames, { duration: ms, ...opts });

/** Cancel everything a node holds (its own and its children's), then remove it. */
export function dispose(node) {
  if (!node) return;
  stopClips(node);
  try { for (const a of node.getAnimations?.({ subtree: true }) ?? []) a.cancel(); } catch {}
  node.remove();
}

// ── effect clips (pixelfx, exported per rarity) ─────────────────────────────
// Each clip is up to three VP9-alpha layers: back (under), front and light
// (over). The light layer carries real alpha, not black-on-add: a blend mode
// would show as a black box inside any layer that is scaled or faded.

const CLIP = {             // [width, height, anchorX, anchorY]
  pillar: [864, 900, .5, .8067],
  rune:   [408, 300, .5, .8],
  pop:    [336, 324, .5, .5],
  sun:    [384, 384, .5, .5],
  fw:     [480, 496, .5, .4032],
};
const LAYERS = {
  pillar_three: "fl", pillar_four: "fl", pillar_five: "bfl",
  rune_three: "bfl", rune_four: "bfl", rune_five: "bfl",
  pop_three: "fl", pop_four: "fl", pop_five: "fl",
  sun_five: "fl", fw_five: "bfl",
};
const LAYER_NAME = { b: "back", f: "front", l: "light" };
const fileOf = (key, l) => `pxfx_gacha_${key}_${LAYER_NAME[l]}.webm`;

const blobs = new Map();   // file -> object URL
let preloading = null;

/**
 * Fetch every clip once, so the first wish does not start its beam late. Called
 * when a machine opens or a watch call-out appears, not at login. A clip that
 * is missing here simply streams from its URL; one that fails draws nothing.
 */
export function preloadClips() {
  if (preloading || reducedMotion()) return preloading ?? Promise.resolve();
  const files = Object.entries(LAYERS).flatMap(([k, ls]) => [...ls].map((l) => fileOf(k, l)));
  for (const src of [BACKDROP_SRC, CHEST_SRC]) { const i = new Image(); i.src = src; }
  let failed = 0;
  preloading = Promise.all(files.map(async (f) => {
    try {
      const r = await fetch(FX_CLIP_BASE + f);
      if (!r.ok) throw new Error(r.status);
      blobs.set(f, URL.createObjectURL(await r.blob()));
    } catch { failed++; }
  })).then(() => { if (failed) preloading = null; });   // try the missing ones again next time
  return preloading;
}

/**
 * A transparent canvas that clips are drawn into.
 *
 * The videos are never put on the page. With three or more video elements on
 * it Chrome paces the whole page to THEIR frame rate: the reveal ran at 30 fps
 * on a GTX 1070 Ti. Drawn into a canvas the same clips hold 60, with no dropped
 * frames (measured 2026-11-30).
 *
 * The canvas reaches above the 1920 x 1080 stage (CLIP_TOP) so the beam is not
 * cut off in a tall window.
 */
const CLIP_TOP = 260;
export class ClipLayer {
  constructor(parent, z) {
    const c = this.cv = document.createElement("canvas");
    c.className = "gfx-clips";
    c.width = 1920;
    c.height = 1080 + CLIP_TOP;
    c.style.zIndex = z;
    c._clips = this;
    parent.appendChild(c);
    this.g = c.getContext("2d");
    this.list = [];
    this.raf = 0;
  }
  add(e) {
    this.list.push(e);
    this.list.sort((a, b) => a.z - b.z);   // stable: same z keeps play order
    this.raf ||= requestAnimationFrame(() => this.frame());
  }
  drop(e) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    letGo(e.v);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const e of this.list.splice(0)) letGo(e.v);
    this.g?.clearRect(0, 0, this.cv.width, this.cv.height);
  }
  frame() {
    this.raf = 0;
    if (!this.cv.isConnected) { this.stop(); return; }
    const g = this.g, now = performance.now();
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const e of [...this.list]) {
      const left = e.fadeAt ? 1 - (now - e.fadeAt) / e.fadeMs : 1;
      if (left <= 0 || e.v.ended) { this.drop(e); continue; }
      if (e.v.readyState < 2) continue;
      g.globalAlpha = e.alpha * left;
      try { g.drawImage(e.v, e.x, e.y + CLIP_TOP, e.w, e.h); } catch {}
    }
    g.globalAlpha = 1;
    if (this.list.length) this.raf = requestAnimationFrame(() => this.frame());
  }
}

/** A video nobody lets go of keeps decoding. */
function letGo(v) {
  v.onerror = null;
  try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
}

/**
 * Play a clip with its anchor at (x, y) in stage pixels.
 * @param {{under: ClipLayer, over?: ClipLayer}} to  z 2 and up goes over
 * @returns {{stop(ms?:number):void}}
 */
export function clip(to, key, { x, y, scale = 1, loop = false, zb = 1, zf = 7, opacity = 1 } = {}) {
  const dims = CLIP[key.split("_")[0]];
  if (!to?.under || !dims || reducedMotion()) return { stop() {} };
  const [w, h, ax, ay] = dims;
  const mine = [];
  for (const l of LAYERS[key]) {
    const f = fileOf(key, l);
    const z = l === "b" ? zb : zf;
    const layer = z >= 2 && to.over ? to.over : to.under;
    const v = document.createElement("video");
    const e = { v, z, alpha: opacity, x: x - w * scale * ax, y: y - h * scale * ay, w: w * scale, h: h * scale, fadeAt: 0, fadeMs: 0 };
    v.muted = true; v.playsInline = true; v.loop = loop;
    v.crossOrigin = "anonymous";
    v.onerror = () => layer.drop(e);
    v.src = blobs.get(f) ?? FX_CLIP_BASE + f;
    v.play().catch(() => {});
    layer.add(e);
    mine.push(e);
  }
  return { stop(ms = 300) { for (const e of mine) if (!e.fadeAt) { e.fadeAt = performance.now(); e.fadeMs = ms; } } };
}
export function stopClips(root) {
  for (const c of [root, ...(root?.querySelectorAll?.("canvas.gfx-clips") ?? [])]) c?._clips?.stop();
}

// ── particles ───────────────────────────────────────────────────────────────

const rnd = (a, b) => a + Math.random() * (b - a);

/**
 * One canvas for every spark, at half resolution over the 1920 x 1080 stage.
 * The frame loop starts with the first particle and stops with the last one.
 */
export class Sparks {
  constructor(canvas) {
    this.cv = canvas;
    this.g = canvas.getContext("2d");
    this.list = [];
    this.raf = 0;
    this.last = 0;
    this.off = reducedMotion();
  }

  add(n, make) {
    if (this.off) return;
    n = Math.round(n);
    for (let i = 0; i < n; i++) {
      this.list.push({ x: 0, y: 0, vx: 0, vy: 0, g: 0, r: 4, life: .7, t: 0, c: "#fff", drag: 1, a: 1, ...make(i, n) });
    }
    if (!this.raf && this.list.length) { this.last = 0; this.raf = requestAnimationFrame((t) => this.frame(t)); }
  }

  /** Grey, kicked off the floor. Never tinted: it is dirt, not a tell. */
  dust(n) {
    this.add(n, () => ({ x: 960 + rnd(-130, 130), y: rnd(722, 742), vx: rnd(-190, 190), vy: rnd(-130, -20), g: 240, r: rnd(4, 9), life: rnd(.4, .8), c: "#a9a6b8", flat: true, a: .55 }));
  }
  /** Fountain out of a point, in the tier's colour. */
  spray(n, x, y, c, pale, power) {
    this.add(n, () => {
      const a = -Math.PI / 2 + rnd(-.9, .9), s = rnd(.35, 1) * power;
      return { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 900, r: rnd(4, 11), life: rnd(.7, 1.4), c: Math.random() < .7 ? c : Math.random() < .5 ? pale : "#fff" };
    });
  }
  /** Pulled in to a point over `ms`. */
  gather(n, ms, c, x, y, tinted = .75) {
    this.add(n, (i, m) => {
      const a = rnd(0, 6.28), d = rnd(260, 480);
      return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * .75, to: { x, y }, t: -i / m * ms / 1000 * .7, r: rnd(4, 8), life: rnd(.3, .55), c: Math.random() < tinted ? c : "#fff" };
    });
  }
  /** Thrown evenly in every direction. Angles are strided: random ones clump. */
  ring(n, x, y, c, power) {
    this.add(n, (k, m) => {
      const a = k / m * 6.28 + rnd(0, .15), s = power * rnd(.6, 1.1);
      return { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: .94, r: rnd(4, 10), life: rnd(.5, .9), c: Math.random() < .7 ? c : "#fff" };
    });
  }

  clear() {
    this.list.length = 0;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.g?.clearRect(0, 0, this.cv.width, this.cv.height);
  }

  frame(now) {
    this.raf = 0;
    if (!this.cv.isConnected) { this.list.length = 0; return; }
    const dt = this.last ? Math.max(0, Math.min(.05, (now - this.last) / 1000)) : 0;
    this.last = now;
    const g = this.g;
    g.globalAlpha = 1;
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.globalCompositeOperation = "lighter";
    const keep = [];
    for (const p of this.list) {
      p.t += dt;
      if (p.t < 0) { keep.push(p); continue; }
      const u = p.t / p.life;
      if (u >= 1) continue;
      let cx, cy;
      if (p.to) { const e = u * u; cx = p.x + (p.to.x - p.x) * e; cy = p.y + (p.to.y - p.y) * e; }
      else {
        const k = Math.pow(p.drag, dt * 60);
        p.vy = (p.vy + p.g * dt) * k; p.vx *= k;
        p.x += p.vx * dt; p.y += p.vy * dt; cx = p.x; cy = p.y;
      }
      const al = (p.to ? Math.min(1, u * 3) : 1 - u * u) * 1;
      const r = p.r * (1 - u * .55) / 2;
      g.globalAlpha = al * p.a;
      g.fillStyle = p.c;
      g.beginPath(); g.arc(cx / 2, cy / 2, Math.max(.4, r), 0, 7); g.fill();
      if (!p.flat) { g.globalAlpha = al * .22; g.beginPath(); g.arc(cx / 2, cy / 2, r * 3, 0, 7); g.fill(); }
      keep.push(p);
    }
    this.list = keep;
    if (keep.length) this.raf = requestAnimationFrame((t) => this.frame(t));
    else g.clearRect(0, 0, this.cv.width, this.cv.height);
  }
}

// ── images ──────────────────────────────────────────────────────────────────

/** Small sprites upscale to mush; snap those to nearest-neighbour. */
export function markPixel(img) {
  if (!img) return;
  const apply = () => img.classList.toggle("is-pixel", img.naturalWidth > 0 && img.naturalWidth < 256);
  if (img.complete) apply();
  else img.addEventListener("load", apply, { once: true });
}

/**
 * Size a prize icon to its plate: sprites by a WHOLE multiple (12x at most),
 * paintings to fill. Never waits longer than `cap` for the file.
 */
export async function fitPrize(img, src, max, cap = 1200) {
  img.onerror = () => { img.style.visibility = "hidden"; };   // an empty plate, not a broken-image mark
  img.src = src;
  try {
    await Promise.race([img.decode(), new Promise((r) => setTimeout(r, cap))]);
  } catch {}
  const fit = () => {
    const m = Math.max(img.naturalWidth, img.naturalHeight);
    const px = m > 0 && m < 256;
    const k = px ? Math.min(12, Math.max(1, Math.floor(max / m))) : m ? max / m : 0;
    img.classList.toggle("is-pixel", px);
    img.style.width = `${k ? img.naturalWidth * k : max}px`;
    img.style.height = `${k ? img.naturalHeight * k : max}px`;
  };
  fit();
  if (!img.naturalWidth) img.addEventListener("load", fit, { once: true });
}

// ── stylesheet ──────────────────────────────────────────────────────────────

const CSS = `
/* Above everything, not merely above the gacha UI. The reveal is a full-screen
   cinematic, and the module parks its own button roots at z-index 81 and 83
   while the GM Screen sits at 99 — at the old 80 all three punched through. */
#${FX_ROOT_ID} {
  position: fixed; inset: 0; z-index: 200;
  overflow: hidden; user-select: none;
  /* Opaque, not a scrim: the reveal takes the whole screen. */
  background: #14111f;
  --t: #8b86a8;   /* the tier colour; grey until the first shake */
  opacity: 0; transition: opacity 320ms ease-out;
}
#${FX_ROOT_ID}.is-on { opacity: 1; }
#${FX_ROOT_ID} * { box-sizing: border-box; }
#${FX_ROOT_ID} img { border: 0 !important; outline: 0 !important; background: transparent; max-width: none; }

/* Full-window layers: they fill whatever shape the window is. */
.gfx-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 0; }
.gfx-tint { position: absolute; inset: 0; z-index: 1; opacity: 0; transition: opacity .3s;
  background: radial-gradient(ellipse 60% 70% at 50% 60%, var(--t), transparent 72%); }
.gfx-vig { position: absolute; inset: 0; z-index: 2; opacity: .45; transition: opacity .4s;
  background: radial-gradient(ellipse at 50% 56%, transparent 26%, #05040a 88%); }
.gfx-white { position: absolute; inset: 0; z-index: 10; opacity: 0; pointer-events: none; }

/* The 1920 x 1080 stage everything else is laid out on, scaled to fit. */
.gfx-view { position: absolute; left: 50%; top: 50%; width: 1920px; height: 1080px; z-index: 3;
  transform: translate(-50%, -50%) scale(var(--fit, 1)); font-family: Signika, sans-serif; }
.gfx-cam { position: absolute; inset: 0; transform-origin: 960px 640px; }
.gfx-sparks { position: absolute; inset: 0; width: 1920px; height: 1080px; pointer-events: none; z-index: 9; }
.gfx-sparks.is-behind { z-index: 7; }   /* never over the prize icon */
.gfx-clips { position: absolute; left: 0; top: -${CLIP_TOP}px; width: 1920px; height: ${1080 + CLIP_TOP}px; pointer-events: none; }

/* ── skip ─────────────────────────────────────────────────────────────── */
/* width:auto is NOT redundant. Foundry ships a bare button rule setting width
   to 100%; the theme neutralises it for #gacha-ui and #gacha-panel, and this
   root is neither, so the Skip button rendered as a full-width bar. */
.gfx-skip {
  position: absolute; top: 18px; left: 18px; z-index: 20; cursor: pointer;
  width: auto; padding: 7px 20px; border-radius: 6px;
  font-family: 'Lucida Console','Courier New',monospace;
  font-size: 12px; letter-spacing: 2px; text-transform: uppercase;
  background: linear-gradient(180deg, #f7f0df, #e6dabd);
  border: 2px solid #8a6c45; color: #3b2a17;
  box-shadow: 0 6px 16px -8px rgba(0,0,0,.7);
  transition: background .12s, transform .12s;
}
.gfx-skip:hover { background: #fffaec; transform: translateY(-1px); }

/* ── intro: chest ─────────────────────────────────────────────────────── */
.gfx-shadow { position: absolute; left: 960px; top: 728px; width: 330px; height: 56px; margin: -28px 0 0 -165px;
  border-radius: 50%; background: radial-gradient(ellipse, rgba(0,0,0,.6), transparent 70%); }
.gfx-chbox { position: absolute; left: 960px; top: 740px; width: 0; height: 0; z-index: 2; }
.gfx-ch { position: absolute; left: 0; top: 0; width: 104px; height: 91px; transform-origin: 0 0; }
.gfx-ch img, .gfx-ch svg { position: absolute; inset: 0; width: 104px; height: 91px; }
.gfx-ch img { image-rendering: pixelated; }
.gfx-ch svg { overflow: visible; }
.gfx-ch .gfx-base { clip-path: polygon(0 42px, 12.5px 51.5px, 60px 71.5px, 93.5px 53px, 104px 44px, 104px 91px, 0 91px); }
.gfx-ch .gfx-lid { clip-path: polygon(0 0, 104px 0, 104px 44px, 93.5px 53px, 60px 71.5px, 12.5px 51.5px, 0 42px); transform-origin: 93px 52px; }
/* Breathing, only while the engine's answer is late. */
@keyframes gfx-idle { 0%,100% { transform: none; } 50% { transform: translateY(-5px) scale(1.012); } }
.gfx-chbox.is-idle { animation: gfx-idle 2.4s ease-in-out infinite; }

/* ── reveal ───────────────────────────────────────────────────────────── */
.gfx-reveal { position: absolute; inset: 0; z-index: 8; }
.gfx-rays { position: absolute; left: 960px; top: 430px; width: 2600px; height: 2600px; margin: -1300px 0 0 -1300px; opacity: 0; pointer-events: none;
  background: repeating-conic-gradient(from 0deg, var(--t) 0 4deg, transparent 4deg 15deg);
  -webkit-mask-image: radial-gradient(circle closest-side, #000 10%, rgba(0,0,0,.5) 40%, transparent 80%);
  mask-image: radial-gradient(circle closest-side, #000 10%, rgba(0,0,0,.5) 40%, transparent 80%); }
.gfx-plate { position: absolute; left: 760px; top: 230px; width: 400px; height: 400px; border-radius: 26px; display: grid; place-items: center; z-index: 3; }
.gfx-tile { position: absolute; inset: 0; border-radius: 26px; opacity: 0;
  background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--t) 55%, #fff 8%), color-mix(in srgb, var(--t) 40%, #0b0913) 70%);
  box-shadow: inset 0 0 0 4px var(--t), inset 0 0 0 7px rgba(255,255,255,.35), 0 0 60px 6px color-mix(in srgb, var(--t) 60%, transparent), 0 18px 40px rgba(0,0,0,.6); }
.gfx-plate img { position: relative; border-radius: 14px; }
.gfx-plate img.is-pixel { image-rendering: pixelated; border-radius: 0; }
.gfx-plate img.is-dark { filter: brightness(0) drop-shadow(0 0 5px rgba(255,255,255,.75)); }
.gfx-ribbon { position: absolute; left: 0; right: 0; top: 676px; height: 104px; display: grid; place-items: center; z-index: 8;
  background: linear-gradient(90deg, transparent, rgba(8,6,14,.88) 22%, rgba(8,6,14,.88) 78%, transparent); }
.gfx-ribbon::before, .gfx-ribbon::after { content: ""; position: absolute; left: 12%; right: 12%; height: 3px;
  background: linear-gradient(90deg, transparent, var(--t) 30%, var(--t) 70%, transparent); }
.gfx-ribbon::before { top: 0; }
.gfx-ribbon::after { bottom: 0; }
.gfx-ribbon span { font: italic 800 60px "Trebuchet MS", "Segoe UI", sans-serif; color: #fffdf6; text-shadow: 0 3px 10px #000; white-space: nowrap; }
.gfx-stars { position: absolute; left: 0; right: 0; top: 796px; display: flex; justify-content: center; gap: 14px; z-index: 8;
  font-size: 58px; line-height: 1; color: color-mix(in srgb, var(--t) 78%, #fff); text-shadow: 0 0 18px var(--t), 0 2px 6px #000; }
.gfx-stars i { font-style: normal; opacity: 0; }
.gfx-prize-side { position: absolute; left: 50%; top: 880px; transform: translateX(-50%); z-index: 8; opacity: 0; white-space: nowrap;
  padding: 8px 22px; border-radius: 99px; font-size: 22px; background: rgba(15,10,6,.8); border: 1px solid #e6a015; color: #ffe2a0; }
.gfx-prize-side.is-filler { border-color: #8fc4ff; color: #cfe6ff; }

.gfx-counter {
  position: absolute; right: 22px; bottom: 20px; z-index: 20;
  font-family: 'Lucida Console','Courier New',monospace;
  font-size: 13px; letter-spacing: 3px; color: rgba(255,248,225,.62);
}

/* ── summary ──────────────────────────────────────────────────────────── */
.gfx-dusk { position: absolute; inset: 0; z-index: 11; background: radial-gradient(ellipse at 50% 50%, rgba(20,17,31,.25), rgba(10,8,18,.75)); }
.gfx-view.is-summary { z-index: 12; }
.gfx-summary { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 34px; padding-top: 70px; }
.gfx-summary-title { position: absolute; top: 84px; max-width: 80%; text-align: center; line-height: 1.5;
  font-size: 40px; font-weight: 600; letter-spacing: 6px; text-transform: uppercase; color: #f7ecd2; text-shadow: 0 2px 12px #000; }
.gfx-summary-grid { display: grid; grid-template-columns: repeat(5, 206px); gap: 20px; }
.gfx-summary-grid.is-few { display: flex; }
.gfx-card { position: relative; width: 206px; padding: 18px 10px 16px; border-radius: 14px; text-align: center; overflow: hidden; opacity: 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--t) 34%, #1b1726), #16121f 75%); border: 2px solid var(--t); box-shadow: 0 0 26px -6px var(--t); }
.gfx-card img { width: 128px; height: 128px; object-fit: contain; display: block; margin: 0 auto 10px; }
.gfx-card img.is-pixel { image-rendering: pixelated; }
.gfx-card-name { font-size: 17px; line-height: 1.25; color: #f2eee2; min-height: 42px; display: grid; place-items: center; }
.gfx-card-stars { margin: 6px 0 0; font-size: 21px; letter-spacing: 2px; color: color-mix(in srgb, var(--t) 78%, #fff); }
.gfx-card.is-hi::after { content: ""; position: absolute; inset: -40% -60%; transform: translateX(-60%); pointer-events: none;
  background: linear-gradient(105deg, transparent 44%, rgba(255,255,255,.6) 50%, transparent 56%);
  animation: gfx-sweep 2.6s var(--d, 1s) ease-in-out infinite; }
.gfx-card.is-five { box-shadow: 0 0 54px 2px var(--t), inset 0 0 40px -8px var(--t); }
@keyframes gfx-sweep { 0% { transform: translateX(-60%); } 38%, 100% { transform: translateX(60%); } }
.gfx-anykey { font: 18px "Lucida Console", monospace; letter-spacing: 6px; text-transform: uppercase; color: #f3e6c0; }
@keyframes gfx-anykey-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes gfx-pop { from { opacity: 0; transform: translateY(16px) scale(.86); } to { opacity: 1; transform: none; } }

/* ── Walk-up access additions (2026-11-23) ─────────────────────────────────
   Whose wish this is, and the watchers' cheer / groan badges. */
/* Watchers may be on any map now: its overhead UI (camp buttons sit at
   z 99998) must not float over the reveal. */
${MAP_OVERLAY_LAYERS.map((s) => `body:has(#gacha-fx) ${s}`).join(", ")} { visibility: hidden !important; }

/* Top-centre: top-left belongs to Skip. */
.gfx-byline {
  position: absolute; left: 50%; top: calc(22px * min(1, var(--fit, 1))); z-index: 15; /* scales with the stage: in a small window it sat on the summary title */ transform: translateX(-50%) scale(min(1, var(--fit, 1))); transform-origin: 50% 0; pointer-events: none;
  white-space: nowrap;
  display: flex; align-items: center; gap: 10px;
  padding: 5px 16px 5px 5px; border-radius: 999px;
  background: rgba(15,10,6,.6); border: 1px solid rgba(201,164,74,.55);
  font: 17px Signika, "Segoe UI", sans-serif; color: #f4e8c0;
  animation: gfx-anykey-in 400ms ease-out both;
}
.gfx-byline img { width: 38px; height: 38px; border-radius: 50%; object-fit: cover;
  object-position: 50% 12%; border: 2px solid #c9a44a; background: #fff; }
/* Above the reveal (8) and the summary (12): the buttons must take real clicks. */
.gfx-cheers { position: absolute; left: 26px; bottom: 26px; z-index: 22; pointer-events: none;
  display: flex; flex-direction: column-reverse; gap: 10px; }
.gfx-cheer { display: flex; align-items: center; gap: 8px; padding: 5px 14px 5px 5px;
  border-radius: 999px; background: rgba(15,10,6,.78); border: 2px solid var(--sc, #f2c35a);
  font: 22px Signika, sans-serif; color: var(--sc, #f2c35a);
  animation: gfx-cheer-life 2600ms ease-out both; }
.gfx-cheer img { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; object-position: 50% 12%; }
@keyframes gfx-cheer-life {
  0% { opacity: 0; transform: translateY(20px) scale(.8); } 12% { opacity: 1; transform: none; }
  80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-16px); } }
/* Above the "n / 10" counter in the bottom-right corner. */
.gfx-react { position: absolute; right: 26px; bottom: 64px; z-index: 22; display: flex; gap: 10px; }
.gfx-react button { width: 56px !important; height: 56px; border-radius: 50%; cursor: pointer;
  border: 2px solid #c9a44a; background: rgba(15,10,6,.8); color: #ffd56a; font-size: 24px;
  display: flex; align-items: center; justify-content: center; padding: 0; }
.gfx-react button.is-groan { color: #8fc4ff; border-color: #6aa0dd; }
.gfx-react button:hover { filter: brightness(1.25); transform: translateY(-2px); }

@media (prefers-reduced-motion: reduce) {
  .gfx-card.is-hi::after, .gfx-chbox.is-idle { animation: none; }
}
`;

export function ensureFxStyle() {
  // The reveal can run for a spectator who never opened a panel, so it cannot
  // assume the theme tokens are already installed.
  ensureTheme();
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}
