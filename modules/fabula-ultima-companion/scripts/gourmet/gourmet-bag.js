/**
 * Gourmet — bag ingredients and the shared look (taste icons + colours).
 * Bag items go INTO the Pantry, one way (decision 1). The item's taste is its own `ingredient_taste`, or the
 * same-named world material's (the same fallback cooking-api.js describeItem uses).
 */
import { TASTES } from "./gourmet-rules.js";

const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/Food/Ingredient/";
/** One ingredient picture per taste (the world materials Turnip, Cheese, Cucumber, Cabbage, Bean Paste). */
export const TASTE_ICON = Object.freeze({
  bitter: `${FORGE}turnip_gph.webp`, salty: `${FORGE}cheese_gph.webp`, sour: `${FORGE}cucumber_gph.webp`,
  sweet: `${FORGE}cabbage_gph.webp`, umami: `${FORGE}bean-paste_gph.webp`,
});
export const TASTE_COLOR = Object.freeze({ bitter: "#5d8a3a", salty: "#3f78b5", sour: "#c9a21c", sweet: "#d2638c", umami: "#b0602c", pick: "#9a8f7c" });

const qtyOf = (item) => Math.max(0, parseInt(item?.system?.props?.item_quantity) || 0);

function propsOf(item) {
  let p = item?.system?.props ?? {};
  if (!p.isIngredient) {
    const world = game.items?.find?.((i) => i.name === item?.name && i.system?.props?.item_type === "material");
    if (world?.system?.props?.isIngredient) p = world.system.props;
  }
  return p;
}

/** The taste a bag item gives the Pantry, or null (not an ingredient / no taste). The first taste counts. */
export function tasteOfItem(item) {
  const p = propsOf(item);
  if (!p?.isIngredient) return null;
  const t = String(p.ingredient_taste ?? "").trim().toLowerCase();
  return TASTES.includes(t) ? t : null;
}

/** The actor's bag ingredients that can go into the Pantry: [{ id, uuid, name, img, taste, qty }]. */
export function bagIngredients(actor) {
  const out = [];
  for (const i of actor?.items ?? []) {
    const qty = qtyOf(i);
    if (qty < 1) continue;
    const taste = tasteOfItem(i);
    if (taste) out.push({ id: i.id, uuid: i.uuid, name: i.name, img: i.img, taste, qty });
  }
  return out.sort((a, b) => TASTES.indexOf(a.taste) - TASTES.indexOf(b.taste) || a.name.localeCompare(b.name));
}

/** Remove up to n of the item from the bag (GM side). Returns how many were taken. */
export async function takeFromBag(actor, item, n) {
  if (!item || item.parent?.id !== actor?.id) return 0;
  const have = qtyOf(item);
  const took = Math.min(have, Math.max(0, Math.floor(n)));
  if (took < 1) return 0;
  if (have - took > 0) await item.update({ "system.props.item_quantity": String(have - took) });
  else await item.delete();
  return took;
}
