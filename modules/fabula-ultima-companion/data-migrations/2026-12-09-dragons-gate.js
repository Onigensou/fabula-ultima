/**
 * Migration: 2026-12-09-dragons-gate  (Fafnir Castle elite, first playable build)
 * ---------------------------------------------------------------------------
 * Seeds the Dragon's Gate encounter (spec: reports/2026-12-09-dragons-gate-spec.md).
 * Numbers are rough and the art is a placeholder: playtest + real art later (user, 12-09).
 *
 *  1. Objective "Cross the Bridge" (Battle Director / Common, grant-only
 *     objective:cross_hall). The dragons-gate conflict event grants it and
 *     withholds Custom; the skill asks the event to run its crossHall action.
 *  2. Actor "Dragon's Gate": elite, 2 activations, Back Plating AE
 *     (back_plating 0.5 + can_target_flying_with). Moves: Gate Fang, Kiln Breath,
 *     Hinge Lash, Rubble Spit, Iron Grasp (Grappled, iron chain), Gate Crash (the Overdrive, released by the event's
 *     gauge), Settle (a held turn). Each turn the event puts a "Gate Move: X"
 *     marker on the Gate; the action pattern reads it with self_has_status.
 *  3. Battle scene "FafnirCastle_Battlemap003" (Dragon's Gate Bridge): copy of
 *     FafnirCastle_Battlemap001's settings with the bridge art, conflict mode,
 *     conflict event "dragons-gate". No 3D preset yet (no depth map): flat stage.
 *  4. Exploration scene "FafnirCastle_Map014" (Suspended Bridge): the bridge
 *     art, railing walls, a hidden Gate token by the doors, the encounter tile
 *     ~70% up (! → "Something's Coming..!" → the Gate rises → battle), and a
 *     Leave button at the arrival.
 *  5. FafnirCastle_Map005: tile uYecclVLpU9yPdXI becomes a Story tile into the
 *     bridge; tile PWdan5DTUkQOrXaS becomes a Camp tile (both copied from
 *     working tiles, the transform-tool way: texture + name + flags, own size).
 *
 * IDEMPOTENT: everything is found by its flag first and left as is.
 */

import { ensureCoreActionSkill } from "./_action-skill-author.js";

export const key = "2026-12-09-dragons-gate";
export const description = "Dragon's Gate: boss actor, Cross the Bridge Objective, bridge exploration + battle scenes, Map005 story + camp tiles.";

const M = "fabula-ultima-companion";
const EV = "oni-event-system";
const FLAG = "dragonsGate";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const IMG = FORGE + "Campaign/The%20Legend%20of%20Dragonslayer/Image/";
// In the fight: the face look's still (the user's art, 12-10). dragons-gate-stage.js draws the looks itself (idle
// videos, per-look spot and size from the placement page, TUNE): these numbers only size the token for the rules that
// read it (the Grappled hold's slots, 405 px tall in the 2x2 box as before) and for a frame before the stage starts.
// Anchor = the wall's floor point in the art (37.37 %, 99.15 %).
const GATE_FACE = "modules/fabula-ultima-companion/assets/dragons-gate/Gate_Face.webp";
// Portrait and cut-ins: the face still too (user 12-10; was the Forge placeholder).
const SPRITE = GATE_FACE;
export const GATE_LOOK = Object.freeze({ src: GATE_FACE, scaleX: -1.841, scaleY: 1.841, anchorX: 0.3737, anchorY: 0.9915, fit: "contain" });
const BATTLE_ART = IMG + "Battlemap/FafnirCastle_Battlemap003.webp";   // the first build's arena (kept for reference)
// Version C (mockup r23): a hall wider than the stage, so the fight can spread to both sides of the Gate.
// HALL = stage-local {x:-1480, y:-300, w:4000, h:1333}; the stage keeps the director's 1682 x 788.
// The bridge, painted wide (12-10; was the mockup's hall placeholder). Same floor line (34.5% down) as the hall.
export const HALL_ART = "modules/fabula-ultima-companion/assets/battle-backdrops/DragonsGate_Bridge.webp";
export const HALL_SCENE = { width: 4000, height: 1333,
  conflict: { version: 2, stage: { x: 1480, y: 300, w: 1682, h: 788 }, view: { x: 0, y: 0, w: 4000, h: 1333 } } };
const BRIDGE_ART = IMG + "Map/Game%20Map/Fafnir_Castle_Bridge.webp";
const SFX = (n) => FORGE + "Sound/Soundboard/" + n;

const MAP005 = "vpQjEwSupTUWK6fV";
const STORY_TILE = "uYecclVLpU9yPdXI";
const CAMP_TILE = "PWdan5DTUkQOrXaS";
const STORY_TEMPLATE_TILE = "xZO7bh6UmJKpMmPk";   // FafnirCastle_Map003: a working Story tile
const CAMP_TEMPLATE_TILE = "lH7AMNWGeL8dUFnx";    // FafnirCastle_Map002 (Grand Hall): a working Camp tile
                                                   // (12-12: was Map006's, which is now a Blank tile)
const BATTLE_TEMPLATE = "FafnirCastle_Battlemap001";
const GATE_NAME = "Dragon's Gate";
const GRAPPLE_SKIN = "iron";   // grapple-rules.js SKINS: grey links, like the chains on the Gate's art

