// ============================================================================
// Oath of Servitude: the transition's show SHELL (every client). WP1: clock, HUD, black plate, void, Crystal hold,
// dragon hiding, debug API and registration. WP2: the camera (#driveCamera) and placeholder pictures (oath-fx.js). The clock and the
// beat times are nidhogg-oath.js (pure); the rules (Oath record, core gain, out of play, round cut) stay in
// boss-cycle.js playFall and follow this show's beats on the GM's wall clock.
//
//   present(spec) (GM) -> { at(s), done } | null   broadcasts to every client, each starting at the GM's second
//   Hooks for the next packages:  #driveCamera(state)  (WP2)   #drawFx(state)  (WP3-5)
//
// Registered as the Boss Cycle transition "nidhogg-oath"; nothing selects it yet (a world flag does that, WP7).
// ============================================================================

import { warn, log } from "../battle-director/logger.js";
import { shouldRender, hasOtherViewers } from "../battle-director/presentation-clock.js";
import { holdShadow } from "./crystal-host-lib.js";
import { hideHud, showHud, setHudLevel } from "../shared/hud-curtain.js";
import { holdArenaVoid } from "./arena-void.js";
import { holdCrystal } from "./crystal-runtime.js";
import { registerBossCycleTransition } from "../battle-director/boss-rules/boss-cycle-styles.js";
import { holdTurnGlowOff } from "../battle-director/turn-glow.js";
import { oathState, oathBeats, OATH_END, OATH_HEROES, OATH_FOLLOW, OATH_T, FRAG_SWAP_COL } from "./nidhogg-oath.js";
import { crystalPlace } from "./crystal-runtime.js";
import { restViewFor, stageOf, clampView, viewportOf } from "../battle-director/director-camera.js";
import { fragmentAnchor, fragmentPlacement, isTithePlayer } from "../conflict-event/events/soul-tithe.js";
import { suspendCamera } from "../battle-director/camera-authority.js";
import { suppressFragmentFire } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import * as NR from "../battle-director/battle-stage-3d-rules.js";
import { OathFx, chainPoint, ZOOM_OUT, PULSE_DELAY, oathFxPrepTasks, oathFxWarmStatus } from "./oath-fx.js";
import { requestOathFires, releaseOathFires, oathFireStatus } from "./oath-fragment-fire.js";
import { whenRig } from "../creature-rig/rig-host.js";
import { OATH_BEAT, oathBeatGhosts } from "./crystal-heartbeat.js";
import { makeCueTrack, cueUrl } from "../shared/sfx-cues.js";
import { playSfx, preloadSfx } from "../battle-director/director-sfx.js";

const MODULE_ID = "fabula-ultima-companion";
const MSG = "FU_NIDHOGG_OATH";
export const NIDHOGG_OATH_TRANSITION = "nidhogg-oath";

const _shows = new Set();
const NAME = "nidhogg-oath";
const stage3d = () => globalThis.FUCompanion?.api?.battleStage3d ?? null;
const S3 = () => globalThis.__ONI_BATTLE_STAGE_3D__ ?? null;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);
const eio = (t, a, b) => ease(prog(t, a, b));
const lerp = (a, b, k) => a + (b - a) * k;
const mixView = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), scale: Math.exp(lerp(Math.log(a.scale), Math.log(b.scale), k)) });
/** Cheap deterministic shake noise (-1..1) from show time. */
const noise = (t, s) => Math.sin(t * 91.7 + s * 12.9) * 0.6 + Math.sin(t * 53.3 + s * 4.1) * 0.4;

/**
 * The angled party shot's parameters (from Wailing Breath's dome shot SHOT_D). WP3 "use the whole space": the four drawn
 * bodies fill `fit` of the height (head of the tallest to the lowest feet) unless that would pass `fitW` of the width,
 * centred across, lowest feet at `feetY`. FLAT (Battle depth off): the 2D fit of the same box, `flatH` of the height.
 */
const SHOT = Object.freeze({ standFrac: 0.6, pull: 0.5, lookFrac: 1, eye: 0.5, lookH: 1.5, fit: 0.66, fitW: 0.9, feetY: 0.9, flatH: 0.78, flatW: 0.9, flatFeetY: 0.85 });
/**
 * One step of the party shot's refit from DRAWN hero rects (screen px): lens to SHOT.fit / fitW, centred across, lowest
 * feet at SHOT.feetY, gain 0.7. -> { shot, box } or null. (The live refit at 5.2-5.58 and the dash's prediction share it.)
 */
function refitStep(shot0, rects, W, H, sc, slopeX, slopeH) {
  if (!rects.length) return null;
  const top = Math.min(...rects.map((r) => r.y)), bot = Math.max(...rects.map((r) => r.y + r.h));
  const lef = Math.min(...rects.map((r) => r.x + r.w * 0.12)), rgt = Math.max(...rects.map((r) => r.x + r.w * 0.88));
  if (!(bot - top > 4) || !(rgt - lef > 4)) return null;
  const sh = { ...shot0 }, k = Math.min((SHOT.fit * H) / (bot - top), (SHOT.fitW * W) / (rgt - lef));
  sh.lens = Math.max(0.2, Math.min(6, sh.lens * Math.pow(k, 0.7)));
  if (slopeX) { const d = (W / 2 - (lef + rgt) / 2) / sc / slopeX; sh.lookX += 0.7 * Math.max(-300, Math.min(300, d)); sh.faceX = sh.lookX; }
  if (slopeH) { const d = (SHOT.feetY * H - bot) / sc / slopeH; sh.lookH = Math.max(SHOT.eye + 0.1, Math.min(12, sh.lookH + 0.7 * Math.max(-2, Math.min(2, d)))); }
  return { shot: sh, box: [+(top / H).toFixed(3), +(bot / H).toFixed(3), +(lef / W).toFixed(3), +(rgt / W).toFixed(3)] };
}
/**
 * The roar (rig motion "roar"): started so its jaw snap (1.1 s in) lands on the roar beat at 3.0 s; held this long.
 * (oath-beat-roar, 2026-12-12: 0.7 -> 1.2, the user's "longer roar": the jaw held open through the four waves, 3.0-4.2.)
 */
const ROAR_AT = 1.9, ROAR_HOLD = 1.2;
/**
 * oath-beat-roar (2026-12-12, the user on oath-full-v3: "No heartbeat when the soul energy enter the crystal?"): the ONE
 * strong beat, OATH_BEAT.AFTER_S after the 4th soul enters the core (the pulses arrive at OATH_T.arrive1 + PULSE_DELAY).
 */
export const OATH_HEARTBEAT_AT = +(OATH_T.arrive1 + Math.max(...PULSE_DELAY) + OATH_BEAT.AFTER_S).toFixed(3);
/**
 * The show's sounds (it had none before oath-beat-roar): his roar (the return's / opening's cue, Monster4, no voices) on
 * the roar beat, and the strong heartbeat on the beat. `url` = a file of this module (not the Forge sound folder).
 */
export function oathSfx() {
  return [
    { beat: 3.0, file: "Soundboard/Monster4.ogg", vol: 0.75, peak: 0.15, label: "he roars" },
    { beat: OATH_HEARTBEAT_AT, file: "heartbeat-strong.wav", url: OATH_BEAT.SOUND, vol: OATH_BEAT.SOUND_VOL, peak: OATH_BEAT.SOUND_PEAK_S, label: "the Crystal's heartbeat" },
  ];
}
const oathSfxUrls = () => oathSfx().map((c) => c.url ?? cueUrl(c.file));
/** Close-up on the followed hero's chest, x the rest scale (capped by CONFIG.Canvas.maxZoom). */
const CLOSE_K = 3.2;
/** The Crystal framing after the pan ahead, x the rest scale (WP5: 0.95 -> 1.0 with the new arch: ~0.55 of the frame height). */
const CRYSTAL_K = 1.0;
/** WP5: the scale the close-up has eased out to (ZOOM_OUT) when the Crystal comes in from the edge, x the rest scale. */
const ENTRY_K = 0.92;
/** WP5: the pan ahead onto the Crystal (centre) and the settle to CRYSTAL_K (scale), seconds. */
const PAN_C = [26.1, 27.6], SETTLE = [26.9, 28.3];
/**
 * WP5b, chainLayout "artery" only: the drink is framed wider and higher (x the rest scale; world px above the core) so
 * the four vessels' crests and all four entries are in the frame.
 */
