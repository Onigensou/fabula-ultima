/**
 * Gourmet — the Kitchen window (approved mockup: class-design/gourmet, r2 "Kitchen sandbox").
 * ---------------------------------------------------------------------------
 * Opens on the cook's client (remote-pick kind GOURMET_KITCHEN; the GM races an identical copy). The player puts
 * 2-3 ingredients (4 with All You Can Eat) on the counter by click or drag, orders / leaves out the pairs, picks
 * Serve or Strike, and presses Cook. New pairs roll their d12 HERE (the discovery panel), one after another.
 *
 * Nothing is written: the window returns a PLAN, the GM re-checks it with planCook() at the pay step and writes it.
 *   openKitchen({ spec, externalCancel }) → Promise<plan | null>
 *   spec = { actorName, actorImg, state, skills, lv, conflict, ip, mp, sceneKey, title? }
 *   plan = { mode, counter, season, order, off, spec, specOn, extra, knife, learned:[{key,roll,pick}], name, icon, dishId }
 *
 * Jelly motion (decision 12): this window's own CSS only.
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";
import { sendKitchenWatch } from "./gourmet-kitchen-watch.js";
import { hostClassHud } from "../shared/class-hud-host.js";
import { playPickupSfx, playDropSfx, warmIngredientSfx } from "./gourmet-sfx.js";   // sent in order, at once (the watcher imports this file lazily)

const ROOT_ID = "fu-gk-root";
const CSS_ID = "fu-gk-style";
const T = R.TASTES, TN = R.TNAME;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STATUS_RE = /\b(Dazed|Enraged|Poisoned|Shaken|Slow|Weak)\b/gi;   // picks are stored lower-case

let _linked = null, _tag = null, _gxCss = "";
async function linker() {
  if (_linked) return _linked;
  try { _linked = (await import("../linked-text/lt-render.js")).renderLinkedText; } catch { _linked = (s) => s; }
  try { const g = await import("./gourmet-fxtext.js"); _tag = g.tagEffect; _gxCss = g.GX_CSS; } catch { _tag = null; }
  return _linked;
}
/** In battle the owner's Kitchen sits above their own plate like every class HUD. Outside one (no plate) it takes the
 *  class HUDs' shared lower-right spot, never a dimmed window in the middle of the screen (user 12-17). */
/** The right edge a docked window may reach: the open chat sidebar, else the window. */
function rightEdge() {
  const sb = document.getElementById("sidebar");
  const r = sb && !sb.classList.contains("collapsed") ? sb.getBoundingClientRect() : null;
  return r?.width && r.left > 0 ? Math.min(window.innerWidth, r.left) : window.innerWidth;
}
function placeHost(root) {
  const host = root.querySelector(".host"); if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  root.classList.add("is-docked");
  if (!r?.width) {
    host.style.left = `${Math.round(Math.max(8, Math.min(924, rightEdge() - 736)))}px`;
    host.style.bottom = "186px"; host.style.scale = "";
    return;
  }
  const m = /matrix\(([^,]+)/.exec(getComputedStyle(unit.closest(".dhud-plate-root")).transform ?? "");
  const s = m ? Number(m[1]) || 1 : 1;
  let left = r.left + 66 * s;
  const bottom = window.innerHeight - r.bottom + 164 * s;
  left = Math.max(8, Math.min(left, rightEdge() - (720 * s + 16)));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}

/** Effect text with its status words as hover links (the game's tooltip; never inline explanations). */
const fx = (text) => (_linked ?? ((s) => s))((_tag ?? ((s) => s))(esc(text).replace(STATUS_RE, "@Status[$1]")));   // + element / attribute eye-catch (user 12-17)

function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 97; display: grid; place-items: center; background: rgba(12,10,8,.45); }
#${ROOT_ID} .gk { --ink:#3a3228; --soft:#6b5d4b; --g1:#d5b67a; --g2:#b7935a; width: 720px; max-width: 96vw; max-height: 94vh; overflow: auto;
  padding: 14px 16px 12px; border: 2px solid #7a6a55; border-radius: 14px; background: linear-gradient(180deg,#f6f1e6,#ebe3d0);
  box-shadow: 0 16px 48px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.5) inset; color: var(--ink);
  font-family: Inter, Signika, "Segoe UI", system-ui, sans-serif; display: grid; gap: 10px; }
#${ROOT_ID} .gk.intro { animation: gkIn .42s both; }
#${ROOT_ID} .gk * { box-sizing: border-box; }
#${ROOT_ID} .hd { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #7a6a55; padding-bottom: 8px; }
#${ROOT_ID} .hd img { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; }
#${ROOT_ID} .hd b { font: 900 15px Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; }
#${ROOT_ID} .hd .who { font-size: 12px; color: var(--soft); }
#${ROOT_ID} .hd .cap { margin-left: auto; font: 800 12px Inter, sans-serif; color: var(--soft); text-align: right; }
#${ROOT_ID} .lbl { font: 800 10.5px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--soft); margin-bottom: 5px; }
#${ROOT_ID} .jars { display: flex; flex-wrap: wrap; gap: 8px; }
#${ROOT_ID} .jar { position: relative; display: grid; justify-items: center; gap: 2px; width: 66px; padding: 6px 4px 5px; border-radius: 10px; cursor: pointer;
  border: 2px solid var(--tc); background: rgba(255,255,255,.55); font: inherit; color: inherit; user-select: none; touch-action: none; }
#${ROOT_ID} .jar:disabled { opacity: .4; cursor: not-allowed; }
#${ROOT_ID} .jar img { width: 30px; height: 30px; object-fit: contain; pointer-events: none; }
#${ROOT_ID} .jar .n { font: 800 15px Inter, sans-serif; font-variant-numeric: tabular-nums; line-height: 1; }
#${ROOT_ID} .jar .tn { font: 800 9.5px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--tc); }
#${ROOT_ID} .jar .pm { position: absolute; top: -9px; right: -8px; display: flex; gap: 2px; }
#${ROOT_ID} .jar .pm span { width: 22px; height: 18px; border-radius: 9px; display: grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; cursor: pointer; }
#${ROOT_ID} .dishes { display: flex; flex-wrap: nowrap; gap: 6px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: thin; }
#${ROOT_ID} .dishes > * { flex: none; }
#${ROOT_ID} .dish { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 4px; border-radius: 999px; background: rgba(255,255,255,.75);
  border: 1px solid rgba(122,106,85,.45); cursor: pointer; font: 700 12.5px Signika, Inter, sans-serif; touch-action: none; user-select: none; }
