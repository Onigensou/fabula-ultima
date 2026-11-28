// Run: node scripts/battle-director/sim/sim-brain-upgrade.test.mjs   (from modules/fabula-ultima-companion)
// Sim player-brain upgrade 2026-11-29: expected-damage offence, Bimagus plan, team heals,
// Nox Servant filter, Protect by survival, Lion Dance gate, Zero Power element, Keren Numen.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
globalThis.fromUuidSync = () => null;

const NS = "fabula-ultima-companion";
const { SimMode } = await import("./sim-mode.js");
const E = await import("./damage-estimate.js");
const PB = await import("./player-brain.js");
const PR = await import("./profiles.js");
const { decideReactions } = await import("./reaction-brain.js");

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n   ", e?.message ?? e); }
};

// ── fixtures ────────────────────────────────────────────────────────────────
let uid = 0;
const item = (name, props) => ({ name, uuid: `Item.${name.replace(/\W/g, "")}${++uid}`, system: { props } });
const spell = (name, props) => item(name, { skill_type: "Spell", defense_target_type: "mdef", isCheck: true, ...props });
const LUX = spell("Lux", { type_damage: "light", damage_bonus: "15", cost: "10 x T MP", skill_target: "Up to three creatures" });
const ICEBERG = spell("Iceberg", { type_damage: "Ice", damage_bonus: "25", cost: "20 MP", skill_target: "One creature" });
const HEAL = spell("Heal", { type_damage: "healing", cost: "10 x T MP", skill_target: "Up to three creatures", isCheck: false });
const BIMAGUS = item("Bimagus", { skill_type: "Active", skill_target: "Self", cost: "20 MP" });
const CATACLYSM = item("Cataclysm", { skill_type: "Passive" });
const ACCEL = spell("Acceleration", { cost: "20 MP", skill_target: "One creature", isCheck: false });

const hinaDoc = (mp = 122, extra = {}) => ({
  uuid: "Actor.hina", name: "Hina", effects: [],
  items: [LUX, ICEBERG, HEAL, BIMAGUS, CATACLYSM, ACCEL],
  system: { props: { current_mp: mp, max_mp: 122, current_hp: 128, max_hp: 128, level: 47, ins_current: 12, wlp_current: 10, check_mod_all: 1, check_mod_magic: 6, extra_damage_mod_all: 2, ...extra } },
});
const dragonDoc = () => ({ uuid: "Actor.dragon", name: "Nidhogg", effects: [], system: { props: { current_hp: 700, max_hp: 700, defense: 18, magic_defense: 18, arcane_ef: 100 } } });
const DRAGON_AFF = { light: "VU", poison: "IM", dark: "RS", fire: "RS" };
const affOf = (map) => (dc, el) => (dc?.tokenUuid === "tok.dragon" ? (map[String(el).toLowerCase()] ?? "NA") : "NA");
const dc = (id, actorDoc, side) => ({ tokenId: id, tokenUuid: `tok.${id}`, name: actorDoc.name, side, actorDoc, isDefeatedLive: () => false });

function hinaApi(mp = 122, { allies = [] } = {}) {
  const me = dc("hina", hinaDoc(mp), "party");
  const dragon = dc("dragon", dragonDoc(), "enemy");
  const director = { dCombat: { round: 1, combatants: [me, dragon, ...allies] } };
  const api = PB.makePolicyApi(director, { tokenId: "hina" }, me, []);
  api.affinityOf = affOf(DRAGON_AFF);   // AR reads real affinity props; the fake roster has none
  return { api, me, dragon };
}

// ── P1: element choice by affinity ──────────────────────────────────────────
t("estimate: Lux (Light VU) outranks Iceberg (Ice NE) on the dragon", () => {
  const d = dc("dragon", dragonDoc(), "enemy");
  const o = { affinityOf: affOf(DRAGON_AFF), defOf: () => ({ def: 18, mdef: 18 }) };
  const lux = E.estimateOn(hinaDoc(), LUX, d, o).ev, ice = E.estimateOn(hinaDoc(), ICEBERG, d, o).ev;
  assert.ok(lux > ice, `lux ${lux} vs iceberg ${ice}`);
  // dps-hina S3: pHit .625 at bonus +7 vs MDEF 18 with d12+d10
  assert.ok(Math.abs(E.checkOdds(12, 10, 7, 18).pHit - 0.625) < 0.01);
});
t("estimate: an absorbing/immune element never produces a target", () => {
  const d = dc("dragon", dragonDoc(), "enemy");
  const poison = spell("Venom", { type_damage: "poison", damage_bonus: "40", cost: "10 MP", skill_target: "One creature" });
  assert.equal(E.planOn(hinaDoc(), poison, [d], { affinityOf: affOf(DRAGON_AFF) }), null);
});
t("estimate: VAR_ELEMENT picks the best option (Detonate light|dark -> light)", () => {
  const det = spell("Detonate Phantasm", { type_damage: "VAR_ELEMENT", element_options: "light|dark", damage_bonus: "25", cost: "20 MP", skill_target: "One Enemy" });
  const d = dc("dragon", dragonDoc(), "enemy");
  assert.equal(E.estimateOn(hinaDoc(), det, d, { affinityOf: affOf(DRAGON_AFF) }).element, "light");
});
t("api.bestDamaging: Hina's normal-turn spell vs the dragon is Lux", () => {
  const { api } = hinaApi();
  assert.equal(api.bestDamaging({ types: ["spell"] })?.item?.name, "Lux");
});

