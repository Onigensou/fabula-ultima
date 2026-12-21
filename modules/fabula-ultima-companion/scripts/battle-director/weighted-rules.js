// Weighted — the equipment keyword (journal ljKBtlzPVvhhmdHW):
//   "You can only perform one attack per turn with this weapon. You cannot
//    perform attacks without HR with this weapon."
//
// Pure rules, no Foundry globals, so the picker (player client), the GM's TARGET
// gate and the NPC autopilot all read the SAME answer off plain snapshot data.
//
// How a weapon is Weighted:
//   - `weighted` in its own `action_keywords` prop (comma/newline list, any case)
//     — carried on the weapon snapshot as `actionKeywords` (PC main/off,
//     Versatile, and the NPC pseudo-weapon all set it), or
//   - `weighted: true` stamped on the weapon snapshot by resolveAttackerWeapon
//     when the wielder carries a `grant_weapon_keywords: weighted` AE change
//     (Titanic Shield: "Your equipped weapon gain Weighted").
//
// "One attack per turn" counts per TURN (the stamp is round + acting combatant,
// see DirectorCombat.addWeightedAttack): an attack on your own turn and a
// Counterattack on an enemy's turn are each their own turn. A Chain strike
// (free_action chain:true) is a continuation of the SAME attack, not a new one,
// so it is exempt from both clauses — the same reading free-actions.js gives it
// for preventFreeAttack.

export const WEIGHTED_KEYWORD = "weighted";
export const WEIGHTED_REASON_ONCE = "Weighted: one attack per turn";
export const WEIGHTED_REASON_HR = "Weighted: needs High Roll";

/** Does a keyword list (string "a, b\nc" or array) contain `weighted`? */
export function keywordListHasWeighted(raw) {
  if (!raw) return false;
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,\n]+/);
  return list.some((k) => String(k ?? "").trim().toLowerCase() === WEIGHTED_KEYWORD);
}

/** Is this weapon snapshot (or pseudo-weapon) Weighted? */
export function isWeightedWeapon(w) {
  if (!w || typeof w !== "object") return false;
  return w.weighted === true || keywordListHasWeighted(w.actionKeywords);
}

/** Stable per-weapon identity for the per-turn tally (uuid, else name). */
export function weaponKey(w) {
  const k = String(w?.uuid ?? w?.npcAttackItemUuid ?? "").trim() || String(w?.name ?? "").trim();
  return k || null;
}

/** Per-creature tally key: the token (two unlinked Bandits share an actor id). */
export function weightedActorKey(snapLike) {
  return String(snapLike?.tokenUuid ?? snapLike?.actorId ?? "").trim() || null;
}

// ── Spider's Web (High Fantasy Atlas, Weaponmaster Heroic) ───────────────────
// "When you perform the Attack action with a melee weapon that belongs to the flail
//  Category, if you have no other weapon equipped, you may perform two separate attacks
//  instead of one ... both attacks follow the rules for two-weapon fighting."
// Mode "two-weapon-flail": the lone flail swings TWICE, each pass its own Accuracy Check
// and target pick. The "two-weapon" prefix gives HR 0, no multi and no Chain on top
// (action-profile.modeForcesHrZero, state-handlers TARGET/COMPUTE), so a quick (Chain /
// multi-strike) flail still makes exactly two attacks in this mode.
export const FLAIL_TWIN_MODE = "two-weapon-flail";
export const FLAIL_TWIN_PASSES = 2;

/** Is this weapon snapshot a MELEE weapon of the flail Category? `extraCats` = the
 *  categories it also counts as for its wielder (weapon-alias.js aliasCategories). */
export function isMeleeFlail(w, extraCats = []) {
  if (!w || typeof w !== "object" || w.unarmed === true) return false;
  if (String(w.range ?? "").trim().toLowerCase() !== "melee") return false;
  const cats = [w.weaponType, ...(Array.isArray(extraCats) ? extraCats : [])]
    .map((c) => String(c ?? "").trim().toLowerCase());
  return cats.includes("flail");
}

/**
 * The flail Spider's Web swings, or null when the mode is not legal. Judged on the HELD
 * weapons before any empty hand is filled with an unarmed strike: exactly one real weapon
 * across both hands and the armor slot (a shield resolves to no weapon, so it is fine; a
 * two-handed flail filling both slots is the same item, so it counts once), and that
 * weapon is a melee flail. `isFlail(w)` overrides the Category test (aliases).
 */
