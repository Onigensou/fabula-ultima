// ============================================================================
// Oath of Servitude: the show's PICTURES. WP3 = the DETAIL pass for 0-7.8 s; 7.8 s on is still the WP2 placeholder.
//
// One screen-space container over the canvas; every frame the show hands it the state (nidhogg-oath.js oathState)
// and a geometry snapshot in SCREEN px (where the dragon, the heroes and the Crystal's soul are DRAWN this frame, so
// the pictures sit on the 3D-drawn bodies too). Everything made here is destroyed in drop() (idempotent).
//
//   fragments  0.5-3.4  look-alike Soul Fragments: the owner's sprite with the fragment tint + lift (soul-fx-runtime
//                       liftMatrix), soul-green aura, rising out of a floor ring inside a short column of light
//   roar       3.0-4.3  four waves out of his mouth, circular to the camera (screen space; the return's roar rings)
//   orbs       3.0-4.8  ORBS OF SOUL FIRE: a short loop baked ONCE from the Crystal's soul-ball-fire painter (pixel art,
//                       played as a sprite, flames turned to trail), hot white-green core, halo, flame tail, embers;
//                       collapse, hang + bow-draw, shoot off one after another
//   whip       4.8-5.2  smear streaks over the scene while the speed field comes up (opaque from 5.17)
//   speed      5.2-7.0  the speed field (the motion sketch rev 4, tools/handoffs/oath-storyboard/motion-src.js frameDash):
//                       side view (VP far left, 5 ray layers interleaved with 4 orbs at 4 depths) swinging to a chase
//                       view (VP slides onto the party, chase rays), the party shot (ONE snapshot of the real view under
//                       the field) growing out of the VP and resolving onto the real framing at 7.0; 1-3 px shake
//   hits       7.0-7.8  hit frame (screen darkened, white-green spiked burst, the hero as a solid dark-green
//                       silhouette), then a soul-green flash spreading from the chest + a floor ring
//   dizzy      7.8-10.4 + eyes 15.4-17.9: oath-dizzy-filter.js on the stage (sway, ghosts, split, drain, blur, eyelids)
//   bodies   10.4-31.6 (WP5) each hero a SOUL FLAME: the fragment fire recipe (fieldSil + makeSoulFlame, the body's
//                       fragment-coloured pixels between its back and front rows) baked ONCE into a 2 s loop atlas per
//                       hero during the black under a per-frame budget, played as one NEAREST sprite on the drawn body
//   particle (2026-12-12) with the particle fragment fire on (wantsParticle "fragments"): the summoned fragments and the
//                       bodies burn with a real fragment's PARTICLE fire instead (oath-fragment-fire.js: one loop per hero,
//                       baked in the Worker ahead); a loop not ready when needed: the bodies keep the old flame above, a
//                       summon its fireless look (logged)
//   chains   15.4-31.6 (WP5) four heavy chains of light (link sprites along a WORLD path chest -> the Crystal's core:
//                       leaves every chest up-left at one common angle that clears the heroes to that side, two gentle
//                       same-phase bends, ends fanned at the core); pulses (knot + tail) run up them out of step; the
//                       followed one is the camera's target (paths[] are read by the show's camera)
// ============================================================================

import { OATH_T, OATH_HITS, OATH_FOLLOW, OATH_HITSTOP, oathState, FRAG_SWAP_COL } from "./nidhogg-oath.js";
import { liftMatrix, FRAGMENT_LOOK, fieldSil, fragmentFireLoop } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import { placeSil, makeSoulFlame, FLAME_LOOP } from "../conflict-event/soul-fx/soul-fx-lib.js";
import { makeSoulBallFire } from "./soul-ball-fire.js";
import { createFrame, clearFrame, painterFor, composite } from "../battle-director/pixel-entrance/pixelfx/core/index.js";
import { DizzyFilter, dizzyParams, dizzyProgram } from "./oath-dizzy-filter.js";
import { makeProgramAhead } from "../shared/gpu-warm.js";
import { OathDash, DASH_SHOW, cardWarmStage } from "./oath-dash.js";
const FRAG_HOLD_COL = 0.6, FRAG_HOLD_UNTIL = 4.5;   // (oath-lag-fix) look-alike held at this collapse until the first dash frame / give-up time
const DASH_PRECONF = 0.3;                           // (oath-lag-fix) s before 3.0 the dash is fitted
import { OathFireView, oathFireLoop, oathFireWhy, oathWantsParticle } from "./oath-fragment-fire.js";
const DZ_T = { blurFrom: OATH_T.blurFrom, dizzy: OATH_T.dizzy, split: OATH_T.colorSplitFrom, eyes: [OATH_T.lidsOpen[0][0], OATH_T.leanDecay[1]] };

const SOUL = 0xa6ff9c, SOUL_DEEP = 0x2bd96b, WHITE_GREEN = 0xe8ffe8, HOT = 0xf6fff0, RAY_G = 0x6eeb8c, SIL = 0x0b3a1b;
/** The roar's rings' own colours (return-stage.js RING_C: #dcffd2 strong, #5dff6e its light). */
const RING_HOT = 0xdcffd2, RING_GLOW = 0x5dff6e;
/**
 * oath-beat-roar: the roar's waves. n waves `every` s apart from `at`, each `life` s (the last gone at 4.3, as the orbs
 * shoot), born at `face` x his drawn height round his mouth, reaching `reach` x the screen width; y squashed (the return's 0.82).
 */
export const ROAR_WAVES = Object.freeze({ at: 3.0, n: 4, every: 0.25, life: 0.55, face: 0.08, reach: 0.62, squash: 0.82 });
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);
const eio = (t, a, b) => ease(prog(t, a, b));
const lerp = (a, b, k) => a + (b - a) * k;
const ADD = () => PIXI.BLEND_MODES.ADD;
const CMF = () => PIXI.ColorMatrixFilter ?? PIXI.filters?.ColorMatrixFilter;
/**
 * (oath-hit-backdrop) A sprite in the primary group just over the backdrop (the 3D camera's drawn backdrop and the arena
 * void, both at bg.sort + 1, included) and under every token: what stands in for the arena behind the heroes.
 */
function backdropPlate(name, tex = PIXI.Texture.WHITE) {
  const prim = canvas?.primary;
  if (!prim) return null;
  const d = new PIXI.Sprite(tex), bg = prim.background;
  d.name = name; d.eventMode = "none";
  d.elevation = bg?.elevation ?? -Infinity; d.sortLayer = bg?.sortLayer ?? 0; d.sort = (bg?.sort || 0) + 2; d.zIndex = bg?.zIndex ?? 0;
  prim.addChild(d); prim.sortDirty = true;
  return d;
}
/** Screen px -> canvas px (the stage's current pan; the stage's position is the screen's middle). */
function screenToCanvas(X, Y) {
  const st = canvas.stage, scr = canvas.app.renderer.screen, k = st.scale.x || 1;
  return { x: st.pivot.x + (X - scr.width / 2) / k, y: st.pivot.y + (Y - scr.height / 2) / k, k };
}
function dropPlate(d, tex = false) {
  if (!d) return;
  try { d.parent?.removeChild(d); d.destroy({ texture: tex, baseTexture: tex }); } catch { /* gone */ }
}

/** Seeded 0..1 sequence (the sketch's h.rnd). */
function rnd(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/* ── the sketch's numbers (1280 x 720 sketch px; scaled to the screen) ── */
const SK_W = 1280, SK_H = 720;
const VX = -300, VY = 290;                 // the side view's vanishing point (far left)
const HF = 0.055;                          // hit frame length (s)
const REMNANT = 0.16;                      // the orb's head held on the chest after its hit (fix pass 1: the stop's bend)
const ENTRY = OATH_T.entryLen;             // the entry flash after it
/** Hit-stop at the first strike: the motion clock stands still 7.0-7.06 (the later hits are already shifted by it). */
const tOf = (t) => (t < 7.0 ? t : t < 7.0 + OATH_HITSTOP ? 7.0 : t - OATH_HITSTOP);
const HIT_TT = OATH_HITS.map((h, i) => (i ? h - OATH_HITSTOP : h));   // hit times on the motion clock
const RAYS = [
  { n: 60, seed: 100, a: 0.22, w: 0.8, spread: 0.7, lo: 500, hi: 1700, sp: 0.5 }, { n: 30, seed: 200, a: 0.4, w: 2.5, spread: 0.7, lo: 400, hi: 1600, sp: 0.8 },
  { n: 20, seed: 300, a: 0.4, w: 4, spread: 0.7, lo: 500, hi: 1600, sp: 1.1 }, { n: 8, seed: 400, a: 0.3, w: 6, spread: 0.7, lo: 600, hi: 1600, sp: 1.5 },
  { n: 6, seed: 500, a: 0.26, w: 11, spread: 0.45, lo: 700, hi: 1700, sp: 2.0 },
].map((c) => { const r = rnd(c.seed); c.list = Array.from({ length: c.n }, () => ({ u: r(), ang: (r() - 0.5) * c.spread, len: 150 + r() * 600, white: r() < 0.2, am: 0.3 + 0.7 * r(), wr: r(), wr2: 0.5 + r() })); return c; });
const CHR = Array.from({ length: 110 }, (_, i) => { const r = rnd(900 + i); return { u: r(), ang: r() * 6.283, am: 0.3 + 0.7 * r(), white: r() < 0.25, wr: 0.5 + r(), sp: 0.8 + r() * 0.8 }; });
/** Side-view orbs: far (small, crisp) -> near (large, soft). Orb i strikes hero i (Zarg, the nearest hero, gets the near one). */
const ORBS = [{ x: 1000, y: 338, r: 24, tl: 240, a: 0.9 }, { x: 450, y: 395, r: 46, tl: 330, a: 0.9 }, { x: 820, y: 475, r: 68, tl: 420, a: 1 }, { x: 1170, y: 625, r: 100, tl: 560, a: 1 }];
const WHIP = Array.from({ length: 30 }, (_, i) => { const r = rnd(70 + i); return { y: r(), len: 0.25 + 0.7 * r(), w: r() < 0.3 ? 10 + 22 * r() : 1.5 + 3 * r(), ph: r(), sp: 1.6 + 1.4 * r(), white: r() < 0.3, a: 0.35 + 0.5 * r() }; });

/* ── textures (made once per show) ─────────────────────────────────────── */

/** A white canvas whose alpha is f(u, v), u/v 0..1 across it. */
function alphaTex(w, h, f) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), id = g.createImageData(w, h), d = id.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4; d[j] = d[j + 1] = d[j + 2] = 255; d[j + 3] = Math.round(255 * clamp(f((x + 0.5) / w, (y + 0.5) / h)));
  }
  g.putImageData(id, 0, 0);
  return c;
}
const gauss = (v, s) => Math.exp(-(((v - 0.5) / s) ** 2));
// (WP6) The canvases are drawn ONCE per page (made ahead by prepareOathFx while the battle is on, else on the first
// show's first frame: ~6 ms); every show wraps them in its own textures (destroyed with the show; a canvas outlives its
// texture), so the pixels are the same canvases' either way.
let _canvases = null;
function texCanvases() {
  if (_canvases) return _canvases;
  const T = {};
  T.glow = alphaTex(128, 128, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5) * 2; return r >= 1 ? 0 : Math.pow(1 - r, 1.8) * 0.9 + (r < 0.25 ? 0.1 * (1 - r / 0.25) : 0); });
  // tail: dim at the left (the tail end), bright at the right (the head), soft across
  T.streak = alphaTex(256, 32, (u, v) => Math.pow(u, 1.5) * (u > 0.92 ? 1 - ((u - 0.92) / 0.08) ** 2 : 1) * gauss(v, 0.22));
  // ray: even along its length with soft ends, soft across
  T.bar = alphaTex(128, 16, (u, v) => Math.min(1, u / 0.12, (1 - u) / 0.12) * gauss(v, 0.24));
  // column of light: bright at the floor (bottom), fading up; soft across
  T.beam = alphaTex(64, 256, (u, v) => gauss(u, 0.2) * Math.pow(v, 1.4) * Math.min(1, (1 - v) / 0.04));
  // a disc with a flat middle and a soft rim (masks)
  T.disc = alphaTex(128, 128, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5) * 2; return r < 0.6 ? 1 : r >= 1 ? 0 : 1 - ease((r - 0.6) / 0.4); });
  // vignette: clear middle, dark corners
  T.vignette = alphaTex(128, 72, (u, v) => clamp((Math.hypot((u - 0.5) * 1.2, v - 0.5) * 2 - 0.55) / 0.75) ** 1.5);
  // the field's sky-to-floor wash
  T.wash = alphaTex(4, 128, (u, v) => (v < 0.5 ? lerp(0.9, 0.5, v / 0.5) : lerp(0.5, 0.62, (v - 0.5) / 0.5)));
  // hit burst: a white-green core and radial spikes (coloured: drawn with canvas 2D)
  {
    const S = 384, c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d"), m = S / 2, gr = g.createRadialGradient(m, m, 0, m, m, m * 0.62);
    gr.addColorStop(0, "rgba(255,255,245,1)"); gr.addColorStop(0.45, "rgba(170,255,190,0.8)"); gr.addColorStop(1, "rgba(60,220,110,0)");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const r = rnd(61);
    g.globalCompositeOperation = "lighter";
    for (let s = 0; s < 16; s++) {
      const an = r() * 6.283, L = m * (0.55 + 0.45 * r()), w = 0.05 + 0.05 * r();
      g.fillStyle = `rgba(240,255,240,${0.75 + 0.25 * r()})`;
      g.beginPath(); g.moveTo(m + Math.cos(an - w) * m * 0.07, m + Math.sin(an - w) * m * 0.07); g.lineTo(m + Math.cos(an) * L, m + Math.sin(an) * L); g.lineTo(m + Math.cos(an + w) * m * 0.07, m + Math.sin(an + w) * m * 0.07); g.fill();
    }
    T.burst = c;
  }
  // chain links (WP5), coloured: a face-on oval ring and an edge-on bar, soul green with a white-green core line
  const link = (w, h, face) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"), r = face ? h * 0.36 : h * 0.22, x0 = w * 0.12, x1 = w * 0.88, y = h / 2;
    const path = () => { g.beginPath(); g.moveTo(x0 + r, y - r); g.lineTo(x1 - r, y - r); g.arc(x1 - r, y, r, -Math.PI / 2, Math.PI / 2); g.lineTo(x0 + r, y + r); g.arc(x0 + r, y, r, Math.PI / 2, Math.PI * 1.5); g.closePath(); };
    g.shadowColor = "rgba(60,230,110,0.9)"; g.shadowBlur = h * 0.18;
    g.lineJoin = "round"; g.strokeStyle = "rgba(70,215,110,0.95)"; g.lineWidth = face ? h * 0.2 : h * 0.3; path(); g.stroke();
    if (!face) { g.fillStyle = "rgba(70,215,110,0.9)"; g.fill(); }
    g.shadowBlur = 0; g.strokeStyle = "rgba(235,255,235,1)"; g.lineWidth = face ? h * 0.07 : h * 0.1; path(); g.stroke();
    return c;
  };
  T.linkFace = link(96, 48, true);
  T.linkEdge = link(96, 32, false);
  // flame puffs (fix pass 1): three 8x8 pixel blobs in stepped greys (hot core 255, body 205, rim 150, 1 px outline 90),
  // tinted down the soul ramp by age; NEAREST for crisp pixel orbs, LINEAR (drawn ADD) for the big soft ones
  {
    const P = 8, c = document.createElement("canvas"); c.width = P * 3; c.height = P;
    const g = c.getContext("2d"), id = g.createImageData(P * 3, P), d = id.data;
    const lobes = [[[4, 4.2, 3.4]], [[3.6, 4.6, 2.9], [5, 3.4, 2.4]], [[4.4, 4.6, 3], [3.2, 3.2, 2.3]]];
    for (let v = 0; v < 3; v++) for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
      let f = 0;
      for (const [cx, cy, r] of lobes[v]) f = Math.max(f, 1 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r);
      if (f <= 0) continue;
      const val = f > 0.62 ? 255 : f > 0.36 ? 205 : f > 0.16 ? 150 : 90, j = (y * P * 3 + v * P + x) * 4;
      d[j] = d[j + 1] = d[j + 2] = val; d[j + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    T.puffs = c;
  }
  return (_canvases = T);
}
/** The show's textures, over the page's canvases (texCanvases). (Exported for the Zero Trigger tick, zero-tick-show.js.) */
export function makeTextures() {
  const C = texCanvases(), T = {};
  for (const k of ["glow", "streak", "bar", "beam", "disc", "vignette", "wash", "burst", "linkFace", "linkEdge"]) T[k] = new PIXI.Texture(new PIXI.BaseTexture(C[k], { resolution: 1 }));   // = Texture.from(canvas) (resolution 1), minus the cache: two shows never share one
  {
    const P = 8, c = C.puffs;
    const bn = new PIXI.BaseTexture(c, { scaleMode: PIXI.SCALE_MODES.NEAREST }), bl = new PIXI.BaseTexture(c, { scaleMode: PIXI.SCALE_MODES.LINEAR });
    for (let v = 0; v < 3; v++) { T["puffN" + v] = new PIXI.Texture(bn, new PIXI.Rectangle(v * P, 0, P, P)); T["puffL" + v] = new PIXI.Texture(bl, new PIXI.Rectangle(v * P, 0, P, P)); }
  }
  return T;
}

/* ── WP6: GPU programs compiled ahead (the show's first frame was 150-170 ms) ── */

