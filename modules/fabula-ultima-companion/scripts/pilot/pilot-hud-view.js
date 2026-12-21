/**
 * Pilot HUD — the markup, ported from the approved mockup (class-design/tfa-classes/hud/pilot-hud.js r6:
 * frameArt, lookHTML, capMeter, silSVG, sock, silHTML, rackHTML, heartHTML, sPanelHTML, sGarageHTML, tipHTML).
 * Pure string builders over a view model, shared by the docked battle panel (pilot-hud.js) and the Garage page
 * (pilot-classpage.js). Same class names as the mockup, so the ported CSS (pilot-hud-css.js) applies unchanged.
 *
 * Model M = {
 *   v (normVehicle), ctx { pvSL, dualShield }, sl { flex, heart }, grip, name, lv,
 *   view: "drive" | "out" | "heart" | "flex" | "spectate",
 *   flexBase (vehicle at flex start), msg, bad, landed, def, mdef, steedFree,
 *   icon(id) → url, art(frame) → { url, custom, size }, tab, sel, owed, canEdit
 * }
 */
import { FRAMES, MOD, HINT, KIND, SKINS, HEART, SIL, OVERLOAD_TYPES, dis, slotsOf, capOf, rules, flexCount, optLine, twoWeapon, passengerCap } from "./pilot-rules.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kb = (k) => `<kbd class="pm-kbd">${esc(k)}</kbd>`;
const skinCol = (v) => (SKINS[v.skin] ?? SKINS[0])[1];

export function frameArt(M, f, cls = "") {
  const a = M.art(f), col = skinCol(M.v);
  const size = a.custom && a.size && a.size !== 1 ? ` style="--sk:${col}"` : ` style="--sk:${col}"`;
  return `<span class="pv-art ${cls}${a.custom ? " custom" : ""}"${size}>${a.url ? `<img src="${esc(a.url)}" alt="" onerror="this.remove()"${a.custom && a.size && a.size !== 1 ? ` style="transform:scale(${Number(a.size)})"` : ""}>` : ""}<span class="pv-ph"><img src="${esc(M.icon(FRAMES[f].icon))}" alt=""><i>${FRAMES[f].n}</i></span></span>`;
}
export function lookHTML(M) {
  const a = M.art(M.v.frame), on = !!a.custom;
  const b = (k, l) => `<button type="button" class="pm-btn pm-hit${(k === "custom") === on ? " is-on" : ""}" data-pvlook="${k}" ${M.canEdit ? "" : "disabled"}>${l}</button>`;
  return `<div class="pv-look"><span class="pm-label">Vehicle look</span>${b("default", "Default")}${b("custom", on ? "Custom ✓" : "Custom…")}${on ? `<label class="pv-looksize"><small>Size</small><input type="range" min="0.5" max="2" step="0.05" value="${Number(a.size) || 1}" data-pvlooksize ${M.canEdit ? "" : "disabled"}></label>` : ""}
    <small>Default = the class art. Custom… opens the asset library; the pick is saved for this character and this frame (${FRAMES[M.v.frame].n}).</small></div>`;
}
export const capMeter = (M) => { const n = slotsOf(M.v.en), c = capOf(M.ctx.pvSL); return `<span class="pv-cap${n > c ? " over" : ""}" title="Enabled modules / limit">${Array.from({ length: c }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}<b>${n}/${c}</b></span>`; };

