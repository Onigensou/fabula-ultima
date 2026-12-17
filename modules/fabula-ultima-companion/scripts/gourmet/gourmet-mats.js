/**
 * Gourmet — real material items as ingredients (approved mockup r7, user 12-18).
 * ---------------------------------------------------------------------------
 * A material in the Gourmet's OWN bag (no party stash) counts as one ingredient of its taste, next to the Pantry's
 * taste counts. Rules (approved recommendations):
 *  - auto-pick (click a taste jar / load a saved dish): Pantry first, then Common, then Uncommon materials; never Rare+
 *    or a camp hot-pot recipe core ("protected"). Dragging a specific material in always uses that one.
 *  - the Pantry cap (10 + SL × 5) counts Pantry tastes only; materials are limited by the bag.
 * A cook's plan carries `src`, one entry per counter slot: null = a Pantry taste, { id } = that bag item.
 * The GM re-checks the items at the pay step (gourmet-store.js cook).
 */
import { TASTES, TNAME } from "./gourmet-rules.js";
import { tasteOfItem } from "./gourmet-bag.js";

export const RARITY = Object.freeze(["Common", "Uncommon", "Rare", "Legendary"]);
export const RCOL = Object.freeze({ Common: "#9aa48c", Uncommon: "#3f9e4a", Rare: "#3b74d0", Legendary: "#d79a00" });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const qtyOf = (item) => Math.max(0, parseInt(item?.system?.props?.item_quantity) || 0);
const rank = (m) => Math.max(0, RARITY.indexOf(m.rarity));

/** Material name → the camp hot-pot recipes that need it by name (their core or exact list). */
function recipeCores() {
  const out = new Map();
  let cfg = null;
  try { cfg = globalThis.FUCompanion?.api?.cooking?.getConfig?.() ?? null; } catch { cfg = null; }
  for (const r of cfg?.recipes ?? []) {
    const names = new Set();
    for (const row of r?.core ?? []) if (row?.name) names.add(row.name);
    for (const row of r?.ingredients ?? []) if (row?.name) names.add(row.name);
    for (const n of r?.ingredientNames ?? []) if (n) names.add(n);
    for (const n of names) { if (!out.has(n)) out.set(n, []); out.get(n).push(String(r?.name ?? r?.dishName ?? "a recipe")); }
  }
  return out;
}

function rarityOf(item) {
  let p = item?.system?.props ?? {};
  if (!p.item_rarity) {
    const world = game.items?.find?.((i) => i.name === item?.name && i.system?.props?.item_type === "material");
    if (world) p = world.system.props;
  }
  const r = String(p?.item_rarity ?? "Common").trim();
  return RARITY.find((x) => x.toLowerCase() === r.toLowerCase()) ?? "Common";
}

/** The actor's bag materials that count as ingredients (JSON-safe, for a Kitchen spec): [{ id, name, img, taste, rarity, qty, recipes }]. */
export function matsOf(actor) {
  const cores = recipeCores();
  const out = [];
  for (const i of actor?.items ?? []) {
    const qty = qtyOf(i);
    if (qty < 1) continue;
    const taste = tasteOfItem(i);
    if (!taste) continue;
    out.push({ id: i.id, name: i.name, img: i.img, taste, rarity: rarityOf(i), qty, recipes: cores.get(i.name) ?? [] });
  }
  return out.sort((a, b) => TASTES.indexOf(a.taste) - TASTES.indexOf(b.taste) || rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export const isProt = (m) => rank(m) >= 2 || (m?.recipes?.length ?? 0) > 0;

/** How many of each taste there are: { pantry, safe, prot } per taste (used = { [id]: n } already spoken for). */
export function tasteCounts(pantry, mats, used = {}) {
  const o = {};
  for (const t of TASTES) o[t] = { pantry: Number(pantry?.[t]) || 0, safe: 0, prot: 0 };
  for (const m of mats ?? []) {
    const left = Math.max(0, m.qty - (used[m.id] || 0));
    if (o[m.taste]) o[m.taste][isProt(m) ? "prot" : "safe"] += left;
  }
  return o;
}

/** The material auto-pick spends for a taste, or null. used = { [id]: n }. */
export function autoPick(mats, t, used = {}) {
  return (mats ?? []).filter((m) => m.taste === t && !isProt(m) && m.qty - (used[m.id] || 0) > 0)
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))[0] ?? null;
}

/**
 * Sources for a list of tastes by the auto-pick rule: Pantry first, then safe materials.
 * → { src: Array<null | { id }>, short: taste | null, protOnly: bool }
 */
