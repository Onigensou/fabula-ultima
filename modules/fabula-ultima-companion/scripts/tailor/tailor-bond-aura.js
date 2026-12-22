/**
 * Tailor — the BOND AURA on the battle board (every client, display only).
 * Port of the approved mockup "Tailor · Bond aura" r1/r2 (claude.ai/artifact/14Q9EoRUeuQVn3rUXHC1r6; source
 * class-design/tailor/anim/bond.js), review rmxyr4l07 2026-12-22: all 5 moments approved with look C (seam ring + a thread at
 * the moments), all gold, ring width 65 %, flatness 29 %, line thickness 90 %, a KO'd battler's ring stays dim.
 *
 * While a Tailor and their Model are linked (the "Tailor" / "Model" effects, tailor-battle.setModel) and a battle runs on this
 * scene, both battlers stand on the same gold seam ring (GROUND layer, under every token) with one needle glint running each
 * ring in step (HIT layer, over the tokens). Layers, depth sizing and the frame loop follow monk-orbit.js.
 *
 * MOMENTS (per client, from the link state; nothing is stored):
 *   link made in battle (Tailor flag `at` < 8 s old) → both rings stitch closed + a thread hand → chest
 *   link already there when the battle starts       → the rings are simply there (fade in)
 *   new Model (old link gone, new one within 1.2 s) → the old Model's ring unravels, the new one is stitched (+ thread)
 *   Life Thread sewn / Our Bond pays (bondPulse)     → both rings ripple once + a thread waist → waist
 *   a linked battler at 0 HP                         → its ring dims to 35 %
 *   link ends (rest, leaving) / battle end           → both rings fade out
 * API: FUCompanion.api.tailorBond { sync, clearAll, pulse(tailorUuid), state(), K }
 */
import * as R from "./tailor-rules.js";
import { battleActive } from "../battle-director/battle-focus.js";

const NS = R.MOD;
const TAG = "[FU Tailor bond]";
const CHANNEL = "module.fabula-ultima-companion";
const MSG = "tailor:bondPulse";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SFX = (k) => `${FORGE}Sound/Soundboard/${k}.ogg`;

// ═════════ the approved constants (bond.js BD_TUNE + moment tunes; do not tune here, tune the mockup)
const K = {
  look: 2,                 // C · seam ring + a thread at the moments
  rad: 65, flat: 29, thick: 90, glow: 100, per: 6000, needle: 100,
  stitch: 700,             // link made / new Model: stitch round (ms)
  unravel: 650,            // new Model: unravel (ms)
  pms: 650,                // bond moment: pulse (ms)
  fade: 500,               // link ends: fade (ms); also the KO dim
  koDim: 0.35,             // "Ring stays, dim": 1 - .65
  fresh: 8000,             // a link younger than this plays the stitch-in
  grace: 1200,             // old link gone → wait this long for a new one (a Model swap) before fading
};
const TL_GOLD = "242,204,96";
const PAL = { ring: TL_GOLD, st: TL_GOLD, glow: TL_GOLD };   // "All gold"
const HB0 = 171.6;            // Zarg's frame height on the mockup stage, unscaled (as monk-orbit)
const S_M = 0.9156005526253355; // Zarg's depth size on the mockup stage

