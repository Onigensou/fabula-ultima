// Run: node data-migrations/2026-12-07-fafnir-spellbreaker.test.mjs
// Pure transforms against the real Fafnir exports: Spellbreaker Roar built from Hilde's Disenchant (one remove_ae row,
// dispellable, all, action_targets; All Enemies; 30 MP), the pattern row per Fafnir (formula >= 5, cooldown 1, priority
// 8 / 7), a second pass is a no-op, drift is corrected, and Bandit Fafnir is never touched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
globalThis.foundry = { utils: { deepClone: (o) => structuredClone(o) } };
const M = await import("./2026-12-07-fafnir-spellbreaker.js");

const load = (id) => JSON.parse(readFileSync(new URL(`../../../worlds/fabula-ultima-2/_authored-export/actors/${id}.json`, import.meta.url), "utf8"));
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

const fafnir = load(M.FAFNIR_ID), hilde = load(M.HILDE_ID);
const disenchant = hilde.items.find((i) => i.name === "Disenchant");

t("Disenchant template exists on Hilde-Fafnir", () => assert.ok(disenchant));
const skill = M.buildSkill(disenchant);
t("built skill: id, name, party-wide dispel, no damage row", () => {
  assert.equal(skill._id, M.SKILL_ID);
  assert.equal(skill.name, "Spellbreaker Roar");
  const P = skill.system.props;
  assert.equal(P.cost, "30 MP");
  assert.equal(P.skill_target, "All Enemies");
  const rows = live(P.effect_table);
  assert.equal(rows.length, 1);
  assert.deepEqual({ k: rows[0].effect_kind, t: rows[0].filter_tag, c: rows[0].count, r: rows[0].target_ref },
    { k: "remove_ae", t: "dispellable", c: "all", r: "action_targets" });
  assert.equal(P.on_activate_effect_ref, rows[0].effect_label);
  assert.deepEqual(skill.effects, []);
});
t("template is not mutated", () => {
  assert.equal(disenchant.name, "Disenchant");
  assert.notEqual(disenchant.system.props.skill_target, "All Enemies");
});
t("built skill already matches: skillPatch is empty", () => assert.deepEqual(M.skillPatch(skill), {}));
t("drifted copy is corrected (cost + extra row)", () => {
  const d = structuredClone(skill);
  d.system.props.cost = "10 MP";
  d.system.props.effect_table[5] = { $deleted: false, effect_kind: "damage", effect_label: "x" };
  apply(d, M.skillPatch(d));
  assert.equal(d.system.props.cost, "30 MP");
  assert.equal(live(d.system.props.effect_table).length, 1);
  assert.deepEqual(M.skillPatch(d), {});
});

for (const [doc, pri] of [[fafnir, "8"], [hilde, "7"]]) {
  t(`${doc.name}: pattern row added once, formula + cooldown + priority ${pri}`, () => {
    const d = structuredClone(doc);
    // the export may already hold the row (world migrated): start from the pre-migration table
    const T = d.system.props.action_pattern_table;
    for (const [k, r] of Object.entries(T)) if (r?.action_pattern_name === "Spellbreaker Roar") delete T[k];
    const before = live(d.system.props.action_pattern_table).length;
    apply(d, M.patternPatch(d));
    const rows = live(d.system.props.action_pattern_table);
    assert.equal(rows.length, before + 1);
    const r = rows.find((x) => x.action_pattern_name === "Spellbreaker Roar");
    assert.equal(r.action_pattern_condition, "formula");
    assert.equal(r.action_pattern_string, "ENEMY_DISPELLABLE_BUFF_COUNT >= 5");
    assert.equal(r.action_pattern_cooldown, "1");
    assert.equal(r.action_pattern_priority, pri);
    assert.deepEqual(M.patternPatch(d), {});
  });
}
t("Hilde keeps her Disenchant row", () => {
  const d = structuredClone(hilde);
  apply(d, M.patternPatch(d));
  assert.ok(live(d.system.props.action_pattern_table).some((r) => r.action_pattern_name === "Disenchant"));
});
t("Bandit Fafnir and other actors are never Fafnir", () => {
  assert.equal(M.isFafnir({ _id: "oVZvfkkXMdxmB3T9" }), false);
  assert.deepEqual(M.patternPatch({ _id: "oVZvfkkXMdxmB3T9", system: { props: {} } }), {});
  assert.equal(M.isFafnir({ isToken: true, token: { actorId: M.FAFNIR_ID }, _id: "tokenActorX" }), true);
  assert.equal(M.isFafnir({ _id: M.HILDE_ID }), true);
});
console.log(`fafnir-spellbreaker: ${n} ok`);
