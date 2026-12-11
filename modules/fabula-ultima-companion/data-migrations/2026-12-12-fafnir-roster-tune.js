/**
 * Data migration — Fafnir Castle roster checkup (user 2026-12-11/12).
 * ---------------------------------------------------------------------------
 *  Damage raise (party L49, mean HP ~158: Valley pressure ratio plus a bit):
 *    Dire Orc      Skull Splitter 58 -> 72, Cleaver 38 -> 52
 *    Dragon Guard  Saber 44 -> 58, Flame Breath 30 -> 40
 *    Succubus      Draining Kiss 48 -> 62, Rake 34 -> 44 (text: no longer "light")
 *    Imp           Pitchfork 43 -> 52 (text: no longer "light")
 *    Iron Colossus Siege Fist 34 -> 44, Grinding Quake 20 -> 26, Seismic Stomp 16 -> 22
 *  AI / kit:
 *    Succubus   Charm priority 9 -> 6, cooldown 2 -> 0 (shares the pick with Draining Kiss, ~60/40)
 *    Dire Orc   War Howl now deals light Air damage to all (vs MDEF, HR+20) + Shaken; MP gate 50 -> 51%
 *               so it howls once per fight (40 MP, cost 20: at 50% it howled twice in a row)
 *    Dragon Guard  Suppressing Sweep (placeholder) -> Halberd Sweep: free, up to two, HR+36 + Slow,
 *               mixed in with Saber, aims at creatures not yet Slow
 *  Iron Colossus rework:
 *    New actor Iron Scrap Pile (spawns in its encounter rows): 1500 max HP, starts at 375 (25%),
 *    DEF 6 / MDEF 6, VU to all nine elements, does nothing. At the start of the conflict a locked
 *    Reassemble bar starts (12 points = 1.2 rounds) that heals the pile 75% of its max HP in step
 *    with the fill (gauge_regen_pct): untouched, it is exactly full when the bar is (user 12-12).
 *    Full bar -> Reassemble: transform_into Iron Colossus on the same spot, same HP %.
 *    Iron Colossus: 900 HP, DEF 16 / MDEF 8, VU Bolt + Earth (Physical / Earth RS dropped),
 *    Arcane EF 150, + Auto Protect (declared attacks on its allies land on it; hit-all and
 *    random moves do not) + Riveted Plating (25% less damage).
 *  Encounter table: Iron Colossus -> Iron Scrap Pile in every row; row 15 cut to
 *    Death Gazer, Iron Scrap Pile, Succubus.
 *
 * World actors only (encounters spawn from them). Idempotent. Foundry V12.
 */

export const key = "2026-12-12-fafnir-roster-tune";
export const description = "Fafnir Castle roster: damage raise, Charm/War Howl/Halberd Sweep AI, Iron Colossus rework (Iron Scrap Pile -> Reassemble, Auto Protect, Riveted Plating), encounter rows.";

const M = "fabula-ultima-companion";
const FLAG = "fafnirRoster";

const ID = {
  orc: "rftRuHZwWx5SiNpH", guard: "tJCXrTtfLkrN9E57", succubus: "bnem1vdA6Bv3mBVx",
  imp: "wjGqTFMH0Z7yZkZt", colossus: "FLy3XRr40wNRmYxV",
};
const ENCOUNTER_TABLE = "hpCzLw5RI4wQNtF7";
const SCRAP_NAME = "Iron Scrap Pile";
// Placeholder look until the scrap sprite lands: the Colossus art, darkened.
const SCRAP_TINT = "#6e6a66";

const DONOR = {
  active:  { actor: "STmBv9N66tZxSNCx", item: "0v5EYWSTa4pdAU8U" },
  passive: { actor: "706pcXzVf41lQNI2", item: "EoJQS2IrAOqNieL3" },
};