export function flailTwinWeapon({ mainWeapon = null, offWeapon = null, thirdWeapon = null, isFlail = null } = {}) {
  const same = (a, b) => !!a && !!b && (a === b || (!!a.uuid && a.uuid === b.uuid));
  const held = [mainWeapon, offWeapon, thirdWeapon].filter((w) => w && w.unarmed !== true);
  const distinct = held.filter((w, i) => held.findIndex((x) => same(x, w)) === i);
  if (distinct.length !== 1) return null;
  const w = distinct[0];
  const ok = typeof isFlail === "function" ? !!isFlail(w) : isMeleeFlail(w);
  return ok ? w : null;
}

/**
 * The weapons an attack mode swings, in pass order — mirrors the TARGET
 * handler's weaponsUsed mapping (state-handlers) so the picker and the gate
 * judge the same list.
 */
export function weaponsForMode(mode, { mainWeapon = null, offWeapon = null, thirdWeapon = null, flailWeapon = null, multiAttack = null, virtualAttacks = [] } = {}) {
  const m = String(mode ?? "main");
  if (m.startsWith("virtual:")) {
    const i = Number(m.slice("virtual:".length)) | 0;
    // POSITIONAL into the list handed in — the picker's value indexes the array
    // it was given (compose-action translates to the canonical index only after
    // the pick), and the GM indexes the unfiltered snapshot list the same way.
    const va = (Array.isArray(virtualAttacks) ? virtualAttacks : [])[i] ?? null;
    return va ? [va] : [];
  }
  if (m === "two-weapon-multi") {
    const n = Math.max(2, Math.floor(Number(multiAttack?.count) || 2));
    return mainWeapon ? Array.from({ length: n }, () => mainWeapon) : [];
  }
  if (m === "two-weapon") return [mainWeapon, offWeapon].filter(Boolean);
  // Triple Slash: one swing with each hand, then the armor-slot weapon.
  if (m === "two-weapon-triple") return [mainWeapon, offWeapon, thirdWeapon].filter(Boolean);
  // Spider's Web: the lone flail, exactly two passes (never more, whatever multi it has).
  if (m === FLAIL_TWIN_MODE) return flailWeapon ? Array.from({ length: FLAIL_TWIN_PASSES }, () => flailWeapon) : [];
  if (m === "two-weapon-off-first") return [offWeapon, mainWeapon].filter(Boolean);
  if (m === "off") return offWeapon ? [offWeapon] : [];
  if (m === "npc") return mainWeapon ? [mainWeapon] : [];
  return mainWeapon ? [mainWeapon] : [];
}

/** Does this attack mode drop High Roll? Mirrors action-profile.modeForcesHrZero. */
export function modeDropsHighRoll(mode, multiAttack = null) {
  const m = String(mode ?? "");
  if (!m.startsWith("two-weapon")) return false;
  return !(m === "two-weapon-multi" && !!multiAttack?.keepHr);
}

/**
 * Two-weapon damage % (house rule, 2026-12-21). Each attack of a two-weapon action deals this
 * share of its damage: classic two-weapon fighting, Double Arrow's lone bow, Triple Slash and
 * Spider's Web ("two-weapon", "two-weapon-off-first", "two-weapon-triple", "two-weapon-flail").
 * Combo / multi-attack WEAPONS ("two-weapon-multi": The Wasp, Whirling Axe, Thunder Vulcan) are
 * left out: their damage is priced on the weapon itself.
 * Why: two-weapon attacks drop HR but every flat bonus lands on each hit, so they pull ahead as
 * flat bonuses grow over a campaign (balance read 2026-12-21, Double Arrow).
 * The % comes from the world setting (two-weapon-damage-setting.js); 100 = no change.
 */
export const TWO_WEAPON_DAMAGE_PCT_DEFAULT = 100;

/** Does this attack mode take the two-weapon damage %? */
export function modeTakesTwoWeaponDamagePct(mode) {
  const m = String(mode ?? "");
  return m.startsWith("two-weapon") && m !== "two-weapon-multi";
}

