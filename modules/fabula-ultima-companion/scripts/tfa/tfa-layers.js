/**
 * Esper · Mutant · Pilot (Techno Fantasy Atlas): the PERSISTENT battler layers, outside any animation.
 *  - the Pilot's vehicle while driving (actor flag tfaVehicle: driving + frame; per-character art per frame = look[frame]
 *    { img, size }, blank img = the class art tfa-anims.js ART), as the approved takes draw it (pilot.js piVehicle:
 *    bottom-centre on the feet, height = body × PI_SIZE × size%, steed hovering 16 px with a 3.5 px bob, mecha 6 px + 2 px)
 *  - the Mutant's lasting therioform looks (actor flag tfaForms: forms[]), as mutant.js MU_FORMS[form].last() draws them
 * Pattern: aspect-aura.js (per-token position:fixed DOM, anchored every frame to the DRAWN body under the battle 3D camera,
 * flag-replication driven on every client: zero socket traffic for state, F5-safe via the canvasReady rescan). The one
 * socket message is the cinematic hide: while an action animation plays the take draws its own vehicle / forms, so the
 * layers fade out (emitTfaLayersHidden from the FSM ANIMATION state + skill-effects play_animation, next to the auras).
 *
 * Unavoidable differences from the mockup (DOM layers sit in front of the token, never behind it; the token itself is
 * the game's, not the take's battler):
 *  - Exoskeleton: only the front plate (exo_front) is drawn; the back plate (exo_back) would need to be behind the body
 *  - Mecha: the token's body is hidden (mesh alpha 0) while driving, as the take replaces the battler with the robot
 *  - Steed: the rider is not raised onto the seat (the bike hides the legs, the token stays where the board puts it)
 *  - Pterotheria: the hover lift is a ground shadow only; Dynamotheria: no 1.1× body scale, the ground glow only
 *  - pixelfx "back" layers (under the battlers in the take) are drawn in front, faded; Tachytheria's afterimages are
 *    the token's own image, offset and faded
 *  - facing: from the token's side (friendly = faces left, as the party stands on the right), mirrored for foes
 */
import { NS, FLAG_VEHICLE, FLAG_FORMS, FLAG_FORM_LOOK, vehicleOf, formsOf, formLookOf } from "./tfa-flags.js";

const STYLE_ID = "fud-tfa-layers-style";
const Z = 54;                                   // under the aspect aura (55) and the crest (60), under app windows
const ACTION_VIS = "FU_TFA_LAYERS_VIS";
const PI_SIZE = { steed: .58, exo: 1.18, mecha: 1.5 };
const PI_HOVER = { steed: 16, exo: 0, mecha: 6 }, PI_BOB = { steed: 3.5, exo: 0, mecha: 2 };

const _recs = new Map();                        // tokenId -> { root, veh, forms, cv, ... }
let _assets = null, _tickerOn = false, _hooksOn = false, _socket = null, _hidden = false;
const assets = () => (_assets ??= import("./tfa-anims.js").then((A) => ({ ART: A.ART ?? {}, LOOKS: A.LOOKS ?? {} })).catch(() => ({ ART: {}, LOOKS: {} })));

/* ── cinematic hide ── */
export function setTfaLayersHiddenLocal(hidden) {
  _hidden = !!hidden;
  for (const [id, r] of _recs) { r.root.classList.toggle("is-anim-hidden", _hidden); if (_hidden) meshShow(id); }
}
export function emitTfaLayersHidden(hidden) {
  try { setTfaLayersHiddenLocal(hidden); } catch { /* local */ }
  try { _socket?.executeForOthers?.(ACTION_VIS, !!hidden); } catch { /* no socket */ }
}

// The root must NOT be a stacking context (no position / z-index / opacity on it): the light clips blend plus-lighter
// with the battle canvas behind them, and an isolated root showed their opaque black frame as a box (Pterotheria,
// 2026-12-21). z-index and the show/hide fade sit on the children instead.
function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = `
.fud-tfa-layer { position: static; width: 0; height: 0; pointer-events: none; }
.fud-tfa-layer > * { position: fixed; pointer-events: none; image-rendering: pixelated; z-index: ${Z}; transition: filter .45s ease; }
.fud-tfa-layer.is-anim-hidden > *, .fud-tfa-layer.is-off > * { filter: opacity(0); }
.fud-tfa-layer img { border: 0 !important; outline: 0 !important; box-shadow: none !important; background: transparent !important; }
.fud-tfa-layer .tfa-light { mix-blend-mode: plus-lighter; }
.fud-tfa-layer canvas { left: 0; top: 0; }
`;
  document.head.appendChild(el);
}

