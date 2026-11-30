// Symbol mark — the painted glyph a bearer carries while a Symbolist's symbol lasts (symbols.js): a small orb that circles
// the body and passes behind it.
//
// Approved mockup (Symbolist round 1 page, v3, "Held marks", 2026-11-30; replaces the overhead badge of 2026-11-29):
// an orb 17% of the body's height, one lap per 6 s on a tilted ring measured on the drawn body, nearer = a little larger,
// behind = a little darker and COVERED by the sprite, the glyph always facing the viewer, a chip for the choice made when the
// symbol was created. A bearer with two symbols (its own + Rune Bearer) carries two orbs, opposite each other.
//
// HOW (the charge-orbit-fx.js pattern): one container per symbol in canvas.primary with the unit mesh's own depth keys, a hair
// AFTER the mesh on the near half of the ring and a hair BEFORE it on the far half, so the body hides it and a back-row unit's
// orb never paints over a front-row unit. Placed every frame on the mesh's rendered rect, and again on the 3D camera's
// "fu-stage3d-drawn" hook. Disc, glyph + glow and chip are baked to textures once per symbol (the mockup's CSS, same numbers).
// Driven by the AE's own replication (F5-safe, no socket, per client). Battle only (a PC keeps its symbol between battles; an
// orb on every map would be noise), hidden while an action animation plays (fuBattleMarksHidden, brand-mark.js).

import { log, warn } from "./logger.js";
import { symbolsBorne, symbolData, slotOf } from "./symbols.js";

const FLAG_NS = "fabula-ultima-companion";
const DRAWN_HOOK = "fu-stage3d-drawn", Z_EPS = 0.001, HIDE_MS = 450, IN_MS = 380;
// the approved numbers (mockup HELD): size / cy / reach in % of the body, reachOrb in % of the orb, tilt = ring height / width
export const HELD = { size: 0.17, chipSize: 0.38, reach: 0.42, reachOrb: 0.60, cy: 0.50, tilt: 0.22, slantDeg: -8, periodMs: 6000, depth: 0.14, dim: 0.22, glow: 0.7, breatheMs: 2600, min: 18, max: 96 };
// glow colour per symbol = its pigment (moves/symbolist/head.js SYM)
export const SYMBOL_RGB = {
  truth: "70,166,240", forbiddance: "240,88,46", metamorphosis: "174,102,238", rebirth: "246,188,48", binding: "108,120,222",
  creation: "220,210,218", despair: "128,144,176", destiny: "244,104,168", elements: "60,200,204", enmity: "240,88,46", flux: "60,200,204",
  growth: "86,204,98", prosperity: "246,188,48", protection: "70,166,240", rebellion: "248,138,36", revenge: "240,88,46",
  sacrifice: "244,104,168", sorcery: "174,102,238", weakness: "108,120,222",
};

const _units = new Map();                                // token id -> { token, marks: Map(place -> mark), ratio, at }
let _hidden = false, _hid = 0, _hidAt = 0, _on = false, _tick = null;

// ───────── the ring (pure)
/** Where an orb is at angle `th` (rad): offset from the body's centre for a body w × h and an orb s; z = 1 nearest … -1 farthest. */
export function orbitPoint(th, w, s) {
  const rx = w * HELD.reach + s * HELD.reachOrb, ry = rx * HELD.tilt, sl = HELD.slantDeg * Math.PI / 180;
  const ux = Math.cos(th) * rx, uy = Math.sin(th) * ry;
  return { x: ux * Math.cos(sl) - uy * Math.sin(sl), y: ux * Math.sin(sl) + uy * Math.cos(sl), z: Math.sin(th) };
}
// each bearer starts elsewhere on the lap
function phaseOf(id) { let p = 0; for (const ch of String(id)) p = (p * 31 + ch.charCodeAt(0)) % 997; return p / 997 * Math.PI * 2; }
// cubic-bezier(.2, 1.4, .4, 1): the mark's entrance
function easeIn(t) {
  if (t <= 0) return 0; if (t >= 1) return 1;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 16; i++) { u = (lo + hi) / 2; const x = 3 * (1 - u) * (1 - u) * u * 0.2 + 3 * (1 - u) * u * u * 0.4 + u * u * u; if (x < t) lo = u; else hi = u; }
  return 3 * (1 - u) * (1 - u) * u * 1.4 + 3 * (1 - u) * u * u + u * u * u;
}
const smooth = (x) => x * x * (3 - 2 * x);
let _reduce = null;
function reducedMotion() { try { _reduce ??= globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null; } catch { _reduce = null; } return !!_reduce?.matches; }

