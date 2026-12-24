// scripts/orbment/orbment-stone-items.js
//
// ORBMENT STONES as inventory items. A stone is a "material" item in a
// character's OWN inventory (Materials section of the Party Menu), built from
// code like a Fabula Arcana card: no world master item, nothing to seed.
//   item: CSB "_Item Template", item_type "material", flags.<mod>.orbStone = { id }
//   one row per stone kind, stacked in item_quantity.
// Stones in the Party Bag don't count at the Alchemist: like gear, a character
// attunes with what they carry. Trades can leave a second row of one kind; the
// count adds rows up, and the next grant folds them back into one.
//
// Writes (grant / take) run on the GM: the drop roll and the attune are GM-side.

import { BASE_PROPS } from "../fabula-arcana/fa-collection.js";
import { getAugment } from "./augment-registry.js";
import { STONE_FLAG } from "./orbment-stones-core.js";

const MODULE_ID = "fabula-ultima-companion";
const GEAR_TEMPLATE = "ZoiV53VaLzeRsEps";
const TAG = "[Orbment][Stones]";
const ASSET = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
// Placeholder icons: the Orbment category orbs. Real stone gems are owed.
export const STONE_ICON = { offensive: `${ASSET}Item%20Icon/rorb.png`, defensive: `${ASSET}Item%20Icon/borb.png`, enhancement: `${ASSET}Item%20Icon/yorb.png` };
const RARITY = ["Common", "Uncommon", "Rare", "Legendary"];

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const stoneIdOf = (item) => item?.flags?.[MODULE_ID]?.[STONE_FLAG]?.id ?? null;
export const isStoneItem = (item) => !!stoneIdOf(item);
export const stoneName = (id) => `${getAugment(id)?.label ?? id} Stone`;
export const stoneIcon = (id) => STONE_ICON[getAugment(id)?.category] ?? STONE_ICON.enhancement;

// "Choose a Species" → "species", "Choose a status to inflict" → "status".
function choiceNoun(def) {
  return String(def?.param?.prompt ?? "").replace(/^choose\s+(an?|two)?\s*/i, "").replace(/\s+to\s+\w+$/i, "").trim().toLowerCase();
}

/** The item description (house style: effect bullets only, no lore). */
export function stoneDescription(id) {
  const def = getAugment(id);
  const lines = [`Attunes one socket with ${esc(def?.label ?? id)} at the Alchemist.`];
  const noun = def?.param ? choiceNoun(def) : "";
  const hasVal = Array.isArray(def?.vals) && def.vals.length > 1;
  if (noun && hasVal) lines.push(`${cap(noun)} and strength are random.`);
  else if (noun) lines.push(`${cap(noun)} is random.`);
  else if (hasVal) lines.push("Strength is random.");
  return `<ul>${lines.map((l) => `<li><p>${l}</p></li>`).join("")}</ul>`;
}

export function stoneItemData(id, qty = 1) {
  const def = getAugment(id);
  if (!def) throw new Error(`${TAG} unknown Orbment ${id}`);
  const name = stoneName(id), img = stoneIcon(id);
  return {
    name, type: "equippableItem", img,
    system: { template: GEAR_TEMPLATE, props: {
      ...BASE_PROPS, name, img, description: stoneDescription(id), item_type: "material", isUnique: false,
      item_rarity: RARITY[def.tier] ?? "Common", item_cost: "0", item_quantity: String(Math.max(1, Math.floor(num(qty, 1)))),
    } },
    flags: { [MODULE_ID]: { [STONE_FLAG]: { id } } },
  };
}

/** A character's own stone rows (inventory items, not sub-items). */
function stoneRows(actor) {
  return (actor?.items?.contents ?? []).filter((it) => {
    if (!isStoneItem(it) || String(it.system?.template ?? "") !== GEAR_TEMPLATE) return false;
    const holder = String(it.system?.container ?? "");
    return !(holder && holder !== "-" && actor.items.get(holder));
  });
}

/** { <orbment id>: count } of the stones this character carries. */
export function stonesOf(actor) {
  const out = {};
  for (const it of stoneRows(actor)) {
    const id = stoneIdOf(it);
    out[id] = (out[id] ?? 0) + Math.max(0, num(it.system?.props?.item_quantity, 1));
  }
  for (const k of Object.keys(out)) if (out[k] <= 0) delete out[k];
  return out;
}

/** GM: give `qty` stones of `id`. Folds every row of that kind into one. Returns the row's uuid. */
export async function grantStones(actor, id, qty = 1) {
  if (!actor || !getAugment(id)) return { ok: false, reason: "bad_stone" };
  const n = Math.max(1, Math.floor(num(qty, 1)));
  const rows = stoneRows(actor).filter((it) => stoneIdOf(it) === id);
  if (!rows.length) {
    const [doc] = (await actor.createEmbeddedDocuments("Item", [stoneItemData(id, n)])) ?? [];
    return { ok: true, uuid: doc?.uuid ?? null, total: n };
  }
  const total = rows.reduce((t, it) => t + Math.max(0, num(it.system?.props?.item_quantity, 1)), 0) + n;
  const [keep, ...extra] = rows;
  await keep.update({ "system.props.item_quantity": String(total) });
  if (extra.length) await actor.deleteEmbeddedDocuments("Item", extra.map((it) => it.id));
  return { ok: true, uuid: keep.uuid, total };
}

/**
 * GM: use up stones, `{ <id>: n }`. All or nothing: checks every count first.
 * A row that reaches 0 is deleted.
 */
export async function takeStones(actor, counts) {
  const want = Object.entries(counts ?? {}).filter(([, n]) => n > 0);
  const have = stonesOf(actor);
  for (const [id, n] of want) if ((have[id] ?? 0) < n) return { ok: false, reason: "not_enough_stones", id, need: n, have: have[id] ?? 0 };
  const updates = [], deletes = [];
  for (const [id, n] of want) {
    let left = n;
    for (const it of stoneRows(actor).filter((r) => stoneIdOf(r) === id)) {
      if (left <= 0) break;
      const q = Math.max(0, num(it.system?.props?.item_quantity, 1));
      const use = Math.min(q, left);
      left -= use;
      if (q - use <= 0) deletes.push(it.id); else updates.push({ _id: it.id, "system.props.item_quantity": String(q - use) });
    }
  }
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
  if (deletes.length) await actor.deleteEmbeddedDocuments("Item", deletes);
  return { ok: true };
}
