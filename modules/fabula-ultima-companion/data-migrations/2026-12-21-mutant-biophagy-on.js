/**
 * Migration: 2026-12-21-mutant-biophagy-on  (Mutant: Biophagy heals without asking)
 * ---------------------------------------------------------------------------
 * User 2026-12-21 (Mutant UX demo): Biophagy costs nothing, so its "recover HP?" prompt after every damaging hit in
 * Crisis was a click with no decision. Its passive mode default goes from Ask to On (it still fires only after the
 * attack or offensive spell made an enemy lose HP). A player who wants to stay in Crisis sets it back in Passives.
 * Every copy (world items, class sheets, actors, unlinked tokens) whose creature_deals_damage row is still on "ask".
 * Updates only, idempotent.
 */
export const key = "2026-12-21-mutant-biophagy-on";
export const description = "Mutant: Biophagy's passive mode defaults to On (heals after a damaging hit in Crisis without a prompt).";

const NAME = "Biophagy";
function copies() {
  const out = [...game.items].filter((i) => i.name === NAME);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === NAME));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies()) {
    const rc = it.system?.props?.reaction_config_table ?? {};
    const upd = {};
    for (const [k, r] of Object.entries(rc)) {
      if (!r || typeof r !== "object" || r.$deleted === true) continue;
      if (String(r.reaction_trigger ?? "") !== "creature_deals_damage") continue;
      if (String(r.reaction_passive_mode ?? "").trim().toLowerCase() === "ask") upd[`system.props.reaction_config_table.${k}.reaction_passive_mode`] = "on";
    }
    if (!Object.keys(upd).length) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: Ask → On`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
