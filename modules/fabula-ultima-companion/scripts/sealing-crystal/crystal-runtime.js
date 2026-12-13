// ============================================================================
// Sealing Crystal — the in-game host (every client).
//
// Any token flagged `flags.fabula-ultima-companion.sealingCrystal` (on the token
// or its actor) is drawn as the 3D pixel crystal the user approved (mockup v33,
// docs/nidhogg-boss-design.md §7): its own token art, as a live texture, so it
// works with Battle depth Off and under the 3D camera alike (§7a). The token's
// mesh stays (targeting, hit areas) but is drawn invisible.
//
// WHERE: the crystal's feet are the token's feet, where the 3D camera draws them
// (battle-stage-3d drawnMap) or the token's bottom centre when flat. One effect
// pixel = PX scene px at drawn scale 1 (2 px on a 110 px grid: the mockup's
// "pixel size 2", ~3x a PC on the Great Seal). It sits at the token's own depth.
//
// STATE (read from the token's actor each frame, nothing written):
//   - crack stage from HP: <= 75 / 50 / 25 % -> stage 1 / 2 / 3 (§3, §7b). A new
//     stage on this client plays its crack reveal + beam burst + a hit.
//   - an HP drop -> a hit (struck facets flash, glass debris, soul sparks).
//
// COST: the painting runs in a Worker (crystal-worker.js); this thread only
// uploads two textures per frame. At most one frame is in flight, so a slow
// machine simply gets a lower crystal frame rate, never a long main-thread
// frame. No Worker (blocked, failed to load) -> painted here at LOCAL_HZ.
// Rate: the "Effects frame rate" client option (60 / 30), as the Soul Tithe FX.
//
// OUT OF PLAY (battle-director/out-of-play.js): not drawn at all (Nidhogg's body
// while the dragon fights). A SHOW may take the crystal over meanwhile
// (holdCrystal: Nidhogg's fall fades it in solid and flashes it clear, or pops it
// in): the show's state wins over out-of-play until the show lets go.
// THE VOID (arena-void.js, the Crystal Round's black): no floor, so its light is
// no longer clipped at the floor line.
// THE HEARTBEAT (crystal-heartbeat.js): in the Ascension rounds, one ghost of the live frame per beat, in front of the
// crystal (two more sprites on the same textures); the rate from Zero Power + the state AE. Option "crystalHeartbeat".
// ============================================================================

import { warn, log } from "../battle-director/logger.js";
import { shouldRender } from "../battle-director/presentation-clock.js";
import { getClientOption } from "../shared/client-options.js";
import { wantsParticle } from "../shared/particle-flame/trial-switch.js";
import { FRAME } from "./crystal-painter.js";
import { channel, channelMode, placeAfter, holdShadow, bufferSprite, takeFrame } from "./crystal-host-lib.js";
import { CrystalDeathShow, prepareCrystalDeath } from "./crystal-death-show.js";
import { registerExternalDefeat } from "../battle-director/defeat-fx.js";
import { preloadSfx } from "../battle-director/director-sfx.js";
import { DEATH_SFX_URLS } from "./crystal-death-sfx.js";
import { isOutOfPlay } from "../battle-director/out-of-play.js";
import { voidUp, initArenaVoid } from "./arena-void.js";
import { SOUL_UP_FX } from "./nidhogg-fall.js";
import { crackStage, crackFloorOf } from "./crack-stage.js";
import { HEARTBEAT, heartbeatStateOf, bpmFor, ghostAt, makeBeatClock, makeRateTracker } from "./crystal-heartbeat.js";
import { makeFreshGate, gateHidden, gateVisible, gateFrame, gateOpen } from "./crystal-fresh-gate.js";

const MODULE_ID = "fabula-ultima-companion";
export const CRYSTAL_FLAG = "sealingCrystal";
/** Scene px per effect px at drawn scale 1, on a 110 px grid (the Great Seal's). */
const PX_AT_110 = 2;
const pxNow = () => PX_AT_110 * ((canvas.grid?.size || 110) / 110);
/** Main-thread fallback rate: the painting costs 8-19 ms, so keep it rare. */
const LOCAL_HZ = 15;

