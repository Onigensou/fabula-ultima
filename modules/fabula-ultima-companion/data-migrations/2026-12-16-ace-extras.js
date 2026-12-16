/**
 * Migration: 2026-12-16-ace-extras  (Ace of Cards follow-up, user 2026-12-16)
 * ---------------------------------------------------------------------------
 *  - Trap Card: the book's "you may declare one of your deck's suits" → its reaction row goes from "force" to "ask"
 *    (the default), so the player can switch it to Auto (armed suit, no prompt) or Off in the Passive Manager.
 *    Only a row still on "force" is changed: a mode the player already picked is kept.
 *  - High or Low: every check during a conflict (Check Requester checks and contests too), not only actions.
 *  - Double or Nothing: also Checks to advance or turn back a Clock (clock panel, Objective, Ritual).
 *  Book text untouched; notes only. Updates only, no deletes, no creates. One-time.
 */
export const key = "2026-12-16-ace-extras";
export const description = "Ace of Cards: Trap Card asks by default (Passive Manager Auto / Off), High or Low on every check in a conflict, Double or Nothing on Clock checks.";

const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()))
    .filter((i) => !i.parent || i.parent.type === "character");
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export const NOTES = {
  "Trap Card": "Automated: after an enemy acts (once a round), you're asked to declare a suit on the Card Hand (the armed suit is picked; Enter flips). The bottom card of your deck flips into the discard; your suit or a joker springs it: a free Spell action up to SL × 5 MP (you pay its MP). Passive Manager: Asks (default) / Auto (flips with the armed suit, no prompt) / Off.",
  "High or Low": "Automated: when a check of yours during a conflict is a critical success or a fumble (actions, saves, Check Requester checks, contests, clock rolls), the Card Hand asks \"Draw 1?\". If you draw, the new card slides in and you drop 1 card (it can be the new one). Outside a conflict you have no hand, so it doesn't ask.",
  "Double or Nothing": "Automated: click ×2 on your plate chip to arm it for your next Attack, offensive spell or Clock check (Objective, Ritual), declared before the roll. Clicking a clock to roll asks \"Double or nothing?\" first (in or out of battle). A critical success doubles the damage or the sections filled / erased; any other success becomes a failure; a fumble stays a fumble.",
};

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies("Trap Card")) {
    const upd = {};
    const rc = it.system?.props?.reaction_config_table ?? {};
    for (const [k, r] of Object.entries(rc)) {
      if (!r || r.$deleted === true || String(r.reaction_effect_ref ?? "") !== "ac_trap") continue;
      if (String(r.reaction_passive_mode ?? "").trim().toLowerCase() === "force") upd[`system.props.reaction_config_table.${k}.reaction_passive_mode`] = "ask";
    }
    if (Object.keys(upd).length) { try { await it.update(upd); out.push(`~ ${where(it)}: Trap Card row force → ask`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); } }
  }
  for (const [n, note] of Object.entries(NOTES)) for (const it of copies(n)) {
    if (String(it.system?.props?.implementation_note ?? "") === note) continue;
    try { await it.update({ "system.props.implementation_note": note }); out.push(`~ ${where(it)}: note`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change line(s)` };
}
