/**
 * Migration: 2026-12-21-see-you-later-cost  (See you later: pay 1 Fabula Point, not 2)
 * ---------------------------------------------------------------------------
 * Found 2026-12-21 (cost lint, bug batch): Zarg's copy of See you later carried "1 Fabula Point" in its cost
 * field AND pays 1 FP in its effect chain (syl_cost, consume_resource fp from self). The action card charges a
 * parsed cost field at CONFIRM and the chain charges again, so Zarg paid 2 FP, and the picker asked for 2 FP
 * before it offered the skill. The Rogue class sheet and Keren's copy already leave the cost field blank (the
 * chain is the one source of truth, skill-authoring canon "Cost rule").
 * Clears the cost field on every copy whose chain pays the FP. Updates only, idempotent.
 */
export const key = "2026-12-21-see-you-later-cost";
export const description = "See you later: the cost field no longer charges a second Fabula Point (the effect chain already pays 1 FP).";

const NAME = "See you later";
function copies() {
  const out = [...game.items].filter((i) => i.name === NAME);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === NAME));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const chainPaysFp = (it) => Object.values(it.system?.props?.effect_table ?? {}).some((r) => r && r.$deleted !== true
  && String(r.effect_kind ?? "") === "consume_resource" && String(r.consume_resource ?? "").trim().toLowerCase() === "fp"
  && ["", "self"].includes(String(r.target_ref ?? "").trim().toLowerCase()));

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies()) {
    const cost = String(it.system?.props?.cost ?? "").trim();
    if (!/fabula|\bfp\b/i.test(cost) || !chainPaysFp(it)) continue;
    try { await it.update({ "system.props.cost": "" }); out.push(`~ ${where(it)}: cost "${cost}" → blank (the chain pays the FP)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