/* ── where the body is drawn (aspect-aura.js spriteClientBounds) ── */
function bodyRect(token) {
  const rect = canvas.app.view.getBoundingClientRect();
  try {
    const b = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMeshBounds?.(token) ?? token.mesh?.getBounds?.();
    if (b && b.width > 0 && b.height > 0) return { x: rect.left + b.x, y: rect.top + b.y, w: b.width, h: b.height };
  } catch { /* fall through */ }
  const wt = canvas.stage.worldTransform;
  const tl = new PIXI.Point(); wt.apply({ x: token.x, y: token.y }, tl);
  const br = new PIXI.Point(); wt.apply({ x: token.x + (token.w ?? 100), y: token.y + (token.h ?? 100) }, br);
  return { x: rect.left + tl.x, y: rect.top + tl.y, w: br.x - tl.x, h: br.y - tl.y };
}
// the take's body points (OX/OY = the feet, hgt/wid = the body), face = -1 looks left
function body(token) {
  const r = bodyRect(token), face = (token.document?.disposition ?? 1) >= 0 ? -1 : 1;
  return { r, face, fx: r.x + r.w / 2, fy: r.y + r.h, H: r.h, W: r.w };
}
const shoulder = (b, side) => ({ x: b.fx - b.face * b.W * (.18 + side * .14), y: b.fy - b.H * .66 });
const eye = (b) => ({ x: b.fx + b.face * b.W * .1, y: b.fy - b.H * .84 });
const handPt = (b) => ({ x: b.fx + b.face * b.W * .34, y: b.fy - b.H * .52 });

/* ── the mecha (and a Mutant's own therioform art) hides the body ── */
function meshHide(token) { try { if (token?.mesh) token.mesh.alpha = 0; } catch { /* gone */ } }
function meshShow(tokenId) {
  const t = canvas?.tokens?.get?.(tokenId);
  try { if (t?.mesh) { t.mesh.alpha = t.alpha ?? 1; t.renderFlags?.set?.({ refreshState: true }); } } catch { /* gone */ }
}

/* ── a looping pixelfx clip set (mutant.js muFx: scale = body × k / 76, display = clip × scale × .55) ── */
function fxSet(LOOKS, key, opts) {
  const els = [];
  for (const ly of ["back", "front", "light"]) {
    const c = LOOKS["px_" + key + "_" + ly]; if (!c) continue;
    const v = document.createElement("video");
    Object.assign(v, { src: c.url, muted: true, loop: true, autoplay: true, playsInline: true });
    v.className = ly === "light" ? "tfa-light" : "";
    v.play?.().catch?.(() => {});
    els.push({ v, c, ly });
  }
  return { els, ...opts };
}
function placeFx(fx, b, pt) {
  const sc = b.H * fx.k / 76;
  for (const { v, c, ly } of fx.els) {
    const w = c.w * sc * (c.k ?? .55), h = c.h * sc * (c.k ?? .55), flip = fx.flip ? -1 : 1;
    v.style.width = w + "px"; v.style.height = h + "px";
    v.style.left = (pt.x - w * c.ax) + "px"; v.style.top = (pt.y - h * c.ay) + "px";
    v.style.transformOrigin = `${c.ax * 100}% ${c.ay * 100}%`; v.style.transform = `scaleX(${flip})`;
    v.style.opacity = String((fx.opacity ?? 1) * (ly === "back" ? .6 : 1));
  }
}

