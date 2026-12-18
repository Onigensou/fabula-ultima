/**
 * Tamer — the Party Menu class page (house rule: a Party Menu class page per class), in the Tether Seal skin of the battle
 * panel. Approved mockup r3 (12-19): https://claude.ai/artifact/Gn8jX4uHcsN1VpD81xJA82 — styles in tamer-box.css.
 *   Stock   the Seal as full cards (RS / VU / ATK, SPENT, GUARD), the Tamer line, the All-Out Attack + Interceptor reminder,
 *           Expanded Party picks; the creature sheet on the right (Rename / Guard first / Call to camp / Release)
 *   Box     the Creature Box (tamer-box.js): the Seal row on top, an open field of 30 spots per box below (no card frames,
 *           name tag on hover / pick), ◀ ▶ or [ ] to flip boxes, double-click the box name to rename it. Drag between the
 *           Seal and the Box, or pick a creature and press Move. Moving only while resting at camp (boxOpen); look,
 *           rename and release anywhere. Box creatures count for nothing in play.
 *   Fusion  Hybridization (once per rest): two sockets fed from the Seal and the Box, the result previewed on the right
 *           (name, parent = attitude + affinities, up to two attacks; three with Elite Recruitment and an elite parent),
 *           Fuse → tm_fuse plays over the result (tamer-fuse.js); the result takes the first creature's place
 */
import * as R from "./tamer-rules.js";
import * as BX from "./tamer-box.js";
import { isTamer, liveView, skillsOf, levelOf, op as storeOp, expandedOf, boxOpen, MOD } from "./tamer-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { elImg, SEAL_ICON, ensureStyles } from "./tamer-panel.js";

const CSS_ID = "fu-tamer-box-css";
const CSS_URL = "modules/fabula-ultima-companion/scripts/tamer/tamer-box.css";
const ATT_C = { eager: "#f0ad3e", angry: "#e0574c", sneaky: "#a77ae6", scared: "#5fb2e0" };
const EL_COL = { physical: "#d8d8e4", air: "#8ff0c0", bolt: "#ffe066", dark: "#a07aff", earth: "#d6a86e", fire: "#ff8a3c", ice: "#8fdcff", light: "#fff0a0", poison: "#c27aff" };
const AO_ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Lu/NBTrans5.png";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap1 = (s) => String(s ?? "").charAt(0).toUpperCase() + String(s ?? "").slice(1);
const attOf = (c) => ATT_C[c?.attitude] ?? "#ccc";
const attL = (c) => R.ATT_LABEL[c?.attitude] ?? "";

function loadCss() {
  ensureStyles();
  if (document.getElementById(CSS_ID)) return;
  const l = document.createElement("link"); l.id = CSS_ID; l.rel = "stylesheet"; l.href = CSS_URL; document.head.appendChild(l);
}
/** a creature's picture: the portrait first (what the battle panel shows), its battler as the fallback; WebM plays as video */
function media(c, cls = "") {
  const a = c?.img || c?.battler || SEAL_ICON, b = c?.battler && c.battler !== a ? c.battler : "";
  if (/\.webm(\?|$)/i.test(a)) return `<video class="${cls}" src="${esc(a)}" autoplay loop muted playsinline></video>`;
  return `<img class="${cls}" src="${esc(a)}" alt=""${b ? ` onerror="this.onerror=null;this.src='${esc(b)}'"` : ""}>`;
}
const sec = (t, extra = "") => `<div class="tm-sec"><span>${t}</span><i></i>${extra}</div>`;
const head = (title, right = "") => `<div class="tm-head"><span class="tm-slab"><span class="tm-seal"><img src="${SEAL_ICON}" alt=""></span><b>${title}</b></span>${right}</div>`;
const count = (lbl, a, b) => `<span class="tm-count"><small>${lbl}</small><b>${a}<i>/</i>${b}</b></span>`;
// a message stays up a few seconds (the actor update re-renders the page right after a move)
function help(api, def) { const live = api.pv.msg && Date.now() - (api.pv.msgAt ?? 0) < 6000, m = live ? api.pv.msg : "", bad = live && api.pv.bad;
  return `<div class="tm-help"><b class="tm-helpk">Help</b><span class="tm-helpt${bad ? " bad" : ""}">${esc(m || def)}</span></div>`; }
function say(api, msg, bad = false) {
  api.pv.msg = msg; api.pv.bad = bad; api.pv.msgAt = Date.now();
  const h = api.root()?.querySelector?.(".fu-cls-tamer .tm-helpt");
  if (h) { h.textContent = msg; h.classList.remove("bad"); if (bad) { void h.offsetWidth; h.classList.add("bad"); } }
}
function page(api) {
  const a = api.actor, v = liveView(a), sk = skillsOf(a);
  return { a, v, sk, canEdit: a.isOwner, lv: levelOf(a), box: v.box ?? BX.defaultBox(), open: boxOpen() };
}
const find = (P, key) => P.v.creatures.find((c) => c.key === key) ?? BX.allBoxed(P.box).find((c) => c.key === key) ?? null;