// ── Text (Genshin style; statuses + keywords explained by their hover links) ─
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry" data-tooltip="Journal Entry">${label}</a>`;
const DT = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item" data-tooltip="Item">${label}</a>`;
const EL = {
  physical: DT("XpKZuGo3VmT0TlTu", "Physical"), dark: DT("vKU8UYT6DBhgOjtE", "Dark"), air: DT("imkMQLnCLaFbaS6Y", "Air"),
};
const ST = { shaken: J("ImFKpNNGjstom7Q9", "Shaken"), slow: J("HHmYmj7xffQMqtzT", "Slow"), trigger: J("P7eaFojxra2gTRTG", "Trigger") };
const P = (...ps) => ps.map((p) => `<p>${p}</p>`).join("");
const trig = (t) => `<ul><li><p>${ST.trigger}&nbsp;${t}</p></li></ul>`;

// ── 1. Damage + text per existing item ───────────────────────────────────────
const ITEM_EDITS = [
  { actor: ID.orc, name: "Skull Splitter", props: { damage_bonus: "72" } },
  { actor: ID.orc, name: "Cleaver", props: { damage_bonus: "52" } },
  { actor: ID.orc, name: "War Howl", props: {
      isCheck: true, rolled_atr1: "MIG", rolled_atr2: "WLP", check_bonus: "5", damage_bonus: "20",
      type_damage: "air", defense_target_type: "mdef",
      description: P(`The Dire Orc bellows. Deal <strong>light</strong> ${EL.air}&nbsp;damage to all enemies and inflict ${ST.shaken}.`),
    } },
  { actor: ID.guard, name: "Saber", props: { damage_bonus: "58" } },
  { actor: ID.guard, name: "Flame Breath", props: { damage_bonus: "40" } },
  { actor: ID.guard, name: "Suppressing Sweep", rename: "Halberd Sweep", props: {
      name: "Halberd Sweep", cost: "-", damage_bonus: "36",
      description: P(`Deal ${EL.physical}&nbsp;damage to up to two creatures. Each creature hit suffers ${ST.slow}.`),
    } },
  { actor: ID.succubus, name: "Draining Kiss", props: { damage_bonus: "62" } },
  { actor: ID.succubus, name: "Rake", props: {
      damage_bonus: "44", description: P(`Deal ${EL.dark}&nbsp;damage to one creature.`),
    } },
  { actor: ID.imp, name: "Pitchfork", props: {
      damage_bonus: "52", description: P(`Deal ${EL.physical}&nbsp;damage to one creature.`),
    } },
  { actor: ID.colossus, name: "Siege Fist", props: { damage_bonus: "44" } },
  { actor: ID.colossus, name: "Grinding Quake", props: { damage_bonus: "26" } },
  { actor: ID.colossus, name: "Seismic Stomp", props: { damage_bonus: "22" } },
];

// ── 2. AI rows (by action name) ──────────────────────────────────────────────
const AI_EDITS = [
  { actor: ID.succubus, name: "Charm", set: { action_pattern_priority: "6", action_pattern_cooldown: "0" } },
  { actor: ID.orc, name: "War Howl", set: { action_pattern_condition: "mp", action_pattern_string: "",
      action_pattern_value_1: "51", action_pattern_value_2: "100" } },
  { actor: ID.guard, name: "Suppressing Sweep", set: { action_pattern_name: "Halberd Sweep", action_pattern_condition: "enemy_lacks_status",
      action_pattern_string: "Slow", action_pattern_value_1: "0", action_pattern_value_2: "100", action_pattern_priority: "4",
      action_pattern_target_focus: "status_avoid", action_pattern_focus_status: "Slow" } },
];

