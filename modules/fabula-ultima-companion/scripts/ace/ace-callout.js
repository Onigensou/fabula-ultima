/**
 * Ace of Cards — the result callout (user 12-16: "if gameplay is happening the user needs to see it").
 * ---------------------------------------------------------------------------
 * A deck mechanic that resolves on its own (Trap Card's flip) must never leave the table wondering which card came up.
 * The client that resolves it (the GM's, inside the reaction chain) calls showTrapCallout after the flip's animation
 * lands; socketlib sends it to EVERY client (the Ace's player, the other players, the stream Spectator, the GM) and each
 * shows the same callout: top centre, under the round counter, ~3.5 s, jelly in and out.
 *
 *   Trap Card · Farin
 *   Declared [♥ Fire]  →  Flipped [5♦ Air]
 *   No match. It goes to the discard.  |  Sprung! Cast a spell for free (up to 20 MP).  |  Joker! …
 *
 * A match plays Bell3 (the cheerful ding); a miss adds no sound (the flip animation has its own).
 */
import * as R from "./ace-rules.js";

const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_ACE_CALLOUT";
const TAG = "[FU Ace]";
const ROOT_ID = "fu-ace-callout";
const HOLD_MS = 3500;
const DING = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Bell3.ogg";
const SUITC = { D: "#3fae86", C: "#a07a2c", H: "#d5452f", S: "#3f86c8", J: "#c99a3c" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CSS = `
#${ROOT_ID} { position: fixed; left: 50%; top: 118px; transform: translateX(-50%); z-index: 9000; display: grid; gap: 10px; justify-items: center; pointer-events: none;
  font-family: Inter, Signika, "Segoe UI", sans-serif; }
#${ROOT_ID} .acc { display: grid; gap: 10px; min-width: 340px; padding: 12px 18px 12px; border-radius: 16px; color: #f6ead0;
  background: radial-gradient(120% 100% at 50% 30%, #2a3166 0, #18204a 100%);
  box-shadow: 0 0 0 2px #1a0a0e, 0 0 0 4px #d9b45a, 0 0 0 6px #1a0a0e, 0 14px 34px rgba(0,0,0,.55);
  animation: accIn .5s cubic-bezier(.3,1.5,.5,1) both; }
#${ROOT_ID} .acc.out { animation: accOut .35s ease-in both; }
#${ROOT_ID} .hd { display: flex; align-items: center; gap: 10px; }
#${ROOT_ID} .hd img { width: 34px; height: 34px; border-radius: 8px; border: 0; box-shadow: 0 0 0 2px #d9b45a; }
#${ROOT_ID} .hd b { display: block; font-size: 16px; font-weight: 800; color: #f3dc94; letter-spacing: .02em; line-height: 1.1; }
#${ROOT_ID} .hd span { font-size: 12px; opacity: .8; }
#${ROOT_ID} .row { display: flex; align-items: center; justify-content: center; gap: 16px; }
#${ROOT_ID} .slot { display: grid; justify-items: center; gap: 5px; }
#${ROOT_ID} .lbl { font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; opacity: .7; }
#${ROOT_ID} .suit { display: grid; place-items: center; width: 58px; height: 58px; border-radius: 50%; background: #fbf6ea; color: var(--sc);
  box-shadow: 0 0 0 3px var(--sc), 0 4px 10px rgba(0,0,0,.35); }
#${ROOT_ID} .suit b { font-size: 26px; line-height: 1; }
#${ROOT_ID} .suit i { font-style: normal; font-size: 10px; font-weight: 800; text-transform: uppercase; }
#${ROOT_ID} .arrow { font-size: 22px; color: #d9b45a; margin-top: 16px; }
#${ROOT_ID} .cardwrap { perspective: 500px; }
#${ROOT_ID} .card { position: relative; width: 58px; height: 80px; transform-style: preserve-3d; animation: accFlip .55s .25s cubic-bezier(.3,1.4,.5,1) both; }
#${ROOT_ID} .card > div { position: absolute; inset: 0; border-radius: 7px; backface-visibility: hidden; }
#${ROOT_ID} .card .back { background: repeating-linear-gradient(45deg, #18204a 0 5px, #24306a 5px 10px); box-shadow: inset 0 0 0 3px #d9b45a; }
#${ROOT_ID} .card .face { transform: rotateY(180deg); background: #fbf6ea; color: var(--sc); box-shadow: 0 0 0 2px var(--sc), 0 6px 12px rgba(0,0,0,.4);
  display: grid; place-items: center; align-content: center; gap: 0; }
#${ROOT_ID} .card .face .v { position: absolute; left: 6px; top: 3px; font-size: 15px; font-weight: 900; }
#${ROOT_ID} .card .face b { font-size: 30px; line-height: 1; }
#${ROOT_ID} .card .face i { font-style: normal; font-size: 10px; font-weight: 800; text-transform: uppercase; }
#${ROOT_ID} .card .face.jk { background: linear-gradient(135deg, #111 0 50%, #fbf6ea 50%); color: #d9b45a; text-shadow: 0 0 3px #000; }
#${ROOT_ID} .card .face.jk b { font-size: 24px; }
#${ROOT_ID} .res { text-align: center; font-size: 14px; font-weight: 700; padding: 6px 12px; border-radius: 10px; animation: accPop .45s .75s cubic-bezier(.3,1.6,.5,1) both; }
#${ROOT_ID} .res.miss { background: rgba(255,255,255,.08); color: #d8d2c4; }
#${ROOT_ID} .cards { display: flex; gap: 6px; }
#${ROOT_ID} .cards .card:nth-child(2) { animation-delay: .4s; } #${ROOT_ID} .cards .card:nth-child(3) { animation-delay: .55s; }
#${ROOT_ID} .cards.gone .card { animation: none; transform: rotateY(180deg); }
#${ROOT_ID} .cards.gone .cardwrap { opacity: .6; }
#${ROOT_ID} .cards.new .card .face { box-shadow: 0 0 0 2px var(--sc), 0 0 0 4px #f3dc94, 0 6px 12px rgba(0,0,0,.4); }
#${ROOT_ID} .res.hit { background: linear-gradient(180deg, #f3dc94, #d9b45a); color: #3a2a08; box-shadow: 0 0 14px rgba(243,220,148,.55); }
@keyframes accIn { 0% { opacity: 0; transform: translateY(-16px) scale(.85, 1.1); } 60% { opacity: 1; transform: translateY(3px) scale(1.05, .96); } 100% { transform: none; } }
@keyframes accOut { to { opacity: 0; transform: translateY(-10px) scale(.94); } }
@keyframes accFlip { 0% { transform: rotateY(0); } 70% { transform: rotateY(195deg) scale(1.08); } 100% { transform: rotateY(180deg); } }
@keyframes accPop { 0% { opacity: 0; transform: scale(.7, 1.2); } 60% { opacity: 1; transform: scale(1.06, .94); } 100% { transform: none; } }
@media (prefers-reduced-motion: reduce) { #${ROOT_ID} .acc, #${ROOT_ID} .res { animation: none !important; } #${ROOT_ID} .card { animation: none !important; transform: rotateY(180deg); } }
`;

function rootEl() {
  if (!document.getElementById(`${ROOT_ID}-css`)) { const st = document.createElement("style"); st.id = `${ROOT_ID}-css`; st.textContent = CSS; document.head.appendChild(st); }
  let el = document.getElementById(ROOT_ID);
  if (!el) { el = document.createElement("div"); el.id = ROOT_ID; document.body.appendChild(el); }
  return el;
}

function suitChip(suit, pairing) {
  const el = pairing?.[suit] ?? R.DEFAULT_PAIRING[suit];
  return `<span class="suit" style="--sc:${SUITC[suit] ?? "#888"}"><b>${R.GLYPH[suit] ?? "?"}</b><i>${esc(R.EL_LABEL[el] ?? "")}</i></span>`;
}
function cardFace(id, pairing) {
  const c = R.card(id);
  if (!c) return `<div class="face">?</div>`;
  if (!c.v) return `<div class="face jk" style="--sc:${SUITC.J}"><b>★</b><i>Joker</i></div>`;
  const el = pairing?.[c.s] ?? R.DEFAULT_PAIRING[c.s];
  return `<div class="face" style="--sc:${SUITC[c.s]}"><span class="v">${c.v}</span><b>${R.GLYPH[c.s]}</b><i>${esc(R.EL_LABEL[el] ?? "")}</i></div>`;
}

/** Draw one Trap Card callout on this client. msg = { actorName, icon, suit, pairing, cardId, sprung, cap } */
export function drawTrapCallout(msg = {}) {
  if (typeof document === "undefined") return;
  const joker = R.isJoker(msg.cardId);
  const res = !msg.sprung ? `<div class="res miss">No match. It goes to the discard.</div>`
    : `<div class="res hit">${joker ? "Joker!" : "Sprung!"} Cast a spell for free (up to ${Number(msg.cap) || 0} MP).</div>`;
  const box = document.createElement("div");
  box.className = "acc";
  box.innerHTML = `<div class="hd">${msg.icon ? `<img src="${esc(msg.icon)}" alt="">` : ""}<div><b>Trap Card</b><span>${esc(msg.actorName)}</span></div></div>`
    + `<div class="row"><div class="slot"><span class="lbl">Declared</span>${suitChip(msg.suit, msg.pairing)}</div><span class="arrow">→</span>`
    + `<div class="slot"><span class="lbl">Flipped</span><div class="cardwrap"><div class="card"><div class="back"></div>${cardFace(msg.cardId, msg.pairing)}</div></div></div></div>`
    + res;
  rootEl().appendChild(box);
  if (msg.sprung) setTimeout(() => { try { foundry.audio.AudioHelper.play({ src: DING, volume: 0.55, autoplay: true, loop: false }, false); } catch { /* no audio */ } }, 750);
  setTimeout(() => { box.classList.add("out"); setTimeout(() => box.remove(), 380); }, HOLD_MS);
}

const cardsRow = (ids, pairing, cls) => `<div class="cards ${cls}">${(ids || []).map((id) => `<div class="cardwrap"><div class="card"><div class="back"></div>${cardFace(id, pairing)}</div></div>`).join("")}</div>`;

/** Draw one Mulligan callout on this client. msg = { actorName, icon, pairing, returned, drawn } */
export function drawMullCallout(msg = {}) {
  if (typeof document === "undefined") return;
  const n = (msg.drawn || []).length;
  const box = document.createElement("div");
  box.className = "acc";
  box.innerHTML = `<div class="hd">${msg.icon ? `<img src="${esc(msg.icon)}" alt="">` : ""}<div><b>Mulligan</b><span>${esc(msg.actorName)}</span></div></div>`
    + `<div class="row"><div class="slot"><span class="lbl">Sent back</span>${cardsRow(msg.returned, msg.pairing, "gone")}</div><span class="arrow">→</span>`
    + `<div class="slot"><span class="lbl">Drew</span>${cardsRow(msg.drawn, msg.pairing, "new")}</div></div>`
    + `<div class="res miss">Redrew ${n} card${n === 1 ? "" : "s"}.</div>`;
  rootEl().appendChild(box);
  setTimeout(() => { box.classList.add("out"); setTimeout(() => box.remove(), 380); }, HOLD_MS);
}

/** The hand itself replays the redraw on this client (ace-hand.js showRedraw): the Ace's player above their plate, the
 *  others above the Ace's party card, the GM in the desk. */
async function showRedrawHere(msg) {
  const actor = msg.actorUuid ? fromUuidSync(msg.actorUuid) : null;
  if (!actor) return;
  const [{ handSpec }, { showRedraw }] = await Promise.all([import("./ace-play.js"), import("./ace-hand.js")]);
  const spec = { ...handSpec(actor, "redrew"), hand: msg.hand ?? [], deck: msg.deck ?? [], discard: msg.discard ?? [], returned: msg.returned ?? [], drawn: msg.drawn ?? [] };
  const own = !game.user?.isGM && actor.isOwner;
  await showRedraw({ spec, watch: !own });
}

function receive(msg = {}) {
  if (msg.kind === "mull") {
    try { drawMullCallout(msg); } catch (e) { console.warn(TAG, "mulligan callout failed", e); }
    showRedrawHere(msg).catch((e) => console.warn(TAG, "mulligan replay failed", e));
    return;
  }
  drawTrapCallout(msg);
}

let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { try { receive(msg); } catch (e) { console.warn(TAG, "callout failed", e); } });
  } catch (e) { console.warn(TAG, "callout socket failed", e); _socket = null; }
  return _socket;
}

/** The resolving client → every client (itself included). Falls back to a local draw without socketlib. */
export function showTrapCallout({ actor, suit, pairing, cardId, sprung, cap, icon = null } = {}) {
  const msg = { actorName: actor?.name ?? "", icon, suit, pairing, cardId, sprung: !!sprung, cap };
  const s = ensureSocket();
  try { if (s) return void s.executeForEveryone(ACTION, msg); } catch (e) { console.warn(TAG, "callout send failed", e); }
  drawTrapCallout(msg);
}

/** After a Mulligan: every client sees the callout and the hand replay the redraw. */
export function showMullResult({ actor, st, returned, drawn, icon = null } = {}) {
  const msg = { kind: "mull", actorName: actor?.name ?? "", actorUuid: actor?.uuid ?? null, icon, pairing: st?.pairing ?? null,
    returned, drawn, hand: st?.hand ?? [], deck: (st?.deck ?? []).slice().sort(), discard: st?.discard ?? [] };
  const s = ensureSocket();
  try { if (s) return void s.executeForEveryone(ACTION, msg); } catch (e) { console.warn(TAG, "mulligan send failed", e); }
  receive(msg);
}

Hooks.once("ready", () => { ensureSocket(); });
