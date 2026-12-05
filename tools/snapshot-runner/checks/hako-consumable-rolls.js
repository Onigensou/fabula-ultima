// Hako consumable rolls (Mega-Remedy / Mega-Elixir / Terrariums as 50% Rest rolls), branch feat/hako-consumable-rolls.
// Runner only (writes to the throwaway world):
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-hako-cons --code feat/hako-consumable-rolls \
//     --eval <worktree>/tools/snapshot-runner/checks/hako-consumable-rolls.js --dump results/hako-consumable-rolls.json
const NS = "fabula-ultima-companion";
const HAKO = "srAH3OHOoK0tvFih";
const KEY = "2026-12-05-hako-consumable-rolls";
const NEW = {
  "9vM7Xu5q3cj7EFQt": { name: "Mega-Remedy", price: 600 },
  "kMbhsJ2cDIFndrKy": { name: "Mega-Elixir", price: 600 },
  "k1ws4o2xY7qXkfaf": { name: "Terrarium: Blank", price: 300 },
  "TerrariumRBattle": { name: "Terrarium: Random Battle", price: 300 },
  "535RjElIC0JJRvm6": { name: "Terrarium: Gathering", price: 400 },
  "GSggw21CziniktM7": { name: "Terrarium: Healing", price: 500 },
  "TerrariumCamp001": { name: "Terrarium: Camp", price: 500 },
};
const OLD = ["ivWUbFevDoyWAgAl", "1bAmygPgkEEVuGph", "SccgW4PlHy8m6ph5"];
const ALL = [...OLD, ...Object.keys(NEW)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const origErr = console.error;
console.error = (...a) => { out.errors.push(a.map(String).join(" ").slice(0, 300)); return origErr(...a); };

for (let i = 0; i < 240 && !game.actors.get(HAKO)?.flags?.[NS]?.shopRoster; i++) await wait(250);
// boot migrations run after ready: wait for this one to be in the ledger
const inLedger = () => { try { return JSON.stringify(game.settings.get(NS, "appliedMigrations")).includes(KEY); } catch { return false; } };
for (let i = 0; i < 480 && !inLedger(); i++) await wait(250);
const hako = game.actors.get(HAKO);
const R = FUCompanion.shopRoster;
const top = () => hako.items.filter((i) => !i.system?.container);
const src = (i) => i.flags?.[NS]?.rosterSource;
const stockedOf = () => R.getState(hako)?.stocked ?? [];

// 1. migration ran and did its job
{
  const ledger = (() => { try { return JSON.stringify(game.settings.get(NS, "appliedMigrations")).includes(KEY); } catch (e) { return String(e); } })();
  const st = stockedOf();
  out.migration = { ledger, stocked: st, listings: top().map((i) => `${i.name}:${i.system.props.item_cost}x${i.system.props.item_quantity}`) };
  ok("migration: recorded in the ledger", ledger === true, ledger);
  ok("migration: roll list = 3 old + 7 new", st.length === 10 && ALL.every((id) => st.some((e) => e.id === id)), st.map((e) => e.id));
  ok("migration: new entries 50% / qty 1 / price", Object.entries(NEW).every(([id, n]) => { const e = st.find((x) => x.id === id); return e && e.chance === 50 && e.qty === 1 && e.price === n.price; }));
  ok("migration: old entries untouched", OLD.every((id) => st.find((x) => x.id === id)?.chance === 50));
  ok("migration: no fixed Terrarium listing left", !top().some((i) => /^Terrarium:/.test(i.name)), top().filter((i) => /^Terrarium:/.test(i.name)).map((i) => i.name));
  ok("migration: no orphaned Terrarium child left", !hako.items.some((i) => i.system?.container && !hako.items.get(i.system.container)));
  ok("migration: Vaccine + Full Phoenix stay", ["Vaccine", "Full Phoenix"].every((n) => top().some((i) => i.name === n)));
}

// 2. idempotent: running it again changes nothing
{
  const mod = await import(`/modules/${NS}/data-migrations/${KEY}.js`);
  const before = JSON.stringify(stockedOf());
  const n = hako.items.size;
  const res = await mod.migrate(game, () => {});
  ok("rerun: roll list unchanged", JSON.stringify(stockedOf()) === before, res);
  ok("rerun: item count unchanged", hako.items.size === n, [n, hako.items.size]);
}

// 3. Rest rolls: lock the roster (consumable restock only), force the cooldown, roll 14 times.
//    Each roll's extras are removed afterwards, as if bought out.
{
  await R.setLocked(hako, true);
  const seen = Object.fromEntries(ALL.map((id) => [id, 0]));
  const bad = [];
  const RUNS = 14;
  for (let r = 0; r < RUNS; r++) {
    await R.patchState(hako, { lastRestockAt: 0 });
    await R.onRest();
    await wait(100);
    const extras = top().filter((i) => ALL.includes(src(i)));
    for (const it of extras) {
      seen[src(it)]++;
      const want = NEW[src(it)];
      if (want && (Number(it.system.props.item_cost) !== want.price || String(it.system.props.item_quantity) !== "1" || it.flags?.[NS]?.baseQty)) bad.push(`${it.name}:${it.system.props.item_cost}x${it.system.props.item_quantity}`);
    }
    // no duplicates of one item in one roll
    const ids = extras.map(src);
    if (new Set(ids).size !== ids.length) bad.push(`duplicate in run ${r}: ${ids}`);
    const kids = hako.items.filter((c) => extras.some((e) => e.id === c.system?.container)).map((c) => c.id);
    if (kids.length) await hako.deleteEmbeddedDocuments("Item", kids);
    if (extras.length) await hako.deleteEmbeddedDocuments("Item", extras.map((e) => e.id));
  }
  out.rolls = Object.fromEntries(Object.entries(seen).map(([id, n]) => [NEW[id]?.name ?? game.items.get(id)?.name ?? id, n]));
  ok("rolls: every new item came in at least once in 14 Rests", Object.keys(NEW).every((id) => seen[id] > 0), out.rolls);
  ok("rolls: listings at the set price, 1 in stock, no refill", bad.length === 0, bad);
  const total = Object.values(seen).reduce((a, b) => a + b, 0) / RUNS;
  out.avgPerRest = total;
  ok("rolls: ~5 extras per Rest (3-7)", total >= 3 && total <= 7, total);
}

// 4. an extra already on sale is not rolled again
{
  await R.patchState(hako, { lastRestockAt: 0 });
  await R.onRest();
  const first = top().filter((i) => ALL.includes(src(i))).map(src);
  await R.patchState(hako, { lastRestockAt: 0 });
  await R.onRest();
  const ids = top().filter((i) => ALL.includes(src(i))).map(src);
  ok("on sale: kept, never doubled", first.every((id) => ids.filter((x) => x === id).length === 1), { first, after: ids });
}

out.errors = out.errors.filter((e) => !/favicon|Failed data preparation/.test(e));
out.pass = out.fails.length === 0;
return out;