// ═════════ move-engine maths (verbatim)
const EASE = { sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2, outCubic: (t) => 1 - Math.pow(1 - t, 3) };
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const glow = (c, x, y, r, rgb, a) => { if (r <= 0) return; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
function tween(ms, ease, fn) {
  return new Promise((res) => { const t0 = performance.now(), d = Math.max(1, ms);
    const step = () => { const u = Math.min(1, (performance.now() - t0) / d); try { fn(ease(u)); } catch { /* */ } if (u >= 1) return res(); requestAnimationFrame(step); };
    step(); });
}
const REDUCED = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const OX = (a) => a.x, OY = (a) => a.y;
const hgt = (a) => a.hb * a.s, wid = (a) => a.wb * a.s;
const tlChest = (a) => ({ x: OX(a), y: OY(a) - hgt(a) * .55 });
const tlWaist = (a) => ({ x: OX(a), y: OY(a) - hgt(a) * .42 });
const tlHand = (a) => ({ x: OX(a) + a.face * wid(a) * .32, y: OY(a) - hgt(a) * .6 });
const tlCurve = (A, B, v, sag) => ({ x: lerp(A.x, B.x, v), y: lerp(A.y, B.y, v) + Math.sin(v * Math.PI) * sag });
function sfx(key, vol) { try { foundry.audio.AudioHelper.play({ src: SFX(key), volume: vol, autoplay: true, loop: false }, false); } catch { /* */ } }

// ═════════ where a battler is drawn (monk-orbit rectOf: mesh box through the 3D stage's drawnMap)
const tokOf = (t) => (t?.object ?? t) || null;
function rectOf(token) {
  const t = tokOf(token), mesh = t?.mesh, prim = canvas.primary;
  if (!mesh || mesh.destroyed || !prim) return null;
  try {
    const b = mesh.getBounds(false);
    if (!b || !(b.width > 0) || !(b.height > 0)) return null;
    let tl = prim.worldTransform.applyInverse(new PIXI.Point(b.x, b.y));
    let br = prim.worldTransform.applyInverse(new PIXI.Point(b.x + b.width, b.y + b.height));
    const dm = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMap?.(t);
    if (dm && Number.isFinite(dm.m)) { const map = (p) => ({ x: dm.bx + (p.x - dm.fx) * dm.m, y: dm.by + (p.y - dm.fy) * dm.m }); tl = map(tl); br = map(br); }
    const w = br.x - tl.x, h = br.y - tl.y;
    return { x: tl.x, y: tl.y, w, h, cx: tl.x + w / 2, feet: br.y };
  } catch { return null; }
}
const meshShown = (t) => !!(t && !t.destroyed && t.visible && t.mesh && !t.mesh.destroyed && t.mesh.visible && t.mesh.worldAlpha > 0.05);
function refreshA(Rg) {
  const Q = rectOf(Rg.token); if (!Q) return !!Rg.a;
  const s = Q.h / HB0, disp = Number(tokOf(Rg.token)?.document?.disposition ?? 1);
  Rg.a = { x: Q.cx, y: Q.feet, s, hb: HB0, wb: Q.w / s, face: disp === -1 ? 1 : -1 };
  Rg.K = s / S_M; return true;
}

// ═════════ layers (monk-orbit: one ground canvas under every token, one hit canvas over them)
const L = { ground: null, hit: null };
function makeLayer(kind) {
  const cv = document.createElement("canvas"); cv.width = 4; cv.height = 4;
  const tex = new PIXI.Texture(new PIXI.BaseTexture(cv)); const spr = new PIXI.Sprite(tex); spr.eventMode = "none"; spr.name = `FUTailorBond.${kind}`;
  return { kind, cv, c: cv.getContext("2d"), tex, spr, box: { x: 0, y: 0, res: 1 } };
}
function mountLayers() {
  if (L.ground && !L.ground.spr.destroyed && L.ground.spr.parent) return;
  unmountLayers();
  L.ground = makeLayer("ground"); L.hit = makeLayer("hit");
  canvas.primary?.addChild(L.ground.spr);
  canvas.stage.sortableChildren = true; L.hit.spr.zIndex = 95003; canvas.stage.addChild(L.hit.spr);
}
function unmountLayers() {
  for (const k of ["ground", "hit"]) { const l = L[k]; if (!l) continue; try { l.spr.parent?.removeChild(l.spr); l.spr.destroy({ texture: true, baseTexture: true }); } catch { /* */ } L[k] = null; }
}
function underTokens(spr) {
  const primary = canvas?.primary; if (!primary || !spr.parent) return;
  const kids = primary.children, first = kids.findIndex((c) => typeof c?.name === "string" && c.name.startsWith("Token."));
  const want = first < 0 ? kids.length - 1 : Math.max(0, first - 1), cur = kids.indexOf(spr);
  if (cur >= 0 && cur !== want) { try { primary.setChildIndex(spr, Math.min(want, kids.length - 1)); } catch { /* */ } }
}
function viewBox() {
  const r = canvas.app.renderer, wt = canvas.stage.worldTransform, z = canvas.stage.scale?.x || 1;
  const tl = wt.applyInverse(new PIXI.Point(0, 0)), br = wt.applyInverse(new PIXI.Point(r.screen.width, r.screen.height));
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, res: Math.min(2, z * (r.resolution || 1)) };
}
function beginLayer(l, B) {
  const pw = Math.max(4, Math.ceil(B.w * B.res)), ph = Math.max(4, Math.ceil(B.h * B.res));
  if (l.cv.width !== pw || l.cv.height !== ph) { l.cv.width = pw; l.cv.height = ph; const old = l.tex; l.tex = new PIXI.Texture(new PIXI.BaseTexture(l.cv)); l.spr.texture = l.tex; try { old.destroy(true); } catch { /* */ } }
  const c = l.c; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, pw, ph);
  c.setTransform(B.res, 0, 0, B.res, -B.x * B.res, -B.y * B.res); c.globalCompositeOperation = "lighter";
  l.box = B; return c;
}
function endLayer(l) { const B = l.box; l.spr.position.set(B.x, B.y); l.spr.scale.set(1 / B.res); try { l.tex.baseTexture.update(); } catch { /* */ } }

