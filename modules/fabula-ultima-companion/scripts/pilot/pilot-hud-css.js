/**
 * Pilot HUD styles: the approved mockup's pilot-hud.css + pilot-hud-slots.css (r6, cyber-blue battle fill), ported by
 * a mechanical rescope only: #pv-stage → #fu-pilot-root (the docked battle panel), #pmx → #fud-party-menu (the Party
 * Menu), body.jelly → always on (the game has no jelly switch; prefers-reduced-motion turns motion off).
 * Source: class-design/tfa-classes/hud/. Do not hand-edit the ported block; port again.
 */
export const PILOT_CSS = `

#fu-pilot-root { font-family: Inter, Signika, sans-serif; color: #3a3228; }
#fu-pilot-root .pv-dock { position: absolute; left: 924px; bottom: 186px; width: 616px; }
#fu-pilot-root .pv-panel { position: relative; box-sizing: border-box; padding: 0 10px 10px; border-radius: 14px 14px 8px 8px; transform-origin: 50% 100%;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); color: #3a3228;
  box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 0 0 4px #2a2620, 0 0 0 6px #b7935a, 0 -10px 30px rgba(0,0,0,.45), 0 0 30px color-mix(in srgb, var(--sk) 35%, transparent); }
#fu-pilot-root .pv-panel::after { content: ""; position: absolute; left: 240px; bottom: -14px; width: 22px; height: 12px; background: #b7935a; clip-path: polygon(0 0, 100% 0, 50% 100%); }
#fu-pilot-root .pv-panel { animation: pvRise .42s cubic-bezier(.3,1.4,.5,1) both; }
@keyframes pvRise { 0% { transform: translateY(40px) scaleY(.4); opacity: 0; } 60% { transform: translateY(-4px) scaleY(1.04); opacity: 1; } 100% { transform: none; } }
#fu-pilot-root .pv-panel.ro { filter: saturate(.92); }
#fu-pilot-root .pv-top { display: flex; align-items: center; gap: 8px; height: 44px; margin: 0 -10px 8px; padding: 0 8px 0 6px; border-radius: 12px 12px 0 0;
  background: linear-gradient(180deg, color-mix(in srgb, var(--sk) 38%, #2a2230), #221b26); color: #f6ebd3; border-bottom: 2px solid #b7935a; }
#fu-pilot-root .pv-title { display: flex; flex-direction: column; line-height: 1.1; min-width: 0; flex: 1; }
#fu-pilot-root .pv-title b { font: italic 800 18px Signika, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 0 #000; }
#fu-pilot-root .pv-title small { font: 600 11.5px Inter, sans-serif; color: #d8ccb2; white-space: nowrap; }
.pv-pill { flex: none; padding: 3px 10px; border-radius: 99px; font: 800 11.5px Inter, sans-serif; letter-spacing: .04em; white-space: nowrap; }
.pv-pill.on { background: #e8a43a; color: #2a1a08; box-shadow: 0 0 10px rgba(232,164,58,.6); }
.pv-pill.out { background: #6d6658; color: #efe6d2; }
.pv-pill.flex { background: #4e8fd6; color: #fff; }
.pv-pill.watch { background: #3c2d47; color: #e9dcff; border: 1px solid #8a76a8; }
.pv-btn { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px; border-radius: 9px; cursor: pointer;
  font: 800 13px Inter, sans-serif; color: #3a2a14; background: linear-gradient(#fff8e6, #e8d6ae); border: 1px solid #8a6a3a; box-shadow: 0 2px 0 #6e5430; }
.pv-btn small { font-weight: 600; font-size: 10.5px; opacity: .75; }
.pv-btn.go { background: linear-gradient(#ffe39a, #e8a43a); }
.pv-btn:disabled { opacity: .45; cursor: default; }
#fu-pilot-root .pv-ro, #fu-pilot-root .pv-panel.ro .pv-btn { pointer-events: none; }
.pv-btn:not(:disabled):active { transform: scale(1.08, .88); transition: transform .07s; }
.pv-cap { flex: none; display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border-radius: 99px; background: rgba(0,0,0,.28); }
.pv-cap i { width: 8px; height: 12px; border-radius: 3px; background: rgba(255,255,255,.18); box-shadow: inset 0 0 0 1px rgba(255,255,255,.25); }
.pv-cap i.on { background: linear-gradient(#ffe39a, #e8a43a); }
.pv-cap b { margin-left: 3px; font: 800 12px Inter, sans-serif; color: #fff3d6; }
.pv-cap.over b { color: #ff8a7a; }
#fud-party-menu .pv-cap { background: rgba(92,66,30,.12); margin-left: 6px; }
#fud-party-menu .pv-cap i { background: rgba(92,66,30,.15); box-shadow: inset 0 0 0 1px rgba(92,66,30,.3); }
#fud-party-menu .pv-cap i.on { background: linear-gradient(#ffe39a, #d8962a); }
#fud-party-menu .pv-cap b { color: #5c421e; }
#fu-pilot-root .pv-bays { display: grid; grid-template-columns: auto 1fr; gap: 6px 8px; }
#fu-pilot-root .pv-bays .pv-grp.grow { grid-column: 1 / -1; }
#fu-pilot-root .pv-bays .pv-grp.grow .pv-row { min-height: 40px; }
.pv-grp { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.pv-gh { font: 800 10px Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #7a6a55; }
.pv-row { display: flex; gap: 6px; align-items: stretch; }
.pv-row.wrap { flex-wrap: wrap; align-content: flex-start; }
.pv-slot { position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 132px; padding: 3px; border-radius: 9px; background: rgba(255,250,235,.6); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
.pv-slot.hand { min-width: 140px; }
.pv-slab { font: 800 9.5px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #9a7a4a; padding-left: 3px; }
.pv-empty { display: grid; place-items: center; min-height: 34px; padding: 0 6px; font: italic 600 11.5px Inter, sans-serif; color: #9a8a72; }
#fu-pilot-root .pv-grp.grow .pv-row { min-height: 52px; padding: 3px; border-radius: 9px; background: rgba(255,250,235,.6); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
.pv-chip { position: relative; display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; height: 40px; padding: 3px 8px 3px 3px; border-radius: 8px; user-select: none; touch-action: none;
  background: linear-gradient(180deg, #fffdf6, #f1e7cf); box-shadow: inset 0 0 0 1px rgba(122,106,85,.45), 0 2px 3px rgba(0,0,0,.18); border-left: 4px solid var(--kc, #b7935a); }
.pv-chip.k-w { --kc: #c0503a; } .pv-chip.k-a { --kc: #3f6fb8; } .pv-chip.k-s { --kc: #4f9a5a; }
.pv-chip[data-pvd] { cursor: grab; }
.pv-chip img { width: 32px; height: 32px; border-radius: 6px; flex: none; background: #2a2620; object-fit: contain; }
.pv-cn { display: flex; flex-direction: column; min-width: 0; line-height: 1.12; }
.pv-cn b { font: 800 12.5px Inter, sans-serif; white-space: nowrap; }
.pv-cn small { font: 600 10.5px Inter, sans-serif; color: #6a5d4c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.pv-chip.sm { height: 34px; } .pv-chip.sm img { width: 26px; height: 26px; } .pv-chip.sm .pv-cn small { max-width: 110px; }
.pv-chip.cum::after { content: "⬥"; position: absolute; right: 4px; top: 1px; font-size: 9px; color: #c0503a; }
.pv-x2 { font: 800 10px Inter, sans-serif; color: #fff; background: #4f9a5a; padding: 0 4px; border-radius: 4px; font-style: normal; }
.pv-hand { font-style: normal; font-weight: 800; color: #9a7a4a; }
.pv-chip.pv-bad { animation: pvShake .42s ease; box-shadow: inset 0 0 0 2px #d0402a, 0 0 12px rgba(208,64,42,.6); }
@keyframes pvShake { 20% { transform: translateX(-6px) rotate(-2deg); } 40% { transform: translateX(5px) rotate(2deg); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }
.pv-chip.landed { animation: pvLand .6s cubic-bezier(.3,1.5,.5,1); }
@keyframes pvLand { 0% { transform: scale(1.25, .7); } 45% { transform: scale(.92, 1.1); } 100% { transform: none; } }
.pv-chip[data-pvd]:hover img { animation: pvWob .55s ease; }
@keyframes pvWob { 30% { transform: scale(1.15, .88); } 60% { transform: scale(.94, 1.06); } }
#fu-pilot-root .pv-tray { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; padding: 4px 6px; border-radius: 9px; background: rgba(42,38,32,.08); box-shadow: inset 0 0 0 1px rgba(122,106,85,.25); }
#fu-pilot-root .pv-tray .pv-chip { filter: saturate(.35) brightness(.96); }
#fu-pilot-root .pv-tray.live { background: rgba(78,143,214,.1); box-shadow: inset 0 0 0 1px rgba(78,143,214,.45); }
#fu-pilot-root .pv-tray.live .pv-chip { filter: none; }
.pv-want { outline: 2px dashed #e8a43a; outline-offset: 2px; }
.pv-hot { outline: 3px solid #e8a43a; background: rgba(232,164,58,.18) !important; }
.pv-hot { animation: pvPulse .5s ease infinite alternate; }
@keyframes pvPulse { to { outline-offset: 5px; } }
.pv-ghost { position: fixed; z-index: 9999; pointer-events: none; transform: translate(-50%, -60%) rotate(-4deg); display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 9px;
  background: #fffaf0; box-shadow: 0 0 0 2px #e8a43a, 0 8px 18px rgba(0,0,0,.35); font: 800 13px Inter, sans-serif; color: #3a3228; }
.pv-ghost img { width: 30px; height: 30px; border-radius: 6px; background: #2a2620; }
.pv-ghost { animation: pvLift .25s cubic-bezier(.3,1.6,.5,1); }
@keyframes pvLift { from { transform: translate(-50%, -60%) scale(.6); } }
#fu-pilot-root .pv-fxrow { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.pv-fx { padding: 2px 9px; border-radius: 99px; font: 700 11.5px Inter, sans-serif; background: #fffaf0; box-shadow: inset 0 0 0 1px rgba(122,106,85,.4); }
.pv-fx.heart { background: #ffe1dc; color: #8a2418; box-shadow: inset 0 0 0 1px #d0705a; }
.pv-fx.act { background: #fff0c8; color: #6a4a10; box-shadow: inset 0 0 0 1px #d8a440; }
#fu-pilot-root .pv-flexbar { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
.pv-msg { flex: 1; font: 600 12px Inter, sans-serif; color: #6a5d4c; }
.pv-msg.bad { color: #b02a18; font-weight: 800; }
.pv-msg.bad { animation: pvShake .4s ease; }
.pv-st { text-decoration: underline; text-underline-offset: 2px; }
#fu-pilot-root .pv-ask { margin: 0 -10px 0; padding: 8px 10px 10px; border-radius: 12px 12px 0 0; background: linear-gradient(180deg, #4a1f22, #2a1a1c); color: #f6e3d6; }
.pv-askh { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
.pv-askh img { width: 30px; height: 30px; border-radius: 6px; box-shadow: 0 0 0 2px #e8a43a; }
.pv-askh b { font: italic 800 18px Signika, sans-serif; }
.pv-askh small { flex: 1; font: 600 11.5px Inter, sans-serif; color: #e8c8b8; }
.pv-opts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.pv-opt { display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 10px; text-align: left; cursor: pointer; color: #3a2a1a;
  background: linear-gradient(180deg, #fff8ec, #f1dcc0); border: 1px solid #b7935a; box-shadow: 0 2px 0 #6e5430; font: 600 11.5px/1.3 Inter, sans-serif; }
.pv-opt b { font: 800 14px Signika, sans-serif; color: #8a2418; }
.pv-opt:hover { box-shadow: 0 0 0 2px #e8a43a, 0 2px 0 #6e5430; }
.pv-opt:hover { animation: pvWob .5s ease; }
#fu-pilot-root .pv-ask + .pv-top { border-radius: 0; }
#fu-pilot-root .pv-park { padding-bottom: 8px; }
#fu-pilot-root .pv-park .pv-top { margin-bottom: 6px; border-radius: 12px 12px 0 0; }
.pv-hint { font: 600 12px Inter, sans-serif; color: #6a5d4c; padding: 0 4px; }
.pv-art { position: relative; flex: none; display: grid; place-items: center; width: 54px; height: 38px; border-radius: 7px; overflow: hidden;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--sk) 55%, #fff), var(--sk) 55%, color-mix(in srgb, var(--sk) 60%, #000)); box-shadow: 0 0 0 2px #b7935a, inset 0 -3px 6px rgba(0,0,0,.35); }
.pv-art > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; z-index: 2; image-rendering: pixelated; }
.pv-art .pv-ph { display: flex; flex-direction: column; align-items: center; gap: 1px; }
.pv-art .pv-ph img { width: 22px; height: 22px; border-radius: 4px; filter: drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
.pv-art .pv-ph i { display: none; font: 800 italic 11px Signika, sans-serif; color: #fff; text-shadow: 0 1px 0 #000; }
.pv-art.mini { width: 30px; height: 30px; border-radius: 6px; }
.pv-art.mini .pv-ph img { width: 18px; height: 18px; }
.pv-art.big { width: 210px; height: 150px; border-radius: 10px; }
.pv-art.big .pv-ph img { width: 56px; height: 56px; }
.pv-art.big .pv-ph i { display: block; font-size: 15px; }
.pv-art.big::after { content: "frame art: Pilot animation pass"; position: absolute; bottom: 4px; left: 0; right: 0; text-align: center; font: 600 9.5px Inter, sans-serif; color: rgba(255,255,255,.75); z-index: 1; }
#fu-pilot-root .pv-pslots { display: inline-flex; align-items: center; gap: 4px; margin-right: auto; }
#fu-pilot-root .pv-pslot { position: relative; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 6px; background: #2a2620; box-shadow: 0 0 0 1px #8a7457; }
#fu-pilot-root .pv-pslot img { width: 26px; height: 26px; border-radius: 4px; }
#fu-pilot-root .pv-pslot i { color: #8a7a62; font-style: normal; }
#fu-pilot-root .pv-pslot.mod { box-shadow: 0 0 0 2px #e8a43a; }
#fu-pilot-root .pv-gear { position: absolute; right: -5px; bottom: -5px; font: 12px/1 sans-serif; color: #e8a43a; text-shadow: 0 0 2px #000, 0 0 2px #000; font-style: normal; }
#fu-pilot-root .pv-pveh { margin-left: 4px; opacity: .45; filter: grayscale(.8); }
#fu-pilot-root .pv-pveh.on { opacity: 1; filter: none; }
#fu-pilot-root .pv-defmod b { color: #b8741a; }
#fu-pilot-root .pv-toast { position: absolute; left: 1010px; bottom: 470px; padding: 8px 16px; border-radius: 10px; background: rgba(20,14,30,.88); color: #fff3d6; font: 800 16px Inter, sans-serif; box-shadow: 0 0 0 2px #e8a43a; }
#fu-pilot-root .pv-toast { animation: pvLand .5s cubic-bezier(.3,1.5,.5,1); }
.pv-cbadge { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; background: #6d6658; box-shadow: 0 0 0 1px #8a7457; filter: grayscale(1); opacity: .6; }
.pv-cbadge img { width: 22px; height: 22px; border-radius: 4px; }
.pv-cbadge.on { background: var(--sk); box-shadow: 0 0 0 2px #e8a43a, 0 0 8px rgba(232,164,58,.7); filter: none; opacity: 1; }
#fud-party-menu .pv-garage-r1 .pm-ability-body { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
#fud-party-menu .pv-gleft .pm-scroll { padding-right: 4px; }
#fud-party-menu .pv-frame { display: flex; gap: 12px; align-items: stretch; }
#fud-party-menu .pv-fbody { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
#fud-party-menu .pv-fbody input { font: 700 17px Signika, sans-serif; padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(90,60,34,.45); background: #fffdf6; color: #3b2a19; }
#fud-party-menu .pv-skins { display: flex; gap: 6px; }
#fud-party-menu .pv-sw { width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff8e6; background: var(--c); box-shadow: 0 0 0 1px #8a6a3a; cursor: pointer; padding: 0; }
#fud-party-menu .pv-sw.on { box-shadow: 0 0 0 2px #e8a43a, 0 0 8px var(--c); transform: scale(1.12); }
#fud-party-menu .pv-sw:hover { animation: pvWob .5s ease; }
#fud-party-menu .pv-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 1px 10px; font-size: 12.5px; color: #5c421e; }
#fud-party-menu .pv-frule { font-size: 11.5px; font-style: italic; color: #6b4a2a; }
#fud-party-menu .pv-gbay { padding: 6px; border-radius: 10px; background: rgba(255,255,255,.35); box-shadow: inset 0 0 0 1px rgba(92,66,30,.3); display: flex; flex-direction: column; gap: 6px; }
#fud-party-menu .pv-gbay.dis { background: rgba(59,42,25,.06); }
#fud-party-menu .pv-gbay.dis .pv-chip { filter: saturate(.35); }
#fud-party-menu .pv-supp { min-height: 36px; }
#fud-party-menu .pv-slot.armor { min-width: 150px; }
#fud-party-menu .pv-slot.off-na .pv-empty { font-size: 10.5px; }
#fud-party-menu .pm-section .pv-cap { font-size: 11px; }
#fud-party-menu .pv-rules { margin: 8px 0 0; padding: 0; list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 1px 12px; font-size: 11.5px; }
#fud-party-menu .pv-rules li.ok { color: #4a6a3a; } #fud-party-menu .pv-rules li.no { color: #b02a18; font-weight: 700; }
#fud-party-menu .pv-gmsg { margin-top: 6px; padding: 4px 10px; border-radius: 8px; font-size: 13px; font-weight: 700; color: #b02a18; background: rgba(208,64,42,.1); box-shadow: inset 0 0 0 1px rgba(208,64,42,.4); }
#fud-party-menu .pv-gmsg { animation: pvShake .4s ease; }
#fud-party-menu .pv-gright { display: flex; flex-direction: column; min-height: 0; }
#fud-party-menu .pv-liblist { flex: 1 1 auto; min-height: 0; grid-template-columns: 1fr 1fr; gap: 1px 14px; padding: 2px 6px 2px 10px; }
#fud-party-menu .pv-lib .pm-skill-name { font-size: 14px; }
#fud-party-menu .pv-lib[data-pvd] { cursor: grab; touch-action: none; }
#fud-party-menu .pv-tag { flex: none; font-size: 10px; font-weight: 800; padding: 0 6px; border-radius: 99px; }
#fud-party-menu .pv-tag.on { background: #e8a43a; color: #2a1a08; } #fud-party-menu .pv-tag.dis { background: rgba(92,66,30,.15); color: #5c421e; } #fud-party-menu .pv-tag.lock { color: #8a7a62; }
#fud-party-menu .pv-detail { flex: none; margin-top: 8px; padding: 8px 10px 4px; border-top: 1px solid rgba(92,66,30,.3); max-height: 215px; overflow-y: auto; }
#fud-party-menu .pv-detail .pm-detail-head img { width: 40px; height: 40px; }
#fud-party-menu .pv-stats { display: flex; gap: 14px; margin: 6px 0 4px; }
#fud-party-menu .pv-stats span { display: flex; flex-direction: column; } #fud-party-menu .pv-stats small { font-size: 10.5px; color: #8a6a3a; text-transform: uppercase; letter-spacing: .06em; } #fud-party-menu .pv-stats b { font-size: 13.5px; }
#fud-party-menu .pv-book { margin: 4px 0; font-size: 13px; line-height: 1.4; }
#fud-party-menu .pv-optrow, #fud-party-menu .pv-acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0 2px; }
#fud-party-menu .pv-optrow .pm-btn.is-on { box-shadow: 0 0 0 2px #e8a43a; }
#fud-party-menu .pv-learn { display: flex; gap: 10px; align-items: center; margin: 0 4px 8px; padding: 6px 10px; border-radius: 10px; background: #fff3c0; box-shadow: inset 0 0 0 1px #d8a440; }
#fud-party-menu .pv-learn img { width: 30px; height: 30px; border-radius: 6px; }
#fud-party-menu .pv-learn span { display: flex; flex-direction: column; font-size: 13px; } #fud-party-menu .pv-learn small { font-size: 11.5px; color: #6b4a2a; }
#fud-party-menu .pv-learn { animation: pvGlow 1.4s ease-in-out infinite; }
@keyframes pvGlow { 50% { box-shadow: inset 0 0 0 1px #d8a440, 0 0 14px rgba(232,164,58,.7); } }
.pv-art:has(> img) .pv-ph, .pv-art.big:has(> img)::after { display: none; }
#fu-pilot-root, #fud-party-menu, .pvs-tip { --ol: #8a6a3a; --box: #f4ecdb; --kw: #c0503a; --ka: #3f6fb8; --ks: #4f9a5a; --gold: #e8a43a; }
#fu-pilot-root .pv-dock.slots { width: 616px; }
.pvs-body { display: grid; grid-template-columns: 214px minmax(0, 1fr); gap: 12px; align-items: center; }
.pvs-sys { display: flex; flex-direction: column; gap: 8px; align-self: stretch; justify-content: center; }
.pvs-defs { display: grid; grid-template-columns: 1fr 1fr 1.7fr; gap: 6px; }
.pvs-defs span { display: flex; flex-direction: column; padding: 3px 9px 4px; border-radius: 9px; background: rgba(255,250,235,.7); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
.pvs-defs small { font: 800 9.5px Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase; color: #9a7a4a; }
.pvs-defs b { font: 800 24px/1.05 Signika, sans-serif; color: #3a3228; }
.pvs-defs b.sm { font: 700 13px/1.3 Inter, sans-serif; color: #3a3228; }
.pvs-rds { display: flex; flex-wrap: wrap; gap: 5px; align-content: flex-start; }
.pvs-sil { position: relative; box-sizing: border-box; justify-self: center; border-radius: 10px; background: var(--box); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
.pvs-sil.mini { --ss: 32px; height: 226px; }
.pvs-sil.mini.f-steed { --ss: 28px; height: auto; width: 214px; }
.pvs-sil.big { --ss: 46px; height: 430px; margin: 10px auto 0; }
.pvs-sil.big.f-steed { height: auto; width: 100%; margin: auto 0; }
.pvs-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
/* r4: dark shadow silhouette. One group, opacity applied once, so joins and overlaps show no seams; the fat stroke closes small gaps */
.pvs-svg .rim { opacity: .35; } .pvs-svg .r { fill: #7a5a34; stroke: #7a5a34; stroke-width: 9; stroke-linejoin: round; }
.pvs-svg .sh { opacity: .82; } .pvs-svg .s { fill: #2b2119; stroke: #2b2119; stroke-width: 6; stroke-linejoin: round; }
.pvs-sock { position: absolute; transform: translate(-50%, -50%); width: var(--ss, 44px); height: var(--ss, 44px); box-sizing: border-box; display: grid; grid-template: 100% / 100%; place-items: center; z-index: 2;
  border-radius: 7px; background: rgba(255,250,238,.94); border: 1.5px dashed rgba(138,106,58,.75); box-shadow: 0 0 8px rgba(255,236,200,.35); }
.pvs-sock.full { border: 0; background: transparent; }
.pvs-sock .pvs-empty { font: 800 15px Inter, sans-serif; color: rgba(138,106,58,.7); }
.pvs-sock.hand:not(.full) { border-color: rgba(192,80,58,.6); } .pvs-sock.hand:not(.full) .pvs-empty { color: rgba(192,80,58,.75); }
.pvs-sock.armor:not(.full) { border-color: rgba(63,111,184,.6); } .pvs-sock.armor:not(.full) .pvs-empty { color: rgba(63,111,184,.75); }
.pvs-tag { position: absolute; bottom: 100%; left: 50%; transform: translate(-50%, -3px); white-space: nowrap; pointer-events: none;
  font: 800 9.5px Inter, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #7a5a2e; background: #fffaf0; padding: 0 6px; border-radius: 99px; box-shadow: inset 0 0 0 1px rgba(138,106,58,.45); }
.pvs-ico { --kc: var(--ol); position: relative; display: block; width: 100%; height: 100%; overflow: hidden; box-sizing: border-box; padding: 2px; border-radius: 7px; cursor: default; user-select: none;
  background: #2a2620; box-shadow: 0 0 0 2px var(--kc), 0 0 0 3.5px #fffaf0, 0 2px 4px 3px rgba(0,0,0,.2); }
.pvs-ico.k-w { --kc: var(--kw); } .pvs-ico.k-a { --kc: var(--ka); } .pvs-ico.k-s { --kc: var(--ks); }
.pvs-ico[data-pvd] { cursor: grab; touch-action: none; }
.pvs-ico img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; border-radius: 5px; pointer-events: none; }
.pvs-ico .pv-x2 { position: absolute; right: -8px; top: -8px; font-size: 9px; padding: 0 3px; }
.pvs-ico.cum::after { content: "⬥"; position: absolute; left: 2px; top: -1px; font-size: 10px; color: #ff8a6a; text-shadow: 0 0 2px #000; }
.pvs-ico .pvs-opt { position: absolute; right: 2px; bottom: 2px; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 1px #2a2620; }
.pvs-ico:hover { box-shadow: 0 0 0 2px var(--gold), 0 0 0 3.5px #fffaf0, 0 0 10px 3px rgba(232,164,58,.5); }
.pvs-ico.pv-bad { animation: pvShake .42s ease; box-shadow: 0 0 0 2px #d0402a, 0 0 12px 3px rgba(208,64,42,.6); }
.pvs-ico.landed, .pvs-lib.landed { animation: pvLand .6s cubic-bezier(.3,1.5,.5,1); }
.pvs-ico[data-pvd]:hover img, .pvs-lib[data-pvd]:hover img { animation: pvWob .55s ease; }
.pvs-noff { position: absolute; left: 10px; bottom: 8px; font: italic 600 11px Inter, sans-serif; color: #9a8a72; }
.pvs-rack { display: flex; align-items: center; gap: 10px; margin-top: 8px; padding: 5px 8px; min-height: 46px; box-sizing: border-box; border-radius: 9px;
  background: rgba(42,38,32,.08); box-shadow: inset 0 0 0 1px rgba(122,106,85,.25); }
.pvs-rack.live { box-shadow: inset 0 0 0 1.5px rgba(138,106,58,.55); }
#fu-pilot-root .pvs-panel.flexing .pvs-rack { background: rgba(232,164,58,.12); box-shadow: inset 0 0 0 1.5px var(--gold); }
.pvs-rackrow { display: flex; flex-wrap: wrap; gap: 8px; }
.pvs-sock.rk { position: relative; transform: none; --ss: 34px; }
.pvs-sock.rk .pvs-ico { filter: saturate(.4) brightness(.95); }
#fud-party-menu .pvs-sock.rk { --ss: 42px; }
#fud-party-menu .pm-ability-body.pvs-hangar { grid-template-columns: 286px minmax(0, 1fr) 340px; gap: 14px; }
#fud-party-menu .pvs-col { display: flex; flex-direction: column; gap: 7px; min-height: 0; overflow: hidden; }
#fud-party-menu .pvs-col > .pm-label { padding-left: 0; margin-bottom: -3px; }
#fud-party-menu .pvs-screen { flex: none; }
#fud-party-menu .pvs-screen .pv-art.big { width: 100%; height: 150px; }
#fud-party-menu .pvs-screen .pv-art.big::after { content: "Default · class art"; left: 8px; right: auto; bottom: 6px; padding: 0 7px; border-radius: 99px; font: 800 10px Inter, sans-serif; color: #fff3d6; background: rgba(42,38,32,.7); }
#fud-party-menu .pvs-screen .pv-art.big.custom::after { content: "Custom · this character"; background: rgba(184,116,26,.9); }
#fud-party-menu .pvs-in { font: 700 17px Signika, sans-serif; padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(90,60,34,.45); background: #fffdf6; color: #3b2a19; }
.pv-look { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 2px; }
#fud-party-menu .pvs-gl .pv-look .pm-label { flex-basis: 100%; padding-left: 0; }
.pv-look small { flex-basis: 100%; font: 500 11px/1.3 Inter, sans-serif; color: #7a6248; }
#fud-party-menu .pvs-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
#fud-party-menu .pvs-facts span { display: flex; flex-direction: column; padding: 3px 8px; border-radius: 8px; background: rgba(255,250,235,.7); box-shadow: inset 0 0 0 1px rgba(122,106,85,.3); }
#fud-party-menu .pvs-facts small { font: 800 9.5px Inter, sans-serif; letter-spacing: .1em; text-transform: uppercase; color: #9a7a4a; }
#fud-party-menu .pvs-facts b { font: 700 14px Signika, sans-serif; color: #3b2a19; }
#fud-party-menu .pvs-gl .pv-frule { font-size: 11px; line-height: 1.3; }
#fud-party-menu .pvs-sech { display: flex; align-items: center; margin: 0; }
#fud-party-menu .pvs-gc .pvs-rack { margin-top: auto; }
#fud-party-menu .pvs-gr .pm-tabs { flex: none; }
#fud-party-menu .pvs-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 7px; padding: 2px 4px; flex: none; }
#fud-party-menu .pvs-lib { position: relative; aspect-ratio: 1; padding: 3px; box-sizing: border-box; cursor: pointer; border-radius: 8px; background: #2a2620; box-shadow: 0 0 0 1px #8a7457; }
#fud-party-menu .pvs-lib img { width: 100%; height: 100%; object-fit: contain; border-radius: 5px; pointer-events: none; }
#fud-party-menu .pvs-lib[data-pvd] { touch-action: none; cursor: grab; }
#fud-party-menu .pvs-lib i { position: absolute; right: -3px; top: -3px; width: 9px; height: 9px; border-radius: 50%; }
#fud-party-menu .pvs-lib.on { box-shadow: 0 0 0 2px var(--gold); } #fud-party-menu .pvs-lib.on i { background: var(--gold); box-shadow: 0 0 0 1.5px #fffaf0; }
#fud-party-menu .pvs-lib.dis i { background: #b8a98e; box-shadow: 0 0 0 1.5px #fffaf0; }
#fud-party-menu .pvs-lib.lock { opacity: .35; filter: grayscale(1); }
#fud-party-menu .pvs-lib.offf::after { content: ""; position: absolute; inset: 0; border-radius: 8px; background: linear-gradient(135deg, transparent 46%, rgba(192,80,58,.75) 47% 53%, transparent 54%); }
#fud-party-menu .pvs-lib.sel { outline: 2.5px solid #b8741a; outline-offset: 2px; }
#fud-party-menu .pvs-lib:hover { box-shadow: 0 0 0 2px var(--gold), 0 0 10px rgba(232,164,58,.55); }
#fud-party-menu .pvs-selbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 10px; background: rgba(255,250,235,.75); box-shadow: inset 0 0 0 1px rgba(122,106,85,.35); }
#fud-party-menu .pvs-selbar > img { width: 38px; height: 38px; flex: none; border-radius: 6px; background: #2a2620; padding: 2px; box-sizing: border-box; }
#fud-party-menu .pvs-selbar > span:not(.pvs-acts) { display: flex; flex-direction: column; min-width: 0; flex: 1; }
#fud-party-menu .pvs-selbar b { font: 700 16px Signika, sans-serif; color: #8a2418; }
#fud-party-menu .pvs-selbar small { font: 600 11px Inter, sans-serif; color: #7a6248; }
#fud-party-menu .pvs-acts { display: flex; gap: 5px; flex: 1 0 100%; justify-content: flex-end; }
#fud-party-menu .pvs-gr .pv-optrow { margin: 0; }
#fud-party-menu .pvs-rules { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; font: 600 11.5px Inter, sans-serif; color: #4a6a3a; overflow: auto; min-height: 0; }
#fud-party-menu .pvs-rules li { display: flex; gap: 7px; align-items: center; }
#fud-party-menu .pvs-rules li i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #5a9a4a; }
#fud-party-menu .pvs-rules li.no { color: #b02a18; font-weight: 800; } #fud-party-menu .pvs-rules li.no i { background: #d0402a; }
#fud-party-menu .pvs-gr .pv-learn { margin: 0; }
.pvs-tip { position: fixed; z-index: 10000; width: 300px; box-sizing: border-box; pointer-events: none; opacity: 0; transform: translateY(4px) scale(.97); transition: opacity .12s, transform .12s;
  left: 0; top: 0; padding: 9px 11px 10px; border-radius: 10px; color: #3a3228; font: 500 12.5px Inter, sans-serif;
  background: linear-gradient(180deg, #fbf6ea, #efe5cf); box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 0 0 2px #2a2620, 0 0 0 3.5px #b7935a, 0 8px 22px rgba(0,0,0,.45); }
.pvs-tip.on { opacity: 1; transform: none; }
.pvs-tip.on { transition: opacity .12s, transform .28s cubic-bezier(.3,1.6,.5,1); }
.pvs-tiph { display: flex; gap: 9px; align-items: center; padding-bottom: 6px; border-bottom: 1px solid rgba(92,66,30,.25); }
.pvs-tiph img { width: 38px; height: 38px; border-radius: 6px; background: #2a2620; padding: 2px; box-sizing: border-box; }
.pvs-tiph span { display: flex; flex-direction: column; }
.pvs-tiph b { font: 700 17px Signika, sans-serif; color: #3b2a19; }
.pvs-tiph small { font: 600 11px Inter, sans-serif; color: #7a6248; }
.pvs-tipst { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; margin: 6px 0 0; }
.pvs-tipst span { display: flex; flex-direction: column; }
.pvs-tipst span:nth-child(3) { grid-column: span 2; }
.pvs-tipst small { font: 800 9.5px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #9a7a4a; }
.pvs-tipst b { font: 700 13px Inter, sans-serif; color: #3a3228; }
.pvs-tipo { margin-top: 5px; color: #b8741a; font-weight: 700; }
.pvs-tipf { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
.pvs-tipf i { font: 700 10.5px Inter, sans-serif; font-style: normal; color: #8a2418; padding: 0 7px; border-radius: 99px; background: #ffe1dc; box-shadow: inset 0 0 0 1px #d0705a; }
.pvs-tip p { margin: 6px 0 0; font: 400 12px/1.42 Inter, sans-serif; color: #4a3f32; }
.pvs-sock.armor { z-index: 3; }
/* ── r6: battle panel FILL in cyber blue (user 12-15: r5 steel fill liked, "go for like a cyber blue theming").
   Header (.pv-top), the dark + gold outline ring and the Garage (#fud-party-menu) are untouched. r5 steel = pilot-hud-slots.r5-steel.css */
#fu-pilot-root .pv-panel.pvs-panel { --cy: #5fe0ff;
  background: linear-gradient(rgba(95,224,255,.06) 1px, transparent 1px) 0 0 / 18px 18px, linear-gradient(90deg, rgba(95,224,255,.06) 1px, transparent 1px) 0 0 / 18px 18px,
    radial-gradient(120% 90% at 30% 0%, rgba(40,140,255,.28), transparent 60%), linear-gradient(180deg, #0f2f55 0, #0a2142 45%, #061530 100%); color: #e4f6ff; }
#fu-pilot-root .pvs-panel .pvs-defs span { background: linear-gradient(#04101f, #071a30); box-shadow: inset 0 0 0 1px rgba(95,224,255,.45), 0 0 8px rgba(95,224,255,.15); }
#fu-pilot-root .pvs-panel .pvs-defs small { color: #7fe6ff; }
#fu-pilot-root .pvs-panel .pvs-defs b, #fu-pilot-root .pvs-panel .pvs-defs b.sm { color: #f0fbff; text-shadow: 0 0 8px rgba(95,224,255,.45); }
#fu-pilot-root .pvs-panel .pvs-sil { background: radial-gradient(circle at 50% 45%, #1d5a92, #0d3360 70%); box-shadow: inset 0 0 0 1px rgba(95,224,255,.55), inset 0 0 18px rgba(95,224,255,.18); }
#fu-pilot-root .pvs-panel .pvs-svg .sh { opacity: .9; } #fu-pilot-root .pvs-panel .pvs-svg .s { fill: #041024; stroke: #041024; }
#fu-pilot-root .pvs-panel .pvs-svg .rim { opacity: .9; } #fu-pilot-root .pvs-panel .pvs-svg .r { fill: #5fe0ff; stroke: #5fe0ff; stroke-width: 7; filter: drop-shadow(0 0 4px rgba(95,224,255,.8)); }
#fu-pilot-root .pvs-panel .pvs-rack { background: rgba(4,16,36,.6); box-shadow: inset 0 0 0 1px rgba(95,224,255,.35); }
#fu-pilot-root .pvs-panel .pv-fx { background: rgba(4,16,36,.7); color: #dff6ff; box-shadow: inset 0 0 0 1px rgba(95,224,255,.5); }
#fu-pilot-root .pvs-panel .pv-fx.act { background: rgba(255,176,46,.2); color: #ffe6b8; box-shadow: inset 0 0 0 1px rgba(255,176,46,.65); }
#fu-pilot-root .pvs-panel .pv-fx.heart { background: rgba(255,90,122,.22); color: #ffe0e6; box-shadow: inset 0 0 0 1px rgba(255,90,122,.6); }
#fu-pilot-root .pvs-panel .pv-empty, #fu-pilot-root .pvs-panel .pv-msg, #fu-pilot-root .pvs-panel .pv-gh, #fu-pilot-root .pvs-panel .pvs-noff { color: #9fd6ea; }
#fu-pilot-root .pvs-panel .pvs-rack, #fu-pilot-root .pvs-panel .pvs-rack * { --lbl: #9fd6ea; }

@media (prefers-reduced-motion: reduce) { #fu-pilot-root *, #fud-party-menu .pvs-garage *, .pv-ghost, .pvs-tip { animation: none !important; transition: none !important; } }
`;