/* ── the therioforms' lasting looks (MU_FORMS[form].last) ── */
// pixelfx: [key, anchor(b), k, opacity, flip(b)]
const FORM_FX = {
  electrophora: [["bolt_static_orbit1", (b) => ({ x: b.fx, y: b.fy }), 1.4, 1, () => false]],
  neurophagodia: [["mu_wisp", (b) => ({ x: b.fx - b.face * b.W * .35, y: b.fy - b.H * .55 }), .45, 1, () => false]],
  placophora: [["mu_plates", (b) => ({ x: b.fx, y: b.fy }), .85, .32, () => true]],
  pneumophora: [["mu_jet", (b) => shoulder(b, 0), .38, .75, () => false], ["mu_jet", (b) => shoulder(b, 1), .3, .6, () => false]],
  polypoda: [["mu_ink", (b) => ({ x: b.fx, y: b.fy }), .6, .5, () => false]],
  pterotheria: [["mu_wings", (b) => shoulder(b, -.9), 1.05, 1, () => false]],
  pyrophora: [["mu_firevent", (b) => shoulder(b, 0), 1.5, 1, () => false], ["mu_firevent", (b) => shoulder(b, 1), 1.25, .9, () => false]],
  toxicophora: [["mu_drip", handPt, .55, 1, () => false]],
};
function glow(c, x, y, r, rgb, a) {
  if (r <= 0 || a <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}
// code-drawn accents, in page px (s = body scale against the take's 130 px stand-in)
const FORM_DRAW = {
  amphibia: (c, b, now, s) => { const k = .5 + .5 * Math.sin(now / 320); glow(c, b.fx + b.face * b.W * .08, b.fy - b.H * .66, 18 * s, "150,235,255", .3 * k);
    for (let i = 0; i < 6; i++) { const u = ((now / 1800) + i / 6) % 1, x = b.fx + Math.sin(i * 2.3 + u * 6) * b.W * .28, y = b.fy - b.H * (.15 + u * .8), r = (2.5 + (i % 3)) * s, al = Math.sin(u * Math.PI);
      c.strokeStyle = `rgba(190,245,255,${.8 * al})`; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.fillStyle = `rgba(255,255,255,${.7 * al})`; c.fillRect(x - r * .4, y - r * .5, 1.5, 1.5); } },
  arpaktida: (c, b, now, s) => { const e = eye(b), k = .55 + .45 * Math.sin(now / 260); for (const dx of [-5, 5]) { glow(c, e.x + dx * s, e.y, 18 * s, "255,170,60", .85 * k); glow(c, e.x + dx * s, e.y, 5 * s, "255,250,220", k); } },
  dynamotheria: (c, b, now, s) => { const k = .5 + .5 * Math.sin(now / 500); glow(c, b.fx, b.fy, 80 * s, "170,120,70", .3 * k);
    for (let i = 0; i < 5; i++) { const u = ((now / 1600) + i / 5) % 1, x = b.fx + (i - 2) * b.W * .22; glow(c, x, b.fy - u * b.H * .35, 4 * s, "210,170,120", .55 * Math.sin(u * Math.PI)); } },
  pterotheria: (c, b, now, s) => glow(c, b.fx, b.fy, 46 * s, "0,0,0", .25),
  toxicophora: (c, b, now, s) => { for (let i = 0; i < 3; i++) { const u = ((now / 1400) + i / 3) % 1; glow(c, b.fx + (i - 1) * b.W * .2, b.fy - b.H * (.2 + u * .6), 6 * s, i % 2 ? "170,110,210" : "130,210,110", .45 * Math.sin(u * Math.PI)); } },
  tachytheria: (c, b, now, s, img) => { if (!img?.complete || !img.naturalWidth) return; const u = (now % 560) / 560;
    c.globalAlpha = .28 * (1 - u); c.drawImage(img, b.r.x - b.face * 14 * s * (1 + u), b.r.y, b.r.w, b.r.h); c.globalAlpha = 1; },
};

/* ── build / paint / drop ── */
async function paint(token) {
  const actor = token?.actor; if (!actor) return;
  const veh = vehicleOf(actor), forms = formsOf(actor);
  // the Mutant's own therioform art (class page → Therioform look) replaces the battler and the form overlays
  const look = forms.length && !veh.driving ? formLookOf(actor) : { img: "", size: 100 };
  const want = veh.driving || forms.length;
  if (!want) { drop(token.id); return; }
  const { ART, LOOKS } = await assets();
  ensureStyles();
  let r = _recs.get(token.id);
  if (!r) {
    const root = document.createElement("div"); root.className = "fud-tfa-layer"; if (_hidden) root.classList.add("is-anim-hidden");
    document.body.appendChild(root);
    r = { root, sig: "", veh: null, fx: [], cv: null, draw: [], img: null, t0: Date.now(), missing: 0 };
    _recs.set(token.id, r);
  }
  const sig = JSON.stringify([veh, forms, look]);
  if (r.sig === sig) return;
  r.sig = sig;
  r.root.replaceChildren(); r.veh = null; r.fx = []; r.cv = null; r.draw = []; r.form = null;
  const hide = (veh.driving && veh.frame === "mecha") || !!look.img;
  if (r.mecha && !hide) meshShow(token.id);
  r.mecha = hide;
  if (look.img) {
    const im = document.createElement("img"); im.src = look.img; r.root.appendChild(im); r.form = { im, size: look.size };
    if (!_tickerOn) { PIXI.Ticker.shared.add(tick); _tickerOn = true; }
    return;
  }
  // the code-drawn accents share one canvas, behind the clips
  const drawn = forms.filter((f) => FORM_DRAW[f]);
  if (drawn.length) {
    r.cv = document.createElement("canvas"); r.root.appendChild(r.cv); r.draw = drawn.map((f) => FORM_DRAW[f]);
    if (forms.includes("tachytheria")) { r.img = new Image(); r.img.src = token.document?.texture?.src ?? ""; }
  }
  for (const f of forms) for (const [key, at, k, opacity, flip] of FORM_FX[f] ?? []) {
    const fx = fxSet(LOOKS, key, { k, opacity, at, flipOf: flip }); fx.els.forEach((e) => r.root.appendChild(e.v)); r.fx.push(fx); }
  if (veh.driving) {
    const src = veh.img || ART[veh.frame === "exo" ? "pilot_exo_front" : "pilot_" + veh.frame];
    if (src) { const im = document.createElement("img"); im.src = src; r.root.appendChild(im); r.veh = { im, frame: veh.frame, size: veh.size }; }
  }
  if (!_tickerOn) { PIXI.Ticker.shared.add(tick); _tickerOn = true; }
}
function drop(tokenId) {
  const r = _recs.get(tokenId); if (!r) return;
  try { r.root.remove(); } catch { /* gone */ }
  if (r.mecha) meshShow(tokenId);
  _recs.delete(tokenId);
  if (!_recs.size && _tickerOn) { try { PIXI.Ticker.shared.remove(tick); } catch { /* none */ } _tickerOn = false; }
}

function tick() {
  for (const [id, r] of _recs) {
    const token = canvas?.tokens?.get?.(id);
    if (!token || token.destroyed) { if (++r.missing > 30) drop(id); else r.root.classList.add("is-off"); continue; }
    r.missing = 0;
    r.root.classList.toggle("is-off", token.visible === false);
    const b = body(token), now = Date.now() - r.t0, s = b.H / 130;
    if (r.mecha && !_hidden) meshHide(token);
    for (const fx of r.fx) { fx.flip = fx.flipOf(b); placeFx(fx, b, fx.at(b)); }
    if (r.cv) {
      const W = innerWidth, H = innerHeight; if (r.cv.width !== W) r.cv.width = W; if (r.cv.height !== H) r.cv.height = H;
      r.cv.style.width = W + "px"; r.cv.style.height = H + "px";
      const c = r.cv.getContext("2d"); c.clearRect(0, 0, W, H); for (const d of r.draw) d(c, b, now, s, r.img);
    }
    if (r.form) {
      const { im, size } = r.form, ar = im.naturalWidth ? im.naturalWidth / im.naturalHeight : 1;
      const h = b.H * size / 100, w = h * ar;
      im.style.width = w + "px"; im.style.height = h + "px";
      im.style.left = (b.fx - w / 2) + "px"; im.style.top = (b.fy - h) + "px";
      im.style.transform = b.face < 0 ? "" : "scaleX(-1)";
    }
    if (r.veh) {
      const { im, frame, size } = r.veh, ar = im.naturalWidth ? im.naturalWidth / im.naturalHeight : 1;
      const h = b.H * PI_SIZE[frame] * size / 100, w = h * ar, bob = Math.sin(now / 260) * PI_BOB[frame];
      im.style.width = w + "px"; im.style.height = h + "px";
      im.style.left = (b.fx - w / 2) + "px"; im.style.top = (b.fy - PI_HOVER[frame] * s - bob - h) + "px";
      im.style.transform = b.face < 0 ? "" : "scaleX(-1)";
    }
  }
}

function rescan() {
  for (const id of [..._recs.keys()]) drop(id);
  for (const t of canvas?.tokens?.placeables ?? []) if (t?.actor) paint(t).catch(() => {});
}
function syncActor(actor) {
  let tokens = []; try { tokens = actor?.getActiveTokens?.(true) ?? []; } catch { tokens = []; }
  for (const t of tokens) paint(t).catch(() => {});
}
export function rescanTfaLayers() { rescan(); }
export const _debugRecs = () => [..._recs.values()];

/** idempotent; every client, from director-boot's ready hook */
export function initTfaLayers() {
  if (_hooksOn) return;
  _hooksOn = true;
  try {
    if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
      _socket = socketlib.registerModule(NS);
      _socket.register(ACTION_VIS, setTfaLayersHiddenLocal);
    }
  } catch { /* the hide stays GM-local */ }
  Hooks.on("updateActor", (actor, diff) => { const f = diff?.flags?.[NS]; if (f && [FLAG_VEHICLE, FLAG_FORMS, FLAG_FORM_LOOK].some((k) => k in f || ("-=" + k) in f)) syncActor(actor); });
  // an unlinked token's actor: its flags arrive through the token's delta
  Hooks.on("updateToken", (doc, diff) => { if (diff?.delta?.flags?.[NS] || diff?.actorData?.flags?.[NS]) { const t = canvas?.tokens?.get?.(doc.id); if (t) paint(t).catch(() => {}); } });
  Hooks.on("createToken", (doc) => { if (doc?.actor) setTimeout(() => syncActor(doc.actor), 100); });
  Hooks.on("deleteToken", (doc) => drop(doc?.id));
  Hooks.on("canvasReady", () => setTimeout(() => { try { rescan(); } catch { /* retry on next */ } }, 250));
  if (canvas?.ready) rescan();
  setTimeout(() => { try { rescan(); } catch { /* none */ } }, 3000);
}
