// ============================================================================
// The Dragon King's Ascension: the show (every client). GATE 3a = CAMERA BLOCKOUT (2026-12-12): the camera, the cuts
// and the timing (approved v3, locked). GATE 4 = DETAIL (2026-12-12): the white's look (ASC_LOOK: a layered halo + god
// rays + a flood with a bloom front, drawn BEHIND the tokens; the Crystal whitening and leaking light from its cracks,
// crystal-render ASC_LOOK via the hold's ascWhite / ascCracks), the silhouettes' rim on the body only (no ground-shadow
// ellipse), their rims flaring then swallowed white, and the sound: the roar only (ascSfx). The full-screen white / black
// plates stay plain; the text (text v2, 2026-12-13: four lines in one at a time, then burnt away bottom-left -> top-right
// by the soul-green fire) is ascension-text.js. His eyes are the battle opening's own painter (crack-out-eyes.js drawEyes, as is).
// The clock + beat table: nidhogg-ascension.js (pure). The rules (the loss) stay in boss-cycle.js ascend(): this show
// is presented from its seam (transition "nidhogg-ascension", capped) and the loss follows its end.
//
// Camera (3D placed shot, battle-stage-3d-rules placedCamera / placedRig):
//   0.0-0.6  the battle framing (the 2D view eased to the rest view), the HUD out
//   0.6-4.2  stand 0 -> 1: ONE orbit move round the Crystal to a camera standing BEHIND THE PARTY (on the line from the
//            Crystal through the party's middle, `back` m behind it, `eye` m up), looking at the Crystal's soul; the
//            lens fits the party (all four) to `fitW` of the width. On the way the heroes darken to black silhouettes
//            (their backs: a filter, alpha kept, a rim of the Crystal's light) and are mirrored once fully black.
//   4.3-5.8  his eyes open above / behind the Crystal and hold, before the white spreads
//   5.8-7.4  the white spreads; the lens x `pushLens` (stand point slides `pushK` toward the party)
//   7.4-9.2  four hard face cuts (2D cards of their battle sprites, nearest-neighbour), 0.45 s each
//   9.2-10.0 v3: a fifth hard cut back to the push-end shot behind the party: the silhouettes (filter ON again, rim,
//            mirrored) looking at the Crystal, blazing white beyond them: the SAME light, still growing (gate 4: the
//            halo never resets across the cuts; it is behind them, so they stay black however big it is)
//   10.0-11.2 the white floods the scene from the Crystal's soul, behind the silhouettes, to the corners by ~10.9; each
//            hero's rim flares as the front reaches it, then the white swallows it (its filter); the DOM plate finishes
// Soul Fragments (and every other non-hero) are fully hidden for the whole show: mesh, fire, bars / nameplate / effects
// (Foundry + Bar Brawl), their HP badge and the NPC status strip (DOM, hidden by a style while the show runs).
// Battle depth off: a 2D push onto the Crystal instead.
// ============================================================================

import { warn, log } from "../battle-director/logger.js";
import { shouldRender, hasOtherViewers } from "../battle-director/presentation-clock.js";
import { holdShadow } from "./crystal-host-lib.js";
import { hideHud, showHud, setHudLevel } from "../shared/hud-curtain.js";
import { holdArenaVoid } from "./arena-void.js";
import { holdCrystal, crystalPlace } from "./crystal-runtime.js";
import { registerBossCycleTransition } from "../battle-director/boss-rules/boss-cycle-styles.js";
import { holdTurnGlowOff } from "../battle-director/turn-glow.js";
import { restViewFor } from "../battle-director/director-camera.js";
import { suspendCamera } from "../battle-director/camera-authority.js";
import { suppressFragmentFire } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import * as NR from "../battle-director/battle-stage-3d-rules.js";
import { OATH_HEROES } from "./nidhogg-oath.js";
import { ascState, ascBeats, ascSfx, ASC_END, ASC_T, ASC_TEXT_LINES, ascHoldReleases, hideTokenChrome, restoreTokenChrome, SILHOUETTE_FRAG } from "./nidhogg-ascension.js";
import { makeCueTrack, cueUrls } from "../shared/sfx-cues.js";
import { playSfx, preloadSfx } from "../battle-director/director-sfx.js";
import { drawEyes } from "./crack-out-eyes.js";
import { createAscensionText } from "./ascension-text.js";
import { createFrame, clearFrame, painterFor } from "../battle-director/pixel-entrance/pixelfx/core/index.js";

const MODULE_ID = "fabula-ultima-companion";
const MSG = "FU_NIDHOGG_ASCENSION";
export const NIDHOGG_ASCENSION_TRANSITION = "nidhogg-ascension";
const NAME = "nidhogg-ascension";

/**
 * The behind-the-party shot. back: m behind the party's middle (on the Crystal -> party line) · eye: x the heroes' mean
 * height · lookK: x the Crystal soul's height (the look point, held at the screen centre) · fitW: the party's drawn
 * width / screen width · pushK: how far the stand point slides toward the party in the push · pushLens: lens x at the
 * push's end · side: m sideways (+ = the painted camera's side; centres the party's row on the Crystal) · eyesUp: his
 * eyes' middle above the Crystal's soul (x screen height) · eyesK: their size (x the opening's) · minLens: a fitted lens
 * wider than this steps the camera back x1.15 · backTint: the heroes' backs (mesh tint, multiply) once dark ·
 * litTint: the same lit by the Crystal's spreading white · silFilter: the silhouette FILTER (black, alpha kept, a rim of
 * rimCol x rimK) instead of the tint; used only when its program links (warmSilhouette), else the tint.
 * v2 (user: "all four fit"): the party stands as a ~17 m deep column, seen from behind as a ROW across the screen, so
 * all four fit only in a wide shot from ~20 m back (heroes ~0.18 of the screen height); raised (eye ~4.6 m) so the
 * party sits low and the Crystal + his eyes stand clear above / between them. The push is lens-only (a slide toward
 * the party would push the outer heroes out).
 * v3: fillSolid: the flood's solid core (0..1 of its radius; the rest a bloom band + soft edge). (v3's partyGlowR cap is
 * gone in gate 4: the glow is drawn behind the heroes now.)
 */
export const ASC_SHOT = Object.freeze({ back: 20, eye: 2.2, lookK: 0.85, fitW: 0.86, pushK: 0, pushLens: 1.08, side: -2, eyesUp: 0.22, eyesK: 1.1, minLens: 0.5, backTint: 0x1e2a24, litTint: 0x3c4c44, silFilter: true, rimK: 0.9, rimCol: 0xd6ffe4, fillSolid: 0.62 });
/**
 * Gate 4 (detail): the white's look. The halo, its inner bloom, the god rays and the flood are drawn BEHIND every token
 * (the back layer: canvas.primary, just over the arena void), so the heroes stay black silhouettes in front of the light
 * however big it grows (v3 capped the glow at 0.32 H on the party cut because it was drawn OVER them: the user saw the
 * expansion reset). Over the canvas only the Crystal's own bloom (small: clear of the heroes) and the eyes / cuts.
 * haloK: the halo's strength · innerK / innerR: the inner bloom (x haloR) · pulse: the slow pulse (amplitude, period s)
 * · rays: god rays (count, alpha, width x length) · floodR0: the flood's first radius (x H: inside the halo's white core,
 * so it reads as that core thickening, not a new disc) · ringK: the bloom front at the flood's edge · coreR / coreK: the
 * hot core over the Crystal (x H at full glow) · cBloomR / cBloomK: its soft bloom · flare: the rims flaring (x rim width
 * extra, strength extra) as the flood front nears a hero; whiteBy: the flood's solid edge this far past a hero (x H)
 * swallows it. lift: the flood again OVER the canvas, added at this strength: canvas.primary draws a full white at ~224
 * (measured, Staging v1 run 2), so the flooded screen read grey until the plate; the lift takes it to 255.
 */
