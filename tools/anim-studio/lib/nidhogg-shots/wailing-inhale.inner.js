// Wailing Inhale · Nidhogg (inner script, every client). v1 (wb step S6, 2026-12-05): the TELL before Wailing Breath.
// He opens his jaws and breathes in (his rig's inhale motion, short). Green streaks of air spiral into his mouth round
// a slow vortex and the target Soul Fragment's own fire is blown toward him (Soul Devour's air + "fire blown toward
// him" layer). Soul wisps peel off the fragment's fire and spiral into his mouth, and a thin green tether runs from the
// fragment's chest to his mouth with beads of light travelling up it. HOLD (the rig's peak): a ring of puffs drawn in,
// his eyes flare, a small shake; his jaw STAYS OPEN (look pass 3, 2026-12-06, the user's verdict: the gathering loops
// on while the fragment is inhaled): the rig's inhale keeps the gape (keep) and the air keeps spiralling into his mouth
// until the hand-back, where the runtime's intake loop (soul-fx-intake.js, the same air) and its held pose (inhaleHold,
// which takes the kept gape over in place) carry it on for as long as "Soul Inhaled" lasts. MARK: a spark
// races from his mouth to the fragment's OWNER (the creature the breath will hit) and their rim crackles soul green.
// The gate fires just after the mark (the engine then writes the three marks: "Wailing Inhale" on him, "Soul Inhaled"
// on the fragment, "Breath Target" on the owner). The tether holds, thinner, to the end; then the fire is handed back.
// NOT here (Soul Devour's, on purpose): the dissolve, the swallow surge, the glint home, the camera shot. The fragment
// is NOT consumed: its mesh is NEVER hidden (the runtime hold is taken with hideMesh false and never changed), it only
// glows paler (the hold's bright) while drawn upon, and it is handed back before the show ends (or at once on abort).
// Pieces: the fragment's fire copy is two small frames in the fragment's own space (behind and in front of its mesh,
// the runtime fire's own recipe and seed, so the take-over does not pop); the wisps, air, tether, puffs and the spark
// are on CotM's on-demand tile layer in screen space; big soft lights are GPU sprites; the owner's crackle is one small
// frame in the owner's space. Everything is placed in the renderer's prerender and its pixels step at the user's
// effects frame rate. Every sound goes through oni.sfx. No backticks in this file.
const cfg = ctx.params.cfg || {};
const caster = ctx.casterToken;
const frag = (ctx.targetTokens || []).find((t) => t && !t.destroyed && t.mesh) || null;
const readyHook = ctx.params.readyHook;
const ready = () => { if (readyHook) { try { Hooks.callAll(readyHook); } catch (e) {} } };
let gated = false;
const gate = () => { if (gated) return; gated = true; oni.fireDone(); };
if (!caster || !caster.mesh || !canvas || !canvas.ready) { ready(); gate(); return; }
const TAG = "[ONI][Wailing Inhale]";

const route = (p) => { try { return foundry.utils.getRoute(p); } catch (e) { return "/" + p; } };
const MOD = "modules/fabula-ultima-companion/scripts/";
let PX = null, SL = null, SFR = null, CO = null;
try {
  PX = await import(route(MOD + "battle-director/pixel-entrance/pixelfx/core/index.js"));
  SL = await import(route(MOD + "conflict-event/soul-fx/soul-fx-lib.js"));
} catch (e) { console.warn(TAG, "pixel fx unavailable", e); PX = null; SL = null; }
// the SAME module instance the runtime uses (same URL): its fieldSil and the fragment fire hold
try { SFR = await import(route(MOD + "conflict-event/soul-fx/soul-fx-runtime.js")); } catch (e) { console.warn(TAG, "soul-fx runtime unavailable", e); }
try { CO = await import(route(MOD + "shared/client-options.js")); } catch (e) {}
// a real clock for the cost readout (performance.now may be a virtual clock under the recorder; marks are not)
const realNow = () => { try { const m = performance.mark("oni-wi"); performance.clearMarks("oni-wi"); return m.startTime; } catch (e) { return performance.now(); } };
// one animation frame (setTimeout is a backstop for a hidden window, where rAF is paused); the setup is spread over frames
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 100); });
const FX = !!(PX && SL);
let FX_HZ = 60;
try { FX_HZ = Number(CO.getClientOption("fxFrameRate")) === 30 ? 30 : 60; } catch (e) { FX_HZ = 60; }
if (cfg.fxHz === 30 || cfg.fxHz === 60) FX_HZ = cfg.fxHz;
const STEP_MS = 1000 / FX_HZ;

// ── timing (s from the start; the hold on the rig's peak) ──
const RIG_OPTS = { swallow: (cfg.holdMs || 1300) / 1000, jaw: cfg.jaw != null ? cfg.jaw : 26, head: cfg.head != null ? cfg.head : 8, thrust: cfg.thrust != null ? cfg.thrust : -4 };
// what the rig plays: the same inhale, its gape KEPT at the peak for keepMs instead of the snap (then it eases shut by
// itself unless the intake loop's inhaleHold has taken it over). The show's timing reads RIG_OPTS (no keep): unchanged.
const RIG_PLAY = Object.assign({}, RIG_OPTS, { keep: (cfg.keepMs != null ? cfg.keepMs : 2000) / 1000 });
const rigT = oni.rig.timing ? oni.rig.timing("inhale", RIG_OPTS) : null;
const HOLD = ((rigT && rigT.peakMs) || RIG_OPTS.swallow * 1000) / 1000;
const RIG_END = (rigT && rigT.durationMs) || Math.round((HOLD + 0.12 + 0.9) * 1000);
const T = { GAPE: 0.1, BREATHE: 0.25, DRAW: 0.3, TETHER: 0.4, HOLD, MARK: HOLD + 0.1, AIM: (cfg.aimMs || 140) / 1000, END: (cfg.totalMs || 2300) / 1000 };
const GATE_MS = Math.round(T.MARK * 1000) + (cfg.gateLagMs != null ? cfg.gateLagMs : 150);
const TOTAL = Math.max(Math.round(T.END * 1000), RIG_END + 50, GATE_MS + 100);
// the fire hand-back: our copy fades out while the runtime's own fire fades in, then the hold is restored
const HB1 = TOTAL - 100, HB0 = HB1 - Math.max(50, cfg.handMs || 300);
// the lean the fire settles at after the hold: the runtime's lingering "drawn" look (soul-fx-linger.js LINGER_LOOKS.drawn.lean;
// tools/anim-studio/test/wailing-inhale.test.mjs (9) pins them equal)
const LINGER_LEAN = cfg.lingerLean != null ? Number(cfg.lingerLean) || 0 : 0.6;
const SQ = 0.55;                                                 // the floor squash of every spiral

// ── space (Soul Devour's helpers) ──
const S3 = () => globalThis.__ONI_BATTLE_STAGE_3D__ || null;
let D = 1;
try { const v = globalThis.FUCompanion.api.camera.restViewFor(canvas.scene); if (v && v.scale > 0) D = v.scale; } catch (e) {}
if (!(D > 0)) D = canvas.stage.scale.x || 1;
const rect2D = (tok) => {
  try {
    const r = tok.mesh.getBounds(false);
    if (!r || !(r.width > 0)) throw new Error("no bounds");
    const wt = canvas.stage.worldTransform;
    const a = wt.applyInverse(new PIXI.Point(r.x, r.y)), b = wt.applyInverse(new PIXI.Point(r.x + r.width, r.y + r.height));
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  } catch (e) { return { x: tok.document.x, y: tok.document.y, w: tok.w, h: tok.h }; }
};
const CR = rect2D(caster);
const CF = { x: caster.document.x + caster.w / 2, y: caster.document.y + caster.h };
const MIRROR = (Number(caster.document.texture.scaleX) || 1) < 0;
const mapOf = (tok) => { try { const s = S3(); const m = s && s.drawnMap && tok && !tok.destroyed ? s.drawnMap(tok) : null; return m && Number.isFinite(m.fx) ? m : null; } catch (e) { return null; } };
const mapE = (tok, p) => { const m = mapOf(tok); return m ? { x: (m.bx + (p.x - m.fx) * m.m) * D, y: (m.by + (p.y - m.fy) * m.m) * D, m: m.m } : { x: p.x * D, y: p.y * D, m: 1 }; };
const unmapE = (tok, e) => { const m = mapOf(tok), wx = e[0] / D, wy = e[1] / D; return m ? { x: m.fx + (wx - m.bx) / m.m, y: m.fy + (wy - m.by) / m.m, m: m.m } : { x: wx, y: wy, m: 1 }; };
const screenRectE = () => {
  const r = canvas.app.renderer, W = r.screen.width, H = r.screen.height;
  const inv = (x, y) => canvas.stage.worldTransform.applyInverse(new PIXI.Point(x, y));
  const a = inv(0, 0), b = inv(W, H);
  return { x0: a.x * D, y0: a.y * D, x1: b.x * D, y1: b.y * D };
};
const floatDyE = (tok) => {
  try {
    const mesh = tok && !tok.destroyed ? tok.mesh : null, fs = mesh && mesh.filters;
    if (!fs || !fs.length) return 0;
    let t = 0, pad = 0;
    for (const f of fs) { const ty = Number(f && f.translationY); if (!f || !f.filterId || !Number.isFinite(ty) || ty === 0) continue; t += ty; pad = Math.max(pad, Number(f.padding) || 0); }
    if (!t) return 0;
    const m = mapOf(tok);
    return Math.round(-t * (Math.abs(mesh.height) + 2 * pad) * (m ? m.m : 1) * D);
  } catch (e) { return 0; }
};

