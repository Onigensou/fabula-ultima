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
 * Negotiate r3 (tm_talk, approved mockup BmS4o3a7WnrKnVb3Zh2PJU):
 *   ask    { opts, kind, hook }        the answer rows for the creature's question (kind "ask") or a critical (kind "crit")
 *   picked { pick }                    the picked row (by index) flashes, the rows go
 *   check  { a, b, bonus, total, dl, tier, sections, ms } the card's roll replayed: the dice tumble and land, the total vs DL, the stamp
 *   drain  { filled }                  a lit pip drains (fumble)
 *   gm     { hook }                    "Do Something Else...": a GM's Continue (GM clients only) releases the hook
 * askRows({ spec }) (remote pick TAMER_ASK on the Tamer's player, or here): makes the ask rows live → { pick }.
 * askChoice({ spec }) (the remote pick TAMER_PAY on the Tamer's player, or the GM): makes the rows live and resolves
 * { pay: true | false }. Pay is greyed when the Tamer can't pay (HP would drop to 0, not enough MP / IP / zenit): the reason
 * shows in our own tooltip panel. If the window isn't up (no animation, fast-forward), it opens on its own with the price.
 */
const ID = "fu-tamer-msg";
const CSS_ID = "fu-tamer-msg-css";
const S = { el: null, txt: null, pips: [], rows: null, rowsKind: null, timer: null, ask: null, askR: null, plate: null, rgb: "255,178,64" };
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
#${ID} .tm-plate{position:absolute;right:22px;top:30px;height:60px;display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;color:rgb(240,230,205);opacity:0;transition:opacity .16s}
#${ID} .tm-plate.on{opacity:1}
#${ID} .tm-die{display:flex;flex-direction:column;align-items:center;width:46px}
#${ID} .tm-die b{width:38px;height:38px;border:2px solid rgba(214,170,90,.95);border-radius:7px;background:rgba(255,250,236,.08);display:flex;align-items:center;justify-content:center;font-size:21px;color:#fff}
#${ID} .tm-die i{font-style:normal;margin-top:3px;font-size:11px;letter-spacing:.06em;opacity:.8}
#${ID} .tm-chip{padding:1px 7px;border-radius:9px;border:1.5px solid currentColor;font-weight:700;font-size:14px}
#${ID} .tm-tot{min-width:34px;text-align:center;font-weight:700;font-size:30px;color:#fff;opacity:0;transform:scale(1.5);transition:opacity .2s,transform .2s cubic-bezier(.3,1.6,.5,1)}
#${ID} .tm-tot.on{opacity:1;transform:none}
#${ID} .tm-stamp{margin-left:6px;padding:3px 10px;border:2px solid;font-weight:800;font-size:15px;letter-spacing:.08em;text-align:center;line-height:1.15;opacity:0;transform:rotate(-6deg) scale(1.6);transition:opacity .22s,transform .22s cubic-bezier(.3,1.6,.5,1)}
#${ID} .tm-stamp.on{opacity:1;transform:rotate(-6deg) scale(1)}
#${ID} .tm-stamp small{display:block;font-weight:600;font-size:11px;letter-spacing:.04em}
#${ID} .tm-pip.drain{animation:fu-tm-drain .42s ease-out}
@keyframes fu-tm-drain{0%{background:rgba(232,56,72,1);box-shadow:0 0 12px rgba(232,56,72,1)}100%{background:rgba(0,0,0,.4);box-shadow:none}}
.fu-tm-gm{position:fixed;right:16px;top:16px;z-index:101;padding:10px 14px;background:rgba(14,10,20,.96);border:2px solid rgba(214,170,90,.95);color:rgb(240,230,205);font:600 15px 'Trebuchet MS',sans-serif}
.fu-tm-gm small{display:block;font-weight:500;font-size:12.5px;opacity:.8;margin:3px 0 8px}
.fu-tm-gm button{padding:4px 14px;border:1.5px solid rgba(214,170,90,.95);background:rgba(214,170,90,.18);color:rgb(240,230,205);font:700 13px 'Trebuchet MS',sans-serif;cursor:pointer;width:auto}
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
function rows(opts = ["Pay", "Refuse"], kind = "pay") {
  if (!S.el) return null;
  if (S.rows && S.rowsKind === kind) return S.rows;
  S.rows?.remove(); S.rowsKind = kind;
  const box = document.createElement("div"); box.className = "tm-rows";
  box.innerHTML = opts.map((o, i) => `<div class="tm-row${i === 0 ? " cur" : ""}" data-i="${i}">${esc(o)}</div>`).join("");
  S.el.appendChild(box); S.rows = box;
  requestAnimationFrame(() => box.classList.add("on"));
  return box;
}
function picked(ans, idx = null) {
  const box = S.rows; if (!box) return;
  const i = Number.isFinite(Number(idx)) && idx !== null ? Number(idx) : ans === "pay" ? 0 : 1;
  if (S.rowsKind !== "pay") { S.rowsKind = null; S.rows = null; setTimeout(() => { box.classList.remove("on"); setTimeout(() => box.remove(), 160); }, 480); }
  box.querySelectorAll(".tm-row").forEach((r, k) => { r.classList.toggle("cur", k === i); r.classList.toggle("picked", k === i); });
  S.el?.classList.remove("live"); S.el?.querySelector(".tm-wait")?.remove();
}

// ── Negotiate r3: the roll plate (the mockup's tnPlate timings: fade 160, tumble, total pop 200, hold × .4, stamp 220, hold × .6)
const STAMP = { fumble: ["FUMBLE", "232,56,72"], miss: ["MISS", "150,150,160"], pass: ["PASS", "214,170,90"], strong: ["PASS", "255,222,150"], crit: ["CRITICAL", "255,222,150"] };
function plate(d = {}) {
  if (!S.el) return;
  unplate();
  const tumble = Number(d.ms?.tumble) || 520, hold = Number(d.ms?.hold) || 900;
  S.txt.textContent = "Negotiation Check"; S.txt.style.opacity = ".75"; S.txt.style.right = "430px";
  const [sw, rgb] = STAMP[d.tier] ?? STAMP.pass, n = Number(d.sections) || 0;
  const sec = n > 0 ? `+${n} section${n === 1 ? "" : "s"}` : n < 0 ? "−1 section" : "no progress";
  const P = document.createElement("div"); P.className = "tm-plate";
  const die = (x) => `<span class="tm-die"><b>?</b><i>${esc(x?.attr)} d${Number(x?.size) || 0}</i></span>`;
  P.innerHTML = `${die(d.a)}<span style="opacity:.7">+</span>${die(d.b)}${(d.bonus ?? []).map((b) => `<span class="tm-chip" style="color:${b.value > 0 ? "#7fdc9a" : "#ff8a8a"}">${b.value > 0 ? "+" : "−"}${Math.abs(b.value)}</span>`).join("")}
    <span style="opacity:.7">=</span><span class="tm-tot">${Number(d.total) || 0}</span><span style="font-size:14px;opacity:.8">vs DL ${Number(d.dl) || 0}</span>
    <span class="tm-stamp" style="border-color:rgb(${rgb});color:rgb(${rgb})">${sw}<small>${sec}</small></span>`;
  S.el.appendChild(P); S.plate = P;
  const faces = [...P.querySelectorAll(".tm-die b")], t0 = performance.now();
  requestAnimationFrame(() => P.classList.add("on"));
  const spin = setInterval(() => { const u = (performance.now() - t0 - 160) / tumble; if (u < 0) return;
    if (u >= .85 || !P.isConnected) { clearInterval(spin); faces[0].textContent = Number(d.a?.v) || 0; faces[1].textContent = Number(d.b?.v) || 0; faces.forEach((f) => (f.style.transform = "")); return; }
    faces[0].textContent = 1 + Math.floor(Math.random() * (Number(d.a?.size) || 6)); faces[1].textContent = 1 + Math.floor(Math.random() * (Number(d.b?.size) || 6));
    faces.forEach((f) => (f.style.transform = `rotate(${Math.sin(u * 40) * 14}deg)`)); }, 50);
  setTimeout(() => { clearInterval(spin); if (!P.isConnected) return; faces[0].textContent = Number(d.a?.v) || 0; faces[1].textContent = Number(d.b?.v) || 0; faces.forEach((f) => (f.style.transform = "")); P.querySelector(".tm-tot")?.classList.add("on"); }, 160 + tumble);
  setTimeout(() => { if (P.isConnected) P.querySelector(".tm-stamp")?.classList.add("on"); }, 160 + tumble + 200 + hold * .4);
}
function unplate() {
  const P = S.plate; S.plate = null;
  if (S.txt) { S.txt.style.right = ""; S.txt.style.opacity = ""; }
  if (P) { P.classList.remove("on"); setTimeout(() => P.remove(), 170); }
}
// "Do Something Else...": the GM's free-narration Continue (GM clients only; the first GM to press it goes on for everyone)
function gmPrompt(hook) {
  if (!hook || !game.user?.isGM) return;
  document.querySelector(".fu-tm-gm")?.remove();
  const box = document.createElement("div"); box.className = "fu-tm-gm";
  box.innerHTML = `GM · Free narration<small>The table plays out what the Tamer did. No bonus either way.</small><button type="button">Continue</button>`;
  document.body.appendChild(box);
  const off = Hooks.once(hook, () => box.remove());
  box.querySelector("button").addEventListener("click", async () => { box.remove(); try { Hooks.off(hook, off); } catch { /* */ }
    (await import("./tamer-play.js")).release(hook, "refuse", { go: true }); }, { once: true });
}
/**
 * The Tamer answers the creature's question (kind "ask") or picks a critical's +2 / Haggle (kind "crit") on the rows the move
 * shows. spec: { mode: "ask" | "crit", hook } → { pick } (the row index). externalCancel: the remote-pick host's cancel → { pick: null }.
 */
export function askRows({ spec = {}, externalCancel = null } = {}) {
  const kind = spec.mode ?? "ask";
  return new Promise((resolve) => {
    let done = false;
    const finish = (pick) => { if (done) return; done = true; if (S.askR?.kind === kind) S.askR = null; S.el?.classList.remove("live"); resolve({ pick }); };
    const attach = (k) => {
      if (done || (k && k !== kind) || S.rowsKind !== kind) return;
      const box = S.rows; if (!box) return;
      S.el.classList.add("live");
      const all = [...box.querySelectorAll(".tm-row")];
      all.forEach((r, i) => { r.addEventListener("click", () => finish(i)); r.addEventListener("mouseenter", () => all.forEach((x) => x.classList.toggle("cur", x === r))); });
    };
    S.askR = { kind, attach };
    onCancel(externalCancel, () => finish(null));
    if (S.rows && S.rowsKind === kind) attach(kind);
    // no talk window at all (no animation): nothing to click; the caller's default answer stands
    else setTimeout(() => { if (!done && !S.el) finish(null); }, 30000);
  });
}

// the remote-pick host's cancel: a thenable (renderLocalPick's close signal) or a register-callback function
function onCancel(ext, fn) {
  try { if (ext && typeof ext.then === "function") ext.then(fn, () => {}); else if (typeof ext === "function") ext(fn); } catch { /* */ }
}

/** the move's ops (every client, playback time) */
export function stageMsg(op, d = {}) {
  try {
    if (op === "open") build(d.name ?? "", d.att ?? "eager", Number(d.clock) || 0);
    else if (op === "say") { unplate(); say(d.text, d.charMs); }
    else if (op === "clock") { unplate(); const p = S.pips[(Number(d.filled) || 1) - 1]; p?.classList.add("lit"); if (d.full) S.pips.forEach((q) => q.classList.add("lit")); }
    else if (op === "choice") { rows(d.opts, "pay"); S.ask?.attach?.(); }
    else if (op === "ask") { rows(d.opts, d.kind ?? "ask"); S.askR?.attach?.(d.kind ?? "ask"); }
    else if (op === "picked") { picked(d.ans, d.pick ?? null); if (S.el) S.el.classList.remove("live"); }
    else if (op === "check") plate(d);
    else if (op === "drain") { unplate(); const p = S.pips[(Number(d.filled) || 1) - 1]; if (p) { p.classList.remove("lit"); p.classList.add("drain"); } }
    else if (op === "gm") gmPrompt(d.hook);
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
      if (p.amount) pay.innerHTML = `Pay<span class="tm-cost ${RES_CLASS[p.res] ?? ""}">${esc(p.amount)} ${esc(RES_LABEL[p.res] ?? p.label ?? "")}${p.haggled ? ` (haggled: ${esc(p.haggled.dice?.join(", "))} → ${esc(p.haggled.die)})` : ""}</span>`;
      if (!spec.can) { pay.classList.add("off"); pay.classList.remove("cur"); ref.classList.add("cur"); tip(pay, esc(spec.reason ?? "You can't pay this.")); }
      else pay.addEventListener("click", () => finish(true));
      ref.addEventListener("click", () => finish(false));
      for (const r of [pay, ref]) r.addEventListener("mouseenter", () => { if (r.classList.contains("off")) return; box.querySelectorAll(".tm-row").forEach((x) => x.classList.toggle("cur", x === r)); });
    };
    S.ask = { attach };
    onCancel(externalCancel, () => finish(false));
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
