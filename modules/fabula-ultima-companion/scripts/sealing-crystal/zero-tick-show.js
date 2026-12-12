// ============================================================================
// Nidhogg's Zero Trigger tick: the SHOW (every client). The numbers are zero-tick.js (pure); the rule that plays it is
// boss-cycle.js checkNow (the round-end Zero Power tick after the Oath): present -> wait for the final beat -> write the
// state + Zero Power -> wait for the end. Registered as the Boss Cycle transition "nidhogg-zero-tick".
//
// IN PLACE on the battle framing: no camera claim, no HUD change, no void / token hiding. Over the live scene:
//   - the Crystal held (holdCrystal): the ambient heartbeat is muted for the show's length (crystal-runtime #pulse beats
//     only without a hold), the heart beats FAST through the hold's `ghosts` (sharp copies of its live frame) and its
//     soul flame flares on each arrival; released at the end, the ambient pulse resumes at the new Zero Power's rate
//   - the Oath's chains (oath-fx.js ChainView links + glow) from every Nox Servant's chest into the Crystal's face round its
//     soul, on an IN-FRAME path (zero-tick.js tickChainPath; the Oath's arteries arch off the battle framing's top), fanned
//     by rank so none cross, fading in rank-staggered and out at the end
//   - soul-green pulses (oath-fx.js PulseView) running UP the chains, each arriving on a beat; a flare on the chest as one
//     leaves, a flash in the core as it arrives; the servants dimmed toward soul-green, deepest on the final beat
//   - the ONE heartbeat sample per beat (zero-tick.js zeroTickSfx), nothing else
// One screen-space container over the canvas (as OathFx); everything made here goes in finish() (idempotent).
//
//   present(spec) (GM) -> { at(s), done, beats } | null (nobody watching)
//   spec: { sceneId, crystalTokenId, heroTokenIds?, fromZp, toZp, armed }   (no heroTokenIds: the Nox Servant tokens on
//         this canvas, zero-tick.js isServantToken)
// ============================================================================

import { warn, log } from "../battle-director/logger.js";
import { shouldRender, hasOtherViewers } from "../battle-director/presentation-clock.js";
import { holdCrystal, crystalPlace } from "./crystal-runtime.js";
import { registerBossCycleTransition } from "../battle-director/boss-rules/boss-cycle-styles.js";
import { makeCueTrack } from "../shared/sfx-cues.js";
import { playSfx, preloadSfx } from "../battle-director/director-sfx.js";
import { ChainView, PulseView, makeTextures } from "./oath-fx.js";
import {
  ZERO_TICK, zeroTickPlan, zeroTickBeats, zeroTickGhostEvents, zeroTickGhosts, zeroTickFlame, zeroTickChainAlpha, zeroTickFlash,
  zeroTickPulses, pulseAt, chestFlare, coreFlash, zeroTickDim, zeroTickSfx, isServantToken, tickChainPath, tickEntry,
} from "./zero-tick.js";

const MODULE_ID = "fabula-ultima-companion";
const MSG = "FU_NIDHOGG_ZERO_TICK";
export const NIDHOGG_ZERO_TICK_TRANSITION = "nidhogg-zero-tick";
const NAME = "nidhogg-zero-tick";
// the Oath's palette (oath-fx.js)
const SOUL = 0xa6ff9c, SOUL_DEEP = 0x2bd96b, WHITE_GREEN = 0xe8ffe8;
const DIM_TO = 0x86d49c;   // the servants' mesh tint at full dim (soul-green, darker)
const POOL = 4;            // pulses per chain at once (an arrival per beat, ~3 on a chain)
const S3 = () => globalThis.__ONI_BATTLE_STAGE_3D__ ?? null;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mixCol = (a, b, k) => {
  const ch = (s) => Math.round(((a >> s) & 255) + ((((b >> s) & 255) - ((a >> s) & 255)) * k)) << s;
  return ch(16) | ch(8) | ch(0);
};
/** The chains never rise above this fraction of the screen height (their control points are clamped there). */
const TOP_K = 0.07;
/** The entries on the Crystal's face: this fraction of the core's height above its feet out from the core. */
const ENTRY_K = 0.3;