// ── his mouth: a point on the painting carried by the rig's live pose (rig.json jaw / neck pivots) ──
const ART = cfg.art || { w: 859, h: 837, mouth: [112, 532], jaw: [193, 503], neck: [262, 468], eye: [158, 477] };
const D2R = Math.PI / 180;
// INHALE-CURVE-BEGIN (a copy of rig-motions.js "inhale" sample(); tools/anim-studio/test/soul-devour-inhale.test.mjs
// asserts it equals the rig's own curve: change both together)
const inhaleCurve = (t, o) => {
  o = o || {};
  const es = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const S = o.swallow != null ? o.swallow : 2.5, J = o.jaw != null ? o.jaw : 30, HD = o.head != null ? o.head : 10, TH = o.thrust != null ? o.thrust : -6;
  const t2 = S + 0.12, t3 = t2 + 0.9;
  let jaw, lift, breath, wings;
  if (t < 0.1) { jaw = 0; lift = 0; breath = 0; wings = 0; }
  else if (t < 0.3) { const e = es((t - 0.1) / 0.2); jaw = 8 * e; lift = 3 * e; breath = 0.4 * e; wings = 0; }
  else if (t < S) {
    const u = Math.min(1, (t - 0.3) / Math.max(0.01, S - 0.3)), e = es(u);
    jaw = 8 + (J - 8) * Math.pow(u, 1.5); lift = 3 + (HD - 3) * e; breath = 0.4 + 0.9 * e; wings = -6 * e;
    const w = es((t - (S - 0.5)) / 0.5);
    jaw += w * 1.2 * Math.sin(t * 33); lift += w * 0.6 * Math.sin(t * 41);
  }
  else if (t < t2) { const u = (t - S) / (t2 - S), e = es(u); jaw = J * (1 - e) - 2 * Math.sin(Math.PI * u); lift = HD + (TH - HD) * e; breath = 1.3 - 2.3 * e; wings = -6 + 8 * e; }
  else if (t < t3) { const e = 1 - es((t - t2) / (t3 - t2)); jaw = 0; lift = TH * e; breath = -1 * e; wings = 2 * e; }
  else { jaw = 0; lift = 0; breath = 0; wings = 0; }
  return { jaw, lift, breath, wings };
};
// INHALE-CURVE-END
const livePose = (el) => {
  try {
    const rec = globalThis.__ONI_CREATURE_RIG__._debug.rec(caster);
    const p = (rec && rec.lastPose) || (rec && rec.model && rec.model.lastPose);
    if (p && Number.isFinite(p.lift)) return p;
  } catch (e) {}
  return inhaleCurve(el / 1000, RIG_OPTS);
};
const rot = (v, c, a) => { const x = v[0] - c[0], y = v[1] - c[1], co = Math.cos(a), si = Math.sin(a); return [c[0] + x * co - y * si, c[1] + x * si + y * co]; };
const toM = (p) => [p[0] - ART.w / 2, ART.h - p[1]];
const JAW_M = toM(ART.jaw), NECK_M = toM(ART.neck);
const art2d = (pt, ps, jawF, liftF) => {
  let v = toM(pt);
  if (jawF) v = rot(v, JAW_M, (ps.jaw || 0) * D2R * jawF);
  if (liftF) v = rot(v, NECK_M, -(ps.lift || 0) * D2R * liftF);
  const sx = v[0] + ART.w / 2, sy = ART.h - v[1];
  return { x: CR.x + (MIRROR ? 1 - sx / ART.w : sx / ART.w) * CR.w, y: CR.y + (sy / ART.h) * CR.h };
};
const mouth2d = (ps) => art2d(ART.mouth, ps, 0.5, 1);
function mouthE(el) { const ps = livePose(el); return mapE(caster, mouth2d(ps)); }

// ── who: the fragment (the target), its owner (the Soul Tithe flag = the creature the breath will hit) ──
const NS = "fabula-ultima-companion";
const fflags = frag ? ((frag.document.flags || {})[NS] || {}) : {};
const ownerUuid = fflags.soulFragmentOwner || null;
// the creature the breath will mark (2026-12-05 ruling): ALWAYS the enemy player character with the most current HP who can be targeted
// (not a Nox Servant, not at 0 HP, not Hidden, never a guest / summon / object). Not tied to the fragment's owner. A tie: scene token order
// (the show cannot read the party order). Nobody qualifies: no spark; the fragment-side beats still play.
// BREATH-TARGET-BEGIN (the module's rule, copied: skill-targeting.js / skill-formulas.js _isPlayerCharacterActor; pinned by test (8))
function breathTarget(tokens, fragTok, casterTok) {
  try {
    const NSP = "fabula-ultima-companion";
    const effs = (a) => { const e = a && a.effects; return !e ? [] : Array.isArray(e) ? e : (e.contents || [...e]); };
    const servant = (a) => effs(a).some((ef) => ef && !ef.disabled && ef.flags && ef.flags[NSP] && ef.flags[NSP].noxServant === true);
    const hidden = (a) => effs(a).some((ef) => ef && !ef.disabled && (ef.name === "Hidden" || ef.label === "Hidden"));   // cannot be single-targeted
    const hp = (a) => { const v = a && a.system && a.system.props ? a.system.props.current_hp : undefined; return v == null || v === "" ? NaN : Number(v); };
    const truthy = (v) => v === true || v === "true" || v === 1 || v === "1";
    const pc = (t) => {
      const a = t && t.actor; if (!a) return false;
      const sp = (a.system && a.system.props) || {};
      if (String(sp.npc_rank == null ? "" : sp.npc_rank).trim() || String(sp.species == null ? "" : sp.species).trim()) return false;
      if (truthy(sp.isSummon) || truthy(sp.isPhantasm)) return false;
      const af = (a.flags && a.flags[NSP]) || {}, tf = (t.document && t.document.flags && t.document.flags[NSP]) || {};
      if (af.bdGuest || af.bdObject || af.conflictObject || af.isPersistentSummon || af.soulFragment) return false;
      if (tf.bdGuest || tf.bdObject || tf.conflictObject || tf.isPersistentSummon || tf.soulFragment || tf.isSummon || tf.isPhantasm || tf.summonedBy) return false;
      return true;
    };
    const dispOf = (t) => Number(t && t.document ? t.document.disposition : 0) || 0;
    const live = (t) => t && !t.destroyed && t.mesh && t.actor;
    const cd = dispOf(casterTok);
    if (!cd) return null;   // no side to be the enemy of: resolve nothing
    let best = null, bestHp = -Infinity;
    for (const t of tokens) {
      if (!live(t) || t === fragTok || t === casterTok || !pc(t) || dispOf(t) * cd >= 0 || servant(t.actor) || hidden(t.actor)) continue;
      const h = hp(t.actor); if (!(h > 0)) continue;
      if (h > bestHp) { best = t; bestHp = h; }
    }
    return best;
  } catch (e) { console.warn(TAG, "breath target failed", e); return null; }
}
// BREATH-TARGET-END
const owner = breathTarget(canvas.tokens.placeables, frag, caster);
const silOf = (tok, fragment) => { try { return tok && FX && SFR && SFR.fieldSil ? SFR.fieldSil(tok, D, fragment) : null; } catch (e) { console.warn(TAG, "silhouette failed", e); return null; } };
const FS = silOf(frag, true), OS = silOf(owner, false);
const FA0 = FS ? unmapE(frag, FS.foot) : null, OA0 = OS ? unmapE(owner, OS.foot) : null;
const FF2 = frag ? (() => { const m = mapOf(frag); return m ? { x: m.fx, y: m.fy } : { x: frag.document.x + frag.w / 2, y: frag.document.y + frag.h }; })() : null;