const mir = (pts, w) => pts.split(" ").map((p) => { const [x, y] = p.split(","); return `${w - +x},${y}`; }).join(" ");
export function silSVG(f) {
  const S = SIL[f], pts = [];
  for (const [, p, m] of S.parts) { pts.push(p); if (m) pts.push(mir(p, S.w)); }
  const poly = (c) => pts.map((p) => `<polygon class="${c}" points="${p}"/>`).join("");
  return `<svg class="pvs-svg" viewBox="0 0 ${S.w} ${S.h}" aria-hidden="true"><g${S.dy ? ` transform="translate(0,${S.dy})"` : ""}><g class="rim">${poly("r")}</g><g class="sh">${poly("s")}</g></g></svg>`;
}
const tipAttr = (id, hand = "") => `data-pvtip="${id}"${hand ? ` data-pvth="${esc(hand)}"` : ""}`;
function sock(M, id, { x, y, w, h, drop = "", tag = "", live = true, cls = "" }) {
  const pos = x != null ? `left:${(x / w) * 100}%;top:${(y / h) * 100}%` : "";
  const m = id && MOD[id], bad = M.bad === id ? " pv-bad" : "", land = M.landed === id ? " landed" : "";
  const inner = m ? `<span class="pvs-ico k-${m.k}${m.cum ? " cum" : ""}${bad}${land}" ${live ? `data-pvd="${id}"` : ""} data-pvsel="${id}" ${tipAttr(id, tag)}><img src="${esc(M.icon(id))}" alt="${esc(m.n)}">${m.slots ? '<em class="pv-x2">×2</em>' : ""}${optLine(M.v, id) ? '<i class="pvs-opt"></i>' : ""}</span>` : `<span class="pvs-empty">+</span>`;
  return `<span class="pvs-sock${m ? " full" : ""}${cls}" style="${pos}" ${drop ? `data-pvdrop="${drop}"` : ""}>${tag ? `<b class="pvs-tag">${esc(tag)}</b>` : ""}${inner}</span>`;
}
export function silHTML(M, { live = true, tags = true, cls = "" } = {}) {
  const v = M.v, S = SIL[v.frame], k = S.sk, P = { w: S.w, h: S.h, live }, arm = v.en.find((id) => MOD[id].k === "a"), sup = v.en.filter((id) => MOD[id].k === "s");
  const free = Math.max(0, capOf(M.ctx.pvSL) - slotsOf(v.en)), socks = [];
  socks.push(sock(M, v.hands.main, { ...P, x: k.main[0], y: k.main[1], drop: "main", tag: tags ? "Main · " + k.main[2] : "", cls: " hand" }));
  if (k.off) socks.push(sock(M, v.hands.off, { ...P, x: k.off[0], y: k.off[1], drop: "off", tag: tags ? "Off · " + k.off[2] : "", cls: " hand" }));
  socks.push(sock(M, arm, { ...P, x: k.armor[0], y: k.armor[1], drop: "en", tag: tags ? "Armor · " + k.armor[2] : "", cls: " armor" }));
  const n = Math.min(k.sup.length, sup.length + free);
  for (let i = 0; i < n; i++) { const s = k.sup[i]; socks.push(sock(M, sup[i] || null, { ...P, x: s[0], y: s[1], drop: "en", tag: tags ? s[2] : "", cls: " sup" })); }
  return `<div class="pvs-sil f-${v.frame}${cls}" style="aspect-ratio:${S.w}/${S.h}" data-pvdrop="en">${silSVG(v.frame)}${socks.join("")}${!k.off && tags ? `<span class="pvs-noff">Steed: one weapon mount</span>` : ""}</div>`;
}
export const rackHTML = (M, live, garage = false) => `<div class="pvs-rack${M.view === "flex" || garage ? " live" : ""}" data-pvdrop="dis"><span class="pv-gh">Disabled</span><span class="pvs-rackrow">${dis(M.v).map((id) => sock(M, id, { live, cls: " rk" })).join("") || '<span class="pv-empty">none</span>'}</span></div>`;

function heartHTML(M) {
  const free = M.steedFree;
  return `<div class="pv-ask"><div class="pv-askh"><img src="${esc(M.heartIcon)}" alt=""><b>Heart in the Engine</b><small>Start of your turn · ${free ? "free (Steed)" : "10 MP"} · SL ${M.sl.heart}</small><button type="button" class="pv-btn" data-pvz="heart-skip">Skip</button></div>
    <div class="pv-opts">${HEART.map((o) => `<button type="button" class="pv-opt" data-pvz="heart" data-v="${o.id}" ${o.id === "cure" && !M.canPurge ? "disabled" : ""}><b>${o.n}</b><span>${o.line(M.sl.heart)}</span></button>`).join("")}</div></div>`;
}

