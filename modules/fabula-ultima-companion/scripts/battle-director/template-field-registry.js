// Template field registry — the SINGLE source of truth for declarative
// row-fields the engine reads out of the dynamic tables `effect_table` and
// `reaction_config_table`.
//
// WHY THIS EXISTS (read before adding any new declarative field):
//   CSB dynamic-table rows only expose a field in the sheet if the table's
//   `rowLayout` declares a COLUMN for it. A field authored via migration but
//   with no column is "data-only": it works in the harness (which never opens a
//   sheet) but is uneditable in the UI and can be stripped on sheet save. This
//   gap has bitten us repeatedly (menu_* fields, free_hr_as_zero, …) because the
//   miss is invisible to behavioral tests.
//
//   The every-boot sync in _module-boot.js consumes THIS registry to ensure each
//   field has a column on every template that carries the matching table —
//   self-healing, like the dropdown-OPTION sync does for select values. So:
//
//   ➜ TO ADD A NEW DECLARATIVE effect_table / reaction_config_table FIELD:
//       1. add ONE entry here (key + column def), and
//       2. read it in the engine.
//     The boot sync exposes it on every template automatically. DO NOT hand-write
//     a per-field "add column" migration; DO NOT rely on data-only fields.
//   See [[feedback_csb_template_gating]].
//
// Column-def shape mirrors CSB rowLayout entries. `visibilityFormula: ""` =
// always visible. Helper builders below cover the common shapes.

import { RESOURCE_REGISTRY } from "./resources.js";

const OAM_VIS = `equalText(sameRow("effect_kind",''), "open_action_menu")`;
// Damage-effect visibility gates.
const DEAL_VIS = `equalText(sameRow("effect_kind",''), "deal_damage")`;
const ADJUST_VIS = `equalText(sameRow("effect_kind",''), "adjust_damage")`;
const DEAL_OR_ADJUST_VIS = `or(equalText(sameRow("effect_kind",''), "deal_damage"), equalText(sameRow("effect_kind",''), "adjust_damage"))`;
const TGT_VIS = `equalText(sameRow("effect_kind",''), "targeting")`;
const APPLY_AE_VIS = `equalText(sameRow("effect_kind",''), "apply_ae")`;
const KEYWORD_VIS = `equalText(sameRow("effect_kind",''), "apply_action_keyword")`;
const CONSUME_RES_VIS = `equalText(sameRow("effect_kind",''), "consume_resource")`;
// consume_item — spend one unit of a carried consumable (Life Charm spends
// itself when its death-save fires). The permanent twin of hide_item.
const CONSUME_ITEM_VIS = `equalText(sameRow("effect_kind",''), "consume_item")`;
// play_pose — show a battler pose on the row's targets (Life Charm's KO fall).
const PLAY_POSE_VIS = `equalText(sameRow("effect_kind",''), "play_pose")`;
// adjust_charges — charge arithmetic on a target's named charge-AE.
const ADJUST_CHARGES_VIS = `equalText(sameRow("effect_kind",''), "adjust_charges")`;
// trigger_status — fire a charge-based status's own tick N× on the target(s).
const TRIGGER_STATUS_VIS = `equalText(sameRow("effect_kind",''), "trigger_status")`;
// free_action — perform ONE free turn-action (skill name / "self" / type).
const FREE_ACTION_VIS = `equalText(sameRow("effect_kind",''), "free_action")`;
// action_ref is shared by free_action (what to perform) and play_animation (whose
// animation_script to play). Widened 2026-09-21 — a WIDER gate can never hide
// authored data, so reconcileVis is safe on the existing column.
const ACTION_REF_VIS = `or(equalText(sameRow("effect_kind",''), "free_action"), equalText(sameRow("effect_kind",''), "play_animation"), equalText(sameRow("effect_kind",''), "start_gauge"))`;
// start_gauge — a bar the bearer fills without spending turns (gauge.js, Overdrive).
const GAUGE_VIS = `equalText(sameRow("effect_kind",''), "start_gauge")`;
// remove_ae is the canonical AE-deletion kind; remove_tagged_ae is its alias.
const REMOVE_AE_VIS = `or(equalText(sameRow("effect_kind",''), "remove_ae"), equalText(sameRow("effect_kind",''), "remove_tagged_ae"))`;
// prompt_number — interactive amount picker (Blazing Tether's Burn-stack move).
const PROMPT_NUMBER_VIS = `equalText(sameRow("effect_kind",''), "prompt_number")`;
// prompt_element — interactive damage-type picker (Meteor Shower). Stores the
// chosen element string under prompt_var, read later as VAR_<NAME>.
const PROMPT_ELEMENT_VIS = `equalText(sameRow("effect_kind",''), "prompt_element")`;
// roll_dice — auto-roll NdX and stash the total in VAR_<prompt_var>. The
// auto-rolling counterpart to prompt_number; feeds adjust_charges / adjust_damage
// / grant amounts a real die result (Fatigue 1d6, Instability 1d8).
const ROLL_DICE_VIS = `equalText(sameRow("effect_kind",''), "roll_dice")`;
// prompt_var is shared by prompt_number (amount), prompt_element (element), and
// roll_dice (rolled total).
const PROMPT_VAR_VIS = `or(equalText(sameRow("effect_kind",''), "prompt_number"), equalText(sameRow("effect_kind",''), "prompt_element"), equalText(sameRow("effect_kind",''), "roll_dice"))`;
// confirm — N-button decision dialog (gate or branch).
const CONFIRM_VIS = `equalText(sameRow("effect_kind",''), "confirm")`;
// Shared free-action GRANT fields (bonuses / cost) — used by BOTH the legacy
// open_action_menu free_mode grant AND the new free_action kind.
const FREE_GRANT_VIS = `or(equalText(sameRow("effect_kind",''), "open_action_menu"), equalText(sameRow("effect_kind",''), "free_action"))`;
// notify — surface a message (stub branches / info).
const NOTIFY_VIS = `equalText(sameRow("effect_kind",''), "notify")`;
const SUMMON_VIS = `equalText(sameRow("effect_kind",''), "summon")`;
// change_damage_element — override the in-flight attack's element (Tinkerer Infusions).
const CHANGE_EL_VIS = `equalText(sameRow("effect_kind",''), "change_damage_element")`;
const CHECK_DIE_SWAP_VIS = `equalText(sameRow("effect_kind",''), "check_die_swap")`;
// adjust_accuracy — action-level accuracy override (Magical Artillery, Adversity,
// Cognitive Focus, Crossfire). The DEFENDER twin (adjust_defense) reuses no fields.
const ADJUST_ACC_VIS = `equalText(sameRow("effect_kind",''), "adjust_accuracy")`;
// adjust_defense — the reactor's own DEF/MDEF for the in-flight action (Verónica,
// Terror Gaze's target-owned "always hits a Frightened creature").
const ADJUST_DEF_VIS = `equalText(sameRow("effect_kind",''), "adjust_defense")`;
// modify_turns — adjust a target's action count this round / next turn (Stop).
const MODIFY_TURNS_VIS = `equalText(sameRow("effect_kind",''), "modify_turns")`;
// create_bond — form an FU Bond (emotion) toward a creature (Heart of Darkness).
const CREATE_BOND_VIS = `equalText(sameRow("effect_kind",''), "create_bond")`;
// trigger_opportunity — offer N distinct Opportunity wheel picks (A Million Possibility).
const TRIGGER_OPP_VIS = `equalText(sameRow("effect_kind",''), "trigger_opportunity")`;
const SET_CHECK_DIE_VIS = `equalText(sameRow("effect_kind",''), "set_check_die")`;
// check_buff — a PASSIVE action-scoped Check bonus on an equipped gear's linked
// _skill, read at the action's COMPUTE by sumEquippedCheckBuffs (Encyclopedia +2
// Study, Sneaker +2 Stealth, Cat Ears +1 Any). Its two fields were data-only.
const CHECK_BUFF_VIS = `equalText(sameRow("effect_kind",''), "check_buff")`;
// adjust_grant — the heal/restore twin of adjust_accuracy: boost an in-flight
// action's PER-TARGET grant amount (Cognitive Focus, Potion Rain, the Retainer
// uniforms' "+5 HP/MP from your potions").
const ADJUST_GRANT_VIS = `equalText(sameRow("effect_kind",''), "adjust_grant")`;
// group_check — a FU Group Check (leader + helpers vs one DL) whose leader
// result lands in a chain var for a later row to branch on. Sibling of
// save_check, which instead rolls N independent per-target saves.
const GROUP_CHECK_VIS = `equalText(sameRow("effect_kind",''), "group_check")`;
const SET_OUTCOME_VIS = `equalText(sameRow("effect_kind",''), "set_battle_outcome")`;
const LEAVE_COMBAT_VIS = `equalText(sameRow("effect_kind",''), "leave_combat")`;
const CLOCK_VIS       = `equalText(sameRow("effect_kind",''), "clock_advance")`;
const CONFLICT_ACTION_VIS = `equalText(sameRow("effect_kind",''), "conflict_event_action")`;
// weapon_read — the adaptive weapon-efficiency window (Rakshasa's Adaptive
// Defense). See skill-effects.applyWeaponReadEffect.
const WEAPON_READ_VIS = `equalText(sameRow("effect_kind",''), "weapon_read")`;
const SAVE_CHECK_VIS  = `equalText(sameRow("effect_kind",''), "save_check")`;
// contest_check — performer AND target both roll; higher total wins, ties reroll.
// It borrows save_check's TARGET-side columns (save_attr1/2 name the attributes
// the targets roll, save_mode says how) rather than growing a parallel set, so
// SAVE_OR_CONTEST_VIS widens those three. Widening a gate only ever reveals more
// cells, which is why these carry reconcileVis onto the existing columns; the
// DL/tier columns keep the narrow save_check gate because a contest has no DL.
const CONTEST_VIS = `equalText(sameRow("effect_kind",''), "contest_check")`;
const SAVE_OR_CONTEST_VIS = `or(${SAVE_CHECK_VIS}, ${CONTEST_VIS})`;
// hide_item — take a gear off a creature and vanish it until the fight is over.
const HIDE_ITEM_VIS = `equalText(sameRow("effect_kind",''), "hide_item")`;

// ── reaction_config_table visibility ─────────────────────────────────────────
// The trigger-specific FILTER cells. Gated by coarse trigger FAMILY (declared in
// reaction-triggers.config.js) rather than per-trigger capability: 15 of the 26
// reaction columns used to render on every row, so a simple "when does the enemy
// take damage" row showed a dozen cells that could never apply to it.
//
// ⚠ A gate here HIDES data it excludes — the value survives in the row but
// becomes uneditable. Every family below is a measured superset of the triggers
// its cells are actually authored against; before NARROWING one, re-check with
//   node tools/csb-template/bin/visibility-audit.js
// which flags a gate that references a field no column supplies (the exact way
// reaction_passive_target went dark) plus every data-only key.
const TRIG = `sameRow("reaction_trigger",'')`;
const RESOURCE_TRIG_VIS = `triggerInFamily(${TRIG}, "resource")`;
const STATUS_TRIG_VIS = `triggerInFamily(${TRIG}, "status")`;
const ACTION_TRIG_VIS = `triggerInFamily(${TRIG}, "action")`;
// Passive target is meaningless only when the row is switched OFF entirely.
// (It was gated on `reaction_isPassive` — a legacy prop with no column, set on
// ZERO of 544 live rows, so all 142 authored values were invisible.)
const PASSIVE_LIVE_VIS = `not(equalText(sameRow("reaction_passive_mode",''), "off"))`;

// ── substitute_cost — pay a cost out of a different resource pool. ───────────
const SUBSTITUTE_COST_VIS = `equalText(sameRow("effect_kind",''), "substitute_cost")`;
// ── adjust_cost — retune the in-flight action's own cost. ────────────────────
const ADJUST_COST_VIS = `equalText(sameRow("effect_kind",''), "adjust_cost")`;

// Resource dropdowns are DERIVED from the resource registry, never hand-copied:
// resources.js promises "add a row and that's it", and a hand-written option list
// silently breaks that promise (a `shield` row would render with no matching
// option and be stripped on the next sheet save).
const RESOURCE_OPTIONS = Object.entries(RESOURCE_REGISTRY)
  .map(([key, def]) => ({ key, value: def.label ?? key }));

// `reconcileVis: true` = "this gate has been checked against the live corpus and
// may be pushed onto columns that ALREADY exist". Without it the boot sync only
// applies the gate to a column it creates, which is the safe default: a narrower
// gate hides authored data. Check with tools/csb-template/bin/visibility-audit.js
// before setting it.
function textCol(key, colName, { tooltip = "", vis = "", reconcileVis = false } = {}) {
  return {
    key, colSpan: 1, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0,
    tooltip, visibilityFormula: vis, reconcileVis,
    type: "textField", size: "full-size", label: "", defaultValue: "", autocomplete: "", align: "left",
    colName, readonlyPredefined: false,
  };
}
function checkboxCol(key, colName, { tooltip = "", vis = "", defaultChecked = false, reconcileVis = false } = {}) {
  return {
    key, colSpan: 1, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0,
    tooltip, visibilityFormula: vis, reconcileVis,
    type: "checkbox", size: "full-size", label: "", defaultChecked, align: "left",
    colName, readonlyPredefined: false,
  };
}
function selectCol(key, colName, options, { tooltip = "", vis = "", defaultValue = "", reconcileVis = false } = {}) {
  return {
    key, colSpan: 1, rowSpan: 1, cssClass: "", role: 0, editRole: 0, permission: 0,
    tooltip, visibilityFormula: vis, reconcileVis,
    type: "select", size: "full-size", label: "", defaultValue, selectedOptionType: "custom",
    options: options.map((o) => ({ ...o })), align: "left",
    colName, readonlyPredefined: false,
  };
}