// ═════════ particles (mockup addP / frame loop)
const PARTS = { ground: [], hit: [] };
function addP(layer, p) { PARTS[layer].push(Object.assign({ t: 0, life: 1000, vx: 0, vy: 0 }, p)); return p; }
function stepParts(layer, c, dt) {
  const arr = PARTS[layer];
  for (let i = arr.length - 1; i >= 0; i--) { const p = arr[i]; p.t += dt;
    if (p.t >= p.life || p.dead) { arr.splice(i, 1); continue; }
    if (p.update) p.update(p, dt); else { p.x += p.vx * dt; p.y += p.vy * dt; }
    c.save(); c.globalCompositeOperation = p.comp || "lighter"; try { p.draw(c, p, p.t / p.life); } catch { /* */ } c.restore(); }
}
// common.js ring (r0 / r1 already in board px here)
function ring(pt, { rgb, r0, r1, ms, sy, w, s }) {
  addP("ground", { x: pt.x, y: pt.y, life: ms, draw: (c, p, t) => { const r = lerp(r0, r1, EASE.outCubic(t)); c.strokeStyle = `rgba(${rgb},${1 - t})`; c.lineWidth = w * (1 - t * .6) * s; c.beginPath(); c.ellipse(p.x, p.y, r, r * sy, 0, 0, 7); c.stroke(); } });
}
// tailor.js tlThread (raw mockup px × k)
function tlThread(A, B, { life = 1200, grow = 260, rgb = TL_GOLD, w = 2.2, sag = -40, rest = 1, wobble = 3, k = 1 } = {}) {
  addP("hit", { x: A.x, y: A.y, life, draw: (c, p, u) => { const ms = u * life, g = Math.min(1, ms / grow), al = Math.min(1, (life - ms) / 260) * (ms < life * .6 ? 1 : lerp(1, rest, (ms - life * .6) / (life * .4)));
    c.strokeStyle = `rgba(${rgb},${.95 * al})`; c.lineWidth = w * k; c.beginPath(); const n = 24;
    for (let i = 0; i <= n * g; i++) { const v = i / n, q = tlCurve(A, B, v, sag * k); i ? c.lineTo(q.x, q.y + Math.sin(v * 18 + ms / 60) * wobble * k * (1 - g * .7)) : c.moveTo(q.x, q.y); } c.stroke();
    c.strokeStyle = `rgba(255,255,255,${.35 * al})`; c.lineWidth = w * k * .4; c.stroke(); } });
}

