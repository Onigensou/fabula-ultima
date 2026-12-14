/**
 * Migration: 2026-12-14-battle-rituals
 * ---------------------------------------------------------------------------
 * Rituals during Conflicts (core p.121) as three Objective options under
 * `Battle Director / Common`. The logic lives in battle-director/battle-ritual.js;
 * these Items only carry the gates, the menus and the rows that call it.
 *
 *   Begin Ritual     pc, gate: knows a discipline and has no Ritual running.
 *                    Pre-card menus: discipline → potency → area. RESOLVE makes
 *                    the Ritual Clock and the INS + WLP check pushes it.
 *   Channel Ritual   pc, gate: a Ritual Clock is on the field. INS + WLP check,
 *                    pick the Ritual Clock (menu_clock_tag "ritual").
 *   Complete Ritual  pc, gate: your Ritual Clock is full. Pre-card menu: offer a
 *                    material or none (rows you cannot afford are greyed, so an
 *                    unaffordable cast drops back to the menu with nothing spent).
 *                    The check pair and DL come from the Ritual
 *                    (state-handlers → ritualCheckOverride).
 *
 * Fast Rituals needs no data: battle-ritual.js reads the skill by name when it
 * sizes the clock.
 *
 * IDEMPOTENT (ensureCoreActionSkill).
 */

import { ensureCoreActionSkill } from "./_action-skill-author.js";

export const key = "2026-12-14-battle-rituals";
export const description =
  "Author Battle Director/Common Objective options Begin Ritual, Channel Ritual and " +
  "Complete Ritual (Rituals during Conflicts, core p.121; Fast Rituals sizing).";

const SK_ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/FFXIVIcons%20Battle(PvE)/";

const BEGIN = {
  coreAction: "objective:ritual_begin",
  name: "Begin Ritual",
  img: SK_ICON + "06_AST/nocturnal_sect.png",
  flags: {
    objectiveScope: "pc",
    objectiveGate: "RITUAL_DISCIPLINE_COUNT > 0 && RITUAL_IN_PROGRESS == 0",
    objectiveGateReason: "You need a Ritual discipline, and only one Ritual at a time",
    animSolo: { family: "ritual", move: "begin", turn: "begin" },
  },
  props: {
    skill_type: "Active",
    isCheck: true,
    isReaction: false,
    check_mode: "open",
    rolled_atr1: "INS",
    rolled_atr2: "WLP",
    skill_target: "Self",
    cost: "",
    max_level: "1",
    pre_activate_effect_ref: "rb_pick",
    on_activate_effect_ref: "rb_root",
    description:
      "<p>Start gathering power for a Ritual. Pick its discipline, potency and area, and a " +
      "<strong>Ritual Clock</strong> appears. This check fills the first sections.</p>" +
      "<p>Anyone can help fill it with Channel Ritual. Once it's full, use Complete Ritual " +
      "to pay the MP and cast.</p>",
    effect_table: {
      "0": { effect_label: "rb_pick", effect_kind: "chain", chain_steps: "rb_disc, rb_pot, rb_area" },
      "1": { effect_label: "rb_root", effect_kind: "chain", chain_steps: "rb_disc, rb_pot, rb_area, rb_go" },
      "2": { effect_label: "rb_disc", effect_kind: "open_action_menu", menu_dynamic_source: "ritual_discipline",
             menu_title: "Which discipline?", menu_subtitle: "The Ritual's kind of magic." },
      "3": { effect_label: "rb_pot", effect_kind: "open_action_menu", menu_dynamic_source: "ritual_potency",
             menu_title: "How strong?", menu_subtitle: "Stronger Rituals need a bigger clock, more MP and a harder check." },
      "4": { effect_label: "rb_area", effect_kind: "open_action_menu", menu_dynamic_source: "ritual_area",
             menu_title: "How wide?", menu_subtitle: "A wider area multiplies the MP cost." },
      "5": { effect_label: "rb_go", effect_kind: "battle_ritual", ritual_op: "begin" },
    },
  },
  activeEffects: [],
};

const CHANNEL = {
  coreAction: "objective:ritual_channel",
  name: "Channel Ritual",
  img: SK_ICON + "13_BLM/manafont.png",
  flags: {
    objectiveScope: "pc",
    objectiveGate: "RITUAL_CLOCK_COUNT > 0",
    objectiveGateReason: "No Ritual is being gathered",
    animSolo: { family: "ritual", move: "channel", turn: "channel" },
  },
  props: {
    skill_type: "Active",
    isCheck: true,
    isReaction: false,
    check_mode: "open",
    rolled_atr1: "INS",
    rolled_atr2: "WLP",
    skill_target: "Self",
    cost: "",
    max_level: "1",
    pre_activate_effect_ref: "rc_pick",
    on_activate_effect_ref: "rc_pick",
    description:
      "<p>Lend your focus to a Ritual in progress. This check fills its " +
      "<strong>Ritual Clock</strong>. Anyone can help, even without Ritual training.</p>",
    effect_table: {
      "0": { effect_label: "rc_pick", effect_kind: "open_action_menu", menu_dynamic_source: "clock",
             menu_clock_tag: "ritual", clock_mode: "roll",
             menu_title: "Which Ritual?", menu_subtitle: "Your check result decides how far it fills." },
    },
  },
  activeEffects: [],
};

const COMPLETE = {
  coreAction: "objective:ritual_complete",
  name: "Complete Ritual",
  img: SK_ICON + "15_RDM/dualcast.png",
  flags: {
    objectiveScope: "pc",
    objectiveGate: "RITUAL_READY == 1",
    objectiveGateReason: "Your Ritual Clock isn't full yet",
    animSolo: { family: "ritual", move: "complete", turn: "complete" },
  },
  props: {
    skill_type: "Active",
    isCheck: true,
    isReaction: false,
    // Pair + DL are replaced per caster (the discipline's Magic Check vs the
    // potency DL); these are only the fallback.
    rolled_atr1: "INS",
    rolled_atr2: "WLP",
    skill_target: "Self",
    cost: "",
    max_level: "1",
    pre_activate_effect_ref: "rx_mat",
    on_activate_effect_ref: "rx_root",
    description:
      "<p>Release the Ritual you gathered. Pay its MP (an offered material lowers it) " +
      "and make its Magic Check.</p>" +
      "<p>On a success the Ritual takes effect. On a failure it twists, and the MP is still spent.</p>",
    effect_table: {
      "0": { effect_label: "rx_root", effect_kind: "chain", chain_steps: "rx_mat, rx_go" },
      "1": { effect_label: "rx_mat", effect_kind: "open_action_menu", menu_dynamic_source: "ritual_material",
             menu_title: "Offer a material?", menu_subtitle: "A rarer material lowers the MP cost more." },
      "2": { effect_label: "rx_go", effect_kind: "battle_ritual", ritual_op: "cast" },
    },
  },
  activeEffects: [],
};

export const SPECS = [BEGIN, CHANNEL, COMPLETE];

export async function migrate(game, log) {
  const results = [];
  for (const spec of SPECS) {
    const { item, created, touched } = await ensureCoreActionSkill(game, spec, log);
    results.push(`${spec.name} ${created ? "created" : touched ? "updated" : "already current"} (${item?.uuid ?? "?"})`);
  }
  return { applied: true, summary: `Battle Ritual Objectives — ${results.join("; ")}` };
}
