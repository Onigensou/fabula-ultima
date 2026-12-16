// node modules/fabula-ultima-companion/scripts/slayer/slayer-rules.test.mjs
import * as R from "./slayer-rules.js";
let pass = 0, fail = 0;
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; if (!ok) console.log("FAIL", name, JSON.stringify(a), "!=", JSON.stringify(b)); };

eq("rows: dedupe + Random", R.namesFromRows(["Goblin, Goblin, Random", "Wolf", "<p>Goblin</p>, Bat"]), ["Goblin", "Wolf", "Bat"]);
eq("rows: counts", R.namesFromRows(["2x Wolf, 3 × Bat"]), ["Wolf", "Bat"]);
eq("rows: empty", R.namesFromRows([]), []);
eq("rows: junk", R.namesFromRows([null, "", " , "]), []);
eq("area: exists filter", R.areaCreatures({ encounterRows: ["Goblin, Ghost"], enemyRows: ["Wolf", "Goblin"], exists: (n) => n !== "Ghost" }), ["Goblin", "Wolf"]);
eq("area: none", R.areaCreatures({}), []);
eq("picks 0", R.wildlifePicks(0), 0);
eq("picks 2", R.wildlifePicks("2"), 2);
eq("picks cap", R.wildlifePicks(7), 3);
eq("picks junk", R.wildlifePicks("x"), 0);
eq("offer known", R.offerList(["A", "B"], (n) => (n === "A" ? 13 : 7)).map((x) => x.known), [true, false]);
eq("villain: pc", R.canVillainCancel({ ultima_point: 9 }), false);
eq("villain: rank no UP", R.canVillainCancel({ npc_rank: "elite", ultima_point: 0 }), false);
eq("villain: 1 UP", R.canVillainCancel({ npc_rank: "villain", ultima_point: 1 }), false);
eq("villain: 2 UP", R.canVillainCancel({ npc_rank: "villain", ultima_point: "2" }), true);
eq("villain: cost 3", R.canVillainCancel({ npc_rank: "villain", ultima_point: 2 }, 3), false);
eq("traits html", R.traitList("<p>proud, hungry</p><p>brutal</p>"), ["proud", "hungry", "brutal"]);
eq("traits empty", R.traitList(""), []);
eq("stale covers", R.staleCovers({ A: [{ id: "1", guardCoverBy: "S" }, { id: "2" }], B: [{ id: "3", guardCoverBy: "S" }], C: [{ id: "4", guardCoverBy: "X" }] }, "S", "B"), [{ actorUuid: "A", id: "1" }]);
console.log(`slayer-rules: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