let FX_HZ = 60;
/** Idle rate (30 Hz look, approved 2026-12-12): no show, no hit or stage change in the last 1-2 s, not dying; back to FX_HZ otherwise. */
const IDLE_HZ = 30;
// S3 floor cache: bumped when any Boss Cycle state AE changes; a host re-reads crackFloorOf only then (not per frame)
let _floorEpoch = 0;
const bumpFloor = (ae) => { if (ae?.flags?.[MODULE_ID]?.bossCycleState !== undefined) _floorEpoch++; };
let _frozen = false;   // rigs: stop asking for frames (the last one stays)
function applyRateOption() {
  const v = Number(getClientOption("fxFrameRate"));
  FX_HZ = v === 30 || v === 60 ? v : 60;
}
// The heartbeat pulse (crystal-heartbeat.js): the "Crystal heartbeat pulse" client option; rigs may force a round / no blur
let HB_ON = true, _hbForce = null, _hbBlur = true;
const applyHeartbeatOption = () => { HB_ON = getClientOption("crystalHeartbeat") !== "off"; };
/** Another show on this client that the pulse must not beat over (the holds of the Oath / fall / return are showFn). */
function otherShowPlaying() {
  for (const sh of _shows.values()) if (!sh.finished) return true;
  try { if ((globalThis.__FU_NIDHOGG_FALL__?.shows?.() ?? []).some((sh) => !sh.finished)) return true; } catch { /* none */ }
  return false;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function isCrystalDoc(doc) {
  return doc?.flags?.[MODULE_ID]?.[CRYSTAL_FLAG] === true || doc?.actor?.flags?.[MODULE_ID]?.[CRYSTAL_FLAG] === true;
}
// The crack stage rule lives in a leaf (crack-stage.js) so the boss rule's BOSS_STAGE reads the same thresholds.
export { crackStage };
function hpOf(token) {
  const p = token?.actor?.system?.props ?? {};
  return { hp: Number(p.current_hp), max: Number(p.max_hp) };
}

/* ── One crystal ────────────────────────────────────────────────────────── */

let _uid = 0;
const _hosts = new Map();   // tokenId -> CrystalHost

class CrystalHost {
  constructor(token) {
    this.token = token; this.id = `c${++_uid}:${token.id}`;
    this.ready = false; this.inflight = false; this.seq = 0; this.frames = 0; this.shown = false;
    this.nextDue = -Infinity; this.missed = false; this.lastSt = null; this.spare = { color: null, light: null };
    this.stage = null; this.stageT = -1e9; this.hitT = null; this.hitSide = 1; this.lastHp = null;
    this.override = null;       // rigs: { stage }
    this.floorAt = -1; this.floorActor = null; this.floorVal = 0;   // #floor's cache (the Oath's stage floor)
    this.showFn = null;         // a show's hold (holdCrystal): (nowMs) -> null (hidden) | { alpha, reveal, opaque, sweep, flameK, scale, hitAge, debris, close, flameSee, stepFade }
    this.cost = new Float32Array(240); this.costAt = 0; this.costN = 0;
    this.recv = new Float32Array(240); this.recvAt = 0; this.recvN = 0;   // main thread: taking a frame in (copy + flag)
    this.deathT = null;
    // the heartbeat pulse: state cache (per state-AE epoch), the boss actor (Zero Power), rate + beat clocks, the ghost (made at the first beat)
    this.hb = { at: -1, actor: null, state: null, boss: null, bossAt: -1e9, round: 0, bpm: 0, beats: 0, rate: makeRateTracker(), clock: makeBeatClock() };
    this.ghost = null; this.gate = makeFreshGate();
    this.sghost = null;         // a show's own beat ghosts (#showBeat: the Oath's strong beat)
    const { W, H } = FRAME;
    this.root = new PIXI.Container();
    this.root.name = `fud-sealing-crystal:${token.id}`; this.root.eventMode = "none"; this.root.visible = false;
    this.color = bufferSprite(W, H); this.light = bufferSprite(W, H);
    this.light.sp.blendMode = PIXI.BLEND_MODES.ADD;
    for (const s of [this.color.sp, this.light.sp]) { s.position.set(-FRAME.CX, -FRAME.FLOOR); this.root.addChild(s); }
    canvas.primary.addChild(this.root);
    channel().init(this.id, FRAME, undefined, (m) => this.#onMessage(m));
  }
  /**
   * First-use cost of the particle flame (building it, JIT of its paint) landed in the first fall's crystal fade-in
   * (66.7 / 66.7 / 49.9 ms frames, staging-verify-push3 D2). Build it once, early, while nothing is on screen: the painter's
   * real flame, a moment after the host is ready, in idle time. The look is untouched (same flame, same code).
   */
  #warmFlameLater() {
    if (this.warmQueued || !wantsParticle("crystal", this.token?.id)) return;
    this.warmQueued = true;
    const run = () => { try { if (!this.destroyed && this.ready && this.deathT == null && !this.dying) channel().warmFlame(this.id); } catch { /* a cold first frame, as before */ } };
    setTimeout(() => { if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 2000 }); else run(); }, 1500);
  }
  #onMessage(m) {
    if (m.type === "ready") { this.ready = true; this.inflight = false; this.#warmFlameLater(); return; }
    if (m.type === "warmflame") { this.warmMs = m.ms; return; }
    if (m.type === "restart") { this.ready = false; this.inflight = false; channel().init(this.id, FRAME, undefined, (x) => this.#onMessage(x)); return; }
    if (m.type === "error") { this.inflight = false; return; }
    if (m.type !== "frame" || this.destroyed) return;
    this.inflight = false;
    const r0 = performance.now();
    try {
      takeFrame(this.color, m.color, m.cRect, FRAME.W);
      takeFrame(this.light, m.light, m.lRect, FRAME.W);
    } catch (e) { warn("sealing-crystal: upload failed", e); }
    this.spare = { color: m.color, light: m.light };
    this.recv[this.recvAt] = performance.now() - r0; this.recvAt = (this.recvAt + 1) % this.recv.length; if (this.recvN < this.recv.length) this.recvN++;
    this.shown = true; this.frames++; gateFrame(this.gate, m.seq ?? this.seq);
    // a tick went by while it was painted: the next frame now, not at the next tick (crystal death 60 fps pass,
    // 2026-11-17; as nidhogg-fall-show.js Layer)
    if (this.missed && this.lastSt && !_frozen && !this.dying) { this.missed = false; this.#ask(performance.now(), this.lastSt, this.hz, true); }
    this.cost[this.costAt] = m.ms ?? 0; this.costAt = (this.costAt + 1) % this.cost.length; if (this.costN < this.cost.length) this.costN++;
  }
  /** Every display frame: hide the mesh, ride the feet, take the state, ask for the next frame on a tick. */
  step(now) {
    const token = this.token, mesh = token?.mesh;
    if (!token || token.destroyed || !mesh || mesh.destroyed) return;
    try { mesh.alpha = 0; } catch { /* gone */ }
    holdShadow(token, 0);
    const map = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(token) ?? null;
    const fx = map ? map.bx : token.x + token.w / 2, fy = map ? map.by : token.y + token.h, m = map ? map.m : 1;
    const px = pxNow();
    // a show's hold wins over out-of-play; a pop scales it about its soul
    const show = this.showFn ? (() => { try { return this.showFn(now); } catch { return null; } })() : undefined;
    const sc = show ? Math.max(0.01, Number(show.scale) || 1) : 1, up = SOUL_UP_FX * px * m;
    this.root.position.set(fx, fy - up + up * sc);
    this.root.scale.set(px * m * sc);
    placeAfter(this.root, mesh);
    const gone = show !== undefined ? !show || !(show.alpha > 0.001) : isOutOfPlay(token.actor);
    const vis = token.visible !== false && shouldRender() && !gone;
    // dying: its death show (its own painter and sprites) has taken over
    if (vis) gateVisible(this.gate, this.seq, now); else gateHidden(this.gate, this.shown);
    this.root.visible = vis && this.shown && !this.dying && gateOpen(this.gate, now);
    this.root.alpha = show ? Math.min(1, show.alpha) : token.document?.hidden ? 0.5 : 1;
    this.#readState(now);
    this.#pulse(now);
    this.#showBeat(show);
    if (!vis || !this.ready || _frozen || this.dying) { this.lastSt = null; return; }
    const hz = this.#hz(show, now / 1000), tick = Math.floor((now / 1000) * hz);
    this.hz = hz;
    const st = { stage: this.stage, stageT: this.stageT, hitT: this.hitT, hitSide: this.hitSide, deathT: this.deathT, floorClip: this.deathT == null && !voidUp() };
    if (show) {
      st.reveal = show.reveal ?? 1; st.opaque = show.opaque ?? 0; st.sweep = show.sweep ?? null; st.flameK = show.flameK ?? 1;
      // Nidhogg's return: the dark closing in (crystal-painter st.close), and how much of the soul shows through
      if (show.close) st.close = { front: show.close.front };
      if (show.flameSee != null) st.flameSee = show.flameSee;
      if (show.debris === false) st.debris = false;
      // the Ascension's white in it and its leaking cracks (crystal-render ASC_LOOK); absent = as before
      if (show.ascWhite > 0) st.ascWhite = show.ascWhite;
      if (show.ascCracks > 0) st.ascCracks = show.ascCracks;
      // the first-fall TRIAL's NES-style steps (crystal-painter st.stepFade -> crystal-stepfade.js); absent = as before
      if (show.stepFade) st.stepFade = { step: show.stepFade.step, pop: show.stepFade.pop, style: show.stepFade.style };
      if (show.hitAge != null) { st.hitT = tick / hz - show.hitAge; st.hitSide = 1; }
    }
    // the particle flame (shared/particle-flame/trial-switch.js): the idle path, and a show's hold that asks for it
    // (show.particleFlame: the fall). Other holds (return, Oath, Ascension, Zero tick) and the death keep the current flame
    if ((!show || show.particleFlame === true) && this.deathT == null && wantsParticle("crystal", token.id)) st.soulFlame = "particle";
    this.lastSt = st;
    this.#ask(now, st, hz);
  }
  /** The rate this frame wants: LOCAL_HZ on the main-thread fallback; IDLE_HZ (capped by FX_HZ) when idle; else FX_HZ. */
  #hz(show, s) {
    if (channelMode() === "local") return LOCAL_HZ;
    const idle = !show && this.deathT == null && !this.dying && s - this.stageT > 2 && (this.hitT == null || s - this.hitT > 1);
    return idle ? Math.min(FX_HZ, IDLE_HZ) : FX_HZ;
  }
  /**
   * Ask for the frame at now (one in flight), once every 1 / hz s on a running due time with a few ms of slack (a "new
   * floor(now * hz)" rule skips asks when the display's ticks straddle its lines); a tick that finds one in flight
   * marks it missed, and the next is asked as soon as that one is in (late). Painted at its hz grid's time, as before.
   */
  #ask(now, st, hz, late = false) {
    if (!this.ready) return;
    const period = 1000 / hz, slack = Math.min(4, period / 4);
    // idle 30 -> 60 (hit / stage / show): do not wait out the rest of the slower period
    if (hz > (this.askHz ?? hz)) this.nextDue = Math.min(this.nextDue, now);
    this.askHz = hz;
    if (!late && now + slack < this.nextDue) return;
    if (this.inflight) { this.missed = true; return; }
    this.nextDue = Math.max(this.nextDue + period, now + period - slack);
    this.inflight = true; this.missed = false;
    const { color, light } = this.spare;
    this.spare = { color: null, light: null };
    channel().draw(this.id, ++this.seq, Math.floor((now / 1000) * hz) / hz, st, color, light);
  }
  #readState(now) {
    const s = now / 1000, { hp, max } = hpOf(this.token);
    // the cracks never close: the Oath's recorded stage is a floor (persisted on the core's state AE, so a fresh client reads it)
    const stage = this.override?.stage ?? Math.max(crackStage(hp, max), this.#floor());
    if (this.stage == null) { this.stage = stage; if (stage >= 3) this.#prepareDeath(); }   // as it is when first seen: no reveal
    else if (stage !== this.stage) {
      if (stage > this.stage) { this.stageT = s; this.#hit(s); }
      this.stage = stage;
      if (stage >= 3) this.#prepareDeath();
    }
    if (Number.isFinite(hp)) {
      if (this.lastHp != null && hp < this.lastHp && this.stageT !== s) this.#hit(s);
      this.lastHp = hp;
    }
  }
  #floor() {
    const actor = this.token?.actor ?? null;
    if (this.floorAt !== _floorEpoch || this.floorActor !== actor) { this.floorVal = crackFloorOf(actor); this.floorAt = _floorEpoch; this.floorActor = actor; }
    return this.floorVal;
  }
  /**
   * The heartbeat pulse (crystal-heartbeat.js): the rate from the core's state AE + Nidhogg's Zero Power (they change with
   * the Zero Power tick); one ghost per beat, sharing the live textures. No beat while a show holds the crystal (Oath,
   * fall, return: showFn), while it dies, while a death / fall show plays, when it is not drawn, or with the option off.
   */
  #pulse(now) {
    const hb = this.hb, actor = this.token?.actor ?? null;
    if (hb.at !== _floorEpoch || hb.actor !== actor) { hb.state = heartbeatStateOf(actor); hb.at = _floorEpoch; hb.actor = actor; }
    const zp = hb.state?.permanent ? this.#bossZp(now) : null;
    const r = hb.rate.step(_hbForce ? { phase: "exposed", permanent: true, ascended: false, ascArmedRound: _hbForce.armed ?? null } : hb.state, _hbForce ? _hbForce.zp : zp, now / 1000);
    hb.round = r.round; hb.bpm = r.bpm;
    const on = HB_ON && r.round > 0 && !this.showFn && !this.dying && this.deathT == null && !_frozen && this.root.visible && !otherShowPlaying();
    const b = hb.clock.step(now / 1000, on ? r.bpm : 0);
    if (b.beat) hb.beats++;
    const g = on && b.age != null ? ghostAt(b.age, b.period) : null;
    if (!g) { if (this.ghost) this.ghost.root.visible = false; return; }
    const gh = this.ghost ?? this.#ghostMake();
    if (!gh) return;
    gh.root.visible = true; gh.root.alpha = g.alpha; gh.root.scale.set(g.scale);
    // the blur in screen px: BLUR_FX effect px at the crystal's drawn scale (zoom, 3D depth), not grown with the ghost
    if (gh.filters.length) {
      const wt = this.root.worldTransform, blur = HEARTBEAT.BLUR_FX * Math.hypot(wt.a, wt.b);
      if (Math.abs(blur - gh.blur) > 0.05 * Math.max(1, gh.blur)) { gh.blur = blur; for (const f of gh.filters) f.blur = blur; }
    }
  }
  /** Nidhogg's Zero Power: his token on this scene (the core's bossCycleOf = his world actor id), looked up every 2 s. */
  #bossZp(now) {
    const hb = this.hb;
    if (now - hb.bossAt > 2000) {
      hb.bossAt = now;
      const td = this.token?.document, id = td?.flags?.[MODULE_ID]?.bossCycleOf ?? null, tokens = td?.parent?.tokens?.contents ?? [];
      const bossTd = id
        ? tokens.find((t) => t.actorId === id && t.flags?.[MODULE_ID]?.bossCycleCore !== true)
        : tokens.find((t) => t.id !== td?.id && (t.actor?.flags?.[MODULE_ID]?.bossCycle || game.actors?.get?.(t.actorId)?.flags?.[MODULE_ID]?.bossCycle));
      hb.boss = bossTd?.actor ?? (id ? game.actors?.get?.(id) : null) ?? null;
    }
    const v = Number(hb.boss?.system?.props?.zero_power_value);
    return Number.isFinite(v) ? v : null;
  }
  /** The ghost: two sprites on the SAME live textures (the crystal's box of them), in front of the crystal, scaled about its centre. */
  #ghostMake() {
    if (this.ghost === false) return null;
    try {
      const { BOX, CENTER_UP_FX } = HEARTBEAT, w = BOX.x1 - BOX.x0, h = BOX.y1 - BOX.y0;
      const root = new PIXI.Container();
      root.name = "fud-crystal-heartbeat"; root.eventMode = "none"; root.visible = false;
      root.position.set(0, -CENTER_UP_FX);
      const filters = [];
      for (const [src, add] of [[this.color.sp, false], [this.light.sp, true]]) {
        const sp = new PIXI.Sprite(new PIXI.Texture(src.texture.baseTexture, new PIXI.Rectangle(BOX.x0, BOX.y0, w, h)));
        sp.position.set(BOX.x0 - FRAME.CX, BOX.y0 - FRAME.FLOOR + CENTER_UP_FX);
        if (_hbBlur && typeof PIXI.BlurFilter === "function") {
          // one cheap pass pair per sprite; the light's ADD goes on its filter (the filter's output is what is blended)
          const f = new PIXI.BlurFilter(1, 1, undefined, 5);
          if (add) f.blendMode = PIXI.BLEND_MODES.ADD;
          sp.filters = [f]; filters.push(f);
        } else if (add) sp.blendMode = PIXI.BLEND_MODES.ADD;
        root.addChild(sp);
      }
      this.root.addChild(root);   // after the two crystal sprites: in front
      this.ghost = { root, filters, blur: -1 };
    } catch (e) { warn("sealing-crystal: the heartbeat ghost could not be made", e); this.ghost = false; }
    return this.ghost || null;
  }
  /**
   * A show's own beat (the Oath's strong beat: crystal-heartbeat.js OATH_BEAT, sent as the hold's `ghosts`: one
   * { alpha, scale } | null per ghost). Sharp copies (no blur) of the whole live frame, in front, about its
   * centre, on the SAME live textures as the round pulse's ghost (it spins with the crystal). Made (hidden) the first
   * frame a hold carries `ghosts`, so the beat itself makes nothing; sprites only (the batch shader the crystal uses).
   */
  #showBeat(show) {
    const list = show && Array.isArray(show.ghosts) ? show.ghosts : null;
    if (list && !this.sghost && this.sghost !== false) this.#showGhostsMake(list.length);
    const gs = this.sghost || null;
    if (!gs) return;
    const on = !!list && this.root.visible;
    gs.forEach((root, i) => {
      const g = on ? list[i] : null;
      root.visible = !!g;
      if (g) { root.alpha = g.alpha; root.scale.set(g.scale); }
    });
  }
  #showGhostsMake(n) {
    try {
      // the WHOLE frame (not the round pulse's BOX crop): at 2.2x the crop's cut through the outer glow read as a hard-edged
      // box (oath-beat-roar run 1); the frame's own edges are clean (the crystal itself never shows them)
      const { CENTER_UP_FX } = HEARTBEAT, BOX = { x0: 0, y0: 0 }, w = FRAME.W, h = FRAME.H;
      this.sghost = Array.from({ length: Math.max(1, Math.min(8, n)) }, () => {
        const root = new PIXI.Container();
        root.name = "fud-crystal-show-beat"; root.eventMode = "none"; root.visible = false;
        root.position.set(0, -CENTER_UP_FX);
        for (const [src, add] of [[this.color.sp, false], [this.light.sp, true]]) {
          const sp = new PIXI.Sprite(new PIXI.Texture(src.texture.baseTexture, new PIXI.Rectangle(BOX.x0, BOX.y0, w, h)));
          sp.position.set(BOX.x0 - FRAME.CX, BOX.y0 - FRAME.FLOOR + CENTER_UP_FX);
          if (add) sp.blendMode = PIXI.BLEND_MODES.ADD;
          root.addChild(sp);
        }
        this.root.addChild(root);   // after the crystal sprites: in front
        return root;
      });
    } catch (e) { warn("sealing-crystal: the show's beat ghosts could not be made", e); this.sghost = false; }
  }
  /** Its sprites' own sub-textures and filters only: the base textures are the crystal's (destroyed with its root). */
  dropGhost() {
    for (const root of this.sghost || []) { try { root.parent?.removeChild(root); root.destroy({ children: true, texture: true, baseTexture: false }); } catch { /* gone */ } }
    this.sghost = null;
    const gh = this.ghost;
    this.ghost = null;
    if (!gh) return;
    try { gh.root.parent?.removeChild(gh.root); gh.root.destroy({ children: true, texture: true, baseTexture: false }); } catch { /* gone */ }
    for (const f of gh.filters) { try { f.destroy(); } catch { /* gone */ } }
  }
  #hit(s) { this.hitT = s; this.hitSide = Math.random() < 0.5 ? -1 : 1; }
  /**
   * Its last crack stage: warm the death's painters now (crystal-death-show.js prepareCrystalDeath), a moment after
   * the stage's own burst; released when it dies (the death's painters keep the lanes) or the host goes.
   */
  #prepareDeath() {
    if (this.deathPrep || this.prepTimer || this.destroyed) return;
    this.prepTimer = setTimeout(() => {
      this.prepTimer = null;
      if (this.destroyed || this.dying) return;
      try { this.deathPrep = prepareCrystalDeath(undefined); } catch (e) { warn("sealing-crystal: the death's rehearsal could not start", e); }
    }, 2500);
  }
  releaseDeathPrep() {
    clearTimeout(this.prepTimer); this.prepTimer = null;
    try { this.deathPrep?.(); } catch { /* gone */ }
    this.deathPrep = null;
  }
  hit() { this.#hit(performance.now() / 1000); }
  destroy() {
    this.destroyed = true;
    this.releaseDeathPrep();
    channel().drop(this.id);
    this.dropGhost();   // first: its sprites share the crystal's base textures, which the root's destroy takes
    try { this.root.parent?.removeChild(this.root); this.root.destroy({ children: true, texture: true, baseTexture: true }); } catch { /* gone */ }
    const token = this.token;
    if (token && !token.destroyed) {
      try { if (token.mesh) token.mesh.alpha = token.alpha ?? 1; } catch { /* gone */ }
      holdShadow(token, 1);
      try { token.renderFlags?.set?.({ refreshState: true }); } catch { /* older core */ }
    }
  }
  status() {
    const stat = (r, n) => { const a = Array.from(r.subarray(0, n)).sort((x, y) => x - y); return a.length ? { avg: +(a.reduce((q, v) => q + v, 0) / a.length).toFixed(2), p95: +a[Math.floor(a.length * 0.95)].toFixed(2) } : null; };
    return {
      tokenId: this.token?.id, name: this.token?.name, stage: this.stage, frames: this.frames, ready: this.ready, dying: this.deathT != null,
      visible: this.root.visible, paintMs: stat(this.cost, this.costN), recvMs: stat(this.recv, this.recvN),
      heartbeat: this.heartbeatStatus(),
      held: !!this.showFn, asc: this.lastSt?.ascWhite ?? 0,   // (rigs: a show's hold, and the Ascension's white in the last paint)
    };
  }
  heartbeatStatus() {
    const hb = this.hb, g = this.ghost || null;
    return { on: HB_ON, round: hb.round, bpm: +hb.bpm.toFixed(1), beats: hb.beats, zp: hb.boss ? Number(hb.boss.system?.props?.zero_power_value) : null,
      boss: hb.boss?.name ?? null, state: hb.state, ghost: g ? { visible: g.root.visible, alpha: +g.root.alpha.toFixed(3), scale: +g.root.scale.x.toFixed(3), blur: +g.blur.toFixed(2), filters: g.filters.length } : null,
      showBeat: this.sghost ? this.sghost.map((r) => (r.visible ? { alpha: +r.alpha.toFixed(3), scale: +r.scale.x.toFixed(3) } : null)) : null };
  }
  resetCost() { this.costN = 0; this.costAt = 0; this.recvN = 0; this.recvAt = 0; }
}