// ── 3. Iron Colossus ─────────────────────────────────────────────────────────
// affinity_1..9 = physical, air, bolt, dark, earth, fire, ice, light, poison
const COLOSSUS_PROPS = Object.freeze({
  max_hp: "900", current_hp: "900", def_mod: "+10", defense: 16,
  affinity_1: "NA", affinity_3: "VU", affinity_5: "VU", arcane_ef: "150",
});
const RIVETED_AE = {
  name: "Riveted Plating", img: "icons/svg/shield.svg", disabled: false, transfer: false,
  flags: { [M]: { [FLAG]: "riveted" } },
  changes: [{ key: "damage_receiving_percentage_all", value: "25", mode: 2, priority: 20 }],
};
const rx = (o) => ({ $deleted: false, condition_formula: "", reaction_source: "", reaction_source_skill: "",
  reaction_passive_mode: "force", reaction_effect_ref: "", reaction_trigger: "", ...o });
const fx = (o) => ({ $deleted: false, condition_formula: "", ...o });
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));

const COLOSSUS_SKILLS = [
  { donor: "passive", list: "passive", props: {
      name: "Auto Protect", skill_type: "Passive",
      description: P("Attacks aimed at the Iron Colossus's allies hit the Iron Colossus instead.",
        "Moves that hit everyone, or pick their targets at random, are not redirected."),
      on_activate_effect_ref: "",
      reaction_config_table: table([rx({ reaction_trigger: "creature_targeted_by_action", reaction_source: "ally",
        reaction_action_intent: "harmful", reaction_effect_ref: "ap_root",
        condition_formula: "ACTION_TARGET_TEXT_IS_ALL == 0 && ACTION_TARGET_TEXT_IS_RANDOM == 0" })]),
      effect_table: table([
        fx({ effect_label: "ap_root", effect_kind: "redirect_target", target_ref: "ap_incoming", destination_ref: "ap_self", rebuild_card: true, on_empty: "abort", redirect_merge: true }),
        fx({ effect_label: "ap_self", effect_kind: "targeting", candidate_source: "self", count: "1", mode: "exact", auto_confirm_when_obvious: true, skip_when_passive: true, iteration_mode: "together" }),
        fx({ effect_label: "ap_incoming", effect_kind: "targeting", candidate_source: "action_targets", mode: "all", exclude_self: true, auto_confirm_when_obvious: true, skip_when_passive: true, iteration_mode: "together" }),
      ]),
    } },
  { donor: "passive", list: "passive", props: {
      name: "Riveted Plating", skill_type: "Passive",
      description: P("The Iron Colossus takes 25% less damage."),
    } },
];