// ───────── the open field: a creature standing on its spot (data-tmbx = where it is)
function spot(api, c, where, { tag = true } = {}) {
  if (!c) return `<button type="button" class="op empty" data-tmbx="${where}" aria-label="Empty spot"><span class="op-ring"></span></button>`;
  const sel = api.pv.sel === c.key;
  return `<button type="button" class="op${sel ? " sel" : ""}" data-tmbx="${where}" data-key="${esc(c.key)}" style="--ac:${attOf(c)}" aria-label="${esc(c.name)}">
    <span class="op-ring"></span><span class="op-spr">${media(c)}</span>
    ${tag ? `<span class="op-tag"><i>${esc(attL(c))}</i><em>Lv</em>${Number(c.level) || 0} ${esc(c.name)}</span>` : ""}</button>`;
}
function boxLeft(api, P) {
  const bi = (api.pv.bi ??= 0), b = P.box.boxes[bi], W = BX.WALLS[b.wall] ?? BX.WALLS[0];
  const seal = P.v.creatures.map((c) => spot(api, c, `seal:${c.key}`)).concat(Array.from({ length: Math.max(0, P.v.cap - P.v.used) }, () => spot(api, null, "seal:"))).join("");
  const moving = api.pv.moving && api.pv.sel;
  const def = moving ? `Pick where ${find(P, api.pv.sel)?.name ?? "it"} goes: an empty spot, or a creature to swap with. Esc cancels.`
    : P.open ? "Drag a creature between your Seal and the Box, or pick one and press Move." : "Swaps open when you rest at camp. You can still look and rename.";
  return `<div class="fu-tm bxw"><div class="tm-panel bxp${P.open ? "" : " locked"}${moving ? " moving" : ""}" style="--wall-c:${W[1]}">
    ${head("Creature Box", `<span class="bx-nav"><button type="button" class="bx-arrow" data-action="tm-boxnav" data-id="-1" aria-label="Previous box">◀</button>
      <span class="bx-name" data-tmboxname>${api.pv.editing ? `<input data-tmboxin value="${esc(b.name)}" maxlength="24">` : `<small>Box ${bi + 1}</small>${esc(b.name)}`}</span>
      <button type="button" class="bx-arrow" data-action="tm-boxnav" data-id="1" aria-label="Next box">▶</button></span>`)}
    <div class="tm-active bx-seal"><span class="tm-lbl">Seal</span><div class="bx-sealrow" style="grid-template-columns:repeat(${Math.max(2, P.v.cap)},minmax(0,1fr))">${seal}</div>${count("Stock", P.v.used, P.v.cap)}</div>
    <div class="tm-sec"><span>Box ${bi + 1}</span><b class="bx-ct">${BX.boxCount(P.box, bi)}/${BX.BOX_SLOTS}</b><i></i><small class="tm-secn">${P.open ? "Swaps open · at camp" : "🔒 Look only · swaps at camp"}</small></div>
    <div class="bx-field">${b.slots.map((c, i) => spot(api, c, `box:${bi}:${i}`)).join("")}</div>
    ${help(api, def)}</div></div>`;
}

