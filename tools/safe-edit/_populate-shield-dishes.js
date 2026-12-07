// Per-conflict Shield dishes (2026-12-07). Three recipe tiers; each dish leaves a
// food status: "At the start of each conflict, gain X Shield" until the next rest
// (cooking-api applyDish stamps conflictStartShield; food-conflict-start.js grants it
// raise-only at every conflict_start, same as Golem Stew).
//   • Riverbank Fish Bake  10 Shield — core Sardine + Mudfish        (Common fish)
//   • Deepreef Stew        20 Shield — core Rock Octopus + Tentacle  (fish + Fafnir Castle material)
//   • Tidewall Abalone     30 Shield — core Abalone + Keystone Ray   (Rare fish), YAMINABE ONLY
// Every core ingredient has a live source (fish tables, Fafnir material table,
// Carlbero steal) — the pre-flight checks each exists as a tagged ingredient.
// Existing content is NOT changed (user 12-07): Salty dishes, Golem Stew untouched.
//
// Idempotent — fixed document IDs, re-running overwrites in place.
// Usage: node _populate-shield-dishes.js [--dry]
const { openCollection } = require("./lib/db");
const { snapshotCollection } = require("./lib/backup");
const { assertGameClosed } = require("./lib/lock");
const { safeEdit } = require("./lib");

const DRY = process.argv.includes("--dry");
const MOD = "fabula-ultima-companion";
const GM_USER = "JQGNzKpDPHJmcUIW";
const TPL_ID = "ZoiV53VaLzeRsEps";          // _equippableItemTemplate
const DISHES_FOLDER = "UNuBsFNeuyDDZ5AZ";   // 🍲 Dishes
const CFG_ID = "oG4U8b6if8enaswT";          // _Cooking Config
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/Food/";

const effectBullet = (n) => `<ul><li><p>At the start of each conflict, gain <strong>${n} Shield</strong>. Does not stack with a larger Shield. Lasts until the next rest.</p></li></ul>`;

const DISHES = [
  { id: "ShD1shRiverBake0", ae: "ShAERiverBake000", name: "Riverbank Fish Bake", shield: 10,
    img: ICON + "Genshin/Item_Fish_With_Cream_Sauce.webp",
    core: [{ name: "Sardine" }, { name: "Mudfish" }],
    lore: "Whatever came out of the river that morning, baked in one pan. Plain, filling, and it stays with you." },
  { id: "ShD1shDeepreef00", ae: "ShAEDeepreef0000", name: "Deepreef Stew", shield: 20,
    img: ICON + "Wuthering%20Wave/Item_Wine-Brewed_Octopus_Clam.webp",
    core: [{ name: "Rock Octopus" }, { name: "Tentacle" }],
    lore: "Two kinds of tentacle stewed until they stop fighting the spoon. Chewy, salty, and it makes you hard to knock over." },
  { id: "ShD1shTidewall00", ae: "ShAETidewall0000", name: "Tidewall Abalone", shield: 30,
    img: ICON + "Genshin/Item_Vegetarian_Abalone.webp",
    core: [{ name: "Abalone" }, { name: "Keystone Ray" }],
    yaminabeOnly: true,
    lore: "Nobody would cook this on purpose. Only a dark pot, ladled blind, ever turns these two into something this good." },
];

// --------------------------------------------------------------------------
const clone = (o) => JSON.parse(JSON.stringify(o));
const _created = new Map();
function stats(id) {
  const now = Date.now();
  return {
    compendiumSource: null, duplicateSource: null,
    coreVersion: "12.343", systemId: "custom-system-builder", systemVersion: "4.8.5",
    createdTime: _created.get(id) ?? now, modifiedTime: now, lastModifiedBy: GM_USER,
  };
}

function makeDish(d, tpl) {
  return {
    _id: d.id, name: d.name, type: "equippableItem", img: d.img, folder: DISHES_FOLDER,
    effects: [d.ae], sort: 0,
    ownership: { default: 0, [GM_USER]: 3 },
    flags: { "custom-system-builder": { version: "4.8.5" },
      [MOD]: { cookingDish: { family: "recipe", tier: 0, instant: {}, conflictStart: { shield: d.shield } } } },
    system: {
      template: TPL_ID,
      templateSystemUniqueVersion: tpl.system.templateSystemUniqueVersion,
      hidden: clone(tpl.system.hidden), body: clone(tpl.system.body),
      header: clone(tpl.system.header), display: clone(tpl.system.display),
      modifiers: [], unique: false, uniqueId: d.id,
      props: {
        name: d.name, isEquipped: false, isMartial: false, isModule: false, isUnique: false,
        isKey: false, isSet: false, set_name: "", isRelatedItem: false, isIngredient: false,
        optional_params: {}, active_effect_config_table: {}, effect_table: {},
        item_type: "consumable", item_rarity: "Common", item_cost: "0", item_quantity: "1", ip_cost: "0",
        ingredient_taste: "", ingredient_taste2: "", recipe_kind: "", recipe_dish_uuid: "",
        description: effectBullet(d.shield), flavor_text: `<p><em>${d.lore}</em></p>`,
        id: d.id, uuid: `Item.${d.id}`, img: d.img,
      },
    },
    _stats: stats(d.id),
  };
}

