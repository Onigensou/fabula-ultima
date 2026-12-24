/**
 * Mystery of Mistilteinn, CS001 section F: the Ravenfall Bridge tutorial battle.
 * Campaign "mistilteinn" only (manifest tag), so Dragonslayer worlds never see it.
 *
 *  1. Objective "Help the Driver" (coreAction objective:help_driver, grant-only):
 *     【MIG + DEX】 vs DL 7; a success asks the free-the-carriage conflict event to
 *     add a section to the Free the Carriage clock (the event caps Help at 2 a round).
 *  2. Actor "??? — Writhing Appendage" (D20: no name, portrait, silhouette or voice):
 *     a Lv 5 soldier, HP 60, DEF 9 / MDEF 9. Lash (melee, vs DEF) and Gorge Spray
 *     (ranged, up to two creatures, Ice, vs MDEF), so neither defence alone shuts it out.
 *     Token = the battler on Forge, its storm shroud (near-black) baked into the art, so every
 *     battle effect that copies the sprite shows the shape too (a token tint was lost on attack:
 *     Oni, port watch 2026-12-24); its lower half fades out, rising from the gorge.
 *  3. Battle scene "R00 Ravenfall Bridge (Battle)": Training Ground's settings, the
 *     bridge art (map A, approved r9), conflict mode, conflict event free-the-carriage.
 *     Its 3D stage preset + depth map are keyed by the art's file name
 *     (battle-stage-3d-rules.js, assets/battle-depth/).
 *
 * IDEMPOTENT: each piece is found by its flag first; a found actor gets its stats and
 * moves re-stamped from this file (so a [TUNE] edit here reaches the world on re-run).
 */

import { ensureCoreActionSkill } from "./_action-skill-author.js";

export const key = "2026-12-24-cs001-ravenfall-battle";
export const description = "Mistilteinn CS001: Help the Driver objective, ??? — Writhing Appendage, Ravenfall Bridge battle scene (free-the-carriage).";

const M = "fabula-ultima-companion";
const FLAG = "cs001Battle";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const MIST = FORGE + "Campaign/Mystery%20of%20Mistilteinn/";
export const BATTLE_ART = MIST + "bg/battle/bg_ravenfall-bridge-battle_storm_01.webp";
export const BATTLER_ART = MIST + "char/char_writhing-appendage_battler.webp?v=2";   // v2: shroud + fade baked in
export const FOE_NAME = "??? — Writhing Appendage";
export const SCENE_NAME = "R00 Ravenfall Bridge (Battle)";
const SCENE_NAV = "Ravenfall Bridge";
const BATTLE_TEMPLATE = "Training Ground";
const TINT = "#ffffff";   // the mockup's storm shroud (#2a3346) is baked into the v2 art

// Donors shared with the Dragonslayer content (dragons-gate migration): a monster shell
// and one melee / one active skill to copy the CSB item shape from.
const SHELL_ACTOR = "fCxslZazJKtQWsKP";
const DONOR = {
  melee:  { actor: "STmBv9N66tZxSNCx", item: "SZc2mYVhrmtOMSVm" },
  active: { actor: "STmBv9N66tZxSNCx", item: "0v5EYWSTa4pdAU8U" },
  empty:  { world: "SUYqRKHBGXUhiOL1" },
};

// ── 1. Objective ─────────────────────────────────────────────────────────────
export const HELP_DL = 7;   // [TUNE] the mockup slider default; the event's card text reads the same number
export const HELP_DRIVER = {
  coreAction: "objective:help_driver",
  name: "Help the Driver",
  img: "icons/svg/wing.svg",
  flags: { objectiveScope: "none" },
  props: {
    skill_type: "Active",
    isCheck: true,
    check_mode: "open",
    rolled_atr1: "MIG",
    rolled_atr2: "DEX",
    check_difficulty_level: String(HELP_DL),
    isReaction: false,
    skill_target: "Self",
    cost: "",
    max_level: "1",
    on_activate_effect_ref: "help_driver_push",
    description:
      `<p>Put your shoulder to the wheel. <strong>【MIG + DEX】</strong> vs <strong>DL ${HELP_DL}</strong>.</p>` +
      "<p>On a success, <strong>Free the Carriage</strong> gains 1 section. Max 2 from Help per round.</p>",
    effect_table: {
      "0": {
        effect_label: "help_driver_push",
        effect_kind: "conflict_event_action",
        conflict_action: "help_driver",
        target_ref: "self",
        condition_formula: `TOTAL >= ${HELP_DL}`,
      },
    },
  },
  activeEffects: [],
};