// ───────── Stock tab: the battle panel's full cards
function card(api, P, c) {
  const sel = api.pv.sel === c.key, guard = P.v.guard === c.key;
  return `<button type="button" class="tm-card${sel ? " sel" : ""}${c.spentNow ? " covered" : ""}${R.slotsOf(c) === 2 ? " elite" : ""}" data-action="tm-sel" data-id="${esc(c.key)}" style="--ac:${attOf(c)}">
    <span class="tm-cport">${media(c)}</span><span class="tm-catt">${esc(attL(c))}</span>${R.slotsOf(c) === 2 ? '<span class="tm-celite">Elite · 2 slots</span>' : ""}
    <span class="tm-caff"><span class="rs"><em>RS</em>${c.rs ? elImg(c.rs) : '<i class="q">?</i>'}</span><span class="vu"><em>VU</em>${c.vu ? elImg(c.vu) : '<i class="q">?</i>'}</span><span class="at"><em>ATK</em>${(c.attacks ?? []).map((t) => elImg(t.element)).join("")}</span></span>
    <span class="tm-clv">Lv<b>${Number(c.level) || 0}</b></span><span class="tm-crace">${esc(cap1(c.species))}</span><b class="tm-cname">${esc(c.name)}</b>
    ${c.spentNow ? '<span class="tm-cover"><b>SPENT</b><small>until the scene ends</small></span>' : ""}${guard ? '<em class="tm-guard">GUARD</em>' : ""}</button>`;
}
function stockLeft(api, P) {
  const acc = R.attitudesCount(P.v.creatures, P.v.sceneKey), dmg = R.allOutDamage(P.v.creatures, P.v.sceneKey);
  const empties = Array.from({ length: Math.max(0, P.v.cap - P.v.used) }, () => `<div class="tm-card st-empty"><span>Empty</span></div>`).join("");
  const have = expandedOf(P.a);
  const exp = P.sk.expanded > 0 ? `${sec(`Expanded Party · ${have.length}/${P.sk.expanded}`)}<div class="st-exp">${R.EXTRA_SPECIES.map((s) => { const on = have.includes(s);
    return `<button type="button" class="tm-par${on ? " on" : ""}" data-action="tm-exp" data-id="${s}"${!P.canEdit || (!on && have.length >= P.sk.expanded) ? " disabled" : ""}>${cap1(s)}</button>`; }).join("")}</div>` : "";
  const bon = [`<span><img src="${AO_ICON}" alt=""><span><b>All-Out Attack</b> (10 MP): <em>+${acc}</em> Accuracy or <em>+${dmg}</em> damage</span></span>`]
    .concat(P.sk.intercept ? [`<span>${elImg("earth")}<span><b>Interceptor</b>: a creature guards you, then it's spent until the scene ends</span></span>`] : []).join("");
  return `<div class="fu-tm bxw"><div class="tm-panel bxp">${head("Tether Seal", count("Stock", P.v.used, P.v.cap))}
    <div class="tm-active"><span class="tm-lbl">Tamer</span><span class="tm-me"><img src="${esc(P.a.img)}" alt=""><b>${esc(P.a.name)}</b></span><small class="tm-from">Negotiate SL ${P.sk.negotiate}${P.sk.hybrid ? ` · fusion ${P.v.fuseCharges > 0 ? "ready" : "used"}` : ""}</small></div>
    ${sec("Stock")}<div class="tm-grid st-grid">${P.v.creatures.map((c) => card(api, P, c)).join("")}${empties}</div>
    ${sec("Bonuses", '<small class="tm-secn">Seal creatures only</small>')}<div class="st-bon">${bon}</div>${exp}
    ${help(api, P.v.creatures.length ? "Pick a card for its sheet. Swaps with the Box happen on the Box tab, at camp." : "Your Seal is empty. In battle, use Negotiate (an Objective) on a soldier creature to recruit it.")}</div></div>`;
}

