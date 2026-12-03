// Sushi fish (user-approved 2026-12-03): 14 GENERIC fish themed on a sushi
// counter, so players meet ingredients they recognise among the fantasy fish.
// Names, tiers, prices and icons approved on the review page
// https://claude.ai/artifact/4Eq256njY2hSsb56gRd6fL. Taste call left to Claude:
// Ink Squid = bitter (squid ink), which evens out the sweet-heavy lineup.
//
//   items  : 14 fish in the Fish folder, cloned from Moonfish (same template
//            body), each with the fishing v2 flag { shape, size, likes }.
//   tables : one row per fish appended to EVERY fish table, because dungeon
//            tables are full copies of the generic list, not overlays:
//            Generic - Fish (the fallback for every scene without its own
//            table) and Valley of the Dragon - Fish. Weight 1 like the other
//            generic rows; the formula follows the new weight total.
//
// Generic fish are in Generic - Fish, so the fishing code never marks them as
// area-exclusive (activity-fishing.js _resolveFishPools).
//
// Run from tools/safe-edit:  node bin/_sushi-fish-2026-12-03.js items|tables [--apply]
// Idempotent: fixed ids, existing docs are updated in place.
const { getByKey, openCollection } = require("../lib/db");
const { run } = require("./_fafnir-util");

const MOD = "fabula-ultima-companion";
const FISH_FOLDER = "M5VOqokm97pmFqrA";
const DONOR = "Moonfish";
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Fish/";
const TABLES = ["krmgo70mxn7HYI8w" /* Generic - Fish */, "pEHm2gU70pTHQM6v" /* Valley of the Dragon - Fish */];

// [code, name, rarity, zenit, taste, icon file, shape, size, likes, description]
const FISH = [
  ["Saba",      "Saba",          "Common",    20,  "sour",   "70px-Wahoo_icon1.png",          "std",   0.95, "umami",
    "A striped, oily fish that spoils quickly. Cooks cure it in salt and vinegar to make it keep."],
  ["Sardine",   "Sardine",       "Common",    15,  "salty",  "70px-Saber_sardine_icon1.png",  "std",   0.8,  "sweet",
    "A small silver fish that swims in huge shoals. Cheap, plentiful, and best salted."],
  ["Knife",     "Knifefish",     "Common",    20,  "bitter", "70px-Ogre_barracuda_icon1.png", "long",  1.0,  "salty",
    "A long, thin silver fish shaped like a blade. Grilled whole, its insides taste pleasantly bitter."],
  ["InkSquid",  "Ink Squid",     "Common",    20,  "bitter", "70px-Giant_squid_icon1.png",    "long",  0.9,  "sour",
    "Sprays a cloud of black ink when caught. The flesh is mild; the ink is bitter and stains everything."],
  ["RockOcto",  "Rock Octopus",  "Common",    25,  "salty",  "70px-Gigant_octopus_icon1.png", "round", 1.0,  "bitter",
    "Hides among the rocks and grips anything that comes close. Chewy, with a clean taste of the sea."],
  ["Hamachi",   "Hamachi",       "Uncommon",  60,  "umami",  "70px-Haraldr_haddock_icon1.png","std",   1.05, "sour",
    "A fast fish with a yellow stripe down its side. Fatty and rich, and a favourite served raw."],
  ["FrBream",   "Freast Bream",  "Uncommon",  75,  "sweet",  "70px-Bianaq_bream_icon1.png",   "std",   1.0,  "sweet",
    "A bright red bream served at feasts and celebrations. The white flesh is mild and sweet."],
  ["HoneyShr",  "Honey Shrimp",  "Uncommon",  50,  "sweet",  "70px-Finger_shrimp_icon1.png",  "round", 0.8,  "bitter",
    "A small red shrimp with soft, sticky-sweet flesh. Best eaten raw, straight out of the shell."],
  ["PearlSca",  "Pearl Scallop", "Uncommon",  60,  "umami",  "70px-Shall_shell_icon1.png",    "round", 0.85, "salty",
    "A fan-shaped shellfish with a smooth, pearly shell. The meat inside is soft and savoury."],
  ["ArcBonito", "Arctic Bonito", "Uncommon",  50,  "sour",   "Arcticbonito.webp",             "std",   1.0,  "umami",
    "A striped fish from cold currents. Cooks sear it over a straw fire and serve it with sour citrus."],
  ["Maguro",    "Maguro",        "Rare",      150, "umami",  "Tuna.webp",                     "std",   1.15, "umami",
    "A huge, powerful fish with deep red flesh. The fattiest cut fetches the highest price at any market."],
  ["Abalone",   "Abalone",       "Rare",      120, "salty",  "70px-Rothlyt_oyster_icon1.png", "round", 0.9,  "sour",
    "An ear-shaped shellfish that clings hard to the rocks. Firm, briny, and expensive."],
  ["SnowCrab",  "Snow Crab",     "Rare",      110, "sweet",  "70px-Coerthan_crab_icon1.png",  "round", 1.0,  "salty",
    "A long-legged crab from icy water. The leg meat is sweet and comes away in long strips."],
  ["KingLobst", "King Lobster",  "Legendary", 250, "sweet",  "70px-Rock_lobster_icon1.png",   "long",  1.15, "umami",
    "A huge spiny lobster, served whole at weddings and great feasts. Landing one is a celebration on its own."],
];