// ───────── textures, baked once. REF = the orb size (css px) the mockup's fixed-px glow was judged at; SS = supersampling.
const REF = 36, SS = 3, G = REF * SS, PAD = 40 * SS, FULL = G + PAD * 2;
const _tex = new Map();
const canvasOf = (n) => { const c = document.createElement("canvas"); c.width = c.height = n; return c; };
const textureOf = (cv) => new PIXI.Texture(new PIXI.BaseTexture(cv, { scaleMode: PIXI.SCALE_MODES.LINEAR, mipmap: PIXI.MIPMAP_MODES.ON }));
function baked(key, make) { const t = _tex.get(key); if (t && !t.destroyed && t.baseTexture && !t.baseTexture.destroyed) return t; const n = textureOf(make()); _tex.set(key, n); return n; }
function discTexture(rgb) {                              // .pl: inset -9%, radial-gradient(circle …), 1.5px inset ring
  return baked("disc|" + rgb, () => {
    const cv = canvasOf(FULL), g = cv.getContext("2d"), c = FULL / 2, r = G * 1.18 / 2, R = r * Math.SQRT2, grad = g.createRadialGradient(c, c, 0, c, c, R);
    grad.addColorStop(0, "rgba(14,10,18,.72)"); grad.addColorStop(0.45, "rgba(14,10,18,.72)"); grad.addColorStop(0.66, "rgba(14,10,18,.35)"); grad.addColorStop(0.74, "rgba(14,10,18,0)");
    g.fillStyle = grad; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(${rgb},.55)`; g.lineWidth = 1.5 * SS; g.beginPath(); g.arc(c, c, r - 0.75 * SS, 0, Math.PI * 2); g.stroke();
    return cv;
  });
}
function glyphTexture(img, url) {
  return baked("glyph|" + url, () => { const cv = canvasOf(FULL), g = cv.getContext("2d"); g.imageSmoothingEnabled = false; g.drawImage(img, PAD, PAD, G, G); return cv; });
}
function glowTexture(img, url, rgb, strong) {            // its two drop-shadows alone (breathe: rest / peak), so the two can cross-fade
  return baked(`glow|${url}|${rgb}|${strong}`, () => {
    const cv = canvasOf(FULL), g = cv.getContext("2d"), [a, b, ka, kb] = strong ? [6, 18, 1, 1] : [4, 12, 1, 0.8];
    g.imageSmoothingEnabled = false;
    g.filter = `drop-shadow(0 0 ${a * SS}px rgba(${rgb},${HELD.glow * ka})) drop-shadow(0 0 ${b * SS}px rgba(${rgb},${HELD.glow * kb}))`;
    g.drawImage(img, PAD, PAD, G, G);
    g.filter = "none"; g.globalCompositeOperation = "destination-out"; g.drawImage(img, PAD, PAD, G, G);
    return cv;
  });
}
const CHIP = 1.35, CS = 96, CPAD = 16, CFULL = CS + CPAD * 2;
function chipTexture(text) {                             // .ch: a paper dot with the choice's emoji
  return baked("chip|" + text, () => {
    const cv = canvasOf(CFULL), g = cv.getContext("2d"), c = CFULL / 2, r = CS / 2, px = CS / (REF * HELD.chipSize * CHIP);
    g.save(); g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 3 * px; g.shadowOffsetY = px; g.fillStyle = "#7a6a55"; g.beginPath(); g.arc(c, c, r + 1.5 * px, 0, Math.PI * 2); g.fill(); g.restore();
    g.fillStyle = "#f6efe0"; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#3a3228"; g.font = `${CS / CHIP}px Signika, "Segoe UI Emoji", sans-serif`; g.textAlign = "center"; g.textBaseline = "alphabetic";
    const m = g.measureText(text); g.fillText(text, c, c + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    return cv;
  });
}

// ───────── one orb
const spriteOf = (tex) => { const s = new PIXI.Sprite(tex); s.anchor.set(0.5); s.eventMode = "none"; return s; };
async function makeMark(unit, place, eff, sig) {
  const d = symbolData(eff), rgb = SYMBOL_RGB[d.key] ?? "255,255,255", mark = { place, sig, cont: null, t0: performance.now(), dead: false };
  unit.marks.set(place, mark);
  let img = null;
  try { img = (await loadTexture(eff.img))?.baseTexture?.resource?.source ?? null; } catch (e) { warn("symbol-mark: glyph load failed", eff.img, e); }
  if (mark.dead || !canvas?.primary) return;
  const cont = new PIXI.Container();
  cont.eventMode = "none"; cont.visible = false;
  mark.disc = cont.addChild(spriteOf(discTexture(rgb)));
  if (img) { mark.rest = cont.addChild(spriteOf(glowTexture(img, eff.img, rgb, false))); mark.peak = cont.addChild(spriteOf(glowTexture(img, eff.img, rgb, true))); mark.glyph = cont.addChild(spriteOf(glyphTexture(img, eff.img))); }
  const chip = String(d.chip ?? "");
  if (chip) mark.chip = cont.addChild(spriteOf(chipTexture(chip)));
  mark.cont = cont; mark.t0 = performance.now();
  canvas.primary.addChild(cont); canvas.primary.sortDirty = true;
}
function killMark(unit, place) {
  const m = unit.marks.get(place); if (!m) return;
  m.dead = true; unit.marks.delete(place);
  try { m.cont?.parent?.removeChild(m.cont); m.cont?.destroy({ children: true }); } catch { /* gone */ }
}
function drop(id) {
  const u = _units.get(id); if (!u) return;
  for (const p of [...u.marks.keys()]) killMark(u, p);
  _units.delete(id);
  if (!_units.size) stopTicker();
}

const inBattle = () => {
  try { if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat) return true; } catch { /* players have no director */ }
  return document.querySelector(".dhud-root, .dhud-plate-root, .gmd-root") != null;   // the battle HUD is up on this client
};

function sync(token) {
  const borne = token?.actor && canvas?.ready && inBattle() ? symbolsBorne(token.actor) : [];
  if (!borne.length) { drop(token?.id); return; }
  let u = _units.get(token.id);
  if (u && u.token !== token) { drop(token.id); u = null; }
  if (!u) { u = { token, marks: new Map(), ratio: null, at: 0 }; _units.set(token.id, u); }
  const want = new Map();
  for (const eff of borne) want.set(slotOf(eff) ? 1 : 0, eff);          // 0 = its own symbol, 1 = its Rune Bearer's: opposite places on the ring
  for (const p of [...u.marks.keys()]) if (!want.has(p)) killMark(u, p);
  for (const [p, eff] of want) {
    const d = symbolData(eff), sig = `${eff.uuid}|${d.key}|${d.choice ?? ""}|${d.chip ?? ""}|${eff.img}`;
    if (u.marks.get(p)?.sig === sig) continue;
    killMark(u, p);
    makeMark(u, p, eff, sig).catch((e) => warn("symbol-mark: make failed", e));
  }
  ensureTicker();
}

// ───────── drawing
function copyKeys(o, mesh, dz) {
  const z = (mesh.zIndex ?? 0) + dz;
  if (o.elevation !== mesh.elevation || o.sortLayer !== mesh.sortLayer || o.sort !== mesh.sort || o.zIndex !== z) {
    o.elevation = mesh.elevation; o.sortLayer = mesh.sortLayer; o.sort = mesh.sort; o.zIndex = z;
    if (canvas.primary) canvas.primary.sortDirty = true;
  }
}
// the mesh's rendered rect in primary space (charge-orbit-fx.js rectOf)
function rectOf(token) {
  const mesh = token?.mesh, prim = canvas.primary;
  if (!mesh || mesh.destroyed || !prim) return null;
  try {
    const b = mesh.getBounds(false);
    if (!b || !(b.width > 0) || !(b.height > 0)) return null;
    const tl = prim.worldTransform.applyInverse(new PIXI.Point(b.x, b.y)), br = prim.worldTransform.applyInverse(new PIXI.Point(b.x + b.width, b.y + b.height));
    return { w: br.x - tl.x, h: br.y - tl.y, cx: (tl.x + br.x) / 2, feet: br.y };
  } catch { return null; }
}
const meshShown = (token) => !!(token && !token.destroyed && token.visible && token.mesh && !token.mesh.destroyed && token.mesh.visible && token.mesh.worldAlpha > 0.05);

function drawUnit(u, now) {
  const { token } = u, R = rectOf(token), shown = R && _hid < 1 && meshShown(token);
  if (!shown) { for (const m of u.marks.values()) if (m.cont) m.cont.visible = false; return; }
  // the body's shape eases (a pose change must not jerk the ring); its scale does not, so depth and camera carry over at once
  const ratio = R.w / R.h, dt = Math.max(0, now - u.at); u.at = now;
  u.ratio = u.ratio == null || dt > 1000 ? ratio : u.ratio + (ratio - u.ratio) * (1 - Math.exp(-dt / 270));
  const s0 = Math.max(HELD.min, Math.min(HELD.max, R.h * HELD.size)), still = reducedMotion();
  const lap = still ? Math.PI / 4 : now / HELD.periodMs * Math.PI * 2 + phaseOf(token.id);
  const breathe = still ? 0 : (1 - Math.cos(now / HELD.breatheMs * Math.PI * 2)) / 2;
  for (const m of u.marks.values()) {
    if (!m.cont || m.cont.destroyed) continue;
    const p = orbitPoint(lap + m.place * Math.PI, u.ratio * R.h, s0), s = s0 * (1 + p.z * HELD.depth), tin = still ? 1 : Math.min(1, (now - m.t0) / IN_MS), e = easeIn(tin);
    m.cont.visible = true;
    copyKeys(m.cont, token.mesh, p.z >= 0 ? Z_EPS : -Z_EPS);
    m.cont.position.set(R.cx + p.x, R.feet - R.h * HELD.cy + p.y + (1 - e) * 0.3 * s);
    m.cont.scale.set(s / G * (1.5 - 0.5 * e));
    m.cont.alpha = Math.min(1, e) * (1 - smooth(_hid)) * Math.min(1, token.mesh.alpha ?? 1);
    const v = Math.round((1 - Math.max(0, -p.z) * HELD.dim) * 255), tint = (v << 16) | (v << 8) | v;
    for (const spr of m.cont.children) spr.tint = tint;
    if (m.glyph) { m.glyph.alpha = 0.9 + 0.1 * breathe; m.rest.alpha = 0.9 * (1 - breathe); m.peak.alpha = breathe; }
    if (m.chip) { const k = HELD.chipSize * CHIP, w = G * k; m.chip.width = m.chip.height = w * CFULL / CS; m.chip.position.set(G * (0.64 - k / 2), G * (0.60 - k / 2)); }
  }
}
function frame() {
  if (!_units.size) return stopTicker();
  const now = performance.now(), step = Math.min(100, now - _hidAt) / HIDE_MS; _hidAt = now;
  _hid = Math.max(0, Math.min(1, _hid + (_hidden ? step : -step)));
  for (const [id, u] of [..._units]) {
    try { if (!u.token || u.token.destroyed) drop(id); else drawUnit(u, now); }
    catch (e) { warn("symbol-mark: draw failed", e); drop(id); }
  }
}
function ensureTicker() { if (_tick || !canvas?.app?.ticker) return; _hidAt = performance.now(); _tick = () => frame(); canvas.app.ticker.add(_tick, null, PIXI.UPDATE_PRIORITY.LOW); }
function stopTicker() { if (_tick) { try { canvas.app.ticker.remove(_tick); } catch { /* gone */ } _tick = null; } }

export function rescanSymbolMarks() {
  for (const id of [..._units.keys()]) if (!canvas?.tokens?.get?.(id)) drop(id);
  for (const t of canvas?.tokens?.placeables ?? []) try { sync(t); } catch (e) { warn("symbol-mark: sync threw", e); }
}

export function initSymbolMark() {
  if (_on) return;
  _on = true;
  const onAe = (eff) => {
    const actor = eff?.parent;
    if (actor?.documentName !== "Actor" || !symbolData(eff)) return;
    for (const t of actor.getActiveTokens?.() ?? []) try { sync(t); } catch (e) { warn("symbol-mark: sync threw", e); }
    try { Hooks.callAll("fuSymbolsChanged", eff.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? null); } catch { /* cosmetic */ }
  };
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(h, onAe);
  Hooks.on("createToken", (d) => { if (d?.actor) setTimeout(() => { const t = d.object; if (t) sync(t); }, 100); });
  Hooks.on("deleteToken", (d) => drop(d?.id));
  Hooks.on("canvasTearDown", () => { for (const id of [..._units.keys()]) drop(id); });
  Hooks.on("canvasReady", () => setTimeout(rescanSymbolMarks, 300));
  Hooks.on(DRAWN_HOOK, () => { if (_units.size) frame(); });
  Hooks.on("fuBattleMarksHidden", (hidden) => { _hidden = !!hidden; });
  // the battle starting / ending changes nothing on the effect itself: look again now and then while any token is up
  setInterval(() => { if (canvas?.ready) rescanSymbolMarks(); }, 4000);
  globalThis.FUCompanion = globalThis.FUCompanion || {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
  globalThis.FUCompanion.api.symbolMarks = { rescan: rescanSymbolMarks, marks: () => [..._units].flatMap(([id, u]) => [...u.marks.values()].map((m) => ({ id, name: u.token?.name, place: m.place, ready: !!m.cont, visible: !!m.cont?.visible, alpha: m.cont?.alpha, side: m.cont && (m.cont.zIndex >= (u.token.mesh?.zIndex ?? 0) ? "front" : "back"), zIndex: m.cont?.zIndex, meshZ: u.token.mesh?.zIndex, x: m.cont?.x, y: m.cont?.y, size: m.cont ? m.cont.scale.x * G : null, chip: !!m.chip }))) };
  log("symbol-mark: watcher installed");
}