// ───────── the creature sheet (Stock + Box)
function sheet(api, P) {
  const c = api.pv.sel ? find(P, api.pv.sel) : null;
  if (!c) return `<div class="fu-tm bxw"><div class="tm-panel bxp"><div class="tm-head"><span class="tm-slab"><b>Creature</b></span></div>
    <div class="tm-detl empty">Pick a creature to see its sheet.</div>
    <p class="bx-note">Box creatures don't count for anything in play: All-Out Attack, Interceptor and Unleash only see your Seal.</p></div></div>`;
  const L = BX.locate({ creatures: P.v.creatures, box: P.box }, c.key), inSeal = L?.z === "seal";
  const aff = R.ELEMENTS.map((e) => { const m = c.rs === e ? "rs" : c.vu === e ? "vu" : ""; return `<span class="tm-afc ${m}">${elImg(e)}<b>${m ? m.toUpperCase() : "–"}</b></span>`; }).join("");
  const atk = (c.attacks ?? []).map((t) => `<div class="tm-atk" style="--ec:${EL_COL[t.element] ?? "#ccc"}">${elImg(t.element)}<span><b>${esc(t.name)}</b><small>【${esc(t.A1)} + ${esc(t.A2)}】 <span class="tm-dmg">HR + ${R.creatureDamageBonus(P.lv)}</span> <span class="tm-elw" style="--ec:${EL_COL[t.element] ?? "#ccc"}">${esc(t.element)}</span> · ${esc(t.range)}</small></span></div>`).join("");
  const loc = inSeal ? "In your Tether Seal" : L ? `In Box ${L.b + 1} · ${esc(P.box.boxes[L.b].name)}` : "";
  const dis = (on) => (on ? "" : " disabled");
  const ask = api.pv.ask?.key === c.key ? api.pv.ask.kind : null;
  let tools = "";
  if (P.canEdit && ask === "release") tools = `<div class="tm-confirm"><span class="tm-lbl">Release <b>${esc(c.name)}</b>? It goes back to the wild for good.</span><button type="button" class="tm-btn" data-action="tm-releaseok" data-id="${esc(c.key)}">Release</button><button type="button" class="tm-btn ghost" data-action="tm-askno">Keep</button></div>`;
  else if (P.canEdit && ask === "rename") tools = `<div class="tm-confirm"><span class="tm-lbl">New name</span><input class="tm-name-in" data-tmrename maxlength="40" value="${esc(c.name)}"><button type="button" class="tm-btn" data-action="tm-renameok" data-id="${esc(c.key)}">Save</button><button type="button" class="tm-btn ghost" data-action="tm-askno">Cancel</button></div>`;
  else if (P.canEdit) {
    const boxTab = api.tab === "box";
    const mv = boxTab ? `<button type="button" class="tm-btn${api.pv.moving ? "" : " ghost"}" data-action="tm-move"${dis(P.open)}>Move</button>${inSeal
      ? `<button type="button" class="tm-btn ghost" data-action="tm-tobox" data-id="${esc(c.key)}"${dis(P.open)}>Put in Box</button>`
      : `<button type="button" class="tm-btn ghost" data-action="tm-toseal" data-id="${esc(c.key)}"${dis(P.open && R.roomFor(P.v.creatures, c, P.v.cap))}>Take into Seal</button>`}` : "";
    const guard = inSeal && P.sk.intercept ? `<button type="button" class="tm-btn ghost${P.v.guard === c.key ? " on" : ""}" data-action="tm-guard" data-id="${esc(c.key)}">${P.v.guard === c.key ? "Guarding first" : "Guard first"}</button>` : "";
    tools = `<div class="tm-fo bx-fo">${mv}${guard}<button type="button" class="tm-btn ghost" data-action="tm-camp" data-id="${esc(c.key)}">Call to camp</button>
      <button type="button" class="tm-btn ghost" data-action="tm-rename" data-id="${esc(c.key)}">Rename</button><button type="button" class="tm-btn ghost" data-action="tm-release" data-id="${esc(c.key)}">Release</button></div>`;
  }
  const full = api.tab === "box" && !inSeal && P.open && !R.roomFor(P.v.creatures, c, P.v.cap);
  return `<div class="fu-tm bxw"><div class="tm-panel bxp"><div class="tm-head"><span class="tm-slab"><b>Creature</b></span><span class="bx-loc">${loc}</span></div>
    <div class="tm-detl" style="--ac:${attOf(c)}">
      <div class="tm-dport">${media(c)}<span class="tm-catt">${esc(attL(c))}</span>${R.slotsOf(c) === 2 ? '<span class="tm-celite">Elite · 2 slots</span>' : ""}<span class="tm-dlv">Lv<b>${Number(c.level) || 0}</b></span>
        <span class="tm-dname"><small>${esc(cap1(c.species))}${c.from ? ` · ${esc(c.from.join(" + "))}` : ""}</small><b>${esc(c.name)}</b></span>
        ${c.spentNow ? '<span class="tm-cover"><b>SPENT</b><small>until the scene ends</small></span>' : ""}</div>
      ${sec("Affinities", '<small class="tm-secn">kept when it joined</small>')}<div class="tm-affrow">${aff}</div>
      ${sec("Attacks", `<small class="tm-secn"><span class="tm-mp">${R.CREATURE_ATTACK_MP} MP</span> each</small>`)}<div class="tm-atks">${atk}</div>
      ${sec("Talks with", `<small class="tm-secn">${esc((R.PAIR[c.attitude] ?? []).join(" + "))}</small>`)}
      ${tools}${full ? `<p class="bx-note">Your Seal is full: drag this one onto a Seal creature to swap them.</p>` : ""}
    </div></div></div>`;
}