// ── P1: Bimagus two-spell plan ──────────────────────────────────────────────
t("Bimagus plan: with Cataclysm the pair is two DIFFERENT spells (second fits the 20 MP Encore cap)", () => {
  const { api } = hinaApi();
  const plan = api.planDouble(70, { maxMp: 30, dmgPer10: 5 });
  assert.notEqual(plan.first.item.name, plan.second?.item?.name);
  assert.equal(plan.overcharge, 30);
  assert.ok(plan.second.mp <= 20);
});
t("Bimagus plan: WITHOUT an overcharge it opens with Iceberg so a Lux still fits", () => {
  const { api } = hinaApi();
  const plan = api.planDouble(70, null);
  // Lux first -> Encore floor(10/2)=5 -> no second spell; Iceberg first -> 10 -> Lux
  assert.equal(plan.first.item.name, "Iceberg");
  assert.equal(plan.second?.item?.name, "Lux");
});
t("Bimagus free cast is declared even at 0 MP (free of cost), not refused as unaffordable", () => {
  const { api, me } = hinaApi(0);
  const b = PB.bestDamagingSpell(api, me.actorDoc, [], 70, { freeOfCost: true, sourceLabel: "Bimagus" });
  assert.ok(b, "a bundle");
  assert.equal(b.command, "Spell");
  assert.deepEqual(b.targetUuids, ["tok.dragon"]);
});
t("free spell: a spell that bounced this turn falls to the next best, not to nothing", () => {
  const { api, me } = hinaApi();
  const b = PB.bestDamagingSpell(api, me.actorDoc, [], 20, { isBlocked: (n) => n === "Lux" });
  assert.equal(b?._name, "Iceberg");
});
t("Hina policy: with MP for a pair and nothing else to do, she declares Bimagus on herself", () => {
  const { api } = hinaApi(122);
  api.hasAe = () => true;          // Acceleration already up -> skip it
  const b = PR.PROFILES.Hina.policy(api);
  assert.equal(b?._name, "Bimagus");
  assert.deepEqual(b.targetUuids, ["tok.hina"]);
});
t("Hina policy: below bimagusMinMp she casts one spell by expected damage (Lux)", () => {
  const { api } = hinaApi(30);
  api.hasAe = () => true;
  assert.equal(PR.PROFILES.Hina.policy(api)?._name, "Lux");
});

// ── P2: Acceleration target by the follow-up it buys ────────────────────────
t("Acceleration goes to whoever's free follow-up is worth most (fake followUpEv)", () => {
  const { api } = hinaApi(122);
  const zarg = dc("zarg", { uuid: "Actor.zarg", name: "Zarg", effects: [], items: [], system: { props: { current_hp: 122, max_hp: 122 } } }, "party");
  api.allies = () => [api.selfDc(), zarg];
  api.hasAe = () => false;
  api.followUpEv = (d) => (d.name === "Zarg" ? { ev: 64, how: "attack" } : { ev: 33, how: "spell" });
  assert.deepEqual(PR.PROFILES.Hina.policy(api)?.targetUuids, ["tok.zarg"]);
  api.followUpEv = (d) => (d.name === "Zarg" ? { ev: 20, how: "attack" } : { ev: 33, how: "spell" });
  assert.deepEqual(PR.PROFILES.Hina.policy(api)?.targetUuids, ["tok.hina"]);
});

// ── P2: team heal, never on a Servant / full-HP ally ────────────────────────
const nox = () => [{ disabled: false, name: "Nox Servant", flags: { [NS]: { noxServant: true } } }];
const pc = (id, hp, max, { servant = false } = {}) =>
  dc(id, { uuid: `Actor.${id}`, name: id, effects: servant ? nox() : [], items: [], system: { props: { current_hp: hp, max_hp: max } } }, "party");