// ── Donors (as the Nox Legion migration) ────────────────────────────────────
const SHELL_ACTOR = "fCxslZazJKtQWsKP";
const DONOR = {
  melee:   { actor: "STmBv9N66tZxSNCx", item: "SZc2mYVhrmtOMSVm" },
  active:  { actor: "STmBv9N66tZxSNCx", item: "0v5EYWSTa4pdAU8U" },
  passive: { actor: "706pcXzVf41lQNI2", item: "EoJQS2IrAOqNieL3" },
  empty:   { world: "SUYqRKHBGXUhiOL1" },
};
const MONSTER_FOLDER_PARENT = "Nd8LnosrPid1eX1r";

// ── Text (Genshin style; statuses + keywords explained by their hover links) ─
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry" data-tooltip="Journal Entry"><strong>${label}</strong></a>`;
const DT = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item" data-tooltip="Item"><strong>${label}</strong></a>`;
const EL = { physical: DT("XpKZuGo3VmT0TlTu", "Physical"), fire: DT("0sFCVCoM6FRrQP2f", "Fire"), earth: DT("ZyOMe6IkUTlBzfjw", "Earth") };
const ST = { confused: J("e9wABGGGFg7b9OMD", "Confused"), stunned: J("StunnedKeyword01", "Stunned"), grappled: J("FV8JefaHsehzgXR7", "Grappled") };
const KW = { multi: (n) => `${J("Gm3upxgpUVoLSK5u", "Multi")}<strong>&nbsp;${n}</strong>`, crush: J("U76k25jMlkIFIVB9", "Crush") };
const P = (...ps) => ps.map((p) => `<p>${p}</p>`).join("");
const bullets = (...items) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
const HR = (n) => `<strong>【HR + ${n}】</strong>`;

// ── Row builders ─────────────────────────────────────────────────────────────
const rx = (o) => ({ $deleted: false, condition_formula: "", reaction_source: "", reaction_source_skill: "",
  reaction_passive_mode: "force", reaction_effect_ref: "", reaction_trigger: "", ...o });
const fx = (o) => ({ $deleted: false, condition_formula: "", ...o });
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const ap = (name, condition, priority, o = {}) => ({
  $deleted: false, action_pattern_name: name, action_pattern_condition: condition,
  action_pattern_value_1: "0", action_pattern_value_2: "100", action_pattern_string: "",
  action_pattern_priority: String(priority), action_pattern_target_focus: "auto",
  action_pattern_focus_status: "", action_pattern_cooldown: "0", action_pattern_hp_reserve: "0",
  action_pattern_hp_ceiling: "0", action_pattern_chance: "", ...o,
});
const onOwnHit = (skillName, ref) =>
  rx({ reaction_trigger: "creature_deals_damage", reaction_source: "self", reaction_source_skill: skillName, reaction_effect_ref: ref });
const onMark = (skill, mark) => ap(skill, "self_has_status", 10, { action_pattern_string: `Gate Move: ${mark}` });

const FRONT = "IN_FRONT_OF_SOURCE >= 1";
const BEHIND = "BEHIND_SOURCE >= 1";
const CHECK = { rolled_atr1: "MIG", rolled_atr2: "WLP", check_bonus: "6", isCheck: true };