function serverNow() {
  try { const t = game?.time?.serverTime; if (Number.isFinite(t) && t > 0) return t; } catch { /* none */ }
  return Date.now();
}

const _shows = new Set();

export class ZeroTickShow {
  constructor({ crystalTokenId, heroTokenIds = null, armed = false, fromZp = null, toZp = null, clock = null, startAt = 0 }) {
    this.crystalTokenId = crystalTokenId ?? null;
    this.heroTokenIds = Array.isArray(heroTokenIds) ? heroTokenIds.filter(Boolean) : null;
    this.armed = !!armed; this.fromZp = fromZp; this.toZp = toZp;
    this.plan = zeroTickPlan({ armed: this.armed });
    this.events = zeroTickGhostEvents(this.plan);
    this.end = this.plan.end;
    this.clockRig = !!clock;
    this.clock = clock ?? (() => performance.now());
    this.t0 = this.clock() - Math.max(0, Number(startAt) || 0) * 1000;
    this.finished = false;
    this.done = new Promise((r) => { this.resolveDone = r; });
    this.sfx = [];
    this.cues = clock ? null : makeCueTrack(zeroTickSfx(this.plan));
    this.tints = new Map();     // token -> its mesh tint before the show
    this.heroes = null; this.paths = [null, null, null, null]; this.pathKey = null; this.dep = null; this.rank = null; this.entryR = null;
    // the layer: screen space over the canvas (as OathFx)
    const parent = canvas.app.stage !== canvas.stage ? canvas.app.stage : canvas.stage;
    this.root = new PIXI.Container(); this.root.name = "fud-zero-tick:fx"; this.root.eventMode = "none";
    parent.addChild(this.root);
    const tt = performance.now();
    this.T = makeTextures();
    this.texMs = +(performance.now() - tt).toFixed(2);
    const L = (n) => { const c = new PIXI.Container(); c.name = n; this.root.addChild(c); return c; };
    this.lChain = L("chains"); this.lPulse = L("pulses");
    const sp = (tex, tint) => { const s = new PIXI.Sprite(tex); s.anchor.set(0.5); s.tint = tint; s.blendMode = PIXI.BLEND_MODES.ADD; s.visible = false; this.lPulse.addChild(s); return s; };
    this.chains = [0, 1, 2, 3].map(() => new ChainView(this.lChain, this.T));
    this.pulseViews = [0, 1, 2, 3].map(() => Array.from({ length: POOL }, () => new PulseView(this.lPulse, this.T)));
    this.flares = [0, 1, 2, 3].map(() => sp(this.T.glow, SOUL));
    this.coreGlow = sp(this.T.glow, SOUL_DEEP); this.coreFlashSp = sp(this.T.glow, WHITE_GREEN);
    // the Crystal: held for the show (the ambient pulse waits; the fast beat is the hold's ghosts)
    if (this.crystalTokenId) this.releaseCrystal = holdCrystal(this.crystalTokenId, () => this.#crystalState());
    // real-time guard: a stalled ticker (hidden window) must not strand it
    if (!clock) this.timer = setTimeout(() => this.finish(), (this.end - Math.max(0, Number(startAt) || 0) + 2) * 1000);
    log(`${NAME}: begins (Zero Power ${fromZp ?? "?"} -> ${toZp ?? "?"}${this.armed ? ", ARMED" : ""}) [${this.end} s, from ${(Number(startAt) || 0).toFixed(2)} s]`);
  }

  D() { return Math.max(0, (this.clock() - this.t0) / 1000); }
  seek(D) { this.t0 = this.clock() - D * 1000; }

  /** The Crystal's hold: plain and visible, the soul flame flaring with the beats, the fast beat's ghosts in front. */
  #crystalState() {
    const D = this.D();
    const base = { alpha: 1, reveal: 1, opaque: 0, sweep: null, scale: 1, hitAge: null };
    if (this.finished) return base;
    return { ...base, flameK: zeroTickFlame(this.plan, D), ghosts: zeroTickGhosts(this.plan, D, this.events) };
  }

