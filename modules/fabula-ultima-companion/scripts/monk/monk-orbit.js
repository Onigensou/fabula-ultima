/**
 * Monk — the Soul Bead ORBIT on the battle board (every client, display only).
 * Port of the approved mockup "Monk Soul Bead orbit" r1 (claude.ai/artifact/GNUtzcKPpKset8Q6x1yjHv, page 1; source
 * class-design/dark-low-classes/orbit/orbit.js + anim/monk.js mkBead + move-engine shared helpers), approved 2026-12-22 with
 * every tuning at its default: Resolve look A (comet trail), Core plain glow, no Core trail.
 *
 * One ring of beads circles each Monk's waist while flags.<NS>.monkBeads.active: Core white-gold, Resolve blue and stronger.
 * Layers as on the mockup stage: the far half on the GROUND layer (canvas.primary, just below the first Token = under every
 * battler), the near half and the "hit" particles on the HIT layer (canvas.stage above the tokens). Each layer is a 2D canvas
 * drawn with the mockup's own code ("lighter" inside the layer), uploaded as a texture every frame.
 *
 * MOMENTS (per client, from the state diff; the store's log says why beads left):
 *   battle start → the string forms (Core beads condense one by one)     beads spent → they brighten and fly (Core first)
 *   +Resolve at turn start → blue beads pop in; a new pair → the thread  Resolve = limit → the Crystal Clear aura
 *   Beaded Weapon → every bead spirals into the weapon (the waist stays bare)   battle end / KO / token gone → fades out
 *
 * MOCKUP SPACE → BOARD: the mockup works in px on its 1682 x 788 stage, where Zarg's frame is HB0 tall unscaled and stands at
 * depth S_M. Here a = { x: feet x, y: feet y, s, hb, wb } with s = drawn frame height / HB0, so every "n * a.s" length and every
 * wid / hgt fraction lands on the body as on the mockup; raw mockup px (no a.s) are multiplied by K = s / S_M.
 */
import { viewOf, stateOf, isMonk } from "./monk-store.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Monk orbit]";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SFX = (k) => `${FORGE}Sound/Soundboard/${k}.ogg`;

// ═════════ the approved constants (orbit.js OB_TUNE defaults + the moment tunes; do not tune here, tune the mockup)
const OB = {
  size: 100, rglow: 100, orad: 100, tilt: 30, oh: 46, per: 3200, bob: 4,   // bead size %, Resolve glow %, orbit width %, flatness %, height %, lap ms, bob px
  rlook: 0, clook: 0, ctrail: 0,                                           // A · comet trail, plain glow, no Core trail
  stagger: 180,                                                            // battle start: between beads (ms)
  fly: 520,                                                                // beads released: flight (ms)
  link: 900,                                                               // a new pair: thread shown (ms)
  aura: 600,                                                               // Crystal Clear: aura fade in (ms)
  spiral: 720,                                                             // Beaded Weapon: spiral in (ms)
  endMs: 400,                                                              // obEnd fade
};
const HB0 = 171.6;            // Zarg's frame height on the mockup stage, unscaled (ACT.zarg.hb)
const S_M = 0.9156005526253355; // Zarg's depth size on the mockup stage (ACT.zarg.s)
const MK_CORE = "255,230,160", MK_RES = "125,195,255", MK_WHITE = "255,252,236";

// ═════════ move-engine shared/core.js + fx-core.js (verbatim maths)
const EASE = { lin: (t) => t, out: (t) => 1 - (1 - t) * (1 - t), in: (t) => t * t, sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outCubic: (t) => 1 - Math.pow(1 - t, 3), outBack: (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); } };
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const glow = (c, x, y, r, rgb, a) => { if (r <= 0) return; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
function mkBead(c, x, y, r, rgb, al) { if (al <= 0) return; glow(c, x, y, r * 3.2, rgb, .3 * al); glow(c, x, y, r * 1.5, rgb, .9 * al); glow(c, x, y, r * .62, MK_WHITE, Math.min(1, al)); }
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms || 0)));
function tween(ms, ease, fn) {
  return new Promise((res) => { const t0 = performance.now(), d = Math.max(1, ms);
    const step = () => { const u = Math.min(1, (performance.now() - t0) / d); try { fn(ease(u)); } catch { /* */ } if (u >= 1) return res(); requestAnimationFrame(step); };
    step(); });
}
const OX = (a) => a.x + a.dx, OY = (a) => a.y + a.dy;
const hgt = (a) => a.hb * a.s, wid = (a) => a.wb * a.s;
const face = (a) => a.face;
const hand = (a) => ({ x: OX(a) + face(a) * wid(a) * .34, y: OY(a) - (a.lift || 0) - hgt(a) * .52 });
const weaponTip = (a) => ({ x: OX(a) + face(a) * wid(a) * .46, y: OY(a) - (a.lift || 0) - hgt(a) * .66 });
const nP = (n) => (REDUCED() ? 0 : Math.max(0, Math.round(n)));
const REDUCED = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

// ═════════ where a battler is drawn (primary space) — slayer-fx rectOf: the mesh box mapped through the 3D stage's drawnMap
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
    return { x: tl.x, y: tl.y, w, h, cx: tl.x + w / 2, cy: tl.y + h / 2, feet: br.y };
  } catch { return null; }
}
const meshShown = (t) => !!(t && !t.destroyed && t.visible && t.mesh && !t.mesh.destroyed && t.mesh.visible && t.mesh.worldAlpha > 0.05);
const center = (tok) => { const R = rectOf(tok); return R ? { x: R.cx, y: R.feet - R.h * .5 } : null; };