const SKILLS = [
  { donor: "melee", list: "attack", props: {
      name: "Gate Fang", skill_type: "Attack", action_command: "attack", skill_range: "Melee", skill_target: "One Creature",
      ...CHECK, damage_bonus: "100", type_damage: "Physical", defense_target_type: "def", target_eligibility: FRONT,
      description: P(`Deals ${HR(100)} ${EL.physical}&nbsp;damage to one creature in Front.`),
    } },
  { donor: "active", list: "active", props: {
      name: "Kiln Breath", skill_type: "Active", action_command: "skill", skill_range: "Range", skill_target: "Up to three creatures",
      ...CHECK, damage_bonus: "80", type_damage: "fire", defense_target_type: "mdef", target_eligibility: FRONT, action_keywords: "multi",
      description: bullets(KW.multi(3)) + P(`Deals ${HR(80)} ${EL.fire}&nbsp;damage to up to three creatures in Front.`),
    } },
  { donor: "melee", list: "attack", props: {
      name: "Hinge Lash", skill_type: "Attack", action_command: "attack", skill_range: "Melee", skill_target: "One Creature",
      ...CHECK, damage_bonus: "52", type_damage: "Physical", defense_target_type: "def", target_eligibility: BEHIND,
      description: P(`Deals ${HR(52)} ${EL.physical}&nbsp;damage to one creature Behind. 50% chance to inflict ${ST.confused}.`),
      reaction_config_table: table([onOwnHit("Hinge Lash", "hl_conf")]),
      effect_table: table([fx({ effect_label: "hl_conf", effect_kind: "apply_ae", ae_template_ref: "Confused", ae_chance_percent: "50", ae_duplicate_mode: "skip", target_ref: "trigger_subject" })]),
    } },
  // The Gate's arm is on its face side: it grabs one creature in Front (review round 4, user 12-09). The hold draws
  // the iron chain (actor flag grappleSkin) and ends when the Gate turns around (dragons-gate.js About-Face).
  { donor: "melee", list: "attack", props: {
      name: "Iron Grasp", skill_type: "Attack", action_command: "attack", skill_range: "Melee", skill_target: "One Creature",
      ...CHECK, damage_bonus: "30", type_damage: "Physical", defense_target_type: "def", target_eligibility: FRONT,
      description: P(`Deals ${HR(30)} ${EL.physical}&nbsp;damage to one creature in Front. On a hit, inflicts ${ST.grappled}.`),
      reaction_config_table: table([onOwnHit("Iron Grasp", "ig_grab")]),
      effect_table: table([fx({ effect_label: "ig_grab", effect_kind: "apply_ae", ae_template_ref: "Grappled", ae_duplicate_mode: "skip", target_ref: "trigger_subject" })]),
    } },
  { donor: "active", list: "active", props: {
      name: "Rubble Spit", skill_type: "Active", action_command: "skill", skill_range: "Range", skill_target: "One Creature",
      ...CHECK, damage_bonus: "48", type_damage: "earth", defense_target_type: "mdef",
      description: P(`Deals ${HR(48)} ${EL.earth}&nbsp;damage to one creature. 30% chance to inflict ${ST.stunned}.`),
      reaction_config_table: table([onOwnHit("Rubble Spit", "rs_stun")]),
      effect_table: table([fx({ effect_label: "rs_stun", effect_kind: "apply_ae", ae_template_ref: "Stunned", ae_chance_percent: "30", ae_duplicate_mode: "skip", target_ref: "trigger_subject" })]),
    } },
  { donor: "active", list: "active", props: {
      name: "Gate Crash", skill_type: "Active", action_command: "skill", skill_range: "Melee", skill_target: "All Enemies",
      ...CHECK, damage_bonus: "205", type_damage: "Physical", defense_target_type: "mdef", target_eligibility: FRONT, action_keywords: "crush",
      description: bullets(KW.crush) + P(
        `<strong>Overdrive.</strong> When the Overdrive bar is full, the Gate rushes forward and deals ${HR(205)} ${EL.physical}&nbsp;damage to everyone in Front. Free Action.`,
        "The bar fills over 3 rounds, cannot be broken, and refills after use."),
    } },
  { donor: "active", list: "active", props: {
      name: "Settle", skill_type: "Active", action_command: "skill", skill_range: "-", skill_target: "Self",
      rolled_atr1: "-", rolled_atr2: "-", isCheck: false,
      description: P("The Gate grinds in place and holds still."),
    } },
  { donor: "passive", list: "passive", props: {
      name: "Back Plating", skill_type: "Passive",
      description: P("Takes 50% less damage from creatures Behind it."),
    } },
];

const AI = [
  onMark("Kiln Breath", "Kiln Breath"),
  onMark("Gate Fang", "Gate Fang"),
  onMark("Hinge Lash", "Hinge Lash"),
  onMark("Rubble Spit", "Rubble Spit"),
  onMark("Iron Grasp", "Iron Grasp"),
  onMark("Settle", "Settle"),
  ap("Gate Fang", "always", 1),       // no marker (no conflict event): plain fallback
];

const BACK_PLATING_AE = {
  name: "Back Plating", img: "icons/svg/shield.svg", disabled: false, transfer: false,
  flags: { [M]: { [FLAG]: "plating" } },
  changes: [
    { key: "back_plating", mode: 0, value: "0.5", priority: 20 },
    { key: "can_target_flying_with", mode: 0, value: "", priority: 20 },
  ],
};

// ── Helpers ──────────────────────────────────────────────────────────────────
const byFlag = (coll, k) => coll.find((d) => d.getFlag?.(M, FLAG) === k || d.flags?.[M]?.[FLAG] === k) ?? null;
const rid = () => foundry.utils.randomID(16);

function donorDoc(ref) {
  const it = ref.world ? game.items.get(ref.world) : game.actors.get(ref.actor)?.items?.get(ref.item);
  if (!it) throw new Error(`donor missing: ${JSON.stringify(ref)}`);
  return it;
}

function buildItem(spec) {
  const d = donorDoc(DONOR[spec.donor]).toObject();
  delete d._id; delete d.folder; delete d.sort; delete d._stats;
  d.flags = {
    "custom-system-builder": { version: game.actors.get(SHELL_ACTOR)?.flags?.["custom-system-builder"]?.version ?? "4.8.5" },
    [M]: { [FLAG]: spec.props.name },
  };
  delete d.system.container;
  const p = d.system.props;
  delete p.uuid; delete p.id;
  for (const k of ["optional_params", "active_effect_config_table", "reaction_config_table", "effect_table"]) p[k] = {};
  Object.assign(p, {
    class: "NPC", level: "1", max_level: "1", details_roller: "Show",
    on_activate_effect_ref: "", pre_activate_effect_ref: "", post_damage_effect_ref: "",
    action_keywords: "", check_bonus: "0", damage_bonus: "0", type_damage: "", target_eligibility: "",
    isReaction: false, isCheck: false, isOffensiveSpell: false, cost: "-", duration: "-",
  });
  if (spec.props.skill_type === "Passive") Object.assign(p, { skill_target: "-", skill_range: "-", rolled_atr1: "-", rolled_atr2: "-", action_command: "" });
  Object.assign(p, spec.props);
  if (Object.keys(p.reaction_config_table ?? {}).length) p.isReaction = true;
  d.name = spec.props.name;
  d.effects = [];
  return d;
}

