/**
 * Gourmet — the Party Menu class page (approved mockup r2, decisions 1, 6, 10, 11, 12).
 *   Pantry    the five taste jars + Pick (Pantry + bag materials, r7), the cap bar, the Pot button, and the Materials
 *             grid of this character's bag (tabs by taste; materials count as ingredients where they are).
 *   Cookbook  the flavour grid (mockup r3): the 15 pairs as a taste-by-taste chart, coloured by Serve / Strike / Either.
 *   Dishes    saved dishes: rename, choose a Forge food icon (Item Icon/Food/, a tab per folder), delete; the last
 *             unsaved cook waits on top with Save as dish (the Kitchen closes on Cook, so the save lives here).
 *   House     Specialty of the House: the recipe and its effects; set once here when the Heroic is learned.
 * Writes go through the GM op socket (gourmet-store.js). Only the character's owner (or the GM) can change things.
 * Jelly motion is scoped to this page (decision 12).
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";
import { matsOf, gridHTML as matGrid, tipHTML as matTip, gridCSS as matGridCSS, clickCount } from "./gourmet-mats.js";
import { isGourmet, stateOf, capFor, skillsOf, skillItem, levelOf, op } from "./gourmet-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { renderLinkedText } from "../linked-text/lt-render.js";
import { playPickupSfx, playDropSfx } from "./gourmet-sfx.js";
import { tagEffect, attrChip, elemChip, GX_CSS, CAT, CAT_OF, catOf, catIconHTML } from "./gourmet-fxtext.js";
const POT_IMG = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/pht.png";

const T = R.TASTES, TN = R.TNAME;
const STATUS_RE = /\b(Dazed|Enraged|Poisoned|Shaken|Slow|Weak)\b/gi;   // picks are stored lower-case
const tc = (t) => TASTE_COLOR[t] ?? TASTE_COLOR.pick;

let ICONS = null;   // { folders: [{ name, files }] } | { error } — fetched once per client

function tabsOf(actor) {
  const st = stateOf(actor);
  const tabs = [{ id: "pantry", label: "Pantry" }, { id: "book", label: "Cookbook" }, { id: "dish", label: "Dishes" }];
  if (st.house || skillsOf(actor).specialty) tabs.push({ id: "house", label: "House Recipe" });
  return tabs;
}

function page(api) {
  const { actor, esc } = api;
  const st = stateOf(actor), cap = capFor(actor), lv = levelOf(actor);
  const fx = (text) => renderLinkedText(tagEffect(esc(text).replace(STATUS_RE, "@Status[$1]")));
  const kb = api.kbd;
  const dots = (ts) => `<span class="tz">${ts.map((t) => `<i style="--tc:${tc(t)}"></i>`).join("")}</span>`;
  const chip = (t) => `<span class="tl2" style="--tc:${tc(t)}"><i></i>${TN[t]}</span>`;
  const canEdit = actor.isOwner;
  const mats = matsOf(actor), have = clickCount(st.pantry, mats);
  return { st, cap, lv, fx, kb, dots, chip, canEdit, esc, mats, have };
}

/** The ids the arrows walk through on the current tab. */
function selList(api, P) {
  const { st } = P;
  if (api.tab === "pantry") return [...T.map((t) => `jar:${t}`), ...(st.pantry.pick ? ["jar:pick"] : []), ...P.mats.filter((m) => !api.pv.mtab || m.taste === api.pv.mtab).map((m) => `mat:${m.id}`)];
  if (api.tab === "book") return R.allPairs();
  if (api.tab === "dish") return [...(st.last ? ["last"] : []), ...st.dishes.map((d) => d.id)];
  if (api.tab === "house") return st.house ? st.house.effects : [];
  return [];
}
function curSel(api, P) {
  const list = selList(api, P);
  const pv = api.pv;
  pv.sel ??= {};
  // The Cookbook opens on the first pair you know (mockup r2).
  const first = api.tab === "book" ? (list.find((k) => P.st.book[k]) ?? list[0]) : list[0];
  if (!list.includes(pv.sel[api.tab])) pv.sel[api.tab] = first ?? null;
  return pv.sel[api.tab];
}

