// status-pop.js — status pop text and the pip flash bus (token status plan
// "G + E", 2026-10-27).
//
// POP: Foundry floats a plain "+(Name)" / "-(Name)" over a token whenever an
// effect with a status or a change is created, toggled or deleted
// (ActiveEffect#_displayScrollingStatus, run on EVERY client). In a battle we
// replace it: markers, Clocks and hidden effects pop nothing; debuffs, buffs
// and Ready abilities pop their icon and name over the head, tinted by tier,
// rising when gained and sinking when lost. Outside a battle the core text runs.
// A marker flagged `showAsStatus` (status-classifier.js) is classified as a
// debuff / buff, so it pops too. The wrapper pops on its own, without the core
// method's "has a status or a change" test, so a mark with neither still pops.
//
// DAMAGE TYPE (2026-12-21, approved mockup "Floralist UX r1", section D): a
// damage-type status (status-classifier.js retypeElementOf) pops the element
// instead of its own name: the element icon + "+Fire Damage" in the same face,
// and on gain a radial flash in the element's glow on the unit (RETYPE_LOOK in
// status-cues.js). Its token glow and HUD pip live elsewhere (status-cues.js,
// the classifier's buff tier).
//
// FLASH: "fuStatusFlash" { tokenUuid?, actorId?, name } asks the HUD pips and
// the NPC strip to flash the matching status (a Burn tick, a Ready spent).
// flashStatusLocal() fires it on this client; the GM broadcast lives in the
// passive card module (it already owns a socket to every client).
//
// Per client, display only.

import { log, warn } from "./logger.js";
import { classifyEffect, retypeElementOf, TIER } from "./status-classifier.js";
import { battleActive } from "./battle-focus.js";
import { headPoint, spriteRect } from "./unit-anchors.js";
import { DAMAGE } from "../linked-text/lt-terms.js";
import { RETYPE_LOOK } from "./status-cues.js";

const ROOT_ID = "fu-status-pop-root";
const STYLE_ID = "fu-status-pop-style";
const POP_MS = 1800;
const STACK_PX = 30;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const _stack = new Map();   // tokenId -> live pop count (so simultaneous pops stack upward)

function ensure() {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = `
#${ROOT_ID} { position: fixed; left: 0; top: 0; width: 0; height: 0; pointer-events: none; z-index: 100000; }
.fu-spop { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 6px; white-space: nowrap; pointer-events: none;
  font: 900 21px "Signika", sans-serif; color: #fff;
  text-shadow: -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 0 #000, 0 -2px 0 #000, 2px 0 0 #000, -2px 0 0 #000;
  animation: fuSpopUp ${POP_MS}ms ease-out forwards; }
.fu-spop img { width: 26px; height: 26px; border-radius: 5px; border: 2px solid var(--pc, #000); background: #3a3228; object-fit: cover; }
.fu-spop.t-debuff { --pc: #c4473a; } .fu-spop.t-buff { --pc: #2f9e6b; } .fu-spop.t-ready { --pc: #e2b34a; color: #ffe08a; }
.fu-spop.is-off { color: #d9d2c4; animation-name: fuSpopDown; }
.fu-spop > i { color: var(--el); font-size: 26px; text-shadow: 0 0 10px var(--gl); filter: drop-shadow(0 0 4px var(--gl)) drop-shadow(0 1px 0 #000); }
.fu-spop-flash { position: absolute; border-radius: 50%; pointer-events: none; mix-blend-mode: screen;
  background: radial-gradient(circle, var(--gl), transparent 65%); animation: fuSpopFlash ${RETYPE_LOOK.flashS}s ease-out forwards; }
@keyframes fuSpopFlash { 0% { opacity: 0; transform: scale(.4); } 30% { opacity: 1; } 100% { opacity: 0; transform: scale(1.4); } }
@keyframes fuSpopUp { 0% { opacity: 0; transform: translate(-50%, 10px) scale(.8); } 12% { opacity: 1; transform: translate(-50%, 0) scale(1.08); }
  22% { transform: translate(-50%, -4px) scale(1); } 78% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -48px); } }
@keyframes fuSpopDown { 0% { opacity: 0; transform: translate(-50%, 0); } 14% { opacity: 1; } 78% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, 32px); } }
`;
    document.head.appendChild(st);
  }
  let root = document.getElementById(ROOT_ID);
  if (!root) { root = document.createElement("div"); root.id = ROOT_ID; document.body.appendChild(root); }
  return root;
}

