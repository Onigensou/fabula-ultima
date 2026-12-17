/**
 * Gourmet — the battle Cooking menu (approved mockup r4, class-design/gourmet menu.js / menu.css, 12-17).
 * ---------------------------------------------------------------------------
 * Skill › Cooking opens the cook's saved dishes in the plate's drawer, like a spell list: Serve / Strike tabs, each
 * row = dish icon + name + an effect-icon chip (blue Serve, orange Strike) + what it uses (taste icon + amount, red when
 * short). The portrait card flips to the dish (Uses box with have → after, every effect with its icon, Made with Love /
 * Knife and Fork). While a dish is highlighted the plate's Pantry jars show its cost. A dish remembers its side, so:
 *   Serve  → pick up to 1 + Made with Love allies right here (each extra = 10 MP, previewed on the MP bar); the picks
 *            are handed to the Cooking chain as its ck_tgt capture, so the skill's own ally picker never opens.
 *   Strike → straight to the free attack (its own weapon/target picker). Knife and Fork is a footer switch (K) on a
 *            2-ingredient Strike dish.
 * The last row, "Free cooking (Kitchen)…", opens the Kitchen (gourmet-kitchen.js) as before. No saved dish, or out of a
 * conflict, = the Kitchen directly. Returns a Kitchen-shaped plan (+ targets), or null on Back.
 *
 * Differences from the mockup (forced by the real game, listed for the review):
 *   - Strike has no enemy step here: the free attack asks for its target with the weapon (range, Cover, Flying rules);
 *     Knife and Fork moved from that step to the list footer.
 *   - the dish list draws its own view in the drawer (pickDocked repaints whole rows and can't hold the cost chips), with
 *     the drawer's own classes, keys and sounds;
 *   - the "Cooking X!" line is the game's existing cooking cut-in/chat card, not the mockup's banner.
 */
import * as R from "./gourmet-rules.js";
import { TASTE_ICON, TASTE_COLOR } from "./gourmet-bag.js";
import { autoSrc, clickCount } from "./gourmet-mats.js";
import { tagEffect, catIconHTML, GX_CSS } from "./gourmet-fxtext.js";
import { previewGaugeCost } from "./gourmet-gauge.js";
import { ensureDrawerStyles, footerHTML, escapeHtml as esc, keysBlockedFor } from "../battle-director/drawer-views.js";
import { plateDrawerHost, holdPlateDrawer, previewPlateCost } from "../battle-director/director-player-hud.js";
import { playUiHoverSfx, playUiClickSfx } from "../battle-director/director-ui-sfx.js";

const TAG = "[FU Gourmet menu]";
const STYLE_ID = "fu-gourmet-menu-styles";
const STATUS_RE = /\b(Dazed|Enraged|Poisoned|Shaken|Slow|Weak)\b/gi;
let lastTab = "all";   // per client: the tab you used last opens first (All by default, user 12-17)