// ── scales (Soul Devour's) ──
const M0 = (() => { try { return mapE(caster, mouth2d(inhaleCurve(Math.max(0.35, HOLD - 0.3), RIG_OPTS))); } catch (e) { return { x: 0, y: 0, m: 1 }; } })();
const mC0 = (mapOf(caster) || { m: 1 }).m;
const KM0 = Math.max(0.3, (CR.w / ART.w) * D * mC0 / 0.96);
const FK = FS ? Math.max(0.7, Math.min(1.8, FS.h / 170)) : 1;
const RC_MOCK = Math.hypot(271, 47 / SQ);
const dirX = FS ? (M0.x < FS.x + FS.w / 2 ? -1 : 1) : (FF2 && M0.x / D > FF2.x ? 1 : -1);   // his mouth's side of the fragment (-1: left)
const ROT = dirX < 0 ? 1 : -1;

const seg = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * seg(t, a, b)));
const clamp1 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const outCubic = (u) => 1 - Math.pow(1 - u, 3), outQuad = (u) => 1 - (1 - u) * (1 - u), inOutSine = (u) => -(Math.cos(Math.PI * u) - 1) / 2;
const easeOut = (u) => 1 - Math.pow(1 - Math.max(0, Math.min(1, u)), 3);
const mixc = (c, d, k) => { const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255; return ((255 << 24) | ((b + (((d >>> 16) & 255) - b) * k) << 16) | ((g + (((d >>> 8) & 255) - g) * k) << 8) | (r + ((d & 255) - r) * k)) >>> 0; };
function stepList(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.age += dt;
    if (q.age >= q.life) { list.splice(i, 1); continue; }
    if (!q.lin) { q.vy += (q.ay != null ? q.ay : -95) * dt; q.vx -= q.vx * (q.kx != null ? q.kx : 5) * dt; q.vy -= q.vy * (q.ky != null ? q.ky : 3.2) * dt; }
    q.x += q.vx * dt; q.y += q.vy * dt;
  }
}
const C = SL ? SL.SOUL : null, FH = SL ? SL.FH : null, GLOW = SL ? SL.GLOW : 0xff6eff5d, WHITE = PX ? PX.WHITE : 0xffffffff;
const AIR = FH ? FH[3] : 0, AIR_HI = FH ? FH[1] : 0;
const cool = (c) => (typeof c === "number" ? ((c & 255) << 16) | (c & 0xff00) | ((c >>> 16) & 255) : 0x5dff6e);   // ABGR -> 0xRRGGBB
const R = PX ? new PX.Rng(37) : { next: Math.random, range: (a, b) => a + (b - a) * Math.random(), chance: (p) => Math.random() < p };

// ── the wisps: soul fire peeled off the fragment's upper body and fire (it is NOT dissolved: the points are sampled,
// the body stays), each lifting a moment then spiralling into his mouth before the hold. Local px: the feet at (0, 0) ──
const FL = FS ? SL.placeSil(FS, FS.x - FS.foot[0], FS.y - FS.foot[1]) : null;
let NM = 0, mLX = null, mLY = null, mC = null, mT0 = null, mLf = null, mTr = null, mDA = null, mRR = null, mMD = null;
const CORE_L = FS ? [FS.soul[0] - FS.foot[0], FS.soul[1] - FS.foot[1]] : [0, 0];
let RC0 = 1, AC0 = 0;
if (FL && FX) {
  const W = FL.w, H = FL.h, mask = FL.mask, yCut = FL.bodyTop + FL.bodyH * 0.55;
  const ccx = FS.x + W / 2, ccy = FS.y + H / 2;
  RC0 = Math.hypot(ccx - M0.x, (ccy - M0.y) / SQ) || 1; AC0 = Math.atan2((ccy - M0.y) / SQ, ccx - M0.x);
  const pool = [];
  for (let y = 0; y < Math.min(H, yCut); y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) pool.push(x, y);
  const want = Math.min(Math.max(0, Math.round(cfg.wispN != null ? cfg.wispN : 140)), pool.length / 2);
  NM = want;
  mLX = new Float32Array(NM); mLY = new Float32Array(NM); mC = new Uint32Array(NM); mT0 = new Float32Array(NM); mLf = new Float32Array(NM);
  mTr = new Float32Array(NM); mDA = new Float32Array(NM); mRR = new Float32Array(NM); mMD = new Float32Array(NM);
  const span = Math.max(0.1, T.HOLD - 0.45 - T.DRAW);
  for (let k = 0; k < NM; k++) {
    const j = Math.floor(R.next() * (pool.length / 2)) * 2, x = pool[j], y = pool[j + 1] - (R.chance(0.35) ? R.range(2, 12) * FK : 0);
    const t0 = T.DRAW + span * Math.pow(k / Math.max(1, NM), 0.85), lift = R.range(0.08, 0.2), tr = Math.max(0.2, Math.min(R.range(0.35, 0.6), T.HOLD - 0.02 - t0 - lift));
    const sx = FS.x + x, sy = FS.y + y;
    let da = Math.atan2((sy - M0.y) / SQ, sx - M0.x) - AC0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    mLX[k] = x + FL.x; mLY[k] = y + FL.y; mC[k] = FH[2 + Math.floor(R.next() * 3)]; mT0[k] = t0; mLf[k] = lift; mTr[k] = tr; mDA[k] = da;
    mRR[k] = Math.hypot(sx - M0.x, (sy - M0.y) / SQ) / RC0; mMD[k] = R.range(-1.2, 1.2) * FK;
  }
}
const HL = 7, LAGS = FX_HZ >= 60 ? [2, 4, 6] : [1, 2, 3];
const hX = NM ? new Float32Array(NM * HL) : null, hY = NM ? new Float32Array(NM * HL) : null, mOn = NM ? new Uint8Array(NM) : null;
let hAt = 0;
const mX = NM ? new Float32Array(NM) : null, mY = NM ? new Float32Array(NM) : null, mCol = NM ? new Uint32Array(NM) : null, mU = NM ? new Float32Array(NM) : null;
const tailX = NM ? new Float32Array(NM) : null, tailY = NM ? new Float32Array(NM) : null;

// ── the air: streaks spiralling into his mouth + a slow vortex (Soul Devour's, fewer streaks, a shorter window) ──
const AN = Math.round(cfg.airN != null ? cfg.airN : 40);
const AIR_R = Array.isArray(cfg.airR) ? cfg.airR : [120, 320];   // Soul Devour: 140..440 (a longer, wider draw)
const AIRS = Array.from({ length: AN }, (_, j) => ({ a0: R.range(-2.1, 2.1), r: R.range(AIR_R[0], AIR_R[1]), rate: R.range(0.6, 0.95), ph: j / Math.max(1, AN), w: R.range(1.6, 3.0), hot: R.chance(0.25) }));
const airPts = new Float32Array(Math.max(1, AN) * 16), airBox = new Float32Array(Math.max(1, AN) * 4);
// the air never stops while his mouth is open: it fades only over the hand-back, where the runtime's intake loop draws the same air
const airK = (t) => seg(t, T.GAPE, T.BREATHE + 0.25) * (1 - seg(t * 1000, HB0, HB1));
await nextFrame(); // yield 1: the silhouettes and the wisp plan end here, so the layers below do not land in the same frame

// ── layers ──
const frontRoot = new PIXI.Container(); frontRoot.name = "oni-wailing-inhale-front"; frontRoot.eventMode = "none"; frontRoot.scale.set(1 / D); frontRoot.zIndex = 95000;
const tileRoot = new PIXI.Container(); frontRoot.addChild(tileRoot);
const glowRoot = new PIXI.Container(); frontRoot.addChild(glowRoot);
canvas.stage.sortableChildren = true; canvas.stage.addChild(frontRoot);
const bufTex = (buf, w, h) => (PX.frameTexture && PX.frameTexture(PIXI, buf, w, h, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK })) || PIXI.Texture.fromBuffer(new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4), w, h, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
const softTex = () => {
  const N = 128, cv = document.createElement("canvas"); cv.width = N; cv.height = N;
  const c2 = cv.getContext("2d"), img = c2.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = (x + 0.5 - N / 2) / (N / 2), dy = (y + 0.5 - N / 2) / (N / 2), d = dx * dx + dy * dy, f = d >= 1 ? 0 : Math.pow(1 - Math.sqrt(d), 2), v = Math.round(f * 255), i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = v; }
  c2.putImageData(img, 0, 0);
  return PIXI.Texture.from(cv);
};
const TEX_R = softTex();
const glowSprite = (parent) => { const s = new PIXI.Sprite(TEX_R); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.visible = false; parent.addChild(s); return s; };
const setGlow = (s, x, y, r, c, k, ry) => { if (!(k > 0.004) || !(r > 0.5)) { s.visible = false; return; } s.position.set(x, y); s.width = r * 2; s.height = (ry || r) * 2; s.tint = cool(c); s.alpha = Math.min(1, k); s.visible = true; };
const G = { halo: glowSprite(glowRoot), held: glowSprite(glowRoot), swGlow: glowSprite(glowRoot), eye: glowSprite(glowRoot), coreGlow: glowSprite(glowRoot), ownerGlow: glowSprite(glowRoot), spark: glowSprite(glowRoot) };