t("sides(): a Nox Servant is not a support target", () => {
  const me = pc("blanche", 100, 100);
  const director = { dCombat: { round: 1, combatants: [me, pc("zarg", 1, 122, { servant: true }), pc("keren", 40, 100)] } };
  const { allies, alliesAll } = PB.sides(director, { tokenId: "blanche" });
  assert.deepEqual(allies.map((a) => a.tokenId).sort(), ["blanche", "keren"]);
  assert.equal(alliesAll.length, 3);
});
function healApi(allies, mp = 100) {
  const cast = [];
  let spent = 0;
  return {
    api: {
      round: 1, self: { system: { props: { current_mp: mp } } },
      allies: () => allies, findItem: (n) => (n === "Heal" ? HEAL : null),
      castOn: (it, ts) => { cast.push(ts.map((x) => x.tokenId)); return { _name: it.name, targetUuids: ts.map((x) => x.tokenUuid) }; },
      budgetSpent: () => spent, spendBudget: () => { spent++; },
    },
    cast,
  };
}
t("team heal: tops up every hurt ally in ONE cast, skips full-HP allies", () => {
  const { api, cast } = healApi([pc("a", 50, 100), pc("b", 55, 100), pc("c", 100, 100)]);
  assert.ok(PR.teamHealPolicy({ spellName: "Heal" })(api));
  assert.deepEqual(cast[0].sort(), ["a", "b"]);
});
t("team heal: one scratched ally is not worth the turn; a second team heal in the round waits", () => {
  const one = healApi([pc("a", 55, 100), pc("c", 100, 100)]);
  assert.equal(PR.teamHealPolicy({})(one.api), null);
  const two = healApi([pc("a", 50, 100), pc("b", 55, 100)]);
  two.api.budgetSpent = () => 1;
  assert.equal(PR.teamHealPolicy({})(two.api), null);
});
t("team heal: somebody at KO risk is healed now, even alone", () => {
  const { api, cast } = healApi([pc("a", 20, 100), pc("c", 100, 100)]);
  api.budgetSpent = () => 1;
  assert.ok(PR.teamHealPolicy({})(api));
  assert.deepEqual(cast[0], ["a"]);
});

// ── P2: Protect ─────────────────────────────────────────────────────────────
const blanche = (hp = 140) => ({ uuid: "Actor.blanche", name: "Blanche", effects: [], system: { props: { current_hp: hp, max_hp: 150 } } });
function protect({ victimHp = 60, dmg = 80, servant = false, bl = blanche(), affinity = "NA", round = 7 } = {}) {
  const victim = { uuid: "Actor.keren", name: "Keren", effects: servant ? nox() : [], system: { props: { current_hp: victimHp, max_hp: 100 } } };
  const director = { dCombat: { round, combatants: [
    { tokenUuid: "tok.keren", actorUuid: victim.uuid, actorDoc: victim, side: "party", isDefeatedLive: () => false },
    { tokenUuid: "tok.blanche", actorUuid: bl.uuid, actorDoc: bl, side: "party", isDefeatedLive: () => false },
    { tokenUuid: "tok.d", side: "enemy", isDefeatedLive: () => false },
  ] } };
  const ar = { element: "dark", perTargetResults: [{ actorUuid: victim.uuid, tokenUuid: "tok.keren", name: "Keren", hit: true, damage: dmg, affinity }] };
  const pill = { rowKey: "0", carrierUuid: "Item.protect", carrierName: "Protect", available: true, reactorActorUuid: bl.uuid };
  return decideReactions({ cardReactions: [pill], ar, director, decided: new Set() })[0];
}
t("Protect: covers an ally the hit would drop when she survives it (hint = that ally)", () => {
  const v = protect({ round: 11 });
  assert.equal(v.decision, "apply");
  assert.equal(v.hint?.actorUuid, "Actor.keren");
});
t("Protect: declines when it would drop HER", () => assert.equal(protect({ bl: blanche(50), round: 12 }).decision, "skip"));
t("Protect: never for a Nox Servant", () => assert.equal(protect({ servant: true, round: 13 }).decision, "skip"));
t("Protect: a hit that leaves the ally healthy is not covered", () => assert.equal(protect({ victimHp: 100, dmg: 10, round: 14 }).decision, "skip"));
t("Protect: the victim's VU is undone before pricing her (160 VU -> 80 for her)", () => {
  // 160 to a VU victim = 80 raw; Blanche at 90 keeps 10 < 15 % floor... but it saves a KO -> any HP
  assert.equal(protect({ dmg: 160, affinity: "VU", bl: blanche(90), round: 15 }).decision, "apply");
  assert.equal(protect({ dmg: 160, affinity: "NA", bl: blanche(90), round: 16 }).decision, "skip");
});

