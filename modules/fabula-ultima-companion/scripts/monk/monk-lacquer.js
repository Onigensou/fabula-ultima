/**
 * Monk — the lacquer + gold theme (Fatal Frame style) for the bead TRACKER surfaces: the battle Bead panel (Clarity look)
 * and the Party Menu Monk page. Approved mockup class-design/dark-low-classes/orbit/hud.src.html, review mk-hud-r2 (user 12-22:
 * look B "Lacquer + gold", the game's own bead string recoloured gold, beads 1.3x, beads drop 16px while no pair shows).
 * The plate chip (monk-gauge.js) keeps the game's generic look on purpose (user 12-22): nothing here touches .fu-mkg.
 * Ported from the mockup: one constants block (LAC), the ink swoosh SVG, the kikko hex pattern, the CSS (scoped .fu-mklac).
 */
import { ICON } from "./monk-panel-shared.js";

/** the mockup's constants (look B), in one place */
export const LAC = {
  bg1: "#2a0c0a", bg2: "#120504", rim: "#c9a25a", rim2: "#f3d792", gold: "#f1cf7e", txt: "#f3e8d6", mut: "#b8a088", sel: "#ffcf7a", selbg: "#b06a12", empty: "#9c7a48",
  ink: "rgba(170,34,26,.62)", kikko: "rgba(230,190,110,.13)",
  cord: "#d9b46a", tassel: "#f1cf7e", emptyRim: "rgba(217,180,106,.55)", emptyBg: "rgba(0,0,0,.35)",
  serif: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, "Times New Roman", serif',
  ui: 'system-ui, "Segoe UI", sans-serif',
  // bead string sizes per surface (approved r2: 1.3x of r1)
  panelString: { w: 390, size: 40, sag: 18 }, pageString: { w: 340, size: 34, sag: 16 },
  noPairDrop: 16,           // px the beads sit lower while no Resolve pair bracket shows (r2b)
  orbit: { lapMs: 4200, rx: 150, ry: 34, bob: 4, bobMs: 620, depth: 0.16, backAlpha: 0.75 },   // the Party Menu sprite ring
  // the spend panel (Spirit Shot / Soul Renewal / Spiritual Fortress), approved mockup orbit/spend.src.html r4 (user 12-22)
  spend: { w: 620, string: { w: 390, size: 40, sag: 18 }, drop: 16, stringMinH: 108, lift: 26, pickScale: 1.08, riseMs: 340, fallMs: 300, animMs: 400,
    pickMs: 1100, idleMs: 2800, dimOpacity: 0.6, dimSat: 0.75, swoosh: [360, 92], skic: 34,
    dmg: "#ff8a6a", hp: "#8fe08a", mp: "#8fc6ff", shield: "#ffd27a", fire: "#ff9a5c", note: "#ffcf7a",
    sfxBase: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/", sfxVol: 0.3 },
};

const svgUrl = (s) => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;
/** the kikko (tortoise-shell hex) lattice, drawn in code (mockup kikko()) */
function kikko(col) {
  const r = 22, w = r * 3, h = r * Math.sqrt(3);
  const hex = (cx, cy) => { let d = ""; for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i; d += (i ? "L" : "M") + (cx + r * 0.92 * Math.cos(a)).toFixed(1) + "," + (cy + r * 0.92 * Math.sin(a)).toFixed(1); } return d + "Z"; };
  const d = hex(r, h / 2) + hex(r * 2.5, 0) + hex(r * 2.5, h) + hex(-r * 0.5, 0) + hex(-r * 0.5, h);
  return svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h.toFixed(1)}'><path d='${d}' fill='none' stroke='${col}' stroke-width='1'/><path d='${d}' fill='none' stroke='${col}' stroke-width='.5' transform='scale(.86) translate(${(w * 0.08).toFixed(1)},${(h * 0.08).toFixed(1)})' opacity='.6'/></svg>`);
}
let SWID = 0;
/** the brush-ink swoosh behind a title (mockup swoosh()) */
export function swoosh(w, h, col = LAC.ink, op = 0.9, cls = "mkl-swoosh") {
  const id = `mklink${SWID++}`;
  return `<svg class="${cls}" viewBox="0 0 330 92" preserveAspectRatio="none" style="width:${w}px;height:${h}px" aria-hidden="true"><defs><filter id="${id}" x="-10%" y="-30%" width="120%" height="160%"><feTurbulence type="fractalNoise" baseFrequency=".035 .4" numOctaves="3" seed="7"/><feDisplacementMap in="SourceGraphic" scale="11"/><feGaussianBlur stdDeviation=".5"/></filter></defs>`
    + `<path filter="url(#${id})" fill="${col}" opacity="${op}" d="M6,58 C40,30 120,18 210,22 C262,24 300,30 326,40 C300,44 262,46 214,50 C150,56 70,66 18,78 C8,80 2,70 6,58 Z"/>`
    + `<path filter="url(#${id})" fill="${col}" opacity="${op * 0.55}" d="M40,70 C110,58 200,56 300,58 C250,64 160,70 70,80 Z"/></svg>`;
}
/** the red-gold seal (魂珠, "soul beads") */
export const seal = (style = "") => `<span class="mkl-seal"${style ? ` style="${style}"` : ""}>魂珠</span>`;
/** the themed head: swoosh + italic gold title (+ small caps sub) + seal */
export const head = (title, sub = "", extra = "", { withSeal = true } = {}) => `<div class="mkl-hd">${swoosh(330, 92)}<span class="mkl-ttl">${title}${sub ? `<small>${sub}</small>` : ""}</span>${withSeal ? seal() : ""}${extra}</div>`;