// ═════════ sound (each client plays its own; the client's interface volume applies)
function sfx(key, vol) {
  try { foundry.audio.AudioHelper.play({ src: SFX(key), volume: vol, autoplay: true, loop: false }, false); } catch { /* */ }
}

// ═════════ the layers: one ground canvas (under every token) + one hit canvas (over every token), scene-wide
// Each frame: clear, draw every orbit + particle in mockup order (ground first, then hit), upload. Drawn at the board's
// on-screen resolution over the visible part of the scene, so the canvases stay screen-sized.
const L = { ground: null, hit: null };
function makeLayer(kind) {
  const cv = document.createElement("canvas"); cv.width = 4; cv.height = 4;
  const tex = new PIXI.Texture(new PIXI.BaseTexture(cv)); const spr = new PIXI.Sprite(tex); spr.eventMode = "none"; spr.name = `FUMonkOrbit.${kind}`;
  return { kind, cv, c: cv.getContext("2d"), tex, spr, box: { x: 0, y: 0, res: 1 } };
}
function mountLayers() {
  if (L.ground && !L.ground.spr.destroyed && L.ground.spr.parent) return;
  unmountLayers();
  L.ground = makeLayer("ground"); L.hit = makeLayer("hit");
  canvas.primary?.addChild(L.ground.spr);
  canvas.stage.sortableChildren = true; L.hit.spr.zIndex = 95004; canvas.stage.addChild(L.hit.spr);
}
function unmountLayers() {
  for (const k of ["ground", "hit"]) { const l = L[k]; if (!l) continue; try { l.spr.parent?.removeChild(l.spr); l.spr.destroy({ texture: true, baseTexture: true }); } catch { /* */ } L[k] = null; }
}
// the ground sprite sits just below the first Token in canvas.primary (oni-helpers underTokens / the live board's dim slot)
function underTokens(spr) {
  const primary = canvas?.primary; if (!primary || !spr.parent) return;
  const kids = primary.children, first = kids.findIndex((c) => typeof c?.name === "string" && c.name.startsWith("Token."));
  const want = first < 0 ? kids.length - 1 : Math.max(0, first - 1), cur = kids.indexOf(spr);
  if (cur >= 0 && cur !== want) { try { primary.setChildIndex(spr, Math.min(want, kids.length - 1)); } catch { /* */ } }
}
// the visible scene rect in primary/world coords, and the pixel ratio to draw at
function viewBox() {
  const r = canvas.app.renderer, wt = canvas.stage.worldTransform, z = canvas.stage.scale?.x || 1;
  const W = r.screen.width, H = r.screen.height;
  const tl = wt.applyInverse(new PIXI.Point(0, 0)), br = wt.applyInverse(new PIXI.Point(W, H));
  const res = Math.min(2, z * (r.resolution || 1));
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, res };
}
function beginLayer(l, B) {
  const pw = Math.max(4, Math.ceil(B.w * B.res)), ph = Math.max(4, Math.ceil(B.h * B.res));
  if (l.cv.width !== pw || l.cv.height !== ph) { l.cv.width = pw; l.cv.height = ph; const old = l.tex; l.tex = new PIXI.Texture(new PIXI.BaseTexture(l.cv)); l.spr.texture = l.tex; try { old.destroy(true); } catch { /* */ } }
  const c = l.c; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, pw, ph);
  c.setTransform(B.res, 0, 0, B.res, -B.x * B.res, -B.y * B.res); c.globalCompositeOperation = "lighter";
  l.box = B; return c;
}
function endLayer(l) { const B = l.box; l.spr.position.set(B.x, B.y); l.spr.scale.set(1 / B.res); try { l.tex.baseTexture.update(); } catch { /* */ } }

// ═════════ particles (the mockup engine's addP / frame loop, per layer)
const PARTS = { ground: [], hit: [] };
function addP(layer, p) { PARTS[layer].push(Object.assign({ t: 0, life: 1000, vx: 0, vy: 0, g: 0, drag: 1 }, p)); }
function stepParts(layer, c, dt) {
  const arr = PARTS[layer];
  for (let i = arr.length - 1; i >= 0; i--) { const p = arr[i]; p.t += dt;
    if (p.t >= p.life || p.dead) { arr.splice(i, 1); try { p.onDie && p.onDie(p); } catch { /* */ } continue; }
    if (p.update) p.update(p, dt); else { p.vy += p.g * dt; p.vx *= Math.pow(p.drag, dt / 16); p.vy *= Math.pow(p.drag, dt / 16); p.x += p.vx * dt; p.y += p.vy * dt; }
    c.save(); c.globalCompositeOperation = p.comp || "lighter"; try { p.draw(c, p, p.t / p.life); } catch { /* */ } c.restore(); }
}
// fx-core shards / common ring / common twinkles (raw mockup px × K)
function shards(layer, pt, rgb, n, spread, K) { for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), sp = rnd(.15, spread) * K;
  addP(layer, { x: pt.x, y: pt.y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - .2 * K, g: .0012 * K, drag: .985, life: rnd(600, 1000), rot: rnd(0, 6), vr: rnd(-.02, .02), s: rnd(5, 11) * K,
    draw: (c, p, t) => { p.rot += p.vr * 16; c.translate(p.x, p.y); c.rotate(p.rot); c.globalAlpha = 1 - t; c.fillStyle = `rgba(${rgb},1)`; c.beginPath(); c.moveTo(0, -p.s); c.lineTo(p.s * .6, 0); c.lineTo(0, p.s * .9); c.lineTo(-p.s * .5, 0); c.fill(); } }); } }
