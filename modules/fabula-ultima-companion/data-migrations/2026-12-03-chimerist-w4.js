/**
 * Migration: 2026-12-03-chimerist-w4  (Chimerist wave 4: content)
 * ---------------------------------------------------------------------------
 * Wave 4 of the approved Chimerist plan ("proceed, go now", 2026-12-03). Updates and seeds only, idempotent.
 *  - Expanded Party (Tamer Heroic): the book says "may be acquired up to twice" (user 12-03: make it repeatable,
 *    REPEATABLE_HEROICS). Each take picks one Species: three choice markers "Expanded Party: Beast / Construct / Plant"
 *    (levelup-choices.js "expandedparty"). Markers start disabled.
 * Every copy (world item, class sheets, actors, unlinked tokens), by name.
 */
export const key = "2026-12-03-chimerist-w4";
export const description = "Chimerist wave 4: Expanded Party taken twice with Species markers.";

const M = "fabula-ultima-companion";

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const marker = (name, flag) => ({ name, changes: [{ key: `flags.${M}.${flag}`, mode: 5, value: "1", priority: 20 }], transfer: true, disabled: true });

// ── Expanded Party ─────────────────────────────────────────────────────────
async function expandedParty(out) {
  const aes = ["Beast", "Construct", "Plant"].map((s) => marker(`Expanded Party: ${s}`, `expanded_party_${s.toLowerCase()}`));
  const list = copies("Expanded Party");
  if (!list.length) { out.push("? Expanded Party: not in the world"); return; }
  for (const it of list) {
    try {
      let n = 0;
      if ((Number(it.system?.props?.max_level) || 1) < 2) { await it.update({ "system.props.max_level": 2 }); n++; }
      const create = aes.filter((ae) => !it.effects.some((e) => e.name === ae.name)).map((ae) => ({ ...ae, img: it.img ?? null, flags: {} }));
      if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
      if (n) out.push(`+ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await expandedParty(out);
  for (const l of out) log(l);
  return { applied: !out.some((l) => l.startsWith("!")), summary: `${out.length} line(s)`, lines: out };
}