// ═════════ state: one entry per Tailor token on this scene with a linked Model token here
//   P = { tailor: tokenId, modelUuid, rings: [Rt, Rm], pulse: [], q, lostAt }
//   ring Rg = { token, a, K, al, open, loose, dim, vis }
const PAIRS = new Map();
let T = 0;                 // the shared clock: both rings and both needles move in step
let _hidden = false;
const bdGeo = (a) => { const rx = (wid(a) * .5 + 18 * a.s) * K.rad / 100; return { cx: OX(a), cy: OY(a) - 2 * a.s, rx, ry: rx * K.flat / 100, w: 2.2 * a.s * K.thick / 100 }; };
const bdAng = () => T / K.per * Math.PI * 2;
const newRing = (token, open = 1) => { const Rg = { token, a: null, K: 1, al: 1, open, loose: 0, dim: 1, vis: 0 }; refreshA(Rg); return Rg; };
const pairPulse = (P) => P.pulse.reduce((m, q) => Math.max(m, q.k), 0);

function drawGround(c, P) {
  const gk = K.glow / 100, ang = bdAng(), pu = pairPulse(P);
  for (const Rg of P.rings) { const al = Rg.al * Rg.dim * Rg.vis; if (al <= 0.001 || !Rg.a) continue; const a = Rg.a, G = bdGeo(a);
    if (gk > 0) { c.save(); c.globalCompositeOperation = "lighter"; c.translate(G.cx, G.cy); c.scale(1, G.ry / G.rx); glow(c, 0, 0, G.rx * 1.05 * (1 + .12 * pu), PAL.glow, .16 * gk * al * (1 + pu)); c.restore(); }
    const a0 = Math.PI * .5, a1 = a0 + Math.PI * 2 * Rg.open;
    c.save(); c.globalCompositeOperation = "source-over";
    c.strokeStyle = `rgba(40,20,10,${.28 * al})`; c.lineWidth = G.w * 2.2; c.beginPath(); c.ellipse(G.cx, G.cy + 1.5 * a.s, G.rx, G.ry, 0, a0, a1); c.stroke();
    c.strokeStyle = `rgba(${PAL.ring},${.7 * al})`; c.lineWidth = G.w * .7; c.beginPath(); c.ellipse(G.cx, G.cy, G.rx, G.ry, 0, a0, a1); c.stroke();
    c.setLineDash([9 * a.s, 7 * a.s]); c.lineDashOffset = -ang * G.rx; c.lineCap = "round";
    c.strokeStyle = `rgba(${PAL.st},${.95 * al * Math.min(1, .8 + pu)})`; c.lineWidth = G.w * (1 + .5 * pu); c.beginPath(); c.ellipse(G.cx, G.cy, G.rx, G.ry, 0, a0, a1); c.stroke();
    c.restore(); }
}
function drawTop(c, P) {
  const nk = K.needle / 100, ang = bdAng();
  for (const Rg of P.rings) { const al = Rg.al * Rg.dim * Rg.vis; if (al <= 0.001 || !Rg.a) continue; const a = Rg.a, G = bdGeo(a);
    if (nk > 0 && Rg.open >= 1) { const an = ang * 1.6 + Math.PI * .5, x = G.cx + Math.cos(an) * G.rx, y = G.cy + Math.sin(an) * G.ry;
      if (Math.sin(an) > -0.15) { const s = a.s * nk, kk = .75 + .25 * Math.sin(T / 160);
        glow(c, x, y, 12 * s, TL_GOLD, .55 * al * kk); c.strokeStyle = `rgba(255,250,230,${.9 * al * kk})`; c.lineWidth = 1.4 * s;
        c.beginPath(); c.moveTo(x - 6 * s, y); c.lineTo(x + 6 * s, y); c.moveTo(x, y - 6 * s); c.lineTo(x, y + 6 * s); c.stroke(); } }
    if (Rg.loose > 0 && Rg.loose < 1 && !REDUCED() && Math.random() < .5) { const an = Math.PI * .5 + Math.PI * 2 * Rg.open, x = G.cx + Math.cos(an) * G.rx, y = G.cy + Math.sin(an) * G.ry, sx = rnd(-1, 1) * 14 * a.s, s = a.s;
      addP("hit", { x, y, life: 600, draw: (cc, p, u) => { cc.strokeStyle = `rgba(${PAL.st},${.8 * (1 - u)})`; cc.lineWidth = 1.6 * s; cc.beginPath(); cc.moveTo(p.x, p.y + u * 18 * s);
        cc.quadraticCurveTo(p.x + sx * .5, p.y + u * 26 * s, p.x + sx, p.y + u * 34 * s); cc.stroke(); } }); }
  }
}

