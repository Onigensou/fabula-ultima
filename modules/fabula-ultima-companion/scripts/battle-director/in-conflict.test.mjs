// IN_CONFLICT: 1 while a director combat exists (the Free Round, round 0, included), 0 with none. ROUND is 0 in the Free Round.
//     node scripts/battle-director/in-conflict.test.mjs
import assert from "node:assert/strict";

const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : deep), apply: () => deep, construct: () => deep });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
for (const k of ["ui", "CONFIG", "Actor", "Item", "CONST"]) globalThis[k] ??= deep;
globalThis.game = { user: { isGM: true }, users: [], combat: null, settings: { get: () => undefined }, items: [], actors: [], modules: { get: () => null } };
globalThis.canvas = { tokens: { placeables: [] } };
globalThis.FUCompanion = { api: {} };

const { evaluateFormula, buildSkillResolver } = await import("./skill-formulas.js");
const actor = { id: "A", name: "A", system: { props: {} }, items: [], effects: [], appliedEffects: [] };
const gate = (formula, round, dCombat) => {
  globalThis.__fudActiveDCombat = dCombat;
  return evaluateFormula(formula, buildSkillResolver({ actor, round }), 0);
};

const tests = [
  ["no combat: IN_CONFLICT is 0", () => assert.equal(gate("IN_CONFLICT", 0, null), 0)],
  ["combat at round 0 (Free Round): IN_CONFLICT is 1 while ROUND is 0", () => { assert.equal(gate("IN_CONFLICT", 0, { round: 0 }), 1); assert.equal(gate("ROUND", 0, { round: 0 }), 0); }],
  ["combat at round 2: IN_CONFLICT is 1", () => assert.equal(gate("IN_CONFLICT", 2, { round: 2 }), 1)],
  ["the soul_leech_mark gate `IN_CONFLICT > 0` passes in the Free Round, `ROUND > 0` did not", () => { assert.equal(gate("IN_CONFLICT > 0", 0, { round: 0 }), 1); assert.equal(gate("ROUND > 0", 0, { round: 0 }), 0); }],
];
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log("  ok", name); } catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.message); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
