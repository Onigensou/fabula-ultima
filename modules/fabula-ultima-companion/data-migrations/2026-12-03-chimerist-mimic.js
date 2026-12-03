/**
 * Migration: 2026-12-03-chimerist-mimic
 * ---------------------------------------------------------------------------
 * Chimerist Wave 1 (plan approved 2026-12-03, "approved, go ahead"). Seed-only: anything already there is left alone.
 *  - Spell Mimic: two choice markers, "Spell Mimic: INS + WLP" / "Spell Mimic: MIG + WLP" (levelup-choices.js
 *    "spellmimic", picked ONCE when the skill is first taken). The picked one is the learned spells' Check
 *    (mimic-grimoire.js attrPairOf); none picked reads as INS + WLP.
 *  - Chimeric Mastery: max_level 2 (the book: "may be acquired up to twice"; REPEATABLE_HEROICS), and four choice
 *    markers "Chimeric Mastery: Construct / Demon / Elemental / Undead" (two per take).
 *  - The Learnable flag (Rule 2) on the monster actions that must never be learned (boss gimmicks, story mechanics):
 *    mode "not". Volt Stinger (Mana Ray, a Skill) opted in: mode "learnable".
 * Every copy (world, class sheets, actors, unlinked tokens), by name. Markers start disabled; nothing is deleted.
 */
export const key = "2026-12-03-chimerist-mimic";
export const description = "Chimerist: Spell Mimic attribute-pair markers, Chimeric Mastery taken twice with Species markers, Learnable flags on boss spells and Volt Stinger.";

const M = "fabula-ultima-companion";

function copies(name, { owners = null } = {}) {
  const out = owners ? [] : [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  const ok = (a) => !owners || owners.includes(String(a?.name ?? "").replace(/^\W+/u, "").trim());
  for (const a of game.actors) if (ok(a)) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && ok(t.actor)) out.push(...t.actor.items.filter((i) => i.name === name));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

const marker = (name, flag) => ({ name, changes: [{ key: `flags.${M}.${flag}`, mode: 5, value: "1", priority: 20 }], transfer: true, disabled: true });
const SKILLS = {
  "Spell Mimic": {
    aes: [marker("Spell Mimic: INS + WLP", "spell_mimic_ins_wlp"), marker("Spell Mimic: MIG + WLP", "spell_mimic_mig_wlp")],
  },
  "Chimeric Mastery": {
    minMaxLevel: 2,
    aes: ["Construct", "Demon", "Elemental", "Undead"].map((s) => marker(`Chimeric Mastery: ${s}`, `chimeric_mastery_${s.toLowerCase()}`)),
  },
};

// [action, owner actor name (without the ⭐️ prefix), mode]
export const FLAGS = [
  ["Lance of Ruin", "Hilde-Fafnir", "not"],
  ["Funeral Pyre", "Pyrefly", "not"],
  ["Shatter", "O'lmek", "not"],
  ["Soul Sever", "Nox Executioner", "not"],
  ["Storm Calm", "Fafnir", "not"],
  ["Ruinous Breath", "Fafnir", "not"],
  ["Searing Brand", "Fafnir", "not"],
  ["Warning Shriek", "Soul Fragment", "not"],
  ["Stolen Hour", "Soul Fragment", "not"],
  ["Mocking Provoke", "Soul Fragment", "not"],
  ["Soul Siphon", "Soul Fragment", "not"],
  ["Spirit Leech", "Soul Fragment", "not"],
  ["Volt Stinger", "Mana Ray", "learnable"],
];

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SKILLS)) {
    const list = copies(name);
    if (!list.length) { out.push(`? ${name}: not in the world`); continue; }
    for (const it of list) {
      try {
        let n = 0;
        if (s.minMaxLevel && (Number(it.system?.props?.max_level) || 1) < s.minMaxLevel) {
          await it.update({ "system.props.max_level": s.minMaxLevel }); n++;
        }
        const create = s.aes.filter((ae) => !it.effects.some((e) => e.name === ae.name))
          .map((ae) => ({ ...ae, img: it.img ?? null, flags: {} }));
        if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
        if (n) out.push(`+ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const [action, owner, mode] of FLAGS) {
    const list = copies(action, { owners: [owner] });
    if (!list.length) { out.push(`? ${action} (${owner}): not found`); continue; }
    for (const it of list) {
      if (it.flags?.[M]?.mimic?.mode) continue;   // already flagged: the GM's call stands
      try { await it.update({ [`flags.${M}.mimic`]: { mode } }); out.push(`+ ${where(it)}: Learnable ${mode}`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return { applied: !out.some((l) => l.startsWith("!")), summary: `${out.length} line(s)`, lines: out };
}