// ── depth (soul-fx-runtime placeBy): a container right before (where 0) or after (1) a token's mesh, sharing its sort keys ──
function placeBy(c, mesh, where) {
  const prim = canvas.primary;
  if (!prim || !mesh || mesh.destroyed) return;
  if (c.elevation !== mesh.elevation || c.sortLayer !== mesh.sortLayer || c.sort !== mesh.sort || c.zIndex !== mesh.zIndex) {
    c.elevation = mesh.elevation; c.sortLayer = mesh.sortLayer; c.sort = mesh.sort; c.zIndex = mesh.zIndex; prim.sortDirty = true;
  }
  const i = prim.children.indexOf(mesh), j = prim.children.indexOf(c);
  if (i < 0) { if (j < 0) prim.addChild(c); return; }
  if (where ? j === i + 1 : j === i - 1) return;
  if (j >= 0) prim.removeChild(c);
  const k = prim.children.indexOf(mesh);
  prim.addChildAt(c, where ? k + 1 : k);
}

// ── the fragment's fire copy: back (behind its mesh) + front, the runtime fire's recipe and seed (makeSoulFlame,
// gpuGlow, seed 4) on its own silhouette, so it can carry the wind. Local px, feet at 0, 0. The mesh is never drawn
// here: the real token stays on screen the whole time ──
let flame = null, fBack = null, fFront = null, bC = null, fC = null, bSp = null, fSp = null, backGlow = null, frontGlows = null;
if (FL && FX) {
  try {
    flame = SL.makeSoulFlame(FL, { gpuGlow: true });
    const e = flame.extent, w = Math.ceil(e.x1 - e.x0 + 60 * FK), h = Math.ceil(e.y1 - e.y0), ox = Math.floor(FL.x + e.x0 - 30 * FK), oy = Math.floor(FL.y + e.y0);
    const mk = (name) => {
      const f = PX.createFrame(w, h, ox, oy), c = new PIXI.Container(); c.name = name; c.eventMode = "none";
      const cs = new PIXI.Sprite(bufTex(f.color, w, h)), ls = new PIXI.Sprite(bufTex(f.light, w, h));
      ls.blendMode = PIXI.BLEND_MODES.ADD; cs.position.set(ox, oy); ls.position.set(ox, oy); c.addChild(cs, ls); c.visible = false;
      canvas.primary.addChild(c);
      return [f, c, [cs, ls]];
    };
    [fBack, bC, bSp] = mk("oni-wailing-inhale-fire-back");
    [fFront, fC, fSp] = mk("oni-wailing-inhale-fire-front");
    backGlow = glowSprite(bC); frontGlows = Array.from({ length: 5 }, () => glowSprite(fC));
    placeBy(bC, frag.mesh, 0); placeBy(fC, frag.mesh, 1);
  } catch (e) { console.warn(TAG, "fragment fire frame failed", e); flame = null; fBack = null; fFront = null; }
}
// the owner's frame: the crackle on their rim and the light over them when the spark lands (local px, feet at 0, 0)
let ownC = null, ownF = null, ownSp = null, OL = null, ORIM = null;
if (OS) {
  try {
    OL = SL.placeSil(OS, OS.x - OS.foot[0], OS.y - OS.foot[1]); ORIM = SL.rimOf(OL);
    const w = OL.w + 6, h = OL.h + 6, ox = OL.x - 3, oy = OL.y - 3;
    ownF = PX.createFrame(w, h, ox, oy);
    ownC = new PIXI.Container(); ownC.name = "oni-wailing-inhale-owner"; ownC.eventMode = "none";
    const cs = new PIXI.Sprite(bufTex(ownF.color, w, h)), ls = new PIXI.Sprite(bufTex(ownF.light, w, h));
    ls.blendMode = PIXI.BLEND_MODES.ADD; cs.position.set(ox, oy); ls.position.set(ox, oy);
    ownC.addChild(cs, ls); ownSp = [cs, ls]; ownC.visible = false;
    canvas.primary.addChild(ownC);
    placeBy(ownC, owner.mesh, 1);
  } catch (e) { console.warn(TAG, "owner frame failed", e); ownC = null; ownF = null; }
}

// CotM's tile layer (Soul Devour's copy): 128 px tiles made on demand, drawn only where this frame has something
const TS = 128;
function Layer(parent) { this.parent = parent; this.tiles = new Map(); this.clip = null; this.made = 0; }
Layer.prototype.draw = function (items, plist) {
  const use = new Map();
  const slot = (k) => { let u = use.get(k); if (!u) use.set(k, (u = { b: [], p: [] })); return u; };
  const cl = this.clip;
  const tx0 = cl ? Math.floor(cl.x0 / TS) : -1e9, tx1 = cl ? Math.floor(cl.x1 / TS) : 1e9, ty0 = cl ? Math.floor(cl.y0 / TS) : -1e9, ty1 = cl ? Math.floor(cl.y1 / TS) : 1e9;
  const span = (x0, y0, x1, y1, key, it) => {
    const ax = Math.max(Math.floor(x0 / TS), tx0), bx = Math.min(Math.floor(x1 / TS), tx1), ay = Math.max(Math.floor(y0 / TS), ty0), by = Math.min(Math.floor(y1 / TS), ty1);
    if (bx < ax || by < ay || bx - ax > 40 || by - ay > 40) return;
    for (let ty = ay; ty <= by; ty++) for (let tx = ax; tx <= bx; tx++) slot(tx + "," + ty)[key].push(it);
  };
  for (const it of items) {
    if (it.tile) { const tx = it.tile[0], ty = it.tile[1]; if (tx >= tx0 && tx <= tx1 && ty >= ty0 && ty <= ty1) slot(tx + "," + ty).b.push(it); }
    else span(it.x0, it.y0, it.x1, it.y1, "b", it);
  }
  for (const q of plist) span(q.x - q.s * 4.5 - 2, q.y - q.s * 4.7 - 2, q.x + q.s * 4.5 + 2, q.y + q.s * 1.7 + 2, "p", q);
  for (const [k, t] of this.tiles) if (!use.has(k) && t.c.visible) { t.c.visible = false; t.l.visible = false; }
  for (const [k, u] of use) {
    const t = this.tile(k);
    PX.clearFrame(t.f);
    const p = PX.painterFor(t.f);
    if (u.p.length) SL.puffField(p, u.p, this.tSec || 0);
    for (const it of u.b) it.draw(p);
    for (const s2 of [t.c, t.l]) { s2.visible = true; try { s2.texture.baseTexture.resource.update(); } catch (e) {} }
  }
  return use.size;
};
Layer.prototype.tile = function (k) {
  let t = this.tiles.get(k);
  if (!t) {
    const c = k.split(","), f = PX.createFrame(TS, TS, +c[0] * TS, +c[1] * TS);
    const cs = new PIXI.Sprite(bufTex(f.color, TS, TS)), ls = new PIXI.Sprite(bufTex(f.light, TS, TS));
    ls.blendMode = PIXI.BLEND_MODES.ADD; cs.position.set(f.ox, f.oy); ls.position.set(f.ox, f.oy);
    cs.visible = false; ls.visible = false;
    this.parent.addChild(cs, ls); this.tiles.set(k, (t = { f, c: cs, l: ls })); this.made++;
  }
  return t;
};
Layer.prototype.prewarm = function (r) {
  for (let ty = Math.floor(r.y0 / TS); ty <= Math.floor(r.y1 / TS); ty++) for (let tx = Math.floor(r.x0 / TS); tx <= Math.floor(r.x1 / TS); tx++) this.tile(tx + "," + ty);
};
Layer.prototype.destroy = function () {
  for (const t of this.tiles.values()) for (const s2 of [t.c, t.l]) { try { s2.parent && s2.parent.removeChild(s2); s2.destroy({ texture: true, baseTexture: true }); } catch (e) {} }
  this.tiles.clear();
};
const LF = FX ? new Layer(tileRoot) : null;
const buckets = new Map();
function bucketItems(n, X, Y, TX, TY, drawOne, out) {
  for (const a of buckets.values()) a.length = 0;
  for (let i = 0; i < n; i++) {
    if (X[i] < -1e8) continue;
    const tx = Math.floor(X[i] / TS), ty = Math.floor(Y[i] / TS), key = (ty + 2048) * 4096 + (tx + 2048);
    let a = buckets.get(key); if (!a) buckets.set(key, (a = [])); a.push(i);
    if (TX) { const ux = Math.floor(TX[i] / TS), uy = Math.floor(TY[i] / TS); if (ux !== tx || uy !== ty) { const k2 = (uy + 2048) * 4096 + (ux + 2048); let b = buckets.get(k2); if (!b) buckets.set(k2, (b = [])); b.push(i); } }
  }
  for (const [key, a] of buckets) {
    if (!a.length) continue;
    const ty = Math.floor(key / 4096) - 2048, tx = (key % 4096) - 2048, list = a.slice();
    out.push({ tile: [tx, ty], draw: (p) => { for (let j = 0; j < list.length; j++) drawOne(p, list[j]); } });
  }
}