// ───────── Fusion tab
function fusePick(api) { return (api.pv.fuse ??= { sock: [null, null], parent: 0, atks: [], name: "" }); }
function fuseLeft(api, P) {
  const F = fusePick(api), charge = P.v.fuseCharges > 0;
  const sk = (k, n) => { const c = k ? find(P, k) : null;
    return c ? `<button type="button" class="fz-sock on" data-action="tm-unsock" data-id="${n}" style="--ac:${attOf(c)}"><span class="op-ring"></span><span class="op-spr">${media(c)}</span><b>${esc(c.name)}</b><small>${esc(attL(c))} · Lv ${Number(c.level) || 0}</small></button>`
      : `<div class="fz-sock"><span class="op-ring"></span><b>${n ? "Second" : "First"} creature</b><small>Pick from the lists</small></div>`; };
  const pool = (list) => list.map((c) => { const on = F.sock.includes(c.key);
    return `<button type="button" class="op fz-op${on ? " sel" : ""}${c.spentNow ? " spent" : ""}" data-action="tm-sock" data-id="${esc(c.key)}" style="--ac:${attOf(c)}"><span class="op-ring"></span><span class="op-spr">${media(c)}</span><span class="op-tag"><em>Lv</em>${Number(c.level) || 0} ${esc(c.name)}</span></button>`; }).join("");
  const boxed = BX.allBoxed(P.box);
  return `<div class="fu-tm bxw"><div class="tm-panel bxp">${head("Hybridization", count("Charge", charge ? 1 : 0, 1))}
    <div class="fz-row">${sk(F.sock[0], 0)}<span class="fz-plus">+</span>${sk(F.sock[1], 1)}</div>
    ${sec("Seal")}<div class="fz-pool">${pool(P.v.creatures)}</div>
    ${sec("Box", '<small class="tm-secn">fusion is at rest, so the Box counts</small>')}<div class="fz-pool fz-scroll">${pool(boxed)}</div>
    ${help(api, !charge ? "You've fused since your last rest. Rest to fuse again." : F.sock[0] && F.sock[1] ? "Set the result on the right, then Fuse." : "Click two creatures to put them in the sockets.")}</div></div>`;
}
function fuseRight(api, P) {
  const F = fusePick(api), a = F.sock[0] ? find(P, F.sock[0]) : null, b = F.sock[1] ? find(P, F.sock[1]) : null;
  if (!a || !b) return `<div class="fu-tm bxw"><div class="tm-panel bxp">${head("Result")}<div class="tm-detl empty">Two creatures make one. It keeps one parent's attitude and affinities, and up to two of their attacks.</div></div></div>`;
  const elite = P.sk.elite > 0 && (R.slotsOf(a) === 2 || R.slotsOf(b) === 2), max = elite ? 3 : 2;
  const nm = F.name || R.defaultFuseName(F.parent ? b : a, F.parent ? a : b);
  const res = R.fuse(a, b, { parent: F.parent, attacks: F.atks, name: nm, eliteRecruitment: P.sk.elite > 0, key: "__res" });
  const Pp = F.parent ? b : a;
  const aff = R.ELEMENTS.map((e) => { const m = Pp.rs === e ? "rs" : Pp.vu === e ? "vu" : ""; return `<span class="tm-afc ${m}">${elImg(e)}<b>${m ? m.toUpperCase() : "–"}</b></span>`; }).join("");
  const atks = [a, b].flatMap((p, pi) => (p.attacks ?? []).map((t, ai) => { const on = F.atks.some((x) => x[0] === pi && x[1] === ai);
    return `<button type="button" class="tm-atpick${on ? " on" : ""}" data-action="tm-atk" data-id="${pi}:${ai}" style="--ec:${EL_COL[t.element] ?? "#ccc"}"${!on && F.atks.length >= max ? " disabled" : ""}>${elImg(t.element)}${esc(t.name)}</button>`; })).join("");
  const spent = [a, b].some((c) => c.spentNow);
  const can = P.canEdit && P.v.fuseCharges > 0 && res?.ok && !spent;
  return `<div class="fu-tm bxw"><div class="tm-panel bxp">${head("Result")}
    <div class="tm-detl" style="--ac:${attOf(Pp)}">
      <div class="tm-dport fz-port">${media(a)}<span class="fz-ghost">${media(b)}</span><span class="tm-catt">${esc(attL(Pp))}</span>${elite ? '<span class="tm-celite">Elite · 2 slots</span>' : ""}<span class="tm-dlv">Lv<b>${Math.max(Number(a.level) || 0, Number(b.level) || 0)}</b></span>
        <span class="tm-dname"><small>${esc(cap1(Pp.species))}</small><b>${esc(nm)}</b></span></div>
      ${sec("Name")}<input class="fz-name" data-tmnm maxlength="40" value="${esc(nm)}">
      ${sec("Parent", '<small class="tm-secn">attitude + affinities</small>')}
      <div class="fz-par">${[a, b].map((c, j) => `<button type="button" class="tm-par${F.parent === j ? " on" : ""}" data-action="tm-par" data-id="${j}" style="--ac:${attOf(c)}">${media(c)}${esc(c.name)} · ${esc(attL(c))}</button>`).join("")}</div>
      <div class="tm-affrow">${aff}</div>
      ${sec("Attacks", `<small class="tm-secn">up to ${max}${elite ? " · elite parent: the result is elite" : ""}</small>`)}<div class="fz-atks">${atks}</div>
      <div class="tm-fo bx-fo"><button type="button" class="tm-btn" data-action="tm-fuse"${can ? "" : " disabled"}>Fuse</button><button type="button" class="tm-btn ghost" data-action="tm-unsock" data-id="all">Clear</button></div>
      ${res && !res.ok ? `<p class="bx-note">${esc(res.reason)}</p>` : spent ? '<p class="bx-note">Spent creatures can\'t be fused until the scene ends.</p>' : ""}
    </div></div></div>`;
}