  step() {
    if (this.finished) return;
    const D = this.D();
    if (D >= this.end) { this.finish(); return; }
    const a = performance.now();
    if (this.cues) this.cues.step(D, (c) => { playSfx(c.url, c.vol, { rate: c.rate, ...(c.fade ? { fade: c.fade } : {}) }); this.sfx.push([c.label, +D.toFixed(3)]); });
    if (!canvas?.ready) return;
    if (!this.heroes) this.#findHeroes();
    this.#screenSpace();
    const geo = this.#geo();
    this.#draw(D, geo);
    this.stepMs = performance.now() - a;
  }

  /**
   * canvas.app.stage IS the panned / zoomed canvas stage on this core: undo its transform every frame so the layer stays
   * in screen px (as OathFx.draw; run 3 drew the chains through the stage twice: shifted off the heroes), kept on top.
   */
  #screenSpace() {
    const parent = this.root.parent;
    if (!parent || parent !== canvas.stage) return;
    // the exact inverse of the matrix #geo maps through (a shake / offset of the stage's position included)
    try { this.root.transform.setFromMatrix(canvas.stage.worldTransform.clone().invert()); }
    catch {
      const st = canvas.stage, k = st.scale.x || 1, scr = canvas.app.renderer.screen;
      this.root.scale.set(1 / k); this.root.position.set(st.pivot.x - scr.width / (2 * k), st.pivot.y - scr.height / (2 * k));
    }
    if (parent.children[parent.children.length - 1] !== this.root) parent.addChild(this.root);
  }

  /* ── who is drained ───────────────────────────────────────────────────── */

  #findHeroes() {
    const all = (canvas.tokens?.placeables ?? []).filter((t) => !t.destroyed && t.id !== this.crystalTokenId);
    let hs = this.heroTokenIds ? this.heroTokenIds.map((id) => all.find((t) => t.id === id) ?? null).filter(Boolean) : all.filter((t) => isServantToken(t));
    hs = hs.slice(0, 4);
    this.heroes = hs;
    this.heroIds = hs.map((t) => t.id);
    this.heroNames = hs.map((t) => t.actor?.name ?? t.name);
    this.pulses = zeroTickPulses(this.plan, hs.length);
    if (!hs.length) warn(`${NAME}: no Nox Servant on this canvas — the heart beats with no chains`);
  }

  /** Where things are DRAWN now, in screen px (the 3D camera's displacement included). */
  #geo() {
    const scr = canvas.app.renderer.screen, wt = canvas.stage.worldTransform;
    const bounds = (t) => { try { const r = S3()?.drawnMeshBounds?.(t) ?? t.mesh.getBounds(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; } catch { return null; } };
    const heroes = this.heroes.map((t0) => {
      let t = t0;
      if (t && t.destroyed) t = canvas.tokens.get(t.id) ?? null;   // redrawn: the new placeable
      if (!t || t.destroyed || !t.mesh || t.visible === false || t.document?.hidden) return null;
      const rect = bounds(t);
      return rect && rect.w > 1 && rect.h > 1 ? { t, rect, chest: { x: rect.x + rect.w / 2, y: rect.y + rect.h * 0.42 } } : null;
    });
    let soul = null;
    let soulDrop = null;   // the core's height above the Crystal's feet (world px): the entries sit a fraction of it out
    try { const p = this.crystalTokenId ? crystalPlace(this.crystalTokenId) : null; if (p) { const q = wt.apply(p.soul); soul = { x: q.x, y: q.y }; soulDrop = p.feet.y - p.soul.y; } } catch { soul = null; }
    return { W: scr.width, H: scr.height, wt, heroes, soul, soulDrop };
  }

  /**
   * The chains' common departure (unit, up and toward the Crystal, steep enough to clear the heads between a chest and
   * the Crystal) + each hero's rank, once. As oath-fx.js #departure: dir +1 = the party on the RIGHT of the
   * Crystal (the departure then heads left).
   */
  #layout(geo, dir) {
    const hs = geo.heroes;
    let tan = Math.tan((24 * Math.PI) / 180);
    for (let i = 0; i < hs.length; i++) for (let j = 0; j < hs.length; j++) {
      if (i === j || !hs[i] || !hs[j]) continue;
      const c = hs[i].chest, r = hs[j].rect, b = { x: r.x + 0.2 * r.w, y: r.y + 0.1 * r.h, w: 0.6 * r.w, h: 0.9 * r.h };
      const edge = dir > 0 ? b.x + b.w : b.x, dx = dir > 0 ? c.x - edge : edge - c.x;
      if (dx <= 4) continue;
      const rise = c.y - (b.y - 0.07 * b.h);
      if (rise > 0) tan = Math.max(tan, rise / dx);
    }
    const th = Math.min(Math.atan(tan), (62 * Math.PI) / 180);
    this.dep = { x: -dir * Math.cos(th), y: -Math.sin(th), deg: +((th * 180) / Math.PI).toFixed(1) };
    // the ranks across the departure line (0 = inside / lowest .. 3 = outermost): the entry fan by rank, so no two cross
    const nrm = { x: -this.dep.y * dir, y: this.dep.x * dir };
    const offs = hs.map((h, i) => (h ? { i, o: h.chest.x * nrm.x + h.chest.y * nrm.y } : null)).filter(Boolean);
    const ord = offs.sort((p, q) => p.o - q.o).map((e) => e.i);
    this.rank = hs.map((_, i) => { const r = ord.indexOf(i); return r < 0 ? i % 4 : r + (4 - ord.length); });
  }

  #paths(geo) {
    const { wt, soul, H } = geo;
    const hs = geo.heroes.filter(Boolean);
    if (!soul || !hs.length) return false;
    const pcx = hs.reduce((s, h) => s + h.chest.x, 0) / hs.length, dir = pcx >= soul.x ? 1 : -1;   // +1: the party right of the Crystal
    if (!this.dep) this.#layout(geo, dir);
    const key = [wt.a, wt.d, wt.tx, wt.ty, soul.x, soul.y, ...geo.heroes.map((h) => (h ? `${h.chest.x | 0},${h.chest.y | 0}` : "-"))].map((v) => (typeof v === "number" ? v.toFixed(1) : v)).join("|");
    if (key === this.pathKey) return true;
    this.pathKey = key;
    // in the frame (zero-tick.js tickChainPath): each chain from its chest into its entry on the Crystal's face (fanned by
    // rank about the core), never above TOP_K of the screen; all in DRAWN world px (the screen through the inverse)
    const inv = (p) => wt.applyInverse(new PIXI.Point(p.x, p.y)), b = inv(soul), top = inv({ x: geo.W / 2, y: TOP_K * H }).y;
    this.entryR = Math.max(12, ENTRY_K * (geo.soulDrop || 200));
    this.paths = geo.heroes.map((h, i) => {
      if (!h) return null;
      const en = tickEntry({ x: b.x, y: b.y }, this.rank[i], dir, this.entryR);
      return tickChainPath(inv(h.chest), en.e, this.dep, en.into, { i, top });
    });
    return true;
  }

  #draw(D, geo) {
    const { wt, W, H } = geo, plan = this.plan, F = { x: W / 2, y: H / 2 };
    const have = this.#paths(geo);
    const flash = zeroTickFlash(plan, D), k = Math.hypot(wt.a, wt.b) || 1;
    let mean = 0, n = 0;
    geo.heroes.forEach((h, i) => {
      const path = have ? this.paths[i] : null, views = this.pulseViews[i];
      if (!h || !path) { this.chains[i]?.hide(); for (const v of views ?? []) v.hide(); if (this.flares[i]) this.flares[i].visible = false; return; }
      const ca = zeroTickChainAlpha(plan, D, this.rank?.[i] ?? i);
      mean += ca; n++;
      this.chains[i].draw(path, { wt, alpha: ca, q: 1, F, W, H });
      // the armed tick's end: the chains' glow flashes white-green
      const cv = this.chains[i];
      if (flash > 0.003) {
        const tint = mixCol(SOUL_DEEP, WHITE_GREEN, clamp(flash));
        for (const g of cv.glows) if (g.visible) { g.tint = tint; g.alpha = Math.min(1, g.alpha * (1 + 1.4 * flash)); }
        cv.flashed = true;
      } else if (cv.flashed) { for (const g of cv.glows) g.tint = SOUL_DEEP; cv.flashed = false; }
      // its pulses, each arriving on a beat
      let used = 0;
      for (const p of this.pulses) {
        if (p.hero !== i || used >= views.length) continue;
        const s = pulseAt(p, D);
        if (!s) continue;
        const v = views[used++], q = path.pulseAt(s.u);
        const X = wt.a * q.x + wt.c * q.y + wt.tx, Y = wt.b * q.x + wt.d * q.y + wt.ty;
        const d = plan.look.pulseD * H * (0.35 + 0.65 * s.form) * (1 - 0.8 * s.sink) * (p.big ? 1.35 : 1);
        v.set(X, Y, d, q.ang, clamp(ca * 1.5) * (1 - s.sink), D, clamp(s.u * 40));
      }
      for (let j = used; j < views.length; j++) views[j].hide();
      // the chest flare as a pulse leaves it
      const fa = chestFlare(this.pulses, i, D), fs = this.flares[i];
      fs.visible = fa > 0.003;
      if (fs.visible) { fs.position.set(h.chest.x, h.chest.y); fs.width = fs.height = 0.11 * H; fs.alpha = 0.55 * fa * ca; }
    });
    for (let i = geo.heroes.length; i < 4; i++) { this.chains[i].hide(); for (const v of this.pulseViews[i]) v.hide(); this.flares[i].visible = false; }
    this.linksVisible = this.chains.map((c) => (c.c.visible ? c.nVisible ?? 0 : 0));
    // the core: a soft green light while it drinks, a flash per arrival (fixed size, as the Oath: it never swells)
    const S = geo.soul, ma = n ? mean / n : 0, cf = coreFlash(plan, D);
    this.coreGlow.visible = !!S && ma > 0.003;
    if (this.coreGlow.visible) { this.coreGlow.position.set(S.x, S.y); this.coreGlow.width = this.coreGlow.height = 0.22 * H; this.coreGlow.alpha = 0.4 * ma; }
    this.coreFlashSp.visible = !!S && cf.a > 0.003;
    if (this.coreFlashSp.visible) {
      const d = plan.look.pulseD * H * 2.6 * (cf.big ? (this.armed ? 2.2 : 1.7) : 1);
      this.coreFlashSp.position.set(S.x, S.y); this.coreFlashSp.width = this.coreFlashSp.height = d; this.coreFlashSp.alpha = 0.9 * cf.a;
    }
    // the servants drained: their mesh dimmed toward soul-green
    const dim = zeroTickDim(plan, D);
    for (const h of geo.heroes) {
      if (!h) continue;
      const m = h.t.mesh;
      if (!this.tints.has(h.t)) this.tints.set(h.t, Number(m.tint ?? 0xffffff));
      try { m.tint = mixCol(this.tints.get(h.t), DIM_TO, dim); } catch { /* gone */ }
    }
    this.dim = dim;
  }

  status() {
    const D = this.D();
    return {
      D: +D.toFixed(3), end: this.end, final: this.plan.final, armed: this.armed, fromZp: this.fromZp, toZp: this.toZp, finished: this.finished,
      heroes: this.heroNames ?? null, heroIds: this.heroIds ?? null, links: this.linksVisible ?? null, entryR: this.entryR != null ? Math.round(this.entryR) : null, dep: this.dep?.deg ?? null,
      rank: this.rank ?? null, chainLen: this.paths.map((p) => (p ? Math.round(p.len) : null)), inFrame: this.#inFrame(), pulsesLive: (this.pulses ?? []).filter((p) => pulseAt(p, D)).length,
      ghosts: zeroTickGhosts(this.plan, D, this.events), flameK: zeroTickFlame(this.plan, D), dim: this.dim ?? 0, sfx: this.sfx.slice(), texMs: this.texMs,
      stepMs: this.stepMs != null ? +this.stepMs.toFixed(2) : null, children: this.root?.destroyed ? 0 : this.#count(this.root),
    };
  }
  /** Rigs: each chain's share of 41 points along it that is drawn inside the screen (1 = all of it on screen). */
  #inFrame() {
    if (!canvas?.ready) return null;
    const wt = canvas.stage.worldTransform, scr = canvas.app.renderer.screen;
    return this.paths.map((p) => {
      if (!p) return null;
      let inside = 0;
      for (let j = 0; j <= 40; j++) { const q = p.at(j / 40), X = wt.a * q.x + wt.c * q.y + wt.tx, Y = wt.b * q.x + wt.d * q.y + wt.ty; if (X >= 0 && Y >= 0 && X <= scr.width && Y <= scr.height) inside++; }
      return +(inside / 41).toFixed(3);
    });
  }
  #count(c) { let n = 1; for (const k of c?.children ?? []) n += this.#count(k); return n; }

  /** Everything made here, gone (idempotent): the hold, the tints, the layer, its textures. */
  finish() {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.timer);
    try { this.releaseCrystal?.(); } catch { /* gone */ }
    for (const [t, c] of this.tints) { try { if (!t.destroyed && t.mesh) t.mesh.tint = c; } catch { /* gone */ } }
    this.tints.clear();
    try { this.root.parent?.removeChild(this.root); } catch { /* gone */ }
    try { this.root.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    for (const tx of Object.values(this.T ?? {})) { try { tx.destroy(true); } catch { /* gone */ } }
    this.T = null;
    _shows.delete(this);
    log(`${NAME}: over (${this.sfx.length} beat(s) heard)`);
    this.resolveDone();
  }
}