/** The docked battle panel (mockup sPanelHTML). */
export function panelHTML(M) {
  const v = M.v, F = FRAMES[v.frame], spec = M.view === "spectate" || M.readOnly, flex = M.view === "flex", col = skinCol(v);
  // A peek (gauge chip) has a × ; Board / Call / Leave live in the action menu (Objective), never on the panel.
  const x = M.peek ? `<button type="button" class="pv-btn pv-x" data-pvz="close" data-tooltip="Close (Esc)">×</button>` : "";
  const sub = () => { const n = passengerCap(v); return n ? ` · ${n} passenger${n > 1 ? "s" : ""}` : ""; };
  if (M.view === "out" || (spec && !v.aboard)) {
    const where = v.present ? "parked nearby · not aboard" : "stowed away";
    const btn = spec ? `<span class="pv-pill watch">Watching · ${esc(M.name)}</span>` : "";
    return `<div class="pv-panel pv-park pvs-panel${spec ? " ro" : ""}" style="--sk:${col}"><div class="pv-top">${frameArt(M, v.frame)}<span class="pv-title"><b>${esc(v.name)}</b><small>${F.n} · ${where}</small></span>
      <span class="pv-pill out">${v.present ? "Parked" : "Stowed"}</span>${btn}${x}</div>
      <div class="pv-hint">${spec ? "Their own weapons and armor are in use." : `Your own weapons and armor are in use. ${v.present ? "Board" : "Call Vehicle"}: Objective, in your action menu on your turn.${v.en.includes("rapid") && v.present ? " Rapid Interface: board on your turn and act again at once." : ""}`}</div></div>`;
  }
  const main = v.hands.main, off = v.hands.off, fc = flex ? flexCount(M.flexBase, v) : null;
  // While driving only the vehicle's hands count (user 12-21): a free hand is empty, not the Pilot's own gear. No weapon
  // module on = the Pilot fights with their own weapons (book: modules take the hands only when enabled).
  const anyW = v.en.some((id) => MOD[id]?.k === "w");
  const hand = (id) => (id ? esc(MOD[id].n) : "<i class=\"pv-emptyhand\">empty (vehicle)</i>");
  const hands = !anyW ? "Own weapons" : hand(main) + (F.w > 1 ? " / " + hand(off) : "");
  const fx = [];
  if (v.heart) { const h = HEART.find((x) => x.id === v.heart); if (h) fx.push(`<span class="pv-fx heart">♥ ${esc(h.chip(M.sl.heart))}</span>`); }
  if (twoWeapon(v)) fx.push(`<span class="pv-fx">Two-weapon fighting</span>`);
  if (v.en.includes("secondary") && v.opt.secondary && !v.en.includes(v.opt.secondary)) fx.push(`<span class="pv-fx act">Action: free attack · ${esc(MOD[v.opt.secondary]?.n ?? "")}</span>`);
  if (v.en.includes("antielement") && v.opt.antielement) fx.push(`<span class="pv-fx">Resist ${esc(v.opt.antielement)}</span>`);
  if (M.grip && (main || off)) fx.push(`<span class="pv-fx" title="Strong Grip: when you perform an Accuracy Check with a weapon module, you may replace one of the Attributes with Might.">Strong Grip: MIG may replace one</span>`);
  if (v.sync?.name) fx.push(`<span class="pv-fx act">Synchronized · ${esc(v.sync.name)}</span>`);
  if (v.passengers?.length) fx.push(`<span class="pv-fx">Aboard: ${esc(v.passengers.map((p) => p.name).join(", "))}</span>`);
  const head = spec ? `<span class="pv-pill watch">Watching · ${esc(M.name)}</span>` : flex ? `<span class="pv-pill flex">${esc(M.flexLabel ?? "Flexible Configuration")} · out ${fc.out}/${M.sl.flex} · in ${fc.in}/${fc.out}</span>`
    : `<span class="pv-pill on">Driving</span>`;
  const live = !spec && flex;
  return `<div class="pv-panel pvs-panel${spec ? " ro" : ""}${flex ? " flexing" : ""}" style="--sk:${col}">${M.view === "heart" && !spec ? heartHTML(M) : ""}
    <div class="pv-top">${frameArt(M, v.frame)}<span class="pv-title"><b>${esc(v.name)}</b><small>${F.n}${sub()}</small></span>${capMeter(M)}${head}${x}</div>
    <div class="pvs-body">${silHTML(M, { live, tags: false, cls: " mini" })}
      <div class="pvs-sys">
        <div class="pvs-defs"><span><small>DEF</small><b>${esc(M.def)}</b></span><span><small>M.DEF</small><b>${esc(M.mdef)}</b></span><span class="wide"><small>Hands</small><b class="sm">${hands}</b></span></div>
        <div class="pvs-rds">${fx.join("") || '<span class="pv-empty">No effects running.</span>'}</div></div></div>
    ${rackHTML(M, live)}
    ${flex ? `<div class="pv-flexbar"><span class="pv-msg${M.msg ? " bad" : ""}">${esc(M.msg || "Drag modules off the frame to the Disabled tray, then the same number or fewer back on. Tap works too.")}</span><button type="button" class="pv-btn" data-pvz="flex-cancel">Cancel</button><button type="button" class="pv-btn go" data-pvz="flex-ok" ${fc.out || fc.in ? "" : "disabled"}>Confirm</button></div>` : ""}
  </div>`;
}