function ring(pt, { rgb, r0, r1, ms, sy, w, layer, s, K }) {
  // mockup: r = lerp(r0, r1, e) * s, r0 raw px, r1 = G.rx * 1.3 (already body-sized), s = Zarg's S_M → board = K × that
  addP(layer, { x: pt.x, y: pt.y, life: ms, draw: (c, p, t) => { const r = lerp(r0 * K, r1, EASE.outCubic(t)) * S_M; c.strokeStyle = `rgba(${rgb},${1 - t})`; c.lineWidth = w * (1 - t * .6) * s; c.beginPath(); c.ellipse(p.x, p.y, r, r * sy, 0, 0, 7); c.stroke(); } });
}
function twinkles(pt, { n, r, rgb, layer, K }) { for (let i = 0; i < n; i++) addP(layer, { x: pt.x + rnd(-r, r), y: pt.y + rnd(-r, r) * .8, life: rnd(500, 900), s: rnd(5, 11) * K,
  draw: (c, p, t) => { const k = Math.sin(t * Math.PI) * p.s; glow(c, p.x, p.y, k * 2.5, rgb, .7); c.fillStyle = "#fff"; c.beginPath(); c.moveTo(p.x, p.y - k * 1.6); c.lineTo(p.x + k * .3, p.y); c.lineTo(p.x, p.y + k * 1.6); c.lineTo(p.x - k * .3, p.y); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(p.x - k * 1.6, p.y); c.lineTo(p.x, p.y + k * .3); c.lineTo(p.x + k * 1.6, p.y); c.lineTo(p.x, p.y - k * .3); c.closePath(); c.fill(); } }); }

// ═════════ screen flash (mockup flash(): the stage's #flash wash) and flashActor (drop-shadow + brightness on the battler)
function screenFlash(color, peak, inMs, outMs) {
  const view = canvas?.app?.view; if (!view) return Promise.resolve();
  const el = document.createElement("div"), r = view.getBoundingClientRect();
  el.style.cssText = `position:fixed;pointer-events:none;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:${color};opacity:0;z-index:75`;
  document.body.appendChild(el);
  return tween(inMs, EASE.lin, (t) => { el.style.opacity = String(peak * t); }).then(() => tween(outMs, EASE.out, (t) => { el.style.opacity = String(peak * (1 - t)); })).finally(() => el.remove());
}
function hexNum(css) { const m = /^#?([0-9a-f]{6})$/i.exec(String(css).trim()); return m ? parseInt(m[1], 16) : 0xffffff; }
// mockup: filter = drop-shadow(0 0 14(1-t)px color) brightness(1 + 1.3(1-t)), EASE.out over ms. Board: the battler mesh gets a
// brightness matrix; a solid-colour blurred copy of its current frame sits just behind it (= the drop shadow).
function flashActor(token, color, ms) {
  const t = tokOf(token), mesh = t?.mesh; if (!mesh || mesh.destroyed || !canvas.primary) return Promise.resolve();
  const cm = new PIXI.ColorMatrixFilter(), col = hexNum(color);
  const sh = new PIXI.Sprite(mesh.texture); sh.eventMode = "none";
  const solid = new PIXI.ColorMatrixFilter(); const cr = ((col >> 16) & 255) / 255, cg = ((col >> 8) & 255) / 255, cb = (col & 255) / 255;
  solid.matrix = [0, 0, 0, 0, cr, 0, 0, 0, 0, cg, 0, 0, 0, 0, cb, 0, 0, 0, 1, 0];
  const blur = new PIXI.BlurFilter(0, 4); sh.filters = [solid, blur];
  mesh.filters = [...(mesh.filters ?? []), cm];
  canvas.primary.addChild(sh);
  const follow = () => { if (sh.destroyed || mesh.destroyed) return; sh.texture = mesh.texture; sh.anchor.copyFrom(mesh.anchor); sh.position.copyFrom(mesh.position); sh.scale.copyFrom(mesh.scale); sh.rotation = mesh.rotation;
    sh.elevation = mesh.elevation; sh.sortLayer = mesh.sortLayer; sh.sort = mesh.sort; sh.zIndex = (mesh.zIndex ?? 0) - 0.002; canvas.primary.sortDirty = true; };
  return tween(ms, EASE.out, (u) => { follow(); const k = 1 - u; cm.brightness(1 + 1.3 * k, false); blur.blur = 14 * k * (canvas.stage.scale?.x || 1) / 2; sh.alpha = k > 0.01 ? 1 : 0; })
    .finally(() => { try { mesh.filters = (mesh.filters ?? []).filter((f) => f !== cm); if (!mesh.filters.length) mesh.filters = null; } catch { /* */ } try { sh.parent?.removeChild(sh); sh.destroy(); } catch { /* */ } });
}

// ═════════ one orbit per Monk token (orbit.js obMake / obGeo / obPosAt / obResolve / obCore / obDraw)
const ORBITS = new Map();   // token id → O
let _hidden = false;
const obEaseAng = (a, b, k) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; };
function actorOf(O) { const t = tokOf(O.token); return t?.actor ?? null; }
function refreshA(O) {
  const R = rectOf(O.token); if (!R) return !!O.a;
  const s = R.h / HB0, disp = Number(tokOf(O.token)?.document?.disposition ?? 1);
  O.a = { x: R.cx, y: R.feet, dx: 0, dy: 0, lift: 0, s, hb: HB0, wb: R.w / s, face: disp === -1 ? 1 : -1 };
  O.K = s / S_M; return true;
}
function makeOrbit(token, view) {
  const O = { token, beads: [], t: 0, dt: 16, crystal: 0, pair: null, dead: false, a: null, K: 1, vis: 1, view: null, q: Promise.resolve(), lim: view.limit };
  refreshA(O);
  return O;
}
function obLayout(O, snap = false) { const n = O.beads.length; O.beads.forEach((b, i) => { b.to = i * Math.PI * 2 / Math.max(1, n); if (snap) b.ang = b.to; }); }
function snapTo(O, v) {   // obMake: Resolve first, then Core, up to the limit, settled
  O.beads = []; O.lim = v.limit;
  for (let i = 0; i < Math.min(O.lim, v.resolve); i++) O.beads.push({ k: "r", ang: 0, born: -1e6 });
  const cN = Math.min(O.lim - O.beads.length, v.core); for (let i = 0; i < cN; i++) O.beads.push({ k: "c", ang: 0, born: -1e6 });
  obLayout(O, true); O.crystal = fullRes(v) ? 1 : 0;
}
function obGeo(O) { const a = O.a, k = OB.orad / 100, rx = (wid(a) * .42 + 22 * a.s) * k;
  return { cx: OX(a), cy: OY(a) - (a.lift || 0) - hgt(a) * OB.oh / 100, rx, ry: rx * OB.tilt / 100, br: 11 * a.s * OB.size / 100, per: OB.per, bob: (REDUCED() ? 0 : OB.bob) * a.s }; }