// ── 2. The monster ───────────────────────────────────────────────────────────
// Priced against four fresh Lv 5 PCs (mockup party HP 46-60, DEF 8-10): one Lash is
// HR + 5 = 6..15, so a focused PC (46 HP) survives a worst round of two max Lashes (30).
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const ap = (name, condition, priority, o = {}) => ({
  $deleted: false, action_pattern_name: name, action_pattern_condition: condition,
  action_pattern_value_1: "0", action_pattern_value_2: "100", action_pattern_string: "",
  action_pattern_priority: String(priority), action_pattern_target_focus: "auto",
  action_pattern_focus_status: "", action_pattern_cooldown: "0", action_pattern_hp_reserve: "0",
  action_pattern_hp_ceiling: "0", action_pattern_chance: "", ...o,
});
const HR = (n) => `<strong>【HR + ${n}】</strong>`;
// Damage types link to their "Elemental Type" item (hover tooltip), as every monster move does.
const typeLink = (name) => {
  const it = game.items?.find?.((i) => i.name === name && i.folder?.name === "Elemental Type");
  return it ? `<a class="content-link" data-uuid="Item.${it.id}" data-id="${it.id}" data-type="Item" data-tooltip="Item"><strong>${name}</strong></a>` : `<strong>${name}</strong>`;
};

export const STATS = Object.freeze({
  level: 5, rank: "soldier", hp: 60, mp: 30,
  dice: { dex: 8, ins: 8, mig: 10, wlp: 6 },
  defMod: 1, mdefMod: 1,            // DEF 9 (d8 + 1), MDEF 9 (d8 + 1)
  lashBonus: 5, sprayBonus: 0,
});

function skillSpecs() {
  return [
    { donor: "melee", list: "attack", props: {
        name: "Lash", skill_type: "Attack", action_command: "attack", skill_range: "Melee", skill_target: "One Creature",
        rolled_atr1: "MIG", rolled_atr2: "DEX", check_bonus: "0", isCheck: true,
        damage_bonus: String(STATS.lashBonus), type_damage: "Physical", defense_target_type: "def",
        description: `<p>Deals ${HR(STATS.lashBonus)} ${typeLink("Physical")}&nbsp;damage to one creature.</p>`,
      } },
    { donor: "active", list: "active", props: {
        name: "Gorge Spray", skill_type: "Active", action_command: "skill", skill_range: "Range", skill_target: "Up to two creatures",
        rolled_atr1: "MIG", rolled_atr2: "WLP", check_bonus: "0", isCheck: true,
        damage_bonus: String(STATS.sprayBonus), type_damage: "ice", defense_target_type: "mdef",
        description: `<p>Deals ${HR(STATS.sprayBonus)} ${typeLink("Ice")}&nbsp;damage to up to two creatures.</p>`,
      } },
  ];
}
// Lash most turns, Gorge Spray about one turn in three.
const AI = [
  ap("Gorge Spray", "always", 2, { action_pattern_chance: "35" }),
  ap("Lash", "always", 1),
];

const byFlag = (coll, k) => coll.find((d) => d.getFlag?.(M, FLAG) === k || d.flags?.[M]?.[FLAG] === k) ?? null;
const LIST_OF = { attack: "attack_list", active: "skill_active_list" };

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
  Object.assign(p, spec.props);
  d.name = spec.props.name;
  d.effects = [];
  return d;
}

function mirrorRow(list, item) {
  const p = item.system.props;
  const base = { name: item.name, id: "${item.id}", uuid: item.uuid, roll: "" };
  if (list === "attack") return { ...base, active_target: p.skill_target, attribute_die1: p.rolled_atr1, attribute_die2: p.rolled_atr2, attack_description: p.description };
  return { ...base, active_target: p.skill_target, active_cost: p.cost, active_duration: p.duration, active_description: p.description };
}

