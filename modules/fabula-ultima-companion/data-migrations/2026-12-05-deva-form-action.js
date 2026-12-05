/**
 * Migration: 2026-12-05-deva-form-action  (user, 2026-12-05: "can we make 'that' the action that'll put her into the
 * form instead, consuming the first action of the round")
 * ---------------------------------------------------------------------------
 * Offense rounds no longer put Deva into her form at round start. Her first turn she actually TAKES in an even round
 * is Celestial Discipline, a real action (name banner → form animation → sprite → Overdrive gauge), and it spends that
 * activation; she has 3 left. The form is still picked by the stack comparison (to_strike / to_magic, unchanged).
 * A Stop that removes a turn just pushes Celestial Discipline to her next turn. If every one of her turns that round is
 * removed she never casts it: no form, no Overdrive, no finisher, and the next Guard round starts clean (user call:
 * accepted, it should not happen in play). The Overdrive started mid-round still fills by round end (gauge.js scales a
 * late-started round-end gauge by the round clock left).
 *
 * How:
 *   - Celestial Discipline turns Active (Self, cost "-", Instantaneous, spell command, "resolve" animation timing so
 *     only the chain's play_animation rows play, like Enlightenment), on_activate_effect_ref o_enter. Its reaction rows
 *     stay (Guard rounds, stacks, tiers, no-Provoke).
 *   - New hidden AE "Discipline Ready" (tag deva_offense, so a Guard round clears it). Round-start reaction row 4 now
 *     only grants it (o_start = o_clear + o_ready); row 5 is retired.
 *   - o_enter = o_unready, o_go_strike (to_strike when the stacks call for it), o_go_magic (to_magic otherwise). Both
 *     gates keep the "no form yet" check, so only one runs.
 *   - New action-pattern row "Celestial Discipline" on self_has_status "Discipline Ready", priority 20 (above
 *     Enlightenment's 14): nothing else of her Offense kit is usable before it (openers / forms do not exist yet and the
 *     guard markers are cleared by o_clear).
 *   - Sheet: the entry moves from the passive list to the active list. Text updated.
 * Every copy (world actor, unlinked tokens incl. Valley_Map029). Idempotent. Save slot 1 holds no Deva copy.
 */
export const key = "2026-12-05-deva-form-action";
export const description = "Deva: Celestial Discipline is her first action of an Offense round (form + Overdrive start), not a round-start effect.";

const DEVA = "amxILxU7mqQ0jKhZ";
const READY = "Discipline Ready";
const PICK = "AE_CHARGES_STRIKE_STACK > AE_CHARGES_MAGIC_STACK || (AE_CHARGES_STRIKE_STACK == AE_CHARGES_MAGIC_STACK && AE_COUNT_LAST_FORM_STRIKE == 0)";
const NO_FORM = "AE_COUNT_STRIKE_FORM + AE_COUNT_MAGIC_FORM == 0";
const START_COND = `ROUND % 2 == 0 && ${NO_FORM}`;

const ROWS = [
  { $deleted: false, effect_kind: "apply_ae", effect_label: "o_ready", ae_template_ref: READY, ae_duplicate_mode: "replace", target_ref: "self" },
  { $deleted: false, effect_kind: "chain", effect_label: "o_start", chain_steps: "o_clear,o_ready" },
  { $deleted: false, effect_kind: "remove_ae", effect_label: "o_unready", ae_template_ref: READY, target_ref: "self", count: "all", include_persistent: "true" },
  { $deleted: false, effect_kind: "chain", effect_label: "o_go_strike", chain_steps: "to_strike", condition_formula: `${NO_FORM} && (${PICK})`, on_condition_fail: "skip" },
  { $deleted: false, effect_kind: "chain", effect_label: "o_go_magic", chain_steps: "to_magic", condition_formula: `${NO_FORM} && !(${PICK})`, on_condition_fail: "skip" },
  { $deleted: false, effect_kind: "chain", effect_label: "o_enter", chain_steps: "o_unready,o_go_strike,o_go_magic" },
];

const PROPS = {
  skill_type: "Active", skill_target: "Self", cost: "-", duration: "Instantaneous", action_command: "spell",
  on_activate_effect_ref: "o_enter", animation_damage_timing_options: "resolve", skill_tags: "minion_setup",
};

const PATTERN = {
  $deleted: false, action_pattern_name: "Celestial Discipline", action_pattern_condition: "self_has_status",
  action_pattern_string: READY, action_pattern_priority: "20", action_pattern_target_focus: "auto",
  action_pattern_cooldown: "0", action_pattern_focus_status: "", action_pattern_hp_ceiling: "0", action_pattern_hp_reserve: "0",
  action_pattern_value_1: "0", action_pattern_value_2: "100",
};

