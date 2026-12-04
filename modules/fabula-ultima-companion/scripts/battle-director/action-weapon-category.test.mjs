// ============================================================================
// Action weapon category: a weapon family label on a weaponless NPC action.
//
//     node scripts/battle-director/action-weapon-category.test.mjs
//
// Pins the user's rules (2026-12-03): a blank action stays weaponless, a tagged
// one reads as its family everywhere a family is read, and a tagged monster
// Attack keeps the exact animation category it had before the tag.
// ============================================================================
import assert from "node:assert/strict";
import { ACTION_WEAPON_CATEGORIES, actionWeaponCategoryOf, arWeaponType } from "./action-weapon-category.js";
import { buildPseudoWeaponFromNpcAttack } from "./actor-shape.js";
import { normalizeCategory } from "./action-anim-rules.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };
const item = (props) => ({ name: "Test", uuid: "Actor.a.Item.b", img: null, system: { props } });

t("blank, none and unknown values stay weaponless", () => {
  assert.equal(actionWeaponCategoryOf(item({})), null);
  assert.equal(actionWeaponCategoryOf(item({ action_weapon_category: "" })), null);
  assert.equal(actionWeaponCategoryOf(item({ action_weapon_category: "none" })), null);
  assert.equal(actionWeaponCategoryOf(item({ action_weapon_category: "laser" })), null);
  assert.equal(actionWeaponCategoryOf(null), null);
});

t("a declared family reads lower case, from an item or its props", () => {
  assert.equal(actionWeaponCategoryOf(item({ action_weapon_category: "Spear" })), "spear");
  assert.equal(actionWeaponCategoryOf({ action_weapon_category: " dagger " }), "dagger");
  for (const c of ACTION_WEAPON_CATEGORIES) assert.equal(actionWeaponCategoryOf({ action_weapon_category: c }), c);
});

t("arWeaponType: a weapon action reads its weapon exactly as before", () => {
  assert.equal(arWeaponType({ weapon: { weaponType: "Sword" }, actionWeaponCategory: "spear" }), "Sword");
  assert.equal(arWeaponType({ weapon: { weaponType: "" } }), "");
  assert.equal(arWeaponType({ weapon: {} }), null);
});

t("arWeaponType: a skill falls back to its declared family, else null", () => {
  assert.equal(arWeaponType({ actionWeaponCategory: "spear" }), "spear");
  assert.equal(arWeaponType({ kind: "Skill" }), null);
  assert.equal(arWeaponType(null), null);
});

const attack = { rolled_atr1: "DEX", rolled_atr2: "INS", damage_bonus: 14, type_damage: "Physical", skill_range: "Melee" };

t("untagged monster Attack: unchanged (no family, same anim category)", () => {
  const w = buildPseudoWeaponFromNpcAttack(item(attack));
  assert.equal(w.weaponType, "");
  assert.equal(w.animWeaponType, "");
});

t("tagged monster Attack: family on weaponType, animation category untouched", () => {
  const w = buildPseudoWeaponFromNpcAttack(item({ ...attack, action_weapon_category: "dagger" }));
  assert.equal(w.weaponType, "dagger");
  assert.equal(w.animWeaponType, "");
  // director-animation reads animWeaponType first: the clip family is the same as untagged
  const pick = (x) => normalizeCategory(("animWeaponType" in x ? x.animWeaponType : x.weaponType) || undefined);
  assert.equal(pick(w), pick(buildPseudoWeaponFromNpcAttack(item(attack))));
});

t("a real weapon category on the item still wins over the label", () => {
  const w = buildPseudoWeaponFromNpcAttack(item({ ...attack, category: "Sword", action_weapon_category: "dagger" }));
  assert.equal(w.weaponType, "Sword");
  assert.equal(w.animWeaponType, "Sword");
});

console.log(`action-weapon-category: ${n} passed`);