/* ── Every client ──────────────────────────────────────────────────────── */

let _ticker = null, _tickerOwner = null;
function startTicker() {
  const tk = canvas?.app?.ticker ?? PIXI.Ticker.shared;
  if (_ticker && _tickerOwner === tk) return;
  if (_ticker) { try { _tickerOwner.remove(_ticker); } catch { /* gone */ } }
  _ticker = () => { for (const sh of [..._shows]) { try { sh.step(); } catch (e) { warn(`${NAME}: step threw`, e); sh.finish(); } } };
  _tickerOwner = tk;
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 2);
}

/** Play it on THIS client. spec: see the header (+ startedAt, id); opts: { clock, startAt } (rigs). A late client skips what passed. */
export function playZeroTickLocal(spec, opts = {}) {
  try {
    if (!spec || !canvas?.ready || typeof PIXI === "undefined" || !shouldRender()) return Promise.resolve();
    if (spec.sceneId && canvas.scene?.id !== spec.sceneId) return Promise.resolve();
    if ([..._shows].some((s) => !s.finished && s.specId && s.specId === spec.id)) return Promise.resolve();
    const end = zeroTickBeats(spec).end;
    const startAt = opts.startAt ?? (opts.clock ? 0 : Math.max(0, (serverNow() - (Number(spec.startedAt) || serverNow())) / 1000));
    if (startAt >= end - 0.1) return Promise.resolve();   // missed it (a late join / reload): nothing
    // one at a time on a canvas (a second tick cannot come before the next round's end)
    for (const sh of [..._shows]) sh.finish();
    const show = new ZeroTickShow({ crystalTokenId: spec.crystalTokenId, heroTokenIds: spec.heroTokenIds ?? null, armed: !!spec.armed, fromZp: spec.fromZp ?? null, toZp: spec.toZp ?? null, clock: opts.clock ?? null, startAt });
    show.specId = spec.id ?? null;
    _shows.add(show);
    startTicker();
    return show.done;
  } catch (e) {
    warn(`${NAME}: the show could not start`, e);
    return Promise.resolve();
  }
}

