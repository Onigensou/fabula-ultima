// [ONI] Action weapon category — a weapon family LABEL on a weaponless action (2026-12-03).
// ---------------------------------------------------------------------------
// An NPC action that is not a weapon swing (a Skill, or a monster "Attack" item)
// can declare the weapon family it counts as, for flavour and for every rule that
// reads a family: Kalina's dives count as Spear, Crysta's blade moves as Dagger.
//
// Stored on the action item as `action_weapon_category` (the _Skill Template's
// "Weapon category" dropdown; blank = weaponless, the default for every action).
// A distinct key on purpose: `weapon_type` / `category` are read by many weapon
// and gear paths, and this label must reach only the places that opt in.
//
// What it feeds: the target's weapon efficiency (<family>_ef), the attacker's
// weapon-family damage bonuses, the card's weapon bullet, the battle log, the
// trigger payloads (weaponType) and USED_WEAPON_CATEGORY_IS_<X>.
// What it must NOT feed: the default animation. A tagged Attack keeps the clip it
// had before the tag (director-animation reads `animWeaponType`).
// Pure: no Foundry globals.

export const ACTION_WEAPON_CATEGORY_PROP = "action_weapon_category";

export const ACTION_WEAPON_CATEGORIES = Object.freeze([
  "arcane", "bow", "brawling", "dagger", "firearm", "flail", "heavy", "spear", "sword", "thrown",
]);

// The declared family of an action item (or its props), lower case; null when
// blank, "none" or not a known family.
export function actionWeaponCategoryOf(itemOrProps) {
  const p = itemOrProps?.system?.props ?? itemOrProps ?? {};
  const v = String(p?.[ACTION_WEAPON_CATEGORY_PROP] ?? "").trim().toLowerCase();
  return ACTION_WEAPON_CATEGORIES.includes(v) ? v : null;
}

// The weapon family of a built action result, for payloads and log rows. A weapon
// action reads its weapon exactly as before (the NPC pseudo-weapon already folds
// the tag into weaponType); a skill falls back to its declared family.
export function arWeaponType(ar) {
  if (ar?.weapon) return ar.weapon.weaponType ?? null;
  return ar?.actionWeaponCategory ?? null;
}