export const ASC_LOOK = Object.freeze({ haloK: 1, innerK: 0.75, innerR: 0.42, pulse: [0.07, 1.7], rays: [9, 0.26, 0.13], floodR0: 0.3, ringK: 0.75,
  coreR: 0.11, coreK: 1.1, cBloomR: 0.2, cBloomK: 0.55, flare: [1.3, 1.6], flareAt: 0.22, whiteBy: [0.06, 0.3], lift: 0.14 });

const _shows = new Set();
const stage3d = () => globalThis.FUCompanion?.api?.battleStage3d ?? null;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const mixView = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), scale: Math.exp(lerp(Math.log(a.scale), Math.log(b.scale), k)) });
const noise = (t, s) => Math.sin(t * 91.7 + s * 12.9) * 0.6 + Math.sin(t * 53.3 + s * 4.1) * 0.4;

function serverNow() {
  try { const t = game?.time?.serverTime; if (Number.isFinite(t) && t > 0) return t; } catch { /* none */ }
  return Date.now();
}

/** A soft white disc (radial gradient), once. */
let _glowTex = null;
function glowTexture() {
  if (_glowTex && !_glowTex.baseTexture?.destroyed) return _glowTex;
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d"), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,255,250,0.85)"); r.addColorStop(0.6, "rgba(235,255,240,0.3)"); r.addColorStop(1, "rgba(220,255,230,0)");
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return (_glowTex = PIXI.Texture.from(c));
}
/** A radial texture from colour stops [[at, "rgba(...)"], ...], once per key (512 px: it is drawn up to screen size). */
const _tex = new Map();
function radialTexture(key, stops, size = 512) {
  const old = _tex.get(key);
  if (old && !old.baseTexture?.destroyed) return old;
  const c = document.createElement("canvas"); c.width = c.height = size;
  const h = size / 2, g = c.getContext("2d"), r = g.createRadialGradient(h, h, 0, h, h, h);
  for (const [at, col] of stops) r.addColorStop(clamp(at), col);
  g.fillStyle = r; g.fillRect(0, 0, size, size);
  const t = PIXI.Texture.from(c);
  _tex.set(key, t);
  return t;
}
/** The halo: hot white, cool white, a faint pale soul-green at its edge (the fight's palette: soul fire #a6ff9c / #dcffd2). */
const haloTexture = () => radialTexture("halo", [[0, "rgba(255,255,255,1)"], [0.14, "rgba(252,255,253,0.9)"], [0.34, "rgba(236,250,244,0.55)"], [0.58, "rgba(214,246,226,0.24)"], [0.8, "rgba(190,240,208,0.08)"], [1, "rgba(166,255,156,0)"]]);
/** The flood: solid white to `solid`, a bright bloom band, then a soft pale-green fall-off (the white swallowing the scene). */
const floodTexture = (solid) => { const s = clamp(solid, 0.3, 0.9); return radialTexture("flood" + s, [[0, "rgba(255,255,255,1)"], [s, "rgba(255,255,255,1)"], [s + (1 - s) * 0.35, "rgba(250,255,252,0.8)"], [s + (1 - s) * 0.7, "rgba(226,250,236,0.3)"], [1, "rgba(200,255,214,0)"]]); };
/** The bloom front: a soft bright ring (peak at 0.86 of the radius), added over what the flood has not reached yet. */
const ringTexture = () => radialTexture("ring", [[0, "rgba(255,255,255,0)"], [0.62, "rgba(255,255,255,0)"], [0.8, "rgba(244,255,248,0.55)"], [0.86, "rgba(255,255,255,1)"], [0.92, "rgba(230,252,238,0.4)"], [1, "rgba(210,255,224,0)"]]);
/** A god ray: a long soft wedge from its root (left, middle) outward, fading along its length. */
let _rayTex = null;
function rayTexture() {
  if (_rayTex && !_rayTex.baseTexture?.destroyed) return _rayTex;
  const W = 512, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.filter = "blur(6px)";
  const lin = g.createLinearGradient(0, 0, W, 0);
  lin.addColorStop(0, "rgba(255,255,255,0.95)"); lin.addColorStop(0.35, "rgba(246,255,250,0.5)"); lin.addColorStop(0.75, "rgba(220,250,232,0.14)"); lin.addColorStop(1, "rgba(200,255,214,0)");
  g.fillStyle = lin;
  g.beginPath(); g.moveTo(8, H / 2 - 3); g.lineTo(W - 8, 12); g.lineTo(W - 8, H - 12); g.lineTo(8, H / 2 + 3); g.closePath(); g.fill();
  return (_rayTex = PIXI.Texture.from(c));
}

export class NidhoggAscensionShow {
  constructor({ dragon, crystalTokenId, clock = null, startAt = 0, shot = null }) {
    this.dragon = dragon; this.dragonId = dragon?.id ?? null; this.crystalTokenId = crystalTokenId ?? null;
    this.clockRig = !!clock;
    this.clock = clock ?? (() => performance.now());
    this.holdS = clock ? 3600 : ASC_END + 30;
    this.t0 = this.clock() - Math.max(0, Number(startAt) || 0) * 1000;
    this.end = ASC_END;
    this.P = { ...ASC_SHOT, ...(shot ?? {}) };
    this.touched = new Map();
    this.finished = false;
    this.done = new Promise((r) => { this.resolveDone = r; });
    this.state = ascState(0);
    // the sound: the roar only (ascSfx), on the show's clock; a stills rig (seeking clock) plays none
    this.cues = clock ? null : makeCueTrack(ascSfx());
    this.lit = null;   // the light's screen geometry, last frame (the silhouettes' flare / swallow read it)
    try { this.releaseGlow = holdTurnGlowOff(); } catch { /* none */ }
    if (this.crystalTokenId) this.releaseCrystal = holdCrystal(this.crystalTokenId, () => this.#crystalState());
    // the arena stays black (after the Oath the Crystal Round holds the void anyway)
    try { this.releaseVoid = holdArenaVoid(NAME); } catch { this.releaseVoid = null; }
    try { this.hud = hideHud(NAME, { level: 1, maxS: this.holdS }); } catch (e) { warn("nidhogg-ascension: HUD hold failed", e); this.hud = null; }
    // the full-screen plate (white -> black) and the move's text, over everything
    try {
      this.plate = document.createElement("div");
      this.plate.id = "fud-nidhogg-ascension-plate";
      Object.assign(this.plate.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "10040", background: "#fff", opacity: "0" });
      // the move's text (text v2): four centred lines in one at a time, then burnt away by the soul-green fire (ascension-text.js)
      document.body.append(this.plate);
      try { this.text = createAscensionText(document.body, { lines: ASC_TEXT_LINES, burnS: ASC_T.burn[1] - ASC_T.burn[0] }); } catch (e) { warn("nidhogg-ascension: the text could not be made", e); this.text = null; }
      // DOM overlays of hidden tokens: the Soul Fragment HP badge, the NPC status strip (names / status under the feet), the
      // transient NPC HP bar (director-hp-bar.js: a round boundary's HP change left 4 green bars at the fragments in e2e)
      this.css = document.createElement("style");
      this.css.id = "fud-nidhogg-ascension-style";
      this.css.textContent = ".fud-soul-hp, #fu-npc-strip-root, .fud-hpbar { visibility: hidden !important; }";
      document.head.append(this.css);
    } catch (e) { warn("nidhogg-ascension: the plate could not be made", e); }
    if (!clock) this.timer = setTimeout(() => this.finish({ hold: true }), (this.end - Math.max(0, Number(startAt) || 0) + 3) * 1000);
    log(`nidhogg-ascension: begins [${this.end} s, from ${(Number(startAt) || 0).toFixed(2)} s]`);
  }

  D() { return Math.max(0, (this.clock() - this.t0) / 1000); }
  seek(D) { this.t0 = this.clock() - D * 1000; }