// ── effect_table declarative fields ──────────────────────────────────────────
// (Only fields prone to being added/forgotten are listed; the ensure-pass is a
// no-op for columns that already exist, so listing a stable field is harmless.)
export const EFFECT_TABLE_REQUIRED_COLUMNS = [
  // remove_ae — the ONE AE-deletion verb. `ae_template_ref` (name) is a real
  // column; `filter_tag` is NOT (it is authored on 76 rows and has never had
  // one — see the data-only list from visibility-audit) so it is registered
  // below rather than assumed present.
  checkboxCol("include_persistent", "Incl. Persistent Counters", { tooltip: "remove_ae: also delete AEs whose lifetimeMode is persistent_counter (clocks / point-pools). OFF by default so Dispel and Cleanse can never strip a resource tracker; turn ON when a skill clears a counter IT applied (e.g. Bimagus sweeping its own MP budget at turn end).", vis: REMOVE_AE_VIS }),
  // open_action_menu config
  // Gate covers every kind whose handler READS row.menu_title: open_action_menu
  // (:7548, :7626), prompt_element (:3527), remove_ae / remove_tagged_ae
  // (:9680, :9734) and transfer_ae (:8765). An earlier arming of this entry
  // covered only the first two and left 19 engine-read cells uneditable —
  // `reconcileVis: true` claims the gate was checked against live data, so the
  // check has to cover the handlers, not just the obvious kind.
  // 10 further cells (chain ×5, targeting ×5) stay hidden deliberately: no
  // handler reads menu_title on those kinds, so they are inert data.
  textCol("menu_title", "Menu Title", { tooltip: "Prompt title above the option list (open_action_menu, prompt_element, remove_ae / remove_tagged_ae, transfer_ae).", vis: `or(or(${OAM_VIS}, ${PROMPT_ELEMENT_VIS}), or(${REMOVE_AE_VIS}, equalText(sameRow("effect_kind",''), "transfer_ae")))`, reconcileVis: true }),
  textCol("menu_subtitle", "Menu Subtitle", { tooltip: "Prompt subtitle / instruction line.", vis: OAM_VIS }),
  textCol("menu_pick_count", "Pick Count", { tooltip: "How many options to choose (number or formula, default 1).", vis: OAM_VIS }),
  textCol("menu_option_refs", "Option Refs", { tooltip: "Comma-separated effect_label refs offered by this menu, in order.", vis: OAM_VIS }),
  textCol("menu_option_labels", "Option Labels", { tooltip: "Pipe (|)-separated display labels, paired with Option Refs.", vis: OAM_VIS }),
  textCol("menu_option_descriptions", "Option Descriptions", { tooltip: "Pipe (|)-separated descriptions, paired with Option Refs.", vis: OAM_VIS }),
  textCol("menu_option_icons", "Option Icons", { tooltip: "Optional pipe (|)-separated icon image paths, paired with Option Refs. Blank = no icon (plain row).", vis: OAM_VIS }),
  textCol("menu_option_colors", "Option Colors", { tooltip: "Optional pipe (|)-separated accent colors (CSS), paired with Option Refs. Blank = no accent.", vis: OAM_VIS }),
  // Dynamic option sources (skill-effects buildDynamicMenuOptions). Engine-read
  // since the Arcanist summon loop, never declared: Hina's wired Bind and Summon
  // row lived on these two keys alone, and an undeclared key is pruned by the
  // next reloadTemplate — the loop went dark with no error.
  textCol("menu_dynamic_source", "Dynamic Options", { tooltip: "Build the option list at runtime instead of from Option Refs: arcanum (the caster's bound Arcana — Bind and Summon), clock (live clocks) or subject_actions (the trigger subject's basic attacks + spells; each pick runs the FIRST Option Ref with the picked action's name remembered — Lockdown).", vis: OAM_VIS }),
  textCol("summon_cost_formula", "Summon Cost", { tooltip: "Dynamic source arcanum: MP cost formula to summon (default 40). Free while an Arcanum is merged.", vis: OAM_VIS }),
  // Who answers the menu. Engine-read (promptMenuList) since Cruel Ultimatum but
  // never declared, so the next reloadTemplate would prune it. "target" routes the
  // pick to the online owner of the action's first target (Reassuring Presence:
  // the covered ally chooses the status "of their choice"); no online owner ->
  // the reactor's own routing. Blank = the reactor (owner-remote or GM-local).
  selectCol("menu_responder", "Menu Responder", [
    { key: "",       value: "Reactor (default)" },
    { key: "target", value: "Target: the action target's owner picks" },
    { key: "enemy",  value: "Enemy: the victim side picks (first answer wins)" },
  ], { tooltip: "open_action_menu: who picks. Blank = the reacting creature's owner (GM for NPCs). target = the online owner of the first action target (falls back to blank). enemy = players on the opposite side, first answer wins.", vis: OAM_VIS }),
  checkboxCol("menu_hide_disabled", "Hide Disabled", { tooltip: "Hide every disabled (gate-failed) option instead of showing it greyed. Default off = show greyed (per-option disable_ui_type). Turn on for large gated menus (e.g. Invocation) where 10+ unavailable options would be noise.", vis: OAM_VIS }),
  // free-action grant config (open_action_menu free_mode — High Speed, Hawkeye
  // option b, On the Hunt). free_mode + allowed_types were historically added by
  // a dedicated column migration but never registry-backed, so a fresh template
  // or an un-migrated co-dev world could lack them (data-only / strippable). List
  // them here so the boot-3b sync self-heals the columns everywhere.
  checkboxCol("free_mode", "Free Mode", { tooltip: "Grant a FREE ACTION + mini-turn (no inline picker) instead of showing menu options. Pairs with Allowed Types / Free: HR as 0.", vis: OAM_VIS }),
  textCol("allowed_types", "Allowed Types", { tooltip: "Free Mode only: comma-separated action types the granted free action is limited to (e.g. \"Attack\"). Blank = any.", vis: OAM_VIS }),
  checkboxCol("free_hr_as_zero", "Free: HR as 0", { tooltip: "Granted free attack treats High Roll as 0 for damage (Hawkeye option b / Soaring Strike). Pairs with Free Mode.", vis: OAM_VIS }),
  textCol("free_weapon_range", "Free: Weapon Range", { tooltip: "Restrict a granted Attack to a weapon range class: melee | ranged. Blank = any. RAW shapes like Counterattack (\"this attack must be a melee attack\"). action_ref is a TYPE filter and allowed_skill_refs never reaches the Attack path, so this is the only knob that narrows WHICH weapon a free Attack may use.", vis: FREE_GRANT_VIS, reconcileVis: true }),
  // deal_damage / adjust_damage config — these kinds were added (deal_damage;
  // adjust_damage from the add_damage+modify_damage_taken unify) without any
  // effect_table columns, so their rows showed only the Kind dropdown and the
  // damage values were data-only / uneditable in the sheet. See
  // [[feedback_csb_template_gating]].
  textCol("damage_element", "Damage Element", { tooltip: "deal_damage element: fire/ice/bolt/earth/air/light/dark/physical/poison (default elementless).", vis: DEAL_VIS }),
  checkboxCol("damage_ignore_affinity", "Ignore Affinity", { tooltip: "deal_damage lands flat — skips RS/VU/IM/AB + condition-forced VU (for fixed/'true' damage like an opposed-check consequence). DR/shield still apply.", vis: DEAL_VIS }),
  textCol("damage_keywords", "Damage Keywords", { tooltip: "Comma-separated action keywords carried by THIS damage instance (the effect-damage counterpart of a weapon's action_keywords). Read today: crush = bypasses Immunity and damage reduction (skips flat + % DR, a reducing weapon-efficiency and a <1 damage_taken_mult; RS/IM/AB read as NE, VU stays VU). expose = affinity one stage lower for this hit (AB→IM→RS→NE→VU). Crush applies first, then Expose. The CLAMP keywords — ignore_resistance (RS→NE), ignore_immunity (RS+IM→NE), ignore_absorption (RS+IM+AB→NE) — collapse everything at or below the named rung, compose after both, and do not skip DR. ignore_affinity collapses EVERY affinity incl. VU to NE (\"ignore Affinities\"). The others never touch VU (a bypass strips defence, it must not cancel a vulnerability) and none bypass shields.", vis: DEAL_VIS }),
  checkboxCol("add_target_replace", "Replace Targets", { tooltip: "add_target: the picks REPLACE the action's targets instead of joining them (an original target stays only if the pick includes it). Mathemagic: the spell now targets every creature whose die matches.", vis: `equalText(sameRow("effect_kind",''), "add_target")` }),
  checkboxCol("consume_can_defeat", "Can Defeat Target", { tooltip: "consume_resource: report an HP debit from this row to the battle director so the settle's Crisis and Defeat reactors fire — i.e. this loss can knock the target out. A plain consume writes HP silently, so it can empty the HP bar without ever KO-ing (Crisis still lands via the standing updateActor hook; Defeat does not, because auto-defeat is NPC-only). Turn ON for 'you lose X HP' curses (Cursed Sword); leave OFF for ordinary costs, which should never defeat their payer. To also let the debit take the LAST points instead of refusing when the target is short, set On Empty = drain — that is a separate control.", vis: CONSUME_RES_VIS }),
  // consume_item config — which carried item gets spent. Default subject is the
  // firing skill's container (a gear's linked _skill consumes its own gear), but
  // an AE-carried reaction has no firing skill (resolveDamageReactions runs
  // follow-ups with skill:null), so those MUST name their item. Life Charm.
  textCol("consume_item_name", "Consume Item Name", { tooltip: "consume_item: name of the carried item to spend one unit of (case-insensitive). Required when the row fires from an AE, which has no firing skill to infer a container from. Blank = fall back to Consume Item Id, then the firing skill's container item.", vis: CONSUME_ITEM_VIS }),
  textCol("consume_item_id", "Consume Item Id", { tooltip: "consume_item: exact item id to spend, when a name would be ambiguous. Takes precedence over Consume Item Name.", vis: CONSUME_ITEM_VIS }),
  selectCol("pose_name", "Pose", [
    { key: "ko", value: "KO (held until released)" },
    { key: "idle", value: "Idle (release a held pose)" },
    { key: "hurt", value: "Hurt" },
    { key: "attack", value: "Attack" },
    { key: "cast", value: "Cast" },
    { key: "leap", value: "Leap (held)" },
    { key: "fly", value: "Fly (held)" },
  ], { tooltip: "play_pose: which battler pose to show. Held poses (KO / Leap / Fly) stay until a later play_pose 'idle' releases them.", vis: PLAY_POSE_VIS }),
  // start_gauge config (gauge-rules.js normalizeSpec reads these).
  textCol("gauge_id", "Gauge Id", { tooltip: "start_gauge: the gauge's id (a new gauge with the same id replaces the old one). Blank = overdrive.", vis: GAUGE_VIS }),
  textCol("gauge_name", "Gauge Name", { tooltip: "start_gauge: the name on the bar and the status. Blank = Overdrive.", vis: GAUGE_VIS }),
  textCol("gauge_x", "Gauge Size", { tooltip: "start_gauge: points to fill. A round is worth 10 time points (10 = one round). Default 10.", vis: GAUGE_VIS }),
  textCol("gauge_x_min", "Gauge Size Min", { tooltip: "start_gauge: with Gauge Size Max, a random size from min to max, rolled each time it starts (a repeating gauge rolls again after it goes off). Blank = use Gauge Size.", vis: GAUGE_VIS }),
  textCol("gauge_x_max", "Gauge Size Max", { tooltip: "start_gauge: see Gauge Size Min.", vis: GAUGE_VIS }),
  textCol("gauge_repeat_x_min", "Repeat Size Min", { tooltip: "start_gauge, repeating: the size range after it has gone off once (with Repeat Size Max). Blank = same as the first fill.", vis: GAUGE_VIS }),
  textCol("gauge_repeat_x_max", "Repeat Size Max", { tooltip: "start_gauge: see Repeat Size Min.", vis: GAUGE_VIS }),
  textCol("gauge_empty_fire", "Fire With No Target", { tooltip: "start_gauge: true = when full it goes off even with no legal target; its animation plays, nobody is hit, and it resets / repeats. Blank = a locked gauge holds until it has a target.", vis: GAUGE_VIS }),
  textCol("gauge_fill_time", "Fill: Time", { tooltip: "start_gauge: how fast the round clock fills it (1 = 10 points a round, 0 = time does not fill it). Default 1.", vis: GAUGE_VIS }),
  textCol("gauge_fill_turn", "Fill: Own Turn", { tooltip: "start_gauge: flat points each time the bearer takes a turn. Default 0.", vis: GAUGE_VIS }),
  textCol("gauge_fill_hit", "Fill: Per Hit", { tooltip: "start_gauge: flat points each time the bearer takes damage (one per damage instance). Default 0.", vis: GAUGE_VIS }),
  textCol("gauge_fill_damage", "Fill: Per HP Lost", { tooltip: "start_gauge: points per HP the bearer loses (0.1 = 1 point per 10 HP). Default 0.", vis: GAUGE_VIS }),
  selectCol("gauge_release", "Gauge Release", [
    { key: "round_end", value: "Round end (the round it fills in)" },
    { key: "on_full", value: "As soon as it is full" },
  ], { tooltip: "start_gauge: when a full gauge goes off.", vis: GAUGE_VIS, defaultValue: "round_end" }),
  selectCol("gauge_at_round_end", "At Round End", [
    { key: "full", value: "Only if full" },
    { key: "always", value: "Always (a timed finisher)" },
  ], { tooltip: "start_gauge: at round end, does it go off only when full, or always?", vis: GAUGE_VIS, defaultValue: "full" }),
  checkboxCol("gauge_lock", "Unbreakable", { tooltip: "start_gauge: no damage check and no status stops it (lock icon on the bar); only KO or the battle's end clear it.", vis: GAUGE_VIS }),
  checkboxCol("gauge_repeat", "Gauge Repeats", { tooltip: "start_gauge: after going off, it starts again at 0 instead of ending.", vis: GAUGE_VIS }),
  textCol("gauge_target_focus", "Gauge Target Focus", { tooltip: "start_gauge: how the AI aims action_ref when it goes off — any pattern Target Focus value (lowest_hp_pct, highest_max_hp, ...). Blank = auto.", vis: GAUGE_VIS }),
  selectCol("damage_cause", "Damage Cause", [
    { key: "hazard", value: "Hazard (Burn/Poison/environment — not an attack)" },
    { key: "damage", value: "Damage (creature-inflicted — counts as an attack)" },
  ], { tooltip: "Resource-ledger cause for this deal_damage. hazard (default) won't trip 'player-inflicted damage' reactions; damage = creature-inflicted. Reactions filter via reaction_cause_filter.", vis: DEAL_VIS, defaultValue: "hazard" }),
  selectCol("damage_resource", "Damage Resource", [
    { key: "hp", value: "HP (default)" },
    { key: "mp", value: "MP (MP-burn / drain — clamps at 0, no affinity)" },
  ], { tooltip: "deal_damage: which resource the damage comes off. hp (default) = normal damage with affinity/shield/crisis-ledger; mp = MP-burn (e.g. Curse's drain) via applyDamageToTarget's MP path — clamps at 0, fires the −N loss VFX, no affinity/shield/ledger.", vis: DEAL_VIS, defaultValue: "hp" }),
  // emit_trigger / emit_status — announce that this damage REPRESENTS a status
  // producing its effect (the Burn DoT tick carries these; trigger_status replays
  // it). Emitted DECOUPLED from the HP delta (absorb/immune ticks still count), so
  // a listener ("when a creature's Burn triggers") fires every time. See
  // [[feedback_reaction_origin_filter]] (the status_triggered successor).
  textCol("emit_trigger", "Emit Trigger", { tooltip: "deal_damage: a reaction trigger to fire after this row applies, regardless of the HP delta (e.g. \"creature_status_triggered\"). Pairs with Emit Status. Blank = none. Used by the Burn tick + trigger_status.", vis: DEAL_VIS }),
  textCol("emit_status", "Emit Status", { tooltip: "deal_damage: the status NAME carried on the emitted event's payload.status (e.g. \"Burn\"), so a listener scopes via reaction_status_filter. Defaults to the row's attacker_name/source when blank.", vis: DEAL_VIS }),
  textCol("damage_amount", "Damage Amount", { tooltip: "Damage formula. deal_damage: amount dealt per target. adjust_damage: the operand.", vis: DEAL_OR_ADJUST_VIS }),
  selectCol("damage_operation", "Damage Op", [
    { key: "add",      value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "multiply", value: "Multiply" },
    { key: "set",      value: "Set" },
    { key: "cap",      value: "Cap (upper bound)" },
    { key: "floor",    value: "Floor (lower bound)" },
  ], { tooltip: "How adjust_damage combines its amount with the in-flight damage.", vis: ADJUST_VIS, defaultValue: "add" }),
  selectCol("damage_stage", "Damage Stage", [
    { key: "outgoing", value: "Outgoing (attacker, pre-resolve)" },
    { key: "incoming", value: "Incoming (victim, at HP-write)" },
    { key: "final", value: "Final (attacker, sized per target after everything else)" },
  ], { tooltip: "Which side adjust_damage modifies. Final works out its amount per target once the hit's other bonuses and affinity are known; the amount can read PREDICTED_DAMAGE, and 0 means no bonus.", vis: ADJUST_VIS, defaultValue: "outgoing" }),
  // adjust_accuracy config — action-level accuracy override (the accuracy twin of
  // adjust_damage). Was added (Magical Artillery / Adversity / Cognitive Focus /
  // Crossfire) without effect_table columns → its operand was data-only / strippable
  // on a sheet save. Register so boot self-heals the columns. See [[feedback_csb_template_gating]].
  textCol("accuracy_amount", "Accuracy Amount", { tooltip: "adjust_accuracy: the operand (number or formula) combined with the action's accuracy total. e.g. SL * 2, min(STATUS_COUNT,3).", vis: ADJUST_ACC_VIS }),
  selectCol("accuracy_operation", "Accuracy Op", [
    { key: "add",      value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "set",      value: "Set (e.g. Crossfire → 0 = miss)" },
  ], { tooltip: "adjust_accuracy: how Accuracy Amount combines with the in-flight accuracy total. Add raises the total (recomputes hit/miss); Set overrides it (Crossfire sets 0).", vis: ADJUST_ACC_VIS, defaultValue: "" }),
  // adjust_defense config — same gap as adjust_accuracy: Verónica's operand (9
  // documents) and Terror Gaze's were data-only, strippable by a sheet save.
  // Read by card-mutations.js applyAdjustDefenseMutation via readAdjustment(row, "defense").
  textCol("defense_amount", "Defense Amount", { tooltip: "adjust_defense: the operand (number or formula) combined with the reactor's own DEF/MDEF for this action. e.g. 2, or 0 with Set for a guaranteed hit.", vis: ADJUST_DEF_VIS }),
  selectCol("defense_operation", "Defense Op", [
    { key: "add",      value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "set",      value: "Set (e.g. 0 = always hit, a Fumble still misses)" },
    { key: "raise_to", value: "Raise to (only if higher, e.g. Psychic Shield)" },
  ], { tooltip: "adjust_defense: how Defense Amount combines with the reactor's DEF/MDEF against this action. Add / Raise to can only turn a hit into a miss; Subtract / Set can turn a miss into a hit.", vis: ADJUST_DEF_VIS, defaultValue: "" }),
  selectCol("defense_slot", "Defense Slot", [
    { key: "",             value: "The reactor (default)" },
    { key: "ally_targets", value: "The reactor + every allied target" },
  ], { tooltip: "adjust_defense: whose defence changes. Default: only the reactor's own slot. ally_targets: the reactor and every target on the reactor's side (Psychic Field's shield).", vis: ADJUST_DEF_VIS, defaultValue: "" }),
  // adjust_grant config — per-target heal/restore boost on the in-flight card.
  // Same story as adjust_accuracy above: shipped with Cognitive Focus / Potion Rain
  // and left data-only, so a sheet save could strip the operand. Registered here so
  // boot self-heals the columns. See [[feedback_new_prop_needs_template_column]].
  // Union of every kind whose handler reads grant_amount: grant and
  // consume_resource (:1205, `row.consume_amount ?? row.grant_amount`),
  // adjust_grant (:4827), and set_resource (:4980,
  // `row.grant_amount ?? row.set_amount`). set_resource was missed on the first
  // pass despite 17 authored cells — the comment claimed "union" and wasn't one.
  // Undead / Zombie heal reversal opt-out (Nox Legion A1/A2): a grant HP heal on
  // an Undead / Zombie creature lands as damage, and a KO-ally set_resource revive
  // defeats a living one — unless the row carries this. Wraith's Devour Soul.
  checkboxCol("heal_ignore_undead", "Heal Ignores Undead", { tooltip: "grant / set_resource (hp): heal normally even when the target is Undead or Zombie'd. Off (default) = an HP heal on Undead/Zombie deals that amount as damage, and a KO-ally revive defeats a living Undead/Zombie.", vis: `or(equalText(sameRow("effect_kind",''), "grant"), equalText(sameRow("effect_kind",''), "set_resource"))` }),
  textCol("grant_amount", "Grant Amount", { tooltip: "The operand (number or formula) combined with the restore amount. adjust_grant: e.g. 5, SL * 2. grant / consume_resource / set_resource: the amount moved or set.", vis: `or(or(equalText(sameRow("effect_kind",''), "grant"), equalText(sameRow("effect_kind",''), "consume_resource")), or(${ADJUST_GRANT_VIS}, equalText(sameRow("effect_kind",''), "set_resource")))`, reconcileVis: true }),
  selectCol("grant_operation", "Grant Op", [
    { key: "add",      value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "multiply", value: "Multiply (Potion Rain × 0.5)" },
    { key: "set",      value: "Set" },
    { key: "cap",      value: "Cap (upper bound)" },
    { key: "floor",    value: "Floor (lower bound)" },
  ], { tooltip: "How Grant Amount combines with the target's restore amount. Default Add.", vis: `or(equalText(sameRow("effect_kind",''), "grant"), ${ADJUST_GRANT_VIS})`, reconcileVis: true, defaultValue: "" }),
  // `target_ref` and `damage_verbosity` existed as LIVE columns with no registry
  // entry, so neither could self-heal onto a template and neither gate could be
  // corrected from here. target_ref's live gate excluded add_target — whose
  // handler REQUIRES it (skill-effects.js:4713) — so the field the engine
  // demands could not be set from the sheet at all.
  // UNGATED, deliberately. target_ref is authored on 20 distinct kinds (212 cells
  // outside any plausible enumeration) and read by handlers on most of them —
  // consume_resource (:5523), free_action (:8336), take_turn_next (:9317),
  // leave_combat (:3693), destroy_summon (:3734), set_resource (:4983),
  // save_check (:8485), summon (:9064) …
  //
  // A first attempt listed the kinds this pass happened to move rows TO, which
  // hid 212 authored cells — the same error this file had just corrected in
  // `menu_title`. Enumerating kinds for a field this broad is the wrong shape.
  // Ungating is affordable now that CompactDynamicTable folds an empty chip to
  // nothing: the cost of an ungated cross-kind field is a fold entry, not a
  // column on every row.
  textCol("target_ref", "Target Ref", { tooltip: "Label of the targeting row (or another row) whose resolved targets this row acts on. Blank usually means 'self' or the action's own targets, per kind.", vis: "", reconcileVis: true }),
  selectCol("damage_verbosity", "Damage Verbosity", [
    { key: "",      value: "(default)" },
    { key: "full",  value: "Full — itemised breakdown" },
    { key: "short", value: "Short — total only" },
  ], { tooltip: "deal_damage / adjust_damage: how much detail the damage card shows.", vis: DEAL_OR_ADJUST_VIS }),
  selectCol("grant_scope", "Grant Scope", [
    { key: "per_target", value: "Per target (gate each by Condition)" },
    { key: "per_action", value: "Per action (every grant target)" },
  ], { tooltip: "adjust_grant: per_target evaluates Condition Formula against each grant target (Cognitive Focus → my focus only); per_action boosts every grant target unconditionally.", vis: ADJUST_GRANT_VIS, defaultValue: "per_target" }),
  selectCol("grant_resource", "Grant Resource", [
    { key: "",    value: "(any)" },
    { key: "hp",  value: "HP only" },
    { key: "mp",  value: "MP only" },
    { key: "ip",  value: "IP only" },
    { key: "all", value: "All resources" },
  ], { tooltip: "adjust_grant: only boost restores of this resource. Blank or All = any. Butler Uniform filters hp, Maid Uniform filters mp.", vis: ADJUST_GRANT_VIS }),
  selectCol("grant_round", "Grant Rounding", [
    { key: "up",   value: "Up (default)" },
    { key: "down", value: "Down" },
  ], { tooltip: "adjust_grant: rounding for a fractional Multiply result. Ignored by Add/Set.", vis: ADJUST_GRANT_VIS, reconcileVis: true, defaultValue: "" }),
  // modify_turns config — adjust a target's remaining actions (Stop = -1, min 0).
  // turns_delta lands this round; an unspendable reduction carries to the NEXT turn
  // (combatant.flags.pendingTurnDebt). Was data-only until registered here.
  textCol("turns_delta", "Turns Delta", { tooltip: "modify_turns: signed change to the target's action count (e.g. -1 = one fewer action; positive = grant an extra action). Lands this round, else carries one-time to the target's next turn.", vis: MODIFY_TURNS_VIS }),
  textCol("turns_floor", "Turns Floor", { tooltip: "modify_turns: lower clamp on the target's remaining actions this round (default 0 — can't drop below 0).", vis: MODIFY_TURNS_VIS }),
  // create_bond config — the Bond's emotion when no AE template supplies one
  // (the AE template's flags.bondAE.emotions wins when present). Heart of Darkness.
  textCol("bond_emotion", "Bond Emotion", { tooltip: "create_bond: the emotion for the formed Bond (e.g. hatred) when the ae_template_ref AE doesn't carry flags.bondAE.emotions. Default 'hatred'.", vis: CREATE_BOND_VIS }),
  // trigger_opportunity config — how many Opportunity picks to offer + whether
  // they must be distinct (A Million Possibility: count 3, distinct).
  // `count` is genuinely cross-kind and the live gate admitted only
  // targeting/consume_charge, leaving ~100 authored cells uneditable — most of
  // them on remove_tagged_ae, where `count: "all"` is load-bearing
  // (skill-effects.js:9623 removes every match). Union of the kinds that read
  // it; widening can only reveal authored data, never hide it.
  // UNGATED for the same reason as target_ref: authored on 10 kinds (targeting
  // 130, remove_tagged_ae 61, consume_charge 42, remove_ae 13, apply_ae 9,
  // redirect_target 5, transfer_ae 3, trigger_opportunity 3, open_action_menu 2,
  // deal_damage 1). The live gate admitted two of those and left ~100 cells
  // uneditable, several of them load-bearing — `count: "all"` on
  // remove_tagged_ae removes every match (skill-effects.js:9628).
  // ⚠ 60 cells hold the STRING "all" and 7 hold "SL" against a numberField live
  // column; the type is a separate migration and is why this entry stays textCol.
  textCol("count", "Count", { tooltip: "How many to act on. targeting: how many targets. remove_ae / remove_tagged_ae / transfer_ae: how many AEs — 'all' acts on every match. trigger_opportunity: how many Opportunity picks (A Million Possibility = 3).", vis: "", reconcileVis: true }),
  checkboxCol("distinct", "Distinct Picks", { tooltip: "trigger_opportunity: when checked, an already-chosen Opportunity is removed from later pickers (RAW 'the same Opportunity cannot be chosen twice').", vis: TRIGGER_OPP_VIS, defaultChecked: false }),
  textCol("opportunity_title", "Opportunity Title", { tooltip: "trigger_opportunity: optional title shown above the Opportunity wheel (default 'Critical! — Spend an Opportunity').", vis: TRIGGER_OPP_VIS }),
  // apply_action_keyword config — which keyword to tag the in-flight hit with.
  // Extensible: each new keyword = one option here + one branch in
  // recomputePerTargetDamages. Author via a creature_will_deal_damage reaction
  // (e.g. Chomp: FINAL_DAMAGE >= 100 → apply_action_keyword crush).
  // ⚠ Not every keyword can live here. This row applies at damage recompute, so
  // it can only carry keywords the engine reads AT THAT POINT. `pierce` is read
  // much earlier — action-profile.js `describePrimary` sets `pierce:
  // keywords.includes("pierce")` at the PRIMARY stage, where pierceMiss
  // (50%-on-miss) is decided, before any damage exists. A damage-conditional
  // Pierce is therefore not expressible; declare Pierce inherently on the item's
  // `action_keywords` prop instead.
  selectCol("action_keyword", "Action Keyword", [
    { key: "drain",  value: "Drain (heal user 50% of damage dealt)" },
    { key: "crush",  value: "Crush (bypass Immunity + damage reduction)" },
    { key: "expose", value: "Expose (target affinity one stage lower)" },
    // `benign` was already authored on 2 live rows (The Tormentor) and IS read
    // at damage recompute (action-profile.js:681, reactionKeywords), but was
    // missing from this list — so the next sheet save would have silently
    // dropped a value outside the options and killed the behaviour.
    { key: "benign", value: "Benign (cannot reduce the target below 1 HP)" },
  ], { tooltip: "apply_action_keyword: the keyword applied to this hit. Drain = the attacker recovers HP equal to half the HP damage this hit deals (Tinkerer Vampire infusion; matches the Keyword Repository). Crush = bypasses Immunity and damage reduction effects: skips flat + % DR, a reducing weapon-efficiency and a <1 damage_taken_mult, and reads RS / IM / AB as NE (VU stays VU). Expose = the target's affinity counts one stage lower for this hit (AB→IM→RS→NE→VU; VU is the floor); a strike/magic class defence also drops one stage but never below NE. Crush + Expose = VU against anything. Shields still absorb both. NO DEFAULT ON PURPOSE — an unset row applies no keyword. The old default was 'pierce', which is how the Tinkerer's Vampire infusion silently shipped as ignore-Resistance instead of Drain: the author never touched the dropdown.", vis: KEYWORD_VIS, defaultValue: "" }),
  // GENERIC row gate — a non-empty formula gates this row at dispatch (falsy →
  // skip the row, chain continues) AND, when the row is a menu option
  // (referenced by an open_action_menu), drops the option from the menu entirely.
  // Used for: tier-gating Gadgets infusions (GADGET_INFUSION_TIER >= 2), Prepare-
  // to-Charge style conditionals, Soul Steal HIT_COUNT > 0, etc. Always visible.
  // SPECIAL CASE: on an apply_action_keyword row the gate is evaluated LATER (post
  // pre-resolve bonuses) so it may reference FINAL_DAMAGE (e.g. Chomp's crush:
  // "FINAL_DAMAGE >= 100"); on every other kind it's a dispatch-time gate. That
  // late evaluation is exactly why `pierce` cannot be granted this way.
  textCol("condition_formula", "Row Condition", { tooltip: "Generic gate: blank = always. Falsy → skip this row (chain continues); on a menu-option row, falsy also HIDES the option. e.g. GADGET_INFUSION_TIER >= 2, HIT_COUNT > 0. (apply_action_keyword: evaluated post-bonus, may use FINAL_DAMAGE.)", vis: "", reconcileVis: true }),
  // Menu-option presentation of a failed Row Condition (buildMenuOptions). Were
  // authored on 31 option rows while undeclared — one sheet save from deletion.
  textCol("disable_ui_type", "Disabled Option Look", { tooltip: "Menu-option rows only: blank = a failed Row Condition HIDES the option; \"dim\" / \"disabled\" = show it greyed and unclickable with the reason below.", vis: "" }),
  textCol("disabled_reason", "Disabled Reason", { tooltip: "Menu-option rows only: the badge shown on a dimmed option, e.g. \"Not enough MP\".", vis: "" }),
  // Turns the gate above from a RIDER into a REQUIREMENT. Skipping is right for
  // "apply Swift only if no Slow"; it is wrong for "you may only use this with
  // martial armor equipped", and there was no way to say the latter — an
  // unarmoured Quaking Titan resolved and PAID for a zeroed effect.
  // 🪤 Only a pre_activate row precedes the §1 cost debit. The same option on an
  // on_activate row aborts AFTER the caster has paid.
  selectCol("on_condition_fail", "On Condition Fail", [
    { key: "skip",  value: "Skip this row, chain continues (default)" },
    { key: "abort", value: "Abort — refuse the whole action" },
  ], { tooltip: "What a falsy Row Condition does. Blank/skip = drop just this row. abort = refuse the action outright; put it on a PRE-ACTIVATE row so the refusal lands before the cost is debited.", vis: "", reconcileVis: true }),
  // notify — surface a short message (stub branches / info toast).
  textCol("notify_message", "Notify Message", { tooltip: "notify: the text shown (chat + UI toast). e.g. \"Alchemy gadgets are not yet implemented.\"", vis: NOTIFY_VIS }),
  selectCol("notify_type", "Notify Type", [
    { key: "info",    value: "Info" },
    { key: "warning", value: "Warning" },
    { key: "error",   value: "Error" },
    { key: "card",    value: "Passive Card (on the reactor's token)" },
  ], { tooltip: "notify: UI toast level, or Passive Card — show Notify Message as a passive card on the reactor's token (an effect-carried reaction gets no card of its own; Life Charm).", vis: NOTIFY_VIS, defaultValue: "info" }),
  checkboxCol("notify_abort", "Notify Abort", { tooltip: "notify: stop the chain after the message (default ON — a stub branch has nothing more to do). Uncheck to notify then continue.", vis: NOTIFY_VIS, defaultChecked: true }),
  // change_damage_element — override the in-flight attack's element for the chosen
  // targets (Infusions: Cryo→ice, Pyro→fire, …). Applied at the card-mutation phase
  // (re-derives each target's affinity for the new element). Literal element id or
  // VAR_<NAME> (a prompt_element pick from earlier in the chain).
  textCol("change_element", "Change To Element", { tooltip: "change_damage_element: the new element — fire/ice/bolt/earth/air/light/dark/poison/physical, or VAR_<NAME> from an earlier prompt_element pick.", vis: CHANGE_EL_VIS }),
  // "Converted damage can't be Absorbed" (Silver Bolt): an Absorb affinity to the
  // NEW element reads as normal damage instead. Resistance / Immunity still apply.
  checkboxCol("element_no_absorb", "Can't Be Absorbed", { tooltip: "change_damage_element: if the target Absorbs the new element, it takes the hit as normal damage instead (Resistance / Immunity still apply).", vis: CHANGE_EL_VIS }),
  // check_die_swap config (Psychokinesis) — which Attribute to swap an accuracy die TO + firing mode.
  selectCol("swap_to_attribute", "Swap To Attribute", [
    { key: "WLP", value: "WLP — Willpower" },
    { key: "INS", value: "INS — Insight" },
    { key: "MIG", value: "MIG — Might" },
    { key: "DEX", value: "DEX — Dexterity" },
    { key: "WEAPON", value: "WEAPON — both dice from a chosen equipped weapon (Spellblade)" },
  ], { tooltip: "check_die_swap: the Attribute to replace one accuracy-check die with (its die size). WEAPON = pair mode: replace BOTH dice of a Skill/Spell check with a chosen equipped weapon's accuracy pair, adding its accuracy bonus + Check Bonus; gated by condition_formula against the action.", vis: CHECK_DIE_SWAP_VIS, defaultValue: "WLP" }),
  textCol("swap_weapon_categories", "Swap Weapon Categories", { tooltip: "check_die_swap WEAPON mode: comma list of weapon categories that qualify (e.g. bow,brawling,dagger,flail,spear,sword). Blank = any equipped weapon.", vis: CHECK_DIE_SWAP_VIS }),
  selectCol("swap_mode", "Swap Mode", [
    { key: "on",  value: "On — auto-swap the best beneficial die" },
    { key: "ask", value: "Ask — pre-roll picker (player chooses)" },
    { key: "off", value: "Off — disabled" },
  ], { tooltip: "check_die_swap: on = auto-swap the biggest upgrade · ask = pre-roll picker · off = disabled. One charge per swap skill (a single skill can't swap both dice).", vis: CHECK_DIE_SWAP_VIS, defaultValue: "on" }),
  // set_check_die config — replace one rolled die with a value (Hina's Lucky Seven
  // is the first user). `which_die` is authored one per open_action_menu option
  // (die A / die B) when the player chooses; the pick routes the chosen option's
  // set_check_die row to the card-mutation phase. Blank → the mutation falls back to
  // the lower die.
  selectCol("which_die", "Which Die", [
    { key: "A", value: "A — the first die" },
    { key: "B", value: "B — the second die" },
  ], { tooltip: "set_check_die: which rolled die this row replaces (A = first / rA, B = second / rB). Blank → the lower die.", vis: SET_CHECK_DIE_VIS, defaultValue: "A" }),
  // The value to set the die to: a number, a formula (reactor context), or blank to
  // use the CARRIER AE's charge (so a charge-bearing AE acts as a stored die value
  // — Lucky Seven leaves this blank and stores 7 on the carrier "Lucky Number" AE).
  textCol("die_value", "Die Value", { tooltip: "set_check_die: value to set the die to (number or formula). Blank → use the carrier AE's charge as the value (a stored die value). No clamp to die faces — an impossible value like 7 on a d6 is allowed (RAW).", vis: SET_CHECK_DIE_VIS }),
  // Mutate the stored value: write the REPLACED die's old face back to the carrier
  // AE's charge (Lucky Seven's "the replaced value becomes your new lucky number").
  checkboxCol("writeback_carrier_charge", "Writeback Old Face", { tooltip: "set_check_die: when checked, the replaced die's OLD face is written back to the carrier AE's charge, so the stored value mutates on each use (Lucky Seven: the swapped-out value becomes the new lucky number).", vis: SET_CHECK_DIE_VIS, defaultChecked: false }),
  // targeting config — Auto-target. Governs ASSURED targets (self / all / single).
  // "auto" (default) is ROLE-BASED: the GM resolves silently for pace; a PLAYER
  // gets a locked Confirm so they see what they're committing to. "skip" = never
  // prompt (either role); "confirm" = always lock-prompt (either role). Engine
  // reads it in skill-targeting.resolveTargetingRow; passive auto-fires always
  // skip regardless. Default "auto" so a sheet save preserves the role-based behavior.
  // apply_ae add_charges config — charge count to grant/increment. Data-only until
  // now (the add_charges option migration never added the column), so a sheet save
  // could strip it and an "+1 per turn" stacker would fall back to the template's
  // default charges. Register so boot-3b self-heals the column. See Burning Grasp.
  textCol("ae_initial_charges", "Initial Charges", { tooltip: "apply_ae: charge count to grant (add_charges: amount to add per application; otherwise the new AE's starting charges). Blank = AE template's charges.", vis: APPLY_AE_VIS }),
  textCol("ae_initial_charges_max", "Charges Max", { tooltip: "apply_ae add_charges: cap on total charges. Blank = template chargesMax / uncapped.", vis: APPLY_AE_VIS }),
  // apply_ae replace_family group id. When ae_duplicate_mode is replace_family
  // (or replace_family_per_caster), only ONE AE carrying this family may exist
  // on a creature — re-applying a sibling variant (e.g. Elemental Shroud Fire
  // over Ice) replaces the prior one even though name + status differ. Blank =
  // fall back to the AE template's own flags.fabula-ultima-companion.aeFamily.
  // Data-only without a column → strippable on a sheet save; register so
  // boot-3b self-heals it. See Elemental Shroud / Elemental Weapon (Hina).
  textCol("ae_family", "AE Family", { tooltip: "apply_ae replace_family: group id for the 'one of its kind per creature' rule (e.g. elemental-shroud). Blank = use the AE template's aeFamily flag.", vis: APPLY_AE_VIS }),
  // Random-pool mode. `ae_name_pool` (hand-listed) was data-only and therefore
  // strippable on a sheet save; register both so boot-3b self-heals them.
  textCol("ae_name_pool", "AE Name Pool", { tooltip: "apply_ae: comma/semicolon/pipe-separated AE names; ONE is picked at random per target instead of Template Ref (Draconic Roar). Prefer AE Pool Tag when you mean \"any status of this kind\".", vis: APPLY_AE_VIS }),
  // Conditional alternate pool (Nox Legion Poison Blade: Poisoned, or Envenomed on
  // a target already Poisoned). Read by skill-effects applyApplyAeEffect; was
  // data-only → strippable on a sheet save.
  textCol("ae_name_pool_alt", "AE Name Pool (Alt)", { tooltip: "apply_ae: alternate AE name pool used INSTEAD of AE Name Pool for a target where AE Pool Alt Condition is truthy (evaluated per target). e.g. \"Envenomed\".", vis: APPLY_AE_VIS }),
  textCol("ae_pool_alt_condition", "AE Pool Alt Condition", { tooltip: "apply_ae: per-target formula; when truthy (> 0) the row draws from AE Name Pool (Alt). e.g. \"TARGET_AE_COUNT_POISONED > 0\". Blank = never use the alt pool.", vis: APPLY_AE_VIS }),
  textCol("ae_pool_tag", "AE Pool Tag", { tooltip: "apply_ae: build the random pool LIVE from every curated status carrying this tag (e.g. \"debuff\"), instead of hand-listing names — so the roll keeps covering the whole library as it grows. Untagged statuses (KO/Death) can never be rolled. Takes precedence over AE Name Pool. Backs Magic Mushroom.", vis: APPLY_AE_VIS }),
  textCol("ae_pool_skip_existing", "AE Pool: No Repeats", { tooltip: "apply_ae pool mode: draw WITHOUT replacement — skip names the target already carries or that an earlier row in this same chain drew. Set this whenever several rows draw from one pool (Carlbero's Stinky Breath tiers), or the draws collide and the action under-delivers. Exhausting the pool redraws from the full list. 1/true = on, blank = off.", vis: APPLY_AE_VIS }),
  // Per-TARGET probability gate. Distinct from `effect_kind: "chance"`, which
  // rolls ONCE for the whole row — on a multi-target row that means every target
  // shares one coin flip. An AoE "50% chance to inflict X on each creature hit"
  // has no other home: a Skill/Spell fires creature_deals_damage once per CAST,
  // so a per-target chance() in a reaction condition_formula only works for
  // Attacks. See Kirin's Rail Stream.
  textCol("ae_chance_percent", "Chance %", { tooltip: "apply_ae: percent chance (number or formula, 0–100) rolled INDEPENDENTLY for each target — use this for \"50% chance to inflict X on each creature hit\". The `chance` effect_kind rolls once for the whole row instead. Blank = always applies.", vis: APPLY_AE_VIS }),
  // Per-application duration override. Without it, "for the rest of the scene"
  // could only be expressed by giving the item its own COPY of a shared status,
  // which splits the definition (Blue Bovine vs Milk both grant Strong).
  // Action-memory marker. Authored on shipped rows (base Dance family) and on
  // Lockdown but never a column, so a sheet save could strip it. Checkbox with
  // defaultChecked:false = no stamped default on any instance.
  checkboxCol("ae_once_per_event", "Once per Event", { tooltip: "apply_ae add_charges: count each triggering EVENT once, however many carriers react to it (an observer-aware trigger like creature_lose_resource reaches every bearer of the skill). The stack remembers the event that last moved it; a second row for the same event adds nothing. Needs an event id on the payload (the resource ledger stamps one).", vis: APPLY_AE_VIS }),
  textCol("ae_remember_from", "Remember From AE", { tooltip: "apply_ae: copy the rememberedAction of ANOTHER AE on the same target (by name) onto this one, instead of the triggering action. Snapshots a moving marker (Moonlight Dancer: \"Last Turn Dance\" copies \"Dancing\" at turn start).", vis: APPLY_AE_VIS }),
  checkboxCol("ae_remember_action", "Remember Action", { tooltip: "apply_ae: stamp the NAME of an action onto the AE (flag rememberedAction), read back with AE_FLAG(\"<AE name>\",\"rememberedAction\") and compared to PERFORMED_SKILL. Default = the action that triggered this row; under a subject_actions menu = the action the player PICKED.", vis: APPLY_AE_VIS }),
  textCol("ae_duration_rounds", "Duration (turns)", { tooltip: "apply_ae: how long THIS application lasts, overriding the AE template's duration.rounds. \"scene\" (or 0) = lasts until the battle ends (no turn counter; the scene-end sweep removes it). A number = that many turns. Blank = the template's duration.rounds, else the 3-turn default.", vis: APPLY_AE_VIS }),
  // apply_ae lifecycle override, read at skill-effects.js (`row.ae_lifetime_mode`).
  // Authored on 20 docs but never declared, so the author scripts refused and a sheet
  // save could prune it. NO default (a default would stamp every doc); blank = the
  // template's own lifetimeMode. Options = the modes the engine branches on.
  selectCol("ae_lifetime_mode", "Lifetime Mode", [
    { key: "",                   value: "(template default)" },
    { key: "target_turn_end",    value: "Bearer's turn end" },
    { key: "target_turn_start",  value: "Bearer's turn start" },
    { key: "applier_turn_end",   value: "Applier's turn end" },
    { key: "round_end",          value: "Round end" },
    { key: "on_activation",      value: "On activation" },
    { key: "persistent_counter", value: "Persistent counter" },
  ], { tooltip: "apply_ae: when THIS application's turn counter moves, overriding the AE template's lifetimeMode. Blank = the template's own. target_turn_end = ticks on the BEARER's turn end (use when the bearer acts rarely, else the status never expires).", vis: APPLY_AE_VIS }),
  selectCol("auto_target", "Auto-target", [
    { key: "auto",    value: "Auto — GM skips, player confirms (default)" },
    { key: "skip",    value: "Always skip (no prompt)" },
    { key: "confirm", value: "Always confirm (locked prompt)" },
  ], { tooltip: "Assured targets (self/all/single): Auto = GM silent for pace + player gets a locked Confirm; Skip = never prompt; Confirm = always lock-prompt.", vis: TGT_VIS, defaultValue: "" }),
  // targeting filters — two orthogonal, non-growing axes for narrowing the pool.
  // target_filter = per-candidate predicate (keep where truthy; invert for
  // exclusion). exclude = membership exclusion by ref (reserved or named).
  textCol("target_filter", "Target Filter", { tooltip: "targeting: per-candidate keep-if-truthy formula, evaluated against EACH candidate's own actor. e.g. \"AE_CHARGES_BURN >= 1\" (must carry Burn). Exclude is the inverse: \"AE_CHARGES_BURN == 0\" / \"!(...)\". Blank = no filter.", vis: TGT_VIS }),
  selectCol("target_sort", "Target Sort", [
    { key: "",              value: "None" },
    { key: "lowest_hp",     value: "Lowest current HP" },
    { key: "highest_hp",    value: "Highest current HP" },
    { key: "lowest_hp_pct", value: "Lowest HP %" },
    { key: "most_debuffs",  value: "Most debuffs" },
  ], { tooltip: "targeting (exact / up_to): order the pool by HP (or debuff count) and take the first Count automatically (ties keep pool order). e.g. Beheading: lowest_hp + exact 1 = the weakest marked player. Blank = no sort (player picks / passive takes all).", vis: TGT_VIS, defaultValue: "" }),
  textCol("exclude", "Exclude Refs", { tooltip: "targeting: drop any candidate appearing in these ref(s) — reserved (\"self\", \"action_targets\") or named targeting-row labels, comma-listed (\"self,tether_giver\"). Generic replacement for exclude_self / exclude_action_targets.", vis: TGT_VIS }),
  checkboxCol("allow_empty", "Allow Empty", { tooltip: "targeting: this row may legitimately resolve to ZERO targets (e.g. \"the REST of the enemies\" when there is only one). Without it, an empty pool returns ok:false and HALTS the enclosing chain; with it, an empty pool resolves to an empty set so dependent target_ref applies no-op and the chain continues.", vis: TGT_VIS }),
  // free_action config — perform ONE free turn-action (no menu). action_ref names
  // it: "self" (re-perform the carrier skill), a skill/item NAME on the actor, or
  // an action TYPE / comma-list ("Attack" / "Attack,Hinder" → compose filtered,
  // like the legacy free_mode). target_ref (a general column) optionally LOCKS the
  // targets (Counterattack → the attacker); blank → picked at TARGET by role.
  textCol("action_ref", "Free Action Ref", { tooltip: 'start_gauge: the skill the gauge sets off (a NAME on the bearer). free_action: what to perform — "self" (re-cast the carrier skill), a skill/item NAME on the actor, or an action TYPE / comma-list ("Attack" / "Attack,Hinder"). A single specific action skips the menu and auto-performs. play_animation: the skill whose animation_script to play — a NAME on the reactor or an Item UUID.', vis: ACTION_REF_VIS, reconcileVis: true }),
  checkboxCol("chain", "Chain Strike", { tooltip: "free_action: mark this as a CHAIN strike (not a Free Attack) — it bypasses preventFreeAttack, so a 'no Free Attacks' debuff can't stop a Chain N attack. Used by Centimare Scythe (Chain 2).", vis: FREE_ACTION_VIS }),
  // Bonus/cost fields shared with the open_action_menu free_mode grant (register
  // them so the column self-heals where missing; free_action reuses the same
  // free-action queue + COMPUTE-time bonus application).
  textCol("check_bonus_formula", "Free: Check Bonus", { tooltip: "Free action grant: bonus added to the granted action's Check (formula). e.g. Blazing Sweep repeat: -(AE_CHARGES_BLAZING_SWEEP_LOCK). check_die_swap WEAPON mode: extra bonus on top of the weapon's own (Spellblade variant: SL * WEAPON_USES_DEX).", vis: `or(${FREE_GRANT_VIS}, ${CHECK_DIE_SWAP_VIS})`, reconcileVis: true }),
  textCol("damage_bonus_formula", "Free: Damage Bonus", { tooltip: "Free action grant: bonus added to the granted action's damage (formula, may be negative). e.g. Blazing Sweep repeat: floor(38 * pow(0.5, AE_CHARGES_BLAZING_SWEEP_LOCK)) - 38.", vis: FREE_GRANT_VIS, reconcileVis: true }),
  textCol("max_mp_cost", "Free: Max MP Cost", { tooltip: "Free action grant: cap on the granted action's MP cost (FORMULA, e.g. Bimagus \"20 + MP_SPENT_THIS_TURN\" / \"AE_CHARGES_BIMAGUS\"; blank = the action's own cost applies).", vis: FREE_GRANT_VIS, reconcileVis: true }),
  checkboxCol("free_of_cost", "Free: No Resource Cost", { tooltip: "Free action grant: the granted action pays NO resource cost (RAW Bimagus \"spells cost no MP\"). The Max MP Cost cap still gates which spell is eligible by its printed cost.", vis: FREE_GRANT_VIS }),
  textCol("free_anim_ref", "Free: Animation", { tooltip: 'free_action: the granted attack plays this skill\'s animation_script instead of the weapon\'s. "<skill>#<variant>": skill = "self" (the granting skill), a NAME on the performer, or an Item UUID; {var} in the variant = that chain var (Gourmet Cooking: "self#{ck_anim_hit}"). Blank = the weapon\'s own animation.', vis: FREE_ACTION_VIS }),
  textCol("element_override", "Free: Element Override", { tooltip: 'free_action: force the spawned action\'s damage element. "trigger_element" adopts the trigger payload\'s element (Ripples: "all its damage becomes the type dealt by your ally"); any other value is a literal element (fire/ice/bolt/…). Blank = the weapon\'s own element.', vis: FREE_ACTION_VIS }),
  textCol("on_hit_effect_refs", "Free: On-Hit Effect Refs", { tooltip: "free_action: effect_label(s) on THIS skill's effect_table to run AFTER the spawned attack RESOLVES, against its hit targets (hit_action_targets). Gated on a real hit. Comma/newline list. Ripples ends all \"hex\" AEs on the struck enemy via a remove_tagged_ae row.", vis: FREE_ACTION_VIS }),
  checkboxCol("free_no_damage", "Free: No Damage", { tooltip: "free_action: the granted attack deals no damage (Symbolism). Its hits still count as hits: on-hit effect refs run, accuracy is rolled, MISS shows.", vis: FREE_ACTION_VIS }),
  checkboxCol("free_no_multi", "Free: No Multi", { tooltip: "free_action: the granted attack cannot gain Multi from any source (Reaper's Cross Reaping): one target whatever the weapon says, and no add_target reaction (Barrage) may widen it.", vis: FREE_ACTION_VIS }),
  textCol("free_multi", "Free: Multi", { tooltip: "free_action: the granted attack gains Multi N (Reaper's Spirit Cleaver: 3). The weapon's target text becomes \"Up to N creatures\". Blank = the weapon's own.", vis: FREE_ACTION_VIS }),
  textCol("free_action_keywords", "Free: Keywords", { tooltip: "free_action: inherent action keywords the granted attack gains, comma list (Executioner's Gallow: execute).", vis: FREE_ACTION_VIS }),
  textCol("symbol_code", "Symbol: Code", { tooltip: "place_symbol: which symbol (FORMULA, e.g. VAR_SY). Matches flags.symbol.code on a symbol effect template.", vis: `equalText(sameRow("effect_kind",''), "place_symbol")` }),
  textCol("symbol_fx", "Symbol: Animation", { tooltip: "place_symbol: inscribe = paint + stamp · stamp = stamp only · load = paint onto the weapon, nothing is placed. Blank = none.", vis: `equalText(sameRow("effect_kind",''), "place_symbol")` }),
  // Shipped on 9+ free_action rows (Counter Pass, Dancer's tag:dance, Emergency
  // Item's tag:inventory) but never declared — declared so the sheet keeps it.
  textCol("exclude_skill_refs", "Free: Exclude Skill Refs", { tooltip: 'free_action: drop these from the Allowed Skill Refs list — comma list of NAMES, or "remembered:<AE name>" = the action that AE remembered (Moonlight Dancer Robe: remembered:Dancing = "must differ from your first dance"). Needs Allowed Skill Refs.', vis: FREE_ACTION_VIS }),
  textCol("allowed_skill_refs", "Free: Allowed Skill Refs", { tooltip: 'free_action: restrict the granted Skill/Spell picker to these skills — comma list of NAMES, UUIDs, or "tag:<t>" (every skill whose skill_tags contain <t>; a scoped "t@row" tag qualifies and COMPUTE re-checks the branch). Blank = any skill of the enabled type. Never restricts Attack/Item.', vis: FREE_ACTION_VIS }),
  textCol("performer_ref", "Free: Performer Ref", { tooltip: 'free_action: WHO performs the granted action. Blank = the reactor (the reaction\'s bearer). A target ref (e.g. "action_targets", "trigger_subject", or a targeting-row label) grants the free action to a RESOLVED ally instead — Glowstick: "an ally other than yourself performs a free Magichant/Dance". The compose picker then lists that ally\'s own skills (filtered by Allowed Skill Refs).', vis: FREE_ACTION_VIS }),
  // summon config. The rest of the `summon_*` family is still data-only (tracked
  // at REQUIRED_FIELDS_BY_KIND below); this one gets its column at birth rather
  // than adding to that debt, because it is the field that decides whether a
  // spawn holds a turn at all — a sheet save that stripped it would hand the
  // creature a second activation with nothing to show that anything changed.
  textCol("summon_turns_per_round", "Summon: Turns/Round", { tooltip: 'summon: pin the spawn\'s activation count instead of reading it off the actor (activation + bonus_activation). Blank = untouched. "0" = the summon never takes a turn of its own — for a creature whose whole activation is a granted free action (Create Phantasm: Numen acts at the end of its summoner\'s turn). Distinct from Act This Round, which only suppresses the first round; this pin lasts the spawn\'s lifetime.', vis: SUMMON_VIS }),
  // summon_kind — the KIND slot a persistent summon occupies, per OWNER. Declared
  // for the same reason Turns/Round is: it decides whether a second persistent
  // summon can exist at all, and a sheet save that stripped it would silently
  // merge two creatures into one cap with nothing to show for it.
  textCol("summon_kind", "Summon: Kind", { tooltip: 'summon: names the slot this persistent summon occupies, per owner (e.g. "minion", "captured"). Scopes Summon: Max, the OWN_PERSISTENT_SUMMONS_<KIND> identifier and the own_persistent_summons_<kind> / own_summon_tokens_<kind> target refs, so two persistent-summon skills on the same character do not compete for one slot. Blank = the shared unnamed bucket (legacy).', vis: SUMMON_VIS }),
  // The core summon config — shipped on every Create Phantasm / summon row but
  // data-only until 2026-09-28 (a sheet save could strip WHAT is summoned).
  textCol("summon_actor", "Summon: Actor", { tooltip: "summon: the Actor to spawn — its NAME (e.g. \"Fox fire\") or an Actor UUID.", vis: SUMMON_VIS }),
  textCol("summon_count", "Summon: Count", { tooltip: "summon: how many to spawn (number or formula). Default 1.", vis: SUMMON_VIS }),
  textCol("summon_side", "Summon: Side", { tooltip: 'summon: "enemy" puts the summon on the ENEMY side whoever calls it (Reaper\'s Keeper of the Dead: Lost Souls); "party" on the party side; blank = the caster\'s side.', vis: SUMMON_VIS }),
  textCol("summon_max", "Summon: Max", { tooltip: "summon: cap on how many of this caster's summons of this type may exist at once (Create Phantasm: 3). Blank = no cap.", vis: SUMMON_VIS }),
  textCol("summon_type", "Summon: Type", { tooltip: 'summon: "phantasm" / "numen" stamp the Illusionist token flags (isPhantasm / isNumen) that own_phantasms / own_numen and OWN_PHANTASM_COUNT read. Blank = a plain summon.', vis: SUMMON_VIS }),
  checkboxCol("suppress_defeat", "Silent Shatter", { tooltip: "destroy_summon: shatter WITHOUT emitting creature_defeated or the HP→0 trip, so no on-shatter reaction fires (Phantasmal Echo, Zero Trigger). Phantasmal Recovery / Recycling, Zero Power: Last Den of Cinders.", vis: `equalText(sameRow("effect_kind",''), "destroy_summon")` }),
  textCol("summon_clone_suffix", "Summon: Clone Suffix", { tooltip: "summon (clone rows): what to append to the source creature's name for the clone. Blank = \"(Reanimated)\", Birth of the Cruel's wording. A captured monster or a doppelganger wants its own.", vis: SUMMON_VIS }),
  textCol("summon_clone_statuses", "Summon: Clone Statuses", { tooltip: "summon (clone rows): statuses the clone wears PERMANENTLY, by name or status id, comma-separated (Birth of the Cruel: \"Zombie\" — the Minion shows the Zombie cue and its heals read as damage). Never ticks off; Cleanse / Rest / dispels skip it.", vis: SUMMON_VIS }),
  // adjust_charges config — charge arithmetic on a target's named charge-AE
  // (Enkindle: double the target's Burn = Burn × 2). Mirrors adjust_damage.
  textCol("charge_ae_name", "Charge AE Name", { tooltip: "adjust_charges: the charge-AE to modify, by name (e.g. Burn).", vis: ADJUST_CHARGES_VIS }),
  selectCol("charge_operation", "Charge Op", [
    { key: "add",      value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "multiply", value: "Multiply" },
    { key: "set",      value: "Set" },
    { key: "cap",      value: "Cap (upper bound)" },
    { key: "floor",    value: "Floor (lower bound)" },
  ], { tooltip: "adjust_charges: how charge_amount combines with the target's current charge count.", vis: ADJUST_CHARGES_VIS, defaultValue: "multiply" }),
  textCol("charge_amount", "Charge Amount", { tooltip: "adjust_charges: the operand (number or per-target formula). e.g. 2 to double.", vis: ADJUST_CHARGES_VIS }),
  textCol("charge_max", "Charge Max", { tooltip: "adjust_charges: optional cap on the resulting charge total. Blank = uncapped.", vis: ADJUST_CHARGES_VIS }),
  // trigger_status config — fire a charge-based status's OWN tick on the target(s)
  // (a skill that 'triggers Burn': Flame Claw, Meteor Impact). Runs the real tick
  // (formula read from the status's common-AE — DRY) and emits creature_status_triggered.
  // BATCHED: N stacks => one N×(per-tick) deal_damage per target. See trigger_status.
  textCol("status_name", "Trigger Status Name", { tooltip: "trigger_status: the status/AE to trigger by name (e.g. Burn). Its tick formula + element are read from the status's common-AE definition.", vis: TRIGGER_STATUS_VIS }),
  textCol("trigger_count", "Trigger Count", { tooltip: "trigger_status: how many stacks to trigger (per-victim number or formula). Default 1. \"AE_CHARGES_BURN\" = all of the target's stacks (batched into one N×tick hit).", vis: TRIGGER_STATUS_VIS }),
  checkboxCol("consume_charges", "Consume Charges", { tooltip: "trigger_status: also REMOVE Trigger Count charges of the status from each target (Flame Claw: trigger 1 + consume 1). Off = the skill manages charges (Meteor triggers all, then halves via adjust_charges).", vis: TRIGGER_STATUS_VIS }),
  checkboxCol("suppress_status_trigger", "Suppress Status Trigger", { tooltip: "trigger_status: do NOT emit the creature_status_triggered signal for this detonation, so status-trigger listeners (e.g. Ignition) don't react to it. Damage/element/affinity are unchanged. Meteor Impact uses this so detonating Burn doesn't refund Wandering Flame's own Zero Power.", vis: TRIGGER_STATUS_VIS }),
  // prompt_number config — interactive amount picker. Stores the entered value as
  // a chain variable read later via the VAR_<NAME> formula identifier (Blazing
  // Tether's move = prompt_number then two adjust_charges using VAR_MOVE_AMOUNT).
  textCol("prompt_var", "Prompt Var", { tooltip: "prompt_number / prompt_element: variable name to store the chosen value under. Read later as VAR_<NAME> (e.g. prompt_var \"move_amount\" → VAR_MOVE_AMOUNT; \"element\" → VAR_ELEMENT).", vis: PROMPT_VAR_VIS, reconcileVis: true }),
  // prompt_element config — interactive damage-type picker. Stores the chosen
  // element string under prompt_var; a later deal_damage reads damage_element
  // "VAR_<NAME>". Blank Element Options → the 9 FU damage types.
  textCol("element_options", "Element Options", { tooltip: "prompt_element: optional |/comma-separated element id list (e.g. \"fire|ice|bolt\"). Blank = all 9 FU types (physical, air, bolt, dark, earth, fire, ice, light, poison).", vis: PROMPT_ELEMENT_VIS }),
  textCol("prompt_label", "Prompt Label", { tooltip: "prompt_number: the dialog prompt text (e.g. \"Burn stacks to move?\").", vis: PROMPT_NUMBER_VIS }),
  textCol("prompt_min", "Prompt Min", { tooltip: "prompt_number: minimum (number or formula). Default 0.", vis: PROMPT_NUMBER_VIS }),
  textCol("prompt_max", "Prompt Max", { tooltip: "prompt_number: maximum (number or formula, evaluated against Prompt Max Ref's actor). e.g. \"AE_CHARGES_BURN\". Blank = unbounded.", vis: PROMPT_NUMBER_VIS }),
  textCol("prompt_max_ref", "Prompt Max Ref", { tooltip: "prompt_number: target ref whose actor the min/max/default formulas read (e.g. \"tether_giver\" so max = the giver's Burn). Blank = the caster.", vis: PROMPT_NUMBER_VIS }),
  textCol("prompt_default", "Prompt Default", { tooltip: "prompt_number: the input's starting value (number or formula). Blank = max.", vis: PROMPT_NUMBER_VIS }),
  textCol("prompt_step", "Prompt Step", { tooltip: "prompt_number: increment between selectable options (number or formula). Default 1. e.g. Min 10 + Step 10 → the picker offers 10, 20, 30 … up to Prompt Max.", vis: PROMPT_NUMBER_VIS }),

  // roll_dice config — auto-roll NdX into VAR_<prompt_var> (rolled through the
  // shared ONI.Dice.roll primitive). Fatigue = roll_dice 1d6 → adjust_charges.
  textCol("dice_count", "Dice Count", { tooltip: "roll_dice: number of dice to roll (number or formula). Default 1.", vis: ROLL_DICE_VIS }),
  textCol("dice_faces", "Dice Faces", { tooltip: "roll_dice: die size — 6 → d6, 8 → d8 (number or formula). Default 6. The summed total is stored under Prompt Var, read later as VAR_<NAME>.", vis: ROLL_DICE_VIS }),
  checkboxCol("roll_interactive", "Roll: Interactive", { tooltip: "roll_dice: when ON, the roll is routed to the reactor's OWNER as a Request Check-style click-to-roll panel (player manually rolls). OFF (default) = silent auto-roll. Falls back to auto in headless / harness contexts.", vis: ROLL_DICE_VIS }),
  textCol("roll_label", "Roll: Label", { tooltip: "roll_dice (interactive): caption shown on the cost-roll panel (e.g. \"Bodyguard Fatigue\"). Blank = the skill name.", vis: ROLL_DICE_VIS }),

  // confirm — N-button decision dialog. GATE mode (no Button Refs) = OK/Cancel;
  // BRANCH mode (Button Refs set) = one button per ref + Cancel (branch buttons
  // reuse the ref row's menu_label / button_style). Cancel/dismiss aborts the chain.
  textCol("confirm_title", "Confirm Title", { tooltip: "confirm: dialog title. Blank = the skill name.", vis: CONFIRM_VIS }),
  textCol("confirm_message", "Confirm Message", { tooltip: "confirm: dialog body text.", vis: CONFIRM_VIS }),
  textCol("confirm_ok_label", "Confirm OK Label", { tooltip: "confirm GATE mode: the proceed button's label. Default \"Confirm\".", vis: CONFIRM_VIS }),
  selectCol("confirm_ok_style", "Confirm OK Style", [
    { key: "default", value: "Default" }, { key: "danger", value: "Danger (red)" },
    { key: "primary", value: "Primary (blue)" }, { key: "warning", value: "Warning (amber)" },
    { key: "success", value: "Success (green)" },
  ], { tooltip: "confirm GATE mode: proceed button color.", vis: CONFIRM_VIS, defaultValue: "default" }),
  textCol("confirm_cancel_label", "Confirm Cancel Label", { tooltip: "confirm: the cancel button's label. Default \"Cancel\".", vis: CONFIRM_VIS }),
  selectCol("confirm_cancel_style", "Confirm Cancel Style", [
    { key: "default", value: "Default" }, { key: "danger", value: "Danger (red)" },
    { key: "primary", value: "Primary (blue)" }, { key: "warning", value: "Warning (amber)" },
    { key: "success", value: "Success (green)" },
  ], { tooltip: "confirm: cancel button color.", vis: CONFIRM_VIS, defaultValue: "default" }),
  textCol("confirm_button_refs", "Confirm Button Refs", { tooltip: "confirm BRANCH mode: comma-separated effect_label refs — one button per ref (any number); clicking dispatches that ref then stops the chain. Blank = GATE mode (OK/Cancel).", vis: CONFIRM_VIS }),
  // check_buff config — action-scoped passive Check bonus (Encyclopedia/Sneaker/Cat
  // Ears). Both were data-only (no column) → strippable on a sheet save. Register so
  // boot-3b self-heals them. See [[feedback_csb_template_gating]].
  textCol("check_buff_action", "Check Buff Action", { tooltip: "check_buff: comma-separated action token(s) the bonus applies to — study / stealth / strength / mobility / … — matched BY STRING against the Request Check tag. \"any\" or \"*\" = wildcard (applies to EVERY check regardless of action, e.g. Cat Ears).", vis: CHECK_BUFF_VIS }),
  textCol("check_buff_amount", "Check Buff Amount", { tooltip: "check_buff: bonus added to the matched Check (number or wielder-relative formula, e.g. 2).", vis: CHECK_BUFF_VIS }),

  // ── DATA-ONLY BACKFILL ─────────────────────────────────────────────────────
  // Fields the engine has always read but no template ever declared a column
  // for. They work (the harness reads the row dict directly) yet nobody can edit
  // them in a sheet, and CSB prunes an undeclared prop on reloadTemplate — so a
  // sheet save could delete them. `node tools/csb-template/bin/visibility-audit.js`
  // enumerates the rest; these are the highest-volume ones, with their kind gates
  // taken from measured usage rather than from the handler's doc comment.

  // remove_tagged_ae / remove_ae / transfer_ae — WHICH AEs to act on, by tag or
  // chargeKey. 76 authored cells and never a column. (The internal option name
  // is `filterTag`; the ROW field is snake_case — do not "fix" one to the other.)
  textCol("filter_tag", "Filter Tag", { tooltip: "remove_ae / remove_tagged_ae / transfer_ae: select AEs carrying this tag or chargeKey (system.tags). Comma-list = any of them; \"*\" or \"all\" = every AE. Blank = fall back to Active Effect Ref (by name).", vis: `or(${REMOVE_AE_VIS}, equalText(sameRow("effect_kind",''), "transfer_ae"))` }),

  // consume_resource — the PRIMARY fields of that kind, data-only even though its
  // accessory flag (consume_can_defeat) got a column long ago.
  // Gated to consume_resource ONLY. They are also present on 15 adjust_cost/chain
  // rows, but nothing reads them there — applyAdjustCostEffect reads cost_resource
  // / cost_amount / cost_operation (registered just below), and those rows carry
  // BOTH sets with identical values. Showing the ignored pair on an adjust_cost row
  // would invite edits that do nothing.
  selectCol("consume_resource", "Consume Resource", RESOURCE_OPTIONS,
    { tooltip: "consume_resource: which pool the amount comes out of.", vis: CONSUME_RES_VIS }),
  textCol("consume_amount", "Consume Amount", { tooltip: "consume_resource: how much to spend (number or formula, e.g. \"SL * 10\", \"max(5, AE_CHARGES_X)\").", vis: CONSUME_RES_VIS }),

  // adjust_cost — the fields that actually retune an in-flight action's cost
  // (Dance, Barrage, Cataclysm, Bimagus). 141 authored cells, never a column.
  selectCol("cost_resource", "Cost Resource", RESOURCE_OPTIONS,
    { tooltip: "adjust_cost: which resource of the in-flight action's cost to adjust.", vis: ADJUST_COST_VIS }),
  textCol("cost_amount", "Cost Amount", { tooltip: "adjust_cost: the operand (number or formula, e.g. \"MAX_MP\", \"10 * ADDED_TARGETS\", \"VAR_OVERCHARGE\").", vis: ADJUST_COST_VIS }),
  selectCol("cost_operation", "Cost Op", [
    { key: "add", value: "Add" },
    { key: "subtract", value: "Subtract" },
    { key: "multiply", value: "Multiply" },
  ], { tooltip: "adjust_cost: how Cost Amount combines with the action's cost. Default Add. Multiply = a factor (0.5 halves), applied after every Add/Subtract.", vis: ADJUST_COST_VIS, defaultValue: "add" }),

  // substitute_cost — "pay X instead of Y" (Vismagus). Whole kind was data-only.
  // ⚠ These two are ALREADY columns, and ungated — they render on all 2221 rows
  // to serve 4. `reconcileVis` is what actually lands the gate.
  textCol("from_resource", "From Resource", { tooltip: "substitute_cost: the resource the caster cannot afford (default mp).", vis: SUBSTITUTE_COST_VIS, reconcileVis: true }),
  textCol("to_resource", "To Resource", { tooltip: "substitute_cost: the resource paid instead (default hp).", vis: SUBSTITUTE_COST_VIS, reconcileVis: true }),
  textCol("multiplier", "Substitution Rate", { tooltip: "substitute_cost: to_amount = from_amount x this. Default 2 (RAW Vismagus: 2 HP per missing MP).", vis: SUBSTITUTE_COST_VIS }),
  textCol("min_remaining", "Min Remaining", { tooltip: "substitute_cost: the minimum the payer must RETAIN in the substitute resource. Default 1 (Vismagus: \"cannot reduce yourself to 0 HP\").", vis: SUBSTITUTE_COST_VIS }),
  checkboxCol("suppress_self_grant", "Suppress Self Grant", { tooltip: "substitute_cost: also suppress any grant TO the substitute resource on the payer (RAW Vismagus: \"if the spell would heal you, you recover no HP\"). Defaults ON when substituting away from MP.", vis: SUBSTITUTE_COST_VIS }),

  // ── UNGATED COLUMNS THAT SHOULD NOT BE ────────────────────────────────────
  // Measured 2026-08-16: these render on every one of the 2221 effect rows while
  // serving a handful. Together with from_/to_resource above they are 4 of the
  // ~5 cells of pure noise on an average row — gating them is a 20% cut in the
  // columns a skill's effect_table renders (mean 21.7 → 17.4, median 17 → 13).
  //
  // NOT gated, deliberately: `count` and `menu_label` (11 kinds each) and
  // `consume_self` (read off ANY row that an AE carries — engine reads
  // `effRow.consume_self` with no kind check). Those are genuinely cross-kind;
  // their noise is the honest price of a general field.
  // target_prompt is NOT a targeting-only field, despite the name and despite all
  // 3 authored cells sitting on `targeting` rows: applyApplyAeEffect reads it
  // (reaction-grant.js — the Heart of Darkness "choose a creature you can see"
  // flow). Gate to the kinds the ENGINE reads it for, not the kinds that happen
  // to have used it, or the next apply_ae row that wants it has no cell to set.
  // ⚠ its three companions — target_prompt_filter / _title / _message — are read
  // by the same handler and have no column at all. Registering them needs their
  // shapes confirmed first; listed as a follow-up rather than guessed at here.
  textCol("target_prompt", "Target Prompt", { tooltip: "targeting / apply_ae: prompt text shown when this row asks the player to pick a target. Blank = a default built from the skill name.", vis: `or(${TGT_VIS}, ${APPLY_AE_VIS})`, reconcileVis: true }),
  // Gate = the kinds that READ it: applyApplyAeEffect (skill-effects + reaction-grant)
  // plus the redirect_target / open_action_menu rows that carry 10 authored values
  // between them. `transfer_ae` is deliberately NOT here — zero authored cells and
  // zero engine reads, i.e. pure headroom that would render an inert cell.
  // Options mirror the LIVE column exactly (11, default "replace"). "ask" is
  // omitted on purpose: it is valid in the AE-manager API but resolves to a GM
  // dialog and silently degrades to "skip" for a player, so offering it on the
  // sheet would make one authored row behave differently per viewer.
  selectCol("ae_duplicate_mode", "Duplicate Mode", [
    { key: "replace", value: "Replace — refresh the existing one" },
    { key: "stack", value: "Stack — apply another copy" },
    { key: "skip", value: "Skip — do not re-apply if present" },
    { key: "remove", value: "Remove — strip it instead" },
    { key: "replace_per_caster", value: "Replace, per caster" },
    { key: "skip_per_caster", value: "Skip, per caster" },
    { key: "remove_per_caster", value: "Remove, per caster" },
    { key: "add_charges", value: "Add charges — increment instead of re-applying" },
    { key: "replace_same_status", value: "Replace same status (Hinder-style dedup)" },
    { key: "replace_family", value: "Replace family — one per aeFamily" },
    { key: "replace_family_per_caster", value: "Replace family, per caster" },
  ], { tooltip: "apply_ae: what to do when the target already carries this AE. Also read on a redirect_target / open_action_menu row that applies one.", vis: `or(${APPLY_AE_VIS}, equalText(sameRow("effect_kind",''), "redirect_target"), ${OAM_VIS})`, defaultValue: "replace", reconcileVis: true }),

  // Menu presentation. UNGATED, and that is a considered choice, not an oversight.
  //
  // The rule the engine implements is "this row is named in some other row's
  // menu_option_refs" — which no per-row CSB formula can express. An earlier
  // draft gated these on the row having a `menu_label`, on the evidence that all
  // 149 + 80 authored cells sit on a row that has one. That correlation is an
  // artifact of two authoring shapes having been used disjointly so far, NOT a
  // rule: skill-effects.js states per-option `menu_label` is the LEGACY shape and
  // resolves label / description / colour through three INDEPENDENT fallbacks, so
  // a row whose label comes positionally from the parent's `menu_option_labels`
  // is a perfectly ordinary option — 196 of the 376 referenced option rows are
  // exactly that. The gate would have hidden the description/colour cells on all
  // of them, and the only workaround would be typing a redundant menu_label the
  // engine then ignores. That is the same "gate derived from observed usage
  // instead of from the read sites" failure as the target_prompt one above.
  //
  // Cost of staying ungated, stated plainly: two more always-visible columns.
  // `reconcileVis` is set so the boot sync CLEARS the bad gate from any template
  // that already received it.
  textCol("menu_description", "Menu Description", { tooltip: "Shown under this row's label when it is offered as a menu option. Supports ${...} interpolation. The parent menu's Option Descriptions win when it supplies one.", vis: "", reconcileVis: true }),
  textCol("menu_color", "Menu Color", { tooltip: "Accent colour (CSS, e.g. #e8603c) for this row's option in a menu. The parent menu's Option Colors win when it supplies one. Blank = no accent.", vis: "", reconcileVis: true }),
  // ── group_check config ─────────────────────────────────────────────────
  // Adapter fields for ONI.GroupCheck.request (cr-group-check.js). Kept on the
  // gc_ prefix so they never collide with save_check's save_ fields — the two
  // kinds look alike and an author WILL put the wrong one on the wrong row.
  selectCol("gc_attr1", "Group Check Attr 1", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "group_check: first Attribute of the Check (default DEX).", vis: GROUP_CHECK_VIS, defaultValue: "" }),
  selectCol("gc_attr2", "Group Check Attr 2", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "group_check: second Attribute of the Check (default INS).", vis: GROUP_CHECK_VIS, defaultValue: "" }),
  textCol("gc_dl", "Group Check DL", { tooltip: "group_check: the Difficulty Level both the helpers and the leader roll against. Number or formula.", vis: GROUP_CHECK_VIS }),
  textCol("gc_var", "Group Check Var", { tooltip: "group_check: name of the chain variable that receives the result — gc_var \"ESCAPE\" sets VAR_ESCAPE to 1 on a leader PASS, 0 on a FAIL. Read it from a later row's Condition Formula.", vis: GROUP_CHECK_VIS }),
  selectCol("gc_mode", "Group Check Mode", [
    { key: "designated", value: "Designated — no lobby, rolls immediately" },
    { key: "open",       value: "Open — opens the lobby, BLOCKS until GM starts" },
  ], { tooltip: "group_check: Designated settles leader + helpers in code and fires the rolls at once (correct inside a combat turn). Open hands the party a lobby to pick their own leader and blocks until the GM presses Start — for out-of-combat beats only.", vis: GROUP_CHECK_VIS, defaultValue: "designated" }),
  textCol("gc_leader", "Group Check Leader", { tooltip: "group_check: Actor UUID of the leader, or \"self\" for the creature performing the action (the only portable choice on a shared Common item). Blank = auto-pick the participant with the highest total in the two rolled Attributes.", vis: GROUP_CHECK_VIS }),
  textCol("gc_helper_bonus", "Group Check Helper Bonus", { tooltip: "group_check: bonus added to the leader's Result per helper success (default 1).", vis: GROUP_CHECK_VIS }),
  selectCol("outcome_value", "Battle Outcome", [
    { key: "escaped", value: "Escaped — party withdrew, no rewards" },
    { key: "defeat",  value: "Defeat" },
    { key: "victory", value: "Victory" },
  ], { tooltip: "set_battle_outcome: how this conflict is reported at battle end. Author the row BEFORE the leave_combat that empties a side — an emptied party side otherwise infers as a victory.", vis: SET_OUTCOME_VIS, defaultValue: "" }),
  selectCol("leave_exit", "Exit Style", [
    { key: "",     value: "Run" },
    { key: "walk", value: "Walk" },
    { key: "none", value: "None" },
  ], { tooltip: "leave_combat: how the token leaves before it is removed. Run slides out fast and fades, Walk slowly, None just vanishes.", vis: LEAVE_COMBAT_VIS, defaultValue: "" }),
  checkboxCol("leave_counts_defeated", "Counts as Defeated", { tooltip: "leave_combat: the creature leaves through the DEFEAT path (its HP goes to 0): EXP, loot and on-defeat reactions as for a kill, with no death effect (Disarming Rhetoric). Off = it simply leaves.", vis: LEAVE_COMBAT_VIS }),
  textCol("clock_ref", "Clock", { tooltip: "clock_advance: the Clock System clock id, or VAR_<NAME> holding one (an open_action_menu pick can stash the player's choice there).", vis: CLOCK_VIS }),
  selectCol("clock_direction", "Clock Direction", [
    { key: "",     value: "The acting side's own pole" },
    { key: "high", value: "High — fill" },
    { key: "low",  value: "Low — erase" },
  ], { tooltip: "clock_advance: which way the clock moves. Blank pushes toward the pole the acting side owns.", vis: CLOCK_VIS, defaultValue: "" }),
  selectCol("clock_mode", "Clock Mode", [
    { key: "roll",  value: "Roll — commit this action's own check (RAW margin)" },
    { key: "fixed", value: "Fixed — move a flat number of sections" },
  ], { tooltip: "clock_advance: \"roll\" reuses the action card's check, so a better roll fills more sections. \"fixed\" ignores the roll.", vis: CLOCK_VIS, defaultValue: "roll" }),
  textCol("clock_sections", "Clock Sections", { tooltip: "clock_advance (fixed mode only): how many sections to move. Number or formula.", vis: CLOCK_VIS }),
  textCol("conflict_action", "Event Action", { tooltip: "conflict_event_action: the name of an action the active conflict event offers. Lightning Crystal: adjust_countdown, reveal.", vis: CONFLICT_ACTION_VIS }),
  textCol("conflict_pick", "Event Pick", { tooltip: "consumeFragment: largest | trigger_subject_owner (blank = read from target_ref).", vis: CONFLICT_ACTION_VIS }),
  textCol("conflict_amount", "Event Amount", { tooltip: "conflict_event_action: the amount the action reads. adjust_countdown: turns to add, negative to take away. Number or formula.", vis: CONFLICT_ACTION_VIS }),

  textCol("read_window", "Read Window", { tooltip: "weapon_read: how many DIFFERENT weapon categories must be shown before a read lane returns to full efficiency. 4 means the lane itself plus four others — five distinct categories in total. Default 4.", vis: WEAPON_READ_VIS }),
  textCol("read_curve", "Read Curve", { tooltip: "weapon_read: comma list of efficiency percentages, from a JUST-READ lane down to one step from clear. \"25,40,60,80\" = 25% right after you use it, climbing as other categories are shown; a fully cleared lane is always 100%. Values are floored at 1 — never author 0, since readWeaponEfficiency treats a stored 0 as 100%.", vis: WEAPON_READ_VIS }),
  textCol("read_evict", "Read Evict", { tooltip: "weapon_read: \"0\" freezes recovery — lanes only ever fall, nothing steps back up. That is how a Crisis phase that stops forgetting is authored: a second row gated on Crisis, not a second mechanic. Default \"1\" (normal recovery).", vis: WEAPON_READ_VIS }),
  textCol("gc_timeout", "Group Check Timeout (ms)", { tooltip: "group_check: ms before a participant's roll panel auto-confirms. Blank waits indefinitely — set this for anything that runs inside a combat turn so one disconnected player cannot stall it.", vis: GROUP_CHECK_VIS }),
  selectCol("gc_on_error", "Group Check On Error", [
    { key: "fail", value: "Fail — treat as leader FAIL (default)" },
    { key: "pass", value: "Pass — treat as leader PASS" },
  ], { tooltip: "group_check: which way to record the result when the check cannot run at all (no participants, GroupCheck API missing, roll threw). Defaults to fail, matching save_check's \"a save you don't make, you fail\".", vis: GROUP_CHECK_VIS, defaultValue: "" }),
  // ── save_check config ──────────────────────────────────────────────────
  // These four were authorable-but-unregistered: the engine read them from the
  // row while the sheet showed nothing, so a GM could not retune a DL without a
  // script. Registered on the save_ prefix (see the gc_ note above).
  selectCol("save_attr1", "Save Attr 1", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "save_check / contest_check: first Attribute each TARGET rolls (save_check default MIG, contest_check default DEX).", vis: SAVE_OR_CONTEST_VIS, reconcileVis: true, defaultValue: "" }),
  selectCol("save_attr2", "Save Attr 2", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "save_check / contest_check: second Attribute each TARGET rolls (save_check default WLP, contest_check default INS).", vis: SAVE_OR_CONTEST_VIS, reconcileVis: true, defaultValue: "" }),
  textCol("save_dl", "Save DL", { tooltip: "save_check: the Difficulty Level each target rolls against. Number or formula. Blank = 10.", vis: SAVE_CHECK_VIS }),
  selectCol("save_mode", "Save Mode", [
    { key: "interactive", value: "Interactive — roll panels on each owner's client" },
    { key: "silent",      value: "Silent — auto-rolled GM-side, no panels" },
  ], { tooltip: "save_check / contest_check: Interactive opens a roll panel on each target's OWNING client, so players can spend Fabula Points to climb out of a bad result — and it HANGS if those players are offline. Silent auto-rolls GM-side and posts a chat card; use it for solo testing and for rolls made by NPCs. The performer's own contest roll is ALWAYS silent regardless of this setting.", vis: SAVE_OR_CONTEST_VIS, reconcileVis: true, defaultValue: "" }),
  textCol("save_tiers", "Save Tiers", { tooltip: "save_check: optional magnitude buckets — a descending, comma-separated list of roll totals (e.g. 16,14,12,10,8,6). CUMULATIVE: a target sits in every tier its total falls at or below, and each bucket is exposed as target_ref \"save_tier_1\"…\"save_tier_8\". Lets a consequence scale with HOW BADLY the target rolled instead of just pass/fail. Blank = binary save, unchanged.", vis: SAVE_CHECK_VIS }),

  // ── contest_check config (PERFORMER side) ──────────────────────────────
  // The target side reuses save_attr1 / save_attr2 / save_mode above.
  selectCol("contest_attr1", "Contest Attr 1", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "contest_check: first Attribute the PERFORMER rolls (default DEX).", vis: CONTEST_VIS, defaultValue: "" }),
  selectCol("contest_attr2", "Contest Attr 2", [{ key: "dex", value: "DEX" }, { key: "ins", value: "INS" }, { key: "mig", value: "MIG" }, { key: "wlp", value: "WLP" }], { tooltip: "contest_check: second Attribute the PERFORMER rolls (default INS).", vis: CONTEST_VIS, defaultValue: "" }),
  textCol("contest_bonus", "Contest Bonus", { tooltip: "contest_check: flat modifier added to the PERFORMER's roll. Number or formula. An NPC's accuracy bonus is floor(level/10), so a level-50 monster wants 5. Blank = 0.", vis: CONTEST_VIS }),
  textCol("contest_max_rerolls", "Contest Rerolls", { tooltip: "contest_check: how many times a TIE may be re-contested before the attempt is abandoned (both sides reroll each time). Blank = 5, hard cap 20. If the budget runs out still tied, the TARGET keeps it — a contest that never resolves is one the performer did not win.", vis: CONTEST_VIS }),
  selectCol("contest_mode", "Contest Mode", [
    { key: "",       value: "Performer vs each target (default)" },
    { key: "lowest", value: "Lowest — targets contest each other; lowest total(s) lose" },
  ], { tooltip: "contest_check: blank = the performer rolls against each target (higher wins, ties reroll). \"lowest\" = the PERFORMER DOES NOT ROLL: every target rolls Save Attr 1 + Save Attr 2 and the creature(s) with the LOWEST total land in contest_lost_targets (ties at the bottom all lose, no reroll); the rest land in contest_won_targets. A lone participant is the lowest by definition and does not roll. (Rumble!)", vis: CONTEST_VIS, defaultValue: "" }),
  selectCol("contest_hud", "Contest HUD", [
    { key: "",            value: "Silent (default) — rolled GM-side, no HUD" },
    { key: "silent",      value: "Silent — rolled GM-side, no HUD" },
    { key: "interactive", value: "Interactive — the Contest HUD, one contest per target" },
  ], { tooltip: "contest_check (performer vs each target): blank / Silent keeps the backend roll (the performer silent, the targets per Save Mode). Interactive runs each performer-vs-target contest on the Contest Check HUD: both sides on screen, the side behind may invoke (Trait with FP / UP, Bond, Lucky Seven, Divination), ties clash and reroll. An NPC performer rolls itself; a player's side waits for that player (the GM can roll for anyone). Ignored for contest_mode \"lowest\".", vis: CONTEST_VIS, defaultValue: "" }),

  // ── hide_item config ───────────────────────────────────────────────────
  // All three were authorable-but-unregistered — the engine read them off the
  // row while the sheet showed nothing, so the only way to write one was a
  // script, and a sheet save could strip them.
  textCol("hide_item_id", "Hide Item Id", { tooltip: "hide_item: embedded item id to take. Highest precedence. Usually left blank — an attacker does not know the victim's item ids.", vis: HIDE_ITEM_VIS }),
  textCol("hide_item_name", "Hide Item Name", { tooltip: "hide_item: name of the item to take, matched exactly (case-insensitive). Used when Hide Item Id is blank.", vis: HIDE_ITEM_VIS }),
  selectCol("hide_item_slot", "Hide Item Slot", [
    { key: "",           value: "— (by id/name, else the gear that granted this skill)" },
    { key: "armor",      value: "Armor" },
    { key: "weapon",     value: "Weapon — main hand, else off hand" },
    { key: "main",       value: "Main Hand" },
    { key: "off",        value: "Off Hand" },
    { key: "shield",     value: "Shield — off hand, else main hand (shields only)" },
    { key: "accessory",  value: "Accessory — slot 1, else slot 2" },
    { key: "accessory1", value: "Accessory 1" },
    { key: "accessory2", value: "Accessory 2" },
  ], { tooltip: "hide_item: take whatever the named EQUIPMENT SLOT currently holds. This is the mode that makes stripping another creature's gear authorable — the other two need to already know the item. A slot that is empty is a no-op, not an error: the target was already stripped, or fights bare-handed.", vis: HIDE_ITEM_VIS, defaultValue: "" }),

  selectCol("hide_item_until", "Hide Item Until", [
    { key: "",       value: "— (battle end)" },
    { key: "action", value: "The free action it pays for is over (unequip only)" },
  ], { tooltip: "hide_item: blank hides the item until battle end. 'action' only unequips it: it stays in the inventory, but the free action granted next cannot put it back on (Rocket Punch).", vis: HIDE_ITEM_VIS, defaultValue: "" }),
  selectCol("hide_item_reequip", "Hide Item Re-equip", [
    { key: "",     value: "— (comes back unequipped)" },
    { key: "true", value: "Put it back on, in the slot it was taken from" },
  ], { tooltip: "hide_item: what happens when the hidden item comes back at battle end. Blank returns it to the bag, unequipped. 'Put it back on' re-equips it in the slot it was worn in, if that slot is still empty (Imp Strip Weapon / Strip Armor). A gauntlet continuation still keeps it hidden.", vis: HIDE_ITEM_VIS, defaultValue: "" }),

  // ── fields the ENGINE REQUIRES that this registry never declared ────────
  //
  // 🩸 Found 2026-09-23 by the step palette's invariant test: "every key a new
  // row carries is a declared column". `REQUIRED_FIELDS_BY_KIND` below names
  // these as fields the engine refuses to run the kind without — and this list,
  // which is supposed to be the single source of truth and is what the boot
  // sync ships, did not carry them. They exist on the live template, so nothing
  // is broken today; a template rebuilt from the registry alone would have
  // shipped without the columns its own required-field map demands.
  //
  // ✅ ARMED 2026-09-23, as its own deliberate act. `ae_template_ref`'s LIVE
  // gate was `apply_ae` alone while the engine requires it for remove_ae /
  // remove_tagged_ae / transfer_ae too — so on those three kinds a MANDATORY
  // field was hidden on every row. The gate below is the accurate, WIDER one.
  //
  // `reconcileVis` means "this gate has been checked against live data", and it
  // was: visibility-audit's [D] section reported it SAFE-ARM — restores cells,
  // hides none. A WIDER gate cannot hide authored data by construction; it is
  // narrowing that destroys, which is why the flag is opt-in per entry and not
  // a blanket setting.
  //
  // ⚠ IT IS STILL NOT THE WHOLE STORY, and that is deliberate. 9 cells carry
  // this field on kinds the gate does NOT name — open_action_menu:3,
  // create_bond:4, redirect_target:2. They are ALREADY hidden under the live
  // `apply_ae` gate, so arming this neither reveals nor hides them: the audit
  // reports restore 31 / hide 0. Widening to those three kinds as well would
  // mean asserting that their handlers read the field, which has not been
  // checked — and inventing schema is the failure this registry exists to
  // stop. They stay in [C] as a standing question, which is where a question
  // belongs.
  textCol("ae_template_ref", "AE Template Ref", {
    tooltip: "The Active Effect template this row applies, removes or transfers. Required by apply_ae, and by remove_ae / remove_tagged_ae / transfer_ae unless filter_tag is set instead.",
    vis: `or(equalText(sameRow("effect_kind",''), "apply_ae"), or(equalText(sameRow("effect_kind",''), "remove_ae"), or(equalText(sameRow("effect_kind",''), "remove_tagged_ae"), equalText(sameRow("effect_kind",''), "transfer_ae"))))`,
    reconcileVis: true,
  }),
  textCol("chain_steps", "Runs", {
    tooltip: "chain: comma-separated effect_label refs, run in order.",
    vis: `equalText(sameRow("effect_kind",''), "chain")`,
  }),
  // Read at skill-effects runChainEffect (Starfall "3", Encroaching Hex
  // "VAR_HEX_MP / 5"). Was data-only until 2026-09-28, so a reloadTemplate could
  // prune it; declared here so the boot sync gives it a column.
  textCol("chain_repeat", "Repeat", {
    tooltip: "chain: run the whole chain N times (number or formula; default 1). Targeting picks re-prompt / re-roll on each pass.",
    vis: `equalText(sameRow("effect_kind",''), "chain")`,
  }),
  textCol("charge_key", "Charge Key", {
    tooltip: "consume_charge: which named charge pool to spend from.",
    vis: `equalText(sameRow("effect_kind",''), "consume_charge")`,
  }),
  textCol("set_resource", "Set: Resource", {
    tooltip: "set_resource: which resource to set. Read as set_resource ?? grant_resource.",
    vis: `equalText(sameRow("effect_kind",''), "set_resource")`,
  }),
];

