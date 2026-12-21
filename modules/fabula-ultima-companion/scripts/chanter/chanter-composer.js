/**
 * Chanter — the Verse composer (approved HUD mockup r2, class-design/hfa-classes hud.js "composerHTML").
 * ---------------------------------------------------------------------------
 * Docked on the player plate (approved HUD r4: the Wheel layout), updated in place between picks.
 * Opens from Magichant's pre_activate (chanter-verse askVerse; remote-pick kind CHANTER_VERSE on the player's client,
 * the GM racing an identical quiet copy). Volume fader (p / mf / ff), Key wheel, seven tone piano keys, the score line
 * (each pick drops a note on its bar; click or drag), Power Chord switch, cost + effect read-out, the odd-combo warning,
 * keys / tones not learned yet shown dimmed with a lock. Rings pulse under the targets on the board.
 *
 * Nothing is written: it returns a PLAN that chanter-verse re-checks (verseProblem) before anything is paid.
 *   openComposer({ spec, externalCancel, mirror }) → Promise<{ volume, key, tone, chord } | null>
 *   watchComposer({ spec }) → { apply(state), close(info) }      read-only copy for the other players (chanter-watch.js)
 * Keys: Enter = Sing, Esc = Cancel, 1/2/3 = volume, ←/→ = key, ↑/↓ = tone. The volume fader also drags (snaps to a stop).
 * Power Chord: one On/Off toggle; R.chordPay picks ×2 MP, or 1 FP when the MP is short (the plan carries "mp" / "fp").
 */
import * as R from "./chanter-rules.js";
import { hostClassHud, dockBottomAbovePlate } from "../shared/class-hud-host.js";
import { esc, gem, staffSVG, play, SND, DYN, TONE_SHORT, toneText, wheelKeys, ensureCss } from "./chanter-ui.js";

const ROOT_ID = "fu-ch-cz-root";
const CSS_ID = "fu-ch-cz-style";
const STATUS_RE = /\b(Dazed|Enraged|Poisoned|Shaken|Slow|Weak)\b/g;
let _linked = null;
async function linker() {
  if (_linked) return _linked;
  try { _linked = (await import("../linked-text/lt-render.js")).renderLinkedText; } catch { _linked = (s) => s; }
  return _linked;
}
const fx = (html) => (_linked ?? ((s) => s))(html.replace(STATUS_RE, "@Status[$1]"));

