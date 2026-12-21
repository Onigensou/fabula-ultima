/**
 * Gourmet — Free cooking as a Pot (approved mockup class-design/gourmet r5–r7d, user 12-18; replaces the r2 Kitchen).
 * ---------------------------------------------------------------------------
 * Your pantry (taste jars + the Materials grid of this character's bag) → drag or click into the Pot. Click the Pot to
 * look inside (drag one out = back to the pantry; Season; All You Can Eat). "You'll get" names the delicacy: a saved
 * dish, an auto name, an Unknown delicacy (new pairs roll their d12 on Cook) or the Specialty of the House.
 * Cook: the pot shakes (cooking_begin) → the dish reveal (bond_level_3, bouncy card, sparkles). A saved dish / anything
 * in battle closes itself after 2.5 s; an unsaved combo out of battle waits for Save as dish / Not now.
 *
 * In battle nothing is written here: the window returns a PLAN, the GM re-checks it at the pay step and writes it.
 *   openKitchen({ spec, externalCancel, mirror }) → Promise<plan | null>
 *   spec = kitchenSpec() (+ mats, icons); plan = { mode, counter, src, season, order, off, spec, specOn, extra, knife,
 *          learned:[{key,roll,pick}], pickTo, name, icon, dishId }
 * Out of battle (spec.conflict === false, Party Menu › Class › Open the Pot): Serve only; Cook runs the GM op cookOut
 * right away (one party member eats it) and the Pot stays open for the next one.
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";
import * as MX from "./gourmet-mats.js";
import { sendKitchenWatch } from "./gourmet-kitchen-watch.js";
import { hostClassHud, dockBottomAbovePlate } from "../shared/class-hud-host.js";
import { playSfx } from "../battle-director/director-sfx.js";
import { playPickupSfx, playDropSfx, warmIngredientSfx } from "./gourmet-sfx.js";

const ROOT_ID = "fu-gk-root";
const CSS_ID = "fu-gk-style";
const T = R.TASTES, TN = R.TNAME;
const F = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const POT_IMG = `${F}Item%20Icon/pht.png`;   // the camp hot-pot
const SND = { cook: [`${F}Sound/cooking_begin.mp3`, 0.5], close: [`${F}Sound/BattleCursor_3.wav`, 0.5], reveal: [`${F}Sound/bond_level_3.wav`, 0.8], roll: [`${F}Sound/check_ready.wav`, 0.4] };
const COOK_MS = 1700, TIMED_MS = 2500;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STATUS_RE = /\b(Dazed|Enraged|Poisoned|Shaken|Slow|Weak)\b/gi;
const tc = (t) => TASTE_COLOR[t] ?? "#9a8f7c";
const reduced = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

let _linked = null, _tag = null, _cat = null, _gxCss = "";
async function linker() {
  if (_linked) return _linked;
  try { _linked = (await import("../linked-text/lt-render.js")).renderLinkedText; } catch { _linked = (s) => s; }
  try { const g = await import("./gourmet-fxtext.js"); _tag = g.tagEffect; _cat = g.catIconHTML; _gxCss = g.GX_CSS; } catch { _tag = null; }
  return _linked;
}
/** Effect text with its status words as hover links (the game's tooltip; never inline explanations) + element/attribute chips. */
const fxText = (text) => (_linked ?? ((s) => s))((_tag ?? ((s) => s))(esc(text).replace(STATUS_RE, (m) => `@Status[${m.charAt(0).toUpperCase()}${m.slice(1).toLowerCase()}]`)));