const ARTERY_K = 0.85, ARTERY_UP = 260;
/** The chain layout when none is asked for: "arch" (WP5, still available) | "artery" (WP5b, default). */
export const OATH_CHAINS = "artery";
/** The orb dash when none is asked for: "new" (oath-dash-flame WP5) | "old" (WP3's, kept for an A/B: spec / opts dash: "old"). */
export const OATH_DASH = "new";

/**
 * WP5 resolution at the pull-back (29.1-31.6), one place so it can be switched: "fade" (the plan's lean recommendation,
 * the user has not ruled otherwise) = chains, pulses and flame bodies fade out, the heroes' sprites, the hidden real
 * fragments, guests and summons fade back; "stay" would keep bodies + chains at 1 (needs a persistent runtime after the
 * end: not built). The void and the Crystal stay either way (game state). -> { bodies, chains, others } 0..1.
 */
export const OATH_RESOLVE = "fade";
export function oathResolution(s, mode = OATH_RESOLVE) {
  const others = s.t < 15 ? s.hud : s.cam.back;
  if (mode === "stay") return { bodies: s.t < 10.4 ? 0 : 1, chains: s.t < 15.4 ? 0 : 1, others };
  return { bodies: s.bodies, chains: s.chains, others };
}
/** The dragon's-side framing over the fragments, x the rest scale. */
const DRAGON_K = 1.35;
/** The dragon's-side view is kept this many world px inside the canvas edge (oath-v3: no black past the arena). */
const DRAGON_EDGE = 8;

/** Server time (ms), the clock every client shares (Foundry syncs it); the local clock without a game. */
function serverNow() {
  try { const t = game?.time?.serverTime; if (Number.isFinite(t) && t > 0) return t; } catch { /* none */ }
  return Date.now();
}
/** A broadcast that reaches a client late: seconds already gone on the GM's clock (0..end). */
export function lateStartAt(startedAt, now = serverNow()) {
  const s = Number(startedAt);
  if (!Number.isFinite(s) || s <= 0) return 0;
  return Math.max(0, Math.min(OATH_END, (now - s) / 1000));
}

/* ── The show ──────────────────────────────────────────────────────────── */

export class NidhoggOathShow {
  /**
   * dragon: his token; crystalTokenId: the Crystal's token (drawn by crystal-runtime); clock: () => ms
   * (performance.now by default; rigs step it); startAt: seconds already gone when this client starts.
   */
  constructor({ dragon, crystalTokenId, clock = null, startAt = 0, chainLayout = OATH_CHAINS, dash = OATH_DASH }) {
    this.chainLayout = chainLayout === "arch" ? "arch" : "artery";
    // the orb dash 3.0-9.4: "new" (default: the lab dash, oath-dash.js) | "old" (the WP3 orbs + whip + speed field, for an A/B)
    this.dash = dash === "old" ? "old" : "new";
    this.clockRig = !!clock;
    this.dragon = dragon; this.dragonId = dragon?.id ?? null; this.crystalTokenId = crystalTokenId ?? null;
    this.clock = clock ?? (() => performance.now());
    // the real-time safety limits of the holds (HUD, fragment fires): a rig's stepped clock runs slower than real time
    this.holdS = clock ? 3600 : OATH_END + 30;
    this.t0 = this.clock() - Math.max(0, Number(startAt) || 0) * 1000;
    this.end = OATH_END;
    this.beats = oathBeats();
    this.touched = new Map();
    this.finished = false;
    this.done = new Promise((r) => { this.resolveDone = r; });
    this.state = oathState(0);
    // the sound (oathSfx): a late start skips what it jumped past (the cue rule); fetched now (the roar is 3 s away)
    this.cues = makeCueTrack(oathSfx()); this.sfx = [];
    try { preloadSfx(oathSfxUrls()).catch(() => {}); } catch { /* sound only */ }

    // his rig (the roar pose); the roar follows THIS clock (#roar), so rigs that step the clock see it at its time
    try { if (dragon) whenRig(dragon, 4000).then((r) => { if (!this.finished) this.rig = r; }).catch(() => {}); } catch { /* none */ }
    // his turn is over: no turn glow through the show (HELD off: the round bar re-asks for it on every snapshot)
    try { this.releaseGlow = holdTurnGlowOff(); } catch { /* none */ }
    // the Crystal: hidden until the reveal beat, then visible; this show drives it until the end
    if (this.crystalTokenId) this.releaseCrystal = holdCrystal(this.crystalTokenId, () => this.#crystalState());
    // the arena void is taken at the black (step), not here
    this.releaseVoid = null;

    // the black plate (the whole screen over the canvas; the HUD is hidden anyway)
    try {
      this.plate = document.createElement("div");
      this.plate.id = "fud-nidhogg-oath-plate";
      Object.assign(this.plate.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "10040", background: "#000", opacity: "0" });
      document.body.appendChild(this.plate);
    } catch (e) { warn("nidhogg-oath: the black plate could not be made", e); this.plate = null; }

    // the HUD: a hold on the curtain, level driven from this clock (0 mid-show, 1 at both ends)
    try { this.hud = hideHud("nidhogg-oath", { level: 1, maxS: this.holdS }); } catch (e) { warn("nidhogg-oath: HUD hold failed", e); this.hud = null; }

    // real-time guard: a stalled ticker (hidden window) must not strand it
    if (!clock) this.timer = setTimeout(() => this.finish(), (this.end - Math.max(0, Number(startAt) || 0) + 3) * 1000);
    log(`nidhogg-oath: begins (${dragon?.name ?? "no dragon"}) [${this.end} s, from ${(Number(startAt) || 0).toFixed(2)} s]`);
  }

