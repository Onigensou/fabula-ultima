// Run: node scripts/battle-director/ae-cleanse-rules.test.mjs
// What a debuff cleanse can take, the one rule behind selectAEsOnActor's tag path and the
// CLEANSABLE_DEBUFF_COUNT / ANY_ALLY_HAS_CLEANSABLE_DEBUFF formula vars (2026-12-05, Fairy cards).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tagSweepTakes, cleansableDebuffCount } from "./ae-cleanse-rules.js";

const NS = "fabula-ultima-companion";
const ae = (tags, flags = {}, extra = {}) => ({ system: { tags }, flags: { [NS]: flags }, ...extra });
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

t("a tagged debuff is taken; Virus (uncleansable) never is", () => {
  assert.equal(tagSweepTakes(ae(["debuff"]), ["debuff"]), true);
  assert.equal(tagSweepTakes(ae(["debuff", "virus"], { uncleansable: true }), ["debuff"]), false);
  assert.equal(tagSweepTakes(ae(["debuff", "virus"], { uncleansable: true }), [], { all: true }), false, "not even a * sweep");
});
t("persistent counters only with include_persistent", () => {
  const clock = ae(["debuff"], { lifetimeMode: "persistent_counter" });
  assert.equal(tagSweepTakes(clock, ["debuff"]), false);
  assert.equal(tagSweepTakes(clock, ["debuff"], { includePersistent: true }), true);
});
t("chargeKey identity (Burn tagged inconsistently)", () => {
  assert.equal(tagSweepTakes(ae([], { chargeKey: "burn" }), ["burn"]), true);
  assert.equal(tagSweepTakes(ae([], { chargeKey: "burn" }), ["debuff"]), false);
});
t("cleansableDebuffCount skips Virus, clocks, buffs, disabled and suppressed effects", () => {
  const actor = { effects: [
    ae(["debuff"]), ae(["debuff"], { uncleansable: true }), ae(["debuff"], { lifetimeMode: "persistent_counter" }),
    ae(["buff"]), ae(["debuff"], {}, { disabled: true }), ae(["debuff"], {}, { isSuppressed: true }), ae(["debuff"]),
  ] };
  assert.equal(cleansableDebuffCount(actor), 2);
  assert.equal(cleansableDebuffCount({ effects: [ae(["debuff", "virus"], { uncleansable: true })] }), 0, "King Gorger's Virus alone: nothing to cleanse");
  assert.equal(cleansableDebuffCount(null), 0);
});
t("selectAEsOnActor and the formula vars read this rule", () => {
  const se = readFileSync(new URL("./skill-effects.js", import.meta.url), "utf8");
  assert.match(se, /return tagSweepTakes\(eff, tags, \{ all: tagAll, includePersistent \}\);/);
  const sf = readFileSync(new URL("./skill-formulas.js", import.meta.url), "utf8");
  assert.match(sf, /case "CLEANSABLE_DEBUFF_COUNT": return cleansableDebuffCount\(actor\);/);
  assert.match(sf, /case "ANY_ALLY_HAS_CLEANSABLE_DEBUFF":/);
});
console.log(`ae-cleanse-rules: ${n} ok`);
