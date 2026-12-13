// Run: node scripts/battle-director/sim/sim-brain-gates.test.mjs   (from modules/fabula-ultima-companion)
// 2026-12-06 sim fixes: (1) runaway guard scales with the Snapshot Runner's time warp,
// (2) the player brain obeys a skill's stored target_eligibility, (3) one declaration key per free-action grant.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
globalThis.fromUuidSync = () => null;

const { transitionLimitFor } = await import("../director.js");
const PB = await import("./player-brain.js");

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n   ", e?.message ?? e); }
};

// ── 1. runaway guard vs time warp ───────────────────────────────────────────
// The guard trips when timestamps-in-window > limit. 51 transitions in one real second:
const trips = (n, g) => n > transitionLimitFor(50, g);
t("guard: no warp global -> limit stays 50 (live play unchanged)", () => {
  assert.equal(transitionLimitFor(50, {}), 50);
  assert.equal(trips(50, {}), false);
  assert.equal(trips(51, {}), true);
});
t("guard: warp F<=1 or clocks also warped -> unchanged", () => {
  assert.equal(transitionLimitFor(50, { __timeWarp: { F: 1, clocks: false } }), 50);
  assert.equal(transitionLimitFor(50, { __timeWarp: { F: 0.5 } }), 50);
  assert.equal(transitionLimitFor(50, { __timeWarp: { F: 20, clocks: true } }), 50);
  assert.equal(transitionLimitFor(50, { __timeWarp: { real: {} } }), 50);
});
t("guard: warp 20 -> 51 in a real second does not trip, a true runaway still does", () => {
  const g = { __timeWarp: { F: 20, clocks: false } };
  assert.equal(transitionLimitFor(50, g), 1000);
  assert.equal(trips(51, g), false);
  assert.equal(trips(150, g), false);
  assert.equal(trips(1001, g), true);   // ~1000+ per real second = 20 000 game-seconds' worth: a loop
});

// ── 2. brain obeys target_eligibility ───────────────────────────────────────
let uid = 0;
const item = (name, props) => ({ name, uuid: `Item.${name.replace(/\W/g, "")}${++uid}`, system: { props } });
const DANCE = item("Ouroboros Dance", { skill_type: "Active", skill_target: "One Ally", skill_tags: "dance", cost: "10 MP", target_eligibility: "IS_SOURCE == 0" });
const zarg = { uuid: "Actor.zarg", name: "Zarg", effects: [], items: [DANCE], system: { props: { current_mp: 50, current_hp: 10, max_hp: 100 } } };
const hina = { uuid: "Actor.hina", name: "Hina", effects: [], items: [], system: { props: { current_hp: 80, max_hp: 100 } } };
const dcOf = (a) => ({ tokenUuid: `tok.${a.name}`, name: a.name, actorDoc: a });
const apiFor = (side) => ({ allies: () => side, alliesAll: () => side, affinityOf: () => "NA", focusUuid: () => null,
  castOn: (it, ts) => ({ _name: it.name, targetUuids: ts.map((x) => x.tokenUuid) }) });
const opts = { allowedSkillRefs: ["tag:dance"] };

t("Dance: lowest-HP ally is Zarg himself, but the gate says another creature -> aims at Hina", () => {
  const r = PB.bestFreeSkill(apiFor([dcOf(zarg), dcOf(hina)]), zarg, [], opts);
  assert.equal(r?._name, "Ouroboros Dance");
  assert.deepEqual(r.targetUuids, ["tok.Hina"]);
});
t("Dance: nobody but Zarg qualifies -> the skill is skipped (no forfeit)", () => {
  assert.equal(PB.bestFreeSkill(apiFor([dcOf(zarg)]), zarg, [], opts), null);
});
t("Dance: no target_eligibility -> unchanged (lowest HP, himself included)", () => {
  const free = item("Plain Dance", { skill_type: "Active", skill_target: "One Ally", skill_tags: "dance", cost: "10 MP" });
  const z = { ...zarg, items: [free] };
  assert.deepEqual(PB.bestFreeSkill(apiFor([dcOf(z), dcOf(hina)]), z, [], opts).targetUuids, ["tok.Zarg"]);
});


// ── 3. reaction-billed cost (managed dance, blank cost) ─────────────────────
// Base Dance bills each managed dance via a creature_performs_action self-reaction
// (chain: adjust_cost 10 MP). canAffordItem must price it, else the sim dances for free.
{
  const { canAffordItem } = await import("./cost.js");
  const managed = item("Ouroboros Dance", { skill_type: "Active", skill_tags: "dance, managed", cost: "" });
  const plain = item("Slash", { skill_type: "Active", skill_tags: "", cost: "" });
  const danceBase = item("Dance", { skill_type: "Passive",
    reaction_config_table: { r0: { reaction_trigger: "creature_performs_action", reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: "bd_perform" } },
    effect_table: {
      e0: { effect_label: "bd_perform", effect_kind: "chain", chain_steps: "bd_cost" },
      e1: { effect_label: "bd_cost", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add", cost_amount: "10" },
    } });
  const mk = (mp, items) => ({ uuid: "Actor.d", name: "Dancer", effects: [], items, system: { props: { current_mp: mp, current_hp: 10, max_hp: 100 } } });
  t("canAffordItem: managed dance, perform reaction bills 10 MP -> false at MP 9", () => {
    assert.equal(canAffordItem(mk(9, [managed, danceBase]), managed).ok, false);
  });
  t("canAffordItem: managed dance -> true at MP 10", () => {
    assert.equal(canAffordItem(mk(10, [managed, danceBase]), managed).ok, true);
  });
  const askBase = item("Linked", { skill_type: "Passive",
    reaction_config_table: { r0: { reaction_trigger: "creature_performs_action", reaction_source: "self", reaction_passive_mode: "ask", reaction_effect_ref: "bd_perform" } },
    effect_table: danceBase.system.props.effect_table });
  t("canAffordItem: an ASK perform reaction (optional surcharge) is not counted -> true at MP 0", () => {
    assert.equal(canAffordItem(mk(0, [managed, askBase]), managed).ok, true);
  });
  t("canAffordItem: plain blank-cost skill without a perform reaction stays affordable at MP 0", () => {
    assert.equal(canAffordItem(mk(0, [plain]), plain).ok, true);
  });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
