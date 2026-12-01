// ============================================================================
// Camp buffs — rules, asking and spending
//
//     node scripts/camp-system/camp-buffs.test.mjs
// ============================================================================
import assert from "node:assert/strict";
import {
  readCampBuff, daydreamLoss, boostedRecovery, massageDiscount, recoveryGain,
  trainingMayBlock, massageReactionConfig, meditateReactionConfig, combatLessonReactionConfig, planningReactionConfig,
  martialPracticeReactionConfig, sleepSoundlyReactionConfig, pickCurse, planningApplies, isChosenBuff, isVillainFor, villainDisplayName, NS,
} from "./camp-buffs-rules.js";
import { classifyEffect, TIER } from "../battle-director/status-classifier.js";
import { evaluateFormula } from "../battle-director/skill-formulas.js";
import {
  askDaydream, askRecovery, askMassage, askTraining, trainingBlocksInChain, trainingFilter,
  decideField, mayReact, setCampBuffDecider, askMpDiscount, lessonFor, spendLesson, sweepCurses, landInStory,
} from "./camp-buffs.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; } catch (e) { console.error(`FAIL  ${name}`); throw e; }
};

let uid = 0;
function makeActor(flagSets = [], props = {}) {
  const id = `a${++uid}`;
  const actor = { id, uuid: `Actor.${id}`, name: "Hero", effects: [], system: { props: { current_hp: 50, max_hp: 100, current_mp: 20, max_mp: 60, ...props } } };
  for (const f of flagSets) {
    const ae = { id: `e${++uid}`, name: f.n ?? "Buff", flags: { [NS]: f }, statuses: new Set(["permanent"]) };
    ae.uuid = `${actor.uuid}.ActiveEffect.${ae.id}`;
    ae.delete = async () => { actor.effects = actor.effects.filter((e) => e !== ae); };
    ae.update = async (u) => { for (const [k, v] of Object.entries(u)) ae.flags[NS][k.split(".").pop()] = v; };
    actor.effects.push(ae);
  }
  return actor;
}
const answers = (...list) => { const asked = []; setCampBuffDecider(async (q) => { asked.push(q); return list.length > 1 ? list.shift() : list[0]; }); return asked; };
const SLOW = { name: "Slow", statuses: ["slow"], flags: {} };
const DAZED = { name: "Dazed", statuses: ["dazed"], flags: {} };
const training = (c) => ({ n: "Training", trainingShieldActive: true, trainingCharges: c, campRestCharges: 0 });

