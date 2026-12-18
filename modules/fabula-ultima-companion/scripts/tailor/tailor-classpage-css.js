/**
 * Tailor class page CSS: the approved r4 status-screen mockup (class-design/tailor/hud/status-model.css + the parts of
 * tailor-hud.css it uses), scoped to the Party Menu. #tailorhud → #fud-party-menu .fu-tl; the mockup's body.jelly motion is
 * always on here (the menu has no jelly switch) and off under prefers-reduced-motion. Tooltip + drag ghost live on <body>.
 */
export const CSS = `
#fud-party-menu .fu-tl .k-hp { color: #2f9a4a; } #fud-party-menu .fu-tl .k-mp { color: #2f7fd6; } #fud-party-menu .fu-tl .k-ip { color: #b4862a; } #fud-party-menu .fu-tl .k-dmg { color: #c8402c; }
#fud-party-menu .fu-tl .k-thread { color: #c8325e; } #fud-party-menu .fu-tl .k-phys { color: #8a6a3a; } #fud-party-menu .fu-tl .k-z { color: #9a7a1a; }
@keyframes tlSew { to { stroke-dashoffset: 0; } }
@keyframes tlPop { 0% { transform: scale(.6); opacity: 0; } 60% { transform: scale(1.08); opacity: 1; } 100% { transform: none; } }
#fud-party-menu .fu-tl .tl-name { width: 100%; box-sizing: border-box; min-height: 34px; padding: 4px 10px; border-radius: 8px; border: 2px solid #b7935a; background: #fffaf0; font: 700 15px Inter, sans-serif; color: #3a3228; }
.fu-tl-tip { position: absolute; z-index: 40; max-width: 340px; padding: 8px 11px; border-radius: 10px; background: #2a2440; color: #f2efff; font: 500 13px/1.4 Inter, sans-serif;
  box-shadow: 0 0 0 2px #b7935a, 0 8px 20px rgba(0,0,0,.5); opacity: 0; pointer-events: none; transition: opacity .12s; }
.fu-tl-tip.on { opacity: 1; }
.fu-tl-tip b { color: #ffd88a; } .fu-tl-tip .k-thread { color: #ff9ab4; } .fu-tl-tip .k-mp { color: #8fc4ff; } .fu-tl-tip .k-ip { color: #ffd88a; } .fu-tl-tip .k-dmg { color: #ff9a80; } .fu-tl-tip .k-hp { color: #8fe3a0; }
.fu-tl-ghost { position: fixed; z-index: 99; pointer-events: none; transform-origin: 0 0; }
#fud-party-menu .fu-tl [data-tldrop].hot { outline: 3px solid #e8a43a; outline-offset: 2px; }
#fud-party-menu .fu-tl .dragging { opacity: .35; }
#fud-party-menu .fu-tl .tl-rule { padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.45); border: 1px solid rgba(92,66,30,.25); font-size: 13.5px; line-height: 1.45; }
#fud-party-menu .fu-tl .tl-bag { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
#fud-party-menu .fu-tl .tl-item { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px; border-radius: 10px; cursor: grab; background: rgba(255,255,255,.5); border: 2px solid rgba(92,66,30,.2); text-align: center; }
#fud-party-menu .fu-tl .tl-item img { width: 40px; height: 40px; image-rendering: pixelated; object-fit: contain; }
#fud-party-menu .fu-tl .tl-item b { font: 800 12px/1.2 Inter, sans-serif; } #fud-party-menu .fu-tl .tl-item small { font: 600 10.5px/1.2 Inter, sans-serif; color: #6b5a3c; }
#fud-party-menu .fu-tl .tl-item .rare { position: absolute; top: 3px; left: 4px; padding: 0 5px; border-radius: 6px; background: #6b4ab0; color: #fff; font: 800 9.5px Inter, sans-serif; }
#fud-party-menu .fu-tl .tl-item .q { color: #8a1d40; font-weight: 700; }
#fud-party-menu .fu-tl .tl-item.sel { border-color: #e8a43a; box-shadow: 0 0 0 2px #e8a43a; transform: translateY(-2px); }
#fud-party-menu .fu-tl .tl-item.used, #fud-party-menu .fu-tl .tl-item.no { opacity: .35; cursor: default; }
#fud-party-menu .fu-tl .tl-item:focus-visible { outline: 3px solid #e8a43a; }
#fud-party-menu .fu-tl .tl-table { position: relative; display: grid; grid-template-columns: 1fr 70px 1fr; align-items: center; padding: 16px 10px; border-radius: 14px;
  background: repeating-linear-gradient(90deg, rgba(120,84,40,.07) 0 22px, rgba(120,84,40,.0) 22px 44px), linear-gradient(180deg, #c9a46a, #a8824a); box-shadow: inset 0 0 0 2px #6b4a2c, inset 0 -6px 0 rgba(0,0,0,.15); }
#fud-party-menu .fu-tl .tl-tslot { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 130px; border-radius: 12px; border: 2px dashed rgba(255,248,230,.7); background: rgba(255,248,230,.35); text-align: center; padding: 6px; cursor: pointer; }
#fud-party-menu .fu-tl .tl-tslot img { width: 54px; height: 54px; image-rendering: pixelated; object-fit: contain; }
#fud-party-menu .fu-tl .tl-tslot b { font: 800 13px Inter, sans-serif; } #fud-party-menu .fu-tl .tl-tslot small { font: 600 11px Inter, sans-serif; color: #3a2a10; }
#fud-party-menu .fu-tl .tl-tslot .lb { font: 800 10.5px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #4a3010; }
#fud-party-menu .fu-tl .tl-tslot.full { border-style: solid; background: rgba(255,248,230,.75); }
#fud-party-menu .fu-tl .tl-tslot.gone img { filter: grayscale(1) brightness(.7); opacity: .45; }
#fud-party-menu .fu-tl .tl-tslot.gone::after { content: "unpicked"; font: 800 10px Inter, sans-serif; color: #6b1f12; letter-spacing: .06em; text-transform: uppercase; }
#fud-party-menu .fu-tl .tl-tmid { position: relative; height: 40px; }
#fud-party-menu .fu-tl .tl-tmid svg { position: absolute; inset: -10px 0; overflow: visible; }
#fud-party-menu .fu-tl .tl-result { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 10px; align-items: center; padding: 10px; border-radius: 12px; background: rgba(255,255,255,.6); border: 2px solid #de4870; }
#fud-party-menu .fu-tl .tl-result { animation: tlPop .55s cubic-bezier(.3,1.6,.5,1) both; }
#fud-party-menu .fu-tl .tl-result > img { width: 64px; height: 64px; image-rendering: pixelated; object-fit: contain; border-radius: 10px; background: #f3ead8; box-shadow: 0 0 0 2px #6b4ab0; }
#fud-party-menu .fu-tl .tl-icons { display: flex; gap: 6px; }
#fud-party-menu .fu-tl .tl-icons button { width: 40px; height: 40px; padding: 2px; border-radius: 8px; border: 0; cursor: pointer; background: #f3ead8; box-shadow: 0 0 0 2px #b7935a; }
#fud-party-menu .fu-tl .tl-icons button img { width: 100%; height: 100%; image-rendering: pixelated; object-fit: contain; }
#fud-party-menu .fu-tl .tl-icons button[aria-pressed="true"] { box-shadow: 0 0 0 3px #de4870; }
#fud-party-menu .fu-tl .tl-worth { font: 800 14px Inter, sans-serif; } #fud-party-menu .fu-tl .tl-worth .k-z { font-size: 16px; }
#fud-party-menu .fu-tl .tl-badge { display: inline-block; padding: 1px 8px; border-radius: 8px; background: #2f5f9e; color: #fff; font: 800 11px Inter, sans-serif; }
#fud-party-menu .fu-tl .tl-badge.spent { background: #8a7457; }
.fu-tl-tip .tl-kw, #fud-party-menu .fu-tl .tl-kw { color: #1f9a8c; font-weight: 700; border-bottom: 1px dotted currentColor; cursor: help; }
.fu-tl-tip .tl-kw { color: #6fe0d0; }
@keyframes tlBreathe { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.012, 1.022); } }
@keyframes tlLandBig { 0% { transform: translateY(-60px) scale(.9, 1.1); opacity: 0; } 55% { transform: translateY(0) scale(1.12, .86); opacity: 1; } 78% { transform: scale(.95, 1.05); } 100% { transform: none; } }
#fud-party-menu .fu-tl .tl-manq { position: relative; width: 120px; height: 220px; }
#fud-party-menu .fu-tl .tl-manq i { position: absolute; left: 50%; transform: translateX(-50%); }
#fud-party-menu .fu-tl .tl-manq .neck { top: 8px; width: 20px; height: 22px; border-radius: 6px 6px 0 0; background: #8f6a3c; }
#fud-party-menu .fu-tl .tl-manq .torso { top: 26px; width: 104px; height: 116px; border-radius: 46% 46% 38% 38% / 30% 30% 60% 60%; background: radial-gradient(ellipse at 40% 30%, #fff3dc, #e6d2ad 60%, #c7ab7c); box-shadow: inset 0 0 0 2px rgba(92,66,30,.3); }
#fud-party-menu .fu-tl .tl-manq .torso::after { content: ""; position: absolute; left: 50%; top: 8px; bottom: 10px; border-left: 2px dashed rgba(222,72,112,.6); }
#fud-party-menu .fu-tl .tl-manq .pole { top: 140px; width: 8px; height: 66px; background: #6b4a26; }
#fud-party-menu .fu-tl .tl-manq .feet { top: 204px; width: 70px; height: 12px; border-radius: 50%; background: #5c421e; }
@keyframes tlWait { 0%, 100% { transform: rotate(-1.5deg); } 50% { transform: rotate(1.5deg); } }
#fud-party-menu .fu-tl .tl-heart { width: 18px; height: 16px; }
#fud-party-menu .fu-tl .tl-r-common { --rc: #9a8f80; color: #7a705f; } #fud-party-menu .fu-tl .tl-r-uncommon { --rc: #3f9a52; color: #3f9a52; } #fud-party-menu .fu-tl .tl-r-rare { --rc: #3a73c9; color: #3a73c9; } #fud-party-menu .fu-tl .tl-r-legendary { --rc: #d08a1a; color: #d08a1a; }
.fu-tl-tip .tl-r-common { color: #c9c0b0; } .fu-tl-tip .tl-r-uncommon { color: #7fdc90; } .fu-tl-tip .tl-r-rare { color: #8fb6ff; } .fu-tl-tip .tl-r-legendary { color: #ffc160; }
#fud-party-menu .fu-tl .tl-help { position: absolute; z-index: 6; right: 64px; top: 12px; display: flex; align-items: center; gap: 6px; cursor: help; color: #fff3e6; font: 600 12px Inter, sans-serif; }
#fud-party-menu .fu-tl .tl-help::before { content: "?"; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #f2cc60; color: #5c3a0c; font: 900 14px Inter, sans-serif; box-shadow: 0 2px 0 #b78a2a; }
#fud-party-menu .fu-tl .tl-help { font-size: 0; } #fud-party-menu .fu-tl .tl-help small { font-size: 12px; opacity: .85; }
/* ───────── r4 Model tab: game status screen, medieval tailor's workroom ───────── */
#fud-party-menu .fu-tl .tl-sst { position: relative; display: flex; flex-direction: column; gap: 10px; flex: 1; min-height: 0; }
#fud-party-menu .fu-tl .tl-sst [data-tip] { cursor: help; }
#fud-party-menu .fu-tl .tl-sst [data-tip]:focus-visible { outline: 2px solid #d9a441; outline-offset: 2px; }

/* the workroom: linen-backed parchment, sepia pattern drawn faintly behind the Model */
#fud-party-menu .fu-tl .tl-sstage { position: relative; height: 404px; border-radius: 6px; overflow: hidden;
  background: radial-gradient(ellipse 60% 75% at 50% 52%, rgba(255,246,222,.95), rgba(236,221,188,.0) 70%),
    repeating-linear-gradient(0deg, rgba(120,90,50,.05) 0 2px, transparent 2px 5px), repeating-linear-gradient(90deg, rgba(120,90,50,.04) 0 2px, transparent 2px 6px),
    linear-gradient(180deg, #eadbb8, #d9c49a);
  box-shadow: inset 0 0 0 2px #6b4a26, inset 0 0 0 6px #c9a868, inset 0 0 0 7px #6b4a26, inset 0 0 60px rgba(92,58,20,.35); }
#fud-party-menu .fu-tl .tl-sstage::before, #fud-party-menu .fu-tl .tl-sstage::after { content: ""; position: absolute; width: 26px; height: 26px; z-index: 3; pointer-events: none;
  background: radial-gradient(circle at 40% 35%, #fff2c2, #c9a040 45%, #6b4a10 80%); border-radius: 50%; box-shadow: 0 1px 2px rgba(0,0,0,.5); }
#fud-party-menu .fu-tl .tl-sstage::before { left: 12px; bottom: 12px; } #fud-party-menu .fu-tl .tl-sstage::after { right: 12px; bottom: 12px; }
#fud-party-menu .fu-tl .tl-diag { position: absolute; left: 50%; top: 50%; width: 900px; height: 470px; transform: translate(-50%, -50%); pointer-events: none; opacity: .32; }
#fud-party-menu .fu-tl .tl-diag .ink { fill: none; stroke: #6b4320; stroke-width: 1.6; }
#fud-party-menu .fu-tl .tl-diag .dash { stroke-dasharray: 7 6; }
#fud-party-menu .fu-tl .tl-diag .thin { stroke-width: 1.1; }
#fud-party-menu .fu-tl .tl-diag .txt { fill: #6b4320; stroke: none; font: italic 600 15px "Palatino Linotype", "Book Antiqua", Georgia, serif; }
#fud-party-menu .fu-tl .tl-diag { animation: tlDiag 60s linear infinite; }
@keyframes tlDiag { 0%, 100% { transform: translate(-50%, -50%) rotate(0deg); } 50% { transform: translate(-50%, -50%) rotate(1.2deg); } }

/* centre stage: the Model's battle sprite on a chalk ring */
#fud-party-menu .fu-tl .tl-sfig { position: absolute; left: 50%; bottom: 34px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; z-index: 2; }
#fud-party-menu .fu-tl .tl-sfig .tl-spr.big { height: 300px; filter: drop-shadow(0 0 14px rgba(255,236,190,.9)); animation: tlBreathe 3.4s ease-in-out infinite; transform-origin: 50% 100%; position: relative; z-index: 1; }
#fud-party-menu .fu-tl .tl-chalk { position: absolute; bottom: -6px; left: 50%; width: 230px; height: 44px; transform: translateX(-50%); border-radius: 50%;
  border: 2px dashed rgba(107,67,32,.55); box-shadow: 0 0 0 9px rgba(107,67,32,.08); }
#fud-party-menu .fu-tl .tl-sfig.empty .tl-manq { margin-bottom: 4px; transform: scale(1.2); transform-origin: 50% 100%; }
#fud-party-menu .fu-tl .tl-sfig.land .tl-spr.big { animation: tlLandBig .7s cubic-bezier(.3,1.5,.5,1) both, tlBreathe 3.4s ease-in-out .7s infinite; }
#fud-party-menu .fu-tl .tl-sst .tl-sfig.empty .tl-manq { animation: tlWait 2.4s ease-in-out infinite; }

/* stat window, left: dark walnut leather with a stitched edge (Arise-style panel) */
#fud-party-menu .fu-tl .tl-swin { position: absolute; left: 26px; top: 26px; width: 326px; z-index: 3; padding: 14px 16px 14px; border-radius: 8px; color: #f6ead2;
  background: linear-gradient(180deg, rgba(58,36,22,.93), rgba(40,24,14,.93)); box-shadow: 0 6px 18px rgba(40,20,0,.35), inset 0 0 0 1px #a07a40; }
#fud-party-menu .fu-tl .tl-swin::after { content: ""; position: absolute; inset: 5px; border: 1.5px dashed rgba(217,164,65,.55); border-radius: 5px; pointer-events: none; }
#fud-party-menu .fu-tl .tl-shead { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
#fud-party-menu .fu-tl .tl-shead .nm { font: 700 26px/1 "Palatino Linotype", "Book Antiqua", Georgia, serif; letter-spacing: .02em; }
#fud-party-menu .fu-tl .tl-seal { padding: 2px 9px 2px 8px; border-radius: 10px; background: radial-gradient(circle at 30% 30%, #d25070, #8a1d40); color: #fff2e4; font: 800 11px Inter, sans-serif; letter-spacing: .06em; text-transform: uppercase; box-shadow: 0 0 0 1.5px #f2cc60; }
#fud-party-menu .fu-tl .tl-seal.pv { background: #6b5a3c; box-shadow: 0 0 0 1.5px #c9b48a; }
#fud-party-menu .fu-tl .tl-lvring { margin-left: auto; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; border: 3px solid #d9a441; font: 700 19px/1 Georgia, serif; color: #fff3d0; }
#fud-party-menu .fu-tl .tl-lvring em { font: 700 9px Inter, sans-serif; font-style: normal; color: #d9a441; margin-bottom: -10px; }
#fud-party-menu .fu-tl .tl-srow { display: grid; grid-template-columns: 30px 92px minmax(0, 1fr); align-items: center; gap: 6px; padding: 3px 0; }
#fud-party-menu .fu-tl .tl-srow .lb { font: 800 13px Inter, sans-serif; }
#fud-party-menu .fu-tl .tl-swin .k-hp { color: #8fe08a; } #fud-party-menu .fu-tl .tl-swin .k-mp { color: #8ac4ff; } #fud-party-menu .fu-tl .tl-swin .k-ip { color: #f2cc60; }
#fud-party-menu .fu-tl .tl-srow b { font: 700 17px Inter, sans-serif; } #fud-party-menu .fu-tl .tl-srow b small { font-size: 12px; color: #c9b48a; font-weight: 600; }
#fud-party-menu .fu-tl .tl-sbar { height: 8px; border-radius: 4px; background: rgba(0,0,0,.45); box-shadow: inset 0 0 0 1px rgba(217,164,65,.35); overflow: hidden; }
#fud-party-menu .fu-tl .tl-sbar i { display: block; height: 100%; border-radius: 4px; }
#fud-party-menu .fu-tl .tl-sbar.hp i { background: linear-gradient(90deg, #4fae4a, #a6e86a); } #fud-party-menu .fu-tl .tl-sbar.mp i { background: linear-gradient(90deg, #3a78c8, #8ac4ff); }
#fud-party-menu .fu-tl .tl-pips { display: flex; gap: 4px; } #fud-party-menu .fu-tl .tl-pips i { width: 14px; height: 14px; transform: rotate(45deg) scale(.75); background: rgba(0,0,0,.45); box-shadow: inset 0 0 0 1px #a07a40; }
#fud-party-menu .fu-tl .tl-pips i.on { background: linear-gradient(135deg, #fff0b0, #d9a441); }
#fud-party-menu .fu-tl .tl-scls { display: flex; gap: 6px; margin-top: 10px; }
#fud-party-menu .fu-tl .tl-scls span { padding: 3px 10px; border-radius: 4px; background: rgba(217,164,65,.14); box-shadow: inset 0 0 0 1px rgba(217,164,65,.5); font: 700 12.5px Inter, sans-serif; color: #f2dcae; }
#fud-party-menu .fu-tl .tl-swin.none p { margin: 0; font: 500 14px/1.45 Inter, sans-serif; color: #e6d3ad; }

/* what the thread gives, right: cloth ribbons like a move list */
#fud-party-menu .fu-tl .tl-mvs { position: absolute; right: 26px; top: 26px; width: 290px; z-index: 3; display: flex; flex-direction: column; gap: 9px; }
#fud-party-menu .fu-tl .tl-mvhd { align-self: flex-end; padding: 3px 14px; border-radius: 4px; background: rgba(58,36,22,.9); color: #f2dcae; font: 700 14px "Palatino Linotype", Georgia, serif; letter-spacing: .04em; box-shadow: inset 0 0 0 1px #a07a40; }
#fud-party-menu .fu-tl .tl-mv { display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; align-items: center; height: 50px; border-radius: 6px 14px 14px 6px; overflow: hidden;
  background: linear-gradient(180deg, #fffaf0, #efe2c6); box-shadow: 0 3px 0 rgba(92,58,20,.25), inset 0 0 0 1px rgba(107,74,38,.4); }
#fud-party-menu .fu-tl .tl-mv .ic { display: grid; place-items: center; height: 100%; background: var(--mc); box-shadow: inset -2px 0 0 rgba(0,0,0,.12); }
#fud-party-menu .fu-tl .tl-mv .ic img { width: 34px; height: 34px; image-rendering: pixelated; }
#fud-party-menu .fu-tl .tl-mv .n { padding-left: 12px; font: 700 16px "Palatino Linotype", Georgia, serif; color: #3a2614; }
#fud-party-menu .fu-tl .tl-mv .v { padding: 0 16px; display: flex; align-items: center; gap: 4px; font: 800 20px Inter, sans-serif; color: var(--mt); }
#fud-party-menu .fu-tl .tl-mv .v .tl-heart { width: 16px; height: 15px; }
#fud-party-menu .fu-tl .tl-mv.gold { --mc: #d9a441; --mt: #8a5a10; } #fud-party-menu .fu-tl .tl-mv.rose { --mc: #d25070; --mt: #a02a50; }
#fud-party-menu .fu-tl .tl-mv.teal { --mc: #3aa092; --mt: #1f6f64; } #fud-party-menu .fu-tl .tl-mv.violet { --mc: #7a5ab8; --mt: #5a3a98; }
#fud-party-menu .fu-tl .tl-mv:hover { transform: translateX(-4px); transition: transform .25s cubic-bezier(.3,1.6,.5,1); }

/* party row + key hints (Pokémon / Arise footer) */
#fud-party-menu .fu-tl .tl-sfoot { display: flex; align-items: center; gap: 16px; }
#fud-party-menu .fu-tl .tl-party { display: flex; gap: 12px; padding: 8px 10px; border-radius: 6px; background: linear-gradient(180deg, rgba(58,36,22,.9), rgba(40,24,14,.9)); box-shadow: inset 0 0 0 1px #a07a40; }
#fud-party-menu .fu-tl .tl-pcard { position: relative; width: 86px; height: 92px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 1px; padding-bottom: 4px; border-radius: 6px; cursor: pointer;
  background: linear-gradient(180deg, #f6ecd6, #dcc79e); box-shadow: inset 0 0 0 2px #8a6a3a; }
#fud-party-menu .fu-tl .tl-pcard img { width: 58px; height: 58px; border-radius: 4px; object-fit: cover; }
#fud-party-menu .fu-tl .tl-pcard .nm { font: 800 12.5px Inter, sans-serif; color: #3a2614; }
#fud-party-menu .fu-tl .tl-pcard .tg { position: absolute; top: -9px; left: 50%; transform: translateX(-50%); padding: 0 7px; border-radius: 8px; background: #8a1d40; color: #fff2e4; font: 800 9.5px Inter, sans-serif; letter-spacing: .06em; text-transform: uppercase; box-shadow: 0 0 0 1.5px #f2cc60; white-space: nowrap; }
#fud-party-menu .fu-tl .tl-pcard.me { cursor: help; filter: grayscale(.55); opacity: .7; } #fud-party-menu .fu-tl .tl-pcard.me .tg { background: #6b5a3c; box-shadow: 0 0 0 1.5px #c9b48a; }
#fud-party-menu .fu-tl .tl-pcard.on { background: linear-gradient(180deg, #fff6d8, #f2cc60); box-shadow: inset 0 0 0 3px #d9a441, 0 0 0 2px #8a1d40; }
#fud-party-menu .fu-tl .tl-pcard.sel { box-shadow: inset 0 0 0 3px #3aa092, 0 0 0 2px #fff; transform: translateY(-6px); }
#fud-party-menu .fu-tl .tl-pcard { transition: transform .3s cubic-bezier(.3,1.6,.5,1); } #fud-party-menu .fu-tl .tl-pcard:not(.me):hover { transform: translateY(-5px); }
#fud-party-menu .fu-tl .tl-arrow { position: absolute; top: -30px; left: 50%; width: 0; height: 0; transform: translateX(-50%); border: 11px solid transparent; border-top: 15px solid #f2cc60; filter: drop-shadow(0 1px 0 #6b4a10); }
#fud-party-menu .fu-tl .tl-arrow { animation: tlArrow 1.4s ease-in-out infinite; }
@keyframes tlArrow { 0%, 100% { margin-top: 0; } 50% { margin-top: 5px; } }
#fud-party-menu .fu-tl .tl-keys { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
#fud-party-menu .fu-tl .tl-keys .pm-btn { display: flex; align-items: center; gap: 8px; font-size: 15px; padding: 8px 14px; }
#fud-party-menu .fu-tl .tl-keys .pm-btn[disabled] { opacity: .45; }
#fud-party-menu .fu-tl .tl-khint { display: flex; align-items: center; gap: 6px; font: 600 12.5px Inter, sans-serif; color: var(--ink-soft, #6b5a3c); }
#fud-party-menu .fu-tl .tl-sst .tl-help { top: 14px; right: auto; left: 50%; transform: translateX(-50%); z-index: 4; }
#fud-party-menu .fu-tl .tl-sst .tl-help::before { box-shadow: 0 0 0 2px #6b4a10; }
/* r5: Model rosette badge on the party card */
#fud-party-menu .fu-tl .tl-rosette { position: absolute; top: -14px; right: -14px; width: 36px; height: 47px; z-index: 2; filter: drop-shadow(0 2px 1px rgba(40,20,0,.45)); transform-origin: 50% 40%; }
#fud-party-menu .fu-tl .tl-rosette { animation: tlRosette 3s ease-in-out infinite; }
@keyframes tlRosette { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
#fud-party-menu .fu-tl .tl-pcard.on .tg { left: 42%; }

/* ───────── game page fit (not in the mockup: the frame around it) ───────── */
#fud-party-menu .pm-ability-body.fu-tl-body { grid-template-columns: minmax(0, 1fr); }
#fud-party-menu .pm-ability-body > .fu-tl { display: flex; flex-direction: column; min-height: 0; }
#fud-party-menu .pm-ability-body.fu-tl-body > .fu-tl.l { padding: 12px 22px 14px 30px; }
#fud-party-menu .fu-tl .pm-tabs { align-items: center; }
#fud-party-menu .fu-tl .tl-hdr { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font: 600 12.5px Inter, sans-serif; color: var(--ink-soft, #6b5a3c); }
#fud-party-menu .fu-tl .tl-hdr > span { cursor: help; }
#fud-party-menu .fu-tl .tl-sewscroll { flex: 1 1 0; min-height: 0; overflow-y: auto; padding-right: 4px; }
#fud-party-menu .fu-tl .tl-sewhint { margin: 8px 0 0; font: 500 13px/1.45 Inter, sans-serif; color: var(--ink-soft, #6b5a3c); }
#fud-party-menu .fu-tl .tl-sewrow { display: flex; gap: 8px; align-items: center; margin-top: 10px; }
#fud-party-menu .fu-tl .tl-sewrow .tl-sewhint { margin: 0; }
#fud-party-menu .fu-tl .tl-bagempty { padding: 14px; font: 500 13.5px Inter, sans-serif; color: var(--ink-soft, #6b5a3c); }
#fud-party-menu .fu-tl .tl-pcard img { image-rendering: auto; }
#fud-party-menu .fu-tl canvas.tl-spr.big { width: auto; }
.fu-tl-tip { position: fixed; z-index: 10060; }
.fu-tl-ghost { z-index: 10070; }
.fu-tl-ghost .tl-item { width: 92px; background: rgba(255,250,240,.92); border: 2px solid #e8a43a; border-radius: 10px; display: flex; flex-direction: column; align-items: center; padding: 6px 4px; font: 800 12px Inter, sans-serif; color: #3a2614; }
.fu-tl-ghost .tl-item img { width: 40px; height: 40px; image-rendering: pixelated; object-fit: contain; }
.fu-tl-ghost .tl-pcard { width: 86px; height: 92px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; border-radius: 6px; background: linear-gradient(180deg, #f6ecd6, #dcc79e); box-shadow: inset 0 0 0 2px #8a6a3a; font: 800 12.5px Inter, sans-serif; color: #3a2614; }
.fu-tl-ghost .tl-pcard img { width: 58px; height: 58px; border-radius: 4px; object-fit: cover; }
.fu-tl-ghost .tl-pcard > :not(img):not(.nm) { display: none; }
#fud-party-menu .fu-tl :is(img, video, canvas) { border: 0; }
.fu-tl-ghost :is(img, video, canvas) { border: 0; }
#fud-party-menu .fu-tl .pm-section { margin-left: 0; }
#fud-party-menu .fu-tl .tl-sewrow .pm-btn { flex: none; white-space: nowrap; }
/* the menu at 1080p is shorter than the mockup stage (404px): the sprite fits the stage it gets */
#fud-party-menu .fu-tl .tl-sstage { container-type: size; flex: 0 1 404px; min-height: 300px; }
#fud-party-menu .fu-tl .tl-sfig .tl-spr.big { height: min(300px, calc(100cqh - 90px)); }
@media (prefers-reduced-motion: reduce) {
  #fud-party-menu .fu-tl, #fud-party-menu .fu-tl * { animation: none !important; transition: none !important; }
}
`;
