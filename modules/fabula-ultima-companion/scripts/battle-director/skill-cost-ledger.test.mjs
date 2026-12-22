// Cost writes carry what they spent (fuCostSpend) so the host GM can ledger it.
//     node scripts/battle-director/skill-cost-ledger.test.mjs
// Before 2026-12-21 debitCost wrote MP/IP with no ledger line: Fafnir's Storm
// Gathering ("when I lose MP") never latched. HP stays off the ledger on purpose
// (a cost must not defeat its payer); FP has its own spend hook.
import assert from "node:assert/strict";
globalThis.foundry ??= { utils: {} };
globalThis.game ??= {};
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
const { debitCost, settleCostDelta, COST_SPEND_OPTION } = await import("./skill-cost.js");

const actor = (props) => {
  const a = { system: { props: { ...props } }, calls: [] };
  a.update = async (u, o) => { a.calls.push({ u, o }); for (const [k, v] of Object.entries(u)) a.system.props[k.replace("system.props.", "")] = v; };
  return a;
};

let a = actor({ current_mp: 40, max_mp: 80, current_ip: 5, max_ip: 10, current_hp: 50, max_hp: 60 });
await debitCost(a, new Map([["mp", 15], ["ip", 2], ["hp", 5]]), { label: "Psychic Dagger" });
assert.deepEqual(a.calls[0].o[COST_SPEND_OPTION], { spent: { mp: 15, ip: 2 }, label: "Psychic Dagger" }, "MP + IP stamped, HP not");

a = actor({ current_mp: 4, max_mp: 80 });
await debitCost(a, new Map([["mp", 10]]));
assert.deepEqual(a.calls[0].o[COST_SPEND_OPTION].spent, { mp: 4 }, "stamps what was actually taken (floored at 0)");

a = actor({ current_hp: 30, max_hp: 60 });
await debitCost(a, new Map([["hp", 10]]));
assert.deepEqual(a.calls[0].o, {}, "an HP-only cost carries no stamp");

a = actor({ current_mp: 40, max_mp: 80 });
await settleCostDelta(a, { mp: 5 }, { label: "Cast" });
assert.deepEqual(a.calls[0].o[COST_SPEND_OPTION].spent, { mp: 5 }, "an extra spend is stamped");
a = actor({ current_mp: 40, max_mp: 80 });
await settleCostDelta(a, { mp: -5 });
assert.deepEqual(a.calls[0].o, {}, "a refund is not a loss");
console.log("skill-cost-ledger: all passed");