/**
 * A show takes this crystal over (every client plays its own show): fn(nowMs) -> null (hidden) or its state
 * { alpha, reveal, opaque, sweep, flameK, scale, hitAge, debris, close: { front } (the return's dark closing in,
 * return-close.js), flameSee (the soul through the glass, LOOK's 0.4 by default) }. Returns the release; the crystal then follows its
 * token again (out of play = hidden). A crystal whose token is not drawn yet is held once it is.
 */
const _pendingHolds = new Map();   // tokenId -> fn (the token was not drawn yet)
export function holdCrystal(tokenId, fn) {
  const h = _hosts.get(tokenId);
  if (h) h.showFn = fn; else _pendingHolds.set(tokenId, fn);
  if (_hosts.size) startTicker();
  return () => {
    if (_pendingHolds.get(tokenId) === fn) _pendingHolds.delete(tokenId);
    const host = _hosts.get(tokenId);
    if (host && host.showFn === fn) host.showFn = null;
  };
}
/** The crystal host's frame size and where its feet are drawn now (for a show that places effects round it). */
export function crystalPlace(tokenId) {
  const h = _hosts.get(tokenId), token = h?.token ?? canvas.tokens?.get(tokenId);
  if (!token) return null;
  const map = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(token) ?? null;
  const fx = map ? map.bx : token.x + token.w / 2, fy = map ? map.by : token.y + token.h, m = map ? map.m : 1, px = pxNow();
  return { feet: { x: fx, y: fy }, m, px, soul: { x: fx, y: fy - SOUL_UP_FX * px * m }, root: h?.root ?? null };
}

