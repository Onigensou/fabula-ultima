/**
 * Migration: 2026-12-16-dl-tamer
 * ---------------------------------------------------------------------------
 * Tamer (Dark Fantasy Atlas) automated (plan page WPgviRWzzYxhiWC2wKH3uh r1-r3, approved 2026-12-16). Logic: scripts/tamer/.
 *
 *   Objective "Negotiate"        objective:tamer_negotiate, pc, gate TAMER_NEGOTIATE > 0. One creature; the attitude's pair vs
 *                                10 + its level − yours (min 7) (state-handlers → tamerCheckOverride); RESOLVE tamer_talk.
 *   Objective "Help Negotiate"   objective:tamer_help, pc, gate TAMER_TALK_LIVE > 0: an ally rolls the same pair into the clock.
 *   Objective "Unleash"          objective:tamer_unleash, pc, gate TAMER_UNLEASH > 0 && no Ritual running: begins a fixed
 *                                Medium / Individual Chimerism Ritual (battle_ritual begin, rit_disc "chimerism||unleash");
 *                                Complete Ritual's success calls the creature (tamer-unleash.js).
 *   All-Out Attack               ask, creature_performs_action (self, Attack), 10 MP: + Accuracy per attitude, or + 2 × the
 *                                biggest attitude group to damage (open_action_menu; adjust_accuracy / adjust_damage + adjust_cost).
 *   Interceptor                  ask, creature_targeted_by_action (an ally, harmful): − TAMER_INTERCEPT damage (incoming), the
 *                                guard creature is spent for the scene (tamer_intercept).
 *   Rapid Hybridization          action (1 FP, pre_activate fusion pick) + ask reaction when you're targeted by a harmful action
 *                                (consume 1 FP, fuse, wear the new affinities until your next turn).
 *   Hybridization / Elite Recruitment / Expanded Party / Unleash: notes (logic reads the skills by name).
 *   animSolo { family: "tamer" } on Negotiate, All-Out Attack, Interceptor, Rapid Hybridization, Unleash (+ Hybridization's note).
 *   The Tamer class sheet's "[MIT + WLP]" → "[MIG + WLP]" (decision tm-mit).
 * Every copy: the world items and the character sheets (class sheets + party) that hold them, same commit.
 * IDEMPOTENT: compares before writing; a rerun reports 0 changes.
 */
import { ensureCoreActionSkill } from "./_action-skill-author.js";

export const key = "2026-12-16-dl-tamer";
export const description = "Tamer automated: Negotiate / Help Negotiate / Unleash Objective options, All-Out Attack, Interceptor and Rapid Hybridization rows, the Tamer skills' notes and animations, MIT → MIG on the class sheet.";