/** the spend card (mockup spend.src.html r4), scoped to the panel root so it beats the panel's own #fu-monk-root resets */
function spendCss() {
  const S = LAC.spend, P = "#fu-monk-root .fu-mklac.mkp", B = `${P} .fu-mkb .mk-bead`;
  return `
${P} { width: ${S.w}px; transform-origin: 50% 100%; }
#fu-monk-root.jelly .fu-mklac.mkp { animation: mkRise .45s cubic-bezier(.3,1.4,.5,1) both; }
${P} .mkl-hd img.mkp-skic { position: relative; width: ${S.skic}px; height: ${S.skic}px; border-radius: 4px; margin-right: 10px; box-shadow: 0 0 0 1px var(--rim), 0 2px 6px #000a; }
${P} .mkp-sub { padding-top: 0; color: var(--mut); font-size: 13.5px; }
${P} .mkp-ask { display: flex; gap: 10px; align-items: center; margin: 0 18px 4px; padding: 7px 10px; border: 1px solid #c8402c99; background: linear-gradient(90deg, #5a0f0a99, #0000); font-size: 14px; }
${P} .mkp-ask img { width: 24px; height: 24px; }
${P} .mkp-sum { margin: 2px 18px 0; border: 1px solid color-mix(in srgb, var(--rim) 55%, transparent); background: #0006; }
${P} .mkp-sline { display: grid; grid-template-columns: 30px minmax(0, 1fr) 150px auto; gap: 10px; align-items: center; padding: 6px 10px; border-bottom: 1px solid #ffffff12; font-size: 14.5px; min-height: 52px; box-sizing: border-box; font-variant-numeric: tabular-nums; }
/* static while beads are picked (user 12-22): fixed result column, two-line height, numbers in tabular figures */
${P} .mkp-sline .who { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${P} .mkp-sline img.f { width: 30px; height: 30px; border-radius: 50%; object-fit: cover; object-position: 50% 18%; border: 1.5px solid var(--rim2); background: #222; }
${P} .mkp-sline .who b { font-weight: 600; } ${P} .mkp-sline .who small { color: var(--mut); margin-left: 6px; }
${P} .mkp-sline .res { font-weight: 700; text-align: right; min-height: 38px; display: flex; flex-direction: column; justify-content: center; white-space: nowrap; } ${P} .mkp-sline .res small { display: block; font-weight: 600; color: var(--mut); font-size: 12px; }
${P} .mkp-sline.zero { opacity: .55; }
${P} .k-dmg { color: ${S.dmg}; } ${P} .k-hp { color: ${S.hp}; } ${P} .k-mp { color: ${S.mp}; } ${P} .k-shield { color: ${S.shield}; }
${P} .mkp-ctl { display: inline-flex; gap: 4px; align-items: center; }
${P} .mkp-ctl button { min-width: 26px; height: 26px; border-radius: 3px; border: 1px solid color-mix(in srgb, var(--rim) 70%, transparent); background: linear-gradient(#ffffff14, #0004); color: var(--txt); font: 700 13px var(--ui); cursor: pointer; padding: 0 6px; box-shadow: none; }
${P} .mkp-ctl button:disabled { opacity: .35; cursor: default; }
${P} .mkp-ctl .tog { display: inline-flex; border: 1px solid color-mix(in srgb, var(--rim) 70%, transparent); border-radius: 3px; overflow: hidden; margin-left: 4px; }
${P} .mkp-ctl .tog button { border: 0; border-radius: 0; min-width: 34px; }
${P} .mkp-ctl .tog button[aria-pressed="true"].hp { background: #2f6a2a; color: #fff; box-shadow: inset 0 0 8px #8fe08a88; }
${P} .mkp-ctl .tog button[aria-pressed="true"].mp { background: #24509e; color: #fff; box-shadow: inset 0 0 8px #8fc6ff88; }
${P} .mkp-ctl .n { min-width: 18px; text-align: center; font-weight: 700; color: var(--gold); }
${P} .mkp-stot { display: flex; justify-content: space-between; gap: 10px; white-space: nowrap; font-variant-numeric: tabular-nums; padding: 7px 10px; font: 600 14px var(--ui); background: linear-gradient(90deg, color-mix(in srgb, var(--selbg) 35%, transparent), transparent); }
${P} .mkp-stot b { color: var(--gold); }
${P} .mkp-string { display: flex; gap: 12px; align-items: center; justify-content: center; padding: 12px 14px 10px; border: 1px solid color-mix(in srgb, var(--rim) 45%, transparent); border-radius: 2px; background: radial-gradient(ellipse at 50% 60%, #ffcf7a10, #0006 70%); min-height: ${S.stringMinH}px; box-sizing: border-box; }
${P} .mkp-string .fu-mkb { margin: 0; transform: translateY(${S.drop}px); }
${B}.c, ${B}.r { cursor: pointer; }
${B}.picked { opacity: 1; transform: translateY(-${S.lift}px) scale(${S.pickScale}); filter: brightness(1.2) saturate(1.1); z-index: 3;
  box-shadow: 0 0 0 3px #fff6dc, 0 0 0 6px rgba(241,160,60,.85), 0 0 22px 6px rgba(255,190,90,.75) !important; animation: fuMkpPick ${S.pickMs}ms ease-in-out infinite; }
@keyframes fuMkpPick { 50% { box-shadow: 0 0 0 3px #fff6dc, 0 0 0 7px rgba(241,160,60,.6), 0 0 30px 10px rgba(255,190,90,.9); } }
${P} .fu-mkb .mk-badge { position: absolute; right: -9px; top: -9px; min-width: 20px; height: 20px; padding: 0 4px; border-radius: 10px; background: linear-gradient(#c3342a, #7a1510); color: #fff3d6; font: 800 12px/20px var(--ui); text-align: center; box-shadow: 0 0 0 1.5px #f1cf7e; box-sizing: border-box; }
${P} .mkp-string.has-picks .fu-mkb .mk-bead.c:not(.picked), ${P} .mkp-string.has-picks .fu-mkb .mk-bead.r:not(.picked) { opacity: ${S.dimOpacity}; filter: saturate(${S.dimSat}); }
${B}.c:not(.picked) { animation: fuMkBreath 4.8s ease-in-out infinite, fuMkpIdleC ${S.idleMs}ms ease-in-out infinite; }
${B}.r:not(.picked) { animation: fuMkBreath 4.8s ease-in-out infinite, fuMkpIdleR ${S.idleMs}ms ease-in-out infinite; }
@keyframes fuMkpIdleC { 0%, 100% { box-shadow: 0 0 0 1px rgba(110,74,20,.55), 0 0 0 2px rgba(255,226,150,.22), 0 0 9px rgba(255,214,120,.45); } 50% { box-shadow: 0 0 0 1px rgba(110,74,20,.55), 0 0 0 3px rgba(255,226,150,.75), 0 0 17px rgba(255,214,120,.8); } }
@keyframes fuMkpIdleR { 0%, 100% { box-shadow: 0 0 0 1px rgba(20,50,110,.55), 0 0 0 2px rgba(170,215,255,.25), 0 0 11px rgba(110,170,255,.6); } 50% { box-shadow: 0 0 0 1px rgba(20,50,110,.55), 0 0 0 3px rgba(190,228,255,.8), 0 0 20px rgba(110,170,255,.95); } }
${B}.r:not(.picked):nth-child(odd), ${B}.c:not(.picked):nth-child(odd) { animation-delay: 0s, -1.4s; }
${B}.picked.rise { animation: fuMkpRise ${S.riseMs}ms cubic-bezier(.3,1.45,.55,1) both, fuMkpPick ${S.pickMs}ms ease-in-out ${S.riseMs}ms infinite; }
@keyframes fuMkpRise { from { transform: translateY(0) scale(1); } to { transform: translateY(-${S.lift}px) scale(${S.pickScale}); } }
${B}.c.fall:not(.picked) { animation: fuMkpFall ${S.fallMs}ms cubic-bezier(.4,0,.6,1) both, fuMkpIdleC ${S.idleMs}ms ease-in-out ${S.fallMs}ms infinite; }
${B}.r.fall:not(.picked) { animation: fuMkpFall ${S.fallMs}ms cubic-bezier(.4,0,.6,1) both, fuMkpIdleR ${S.idleMs}ms ease-in-out ${S.fallMs}ms infinite; }
@keyframes fuMkpFall { from { transform: translateY(-${S.lift}px) scale(${S.pickScale}); } to { transform: translateY(0) scale(1); } }
${B}:not(.e):not(.lifted):not(.picked):not(.fall):hover { transform: translateY(-3px) scale(1.06); }
${B}:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { ${B}.rise, ${B}.fall { animation: none; } }
${P} .mkp-note { align-self: center; margin-left: 8px; font-size: 12.5px; color: var(--mut); width: 120px; flex: none; line-height: 1.3; } ${P} .mkp-note b { color: ${S.note}; }
${P} .mkp-foot { display: flex; align-items: center; gap: 10px; padding: 8px 18px 14px; }
${P} .mkp-after { color: var(--mut); font-size: 13.5px; } ${P} .mkp-after b { color: var(--txt); } ${P} .mkp-after b.cr { color: #f6d88e; } ${P} .mkp-after b.rs { color: #9fd2ff; }
${P} .mkp-btns { margin-left: auto; display: flex; gap: 8px; }
${P} .mkp-btn { min-height: 40px; padding: 0 18px; font-variant-numeric: tabular-nums; border: 1px solid var(--rim); background: linear-gradient(180deg, #ffffff10, #0000 40%, #0005); color: var(--txt); font: 600 15px var(--ui); cursor: pointer; border-radius: 2px; box-shadow: none; }
${P} .mkp-btn.go { min-width: 168px; border-color: var(--sel); background: linear-gradient(90deg, color-mix(in srgb, var(--selbg) 70%, transparent), color-mix(in srgb, var(--selbg) 25%, transparent)); box-shadow: 0 0 14px color-mix(in srgb, var(--sel) 45%, transparent); color: #fff; }
${P} .mkp-btn:disabled { opacity: .4; cursor: default; box-shadow: none; }
${P} .mkp-watch { margin-left: auto; color: var(--mut); font-size: 13px; }
`;
}