// ── the fragment's fire: held by us for the show, the mesh NEVER hidden (hideMesh false, never changed). Our copy
// burns in its place (blown toward him) while the runtime fire is off (look k 0); the mesh only glows paler (bright).
// No silhouette (or no runtime look): the runtime fire itself flares instead. Handed back over HB0..HB1, or at once
// on abort (the finally); the hold's own timer (suppressMaxMs) stays the last resort ──
let hold = null, tookOver = false, tookAt = -1, handedAt = -1, ownFire = false;
const lookNow = { k: -1, flare: -1, bright: -1 };
function takeOver(el) {
  if (tookOver || !frag || frag.destroyed) return;
  tookOver = true; tookAt = Math.round(el);
  try { hold = SFR && SFR.suppressFragmentFire ? SFR.suppressFragmentFire(frag.id, { hideMesh: false, maxMs: cfg.suppressMaxMs || TOTAL + 3000 }) : null; } catch (e) { hold = null; console.warn(TAG, "suppressFragmentFire failed", e); }
  ownFire = !!(flame && hold && typeof hold.look === "function");
  if (hold && typeof hold.look !== "function" && typeof hold === "function") { try { hold(); } catch (e) {} hold = null; }   // a no-op hold: nothing to drive
}
function look(k, flare, bright) {
  if (!hold || !hold.look) return;
  if (Math.abs(k - lookNow.k) < 0.005 && Math.abs(flare - lookNow.flare) < 0.005 && Math.abs(bright - lookNow.bright) < 0.005) return;
  lookNow.k = k; lookNow.flare = flare; lookNow.bright = bright;
  try { hold.look({ k, flare, bright }); } catch (e) {}
}
function handBack(el) {
  if (handedAt >= 0) return;
  handedAt = Math.round(el);
  if (hold) { try { if (hold.look) hold.look({ k: 1, flare: 0, bright: 0 }); hold(); } catch (e) {} }
}

// ── anchors (Soul Devour's): his mouth, his feet, the fragment's feet + chest, the owner's chest ──
const puffRing = [];
const coreE = { x: 0, y: 0 }, hcE = { x: 0, y: 0 };
let fe = null, oe = null, ce = null, M = null, kM = KM0, kD = 1, kO = 1, sF = 1, sO = 1, Ac = AC0, Rc = RC0, fragBob = 0, ownerBob = 0;
let ringed = false, shook = false;
function anchors(el) {
  M = mouthE(el);
  const cm = mapOf(caster); ce = cm ? { x: cm.bx * D, y: cm.by * D, m: cm.m } : { x: CF.x * D, y: CF.y * D, m: 1 };
  kM = KM0 * (ce.m / mC0);
  if (FA0 && frag && !frag.destroyed) { const f = mapE(frag, FA0); fe = { x: f.x, y: f.y + fragBob, m: f.m }; sF = f.m / FA0.m; }
  else if (!fe) fe = FF2 ? { x: FF2.x * D, y: FF2.y * D, m: 1 } : { x: M.x + 300, y: M.y, m: 1 };
  if (OA0 && owner && !owner.destroyed) { const o = mapE(owner, OA0); oe = { x: o.x, y: o.y + ownerBob, m: o.m }; sO = o.m / OA0.m; }
  else if (!oe && owner && !owner.destroyed) { const o = mapE(owner, { x: owner.document.x + owner.w / 2, y: owner.document.y + owner.h }); oe = { x: o.x, y: o.y, m: o.m }; }
  kO = OS ? Math.max(0.7, Math.min(1.8, OS.h / 170)) * sO : 1;
  if (FS) { coreE.x = fe.x + CORE_L[0] * sF; coreE.y = fe.y + CORE_L[1] * sF; } else { coreE.x = fe.x; coreE.y = fe.y - 60 * D * sF; }
  if (oe) { if (OS) { hcE.x = oe.x + (OS.soul[0] - OS.foot[0]) * sO; hcE.y = oe.y + (OS.soul[1] - OS.foot[1] + 4) * sO; } else { hcE.x = oe.x; hcE.y = oe.y - 80 * D * oe.m; } }
  if (FL) { const cx = fe.x + (FL.x + FL.w / 2) * sF, cy = fe.y + (FL.y + FL.h / 2) * sF; Ac = Math.atan2((cy - M.y) / SQ, cx - M.x); Rc = Math.hypot(cx - M.x, (cy - M.y) / SQ) || 1; }
  else { Ac = Math.atan2((coreE.y - M.y) / SQ, coreE.x - M.x); Rc = Math.hypot(coreE.x - M.x, (coreE.y - M.y) / SQ) || 1; }
  kD = Math.max(0.4, Math.min(4, Rc / RC_MOCK));
}

// one simulation step (dt s), sub-stepped at 1/60 s
function simulate(t, dt) {
  // the wind: toward him while he draws, settling after the hold at the lean the runtime fire keeps while the fragment
  // carries "Soul Inhaled" (soul-fx-linger.js LINGER_LOOKS.drawn.lean), so the hand-back crossfades like for like
  if (flame) { const st = inOutSine(seg(t, T.HOLD, T.HOLD + 0.5)); flame.setWind(dirX * (1.7 * inOutSine(seg(t, T.GAPE, T.BREATHE + 0.4)) * (1 - st) + LINGER_LEAN * st), t); }
  if (!ringed && t >= T.HOLD) {
    ringed = true;
    for (let i = 0; i < 9; i++) { const a = R.range(0, Math.PI * 2), d = R.range(12, 22), TT = R.range(0.1, 0.16); puffRing.push({ kind: "puff", lin: true, x: Math.cos(a) * d, y: Math.sin(a) * d * 0.8, vx: (-Math.cos(a) * d) / TT, vy: (-Math.sin(a) * d * 0.8) / TT, age: 0, life: TT, s: R.range(1.4, 2.4), f: R.next() }); }
  }
  stepList(puffRing, dt);
}