// ── Garage (Party Menu → Class → Garage): three windows (mockup sGarageHTML, r2 arrangement in the r1 skin)
const LIBTABS = [["w", "Weapon"], ["a", "Armor"], ["s", "Support"]];
export function garageCols(M) {
  const v = M.v, F = FRAMES[v.frame], col = skinCol(v), pass = passengerCap(v);
  const rl = rules(v, M.ctx).map((r) => `<li class="${r.ok ? "ok" : "no"}"><i></i>${esc(r.text)}</li>`).join("");
  const left = `<div class="pm-win pvs-col pvs-gl">
    <div class="pvs-screen" style="--sk:${col}">${frameArt(M, v.frame, "big")}</div>
    <span class="pm-label">Designation</span><input type="text" id="pv-name" class="pvs-in" maxlength="28" value="${esc(v.name)}" ${M.canEdit ? "" : "disabled"}>
    <div class="pv-skins">${SKINS.map(([n, c], i) => `<button type="button" class="pv-sw${i === v.skin ? " on" : ""}" style="--c:${c}" data-pvskin="${i}" title="${n}" ${M.canEdit ? "" : "disabled"}></button>`).join("")}</div>
    ${lookHTML(M)}
    <div class="pvs-facts"><span><small>Frame</small><b>${F.n}</b></span><span><small>Passengers</small><b>${pass}</b></span><span><small>Distance</small><b>${v.en.includes("aerial") ? "×3 Aerial" : F.dist}</b></span><span><small>Limits</small><b>${F.w}W · ${F.a}A · any S</b></span></div>
    ${F.rule ? `<div class="pv-frule">${esc(F.rule)}</div>` : ""}${M.overload ? `<div class="pv-optrow"><span class="pm-label">Overload Burst</span>${OVERLOAD_TYPES.map((t) => `<button type="button" class="pm-btn pm-hit${v.overloadType === t ? " is-on" : ""}" data-pvob="${t}" ${M.canEdit ? "" : "disabled"}>${t}</button>`).join("")}</div>` : ""}</div>`;
  const centre = `<div class="pm-win pvs-col pvs-gc" style="--sk:${col}"><span class="pm-section pvs-sech">Loadout · ${F.n} ${capMeter(M)}</span>
    ${silHTML(M, { live: M.canEdit && !v.aboard, tags: true, cls: " big" })}${rackHTML(M, M.canEdit && !v.aboard, true)}${v.aboard ? `<div class="pv-hint">Driving now: change modules with Flexible Configuration in battle, or leave the vehicle first.</div>` : ""}</div>`;
  const tabs = `<div class="pm-tabs">${LIBTABS.map(([id, l]) => `<span class="pm-tab pm-hit ${M.tab === id ? "is-on" : ""}" data-pvtab="${id}">${l}</span>`).join("")}${kb("Tab")}</div>`;
  const list = Object.values(MOD).filter((m) => m.k === M.tab).map((m) => {
    const owned = v.owned.includes(m.id), on = v.en.includes(m.id), offF = m.frames && !m.frames.includes(v.frame);
    return `<span class="pvs-lib${owned ? (on ? " on" : " dis") : " lock"}${offF ? " offf" : ""}${M.sel === m.id ? " sel" : ""}${M.landed === m.id ? " landed" : ""}" data-pvsel="${m.id}" ${owned && M.canEdit && !v.aboard ? `data-pvd="${m.id}"` : !owned && M.owed > 0 && M.canEdit ? `data-pvd="${m.id}" data-pvlearn="1"` : ""} ${tipAttr(m.id)}><img src="${esc(M.icon(m.id))}" alt="${esc(m.n)}"><i></i></span>`;
  }).join("");
  const m = MOD[M.sel] || MOD.spear, owned = v.owned.includes(m.id), on = v.en.includes(m.id), ed = M.canEdit && !v.aboard;
  const optUI = owned && m.opts ? `<div class="pv-optrow"><span class="pm-label">Resist</span>${m.opts.map((o) => `<button type="button" class="pm-btn pm-hit${v.opt[m.id] === o ? " is-on" : ""}" data-pvopt="${m.id}:${o}" ${ed ? "" : "disabled"}>${o}</button>`).join("")}</div>`
    : owned && m.pickW ? `<div class="pv-optrow"><span class="pm-label">Fires</span>${dis(v).filter((x) => MOD[x].k === "w").map((o) => `<button type="button" class="pm-btn pm-hit${v.opt[m.id] === o ? " is-on" : ""}" data-pvopt="${m.id}:${o}" ${ed ? "" : "disabled"}>${MOD[o].n}</button>`).join("") || '<span class="pm-sub">no disabled weapon module</span>'}</div>` : "";
  const acts = !M.canEdit ? "" : owned ? (ed ? `${on ? `<button type="button" class="pm-btn pm-hit" data-pvact="dis">Disable</button>` : `<button type="button" class="pm-btn pm-hit" data-pvact="en">Enable</button>`}${m.k === "w" ? `<button type="button" class="pm-btn pm-hit" data-pvact="main">Main</button>${F.w > 1 ? `<button type="button" class="pm-btn pm-hit" data-pvact="off">Off</button>` : ""}` : ""}` : "")
    : M.owed > 0 ? `<button type="button" class="pm-btn pm-hit" data-pvact="learn">Learn</button>` : "";
  const banner = M.owed > 0 && M.canEdit ? `<div class="pv-learn" data-pvdrop="learn"><img src="${esc(M.pvIcon)}" alt=""><span><b>Personal Vehicle SL ${M.ctx.pvSL}: learn ${M.owed} more module${M.owed === 1 ? "" : "s"}</b><small>Drag a dim module here, or pick it and press Learn.</small></span></div>` : "";
  const right = `<div class="pm-win pvs-col pvs-gr">${tabs}${banner}<div class="pvs-grid">${list}</div>
    <div class="pvs-selbar"><img src="${esc(M.icon(m.id))}" alt=""><span><b>${esc(m.n)}</b><small>${KIND[m.k]} module · ${owned ? (on ? "enabled" : "disabled") : "not learned"}${optLine(v, m.id) ? " · " + esc(optLine(v, m.id)) : ""}</small></span><span class="pvs-acts">${acts}</span></div>${optUI}
    <span class="pm-section pvs-sech">System check</span><ul class="pvs-rules">${rl}</ul>
    ${M.msg ? `<div class="pv-gmsg">${esc(M.msg)}</div>` : ""}</div>`;
  return left + centre + right;
}