  #crystalState() {
    if (this.finished) return null;
    const s = this.state, g = s?.glow ?? 0;
    // gate 4: the white rising inside it and leaking from its cracks (crystal-render ASC_LOOK), more crack sets as it spreads
    return { alpha: 1, reveal: 1, opaque: 0, sweep: null, flameK: 1 + 0.9 * g, flameSee: 0.45 + 0.55 * g, scale: 1, hitAge: null, debris: false, ascWhite: +g.toFixed(3), ascCracks: +(s?.cracks ?? 0).toFixed(3) };
  }

  step() {
    if (this.finished) return;
    const D = this.D();
    if (D >= this.end) { this.finish({ hold: true }); return; }
    const s = (this.state = ascState(D));
    const a = performance.now();
    if (this.hud) setHudLevel(this.hud, s.hud);
    if (this.plate) {
      const op = String(+s.plate.alpha.toFixed(3)), bg = `rgb(${s.plate.lum},${s.plate.lum},${s.plate.lum})`;
      if (this.plate.style.opacity !== op) this.plate.style.opacity = op;
      if (this.plate.style.background !== bg) this.plate.style.background = bg;
    }
    if (this.text) { try { this.text.draw(s.lines, s.burn); } catch (e) { warn("nidhogg-ascension: the text could not draw", e); this.text = null; } }
    this.#tokens(s);
    this.#driveCamera(s);
    this.#drawFx(s);
    if (this.cues) this.cues.step(D, (c, url) => { playSfx(url, c.vol, { rate: c.rate }); this.sfxFired = [...(this.sfxFired ?? []), { label: c.label, at: +D.toFixed(3) }]; });
    this.stepMs = performance.now() - a;
  }

  /* ── who is on the field ───────────────────────────────────────────────── */

  #findTokens() {
    const all = (canvas.tokens?.placeables ?? []).filter((t) => !t.destroyed);
    const toks = all.filter((t) => t.actor && t.id !== this.dragonId && t.id !== this.crystalTokenId);
    const used = new Set();
    const heroes = OATH_HEROES.map((n) => {
      const t = toks.find((q) => !used.has(q.id) && !q.document.flags?.[MODULE_ID]?.soulFragment && String(q.actor?.name ?? q.name ?? "").toLowerCase().startsWith(n));
      if (t) used.add(t.id);
      return t ?? null;
    });
    const spare = toks.filter((q) => !used.has(q.id) && q.actor?.type === "character" && q.actor?.hasPlayerOwner && !q.document.flags?.[MODULE_ID]?.soulFragment);
    for (let i = 0; i < 4; i++) if (!heroes[i] && spare.length) { heroes[i] = spare.shift(); used.add(heroes[i].id); }
    this.heroes = heroes;
    this.heroSign = heroes.map((h) => ((h?.mesh?.scale?.x ?? 1) < 0 ? -1 : 1));
    // everyone else (the dragon, soul fragments, guests, summons): hidden for the show, their fires held off
    this.heroIds = new Set(used);
    this.fireHolds = new Map();
    this.others = [];
    this.#hideOthers();
    this.sil = [];
  }

  /** Every token but the heroes and the Crystal, hidden; re-read each frame (a token redrawn or added mid-show is a NEW
   *  placeable: holding the old objects let it show again). Their fires are held off once per id. */
  #hideOthers() {
    const maxMs = (this.holdS - 5) * 1000;
    this.others = (canvas.tokens?.placeables ?? []).filter((q) => !q.destroyed && !this.heroIds.has(q.id) && q.id !== this.crystalTokenId);
    for (const q of this.others) {
      if (!this.fireHolds.has(q.id)) { let r = null; try { r = suppressFragmentFire(q.id, { hideMesh: true, maxMs }); } catch { r = null; } this.fireHolds.set(q.id, r); }
      this.#alpha(q, 0);
    }
    const core = this.crystalTokenId ? canvas.tokens.get(this.crystalTokenId) : null;   // its chrome only (the painter owns its look)
    if (core && !core.destroyed) { this.core = core; try { hideTokenChrome(core); } catch { /* gone */ } }
  }

  #tokens(s) {
    if (!canvas?.ready) return;
    if (!this.heroes) this.#findTokens();
    else this.#hideOthers();
    // their backs (3D shot only): black silhouettes, mirrored once fully black (the camera then side-on to them)
    const shot3d = !!this.cam?.shot, mir = shot3d && s.flip;
    this.heroes.forEach((h0, i) => {
      let h = h0;
      if (h && h.destroyed) { h = canvas.tokens.get(h.id) ?? null; this.heroes[i] = h; }   // redrawn: the new placeable
      if (!h || h.destroyed || !h.mesh) return;
      this.touched.set(h.id, h);
      const want = (mir ? -1 : 1) * this.heroSign[i], ax = Math.abs(h.mesh.scale.x);
      if (Math.sign(h.mesh.scale.x) !== want) h.mesh.scale.x = want * ax;
      if (shot3d) this.#back(h, i, s);
    });
  }

  /** Hero i's back: a dark mesh tint ramped in (alpha kept), lit a little as the white spreads; or the silhouette filter. */
  #back(h, i, s) {
    const k = s.backs;
    let f = this.sil[i];
    if (k <= 0 && !f && !this.tinted?.has(h)) return;
    const rim = s.rim * this.P.rimK * (0.6 + 0.4 * clamp(s.glow * 2.5));
    if (!this.P.silFilter) this.silFail = true;
    if (f == null && !this.silFail && warmSilhouette() !== true) { this.silFail = true; warn("nidhogg-ascension: the silhouette program did not link (mesh tint instead)"); }
    if (f == null && !this.silFail) {
      try {
        f = silhouetteFilter(this.P.rimCol);
        // the rim's light comes from the Crystal: from the hero's landing spot on screen toward its soul
        const at = this.cam?.heroScr?.[i], so = this.cam?.soulScr0;
        if (at && so) { const dx = so.x - at.x, dy = so.y - (at.y - at.h * 0.5), d = Math.hypot(dx, dy) || 1; f.uniforms.uDir[0] = (2.5 * dx) / d; f.uniforms.uDir[1] = (2.5 * dy) / d; }
        this.sil[i] = f;
      } catch (e) { warn("nidhogg-ascension: the silhouette filter failed (mesh tint instead)", e); this.silFail = true; f = null; }
    }
    if (f) {
      // gate 4: as the flood's front nears this hero its rim flares (wider, whiter), then its solid edge swallows it
      // (uWhite); the clock's floors (rimFlare / heroWhite) make every one white by 11.15 whatever the geometry
      const { flare, white } = this.#heroLight(i, s);
      const L = ASC_LOOK, rc = this.P.rimCol, u = f.uniforms;
      f.uniforms.uK = k; f.uniforms.uRim = rim * (1 + L.flare[1] * flare); u.uRimW = 1 + L.flare[0] * flare; u.uWhite = white;
      for (let c = 0; c < 3; c++) { const v = ((rc >> (16 - 8 * c)) & 255) / 255; u.uRimCol[c] = v + (1 - v) * flare; }
      f.enabled = s.sil;   // off under the face cards; ON again on the party cut, to the full plate
      const fl = h.mesh.filters ?? [];
      if (!fl.includes(f)) h.mesh.filters = [...fl, f];
    } else {
      const base = this.#baseTint(h), lit = clamp(s.rim * Math.max(0, (s.glow - 0.14) / 0.86));
      const ch = (sh) => { const b = (base >> sh) & 255, d = (this.P.backTint >> sh) & 255, l = (this.P.litTint >> sh) & 255; return Math.round(lerp(b, lerp(d, l, lit), k)) << sh; };
      try { h.mesh.tint = ch(16) | ch(8) | ch(0); } catch { /* gone */ }
      this.tinted ??= new Set(); this.tinted.add(h);
    }
  }
  /** Hero i's flare / swallow from the flood's screen geometry (last frame) and the clock's floors. */
  #heroLight(i, s) {
    let flare = s.rimFlare, white = s.heroWhite;
    const L = this.lit, at = this.cam?.heroScr?.[i];
    if (L && at && L.floodR > 0) {
      const H = L.H, d = Math.hypot(at.x - L.soul.x, at.y - at.h * 0.5 - L.soul.y);
      flare = Math.max(flare, clamp(1 - (d - L.floodR) / (ASC_LOOK.flareAt * H)));
      white = Math.max(white, clamp((L.solidR - d - ASC_LOOK.whiteBy[0] * H) / (ASC_LOOK.whiteBy[1] * H)));
    }
    return { flare: +flare.toFixed(3), white: +white.toFixed(3) };
  }
  #baseTint(h) {
    try { const c = h.document?.texture?.tint; const n = c == null ? 0xffffff : Number(c.valueOf?.() ?? c); return Number.isFinite(n) ? n : 0xffffff; } catch { return 0xffffff; }
  }
  #alpha(t, a) {
    if (!t || t.destroyed || !t.mesh) return;
    this.touched.set(t.id, t);
    try { t.mesh.alpha = (t.alpha ?? 1) * a; } catch { /* gone */ }
    if (a <= 0) { try { hideTokenChrome(t); } catch { /* gone */ } }   // bars, nameplate, icons: not just the sprite
    holdShadow(t, a);
  }

  /* ── the camera ───────────────────────────────────────────────────────── */

  #claimCamera() {
    const scene = canvas.scene, rest = restViewFor(scene), st = canvas.stage;
    const c = (this.cam = { sceneId: scene?.id ?? null, rest, from: { x: st.pivot.x, y: st.pivot.y, scale: st.scale.x }, released: false, frames: 0, shot: null, push: null });
    try { c.releaseClaim = stage3d()?.camera?.claim?.(NAME) ?? null; } catch { c.releaseClaim = null; }
    try { c.resume = suspendCamera(); } catch { c.resume = null; }
    const core = this.crystalTokenId ? canvas.tokens.get(this.crystalTokenId) : null;
    c.crystalFeet = core ? { x: core.document.x + core.w / 2, y: core.document.y + core.h } : { x: rest.x, y: rest.y };
    let soulPx = 200;
    try { const p = crystalPlace(this.crystalTokenId); if (p) soulPx = (p.feet.y - p.soul.y) / (p.m || 1); } catch { /* default */ }
    c.soulPx = soulPx;
    try { this.#solveShot(c); } catch (e) { warn("nidhogg-ascension: the behind-the-party shot could not be solved (2D push instead)", e); c.shot = null; }
    // the faces for the cuts
    try { this.faces = this.heroes.map((h, i) => (h ? faceCard(h, this.heroSign[i]) : null)); } catch (e) { warn("nidhogg-ascension: face cards failed", e); this.faces = []; }
    log(`nidhogg-ascension: camera claimed (${c.shot ? "3D behind the party" : "2D push"})`);
  }

  /** The placed shot behind the party (world metres through the painted camera's projector P), its push end, and the solve's numbers. */
  #solveShot(c) {
    const model = stage3d()?.camera?.model?.();
    if (!model?.P || !model?.cfg) { c.shot = null; return; }
    const P = model.P, cfg = model.cfg, rest = model.rest ?? c.rest, Q = this.P, wt = canvas.stage.worldTransform;
    const hs = (this.heroes ?? []).map((t, idx) => {
      if (!t || t.destroyed || !t.mesh) return null;
      const f2 = { x: t.document.x + t.w / 2, y: t.document.y + t.h };
      let top = t.document.y;
      try { const r = t.mesh.getBounds(); top = wt.applyInverse(new PIXI.Point(r.x, r.y)).y; } catch { /* token box */ }
      let hw = t.w / 2; try { hw = Math.abs(t.mesh.width) * 0.42 || hw; } catch { /* box */ }
      return { idx, f2, top, hw, F: NR.floorPoint3(f2, P), hM: (f2.y - top) / NR.restPxPerMetre(f2.y, P) };
    }).filter(Boolean);
    if (!hs.length) { c.shot = null; return; }
    const PF = { X: hs.reduce((a, h) => a + h.F.X, 0) / hs.length, Z: hs.reduce((a, h) => a + h.F.Z, 0) / hs.length };
    const CF = NR.floorPoint3(c.crystalFeet, P);
    let dx = PF.X - CF.X, dz = PF.Z - CF.Z; const dist = Math.hypot(dx, dz) || 1; dx /= dist; dz /= dist;
    // sideways (perpendicular to the line, toward the painted camera = +Z when the line runs along X)
    const px = -dz, pz = dx, sideSign = pz >= 0 ? 1 : -1;
    const meanH = hs.reduce((a, h) => a + h.hM, 0) / hs.length;
    const soulH = c.soulPx / NR.restPxPerMetre(c.crystalFeet.y, P);
    const toCanvas = (X, Z) => { const z = Math.min(-0.5, Z); return { x: P.cx + (P.f * X) / -z, y: P.hz + (P.f * P.Hp) / -z }; };
    const standAt = (back) => toCanvas(PF.X + dx * back + px * sideSign * Q.side, PF.Z + dz * back + pz * sideSign * Q.side);
    let back = Q.back, S0 = standAt(back);
    const shot = { standX: S0.x, standY: S0.y, eye: Math.max(0.3, Q.eye * meanH), lookX: c.crystalFeet.x, lookY: c.crystalFeet.y, lookH: soulH * Q.lookK, lens: 1 };
    const camScreen = { w: canvas.app.renderer.screen.width / rest.scale, h: canvas.app.renderer.screen.height / rest.scale };
    const box = (sh) => {
      const rig = NR.rigCamera({ view: rest, rest, shot: { ...sh, stand: 1 }, sway: false }, P, cfg);
      let lef = 1e9, rgt = -1e9, top = 1e9, bot = -1e9, n = 0;
      for (const h of hs) {
        const b = NR.liveBattler(h.f2, P, rig); if (!(b.depth > 0.5)) continue;
        const m = NR.battlerDrawScale(b.scale, rig); n++;
        lef = Math.min(lef, b.x - h.hw * m); rgt = Math.max(rgt, b.x + h.hw * m); top = Math.min(top, b.y + (h.top - h.f2.y) * m); bot = Math.max(bot, b.y);
      }
      return { lef, rgt, top, bot, n };
    };
    // the lens fits the party to fitW of the width; a lens wider than minLens (a fish-eye) steps the camera further back
    const fitLens = () => {
      shot.lens = 1;
      for (let i = 0; i < 8; i++) {
        const b = box(shot);
        if (!b.n || !(b.rgt - b.lef > 1)) break;
        shot.lens = clamp(shot.lens * ((Q.fitW * camScreen.w) / (b.rgt - b.lef)), 0.1, 6);
      }
    };
    fitLens();
    for (let k = 0; k < 24 && shot.lens < Q.minLens && back < 40; k++) { back *= 1.15; S0 = standAt(back); shot.standX = S0.x; shot.standY = S0.y; fitLens(); }
    const S1 = standAt(back * (1 - Q.pushK));
    c.shot = shot;
    c.push = { standX: S1.x, standY: S1.y, lens: shot.lens * Q.pushLens };
    const b = box(shot);
    // where each hero and the Crystal's soul land on screen (px): the silhouettes' rim faces the soul
    try {
      const rig = NR.rigCamera({ view: rest, rest, shot: { ...shot, stand: 1, faceX: shot.lookX, faceY: shot.lookY }, sway: false }, P, cfg), ox = rest.x - camScreen.w / 2, oy = rest.y - camScreen.h / 2;
      c.heroScr = [];
      for (const h of hs) { const q = NR.liveBattler(h.f2, P, rig), m = NR.battlerDrawScale(q.scale, rig); c.heroScr[h.idx] = { x: (q.x - ox) * rest.scale, y: (q.y - oy) * rest.scale, h: (h.f2.y - h.top) * m * rest.scale }; }
      const so = NR.projectLive({ X: CF.X, Y: soulH, Z: CF.Z }, rig);
      c.soulScr0 = { x: (so.x - ox) * rest.scale, y: (so.y - oy) * rest.scale };
    } catch { c.heroScr = null; c.soulScr0 = null; }
    c.solve = { back: +back.toFixed(2), P: { cx: P.cx, hz: P.hz, f: P.f, Hp: P.Hp, bandY: P.bandY, bottomY: P.bottomY, stageW: P.stageW }, cfg, rest, hs: hs.map((h) => ({ f2: h.f2, top: h.top, hw: h.hw })), crystalFeet: c.crystalFeet, soulPx: c.soulPx, PF, CF, dist: +dist.toFixed(2), meanH: +meanH.toFixed(2), soulH: +soulH.toFixed(2), shot: { ...shot }, push: { ...c.push },
      box: { l: +(b.lef - (rest.x - camScreen.w / 2)).toFixed(0), r: +(b.rgt - (rest.x - camScreen.w / 2)).toFixed(0), t: +(b.top - (rest.y - camScreen.h / 2)).toFixed(0), b: +(b.bot - (rest.y - camScreen.h / 2)).toFixed(0), n: b.n, camW: +camScreen.w.toFixed(0), camH: +camScreen.h.toFixed(0) } };
  }

  #driveCamera(s) {
    if (!canvas?.ready) return;
    if (!this.cam) this.#claimCamera();
    const c = this.cam;
    if (!c || c.released || canvas.scene?.id !== c.sceneId) return;
    const t = s.t, rest = c.rest;
    let v = t < ASC_T.hudOut[1] ? mixView(c.from, rest, s.hud < 1 ? 1 - s.hud : 0) : rest;
    if (c.shot) {
      const k = s.push, sh = { ...c.shot, standX: lerp(c.shot.standX, c.push.standX, k), standY: lerp(c.shot.standY, c.push.standY, k), lens: c.shot.lens * Math.exp(lerp(0, Math.log(c.push.lens / c.shot.lens), k)), stand: s.move, yaw: 0, tilt: 0, push: 1 };
      sh.faceX = sh.lookX; sh.faceY = sh.lookY;   // (camera.set keeps keys left out: an earlier show's face point would carry over)
      try { stage3d()?.camera?.set?.(sh); } catch { /* gone */ }
      c.now = { stand: +s.move.toFixed(3), lens: +sh.lens.toFixed(3) };
    } else {
      // flat: a 2D push onto the Crystal's soul
      const soul = { x: c.crystalFeet.x, y: c.crystalFeet.y - c.soulPx * 0.8, scale: Math.min(rest.scale * 1.7, Number(CONFIG?.Canvas?.maxZoom) || 3) };
      v = mixView(v, soul, clamp(s.move * 0.6 + s.push * 0.4));
    }
    try { canvas.pan({ x: v.x, y: v.y, scale: v.scale }); } catch { /* gone */ }
    // the shake: the whole picture, screen px, as an offset of the stage's own position (canvas.stage IS canvas.app.stage
    // in v12: its position is the screen centre); put back at the end
    const st = canvas.stage, sx = s.shake * noise(t, 1), sy = s.shake * 0.75 * noise(t, 2);
    c.basePos ??= { x: st.position.x, y: st.position.y };
    st.position.set(c.basePos.x + sx, c.basePos.y + sy);
    c.view = { x: +v.x.toFixed(1), y: +v.y.toFixed(1), scale: +v.scale.toFixed(4) }; c.frames++;
  }

  #releaseCamera() {
    const c = this.cam;
    if (!c || c.released) return;
    c.released = true;
    try { if (c.basePos) canvas.stage.position.set(c.basePos.x, c.basePos.y); } catch { /* gone */ }
    if (c.shot) { try { stage3d()?.camera?.set?.({ stand: 0, yaw: 0, tilt: 0, push: 1 }); } catch { /* gone */ } }
    if (canvas?.ready && canvas.scene?.id === c.sceneId) { try { canvas.pan({ ...c.rest }); } catch { /* gone */ } }
    try { c.releaseClaim?.(); } catch { /* gone */ }
    try { c.resume?.(); } catch { /* gone */ }
  }

  /* ── the placeholder pictures (screen space, over the canvas) ─────────── */

  #makeFx() {
    const L = new PIXI.Container(); L.name = "fud-nidhogg-ascension:fx"; L.eventMode = "none";
    const ADD = PIXI.BLEND_MODES.ADD, spr = (tex, blend = ADD) => { const q = new PIXI.Sprite(tex); q.anchor.set(0.5); q.blendMode = blend; q.visible = false; return q; };
    // gate 4: the BACK layer, behind every token (canvas.primary, the arena void's sort keys + 1): the halo, its inner
    // bloom, the god rays, the flood and its bloom front. The heroes and the Crystal draw over it.
    const B = new PIXI.Container(); B.name = "fud-nidhogg-ascension:back"; B.eventMode = "none";
    const rayList = Array.from({ length: ASC_LOOK.rays[0] }, () => { const q = new PIXI.Sprite(rayTexture()); q.anchor.set(0, 0.5); q.blendMode = ADD; q.visible = false; return q; });
    const halo = spr(haloTexture()), inner = spr(haloTexture()), flood = spr(floodTexture(this.P.fillSolid), PIXI.BLEND_MODES.NORMAL), ring = spr(ringTexture());
    B.addChild(...rayList, halo, inner, flood, ring);
    // over the canvas: the Crystal's own bloom (a soft bloom + a hot core, small: clear of the heroes), then eyes, cuts
    const cBloom = spr(haloTexture()), core = spr(glowTexture()), lift = spr(floodTexture(this.P.fillSolid));
    // his eyes: the opening's painter into a frame of the opening's grid (~360 rows), shown pixelated (nearest)
    const scr = canvas.app.renderer.screen, PX = Math.max(2, Math.round(scr.height / 360)), EW = Math.ceil(scr.width / PX), EH = Math.ceil(scr.height / PX);
    const frame = createFrame(EW, EH);
    const mk = () => { const cv = document.createElement("canvas"); cv.width = EW; cv.height = EH; return cv; };
    const eC = mk(), eL = mk();
    const eyeCol = new PIXI.Sprite(PIXI.Texture.from(eC, { scaleMode: PIXI.SCALE_MODES.NEAREST }));
    const eyeLit = new PIXI.Sprite(PIXI.Texture.from(eL, { scaleMode: PIXI.SCALE_MODES.NEAREST })); eyeLit.blendMode = PIXI.BLEND_MODES.ADD;
    for (const e of [eyeCol, eyeLit]) e.anchor.set(0.5, 0.44);
    // the cuts: black, the face card, a white wash (the same card, added), the cut flash
    const cut = new PIXI.Container();
    const cutBg = new PIXI.Graphics(); cutBg.beginFill(0x000000).drawRect(-40, -40, scr.width + 80, scr.height + 80).endFill();
    const face = new PIXI.Sprite(PIXI.Texture.EMPTY); face.anchor.set(0.5);
    const wash = new PIXI.Sprite(PIXI.Texture.EMPTY); wash.anchor.set(0.5); wash.blendMode = PIXI.BLEND_MODES.ADD;
    const flash = new PIXI.Graphics(); flash.beginFill(0xffffff).drawRect(-40, -40, scr.width + 80, scr.height + 80).endFill();
    cut.addChild(cutBg, face, wash, flash); cut.visible = false;
    L.addChild(eyeCol, eyeLit, cBloom, core, lift, cut);
    L.zIndex = 1e9;
    canvas.stage.addChild(L);
    this.fx = { L, B, rayList, halo, inner, flood, ring, cBloom, core, lift, eyeCol, eyeLit, eC, eL, frame, PX, EW, EH, eyeS: null, cut, cutBg, face, wash, flash, lastCut: -2 };
    this.#placeBack();
  }

  /** The back layer in canvas.primary, just over the arena void / the 3D backdrop (their sort is the backdrop's + 1), under
   *  every token, tile and the Crystal. Re-placed if the group dropped it. */
  #placeBack() {
    const B = this.fx?.B, prim = canvas?.primary;
    if (!B || B.destroyed || !prim) return;
    const bg = prim.background, e = bg?.elevation ?? -Infinity, sl = bg?.sortLayer ?? 0, so = (bg?.sort || 0) + 2;
    if (B.parent !== prim) { B.elevation = e; B.sortLayer = sl; B.sort = so; prim.addChild(B); prim.sortDirty = true; }
    else if (B.elevation !== e || B.sortLayer !== sl || B.sort !== so) { B.elevation = e; B.sortLayer = sl; B.sort = so; prim.sortDirty = true; }
  }

  #drawFx(s) {
    if (!canvas?.ready) return;
    if (!this.fx) { try { this.#makeFx(); } catch (e) { warn("nidhogg-ascension: fx could not be made", e); this.fx = false; } }
    const F = this.fx; if (!F) return;
    // screen space: the layer sits in the stage (= the app's root) and undoes its transform (its unshaken position: the fx shake with the picture)
    const st = canvas.stage, bp = this.cam?.basePos ?? { x: st.position.x, y: st.position.y };
    const isx = 1 / (st.scale.x || 1), isy = 1 / (st.scale.y || 1), ox = st.pivot.x - bp.x * isx, oy = st.pivot.y - bp.y * isy;
    F.L.scale.set(isx, isy); F.L.position.set(ox, oy);
    this.#placeBack();
    F.B.scale.set(isx, isy); F.B.position.set(ox, oy);   // (canvas.primary sits untransformed in the stage, as the void plate assumes)
    const scr = canvas.app.renderer.screen, W = scr.width, H = scr.height, t = s.t;
    let soul = null;
    try { const p = crystalPlace(this.crystalTokenId); if (p) soul = { x: (p.soul.x - st.pivot.x) * st.scale.x + bp.x, y: (p.soul.y - st.pivot.y) * st.scale.y + bp.y }; } catch { soul = null; }
    soul ??= { x: W / 2, y: H / 2 };
    this.soulScr = { x: +soul.x.toFixed(1), y: +soul.y.toFixed(1) };
    const LK = ASC_LOOK, wide = s.cut < 0 && s.t < ASC_T.toWhite[1], g = s.glow;
    const pulse = 1 + LK.pulse[0] * Math.sin((t * 2 * Math.PI) / LK.pulse[1]);
    // gate 4, the white's light. ONE growth (ascState haloR, never reset by the cuts): behind the tokens the halo + its inner
    // bloom + the god rays, then the flood out of the soul with its bloom front; over the canvas only the Crystal's bloom
    const far = Math.max(Math.hypot(soul.x, soul.y), Math.hypot(W - soul.x, soul.y), Math.hypot(soul.x, H - soul.y), Math.hypot(W - soul.x, H - soul.y)) + 40;
    const haloR = s.haloR * H;
    for (const q of [F.halo, F.inner, F.cBloom, F.core]) q.visible = wide && g > 0.005;
    if (wide && g > 0.005) {
      F.halo.position.set(soul.x, soul.y); F.halo.width = F.halo.height = haloR * 2; F.halo.alpha = clamp(LK.haloK * 1.1 * g * (0.96 + 0.04 * pulse));
      const iR = haloR * LK.innerR * pulse;
      F.inner.position.set(soul.x, soul.y); F.inner.width = F.inner.height = iR * 2; F.inner.alpha = clamp(LK.innerK * g);
      const cbR = H * LK.cBloomR * (0.35 + 0.65 * g) * pulse;
      F.cBloom.position.set(soul.x, soul.y); F.cBloom.width = F.cBloom.height = cbR * 2; F.cBloom.alpha = clamp(LK.cBloomK * g);
      const cR = H * LK.coreR * (0.3 + 0.7 * g) * (0.94 + 0.06 * pulse);
      F.core.position.set(soul.x, soul.y); F.core.width = F.core.height = cR * 2; F.core.alpha = clamp(LK.coreK * g);
    }
    // god rays: out of the soul with the spread, held through the party cut, swallowed by the flood
    const rayK = wide ? Math.max(s.rays, s.party ? 1 - s.flood : 0) : 0;
    F.rayList.forEach((q, i) => {
      q.visible = rayK > 0.01;
      if (!q.visible) return;
      const n = F.rayList.length, a0 = (i / n) * 2 * Math.PI + 0.5 + 0.22 * Math.sin(t * 0.37 + i * 2.1);
      const len = Math.max(haloR * 1.15, W * (0.35 + 0.5 * rayK)), wd = len * LK.rays[2] * (0.8 + 0.4 * Math.sin(i * 3.7));
      q.position.set(soul.x, soul.y); q.rotation = a0; q.width = len; q.height = wd;
      q.alpha = clamp(rayK * LK.rays[1] * (0.75 + 0.25 * Math.sin(t * 1.9 + i * 1.7)));
    });
    // the flood: out of the soul from inside the halo's white core to past the farthest corner (solid there) by
    // floodFull of the fill; a bloom ring rides its front. BEHIND the heroes: they are swallowed by their filter (uWhite).
    const floodOn = s.fill > 0 && s.t < ASC_T.toWhite[1];
    F.flood.visible = F.ring.visible = F.lift.visible = floodOn;
    let floodR = 0, solidR = 0;
    if (floodOn) {
      const sol = clamp(this.P.fillSolid, 0.3, 0.9), R1 = far / sol;
      floodR = lerp(H * LK.floodR0 / sol, R1, Math.pow(s.flood, 1.3)); solidR = floodR * sol;
      F.flood.position.set(soul.x, soul.y); F.flood.width = F.flood.height = floodR * 2; F.flood.alpha = clamp(s.fill * 8);
      const rR = solidR / 0.86 * 1.08;
      F.ring.position.set(soul.x, soul.y); F.ring.width = F.ring.height = rR * 2; F.ring.alpha = clamp(LK.ringK * (1 - s.flood) * clamp(s.fill * 8));
      F.lift.position.set(soul.x, soul.y); F.lift.width = F.lift.height = floodR * 2; F.lift.alpha = clamp(LK.lift * s.flood);
    }
    this.lit = { soul, H, haloR, floodR, solidR };
    // his eyes, above / behind the Crystal (drawEyes as in the opening; re-painted only while its clock moves)
    const eyesOn = wide && s.eyes > 0 && s.eyeS >= 0;
    F.eyeCol.visible = F.eyeLit.visible = eyesOn;
    if (eyesOn) {
      const es = +s.eyeS.toFixed(3);
      if (es !== F.eyeS) {
        F.eyeS = es;
        clearFrame(F.frame);
        drawEyes(painterFor(F.frame), es, { W: F.EW, H: F.EH });
        const put = (cv, buf) => { cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength), F.EW, F.EH), 0, 0); };
        put(F.eC, F.frame.color); put(F.eL, F.frame.light);
        F.eyeCol.texture.baseTexture.update(); F.eyeLit.texture.baseTexture.update();
      }
      const k = F.PX * this.P.eyesK * (1 + 0.12 * s.push), y = soul.y - H * this.P.eyesUp;
      for (const e of [F.eyeCol, F.eyeLit]) { e.position.set(soul.x, y); e.scale.set(k); e.alpha = s.eyes; }
      this.eyesScr = { x: +soul.x.toFixed(0), y: +y.toFixed(0), k: +k.toFixed(2) };
    }
    // the cuts (a face card each); the party cut gets the same flash, over the wide shot
    const partyFlash = s.party && s.partyAge < 0.08;
    F.cut.visible = s.cut >= 0 || partyFlash;
    F.cutBg.visible = F.face.visible = F.wash.visible = s.cut >= 0;
    if (partyFlash && s.cut < 0) F.flash.alpha = clamp(0.85 * (1 - s.partyAge / 0.08));
    if (s.cut >= 0) {
      if (F.lastCut !== s.cut) {
        F.lastCut = s.cut;
        const fc = this.faces?.[s.cut] ?? this.faces?.find?.(Boolean) ?? null;
        F.face.texture = F.wash.texture = fc?.tex ?? PIXI.Texture.EMPTY;
        F.faceInfo = fc ? { hero: this.heroes?.[s.cut]?.name ?? null, crop: fc.crop } : null;
        F.faceSc = fc ? H / fc.crop.h : 1; F.faceSign = fc?.mirror ? -1 : 1;
        for (const sp of [F.face, F.wash]) sp.position.set(W / 2, H / 2);
      }
      // the light behind the camera washes them whiter cut by cut; a slow push-in per cut; a flash on each cut
      const sc = F.faceSc * (1 + 0.06 * Math.min(s.cutAge, 2));
      for (const sp of [F.face, F.wash]) sp.scale.set(F.faceSign * sc, sc);
      F.wash.alpha = clamp(0.15 + 0.12 * s.cut);
      F.flash.alpha = clamp(0.85 * (1 - s.cutAge / 0.08));
    }
  }

  /** hold: the show ran to its end, so its black plate STAYS (holdBlack) until the party's new scene is drawn; any other finish (scene torn down, a throw) removes it. */
  finish({ hold = false } = {}) {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.timer);
    try { this.releaseCrystal?.(); } catch { /* gone */ }
    try { this.releaseGlow?.(); } catch { /* gone */ }
    try { this.releaseVoid?.(); } catch { /* gone */ }
    try { if (this.fx) { this.fx.L.parent?.removeChild(this.fx.L); this.fx.L.destroy({ children: true }); for (const f of this.faces ?? []) f?.tex?.destroy(true); } } catch { /* gone */ }
    try { if (this.fx?.B) { this.fx.B.parent?.removeChild(this.fx.B); this.fx.B.destroy({ children: true }); } } catch { /* gone */ }   // (the shared textures stay)
    this.fx = null;
    for (const r of this.fireHolds?.values?.() ?? []) { try { r?.(); } catch { /* gone */ } }
    this.fireHolds = new Map();
    (this.heroes ?? []).forEach((h, i) => {
      try { if (h?.mesh && !h.destroyed) h.mesh.scale.x = this.heroSign[i] * Math.abs(h.mesh.scale.x); } catch { /* gone */ }
      // their fronts back: the silhouette filter off (or the tint back), Foundry redraws the mesh
      const f = this.sil?.[i];
      if (f) { try { if (h?.mesh && !h.destroyed) { const fl = (h.mesh.filters ?? []).filter((x) => x !== f); h.mesh.filters = fl.length ? fl : null; } } catch { /* gone */ } try { f.destroy(); } catch { /* gone */ } }
      if (this.tinted?.has(h)) { try { if (h?.mesh && !h.destroyed) h.mesh.tint = this.#baseTint(h); } catch { /* gone */ } }
      try { if (h && !h.destroyed) h.renderFlags?.set?.({ refreshMesh: true }); } catch { /* gone */ }
    });
    this.sil = []; this.tinted = null;
    try { if (this.core && !this.core.destroyed) restoreTokenChrome(this.core); } catch { /* gone */ }
    this.#releaseCamera();
    try { if (this.hud) showHud(this.hud, { fade: 0 }); } catch { /* gone */ }
    for (const t of this.touched.values()) {
      if (!t || t.destroyed) continue;
      try { if (t.mesh) t.mesh.alpha = t.alpha ?? 1; } catch { /* gone */ }
      holdShadow(t, 1);
      restoreTokenChrome(t);
    }
    this.touched.clear();
    try { this.text?.destroy(); this.css?.remove(); } catch { /* gone */ }
    try { if (hold && this.plate) holdBlack(this.plate, canvas.scene?.id ?? null); else this.plate?.remove(); } catch { try { this.plate?.remove(); } catch { /* gone */ } }
    _shows.delete(this);
    this.resolveDone();
    log("nidhogg-ascension: over");
  }

  /** Where the back layer is: its parent, its sort keys, and whether a point drawn in it lands where the fx layer's would. */
  #backStatus() {
    const B = this.fx?.B, L = this.fx?.L;
    if (!B || B.destroyed) return null;
    let off = null;
    try { const a = B.toGlobal(new PIXI.Point(100, 100)), b = L.toGlobal(new PIXI.Point(100, 100)); off = +Math.hypot(a.x - b.x, a.y - b.y).toFixed(2); } catch { /* none */ }
    const prim = canvas.primary, i = prim?.children?.indexOf(B) ?? -1;
    return { inPrimary: B.parent === prim, index: i, of: prim?.children?.length ?? 0, sort: B.sort, offPx: off };
  }

  status() {
    const s = this.state, c = this.cam;
    return { D: +this.D().toFixed(2), end: this.end, beat: s.beat, move: +s.move.toFixed(3), push: +s.push.toFixed(3), shake: +s.shake.toFixed(2), eyes: +s.eyes.toFixed(2), cut: s.cut,
      party: s.party, fill: +s.fill.toFixed(3), sil: s.sil, fillR: +(this.lit?.floodR ?? 0).toFixed(0), haloR: +(this.lit?.haloR ?? 0).toFixed(0), light: { haloR: +s.haloR.toFixed(3), flood: +s.flood.toFixed(3), cracks: +s.cracks.toFixed(2), rimFlare: +s.rimFlare.toFixed(2), heroWhite: +s.heroWhite.toFixed(2), heroes: (this.heroes ?? []).map((_, i) => this.#heroLight(i, s)) }, sfx: this.sfxFired ?? [], back: this.#backStatus(),
      plate: s.plate, text: { k: +s.text.toFixed(2), lines: s.lines.map((x) => +x.toFixed(2)), burn: +s.burn.toFixed(3), ...(this.text?.info?.() ?? {}) }, finished: this.finished, glow: +s.glow.toFixed(3),
      backs: { k: +s.backs.toFixed(3), flip: s.flip, rim: +s.rim.toFixed(3), filters: (this.sil ?? []).map((f) => (f ? { on: f.enabled, k: +f.uniforms.uK.toFixed(3), rim: +f.uniforms.uRim.toFixed(3) } : null)), tintFallback: !!this.silFail,
        signs: (this.heroes ?? []).map((h) => (h?.mesh ? Math.sign(h.mesh.scale.x) : null)), heroScr: this.cam?.heroScr ?? null }, heroes: (this.heroes ?? []).map((h) => h?.name ?? null), hidden: this.others?.length ?? 0,
      soul: this.soulScr ?? null, eyesAt: this.eyesScr ?? null, face: this.fx?.faceInfo ?? null, stepMs: +(this.stepMs ?? 0).toFixed(2),
      cam: c ? { mode: c.shot ? "3d" : "2d", now: c.now ?? null, view: c.view ?? null, solve: c.solve ?? null, live: stage3d()?.camera?.status?.()?.rig ?? null } : null };
  }
}

/**
 * The hero's face as a card: the head of its battle sprite (alpha box top .. 30 % down, centred on the top rows'
 * opaque middle), cropped to the screen's aspect, nearest-neighbour. -> { tex, crop: {x, y, w, h}, mirror } | null
 */
function faceCard(token, sign) {
  const tex = token.mesh?.texture, src = tex?.baseTexture?.resource?.source;
  if (!tex || !src) return null;
  const fr = tex.frame, w = Math.max(1, Math.round(fr.width)), h = Math.max(1, Math.round(fr.height));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.drawImage(src, fr.x, fr.y, fr.width, fr.height, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; }
  const bh = y1 - y0 + 1, headH = Math.max(8, Math.round(bh * 0.34));
  // the head's middle across: opaque columns of the top 15 % rows
  let sx = 0, n = 0;
  for (let y = y0; y < y0 + Math.max(2, bh * 0.15); y++) for (let x = x0; x <= x1; x++) if (px[(y * w + x) * 4 + 3] > 24) { sx += x; n++; }
  const cx = n ? sx / n : (x0 + x1) / 2;
  const scr = canvas.app.renderer.screen, cropH = headH, cropW = Math.round(cropH * (scr.width / scr.height));
  const crop = { x: Math.round(cx - cropW / 2), y: y0 + Math.round(bh * 0.06), w: cropW, h: cropH };
  const out = document.createElement("canvas"); out.width = crop.w; out.height = crop.h;
  out.getContext("2d").drawImage(cv, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  return { tex: PIXI.Texture.from(out, { scaleMode: PIXI.SCALE_MODES.NEAREST }), crop, mirror: sign < 0 };
}

/* ── The silhouette filter (the heroes' backs) ─────────────────────────── */

function silhouetteFilter(rimCol) {
  const c = Number(rimCol) || 0xd6ffe4;
  const f = new PIXI.Filter(undefined, SILHOUETTE_FRAG, { uK: 0, uRim: 0, uRimW: 1, uWhite: 0, uRimCol: new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]), uDir: new Float32Array([0, -2.5]) });
  f.resolution = canvas?.app?.renderer?.resolution || 1;
  return f;
}
let _silOk = null;   // null = not tried; true / false = the program linked
/** Compile + link the silhouette program once, off-show (canvasReady + 2.5 s), into an 8 px target: no compile hitch in
 *  the show, and a program that fails to link is never put on a token (it draws NOTHING: the heroes vanished in v2 run1). */
