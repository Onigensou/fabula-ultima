// ============================================================================
// Cast bar: what a Cast looks like on the battlefield (cast-x.js is the engine).
//
//   bar     over the caster's head: icon, name, a solid bar that slides as it fills.
//           It changes colour when nearly full and pulses when about one turn is
//           left. No number and no marker: players read it and guess.
//   circle  a magic circle at the feet, coloured by the element, and a soft glow on
//           the caster. With `sprite_casting` art the caster also holds that pose
//           (battler-pose-rules.js); without it, its usual sprite stays.
//   sound   Beginspell when a Cast starts and each time the caster accelerates it (the bar
//           glows while it fills; there is no button for it), Flash1 on the finish, Break on the break.
//   finish  the full bar locks on and glows, the icon swells and flares, all of it goes out in light;
//           the GM holds the action until the flare (castGoesOff).
//   endure  gold flash + jolt on the bar, a ring from the circle.
//   break   the bar cracks in two and falls, the circle shatters, the caster is pushed back.
//
// Approved mockup: claude.ai/artifact/1HpSCG72KgG81g9caRfkY5 (round 8, 2026-12-01).
// Every number in CB is the mockup's own, in board px (1 grid square = 110), so the bar
// scales with the zoom the way the mockup's stage does.
//
// No socket: the Cast IS an Active Effect, so every client draws from its create / update /
// delete hooks, plus a rescan on canvasReady. An F5 or a rewind (fuRestore) shows the bar
// where it stands, with no entrance and no sound. DOM bar + PIXI circle, per client,
// display only.
// ============================================================================

import { log, warn } from "./logger.js";
import { castOf, isCastEffect, FINISH_MS, SLIDE_MS } from "./cast-x.js";
import { gaugeEffectsOf, isGaugeEffect } from "./gauge.js";
import { barLabel } from "./gauge-rules.js";
import { playSfx, preloadSfx } from "./director-sfx.js";
import { knockBattler } from "./battler-pose.js";
import { turnGlowTokenId } from "./turn-glow.js";
import { registerHudSelector } from "../shared/hud-curtain.js";

const NS = "fabula-ultima-companion";
const DRAWN_HOOK = "fu-stage3d-drawn", Z_EPS = 0.001;
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";

/** The approved numbers. */
export const CB = {
  grid: 110,
  topPad: 46,               // client px above a bar pinned to the screen's top edge (clears corner tags, e.g. Front / Behind)
  sidePad: 18,              // client px beside a bar kept inside the screen's left / right edge
  w: 165, scale: 0.85, gap: -6, txt: 17, icon: 36, fillMs: SLIDE_MS, finMs: FINISH_MS, nearAt: 0.75,
  near: "#00ffff", nearFoe: "#ff0000",
  circleUrl: FORGE + "Animation/Ragnarok%20Online/efst_magiccircle__mc.webm",
  circleW: 250, circleAlpha: 0.9, circleBright: 1.35, circleFeet: 4, circleHue: 268, circleInMs: 380, circleOutMs: 420, circleBreakMs: 550,
  bodyScale: 1.6,           // a sprite drawn bigger than this (a boss) gets a wider circle
  ringW: 230, ringRatio: 0.42, ringMs: 700,
  shards: 16, shardMs: 750,
  glow: 0xffb14d, glowDist: 13, glowMs: 1600, glowBright: 0.12,
  kickPx: 26, kickMs: 500, crackMs: 250, breakMs: 1500, releaseMs: 500,
  sfx: FORGE + "Sound/Beginspell.mp3", sfxVol: 0.6,
  // a sound's loudest point (peak ms into the file) lands on the icon's flare / the bar's crack
  finSfx: FORGE + "Sound/Soundboard/Flash1.ogg", finVol: 0.6, finPeak: 20, finFlare: 0.44, finSparks: 8,
  brkSfx: FORGE + "Sound/Soundboard/Break.ogg", brkVol: 0.6, brkPeak: 0,
};
// Padlock after an unbreakable gauge's name, drawn like the empty bar (dark fill, amber border, dark outline).
const LOCK_SVG = '<svg viewBox="-1.5 -3.5 19 21" width="21" height="23" aria-hidden="true"><defs><linearGradient id="fuodlkbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050403"/><stop offset="1" stop-color="#1d150c"/></linearGradient></defs><g class="sh"><path d="M4.5 7.6V5.2a3.5 3.5 0 0 1 7 0v2.4" fill="none" stroke="#140d05" stroke-width="5.6" stroke-linecap="round"/><path d="M4.5 7.6V5.2a3.5 3.5 0 0 1 7 0v2.4" fill="none" stroke="#e0ad48" stroke-width="3.8" stroke-linecap="round"/><path d="M4.5 7.6V5.2a3.5 3.5 0 0 1 7 0v2.4" fill="none" stroke="#0d0a06" stroke-width="1.4" stroke-linecap="round"/></g><rect x="2.4" y="7" width="11.2" height="8.4" rx="1.8" fill="none" stroke="#140d05" stroke-width="4"/><rect x="2.4" y="7" width="11.2" height="8.4" rx="1.8" fill="url(#fuodlkbg)" stroke="#e0ad48" stroke-width="2"/><path d="M8 10v2.4" stroke="#e0ad48" stroke-width="1.6" stroke-linecap="round"/></svg>';
const EL_HUE = { fire: 28, ice: 198, air: 144, earth: 42, bolt: 290, light: 50, dark: 268, poison: 110 };

// Gauges (gauge.js) draw here too, as kind "gauge": the same bar with a lock badge and the
// Overdrive tint, no magic circle and no glow, stacked above a Cast bar when both are up.
const U = new Map();        // key (token id, or "g:" + token id for a gauge) -> unit
const keyOf = (tokenId, kind) => (kind === "gauge" ? `g:${tokenId}` : tokenId);
const gaugeData = (effect) => effect?.flags?.[NS]?.gauge ?? null;
const ghosts = new Set();   // units on their way out
let _root = null, _tick = null, _on = false, _hidden = false, _mouse = null, _tip = null;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, u) => a + (b - a) * u;
const bez = (x1, y1, x2, y2) => (t) => {
  if (t <= 0) return 0; if (t >= 1) return 1;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 14; i++) { u = (lo + hi) / 2; if (3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u < t) lo = u; else hi = u; }
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
};
const EASE = bez(0.25, 0.1, 0.25, 1), EASE_OUT = bez(0, 0, 0.58, 1), SHARD = bez(0.1, 0.7, 0.4, 1);

// ── pure: what the bar shows ────────────────────────────────────────────────