  /**
   * The Crystal's hold: null (hidden) until the reveal beat, then a plain, solid, visible Crystal. oath-beat-roar: it
   * never grows (the user: "the crystal and soul orb won't expand"; the WP5 swell + per-arrival kick are gone); its ONE
   * beat at OATH_HEARTBEAT_AT is three ghosts of its live frame (crystal-heartbeat.js OATH_BEAT, drawn by the host).
   */
  #crystalState() {
    const D = this.D();
    if (this.finished || D < this.beats.reveal) return null;
    return { alpha: 1, reveal: 1, opaque: 0, sweep: null, flameK: 1, flameSee: 0.4, scale: 1, hitAge: null, debris: false, ghosts: oathBeatGhosts(D - OATH_HEARTBEAT_AT) };
  }

  /** Seconds since the show began. */
  D() { return Math.max(0, (this.clock() - this.t0) / 1000); }
  /** Rigs: jump to show time D. */
  seek(D) { this.t0 = this.clock() - D * 1000; }

  /** Every display frame. */
  step() {
    if (this.finished) return;
    const D = this.D();
    if (D >= this.end) { this.finish(); return; }
    const s = (this.state = oathState(D));
    this.cues.step(D, (c, url) => { playSfx(c.url ?? url, c.vol); this.sfx.push([c.label, +D.toFixed(2)]); });

    if (this.hud) setHudLevel(this.hud, s.hud);
    if (this.plate) this.plate.style.opacity = String(s.black);
    // the void from the black on (the Crystal Round keeps it up from its own state afterwards)
    if (!this.releaseVoid && D >= this.beats.black) this.releaseVoid = holdArenaVoid("nidhogg-oath");
    // the dragon's mesh from full black (the rules take him out of play at `hidden`, just after)
    if (D >= this.beats.black) this.#hideDragon();

    // (WP6) the first 3 steps are timed by section (status().prof): the first-frame stall hunt
    const P = (this.prof ??= []), pr = P.length < 3 ? { D: +D.toFixed(3) } : null, now = () => performance.now();
    let a = pr ? now() : 0;
    this.#tokens(s); if (pr) { pr.tokens = +(now() - a).toFixed(2); a = now(); }
    this.#roar(D); if (pr) { pr.roar = +(now() - a).toFixed(2); a = now(); }
    this.#driveCamera(s); if (pr) { pr.camera = +(now() - a).toFixed(2); a = now(); }
    this.#drawFx(s); if (pr) { pr.fx = +(now() - a).toFixed(2); pr.ctor = P.length ? undefined : this.fxCtorMs; pr.geo = this.geoMs; pr.fxProf = this.fx?.prof?.[P.length] ?? null; P.push(pr); }
  }

  /* ── the field: who is shown, where they are drawn ─────────────────────── */

  /** The four heroes (OATH_HEROES order, by actor name; else the party's other player characters), once. */
  #findHeroes() {
    const { toks, used, heroes } = findOathHeroes(this.dragonId, this.crystalTokenId);
    this.heroes = heroes;
    // their particle fragment fire (oath-fragment-fire.js): baked ahead by the prepare; asked here if it was not (kept if it was)
    try { requestOathFires(heroes, "show", { spread: true }); } catch (e) { warn("nidhogg-oath: particle fire request failed", e); }
    // fix pass 1: each hero's REAL Soul Fragment on the field (if any) stays where it is and only flares; the others get
    // the summon at the spot the game would stand theirs (soul-tithe fragmentAnchor, party slot)
    this.realFrags = heroes.map((h) => (h ? toks.find((q) => !used.has(q.id) && isRealFragmentOf(q, h)) ?? null : null));
    for (const q of this.realFrags) if (q) used.add(q.id);
    this.fragPlan = this.#fragPlan(heroes);
    const maxMs = (this.holdS - 25) * 1000;
    this.fragHolds = this.realFrags.map((q) => {
      if (!q) return null;
      try { const r = suppressFragmentFire(q.id, { hideMesh: false, maxMs }); r.look?.({ k: 1, flare: 0, bright: 0 }); return r; } catch { return null; }
    });
    // everyone else (guests, summons, other soul fragments): hidden for the show, their fires held off
    this.others = toks.filter((q) => !used.has(q.id));
    this.fireHolds = [...this.others.map((q) => { try { return suppressFragmentFire(q.id, { hideMesh: true, maxMs }); } catch { return null; } }), ...this.fragHolds];
  }

  /**
   * Where each hero's fragment would stand (soul-tithe's own placement: fragmentAnchor(stageOf(scene), party slot), the slot
   * = the hero's index among the tithe's players in the director's combatant order, read from the scene's saved director
   * state) and how big it is drawn: the fragment wears its owner's texture on the template actor's token, so its mesh is
   * the owner's 2D mesh scaled by the token-size ratio (texture.scaleX negated: it faces the party).
   */
  #fragPlan(heroes) {
    const scene = canvas.scene, NS = MODULE_ID;
    let order = [];
    try {
      const st = scene?.flags?.[NS]?.directorState?.dCombat?.combatants ?? [];
      const get = (u) => { try { return u ? fromUuidSync(u) : null; } catch { return null; } };
      order = st.map((c) => ({ side: c.side, actorDoc: get(c.actorUuid), tokenDoc: get(c.tokenUuid) })).filter(isTithePlayer).map((c) => c.actorDoc?.uuid);
    } catch { order = []; }
    const tpl = game.actors?.find?.((a) => a?.flags?.[NS]?.conflictObject === "soul-fragment") ?? null;
    const gs = canvas.grid?.size ?? canvas.dimensions?.size ?? 100, stage = stageOf(scene), wt = canvas.stage.worldTransform;
    const place = fragmentPlacement(scene, tpl); // the same clear-of-the-enemy-sprites spots the game stands its fragments at
    return heroes.map((h, i) => {
      if (!h || !h.mesh) return null;
      let slot = order.indexOf(h.actor?.uuid);
      const slotFrom = slot >= 0 ? "director" : "oath-order";
      if (slot < 0) slot = i;
      const b = h.mesh.getBounds(), tl = wt.applyInverse(new PIXI.Point(b.x, b.y)), br = wt.applyInverse(new PIXI.Point(b.x + b.width, b.y + b.height));
      const fh = (tpl?.prototypeToken?.height ?? h.document.height ?? 1) * gs, k = fh / (h.h || fh);
      const anchor = fragmentAnchor(stage, slot, place);
      return { slot, slotFrom, anchor, k, w2: (br.x - tl.x) * k, h2: (br.y - tl.y) * k, foot: (br.y - h.center.y) * k };
    });
  }
  /** The plan's fragment drawn now (screen rect): its 2D feet through the 3D camera (projectFoot), else flat. */
  #planRect(p) {
    if (!p) return null;
    const wt = canvas.stage.worldTransform, sc = canvas.stage.scale.x || 1, foot = { x: p.anchor.x, y: p.anchor.y + p.foot };
    let d = null;
    try { d = S3()?.projectFoot?.(foot) ?? null; } catch { d = null; }
    const m = d?.m ?? 1, f = wt.apply(new PIXI.Point(d ? d.x : foot.x, d ? d.y : foot.y)), w = p.w2 * m * sc, h = p.h2 * m * sc;
    return { x: f.x - w / 2, y: f.y - h, w, h };
  }

  /** Per frame: the others faded out with the HUD (back in with the pull-back), the heroes' meshes off under their soul bodies. */
  #tokens(s) {
    if (!canvas?.ready) return;
    if (!this.heroes) this.#findHeroes();
    const res = oathResolution(s);
    for (const t of this.others) this.#alpha(t, res.others);
    for (const t of this.heroes) if (t) this.#alpha(t, 1 - res.bodies);
    // the real fragments: on the field as the rules left them, flaring with their owner's beat; hidden from the collapse on
    // (the fx's look-alike takes their place and collapses into the orb); the hold and the alpha are put back in finish()
    const col = s.fragCollapse;
    (this.realFrags ?? []).forEach((q, i) => {
      if (!q || q.destroyed) return;
      const hold = this.fragHolds?.[i], fk = s.frag[i], bump = fk > 0 && fk < 1 ? Math.sin(Math.PI * fk) : 0;
      // (oath-v5-fix) the hand-over (FRAG_SWAP_COL): the mesh fades out under the look-alike fading in, its fire stays on
      // (the look-alike's, the same loop on the same clock, lies over it); then the fire is off and its soft lights fade out
      // over the collapse (20 steps) instead of going out on one frame
      const sw = col > 0 && col >= FRAG_SWAP_COL, gq = sw ? Math.round((1 - Math.min(1, (col - FRAG_SWAP_COL) / 0.5)) * 20) : 0;
      const key = sw ? -100 - gq : col > 0 ? -1 : Math.round(bump * 20);
      if (hold && hold.key !== key) {
        hold.key = key;
        // (bright only: a flare > 0 makes its fire paint LIVE every frame, ~+5 ms p95 measured; bright keeps the baked loop)
        hold.look?.(sw ? { k: 0, flare: 0, bright: 0, glow: gq / 20 } : { k: 1, flare: 0, bright: col > 0 ? 0 : 0.7 * bump, glow: null });
        hold.hideMesh?.(sw);
      }
      this.#alpha(q, col > 0 ? 1 - Math.min(1, col / FRAG_SWAP_COL) : 1);
    });
  }
  #alpha(t, a) {
    if (!t || t.destroyed || !t.mesh) return;
    this.touched.set(t.id, t);
    try { t.mesh.alpha = (t.alpha ?? 1) * a; } catch { /* gone */ }
    holdShadow(t, a);
  }

  /** Where things are DRAWN now, in screen px (the 3D camera's displacement included; last frame's map). */
  #geo() {
    const scr = canvas.app.renderer.screen, wt = canvas.stage.worldTransform, k = canvas.stage.scale.x || 1;
    const bounds = (t) => { try { const r = S3()?.drawnMeshBounds?.(t) ?? t.mesh.getBounds(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; } catch { return null; } };
    const dragon = this.dragon && !this.dragon.destroyed && this.dragon.mesh ? bounds(this.dragon) : null;
    const heroes = (this.heroes ?? []).map((t) => {
      if (!t || t.destroyed || !t.mesh) return null;
      const rect = bounds(t);
      if (!rect) return null;
      return { rect, tex: t.mesh.texture, mirror: (t.mesh.scale?.x ?? 1) < 0, chest: { x: rect.x + rect.w / 2, y: rect.y + rect.h * 0.42 }, token: t };
    });
    // each hero's fragment: the real one's drawn rect, else the game's spot for it (err: plan vs real, px, for the rig)
    const frags = (this.fragPlan ?? []).map((p, i) => {
      const q = this.realFrags?.[i], pr = this.#planRect(p);
      if (q && !q.destroyed && q.mesh) {
        const rect = bounds(q);
        if (rect) return { real: true, id: q.id, rect, mirror: (q.mesh.scale?.x ?? 1) < 0, err: pr ? Math.round(Math.hypot(pr.x + pr.w / 2 - rect.x - rect.w / 2, pr.y + pr.h - rect.y - rect.h)) : null, dh: pr ? Math.round(pr.h - rect.h) : null };
      }
      return pr ? { real: false, rect: pr, mirror: true } : null;
    });
    let soul = null;
    try { const p = this.crystalTokenId ? crystalPlace(this.crystalTokenId) : null; if (p) soul = wt.apply(p.soul); } catch { soul = null; }
    const hs = heroes.filter(Boolean), pcx = hs.length ? hs.reduce((a, h) => a + h.chest.x, 0) / hs.length : scr.width;
    const dir = dragon ? (pcx >= dragon.x + dragon.w / 2 ? 1 : -1) : 1;
    const rest = this.cam?.rest;
    return { W: scr.width, H: scr.height, dir, dragon, heroes, frags, soul: soul ? { x: soul.x, y: soul.y } : null, zoom: rest ? k / rest.scale : 1, wt,
      rest: rest?.scale ?? null, close: this.cam?.closeScale ?? null };
  }

  /* ── the camera ───────────────────────────────────────────────────────── */

  /**
   * Claimed once (3D camera claim + the player's camera fence suspended), then driven every frame from the clock:
   *  0.5-3.0  rest -> the dragon's side (2D pan, DRAGON_K), held through the roar and the orbs' hang
   *  4.8-5.2  whip toward the party side (a fast accelerating truck) as the speed field slides on over it
   *  5.2      under the opaque speed field: cut to the angled party shot (3D placed stand shot = Wailing Breath's
   *           solveShot; Depth off: a 2D pan fitting the four heroes, feet at 0.84 of the height), revealed 6.4-7.0
   *  7.0-19.3 held (dizzy sway, hit kicks), through the black and the eyes opening
   * 19.3-20.9 push in on the followed hero's chest to CLOSE_K (stand eased 1 -> 0 under the 2D push)
   * 20.9-26.0 locked on the pulse as it runs up its chain (the chain is in drawn world px)
   * 26.0-27.5 pan ahead onto the Crystal's soul and out to CRYSTAL_K; held for the drink
   * 29.1-31.6 back to the rest view (lands exactly; finish() lets go)
   */
  #claimCamera() {
    const scene = canvas.scene, rest = restViewFor(scene);
    const c = this.cam = { sceneId: scene?.id ?? null, rest, landed: false, released: false, frames: 0, shot: null, view: null };
    try { c.releaseClaim = stage3d()?.camera?.claim?.(NAME) ?? null; } catch { c.releaseClaim = null; }
    try { c.resume = suspendCamera(); } catch { c.resume = null; }
    const g = this.#geo(), wt = canvas.stage.worldTransform, inv = (p) => wt.applyInverse(new PIXI.Point(p.x, p.y));
    const maxZ = Number(CONFIG?.Canvas?.maxZoom) || 3;
    c.closeScale = Math.min(rest.scale * CLOSE_K, maxZ);
    // the dragon's side: his drawn body plus the fragments' ground in front of him
    if (g.dragon) {
      const a = inv({ x: g.dragon.x, y: g.dragon.y }), b = inv({ x: g.dragon.x + g.dragon.w, y: g.dragon.y + g.dragon.h });
      const w = b.x - a.x, h = b.y - a.y;
      c.dragonView = { x: (a.x + b.x) / 2 + g.dir * w * 0.45, y: a.y + h * 0.62, scale: Math.min(rest.scale * DRAGON_K, maxZ) };
      // fix pass 1: the fragments stand on the game's real spots: frame him AND all four (fit with a margin, never past DRAGON_K)
      const fr = (g.frags ?? []).filter(Boolean).map((f) => [inv({ x: f.rect.x, y: f.rect.y }), inv({ x: f.rect.x + f.rect.w, y: f.rect.y + f.rect.h })]);
      if (fr.length) {
        const x0 = Math.min(a.x, ...fr.map((q) => q[0].x)), x1 = Math.max(b.x, ...fr.map((q) => q[1].x));
        const y0 = Math.min(a.y, ...fr.map((q) => q[0].y)), y1 = Math.max(b.y, ...fr.map((q) => q[1].y));
        const scr = canvas.app.renderer.screen, fit = Math.min(scr.width * 0.88 / (x1 - x0), scr.height * 0.84 / (y1 - y0));
        c.dragonView = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - (y1 - y0) * 0.02, scale: Math.min(rest.scale * DRAGON_K, maxZ, Math.max(rest.scale, fit)) };
      }
      // (oath-v3, 2026-12-12) never past the canvas edge: with him standing near the arena's left edge (battleStand.x
      // -275) the centred box ran ~58 px of black into the view at 3.0-4.485 (and into the dragon card). DRAGON_EDGE
      // world px inside the edge covers the 3D camera's ~1 % zoom over the 2D view.
      const cr = canvas.dimensions?.rect;
      if (cr?.width > 0) c.dragonView = clampView(c.dragonView, { x: cr.x + DRAGON_EDGE, y: cr.y + DRAGON_EDGE, width: cr.width - 2 * DRAGON_EDGE, height: cr.height - 2 * DRAGON_EDGE }, viewportOf());
    } else c.dragonView = { ...rest };
    c.dir = g.dir;
    // the party shot: 3D placed shot when Battle depth runs, else a 2D fit
    try { c.shot = this.#solvePartyShot(rest); } catch (e) { warn("nidhogg-oath: the party shot could not be solved", e); c.shot = null; }
    c.partyView = this.#partyFit(rest);
    // the new dash needs the party shot's hero rects now: predicted, and the shot then used exactly as predicted
    if (this.dash === "new") {
      try {
        const p = (c.pred = this.#predictParty(rest));
        if (p.shot) c.shot = p.shot;
        c.predInfo = { mode: p.mode, iters: p.iters, err: null, chestErr: null, at: null };
      } catch (e) { warn("nidhogg-oath: the party shot could not be predicted", e); c.pred = null; c.predInfo = { error: String(e?.message ?? e) }; }
    }
    log(`nidhogg-oath: camera claimed (${c.shot ? "3D party shot" : "2D party fit"})`);
  }

  /** The heroes' 2D (token) feet and heads. */
  #heroes2D() {
    const wt = canvas.stage.worldTransform;
    return (this.heroes ?? []).filter((t) => t && !t.destroyed && t.mesh).map((t) => {
      let top = t.document.y;
      try { const r = t.mesh.getBounds(); top = wt.applyInverse(new PIXI.Point(r.x, r.y)).y; } catch { /* token box */ }
      const f2 = { x: t.document.x + t.w / 2, y: t.document.y + t.h };
      let hw = t.w / 2;
      try { const mw = Math.abs(t.mesh.width); if (mw > 0) hw = mw * 0.42; } catch { /* token box */ }
      return { f2, r2: { x: f2.x, y: top }, hw };
    });
  }

  /** Depth off (or no 3D model): a 2D view fitting the four heroes, their lowest feet at SHOT.feetY of the height. */
  #partyFit(rest) {
    const TG = this.#heroes2D();
    if (!TG.length) return { ...rest };
    const scr = canvas.app.renderer.screen, maxZ = Number(CONFIG?.Canvas?.maxZoom) || 3;
    const x0 = Math.min(...TG.map((g) => g.f2.x - g.hw)), x1 = Math.max(...TG.map((g) => g.f2.x + g.hw));
    const y0 = Math.min(...TG.map((g) => g.r2.y)), y1 = Math.max(...TG.map((g) => g.f2.y));
    const scale = Math.min(maxZ, (scr.width * SHOT.flatW) / Math.max(1, x1 - x0), (scr.height * SHOT.flatH) / Math.max(1, y1 - y0));
    // (flat: the feet line is the token box's bottom; the painted feet hang a little below it)
    return { x: (x0 + x1) / 2, y: y1 - (SHOT.flatFeetY - 0.5) * scr.height / scale, scale };
  }

  /**
   * The angled party shot (copied from tools/anim-studio/lib/nidhogg-shots/wailing-breath.inner.js solveShot + solveD):
   * the camera stands on the floor between the dragon and the party, low (eye 0.5 m), turned onto the party; the lens
   * fits their drawn bodies to SHOT.fit of the height and lookH puts their lowest feet at SHOT.feetY. Null when flat.
   */
  #solvePartyShot(rest) {
    const CAM = stage3d()?.camera, model = CAM?.model?.();
    if (!model?.P || !model?.cfg) return null;
    const TG = this.#heroes2D();
    if (!TG.length || !this.dragon) return null;
    const P = model.P, cfg = model.cfg, camRest = model.rest ?? rest, SR = canvas.app.renderer.screen;
    const camScreen = { w: SR.width / camRest.scale, h: SR.height / camRest.scale };
    const PF = { x: TG.reduce((a, g) => a + g.f2.x, 0) / TG.length, y: TG.reduce((a, g) => a + g.f2.y, 0) / TG.length };
    const C2 = { x: this.dragon.document.x + this.dragon.w / 2, y: this.dragon.document.y + this.dragon.h };
    const canvasOf = ({ X, Z }) => { const z = Math.min(-0.5, Z); return { x: P.cx + (P.f * X) / -z, y: P.hz + (P.f * P.Hp) / -z }; };
    const fP = NR.floorPoint3(PF, P), fM = NR.floorPoint3(C2, P);
    const mid = { X: lerp(fM.X, fP.X, SHOT.standFrac), Z: lerp(fM.Z, fP.Z, SHOT.standFrac) };
    const A = canvasOf({ X: mid.X * SHOT.pull, Z: mid.Z * SHOT.pull });
    const L = canvasOf({ X: lerp(mid.X, fP.X, SHOT.lookFrac), Z: lerp(mid.Z, fP.Z, SHOT.lookFrac) });
    // the drawn box of the four bodies under a candidate shot (canvas px of the rest view)
    const box = (sh) => {
      const rig = NR.rigCamera({ view: camRest, rest: camRest, shot: sh, sway: false }, P, cfg);
      let top = 1e9, bot = -1e9, lef = 1e9, rgt = -1e9;
      for (const g of TG) {
        const b = NR.liveBattler(g.f2, P, rig), m = NR.battlerDrawScale(b.scale, rig);
        top = Math.min(top, b.y + (g.r2.y - g.f2.y) * m); bot = Math.max(bot, b.y); lef = Math.min(lef, b.x - g.hw * m); rgt = Math.max(rgt, b.x + g.hw * m);
      }
      return { top, bot, lef, rgt };
    };
    let lens = 1, lookX = L.x, shot = null;
    for (let pass = 0; pass < 2; pass++) {
      // the lens: the box to SHOT.fit of the height, or SHOT.fitW of the width, whichever is reached first
      for (let i = 0; i < 6; i++) {
        shot = { stand: 1, standX: A.x, standY: A.y, eye: SHOT.eye, lookX, lookY: L.y, lookH: SHOT.lookH, lens, faceX: lookX, faceY: L.y };
        const b = box(shot);
        if (!(b.bot - b.top > 0) || !(b.rgt - b.lef > 0)) break;
        lens = Math.max(0.2, Math.min(6, lens * Math.min((SHOT.fit * camScreen.h) / (b.bot - b.top), (SHOT.fitW * camScreen.w) / (b.rgt - b.lef))));
      }
      shot.lens = lens;
      // centred across: pan the look (and facing) so the box's middle sits on the screen's middle
      const cx = (lx) => { const b = box({ ...shot, lookX: lx, faceX: lx }); return (b.lef + b.rgt) / 2; };
      const c0 = cx(lookX), slope = (cx(lookX + 20) - c0) / 20;
      if (Number.isFinite(slope) && Math.abs(slope) > 1e-3) lookX += Math.max(-600, Math.min(600, (camRest.x - c0) / slope));
      shot.lookX = shot.faceX = lookX;
      this.cam.slopeX = Number.isFinite(slope) && Math.abs(slope) > 1e-3 ? slope : null;
    }
    const botAt = (h) => { const rig = NR.rigCamera({ view: camRest, rest: camRest, shot: { ...shot, lookH: h }, sway: false }, P, cfg); let bot = -1e9; for (const g of TG) bot = Math.max(bot, NR.liveBattler(g.f2, P, rig).y); return bot; };
    const want = camRest.y + camScreen.h * (SHOT.feetY - 0.5), h0 = shot.lookH, b0 = botAt(h0), a = botAt(h0 + 1) - b0;
    if (Number.isFinite(a) && Math.abs(a) > 1e-3) shot.lookH = Math.max(SHOT.eye + 0.1, Math.min(12, h0 + (want - b0) / a));
    this.cam.slopeH = Number.isFinite(a) && Math.abs(a) > 1e-3 ? a : null;
    return shot;
  }

  /**
   * Under the opaque speed field (5.2-5.58, before the party snapshot at 5.6), the placed 3D shot is corrected from where
   * the heroes are really DRAWN (the solve's model of a body's height and width is only approximate): lens to SHOT.fit /
   * fitW, centred across, lowest feet at SHOT.feetY. Every 2nd frame (the drawn map lags one frame), gain 0.7.
   */
  #refitShot(g, rest) {
    const c = this.cam, hs = (g?.heroes ?? []).filter(Boolean);
    if (!hs.length || !c.shot) return;
    c.fitTick = (c.fitTick ?? 0) + 1;
    if (c.fitTick % 2) return;
    const r = refitStep(c.shot, hs.map((h) => h.rect), g.W, g.H, rest.scale || 1, c.slopeX, c.slopeH);
    if (!r) return;
    c.shot = r.shot;
    c.fit = { n: (c.fit?.n ?? 0) + 1, box: r.box, lens: +r.shot.lens.toFixed(3) };
  }

  /**
   * oath-dash-flame WP5: the party shot's result PREDICTED at the claim (the dash's camera and orb paths need the heroes'
   * chests in the party shot before 4.485). The 3D camera is a pure function of (view, shot): each hero's drawn rect is its
   * 2D mesh bounds carried by the camera's own map (rules rigCamera + liveBattler + battlerDrawScale, as battle-stage-3d's
   * drawnMeshBounds does), seen from the party view. The 5.2-5.58 refit is run here to convergence on those predicted rects
   * and the show then uses that shot as is (the live refit is off with the new dash), so the party shot IS the prediction;
   * what is left is the model's error, measured at 5.6 (status().cam.pred). Flat (Battle depth off): the 2D party fit.
   * -> { shot | null, view, heroes: [{ rect, chest } | null], iters, mode }
   */
  #predictParty(rest) {
    const c = this.cam, scr = canvas.app.renderer.screen, W = scr.width, H = scr.height, st = canvas.stage, wt = st.worldTransform;
    const ctr = { x: st.position.x, y: st.position.y };
    const toScreen = (p, v) => ({ x: (p.x - v.x) * v.scale + ctr.x, y: (p.y - v.y) * v.scale + ctr.y });
    const src = (this.heroes ?? []).map((t) => {
      if (!t || t.destroyed || !t.mesh) return null;
      let b; try { b = t.mesh.getBounds(); } catch { return null; }
      const tl = wt.applyInverse(new PIXI.Point(b.x, b.y)), br = wt.applyInverse(new PIXI.Point(b.x + b.width, b.y + b.height));
      let map = null; try { map = S3()?.drawnMap?.(t) ?? null; } catch { map = null; }
      const foot = map ? { x: map.fx, y: map.fy } : { x: t.document.x + t.w / 2, y: t.document.y + t.h };
      return { tl: { x: tl.x, y: tl.y }, br: { x: br.x, y: br.y }, foot };
    });
    const model = c.shot ? stage3d()?.camera?.model?.() : null;
    const view = c.shot ? rest : c.partyView;
    const rectsFor = (shot) => src.map((h) => {
      if (!h) return null;
      let a = h.tl, z = h.br;
      if (shot && model) {
        const rig = NR.rigCamera({ view, rest: model.rest ?? rest, shot: { ...shot, stand: 1, yaw: 0, tilt: 0, push: 1 }, t: 0, sway: false, neutral: 0 }, model.P, model.cfg);
        const b = NR.liveBattler(h.foot, model.P, rig), m = NR.battlerDrawScale(b.scale, rig);
        a = { x: b.x + (h.tl.x - h.foot.x) * m, y: b.y + (h.tl.y - h.foot.y) * m }; z = { x: b.x + (h.br.x - h.foot.x) * m, y: b.y + (h.br.y - h.foot.y) * m };
      }
      const A = toScreen(a, view), Z = toScreen(z, view);
      return { x: A.x, y: A.y, w: Z.x - A.x, h: Z.y - A.y };
    });
    let shot = c.shot ? { ...c.shot } : null, iters = 0;
    if (shot && model) {
      for (; iters < 40; iters++) {
        const r = refitStep(shot, rectsFor(shot).filter(Boolean), W, H, rest.scale || 1, c.slopeX, c.slopeH);
        if (!r) break;
        const moved = Math.abs(r.shot.lens - shot.lens) + Math.abs(r.shot.lookX - shot.lookX) / 50 + Math.abs(r.shot.lookH - shot.lookH);
        shot = r.shot;
        if (moved < 1e-5) break;
      }
    }
    const rects = rectsFor(shot);
    return { shot, view, iters, mode: shot && model ? "3d" : "2d",
      heroes: rects.map((r) => (r ? { rect: r, chest: { x: r.x + r.w / 2, y: r.y + r.h * 0.42 } } : null)) };
  }

  #driveCamera(s) {
    if (!canvas?.ready) return;
    if (!this.cam) this.#claimCamera();
    const c = this.cam;
    if (!c || c.landed || canvas.scene?.id !== c.sceneId) return;
    const t = s.t, rest = c.rest, dv = c.dragonView, scr = canvas.app.renderer.screen, g = this.geo;
    let v, stand = 0;
    // the followed chain in DRAWN world px (last frame's drawn chest and Crystal soul)
    const fh = g?.heroes?.[OATH_FOLLOW], inv = (p) => g.wt.applyInverse(new PIXI.Point(p.x, p.y));
    if (fh) c.chestW = inv(fh.chest);
    if (g?.soul) c.soulW = inv(g.soul);
    const chest = c.chestW ?? { x: rest.x, y: rest.y }, soul = c.soulW ?? chest;
    const art = this.chainLayout === "artery";
    const crystalView = { x: soul.x, y: soul.y - (art ? ARTERY_UP : 0), scale: rest.scale * (art ? ARTERY_K : CRYSTAL_K) };
    const party = c.shot ? rest : c.partyView;
    // WP5: the followed pulse on its chain (the fx's world path, last frame's), else the WP2 sketch path
    const fp = this.fx?.paths?.[OATH_FOLLOW], pulseAt = (u) => (fp ? fp.pulseAt(u) : chainPoint(chest, soul, u, OATH_FOLLOW));
    const dashNew = this.dash === "new";
    // (the new dash: no whip, the dragon's view held to the cut (under the dash's opaque back from 4.485); no live refit:
    //  the shot is the one predicted at the claim, so the dash's party card and orb paths agree with it)
    if (t < (dashNew ? 5.2 : 4.8)) v = mixView(rest, dv, eio(t, 0.5, 3.0));
    else if (t < 5.2) { const k = prog(t, 4.8, 5.2); v = { x: dv.x + c.dir * (scr.width / dv.scale) * 1.6 * k * k * k, y: dv.y, scale: dv.scale * (1 + 0.08 * k) }; }
    else if (t < 19.3) { v = { ...party }; stand = 1; if (c.shot && t < 5.58 && !dashNew) this.#refitShot(g, rest); }
    else if (t < 29.1) {
      // ONE move: push in on the pulse forming at her chest (3D stand eased out under it), track it up the chain at the
      // close-up, ease out (ZOOM_OUT) so the Crystal enters at ENTRY_K, pan ahead onto it, settle at CRYSTAL_K
      const p = pulseAt(s.pulse), k = s.cam.push;
      let sc = Math.exp(lerp(Math.log(c.closeScale), Math.log(rest.scale * ENTRY_K), eio(t, ...ZOOM_OUT)));
      sc = Math.exp(lerp(Math.log(sc), Math.log(crystalView.scale), eio(t, ...SETTLE)));
      const pc = eio(t, ...PAN_C);
      v = mixView(party, { x: lerp(p.x, crystalView.x, pc), y: lerp(p.y, crystalView.y, pc), scale: sc }, k);
      stand = 1 - k;
      c.track = { u: +s.pulse.toFixed(3), path: !!fp };
    }
    else v = mixView(crystalView, rest, s.cam.back);
    if (!c.shot) stand = 0;

    // shakes and sway, screen px: the roar, the dash (1-3 px rising to 7.0), a 6 px kick at each hit
    let sx = 0, sy = 0;
    if (s.shake > 0) { sx += 8 * s.shake * noise(t, 1); sy += 6 * s.shake * noise(t, 2); }
    // (the dash's 1-3 px shake is on the speed field overlay itself, oath-fx.js: the real view under it must stay still for
    //  the party snapshot to land on it exactly at 7.0)
    const rs = { sx, sy };
    const dash = dashNew ? this.fx?.dash : null;
    if (dash?.configured && !dash.dropped) {
      // the new dash: from hit 1 the live view takes the DASH camera's shake (its rumble + its 6 px hit kicks), at the time
      // of the frame on screen, so the party card (seen through that camera) hands over to the live view without a jump.
      // Before 7.0 the live view stays still (under the opaque back; the party snapshot at 5.6 must be unshaken).
      const dt = this.clockRig ? t : dash.dashT;
      if (dt != null && t >= 7.0 && t < 8.0) { const [a, b] = dash.shakePx(dt); sx += a; sy += b; }
    } else for (const age of s.hitAge) if (age >= 0 && age < 0.1) { const a = 6 * (1 - age / 0.1); sx += a * noise(t, 5); sy += a * noise(t, 6); }
    c.roarShake = rs;
    // the view (unshaken) held since the last step: the drawn map is last frame's, so geo is exact only on a held view
    const lv = c.lastV;
    c.viewStable = !!lv && Math.abs(lv.x - v.x) < 0.5 && Math.abs(lv.y - v.y) < 0.5 && Math.abs(lv.scale - v.scale) < 1e-3 && lv.stand === stand;
    c.lastV = { x: v.x, y: v.y, scale: v.scale, stand };
    // (the dizzy sway is in the dizzy filter's UVs, oath-fx.js / oath-dizzy-filter.js: the camera holds still)
    const k = v.scale || 1;
    v = { x: v.x + sx / k, y: v.y + sy / k, scale: v.scale };
    try { canvas.pan({ x: v.x, y: v.y, scale: v.scale }); } catch { /* gone */ }
    if (c.shot) {
      // (the 3D stand: the shake / sway as a nudge of its look point; eased out under the push)
      const shot = { ...c.shot, lookX: c.shot.lookX + sx / rest.scale, lookY: c.shot.lookY + sy / rest.scale, stand, yaw: 0, tilt: 0, push: 1 };
      try { stage3d()?.camera?.set?.(shot); } catch { /* gone */ }
    }
    c.view ={ x: +v.x.toFixed(2), y: +v.y.toFixed(2), scale: +v.scale.toFixed(4) }; c.stand = +stand.toFixed(3); c.frames++;
    if (t >= 31.55) c.landedAtEnd = true;
  }

  /** The camera handed back: the rest view, the 3D stand off, the claim and the fence let go (idempotent). */
  #releaseCamera() {
    const c = this.cam;
    if (!c || c.released) return;
    c.released = true; c.landed = true;
    if (c.shot) { try { stage3d()?.camera?.set?.({ stand: 0, yaw: 0, tilt: 0, push: 1 }); } catch { /* gone */ } }
    const v = { x: c.rest.x, y: c.rest.y, scale: c.rest.scale };
    if (canvas?.ready && canvas.scene?.id === c.sceneId) { try { canvas.pan(v); } catch { /* gone */ } }
    else { try { const sc = game.scenes?.get(c.sceneId); if (sc) sc._viewPosition = v; } catch { /* gone */ } }
    c.view = { ...v };
    try { c.releaseClaim?.(); } catch { /* gone */ }
    try { c.resume?.(); } catch { /* gone */ }
  }

  /** The placeholder pictures (oath-fx.js), from the clock and where things are drawn. */
  #drawFx(s) {
    if (!canvas?.ready) return;
    if (!this.fx) { const a = performance.now(); try { this.fx = new OathFx({ chainLayout: this.chainLayout, dash: this.dash, rig: this.clockRig }); } catch (e) { warn("nidhogg-oath: fx could not be made", e); this.fx = false; } this.fxCtorMs = +(performance.now() - a).toFixed(2); }
    const g0 = performance.now();
    this.geo = this.#geo();
    if (this.prof && this.prof.length < 3) this.geoMs = +(performance.now() - g0).toFixed(2);
    const c = this.cam;
    if (c && this.dash === "new") {
      Object.assign(this.geo, { partyPred: c.pred ?? null, viewStable: !!c.viewStable, shake: c.roarShake ?? { sx: 0, sy: 0 } });
      // the prediction checked once against the real party shot (5.6 on, the view held a frame so the drawn map is the shot's)
      const pi = c.predInfo;
      if (pi && pi.at == null && c.pred && s.t >= 5.6 && s.t < 7.0 && c.viewStable) {
        let err = 0, chestErr = 0; const per = [];
        (this.geo.heroes ?? []).forEach((h, i) => {
          const p = c.pred.heroes?.[i];
          if (!h || !p) { per.push(null); return; }
          const a = h.rect, b = p.rect, e = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.x + a.w - b.x - b.w), Math.abs(a.y + a.h - b.y - b.h));
          const ce = Math.hypot(h.chest.x - p.chest.x, h.chest.y - p.chest.y);
          err = Math.max(err, e); chestErr = Math.max(chestErr, ce); per.push({ rect: +e.toFixed(2), chest: +ce.toFixed(2) });
        });
        Object.assign(pi, { at: +s.t.toFixed(3), err: +err.toFixed(2), chestErr: +chestErr.toFixed(2), per, over2px: err > 2 });
        if (err > 2) warn(`nidhogg-oath: the predicted party shot is ${err.toFixed(1)} px off the real one (the dash keeps the prediction)`);
      }
    }
    const res = oathResolution(s);
    if (this.fx) this.fx.draw(res.bodies === s.bodies && res.chains === s.chains ? s : { ...s, bodies: res.bodies, chains: res.chains }, this.geo);
  }

  /**
   * The roar pose on his rig: started at ROAR_AT so the jaw snaps open at 3.0 s, its timeline pinned to THIS clock every
   * frame (the rig samples real time; a rig's stepped clock, a seek or a late start would otherwise run it off the beat).
   */
  #roar(D) {
    const rig = this.rig;
    if (!rig?.animator) return;
    const len = 0.8 + 0.3 + ROAR_HOLD + 1.1;
    if (D < ROAR_AT || D >= ROAR_AT + len) { if (this.roarH && D < ROAR_AT) { try { this.roarH.cancel(); } catch { /* gone */ } this.roarH = null; } return; }
    if (!this.roarH) { try { this.roarH = rig.play("roar", { hold: ROAR_HOLD, restart: true }); } catch { this.roarH = null; } }
    const m = rig.animator.active?.find?.((o) => o.name === "roar");
    if (m) { m.t0 = performance.now() / 1000 - (D - ROAR_AT) / (m.speed || 1); rig.animator.dirty = true; }
    this.roarSeen = true;
  }

  #hideDragon() {
    const t = this.dragon;
    if (!t || t.destroyed || !t.mesh) return;
    this.touched.set(t.id, t);
    try { t.mesh.alpha = 0; } catch { /* gone */ }
    holdShadow(t, 0);
    this.dragonHidden = true;
  }
  #showToken(t) {
    if (!t || t.destroyed) return;
    try { if (t.mesh) t.mesh.alpha = t.alpha ?? 1; } catch { /* gone */ }
    holdShadow(t, 1);
    try { t.renderFlags?.set?.({ refreshState: true }); } catch { /* older core */ }
  }

  /** Over (or torn down): everything put back; the states (out of play, the Crystal Round's void) carry on. Idempotent. */
  finish() {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.timer);
    try { this.releaseCrystal?.(); } catch { /* gone */ }
    try { this.releaseGlow?.(); } catch { /* gone */ }
    try { this.releaseVoid?.(); } catch { /* gone */ }
    try { this.fx?.drop(); } catch { /* gone */ } this.fx = null;
    try { this.roarH?.cancel?.(); } catch { /* gone */ } this.roarH = null;
    for (const r of this.fireHolds ?? []) { try { r?.(); } catch { /* gone */ } }
    this.fireHolds = [];
    this.#releaseCamera();
    try { if (this.hud) showHud(this.hud, { fade: 0 }); } catch { /* gone */ }
    for (const t of this.touched.values()) this.#showToken(t);
    this.touched.clear();
    try { this.plate?.remove(); } catch { /* gone */ }
    _shows.delete(this);
    // the heroes' particle fire: a bake still in flight stops; the baked loops stay for a replay (dropped with the canvas)
    if (!_shows.size) { try { releaseOathFires({ keep: true }); } catch { /* gone */ } }
    this.resolveDone();
    log("nidhogg-oath: over");
  }

  status() {
    const D = this.D(), s = this.state;
    return { D: +D.toFixed(2), end: this.end, chainLayout: this.chainLayout, beat: s.beat, hud: +s.hud.toFixed(3), black: s.black, lid: +s.lid.toFixed(3), dragonHidden: !!this.dragonHidden,
      voidHeld: !!this.releaseVoid, crystalVisible: !!this.crystalTokenId && D >= this.beats.reveal, finished: this.finished,
      heroes: (this.heroes ?? []).map((h) => h?.name ?? null), hidden: this.others?.length ?? 0,
      frags: (this.fragPlan ?? []).map((p, i) => p && { slot: p.slot, from: p.slotFrom, real: this.realFrags?.[i]?.id ?? null, anchor: { x: Math.round(p.anchor.x), y: Math.round(p.anchor.y) }, err: this.geo?.frags?.[i]?.err ?? null, dh: this.geo?.frags?.[i]?.dh ?? null }),
      fx: this.fx?.status?.() ?? null, rig: !!this.rig, roar: !!this.roarSeen, sfx: (this.sfx ?? []).slice(), heartbeatAt: OATH_HEARTBEAT_AT,
      dashMode: this.dash, prof: this.prof ?? null,
      cam: this.cam ? { pred: this.cam.predInfo ?? null, fit: this.cam.fit ?? null, mode: this.cam.shot ? "3d" : "2d", landed: !!this.cam.landed, released: !!this.cam.released, frames: this.cam.frames, view: this.cam.view, rest: this.cam.rest, stand: this.cam.stand ?? 0, track: this.cam.track ?? null } : null };
  }
}

