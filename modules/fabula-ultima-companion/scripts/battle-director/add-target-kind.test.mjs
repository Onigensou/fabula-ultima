// node scripts/battle-director/add-target-kind.test.mjs
import assert from "node:assert/strict";
import { addTargetKind } from "./add-target-kind.js";

const one = [{}], two = [{}, {}], roll = { total: 9 };
const CASES = [
  // what the old four-way test allowed, unchanged
  ["weapon attack", { kind: "Attack", roll, hasDamage: true, targets: one }, "attack"],
  ["attack with no damage", { kind: "Attack", roll, targets: two }, "attack"],
  ["potion on one creature", { kind: "Item", hasHealing: true, targets: one }, "item"],
  ["potion on two creatures", { kind: "Item", hasHealing: true, targets: two }, null],
  ["dance, hex, MP drain", { kind: "Skill", targets: one }, "buff"],
  ["item with no amounts", { kind: "Item", targets: one }, "buff"],
  ["offensive spell", { kind: "Skill", roll, hasDamage: true, targets: one }, "rolled"],
  ["rolled skill with no damage", { kind: "Skill", roll, targets: one }, "rolled"],
  // the fix
  ["blast with no Check", { kind: "Skill", hasDamage: true, targets: one }, "amounts"],
  ["healing with no Check", { kind: "Skill", hasHealing: true, targets: one }, "amounts"],
  ["damage and healing with no Check", { kind: "Skill", hasDamage: true, hasHealing: true, targets: two }, "amounts"],
  // still closed: no branch serves them
  ["thrown shard", { kind: "Item", hasDamage: true, targets: one }, null],
  ["rolled item", { kind: "Item", roll, hasDamage: true, targets: one }, null],
  ["objective with a Check", { kind: "Objective", roll, targets: one }, null],
];
for (const [name, ar, want] of CASES) { assert.equal(addTargetKind(ar), want, name); console.log("ok", name); }
assert.equal(addTargetKind(), "buff");
console.log(`${CASES.length} passed`);