function obPosAt(O, G, ang, i) { const an = ang + O.t / G.per * Math.PI * 2;
  return { x: G.cx + Math.cos(an) * G.rx, y: G.cy + Math.sin(an) * G.ry + Math.sin(O.t / 620 + i * 1.7) * G.bob, z: Math.sin(an), an }; }
function obResolve(c, O, G, b, q, i, al, d) { const rg = OB.rglow / 100, r = G.br * 1.22 * d, pulse = 1 + .12 * Math.sin(O.t / 260 + i);
  // A · comet trail: afterimages back along the orbit
  for (let k = 7; k >= 1; k--) { const z = obPosAt(O, G, b.ang - k * .075, i); glow(c, z.x, z.y, r * (2.1 - k * .2), MK_RES, .22 * rg * al * (1 - k / 8)); }
  glow(c, q.x, q.y, r * 4.6 * pulse, MK_RES, .22 * rg * al); mkBead(c, q.x, q.y, r, MK_RES, al); glow(c, q.x, q.y, r * .5, MK_WHITE, al);
}
function obCore(c, O, G, b, q, i, al, d) { const r = G.br * d * (OB.clook === 1 ? 1 + .1 * Math.sin(O.t / 420 + i) : 1);
  if (OB.ctrail === 1) for (let k = 4; k >= 1; k--) { const z = obPosAt(O, G, b.ang - k * .06, i); glow(c, z.x, z.y, r * (1.6 - k * .22), MK_CORE, .18 * al * (1 - k / 5)); }
  glow(c, q.x, q.y, r * 3, MK_CORE, .3 * al); mkBead(c, q.x, q.y, r, MK_CORE, al); glow(c, q.x, q.y, r * .45, MK_WHITE, .8 * al); }