// ── Pantry ──
/** The shared Materials grid, wired to the Party Menu's clicks (data-action) instead of the Pot's drag. */
const menuGrid = (html) => html.replace(/class="mt-tab/g, 'class="pm-hit mt-tab').replace(/data-mtab="/g, 'data-action="gc-mtab" data-mtab="')
  .replace(/class="mt-cell/g, 'class="pm-hit mt-cell').replace(/data-mat="([^"]*)"/g, 'data-action="gc-sel" data-sel="mat:$1"').replace(/ draggable="false"/g, "");
function pantryLeft(api, P) {
  const { st, cap, esc, mats } = P;
  const sel = curSel(api, P), held = R.heldOf(st);
  const landed = api.pv.landed; api.pv.landed = null;
  const mm = (t) => mats.filter((m) => m.taste === t).reduce((n, m) => n + m.qty, 0);
  const jars = T.map((t) => `<div class="cpj pm-hit${st.pantry[t] + mm(t) ? "" : " zero"}${sel === `jar:${t}` ? " is-sel" : ""}${landed === t ? " landed" : ""}" style="--tc:${tc(t)}" data-action="gc-sel" data-sel="jar:${t}"><img src="${TASTE_ICON[t]}" alt=""><span class="n">${st.pantry[t] + mm(t)}</span><span class="t">${TN[t]}</span><span class="plusm">${st.pantry[t]} + ${mm(t)} mat.</span></div>`).join("")
    + `<div class="cpj pick pm-hit${st.pantry.pick ? "" : " zero"}${sel === "jar:pick" ? " is-sel" : ""}" style="--tc:${tc("pick")}" data-action="gc-sel" data-sel="jar:pick"><span class="q">?</span><span class="n">${st.pantry.pick}</span><span class="t">Pick</span></div>`;
  const msel = String(sel ?? "").startsWith("mat:") ? sel.slice(4) : null;
  return `<div class="cp-lime"><div class="cp-cap"><span class="pm-label">Pantry</span><span class="bar"><i style="width:${Math.min(100, (held / cap) * 100)}%"></i></span><span>${held} / ${cap}</span>${P.canEdit ? `<button type="button" class="cp-potbtn pm-hit" data-action="gc-pot" data-tooltip="Open the Pot: cook now (P)" aria-label="Open the Pot"><img src="${POT_IMG}" alt=""></button>` : ""}</div>
    <div class="cp-jars">${jars}</div>
    <div class="pm-section"><span>Materials in the bag</span><b>${mats.reduce((n, m) => n + m.qty, 0)}</b></div>
    <div class="cp-mats">${menuGrid(matGrid(mats, api.pv.mtab ?? "", {}, tc, { sel: msel }))}</div>
    <div class="cp-matnote">Materials count as ingredients of their taste: no need to move them. Locked ones (rare, or a hot-pot recipe core) are only used when you drag them into the Pot yourself.</div></div>`;
}
function pantryRight(api, P) {
  const { st, fx, esc, mats } = P;
  const sel = curSel(api, P) ?? "";
  const [k, id] = sel.split(":");
  const wrap = (h) => `<div class="cp-lime">${h}</div>`;
  if (k === "mat") {
    const m = mats.find((x) => x.id === id);
    return wrap(m ? `<div class="cp-detail">${matTip(m, 0, tc)}</div>` : `<div class="pm-empty">Pick a jar or a material.</div>`);
  }
  if (k === "jar" && id === "pick") return wrap(`<div class="pm-detail-head"><div><div class="pm-detail-name">Pick ingredients</div><div class="pm-sub">${st.pantry.pick} waiting</div></div></div><div class="cp-detail"><p>A 6 on the taste die: you choose its taste. Set it in the Pot (click a colour under the “?” jar).</p></div>`);
  if (k === "jar" && T.includes(id)) {
    const known = R.allPairs().filter((p) => p.split("+").includes(id) && st.book[p]);
    const mm = mats.filter((m) => m.taste === id).reduce((n, m) => n + m.qty, 0);
    return wrap(`<div class="pm-detail-head"><img src="${TASTE_ICON[id]}" alt=""><div><div class="pm-detail-name">${TN[id]}</div><div class="pm-sub">Pantry jar · ${st.pantry[id]} held + ${mm} in materials</div></div></div>
      <div class="cp-detail"><p><b>Pairs with ${TN[id]} you know</b></p>${known.length ? `<ul class="cp-ul">${known.map((p) => `<li>${p.split("+").map((x) => TN[x]).join(" + ")}: ${fx(R.effectText(st.book[p], P.lv))}</li>`).join("")}</ul>` : `<p class="pm-sub">None yet.</p>`}</div>`);
  }
  return wrap(`<div class="pm-empty">Pick a jar or a material.</div>`);
}

// ── Cookbook: the flavour grid (approved mockup r3, 12-17) ──
// A type chart of the 15 pairs: tastes on both edges (with the Pantry count), one cell per pair in the upper half,
// two words per cell, coloured by who you use it on. Spec = class-design/gourmet app.js bookGrid(); keep in step.
const SIDE = Object.freeze({ 1: "serve", 3: "serve", 4: "serve", 10: "serve", 11: "serve", 2: "strike", 5: "strike", 6: "strike", 7: "strike", 8: "strike", 9: "strike", 12: "either" });
const SIDES = Object.freeze(["serve", "strike", "either", "unk"]);
const SIDE_TXT = Object.freeze({ serve: "Serve", strike: "Strike", either: "Either", unk: "Not found" });
const SIDE_HINT = Object.freeze({ serve: "use on allies", strike: "use on enemies", either: "allies or enemies", unk: "cook it to find out" });
const ATTR_ABBR = Object.freeze({ Dexterity: "DEX", Insight: "INS", Might: "MIG", Willpower: "WLP" });
const cap1 = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);
const sideOf = (e) => (e ? SIDE[e.roll] ?? "either" : "unk");
// CAT / CAT_OF / catOf: gourmet-fxtext.js (shared with the battle Cooking menu).
/** Two short HTML lines for a cell: [what, detail]. Elements wear their damage colour, attributes the sheet's die icon (user 12-17). */
function shortFx(e, lv) {
  const hi = lv >= 30, p = escH(cap1(e.pick)), el = elemChip(escH(e.pick));
  switch (e.roll) {
    case 1: return ["Cure", p]; case 2: return ["Inflict", p];
    case 3: return ["Heal HP", `+${hi ? 50 : 40}`]; case 4: return ["Heal MP", `+${hi ? 50 : 40}`];
    case 5: return ["Damage", `${hi ? 30 : 20} ${el}`]; case 6: return ["Marinate", `${el} +5`];
    case 7: return ["No Guard", "next turn"]; case 8: return ["No Spell", "next turn"]; case 9: return ["No Skill", "next turn"];
    case 10: return ["Resist", el]; case 11: return [attrChip(e.pick, 1), "die size +1"]; default: return ["Season", `all ${el}`];
  }
}
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** Can the Pantry cook this pair right now? (Pick ingredients are not counted: their taste isn't set yet.) */
const canCook = (st, a, b) => (a === b ? st.pantry[a] >= 2 : st.pantry[a] >= 1 && st.pantry[b] >= 1);
const pairCell = (r, c) => R.pairKey(r, c);

function bookLeft(api, P) {
  const { st, esc } = P;
  const sel = curSel(api, P) ?? "", [sa, sb] = sel.split("+"), filt = api.pv.side || "";
  const cnt = { serve: 0, strike: 0, either: 0, unk: 0 };
  R.allPairs().forEach((k) => { cnt[sideOf(st.book[k])]++; });
  const seg = SIDES.filter((s) => cnt[s]).map((s) => `<span class="kb-seg s-${s}" style="flex:${cnt[s]}" data-tooltip="${cnt[s]} ${SIDE_TXT[s]}"><b>${cnt[s]}</b></span>`).join("");
  const legend = SIDES.map((s) => `<button type="button" class="kb-chip pm-hit s-${s}${filt === s ? " is-on" : ""}" data-action="gc-side" data-side="${s}" aria-pressed="${filt === s}"><i></i><b>${cnt[s]}</b>${SIDE_TXT[s]}<small>${SIDE_HINT[s]}</small></button>`).join("");
  const head = (t, cls) => `<div class="fg-h ${cls}${t === sa || t === sb ? " is-hl" : ""}" style="--tc:${tc(t)}" data-tooltip="${TN[t]}: ${st.pantry[t]} in the Pantry"><img src="${TASTE_ICON[t]}" alt=""><span>${TN[t]}</span><em>${st.pantry[t]}</em></div>`;
  let g = `<div class="fg-corner">Solid = you can cook it now</div>` + T.map((t) => head(t, "top")).join("");
  T.forEach((r, i) => {
    g += head(r, "side");
    T.forEach((c, j) => {
      if (j < i) { g += `<div class="fg-x"></div>`; return; }
      const k = pairCell(r, c), e = st.book[k], side = sideOf(e), f = e ? shortFx(e, P.lv) : ["?", "new pair"];
      const ready = canCook(st, r, c), dim = filt && filt !== side;
      const cat = catOf(e);
      const tip = `${TN[r]} + ${TN[c]}: ${e ? cat.name + " · " : ""}${e ? esc(R.effectText(e, P.lv)) : "not found yet"}${ready ? "" : " (not enough in the Pantry)"}`;
      g += `<button type="button" class="fg-c pm-hit s-${side}${ready ? "" : " far"}${sel === k ? " is-sel" : ""}${dim ? " dim" : ""}" data-action="gc-sel" data-sel="${k}" data-tooltip="${tip}"><b>${e?.roll === 11 ? "" : `<i class="fa-solid ${cat.icon}" aria-hidden="true"></i>`}${e ? f[0] : "?"}</b><small>${e ? f[1] : "new pair"}</small></button>`;
    });
  });
  return `<div class="fg">${g}</div><div class="kb"><div class="kb-top"><span class="pm-label">Your kit</span><b>${15 - cnt.unk} / 15 pairs found</b></div><div class="kb-bar">${seg}</div><div class="kb-legend">${legend}</div></div>`;   // the chart first, the summary under it (user 12-17)
}
/** Arrow keys walk the grid like the board it is: left/right along the row, up/down along the column (upper half only). */
function gridStep(k, key) {
  const [a, b] = (k || "bitter+bitter").split("+");
  let i = T.indexOf(a), j = T.indexOf(b);
  if (key === "ArrowLeft") j = Math.max(i, j - 1);
  else if (key === "ArrowRight") j = Math.min(4, j + 1);
  else if (key === "ArrowUp") i = Math.max(0, i - 1);
  else if (key === "ArrowDown") i = Math.min(j, i + 1);
  return pairCell(T[i], T[j]);
}
function bookRight(api, P) {
  const { st, fx, chip, esc } = P;
  const k = curSel(api, P);
  if (!k) return `<div class="pm-empty">Pick a pair.</div>`;
  const e = st.book[k], ts = k.split("+"), uses = st.dishes.filter((d) => R.pairsOf(d.tastes).includes(k));
  const icon = skillItem(api.actor, "cooking")?.img ?? "";
  return `<div class="pm-detail-head">${icon ? `<img src="${esc(icon)}" alt="">` : ""}<div><div class="pm-detail-name">${ts.map((t) => TN[t]).join(" + ")}</div><div class="pm-sub">${e ? `d12 = ${e.roll} · ${esc(R.D12[e.roll].name)}` : "Not found yet"}</div></div></div>
    <div class="cp-detail"><div class="row">${ts.map(chip).join("")}</div><p class="fg-side s-${sideOf(e)}"><i></i><b>${SIDE_TXT[sideOf(e)]}</b> · ${SIDE_HINT[sideOf(e)]}</p>${e ? `<p class="fg-cat"><i class="fa-solid ${catOf(e).icon}" aria-hidden="true"></i><b>${catOf(e).name}</b> · ${catOf(e).hint}</p>` : ""}<p>${e ? fx(R.effectText(e, P.lv)) : "Cook these two tastes together to roll its effect."}</p><p class="pm-sub">${canCook(st, ts[0], ts[1]) ? "You can cook it now." : `Not enough in the Pantry right now (needs ${ts[0] === ts[1] ? `2 ${TN[ts[0]]}` : `${TN[ts[0]]} and ${TN[ts[1]]}`}).`}</p>${uses.length ? `<p><b>In your dishes:</b> ${uses.map((d) => esc(d.name)).join(", ")}</p>` : ""}</div>`;
}

// ── Dishes ──
function dishEffects(P, tastes) {
  return R.pairsOf(tastes).map((k) => (P.st.book[k] ? P.fx(R.effectText(P.st.book[k], P.lv)) : `${k.split("+").map((x) => TN[x]).join(" + ")}: not found yet`));
}
/** r6: what a dish uses (taste icon + amount; red when short) and its effect chips in Serve / Strike colours. */
function costHTML(P, ts) {
  const c = {}; ts.forEach((t) => { c[t] = (c[t] || 0) + 1; });
  return `<span class="cp-cost">${T.filter((t) => c[t]).map((t) => `<span class="cp-ci${P.have[t] < c[t] ? " short" : ""}" style="--tc:${tc(t)}" data-tooltip="${c[t]} ${TN[t]} (you have ${P.have[t]})"><img src="${TASTE_ICON[t]}" alt="${TN[t]}"><b>${c[t]}</b></span>`).join("")}</span>`;
}
function fxChips(P, d) {
  return `<span class="cp-fxc">${R.pairsOf(d.tastes).map((k) => { const e = P.st.book[k], sd = sideOf(e); return `<span class="cp-fx s-${sd}" data-tooltip="${e ? P.esc(R.effectText(e, P.lv)) : "Not found yet"}">${e ? catIconHTML(e) : "?"}</span>`; }).join("")}</span>`;
}
function dishLeft(api, P) {
  const { st, dots, esc } = P;
  const sel = curSel(api, P);
  const last = st.last ? `<div class="pm-section"><span>Last cooked</span><b></b></div><div class="cp-list one"><div class="pm-skill pm-hit${sel === "last" ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="last"><span class="pm-skill-name">${esc(R.autoName(st.last.tastes))}</span>${dots(st.last.tastes)}</div></div>` : "";
  return `<div class="cp-lime">${last}<div class="pm-section"><span>Saved dishes</span><b>${st.dishes.length}</b></div><div class="cp-list one">${st.dishes.map((d) => `<div class="pm-skill pm-hit cp-dishrow${sel === d.id ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="${esc(d.id)}">${d.icon ? `<img src="${esc(d.icon)}" alt="">` : `<span class="noimg"></span>`}<span class="pm-skill-name">${esc(d.name)}</span>${fxChips(P, d)}${costHTML(P, d.tastes)}</div>`).join("") || `<div class="pm-empty">Cook in the Pot, then press Save as dish.</div>`}</div></div>`;
}
function dishRight(api, P) {
  const { st, chip, kb, esc } = P;
  const sel = curSel(api, P);
  if (sel === "last" && st.last) {
    return `<div class="cp-lime"><div class="pm-detail-head"><div><div class="pm-detail-name">${esc(R.autoName(st.last.tastes))}</div><div class="pm-sub">Your last cook · not saved</div></div></div>
      <div class="cp-detail"><div class="row">${st.last.tastes.map(chip).join("")}</div><p><b>What it does now</b></p><ul class="cp-ul">${dishEffects(P, st.last.tastes).map((x) => `<li>${x}</li>`).join("")}</ul>
      ${P.canEdit ? `<div class="row"><button type="button" class="pm-btn pm-hit" data-action="gc-save">Save as dish ${kb("Enter")}</button></div><p class="pm-sub">Keeps these tastes with a name and an icon of your choice.</p>` : ""}</div></div>`;
  }
  const d = st.dishes.find((x) => x.id === sel);
  if (!d) return `<div class="cp-lime"><div class="pm-empty">Pick a dish.</div></div>`;
  const draft = api.pv.draft?.[d.id] ?? d.name;
  const fxList = R.pairsOf(d.tastes).map((k) => { const e = st.book[k], sd = sideOf(e); return `<li class="s-${sd}"><span class="cp-fxi">${e ? catIconHTML(e) : "?"}</span><span>${e ? P.fx(R.effectText(e, P.lv)) : `${k.split("+").map((x) => TN[x]).join(" + ")}: not found yet`}</span></li>`; }).join("");
  return `<div class="cp-lime"><div class="cp-detail"><div class="row top">
      <span class="cp-bigicon${P.canEdit ? " pm-hit" : ""}" ${P.canEdit ? `data-action="gc-icon" title="Change the icon"` : ""}>${d.icon ? `<img src="${esc(d.icon)}" alt="">` : ""}</span>
      <div class="grow"><span class="pm-label">Name</span>${P.canEdit ? `<input type="text" class="pm-search gc-name" maxlength="40" value="${esc(draft)}" data-id="${esc(d.id)}">` : `<div class="pm-detail-name">${esc(d.name)}</div>`}<div class="row">${d.tastes.map(chip).join("")}</div></div></div>
    <p><b>Uses</b> ${costHTML(P, d.tastes)}</p><p><b>What it does now</b></p><ul class="cp-ul cp-fxul">${fxList}</ul>
    <p><b>In battle</b> <span class="pm-sub">· which Cooking tab it sits in</span></p><div class="row">${["serve", "strike"].map((sd) => `<button type="button" class="pm-btn${P.canEdit ? " pm-hit" : ""} gc-sideb${R.sideOfDish(st, d) === sd ? " is-on" : ""}" ${P.canEdit ? `data-action="gc-dside" data-id="${sd}"` : "disabled"}>${sd === "serve" ? "Serve · allies" : "Strike · enemies"}</button>`).join("")}</div>
    <p class="pm-sub">The Pot and the battle Cooking menu show it with this name and icon.${api.pv.confirmDel === d.id ? ` <b>Press Delete again to delete it.</b>` : ""}</p></div></div>`;
}

// ── House ──
function houseSetup(api, P) {
  const hs = api.pv.hs ??= { tastes: [], effects: [], type: "light" };
  return hs;
}
function houseLeft(api, P) {
  const { st, fx, esc } = P;
  if (st.house) {
    const sel = curSel(api, P), sType = st.house.type === "dark" ? "dark" : "light";
    return `<div class="pm-section"><span>House tastes</span><b>3</b></div><div class="cp-list">${st.house.tastes.map((t) => `<div class="pm-skill" style="--tc:${tc(t)}"><img src="${TASTE_ICON[t]}" alt=""><span class="pm-skill-name">${TN[t]}</span></div>`).join("")}</div>
      <div class="pm-section"><span>House effects · ${sType === "dark" ? "Dark" : "Light"}</span><b>3</b></div><div class="cp-list one">${st.house.effects.map((id) => `<div class="pm-skill pm-hit${sel === id ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="${id}"><span class="pm-skill-name">${fx(R.specialtyText(id, P.lv, sType))}</span></div>`).join("")}</div>`;
  }
  if (!P.canEdit) return `<div class="pm-empty">No House Recipe yet.</div>`;
  const hs = houseSetup(api, P);
  return `<div class="pm-section"><span>Choose 3 tastes</span><b>${hs.tastes.length} / 3</b></div>
    <div class="cp-list">${T.map((t) => `<div class="pm-skill pm-hit${hs.tastes.includes(t) ? " is-sel" : ""}" data-action="gc-hs-t" data-id="${t}" style="--tc:${tc(t)}"><img src="${TASTE_ICON[t]}" alt=""><span class="pm-skill-name">${TN[t]}</span>${hs.tastes.includes(t) ? `<i class="fas fa-check"></i>` : ""}</div>`).join("")}</div>
    <div class="pm-section"><span>Light or Dark</span><b></b></div>
    <div class="cp-list">${["light", "dark"].map((ty) => `<div class="pm-skill pm-hit${hs.type === ty ? " is-sel" : ""}" data-action="gc-hs-type" data-id="${ty}"><span class="pm-skill-name">${ty === "light" ? "Light" : "Dark"}</span>${hs.type === ty ? `<i class="fas fa-check"></i>` : ""}</div>`).join("")}</div>
    <div class="pm-section"><span>Choose 3 effects</span><b>${hs.effects.length} / 3</b></div>
    <div class="cp-list one">${R.SPECIALTY.map((s) => `<div class="pm-skill pm-hit${hs.effects.includes(s.id) ? " is-sel" : ""}" data-action="gc-hs-e" data-id="${s.id}"><span class="pm-skill-name">${fx(R.specialtyText(s.id, P.lv, hs.type))}</span>${hs.effects.includes(s.id) ? `<i class="fas fa-check"></i>` : ""}</div>`).join("")}</div>`;
}
function houseRight(api, P) {
  const { st, fx, chip, kb, esc } = P;
  const img = skillItem(api.actor, "specialty")?.img ?? "";
  const head = `<div class="pm-detail-head">${img ? `<img src="${esc(img)}" alt="">` : ""}<div><div class="pm-detail-name">Specialty of the House</div><div class="pm-sub">${st.house ? "Your House Recipe" : "Set it once"}</div></div></div>`;
  if (st.house) {
    const id = curSel(api, P), sType = st.house.type;
    return `${head}<div class="cp-detail"><div class="row">${st.house.tastes.map(chip).join("")}</div>${id ? `<p>${fx(R.specialtyText(id, P.lv, sType))}</p>` : ""}<p class="pm-sub">Cook exactly these 3 tastes in a conflict to use the House effects instead of the pairs.</p></div>`;
  }
  if (!P.canEdit) return head;
  const hs = houseSetup(api, P), ready = hs.tastes.length === 3 && hs.effects.length === 3;
  return `${head}<div class="cp-detail"><p>Pick 3 tastes, Light or Dark, and 3 effects. Cook exactly those 3 tastes in a conflict and the dish does these effects instead of its pairs.</p>
    <div class="row">${hs.tastes.map(chip).join("") || `<span class="pm-sub">No tastes yet.</span>`}</div>
    <ul class="cp-ul">${hs.effects.map((id) => `<li>${fx(R.specialtyText(id, P.lv, hs.type))}</li>`).join("")}</ul>
    <div class="row"><button type="button" class="pm-btn pm-hit" data-action="gc-hs-set" ${ready ? "" : "disabled"}>Set House Recipe ${kb("Enter")}</button></div>
    <p class="pm-sub">This is set once.${api.pv.confirmHouse ? ` <b>Press Enter again to set it.</b>` : ""}</p></div>`;
}

// ── icon picker (decision 11) ──
async function loadIcons(api) {
  if (ICONS && !ICONS.error) return ICONS;
  const res = await op(api.actor, "listIcons");
  ICONS = res?.ok && res.folders?.length ? { folders: res.folders } : { error: res?.reason ?? "empty" };
  // Library out of reach: the five ingredient pictures still let a dish get an icon.
  if (ICONS.error) { console.warn("[FU Gourmet] icon library:", ICONS.error); ICONS = { folders: [{ name: "Ingredient", files: T.map((t) => TASTE_ICON[t]) }], fallback: true }; setTimeout(() => { if (ICONS?.fallback) ICONS = null; }, 60000); }
  return ICONS;
}
function pickerHTML(api, P) {
  const p = api.pv.picker;
  if (!p) return "";
  const { esc, kb } = P;
  let body;
  if (!ICONS) body = `<div class="pm-empty">Opening the icon library…</div>`;
  else if (ICONS.error || !ICONS.folders.length) body = `<div class="pm-empty">The icon library can't be reached right now (a GM must be online).</div>`;
  else {
    const f = ICONS.folders.find((x) => x.name === p.folder) ?? ICONS.folders[0];
    p.folder = f.name;
    body = `<div class="pm-tabs gc-ptabs">${ICONS.folders.map((x) => `<span class="pm-tab pm-hit ${x.name === f.name ? "is-on" : ""}" data-action="gc-pf" data-id="${esc(x.name)}">${esc(x.name)}</span>`).join("")}</div>
      <div class="cp-grid">${f.files.map((src) => { let n = src.split("/").pop().split("?")[0]; try { n = decodeURIComponent(n); } catch { /* keep */ } return `<span class="ic pm-hit ${p.icon === src ? "is-on" : ""}" data-action="gc-ic" data-src="${esc(src)}" title="${esc(n.replace(/\.[a-z0-9]+$/i, ""))}"><img src="${esc(src)}" alt="" loading="lazy"></span>`; }).join("")}</div>`;
  }
  return `<div class="cp-pick"><div class="pm-win"><div class="pm-crumbs"><span class="pm-label">Choose an icon</span><span class="pm-crumbsep">›</span><b class="pm-crumb is-here">Item Icon / Food${p.folder ? ` / ${esc(p.folder)}` : ""}</b></div>
    ${body}
    <div class="cp-foot"><span>From your Forge library. New folders you upload appear as tabs.</span><span class="btns"><button type="button" class="pm-btn pm-hit" data-action="gc-pick-cancel">Cancel ${kb("Escape")}</button><button type="button" class="pm-btn pm-hit" data-action="gc-pick-use" ${p.icon ? "" : "disabled"}>Use ${kb("Enter")}</button></span></div></div></div>`;
}

// ── writes ──
async function run(api, name, args, okMsg) {
  api.busy(true);
  let res;
  try { res = await op(api.actor, name, args); }
  finally { api.busy(false); }
  if (!res?.ok) {
    api.play(api.SND.buzz, 0.5);
    const why = { full: "The Pantry is full.", "not-owner": "Only this character's player or the GM can change that.", timeout: "No GM answered. A GM must be online." }[res?.reason];
    api.toast(why ?? `Could not do that (${res?.reason ?? "unknown"}).`);
    return null;
  }
  api.play(api.SND.ok, 0.5);
  if (okMsg) api.toast(typeof okMsg === "function" ? okMsg(res) : okMsg);
  return res;
}
async function saveLast(api) {
  const st = stateOf(api.actor);
  if (!st.last) return;
  const res = await run(api, "saveDish", { tastes: st.last.tastes, name: R.autoName(st.last.tastes), icon: "" }, "Saved. Give it a name and an icon.");
  if (res?.dish) api.pv.sel.dish = res.dish.id;
  api.render();
}
async function rename(api, id, value) {
  const st = stateOf(api.actor), d = st.dishes.find((x) => x.id === id);
  const v = String(value ?? "").trim();
  if (api.pv.draft) delete api.pv.draft[id];
  if (!d || !v || v === d.name) return;
  await run(api, "editDish", { id, name: v }, "Renamed");
  api.render();
}

const CSS = `
.fu-cls-gourmet { --t-pick: ${TASTE_COLOR.pick}; }
.fu-cls-gourmet .cp-jars { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; padding: 6px 4px 10px; border-radius: 12px; }
.fu-cls-gourmet .cp-jars.drop-on, .fu-cls-gourmet .cp-drop.drop-on { box-shadow: 0 0 0 3px var(--gold-2), 0 0 16px var(--glow); background: rgba(255,255,255,.35); }
.fu-cls-gourmet .cpj { position: relative; display: grid; justify-items: center; gap: 3px; padding: 8px 4px 6px; border-radius: 12px; cursor: pointer; border: 2px solid var(--tc); background: rgba(255,255,255,.55); }
.fu-cls-gourmet .cpj img { width: 44px; height: 44px; object-fit: contain; }
.fu-cls-gourmet .cpj .q { font: 800 30px Inter, sans-serif; line-height: 44px; height: 44px; }
.fu-cls-gourmet .cpj .n { font: 800 20px Inter, sans-serif; line-height: 1; }
.fu-cls-gourmet .cpj .t { font: 800 11px Inter, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--tc); }
.fu-cls-gourmet .cpj.zero { opacity: .45; }
.fu-cls-gourmet .cpj.is-sel { box-shadow: 0 0 0 3px var(--gold-2), 0 0 14px var(--glow); }
.fu-cls-gourmet .cpj.pick { border-style: dashed; }
.fu-cls-gourmet .cp-cap { display: flex; align-items: center; gap: 10px; margin: 0 4px 6px; font-weight: 700; color: var(--ink-soft); }
.fu-cls-gourmet .cp-cap .bar { flex: 1; height: 8px; border-radius: 99px; background: rgba(59,42,25,.15); overflow: hidden; }
.fu-cls-gourmet .cp-cap .bar i { display: block; height: 100%; background: linear-gradient(90deg, #caa44d, #9a7a2b); transition: width .35s cubic-bezier(.34,1.56,.64,1); }
.fu-cls-gourmet .cp-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 18px; padding-left: 28px; }
.fu-cls-gourmet .cp-list.one { grid-template-columns: 1fr; }
.fu-cls-gourmet .pm-skill img { width: 28px; height: 28px; object-fit: contain; }
.fu-cls-gourmet .pm-skill .noimg { width: 28px; height: 28px; border-radius: 8px; border: 1px dashed rgba(112,74,29,.45); flex: none; }
.fu-cls-gourmet .pm-skill .tz { display: inline-flex; gap: 3px; margin-left: auto; }
.fu-cls-gourmet .pm-skill .tz.lead { margin: 0 4px 0 0; }
.fu-cls-gourmet .pm-skill .tz i { width: 9px; height: 9px; border-radius: 50%; background: var(--tc); }
.fu-cls-gourmet .pm-skill .fa-check { margin-left: auto; color: var(--ink-soft); }
.fu-cls-gourmet .pm-skill.is-sel { background: rgba(255,255,255,.55); box-shadow: inset 0 0 0 1px rgba(112,74,29,.35); }
.fu-cls-gourmet .pm-skill .unk { color: var(--ink-dim); font-style: italic; }
.fu-cls-gourmet .cp-drag { cursor: grab; touch-action: none; }
.fu-cls-gourmet .cp-detail p { margin: 8px 0 0; font-size: 15px; line-height: 1.45; }
.fu-cls-gourmet .cp-detail .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.fu-cls-gourmet .cp-detail .row.top { margin-top: 0; align-items: flex-start; gap: 14px; }
.fu-cls-gourmet .cp-detail .grow { flex: 1; min-width: 0; }
.fu-cls-gourmet .cp-detail input.gc-name { font: 700 18px Signika, sans-serif; color: var(--accent); padding: 4px 8px; border: 1px solid var(--edge); border-radius: 8px; background: #fffaf0; width: 100%; box-sizing: border-box; height: auto; }
.fu-cls-gourmet .cp-bigicon { width: 84px; height: 84px; flex: none; border: 2px solid var(--edge); border-radius: 12px; background: #fffaf0; display: grid; place-items: center; cursor: pointer; position: relative; }
.fu-cls-gourmet .cp-bigicon img { width: 70px; height: 70px; object-fit: contain; }
.fu-cls-gourmet .cp-bigicon.pm-hit::after { content: "Change"; position: absolute; bottom: -9px; left: 50%; transform: translateX(-50%); font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 99px; background: var(--gold-1); border: 1px solid var(--gold-3); color: #5c421e; }
.fu-cls-gourmet .tl2 { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 99px; background: rgba(255,255,255,.6); border: 1px solid var(--tc); font-size: 13px; font-weight: 700; }
.fu-cls-gourmet .tl2 i { width: 9px; height: 9px; border-radius: 50%; background: var(--tc); }
.fu-cls-gourmet .cp-drop { margin: 6px 4px 10px; padding: 8px 12px; border: 2px dashed rgba(112,74,29,.45); border-radius: 12px; color: var(--ink-soft); font-size: 13px; text-align: center; }
.fu-cls-gourmet .cp-ul { margin: 8px 0 0 18px; padding: 0; font-size: 14px; line-height: 1.45; }
.fu-cls-over.fu-cls-gourmet { position: absolute; inset: 0; z-index: 5; }
.fu-cls-gourmet .cp-pick { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(8,4,0,.55); }
.fu-cls-gourmet .cp-pick > .pm-win { width: 760px; max-height: 620px; display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto; gap: 10px; }
.fu-cls-gourmet .cp-pick .pm-crumbs { font-size: 15px; }
.fu-cls-gourmet .gc-ptabs { padding-left: 4px; margin-bottom: 0; }
.fu-cls-gourmet .cp-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 10px; overflow: auto; padding: 4px; }
.fu-cls-gourmet .ic { min-width: 0; aspect-ratio: 1; border-radius: 10px; border: 1px solid rgba(112,74,29,.35); background: rgba(255,255,255,.6); display: grid; place-items: center; cursor: pointer; }
.fu-cls-gourmet .ic img { width: 80%; height: 80%; object-fit: contain; }
.fu-cls-gourmet .ic.is-on { box-shadow: 0 0 0 3px var(--gold-2), 0 0 12px var(--glow); background: #fffaf0; }
.fu-cls-gourmet .cp-foot { display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: var(--ink-soft); }
.fu-cls-gourmet .cp-foot .btns { display: flex; gap: 8px; }
.fu-gc-ghost { position: fixed; z-index: 100000; pointer-events: none; width: 48px; height: 48px; margin: -24px 0 0 -24px; border-radius: 12px; border: 2px solid var(--tc); background: rgba(255,250,240,.92); display: grid; place-items: center; box-shadow: 0 6px 16px rgba(0,0,0,.3); animation: gcIn .3s ease; }
.fu-gc-ghost img { width: 38px; height: 38px; object-fit: contain; }
/* jelly motion, this page only (decision 12) */
@keyframes gcLand { 0% { transform: scale(1.28, .72); } 28% { transform: scale(.84, 1.16); } 48% { transform: scale(1.09, .91); } 68% { transform: scale(.97, 1.03); } 100% { transform: none; } }
@keyframes gcWob { 0%, 100% { transform: none; } 22% { transform: scale(1.07, .93) rotate(-2deg); } 48% { transform: scale(.95, 1.06) rotate(1.5deg); } 74% { transform: scale(1.02, .98); } }
@keyframes gcIn { 0% { transform: scale(.25); opacity: 0; } 55% { transform: scale(1.16, .88); opacity: 1; } 76% { transform: scale(.94, 1.06); } 100% { transform: none; } }
.fu-cls-gourmet .cpj.landed { animation: gcLand .6s ease; }
.fu-cls-gourmet .cpj:hover, .fu-cls-gourmet .cp-drag:hover img, .fu-cls-gourmet .ic:hover img { animation: gcWob .55s ease; }
.fu-cls-gourmet :is(.cpj, .ic, .cp-bigicon):active { transform: scale(1.1, .86); transition: transform .07s; }
.fu-cls-gourmet .cp-pick > .pm-win { animation: gcIn .35s ease; }
@media (prefers-reduced-motion: reduce) { .fu-cls-gourmet *, .fu-gc-ghost { animation: none !important; transition: none !important; } }
/* r3: Cookbook flavour grid. Side colours validated on parchment #efdfc3 (dataviz validator: all checks pass; contrast WARN relieved by text in every cell + 2px edge). */
.fu-cls-gourmet { --s-serve: #257de0; --s-strike: #f47230; --s-either: #00b894; --s-unk: #9a8f7c; }
.fu-cls-gourmet .s-serve { --sc: var(--s-serve); } .fu-cls-gourmet .s-strike { --sc: var(--s-strike); } .fu-cls-gourmet .s-either { --sc: var(--s-either); } .fu-cls-gourmet .s-unk { --sc: var(--s-unk); }
.fu-cls-gourmet .kb { padding: 12px 8px 4px 28px; margin-top: 10px; border-top: 1px solid rgba(90,70,45,.18); }
.fu-cls-gourmet .kb-top { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 6px; }
.fu-cls-gourmet .kb-top b { font: 700 16px Signika, sans-serif; color: var(--ink); }
.fu-cls-gourmet .kb-bar { display: flex; gap: 2px; height: 18px; border-radius: 6px; overflow: hidden; }
.fu-cls-gourmet .kb-seg { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 0 4px; min-width: 0; overflow: hidden; white-space: nowrap; font: 600 13px Signika, sans-serif; color: #2b241b;
  background: color-mix(in srgb, var(--sc) 28%, #fffaf0); box-shadow: inset 0 -3px 0 var(--sc); }
.fu-cls-gourmet .kb-seg b { font: 800 12px Inter, sans-serif; }
.fu-cls-gourmet .kb-seg.s-unk { background: repeating-linear-gradient(135deg, rgba(120,105,85,.18) 0 6px, rgba(255,250,240,.5) 6px 12px); box-shadow: none; }
.fu-cls-gourmet .kb-legend { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
.fu-cls-gourmet .kb-chip { display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 999px; border: 1px solid rgba(90,70,45,.3); background: rgba(255,250,240,.55);
  font: 700 13px Signika, sans-serif; color: var(--ink); cursor: pointer; }
.fu-cls-gourmet .kb-chip small { font: 400 12px Signika, sans-serif; color: #6b5c47; }
.fu-cls-gourmet .kb-chip i { width: 13px; height: 13px; border-radius: 3px; border: 2px solid var(--sc); background: color-mix(in srgb, var(--sc) 28%, #fffaf0); }
.fu-cls-gourmet .kb-chip.s-unk i { border-style: dashed; background: transparent; }
.fu-cls-gourmet .kb-chip.is-on { border-color: var(--sc); background: color-mix(in srgb, var(--sc) 20%, #fffaf0); box-shadow: 0 0 0 1px var(--sc); }
.fu-cls-gourmet .fg { display: grid; grid-template-columns: 116px repeat(5, minmax(0, 1fr)); gap: 3px; padding: 0 8px 0 28px; }
.fu-cls-gourmet .fg-corner { font: 600 12px/1.25 Signika, sans-serif; color: #7d6e58; align-self: end; padding: 0 4px 6px 0; }
.fu-cls-gourmet .fg-h { display: flex; align-items: center; gap: 5px; padding: 3px 5px; border-radius: 7px; font: 700 13.5px Signika, sans-serif; color: var(--ink); }
.fu-cls-gourmet .fg-h.top { flex-direction: column; justify-content: flex-end; gap: 1px; padding: 2px 1px; font-size: 12.5px; }
.fu-cls-gourmet .fg-h.top em { font-size: 10.5px; }
.fu-cls-gourmet button.kb-chip, .fu-cls-gourmet button.fg-c { width: auto; margin: 0; line-height: normal; min-height: 0; box-shadow: none; flex: none; }
.fu-cls-gourmet button.fg-c { width: 100%; }
.fu-cls-gourmet button.kb-chip.is-on { box-shadow: 0 0 0 1px var(--sc); }
.fu-cls-gourmet button.fg-c.is-sel { outline: 3px solid #3a3228; outline-offset: 1px; }
.fu-cls-gourmet .fg-h img { width: 20px; height: 20px; object-fit: contain; }
.fu-cls-gourmet .fg-h.side span { flex: 1; min-width: 0; }
.fu-cls-gourmet .fg-h em { font: 800 11px Inter, sans-serif; font-style: normal; min-width: 20px; padding: 1px 5px; border-radius: 9px; text-align: center; color: #fff; background: var(--tc); }
.fu-cls-gourmet .fg-h.is-hl { background: color-mix(in srgb, var(--tc) 20%, transparent); box-shadow: inset 0 -3px 0 var(--tc); }
.fu-cls-gourmet .fg-c { height: 41px; display: grid; align-content: center; justify-items: center; gap: 1px; padding: 2px 4px; border-radius: 8px; cursor: pointer; text-align: center;
  border: 2px solid var(--sc); background: color-mix(in srgb, var(--sc) 24%, #fffaf0); color: #2b241b; font-family: Signika, sans-serif; transition: transform .12s, opacity .15s; }
.fu-cls-gourmet .fg-c b { font: 700 13.5px/1.05 Signika, sans-serif; }
.fu-cls-gourmet .fg-c b i { font-size: 11px; margin-right: 4px; color: #3a3228; opacity: .78; }
.fu-cls-gourmet .fg-c.s-unk b i { display: none; }
.fu-cls-gourmet button.gc-sideb { width: auto; flex: none; }
.fu-cls-gourmet button.gc-sideb.is-on { background: #3a3228; color: #f6f1e6; border-color: #3a3228; }
.fu-cls-gourmet .fg-cat { display: flex; align-items: center; gap: 7px; margin-top: -4px; }
.fu-cls-gourmet .fg-cat i { width: 14px; text-align: center; color: #3a3228; }
.fu-cls-gourmet .fg-c small { font: 600 11.5px/1.1 Signika, sans-serif; color: #5a4a36; }
.fu-cls-gourmet .fg-c.s-unk { border-style: dashed; background: rgba(255,250,240,.35); }
.fu-cls-gourmet .fg-c.s-unk b { font-size: 15px; color: #8a7d68; } .fu-cls-gourmet .fg-c.s-unk small { color: #8a7d68; font-weight: 400; }
.fu-cls-gourmet .fg-c.far { opacity: .5; filter: saturate(.55); }
.fu-cls-gourmet .fg-c.dim { opacity: .16; }
.fu-cls-gourmet .fg-c.is-sel { outline: 3px solid #3a3228; outline-offset: 1px; opacity: 1; }
.fu-cls-gourmet .fg-c:hover { transform: translateY(-1px); }
.fu-cls-gourmet .fg-side { display: flex; align-items: center; gap: 7px; }
.fu-cls-gourmet .fg-side i { width: 14px; height: 14px; border-radius: 3px; border: 2px solid var(--sc); background: color-mix(in srgb, var(--sc) 28%, #fffaf0); }
.fu-cls-gourmet .fg-side.s-unk i { border-style: dashed; background: transparent; }
@media (prefers-reduced-motion: reduce) { .fu-cls-gourmet .fg-c { transition: none; } .fu-cls-gourmet .fg-c:hover { transform: none; } }

.fu-cls-gourmet .kb-chip b { font: 800 13px Inter, sans-serif; }
.fu-cls-gourmet .fg-corner { font-size: 11.5px; }
`;

// ── drag (pointer events; bag → Pantry) ──
const LIME_CSS = `
.fu-cls-gourmet .cp-lime { --lm-edge: #a8d763; --lm-edge2: #7cbf2f; --lm-deep: #367a0f; --lm-ink: #243d14; --lm-soft: #4d6a33;
  background: radial-gradient(120% 90% at 0 0, #fbfff2 0, #f4fbe6 55%, #e7f6cc 100%); border: 2.5px solid var(--lm-edge2); border-radius: 16px; padding: 10px 12px; color: var(--lm-ink); margin-top: 4px; }
.fu-cls-gourmet .cp-lime .pm-section { margin-left: 0; color: var(--lm-soft); }
.fu-cls-gourmet .cp-lime .pm-section b { background: var(--lm-deep); color: #fff; }
.fu-cls-gourmet .cp-lime .pm-skill { background: #fff; border: 2px solid var(--lm-edge); border-radius: 12px; padding: 4px 8px; margin: 2px 0; color: var(--lm-ink); }
.fu-cls-gourmet .cp-lime .pm-skill.is-sel { border-color: var(--lm-deep); box-shadow: 0 0 0 3px rgba(124,191,47,.35); background: #f6fdea; }
.fu-cls-gourmet .cp-lime .cp-list { padding-left: 0; }
.fu-cls-gourmet .cp-lime .cpj { background: #fff; border-radius: 14px; }
.fu-cls-gourmet .cp-lime .cpj.is-sel { box-shadow: 0 0 0 3px #367a0f, 0 0 12px rgba(155,224,63,.6); }
.fu-cls-gourmet .cp-lime .cp-cap { color: var(--lm-soft); align-items: center; }
.fu-cls-gourmet .cp-lime .cp-cap .bar i { background: linear-gradient(90deg, #7cbf2f, #4e9a1c); }
.fu-cls-gourmet .cp-lime .pm-detail-name { color: #2a6209; }
.fu-cls-gourmet .cp-lime input[type="text"] { border: 2px solid var(--lm-edge2); border-radius: 10px; background: #fff; color: var(--lm-ink); }
.fu-cls-gourmet .cp-lime .gc-sideb.is-on { background: var(--lm-deep); color: #fff; border-color: var(--lm-deep); }
.fu-cls-gourmet .cp-dishrow .pm-skill-name { flex: 1 1 auto; }
.fu-cls-gourmet .cp-fxc { display: flex; gap: 3px; flex: none; }
.fu-cls-gourmet .cp-fx { width: 24px; height: 24px; border-radius: 7px; display: grid; place-items: center; font: 900 12px Inter, sans-serif; color: #fff; }
.fu-cls-gourmet .cp-fx img, .fu-cls-gourmet .cp-fx .mcat-img { width: 16px; height: 16px; }
.fu-cls-gourmet .cp-fx.s-serve { background: #2f6fb8; } .fu-cls-gourmet .cp-fx.s-strike { background: #c8571d; } .fu-cls-gourmet .cp-fx.s-either { background: #1d8a80; }
.fu-cls-gourmet .cp-fx.s-unk { background: #fff; color: #7a8a6a; border: 2px dashed #b9c9a6; }
.fu-cls-gourmet .cp-cost { display: inline-flex; gap: 4px; flex: none; margin-left: 6px; vertical-align: middle; }
.fu-cls-gourmet .cp-ci { display: inline-flex; align-items: center; gap: 1px; padding: 1px 6px 1px 2px; border-radius: 999px; border: 2px solid var(--tc); background: #fff; }
.fu-cls-gourmet .cp-ci img { width: 20px; height: 20px; border-radius: 0; }
.fu-cls-gourmet .cp-ci b { font: 900 13px Inter, sans-serif; color: #243d14; }
.fu-cls-gourmet .cp-ci.short { border-color: #c0392b; background: #fff1ee; } .fu-cls-gourmet .cp-ci.short b { color: #c0392b; }
.fu-cls-gourmet .cp-fxul { list-style: none; padding: 0; margin-left: 0; display: grid; gap: 5px; }
.fu-cls-gourmet .cp-fxul li { display: flex; align-items: center; gap: 8px; }
.fu-cls-gourmet .cp-fxi { width: 26px; height: 26px; flex: none; border-radius: 8px; display: grid; place-items: center; color: #fff; font: 900 12px Inter, sans-serif; background: #b9c9a6; }
.fu-cls-gourmet .cp-fxi img, .fu-cls-gourmet .cp-fxi .mcat-img { width: 18px; height: 18px; }
.fu-cls-gourmet .cp-fxul li.s-serve .cp-fxi { background: #2f6fb8; } .fu-cls-gourmet .cp-fxul li.s-strike .cp-fxi { background: #c8571d; } .fu-cls-gourmet .cp-fxul li.s-either .cp-fxi { background: #1d8a80; }
.fu-cls-gourmet .cp-mats { margin-top: 6px; }
.fu-cls-gourmet .cp-mats .mt-grid { max-height: none; }
.fu-cls-gourmet .cp-matnote { margin-top: 8px; font: 600 13px Inter, sans-serif; color: #4d6a33; background: rgba(255,255,255,.6); border: 2px dashed #a8d763; border-radius: 12px; padding: 7px 10px; }
.fu-cls-gourmet .cpj .plusm { font: 800 11px Inter, sans-serif; color: #4d6a33; }
.fu-cls-gourmet .mt-tiph b { font-size: 20px; }
.fu-cls-gourmet .mt-tabs { gap: 4px; } .fu-cls-gourmet .mt-tab { padding: 2px 8px 2px 6px; font-size: 12px; }
.fu-cls-gourmet .cp-potbtn { flex: none; width: 46px; height: 46px; margin: -6px 0 -6px 8px; padding: 0; border-radius: 14px; border: 2.5px solid #4e9a1c; background: radial-gradient(circle at 50% 35%, #fbfff2, #d9f3ad); display: grid; place-items: center; cursor: pointer;
  box-shadow: 0 3px 0 #2a6209, 0 0 0 3px rgba(155,224,63,.35); animation: cpPotIdle 2.4s ease-in-out infinite; line-height: 1; }
.fu-cls-gourmet .cp-potbtn img { width: 36px; height: 36px; image-rendering: pixelated; object-fit: contain; border: 0; }
.fu-cls-gourmet .cp-potbtn:hover { transform: translateY(-2px) rotate(-4deg) scale(1.06); animation: none; }
.fu-cls-gourmet .cp-potbtn:active { transform: scale(1.1,.88); }
@keyframes cpPotIdle { 0%,100% { transform: none; } 50% { transform: translateY(-2px); } }
@media (prefers-reduced-motion: reduce) { .fu-cls-gourmet .cp-potbtn { animation: none; } }
` + matGridCSS(".fu-cls-gourmet");
const CSS_ALL = CSS + LIME_CSS + GX_CSS.replace(/^\./gm, ".fu-cls-gourmet .");
/** r6: cook out of battle — the Pot over the Party Menu (Serve only; one party member eats it). */
let potOpen = false;
async function openPot(api) {
  if (potOpen || !api.actor?.isOwner) return;
  potOpen = true;
  try {
    const [{ openKitchen }, { kitchenSpec }] = await Promise.all([import("./gourmet-kitchen.js"), import("./gourmet-cook.js")]);
    await openKitchen({ spec: kitchenSpec(api.actor, { conflict: false }) });
  } catch (e) { console.warn("[FU Gourmet] the Pot failed to open", e); }
  finally { potOpen = false; try { api.render(); } catch { /* the menu closed */ } }
}

registerClassPage({
  id: "gourmet",
  label: "Gourmet",
  css: CSS_ALL,
  applies: (actor) => actor?.type === "character" && isGourmet(actor),
  tabs: (actor) => tabsOf(actor),
  enter(api) { api.pv.sel = {}; api.pv.draft = {}; },
  detailKey: (api) => api.pv.sel?.[api.tab] ?? "",

  left(api) {
    const P = page(api);
    if (api.tab === "book") return bookLeft(api, P);
    if (api.tab === "dish") return dishLeft(api, P);
    if (api.tab === "house") return `<div class="cp-lime">${houseLeft(api, P)}</div>`;
    return pantryLeft(api, P);
  },
  right(api) {
    const P = page(api);
    if (api.tab === "book") return bookRight(api, P);
    if (api.tab === "dish") return dishRight(api, P);
    if (api.tab === "house") return `<div class="cp-lime">${houseRight(api, P)}</div>`;
    return pantryRight(api, P);
  },
  overlay(api) { return api.pv.picker ? pickerHTML(api, page(api)) : ""; },

  actions(api) {
    const P = page(api);
    if (!P.canEdit || api.pv.picker) return [];
    const sel = curSel(api, P) ?? "";
    // r6/r7: Open the Pot on every tab (cooking out of battle); Materials jumps to the Pantry tab's grid
    const out = [{ key: "p", label: "Open the Pot", icon: "fa-bowl-food" }];
    if (api.tab !== "pantry") out.push({ key: "m", label: "Materials", icon: "fa-boxes-stacked" });
    if (api.tab === "dish" && sel === "last") out.push({ key: "Enter", label: "Save as dish", icon: "fa-bookmark" });
    else if (api.tab === "dish" && sel) out.push({ key: "i", label: "Icon", icon: "fa-image" }, { key: "Delete", label: "Delete", icon: "fa-trash" });
    if (api.tab === "house" && !P.st.house) out.push({ key: "Enter", label: "Set House Recipe", icon: "fa-star" });
    return out;
  },

  mount(api) {
    const inp = api.root()?.querySelector(".fu-cls-gourmet input.gc-name");
    if (inp && !inp.__gc) { inp.__gc = true; inp.addEventListener("change", () => rename(api, inp.dataset.id, inp.value)); }
  },

  input(api, ev) {
    const el = ev.target;
    if (!el?.classList?.contains("gc-name")) return;
    (api.pv.draft ??= {})[el.dataset.id] = el.value;
  },

  key(api, k, ev) {
    const P = page(api), pv = api.pv;
    // The name box: Enter keeps the name, Esc puts the old one back.
    if (ev?.target?.classList?.contains("gc-name")) {
      if (k === "Enter") { ev.target.blur(); return true; }
      if (k === "Escape") { delete pv.draft?.[ev.target.dataset.id]; ev.target.value = P.st.dishes.find((d) => d.id === ev.target.dataset.id)?.name ?? ""; ev.target.blur(); api.render(); return true; }
      return true;
    }
    if (pv.picker) {
      if (k === "Escape") { pv.picker = null; api.play(api.SND.back); api.render(); }
      else if (k === "Enter") this.click(api, "gc-pick-use");
      return true;
    }
    if (k !== "Delete") pv.confirmDel = null;
    if (k !== "Enter") pv.confirmHouse = false;
    if (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight") {
      if (api.tab === "house" && !P.st.house) return true;
      if (api.tab === "book") {
        const nx = gridStep(curSel(api, P), k);
        if (nx !== pv.sel.book) { pv.sel.book = nx; api.play(api.SND.move, 0.4); api.render(); }
        return true;
      }
      const list = selList(api, P);
      if (!list.length) return true;
      const i = list.indexOf(curSel(api, P));
      const d = k === "ArrowUp" || k === "ArrowLeft" ? -1 : 1;
      pv.sel[api.tab] = list[(i + d + list.length) % list.length];
      api.play(api.SND.move, 0.4); api.render();
      return true;
    }
    if (!P.canEdit) return false;
    const sel = curSel(api, P) ?? "";
    if (k === "p" || k === "P") { openPot(api); return true; }
    if ((k === "m" || k === "M") && api.tab !== "pantry") { api.setTab?.("pantry"); api.play(api.SND.move, 0.4); api.render(); return true; }
    if (k === "Enter") {
      if (api.tab === "dish" && sel === "last") { saveLast(api); return true; }
      if (api.tab === "house" && !P.st.house) { this.click(api, "gc-hs-set"); return true; }
      return true;
    }
    if ((k === "i" || k === "I") && api.tab === "dish" && sel && sel !== "last") { this.click(api, "gc-icon"); return true; }
    if (k === "Delete" && api.tab === "dish" && sel && sel !== "last") {
      const d = P.st.dishes.find((x) => x.id === sel);
      if (!d) return true;
      if (pv.confirmDel !== d.id) { pv.confirmDel = d.id; api.play(api.SND.buzz, 0.4); api.render(); return true; }
      pv.confirmDel = null;
      run(api, "deleteDish", { id: d.id }, `Deleted ${d.name}`).then(() => api.render());
      return true;
    }
    return false;
  },

  hover(api, a, i) { return false; },

  async click(api, a, el) {
    const P = page(api), pv = api.pv;
    const sel = curSel(api, P) ?? "";
    switch (a) {
      case "gc-sel": if (pv.sel[api.tab] !== el.dataset.sel) { pv.sel[api.tab] = el.dataset.sel; pv.confirmDel = null; api.play(api.SND.move, 0.4); api.render(); } return;
      case "gc-side": pv.side = pv.side === el.dataset.side ? "" : el.dataset.side; api.play(api.SND.move, 0.4); api.render(); return;
      case "gc-dside": {
        const d = P.st.dishes.find((x) => x.id === sel);
        if (!d || !P.canEdit || R.sideOfDish(P.st, d) === el.dataset.id) return;
        await run(api, "editDish", { id: d.id, side: el.dataset.id }, el.dataset.id === "serve" ? "Now under Serve" : "Now under Strike");
        api.render(); return;
      }
      case "gc-pot": return openPot(api);
      case "gc-mtab": api.pv.mtab = el.dataset.mtab ?? ""; api.play(api.SND.move, 0.4); api.render(); return;
      case "gc-save": return saveLast(api);
      case "gc-icon": {
        const d = P.st.dishes.find((x) => x.id === sel);
        if (!d || !P.canEdit) return;
        pv.picker = { dishId: d.id, icon: d.icon || "", folder: null };
        api.play(api.SND.ok, 0.5); api.render();
        await loadIcons(api);
        const f = ICONS?.folders?.find((x) => x.files.includes(d.icon));
        if (pv.picker) { if (f) pv.picker.folder = f.name; api.render(); }
        return;
      }
      case "gc-pf": if (pv.picker) { pv.picker.folder = el.dataset.id; api.play(api.SND.move, 0.4); api.render(); } return;
      case "gc-ic": if (pv.picker) { pv.picker.icon = el.dataset.src; api.play(api.SND.move, 0.4); api.render(); } return;
      case "gc-pick-cancel": pv.picker = null; api.play(api.SND.back); api.render(); return;
      case "gc-pick-use": {
        const p = pv.picker;
        if (!p?.icon) return;
        pv.picker = null;
        await run(api, "editDish", { id: p.dishId, icon: p.icon }, "Icon changed");
        api.render();
        return;
      }
      case "gc-hs-t": case "gc-hs-e": {
        const hs = houseSetup(api, P), key = a === "gc-hs-t" ? "tastes" : "effects", id = el.dataset.id;
        if (hs[key].includes(id)) hs[key] = hs[key].filter((x) => x !== id);
        else if (hs[key].length < 3) hs[key].push(id);
        else { api.play(api.SND.buzz, 0.4); return; }
        pv.confirmHouse = false; api.play(api.SND.move, 0.4); api.render();
        return;
      }
      case "gc-hs-type": houseSetup(api, P).type = el.dataset.id === "dark" ? "dark" : "light"; api.play(api.SND.move, 0.4); api.render(); return;
      case "gc-hs-set": {
        const hs = houseSetup(api, P);
        if (hs.tastes.length !== 3 || hs.effects.length !== 3) { api.play(api.SND.buzz, 0.4); return; }
        if (!pv.confirmHouse) { pv.confirmHouse = true; api.play(api.SND.ok, 0.4); api.render(); return; }
        pv.confirmHouse = false;
        await run(api, "setHouse", { tastes: hs.tastes, effects: hs.effects, type: hs.type }, "House Recipe set");
        api.render();
        return;
      }
    }
  },
});

/** Open the Party Menu on this character's Gourmet page (the HUD gauge's click). */
export function openClassPage(actor) {
  const open = globalThis.FUCompanion?.api?.partyMenu?.open;
  if (typeof open === "function") return open({ view: "class", actorId: actor?.id });
  return null;
}