/* ── The death ─────────────────────────────────────────────────────────── */

const _shows = new Map();   // tokenId -> CrystalDeathShow (outlives the token)

/**
 * Play the crystal's death on this client. Resolves when the token may go: the white has cleared (ending "clear"), or
 * the screen has gone black (ending "black": the battle's last foe, the battle end runs on black until the scene
 * changes or releaseCrystalBlack). opts.clock: a stepped clock for rigs; opts.ending: "clear" (default) | "black".
 * A client that draws nothing resolves at once.
 */
export function playCrystalDeath(token, opts = {}) {
  if (!token || token.destroyed || !canvas?.ready || typeof PIXI === "undefined" || !shouldRender()) return Promise.resolve();
  const old = _shows.get(token.id);
  if (old && !old.finished) return old.done;
  const host = _hosts.get(token.id);
  let show;
  try {
    show = new CrystalDeathShow({ token, stage: Math.max(3, host?.stage ?? 3), stageT: host?.stageT ?? -1e9, px: pxNow(), clock: opts.clock ?? null, ending: opts.ending === "black" ? "black" : "clear" });
  } catch (e) { warn("sealing-crystal: the death could not start", e); return Promise.resolve(); }
  if (host) { host.dying = true; host.releaseDeathPrep(); }
  _shows.set(token.id, show);
  show.ended.then(() => { if (_shows.get(token.id) === show) _shows.delete(token.id); });
  startTicker();
  return show.done;
}