function obDraw(c, O, front) {
  const G = obGeo(O), kf = Math.min(1, (O.dt || 16) / 170), VA = O.vis;
  if (front) O.beads.forEach((b) => { if (!b.fly && !b.burn) b.ang = obEaseAng(b.ang, b.to, kf); });
  if (VA <= 0.001) return;
  // Crystal Clear: a soft blue halo on the floor and a brighter orbit line (behind half on the ground layer)
  if (O.crystal > 0) { const al = O.crystal * VA;
    if (!front) { c.save(); c.translate(OX(O.a), OY(O.a)); c.scale(1, .28); glow(c, 0, 0, G.rx * 1.25, MK_RES, .32 * al); c.restore(); }
    c.strokeStyle = `rgba(${MK_RES},${.5 * al})`; c.lineWidth = 2 * O.a.s; c.beginPath(); c.ellipse(G.cx, G.cy, G.rx, G.ry, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.stroke();
    if (front && !REDUCED() && Math.random() < .12 * (O.dt || 16) / 16) { const x = G.cx + rnd(-G.rx, G.rx), y = OY(O.a) - rnd(0, .2) * hgt(O.a), s = O.a.s, K = O.K;
      addP("hit", { x, y, vy: -.05 * K, life: 900, draw: (cc, p, u) => glow(cc, p.x, p.y, 3 * s, MK_RES, .7 * Math.sin(u * Math.PI)) }); } }
  // the new-pair thread: a short glowing arc between the two newest Resolve beads
  if (O.pair && front) { const u = (O.t - O.pair.t0) / O.pair.ms; if (u >= 1) O.pair = null; else { const [b1, b2] = O.pair.b, p1 = obPosAt(O, G, b1.ang, O.beads.indexOf(b1)), p2 = obPosAt(O, G, b2.ang, O.beads.indexOf(b2)), al = Math.sin(u * Math.PI) * VA;
    c.strokeStyle = `rgba(${MK_WHITE},${.8 * al})`; c.lineWidth = 2.2 * O.a.s; c.beginPath(); c.moveTo(p1.x, p1.y); c.quadraticCurveTo((p1.x + p2.x) / 2, Math.min(p1.y, p2.y) - 26 * O.a.s, p2.x, p2.y); c.stroke();
    c.strokeStyle = `rgba(${MK_RES},${.5 * al})`; c.lineWidth = 6 * O.a.s; c.stroke(); } }
  O.beads.forEach((b, i) => { if (b.fly) return; if (b.burn) { if ((b.burn.q.z >= 0) === front) obBurnDraw(c, O, G, b, VA); return; } const q = obPosAt(O, G, b.ang, i); if ((q.z >= 0) !== front) return;
    const d = .72 + .28 * (q.z + 1) / 2, age = O.t - b.born, pop = age < 340 ? Math.max(.01, EASE.outBack(age / 340)) : 1, fl = b.flare && O.t < b.flare ? 1 + .6 * (b.flare - O.t) / 400 : 1;
    const al = (b.al ?? 1) * (.62 + .38 * (q.z + 1) / 2) * VA;
    if (b.k === "r") obResolve(c, O, G, b, q, i, al * fl, d * pop); else obCore(c, O, G, b, q, i, al * fl, d * pop);
    if (age < 340) glow(c, q.x, q.y, G.br * 5 * (1 - age / 340), b.k === "r" ? MK_RES : MK_CORE, .6 * (1 - age / 340) * VA); });
}

// ── the moments (orbit.js obAdd / obRelease / mkFlyP / obEnd and the def() beats)
async function obAdd(O, k) { const a = O.a, G = obGeo(O);
  const b = { k, ang: 0, born: O.t + 220, flare: O.t + 640 }; O.beads.push(b); obLayout(O); b.ang = b.to;
  const q = obPosAt(O, G, b.ang, O.beads.length - 1);
  for (let j = 0; j < nP(7); j++) { const sx = q.x + rnd(-40, 40) * a.s, sy = q.y + rnd(-60, -10) * a.s;
    addP("hit", { x: sx, y: sy, life: 220, draw: (c, p, u) => glow(c, lerp(sx, q.x, u), lerp(sy, q.y, u), 3 * a.s, k === "r" ? MK_RES : MK_CORE, .8 * u) }); }
  sfx(k === "r" ? "Up3" : "Up1", k === "r" ? .26 : .16);
  await wait(220); return b; }
const MOMENTS = [];   // the moments played on this client (debug / proof)
const mlog = (m, extra = {}) => { MOMENTS.push({ m, t: Date.now(), ...extra }); if (MOMENTS.length > 40) MOMENTS.shift(); };
const FLIGHTS = [];   // the last flights (debug / proof: from → to, board px)
function mkFlyP(from, to, ms, rgb, r, K) { FLIGHTS.push({ from: { x: Math.round(from.x), y: Math.round(from.y) }, to: { x: Math.round(to.x), y: Math.round(to.y) }, t: Date.now() }); if (FLIGHTS.length > 12) FLIGHTS.shift(); return new Promise((res) => { const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 60 * K };
  const at = (u) => ({ x: (1 - u) * (1 - u) * from.x + 2 * (1 - u) * u * mid.x + u * u * to.x, y: (1 - u) * (1 - u) * from.y + 2 * (1 - u) * u * mid.y + u * u * to.y });
  addP("hit", { x: from.x, y: from.y, life: ms, onDie: res, update: () => {}, draw: (c, p) => { const u = EASE.sine(Math.min(1, p.t / ms)); for (let k = 1; k <= 5; k++) { const z = at(Math.max(0, u - k * .03)); glow(c, z.x, z.y, r * (1.6 - k * .22), rgb, .3 * (1 - k / 6)); }
    const q = at(u); mkBead(c, q.x, q.y, r, rgb, 1); } }); }); }
async function obRelease(O, n, to, { stagger = 90, ms = OB.fly, burst = true, kinds = null } = {}) { const G = obGeo(O);
  // kinds = { c, r }: the beads the player picked (spend panel); else Core first
  const order = kinds ? [...O.beads.filter((b) => b.k === "c").slice(0, kinds.c), ...O.beads.filter((b) => b.k === "r").slice(0, kinds.r)].slice(0, n)
    : [...O.beads.filter((b) => b.k === "c"), ...O.beads.filter((b) => b.k === "r")].slice(0, n);
  order.forEach((b) => { b.flare = O.t + 400; }); sfx("Saint5", .28); await wait(260);
  const flights = order.map((b, j) => (async () => { await wait(j * stagger); const i = O.beads.indexOf(b), q = obPosAt(O, obGeo(O), b.ang, i < 0 ? 0 : i), dst = typeof to === "function" ? to(j) : to;
    b.fly = true; sfx("Wind1", .12); await mkFlyP(q, dst, ms, b.k === "r" ? MK_RES : MK_CORE, G.br * (b.k === "r" ? 1.2 : 1), O.K);
    if (burst) { shards("hit", dst, b.k === "r" ? MK_RES : MK_CORE, nP(6), .3, O.K); sfx("Saint3", .12); } })());
  await wait(60); for (const b of order) { const i = O.beads.indexOf(b); if (i >= 0) O.beads.splice(i, 1); } obLayout(O);
  await Promise.all(flights); }