#${ROOT_ID} .dish.no { opacity: .45; cursor: not-allowed; }
#${ROOT_ID} .dish img { width: 26px; height: 26px; object-fit: contain; pointer-events: none; }
#${ROOT_ID} .dots { display: inline-flex; gap: 2px; } #${ROOT_ID} .dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--tc); }
#${ROOT_ID} .counter { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 4px; border-radius: 12px; }
#${ROOT_ID} .plus { font: 900 18px Inter, sans-serif; color: var(--soft); }
#${ROOT_ID} .slot { position: relative; width: 78px; height: 86px; border-radius: 12px; border: 2px dashed rgba(122,106,85,.55); display: grid; place-items: center;
  align-content: center; gap: 3px; background: rgba(255,255,255,.3); }
#${ROOT_ID} .slot.full { border: 2px solid var(--tc); background: rgba(255,255,255,.7); box-shadow: 0 0 0 3px color-mix(in srgb, var(--tc) 25%, transparent); cursor: pointer; touch-action: none; user-select: none; }
#${ROOT_ID} .slot.ayce { border-color: #d9a326; }
#${ROOT_ID} .slot img { width: 34px; height: 34px; object-fit: contain; pointer-events: none; }
#${ROOT_ID} .slot .tn { font: 800 10px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--tc); }
#${ROOT_ID} .slot .e { font-size: 11px; color: var(--soft); text-align: center; }
#${ROOT_ID} .slot .x { position: absolute; top: 3px; right: 6px; font-size: 11px; color: var(--soft); }
#${ROOT_ID} .slot .sp { position: absolute; bottom: -10px; left: 50%; transform: translateX(-50%); font: 800 9px Inter, sans-serif; padding: 1px 6px; border-radius: 8px;
  background: #fff3e6; border: 1px solid #b7935a; white-space: nowrap; cursor: pointer; }
#${ROOT_ID} .slot .sp.on { background: #3a3228; color: #ffd479; }
#${ROOT_ID} .slot.seasoned { box-shadow: 0 0 0 3px rgba(232,164,58,.55), 0 0 12px rgba(232,164,58,.6); }
#${ROOT_ID} .pairs { display: grid; gap: 6px; }
#${ROOT_ID} .pair { display: grid; grid-template-columns: 22px 170px minmax(0,1fr) auto; gap: 8px; align-items: center; padding: 6px 8px; border-radius: 8px;
  background: rgba(255,255,255,.6); border: 1px solid rgba(122,106,85,.35); font-size: 13px; }
#${ROOT_ID} .pair.unknown { background: repeating-linear-gradient(135deg, rgba(255,255,255,.65) 0 8px, rgba(235,227,208,.65) 8px 16px); }
#${ROOT_ID} .pair.off { opacity: .45; } #${ROOT_ID} .pair.off .ef { text-decoration: line-through; }
#${ROOT_ID} .pair .ord { font: 800 11px Inter, sans-serif; color: var(--soft); text-align: center; touch-action: none; user-select: none; }
#${ROOT_ID} .pair .pt { display: flex; gap: 4px; align-items: center; white-space: nowrap; }
#${ROOT_ID} .pair .ef small { color: var(--soft); }
#${ROOT_ID} .pair .ctl { display: flex; gap: 3px; }
#${ROOT_ID} .pair .ctl button { width: 26px; height: 26px; border-radius: 6px; border: 1px solid rgba(122,106,85,.6); background: #f2e8d3; cursor: pointer; font-size: 12px; padding: 0; line-height: 1; }
#${ROOT_ID} .pair .ctl button:disabled { opacity: .35; cursor: default; }
#${ROOT_ID} .pair .ctl button.on { background: #3a3228; color: #ffd479; }
#${ROOT_ID} .tl { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; }
#${ROOT_ID} .tl i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
#${ROOT_ID} .modes { display: flex; gap: 8px; flex-wrap: wrap; }
#${ROOT_ID} .mbtn { cursor: pointer; flex: 1 1 160px; display: grid; gap: 2px; text-align: left; padding: 8px 10px; border-radius: 9px; border: 2px solid rgba(122,106,85,.55);
  background: rgba(255,255,255,.5); font: inherit; color: inherit; }
#${ROOT_ID} .mbtn b { font: 900 12px Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase; }
#${ROOT_ID} .mbtn small { font-size: 12px; color: var(--soft); }
#${ROOT_ID} .mbtn[aria-pressed="true"] { border-color: var(--g2); background: #3a3228; color: #f6f1e6; box-shadow: 0 0 0 2px var(--g1); }
#${ROOT_ID} .mbtn[aria-pressed="true"] small { color: #d5c7a8; }
#${ROOT_ID} .opts { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; font-size: 13px; }
#${ROOT_ID} .opts label { display: inline-flex; gap: 6px; align-items: center; }
#${ROOT_ID} .step { display: inline-flex; gap: 4px; align-items: center; }
#${ROOT_ID} .step button { width: 24px; height: 24px; border-radius: 6px; border: 1px solid #7a6a55; background: #f2e8d3; cursor: pointer; padding: 0; line-height: 1; }
#${ROOT_ID} .step output { min-width: 18px; text-align: center; font-weight: 800; }
/* compact (user 12-17) */
#${ROOT_ID}#${ROOT_ID} .gk { padding: 8px 12px 9px; gap: 7px; }
#${ROOT_ID}#${ROOT_ID} .hd { gap: 8px; padding-bottom: 5px; }
#${ROOT_ID}#${ROOT_ID} .hd img { width: 24px; height: 24px; border-radius: 6px; }
#${ROOT_ID}#${ROOT_ID} .hd b { font-size: 13px; }
#${ROOT_ID}#${ROOT_ID} .hd .who { font-size: 12px; }
#${ROOT_ID}#${ROOT_ID} .hd .cap { font-size: 11.5px; white-space: nowrap; }
#${ROOT_ID}#${ROOT_ID} .fold { cursor: pointer; border: 1px solid rgba(122,106,85,.55); background: #f2e8d3; border-radius: 6px; font: 800 11px Inter, sans-serif; color: var(--soft);
  width: auto; margin: 0; padding: 2px 8px; line-height: 16px; display: inline-flex; align-items: center; gap: 5px; }
