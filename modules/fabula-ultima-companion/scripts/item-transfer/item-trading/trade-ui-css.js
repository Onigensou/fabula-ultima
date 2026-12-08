// Trade window skin. The party menu's own skin (menuCss) is injected under
// #fud-trade first; these rules are the trade parts on top of it.
//
// PORTED FROM THE APPROVED MOCKUP (round 5, 2026-12-07,
// https://claude.ai/artifact/QjQ9kMUQ69Cjo2dqyWE2wV). Every size below is the
// mockup's final computed value at 1920x1080, 1:1. Change them here only, and
// compare against the mockup when you do.

export const SIZE = {
  win: 640,        // trade window width
  bag: 410,        // bag window width
  bagCols: 7,      // grid columns
  rows: 8,         // items per side
  tip: 340,        // item card width
  lockMs: 2000,    // must match trade-rules LOCK_MS (the host enforces it)
};

export const POS0 = { bag: { x: 300, y: 200 }, win: { x: 740, y: 200 } };   // first-open spots (1920x1080)

export const DONE_CSS = (R) => `
${R} .tr-rcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;padding:4px 2px}
${R} .tr-rhead{display:flex;align-items:center;gap:8px;margin-bottom:4px}
${R} .tr-rhead .pm-portrait{width:28px;height:28px}
${R} .tr-rhead b{font-size:12px;color:var(--ink-soft);text-transform:uppercase;letter-spacing:.05em}
${R} .tr-rlist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
${R} .tr-rlist li{display:flex;align-items:center;gap:7px;font-size:14px;padding:2px 4px;border-radius:6px;background:rgba(59,42,25,.05)}
${R} .tr-rlist img{width:20px;height:20px;object-fit:contain;flex:0 0 auto;border:0}
${R} .tr-rlist span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${R} .tr-rlist b{font-size:12px;font-variant-numeric:tabular-nums;color:var(--ink-soft)}
${R} .tr-rlist em{font-size:11px;color:var(--ink-soft);font-style:italic;font-weight:400;margin:0}
`;