function buildActor(folderId) {
  const shell = game.actors.get(SHELL_ACTOR);
  if (!shell) throw new Error(`shell donor ${SHELL_ACTOR} missing`);
  const d = shell.toObject();
  const keepId = Object.prototype.hasOwnProperty.call(d.system.props, "id");
  delete d._id; delete d._stats; delete d.sort;
  d.items = []; d.effects = [foundry.utils.deepClone(BACK_PLATING_AE)];
  d.name = GATE_NAME; d.folder = folderId;
  const fu = d.flags?.[M] ?? {};
  d.flags = {
    "custom-system-builder": { version: d.flags?.["custom-system-builder"]?.version ?? "4.8.5" },
    [M]: { layoutRef: fu.layoutRef, spriteShadow: true, [FLAG]: "actor", grappleSkin: GRAPPLE_SKIN },
  };
  const p = d.system.props;
  delete p.uuid; delete p.id;
  for (const [k, v] of Object.entries(p)) {
    if (/^condition_/.test(k)) p[k] = "NA";
    else if (/^affinity_[1-9]$/.test(k)) p[k] = "NA";
    else if (/_ef$/.test(k)) p[k] = "100";
    else if (/^(extra_damage_mod_|damage_receiving_mod_|check_mod_)/.test(k)) p[k] = 0;
    else if (typeof v === "boolean") p[k] = false;
    else if (v && typeof v === "object") p[k] = {};
  }
  const dice = { dex: 8, ins: 6, mig: 12, wlp: 10 };
  Object.assign(p, {
    name: GATE_NAME, level: "50", species: "CONSTRUCT", subtype_list: "DRAGON", attribute: "EARTH",
    npc_rank: "elite", activation: "2", traits: "Construct, Living Gate, Two-Faced",
    zenit_reward_min: "200", zenit_reward_max: "250",
    dex_base: String(dice.dex), ins_base: String(dice.ins), mig_base: String(dice.mig), wlp_base: String(dice.wlp),
    dex_current: dice.dex, ins_current: dice.ins, mig_current: dice.mig, wlp_current: dice.wlp,
    max_hp: "1000", current_hp: "1000", max_mp: "100", current_mp: "100", init: "8",
    def_mod: "+5", mdef_mod: "+6", defense: 13, magic_defense: 12,
    // VU Air, RS Earth, IM Poison.
    affinity_2: "VU", affinity_5: "RS", affinity_9: "IM",
    condition_charm: "IM", condition_doom: "IM", condition_grappled: "IM", condition_burn: "IM",
    condition_poisoned: "IM", condition_envenomed: "IM",
    heavy_ef: "150", dagger_ef: "75",
    study_text: "<p>A gatehouse that woke up. It guards the bridge with two faces and turns on whoever stands at its back. Its back is plated thick, and it hits hardest at what stands in front of it.</p>",
    tactic_notes: "",
    img: SPRITE, sprite_standard: GATE_FACE, sprite_battle: GATE_FACE,
    cut_in_critical: SPRITE, cut_in_fumble: SPRITE, cut_in_zero_power: SPRITE,
    battle_facing_direction: "left", default_facing_direction: "right",
    override_all_damage_type: "None", override_attack_damage_type: "None", override_damage_type: "None", override_spell_damage_type: "None",
    critical_damage_multiplier: 1, minimum_critical_dice: 6, enmity: 100, shield_type: "PHYSICAL", shield_value: "0",
  });
  d.img = SPRITE;
  const tok = d.prototypeToken;
  tok.name = GATE_NAME; tok.width = 2; tok.height = 2; tok.actorLink = false; tok.disposition = -1;
  tok.texture = { ...(tok.texture ?? {}), ...GATE_LOOK };
  return { data: d, keepId };
}

const LIST_OF = { attack: "attack_list", active: "skill_active_list", passive: "skill_passive_list" };
function mirrorRow(list, item) {
  const p = item.system.props;
  const base = { name: item.name, id: "${item.id}", uuid: item.uuid, roll: "" };
  if (list === "attack") return { ...base, active_target: p.skill_target, attribute_die1: p.rolled_atr1, attribute_die2: p.rolled_atr2, attack_description: p.description };
  if (list === "active") return { ...base, active_target: p.skill_target, active_cost: p.cost, active_duration: p.duration, active_description: p.description };
  return { ...base, passive_description: p.description };
}

// ── 1. Objective ─────────────────────────────────────────────────────────────
export const CROSS_HALL = {
  coreAction: "objective:cross_hall",
  name: "Cross the Bridge",
  img: "icons/svg/door-exit.svg",
  // A Grappled creature is held in the Gate's space: it cannot run to the other side (user 12-09). Break Free first.
  flags: { objectiveScope: "none", objectiveGate: "HAS_STATUS_GRAPPLED == 0", objectiveGateReason: "You're Grappled" },
  props: {
    skill_type: "Active", isCheck: false, isReaction: false, skill_target: "Self", cost: "", max_level: "1",
    on_activate_effect_ref: "cross_hall_root",
    description: "<p>Run past the Gate to the other side of the bridge.</p>",
    effect_table: { "0": { effect_label: "cross_hall_root", effect_kind: "conflict_event_action", conflict_action: "crossHall", target_ref: "self" } },
  },
  activeEffects: [],
};