// ── 4. Iron Scrap Pile ───────────────────────────────────────────────────────
const SCRAP_KIT_DROP = ["Siege Fist", "Grinding Quake", "Seismic Stomp"];
const SCRAP_SKILLS = [
  { donor: "active", list: "active", props: {
      name: "Lie Dormant", skill_type: "Active", action_command: "skill", skill_range: "-", skill_target: "Self",
      rolled_atr1: "-", rolled_atr2: "-", isCheck: false,
      description: P("The pile does not move. Something underneath it keeps counting."),
    } },
  { donor: "active", list: "active", props: {
      name: "Reassemble", skill_type: "Active", action_command: "skill", skill_range: "-", skill_target: "Self",
      rolled_atr1: "-", rolled_atr2: "-", isCheck: false, on_activate_effect_ref: "ra_into",
      description: P("When the Reassemble bar is full, the scrap pulls itself together and becomes the <strong>Iron Colossus</strong>, keeping the same share of HP the pile had left. Free Action."),
      effect_table: table([fx({ effect_label: "ra_into", effect_kind: "transform_into", target_ref: "self", transform_actor: `Actor.${ID.colossus}` })]),
    } },
  { donor: "passive", list: "passive", props: {
      name: "Rebuilding", skill_type: "Passive",
      description: trig("the conflict starts") + P("The pile is at <strong>25%</strong> HP, and the Reassemble bar starts. It fills over 1.2 rounds and cannot be broken.")
        + P("As the bar fills, the pile recovers HP, <strong>75%</strong> of its max HP in total. Left alone, it is at full HP when the bar is full."),
      reaction_config_table: table([
        rx({ reaction_trigger: "conflict_start", reaction_effect_ref: "rb_gauge" }),
      ]),
      effect_table: table([
        fx({ effect_label: "rb_gauge", effect_kind: "start_gauge", action_ref: "Reassemble", target_ref: "self",
          gauge_id: "reassemble", gauge_name: "Reassemble", gauge_x: "12",
          gauge_fill_time: "1", gauge_fill_turn: "0", gauge_fill_hit: "0", gauge_fill_damage: "0",
          gauge_release: "on_full", gauge_lock: true, gauge_repeat: false, gauge_target_focus: "auto",
          gauge_regen_pct: "75" }),
      ]),
    } },
];
const SCRAP_AI = [{
  $deleted: false, action_pattern_name: "Lie Dormant", action_pattern_condition: "always",
  action_pattern_value_1: "0", action_pattern_value_2: "100", action_pattern_string: "",
  action_pattern_priority: "1", action_pattern_target_focus: "auto", action_pattern_focus_status: "",
  action_pattern_cooldown: "0", action_pattern_hp_reserve: "0", action_pattern_hp_ceiling: "0", action_pattern_chance: "",
}];
const SCRAP_PROPS = {
  name: SCRAP_NAME, max_hp: "1500", current_hp: "375", max_mp: "0", current_mp: "0",
  def_mod: "+0", mdef_mod: "+0", defense: 6, magic_defense: 6, traits: "Construct, Scrap",
  arcane_ef: "100",
  affinity_1: "VU", affinity_2: "VU", affinity_3: "VU", affinity_4: "VU", affinity_5: "VU",
  affinity_6: "VU", affinity_7: "VU", affinity_8: "VU", affinity_9: "VU",
  study_text: "<p>A heap of dented palace armour that never quite finished falling apart. Something under the plates is still counting. <strong>Break it before it stands up</strong> — whatever is left of it stands up with you.</p>",
};

// ── 5. Encounter rows ────────────────────────────────────────────────────────
const ROW15_FROM = "Death Gazer, Succubus, Iron Colossus, Succubus, Death Gazer";
const ROW15_TO = "Death Gazer, Iron Scrap Pile, Succubus";

// ── Helpers ──────────────────────────────────────────────────────────────────
function donorDoc(ref) {
  const it = game.actors.get(ref.actor)?.items?.get(ref.item);
  if (!it) throw new Error(`donor missing: ${JSON.stringify(ref)}`);
  return it;
}

function buildItem(spec) {
  const d = donorDoc(DONOR[spec.donor]).toObject();
  delete d._id; delete d.folder; delete d.sort; delete d._stats;
  d.flags = { "custom-system-builder": { version: d.flags?.["custom-system-builder"]?.version ?? "4.8.5" }, [M]: { [FLAG]: spec.props.name } };
  delete d.system.container;
  const p = d.system.props;
  delete p.uuid; delete p.id;
  for (const k of ["optional_params", "active_effect_config_table", "reaction_config_table", "effect_table"]) p[k] = {};
  Object.assign(p, {
    class: "NPC", level: "1", max_level: "1", details_roller: "Show",
    on_activate_effect_ref: "", pre_activate_effect_ref: "", post_damage_effect_ref: "",
    action_keywords: "", check_bonus: "0", damage_bonus: "0", type_damage: "", target_eligibility: "",
    isReaction: false, isCheck: false, isOffensiveSpell: false, cost: "-", duration: "-",
    animation_script: "", skill_animation_default: "",
  });
  if (spec.props.skill_type === "Passive") Object.assign(p, { skill_target: "-", skill_range: "-", rolled_atr1: "-", rolled_atr2: "-", action_command: "" });
  Object.assign(p, spec.props);
  if (Object.keys(p.reaction_config_table ?? {}).length) p.isReaction = true;
  d.name = spec.props.name;
  d.effects = [];
  return d;
}

