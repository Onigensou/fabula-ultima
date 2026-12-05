// Run: node data-migrations/2026-12-05-fairy-pattern.test.mjs
// Pure transform against the real Fairy export: one trigger (Fey Light, re-pointed to a free "Skill" action),
// Glow's trigger gone, dead chain rows marked deleted, both skills "One Ally" with their eligibility, the Action
// Pattern is exactly the two rows, a second pass is a no-op.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { itemPatch, actorPatch, PATTERN } from "./2026-12-05-fairy-pattern.js";

const exp = new URL("../../../worlds/fabula-ultima-2/_authored-export/actors/FeyWndFairyAct01.json", import.meta.url);
const fairy = JSON.parse(readFileSync(exp, "utf8"));
const apply = (doc, up) => {
  for (const [path, v] of Object.entries(up)) {
    const keys = path.split(".");
    let o = doc;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    const last = keys.at(-1);
    if (last.startsWith("-=")) delete o[last.slice(2)];
    else o[last] = v;
  }
  return doc;
};
const live = (tbl) => Object.values(tbl ?? {}).filter((r) => r && r.$deleted !== true);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

const doc = structuredClone(fairy);
for (const it of doc.items) apply(it, itemPatch(it));
apply(doc, actorPatch(doc));
const fl = doc.items.find((i) => i.name === "Fey Light").system.props;
const pg = doc.items.find((i) => i.name === "Purifying Glow").system.props;

t("Fey Light carries the one turn-end trigger, granting a free Skill action", () => {
  const rx = live(fl.reaction_config_table);
  assert.equal(rx.length, 1);
  assert.equal(rx[0].reaction_effect_ref, "fairy_act");
  assert.equal(rx[0].reaction_trigger, "turn_end");
  assert.match(rx[0].condition_formula, /SUBJECT_IS_MY_SUMMONER == 1 && \(ANY_ALLY_HURT == 1 \|\| ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1\)/);
  const act = live(fl.effect_table).find((r) => r.effect_label === "fairy_act");
  assert.equal(act.effect_kind, "free_action");
  assert.equal(act.action_ref, "Skill");
});
t("Purifying Glow has no trigger of its own", () => assert.equal(live(pg.reaction_config_table).length, 0));
t("old pick / cast chains are gone, the effects stay on action_targets", () => {
  assert.deepEqual(live(fl.effect_table).map((r) => r.effect_label).sort(), ["fairy_act", "fl_heal"]);
  assert.deepEqual(live(pg.effect_table).map((r) => r.effect_label), ["pg_clean"]);
  assert.equal(live(fl.effect_table).find((r) => r.effect_label === "fl_heal").target_ref, "action_targets");
  assert.equal(fl.on_activate_effect_ref, "fl_heal");
  assert.equal(pg.on_activate_effect_ref, "pg_clean");
});
t("both aim at One Ally with their eligibility", () => {
  assert.equal(fl.skill_target, "One Ally");
  assert.equal(pg.skill_target, "One Ally");
  assert.equal(fl.target_eligibility, "IS_SOURCE == 0 && HEAL_REVERSED == 0 && CUR_HP < MAX_HP");
  assert.equal(pg.target_eligibility, "IS_SOURCE == 0 && CLEANSABLE_DEBUFF_COUNT > 0");
});
t("Action Pattern is exactly Fey Light 5 + Purifying Glow 6 (Sylph rows gone)", () => {
  const rows = live(doc.system.props.action_pattern_table);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.action_pattern_name, r.action_pattern_priority, r.action_pattern_condition, r.action_pattern_string, r.action_pattern_target_focus]), [
    ["Fey Light", "5", "formula", "ANY_ALLY_HURT == 1", "lowest_hp_pct"],
    ["Purifying Glow", "6", "formula", "ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1", "most_cleansable_debuffs"],
  ]);
  assert.equal(PATTERN.length, 2);
});
t("text: one line each", () => {
  for (const p of [fl, pg]) assert.match(p.description, /The Fairy uses one of its skills per turn\.<\/p><\/li><\/ul>$/);
});
t("second pass is a no-op", () => {
  for (const it of doc.items) assert.deepEqual(itemPatch(it), {}, it.name);
  assert.deepEqual(actorPatch(doc), {});
});
t("other items and actors are untouched", () => {
  assert.deepEqual(itemPatch({ name: "Elusive", system: { props: {} } }), {});
  assert.deepEqual(actorPatch({ items: [{ name: "Talon Rake" }], system: { props: { action_pattern_table: { 0: { action_pattern_name: "x" } } } } }), {});
});
console.log(`fairy-pattern: ${n} ok`);
