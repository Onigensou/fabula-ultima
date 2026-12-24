// node scripts/orbment/orbment-stones.test.mjs
import { STONE_DROP, normRank, dropChance, pickStone, decideStoneDrops, foldDrops, stoneResults, freeResults, stoneFits, rollWithStone } from "./orbment-stones-core.js";
import { rollableAugments, getAugment } from "./augment-registry.js";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const seeded = (seed) => { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

const pool = [...new Map(["weapon", "armor", "shield"].flatMap((k) => rollableAugments(k)).map((a) => [a.id, a])).values()];
ok(pool.length === 36, `pool = 36 rollable Orbments (got ${pool.length})`);

// ── drop chance ──
ok(dropChance("soldier") === STONE_DROP.soldierChance, "soldier = soldierChance");
ok(dropChance("elite") === 1 && dropChance("champion") === 1, "elite and champion always drop");
ok(dropChance("elite", 0) === 1, "rate flag never lowers an elite below a sure drop");
ok(dropChance("soldier", 100) === STONE_DROP.soldierMax && dropChance("soldier", 100) < 1, "soldier never reaches a sure drop (cap)");
ok(dropChance("soldier", 0) === 0, "rate 0 turns a soldier off");
ok(dropChance("SOLDIER", "x") === STONE_DROP.soldierChance && dropChance("weird") === STONE_DROP.soldierChance, "bad rank/rate fall back to soldier ×1");

// ── which stone ──
const tierOf = (id) => pool.find((a) => a.id === id).tier;
let rng = seeded(3), seen = { soldier: new Set(), elite: new Set(), champion: new Set() };
for (let i = 0; i < 20000; i++) for (const r of ["soldier", "elite", "champion"]) seen[r].add(tierOf(pickStone(r, pool, { rng })));
ok(!seen.soldier.has(3) && !seen.elite.has(3), "no Jackpot stone from soldiers or elites");
ok(seen.champion.has(3) && !seen.champion.has(0), "champions drop Jackpot stones, never Common");
ok(pickStone("soldier", pool, { only: ["multi"], rng }) === null, "a themed Jackpot list can't leak from a soldier");
ok(pickStone("champion", pool, { only: ["multi"], rng }) === "multi", "a champion's themed list is honoured");
rng = seeded(9);
const themed = new Set(); for (let i = 0; i < 500; i++) themed.add(pickStone("elite", pool, { only: ["resistance", "guard", "ward"], rng }));
ok([...themed].every((id) => ["resistance", "guard", "ward"].includes(id)) && themed.size === 3, "themed list: only listed stones, all reachable");

// ── battle drops ──
let d = decideStoneDrops([{ rank: "soldier" }], ["a", "b"], pool, seq(0.059, 0, 0, 0.6));
ok(d.length === 1 && d[0].actorId === "b", "soldier 0.059 < 6% drops; recipient by roll");
d = decideStoneDrops([{ rank: "soldier" }], ["a"], pool, seq(0.06));
ok(d.length === 0, "soldier 0.06 misses");
d = decideStoneDrops([{ rank: "elite" }, { rank: "champion" }], ["a"], pool, seq(0.999999));
ok(d.length === 2, "elite + champion drop even on the worst roll");
d = decideStoneDrops([{ rank: "elite", off: true }], ["a"], pool, seq(0));
ok(d.length === 0, "flag false: no stone");
d = decideStoneDrops([{ rank: "elite" }], [], pool, seq(0));
ok(d.length === 0, "no recipients: nothing");
const f = foldDrops([{ actorId: "a", id: "hunter" }, { actorId: "a", id: "hunter" }, { actorId: "b", id: "hunter" }]);
ok(f.length === 2 && f.find((x) => x.actorId === "a").qty === 2, "fold: one line per character + stone");

// soldier rate over many fights
rng = seeded(11); let n = 0; const N = 200000;
for (let i = 0; i < N; i++) n += decideStoneDrops([{ rank: "soldier" }], ["a"], pool, rng).length;
ok(Math.abs(n / N - STONE_DROP.soldierChance) < 0.003, `soldier rate ≈ ${STONE_DROP.soldierChance} (got ${(n / N).toFixed(4)})`);

// ── stone results / fit ──
const hunter = getAugment("hunter"), dual = getAugment("dual_hunter"), multi = getAugment("multi"), guard = getAugment("guard");
ok(stoneResults(hunter).length === 8, "Hunter: 8 species");
ok(stoneResults(dual).length === 28, "Dual Hunter: 28 species pairs");
ok(stoneResults(multi).length === 1 && stoneResults(multi)[0] === "multi|", "Multi: one result, no choice");
ok(freeResults(hunter, ["hunter|beast"]).length === 7, "a kept Hunter: Beast is skipped");
ok(stoneFits(hunter, "weapon") && !stoneFits(hunter, "armor"), "Hunter fits weapons only");
ok(!stoneFits(multi, "weapon", ["multi|"]), "Multi already on the item: the stone can't go on");
ok(stoneFits(multi, "weapon", []) && !stoneFits(multi, "weapon", [], 1), "two Multi stones on one item: only one fits");
ok(stoneFits(guard, "armor") && !stoneFits(guard, "shield"), "Guard is armor-only");
ok(!stoneFits(getAugment("immunity"), "weapon"), "a non-rollable Orbment has no stone");

// ── the roll ──
rng = seeded(5);
let all = true, values = new Map();
for (let i = 0; i < 4000; i++) {
  const r = rollWithStone(hunter, { taken: ["hunter|beast"], rng });
  if (!r || r.id !== "hunter" || r.param === "beast" || !hunter.vals.includes(r.value)) all = false;
  values.set(r.value, (values.get(r.value) ?? 0) + 1);
}
ok(all, "Hunter Stone: always Hunter, never the kept species, value in range");
const top = (values.get(5) ?? 0) / 4000;
ok(Math.abs(top - 0.30) < 0.03, `top value on Polished odds ≈ 30% (got ${(top * 100).toFixed(1)}%)`);
ok(rollWithStone(multi, { taken: ["multi|"] }) === null, "nothing left: null");
const dr = rollWithStone(dual, { rng: seq(0.5, 0.1) });
ok(/^[a-z]+\+[a-z]+$/.test(dr.param) && dr.param.split("+")[0] !== dr.param.split("+")[1], "Dual Hunter rolls two different species");
const plain = rollWithStone(getAugment("magical"), { rng });
ok(plain.param === null && plain.value === null && plain.stepCount === 1, "no choice, no value: plain result");

// Short rank values some sheets hold.
ok(normRank("cha") === "champion" && normRank("sol") === "soldier" && normRank("Elite") === "elite", "short ranks read");
ok(normRank("") === "soldier" && normRank(null) === "soldier" && normRank("boss") === "soldier", "unknown rank = soldier");

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