const LIST_OF = { attack: "attack_list", active: "skill_active_list", passive: "skill_passive_list" };
function mirrorRow(list, item) {
  const p = item.system.props;
  const base = { name: item.name, id: "${item.id}", uuid: item.uuid, roll: "" };
  if (list === "attack") return { ...base, active_target: p.skill_target, attribute_die1: p.rolled_atr1, attribute_die2: p.rolled_atr2, attack_description: p.description };
  if (list === "active") return { ...base, active_target: p.skill_target, active_cost: p.cost, active_duration: p.duration, active_description: p.description };
  return { ...base, passive_description: p.description };
}

/** Keep the sheet's list mirror of an edited item in step (name + description + cost). */
function listPatchFor(actor, item) {
  const p = actor.system.props ?? {};
  const upd = {};
  for (const list of ["attack_list", "normal_spell_list", "skill_active_list", "skill_passive_list"]) {
    const row = p[list]?.[item.id];
    if (!row) continue;
    const ip = item.system.props;
    upd[`system.props.${list}.${item.id}.name`] = item.name;
    if ("active_description" in row) upd[`system.props.${list}.${item.id}.active_description`] = ip.description;
    if ("attack_description" in row) upd[`system.props.${list}.${item.id}.attack_description`] = ip.description;
    if ("spell_description" in row) upd[`system.props.${list}.${item.id}.spell_description`] = ip.description;
    if ("passive_description" in row) upd[`system.props.${list}.${item.id}.passive_description`] = ip.description;
    if ("active_cost" in row) upd[`system.props.${list}.${item.id}.active_cost`] = ip.cost;
  }
  return upd;
}

async function editItems(out) {
  for (const e of ITEM_EDITS) {
    const actor = game.actors.get(e.actor);
    const it = actor?.items?.find((i) => i.name === e.name) ?? (e.rename ? actor?.items?.find((i) => i.name === e.rename) : null);
    if (!it) { out.push(`${actor?.name ?? e.actor}: ${e.name} not found`); continue; }
    const ip = it.system.props ?? {};
    const upd = {};
    for (const [k, v] of Object.entries(e.props)) if (ip[k] !== v) upd[`system.props.${k}`] = v;
    if (e.rename && it.name !== e.rename) upd.name = e.rename;
    if (!Object.keys(upd).length) continue;
    await it.update(upd);
    const lp = listPatchFor(actor, it);
    if (Object.keys(lp).length) await actor.update(lp);
    out.push(`${actor.name}: ${e.rename ?? e.name} (${Object.keys(upd).length})`);
  }
}

async function editAi(out) {
  for (const e of AI_EDITS) {
    const actor = game.actors.get(e.actor);
    const tbl = actor?.system?.props?.action_pattern_table ?? {};
    const want = e.set.action_pattern_name ?? e.name;
    const key = Object.keys(tbl).find((k) => tbl[k] && !tbl[k].$deleted && (tbl[k].action_pattern_name === e.name || tbl[k].action_pattern_name === want));
    if (key == null) { out.push(`${actor?.name ?? e.actor}: AI row ${e.name} not found`); continue; }
    const upd = {};
    for (const [k, v] of Object.entries(e.set)) if (tbl[key][k] !== v) upd[`system.props.action_pattern_table.${key}.${k}`] = v;
    if (Object.keys(upd).length) { await actor.update(upd); out.push(`${actor.name}: AI ${want}`); }
  }
}

async function addSkills(actor, specs, out) {
  const missing = specs.filter((s) => !actor.items.some((i) => i.name === s.props.name));
  if (!missing.length) return;
  const made = await actor.createEmbeddedDocuments("Item", missing.map(buildItem));
  const upd = {};
  for (const spec of missing) {
    const it = made.find((i) => i.name === spec.props.name);
    if (it) upd[`system.props.${LIST_OF[spec.list]}.${it.id}`] = mirrorRow(spec.list, it);
  }
  await actor.update(upd);
  out.push(`${actor.name}: added ${missing.map((m) => m.props.name).join(", ")}`);
}