// ── 2. The actor ─────────────────────────────────────────────────────────────
async function authorGate(out, log) {
  const existing = byFlag(game.actors, "actor") ?? game.actors.find((a) => a.name === GATE_NAME && a.type !== "_template");
  if (existing) { out.push(`${GATE_NAME}: already ${existing.id}`); await upgradeGate(existing, out); return existing; }
  // Beside the other Fafnir Castle monsters.
  const near = game.actors.getName("Iron Colossus");
  const folderId = (near?.folder?.id ?? near?.folder) || (game.folders.get(MONSTER_FOLDER_PARENT) ? MONSTER_FOLDER_PARENT : null);
  const { data, keepId } = buildActor(folderId);
  const actor = await Actor.create(data);
  const empty = (() => { const e = donorDoc(DONOR.empty).toObject(); delete e._id; delete e.folder; delete e.sort; delete e._stats; return e; })();
  const made = await actor.createEmbeddedDocuments("Item", [...SKILLS.map(buildItem), empty]);
  const lists = { attack_list: {}, normal_spell_list: {}, skill_active_list: {}, skill_passive_list: {} };
  for (const spec of SKILLS) {
    const it = made.find((i) => i.name === spec.props.name);
    if (it) lists[LIST_OF[spec.list]][it.id] = mirrorRow(spec.list, it);
  }
  const emptyIt = made.find((i) => i.name === "(Empty)");
  const upd = {
    "system.props.action_pattern_table": table(AI),
    "system.props.steal_percentage_table": { 0: { $deleted: false, loot_id: "(Empty)", loot_percentage: "100" } },
    "system.props.stealable_loot": emptyIt ? { [emptyIt.id]: { name: "(Empty)", id: "${item.id}", uuid: emptyIt.uuid, loot_description: emptyIt.system?.props?.description ?? "", roll: "" } } : {},
    "system.props.defense": 13, "system.props.magic_defense": 12,
  };
  for (const [k, v] of Object.entries(lists)) upd[`system.props.${k}`] = v;
  if (keepId) { upd["system.props.id"] = actor.id; upd["system.props.uuid"] = actor.uuid; }
  await actor.update(upd);
  out.push(`${GATE_NAME}: created ${actor.id} (${made.length} items)`);
  return actor;
}

/** A Gate authored by an earlier build of this migration gets the moves and flags added since (idempotent). */
async function upgradeGate(actor, out) {
  if (actor.getFlag(M, "grappleSkin") !== GRAPPLE_SKIN) { await actor.setFlag(M, "grappleSkin", GRAPPLE_SKIN); out.push(`${GATE_NAME}: grappleSkin ${GRAPPLE_SKIN}`); }
  const missing = SKILLS.filter((spec) => !actor.items.some((i) => i.name === spec.props.name));
  if (missing.length) {
    const made = await actor.createEmbeddedDocuments("Item", missing.map(buildItem));
    const upd = {};
    for (const spec of missing) {
      const it = made.find((i) => i.name === spec.props.name);
      if (it) upd[`system.props.${LIST_OF[spec.list]}.${it.id}`] = mirrorRow(spec.list, it);
    }
    await actor.update(upd);
    out.push(`${GATE_NAME}: added ${missing.map((m) => m.props.name).join(", ")}`);
  }
  const rows = Object.values(actor.system.props.action_pattern_table ?? {}).filter((r) => r && !r.$deleted);
  if (AI.some((w) => !rows.some((r) => r.action_pattern_name === w.action_pattern_name && r.action_pattern_string === w.action_pattern_string))) {
    await actor.update({ "system.props.-=action_pattern_table": null });
    await actor.update({ "system.props.action_pattern_table": table(AI) });
    out.push(`${GATE_NAME}: action patterns rewritten`);
  }
}

// ── 3. Battle scene ──────────────────────────────────────────────────────────
const STRIP = ["_id", "tokens", "tiles", "walls", "lights", "sounds", "notes", "drawings", "regions", "templates", "thumb", "_stats"];

async function authorBattleScene(out) {
  const existing = byFlag(game.scenes, "battle");
  if (existing) { out.push(`battle scene: already ${existing.name}`); return existing; }
  const tpl = game.scenes.getName(BATTLE_TEMPLATE);
  const base = tpl ? tpl.toObject() : { width: 2560, height: 1270, grid: { size: 110 } };
  for (const k of STRIP) delete base[k];
  const general = { ...(base.flags?.[M]?.oniFabula?.general ?? {}), sceneMode: "conflict", conflictEvent: "dragons-gate", navigationName: "Dragon's Gate Bridge" };
  const data = foundry.utils.mergeObject(base, {
    name: "FafnirCastle_Battlemap003", navName: "Dragon's Gate Bridge", navigation: false, active: false,
    width: HALL_SCENE.width, height: HALL_SCENE.height, padding: 0,
    background: { src: HALL_ART },
    flags: { [M]: { [FLAG]: "battle", conflict: HALL_SCENE.conflict, oniFabula: { ...(base.flags?.[M]?.oniFabula ?? {}), general } } },
  }, { inplace: false });
  if (tpl?.folder) data.folder = tpl.folder.id;
  const scene = await Scene.create(data);
  out.push(`battle scene: created ${scene.name} (${scene.id})`);
  return scene;
}