// ── rules ──
await t("each flag is read as its buff; empty or disabled is nothing", () => {
  const ae = (f, o = {}) => ({ flags: { [NS]: f }, ...o });
  assert.equal(readCampBuff(ae(training(2))).charges, 2);
  assert.equal(readCampBuff(ae(training(0))), null);
  assert.equal(readCampBuff(ae({ daydreamReduction: 50 })).pct, 50);
  assert.deepEqual([readCampBuff(ae({ doublePortionMultiplier: 3 })).mult, readCampBuff(ae({ doublePortionMultiplier: 1 })).flat], [3, 5]);
  assert.deepEqual(["high", "standard", "low"].map((g) => readCampBuff(ae({ pepTalkGrade: g })).mult), [3, 2, 1.5]);
  assert.equal(readCampBuff(ae({ daydreamReduction: 50 }, { disabled: true })), null);
  assert.equal(readCampBuff(ae({ foodBuff: true })), null);
});
await t("numbers", () => {
  assert.equal(daydreamLoss(25, 50), 13);
  assert.equal(boostedRecovery(21, { mult: 1.5 }), 31);
  assert.equal(boostedRecovery(20, { mult: 1, flat: 5 }), 25);
  assert.equal(massageDiscount(15, 50), 7);
  assert.equal(recoveryGain({ current: 95, max: 100, amount: 20, buff: { mult: 2 } }), 0);
  assert.equal(recoveryGain({ current: 70, max: 100, amount: 20, buff: { mult: 2 } }), 10);
});
await t("Training: not for own causes, standing gear effects or unblockable ones", () => {
  const base = { actorIds: ["Actor.x", "x"], isDebuff: true };
  assert.equal(trainingMayBlock({ ...base, applierIds: ["Actor.foe"] }), true);
  assert.equal(trainingMayBlock({ ...base, applierIds: [] }), true);
  assert.equal(trainingMayBlock({ ...base, applierIds: ["Actor.x"] }), false);
  assert.equal(trainingMayBlock({ ...base, applierIds: ["Actor.foe"], standing: true }), false);
  assert.equal(trainingMayBlock({ ...base, applierIds: ["Actor.foe"], unblockable: true }), false);
  assert.equal(trainingMayBlock({ ...base, isDebuff: false }), false);
});
await t("a usable camp buff is a Ready ability; a meal stays a marker", () => {
  const fx = (f) => ({ name: "X", statuses: new Set(["permanent"]), changes: [], duration: {}, system: { tags: [] }, flags: { [NS]: f } });
  assert.equal(classifyEffect(fx(training(1)), []), TIER.READY);
  assert.equal(classifyEffect(fx({ foodBuff: true, campRestCharges: 0 }), []), TIER.MARKER);
});
await t("Massage's row: discount and gate formulas evaluate", () => {
  const cfg = massageReactionConfig(40);
  const r = (cost) => (id) => ({ ACTION_EFFECTIVE_COST_MP: cost, ACTION_IS_FREE_CAST: 0 }[id] ?? 0);
  assert.equal(evaluateFormula(cfg.effect_table[0].cost_amount, r(25)), -10);
  assert.ok(Number(evaluateFormula(cfg.reaction_config_table[0].condition_formula, r(25))) > 0);
  assert.ok(!Number(evaluateFormula(cfg.reaction_config_table[0].condition_formula, r(0))));
});

// ── Daydream ──
await t("Daydream: yes cuts and spends, no keeps it", async () => {
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }]);
  answers(0); assert.equal(await askDaydream(a, 20), 20); assert.equal(a.effects.length, 1);
  answers(1); assert.equal(await askDaydream(a, 20), 10); assert.equal(a.effects.length, 0);
});
await t("Daydream: not asked when it is lethal either way", async () => {
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }], { current_hp: 10 });
  const asked = answers(1);
  assert.equal(await askDaydream(a, 40), 40); assert.equal(asked.length, 0);
  assert.equal(await askDaydream(a, 18), 9); assert.equal(asked.length, 1);
});
await t("two hits at once: one question at a time, spent once", async () => {
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }]);
  const asked = answers(1);
  assert.deepEqual(await Promise.all([askDaydream(a, 20), askDaydream(a, 20)]), [10, 20]);
  assert.equal(asked.length, 1);
});
await t("'Not this battle' stops asking for that battle only", async () => {
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }]);
  const bd = { combatId: "b1" };
  globalThis.FUCompanion.api.experimental = { battleDirector: { getActiveDirector: () => bd } };
  const asked = answers(-1, 1);
  await askDaydream(a, 20); await askDaydream(a, 20); assert.equal(asked.length, 1); assert.equal(a.effects.length, 1);
  bd.combatId = "b2"; assert.equal(await askDaydream(a, 20), 10);
  globalThis.FUCompanion.api.experimental = null;
});

// ── recoveries ──
await t("Double Portion / Pep Talk: boost their own resource, never when it adds nothing", async () => {
  const a = makeActor([{ n: "Double Portion", doublePortionMultiplier: 3 }, { n: "Pep Talk", pepTalkGrade: "standard" }]);
  const asked = answers(1);
  assert.equal(await askRecovery(a, "ip", 2), 2);
  assert.equal(await askRecovery(a, "hp", 50), 50); assert.equal(asked.length, 0);
  assert.equal(await askRecovery(a, "hp", 10), 30);
  assert.equal(await askRecovery(a, "mp", 10), 20);
  assert.equal(a.effects.length, 0);
});
await t("Massage outside battle", async () => {
  const a = makeActor([{ n: "Massage", massageReduction: 50 }]);
  answers(0); assert.equal(await askMassage(a, 20), 0);
  answers(1); assert.equal(await askMassage(a, 20), 10); assert.equal(a.effects.length, 0);
});