/** GM: start it on every client -> { at(s), done, beats } | null (nobody watching: the rule writes at once). */
export function presentZeroTick(spec) {
  try { if (!shouldRender() && !hasOtherViewers()) return null; } catch { return null; }
  const beats = zeroTickBeats(spec);
  const full = { ...spec, id: foundry.utils.randomID(), startedAt: serverNow() };
  try { game.socket?.emit?.(`module.${MODULE_ID}`, { type: MSG, spec: full }); } catch (e) { warn(`${NAME}: broadcast failed`, e); }
  const local = playZeroTickLocal(full, { startAt: 0 });
  const t0 = performance.now();
  const until = (s) => new Promise((r) => setTimeout(r, Math.max(0, t0 + s * 1000 - performance.now())));
  return { at: (s) => until(s), done: Promise.all([until(beats.end), local]).then(() => {}), beats };
}

/** LIVE SWITCH (2026-12-12): false = the real round boundary plays NO tick show (the seam gets null and writes at once,
 *  as before the show existed); the rig (__FU_ZERO_TICK__.present) still plays it. Shipped OFF in the 15:00 push while
 *  the user reviews the show; flip to true once approved. */
export const ZERO_TICK_LIVE = true;   // user approved run4 2026-12-12 ("The Zero Trigger is fine. We can use that.")

