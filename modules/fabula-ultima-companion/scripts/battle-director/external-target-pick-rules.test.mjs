// node scripts/battle-director/external-target-pick-rules.test.mjs
import assert from "node:assert/strict";
import { categoryOfSkillTarget, buildPickRow, effectNameOfTitle } from "./external-target-pick-rules.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

t("categoryOfSkillTarget maps the Opportunity target texts", () => {
  assert.equal(categoryOfSkillTarget("One Enemy"), "enemy");
  assert.equal(categoryOfSkillTarget("Up to two enemies"), "enemy");
  assert.equal(categoryOfSkillTarget("One Ally"), "ally");
  assert.equal(categoryOfSkillTarget("all allies"), "ally");
  assert.equal(categoryOfSkillTarget("One Creature"), "creature");
  assert.equal(categoryOfSkillTarget(""), "creature");
  assert.equal(categoryOfSkillTarget(null), "creature");
  // "all" is not "ally"
  assert.equal(categoryOfSkillTarget("all creatures"), "creature");
});

t("buildPickRow: one combat pick, Confirm pass, source excluded unless asked", () => {
  const r = buildPickRow({ category: "enemy" });
  assert.deepEqual(r, { candidate_source: "combat", category: "enemy", mode: "exact", count: 1, exclude_self: true, auto_target: "confirm", exclude_defeated: true });
  const a = buildPickRow({ category: "ally", includeSource: true });
  assert.equal(a.exclude_self, false);
  assert.equal(a.category, "ally");
  assert.ok(!("exclude_defeated" in a));
  assert.equal(buildPickRow({ category: "creature" }).category, "creature");
});

t("buildPickRow: no source token → absolute sides", () => {
  assert.equal(buildPickRow({ category: "enemy", hasReactorToken: false }).category, "hostile");
  assert.equal(buildPickRow({ category: "ally", hasReactorToken: false }).category, "party");
  assert.equal(buildPickRow({ category: "creature", hasReactorToken: false }).category, "creature");
  assert.equal(buildPickRow({ category: "enemy", hasReactorToken: false }).exclude_defeated, true);
});

t("effectNameOfTitle", () => {
  assert.equal(effectNameOfTitle("Affliction — Choose Target"), "Affliction");
  assert.equal(effectNameOfTitle("Lost Item — Choose Actor"), "Lost Item");
  assert.equal(effectNameOfTitle("Misfortune - Choose Enemy"), "Misfortune");
  assert.equal(effectNameOfTitle("Choose Target"), "Choose Target");
  assert.equal(effectNameOfTitle(""), null);
  assert.equal(effectNameOfTitle(null), null);
});

console.log(`\n${n} checks passed`);
