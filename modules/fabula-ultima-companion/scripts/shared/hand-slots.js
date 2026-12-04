// shared/hand-slots.js — is this weapon two-handed for THIS actor?
//
// `hand_slots` on a weapon is a string ("One-handed" / "Two-handed"); a weapon is two-handed when it contains "two"
// (any capitalisation) and it is not a shield. A skill can let its owner hold some weapon categories in one hand through
// an Active Effect change on the actor (data, no skill names in code), read the same way as weapon_category_alias
// (battle-director/weapon-alias.js): straight from the applied AEs' changes, so CSB never needs to know the key.
//   key   one_hand_categories     value  "arcane"   (a comma / space list of weapon categories; several AEs add up)
// First user: Book and Blade (Spell Fencer) — "You can equip two-handed arcane weapons in one hand."
const KEY = "one_hand_categories";

/** Weapon categories `actor` may hold in one hand even when two-handed (lowercase). */
export function oneHandCategories(actor) {
  const out = new Set();
  let effs = [];
  try { effs = Array.from(actor?.appliedEffects ?? actor?.effects?.contents ?? []); } catch { effs = []; }
  for (const ae of effs) {
    if (!ae || ae.disabled) continue;
    for (const ch of ae.changes ?? []) {
      if (ch?.key !== KEY) continue;
      for (const c of String(ch.value ?? "").toLowerCase().split(/[\s,;]+/)) if (c) out.add(c);
    }
  }
  return [...out];
}

/** True when the item's own data says two-handed (shields never are). */
export function isTwoHandedItem(item) {
  const p = item?.system?.props ?? {};
  if (String(p.item_type ?? "").toLowerCase() === "shield") return false;
  return String(p.hand_slots ?? "").toLowerCase().includes("two");
}

/** Two-handed for this actor: two-handed by data, unless the actor holds its category in one hand. */
export function isTwoHandedFor(actor, item) {
  if (!isTwoHandedItem(item)) return false;
  if (!actor) return true;
  const cat = String(item?.system?.props?.category ?? "").trim().toLowerCase();
  return !(cat && oneHandCategories(actor).includes(cat));
}

// ── Armor slot as a second off-hand (Triple Slash, Weaponmaster) ────────────
// An AE change on the actor lists the weapon categories that may be worn in the ARMOR slot:
//   key   armor_slot_weapon_categories     value  "dagger sword"
// Only while BOTH hands hold a one-handed melee weapon of a listed category, and the armor-slot
// weapon must be one too. One-handed means by DATA (isTwoHandedItem): a skill that holds a
// two-handed weapon in one hand does not make it fit here. Categories may mix (dagger + sword).
const ARMOR_SLOT_KEY = "armor_slot_weapon_categories";

/** Weapon categories `actor` may wear in the armor slot (lowercase; empty = the rule is off). */
export function armorSlotWeaponCategories(actor) {
  const out = new Set();
  let effs = [];
  try { effs = Array.from(actor?.appliedEffects ?? actor?.effects?.contents ?? []); } catch { effs = []; }
  for (const ae of effs) {
    if (!ae || ae.disabled) continue;
    for (const ch of ae.changes ?? []) {
      if (ch?.key !== ARMOR_SLOT_KEY) continue;
      for (const c of String(ch.value ?? "").toLowerCase().split(/[\s,;]+/)) if (c) out.add(c);
    }
  }
  return [...out];
}

/** True when `item` is a one-handed (by data) melee weapon of one of `cats`. */
export function fitsArmorSlotShape(item, cats) {
  const p = item?.system?.props ?? {};
  if (String(p.item_type ?? "").trim().toLowerCase() !== "weapon") return false;
  const cat = String(p.category ?? "").trim().toLowerCase();
  if (!cat || !(cats ?? []).includes(cat)) return false;
  if (isTwoHandedItem(item)) return false;
  return String(p.weapon_range ?? "Melee").trim().toLowerCase() !== "ranged";
}

/**
 * May `actor` wear `item` in the armor slot while holding `main` / `off`? All three must fit the
 * shape (above) and be three different items.
 */
export function canWieldInArmorSlot(actor, item, { main = null, off = null } = {}) {
  const cats = armorSlotWeaponCategories(actor);
  if (!cats.length || !item || !main || !off) return false;
  if (!fitsArmorSlotShape(item, cats) || !fitsArmorSlotShape(main, cats) || !fitsArmorSlotShape(off, cats)) return false;
  const ids = [item.id, main.id, off.id];
  return ids.every((id) => id == null) || new Set(ids).size === 3;
}