// renderer -> { kind -> record }: a program compiled once per renderer (PIXI caches it per GL context), so a show after
// the first, or a show prepared while its battle was on (nidhogg-oath-show.js prepareNidhoggOath), links nothing.
const _warm = new WeakMap();
/** Render `c` once into a 4 px texture (its programs compile), then drop it. -> { ms, err } (ms: the render, i.e. the compile). */
function renderOnce(c) {
  const r = canvas.app.renderer, w = { ms: null, err: null };
  let rt = null;
  try {
    rt = PIXI.RenderTexture.create({ width: 4, height: 4 });
    const a = performance.now(); r.render(c, { renderTexture: rt }); w.ms = +(performance.now() - a).toFixed(2);
  } catch (e) { w.err = String(e?.message ?? e); }
  try { rt?.destroy(true); } catch { /* gone */ }
  return w;
}
/** Kind "dizzy": a throwaway DizzyFilter rendered once (PIXI caches the program, so the show's real one links nothing). */
function warmOnce(kind, make) {
  const r = canvas?.app?.renderer;
  if (!r) return { ms: null, err: "no renderer" };
  let m = _warm.get(r);
  if (!m) _warm.set(r, (m = {}));
  if (m[kind]) return { ...m[kind], ahead: true };
  const t0 = performance.now();
  const w = make();
  w.totalMs = +(performance.now() - t0).toFixed(2);
  if (!w.err) m[kind] = w;
  return w;
}
export function warmDizzyProgram() {
  return warmOnce("dizzy", () => {
    let c = null, w = null;
    try {
      c = new PIXI.Container(); const sp = new PIXI.Sprite(PIXI.Texture.WHITE); sp.width = sp.height = 4; c.addChild(sp);
      const f = new DizzyFilter(c), scr = canvas.app.renderer.screen;
      f.set(dizzyParams(DZ_T.blurFrom + 0.01, { lid: 0 }, scr.width, scr.height, DZ_T));
      w = renderOnce(c);
      c.filters = null;
    } catch (e) { w = { ms: null, err: String(e?.message ?? e) }; }
    try { c?.destroy({ children: true }); } catch { /* gone */ }
    return w;
  });
}
/** The dash cards' mesh program (first drawn at 4.49). */
export function warmCardProgram() {
  return warmOnce("card", () => { const k = cardWarmStage(); const w = renderOnce(k.stage); k.destroy(); return w; });
}
/** A sprite mask (the hit flashes' disc masks, first used at hit 1, 7.0): PIXI's SpriteMaskFilter program. */
export function warmMaskProgram() {
  return warmOnce("mask", () => {
    const c = new PIXI.Container(), s = new PIXI.Sprite(PIXI.Texture.WHITE), m = new PIXI.Sprite(PIXI.Texture.WHITE);
    s.width = s.height = m.width = m.height = 4; c.addChild(s, m); s.mask = m;
    const w = renderOnce(c);
    s.mask = null;
    try { c.destroy({ children: true }); } catch { /* gone */ }
    return w;
  });
}
/**
 * (WP6) The show's first-frame work as tasks, each small enough for one idle moment while the battle is on
 * (nidhogg-oath-show.js prepareNidhoggOath): the texture canvases (~6 ms), then the programs the show would compile on
 * its own frames: the dizzy filter (~100 ms, was frame 1), the dash cards (~10 ms, was 4.51), the flash masks (~9 ms,
 * was 7.07). Each is idempotent; a show that starts before they are done makes the rest itself, as before.
 */
export function oathFxPrepTasks() {
  return [["canvases", () => { texCanvases(); }], ["mask", () => warmMaskProgram()], ["card", () => warmCardProgram()], ["dizzy-gpu", () => makeDizzyAhead()], ["dizzy", () => warmDizzyProgram()]];
}
/**
 * (oath-perf-b2) The dizzy program made OFF this thread (shared/gpu-warm.js makeProgramAhead: compile + link polled
 * with KHR_parallel_shader_compile, then handed to PIXI's own generateProgram, so its first use makes nothing). As a
 * render task it was one 83-97 ms frame during the battle (Staging r2/r3), however idle the moment. The "dizzy" task
 * after it then only renders (~2 ms on a bare page). No extension or any failure: nothing installed, the "dizzy" task
 * makes it as before. -> Promise (the prepare waits for it before the next task) | null; recorded as "dizzyGpu".
 */
export function makeDizzyAhead() {
  const r = canvas?.app?.renderer;
  if (!r) return null;
  let m = _warm.get(r);
  if (!m) _warm.set(r, (m = {}));
  if (m.dizzyGpu || m.dizzy) return null;
  let prog = null;
  try { prog = dizzyProgram(); } catch (e) { m.dizzyGpu = { ok: false, why: String(e?.message ?? e) }; return null; }
  return makeProgramAhead(prog, { renderer: r }).then((w) => { m.dizzyGpu = w; return w; });
}
/** Rigs: what is warm on this renderer ({ kind: record }) and whether the canvases are drawn. */
export function oathFxWarmStatus() {
  const r = canvas?.app?.renderer;
  return { canvases: !!_canvases, ...(r ? _warm.get(r) ?? {} : {}) };
}

/* ── WP5: the soul-flame bodies ─────────────────────────────────────────── */

const BODY_N = 30, BODY_HZ = BODY_N / FLAME_LOOP;   // 30 frames over the flame's 2 s loop (15 Hz, pixel-art rate)
/**
 * One hero burning as a Soul Fragment does: its silhouette (fieldSil, fragment colours) inside makeSoulFlame's back and
 * front rows, baked ONCE into an atlas of BODY_N frames (one frame per bake() call while there is budget), then one
 * NEAREST texture. Placed every frame by fractions of the drawn mesh rect measured at the capture.
 */
class BodyFire {
  constructor(token, i) { this.token = token; this.idx = i; this.state = "new"; this.i = 0; this.frames = null; this.ms = 0; }
  /** The silhouette at the rest density (a fragment's pixel size) and where it sits in the drawn rect. */
  capture(rect, wt, k, D0) {
    const t0 = performance.now(), tok = this.token;
    try {
      if (!tok || tok.destroyed || !rect || !(D0 > 0)) throw new Error("no token");
      const m = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(tok)?.m ?? 1;
      const S0 = fieldSil(tok, D0 / m, true);
      if (!S0 || !(S0.w > 0) || !(S0.h > 0) || !S0.pixels) throw new Error("no silhouette");
      const f = m / D0, tl = wt.apply(new PIXI.Point(S0.x * f, S0.y * f));
      this.fr = { x: (tl.x - rect.x) / rect.w, y: (tl.y - rect.y) / rect.h, w: (S0.w * f * k) / rect.w, h: (S0.h * f * k) / rect.h };
      const S = (this.S = placeSil(S0, 0, 0));
      this.flame = makeSoulFlame(S, { gpuGlow: true, seed: 4 + this.idx, smoke: false });   // (no grey smoke on the void's black)
      const e = this.flame.extent;
      this.ox = e.x0; this.oy = e.y0; this.w = e.x1 - e.x0; this.h = e.y1 - e.y0;
      this.cols = Math.max(1, Math.min(BODY_N, Math.floor(4096 / this.w)));
      if (Math.ceil(BODY_N / this.cols) * this.h > 4096) throw new Error("too large");
      this.frame = createFrame(this.w, this.h, this.ox, this.oy);
      this.canvas = document.createElement("canvas"); this.canvas.width = this.cols * this.w; this.canvas.height = Math.ceil(BODY_N / this.cols) * this.h;
      this.ctx = this.canvas.getContext("2d"); this.img = this.ctx.createImageData(this.w, this.h);
      this.state = "bake";
    } catch (e) { this.state = "fail"; this.err = String(e?.message ?? e); }
    this.ms += performance.now() - t0;
    return this.state === "bake";
  }
  bake(budgetMs) {
    if (this.state !== "bake") return this.state === "done";
    const t0 = performance.now(), f = this.frame, S = this.S, zero = () => 0;
    do {
      clearFrame(f);
      const p = painterFor(f), tt = (this.i / BODY_N) * FLAME_LOOP;
      this.flame.drawBack(p, tt, zero, 1, 0);
      // the body: its fragment-coloured pixels between the rows (where the fragment runtime shows its tinted mesh)
      for (let y = 0; y < S.h; y++) { const row = (y - this.oy) * this.w - this.ox; for (let x = 0; x < S.w; x++) { const q = y * S.w + x; if (S.mask[q]) f.color[row + x] = S.pixels[q]; } }
      this.flame.draw(p, tt, zero, 1, 0, 1);
      composite(f, this.img.data, null, 1);
      this.ctx.putImageData(this.img, (this.i % this.cols) * this.w, Math.floor(this.i / this.cols) * this.h);
      this.i++;
    } while (this.i < BODY_N && performance.now() - t0 < budgetMs);
    this.ms += performance.now() - t0;
    if (this.i < BODY_N) return false;
    this.base = new PIXI.BaseTexture(this.canvas, { scaleMode: PIXI.SCALE_MODES.NEAREST });
    this.frames = Array.from({ length: BODY_N }, (_, i) => new PIXI.Texture(this.base, new PIXI.Rectangle((i % this.cols) * this.w, Math.floor(i / this.cols) * this.h, this.w, this.h)));
    this.frame = null; this.img = null; this.ctx = null; this.flame = null;
    this.state = "done";
    return true;
  }
  /** Lay sprite sp on the drawn rect at show second t. */
  place(sp, rect, t) {
    const fr = this.fr, sx = rect.x + fr.x * rect.w, sy = rect.y + fr.y * rect.h, px = (fr.w * rect.w) / this.S.w, py = (fr.h * rect.h) / this.S.h;
    sp.texture = this.frames[(Math.floor(t * BODY_HZ) + this.idx * 7) % BODY_N];
    sp.position.set(sx + this.ox * px, sy + this.oy * py); sp.scale.set(px, py);
  }
  destroy() {
    for (const f of this.frames ?? []) { try { f.destroy(false); } catch { /* gone */ } }
    try { this.base?.destroy(); } catch { /* gone */ }
    this.frames = null; this.base = null; this.canvas = null; this.frame = null; this.flame = null;
  }
}

/* ── WP5: the chains ────────────────────────────────────────────────────── */

/** World px between link centres; the followed pulse is PULSE_H of the screen height at the close-up. */
export const LINK = 30, PULSE_H = 0.2;
/** The others' pulses leave (and arrive) this much later than the followed one (s), by hero index. */
export const PULSE_DELAY = Object.freeze([0.45, 0, 0.9, 1.3]);
/** The camera pulls back from the close-up over ZOOM_OUT (the other chains come into focus with it). */
export const ZOOM_OUT = Object.freeze([24.3, 26.2]);

/**
 * The chains ARCH this high (world px) over the Crystal's core: in this arena the Crystal stands only ~800 world px from
 * the party, so a straight chain would show it at once when the camera eases out; over the arch the followed pulse is
 * far above it when the close-up eases out (ZOOM_OUT) and the Crystal then comes in from the bottom edge.
 */
export const ARCH = 1500;
/** Where the pulse is along its chain (arc-length fraction) for the clock's pulse u: lingers low, dives at the end. */
const PULSE_WARP = 1.55;

/**
 * One chain's path in WORLD px: from the chest a, leaving along dep (unit, up and toward the Crystal), arching ARCH
 * over the core end b and coming down into it from above; a cubic with two gentle same-phase bends (chains never cross).
 * Sampled by arc length: at(u) -> { x, y, ang }; pulseAt(u): the pulse's place for the clock's u.
 */
export function chainPath(a, b, dep, i = 0, dir = 1, fan = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  const h1 = Math.max(0.3 * L, (ARCH + (a.y - b.y)) / Math.max(0.3, Math.abs(dep.y)));
  const B1x = a.x + dep.x * h1, B1y = a.y + dep.y * h1;
  // the last leg comes down into the core from above, on the far side (a wide C, not a hairpin); fan (rad) turns it
  const bd = arriveDir(dir, fan), B2x = b.x + bd.x * ARCH, B2y = b.y + bd.y * ARCH;
  const N = 192, X = new Float64Array(N + 1), Y = new Float64Array(N + 1);
  for (let n = 0; n <= N; n++) {
    const u = n / N, v = 1 - u;
    X[n] = v * v * v * a.x + 3 * v * v * u * B1x + 3 * v * u * u * B2x + u * u * u * b.x;
    Y[n] = v * v * v * a.y + 3 * v * v * u * B1y + 3 * v * u * u * B2y + u * u * u * b.y;
  }
  return bentPath(X, Y, 0.025 * (L + ARCH), 1, i);
}

/**
 * The bends + arc-length sampling shared by both layouts: a lateral offset along the base curve's normal (zero at both
 * ends; one full wave over the first ~30 % of the length, the stretch the close-up tracks), x fade(u) (1 = the arch's
 * own bends all the way; the artery fades them out before the spread so its vessels stay clean curves).
 */
function bentPath(X, Y, amp, fade, i) {
  const N = X.length - 1, cum = new Float64Array(N + 1), OX = new Float64Array(N + 1), OY = new Float64Array(N + 1);
  for (let n = 0; n <= N; n++) {
    const p = Math.max(0, n - 1), q = Math.min(N, n + 1), tx = X[q] - X[p], ty = Y[q] - Y[p], tl = Math.hypot(tx, ty) || 1, u = n / N;
    let o = amp * ease(clamp(u / 0.08)) * ease(clamp((1 - u) / 0.15)) * Math.sin((2 * Math.PI * u) / 0.3 + 0.3);
    if (fade !== 1) o *= fade(u);
    OX[n] = X[n] - (ty / tl) * o; OY[n] = Y[n] + (tx / tl) * o;
  }
  for (let n = 1; n <= N; n++) cum[n] = cum[n - 1] + Math.hypot(OX[n] - OX[n - 1], OY[n] - OY[n - 1]);
  const len = cum[N] || 1;
  /** Point at arc length s (world px) from the chest, with its heading. */
  const atS = (s) => {
    s = clamp(s, 0, len);
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const k = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
    return { x: lerp(OX[lo], OX[hi], k), y: lerp(OY[lo], OY[hi], k), ang: Math.atan2(OY[hi] - OY[lo], OX[hi] - OX[lo]) };
  };
  return { len, i, atS, at: (u) => atS(clamp(u) * len), pulseAt: (u) => atS(clamp(u) ** PULSE_WARP * len) };
}

/** Unit direction from the core back up its chain's last leg: up and to the far side, turned by fan (rad). */
function arriveDir(dir, fan) {
  const l = Math.hypot(0.45, 1), x = (-dir * 0.45) / l, y = -1 / l, c = Math.cos(fan), s = Math.sin(fan);
  return { x: x * c - y * s, y: x * s + y * c };
}

/* ── WP5b: the "artery" layout (chainLayout "artery"; "arch" above stays the default) ─────────────────────────────
 * The Crystal as a heart, the four chains as its great vessels. They leave the chests together along the common
 * departure as in the arch, and as they near the Crystal they SPREAD, each over its own crest (via) into its own entry
 * from its own direction. Nested by rank (0 = inside the bundle, the lowest, nearest the party .. 3 = outside): the
 * inner ones turn down first, so no two cross. All in world px from the Crystal's core, x toward the party side (x dir):
 *   via, head: the crest the chain runs over and its heading there; e: the entry (on the Crystal's face); from: the
 *   direction it comes in from (back up the vessel); lead / reach: the handles leaving the crest / into the entry.
 */
export const ARTERY = Object.freeze([
  { name: "pulm",  via: [500, -720],  head: [-0.75, 0.9], lead: 240, e: [120, -40],   from: [1, -0.15],   reach: 380 },  // fans out lowest, drops on the near side and curves in from the side
  { name: "upper", via: [300, -1000], head: [-0.45, 0.9], lead: 300, e: [55, -200],   from: [0.6, -0.8],  reach: 330 },  // comes in on the diagonal into the upper near face
  { name: "svc",   via: [130, -1110], head: [-0.75, 0.66], lead: 360, e: [-10, -320], from: [-0.05, -1],  reach: 380 },  // drops nearly straight in at the top
  { name: "aorta", via: [-60, -1190], head: [-1, 0.2],    lead: 420, e: [-125, -70],  from: [-1, -0.55],  reach: 480 },  // arches over the top, hooks down in from the far side
]);

/** One artery chain (vessel v of ARTERY) from the chest a into the Crystal whose core is b: same contract as chainPath. */
export function arteryPath(a, b, dep, i = 0, dir = 1, v = 0) {
  const V = ARTERY[clamp(v, 0, 3)], W = (p) => ({ x: b.x + p[0] * dir, y: b.y + p[1] }), U = (p) => { const l = Math.hypot(p[0], p[1]) || 1; return { x: (p[0] / l) * dir, y: p[1] / l }; };
  const H = W(V.via), hd = U(V.head), E = W(V.e), fr = U(V.from), Lh = Math.hypot(H.x - a.x, H.y - a.y) || 1;
  // the run: leaves along dep, comes over its crest along head; the spread: from the crest into the entry
  const segs = [
    [a, { x: a.x + dep.x * 0.45 * Lh, y: a.y + dep.y * 0.45 * Lh }, { x: H.x - hd.x * 0.35 * Lh, y: H.y - hd.y * 0.35 * Lh }, H],
    [H, { x: H.x + hd.x * V.lead, y: H.y + hd.y * V.lead }, { x: E.x + fr.x * V.reach, y: E.y + fr.y * V.reach }, E],
  ];
  const n0 = 128, n1 = 96, X = new Float64Array(n0 + n1 + 1), Y = new Float64Array(n0 + n1 + 1);
  let k = 0;
  for (const [s, [P0, P1, P2, P3]] of segs.entries()) {
    const N = s ? n1 : n0;
    for (let n = s ? 1 : 0; n <= N; n++, k++) {
      const u = n / N, w = 1 - u;
      X[k] = w * w * w * P0.x + 3 * w * w * u * P1.x + 3 * w * u * u * P2.x + u * u * u * P3.x;
      Y[k] = w * w * w * P0.y + 3 * w * w * u * P1.y + 3 * w * u * u * P2.y + u * u * u * P3.y;
    }
  }
  // the bends only on the run (the close-up's stretch), gone well before the crest: the vessels are clean curves
  return bentPath(X, Y, 0.025 * (Lh + 600), (u) => 1 - ease(clamp((u - 0.22) / 0.16)), i);
}

