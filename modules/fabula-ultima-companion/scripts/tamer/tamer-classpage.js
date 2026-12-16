/**
 * Tamer — the Party Menu class page (house rule: a Party Menu class page per class).
 *   Stock   the list of creatures (left) and one creature's sheet (right): attitude, lent Resistance / Vulnerability, attacks,
 *           Rename / Release / Guard first (Interceptor's pick)
 *   Fusion  Hybridization (once per rest): click two creatures into the sockets, pick the parent (attitude + affinities), up to
 *           two attacks (three with Elite Recruitment and an elite parent: the result is elite), name it (a default is filled in),
 *           Fuse → the stock changes, then tm_fuse plays in the right window (tamer-fuse.js)
 */
import * as R from "./tamer-rules.js";
import { isTamer, liveView, skillsOf, levelOf, op as storeOp, expandedOf, MOD } from "./tamer-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { elImg } from "./tamer-panel.js";

const ATT_C = { eager: "#f0ad3e", angry: "#e0574c", sneaky: "#a77ae6", scared: "#5fb2e0" };
const CSS = `
.fu-cls-tm { display: flex; flex-direction: column; gap: 6px; height: 100%; }
.fu-cls-tm .tm-h { font-weight: 800; font-size: 15px; letter-spacing: .04em; display: flex; align-items: center; gap: 8px; }
.fu-cls-tm .tm-row { display: grid; grid-template-columns: 40px 1fr auto; gap: 8px; align-items: center; padding: 4px 6px; border-radius: 6px; cursor: pointer; border: 0; background: transparent; text-align: left; font: inherit; color: inherit; }
.fu-cls-tm .tm-row:hover, .fu-cls-tm .tm-row.on { background: rgba(62,230,197,.16); }
.fu-cls-tm .tm-row.off { opacity: .45; }
.fu-cls-tm .tm-row img.p { width: 40px; height: 40px; object-fit: cover; object-position: 50% 15%; border-radius: 50%; box-shadow: 0 0 0 2px var(--ac); }
.fu-cls-tm .tm-row b { display: block; } .fu-cls-tm .tm-row small { opacity: .75; }
.fu-cls-tm .tm-at { display: inline-block; padding: 0 7px; font: 900 10px/16px Inter, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #120c06; background: var(--ac); border-radius: 3px; }
.fu-cls-tm .tm-el { width: 18px; height: 18px; border-radius: 3px; vertical-align: -4px; }
.fu-cls-tm .tm-big { width: 120px; height: 120px; object-fit: contain; display: block; margin: 0 auto; }
.fu-cls-tm .tm-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.fu-cls-tm .tm-btns button, .fu-cls-tm .tm-go { padding: 4px 12px; border-radius: 5px; border: 1px solid rgba(62,230,197,.6); background: rgba(62,230,197,.12); font-weight: 700; cursor: pointer; color: inherit; }
.fu-cls-tm .tm-btns button.on { background: rgba(62,230,197,.45); }
.fu-cls-tm .tm-go:disabled, .fu-cls-tm .tm-btns button:disabled { opacity: .4; cursor: default; }
.fu-cls-tm .tm-socks { display: flex; gap: 8px; align-items: center; }
.fu-cls-tm .tm-sock { flex: 1; min-height: 52px; border: 1.5px dashed rgba(122,106,85,.6); border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 4px; }
.fu-cls-tm .tm-sock img { width: 40px; height: 40px; object-fit: cover; object-position: 50% 15%; border-radius: 50%; }
.fu-cls-tm .tm-host { position: relative; flex: 1; min-height: 300px; border-radius: 8px; background: radial-gradient(circle at 50% 70%, rgba(62,230,197,.10), rgba(8,6,14,.55)); overflow: hidden; }
.fu-cls-tm input.tm-nm { width: 100%; padding: 3px 6px; font: inherit; }
.fu-cls-tm .mut { opacity: .7; font-size: 12px; }
`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap1 = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);
const port = (c) => c?.img || c?.battler || "";
function page(api) { const a = api.actor, v = liveView(a), sk = skillsOf(a); return { a, v, sk, canEdit: a.isOwner, lv: levelOf(a) }; }
function row(c, on, extra = "") {
  return `<button type="button" class="tm-row${on ? " on" : ""}${c.spentNow ? " off" : ""}" data-action="tm-sel" data-id="${esc(c.key)}" style="--ac:${ATT_C[c.attitude] ?? "#ccc"}">
    <img class="p" src="${esc(port(c))}" alt=""><span><b>${esc(c.name)}</b><small>Lv ${Number(c.level) || 0} · ${esc(cap1(c.species))}${R.slotsOf(c) === 2 ? " · elite" : ""}${c.spentNow ? " · spent" : ""}</small></span>
    <span>${c.rs ? elImg(c.rs) : ""}${c.vu ? elImg(c.vu) : ""}${extra}</span></button>`;
}
function expandedHTML(P) {
  if (!(P.sk.expanded > 0)) return "";
  const have = expandedOf(P.a);
  return `<div class="tm-h">Expanded Party · ${have.length}/${P.sk.expanded}</div><div class="tm-btns">${R.EXTRA_SPECIES.map((s) => { const on = have.includes(s);
    return `<button type="button" class="${on ? "on" : ""}" data-action="tm-exp" data-id="${s}"${!P.canEdit || (!on && have.length >= P.sk.expanded) ? " disabled" : ""}>${cap1(s)}</button>`; }).join("")}</div>`;
}
function stockLeft(api, P) {
  if (!P.v.creatures.length) return `<div class="fu-cls-tm"><div class="tm-h">Tether Seal · 0/${P.v.cap}</div><p>Your stock is empty. In battle, use <b>Negotiate</b> (an Objective) on a soldier creature to recruit it.</p>${expandedHTML(P)}</div>`;
  return `<div class="fu-cls-tm"><div class="tm-h">Tether Seal · ${P.v.used}/${P.v.cap}</div>${P.v.creatures.map((c) => row(c, api.pv.sel === c.key, P.v.guard === c.key ? " <span class='tm-at' style='--ac:#3ee6c5'>Guard</span>" : "")).join("")}${expandedHTML(P)}</div>`;
}
function stockRight(api, P) {
  const c = P.v.creatures.find((x) => x.key === api.pv.sel);
  if (!c) return `<div class="fu-cls-tm"><div class="tm-h">Your creatures</div><p>Each creature lends you its attacks (Attack command, Creatures section: 10 MP, your Attributes) and, after it attacks, its Resistance and Vulnerability until your next turn.</p><p class="mut">Pick a creature to see its sheet.</p></div>`;
  const atk = (c.attacks ?? []).map((t) => `<div>${elImg(t.element)} <b>${esc(t.name)}</b> <small>【${esc(t.A1)} + ${esc(t.A2)}】 HR + ${R.creatureDamageBonus(P.lv)} ${esc(t.element)} · ${esc(t.range)}</small></div>`).join("");
  const ed = P.canEdit ? `<div class="tm-btns"><button type="button" data-action="tm-rename" data-id="${esc(c.key)}">Rename</button>${P.sk.intercept ? `<button type="button" class="${P.v.guard === c.key ? "on" : ""}" data-action="tm-guard" data-id="${esc(c.key)}">${P.v.guard === c.key ? "Guarding first" : "Guard first"}</button>` : ""}<button type="button" data-action="tm-release" data-id="${esc(c.key)}">Release</button></div>` : "";
  return `<div class="fu-cls-tm" style="--ac:${ATT_C[c.attitude]}"><div class="tm-h"><span class="tm-at" style="--ac:${ATT_C[c.attitude]}">${esc(R.ATT_LABEL[c.attitude])}</span>${esc(c.name)}</div>
    <img class="tm-big" src="${esc(port(c))}" alt=""><div>Lv ${Number(c.level) || 0} · ${esc(cap1(c.species))}${R.slotsOf(c) === 2 ? " · elite (2 slots)" : ""}${c.from ? ` · fused from ${esc(c.from.join(" + "))}` : ""}</div>
    <div>Resistance: ${c.rs ? `${elImg(c.rs)} ${esc(c.rs)}` : "–"} · Vulnerability: ${c.vu ? `${elImg(c.vu)} ${esc(c.vu)}` : "–"}</div>${atk}
    <div class="mut">Talks with ${esc((R.PAIR[c.attitude] ?? []).join(" + "))}.${c.spentNow ? " Spent by Interceptor until the scene ends." : ""}</div>${ed}</div>`;
}
function fusePick(api) { return (api.pv.fuse ??= { sock: [null, null], parent: 0, atks: [], name: "" }); }
function fuseLeft(api, P) {
  const F = fusePick(api);
  const charge = P.v.fuseCharges > 0;
  return `<div class="fu-cls-tm"><div class="tm-h">Hybridization · ${charge ? "ready" : "used"}</div>
    <p class="mut">${charge ? "Once per rest: two creatures become one." : "You've fused since your last rest. Rest to fuse again."}</p>
    ${P.v.creatures.map((c) => row(c, F.sock.includes(c.key))).join("")}</div>`;
}
function fuseRight(api, P) {
  const F = fusePick(api), find = (k) => P.v.creatures.find((x) => x.key === k) ?? null, a = find(F.sock[0]), b = find(F.sock[1]);
  const elite = a && b && P.sk.elite > 0 && (R.slotsOf(a) === 2 || R.slotsOf(b) === 2), max = elite ? 3 : 2;
  const res = a && b ? R.fuse(a, b, { parent: F.parent, attacks: F.atks, name: F.name, eliteRecruitment: P.sk.elite > 0, key: "__res" }) : null;
  const sock = (c, i) => `<div class="tm-sock">${c ? `<img src="${esc(port(c))}" alt=""><b>${esc(c.name)}</b>` : `<span class="mut">Creature ${i + 1}</span>`}</div>`;
  const opts = a && b ? `<div class="tm-h">Attitude + affinities from</div><div class="tm-btns">${[a, b].map((p, i) => `<button type="button" class="${F.parent === i ? "on" : ""}" data-action="tm-par" data-id="${i}">${esc(R.ATT_LABEL[p.attitude])} · ${esc(p.name)}</button>`).join("")}</div>
    <div class="tm-h">Attacks ${F.atks.length}/${max}${elite ? " <small class='mut'>elite parent: +1, the result is elite</small>" : ""}</div><div class="tm-btns">${[a, b].flatMap((p, pi) => (p.attacks ?? []).map((t, ai) => { const on = F.atks.some((x) => x[0] === pi && x[1] === ai);
      return `<button type="button" class="${on ? "on" : ""}" data-action="tm-atk" data-id="${pi}:${ai}"${!on && F.atks.length >= max ? " disabled" : ""}>${elImg(t.element)} ${esc(t.name)}</button>`; })).join("")}</div>
    <div class="tm-h">Name</div><input class="tm-nm" data-tmnm maxlength="40" value="${esc(F.name || R.defaultFuseName(F.parent ? b : a, F.parent ? a : b))}">` : '<p class="mut">Click two creatures on the left.</p>';
  const can = P.canEdit && P.v.fuseCharges > 0 && res?.ok && !P.v.creatures.some((c) => F.sock.includes(c.key) && c.spentNow);
  return `<div class="fu-cls-tm"><div class="tm-socks">${sock(a, 0)}<b>+</b>${sock(b, 1)}</div>${opts}
    <div class="tm-host" data-tmhost></div>${res && !res.ok ? `<p class="mut">${esc(res.reason)}</p>` : ""}<button type="button" class="tm-go" data-action="tm-fuse"${can ? "" : " disabled"}>Fuse</button></div>`;
}

