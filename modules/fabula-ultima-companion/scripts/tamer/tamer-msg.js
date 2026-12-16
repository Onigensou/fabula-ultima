/**
 * Tamer — the battle's stage message window for Negotiate (approved r2: "the creature talks in the game's message window";
 * tm-pay-where: Pay / Refuse are answered in it). The approved move drives it on every client at playback time
 * (moves/dl/tamer-game.js → FUCompanion.api.tamer.stageMsg(op, data)):
 *   open   { name, att, rgb, clock }   the panel slides in (dark glass, brass rule, the attitude's colour edge, name tab, 4 clock pips)
 *   say    { text, charMs }            one box types on; a still brass marker shows when it has finished (no blinking)
 *   clock  { filled, full }            a pip lights up
 *   choice { opts, hold }              the answer rows show (read-only on every client but the one that answers)
 *   picked { ans }                     the picked row flashes once
 *   close                              the panel slides out
 * askChoice({ spec }) (the remote pick TAMER_PAY on the Tamer's player, or the GM): makes the rows live and resolves
 * { pay: true | false }. Pay is greyed when the Tamer can't pay (HP would drop to 0, not enough MP / IP / zenit): the reason
 * shows in our own tooltip panel. If the window isn't up (no animation, fast-forward), it opens on its own with the price.
 */