export function warmSilhouette() {
  if (_silOk != null) return _silOk;
  const r = canvas?.app?.renderer;
  if (!r?.gl || typeof PIXI === "undefined") return null;
  let f = null, rt = null, sp = null;
  try {
    f = silhouetteFilter(0xffffff);
    rt = PIXI.RenderTexture.create({ width: 8, height: 8 });
    sp = new PIXI.Sprite(PIXI.Texture.WHITE); sp.width = sp.height = 8; sp.filters = [f];
    r.render(sp, { renderTexture: rt, clear: true });
    const gp = f.program?.glPrograms?.[r.CONTEXT_UID];
    _silOk = !!gp?.program && !!r.gl.getProgramParameter(gp.program, r.gl.LINK_STATUS);
  } catch (e) { warn("nidhogg-ascension: silhouette warm-up failed", e); _silOk = false; }
  try { sp?.destroy(); rt?.destroy(true); f?.destroy?.(); } catch { /* gone */ }
  return _silOk;
}

/* ── The black hold: the Ascension ends on black and the screen STAYS black until the party's new scene is drawn ── */

/** The most the black outlives the show when no new scene is drawn (a failed route never leaves a black screen). */
export const ASC_BLACK_HOLD_CAP_MS = 30000;
let _holdOff = null;
/** Keep the finished show's black plate up on THIS client; it fades out on the canvasReady of ANOTHER scene, or after the cap. A reload drops it (DOM only). */
function holdBlack(plate, heldSceneId) {
  try { _holdOff?.(); } catch { /* gone */ }
  plate.id = "fud-nidhogg-ascension-hold";
  Object.assign(plate.style, { opacity: "1", background: "#000" });
  let hook = null, timer = null;
  const off = () => {
    if (!_holdOff) return;
    _holdOff = null;
    clearTimeout(timer);
    if (hook != null) { try { Hooks.off("canvasReady", hook); } catch { /* gone */ } }
    try { plate.style.transition = "opacity 0.5s linear"; plate.style.opacity = "0"; } catch { /* gone */ }
    setTimeout(() => { try { plate.remove(); } catch { /* gone */ } }, 600);
  };
  _holdOff = off;
  hook = Hooks.on("canvasReady", () => { if (ascHoldReleases(heldSceneId, canvas.scene?.id ?? null)) off(); });
  timer = setTimeout(off, ASC_BLACK_HOLD_CAP_MS);
  log(`nidhogg-ascension: holding black until another scene is drawn (cap ${ASC_BLACK_HOLD_CAP_MS / 1000} s)`);
}