// The food status the eaters get: applyDish copies this AE's description and
// changes (none: the Shield rides as a flag, never an AE change).
function makeAe(d) {
  return {
    _id: d.ae, name: d.name, img: d.img, description: effectBullet(d.shield), type: "base",
    system: { tags: ["food"] },
    changes: [], disabled: false,
    duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
    origin: null, tint: "#ffffff", transfer: false, statuses: [],
    flags: { "custom-system-builder": { originalParentId: d.id, originalId: d.ae, originalUuid: `Item.${d.id}.ActiveEffect.${d.ae}`, isFromTemplate: false } },
    sort: 0, _stats: stats(d.ae),
  };
}

// --------------------------------------------------------------------------
(async () => {
  assertGameClosed();
  if (!DRY) snapshotCollection("items"); // BEFORE opening — our handle holds the LOCK
  const problems = [];
  for (const d of DISHES) for (const id of [d.id, d.ae]) if (id.length !== 16) problems.push(`id ${id} is ${id.length} chars, must be 16`);

  const idb = await openCollection("items");
  const tpl = await idb.get(`!items!${TPL_ID}`).catch(() => null);
  const cfgDoc = await idb.get(`!items!${CFG_ID}`).catch(() => null);
  if (!tpl?.system?.body) problems.push("template missing body");
  const worldItems = [];
  for await (const [key, val] of idb.iterator({ gte: "!items", lt: "!items~" })) {
    if (val?._id && val?._stats?.createdTime) _created.set(val._id, val._stats.createdTime);
    if (key.startsWith("!items!")) worldItems.push(val);
  }
  await idb.close();

  const mine = new Set(DISHES.map((d) => d.id));
  for (const d of DISHES) {
    const dup = worldItems.filter((i) => i.name === d.name && !mine.has(i._id));
    if (dup.length) problems.push(`name "${d.name}" collides with existing item(s): ${dup.map((x) => x._id).join(", ")}`);
    for (const c of d.core) {
      if (!worldItems.some((i) => i.name === c.name && i.system?.props?.isIngredient === true && i.system?.props?.ingredient_taste))
        problems.push(`${d.name}: core ingredient "${c.name}" not found as a tagged ingredient`);
    }
  }
  const priorRecipes = cfgDoc?.flags?.[MOD]?.cookingConfig?.recipes ?? [];
  if (!priorRecipes.length) problems.push("_Cooking Config has no recipes — refusing to write");
  for (const d of DISHES) {
    const key = d.core.map((c) => c.name).sort().join("|");
    const clash = priorRecipes.find((r) => r.dishId !== d.id && (r.core ?? []).map((c) => c.name).sort().join("|") === key);
    if (clash) problems.push(`${d.name}: identical core to existing recipe ${clash.name}`);
  }
  if (problems.length) throw new Error("Pre-flight failed:\n  " + problems.join("\n  "));

  const batch = [];
  for (const d of DISHES) {
    batch.push({ type: "put", key: `!items!${d.id}`, value: makeDish(d, tpl) });
    batch.push({ type: "put", key: `!items.effects!${d.id}.${d.ae}`, value: makeAe(d) });
  }
  const RECIPES = DISHES.map((d) => ({ name: d.name, dishId: d.id, core: d.core, ...(d.yaminabeOnly ? { yaminabeOnly: true } : {}) }));
  const ids = new Set(RECIPES.map((r) => r.dishId));
  const merged = [...priorRecipes.filter((p) => !ids.has(p.dishId)), ...RECIPES];

  console.log(`${DRY ? "[DRY] " : ""}items: ${DISHES.length} dishes (+${DISHES.length} AEs)`);
  for (const d of DISHES) console.log(`   ${d.name}: ${d.shield} Shield per conflict, core ${d.core.map((c) => c.name).join(" + ")}${d.yaminabeOnly ? " (Yaminabe only)" : ""}`);
  console.log(`   recipes: ${priorRecipes.length} → ${merged.length}`);
  if (DRY) return;

  const w = await openCollection("items"); await w.batch(batch); await w.close();
  console.log(`wrote ${batch.length} item keys`);
  await safeEdit({ uuid: `Item.${CFG_ID}`, patch: { [`flags.${MOD}.cookingConfig.recipes`]: merged }, note: `cooking: register ${RECIPES.length} per-conflict Shield dish recipes` });

  // ── verify ──
  const v = await openCollection("items");
  let ok = 0;
  for (const d of DISHES) {
    const doc = await v.get(`!items!${d.id}`).catch(() => null);
    const ae = await v.get(`!items.effects!${d.id}.${d.ae}`).catch(() => null);
    if (doc && ae && doc.flags?.[MOD]?.cookingDish?.conflictStart?.shield === d.shield) ok++;
  }
  const cc = (await v.get(`!items!${CFG_ID}`))?.flags?.[MOD]?.cookingConfig ?? {};
  await v.close();
  const reg = (cc.recipes ?? []).filter((r) => ids.has(r.dishId));
  console.log(`verify dishes:  ${ok}/${DISHES.length}`);
  console.log(`verify recipes: ${(cc.recipes ?? []).length}; new: ${reg.map((r) => r.name + (r.yaminabeOnly ? " [yami]" : "")).join(", ")}; matrix ${Object.keys(cc.matrix ?? {}).length === 5 ? "OK" : "!! DAMAGED !!"}; goop/mystery ${cc.goopDishId && cc.mysteryDishId ? "OK" : "!! MISSING !!"}; dark/spoiled ${Object.keys(cc.darkDishIds ?? {}).length}/${Object.keys(cc.spoiledDishIds ?? {}).length}`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