/**
 * The four heroes on this canvas (OATH_HEROES order, by actor name; else the party's other player characters): the show's
 * own pick, also used by the prepare to bake their fragment fire ahead. -> { toks (the candidates), used (ids), heroes }.
 */
/** A Soul Fragment token carries its owner's name and sheet but is never a hero (mirrors the ascension show). */
const isFragmentTok = (q) => !!q?.document?.flags?.[MODULE_ID]?.soulFragment;
export function findOathHeroes(dragonId, crystalTokenId) {
  const toks = (canvas.tokens?.placeables ?? []).filter((t) => t.actor && !t.destroyed && t.id !== dragonId && t.id !== crystalTokenId);
  const used = new Set();
  const heroes = OATH_HEROES.map((n) => {
    const t = toks.find((q) => !used.has(q.id) && !isFragmentTok(q) && String(q.actor?.name ?? q.name ?? "").toLowerCase().startsWith(n));
    if (t) used.add(t.id);
    return t ?? null;
  });
  const spare = toks.filter((q) => !used.has(q.id) && q.actor?.type === "character" && q.actor?.hasPlayerOwner && !isFragmentTok(q));
  for (let i = 0; i < 4; i++) if (!heroes[i] && spare.length) { heroes[i] = spare.shift(); used.add(heroes[i].id); }
  return { toks, used, heroes };
}

