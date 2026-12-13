// ============================================================================
// Draconic Presence — the "benediction" layer (every client).
//
// Approved mockup: session-mode/mockups/ux-batch-1213 (r2), tab "3. Draconic
// Presence" (dpScene + .dp-vig / .bn* CSS), with the host's r2 note on card
// motion ("card-like ease in / ease out"). Ported 1:1: texts, colours, sizes,
// sounds; every timing lives in the T block below.
//
//   - a dark red edge vignette that fades in once and then breathes slowly
//     (no growl, no shake, no hard pulse), over a .5 black dim;
//   - "Draconic Presence" between two thin rules, one line of narration;
//   - two tall cards (184 × 270) dealt face up; the burden, its text and
//     "Lasts this battle";
//   - a row of party pips: dim face while choosing, gold ring + green tick once
//     chosen. A choice stays hidden until everyone has picked;
//   - the reveal: each pip shows its burden, a dark burst on each hero (Darkness1,
//     soft), then the cards flip away and the layer fades out.
//
// Who drives it: the hosting GM (draconic-presence.js) owns the state and sends
// it over the module socket (open / chosen / reveal / close). Every client draws
// the same layer. A pick is a remote pick (remote-pick.js, kind
// DRACONIC_PRESENCE): on the hero's owner it arms that hero's cards; on the GM
// (the racing copy) it puts an "Answer" link under the hero's pip. Either side
// answering first wins, as with every other remote pick.
// ============================================================================

import { playSfx } from "../../battle-director/director-sfx.js";
import { setPlateAsked } from "../../battle-director/director-player-hud.js";

const NS = "fabula-ultima-companion";
const SOCKET = `module.${NS}`;
const MSG = "fu-dp-benediction";
const ROOT_ID = "fud-dp-bn";
const STYLE_ID = "fud-dp-bn-style";
const Z = 69;   // over the board and the compact cards, under your plate (70) so its "Waiting for…" tab stays readable

const SOUND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
export const SFX = Object.freeze({
  chosen: { url: `${SOUND}check_ready.wav`, vol: 0.3 },           // someone chose
  reveal: { url: `${SOUND}Soundboard/Darkness1.ogg`, vol: 0.2 },  // each hero's burst
});