const ID = "fu-tamer-msg";
const CSS_ID = "fu-tamer-msg-css";
const S = { el: null, txt: null, pips: [], rows: null, timer: null, ask: null, rgb: "255,178,64" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const RGB = { eager: "255,178,64", angry: "232,56,72", sneaky: "168,104,255", scared: "140,212,255" };
const RES_LABEL = { mp: "MP", hp: "HP", zenit: "zenit", ip: "IP" };
const RES_CLASS = { mp: "fu-tm-k-mp", hp: "fu-tm-k-hp", zenit: "fu-tm-k-z", ip: "fu-tm-k-ip" };

function css() {
  if (document.getElementById(CSS_ID)) return;
  const st = document.createElement("style"); st.id = CSS_ID;
  st.textContent = `
#${ID}{position:fixed;left:50%;bottom:27.5vh;width:min(60vw,1150px);height:14vh;min-height:118px;transform:translate(-50%,18px);opacity:0;z-index:96;pointer-events:none;
 transition:opacity .22s cubic-bezier(.2,.8,.3,1),transform .22s cubic-bezier(.2,.8,.3,1);font-family:'Trebuchet MS','Segoe UI',sans-serif}
#${ID}.on{opacity:1;transform:translate(-50%,0)}
#${ID} .tm-bg{position:absolute;inset:0;background:linear-gradient(180deg,rgba(22,16,28,.95),rgba(10,8,16,.95));clip-path:polygon(18px 0,100% 0,100% calc(100% - 18px),calc(100% - 18px) 100%,0 100%,0 18px)}
#${ID} .tm-rule{position:absolute;inset:0;border:2px solid rgba(214,170,90,.95);clip-path:polygon(18px 0,100% 0,100% calc(100% - 18px),calc(100% - 18px) 100%,0 100%,0 18px);box-shadow:inset 0 0 0 5px rgba(10,8,16,.95),inset 0 0 0 6px rgba(214,170,90,.35)}
#${ID} .tm-edge{position:absolute;left:0;top:18px;bottom:0;width:5px;background:rgb(var(--tm-rgb))}
#${ID} .tm-tab{position:absolute;left:26px;top:-22px;height:30px;padding:0 22px 0 16px;background:rgba(14,10,20,.97);border-top:2px solid rgba(214,170,90,.95);border-left:6px solid rgb(var(--tm-rgb));transform:skewX(-14deg);display:flex;align-items:center}
#${ID} .tm-tab span{transform:skewX(14deg);font-weight:600;font-size:17px;letter-spacing:.06em;color:rgb(240,230,205)}
#${ID} .tm-pip{position:absolute;top:12px;width:12px;height:12px;transform:rotate(45deg);border:1.5px solid rgba(214,170,90,.9);background:rgba(0,0,0,.4);transition:background .2s,box-shadow .3s}
#${ID} .tm-pip.lit{background:rgb(var(--tm-rgb));box-shadow:0 0 8px rgba(var(--tm-rgb),1);animation:fu-tm-pop .36s cubic-bezier(.3,1.6,.5,1)}
@keyframes fu-tm-pop{from{transform:rotate(45deg) scale(1.7)}to{transform:rotate(45deg) scale(1)}}
#${ID} .tm-txt{position:absolute;left:34px;right:130px;top:26px;font-size:23px;line-height:1.45;color:rgb(255,250,236);text-shadow:0 2px 0 rgba(0,0,0,.6)}
#${ID} .tm-mark{position:absolute;right:26px;bottom:20px;width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-top:10px solid rgb(214,170,90);opacity:0}
#${ID} .tm-mark.on{opacity:1}
#${ID} .tm-rows{position:absolute;right:18px;bottom:calc(100% + 10px);min-width:170px;padding:8px 0;background:rgba(14,10,20,.96);border:2px solid rgba(214,170,90,.95);opacity:0;transform:translateY(8px);transition:opacity .16s,transform .16s}
#${ID} .tm-rows.on{opacity:1;transform:none}
#${ID} .tm-row{position:relative;height:32px;line-height:32px;padding:0 16px 0 34px;font-weight:600;font-size:19px;color:rgb(240,230,205);white-space:nowrap}
#${ID} .tm-row .tm-cost{font-weight:500;font-size:15px;margin-left:10px;opacity:.9}
#${ID} .tm-row.cur::before{content:"";position:absolute;left:12px;top:9px;border-top:7px solid transparent;border-bottom:7px solid transparent;border-left:11px solid rgb(var(--tm-rgb))}
#${ID} .tm-row.off{color:rgba(240,230,205,.35)}
#${ID} .tm-row.picked{background:rgba(var(--tm-rgb),.25)}
#${ID}.live .tm-rows{pointer-events:auto}
#${ID}.live .tm-row:not(.off){cursor:pointer}
#${ID}.live .tm-row:not(.off):hover{background:rgba(var(--tm-rgb),.18)}
#${ID} .tm-wait{position:absolute;right:18px;bottom:calc(100% + 14px);font-size:14px;color:rgba(240,230,205,.75);font-style:italic}
.fu-tm-tip{position:fixed;z-index:100;max-width:280px;padding:8px 11px;background:rgba(14,10,20,.97);border:1.5px solid rgba(214,170,90,.9);color:rgb(240,230,205);font:500 14px/1.4 'Trebuchet MS','Segoe UI',sans-serif;pointer-events:none}
.fu-tm-k-mp{color:#6fb8ff}.fu-tm-k-hp{color:#ff6a6a}.fu-tm-k-z{color:#f2cf5b}.fu-tm-k-ip{color:#7fdc9a}`;
  document.head.appendChild(st);
}

function build(name, att, clock) {
  css(); close(true);
  const rgb = RGB[att] ?? (typeof att === "string" && /\d+,\d+,\d+/.test(att) ? att : RGB.eager);
  const el = document.createElement("div"); el.id = ID; el.style.setProperty("--tm-rgb", rgb);
  el.innerHTML = `<div class="tm-bg"></div><div class="tm-rule"></div><div class="tm-edge"></div><div class="tm-tab"><span>${esc(name)}</span></div>
    ${[0, 1, 2, 3].map((i) => `<div class="tm-pip${i < clock ? " lit" : ""}" style="right:${22 + (3 - i) * 20}px"></div>`).join("")}
    <div class="tm-txt"></div><div class="tm-mark"></div>`;
  document.body.appendChild(el);
  S.el = el; S.txt = el.querySelector(".tm-txt"); S.pips = [...el.querySelectorAll(".tm-pip")]; S.rows = null; S.rgb = rgb;
  requestAnimationFrame(() => el.classList.add("on"));
  return el;
}
function say(text, charMs = 26) {
  if (!S.el) return;
  clearInterval(S.timer);
  const mark = S.el.querySelector(".tm-mark"); mark?.classList.remove("on");
  const t = String(text ?? ""); let i = 0; S.txt.textContent = "";
  S.timer = setInterval(() => { i += 1; S.txt.textContent = t.slice(0, i); if (i >= t.length) { clearInterval(S.timer); mark?.classList.add("on"); } }, Math.max(8, Number(charMs) || 26));
}
function close(now = false) {
  clearInterval(S.timer);
  const el = S.el ?? document.getElementById(ID); S.el = null; S.rows = null;
  if (!el) return;
  if (now) { el.remove(); return; }
  el.classList.remove("on"); setTimeout(() => el.remove(), 260);
}
function tip(target, html) {
  let t = null;
  target.addEventListener("mouseenter", () => { t = document.createElement("div"); t.className = "fu-tm-tip"; t.innerHTML = html; document.body.appendChild(t);
    const r = target.getBoundingClientRect(); t.style.left = `${Math.max(8, r.left)}px`; t.style.top = `${Math.max(8, r.top - t.offsetHeight - 8)}px`; });
  target.addEventListener("mouseleave", () => { t?.remove(); t = null; });
}
/** the answer rows (read-only); askChoice turns them live */
function rows(opts = ["Pay", "Refuse"]) {
  if (!S.el) return null;
  if (S.rows) return S.rows;
  const box = document.createElement("div"); box.className = "tm-rows";
  box.innerHTML = opts.map((o, i) => `<div class="tm-row${i === 0 ? " cur" : ""}" data-i="${i}">${esc(o)}</div>`).join("");
  S.el.appendChild(box); S.rows = box;
  requestAnimationFrame(() => box.classList.add("on"));
  return box;
}
function picked(ans) {
  const box = S.rows; if (!box) return;
  const i = ans === "pay" ? 0 : 1;
  box.querySelectorAll(".tm-row").forEach((r, k) => { r.classList.toggle("cur", k === i); r.classList.toggle("picked", k === i); });
  S.el?.classList.remove("live"); S.el?.querySelector(".tm-wait")?.remove();
}

/** the move's ops (every client, playback time) */
export function stageMsg(op, d = {}) {
  try {
    if (op === "open") build(d.name ?? "", d.att ?? "eager", Number(d.clock) || 0);
    else if (op === "say") say(d.text, d.charMs);
    else if (op === "clock") { const p = S.pips[(Number(d.filled) || 1) - 1]; p?.classList.add("lit"); if (d.full) S.pips.forEach((q) => q.classList.add("lit")); }
    else if (op === "choice") { rows(d.opts); S.ask?.attach?.(); }
    else if (op === "picked") picked(d.ans);
    else if (op === "close") close();
  } catch (e) { console.warn("[FU Tamer msg]", e); }
}

/**
 * The Tamer answers. spec: { tamer, creature, attitude, price: { res, amount, label }, can, reason }. → { pay }
 * externalCancel(fn): the remote-pick host's cancel hook (timeout / the GM takes over) → resolves { pay: false }.
 */
export function askChoice({ spec = {}, externalCancel = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (pay) => { if (done) return; done = true; S.ask = null; picked(pay ? "pay" : "refuse"); resolve({ pay: !!pay });
      setTimeout(() => { if (!S.rows || standalone) close(); }, standalone ? 700 : 0); };
    let standalone = false;
    const attach = () => {
      const box = rows(["Pay", "Refuse"]); if (!box || done) return;
      S.el.classList.add("live");
      const [pay, ref] = box.querySelectorAll(".tm-row");
      const p = spec.price ?? {};
      if (p.amount) pay.innerHTML = `Pay<span class="tm-cost ${RES_CLASS[p.res] ?? ""}">${esc(p.amount)} ${esc(RES_LABEL[p.res] ?? p.label ?? "")}</span>`;
      if (!spec.can) { pay.classList.add("off"); pay.classList.remove("cur"); ref.classList.add("cur"); tip(pay, esc(spec.reason ?? "You can't pay this.")); }
      else pay.addEventListener("click", () => finish(true));
      ref.addEventListener("click", () => finish(false));
      for (const r of [pay, ref]) r.addEventListener("mouseenter", () => { if (r.classList.contains("off")) return; box.querySelectorAll(".tm-row").forEach((x) => x.classList.toggle("cur", x === r)); });
    };
    S.ask = { attach };
    try { externalCancel?.(() => finish(false)); } catch { /* */ }
    if (S.rows) attach();
    else {
      // the move shows the rows at its choice beat; if no window is up soon (no animation / fast-forward), open our own
      setTimeout(() => {
        if (done || S.rows) return;
        if (!S.el) { standalone = true; build(spec.creature ?? "", spec.attitude ?? "eager", 4); say(`${spec.creature ?? "It"} wants its price.`, 18); }
        attach();
      }, S.el ? 6000 : 400);
    }
  });
}
export const _test = { S };
