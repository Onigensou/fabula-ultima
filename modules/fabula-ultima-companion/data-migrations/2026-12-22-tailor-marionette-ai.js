/**
 * Migration: 2026-12-22-tailor-marionette-ai  (Marionette: AI-driven, acts right after its Tailor)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-22 (user, Tailor UX playtest): the Marionette should follow the house summon/companion template,
 * driven by AI, not the player, acting after its owner, with a basic attack each time; a customised Marionette
 * linked to its own actor gets its AI configured case by case.
 * Same template as Fairy (Fey Light) / King Gorger (Faithful Companion):
 *  - Template actor "Marionette": passive "Marionette Strings" with turn_end / ally / force,
 *    SUBJECT_IS_MY_SUMMONER == 1 -> free_action "Attack" (end of its Tailor's turn; the summon autopilot drives it).
 *  - Template actor: authored Action Pattern row "Strike" (always). A custom Marionette actor carries its own.
 *  - Dance of the Marionette's summon row: summon_turns_per_round "0" (no separate turn, no double act).
 *    Book: "has its own turn"; house: that turn is taken at the end of the Tailor's turn.
 * Updates and creates only, idempotent.
 */
export const key = "2026-12-22-tailor-marionette-ai";
export const description = "Tailor: the Marionette is AI-driven and attacks at the end of its Tailor's turn (house summon template).";

const MAR = "TlrMarionette001";
const SKILL = "Dance of the Marionette";
const ITEM_ID = "TlrMarStrings001";
const TPL = "j0F5Msw5RZ8aIB3j";
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Granblue%20Fantasy/50px-Ability_Croquis_d%27Ete.png";
const NOTE_ADD = "It acts by itself (AI, a basic Attack) at the end of your turn.";
const TEXT = "<p>At the end of its Tailor's turn, the Marionette performs a free Attack.</p>";
export const STRINGS = {
  _id: ITEM_ID, name: "Marionette Strings", type: "equippableItem", img: ICON,
  system: { template: TPL, props: {
    name: "Marionette Strings", skill_type: "Passive", isReaction: true, max_level: 1, cost: "-", duration: "Instantaneous",
    description: TEXT, skill_description: TEXT,
    reaction_config_table: { 0: { $deleted: false, reaction_trigger: "turn_end", reaction_source: "ally", reaction_passive_mode: "force",
      reaction_effect_ref: "mar_act", condition_formula: "SUBJECT_IS_MY_SUMMONER == 1" } },
    effect_table: { 0: { $deleted: false, effect_label: "mar_act", effect_kind: "free_action", action_ref: "Attack", source_label: "Marionette Strings" } },
  } },
};
export const PATTERN = { $deleted: false, action_pattern_name: "Strike", action_pattern_priority: "5", action_pattern_condition: "always",
  action_pattern_string: "", action_pattern_target_focus: "", action_pattern_focus_status: "", action_pattern_cooldown: "0",
  action_pattern_hp_ceiling: "0", action_pattern_hp_reserve: "0", action_pattern_value_1: "0", action_pattern_value_2: "0" };

function skillCopies() {
  const out = [...game.items].filter((i) => i.name === SKILL);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === SKILL));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === SKILL));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export async function marionetteActor(a, out) {
  if (!a) return;
  // The template was cloned from the Training Dummy: its Strike still reads "Testing" on the action card.
  for (const it of a.items.filter((i) => i.name === "Strike" && /^\s*(<p>)?\s*Testing\s*(<\/p>)?\s*$/i.test(String(i.system?.props?.description ?? "")))) {
    await it.update({ "system.props.description": "" }); out.push(`~ ${a.name}: Strike text cleared`);
  }
  if (!a.items.get(ITEM_ID) && !a.items.some((i) => i.name === STRINGS.name)) {
    await a.createEmbeddedDocuments("Item", [foundry.utils.deepClone(STRINGS)], { keepId: true });
    out.push(`+ ${a.name}: Marionette Strings`);
  }
  const rows = Object.values(a.system?.props?.action_pattern_table ?? {}).filter((r) => r && !r.$deleted);
  if (!rows.some((r) => r.action_pattern_name === "Strike")) {
    const keys = Object.keys(a.system?.props?.action_pattern_table ?? {}).map(Number).filter(Number.isFinite);
    const k = keys.length ? Math.max(...keys) + 1 : 0;
    await a.update({ [`system.props.action_pattern_table.${k}`]: PATTERN });
    out.push(`~ ${a.name}: Action Pattern "Strike"`);
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  try { await marionetteActor(game.actors.get(MAR), out); } catch (e) { out.push(`! Marionette template: ${e.message}`); }
  if (!game.actors.get(MAR)) out.push("! Marionette template actor missing");
  for (const it of skillCopies()) {
    const t = it.system?.props?.effect_table ?? {};
    const upd = {};
    for (const [k, r] of Object.entries(t)) {
      if (!r || r.$deleted || r.effect_kind !== "summon" || r.effect_label !== "dm_sum") continue;
      if (String(r.summon_turns_per_round ?? "").trim() !== "0") upd[`system.props.effect_table.${k}.summon_turns_per_round`] = "0";
    }
    const n = String(it.system?.props?.implementation_note ?? "");
    if (n && !n.includes(NOTE_ADD)) upd["system.props.implementation_note"] = n.replace("It is destroyed if you fall.", `${NOTE_ADD} It is destroyed if you fall.`);
    if (!Object.keys(upd).length) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