const itemId = (code) => ("Sushi" + code).padEnd(16, "0");
const rowId = (t, code) => (`Sf${t === TABLES[0] ? "G" : "V"}` + code).padEnd(16, "0");

async function allItems() {
  const db = await openCollection("items"); const out = [];
  for await (const [k, v] of db.iterator()) if (/^!items![^.]+$/.test(k)) out.push(typeof v === "string" ? JSON.parse(v) : v);
  await db.close(); return out;
}

const which = process.argv[2];
if (which === "items") {
  run(async ({ changes }) => {
    const items = await allItems();
    const donor = items.find(i => i.name === DONOR && i.folder === FISH_FOLDER);
    if (!donor) throw new Error(`donor fish ${DONOR} missing`);
    for (const [code, name, rarity, cost, taste, icon, shape, size, likes, text] of FISH) {
      const id = itemId(code);
      const k = `!items!${id}`;
      const existing = await getByKey("items", k);
      const clash = items.find(i => i.name === name && i._id !== id);
      if (clash) throw new Error(`an item named ${name} already exists (${clash._id})`);
      const d = JSON.parse(JSON.stringify(existing ?? donor));
      if (!existing) {
        d._id = id; d.sort = 0; d.effects = [];
        if (d._stats) { d._stats.createdTime = null; d._stats.modifiedTime = null; d._stats.duplicateSource = null; d._stats.compendiumSource = null; }
      }
      const img = ICON + icon;
      d.name = name; d.img = img; d.folder = FISH_FOLDER;
      d.system.uniqueId = id;
      const p = d.system.props;
      Object.assign(p, {
        name, img, id, uuid: `Item.${id}`,
        item_type: "material", item_rarity: rarity, item_cost: String(cost), item_quantity: "1",
        isIngredient: true, ingredient_taste: taste, description: text,
      });
      if ("ingredient_taste2" in p) p.ingredient_taste2 = "";
      d.flags = { ...(d.flags ?? {}), [MOD]: { ...((d.flags ?? {})[MOD] ?? {}), fish: { shape, size, likes } } };
      const blob = JSON.stringify(d);
      if (blob.includes(donor._id) || blob.includes(DONOR)) throw new Error(`donor id/name survives in ${name}`);
      changes.push([k, d, `${existing ? "update" : "CREATE"} ${name}: ${rarity} ${cost}z ${taste}, ${shape} ${size}, likes ${likes}`]);
    }
  }, "Sushi fish — 14 generic fish items", "items");
} else if (which === "tables") {
  run(async ({ changes }) => {
    const items = await allItems();
    for (const [code, name] of FISH) {
      if (!items.some(i => i._id === itemId(code) && i.name === name)) throw new Error(`run "items --apply" first: ${name} missing`);
    }
    const db = await openCollection("tables"); const rows = {};
    for await (const [k, v] of db.iterator()) {
      const m = k.match(/^!tables\.results!([^.]+)\./);
      if (m) (rows[m[1]] ??= []).push(typeof v === "string" ? JSON.parse(v) : v);
    }
    await db.close();
    for (const tid of TABLES) {
      const table = await getByKey("tables", `!tables!${tid}`);
      if (!table) throw new Error(`fish table ${tid} missing`);
      const have = rows[tid] ?? [];
      const proto = have.find(r => r.type === "document" && r.documentCollection === "Item");
      if (!proto) throw new Error(`no item row to copy in ${table.name}`);
      let top = Math.max(0, ...have.map(r => r.range?.[1] ?? 0));
      const ids = [...table.results];
      for (const [code, name, , , , icon] of FISH) {
        const rid = rowId(tid, code);
        const prior = have.find(r => r._id === rid);
        if (!prior && have.some(r => r.documentId === itemId(code))) throw new Error(`${table.name} already rolls ${name} under another row`);
        const r = JSON.parse(JSON.stringify(prior ?? proto));
        r._id = rid; r.type = "document"; r.documentCollection = "Item"; r.documentId = itemId(code);
        r.text = name; r.img = ICON + icon; r.weight = 1; r.drawn = false; r.flags = {};
        if (!prior) { top += 1; r.range = [top, top]; }
        if (!ids.includes(rid)) ids.push(rid);
        changes.push([`!tables.results!${tid}.${rid}`, r, `${table.name}: ${prior ? "update" : "add"} ${name} [${r.range}]`]);
      }
      const t = JSON.parse(JSON.stringify(table));
      t.results = ids;
      const total = (rows[tid] ?? []).filter(r => !FISH.some(([c]) => rowId(tid, c) === r._id)).reduce((a, r) => a + (Number(r.weight) || 0), 0) + FISH.length;
      t.formula = `1d${total}`;
      changes.push([`!tables!${tid}`, t, `${table.name}: ${ids.length} rows, formula ${table.formula} -> ${t.formula}`]);
    }
  }, "Sushi fish — rows in every fish table", "tables");
} else {
  console.log("usage: node bin/_sushi-fish-2026-12-03.js items|tables [--apply]");
}