// ───────── Box moves (drag or Move) — the store checks the rest rule again on the GM
const locOf = (where) => { const [z, x, y] = String(where).split(":"); return z === "seal" ? { z: "seal", key: x || undefined } : { z: "box", b: Number(x), i: Number(y) }; };
const sameLoc = (p, q) => p.z === q.z && (p.z === "seal" ? p.key === q.key : p.b === q.b && p.i === q.i);
const REASON = { "not-resting": "Swaps open when you rest at camp.", full: "Your Seal has no room for that one.", same: "", "no-creature": "That creature isn't there any more." };
async function doMove(api, fromWhere, toWhere) {
  const P = page(api);
  if (!P.open) { say(api, REASON["not-resting"], true); shake(api, fromWhere); return; }
  const from = locOf(fromWhere), to = locOf(toWhere);
  if (sameLoc(from, to) || (from.z === "seal" && to.z === "seal")) { api.render(); return; }
  const a = from.z === "seal" ? find(P, from.key) : P.box.boxes[from.b]?.slots?.[from.i];
  const b = to.z === "seal" ? (to.key ? find(P, to.key) : null) : P.box.boxes[to.b]?.slots?.[to.i];
  api.busy(true); const r = await storeOp(P.a, "boxMove", { from, to }); api.busy(false);
  api.pv.moving = false;
  if (!r?.ok) { say(api, REASON[r?.reason] ?? `That didn't work (${r?.reason ?? "error"}).`, true); api.render(); return; }
  api.pv.sel = a?.key ?? null;
  api.pv.msgAt = Date.now(); api.pv.msg = b ? `${a?.name} and ${b.name} swapped.` : to.z === "seal" ? `${a?.name} joins your Tether Seal.` : `${a?.name} goes into Box ${to.b + 1}.`;
  api.play?.(api.SND?.move); api.render();
  requestAnimationFrame(() => { const el = api.root()?.querySelector?.(`[data-key="${CSS.escape(a?.key ?? "")}"]`); if (el) { el.classList.remove("jelly"); void el.offsetWidth; el.classList.add("jelly"); } });
}
function shake(api, where) { const el = api.root()?.querySelector?.(`[data-tmbx="${CSS.escape(where)}"]`); if (el) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); } }
function clickSpot(api, where) {
  const P = page(api), L = locOf(where), c = L.z === "seal" ? (L.key ? find(P, L.key) : null) : P.box.boxes[L.b]?.slots?.[L.i];
  if (api.pv.moving && api.pv.sel) { const from = BX.locate({ creatures: P.v.creatures, box: P.box }, api.pv.sel);
    const fw = !from ? null : from.z === "seal" ? `seal:${api.pv.sel}` : `box:${from.b}:${from.i}`;
    if (fw) { doMove(api, fw, where); return; } }
  api.pv.ask = null;
  api.pv.sel = c && api.pv.sel !== c.key ? c.key : null; api.play?.(api.SND?.move); api.render();
}

// pointer drag on the Box tab: a press that never moves is a click
let CUR = null;   // the api of the page now on screen (listeners are bound once per root)
function bindDrag(root) {
  if (!root || root.__tmBoxBound) return; root.__tmBoxBound = true;
  let drag = null; const ghost = () => { let g = document.getElementById("fu-tm-boxghost"); if (!g) { g = document.createElement("div"); g.id = "fu-tm-boxghost"; g.className = "fu-tm"; g.hidden = true; document.body.appendChild(g); } return g; };
  root.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest?.(".fu-cls-tamer [data-tmbx]"); if (!el || ev.button !== 0 || !CUR) return;
    drag = { where: el.dataset.tmbx, key: el.dataset.key ?? null, x: ev.clientX, y: ev.clientY, on: false, over: null, el };
  });
  window.addEventListener("pointermove", (ev) => {
    if (!drag || !drag.key || !CUR) return;
    if (!drag.on && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 6) return;
    if (!drag.on) {
      if (!boxOpen() || !CUR.actor.isOwner) { say(CUR, REASON["not-resting"], true); shake(CUR, drag.where); drag = null; return; }
      drag.on = true; const g = ghost(); g.innerHTML = drag.el.outerHTML; g.hidden = false; drag.el.style.opacity = ".25";
    }
    const g = ghost(); g.style.left = `${ev.clientX}px`; g.style.top = `${ev.clientY}px`;
    const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".fu-cls-tamer [data-tmbx]");
    root.querySelectorAll(".fu-cls-tamer .drop").forEach((x) => x.classList.remove("drop")); if (t) t.classList.add("drop"); drag.over = t;
  });
  window.addEventListener("pointerup", () => {
    if (!drag || !CUR) { drag = null; return; }
    const d = drag; drag = null; ghost().hidden = true; d.el.style.opacity = "";
    root.querySelectorAll(".fu-cls-tamer .drop").forEach((x) => x.classList.remove("drop"));
    if (!d.on) { clickSpot(CUR, d.where); return; }
    if (d.over?.dataset?.tmbx) doMove(CUR, d.where, d.over.dataset.tmbx); else CUR.render();
  });
}