// ── reaction_config_table declarative fields ─────────────────────────────────
export const REACTION_CONFIG_REQUIRED_COLUMNS = [
  // Present on the live template but MISSING from this list until 2026-09-23 —
  // so the registry, which is meant to be the source of truth, did not
  // guarantee a column the engine reads and the Skill Forge now writes. A
  // template rebuilt from the registry alone would have shipped without it.
  // No-op on this world: the column already exists, so the sync adds nothing.
  textCol("condition_formula", "Condition",
    { tooltip: "Gate for this trigger row. Blank = always. Identifiers resolve through the skill resolver; an unknown one folds to 0 and blocks the row forever." }),
  selectCol("reaction_passive_mode", "Firing Mode", [
    { key: "ask",   value: "Ask — player decides (clickable pill)" },
    { key: "on",    value: "On — auto-fires, visible" },
    { key: "off",   value: "Off — disabled" },
    { key: "force", value: "Force — auto-fires, UI-invisible (engine-mandatory)" },
  ], { tooltip: "ask = clickable pill · on = auto-fire visible · off = disabled · force = auto-fire, engine-only.", defaultValue: "ask" }),
  // WHO an auto-firing row targets. Registry-owned so the broken gate below can
  // be corrected everywhere: it was `sameRow("reaction_isPassive")`, a prop the
  // reaction editor stopped writing when firing MODE replaced the passive flag.
  // Zero of 544 live rows carry it, so all 142 authored Passive Target values
  // were invisible — while ActiveEffectManager-reaction-ui warns when an
  // auto-firing row LACKS one. Unfixable from the sheet: the cell was not there.
  // Option set matches the reaction editor's PASSIVE_TARGET_OPTIONS (["self"])
  // and every one of the 142 live values. Kept as a select, not a text field, so
  // it cannot drift; widen BOTH lists together if another target ever lands.
  selectCol("reaction_passive_target", "Passive Target", [
    { key: "self", value: "Self" },
  ], { tooltip: "Who an auto-firing (on / force) reaction resolves its effect against. Required whenever Firing Mode is on or force — the reaction editor warns when it is blank. Hidden only when the row is switched off.", vis: PASSIVE_LIVE_VIS, reconcileVis: true }),
  // Responder — hand the ASK prompt to the action's TARGET instead of this row's
  // bearer (Torment / Condemn). The engine accepts exactly one value: anything
  // that isn't "target" falls through to the bearer (findTargetOwnedCandidates,
  // skill-effects.js), so a typo is a silent no-op.
  // Deliberately a textField, NOT a select, even though a select would express
  // that better: every live template carries this column as a textField, and the
  // reconcile skips on a type mismatch — so a select here would decline to ship
  // on _Skill Template, the one template that actually has the two live rows.
  // Guidance that reaches the author beats a stricter widget that does not.
  // Changing the type is a migration; see the type-divergence follow-up.
  // Left UNGATED: who answers a prompt is independent of what fired it.
  textCol("reaction_responder", "Responder", { tooltip: "Who ANSWERS this reaction. \"target\" = the action's target decides (target-owned reaction — Condemn / Torment). Blank or \"self\" = this row's bearer (default). No other value is recognised — an unrecognised string silently falls back to the bearer.", vis: "", reconcileVis: true }),
  // Resource-ledger trigger filters (creature_lose_resource / creature_gain_resource).
  // Blank = any. resource matches the changed resource; cause matches why.
  textCol("reaction_resource_filter", "Resource Filter", { tooltip: "Resource-change triggers: fire only when this resource changed — hp/mp/ip/fp/zero_power/shield/zenit/enmity. Blank = any.", vis: RESOURCE_TRIG_VIS, reconcileVis: true }),
  textCol("reaction_cause_filter", "Cause Filter", { tooltip: "Resource-change triggers: fire only for this cause — damage/hazard/cost/drain/grant/heal/spend (spend = a Fabula Point spent, any seam). Blank = any. (damage = inflicted attack; hazard = Burn/Poison/environment.) Also read on creature_defeated, to scope \"defeated BY <cause>\".", vis: RESOURCE_TRIG_VIS, reconcileVis: true }),
  // Damage-SOURCE (origin) filter — fire only when the resource change was dealt by
  // an effect/skill/status of this NAME (payload.originLabel, e.g. "Burn", a weapon
  // name). WHAT dealt it (vs reaction_source's WHO). General "react to damage from
  // source X". See [[feedback_reaction_origin_filter]].
  textCol("reaction_origin_filter", "Origin Filter", { tooltip: "Resource-change triggers: fire only when the change's SOURCE name (the effect/skill/status that dealt it — payload.originLabel, e.g. \"Burn\") matches. Blank = any. Distinct from Source (which creature).", vis: RESOURCE_TRIG_VIS, reconcileVis: true }),
  // Status-ledger filter (creature_status_applied / creature_status_triggered).
  textCol("reaction_status_filter", "Status Filter", { tooltip: "Status triggers: fire only when this status (AE) changed — e.g. Crisis. Blank = any.", vis: STATUS_TRIG_VIS, reconcileVis: true }),
  // Action-kind filter. Comma-list of action TYPES the reaction accepts
  // (Attack/Skill/Spell/Item/Guard/…), matched vs payload.actionKind. Authored
  // against performs_action AND targeted_by_action / will_deal_damage /
  // hit_by_action / completes_action — hence the family gate, not a single key.
  textCol("reaction_action_kind", "Action Kind Filter", { tooltip: "Action triggers: fire only for these action TYPES — comma-list (e.g. \"Attack,Skill,Spell\"). Matched against the acting creature's action kind. Blank = any kind.", vis: ACTION_TRIG_VIS, reconcileVis: true }),
  // Source-skill NAME filter — "the action came from <Skill>". Despite the old
  // wording this is used far more on the damage triggers (creature_deals_damage /
  // creature_will_deal_damage = 49 of 58 live rows) than on creature_completes_skill.
  textCol("reaction_source_skill", "Source Skill Filter", { tooltip: "Action triggers: fire only when the skill/action driving the event has this NAME (e.g. \"Crossfire\"). Most often used on the damage triggers to scope a rider to one weapon or spell. Several names, comma-separated, = any of them (\"Elemental Slash, Elemental Slash: Overflow\"). Exact names, case-insensitive. Blank = any skill.", vis: ACTION_TRIG_VIS, reconcileVis: true }),
  // Per-round fire quota — bound how many times this reaction row may auto/ask-fire
  // within one BD round (counter resets each round, wiped at combat end). Wandering
  // Flame's Ignition caps Burn-triggered MP/ZP gains at 3/round.
  textCol("reaction_max_per_round", "Max Fires", { tooltip: "Limit how many times this reaction can fire (e.g. 3). The row is hidden/skipped once its quota is spent. What the quota resets against is set by Max Scope. Blank or 0 = unlimited." }),
  // Which bucket the Max Fires quota counts into. Was per-round only; the scope
  // dimension is what lets "once per target" (Pantie) be plain config instead of
  // a second bespoke ledger alongside Study's studyLog. See the cap block in
  // skill-effects.js.
  selectCol("reaction_max_scope", "Max Scope", [
    { key: "round",        value: "Per round (default)" },
    { key: "battle",       value: "Per battle" },
    { key: "target",       value: "Per target, whole battle (once per creature)" },
    { key: "target_round", value: "Per target, per round" },
    { key: "target_action", value: "Per target, per action card or tick (rows share it)" },
    { key: "action",        value: "Per action card or tick, whoever was hit" },
    { key: "skill",         value: "Per triggering skill, whole battle (once per spell name)" },
  ], { tooltip: "What the Max Fires quota resets against. Per round = the classic cap. Per battle = N times all fight. Per target = N times against EACH creature for the whole fight (\"this effect triggers once per target\"). Per target, per round = both. Ignored when Max Fires is blank/0.", defaultValue: "round" }),
  // Weapon-USED gate (the gear `_skill`-inside-a-WEAPON model). When CHECKED, this
  // row only fires if the weapon backing the carrier is the one ACTUALLY USED in the
  // triggering action (carrier-is-weapon, else the carrier's `system.container`
  // weapon). Constrains only the acting attacker; a spell/other-weapon hit won't
  // proc it. UNCHECKED (default) = live whenever the carrier/container is merely
  // EQUIPPED — accessory-like, so a weapon skill can still be equip-activated. Read
  // by reactionWeaponUsedSatisfied (skill-effects.js). Morrigan's "on hit with THIS
  // weapon, recover 10 MP" sets this.
  checkboxCol("reaction_requires_weapon_used", "Requires Weapon Used", { tooltip: "CHECK for an on-use weapon rider: the row fires only when the weapon backing this skill (its own type, or its container weapon) is the one actually used in the action — not on a spell or a different weapon, and only for the acting attacker. UNCHECK (default) = fires whenever the weapon/gear is merely equipped (accessory-like)." }),
  // KO opt-in. A KO'd creature reacts to nothing unless the row is CHECKED here.
  // Read by rowWorksWhileKo (skill-effects.js). Oathsworn Paladin 3pc sets this.
  checkboxCol("reaction_works_while_ko", "Works While KO", { tooltip: "CHECK only for a rule that lets a KO'd (0 HP) character act, e.g. \"spend 1 FP to Protect while you are KO\". The row then still reaches a KO'd reactor; gate the KO-only case with CUR_HP <= 0 in Row Condition and pay the cost in the chain. UNCHECK (default) = a KO'd creature can't use this reaction." }),
];