// the wisps' places at t (screen px), the trail from earlier steps; colours by heat (Soul Devour's placeMotes)
function placeMotes(t) {
  if (!NM) return 0;
  hAt = (hAt + 1) % HL;
  let live = 0;
  if (!(t > T.DRAW && t < T.HOLD + 0.05)) return 0;
  for (let k = 0; k < NM; k++) {
    const s = t - mT0[k], Lf = mLf[k];
    if (s < 0 || s >= Lf + mTr[k]) { mX[k] = -1e9; mOn[k] = 0; continue; }
    live++;
    const sx = fe.x + mLX[k] * sF, sy = fe.y + mLY[k] * sF;
    let x, y, u = -1;
    if (s < Lf) { const e = outCubic(Math.max(0, s) / Lf); x = sx + mMD[k] * e * sF; y = sy - 5 * FK * e * sF; }
    else {
      u = clamp1((s - Lf) / mTr[k]);
      const e = u * u, r0 = Rc * mRR[k], a0 = Ac + mDA[k], rad = r0 * (1 - e), a = a0 + ROT * 2.4 * e;
      x = M.x + Math.cos(a) * rad; y = M.y + Math.sin(a) * rad * SQ;
      const w = 1 - outQuad(Math.min(1, u * 6));
      if (w > 0) { const bx = sx + mMD[k] * sF, by = sy - 5 * FK * sF; x += (bx - (M.x + Math.cos(a0) * r0)) * w; y += (by - (M.y + Math.sin(a0) * r0 * SQ)) * w; }
    }
    mX[k] = x; mY[k] = y; mU[k] = u;
    const base = mC[k];
    mCol[k] = u < 0 ? base : u < 0.35 ? mixc(base, FH[3], u / 0.35) : u < 0.7 ? mixc(FH[3], FH[1], (u - 0.35) / 0.35) : mixc(FH[1], WHITE, (u - 0.7) / 0.3);
    const o = k * HL;
    if (!mOn[k]) { mOn[k] = 1; for (let j = 0; j < HL; j++) { hX[o + j] = x; hY[o + j] = y; } }
    hX[o + hAt] = x; hY[o + hAt] = y;
  }
  return live;
}
function drawMote(p, k) {
  const x = Math.round(mX[k]), y = Math.round(mY[k]), c = mCol[k], u = mU[k];
  p.put(x, y, c, 1);
  if (u > 0.08) {
    const o = k * HL, al = [0.6, 0.3, 0.15];
    for (let j = 0; j < 3; j++) { const h = (hAt - LAGS[j] + HL * 4) % HL; p.blendPx(Math.round(hX[o + h]), Math.round(hY[o + h]), c, al[j]); }
    if (u > 0.5) p.add(x, y, GLOW, 0.1 + 0.2 * u);
  }
}
function placeAir(t) {
  for (let j = 0; j < AN; j++) {
    const s = AIRS[j], u = (((t * s.rate + s.ph) % 1) + 1) % 1;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let n = 0; n <= 7; n++) {
      const v = clamp1(u - n * 0.022), rad = s.r * kD * Math.pow(1 - v, 1.5) + 8 * kM, a = Ac + s.a0 + ROT * s.w * v * v;
      const ax = M.x + Math.cos(a) * rad, ay = M.y + Math.sin(a) * rad * SQ, q = (j * 8 + n) * 2;
      airPts[q] = ax; airPts[q + 1] = ay;
      if (ax < x0) x0 = ax; if (ax > x1) x1 = ax; if (ay < y0) y0 = ay; if (ay > y1) y1 = ay;
    }
    airBox[j * 4] = x0; airBox[j * 4 + 1] = y0; airBox[j * 4 + 2] = x1; airBox[j * 4 + 3] = y1 + 1;
  }
}

// ── the tether: fragment chest -> his mouth, a shallow upward bow that wavers; it grows out from the fragment, holds
// (two pixels thick while he draws, one after the hold) and fades over the hand-back. Beads run up it while he draws ──
const TN = 18, tetX = new Float32Array(TN + 1), tetY = new Float32Array(TN + 1);
function placeTether(t) {
  const ax = coreE.x, ay = coreE.y, dx = M.x - ax, dy = M.y - ay, L = Math.hypot(dx, dy) || 1;
  let nx = -dy / L, ny = dx / L; if (ny > 0) { nx = -nx; ny = -ny; }   // the normal that points up
  for (let i = 0; i <= TN; i++) {
    const u = i / TN, sw = Math.sin(Math.PI * u), off = sw * 0.07 * L + sw * Math.sin(t * 9 - u * 11) * 2.5 * kM;
    tetX[i] = ax + dx * u + nx * off; tetY[i] = ay + dy * u + ny * off;
  }
}
const tetAt = (u, out) => { const f = clamp1(u) * TN, i = Math.min(TN - 1, Math.floor(f)), r = f - i; out[0] = tetX[i] + (tetX[i + 1] - tetX[i]) * r; out[1] = tetY[i] + (tetY[i + 1] - tetY[i]) * r; return out; };
const bd = [0, 0];
// the strength 0..1 at el (ms): grows from TETHER, full to the hold, 0.7 after, fading out over the hand-back while the
// runtime's own lingering tether fades in with its fire (soul-fx-linger.js), gone by HB1
const tetherK = (el) => { const t = el / 1000; return seg(t, T.TETHER, T.TETHER + 0.25) * (1 - 0.3 * seg(t, T.HOLD, T.HOLD + 0.2)) * (1 - seg(el, HB0, HB1)); };