/** A crystal's death show playing on this client (not finished). */
export const crystalDeathsPlaying = () => [..._shows.values()].some((sh) => !sh.finished);

/**
 * Let go of the ending's black on this client (and, from the GM, on every client): it fades back to whatever is under
 * it. The scene change normally takes it away first (canvasTearDown); this covers a battle end that stays on the
 * battle scene (the prompt cancelled, no return scene, a rewind).
 */
const RELEASE_MSG = "FU_CRYSTAL_DEATH_RELEASE";
export function releaseCrystalBlack({ broadcast = false } = {}) {
  if (broadcast) { try { game.socket.emit(`module.${MODULE_ID}`, { type: RELEASE_MSG }); } catch (e) { warn("sealing-crystal: release broadcast failed", e); } }
  for (const sh of _shows.values()) { try { sh.release(); } catch (e) { warn("sealing-crystal: release threw", e); } }
}

/* ── Ticker + sync ──────────────────────────────────────────────────────── */

let _ticker = null, _tickerOwner = null;
function startTicker() {
  const tk = canvas?.app?.ticker ?? PIXI.Ticker.shared;
  if (_ticker && _tickerOwner === tk) return;
  if (_ticker) { try { _tickerOwner.remove(_ticker); } catch { /* gone */ } }
  _ticker = () => {
    if (!canvas?.ready || (!_hosts.size && !_shows.size)) return;
    for (const sh of _shows.values()) { try { sh.step(); } catch (e) { warn("sealing-crystal: death step threw", e); } }
    const now = performance.now();
    for (const h of _hosts.values()) { try { h.step(now); } catch (e) { warn("sealing-crystal: step threw", e); } }
  };
  _tickerOwner = tk;
  // just before the render, after Foundry's token refreshes (a hidden mesh cannot flash back for a frame)
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 1);
}

