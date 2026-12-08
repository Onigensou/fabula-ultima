/**
 * Migration: 2026-12-07-armor-defense-effects
 * ---------------------------------------------------------------------------
 * Four armor/shield items were created without the effects that turn their DEF / M.DEF props into
 * defense, so their printed bonuses never applied:
 *   Gevurah Robe (SageDstGevurah01, M.DEF +2) and Glimmerwing Robe (FeyWndRobe000001, DEF +1 / M.DEF +1)
 *     — both cloned by Claude without the donor's "Armor DEF" / "Armor MDEF" effects;
 *   Verdant Force (AA4Q5zF1fnkriTFk, DEF +2 / M.DEF +1) — no effects at all, older;
 *   Shield of Rejuvenation (sHMfimeSyKQcj8bM, DEF +1) — missing the shields' "DEF UP" / "MDEF UP".
 * Copies the standard effects (armor: Magus Robe P8L1KkGNgdqvydZT; shield: Moonsilver Shield
 * 2J3hqlnUcKxTIxJn) onto the world item and every actor-owned copy of the same name that lacks them.
 * Idempotent: an item that already has the effect names is skipped.
 */

export const key = "2026-12-07-armor-defense-effects";
export const description = "Gevurah Robe, Glimmerwing Robe, Verdant Force, Shield of Rejuvenation: add the missing DEF / M.DEF effects (world + owned copies).";

const FIX = [
  { id: "SageDstGevurah01", name: "Gevurah Robe", donor: "P8L1KkGNgdqvydZT", names: ["Armor DEF", "Armor MDEF"] },
  { id: "FeyWndRobe000001", name: "Glimmerwing Robe", donor: "P8L1KkGNgdqvydZT", names: ["Armor DEF", "Armor MDEF"] },
  { id: "AA4Q5zF1fnkriTFk", name: "Verdant Force", donor: "P8L1KkGNgdqvydZT", names: ["Armor DEF", "Armor MDEF"] },
  { id: "sHMfimeSyKQcj8bM", name: "Shield of Rejuvenation", donor: "2J3hqlnUcKxTIxJn", names: ["DEF UP", "MDEF UP"] },
];

function missingEffects(item, donor, names) {
  const have = new Set((item.effects?.contents ?? Array.from(item.effects ?? [])).map((e) => e.name));
  const out = [];
  for (const n of names) {
    if (have.has(n)) continue;
    const e = donor.effects?.find((x) => x.name === n);
    if (!e) continue;
    const d = e.toObject(); delete d._id; delete d._stats; d.origin = null;
    out.push(d);
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const f of FIX) {
    const donor = game.items.get(f.donor);
    if (!donor) { out.push(`! donor ${f.donor} missing`); continue; }
    const targets = [];
    const w = game.items.get(f.id);
    if (w) targets.push(w);
    for (const a of game.actors) for (const it of a.items) if (it.name === f.name && it.type === w?.type) targets.push(it);
    for (const it of targets) {
      const add = missingEffects(it, donor, f.names);
      if (!add.length) continue;
      await it.createEmbeddedDocuments("ActiveEffect", add);
      out.push(`+ ${it.parent ? `${it.parent.name}: ` : ""}${it.name} (${add.map((e) => e.name).join(", ")})`);
    }
  }
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") || "nothing to fix" };
}
