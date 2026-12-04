// Run: node data-migrations/2026-12-05-fairy-action-cards.test.mjs
// The pure transform against the real Fairy export: both skills turn Active, the trigger chain casts,
// the effect lands on the action's target, a second pass is a no-op, and nothing else is touched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { itemPatch } from "./2026-12-05-fairy-action-cards.js";

const exp = new URL("../../../worlds/fabula-ultima-2/_authored-export/actors/FeyWndFairyAct01.json", import.meta.url);
const fairy = JSON.parse(readFileSync(exp, "utf8"));
const get = (n) => structuredClone(fairy.items.find((i) => i.name === n));
const apply = (item, up) => {
  for (const [path, v] of Object.entries(up)) {
    const keys = path.split("."); let o = item;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    o[keys.at(-1)] = v;
  }
  return item;
};
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

for (const [name, trig, pick, eff, cast] of [["Fey Light", "fl_heal_do", "fl_pick", "fl_heal", "fl_cast"], ["Purifying Glow", "pg_do", "pg_pick", "pg_clean", "pg_cast"]]) {
  t(`${name}: becomes an Active skill cast at the summoner's turn end`, () => {
    const it = get(name);
    const up = itemPatch(it);
    apply(it, up);
    const P = it.system.props;
    assert.equal(P.skill_type, "Active");
    assert.equal(P.skill_target, "One Creature");
    assert.equal(P.cost, "-");
    assert.equal(P.on_activate_effect_ref, eff);
    const rows = Object.values(P.effect_table).filter((r) => r && !r.$deleted);
    const by = (l) => rows.find((r) => r.effect_label === l);
    assert.equal(by(trig).chain_steps, `${pick}, ${cast}`);
    assert.equal(by(eff).target_ref, "action_targets");
    assert.deepEqual({ ...by(cast) }, { $deleted: false, effect_kind: "free_action", effect_label: cast, action_ref: "self", target_ref: pick, free_of_cost: true, source_label: name });
    // same sort; Purifying Glow now gates + picks on debuffs a cleanse can take, Fey Light's trigger is untouched
    assert.equal(by(pick).target_sort, name === "Fey Light" ? "lowest_hp_pct" : "most_debuffs");
    const rc = Object.values(P.reaction_config_table).filter((r) => r && !r.$deleted);
    assert.equal(rc.length, 1);
    assert.equal(rc[0].reaction_trigger, "turn_end");
    if (name === "Fey Light") {
      assert.equal(rc[0].condition_formula, "SUBJECT_IS_MY_SUMMONER == 1");
      assert.equal(by(pick).target_filter, "HEAL_REVERSED == 0");
    } else {
      assert.equal(rc[0].condition_formula, "SUBJECT_IS_MY_SUMMONER == 1 && ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1");
      assert.equal(by(pick).target_filter, "CLEANSABLE_DEBUFF_COUNT > 0");
    }
    assert.deepEqual(itemPatch(it), {}, "idempotent");
  });
}
t("other items: untouched", () => {
  assert.deepEqual(itemPatch(get("Elusive")), {});
  assert.deepEqual(itemPatch(get("Flying")), {});
});
console.log(`fairy-action-cards: ${n} ok`);