// ── Timeline (ms) — mockup dpScene + the r2 card-motion note ──────────────────
export const T = Object.freeze({
  dimIn: 500, dim: 0.5,                 // .g-dim: opacity .5, transition .5s
  vigIn: 1200, breathe: 3600,           // .dp-vig: fade in 1.2 s, then breathe 1 ↔ .8 every 3.6 s
  titleAt: 500, titleFade: 900,         // title + narration fade (the mockup's root fade: 500 ms in, .9 s)
  rulesGrow: 500,                       // the rules grow from the centre (scaleX 0 → 1, ease-out)
  dealAt: 700, deal: 420, dealStagger: 120, dealRise: 60,   // cards dealt face up
  pipsAfter: 200, pipsFade: 300,        // pips fade in 200 ms after the last card lands
  pop: 200, sink: 250, sinkPx: 8,       // pick: chosen card pops 1.06 → 1; the other dims to .45 and sinks
  revealStagger: 240, burst: 700,       // reveal: one hero every 240 ms; the burst lasts .7 s
  hold: 2800,                           // the reveal holds, then exits
  flipOut: 320, flipStagger: 80,        // exit: cards flip away
  uiFade: 400, vigOut: 1200,            // exit: title/pips fade; vignette + dim fade
});

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reducedMotion = () => { try { return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

const CSS = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: ${Z}; pointer-events: none; }
#${ROOT_ID} .g-dim { position: absolute; inset: 0; background: #000; opacity: 0; transition: opacity ${T.dimIn}ms; }
#${ROOT_ID} .g-dim.on { opacity: ${T.dim}; }
#${ROOT_ID} .dp-vig { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 52%, rgba(110,0,0,.55) 100%); opacity: 0; transition: opacity ${T.vigIn}ms ease; }
#${ROOT_ID} .dp-vig.on { opacity: 1; animation: fud-dpbn-breathe ${T.breathe}ms ease-in-out ${T.vigIn}ms infinite alternate; }
#${ROOT_ID} .dp-vig.now, #${ROOT_ID} .g-dim.now { transition: none; }
@keyframes fud-dpbn-breathe { from { opacity: 1; } to { opacity: .8; } }

#${ROOT_ID} .bn { position: absolute; left: 0; right: 0; top: 250px; display: flex; flex-direction: column; align-items: center; }
#${ROOT_ID} .bn-title { display: flex; align-items: center; gap: 22px; font: 600 38px "Georgia", serif; color: #f4ead2; text-shadow: 0 2px 6px #000; }
#${ROOT_ID} .bn-title i { display: block; width: 420px; height: 1px; background: linear-gradient(90deg, rgba(244,234,210,0), rgba(244,234,210,.7)); transform-origin: right center; }
#${ROOT_ID} .bn-title i:last-child { background: linear-gradient(270deg, rgba(244,234,210,0), rgba(244,234,210,.7)); transform-origin: left center; }
#${ROOT_ID} .bn-sub { margin-top: 26px; font: 600 20px "Signika", sans-serif; color: #e9d9b0; text-shadow: 0 2px 4px #000; }
#${ROOT_ID} .bn-cards { display: flex; gap: 34px; margin-top: 30px; perspective: 1000px; }
#${ROOT_ID} .bn-card { width: 184px; height: 270px; box-sizing: border-box; border-radius: 6px; background: linear-gradient(180deg, #fbf7ee, #efe6d2); border: 2px solid #d8c9a6; box-shadow: 0 8px 24px rgba(0,0,0,.55); display: flex; flex-direction: column; align-items: center; padding: 16px 12px 12px; cursor: default; transition: transform .15s, box-shadow .2s, opacity .3s; color: #3a3228; text-align: center; pointer-events: auto; backface-visibility: hidden; }
#${ROOT_ID} .bn-card.can { cursor: pointer; }
#${ROOT_ID} .bn-card.can:hover { transform: translateY(-4px); box-shadow: 0 0 0 3px #f1d48a, 0 0 26px 6px rgba(241,212,138,.6); }
#${ROOT_ID} .bn-card.sel { box-shadow: 0 0 0 3px #f1d48a, 0 0 30px 10px rgba(241,212,138,.75); transform: translateY(-4px); animation: fud-dpbn-pop ${T.pop}ms ease-out; }
#${ROOT_ID} .bn-card.sunk { opacity: .45; cursor: default; transform: translateY(${T.sinkPx}px); box-shadow: 0 8px 24px rgba(0,0,0,.55); transition: transform ${T.sink}ms ease-in, opacity ${T.sink}ms ease-in, box-shadow .2s; }
#${ROOT_ID} .bn-card.dis { opacity: .45; cursor: default; transform: none; box-shadow: 0 8px 24px rgba(0,0,0,.55); }
#${ROOT_ID} .bn-card .dia { width: 92px; height: 92px; margin: 6px 0 14px; display: grid; place-items: center; position: relative; }
#${ROOT_ID} .bn-card .dia::before { content: ""; position: absolute; inset: 12px; transform: rotate(45deg); border: 2px solid #c9a96b; background: linear-gradient(135deg, #f7eedc, #ecdcbc); }
#${ROOT_ID} .bn-card .dia span { position: relative; font-size: 34px; color: #8e1c1c; line-height: 1; }
#${ROOT_ID} .bn-card .nm { font: 800 16px "Signika", sans-serif; }
#${ROOT_ID} .bn-card .tx { font: 600 13.5px "Signika", sans-serif; color: #4f4538; margin-top: 6px; flex: 1; }
#${ROOT_ID} .bn-card .tag { font: 700 11px "Signika", sans-serif; color: #fff; background: #9b4a3a; border-radius: 3px; padding: 2px 8px; }
#${ROOT_ID} .bn-pips { display: flex; gap: 16px; margin-top: 26px; }
#${ROOT_ID} .bn-pip { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 110px; }
#${ROOT_ID} .bn-pip .f { width: 40px; height: 40px; box-sizing: border-box; border-radius: 50%; border: 2px solid #7a6a55; background: #2a2420 center 15% / cover; filter: grayscale(.6) brightness(.7); position: relative; transition: filter .3s, border-color .3s; }
#${ROOT_ID} .bn-pip.cur .f { filter: none; border-color: #f1d48a; }
#${ROOT_ID} .bn-pip.ok .f { filter: none; border-color: #f1d48a; box-shadow: 0 0 10px rgba(241,212,138,.7); }
#${ROOT_ID} .bn-pip.ok .f::after { content: "✓"; position: absolute; right: -6px; bottom: -4px; width: 18px; height: 18px; border-radius: 50%; background: #3f8a4b; color: #fff; font: 900 11px/18px sans-serif; text-align: center; }
#${ROOT_ID} .bn-pip .st { font: 700 12px "Signika", sans-serif; color: #e9d9b0; text-shadow: 0 1px 3px #000; min-height: 15px; text-align: center; }
#${ROOT_ID} .bn-pip.rev .st { color: #ffb4a0; }
#${ROOT_ID} .bn-pip .ans { font: 800 11px "Signika", sans-serif; color: #ffb4a0; border: 1px dashed #ffb4a0; border-radius: 6px; padding: 0 6px; cursor: pointer; pointer-events: auto; }
#${ROOT_ID} .bn-pip .ans.on { border-style: solid; background: rgba(255,180,160,.18); }
#${ROOT_ID} .g-burst { position: absolute; width: 40px; height: 40px; margin: -20px 0 0 -20px; box-sizing: border-box; border-radius: 50%; border: 6px solid #8e1c1c; animation: fud-dpbn-burst ${T.burst}ms ease-out forwards; pointer-events: none; }
@keyframes fud-dpbn-burst { 0% { transform: scale(.4); opacity: 1; } 100% { transform: scale(6); opacity: 0; border-width: 1px; } }

/* enter */
#${ROOT_ID} .bn-title, #${ROOT_ID} .bn-sub { animation: fud-dpbn-fade ${T.titleFade}ms ease ${T.titleAt}ms both; }
#${ROOT_ID} .bn-title i { animation: fud-dpbn-grow ${T.rulesGrow}ms ease-out ${T.titleAt}ms both; }
#${ROOT_ID} .bn-card.is-deal { animation: fud-dpbn-deal ${T.deal}ms cubic-bezier(.2,.8,.2,1) both; }
#${ROOT_ID} .bn-pips { animation: fud-dpbn-fade ${T.pipsFade}ms ease both; }
#${ROOT_ID}.is-now .bn-title, #${ROOT_ID}.is-now .bn-sub, #${ROOT_ID}.is-now .bn-title i, #${ROOT_ID}.is-now .bn-pips { animation: none; }
@keyframes fud-dpbn-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes fud-dpbn-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes fud-dpbn-deal { from { opacity: 0; transform: translateY(${T.dealRise}px) rotateY(90deg) scale(.9); } to { opacity: 1; transform: none; } }
@keyframes fud-dpbn-pop { 0% { transform: translateY(-4px) scale(1); } 50% { transform: translateY(-4px) scale(1.06); } 100% { transform: translateY(-4px) scale(1); } }

/* exit */
#${ROOT_ID}.is-out .bn-title, #${ROOT_ID}.is-out .bn-sub, #${ROOT_ID}.is-out .bn-pips { animation: none; opacity: 0; transition: opacity ${T.uiFade}ms ease; }
#${ROOT_ID}.is-out .bn-card { animation: fud-dpbn-flipout ${T.flipOut}ms ease-in both; pointer-events: none; }
#${ROOT_ID}.is-out .dp-vig, #${ROOT_ID}.is-out .g-dim { animation: none; opacity: 0; transition: opacity ${T.vigOut}ms ease; }
@keyframes fud-dpbn-flipout { to { opacity: 0; transform: rotateY(-90deg); } }

/* reduced motion: plain fades only */
@media (prefers-reduced-motion: reduce) {
  #${ROOT_ID} .dp-vig.on { animation: none; }
  #${ROOT_ID} .bn-title i { animation: fud-dpbn-fade ${T.titleFade}ms ease ${T.titleAt}ms both; }
  #${ROOT_ID} .bn-card.is-deal { animation-name: fud-dpbn-fade; }
  #${ROOT_ID} .bn-card.sel { animation: none; transform: none; }
  #${ROOT_ID} .bn-card.sunk { transform: none; }
  #${ROOT_ID} .bn-card.can:hover { transform: none; }
  #${ROOT_ID}.is-out .bn-card { animation-name: fud-dpbn-fadeout; }
  #${ROOT_ID} .g-burst { animation-name: fud-dpbn-fadeout; transform: scale(2); }
}
@keyframes fud-dpbn-fadeout { to { opacity: 0; } }
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

// ── viewer ────────────────────────────────────────────────────────────────────
// _viewAs: a test hook (runner has one client) to draw a player's view on the GM.
let _viewAs = null;
const viewerId = () => _viewAs ?? game.user?.id ?? null;
const viewerIsGm = () => (_viewAs ? !!game.users?.get(_viewAs)?.isGM : !!game.user?.isGM);

// ── layer state ───────────────────────────────────────────────────────────────
// L = { id, st, root, cards[], pips{actorId: el}, chosen:Set, armed, gmPending:Map, gmArmed, phase, timers[] }
let L = null;

function later(ms, fn) { const id = setTimeout(fn, ms); L?.timers.push(id); return id; }
const heroOf = (actorId) => L?.st.heroes.find((h) => h.actorId === actorId) ?? null;
const myHeroes = () => (L?.st.heroes ?? []).filter((h) => h.ownerId && h.ownerId === viewerId());

function build(st, { now }) {
  ensureStyle();
  document.getElementById(ROOT_ID)?.remove();
  const root = document.createElement("div");
  root.id = ROOT_ID;
  if (now) root.classList.add("is-now");
  root.innerHTML = `<div class="g-dim"></div><div class="dp-vig"></div>
<div class="bn"><div class="bn-title"><i></i><span>Draconic Presence</span><i></i></div><div class="bn-sub">The dragon's presence weighs on you. Choose your burden…</div><div class="bn-cards"></div><div class="bn-pips"></div></div>`;
  document.body.appendChild(root);
  const cardsEl = root.querySelector(".bn-cards");
  const cards = st.pair.map((b, i) => {
    const c = document.createElement("div");
    c.className = "bn-card";
    c.dataset.option = b.id;
    c.innerHTML = `<div class="dia"><span>${esc(b.ic ?? "◆")}</span></div><div class="nm">${esc(b.name)}</div><div class="tx">${esc(b.text)}</div><div class="tag">Lasts this battle</div>`;
    if (!now) {
      c.classList.add("is-deal");
      c.style.animationDelay = `${T.dealAt + i * T.dealStagger}ms`;
      c.addEventListener("animationend", (e) => { if (e.animationName === "fud-dpbn-deal" || e.animationName === "fud-dpbn-fade") c.classList.remove("is-deal"); });
    }
    c.addEventListener("click", () => onCardClick(b.id, c));
    cardsEl.appendChild(c);
    return c;
  });
  const pipsEl = root.querySelector(".bn-pips");
  if (!now) pipsEl.style.animationDelay = `${T.dealAt + (st.pair.length - 1) * T.dealStagger + T.deal + T.pipsAfter}ms`;
  const pips = {};
  for (const h of st.heroes) {
    const p = document.createElement("div");
    p.className = "bn-pip";
    p.dataset.actorId = h.actorId;
    p.title = h.name;
    p.innerHTML = `<div class="f"></div><div class="st"></div>`;
    if (h.img) p.querySelector(".f").style.backgroundImage = `url("${String(h.img).replace(/"/g, "%22")}")`;
    pipsEl.appendChild(p);
    pips[h.actorId] = p;
  }
  const dim = root.querySelector(".g-dim"), vig = root.querySelector(".dp-vig");
  if (now) { dim.classList.add("on", "now"); vig.classList.add("on", "now"); }
  else requestAnimationFrame(() => requestAnimationFrame(() => { dim.classList.add("on"); vig.classList.add("on"); }));
  return { root, cards, pips };
}

/** Open (or re-sync) the layer from the host's state. Same id = merge, never re-intro. */
export function openLayer(st, { now = false } = {}) {
  if (!st?.id || !Array.isArray(st.pair) || !Array.isArray(st.heroes)) return null;
  if (L && L.id === st.id) {
    for (const a of st.chosen ?? []) markChosen(st.id, a, { quiet: true });
    return L;
  }
  if (L) closeLayer(L.id, { animate: false });
  L = { id: st.id, st: { ...st, chosen: [...(st.chosen ?? [])] }, chosen: new Set(), armed: null, gmPending: new Map(), gmArmed: null, phase: "pick", timers: [], lastPick: null };
  Object.assign(L, build(L.st, { now }));
  for (const a of st.chosen ?? []) markChosen(st.id, a, { quiet: true });
  paint();
  return L;
}

function paint() {
  if (!L) return;
  const gm = viewerIsGm();
  const mine = myHeroes();
  const can = L.phase === "pick" && !!(gm ? L.gmArmed : L.armed);
  for (const c of L.cards) {
    c.classList.toggle("can", can);
    const idle = !can && !L.lastPick;
    c.classList.toggle("dis", idle && (gm || !mine.length || L.phase !== "pick" || mine.every((h) => L.chosen.has(h.actorId))));
    if (can) c.classList.remove("sel", "sunk");
  }
  const curId = gm ? L.gmArmed : (mine.length > 1 ? L.armed?.actorId : null);
  for (const [actorId, p] of Object.entries(L.pips)) {
    p.classList.toggle("cur", L.phase === "pick" && actorId === curId && !L.chosen.has(actorId));
    let a = p.querySelector(".ans");
    const want = gm && L.phase === "pick" && L.gmPending.has(actorId) && !L.chosen.has(actorId);
    if (want && !a) {
      a = document.createElement("a");
      a.className = "ans";
      a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); armGm(actorId); });
      p.appendChild(a);
    }
    if (!want && a) a.remove();
    if (want) { a.classList.toggle("on", L.gmArmed === actorId); a.textContent = L.gmArmed === actorId ? "Answering…" : "Answer"; }
  }
}