// ── P1: Cataclysm inside a Bimagus cast ─────────────────────────────────────
t("Cataclysm: always inside Bimagus (budget-paid); held on a normal cast that would starve MP", () => {
  const ar = (hina) => ({ attackerActorRef: hina, costSerialized: { mp: 10 }, perTargetResults: [{ actorUuid: "x", hit: true, damage: 40, affinity: "VU" }] });
  const pill = { rowKey: "0", carrierUuid: "Item.cat", carrierName: "Cataclysm", available: true };
  const inBim = hinaDoc(30, {}); inBim.effects = [{ name: "Bimagus", disabled: false }];
  assert.equal(decideReactions({ cardReactions: [pill], ar: ar(inBim), director: { dCombat: { combatants: [] } }, decided: new Set() })[0].decision, "apply");
  assert.equal(decideReactions({ cardReactions: [pill], ar: ar(hinaDoc(60)), director: { dCombat: { combatants: [] } }, decided: new Set() })[0].decision, "skip");
  assert.equal(decideReactions({ cardReactions: [pill], ar: ar(hinaDoc(122)), director: { dCombat: { combatants: [] } }, decided: new Set() })[0].decision, "apply");
});

// ── P1: unaffordable actions are never offered ──────────────────────────────
t("damagingItems: Muleta at 0 Adoration is not a candidate", () => {
  const muleta = item("Muleta", { skill_type: "Active", type_damage: "Physical", damage_bonus: "20", cost: "1 Adoration", skill_target: "One Creature" });
  const doc = { uuid: "Actor.b", name: "Blanche", effects: [], items: [muleta], system: { props: { current_mp: 50 } } };
  assert.equal(PB.damagingItems(doc).length, 0);
});

// ── P1: Lion Dance only with a status to cure ───────────────────────────────
const LION = item("Lion Dance", { skill_type: "Active", skill_target: "Self", skill_tags: "dance, managed",
  effect_table: { 6: { effect_kind: "remove_tagged_ae", filter_tag: "debuff", target_ref: "self" } } });
const zargWith = (effects) => ({ uuid: "Actor.zarg", name: "Zarg", effects, items: [LION], system: { props: { current_mp: 80 } } });
function danceApi(z) {
  const me = { tokenUuid: "tok.zarg", name: "Zarg", actorDoc: z };
  return { allies: () => [me], alliesAll: () => [me], affinityOf: () => "NA", focusUuid: () => null,
    castOn: (it, ts) => ({ _name: it.name, targetUuids: ts.map((x) => x.tokenUuid) }) };
}
t("Lion Dance: declined with no debuff on Zarg; taken when he has one", () => {
  assert.equal(PB.bestFreeSkill(danceApi(zargWith([])), zargWith([]), [], { allowedSkillRefs: ["tag:dance"] }), null);
  const sick = zargWith([{ name: "Slow", disabled: false, system: { tags: ["debuff"] } }]);
  assert.equal(PB.bestFreeSkill(danceApi(sick), sick, [], { allowedSkillRefs: ["tag:dance"] })?._name, "Lion Dance");
});

// ── P1: Zarg's Zero Power picks an element the dragon does not ignore ───────
t("Zarg Zero Power: fires on a Poison-IM dragon with Light, hinting the element menu", () => {
  const meteor = item("Zero Power: Meteor Shower", { skill_type: "Active", type_damage: "VAR_ELEMENT", skill_target: "All Enemy", cost: "6 Zero Power", isZeroPower: true });
  const dragon = { tokenUuid: "tok.dragon", name: "Nidhogg", actorDoc: dragonDoc() };
  let hint = null;
  const api = { self: { system: { props: { zero_power_value: 6 } } }, findZeroPower: () => meteor, foes: () => [dragon],
    affinityOf: affOf(DRAGON_AFF), hintPick: (h) => { hint = h; }, castOn: (it, ts) => ({ _name: it.name, targetUuids: ts.map((x) => x.tokenUuid) }) };
  assert.equal(PR.PROFILES.Zarg.policy(api)?._name, "Zero Power: Meteor Shower");
  assert.equal(hint?.label, "light");
});