#${ROOT_ID}#${ROOT_ID} .fold:hover { background: #fff8ea; color: var(--ink); }
#${ROOT_ID}#${ROOT_ID} .hd .fold { width: 24px; height: 22px; padding: 0; justify-content: center; font-size: 12px; }
#${ROOT_ID}#${ROOT_ID} .gk.is-folded > :not(.hd):not(.bar) { display: none; }
#${ROOT_ID}#${ROOT_ID} .gk.is-folded .bar { border-top: 0; padding-top: 0; }
#${ROOT_ID}#${ROOT_ID} .row1 { display: flex; align-items: center; gap: 10px; padding: 2px 0 8px; }
#${ROOT_ID}#${ROOT_ID} .row1 .to { font: 900 16px Inter, sans-serif; color: var(--soft); }
#${ROOT_ID}#${ROOT_ID} .jars { gap: 5px; flex-wrap: nowrap; }
#${ROOT_ID}#${ROOT_ID} .jar { display: inline-flex; align-items: center; gap: 3px; width: auto; min-width: 46px; padding: 4px 6px; border-radius: 8px; }
#${ROOT_ID}#${ROOT_ID} .jar img { width: 22px; height: 22px; }
#${ROOT_ID}#${ROOT_ID} .jar .n { font-size: 14px; }
#${ROOT_ID}#${ROOT_ID} .jar .tn { display: none; }
#${ROOT_ID}#${ROOT_ID} .counter { gap: 5px; padding: 0; flex-wrap: nowrap; }
#${ROOT_ID}#${ROOT_ID} .plus { font-size: 13px; }
#${ROOT_ID}#${ROOT_ID} .slot { width: 50px; height: 50px; border-radius: 9px; gap: 0; }
#${ROOT_ID}#${ROOT_ID} .slot img { width: 26px; height: 26px; }
#${ROOT_ID}#${ROOT_ID} .slot .tn { font-size: 8.5px; }
#${ROOT_ID}#${ROOT_ID} .slot .e { font-size: 10px; line-height: 1.1; }
#${ROOT_ID}#${ROOT_ID} .slot .x { top: 0; right: 4px; }
#${ROOT_ID}#${ROOT_ID} .slot .sp { bottom: -9px; font-size: 8.5px; padding: 0 5px; }
#${ROOT_ID}#${ROOT_ID} .dishrow { display: grid; gap: 5px; }
#${ROOT_ID}#${ROOT_ID} .dishrow .fold { justify-self: start; }
#${ROOT_ID}#${ROOT_ID} .dish { padding: 2px 9px 2px 3px; font-size: 12px; }
#${ROOT_ID}#${ROOT_ID} .dish img { width: 20px; height: 20px; }
#${ROOT_ID}#${ROOT_ID} .lbl { margin-bottom: 3px; font-size: 10px; }
#${ROOT_ID}#${ROOT_ID} .pairs { gap: 4px; }
#${ROOT_ID}#${ROOT_ID} .pair { padding: 3px 6px; gap: 6px; font-size: 12.5px; grid-template-columns: 18px 150px minmax(0,1fr) auto; }
#${ROOT_ID}#${ROOT_ID} .pair .ctl button { width: 22px; height: 22px; }
#${ROOT_ID}#${ROOT_ID} .opts { font-size: 12px; gap: 8px; }
#${ROOT_ID}#${ROOT_ID} .bar { gap: 8px; padding-top: 7px; flex-wrap: nowrap; }
#${ROOT_ID}#${ROOT_ID} .cost { font-size: 12px; flex: 1 1 auto; min-width: 0; }
#${ROOT_ID}#${ROOT_ID} .seg { display: inline-flex; border: 2px solid #7a6a55; border-radius: 8px; overflow: hidden; flex: none; }
#${ROOT_ID}#${ROOT_ID} .seg button { width: auto; margin: 0; line-height: 1.2; cursor: pointer; border: 0; padding: 5px 11px; background: #f2e8d3; color: var(--ink); font: 900 11px Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase; }
#${ROOT_ID}#${ROOT_ID} .seg button + button { border-left: 1px solid #7a6a55; }
#${ROOT_ID}#${ROOT_ID} .seg button[aria-pressed="true"] { background: #3a3228; color: #ffd479; }
#${ROOT_ID}#${ROOT_ID} .btn { padding: 6px 13px; font-size: 12px; flex: none; width: auto; margin: 0; line-height: 1.2; }
#${ROOT_ID}#${ROOT_ID} .btn.cook { padding: 7px 20px; font-size: 13px; }
#${ROOT_ID}.is-watch { background: transparent; pointer-events: none; }
#${ROOT_ID}.is-docked { background: transparent; pointer-events: none; display: block; }
#${ROOT_ID}.is-docked .host { position: absolute; pointer-events: auto; transform-origin: 0 100%; }
#${ROOT_ID}.is-docked .gk { max-height: calc(100vh - 200px); }
#${ROOT_ID}.is-watch .gk { box-shadow: 0 12px 36px rgba(0,0,0,.5), 0 0 0 3px rgba(213,182,122,.7); }
#${ROOT_ID} .bar .watching { margin-left: auto; padding: 5px 12px; border-radius: 999px; background: #6b5d4b; color: #f6f1e6; font: 800 12px Inter, sans-serif; letter-spacing: .04em; }
#${ROOT_ID} .bar .watching.ok { background: #2f6d3a; }
#${ROOT_ID} .bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-top: 1px solid rgba(122,106,85,.4); padding-top: 9px; }
#${ROOT_ID} .cost { font-size: 12.5px; color: var(--soft); flex: 1 1 200px; }
#${ROOT_ID} .err { color: #a3342a; font-weight: 700; }
#${ROOT_ID} .btn { cursor: pointer; padding: 8px 16px; border-radius: 9px; font: 800 13px Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase;
  border: 2px solid #7a6a55; background: linear-gradient(180deg,#f7ecd9,#e7d8b6); color: var(--ink); box-shadow: 0 2px 0 rgba(24,28,41,.55); }