// ── the show ──
let t0 = 0, lastSim = -1, lastFire = -1;
const FIRE_MS = 1000 / Math.min(FX_HZ, cfg.fireHz === 60 ? 60 : 30);
const cost = { n: 0, sum: 0, max: 0 };
const PT = cfg.debug ? (globalThis.__wiParts = {}) : null;
const trace = { air: [-1, -1], wisps: [-1, -1], wispMax: 0, tether: [-1, -1], aim: [-1, -1], owner: [-1, -1], fire: [-1, -1], ring: -1, tilesMade0: 0 };
const span = (k, el) => { const a = trace[k]; if (a[0] < 0) a[0] = Math.round(el); a[1] = Math.round(el); };
let elNow = 0;
function frame() {
  const r0 = realNow(), el = performance.now() - t0, t = el / 1000;
  elNow = el;
  anchors(el);
  takeOver(el);
  const handing = seg(el, HB0, HB1);
  if (el >= HB1) handBack(el);
  // ── the fragment's fire and its mesh's brightness ──
  const flare = 0.6 * seg(t, T.GAPE, T.DRAW + 0.2) * (1 - seg(t, T.HOLD, T.HOLD + 0.4));
  const brightK = cfg.bright != null ? cfg.bright : 0.4;
  const bright = brightK * (seg(t, T.GAPE, T.HOLD) * (1 - 0.4 * seg(t, T.HOLD, T.HOLD + 0.3))) * (1 - handing);
  if (handedAt < 0) {
    if (ownFire) look(handing, 0, bright);                                            // the runtime fire off until the hand-back
    else look(1, flare, bright);                                                      // no copy: the runtime fire itself flares
  }
  const fk = ownFire && handedAt < 0 ? 1 - handing : 0;
  // ── GPU, every render ──
  const showFire = fk > 0.02 && fe && frag && !frag.destroyed;
  for (const c2 of [bC, fC]) if (c2) c2.visible = !!showFire;
  if (showFire) {
    for (const c2 of [bC, fC]) { c2.position.set(fe.x / D, fe.y / D); c2.scale.set(sF / D); }
    if (frag.mesh && !frag.mesh.destroyed) { placeBy(bC, frag.mesh, 0); placeBy(fC, frag.mesh, 1); }
    const gl = flame.glows(t, fk, flare, 1);
    let fi = 0, bk = null;
    for (const g of gl) { if (g.back) bk = g; else if (fi < frontGlows.length) { setGlow(frontGlows[fi], g.x, g.y, g.r, g.c, g.k, g.ry); fi++; } }
    for (; fi < frontGlows.length; fi++) frontGlows[fi].visible = false;
    if (bk) setGlow(backGlow, bk.x, bk.y, bk.r, bk.c, bk.k, bk.ry); else backGlow.visible = false;
  }
  if (ownC) {
    const on = oe && t >= T.MARK - 0.02 && el < HB1;
    ownC.visible = !!on;
    if (on) { ownC.position.set(oe.x / D, oe.y / D); ownC.scale.set(sO / D); if (owner && owner.mesh && !owner.destroyed) placeBy(ownC, owner.mesh, 1); }
  }
  // his mouth: open and glowing while he draws and after the hold (it stays open), a held glow in it; both fade over the hand-back
  const mouthK = (0.4 * seg(t, T.GAPE, T.BREATHE) + 0.5 * seg(t, T.DRAW, T.HOLD)) * (1 - seg(el, HB0, HB1));
  setGlow(G.halo, M.x, M.y, 40 * kM, GLOW, 0.5 * Math.min(1, mouthK));
  const heldK = seg(t, T.HOLD - 0.05, T.HOLD + 0.2) * (1 - seg(el, HB0, HB1)) * (0.8 + 0.2 * Math.sin(t * 7));
  setGlow(G.held, M.x, M.y, 22 * kM, GLOW, 0.32 * heldK);
  const swk = bump(t, T.HOLD - 0.04, T.HOLD + 0.28);
  setGlow(G.swGlow, M.x, M.y, 50 * kM, GLOW, 0.35 * swk);
  const eyes = 0.25 * seg(t, T.BREATHE, T.DRAW) * (1 - seg(t, T.HOLD, T.HOLD + 0.1)) + 0.75 * bump(t, T.HOLD - 0.05, T.MARK + 0.5);
  if (eyes > 0.004) { const e2 = mapE(caster, art2d(ART.eye, livePose(el), 0, 1)); setGlow(G.eye, e2.x, e2.y, 16 * kM, GLOW, 0.6 * Math.min(1, eyes)); } else G.eye.visible = false;
  // the drawn spot on the fragment: a soft light at its chest while the tether holds
  const tk = tetherK(el);
  setGlow(G.coreGlow, coreE.x, coreE.y, 30 * FK * sF, C ? C[5] : GLOW, 0.4 * tk * (0.85 + 0.15 * Math.sin(t * 13)));
  // the spark's head on its way to the owner, and the owner's light as it lands
  const aimU = oe ? easeOut(seg(t, T.MARK, T.MARK + T.AIM)) : 0, aimK = oe ? (t >= T.MARK ? 1 - seg(t, T.MARK + T.AIM, T.MARK + T.AIM + 0.25) : 0) : 0;
  if (aimK > 0.01 && aimU < 1) { setGlow(G.spark, M.x + (hcE.x - M.x) * aimU, M.y + (hcE.y - M.y) * aimU, 16 * kM, C ? C[5] : GLOW, 0.5 * aimK); } else G.spark.visible = false;
  const ownerK = oe ? 0.32 * bump(t, T.MARK + T.AIM - 0.02, T.MARK + T.AIM + 0.4) : 0;
  setGlow(G.ownerGlow, hcE.x, hcE.y, 40 * kO, C ? C[5] : GLOW, ownerK);
  if (!shook && t >= T.HOLD - 0.02) { shook = true; try { oni.screenshake({ duration: 160, intensity: cfg.shake != null ? cfg.shake : 2 }); } catch (e) {} }

  if (!FX) return;
  // ── the pixels at the effects frame rate ──
  if (lastSim >= 0 && el - lastSim < STEP_MS - 2) return;
  const dt = lastSim < 0 ? 1 / FX_HZ : Math.min(0.1, (el - lastSim) / 1000); lastSim = el;
  const lap = (k, a) => { if (!PT) return; const d = realNow() - a; const e = PT[k] || (PT[k] = { sum: 0, max: 0, at: 0 }); e.sum += d; if (d > e.max) { e.max = +d.toFixed(2); e.at = Math.round(el); } };
  let a0 = realNow();
  const nSub = Math.max(1, Math.min(6, Math.round(dt * 60)));
  for (let i = 0; i < nSub; i++) simulate(t - dt + (dt * (i + 1)) / nSub, dt / nSub);
  lap("sim", a0);
  // the fragment's fire copy: back behind the mesh, front over it; at fireHz (30 by default, the runtime fire's own
  // tick rate), so it costs half the steps at 60
  if (showFire && fBack && (lastFire < 0 || el - lastFire >= FIRE_MS - 2)) {
    lastFire = el;
    a0 = realNow();
    const zero = () => 0;
    PX.clearFrame(fBack); PX.clearFrame(fFront);
    flame.drawBack(PX.painterFor(fBack), t, zero, fk, flare);
    flame.draw(PX.painterFor(fFront), t, zero, fk, flare, 1);
    for (const s2 of [...bSp, ...fSp]) { try { s2.texture.baseTexture.resource.update(); } catch (e) {} }
    span("fire", el);
    lap("fire", a0);
  }
  // the owner's frame: the rim crackles as the spark lands, then a low throb to the end (the mark)
  if (ownF && ownC.visible) {
    a0 = realNow();
    PX.clearFrame(ownF);
    const p = PX.painterFor(ownF), land = T.MARK + T.AIM, fade = 1 - seg(el, HB0, HB1);
    const pulse = bump(t, land - 0.02, land + 0.35), throb = t >= land ? (0.5 + 0.5 * Math.sin((t - land) * 9)) * fade : 0;
    if (pulse > 0 || throb > 0) SL.crackle(p, OL, ORIM, Math.max(0.85 * pulse, 0.3 * throb), t, 0, 0.4);
    SL.bodyLight(p, OL, 0.18 * pulse + 0.06 * throb);
    for (const s2 of ownSp) { try { s2.texture.baseTexture.resource.update(); } catch (e) {} }
    span("owner", el);
    lap("owner", a0);
  }

  // ── the tile layer (screen px) ──
  const items = [], plist = [];
  a0 = realNow();
  const live = placeMotes(t);
  if (live) {
    for (let k = 0; k < NM; k++) { const h = (hAt - LAGS[2] + HL * 4) % HL; tailX[k] = hX[k * HL + h]; tailY[k] = hY[k * HL + h]; }
    bucketItems(NM, mX, mY, tailX, tailY, drawMote, items);
    span("wisps", el); if (live > trace.wispMax) trace.wispMax = live;
  }
  lap("wisps", a0);
  a0 = realNow();
  const ak = airK(t);
  if (ak > 0.01 && AN > 0) {
    placeAir(t);
    for (let j = 0; j < AN; j++) {
      const s = AIRS[j], u = (((t * s.rate + s.ph) % 1) + 1) % 1, env = Math.sin(Math.PI * u) * ak;
      if (env < 0.02) continue;
      items.push({ x0: airBox[j * 4] - 1, y0: airBox[j * 4 + 1] - 1, x1: airBox[j * 4 + 2] + 1, y1: airBox[j * 4 + 3] + 1, draw: (p) => {
        const tx0 = p.ox - 1, tx1 = p.ox + p.w + 1, ty0 = p.oy - 2, ty1 = p.oy + p.h + 1;
        for (let n = 1; n <= 7; n++) {
          const q = (j * 8 + n) * 2, xa = airPts[q - 2], ya = airPts[q - 1], xb = airPts[q], yb = airPts[q + 1];
          if (Math.max(xa, xb) < tx0 || Math.min(xa, xb) > tx1 || Math.max(ya, yb) < ty0 || Math.min(ya, yb) > ty1) continue;
          const al = Math.min(1, env * (1.0 - n * 0.12));
          p.line(xa, ya, xb, yb, s.hot && n < 3 ? AIR_HI : AIR, al); p.line(xa, ya + 1, xb, yb + 1, AIR, al * 0.5);
        }
      } });
    }
    const vr = 44 * kM, mx = M.x, my = M.y;
    items.push({ x0: mx - vr, y0: my - vr * SQ - 2, x1: mx + vr, y1: my + vr * SQ + 2, draw: (p) => {
      for (const [r, sp, a, n] of [[16, 3.1, 0.7, 3], [27, -2.3, 0.55, 3], [40, 1.7, 0.45, 3]]) for (let q = 0; q < n; q++) {
        const b0 = ROT * t * sp + (q * Math.PI * 2) / n, rr2 = r * kM;
        for (let m = 0; m < 9; m++) {
          const aa = b0 + ROT * m * 0.085, x = Math.round(mx + Math.cos(aa) * rr2), y = Math.round(my + Math.sin(aa) * rr2 * SQ);
          p.put(x, y, m > 6 ? AIR_HI : AIR, Math.min(1, ak * a * 1.6) * (1 - m * 0.07)); p.put(x, y + 1, AIR, ak * a * 0.5);
        }
      }
    } });
    span("air", el);
  }
  lap("air", a0);
  // the tether: one item per segment (only the tiles it crosses), grown out from the fragment; beads while he draws
  a0 = realNow();
  if (tk > 0.01) {
    placeTether(t);
    const grow = easeOut(seg(t, T.TETHER, T.TETHER + 0.3)), nSeg = Math.max(1, Math.ceil(grow * TN)), thick = t < T.HOLD + 0.15;
    for (let i = 0; i < nSeg; i++) {
      const xa = tetX[i], ya = tetY[i], xb = tetX[i + 1], yb = tetY[i + 1], u = (i + 0.5) / TN, al = tk * (0.55 + 0.35 * Math.sin(t * 15 - u * 9));
      items.push({ x0: Math.min(xa, xb) - 2, y0: Math.min(ya, yb) - 2, x1: Math.max(xa, xb) + 2, y1: Math.max(ya, yb) + 2, draw: (p) => {
        p.line(xa, ya, xb, yb, AIR_HI, Math.min(1, al)); if (thick) p.line(xa, ya + 1, xb, yb + 1, AIR, al * 0.6);
      } });
    }
    if (t < T.HOLD + 0.1) for (let b = 0; b < 3; b++) {
      const u = ((t * 1.6 + b / 3) % 1) * grow;
      tetAt(u, bd); const x = bd[0], y = bd[1], k = tk * Math.sin(Math.PI * clamp1(u));
      items.push({ x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3, draw: (p) => { p.disc(x, y, 1.6, FH[1], k); p.add(Math.round(x), Math.round(y), GLOW, 0.4 * k); } });
    }
    span("tether", el);
  }
  lap("tether", a0);
  // the spark: mouth -> the owner's chest, a short bright line behind its head
  if (aimK > 0.01 && oe) {
    const N = 8, head = aimU, tail = Math.max(0, head - 0.35);
    for (let i = 0; i < N; i++) {
      const ua = tail + (head - tail) * (i / N), ub = tail + (head - tail) * ((i + 1) / N);
      const xa = M.x + (hcE.x - M.x) * ua, ya = M.y + (hcE.y - M.y) * ua, xb = M.x + (hcE.x - M.x) * ub, yb = M.y + (hcE.y - M.y) * ub, al = aimK * ((i + 1) / N);
      items.push({ x0: Math.min(xa, xb) - 2, y0: Math.min(ya, yb) - 2, x1: Math.max(xa, xb) + 2, y1: Math.max(ya, yb) + 2, draw: (p) => { p.line(xa, ya, xb, yb, i > N - 3 ? WHITE : AIR_HI, al); } });
    }
    span("aim", el);
  }
  // puffs: the ring drawn into his mouth at the hold
  for (const q of puffRing) plist.push({ kind: "puff", x: M.x + q.x * kM, y: M.y + q.y * kM, s: q.s * kM, age: q.age, life: q.life, f: q.f });
  if (puffRing.length && trace.ring < 0) trace.ring = Math.round(el);
  const scr = screenRectE();
  LF.clip = { x0: scr.x0 - 8, y0: scr.y0 - 8, x1: scr.x1 + 8, y1: scr.y1 + 8 };
  LF.tSec = t;
  a0 = realNow(); const nT = LF.draw(items, plist); lap("tiles", a0);
  if (PT) { PT.nItems = Math.max(PT.nItems || 0, items.length); PT.nTilesUsed = Math.max(PT.nTilesUsed || 0, nT); PT.nTiles = Math.max(PT.nTiles || 0, LF.tiles.size); }
  const ms = realNow() - r0; cost.n++; cost.sum += ms; if (ms > cost.max) { cost.max = ms; cost.maxAt = Math.round(el); }
  if (cfg.debug) { cost.hist = cost.hist || []; cost.hist.push(Math.round(ms * 10) / 10); }
}