/** A hero's real Soul Fragment on the field: the token soul-tithe spawned for this owner, shown (not hidden). */
function isRealFragmentOf(q, hero) {
  const f = q?.document?.flags?.[MODULE_ID] ?? {};
  return f.soulFragment === true && !!hero?.actor?.uuid && f.soulFragmentOwner === hero.actor.uuid && !q.document.hidden;
}

/* ── Every client ──────────────────────────────────────────────────────── */

let _ticker = null, _tickerOwner = null;
function startTicker() {
  const tk = canvas?.app?.ticker ?? PIXI.Ticker.shared;
  if (_ticker && _tickerOwner === tk) return;
  if (_ticker) { try { _tickerOwner.remove(_ticker); } catch { /* gone */ } }
  _ticker = () => { for (const sh of [..._shows]) { try { sh.step(); } catch (e) { warn("nidhogg-oath: step threw", e); sh.finish(); } } };
  _tickerOwner = tk;
  // just before the render, after the crystal host (its hold reads this frame's state)
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 2);
}

/**
 * Play the Oath on THIS client. spec: { sceneId, dragonTokenId, crystalTokenId, startedAt? }. Resolves when it is over
 * here (at once where nothing is drawn). opts.clock: a stepped clock for rigs; opts.startAt: seconds already gone
 * (default: from spec.startedAt on the server clock, so every client is on the GM's second).
 */