function ensureStyles() {
  ensureCss();
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement("style");
  s.id = CSS_ID;
  s.textContent = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 97; pointer-events: none; font-family: Inter, Signika, sans-serif; color: #3a3228; }
#${ROOT_ID} .host { position: absolute; left: 924px; bottom: 186px; transform-origin: 0 100%; }
#${ROOT_ID} .rings { position: absolute; inset: 0; pointer-events: none; }
#${ROOT_ID} .tring { position: absolute; width: 120px; height: 52px; margin: -26px 0 0 -60px; border-radius: 50%; border: 4px solid var(--kc); box-shadow: 0 0 18px var(--kc), inset 0 0 14px var(--kc); animation: fuChPulse 1.2s ease-in-out infinite; }
#${ROOT_ID} .hint { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); padding: 6px 12px; border-radius: 8px; background: rgba(20,14,30,.82); color: #f4e9d6; font: 700 15px Inter, sans-serif; border: 1px solid rgba(213,182,122,.6); }
#${ROOT_ID} .cz * { box-sizing: border-box; }
#${ROOT_ID} .cz { position: relative; width: 616px; padding: 0 10px 10px; border-radius: 14px 14px 8px 8px; pointer-events: auto; transform-origin: 50% 100%;
  background: linear-gradient(180deg, #f8f2e4, #ebe1ca); border: 2px solid #7a6a55; animation: fuChRise .42s cubic-bezier(.3,1.4,.5,1) both;
  box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 0 0 4px #2a1f33, 0 0 0 6px #b7935a, 0 -10px 30px rgba(0,0,0,.45), 0 0 34px color-mix(in srgb, var(--kc) 35%, transparent); }
@keyframes fuChRise { 0% { transform: translateY(40px) scaleY(.4); opacity: 0; } 60% { transform: translateY(-4px) scaleY(1.04); opacity: 1; } 100% { transform: none; } }
#${ROOT_ID} .cz::after { content: ""; position: absolute; left: 240px; bottom: -14px; width: 22px; height: 12px; background: #b7935a; clip-path: polygon(0 0, 100% 0, 50% 100%); }
#${ROOT_ID} .cz::before { content: ""; position: absolute; inset: 5px; border: 1px solid #d5b67a; border-radius: 13px; pointer-events: none; }
#${ROOT_ID} .cz-top { position: relative; display: flex; align-items: center; gap: 12px; height: 58px; margin: 0 -14px 6px; padding: 0 16px 0 104px; border-radius: 16px 16px 0 0;
  background: linear-gradient(100deg, #2a1f33 0 62%, color-mix(in srgb, var(--kc) 75%, #2a1f33) 62% 64%, #2a1f33 64%); color: #f6ebd3; }
#${ROOT_ID} .cz-face { position: absolute; left: 14px; bottom: -14px; width: 78px; height: 78px; border-radius: 50%; overflow: hidden; border: 3px solid #d5b67a; background: #d9c9a8; box-shadow: 0 4px 10px rgba(0,0,0,.5); }
#${ROOT_ID} .cz-face img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 8%; border: 0; }
#${ROOT_ID} .cz-title { display: flex; flex-direction: column; transform: skewX(-8deg); }
#${ROOT_ID} .cz-title i { font: italic 900 26px/1 Signika, sans-serif; letter-spacing: .02em; text-shadow: 3px 3px 0 color-mix(in srgb, var(--kc) 70%, #000); }
#${ROOT_ID} .cz-title small { font: 700 12px Inter, sans-serif; color: #cdbb98; margin-top: 3px; }
#${ROOT_ID} .cz-watch { margin-left: auto; font: 700 12px Inter, sans-serif; color: #cdbb98; }
#${ROOT_ID} .cz-watch { padding: 4px 12px; border-radius: 99px; background: var(--kc); color: #1b1020; animation: fuChPulse 1.6s ease-in-out infinite; }
#${ROOT_ID} kbd { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 5px; background: #fff3e6; color: #741a14; font: 800 11px/18px Inter, sans-serif; border: 0; box-shadow: none; }
#${ROOT_ID} .cz-x { width: 34px; height: 34px; flex: none; border-radius: 50%; border: 1px solid #b7935a; background: #3c2d47; color: #f6ebd3; font-size: 16px; cursor: pointer; line-height: 1; padding: 0; }
#${ROOT_ID} .cz-h { font: 800 11px Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #6a5d4c; margin: 0 0 4px 2px; }
#${ROOT_ID} button { font: inherit; color: inherit; margin: 0; line-height: normal; }
#${ROOT_ID} .fd { display: grid; grid-template-columns: 26px 1fr; gap: 10px; height: 262px; padding: 6px 8px; border-radius: 12px; background: rgba(255,255,255,.45); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
#${ROOT_ID} .fd-track { position: relative; width: 12px; margin: 14px auto; border-radius: 99px; background: #3a3228; box-shadow: inset 0 2px 4px rgba(0,0,0,.6); }
#${ROOT_ID} .fd-fill { position: absolute; left: 0; right: 0; bottom: 0; border-radius: 99px; background: linear-gradient(#ffd37a, #e07a2c); transition: height .35s cubic-bezier(.3,1.5,.5,1); }
#${ROOT_ID} .fd-track { cursor: ns-resize; touch-action: none; }
#${ROOT_ID} .fd-track::before { content: ""; position: absolute; inset: -12px -14px; }
#${ROOT_ID} .fd-fill { overflow: hidden; }
#${ROOT_ID} .fd-fill.max { box-shadow: 0 0 10px #ffb347, 0 0 3px #fff3c4; }
#${ROOT_ID} .fd-fill.max::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 0 30%, rgba(255,255,255,.9) 50%, transparent 70% 100%); background-size: 100% 300%; animation: fuChShimmer 1.3s linear infinite; }
@keyframes fuChShimmer { from { background-position: 0 100%; } to { background-position: 0 -200%; } }
#${ROOT_ID} .fd.dragging .fd-fill, #${ROOT_ID} .fd.dragging .fd-knob { transition: none; }
#${ROOT_ID} .fd-knob.max { box-shadow: 0 3px 6px rgba(0,0,0,.4), 0 0 10px #ffd37a; }
#${ROOT_ID} .cz-chordtg { display: inline-flex; align-items: center; gap: 5px; padding: 2px 4px 2px 2px; border-radius: 99px; border: 1px solid #6a5a7a; background: #3c2d47; color: #f6ebd3 !important; font: 700 11px Inter, sans-serif; cursor: pointer; width: auto; flex: none; }
#${ROOT_ID} .cz-chordtg img { width: 22px; height: 22px; border-radius: 50%; border: 0; }
#${ROOT_ID} .cz-chordtg .sw { min-width: 30px; padding: 0 7px; border-radius: 99px; background: #241a2c; color: #b9a98e; font: 800 10.5px/18px Inter, sans-serif; text-align: center; }
#${ROOT_ID} .cz-chordtg.on { border-color: #e8b44c; box-shadow: 0 0 10px rgba(232,180,76,.6); }
#${ROOT_ID} .cz-chordtg.on .sw { background: #e8b44c; color: #3a2606; }
#${ROOT_ID} .cz-chordtg:disabled { opacity: .45; cursor: default; }
#${ROOT_ID}.spec .cz-chordtg { pointer-events: none; }
#${ROOT_ID} .fd-knob { position: absolute; left: 50%; width: 30px; height: 18px; margin-left: -15px; border-radius: 5px; background: linear-gradient(#fff8e6, #c9a768); border: 1px solid #7a5a2a; box-shadow: 0 3px 6px rgba(0,0,0,.4); transform: translateY(50%); transition: bottom .35s cubic-bezier(.3,1.5,.5,1); }
#${ROOT_ID} .fd-stops { display: grid; grid-template-rows: repeat(3, 1fr); gap: 6px; }
#${ROOT_ID} .fd-stop { display: grid; grid-template-columns: 48px 1fr auto; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 10px; border: 2px solid transparent; background: transparent; cursor: pointer; text-align: left; touch-action: none; }
#${ROOT_ID} .fd-stop:hover { background: rgba(255,255,255,.6); }
#${ROOT_ID} .fd-stop.on { background: #fffaf0; border-color: var(--kc); box-shadow: 0 0 12px color-mix(in srgb, var(--kc) 55%, transparent); }
#${ROOT_ID} .dynm { font: italic 900 30px/1 Georgia, "Times New Roman", serif; color: #6a1f4a; letter-spacing: -.04em; }
#${ROOT_ID} .fd-t { display: flex; flex-direction: column; } #${ROOT_ID} .fd-t b { font: 800 16px Signika, sans-serif; } #${ROOT_ID} .fd-t small { font: 600 12px Inter, sans-serif; color: #6a5d4c; }
#${ROOT_ID} .waves { display: inline-flex; gap: 3px; align-items: flex-end; } #${ROOT_ID} .waves i { width: 4px; height: 14px; border-radius: 3px; background: var(--kc); opacity: .9; }
#${ROOT_ID} .waves i:nth-child(2) { height: 20px; } #${ROOT_ID} .waves i:nth-child(3) { height: 26px; }
#${ROOT_ID} .kw { position: relative; width: 300px; height: 300px; margin: -10px auto 0; }
#${ROOT_ID} .kw-ring { position: absolute; inset: 24px; border-radius: 50%; background: radial-gradient(circle, transparent 54%, rgba(42,31,51,.08) 55%, rgba(42,31,51,.16) 70%, transparent 71%); transition: transform .6s cubic-bezier(.3,1.4,.5,1); }
#${ROOT_ID} .kw-arc { position: absolute; inset: 0; }
#${ROOT_ID} .kw-g { position: absolute; display: grid; justify-items: center; gap: 1px; width: 70px; margin: -24px 0 0 -35px; padding: 0; background: none; border: 0; cursor: pointer; touch-action: none; }
#${ROOT_ID} .kw-g .fu-ch-gem { transition: transform .2s; }
#${ROOT_ID} .kw-g.on .fu-ch-gem { box-shadow: inset 0 -3px 6px rgba(0,0,0,.35), 0 0 0 3px #fff8e6, 0 0 0 5px var(--kc), 0 0 18px var(--kc); transform: scale(1.12); }
#${ROOT_ID} .kw-g.locked .fu-ch-gem { filter: grayscale(1) brightness(.6) opacity(.55); }
#${ROOT_ID} .kw-g.locked { cursor: help; }
#${ROOT_ID} .kw-n { font: 800 11px Inter, sans-serif; color: #3a3228; background: rgba(255,250,240,.85); padding: 0 5px; border-radius: 99px; white-space: nowrap; }
#${ROOT_ID} .kw-lock { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); font-size: 13px; color: #3a3228; }
#${ROOT_ID} .kw-star { position: absolute; top: -6px; right: 8px; color: #e8b44c; font-size: 16px; text-shadow: 0 0 3px #000; }
#${ROOT_ID} .kw-core { position: absolute; left: 50%; top: 50%; width: 150px; height: 150px; margin: -75px 0 0 -75px; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  background: radial-gradient(circle at 50% 35%, #fffaf0, #efe4cd); box-shadow: 0 0 0 2px #b7935a, 0 0 0 6px rgba(213,182,122,.35), 0 0 28px color-mix(in srgb, var(--kc) 45%, transparent); text-align: center; }
#${ROOT_ID} .kw-core b { font: 800 18px Signika, sans-serif; margin-top: 4px; } #${ROOT_ID} .kw-core span { font: 600 12px Inter, sans-serif; color: #5a4c3a; }
#${ROOT_ID} .kw-core em { font: 700 10px Inter, sans-serif; color: #a0446e; font-style: normal; }
#${ROOT_ID} .pn { position: relative; display: grid; grid-template-columns: repeat(7, 1fr); height: 118px; padding: 6px 6px 0; border-radius: 10px 10px 4px 4px; background: linear-gradient(#2a1f33, #1a1220); }
#${ROOT_ID} .pk { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; margin: 0 1px; padding: 24px 0 8px; border: 1px solid #8a7a66; border-top: 0; border-radius: 0 0 8px 8px;
  background: linear-gradient(#fffdf8, #ece2cf); cursor: pointer; color: #3a3228; touch-action: none; transition: transform .15s; }
#${ROOT_ID} .pk img { width: 34px; height: 34px; border-radius: 7px; box-shadow: 0 0 0 1px #6a5a44; border: 0; }
#${ROOT_ID} .pk b { font: 800 13px Signika, sans-serif; } #${ROOT_ID} .pk small { font: 600 10.5px Inter, sans-serif; color: #6a5d4c; }
#${ROOT_ID} .pk.on { background: linear-gradient(color-mix(in srgb, var(--kc) 30%, #fff), color-mix(in srgb, var(--kc) 55%, #ece2cf)); transform: translateY(3px); box-shadow: inset 0 -4px 0 var(--kc), 0 0 14px var(--kc); }
#${ROOT_ID} .pk.locked { filter: grayscale(1) opacity(.5); cursor: help; }
#${ROOT_ID} .pk .kw-lock { top: 8px; }
#${ROOT_ID} .bk { position: absolute; top: 6px; width: 24px; height: 22px; border-radius: 0 0 5px 5px; background: linear-gradient(#3b2f45, #0d0910); box-shadow: 0 3px 4px rgba(0,0,0,.5); pointer-events: none; z-index: 2; }
#${ROOT_ID} .cz-score { position: relative; padding: 6px 6px 0; border-radius: 10px; background: rgba(255,255,255,.55); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); min-height: 84px; }
#${ROOT_ID} .cz-score .fu-ch-staff { display: block; width: 100%; height: 72px; }
#${ROOT_ID} .sc-slots { position: absolute; left: 54px; right: 6px; top: 4px; bottom: 0; display: flex; justify-content: space-around; align-items: center; }
#${ROOT_ID} .slot { display: grid; justify-items: center; gap: 1px; min-width: 62px; padding: 3px 4px; border-radius: 10px; background: rgba(255,250,240,.9); box-shadow: 0 0 0 1px rgba(122,106,85,.45); }
#${ROOT_ID} .slot img { width: 30px; height: 30px; border-radius: 6px; border: 0; }
#${ROOT_ID} .slot small { font: 700 10.5px Inter, sans-serif; color: #5a4c3a; white-space: nowrap; }
#${ROOT_ID} .slot .dynm { font-size: 26px; }
#${ROOT_ID} .slot.want { box-shadow: 0 0 0 3px var(--kc), 0 0 14px var(--kc); animation: fuChPulse .8s ease-in-out infinite; }
#${ROOT_ID} .slot.landed { animation: fuChLand .6s cubic-bezier(.3,1.5,.5,1); }
#${ROOT_ID} .cz-read { padding: 8px 10px; border-radius: 10px; background: #fffaf0; box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); font-size: 14px; line-height: 1.35; }
#${ROOT_ID} .cz-read p { margin: 4px 0 0; }
#${ROOT_ID} .cz-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font: 15px Signika, sans-serif; }
#${ROOT_ID} .cz-cost { padding: 0 9px; border-radius: 99px; background: #2f5f9e; color: #fff; font: 800 13px/22px Inter, sans-serif; }
#${ROOT_ID} .cz-cost.short { background: #a3342a; }
#${ROOT_ID} .cz-half { padding: 0 8px; border-radius: 99px; background: #e8b44c; color: #3a2606; font: 800 11px/20px Inter, sans-serif; }
#${ROOT_ID} .cz-warn { padding: 3px 8px; border-radius: 6px; background: #f3d6d0; color: #6b1f12; font-weight: 700; font-size: 12.5px; }
#${ROOT_ID} .cz-after { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
#${ROOT_ID} .af { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px 1px 2px; border-radius: 99px; background: #efe4cd; font: 700 11.5px Inter, sans-serif; box-shadow: 0 0 0 1px #c9b28a; }
#${ROOT_ID} .af img { width: 18px; height: 18px; border-radius: 50%; border: 0; } #${ROOT_ID} .af.gold { background: #ffe7a6; box-shadow: 0 0 0 1px #9a6c1e, 0 0 8px rgba(232,180,76,.7); }
#${ROOT_ID} .cz-chord { display: inline-flex; align-items: center; gap: 6px; padding: 3px 6px 3px 3px; border-radius: 99px; background: #2a1f33; color: #f6ebd3; font: 700 13px Inter, sans-serif; }
#${ROOT_ID} .cz-chord img { width: 26px; height: 26px; border-radius: 50%; border: 0; } #${ROOT_ID} .cz-chord.off { opacity: .45; }
#${ROOT_ID} .cz-tg { padding: 2px 10px; border-radius: 99px; border: 1px solid #6a5a7a; background: transparent; color: #f6ebd3 !important; font: 700 12px Inter, sans-serif; cursor: pointer; width: auto; }
#${ROOT_ID} .cz-tg.on { background: #e8b44c; color: #3a2606 !important; border-color: #e8b44c; }
#${ROOT_ID} .cz-btn { width: auto; height: 42px; padding: 0 18px; border-radius: 12px; font: 800 16px Signika, sans-serif; cursor: pointer; border: 2px solid #7a5a2a; }
#${ROOT_ID} .cz-btn.ghost { background: #fffaf0; color: #5a3a12; }
#${ROOT_ID} .cz-btn.sing { background: linear-gradient(#ffe7a6, #e8a43a); color: #4a2a06; box-shadow: 0 0 0 2px #fff3d0 inset, 0 0 16px rgba(232,164,58,.6); }
#${ROOT_ID} .cz-btn.sing:not(:disabled) { animation: fuChBreathe 1.8s ease-in-out infinite; }
#${ROOT_ID} .cz-btn:disabled { opacity: .5; cursor: default; animation: none; }
#${ROOT_ID} .kw-g:not(.locked):hover .fu-ch-gem { animation: fuChWob .55s ease; }
#${ROOT_ID} .kw-g:not(:disabled):active .fu-ch-gem, #${ROOT_ID} .pk:not(:disabled):active, #${ROOT_ID} .fd-stop:active, #${ROOT_ID} .cz-btn:active { animation: none; transform: scale(1.12,.86); transition: transform .07s; }
#${ROOT_ID}.spec .fd-stop, #${ROOT_ID}.spec .kw-g, #${ROOT_ID}.spec .pk, #${ROOT_ID}.spec .cz-btn, #${ROOT_ID}.spec .cz-tg, #${ROOT_ID}.spec .cz-x { cursor: default; pointer-events: none; }
#${ROOT_ID}.spec .cz-btn { opacity: .55; animation: none; }
#${ROOT_ID}.spec .cz { pointer-events: none; }
#${ROOT_ID}.closing .cz { animation: none; transition: transform .28s, opacity .28s; opacity: 0; transform: translateY(30px) scaleY(.6); }
/* docked on the player plate (approved HUD r4: Wheel) — fader | key wheel | score + Sing, the piano across the bottom */
#${ROOT_ID} .cz::before { inset: 4px; border-radius: 10px; }
#${ROOT_ID} .cz-top { height: 38px; margin: 0 -10px 6px; padding: 0 8px 0 66px; gap: 8px; border-radius: 12px 12px 0 0; }
#${ROOT_ID} .cz-face { left: 8px; bottom: -6px; width: 50px; height: 50px; border-width: 2px; }
#${ROOT_ID} .cz-title i { font-size: 19px; }
#${ROOT_ID} .cz-top .cz-line { font: 700 13px Signika, sans-serif; color: #f6ebd3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; flex-wrap: nowrap; display: block; }
#${ROOT_ID} .cz-top .cz-cost, #${ROOT_ID} .cz-top .cz-half { flex: none; }
#${ROOT_ID} .cz-top .cz-chord { flex: none; padding: 2px 4px 2px 2px; font-size: 11px; background: #3c2d47; }
#${ROOT_ID} .cz-top .cz-chord img { width: 22px; height: 22px; }
#${ROOT_ID} .cz-top .cz-tg { padding: 1px 7px; font-size: 11px; }
#${ROOT_ID} .cz-top .cz-watch { margin-left: 0; font-size: 11px; padding: 3px 9px; white-space: nowrap; }
#${ROOT_ID} .cz-x { width: 28px; height: 28px; font-size: 13px; }
#${ROOT_ID} .cz-h { font-size: 10px; margin-bottom: 2px; }
#${ROOT_ID} .cz-grid { display: grid; grid-template-columns: 112px 236px 1fr; gap: 9px; align-items: stretch; }
#${ROOT_ID} .cz-mid { display: flex; flex-direction: column; margin: 0; }
#${ROOT_ID} .fd { height: 224px; grid-template-columns: 14px 1fr; gap: 5px; padding: 4px 5px; }
#${ROOT_ID} .fd-track { width: 9px; margin: 10px auto; }
#${ROOT_ID} .fd-knob { width: 20px; height: 13px; margin-left: -10px; }
#${ROOT_ID} .fd-stops { gap: 3px; }
#${ROOT_ID} .fd-stop { grid-template-columns: 34px 1fr; gap: 3px; padding: 2px 4px; border-radius: 8px; }
#${ROOT_ID} .dynm { font-size: 23px; }
#${ROOT_ID} .fd-t b { font-size: 13px; } #${ROOT_ID} .fd-t small { font-size: 10px; }
#${ROOT_ID} .kw { width: 228px; height: 228px; margin: 0 auto; }
#${ROOT_ID} .kw-ring { inset: 18px; }
#${ROOT_ID} .kw-g { width: 58px; margin: -20px 0 0 -29px; }
#${ROOT_ID} .kw-g.on .fu-ch-gem { transform: scale(1.14); }
#${ROOT_ID} .kw-n { font-size: 9.5px; padding: 0 4px; line-height: 1.35; }
#${ROOT_ID} .kw-lock { top: 10px; font-size: 12px; }
#${ROOT_ID} .kw-star { top: -7px; right: 6px; font-size: 13px; }
#${ROOT_ID} .kw-core { width: 104px; height: 104px; margin: -52px 0 0 -52px; gap: 0; }
#${ROOT_ID} .kw-core b { font-size: 14px; margin-top: 2px; } #${ROOT_ID} .kw-core span { font-size: 10.5px; } #${ROOT_ID} .kw-core em { font-size: 9px; }
#${ROOT_ID} .cz-piano { margin-top: 6px; }
#${ROOT_ID} .pn { height: 84px; padding: 4px 4px 0; }
#${ROOT_ID} .pk { padding: 12px 0 4px; gap: 1px; justify-content: flex-end; }
#${ROOT_ID} .pk img { width: 26px; height: 26px; border-radius: 6px; }
#${ROOT_ID} .pk b { font-size: 11px; letter-spacing: -.02em; } #${ROOT_ID} .pk small { font-size: 9px; line-height: 1.1; }
#${ROOT_ID} .pk .kw-lock { top: 4px; }
#${ROOT_ID} .bk { width: 20px; height: 14px; top: 4px; }
#${ROOT_ID} .cz-right { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
#${ROOT_ID} .cz-score { padding: 2px 4px 0; min-height: 50px; }
#${ROOT_ID} .cz-score .fu-ch-staff { height: 46px; width: 100%; }
#${ROOT_ID} .cz-score .fu-ch-staff .clef { font-size: 44px; }
#${ROOT_ID} .sc-slots { left: 32px; right: 2px; top: 2px; }
#${ROOT_ID} .slot { min-width: 0; width: 42px; height: 40px; padding: 2px; align-content: center; justify-items: center; }
#${ROOT_ID} .slot img { width: 26px; height: 26px; }
#${ROOT_ID} .slot .dynm { font-size: 22px; }
#${ROOT_ID} .cz-eff { margin: 0; font-size: 12.5px; line-height: 1.3; padding: 5px 7px; border-radius: 8px; background: #fffaf0; box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
#${ROOT_ID} .cz-warn { margin: 0; font-size: 11.5px; padding: 2px 6px; }
#${ROOT_ID} .cz-after { margin: 0; gap: 3px; }
#${ROOT_ID} .af { font-size: 10.5px; padding: 1px 6px 1px 2px; }
#${ROOT_ID} .af img { width: 15px; height: 15px; }
#${ROOT_ID} .cz-btns { margin-top: auto; display: flex; gap: 6px; justify-content: flex-end; }
#${ROOT_ID} .cz-btn { height: 34px; padding: 0 12px; font-size: 14px; border-radius: 10px; }
#${ROOT_ID} .cz-btn.sing { flex: 1; }
@media (prefers-reduced-motion: reduce) { #${ROOT_ID} * { animation: none !important; transition: none !important; } }
`;
  document.head.appendChild(s);
}

// ── board rings (token centre → this client's screen, like the Opportunity spectator) ──
function tokenScreen(tok) {
  try {
    const t = tok?.object ?? tok;
    if (!t?.center || !canvas?.stage) return null;
    const p = canvas.stage.worldTransform.apply(new PIXI.Point(t.center.x, t.center.y));
    const r = canvas.app?.view?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    return { x: p.x + r.left, y: p.y + r.top + (t.h ?? 0) * 0.35 * (canvas.stage.scale?.y ?? 1) };
  } catch { return null; }
}
function targetTokens(spec, volume) {
  if (volume === "low") return [];
  const me = spec.actorUuid ? (() => { try { return fromUuidSync(spec.actorUuid); } catch { return null; } })() : null;
  const myTok = me?.getActiveTokens?.()?.[0]?.document ?? null;
  const disp = myTok?.disposition ?? 1;
  const inCombat = new Set((game.combat?.combatants?.contents ?? []).map((c) => c.tokenId));
  const out = [];
  for (const t of canvas?.scene?.tokens ?? []) {
    if (!t.actor || t.hidden || (inCombat.size && !inCombat.has(t.id))) continue;
    if ((Number(t.actor.system?.props?.current_hp) || 0) <= 0) continue;
    if (volume === "medium" && t.disposition === disp && t.id !== myTok?.id) out.push(t);
    if (volume === "high" && t.disposition !== disp && t.disposition !== 0) out.push(t);
  }
  return out;
}

// ── state + render ───────────────────────────────────────────────────────
function initialState(spec) {
  const keys = spec.keys ?? [], tones = spec.tones ?? [];
  const last = spec.last;
  const key = keys.find((k) => k.name === last?.key) ?? keys[0];
  const tone = tones.includes(last?.tone) ? last.tone : tones[0];
  const vol = R.VOLUMES[last?.volume] ? last.volume : "low";
  return { vol, key: key?.name ?? "", tone: tone ?? "", chord: "none", fx: "" };
}

// fader stops, % of the track: High = the very top (user 2026-12-18: "at max the slider should be max")
const FADER_P = { low: 0, medium: 50, high: 100 };
const nearestVol = (p) => (p < 25 ? "low" : p < 75 ? "medium" : "high");
const chordPayOf = (spec, H) => R.chordPay({ on: H.chord === "on", volume: H.vol, keyName: H.key, themeKeys: spec.themeKeys ?? [], mp: spec.mp ?? 0, fp: spec.fp ?? 0 });
function view(spec, H, { spectate = false } = {}) {
  const known = spec.keys ?? [];
  const all = wheelKeys(known);
  const K = all.find((k) => k.name === H.key) ?? known[0] ?? all[0];
  const v = R.VOLUMES[H.vol];
  const pay = chordPayOf(spec, H);
  const cost = R.verseCost({ volume: H.vol, keyName: H.key, chord: pay, themeKeys: spec.themeKeys ?? [] });
  const ro = spectate ? "disabled" : "";
  const sk = spec.skills ?? {};
  const isKnown = (k) => known.some((x) => x.name === k.name);
  const nm = esc(spec.actorName ?? "");

  // fader (docked: no level bars, the stops carry the cost + reach)
  const P = H.dragP ?? FADER_P[H.vol], top = H.vol === "high" && H.dragP == null;
  const fader = `<div class="cz-fader"><div class="cz-h">Volume</div><div class="fd${H.dragP != null ? " dragging" : ""}">
    <div class="fd-track" data-tooltip="Drag or click: snaps to Low / Medium / High"><div class="fd-fill${top ? " max" : ""}" style="height:${Math.max(8, P)}%"></div><div class="fd-knob${top ? " max" : ""}" style="bottom:${P}%"></div></div>
    <div class="fd-stops">${["high", "medium", "low"].map((id) => { const o = R.VOLUMES[id]; return `<button type="button" class="fd-stop${H.vol === id ? " on" : ""}" data-hz="vol" data-v="${id}" data-drag="vol:${id}" data-tooltip="${esc(`${o.name}: ${o.mp} MP, ${o.who}`)}" ${ro}><span class="dynm">${DYN[id]}</span><span class="fd-t"><b>${o.name}</b><small>${o.mp} MP · ${{ low: "one", medium: "allies", high: "enemies" }[id]}</small></span></button>`; }).join("")}</div></div></div>`;

  // key wheel, docked (compact ring; the chosen key sits in the hub)
  const n = all.length, Rr = 88, C = 114;
  const idx = Math.max(0, all.findIndex((k) => k.name === K?.name));
  const gems = all.map((k, i) => {
    const a = (i * 360) / n - 90, x = C + Rr * Math.cos((a * Math.PI) / 180), y = C + Rr * Math.sin((a * Math.PI) / 180), kn = isKnown(k);
    const theme = sk.theme && spec.theme?.key && spec.theme.key.toLowerCase() === k.name.toLowerCase();
    const tip = `${k.name}: ${R.Cap(k.type)} · ${R.statusLabel(k.status)} · ${R.ATTR[k.attr]?.label ?? k.attr} · ${k.rec.toUpperCase()}${kn ? "" : " (not learned)"}`;
    return `<button type="button" class="kw-g${kn ? "" : " locked"}${K?.name === k.name ? " on" : ""}" style="left:${x}px;top:${y}px;--kc:${esc(k.col)}" data-hz="key" data-v="${esc(k.name)}" ${kn ? `data-drag="key:${esc(k.name)}"` : ""} data-tooltip="${esc(tip)}" ${ro}>${gem(k, 34)}${theme ? '<span class="kw-star">★</span>' : ""}${kn ? "" : '<span class="kw-lock"><i class="fas fa-lock"></i></span>'}<span class="kw-n">${esc(k.name)}</span></button>`;
  }).join("");
  const wheel = `<div class="cz-mid"><div class="cz-h">Key</div><div class="kw" style="--kc:${esc(K?.col)}">
    <div class="kw-ring" style="transform:rotate(${-idx * (360 / Math.max(1, n))}deg)"></div>
    <svg class="kw-arc" width="228" height="228" viewBox="0 0 228 228"><circle cx="114" cy="114" r="88" fill="none" stroke="rgba(213,182,122,.55)" stroke-width="2" stroke-dasharray="3 6"/></svg>
    ${gems}
    ${K ? `<div class="kw-core">${gem(K, 38, "big")}<b>${esc(K.name)}</b><span>${R.Cap(K.type)} · ${fx(R.statusLabel(K.status))}</span>${K.custom ? "<em>custom key</em>" : ""}</div>` : ""}</div></div>`;

  // piano across the bottom
  const whites = R.TONES.map((t) => { const kn = (spec.tones ?? []).includes(t); return `<button type="button" class="pk${kn ? "" : " locked"}${H.tone === t ? " on" : ""}" data-hz="tone" data-v="${t}" ${kn ? `data-drag="tone:${t}"` : ""} data-tooltip="${esc(`${t}: ${toneText(t, K)}`)}" ${ro}><img src="${esc(R.ICON[t])}" alt=""><b>${t}</b><small>${TONE_SHORT[t]}</small>${kn ? "" : '<span class="kw-lock"><i class="fas fa-lock"></i></span>'}</button>`; }).join("");
  const piano = `<div class="cz-piano"><div class="cz-h">Tone</div><div class="pn" style="--kc:${esc(K?.col)}">${whites}${[1, 2, 4, 5, 6].map((i) => `<span class="bk" style="left:calc(${(i / 7) * 100}% - 10px)"></span>`).join("")}</div></div>`;

  // score line (each pick lands as a note) + read-out
  const score = `<div class="cz-score">${staffSVG(196, 46, `<text class="clef" x="0" y="42">𝄞</text>`)}
    <div class="sc-slots">
      <span class="slot${H.fx === "vol" ? " landed" : ""}" data-slot="vol" data-tooltip="${esc(v.name)}"><span class="dynm">${DYN[H.vol]}</span></span>
      <span class="slot${H.fx === "key" ? " landed" : ""}" data-slot="key" data-tooltip="${esc(K?.name ?? "")}">${K ? gem(K, 26) : ""}</span>
      <span class="slot${H.fx === "tone" ? " landed" : ""}" data-slot="tone" data-tooltip="${esc(H.tone)}">${H.tone ? `<img src="${esc(R.ICON[H.tone])}" alt="">` : ""}</span>
    </div></div>`;
  const keyObj = known.find((k) => k.name === H.key);
  const effect = keyObj && H.tone ? esc(R.describeVerse(null, { volume: H.vol, key: keyObj, tone: H.tone })) : "";
  const amount = H.tone === "Calm" ? spec.calm : H.tone === "Frantic" ? spec.frantic : null;
  const eff = amount != null && keyObj ? (H.tone === "Calm" ? `Recover ${amount} ${keyObj.rec.toUpperCase()}${keyObj.rec === "mp" ? " (not you)" : ""}.` : `${amount} ${keyObj.type} damage.`) : effect;
  const after = [];
  if (sk.barrier && H.vol !== "low") after.push(`<span class="af" data-tooltip="Sound Barrier"><img src="${esc(R.ICON.magichant)}" alt="">−${sk.barrier}</span>`);
  if (sk.vibrato && H.vol !== "high") after.push(`<span class="af" data-tooltip="Vibrato: a free attack"><img src="${esc(R.ICON.vibrato)}" alt="">Attack</span>`);
  if (sk.resonance && H.vol !== "medium") after.push(`<span class="af" data-tooltip="Resonance"><img src="${esc(R.ICON.resonance)}" alt="">Res.</span>`);
  if (sk.theme && spec.theme?.key && spec.theme.key.toLowerCase() === H.key.toLowerCase() && !spec.playing && !spec.themeUsed) after.push(`<span class="af gold" data-tooltip="${esc(`Can start your theme song: ${spec.theme.name}`)}"><img src="${esc(R.ICON.theme)}" alt="">Theme</span>`);
  if (spec.playing && spec.playing.key && spec.playing.key.toLowerCase() !== H.key.toLowerCase()) after.push(`<span class="af" data-tooltip="${esc(`Ends ${spec.playing.name || "your theme"}`)}"><img src="${esc(R.ICON.theme)}" alt="">Ends</span>`);
  const odd = R.oddWarning(H.vol, H.tone);
  const short = (spec.mp ?? 0) < cost.mp || (spec.fp ?? 0) < cost.fp;
  const canSing = !!keyObj && (spec.tones ?? []).includes(H.tone) && !short;
  // Power Chord = one On/Off toggle (user 2026-12-18); the cost pill shows what it takes, the tooltip panel explains it.
  const chordOn = H.chord === "on" && H.vol !== "low";
  const chordNow = H.vol === "low" ? "Needs Medium or High volume."
    : !chordOn ? "Off. On = the verse costs ×2 MP (1 Fabula Point instead when your MP is short)."
    : pay === "fp" ? "On: not enough MP for ×2, so it spends 1 Fabula Point." : `On: the verse costs ×2 MP (${cost.mp} MP).`;
  const chordTip = `<div style="max-width:340px;text-align:left"><b>Power Chord</b><p style="margin:4px 0">${esc(spec.chordText || "Medium or High verse: double its MP cost or spend 1 Fabula Point; until the start of your next turn, you and every ally who can hear you crit on any doubles on an Accuracy Check.")}</p><p style="margin:4px 0 0"><i>${esc(chordNow)}</i></p></div>`;
  const chordRow = spec.chord ? `<button type="button" class="cz-chordtg${chordOn ? " on" : ""}" data-hz="chord" data-v="toggle" data-tooltip="${esc(chordTip)}" data-tooltip-direction="UP" ${ro || (H.vol === "low" ? "disabled" : "")}><img src="${esc(R.ICON.chord)}" alt="">Power Chord<span class="sw">${chordOn ? "On" : "Off"}</span></button>` : "";

  return `<div class="cz${spectate ? " spec" : ""}" style="--kc:${esc(K?.col ?? "#e07ab8")}">
    <div class="cz-top"><span class="cz-face">${spec.actorImg ? `<img src="${esc(spec.actorImg)}" alt="">` : ""}</span><span class="cz-title"><i>${esc(spec.title ?? "Sing a Verse")}</i></span>
      <span class="cz-line"><b>${v.name} · ${esc(K?.name ?? "")} · ${esc(H.tone)}</b></span>
      <span class="cz-cost${short ? " short" : ""}">${cost.mp} MP${cost.fp ? " + 1 FP" : ""}</span>${cost.half ? '<span class="cz-half" data-tooltip="Theme key: half cost">½</span>' : ""}
      ${chordRow}${spectate ? `<span class="cz-watch"><i class="fas fa-eye"></i> ${nm} is composing…</span>` : ""}<button type="button" class="cz-x" data-hz="cancel" ${ro} aria-label="Cancel" data-tooltip="Esc">✕</button></div>
    <div class="cz-grid">
      ${fader}
      ${wheel}
      <div class="cz-right">${score}
        <p class="cz-eff">Each of <b>${esc(v.who)}</b>: ${fx(eff)}</p>
        ${odd ? `<p class="cz-warn" data-tooltip="${esc(`${odd} The book allows it.`)}">⚠ Works against your own side.</p>` : ""}
        ${short ? `<p class="cz-warn">${(spec.fp ?? 0) < cost.fp ? "No Fabula Point." : `Not enough MP (you have ${spec.mp}).`}</p>` : ""}
        <div class="cz-after">${after.join("")}</div>
        <div class="cz-btns"><button type="button" class="cz-btn ghost" data-hz="cancel" ${ro} data-tooltip="Esc">Cancel</button><button type="button" class="cz-btn sing" data-hz="sing" ${ro || (canSing ? "" : "disabled")} data-tooltip="Enter · 1/2/3 volume · ←/→ key · ↑/↓ tone">♪ Sing</button></div>
      </div>
    </div>
    ${piano}
  </div>`;
}

// Update the panel in place (approved HUD r4 note: "the HUD keeps rebuilding itself"): the rise plays once and the wheel,
// fader and rings move smoothly between picks.
function morphNode(o, n) {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
  if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  if (o.nodeType !== 1) return;
  for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
  for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
  if ("disabled" in o) o.disabled = n.disabled;
  morphKids(o, n);
}
function morphKids(o, n) {
  const nk = [...n.childNodes];
  nk.forEach((c, i) => { const oc = o.childNodes[i]; if (!oc) o.appendChild(c); else morphNode(oc, c); });
  while (o.childNodes.length > nk.length) o.lastChild.remove();
}
function morphInto(el, html) { const t = document.createElement(el.tagName); t.innerHTML = html; morphKids(el, t); }

// Dock above this client's own plate (mockup: plate left 858 / bottom 22 → panel left 924 / bottom 186), same scale as
// the plate; no plate here (GM desk) → the mockup's spot.
function placeHost(root) {
  const host = root.querySelector(".host");
  if (!host) return;
  const unit = document.querySelector(".dhud-plate-root .dhud-unit");
  const r = unit?.getBoundingClientRect?.();
  let left = 924, bottom = 186, s = 1;
  if (r && r.width) {
    const tr = getComputedStyle(unit.closest(".dhud-plate-root")).transform;
    const m = /matrix\(([^,]+)/.exec(tr ?? "");
    s = m ? Number(m[1]) || 1 : 1;
    left = r.left + 66 * s;
    bottom = dockBottomAbovePlate(r, s);
  }
  const w = 616 * s + 16;
  left = Math.max(8, Math.min(left, window.innerWidth - w));
  host.style.left = `${Math.round(left)}px`;
  host.style.bottom = `${Math.round(bottom)}px`;
  host.style.scale = s === 1 ? "" : String(s);
}

function mountRoot(spectate) {
  document.getElementById(ROOT_ID)?.remove();
  const root = document.createElement("div");
  root.id = ROOT_ID;
  if (spectate) root.classList.add("spec");
  root.innerHTML = `<div class="rings"></div><div class="host"></div>`;
  document.body.appendChild(root);
  placeHost(root);
  return root;
}
function paintRings(root, spec, H) {
  const box = root.querySelector(".rings");
  if (!box) return;
  const all = wheelKeys(spec.keys);
  const col = all.find((k) => k.name === H.key)?.col ?? "#e07ab8";
  if (H.vol === "low") { morphInto(box, `<div class="hint">Low: you pick one creature (or yourself) after Sing</div>`); return; }
  morphInto(box, targetTokens(spec, H.vol).map((t, i) => { const p = tokenScreen(t); return p ? `<div class="tring" style="left:${p.x}px;top:${p.y}px;--kc:${esc(col)};animation-delay:${i * 0.12}s"></div>` : ""; }).join(""));
}
function paint(root, spec, H, opts) {
  const host = root.querySelector(".host");
  if (root.__hudHost) root.__hudHost.place(); else placeHost(root);
  if (!host.firstChild) host.innerHTML = view(spec, H, opts);
  else morphInto(host, view(spec, H, opts));
  paintRings(root, spec, H);
  H.fx = "";
}

/**
 * Open the composer. Resolves with { volume, key, tone, chord } or null (Cancel / Esc / externalCancel).
 * mirror: send open / picks / close to the other players (chanter-watch.js).
 */
export async function openComposer({ spec = {}, externalCancel = null, mirror = false } = {}) {
  await linker();
  ensureStyles();
  const root = mountRoot(false);
  play(SND.open, 0.5);
  const H = initialState(spec);
  // Owner: above the plate. GM: docked in the desk, following the singer's picks while on Watch (class-hud-host.js).
  root.__hudHost = hostClassHud({ root, host: root.querySelector(".host"), kind: "chanter", actorRef: spec.actorUuid, watch: false, ownerPlace: placeHost, label: "Verse Wheel", sfx: { sel: "[data-hz],[data-drag],button" },
    apply: (state = {}) => { if (done) return; for (const g of ["vol", "key", "tone", "chord"]) if (state[g] != null && state[g] !== H[g]) { H[g] = state[g]; H.fx = g; } render(); } });
  const id = foundry.utils?.randomID?.() ?? String(Date.now());
  const W = mirror ? await import("./chanter-watch.js").catch(() => null) : null;
  const send = (msg) => { try { W?.sendWatch?.({ id, ...msg }); } catch { /* best effort */ } };
  send({ op: "open", spec });

  let done = false, resolveFn;
  const result = new Promise((r) => { resolveFn = r; });
  const finish = (val) => {
    if (done) return;
    done = true;
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerup", onUp, true);
    send({ op: "close", sung: !!val, plan: val });
    root.__hudHost?.release();
    root.classList.add("closing");
    setTimeout(() => root.remove(), 280);
    resolveFn(val);
  };
  externalCancel?.then?.(() => finish(null));

  const known = spec.keys ?? [];
  const setPick = (g, v) => {
    if (g === "key" && !known.some((k) => k.name === v)) return false;
    if (g === "tone" && !(spec.tones ?? []).includes(v)) return false;
    if (g === "vol" && !R.VOLUMES[v]) return false;
    if (g === "chord") { if (!spec.chord || H.vol === "low") return false; v = H.chord === "on" ? "none" : "on"; }
    H[g] = v; H.fx = g;
    if (g === "vol" && v === "low") H.chord = "none";
    play(SND.pick, 0.45);
    send({ op: "state", state: { vol: H.vol, key: H.key, tone: H.tone, chord: H.chord } });
    return true;
  };
  const sing = () => {
    const plan = { volume: H.vol, key: H.key, tone: H.tone, chord: chordPayOf(spec, H) };
    const btn = root.querySelector('[data-hz="sing"]');
    if (!btn || btn.disabled) return;
    play(SND.sing, 0.6);
    finish(plan);
  };
  const render = () => paint(root, spec, H, { spectate: false });

  root.addEventListener("click", (e) => {
    if (suppressClick) return;
    const b = e.target.closest("[data-hz]");
    if (!b || b.disabled) return;
    const z = b.dataset.hz;
    if (z === "cancel") return finish(null);
    if (z === "sing") return sing();
    if (setPick(z, b.dataset.v)) render();
  });
  function onKey(ev) {
    if (done || root.__hudHost?.locked) return;
    const tag = ev.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const k = ev.key;
    let handled = true;
    if (k === "Escape") finish(null);
    else if (k === "Enter") sing();
    else if (k === "1" || k === "2" || k === "3") { if (setPick("vol", ["low", "medium", "high"][Number(k) - 1])) render(); }
    else if (k === "ArrowLeft" || k === "ArrowRight") {
      if (known.length) { const i = known.findIndex((x) => x.name === H.key); const n = known[(i + (k === "ArrowRight" ? 1 : -1) + known.length) % known.length]; if (setPick("key", n.name)) render(); }
    } else if (k === "ArrowUp" || k === "ArrowDown") {
      const ts = spec.tones ?? [];
      if (ts.length) { const i = ts.indexOf(H.tone); const n = ts[(i + (k === "ArrowDown" ? 1 : -1) + ts.length) % ts.length]; if (setPick("tone", n)) render(); }
    } else handled = false;
    if (handled) { ev.preventDefault(); ev.stopPropagation(); }
  }
  window.addEventListener("keydown", onKey, true);

  // drag a gem / tone key / volume stop onto its bar of the score line
  let DR = null, suppressClick = false;
  // volume fader: drag the knob or click the track; it follows the pointer and snaps to the nearest stop on release
  let FD = null;
  const faderAt = (e) => { const r = FD.track.getBoundingClientRect(); return Math.max(0, Math.min(100, ((r.bottom - e.clientY) / Math.max(1, r.height)) * 100)); };
  root.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || done || root.__hudHost?.locked) return;
    const track = e.target.closest(".fd-track");
    if (!track || root.classList.contains("spec")) return;
    e.preventDefault();
    FD = { track };
    H.dragP = faderAt(e);
    const v = nearestVol(H.dragP);
    if (v !== H.vol) setPick("vol", v);
    render();
  });
  root.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const d = e.target.closest("[data-drag]");
    if (!d) return;
    const [g, ...rest] = d.dataset.drag.split(":");
    DR = { g, v: rest.join(":"), x: e.clientX, y: e.clientY, on: false, el: null };
  });
  function onMove(e) {
    if (FD) { e.preventDefault(); H.dragP = faderAt(e); const v = nearestVol(H.dragP); if (v !== H.vol) setPick("vol", v); render(); return; }
    if (!DR) return;
    if (!DR.on) {
      if (Math.hypot(e.clientX - DR.x, e.clientY - DR.y) < 8) return;
      DR.on = true;
      const el = document.createElement("div"); el.className = "fu-ch-ghost";
      const k = wheelKeys(known).find((x) => x.name === DR.v);
      el.innerHTML = DR.g === "key" ? gem(k, 40) : DR.g === "tone" ? `<img src="${esc(R.ICON[DR.v])}" alt="">` : `<span class="dynm">${DYN[DR.v]}</span>`;
      document.body.appendChild(el); DR.el = el;
      root.querySelectorAll(`.slot[data-slot="${DR.g}"]`).forEach((s) => s.classList.add("want"));
    }
    e.preventDefault();
    DR.el.style.left = `${e.clientX}px`; DR.el.style.top = `${e.clientY}px`;
  }
  function onUp(e) {
    if (FD) { FD = null; delete H.dragP; suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); render(); return; }
    if (!DR) return;
    const d = DR; DR = null;
    if (!d.on) return;
    d.el.remove();
    root.querySelectorAll(".slot.want").forEach((s) => s.classList.remove("want"));
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const slot = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".slot");
    if (slot && slot.dataset.slot === d.g && setPick(d.g, d.v)) render();
  }
  document.addEventListener("pointermove", onMove, { capture: true, passive: false });
  document.addEventListener("pointerup", onUp, true);

  render();
  return result;
}

/** The other players' read-only copy: picks move live; closes when the singer sings or cancels. */
export async function watchComposer({ spec = {} } = {}) {
  await linker();
  ensureStyles();
  const root = mountRoot(true);
  const H = initialState(spec);
  // Watchers: above the singer's party card. A GM's watch copy docks in the desk.
  root.__hudHost = hostClassHud({ root, host: root.querySelector(".host"), kind: "chanter", actorRef: spec.actorUuid, watch: true, ownerPlace: placeHost, label: "Verse Wheel", sfx: { sel: "[data-hz],[data-drag],button" } });
  const render = () => paint(root, spec, H, { spectate: true });
  render();
  return {
    apply(state = {}) {
      for (const g of ["vol", "key", "tone", "chord"]) if (state[g] != null && state[g] !== H[g]) { H[g] = state[g]; H.fx = g; }
      render();
    },
    close() {
      root.__hudHost?.release();
      root.classList.add("closing");
      setTimeout(() => root.remove(), 280);
    },
  };
}