/* ── Every client ──────────────────────────────────────────────────────── */

let _ticker = null, _tickerOwner = null;
function startTicker() {
  const tk = canvas?.app?.ticker ?? PIXI.Ticker.shared;
  if (_ticker && _tickerOwner === tk) return;
  if (_ticker) { try { _tickerOwner.remove(_ticker); } catch { /* gone */ } }
  _ticker = () => { for (const sh of [..._shows]) { try { sh.step(); } catch (e) { warn("nidhogg-ascension: step threw", e); sh.finish(); } } };
  _tickerOwner = tk;
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 2);
}

/** Play it on THIS client. spec: { sceneId, dragonTokenId, crystalTokenId, startedAt? }; opts: { clock, startAt, shot } (rigs). */
export function playNidhoggAscensionLocal(spec, opts = {}) {
  try {
    if (!spec || !canvas?.ready || typeof PIXI === "undefined" || !shouldRender()) return Promise.resolve();
    if (spec.sceneId && canvas.scene?.id !== spec.sceneId) return Promise.resolve();
    if ([..._shows].some((s) => !s.finished && s.specId && s.specId === spec.id)) return Promise.resolve();
    const startAt = opts.startAt ?? (opts.clock ? 0 : Math.max(0, Math.min(ASC_END, (serverNow() - (Number(spec.startedAt) || serverNow())) / 1000)));
    if (startAt >= ASC_END) return Promise.resolve();
    const show = new NidhoggAscensionShow({ dragon: canvas.tokens.get(spec.dragonTokenId) ?? null, crystalTokenId: spec.crystalTokenId, clock: opts.clock ?? null, startAt, shot: opts.shot ?? spec.shot ?? null });
    show.specId = spec.id ?? null;
    _shows.add(show);
    startTicker();
    return show.done;
  } catch (e) {
    warn("nidhogg-ascension: the show could not start", e);
    return Promise.resolve();
  }
}