function armGm(actorId) {
  if (!L || L.phase !== "pick" || !L.gmPending.has(actorId)) return;
  L.gmArmed = L.gmArmed === actorId ? null : actorId;
  L.lastPick = null;
  paint();
}

function onCardClick(optionId, card) {
  if (!L || L.phase !== "pick") return;
  const gm = viewerIsGm();
  const pick = gm ? (L.gmArmed ? { actorId: L.gmArmed, finish: L.gmPending.get(L.gmArmed) } : null) : L.armed;
  if (!pick?.finish) return;
  L.lastPick = optionId;
  pick.finish(optionId);   // disarms (repaints without "can")
  markChosen(L.id, pick.actorId);
  for (const c of L.cards) { c.classList.remove("can", "dis", "sel", "sunk"); }
  void card.offsetWidth;
  card.classList.add("sel");
  for (const c of L.cards) if (c !== card) c.classList.add("sunk");
  // The GM's cards go back to disabled once the pop and the sink have played.
  if (gm) {
    const lay = L;
    later(T.pop + T.sink, () => {
      if (L !== lay || lay.phase !== "pick" || lay.lastPick !== optionId || lay.gmArmed) return;
      lay.lastPick = null;
      for (const c of lay.cards) c.classList.remove("sel", "sunk");
      paint();
    });
  }
}