registerBossCycleTransition(NIDHOGG_ZERO_TICK_TRANSITION, {
  present: (spec) => !ZERO_TICK_LIVE ? null : presentZeroTick({ sceneId: spec.sceneId, crystalTokenId: spec.coreTokenId, heroTokenIds: spec.heroTokenIds ?? null, fromZp: spec.fromZp, toZp: spec.toZp, armed: !!spec.armed }),
  beats: (spec) => zeroTickBeats(spec),
});

let _hooked = false, _warm = false;
export function initZeroTick() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  game.socket?.on?.(`module.${MODULE_ID}`, (m) => { if (m?.type === MSG) playZeroTickLocal(m.spec); });
  Hooks.on("canvasTearDown", () => { for (const sh of [..._shows]) sh.finish(); });
  // the chain textures' canvases drawn once ahead (the Oath's; ~6 ms on a first show's frame otherwise)
  Hooks.on("canvasReady", () => {
    if (_warm) return;
    setTimeout(() => { if (_warm || _shows.size || typeof PIXI === "undefined") return; _warm = true; try { for (const t of Object.values(makeTextures())) t.destroy(true); } catch { /* the show makes them */ } }, 3000);
  });
  // the heartbeat decoded ahead (a first play decodes on demand and lands late)
  setTimeout(() => { try { preloadSfx([ZERO_TICK.SOUND]).catch(() => {}); } catch { /* the first beat decodes */ } }, 4000);
  globalThis.__FU_ZERO_TICK__ = {
    /** THIS client only (no rules): play({ crystalTokenId, heroTokenIds?, armed, fromZp, toZp }, { clock, startAt }) */
    play: (spec, opts) => playZeroTickLocal({ sceneId: canvas.scene?.id, ...spec }, opts),
    /** GM rig: every client (no rules: the broadcast the Boss Cycle sends) */
    present: (spec) => presentZeroTick({ sceneId: canvas.scene?.id, ...spec }),
    seek: (D) => { for (const sh of _shows) sh.seek(D); return _shows.size; },
    status: () => [..._shows].map((s) => s.status()),
    shows: () => [..._shows],
    plan: zeroTickPlan, beats: zeroTickBeats, sfx: (spec) => zeroTickSfx(zeroTickPlan(spec)),
  };
}