export function playNidhoggOathLocal(spec, opts = {}) {
  try {
    if (!spec || !canvas?.ready || typeof PIXI === "undefined" || !shouldRender()) return Promise.resolve();
    if (spec.sceneId && canvas.scene?.id !== spec.sceneId) return Promise.resolve();
    if (_shows.size && [..._shows].some((s) => !s.finished && s.specId && s.specId === spec.id)) return Promise.resolve();
    const startAt = opts.startAt ?? (opts.clock ? 0 : lateStartAt(spec.startedAt));
    if (startAt >= OATH_END) return Promise.resolve();
    const dragon = canvas.tokens.get(spec.dragonTokenId) ?? null;
    const show = new NidhoggOathShow({ dragon, crystalTokenId: spec.crystalTokenId, clock: opts.clock ?? null, startAt, chainLayout: spec.chainLayout ?? opts.chainLayout ?? OATH_CHAINS, dash: spec.dash ?? opts.dash ?? OATH_DASH });
    show.specId = spec.id ?? null;
    _shows.add(show);
    startTicker();
    return show.done;
  } catch (e) {
    warn("nidhogg-oath: the show could not start", e);
    return Promise.resolve();
  }
}

/**
 * GM: start the Oath on every client and return its clock, or null when nobody is watching (the rules then run at
 * once). at(s) resolves at second s on the GM's wall clock; done when it is over (and the GM's own show, if it draws,
 * has finished).
 */