/** A chain drawn as link sprites (face / edge alternating) over soft glow bars; screen px from world via wt. */
export class ChainView {
  constructor(layer, T) {
    this.T = T; this.c = new PIXI.Container(); layer.addChild(this.c);
    this.gl = new PIXI.Container(); this.ln = new PIXI.Container(); this.c.addChild(this.gl, this.ln);
    this.glows = []; this.links = [];
  }
  hide() { this.c.visible = false; }
  /** o: { wt, alpha, q (squeeze toward F: 1 = none), F, W, H }. */
  draw(path, o) {
    const { wt, alpha, q = 1, F, W, H } = o, k = wt.a * q, T = this.T, step = LINK, n = Math.floor(path.len / step), pad = step * k * 1.6;
    this.c.visible = alpha > 0.002;
    let nl = 0, ng = 0;
    if (this.c.visible) for (let j = 0; j <= n; j++) {
      const p = path.atS(j * step);
      let X = wt.a * p.x + wt.c * p.y + wt.tx, Y = wt.b * p.x + wt.d * p.y + wt.ty;
      if (q !== 1) { X = F.x + (X - F.x) * q; Y = F.y + (Y - F.y) * q; }
      if (X < -pad || Y < -pad || X > W + pad || Y > H + pad) continue;
      const face = j % 2 === 0;
      const s = this.links[nl] ?? (this.links[nl] = (() => { const z = new PIXI.Sprite(T.linkFace); z.anchor.set(0.5); z.blendMode = ADD(); this.ln.addChild(z); return z; })());
      nl++;
      s.visible = true; s.texture = face ? T.linkFace : T.linkEdge;
      s.position.set(X, Y); s.rotation = p.ang;
      s.width = step * 1.5 * k; s.height = (face ? 0.72 : 0.3) * step * k; s.alpha = alpha;
      if (face) {
        const g = this.glows[ng] ?? (this.glows[ng] = (() => { const z = new PIXI.Sprite(T.bar); z.anchor.set(0.5); z.blendMode = ADD(); z.tint = SOUL_DEEP; this.gl.addChild(z); return z; })());
        ng++;
        g.visible = true; g.position.set(X, Y); g.rotation = p.ang; g.width = step * 2.6 * k; g.height = step * 1.5 * k; g.alpha = 0.42 * alpha;
      }
    }
    for (let j = nl; j < this.links.length; j++) this.links[j].visible = false;
    for (let j = ng; j < this.glows.length; j++) this.glows[j].visible = false;
    this.nVisible = nl;
  }
}

/** A pulse of soul light running up a chain: a knot (halo, body, hot core) with a short tail behind it. */
export class PulseView {
  constructor(layer, T) {
    const c = (this.c = new PIXI.Container()); c.visible = false; layer.addChild(c);
    const sp = (tex, tint, ax = 0.5, ay = 0.5) => { const s = new PIXI.Sprite(tex); s.anchor.set(ax, ay); s.tint = tint; s.blendMode = ADD(); c.addChild(s); return s; };
    this.halo = sp(T.glow, SOUL_DEEP); this.tail = sp(T.streak, SOUL, 1, 0.5); this.tail2 = sp(T.streak, WHITE_GREEN, 1, 0.5);
    this.body = sp(T.glow, SOUL); this.core = sp(T.glow, WHITE_GREEN); this.hot = sp(T.glow, HOT);
  }
  hide() { this.c.visible = false; }
  /** x, y screen; d: the knot's diameter (screen px); ang: heading (toward the Crystal); a: alpha; t: show s (flicker). */
  set(x, y, d, ang, a, t, tail = 1) {
    const c = this.c; c.visible = a > 0.003 && d > 0.5;
    if (!c.visible) return;
    const fl = 1 + 0.06 * Math.sin(t * 23) + 0.04 * Math.sin(t * 37 + 1);
    c.position.set(x, y); c.alpha = a;
    this.halo.width = this.halo.height = d * 2.6 * fl; this.halo.alpha = 0.55;
    this.body.width = this.body.height = d * 1.5 * fl; this.body.alpha = 0.95;
    this.core.width = this.core.height = d * 0.95; this.core.alpha = 1;
    this.hot.width = this.hot.height = d * 0.5; this.hot.alpha = 1;
    for (const [s, L, w, al] of [[this.tail, 2.6, 0.62, 0.8], [this.tail2, 1.7, 0.26, 0.9]]) {
      s.visible = tail > 0.01; s.rotation = ang; s.position.set(d * 0.18 * Math.cos(ang), d * 0.18 * Math.sin(ang));
      s.width = d * L * tail; s.height = d * w; s.alpha = al;
    }
  }
}

/**
 * The orb's fire: makeSoulBallFire (the Crystal's soul, the approved fire-on-a-ball recipe) baked ONCE into an atlas of
 * N frames over its 2 s loop, a few frames per display frame under a time budget, then uploaded as one NEAREST texture.
 */
class OrbFire {
  constructor() {
    this.R = 8; this.N = 40; this.cols = 8;
    const R = this.R, LIFT = R * 2.3;
    this.x0 = -R - 22; this.x1 = R + 22; this.y0 = Math.floor(-R - LIFT * 3); this.y1 = R + 8;
    this.w = this.x1 - this.x0; this.h = this.y1 - this.y0;
    this.painter = makeSoulBallFire({ r: R, seed: 7, rage: 1.25 });
    this.frame = createFrame(this.w, this.h, this.x0, this.y0);
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.w * this.cols; this.canvas.height = this.h * Math.ceil(this.N / this.cols);
    this.ctx = this.canvas.getContext("2d");
    this.img = this.ctx.createImageData(this.w, this.h);
    this.i = 0; this.frames = null; this.base = null; this.bakeMs = 0;
    this.anchor = { x: -this.x0 / this.w, y: -this.y0 / this.h };
  }
  /** Bake frames until budgetMs is spent (all of them at once when budgetMs is Infinity). */
  bake(budgetMs = 2) {
    if (this.frames) return true;
    const t0 = performance.now(), rate = 1 + 0.3 * (1.25 - 1);
    while (this.i < this.N && performance.now() - t0 < budgetMs) {
      const f = this.frame;
      clearFrame(f);
      const p = painterFor(f); p.place(0, 0);
      this.painter.draw(p, (this.i / this.N) * 2 / rate, 1);
      composite(f, this.img.data, null, 1);
      this.ctx.putImageData(this.img, (this.i % this.cols) * this.w, Math.floor(this.i / this.cols) * this.h);
      this.i++;
    }
    this.bakeMs += performance.now() - t0;
    if (this.i < this.N) return false;
    // two uploads of the one atlas: NEAREST (crisp pixels, small orbs) and LINEAR (big near orbs: no blocky pixels)
    const rect = (i) => new PIXI.Rectangle((i % this.cols) * this.w, Math.floor(i / this.cols) * this.h, this.w, this.h);
    this.base = new PIXI.BaseTexture(this.canvas, { scaleMode: PIXI.SCALE_MODES.NEAREST });
    this.baseSoft = new PIXI.BaseTexture(this.canvas, { scaleMode: PIXI.SCALE_MODES.LINEAR });
    this.framesSoft = Array.from({ length: this.N }, (_, i) => new PIXI.Texture(this.baseSoft, rect(i)));
    this.frames = Array.from({ length: this.N }, (_, i) => new PIXI.Texture(this.base, rect(i)));
    // whole-atlas textures for the bent flame mesh (its uvs pick the frame)
    this.full = new PIXI.Texture(this.base); this.fullSoft = new PIXI.Texture(this.baseSoft);
    this.BW = this.canvas.width; this.BH = this.canvas.height;
    return true;
  }
  /** The frame index at time t (rate: loop speed), or -1 while baking. */
  index(t, rate = 1, off = 0) { return this.frames ? ((Math.floor(t * 20 * rate + off) % this.N) + this.N) % this.N : -1; }
  /** The frame at time t (rate: loop speed), or null while baking. */
  at(t, rate = 1, off = 0, soft = false) { const F = soft ? this.framesSoft : this.frames; return F ? F[this.index(t, rate, off)] : null; }
  destroy() {
    for (const f of [...(this.frames ?? []), ...(this.framesSoft ?? []), this.full, this.fullSoft]) { try { f?.destroy(false); } catch { /* gone */ } }
    this.full = this.fullSoft = null;
    try { this.base?.destroy(); } catch { /* gone */ }
    try { this.baseSoft?.destroy(); } catch { /* gone */ }
    this.frames = this.framesSoft = null; this.base = this.baseSoft = null;
  }
}

/*
 * ── The orb fire's physics (fix pass 1) ──────────────────────────────────────────────────────────────────────────────
 * Flame direction = heat rising minus the orb's own velocity AS THE VIEWER SEES IT (measured screen motion + the declared
 * apparent travel `drive` of the speed field, where the orb sits still on screen but flies): lean L = -v / (r * V0), so a
 * still orb burns straight up and a dashing one trails nearly flat behind. The lean is followed by two damped springs:
 * the BASE (fast) and the TIP (slow, under-damped), so launches, turns and stops bend the flame and overshoot. The baked
 * loop is the head, drawn on a bent strip mesh (rows walk a spine whose angle goes from the base lean to the tip lean).
 * Fire is LEFT BEHIND: a pooled puff emitter per orb sheds pixel flame puffs where the orb was (along the travelled
 * segment, stretched into licks when it moves fast), which stay put, drift up, cool down the soul ramp, shrink and die.
 */
export const ORB_FLAME = Object.freeze({
  V0: 5,          // radii per second of (apparent) speed that lean the flame 45 deg
  LMAX: 5,        // lean cap (atan 5 = 79 deg: nearly flat)
  BASE_HZ: 6, TIP_HZ: 2.6, ZETA: 0.42,   // springs (zeta 0.42 = ~23 % overshoot)
  STRETCH: 0.5,   // flame length x(1 + STRETCH) at full lean
  NARROW: 0.3,    // tip narrowing at full lean
  FLUTTER: 0.12,  // tip turbulence (rad) at full lean
  PUFFS: 64,      // pool per orb
  RATE: 60,       // puffs/s shed off the flame (x0.5 still .. x1 full lean)
  SPACING: 0.6,   // puffs along the travelled segment every SPACING radii (max 9 per frame, then stretched into licks)
  LIFE: [0.22, 0.5], DRAG: 0.16, RISE: 5,   // puff life s, velocity decay s, buoyancy (px/s^2 per px of size)
  DRIVE_BACK: 0.55,   // share of the apparent travel a field puff streams back with (it stays in the world that flows past)
});
const RAMP = [HOT, WHITE_GREEN, SOUL, SOUL_DEEP, 0x16733a];
const RAMP_AT = [0.12, 0.32, 0.58, 0.84, 1.01];
const NR = 6;   // flame rows above the ball's centre

