// ============================================================================
// The servant look (2026-12-13, ascension-hero-look step 2): after Nidhogg's Oath the heroes keep the Soul
// Fragment look (variant A: tint #a6ff9c, alpha x0.9, the fragment lift, their own Oath particle fire + the
// fragment's 6 soft lights) until the Ascension or a win. Design: tools/handoffs/ascension-hero-look-design.md.
//
// The OWNER. State-derived on every client (no socket, no document write): derive() on hooks + a 1 Hz poll
// decides who wears it; a LOW+1 ticker ramps it (0.8 s in after this client's Oath show, 0.4 s out), holds it
// ("fill in the default, never fight a writer": shared/servant-look-state.js holdTint / holdAlpha) and draws the
// fire. Foundry's refreshToken fills the look in the same frame it writes the doc tint back. Restore sites consult
// the leaf registry (token-tint, the hurt copy, the oni clone). No ticker while nobody wears it.
// Rigs: globalThis.__FU_SERVANT_LOOK__ = { status(), disable(), enable(), force(on|null), perf(ms) }.
// ============================================================================
import { log, warn } from "../battle-director/logger.js";
import { shouldRender } from "../battle-director/presentation-clock.js";
import { readState } from "../battle-director/boss-rules/boss-cycle.js";
import { isServantToken } from "./zero-tick.js";
import { FRAGMENT_LOOK, liftMatrix, fragmentSilOf, tokenArtKey, soulFireGeometry as G } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import { makeSoulFlame, FLAME_LOOP } from "../conflict-event/soul-fx/soul-fx-lib.js";
import { OathFireView, oathFireLoop, oathFireWhy, oathWantsParticle, requestOathFires, poseSettled } from "./oath-fragment-fire.js";
import { setLook, clearLook, clearAllLooks, tintToInt, wantedTint, servantLookWanted, holdTint, holdAlpha, standInUp, fireArtStale } from "../shared/servant-look-state.js";

