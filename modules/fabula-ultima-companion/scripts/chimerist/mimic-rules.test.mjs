/**
 * Spell Mimic rules (mimic-rules.js): tiers, eligibility, DL, memory, the learned copy.
 * Also classifies every monster action in the world export (when it is there) and prints the totals.
 * Run: node mimic-rules.test.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "./mimic-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};

// ── DL and odds (Keren: INS d12 + WLP d10)
eq("dl same", R.dlFor(35, 48), 10);
eq("dl +4", R.dlFor(52, 48), 13);
eq("dl +14", R.dlFor(62, 48), 16);
eq("dl +22", R.dlFor(70, 48), 19);
eq("odds 10", R.passOdds(12, 10, 10), 70);
eq("odds 13", R.passOdds(12, 10, 13), 47);
eq("odds 16", R.passOdds(12, 10, 16), 25);   // 28 sums + the 6-6 and 7-7 criticals

// ── memory
eq("cap SL5", R.capFor(5), 7);
eq("cap SL5 + 2 masteries", R.capFor(5, 2), 11);
eq("cap SL0", R.capFor(0, 1), 0);
eq("ultimate slots", R.slotsOf("Ultimate"), 2);

// ── species
eq("beast base", R.speciesAllowed("BEAST"), true);
eq("demon locked", R.speciesAllowed("Demon"), false);
eq("demon unlocked", R.speciesAllowed("Demon", ["demon", "undead"]), true);
eq("humanoid never", R.speciesGroup("humanoid"), "never");

// ── shapes and costs
eq("cost 30", R.parseCost("30 MP"), { mp: 30, perT: false });
eq("cost xT", R.parseCost("10 x T MP"), { mp: 10, perT: true });
eq("shape three", R.shapeOf("Up to three creature"), "multi");
eq("shape all", R.shapeOf("All Enemy"), "all");

// ── classify: Flame Breath (Hellhound, Beast) as in the world
const flame = { name: "Flame Breath", flags: {}, system: { props: {
  skill_type: "Spell", cost: "30 MP", skill_target: "Up to three creature", damage_bonus: "45", type_damage: "Fire", check_bonus: "5",
  rolled_atr1: "INS", rolled_atr2: "WLP", defense_target_type: "mdef", name: "Flame Breath", on_activate_effect_ref: "",
  effect_table: { 0: { effect_kind: "apply_ae", effect_label: "apply_burn", ae_template_ref: "Burn", target_ref: "hit_action_targets" } },
  reaction_config_table: { 0: { reaction_trigger: "creature_deals_damage", condition_formula: "TRIGGER_IS_SELF == 1 && chance(50)", reaction_effect_ref: "apply_burn", reaction_source_skill: "Flame Breath" } },
  active_effect_config_table: { 0: { active_effect_percent: "50" } }, action_keywords: "pierce",
} } };
const v = R.classify(flame, "BEAST");
eq("flame verdict", [v.learnable, v.kind, v.tier, v.cost, v.hr, v.status, v.slots], [true, "damage", "Greater", "30 x T MP", 35, "Burn", 1]);
const cp = R.buildCopyProps(flame.system.props, v, { attr1: "MIG", attr2: "WLP", description: "<p>x</p>" });
eq("copy numbers", [cp.cost, cp.damage_bonus, cp.check_bonus, cp.rolled_atr1, cp.defense_target_type, cp.class], ["30 x T MP", "35", "0", "MIG", "mdef", "Chimerist"]);
eq("copy keeps the burn pair", [Object.keys(cp.effect_table), Object.keys(cp.reaction_config_table), cp.isReaction], [["0"], ["0"], true]);
eq("copy drops legacy + keywords", [cp.active_effect_config_table, cp.action_keywords], [{}, ""]);
eq("source untouched", flame.system.props.cost, "30 MP");

// ── classify: the flag
const stinger = { name: "Volt Stinger", flags: {}, system: { props: { skill_type: "Active", cost: "10 MP", skill_target: "One Creature", damage_bonus: "55", type_damage: "Bolt",
  effect_table: { 0: { effect_kind: "apply_ae", effect_label: "para", ae_template_ref: "Paralyzed" } } } } };
eq("active on auto", R.classify(stinger, "BEAST").reason, "not_a_spell");
stinger.flags = { [R.MODULE_ID]: { mimic: { mode: "learnable" } } };
const sv = R.classify(stinger, "BEAST");
eq("active opted in", [sv.learnable, sv.tier, sv.cost, sv.hr, sv.status], [true, "Standard", "10 MP", 15, "Paralyzed"]);
flame.flags = { [R.MODULE_ID]: { mimic: { mode: "not" } } };
eq("flag not", R.classify(flame, "BEAST").reason, "flag_not");
eq("humanoid", R.classify({ system: { props: { skill_type: "Spell" } } }, "Humanoid").reason, "humanoid");
const heal = { name: "Mend", system: { props: { skill_type: "Spell", cost: "10 MP", skill_target: "One Creature" } } };
eq("support needs a profile", R.classify(heal, "PLANT").reason, "needs_profile");
heal.flags = { [R.MODULE_ID]: { mimic: { mode: "auto", profile: { tier: "Standard", cost: "10 MP", text: "Recovers 30 HP." } } } };
eq("profile", [R.classify(heal, "PLANT").learnable, R.classify(heal, "PLANT").kind], [true, "profile"]);
const curse = { name: "Curse XL", system: { props: { skill_type: "Spell", cost: "20 MP", skill_target: "Up to three creatures",
  effect_table: { 0: { effect_kind: "apply_ae", effect_label: "a", ae_template_ref: "Slow" }, 1: { effect_kind: "apply_ae", effect_label: "b", ae_template_ref: "Weak" } } } } };
eq("curse XL keeps two", [R.classify(curse, "MONSTER").tier, R.classify(curse, "MONSTER").status, R.classify(curse, "MONSTER").cost], ["Curse", "Slow + Weak", "10 x T MP"]);
eq("every enemy = ultimate", R.classify({ system: { props: { skill_type: "Spell", cost: "20 MP", skill_target: "All Enemy", damage_bonus: "40", type_damage: "Dark" } } }, "MONSTER").slots, 2);

// ── the whole world (optional: skipped when the export is not next to this worktree)
const here = path.dirname(fileURLToPath(import.meta.url));
const EXPORT = path.resolve(here, "../../../../worlds/fabula-ultima-2/_authored-export/actors");
if (fs.existsSync(EXPORT)) {
  const tally = {}; let n = 0;
  for (const f of fs.readdirSync(EXPORT).filter((x) => x.endsWith(".json"))) {
    const a = JSON.parse(fs.readFileSync(path.join(EXPORT, f), "utf8"));
    const p = a.system?.props ?? {};
    if (p.npc_rank === undefined) continue;
    for (const it of a.items ?? []) {
      const q = it.system?.props ?? {};
      if (!/\bMP\b/i.test(String(q.cost ?? "")) && q.skill_type !== "Spell") continue;
      n++;
      const r = R.classify(it, p.species);
      const k = r.learnable ? `learnable:${r.tier}` : `no:${r.reason}`;
      tally[k] = (tally[k] ?? 0) + 1;
    }
  }
  console.log(`world: ${n} MP actions →`, tally);
}

// ── wave 4: hand profiles keep the monster's own rows ──
{
  const enkindle = { name: "Enkindle", flags: { "fabula-ultima-companion": { mimic: { mode: "learnable", profile: { tier: "Standard", cost: "10 MP", damage: "0", keep: ["enkindle_chain", "enkindle_fire_bonus"], text: "x" } } } },
    system: { props: { skill_type: "Spell", cost: "15 MP", skill_target: "One Creature", type_damage: "fire", on_activate_effect_ref: "enkindle_chain",
      effect_table: { 0: { effect_kind: "chain", effect_label: "enkindle_chain", chain_steps: "enkindle_double_burn" },
        1: { effect_kind: "adjust_charges", effect_label: "enkindle_double_burn", target_ref: "action_targets" },
        2: { effect_kind: "adjust_damage", effect_label: "enkindle_fire_bonus" },
        3: { effect_kind: "deal_damage", effect_label: "unused_row" } },
      reaction_config_table: { 0: { reaction_effect_ref: "enkindle_fire_bonus", reaction_trigger: "creature_will_deal_damage" } } } } };
  const v = R.classify(enkindle, "PLANT");
  eq("profile verdict", [v.learnable, v.kind, v.tier], [true, "profile", "Standard"]);
  eq("closure follows chain steps", [...R.keptClosure(enkindle.system.props.effect_table, ["enkindle_chain"])].sort(), ["enkindle_chain", "enkindle_double_burn"]);
  const c = R.buildCopyProps(enkindle.system.props, v, {});
  eq("kept rows (not the unused one)", Object.values(c.effect_table).map((r) => r.effect_label).sort(), ["enkindle_chain", "enkindle_double_burn", "enkindle_fire_bonus"]);
  eq("its reaction comes along", Object.values(c.reaction_config_table).length, 1);
  eq("on activate kept", c.on_activate_effect_ref, "enkindle_chain");
  eq("damage 0 Fire still a damage spell", [c.damage_bonus, c.type_damage, c.isOffensiveSpell], ["0", "fire", true]);
  const float = { name: "Float", flags: { "fabula-ultima-companion": { mimic: { mode: "learnable", profile: { tier: "Curse", cost: "10 MP", legacy: true, support: true, text: "x" } } } },
    system: { props: { skill_type: "Spell", cost: "10 MP", skill_target: "One Creature", active_effect_config_table: { 0: { active_effect_id: "abc", active_effect_target: "target" } } } } };
  const fc = R.buildCopyProps(float.system.props, R.classify(float, "ELEMENTAL"), {});
  eq("legacy table kept", Object.keys(fc.active_effect_config_table).length, 1);
  eq("support: no check, not offensive", [fc.isCheck, fc.isOffensiveSpell, fc.defense_target_type], [false, false, ""]);
  const plain = R.buildCopyProps(float.system.props, { learnable: true, kind: "status", tier: "Curse", cost: "10 MP", status: "", slots: 1 }, {});
  eq("no profile: legacy table dropped as before", Object.keys(plain.active_effect_config_table).length, 0);
}

// ── wave 4 fix: a rider aimed at a save pool lands on the hit targets
{
  const charm = { name: "Charm", system: { props: { skill_type: "Spell", cost: "10 MP", skill_target: "One Enemy",
    effect_table: { 0: { effect_kind: "save_check", effect_label: "ch_save" }, 1: { effect_kind: "apply_ae", effect_label: "ch_apply", ae_template_ref: "Charmed", target_ref: "save_failed_targets" } } } } };
  const v = R.classify(charm, "DEMON");
  const c = R.buildCopyProps(charm.system.props, v, {});
  eq("Charm: Curse, rider only", [v.kind, v.status, Object.values(c.effect_table).length], ["status", "Charmed", 1]);
  eq("Charm: lands on hit targets", Object.values(c.effect_table)[0].target_ref, "hit_action_targets");
  eq("source untouched", charm.system.props.effect_table[1].target_ref, "save_failed_targets");
  const hit = { name: "Lux Finis", system: { props: { skill_type: "Spell", cost: "30 x T MP", skill_target: "Up to three creatures", damage_bonus: "62", type_damage: "light",
    effect_table: { 0: { effect_kind: "apply_ae", effect_label: "lf", ae_template_ref: "Blind", target_ref: "hit_action_targets" } } } } };
  eq("a hit-target rider is unchanged", Object.values(R.buildCopyProps(hit.system.props, R.classify(hit, "UNDEAD"), {}).effect_table)[0].target_ref, "hit_action_targets");
}

// ── wave 4 review (user 12-03): rider caps, profile slots, spared ranks
{
  eq("cap: damage spell 50", R.riderCap({ tier: "Greater", shape: "one", status: "Disarmed" }), 50);
  eq("cap: hard control 25", R.riderCap({ tier: "Standard", shape: "one", status: "Paralyzed" }), 25);
  eq("cap: every enemy 25", R.riderCap({ tier: "Ultimate", shape: "all", status: "Wet" }), 25);
  eq("cap: one-target Curse none", R.riderCap({ tier: "Curse", shape: "one", status: "Charmed" }), null);
  eq("cap: several-target Curse hard 25", R.riderCap({ tier: "Curse", shape: "all", status: "Petrify" }), 25);
  eq("cap: ally spell none", R.riderCap({ tier: "Curse", shape: "one", status: "Flying", support: true }), null);
  eq("chance blank → cap", R.capChance("", 25), "25");
  eq("chance number min", [R.capChance("80", 50), R.capChance("30", 50)], ["50", "30"]);
  eq("chance formula wrapped", R.capChance("min(75, 25 + CUR_MP)", 25), "min(25, min(75, 25 + CUR_MP))");
  const spin = { name: "Rock Spin", system: { props: { skill_type: "Spell", cost: "-", skill_target: "All Enemies", damage_bonus: "25", type_damage: "earth",
    effect_table: { 0: { effect_kind: "apply_ae", effect_label: "rider_0", ae_template_ref: "Petrify", ae_chance_percent: "100", target_ref: "hit_action_targets" } } } } };
  eq("Rock Spin rider 25%", Object.values(R.buildCopyProps(spin.system.props, R.classify(spin, "BEAST"), {}).effect_table)[0].ae_chance_percent, "25");
  const breath = { name: "Flame Breath", system: { props: { skill_type: "Spell", cost: "30 MP", skill_target: "Up to three creature", damage_bonus: "45", type_damage: "fire",
    effect_table: { 0: { effect_kind: "apply_ae", effect_label: "b", ae_template_ref: "Burn", target_ref: "hit_action_targets" } } } } };
  eq("Flame Breath rider 50%", Object.values(R.buildCopyProps(breath.system.props, R.classify(breath, "BEAST"), {}).effect_table)[0].ae_chance_percent, "50");
  const lux = { name: "Lux Finis", system: { props: { skill_type: "Spell", cost: "30 x T MP", skill_target: "Up to three creatures", damage_bonus: "62", type_damage: "light",
    effect_table: { 0: { effect_kind: "apply_ae", effect_label: "lf", ae_template_ref: "Blind", condition_formula: "CRIT == 1", target_ref: "hit_action_targets" } } } } };
  eq("critical-only rider untouched", Object.values(R.buildCopyProps(lux.system.props, R.classify(lux, "UNDEAD"), {}).effect_table)[0].ae_chance_percent, undefined);
  const charm = { name: "Charm", system: { props: { skill_type: "Spell", cost: "10 MP", skill_target: "One Enemy",
    effect_table: { 0: { effect_kind: "apply_ae", effect_label: "c", ae_template_ref: "Charmed", target_ref: "action_targets" } } } } };
  eq("one-target Curse keeps its chance", Object.values(R.buildCopyProps(charm.system.props, R.classify(charm, "DEMON"), {}).effect_table)[0].ae_chance_percent, undefined);
  const gaze = { name: "Death Gaze", flags: { "fabula-ultima-companion": { mimic: { profile: { tier: "Greater", cost: "40 MP", damage: null, keep: ["dg_gaze"], slots: 2 } } } },
    system: { props: { skill_type: "Spell", skill_target: "One Enemy" } } };
  eq("Death Gaze takes 2 slots", R.classify(gaze, "MONSTER").slots, 2);
  const gravis = { name: "Gravis Alta", flags: { "fabula-ultima-companion": { mimic: { profile: { tier: "Ultimate", cost: "40 MP", keep: ["gv_dmg"], spare: ["champion"] } } } },
    system: { props: { skill_type: "Spell", skill_target: "All Enemies", effect_table: { 0: { effect_kind: "deal_damage", effect_label: "gv_dmg", damage_amount: "floor(CUR_HP * 0.5)", target_ref: "action_targets" } } } } };
  const gc = R.buildCopyProps(gravis.system.props, R.classify(gravis, "UNDEAD"), {});
  eq("Gravis spares champions", Object.values(gc.effect_table)[0].damage_amount, "(floor(CUR_HP * 0.5)) * (1 - RANK_IS_CHAMPION)");
  eq("Gravis source untouched", gravis.system.props.effect_table[0].damage_amount, "floor(CUR_HP * 0.5)");
  const turb = { name: "Turbulence Wind", flags: { "fabula-ultima-companion": { mimic: { profile: { tier: "Curse", cost: "10 x T MP", status: "Turbulence", legacy: true } } } },
    system: { props: { skill_type: "Spell", skill_target: "All Enemies", active_effect_config_table: { 0: { active_effect_id: "x", active_effect_percent: "100" } } } } };
  eq("legacy Turbulence capped 25", R.buildCopyProps(turb.system.props, R.classify(turb, "BEAST"), {}).active_effect_config_table[0].active_effect_percent, "25");
  eq("legacy source untouched", turb.system.props.active_effect_config_table[0].active_effect_percent, "100");
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