// Map a table key → its required columns, for the boot sync to iterate.
export const REQUIRED_COLUMNS_BY_TABLE = {
  effect_table: EFFECT_TABLE_REQUIRED_COLUMNS,
  reaction_config_table: REACTION_CONFIG_REQUIRED_COLUMNS,
};

// ---------------------------------------------------------------------------
// Engine CONTRACT per effect kind — which row fields the handler refuses without.
// ---------------------------------------------------------------------------
// Harvested from skill-effects.js's own rejection guards ("missing X",
// "needs X or Y") and cross-checked against the dispatch map, so aliases that
// share a handler share the contract (remove_tagged_ae reads the same guard as
// remove_ae but is never named in its warn text).
//
// Regenerate with:  node tools/skill-primitives/bin/skill-primitives.js fields <kind>
//
// ⚠ This is a FLOOR, not the whole contract. Only warn-text guards are
// harvestable; handlers also reject via reason codes that name no field. An
// absent kind means nothing was FOUND, not that nothing is required.
//
// Used by CompactDynamicTable to keep a required-but-empty field VISIBLE when a
// row is collapsed — an unset requirement is the one blank worth showing, since
// it means the row silently does nothing. That is how the 9 `grant` rows with no
// `grant_resource` stayed invisible for so long.
//
//   all:              every field must be set
//   either:           at least one field from each group must be set
//   unlessTrue:       if any of these row fields is truthy the handler returns
//                     before the check, so nothing here is required. LOOSE —
//                     the string "true" counts, matching handlers that coerce.
//   unlessTrueStrict: same, but the handler tests `=== true`, so a stored
//                     string does NOT exempt the row.
//   unlessSet:        satisfied by any non-blank value
//
// The strict/loose split is not pedantry: summon coerces (skill-effects.js:8881
// accepts "true") while open_action_menu's free_mode is `=== true` (:8154).
// Using one rule for both would exempt a row the engine still rejects.
//
// The exemptions are not decoration. Without them the highlight cries wolf on
// rows that are correct — a cloning summon legitimately has no summon_actor —
// and a warning that is wrong half the time gets ignored the other half.
// ⚠ A requirement is only useful here if the field HAS A COLUMN on the kind in
// question — the highlight marks a rendered chip, so a field with no column
// produces no warning however right the entry is. Two known cases are left out
// for exactly that reason and are tracked as column work, not map work:
//   - add_target.target_ref — real guard (skill-effects.js:4713), but the live
//     target_ref column's gate excludes add_target, so the field cannot be set
//     from the sheet at all. Fix the COLUMN, then add the entry.
//   - summon.summon_actor / summon_clone_target — neither is a declared column.
export const REQUIRED_FIELDS_BY_KIND = {
  adjust_charges:   { all: ["charge_ae_name"],    either: [] },
  // Rejects any value outside escaped / victory / defeat, blank included.
  set_battle_outcome: { all: ["outcome_value"],   either: [] },
  // Resolves no clock without a ref, and returns before touching the registry.
  clock_advance:      { all: ["clock_ref"],       either: [] },
  conflict_event_action: { all: ["conflict_action"], either: [] },
  chain:            { all: ["chain_steps"],       either: [] },
  consume_charge:   { all: ["charge_key"],        either: [] },
  grant:            { all: ["grant_resource"],    either: [] },
  prompt_element:   { all: ["prompt_var"],        either: [] },
  prompt_number:    { all: ["prompt_var"],        either: [] },
  roll_dice:        { all: ["prompt_var"],        either: [] },
  trigger_status:   { all: ["status_name"],       either: [] },
  // if (!aeRef && !poolMode) → reject.  skill-effects.js:5802
  apply_ae:         { all: ["ae_template_ref"],   either: [], unlessSet: ["ae_pool_tag", "ae_name_pool"] },
  // free_mode returns before the option check (:8154, strict ===). An arcanum
  // dynamic source (:7273) and inline menu_options (:7361) also return early.
  open_action_menu: { all: ["menu_option_refs"],  either: [], unlessTrueStrict: ["free_mode"], unlessSet: ["menu_dynamic_source", "menu_options"] },
  // A blank resource here aborts the WHOLE chain, not just the row
  // (:5557 abort:true). Reads consume_resource ?? grant_resource (:5522).
  consume_resource: { all: [], either: [["consume_resource", "grant_resource"]] },
  // Reads grant_resource ?? set_resource (:4981), rejects on blank (:5001).
  set_resource:     { all: [], either: [["set_resource", "grant_resource"]] },
  remove_ae:        { all: [], either: [["ae_template_ref", "filter_tag"]] },
  remove_tagged_ae: { all: [], either: [["ae_template_ref", "filter_tag"]] },
  transfer_ae:      { all: [], either: [["ae_template_ref", "filter_tag"]] },
};