/** The right edge a docked window may reach: the open chat sidebar, else the window. */
function rightEdge() {
  const sb = document.getElementById("sidebar");
  const r = sb && !sb.classList.contains("collapsed") ? sb.getBoundingClientRect() : null;
  return r?.width && r.left > 0 ? Math.min(window.innerWidth, r.left) : window.innerWidth;
}
/** In battle the owner's Pot sits above their own plate like every class HUD; outside one, the shared lower-right spot. */
function placeHost(root) {
  const host = root.querySelector(".host"); if (!host) return;
  root.classList.add("is-docked");
  if (root.classList.contains("is-menu")) { host.style.left = ""; host.style.right = "60px"; host.style.bottom = "120px"; host.style.scale = ""; return; }
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  if (!r?.width) {
    host.style.left = `${Math.round(Math.max(8, Math.min(924, rightEdge() - 716)))}px`;
    host.style.bottom = "186px"; host.style.scale = "";
    return;
  }
  const m = /matrix\(([^,]+)/.exec(getComputedStyle(unit.closest(".dhud-plate-root")).transform ?? "");
  const s = m ? Number(m[1]) || 1 : 1;
  let left = r.left + 66 * s;
  const bottom = dockBottomAbovePlate(r, s);
  left = Math.max(8, Math.min(left, rightEdge() - (700 * s + 16)));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}

// ── the look (mockup pot.css + mats.css, scoped to the root) ──
function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const X = `#${ROOT_ID}`;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
${X} { position: fixed; inset: 0; z-index: 97; --lm-bg: #f4fbe6; --lm-bg2: #e7f6cc; --lm-card: #fffef7; --lm-edge: #a8d763; --lm-edge2: #7cbf2f; --lm-deep: #367a0f; --lm-deep2: #2a6209;
  --lm-ink: #243d14; --lm-soft: #4d6a33; --lm-pink: #e8638c; --lm-plum: #7b4fc0; --lm-gold: #b98a12; }
${X}.is-docked { background: transparent; pointer-events: none; display: block; }
${X}.is-menu { z-index: 10050; background: rgba(14,10,5,.5); pointer-events: auto; }
${X}.is-watch { background: transparent; pointer-events: none; }
${X} .host { position: absolute; width: 700px; pointer-events: auto; transform-origin: 0 100%; }
${X}.is-watch .host { pointer-events: none; }
${X} * { box-sizing: border-box; }
${X} button { width: auto; height: auto; margin: 0; line-height: 1.2; font-family: inherit; }
${X} img { border: 0; }
${X} .pk { position: relative; background: radial-gradient(120% 90% at 0 0, #fbfff2 0, var(--lm-bg) 55%, var(--lm-bg2) 100%); border: 3px solid var(--lm-edge2); border-radius: 22px;
  box-shadow: 0 14px 36px rgba(20,40,5,.45), inset 0 0 0 2px #fff, 0 0 0 5px rgba(168,215,99,.35); padding: 12px 16px 14px; color: var(--lm-ink); font: 500 14px/1.35 Inter, Signika, sans-serif; }
${X} .pk.intro { animation: pkPop .3s cubic-bezier(.3,1.5,.5,1); }
${X} .pk-hd { display: flex; align-items: center; gap: 10px; padding-bottom: 9px; border-bottom: 2px dashed var(--lm-edge); }
${X} .pk-hd > img { width: 30px; height: 30px; border-radius: 9px; object-fit: cover; }
${X} .pk-hd > b { font: 900 17px Inter, sans-serif; letter-spacing: .02em; color: var(--lm-deep2); }
${X} .pk-who { color: var(--lm-soft); font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
${X} .pk-caps { margin-left: auto; display: flex; gap: 5px; flex: none; }
${X} .pk-cap { font-weight: 700; font-size: 13px; color: var(--lm-soft); background: #fff; border: 1.5px solid var(--lm-edge); border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
${X} .pk-cap b { font: 900 15px Inter, sans-serif; color: var(--lm-deep2); }
${X} .pk-cap.ip b { color: #b0700c; } ${X} .pk-cap.mp b { color: #2f68b8; }
${X} .pk-mini { display: flex; align-items: center; gap: 2px; margin-left: 6px; background: #fff; border: 1.5px solid var(--lm-edge); border-radius: 999px; padding: 1px 10px 1px 4px; min-width: 0; }
${X} .pk-mini img { width: 24px; height: 24px; object-fit: contain; }
${X} .pk-mini em { font: 800 13px Inter, sans-serif; font-style: normal; color: var(--lm-deep2); margin-left: 5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
${X} .pk :focus-visible { outline: 3px solid #9be03f; outline-offset: 2px; }
${X} .pk-fold { flex: none; width: 30px; height: 28px; border-radius: 9px; border: 2px solid var(--lm-edge2); background: #fff; color: var(--lm-deep); font: 900 14px Inter, sans-serif; cursor: pointer; padding: 0; }
${X} .pk.is-folded .pk-hd { border-bottom: 0; padding-bottom: 6px; }
${X} .pk-main { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px 0 10px; }
${X} .pk-bag { position: relative; flex: 1 1 auto; min-width: 0; }
${X} .pk-lbl { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; font: 900 12px Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: var(--lm-soft); }
${X} .pk-dishbtn { text-transform: none; letter-spacing: 0; font: 800 13px Inter, sans-serif; color: var(--lm-deep); background: #fff; border: 2px solid var(--lm-edge); border-radius: 999px; padding: 3px 12px; cursor: pointer; white-space: nowrap; }
${X} .pk-lbl .pk-dishbtn:first-of-type { margin-left: auto; } ${X} .pk-dishbtn2 { margin-left: 6px; }
${X} .pk-dishbtn[aria-expanded="true"] { background: var(--lm-deep); color: #fff; border-color: var(--lm-deep); }
${X} .pk-jars { display: flex; gap: 8px; }
${X} .pk-jar { position: relative; width: 76px; padding: 7px 4px 6px; border-radius: 16px; border: 2.5px solid var(--tc); background: #fff; cursor: grab; touch-action: none;
  display: grid; justify-items: center; gap: 1px; box-shadow: 0 3px 0 color-mix(in srgb, var(--tc) 55%, #fff); transition: transform .15s; color: var(--lm-ink); }
${X} .pk-jar img { width: 40px; height: 40px; pointer-events: none; object-fit: contain; }
${X} .pk-jn { font: 800 12px Inter, sans-serif; color: var(--lm-ink); }
${X} .pk-jc { position: absolute; top: -9px; right: -7px; min-width: 26px; height: 26px; border-radius: 999px; background: var(--tc); color: #fff; font: 900 15px/22px Inter, sans-serif; text-align: center; border: 2.5px solid #fff; box-shadow: 0 2px 4px rgba(0,0,0,.2); text-shadow: 0 1px 1px rgba(0,0,0,.45); }
${X} .pk-jin { position: absolute; bottom: -10px; font: 800 10.5px Inter, sans-serif; font-style: normal; background: var(--lm-deep); color: #fff; padding: 1px 7px; border-radius: 999px; white-space: nowrap; }
${X} .pk-jar:hover:not(:disabled) { transform: translateY(-3px) rotate(-3deg); animation: pkWob .5s; }
${X} .pk-jar:active:not(:disabled) { transform: scale(1.1,.88); }
${X} .pk-jar.is-empty { opacity: .45; filter: grayscale(.8); cursor: not-allowed; box-shadow: none; }
${X} .pk-jar.pick { --tc: #9a8f7c; cursor: default; }
${X} .pk-jar.pick .pk-q2 { font: 900 26px/40px Inter, sans-serif; color: #9a8f7c; height: 40px; }
${X} .pk-pickc { position: absolute; bottom: -12px; display: flex; gap: 2px; }
${X} .pk-pickc button { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; background: var(--tc); padding: 0; cursor: pointer; }
@keyframes pkWob { 0%,100% { transform: translateY(-3px) rotate(-3deg); } 40% { transform: translateY(-4px) rotate(3deg); } 70% { transform: translateY(-3px) rotate(-1.5deg); } }
${X} .pk-arrow { font-size: 26px; color: var(--lm-edge2); animation: pkNudge 1.4s ease-in-out infinite; }
@keyframes pkNudge { 50% { transform: translateX(5px); } }
${X} .pk-potwrap { position: relative; flex: none; width: 170px; display: grid; justify-items: center; }
${X} .pk-pot { position: relative; width: 160px; height: 128px; border-radius: 26px; border: 3px dashed var(--lm-edge2); background: radial-gradient(70% 60% at 50% 70%, #fff 0, #eefadb 100%); cursor: pointer; display: grid; place-items: end center; padding: 0 0 8px; transition: transform .15s, box-shadow .2s; overflow: visible; }
${X} .pk-pot.has { border-style: solid; }
${X} .pk-pot.is-open { background: radial-gradient(70% 60% at 50% 70%, #fff 0, #d9f3ad 100%); box-shadow: 0 0 0 4px rgba(124,191,47,.35); }
${X} .pk-pot.is-over, ${X} .pk-sub.is-over { box-shadow: 0 0 0 6px rgba(124,191,47,.55), 0 0 26px rgba(160,230,80,.9); transform: scale(1.05); }
${X}.is-dragging.drag-in .pk-pot { animation: pkCall .7s ease-in-out infinite; }
@keyframes pkCall { 50% { transform: scale(1.04) rotate(-1.5deg); } }
${X} .pk-pot.bump { animation: pkBump .55s cubic-bezier(.3,1.6,.5,1); }
${X} .pk-pot.lift { animation: pkLift .5s cubic-bezier(.3,1.6,.5,1); }
@keyframes pkLift { 0% { transform: none; } 35% { transform: translateY(-9px) scale(1.04,.97) rotate(-2deg); } 70% { transform: translateY(1px) scale(.98,1.03); } 100% { transform: none; } }
${X} .pk-float.plop { animation: pkPlop .45s cubic-bezier(.3,1.5,.5,1), pkBob 1.8s ease-in-out .45s infinite; }
@keyframes pkPlop { 0% { transform: translateY(-46px) scale(1.3); opacity: 0; } 60% { transform: translateY(4px) scale(.9,1.1); opacity: 1; } 100% { transform: none; } }
@keyframes pkBump { 0% { transform: scale(1); } 30% { transform: scale(1.12,.86); } 60% { transform: scale(.95,1.07); } 100% { transform: scale(1); } }
${X} .pk-potimg { width: 100px; height: 100px; image-rendering: pixelated; object-fit: contain; position: relative; z-index: 1; pointer-events: none; filter: drop-shadow(0 4px 4px rgba(30,60,10,.3)); }
${X} .pk-floats { position: absolute; left: 0; right: 0; top: 4px; height: 44px; z-index: 2; pointer-events: none; }
${X} .pk-float { position: absolute; width: 32px; height: 32px; object-fit: contain; image-rendering: pixelated; animation: pkBob 1.8s ease-in-out infinite; filter: drop-shadow(0 2px 2px rgba(0,0,0,.25)); }
${X} .pk-float.f0 { left: 26px; top: 8px; } ${X} .pk-float.f1 { left: 64px; top: 0; animation-delay: -.6s; } ${X} .pk-float.f2 { left: 102px; top: 8px; animation-delay: -1.2s; } ${X} .pk-float.f3 { left: 64px; top: 22px; animation-delay: -.9s; }
@keyframes pkBob { 50% { transform: translateY(-6px) rotate(8deg); } }
${X} .pk-steam { position: absolute; left: 50%; top: -18px; width: 60px; margin-left: -30px; height: 24px; pointer-events: none; opacity: 0; }
${X} .pk-pot.has .pk-steam { opacity: 1; }
${X} .pk-steam i { position: absolute; bottom: 0; width: 10px; height: 18px; border-radius: 50%; background: rgba(255,255,255,.85); animation: pkSteam 2s ease-out infinite; }
${X} .pk-steam i:nth-child(1) { left: 8px; } ${X} .pk-steam i:nth-child(2) { left: 25px; animation-delay: -.7s; } ${X} .pk-steam i:nth-child(3) { left: 42px; animation-delay: -1.3s; }
@keyframes pkSteam { 0% { transform: translateY(6px) scale(.6); opacity: 0; } 40% { opacity: .9; } 100% { transform: translateY(-16px) scale(1.2); opacity: 0; } }
${X} .pk-count { position: absolute; right: -10px; top: -10px; z-index: 3; background: var(--lm-deep); color: #fff; font: 900 15px Inter, sans-serif; padding: 3px 10px; border-radius: 999px; border: 2.5px solid #fff; }
${X} .pk-pot.is-full .pk-count { background: var(--lm-pink); }
${X} .pk-pothint { margin-top: 6px; font: 700 12.5px Inter, sans-serif; color: var(--lm-soft); }
${X} .pk-sub, ${X} .pk-dpop, ${X} .pk-mpop { position: absolute; bottom: calc(100% + 14px); z-index: 10; background: var(--lm-card); border: 3px solid var(--lm-edge2); border-radius: 18px; padding: 10px 12px 12px; box-shadow: 0 12px 28px rgba(20,40,5,.4); transform-origin: bottom center; }
${X} .pk-sub.pop, ${X} .pk-dpop.pop, ${X} .pk-mpop.pop { animation: pkPop .28s cubic-bezier(.3,1.5,.5,1); }
${X} .pk-sub { right: 14px; width: 460px; }
${X} .pk-sub::after, ${X} .pk-dpop::after, ${X} .pk-mpop::after { content: ""; position: absolute; bottom: -11px; width: 18px; height: 18px; background: var(--lm-card); border-right: 3px solid var(--lm-edge2); border-bottom: 3px solid var(--lm-edge2); transform: rotate(45deg); }
${X} .pk-sub::after { right: 86px; }
@keyframes pkPop { from { transform: scale(.85) translateY(10px); opacity: 0; } }
${X} .pk-subh { display: flex; align-items: baseline; gap: 8px; margin-bottom: 9px; }
${X} .pk-subh b { font: 900 15px Inter, sans-serif; color: var(--lm-deep2); }
${X} .pk-subh span { font-size: 12.5px; color: var(--lm-soft); }
${X} .pk-x { margin-left: auto; width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--lm-edge); background: #fff; color: var(--lm-soft); font: 900 15px/1 Inter, sans-serif; cursor: pointer; padding: 0; flex: none; }
${X} .pk-slots { display: flex; gap: 9px; }
${X} .pk-slot { position: relative; flex: 1; min-height: 112px; border-radius: 15px; border: 2.5px solid var(--tc, var(--lm-edge)); background: #fff; display: grid; justify-items: center; align-content: start; gap: 3px; padding: 9px 4px 7px; }
${X} .pk-slot img { width: 44px; height: 44px; cursor: grab; touch-action: none; object-fit: contain; }
${X} .pk-slot > span { font: 800 13px Inter, sans-serif; text-align: center; }
${X} .pk-slot em { display: block; font: 600 11px Inter, sans-serif; font-style: normal; color: var(--lm-soft); }
${X} .pk-slot.is-empty { border-style: dashed; border-color: var(--lm-edge); background: #f6fcea; color: #6c8a4f; font: 700 12.5px Inter, sans-serif; place-items: center; align-content: center; text-align: center; }
${X} .pk-slot.is-empty > b { display: block; font: 900 24px/1 Inter, sans-serif; color: var(--lm-edge2); }
${X} .pk-slot.is-ayce img { width: 26px; height: 26px; cursor: default; }
${X} .pk-sub.is-over .pk-slot.is-empty { background: #e2f6c2; border-color: var(--lm-edge2); }
${X} .pk-slot.is-ayce { border-color: #e3b04b; color: #8a6510; background: #fff8e6; }
${X} .pk-out { position: absolute; top: 3px; right: 5px; border: 0; background: none; color: #a1b48c; font: 900 17px/1 Inter, sans-serif; cursor: pointer; padding: 0; }
${X} .pk-out:hover { color: #c0392b; }
${X} .pk-season { margin-top: 2px; font: 800 11.5px Inter, sans-serif; color: var(--lm-deep); background: #eaf8d2; border: 1.5px solid var(--lm-edge); border-radius: 999px; padding: 2px 9px; cursor: pointer; }
${X} .pk-seasonpick { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 9px; font: 700 12.5px Inter, sans-serif; color: var(--lm-soft); }
${X} .pk-seasonpick button { display: inline-flex; align-items: center; gap: 4px; border: 2px solid var(--tc); background: #fff; border-radius: 999px; padding: 2px 9px 2px 3px; font: 800 12.5px Inter, sans-serif; cursor: pointer; color: var(--lm-ink); }
${X} .pk-seasonpick img { width: 22px; height: 22px; }
${X} .pk-seasonpick b { margin-left: auto; color: var(--lm-gold); }
${X} .pk-subf { display: flex; align-items: center; gap: 10px; margin-top: 10px; padding-top: 9px; border-top: 2px dashed var(--lm-edge); }
${X} .pk-ay { display: inline-flex; align-items: center; gap: 6px; font: 700 12.5px Inter, sans-serif; color: #7a5a0c; cursor: pointer; }
${X} .pk-ay img { width: 22px; height: 22px; }
${X} .pk-ay.used { color: #9aa48c; }
${X} .pk-empty { margin-left: auto; white-space: nowrap; flex: none; font: 800 12.5px Inter, sans-serif; color: #9c3b2c; background: #fff; border: 2px solid #e3b1a8; border-radius: 999px; padding: 3px 12px; cursor: pointer; }
${X} .pk-empty:disabled { opacity: .4; cursor: default; }
${X} .pk-dpop { left: 14px; width: 460px; }
${X} .pk-dpop::after { left: 362px; }
${X} .pk-dlist { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; max-height: 230px; overflow: auto; }
${X} .pk-dish { display: flex; align-items: center; gap: 7px; border: 2px solid var(--lm-edge); background: #fff; border-radius: 12px; padding: 4px 8px 4px 4px; font: 700 13px Inter, sans-serif; color: var(--lm-ink); cursor: pointer; text-align: left; }
${X} .pk-dish:hover { background: #eefadb; }
${X} .pk-dish img { width: 30px; height: 30px; border-radius: 8px; object-fit: contain; }
${X} .pk-dish span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${X} .pk-dish em { display: flex; gap: 2px; } ${X} .pk-dish em i { width: 9px; height: 9px; border-radius: 50%; }
${X} .pk-mpop { left: -40px; width: 780px; padding-bottom: 10px; }
${X} .pk-mpop::after { left: 300px; }
${X} .pk-mbody { display: flex; gap: 12px; }
${X} .pk-mleft { flex: 1; min-width: 0; }
${X} .pk-mtip { flex: none; width: 210px; background: #f6fcea; border: 2px solid var(--lm-edge); border-radius: 14px; padding: 10px; min-height: 150px; }
${X} .pk-mfoot { margin-top: 6px; font: 600 12px Inter, sans-serif; color: #7a5a0c; }
${X} .pk-matimg { image-rendering: pixelated; object-fit: contain; }
${X} .pk-protw { color: #b0700c; }
${X}.is-dragging.drag-in .pk-mpop { opacity: .55; pointer-events: none; }
${X} .pk-res { display: flex; gap: 12px; align-items: flex-start; background: var(--lm-card); border: 2.5px solid var(--lm-edge); border-radius: 16px; padding: 10px 12px; }
${X} .pk-res.is-idle { align-items: center; border-style: dashed; background: rgba(255,255,255,.6); }
${X} .pk-res.is-idle b { display: block; font-size: 15px; } ${X} .pk-res.is-idle span { color: var(--lm-soft); font-size: 13px; }
${X} .pk-res.is-unk { border-color: #b598e6; background: linear-gradient(180deg, #fbf8ff, #fffef7); }
${X} .pk-res.is-house { border-color: #e3b04b; background: linear-gradient(180deg, #fff8e2, #fffef7); }
${X} .pk-resico { flex: none; width: 50px; height: 50px; border-radius: 14px; display: grid; place-items: center; background: #eefadb; border: 2px solid var(--lm-edge); font-size: 24px; color: var(--lm-deep); overflow: hidden; }
${X} .pk-resico img { width: 100%; height: 100%; object-fit: cover; }
${X} .pk-q { font: 900 30px Inter, sans-serif; color: var(--lm-plum); animation: pkQ 1.6s ease-in-out infinite; }
@keyframes pkQ { 50% { transform: rotate(-10deg) scale(1.1); } }
${X} .pk-res.is-unk .pk-resico { background: #efe6fb; border-color: #b598e6; }
${X} .pk-resb { flex: 1; min-width: 0; }
${X} .pk-resn { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
${X} .pk-you { font: 900 11px Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: var(--lm-soft); }
${X} .pk-resn b { font: 900 17px Inter, sans-serif; color: var(--lm-deep2); }
${X} .pk-res.is-unk .pk-resn b { color: var(--lm-plum); }
${X} .pk-tag { font: 800 11.5px Inter, sans-serif; border-radius: 999px; padding: 2px 9px; background: #e3f4c6; color: var(--lm-deep2); white-space: nowrap; }
${X} .pk-tag.new { background: #ece2fb; color: #5b34a0; } ${X} .pk-tag.gold { background: #fbecc4; color: #7a5a0c; }
${X} .pk-tag.bo { background: #fde4d8; color: #9c3b2c; font-size: 11px; vertical-align: 1px; }
${X} .pk-res ul { list-style: none; margin: 6px 0 0; padding: 0; display: grid; gap: 4px; }
${X} .pk-fx { display: flex; align-items: center; gap: 8px; font-size: 14px; }
${X} .pk-fx input { width: 17px; height: 17px; margin: 0; accent-color: var(--lm-deep); flex: none; }
${X} .pk-fx .ic { width: 22px; text-align: center; color: var(--lm-deep); flex: none; }
${X} .pk-fx .ic img, ${X} .pk-fx .ic .mcat-img { width: 18px; height: 18px; vertical-align: middle; }
${X} .pk-fx small { margin-left: auto; color: var(--lm-soft); font-weight: 700; font-size: 12px; white-space: nowrap; }
${X} .pk-fx.is-off > span:not(.ic) { text-decoration: line-through; opacity: .5; }
${X} .pk-fx.is-unk .ic { font-weight: 900; color: var(--lm-plum); }
${X} .pk-uses { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 6px; }
${X} .pk-use { display: inline-flex; align-items: center; gap: 4px; font: 700 12.5px Inter, sans-serif; color: #243d14; border: 2px solid var(--tc); background: #fff; border-radius: 999px; padding: 1px 9px 1px 2px; }
${X} .pk-use img { width: 20px; height: 20px; object-fit: contain; image-rendering: pixelated; }
${X} .pk-use.prot { background: #fff6e0; border-style: dashed; }
${X} .pk-bar { display: flex; align-items: center; gap: 10px; padding-top: 11px; }
${X} .pk-seg { display: inline-flex; border: 2.5px solid var(--lm-deep); border-radius: 12px; overflow: hidden; flex: none; }
${X} .pk-seg button { border: 0; border-radius: 0; background: #fff; color: var(--lm-deep2); font: 900 13px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; padding: 7px 13px; cursor: pointer; }
${X} .pk-seg button + button { border-left: 2px solid var(--lm-deep); }
${X} .pk-seg button[aria-pressed="true"] { background: var(--lm-deep); color: #fff; }
${X} .pk-seg button:disabled { color: #a8b49b; background: #f1f4ec; cursor: not-allowed; text-decoration: line-through; }
${X} .pk-heart { color: var(--lm-pink); margin-left: 3px; }
${X} .pk-hint { flex: 1; min-width: 0; font-size: 13.5px; font-weight: 600; color: var(--lm-soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${X} .pk-knife { flex: none; display: inline-flex; align-items: center; gap: 5px; font: 800 12.5px Inter, sans-serif; color: var(--lm-deep); cursor: pointer; white-space: nowrap; }
${X} .pk-knife input { margin: 0; accent-color: var(--lm-deep); }
${X} .pk-eat { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; font: 700 12.5px Inter, sans-serif; color: var(--lm-soft); overflow: hidden; }
${X} .pk-eat button { flex: none; width: 32px; height: 32px; padding: 0; border-radius: 50%; border: 2.5px solid var(--lm-edge); background: #fff; cursor: pointer; overflow: hidden; }
${X} .pk-eat button img { width: 100%; height: 100%; object-fit: cover; }
${X} .pk-eat button[aria-pressed="true"] { border-color: var(--lm-deep); box-shadow: 0 0 0 3px rgba(124,191,47,.45); }
${X} .pk-btn { flex: none; font: 900 14px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; border-radius: 13px; padding: 9px 16px; cursor: pointer; border: 2.5px solid var(--lm-edge2); background: #fff; color: var(--lm-deep2); }
${X} .pk-btn.cook { background: linear-gradient(180deg, #4e9a1c, var(--lm-deep)); color: #fff; border-color: var(--lm-deep2); padding: 10px 24px; font-size: 15px; box-shadow: 0 4px 0 var(--lm-deep2); }
${X} .pk-btn.cook:not(:disabled) { animation: pkBreathe 1.8s ease-in-out infinite; }
${X} .pk-btn:active:not(:disabled) { transform: scale(1.08,.9); }
${X} .pk-btn:disabled { filter: grayscale(.85); opacity: .5; cursor: not-allowed; box-shadow: none; animation: none; }
@keyframes pkBreathe { 50% { transform: scale(1.04); } }
${X} .pk-watching { margin-left: auto; padding: 6px 14px; border-radius: 999px; background: var(--lm-soft); color: #fff; font: 800 13px Inter, sans-serif; white-space: nowrap; }
${X} .pk-roll { padding-top: 10px; }
${X} .pk-rollh { display: flex; align-items: center; gap: 10px; } ${X} .pk-rollh b { font: 900 17px Inter, sans-serif; color: var(--lm-plum); }
${X} .pk-left { margin-left: auto; font: 700 12.5px Inter, sans-serif; color: var(--lm-soft); }
${X} .pk-rollb { display: flex; align-items: center; gap: 16px; margin-top: 10px; background: var(--lm-card); border: 2.5px solid #b598e6; border-radius: 16px; padding: 12px 14px; min-height: 96px; }
${X} .pk-die { flex: none; width: 72px; height: 72px; display: grid; place-items: center; font: 900 32px Inter, sans-serif; color: #fff; background: linear-gradient(160deg, #9a72dd, var(--lm-plum)); border-radius: 18px; clip-path: polygon(50% 0, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%); }
${X} .pk-die.spin { animation: pkSpin .45s linear infinite; }
@keyframes pkSpin { to { transform: rotate(360deg); } }
${X} .pk-rollt { display: grid; gap: 5px; } ${X} .pk-rollt > b { font: 900 18px Inter, sans-serif; }
${X} .pk-rollt > span { color: var(--lm-soft); font-size: 13px; }
${X} .pk-picks { display: flex; flex-wrap: wrap; gap: 6px; }
${X} .pk-picks button { font: 800 13px Inter, sans-serif; border: 2px solid #b598e6; background: #fff; color: #4a2c86; border-radius: 999px; padding: 3px 12px; cursor: pointer; }
${X} .pk-picks button[aria-pressed="true"] { background: var(--lm-plum); color: #fff; border-color: var(--lm-plum); }
${X} .pk-picks button:disabled { opacity: .35; text-decoration: line-through; cursor: not-allowed; }
${X} .pk-preview { font-size: 14px; font-weight: 600; }
${X} .pk-msg { position: absolute; left: 50%; top: -46px; transform: translateX(-50%); z-index: 12; background: #fff3f0; color: #9c3b2c; border: 2px solid #e3b1a8; border-radius: 999px; padding: 5px 14px; font: 800 13px Inter, sans-serif; white-space: nowrap; }
.fu-pk-ghost { position: fixed; z-index: 100000; width: 48px; height: 48px; object-fit: contain; transform: translate(-50%, -60%) rotate(-8deg) scale(1.1); pointer-events: none; filter: drop-shadow(0 6px 6px rgba(0,0,0,.35)); }
/* r7c: cooking anticipation + the dish reveal */
${X} .pk.is-cooking .pk-pot { animation: pkCookShake .32s ease-in-out infinite; border-style: solid; }
@keyframes pkCookShake { 0%,100% { transform: rotate(0) scale(1.03); } 25% { transform: rotate(-3deg) translateY(-2px) scale(1.05,1.0); } 75% { transform: rotate(3deg) translateY(-1px) scale(1.0,1.05); } }
${X} .pk.is-cooking .pk-steam { opacity: 1; transform: scale(1.6); top: -30px; }
${X} .pk.is-cooking .pk-steam i { animation-duration: .9s; }
${X} .pk.is-cooking .pk-btn.cook { animation: pkBreathe .5s ease-in-out infinite; }
${X} .pk.is-cooking .pk-jars, ${X} .pk.is-cooking .pk-res, ${X} .pk.is-cooking .pk-seg, ${X} .pk.is-cooking [data-cancel] { opacity: .55; filter: saturate(.6); transition: opacity .2s; }
${X} .pk-toast { position: fixed; left: 50%; top: 23vh; transform: translateX(-50%); z-index: 20; display: flex; align-items: center; gap: 18px; background: var(--lm-card); border: 4px solid var(--lm-edge2); border-radius: 20px;
  padding: 16px 26px 16px 18px; box-shadow: 0 18px 44px rgba(0,0,0,.5), 0 0 0 6px rgba(168,215,99,.35); color: var(--lm-ink); font: 500 14px Inter, sans-serif; pointer-events: auto; animation: pkPop .35s cubic-bezier(.3,1.5,.5,1); }
${X} .pk-toast > div > b { display: block; font: 900 26px Inter, sans-serif; color: var(--lm-deep2); }
${X} .pk-toast.burst { animation: pkReveal .75s cubic-bezier(.34,1.56,.64,1) both; }
@keyframes pkReveal { 0% { transform: translateX(-50%) scale(.3) rotate(-4deg); opacity: 0; } 55% { transform: translateX(-50%) scale(1.12) rotate(2deg); opacity: 1; } 78% { transform: translateX(-50%) scale(.97) rotate(-.5deg); } 100% { transform: translateX(-50%) scale(1); } }
${X} .pk-rimg { position: relative; flex: none; width: 84px; height: 84px; display: grid; place-items: center; }
${X} .pk-rimg img { position: relative; z-index: 1; width: 72px; height: 72px; border-radius: 16px; object-fit: contain; filter: drop-shadow(0 4px 6px rgba(0,0,0,.3)); }
${X} .pk-toast.burst .pk-rimg img { animation: pkDishPop .9s .15s cubic-bezier(.34,1.7,.6,1) both; }
@keyframes pkDishPop { 0% { transform: scale(0) rotate(-25deg); } 60% { transform: scale(1.25) rotate(8deg); } 100% { transform: none; } }
${X} .pk-rays { position: absolute; inset: -34px; border-radius: 50%; background: repeating-conic-gradient(from 0deg, rgba(255,236,140,.75) 0 10deg, rgba(255,236,140,0) 10deg 24deg);
  -webkit-mask: radial-gradient(circle, #000 30%, transparent 70%); mask: radial-gradient(circle, #000 30%, transparent 70%); animation: pkSpinRays 6s linear infinite; }
${X} .pk-toast.burst .pk-rays { animation: pkRaysIn .6s ease-out both, pkSpinRays 6s linear infinite; }
@keyframes pkSpinRays { to { transform: rotate(360deg); } }
@keyframes pkRaysIn { from { opacity: 0; transform: scale(.2); } }
${X} .pk-kick { display: block; font: 900 11.5px Inter, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: var(--lm-edge2); }
${X} .pk-toast.burst::before { content: ""; position: absolute; inset: -4px; border-radius: 20px; background: #fffbe0; animation: pkFlash .55s ease-out both; pointer-events: none; z-index: 3; }
@keyframes pkFlash { 0% { opacity: .95; } 100% { opacity: 0; } }
${X} .pk-spark { position: absolute; z-index: 30; width: 11px; height: 11px; border-radius: 50%; pointer-events: none; box-shadow: 0 0 8px rgba(255,255,220,.9); }
${X} .pk-spark.star { width: 14px; height: 14px; border-radius: 2px; clip-path: polygon(50% 0, 61% 38%, 100% 50%, 61% 62%, 50% 100%, 39% 62%, 0 50%, 39% 38%); }
${X} .pk-toast.has-save { align-items: flex-start; }
${X} .pk-save { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 2px dashed var(--lm-edge); }
${X} .pk-saveico { width: 38px; height: 38px; border-radius: 10px; border: 2px solid var(--lm-edge); background: #fff; display: grid; place-items: center; }
${X} .pk-saveico img { width: 30px; height: 30px; border-radius: 6px; object-fit: contain; }
${X} .pk-save input { width: 210px; height: 36px; border-radius: 10px; border: 2px solid var(--lm-edge2); padding: 0 10px; font: 700 15px Inter, sans-serif; color: var(--lm-ink); background: #fff; }
${X} .pk-save .pk-btn.cook { padding: 7px 14px; font-size: 13px; animation: none; }
${X} .pk-save.is-done { color: var(--lm-deep); font: 800 14px Inter, sans-serif; }
${X} .pk-toast.timed { cursor: pointer; }
${X} .pk-tline { position: absolute; left: 18px; right: 18px; bottom: 6px; height: 4px; border-radius: 4px; background: linear-gradient(90deg, #7cbf2f, #b7e86a); transform-origin: left center; animation: pkTimer ${TIMED_MS / 1000}s linear forwards; }
${X} .pk-toast.burst .pk-tline { animation-delay: .45s; }
${X} .pk-toast:hover .pk-tline { animation-play-state: paused; }
@keyframes pkTimer { from { transform: scaleX(1); } to { transform: scaleX(0); } }
${X} .pk-tx { position: absolute; top: 8px; right: 10px; width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--lm-edge); background: #fff; color: var(--lm-soft); font: 900 16px/1 Inter, sans-serif; cursor: pointer; padding: 0; }
${X} .pk-notnow { padding: 7px 12px; font-size: 13px; }
${X} .pk-later { margin-top: 6px; font: 600 12px Inter, sans-serif; color: var(--lm-soft); }
${X} .pk-dishbtn.pk-got { animation: pkBump .55s cubic-bezier(.3,1.6,.5,1); background: var(--lm-deep); color: #fff; }
@media (prefers-reduced-motion: reduce) { ${X} *, ${X} *::before, ${X} *::after { animation: none !important; transition: none !important; } ${X} .pk-tline { animation: pkTimer ${TIMED_MS / 1000}s linear forwards !important; } }
` + MX.gridCSS(X) + _gxCss.replace(/^\./gm, `${X} .`);
  document.head.appendChild(s);
}

/** Open the Pot. Resolves with the plan, or null on Cancel / Escape / externalCancel (out of battle: always null). */
export async function openKitchen({ spec = {}, externalCancel = null, mirror = false } = {}) {
  return (await mountKitchen({ spec, externalCancel, mirror })).result;
}

/** The other players' read-only Pot (gourmet-kitchen-watch.js): the same window, fed the cook's live state. */
export async function watchKitchen({ spec = {} } = {}) {
  const h = await mountKitchen({ spec, watch: true });
  return { apply: h.apply, close: h.close };
}

async function mountKitchen({ spec = {}, externalCancel = null, mirror = false, watch = false } = {}) {
  await linker();
  ensureStyles();
  if (watch && document.querySelector(`#${ROOT_ID}:not(.is-watch)`)) return { result: Promise.resolve(null), apply: () => {}, close: () => {} };
  document.getElementById(ROOT_ID)?.remove();
  const mid = mirror ? (foundry.utils?.randomID?.() ?? `gk-${Date.now()}`) : null;
  const send = (msg) => { if (mid) sendKitchenWatch({ ...msg, id: mid }); };
  let lastSig = "";

  const menu = spec.conflict === false;   // out of battle: Party Menu › Class › Open the Pot
  const actor = spec.actorUuid ? globalThis.fromUuidSync?.(spec.actorUuid) : null;
  const sk = spec.skills ?? {};
  const lv = Number(spec.lv) || 0;
  const icons = spec.icons ?? {};
  let base = R.normalize(spec.state);
  let mats = Array.isArray(spec.mats) ? spec.mats : [];
  let ip = Number(spec.ip) || 0;
  const mp = Number(spec.mp) || 0;
  // K = the live pot. pot entries: { t (taste now), from? (before Season), src: null | { id } }
  const K = { pantry: { ...base.pantry }, pot: [], open: false, dishes: false, mats: false, mtab: "", mode: null, skip: [], ayce: false, seasonAt: -1,
    knife: false, learned: {}, pickTo: [], flow: "build", roll: null, cooking: false, done: null, eater: spec.actorUuid ?? null, sel: null };
  let pop = "", plop = -1, burst = false, why = "";
  const book = () => ({ ...base.book, ...K.learned });
  const ayceReady = () => !!sk.ayce && !(base.ayce && base.ayce.scene && base.ayce.scene === spec.sceneKey);
  const cap = () => (K.ayce && ayceReady() ? 4 : 3);
  const usedMat = (id) => K.pot.filter((x) => x.src?.id === id).length;
  const usedMap = () => { const o = {}; for (const x of K.pot) if (x.src?.id) o[x.src.id] = (o[x.src.id] || 0) + 1; return o; };
  const matOf = (id) => mats.find((m) => m.id === id) ?? null;
  const counts = () => MX.tasteCounts(K.pantry, mats, usedMap());
  const clickAvail = (t) => { const c = counts()[t]; return c.pantry + c.safe; };
  const tastes = () => K.pot.map((x) => x.t);
  const seasonIdx = () => K.pot.findIndex((x) => x.from);
  const pantryWithPot = () => { const p = { ...K.pantry }; K.pot.forEach((x) => { if (!x.src) p[x.from || x.t] = (p[x.from || x.t] ?? 0) + 1; }); return p; };
  const imgOf = (x) => (x.src ? matOf(x.src.id)?.img : TASTE_ICON[x.from || x.t]) || TASTE_ICON[x.t];
  const planNow = () => {
    const si = seasonIdx();
    const off = {}; K.skip.forEach((k) => { off[k] = true; });
    const args = {
      state: { ...base, book: book(), pantry: pantryWithPot() }, counter: K.pot.map((x) => x.from || x.t), src: K.pot.map((x) => x.src ?? null),
      season: si >= 0 ? { i: si, to: K.pot[si].t } : null, order: [], off, skills: sk, lv, conflict: !menu, knife: K.knife, extra: 0, ip, mp, sceneKey: spec.sceneKey,
    };
    const p0 = R.planCook({ ...args, mode: "serve" });
    const house = !!p0.houseReady;
    const p = R.planCook({ ...args, spec: house, mode: mode(p0) });
    return { ...p, args, house };
  };
  const mode = (p) => (menu ? "serve" : K.mode || R.guessSide({ ...base, book: book() }, p.tastes));
  const dishFor = (ts) => (ts.length >= 2 ? R.dishFor(base, ts) : null);

  const root = document.createElement("div");
  root.id = ROOT_ID;
  if (watch) root.classList.add("is-watch");
  if (menu && !watch) root.classList.add("is-menu");
  document.body.appendChild(root);
  root.innerHTML = `<div class="host"></div>`;
  const host = root.firstChild;
  const hudHost = hostClassHud({ root, host, kind: "gourmet", actorRef: spec.actorUuid, watch, ownerPlace: placeHost, apply: (st) => apply(st), label: "Pot",
    sfx: { sel: "[data-fold],[data-mode],[data-dishes],[data-mats],[data-mtab],[data-dish],[data-cancel],[data-pick],[data-learn],[data-eat],[data-skip],[data-ayce],[data-emptypot]", noClick: "[data-jar],[data-mat],[data-pot],[data-cook]" } });
  if (menu) placeHost(root);

  // ── sound (camp cooking files; only a playable copy makes sound) ──
  const playable = () => !watch && hudHost.mode !== "watch" && !hudHost.locked;
  let cookSnd = null;
  const snd = (k) => { if (!playable()) return null; try { return playSfx(SND[k][0], SND[k][1]); } catch { return null; } };
  const cookOn = () => { cookSnd?.fadeOut?.(0.05); cookSnd = snd("cook"); };
  const cookOff = (s = 0.26) => { cookSnd?.fadeOut?.(s); cookSnd = null; };
  const setOpen = (v) => { if (K.open === v) return; K.open = v; pop = v ? "sub" : ""; if (v) cookOn(); else { cookOff(); snd("close"); } };

  // party members (out of battle: who eats it)
  let party = [];
  if (menu && !watch) {
    try {
      const list = await globalThis.CampSystem?.Party?.resolve?.();
      party = (Array.isArray(list) ? list : []).map((m) => m?.actor ?? (m?.actorId ? game.actors.get(m.actorId) : null)).filter(Boolean).map((a) => ({ uuid: a.uuid, name: a.name, img: a.img }));
    } catch { party = []; }
    if (actor && !party.some((u) => u.uuid === actor.uuid)) party.unshift({ uuid: actor.uuid, name: actor.name, img: actor.img });
  }

  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  const finish = (val) => {
    if (done) return;
    done = true;
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerup", onUp, true);
    DR?.g?.remove();
    clearTimeout(cookT); clearTimeout(doneT);
    cookOff();
    previewCost(null);
    hudHost.release();
    root.remove();
    send({ op: "close", cooked: !!val, name: val?.name ?? "" });
    resolveFn(val);
  };
  externalCancel?.then?.(() => finish(null));
  if (mid) send({ op: "open", spec });

  // the battle plate's jars show what this pot will take (gourmet-gauge.js)
  const actorId = actor?.id ?? null;
  let lastNeed = "";
  async function previewCost(need) {
    if (watch || menu || !actorId) return;
    const sig = JSON.stringify(need); if (sig === lastNeed) return; lastNeed = sig;
    try { (await import("./gourmet-gauge.js")).previewGaugeCost(actorId, need); } catch { /* the plate is optional */ }
  }

  // ── actions ──
  function addTaste(t) {
    if (K.pot.length >= cap() || K.flow !== "build") return false;
    let e = null;
    if (K.pantry[t] > 0) { K.pantry[t]--; e = { t, src: null }; }
    else { const m = MX.autoPick(mats, t, usedMap()); if (m) e = { t, src: { id: m.id } }; }
    if (!e) { if (counts()[t].prot > 0) why = `Only protected ${TN[t]} left: open Materials and drag one in`; return false; }
    K.pot.push(e); plop = K.pot.length - 1; K.done = null; return true;
  }
  function addMat(id) {
    const m = matOf(id); if (!m || K.pot.length >= cap() || m.qty - usedMat(id) <= 0 || K.flow !== "build") return false;
    K.pot.push({ t: m.taste, src: { id } }); plop = K.pot.length - 1; K.done = null; return true;
  }
  function removeAt(i) {
    const x = K.pot[i]; if (!x) return;
    if (!x.src) K.pantry[x.from || x.t]++;
    K.pot.splice(i, 1);
    if (K.seasonAt === i) K.seasonAt = -1;
    K.done = null;
  }
  function emptyPot() { while (K.pot.length) removeAt(K.pot.length - 1); K.seasonAt = -1; }
  function setPick(t) { if (!(K.pantry.pick > 0)) return; K.pantry.pick--; K.pantry[t] = (K.pantry[t] ?? 0) + 1; K.pickTo.push(t); }
  function fillDish(d) {
    emptyPot(); K.skip = []; K.mode = null;
    if (d.tastes.length > 3 && ayceReady()) K.ayce = true;
    for (const t of d.tastes) if (!addTaste(t)) { emptyPot(); K.dishes = false; flashMsg(why || `Not enough ${TN[t]} for ${d.name}`); why = ""; return false; }
    K.mode = menu ? null : R.sideOfDish(base, d); K.dishes = false; playDropSfx(); return true;
  }

  // ── markup ──
  const jarHTML = (t) => {
    const c = counts()[t], inPot = K.pot.filter((x) => (x.from || x.t) === t).length, n = c.pantry + c.safe, busy = K.flow !== "build" || watch;
    const tip = `${TN[t]}: ${c.pantry} in the pantry + ${c.safe} materials${c.prot ? ` (+${c.prot} protected, in Materials)` : ""}`;
    return `<button type="button" class="pk-jar${n ? "" : " is-empty"}" data-jar="${t}" style="--tc:${tc(t)}" aria-label="${esc(tip)}" data-tooltip="${esc(tip)}" ${n && !busy ? "" : "disabled"}>`
      + `<img src="${TASTE_ICON[t]}" alt="" draggable="false"><span class="pk-jn">${TN[t]}</span><b class="pk-jc">${n}</b>${inPot ? `<i class="pk-jin">${inPot} in pot</i>` : ""}</button>`;
  };
  const pickJar = () => (K.pantry.pick > 0 && !watch ? `<div class="pk-jar pick" data-tooltip="A Pick ingredient: click a colour to make it that taste"><span class="pk-q2">?</span><span class="pk-jn">Pick</span><b class="pk-jc" style="--tc:#9a8f7c">${K.pantry.pick}</b>`
    + `<span class="pk-pickc">${T.map((t) => `<button type="button" data-pick="${t}" style="--tc:${tc(t)}" aria-label="Make it ${TN[t]}" data-tooltip="Make it ${TN[t]}"></button>`).join("")}</span></div>` : "");
  function potHTML() {
    const n = K.pot.length, full = n >= cap();
    const floaters = K.pot.map((x, i) => `<img class="pk-float f${i}${i === plop ? " plop" : ""}" src="${esc(imgOf(x))}" alt="">`).join("");
    return `<div class="pk-potwrap"><button type="button" class="pk-pot${n ? " has" : ""}${full ? " is-full" : ""}${K.open ? " is-open" : ""}" data-pot aria-expanded="${K.open}" aria-label="The pot: ${n} of ${cap()} ingredients. Click to look inside.">`
      + `<span class="pk-steam" aria-hidden="true"><i></i><i></i><i></i></span><span class="pk-floats">${floaters}</span><img class="pk-potimg" src="${POT_IMG}" alt="" draggable="false"><span class="pk-count">${n}/${cap()}</span></button>`
      + `<div class="pk-pothint">${n ? (K.open ? "Click the pot to close" : "Click to look inside") : "Drag ingredients here"}</div></div>`;
  }
  function subHUD() {
    const slots = [], si = seasonIdx();
    for (let i = 0; i < cap(); i++) {
      const x = K.pot[i];
      if (!x) { slots.push(`<div class="pk-slot is-empty${i === 3 ? " is-ayce" : ""}" data-slot="${i}">${i === 3 ? `${icons.ayce ? `<img src="${esc(icons.ayce)}" alt="">` : ""}All You<br>Can Eat` : "<b>+</b>Drop here"}</div>`); continue; }
      const seasonBtn = sk.salt && !watch && (si < 0 || si === i) ? `<button type="button" class="pk-season" data-season="${i}" data-tooltip="Salt and Pepper: change this taste (2 IP, once per dish)"><i class="fa-solid fa-wand-magic-sparkles"></i> Season</button>` : "";
      const was = x.from ? `, was ${TN[x.from]}` : "";
      const m = x.src ? matOf(x.src.id) : null;
      const body = m ? `<img class="pk-matimg" src="${esc(m.img)}" alt="" data-drag-slot="${i}" draggable="false"><span>${esc(m.name)}<em>${TN[x.t]}${was}${MX.isProt(m) ? ` · <b class="pk-protw">${m.recipes.length ? "recipe core" : m.rarity}</b>` : ""}</em></span>`
        : `<img src="${TASTE_ICON[x.from || x.t]}" alt="" data-drag-slot="${i}" draggable="false"><span>${TN[x.t]}<em>Pantry${was}</em></span>`;
      slots.push(`<div class="pk-slot" data-slot="${i}" style="--tc:${tc(x.t)}">${watch ? "" : `<button type="button" class="pk-out" data-out="${i}" aria-label="Take ${TN[x.t]} out">×</button>`}${body}${seasonBtn}</div>`);
    }
    const sx = K.pot[K.seasonAt];
    const picker = K.seasonAt >= 0 && sx && !watch ? `<div class="pk-seasonpick"><span>Season into…</span>${T.filter((t) => t !== (sx.from || sx.t)).map((t) => `<button type="button" data-seasonto="${t}" style="--tc:${tc(t)}"><img src="${TASTE_ICON[t]}" alt="">${TN[t]}</button>`).join("")}${sx.from ? `<button type="button" data-seasonto="${sx.from}" style="--tc:${tc(sx.from)}">Undo</button>` : ""}<b>2 IP</b></div>` : "";
    const ay = !sk.ayce ? "" : !ayceReady() ? `<span class="pk-ay used">All You Can Eat used this battle</span>`
      : menu ? "" : `<label class="pk-ay"><input type="checkbox" data-ayce ${K.ayce ? "checked" : ""} ${watch ? "disabled" : ""}> ${icons.ayce ? `<img src="${esc(icons.ayce)}" alt="">` : ""} All You Can Eat: 4th slot, once per battle</label>`;
    return `<div class="pk-sub${pop === "sub" ? " pop" : ""}" role="dialog" aria-label="In the pot"><div class="pk-subh"><b>In the pot</b><span>Drag one out to put it back in the pantry</span>${watch ? "" : `<button type="button" class="pk-x" data-pot aria-label="Close">×</button>`}</div>`
      + `<div class="pk-slots">${slots.join("")}</div>${picker}<div class="pk-subf">${ay}${watch ? "" : `<button type="button" class="pk-empty" data-emptypot ${K.pot.length ? "" : "disabled"}>Empty the pot</button>`}</div></div>`;
  }
  function resultHTML(p) {
    const ts = p.tastes;
    if (ts.length < 2) return `<div class="pk-res is-idle"><span class="pk-resico"><i class="fa-solid fa-bowl-food"></i></span><div><b>Put 2 or 3 ingredients in the pot</b><span>Each pair of tastes gives one effect. Your Cookbook remembers every pair you've cooked.</span></div></div>`;
    const unk = p.unknown.length, dish = dishFor(ts), isHouse = p.house;
    const name = isHouse ? "Specialty of the House" : unk ? "Unknown delicacy" : dish ? dish.name : R.autoName(ts);
    const ico = isHouse ? (icons.specialty ? `<img src="${esc(icons.specialty)}" alt="">` : `<i class="fa-solid fa-star"></i>`) : unk ? `<span class="pk-q">?</span>` : dish?.icon ? `<img src="${esc(dish.icon)}" alt="">` : `<i class="fa-solid fa-bowl-food"></i>`;
    const tag = isHouse ? `<span class="pk-tag gold">House recipe</span>` : unk ? `<span class="pk-tag new">${unk} new pair${unk > 1 ? "s" : ""}</span>` : dish ? `<span class="pk-tag">Saved dish</span>` : `<span class="pk-tag">Not saved yet</span>`;
    const known = p.pairs.filter((k) => book()[k]);
    const multi = known.length + unk > 1;
    const bo = (e) => R.D12[e.roll]?.conflict;
    const lines = isHouse ? [`<li class="pk-fx"><span class="ic"><i class="fa-solid fa-star"></i></span><span>Your three House effects, instead of the pairs</span></li>`]
      : known.map((k) => {
        const e = book()[k], a = p.active.find((x) => x.k === k), on = !K.skip.includes(k), note = a?.why && a.why !== "left out" && !(menu && bo(e)) ? ` <small>(${esc(a.why)})</small>` : "";
        return `<li class="pk-fx${on ? "" : " is-off"}">${multi && !watch ? `<input type="checkbox" data-skip="${k}" ${on ? "checked" : ""} aria-label="Use this effect">` : ""}<span class="ic">${_cat ? _cat(e) : ""}</span><span>${fxText(R.effectText(e, lv))}${note}${menu && bo(e) ? ` <span class="pk-tag bo" data-tooltip="Results 5-12 only work in a conflict">Battle only</span>` : ""}</span><small>${k.split("+").map((t) => TN[t]).join(" + ")}</small></li>`;
      }).concat(p.unknown.map((k) => `<li class="pk-fx is-unk"><span class="ic">?</span><span><b>???</b> New pair: rolls a d12 when you cook${menu ? ` <span class="pk-tag bo">5-12 work only in battle</span>` : ""}</span><small>${k.split("+").map((t) => TN[t]).join(" + ")}</small></li>`));
    const uses = K.pot.map((x) => {
      if (!x.src) return `<span class="pk-use" style="--tc:${tc(x.from || x.t)}"><img src="${TASTE_ICON[x.from || x.t]}" alt="">Pantry ${TN[x.from || x.t]}</span>`;
      const m = matOf(x.src.id); return m ? `<span class="pk-use${MX.isProt(m) ? " prot" : ""}" style="--tc:${tc(m.taste)}"><img src="${esc(m.img)}" alt="">${esc(m.name)}</span>` : "";
    }).join("");
    const errs = p.errors.filter((x) => !/^Put 2|Specialty of the House needs/.test(x));
    return `<div class="pk-res${unk && !isHouse ? " is-unk" : ""}${isHouse ? " is-house" : ""}"><span class="pk-resico">${ico}</span><div class="pk-resb"><div class="pk-resn"><span class="pk-you">You'll get</span><b>${esc(name)}</b>${tag}</div><ul>${lines.join("")}</ul>`
      + `<div class="pk-uses"><span class="pk-you">Uses</span>${uses}${p.cost.ip ? `<span class="pk-use" style="--tc:#e3b04b">Season · 2 IP</span>` : ""}</div>${errs.length ? `<div class="pk-uses" style="color:#9c3b2c;font-weight:800">${esc(errs[0])}</div>` : ""}</div></div>`;
  }
  function barHTML(p) {
    const m = mode(p), ok = p.tastes.length >= 2 && p.ok && !K.cooking;
    if (watch) return `<div class="pk-bar"><span class="pk-hint">${esc(spec.actorName || "The cook")} is cooking…</span><span class="pk-watching">${K.flow === "roll" ? "Rolling a new pair…" : K.cooking ? "Cooking…" : "Watching"}</span></div>`;
    const love = Number(sk.love) || 0;
    const seg = `<span class="pk-seg" role="group" aria-label="Serve or Strike"><button type="button" data-mode="serve" aria-pressed="${m === "serve"}" data-tooltip="Serve: you or an ally eats it${love ? ` · Made with Love: add up to ${love} more allies on the action card, 10 MP each` : ""}">Serve${love ? ` <i class="fa-solid fa-heart pk-heart"></i>+${love}` : ""}</button><button type="button" data-mode="strike" aria-pressed="${m === "strike"}" ${menu ? 'disabled data-tooltip="Strike needs a battle"' : 'data-tooltip="Strike: a free attack, no damage; the dish lands on each enemy hit"'}>Strike</button></span>`;
    let mid2;
    if (menu) mid2 = `<span class="pk-eat"><span>Who eats it:</span>${party.map((u) => `<button type="button" data-eat="${esc(u.uuid)}" aria-pressed="${K.eater === u.uuid}" aria-label="${esc(u.name)}" data-tooltip="${esc(u.name)}"><img src="${esc(u.img)}" alt=""></button>`).join("")}</span>`;
    else {
      const hint = p.tastes.length < 2 ? "" : m === "serve" ? "An ally eats it" : "Enemies hit eat it";
      const knifeOk = m === "strike" && sk.knife && K.pot.length <= 2;
      mid2 = `<span class="pk-hint" title="${hint}">${hint}</span>${knifeOk ? `<label class="pk-knife" data-tooltip="Knife and Fork: this Strike deals damage (HR 0)"><input type="checkbox" data-knife ${K.knife ? "checked" : ""}><i class="fa-solid fa-utensils"></i> K&amp;F</label>` : ""}`;
    }
    const label = K.cooking ? "Cooking…" : p.unknown.length && !p.house ? "Cook &amp; discover" : "Cook";
    return `<div class="pk-bar">${seg}${mid2}<button type="button" class="pk-btn" data-cancel>${menu ? "Close" : "Cancel"}</button><button type="button" class="pk-btn cook" data-cook ${ok ? "" : "disabled"}>${label}</button></div>`;
  }
  function rollHTML() {
    const r = K.roll, k = r.keys[r.i], d = R.D12[r.res?.roll] ?? {};
    const left = r.keys.length - r.i;
    const choices = d.choice ?? null;
    const needPick = !!choices;
    const body = !r.res ? `<div class="pk-die spin">?</div><b>Rolling…</b>`
      : `<div class="pk-die">${r.res.roll}</div><div class="pk-rollt"><b>${esc(d.name)}</b>${needPick ? `<span>Pick the detail:</span><div class="pk-picks">${choices.map((c) => `<button type="button" data-dpick="${esc(c)}" aria-pressed="${r.pick === c}" ${r.res.free.includes(c) && !watch ? "" : "disabled"}>${esc(c)}</button>`).join("")}</div>` : `<span>No detail to pick.</span>`}`
        + `${r.pick != null || !needPick ? `<div class="pk-preview">${fxText(R.effectText({ roll: r.res.roll, pick: r.pick ?? "" }, lv))}</div>` : ""}</div>`;
    return `<div class="pk-roll"><div class="pk-rollh"><span class="pk-tag new">New pair</span><b>${k.split("+").map((t) => TN[t]).join(" + ")}</b><span class="pk-left">${left > 1 ? `${left} new pairs left` : "last one"}</span></div>`
      + `<div class="pk-rollb">${body}</div><div class="pk-bar"><span class="pk-hint">Learned for good: this pair always does this from now on.</span>${watch ? "" : `<button type="button" class="pk-btn cook" data-learn ${r.res && (r.pick != null || !needPick) ? "" : "disabled"}>Learn it</button>`}</div></div>`;
  }
  function matPop() {
    const u = usedMap();
    const sel = (K.sel && matOf(K.sel)) || mats.find((m) => (!K.mtab || m.taste === K.mtab) && m.qty - (u[m.id] || 0) > 0);
    return `<div class="pk-mpop${pop === "mats" ? " pop" : ""}" role="dialog" aria-label="Materials in your bag"><div class="pk-subh"><b>Materials</b><span>In ${esc(spec.actorName || "your")}'s bag. Click or drag one into the pot.</span><button type="button" class="pk-x" data-mats aria-label="Close">×</button></div>`
      + `<div class="pk-mbody"><div class="pk-mleft">${MX.gridHTML(mats, K.mtab, u, tc)}</div><div class="pk-mtip" aria-live="polite">${sel ? MX.tipHTML(sel, u[sel.id] || 0, tc) : ""}</div></div>`
      + `<div class="pk-mfoot"><i class="fa-solid fa-lock"></i> Locked = rare or a hot-pot recipe core: clicking a taste jar never uses it.</div></div>`;
  }
  function panel() {
    const p = planNow();
    const held = R.heldOf({ pantry: pantryWithPot() }), capN = R.capOf(sk.cooking);
    const nm = p.house ? "Specialty of the House" : p.unknown.length ? "Unknown delicacy" : dishFor(p.tastes)?.name ?? (p.tastes.length >= 2 ? R.autoName(p.tastes) : "");
    const head = `<div class="pk-hd">${icons.cooking ? `<img src="${esc(icons.cooking)}" alt="">` : ""}<b>${menu ? "Cooking" : "Free cooking"}</b><span class="pk-who">${esc(spec.actorName ?? "")}${menu ? " · out of battle" : ""}</span>`
      + `${K.fold && K.pot.length ? `<span class="pk-mini">${K.pot.map((x) => `<img src="${esc(imgOf(x))}" alt="${TN[x.t]}">`).join("")}<em>${esc(nm)}</em></span>` : ""}`
      + `<span class="pk-caps"><span class="pk-cap">Pantry <b>${held}</b>/${capN}</span><span class="pk-cap ip">IP <b>${ip}</b></span><span class="pk-cap mp">MP <b>${mp}</b></span></span>`
      + `<button type="button" class="pk-fold" data-fold aria-expanded="${!K.fold}" aria-label="${K.fold ? "Expand" : "Collapse"}">${K.fold ? "▸" : "▾"}</button></div>`;
    if (K.flow === "roll") return `<div class="pk">${head}${rollHTML()}</div>`;
    if (K.fold) return `<div class="pk is-folded${K.cooking ? " is-cooking" : ""}">${head}${barHTML(p)}</div>`;
    const dishPop = K.dishes ? `<div class="pk-dpop${pop === "dishes" ? " pop" : ""}"><div class="pk-subh"><b>My dishes</b><span>Click one to fill the pot</span><button type="button" class="pk-x" data-dishes aria-label="Close">×</button></div>`
      + `<div class="pk-dlist">${base.dishes.length ? base.dishes.map((d) => `<button type="button" class="pk-dish" data-dish="${esc(d.id)}" data-tooltip="${esc(d.name)}: ${d.tastes.map((t) => TN[t]).join(" + ")}">${d.icon ? `<img src="${esc(d.icon)}" alt="">` : `<i class="fa-solid fa-utensils"></i>`}<span>${esc(d.name)}</span><em>${d.tastes.map((t) => `<i style="background:${tc(t)}"></i>`).join("")}</em></button>`).join("") : `<span style="color:var(--lm-soft)">No saved dishes yet: cook one and press Save as dish.</span>`}</div></div>` : "";
    const matTotal = mats.reduce((n, m) => n + m.qty, 0);
    return `<div class="pk${K.cooking ? " is-cooking" : ""}${intro ? " intro" : ""}">${head}<div class="pk-main"><div class="pk-bag"><div class="pk-lbl"><span>Your pantry</span>`
      + `${watch ? "" : `<button type="button" class="pk-dishbtn" data-mats aria-expanded="${K.mats}"><i class="fa-solid fa-boxes-stacked"></i> Materials (${matTotal})</button><button type="button" class="pk-dishbtn pk-dishbtn2" data-dishes aria-expanded="${K.dishes}"><i class="fa-solid fa-book-open"></i> My dishes (${base.dishes.length})</button>`}</div>`
      + `<div class="pk-jars">${T.map(jarHTML).join("")}${pickJar()}</div></div><div class="pk-arrow" aria-hidden="true">➜</div>${potHTML()}</div>`
      + `${resultHTML(p)}${barHTML(p)}${dishPop}${K.open ? subHUD() : ""}${K.mats && !watch ? matPop() : ""}</div>`;
  }
  function toastHTML() {
    const d = K.done; if (!d) return "";
    const sv = d.save;
    const timed = !(sv && !sv.saved && menu) && !(sv && sv.saved);
    const saveRow = !sv || watch ? "" : sv.saved ? `<div class="pk-save is-done"><i class="fa-solid fa-check"></i> Saved to My dishes</div>`
      : `<div class="pk-save"><span class="pk-saveico" data-tooltip="Change the icon later: Class page › Dishes"><img src="${esc(sv.icon)}" alt=""></span><input type="text" data-savename maxlength="40" value="${esc(sv.name)}" aria-label="Dish name"><button type="button" class="pk-btn cook" data-savedish>Save as dish</button>${menu ? `<button type="button" class="pk-btn pk-notnow" data-notnow>Not now</button>` : ""}</div>${menu ? "" : `<div class="pk-later">Missed it? Class page › Dishes › Last cooked.</div>`}`;
    return `<div class="pk-toast${sv && !watch ? " has-save" : ""}${burst ? " burst" : ""}${timed ? " timed" : ""}" ${timed ? "data-timed" : ""}><span class="pk-rimg"><span class="pk-rays" aria-hidden="true"></span><img src="${esc(d.icon)}" alt=""></span>`
      + `<div><small class="pk-kick">Dish complete!</small><b>Cooking ${esc(d.name)}!</b><span>${esc(d.next)}</span>${saveRow}</div>${timed ? `<i class="pk-tline" aria-hidden="true"></i>` : ""}${sv && !sv.saved && menu && !watch ? `<button type="button" class="pk-tx" data-notnow aria-label="Not now">×</button>` : ""}</div>`;
  }
  let intro = true;
  function render() {
    const keepName = root.querySelector("[data-savename]")?.value;
    host.innerHTML = panel();
    root.querySelector(".pk-toast")?.remove();
    if (K.done) root.insertAdjacentHTML("beforeend", toastHTML());
    if (keepName != null) { const i = root.querySelector("[data-savename]"); if (i) i.value = keepName; }
    pop = ""; plop = -1; burst = false; intro = false;
    previewCost(menu ? null : needNow());
    if (mid) {
      const state = { pantry: K.pantry, pot: K.pot, open: K.open, mode: K.mode, skip: K.skip, ayce: K.ayce, knife: K.knife, learned: K.learned, pickTo: K.pickTo, flow: K.flow, roll: K.roll, cooking: K.cooking, done: K.done ? { name: K.done.name, icon: K.done.icon, next: K.done.next } : null, fold: K.fold };
      const sig = JSON.stringify(state);
      if (sig !== lastSig) { lastSig = sig; send({ op: "state", state }); }
    }
  }
  const needNow = () => { if (!K.pot.length) return null; const n = {}; K.pot.forEach((x) => { const t = x.from || x.t; n[t] = (n[t] || 0) + 1; }); return n; };
  let msgT = 0;
  function flashMsg(m) {
    render();
    const el = document.createElement("div"); el.className = "pk-msg"; el.textContent = m;
    host.querySelector(".pk")?.append(el);
    clearTimeout(msgT); msgT = setTimeout(() => el.remove(), 1800);
  }
  function bounce(cls = "bump") { const p = host.querySelector(".pk-pot"); if (p) { p.classList.remove("bump", "lift"); void p.offsetWidth; p.classList.add(cls); } }
  function sparks(el, colors, n = 18, spread = 150, from = null) {
    if (!el || reduced()) return;
    const cx = from ? from[0] : el.offsetWidth / 2, cy = from ? from[1] : el.offsetHeight / 2;
    for (let i = 0; i < n; i++) {
      const s = document.createElement("i"); s.className = "pk-spark" + (i % 3 === 0 ? " star" : ""); s.style.background = colors[i % colors.length]; s.style.left = `${cx}px`; s.style.top = `${cy}px`; el.append(s);
      const a = Math.random() * Math.PI * 2, d = spread * (0.45 + Math.random() * 0.7);
      s.animate([{ transform: "translate(-50%,-50%) scale(1.2)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d - 20}px)) scale(.15) rotate(${Math.random() * 360}deg)`, opacity: 0 }],
        { duration: 700 + Math.random() * 500, easing: "cubic-bezier(.2,.7,.3,1)", delay: Math.random() * 120 }).finished.then(() => s.remove(), () => s.remove());
    }
  }

  // ── cook: discovery → the pot shakes → the reveal ──
  let cookT = 0, doneT = 0, pending = null;   // pending = the battle plan, handed back when the reveal card closes
  function cook() {
    if (watch || K.cooking || K.flow !== "build") return;
    const p = planNow();
    if (p.tastes.length < 2 || !p.ok) return;
    setOpen(false); K.dishes = false; K.mats = false; K.seasonAt = -1;   // r7c: Cook closes the pop-ups
    if (p.unknown.length && !p.house) { K.flow = "roll"; K.roll = { keys: p.unknown.slice(), i: 0, res: null, pick: null }; render(); doRoll(); return; }
    startCooking();
  }
  function doRoll() {
    snd("roll");
    setTimeout(() => {
      if (done || !K.roll) return;
      const res = R.rollNew(book()); K.roll.res = res;
      const d = R.D12[res?.roll];
      K.roll.pick = d?.choice ? (res.free.length === 1 ? res.free[0] : null) : "";
      render();
    }, reduced() ? 100 : 900);
  }
  function learn() {
    const r = K.roll; if (!r?.res) return;
    K.learned[r.keys[r.i]] = { roll: r.res.roll, pick: r.pick ?? "" };
    r.i++; r.res = null; r.pick = null;
    if (r.i < r.keys.length) { render(); doRoll(); return; }
    K.flow = "build"; K.roll = null; startCooking();
  }
  function buildPlan() {
    const p = planNow();
    const dish = p.house ? null : dishFor(p.tastes);
    const si = seasonIdx();
    return {
      p, dish,
      plan: {
        mode: mode(p), counter: K.pot.map((x) => x.from || x.t), src: K.pot.map((x) => x.src ?? null), season: si >= 0 ? { i: si, to: K.pot[si].t } : null, order: [], off: { ...p.args.off },
        spec: p.house, specOn: {}, extra: 0, knife: mode(p) === "strike" && !!K.knife && K.pot.length <= 2, learned: Object.entries(K.learned).map(([key, v]) => ({ key, roll: v.roll, pick: v.pick })),
        pickTo: K.pickTo.slice(), name: p.house ? "House Specialty" : dish ? dish.name : R.autoName(p.tastes), icon: dish?.icon ?? (p.house ? icons.specialty ?? "" : ""), dishId: dish?.id ?? null,
      },
    };
  }
  function startCooking() {
    const b = buildPlan();
    K.cooking = true; setOpen(false); K.dishes = false; K.mats = false; cookOn(); render();
    cookT = setTimeout(() => { reveal(b).catch((e) => { console.warn("[FU Gourmet] cook failed", e); K.cooking = false; cookOff(); render(); }); }, reduced() ? 150 : COOK_MS);
  }
  async function reveal({ p, dish, plan }) {
    let ok = true, next;
    if (menu) {
      // out of battle: the GM cooks it now and the dish lands on the chosen party member
      const { op } = await import("./gourmet-store.js");
      const res = await op(spec.actorUuid, "cookOut", { plan, lv, eaterUuid: K.eater });
      ok = !!res?.ok;
      if (!ok) { K.cooking = false; cookOff(); flashMsg(`Cooking failed: ${res?.reason ?? "the pantry changed"}`); return; }
      next = res.applied?.length ? `${res.eater ?? "They"} ate it.` : `${res.eater ?? "They"} ate it. Nothing happens outside a battle.`;
      await refresh();
    } else {
      next = plan.mode === "serve" ? "Next: pick who eats it." : "Next: your free attack.";
      pending = plan;
      // the pot leaves the pantry now on screen; the GM takes it at the pay step
      K.pot.forEach((x) => { if (x.src) { const m = matOf(x.src.id); if (m) m.qty--; } });
      mats = mats.filter((m) => m.qty > 0);
      if (p.cost.ip) ip -= p.cost.ip;
    }
    const icon = p.house ? (icons.specialty || icons.cooking) : dish?.icon || icons.cooking || POT_IMG;
    K.done = { name: plan.name === "House Specialty" ? "Specialty of the House" : plan.name, icon, next };
    if (!dish && !p.house) K.done.save = { name: plan.name, icon: icons.cooking || POT_IMG, tastes: p.tastes.slice(), side: plan.mode };
    K.pot = []; K.open = false; K.skip = []; K.mode = null; K.seasonAt = -1; K.ayce = false; K.knife = false; K.learned = {}; K.pickTo = [];
    K.cooking = false;
    cookOff(0.4); snd("reveal"); burst = true; render();
    const toast = root.querySelector(".pk-toast"), cols = [...new Set(p.tastes)].map(tc).concat(["#fff3a8", "#ffffff", "#9be03f"]);
    sparks(toast, cols, 26, 190); setTimeout(() => sparks(toast, cols, 14, 130), 260);
    sparks(host.querySelector(".pk-pot"), cols, 10, 70);
    if (!menu || (K.done && !K.done.save)) armTimer();
  }
  /** Out of battle: re-read the pantry, the Cookbook and the bag after a cook / save. */
  async function refresh() {
    const a = spec.actorUuid ? await fromUuid(spec.actorUuid) : null;
    if (!a) return;
    const { stateOf } = await import("./gourmet-store.js");
    base = stateOf(a); K.pantry = { ...base.pantry }; mats = MX.matsOf(a); ip = Number(a.system?.props?.current_ip) || 0;
  }
  // r7d: a timed card closes itself after 2.5 s (the line's own animation; hover pauses it). A fallback timer covers a hidden tab.
  function armTimer() { clearTimeout(doneT); doneT = setTimeout(() => { if (!root.querySelector(".pk-toast:hover")) closeDone(); else armTimer(); }, TIMED_MS + 1500); }
  function closeDone() {
    if (!K.done) return;
    clearTimeout(doneT);
    K.done = null; render();
    if (pending) { const plan = pending; pending = null; finish(plan); }
  }
  async function saveDish() {
    const sv = K.done?.save; if (!sv || sv.saved) return;
    const v = root.querySelector("[data-savename]")?.value?.trim();
    sv.name = v || sv.name;
    clearTimeout(doneT);
    const { op } = await import("./gourmet-store.js");
    const res = await op(spec.actorUuid, "saveDish", { tastes: sv.tastes, name: sv.name, icon: sv.icon, side: sv.side });
    if (!res?.ok) { ui.notifications?.warn("Couldn't save the dish."); return; }
    base = R.saveDish(base, { id: res.dish?.id ?? `d-${Date.now()}`, tastes: sv.tastes, name: sv.name, icon: sv.icon, side: sv.side }).state ?? base;
    if (pending) { pending.name = sv.name; pending.icon = sv.icon; pending.dishId = res.dish?.id ?? null; }
    sv.saved = true; K.done.name = sv.name; playDropSfx(); render();
    setTimeout(flyToDishes, 1000);
  }
  function flyToDishes() {
    const card = root.querySelector(".pk-toast"), btn = host.querySelector("[data-dishes]");
    if (!K.done) return;
    if (!card || !btn || reduced()) { closeDone(); return; }
    const a = card.getBoundingClientRect(), b = btn.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    card.animate([{ transform: "translateX(-50%)", opacity: 1 }, { transform: `translate(calc(-50% + ${dx * 0.6}px), ${dy * 0.5 - 40}px) scale(.5)`, opacity: 1, offset: 0.55 }, { transform: `translate(calc(-50% + ${dx}px), ${dy}px) scale(.08)`, opacity: 0.2 }],
      { duration: 620, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" }).finished.then(() => {
      const keep = pending; pending = null;
      K.done = null; render(); playDropSfx();
      const nb = host.querySelector("[data-dishes]");
      if (nb) { nb.classList.add("pk-got"); sparks(nb.parentElement, ["#9be03f", "#fff3a8", "#ffffff"], 10, 50, [nb.offsetLeft + nb.offsetWidth / 2, nb.offsetTop + nb.offsetHeight / 2]); }
      if (keep) setTimeout(() => finish(keep), 450);
    }, () => closeDone());
  }

  // ── input ──
  root.addEventListener("animationend", (e) => { if (e.target.classList?.contains("pk-tline")) closeDone(); });
  root.addEventListener("pointerover", (e) => {
    if (watch) return;
    const c = e.target.closest?.("[data-mat]"); const tip = host.querySelector(".pk-mtip");
    if (!c || !tip) return;
    const m = matOf(c.dataset.mat); if (m) { K.sel = m.id; tip.innerHTML = MX.tipHTML(m, usedMat(m.id), tc); }
  });
  root.addEventListener("click", (ev) => {
    if (watch || suppressClick) return;
    const t = ev.target;
    if (t.closest("[data-notnow]")) return closeDone();
    if (t.closest("[data-savedish]")) { saveDish().catch((e) => console.warn("[FU Gourmet] save failed", e)); return; }
    if (t.closest("[data-timed]") && !t.closest("input, button, .pk-saveico")) return closeDone();
    if (K.cooking) return;
    if (t.closest("[data-fold]")) { K.fold = !K.fold; return render(); }
    if (t.closest("[data-cancel]")) return finish(null);
    if (t === root) return;   // a click on the backdrop does nothing (no accidental cancel)
    if (t.closest("[data-jar]") || t.closest("[data-mat]")) return;   // pointerup handles click = add
    const pk = t.closest("[data-pick]"); if (pk) { setPick(pk.dataset.pick); return render(); }
    const mt = t.closest("[data-mtab]"); if (mt) { K.mtab = mt.dataset.mtab; K.sel = null; return render(); }
    if (t.closest("[data-mats]")) { if (K.open) setOpen(false); K.dishes = false; K.mats = !K.mats; pop = K.mats ? "mats" : ""; return render(); }
    if (t.closest("[data-pot]")) { if (!K.open) { K.dishes = false; K.mats = false; } setOpen(!K.open); K.seasonAt = -1; render(); bounce(K.open ? "lift" : "bump"); return; }
    if (t.closest("[data-dishes]")) { if (K.open) setOpen(false); K.mats = false; K.dishes = !K.dishes; pop = K.dishes ? "dishes" : ""; return render(); }
    const dsh = t.closest("[data-dish]"); if (dsh) { const d = base.dishes.find((x) => x.id === dsh.dataset.dish); if (d) fillDish(d); return render(); }
    const out = t.closest("[data-out]"); if (out) { removeAt(+out.dataset.out); playDropSfx(); return render(); }
    const se = t.closest("[data-season]"); if (se) { const i = +se.dataset.season; K.seasonAt = K.seasonAt === i ? -1 : i; return render(); }
    const sto = t.closest("[data-seasonto]");
    if (sto) {
      const x = K.pot[K.seasonAt]; if (!x) return;
      const to = sto.dataset.seasonto, orig = x.from || x.t;
      if (to === orig) { x.t = orig; delete x.from; } else { x.from = orig; x.t = to; }
      K.seasonAt = -1; playDropSfx(); return render();
    }
    if (t.closest("[data-emptypot]")) { emptyPot(); playDropSfx(); return render(); }
    const ea = t.closest("[data-eat]"); if (ea) { K.eater = ea.dataset.eat; return render(); }
    const md = t.closest("[data-mode]"); if (md && !md.disabled) { K.mode = md.dataset.mode; return render(); }
    if (t.closest("[data-cook]")) return cook();
    const dp = t.closest("[data-dpick]"); if (dp && !dp.disabled && K.roll) { K.roll.pick = dp.dataset.dpick; return render(); }
    if (t.closest("[data-learn]")) return learn();
  });
  root.addEventListener("change", (ev) => {
    if (watch) return;
    const t = ev.target;
    if (t.matches("[data-ayce]")) { K.ayce = t.checked; if (!K.ayce) while (K.pot.length > 3) removeAt(K.pot.length - 1); }
    else if (t.matches("[data-skip]")) { const k = t.dataset.skip; K.skip = t.checked ? K.skip.filter((x) => x !== k) : [...K.skip, k]; }
    else if (t.matches("[data-knife]")) K.knife = t.checked;
    else return;
    render();
  });
  function onKey(ev) {
    if (watch || hudHost.locked) return;
    const inInput = ev.target?.matches?.("input[type=text]");
    if (ev.key === "Escape") {
      ev.preventDefault(); ev.stopPropagation();
      if (K.done && !inInput) return closeDone();
      if (K.open || K.dishes || K.mats) { setOpen(false); K.dishes = false; K.mats = false; return render(); }
      if (K.flow === "roll" || K.cooking || pending) return;
      return finish(null);
    }
    if (ev.key === "Enter" && !inInput) {
      if (K.done && !K.done.save) { ev.preventDefault(); ev.stopPropagation(); return closeDone(); }
      if (K.flow === "build" && !K.done && !K.cooking) { const b = host.querySelector("[data-cook]"); if (b && !b.disabled) { ev.preventDefault(); ev.stopPropagation(); cook(); } }
    }
  }
  window.addEventListener("keydown", onKey, true);

  // ── drag and drop (pointer events: mouse + touch) ──
  let DR = null, suppressClick = false;
  root.addEventListener("pointerdown", (e) => {
    if (watch || e.button > 0 || K.flow !== "build" || K.cooking) return;
    const j = e.target.closest("[data-jar]"); if (j && !j.disabled) { e.preventDefault(); DR = { kind: "jar", val: j.dataset.jar, img: TASTE_ICON[j.dataset.jar], x0: e.clientX, y0: e.clientY, on: false }; return; }
    const mc = e.target.closest("[data-mat]"); if (mc && !mc.disabled) { e.preventDefault(); DR = { kind: "mat", val: mc.dataset.mat, img: matOf(mc.dataset.mat)?.img, x0: e.clientX, y0: e.clientY, on: false }; return; }
    const s = e.target.closest("[data-drag-slot]"); if (s) { e.preventDefault(); const i = +s.dataset.dragSlot; DR = { kind: "slot", val: i, img: imgOf(K.pot[i]), x0: e.clientX, y0: e.clientY, on: false }; }
  });
  function onMove(e) {
    if (!DR) return;
    if (!DR.on) {
      if (Math.hypot(e.clientX - DR.x0, e.clientY - DR.y0) < 6) return;
      DR.on = true; playPickupSfx();
      const g = document.createElement("img"); g.src = DR.img ?? ""; g.className = "fu-pk-ghost"; document.body.append(g); DR.g = g;
      root.classList.add("is-dragging", DR.kind !== "slot" ? "drag-in" : "drag-out");
    }
    e.preventDefault();
    DR.g.style.left = `${e.clientX}px`; DR.g.style.top = `${e.clientY}px`;
    const over = document.elementFromPoint(e.clientX, e.clientY);
    root.querySelectorAll(".is-over").forEach((x) => x.classList.remove("is-over"));
    (DR.kind !== "slot" ? over?.closest?.(".pk-pot, .pk-sub") : over?.closest?.(".pk-bag"))?.classList.add("is-over");
  }
  function onUp(e) {
    if (!DR) return;
    const d = DR; DR = null;
    d.g?.remove(); root.classList.remove("is-dragging", "drag-in", "drag-out");
    root.querySelectorAll(".is-over").forEach((x) => x.classList.remove("is-over"));
    if (d.on) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
    const over = d.on ? document.elementFromPoint(e.clientX, e.clientY) : null;
    const intoPot = !d.on || !!over?.closest?.(".pk-pot, .pk-sub");
    const add = (ok) => { if (ok) { playDropSfx(); render(); bounce(); } else if (why) { flashMsg(why); why = ""; } };
    if (d.kind === "jar" && intoPot) add(addTaste(d.val));
    else if (d.kind === "mat" && intoPot) add(addMat(d.val));
    else if (d.kind === "slot" && d.on && !over?.closest?.(".pk-slots")) { removeAt(+d.val); playDropSfx(); render(); }
  }
  document.addEventListener("pointermove", onMove, { capture: true, passive: false });
  document.addEventListener("pointerup", onUp, true);
  if (!watch) warmIngredientSfx();

  render();
  if (!watch) { cookOn(); setTimeout(() => cookOff(0.6), 900); }   // the lid lifts: a short sizzle on open

  // Watcher side: the cook's state replaces this copy's; the close holds the reveal card when a dish was made.
  const apply = (st = {}) => {
    if (done) return;
    for (const k of ["pantry", "pot", "open", "mode", "skip", "ayce", "knife", "learned", "pickTo", "flow", "roll", "cooking", "fold"]) if (k in st) K[k] = st[k];
    if ("done" in st) { if (st.done && !K.done) burst = true; K.done = st.done; }
    render();
  };
  const close = ({ cooked = false, name = "" } = {}) => {
    if (done) return;
    if (!cooked) { finish(null); return; }
    if (!K.done) { K.done = { name: name || "a dish", icon: icons.cooking || POT_IMG, next: "" }; burst = true; render(); }
    setTimeout(() => finish(null), 1400);
  };
  return { result, apply, close };
}
