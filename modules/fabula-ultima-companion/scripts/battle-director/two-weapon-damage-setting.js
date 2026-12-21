// Two-weapon damage % — the world setting behind weighted-rules.applyTwoWeaponDamagePct.
//
// House rule (2026-12-21): each attack of a two-weapon action (two-weapon fighting,
// Double Arrow, Triple Slash, Spider's Web) deals this % of its damage. Shipped at 100
// (no change) so the rule is in place and can be tuned later (75 was the proposal)
// from Configure Settings, with no code change.
//
// Read on every damage fold, so a change applies to the next attack. Outside Foundry
// (unit tests, offline sims) the reader returns the default.

import { warn } from "./logger.js";
import { TWO_WEAPON_DAMAGE_PCT_DEFAULT, normalizeTwoWeaponDamagePct } from "./weighted-rules.js";

const MODULE_ID = "fabula-ultima-companion";
export const TWO_WEAPON_DAMAGE_SETTING = "twoWeaponDamagePct";

export function registerTwoWeaponDamageSetting() {
  game.settings.register(MODULE_ID, TWO_WEAPON_DAMAGE_SETTING, {
    name: "Battle: two-weapon damage %",
    hint: "Each attack of a two-weapon action (two-weapon fighting, Double Arrow, Triple Slash, Spider's Web) deals this % of its damage. Combo weapons are not affected. 100 = no change.",
    scope: "world",
    config: true,
    type: Number,
    range: { min: 25, max: 100, step: 5 },
    default: TWO_WEAPON_DAMAGE_PCT_DEFAULT,
  });
}

export function getTwoWeaponDamagePct() {
  try {
    const v = globalThis.game?.settings?.get?.(MODULE_ID, TWO_WEAPON_DAMAGE_SETTING);
    return normalizeTwoWeaponDamagePct(v ?? TWO_WEAPON_DAMAGE_PCT_DEFAULT);
  } catch (e) {
    // Not registered (offline tool) — the rule stays off.
    return TWO_WEAPON_DAMAGE_PCT_DEFAULT;
  }
}

export function tryRegisterTwoWeaponDamageSetting() {
  try { registerTwoWeaponDamageSetting(); } catch (e) { warn("registerTwoWeaponDamageSetting threw", e); }
}