// ── P1: Keren summons the Numen first; her own phantasms are found by flag ──
t("ownSummonsOf: Keren's 'Fox fire' phantasm is found by its summonedBy flag", () => {
  const fox = { name: "Fox fire", tokenDoc: { flags: { [NS]: { summonedBy: "Actor.keren", isPhantasm: true } } }, actorDoc: {} };
  const crysta = { name: "Crysta", tokenDoc: { flags: { [NS]: { summonedBy: "Actor.keren", isNumen: true } } }, actorDoc: {} };
  const other = { name: "Mana Ray", tokenDoc: { flags: { [NS]: { summonedBy: "Actor.zarg" } } }, actorDoc: {} };
  const s = PB.ownSummonsOf({ uuid: "Actor.keren" }, [fox, crysta, other]);
  assert.deepEqual([s.phantasms.length, s.numen.length, s.all.length], [1, 1, 2]);
});
t("Keren policy: no Numen + 50 MP -> Create Phantasm: Numen on herself", () => {
  const numen = item("Create Phantasm: Numen", { skill_type: "Spell", skill_target: "Self", cost: "50 MP" });
  const me = { tokenUuid: "tok.keren", name: "Keren" };
  const api = { self: { system: { props: { current_mp: 72, current_hp: 62, max_hp: 100, zero_power_value: 0 } } },
    allies: () => [], alliesAll: () => [], foes: () => [{ tokenUuid: "tok.dragon" }], selfDc: () => me,
    ownSummons: () => ({ phantasms: [], numen: [], all: [] }), isAvailable: () => true,
    findItem: (n) => (n === "Create Phantasm: Numen" ? numen : null), findZeroPower: () => null,
    castOn: (it, ts) => ({ _name: it.name, targetUuids: ts.map((x) => x.tokenUuid) }) };
  assert.equal(PR.PROFILES.Keren.policy(api)?._name, "Create Phantasm: Numen");
});