/** A hero has chosen (the choice itself stays hidden). check_ready, once per hero. */
export function markChosen(id, actorId, { quiet = false } = {}) {
  if (!L || L.id !== id || !L.pips[actorId] || L.chosen.has(actorId)) return;
  L.chosen.add(actorId);
  L.pips[actorId].classList.add("ok");
  if (!quiet) { try { playSfx(SFX.chosen.url, SFX.chosen.vol); } catch { /* cosmetic */ } }
  paint();
}

function tokenCentre(tokenUuid) {
  let t = null;
  try { t = globalThis.fromUuidSync?.(tokenUuid)?.object ?? null; } catch { t = null; }
  if (!t) return null;
  try {
    const S = globalThis.FUCompanion?.api?.battleStage3d;
    const b = S?.drawnMeshBounds?.(t) ?? t.mesh?.getBounds?.();
    if (b && b.width > 0) return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const c = canvas.stage.worldTransform.apply(new PIXI.Point(t.center.x, t.center.y));
    return { x: c.x, y: c.y };
  } catch { return null; }
}

/** Everyone has picked: show each burden, a dark burst on each hero, then fade out. Resolves when the exit starts + the UI fade. */
export function revealLayer(id, picks = {}) {
  if (!L || L.id !== id || L.phase !== "pick") return Promise.resolve(false);
  L.phase = "reveal";
  for (const fin of L.gmPending.values()) { try { fin(null); } catch { /* */ } }
  L.gmPending.clear(); L.gmArmed = null;
  if (L.armed) { try { L.armed.finish(null); } catch { /* */ } }
  paint();
  const heroes = L.st.heroes;
  const nameOf = (optId) => L.st.pair.find((b) => b.id === optId)?.name ?? "";
  const lay = L;
  heroes.forEach((h, i) => later(i * T.revealStagger, () => {
    const p = lay.pips[h.actorId];
    if (!p) return;
    lay.chosen.add(h.actorId);
    p.classList.add("ok", "rev");
    p.querySelector(".st").textContent = nameOf(picks[h.actorId]);
    try { playSfx(SFX.reveal.url, SFX.reveal.vol); } catch { /* cosmetic */ }
    const at = h.tokenUuid ? tokenCentre(h.tokenUuid) : null;
    if (at) {
      const b = document.createElement("div");
      b.className = "g-burst";
      b.style.left = `${Math.round(at.x)}px`;
      b.style.top = `${Math.round(at.y)}px`;
      lay.root.appendChild(b);
      later(T.burst + 50, () => b.remove());
    }
  }));
  const exitAt = heroes.length * T.revealStagger + T.hold;
  later(exitAt, () => exitLayer(lay));
  return new Promise((res) => setTimeout(() => res(true), exitAt + T.uiFade));
}