// ═════════ the moments (bond.js bdStitchIn / bdUnravel / bdPulse / bdEnd)
async function stitchIn(rings, ms) {
  rings.forEach((Rg) => { Rg.open = 0; Rg.al = 1; Rg.vis = 1; }); sfx("Twine", .3);
  const lead = (Rg) => { if (!Rg.a) return null; const G = bdGeo(Rg.a), an = Math.PI * .5 + Math.PI * 2 * Rg.open; return { x: G.cx + Math.cos(an) * G.rx, y: G.cy + Math.sin(an) * G.ry }; };
  rings.forEach((Rg) => addP("hit", { x: 0, y: 0, life: ms + 60, draw: (c) => { const q = lead(Rg); if (!q) return; const s = Rg.a.s; glow(c, q.x, q.y, 14 * s, TL_GOLD, .8); c.fillStyle = "rgba(255,250,230,1)"; c.beginPath(); c.arc(q.x, q.y, 2.4 * s, 0, 7); c.fill(); } }));
  await tween(ms, EASE.sine, (u) => { rings.forEach((Rg) => { Rg.open = u; }); });
  rings.forEach((Rg) => { if (!Rg.a) return; const G = bdGeo(Rg.a); ring({ x: G.cx, y: G.cy }, { rgb: PAL.st, r0: G.rx * .9, r1: G.rx * 1.25, ms: 420, sy: G.ry / G.rx, w: 2.6, s: Rg.a.s }); });
  sfx("Bell3", .3);
}
async function unravel(Rg, ms) { sfx("Wind2", .16); Rg.loose = .01; await tween(ms, EASE.sine, (u) => { Rg.open = 1 - u; Rg.loose = Math.max(.01, u); Rg.al = 1 - u * .3; }); Rg.al = 0; Rg.loose = 0; }
async function pulse(P, ms) { const q = { k: 0 }; P.pulse.push(q);
  for (const Rg of P.rings) { if (!Rg.a) continue; const G = bdGeo(Rg.a); ring({ x: G.cx, y: G.cy }, { rgb: PAL.st, r0: G.rx, r1: G.rx * 1.45, ms, sy: G.ry / G.rx, w: 3, s: Rg.a.s }); }
  const [A, B] = P.rings; if (A?.a && B?.a) tlThread(tlWaist(A.a), tlWaist(B.a), { life: ms + 500, grow: 200, sag: -30, rest: 0, k: A.K });
  sfx("Saint1", .14);
  await tween(ms, EASE.sine, (u) => { q.k = Math.sin(u * Math.PI); }); P.pulse.splice(P.pulse.indexOf(q), 1); }
async function fadeOut(P, ms = K.fade) { const al0 = P.rings.map((Rg) => Rg.al); await tween(ms, EASE.sine, (u) => { P.rings.forEach((Rg, i) => { Rg.al = al0[i] * (1 - u); }); }); P.dead = true; }
const linkThread = (P, model) => { const t = P.rings[0]; if (t?.a && model?.a) tlThread(tlHand(t.a), tlChest(model.a), { life: K.stitch + 700, grow: 240, sag: -40, rest: 0, k: t.K }); };
function queue(P, fn) { P.q = P.q.then(fn).catch((e) => console.warn(TAG, e)); return P.q; }