/** { pct 0..100, near, last } for a Cast's data. */
export function barState(cast) {
  const x = Math.max(1, Number(cast?.x) || 1), p = Math.max(0, Number(cast?.points) || 0);
  const u = Math.min(1, p / x);
  return { pct: 100 * u, near: u >= CB.nearAt - 1e-4, last: Number(cast?.turnsLeft) <= 1 };
}
/** The second line of a gauge's tooltip. */
export function gaugeText(g) {
  const when = g?.atRoundEnd === "always" || g?.release !== "on_full" ? "Goes off at round end" : "Goes off when full";
  return g?.lock ? `${when} · Can't be interrupted` : when;
}
export function turnsText(n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  return `About ${v} ${v === 1 ? "turn" : "turns"} left`;
}

// CSS hue-rotate / brightness / grayscale as a PIXI colour matrix (PIXI's own hue() is another rotation).
const MUL = (a, b) => { const o = new Array(9).fill(0); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c]; return o; };
const hueM = (deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [
  0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
  0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
  0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]; };
const briM = (b) => [b, 0, 0, 0, b, 0, 0, 0, b];
const GREY = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const to20 = (m) => [m[0], m[1], m[2], 0, 0, m[3], m[4], m[5], 0, 0, m[6], m[7], m[8], 0, 0, 0, 0, 0, 1, 0];
function circleBase(element) {
  const hue = EL_HUE[String(element ?? "").toLowerCase()];
  const m = hue == null ? MUL(briM(1.2), GREY) : hueM(hue - CB.circleHue);   // no element: a pale circle
  return MUL(briM(CB.circleBright), m);
}

// ── styles (the mockup's CSS) ───────────────────────────────────────────────