function exitLayer(lay) {
  if (!lay?.root?.isConnected) return;
  lay.phase = "out";
  lay.cards.forEach((c, i) => { c.classList.remove("is-deal"); c.style.animationDelay = `${i * T.flipStagger}ms`; });
  lay.root.classList.add("is-out");
  setTimeout(() => {
    try { lay.root.remove(); } catch { /* */ }
    for (const id of lay.timers) clearTimeout(id);
    if (L === lay) L = null;
  }, Math.max(T.vigOut, T.uiFade, T.flipOut + T.flipStagger * lay.cards.length) + 50);
}

/** Tear down (battle stopped, or the host closed it). animate = the normal exit fade. */
export function closeLayer(id = null, { animate = true } = {}) {
  if (!L || (id && L.id !== id)) return;
  const lay = L;
  for (const fin of lay.gmPending.values()) { try { fin(null); } catch { /* */ } }
  lay.gmPending.clear();
  if (lay.armed) { try { lay.armed.finish(null); } catch { /* */ } }
  if (lay.phase === "reveal" || lay.phase === "out") return;   // the reveal fades itself out
  if (animate) { exitLayer(lay); return; }
  for (const t of lay.timers) clearTimeout(t);
  try { lay.root.remove(); } catch { /* */ }
  L = null;
}