// ═════════ who is linked here
function tokenHere(actor) { return (actor?.getActiveTokens?.(false, false) ?? []).find((t) => t?.scene?.id === canvas.scene?.id && !t.destroyed) ?? null; }
function scan() {
  const out = new Map();
  if (!battleActive()) return out;
  for (const t of canvas.tokens?.placeables ?? []) {
    const actor = t?.actor; if (!actor || t.destroyed || !R.isTailor(actor)) continue;
    const m = R.modelOf(actor); const mt = m ? tokenHere(m) : null;
    if (mt) out.set(t.id, { tailorTok: t, modelTok: mt, modelUuid: m.uuid, at: Number(actor.flags?.[NS]?.tailor?.at) || 0 });
  }
  return out;
}
function sync() {
  if (!canvas?.ready || !canvas.tokens) return;
  const now = scan(), t0 = Date.now();
  for (const [id, L2] of now) {
    let P = PAIRS.get(id);
    const fresh = t0 - L2.at < K.fresh;
    if (!P || P.dead || P.ending) {   // a new pair: stitch it in when just made, else it is simply there
      P = { tailor: id, modelUuid: L2.modelUuid, rings: [newRing(L2.tailorTok, fresh ? 0 : 1), newRing(L2.modelTok, fresh ? 0 : 1)], pulse: [], q: Promise.resolve(), lostAt: 0 };
      PAIRS.set(id, P);
      if (fresh) { const P2 = P; queue(P, async () => { linkThread(P2, P2.rings[1]); await stitchIn(P2.rings, K.stitch); }); }
      continue;
    }
    P.lostAt = 0;
    if (P.modelUuid !== L2.modelUuid) {   // a new Model: the old ring unravels, the new one is stitched
      const old = P.rings[1], nr = newRing(L2.modelTok, 0); nr.vis = 1; P.modelUuid = L2.modelUuid;
      queue(P, async () => { if (old) { await unravel(old, K.unravel); } P.rings = [P.rings[0], nr]; linkThread(P, nr); await stitchIn([nr], K.stitch); });
    }
  }
  for (const [id, P] of PAIRS) {
    if (now.has(id) || P.ending) continue;
    const tk = canvas.tokens?.get(id);
    if (tk && battleActive() && !P.lostAt) { P.lostAt = t0; setTimeout(() => { try { sync(); } catch { /* */ } }, K.grace + 50); continue; }   // maybe a Model swap: wait
    if (tk && battleActive() && t0 - P.lostAt < K.grace) continue;
    P.ending = true; queue(P, () => fadeOut(P));
  }
  if (PAIRS.size) { mountLayers(); startTick(); }
}

