/**
 * Migration: 2026-12-16-ace-of-cards  (Fabula Ultima bonus class: Ace of Cards, automated)
 * ---------------------------------------------------------------------------
 * Plan page 0e108db6 (https://claude.ai/artifact/2jjUbC5bpbKYpG2pWjD4pS), r1-r10, every skill + decision approved.
 * Book text untouched; the deck, the sets and the passives are code (scripts/ace/*): these rows only call it.
 *  - Magic Cards: an Active action. pre_activate opens the Card Hand (ace_hand), on_activate pays + resolves the set.
 *    Mulligan's turn-end ask rides Magic Cards' force row (it needs the deck; Mulligan's SL is read in code).
 *  - Card Vanguard (Heroic): an Active action, its own chain (pick a hand card → vanguard, draw 1). The reveal on damage
 *    is code (skill-effects resolveDamageReactions).
 *  - Trap Card / High or Low: force rows on the new creature_finishes_action trigger (enemy / self; once a round for Trap).
 *  - Forbidden Monarch (Heroic) → renamed to the book's Forbidden Rite (decision rename) on every copy; the house rule
 *    line for the Boss cap goes UNDER the book text (decision fm-text "line").
 *  - Double or Nothing, Black & White, Duel Master: notes (their logic is in code).
 * Updates only, no deletes, no creates. Idempotent.
 */