/** The stat block, as actor update keys (stamped on create and on every re-run). */
function statUpdate() {
  const { dice: d } = STATS;
  return {
    "system.props.level": String(STATS.level), "system.props.npc_rank": STATS.rank,
    "system.props.dex_base": String(d.dex), "system.props.ins_base": String(d.ins), "system.props.mig_base": String(d.mig), "system.props.wlp_base": String(d.wlp),
    "system.props.dex_current": d.dex, "system.props.ins_current": d.ins, "system.props.mig_current": d.mig, "system.props.wlp_current": d.wlp,
    "system.props.max_hp": String(STATS.hp), "system.props.current_hp": String(STATS.hp),
    "system.props.max_mp": String(STATS.mp), "system.props.current_mp": String(STATS.mp),
    "system.props.init": String(Math.round((d.dex + d.ins) / 2)),
    "system.props.def_mod": `+${STATS.defMod}`, "system.props.mdef_mod": `+${STATS.mdefMod}`,
    "system.props.defense": d.dex + STATS.defMod, "system.props.magic_defense": d.ins + STATS.mdefMod,
  };
}

function buildActor(folderId) {
  const shell = game.actors.get(SHELL_ACTOR);
  if (!shell) throw new Error(`shell donor ${SHELL_ACTOR} missing`);
  const d = shell.toObject();
  const keepId = Object.prototype.hasOwnProperty.call(d.system.props, "id");
  delete d._id; delete d._stats; delete d.sort;
  d.items = []; d.effects = [];
  d.name = FOE_NAME; d.folder = folderId;
  const fu = d.flags?.[M] ?? {};
  d.flags = {
    "custom-system-builder": { version: d.flags?.["custom-system-builder"]?.version ?? "4.8.5" },
    [M]: { layoutRef: fu.layoutRef, spriteShadow: true, [FLAG]: "actor" },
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
  Object.assign(p, {
    name: FOE_NAME, species: "MONSTER", subtype_list: "", attribute: "DARK",
    activation: "1", traits: "",
    zenit_reward_min: "0", zenit_reward_max: "0",
    // Study reveals nothing about whose limb it is (D20).
    study_text: "<p>A limb as thick as a mast, risen out of the gorge in the storm. Whatever it belongs to stays below the mist.</p>",
    tactic_notes: "",
    img: BATTLER_ART, sprite_standard: BATTLER_ART, sprite_battle: BATTLER_ART,
    // D20: no portrait anywhere. Cut-ins stay empty.
    cut_in_critical: "", cut_in_fumble: "", cut_in_zero_power: "",
    // The art faces right; the mockup draws both appendages mirrored (renderBattle flip: true).
    battle_facing_direction: "left", default_facing_direction: "right",
    override_all_damage_type: "None", override_attack_damage_type: "None", override_damage_type: "None", override_spell_damage_type: "None",
    critical_damage_multiplier: 1, minimum_critical_dice: 6, enmity: 100, shield_type: "PHYSICAL", shield_value: "0",
  });
  d.img = BATTLER_ART;
  const tok = d.prototypeToken;
  tok.name = FOE_NAME; tok.actorLink = false; tok.disposition = -1;
  return { data: foundry.utils.mergeObject(d, foundry.utils.expandObject(lookUpdate()), { inplace: false }), keepId };
}

// [TUNE] Size on the board: the mockup draws the appendages 400 / 470 px tall at 1920x1080
// (back / front slot). The token stays 1x2 so the formation keeps the two enemy slots the
// mockup was framed on (a bigger token moves them); the art is scaled up from its foot.
// anchorY 0.75 puts the art's foot on the token box's bottom edge (the texture anchor sits at the box centre).
export const TOKEN = Object.freeze({ w: 1, h: 2, scale: 2.4, anchorX: 0.5, anchorY: 0.75 });
function lookUpdate() {
  return {
    "img": BATTLER_ART, "system.props.img": BATTLER_ART, "system.props.sprite_standard": BATTLER_ART, "system.props.sprite_battle": BATTLER_ART,
    "prototypeToken.width": TOKEN.w, "prototypeToken.height": TOKEN.h,
    "prototypeToken.texture.src": BATTLER_ART, "prototypeToken.texture.tint": TINT,
    "prototypeToken.texture.scaleX": TOKEN.scale, "prototypeToken.texture.scaleY": TOKEN.scale, "prototypeToken.texture.fit": "contain",
    "prototypeToken.texture.anchorX": TOKEN.anchorX, "prototypeToken.texture.anchorY": TOKEN.anchorY,
    "system.props.battle_facing_direction": "left", "system.props.default_facing_direction": "right",
  };
}

async function authorFoe(out) {
  const existing = byFlag(game.actors, "actor");
  if (existing) {
    await existing.update({ ...statUpdate(), ...lookUpdate() });
    // Moves: re-stamp the authored props on the owned items (a [TUNE] edit reaches the world).
    for (const spec of skillSpecs()) {
      const it = existing.items.find((i) => i.name === spec.props.name);
      if (it) await it.update(Object.fromEntries(Object.entries(spec.props).map(([k, v]) => [`system.props.${k}`, v])));
    }
    out.push(`${FOE_NAME}: re-stamped ${existing.id}`);
    return existing;
  }
  let folder = game.folders.find((f) => f.type === "Actor" && f.name === "Mistilteinn Monsters");
  if (!folder) folder = await Folder.create({ type: "Actor", name: "Mistilteinn Monsters", color: "#3b3550" });
  const { data, keepId } = buildActor(folder.id);
  const actor = await Actor.create(data);
  const empty = (() => { const e = donorDoc(DONOR.empty).toObject(); delete e._id; delete e.folder; delete e.sort; delete e._stats; return e; })();
  const specs = skillSpecs();
  const made = await actor.createEmbeddedDocuments("Item", [...specs.map(buildItem), empty]);
  const lists = { attack_list: {}, normal_spell_list: {}, skill_active_list: {}, skill_passive_list: {} };
  for (const spec of specs) {
    const it = made.find((i) => i.name === spec.props.name);
    if (it) lists[LIST_OF[spec.list]][it.id] = mirrorRow(spec.list, it);
  }
  const emptyIt = made.find((i) => i.name === "(Empty)");
  const upd = {
    ...statUpdate(),
    "system.props.action_pattern_table": table(AI),
    "system.props.steal_percentage_table": { 0: { $deleted: false, loot_id: "(Empty)", loot_percentage: "100" } },
    "system.props.stealable_loot": emptyIt ? { [emptyIt.id]: { name: "(Empty)", id: "${item.id}", uuid: emptyIt.uuid, loot_description: emptyIt.system?.props?.description ?? "", roll: "" } } : {},
  };
  for (const [k, v] of Object.entries(lists)) upd[`system.props.${k}`] = v;
  if (keepId) { upd["system.props.id"] = actor.id; upd["system.props.uuid"] = actor.uuid; }
  await actor.update(upd);
  out.push(`${FOE_NAME}: created ${actor.id} (${made.length} items)`);
  return actor;
}

// ── 3. Battle scene ──────────────────────────────────────────────────────────
const STRIP = ["_id", "tokens", "tiles", "walls", "lights", "sounds", "notes", "drawings", "regions", "templates", "thumb", "_stats"];

async function authorBattleScene(out) {
  const existing = byFlag(game.scenes, "battle");
  if (existing) {
    if (existing.background?.src !== BATTLE_ART) await existing.update({ "background.src": BATTLE_ART });
    out.push(`battle scene: already ${existing.name}`);
    return existing;
  }
  const tpl = game.scenes.getName(BATTLE_TEMPLATE);
  const base = tpl ? tpl.toObject() : { width: 2560, height: 1270, grid: { size: 110 } };
  for (const k of STRIP) delete base[k];
  const general = { ...(base.flags?.[M]?.oniFabula?.general ?? {}), sceneMode: "conflict", conflictEvent: "free-the-carriage", navigationName: SCENE_NAV };
  const data = foundry.utils.mergeObject(base, {
    name: SCENE_NAME, navName: SCENE_NAV, navigation: false, active: false,
    width: 2560, height: 1270, padding: 0,
    background: { src: BATTLE_ART },
    flags: { [M]: { [FLAG]: "battle", oniFabula: { ...(base.flags?.[M]?.oniFabula ?? {}), general } } },
  }, { inplace: false });
  if (tpl?.folder) data.folder = tpl.folder.id;
  const scene = await Scene.create(data);
  out.push(`battle scene: created ${scene.name} (${scene.id})`);
  return scene;
}

export async function migrate(game, log) {
  const out = [];
  const { item, created } = await ensureCoreActionSkill(game, HELP_DRIVER, log);
  out.push(`Help the Driver ${created ? "created" : "already there"} (${item?.id ?? "?"})`);
  await authorFoe(out);
  await authorBattleScene(out);
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") };
}