// ═════════ the frame
let _tick = null, _last = 0;
function startTick() { if (_tick) return; _last = performance.now(); _tick = () => frame(); canvas.app.ticker.add(_tick, null, PIXI.UPDATE_PRIORITY.LOW); }
function stopTick() { if (!_tick) return; try { canvas.app.ticker.remove(_tick); } catch { /* */ } _tick = null; }
function frame() {
  const now = performance.now(), dt = Math.min(50, now - _last); _last = now; T += dt;
  for (const [id, P] of PAIRS) if (P.dead) PAIRS.delete(id);
  if (!PAIRS.size && !PARTS.hit.length && !PARTS.ground.length) { stopTick(); unmountLayers(); return; }
  mountLayers(); underTokens(L.ground.spr);
  for (const P of PAIRS.values()) for (const Rg of P.rings) {
    const t = tokOf(Rg.token);
    if (t && !t.destroyed) refreshA(Rg);
    const show = !_hidden && (t && !t.destroyed ? meshShown(t) : false);
    Rg.vis = Math.max(0, Math.min(1, Rg.vis + (show ? 1 : -1) * dt / 260));
    const ko = Number(t?.actor?.system?.props?.current_hp ?? 1) <= 0;
    Rg.dim = Math.max(K.koDim, Math.min(1, Rg.dim + (ko ? -1 : 1) * dt / K.fade * (1 - K.koDim)));
  }
  const B = viewBox();
  const cg = beginLayer(L.ground, B);
  for (const P of PAIRS.values()) { cg.save(); try { drawGround(cg, P); } catch (e) { console.warn(TAG, e); } cg.restore(); }
  stepParts("ground", cg, dt); endLayer(L.ground);
  const ch = beginLayer(L.hit, B);
  for (const P of PAIRS.values()) { ch.save(); try { drawTop(ch, P); } catch (e) { console.warn(TAG, e); } ch.restore(); }
  stepParts("hit", ch, dt); endLayer(L.hit);
}
function clearAll() { PAIRS.clear(); PARTS.hit.length = 0; PARTS.ground.length = 0; stopTick(); unmountLayers(); }

// ═════════ the bond moment: local + every other client
function pulseLocal(tailorUuid) {
  for (const P of PAIRS.values()) {
    const a = tokOf(P.rings[0]?.token)?.actor;
    if (a && (a.uuid === tailorUuid || a.id === String(tailorUuid).split(".").pop()) && !P.ending) { queue(P, () => pulse(P, K.pms)); }
  }
}
/** A Life Thread was sewn or Our Bond paid: both rings ripple once, on every client. Call from the client that ran the effect. */
export function bondPulse(tailorUuid) {
  try { game.socket?.emit(CHANNEL, { type: MSG, payload: { tailorUuid } }); } catch { /* */ }
  pulseLocal(tailorUuid);
}

let _installed = false;
/** Install once (every client). */
export function installTailorBond() {
  if (_installed) return; _installed = true;
  const soon = foundry.utils.debounce(() => { try { sync(); } catch (e) { console.warn(TAG, "sync threw", e); } }, 120);
  for (const h of ["createActiveEffect", "deleteActiveEffect", "createToken", "deleteToken", "fuBattleFocusChanged", "fuTailorModel"]) Hooks.on(h, soon);
  Hooks.on("updateActor", (actor, change) => { if (foundry.utils.hasProperty(change, `flags.${NS}.tailor`) || foundry.utils.hasProperty(change, `flags.${NS}.-=tailor`)) soon(); });
  Hooks.on("canvasReady", () => { clearAll(); soon(); });
  Hooks.on("canvasTearDown", () => clearAll());
  Hooks.on("fuBattleMarksHidden", (hidden) => { _hidden = !!hidden; });
  game.socket?.on(CHANNEL, (msg) => { if (msg?.type === MSG) pulseLocal(msg.payload?.tailorUuid); });
  if (canvas?.ready) soon();
  globalThis.FUCompanion = globalThis.FUCompanion ?? {}; globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.tailorBond = {
    sync, clearAll, K, pulse: bondPulse,
    state: () => [...PAIRS.entries()].map(([id, P]) => ({ tailor: id, model: P.modelUuid, ending: !!P.ending, pulse: +(P.pulse.reduce((m, q) => Math.max(m, q.k), 0)).toFixed(2),
      rings: P.rings.map((Rg) => ({ tok: tokOf(Rg.token)?.name, open: +Rg.open.toFixed(2), al: +Rg.al.toFixed(2), dim: +Rg.dim.toFixed(2), vis: +Rg.vis.toFixed(2), a: Rg.a && { x: Math.round(Rg.a.x), y: Math.round(Rg.a.y), s: +Rg.a.s.toFixed(3), w: Math.round(wid(Rg.a)) } })) })),
    parts: () => ({ hit: PARTS.hit.length, ground: PARTS.ground.length }),
  };
  console.log(TAG, "installed");
}