#${ROOT_ID} .btn.cook { color: #fff3e6; border-color: #e2c27e; background: linear-gradient(180deg,#c4473a,#8e2d24); padding: 9px 24px; font-size: 14px; }
#${ROOT_ID} .btn:disabled { filter: grayscale(.9); opacity: .55; cursor: not-allowed; box-shadow: none; animation: none !important; }
#${ROOT_ID} .disc { padding: 10px; border-radius: 10px; background: #2f281f; color: #f6f1e6; display: grid; gap: 8px; }
#${ROOT_ID} .disc.intro { animation: gkIn .45s both; }
#${ROOT_ID} .disc .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
#${ROOT_ID} .disc .die { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 10px; background: #f6f1e6; color: #3a3228;
  font: 900 20px Inter, sans-serif; box-shadow: 0 0 0 2px #d5b67a; }
#${ROOT_ID} .disc.intro .die { animation: gkSpin .6s ease-out; }
#${ROOT_ID} .disc .opt { cursor: pointer; padding: 6px 11px; border-radius: 7px; border: 1px solid #d5b67a; background: #4a3d2c; color: #f6f1e6; font: 600 13px Inter, sans-serif; }
#${ROOT_ID} .disc .opt:hover:not(:disabled) { background: #6a5838; }
#${ROOT_ID} .disc .opt:disabled { opacity: .35; text-decoration: line-through; cursor: not-allowed; }
#${ROOT_ID} .disc small { color: #cfc2a6; }
#${ROOT_ID} .drop-on { outline: 3px dashed #c4473a; outline-offset: 3px; background-color: rgba(196,71,58,.07); }
#${ROOT_ID} .drag-src { opacity: .35; }
.fu-gk-ghost { position: fixed; left: 0; top: 0; z-index: 10000; pointer-events: none; width: 54px; height: 54px; display: grid; place-items: center; border-radius: 14px;
  background: rgba(255,250,240,.95); border: 2px solid var(--tc, #7a6a55); box-shadow: 0 8px 20px rgba(0,0,0,.35); }
.fu-gk-ghost img { width: 36px; height: 36px; object-fit: contain; }
.fu-gk-ghost b { font: 900 22px Inter, sans-serif; color: #3a3228; }
/* jelly motion (Gourmet UI only) */
@keyframes gkLand { 0% { transform: scale(1.28,.72); } 28% { transform: scale(.84,1.16); } 48% { transform: scale(1.09,.91); } 68% { transform: scale(.97,1.03); } 100% { transform: none; } }
@keyframes gkWob { 0%,100% { transform: none; } 22% { transform: scale(1.07,.93) rotate(-2deg); } 48% { transform: scale(.95,1.06) rotate(1.5deg); } 74% { transform: scale(1.02,.98); } }
@keyframes gkPop { 0% { transform: scale(1); } 30% { transform: scale(1.38,.78); } 55% { transform: scale(.86,1.16); } 78% { transform: scale(1.05,.96); } 100% { transform: none; } }
@keyframes gkIn { 0% { transform: scale(.25); opacity: 0; } 55% { transform: scale(1.06,.94); opacity: 1; } 76% { transform: scale(.98,1.02); } 100% { transform: none; } }
@keyframes gkBreathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.04,.97); } }
@keyframes gkSpin { from { transform: rotate(-260deg) scale(.6); } to { transform: none; } }
#${ROOT_ID} .jar:not(:disabled):hover, #${ROOT_ID} .dish:not(.no):hover { animation: gkWob .55s ease; }
#${ROOT_ID} :is(.jar,.slot.full,.mbtn,.btn,.dish):active { transform: scale(1.1,.86); transition: transform .07s; }
#${ROOT_ID} .slot.landed { animation: gkLand .5s ease; }
#${ROOT_ID} .jar.bump { animation: gkPop .5s ease; }
#${ROOT_ID} .btn.cook:not(:disabled) { animation: gkBreathe 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { #${ROOT_ID} *, #${ROOT_ID} .gk { animation: none !important; } }
` + _gxCss.replace(/^\./gm, `#${ROOT_ID} .`);
  document.head.appendChild(s);
}

const chip = (t) => `<span class="tl"><i style="background:${TASTE_COLOR[t]}"></i>${TN[t]}</span>`;
const pairChip = (k) => k.split("+").map(chip).join(" + ");

/**
 * Open the Kitchen. Resolves with the plan, or null on Cancel / Escape / externalCancel.
 */
export async function openKitchen({ spec = {}, externalCancel = null, mirror = false } = {}) {
  return (await mountKitchen({ spec, externalCancel, mirror })).result;
}

/**
 * The other players' read-only Kitchen (gourmet-kitchen-watch.js): the same window, fed the cook's
 * live state. → { apply(state), close({ cooked, name }) }
 */
export async function watchKitchen({ spec = {} } = {}) {
  const h = await mountKitchen({ spec, watch: true });
  return { apply: h.apply, close: h.close };
}