const CSS = `
.fu-mklac { --mk-cord: ${LAC.cord}; --mk-tassel: ${LAC.tassel}; --mk-empty: ${LAC.emptyRim}; --mk-emptybg: ${LAC.emptyBg};
  --bg1: ${LAC.bg1}; --bg2: ${LAC.bg2}; --rim: ${LAC.rim}; --rim2: ${LAC.rim2}; --gold: ${LAC.gold}; --txt: ${LAC.txt}; --mut: ${LAC.mut}; --sel: ${LAC.sel}; --selbg: ${LAC.selbg};
  --serif: ${LAC.serif}; --ui: ${LAC.ui}; --pat: ${kikko(LAC.kikko)};
  position: relative; box-sizing: border-box; color: var(--txt); font: 15px/1.45 var(--ui); background: linear-gradient(160deg, var(--bg1), var(--bg2)); border: 1px solid var(--rim);
  box-shadow: 0 0 0 4px var(--bg2), 0 0 0 5px color-mix(in srgb, var(--rim) 55%, transparent), 0 14px 40px #000b; border-radius: 3px; text-align: left; }
.fu-mklac::before { content: ""; position: absolute; inset: 0; background: var(--pat); opacity: .55; pointer-events: none; }
.fu-mklac > * { position: relative; }
.fu-mklac .mkl-hd { position: relative; height: 62px; display: flex; align-items: center; padding: 0 18px 0 24px; }
.fu-mklac .mkl-swoosh { position: absolute; left: -6px; top: -14px; pointer-events: none; }
.fu-mklac .mkl-ttl { position: relative; font: italic 600 30px var(--serif); color: var(--gold); text-shadow: 0 1px 0 #000, 0 0 14px color-mix(in srgb, var(--gold) 35%, transparent); letter-spacing: .01em; }
.fu-mklac .mkl-ttl small { font: 600 12px var(--ui); font-style: normal; letter-spacing: .14em; text-transform: uppercase; color: var(--mut); margin-left: 12px; text-shadow: none; }
.fu-mklac .mkl-seal { margin-left: auto; width: 36px; height: 36px; border-radius: 4px; background: #e2b45a; color: #3a0f0c; font: 700 15px/1 "Yu Mincho", "MS Mincho", serif; display: grid; place-items: center; transform: rotate(-4deg); box-shadow: inset 0 0 0 2px #f8e9d055, 0 2px 6px #0008; writing-mode: vertical-rl; letter-spacing: -1px; flex: none; }
.fu-mklac .mkl-x { margin-left: 10px; flex: none; width: 28px; height: 28px; border-radius: 3px; border: 1px solid color-mix(in srgb, var(--rim) 60%, transparent); cursor: pointer; font: 700 16px/1 var(--ui); color: var(--gold); background: #0006; }
.fu-mklac .mkl-x:hover { border-color: var(--rim2); color: #fff; }
.fu-mklac .mkl-rule { height: 1px; margin: 0 16px; background: linear-gradient(90deg, transparent, var(--rim), transparent); opacity: .8; }
.fu-mklac .mkl-sec { padding: 10px 18px; }
.fu-mklac .mkl-lbl { font: 600 11.5px var(--ui); letter-spacing: .14em; text-transform: uppercase; color: var(--mut); margin-bottom: 6px; display: flex; gap: 8px; align-items: baseline; }
.fu-mklac .mkl-lbl b { color: var(--gold); letter-spacing: .04em; font-size: 12px; }
.fu-mklac .mkl-foldh { width: 100%; background: none; border: 0; padding: 2px 0; margin-bottom: 0; cursor: pointer; text-align: left; align-items: center; pointer-events: auto; }
.fu-mklac .mkl-foldh:hover { color: var(--txt); } .fu-mklac .mkl-foldh:focus-visible { outline: 1px solid var(--gold); }
.fu-mklac .mkl-foldic { width: 22px; height: 22px; border-radius: 4px; image-rendering: pixelated; box-shadow: 0 0 0 1px var(--rim2); align-self: center; }
.fu-mklac .mkl-foldt { font: 600 13.5px var(--ui); letter-spacing: .08em; color: var(--txt); }
/* the rows slide open/closed (grid 0fr → 1fr) instead of snapping */
.fu-mklac .mkl-foldb { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .28s ease, opacity .22s ease, margin-top .28s ease; margin-top: 0; }
.fu-mklac .mkl-fold.open .mkl-foldb { grid-template-rows: 1fr; opacity: 1; margin-top: 6px; }
.fu-mklac .mkl-foldi { overflow: hidden; min-height: 0; }
.fu-mklac .mkl-minis { transition: opacity .2s ease; }
.fu-mklac .mkl-fold.open .mkl-minis { opacity: 0; pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .fu-mklac .mkl-foldb, .fu-mklac .mkl-chev { transition: none; } }
.fu-mklac .mkl-chev { font-style: normal; color: var(--gold); display: inline-block; transition: transform .2s ease; width: 10px; }
.fu-mklac .mkl-fold.open .mkl-chev { transform: rotate(90deg); }
.fu-mklac .mkl-minis { margin-left: auto; display: inline-flex; gap: 4px; }
.fu-mklac .mkl-mini { width: 20px; height: 20px; border-radius: 4px; image-rendering: pixelated; box-shadow: 0 0 0 1px var(--rim2); }
.fu-mklac .mkl-mini.sh { box-shadow: 0 0 0 1px var(--rim2), 0 0 0 3px rgba(241,207,126,.35); }
.fu-mklac .mkl-string { display: flex; gap: 12px; align-items: center; padding: 8px 14px; border: 1px solid color-mix(in srgb, var(--rim) 45%, transparent); background: #0005; border-radius: 2px; }
.fu-mklac .mkl-string .fu-mkb { margin: -4px 0 -6px; }
.fu-mklac .mkl-string .fu-mkb > * { transition: transform .3s ease; }
.fu-mklac .mkl-string.nopair .fu-mkb > * { transform: translateY(var(--mk-drop, 0px)); }
.fu-mklac .mkl-cnt { margin-left: auto; font: 600 13px var(--ui); color: var(--mut); }
.fu-mklac .mkl-cnt b.c { color: #f6d88e; } .fu-mklac .mkl-cnt b.r { color: #9fd2ff; }
.fu-mklac .mkl-barx { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 5px 12px; margin: 6px 0; border: 1px solid color-mix(in srgb, var(--rim) 60%, transparent); background: linear-gradient(180deg, #ffffff0c, #0000 40%, #0004); border-radius: 2px; position: relative; box-sizing: border-box; }
.fu-mklac .mkl-barx::before { content: ""; position: absolute; inset: 2px; border: 1px solid #ffffff10; pointer-events: none; }
.fu-mklac .mkl-barx img.ic { width: 26px; height: 26px; border-radius: 3px; border: 0; flex: none; }
.fu-mklac .mkl-barx .t { display: flex; flex-direction: column; line-height: 1.2; min-width: 0; }
.fu-mklac .mkl-barx .t b { font-weight: 600; }
.fu-mklac .mkl-barx .t small { color: var(--mut); font-size: 13px; }
.fu-mklac .mkl-barx.on { border-color: var(--sel); background: linear-gradient(90deg, color-mix(in srgb, var(--selbg) 55%, transparent), color-mix(in srgb, var(--selbg) 12%, transparent)); box-shadow: 0 0 14px color-mix(in srgb, var(--sel) 40%, transparent), inset 0 0 12px color-mix(in srgb, var(--sel) 20%, transparent); }
.fu-mklac .mkl-barx.on .t b { color: #fff; text-shadow: 0 0 8px var(--sel); }
.fu-mklac .mkl-barx.dim { opacity: .55; border-style: dashed; }
.fu-mklac .mkl-barx.hov, .fu-mklac .mkl-barx:hover { outline: 1px solid var(--rim2); }
.fu-mklac .mkl-share { margin-left: auto; display: flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--mut); }
.fu-mklac .mkl-share small { font: 600 10.5px var(--ui); letter-spacing: .12em; text-transform: uppercase; margin-right: 3px; }
.fu-mklac .mkl-share img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; object-position: 50% 18%; border: 1.5px solid var(--rim2); background: #222; }
.fu-mklac .mkl-duo { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.fu-mklac .mkl-duo .mkl-barx { margin: 0; }
.fu-mklac .mkl-desc { margin: 4px 14px 14px; min-height: 64px; padding: 10px 14px; border: 1px solid var(--rim); outline: 1px solid color-mix(in srgb, var(--rim) 35%, transparent); outline-offset: 3px; background: #000a; color: var(--txt); font-size: 14px; box-sizing: border-box; }
.fu-mklac .mkl-desc b { color: var(--gold); }
.fu-mklac .mkl-pill { font: 600 11px var(--ui); padding: 1px 7px; border-radius: 99px; border: 1px solid currentColor; }
.fu-mklac .mkl-nocl { color: var(--mut); font-size: 13px; }
.fu-mklac .mp { color: #8fc6ff; } .fu-mklac .cr { color: #f6d88e; } .fu-mklac .rs { color: #9fd2ff; }
/* the game's bead string, recoloured gold inside the theme (shapes untouched: monk-panel-shared.js stringHTML) */
.fu-mklac .fu-mkb .mk-cord { filter: drop-shadow(0 0 2px rgba(241,207,126,.45)); }
.fu-mklac .fu-mkb .mk-guru { background: radial-gradient(circle at 35% 30%, #fff1c4, #d9a84a 55%, #7a5418 100%); box-shadow: 0 0 0 1px rgba(60,20,8,.6), 0 0 6px rgba(241,207,126,.6); }
.fu-mklac .fu-mkb .mk-bead.r { box-shadow: 0 0 0 1px rgba(20,50,110,.55), 0 0 12px rgba(110,170,255,.8), 0 0 24px rgba(79,149,232,.45); }
.fu-mklac .fu-mkb:not(.mini) .mk-bead.r::after { content: ""; position: absolute; inset: -4px; border-radius: 50%; border: 1px solid rgba(159,210,255,.6); animation: fuMklHalo 2.6s ease-in-out infinite; }
@keyframes fuMklHalo { 50% { transform: scale(1.14); opacity: .4; } }
.fu-mklac .fu-mkb .mk-pair.spare { border-color: rgba(217,180,106,.45); } .fu-mklac .fu-mkb .mk-pair.spare b { background: #8a7550; }
/* the Party Menu Monk page: the mockup's 1920x1080 status screen (absolute layout), scaled to the window, over the menu chrome */
.fu-mklac.mkl-page { position: fixed; inset: 0; z-index: 5; border: 0; box-shadow: none; border-radius: 0; overflow: hidden; background: radial-gradient(ellipse at 50% 55%, var(--bg1), var(--bg2) 70%); }
.fu-mklac.mkl-page::before { opacity: .6; }
.fu-mklac .mkl-stage { position: absolute; left: 50%; top: 50%; width: 1920px; height: 1080px; transform: translate(-50%, -50%) scale(var(--k, 1)); transform-origin: 50% 50%; }
.fu-mklac .mkl-stage > * { position: absolute; }
.fu-mklac .mkl-wash { right: -80px; top: 120px; width: 900px; height: 760px; opacity: .55; pointer-events: none; }
.fu-mklac .mkl-party { left: 40px; right: 40px; top: 26px; height: 96px; display: flex; gap: 14px; align-items: center; }
.fu-mklac .mkl-party .mkl-ttl { font-size: 38px; margin-right: 26px; }
.fu-mklac .mkl-pfs { display: flex; gap: 14px; }
.fu-mklac .mkl-pf { width: 76px; height: 76px; border-radius: 3px; overflow: hidden; border: 1.5px solid color-mix(in srgb, var(--rim) 60%, transparent); opacity: .55; filter: grayscale(.5); cursor: pointer; box-sizing: border-box; }
.fu-mklac .mkl-pf.sel { opacity: 1; filter: none; border-color: var(--sel); box-shadow: 0 0 16px color-mix(in srgb, var(--sel) 55%, transparent); }
.fu-mklac .mkl-pf:hover { opacity: .85; filter: none; }
.fu-mklac .mkl-pf img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 16%; border: 0; display: block; }
.fu-mklac .mkl-crumb { margin-left: auto; font: 600 13px var(--ui); letter-spacing: .14em; text-transform: uppercase; color: var(--mut); }
.fu-mklac .mkl-party .mkl-seal { margin-left: 18px; }
.fu-mklac .mkl-menu { left: 40px; top: 160px; width: 360px; }
.fu-mklac .mkl-menu .mkl-barx { min-height: 58px; font: 600 18px var(--ui); cursor: pointer; padding-left: 18px; color: var(--txt); width: 100%; text-align: left; }
.fu-mklac .mkl-menu .mkl-barx img.ic { width: 34px; height: 34px; }
.fu-mklac .mkl-hero { left: 430px; top: 190px; width: 420px; height: 560px; display: grid; place-items: center; }
.fu-mklac .mkl-hero .mkl-spr { border: 0; width: 300px; position: relative; z-index: 2; filter: drop-shadow(0 10px 18px #000c); }
.fu-mklac .mkl-hero canvas.mkl-spr { height: auto; }
.fu-mklac .mkl-hero .mkl-floor { position: absolute; bottom: 64px; width: 300px; height: 64px; border-radius: 50%; background: radial-gradient(ellipse, color-mix(in srgb, var(--sel) 30%, transparent), transparent 70%); }
.fu-mklac .mkl-hero .mkl-orb { position: absolute; left: 50%; top: 52%; width: 0; height: 0; z-index: 3; } .fu-mklac .mkl-hero .mkl-orb.back { z-index: 1; }
.fu-mklac .mkl-hero .mkl-ob { position: absolute; left: -11px; top: -11px; }
.fu-mklac .mkl-stat { left: 430px; bottom: 210px; width: 420px; text-align: center; font: italic 600 24px var(--serif); color: var(--gold); }
.fu-mklac .mkl-stat small { display: block; font: 600 12px var(--ui); letter-spacing: .14em; text-transform: uppercase; color: var(--mut); margin-top: 4px; font-style: normal; }
.fu-mklac .mkl-dot { display: inline-block; width: 22px; height: 22px; border-radius: 50%; position: relative; }
.fu-mklac .mkl-dot.c { background: radial-gradient(circle at 34% 28%, #fffef6, #e2b85a 70%, #a77a26); box-shadow: 0 0 8px #ffd98a88; }
.fu-mklac .mkl-dot.r { background: radial-gradient(circle at 34% 28%, #f4fbff, #4f95e8 70%, #24509e); box-shadow: 0 0 10px #7dc3ffcc, 0 0 22px #4f95e866; }
.fu-mklac .mkl-dot.r::after { content: ""; position: absolute; inset: -5px; border-radius: 50%; border: 1px solid #9fd2ff88; animation: fuMklHalo 2.6s ease-in-out infinite; }
.fu-mklac .mkl-stage > .mkl-panel { right: 40px; top: 150px; width: 980px; height: 680px; overflow: hidden; font-size: 17px; }
.fu-mklac .mkl-panel .mkl-sec { padding: 12px 26px; }
.fu-mklac .mkl-panel .mkl-barx .t b { font-size: 17px; } .fu-mklac .mkl-panel .mkl-barx .t small { font-size: 14px; } .fu-mklac .mkl-panel .mkl-barx img.ic { width: 34px; height: 34px; }
.fu-mklac .mkl-panel p { margin: 6px 0; }
.fu-mklac .mkl-panel ol { margin: 4px 0; padding-left: 22px; } .fu-mklac .mkl-panel li { margin: 5px 0; }
.fu-mklac .mkl-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.fu-mklac .mkl-stage > .mkl-desc { left: 40px; right: 40px; bottom: 34px; margin: 0; min-height: 110px; font-size: 17px; padding: 16px 22px; }
@media (prefers-reduced-motion: reduce) { .fu-mklac *, .fu-mklac *::after { animation: none !important; transition: none !important; } }
${spendCss()}`;
export function ensureLacCss() {
  if (typeof document === "undefined") return;
  let el = document.getElementById("fu-monk-lacquer-css");
  if (!el) { el = document.createElement("style"); el.id = "fu-monk-lacquer-css"; document.head.appendChild(el); }
  if (el.textContent !== CSS) el.textContent = CSS;
}

/** spin the Party Menu sprite ring: far-side beads go to the back layer (behind the sprite). Stops when the page is gone. */
export function spinOrbit(scope) {
  const f = scope?.querySelector?.(".mkl-orb.front"), b = scope?.querySelector?.(".mkl-orb.back");
  if (!f || !b || f.__mklSpin) return;
  f.__mklSpin = true;
  const O = LAC.orbit;
  const step = (t) => {
    if (!f.isConnected) return;
    for (const o of scope.querySelectorAll(".mkl-ob")) {
      const a = t / O.lapMs * Math.PI * 2 + (+o.dataset.j / +o.dataset.n) * Math.PI * 2, z = Math.sin(a);
      o.style.transform = `translate(${(Math.cos(a) * O.rx).toFixed(1)}px, ${(z * O.ry + Math.sin(t / O.bobMs + +o.dataset.j) * O.bob).toFixed(1)}px) scale(${(1 + z * O.depth).toFixed(3)})`;
      o.style.opacity = z < 0 ? O.backAlpha : 1;
      const want = z < 0 ? b : f; if (o.parentElement !== want) want.appendChild(o);
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export { ICON };