const CAMP_REASON = { closed: "Creatures come out at camp, during free time.", already_out: "Someone of yours is already out at camp. Send it back first.", not_owner: "Only the Tamer's player can call them.", unknown_summon: "That creature can't come out (its original monster is gone).", no_room: "No room beside you.", timeout: "The GM didn't answer." };

registerClassPage({
  id: "tamer",
  label: "Tamer",
  css: "",
  applies: (actor) => actor?.type === "character" && isTamer(actor),
  tabs: (actor) => [{ id: "stock", label: "Stock" }, { id: "box", label: "Box" }, ...(skillsOf(actor).hybrid > 0 ? [{ id: "fusion", label: "Fusion" }] : [])],
  enter(api) { loadCss(); Object.assign(api.pv, { sel: null, fuse: null, bi: 0, moving: false, editing: false, ask: null, msg: "", bad: false }); },
  left(api) { loadCss(); if (api.pv.lastTab !== api.tab) { api.pv.lastTab = api.tab; api.pv.msg = ""; api.pv.moving = false; api.pv.ask = null; } const P = page(api); return api.tab === "fusion" ? fuseLeft(api, P) : api.tab === "box" ? boxLeft(api, P) : stockLeft(api, P); },
  right(api) { const P = page(api); return api.tab === "fusion" ? fuseRight(api, P) : sheet(api, P); },
  mount(api) {
    CUR = api; const root = api.root(); bindDrag(root);
    const inp = root?.querySelector?.("[data-tmboxin]"); if (inp && document.activeElement !== inp) { inp.focus(); inp.select(); }
    const name = root?.querySelector?.(".fu-cls-tamer [data-tmboxname]");
    if (name && !name.__tmDbl) { name.__tmDbl = true; name.addEventListener("dblclick", () => { if (!api.actor.isOwner) return; api.pv.editing = true; api.render(); }); }
    if (inp && !inp.__tmBound) { inp.__tmBound = true; const save = async (keep) => { if (!api.pv.editing) return; api.pv.editing = false;
        if (keep && inp.value.trim()) await storeOp(api.actor, "boxRename", { b: api.pv.bi, name: inp.value }); api.render(); };
      inp.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") save(true); else if (ev.key === "Escape") save(false); });
      inp.addEventListener("blur", () => save(true)); }
    const rn = root?.querySelector?.(".fu-cls-tamer [data-tmrename]");
    if (rn && !rn.__tmBound) { rn.__tmBound = true; rn.focus(); rn.select();
      rn.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") root.querySelector('.fu-cls-tamer [data-action="tm-renameok"]')?.click(); else if (ev.key === "Escape") { api.pv.ask = null; api.render(); } }); }
  },
  key(api, k) {
    if (k === "Escape" && (api.pv.moving || api.pv.ask)) { api.pv.moving = false; api.pv.ask = null; api.render(); return true; }
    if (api.tab === "box" && (k === "[" || k === "]")) { api.pv.bi = (api.pv.bi + (k === "]" ? 1 : -1) + BX.BOX_COUNT) % BX.BOX_COUNT; api.pv.editing = false; api.play?.(api.SND?.move); api.render(); return true; }
    return false;
  },
  input(api, ev) { const i = ev?.target?.closest?.("[data-tmnm]"); if (i) { fusePick(api).name = i.value; const d = api.root()?.querySelector?.(".fu-cls-tamer .fz-port .tm-dname b"); if (d) d.textContent = i.value; } },
  async click(api, action, el) {
    const id = el?.dataset?.id, P = page(api), F = fusePick(api);
    if (action === "tm-sel") { api.pv.ask = null; api.pv.sel = api.pv.sel === id ? null : id; api.play?.(api.SND?.move); api.render(); return; }
    if (action === "tm-boxnav") { api.pv.bi = (api.pv.bi + Number(id) + BX.BOX_COUNT) % BX.BOX_COUNT; api.pv.editing = false; api.play?.(api.SND?.move); api.render(); return; }
    if (action === "tm-sock") {
      const c = find(P, id); if (c?.spentNow) { say(api, "Spent creatures can't be fused until the scene ends.", true); return; }
      const j = F.sock.indexOf(id); if (j >= 0) F.sock[j] = null; else if (!F.sock[0]) F.sock[0] = id; else if (!F.sock[1]) F.sock[1] = id; else F.sock[1] = id;
      F.atks = []; F.name = ""; F.parent = 0; api.play?.(api.SND?.move); api.render(); return;
    }
    if (action === "tm-unsock") { if (id === "all") api.pv.fuse = null; else { F.sock[Number(id)] = null; F.atks = []; F.name = ""; } api.render(); return; }
    if (action === "tm-par") { F.parent = Number(id) || 0; F.name = ""; api.render(); return; }
    if (action === "tm-atk") { const [p, i] = String(id).split(":").map(Number); const j = F.atks.findIndex((x) => x[0] === p && x[1] === i); if (j >= 0) F.atks.splice(j, 1); else F.atks.push([p, i]); api.render(); return; }
    if (action === "tm-askno") { api.pv.ask = null; api.render(); return; }
    if (!P.canEdit) return;
    if (action === "tm-move") { if (!P.open) { say(api, REASON["not-resting"], true); return; } api.pv.moving = !api.pv.moving; api.render(); return; }
    if (action === "tm-tobox") { const L = BX.firstFree(P.box, api.pv.bi); if (!L) { say(api, "Every box is full.", true); return; } api.pv.bi = L.b; await doMove(api, `seal:${id}`, `box:${L.b}:${L.i}`); return; }
    if (action === "tm-toseal") { const L = BX.locate({ creatures: P.v.creatures, box: P.box }, id); if (L?.z === "box") await doMove(api, `box:${L.b}:${L.i}`, "seal:"); return; }
    if (action === "tm-exp") { const on = expandedOf(P.a).includes(id); await P.a.update({ [`flags.${MOD}.expanded_party_${id}`]: !on }); api.render(); return; }
    if (action === "tm-guard") { await storeOp(P.a, "setGuard", { key: P.v.guard === id ? null : id }); api.render(); return; }
    if (action === "tm-release" || action === "tm-rename") { api.pv.ask = { kind: action.slice(3), key: id }; api.render(); return; }
    if (action === "tm-releaseok") { const c = find(P, id); api.pv.ask = null; if (!c) { api.render(); return; }
      api.busy(true); await storeOp(P.a, "release", { key: id }); api.busy(false); api.pv.sel = null; api.pv.msgAt = Date.now(); api.pv.msg = `${c.name} goes back to the wild.`; api.render(); return; }
    if (action === "tm-renameok") { const nm = api.root()?.querySelector?.(".fu-cls-tamer [data-tmrename]")?.value?.trim(); api.pv.ask = null;
      if (nm) await storeOp(P.a, "rename", { key: id, name: nm }); api.render(); return; }
    if (action === "tm-camp") {
      const c = find(P, id); if (!c) return;
      try {
        const core = await import("../camp-system/camp-summons-core.js");
        const r = await core.request("summon", { ownerActorId: P.a.id, key: `tamer:${id}` });
        say(api, r?.ok ? `${c.name} comes out to the campfire.` : CAMP_REASON[r?.reason] ?? `It can't come out right now (${r?.reason ?? "error"}).`, !r?.ok);
      } catch (e) { console.warn("[FU Tamer] camp call", e); say(api, "It can't come out right now.", true); }
      return;
    }
    if (action === "tm-fuse") {
      const a = find(P, F.sock[0]), b = find(P, F.sock[1]); if (!a || !b) return;
      const name = (api.root()?.querySelector?.(".fu-cls-tamer [data-tmnm]")?.value ?? F.name ?? "").trim();
      api.busy(true);
      const r = await storeOp(P.a, "fuse", { a: a.key, b: b.key, parent: F.parent, attacks: F.atks, name });
      api.busy(false);
      if (!r?.ok) { say(api, r?.reason === "no-charge" ? "You've already fused since your last rest." : r?.reason === "full" ? "The result is elite and your Seal has no room for it." : `That fusion didn't work (${r?.reason ?? "error"}).`, true); return; }
      // tm_fuse on its own stage over the whole menu (the page redraws under it as the stock changes)
      const art = (c) => ({ src: c.battler || c.img, nat: -1, attitude: c.attitude });
      try { await (await import("./tamer-fuse.js")).playFuseStage({ a: art(a), b: art(b), fused: art(r.creature), keep: F.parent }); } catch (e) { console.warn("[FU Tamer] fuse anim", e); }
      // land on the result: its sheet, on the tab where it now lives (the Seal → Stock, the Box → Box at its box)
      const key = r.creature?.key ?? null, P2 = page(api), L = key ? BX.locate({ creatures: P2.v.creatures, box: P2.box }, key) : null;
      api.pv.fuse = null; api.pv.sel = key;
      if (L?.z === "box") { api.pv.bi = L.b; api.setTab?.("box"); } else api.setTab?.("stock");
      api.pv.lastTab = L?.z === "box" ? "box" : "stock";
      api.pv.msgAt = Date.now(); api.pv.msg = `${r.creature?.name ?? "The new creature"} is born. The fusion charge is spent until your next rest.`; api.render();
      requestAnimationFrame(() => { const el = api.root()?.querySelector?.(`.fu-cls-tamer [data-key="${CSS.escape(key ?? "")}"], .fu-cls-tamer [data-action="tm-sel"][data-id="${CSS.escape(key ?? "")}"]`);
        if (el) { el.classList.remove("jelly"); void el.offsetWidth; el.classList.add("jelly"); } });
    }
  },
});

export function openClassPage(actor) {
  return globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id });
}