// ── 4. The bridge ────────────────────────────────────────────────────────────
// Art 1024 x 1536 (explore_pick.webp): entry steps bottom-left, gatehouse doors top-right.
const W = 1024, H = 1536, GRID = 64;
const ARRIVE = { x: 300, y: 1440 };
const GATE_AT = { x: 620, y: 300, size: 4 };            // the Gate rises in front of the doors
const TRIGGER = { x: 330, y: 650, w: 410, h: 90 };      // ~70% of the way up
const LEFT_RAIL = [[40, 1536], [150, 1240], [240, 860], [440, 560], [640, 360]];
const RIGHT_RAIL = [[520, 1536], [520, 1200], [720, 760], [800, 480], [860, 360]];

function railWalls() {
  const seg = (a, b) => ({ c: [a[0], a[1], b[0], b[1]], move: CONST.WALL_SENSE_TYPES.NORMAL,
    sight: CONST.WALL_SENSE_TYPES.NONE, light: CONST.WALL_SENSE_TYPES.NONE, sound: CONST.WALL_SENSE_TYPES.NONE });
  const line = (pts) => pts.slice(1).map((p, i) => seg(pts[i], p));
  return [...line(LEFT_RAIL), ...line(RIGHT_RAIL), seg(LEFT_RAIL.at(-1), RIGHT_RAIL.at(-1)), seg(LEFT_RAIL[0], RIGHT_RAIL[0])];
}

const fxRow = (effect, o = {}) => ({ type: "screenEffect", effect, color: "#000000", strength: 0, seconds: 0.5, wait: true, id: rid(), ...o });
const sound = (n, volume = 0.7) => ({ type: "playSound", src: SFX(n), volume, wait: false, id: rid() });
const pan = (o) => ({ type: "cameraPan", dx: 0, dy: 0, name: "", zoom: 0, seconds: 1.4, motion: "smooth", wait: true, id: rid(), ...o });

// The rush (user brief 12-09): the Gate charges in from beyond the doors and rams the party.
// Before it hits, every hero rolls DEX + INS vs DL 13; a miss takes 20 + 10 per point missed
// (cap 80, a fumble = 80) Physical. On impact two random heroes are thrown past the Gate (they
// start Behind) and two are knocked back (Front); that split is handed to the fight through
// the Gate's world actor (flag dragonsGateSplit, read once by the conflict event's setUp).
const DOORS = { x: 740, y: 360 };                         // where the path leads: the Gate comes from beyond
const RUSH_SETUP = `
const NS = "fabula-ultima-companion", g = ctx.scene.grid.size;
const gate = ctx.scene.tokens.find((t) => t.getFlag(NS, "dragonsGate") === "gate-token");
const heroes = ctx.scene.tokens.filter((t) => t.getFlag(NS, "spreadParty")?.party);
if (!gate || !heroes.length) throw new Error("Dragon's Gate rush: no Gate token or no spread party.");
const c = (t) => ({ x: t.x + (t.width * g) / 2, y: t.y + (t.height * g) / 2 });
const mid = heroes.map(c).reduce((a, p) => ({ x: a.x + p.x / heroes.length, y: a.y + p.y / heroes.length }), { x: 0, y: 0 });
const dx = ${DOORS.x} - mid.x, dy = ${DOORS.y} - mid.y, len = Math.hypot(dx, dy) || 1;
const d = { x: dx / len, y: dy / len };              // toward the doors
const gw = gate.width * g, gh = gate.height * g;
const at = (k) => ({ x: mid.x + d.x * k, y: mid.y + d.y * k });
const place = (p) => ({ x: p.x - gw / 2, y: p.y - gh / 2 });
const slide = async (p, ms) => {
  await ctx.scene.updateEmbeddedDocuments("Token", [{ _id: gate.id, ...place(p) }], { animation: { duration: ms } });
  await ctx.wait(ms);
};
`;
const RUSH_HIT = RUSH_SETUP + `
// From beyond the doors, off screen, at a charge: it ends where the party stood.
await ctx.scene.updateEmbeddedDocuments("Token", [{ _id: gate.id, ...place(at(1500)), hidden: false, alpha: 1 }], { animate: false });
await slide(at(gh / 2 - 0.2 * g), 650);
`;
const RUSH_SPLIT = RUSH_SETUP + `
const a = [...heroes];
for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
const thrown = a.slice(0, Math.floor(a.length / 2)), back = a.slice(thrown.length);
const across = { x: -d.y, y: d.x };                    // across the bridge
const spot = (base, i, n) => ({ x: base.x + across.x * (i - (n - 1) / 2) * 1.3 * g, y: base.y + across.y * (i - (n - 1) / 2) * 1.3 * g });
const past = at(gh - 0.2 * g + 1.1 * g), behind = at(-2.4 * g);
await Promise.all([
  ...thrown.map((t, i) => ctx.jump(t, spot(past, i, thrown.length), { arcPct: 220, hopMs: 760, face: false, dust: "landing" })),
  ...back.map((t, i) => ctx.jump(t, spot(behind, i, back.length), { arcPct: 40, hopMs: 420, face: false, dust: "landing" })),
]);
const world = game.actors.get(gate.actorId);
await world?.setFlag(NS, "dragonsGateSplit", { behind: thrown.map((t) => t.actor?.uuid).filter(Boolean), at: Date.now() });
`;
const code = (src) => ({ type: "runCode", code: src.trim(), id: rid() });