// Beads released (user 12-22): no flight, the skill's own animation carries the hit. The picked beads shimmer once, stop
// where they are, then burn to embers and fade. BURN = { shimmer, hold, burn } ms.
const BURN = { shimmer: 320, hold: 160, burn: 560 }, MK_EMBER = "255,150,70";
function obBurnDraw(c, O, G, b, VA) {
  const B = b.burn, t = O.t - B.t0, q = B.q, d = .72 + .28 * (q.z + 1) / 2, rgb = b.k === "r" ? MK_RES : MK_CORE;
  const r0 = G.br * (b.k === "r" ? 1.22 : 1) * d, dep = (.62 + .38 * (q.z + 1) / 2) * VA;
  if (t < BURN.shimmer) {   // one shimmer: a bright swell and a white glint across the bead
    const u = t / BURN.shimmer, sw = Math.sin(u * Math.PI);
    mkBead(c, q.x, q.y, r0 * (1 + .22 * sw), rgb, dep); glow(c, q.x, q.y, r0 * (2.2 + 1.6 * sw), MK_WHITE, .45 * sw * dep);
    glow(c, q.x + (u - .5) * r0 * 1.4, q.y - r0 * .3, r0 * .5, MK_WHITE, .9 * sw * dep); return;
  }
  if (t < BURN.shimmer + BURN.hold) { mkBead(c, q.x, q.y, r0, rgb, dep); return; }   // stopped in place
  const v = Math.min(1, (t - BURN.shimmer - BURN.hold) / BURN.burn);
  if (!B.lit) { B.lit = true; burnEmbers(q, rgb, O.K, r0); }
  // the bead takes the ember colour, shrinks and fades
  const mix = (a, bb) => a.split(",").map((x, i) => Math.round(Number(x) + (Number(bb.split(",")[i]) - Number(x)) * Math.min(1, v * 1.6))).join(",");
  const al = (1 - EASE.in(v)) * dep;
  mkBead(c, q.x, q.y, r0 * (1 - .55 * v), mix(rgb, MK_EMBER), al); glow(c, q.x, q.y, r0 * 2.4, MK_EMBER, .35 * al);
}
function burnEmbers(q, rgb, K, r0) { const n = nP(7);
  for (let i = 0; i < n; i++) addP("hit", { x: q.x + rnd(-r0, r0) * .6, y: q.y + rnd(-r0, r0) * .4, vx: rnd(-.03, .03) * K, vy: -rnd(.04, .11) * K, drag: .99, life: rnd(500, 900), s: rnd(1.6, 3.2) * K,
    draw: (c, p, t) => glow(c, p.x, p.y, p.s * (1 - t * .5), t < .35 ? rgb : MK_EMBER, .85 * (1 - t)) }); }
async function obBurn(O, n, { kinds = null, stagger = 70 } = {}) { const G = obGeo(O);
  const order = kinds ? [...O.beads.filter((b) => b.k === "c").slice(0, kinds.c), ...O.beads.filter((b) => b.k === "r").slice(0, kinds.r)].slice(0, n)
    : [...O.beads.filter((b) => b.k === "c"), ...O.beads.filter((b) => b.k === "r")].slice(0, n);
  if (!order.length) return;
  order.forEach((b, j) => { const i = O.beads.indexOf(b); b.burn = { q: obPosAt(O, G, b.ang, i < 0 ? 0 : i), t0: O.t + j * stagger }; });
  sfx("Saint3", .2);
  await wait(BURN.shimmer + BURN.hold + (order.length - 1) * stagger); sfx("Fire1", .16);
  await wait(BURN.burn + 40);
  for (const b of order) { const i = O.beads.indexOf(b); if (i >= 0) O.beads.splice(i, 1); } obLayout(O);
}
async function obEnd(O, ms = OB.endMs) { mlog("end"); O.beads.forEach((b) => { b.al0 = b.al ?? 1; }); const c0 = O.crystal;
  await tween(ms, EASE.sine, (u) => { O.beads.forEach((b) => { b.al = b.al0 * (1 - u); }); O.crystal = Math.max(0, c0 * (1 - u)); }); O.dead = true; }

// the Crystal Clear aura only when the Monk has the skill (user 12-22): viewOf.crystal = Crystal Clear learned + string all Resolve
const fullRes = (v) => !!v?.active && !!v?.crystal;
const lastLog = (actor) => { const log = stateOf(actor)?.log; return Array.isArray(log) && log.length ? log[log.length - 1] : null; };
async function tokenOfUuid(u) { try { const d = await fromUuid(u); return d?.object ?? (d?.documentName === "Actor" ? d.getActiveTokens?.()[0] : null) ?? null; } catch { return null; } }

