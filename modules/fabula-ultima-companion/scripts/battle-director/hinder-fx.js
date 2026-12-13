// hinder-fx.js — the Hinder hit, on every client (approved mockup
// ux-batch-1213, tab "1. HINDER", step "Hinder lands: new visuals").
//
// Timeline (ms from the land message; mockup values, ported as-is):
//      0  hand sigil over the caster (30 px above its centre) + Cursor_Confirm .3
//    500  binding ring closes on the target
//   1050  burst on the target + a small screen shake + Down1 .55
//   1350  the status the Hinder applied pops ("+Slow"), in the game's own
//         status-pop style (status-pop.js), + trait_down1 .35
//
// The status lands BEFORE the visuals (the player picks it inside RESOLVE), so
// the acting GM first asks every client to HOLD the target's status pops
// (hold), resolves, then sends land; each client shows what it held at 1350.
//
// Drawing: DOM overlay in client px over the rendered sprite (unit-anchors.js
// spriteRect, which follows the battle 3D stage's drawn body), re-placed every
// frame so a moving camera carries it. Display only; no document writes.

import { log, warn } from "./logger.js";
import { playSfx } from "./director-sfx.js";
import { spriteRect } from "./unit-anchors.js";
import { holdPops, releasePops } from "./status-pop.js";

const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_DIRECTOR_HINDER_FX";
const STYLE_ID = "fud-hinder-fx-style";
const ROOT_ID = "fud-hinder-fx-root";
const SND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const SFX = Object.freeze({
  hand:  { url: SND + "Cursor_Confirm.mp3",      vol: 0.3  },
  burst: { url: SND + "Soundboard/Down1.ogg",    vol: 0.55 },
  pop:   { url: SND + "trait_down1.wav",         vol: 0.35 },
});
const T = Object.freeze({ chain: 500, burst: 1050, pop: 1350 });
const HAND_LIFT = 30;          // px above the caster's centre
const HOLD_MS = 120000;        // a lost "land" still lets the held pops out