export function encounterRows(battleSceneId) {
  const wake = [
    { type: "setFacing", target: "party", name: "", direction: "up", id: rid() },
    fxRow("letterboxIn", { strength: 0.11 }),
    sound("Stare.ogg", 0.6),
    { type: "showEmote", target: "party", name: "", emote: "Exc", side: "auto", seconds: 1.2, wait: true, id: rid() },
    // JRPG step-out: the members walk slowly out of the party sprite.
    { type: "spreadParty", mode: "spread", gapPx: 64, fadeMs: 300, walkSpeed: 70, facing: "up", id: rid() },
    pan({ mode: "offset", dx: 60, dy: -180, seconds: 1.0 }),
    sound("Monster5.ogg", 0.85),
    fxRow("shake", { strength: 4, seconds: 1.2, wait: false }),
    { type: "wait", seconds: 1.4, id: rid() },
    pan({ mode: "party", seconds: 0.9 }),
    fxRow("dim", { strength: 0.35, seconds: 0.4 }),
    { type: "floatingText", text: "Something's Coming..!", place: "auto", name: "", nudgeX: 0, nudgeY: 0, startFresh: true, autoSeconds: 1.8, id: rid() },
    fxRow("untint", { seconds: 0.4 }),
    sound("Earth5.ogg", 0.8),
    fxRow("shake", { strength: 6, seconds: 1.6, wait: false }),
    { type: "runCheck", label: "Brace yourselves!", attrA: "DEX", attrB: "INS", dl: 13, hiddenDl: false,
      targets: [{ kind: "party", slot: 1, name: "" }], combine: "all", useSpecial: false, storeVar: "",
      successRows: [], failureRows: [], critRows: [], fumbleRows: [], id: rid() },
    code(RUSH_HIT),
    fxRow("flash", { color: "#ffffff", seconds: 0.35, wait: false }),
    sound("Crash.ogg", 0.9),
    sound("SE_BTL_HitBlowL.ogg", 0.8),
    fxRow("shake", { strength: 16, seconds: 0.7, wait: false }),
    code(RUSH_SPLIT),
    { type: "dealDamage", targets: [{ kind: "lastFailed", slot: 1, name: "" }], amount: 20, perMiss: 10, cap: 80,
      element: "physical", source: GATE_NAME, quiet: false, id: rid() },
    { type: "wait", seconds: 0.4, id: rid() },
    { type: "creatureMotion", target: "token", name: GATE_NAME, motion: "roar", hold: "", wait: true, id: rid() },
    fxRow("letterboxOut", { strength: 0.11 }),
    { type: "spreadParty", mode: "gather", gapPx: 64, fadeMs: 0, walkSpeed: 0, facing: "up", id: rid() },
    { type: "startBattle", enemies: GATE_NAME, battleMap: battleSceneId, bgm: "", isBoss: true, engagement: "normal",
      storyLoss: false, recoverOnDefeat: false, returnScene: "", returnAt: "", quietReturn: false, id: rid(),
      victoryRows: [
        { type: "setToken", name: GATE_NAME, visibility: "hide", tint: "keep", color: "#ffffff", direction: "up", smoke: false, wait: true,
          fadeMs: 600, risePx: 0, crouch: false, tintFadeMs: 0, picture: "keep", pictureSrc: "", id: rid() },
        { type: "setSwitch", scope: "story", name: "DragonsGateDown", slot: "A", value: "on", id: rid() },
      ],
      defeatRows: [] },
  ];
  return [{ type: "condition", condition: { kind: "switch", name: "DragonsGateDown", want: "on" },
    moreConditions: [], combine: "all", hasElse: true, thenRows: [], elseRows: wake, id: rid() }];
}

function eventFlags(rows, { startMode, onceOnly = false, proximityPx = 0 }) {
  return { isEventTile: true, startMode, onceOnly, lockMovement: true, proximityPx, eventRows: rows, eventRowsJsonPreview: JSON.stringify(rows).slice(0, 2000) };
}

function tileCentre(tile) { return { x: Math.round(tile.x + tile.width / 2), y: Math.round(tile.y + tile.height / 2) }; }

