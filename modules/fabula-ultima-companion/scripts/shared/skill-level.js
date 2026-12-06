// shared/skill-level.js — the ONE skill-level reader for ES code (2026-12-06).
//
// The rule lives in the AE gate (syntax-extender/syntaxExtender-conditionalChangeGate.js,
// "ONE skill-level rule" / skillLevelParts): SL = the character's learned level + what
// every worn item adds; an item's amount is its "+N" (skill_level_bonus_<slug>); a gear's
// stored skill copy is a level-0 vehicle (12-06 Part 3). The gate is a classic script that also
// computes passive effects and feeds the party menu, so every reader agrees by asking it.
//
// Outside Foundry (unit tests) the gate is absent and this falls back to the pre-12-06
// read: the item's own stored level + the actor's skill_level_bonus flags.
const NS = "fabula-ultima-companion";

export function skillSlug(name) {
  return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function storedOrNull(item) {
  const raw = item?.system?.props?.level;
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// The "+N" flags Foundry applied to the actor (per skill + _all).
export function flagSkillLevelBonus(actor, item) {
  const fns = actor?.flags?.[NS];
  if (!fns) return 0;
  const slug = item ? skillSlug(item.name) : "";
  return (slug ? Number(fns[`skill_level_bonus_${slug}`]) || 0 : 0) + (Number(fns.skill_level_bonus_all) || 0);
}

/**
 * { base, bonus, sources, gear } — see the gate's skillLevelParts. base is the learned
 * level (null = blank stored level); gear = the item is a gear's stored copy.
 */
export function skillLevelParts(actor, item) {
  const api = globalThis.FUCompanion?.api?.activeEffectConditionalGate;
  if (actor && item && typeof api?.skillLevelParts === "function") {
    try { return api.skillLevelParts(actor, item); } catch (_) { /* fall back below */ }
  }
  return { base: storedOrNull(item), bonus: flagSkillLevelBonus(actor, item), sources: null, gear: false };
}

/**
 * The effective level as one number. Readers keep their old defaults:
 *   blankAs     — base when the stored level is blank
 *   zeroAsBlank — a stored 0 reads as blank too (the old `Number(level) || 1` SL read);
 *                 never applied to a gear copy, whose 0 base is real
 *   floor       — minimum result
 */
export function skillLevelOf(actor, item, { blankAs = 0, zeroAsBlank = false, floor = 0 } = {}) {
  const { base, bonus, gear } = skillLevelParts(actor, item);
  const b = base === null || (zeroAsBlank && !gear && base === 0) ? blankAs : base;
  return Math.max(floor, b + (Number(bonus) || 0));
}

/** Is this the copy of the skill menus / the reaction deck should offer? (one copy per skill) */
export function isActiveSkillCopy(actor, item) {
  const api = globalThis.FUCompanion?.api?.activeEffectConditionalGate;
  if (actor && item && typeof api?.isActiveSkillCopy === "function") {
    try { return api.isActiveSkillCopy(actor, item); } catch (_) { /* fall through */ }
  }
  return true;
}