export const tradeCss = (R) => `
${R}{pointer-events:none;z-index:9990;background:none}
${R} > *{pointer-events:auto}
${R} > .tr-tip{pointer-events:none}
${R} img{border:0}
${R} .pm-portrait img{width:100%;height:100%;object-fit:cover}
${R} .pm-name{font-size:20px;font-weight:700}
${R} .pm-picker{left:50%;top:50%;transform:translate(-50%,-50%);max-height:600px}
${R} .tr-modal{z-index:21}
${R} .is-new{animation:trglow 1.1s ease-in-out 3;background:rgba(255,214,102,.45);border-radius:8px}
@keyframes trglow{50%{background:rgba(255,214,102,.85);box-shadow:0 0 0 2px #d39a1e}}
${R} .rar-u{color:#2f7a3a}
${R} .rar-r{color:#2a5db0}
${R} .rar-l{color:#b8610f}

/* both windows: free, dragged by the title strip */
${R} .tr-float{position:absolute;margin:0}
${R} .tr-wbar{display:flex;align-items:center;gap:10px;padding-bottom:4px;border-bottom:1px solid rgba(80,52,30,.22);cursor:move;touch-action:none;user-select:none}
${R} .tr-wbar .pm-label{padding-left:0}
${R} .tr-grip{color:var(--ink-dim);font-size:13px}
${R} .tr-pin{margin-left:8px;font-size:11px;color:var(--ink-dim)}

/* trade window */
${R} .tr-w{width:${SIZE.win}px;display:flex;flex-direction:column;gap:6px;padding:8px 12px 10px}
${R} .tr-wtitle{font-size:15px;font-weight:700}
${R} .tr-wtitle i{font-size:14px;color:var(--gold-3);margin:0 6px}
${R} .tr-cx{margin-left:auto;padding:1px 7px}
${R} .tr-wbody{display:grid;grid-template-columns:minmax(0,1fr) 22px minmax(0,1fr);align-items:start;gap:0 6px}
${R} .tr-wswap{align-self:start;margin-top:40px;text-align:center;font-size:16px;color:var(--gold-3)}
${R} .tr-wcol{display:flex;flex-direction:column;gap:4px;padding:2px 4px}
${R} .tr-whead{display:flex;align-items:center;gap:8px;padding-bottom:3px;border-bottom:1px solid rgba(80,52,30,.18)}
${R} .tr-whead .pm-portrait{width:26px;height:26px}
${R} .tr-whead .pm-name{font-size:14px;line-height:1.1}
${R} .tr-whead .pm-sub{font-size:11px}
${R} .tr-wwho{min-width:0}
${R} .tr-stamp{margin-left:auto;font-size:11px;font-weight:700;color:var(--ink-soft);white-space:nowrap}
${R} .tr-stamp.is-on{color:#fff;background:linear-gradient(#5fa86b,#2f6f3c);border-radius:999px;padding:1px 10px;box-shadow:0 0 0 2px rgba(47,111,60,.3)}
${R} .tr-stamp i{margin-right:4px}
${R} .tr-wlist{display:flex;flex-direction:column;gap:1px;min-height:96px;border-radius:6px}
${R} .tr-wlist .tr-row{position:relative;height:23px;flex:0 0 auto}
${R} .tr-wlist .tr-row[draggable]{cursor:grab}
${R} .tr-wlist .pm-skill{padding:0 5px;gap:5px}
${R} .tr-wlist .pm-skill-name{font-size:13px}
${R} .tr-wlist img{width:18px!important;height:18px!important;object-fit:contain}
${R} .tr-wlist .pm-qty{font-size:11px}
${R} .tr-x{opacity:0;color:var(--accent);margin-left:2px;font-size:11px}
${R} .pm-hit:hover .tr-x{opacity:1}
${R} .tr-none{color:var(--ink-dim);font-style:italic;padding:6px 4px}
${R} .tr-wlist .tr-none{font-size:12px}
${R} .tr-wline{display:flex;align-items:center;gap:10px;min-height:24px;font-size:12px;border-top:1px solid rgba(80,52,30,.18);padding-top:3px}
${R} .tr-zrow{display:inline-flex;align-items:center;gap:4px;font-size:14px;padding:0}
${R} .tr-zrow b{font-variant-numeric:tabular-nums}
${R} .tr-zrow em{font-style:normal;color:var(--ink-soft)}
${R} .tr-zrow .pm-btn{margin-left:6px;padding:0 7px;font-size:11px}
${R} .tr-wline .pm-zicon{width:16px;height:16px}
${R} .tr-val{margin-left:auto;font-size:11px;color:var(--ink-soft);white-space:nowrap}
${R} .tr-val b{font-variant-numeric:tabular-nums}
${R} .tr-cnt{margin-left:auto;font-size:11px;font-weight:700;color:var(--ink-soft);font-variant-numeric:tabular-nums}
${R} .tr-val + .tr-cnt{margin-left:8px}
${R} .tr-lock{font-size:12px;font-weight:700;color:#8b0000;background:rgba(139,0,0,.08);border-radius:8px;padding:4px 8px;box-shadow:inset 0 0 0 1px rgba(139,0,0,.3)}
${R} .tr-lock i{margin-right:6px}
${R} .tr-foot{display:flex;align-items:center;gap:8px;margin-top:auto}
${R} .tr-rule{flex:1 1 auto;font-size:11px;color:var(--ink-soft)}
${R} .tr-foot .pm-btn{font-size:12px;padding:2px 10px;white-space:nowrap;flex:0 0 auto}
${R} .tr-go{font-size:13px!important;min-width:104px;padding:3px 12px!important}
${R} .tr-go i{margin-right:6px}

/* bag window */
${R} .tr-bag{width:${SIZE.bag}px;display:flex;flex-direction:column;gap:6px;padding:12px 14px;max-height:660px}
${R} .tr-bagz{margin-left:auto;display:inline-flex;align-items:center;gap:4px}
${R} .tr-bagtools{display:flex;gap:8px;align-items:center}
${R} .tr-search{flex:1;display:flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.55);box-shadow:inset 0 0 0 1px rgba(80,52,30,.35),inset 0 1px 3px rgba(59,42,25,.2)}
${R} .tr-search i{color:var(--ink-soft);font-size:13px}
${R} .tr-search input{flex:1;border:0;background:none;outline:0;font:15px Signika,sans-serif;color:var(--ink);min-height:26px;height:26px;padding:0;box-shadow:none}
${R} .tr-search:focus-within{box-shadow:inset 0 0 0 2px var(--gold-2)}
${R} .tr-modes{display:flex;gap:3px}
${R} .tr-modes .pm-btn{padding:3px 9px;opacity:.6}
${R} .tr-modes .pm-btn.is-on{opacity:1;box-shadow:0 0 0 2px var(--gold-3)}
${R} .tr-bag .pm-tabs{padding-left:4px;gap:4px 11px}
${R} .tr-bag .pm-tab{font-size:13px}
${R} .tr-bagbody{max-height:440px;overflow:auto;border-radius:10px;padding:4px}
${R} .tr-onecol{grid-template-columns:minmax(0,1fr);padding-left:4px}
${R} .tr-onecol .pm-skill img{width:26px;height:26px;object-fit:contain}
${R} .tr-off{margin-left:auto;font-size:11px;font-weight:700;color:#5c421e;background:linear-gradient(#fff7d5,#e2c46e);border:1px solid rgba(120,86,40,.45);border-radius:999px;padding:0 7px;white-space:nowrap}
${R} .tr-off+.pm-qty{margin-left:6px}
${R} .tr-lk{font-size:11px;color:var(--ink-soft)}
${R} .tr-gridbag{display:grid;grid-template-columns:repeat(${SIZE.bagCols},minmax(0,1fr));gap:5px}
${R} .tr-cell{position:relative;aspect-ratio:1;overflow:hidden;border-radius:8px;background:linear-gradient(180deg,rgba(59,42,25,.10),rgba(59,42,25,.20));box-shadow:inset 0 0 0 1px rgba(80,52,30,.38),inset 0 2px 4px rgba(59,42,25,.18);cursor:grab}
${R} .tr-cell img{position:absolute;left:11%;top:11%;width:78%;height:78%;object-fit:contain;pointer-events:none}
${R} .tr-cell:not(.is-empty):hover{box-shadow:inset 0 0 0 2px var(--gold-2),0 0 8px rgba(202,164,77,.6)}
${R} .tr-cq{position:absolute;right:3px;bottom:0;font:700 13px Signika,sans-serif;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000,0 1px 2px #000}
${R} .tr-ce{position:absolute;left:2px;top:2px;font-size:10px}
${R} .tr-ck{position:absolute;left:4px;top:4px;font-size:10px;color:var(--ink-soft)}
${R} .tr-co{position:absolute;right:2px;top:2px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;font:700 10px/16px Signika,sans-serif;font-style:normal;text-align:center;color:#5c421e;background:linear-gradient(#fff7d5,#e2c46e);border:1px solid rgba(120,86,40,.55)}
${R} .tr-cell.is-locked{cursor:not-allowed}
${R} .tr-cell.is-locked img{opacity:.4;filter:grayscale(.8)}
${R} .tr-cell.is-empty{background:rgba(59,42,25,.05);box-shadow:inset 0 0 0 1px rgba(80,52,30,.14);cursor:default}
${R} .tr-baghint{position:static;font-size:12px;color:var(--ink-soft);text-shadow:none;margin-top:2px;padding:0 4px}

/* drag and drop */
${R}.from-bag [data-drop="mine"]{border-radius:8px;box-shadow:0 0 0 2px rgba(202,164,77,.55);background:rgba(202,164,77,.08)}
${R}.from-mine [data-drop="bag"]{border-radius:8px;box-shadow:0 0 0 2px rgba(202,164,77,.55)}
${R} [data-drop].is-over{background:rgba(202,164,77,.25);box-shadow:0 0 0 2px var(--gold-3)!important}

/* item card on hover */
${R} .tr-tip{position:fixed;z-index:60;width:${SIZE.tip}px;padding:10px 14px;pointer-events:none;font-size:13px;transform:none}
${R} .tr-tip .pm-detail-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}
${R} .tr-tip .pm-detail-head img{width:34px;height:34px;object-fit:contain}
${R} .tr-tip .pm-detail-name{font-size:18px}
${R} .tr-tip .pm-facts{margin:4px 0 6px}
${R} .tr-tip .pm-desc{font-size:13px;line-height:1.4;border-top:1px solid rgba(80,52,30,.25);padding-top:6px}
${R} .tr-tip .pm-desc ul{margin:0;padding-left:16px}
${R} .tr-tip .pm-desc p{margin:0 0 4px}
${R} .tr-tipwhy{font-weight:700;color:#8b0000;font-size:12px;margin-bottom:4px}
${R} .tr-tipcarry{margin-top:6px;padding-top:5px;border-top:1px dotted rgba(80,52,30,.3);font-weight:700;color:var(--ink-soft);font-size:12px}
${R} .tr-tipwhy i,${R} .tr-tipcarry i{margin-right:6px}

/* Trade with… picker */
${R} .tr-pickwin{width:440px}
${R} .tr-as{display:flex;align-items:center;gap:8px;padding:2px 4px 6px;flex-wrap:wrap}
${R} .tr-as .pm-pchip{width:36px;height:36px;cursor:pointer}
${R} .tr-as .pm-pchip.is-gm{display:grid;place-items:center;font-size:15px;color:var(--gold-3)}
${R} .pm-pick{display:flex;align-items:center;gap:10px;position:relative;cursor:pointer}
${R} .pm-pick .pm-portrait{width:32px;height:32px}

/* request / waiting card (top of the screen) */
${R} .tr-req{position:absolute;left:50%;top:72px;transform:translateX(-50%);width:430px;display:flex;align-items:center;gap:14px}
${R} .tr-req .pm-portrait.tr-pp{width:56px;height:56px}
${R} .tr-reqb{flex:1;min-width:0}
${R} .tr-reqb .pm-label{padding-left:0}
${R} .tr-reqbtn{display:flex;gap:8px;margin-top:8px}
${R} .tr-ring{width:46px;height:46px;align-self:flex-start;flex:0 0 auto}
${R} .tr-ring circle{fill:none;stroke:rgba(80,52,30,.2);stroke-width:3}
${R} .tr-ring circle.on{stroke:var(--gold-2);transform:rotate(-90deg);transform-origin:50% 50%}
${R} .tr-ring text{font:700 11px Signika,sans-serif;fill:var(--ink);text-anchor:middle}

/* early endings and refusals */
${R} .tr-notes{position:absolute;left:50%;top:72px;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none}
${R} .tr-note{width:430px;padding:9px 14px;font-weight:700;font-size:14px}
${R} .tr-note i{color:var(--accent);margin-right:8px}
${R} .tr-note.is-ok i{color:#2f6f3c}

/* Trade complete */
${R} .tr-done{width:520px}
${R} .tr-done .pm-label i{color:#2f6f3c;margin-right:4px}
${R} .tr-rnote{font-size:12px;color:var(--ink-soft);margin:8px 2px 0}
${DONE_CSS(R)}
@media(prefers-reduced-motion:reduce){${R} .is-new{animation:none}}
`;

/** The whispered chat receipt: the Trade complete box's list, on the chat card. */
export const receiptCss = () => `
.fu-trade-receipt{background:linear-gradient(180deg,#f6ebd3,#e7d3b1);border:2px solid #6f5a46;border-radius:8px;padding:8px 10px;color:#3b2a19;font-family:Signika,sans-serif;
  --ink-soft:#704a1d}
.fu-trade-receipt .fu-trade-rc-head{font-weight:700;border-bottom:1px solid rgba(80,52,30,.3);padding-bottom:5px;margin-bottom:5px}
.fu-trade-receipt .fu-trade-rc-head i{color:#9a7a2b;margin-right:6px}
.fu-trade-receipt .fu-trade-rc-side{margin:4px 0}
.fu-trade-receipt .fu-trade-rc-side > b{display:block;font-size:11px;color:#704a1d;text-transform:uppercase;letter-spacing:.05em;margin-bottom:2px}
.fu-trade-receipt .fu-trade-rc-fail{font-size:12px;color:#8b0000;font-weight:700;margin-top:6px}
${DONE_CSS(".fu-trade-receipt")}
.fu-trade-receipt .tr-rlist li{background:rgba(59,42,25,.06)}
`;
