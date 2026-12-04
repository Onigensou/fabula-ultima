// To-do 28 (2026-11-30): Beowulf, Rocket Punch, Therion Ripper + the two Mutant skills.
// Pure document builders, shared by bin/_build-unarmed-gear.js (the world write) and the
// runner check. No I/O here.
const NS = "fabula-ultima-companion";
const IDS = {
  stash: "t6E3CQ0pGxwLgXrn", mutant: "RPW1zE4rZtURSVIF",
  weapons: {
    beowulf: { world: "Bu3U5MhkxzFhZjRa", stash: "OflZW9T7HLAwH0pR", passive: "BeowulfPassive01", stashPassive: "BeowulfPassive02" },
    rocket:  { world: "5CjAC78JMmlcO744", stash: "8GIkF0OZkGmdtMy5", passive: "RocketPunchPsv01", stashPassive: "RocketPunchPsv02" },
    therion: { world: "7Qc6YoHblezkuamj", stash: "ZhaJaDGmIZhKE2Ce", passive: "TherionRipPsv001", stashPassive: "TherionRipPsv002" },
  },
  hatchetPassive: "ppwCoA4hBGjTP15q", hatchetStash: "rt3xLYCXfYOaMhND",
  akro: { world: "Usk1AJGhBbHVbEVf", mutant: "UCs8Y4yReCA3LWSa" },
  greater: { world: "QKEsByx8YcbNIhlE", mutant: "rGYh1PYOtCfNykoY" },
};

const RANGE_LINK = '<a class="content-link" data-uuid="JournalEntry.Fcq1HgCEh3jxxELa" data-id="Fcq1HgCEh3jxxELa" data-type="JournalEntry">Ranged</a>';
const ROCKET_TEXT = `<ul><li><p>Can perform ${RANGE_LINK} Attacks.</p></li><li><p>After attacking, you may <strong>unequip</strong> this weapon to perform the <strong>【Equipment】</strong> action as a <strong>Free Action</strong>. This action cannot re-equip it.</p></li></ul>`;

const row = (o) => ({ condition_formula: "", reaction_action_intent: "", reaction_action_kind: "", reaction_action_target: "",
  reaction_cause_filter: "", reaction_damage_source: "", reaction_effect_ref: "", reaction_max_per_round: "", reaction_max_scope: "",
  reaction_origin_filter: "", reaction_ownership: "", reaction_passive_mode: "on", reaction_passive_target: "",
  reaction_requires_weapon_used: false, reaction_resource_filter: "", reaction_responder: "", reaction_source: "self",
  reaction_source_skill: "", reaction_status_filter: "", reaction_subject_kind: "", reaction_trigger: "", requires_skill: "", ...o });
const table = (arr) => Object.fromEntries(arr.map((r, i) => [String(i), r]));

const PASSIVES = {
  beowulf: {
    effects: [{ damage_amount: "5", damage_operation: "add", damage_stage: "outgoing", effect_kind: "adjust_damage", effect_label: "beowulf_dmg" }],
    rows: [row({ condition_formula: "TARGET_SPECIES_IS_MONSTER == 1 && DAMAGE_IS_HP == 1", reaction_effect_ref: "beowulf_dmg", reaction_requires_weapon_used: true, reaction_trigger: "creature_will_deal_damage" })],
  },
  rocket: {
    effects: [
      { chain_steps: "rp_unequip,rp_equip", effect_kind: "chain", effect_label: "rp_launch", menu_label: "Rocket Punch",
        menu_description: "Unequip Rocket Punch to perform the Equipment action as a Free Action." },
      { effect_kind: "hide_item", effect_label: "rp_unequip", hide_item_until: "action" },
      { action_ref: "equipment", effect_kind: "free_action", effect_label: "rp_equip" },
    ],
    rows: [row({ condition_formula: "CARRIER_WEAPON_ATTACK_DONE == 1", reaction_effect_ref: "rp_launch", reaction_passive_mode: "ask", reaction_trigger: "creature_completes_attack" })],
  },
  therion: {
    effects: [{ damage_amount: "SL_AKROMORPHOSIS", damage_operation: "add", damage_stage: "outgoing", effect_kind: "adjust_damage", effect_label: "ripper_dmg" }],
    rows: [row({ condition_formula: "SL_AKROMORPHOSIS >= 1 && DAMAGE_IS_HP == 1", reaction_effect_ref: "ripper_dmg", reaction_requires_weapon_used: true, reaction_trigger: "creature_will_deal_damage" })],
  },
};