// ── Acceleration: situational target + supportive follow-up (user ruling 2026-11-29) ──
const ZARG_EV = (d) => (d.name === "Zarg" ? { ev: 64, how: "attack" } : { ev: 33, how: "spell" });
function accelScene(allyDefs, { mp = 122, twoFoes = true } = {}) {
  // two foes: with ONE foe left the heal policy is in ENDGAME mode and heals first (by design)
  const allies = allyDefs.map(([n, hp, max, o]) => pc(n, hp, max, o));
  if (twoFoes) allies.push(dc("imp", { uuid: "Actor.imp", name: "Imp", effects: [], system: { props: { current_hp: 400, max_hp: 400 } } }, "enemy"));
  const { api, me } = hinaApi(mp, { allies });
  api.hasAe = () => false;
  api.followUpEv = ZARG_EV;
  return { api, me, allies };
}
t("accel (a): party healthy -> target is the best-damage ally (Zarg), logged as not under pressure", () => {
  const { api } = accelScene([["Zarg", 122, 122], ["Keren", 100, 100]]);
  const seen = [];
  const note = SimMode.note; SimMode.note = (k, m) => { seen.push(m); };
  const b = PR.PROFILES.Hina.policy(api);
  SimMode.note = note;
  assert.equal(b?._name, "Acceleration");
  assert.deepEqual(b.targetUuids, ["tok.Zarg"]);
  assert.ok(seen.some((m) => /Acceleration → Zarg .*party not under pressure/.test(m)), seen.join("|"));
});
t("accel (b): someone at <=30% HP -> Hina herself", () => {
  const { api } = accelScene([["Zarg", 122, 122], ["Keren", 25, 100]]);
  const seen = [];
  const note = SimMode.note; SimMode.note = (k, m) => { seen.push(m); };
  const b = PR.PROFILES.Hina.policy(api);
  SimMode.note = note;
  assert.equal(b?._name, "Acceleration");
  assert.deepEqual(b.targetUuids, ["tok.hina"]);
  assert.ok(seen.some((m) => /Acceleration → Hina \(party under pressure: Keren at 25% HP/.test(m)), seen.join("|"));
});
t("accel (b2): two allies below 60% HP -> Hina; one scratched ally alone is NOT pressure", () => {
  const two = accelScene([["Zarg", 50, 122], ["Keren", 55, 100]]);
  assert.deepEqual(PR.PROFILES.Hina.policy(two.api)?.targetUuids, ["tok.hina"]);
  const one = accelScene([["Zarg", 122, 122], ["Keren", 55, 100]]);
  assert.equal(PR.partyPressure(one.api).under, false);
});
t("accel (c): Hina's free follow-up under pressure is Heal, one target, neediest ally, within the 10 MP cap", () => {
  const { api, me } = accelScene([["Zarg", 122, 122], ["Keren", 25, 100], ["Blanche", 50, 150]], { mp: 60 });
  const b = PR.freeSupportSpell(api, { maxMp: 10, sourceLabel: "Acceleration" });
  assert.equal(b?._name, "Heal");
  assert.deepEqual(b.targetUuids, ["tok.Keren"]);
  // and the full decide path inside the free-action branch declines nothing for MP she has
  assert.ok(me.actorDoc.system.props.current_mp >= 10);
});
t("accel (c2): under pressure but under 10 MP, or a Bimagus/free-of-cost grant -> no support cast", () => {
  const poor = accelScene([["Keren", 25, 100]], { mp: 5 });
  assert.equal(PR.freeSupportSpell(poor.api, { maxMp: 10, sourceLabel: "Acceleration" }), null);
  const rich = accelScene([["Keren", 25, 100]]);
  assert.equal(PR.freeSupportSpell(rich.api, { maxMp: 70, sourceLabel: "Bimagus", freeOfCost: true }), null);
});
t("accel (d): party healthy -> follow-up is the damage spell (Lux), not Heal", () => {
  const { api, me } = accelScene([["Zarg", 122, 122], ["Keren", 100, 100]], { mp: 60 });
  assert.equal(PR.freeSupportSpell(api, { maxMp: 10, sourceLabel: "Acceleration" }), null);
  const b = PB.bestDamagingSpell(api, me.actorDoc, [], 10, { sourceLabel: "Acceleration" });
  assert.equal(b?._name, "Lux");
  assert.equal(b.targetUuids.length, 1);   // 10 MP covers one target
});
t("accel (e): never a Servant, never an already-accelerated target, no recast while it runs", () => {
  const sv = accelScene([["Zarg", 122, 122, { servant: true }], ["Keren", 100, 100]]);
  sv.api.followUpEv = (d) => (d.name === "Zarg" ? { ev: 99, how: "attack" } : { ev: 33, how: "spell" });
  const b = PR.PROFILES.Hina.policy(sv.api);
  assert.equal(b?._name, "Acceleration");
  assert.ok(!b.targetUuids.includes("tok.Zarg"), "Servant targeted");
  const run = accelScene([["Zarg", 122, 122], ["Keren", 100, 100]]);
  run.api.hasAe = (d) => d.name === "Zarg";
  assert.notEqual(PR.PROFILES.Hina.policy(run.api)?._name, "Acceleration");
});
t("accel guards: a nearly dead foe field, or a cast within the cooldown, skips Acceleration (Bimagus instead)", () => {
  const weak = accelScene([["Zarg", 122, 122]], { twoFoes: false });
  weak.api.foes()[0].actorDoc.system.props.current_hp = 50;
  assert.equal(PR.PROFILES.Hina.policy(weak.api)?._name, "Bimagus");
  const cd = accelScene([["Zarg", 122, 122]], { twoFoes: false });
  cd.api.round = 3;
  cd.api.budgetSpent = (r, k) => (r === 2 && k === "acceleration" ? 1 : 0);
  assert.equal(PR.PROFILES.Hina.policy(cd.api)?._name, "Bimagus");
  cd.api.round = 5;
  assert.equal(PR.PROFILES.Hina.policy(cd.api)?._name, "Acceleration");
});


// ── Crystal Round + waste fixes (2026-11-29) ────────────────────────────────
const SR = await import("./support-value.js");
const noteOff = () => { const n = SimMode.note; SimMode.note = () => {}; return () => { SimMode.note = n; }; };

t("Bimagus: no budget / overcharge combination ever plans the same spell twice", () => {
  const { api } = hinaApi();
  for (const b of [30, 40, 50, 60, 70, 90]) for (const oc of [null, { maxMp: 30, dmgPer10: 5 }]) {
    const plan = api.planDouble(b, oc);
    if (plan?.second) assert.notEqual(plan.second.item.name, plan.first.item.name, `budget ${b}`);
  }
});
t("Bimagus encore frame: the second spell is never the first (remembered), and fits the grant cap", () => {
  const { api, me } = hinaApi(122);
  const off = noteOff();
  const first = PB.bestDamagingSpell(api, me.actorDoc, [], 70, { freeOfCost: true, sourceLabel: "Bimagus" });
  me.actorDoc.effects = [{ name: "Bimagus Encore", disabled: false }];
  const second = PB.bestDamagingSpell(api, me.actorDoc, [], 20, { freeOfCost: true, sourceLabel: "Bimagus Encore" });
  off();
  assert.ok(first && second);
  assert.notEqual(first._name, second._name);
});
t("Hina with only ONE damaging spell does not declare Bimagus (no valid pair)", () => {
  const { api, me } = hinaApi(122);
  me.actorDoc.items = [LUX, HEAL, BIMAGUS, CATACLYSM, ACCEL];
  api.hasAe = () => true;
  assert.equal(PR.PROFILES.Hina.policy(api)?._name, "Lux");
});

function crystalScene({ hurt = null, safe = true, gorger = null } = {}) {
  const hina = dc("hina", hinaDoc(122), "party");
  const blDoc = { uuid: "Actor.blanche", name: "Blanche", effects: [], items: [HEAL], system: { props: { current_mp: 60, max_mp: 80, current_hp: 140, max_hp: 150 } } };
  const blanche = dc("blanche", blDoc, "party");
  const keren = dc("keren", { uuid: "Actor.keren", name: "Keren", effects: [], items: [], system: { props: { current_mp: 60, max_mp: 80, current_hp: 100, max_hp: 100 } } }, "party");
  const zarg = pc("Zarg", hurt ?? 122, 122);
  const crystal = dc("crystal", dragonDoc(), "enemy");
  crystal.turnsPerRound = safe ? 0 : 1; crystal.turnsRemaining = safe ? 0 : 1;
  const combatants = [hina, blanche, keren, zarg, crystal, ...(gorger ? [gorger] : [])];
  const director = { dCombat: { round: 40 + (uid++), combatants } };
  const apiOf = (who) => { const a = PB.makePolicyApi(director, { tokenId: who.tokenId }, who, []); a.affinityOf = affOf(DRAGON_AFF); a.hasAe = () => false; a.followUpEv = ZARG_EV; return a; };
  return { hina, blanche, keren, zarg, director, apiOf };
}
t("safe round: Hina plans Bimagus on the foe and casts no Acceleration; the control round does Acceleration", () => {
  const off = noteOff();
  const s = crystalScene();
  const b = PR.PROFILES.Hina.policy(s.apiOf(s.hina));
  assert.equal(b?._name, "Bimagus");
  assert.equal(s.apiOf(s.hina).safeRound(), true);
  const c = crystalScene({ safe: false });
  assert.equal(PR.PROFILES.Hina.policy(c.apiOf(c.hina))?._name, "Acceleration");
  off();
});
t("safe round: with one ally at 20%, exactly ONE healer (Blanche) heals; Hina and Keren attack", () => {
  const off = noteOff();
  const s = crystalScene({ hurt: 24 });   // Zarg 24/122 = 20%
  const outs = [s.blanche, s.hina, s.keren].map((who) => ({ who: who.name, b: PR.PROFILES[who.name].policy(s.apiOf(who)) }));
  off();
  const heals = outs.filter((o) => o.b && /heal|life transference/i.test(o.b._name));
  assert.deepEqual(heals.map((h) => h.who), ["Blanche"]);
  assert.deepEqual(heals[0].b.targetUuids, ["tok.Zarg"]);
  assert.equal(outs.find((o) => o.who === "Hina").b?._name, "Bimagus");
});
t("safe round: an ally at 50% is not healed at all (only at or below 30%)", () => {
  const off = noteOff();
  const s = crystalScene({ hurt: 61 });
  const b = PR.PROFILES.Blanche.policy(s.apiOf(s.blanche));
  off();
  assert.ok(!b || !/heal/i.test(b._name));
});
t("safe round: MP / HP item policies stand down", () => {
  const s = crystalScene({ hurt: 24 });
  assert.equal(PR.mpItemPolicy(s.apiOf(s.zarg)), null);
  assert.equal(PR.hpItemPolicy(s.apiOf(s.hina)), null);
});
t("safeRound(): needs at least one foe, and every foe takes no turns; unknown roster rows count as able to act", () => {
  assert.equal(SR.safeRound([]), false);
  assert.equal(SR.safeRound([{ turnsPerRound: 0, turnsRemaining: 0 }]), true);
  assert.equal(SR.safeRound([{ turnsPerRound: 0 }, { turnsPerRound: 2 }]), false);
  assert.equal(SR.safeRound([{ turnsPerRound: 0, turnsRemaining: 1 }]), false);
  assert.equal(SR.safeRound([{}]), false);
});

const GORGER = () => ({ ...dc("gorger", { uuid: "Actor.gorger", name: "King Gorger", effects: [], items: [], flags: { [NS]: { isPersistentSummon: true } }, system: { props: { current_hp: 10, max_hp: 200 } } }, "party"), tokenDoc: { flags: { [NS]: {} } } });
t("companion: a no-damage companion is not a support target, a hurt PC is healed instead", () => {
  const s = crystalScene({ safe: false, gorger: GORGER() });
  s.director.dCombat.combatants.push(pc("Keren2", 20, 100));
  const { allies } = PB.sides(s.director, { tokenId: "blanche" });
  assert.ok(!allies.some((a) => a.name === "King Gorger"));
  const { api, cast } = healApi(allies);
  assert.ok(PR.teamHealPolicy({})(api));
  assert.ok(!cast[0].includes("gorger"));
  assert.ok(SR.isInconsequential(GORGER()));
  const armed = GORGER(); armed.actorDoc.items = [item("Bite", { skill_type: "Attack", type_damage: "physical" })];
  assert.equal(SR.isInconsequential(armed), false);
});
function protect2(rows, { bl = blanche(150), round = 70 + (uid++) } = {}) {
  const mk = (id, name, hp, flags) => ({ tokenUuid: `tok.${id}`, tokenDoc: { flags: { [NS]: flags ?? {} } }, actorUuid: `Actor.${id}`, name,
    actorDoc: { uuid: `Actor.${id}`, name, effects: [], items: [], flags: { [NS]: flags ?? {} }, system: { props: { current_hp: hp, max_hp: 100 } } }, side: "party", isDefeatedLive: () => false });
  const keren = mk("keren", "Keren", 60), gorger = mk("gorger", "King Gorger", 30, { isPersistentSummon: true });
  const director = { dCombat: { round, combatants: [keren, gorger, { tokenUuid: "tok.blanche", actorUuid: bl.uuid, actorDoc: bl, side: "party", isDefeatedLive: () => false }, { tokenUuid: "tok.d", side: "enemy", isDefeatedLive: () => false }] } };
  const ar = { element: "dark", perTargetResults: rows.map(([id, dmg]) => ({ actorUuid: `Actor.${id}`, tokenUuid: `tok.${id}`, name: id, hit: true, damage: dmg, affinity: "NA" })) };
  const pill = { rowKey: "0", carrierUuid: "Item.protect", carrierName: "Protect", available: true, reactorActorUuid: bl.uuid };
  return decideReactions({ cardReactions: [pill], ar, director, decided: new Set() })[0];
}
t("companion: Protect goes to the hurt PC ahead of a no-damage companion that would also drop", () => {
  const v = protect2([["gorger", 80], ["keren", 80]]);
  assert.equal(v.decision, "apply");
  assert.equal(v.hint?.actorUuid, "Actor.keren");
});
t("companion: Protect for the companion alone is skipped unless the cover is nearly free", () => {
  assert.equal(protect2([["gorger", 80]]).decision, "skip");   // would cost her ~80 of 150
});

t("Potion Rain: skipped when 2 of 3 slots would be wasted (Servant + full HP), taken when 2 of 3 help", () => {
  const mk = (id, hp, servant) => pc(id, hp, 100, { servant });
  const card = (party) => decideReactions({
    cardReactions: [{ rowKey: "0", carrierUuid: "Item.pr", carrierName: "Potion Rain", available: true }],
    ar: { attackerActorRef: party[0].actorDoc, perTargetResults: [] },
    director: { dCombat: { combatants: [...party, { tokenUuid: "tok.d", side: "enemy", isDefeatedLive: () => false }] } }, decided: new Set() })[0].decision;
  assert.equal(card([mk("a", 40, false), mk("b", 1, true), mk("c", 100, false)]), "skip");
  assert.equal(card([mk("a", 40, false), mk("b", 50, false), mk("c", 100, false)]), "apply");
});

const BLEED = { name: "Bleed", disabled: false, system: { tags: ["debuff"] }, changes: [{ key: "heal_receiving_mod_all", value: "-0.5" }] };
const WEAK = { name: "Weak", disabled: false, system: { tags: ["debuff"] }, changes: [{ key: "bonus_mig", value: "-2" }] };
t("Lion Dance: declined for a status that does not matter (Bleed), taken for one that lowers his dice (Weak)", () => {
  const off = noteOff();
  const sick = zargWith([BLEED]);
  assert.equal(PB.bestFreeSkill(danceApi(sick), sick, [], { allowedSkillRefs: ["tag:dance"] }), null);
  const weak = zargWith([BLEED, WEAK]);
  let hint = null;
  const api = danceApi(weak); api.hintPick = (h) => { hint = h; };
  assert.equal(PB.bestFreeSkill(api, weak, [], { allowedSkillRefs: ["tag:dance"] })?._name, "Lion Dance");
  off();
  assert.equal(hint?.label, "Weak");
});
t("Lion Dance: the real authored table (targeting + chain + cure rows) is recognised as cure-only", () => {
  const real = item("Lion Dance", { skill_type: "Active", skill_target: "Self", skill_tags: "dance, managed", effect_table: {
    0: { effect_kind: "targeting" }, 1: { effect_kind: "chain" }, 2: { $deleted: true, effect_kind: "consume_resource" },
    6: { effect_kind: "remove_tagged_ae", filter_tag: "debuff", target_ref: "self" } } });
  assert.equal(PB.selfCleanseOnly(real), "debuff");
});
t("Lion Dance: a damage-tick debuff counts only when it could drop him", () => {
  const burn = { name: "Burn", disabled: false, system: { tags: ["debuff"] }, changes: [], flags: { [NS]: { reactionConfig: { effect_table: { 0: { effect_kind: "deal_damage" } } } } } };
  assert.equal(SR.debuffValue({ effects: [burn] }, "debuff", { hpFraction: 0.9 }).matters, false);
  assert.equal(SR.debuffValue({ effects: [burn] }, "debuff", { hpFraction: 0.2 }).matters, true);
});

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