const NS = "fabula-ultima-companion";
const RAMP_IN_S = 0.8, RAMP_OUT_S = 0.4, FIRE_IN_MS = 500, SNAP_MS = 1500, SWEEP_MS = 3000, POLL_MS = 1000, RETRY_MS = 10000;
const NG = 120;   // soft-light samples over one FLAME_LOOP (60 Hz)
const LOOK_TINT = tintToInt(FRAGMENT_LOOK.tint), LOOK_ALPHA = FRAGMENT_LOOK.alpha, LOOK_REF = Object.freeze({ tint: LOOK_TINT });
const I20 = Object.freeze([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
let LIFT = null;   // liftMatrix(0), made once

const _heroes = new Map();   // token id -> hero record (below)
const _sweeps = new Map();   // token id -> { until, tint, filter }: §2 #13 (a zero-tick restore landing after our clear)
const _watched = new WeakSet();
let _ticker = null, _tickerOwner = null, _last = 0, _now = 0, _snapUntil = 0, _deriveQ = false, _poll = null;
let _disabled = false, _force = null, _offLogged = false, _lastEnv = null, _perf = null;
let _idle = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(fn, 0));
const nowMs = () => (globalThis.performance?.now ? performance.now() : Date.now());
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (p) => p * p * (3 - 2 * p);
const docTintInt = (doc) => { const v = doc?.texture?.tint; if (v == null) return 0xFFFFFF; const n = Number(v); return Number.isFinite(n) ? n & 0xFFFFFF : tintToInt(v); };
const meshTintInt = (m) => { const v = m.tint; if (typeof v === "number") return v; const n = Number(v); return Number.isFinite(n) ? n : tintToInt(v); };
const baseAlpha = (tok) => (tok.alpha ?? 1) * (tok.document?.alpha ?? 1);
const CMF = () => (typeof PIXI === "undefined" ? null : PIXI.ColorMatrixFilter ?? PIXI.filters?.ColorMatrixFilter ?? null);
function running(h) { try { const a = globalThis[h]?.shows?.(); return !!a && a.length > 0; } catch { return false; } }
const oathRunning = () => running("__FU_NIDHOGG_OATH__"), ascRunning = () => running("__FU_NIDHOGG_ASCENSION__");

/* ── Derivation (§1): hooks + 1 Hz, never per frame (readState allocates) ─── */

function gather() {
  let core = null;
  for (const t of canvas.tokens?.placeables ?? []) if (!t?.destroyed && t?.document?.flags?.[NS]?.bossCycleCore === true) { core = t; break; }
  const st = core?.actor ? readState(core.actor) : null;
  return { canvasReady: !!canvas.ready, shouldRender: shouldRender(), hasCore: !!core, permanent: st?.permanent === true, ascended: st?.ascended === true,
    phase: st?.phase ?? null, coreHp: Number(core?.actor?.system?.props?.current_hp), oathShowRunning: oathRunning(), ascensionShowRunning: ascRunning(), isServant: true };
}
function scheduleDerive() { if (_deriveQ) return; _deriveQ = true; setTimeout(() => { try { derive(); } catch (e) { warn("servant-look: derive threw", e); } }, 0); }
/** A show blocks the look: derive again the moment it ends (its done promise; no per-frame watch while the look is off). */
function watchShows() {
  for (const h of ["__FU_NIDHOGG_OATH__", "__FU_NIDHOGG_ASCENSION__"]) {
    let shows = [];
    try { shows = globalThis[h]?.shows?.() ?? []; } catch { /* none */ }
    for (const sh of shows) if (sh?.done?.then && !_watched.has(sh)) { _watched.add(sh); sh.done.then(scheduleDerive, scheduleDerive); }
  }
}

function derive({ snap = false } = {}) {
  _deriveQ = false;
  if (typeof canvas === "undefined" || !canvas?.ready) return;
  if (!shouldRender() && _force == null) return;   // nobody watching: keep what is on (no fade out/in round a hidden window)
  const env = (_lastEnv = gather()), toks = canvas.tokens?.placeables ?? [];
  const want = [];
  if (!_disabled && _force !== false) {
    if (_force === true) {
      for (const t of toks) if (isServantToken(t)) want.push(t);
      if (!want.length) for (const t of toks) if (!t?.destroyed && t?.actor?.type === "character" && t.actor.hasPlayerOwner) want.push(t);
    } else if (servantLookWanted(env)) { for (const t of toks) if (isServantToken(t)) want.push(t); }
    else if (servantLookWanted({ ...env, oathShowRunning: false, ascensionShowRunning: false })) watchShows();
  }
  const now = nowMs(), snapNow = snap || now < _snapUntil, ids = new Set(), ask = [];
  want.forEach((tok, i) => {
    ids.add(tok.id); _sweeps.delete(tok.id);
    let H = _heroes.get(tok.id);
    if (!H) {
      H = { id: tok.id, name: tok.name, idx: i, tok, p: 0, k: 0, target: 1, ramp: RAMP_IN_S, mesh: null, filter: null, mat: I20.slice(), lastTint: null, lastAlpha: null,
        cDoc: -1, cK: -1, want: 0, fire: "none", failLoop: null, loop: null, view: null, glowSp: null, glowTab: null, fireT0: 0, shown: false, reqAt: -Infinity, ko: false, dead: false, staleLoop: null, staleAt: 0 };
      _heroes.set(tok.id, H);
      if (snapNow) H.p = 1;
      applyK(H);
      log(`servant-look: ${tok.name} wears the look (${snapNow ? "at once" : `${RAMP_IN_S} s ramp`})`);
    }
    H.tok = tok; H.target = 1; H.ramp = RAMP_IN_S;
    H.ko = Number(tok.actor?.system?.props?.current_hp) <= 0;
    if (H.p >= 1) { holdMesh(H, tok); if (snapNow) settled(H); }
    fireWant(H, now, ask);
  });
  for (const H of _heroes.values()) if (!ids.has(H.id) && H.target !== 0) { H.target = 0; H.ramp = RAMP_OUT_S; log(`servant-look: ${H.name} lets the look go`); }
  if (ask.length) requestOathFires(ask, "servant", { spread: true });
  if (_heroes.size) startTicker();
}

/* ── The mesh hold (§2) ──────────────────────────────────────────────────── */

function applyK(H) {
  H.k = ease(clamp01(H.p));
  LIFT ??= liftMatrix(0);
  for (let i = 0; i < 20; i++) H.mat[i] = I20[i] + (LIFT[i] - I20[i]) * H.k;
  if (H.filter) H.filter.matrix = H.mat;
  setLook(H.id, { tint: LOOK_TINT, alpha: LOOK_ALPHA, matrix20: LIFT, k: H.k });
}
function holdMesh(H, tok) {
  const mesh = tok?.mesh;
  if (!mesh || mesh.destroyed) return;
  if (H.mesh !== mesh) { if (H.mesh && !H.mesh.destroyed) dropFilter(H.mesh, H.filter); H.mesh = mesh; H.lastTint = H.lastAlpha = null; }
  const doc = tok.document, dt = docTintInt(doc);
  if (H.cDoc !== dt || H.cK !== H.k) { H.want = wantedTint(LOOK_REF, dt, H.k); H.cDoc = dt; H.cK = H.k; }
  const mt = meshTintInt(mesh), t = holdTint(mt, dt, H.lastTint, H.want);
  if (t != null) { mesh.tint = t; H.lastTint = t; } else if (mt === H.want) H.lastTint = mt;   // already our value (a restore of it): ours to undo
  const base = baseAlpha(tok), a = holdAlpha(mesh.alpha, base, H.lastAlpha, H.k, LOOK_ALPHA);
  if (a != null) { mesh.alpha = a; H.lastAlpha = a; } else if (Math.abs(mesh.alpha - base * (1 + (LOOK_ALPHA - 1) * H.k)) < 1e-6) H.lastAlpha = mesh.alpha;
  if (!H.filter) {
    const F = CMF();
    if (F) { H.filter = new F(); H.filter.matrix = H.mat; H.filter.resolution = canvas.app?.renderer?.resolution ?? 1; }
  }
  const fs = mesh.filters;
  if (H.filter && !(fs && fs.includes(H.filter))) mesh.filters = fs ? [...fs, H.filter] : [H.filter];   // TokenMagic / a redraw rebuilt the array
}
function dropFilter(mesh, f) {
  const fs = mesh?.filters;
  if (!f || !fs || !fs.includes(f)) return;
  const rest = fs.filter((x) => x !== f);
  mesh.filters = rest.length ? rest : null;
}
/** The look fully off for H: our own writes back to Foundry's values, the lift off, the fire gone. */
function retire(H, { sweep = true, writeMesh = true } = {}) {
  H.dead = true;
  destroyFire(H);
  const tok = H.tok, mesh = tok?.mesh;
  if (writeMesh && mesh && !mesh.destroyed && !tok.destroyed) {
    const dt = docTintInt(tok.document), mt = meshTintInt(mesh), foreign = mt !== dt && mt !== H.lastTint;
    if (H.lastTint != null && mt === H.lastTint) mesh.tint = dt;
    if (H.lastAlpha != null && Math.abs(mesh.alpha - H.lastAlpha) < 1e-6) mesh.alpha = baseAlpha(tok);
    dropFilter(mesh, H.filter);
    if (sweep) _sweeps.set(H.id, { until: Math.max(_now, nowMs()) + SWEEP_MS, tint: wantedTint(LOOK_REF, dt, 1), filter: H.filter });
    // someone else's tint (token-tint's status x look) was composed with the look: let it recompose plain
    if (foreign && !standInUp(H.id) && mesh.alpha > 0.01) { try { tok.renderFlags?.set?.({ refreshMesh: true }); } catch { /* older core */ } }
  }
  if (H.filter) { for (let i = 0; i < 20; i++) H.mat[i] = I20[i]; H.filter.matrix = H.mat; }   // a picker snapshot that puts it back draws nothing
  clearLook(H.id);
}

/* ── The fire (§3) ───────────────────────────────────────────────────────── */

function fireWant(H, now, ask) {
  if (!oathWantsParticle(H.id)) {
    if (H.fire !== "off") { H.fire = "off"; if (!_offLogged) { _offLogged = true; log("servant-look: the particle fire switch is off: the mesh look only"); } }
    return;
  }
  if (H.fire === "off") H.fire = "none";
  const loop = oathFireLoop(H.id);
  if (loop) {
    // (ascension-flame-pose) the loop is shaped from other art than the hero rests in now (the prepare baked the idle art;
    // at 1 HP the battler shows its Crisis clip): re-bake from the shown art. A fire already burning keeps burning until
    // the new loop is ready (no gap); a first build waits for it (never the wrong shape). A one-shot flinch is not followed.
    if (loopStale(H, loop)) { if (now - H.reqAt > 1000) { H.reqAt = now; ask.push(H.tok); } return; }
    if (loop !== H.loop && H.fire !== "building" && !(H.fire === "failed" && H.failLoop === loop)) buildFire(H, loop);
    return;
  }
  const why = oathFireWhy(H.id);
  if ((why === "none" && now - H.reqAt > 1000) || (why.startsWith("failed") && now - H.reqAt > RETRY_MS)) { H.reqAt = now; ask.push(H.tok); }
}
/** (ascension-flame-pose) Is the loop shaped from other art than the mesh shows (the hero settled in its pose)? */
function loopStale(H, loop) { return fireArtStale(loop?.art, tokenArtKey(H.tok), poseSettled(H.tok)); }
function buildFire(H, loop) {
  H.fire = "building";
  _idle(() => {
    if (H.dead || _heroes.get(H.id) !== H) return;
    try {
      destroyFire(H);
      const view = new OathFireView(loop, { phase: H.idx * 7, half: H.idx % 2 === 1, name: `fud-soul-fire:servant:${H.name}` });
      try { view.prime(canvas.app?.renderer, nowMs() / 1000); } catch { /* first set() uploads */ }
      H.view = view; H.loop = loop;
      const fs = fragmentSilOf(H.tok);
      if (fs) {
        const fl = makeSoulFlame(fs.sil, { gpuGlow: true }), tab = new Float32Array(NG * 36);
        for (let i = 0; i < NG; i++) {
          const gl = fl.glows((i / NG) * FLAME_LOOP, 1, 0, 1);
          for (let j = 0; j < 6; j++) {
            const g = gl[j], o = (i * 6 + j) * 6;
            if (!g) continue;
            tab[o] = g.x; tab[o + 1] = g.y; tab[o + 2] = g.r * 2; tab[o + 3] = (g.ry ?? g.r) * 2; tab[o + 4] = g.k;
            tab[o + 5] = ((g.c & 255) << 16) | (((g.c >>> 8) & 255) << 8) | ((g.c >>> 16) & 255);
          }
        }
        H.glowTab = tab; H.glowSp = [];
        for (let j = 0; j < 6; j++) {
          const s = new PIXI.Sprite(G.glowTexture());
          s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.visible = false; s.eventMode = "none";
          (j === 0 ? view.back : view.front).addChildAt(s, 0);   // under the fire pixels (rig lines 116-121)
          H.glowSp.push(s);
        }
      }
      H.fireT0 = H.k < 1 ? -Infinity : nowMs();   // ramps in with the look, or 0.5 s on its own when the look is already on
      H.fire = "ready";
    } catch (e) { destroyFire(H); H.fire = "failed"; H.failLoop = loop; warn(`servant-look: ${H.name}'s fire could not be built`, e); }
  });
}
function destroyFire(H) {
  for (const s of H.glowSp ?? []) { try { s.parent?.removeChild(s); s.destroy({ texture: false, baseTexture: false }); } catch { /* gone */ } }
  H.glowSp = null; H.glowTab = null;
  try { H.view?.destroy(); } catch { /* gone */ }
  H.view = null; H.loop = null; H.shown = false;
  if (H.fire === "ready") H.fire = "none";
}
function fireFrame(H, tok, now) {
  if (H.fire === "none") {
    const loop = oathFireLoop(H.id);
    // a stale loop waits for its re-bake (derive asks for it); re-checked at most every 500 ms, not per frame
    if (loop && !(H.staleLoop === loop && now - H.staleAt < 500)) { if (loopStale(H, loop)) { H.staleLoop = loop; H.staleAt = now; } else buildFire(H, loop); }
    return;
  }
  if (H.fire !== "ready") return;
  const view = H.view, mesh = tok.mesh, doc = tok.document;
  let k = H.k * clamp01((now - H.fireT0) / FIRE_IN_MS);
  if (H.ko || !shouldRender() || mesh.visible === false || tok.visible === false || doc?.hidden) k = 0;
  else if (k > 0 && !standInUp(H.id)) { const b = baseAlpha(tok) * LOOK_ALPHA; k *= b > 0 ? clamp01(mesh.alpha / b) : 0; }
  if (k <= 0.02) {
    if (H.shown) { view.hide(); for (const s of H.glowSp ?? []) s.visible = false; H.shown = false; }
    return;
  }
  // the feet: the mesh box + the loop's capture -> drawn (3D stage) -> + the idle float, at scale m / D (rig lines 135-142)
  const L = H.loop, c = L.cap, D = c.D, geo = G.meshGeometry(tok);
  const d = G.drawn(tok, { x: geo.x0 + (c.x0 + L.sil.w / 2) / D, y: geo.y0 + (c.y0 + L.sil.h) / D }), s = d.m / D;
  view.set(now / 1000, d.x, d.y + G.floatDy(tok), s, s, k, k);
  G.placeBy(view.back, mesh, 0); G.placeBy(view.front, mesh, 1);
  H.shown = true;
  const tab = H.glowTab, sp = H.glowSp;
  if (tab && sp) {
    const tt = ((now / 1000) % FLAME_LOOP + FLAME_LOOP) % FLAME_LOOP, i = Math.floor((tt / FLAME_LOOP) * NG) % NG;
    for (let j = 0; j < 6; j++) {
      const o = (i * 6 + j) * 6, a = tab[o + 4] * k, g = sp[j];
      if (a <= 0.004) { g.visible = false; continue; }
      g.position.set(tab[o], tab[o + 1]); g.width = tab[o + 2]; g.height = tab[o + 3]; g.tint = tab[o + 5]; g.alpha = a > 1 ? 1 : a; g.visible = true;
    }
  }
}

/* ── The frame (LOW + 1: after the shows and token-tint, before PIXI's render) ─ */

function tick(now = nowMs()) {
  if (typeof canvas === "undefined" || !canvas?.ready) return;
  const t0 = _perf ? nowMs() : 0;
  const dt = _last ? Math.min(0.25, Math.max(0, (now - _last) / 1000)) : 0;
  _last = now; _now = now;
  // the show gate, every frame while anyone wears the look: a show starting is seen this frame
  if (_heroes.size && _force !== true && (oathRunning() || ascRunning())) {
    for (const H of _heroes.values()) if (H.target !== 0) { H.target = 0; H.ramp = RAMP_OUT_S; }
    watchShows();
  }
  for (const H of _heroes.values()) {
    if (H.p !== H.target) {
      const st = H.ramp > 0 ? dt / H.ramp : 1;
      H.p = H.target > H.p ? Math.min(H.target, H.p + st) : Math.max(H.target, H.p - st);
      applyK(H);
      if (H.p === H.target) settled(H);
      if (H.p <= 0 && H.target === 0) { retire(H); _heroes.delete(H.id); continue; }
    }
    const tok = H.tok;
    if (!tok || tok.destroyed || !tok.mesh || tok.mesh.destroyed) continue;
    holdMesh(H, tok);
    fireFrame(H, tok, now);
  }
  for (const [id, s] of _sweeps) {
    if (now > s.until) { _sweeps.delete(id); continue; }
    const tok = canvas.tokens?.get?.(id), mesh = tok?.mesh;
    if (!mesh || mesh.destroyed) continue;
    if (meshTintInt(mesh) === s.tint) mesh.tint = docTintInt(tok.document);
    dropFilter(mesh, s.filter);
  }
  if (_perf) { const ms = nowMs() - t0; _perf.n++; _perf.sum += ms; if (ms > _perf.max) _perf.max = ms; }
  if (!_heroes.size && !_sweeps.size) stopTicker();
}
/** The ramp settled: a status tint composed at an earlier k recomposes (token-tint's refreshToken reassert). */
function settled(H) {
  const tok = H.tok, mesh = tok?.mesh;
  if (H.target !== 1 || !mesh || mesh.destroyed) return;
  const mt = meshTintInt(mesh), dt = docTintInt(tok.document);
  if (mt !== dt && mt !== H.lastTint && !standInUp(H.id) && mesh.alpha > 0.01) { try { tok.renderFlags?.set?.({ refreshMesh: true }); } catch { /* older core */ } }
}
function startTicker() {
  if (_ticker || typeof PIXI === "undefined") return;
  const tk = canvas?.app?.ticker;
  if (!tk) return;
  _last = 0;
  _ticker = () => { try { tick(nowMs()); } catch (e) { warn("servant-look: frame threw", e); } };
  _tickerOwner = tk;
  tk.add(_ticker, null, (PIXI.UPDATE_PRIORITY?.LOW ?? -25) + 1);
}
function stopTicker() { if (_ticker) { try { _tickerOwner?.remove(_ticker); } catch { /* gone */ } } _ticker = _tickerOwner = null; }

/** Everything off now (no ramp). teardown: the canvas is going (no mesh writes, no sweep). */
function clearAll({ teardown = false } = {}) {
  for (const H of _heroes.values()) retire(H, { sweep: !teardown, writeMesh: !teardown });
  _heroes.clear();
  if (teardown) _sweeps.clear();
  clearAllLooks();
  if (!_sweeps.size) stopTicker();
}
function onRefresh(tok) {
  const H = _heroes.get(tok?.id);
  if (!H || H.dead) return;
  H.tok = tok;
  holdMesh(H, tok);
}

/* ── Boot + the rig handle ───────────────────────────────────────────────── */

let _hooked = false;
export function initServantLook() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  Hooks.on("canvasReady", () => { _snapUntil = nowMs() + SNAP_MS; scheduleDerive(); });
  Hooks.on("canvasTearDown", () => { clearAll({ teardown: true }); _lastEnv = null; });
  Hooks.on("refreshToken", onRefresh);
  Hooks.on("drawToken", onRefresh);
  Hooks.on("deleteToken", (doc) => { const H = _heroes.get(doc?.id); if (H) { retire(H, { sweep: false, writeMesh: false }); _heroes.delete(doc.id); } scheduleDerive(); });
  for (const h of ["createToken", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "updateActor"]) Hooks.on(h, scheduleDerive);
  _poll ??= setInterval(() => { if (typeof canvas !== "undefined" && canvas?.ready) scheduleDerive(); }, POLL_MS);
  if (typeof canvas !== "undefined" && canvas?.ready) { _snapUntil = nowMs() + SNAP_MS; scheduleDerive(); }
  globalThis.__FU_SERVANT_LOOK__ = {
    status: () => ({ disabled: _disabled, force: _force, ticker: !!_ticker, env: _lastEnv,
      heroes: [..._heroes.values()].map((H) => ({ name: H.name, id: H.id, k: +H.k.toFixed(3), target: H.target, fire: H.fire, why: oathFireWhy(H.id), ko: H.ko,
        fireArt: H.loop?.art ?? null, shownArt: H.tok ? tokenArtKey(H.tok) : null, poseSettled: H.tok ? poseSettled(H.tok) : null,
        uploads: H.view?.uploads ?? 0, tint: H.tok?.mesh ? `#${meshTintInt(H.tok.mesh).toString(16).padStart(6, "0")}` : null, alpha: H.tok?.mesh ? +H.tok.mesh.alpha.toFixed(3) : null })),
      sweeps: [..._sweeps.keys()] }),
    /** A/B: the look off now (no ramp) and kept off; enable() derives again (snap). */
    disable: () => { _disabled = true; clearAll(); return true; },
    enable: () => { _disabled = false; derive({ snap: true }); return true; },
    /** force(true): every servant (or, with none, every player character) wears it, gates ignored; force(false): nobody; force(null): the rules. */
    force: (on = true) => { _force = on === true ? true : on === false ? false : null; derive({ snap: true }); return _force; },
    /** Frame times over ms of rAF + this owner's own frame cost. */
    perf: async (ms = 6000) => {
      _perf = { n: 0, sum: 0, max: 0 };
      const dts = []; let last = nowMs(); const end = last + ms;
      await new Promise((res) => { const f = (t) => { dts.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      const p = _perf; _perf = null; dts.shift();
      const s = [...dts].sort((a, b) => a - b), avg = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
      return { n: dts.length, avg: +avg.toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2), worst: +(s.at(-1) ?? 0).toFixed(2), over33: dts.filter((v) => v > 33).length,
        tickAvg: p.n ? +(p.sum / p.n).toFixed(3) : 0, tickMax: +p.max.toFixed(3), heroes: _heroes.size };
    },
  };
}

/** Node tests only: drive the owner frame by frame. Not an API. */
export const __servantLookTest = Object.freeze({ derive: (o) => derive(o), tick: (now) => tick(now), onRefresh: (t) => onRefresh(t), heroes: _heroes, sweeps: _sweeps,
  tearDown: () => clearAll({ teardown: true }), setIdle: (fn) => { _idle = fn; }, reset: () => { clearAll({ teardown: true }); _disabled = false; _force = null; _snapUntil = 0; _last = 0; } });