/**
 * One hero's pick on this client: a player's own hero (gm: false) arms the cards;
 * the GM's copy (gm: true) puts "Answer" under the hero's pip. Resolves with the
 * option id, or null when cancelled (the other side answered, the battle ended).
 */
export function awaitBenedictionPick({ st, actorId, gm = false, externalCancel = null } = {}) {
  if (st && (!L || L.id !== st.id)) openLayer(st, { now: true });
  if (!L || L.phase !== "pick" || !L.pips[actorId]) return Promise.resolve(null);
  if (L.chosen.has(actorId)) return Promise.resolve(null);
  const lay = L;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (gm) {
        if (lay.gmPending.get(actorId) === finish) lay.gmPending.delete(actorId);
        if (lay.gmArmed === actorId) lay.gmArmed = null;
      } else if (lay.armed?.finish === finish) {
        lay.armed = null;
        setPlateAsked("draconic-presence", false);
      }
      if (L === lay) paint();
      resolve(v ?? null);
    };
    if (gm) lay.gmPending.set(actorId, finish);
    else {
      if (lay.armed) { try { lay.armed.finish(null); } catch { /* */ } }
      lay.armed = { actorId, finish };
      lay.lastPick = null;
      setPlateAsked("draconic-presence", true);
    }
    paint();
    if (externalCancel && typeof externalCancel.then === "function") externalCancel.then(() => finish(null), () => finish(null));
  });
}