let _socket = null;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
#${ROOT_ID} { position: fixed; left: 0; top: 0; width: 0; height: 0; pointer-events: none; z-index: 99990; }
#${ROOT_ID} > div { position: absolute; pointer-events: none; }
.fud-hfx-hand { width:74px; height:74px; margin:-37px 0 0 -37px; border-radius:18px; background:radial-gradient(circle,#ffb18f,#c44a2a 62%,#6d1f10); color:#fff; display:grid; place-items:center; font:900 38px "Signika",sans-serif; box-shadow:0 0 24px 6px rgba(196,74,42,.7); animation:fudHfxHandpop .9s ease-out forwards; }
@keyframes fudHfxHandpop { 0% { transform:scale(.2); opacity:0; } 30% { transform:scale(1.15); opacity:1; } 60% { transform:scale(1); } 100% { transform:scale(1.4); opacity:0; } }
.fud-hfx-chain { width:220px; height:220px; margin:-110px 0 0 -110px; border-radius:50%; border:5px dotted #e2603e; box-shadow:0 0 22px rgba(226,96,62,.65); animation:fudHfxBind 1.1s cubic-bezier(.2,.8,.2,1) forwards; }
@keyframes fudHfxBind { 0% { transform:scale(1.7) rotate(0); opacity:0; } 30% { opacity:1; } 70% { transform:scale(.62) rotate(140deg); opacity:1; } 100% { transform:scale(.55) rotate(170deg); opacity:0; } }
.fud-hfx-burst { width:40px; height:40px; margin:-20px 0 0 -20px; border-radius:50%; border:6px solid #c44a2a; animation:fudHfxBurst .7s ease-out forwards; }
@keyframes fudHfxBurst { 0% { transform:scale(.4); opacity:1; } 100% { transform:scale(6); opacity:0; border-width:1px; } }
.fud-hfx-shake { animation:fudHfxShake .32s linear; }
@keyframes fudHfxShake { 0%,100% { transform:translate(0,0); } 20% { transform:translate(-7px,3px); } 40% { transform:translate(6px,-4px); } 60% { transform:translate(-5px,2px); } 80% { transform:translate(4px,-2px); } }
`;
  document.head.appendChild(st);
}

function rootEl() {
  ensureStyle();
  let root = document.getElementById(ROOT_ID);
  if (!root) { root = document.createElement("div"); root.id = ROOT_ID; document.body.appendChild(root); }
  return root;
}

function tokenOf(uuid) {
  if (!uuid) return null;
  try { const d = fromUuidSync(uuid); return d?.object ?? null; } catch { return null; }
}
const shown = (t) => !!(t && !t.destroyed && t.visible && !t.document?.isSecret);

// Centre of the rendered sprite in client px.
function centreOf(token) {
  const r = spriteRect(token);
  return r ? { x: r.cx, y: r.top + r.height / 2 } : null;
}

// One overlay piece riding on a token for `ms`.
function pieceOn(token, cls, ms, { dy = 0, html = "" } = {}) {
  const p = centreOf(token);
  if (!p) return null;
  const el = document.createElement("div");
  el.className = cls;
  if (html) el.textContent = html;
  const place = (q) => { el.style.left = `${Math.round(q.x)}px`; el.style.top = `${Math.round(q.y + dy)}px`; };
  place(p);
  rootEl().appendChild(el);
  const follow = () => {
    if (!el.isConnected || token.destroyed) return;
    const q = centreOf(token);
    if (q) place(q);
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  setTimeout(() => el.remove(), ms);
  return el;
}

// The mockup shakes the whole stage: here the board canvas and this overlay.
function shake() {
  const els = [canvas?.app?.view, document.getElementById(ROOT_ID)].filter(Boolean);
  for (const el of els) {
    el.classList.remove("fud-hfx-shake");
    void el.offsetWidth;
    el.classList.add("fud-hfx-shake");
    setTimeout(() => el.classList.remove("fud-hfx-shake"), 360);
  }
}

/** THIS client: hold the target's status pops until the land plays. */
export function holdHinderPopsLocal({ targetTokenUuid } = {}) {
  const t = tokenOf(targetTokenUuid);
  const id = t?.id ?? String(targetTokenUuid ?? "").split(".Token.").pop();
  if (id) holdPops(id, HOLD_MS);
}

/** THIS client: play the Hinder hit. Resolves when the last piece is placed. */
export async function playHinderLandLocal({ casterTokenUuid, targetTokenUuid } = {}) {
  ensureStyle();
  const caster = tokenOf(casterTokenUuid);
  const target = tokenOf(targetTokenUuid);
  const targetId = target?.id ?? String(targetTokenUuid ?? "").split(".Token.").pop();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const t0 = performance.now();
  const at = async (ms) => { const d = ms - (performance.now() - t0); if (d > 0) await wait(d); };
  try {
    if (shown(caster)) pieceOn(caster, "fud-hfx-hand", 900, { dy: -HAND_LIFT, html: "✋" });
    playSfx(SFX.hand.url, SFX.hand.vol);
    await at(T.chain);
    if (shown(target)) pieceOn(target, "fud-hfx-chain", 1100);
    await at(T.burst);
    if (shown(target)) pieceOn(target, "fud-hfx-burst", 700);
    shake();
    playSfx(SFX.burst.url, SFX.burst.vol);
    await at(T.pop);
  } catch (e) { warn("[HinderFx] land threw", e); }
  // Always let the held pops out, even if a piece above failed.
  const n = targetId ? releasePops(targetId) : 0;
  if (n) { try { playSfx(SFX.pop.url, SFX.pop.vol); } catch { /* cosmetic */ } }
  return { popped: n };
}

function onMessage(msg = {}) {
  if (msg.op === "hold") return holdHinderPopsLocal(msg);
  if (msg.op === "land") { playHinderLandLocal(msg); return; }
}
function send(msg) {
  try { onMessage(msg); } catch (e) { warn("[HinderFx] local handle threw", e); }
  try { _socket?.executeForOthers?.(ACTION, msg); } catch (e) { warn("[HinderFx] broadcast failed", e); }
}

/** Acting GM, before RESOLVE applies the status: every client holds the target's pops. */
export function broadcastHinderHold({ targetTokenUuid } = {}) {
  if (!targetTokenUuid) return;
  send({ op: "hold", targetTokenUuid });
}

/** Acting GM, after the status landed: every client plays the hit. */
export function broadcastHinderLand({ casterTokenUuid, targetTokenUuid } = {}) {
  send({ op: "land", casterTokenUuid: casterTokenUuid ?? null, targetTokenUuid: targetTokenUuid ?? null });
}

/** ms from the land message until the status pops (for a caller that waits on it). */
export const HINDER_POP_AT_MS = T.pop;

export function initHinderFx() {
  try {
    if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
      _socket = socketlib.registerModule(MODULE_ID);
      _socket.register(ACTION, (msg) => { try { onMessage(msg); } catch (e) { warn("[HinderFx] message threw", e); } });
    }
    globalThis.FUCompanion = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    globalThis.FUCompanion.api.hinderFx = { playHinderLandLocal, holdHinderPopsLocal, broadcastHinderHold, broadcastHinderLand };
    log("[HinderFx] ready");
  } catch (e) { warn("[HinderFx] init failed", e); }
}