// ── Training ──
await t("Training: one charge covers every status of one source; next source asks again", async () => {
  const a = makeActor([training(2)]);
  const asked = answers(1);
  const go = (effect, sourceKey) => askTraining({ actor: a, effect, applierIds: ["Actor.foe"], sourceKey });
  assert.deepEqual(await Promise.all([go(SLOW, "action:1"), go(DAZED, "action:1")]), [true, true]);
  assert.equal(asked.length, 1); assert.equal(a.effects[0].flags[NS].trainingCharges, 1);
  assert.equal(await go(SLOW, "action:2"), true); assert.equal(a.effects.length, 0);
  assert.equal(await go(DAZED, "action:2"), true, "the last charge still covers its own source");
  assert.equal(await go(SLOW, "action:3"), false); assert.equal(asked.length, 2);
});
await t("Training: a no covers the rest of that source and costs nothing", async () => {
  const a = makeActor([training(1)]);
  const asked = answers(0);
  const go = (e) => askTraining({ actor: a, effect: e, applierIds: ["Actor.foe"], sourceKey: "action:9" });
  assert.equal(await go(SLOW), false); assert.equal(await go(DAZED), false);
  assert.equal(asked.length, 1); assert.equal(a.effects.length, 1);
});
await t("Training in a chain: own effects and buffs pass, an applied status is its applier's doing", async () => {
  const a = makeActor([training(3)]);
  const asked = answers(1);
  const ctx = (o) => ({ reactorActor: { uuid: "Actor.foe", id: "foe" }, ...o });
  const self = { reactorActor: a };
  assert.equal(await trainingBlocksInChain(a, SLOW, self), false);
  assert.equal(await trainingBlocksInChain(a, { name: "Swift", statuses: [], duration: { rounds: 3 } }, ctx()), false);
  assert.equal(await trainingBlocksInChain(a, SLOW, ctx({ mode: "preview" })), false);
  assert.equal(await trainingBlocksInChain(a, SLOW, ctx(), { unblockable: true }), false);
  assert.equal(await trainingBlocksInChain(a, { ...SLOW, flags: { [NS]: { directorPermanent: true } } }, ctx()), false);
  assert.equal(asked.length, 0);
  assert.equal(await trainingBlocksInChain(a, SLOW, { ...self, appliedByActorUuid: "Actor.foe" }), true);
  assert.equal(await trainingBlocksInChain(a, DAZED, ctx({ sourceUuid: "Item.y" })), true);
  assert.equal(a.effects[0].flags[NS].trainingCharges, 1);
});
await t("Training on a tile: the holder is out, the others still take it; a pure buff asks nobody", async () => {
  const a = makeActor([training(1)]), b = makeActor([]);
  const asked = answers(1);
  assert.deepEqual(await trainingFilter([a, b], [{ name: "Swift", statuses: [] }]), [a, b]); assert.equal(asked.length, 0);
  assert.deepEqual(await trainingFilter([a, b], [SLOW], { sourceName: "this tile" }), [b]);
});