/** A contained passive: the Forest Hatchet (Passive) document with this weapon's identity and rows. */
function passive(key, base, { id, masterId, weapon }) {
  const d = JSON.parse(JSON.stringify(base));
  const spec = PASSIVES[key];
  d._id = id; d.name = `${weapon.name} (Passive)`; d.img = weapon.img; d.sort = 0;
  d.system.container = weapon._id; d.system.uniqueId = masterId;
  const p = d.system.props;
  p.name = d.name;
  const desc = key === "rocket" ? ROCKET_TEXT : weapon.system.props.description;
  p.description = desc; p.skill_description = desc;
  p.effect_table = table(spec.effects); p.reaction_config_table = table(spec.rows);
  return d;
}

const setFlag = (d, k, v) => { d.flags = { ...d.flags, [NS]: { ...(d.flags?.[NS] ?? {}), [k]: v } }; return d; };

/** The weapon document itself: text + flags (world item or any copy of it). */
function weaponDoc(key, doc) {
  const d = JSON.parse(JSON.stringify(doc));
  if (key === "rocket") { d.system.props.description = ROCKET_TEXT; setFlag(d, "rangeChoice", true); }
  if (key === "therion") setFlag(d, "followsUnarmed", true);
  return d;
}

// ── Mutant ───────────────────────────────────────────────────────────────
const CATEGORIES = ["Arcane", "Bow", "Dagger", "Firearm", "Flail", "Heavy", "Spear", "Sword", "Thrown"];
const RANGED = new Set(["Bow", "Firearm", "Thrown"]);
function ae(id, name, img, changes, { description = "", transfer = false } = {}) {
  return { _id: id, name, img, type: "base", changes, description, disabled: false, transfer, origin: null, sort: 0, statuses: [],
    system: { tags: [] }, tint: "#ffffff",
    duration: { combat: null, rounds: null, seconds: null, startRound: null, startTime: null, startTurn: null, turns: null },
    flags: transfer ? {} : { [NS]: { crossScene: false } } };
}
const akroAe = (c) => `Akromorphosis: ${c}`;
const GUARD = "Greater Akromorphosis: Guard";

function akromorphosis(doc) {
  const d = JSON.parse(JSON.stringify(doc)), p = d.system.props;
  const ref = (c) => `ak_${c.toLowerCase()}`;
  const guards = (c) => c === "Flail" || c === "Spear";
  const effects = [
    { effect_kind: "open_action_menu", effect_label: "ak_menu", menu_title: "Akromorphosis", menu_subtitle: "Your unarmed strikes belong to this Category until your next turn.",
      menu_option_labels: CATEGORIES.join("|"), menu_option_refs: CATEGORIES.map(ref).join(","), menu_pick_count: "1",
      menu_option_descriptions: CATEGORIES.map((c) => (RANGED.has(c) ? "Ranged weapon." : "Melee weapon.")).join("|"),
      menu_label: "Akromorphosis", menu_description: "Choose a Category for your unarmed strikes." },
    ...CATEGORIES.map((c) => ({ chain_steps: guards(c) ? `ak_drop, ${ref(c)}_on, ak_guard` : `ak_drop, ${ref(c)}_on`, effect_kind: "chain", effect_label: ref(c) })),
    { ae_template_ref: [...CATEGORIES.map(akroAe), GUARD].join(", "), count: "all", effect_kind: "remove_ae", effect_label: "ak_drop", on_empty: "skip", target_ref: "self" },
    ...CATEGORIES.map((c) => ({ ae_duplicate_mode: "replace", ae_duration_rounds: "1", ae_template_ref: akroAe(c), effect_kind: "apply_ae", effect_label: `${ref(c)}_on`, target_ref: "self" })),
    { ae_duplicate_mode: "replace", ae_duration_rounds: "1", ae_template_ref: GUARD, condition_formula: "HAS_SKILL_GREATER_AKROMORPHOSIS == 1", effect_kind: "apply_ae", effect_label: "ak_guard", target_ref: "self" },
    { damage_amount: "6 + SL * 2", damage_operation: "add", damage_stage: "outgoing", effect_kind: "adjust_damage", effect_label: "ak_dmg" },
    { accuracy_amount: "SL", accuracy_operation: "add", effect_kind: "adjust_accuracy", effect_label: "ak_acc" },
  ];
  p.isReaction = true;
  p.effect_table = table(effects);
  p.reaction_config_table = table([
    row({ reaction_effect_ref: "ak_menu", reaction_passive_mode: "ask", reaction_trigger: "turn_start" }),
    row({ condition_formula: "USED_WEAPON_IS_UNARMED == 1 && DAMAGE_IS_HP == 1", reaction_effect_ref: "ak_dmg", reaction_trigger: "creature_will_deal_damage" }),
    row({ condition_formula: "USED_WEAPON_IS_UNARMED == 1", reaction_action_kind: "Attack", reaction_effect_ref: "ak_acc", reaction_passive_target: "self", reaction_trigger: "creature_performs_action" }),
  ]);
  d.effects = [
    ...CATEGORIES.map((c, i) => ae(`AkromorphCat000${i}`, akroAe(c), d.img, [{ key: "unarmed_category", mode: 0, priority: 20, value: c.toLowerCase() }],
      { description: `<p>Your unarmed strikes belong to the <strong>${c.toLowerCase()}</strong> Category.</p>` })),
    ae("AkromorphGuard00", GUARD, d.img, [{ key: "bonus_defense", mode: 2, priority: 20, value: "2" }], { description: "<p><strong>+2</strong> Defense.</p>" }),
  ];
  return d;
}