// ── styles: menu.css of the mockup (the drawer classes come from drawer-views.js) ──
function ensureStyles() {
  ensureDrawerStyles();
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
.gm-menu .dhv-chip.mcats { display: inline-flex; align-items: center; gap: 5px; padding: 0 6px; }
.gm-menu .dhv-chip.mcats i { font-size: 10px; }
.gm-menu .gx-cat-img, .dhv-sface .gx-cat-img { width: 13px; height: 13px; border: 0; object-fit: contain; vertical-align: middle; flex: none; }
.gm-menu .dhv-chip.mcats.s-serve { background: rgba(37,125,224,.14); color: #1d5fa8; }
.gm-menu .dhv-chip.mcats.s-strike { background: rgba(244,114,48,.17); color: #a44a14; }
.gm-menu .mcost-row { display: inline-flex; align-items: center; gap: 3px; }
.gm-menu .mct { display: inline-flex; align-items: center; gap: 1px; height: 18px; padding: 0 4px 0 1px; border-radius: 5px; font: 800 11px var(--dhud-ui, Inter, sans-serif); color: #3a3228;
  background: color-mix(in srgb, var(--tc) 20%, #fffaf0); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tc) 60%, transparent); }
.gm-menu .mct img { width: 15px; height: 15px; object-fit: contain; border: 0; }
.gm-menu .mct.is-short { background: rgba(179,38,30,.14); color: #b3261e; box-shadow: inset 0 0 0 1.5px #b3261e; }
.gm-menu .dhv-row.is-dis .mct:not(.is-short), .gm-menu .dhv-row.is-dis .mcats { opacity: .55; }
.gm-menu .mk-ic { background: #3a3228; color: #e8c98a; font-size: 11px; }
.gm-menu .dhv-row.mrow-k .nm { font-style: italic; }
.gm-menu .mserv { margin-left: 6px; font: 800 10px var(--dhud-ui, Inter, sans-serif); color: #1f5aa0; background: rgba(46,123,214,.14); padding: 0 5px; border-radius: 4px; }
.gm-menu .mface { display: grid; place-items: center; font: 800 11px var(--dhud-ui, Inter, sans-serif); color: #f6f1e6; background: #6a3a2a; }
.gm-menu .dhv-tab.is-knife.is-on { background: linear-gradient(180deg, #c4473a, #8e2219); border-color: #741a14; }
.dhv-sface .muses { display: grid; gap: 3px; margin-bottom: 8px; padding: 6px 8px; border-radius: 7px; background: rgba(58,50,40,.06); box-shadow: inset 0 0 0 1px rgba(122,106,85,.3); }
.dhv-sface .muses-h { font: 800 9.5px var(--dhud-ui, Inter, sans-serif); letter-spacing: .12em; text-transform: uppercase; color: #7a6a55; }
.dhv-sface .mu { display: grid; grid-template-columns: 20px minmax(0,1fr) 30px auto; align-items: center; column-gap: 6px; font: 600 13px/18px var(--dhud-ui, Inter, sans-serif); }
.dhv-sface .mu img { width: 20px; height: 20px; object-fit: contain; border: 0; }
.dhv-sface .mu-n { font-weight: 700; color: color-mix(in srgb, var(--tc) 70%, #3a3228); }
.dhv-sface .mu-q { font: 800 14px var(--dhud-ui, Inter, sans-serif); color: #9b2f24; text-align: right; }
.dhv-sface .mu-have { font-size: 12px; color: #6a5d4c; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dhv-sface .mu-have b { color: #3a3228; }
.dhv-sface .mu.is-short .mu-q, .dhv-sface .mu.is-short .mu-have { color: #b3261e; font-weight: 800; }
.dhv-sface .mfx { display: grid; grid-template-columns: 18px minmax(0, 1fr); column-gap: 6px; align-items: start; margin: 0 0 4px; }
.dhv-sface .mfx-ic { color: #3a3228; opacity: .8; text-align: center; padding-top: 1px; font-size: 12px; }
.dhv-sface .enh { display: block; margin-top: 4px; font-size: 12px; line-height: 17px; color: #6a5d4c; font-style: italic; }
.dhv-chip.t-mserve { background: rgba(37,125,224,.16); color: #1d5fa8; }
.dhv-chip.t-mstrike { background: rgba(244,114,48,.2); color: #a44a14; }
.gm-float { position: fixed; left: 50%; bottom: 16%; transform: translateX(-50%); width: 660px; max-width: 94vw; z-index: 96;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); border: 2px solid #7a6a55; border-radius: 14px; box-shadow: 0 16px 48px rgba(0,0,0,.55); }
.gm-float .gm-crumb { font: 800 11px var(--dhud-ui, Inter, sans-serif); letter-spacing: .1em; text-transform: uppercase; color: #7a6a55; padding: 8px 18px 0; }
` + GX_CSS.replace(/^\./gm, ".dhv-sface .");
  document.head.appendChild(st);
}

// ── where it draws (the Chimerist's pattern: the plate drawer, the GM desk, else a floating box) ──
function floatHost() {
  const box = document.createElement("div");
  box.className = "gm-float";
  box.innerHTML = `<div class="gm-crumb"></div><div class="gm-slot"></div>`;
  document.body.appendChild(box);
  const slot = box.querySelector(".gm-slot"), crumb = box.querySelector(".gm-crumb");
  return { float: true, mount(n) { slot.replaceChildren(n); }, setCrumb(t) { crumb.textContent = t ?? ""; }, pushCrumb(t) { crumb.textContent = `Cooking › ${t}`; }, setCard() {}, release() { box.remove(); } };
}
function openHost(actorId) {
  const hold = holdPlateDrawer(actorId);
  const host = plateDrawerHost({ autoOpen: true }) ?? floatHost();
  let shut = false;
  return { host, close: () => { if (shut) return; shut = true; try { host.setCard?.(null); } catch {} try { host.release?.(); } catch {} try { hold?.(); } catch {} } };
}
const onKeys = (view, fn) => {
  const h = (e) => {
    if (view.inert || keysBlockedFor(view)) return;
    const ae = document.activeElement;
    if (ae && ((ae.tagName === "INPUT" && ae.type !== "checkbox") || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (fn(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener("keydown", h, true);
  return () => window.removeEventListener("keydown", h, true);
};

// ── the dish model ──
function needOf(tastes) { const n = {}; for (const t of tastes) n[t] = (n[t] || 0) + 1; return n; }
// r7: a dish's ingredients by the auto-pick rule (Pantry first, then Common / Uncommon bag materials; never protected ones)
const srcOf = (spec, d) => autoSrc(R.normalize(spec.state).pantry, spec.mats ?? [], d.tastes);
const haveOf = (spec) => clickCount(R.normalize(spec.state).pantry, spec.mats ?? []);
function planFor(spec, d, { extra = 0, knife = false } = {}) {
  return R.planCook({ state: spec.state, counter: d.tastes, src: srcOf(spec, d).src ?? undefined, skills: spec.skills, lv: spec.lv, conflict: spec.conflict, mode: d.side, knife, extra, sceneKey: spec.sceneKey, ip: spec.ip, mp: spec.mp });
}
function missingOf(spec, d) {
  const have = haveOf(spec), n = needOf(d.tastes);
  const t = R.TASTES.find((x) => (n[x] || 0) > have[x]);
  if (t) return `Needs ${n[t]} ${R.TNAME[t]} (you have ${have[t]})${srcOf(spec, d).protOnly ? " · protected ones: drag them in from Free cooking" : ""}`;
  const p = planFor(spec, d);
  return p.ok ? "" : (p.errors[0] ?? "Can't cook it now.");
}
const effectsOf = (spec, d) => { const st = R.normalize(spec.state); return R.pairsOf(d.tastes).map((k) => st.book[k]).filter(Boolean); };
const usesText = (d) => { const n = needOf(d.tastes); return R.TASTES.filter((t) => n[t]).map((t) => `${n[t]} ${R.TNAME[t]}`).join(", "); };

function costIcons(spec, d) {
  const have = haveOf(spec), n = needOf(d.tastes);
  return `<span class="mcost-row">${R.TASTES.filter((t) => n[t]).map((t) => `<span class="mct${n[t] > have[t] ? " is-short" : ""}" style="--tc:${TASTE_COLOR[t]}" data-tooltip="Uses ${n[t]} ${R.TNAME[t]} · you have ${have[t]}"><img src="${TASTE_ICON[t]}" alt="${R.TNAME[t]}">${n[t]}</span>`).join("")}</span>`;
}

let _linked = null;
const fxHTML = (spec, e) => (_linked ?? ((s) => s))(tagEffect(esc(R.effectText(e, spec.lv)).replace(STATUS_RE, (m) => `@Status[${m.charAt(0).toUpperCase()}${m.slice(1).toLowerCase()}]`)));

function dishCard(spec, d, { knife = false } = {}) {
  const have = haveOf(spec), serve = d.side === "serve", n = needOf(d.tastes), miss = missingOf(spec, d);
  const uses = `<div class="muses"><span class="muses-h">Uses</span>${R.TASTES.filter((t) => n[t]).map((t) => {
    const short = n[t] > have[t];
    return `<span class="mu${short ? " is-short" : ""}" style="--tc:${TASTE_COLOR[t]}"><img src="${TASTE_ICON[t]}" alt=""><span class="mu-n">${R.TNAME[t]}</span><b class="mu-q">−${n[t]}</b><span class="mu-have">${short ? `you have ${have[t]}` : `${have[t]} → <b>${have[t] - n[t]}</b>`}</span></span>`;
  }).join("")}</div>`;
  const src = srcOf(spec, d).src ?? [], matNames = src.filter(Boolean).map((x) => (spec.mats ?? []).find((m) => m.id === x.id)?.name).filter(Boolean);
  const matLine = matNames.length ? `<p class="enh">From the bag: ${esc(matNames.join(", "))}</p>` : "";
  const fx = effectsOf(spec, d).map((e) => `<p class="mfx"><span class="mfx-ic">${catIconHTML(e)}</span><span>${fxHTML(spec, e)}</span></p>`).join("");
  const two = d.tastes.length === 2, hasKnife = (spec.skills?.knife ?? 0) > 0;
  const enh = serve
    ? ((spec.skills?.love ?? 0) > 0 ? `Made with Love: on the action card, add up to ${spec.skills.love} more ${spec.skills.love > 1 ? "allies" : "ally"}, 10 MP each.` : "")
    : `A free attack with your weapon; every enemy it hits gets the dish. The attack itself deals no damage${two && hasKnife ? (knife ? ". Knife and Fork is ON: it deals damage (HR 0)" : " unless you switch on Knife and Fork (K)") : ""}; the dish's own effects still land.`;
  return {
    key: `gourmet-dish|${d.id}|${knife ? 1 : 0}|${miss}`, kind: "Cooking", from: `Cooking · ${serve ? "Serve" : "Strike"}`, name: d.name,
    img: d.icon || null, iconHTML: d.icon ? "" : `<i class="fa-solid fa-utensils"></i>`,
    chips: [{ text: serve ? "Serve · allies" : "Strike · enemies", tone: serve ? "mserve" : "mstrike" }, { text: d.tastes.map((t) => R.TNAME[t]).join(" + "), tone: "tag" }],
    reason: miss, bodyHtml: uses + matLine + fx + (enh ? `<p class="enh">${esc(enh)}</p>` : ""),
  };
}
const kitchenCard = (spec) => ({
  key: "gourmet-kitchen", kind: "Cooking", from: "Cooking", name: "Free cooking", img: null, iconHTML: `<i class="fa-solid fa-kitchen-set"></i>`,
  chips: [{ text: "The Pot", tone: "tag" }], reason: "",
  bodyHtml: `<p>Opens the Pot with your whole Pantry and the materials in your bag.</p><p>Cook <b>any</b> 2 or 3 ingredients, find new pairs (${15 - Object.keys(R.normalize(spec.state).book).length} left to find)`
    + `${spec.skills?.salt ? ", use <b>Salt and Pepper</b>" : ""}${spec.skills?.ayce ? ", <b>All You Can Eat</b>" : ""}${spec.skills?.specialty ? " or your <b>House Recipe</b>" : ""}.</p><p class="enh">Anything you cook there can be saved as a dish afterwards.</p>`,
});

// ── 1. the dish list ──
function listStep(host, spec, actorId) {
  const st = R.normalize(spec.state);
  const dishes = st.dishes.map((d) => ({ ...d, side: R.sideOfDish(st, d) }));
  const count = { all: dishes.length, serve: dishes.filter((d) => d.side === "serve").length, strike: dishes.filter((d) => d.side === "strike").length };
  const TABS = ["all", "serve", "strike"], TAB_NAME = { all: "All", serve: "Serve", strike: "Strike" };
  let tab = count[lastTab] ? lastTab : "all";
  let cur = 0, knife = false, done = false, resolveFn;
  const promise = new Promise((r) => { resolveFn = r; });
  const rows = () => {
    const list = tab === "all" ? [...dishes.filter((d) => d.side === "serve"), ...dishes.filter((d) => d.side === "strike")] : dishes.filter((d) => d.side === tab);
    const ok = list.filter((d) => !missingOf(spec, d)), no = list.filter((d) => missingOf(spec, d));
    return [...ok, ...no, { id: "__kitchen", kitchen: true, name: "Free cooking (the Pot)…" }];
  };
  const view = document.createElement("div");
  view.className = "dhv-view gm-menu is-in";
  const rowHTML = (r, i) => {
    const c = i === cur ? " is-cur" : "";
    if (r.kitchen) return `<div class="dhv-row mrow-k${c}" data-i="${i}"><span class="cur">▶</span><span class="dhv-ic mk-ic"><i class="fa-solid fa-kitchen-set"></i></span><span class="nm">${esc(r.name)}</span><span class="dhv-chips"><span class="dhv-chip t-tag">new pairs</span></span></div>`;
    const miss = missingOf(spec, r), cats = [...new Set(effectsOf(spec, r).map(catIconHTML))];
    return `<div class="dhv-row${miss ? " is-dis" : ""}${c}" data-i="${i}" data-tooltip="${esc(r.name)}"><span class="cur">▶</span><span class="dhv-ic">${r.icon ? `<img src="${esc(r.icon)}" alt="">` : `<i class="fa-solid fa-utensils"></i>`}</span><span class="nm">${esc(r.name)}</span>`
      + `<span class="dhv-chips"><span class="dhv-chip mcats s-${r.side}">${cats.join("")}</span>${costIcons(spec, r)}</span></div>`;
  };
  const canKnife = (r) => !r.kitchen && r.side === "strike" && r.tastes.length === 2 && (spec.skills?.knife ?? 0) > 0;
  const paint = () => {
    const rs = rows(); cur = Math.max(0, Math.min(cur, rs.length - 1));
    const r = rs[cur], miss = r.kitchen ? "" : missingOf(spec, r);
    const tabs = `<span class="dhv-tabs">${TABS.map((t) => `<span class="dhv-tab${tab === t ? " is-on" : ""}" data-tab="${t}">${TAB_NAME[t]}<span class="n">${count[t]}</span></span>`).join("")}`
      + `${canKnife(r) ? `<span class="dhv-tab is-knife${knife ? " is-on" : ""}" data-knife="1" data-tooltip="Knife and Fork (K): this Strike deals damage (HR 0)"><i class="fa-solid fa-utensils"></i> K&amp;F${knife ? " ✓" : ""}</span>` : ""}</span>`;
    const text = r.kitchen ? "Open the Pot: any ingredients, materials, new pairs, Season, All You Can Eat"
      : miss ? `<span class="bad">${esc(miss)}</span>`
      : `Uses <span class="cnt">${esc(usesText(r))}</span> · ${effectsOf(spec, r).map((e) => esc(R.effectText(e, spec.lv))).join(" · ")}`;
    view.innerHTML = `<div class="dhv-main"><div class="dhv-list${rs.length > 6 ? " is-more" : ""}"><div class="dhv-sec">${TAB_NAME[tab]}<span class="h">${tab === "all" ? "· blue = Serve (allies), orange = Strike (enemies)" : tab === "serve" ? "· on you or allies" : "· a free attack; every enemy hit gets the dish"}</span></div>${rs.map(rowHTML).join("")}</div></div>`
      + footerHTML({ tabs, text, hints: canKnife(r) ? "" : "Tab", back: "Back", go: r.kitchen ? "Open" : "Cook", goOk: r.kitchen || !miss });
    view.querySelector(".dhv-row.is-cur")?.scrollIntoView({ block: "nearest" });
    host.setCard?.(r.kitchen ? kitchenCard(spec) : dishCard(spec, r, { knife: canKnife(r) && knife }), { quiet: true });
    previewGaugeCost(actorId, r.kitchen ? null : needOf(r.tastes));
  };
  const finish = (v) => { if (done) return; done = true; offKeys(); view.inert = true; lastTab = tab; previewGaugeCost(actorId, null); resolveFn(v); };
  const setCur = (i) => { const n = rows().length; i = Math.max(0, Math.min(n - 1, i)); if (i === cur) return; cur = i; playUiHoverSfx(); paint(); };
  const setTab = (t) => { if (t === tab) return; tab = t; cur = 0; knife = false; playUiHoverSfx(); paint(); };
  const choose = () => {
    const r = rows()[cur];
    if (!r) return;
    if (r.kitchen) { playUiClickSfx(); return finish({ kitchen: true }); }
    if (missingOf(spec, r)) { try { ui.notifications?.warn(missingOf(spec, r)); } catch {} return; }
    playUiClickSfx(); finish({ dish: r, knife: canKnife(r) && knife });
  };
  view.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-i]"); if (el) setCur(Number(el.dataset.i)); });
  view.addEventListener("click", (e) => {
    const tb = e.target.closest?.("[data-tab]"); if (tb) { e.stopPropagation(); return setTab(tb.dataset.tab); }
    if (e.target.closest?.("[data-knife]")) { e.stopPropagation(); knife = !knife; playUiHoverSfx(); return paint(); }
    const b = e.target.closest?.("[data-dhv]");
    if (b) { e.stopPropagation(); if (b.dataset.dhv === "back") { playUiClickSfx(); return finish(null); } return choose(); }
    const el = e.target.closest?.("[data-i]"); if (el) { e.stopPropagation(); cur = Number(el.dataset.i); choose(); }
  });
  view.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); playUiClickSfx(); finish(null); });
  const offKeys = onKeys(view, (k) => {
    if (k === "Escape" || k === "x" || k === "X") { playUiClickSfx(); finish(null); return true; }
    if (k === "Enter" || k === "z" || k === "Z" || k === " ") { choose(); return true; }
    if (k === "Tab" || k === "q" || k === "Q" || k === "e" || k === "E") { setTab(TABS[(TABS.indexOf(tab) + 1) % TABS.length]); return true; }
    if (k === "k" || k === "K") { if (canKnife(rows()[cur])) { knife = !knife; playUiHoverSfx(); paint(); } return true; }
    if (k === "ArrowLeft") { setCur(cur - 1); return true; }
    if (k === "ArrowRight") { setCur(cur + 1); return true; }
    if (k === "ArrowUp") { setCur(cur - 2); return true; }
    if (k === "ArrowDown") { setCur(cur + 2); return true; }
    return false;
  });
  host.setCrumb?.("Cooking");
  host.mount(view);
  paint();
  requestAnimationFrame(() => view.classList.remove("is-in"));
  return { promise, cancel: () => finish(null) };
}

// ── 2. Serve: who eats it (up to 1 + Made with Love; each extra 10 MP) ──
function serveStep(host, spec, actorId, d) {
  const allies = spec.allies ?? [];
  const love = Math.max(0, Number(spec.skills?.love) || 0);
  const maxPick = 1;   // Made with Love adds more allies on the action card (a reaction, like Barrage)
  let cur = 0, picked = [], done = false, resolveFn;
  const promise = new Promise((r) => { resolveFn = r; });
  const view = document.createElement("div");
  view.className = "dhv-view gm-menu is-in";
  const hp = (u) => `<span class="dhv-thp">${u.hp}/${u.max}<i><b style="width:${u.max ? Math.max(0, Math.min(100, Math.round((u.hp / u.max) * 100))) : 0}%"></b></i></span>`;
  const paint = () => {
    const mp = Math.max(0, picked.length - 1) * 10;
    const rows = allies.map((u, i) => {
      const face = u.img ? `<img class="dhv-face" src="${esc(u.img)}" alt="">` : `<span class="dhv-face mface">${esc(u.name.charAt(0))}</span>`;
      const extra = picked.indexOf(u.uuid) >= 1 ? `<span class="mserv">+10 MP</span>` : "";
      return `<div class="dhv-trow${picked.includes(u.uuid) ? " is-sel" : ""}${i === cur ? " is-cur" : ""}" data-i="${i}"><span class="dhv-dia"></span>${face}<span class="nm">${esc(u.name)}${extra}</span>${hp(u)}</div>`;
    }).join("") || `<div class="none">No one to serve.</div>`;
    const names = picked.map((id) => allies.find((u) => u.uuid === id)?.name).filter(Boolean);
    const text = names.length ? `${esc(d.name)} → ${esc(names.join(", "))} · ${names.length} serving${names.length > 1 ? "s" : ""}${mp ? ` · <span class="cnt">${mp} MP</span>` : ""}` : "Pick who eats it";
    const head = `Allies<span class="h">${love ? `· Made with Love: add up to ${love} more on the action card, 10 MP each` : "· who eats it"}</span>`;
    view.innerHTML = `<div class="dhv-main"><div class="dhv-tcols"><div class="dhv-tcol"><div class="dhv-sec">${head}</div>${rows}</div></div></div>`
      + footerHTML({ text, hints: maxPick > 1 ? `Space · up to ${maxPick}` : "", back: "Back", go: "Serve", goOk: picked.length > 0 });
    previewPlateCost(actorId, mp ? { mp } : null);
  };
  const finish = (v) => { if (done) return; done = true; offKeys(); view.inert = true; previewPlateCost(actorId, null); resolveFn(v); };
  const toggle = (i) => {
    const u = allies[i]; if (!u) return;
    if (picked.includes(u.uuid)) picked = picked.filter((x) => x !== u.uuid);
    else if (picked.length < maxPick) picked.push(u.uuid);
    else if (maxPick === 1) picked = [u.uuid];
    playUiHoverSfx(); paint();
  };
  const confirm = () => {
    if (!picked.length && allies[cur]) picked = [allies[cur].uuid];
    if (!picked.length) return;
    playUiClickSfx(); finish({ targets: picked.slice(), extra: picked.length - 1 });
  };
  view.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-i]"); if (el && Number(el.dataset.i) !== cur) { cur = Number(el.dataset.i); playUiHoverSfx(); paint(); } });
  view.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-dhv]");
    if (b) { e.stopPropagation(); if (b.dataset.dhv === "back") { playUiClickSfx(); return finish(null); } return confirm(); }
    const el = e.target.closest?.("[data-i]"); if (el) { e.stopPropagation(); cur = Number(el.dataset.i); toggle(cur); }
  });
  view.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); playUiClickSfx(); finish(null); });
  const offKeys = onKeys(view, (k) => {
    if (k === "Escape" || k === "x" || k === "X") { playUiClickSfx(); finish(null); return true; }
    if (k === "Enter" || k === "z" || k === "Z") { confirm(); return true; }
    if (k === " ") { toggle(cur); return true; }
    if (k === "ArrowUp" || k === "ArrowLeft") { if (cur > 0) { cur--; playUiHoverSfx(); paint(); } return true; }
    if (k === "ArrowDown" || k === "ArrowRight") { if (cur < allies.length - 1) { cur++; playUiHoverSfx(); paint(); } return true; }
    return false;
  });
  host.pushCrumb?.("Serve");
  host.mount(view);
  paint();
  requestAnimationFrame(() => view.classList.remove("is-in"));
  return { promise, cancel: () => finish(null) };
}

const planOf = (spec, d, { extra = 0, knife = false, targets = null } = {}) => ({
  mode: d.side, counter: [...d.tastes], src: srcOf(spec, d).src ?? [], season: null, order: [], off: {}, spec: false, specOn: {}, extra, knife,
  learned: [], pickTo: [], name: d.name, icon: d.icon || "", dishId: d.id, fromMenu: true, ...(targets ? { targets } : {}),
});

/**
 * Open the Cooking menu for this Kitchen spec (+ spec.allies). Resolves a plan (Kitchen-shaped; a Serve plan carries
 * `targets`) or null. Falls through to the Kitchen when there is no dish to offer, outside a conflict, or on Free cooking.
 */
export async function openCookingMenu({ spec, externalCancel = null, mirror = false } = {}) {
  const openK = async () => (await import("./gourmet-kitchen.js")).openKitchen({ spec, externalCancel, mirror });
  const st = R.normalize(spec?.state);
  if (!spec?.conflict || !st.dishes.length) return openK();
  try { _linked = (await import("../linked-text/lt-render.js")).renderLinkedText; } catch { _linked = null; }
  ensureStyles();
  const actorId = (spec.actorUuid && globalThis.fromUuidSync?.(spec.actorUuid)?.id) || null;
  const { host, close } = openHost(actorId);
  let live = null, cancelled = false;
  externalCancel?.then?.(() => { cancelled = true; live?.cancel(); });
  try {
    for (;;) {
      live = listStep(host, spec, actorId);
      const pick = await live.promise;
      if (cancelled || !pick) return null;
      if (pick.kitchen) { close(); return await openK(); }
      const d = pick.dish;
      if (d.side === "strike") return planOf(spec, d, { knife: !!pick.knife });
      live = serveStep(host, spec, actorId, d);
      const who = await live.promise;
      if (cancelled) return null;
      if (!who) { host.setCrumb?.("Cooking"); continue; }   // Back: the list again
      return planOf(spec, d, { extra: who.extra, targets: who.targets });
    }
  } catch (e) {
    console.warn(TAG, "menu failed; opening the Kitchen instead", e);
    close(); return await openK();
  } finally { close(); }
}