/** One state change, played as the matching moment(s). Runs in each orbit's own queue. */
async function playDiff(O, prev, next, actor) {
  if (O.gone) return;
  if (!refreshA(O)) { if (next) snapTo(O, next); return; }
  // battle start: the string forms (Saint5, then one Core bead after another, 180 ms apart)
  if ((!prev || !prev.active) && next.active) {
    const lg = lastLog(actor), fresh = lg?.op === "start" && Date.now() - (lg.t ?? 0) < 8000 && next.core > 0 && next.resolve === 0;
    if (!fresh) { snapTo(O, next); mlog("snap"); return; }
    mlog("form", { n: next.core });
    O.beads = []; O.lim = next.limit; O.crystal = 0; sfx("Saint5", .22);
    for (let i = 0; i < Math.min(next.limit, next.core); i++) { await obAdd(O, "c"); await wait(Math.max(0, OB.stagger - 220)); }
    return;
  }
  O.lim = next.limit;
  // Beaded Weapon: every bead spirals into the weapon
  if (!prev.beaded && next.beaded) {
    const a = O.a, tip = weaponTip(a), h = hand(a); mlog("beaded");
    await obRelease(O, O.beads.length, (j) => ({ x: lerp(h.x, tip.x, .2 + .25 * j), y: lerp(h.y, tip.y, .2 + .25 * j) }), { stagger: 50, ms: OB.spiral, burst: false });
    sfx("Up3", .3); screenFlash("#fffaf0", .18, 20, 160).catch(() => {}); twinkles(tip, { n: nP(6), r: 30 * a.s, rgb: MK_CORE, layer: "hit", K: O.K });
    O.beads = []; O.crystal = 0; return;
  }
  // beads left (Core first): to the skill's targets, else round the Monk himself
  const gone = (prev.core + prev.resolve) - (next.core + next.resolve), coreDrop = Math.max(0, prev.core - next.core), resDrop = Math.max(0, prev.resolve - next.resolve);
  const nOut = Math.min(O.beads.length, gone > 0 ? gone : coreDrop + resDrop);
  if (nOut > 0) {
    const lg = lastLog(actor), why = lg?.op === "spend" ? String(lg.why ?? "") : "";
    const dests = [];
    if (lg?.op === "spend" && Array.isArray(lg.to)) for (const u of lg.to) { const tk = await tokenOfUuid(u); const p = tk ? center(tk) : null; if (p) dests.push(p); }
    const a = O.a, self = (j) => ({ x: OX(a) + Math.cos(j * 2.1) * wid(a) * .6, y: OY(a) - hgt(a) * (.3 + .15 * (j % 3)) });
    const to = (j) => (why !== "fortress" && dests.length ? dests[j % dests.length] : self(j));
    if (O.crystal > 0 && !fullRes(next)) tween(OB.endMs, EASE.sine, (u) => { O.crystal = Math.max(0, 1 - u); });
    mlog("release", { n: nOut, why, to: dests.length, burn: true });
    void to;   // the old flight to the targets (obRelease) doubled the skill's own bead animation (user 12-22)
    await obBurn(O, nOut, { kinds: { c: coreDrop, r: resDrop } });
  }
  // beads came: Resolve pops in (Up3), a new pair links, a full Resolve string lights up
  const addR = Math.max(0, next.resolve - prev.resolve), addC = Math.max(0, next.core - prev.core);
  const pairBefore = Math.floor(prev.resolve / 2), pairNow = Math.floor(next.resolve / 2);
  const added = [];
  if (addR || addC) mlog("add", { r: addR, c: addC });
  for (let j = 0; j < addR && O.beads.length < O.lim; j++) { added.push(await obAdd(O, "r")); await wait(120); }
  for (let j = 0; j < addC && O.beads.length < O.lim; j++) { await obAdd(O, "c"); await wait(120); }
  if (pairNow > pairBefore && added.length >= 2) {
    await wait(200); mlog("pair");
    const pb = added.slice(-2); O.pair = { b: pb, t0: O.t, ms: OB.link }; pb.forEach((b) => { b.flare = O.t + 500; });
    sfx("Bell3", .22); const G = obGeo(O); ring({ x: G.cx, y: G.cy }, { rgb: MK_RES, r0: 10, r1: G.rx * 1.3, ms: 520, sy: .3, w: 3, layer: "hit", s: O.a.s, K: O.K });
    if (!fullRes(next)) await wait(OB.link);
  }
  if (fullRes(next) && !fullRes(prev)) {
    mlog("crystal"); sfx("Saint4", .22); flashActor(O.token, "#bfe0ff", 360).catch(() => {});
    await tween(OB.aura, EASE.sine, (u) => { O.crystal = Math.max(O.crystal, u); });
  } else if (!fullRes(next) && O.crystal > 0 && nOut === 0) await tween(OB.endMs, EASE.sine, (u) => { O.crystal = Math.max(0, 1 - u); });
  // anything the moments could not account for (a GM edit, a missed update): settle on the truth
  const want = Math.min(next.limit, next.core + next.resolve);
  if (O.beads.length !== want || O.beads.filter((b) => b.k === "r").length !== Math.min(next.resolve, want)) { const keepT = O.t; snapTo(O, next); O.t = keepT; }
}

function queue(O, fn) { O.q = O.q.then(fn).catch((e) => console.warn(TAG, e)); return O.q; }