function greaterAkromorphosis(doc) {
  const d = JSON.parse(JSON.stringify(doc)), p = d.system.props;
  p.isReaction = true;
  p.effect_table = table([
    { damage_amount: "5", damage_operation: "add", damage_stage: "outgoing", effect_kind: "adjust_damage", effect_label: "ga_multi" },
    { damage_amount: "5", damage_operation: "add", damage_stage: "outgoing", effect_kind: "adjust_damage", effect_label: "ga_armor" },
  ]);
  const unarmed = "USED_WEAPON_COUNTS_AS_UNARMED == 1";
  p.reaction_config_table = table([
    row({ condition_formula: `${unarmed} && (UNARMED_CATEGORY_IS_BOW + UNARMED_CATEGORY_IS_SWORD) >= 1 && ACTION_TARGET_COUNT >= 2 && DAMAGE_IS_HP == 1`, reaction_effect_ref: "ga_multi", reaction_trigger: "creature_will_deal_damage" }),
    row({ condition_formula: `${unarmed} && (UNARMED_CATEGORY_IS_FIREARM + UNARMED_CATEGORY_IS_HEAVY) >= 1 && (TARGET_SPECIES_IS_CONSTRUCT + TARGET_HAS_SHIELD + TARGET_HAS_MARTIAL_ARMOR) >= 1 && DAMAGE_IS_HP == 1`, reaction_effect_ref: "ga_armor", reaction_trigger: "creature_will_deal_damage" }),
  ]);
  d.effects = [ae("GreaterAkromorf0", "Greater Akromorphosis", d.img, [
    { key: "unarmed_targets_insight", mode: 0, priority: 20, value: "arcane, brawling, dagger, thrown" },
    { key: "unarmed_reach_flying", mode: 0, priority: 20, value: "flail, spear" },
  ], { transfer: true })];
  return d;
}

/**
 * Every document of the job. `get(id)` = a world item, `sub(actorId, id)` = an actor's item.
 * Returns { world: [doc], embedded: { actorId: [doc] } }: full documents, new or replaced.
 */
function build({ get, sub }) {
  const out = { world: [], embedded: { [IDS.stash]: [], [IDS.mutant]: [] } };
  for (const key of Object.keys(PASSIVES)) {
    const w = IDS.weapons[key];
    const weapon = weaponDoc(key, get(w.world)), copy = weaponDoc(key, sub(IDS.stash, w.stash));
    out.world.push(weapon, passive(key, get(IDS.hatchetPassive), { id: w.passive, masterId: w.passive, weapon }));
    out.embedded[IDS.stash].push(copy, passive(key, sub(IDS.stash, IDS.hatchetStash), { id: w.stashPassive, masterId: w.passive, weapon: copy }));
  }
  out.world.push(akromorphosis(get(IDS.akro.world)), greaterAkromorphosis(get(IDS.greater.world)));
  out.embedded[IDS.mutant].push(akromorphosis(sub(IDS.mutant, IDS.akro.mutant)), greaterAkromorphosis(sub(IDS.mutant, IDS.greater.mutant)));
  return out;
}

module.exports = { IDS, build };
