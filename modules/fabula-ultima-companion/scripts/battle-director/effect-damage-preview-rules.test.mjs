// node --test effect-damage-preview-rules.test.mjs — the pure parts of the no-Check effect-damage Result.
import test from "node:test";
import assert from "node:assert/strict";
import { walkActivationRows, actionTargetDamageRows, stepState, lineText, rowAffinity, elementLabel, isActionTargetRef }
  from "./effect-damage-preview-rules.js";

// Rahu's Eclipse as authored (world export): HP row runs BEFORE the MP row, so its CUR_MP is the pre-loss MP.
const RAHU = {
  a: { effect_label: "re_chain", effect_kind: "chain", chain_steps: "re_hp,re_mp,re_spend" },
  b: { effect_label: "re_hp", effect_kind: "deal_damage", target_ref: "action_targets", damage_amount: "floor(floor(CUR_MP * 0.5) * 0.5)", damage_element: "dark" },
  c: { effect_label: "re_mp", effect_kind: "deal_damage", target_ref: "action_targets", damage_amount: "floor(CUR_MP * 0.5)", damage_resource: "mp", damage_element: "dark" },
  d: { effect_label: "re_spend", effect_kind: "remove_ae", target_ref: "self" },
  e: { effect_label: "re_fists", effect_kind: "apply_ae", target_ref: "self" },
};

test("Rahu: the two damage rows, in run order; self rows and unreached rows left out", () => {
  assert.deepEqual(walkActivationRows(RAHU, "re_chain").map((r) => r.effect_label), ["re_hp", "re_mp", "re_spend"]);
  assert.deepEqual(actionTargetDamageRows(RAHU, "re_chain").map((r) => r.effect_label), ["re_hp", "re_mp"]);
});

test("walk: nested chains expand in place, loops and repeats run once, deleted rows skipped", () => {
  const t = {
    a: { effect_label: "top", effect_kind: "chain", chain_steps: "x, inner\ny" },
    b: { effect_label: "inner", effect_kind: "chain", chain_steps: "z,top,x" },
    c: { effect_label: "x", effect_kind: "deal_damage", target_ref: "hit_action_targets" },
    d: { effect_label: "y", effect_kind: "deal_damage", target_ref: "self" },
    e: { effect_label: "z", effect_kind: "deal_damage", target_ref: "action_targets", $deleted: true },
    f: { effect_label: "z", effect_kind: "deal_damage", target_ref: "Action_Targets" },
  };
  assert.deepEqual(walkActivationRows(t, "top").map((r) => r.effect_label), ["x", "z", "y"]);
  assert.deepEqual(actionTargetDamageRows(t, "top").map((r) => r.effect_label), ["x", "z"]);
  assert.deepEqual(walkActivationRows(t, "missing"), []);
  assert.deepEqual(walkActivationRows(null, "top"), []);
});

test("target refs", () => {
  assert.equal(isActionTargetRef("action_targets"), true);
  assert.equal(isActionTargetRef(" HIT_ACTION_TARGETS "), true);
  assert.equal(isActionTargetRef("self"), false);
  assert.equal(isActionTargetRef(undefined), false);
});

test("stepState: MP loss, HP damage, Absorb heal, floors and caps", () => {
  const s0 = { hp: 50, maxHp: 80, mp: 30 };
  assert.deepEqual(stepState(s0, { resource: "mp", amount: 12 }), { hp: 50, maxHp: 80, mp: 18 });
  assert.deepEqual(stepState(s0, { resource: "mp", amount: 99 }), { hp: 50, maxHp: 80, mp: 0 });
  assert.deepEqual(stepState(s0, { resource: "hp", amount: 15, affinity: "NE" }), { hp: 35, maxHp: 80, mp: 30 });
  assert.deepEqual(stepState(s0, { resource: "hp", amount: 999, affinity: "VU" }), { hp: 0, maxHp: 80, mp: 30 });
  assert.deepEqual(stepState(s0, { resource: "hp", amount: 40, affinity: "AB" }), { hp: 80, maxHp: 80, mp: 30 });
  assert.deepEqual(stepState(s0, { resource: "hp", amount: 0, affinity: "IM" }), s0);
  assert.equal(s0.hp, 50, "input not mutated");
});

test("Rahu numbers by hand: 120 MP -> HP row sees 120 (30 Dark), then −60 MP", () => {
  // The preview evaluates each formula with CUR_MP = the simulated state; mirror that here.
  let st = { hp: 100, maxHp: 100, mp: 120 };
  const hp = Math.floor(Math.floor(st.mp * 0.5) * 0.5);
  st = stepState(st, { resource: "hp", amount: hp, affinity: "NE" });
  const mp = Math.floor(st.mp * 0.5);
  st = stepState(st, { resource: "mp", amount: mp });
  assert.deepEqual([hp, mp, st.hp, st.mp], [30, 60, 70, 60]);
});

test("lineText labels", () => {
  assert.deepEqual(lineText({ resource: "mp", amount: 60 }), { num: "−60", unit: "MP" });
  assert.deepEqual(lineText({ resource: "hp", amount: 15, element: "dark", affinity: "NE" }), { num: "15", unit: "Dark" });
  assert.deepEqual(lineText({ resource: "hp", amount: 30, element: "dark", affinity: "VU" }), { num: "30", unit: "Dark" });
  assert.deepEqual(lineText({ resource: "hp", amount: 0, element: "dark", affinity: "IM" }), { num: null, unit: "Immune" });
  assert.deepEqual(lineText({ resource: "hp", amount: 15, element: "dark", affinity: "AB" }), { num: "15", unit: "Dark · heals" });
  assert.deepEqual(lineText({ resource: "hp", amount: 7.9, element: "elementless" }), { num: "7", unit: "" });
});

test("element labels + row affinity", () => {
  assert.equal(elementLabel("FIRE"), "Fire");
  assert.equal(elementLabel("varies"), "");
  assert.equal(elementLabel("sonic"), "Sonic");
  assert.equal(rowAffinity([{ resource: "mp", affinity: "NE" }, { resource: "hp", affinity: "RS" }]), "RS");
  assert.equal(rowAffinity([{ resource: "mp" }]), "NE");
  assert.equal(rowAffinity(null), "NE");
});