export function autoSrc(pantry, mats, tastes) {
  const p = { ...(pantry ?? {}) }, used = {}, src = [];
  for (const t of tastes) {
    if ((p[t] || 0) > 0) { p[t]--; src.push(null); continue; }
    const m = autoPick(mats, t, used);
    if (!m) {
      const prot = (mats ?? []).some((x) => x.taste === t && x.qty - (used[x.id] || 0) > 0);
      return { src: null, short: t, protOnly: prot };
    }
    used[m.id] = (used[m.id] || 0) + 1;
    src.push({ id: m.id });
  }
  return { src, short: null, protOnly: false };
}

/** Clickable count per taste (Pantry + safe materials). */
export const clickCount = (pantry, mats) => { const c = tasteCounts(pantry, mats); const o = {}; for (const t of TASTES) o[t] = c[t].pantry + c[t].safe; return o; };

// ── the shared grid (Pot pop-up + Class page Pantry tab) ──
/** Tabs (All first) + the grid. used = { [id]: n } in the pot. tc(t) = a taste's colour. */
export function gridHTML(mats, tab, used, tc, { sel = null } = {}) {
  const left = (m) => Math.max(0, m.qty - (used?.[m.id] || 0));
  const count = (t) => mats.filter((m) => !t || m.taste === t).reduce((n, m) => n + left(m), 0);
  const tabs = [["", "All"], ...TASTES.map((t) => [t, TNAME[t]])].map(([t, l]) => `<button type="button" class="mt-tab${tab === t ? " is-on" : ""}" data-mtab="${t}" style="${t ? `--tc:${tc(t)}` : ""}" aria-pressed="${tab === t}">${t ? "<i></i>" : ""}${l}<b>${count(t)}</b></button>`).join("");
  const list = mats.filter((m) => !tab || m.taste === tab);
  const cells = list.map((m) => {
    const n = left(m), p = isProt(m);
    return `<button type="button" class="mt-cell${n ? "" : " is-out"}${p ? " is-prot" : ""}${sel === m.id ? " is-sel" : ""}" data-mat="${esc(m.id)}" style="--tc:${tc(m.taste)};--rc:${RCOL[m.rarity]}" aria-label="${esc(m.name)}, ${TNAME[m.taste]}, ${m.rarity}, ${n} left" ${n ? "" : "disabled"}>`
      + `<img src="${esc(m.img)}" alt="" draggable="false"><b class="mt-q">${n}</b>${m.rarity !== "Common" ? `<i class="mt-gem" data-tooltip="${m.rarity}"></i>` : ""}${p ? `<i class="mt-lock fa-solid fa-lock" data-tooltip="Kept out of auto-pick"></i>` : ""}</button>`;
  }).join("");
  return `<div class="mt-tabs" role="tablist">${tabs}</div><div class="mt-grid">${cells || `<div class="mt-none">No ${TNAME[tab] ?? ""} materials in the bag.</div>`}</div>`;
}

/** The hover / detail card. */
export function tipHTML(m, inPot, tc) {
  if (!m) return "";
  const p = isProt(m);
  return `<div class="mt-tiph"><img src="${esc(m.img)}" alt=""><div><b>${esc(m.name)}</b><span><span class="mt-chip" style="--tc:${tc(m.taste)}"><i></i>${TNAME[m.taste]}</span><span class="mt-rar" style="--rc:${RCOL[m.rarity]}">${m.rarity}</span></span></div></div>`
    + `<div class="mt-tipb">In the bag: <b>${m.qty}</b>${inPot ? ` · in the pot: <b>${inPot}</b>` : ""}<br>Counts as <b>1 ${TNAME[m.taste]}</b> ingredient.</div>`
    + (m.recipes?.length ? `<div class="mt-tipw"><i class="fa-solid fa-lock"></i> Hot-pot recipe core: ${m.recipes.map(esc).join(", ")}. Auto-pick leaves it alone; drag it in to use it anyway.</div>`
      : p ? `<div class="mt-tipw"><i class="fa-solid fa-lock"></i> ${m.rarity}: auto-pick leaves it alone; drag it in to use it anyway.</div>` : `<div class="mt-tipok">Auto-pick can use it.</div>`);
}

