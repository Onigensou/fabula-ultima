// ae-cleanse-rules.js — would a TAG sweep (remove_ae / remove_tagged_ae with filter_tag) take this effect?
//
// One rule, two readers: selectAEsOnActor (skill-effects.js) uses it to pick what a cleanse removes, and
// the formula vars CLEANSABLE_DEBUFF_COUNT / ANY_ALLY_HAS_CLEANSABLE_DEBUFF (skill-formulas.js) use it to
// ask "is there anything a debuff cleanse could take" BEFORE one is spent. The plain debuff counters
// (STATUS_COUNT, ANY_ALLY_HAS_DEBUFF) also count effects no tag sweep can remove (Virus is
// `uncleansable`; clocks are persistent counters), so a cleanse gated on them can fire and remove
// nothing: the Fairy's Purifying Glow did that every turn on King Gorger's Virus.
// Pure: no Foundry imports.

const NS = "fabula-ultima-companion";

const ownTags = (eff) => (Array.isArray(eff?.system?.tags) ? eff.system.tags : [])
  .map((t) => String(t).trim().toLowerCase()).filter(Boolean);

/**
 * Would a sweep for `tags` (lower-case list; [] with all=true for "*") take `eff`?
 * Mirrors selectAEsOnActor's tag path exactly: persistent counters only with includePersistent,
 * `uncleansable` never, then an own system.tags match, else the status's chargeKey.
 */
export function tagSweepTakes(eff, tags, { all = false, includePersistent = false } = {}) {
  const f = eff?.flags?.[NS] ?? {};
  const isCounter = String(f.lifetimeMode ?? "").trim().toLowerCase() === "persistent_counter";
  if (isCounter && !includePersistent) return false;
  if (f.uncleansable === true) return false;
  if (all) return true;
  if (!tags?.length) return false;
  const own = ownTags(eff);
  if (tags.some((t) => own.includes(t))) return true;
  const chargeKey = String(f.chargeKey ?? "").trim().toLowerCase();
  return !!chargeKey && tags.includes(chargeKey);
}

/** Active debuffs on `actor` that a plain debuff cleanse (filter_tag "debuff") can remove. */
export function cleansableDebuffCount(actor) {
  let n = 0;
  for (const eff of actor?.effects ?? []) {
    if (eff?.disabled || eff?.isSuppressed) continue;
    if (tagSweepTakes(eff, ["debuff"])) n++;
  }
  return n;
}

/**
 * Good effects on `actor` a dispel (remove_ae filter_tag "dispellable") would take: Mercy, Barrier, the Shrouds,
 * Acceleration, Elemental Weapon… Debuffs that happen to be dispellable (Mockery) are left out: removing those helps
 * the target, so they are no reason to dispel. Backs ENEMY_DISPELLABLE_BUFF_COUNT (Fafnir's Spellbreaker, 12-07).
 */
export function dispellableBuffCount(actor) {
  let n = 0;
  for (const eff of actor?.effects ?? []) {
    if (eff?.disabled || eff?.isSuppressed) continue;
    if (ownTags(eff).includes("debuff")) continue;
    if (tagSweepTakes(eff, ["dispellable"])) n++;
  }
  return n;
}