async function authorBridge(battle, gate, out) {
  const existing = byFlag(game.scenes, "bridge");
  if (existing) { out.push(`bridge: already ${existing.name}`); return existing; }
  const tpl = game.scenes.get(MAP005);
  const base = tpl ? tpl.toObject() : {};
  for (const k of STRIP) delete base[k];
  const oldGeneral = base.flags?.[M]?.oniFabula?.general ?? {};
  const general = { ...oldGeneral, sceneMode: "exploration", navigationName: "Suspended Bridge", sceneVisited: false, spawnPoint: { ...ARRIVE } };
  const data = {
    ...base,
    name: "FafnirCastle_Map014", navName: "Suspended Bridge", navigation: false, active: false,
    width: W, height: H, padding: 0, initial: { x: ARRIVE.x, y: ARRIVE.y - 300, scale: 1 },
    background: { ...(base.background ?? {}), src: BRIDGE_ART },
    grid: { ...(base.grid ?? {}), size: GRID },
    // Only the scene's look + camp link ride along; Map005's dungeon tables / pathing stay behind.
    flags: { [M]: { [FLAG]: "bridge", oniFabula: { ...(base.flags?.[M]?.oniFabula ?? {}), general },
      campSceneUuid: tpl?.getFlag?.(M, "campSceneUuid") ?? null } },
  };
  if (tpl?.folder) data.folder = tpl.folder.id;
  const scene = await Scene.create(data);

  const story = tpl?.tiles?.get(STORY_TILE);
  const back = story ? tileCentre(story) : null;
  const leaveRows = back ? [fxRow("fadeOut", { seconds: 0.6 }), { type: "changeScene", scene: MAP005, arrival: "point", mark: "", x: back.x, y: back.y, id: rid() }, fxRow("fadeIn", { seconds: 0.6 })] : [];
  const tiles = [
    { x: TRIGGER.x, y: TRIGGER.y, width: TRIGGER.w, height: TRIGGER.h, alpha: 0, texture: { src: null }, hidden: false,
      flags: { [M]: { [FLAG]: "encounter" }, [EV]: eventFlags(encounterRows(battle.id), { startMode: "stepIn" }) } },
  ];
  if (leaveRows.length) tiles.push({ x: ARRIVE.x - 60, y: ARRIVE.y - 60, width: 120, height: 120, alpha: 0, texture: { src: null }, hidden: false,
    flags: { [M]: { [FLAG]: "leave" }, [EV]: eventFlags(leaveRows, { startMode: "button", proximityPx: 120 }) } });
  await scene.createEmbeddedDocuments("Tile", tiles);
  await scene.createEmbeddedDocuments("Wall", railWalls());

  const t = (await gate.getTokenDocument({ x: GATE_AT.x, y: GATE_AT.y, name: GATE_NAME, hidden: true })).toObject();
  t.width = GATE_AT.size; t.height = GATE_AT.size;
  t.displayName = CONST.TOKEN_DISPLAY_MODES.NONE;      // a creature in the scene: no name plate or bars on the map
  t.displayBars = CONST.TOKEN_DISPLAY_MODES.NONE;
  t.texture = { ...(t.texture ?? {}), src: GATE_FACE, scaleX: 1, scaleY: 1 };   // the face still (user's art, 12-10)
  t.flags = foundry.utils.mergeObject(t.flags ?? {}, { [M]: { [FLAG]: "gate-token" } });
  await scene.createEmbeddedDocuments("Token", [t]);
  out.push(`bridge: created ${scene.name} (${scene.id})${back ? "" : " (no Leave: Map005 story tile missing)"}`);
  return scene;
}

// ── 5. Map005 tiles ──────────────────────────────────────────────────────────
function findTile(tileId) {
  for (const s of game.scenes) { const t = s.tiles.get(tileId); if (t) return t; }
  return null;
}

async function transformTile(tile, template, extra = {}) {
  const flags = foundry.utils.deepClone(template.toObject().flags ?? {});
  const upd = { "texture.src": template.texture.src, flags: foundry.utils.mergeObject(flags, extra, { inplace: false }) };
  await tile.update(upd);
}

async function convertMap005(bridge, out) {
  const map = game.scenes.get(MAP005);
  if (!map) { out.push("Map005: not in this world"); return; }
  const story = map.tiles.get(STORY_TILE), storyTpl = findTile(STORY_TEMPLATE_TILE);
  if (!story || !storyTpl) out.push("Map005 story tile: tile or template missing, skipped");
  else if (story.getFlag(M, FLAG) === "story") out.push("Map005 story tile: already set");
  else {
    const tp = foundry.utils.mergeObject(storyTpl.getFlag(M, "teleporter") ?? {}, {
      enabled: true, confirmMode: true, twoWay: false,
      destination: { type: "coords", x: ARRIVE.x, y: ARRIVE.y, sceneId: bridge.id },
    }, { inplace: false });
    await transformTile(story, storyTpl, { [M]: { teleporter: tp, [FLAG]: "story" } });
    out.push("Map005: story tile → Suspended Bridge");
  }
  const camp = map.tiles.get(CAMP_TILE), campTpl = findTile(CAMP_TEMPLATE_TILE);
  if (!camp || !campTpl) out.push("Map005 camp tile: tile or template missing, skipped");
  else if (camp.getFlag(M, FLAG) === "camp") out.push("Map005 camp tile: already set");
  else { await transformTile(camp, campTpl, { [M]: { [FLAG]: "camp" } }); out.push("Map005: camp tile set"); }
  // The dungeon reads a tile's kind from tileStates, not its art (12-12 checkup: both
  // tiles were still recorded as blank, so the camp never opened).
  const states = foundry.utils.deepClone(map.getFlag(M, "dungeonPathing.tileStates") ?? {});
  let changed = false;
  for (const [id, type] of [[STORY_TILE, "story"], [CAMP_TILE, "camp"]]) {
    const t = map.tiles.get(id);
    if (!t || states[id]?.currentType === type) continue;
    states[id] = { initialType: type, currentType: type, initialTexture: t.texture.src };
    changed = true;
  }
  if (changed) { await map.setFlag(M, "dungeonPathing.tileStates", states); out.push("Map005: tile kinds recorded (story, camp)"); }
}

export async function migrate(game, log) {
  const out = [];
  const { item, created } = await ensureCoreActionSkill(game, CROSS_HALL, log);
  out.push(`Cross the Bridge ${created ? "created" : "already there"} (${item?.id ?? "?"})`);
  const gate = await authorGate(out, log);
  const battle = await authorBattleScene(out);
  const bridge = await authorBridge(battle, gate, out);
  await convertMap005(bridge, out);
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") };
}