export const key = "2026-12-16-ace-of-cards";
export const description = "Ace of Cards automated: Magic Cards + Card Hand, Card Vanguard action, Trap Card / High or Low / Mulligan rows, Forbidden Monarch renamed Forbidden Rite + Boss cap house rule.";

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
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
    try {
      const n = Object.keys(upd).length;
      if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

// ── Magic Cards ─────────────────────────────────────────────────────────────
export const MAGIC_ROWS = [
  { effect_label: "ac_go", effect_kind: "chain", chain_steps: "ac_hand, ac_tgt, ac_pay, ac_mp, ac_anim, ac_resolve, ac_pairatk" },
  { effect_label: "ac_hand", effect_kind: "ace_hand" },
  { effect_label: "ac_tgt", effect_kind: "targeting", candidate_source: "combat", category: "enemy", count: "2", mode: "up_to",
    condition_formula: "VAR_AC_MODE == 2", on_condition_fail: "skip", target_prompt: "Double Trouble: up to 2 enemies", auto_confirm_when_obvious: false },
  { effect_label: "ac_pay", effect_kind: "ace_pay" },
  { effect_label: "ac_mp", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "VAR_AC_MP", target_ref: "self",
    condition_formula: "VAR_AC_MP > 0", on_condition_fail: "skip", on_empty: "abort" },
  { effect_label: "ac_anim", effect_kind: "ace_anim" },
  { effect_label: "ac_resolve", effect_kind: "ace_resolve" },
  { effect_label: "ac_pairatk", effect_kind: "ace_pair", condition_formula: "VAR_AC_MODE == 5", on_condition_fail: "skip" },
  { effect_label: "ac_mull", effect_kind: "ace_turn_end" },
  // Duel Master: the Magic Pair free attack's on-hit rider (runs from the stored table; the chain vars ride along)
  { effect_label: "ac_duel", effect_kind: "grant", grant_resource: "mp", grant_amount: "VAR_AC_DUEL_MP", target_ref: "self",
    condition_formula: "VAR_AC_DUEL_MP > 0", on_condition_fail: "skip" },
];
const MAGIC = {
  props: {
    skill_type: "Active", skill_target: "Self", isCheck: false, cost: "-",
    pre_activate_effect_ref: "ac_go", on_activate_effect_ref: "ac_go",
    implementation_note: "Automated (scripts/ace): your deck shuffles when a battle starts and you draw 5. Magic Cards opens the Card Hand above your plate: click cards (or a set from the list) and Play. 5 MP a card, at least 10; SL 1 plays up to 3 cards, SL 2 up to 4, SL 3 all 5. Cards that make no set can still be played to dig. Set damage needs no check. Mulligan asks at the end of your turn.",
  },
  reactions: [{ reaction_effect_ref: "ac_mull", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "HAS_SKILL_MULLIGAN == 1" }],
  effects: MAGIC_ROWS,
};
// ── Card Vanguard (its own action) ──────────────────────────────────────────
const VANGUARD = {
  props: {
    skill_type: "Active", skill_target: "Self", isCheck: false, cost: "-",
    pre_activate_effect_ref: "vg_go", on_activate_effect_ref: "vg_go",
    implementation_note: "Automated: an action while you have 2 or fewer vanguard cards in play. The Card Hand opens: pick a card; it goes face down as a vanguard and you draw 1. When damage is about to hit you, the game asks \"Reveal a vanguard?\": a joker or the damage's type blocks it and you regain that much MP; any other card goes on top of your discard pile. Vanguards shuffle back into the deck after the battle.",
  },
  effects: [
    { effect_label: "vg_go", effect_kind: "chain", chain_steps: "vg_pick, vg_pay, vg_anim" },
    { effect_label: "vg_pick", effect_kind: "ace_vanguard" },
    { effect_label: "vg_pay", effect_kind: "ace_pay" },
    { effect_label: "vg_anim", effect_kind: "ace_anim" },
  ],
};
const TRAP = {
  props: { isReaction: true, implementation_note: "Automated: arm a suit on the Card Hand (Draw odds → Trap Card suit; a pip shows on your plate chip). Once a round, after an enemy finishes an action, the bottom card of your deck flips face up into the discard pile: a joker or your suit opens a free Spell action with spells up to SL × 5 MP (you pay their MP)." },
  reactions: [{ reaction_effect_ref: "ac_trap", reaction_trigger: "creature_finishes_action", reaction_passive_mode: "force", reaction_source: "enemy",
    reaction_max_per_round: "1", reaction_max_scope: "round" }],
  effects: [{ effect_label: "ac_trap", effect_kind: "ace_trap" }],
};
const HOL = {
  props: { isReaction: true, implementation_note: "Automated: when an Attack or spell check of yours is a critical success or a fumble, the Card Hand asks \"Draw 1?\". If you draw, the new card slides in and you drop 1 card (it can be the new one)." },
  reactions: [{ reaction_effect_ref: "ac_hol", reaction_trigger: "creature_finishes_action", reaction_passive_mode: "force", reaction_source: "self",
    condition_formula: "ATTACK_IS_CRIT + ATTACK_IS_FUMBLE > 0" }],
  effects: [{ effect_label: "ac_hol", effect_kind: "ace_hol" }],
};
const NOTES = {
  "Double or Nothing": "Automated: click ×2 on your plate chip to arm it for your next Attack or offensive spell (declared before the roll). A critical success doubles the damage; any other success becomes a failure; a fumble stays a fumble. The Clock part is still run by the GM.",
  "Mulligan": "Automated: at the end of your turn in a battle, the Card Hand opens in Mulligan mode: click up to SL cards, then Redraw. Keep hand (Enter) closes it.",
  "Black & White": "Automated: Double Trouble's type pick also offers Light and Dark. While a joker is in your discard pile, Blinding Flush, Double Trouble and Magic Flush damage ignores Resistance and Immunity.",
  "Duel Master": "Automated: Magic Pair's free attack with an Arcane or Thrown weapon deals + the pair's value and you regain twice that in MP.",
};
const ANIM_SOLO = { "Magic Cards": "ac_draw", "Trap Card": "ac_trap", "Card Vanguard": "ac_vg_set", "Double or Nothing": "ac_don" };
const HOUSE = "<p><em>House rule:</em> against a <strong>Boss</strong> (a champion, a villain, or a creature that acts 2 or more times a round), Forbidden Monarch deals at most 25% of its maximum Hit Points.</p>";
const RITE_NOTE = "Automated: while your discard pile has cards, you are Resistant to the damage type of its top card (a joker: Air, Earth, Fire and Ice); the effect \"Forbidden Rite\" shows it. Forbidden Monarch joins your sets: 777 to every enemy, capped at 25% of a Boss's max HP (house rule).";

export async function migrate(game, log = () => {}) {
  const out = [];
  // Forbidden Monarch → Forbidden Rite (every copy: the world item and the Ace / Arcanist / Arcanist (Variant) sheets)
  for (const it of copies("Forbidden Monarch")) {
    try { await it.update({ name: "Forbidden Rite", "system.props.name": "Forbidden Rite" }); out.push(`~ ${where(it)}: renamed Forbidden Rite`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const it of copies("Forbidden Rite")) {
    const d = String(it.system?.props?.description ?? "");
    const upd = {};
    if (!d.includes("House rule:")) upd["system.props.description"] = d + HOUSE;
    if (!same(it.system?.props?.implementation_note, RITE_NOTE)) upd["system.props.implementation_note"] = RITE_NOTE;
    if (Object.keys(upd).length) { try { await it.update(upd); out.push(`~ ${where(it)}: house rule line + note`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); } }
  }
  const ace = (list) => list.filter((i) => !i.parent || i.parent.type === "character");
  await applyTo(ace(copies("Magic Cards")), MAGIC, out);
  await applyTo(ace(copies("Card Vanguard")), VANGUARD, out);
  await applyTo(ace(copies("Trap Card")), TRAP, out);
  await applyTo(ace(copies("High or Low")), HOL, out);
  for (const [n, note] of Object.entries(NOTES)) await applyTo(ace(copies(n)), { props: { implementation_note: note } }, out);
  // the approved takes (scripts/ace/ace-anim.js, family "ace"): module-borne, no animation_script on the items
  for (const [n, move] of Object.entries(ANIM_SOLO)) for (const it of ace(copies(n))) {
    const want = { family: "ace", move, turn: "none" };
    if (same(it.flags?.["fabula-ultima-companion"]?.animSolo, want)) continue;
    try { await it.update({ "flags.fabula-ultima-companion.animSolo": want }); out.push(`~ ${where(it)}: animSolo ${move}`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change line(s)` };
}