export function presentNidhoggOath(spec) {
  const beats = oathBeats();
  try { Hooks.callAll("fu.bossShowStart", { show: "nidhogg-oath", kind: "oath", startedAt: serverNow(), sceneId: spec?.sceneId ?? null, coreTokenId: spec?.crystalTokenId ?? null, beats }); } catch { /* music only (adaptive-bgm/nidhogg-music-director.js) */ }
  try { if (!shouldRender() && !hasOtherViewers()) return null; } catch { return null; }
  const full = { ...spec, id: foundry.utils.randomID(), startedAt: serverNow() };
  try { game.socket?.emit?.(`module.${MODULE_ID}`, { type: MSG, spec: full }); } catch (e) { warn("nidhogg-oath: broadcast failed", e); }
  const local = playNidhoggOathLocal(full, { startAt: 0 });
  const t0 = performance.now();
  const until = (s) => new Promise((r) => setTimeout(r, Math.max(0, t0 + s * 1000 - performance.now())));
  return { at: (s) => until(s), done: Promise.all([until(OATH_END), local]).then(() => {}), beats };
}

/*
 * (WP6, the fps pass) The show's first-frame work, made AHEAD. On the real GPU its first frame was 140-175 ms: the dizzy
 * filter's program compile (~100 ms, moved to frame 1 in WP5b3 so it would not hit mid-dash) plus the texture canvases
 * (~6 ms); the dash cards' program compiled at 4.51 (~10 ms) and the flash masks' at 7.07 (~9 ms). None of it depends on
 * the moment or the field, so the transition's prepare (boss-cycle.js syncPrepares, every client, while the battle is
 * on this canvas) does it in idle moments, one task each, never while a show plays here. A task not done yet is done
 * on the show's own frame, as before. -> release() (stops what is left; what is made stays).
 */