/** A usable % (0-200), else the default (100). */
export function normalizeTwoWeaponDamagePct(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return TWO_WEAPON_DAMAGE_PCT_DEFAULT;
  return Math.min(200, Math.max(0, n));
}

/** One hit's damage after the two-weapon %, rounded up like weapon efficiency. */
export function applyTwoWeaponDamagePct(damage, mode, pct) {
  const d = Number(damage) || 0;
  const p = normalizeTwoWeaponDamagePct(pct);
  if (p === 100 || d <= 0 || !modeTakesTwoWeaponDamagePct(mode)) return d;
  return Math.ceil(d * (p / 100));
}

/**
 * The targeting text ONE pass of a weapon attack uses. Two-weapon rules: "each attack loses the
 * multi property and cannot gain it", so every pass of a "two-weapon*" mode aims at one target of
 * the weapon's own side ("All Enemy" too, as compose-action does for the first pass); a random
 * weapon stays random. Any other mode keeps the authored text.
 */
export function attackPassTargetText(mode, weapon) {
  if (weapon?.hasRoulette) return "One Random Creature";   // older weapons, before skill_target
  const text = String(weapon?.skillTarget ?? "").trim() || "One Enemy";
  if (!String(mode ?? "").startsWith("two-weapon")) return text;
  const side = /creature/i.test(text) ? "Creature" : /enem/i.test(text) ? "Enemy" : /\ball(?:y|ies)\b/i.test(text) ? "Ally" : "Enemy";
  return /\brandom\b/i.test(text) ? `One Random ${side}` : `One ${side}`;
}

/**
 * Why the given swing list is illegal under Weighted, or null when it's fine.
 *   weapons  — the weapons this attack swings (one entry per pass)
 *   dropsHr  — the attack mode forces HR = 0 (two-weapon, non-keepHr multi)
 *   grant    — the pending free-action grant, if any (hrAsZero, chain)
 *   usedKeys — weaponKey()s of Weighted weapons already swung this turn
 */
export function weightedBlockReason({ weapons = [], dropsHr = false, grant = null, usedKeys = [] } = {}) {
  if (grant?.chain === true) return null;
  const used = new Set(Array.isArray(usedKeys) ? usedKeys : []);
  const seen = new Set();
  for (const w of weapons) {
    if (!isWeightedWeapon(w)) continue;
    if (dropsHr || grant?.hrAsZero === true) return WEIGHTED_REASON_HR;
    const k = weaponKey(w);
    if (k && (used.has(k) || seen.has(k))) return WEIGHTED_REASON_ONCE;
    if (k) seen.add(k);
  }
  return null;
}

/** weightedBlockReason for one weapon-mode-picker value. */
export function weightedModeBlock(mode, { mainWeapon = null, offWeapon = null, thirdWeapon = null, flailWeapon = null, multiAttack = null, virtualAttacks = [], grant = null, usedKeys = [] } = {}) {
  return weightedBlockReason({
    weapons: weaponsForMode(mode, { mainWeapon, offWeapon, thirdWeapon, flailWeapon, multiAttack, virtualAttacks }),
    dropsHr: modeDropsHighRoll(mode, multiAttack),
    grant, usedKeys,
  });
}

/**
 * When EVERY single-attack option (main / off / virtual) is Weighted-blocked,
 * the whole Attack command is unavailable — return the reason for the menu
 * blade's stamp. Multi-strike modes never rescue an otherwise blocked actor
 * (they swing the same weapons and drop HR), so only single swings count.
 * Returns null when at least one option remains, or the actor has no weapons.
 */
export function weightedAttackCommandBlock({ mainWeapon = null, offWeapon = null, virtualAttacks = [], grant = null, usedKeys = [] } = {}) {
  const opts = [];
  if (mainWeapon) opts.push("main");
  if (offWeapon && offWeapon !== mainWeapon) opts.push("off");
  (Array.isArray(virtualAttacks) ? virtualAttacks : []).forEach((_, i) => opts.push(`virtual:${i}`));
  if (!opts.length) return null;
  let reason = null;
  for (const mode of opts) {
    const r = weightedModeBlock(mode, { mainWeapon, offWeapon, virtualAttacks, grant, usedKeys });
    if (!r) return null;
    reason ??= r;
  }
  return reason;
}