/** Pop a status name over a token's head (screen-snapshot, like damage numbers). */
export function popOnToken(token, { text, img, tier = TIER.BUFF, off = false, element = null } = {}) {
  const view = canvas?.app?.view;
  if (!token || token.destroyed || !view || !token.visible) return;
  const root = ensure();
  const n = (_stack.get(token.id) ?? 0) + 1;
  _stack.set(token.id, n);
  setTimeout(() => _stack.set(token.id, Math.max(0, (_stack.get(token.id) ?? 1) - 1)), 700);
  const pt = headPoint(token);   // the RENDERED sprite's top (unit-anchors.js)
  if (!pt) return;
  const el = document.createElement("div");
  el.className = `fu-spop t-${tier}${off ? " is-off" : ""}`;
  const dmg = element ? DAMAGE[element] : null;
  if (dmg) { el.style.setProperty("--el", dmg.color); el.style.setProperty("--gl", dmg.glow); }
  el.innerHTML = dmg ? `<i class="fa-solid ${dmg.fa}"></i><span>${esc(text)}</span>`
    : `${img ? `<img src="${esc(img)}" alt="">` : ""}<span>${esc(text)}</span>`;
  if (dmg && !off) flashOnToken(token, root, dmg);
  const lift = 6 + (n - 1) * STACK_PX;
  el.style.left = `${Math.round(pt.x)}px`;
  el.style.top = `${Math.round(pt.y - lift)}px`;
  root.appendChild(el);
  // Ride on the token while it shows, so a pop follows a unit being moved
  // (a Grappled unit dragged to its grappler, grapple-hold.js).
  const follow = () => {
    if (!el.isConnected || token.destroyed) return;
    const p = headPoint(token);
    if (p) { el.style.left = `${Math.round(p.x)}px`; el.style.top = `${Math.round(p.y - lift)}px`; }
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  setTimeout(() => el.remove(), POP_MS + 100);
}

// The apply-moment flash of a damage-type status: a radial glow on the sprite centre.
function flashOnToken(token, root, dmg) {
  const r = spriteRect(token);
  if (!r) return;
  const S = RETYPE_LOOK.flashPx;
  const f = document.createElement("div");
  f.className = "fu-spop-flash";
  f.style.cssText = `--gl:${dmg.glow};left:${Math.round(r.cx - S / 2)}px;top:${Math.round(r.top + r.height / 2 - S / 2)}px;width:${S}px;height:${S}px`;
  root.appendChild(f);
  setTimeout(() => f.remove(), RETYPE_LOOK.flashS * 1000 + 100);
}

/** "+Fire Damage" for a damage-type status, else null. */
export function retypePopText(el, enabled) {
  const k = String(el ?? "");
  return k ? `${enabled ? "+" : "−"}${k.charAt(0).toUpperCase()}${k.slice(1)} Damage` : null;
}

// ── Pop hold ────────────────────────────────────────────────────────────────
// A presentation that owns the moment a status lands (the Hinder visuals,
// hinder-fx.js) holds a token's pops while it plays, then shows them on its own
// beat. tokenId -> { pops: [...], timer }. The hold lapses on its own after
// `ms` and shows what it held, so a lost release never swallows a pop.
const _holds = new Map();

/** Hold this token's status pops on THIS client until releasePops (or `ms`). */
export function holdPops(tokenId, ms = 120000) {
  if (!tokenId) return;
  const prior = _holds.get(tokenId);
  if (prior) clearTimeout(prior.timer);
  const pops = prior?.pops ?? [];
  const timer = setTimeout(() => releasePops(tokenId), Math.max(1000, Number(ms) || 120000));
  _holds.set(tokenId, { pops, timer });
}

/** End the hold and pop what it held, in order. Returns how many popped. */
export function releasePops(tokenId) {
  const h = _holds.get(tokenId);
  if (!h) return 0;
  _holds.delete(tokenId);
  clearTimeout(h.timer);
  const token = canvas?.tokens?.get?.(tokenId) ?? null;
  for (const p of h.pops) { try { popOnToken(token, p); } catch (e) { warn("[StatusPop] held pop failed", e); } }
  return h.pops.length;
}

/** Flash a status pip / tile / chip on THIS client. */
export function flashStatusLocal({ tokenUuid = null, actorId = null, name = "" } = {}) {
  try { Hooks.callAll("fuStatusFlash", { tokenUuid, actorId, name: String(name ?? "").trim().toLowerCase() }); }
  catch (e) { warn("[StatusPop] flash failed", e); }
}

function wrapScrollingStatus() {
  const proto = (CONFIG.ActiveEffect?.documentClass ?? globalThis.ActiveEffect)?.prototype;
  const orig = proto?._displayScrollingStatus;
  if (typeof orig !== "function" || orig.__fuStatusPop) return;
  const wrapped = function (enabled) {
    if (!battleActive()) return orig.call(this, enabled);
    let tier;
    try { tier = classifyEffect(this); } catch { return orig.call(this, enabled); }
    if (tier === TIER.MARKER || tier === TIER.RESOURCE || tier === TIER.HIDDEN) return;
    let element = null;
    try { element = retypeElementOf(this); } catch { /* */ }
    let tokens = [];
    try { tokens = this.target?.getActiveTokens?.(true) ?? []; } catch { /* */ }
    for (const t of tokens) {
      if (!t?.visible || t.document?.isSecret) continue;
      const pop = element
        ? { text: retypePopText(element, enabled), img: null, tier, off: !enabled, element }
        : { text: `${enabled ? "+" : "−"}${this.name}`, img: this.img, tier, off: !enabled };
      const hold = _holds.get(t.id);
      if (hold) { hold.pops.push(pop); continue; }
      popOnToken(t, pop);
    }
  };
  wrapped.__fuStatusPop = true;
  proto._displayScrollingStatus = wrapped;
}

export function initStatusPop() {
  wrapScrollingStatus();
  globalThis.FUCompanion = globalThis.FUCompanion || {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
  globalThis.FUCompanion.api.statusPop = { popOnToken, flashStatusLocal, holdPops, releasePops };
  log("[StatusPop] ready");
}