// ── field decisions ──
await t("field: decisions come from the dry run, overkill and Shield handled like a battle", async () => {
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }]);
  answers(1);
  assert.equal(mayReact(a, { valueType: "hp" }), true); assert.equal(mayReact(a, { valueType: "mp" }), false);
  assert.deepEqual(await decideField(a, { changeKey: "hpReduction", finalValue: 40, hp: { from: 50, to: 20 }, shield: { from: 10, to: 0 } }), { hpLossCut: 15 });
  const h = makeActor([{ n: "Double Portion", doublePortionMultiplier: 2 }]);
  assert.deepEqual(await decideField(h, { changeKey: "hpRecovery", finalValue: 12, resolvedBase: 12 }), { recoverBonus: 12 });
  assert.equal(await decideField(h, { changeKey: "hpRecovery", finalValue: 12 }), null);
});
// ── waves 2-3 ──
await t("reaction rows: gates and amounts evaluate", () => {
  const ev = (f, ids) => Number(evaluateFormula(f, (id) => ids[id] ?? 0));
  const med = meditateReactionConfig(30).effect_table[0].cost_amount;
  assert.equal(ev(med, { ACTION_EFFECTIVE_COST_MP: 10 }), -10); assert.equal(ev(med, { ACTION_EFFECTIVE_COST_MP: 50 }), -30);
  const cl = combatLessonReactionConfig(4).reaction_config_table[0].condition_formula;
  assert.ok(ev(cl, { ACTION_ROLLS_ACCURACY: 1, ACTION_IS_ATTACK: 1 })); assert.ok(ev(cl, { ACTION_ROLLS_ACCURACY: 1, ACTION_IS_OFFENSIVE_SPELL: 1 }));
  assert.ok(!ev(cl, { ACTION_ROLLS_ACCURACY: 1 })); assert.ok(!ev(cl, { ACTION_ROLLS_ACCURACY: 1, ACTION_IS_ATTACK: 1, FUMBLE: 1 }));
  assert.equal(planningReactionConfig(5).reaction_config_table[0].reaction_action_kind, "Study");
  const mp = martialPracticeReactionConfig(3);
  assert.ok(ev(mp.reaction_config_table[0].condition_formula, { ACTION_TARGET_COUNT: 2 })); assert.ok(!ev(mp.reaction_config_table[0].condition_formula, { ACTION_TARGET_COUNT: 3 }));
  assert.equal(ev(mp.effect_table[1].count, { ACTION_TARGET_COUNT: 1 }), 2);
  assert.equal(sleepSoundlyReactionConfig().reaction_config_table[0].reaction_trigger, "turn_start");
});
await t("Curse tiers, immunity swaps, nothing left", () => {
  const first = { random: () => 0 };
  assert.deepEqual(pickCurse("standard", first), ["Slow"]); assert.deepEqual(pickCurse("good", first), ["Enraged"]);
  assert.deepEqual(pickCurse("perfect", first), ["Slow", "Enraged"]);
  assert.deepEqual(pickCurse("good", { ...first, canTake: (x) => !["Enraged", "Poisoned"].includes(x) }), ["Slow"]);
  assert.deepEqual(pickCurse("perfect", { ...first, canTake: () => false }), []);
  assert.equal(isChosenBuff(readCampBuff({ flags: { [NS]: { curseTier: "good" } } })), false);
});
await t("Planning: leader or examining Checks only", () => {
  assert.equal(planningApplies({ context: { groupCheck: true, phase: "leader" } }), true);
  assert.equal(planningApplies({ context: { groupCheck: true, phase: "helper" }, attrA: "INS", attrB: "INS" }), false);
  assert.equal(planningApplies({ label: "Examine the altar", attrA: "DEX", attrB: "MIG" }), true);
  assert.equal(planningApplies({ label: "Climb", attrA: "DEX", attrB: "MIG" }), false);
  assert.equal(planningApplies({ label: "Notice", attrA: "INS", attrB: "INS" }), true);
});
await t("Massage then Meditate on one cost; a Ritual only meets Meditate", async () => {
  const both = () => makeActor([{ n: "Massage", massageReduction: 50 }, { n: "Meditate", meditateReduction: 30 }]);
  answers(1);
  let a = both(); assert.equal(await askMpDiscount(a, 80), 70); assert.equal(a.effects.length, 0);
  a = both(); assert.equal(await askMpDiscount(a, 80, { ritual: true }), 30); assert.equal(a.effects.length, 1);
});
await t("Magic Lesson: uses count down, own spells are never spent", async () => {
  const teacher = { uuid: "Actor.t", id: "t", items: { contents: [] } };
  const spell = { uuid: "Actor.t.Item.s", name: "Lux", system: { props: { skill_type: "Spell" } }, parent: teacher };
  globalThis.game = { actors: { get: () => teacher } }; globalThis.fromUuidSync = (u) => (u === spell.uuid ? spell : null);
  const a = makeActor([{ n: "Lesson", magicLessonSpell: true, usagesLeft: 2, spellUuid: spell.uuid, spellName: "Lux", magicLessonTeacherId: "t" }]);
  assert.equal(lessonFor(a, "Actor.x.Item.y"), null);
  assert.equal(await spendLesson(a, spell.uuid), true); assert.equal(a.effects[0].flags[NS].usagesLeft, 1);
  await spendLesson(a, spell.uuid); assert.equal(a.effects.length, 0); assert.equal(await spendLesson(a, spell.uuid), false);
  // A reload gave the teacher's copy a new id: found by name.
  teacher.items.contents = [{ ...spell, uuid: "Actor.t.Item.new" }];
  const b = makeActor([{ n: "Lesson", magicLessonSpell: true, usagesLeft: 1, spellUuid: "Actor.t.Item.old", spellName: "Lux", magicLessonTeacherId: "t" }]);
  assert.ok(lessonFor(b, "Actor.t.Item.new"));
  delete globalThis.game; delete globalThis.fromUuidSync;
});
await t("Curse waits when no Villain is there", async () => {
  const a = makeActor([{ n: "Curse", curseTier: "good" }]);
  await sweepCurses({ dCombat: { combatants: [{ side: "party", actorDoc: a }, { side: "enemy", actorDoc: makeActor() }] } });
  assert.equal(a.effects.length, 1);
});
await t("who is a Villain: ledger status or the checkbox; Neutral and Never win", () => {
  assert.equal(isVillainFor({ status: "villain" }), true);
  assert.equal(isVillainFor({ status: "auto", sheetVillain: true }), true);
  assert.equal(isVillainFor({ status: "auto" }), false); assert.equal(isVillainFor({ status: "auto", confirmed: true }), true); assert.equal(isVillainFor({ status: "neutral", confirmed: true }), false);
  assert.equal(isVillainFor({ status: "neutral", sheetVillain: true }), false);
  assert.equal(isVillainFor({ status: "never", sheetVillain: true }), false);
  assert.equal(villainDisplayName("⭐️ Geist (Overworld)"), "Geist"); assert.equal(villainDisplayName("🌟 Nidhogg, Dragon King"), "Nidhogg, Dragon King");
});
await t("Curse in the story: lands held, once, on a Villain only; immune = it waits", async () => {
  const v = makeActor([], { isVillain: true }); v.name = "⭐️ Geist";
  const caster = makeActor([{ n: "Curse", curseTier: "perfect" }]); caster.name = "Hina";
  const inflicted = [], lines = []; let immune = [];
  const api = globalThis.FUCompanion.api;
  api.heldStatus = { inflict: async (a) => { inflicted.push(a.status); await new Promise((r) => setTimeout(r, 5)); return { ok: true }; } };
  api.conditionAffinity = { getConditionAffinity: (_, { name }) => (immune.includes(name) ? "IM" : null) };
  globalThis.game = { actors: { get: () => null } }; globalThis.FU = { SystemMessage: { broadcast: (l) => lines.push(l) } };
  globalThis.CampSystem = { Party: { resolve: async () => [{ actor: caster }] } };
  await landInStory(makeActor()); assert.equal(inflicted.length, 0, "not a villain");
  immune = ["Slow", "Dazed", "Weak", "Shaken", "Enraged", "Poisoned"];
  await landInStory(v); assert.equal(caster.effects.length, 1, "immune: waits");
  immune = [];
  await Promise.all([landInStory(v), landInStory(v)]);
  assert.equal(inflicted.length, 2, "two reports at once land one curse"); assert.equal(caster.effects.length, 0);
  assert.match(lines[0], /^\{w:Hina\}'s curse takes hold of \{w:Geist\}: \{st:/); assert.equal(lines.length, 1);
  delete globalThis.game; delete globalThis.FU; delete globalThis.CampSystem; api.heldStatus = api.conditionAffinity = undefined;
});
await t("nobody to ask = a no", async () => {
  setCampBuffDecider(null);
  const a = makeActor([{ n: "Daydream", daydreamReduction: 50 }]);
  assert.equal(await askDaydream(a, 20), 20); assert.equal(a.effects.length, 1);
});

console.log(`camp-buffs: ${n} tests passed`);
