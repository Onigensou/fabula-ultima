// Player Study card rules.
//
//     node scripts/battle-director/unit-inspect/hero-rules.test.mjs

import assert from "node:assert/strict";
import { cleanName, filled, titleCase, classRows, fraction, actionKind, isAlwaysOn, passiveSource } from "./hero-rules.js";

let failed = 0;
function check(label, fn) {
  try { fn(); console.log(`PASS  ${label}`); }
  catch (e) { failed++; console.log(`FAIL  ${label}\n      ${e.message}`); }
}

check("cleanName drops only the authoring suffixes", () => {
  assert.equal(cleanName("Sneaker (Passive)"), "Sneaker");
  assert.equal(cleanName("Icarus Wing (gear skill)"), "Icarus Wing");
  assert.equal(cleanName("Bind and Summon (variant)"), "Bind and Summon");
  assert.equal(cleanName("Stubborn Scion (Shard)"), "Stubborn Scion (Shard)");
});
check("filled treats dashes and none as blank", () => {
  for (const v of ["", "-", "—", "None", null, undefined, "  "]) assert.equal(filled(v), "");
  assert.equal(filled("Self"), "Self");
});
check("titleCase", () => {
  assert.equal(titleCase("FUGITIVE EXPERIMENT"), "Fugitive Experiment");
  assert.equal(titleCase(""), "");
});
check("classRows drops deleted rows and sorts by level", () => {
  const rows = classRows({
    0: { class_name: "Chimerist", level: "5" }, 1: { class_name: "Hexer", level: 1, $deleted: true },
    2: { class_name: "Rogue", level: "10" }, 3: { class_name: "", level: 2 }, 4: null,
  });
  assert.deepEqual(rows, [{ name: "Rogue", level: 10 }, { name: "Chimerist", level: 5 }]);
  assert.deepEqual(classRows(undefined), []);
});
check("fraction", () => {
  assert.deepEqual(fraction("4/10"), { v: 4, m: 10 });
  assert.equal(fraction("Ready"), null);
  assert.equal(fraction("1/0"), null);
});
check("actionKind leaves out recipes and Zero Power", () => {
  assert.equal(actionKind({ bucket: "spell", sourceKind: "class" }), "Spell");
  assert.equal(actionKind({ bucket: "active", sourceKind: "gear" }), "Skill");
  assert.equal(actionKind({ bucket: "passive", sourceKind: "personal" }), "Passive");
  assert.equal(actionKind({ bucket: "active", sourceKind: "zero" }), null);
  assert.equal(actionKind({ bucket: "active", sourceKind: "item" }), null);
  assert.equal(actionKind({ bucket: "other", sourceKind: "class" }), null);
});
check("gear is never a debuff; something put on the unit still can be", () => {
  assert.equal(isAlwaysOn({ temporary: false, hosted: true }), true);    // Ring of Magma
  assert.equal(isAlwaysOn({ temporary: false, hosted: false }), false);  // Grave Toll
  assert.equal(isAlwaysOn({ temporary: true, hosted: true }), false);
});
check("passiveSource", () => {
  assert.equal(passiveSource(["gear", "gear"]), "gear");
  assert.equal(passiveSource(["item"]), "gear");
  assert.equal(passiveSource(["skill"]), "skill");
  assert.equal(passiveSource(["skill", "gear"]), "other");
  assert.equal(passiveSource([]), "other");
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