// ── host side (the GM running the event) ─────────────────────────────────────
let _hostSt = null;

function send(msg) {
  try { game.socket?.emit?.(SOCKET, { type: MSG, ...msg }); } catch (e) { console.warn("[DraconicPresence:view] broadcast failed", e); }
}

export const host = {
  /** Show the layer everywhere. st = { id, pair: [{id, name, text}], heroes: [{actorId, name, img, tokenUuid, ownerId}] } */
  open(st) {
    _hostSt = { ...st, chosen: [...(st.chosen ?? [])] };
    send({ op: "open", st: _hostSt });
    openLayer(_hostSt);
  },
  snapshot() { return _hostSt ? { ..._hostSt, chosen: [..._hostSt.chosen] } : null; },
  chosen(actorId) {
    if (!_hostSt) return;
    if (!_hostSt.chosen.includes(actorId)) _hostSt.chosen.push(actorId);
    send({ op: "chosen", id: _hostSt.id, actorId });
    markChosen(_hostSt.id, actorId);
  },
  async reveal(picks) {
    if (!_hostSt) return false;
    const id = _hostSt.id;
    _hostSt = null;
    send({ op: "reveal", id, picks });
    return revealLayer(id, picks);
  },
  close() {
    const id = _hostSt?.id ?? L?.id ?? null;
    _hostSt = null;
    if (!id) return;
    send({ op: "close", id });
    closeLayer(id);
  },
};

function onMsg(m) {
  if (m?.type !== MSG) return;
  try {
    if (m.op === "open") openLayer(m.st, { now: !!m.late });
    else if (m.op === "chosen") markChosen(m.id, m.actorId);
    else if (m.op === "reveal") revealLayer(m.id, m.picks ?? {});
    else if (m.op === "close") closeLayer(m.id);
    // A client that (re)loaded mid-pick asks; the host answers with the live state.
    else if (m.op === "get" && _hostSt && game.user?.isGM) send({ op: "open", st: _hostSt, late: true });
  } catch (e) { console.warn("[DraconicPresence:view] message failed", e); }
}

/** Test hooks (the runner has one client). */
export const _test = {
  viewAs(userId = null) { _viewAs = userId || null; paint(); },
  apply: onMsg,
  state: () => (L ? { id: L.id, phase: L.phase, chosen: [...L.chosen], armed: L.armed?.actorId ?? null, gmPending: [...L.gmPending.keys()], gmArmed: L.gmArmed } : null),
};

globalThis.Hooks?.once?.("ready", () => {
  game.socket?.on?.(SOCKET, onMsg);
  if (!game.user?.isGM) send({ op: "get" });
});