/** First Garage visit: pick the frame (fixed for the rest of the game, book p. 160). */
export function framePickHTML(M) {
  const cards = Object.entries(FRAMES).map(([f, F]) => `<div class="pm-win pvs-col pv-fpick" data-pvframe="${f}" style="--sk:${skinCol(M.v)}">${frameArt(M, f, "big")}<b class="pm-detail-name">${F.n}</b>
    <div class="pvs-facts"><span><small>Passengers</small><b>${F.pass}</b></span><span><small>Distance</small><b>${F.dist}</b></span><span><small>Limits</small><b>${F.w}W · ${F.a}A · any S</b></span></div>
    ${F.rule ? `<div class="pv-frule">${esc(F.rule)}</div>` : ""}${M.canEdit ? `<button type="button" class="pm-btn pm-hit" data-pvframe="${f}">Choose ${F.n}</button>` : ""}</div>`).join("");
  return `${cards}`;
}

/** Hover tooltip panel (game tooltip look): name, type, stats, option, flags, book text. */
export function tipHTML(M, id, hand) {
  const v = M.v, m = MOD[id]; if (!m) return "";
  const owned = v.owned.includes(id), on = v.en.includes(id), o = optLine(v, id), st = M.stats ?? { dex: 0, ins: 0 };
  const rows = m.k === "w" && !m.shield ? [["Accuracy", `【${m.acc}】${m.bon ? " +" + m.bon : ""}`], ["Damage", `【HR + ${m.dmg}】 ${m.ty}`], ["Category", `${m.cat} · ${m.rg}`]]
    : m.k === "a" ? [["DEF", m.fd ? `${m.def} (${m.fd(st)})` : m.def], ["M.DEF", m.fm ? `${m.mdef} (${m.fm(st)})` : m.mdef], ["Type", m.martial ? "martial ⬥" : "not martial"]]
    : m.shield ? [["Bonus", "+2 DEF · +2 M.DEF"], ["Slot", "off hand"]] : [["Effect", HINT[m.id] || "Support"]];
  const flags = [m.cum ? "cumbersome" : "", m.slots ? "counts as two" : "", m.frames ? m.frames.map((f) => FRAMES[f].n).join(" / ") + " only" : ""].filter(Boolean);
  return `<div class="pvs-tiph"><img src="${esc(M.icon(id))}" alt=""><span><b>${esc(m.n)}</b><small>${KIND[m.k]} module · ${owned ? (on ? "enabled" : "disabled") : "not learned"}${hand ? " · " + esc(hand) : ""}</small></span></div>
    <div class="pvs-tipst">${rows.map(([k, x]) => `<span><small>${k}</small><b>${esc(String(x))}</b></span>`).join("")}</div>
    ${o ? `<div class="pvs-tipo">▸ ${esc(o)}</div>` : ""}${flags.length ? `<div class="pvs-tipf">${flags.map((f) => `<i>${esc(f)}</i>`).join("")}</div>` : ""}
    ${m.text ? `<p>${esc(m.text)}</p>` : ""}`;
}