// Text: the even-round sentence leaves the stack paragraph; the Overdrive paragraph says what the action does.
const T_FORM_OLD = " On even rounds she takes the form the larger stack calls for, <strong>Fury</strong> or <strong>Focus</strong>, and the stacks reset.";
const T_OD_OLD = "<p>In an Offense round her <strong>Overdrive</strong> fills as the round goes on. At round end it unleashes her form's finisher, and nothing can stop it.</p>";
const T_OD_NEW = "<p>On even rounds her first action is <strong>Celestial Discipline</strong>: she takes the form the larger stack calls for, <strong>Fury</strong> or <strong>Focus</strong>, and the stacks reset. Her <strong>Overdrive</strong> then fills as the round goes on. At round end it unleashes her form's finisher, and nothing can stop it.</p>";
const DONE_MARK = "her first action is <strong>Celestial Discipline</strong>";

export function newText(desc) {
  const s = String(desc ?? "");
  if (s.includes(DONE_MARK) || !s.includes(T_OD_OLD)) return null;
  return s.replace(T_FORM_OLD, "").replace(T_OD_OLD, T_OD_NEW);
}

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const live = (tbl) => Object.entries(tbl ?? {}).filter(([, r]) => r && r.$deleted !== true);
const byLabel = (tbl, label) => live(tbl).find(([, r]) => r.effect_label === label) ?? null;
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const disc = a.items.find((i) => i.name === "Celestial Discipline");
    if (!disc) { out.push(`= ${tag(a)}: no Celestial Discipline`); continue; }

    // 1. the Discipline Ready AE template (a copy of Enlightenment Ready under a new name)
    if (!disc.effects.some((e) => e.name === READY)) {
      const src = disc.effects.find((e) => e.name === "Enlightenment Ready");
      if (!src) { out.push(`! ${tag(a)}: no Enlightenment Ready to copy; skipped`); continue; }
      const ae = src.toObject(); delete ae._id; ae.name = READY;
      await disc.createEmbeddedDocuments("ActiveEffect", [ae]);
      out.push(`+ ${tag(a)} / Celestial Discipline: AE ${READY}`);
    }

    // 2. item props, effect rows, reaction rows, text
    const P = disc.system?.props ?? {}, upd = {};
    for (const [k, v] of Object.entries(PROPS)) if (P[k] !== v) upd[`system.props.${k}`] = v;
    let nk = nextKey(P.effect_table);
    for (const row of ROWS) if (!byLabel(P.effect_table, row.effect_label)) upd[`system.props.effect_table.${nk++}`] = row;
    for (const [rk, r] of live(P.reaction_config_table)) {
      if (r.reaction_trigger !== "round_start") continue;
      if (r.reaction_effect_ref === "to_strike") {
        upd[`system.props.reaction_config_table.${rk}.reaction_effect_ref`] = "o_start";
        upd[`system.props.reaction_config_table.${rk}.condition_formula`] = START_COND;
      } else if (r.reaction_effect_ref === "to_magic") {
        upd[`system.props.reaction_config_table.${rk}.$deleted`] = true;
      }
    }
    const txt = newText(P.description);
    if (txt) upd["system.props.description"] = txt;
    if (Object.keys(upd).length) {
      log(`${tag(a)} / Celestial Discipline keys: ${Object.keys(upd).join(", ")}`);
      await disc.update(upd);
      out.push(`~ ${tag(a)} / Celestial Discipline: ${Object.keys(upd).length} field(s)`);
    }

    // 3. actor: pattern row + sheet entry moves from passive to active list
    const AP = a.system?.props ?? {}, aupd = {};
    if (!live(AP.action_pattern_table).some(([, r]) => r.action_pattern_name === "Celestial Discipline")) {
      aupd[`system.props.action_pattern_table.${nextKey(AP.action_pattern_table)}`] = PATTERN;
    }
    const descNow = txt ?? P.description ?? "";
    if (!AP.skill_active_list?.[disc.id]) {
      aupd[`system.props.skill_active_list.${disc.id}`] = {
        active_cost: "-", active_description: descNow, active_duration: "Instantaneous", active_target: "Self",
        id: "${item.id}", name: disc.name, roll: "", uuid: disc.uuid,
      };
    }
    if (AP.skill_passive_list?.[disc.id]) aupd[`system.props.skill_passive_list.-=${disc.id}`] = null;
    if (Object.keys(aupd).length) {
      log(`${tag(a)} keys: ${Object.keys(aupd).join(", ")}`);
      await a.update(aupd);
      out.push(`~ ${tag(a)}: ${Object.keys(aupd).length} sheet field(s)`);
    }
  }
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change(s)`, lines: out };
}