// ── run ──
await nextFrame(); // yield 2: the prewarm + first texture uploads get their own frame (nothing is drawn yet; t0 is set below)
if (FX) {
  try {
    const s1 = screenRectE(), xs = [M0.x, FS ? FS.x : M0.x, FS ? FS.x + FS.w : M0.x, OS ? OS.x : M0.x, OS ? OS.x + OS.w : M0.x], ys = [M0.y, FS ? FS.y : M0.y, FS ? FS.y + FS.h : M0.y, OS ? OS.y : M0.y];
    const pad = 200 * KM0;
    LF.prewarm({ x0: Math.max(s1.x0, Math.min(...xs) - pad), y0: Math.max(s1.y0, Math.min(...ys) - pad), x1: Math.min(s1.x1, Math.max(...xs) + pad), y1: Math.min(s1.y1, Math.max(...ys) + pad) });
    // and the tiles the air's streak boxes will cover (the layer spans an item over its box), from the anchors as they
    // stand now: those were made mid-show before (about 20 of them on the harness page); only the tiles they really
    // touch, inside the screen, not the whole rectangle round them
    anchors(0);
    const tx0 = Math.floor((s1.x0 - 8) / TS), tx1 = Math.floor((s1.x1 + 8) / TS), ty0 = Math.floor((s1.y0 - 8) / TS), ty1 = Math.floor((s1.y1 + 8) / TS);
    for (let t = T.GAPE; t <= HB1 / 1000; t += 1 / 30) {
      const ak = airK(t);
      if (ak <= 0.01) continue;
      placeAir(t);
      for (let j = 0; j < AN; j++) {
        const s = AIRS[j], u = (((t * s.rate + s.ph) % 1) + 1) % 1;
        if (Math.sin(Math.PI * u) * ak < 0.02) continue;
        const ax = Math.max(Math.floor((airBox[j * 4] - 1) / TS), tx0), bx = Math.min(Math.floor((airBox[j * 4 + 2] + 1) / TS), tx1);
        const ay = Math.max(Math.floor((airBox[j * 4 + 1] - 1) / TS), ty0), by = Math.min(Math.floor((airBox[j * 4 + 3] + 1) / TS), ty1);
        if (bx < ax || by < ay || bx - ax > 40 || by - ay > 40) continue;
        for (let ty = ay; ty <= by; ty++) for (let tx = ax; tx <= bx; tx++) LF.tile(tx + "," + ty);
      }
    }
  } catch (e) {}
  trace.tilesMade0 = LF.made;
  // one drawing of the fire copy now (nothing shows it yet): its first, slowest pass (a cold flame: up to ~15 ms on
  // the harness) lands here and not on the show's first frame, and its textures upload with real content
  if (fBack) { try { const zero = () => 0; flame.drawBack(PX.painterFor(fBack), 0, zero, 1, 0); flame.draw(PX.painterFor(fFront), 0, zero, 1, 0, 1); for (const s2 of [...bSp, ...fSp]) { try { s2.texture.baseTexture.resource.update(); } catch (e) {} } trace.warmed = true; } catch (e) {} }
  // the first upload of every texture before the show (a burst of first uploads was WB's ~71 ms frame)
  try { const pr = canvas.app.renderer.prepare; if (pr && pr.upload && cfg.prepareMs !== 0) await Promise.race([Promise.all([frontRoot, bC, fC, ownC].filter(Boolean).map((o) => pr.upload(o))), wait(cfg.prepareMs || 200)]); } catch (e) {}
}
const tick = canvas.app.ticker;
const onTick = () => { fragBob = frag ? floatDyE(frag) : 0; ownerBob = owner ? floatDyE(owner) : 0; };
try { tick.add(onTick); onTick(); } catch (e) {}
const rig = oni.rig.play(caster, "inhale", RIG_PLAY);
t0 = performance.now();
ready();
for (const c of cfg.sfx || []) { try { oni.sfx(c.url, { volume: c.v != null ? c.v : 0.6, delay: c.at || 0, fadeAfter: c.fadeAfter || 0, fadeMs: c.fadeMs || 400 }); } catch (e) {} }
if (cfg.debug) globalThis.__wiPlan = { ctxT: (ctx.targetTokens || []).map((t) => t && [t.name, !!t.mesh, !!t.destroyed]), frag: frag ? frag.name : null, owner: owner ? owner.name : null, ownerUuid,
  D, FX_HZ, HOLD: Math.round(T.HOLD * 1000), MARK: Math.round(T.MARK * 1000), GATE: GATE_MS, TOTAL, RIG_END, HB0, HB1, rigOpts: RIG_OPTS,
  fragSil: FS ? FS.w + "x" + FS.h : null, ownerSil: OS ? OS.w + "x" + OS.h : null, nWisps: NM, nAir: AN, KM0, FK, dirX, hook: !!(SFR && SFR.suppressFragmentFire), fieldSil: !!(SFR && SFR.fieldSil) };
const rdr = canvas.app.renderer;
const onPre = () => { if (rdr.renderingToScreen === false) return; try { frame(); } catch (e) { console.warn(TAG, "frame threw", e); } };
rdr.on("prerender", onPre);
let aborted = false;
try {
  await wait(GATE_MS);
  gate();
  await wait(Math.max(0, TOTAL - GATE_MS));
  try { await Promise.race([rig.done, wait(300)]); } catch (e) {}
} catch (e) {
  aborted = true; console.warn(TAG, "show aborted", e);
} finally {
  try { rdr.off("prerender", onPre); } catch (e) {}
  try { tick.remove(onTick); } catch (e) {}
  // the fragment stays: its fire is ALWAYS handed back here (a normal end already did it at HB1; idempotent)
  handBack(elNow);
  if (LF) LF.destroy();
  for (const sp of [...(bSp || []), ...(fSp || []), ...(ownSp || [])]) { try { sp.parent && sp.parent.removeChild(sp); sp.destroy({ texture: true, baseTexture: true }); } catch (e) {} }
  for (const c2 of [bC, fC, ownC]) { if (c2) { try { c2.parent && c2.parent.removeChild(c2); c2.destroy({ children: true }); } catch (e) {} } }
  try { TEX_R.destroy(true); } catch (e) {}
  try { frontRoot.parent && frontRoot.parent.removeChild(frontRoot); frontRoot.destroy({ children: true }); } catch (e) {}
  if (cfg.debug && globalThis.__wiPlan) {
    const h = (cost.hist || []).slice().sort((a, b) => a - b);
    Object.assign(globalThis.__wiPlan, { parts: PT, trace, tilesMade: LF ? LF.made : 0, tookOver, tookAt, handedAt, ownFire, aborted,
      cost: { avg: +(cost.sum / Math.max(1, cost.n)).toFixed(3), p50: h[Math.floor(h.length * 0.5)], p95: h[Math.floor(h.length * 0.95)], max: +cost.max.toFixed(3), maxAt: cost.maxAt, n: cost.n } });
  }
  gate();
}