async function reworkColossus(out) {
  const actor = game.actors.get(ID.colossus);
  if (!actor) { out.push("Iron Colossus: not found"); return null; }
  const p = actor.system.props ?? {};
  const upd = {};
  for (const [k, v] of Object.entries(COLOSSUS_PROPS)) if (String(p[k] ?? "") !== String(v)) upd[`system.props.${k}`] = v;
  if (Object.keys(upd).length) { await actor.update(upd); out.push(`Iron Colossus: ${Object.keys(upd).length} props`); }
  if (!actor.effects.some((e) => e.flags?.[M]?.[FLAG] === "riveted")) {
    await actor.createEmbeddedDocuments("ActiveEffect", [foundry.utils.deepClone(RIVETED_AE)]);
    out.push("Iron Colossus: Riveted Plating AE");
  }
  await addSkills(actor, COLOSSUS_SKILLS, out);
  return actor;
}

/** The scrap is the Colossus's twin (same rank, level, rewards, loot, steal list, token setup) minus its kit. */
async function authorScrap(colossus, out) {
  let scrap = game.actors.find((a) => a.flags?.[M]?.[FLAG] === "scrap") ?? game.actors.getName(SCRAP_NAME);
  if (!scrap) {
    const d = colossus.toObject();
    delete d._id; delete d._stats; delete d.sort;
    d.name = SCRAP_NAME;
    d.items = d.items.filter((i) => !SCRAP_KIT_DROP.includes(i.name) && !COLOSSUS_SKILLS.some((s) => s.props.name === i.name));
    d.effects = [];
    d.flags = { ...(d.flags ?? {}), [M]: { ...(d.flags?.[M] ?? {}), [FLAG]: "scrap" } };
    const p = d.system.props;
    for (const list of ["attack_list", "normal_spell_list", "skill_active_list", "skill_passive_list"]) p[list] = {};
    p.action_pattern_table = {};
    Object.assign(p, SCRAP_PROPS);
    d.prototypeToken = { ...d.prototypeToken, name: SCRAP_NAME, texture: { ...(d.prototypeToken?.texture ?? {}), tint: SCRAP_TINT } };
    scrap = await Actor.create(d);
    // Item uuids in the loot/steal mirrors still name the Colossus: point them at the scrap.
    const sp = scrap.system.props;
    const fix = (o) => JSON.parse(JSON.stringify(o ?? {}).replaceAll(`Actor.${colossus.id}`, `Actor.${scrap.id}`));
    const upd = { "system.props.stealable_loot": fix(sp.stealable_loot), "system.props.action_pattern_table": table(SCRAP_AI) };
    if (Object.prototype.hasOwnProperty.call(sp, "id")) { upd["system.props.id"] = scrap.id; upd["system.props.uuid"] = scrap.uuid; }
    await scrap.update(upd);
    out.push(`${SCRAP_NAME}: created ${scrap.id}`);
  }
  await addSkills(scrap, SCRAP_SKILLS, out);
  return scrap;
}

async function editEncounters(out) {
  const t = game.tables.get(ENCOUNTER_TABLE);
  if (!t) { out.push("Encounter table: not found"); return; }
  const upd = [];
  for (const r of t.results) {
    let text = String(r.text ?? "");
    if (text === ROW15_FROM) text = ROW15_TO;
    text = text.replace(/\bIron Colossus\b/g, SCRAP_NAME);
    if (text !== r.text) upd.push({ _id: r.id, text });
  }
  if (upd.length) { await t.updateEmbeddedDocuments("TableResult", upd); out.push(`Encounter table: ${upd.length} rows`); }
}

export async function migrate(game, log) {
  const out = [];
  await editItems(out);
  await editAi(out);
  const colossus = await reworkColossus(out);
  if (colossus) await authorScrap(colossus, out);
  await editEncounters(out);
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
