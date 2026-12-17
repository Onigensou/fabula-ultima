/**
 * Gourmet — the Party Menu class page (approved mockup r2, decisions 1, 6, 10, 11, 12).
 *   Pantry    the five taste jars + Pick, the cap bar, and the bag's ingredients: drag one onto the Pantry (or pick
 *             it and press Enter) to put it in, one way (decision 1).
 *   Cookbook  the flavour grid (mockup r3): the 15 pairs as a taste-by-taste chart, coloured by Serve / Strike / Either.
 *   Dishes    saved dishes: rename, choose a Forge food icon (Item Icon/Food/, a tab per folder), delete; the last
 *             unsaved cook waits on top with Save as dish (the Kitchen closes on Cook, so the save lives here).
 *   House     Specialty of the House: the recipe and its effects; set once here when the Heroic is learned.
 * Writes go through the GM op socket (gourmet-store.js). Only the character's owner (or the GM) can change things.
 * Jelly motion is scoped to this page (decision 12).
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR, bagIngredients } from "./gourmet-bag.js";
import { isGourmet, stateOf, capFor, skillsOf, skillItem, levelOf, op } from "./gourmet-store.js";
import { registerClassPage } from "../shared/class-pages.js";
import { renderLinkedText } from "../linked-text/lt-render.js";
import { playPickupSfx, playDropSfx } from "./gourmet-sfx.js";
import { tagEffect, attrChip, elemChip, GX_CSS } from "./gourmet-fxtext.js";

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
  return { st, cap, lv, fx, kb, dots, chip, canEdit, esc };
}

/** The ids the arrows walk through on the current tab. */
function selList(api, P) {
  const { st } = P;
  if (api.tab === "pantry") return [...T.map((t) => `jar:${t}`), ...(st.pantry.pick ? ["jar:pick"] : []), ...bagIngredients(api.actor).map((b) => `bag:${b.id}`)];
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
function pantryLeft(api, P) {
  const { st, cap, dots, esc } = P;
  const sel = curSel(api, P), held = R.heldOf(st), bag = bagIngredients(api.actor);
  const landed = api.pv.landed; api.pv.landed = null;
  const jars = T.map((t) => `<div class="cpj pm-hit${st.pantry[t] ? "" : " zero"}${sel === `jar:${t}` ? " is-sel" : ""}${landed === t ? " landed" : ""}" style="--tc:${tc(t)}" data-action="gc-sel" data-sel="jar:${t}" data-gdrop="pantry"><img src="${TASTE_ICON[t]}" alt=""><span class="n">${st.pantry[t]}</span><span class="t">${TN[t]}</span></div>`).join("")
    + `<div class="cpj pick pm-hit${st.pantry.pick ? "" : " zero"}${sel === "jar:pick" ? " is-sel" : ""}" style="--tc:${tc("pick")}" data-action="gc-sel" data-sel="jar:pick" data-gdrop="pantry"><span class="q">?</span><span class="n">${st.pantry.pick}</span><span class="t">Pick</span></div>`;
  const list = bag.map((b) => `<div class="pm-skill pm-hit cp-drag${sel === `bag:${b.id}` ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="bag:${esc(b.id)}" ${P.canEdit ? `data-gdrag="${esc(b.id)}"` : ""} style="--tc:${tc(b.taste)}"><img src="${esc(b.img)}" alt=""><span class="pm-skill-name">${esc(b.name)}</span><span class="pm-skill-cost">×${b.qty}</span>${dots([b.taste])}</div>`).join("");
  return `<div class="cp-cap"><span class="pm-label">Pantry</span><span class="bar"><i style="width:${Math.min(100, (held / cap) * 100)}%"></i></span><span>${held} / ${cap}</span></div>
    <div class="cp-jars" data-gdrop="pantry">${jars}</div>
    <div class="pm-section"><span>In the bag</span><b>${bag.reduce((n, b) => n + b.qty, 0)}</b></div>
    <div class="cp-list">${list || `<div class="pm-empty">No ingredients in the bag.</div>`}</div>
    ${bag.length && P.canEdit ? `<div class="cp-drop" data-gdrop="pantry">Drag a bag ingredient onto the Pantry, or pick it and press Enter.</div>` : ""}`;
}
function pantryRight(api, P) {
  const { st, fx, chip, kb, esc } = P;
  const sel = curSel(api, P) ?? "";
  const [k, id] = sel.split(":");
  if (k === "bag") {
    const b = bagIngredients(api.actor).find((x) => x.id === id);
    if (!b) return `<div class="pm-empty">Pick a jar or a bag ingredient.</div>`;
    const room = Math.max(0, P.cap - R.heldOf(st));
    return `<div class="pm-detail-head"><img src="${esc(b.img)}" alt=""><div><div class="pm-detail-name">${esc(b.name)}</div><div class="pm-sub">Ingredient · ${TN[b.taste]} taste</div></div></div>
      <div class="cp-detail"><p>${b.qty} in the bag. Put it in the Pantry to cook with it: it becomes one <b>${TN[b.taste]}</b>.</p><p class="pm-sub">One way: the Pantry only counts tastes.${room ? "" : " The Pantry is full."}</p>
      ${P.canEdit ? `<div class="row">${chip(b.taste)}<button type="button" class="pm-btn pm-hit" data-action="gc-put" data-id="${esc(b.id)}" ${room ? "" : "disabled"}>Put in Pantry ${kb("Enter")}</button>${b.qty > 1 ? `<button type="button" class="pm-btn pm-hit" data-action="gc-putall" data-id="${esc(b.id)}" ${room ? "" : "disabled"}>Put ${Math.min(b.qty, room)}</button>` : ""}</div>` : ""}</div>`;
  }
  if (k === "jar" && id === "pick") return `<div class="pm-detail-head"><div><div class="pm-detail-name">Pick ingredients</div><div class="pm-sub">${st.pantry.pick} waiting</div></div></div><div class="cp-detail"><p>A 6 on the taste die: you choose its taste. Set it in the Kitchen (drag the “?” jar onto a taste).</p></div>`;
  if (k === "jar" && T.includes(id)) {
    const known = R.allPairs().filter((p) => p.split("+").includes(id) && st.book[p]);
    return `<div class="pm-detail-head"><img src="${TASTE_ICON[id]}" alt=""><div><div class="pm-detail-name">${TN[id]}</div><div class="pm-sub">Pantry jar · ${st.pantry[id]} held</div></div></div>
      <div class="cp-detail"><p><b>Pairs with ${TN[id]} you know</b></p>${known.length ? `<ul class="cp-ul">${known.map((p) => `<li>${p.split("+").map((x) => TN[x]).join(" + ")}: ${fx(R.effectText(st.book[p], P.lv))}</li>`).join("")}</ul>` : `<p class="pm-sub">None yet.</p>`}</div>`;
  }
  return `<div class="pm-empty">Pick a jar or a bag ingredient.</div>`;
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
/** What KIND of effect a d12 result is, with an icon, so a cell reads at a glance (user 12-17). */
const CAT = Object.freeze({
  heal:    { icon: "fa-heart-pulse",       name: "Recovery",      hint: "restores HP or MP" },
  cure:    { icon: "fa-kit-medical",       name: "Cure",          hint: "removes a status" },
  resist:  { icon: "fa-shield-halved",     name: "Resistance",    hint: "resist one element" },
  boost:   { icon: "fa-circle-up",         name: "Attribute up",  hint: "one attribute +1 die size" },
  status:  { icon: "fa-skull-crossbones",  name: "Status",        hint: "inflicts a status" },
  damage:  { icon: "fa-burst",             name: "Damage",        hint: "deals damage" },
  weak:    { icon: "fa-bullseye",          name: "Weakness",      hint: "Marinate: more damage of one type" },
  lock:    { icon: "fa-ban",               name: "Lock",          hint: "blocks an action next turn" },
  element: { icon: "fa-wand-magic-sparkles", name: "Element shift", hint: "all their damage becomes one type" },
  unk:     { icon: "fa-question",          name: "Not found",     hint: "cook it to find out" },
});
const CAT_OF = Object.freeze({ 1: "cure", 2: "status", 3: "heal", 4: "heal", 5: "damage", 6: "weak", 7: "lock", 8: "lock", 9: "lock", 10: "resist", 11: "boost", 12: "element" });
const catOf = (e) => CAT[e ? CAT_OF[e.roll] ?? "element" : "unk"];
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
function dishLeft(api, P) {
  const { st, dots, esc } = P;
  const sel = curSel(api, P);
  const last = st.last ? `<div class="pm-section"><span>Last cooked</span><b></b></div><div class="cp-list one"><div class="pm-skill pm-hit${sel === "last" ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="last"><span class="pm-skill-name">${esc(R.autoName(st.last.tastes))}</span>${dots(st.last.tastes)}</div></div>` : "";
  return `${last}<div class="pm-section"><span>Saved dishes</span><b>${st.dishes.length}</b></div><div class="cp-list one">${st.dishes.map((d) => `<div class="pm-skill pm-hit${sel === d.id ? " is-sel is-cursor" : ""}" data-action="gc-sel" data-sel="${esc(d.id)}">${d.icon ? `<img src="${esc(d.icon)}" alt="">` : `<span class="noimg"></span>`}<span class="pm-skill-name">${esc(d.name)}</span>${dots(d.tastes)}</div>`).join("") || `<div class="pm-empty">Cook in the Kitchen, then Save as dish here.</div>`}</div>`;
}
function dishRight(api, P) {
  const { st, chip, kb, esc } = P;
  const sel = curSel(api, P);
  if (sel === "last" && st.last) {
    return `<div class="pm-detail-head"><div><div class="pm-detail-name">${esc(R.autoName(st.last.tastes))}</div><div class="pm-sub">Your last cook · not saved</div></div></div>
      <div class="cp-detail"><div class="row">${st.last.tastes.map(chip).join("")}</div><p><b>What it does now</b></p><ul class="cp-ul">${dishEffects(P, st.last.tastes).map((x) => `<li>${x}</li>`).join("")}</ul>
      ${P.canEdit ? `<div class="row"><button type="button" class="pm-btn pm-hit" data-action="gc-save">Save as dish ${kb("Enter")}</button></div><p class="pm-sub">Keeps these tastes with a name and an icon of your choice.</p>` : ""}</div>`;
  }
  const d = st.dishes.find((x) => x.id === sel);
  if (!d) return `<div class="pm-empty">Pick a dish.</div>`;
  const draft = api.pv.draft?.[d.id] ?? d.name;
  return `<div class="cp-detail"><div class="row top">
      <span class="cp-bigicon${P.canEdit ? " pm-hit" : ""}" ${P.canEdit ? `data-action="gc-icon" title="Change the icon"` : ""}>${d.icon ? `<img src="${esc(d.icon)}" alt="">` : ""}</span>
      <div class="grow"><span class="pm-label">Name</span>${P.canEdit ? `<input type="text" class="pm-search gc-name" maxlength="40" value="${esc(draft)}" data-id="${esc(d.id)}">` : `<div class="pm-detail-name">${esc(d.name)}</div>`}<div class="row">${d.tastes.map(chip).join("")}</div></div></div>
    <p><b>What it does now</b></p><ul class="cp-ul">${dishEffects(P, d.tastes).map((x) => `<li>${x}</li>`).join("")}</ul>
    <p class="pm-sub">The Kitchen shows it with this name and icon.${api.pv.confirmDel === d.id ? ` <b>Press Delete again to delete it.</b>` : ""}</p></div>`;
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
async function putFromBag(api, itemId, all) {
  const b = bagIngredients(api.actor).find((x) => x.id === itemId);
  if (!b) return;
  const res = await run(api, "putFromBag", { itemUuid: b.uuid, qty: all ? b.qty : 1 }, (r) => `${r.added} ${TN[r.taste]} into the Pantry`);
  if (res) { api.pv.landed = res.taste; if (!bagIngredients(api.actor).some((x) => x.id === itemId)) api.pv.sel.pantry = `jar:${res.taste}`; }
  api.render();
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
function mountDrag(api) {
  const root = api.root();
  if (!root || root.__gcDrag) return;
  root.__gcDrag = true;
  root.addEventListener("pointerdown", (ev) => {
    const src = ev.target.closest?.(".fu-cls-gourmet [data-gdrag]");
    if (!src || ev.button !== 0) return;
    const id = src.dataset.gdrag, sx = ev.clientX, sy = ev.clientY;
    let ghost = null, over = null;
    const zoneAt = (x, y) => document.elementFromPoint(x, y)?.closest?.("[data-gdrop]")?.closest(".cp-jars, .cp-drop") ?? null;
    const move = (e) => {
      if (!ghost && Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
      if (!ghost) {
        ghost = document.createElement("div");
        ghost.className = "fu-gc-ghost";
        ghost.style.setProperty("--tc", getComputedStyle(src).getPropertyValue("--tc"));
        const im = src.querySelector("img");
        if (im) ghost.innerHTML = `<img src="${im.src}" alt="">`;
        document.body.appendChild(ghost);
        playPickupSfx();
      }
      ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`;
      const z = zoneAt(e.clientX, e.clientY);
      if (z !== over) { over?.classList.remove("drop-on"); over = z; over?.classList.add("drop-on"); }
    };
    const up = (e) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      over?.classList.remove("drop-on");
      if (!ghost) return;
      ghost.remove();
      // The click that follows a drag must not select the row under the pointer.
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", eat, true), 0);
      if (zoneAt(e.clientX, e.clientY) && root.isConnected) { playDropSfx(); putFromBag(api, id, false); }
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
  });
}

const CSS_ALL = CSS + GX_CSS.replace(/^\./gm, ".fu-cls-gourmet .");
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
    if (api.tab === "house") return houseLeft(api, P);
    return pantryLeft(api, P);
  },
  right(api) {
    const P = page(api);
    if (api.tab === "book") return bookRight(api, P);
    if (api.tab === "dish") return dishRight(api, P);
    if (api.tab === "house") return houseRight(api, P);
    return pantryRight(api, P);
  },
  overlay(api) { return api.pv.picker ? pickerHTML(api, page(api)) : ""; },

  actions(api) {
    const P = page(api);
    if (!P.canEdit || api.pv.picker) return [];
    const sel = curSel(api, P) ?? "";
    if (api.tab === "pantry" && sel.startsWith("bag:")) return [{ key: "Enter", label: "Put in Pantry", icon: "fa-jar" }];
    if (api.tab === "dish" && sel === "last") return [{ key: "Enter", label: "Save as dish", icon: "fa-bookmark" }];
    if (api.tab === "dish" && sel) return [{ key: "i", label: "Icon", icon: "fa-image" }, { key: "Delete", label: "Delete", icon: "fa-trash" }];
    if (api.tab === "house" && !P.st.house) return [{ key: "Enter", label: "Set House Recipe", icon: "fa-star" }];
    return [];
  },

  mount(api) {
    mountDrag(api);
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
    if (k === "Enter") {
      if (api.tab === "pantry" && sel.startsWith("bag:")) { putFromBag(api, sel.slice(4), false); return true; }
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
      case "gc-put": return putFromBag(api, el.dataset.id, false);
      case "gc-putall": return putFromBag(api, el.dataset.id, true);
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