function syncCrystals() {
  if (!canvas?.ready || typeof PIXI === "undefined") return;
  const seen = new Set();
  for (const t of canvas.tokens?.placeables ?? []) {
    if (!isCrystalDoc(t.document)) continue;
    seen.add(t.id);
    const h = _hosts.get(t.id);
    if (h && h.token !== t) { if (h.showFn) _pendingHolds.set(t.id, h.showFn); h.destroy(); _hosts.delete(t.id); }   // a redrawn token keeps its show's hold
    if (!_hosts.has(t.id)) {
      const h = new CrystalHost(t);
      if (_pendingHolds.has(t.id)) { h.showFn = _pendingHolds.get(t.id); _pendingHolds.delete(t.id); }
      _hosts.set(t.id, h); log(`sealing-crystal: drawing ${t.name}`);
    }
  }
  for (const [id, h] of _hosts) if (!seen.has(id)) { h.destroy(); _hosts.delete(id); }
  if (_hosts.size) startTicker();
}
function dropAll() { for (const h of _hosts.values()) h.destroy(); _hosts.clear(); }

/* ── Boot ───────────────────────────────────────────────────────────────── */

let _hooked = false;
export function initSealingCrystal() {
  if (_hooked) return;
  _hooked = true;
  applyRateOption();
  applyHeartbeatOption();
  initArenaVoid();
  preloadSfx(DEATH_SFX_URLS).catch(() => {});
  Hooks.on("fuClientOptionChanged", ({ key } = {}) => { if (key === "fxFrameRate") applyRateOption(); if (key === "crystalHeartbeat") applyHeartbeatOption(); });
  const later = () => setTimeout(() => { try { syncCrystals(); } catch (e) { warn("sealing-crystal: sync threw", e); } }, 0);
  Hooks.on("canvasReady", () => { dropAll(); later(); });
  Hooks.on("canvasTearDown", () => { dropAll(); for (const sh of [..._shows.values()]) sh.finish(); });
  // the director's defeat of a crystal (its actor's defeatStyle "crystal_death") plays the death on every client;
  // the token is removed when it resolves (the white has cleared)
  // the token is removed when it resolves (the white has cleared, or as the last foe: the screen is black)
  registerExternalDefeat("crystal-death", ({ token, lastFoe }) => playCrystalDeath(token, { ending: lastFoe ? "black" : "clear" }));
  // the battle is over on the GM (any way: the result screen and the scene change done, the prompt cancelled, a
  // rewind): nothing may stay black
  // (broadcast even when this GM draws nothing: the players may still be holding it)
  Hooks.on("fu-director-stopped", () => { if (game.user?.isGM) releaseCrystalBlack({ broadcast: true }); });
  game.socket?.on?.(`module.${MODULE_ID}`, (msg) => { if (msg?.type === RELEASE_MSG) releaseCrystalBlack(); });
  Hooks.on("drawToken", (t) => { if (isCrystalDoc(t?.document)) later(); });
  Hooks.on("createToken", (doc) => { if (isCrystalDoc(doc)) later(); });
  Hooks.on("updateToken", (doc, ch) => { if (isCrystalDoc(doc) || ch?.flags?.[MODULE_ID]?.[CRYSTAL_FLAG] !== undefined) later(); });
  Hooks.on("deleteToken", (doc) => { const h = _hosts.get(doc?.id); if (h) { h.destroy(); _hosts.delete(doc.id); } });
  Hooks.on("createActiveEffect", bumpFloor);
  Hooks.on("updateActiveEffect", bumpFloor);
  Hooks.on("deleteActiveEffect", bumpFloor);
  globalThis.__FU_SEALING_CRYSTAL__ = {
    status: () => ({ mode: channelMode(), fxHz: FX_HZ, crystals: [..._hosts.values()].map((h) => h.status()), deaths: [..._shows.values()].map((s) => s.status()) }),
    /** Play the death on THIS client (no director): resolves when the white has cleared (opts.ending "black": when black). */
    playDeath: (tokenId, opts) => playCrystalDeath(canvas.tokens.get(tokenId), opts),
    /** Let go of the ending's black on this client. */
    release: () => releaseCrystalBlack(),
    /** Rigs: the running death show of a token (seek(D), D(), status()). */
    __death: (tokenId) => _shows.get(tokenId) ?? null,
    /** Rigs / console: strike it now (the hit look), or pin a crack stage (null = from HP again). */
    hit: (tokenId) => _hosts.get(tokenId)?.hit(),
    setStage: (tokenId, stage) => { const h = _hosts.get(tokenId); if (h) h.override = stage == null ? null : { stage: clamp(Math.round(stage), 0, 3) }; },
    sync: () => syncCrystals(),
    /** Rigs: a fresh host for a token (as play gets one when the token is made again: a 2nd death in one page). */
    __rehost: (tokenId) => { const h = _hosts.get(tokenId); if (h) { h.destroy(); _hosts.delete(tokenId); } syncCrystals(); return _hosts.has(tokenId); },
    /** Rigs: the crystal frame rate (Hz; null = the client option again), the death's timeline on / off, cost meters reset. */
    setRate: (hz) => { if (Number(hz) > 0) FX_HZ = Number(hz); else applyRateOption(); return FX_HZ; },
    setDeath: (tokenId, on = true) => { const h = _hosts.get(tokenId); if (h) h.deathT = on ? performance.now() / 1000 : null; },
    resetCost: () => { for (const h of _hosts.values()) h.resetCost(); },
    freeze: (on = true) => { _frozen = !!on; },
    /** The heartbeat pulse of each crystal on this client (round, bpm, beats counted, ghost). */
    heartbeat: () => [..._hosts.values()].map((h) => ({ tokenId: h.token?.id, ...h.heartbeatStatus() })),
    /**
     * Rigs: force the pulse's inputs on THIS client ({ zp, armed } as if the Oath had fired; null = from data again),
     * and the blur on / off (ghosts are made again).
     */
    setHeartbeat: ({ force, blur } = {}) => {
      if (force !== undefined) _hbForce = force ? { zp: force.zp ?? null, armed: force.armed ?? null } : null;
      if (blur !== undefined) { _hbBlur = !!blur; for (const h of _hosts.values()) h.dropGhost(); }
      return { force: _hbForce, blur: _hbBlur, on: HB_ON };
    },
    /** Rigs: the host itself (its buffer sprites: color / light { sp, u8 }). */
    __host: (tokenId) => _hosts.get(tokenId) ?? null,
  };
  if (canvas?.ready) later();
}