function ensureRoot() {
  if (_root?.isConnected) return _root;
  if (!document.getElementById("fu-cast-style")) {
    const st = document.createElement("style");
    st.id = "fu-cast-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  _root = document.createElement("div");
  _root.id = "fu-cast-root";
  document.body.appendChild(_root);
  registerHudSelector("#fu-cast-root");
  return _root;
}
const CSS = `
#fu-cast-root{position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:59;--g2:#b7935a;transition:opacity .45s ease}
#fu-cast-root.is-hidden{opacity:0}
.fu-cb{position:fixed;transform:translate(-50%,-100%) scale(var(--s,1));transform-origin:50% 100%;width:${CB.w}px;font-family:"Signika","Segoe UI",system-ui,sans-serif;line-height:1.5;display:flex;align-items:flex-end;box-sizing:border-box;transition:opacity .25s}
.fu-cb *{box-sizing:border-box}
.fu-cb.in{animation:fucbin .38s cubic-bezier(.2,1.3,.4,1)}
@keyframes fucbin{from{opacity:0;translate:0 14px}}
.fu-cb .ic{position:relative;z-index:1;flex:none;width:${CB.icon}px;height:${CB.icon}px;margin-right:-5px;border:2px solid var(--g2);border-radius:7px;background:#000;overflow:hidden}
.fu-cb .ic img{display:block;width:100%;height:100%;object-fit:cover;border:0;max-width:none}
.fu-cb .tr{position:relative;height:13px;padding:2px;background:#0d0b09;border:1.5px solid var(--g2);border-radius:0 5px 5px 0;box-shadow:0 1px 4px rgba(0,0,0,.6)}
.fu-cb.foe .ic,.fu-cb.foe .tr{border-color:#b3382a}
.fu-cb .bd{flex:1;min-width:0}
.fu-cb .nt{white-space:nowrap;color:#fff;font:700 ${CB.txt}px/1.15 "Signika","Segoe UI",system-ui,sans-serif;letter-spacing:.02em;padding-left:9px;margin-bottom:2px;position:relative;z-index:2;text-shadow:2px 0 0 #0e0a08,-2px 0 0 #0e0a08,0 2px 0 #0e0a08,0 -2px 0 #0e0a08,1.5px 1.5px 0 #0e0a08,-1.5px 1.5px 0 #0e0a08,1.5px -1.5px 0 #0e0a08,-1.5px -1.5px 0 #0e0a08,0 2px 4px rgba(0,0,0,.9),0 0 8px rgba(0,0,0,.6)}
.fu-cb .fl{position:relative;width:0;height:100%;border-radius:2px;overflow:hidden;background:linear-gradient(180deg,#ffe6a0,#eda73a);box-shadow:0 0 6px rgba(255,180,70,.7);transition:width ${CB.fillMs}ms cubic-bezier(.3,.1,.2,1)}
.fu-cb.foe .fl{background:linear-gradient(180deg,#ffb199,#dc4a33);box-shadow:0 0 6px rgba(240,80,50,.7)}
.fu-cb .fl::before{content:"";position:absolute;inset:0;opacity:0;transition:opacity .45s;background:linear-gradient(180deg,#e6fffa,${CB.near})}
.fu-cb.foe .fl::before{background:linear-gradient(180deg,#fbe3ff,${CB.nearFoe})}
.fu-cb.near .fl::before{opacity:1}.fu-cb.near .fl{box-shadow:0 0 8px ${CB.near}}.fu-cb.foe.near .fl{box-shadow:0 0 8px ${CB.nearFoe}}
.fu-cb .fl::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.75) 50%,transparent 70%);translate:-100% 0}
.fu-cb .fl.go::after{animation:fucbsheen ${CB.fillMs}ms linear}
@keyframes fucbsheen{to{translate:100% 0}}
.fu-cb.last .fl{animation:fucblp .6s infinite alternate}
@keyframes fucblp{to{filter:brightness(1.35)}}
.fu-cb.hold{animation:fucbjolt .45s}.fu-cb.hold .ic,.fu-cb.hold .tr{animation:fucbhd .8s}.fu-cb.hold .fl{animation:fucbhf .8s}.fu-cb.hold .nt{animation:fucbnh .8s}
@keyframes fucbjolt{20%{translate:-6px 0}40%{translate:5px 0}60%{translate:-3px 0}}
@keyframes fucbhd{15%{box-shadow:0 0 22px 5px #ffe9a8;border-color:#fff3c4}}
@keyframes fucbhf{25%{filter:brightness(1.8)}}
@keyframes fucbnh{20%{color:#ffe9a8}}
.fu-cb.brk .nt{color:#ff9a8c}.fu-cb.brk .ic,.fu-cb.brk .tr{border-color:#b3261c}.fu-cb.brk .tr{background:#3b2020}.fu-cb.brk .ic img{filter:grayscale(1) brightness(.6)}
.fu-cb.brk .fl{background:#8a1f16;box-shadow:none;width:0!important;transition-duration:.35s}.fu-cb.brk .fl::before{opacity:0}
.fu-cb.brk{animation:fucbbk .25s}
@keyframes fucbbk{25%{translate:-9px 0}60%{translate:8px 0;filter:brightness(2)}}
.fu-cb .half{position:absolute;inset:-4px;display:flex;align-items:inherit}
.fu-cb .half.a{clip-path:polygon(0 0,56% 0,44% 45%,55% 100%,0 100%);animation:fucbha 1s .25s cubic-bezier(.5,0,.9,.6) forwards}
.fu-cb .half.b{clip-path:polygon(56% 0,100% 0,100% 100%,55% 100%,44% 45%);animation:fucbhb 1s .25s cubic-bezier(.5,0,.9,.6) forwards}
@keyframes fucbha{20%{opacity:1;translate:-8px -4px}100%{translate:-34px 80px;rotate:-24deg;opacity:0}}
@keyframes fucbhb{20%{opacity:1;translate:8px -4px}100%{translate:34px 80px;rotate:24deg;opacity:0}}
.fu-cb{--ac:${CB.near};--fin:${CB.finMs}ms}.fu-cb.foe{--ac:${CB.nearFoe}}
.fu-cb.acc .tr,.fu-cb.acc .ic{animation:fucbacc ${CB.fillMs}ms}@keyframes fucbacc{18%{border-color:#fff;box-shadow:0 0 20px 5px var(--ac)}60%{box-shadow:0 0 12px 3px var(--ac)}}
.fu-cb.acc .fl{animation:fucbaccf ${CB.fillMs}ms}@keyframes fucbaccf{18%{filter:brightness(1.9)}}
.fu-cb.fin .ic{overflow:visible;z-index:4}.fu-cb.fin .ic img{border-radius:5px;position:relative;z-index:2}.fu-cb.fin .fl{animation:none}
.fu-cb .ry{position:absolute;left:50%;top:50%;width:118px;height:118px;translate:-50% -50%;z-index:0;opacity:0;mix-blend-mode:screen;background:repeating-conic-gradient(var(--ac) 0 7deg,transparent 7deg 22.5deg);-webkit-mask:radial-gradient(circle,#000 12%,rgba(0,0,0,.55) 35%,transparent 68%);mask:radial-gradient(circle,#000 12%,rgba(0,0,0,.55) 35%,transparent 68%)}
.fu-cb .hl{position:absolute;left:50%;top:50%;width:84px;height:84px;translate:-50% -50%;z-index:0;opacity:0;mix-blend-mode:screen;border-radius:50%;background:radial-gradient(circle,#fff 0,var(--ac) 34%,transparent 70%)}
.fu-cb .wv{position:absolute;left:50%;top:50%;width:52px;height:52px;translate:-50% -50%;z-index:1;opacity:0;border:1.5px solid #fff;border-radius:14px;box-shadow:0 0 6px var(--ac)}
.fu-cb .fs{position:absolute;inset:-2px;z-index:3;border-radius:7px;background:#fff;opacity:0}
.fu-cb.fin .tr{animation:fucbt var(--fin) forwards}@keyframes fucbt{22%{border-color:#fff;box-shadow:0 0 10px 2px var(--ac)}46%{border-color:#fff;box-shadow:0 0 24px 7px var(--ac);filter:brightness(1.7)}72%{opacity:1;border-color:#fff;box-shadow:0 0 16px 4px var(--ac);filter:brightness(1.3)}100%{opacity:0;border-color:#fff;box-shadow:0 0 30px 10px var(--ac);filter:brightness(2.2)}}
.fu-cb.fin .nt{animation:fucbn var(--fin) forwards}@keyframes fucbn{20%{color:#fff;text-shadow:0 0 10px var(--ac),0 0 4px #fff}70%{opacity:1}100%{opacity:0;translate:0 -10px}}
.fu-cb.fin .ic{animation:fucbi var(--fin) cubic-bezier(.3,0,.3,1) forwards}
@keyframes fucbi{0%{scale:1}24%{scale:.86}46%{scale:1.6;border-color:#fff;box-shadow:0 0 26px 8px var(--ac)}72%{scale:1.5;border-color:#fff;box-shadow:0 0 20px 6px var(--ac);opacity:1}100%{scale:2.3;opacity:0;border-color:#fff;box-shadow:0 0 34px 12px var(--ac)}}
.fu-cb.fin .fs{animation:fucbs var(--fin) forwards}@keyframes fucbs{30%{opacity:0}42%{opacity:1}64%{opacity:0}}
.fu-cb.fin .hl{animation:fucbh var(--fin) forwards}@keyframes fucbh{30%{opacity:0;scale:.3}44%{opacity:.95;scale:1}70%{opacity:.5;scale:.9}100%{opacity:0;scale:1.5}}
.fu-cb.fin .ry{animation:fucbr var(--fin) linear forwards}@keyframes fucbr{30%{opacity:0;rotate:0deg;scale:.3}46%{opacity:.85;scale:1}100%{opacity:0;rotate:75deg;scale:1.25}}
.fu-cb.fin .wv{animation:fucbw var(--fin) ease-out forwards}@keyframes fucbw{0%,40%{opacity:0;scale:.8}44%{opacity:1}80%,100%{opacity:0;scale:2.3}}
.fu-cb .sk{position:absolute;bottom:5px;left:18px;width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 8px 2px var(--ac);opacity:0;animation:fucbsk calc(var(--fin)*.7) calc(var(--fin)*.28) cubic-bezier(.1,.7,.4,1) forwards}
@keyframes fucbsk{0%{opacity:1}100%{opacity:0;translate:var(--dx) var(--dy);scale:.3}}
.fu-cb.gone{animation:fucbgone .3s forwards}
@keyframes fucbgone{to{opacity:0}}
.fu-cb.gauge .ic,.fu-cb.gauge .tr{border-color:#e0ad48}
.fu-cb.gauge .fl{background:linear-gradient(180deg,#ffe596,#ff7a2e);box-shadow:0 0 7px rgba(255,120,40,.85)}
.fu-cb.gauge .fl::before{background:linear-gradient(180deg,#fff6d8,#ffc23d)}
.fu-cb.gauge.near .fl{box-shadow:0 0 9px #ffc23d}
.fu-cb.gauge{--ac:#ffc23d}
.fu-cb.gauge.foe .ic,.fu-cb.gauge.foe .tr{border-color:#e0ad48}
.fu-cb.gauge.foe{--ac:#ff3b22}
.fu-cb.gauge .ic{border-width:2px;outline:1.5px solid #140d05}
.fu-cb.gauge .tr{height:16px;margin:0 3px 0 6px;transform:skewX(-22deg);border-width:2px;border-radius:2px;outline:1.5px solid #140d05;background:linear-gradient(180deg,#050403,#1d150c)}
.fu-cb.gauge .fl{border-radius:1px}
.fu-cb.gauge .tr::before{content:"";position:absolute;left:2px;right:2px;top:2px;height:2px;z-index:3;pointer-events:none;background:rgba(255,245,210,.35)}
.fu-cb.gauge.brk .ic,.fu-cb.gauge.brk .tr{border-color:#b3261c}.fu-cb.gauge.brk .tr{background:#3b2020}
.fu-cb.gauge:not(.fin):not(.gone):not(.brk) .tr{animation:fuodbr 2.6s ease-in-out infinite}
.fu-cb.gauge:not(.fin):not(.gone):not(.brk) .ic{animation:fuodbri 2.6s ease-in-out infinite}
@keyframes fuodbr{0%,100%{box-shadow:0 1px 4px rgba(0,0,0,.6),0 0 2px rgba(255,170,60,.2)}50%{box-shadow:0 1px 4px rgba(0,0,0,.6),0 0 10px 2px rgba(255,170,60,.6);border-color:#ffd27a}}
@keyframes fuodbri{0%,100%{box-shadow:0 0 2px rgba(255,170,60,.2)}50%{box-shadow:0 0 10px 2px rgba(255,170,60,.6);border-color:#ffd27a}}
.fu-cb.gauge.foe:not(.fin):not(.gone):not(.brk) .tr{animation-name:fuodbrR}
.fu-cb.gauge.foe:not(.fin):not(.gone):not(.brk) .ic{animation-name:fuodbriR}
@keyframes fuodbrR{0%,100%{box-shadow:0 0 3px 1px rgba(255,45,25,.7),0 0 8px 3px rgba(0,0,0,.55)}50%{box-shadow:0 0 6px 2px rgba(255,60,35,1),0 0 11px 5px rgba(200,10,0,.65),0 0 19px 9px rgba(0,0,0,.8)}}
@keyframes fuodbriR{0%,100%{box-shadow:0 0 3px 1px rgba(255,45,25,.7),0 0 8px 3px rgba(0,0,0,.55)}50%{box-shadow:0 0 6px 2px rgba(255,60,35,1),0 0 11px 5px rgba(200,10,0,.65),0 0 19px 9px rgba(0,0,0,.8)}}
.fu-cb .fl .hz{position:absolute;inset:0;background:linear-gradient(100deg,transparent 0 38%,rgba(255,250,220,.6) 50%,transparent 62%);background-size:250% 100%;mix-blend-mode:screen;animation:fuodhz 2.4s linear infinite}
@keyframes fuodhz{from{background-position:130% 0}to{background-position:-30% 0}}
.fu-cb .nt .lk{position:relative;display:inline-block;width:21px;height:23px;margin-left:6px;vertical-align:-4px;line-height:0;filter:drop-shadow(0 0 2px rgba(255,170,60,.3));animation:none}
.fu-cb .nt .lk svg{width:21px;height:23px;overflow:visible}
.fu-cb.gauge:not(.fin):not(.gone):not(.brk) .nt .lk{animation:fuodlkb 2.6s ease-in-out infinite}
@keyframes fuodlkb{0%,100%{filter:drop-shadow(0 0 1px rgba(255,170,60,.25))}50%{filter:drop-shadow(0 0 4px rgba(255,170,60,.85))}}
.fu-cb.gauge.foe .nt .lk{filter:drop-shadow(0 0 2px rgba(255,45,25,.7)) drop-shadow(0 0 4px rgba(0,0,0,.6))}
.fu-cb.gauge.foe:not(.fin):not(.gone):not(.brk) .nt .lk{animation-name:fuodlkbR}
@keyframes fuodlkbR{0%,100%{filter:drop-shadow(0 0 2px rgba(255,45,25,.7)) drop-shadow(0 0 4px rgba(0,0,0,.6))}50%{filter:drop-shadow(0 0 3px rgba(255,60,35,1)) drop-shadow(0 0 6px rgba(200,10,0,.65)) drop-shadow(0 0 9px rgba(0,0,0,.85))}}
.fu-cb .lk .sh{transition:transform .22s cubic-bezier(.3,1.6,.5,1);transform-origin:11.5px 7px}
.fu-cb.fin .lk .sh{transform:translate(1px,-3px) rotate(28deg)}
.fu-cb.fin .lk{opacity:1;transition:none;animation:fuodlko .45s .3s forwards}@keyframes fuodlko{to{opacity:0;scale:1.3}}
.fu-cb.gone .lk{opacity:0;transition:opacity .2s}
.fu-cbtip{position:fixed;transform:translate(-50%,-100%);padding:5px 12px;border:2px solid var(--g2);border-radius:7px;background:linear-gradient(180deg,#f6f1e6,#ebe3d0);color:#3a3228;font:700 16px/1.5 "Signika","Segoe UI",system-ui,sans-serif;white-space:nowrap;box-shadow:0 2px 7px rgba(0,0,0,.6)}
.fu-cbtip small{display:block;font-size:13px;font-weight:600;color:#5c5142}
@media(prefers-reduced-motion:reduce){.fu-cb.last .fl{animation:none}.fu-cb .ry{display:none}}
`;

// ── bar ─────────────────────────────────────────────────────────────────────

function buildBar(unit) {
  const el = document.createElement("div");
  const gauge = unit.kind === "gauge";
  el.className = `fu-cb${unit.foe ? " foe" : ""}${gauge ? " gauge" : ""}`;
  el.innerHTML = '<div class="ic"><img alt=""></div><div class="bd"><div class="nt"></div><div class="tr"><div class="fl"></div></div></div>';
  const img = el.querySelector("img");
  if (unit.cast.skillImg) img.src = unit.cast.skillImg; else img.remove();
  el.querySelector(".nt").textContent = gauge ? barLabel(unit.cast) : (unit.cast.skillName ?? "Cast");
  if (gauge) {   // heat shimmer that sweeps the Overdrive fill
    const hz = document.createElement("div");
    hz.className = "hz";
    el.querySelector(".fl").appendChild(hz);
  }
  if (gauge && unit.cast.lock) {   // padlock after the name: can't be interrupted
    const lk = document.createElement("span");
    lk.className = "lk";
    lk.innerHTML = LOCK_SVG;
    el.querySelector(".nt").appendChild(lk);
  }
  ensureRoot().appendChild(el);
  return el;
}
function drawBar(unit, slide) {
  const s = barState(unit.cast), fl = unit.el.querySelector(".fl");
  if (!fl) return;
  unit.el.classList.toggle("near", s.near);
  unit.el.classList.toggle("last", s.last);
  if (!slide) { fl.style.transitionDuration = "0s"; fl.style.width = `${s.pct}%`; void fl.offsetWidth; fl.style.transitionDuration = ""; return; }
  if (fl.style.width === `${s.pct}%`) return;
  unit.movedAt = performance.now();
  fl.style.width = `${s.pct}%`;
  fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
}

// ── start / update / end ────────────────────────────────────────────────────

function begin(token, cast, { fresh = false, kind = "cast" } = {}) {
  const key = keyOf(token.id, kind);
  const old = U.get(key);
  if (old) dispose(old);
  const unit = {
    key, kind, token, cast, foe: Number(token.document?.disposition) === -1, el: null, t0: performance.now() - (fresh ? 0 : 1e6),
    exit: null, spr: null, cont: null, front: null, filter: null, video: null, s: null, missing: 0, rings: [], shards: [], glow: null, glowAt: performance.now(),
  };
  U.set(key, unit);
  unit.el = buildBar(unit);
  drawBar(unit, false);
  if (fresh) unit.el.classList.add("in");
  if (kind !== "gauge") makeCircle(unit).catch((e) => warn("[cast-bar] circle failed", e));
  ensureTicker();
  frame();
  return unit;
}

async function makeCircle(unit) {
  const prim = canvas?.primary;
  if (!prim) return;
  const cont = unit.cont = new PIXI.Container(), front = unit.front = new PIXI.Container();
  cont.eventMode = front.eventMode = "none";
  prim.addChild(cont); prim.addChild(front); prim.sortDirty = true;
  const tex = await loadTexture(CB.circleUrl);
  if (!tex || unit.dead || cont.destroyed) return;
  const spr = new PIXI.Sprite(tex);
  spr.anchor.set(0.5); spr.eventMode = "none"; spr.alpha = 0;
  unit.base = circleBase(unit.cast.element);
  unit.filter = new PIXI.ColorMatrixFilter();
  unit.filter.matrix = to20(unit.base);
  unit.filter.blendMode = PIXI.BLEND_MODES.SCREEN;
  spr.filters = [unit.filter];
  const vid = tex.baseTexture?.resource?.source;
  if (vid?.tagName === "VIDEO") { vid.loop = true; vid.muted = true; unit.video = vid; vid.play?.()?.catch?.(() => {}); }
  cont.addChild(spr);
  unit.spr = spr;
}

function endure(unit) {
  const el = unit.el;
  el.classList.remove("in", "hold"); void el.offsetWidth; el.classList.add("hold");
  setTimeout(() => el.classList.remove("hold"), 820);
  if (!unit.cont) return;
  const g = new PIXI.Graphics();
  unit.cont.addChild(g);
  unit.rings.push({ g, t0: performance.now() });
}

// 13×22 shard, white to ember (the mockup's clip-path polygon), baked once.
let _shardTex = null;
function shardTexture() {
  if (_shardTex && !_shardTex.destroyed && !_shardTex.baseTexture?.destroyed) return _shardTex;
  const cv = document.createElement("canvas"); cv.width = 26; cv.height = 44;
  const g = cv.getContext("2d"), grad = g.createLinearGradient(0, 0, 0, 44);
  grad.addColorStop(0, "#fff"); grad.addColorStop(1, "#ff7b5c");
  g.fillStyle = grad; g.beginPath(); g.moveTo(13, 0); g.lineTo(26, 26.4); g.lineTo(10.4, 44); g.lineTo(0, 17.6); g.closePath(); g.fill();
  return (_shardTex = PIXI.Texture.from(cv));
}
function shatter(unit) {
  if (!unit.front) return;
  for (let i = 0; i < CB.shards; i++) {
    const a = Math.random() * 6.28, d = 70 + Math.random() * 90, sp = new PIXI.Sprite(shardTexture());
    sp.anchor.set(0.5); sp.eventMode = "none";
    unit.front.addChild(sp);
    unit.shards.push({ sp, t0: performance.now(), dx: Math.cos(a) * d, dy: Math.sin(a) * d * 0.45 - 60, r: Math.random() * 500 * Math.PI / 180 });
  }
}

// The finish. Starts once the slide is over; until then the bar just keeps filling.
function finish(unit) {
  const el = unit.el;
  if (unit.dead || !el.isConnected) return;
  const ic = el.querySelector(".ic");
  el.classList.remove("in", "hold", "last", "acc");
  const add = (cls, to, first) => { const e = document.createElement("div"); e.className = cls; first ? to.prepend(e) : to.append(e); return e; };
  for (const k of ["hl", "ry", "wv"]) add(k, ic, true);
  add("fs", ic);
  for (let i = 0; i < CB.finSparks; i++) {
    const e = add("sk", el), a = Math.random() * 6.28, d = 30 + Math.random() * 50;
    e.style.setProperty("--dx", `${Math.cos(a) * d}px`); e.style.setProperty("--dy", `${Math.sin(a) * d - 20}px`);
  }
  el.classList.add("fin");
  cue(CB.finSfx, CB.finVol, CB.finMs * CB.finFlare - CB.finPeak);
}

/** how: "broken" | "fired" | "fizzled" | "ended" | "quiet" (a rewind / F5 took it away). */
function end(unit, how) {
  if (unit.exit) return;
  if (U.get(unit.key) === unit) U.delete(unit.key);
  ghosts.add(unit);
  const now = performance.now(), el = unit.el;
  if (how === "fired") {
    const wait = Math.max(0, CB.fillMs + 80 - (now - (unit.movedAt ?? -1e9)));
    unit.exit = { kind: "fin", t0: now + wait, ms: CB.finMs };
    if (wait > 0) setTimeout(() => finish(unit), wait); else finish(unit);
    ensureTicker();
    return;
  }
  el.classList.remove("in", "hold", "last", "acc");
  if (how === "broken") {
    unit.exit = { kind: "brk", t0: now, ms: CB.breakMs };
    el.classList.add("brk");
    cue(CB.brkSfx, CB.brkVol, CB.crackMs - CB.brkPeak);
    shatter(unit);
    if (unit.kind !== "gauge") try { knockBattler(unit.token.document?.uuid, unit.foe ? -CB.kickPx : CB.kickPx, CB.kickMs); } catch (e) { warn("[cast-bar] knock threw", e); }
    setTimeout(() => {
      if (!el.isConnected) return;
      const inner = el.innerHTML, h = el.offsetHeight;
      el.replaceChildren();
      for (const k of ["a", "b"]) { const q = document.createElement("div"); q.className = `half ${k}`; q.innerHTML = inner; el.append(q); }
      el.style.height = `${h}px`;
    }, CB.crackMs);
  } else {
    unit.exit = { kind: "out", t0: now, ms: how === "quiet" ? 320 : CB.releaseMs };
    el.classList.add("gone");
  }
  ensureTicker();
}

function dispose(unit) {
  if (unit.dead) return;
  unit.dead = true;
  if (U.get(unit.key) === unit) U.delete(unit.key);
  ghosts.delete(unit);
  dropGlow(unit);
  try { unit.el?.remove(); } catch { /* gone */ }
  for (const o of [unit.cont, unit.front]) { try { o?.parent?.removeChild(o); o?.destroy({ children: true }); } catch { /* gone */ } }
  try { unit.filter?.destroy?.(); } catch { /* gone */ }
  const vid = unit.video;
  if (vid && ![...U.values(), ...ghosts].some((q) => q.video === vid)) { try { vid.pause(); } catch { /* */ } }
}

// ── the caster's glow (PIXI filters on the token mesh; the turn glow wins) ──

function makeGlow() {
  const F = PIXI?.filters ?? {};
  const out = [];
  let glow = null, bright = null;
  try { if (typeof F.GlowFilter === "function") { glow = new F.GlowFilter({ distance: CB.glowDist, outerStrength: 0, innerStrength: 0, color: CB.glow, quality: 0.3 }); glow.padding = CB.glowDist + 4; } } catch (e) { warn("[cast-bar] GlowFilter failed", e); }
  try { bright = new PIXI.ColorMatrixFilter(); } catch { /* */ }
  if (bright) out.push(bright);
  if (glow) out.push(glow);
  return { glow, bright, list: out };
}
globalThis.__fuShaderPrewarm?.register?.("cast-bar-glow", () => makeGlow().list);
function dropGlow(unit) {
  const mesh = unit.token?.mesh, g = unit.glow;
  unit.glow = null;
  if (!g || !mesh || mesh.destroyed || !mesh.filters) return;
  const rest = mesh.filters.filter((f) => !g.list.includes(f));
  mesh.filters = rest.length ? rest : null;
}
function drawGlow(unit, now) {
  const mesh = unit.token.mesh;
  if (!mesh || mesh.destroyed) return;
  if (_hidden || unit.token.id === turnGlowTokenId()) { if (unit.glow) dropGlow(unit); return; }
  unit.glow ??= makeGlow();
  const have = mesh.filters ?? [], g = unit.glow;
  if (!g.list.every((f) => have.includes(f))) mesh.filters = [...have.filter((f) => !g.list.includes(f)), ...g.list];
  const u = 0.5 - 0.5 * Math.cos(2 * Math.PI * (now - unit.glowAt) / CB.glowMs);
  if (g.glow) g.glow.outerStrength = 2.4 * u;
  if (g.bright) g.bright.matrix = to20(briM(1 + CB.glowBright * u));
}

// ── every frame ─────────────────────────────────────────────────────────────

function copyKeys(o, mesh, dz) {
  const z = (mesh.zIndex ?? 0) + dz;
  if (o.elevation !== mesh.elevation || o.sortLayer !== mesh.sortLayer || o.sort !== mesh.sort || o.zIndex !== z) {
    o.elevation = mesh.elevation; o.sortLayer = mesh.sortLayer; o.sort = mesh.sort; o.zIndex = z;
    if (canvas.primary) canvas.primary.sortDirty = true;
  }
}
function rectOf(token) {
  const mesh = token?.mesh, prim = canvas?.primary;
  if (!mesh || mesh.destroyed || !prim) return null;
  try {
    const b = mesh.getBounds(false);
    if (!b || !(b.width > 0) || !(b.height > 0)) return null;
    const tl = prim.worldTransform.applyInverse(new PIXI.Point(b.x, b.y));
    const br = prim.worldTransform.applyInverse(new PIXI.Point(b.x + b.width, b.y + b.height));
    return { b, h: br.y - tl.y, cx: (tl.x + br.x) / 2, feet: br.y };
  } catch { return null; }
}
// How far the battlefield shrinks this unit: its drawn height over its own height on the grid.
function depthOf(token, R) {
  try {
    const own = token.texture, mesh = token.mesh, d = token.document.texture;
    if (!own?.valid) return 1;
    const { width, height } = token.getSize();
    const k = Math.min(width / own.width, height / own.height) * Math.abs(d?.scaleY ?? 1);
    const s = R.h / (mesh.texture.height * k);
    return s > 0.2 && s < 4 ? s : 1;
  } catch { return 1; }
}
// A long flick (bounce, squash, a pose swap) must not shake the bar: heights are eased.
const ease1 = (prev, next, k = 0.14) => (prev == null || Math.abs(next - prev) > prev * 0.6 ? next : prev + (next - prev) * k);

const shown = (t) => !!(t && !t.destroyed && t.visible && t.mesh && !t.mesh.destroyed);

function drawUnit(unit, now) {
  const { token } = unit;
  const live = canvas?.tokens?.get?.(token.id);
  if (!live || live.destroyed) { if (++unit.missing > 30 || unit.exit) dispose(unit); else unit.el.style.opacity = "0"; return; }
  unit.missing = 0;
  if (live !== token) unit.token = live;
  if (unit.exit && now - unit.exit.t0 >= unit.exit.ms) { dispose(unit); return; }
  const t = unit.token, R = rectOf(t), vis = shown(t) && !!R;
  unit.el.style.opacity = vis ? "" : "0";
  if (unit.cont) unit.cont.visible = unit.front.visible = vis && !_hidden;
  if (!vis) return;

  const s = unit.s = ease1(unit.s, depthOf(t, R));
  unit.h = ease1(unit.h, R.h);
  const zoom = canvas.stage?.scale?.x || 1, view = canvas.app.view.getBoundingClientRect();
  // The top of the head: up from the feet by the eased height, in client px.
  const px = R.b.height / R.h;
  const u = zoom * ((canvas.grid?.size || CB.grid) / CB.grid);
  // ...and sideways, a bar over a caster wider than the screen stays whole inside it.
  const half = (unit.el.offsetWidth || CB.w) * CB.scale * u / 2, cx = view.left + R.b.x + R.b.width / 2;
  const lo = view.left + CB.sidePad + half, hi = view.right - CB.sidePad - half;
  unit.el.style.left = `${lo < hi ? Math.min(hi, Math.max(lo, cx)) : cx}px`;
  const lift = unit.kind === "gauge" && U.has(t.id) ? 54 * CB.scale * u : 0;   // the Overdrive bar is taller (16px track, padlock line)
  // A caster taller than the screen (the Dragon's Gate's slab, user 12-10: "the Gate Crash bar is gone") has its head
  // off the top: the bar then rests just inside the top edge, still over the caster, instead of out of sight.
  const bottom = view.top + R.b.y + R.b.height - unit.h * px - CB.gap * u - lift;
  const tall = (unit.el.offsetHeight || 0) * CB.scale * u;
  unit.el.style.top = `${Math.max(bottom, view.top + CB.topPad + tall)}px`;
  unit.el.style.setProperty("--s", String(CB.scale * u));
  unit.el.style.zIndex = String(Math.round(R.feet / 20));

  if (!unit.exit && unit.kind !== "gauge") drawGlow(unit, now); else if (unit.glow) dropGlow(unit);

  if (!unit.cont) return;
  copyKeys(unit.cont, t.mesh, -Z_EPS); copyKeys(unit.front, t.mesh, Z_EPS);
  const g = (canvas.grid?.size || CB.grid) / CB.grid;
  const size = Math.max(1, (t.getSize().width / (CB.grid * g)) * Math.abs(t.document.texture?.scaleY ?? 1) / CB.bodyScale);
  if (unit.spr) {
    let sx = 1, sy = 1, al = CB.circleAlpha, m = unit.base;
    const inU = EASE_OUT(clamp01((now - unit.t0) / CB.circleInMs));
    sx = sy = lerp(0.55, 1, inU); al *= inU;
    if (unit.exit?.kind === "out") {
      const k = EASE(clamp01((now - unit.exit.t0) / CB.circleOutMs));
      sx = sy = lerp(1, 1.15, k); al = CB.circleAlpha * (1 - k);
    } else if (unit.exit?.kind === "fin") {
      const k = clamp01((now - unit.exit.t0) / CB.finMs), f = EASE(clamp01(k / 0.45)), g2 = EASE(clamp01((k - 0.45) / 0.55));
      sx = sy = k < 0.45 ? lerp(1, 1.12, f) : lerp(1.12, 1.35, g2);
      al = CB.circleAlpha * (1 - EASE(k));
      m = MUL(briM(k < 0.45 ? lerp(1, 2.6, f) : lerp(2.6, 1.4, g2)), unit.base);
    } else if (unit.exit?.kind === "brk") {
      const k = clamp01((now - unit.exit.t0) / CB.circleBreakMs);
      al = CB.circleAlpha * (1 - EASE(k));
      if (k < 0.2) { const e = EASE(k / 0.2); sx = sy = lerp(1, 1.1, e); m = MUL(briM(lerp(1, 3, e)), MUL(hueM(80 * e), unit.base)); }
      else if (k < 0.45) { const e = EASE((k - 0.2) / 0.25); sx = lerp(1.1, 0.96, e); sy = lerp(1.1, 0.9, e); }
      else { const e = EASE((k - 0.45) / 0.55); sx = lerp(0.96, 1.7, e); sy = lerp(0.9, 1.3, e); }
      if (k >= 0.2) m = k < 0.6 ? MUL(briM(3), MUL(hueM(80), unit.base)) : MUL(briM(0.6), MUL(GREY, unit.base));
    }
    const sp = unit.spr, tw = sp.texture?.orig?.width || 1, th = sp.texture?.orig?.height || 1;
    const w = CB.circleW * g * s * size;
    sp.width = w * sx; sp.height = w * (th / tw) * sy;
    sp.position.set(R.cx, R.feet - CB.circleFeet * g);
    sp.alpha = al;
    if (unit.filter) unit.filter.matrix = to20(m);
  }
  for (const r of [...unit.rings]) {
    const k = (now - r.t0) / CB.ringMs;
    if (k >= 1) { try { r.g.destroy(); } catch { /* */ } unit.rings.splice(unit.rings.indexOf(r), 1); continue; }
    const e = EASE_OUT(k), sc = lerp(0.3, 1.15, e), w = CB.ringW * g * s * size * sc / 2, h = w * CB.ringRatio;
    r.g.clear();
    for (const [lw, al] of [[23, 0.10], [15, 0.18], [9, 0.28]]) { r.g.lineStyle(lw * sc * g, 0xffd56a, al); r.g.drawEllipse(0, 0, w, h); }
    r.g.lineStyle(5 * sc * g, 0xffeeb0, 1); r.g.drawEllipse(0, 0, w, h);
    r.g.alpha = 1 - e;
    r.g.position.set(R.cx, R.feet - CB.circleFeet * g);
  }
  for (const q of unit.shards) {
    const k = clamp01((now - q.t0) / CB.shardMs), e = SHARD(k);
    q.sp.visible = k < 1;
    q.sp.width = 13 * g; q.sp.height = 22 * g;
    q.sp.position.set(R.cx + (q.dx * e + 6) * g, R.feet + (q.dy * e + 5) * g);
    q.sp.rotation = q.r * e; q.sp.alpha = 1 - e;
  }
}

function frame() {
  if (!U.size && !ghosts.size) { stopTicker(); hideTip(); return; }
  const now = performance.now();
  for (const unit of [...U.values(), ...ghosts]) {
    try { drawUnit(unit, now); } catch (e) { warn("[cast-bar] draw failed", e); dispose(unit); }
  }
  drawTip();
}
function ensureTicker() {
  if (_tick || !canvas?.app?.ticker) return;
  _tick = () => frame();
  canvas.app.ticker.add(_tick, null, PIXI.UPDATE_PRIORITY.LOW);
  window.addEventListener("pointermove", onMove, { passive: true });
}
function stopTicker() {
  if (!_tick) return;
  try { canvas.app.ticker.remove(_tick); } catch { /* gone */ }
  _tick = null;
  window.removeEventListener("pointermove", onMove);
}

// ── hover: the name and about how long (the bar never blocks a click) ───────

function onMove(e) { _mouse = e.target?.closest?.("#board, canvas, #hud, body > #interface") || e.target === document.body ? { x: e.clientX, y: e.clientY } : null; }
function hideTip() { if (_tip) { _tip.remove(); _tip = null; } }
function drawTip() {
  let hit = null;
  if (_mouse && !_hidden) {
    for (const unit of U.values()) {
      if (unit.el.style.opacity === "0") continue;
      for (const part of unit.el.querySelectorAll(".ic, .tr")) {
        const r = part.getBoundingClientRect();
        if (_mouse.x >= r.left && _mouse.x <= r.right && _mouse.y >= r.top && _mouse.y <= r.bottom) { hit = unit; break; }
      }
      if (hit) break;
    }
  }
  if (!hit) { hideTip(); return; }
  if (!_tip) { _tip = document.createElement("div"); _tip.className = "fu-cbtip"; _tip.append(document.createElement("span"), document.createElement("small")); ensureRoot().appendChild(_tip); }
  const name = hit.kind === "gauge" ? barLabel(hit.cast) : (hit.cast.skillName ?? "Cast");
  const left = hit.kind === "gauge" ? gaugeText(hit.cast) : turnsText(hit.cast.turnsLeft);
  if (_tip.firstChild.textContent !== name) _tip.firstChild.textContent = name;
  if (_tip.lastChild.textContent !== left) _tip.lastChild.textContent = left;
  const r = hit.el.getBoundingClientRect();
  _tip.style.left = `${r.left + r.width / 2}px`;
  _tip.style.top = `${r.top - 4}px`;
  _tip.style.zIndex = "9999";
}

// ── the Active Effect ───────────────────────────────────────────────────────

function actorOf(effect) {
  const p = effect?.parent;
  return p?.documentName === "Actor" ? p : null;
}
const inScope = (t) => !!t?.document?.flags?.[NS]?.directorSpawned;
const tokensOf = (actor) => {
  try { return (actor.getActiveTokens?.(true) ?? []).filter((t) => inScope(t)); } catch { return []; }
};
const muted = () => { try { return !!globalThis.FUCompanion?.api?.vfxSuppressed?.(); } catch { return false; } };
// One play per moment: two casts ending together must not double up.
const _lastCue = new Map();
function cue(url, vol, delay = 0) {
  if (muted()) return;
  const now = performance.now();
  if (now - (_lastCue.get(url) ?? -1e9) < 80) return;
  _lastCue.set(url, now);
  if (delay > 0) setTimeout(() => { if (!muted()) playSfx(url, vol); }, delay); else playSfx(url, vol);
}
const beginSound = () => cue(CB.sfx, CB.sfxVol);
function glowFill(unit) {
  const el = unit.el;
  el.classList.remove("in", "acc"); void el.offsetWidth; el.classList.add("acc");
  setTimeout(() => el.classList.remove("acc"), CB.fillMs);
}

function onGauge(effect, phase, change, options) {
  const actor = actorOf(effect), g = gaugeData(effect);
  if (!actor) return;
  for (const t of tokensOf(actor)) {
    let unit = U.get(keyOf(t.id, "gauge"));
    if (phase === "delete") { if (unit && unit.cast?.id === g?.id) end(unit, options?.fuGauge ?? "quiet"); continue; }
    if (!g) continue;
    if (g.firing) { if (unit) end(unit, "fired"); continue; }
    if (!unit) { unit = begin(t, g, { fresh: phase === "create" && !options?.fuRestore, kind: "gauge" }); if (phase === "create" && !options?.fuRestore) beginSound(); continue; }
    unit.cast = g;
    drawBar(unit, true);
  }
}

function onCreate(effect, options) {
  if (isGaugeEffect(effect)) return onGauge(effect, "create", null, options);
  if (!isCastEffect(effect)) return;
  const actor = actorOf(effect), cast = castOf(actor);
  if (!actor || !cast || cast.firing) return;
  const fresh = !options?.fuRestore;                  // a rewind puts it back as it was (keepId is on every create: csb-derivation-perf)
  const toks = tokensOf(actor);
  for (const t of toks) begin(t, cast, { fresh });
  if (toks.length && fresh) beginSound();
}
function onUpdate(effect, change) {
  if (isGaugeEffect(effect)) return onGauge(effect, "update", change);
  if (!isCastEffect(effect)) return;
  const actor = actorOf(effect), cast = castOf(actor);
  if (!actor || !cast) return;
  const ch = change?.flags?.[NS]?.cast ?? {};
  let accelerated = false;
  for (const t of tokensOf(actor)) {
    let unit = U.get(t.id);
    if (cast.firing) { if (unit) end(unit, "fired"); continue; }
    if (!unit) unit = begin(t, cast);
    const prev = unit.cast;
    unit.cast = cast;
    drawBar(unit, true);
    if ("boost" in ch && Number(cast.boost) > Number(prev?.boost ?? 0)) { accelerated = true; glowFill(unit); }
    if ("endured" in ch && Number(cast.endured) > Number(prev?.endured ?? 0)) endure(unit);
  }
  if (accelerated) beginSound();
}
function onDelete(effect, options) {
  if (isGaugeEffect(effect)) return onGauge(effect, "delete", null, options);
  if (!isCastEffect(effect)) return;
  const actor = actorOf(effect);
  if (!actor) return;
  for (const t of tokensOf(actor)) { const unit = U.get(t.id); if (unit) end(unit, options?.fuCast ?? "quiet"); }
}

function rescan() {
  for (const unit of [...U.values(), ...ghosts]) dispose(unit);
  for (const t of canvas?.tokens?.placeables ?? []) {
    if (!inScope(t) || !t.actor) continue;
    const cast = castOf(t.actor);
    if (cast && !cast.firing) begin(t, cast);
    beginGauges(t);
  }
}
function beginGauges(t) {
  for (const ae of gaugeEffectsOf(t.actor)) {
    const g = gaugeData(ae);
    if (g && !g.firing && !U.has(keyOf(t.id, "gauge"))) begin(t, g, { kind: "gauge" });
  }
}

/** Every client, from director-boot's ready hook. */
/**
 * The client-px top of the Cast / gauge bars shown over a token, or null when none is up. Overhead markers
 * (the Lightning Rod cursor) dock above it instead of on the sprite's top edge.
 */
export function barTopOf(tokenId) {
  let top = null;
  for (const kind of ["cast", "gauge"]) {
    const unit = U.get(keyOf(tokenId, kind));
    if (!unit?.el || unit.exit || unit.el.style.opacity === "0") continue;
    const r = unit.el.getBoundingClientRect();
    if (r.height > 0 && (top === null || r.top < top)) top = r.top;
  }
  return top;
}

export function initCastBar() {
  if (_on) return;
  _on = true;
  const safe = (fn, name) => (...a) => { try { fn(...a); } catch (e) { warn(`[cast-bar] ${name} threw`, e); } };
  Hooks.on("createActiveEffect", safe(onCreate, "create"));
  Hooks.on("updateActiveEffect", safe(onUpdate, "update"));
  Hooks.on("deleteActiveEffect", safe(onDelete, "delete"));
  Hooks.on("deleteToken", safe((doc) => { for (const k of [doc?.id, keyOf(doc?.id, "gauge")]) { const u = U.get(k); if (u) dispose(u); } }, "deleteToken"));
  Hooks.on("drawToken", safe((t) => {
    if (!inScope(t) || !t.actor) return;
    beginGauges(t);
    if (U.has(t.id)) return;
    const cast = castOf(t.actor);
    if (cast && !cast.firing) begin(t, cast);
  }, "drawToken"));
  Hooks.on("canvasTearDown", safe(() => { for (const u of [...U.values(), ...ghosts]) dispose(u); stopTicker(); hideTip(); }, "tearDown"));
  Hooks.on("canvasReady", () => setTimeout(safe(rescan, "rescan"), 250));
  Hooks.on(DRAWN_HOOK, () => { if (U.size || ghosts.size) frame(); });
  Hooks.on("fuBattleMarksHidden", (hidden) => { _hidden = !!hidden; _root?.classList.toggle("is-hidden", _hidden); });
  if (canvas?.ready) safe(rescan, "rescan")();
  setTimeout(() => preloadSfx([CB.sfx, CB.finSfx, CB.brkSfx]).catch(() => {}), 4000);
  globalThis.FUCompanion = globalThis.FUCompanion || {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
  globalThis.FUCompanion.api.castBar = { rescan, units: () => [...U.values()].map((u) => ({ id: u.token.id, kind: u.kind, cast: u.cast, circle: !!u.spr, cls: u.el.className, s: u.s })), ghosts: () => ghosts.size };
  log("[cast-bar] installed");
}
