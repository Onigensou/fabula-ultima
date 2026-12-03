// Sushi fish (2026-12-03): 14 generic fish (tools/safe-edit/bin/_sushi-fish-2026-12-03.js).
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile sushifish --snapshot snap-sushifish
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-sushifish --port 30198 --eval <this> --dump <out>
// Proves: every fish loads as a cookable material with its rarity / price / taste / art and a valid
// fishing flag; every fish table rolls each one on its own range (the formula reaches the new rows);
// the fishing pool read (activity-fishing.js _readPools, same rules) puts each fish in its tier and
// does NOT mark it area-exclusive, because it is in Generic - Fish.
const NS = "fabula-ultima-companion";
const out = { steps: {}, fails: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const FISH = {
  "Saba": ["Common", "20", "sour"], "Sardine": ["Common", "15", "salty"], "Knifefish": ["Common", "20", "bitter"],
  "Ink Squid": ["Common", "20", "bitter"], "Rock Octopus": ["Common", "25", "salty"],
  "Hamachi": ["Uncommon", "60", "umami"], "Freast Bream": ["Uncommon", "75", "sweet"], "Honey Shrimp": ["Uncommon", "50", "sweet"],
  "Pearl Scallop": ["Uncommon", "60", "umami"], "Arctic Bonito": ["Uncommon", "50", "sour"],
  "Maguro": ["Rare", "150", "umami"], "Abalone": ["Rare", "120", "salty"], "Snow Crab": ["Rare", "110", "sweet"],
  "King Lobster": ["Legendary", "250", "sweet"],
};
const TIER = { common: 0, uncommon: 1, rare: 2, legendary: 3 };
const items = {};
for (const [n, [rar, cost, taste]] of Object.entries(FISH)) {
  const it = game.items.getName(n); items[n] = it;
  const p = it?.system?.props ?? {};
  const fd = CampSystem.FishingTuning.fishData(it?.getFlag(NS, "fish"));
  const raw = it?.getFlag(NS, "fish") ?? {};
  ok(`item ${n}`, it && it.folder?.id === "M5VOqokm97pmFqrA" && p.item_type === "material" && p.item_rarity === rar
    && p.item_cost === cost && p.ingredient_taste === taste && p.isIngredient === true && p.id === it.id && p.uuid === `Item.${it.id}`
    && /assets\.forge-vtt\.com\/.+\/Fish\//.test(it.img) && p.img === it.img && fd.shape === raw.shape && fd.size === raw.size && fd.likes === raw.likes,
    { id: it?.id, rar: p.item_rarity, cost: p.item_cost, taste: p.ingredient_taste, fish: raw, desc: p.description });
}
const tables = game.tables.filter((t) => t.results.some((r) => game.items.get(r.documentId)?.folder?.id === "M5VOqokm97pmFqrA"));
ok("two fish tables", tables.length === 2, tables.map((t) => t.name));
const generic = game.tables.get("krmgo70mxn7HYI8w");
const genericIds = new Set(generic.results.map((r) => r.documentId));
for (const t of tables) {
  const sides = Number(t.formula.match(/^1d(\d+)$/)?.[1]);
  const total = t.results.reduce((a, r) => a + r.weight, 0);
  const max = Math.max(...t.results.map((r) => r.range[1]));
  ok(`${t.name}: formula covers every row`, sides === total && sides === max, { formula: t.formula, total, max });
  for (const n of Object.keys(FISH)) {
    const row = t.results.find((r) => r.documentId === items[n]?.id);
    const hit = row ? t.getResultsForRoll(row.range[0]) : [];
    ok(`${t.name}: rolls ${n}`, row && hit.length === 1 && hit[0].id === row.id && row.text === n && row.img === items[n].img, row && { range: row.range, weight: row.weight });
  }
  // _readPools rules (activity-fishing.js): tier = rarity, weight > 0, ex = not in the generic table.
  const pools = [[], [], [], []];
  for (const r of t.results) {
    const it = game.items.get(r.documentId); if (!it || !(r.weight > 0)) continue;
    const tier = TIER[String(it.system.props.item_rarity).toLowerCase()] ?? 0;
    pools[tier].push({ name: it.name, ex: !genericIds.has(it.id) });
  }
  for (const [n, [rar]] of Object.entries(FISH)) {
    const e = pools[TIER[rar.toLowerCase()]].find((f) => f.name === n);
    ok(`${t.name}: ${n} in ${rar} pool, generic`, e && !e.ex);
  }
  out[t.name] = pools.map((p) => p.length);
  // 400 real draws: nothing breaks, new fish actually come up.
  let fresh = 0, bad = 0;
  for (let i = 0; i < 400; i++) { const d = await t.draw({ displayChat: false }); const r = d.results[0]; if (!r) bad++; else if (FISH[r.text]) fresh++; }
  ok(`${t.name}: 400 draws`, bad === 0 && fresh > 0, { fresh, bad });
}
out.pass = out.fails.length === 0;
return out;