/** GM: start it on every client -> { at(s), done } | null (nobody watching). */
export function presentNidhoggAscension(spec) {
  try { Hooks.callAll("fu.bossShowStart", { show: NAME, kind: "ascension", startedAt: serverNow(), sceneId: spec?.sceneId ?? null, coreTokenId: spec?.crystalTokenId ?? null, beats: ascBeats() }); } catch { /* listeners only */ }
  try { if (!shouldRender() && !hasOtherViewers()) return null; } catch { return null; }
  const full = { ...spec, id: foundry.utils.randomID(), startedAt: serverNow() };
  try { game.socket?.emit?.(`module.${MODULE_ID}`, { type: MSG, spec: full }); } catch (e) { warn("nidhogg-ascension: broadcast failed", e); }
  const local = playNidhoggAscensionLocal(full, { startAt: 0 });
  const t0 = performance.now();
  const until = (s) => new Promise((r) => setTimeout(r, Math.max(0, t0 + s * 1000 - performance.now())));
  return { at: (s) => until(s), done: Promise.all([until(ASC_END), local]).then(() => {}), beats: ascBeats() };
}

registerBossCycleTransition(NIDHOGG_ASCENSION_TRANSITION, {
  present: (spec) => presentNidhoggAscension({ sceneId: spec.sceneId, dragonTokenId: spec.bossTokenId, crystalTokenId: spec.coreTokenId }),
  beats: () => ascBeats(),
});