const PREP_DELAY_S = 8;
let _lastPrep = null;
export function prepareNidhoggOath(spec = {}) {
  if (typeof document === "undefined" || typeof PIXI === "undefined") return () => {};
  try { if (!shouldRender()) return () => {}; } catch { return () => {}; }
  const tasks = oathFxPrepTasks();
  // (2026-12-12) first: the heroes' particle fragment fire, baked in the fragments' Worker (one art capture each here, ~1-3 ms;
  // the bake itself, ~1 s a hero, never on this thread). The show asks again at its start for any not baked by then.
  tasks.unshift(["fires", () => { requestOathFires(findOathHeroes(spec?.bossTokenId ?? null, spec?.coreTokenId ?? null).heroes, "prepare"); }]);
  try { preloadSfx(oathSfxUrls()).catch(() => {}); } catch { /* sound only */ }
  const job = (_lastPrep = { stop: false, timer: null, done: [], ms: 0, worst: 0, finished: false, started: performance.now() });
  const idle = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 50));
  const run = () => {
    if (job.stop || !tasks.length) return;
    if (_shows.size || (globalThis.__FU_NIDHOGG_FALL__?.shows?.() ?? []).some((sh) => !sh.finished)) { job.timer = setTimeout(() => { job.timer = null; idle(run); }, 1000); return; }
    if (!canvas?.ready || !canvas.app?.renderer) { job.timer = setTimeout(() => { job.timer = null; idle(run); }, 1000); return; }
    const [name, fn] = tasks.shift(), t0 = performance.now();
    let ret = null;
    try { ret = fn(); } catch (e) { warn(`nidhogg-oath: "${name}" could not be made ahead (made on the show's frame)`, e); }
    const ms = performance.now() - t0;
    job.done.push([name, +ms.toFixed(1)]); job.ms += ms; job.worst = Math.max(job.worst, ms);
    // a task that works off this thread (the dizzy program made off-thread, oath-fx.js makeDizzyAhead) returns a promise:
    // the next task waits for it, so the render that follows finds the program linked
    if (ret && typeof ret.then === "function") { ret.then(next, next); return; }
    next();
  };
  const next = () => {
    if (job.stop) return;
    if (tasks.length) { idle(run); return; }
    job.finished = true;
    log(`nidhogg-oath: the show's first-frame work made ahead (${job.done.map(([n, m]) => `${n} ${m} ms`).join(", ")})`);
  };
  const delay = Number.isFinite(spec?.delayS) ? Math.max(0, spec.delayS) : PREP_DELAY_S;
  job.timer = setTimeout(() => { job.timer = null; idle(run); }, delay * 1000);
  return () => { job.stop = true; clearTimeout(job.timer); if (!_shows.size) { try { releaseOathFires({ keep: true }); } catch { /* gone */ } } };
}

/* ── As a Boss Cycle transition (boss-rules/boss-cycle-styles.js) ─────────── */

registerBossCycleTransition(NIDHOGG_OATH_TRANSITION, {
  present: (spec) => presentNidhoggOath({ sceneId: spec.sceneId, dragonTokenId: spec.bossTokenId, crystalTokenId: spec.coreTokenId }),
  prepare: (spec) => prepareNidhoggOath(spec),
  // his hold on the souls breaks and he is gone just after the full black; the Crystal is in play shortly before the eyes open
  beats: () => { const b = oathBeats(); return { down: b.down, hidden: b.hidden, reveal: b.reveal }; },
});

let _hooked = false;
export function initNidhoggOath() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  game.socket?.on?.(`module.${MODULE_ID}`, (m) => { if (m?.type === MSG) playNidhoggOathLocal(m.spec); });
  Hooks.on("canvasTearDown", () => { for (const sh of [..._shows]) sh.finish(); try { releaseOathFires(); } catch { /* gone */ } });
  globalThis.__FU_NIDHOGG_OATH__ = {
    /** Play it on THIS client only (no rules): { dragonTokenId, crystalTokenId, chainLayout? }. e.g. play({ dragonTokenId, crystalTokenId }, { startAt: 9 })
     *  chainLayout "artery" (default) | "arch" (in spec or opts; present() carries it in the spec to every client). */
    play: (spec, opts) => playNidhoggOathLocal({ sceneId: canvas.scene?.id, ...spec }, opts),
    /** GM rig: present it to every client (no rules; the broadcast the Boss Cycle sends). */
    present: (spec) => presentNidhoggOath({ sceneId: canvas.scene?.id, ...spec }),
    /** Jump every running show to show second D (rigs; works with the real clock too). */
    seek: (D) => { for (const sh of _shows) sh.seek(D); return _shows.size; },
    status: () => [..._shows].map((s) => s.status()),
    /** Rigs: the battle-time warm-up now ({ delayS } default 8 s) -> release; prepared(): the last one + what is warm. */
    prepare: (spec) => prepareNidhoggOath(spec),
    prepared: () => ({ job: _lastPrep && { done: _lastPrep.done, ms: +_lastPrep.ms.toFixed(1), worst: +_lastPrep.worst.toFixed(1), finished: _lastPrep.finished }, warm: oathFxWarmStatus(), fires: oathFireStatus() }),
    /** Rigs: the heroes' particle fire loops now (no idle wait) -> how many were asked; fires() their state. */
    bakeFires: (spec = {}) => requestOathFires(findOathHeroes(spec.dragonTokenId ?? null, spec.crystalTokenId ?? null).heroes, "rig"),
    fires: () => oathFireStatus(),
    shows: () => [..._shows],
    state: oathState, beats: oathBeats,
  };
}