// ── who has an orbit: every Monk token on this scene with active beads, in a battle
function sync() {
  if (!canvas?.ready || !canvas.tokens) return;
  const seen = new Set();
  for (const t of canvas.tokens.placeables) {
    const actor = t?.actor; if (!actor || t.destroyed || !isMonk(actor)) continue;
    const v = viewOf(actor); if (!v.active) continue;
    seen.add(t.id);
    let O = ORBITS.get(t.id);
    if (!O) { O = makeOrbit(t, v); ORBITS.set(t.id, O); const prev = O.view; O.view = v; queue(O, () => playDiff(O, prev, v, actor)); }
  }
  for (const [id, O] of ORBITS) if (!seen.has(id) && !O.ending) { O.ending = true; queue(O, () => obEnd(O)); }
  if (ORBITS.size) { mountLayers(); startTick(); }
}
function onActor(actor, change) {
  if (!foundry.utils.hasProperty(change, `flags.${NS}.monkBeads`) && !foundry.utils.hasProperty(change, "system.props.current_hp")) return;
  for (const t of actor.getActiveTokens?.(false, false) ?? []) {
    const O = ORBITS.get(t.id), v = viewOf(t.actor ?? actor);
    if (!O) { if (v.active) sync(); continue; }
    if (!v.active) { if (!O.ending) { O.ending = true; queue(O, () => obEnd(O)); } continue; }
    const prev = O.view; O.view = v;
    if (prev && prev.core === v.core && prev.resolve === v.resolve && !!prev.beaded === !!v.beaded && prev.limit === v.limit) continue;
    queue(O, () => playDiff(O, prev, v, t.actor ?? actor));
  }
}

// ── the frame: every orbit + particle, ground then hit (the mockup's layer order)
let _tick = null, _last = 0;
function startTick() { if (_tick) return; _last = performance.now(); _tick = () => frame(); canvas.app.ticker.add(_tick, null, PIXI.UPDATE_PRIORITY.LOW); }
function stopTick() { if (!_tick) return; try { canvas.app.ticker.remove(_tick); } catch { /* */ } _tick = null; }
function frame() {
  const now = performance.now(), dt = Math.min(50, now - _last); _last = now;
  for (const [id, O] of ORBITS) if (O.dead) ORBITS.delete(id);
  if (!ORBITS.size && !PARTS.hit.length && !PARTS.ground.length) { stopTick(); unmountLayers(); return; }
  mountLayers(); underTokens(L.ground.spr);
  const B = viewBox();
  const cg = beginLayer(L.ground, B);
  for (const O of ORBITS.values()) {
    const t = tokOf(O.token), actor = t?.actor;
    // the battler went away (battle end deletes the tokens): fade out where it stood (obEnd), as the mockup's end
    if (!t || t.destroyed) { if (!O.a) { O.dead = true; continue; } O.gone = true; if (!O.ending) { O.ending = true; queue(O, () => obEnd(O)); } }
    if (!O.gone) refreshA(O);
    const show = O.gone ? true : !_hidden && meshShown(t) && Number(actor?.system?.props?.current_hp ?? 1) > 0;
    O.vis = Math.max(0, Math.min(1, O.vis + (show ? 1 : -1) * dt / 260));
    O.dt = dt; O.t += dt;
    if (O.a) { cg.save(); try { obDraw(cg, O, false); } catch (e) { console.warn(TAG, e); } cg.restore(); }
  }
  stepParts("ground", cg, dt); endLayer(L.ground);
  const ch = beginLayer(L.hit, B);
  for (const O of ORBITS.values()) if (O.a && !O.dead) { ch.save(); try { obDraw(ch, O, true); } catch (e) { console.warn(TAG, e); } ch.restore(); }
  stepParts("hit", ch, dt); endLayer(L.hit);
}
function clearAll() { for (const O of ORBITS.values()) O.dead = true; ORBITS.clear(); PARTS.hit.length = 0; PARTS.ground.length = 0; stopTick(); unmountLayers(); }

let _installed = false;
/** Install once (every client). */
export function installMonkOrbit() {
  if (_installed) return; _installed = true;
  const soon = foundry.utils.debounce(() => { try { sync(); } catch (e) { console.warn(TAG, "sync threw", e); } }, 40);
  Hooks.on("updateActor", (actor, change) => { try { onActor(actor, change); } catch (e) { console.warn(TAG, e); } });
  for (const h of ["createToken", "deleteToken", "updateToken", "fuBattleFocusChanged"]) Hooks.on(h, soon);
  Hooks.on("canvasReady", () => { clearAll(); soon(); });
  Hooks.on("canvasTearDown", () => clearAll());
  Hooks.on("fuBattleMarksHidden", (hidden) => { _hidden = !!hidden; });
  if (canvas?.ready) soon();
  globalThis.FUCompanion = globalThis.FUCompanion ?? {}; globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.monkOrbit = {
    sync, clearAll, OB,
    state: () => [...ORBITS.entries()].map(([id, O]) => ({ id, beads: O.beads.map((b) => b.k).join(""), crystal: +O.crystal.toFixed(2), vis: +O.vis.toFixed(2), a: O.a && { x: Math.round(O.a.x), y: Math.round(O.a.y), s: +O.a.s.toFixed(3), w: Math.round(wid(O.a)), h: Math.round(hgt(O.a)) } })),
    parts: () => ({ hit: PARTS.hit.length, ground: PARTS.ground.length }),
    flights: () => FLIGHTS.slice(), moments: () => MOMENTS.slice(),
  };
  console.log(TAG, "installed");
}