/** The grid's CSS, scoped under `scope` (e.g. "#fu-gk-root" or ".fu-cls-gourmet"). */
export function gridCSS(scope) {
  return `
${scope} .mt-tabs { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
${scope} .mt-tab { display: inline-flex; align-items: center; gap: 5px; font: 800 12.5px Inter, sans-serif; color: #243d14; background: #fff; border: 2px solid var(--tc, #7cbf2f); border-radius: 999px; padding: 3px 10px 3px 8px; cursor: pointer; width: auto; height: auto; margin: 0; line-height: 1.2; }
${scope} .mt-tab i { width: 10px; height: 10px; border-radius: 50%; background: var(--tc); }
${scope} .mt-tab b { font: 900 11px Inter, sans-serif; background: #eef6e2; color: #2a6209; border-radius: 999px; padding: 0 6px; }
${scope} .mt-tab.is-on { background: var(--tc, #367a0f); color: #fff; } ${scope} .mt-tab.is-on b { background: rgba(255,255,255,.28); color: #fff; }
${scope} .mt-grid { display: grid; grid-template-columns: repeat(auto-fill, 58px); gap: 7px; max-height: 196px; overflow-y: auto; padding: 4px 6px 6px 2px; }
${scope} .mt-cell { position: relative; width: 58px; height: 58px; border-radius: 13px; border: 2.5px solid var(--tc); background: #fff; display: grid; place-items: center; cursor: grab; touch-action: none; padding: 0; margin: 0; line-height: 1;
  box-shadow: 0 3px 0 color-mix(in srgb, var(--tc) 50%, #fff); transition: transform .12s; }
${scope} .mt-cell img { width: 40px; height: 40px; object-fit: contain; image-rendering: pixelated; pointer-events: none; border: 0; }
${scope} .mt-cell:hover:not(:disabled) { transform: translateY(-2px) rotate(-2deg); }
${scope} .mt-cell.is-sel { box-shadow: 0 0 0 3px #367a0f; }
${scope} .mt-q { position: absolute; right: -6px; bottom: -6px; min-width: 21px; height: 21px; border-radius: 999px; background: var(--tc); color: #fff; font: 900 12px/17px Inter, sans-serif; text-align: center; border: 2px solid #fff; text-shadow: 0 1px 1px rgba(0,0,0,.45); box-sizing: border-box; }
${scope} .mt-gem { position: absolute; left: 4px; top: 4px; width: 9px; height: 9px; transform: rotate(45deg); background: var(--rc); border: 1.5px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.15); }
${scope} .mt-lock { position: absolute; right: 3px; top: 2px; font-size: 11px; color: #b0700c; }
${scope} .mt-cell.is-prot { background: #fffaf0; }
${scope} .mt-cell.is-out { opacity: .35; filter: grayscale(.8); cursor: default; box-shadow: none; }
${scope} .mt-none { grid-column: 1 / -1; color: #4d6a33; font: 600 13px Inter, sans-serif; padding: 8px; }
${scope} .mt-tiph { display: flex; gap: 10px; align-items: center; }
${scope} .mt-tiph img { width: 48px; height: 48px; object-fit: contain; image-rendering: pixelated; border-radius: 10px; background: #fff; border: 2px solid #a8d763; }
${scope} .mt-tiph b { display: block; font: 900 16px Inter, sans-serif; color: #2a6209; }
${scope} .mt-tiph > div > span { display: flex; gap: 5px; margin-top: 3px; }
${scope} .mt-chip { display: inline-flex; align-items: center; gap: 4px; font: 800 11.5px Inter, sans-serif; border: 2px solid var(--tc); border-radius: 999px; padding: 0 7px; background: #fff; color: #243d14; }
${scope} .mt-chip i { width: 8px; height: 8px; border-radius: 50%; background: var(--tc); }
${scope} .mt-rar { font: 800 11.5px Inter, sans-serif; color: var(--rc); border: 2px solid var(--rc); border-radius: 999px; padding: 0 7px; background: #fff; }
${scope} .mt-tipb { margin-top: 8px; font: 500 13px/1.45 Inter, sans-serif; color: #243d14; }
${scope} .mt-tipw { margin-top: 8px; font: 600 12.5px/1.4 Inter, sans-serif; color: #7a5a0c; background: #fff6e0; border: 1.5px solid #e3c27a; border-radius: 10px; padding: 6px 8px; }
${scope} .mt-tipok { margin-top: 8px; font: 700 12.5px Inter, sans-serif; color: #367a0f; }`;
}

/** Cheap per-taste totals of this character's bag materials (no recipe lookup): { taste: n }. For the battle plate. */
export function bagTasteTotals(actor) {
  const o = {}; for (const t of TASTES) o[t] = 0;
  for (const i of actor?.items ?? []) { const q = qtyOf(i); if (q < 1) continue; const t = tasteOfItem(i); if (t) o[t] += q; }
  return o;
}
