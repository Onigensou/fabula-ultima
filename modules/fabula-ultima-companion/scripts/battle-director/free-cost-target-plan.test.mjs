// node scripts/battle-director/free-cost-target-plan.test.mjs
// A free_of_cost cast (Bimagus) is never limited by the caster's own MP, only by its grant's budget.
import assert from "node:assert/strict";
globalThis.Hooks ??= { once() {}, on() {}, off() {}, callAll() {} };
globalThis.game ??= { actors: { get: () => null }, settings: { get: () => null }, scenes: [], user: { isGM: true } };
globalThis.CONFIG ??= { statusEffects: [] };
globalThis.foundry ??= { utils: { getProperty: (o, p) => String(p).split(".").reduce((a, k) => a?.[k], o) } };
const { resolveTargetPlan } = await import("./target-survey.js");
const actor = { id: "a", name: "Hina", uuid: "Actor.a", system: { props: { current_mp: 15, max_mp: 100 } }, effects: [], appliedEffects: [], items: [], flags: {} };
const skill = { name: "Heal", system: { props: { cost: "10 x T MP", skill_type: "Spell", skill_target: "Up to three creatures" } } };
const count = (o = {}) => resolveTargetPlan({ actor, skill, skillTargetText: "Up to three creatures", eligibleCount: 4, ...o }).count;
assert.equal(count(), 1, "a normal cast fits 15 MP");
assert.equal(count({ freeOfCost: true, maxMpCost: 60 }), 3, "a free cast is not limited by MP");
assert.equal(count({ freeOfCost: true, maxMpCost: 20 }), 2, "the grant's budget still applies");
assert.equal(count({ maxMpCost: 60 }), 1, "a budget alone (Acceleration) still pays MP");
console.log("free-cost-target-plan: ok");