/** The baked loop drawn on a strip that bends along a spine (base lean -> tip lean). */
class BentFire {
  constructor(layer) {
    const rows = NR + 2, nv = rows * 2, idx = [];
    for (let j = 0; j < rows - 1; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.pos = new Float32Array(nv * 2); this.uv = new Float32Array(nv * 2);
    this.geom = new PIXI.MeshGeometry(this.pos, this.uv, new Uint16Array(idx));
    this.mat = new PIXI.MeshMaterial(PIXI.Texture.WHITE);
    this.mesh = new PIXI.Mesh(this.geom, this.mat); this.mesh.visible = false; layer.addChild(this.mesh);
    this.vb = this.geom.getBuffer("aVertexPosition"); this.ub = this.geom.getBuffer("aTextureCoord");
    this.uvKey = -1;
  }
  /** fr: OrbFire (baked); i: frame; (x, y) ball centre; k: px per bake px; aB / aT: base / tip angle (0 = up, + = right). */
  place(fr, i, x, y, k, aB, aT, stretch, narrow, flip, soft) {
    const m = this.mesh, tex = soft ? fr.fullSoft : fr.full;
    if (this.mat.texture !== tex) this.mat.texture = tex;
    const key = i * 2 + (flip ? 1 : 0);
    const ly = (j) => (j === 0 ? fr.y1 : j === 1 ? 0 : (fr.y0 * (j - 1)) / NR);
    if (key !== this.uvKey) {
      this.uvKey = key;
      const fx = (i % fr.cols) * fr.w, fy = Math.floor(i / fr.cols) * fr.h, uL = fx / fr.BW, uR = (fx + fr.w) / fr.BW;
      for (let j = 0; j < NR + 2; j++) {
        const v = (fy + (ly(j) - fr.y0)) / fr.BH, o = j * 4;
        this.uv[o] = flip ? uR : uL; this.uv[o + 1] = v; this.uv[o + 2] = flip ? uL : uR; this.uv[o + 3] = v;
      }
      this.ub.update();
    }
    let d = aT - aB; d = Math.atan2(Math.sin(d), Math.cos(d));
    const P = this.pos, x0 = fr.x0 * k, x1 = fr.x1 * k;
    // below the centre: rigid on the base direction (D = (sin a, -cos a) up the flame; N = (cos a, sin a) to its right)
    const sB = Math.sin(aB), cB = Math.cos(aB), yb = fr.y1 * k;
    P[0] = x - yb * sB + x0 * cB; P[1] = y + yb * cB + x0 * sB; P[2] = x - yb * sB + x1 * cB; P[3] = y + yb * cB + x1 * sB;
    P[4] = x + x0 * cB; P[5] = y + x0 * sB; P[6] = x + x1 * cB; P[7] = y + x1 * sB;
    let sx = x, sy = y;
    const seg = (-fr.y0 / NR) * k;
    for (let j = 2; j < NR + 2; j++) {
      const f0 = (j - 1.5) / NR, f = (j - 1) / NR, a0 = aB + d * Math.pow(f0, 1.4), a = aB + d * Math.pow(f, 1.4);
      const L = seg * (1 + (stretch - 1) * f);
      sx += Math.sin(a0) * L; sy -= Math.cos(a0) * L;
      const ws = 1 - narrow * f, c = Math.cos(a), s = Math.sin(a), o = j * 4;
      P[o] = sx + x0 * ws * c; P[o + 1] = sy + x0 * ws * s; P[o + 2] = sx + x1 * ws * c; P[o + 3] = sy + x1 * ws * s;
    }
    this.vb.update();
    m.visible = true;
  }
  hide() { this.mesh.visible = false; }
}

/** Pooled flame puffs shed where an orb was: they stay where born (or stream back with the field's world), rise, cool, die. */
class PuffPool {
  constructor(layer, T, n = ORB_FLAME.PUFFS) {
    this.c = new PIXI.Container(); layer.addChild(this.c); this.T = T;
    this.p = Array.from({ length: n }, () => {
      const s = new PIXI.Sprite(T.puffN0); s.anchor.set(0.5); s.visible = false; this.c.addChild(s);
      return { s, on: false, x: 0, y: 0, vx: 0, vy: 0, b: 0, life: 1, size: 1, str: 1, rot: 0, soft: false, v: 0, cool: 0 };
    });
    this.next = 0; this.live = 0; this.lastT = null; this.made = 0;
  }
  emit(t, x, y, vx, vy, size, life, str, rot, soft, v, cool = 0) {
    const q = this.p[this.next]; this.next = (this.next + 1) % this.p.length;
    q.on = true; q.x = x; q.y = y; q.vx = vx; q.vy = vy; q.b = t; q.life = life; q.size = size; q.str = str; q.rot = rot; q.soft = soft; q.v = v; q.cool = cool;
    this.made++;
  }
  clear() { for (const q of this.p) { q.on = false; q.s.visible = false; } this.live = 0; }
  /** Take over another pool's live puffs (the field orb -> the orb over the real view at 7.0). */
  inherit(o) {
    this.clear();
    for (const q of o.p) {
      if (!q.on) continue;
      this.emit(q.b, q.x, q.y, q.vx, q.vy, q.size, q.life, q.str, q.rot, q.soft, q.v, q.cool);
      q.on = false; q.s.visible = false;
    }
    this.lastT = o.lastT;
  }
  update(t) {
    const dt = this.lastT == null ? 0 : t - this.lastT, F = ORB_FLAME, T = this.T;
    this.lastT = t;
    if (dt < 0 || dt > 0.25) { this.clear(); return; }
    let live = 0;
    const dr = dt > 0 ? Math.exp(-dt / F.DRAG) : 1;
    for (const q of this.p) {
      if (!q.on) continue;
      const age = t - q.b, k = age / q.life, s = q.s;
      if (k >= 1 || age < 0) { q.on = false; s.visible = false; continue; }
      if (dt > 0) { q.vx *= dr; q.vy = q.vy * dr - F.RISE * q.size * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
      const tex = q.soft ? (q.v === 0 ? T.puffL0 : q.v === 1 ? T.puffL1 : T.puffL2) : (q.v === 0 ? T.puffN0 : q.v === 1 ? T.puffN1 : T.puffN2);
      if (s.texture !== tex) s.texture = tex;
      let ci = 0; const kc = Math.min(1, k + q.cool); while (kc > RAMP_AT[ci]) ci++;
      s.tint = RAMP[ci];
      s.blendMode = q.soft ? ADD() : PIXI.BLEND_MODES.NORMAL;
      const base = (q.size * (1 - 0.7 * k)) / 8, str = 1 + (q.str - 1) * (1 - 0.6 * k);
      s.scale.set(base * str, base); s.rotation = q.rot;
      s.position.set(Math.round(q.x), Math.round(q.y));
      const a = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      s.alpha = (Math.ceil(a * 4) / 4) * (q.soft ? 0.75 : 1);
      s.visible = true; live++;
    }
    this.live = live;
  }
}

/** A damped spring on a 2D vector (the lean). */
function springStep(S, tx, ty, hz, zeta, dt) {
  const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
  for (let i = 0; i < n; i++) {
    S.vx += (w * w * (tx - S.x) - 2 * zeta * w * S.vx) * h; S.vy += (w * w * (ty - S.y) - 2 * zeta * w * S.vy) * h;
    S.x += S.vx * h; S.y += S.vy * h;
  }
}

/** One orb of soul fire: halo, two-layer flame tail, the baked fire on a bent strip (lagged lean), hot core, embers, puffs. */
class OrbView {
  constructor(fx, layer, seed) {
    this.fx = fx; this.seed = seed;
    const T = fx.T;
    this.puffs = new PuffPool(layer, T);   // behind the orb
    const c = (this.c = new PIXI.Container()); c.visible = false; layer.addChild(c);
    const sp = (tex, tint, add, ax = 0.5, ay = 0.5) => { const s = new PIXI.Sprite(tex); s.anchor.set(ax, ay); s.tint = tint; if (add) s.blendMode = ADD(); c.addChild(s); return s; };
    this.halo = sp(T.glow, SOUL_DEEP, true);
    this.tailSoft = sp(T.streak, SOUL_DEEP, true, 1, 0.5);
    this.tailCore = sp(T.streak, SOUL, true, 1, 0.5);
    this.bent = new BentFire(c);
    this.body = sp(T.glow, SOUL, true);
    this.core = sp(T.glow, HOT, true);
    this.embers = Array.from({ length: 9 }, () => sp(PIXI.Texture.WHITE, WHITE_GREEN, true));
    this.blur = null;
    this.lt = null; this.lx = 0; this.ly = 0; this.vmx = 0; this.vmy = 0; this.acc = 0;
    this.sB = { x: 0, y: 0, vx: 0, vy: 0 }; this.sT = { x: 0, y: 0, vx: 0, vy: 0 };
    this.rr = rnd(1000 + seed * 31);
  }
  hide() { this.c.visible = false; if (this.lt != null) this.plt = this.lt; this.lt = null; }
  /** Continue another orb's motion state and its live puffs (a hand-over between layers). */
  inherit(o) {
    this.lt = o.lt ?? o.plt ?? null; this.lx = o.lx; this.ly = o.ly; this.vmx = o.vmx; this.vmy = o.vmy;
    Object.assign(this.sB, o.sB); Object.assign(this.sT, o.sT);
    this.puffs.inherit(o.puffs);
  }
  /** Lean angles + stretch for status/tests. */
  lean() { const a = (S) => Math.atan2(S.x, 1 - S.y); return { base: +(a(this.sB) * 57.3).toFixed(1), tip: +(a(this.sT) * 57.3).toFixed(1) }; }
  /** Extra softness asked by the caller (the near orbs in the field), px of blur; set() adds what a big orb needs. */
  soft(px) { this.extraSoft = px; }
  #blurTo(px) {
    if (px > 0.3) {
      if (!this.blur) { const BF = PIXI.BlurFilter ?? PIXI.filters?.BlurFilter; this.blur = new BF(px, 2); }
      this.blur.blur = px; this.c.filters = [this.blur];
    } else if (this.c.filters) this.c.filters = null;
  }
  /**
   * x, y: centre (screen px); r: ball radius; tailAng: the way the tail points (null = hanging, flames up);
   * tail: tail length px; a: alpha; glow: halo strength; rate: fire loop speed; t: show time (motion clock);
   * drive: apparent travel speed px/s along the travel (opposite tailAng) the screen motion does not show (the speed field).
   */
  set({ x, y, r, tailAng = null, tail = 0, a = 1, glow = 1, rate = 1, t = 0, drive = 0 }) {
    const c = this.c, fire = this.fx.fire, F = ORB_FLAME;
    c.visible = a > 0.01 && r > 0.5; if (!c.visible) { this.lt = null; return; }
    c.alpha = a;
    // ── motion: measured screen velocity + the declared apparent travel -> lean target -> base / tip springs
    const tx0 = tailAng == null ? 0 : -Math.cos(tailAng), ty0 = tailAng == null ? 0 : -Math.sin(tailAng);
    const dt = this.lt == null ? -1 : t - this.lt, fresh = dt < 0 || dt > 0.12;
    const px = this.lx, py = this.ly;
    if (fresh) { this.vmx = this.vmy = 0; } else if (dt > 0) { this.vmx = (x - px) / dt; this.vmy = (y - py) / dt; }
    const vx = this.vmx + tx0 * drive, vy = this.vmy + ty0 * drive;
    let Lx = -vx / (r * F.V0), Ly = -vy / (r * F.V0);
    const Ll = Math.hypot(Lx, Ly); if (Ll > F.LMAX) { Lx *= F.LMAX / Ll; Ly *= F.LMAX / Ll; }
    if (fresh) { for (const S of [this.sB, this.sT]) { S.x = Lx; S.y = Ly; S.vx = S.vy = 0; } }
    else if (dt > 0) { springStep(this.sB, Lx, Ly, F.BASE_HZ, 0.7, dt); springStep(this.sT, Lx, Ly, F.TIP_HZ, F.ZETA, dt); }
    const lt = Math.min(1, Math.hypot(this.sT.x, this.sT.y) / F.LMAX);
    const aB = Math.atan2(this.sB.x, 1 - this.sB.y);
    const aT = Math.atan2(this.sT.x, 1 - this.sT.y) + F.FLUTTER * lt * Math.sin(t * 23 + this.seed * 1.7) * Math.sin(t * 9.1 + this.seed);
    const dX = Math.sin(aT), dY = -Math.cos(aT);   // the tip's flame direction (unit)
    const big = r / fire.R > 3.6;
    // ── fire left behind: puffs along the travelled segment (licks when fast) + a stream shed off the flame
    if (!fresh && dt > 0) {
      const rr = this.rr, sx = x - px, sy = y - py, dist = Math.hypot(sx, sy), back = -F.DRIVE_BACK * drive;
      const emitAt = (bx, by, str, rot, path = false) => {
        const off = r * (0.25 + 0.5 * rr()), side = r * (path ? 0.9 : 0.55) * (rr() - 0.5) * 2;
        const size = r * (path ? 0.85 + 0.55 * rr() : 0.65 + 0.45 * rr());
        // a trail puff leaves rising (it is hot gas left in still air), tilted a little off the path
        const up = path ? r * (1.5 + 3 * rr()) : 0;
        this.puffs.emit(t, bx + dX * off - dY * side, by + dY * off + dX * side,
          this.vmx * 0.12 + dX * r * (1.2 + 2 * rr()) + tx0 * back, this.vmy * 0.12 + dY * r * (1.2 + 2 * rr()) + ty0 * back - up,
          size, F.LIFE[0] + (F.LIFE[1] - F.LIFE[0]) * rr(), str, path ? rot + (rr() - 0.5) * 0.5 : rot, big, Math.floor(rr() * 3), path ? 0.2 : 0);
      };
      if (dist > r * 0.4) {
        // the travelled segment: puffs left where the orb passed (a trail cooler than the head), stretched into licks
        // along the path when the frame's step is longer than they are (so the trail stays continuous at any speed)
        const n = Math.min(9, Math.ceil(dist / (r * F.SPACING))), gap = dist / n, rot = Math.atan2(sy, sx);
        const str = clamp(gap / (r * 0.75), 1, 7);
        for (let k = 0; k < n; k++) { const u = (k + 0.2 + 0.6 * rr()) / n; emitAt(px + sx * u, py + sy * u, str, rot, true); }
      }
      this.acc += dt * F.RATE * (0.5 + 0.5 * lt);
      for (let k = 0; this.acc >= 1 && k < 3; k++) { this.acc -= 1; emitAt(x, y, 1 + 0.8 * lt, aT - Math.PI / 2); }
      if (this.acc > 3) this.acc = 0;
    }
    this.lt = t; this.lx = x; this.ly = y;
    this.halo.position.set(x, y); this.halo.width = this.halo.height = r * 5.2 * glow; this.halo.alpha = 0.5;
    this.body.position.set(x, y); this.body.width = this.body.height = r * 2.7; this.body.alpha = 0.75;
    this.core.position.set(x, y); this.core.width = this.core.height = r * 1.5; this.core.alpha = r > 60 ? 0.8 : 1;
    // a big orb (over ~3.6x the bake): the LINEAR copy drawn ADDITIVE and blurred a little, so the pixels melt into a soft
    // flame (drawn opaque at that size, the dark outline pixels read as holes); small ones stay crisp pixel art
    this.#blurTo(Math.max(this.extraSoft ?? 0, big ? r * 0.045 : 0));
    const fi = fire.index(t, rate, this.seed * 7);
    if (fi >= 0) {
      this.bent.mesh.blendMode = big ? ADD() : PIXI.BLEND_MODES.NORMAL;
      this.bent.place(fire, fi, x, y, (r / fire.R) * 1.05, aB, aT, 1 + F.STRETCH * lt, F.NARROW * lt, this.seed % 2 === 1, big);
    } else this.bent.hide();
    const hasTail = tailAng != null && tail > r * 0.5;
    this.tailSoft.visible = this.tailCore.visible = hasTail;
    if (hasTail) {
      const head = tailAng + Math.PI;   // the streak's bright head toward the travel (dimmer now: the puffs carry the trail)
      for (const [s, w, al] of [[this.tailSoft, r * 2.3, 0.5], [this.tailCore, r * 0.9, 0.6]]) {
        s.position.set(x, y); s.rotation = head; s.width = tail; s.height = w; s.alpha = al;
      }
    }
    // embers peeling off down the flame (the tip's direction: up when still, streaming back when it flies)
    const cx = dX, cy = dY;
    const len = hasTail ? tail : r * 4, ep = Math.max(2, Math.min(5, Math.round(r * 0.05)));
    for (let k = 0; k < this.embers.length; k++) {
      const e = this.embers[k], q = (k * 0.381966 + t * (hasTail ? 2.6 : 0.9) + this.seed * 0.17) % 1;
      const j = Math.sin(k * 12.9898 + this.seed * 78.233) * 43758.5453, side = (j - Math.floor(j) - 0.5) * 2;
      const d = r * 0.9 + q * len * 0.9, off = side * r * (1.1 - 0.6 * q) + Math.sin(t * 9 + k) * r * 0.15;
      e.position.set(x + cx * d - cy * off, y + cy * d + cx * off);
      e.width = e.height = ep * (k % 3 === 0 ? 1.5 : 1);
      e.alpha = (1 - q) * 0.95; e.tint = k % 3 ? SOUL : WHITE_GREEN;
    }
  }
}

/** The followed-chain path: S-bent between a and b (screen or world px), u 0..1 -> point. */
export function chainPoint(a, b, u, i = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const amp = 0.06 * L * Math.sin(Math.PI * u) * Math.sin(2 * Math.PI * u * 1.5 + i * 0.9);
  return { x: a.x + dx * u + nx * amp, y: a.y + dy * u + ny * amp };
}

export class OathFx {
  /** opts.chainLayout: "artery" (default, WP5b) | "arch" (WP5, still available: the chains spread into the Crystal like vessels into a heart for "artery"). */
  constructor(opts = {}) {
    this.layout = opts.chainLayout === "arch" ? "arch" : "artery";
    // the orb dash, 3.0-9.4: "new" (default) = the lab dash (oath-dash.js); "old" = the WP3 orbs, whip and speed field (A/B)
    this.dashMode = opts.dash === "old" ? "old" : "new";
    this.root = new PIXI.Container();
    this.root.name = "fud-nidhogg-oath:fx";
    this.root.eventMode = "none";
    this.parent = canvas.app.stage !== canvas.stage ? canvas.app.stage : canvas.stage;
    this.parent.addChild(this.root);
    const tt0 = performance.now();
    this.T = makeTextures();
    this.texMs = +(performance.now() - tt0).toFixed(2);
    this.glow = this.T.glow;
    this.fire = new OrbFire();
    const L = (n, p = this.root) => { const c = new PIXI.Container(); c.name = n; p.addChild(c); return c; };
    this.lWorld = L("world");     // rings, columns, fragments, the roar ring, orbs on the field; bodies + chains (WP2)
    this.lWhip = L("whip");       // smear streaks over the whip
    this.lSpeed = L("speed");     // the speed field
    this.lHit = L("hit");         // hit frames, entry flashes, the orbs flying in after the field
    this.lDark = L("dark");       // dizzy darken
    this.lLids = L("lids");
    const T = this.T, sp = (tex, layer, tint = 0xffffff, add = false, ax = 0.5, ay = 0.5) => { const s = new PIXI.Sprite(tex); s.anchor.set(ax, ay); s.tint = tint; if (add) s.blendMode = ADD(); s.visible = false; layer.addChild(s); return s; };
    this.sp = sp;

    // ── fragments ──
    this.lRing = new PIXI.Graphics(); this.lRing.blendMode = ADD(); this.lWorld.addChild(this.lRing);
    this.fragGlow = [0, 1, 2, 3].map(() => sp(T.glow, this.lWorld, SOUL_DEEP, true));
    this.colSoft = [0, 1, 2, 3].map(() => sp(T.beam, this.lWorld, SOUL, true, 0.5, 1));
    this.colCore = [0, 1, 2, 3].map(() => sp(T.beam, this.lWorld, WHITE_GREEN, true, 0.5, 1));
    this.frag = []; this.fragAura = []; this.fragTex = []; this.fragCm = []; this.fragBright = [];
    this.motes = Array.from({ length: 24 }, () => sp(PIXI.Texture.WHITE, this.lWorld, SOUL, true));
    this.g = new PIXI.Graphics(); this.g.blendMode = ADD(); this.lWorld.addChild(this.g);
    this.roarFlash = sp(T.glow, this.lWorld, WHITE_GREEN, true);
    // ── orbs over the dragon's field ──
    this.orbs = [0, 1, 2, 3].map((i) => new OrbView(this, this.lWorld, i));

    // ── whip ──
    this.whipPlate = new PIXI.Graphics(); this.lWhip.addChild(this.whipPlate);
    this.whip = WHIP.map((w) => sp(T.streak, this.lWhip, w.white ? WHITE_GREEN : RAY_G, true, 1, 0.5));

    // ── the speed field ──
    const F = this.lSpeed;
    this.plate = new PIXI.Graphics(); F.addChild(this.plate);
    this.wash = sp(T.wash, F, 0x0a321a, false, 0, 0);
    this.nebula = sp(T.glow, F, 0x0f4a26, true);
    this.lSide = L("side", F);
    this.floorLines = Array.from({ length: 16 }, () => sp(T.bar, this.lSide, RAY_G, true, 0, 0.5));
    this.lChase = L("chase", F);
    this.chase = CHR.map((q) => sp(T.bar, this.lChase, q.white ? WHITE_GREEN : RAY_G, true, 0, 0.5));
    this.vpGlow = sp(T.glow, F, SOUL, true);
    this.lParty = L("party", F);
    this.partyMask = sp(T.disc, F, 0xffffff, false); this.partyMask.visible = true; this.partyMask.renderable = true;
    this.lParty.mask = this.partyMask;
    this.partyPics = null;   // made from the snapshot
    // side rays in 5 layers interleaved with the 4 field orbs (far -> near), each layer a container that slides/fades
    this.rayLayers = []; this.fieldOrbs = [];
    for (let k = 0; k < 5; k++) {
      const c = L("rays" + k, F);
      this.rayLayers.push({ c, list: RAYS[k].list.map((q) => sp(T.bar, c, q.white ? WHITE_GREEN : RAY_G, true, 0, 0.5)) });
      if (k < 4) this.fieldOrbs.push(new OrbView(this, F, 4 + k));
    }
    this.vig = sp(T.vignette, F, 0x000000, false, 0, 0);

    // ── hits ──
    this.hitDark = new PIXI.Graphics(); this.lHit.addChild(this.hitDark);
    this.bursts = [0, 1, 2, 3].map(() => sp(T.burst, this.lHit, 0xffffff, true));
    this.sils = []; this.flash = []; this.flashMask = []; this.chestGlow = [0, 1, 2, 3].map(() => sp(T.glow, this.lHit, SOUL, true));
    this.hitRing = new PIXI.Graphics(); this.hitRing.blendMode = ADD(); this.lHit.addChild(this.hitRing);
    this.topOrbs = [0, 1, 2, 3].map((i) => new OrbView(this, this.lHit, 8 + i));
    this.inherited = [false, false, false, false];

    // ── WP5 (10.4 s on): soul-flame bodies, chains, pulses, the core's light ──
    this.bodies = []; this.bodyGlow = [];   // (bodies: the tinted-sprite stand-in while a hero's flame still bakes)
    this.lBody = L("bodies", this.lWorld);
    this.bodyFire = [null, null, null, null]; this.bodySp = [0, 1, 2, 3].map(() => sp(PIXI.Texture.EMPTY, this.lBody, 0xffffff, false, 0, 0));
    // the particle fragment fire (oath-fragment-fire.js): a view per summon / body, decided ONCE each (mode: "particle" |
    // "off" (switch off) | "none" (not ready: the old look)), so a loop arriving late never pops in mid-beat
    this.fragFire = [null, null, null, null]; this.fragFireMode = [null, null, null, null];
    this.bodyView = [null, null, null, null]; this.bodyFr = [null, null, null, null]; this.bodyMode = [null, null, null, null];
    this.fireLog = [];
    this.lChain = L("chains", this.lWorld);
    this.chains = [0, 1, 2, 3].map(() => new ChainView(this.lChain, T));
    this.lPulse = L("pulses", this.lWorld);
    this.pulses = [0, 1, 2, 3].map(() => new PulseView(this.lPulse, T));
    this.coreGlow = sp(T.glow, this.lPulse, SOUL_DEEP, true); this.coreFlash = sp(T.glow, this.lPulse, WHITE_GREEN, true);
    this.paths = [null, null, null, null]; this.dep = null;
    this.dark = new PIXI.Graphics(); this.lDark.addChild(this.dark);
    this.lids = new PIXI.Graphics(); this.lLids.addChild(this.lids);
    this.rt = null; this.snapAt = null; this.A = null;
    this.dropped = false;

    // ── the new orb dash (oath-dash.js): lWorld, lDashBack{back, dragon card, party card}, ..., lHit{hitDark, bursts, sils,
    //    lDashFront{front, light(ADD)}, flash, chestGlow, hitRing}, lDark, lLids (old plan WP4 layer order) ──
    this.lSil = this.lHit; this.lFlash = this.lHit;
    if (this.dashMode === "new") {
      this.lDashBack = new PIXI.Container(); this.lDashBack.name = "dash-back"; this.root.addChildAt(this.lDashBack, this.root.getChildIndex(this.lWorld) + 1);
      const sub = (n) => { const c = new PIXI.Container(); c.name = n; this.lHit.addChild(c); return c; };
      this.lHitUnder = sub("hit-under"); this.lDashFront = sub("dash-front"); this.lHitOver = sub("hit-over");
      this.lHitUnder.addChild(this.hitDark, ...this.bursts);
      this.lHitOver.addChild(...this.chestGlow, this.hitRing);
      this.lSil = this.lHitUnder; this.lFlash = this.lHitOver;
      this.dash = new OathDash({ rig: !!opts.rig, back: this.lDashBack, front: this.lDashFront });
    } else this.dash = null;
  }

