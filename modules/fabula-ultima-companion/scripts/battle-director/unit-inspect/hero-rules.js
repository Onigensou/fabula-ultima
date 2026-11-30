// Player Study card — the small pure rules behind hero-model.js (tested in node).

const str = (v) => String(v ?? "").trim();

/** "Fortress (Passive)" / "Icarus Wing (gear skill)" → the name a player knows it by. */
export const cleanName = (n) => str(n).replace(/\s*\((passive|gear skill|variant)\)\s*$/i, "");

/** A dash, "none" or blank is the templates' "nothing here". */
export const filled = (v) => { const s = str(v); return /^(-|–|—|none)?$/i.test(s) ? "" : s; };

export const titleCase = (s) => str(s).toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

/** Sheet class rows → [{ name, level }], highest first; deleted / refunded rows out. */
export function classRows(classList) {
  return Object.values(classList ?? {})
    .filter((r) => r && !r.$deleted && str(r.class_name) && Number(r.level) > 0)
    .map((r) => ({ name: str(r.class_name), level: Number(r.level) }))
    .sort((a, b) => b.level - a.level);
}

/** A "3/10" counter as numbers, else null. */
export function fraction(text) {
  const m = /(-?\d+)\s*\/\s*(\d+)/.exec(str(text));
  return m && Number(m[2]) > 0 ? { v: Number(m[1]), m: Number(m[2]) } : null;
}

/**
 * Which section an owned skill shows under, or null when the card leaves it out:
 * carried-item recipes, the Zero Power / Trigger (they have their own box) and
 * anything that is neither a spell, an active nor a passive.
 */
export function actionKind({ bucket, sourceKind }) {
  if (sourceKind === "item" || sourceKind === "zero") return null;
  return { spell: "Spell", active: "Skill", passive: "Passive" }[bucket] ?? null;
}

/**
 * An always-on row granted by something worn or known, as opposed to one put on
 * the unit. `hosted` = every source effect lives on an item of the unit.
 * Ring of Magma's Vulnerability is gear, not a debuff someone inflicted.
 */
export const isAlwaysOn = ({ temporary, hosted }) => !temporary && !!hosted;

/** Where a passive row comes from: "gear" | "skill" | "other". */
export function passiveSource(kinds) {
  const list = [...new Set((kinds ?? []).map((k) => (k === "item" ? "gear" : k)))];
  return list.length === 1 && (list[0] === "gear" || list[0] === "skill") ? list[0] : "other";
}