const NS = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name && !i.flags?.[NS]?.tamerAttack));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name && !i.flags?.[NS]?.tamerAttack));
  return out.filter((i) => !i.flags?.[NS]?.coreAction && !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && (!i.parent || i.parent.type === "character"));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function upsertRows(item, field, rows, upd, keyOf) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => keyOf(t[x]) === keyOf(row));
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRefTrigger = (r) => `${r?.reaction_effect_ref ?? ""}|${r?.reaction_trigger ?? ""}`;
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.reactions) upsertRows(it, "reaction_config_table", s.reactions, upd, byRefTrigger);
    if (s.effects) upsertRows(it, "effect_table", s.effects, upd, byLabel);
    if (s.anim) { const want = { family: "tamer", move: s.anim, turn: "none" }; if (!same(it.flags?.[NS]?.animSolo, want)) upd[`flags.${NS}.animSolo`] = want; }
    try {
      const n = Object.keys(upd).length;
      if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

const SK_ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Lu/";
// ── Objective options ───────────────────────────────────────────────────────
const NEGOTIATE_OBJ = {
  coreAction: "objective:tamer_negotiate",
  name: "Negotiate",
  img: SK_ICON + "LuCielSkill22.png",
  flags: { objectiveScope: "pc", objectiveGate: "TAMER_NEGOTIATE > 0", objectiveGateReason: "Only a Tamer can Negotiate" },
  props: {
    skill_type: "Active", isCheck: true, isReaction: false, rolled_atr1: "DEX", rolled_atr2: "INS", skill_target: "One creature", cost: "", max_level: "1",
    pre_activate_effect_ref: "", on_activate_effect_ref: "tn_go",
    description: "<p>Talk to one soldier creature to recruit it. Its attitude decides the check and the price; every success fills its "
      + "<strong>Negotiation Clock</strong> (4 sections). When it's full, pay the price to add it to your stock, or refuse and it leaves the scene.</p>",
    effect_table: { "0": { effect_label: "tn_go", effect_kind: "tamer_talk", tamer_op: "negotiate" } },
  },
  activeEffects: [],
};
const HELP_OBJ = {
  coreAction: "objective:tamer_help",
  name: "Help Negotiate",
  img: SK_ICON + "LuCielSkill22.png",
  flags: { objectiveScope: "pc", objectiveGate: "TAMER_TALK_LIVE > 0", objectiveGateReason: "Nobody is negotiating right now", objectiveHide: "TAMER_NEGOTIATE > 0" },
  props: {
    skill_type: "Active", isCheck: true, isReaction: false, rolled_atr1: "DEX", rolled_atr2: "INS", skill_target: "Self", cost: "", max_level: "1",
    pre_activate_effect_ref: "", on_activate_effect_ref: "th_go",
    description: "<p>Back up an ally's talks. You roll the creature's own pair, and a success fills the same <strong>Negotiation Clock</strong>.</p>",
    effect_table: { "0": { effect_label: "th_go", effect_kind: "tamer_talk", tamer_op: "help" } },
  },
  activeEffects: [],
};
const UNLEASH_OBJ = {
  coreAction: "objective:tamer_unleash",
  name: "Unleash",
  img: SK_ICON + "LuCielSkill13.png",
  flags: { objectiveScope: "pc", objectiveGate: "TAMER_UNLEASH > 0 && RITUAL_IN_PROGRESS == 0", objectiveGateReason: "You need Unleash, and only one Ritual at a time",
    animSolo: { family: "ritual", move: "begin", turn: "begin" } },
  props: {
    skill_type: "Active", isCheck: true, isReaction: false, rolled_atr1: "INS", rolled_atr2: "WLP", check_difficulty_level: "10", skill_target: "Self", cost: "", max_level: "1",
    pre_activate_effect_ref: "", on_activate_effect_ref: "tu_go",
    description: "<p>Begin a Medium Chimerism Ritual with an Individual area. When you complete it (30 MP, DL 10), a random demon, elemental, "
      + "monster or undead soldier joins your side until the scene ends.</p>",
    effect_table: {
      "0": { effect_label: "tu_go", effect_kind: "chain", chain_steps: "tu_disc, tu_pot, tu_area, tu_begin" },
      "1": { effect_label: "tu_disc", effect_kind: "battle_ritual", ritual_op: "set", ritual_key: "rit_disc", ritual_value: "chimerism||unleash" },
      "2": { effect_label: "tu_pot", effect_kind: "battle_ritual", ritual_op: "set", ritual_key: "rit_pot", ritual_value: "medium" },
      "3": { effect_label: "tu_area", effect_kind: "battle_ritual", ritual_op: "set", ritual_key: "rit_area", ritual_value: "individual" },
      "4": { effect_label: "tu_begin", effect_kind: "battle_ritual", ritual_op: "begin" },
    },
  },
  activeEffects: [],
};

// ── the class skills ────────────────────────────────────────────────────────
const NEGOTIATE = { anim: "tm_negotiate", props: { implementation_note:
  "Automated: Objective → Negotiate on a soldier creature (demon, elemental, monster or undead; Expanded Party adds its species). "
  + "Its attitude (Eager DEX + INS, Angry MIG + WLP, Sneaky INS + WLP, Scared DEX + WLP) sets the check and the price; DL 10 + its level − yours, at least 7. "
  + "Success fills 1 section of its Negotiation Clock (+1 at a margin of 3, +2 at 6; a critical fills 2). Allies use Help Negotiate. "
  + "Clock full: 1d6 × 5 MP / 5 HP / 50 zenit / 1 IP (× 2 for an elite); Pay or Refuse in the message window. Paid: keep one Resistance and one Vulnerability, "
  + "make room if the stock is full; the creature leaves the battle (counts as defeated: EXP, no loot). Refused: it leaves, nothing gained. "
  + "Its basic attacks join your Attack command (Creatures: 10 MP, your Attributes)." } };
const ALLOUT = {
  anim: "tm_allout",
  props: { isReaction: true, implementation_note: "Automated: when you attack with 10 MP and a ready creature, the game asks: +1 Accuracy per different attitude in your stock, or +2 damage per creature of your biggest attitude group. Spent creatures don't count." },
  reactions: [{ reaction_trigger: "creature_performs_action", reaction_source: "self", reaction_passive_mode: "ask", reaction_passive_target: "self", reaction_action_kind: "Attack",
    condition_formula: "TAMER_STOCK_READY > 0 && CUR_MP >= 10", reaction_effect_ref: "ao_menu" }],
  effects: [
    { effect_label: "ao_menu", effect_kind: "open_action_menu", menu_title: "All-Out Attack", menu_subtitle: "10 MP · your creatures pile in", menu_option_refs: "ao_acc, ao_dmg" },
    { effect_label: "ao_acc", effect_kind: "chain", chain_steps: "ao_acc_add, ao_cost", menu_label: "+${TAMER_ATTITUDES} Accuracy", menu_description: "+1 per different attitude in your stock" },
    { effect_label: "ao_dmg", effect_kind: "chain", chain_steps: "ao_dmg_add, ao_cost", menu_label: "+${2 * TAMER_ATTITUDE_MAX} damage", menu_description: "+2 per creature of your biggest attitude group" },
    { effect_label: "ao_acc_add", effect_kind: "adjust_accuracy", accuracy_operation: "add", accuracy_amount: "TAMER_ATTITUDES" },
    { effect_label: "ao_dmg_add", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: "2 * TAMER_ATTITUDE_MAX", damage_to_action_targets: true },
    { effect_label: "ao_cost", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add", cost_amount: "10" },
  ],
};
const INTERCEPT = {
  anim: "tm_intercept",
  props: { isReaction: true, implementation_note: "Automated: when an ally is about to take damage from a harmful action, the game asks. One ready creature steps in: − SL × 4 damage, doubled if it resists that damage type. It's spent until the scene ends (no attacks, no fusion, not counted for All-Out Attack). A creature resisting the hit goes first; otherwise the one you marked \"Guard first\" on your stock window." },
  reactions: [{ reaction_trigger: "creature_targeted_by_action", reaction_source: "ally", reaction_passive_mode: "ask", reaction_action_intent: "harmful",
    condition_formula: "TAMER_STOCK_READY > 0 && TAMER_INTERCEPT > 0", reaction_effect_ref: "ic_go" }],
  effects: [
    { effect_label: "ic_go", effect_kind: "chain", chain_steps: "ic_cut, ic_spend" },
    { effect_label: "ic_cut", effect_kind: "adjust_damage", damage_operation: "subtract", damage_stage: "incoming", damage_amount: "TAMER_INTERCEPT" },
    { effect_label: "ic_spend", effect_kind: "tamer_intercept" },
  ],
};
const RAPID = {
  anim: "tm_rapidfuse",
  props: { isReaction: true, skill_target: "Self", pre_activate_effect_ref: "rh_pick", on_activate_effect_ref: "rh_do",
    implementation_note: "Automated: as an action (1 FP), or when a harmful action targets you (the game asks; 1 FP). Pick two ready creatures, the parent and the attacks on the stock window; they fuse at once (no rest needed) and your affinities match the new creature until your next turn starts." },
  reactions: [{ reaction_trigger: "creature_targeted_by_action", reaction_source: "self", reaction_passive_mode: "ask", reaction_passive_target: "self", reaction_action_intent: "harmful",
    condition_formula: "TAMER_FUSE_READY == 1 && CUR_FP >= 1", reaction_effect_ref: "rh_react" }],
  effects: [
    { effect_label: "rh_pick", effect_kind: "tamer_rapid", tamer_op: "pick" },
    { effect_label: "rh_do", effect_kind: "tamer_rapid" },
    { effect_label: "rh_react", effect_kind: "chain", chain_steps: "rh_fp, rh_do" },
    { effect_label: "rh_fp", effect_kind: "consume_resource", consume_resource: "fp", consume_amount: "1", target_ref: "self", on_empty: "abort" },
  ],
};
const NOTES = {
  "Hybridization": "Automated: once per rest, on the Party Menu's Tamer page (Fusion tab): two creatures become one. Pick the parent (its attitude, Resistance and Vulnerability) and up to two of their attacks, then name it. With Elite Recruitment and an elite parent: three attacks, and the result is elite.",
  "Elite Recruitment": "Automated: you can Negotiate with elite creatures (2 stock slots, double price) and fuse with an elite parent (three attacks).",
  "Expanded Party": "Automated: pick the extra species (Beast, Construct or Plant, one per level) on the Party Menu's Tamer page; you can Negotiate with them and your stock grows by 1 per level.",
  "Unleash": "Automated: Objective → Unleash begins a Medium / Individual Chimerism Ritual (Ritual Clock). Complete Ritual (30 MP, DL 10): a random demon, elemental, monster or undead soldier of level (your level − 20 + SL × 5, at least SL × 5) or lower joins your side until the scene ends; the GM drives it and may reroll it. You can also perform Chimerism Rituals.",
};

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const spec of [NEGOTIATE_OBJ, HELP_OBJ, UNLEASH_OBJ]) {
    try { const r = await ensureCoreActionSkill(game, spec, (l) => out.push(l)); void r; }
    catch (e) { out.push(`! objective ${spec.name}: ${e.message}`); }
  }
  await applyTo(copies("Negotiate"), NEGOTIATE, out);
  await applyTo(copies("All-Out Attack"), ALLOUT, out);
  await applyTo(copies("Interceptor"), INTERCEPT, out);
  await applyTo(copies("Rapid Hybridization"), RAPID, out);
  for (const [n, note] of Object.entries(NOTES)) await applyTo(copies(n), { props: { implementation_note: note }, ...(n === "Unleash" ? { anim: "tm_unleash" } : {}) }, out);
  // decision tm-mit: the Angry pair is MIG + WLP (the class sheet said MIT)
  for (const a of game.actors) {
    const t = String(a.system?.props?.classMechanic_text ?? "");
    if (!t.includes("[MIT + WLP]")) continue;
    try { await a.update({ "system.props.classMechanic_text": t.split("[MIT + WLP]").join("[MIG + WLP]") }); out.push(`~ ${a.name} (${a.id}): class text MIT → MIG`); }
    catch (e) { out.push(`! ${a.name}: ${e.message}`); }
  }
  // ensureCoreActionSkill logs every check; count only real writes
  const changes = out.filter((l) => /^(~|!)|created|written|flag |AE "/.test(l.trim()));
  for (const l of out) log(l);
  return { applied: true, summary: `${changes.length} change line(s)` };
}