let _hooked = false;
export function initNidhoggAscension() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  game.socket?.on?.(`module.${MODULE_ID}`, (m) => { if (m?.type === MSG) playNidhoggAscensionLocal(m.spec); });
  Hooks.on("canvasTearDown", () => { for (const sh of [..._shows]) sh.finish(); });
  Hooks.on("canvasReady", () => { if (_silOk == null) setTimeout(() => { try { if (!_shows.size) warmSilhouette(); } catch { /* next show tries */ } }, 2500); });
  // the roar decoded ahead (a first play would decode on demand and land late)
  setTimeout(() => { try { preloadSfx(cueUrls(ascSfx())).catch(() => {}); } catch { /* the first play decodes */ } }, 4000);
  globalThis.__FU_NIDHOGG_ASCENSION__ = {
    /** THIS client only (no rules): play({ dragonTokenId, crystalTokenId }, { clock, startAt, shot: { back, eye, ... } }) */
    play: (spec, opts) => playNidhoggAscensionLocal({ sceneId: canvas.scene?.id, ...spec }, opts),
    present: (spec) => presentNidhoggAscension({ sceneId: canvas.scene?.id, ...spec }),
    seek: (D) => { for (const sh of _shows) sh.seek(D); return _shows.size; },
    status: () => [..._shows].map((s) => s.status()),
    shows: () => [..._shows],
    state: ascState, beats: ascBeats, sfx: ascSfx, shot: ASC_SHOT, look: ASC_LOOK, silhouetteOk: () => _silOk,
  };
}