  /** The hero texture sprites, made lazily from the heroes' painted meshes (texture shared, not owned). */
  #heroSprite(arr, i, tex, layer, tint) {
    if (!tex) return null;
    if (!arr[i]) { const s = new PIXI.Sprite(tex); s.anchor.set(0.5, 1); s.tint = tint; s.visible = false; layer.addChild(s); arr[i] = s; }
    return arr[i];
  }
  /** Sprite s laid over a screen rect r (feet at the bottom middle), mirrored like the mesh. */
  static #lay(s, r, k = 1, mirror = false) {
    const h = r.h * k, sc = h / (s.texture.height || 1);
    s.scale.set(mirror ? -sc : sc, sc); s.position.set(r.x + r.w / 2, r.y + r.h);
  }

  /**
   * s: oathState(t); geo: { W, H, dir (+1 party to the right of the dragon), dragon: screen rect, heroes[4]: { rect, tex,
   * mirror, chest } | null, soul: screen point | null, zoom: screen px per rest px }.
   */
  draw(s, geo) {
    if (this.dropped) return;
    if (this.parent === canvas.stage) {
      // (canvas.app.stage IS the canvas stage on this core: undo its transform so this layer stays screen space)
      const st = canvas.stage, k = st.scale.x || 1, scr = canvas.app.renderer.screen;
      this.root.scale.set(1 / k); this.root.position.set(st.pivot.x - scr.width / (2 * k), st.pivot.y - scr.height / (2 * k));
      if (this.parent.children[this.parent.children.length - 1] !== this.root) this.parent.addChild(this.root);
    }
    const t = (this.t = s.t);
    this.geo = geo;
    // the orb fire bakes in the first seconds, under a per-frame budget (all at once if a rig jumps past 2.9 s; the new dash has none)
    if (!this.fire.frames && !this.dash) this.fire.bake(t >= 2.9 ? Infinity : 2.5);
    // (WP6) the first 3 draws timed by section (the show's status().prof)
    const P = (this.prof ??= []), pr = P.length < 3 ? {} : null, now = () => performance.now();
    let a = pr ? now() : 0;
    const lap = (k) => { if (pr) { const b = now(); pr[k] = +(b - a).toFixed(2); a = b; } };
    this.#fragments(s, geo); lap("frags");
    this.#roar(s, geo); lap("roar");
    if (this.dash) { this.lWhip.visible = false; this.#dash(s, geo); }
    else { this.#fieldOrbsOverDragon(s, geo); this.#whip(s, geo); }
    lap("dash");
    this.#speed(s, geo); lap("speed");
    this.#hits(s, geo); lap("hits");
    // every orb's puffs live on after their orb is gone: one clock for all (the motion clock: frozen in the hit-stop)
    const pt = tOf(t);
    for (const o of this.allOrbs()) o.puffs.update(pt);
    lap("puffs");
    this.#later(s, geo); lap("later");
    if (pr) { pr.dzWarm = this.dzWarm ? { ...this.dzWarm } : null; P.push(pr); }
  }
  allOrbs() { return [...this.orbs, ...this.fieldOrbs, ...this.topOrbs]; }

  /* ── 0.5-3.4: the fragments ─────────────────────────────────────────── */

  /** Fragment i's feet (screen): where the game REALLY stands hero i's Soul Fragment (geo.frags, from the show: the real
   *  token's drawn rect, or soul-tithe's slot anchor drawn the same way); the WP2 guess only when the show gave none. */
  #fragSpot(i, geo) {
    const R = geo.frags?.[i]?.rect;
    if (R) return { x: R.x + R.w / 2, y: R.y + R.h };
    const D = geo.dragon, dir = geo.dir;
    return D ? { x: D.x + D.w / 2 + dir * D.w * (0.42 + 0.2 * i), y: D.y + D.h * (0.98 - 0.03 * (i % 2)) } : { x: geo.W * (0.3 + 0.08 * i), y: geo.H * 0.7 };
  }
  #fragH(geo, i = -1) { const R = geo.frags?.[i]?.rect; return R ? R.h : geo.dragon ? geo.dragon.h * 0.36 : geo.H * 0.2; }

  #fragments(s, geo) {
    const t = s.t, heroes = geo.heroes, rg = this.lRing;
    // (oath-lag-fix) under lag the look-alike must not end before the orb it turns into is on screen: hold the collapse at
    // FRAG_HOLD_COL until the dash has drawn a frame (at 60 fps the dash is there first, so this never holds); gives up at 4.5
    let col = s.fragCollapse;
    const dh = this.dash;
    if (dh && !dh.dropped && dh.dashT == null && t < FRAG_HOLD_UNTIL && col > FRAG_HOLD_COL) { col = FRAG_HOLD_COL; const L = (globalThis.__oathLag ??= { jumps: 0, catchUpSteps: 0, rebakes: 0 }); L.fragHeldFrames = (L.fragHeldFrames | 0) + 1; }
    rg.clear();
    if (t >= 0.15 && t < 0.45) this.#preFragFires(geo);   // (oath-v5-fix) the fire views made + uploaded before the first summon
    let mote = 0;
    for (let i = 0; i < 4; i++) {
      const h = heroes[i], fragH = this.#fragH(geo, i), p = this.#fragSpot(i, geo), fg = geo.frags?.[i], real = !!fg?.real;
      // a REAL fragment already stands there: no summon (it is on the field from the start, the show only flares it; the
      // look-alike takes its place from the collapse on, the real mesh hidden by the show)
      // (oath-v5-fix: a real one's look-alike shows from the frame the show hides the real one, col > 0, not one frame later)
      const f = real ? 1 : s.frag[i], on = real ? col > 0 && col < 0.999 : f > 0.001 && col < 0.999;
      const sp = this.#fragSprite(i, h?.tex);
      this.fragFire[i]?.hide();   // (shown again below while the summon is on)
      const glow = this.fragGlow[i], cs = this.colSoft[i], cc = this.colCore[i];
      const flare = real && s.frag[i] > 0.001 && col < 0.999;
      glow.visible = on || flare; cs.visible = cc.visible = on && !real;
      if (sp) sp.visible = this.fragAura[i].visible = on;
      if (real && flare) {
        // the flare: a glow swelling round it + one ring bursting out on the floor (its own fire flares with it: the show's hold)
        const fk = s.frag[i], bump = Math.sin(Math.PI * clamp(fk)), chest0 = { x: p.x, y: p.y - fragH * 0.55 };
        glow.position.set(chest0.x, chest0.y); glow.width = fragH * (1.3 + 0.6 * bump); glow.height = fragH * (1.6 + 0.7 * bump);
        glow.alpha = (0.25 + 0.45 * bump) * (1 - col);
        const burst = clamp(fk / 0.7);
        if (burst < 1) {
          const rx = fragH * (0.15 + 0.6 * ease(burst)), a = 1 - burst;
          rg.lineStyle(fragH * 0.05, SOUL_DEEP, 0.5 * a).drawEllipse(p.x, p.y, rx, rx * 0.3).lineStyle(fragH * 0.015, WHITE_GREEN, 0.95 * a).drawEllipse(p.x, p.y, rx, rx * 0.3).lineStyle(0);
        }
        if (!on) continue;
      }
      if (!on) continue;
      // rises out of the floor ring: the sprite's top part shows first, its cut edge on the floor line
      const rise = ease(clamp(f / 0.8)), bob = f >= 1 && !real ? Math.sin(t * 2.2 + i * 1.3) * fragH * 0.015 : 0;
      // (oath-v5-fix) cg: the collapse as this fragment draws it; a real one's stand-in holds still through the hand-over
      // (FRAG_SWAP_COL, ~4 frames) and then collapses on the rest of it (a moving stand-in over the fading mesh ghosted)
      const cg = real ? clamp((col - FRAG_SWAP_COL) / (1 - FRAG_SWAP_COL)) : col;
      const shrink = 1 - 0.8 * ease(cg);
      const chest = { x: p.x, y: p.y - fragH * 0.55 };
      if (sp) {
        const base = h.tex, fr = base.frame, tex = this.fragTex[i];
        const hh = Math.max(1, Math.round(fr.height * rise));
        if (tex.frame.height !== hh) { tex.frame = new PIXI.Rectangle(fr.x, fr.y, fr.width, hh); tex.updateUvs(); }
        const sc = fragH / (fr.height || 1);
        const bright = Math.max(1 - ease(clamp((f - 0.35) / 0.65)), ease(cg));
        const q = Math.round(bright * 50) / 50;
        if (this.fragBright[i] !== q) { this.fragBright[i] = q; this.fragCm[i].matrix = liftMatrix(q); }
        // collapsing: drawn in toward its chest, squeezed thin, gone into the orb
        const y = lerp(p.y + bob, chest.y + fragH * 0.55 * shrink, ease(cg));
        // (oath-v5-fix) a real one's stand-in fades in (sprite, aura and the fire's back layer) while the show fades the real
        // mesh out, over the collapse's first FRAG_SWAP_COL: the real one is drawn under the scene's haze, this one over it
        const hand = real ? clamp(col / FRAG_SWAP_COL) : 1;
        for (const [s2, k, a] of [[sp, 1, FRAGMENT_LOOK.alpha], [this.fragAura[i], 1.07, 0.35]]) {
          s2.scale.set(((fg ? fg.mirror : h.mirror) ? -1 : 1) * sc * k * shrink * (1 - 0.35 * cg), sc * k * shrink);
          s2.position.set(p.x, y + (k - 1) * fragH * 0.03);
          s2.alpha = a * hand * (1 - ease(cg)) * clamp(f * 3);
        }
        // its particle fire: the hero's loop laid on the WHOLE art as the sprite would draw it uncropped, scaled by the rise
        // about the feet (it grows out of the ring burst with the body), squeezed and faded with the collapse
        const ff = this.#fragFireView(i, h, fg);
        if (ff) {
          const C = ff.loop.cap, S = ff.loop.sil, hf = C.flip < 0 ? -1 : 1, r = Math.max(0.02, rise);
          const ex = ((sp.scale.x * fr.width) / C.W) * r, ey = ((sp.scale.y * fr.height) / C.H) * r;
          const fa = (1 - ease(cg)) * clamp(f * 3);
          ff.set(t, sp.position.x + hf * (C.x0 - S.x - C.W / 2) * ex, sp.position.y + (C.y0 - S.y - C.H) * ey, hf * ex, ey, fa, fa * hand);
        }
      }
      if (!real) { glow.position.set(chest.x, chest.y); glow.width = fragH * 1.5; glow.height = fragH * 1.8; glow.alpha = 0.5 * clamp(f * 2) * (1 - col); }
      // the column of light: flares while it forms, settles to a faint pillar, gone with the collapse
      const ca = (f < 0.45 ? f / 0.45 : 1 - 0.72 * ease((f - 0.45) / 0.55)) * (1 - ease(col));
      for (const [b, w, a] of [[cs, fragH * 0.5, 0.75], [cc, fragH * 0.13, 0.9]]) {
        b.position.set(p.x, p.y + fragH * 0.04); b.width = w * (0.6 + 0.4 * clamp(f * 2)); b.height = fragH * 2.3; b.alpha = a * ca;
      }
      if (real) continue;
      // floor rings: one bursting outward as it starts, one steady under it
      const ry = 0.3, burst = clamp(f / 0.7);
      if (burst < 1) {
        const rx = fragH * (0.12 + 0.6 * ease(burst)), a = 1 - burst;
        rg.lineStyle(fragH * 0.05, SOUL_DEEP, 0.5 * a).drawEllipse(p.x, p.y, rx, rx * ry).lineStyle(fragH * 0.015, WHITE_GREEN, 0.95 * a).drawEllipse(p.x, p.y, rx, rx * ry);
      }
      const rx2 = fragH * 0.36, a2 = clamp(f * 2) * (1 - ease(col));
      rg.lineStyle(fragH * 0.04, SOUL_DEEP, 0.4 * a2).drawEllipse(p.x, p.y, rx2, rx2 * ry).lineStyle(fragH * 0.012, SOUL, 0.9 * a2).drawEllipse(p.x, p.y, rx2, rx2 * ry);
      rg.lineStyle(0);
      // motes rising in the column
      for (let k = 0; k < 6 && mote < this.motes.length; k++, mote++) {
        const m = this.motes[mote], q = (k * 0.29 + t * 0.55 + i * 0.13) % 1, j = Math.sin(k * 91.7 + i * 13.1);
        m.visible = true; m.position.set(p.x + j * fragH * 0.13, p.y - q * fragH * 1.9);
        m.width = m.height = Math.max(2, fragH * 0.018) * (k % 2 ? 1 : 1.5); m.alpha = ca * (1 - q) * 0.9; m.tint = k % 2 ? SOUL : WHITE_GREEN;
      }
    }
    for (; mote < this.motes.length; mote++) this.motes[mote].visible = false;
  }
  /**
   * Summon i's particle fire view, decided on its first shown frame: the hero's loop when it is baked (its back layer
   * just behind the fragment's sprite, its front just over it), else none for this summon (logged once).
   */
  #fragFireView(i, h, fg, early = false) {
    if (this.fragFireMode[i]) return this.fragFire[i];
    if (!this.frag[i]) return null;
    const tok = h?.token, id = tok?.id;
    // (oath-v5-fix) the look-alike of a REAL fragment continues THAT fire: its own baked loop on its own clock (the slot it
    // shows now), laid where it burns, so nothing changes at the swap. The hero's loop only when the real one has none.
    if (!id || !oathWantsParticle(id)) { if (!early) this.fragFireMode[i] = "off"; return null; }
    const realId = fg?.real ? fg.id : null;
    let loop = null, clock = null, mode = "particle";
    if (realId) {
      try { loop = fragmentFireLoop(realId); } catch { loop = null; }
      if (loop) { clock = loop.slotNow; mode = `real:${loop.via}`; }
      else if (early) return null;   // (decided at the swap, when it may have its loop)
      else this.fireLog.push({ at: +this.t.toFixed(2), what: `frag${i}`, why: "real fragment's loop not all baked: the hero's loop stands in" });
    }
    if (!loop) loop = oathFireLoop(id);
    if (!loop) {
      if (early) return null;   // (ahead of its summon: decided on its first shown frame, as before)
      this.fragFireMode[i] = "none";
      const why = oathFireWhy(id);
      this.fireLog.push({ at: +this.t.toFixed(2), what: `frag${i}`, why });
      console.warn(`oath-fx: summoned fragment ${i} (${tok.name}) has no particle fire (${why}): it summons without fire`);
      return null;
    }
    const v = new OathFireView(loop, clock ? { clock, name: `fud-oath-frag-fire:${i}` } : { phase: i * 7, half: i % 2 === 1, name: `fud-oath-frag-fire:${i}` });
    const L = this.lWorld;
    L.addChildAt(v.back, L.getChildIndex(this.frag[i]));
    L.addChildAt(v.front, L.getChildIndex(this.frag[i]) + 1);
    // made and uploaded now, hidden (ahead of its first shown frame when early)
    try { v.prime(canvas.app?.renderer, this.t); } catch { /* drawn on its first frame instead */ }
    this.fragFire[i] = v; this.fragFireMode[i] = mode;
    return v;
  }
  /** (oath-v5-fix) Ahead of the summons (0.15-0.45 s): one fragment fire view a frame, made and uploaded while hidden. */
  #preFragFires(geo) {
    for (let i = 0; i < 4; i++) {
      if (this.fragFireMode[i]) continue;
      const h = geo.heroes[i];
      if (!h?.token || !this.#fragSprite(i, h.tex)) continue;
      if (this.#fragFireView(i, h, geo.frags?.[i], true)) return;   // one a frame
    }
  }
  /** Fragment i's sprite (+ aura copy) on its own crop of the hero's texture (crop owned, base shared), the lift filter on. */
  #fragSprite(i, tex) {
    if (!tex) return null;
    if (!this.frag[i]) {
      const fr = tex.frame, crop = new PIXI.Texture(tex.baseTexture, new PIXI.Rectangle(fr.x, fr.y, fr.width, fr.height));
      this.fragTex[i] = crop;
      const s = new PIXI.Sprite(crop); s.anchor.set(0.5, 1); s.tint = Number.parseInt(FRAGMENT_LOOK.tint.slice(1), 16);
      const F = CMF(); this.fragCm[i] = new F(); this.fragCm[i].matrix = liftMatrix(1); this.fragBright[i] = 1;
      s.filters = [this.fragCm[i]];
      const a = new PIXI.Sprite(crop); a.anchor.set(0.5, 1); a.tint = SOUL; a.blendMode = ADD();
      const at = this.lWorld.getChildIndex(this.colCore[3]) + 1;
      this.lWorld.addChildAt(a, at); this.lWorld.addChildAt(s, at + 1);
      this.frag[i] = s; this.fragAura[i] = a;
    }
    return this.frag[i];
  }

  /* ── 3.0-4.3: the roar's waves ───────────────────────────────────────── */

  /** His mouth (screen): the rig art's mouth (859 x 837 art, mouth at 112, 532; mirrored to face the party) on his drawn box. */
  #head(geo) { const D = geo.dragon; return D ? { x: D.x + D.w * (0.5 + 0.37 * geo.dir), y: D.y + D.h * 0.6 } : { x: geo.W * 0.3, y: geo.H * 0.35 }; }

  /**
   * oath-beat-roar (2026-12-12, the user on oath-full-v3: "The roar wave is weird. Maybe longer roar with multiple wave,
   * circular from the camera (other move has done this before)"). The precedent: Nidhogg's return roar (return-stage.js
   * paintRings + nidhogg-return.js ROAR; also Army of the Damned's two rings): rings of pale soul light out of his mouth,
   * near-circular (y 0.82) in the SCREEN plane (facing the camera, not laid on the floor), stronger on the side he faces,
   * growing with a slowing speed, alpha (1 - k)^2. Here in screen px over the dragon's shot, made longer: ROAR_WAVES.
   */
  #roar(s, geo) {
    const t = s.t, g = this.g, D = geo.dragon, fl = this.roarFlash, R = ROAR_WAVES;
    g.clear();
    fl.visible = false;
    if (!D || t < R.at || t >= R.at + (R.n - 1) * R.every + R.life) return;
    const hd = this.#head(geo), face = D.h * R.face, rEnd = geo.W * R.reach, fs = geo.dir >= 0 ? 0 : Math.PI;
    // a ring (or the arc of it round the facing side, +-span), as a polyline: n chords (sagitta < 0.3 px at 800 px)
    const ring = (cx, cy, rx, ry, a0, a1, n) => { for (let i = 0; i <= n; i++) { const an = a0 + ((a1 - a0) * i) / n, x = cx + Math.cos(an) * rx, y = cy + Math.sin(an) * ry; if (i) g.lineTo(x, y); else g.moveTo(x, y); } };
    for (let j = 0; j < R.n; j++) {
      const u = t - (R.at + j * R.every);
      if (u <= 0 || u >= R.life) continue;
      const k = u / R.life, r = face + ((rEnd - face) * k * (1 - 0.35 * k)) / 0.65, ry = r * R.squash;
      const a = (1 - k) * (1 - k) * (1 - 0.08 * j), w = Math.max(1.5, D.h * 0.016 * (1 - 0.6 * k));
      // the light round it (soft, wide), then the band all the way round (weak behind him), stronger toward the party
      g.lineStyle(w * 3.2, RING_GLOW, 0.22 * a); ring(hd.x, hd.y, r, ry, 0, Math.PI * 2, 128);
      g.lineStyle(w, SOUL, 0.3 * a); ring(hd.x, hd.y, r, ry, 0, Math.PI * 2, 128);
      g.lineStyle(w, SOUL, 0.35 * a); ring(hd.x, hd.y, r, ry, fs - 1.5, fs + 1.5, 48);
      g.lineStyle(w * 0.6, RING_HOT, 0.75 * a); ring(hd.x, hd.y, r * 0.996, ry * 0.996, fs - 0.95, fs + 0.95, 40);
      g.lineStyle(0);
    }
    // a flash in his mouth at each wave's birth (the first the strongest)
    let fa = 0, fk = 0;
    for (let j = 0; j < R.n; j++) { const u = t - (R.at + j * R.every); if (u >= 0 && u < 0.22) { const v = (1 - u / 0.22) * (j ? 0.5 : 0.8); if (v > fa) { fa = v; fk = u / 0.22; } } }
    if (fa > 0.003) { fl.visible = true; fl.position.set(hd.x, hd.y); fl.width = fl.height = D.h * (0.35 + 0.3 * fk); fl.alpha = fa; }
  }

  /* ── 3.0-4.8: orbs over the dragon's field ─────────────────────────── */

  #fieldOrbsOverDragon(s, geo) {
    const t = s.t, dir = geo.dir, W = geo.W;
    for (let i = 0; i < 4; i++) {
      const fragH = this.#fragH(geo, i), o = this.orbs[i], ph = s.orb[i].phase, p = this.#fragSpot(i, geo), shootAt = OATH_T.shoot + OATH_T.shootGap * i;
      const R0 = fragH * 0.13, chest = { x: p.x, y: p.y - fragH * 0.55 };
      if (ph === "collapse" || (ph === "hang" && t < shootAt)) {
        const grow = ease(clamp(prog(t, 3.0, 3.4) * 1.15)), hang = prog(t, OATH_T.hang[0], shootAt);
        const pull = ease(hang), tr = hang * 1.5;
        o.set({ x: chest.x - dir * fragH * 0.28 * pull + Math.sin(t * 61 + i) * tr, y: chest.y + Math.sin(t * 2.6 + i) * fragH * 0.02 + Math.cos(t * 53 + i) * tr,
          r: R0 * grow * (1 - 0.14 * pull), glow: 1 + 0.9 * pull, rate: 1 + 0.8 * pull, t });
      } else if (ph === "flight" && t < 4.8) {
        const k = prog(t, shootAt, shootAt + 0.16), start = chest.x - dir * fragH * 0.28;
        const dist = (dir > 0 ? W - start : start) + W * 0.35, x = start + dir * dist * k ** 2.2;
        if (k >= 1) { o.hide(); continue; }
        o.set({ x, y: chest.y, r: R0 * 0.86, tailAng: dir > 0 ? Math.PI : 0, tail: R0 * 3 + dist * 0.45 * Math.min(1, k * 3), glow: 1.6, rate: 2, t });
      } else o.hide();
    }
  }

  /* ── 4.8-5.2: the whip's smear ─────────────────────────────────────── */

  #whip(s, geo) {
    const t = s.t, { W, H } = geo, on = t >= OATH_T.whip[0] && t < 5.25;
    this.lWhip.visible = on;
    this.whipPlate.clear();
    if (!on) return;
    const wu = prog(t, OATH_T.whip[0], 5.2), a = Math.sin(Math.PI * Math.min(1, wu * 1.15)) * (t < 5.2 ? 1 : 0);
    // the scene darkens and greens under the smear (the field comes up under it, opaque at 5.17)
    this.whipPlate.beginFill(0x02140a, 0.55 * eio(t, 4.85, 5.1)).drawRect(-20, -20, W + 40, H + 40).endFill();
    for (let k = 0; k < this.whip.length; k++) {
      const q = WHIP[k], s2 = this.whip[k], run = (q.ph + wu * q.sp) % 1;
      s2.visible = a > 0.01;
      if (!s2.visible) continue;
      const len = W * q.len * (0.4 + 1.2 * wu);
      s2.position.set(W * (1.25 - 1.6 * run) + len, H * (0.04 + 0.92 * q.y)); s2.rotation = 0;
      s2.width = len; s2.height = q.w * (H / SK_H) * 2; s2.alpha = a * q.a;
    }
  }

  /* ── 5.2-7.0: the speed field ──────────────────────────────────────── */

  /** The party anchor A (the sketch's AX, AY): the centre of the heroes' chests in the party shot. */
  #anchor(geo) {
    const hs = geo.heroes.filter(Boolean);
    if (!hs.length) return { x: geo.W * 0.64, y: geo.H * 0.61 };
    return { x: hs.reduce((a, h) => a + h.chest.x, 0) / hs.length, y: hs.reduce((a, h) => a + h.chest.y, 0) / hs.length };
  }
  /**
   * The party shot, captured ONCE from the real view under the field: rendered into a texture from INSIDE the next
   * on-screen render's prerender (after the 3D camera's own prerender has moved the meshes to the placed shot: it only
   * does that for the on-screen render, battle-stage-3d-camera.js #prerender / renderingToScreen). Our layer is hidden
   * for that inner render only, so nothing flickers. The inner render's postrender puts the meshes back for the rest of
   * that one frame: the 2D placement shows for one frame UNDER the opaque field (invisible); the next frame is placed again.
   */
  #snapshot(kind = "party") {
    const r = canvas.app.renderer, scr = r.screen, dragon = kind === "dragon";
    const mk = () => PIXI.RenderTexture.create({ width: scr.width, height: scr.height, resolution: r.resolution || 1 });
    const rt = mk();
    if (dragon) { if (this.rtDragon) return; this.rtDragon = rt; } else { this.rt = rt; if (this.dash) this.rtMatte = mk(); }
    const fn = () => {
      if (!r.renderingToScreen || this.inSnap) return;
      try { r.off("prerender", fn); } catch { /* gone */ }
      this._snapFns.delete(fn);
      if (this.dropped) return;
      this.inSnap = true;
      this.root.visible = false;
      let key = null;
      try {
        if (!dragon && this.rtMatte) {
          // (oath-hit-backdrop) the party CUT OUT of the arena: the view twice, its backdrop covered by a plate, black then
          // white; the card keeps what is the same over both (the heroes, their rings, shadows, flames): no cave, no border.
          // The first render's postrender is held back: it would put the 3D camera's meshes back on their 2D spots before
          // the second (the second's postrender does it, as the one render did before).
          const a = performance.now();
          key = backdropPlate("fud-nidhogg-oath:key");
          if (key) {
            const p = screenToCanvas(-8, -8);
            key.position.set(p.x, p.y); key.width = (scr.width + 16) / p.k; key.height = (scr.height + 16) / p.k;
            key.tint = 0x000000;
            const emit = r.emit, own = Object.prototype.hasOwnProperty.call(r, "emit");
            const self = this;
            r.emit = function (ev, ...x) { if (ev === "postrender") { self.snapHeld = (self.snapHeld ?? 0) + 1; return false; } return emit.call(this, ev, ...x); };
            try { r.render(canvas.app.stage, { renderTexture: rt, clear: true }); } finally { if (own) r.emit = emit; else delete r.emit; }
            key.tint = 0xffffff;
            r.render(canvas.app.stage, { renderTexture: this.rtMatte, clear: true });
            this.matteMade = true;
          } else r.render(canvas.app.stage, { renderTexture: rt, clear: true });
          this.snapMs = +(performance.now() - a).toFixed(2);
        } else r.render(canvas.app.stage, { renderTexture: rt, clear: true });
        if (dragon) this.dragonSnapAt = this.t;
        else this.partyPics = [0.86, 0.93, 1].map((k) => { const s = new PIXI.Sprite(this.rt); s.k = k; this.lParty.addChild(s); return s; });
      }
      catch (e) { this.snapError = String(e?.message ?? e); }
      finally {
        dropPlate(key);
        this.root.visible = true; this.inSnap = false;
        // the outer (on-screen) render goes on: it renders to the screen again
        try { if (r.objectRenderer && "renderingToScreen" in r.objectRenderer) r.objectRenderer.renderingToScreen = true; else r.renderingToScreen = true; } catch { /* getter only */ }
      }
    };
    (this._snapFns ??= new Set()).add(fn);
    r.on("prerender", fn);
  }

  /* ── 3.0-9.4: the new orb dash (oath-dash.js) ───────────────────────── */

  /**
   * The dash: its lanes started (and warmed) on the first frame, fitted once the camera has held the dragon's view a frame
   * at 3.0 (the fragments where the collapse starts; the party shot is the show's PREDICTION, geo.partyPred), then drawn.
   */
  #dash(s, geo) {
    const d = this.dash, t = s.t, pred = geo.partyPred;
    if (!pred) return;
    const g = { ...geo, heroes: pred.heroes };
    if (!d.started) { const a = performance.now(); d.start(g); this.dashStartMs = +(performance.now() - a).toFixed(2); }
    // (oath-lag-fix) fitted DASH_PRECONF early (view already held at the end of pan1) so the Workers have rebuilt by 3.0
    if (!d.configured && t >= DASH_SHOW.start - DASH_PRECONF && t < DASH_SHOW.backOff - 0.1 && geo.viewStable) { d.configure(g); this.dashFitAt = t; }
    if (this.matteMade && this.matteRef == null) this.#measureMatte();
    const rt = (k) => (k === "dragon" ? this.rtDragon : k === "partyMatte" ? (this.matteRef != null ? this.rtMatte : null) : this.rt);
    try { d.frame(t, { shake: geo.shake, rt, matteRef: this.matteRef ?? 1, wantDragon: () => this.#snapshot("dragon") }); }
    catch (e) { this.dashError = String(e?.stack ?? e).slice(0, 400); console.warn("oath-fx: the dash threw", e); try { d.drop("threw"); } catch { /* gone */ } }
    this.#field(s);
  }
  /**
   * (oath-hit-backdrop) What the backdrop plate comes out as on screen (the frame after the snapshot, so the GPU is done):
   * the scene's lighting dims everything in the primary group (white -> 224 measured), so the matte's full see-through is
   * that, not 1; the still field (also in the primary group) is brightened by 1 / it so it shows as the dash drew it.
   * The largest white-minus-black of the four corners and the top middle (one of them is backdrop).
   */
  #measureMatte() {
    let ref = 1;
    try {
      const r = canvas.app.renderer, W = this.rt.width, H = this.rt.height;
      const px = (tex, x, y) => r.extract.pixels(tex, new PIXI.Rectangle(Math.round(x), Math.round(y), 1, 1));
      let m = 0;
      for (const [x, y] of [[4, 4], [W - 5, 4], [4, H - 5], [W - 5, H - 5], [W / 2, 4]]) {
        const a = px(this.rt, x, y), b = px(this.rtMatte, x, y);
        m = Math.max(m, b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      }
      ref = m / 255;
      if (!(ref >= 0.2 && ref <= 1)) ref = 1;
    } catch (e) { this.snapError = String(e?.message ?? e); ref = 1; }
    this.matteRef = +ref.toFixed(4);
  }
  /**
   * (oath-hit-backdrop) 7.31 -> 10.4: the dash's last field frame, still, laid UNDER the live heroes (over the arena's
   * backdrop) from the frame the back turns off until the lids are shut (full black at 10.4): the arena is never seen behind
   * them, and it is back under the shut lids. Screen-fixed, where the dash's back sprite was drawn.
   */
  #field(s) {
    const t = s.t;
    if (!this.fieldSp && !this.fieldDone) {
      const f = this.dash?.takeField?.();
      if (f) {
        // the primary group's light dims it (matteRef): brightened back here, before its first upload (opaque, PMA)
        const g = this.matteRef, data = f.tex.baseTexture?.resource?.data;
        if (g && g < 0.999 && data) { const k = 1 / g; for (let i = 0; i < data.length; i += 4) { data[i] = Math.min(255, data[i] * k); data[i + 1] = Math.min(255, data[i + 1] * k); data[i + 2] = Math.min(255, data[i + 2] * k); } }
        this.fieldSp = backdropPlate("fud-nidhogg-oath:field", f.tex);
        if (!this.fieldSp) { try { f.tex.destroy(true); } catch { /* gone */ } this.fieldDone = true; return; }
        this.fieldInfo = f; this.fieldAt = +t.toFixed(3);
      }
    }
    const sp = this.fieldSp;
    if (!sp) return;
    if (t >= DASH_SHOW.end || s.black >= 1) { dropPlate(sp, true); this.fieldSp = null; this.fieldDone = true; this.fieldGoneAt = +t.toFixed(3); return; }
    // the back sprite's placement (oath-dash #place: height fitted, centred across, mirrored with the dash) in canvas px
    const f = this.fieldInfo, k = f.H / f.BH, x0 = (f.W - f.BW * k) / 2;
    const p = screenToCanvas(f.mirror ? f.W - x0 : x0, 0);
    sp.position.set(p.x, p.y); sp.scale.set((f.mirror ? -k : k) / p.k, k / p.k);
  }
  /** The dash's clock for the hits: the frame on screen while the dash runs, else the show's. */
  #hitAge(i, s) {
    const d = this.dash;
    return d && d.configured && !d.dropped && d.dashT != null ? d.dashT - OATH_HITS[i] : s.hitAge[i];
  }

  #speed(s, geo) {
    const t = s.t, tt = tOf(t), { W, H } = geo, kx = W / SK_W, ky = H / SK_H, F = this.lSpeed;
    if (this.dash) {
      // the new dash: no speed field; only the party snapshot (the PARTY CARD) of the real view under the dash's opaque back
      F.visible = false;
      for (const o of this.fieldOrbs) o.hide();
      if (t >= 5.6 && t < DASH_SHOW.backOff && !this.rt) { this.A = this.#anchor(geo); try { this.#snapshot("party"); this.snapAt = t; } catch (e) { this.snapError = String(e?.message ?? e); this.snapAt = -1; } }
      return;
    }
    const on = t >= 4.95 && t < 7.0;
    F.visible = on;
    for (const o of this.fieldOrbs) if (!on) o.hide();
    if (!on) return;
    // the party anchor: from the party shot under the field (the camera cut at 5.2), fixed at the snapshot
    if (t >= 5.6 && !this.rt) { this.A = this.#anchor(geo); try { this.#snapshot(); this.snapAt = t; } catch (e) { this.snapError = String(e?.message ?? e); this.snapAt = -1; } }
    const A = this.A ?? { x: W * 0.64, y: H * 0.61 };
    F.alpha = eio(t, 4.95, 5.17);
    // 1-3 px irregular shake, rising
    const amp = (0.8 + 2.4 * prog(t, 5.3, 7.0)), sx = amp * (Math.sin(t * 61.7) + 0.6 * Math.sin(t * 113.3 + 1.3)) / 1.6, sy = amp * (Math.sin(t * 53.1 + 2) + 0.6 * Math.cos(t * 97.9)) / 1.6;
    F.position.set(sx, sy);
    this.plate.clear().beginFill(0x010503, 1).drawRect(-40, -40, W + 80, H + 80).endFill();
    this.wash.visible = true; this.wash.width = W + 80; this.wash.height = H + 80; this.wash.position.set(-40, -40); this.wash.alpha = 1;
    this.vig.visible = true; this.vig.width = W + 80; this.vig.height = H + 80; this.vig.position.set(-40, -40); this.vig.alpha = 0.4 + 0.2 * (1 - eio(tt, 6.2, 7.0));

    const sw = eio(tt, 5.8, 6.9), vp = { x: lerp(VX * kx, A.x, sw), y: lerp(VY * ky, A.y, sw) }, bo = eio(tt, 5.9, 6.6);
    const lt0 = Math.max(0, tt - 5.2), sxk = prog(tt, 6.2, 6.9), lt = lt0 - 0.7 * (0.7 * (sxk ** 3 - sxk ** 4 / 2) + Math.max(0, tt - 6.9));
    this.nebula.visible = true; this.nebula.position.set(lerp(W * 0.55, A.x, sw), lerp(H * 0.55, A.y, sw)); this.nebula.width = W * 1.3; this.nebula.height = H * 1.1; this.nebula.alpha = 0.55;

    // side view: floor lines + 5 ray layers out of the far-left point; slides right and fades as the camera swings
    const sideA = 1 - eio(tt, 6.0, 6.8), dx = eio(tt, 5.9, 6.8) * W * 0.5;
    this.lSide.visible = sideA > 0.01; this.lSide.alpha = sideA; this.lSide.position.set(dx, 0);
    if (this.lSide.visible) {
      for (let i = 0; i < 16; i++) {
        const b = this.floorLines[i], ang = 0.03 + i * 0.03 + (i % 3) * 0.006;
        b.visible = true; b.position.set(VX * kx + Math.cos(ang) * 300 * kx, VY * ky + Math.sin(ang) * 300 * kx); b.rotation = ang;
        b.width = 1400 * kx; b.height = (1 + i * 0.35) * 2.2 * ky; b.alpha = 0.05 + i * 0.012;
      }
    }
    for (let k = 0; k < 5; k++) {
      const c = RAYS[k], L = this.rayLayers[k];
      L.c.visible = sideA > 0.01; L.c.alpha = sideA; L.c.position.set(dx, 0);
      if (!L.c.visible) continue;
      for (let j = 0; j < c.list.length; j++) {
        const q = c.list[j], b = L.list[j], fr = (q.u + lt * c.sp) % 1, d0 = c.lo + fr * (c.hi - c.lo) * 0.7, d1 = d0 + q.len, fade = Math.sin(Math.PI * fr);
        const w = 0.5 + c.w * ((d0 + d1) / 2600) * (q.wr + q.wr2) / 2;
        b.visible = true; b.position.set((VX + Math.cos(q.ang) * d0) * kx, (VY + Math.sin(q.ang) * d0) * ky);
        b.rotation = Math.atan2(Math.sin(q.ang) * ky, Math.cos(q.ang) * kx); b.width = q.len * kx; b.height = Math.max(1, w * 2.4 * ky); b.alpha = c.a * q.am * fade * 1.25;
      }
    }
    // chase view: rays fanning out of the sliding vanishing point
    const chA = eio(tt, 5.8, 6.4) * (1 - eio(tt, 6.7, 7.0));
    this.lChase.visible = chA > 0.01;
    if (this.lChase.visible) {
      for (let j = 0; j < CHR.length; j++) {
        const q = CHR[j], b = this.chase[j], fr = (q.u + lt * q.sp * 0.9) % 1, r0 = (30 + fr * fr * 1500) * kx, r1 = r0 + (25 * kx + r0 * 0.4);
        b.visible = true; b.position.set(vp.x + Math.cos(q.ang) * r0, vp.y + Math.sin(q.ang) * r0); b.rotation = q.ang;
        b.width = r1 - r0; b.height = Math.max(1, (0.6 + r0 * 0.005 * q.wr) * 2.4); b.alpha = chA * q.am * Math.sin(Math.PI * fr) * 0.8;
      }
    }
    this.vpGlow.visible = chA > 0.01; this.vpGlow.position.set(vp.x, vp.y); this.vpGlow.width = this.vpGlow.height = (160 + 200 * chA) * kx; this.vpGlow.alpha = 0.3 * chA;

    // the party shot grows out of A, head-on (the snapshot scaled about A, a soft elliptical window that opens to the full view)
    const sc = 0.05 + 0.95 * Math.pow(prog(tt, 6.1, 7.0), 2.4), aP = eio(tt, 6.05, 6.5);
    this.lParty.visible = !!this.partyPics && aP > 0.01;
    this.partyMask.visible = this.lParty.visible;
    if (this.lParty.visible) {
      for (const p of this.partyPics) {
        const s2 = sc * (sc < 1 ? p.k : 1);
        p.scale.set(s2 * (W / this.rt.width), s2 * (H / this.rt.height));
        p.position.set(A.x * (1 - s2) - sx, A.y * (1 - s2) - sy);
        p.alpha = p.k < 1 ? (sc < 1 ? 0.2 : 0) : 1;
      }
      this.lParty.alpha = aP;
      // the window's soft rim stays inside the picture until it is nearly full size, then opens past the screen
      const ry = 0.5 * H * sc * lerp(0.95, 2.8, prog(sc, 0.85, 1) ** 1.5), cx = A.x + (W / 2 - A.x) * sc, cy = A.y + (H / 2 - A.y) * sc;
      this.partyMask.position.set(cx - sx, cy - sy); this.partyMask.width = 2 * ry * (W / H); this.partyMask.height = 2 * ry;
    }

    // the four orbs: side lanes at four depths -> fanning out of A onto their heroes
    for (let i = 0; i < 4; i++) {
      const o = this.fieldOrbs[i], so0 = ORBS[i], hit = HIT_TT[i];
      if (tt >= hit) { o.hide(); continue; }
      const sl = this.#sideOrb(i, tt, kx, ky);
      const T_ = this.#heroPt(i, geo), so = Math.pow(prog(tt, 6.0, hit), 1.7);
      const cx = A.x + (T_.x - A.x) * so, cy = A.y + (T_.y - A.y) * so;
      const x = lerp(sl.x, cx, bo), y = lerp(sl.y, cy, bo), r = lerp(sl.r, T_.ht * 0.1 * (0.5 + 0.5 * so), bo);
      const tl = lerp(sl.tl, 50 * kx + T_.ht * 0.5 * so, bo);
      const a0 = Math.atan2(VY * ky - sl.y, VX * kx - sl.x), a1 = Math.atan2(cy - A.y, cx - A.x);
      let d = a1 - a0; d = Math.atan2(Math.sin(d), Math.cos(d));
      o.soft(i === 3 ? 5 * (1 - bo) : 0);
      // drive: the orbs fly while the field streams past them (side view: they hold their lanes on screen)
      o.set({ x, y, r, tailAng: a0 + d * bo, tail: tl, a: so0.a, glow: 1.2, rate: 2.2, t: tt, drive: tl * 3 });
    }
  }
  /** Side-view orb i (the sketch's orbList): enters from the right, drifts, bobs. */
  #sideOrb(i, tt, kx, ky) {
    const o = ORBS[i], lt = Math.max(0, tt - OATH_T.speedField[0]);
    return { x: (o.x + 400 * Math.pow(1 - eio(lt, 0.05 + 0.12 * i, 0.9 + 0.12 * i), 2) + 45 * Math.sin(lt * 1.3 + i * 1.7)) * kx, y: (o.y + 16 * Math.cos(lt * 1.7 + i * 2.3)) * ky, r: o.r * ky, tl: o.tl * kx };
  }
  /** Hero i's strike point (the chest) and height, screen px. */
  #heroPt(i, geo) {
    const h = geo.heroes[i];
    return h ? { x: h.chest.x, y: h.chest.y, ht: h.rect.h } : { x: geo.W * (0.3 + 0.15 * i), y: geo.H * 0.55, ht: geo.H * 0.4 };
  }

  /* ── 7.0-7.8: the strikes ──────────────────────────────────────────── */

  #hits(s, geo) {
    const t = s.t, tt = tOf(t), heroes = geo.heroes, { W, H } = geo, A = this.A ?? this.#anchor(geo);
    this.hitDark.clear(); this.hitRing.clear();
    let dark = 0;
    const dash = this.dash;
    for (let i = 0; i < 4; i++) {
      let h = heroes[i], T_ = this.#heroPt(i, geo);
      const age = this.#hitAge(i, s);
      // the new dash: no orb here (the dash draws it); until 7.31 the party is the CARD, so the hit lands where the card shows it
      if (dash) {
        this.topOrbs[i].hide();
        if (h && dash.mapping) {
          // (WP5b3) mapped from the SNAPSHOT's hero (the predicted party shot = what the card shows, unshaken), not the live
          // rect: the live view under the card is already shaken (look-point nudge from 7.0), the card camera shakes again
          const p = geo.partyPred?.heroes?.[i] ?? h;
          const c = dash.cardMap(p.chest.x, p.chest.y), R = dash.cardRect(p.rect);
          if (c) { T_ = { x: c.x, y: c.y, ht: R.h }; h = { ...h, rect: R }; }
        }
      }
      // the orb, after the field: still fanning in onto its hero
      const o = this.topOrbs[i];
      // at 7.0 the orb over the real view takes over the field orb's motion and live puffs (no restart of the trail)
      if (dash) { /* (no top orbs) */ }
      else if (t < 7.0) this.inherited[i] = false;
      else if (!this.inherited[i]) { this.inherited[i] = true; o.inherit(this.fieldOrbs[i]); }
      const rem = tt - HIT_TT[i];
      if (dash) { /* (no top orbs) */ }
      else if (t >= 7.0 && rem < 0) {
        const so = Math.pow(prog(tt, 6.0, HIT_TT[i]), 1.7), cx = A.x + (T_.x - A.x) * so, cy = A.y + (T_.y - A.y) * so;
        const tl = (50 * W) / SK_W + T_.ht * 0.5 * so;
        o.set({ x: cx, y: cy, r: T_.ht * 0.1 * (0.5 + 0.5 * so), tailAng: Math.atan2(cy - A.y, cx - A.x), tail: tl, glow: 1.2, rate: 2.2, t: tt, drive: tl * 3 });
      } else if (t >= 7.0 && rem < REMNANT) {
        // the stop: the head held on the chest, shrinking into it, its flame swinging past the stop (the springs) as it goes
        const k = rem / REMNANT;
        o.set({ x: T_.x, y: T_.y, r: T_.ht * 0.1 * (1 - 0.55 * k), a: (age >= 0 && age < HF ? 0.55 : 1) * (1 - k) ** 1.3, glow: 1.2 * (1 - k), rate: 2.2, t: tt });
      } else o.hide();
      const burst = this.bursts[i], sil = this.#heroSprite(this.sils, i, h?.tex, this.lSil, SIL);
      const inHit = !!h && age >= 0 && age < HF;
      burst.visible = inHit; if (sil) sil.visible = inHit;
      if (inHit) {
        const k = age / HF;
        if (dash) dash.noteHit(i, T_);
        dark = Math.max(dark, 0.45 * (1 - k * 0.6));
        burst.position.set(T_.x, T_.y); burst.width = burst.height = (2 * T_.ht * (0.9 + 0.35 * k)) / 0.62; burst.alpha = 1 - 0.3 * k;
        burst.rotation = i * 1.7;
        if (sil) { OathFx.#lay(sil, h.rect, 1, h.mirror); sil.alpha = k < 0.7 ? 1 : 0.6; }
      }
      // the entry: a soul-green flash spreading over the body from the chest, a glow, a ring on the floor
      const e = age - HF, p = prog(e, 0, ENTRY), fl = this.#heroSprite(this.flash, i, h?.tex, this.lFlash, SOUL);
      const cg = this.chestGlow[i], onE = !!h && e >= 0 && e < ENTRY + 0.4;
      if (fl) {
        fl.visible = !!h && e >= 0 && p < 1;
        if (fl.visible) {
          if (!this.flashMask[i]) { const m = new PIXI.Sprite(this.T.disc); m.anchor.set(0.5); this.lFlash.addChild(m); this.flashMask[i] = m; fl.mask = m; fl.blendMode = ADD(); }
          const m = this.flashMask[i], R = h.rect.h * (0.15 + 1.6 * ease(clamp(e / 0.2)));
          m.visible = true; m.position.set(T_.x, T_.y); m.width = m.height = R * 2;
          OathFx.#lay(fl, h.rect, 1, h.mirror); fl.alpha = 0.95 * (1 - p) ** 1.2;
        } else if (this.flashMask[i]) this.flashMask[i].visible = false;
      }
      cg.visible = onE && p < 1;
      if (cg.visible) { cg.position.set(T_.x, T_.y); cg.width = cg.height = T_.ht * 1.6; cg.alpha = 0.55 * (1 - p); }
      if (onE) {
        const kk = prog(e, 0, ENTRY + 0.4), R = h.rect, cx = R.x + R.w / 2, fy = R.y + R.h * 0.98, rx = R.h * (0.18 + 0.95 * ease(kk)), ra = 1 - kk;
        this.hitRing.lineStyle(Math.max(3, R.h * 0.035), SOUL_DEEP, 0.45 * ra).drawEllipse(cx, fy, rx, rx * 0.27);
        this.hitRing.lineStyle(Math.max(1.5, R.h * 0.011), WHITE_GREEN, 0.95 * ra).drawEllipse(cx, fy, rx, rx * 0.27).lineStyle(0);
      }
    }
    if (dark > 0) this.hitDark.beginFill(0x000a04, dark).drawRect(-20, -20, W + 40, H + 40).endFill();
  }

  /* ── 7.8 s on: the WP2 placeholders (WP4 / WP5 replace them) ───────── */

  #later(s, geo) {
    const t = s.t, { W, H } = geo;
    this.#bodies(s, geo);
    this.#chains(s, geo);

    // ── dizzy 7.8-10.4 / eyes opening 15.4-17.9: the dizzy filter on the stage (sway, ghosts, split, drain, blur AND the
    //    eyelids, drawn in its pass); one per window, destroyed at the window's end (full black / eyes open) ──
    // the new dash: the filter's shader is compiled ahead, not on the hit-1 frame (7.0) where it is first made. (WP5b3) On
    // the show's first fx frame (the rest view, held still until the camera starts at 0.5 s): the ~86 ms compile was a
    // visible hitch at 6.5-6.7 mid-dash. A late joiner warms on its own first frame.
    // (WP6) Made ahead while the battle is on (prepareOathFx): then this takes the record and costs nothing.
    if (this.dash && !this.dzWarm && !this.dz && t < DZ_T.blurFrom) this.dzWarm = { ...warmDizzyProgram(), at: this.t };
    const dp = this.dizzyFail ? null : dizzyParams(t, s, W, H, DZ_T);
    const win = dp ? (t < DZ_T.eyes[0] ? 1 : 2) : 0;
    if (this.dz && this.dzWin !== win) { this.dz.destroy(); this.dz = null; }
    if (win && !this.dz) {
      try { this.dz = new DizzyFilter(canvas.app.stage); this.dzWin = win; this.dzMade = (this.dzMade ?? 0) + 1; }
      catch (e) { this.dizzyFail = String(e?.message ?? e); this.dz = null; }
    }
    if (this.dz) this.dz.set(dp);

    // (fallback only when the filter cannot be made: a plain darken + two black bars)
    this.dark.clear();
    this.lids.clear();
    if (!this.dizzyFail) return;
    const dk = Math.max(0.4 * s.dizzy, 0.45 * s.blur);
    if (dk > 0.001) this.dark.beginFill(0x000000, dk).drawRect(-20, -20, W + 40, H + 40).endFill();
    if (s.lid > 0.001 && s.black < 1) {
      const hh = (H / 2) * Math.min(1.02, s.lid * 1.02);
      this.lids.beginFill(0x000000, 1).drawRect(-20, -20, W + 40, hh + 20).drawRect(-20, H - hh, W + 40, hh + 20).endFill();
    }
  }


  /* ── WP5: the soul-flame bodies (10.4 s on) ─────────────────────────── */

  #bodies(s, geo) {
    const t = s.t, on = s.bodies > 0.001, heroes = geo.heroes;
    // capture one hero per frame from just after the black, then bake under a per-frame budget (a rig jumping past the
    // black: everything at once)
    if (on && t >= OATH_T.dizzy[1] + 0.05 && geo.wt && geo.rest) {
      const rush = t >= OATH_T.lidsOpen[0][0] - 0.1;
      let spent = false;
      for (let i = 0; i < 4 && !spent; i++) {
        const h = heroes[i];
        if (this.bodyFire[i] || this.bodyView[i] || !h?.token) continue;
        // the particle fire, baked ahead: placed here at no per-frame bake cost (else the old flame below, as before)
        // (oath-v5-fix) one particle body a frame (its view made and uploaded on that frame), not all four at once
        if (!this.bodyMode[i] && this.#bodyParticle(i, h, geo)) { spent = !rush; continue; }
        this.bodyFire[i] = new BodyFire(h.token, i);
        this.bodyFire[i].capture(h.rect, geo.wt, geo.wt.a, geo.rest);
        spent = !rush;
      }
      if (!this.dep && this.bodyFire.every((f, i) => f || this.bodyView[i] || !heroes[i]?.token)) this.dep = this.#departure(geo);
      if (!spent) for (const f of this.bodyFire) { if (f?.state === "bake") { f.bake(rush ? Infinity : 3); if (!rush) break; } }
    }
    for (let i = 0; i < 4; i++) {
      const h = heroes[i], f = this.bodyFire[i], sp = this.bodySp[i], pv = this.bodyView[i];
      const gl = this.bodyGlow[i] ?? (this.bodyGlow[i] = (() => { const g = new PIXI.Sprite(this.glow); g.anchor.set(0.5); g.tint = SOUL_DEEP; g.blendMode = ADD(); this.lBody.addChildAt(g, 0); return g; })());
      const ok = on && !!h && (!!pv || f?.state === "done");
      sp.visible = ok && !pv;
      if (ok && !pv) { f.place(sp, h.rect, t); sp.alpha = s.bodies; }
      if (pv) {
        if (ok) {
          // BodyFire.place's rule: the art's box by fractions of the drawn mesh rect (measured at the placing), feet = local origin
          const B = this.bodyFr[i], r = h.rect, S = pv.loop.sil, bx = r.x + B.fr.x * r.w, by = r.y + B.fr.y * r.h, px = (B.fr.w * r.w) / S.w, py = (B.fr.h * r.h) / S.h;
          pv.set(t, B.flip ? bx + (S.w + S.x) * px : bx - S.x * px, by - S.y * py, B.flip ? -px : px, py, s.bodies);
        } else pv.hide();
      }
      // the stand-in while its flame still bakes (or could not be made): the tinted sprite
      const b = this.#heroSprite(this.bodies, i, h?.tex, this.lBody, SOUL);
      if (b) { b.visible = on && !!h && !ok; if (b.visible) { OathFx.#lay(b, h.rect, 1, h.mirror); b.alpha = 0.92 * s.bodies; } }
      gl.visible = on && !!h;
      if (gl.visible) { gl.position.set(h.chest.x, h.rect.y + h.rect.h * 0.55); gl.width = h.rect.w * 1.5; gl.height = h.rect.h * 1.1; gl.alpha = 0.32 * s.bodies; }
    }
  }
  /**
   * Hero i's soul body with the PARTICLE fire (decided once, on its placing frame): its art measured where it is drawn now
   * (BodyFire.capture's measure: fieldSil at the rest density through the stage transform) against the loop's silhouette.
   * false = the old flame (switch off, loop not ready, or the art no longer matches the loop's: logged).
   */
  #bodyParticle(i, h, geo) {
    const tok = h.token, id = tok.id;
    if (!oathWantsParticle(id)) { this.bodyMode[i] = "off"; return false; }
    const loop = oathFireLoop(id), no = (why) => { this.bodyMode[i] = "none"; this.fireLog.push({ at: +this.t.toFixed(2), what: `body${i}`, why }); console.warn(`oath-fx: ${tok.name}'s soul body burns with the OLD flame (particle fire ${why})`); return false; };
    if (!loop) return no(oathFireWhy(id));
    try {
      const rect = h.rect, wt = geo.wt, D0 = geo.rest, m = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(tok)?.m ?? 1;
      const S0 = fieldSil(tok, D0 / m, true);
      if (!S0 || S0.w !== loop.sil.w || S0.h !== loop.sil.h) return no(`art ${S0 ? `${S0.w}x${S0.h}` : "none"} vs loop ${loop.sil.w}x${loop.sil.h}`);
      const f = m / D0, k = wt.a, tl = wt.apply(new PIXI.Point(S0.x * f, S0.y * f));
      const fr = { x: (tl.x - rect.x) / rect.w, y: (tl.y - rect.y) / rect.h, w: (S0.w * f * k) / rect.w, h: (S0.h * f * k) / rect.h };
      const v = new OathFireView(loop, { body: true, phase: i * 7, half: i % 2 === 1, name: `fud-oath-body-fire:${i}` });
      this.lBody.addChild(v.back, v.front);
      try { v.prime(canvas.app?.renderer, this.t); } catch { /* uploaded on its first drawn frame instead */ }
      this.bodyView[i] = v; this.bodyFr[i] = { fr, flip: ((tok.mesh?.scale?.x ?? 1) < 0 ? -1 : 1) !== loop.cap.flip };
      this.bodyMode[i] = "particle";
      return true;
    } catch (e) { return no(`placing threw: ${String(e?.message ?? e)}`); }
  }
  /** Hero i's drawn silhouette box (screen): from its capture, else a guess inside the mesh rect. */
  #silBox(i, h) {
    const f = this.bodyFire[i]?.fr ?? this.bodyFr[i]?.fr, r = h.rect;
    return f ? { x: r.x + f.x * r.w, y: r.y + f.y * r.h, w: f.w * r.w, h: f.h * r.h } : { x: r.x + 0.2 * r.w, y: r.y + 0.1 * r.h, w: 0.6 * r.w, h: 0.9 * r.h };
  }
  /**
   * The chains' common departure (unit, world = screen direction): up and toward the Crystal's side, steep enough that
   * every chain passes over the heads of the heroes on that side (parallel chains never cross). Once, on the party shot.
   */
  #departure(geo) {
    const dir = geo.dir || 1, hs = geo.heroes;
    let tan = Math.tan((24 * Math.PI) / 180);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      if (i === j || !hs[i] || !hs[j]) continue;
      const c = hs[i].chest, b = this.#silBox(j, hs[j]), edge = dir > 0 ? b.x + b.w : b.x, dx = dir > 0 ? c.x - edge : edge - c.x;
      if (dx <= 4) continue;
      const rise = c.y - (b.y - 0.07 * b.h);
      if (rise > 0) tan = Math.max(tan, rise / dx);
    }
    const th = Math.min(Math.atan(tan), (62 * Math.PI) / 180);
    return { x: -dir * Math.cos(th), y: -Math.sin(th), deg: +((th * 180) / Math.PI).toFixed(1) };
  }

  /* ── WP5: the chains, their pulses, the Crystal drinking (15.4 s on) ── */

  #chains(s, geo) {
    const t = s.t, heroes = geo.heroes, wt = geo.wt, { W, H } = geo;
    const on = s.chains > 0.001 && !!geo.soul && !!wt;
    if (!on) {
      for (const c of this.chains) c.hide();
      for (const p of this.pulses) p.hide();
      this.coreGlow.visible = this.coreFlash.visible = false;
      this.paths = [null, null, null, null];
      return;
    }
    const k = wt.a, inv = (p) => ({ x: (p.x - wt.tx) / wt.a, y: (p.y - wt.ty) / wt.d }), soulW = inv(geo.soul);
    if (!this.dep) this.dep = this.#departure(geo);
    const pw = (PULSE_H * H) / (geo.close || k * 3.2);        // the followed knot's diameter, world px
    const depth = eio(t, 19.8, 21.0) * (1 - eio(t, ...ZOOM_OUT)), F = { x: W / 2, y: H / 2 };
    // place the chests across the departure line (0 = inside the arch .. 3 = outside); its outward normal is up-right
    const nrm = { x: -this.dep.y * (geo.dir || 1), y: this.dep.x * (geo.dir || 1) }, rank = [];
    // (continuous, not a sort: the 3D shot morphs into the 2D close-up under the push and an order swap would jump)
    const offs = heroes.map((h, i) => (h ? { i, o: h.chest.x * nrm.x + h.chest.y * nrm.y } : null)).filter(Boolean);
    const mo = offs.reduce((p, e) => p + e.o, 0) / Math.max(1, offs.length), mx = Math.max(1e-6, ...offs.map((e) => Math.abs(e.o - mo)));
    for (const e of offs) rank[e.i] = 1.5 + (1.5 * (e.o - mo)) / mx;
    // artery: each chain's vessel by its rank's order, fixed once (a later order swap under the 3D->2D morph would jump)
    if (this.layout === "artery" && !this.vessel) {
      const ord = offs.map((e) => e.i).sort((p, q) => rank[p] - rank[q]);
      this.vessel = [0, 1, 2, 3].map((i) => { const r = ord.indexOf(i); return r < 0 ? i : r + (4 - ord.length); });
    }
    for (const i of [0, 2, 3, 1].filter((j) => j !== OATH_FOLLOW).concat(OATH_FOLLOW)) {
      const h = heroes[i];
      if (!h) { this.chains[i].hide(); this.pulses[i].hide(); this.paths[i] = null; continue; }
      const a = inv(h.chest), dir = geo.dir || 1;
      let path;
      if (this.vessel) path = this.paths[i] = arteryPath(a, soulW, this.dep, i, dir, this.vessel[i]);
      else {
        // nested arcs: the chain further out (up-right of the departure line) stays outside all the way round, its last
        // leg turned further to the far side and its end further out on the core (fan + end offset by that rank)
        const c = (rank[i] ?? 1.5) - 1.5, fan = -dir * c * 0.13, bd = arriveDir(dir, fan);
        const end = { x: soulW.x + bd.y * dir * c * 16, y: soulW.y - bd.x * dir * c * 16 };
        path = this.paths[i] = chainPath(a, end, this.dep, i, dir, fan);
      }
      const follow = i === OATH_FOLLOW, q = follow ? 1 : 1 - 0.3 * depth;
      this.chains[i].draw(path, { wt, alpha: s.chains * (follow ? 1 : 1 - 0.55 * depth), q, F, W, H });
      // its pulse: forms at the chest, runs up, sinks into the core (the others out of step, PULSE_DELAY later)
      const st = follow ? s : oathState(t - PULSE_DELAY[i]), u = st.pulse;
      if (t < OATH_T.form[0] + PULSE_DELAY[i] || u >= 0.999) { this.pulses[i].hide(); continue; }
      const p = path.pulseAt(u), sink = prog(u, 0.96, 1);
      let X = wt.a * p.x + wt.tx, Y = wt.d * p.y + wt.ty;
      if (q !== 1) { X = F.x + (X - F.x) * q; Y = F.y + (Y - F.y) * q; }
      this.pulses[i].set(X, Y, pw * k * q * (follow ? 1 : 0.62) * Math.max(0.12, st.pulseForm) * (1 - 0.8 * sink), p.ang, s.chains * (1 - sink), t, clamp(u * 40));
    }
    // the core drinking: a soft green light spilling out (eased off before the hand-back), a flash per arrival.
    // (oath-beat-roar, 2026-12-12: a FIXED size now, the user: "the crystal and soul orb won't expand"; the one beat is
    //  the Crystal's ghosts, crystal-heartbeat.js OATH_BEAT)
    const gk = s.swell * (1 - eio(t, 30.2, 31.5)), S = geo.soul;
    this.coreGlow.visible = gk > 0.003;
    if (this.coreGlow.visible) { this.coreGlow.position.set(S.x, S.y); this.coreGlow.width = this.coreGlow.height = 420 * k * 0.7; this.coreGlow.alpha = 0.6 * gk; }
    let fa = 0;
    for (let i = 0; i < 4; i++) { const age = t - (OATH_T.arrive1 + PULSE_DELAY[i]); if (heroes[i] && age >= 0 && age < 0.5) fa = Math.max(fa, 1 - age / 0.5); }
    this.coreFlash.visible = fa > 0.003;
    if (this.coreFlash.visible) { this.coreFlash.position.set(S.x, S.y); this.coreFlash.width = this.coreFlash.height = pw * k * 2.6; this.coreFlash.alpha = 0.9 * fa; }   // (a brightening only: no growth, as the sketch's flicker)
  }

  /** Light status for rigs. */
  status() {
    const r = (q) => q && { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.w), h: Math.round(q.h) };
    return { dizzy: { on: !!this.dz, win: this.dz ? this.dzWin : 0, made: this.dzMade ?? 0, fail: this.dizzyFail ?? null }, fireBaked: !!this.fire.frames, fireFrames: this.fire.i, bakeMs: +this.fire.bakeMs.toFixed(1), snapAt: this.snapAt, snapOk: !!this.partyPics, snapError: this.snapError ?? null,
      A: this.A && { x: Math.round(this.A.x), y: Math.round(this.A.y) }, dragon: r(this.geo?.dragon), heroes: (this.geo?.heroes ?? []).map((h) => r(h?.rect)),
      bodies: this.bodyFire.map((f) => f && { st: f.state, n: f.i, ms: +f.ms.toFixed(1), sil: f.S ? [f.S.w, f.S.h] : null, err: f.err ?? undefined }),
      particle: { frags: [...this.fragFireMode], bodies: [...this.bodyMode], uploads: [...this.fragFire, ...this.bodyView].map((v) => v?.uploads ?? 0), log: this.fireLog.slice() },
      layout: this.layout, vessel: this.vessel?.map((v) => ARTERY[v]?.name) ?? null,
      dep: this.dep?.deg ?? null, chainLen: this.paths.map((p) => (p ? Math.round(p.len) : null)), links: this.chains.map((c) => c.nVisible ?? 0),
      soul: this.geo?.soul ? { x: Math.round(this.geo.soul.x), y: Math.round(this.geo.soul.y) } : null,
      orbFire: { live: this.allOrbs().reduce((a, o) => a + o.puffs.live, 0), made: this.allOrbs().reduce((a, o) => a + o.puffs.made, 0),
        pool: this.allOrbs().reduce((a, o) => a + o.puffs.p.length, 0), lean: this.allOrbs().map((o) => (o.c.visible ? o.lean() : null)) },
      frags: (this.geo?.frags ?? []).map((f) => f && { real: !!f.real, ...r(f.rect), err: f.err ?? undefined }),
      dashMode: this.dashMode, dash: this.dash?.status?.() ?? null, dashFitAt: this.dashFitAt ?? null, dragonSnapAt: this.dragonSnapAt ?? null,
      dzWarm: this.dzWarm ?? null, dashError: this.dashError ?? null, texMs: this.texMs ?? null, dashStartMs: this.dashStartMs ?? null, prof: this.prof ?? null,
      cutout: { matte: !!this.matteMade, snapMs: this.snapMs ?? null, held: this.snapHeld ?? 0, fieldAt: this.fieldAt ?? null, fieldOn: !!this.fieldSp, fieldGoneAt: this.fieldGoneAt ?? null } };
  }

  /**
   * Everything made here, gone (idempotent). The hero textures belong to their meshes: not destroyed (the fragments' crop
   * textures are ours: destroyed without their base).
   */
  drop() {
    if (this.dropped) return;
    this.dropped = true;
    try { this.dz?.destroy(); } catch { /* gone */ } this.dz = null;
    // the particle fire views first: their buffer textures are theirs (the root's destroy below keeps textures)
    for (const v of [...this.fragFire, ...this.bodyView]) { try { v?.destroy(); } catch { /* gone */ } }
    this.fragFire = [null, null, null, null]; this.bodyView = [null, null, null, null];
    try { this.root.parent?.removeChild(this.root); } catch { /* gone */ }
    for (const f of this.fragCm) { try { f?.destroy(); } catch { /* gone */ } }
    for (const o of [...this.orbs, ...this.fieldOrbs, ...this.topOrbs]) { try { o.blur?.destroy(); } catch { /* gone */ } }
    const bents = [...this.orbs, ...this.fieldOrbs, ...this.topOrbs].map((o) => o.bent);
    try { this.lParty.mask = null; } catch { /* gone */ }
    for (const fn of this._snapFns ?? []) { try { canvas.app.renderer.off("prerender", fn); } catch { /* gone */ } }
    this._snapFns?.clear();
    try { this.dash?.drop("show over"); } catch { /* gone */ }
    try { this.root.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    for (const b of bents) { try { b.mat.destroy(); } catch { /* gone */ } try { b.geom.destroy(); } catch { /* gone */ } }
    for (const tx of this.fragTex) { try { tx?.destroy(false); } catch { /* gone */ } }
    for (const tx of Object.values(this.T)) { try { tx.destroy(true); } catch { /* gone */ } }
    try { this.fire.destroy(); } catch { /* gone */ }
    for (const f of this.bodyFire) { try { f?.destroy(); } catch { /* gone */ } }
    this.bodyFire = [null, null, null, null]; this.paths = [null, null, null, null];
    try { this.rt?.destroy(true); } catch { /* gone */ }
    try { this.rtDragon?.destroy(true); } catch { /* gone */ }
    try { this.rtMatte?.destroy(true); } catch { /* gone */ }
    dropPlate(this.fieldSp, true); this.fieldSp = null;   // (in the primary group, not under the root)
    this.rt = null; this.rtDragon = null; this.rtMatte = null;
  }
}