registerClassPage({
  id: "tamer",
  label: "Tamer",
  css: CSS,
  applies: (actor) => actor?.type === "character" && isTamer(actor),
  tabs: (actor) => [{ id: "stock", label: "Stock" }, ...(skillsOf(actor).hybrid > 0 ? [{ id: "fusion", label: "Fusion" }] : [])],
  enter(api) { api.pv.sel = null; api.pv.fuse = null; },
  left(api) { const P = page(api); return api.tab === "fusion" ? fuseLeft(api, P) : stockLeft(api, P); },
  right(api) { const P = page(api); return api.tab === "fusion" ? fuseRight(api, P) : stockRight(api, P); },
  input(api, ev) { const i = ev?.target?.closest?.("[data-tmnm]"); if (i) fusePick(api).name = i.value; },
  async click(api, action, el) {
    const id = el?.dataset?.id, P = page(api), F = fusePick(api);
    if (action === "tm-sel") {
      if (api.tab === "fusion") { const c = P.v.creatures.find((x) => x.key === id); if (c?.spentNow) { api.toast("Spent creatures can't be fused."); return; }
        const j = F.sock.indexOf(id); if (j >= 0) F.sock[j] = null; else if (!F.sock[0]) F.sock[0] = id; else if (!F.sock[1]) F.sock[1] = id; else F.sock[1] = id;
        F.atks = []; F.name = ""; api.play?.(api.SND?.move); api.render(); return; }
      api.pv.sel = api.pv.sel === id ? null : id; api.play?.(api.SND?.move); api.render(); return;
    }
    if (action === "tm-par") { F.parent = Number(id) || 0; F.name = ""; api.render(); return; }
    if (action === "tm-atk") { const [p, i] = String(id).split(":").map(Number); const j = F.atks.findIndex((x) => x[0] === p && x[1] === i); if (j >= 0) F.atks.splice(j, 1); else F.atks.push([p, i]); api.render(); return; }
    if (!P.canEdit) return;
    if (action === "tm-exp") { const on = expandedOf(P.a).includes(id); await P.a.update({ [`flags.${MOD}.expanded_party_${id}`]: !on }); api.render(); return; }
    if (action === "tm-guard") { await storeOp(P.a, "setGuard", { key: P.v.guard === id ? null : id }); api.render(); return; }
    if (action === "tm-release") {
      const c = P.v.creatures.find((x) => x.key === id); if (!c) return;
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "Release" }, content: `<p>Release <b>${esc(c.name)}</b>? It leaves your stock for good.</p>` }).catch(() => false);
      if (ok) { api.busy(true); await storeOp(P.a, "release", { key: id }); api.busy(false); api.pv.sel = null; api.render(); } return;
    }
    if (action === "tm-rename") {
      const c = P.v.creatures.find((x) => x.key === id); if (!c) return;
      const nm = await foundry.applications.api.DialogV2.prompt({ window: { title: "Rename" }, content: `<input name="n" maxlength="40" value="${esc(c.name)}" autofocus>`, ok: { callback: (_e, b) => b.form.elements.n.value } }).catch(() => null);
      if (nm && nm.trim()) { await storeOp(P.a, "rename", { key: id, name: nm.trim() }); api.render(); } return;
    }
    if (action === "tm-fuse") {
      const a = P.v.creatures.find((x) => x.key === F.sock[0]), b = P.v.creatures.find((x) => x.key === F.sock[1]); if (!a || !b) return;
      const name = (api.root()?.querySelector?.("[data-tmnm]")?.value ?? F.name ?? "").trim();
      api.busy(true);
      const r = await storeOp(P.a, "fuse", { a: a.key, b: b.key, parent: F.parent, attacks: F.atks, name });
      api.busy(false);
      if (!r?.ok) { api.toast(r?.reason === "no-charge" ? "You've already fused since your last rest." : `That fusion didn't work (${r?.reason ?? "error"}).`); return; }
      const host = api.root()?.querySelector?.("[data-tmhost]");
      const art = (c) => ({ src: c.battler || c.img, nat: -1, attitude: c.attitude });
      try { await (await import("./tamer-fuse.js")).playFuse(host, { a: art(a), b: art(b), fused: art(r.creature), keep: F.parent }); } catch (e) { console.warn("[FU Tamer] fuse anim", e); }
      api.pv.fuse = null; api.pv.sel = r.creature?.key ?? null; api.toast(`${r.creature?.name ?? "The new creature"} joins your stock.`); api.render();
    }
  },
});

export function openClassPage(actor) {
  return globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id });
}
