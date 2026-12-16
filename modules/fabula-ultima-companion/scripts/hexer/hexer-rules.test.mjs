// node modules/fabula-ultima-companion/scripts/hexer/hexer-rules.test.mjs
import assert from "node:assert/strict";
import { hexBurstPlan, isDetMark, isRecoverableStatus, detHoldFor, detChoices, isLiveBattleState } from "./hexer-rules.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", name); };

t("burst: indices per unique target, caster = c", () => {
  const p = hexBurstPlan([{ tokenUuid: "A", el: "d" }, { tokenUuid: "B", el: "p" }, { tokenUuid: "A", el: "p" }, { tokenUuid: "ME", el: "d" }],
    { casterTokenUuid: "ME", mp: 20, amount: 10 });
  assert.equal(p.variant, "hx_hexburst:h0d1p0pcd:mp20:a10");
  assert.deepEqual(p.targetTokenUuids, ["A", "B"]);
});
t("burst: empty", () => {
  assert.equal(hexBurstPlan([], {}).variant, "hx_hexburst");
});
const mark = { id: "m", name: "Deteriorate", statuses: ["fud-deteriorate"], system: { tags: [] } };
const weak = { id: "w", name: "Weak", statuses: ["x"], system: { tags: ["debuff"] } };
const slow = { id: "s", name: "Slow", statuses: ["y"], system: { tags: ["debuff", "slow"] } };
const buff = { id: "b", name: "Haste", system: { tags: ["buff"] } };
t("mark + status tests", () => {
  assert.ok(isDetMark(mark));
  assert.ok(isDetMark({ name: "Deteriorate", flags: { "fabula-ultima-companion": { retainOnRecovery: true } } }));
  assert.ok(!isDetMark(weak));
  assert.ok(isRecoverableStatus(weak));
  assert.ok(!isRecoverableStatus(buff));
  assert.ok(!isRecoverableStatus(mark));
});
t("hold: marked creature recovering from a debuff", () => {
  assert.equal(detHoldFor({ effects: [mark, weak, slow], deletingIds: ["w", "s"], eff: weak }), mark);
});
t("no hold: unmarked / buff / mark in the batch / fallen", () => {
  assert.equal(detHoldFor({ effects: [weak], deletingIds: ["w"], eff: weak }), null);
  assert.equal(detHoldFor({ effects: [mark, buff], deletingIds: ["b"], eff: buff }), null);
  assert.equal(detHoldFor({ effects: [mark, weak], deletingIds: ["w", "m"], eff: weak }), null);
  assert.equal(detHoldFor({ effects: [mark, weak], deletingIds: ["w"], eff: weak, hp: 0 }), null);
});
t("choices: one per name", () => {
  assert.deepEqual(detChoices([weak, slow, { ...weak, id: "w2" }]).map((c) => c.name), ["Weak", "Slow"]);
});
t("live states", () => {
  assert.ok(isLiveBattleState("ROUND_END"));
  assert.ok(!isLiveBattleState("BATTLE_ENDING"));
  assert.ok(!isLiveBattleState("IDLE"));
});
console.log(`hexer-rules: ${n} passed`);