async function mountKitchen({ spec = {}, externalCancel = null, mirror = false, watch = false } = {}) {
  await linker();
  ensureStyles();
  // A watcher's copy never replaces a Kitchen this client is cooking in.
  if (watch && document.querySelector(`#${ROOT_ID}:not(.is-watch)`)) return { result: Promise.resolve(null), apply: () => {}, close: () => {} };
  document.getElementById(ROOT_ID)?.remove();
  // mirror: this copy is the one the cook plays in; every change goes to the other players.
  const mid = mirror ? (foundry.utils?.randomID?.() ?? `gk-${Date.now()}`) : null;
  const send = (msg) => { if (mid) sendKitchenWatch({ ...msg, id: mid }); };
  let lastSig = "";
  let painted = false, discKey = "";   // entry animations: first paint / a new discovery only

  const base = R.normalize(spec.state);
  const sk = spec.skills ?? {};
  const lv = Number(spec.lv) || 0;
  const conflict = spec.conflict !== false;
  const K = {
    pantry: { ...base.pantry }, counter: [], season: null, order: [], off: {}, mode: "serve", extra: 0, knife: false,
    spec: false, specOn: {}, learned: {}, pending: null, fx: {},
  };
  const book = () => ({ ...base.book, ...K.learned });
  const stateNow = () => ({ ...base, book: book() });
  const ayceReady = !!sk.ayce && !(base.ayce && base.ayce.scene && base.ayce.scene === spec.sceneKey);
  const slots = () => (ayceReady ? 4 : 3);
  const pantryWithCounter = () => { const p = { ...K.pantry }; K.counter.forEach((t) => { p[t] = (p[t] ?? 0) + 1; }); return p; };
  const eff = () => K.counter.map((t, i) => (K.season && K.season.i === i ? K.season.to : t));
  const plan = () => R.planCook({
    state: { ...stateNow(), pantry: pantryWithCounter() }, counter: K.counter, season: K.season, order: K.order, off: K.off, spec: K.spec, specOn: K.specOn,
    skills: sk, lv, conflict, mode: K.mode, knife: K.knife, extra: K.extra, ip: spec.ip, mp: spec.mp, sceneKey: spec.sceneKey,
  });

  const root = document.createElement("div");
  root.id = ROOT_ID;
  if (watch) root.classList.add("is-watch");
  document.body.appendChild(root);
  // A stable host the Kitchen renders into. Owner: the centred Kitchen, as before. Watchers: above the cook's party
  // card. GM: docked in the desk, following the cook while on Watch (class-hud-host.js).
  root.innerHTML = `<div class="host"></div>`;
  const host = root.firstChild;
  const hudHost = hostClassHud({ root, host, kind: "gourmet", actorRef: spec.actorUuid, watch, ownerPlace: placeHost, apply: (st) => apply(st), label: "Kitchen",
    sfx: { sel: "button,[data-pick],[data-season],[data-mode],[data-dish],[data-dpick],[data-jar],[data-ex],[data-up],[data-dn],[data-off],[data-slot],[data-drag],[data-cook],[data-cancel]" } });

  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  const finish = (val) => {
    if (done) return;
    done = true;
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerup", onUp, true);
    DR?.g?.remove();
    hudHost.release();
    root.remove();
    send({ op: "close", cooked: !!val, name: val?.name ?? "" });
    resolveFn(val);
  };
  externalCancel?.then?.(() => finish(null));
  if (mid) send({ op: "open", spec });

  const dishMissing = (d) => {
    if (d.tastes.length > slots()) return "room";
    const have = { ...K.pantry }; K.counter.forEach((t) => { have[t]++; });
    const need = {}; d.tastes.forEach((t) => { need[t] = (need[t] || 0) + 1; });
    return Object.keys(need).filter((t) => (have[t] ?? 0) < need[t]).map((t) => TN[t]).join(", ");
  };
  const loadDish = (d) => {
    K.counter.forEach((t) => { K.pantry[t]++; });
    K.counter = []; K.season = null; K.order = []; K.off = {};
    d.tastes.forEach((t) => { K.pantry[t]--; K.counter.push(t); });
    K.fx.slot = 0;
  };
  const addToCounter = (t) => {
    if (!K.pantry[t] || K.counter.length >= slots() || K.pending) return false;
    K.pantry[t]--; K.counter.push(t); K.fx.slot = K.counter.length - 1; K.fx.jar = t; return true;
  };
  const takeBack = (i) => {
    if (K.pending || !K.counter[i]) return;
    const t = K.counter[i]; K.pantry[t]++; K.counter.splice(i, 1);
    if (K.season) K.season = K.season.i === i ? null : K.season.i > i ? { i: K.season.i - 1, to: K.season.to } : K.season;
    K.fx.jar = t;
  };
  // The Pick ingredient (taste die 6): set it in the Kitchen = a real Pantry change, made at the pay step.
  const setPick = (t) => { if (!K.pantry.pick) return; K.pantry.pick--; K.pantry[t] = (K.pantry[t] ?? 0) + 1; K.picks = (K.picks ?? 0) + 1; (K.pickTo ??= []).push(t); K.fx.jar = t; };
  const pairsNow = () => {
    const p = R.pairsOf(eff());
    K.order = K.order.filter((k) => p.includes(k)); p.forEach((k) => { if (!K.order.includes(k)) K.order.push(k); });
    return K.order.slice();
  };

  const FOLD_KEY = "fu-gk-fold";
  const fold = (() => { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || {}; } catch { return {}; } })();
  const saveFold = () => { try { localStorage.setItem(FOLD_KEY, JSON.stringify(fold)); } catch { /* private mode */ } };
  function render() {
    const p = plan();
    const held = R.heldOf({ pantry: K.pantry }) + K.counter.length;
    const cap = R.capOf(sk.cooking);
    const hdr = `<div class="hd">${spec.actorImg ? `<img src="${esc(spec.actorImg)}" alt="">` : ""}<b>${esc(spec.title ?? "Kitchen")}</b><span class="who">${esc(spec.actorName ?? "")}</span>
      <span class="cap">Pantry ${held}/${cap} · IP ${Number(spec.ip) || 0} · MP ${Number(spec.mp) || 0}</span><button type="button" class="fold" data-fold="all" title="${fold.all ? "Expand the Kitchen" : "Collapse the Kitchen"}">${fold.all ? "▸" : "▾"}</button></div>`;
    const jars = T.map((t) => {
      const can = K.pantry[t] > 0 && K.counter.length < slots() && !K.pending;
      return `<button type="button" class="jar${K.fx.jar === t ? " bump" : ""}" data-jar="${t}" data-drop="jar:${t}" ${can ? `data-drag="jar:${t}"` : "disabled"} style="--tc:${TASTE_COLOR[t]}" title="${TN[t]}: ${K.pantry[t]}"><img src="${TASTE_ICON[t]}" alt=""><span class="n">${K.pantry[t]}</span><span class="tn">${TN[t]}</span></button>`;
    }).join("") + (K.pantry.pick > 0 ? `<div class="jar" data-drag="pick" style="--tc:${TASTE_COLOR.pick};cursor:grab" title="Drag onto a taste, or use the chips"><span class="n" style="font-size:20px;margin-top:6px">?</span><span class="n">${K.pantry.pick}</span><span class="tn">Pick</span><span class="pm">${T.map((t) => `<span data-pick="${t}" title="Make it ${TN[t]}" style="background:${TASTE_COLOR[t]}">${TN[t].slice(0, 2)}</span>`).join("")}</span></div>` : "");
    const dishes = !base.dishes.length ? "" : !fold.dishesOpen ? `<div class="dishrow"><button type="button" class="fold" data-fold="dishes">▸ My dishes (${base.dishes.length})</button></div>` : `<div class="dishrow"><button type="button" class="fold" data-fold="dishes">▾ My dishes · click or drag one to the counter</button><div class="dishes">${base.dishes.map((d) => {
      const miss = dishMissing(d);
      return `<span class="dish${miss ? " no" : ""}" data-dish="${esc(d.id)}" ${miss ? "" : `data-drag="dish:${esc(d.id)}"`} title="${esc(d.name)}: ${d.tastes.map((t) => TN[t]).join(" + ")}${miss ? (miss === "room" ? " · needs All You Can Eat" : ` · not enough ${esc(miss)}`) : ""}">${d.icon ? `<img src="${esc(d.icon)}" alt="">` : ""}<span>${esc(d.name)}</span><span class="dots">${d.tastes.map((t) => `<i style="--tc:${TASTE_COLOR[t]}"></i>`).join("")}</span></span>`;
    }).join("")}</div></div>`;
    const e = eff();
    let ch = "";
    for (let i = 0; i < slots(); i++) {
      if (i) ch += '<span class="plus">+</span>';
      const t = e[i];
      if (t) {
        const seasoned = K.season && K.season.i === i;
        const canSeason = sk.salt && (!K.season || seasoned) && !K.pending;
        ch += `<div class="slot full${i === 3 ? " ayce" : ""}${seasoned ? " seasoned" : ""}${K.fx.slot === i ? " landed" : ""}" style="--tc:${TASTE_COLOR[t]}" data-slot="${i}" data-drag="slot:${i}" title="Click or drag off to take back"><span class="x">×</span><img src="${TASTE_ICON[t]}" alt=""><span class="tn">${TN[t]}</span>${canSeason ? `<span class="sp${seasoned ? " on" : ""}" data-season="${i}">${seasoned ? `${TN[K.counter[i]]} → ${TN[t]} · 2 IP` : "Season · 2 IP"}</span>` : ""}</div>`;
      } else ch += `<div class="slot${i === 3 ? " ayce" : ""}"><span class="e">${i === 3 ? "All You<br>Can Eat" : "empty"}</span></div>`;
    }
    let ph = "";
    if (p.useHouse) {
      ph = `<div class="lbl">Specialty of the House · untick to leave one out</div>` + base.house.effects.map((id) => `<label class="pair"><span class="ord">★</span><span class="pt">House</span><span class="ef">${fx(R.specialtyText(id, lv, base.house.type))}</span><span class="ctl"><input type="checkbox" data-hs="${id}" ${K.specOn[id] !== false ? "checked" : ""}></span></label>`).join("");
    } else {
      const ps = pairsNow();
      if (ps.length) ph = `<div class="lbl">${ps.length} pair${ps.length > 1 ? "s" : ""} · drag the number or use the arrows to set the order, untick to leave one out</div>`;
      ps.forEach((k, idx) => {
        const en = book()[k], a = p.active.find((x) => x.k === k);
        if (!en) ph += `<div class="pair unknown"><span class="ord">${idx + 1}</span><span class="pt">${pairChip(k)}</span><span class="ef"><b>???</b> <small>new pair: the d12 decides when you cook</small></span><span></span></div>`;
        else ph += `<div class="pair${a?.why ? " off" : ""}" data-drop="pair:${k}"><span class="ord" data-drag="pair:${k}" title="Drag to reorder" style="cursor:grab">${idx + 1}</span><span class="pt">${pairChip(k)}</span><span class="ef">${fx(R.effectText(en, lv))}${a?.why && a.why !== "left out" ? ` <small>(${esc(a.why)})</small>` : ""}</span><span class="ctl"><button type="button" data-up="${k}" ${idx ? "" : "disabled"} aria-label="Earlier">▲</button><button type="button" data-dn="${k}" ${idx < ps.length - 1 ? "" : "disabled"} aria-label="Later">▼</button><button type="button" data-off="${k}" class="${K.off[k] ? "" : "on"}" aria-label="Use this effect">${K.off[k] ? "–" : "✓"}</button></span></div>`;
      });
    }
    const modes = `<span class="seg" role="group" aria-label="Serve or Strike"><button type="button" data-mode="serve" aria-pressed="${K.mode === "serve"}" data-tooltip="Serve: you or an ally you can see eats it${sk.love ? ` · Made with Love: add up to ${sk.love} more on the action card, 10 MP each` : ""}">Serve${K.mode === "serve" && sk.love ? ` <i class="fa-solid fa-heart" style="color:#d4607a"></i>+${sk.love}` : ""}</button><button type="button" data-mode="strike" aria-pressed="${K.mode === "strike"}" data-tooltip="Strike: a free attack, no damage; the dish lands on each enemy hit">Strike</button></span>`;
    let o = "";
    // Made with Love is a card reaction now (2026-12-17-gourmet-made-with-love): more allies are added on the action card.
    K.extra = 0;
    if (K.mode === "strike" && sk.knife) { const ok = K.counter.length <= 2; if (!ok) K.knife = false; o += `<label${ok ? "" : ' style="opacity:.5"'}><input type="checkbox" data-knife ${K.knife ? "checked" : ""} ${ok ? "" : "disabled"}><span>Deal damage (Knife and Fork, HR 0)${ok ? "" : " · 2 ingredients or fewer"}</span></label>`; }
    if (p.houseReady) o += `<label><input type="checkbox" data-spec ${K.spec ? "checked" : ""}><span>Specialty of the House: use the House effects instead</span></label>`;
    const n = K.counter.length;
    const errs = p.errors.filter((x) => !/^Put 2/.test(x));
    const cost = n < 2 ? "Put 2 or 3 ingredients on the counter." : `Uses <b>${n}</b> ingredient${n > 1 ? "s" : ""}${p.cost.mp ? `, <b>${p.cost.mp} MP</b>` : ""}${p.cost.ip ? `, <b>${p.cost.ip} IP</b>` : ""}.${errs.length ? ` <span class="err">${esc(errs[0])}</span>` : ""}`;
    const disc = K.pending ? discHTML() : "";
    const bar = watch
      ? `<div class="bar"><span class="cost">${cost}</span><span class="watching">${K.pending ? "Rolling a new pair…" : `${esc(spec.actorName || "The cook")} is cooking…`}</span></div>`
      : `<div class="bar">${K.pending ? "" : modes}<span class="cost">${cost}</span><button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn cook" data-cook ${p.ok && !K.pending ? "" : "disabled"}>Cook</button></div>`;
    const intro = !painted; painted = true;
    host.innerHTML = `<div class="gk${intro ? " intro" : ""}${fold.all ? " is-folded" : ""}" role="dialog" aria-label="Kitchen">${hdr}
      <div class="row1" title="Click or drag a jar onto the counter"><div class="jars" data-drop="pantry">${jars}</div><span class="to">→</span><div class="counter" data-drop="counter">${ch}</div></div>
      ${dishes}
      ${ph ? `<div class="pairs">${ph}</div>` : ""}
      ${disc}
      ${o && !K.pending ? `<div class="opts">${o}</div>` : ""}
      ${bar}
    </div>`;
    if (mid) {
      const state = {
        pantry: K.pantry, counter: K.counter, season: K.season, order: K.order, off: K.off, mode: K.mode, extra: K.extra,
        knife: K.knife, spec: K.spec, specOn: K.specOn, learned: K.learned, pending: K.pending, picks: K.picks ?? 0, pickTo: K.pickTo ?? [],
      };
      const sig = JSON.stringify(state);
      if (sig !== lastSig) { lastSig = sig; send({ op: "state", state: { ...state, fx: { ...K.fx } } }); }
    }
    K.fx = {};
  }
  function discHTML() {
    const pd = K.pending, d = R.D12[pd.roll];
    const key = `${pd.k}|${pd.roll}`, fresh = key !== discKey; discKey = key;
    return `<div class="disc${fresh ? " intro" : ""}"><div class="row"><span class="die">${pd.roll}</span><div><b>New pair: ${pairChip(pd.k)}</b><br><small>d12 = ${pd.roll} · ${esc(d.name)}${pd.rerolls ? ` (rolled again ${pd.rerolls}× because those options were taken)` : ""}</small></div></div>
      <div class="row">${d.choice ? d.choice.map((c) => `<button type="button" class="opt" data-dpick="${esc(c)}" ${pd.free.includes(c) ? "" : "disabled"}>${esc(c)}</button>`).join("") : `<button type="button" class="opt" data-dpick="">Write it in the Cookbook</button>`}</div>
      ${d.choice ? "<small>Pick one. Greyed options belong to another pair already.</small>" : ""}</div>`;
  }
  // New pairs, one at a time: roll the d12 against the Cookbook as it stands (with this cook's finds).
  function nextDiscovery() {
    const unknown = pairsNow().find((k) => !book()[k]);
    if (!unknown) { K.pending = null; return false; }
    const r = R.rollNew(book());
    if (!r) { K.pending = null; return false; }
    K.pending = { k: unknown, roll: r.roll, free: r.free, rerolls: r.rerolls };
    return true;
  }
  function commit() {
    const p = plan();
    if (!p.ok) return render();
    const tastes = p.tastes;
    const saved = p.useHouse ? null : R.dishFor(base, tastes);
    const name = p.useHouse ? "House Specialty" : saved ? saved.name : R.autoName(tastes);
    finish({
      mode: K.mode, counter: K.counter.slice(), season: K.season, order: K.order.slice(), off: { ...K.off }, spec: !!K.spec, specOn: { ...K.specOn },
      extra: K.mode === "serve" ? K.extra : 0, knife: !!K.knife, learned: Object.entries(K.learned).map(([key, v]) => ({ key, roll: v.roll, pick: v.pick })),
      pickTo: K.pickTo ?? [], name, icon: saved?.icon ?? "", dishId: saved?.id ?? null,
    });
  }

  // ── input ──
  root.addEventListener("click", (ev) => {
    if (watch || suppressClick) return;
    const t = ev.target;
    const fb = t.closest("[data-fold]");
    if (fb) { if (fb.dataset.fold === "all") fold.all = !fold.all; else fold.dishesOpen = !fold.dishesOpen; saveFold(); return render(); }
    if (t.closest("[data-cancel]")) return finish(null);
    if (t === root) return;   // a click on the backdrop does nothing (no accidental cancel)
    const dc = t.closest("[data-dish]");
    if (dc) { const d = base.dishes.find((x) => x.id === dc.dataset.dish); if (d && !dishMissing(d)) loadDish(d); return render(); }
    const pk = t.closest("[data-pick]");
    if (pk) { setPick(pk.dataset.pick); return render(); }
    const j = t.closest("[data-jar]");
    if (j && !j.disabled) { addToCounter(j.dataset.jar); return render(); }
    const sp = t.closest("[data-season]");
    if (sp) {
      const i = +sp.dataset.season, orig = K.counter[i];
      const order = T.filter((x) => x !== orig), cur = K.season && K.season.i === i ? order.indexOf(K.season.to) : -1;
      K.season = cur + 1 < order.length ? { i, to: order[cur + 1] } : null;
      return render();
    }
    const sl = t.closest("[data-slot]");
    if (sl) { takeBack(+sl.dataset.slot); return render(); }
    const up = t.closest("[data-up]"), dn = t.closest("[data-dn]"), off = t.closest("[data-off]");
    if (up || dn) { const k = (up || dn).dataset[up ? "up" : "dn"], i = K.order.indexOf(k), i2 = i + (up ? -1 : 1); [K.order[i], K.order[i2]] = [K.order[i2], K.order[i]]; return render(); }
    if (off) { K.off[off.dataset.off] = !K.off[off.dataset.off]; return render(); }
    const m = t.closest("[data-mode]");
    if (m) { K.mode = m.dataset.mode; return render(); }
    const ex = t.closest("[data-ex]");
    if (ex) { K.extra = Math.max(0, Math.min(Number(sk.love) || 0, K.extra + Number(ex.dataset.ex))); return render(); }
    const dp = t.closest("[data-dpick]");
    if (dp && !dp.disabled && K.pending) {
      K.learned[K.pending.k] = { roll: K.pending.roll, pick: dp.dataset.dpick };
      if (!nextDiscovery()) return commit();
      return render();
    }
    if (t.closest("[data-cook]") && !t.closest("[data-cook]").disabled) {
      if (!nextDiscovery()) return commit();
      return render();
    }
  });
  root.addEventListener("change", (ev) => {
    if (watch) return;
    const t = ev.target;
    if (t.matches("[data-knife]")) K.knife = t.checked;
    if (t.matches("[data-spec]")) K.spec = t.checked;
    if (t.dataset.hs) K.specOn[t.dataset.hs] = t.checked;
    render();
  });
  function onKey(ev) {
    if (watch || hudHost.locked) return;
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); if (K.pending) return; finish(null); }
    else if (ev.key === "Enter" && !K.pending) { const b = root.querySelector("[data-cook]"); if (b && !b.disabled) { ev.preventDefault(); ev.stopPropagation(); b.click(); } }
  }
  window.addEventListener("keydown", onKey, true);

  // ── drag and drop (pointer events: mouse + touch) ──
  let DR = null, suppressClick = false;
  const accepts = (kind, drop) => {
    if (!drop) return kind === "slot";
    const d = drop.dataset.drop;
    if (kind === "jar" || kind === "dish") return d === "counter";
    if (kind === "slot") return d !== "counter" && !d.startsWith("pair:");
    if (kind === "pick") return d.startsWith("jar:");
    if (kind === "pair") return d.startsWith("pair:");
    return false;
  };
  const dropAt = (x, y, kind) => {
    const el = document.elementFromPoint(x, y);
    let drop = el?.closest?.("[data-drop]") ?? null;
    if (drop && !root.contains(drop)) drop = null;
    if (drop?.dataset.drop.startsWith("pair:") && (kind === "jar" || kind === "dish")) drop = root.querySelector('[data-drop="counter"]');
    if (kind === "slot" && drop?.closest('[data-drop="counter"]')) return { drop, ok: false };
    if (drop?.dataset.drop.startsWith("jar:") && kind !== "pick") drop = drop.closest('[data-drop="pantry"]') ?? drop;
    return { drop, ok: accepts(kind, drop) };
  };
  root.addEventListener("pointerdown", (e) => {
    if (watch || e.button > 0 || K.pending) return;
    const src = e.target.closest("[data-drag]");
    if (!src) return;
    const inner = e.target.closest("button, input, [data-pick], [data-season]");
    if (inner && inner !== src && src.contains(inner)) return;
    const [kind, ...rest] = src.dataset.drag.split(":");
    DR = { src, kind, val: rest.join(":"), x0: e.clientX, y0: e.clientY, lx: e.clientX, on: false, g: null, hit: null };
  });
  function onMove(e) {
    if (!DR) return;
    if (!DR.on) {
      if (Math.hypot(e.clientX - DR.x0, e.clientY - DR.y0) < 6) return;
      DR.on = true;
      const g = document.createElement("div"); g.className = "fu-gk-ghost";
      const img = DR.src.querySelector("img"); const tc = DR.src.style.getPropertyValue("--tc");
      if (tc) g.style.setProperty("--tc", tc);
      g.innerHTML = img ? `<img src="${esc(img.getAttribute("src"))}" alt="">` : `<b>${esc((DR.src.textContent || "?").trim().slice(0, 2))}</b>`;
      document.body.appendChild(g); DR.g = g; DR.src.classList.add("drag-src");
      playPickupSfx();
    }
    e.preventDefault();
    const vx = e.clientX - DR.lx; DR.lx = e.clientX;
    const st = Math.min(0.28, Math.abs(vx) / 40), rot = Math.max(-14, Math.min(14, vx * 0.9));
    DR.g.style.transform = `translate(${e.clientX - 27}px, ${e.clientY - 27}px) rotate(${rot}deg) scale(${1 + st}, ${1 - st * 0.7})`;
    const { drop, ok } = dropAt(e.clientX, e.clientY, DR.kind);
    if (DR.hit && DR.hit !== drop) DR.hit.classList.remove("drop-on");
    DR.hit = ok && drop ? drop : null; DR.hit?.classList.add("drop-on");
  }
  function onUp(e) {
    if (!DR) return;
    const d = DR; DR = null;
    if (!d.on) return;
    d.g.remove(); d.src.classList.remove("drag-src"); d.hit?.classList.remove("drop-on");
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const { drop, ok } = dropAt(e.clientX, e.clientY, d.kind);
    if (!ok) return;
    const dd = drop?.dataset.drop ?? "";
    if (d.kind === "jar") addToCounter(d.val);
    else if (d.kind === "dish") { const x = base.dishes.find((y) => y.id === d.val); if (x && !dishMissing(x)) loadDish(x); }
    else if (d.kind === "slot") takeBack(+d.val);
    else if (d.kind === "pick") setPick(dd.split(":")[1]);
    else if (d.kind === "pair") {
      const to = dd.slice(5); if (to === d.val) return;
      const o = K.order.filter((k) => k !== d.val);
      o.splice(o.indexOf(to) + (K.order.indexOf(d.val) < K.order.indexOf(to) ? 1 : 0), 0, d.val);
      K.order = o;
    }
    playDropSfx();
    render();
  }
  document.addEventListener("pointermove", onMove, { capture: true, passive: false });
  document.addEventListener("pointerup", onUp, true);
  if (!watch) warmIngredientSfx();

  render();
  // Watcher side: the cook's state replaces this copy's; the close holds a short "Cooking X!" when a dish was made.
  const apply = (st = {}) => {
    if (done) return;   // a watch copy, or a GM's docked copy on Watch (class-hud-host.js gmRoute)
    for (const k of ["pantry", "counter", "season", "order", "off", "mode", "extra", "knife", "spec", "specOn", "learned", "pending", "picks", "pickTo"]) if (k in st) K[k] = st[k];
    K.fx = st.fx ?? {};
    render();
  };
  const close = ({ cooked = false, name = "" } = {}) => {
    if (done) return;
    if (!cooked) { finish(null); return; }
    const w = root.querySelector(".watching");
    if (w) { w.textContent = `Cooking ${name || "a dish"}!`; w.classList.add("ok"); }
    setTimeout(() => finish(null), 1200);
  };
  return { result, apply, close };
}
