/**
 * Migration: 2026-12-05-hako-consumable-rolls  (Mega items + Terrariums become Hako rolls)
 * ---------------------------------------------------------------------------
 * User 2026-12-05:
 *  - Hako can roll a Mega-Remedy and a Mega-Elixir (600 z, the price Sigrun and
 *    Commodities Shade ask), 50% each at a Rest restock, 1 in stock.
 *  - Terrariums stop being fixed listings (3 of each, refilled every Rest) and
 *    become rolls too: 50% each, 1 in stock. Players hesitated to use them, so
 *    the price is capped at 500 z (only Camp drops, 800 -> 500; nothing rises),
 *    and the limit is on how many she sells instead.
 *
 * The rule lives on her roster flag (`stocked`, shop-roster-service.js); her
 * next restock rolls it. Entries already on the list are left alone (ADD-ONLY).
 * The fixed Terrarium listings are removed here; nothing is rolled in the world
 * (slot 1 carries the fresh roll, and a slot load would keep a world-only
 * listing it cannot restore from a master).
 */

export const key = "2026-12-05-hako-consumable-rolls";
export const description = "Hako: Mega-Remedy / Mega-Elixir / the 5 Terrariums become 50% Rest rolls (1 each); fixed Terrarium listings removed; Camp 500 z.";

const M = "fabula-ultima-companion";
const HAKO = "srAH3OHOoK0tvFih";
const ADD = [
  { id: "9vM7Xu5q3cj7EFQt", price: 600, qty: 1, chance: 50 },   // Mega-Remedy
  { id: "kMbhsJ2cDIFndrKy", price: 600, qty: 1, chance: 50 },   // Mega-Elixir
  { id: "k1ws4o2xY7qXkfaf", price: 300, qty: 1, chance: 50 },   // Terrarium: Blank
  { id: "TerrariumRBattle", price: 300, qty: 1, chance: 50 },   // Terrarium: Random Battle
  { id: "535RjElIC0JJRvm6", price: 400, qty: 1, chance: 50 },   // Terrarium: Gathering
  { id: "GSggw21CziniktM7", price: 500, qty: 1, chance: 50 },   // Terrarium: Healing
  { id: "TerrariumCamp001", price: 500, qty: 1, chance: 50 },   // Terrarium: Camp (was 800)
];

const isTerrariumListing = (it) => !it.system?.container && /^Terrarium:/i.test(String(it.name ?? ""));

// V12 can list an embedded Item the server has no record of; deleting it throws
// "does not exist" on a real server (not in the snapshot runner). Skip those.
async function safeDeleteItem(actor, id) {
  if (!actor.items.get(id)) return false;
  const orig = ui?.notifications?.error?.bind(ui.notifications);
  if (ui?.notifications) ui.notifications.error = (msg, ...rest) => { if (typeof msg === "string" && msg.includes("does not exist")) return; return orig?.(msg, ...rest); };
  try { await actor.deleteEmbeddedDocuments("Item", [id]); return true; }
  catch (e) { if (!/does not exist/i.test(String(e?.message ?? e))) throw e; return false; }
  finally { if (ui?.notifications) ui.notifications.error = orig; }
}

/** A listing and everything inside it, deepest first. */
function subtreeDeepestFirst(actor, rootId) {
  const levels = [[rootId]];
  for (let at = levels[0]; at.length;) {
    at = actor.items.filter((i) => at.includes(i.system?.container)).map((i) => i.id);
    if (at.length) levels.push(at);
  }
  return levels.reverse().flat();
}

export async function migrate(game, log = () => {}) {
  const hako = game.actors.get(HAKO);
  const state = hako?.flags?.[M]?.shopRoster;
  if (!state) { log("Hako has no roster, skipped"); return { applied: false, summary: "no roster" }; }

  const gone = ADD.filter((e) => !game.items.get(e.id));
  if (gone.length) { log(`world item missing: ${gone.map((e) => e.id).join(", ")}`); return { applied: false, summary: "world item missing" }; }

  const stocked = Array.isArray(state.stocked) ? foundry.utils.deepClone(state.stocked) : [];
  const add = ADD.filter((e) => !stocked.some((s) => s?.id === e.id));
  if (add.length) await hako.update({ [`flags.${M}.shopRoster.stocked`]: [...stocked, ...add] });
  log(add.length ? `roll list + ${add.map((e) => game.items.get(e.id).name).join(", ")}` : "roll list already has them");

  const fixed = hako.items.filter(isTerrariumListing);
  let removed = 0;
  for (const it of fixed) {
    for (const id of subtreeDeepestFirst(hako, it.id)) await safeDeleteItem(hako, id);
    removed++;
  }
  log(`removed ${removed} fixed Terrarium listing(s)`);

  return { applied: true, summary: `added ${add.length} roll(s), removed ${removed} Terrarium listing(s)` };
}