// ── in-place update (from the Chanter HUD r4: panels rise once, then change without replaying)
function morphNode(o, n) {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
  if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  if (o.nodeType !== 1) return;
  for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
  for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
  if ("disabled" in o) o.disabled = n.disabled;
  if (o.tagName === "INPUT" && o !== document.activeElement) o.value = n.getAttribute("value") || "";
  morphKids(o, n);
}
function morphKids(o, n) { const nk = [...n.childNodes]; nk.forEach((c, i) => { const oc = o.childNodes[i]; if (!oc) o.appendChild(c); else morphNode(oc, c); }); while (o.childNodes.length > nk.length) o.lastChild.remove(); }
export function morphInto(el, html) { const t = document.createElement(el.tagName); t.innerHTML = html; morphKids(el, t); }

// ── shared tooltip + pointer drag (mouse, pen, touch). attach(root, { M(), canDrag(el), drop(id, dest, learn) })
let _tip = null;
function tipEl() {
  if (_tip?.isConnected) return _tip;
  _tip = document.createElement("div"); _tip.className = "pvs-tip"; document.body.appendChild(_tip);
  return _tip;
}
export function hideTip() { _tip?.classList.remove("on"); }
export function attachInteractions(root, { model, canDrag, drop, onTap }) {
  if (!root || root.__pvi) return; root.__pvi = true;
  let drag = null, tipOn = null, justDragged = false;
  root.addEventListener("pointerover", (e) => {
    const el = e.target.closest?.("[data-pvtip]"); if (!el || drag) return;
    if (tipOn === el) return; tipOn = el;
    const tip = tipEl(); tip.innerHTML = tipHTML(model(), el.dataset.pvtip, el.dataset.pvth);
    tip.classList.add("on"); const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.right + 10, y = r.top + r.height / 2 - th / 2; if (x + tw > innerWidth - 8) x = r.left - tw - 10; y = Math.max(8, Math.min(innerHeight - th - 8, y));
    tip.style.left = x + "px"; tip.style.top = y + "px";
  });
  root.addEventListener("pointerout", (e) => { const el = e.target.closest?.("[data-pvtip]"); if (el && !el.contains(e.relatedTarget)) { hideTip(); tipOn = null; } });
  root.addEventListener("pointerdown", (e) => {
    hideTip(); tipOn = null;
    const d = e.target.closest?.("[data-pvd]"); if (!d || e.button > 0 || !canDrag(d)) return;
    drag = { id: d.dataset.pvd, learn: !!d.dataset.pvlearn, x: e.clientX, y: e.clientY, moved: false, el: null };
    const move = (ev) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 8) return;
      if (!drag.moved) {
        drag.moved = true; drag.el = document.createElement("div"); drag.el.className = "pv-ghost";
        drag.el.innerHTML = `<img src="${esc(model().icon(drag.id))}" alt=""><b>${esc(MOD[drag.id]?.n ?? "")}</b>`;
        document.body.appendChild(drag.el);
        root.querySelectorAll("[data-pvdrop]").forEach((s) => { if (drag.learn ? s.dataset.pvdrop === "learn" : s.dataset.pvdrop !== "learn") s.classList.add("pv-want"); });
      }
      drag.el.style.left = ev.clientX + "px"; drag.el.style.top = ev.clientY + "px";
      const t = document.elementFromPoint(ev.clientX, ev.clientY), slot = t?.closest?.("[data-pvdrop]");
      root.querySelectorAll(".pv-hot").forEach((s) => s.classList.remove("pv-hot")); if (slot && slot.classList.contains("pv-want")) slot.classList.add("pv-hot");
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true);
      const dd = drag; drag = null; if (!dd?.moved) return;
      dd.el.remove(); root.querySelectorAll(".pv-want,.pv-hot").forEach((s) => s.classList.remove("pv-want", "pv-hot"));
      justDragged = true; setTimeout(() => { justDragged = false; }, 0);
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", eat, { capture: true, once: true }); setTimeout(() => window.removeEventListener("click", eat, true), 0);
      const t = document.elementFromPoint(ev.clientX, ev.clientY), slot = t?.closest?.("[data-pvdrop]"); if (!slot || !root.contains(slot)) return;
      const dest = slot.dataset.pvdrop;
      if (dest === "learn") { if (dd.learn) drop(dd.id, "learn", true); return; }
      if (dd.learn) return;
      drop(dd.id, dest, false);
    };
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true);
  });
  root.addEventListener("click", (e) => { if (justDragged) return; const s = e.target.closest?.("[data-pvsel]"); if (s && onTap) onTap(s.dataset.pvsel, e); });
}
