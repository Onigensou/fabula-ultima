// State-entry snapshot helpers.
// See docs/battle-director-design.md §8 — every state captures an immutable
// snapshot of its inputs at entry so the state body operates on a frozen
// view rather than racing with live document mutations.

import { warn } from "./logger.js";
import { withAdaptedKeyword, withAdaptedKeywordHtml } from "./adapt-keyword.js";
import { aliasCategories } from "./weapon-alias.js";
import { crisisThreshold } from "./crisis-reactor.js";
import { getActorKind, getNpcAttackItems } from "./actor-shape.js";
import { buildSkillResolver, evaluateFormula, isFormulaString, registerBlockedActionReader, isHealReversedActor, isReviveKillTarget } from "./skill-formulas.js";
import { hasIgnoreActionGating, snapshotUltimaBundle } from "./domination.js";
import { classifyActionIntent } from "./skill-intent.js";
import { weightedActorKey, flailTwinWeapon, isMeleeFlail } from "./weighted-rules.js";
import { actedThisRound } from "./take-turn-next-rules.js";
import { tokensGrappledBy, grapplerOf } from "./grappled.js";
import { wornItem, itemAttackBonuses } from "../shared/equipped-gear.js";
import { canWieldInArmorSlot } from "../shared/hand-slots.js";
import { resolveCreatureAttacks } from "../tamer/tamer-attacks.js";
import { talkShieldOf, isAiPerformer } from "../tamer/tamer-talk-guard.js";
import { UNARMED_STRIKE_ID, unarmedStrikeItem, unarmedShape, unarmedAttackRules, followsUnarmed, isEmptyHand, unarmedTargetText } from "../shared/unarmed.js";

const FLAG_NS = "fabula-ultima-companion";

// Element → affinity_N prop key mapping, mirroring legacy AdvanceDamage.js
// line 278. The CSB template stores elemental affinities under numbered keys
// (`affinity_1` etc.) — these are dropdown values: "" / "NE" (neutral),
// "VU" (vulnerable, 2x), "RS" (resistant, 0.5x), "IM" (immune, 0), or
// "AB" (absorbing, heal).
export const AFFINITY_KEY = Object.freeze({
  physical: "affinity_1",
  air:      "affinity_2",
  bolt:     "affinity_3",
  dark:     "affinity_4",
  earth:    "affinity_5",
  fire:     "affinity_6",
  ice:      "affinity_7",
  light:    "affinity_8",
  poison:   "affinity_9",
});

// Read all 9 elemental affinities for an actor in one pass. Returns a frozen
// map keyed by element name. Missing / empty values are normalised to "NE"
// so downstream consumers don't have to defend against undefined.
export function readAffinities(actor) {
  const props = actor?.system?.props ?? actor?.system ?? {};
  const out = {};
  for (const [element, key] of Object.entries(AFFINITY_KEY)) {
    const raw = String(props?.[key] ?? "").trim().toUpperCase();
    out[element] = (raw === "VU" || raw === "RS" || raw === "IM" || raw === "AB") ? raw : "NE";
  }
  return Object.freeze(out);
}

// Read the list of active-effect labels currently on an actor (the snapshot's
// `conditions`).
function readActiveConditions(actor) {
  try {
    const effs = actor?.effects ?? actor?.appliedEffects ?? [];
    const labels = [];
    for (const e of effs) {
      const label = e?.name ?? e?.label ?? null;   // name first: AE#label is a deprecated alias (a compat warning per read)
      if (label) labels.push(String(label));
    }
    return labels;
  } catch (_) { return []; }
}

// Resolve the effective affinity code for an actor against a given element.
// Returns "VU"/"RS"/"IM"/"AB" or "NE". The sheet IS the answer: status
// vulnerability (Wet → Bolt, Oil → Fire, Petrify → Earth, Hypothermia → Ice,
// Turbulence → Air, Zombie → Light) is a VU grant on each status AE, folded with
// gear and passives by the affinity ladder per core p.92 — it used to be forced
// here over everything, even IM / AB (folded in, user 2026-11-26).
export function resolveAffinity(actor, element) {
  const el = String(element ?? "physical").toLowerCase();
  return readAffinities(actor)[el] ?? "NE";
}

// Apply an affinity code to a damage value. Returns the post-affinity
// damage (always non-negative). The caller checks `affinity === "AB"`
// separately to flip the effect direction (heal instead of damage) — the
// `value` returned is always the absolute amount.
//   VU → ceil(damage * 2)
//   RS → ceil(damage / 2)
//   IM → 0
//   AB → damage (caller flips to heal)
//   NE → damage
export function applyAffinityToDamage(damage, code) {
  const base = Math.max(0, Number(damage) | 0);
  switch (code) {
    case "VU": return Math.ceil(base * 2);
    case "RS": return Math.ceil(base / 2);
    case "IM": return 0;
    default:   return base;
  }
}

// Weapon efficiency — the target's per-weapon-type incoming multiplier (RAW
// per-weapon armor/vulnerability). The INCOMING twin of element affinity:
// element → `affinity_N` (VU/RS/IM/AB), weapon family → `<family>_ef` (a percent,
// 25–200, default 100). One resolver so both the effect ruleset and the attack
// path read the same source of truth.
//
// `weaponType` may be the bare family ("sword", "brawling", "arcane") — the BD
// weapon snapshot's form — or the already-suffixed legacy key ("sword_ef"); both
// resolve to `system.props.<family>_ef`. No type / "none" → 100 (inert), so
// spells / MP / effect damage pass through untouched. Returns a percent; the
// caller applies `ceil(value * pct / 100)`. Mirrors legacy `actorData[weaponType]
// || 100` — 0 / NaN / missing all fold to 100 (no accidental zero-out).
export function readWeaponEfficiency(target, weaponType) {
  const fam = String(weaponType ?? "").trim().toLowerCase();
  if (!fam || fam === "none" || fam === "none_ef") return 100;
  const key = fam.endsWith("_ef") ? fam : `${fam}_ef`;
  const v = Number(target?.system?.props?.[key]);
  return Number.isFinite(v) && v > 0 ? v : 100;
}

// Numeric prop reader with multiple candidate keys + default.
export function readPropNum(actor, keys, fallback = 0) {
  const props = actor?.system?.props ?? actor?.system ?? {};
  for (const k of keys) {
    const v = props?.[k];
    if (v == null) continue;
    const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9-]/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

// Look up a CSB attribute die size for an actor. Default to d8.
// RAW: the attribute die ladder tops out at d12 — "increase by one die size"
// is explicitly capped there (Blue Bovine's own text says "to a maximum of
// D12"). Nothing enforced that: a +2 `mig_current` buff on someone already at
// d12 produced a d14, which is not a Fabula die at all. Measured 2026-08-08 —
// no actor in the world stores a value above 12, so this clamp is a no-op on
// existing data and only stops a BUFF from overshooting.
//
// Clamped at the READ, not in each buff's formula: the cap has to apply to the
// TOTAL of however many buffs stack, which no single AE can see. Twin of the
// clamp in cr-api's getDieSize — keep the two in step.
const MAX_ATTR_DIE = 12;

export function attrDieSize(actor, key) {
  if (!actor) return 8;
  const A = String(key || "").toUpperCase();
  const a = A.toLowerCase();
  const props = actor?.system?.props ?? actor?.system ?? {};
  const candidates = [
    props[`${A}_die_size`],
    props[`${A}_die`],
    props[`current_${A}_die`],
    props[`current_${A}`],
    // Canonical CSB attribute-die props (used by NPCs + the skill-formulas
    // INS_CURRENT_DIE / INS_BASE_DIE identifiers): lowercase `<attr>_current`
    // (post-reduction) then `<attr>_base`. Without these, NPCs — which store
    // their die ONLY in `dex_base` etc. — fell through to the d8 default, so
    // every NPC check/attack rolled d8 regardless of its real attributes.
    props[`${a}_current`],
    props[`${a}_base`],
    props[A],
  ];
  for (const c of candidates) {
    const s = String(c ?? "").replace(/[^0-9]/g, "");
    const n = Number(s);
    if (Number.isFinite(n) && n >= 4) return Math.min(n, MAX_ATTR_DIE);
  }
  return 8;
}

// Resolve the attacker's currently-equipped weapon for Attack actions.
//
// Reads the same actor props the legacy `[Macro] Attack - Player.js` macro
// reads (lines 86-120) so the formulas line up — but the weapon ITEM is resolved by
// the slot's item id (shared/equipped-gear.js) and its stats win over the cached
// props when there is one. Legacy shape: main_hand name lookup in
// weapon_list, main_attrib_1/2, weapon1_mod (accuracy bonus), weapon1_damage
// (damage bonus), weapon1_damagetype, plus weapon_range / weapon_type from
// the weapon_list entry.
//
// `which`: "main" | "off" — which equipped hand to read. Defaults to "main".
//
// Unified DEF-vs-MDEF resolution. An explicit per-item `defense_target_type`
// ("def" | "mdef") — declared on a weapon (Arc Wand's "deals Magic Damage") or a
// skill (Soul Steal / Pillage) — WINS. Absent that, the default falls back to the
// action kind: Spells resolve vs Magic Defense, everything else (Attacks,
// non-Spell Skills) vs Defense. Single source of truth for the per-target engine,
// the card labels, and the redirect recompute so they can never drift apart.
//
// "default" is the authoring templates' FACTORY value and is deliberately NOT an
// override — it means "decide from the action kind", i.e. exactly the fallback
// below. It exists because the dropdown previously defaulted to "def", which
// silently shipped 50 spells resolving against the wrong defence (they were
// corrected in c1e2d5c3; this is the fix to the thing that produced them).
// Treat "" (prop never written) and any out-of-set value the same way, so a
// blank and a "default" can never disagree.
// ⚠ Do NOT "simplify" the explicit `default` branch away — it is load-bearing
// documentation of a value that flows in from the templates, not dead code.
export function resolvesVsMagicDefense({ defenseTargetType, isSpell } = {}) {
  const dtt = String(defenseTargetType ?? "").trim().toLowerCase();
  if (dtt === "mdef") return true;
  if (dtt === "def") return false;
  if (dtt === "default" || dtt === "") return !!isSpell;
  return !!isSpell;
}

// Returns null if the requested hand isn't equipped or resolves to a shield
// (attribute "SHI"). Caller decides whether to fall back to the other hand
// or refuse the action.
//
// Buff effects (extra_damage_mod_*, check_mod_*) are NOT applied
// here — that's a later slice. We surface the raw weapon stats so the
// Compute state can roll them; buff aggregation happens above.
export function resolveAttackerWeapon(actor, { which = "main" } = {}) {
  if (!actor) return null;
  const props = actor?.system?.props ?? actor?.system ?? {};
  const weaponList = Object.values(props?.weapon_list ?? {});
  const isMain = which === "main";

  const handName = isMain ? props.main_hand : props.off_hand;
  if (!handName) return null;
  if (isEmptyHand(actor, which)) return null;   // a typed "Unarmed Strike": resolveUnarmedStrike answers

  // Resolve the live weapon Item FIRST, by the slot's item ID (shared/equipped-gear.js:
  // id → label → id-with-stale-label). The name props are only a label now: a refine
  // renames the item ("+5" → "+6") and a by-name lookup used to find nothing, which
  // dropped Zarg's bow to 1 target and failed Barrage's ranged gate (2026-11-22).
  // A shield in the hand resolves to null here (the attack needs a weapon).
  let weaponItem = null;
  if (actor.items) {
    const handItem = wornItem(actor, isMain ? "main" : "off");
    weaponItem = String(handItem?.system?.props?.item_type ?? "").toLowerCase() === "weapon" ? handItem : null;
  }

  // The CSB weapon_list entry (an item-container row) — matched by the resolved
  // item's id first, then by the label (NPC-style lists with no embedded item).
  const entry = (weaponItem
    ? weaponList.find((w) => String(w?.uuid ?? "").split(".").pop() === weaponItem.id)
    : null) ?? weaponList.find((w) => w?.name === handName) ?? null;
  // `wip` = the props of a weapon resolved THROUGH THE SLOT: only then do the item's
  // own stats (attributes, damage type, damage/accuracy) win over the actor's cached
  // props below. A weapon reached only through its weapon_list row keeps the cached
  // numbers exactly as before — legacy items with no item_type (Halsten's Spell
  // Sever, Suzume's Pistol: sheets hand-set to 0) must not change under this.
  const wip = weaponItem?.system?.props ?? null;
  if (!weaponItem && entry?.uuid) {
    try { weaponItem = actor.items?.get?.(String(entry.uuid).split(".").pop()) ?? null; } catch (_) {}
  }

  // Attribute pair. Empty/SHI means no usable weapon in this hand.
  // `let`: a weapon form may re-project the pair (Lionheart: Sword MIG+WLP / Gun DEX+INS).
  // A resolved weapon Item is the source of truth; the actor's cached slot props
  // (written at equip time, re-stamped by the GM equip sync) are the fallback for
  // actors with no item behind the slot.
  let A1 = String((wip?.rolled_atr1 || null) ?? (isMain ? (props.main_attrib_1 ?? "") : (props.off_attrib_1 ?? ""))).toUpperCase();
  let A2 = String((wip?.rolled_atr2 || null) ?? (isMain ? (props.main_attrib_2 ?? "") : (props.off_attrib_2 ?? ""))).toUpperCase();
  if (!A1 || A1 === "SHI" || A1 === "UNDEFINED") return null;

  // Accuracy bonus + damage bonus + damage type per hand. The off-hand
  // prop names are genuinely inverted in the CSB template (off_mod_1 is
  // accuracy, off_mod_2 is damage) — that's not a typo, it mirrors the
  // shipped data shape.
  // `let` (not const): the weapon-form overlay below may re-project these.
  let checkBonus = Number(
    isMain ? (props.weapon1_mod ?? 0) : (props.off_mod_1 ?? 0)
  ) || 0;
  let damageBonus = Number(
    isMain ? (props.weapon1_damage ?? 0) : (props.off_mod_2 ?? 0)
  ) || 0;
  let damageType = String(
    (wip?.type_damage || null) ?? (isMain ? (props.weapon1_damagetype ?? "Physical") : (props.weapon2_damagetype ?? "Physical"))
  );
  // Damage / accuracy from the ITEM plus the actor-level buffs CSB layers on the
  // cached base — so a refine's extra damage counts the moment it lands, not only
  // after a re-equip (Zarg's +6 bow had been attacking with the +5's damage).
  if (wip) {
    const live = itemAttackBonuses(actor, weaponItem, which);
    if (live) { checkBonus = live.checkBonus; damageBonus = live.damageBonus; }
  }

  // Range / family: the weapon_list row when there is one, else the Item itself
  // (with no row a bow used to default to Melee).
  let range = String(entry?.weapon_range ?? wip?.weapon_range ?? "Melee");
  let weaponType = String(entry?.weapon_type ?? entry?.category ?? entry?.type ?? wip?.category ?? wip?.weapon_type ?? "");

  const imageUrl = entry?.img ?? entry?.image ?? weaponItem?.img ?? null;

  // ── Weapon-form overlay ────────────────────────────────────────────────
  // A weapon may define alternate FORMS (e.g. Zarg's Bow: Physical ⇄ Light).
  // A form shares the weapon's identity — it's the SAME Item, so its linked
  // skills are retained — and only re-projects a subset of combat stats.
  //   - form table: weaponItem.system.props.weapon_forms (flag fallback)
  //   - active index: weaponItem.flags[FLAG_NS].activeForm (0 = base, no overlay)
  // Element + weapon type are absolute overrides. Damage/accuracy are applied
  // as DELTAS vs the weapon's BASE values, because checkBonus/damageBonus here
  // already carry the CSB-derived actor buffs (weapon1_mod / weapon1_damage) —
  // a flat override would silently discard those buffs.
  try {
    const wp = weaponItem?.system?.props ?? {};
    // CSB stores a props array as an object keyed "0","1",… (same as
    // weapon_list above) — normalise either shape to an ordered array.
    const rawForms = (wp.weapon_forms && typeof wp.weapon_forms === "object")
      ? wp.weapon_forms
      : (weaponItem?.flags?.[FLAG_NS]?.weaponForms ?? null);
    const forms = rawForms ? Object.values(rawForms) : [];
    const fIdx = Number(weaponItem?.flags?.[FLAG_NS]?.activeForm ?? 0) || 0;
    const form = (fIdx > 0 && fIdx < forms.length) ? forms[fIdx] : null;
    if (form) {
      if (form.type_damage) damageType = String(form.type_damage);
      const ft = String(form.weapon_type ?? "").trim();
      if (ft) weaponType = ft;
      // The form's damage/accuracy are measured against FORM 0 (the base form as
      // authored), not the item's live value: the table is written once, while a
      // refine keeps raising the item's damage_bonus. Measured against the live
      // value, Zarg's +7 bow in Light form (table: 21 / 21, authored at +5) attacked
      // with 21 — every refine since erased (2026-11-22). Unrefined weapons
      // (Lionheart, Gunblade: form 0 == item) come out exactly as before. A form 0
      // with no number falls back to the item's value (the old reference).
      const n = (v) => (v === undefined || v === null || String(v).trim() === "") ? NaN : Number(v);
      const f0 = forms[0] ?? {};
      const refDmg = Number.isFinite(n(f0.damage_bonus)) ? n(f0.damage_bonus) : (Number(wp.damage_bonus ?? 0) || 0);
      const refAcc = Number.isFinite(n(f0.check_bonus)) ? n(f0.check_bonus) : (Number(wp.check_bonus ?? 0) || 0);
      const fDmg = n(form.damage_bonus);
      const fAcc = n(form.check_bonus);
      if (Number.isFinite(fDmg)) damageBonus += (fDmg - refDmg);
      if (Number.isFinite(fAcc)) checkBonus  += (fAcc - refAcc);
      // Transforming weapons (Lionheart, 2026-11-21): a form may also swap the
      // accuracy attribute pair and the range. Absolute overrides; blank keeps.
      const fa1 = String(form.rolled_atr1 ?? "").trim().toUpperCase();
      const fa2 = String(form.rolled_atr2 ?? "").trim().toUpperCase();
      if (fa1 && fa1 !== "-") A1 = fa1;
      if (fa2 && fa2 !== "-") A2 = fa2;
      const fr = String(form.weapon_range ?? "").trim();
      if (fr) range = fr;
    }
  } catch (e) { warn("resolveAttackerWeapon: weapon-form overlay failed", e); }

  // ── Weapon-scoped retype ───────────────────────────────────────────────
  // "Treat the damage type dealt by this weapon as None. Treat this weapon
  // category as None" (The Balance). Item flags, so the CSB dropdowns never need
  // a "None" option and the retype can't spill onto the other hand the way an
  // actor-wide override_attack_damage_type would:
  //   flags.<NS>.damageTypeOverride — e.g. "elementless" (typeless: no affinity)
  //   flags.<NS>.weaponTypeOverride — e.g. "None" (matches no category family)
  // Absolute, applied after the form overlay; unset = untouched.
  const dtOverride = String(weaponItem?.flags?.[FLAG_NS]?.damageTypeOverride ?? "").trim();
  if (dtOverride) damageType = dtOverride;
  const wtOverride = String(weaponItem?.flags?.[FLAG_NS]?.weaponTypeOverride ?? "").trim();
  if (wtOverride) weaponType = wtOverride;
  // A temporary overlay a skill stamps on ONE weapon (Monk's Beaded Weapon: +3 Accuracy, its damage ignores
  // Resistances, a melee weapon becomes ranged), cleared by that skill at scene end / unequip:
  //   flags.<NS>.weaponOverlay = { checkBonus, range, keywords, source }
  const wOverlay = weaponItem?.flags?.[FLAG_NS]?.weaponOverlay ?? null;
  if (wOverlay && typeof wOverlay === "object") {
    checkBonus += Number(wOverlay.checkBonus) || 0;
    if (String(wOverlay.range ?? "").trim()) range = String(wOverlay.range).trim();
  }

  // Therion Ripper: always the category (and range) of the wielder's unarmed strikes,
  // and it benefits from Greater Akromorphosis as one (shared/unarmed.js).
  let unarmedRules = null;
  if (followsUnarmed(weaponItem)) {
    const shape = unarmedShape(actor);
    weaponType = shape.category.replace(/^./, (c) => c.toUpperCase());
    range = shape.range;
    unarmedRules = unarmedAttackRules(actor);
  }

  return Object.freeze({
    hand: which,
    name: String(handName),
    A1, A2,
    checkBonus,
    damageBonus,
    damageType,
    range,
    weaponType,
    // Flying exception (Psychokinesis): does the wielder's kit let THIS weapon's
    // category reach Flying targets in melee? Read by applyAttackRangeGate.
    canMeleeFlying: attackerCanMeleeFlying(actor, weaponType) || !!unarmedRules?.reachesFlying,
    // Greater Akromorphosis: the target's DEF counts as its current INS die.
    ...(unarmedRules?.targetsInsight ? { targetsInsight: true } : {}),
    // "Can perform Ranged Attacks" (Rocket Punch): Melee or Ranged is picked per swing.
    ...(weaponItem?.flags?.[FLAG_NS]?.rangeChoice === true ? { rangeChoice: true } : {}),
    imageUrl,
    // Live weapon Item uuid — null when the weapon isn't an embedded Item
    // (on-hit reaction effects simply won't fire then; the basic attack
    // still resolves from the derived stats above).
    uuid: weaponItem?.uuid ?? null,
    // Targeting text (Option B), mirrors buildPseudoWeaponFromNpcAttack so the
    // Attack TARGET branch honors a weapon's own skill_target (e.g. a whip that
    // hits all enemies). Blank → the branch falls back to "One Enemy".
    // Kept AS AUTHORED, not lower-cased: a count formula's identifiers are
    // case-sensitive, so "Up to (1 + 2 * (ROUND % 2 == 0 && ROUND > 0)) creatures"
    // lower-cased to `round` resolved 0 and silently collapsed to one target.
    // Every mode test on this text is case-insensitive (same fix as the TARGET
    // survey's, state-handlers resolveActionTargets).
    skillTarget: String(weaponItem?.system?.props?.skill_target ?? "").trim(),
    // Effect prose (e.g. "On hit, inflicts Bleed") — surfaced in the action
    // card's Effect section. Mirrors the NPC pseudo-weapon so a PC weapon with
    // an on-hit effect shows it on the attack card too.
    // + the keyword Aenigma of Adaptation gave it (flags.<NS>.adaptedKeyword), as a chip.
    descriptionHtml: withAdaptedKeywordHtml(weaponItem?.system?.props?.description ?? "", weaponItem),
    // Inherent always-on action keywords declared on the weapon Item via its
    // `action_keywords` prop (comma/newline list — the SAME keyword vocabulary
    // skills use, e.g. "pierce"). An Attack's `view.source` is null, so
    // describePrimary folds these off the weapon snapshot into primary.keywords
    // (parity with a skill's inherent keywords). This is how a weapon carries a
    // mechanical action keyword like Pierce (Windpiercer) — no bespoke per-quality
    // boolean; a future benign weapon is just action_keywords:"benign".
    // + the keyword Aenigma of Adaptation gave this weapon until its next attack (adapt-keyword.js).
    actionKeywords: withAdaptedKeyword([String(weaponItem?.system?.props?.action_keywords ?? ""), String(wOverlay?.keywords ?? "")].filter((x) => x.trim()).join(", "), weaponItem),
    // Ally whip (Velvet Tyrant's Discipline, 2026-12-07): this weapon's 【Attack】 may target an ally
    // (compose-action adds the allies to the pool) and hits an ally automatically (action-profile).
    ...(weaponItem?.flags?.[FLAG_NS]?.attacksAllies === true ? { attacksAllies: true } : {}),
    ...(weaponItem?.flags?.[FLAG_NS]?.autoHitAllies === true ? { autoHitAllies: true } : {}),
    // Weighted granted by the wielder's kit rather than the weapon itself
    // (Titanic Shield: "Your equipped weapon gain Weighted") — see
    // actorGrantedWeaponKeywords. The weapon's own `weighted` keyword is read
    // straight off actionKeywords by weighted-rules.isWeightedWeapon.
    weighted: actorGrantedWeaponKeywords(actor).includes("weighted"),
    // Explicit defense target for this weapon's Attacks ("def" | "mdef"). A weapon
    // that "deals Magic Damage" (Arc Wand) sets `defense_target_type: "mdef"` so its
    // Attack resolves vs Magic Defense; blank falls back to the kind default
    // (Attack → DEF) via resolvesVsMagicDefense. No bespoke per-weapon boolean.
    // An actor-wide `attacks_target_mdef` effect (Arcane Earring "all your attacks
    // deal Magic Damage") overrides the weapon's own tag.
    defenseTargetType: actorAttacksTargetMagicDefense(actor)
      ? "mdef"
      : String(weaponItem?.system?.props?.defense_target_type ?? "").trim().toLowerCase(),
  });
}

// The unarmed strike in an EMPTY hand (core p.129: "automatically equipped whenever a
// hand slot is empty"), or null when that hand holds something. Built from the world
// item, so it is never in the inventory; category and range follow Akromorphosis
// (shared/unarmed.js). Damage / accuracy buffs on the hand count like a real weapon's.
export function resolveUnarmedStrike(actor, which = "main") {
  if (!isEmptyHand(actor, which)) return null;
  const item = unarmedStrikeItem();
  const p = item?.system?.props;
  if (!p) return null;
  const { category, range } = unarmedShape(actor);
  const weaponType = category.replace(/^./, (c) => c.toUpperCase());
  const rules = unarmedAttackRules(actor);
  const live = itemAttackBonuses(actor, item, which);
  return Object.freeze({
    hand: which,
    unarmed: true,
    name: String(item.name ?? "Unarmed Strike"),
    A1: String(p.rolled_atr1 || "DEX").toUpperCase(),
    A2: String(p.rolled_atr2 || "MIG").toUpperCase(),
    checkBonus: live?.checkBonus ?? (Number(p.check_bonus ?? 0) || 0),
    damageBonus: live?.damageBonus ?? (Number(p.damage_bonus ?? 0) || 0),
    damageType: String(p.type_damage || "Physical"),
    range,
    weaponType,
    canMeleeFlying: attackerCanMeleeFlying(actor, weaponType) || rules.reachesFlying,
    ...(rules.targetsInsight ? { targetsInsight: true } : {}),
    imageUrl: item.img ?? null,
    uuid: `Item.${UNARMED_STRIKE_ID}`,
    // Polypoda's multi (3) rewrites the targeting text; otherwise as authored.
    skillTarget: unarmedTargetText(actor, p.skill_target),
    // "Automatically equipped in each empty hand slot." is not an effect of the attack.
    descriptionHtml: "",
    actionKeywords: String(p.action_keywords ?? ""),
    weighted: actorGrantedWeaponKeywords(actor).includes("weighted"),
    defenseTargetType: actorAttacksTargetMagicDefense(actor)
      ? "mdef"
      : String(p.defense_target_type ?? "").trim().toLowerCase(),
  });
}

// Resolve virtual attack profiles exposed by AEs on the actor.
//
// An AE can expose a synthetic attack option by carrying
//   flags.fabula-ultima-companion.exposedVirtualAttack = {
//     profile: { name, A1, A2, damageBonus, damageType, range, weaponType, ... },
//     condition_formula: "EQUIPPED_SHIELD_COUNT >= 2"   // optional
//   }
// When `condition_formula` is present and evaluates truthy (or absent),
// the profile is included in the snapshot's `virtualAttacks` list and
// becomes pickable in the weapon-mode picker. Used by Dual Shieldbearer
// to expose "Twin Shields" when the bearer has two shields equipped;
// generalises to any future "wield X+Y, gain access to Z attack" rule.
//
// Formula resolution at snapshot time means the bonus values are frozen
// until the next snapshot; DECLARE re-reads them on every entry
// (refreshTurnSnapshot), so a mid-turn swap is seen by the next menu.
// The item whose module-borne move (flags.animSolo) a virtual attack plays: the AE's own item, or — for an AE apply_ae copied
// onto the actor from an item's template (Gadgets → Magicannon (Fire)) — the actor's item holding that template.
function virtualAttackAnimItem(actor, ae) {
  try {
    const own = ae?.parent?.documentName === "Item" ? ae.parent : null;
    if (own?.flags?.[FLAG_NS]?.animSolo) return own.uuid;
    const src = actor?.items?.find?.((i) => i.flags?.[FLAG_NS]?.animSolo && i.effects?.some?.((e) => e.name === ae?.name));
    return src?.uuid ?? null;
  } catch (_) { return null; }
}

export function resolveVirtualAttacks(actor) {
  if (!actor) return Object.freeze([]);
  // Foundry V12: `actor.effects.contents` lists only actor-stamped AEs;
  // item-owned `transfer:true` templates land in `actor.appliedEffects`
  // (already filtered for disabled/suppressed). DSB's AE lives on the
  // skill item with transfer:true, so we MUST read appliedEffects.
  // Fallback chain covers both V12 and legacy code paths.
  let effs = [];
  try {
    if (actor.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor.allApplicableEffects) effs = Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    else if (actor.effects?.contents) effs = actor.effects.contents;
    else if (actor.effects) effs = Array.from(actor.effects);
  } catch (e) {
    warn("resolveVirtualAttacks: effect enumeration threw", e);
    effs = [];
  }
  if (!effs.length) return Object.freeze([]);

  const resolver = buildSkillResolver({ actor });
  const out = [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const spec = ae?.flags?.[FLAG_NS]?.exposedVirtualAttack;
    if (!spec || typeof spec !== "object") continue;

    // Gate by condition_formula. Absent → always exposes.
    const cond = spec.condition_formula;
    if (cond != null && cond !== "") {
      const ok = isFormulaString(cond)
        ? evaluateFormula(cond, resolver, 0)
        : Number(cond);
      if (!ok) continue;
    }

    const profile = spec.profile ?? {};
    const A1 = String(profile.A1 ?? profile.rolled_atr1 ?? "MIG").toUpperCase();
    const A2 = String(profile.A2 ?? profile.rolled_atr2 ?? "MIG").toUpperCase();
    const damageBonusRaw = profile.damageBonus ?? profile.damage_bonus ?? 0;
    const checkBonusRaw  = profile.checkBonus  ?? profile.check_bonus  ?? 0;

    const damageBonus = isFormulaString(damageBonusRaw)
      ? evaluateFormula(damageBonusRaw, resolver, 0)
      : (Number(damageBonusRaw) || 0);
    const checkBonus = isFormulaString(checkBonusRaw)
      ? evaluateFormula(checkBonusRaw, resolver, 0)
      : (Number(checkBonusRaw) || 0);

    out.push(Object.freeze({
      hand: "virtual",
      virtualIndex: out.length,
      name: String(profile.name ?? ae.name ?? "Virtual Attack"),
      A1, A2,
      checkBonus,
      damageBonus,
      damageType: String(profile.damageType ?? profile.type_damage ?? "Physical"),
      range: String(profile.range ?? profile.weapon_range ?? "Melee"),
      weaponType: String(profile.weaponType ?? profile.category ?? "Brawling"),
      canMeleeFlying: attackerCanMeleeFlying(actor, String(profile.weaponType ?? profile.category ?? "Brawling")),
      imageUrl: profile.imageUrl ?? profile.img ?? ae.icon ?? null,
      sourceAeId: ae.id,
      sourceAeName: ae.name,
      // the AE's item carries a module-borne move (flags.animSolo: Gadgets' Magicannon): the attack plays that item's
      // animation (director-animation reads weapon.animationItemUuid, as for a carrier attack)
      animationItemUuid: virtualAttackAnimItem(actor, ae),
    }));
  }

  return Object.freeze(out);
}

// Resolve the weapon a skill marked `rolled_atr1:"WEAPON"` should roll its
// accuracy off — the SAME weapon the Attack action reaches for first, in the
// weapon-mode picker's order: equipped MAIN hand, else OFF hand, else the first
// exposed VIRTUAL attack (e.g. Dual Shieldbearer's Twin Shields, when both hands
// hold shields and carry no usable weapon attribute). Returns the weapon-shape
// object ({ A1, A2, checkBonus, damageBonus, ... }) or null when the wielder has
// no attack weapon at all. Used by the Skill COMPUTE ar-build.
export function resolvePrimaryAttackWeapon(actor) {
  if (!actor) return null;
  const main = resolveAttackerWeapon(actor, { which: "main" });
  if (main?.A1) return main;
  const off = resolveAttackerWeapon(actor, { which: "off" });
  if (off?.A1) return off;
  const virtuals = resolveVirtualAttacks(actor);
  if (virtuals?.length && virtuals[0]?.A1) return virtuals[0];
  return resolveUnarmedStrike(actor, "main") ?? resolveUnarmedStrike(actor, "off");
}

// Does any applied AE grant mixed-Category Two-Weapon Fighting? Declarative seam
// mirroring exposedVirtualAttack (resolveVirtualAttacks above): an AE carries
//   flags.fabula-ultima-companion.allowMixedTwoWeapon = true
//     // or { condition_formula: "<formula>" } for a gated grant
// so the engine never hardcodes a skill name. The Ambidextrous Heroic Skill
// ("fight with two weapons of different Categories") authors this flag on a
// transfer:true passive AE; any future "lift the same-Category rule" skill is
// pure authoring. Returns true once any non-disabled exposing AE's condition
// holds (absent/empty condition = always grants while owned).
export function actorAllowsMixedTwoWeapon(actor) {
  if (!actor) return false;
  let effs = [];
  try {
    if (actor.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor.allApplicableEffects) effs = Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    else if (actor.effects?.contents) effs = actor.effects.contents;
    else if (actor.effects) effs = Array.from(actor.effects);
  } catch (e) {
    warn("actorAllowsMixedTwoWeapon: effect enumeration threw", e);
    return false;
  }
  if (!effs.length) return false;
  let resolver = null;
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const spec = ae?.flags?.[FLAG_NS]?.allowMixedTwoWeapon;
    if (spec == null || spec === false) continue;
    if (spec === true) return true;
    if (typeof spec === "object") {
      const cond = spec.condition_formula;
      if (cond == null || cond === "") return true;
      resolver ??= buildSkillResolver({ actor });
      const ok = isFormulaString(cond) ? evaluateFormula(cond, resolver, 0) : Number(cond);
      if (ok) return true;
    }
  }
  return false;
}

// ── Two-Weapon Fighting eligibility as DATA ─────────────────────────────────
// The base RAW rule (Core p.69) is expressed as a data rule, and skills relax it
// by authoring data grants — the engine never branches on a skill name or a
// weapon Category literal.
//
// Rule shape:
//   requireOffhand  — needs a SEPARATE off-hand weapon (genuine TWF). A
//                     two-handed weapon (off-hand empty) can never satisfy this.
//   sameCategory    — (requireOffhand only) both weapons must share a Category.
//   soloWeapon      — ONE equipped weapon performs both attacks; off-hand MUST
//                     be empty (Double Arrow: a lone bow). The base rule never
//                     sets this, so a two-handed weapon stays a single attack
//                     unless a soloWeapon grant explicitly opts its Category in.
//   category        — "" = any; else the (main) weapon's Category must match.
const BASE_TWO_WEAPON_RULE = Object.freeze({
  requireOffhand: true, sameCategory: true, soloWeapon: false, category: "",
});

// Collect data-described Two-Weapon RELAXATIONS from the actor's AEs. An AE
// carries flags.fabula-ultima-companion.twoWeaponGrant = <grant> | <grant>[]:
//   grant = { soloWeapon?:bool, mixed?:bool, category?:string, condition_formula?:string }
// soloWeapon → lone-weapon double attack (off-hand empty), Category-gated.
// mixed      → lift the same-Category rule for two real weapons (the data form
//              of the legacy allowMixedTwoWeapon, which is still honored below).
export function actorTwoWeaponGrants(actor) {
  const out = [];
  if (!actor) return out;
  let effs = [];
  try {
    if (actor.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor.allApplicableEffects) effs = Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    else if (actor.effects?.contents) effs = actor.effects.contents;
    else if (actor.effects) effs = Array.from(actor.effects);
  } catch (e) { warn("actorTwoWeaponGrants: effect enumeration threw", e); effs = []; }
  let resolver = null;
  const passesCond = (cond) => {
    if (cond == null || cond === "") return true;
    resolver ??= buildSkillResolver({ actor });
    return !!(isFormulaString(cond) ? evaluateFormula(cond, resolver, 0) : Number(cond));
  };
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const spec = ae?.flags?.[FLAG_NS]?.twoWeaponGrant;
    if (!spec) continue;
    const grants = Array.isArray(spec) ? spec : [spec];
    for (const g of grants) {
      if (!g || typeof g !== "object") continue;
      // A grant must declare an actual relaxation. `soloWeapon` = lone-weapon
      // double attack; `mixed` = lift the same-Category rule for two real
      // weapons (the data form of legacy allowMixedTwoWeapon). A grant that
      // sets NEITHER is a no-op — skip it. This makes the `mixed` field real
      // and means a stray/blank grant (e.g. a GM saving the AE-sheet panel
      // with nothing enabled) can never accidentally hand out mixed TWF.
      const solo = !!g.soloWeapon;
      const mixed = !!g.mixed;
      if (!solo && !mixed) continue;
      if (!passesCond(g.condition_formula)) continue;
      out.push({
        soloWeapon: solo,
        requireOffhand: !solo,
        sameCategory: false,   // a relaxation never re-imposes same-Category
        category: String(g.category ?? "").trim().toLowerCase(),
      });
    }
  }
  // Back-compat: fold the legacy allowMixedTwoWeapon flag (Ambidextrous) into a
  // mixed grant so existing skills keep working without re-authoring.
  if (actorAllowsMixedTwoWeapon(actor)) {
    out.push({ soloWeapon: false, requireOffhand: true, sameCategory: false, category: "" });
  }
  return out;
}

// Spider's Web (HFA Weaponmaster Heroic) — does the actor carry the lone-flail double
// attack? An applied AE carries
//   flags.fabula-ultima-companion.flailTwinAttack = true   (or { condition_formula })
// read the same way as twoWeaponGrant / allowMixedTwoWeapon above. The weapon side
// (one melee flail, no other weapon) is judged in buildWeaponBundle (weighted-rules.js).
export function actorHasFlailTwinAttack(actor) {
  if (!actor) return false;
  let effs = [];
  try {
    if (actor.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor.allApplicableEffects) effs = Array.from(actor.allApplicableEffects()).filter((e) => !e.disabled);
    else if (actor.effects?.contents) effs = actor.effects.contents;
    else if (actor.effects) effs = Array.from(actor.effects);
  } catch (e) { warn("actorHasFlailTwinAttack: effect enumeration threw", e); return false; }
  let resolver = null;
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const spec = ae?.flags?.[FLAG_NS]?.flailTwinAttack;
    if (spec == null || spec === false) continue;
    if (spec === true) return true;
    if (typeof spec === "object") {
      const cond = spec.condition_formula;
      if (cond == null || cond === "") return true;
      resolver ??= buildSkillResolver({ actor });
      if (isFormulaString(cond) ? evaluateFormula(cond, resolver, 0) : Number(cond)) return true;
    }
  }
  return false;
}

// The flail Spider's Web swings for this actor (mode "two-weapon-flail"), or null: the
// flag above + exactly one real weapon held (hands + armor slot), a melee flail (its
// Category or a weapon_category_alias). `mainWeapon` / `offWeapon` = the HELD weapons
// (resolveAttackerWeapon, never unarmed strikes); resolved here when not handed in.
export function resolveFlailTwinWeapon(actor, { mainWeapon, offWeapon } = {}) {
  if (!actor || !actorHasFlailTwinAttack(actor)) return null;
  const main = mainWeapon !== undefined ? mainWeapon : resolveAttackerWeapon(actor, { which: "main" });
  const off = offWeapon !== undefined ? offWeapon : resolveAttackerWeapon(actor, { which: "off" });
  let armorSlot = null;
  try { armorSlot = resolveArmorSlotWeapon(actor); } catch (_) { armorSlot = null; }
  return flailTwinWeapon({
    mainWeapon: main, offWeapon: off, thirdWeapon: armorSlot,
    isFlail: (w) => isMeleeFlail(w, aliasCategories(actor, w?.weaponType, w?.range)),
  });
}

// Multi-attack grant — "this weapon attacks N times with one Attack action"
// (the house Chain keyword on a weapon, Thunder Vulcan's triple shot). Distinct
// from Two-Weapon Fighting: it never needs or consumes the off-hand, and it may
// keep the High Roll. An AE carries
//   flags.fabula-ultima-companion.multiAttackGrant = <grant> | <grant>[]
//   grant = { attacks:number(>=2), keepHighRoll?:bool, weaponName?:string,
//             category?:string, condition_formula?:string }
// weaponName / category scope the grant to the MAIN-hand weapon (blank = any).
// A gear carrier is dormant unless equipped (gearCarrierDormant). The largest
// qualifying `attacks` wins. Returns { count, keepHr } | null. The picker offers
// it as its own row (attackMode "two-weapon-multi"), so it rides the existing
// multi-pass flow: one card, one target pick and one Accuracy Check per attack.
export function actorMultiAttackGrant(actor, weapon) {
  if (!actor || !weapon) return null;
  let effs = [];
  try {
    if (actor.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor.effects?.contents) effs = actor.effects.contents;
    else if (actor.effects) effs = Array.from(actor.effects);
  } catch (e) { warn("actorMultiAttackGrant: effect enumeration threw", e); effs = []; }
  const wName = String(weapon?.name ?? "").trim().toLowerCase();
  const wCat = String(weapon?.weaponType ?? "").trim().toLowerCase();
  let resolver = null;
  const passesCond = (cond) => {
    if (cond == null || cond === "") return true;
    resolver ??= buildSkillResolver({ actor });
    return !!(isFormulaString(cond) ? evaluateFormula(cond, resolver, 0) : Number(cond));
  };
  let best = null;
  for (const ae of effs) {
    if (ae?.disabled) continue;
    const spec = ae?.flags?.[FLAG_NS]?.multiAttackGrant;
    if (!spec) continue;
    if (gearCarrierDormant(ae)) continue;
    for (const g of (Array.isArray(spec) ? spec : [spec])) {
      if (!g || typeof g !== "object") continue;
      const count = Math.floor(Number(g.attacks) || 0);
      if (count < 2) continue;
      const gName = String(g.weaponName ?? "").trim().toLowerCase();
      const gCat = String(g.category ?? "").trim().toLowerCase();
      if (gName && gName !== wName) continue;
      if (gCat && gCat !== wCat) continue;
      if (!passesCond(g.condition_formula)) continue;
      if (!best || count > best.count) best = { count, keepHr: !!g.keepHighRoll };
    }
  }
  return best;
}

// Evaluate the ordered rule list against the equipped weapons. Returns
// { ok, off }: off is the weapon driving the SECOND attack (the off-hand for
// genuine TWF, or the main weapon itself for a soloWeapon grant).
export function evaluateTwoWeaponRules(weapon, offWeapon, rules) {
  const cat = (w) => String(w?.weaponType ?? "").trim().toLowerCase();
  const mt = cat(weapon), ot = cat(offWeapon);
  for (const r of rules ?? []) {
    if (r.category && r.category !== mt) continue;
    if (r.soloWeapon) {
      // Lone-weapon double attack: the SAME weapon fires twice (Double Arrow).
      if (weapon && !offWeapon && mt) return { ok: true, off: weapon, solo: true };
    } else if (r.requireOffhand) {
      if (weapon && offWeapon && mt && ot && (!r.sameCategory || mt === ot)) {
        return { ok: true, off: offWeapon, solo: false };
      }
    }
  }
  return { ok: false, off: null, solo: false };
}

// Build the weapon-related fields for a combatant snapshot — main weapon,
// off-hand, and the two-weapon eligibility flag — in one safe pass. Each
// piece is individually defended: if `resolveAttackerWeapon` throws for one
// hand, we still return the other plus `canTwoWeaponFight: false`. The
// snapshot must NEVER fail because of a malformed weapon entry — the
// attacker just ends up with no weapon and TARGET / COMPUTE handle that.
function buildWeaponBundle(actor) {
  // NPC actors have no equipped-weapon concept. They attack via Items with
  // skill_type === "Attack" (see actor-shape.js). Return empty weapon
  // fields + a list of the attack-item UUIDs so the compose / TARGET
  // phases can build the NPC picker from the snapshot alone.
  const kind = getActorKind(actor);
  if (kind === "npc") {
    let npcAttackItems = [];
    try {
      npcAttackItems = getNpcAttackItems(actor).map((it) => Object.freeze({
        uuid: it.uuid,
        id: it.id,
        name: it.name,
        img: it.img ?? null,
      }));
    } catch (e) {
      warn("buildWeaponBundle: getNpcAttackItems threw", e);
    }
    return {
      actorKind: "npc",
      weapon: null,
      offWeapon: null,
      canTwoWeaponFight: false,
      thirdWeapon: null,
      canTripleAttack: false,
      flailTwinWeapon: null,
      canFlailTwinAttack: false,
      npcAttackItems: Object.freeze(npcAttackItems),
      virtualAttacks: Object.freeze([]),
    };
  }

  let weapon = null;
  let offWeapon = null;
  try { weapon = resolveAttackerWeapon(actor, { which: "main" }); }
  catch (e) { warn("buildWeaponBundle: main resolve threw", e); weapon = null; }
  try { offWeapon = resolveAttackerWeapon(actor, { which: "off" }); }
  catch (e) { warn("buildWeaponBundle: off resolve threw", e); offWeapon = null; }

  // Spider's Web (HFA Weaponmaster Heroic): a lone melee flail may attack twice under the
  // two-weapon rules (mode "two-weapon-flail", weighted-rules.js). Judged on the HELD
  // weapons, before the TWF block below re-points offWeapon and before empty hands become
  // unarmed strikes (an unarmed strike is not "another weapon"). The armor slot counts.
  let flailTwinWeaponProfile = null;
  try { flailTwinWeaponProfile = resolveFlailTwinWeapon(actor, { mainWeapon: weapon, offWeapon }); }
  catch (e) { warn("buildWeaponBundle: Spider's Web resolve threw", e); flailTwinWeaponProfile = null; }

  let unarmedMain = null;
  let unarmedOff = null;
  try {
    if (!weapon) unarmedMain = resolveUnarmedStrike(actor, "main");
    if (!offWeapon) unarmedOff = resolveUnarmedStrike(actor, "off");
  } catch (e) { warn("buildWeaponBundle: unarmed resolve threw", e); }

  let canTwoWeaponFight = false;
  let twoWeaponSolo = false;
  try {
    // Eligibility = the base RAW rule + any data grants the actor's AEs author.
    // A soloWeapon grant (Double Arrow: lone bow) sets the SECOND attack to use
    // the same weapon, so we adopt the returned `off` as the off-hand and flag
    // `twoWeaponSolo` so the picker can present it as "attack twice with one
    // weapon" rather than a confusing "Weapon → Weapon" dual entry.
    const rules = [BASE_TWO_WEAPON_RULE, ...actorTwoWeaponGrants(actor)];
    let ev = evaluateTwoWeaponRules(weapon, offWeapon, rules);
    // Empty hands are weapons too (unarmed strike), so they can pair up. Judged after the
    // held weapons alone: a lone-weapon grant (Double Arrow) must still see an empty off hand.
    if (!ev.ok && (!weapon || !offWeapon)) {
      const armedRules = rules.filter((r) => !r.soloWeapon);
      ev = evaluateTwoWeaponRules(weapon ?? unarmedMain, offWeapon ?? unarmedOff, armedRules);
    }
    canTwoWeaponFight = ev.ok;
    twoWeaponSolo = !!ev.solo;
    if (ev.ok && ev.off) offWeapon = ev.off;
  } catch (e) { warn("buildWeaponBundle: canTwoWeaponFight threw", e); }

  // Virtual (AE-synthesised) attacks and Versatile (real, unequipped weapon)
  // attacks share ONE array, because `virtual:<i>` is the established weapon-mode
  // token and both compose-action and the TARGET handler index straight into it.
  // Keeping a single list means the index can't drift between picker and handler;
  // the picker splits them into separate SECTIONS on `hand === "versatile"` while
  // still emitting the shared index.
  let virtualAttacks = Object.freeze([]);
  try {
    const merged = [...resolveVirtualAttacks(actor), ...resolveVersatileWeapons(actor), ...resolveCreatureAttacks(actor)];   // Tamer: the stock's creature attacks
    virtualAttacks = Object.freeze(merged.map((v, i) => Object.freeze({ ...v, virtualIndex: i })));
  } catch (e) { warn("buildWeaponBundle: virtual/versatile resolve threw", e); }

  // Multi-attack grant for the MAIN-hand weapon (see actorMultiAttackGrant).
  let multiAttack = null;
  try { multiAttack = weapon ? actorMultiAttackGrant(actor, weapon) : null; }
  catch (e) { warn("buildWeaponBundle: multi-attack resolve threw", e); multiAttack = null; }

  // Triple Slash: the weapon worn in the ARMOR slot, and whether all three may attack (one
  // swing each, two-weapon rules). Judged on the worn items' DATA (shared/hand-slots.js).
  let thirdWeapon = null;
  let canTripleAttack = false;
  try {
    const third = resolveArmorSlotWeapon(actor);
    if (third && weapon && offWeapon) {
      canTripleAttack = canWieldInArmorSlot(actor, wornItem(actor, "armorHand"),
        { main: wornItem(actor, "main"), off: wornItem(actor, "off") });
    }
    thirdWeapon = third;
  } catch (e) { warn("buildWeaponBundle: armor-slot weapon resolve threw", e); thirdWeapon = null; canTripleAttack = false; }

  // The empty hands' strikes, after everything that judges the HELD weapons.
  weapon = weapon ?? unarmedMain;
  offWeapon = offWeapon ?? unarmedOff;

  return { actorKind: kind, weapon, offWeapon, canTwoWeaponFight, twoWeaponSolo, thirdWeapon, canTripleAttack,
    flailTwinWeapon: flailTwinWeaponProfile, canFlailTwinAttack: !!flailTwinWeaponProfile, multiAttack: multiAttack ? Object.freeze(multiAttack) : null, npcAttackItems: Object.freeze([]), virtualAttacks };
}

// The weapon worn in the ARMOR slot (Triple Slash, shared/equipped-gear.js "armorHand"), as a
// weapon profile like the hands' (resolveAttackerWeapon). Built from the item's own props; the
// actor-level buffs are the OFF hand's (it is a second off-hand). null when nothing is there.
export function resolveArmorSlotWeapon(actor) {
  if (!actor?.items) return null;
  const item = wornItem(actor, "armorHand");
  const p = item?.system?.props ?? null;
  if (!p || String(p.item_type ?? "").toLowerCase() !== "weapon") return null;
  const A1 = String(p.rolled_atr1 ?? "").toUpperCase().trim();
  const A2 = String(p.rolled_atr2 ?? "").toUpperCase().trim();
  if (!A1 || !A2) return null;
  const live = itemAttackBonuses(actor, item, "off");
  let damageType = String(p.type_damage ?? "Physical");
  let weaponType = String(p.category ?? p.weapon_type ?? "");
  const dtOverride = String(item.flags?.[FLAG_NS]?.damageTypeOverride ?? "").trim();
  if (dtOverride) damageType = dtOverride;
  const wtOverride = String(item.flags?.[FLAG_NS]?.weaponTypeOverride ?? "").trim();
  if (wtOverride) weaponType = wtOverride;
  return Object.freeze({
    hand: "armor",
    name: String(item.name ?? "Weapon"),
    A1, A2,
    checkBonus: live?.checkBonus ?? (Number(p.check_bonus ?? 0) || 0),
    damageBonus: live?.damageBonus ?? (Number(p.damage_bonus ?? 0) || 0),
    damageType,
    range: String(p.weapon_range ?? "Melee"),
    weaponType,
    canMeleeFlying: attackerCanMeleeFlying(actor, weaponType),
    imageUrl: item.img ?? null,
    uuid: item.uuid ?? null,
    skillTarget: String(p.skill_target ?? "").trim(),
    descriptionHtml: withAdaptedKeywordHtml(p.description ?? "", item),
    actionKeywords: withAdaptedKeyword(p.action_keywords ?? "", item),
    weighted: actorGrantedWeaponKeywords(actor).includes("weighted"),
    defenseTargetType: actorAttacksTargetMagicDefense(actor)
      ? "mdef"
      : String(p.defense_target_type ?? "").trim().toLowerCase(),
  });
}

function snapshotAttributes(actor) {
  return Object.freeze({
    DEX: attrDieSize(actor, "DEX"),
    INS: attrDieSize(actor, "INS"),
    MIG: attrDieSize(actor, "MIG"),
    WLP: attrDieSize(actor, "WLP"),
  });
}

// Director-owned snapshot. Takes a DirectorCombatant (live tokenDoc + actorDoc
// refs) and produces the same frozen shape that snapshotCombatant returns.
// This is what TurnStart calls in the dCombat path.
export function snapshotDirectorCombatant(dc) {
  try {
    if (!dc) { warn("snapshotDirectorCombatant: null combatant"); return null; }
    const tokenDoc = dc.tokenDoc;
    const actor = dc.actorDoc;
    if (!tokenDoc) { warn("snapshotDirectorCombatant: combatant missing tokenDoc", dc.id); return null; }
    if (!actor) { warn("snapshotDirectorCombatant: combatant missing actor", dc.id); return null; }
    return Object.freeze({
      // dCombatantId — the director's combatant id (NOT a Foundry combatant)
      combatantId: dc.id,
      tokenId: tokenDoc.id,
      tokenUuid: tokenDoc.uuid,
      actorId: actor.id,
      actorUuid: actor.uuid,
      name: actor.name ?? dc.name ?? "Unknown",
      tokenImg: tokenDoc.texture?.src ?? tokenDoc.img ?? actor.img ?? null,
      disposition: dc.disposition ?? tokenDoc.disposition ?? 0,
      hp: readPropNum(actor, ["current_hp", "hp"]),
      maxHp: readPropNum(actor, ["max_hp"]),
      mp: readPropNum(actor, ["current_mp", "mp"]),
      maxMp: readPropNum(actor, ["max_mp"]),
      defense: readPropNum(actor, ["defense", "current_def", "def"]),
      magicDefense: readPropNum(actor, ["magic_defense", "current_mdef", "mdef"]),
      attributes: snapshotAttributes(actor),
      // Default fumble threshold per RAW: a Fumble is two 1s. Per-actor
      // override via `fumble_threshold` (the highest die value that still
      // counts as a fumbled die — both dice must be ≤ threshold).
      fumbleThreshold: readPropNum(actor, ["fumble_threshold"], 1),
      // Action-gating debuffs (Frightened/Silence/Confused/Disarmed/Berserk) →
      // frozen Array<{label, reason}>; the Octopath menu greys + red-stamps these.
      blockedActions: snapshotBlockedActions(actor),
      // Per-skill exemptions from those gates (skill tag ignore_gating_<ae>) —
      // the menu keeps the blade open and narrows the picker to these skills.
      gatingExemptions: snapshotGatingExemptions(actor),
      // Intent-filter set (`disable_action_intent`) — the compose-action pickers
      // re-apply it per-entry (hide aid/neutral spells/skills). See Charm/Domination.
      disabledActionIntents: snapshotDisabledActionIntents(actor),
      // Boss Ultima economy — isBoss / ultimaPoints / dominancePoints /
      // isDominating. Drives the boss-only "Ultima" Octopath page.
      ...snapshotUltimaBundle(actor),
      ...buildWeaponBundle(actor),
      weightedUsed: snapshotWeightedUsed(tokenDoc.uuid ?? actor.id),
    });
  } catch (e) {
    warn("snapshotDirectorCombatant threw", e);
    return null;
  }
}

// Snapshot the active combatant. Captures token + actor identity + a few
// numeric props so state bodies don't have to refetch.
//
// Legacy path: reads `combat.combatant` directly (Foundry Combat doc).
// Used only in the manual-fallback start path (no payload, no PREP).
export function snapshotCombatant(combat) {
  try {
    const combatant = combat?.combatant ?? null;
    if (!combatant) { warn("snapshotCombatant: no current combatant"); return null; }
    const token = combatant.token;
    const actor = combatant.actor;
    if (!token) { warn("snapshotCombatant: combatant has no token", combatant.id); return null; }
    if (!actor) { warn("snapshotCombatant: combatant has no actor", combatant.id); return null; }

    return Object.freeze({
      combatantId: combatant.id,
      tokenId: token.id,
      tokenUuid: token.uuid,
      actorId: actor.id,
      actorUuid: actor.uuid,
      name: actor.name ?? "Unknown",
      tokenImg: token.texture?.src ?? token.img ?? actor.img ?? null,
      disposition: token.disposition ?? 0,
      hp: readPropNum(actor, ["current_hp", "hp"]),
      maxHp: readPropNum(actor, ["max_hp"]),
      mp: readPropNum(actor, ["current_mp", "mp"]),
      maxMp: readPropNum(actor, ["max_mp"]),
      defense: readPropNum(actor, ["defense", "current_def", "def"]),
      magicDefense: readPropNum(actor, ["magic_defense", "current_mdef", "mdef"]),
      attributes: snapshotAttributes(actor),
      fumbleThreshold: readPropNum(actor, ["fumble_threshold"], 1),
      blockedActions: snapshotBlockedActions(actor),
      // Per-skill exemptions from those gates (skill tag ignore_gating_<ae>) —
      // the menu keeps the blade open and narrows the picker to these skills.
      gatingExemptions: snapshotGatingExemptions(actor),
      // Intent-filter set (`disable_action_intent`) — the compose-action pickers
      // re-apply it per-entry (hide aid/neutral spells/skills). See Charm/Domination.
      disabledActionIntents: snapshotDisabledActionIntents(actor),
      // Boss Ultima economy — see snapshotDirectorCombatant.
      ...snapshotUltimaBundle(actor),
      ...buildWeaponBundle(actor),
    });
  } catch (e) {
    warn("snapshotCombatant threw", e);
    return null;
  }
}

// AE-driven target self-defense. Walks a potential target's active
// effects, collects every change row whose `key === "cannot_be_targeted_by"`,
// and returns a list of blocks each describing what attack types the
// target is protected from. Mirrors getCannotTargetReasons but reads
// from the TARGET side (vs Vanish reading the attacker side).
//
// Each AE may declare multiple ranges in one row (comma-separated). The
// canonical values are "melee", "ranged", "any" (for "spell" etc. add
// later as needed). The AE's name surfaces as the picker overlay reason
// — Cover writes "Covered", future Out-of-Sight skills would write
// "Hidden", etc.
//
// Returns Array<{ aeName: string, ranges: Set<string> }> — empty when
// no blocks apply. Caller (applyAttackRangeGate) checks whether the
// attacker's weapon range matches any block's `ranges` set.
export function getTargetSideBlocks(actor) {
  const out = [];
  for (const ae of enumerateLiveEffects(actor)) {
    const changes = ae?.changes ?? [];
    const ranges = new Set();
    let bypass = "";
    for (const ch of changes) {
      // `cannot_be_targeted_by_unless` — the block's EXCEPTION clause, evaluated
      // against the ATTACKER at gate time (see applyAttackRangeGate). It is the
      // one thing the block vocabulary could not previously express, and its
      // absence is why the melee-vs-Flying rule had to be a bespoke engine branch
      // instead of a block row: "cannot be melee'd" was sayable, "…unless the
      // attacker is airborne too" was not. With it, the next conditional-reach
      // rule (burrowed, submerged, ethereal, high ground) is pure authoring.
      if (ch?.key === "cannot_be_targeted_by_unless") {
        const f = String(ch.value ?? "").trim();
        if (f) bypass = bypass ? `(${bypass}) || (${f})` : f;
        continue;
      }
      if (ch?.key !== "cannot_be_targeted_by") continue;
      const raw = String(ch.value ?? "").trim().toLowerCase();
      if (!raw) continue;
      for (const r of raw.split(/[\s,]+/)) {
        const trimmed = r.trim();
        if (trimmed) ranges.add(trimmed);
      }
    }
    if (ranges.size) {
      out.push({
        aeName: String(ae.name ?? "").trim() || "Blocked",
        ranges,
        bypass,
      });
    }
  }
  // The melee-vs-Flying rule, synthesised rather than authored. It is a UNIVERSAL
  // rule — every Flying creature has it — so it stays engine-guaranteed: pushing it
  // out to 29 authored carriers would mean one missed row = a flyer that can be
  // melee'd, and every future Flying grant would have to remember the boilerplate.
  // But it now travels the SAME path as an authored block (one loop, one reason
  // string, one bypass evaluation) instead of a parallel `if`. That also keeps the
  // bypass vocabulary exercised by a shipping rule — an unused seam is a fiction.
  if (targetIsFlying(actor)) {
    out.push({
      aeName: "Flying",
      ranges: new Set(["melee"]),
      bypass: "ATTACKER_IS_FLYING || CAN_REACH_FLYING",
    });
  }
  return out;
}

// AE-driven FORCED-INCLUSION taunt — the INVERSE of getTargetSideBlocks. Walks a
// potential target's active effects, collects every change row whose
// `key === "must_be_targeted_by"`, and returns the attack ranges for which the
// bearer FORCES an attacker to include it as one of the targets (the FU "must
// include X as one of your targets" effect — Apple o' Archer's taunt). Unlike
// `cannot_be_targeted_by` (which EXCLUDES the bearer from the pool), this makes
// the bearer a MANDATORY member of any matching attack's target set while leaving
// spare multi-target slots free for other creatures. Range grammar
// ("melee"/"ranged"/"any"), comma-multi, and AE-name-as-reason mirror
// getTargetSideBlocks exactly, so its sibling collectForcedIncludeTargets can
// reuse the same weapon-range match + greyed-overlay reason label.
//
// Returns Array<{ aeName: string, ranges: Set<string> }> — empty when none apply.
// NOTE: read on the TAUNTER side; the ATTACKER-side Super-Armor bypass
// (ignore_action_gating) is applied in collectForcedIncludeTargets, which has the
// acting creature, mirroring how getMustTargetReasons early-outs for the attacker.
export function getTargetSideForcedInclude(actor) {
  const out = [];
  for (const ae of enumerateLiveEffects(actor)) {
    // Source-equipped safety-net: an aura stamped with a source gear item
    // (flags[NS].sourceItemId) is only live while that item is equipped. Guards
    // against a stale aura left behind when the gear was unequipped OUT of combat,
    // where the unequip reaction can't fire (no director) — so the taunt vanishes
    // the moment the item comes off, reaction or not.
    const srcId = ae?.flags?.[FLAG_NS]?.sourceItemId;
    if (srcId) {
      const src = actor?.items?.get?.(srcId);
      if (src && src.system?.props?.isEquipped !== true) continue;
    }
    const ranges = new Set();
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "must_be_targeted_by") continue;
      const raw = String(ch.value ?? "").trim().toLowerCase();
      if (!raw) continue;
      for (const r of raw.split(/[\s,]+/)) {
        const trimmed = r.trim();
        if (trimmed) ranges.add(trimmed);
      }
    }
    // Symbol of Enmity: attacks and offensive spells of any range ("offensive"), only while the bearer is in Crisis.
    if (ae?.flags?.[FLAG_NS]?.symbol?.key === "enmity" && !ae.disabled) {
      const cur = Number(actor?.system?.props?.current_hp) || 0;
      if (cur > 0 && cur <= crisisThreshold(actor)) ranges.add("offensive");
    }
    if (ranges.size) {
      out.push({ aeName: String(ae.name ?? "").trim() || "Must be targeted", ranges });
    }
  }
  return out;
}

// ── Live-effect enumeration — ONE reader for every AE-change gate ────────────
// `actor.effects` holds only actor-STAMPED AEs; an item-owned `transfer:true`
// template lands in `actor.appliedEffects` instead (already filtered for
// disabled/suppressed). Ten readers in this file walk an actor's effects looking
// for one change key, and they had drifted into two camps: seven read
// appliedEffects, three (getTargetSideBlocks / getTargetSideForcedInclude /
// getCannotTargetReasons) read `actor.effects` only — so a block authored on a
// gear item's transfer AE was INVISIBLE to exactly the three target-side gates.
// Nothing was broken in the corpus (all 15 authored block rows sit on stamped
// AEs), but the equipment policy REQUIRES gear behavior to live on a carried
// `transfer:true` AE, so the first policy-compliant "shield that can't be
// targeted at range" would have been a silent no-op.
//
// Widening alone would have been wrong: appliedEffects includes an UNEQUIPPED
// item's transfer AE (CSB has no equip-driven isSuppressed), which is why the
// flying exception always paired its read with a dormancy check. This pairs the
// two permanently, so the widening can't arm a mis-gate.
function enumerateLiveEffects(actor) {
  let effs = [];
  try {
    if (actor?.appliedEffects) effs = Array.from(actor.appliedEffects);
    else if (actor?.effects?.contents) effs = actor.effects.contents;
    else if (actor?.effects) effs = Array.from(actor.effects);
  } catch (e) {
    warn("enumerateLiveEffects: effect enumeration threw", e);
    return [];
  }
  return effs.filter((ae) => ae && !ae.disabled && !gearCarrierDormant(ae));
}

// ── Flying targeting rule (RAW Core: a Flying creature can't be reached by melee) ──
// Flying is a CONFIG status effect (not a hub AE), so we read the STATUS directly
// — kept deliberately separate from the generic cannot_be_targeted_by block system
// (Cover etc.) so the two never cross-interfere. The status id is resolved once by
// name from CONFIG.statusEffects.
let _flyingStatusId;
function flyingStatusId() {
  if (_flyingStatusId !== undefined) return _flyingStatusId;
  const entry = (CONFIG.statusEffects ?? []).find(
    (s) => String(s.name ?? s.label ?? "").trim().toLowerCase() === "flying"
  );
  _flyingStatusId = entry?.id ?? null;
  return _flyingStatusId;
}

// True if `actor` currently carries the Flying status. CSB custom statuses apply
// as an AE NAMED "Flying" but DON'T populate the AE's statuses[] with the status
// id (unlike core-Foundry statuses), and actor.statuses misses it — so we match
// by the status id (core path) OR by the AE name "Flying" (the CSB path).
export function targetIsFlying(actor) {
  if (!actor) return false;
  // Forced landing (Dragontrap Bow; RAW: a flyer loses flight until the end of the
  // round when forced down / after Vulnerable damage). A "Grounded" AE carries a
  // `flying_grounded` change that temporarily SUPPRESSES Flying — the underlying
  // Flying status is left intact and resumes automatically when the Grounded AE is
  // swept at round_end (lifetimeMode "round_end"). Symmetric with the attacker-side
  // can_target_flying_with exception. appliesEffects → sees applied/transfer AEs and
  // skips disabled ones.
  const effs = actor.appliedEffects ?? actor.effects?.contents ?? actor.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if ((ae.changes ?? []).some((ch) => ch?.key === "flying_grounded")) return false;
  }
  const id = flyingStatusId();
  if (id && actor.statuses?.has?.(id)) return true;
  // Fallback scan over the SAME `effs` list (appliedEffects), not `actor.effects`
  // — an item-owned `transfer:true` AE named "Flying" (Sylph / Valor / Pakopon
  // grant it that way) never lands in `actor.effects`, so the old actor-stamped
  // read saw those carriers as grounded the moment the status-id lookup came up
  // empty. Every authored Flying AE currently also carries the status id, so this
  // widens nothing on current content — it removes the silent single point of
  // failure.
  return effs.some((e) => !e?.disabled && (
    (id && e.statuses?.has?.(id)) ||
    String(e.name ?? "").trim().toLowerCase() === "flying"
  ));
}

// True if the AE change's owning item is GEAR that isn't currently equipped —
// in which case the rule it carries is dormant. A raw AE change (e.g.
// `can_target_flying_with`, `cannot_be_targeted_by`) can't self-gate via a
// `${isEquipped ? ...}$` value (these keys aren't CSB label props, so that formula
// is never evaluated), so equip-gating for GEAR carriers lives here instead.
// Fail-open for non-gear carriers (a skill item like Psychokinesis has no
// item_type) so always-on passives are unaffected. Mirrors containerReactionInPlay.
//
// Shared by every reader that enumerates appliedEffects (see enumerateLiveEffects)
// — it was originally private to the melee-vs-Flying exception, but the moment a
// target-side reader started seeing item-owned transfer AEs it needed the same
// equip gate, and a second copy of this rule is a second place to get it wrong.
const _FLYING_EXCEPTION_GEAR_TYPES = new Set(["accessory", "armor", "weapon", "shield"]);
function gearCarrierDormant(ae) {
  const item = ae?.parent?.documentName === "Item" ? ae.parent : null;
  const itemType = String(item?.system?.props?.item_type ?? "").toLowerCase();
  if (!_FLYING_EXCEPTION_GEAR_TYPES.has(itemType)) return false; // non-gear → always live
  return item?.system?.props?.isEquipped !== true;               // gear → dormant unless equipped
}

// True if `actor` carries a melee-vs-Flying EXCEPTION covering a weapon of
// `weaponType` — Psychokinesis (skill): melee arcane/sword may target Flying;
// Jumping Boots (accessory): any weapon, while equipped. Reads
// `can_target_flying_with` AE changes — the SYMMETRIC counterpart of the
// `cannot_be_targeted_by` block (getTargetSideBlocks) — so blocks AND exceptions
// are both AE-change-driven and compose with AE suppression. The value is a
// comma-list of weapon categories (empty = any melee weapon). Reads
// `appliedEffects` so an always-on (transfer:true) passive AE is seen; a GEAR
// carrier is additionally equip-gated (gearCarrierDormant).
export function attackerCanMeleeFlying(actor, weaponType) {
  const cat = String(weaponType ?? "").trim().toLowerCase();
  // the weapon's own category plus what it also counts as (weapon-alias.js: Blade Adept's melee dagger = sword too,
  // so Psychokinesis' "sword" exception covers it). This check is about melee attacks.
  const mine = [cat, ...aliasCategories(actor, cat, "melee")];
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if (gearCarrierDormant(ae)) continue;
    for (const ch of (ae.changes ?? [])) {
      if (ch?.key !== "can_target_flying_with") continue;
      const cats = String(ch.value ?? "").split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (cats.length === 0 || mine.some((c) => cats.includes(c))) return true;
    }
  }
  return false;
}

// True if `actor` carries a live `attacks_target_mdef` AE change — "all your
// attacks deal Magic Damage" (Arcane Earring). Makes every weapon Attack the
// actor performs resolve vs Magic Defense, whatever the weapon's own
// `defense_target_type` says. Same enumeration + equip gate as the Flying
// exception above (a GEAR carrier is dormant unless equipped).
export function actorAttacksTargetMagicDefense(actor) {
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if (gearCarrierDormant(ae)) continue;
    if ((ae.changes ?? []).some((ch) => ch?.key === "attacks_target_mdef")) return true;
  }
  return false;
}

// Values of every LIVE AE change with key `key` on `actor` — the generic reader
// for raw rule keys (the same enumeration + gear equip gate the readers above
// use). Empty array = the actor carries no live instance of the rule.
export function actorLiveRuleValues(actor, key) {
  const out = [];
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if (gearCarrierDormant(ae)) continue;
    for (const ch of (ae.changes ?? [])) if (ch?.key === key) out.push(String(ch.value ?? ""));
  }
  return out;
}

// ── Grapple rules (Luchador set) ────────────────────────────────────────────
// Three rule keys a grappler's gear/set AEs carry (equip-gated like every other
// rule key read through actorLiveRuleValues):
//   grapple_max         how many creatures this actor may hold at once (highest
//                       value wins). No rule = no cap — the monster grabs
//                       (Roper's four-target Tentacle) stay as they were.
//   grapple_escape_dl   the DL a creature this actor holds must beat to break
//                       free (highest wins; default 10, the Grappled journal).
//   disable_action_while_grappling   "N:Label,Label" — block those turn
//                       actions while this actor holds N or more creatures
//                       (read by getBlockedActionLabels below).
const _ruleNums = (actor, key) => actorLiveRuleValues(actor, key).map((v) => Number(v)).filter(Number.isFinite);
export function grappleHoldCount(actor) {
  if (!actor?.uuid) return 0;
  return tokensGrappledBy({ actorUuid: actor.uuid }).length;
}
export function grappleHoldCap(actor) {
  const vals = _ruleNums(actor, "grapple_max");
  return vals.length ? Math.max(0, ...vals) : Infinity;
}
export function grappleEscapeDl(grapplerActor) {
  const vals = _ruleNums(grapplerActor, "grapple_escape_dl");
  return vals.length ? Math.max(10, ...vals) : 10;
}
// The escape DL a GRAPPLED actor faces (its grappler's rule; 10 when free or
// unknown). Published for skill-formulas' GRAPPLE_ESCAPE_DL (it cannot import
// this module — snapshot.js imports it).
export function escapeDlFacing(actor) {
  const by = grapplerOf(actor);
  if (!by) return 10;
  let g = null;
  try {
    g = (by.tokenUuid ? globalThis.fromUuidSync?.(by.tokenUuid)?.actor : null)
      ?? (by.actorUuid ? globalThis.fromUuidSync?.(by.actorUuid) : null) ?? null;
  } catch (_) { g = null; }
  return g ? grappleEscapeDl(g) : 10;
}
try { globalThis.__fuGrappleEscapeDlFacing = escapeDlFacing; } catch (_e) { /* noop */ }
// "N:Label,Label" rows → labels blocked at the actor's current hold count.
function grappleLockoutLabels(raw, holdCount) {
  const m = /^\s*(\d+)\s*:\s*(.*)$/.exec(String(raw ?? ""));
  if (!m || holdCount < Number(m[1])) return [];
  return m[2].split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

// True if any TARGET of the action carries a live `deny_crit_opportunity` rule —
// "critical successes on attacks and offensive spells that include you among
// their targets do not generate opportunities" (Armor of Heroes). Read once at
// RESOLVE, where the Opportunity window is stamped.
export function anyTargetDeniesCritOpportunity(ar) {
  const rows = Array.isArray(ar?.perTargetResults) && ar.perTargetResults.length ? ar.perTargetResults : (ar?.targets ?? []);
  for (const r of rows) {
    const uuid = r?.actorUuid ?? null;
    if (!uuid) continue;
    let actor = null;
    try { actor = globalThis.fromUuidSync?.(uuid) ?? null; } catch (_) { actor = null; }
    if (actor && actorLiveRuleValues(actor, "deny_crit_opportunity").length) return true;
  }
  return false;
}

// The attacker-side twin: the ACTING creature carries a live
// `deny_own_crit_opportunity` rule — "critical successes by these attacks do not
// generate any Opportunity" (Sonic Blow's marker). Read at the same RESOLVE stamp.
export function attackerDeniesOwnCritOpportunity(ar) {
  // A carrier attack whose crits grant none (carrier-attack.js: Sonic Blow).
  if (ar?.weapon?.noCritOpportunity === true) return true;
  const uuid = ar?.attackerActorRef ?? ar?.attacker?.actorUuid ?? null;
  if (!uuid) return false;
  let actor = null;
  try { actor = globalThis.fromUuidSync?.(uuid) ?? null; } catch (_) { actor = null; }
  return !!(actor && actorLiveRuleValues(actor, "deny_own_crit_opportunity").length);
}

// ── Versatile weapons ────────────────────────────────────────────────────────
// The `Versatile` keyword (Keyword Repository RJqcUnjSTQeMiA7Z): "This ability can
// be used even if you don't have this item equipped." Realised as its OWN system
// rather than as a free-action grant: a Versatile weapon simply always appears in
// the Attack weapon list, equipped or not, and the weapon's linked `_skill` then
// branches on USED_WEAPON_IS_EQUIPPED to pick which version of its rider applies
// (Man Catcher: guaranteed Snared when worn, Snipe 15 when thrown from the bag).
//
// Only UNEQUIPPED ones are synthesised here — an equipped Versatile weapon is
// already the main/off hand and would otherwise be listed twice.
//
// The profile is built from the ITEM'S OWN props, not the actor's per-hand CSB
// derivations (weapon1_mod & co. exist only for a worn weapon), so it mirrors
// buildPseudoWeaponFromNpcAttack — including carrying the real `uuid`, which is
// what lets weaponReactionInPlay attribute on-hit rows and lets Trick's
// carrier-scoped inversion recognise the swing.
//
// Versatile is declared on the linked `_skill`, and BOTH forms count:
//
//   system.props.versatile   — the sheet checkbox. Preferred for authoring, but
//                              it only exists once `versatile` is a registered
//                              template FIELD, which cannot be added by script
//                              (CSB registers raw-added dynamic-table COLUMNS but
//                              not raw-added top-level fields — verified, the
//                              input never renders). It has to be added through
//                              the in-game CSB template editor.
//   flags.<ns>.versatile     — the durable form. A prop the template does not
//                              define as a field is STRIPPED by reloadTemplate
//                              (reference_csb_reload_template_after_column_surgery),
//                              so until the checkbox is registered the flag is
//                              what actually survives a template reload.
//
// Reading both means authoring can move to the checkbox the moment it exists
// without a migration, and nothing silently goes dead in the meantime.
export function skillDeclaresVersatile(skillItem) {
  return skillItem?.system?.props?.versatile === true
      || skillItem?.flags?.[FLAG_NS]?.versatile === true;
}

export function actorHasVersatileSkillFor(actor, weaponItem) {
  if (!actor || !weaponItem) return false;
  for (const it of (actor.items?.contents ?? [])) {
    if (String(it.system?.container ?? "") !== weaponItem.id) continue;
    if (skillDeclaresVersatile(it)) return true;
  }
  return false;
}

export function resolveVersatileWeapons(actor) {
  if (!actor) return Object.freeze([]);
  const out = [];
  try {
    for (const item of (actor.items?.contents ?? [])) {
      const p = item.system?.props ?? {};
      if (String(p.item_type ?? "").toLowerCase() !== "weapon") continue;
      if (p.isEquipped === true) continue;                       // already a hand
      if (!actorHasVersatileSkillFor(actor, item)) continue;
      const A1 = String(p.rolled_atr1 ?? "").toUpperCase().trim();
      const A2 = String(p.rolled_atr2 ?? "").toUpperCase().trim();
      if (!A1 || !A2) continue;                                  // unusable profile
      const weaponType = String(p.weapon_type ?? p.category ?? "");
      out.push(Object.freeze({
        hand: "versatile",
        virtualIndex: -1,                 // assigned by buildWeaponBundle
        name: String(item.name ?? "Weapon"),
        A1, A2,
        checkBonus: Number(p.check_bonus ?? 0) || 0,
        damageBonus: Number(p.damage_bonus ?? 0) || 0,
        damageType: String(p.type_damage ?? "Physical"),
        range: String(p.weapon_range ?? p.skill_range ?? "Melee"),
        weaponType,
        canMeleeFlying: attackerCanMeleeFlying(actor, weaponType),
        imageUrl: item.img ?? null,
        uuid: item.uuid ?? null,
        // As authored — see the weapon snapshot's skillTarget note above.
        skillTarget: String(p.skill_target ?? "").trim(),
        descriptionHtml: withAdaptedKeywordHtml(p.description ?? "", item),
        actionKeywords: withAdaptedKeyword(p.action_keywords ?? "", item),
        weighted: actorGrantedWeaponKeywords(actor).includes("weighted"),
        defenseTargetType: String(p.defense_target_type ?? "").trim().toLowerCase(),
      }));
    }
  } catch (e) { warn("resolveVersatileWeapons threw", e); }
  return Object.freeze(out);
}

// True if an attack made with `weaponUuid` has its hit rule INVERTED — the
// `Trick` keyword (Keyword Repository 1v5xrozP0fHlnjQj: "an accuracy check result
// LOWER than the target's defense counts as a hit"). Reads `invert_hit_rule` AE
// changes, the same AE-change-driven shape as can_target_flying_with above.
//
// SCOPING — by CARRIER UUID, not weapon category. Trick Dagger and Jur are both
// Daggers and can be wielded together, so a category-scoped grant would silently
// invert the OTHER dagger's attacks too. `ae.parent` is the carrier Item for a
// transfer AE (see gearCarrierDormant), so a GEAR carrier inverts only the
// attacks actually made with ITSELF — which also makes the equip check redundant
// (an unequipped weapon is never the used weapon). A NON-GEAR carrier (a class
// skill granting Trick) has no weapon to match, so it applies to every attack.
export function attackerHitRuleInverted(actor, weaponUuid) {
  const used = String(weaponUuid ?? "").trim();
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    if (!(ae.changes ?? []).some((ch) => ch?.key === "invert_hit_rule")) continue;
    const item = ae?.parent?.documentName === "Item" ? ae.parent : null;
    const itemType = String(item?.system?.props?.item_type ?? "").toLowerCase();
    if (!_FLYING_EXCEPTION_GEAR_TYPES.has(itemType)) return true;  // non-gear → every attack
    if (used && item?.uuid === used) return true;                  // gear → only its own swings
  }
  return false;
}

// Range-class attack gate — the Melee/Ranged axis, which `disable_action` cannot
// express. GATEABLE_ACTION_LABELS below covers turn-action TYPES (Attack, Spell,
// Guard…), but a melee Attack and a ranged Attack are both the *Attack* action, so
// a range restriction is a separate dimension. Two hub conditions need exactly
// this: Snared ("Prevents the use of 【Melee】actions") and Obscure ("Prevents the
// uses of 【Range】action"), both of which shipped inert because there was nothing
// to carry them.
//
// AE change key `disable_attack_range`, value = comma-list of melee|ranged (an
// empty value blocks BOTH, i.e. no attacking at all). Returns the blocking AE's
// NAME so the caller can say *why* the attack was refused, or null when allowed —
// mirroring getBlockedActionLabels' reason strings.
export function attackRangeBlockedBy(actor, range) {
  const r = String(range ?? "").trim().toLowerCase();
  // Mirrors the isMelee / isRanged classification in state-handlers' payload build.
  const cls = /ranged|distance/.test(r) ? "ranged" : /melee/.test(r) ? "melee" : null;
  if (!cls) return null;
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
  for (const ae of effs) {
    if (ae?.disabled) continue;
    for (const ch of (ae.changes ?? [])) {
      if (ch?.key !== "disable_attack_range") continue;
      const list = String(ch.value ?? "").split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (list.length === 0 || list.includes(cls)) return String(ae.name ?? "A condition");
    }
  }
  return null;
}

// Canonical turn-action labels an action-gating debuff can block. Mirrors the
// Octopath menu's action set (turn-ui-manager LEGACY_PAGES). "Switch" / "Passive"
// are menu navigation, not real actions, so they're excluded — enable_action_only
// never blocks them.
export const GATEABLE_ACTION_LABELS = Object.freeze([
  "Attack", "Guard", "Skill", "Spell", "Item",
  "Equipment", "Study", "Hinder", "Objective",
]);
const _ACTION_LABEL_CANON = new Map(GATEABLE_ACTION_LABELS.map((l) => [l.toLowerCase(), l]));

// Static classified intent of each gateable top-level action — used by the
// `disable_action_intent` filter (the "force close by intent" gate, e.g.
// Charm/Domination). Spell / Skill / Item are MIXED (intent varies per entry)
// so they're absent here and handled per-entry instead.
const ACTION_LABEL_INTENT = Object.freeze({
  Attack: "harmful", Hinder: "harmful",
  Guard: "aid", Study: "neutral", Objective: "neutral", Equipment: "neutral",
});
// `disable_action: All` → every gateable label (Stunned / Sleep).
export function expandAllLabels(list) {
  return list.some((l) => String(l).trim().toLowerCase() === "all") ? [...GATEABLE_ACTION_LABELS] : list;
}

export function canonActionLabel(raw) {
  const k = String(raw ?? "").trim().toLowerCase();
  return _ACTION_LABEL_CANON.get(k) ?? String(raw ?? "").trim();
}

// AE-driven cap on how many creatures an action may target. The declarative
// counterpart to the action-LABEL gates above: instead of blocking a whole
// action type, it limits the BEARER's actions by target arity. Powers the
// Fatigue Advanced Debuff ("allows only single-target actions") — an AE carries
//   key "max_action_targets"  value = integer cap (Fatigue → "1")
// The MINIMUM cap across all active effects wins (two caps both apply). Returns
// { cap, reason } where reason = the source AE's name (the dim stamp); cap is
// Infinity when no AE restricts targeting. Mirrors getBlockedActionLabels' per-AE
// union — a pure change-row marker the BD reads itself, no CSB template field.
// Extra max targets on offensive spells — sum of `spell_extra_targets` AE changes
// (mode 0, plain number). A gear carrier counts only while equipped, the same rule
// as weapon_category_alias (weapon-alias.js).
const SPELL_EXTRA_GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
export function getSpellExtraTargets(actor) {
  const effects = actor?.appliedEffects ? Array.from(actor.appliedEffects) : (actor?.effects?.contents ?? []);
  let n = 0;
  for (const ae of effects) {
    if (!ae || ae.disabled) continue;
    const item = ae.parent?.documentName === "Item" ? ae.parent : null;
    const itype = String(item?.system?.props?.item_type ?? "").toLowerCase();
    if (SPELL_EXTRA_GEAR.has(itype) && item?.system?.props?.isEquipped !== true) continue;
    for (const ch of (ae.changes ?? [])) {
      if (ch?.key !== "spell_extra_targets") continue;
      const v = Number(ch.value);
      if (Number.isFinite(v) && v > 0) n += v;
    }
  }
  return n;
}

export function getMaxActionTargets(actor) {
  // Domination State ("Super Armor") — action-gating debuffs stay applied but
  // stop working. See [[domination.js]].
  if (hasIgnoreActionGating(actor)) return { cap: Infinity, reason: null };
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  let cap = Infinity;
  let reason = null;
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "max_action_targets") continue;
      const v = Number(ch.value);
      if (Number.isFinite(v) && v < cap) {
        cap = v;
        reason = String(ae?.name ?? "").trim() || "Restricted";
      }
    }
  }
  return { cap, reason };
}

// Is an action inherently MULTI-target, judged from its skill_target text
// ("All Enemy", "Up to three creatures", "Multi (x)", "Two creatures")? Text-only
// (no formula resolver) — used by the Fatigue picker gate to decide whether the
// max_action_targets cap blocks this action. Conservative: a formula-count
// "Up to [SL]" reads as multi (the action is DESIGNED multi-target). Single-target
// specs ("One Creature", "One Random …", "Self") return false.
export function skillTargetIsMulti(skillTargetText) {
  const t = String(skillTargetText ?? "").toLowerCase();
  if (!t) return false;
  if (/\ball\b|every|\bmulti\b/.test(t)) return true;
  const m = t.match(/up to\s+(\d+|\[|\w+)/);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) ? n > 1 : true;   // formula/word count ⇒ treat as multi
  }
  if (/\b(two|three|four|five|2|3|4|5)\b/.test(t)) return true;
  return false;
}

// Is an action a variable, player-count "Up to X" target ("Up to three
// creatures", "Up to [SL] enemies")? These are the ONE multi-target family the
// Fatigue cap does NOT block — instead the count is clamped to the cap (1), so
// the caster may still perform the action against a single creature. Fixed-multi
// specs (All / "Two creatures" / Multi) can't collapse to a free choice of one,
// so they stay blocked. Matches resolveTargetPlan's own `/up\s+to/i` test.
export function skillTargetIsUpTo(skillTargetText) {
  return /up\s+to/i.test(String(skillTargetText ?? ""));
}

// AE-driven turn-action gating. Walks an actor's active effects and collects
// every change row that disables turn-action type(s) — the engine seam behind
// the homebrew "action-gating" Advanced Debuffs (Frightened / Silence / Confused
// / Disarmed / Berserk). Two declarative change keys:
//
//   key "disable_action"      value = comma-list of labels to BLOCK
//                             (Frightened→Attack, Silence→Spell, Confused→Objective,
//                              Disarmed→Equipment)
//                             "All" = every GATEABLE label (Stunned, Sleep: cannot
//                             act or react; the turn itself is skipped by the
//                             status's own turn_start row)
//   key "enable_action_only"  value = comma-list of the ONLY allowed labels;
//                             every other GATEABLE label is blocked
//                             (Berserk→Attack = "disable all except Attack")
//
// Reads are UNIONed per-AE across every active effect, so two debuffs blocking
// different actions both apply and neither clobbers the other (unlike a single
// CSB-applied field would). Mirrors getTargetSideBlocks / getCannotTargetReasons:
// pure change-row markers the BD reads itself — no reliance on a CSB template
// field. Returns Map<label, reason> where reason is the source AE's name (shown
// as the red rubber-stamp over the disabled menu blade).
/**
 * The action tax (Predictable!, Iron Forest): AE change `action_mp_surcharge`, value "<Attack|Guard|Objective|Spell|Skill> <MP>"
 * (several pairs may share one value, comma-separated). Every applied AE adds; returns Map label → extra MP. Billed at the
 * RESOLVE debit (state-handlers resolveAction), even on a normally free Attack or Guard; an action the bearer cannot pay
 * the tax for is blocked (getBlockedActionLabels: the player's menu, the DECLARE backstop and the monster AI).
 */
export function actionMpSurcharges(actor) {
  const out = new Map();
  const effects = actor?.appliedEffects ? Array.from(actor.appliedEffects) : (actor?.effects?.contents ?? actor?.effects ?? []);
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "action_mp_surcharge") continue;
      for (const part of String(ch.value ?? "").split(",")) {
        const m = /^\s*([A-Za-z]+)\s+(\d+)\s*$/.exec(part);
        if (!m) continue;
        const L = canonActionLabel(m[1]);
        if (L) out.set(L, (out.get(L) ?? 0) + Number(m[2]));
      }
    }
  }
  return out;
}
/** The tax on one action: kind "Attack" / "Guard" / "Objective" / "Skill" (+ skill_type spell → "Spell"). */
export function actionMpSurchargeFor(actor, kind, skillType = "") {
  const label = kind === "Skill" ? (String(skillType).toLowerCase() === "spell" ? "Spell" : "Skill") : kind;
  return actionMpSurcharges(actor).get(canonActionLabel(label)) ?? 0;
}

export function getBlockedActionLabels(actor) {
  const out = new Map();
  // Domination State ("Super Armor") — every disable_action /
  // enable_action_only / disable_action_intent gate is inert while the bearer
  // carries the ignore_action_gating marker. The debuff AEs themselves stay
  // on (icons, durations, non-gating rows keep working).
  if (hasIgnoreActionGating(actor)) return out;
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  const splitList = (raw) => String(raw ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  const add = (label, reason) => {
    const L = canonActionLabel(label);
    if (L && !out.has(L)) out.set(L, reason);   // first source wins the stamp text
  };
  let holds = null;
  for (const ae of effects) {
    if (ae?.disabled) continue;
    const reason = String(ae?.name ?? "").trim() || "Disabled";
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key === "disable_action") {
        for (const lbl of expandAllLabels(splitList(ch.value))) add(lbl, reason);
      } else if (ch?.key === "disable_action_while_grappling") {
        holds ??= grappleHoldCount(actor);   // read once, only when a lockout row exists
        for (const lbl of grappleLockoutLabels(ch.value, holds)) add(lbl, reason);
      } else if (ch?.key === "enable_action_only") {
        const allow = new Set(splitList(ch.value).map(canonActionLabel));
        for (const lbl of GATEABLE_ACTION_LABELS) if (!allow.has(lbl)) add(lbl, reason);
      }
    }
  }

  // ── Intent filter (`disable_action_intent`) — "force close by intent" ──────
  // Default-open model: each AE may disable actions whose CLASSIFIED intent is
  // in its filter list (e.g. Charm/Domination → "aid, neutral" leaves only
  // harmful). Only the UNAMBIGUOUS static-intent top-level labels block here
  // (Guard/Study/Objective/Equipment). The mixed Spell/Skill/Item blades stay
  // OPEN — their submenu pickers dim + label the individual filtered entries
  // (shown, not hidden), matching the disabled-menu style. `snap.disabledActionIntents`
  // carries the intent→reason set the pickers re-apply per-entry.
  const disabledIntents = getDisabledActionIntents(actor);
  if (disabledIntents.size) {
    for (const [label, intent] of Object.entries(ACTION_LABEL_INTENT)) {
      if (disabledIntents.has(intent)) add(label, disabledIntents.get(intent));
    }
  }

  // ── The action tax (action_mp_surcharge): "if they can't pay, they must perform a different action" ──
  const tax = actionMpSurcharges(actor);
  if (tax.size) {
    const mp = Number(actor?.system?.props?.current_mp ?? 0) || 0;
    for (const [label, extra] of tax) if (extra > mp) add(label, `Can't pay ${extra} MP`);
  }
  return out;
}

registerBlockedActionReader(getBlockedActionLabels);

// Per-SKILL exemption from label gating — "You may perform this skill even if you
// are inflicted with Berserk" (Rumble!, Berserker Showdown). A skill opts out of
// the gate a NAMED AE imposes by carrying the skill tag
//   ignore_gating_<ae name slug>        e.g. ignore_gating_berserk
// in `skill_tags`. Only the two label gates (disable_action / enable_action_only)
// are exemptible, and a skill is exempt from a label only when it names EVERY AE
// blocking that label — Berserk + Silence on a Spell still blocks a spell tagged
// for Berserk alone. An intent-filter block (Charm) is never exempt.
//
// getBlockedActionLabels is deliberately UNCHANGED: the label stays blocked for
// every reader (ACTION_BLOCKED_<LABEL>, ActionReader, the NPC autopilot). The
// exemption is consumed only by the player menu (blade stays open, the picker is
// narrowed to the exempt skills) and the DECLARE backstop (lets exactly those
// skills through). Returns Array<{ label, reason, refs:[uuid], names:[lower] }>,
// one entry per blocked label that has at least one exempt skill.
export const GATING_EXEMPT_TAG_PREFIX = "ignore_gating_";
const _gatingSlug = (s) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const _GATING_LABEL_SKILL_TYPE = Object.freeze({ Skill: "active", Spell: "spell" });

// The LABEL gates only (disable_action / enable_action_only — not the intent
// filter), per label: the stamp reason (first AE wins, as getBlockedActionLabels)
// and the slug of EVERY AE blocking it (what an ignore_gating_<slug> exemption
// must name in full). Map<label, { reason, slugs:Set }>. Empty under Domination.
// Shared by the menu exemptions below and the reaction gate (skill-effects
// getReactionGate), so both read one definition of "which debuff blocks what".
export function getActionLabelBlockers(actor) {
  const out = new Map();
  if (!actor || hasIgnoreActionGating(actor)) return out;
  const add = (label, reason, slug) => {
    const L = canonActionLabel(label);
    if (!L) return;
    if (!out.has(L)) out.set(L, { reason, slugs: new Set() });
    out.get(L).slugs.add(slug);
  };
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  const splitList = (raw) => String(raw ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  let holds = null;
  for (const ae of effects) {
    if (ae?.disabled) continue;
    const reason = String(ae?.name ?? "").trim() || "Disabled";
    const slug = _gatingSlug(ae?.name) || "__unnamed__";
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key === "disable_action") {
        for (const lbl of expandAllLabels(splitList(ch.value))) add(lbl, reason, slug);
      } else if (ch?.key === "disable_action_while_grappling") {
        holds ??= grappleHoldCount(actor);
        for (const lbl of grappleLockoutLabels(ch.value, holds)) add(lbl, reason, slug);
      } else if (ch?.key === "enable_action_only") {
        const allow = new Set(splitList(ch.value).map(canonActionLabel));
        for (const lbl of GATEABLE_ACTION_LABELS) if (!allow.has(lbl)) add(lbl, reason, slug);
      }
    }
  }
  return out;
}

// Suppressed — "Disable Passive effects". An AE change `disable_passive` (any
// non-empty value but "0"/"false") marks the bearer; returns the first such
// AE's name as the reason, or null. WHICH passives it silences is decided by
// the reaction gate (skill-effects getReactionGate), not here. Inert under
// Domination State like every other gate.
export const DISABLE_PASSIVE_KEY = "disable_passive";
export function getPassiveSuppression(actor) {
  if (!actor || hasIgnoreActionGating(actor)) return null;
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== DISABLE_PASSIVE_KEY) continue;
      const v = String(ch.value ?? "").trim().toLowerCase();
      if (v && v !== "0" && v !== "false") return String(ae?.name ?? "").trim() || "Suppressed";
    }
  }
  return null;
}

export function getGatingExemptions(actor) {
  if (!actor || hasIgnoreActionGating(actor)) return [];
  const blockers = new Map();          // label → Set<ae slug>
  for (const [label, b] of getActionLabelBlockers(actor)) blockers.set(label, new Set(b.slugs));
  const addBlocker = (label, slug) => {
    const L = canonActionLabel(label);
    if (!L) return;
    if (!blockers.has(L)) blockers.set(L, new Set());
    blockers.get(L).add(slug);
  };
  // Intent blocks on a label can't be exempted — poison the label's set.
  const disabledIntents = getDisabledActionIntents(actor);
  for (const [label, intent] of Object.entries(ACTION_LABEL_INTENT)) {
    if (disabledIntents.has(intent)) addBlocker(label, "__intent__");
  }
  const blocked = getBlockedActionLabels(actor);
  const out = [];
  for (const [label, slugs] of blockers) {
    const wantType = _GATING_LABEL_SKILL_TYPE[label];
    if (!wantType || !blocked.has(label) || slugs.has("__intent__")) continue;
    const refs = [];
    const names = [];
    for (const it of (actor.items?.contents ?? actor.items ?? [])) {
      const p = it?.system?.props ?? {};
      if (String(p.skill_type ?? "").trim().toLowerCase() !== wantType) continue;
      const tags = new Set(String(p.skill_tags ?? "").split(/[\s,]+/)
        .map((t) => t.trim().toLowerCase().split("@")[0]).filter(Boolean));
      if (![...slugs].every((s) => tags.has(`${GATING_EXEMPT_TAG_PREFIX}${s}`))) continue;
      refs.push(it.uuid);
      names.push(String(it.name ?? "").trim().toLowerCase());
    }
    if (refs.length) out.push({ label, reason: blocked.get(label), refs, names });
  }
  return out;
}

function snapshotGatingExemptions(actor) {
  try {
    return Object.freeze(getGatingExemptions(actor).map((e) => Object.freeze({
      label: e.label, reason: e.reason, refs: Object.freeze([...e.refs]), names: Object.freeze([...e.names]),
    })));
  } catch (e) {
    warn("snapshotGatingExemptions threw", e);
    return Object.freeze([]);
  }
}

// True when a DECLARE bundle for a blocked label is one of the exempt skills.
export function isGatingExemptBundle(snap, bundle) {
  const ex = (snap?.gatingExemptions ?? []).find((e) => e?.label === bundle?.command);
  if (!ex) return false;
  const u = String(bundle?.skillUuid ?? "").trim();
  return !!u && ex.refs.includes(u);
}

// Walk an actor's active effects and collect every `disable_action_intent`
// change → Map<intent, reason> (reason = source-AE name, for the menu stamp).
// Value is a comma/space list of intents ("harmful" | "aid" | "neutral").
// Mirrors getBlockedActionLabels' per-AE union. See [[reference_disable_action_intent]].
export function getDisabledActionIntents(actor) {
  const out = new Map();
  // Domination State ("Super Armor") — intent filters (Charm-likes) are inert.
  if (hasIgnoreActionGating(actor)) return out;
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  for (const ae of effects) {
    if (ae?.disabled) continue;
    const reason = String(ae?.name ?? "").trim() || "Disabled";
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "disable_action_intent") continue;
      for (const tok of String(ch.value ?? "").split(/[\s,]+/)) {
        const t = tok.trim().toLowerCase();
        if (t && !out.has(t)) out.set(t, reason);
      }
    }
  }
  return out;
}

// Serializable form of the disabled-intent set for the frozen snapshot — the
// compose-action pickers re-apply it per-entry (dim + label) on the player
// client. Each entry { intent, reason } so the picker can stamp the source-AE
// name on the dimmed row, exactly like the disabled-menu stamp.
function snapshotDisabledActionIntents(actor) {
  try {
    return Object.freeze(
      [...getDisabledActionIntents(actor).entries()].map(
        ([intent, reason]) => Object.freeze({ intent, reason }),
      ),
    );
  } catch (e) {
    warn("snapshotDisabledActionIntents threw", e);
    return Object.freeze([]);
  }
}

// Serializable form of getBlockedActionLabels for the frozen snapshot (a Map
// can't survive the IntentChannel hop to the player client that runs the
// compose-action menu). Returns a frozen Array<{label, reason}>.
function snapshotBlockedActions(actor) {
  try {
    return Object.freeze(Array.from(getBlockedActionLabels(actor),
      ([label, reason]) => Object.freeze({ label, reason })));
  } catch (e) {
    warn("snapshotBlockedActions threw", e);
    return Object.freeze([]);
  }
}

// Re-read what the coming action depends on off the LIVE actor: the action gates,
// the weapons and the check dice. The turn snapshot is frozen at TURN_START, BEFORE
// the turn-start AE ticks and the turn_start reaction window, and DECLARE can open
// more than once inside a turn (a free Equipment action, a free weapon transform,
// an authored free skill). Left frozen, a cleansed debuff kept its action greyed,
// the Attack menu offered, and then swung, the weapon the actor no longer held, and
// a check rolled the dice of a buff that had already expired.
// DECLARE calls this on every entry; everything else on the snapshot is kept as-is.
export function refreshTurnSnapshot(snap, actor) {
  if (!snap || !actor) return snap;
  return Object.freeze({
    ...snap,
    blockedActions: snapshotBlockedActions(actor),
    gatingExemptions: snapshotGatingExemptions(actor),
    disabledActionIntents: snapshotDisabledActionIntents(actor),
    attributes: snapshotAttributes(actor),
    fumbleThreshold: readPropNum(actor, ["fumble_threshold"], 1),
    ...buildWeaponBundle(actor),
    // Weighted weapons already swung this turn (free attacks re-enter DECLARE,
    // which calls this, so the picker sees the attack that just resolved).
    weightedUsed: snapshotWeightedUsed(weightedActorKey(snap)),
  });
}

// Weighted keyword — weapon keys this creature has already attacked with this
// turn, read off the GM's live DirectorCombat (the tally lives there). Frozen
// array so it survives the IntentChannel hop to a player's compose menu; empty
// off-GM / outside a Director battle (the GM TARGET gate is the enforcement).
function snapshotWeightedUsed(creatureKey) {
  try {
    const dc = globalThis.__fudActiveDCombat ?? null;
    return Object.freeze([...(dc?.weightedWeaponsUsedThisTurn?.(creatureKey) ?? [])]);
  } catch (e) {
    warn("snapshotWeightedUsed threw", e);
    return Object.freeze([]);
  }
}

// Keywords the bearer's kit grants to its equipped WEAPONS — the AE change
// `{ key: "grant_weapon_keywords", value: "weighted" }` (comma list). Titanic
// Shield: "Your equipped weapon gain Weighted". A pure change-row marker the
// engine reads itself (like disable_attack_range); a GEAR carrier is dormant
// unless equipped (gearCarrierDormant). Lower-cased, deduped.
export function actorGrantedWeaponKeywords(actor) {
  const out = new Set();
  try {
    const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? actor?.effects ?? [];
    for (const ae of effs) {
      if (ae?.disabled) continue;
      if (gearCarrierDormant(ae)) continue;
      for (const ch of (ae.changes ?? [])) {
        const k = String(ch?.key ?? "").replace(/^system\.props\./, "");
        if (k !== "grant_weapon_keywords") continue;
        for (const kw of String(ch.value ?? "").split(/[,\n]+/)) {
          const t = kw.trim().toLowerCase();
          if (t) out.add(t);
        }
      }
    }
  } catch (e) { warn("actorGrantedWeaponKeywords threw", e); }
  return [...out];
}

// AE-driven target exclusion. Walks the chooser's active effects, collects
// every change row whose `key === "cannot_target_uuids"`, and returns the
// set of actor UUIDs the chooser is forbidden from targeting.
//
// The change row's `value` is a comma-or-newline-separated list of UUIDs
// (typically one — Vanish writes the caster's actorUuid). We split on
// whitespace + commas so authors can pack multiple in a single row, and
// also merge across multiple AEs (Vanish from two casters → both UUIDs
// excluded).
//
// The bake-resolver in apply_ae substitutes `${casterActorUuid}$` at apply
// time, so by the time we read the AE here the value is already a literal
// UUID string. Disabled AEs are skipped.
//
// First consumer: Vanish's "Vanished from Caster" AE. Future consumers:
// any "you cannot see X" / "you cannot perceive X" reactive effect.
export function getCannotTargetUuids(actor) {
  return new Set(getCannotTargetReasons(actor).keys());
}

// Same walk as getCannotTargetUuids, but keeps the human-readable
// reason (AE name) for each excluded UUID. Used by the target picker
// to overlay a "WHY can't I target this?" label above the excluded
// tokens — players need to know whether the target is dropped because
// they're invisible, or for some other reason they should plan around.
//
// Returns Map<excludedActorUuid, string[]> — multiple AEs hitting the
// same UUID concatenate their names into the list, so the picker can
// surface all of them when relevant.
export function getCannotTargetReasons(actor) {
  const out = new Map();
  // Domination State ("Super Armor") — the ACTING side's target exclusions
  // (Charmed's "cannot target your charmer") are inert. Note this reader is
  // also used TARGET-side by other callers passing the candidate's actor —
  // those pass a DIFFERENT actor, so a dominating attacker only bypasses its
  // OWN restrictions, never a defender's protections.
  if (hasIgnoreActionGating(actor)) return out;
  for (const ae of enumerateLiveEffects(actor)) {
    const changes = ae?.changes ?? [];
    for (const ch of changes) {
      if (ch?.key !== "cannot_target_uuids") continue;
      const raw = String(ch.value ?? "").trim();
      if (!raw) continue;
      const reason = String(ae.name ?? "").trim() || "Cannot target";
      for (const u of raw.split(/[\s,]+/)) {
        const trimmed = u.trim();
        if (!trimmed) continue;
        const list = out.get(trimmed);
        if (list) list.push(reason);
        else out.set(trimmed, [reason]);
      }
    }
  }
  return out;
}

// ── Must-target constraint (exclusive; no shipped user) ─────────────────────────────────────
// The inverse of `cannot_target_uuids`: an AE change
// `{ key: "must_target_applier", value: "Attack,Spell" }` on the ACTING
// creature forces it to target the AE's APPLIER (the "provoker") with the
// listed action kinds. The provoker UUID is NOT in the change value — it's
// resolved from the apply-time `directorAppliedBy.reactorActorUuid` stamp, so
// one template serves every caster. Provoked USED this until 2026-09-26; it now
// uses the inclusive must_include_applier (RAW: "must include you"). Was: the Matador "Provoked" debuff
// (Capote). Returns `{ uuids:Set<actorUuid>, kinds:Set<string>, reason }` or
// `null` when the actor bears no such constraint (or no applier resolves — the
// constraint then lapses, so a creature whose provoker has left the field can
// still act). Callers exclude every NON-member target, but ONLY when a required
// provoker is actually present among candidates (see eligibility loops).
export function getMustTargetReasons(actor) {
  // Domination State ("Super Armor") — Provoked's forced-target constraint is inert.
  if (hasIgnoreActionGating(actor)) return null;
  const uuids = new Set();
  const kinds = new Set();
  let reason = null;
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "must_target_applier") continue;
      const applier = ae?.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.reactorActorUuid;
      if (!applier) continue; // unresolved provoker → this constraint lapses
      uuids.add(String(applier).trim());
      for (const k of String(ch.value ?? "").split(/[\s,]+/)) {
        const t = k.trim().toLowerCase();
        if (t) kinds.add(t);
      }
      reason = String(ae.name ?? "").trim() || "Must target";
    }
  }
  return uuids.size ? { uuids, kinds, reason } : null;
}

// ── Allegiance override (relative side reclassification) ───────────────────
// An AE change `{ key: "allegiance_override", value: "<target>:<override_to>" }`
// on the ACTING creature reclassifies how IT sees other units' side. target =
// "ally" | "enemy" | "self" (relative to the actor) OR a token/actor UUID;
// override_to = "ally" | "enemy". RECLASSIFY (not duplicate) semantics, matched
// against the NATURAL side with NO cascade (first match wins) — so a full swap =
// two rows (`ally:enemy` + `enemy:ally`), no hardcoded swap. Read at the
// targeting classifier alongside cannot_target_uuids. First user: Fafnir
// Draconic Domination (`ally:enemy` → charmed creature's allies count as enemies
// to it). See [[reference_allegiance_override]].
export function getAllegianceOverrides(actor) {
  const out = [];
  // Domination State ("Super Armor") — hostile side-reclassification (Fafnir
  // Draconic Domination's charm) is inert on a dominating bearer.
  if (hasIgnoreActionGating(actor)) return out;
  const effects = actor?.appliedEffects
    ? Array.from(actor.appliedEffects)
    : (actor?.effects?.contents ?? actor?.effects ?? []);
  for (const ae of effects) {
    if (ae?.disabled) continue;
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "allegiance_override") continue;
      const raw = String(ch.value ?? "").trim();
      const i = raw.indexOf(":");
      if (i <= 0) continue;
      const target = raw.slice(0, i).trim().toLowerCase();
      const to = raw.slice(i + 1).trim().toLowerCase();
      if (target && (to === "ally" || to === "enemy")) out.push({ target, to });
    }
  }
  return out;
}

// Resolve a candidate's EFFECTIVE side relative to the acting creature, applying
// allegiance overrides to its NATURAL side (∈ {"ally","enemy"}). First matching
// override wins (no cascade). Overrides match by natural-side keyword OR the
// candidate's token/actor UUID.
export function applyAllegianceOverride(naturalSide, tokenUuid, actorUuid, overrides) {
  if (!overrides || !overrides.length) return naturalSide;
  for (const o of overrides) {
    if (o.target === naturalSide || o.target === tokenUuid || o.target === actorUuid) return o.to;
  }
  return naturalSide;
}

// Snapshot eligible targets read from a DirectorCombat (the no-Foundry-doc
// path). Same returned shape as `snapshotEligibleTargets` so callers can swap
// without changing downstream code.
// UNCONDITIONAL targeting block — the "untargetable by everything" case.
//
// This is the generic half of `cannot_be_targeted_by` (getTargetSideBlocks,
// above). That key already carried a RANGE grammar — "melee" / "ranged" / "any"
// — but only `applyAttackRangeGate` ever consumed it, and that gate runs solely
// during ATTACK composition and bails out entirely when the weapon has no range.
// So a block could never stop a skill, a spell, or an AoE pool.
//
// Split by what the declaration actually means:
//   • "melee" / "ranged"  — a property of the ATTACK, so it stays in the
//                           range gate where the weapon is known. Unchanged.
//   • "any"               — a property of the CREATURE, so it belongs at every
//                           pool build, which is what this function is for.
//
// This is what makes a Guest untargetable: it carries an AE declaring
// `cannot_be_targeted_by: "any"` rather than the engine special-casing a flag
// at each pool site. Any future "cannot be touched" creature gets it for free.
//
// ⚠ Widening audit (2026-08-15): exactly ONE document in this world declares
// `cannot_be_targeted_by` — Guard's "Covered" (value "melee"). It is range-
// specific, so it keeps taking the attack-gate path and its behaviour does not
// change. Nothing declared "any" before now, so no existing content is affected.
export function hasUnconditionalTargetBlock(actor) {
  for (const b of getTargetSideBlocks(actor)) {
    if (b?.ranges?.has?.("any")) return true;
  }
  return false;
}

// OPPONENT-ONLY block — `cannot_be_targeted_by: "opponent"` (Nox Servant). The
// token is NOT `any`, so hasUnconditionalTargetBlock ignores it and ALLY pools
// still list the holder. It is performer-RELATIVE, so it needs the performer:
// "cannot be targeted by an action whose performer is an opponent of the holder".
//   - same actor (uuid)                      -> not blocked (self carve-out)
//   - natural side "enemy" (opposite signed dispositions), OR the performer's
//     allegiance overrides (Charm/Domination) reclassify the holder as "enemy"
//     -> blocked. Neutral (disposition 0 on either side) is not an opponent.
//   - holder has the block but performer unknown -> BLOCKED (fail closed, logged).
// opts: { attackerDisp, targetDisp, attackerTokenUuid, targetTokenUuid }.
// Mirrors (zero-import) must keep in step: visible-token-picker.js, and the B3 set.
export function opponentBlockTokenPresent(actor) {
  for (const b of getTargetSideBlocks(actor)) {
    if (b?.ranges?.has?.("opponent")) return true;
  }
  return false;
}

function _dispositionOfActor(actor, dCombat = null) {
  try {
    // Placed token first (the director's dCombat roster, then game.combat, then a live token);
    // the PROTOTYPE is only the last resort. Unknown stays null => callers fail closed.
    let d = null;
    try {
      const dc = dCombat ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
      const c = dc?.combatants?.find?.((x) => x.actorDoc === actor || (actor?.uuid && x.actorDoc?.uuid === actor.uuid));
      d = c?.tokenDoc?.disposition ?? null;
    } catch { d = null; }
    if (d == null) d = globalThis.game?.combat?.combatants?.find?.((c) => c.actor === actor)?.token?.disposition;
    if (d == null) {
      const t = actor?.getActiveTokens?.(true, true)?.[0];
      d = t?.document?.disposition ?? t?.disposition;
    }
    if (d == null) d = actor?.prototypeToken?.disposition;
    const n = d == null ? NaN : Number(d);
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}

// Dragon's Gate sides (2026-12-09). An AE change `battle_side` = left | right | both says where a
// creature stands. Two creatures that both carry a side, neither "both", on different sides cannot
// target or affect each other. "both" = the Gate itself (everyone can reach it). The rule fails OPEN:
// no performer, or either creature without a side, means no side rule (hazards, events, summons
// before the event gives them a side). Mirrors: the <<nox-opponent-mirror>> blocks + visible-token-picker.
export function getBattleSide(actor) {
  if (!actor) return "";
  for (const ae of enumerateLiveEffects(actor)) {
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key === "battle_side") return String(ch.value ?? "").trim().toLowerCase();
    }
  }
  return "";
}

export function isSideBlockedFor(targetActor, performerActor) {
  if (!targetActor || !performerActor) return false;
  if (performerActor === targetActor || (performerActor.uuid && performerActor.uuid === targetActor.uuid)) return false;
  const ts = getBattleSide(targetActor), ps = getBattleSide(performerActor);
  return !!(ts && ps && ts !== "both" && ps !== "both" && ts !== ps);
}

export function isTargetBlockedFor(targetActor, performerActor, opts = {}) {
  if (isSideBlockedFor(targetActor, performerActor)) return true;
  // Holder: a Nox Servant (`opponent` block token). A Servant's PERMANENT Soul Fragment is NOT a holder:
  // user ruling 2026-12-05 makes it targetable by the party (reverses 2026-11-20); only the Servant
  // itself stays untargetable by Nidhogg's side.
  if (!targetActor || !opponentBlockTokenPresent(targetActor)) return false;
  if (!performerActor) {
    warn("isTargetBlockedFor: opponent block present but performer unknown; refusing (fail closed)", targetActor?.name);
    return true;
  }
  if (performerActor === targetActor || (performerActor.uuid && performerActor.uuid === targetActor.uuid)) return false;
  const aD = opts.attackerDisp ?? _dispositionOfActor(performerActor, opts.dCombat ?? null);
  const tD = opts.targetDisp ?? _dispositionOfActor(targetActor, opts.dCombat ?? null);
  const aN = Number(aD), tN = Number(tD);
  const known = aD != null && tD != null && Number.isFinite(aN) && Number.isFinite(tN);
  const natural = !known ? "unknown"
    : (aN === 0 || tN === 0) ? "neutral"
    : (aN === tN ? "ally" : "enemy");
  const eff = applyAllegianceOverride(natural, opts.targetTokenUuid ?? null, targetActor.uuid ?? null, getAllegianceOverrides(performerActor));
  if (natural === "enemy" || eff === "enemy") return true;
  if (natural === "unknown" && eff === "unknown") {
    warn("isTargetBlockedFor: dispositions unknown; refusing (fail closed)", targetActor?.name);
    return true;
  }
  return false;
}

// The AE name behind the block. NOT yet wired into the picker: blocked creatures
// are dropped from the pool outright rather than pushed to `excluded`, so no
// greyed row is produced for them (unlike cannot_target_uuids, which does
// populate `excluded`). Exposed for diagnostics and for whoever wires that up.
export function unconditionalTargetBlockReason(actor) {
  for (const b of getTargetSideBlocks(actor)) {
    if (b?.ranges?.has?.("any")) return b.aeName;
  }
  return null;
}

// "KO" in a target text aims the action at DOWNED creatures: a revive (Phoenix
// Feather "One KO Ally", Raise Dead "One KO Creature"). Such an action's pool
// holds only creatures at 0 HP (`defeated: "only"`); every other action's pool
// skips them (`defeated: "exclude"`, the default). The survey and the compose
// picker both ask this, so the AI and the player see the same pool.
export function targetsKnockedOut(text) {
  return /\bKO\b/i.test(String(text ?? ""));
}

// Revive on Undead (A2, Nox Legion 2026-11-19): a KO-ALLY revive text (Phoenix
// Feather "One KO Ally") may ALSO aim at a LIVING creature that is Undead or
// Zombie'd — on either side, a Zombie'd player included — and on such a target the
// revive defeats it outright (skill-effects setResourceApply). "One KO Creature"
// (Raise Dead) is not a revive of an ally and is left alone.
export function targetsKnockedOutAlly(text) {
  const t = String(text ?? "");
  return targetsKnockedOut(t) && /\ball(?:y|ies)\b/i.test(t);
}

// Append the living Undead/Zombie candidates (snapshot `undeadOrZombie`) from the
// given living lists to a KO pool, deduped by token. Pure — shared by the compose
// picker and the target survey so the player and the AI see the same pool.
export function mergeUndeadRevivePool(koPool, ...livingLists) {
  const out = [...(koPool ?? [])];
  const seen = new Set(out.map((t) => t?.tokenUuid));
  for (const list of livingLists) {
    for (const t of (list ?? [])) {
      if (!t?.undeadOrZombie || seen.has(t.tokenUuid)) continue;
      seen.add(t.tokenUuid);
      out.push(t);
    }
  }
  return out;
}

export function snapshotEligibleTargetsFromDCombat(dCombat, attackerSnapshot, { category = "any", defeated = "exclude" } = {}) {
  const combatants = dCombat?.combatants ?? [];
  const attackerDisp = attackerSnapshot?.disposition ?? 0;
  // AE-driven exclusion — walks the attacker's AEs once and collects every
  // `cannot_target_uuids` value plus its source-AE name (used as the
  // "why" label in the target picker). Excluded targets are filtered out
  // of the eligible list below AND collected separately into `excluded`,
  // attached to the returned array so the picker can render a greyed-out
  // overlay + reason label over each blocked token.
  // Skips self-targeting (category === "self") since that bypass is
  // already actor-id-based, and a self-targeted skill never honors
  // "I can't see this actor" exclusions per RAW.
  // The snapshot doesn't carry the live actor doc (frozen-data contract);
  // re-resolve via combatant.actorDoc on the dCombat side or
  // game.actors.get on the legacy side. Returns an empty map if no
  // attacker is resolvable.
  const attackerActorId = attackerSnapshot?.actorId ?? null;
  const attackerActor = attackerActorId
    ? (dCombat?.combatants?.find?.((c) => c.id === attackerSnapshot?.combatantId)?.actorDoc
        ?? game.actors?.get?.(attackerActorId)
        ?? null)
    : null;
  const exclusionReasons = (category === "self")
    ? new Map()
    : getCannotTargetReasons(attackerActor);
  // Allegiance overrides — reclassify a candidate's effective side relative to
  // the attacker (e.g. Charm/Domination: allies count as enemies).
  const allegianceOverrides = (category === "self") ? [] : getAllegianceOverrides(attackerActor);
  // Must-target (Provoked): when the attacker is forced to target its provoker
  // with Attacks, every other target is excluded — but only while the provoker
  // is actually present (else the constraint lapses; see getMustTargetReasons).
  const mustTarget = (category === "self") ? null : getMustTargetReasons(attackerActor);
  const mustTargetActive = !!mustTarget && mustTarget.kinds.has("attack")
    && combatants.some((c) => {
      const a = c.actorDoc; if (!a) return false;
      return readPropNum(a, ["current_hp", "hp"]) > 0 && mustTarget.uuids.has(a.uuid) && !isSideBlockedFor(a, attackerActor); // a provoker across the Dragon's Gate lapses
    });
  const out = [];
  const excluded = [];
  for (const c of combatants) {
    const token = c.tokenDoc;
    const actor = c.actorDoc;
    if (!token || !actor) continue;
    // "Nobody may target this creature" is about OTHER creatures. Applied to the
    // creature itself it would empty its own self-pool, silently costing a guest
    // any Self-targeted skill it is ever given. Mirrors the isSelf carve-out in
    // ActionReader's countSceneTargetsForRelation.
    if (c.id !== attackerSnapshot?.combatantId && hasUnconditionalTargetBlock(actor)) continue;
    if (c.id !== attackerSnapshot?.combatantId
      && isTargetBlockedFor(actor, attackerActor, { attackerDisp: attackerSnapshot?.disposition, targetDisp: c.disposition ?? token.disposition ?? 0, targetTokenUuid: token.uuid, dCombat })) continue;
    // Tamer "in talks" (house rule 2026-12-18): an AI on the Tamer's side (a GM guest) never targets the creature she negotiates with.
    // (The Tamer herself keeps it: her own Negotiate / Help picks it again.)
    if (c.id !== attackerSnapshot?.combatantId && isAiPerformer(attackerActor)) {
      const sh = talkShieldOf(token.uuid, attackerActor, dCombat);
      if (sh && sh.tamer !== attackerActor && sh.tamer.uuid !== attackerActor?.uuid) continue;
    }
    const disp = c.disposition ?? token.disposition ?? 0;
    const hp = readPropNum(actor, ["current_hp", "hp"]);
    // Downed creatures belong to a KO pool only (see targetsKnockedOut).
    if (defeated === "only" ? hp > 0 : hp <= 0) continue;
    let ok = true;
    if (category === "ally" || category === "enemy") {
      const isSelf = c.id === attackerSnapshot?.combatantId;
      const natSide = ((disp === attackerDisp) && (disp !== 0)) ? "ally" : "enemy";
      // Never reclassify the acting creature itself (self-targeting is identity-
      // based; an ally:enemy override must not sweep the actor into its own AoE).
      const effSide = isSelf ? natSide : applyAllegianceOverride(natSide, token.uuid, actor.uuid, allegianceOverrides);
      ok = effSide === category;
    } else if (category === "self") {
      ok = c.id === attackerSnapshot?.combatantId;
    }
    if (!ok) continue;
    if (mustTargetActive && c.id !== attackerSnapshot?.combatantId && !mustTarget.uuids.has(actor.uuid)) {
      excluded.push(Object.freeze({
        combatantId: c.id,
        tokenId: token.id,
        tokenUuid: token.uuid,
        actorId: actor.id,
        actorUuid: actor.uuid,
        name: actor.name,
        tokenImg: token.texture?.src ?? token.img ?? actor.img ?? null,
        disposition: disp,
        reasons: Object.freeze([mustTarget.reason]),
      }));
      continue;
    }
    if (exclusionReasons.size && exclusionReasons.has(actor.uuid)) {
      excluded.push(Object.freeze({
        combatantId: c.id,
        tokenId: token.id,
        tokenUuid: token.uuid,
        actorId: actor.id,
        actorUuid: actor.uuid,
        name: actor.name,
        tokenImg: token.texture?.src ?? token.img ?? actor.img ?? null,
        disposition: disp,
        reasons: Object.freeze([...exclusionReasons.get(actor.uuid)]),
      }));
      continue;
    }
    out.push(Object.freeze({
      combatantId: c.id,
      tokenId: token.id,
      tokenUuid: token.uuid,
      actorId: actor.id,
      actorUuid: actor.uuid,
      // World-actor UUID (the protoUuid the encyclopedia keys by) when the
      // token is unlinked — derived from token.actorId. Equals actorUuid for
      // linked actors. Used by the action card's "???" masking when a player
      // attacker hasn't Studied the target.
      worldActorUuid: (game.actors?.get?.(token.actorId)?.uuid) ?? actor.uuid,
      name: actor.name,
      tokenImg: token.texture?.src ?? token.img ?? actor.img ?? null,
      disposition: disp,
      hp,
      maxHp: readPropNum(actor, ["max_hp"]),
      defense: readPropNum(actor, ["defense", "current_def", "def"]),
      magicDefense: readPropNum(actor, ["magic_defense", "current_mdef", "mdef"]),
      affinities: readAffinities(actor),
      conditions: Object.freeze(readActiveConditions(actor)),
      // AE-driven target-side blocks (Cover, future Out-of-Sight, etc.).
      // Each entry: { aeName, ranges: Set<string> }. applyAttackRangeGate
      // reads this per-weapon to decide whether to move the target into
      // `.excluded` with the AE name as the reason. Stays empty for
      // most targets; ranges are normalized lowercase ("melee", "ranged",
      // "any").
      // Informational only — the melee-vs-Flying RULE travels as a synthesised
      // entry in `targetingBlocks` (see getTargetSideBlocks), not from this flag.
      isFlying: targetIsFlying(actor),
      // Living Undead / Zombie — a KO-ally revive may also aim here (A2).
      undeadOrZombie: hp > 0 && isReviveKillTarget(actor),
      // Turn facts baked here (GM side) for formulas a PLAYER client cannot read (no dCombat):
      // compose-action passes them as ACTED_THIS_ROUND / TURNS_REMAINING vars.
      actedThisRound: actedThisRound(dCombat, c),
      turnsRemaining: Math.max(0, Number(c.turnsRemaining) || 0),
      targetingBlocks: Object.freeze(getTargetSideBlocks(actor).map((b) =>
        Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]), bypass: b.bypass ?? "" })
      )),
      // "Must include X" taunt (must_be_targeted_by) — distinct from targetingBlocks
      // ("cannot target"): read by collectForcedIncludeTargets to PIN this candidate
      // as a mandatory target, never to exclude anyone.
      forcedInclude: Object.freeze(getTargetSideForcedInclude(actor).map((b) =>
        Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]) })
      )),
    }));
  }
  // Attach excluded list as a property BEFORE freezing — Object.freeze
  // applies recursively only one level, but we want the array property
  // accessible at all (assignment would silently fail post-freeze).
  out.excluded = Object.freeze(excluded);
  return Object.freeze(out);
}

// Build ONE target snapshot for a single token, in the SAME shape
// snapshotEligibleTargets / …FromDCombat produce (identity + defense /
// magicDefense / affinities / conditions / targetingBlocks). The reaction-
// mutation layer (redirect_target, add_target) uses this so a reactor or a
// spliced-in target can be re-derived through `buildPerTarget` — the ONE
// per-target derivation — instead of a hand-rolled clone
// (recomputePerTargetForRedirect). Mirrors the per-target object built in the
// loops above; keep the three in sync (they read the same actor props/helpers).
//
// Accepts a TokenDocument or a placeable Token. Returns null when the token has
// no actor.
export function snapshotTargetForToken(tokenLike) {
  const token = tokenLike?.document ?? tokenLike;   // placeable → its document
  const actor = token?.actor ?? null;
  if (!token || !actor) return null;
  const disp = token.disposition ?? 0;
  return Object.freeze({
    tokenId: token.id,
    tokenUuid: token.uuid,
    actorId: actor.id,
    actorUuid: actor.uuid,
    worldActorUuid: (game.actors?.get?.(token.actorId)?.uuid) ?? actor.uuid,
    name: actor.name,
    tokenImg: token.texture?.src ?? token.img ?? actor.img ?? null,
    disposition: disp,
    hp: readPropNum(actor, ["current_hp", "hp"]),
    maxHp: readPropNum(actor, ["max_hp"]),
    defense: readPropNum(actor, ["defense", "current_def", "def"]),
    magicDefense: readPropNum(actor, ["magic_defense", "current_mdef", "mdef"]),
    affinities: readAffinities(actor),
    conditions: Object.freeze(readActiveConditions(actor)),
    isFlying: targetIsFlying(actor),
    targetingBlocks: Object.freeze(getTargetSideBlocks(actor).map((b) =>
      Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]), bypass: b.bypass ?? "" })
    )),
    forcedInclude: Object.freeze(getTargetSideForcedInclude(actor).map((b) =>
      Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]) })
    )),
  });
}

// Apply the Attack range gate to an eligible-targets array, preserving
// the `excluded` side-channel that target-picker reads to render the
// "🚫 <reason>" overlay (Vanish etc.).
//
// The gate is data-driven via AE-config: each target may carry one or
// more `targetingBlocks` entries (collected by getTargetSideBlocks at
// snapshot time from `cannot_be_targeted_by` change rows). For each
// target, if ANY block's `ranges` set contains the attacker's weapon
// range OR `"any"`, the target moves into `.excluded` with the
// block's AE name as the reason — UNLESS that block declares a
// `cannot_be_targeted_by_unless` formula that holds for this attacker.
//
// Cover (RAW Core p.70) is the canonical example — the Covered AE
// declares `cannot_be_targeted_by: "melee"`. Future targeting blocks
// (Out-of-Sight, Sanctuary, Concealment, etc.) author the same change
// row with their own scope and overlay the same way without engine
// changes. A block that applies only CONDITIONALLY adds a second row,
// `cannot_be_targeted_by_unless: "<formula>"`, evaluated against the
// ATTACKER — so "cannot be melee'd unless the attacker is airborne too"
// (Flying) or "…unless the attacker is adjacent" (a future burrow rule)
// are authoring, not engine work. Identifiers available to that formula:
// the full skill-formula vocabulary against the attacker, plus
// ATTACKER_IS_FLYING / CAN_REACH_FLYING / ATTACK_IS_MELEE / ATTACK_IS_RANGED.
//
// IMPORTANT: this function exists because `Array.prototype.filter()`
// returns a fresh array WITHOUT custom properties. Inlining a filter
// at the call site silently drops `.excluded` and the canvas overlay.
// All Attack call sites (PC composeAttack, NPC composeAttackNpc,
// TARGET re-snapshot) MUST route their range gating through this
// helper so the excluded-overlay contract holds uniformly — and MUST
// pass the attacking actor as the third argument, or a Flying attacker
// silently loses its RAW reach against Flying targets.
export function applyAttackRangeGate(eligible, weapon, attacker = null) {
  if (!Array.isArray(eligible)) return eligible;
  const range = String(weapon?.range ?? "").trim().toLowerCase();
  if (!range) {
    // No weapon — nothing to gate on. Return as-is.
    return eligible;
  }
  // Who is swinging. Accepts an Actor, a TokenDocument or a placeable Token.
  // Optional: a caller that can't supply it gets a block with no evaluable bypass,
  // which FAILS CLOSED (the block stands) — the safe direction for an exclusion.
  const attackerActor = attacker?.actor ?? attacker ?? null;
  // Attack-context identifiers a block's `cannot_be_targeted_by_unless` formula can
  // read. Injected through buildSkillResolver({ vars }), which consults them BEFORE
  // its own switch — the same seam skill-targeting's per-candidate target_filter
  // uses for IS_ALLY / IS_ENEMY. The formula audit harvests `vars: { … }` literals
  // out of this directory, so these three are vocabulary the moment they exist here.
  //
  // CAN_REACH_FLYING folds all three melee-vs-Flying grants into one identifier:
  // the weapon snapshot's resolved exception (resolveAttackerWeapon), and the live
  // `can_target_flying_with` read — the latter is what the NPC path needs, since it
  // gates on a bare `{ range }` object that never carried `canMeleeFlying` at all.
  // Named `vars` deliberately: the formula audit learns caller-injected
  // identifiers by harvesting `vars = { … }` literals out of this directory, so
  // the name is what puts ATTACKER_IS_FLYING & co. into the audited vocabulary.
  const vars = {
    ATTACKER_IS_FLYING: (attackerActor && targetIsFlying(attackerActor)) ? 1 : 0,
    CAN_REACH_FLYING: (!!weapon?.canMeleeFlying
      || (!!attackerActor && attackerCanMeleeFlying(attackerActor, weapon?.weaponType))) ? 1 : 0,
    ATTACK_IS_MELEE: range === "melee" ? 1 : 0,
    ATTACK_IS_RANGED: /ranged|distance/.test(range) ? 1 : 0,
  };
  // Built lazily: most pools contain no block at all, and buildSkillResolver walks
  // the actor. Shared across every candidate — the vars are attacker/weapon scoped,
  // not per-target.
  let bypassResolver;
  const blockBypassed = (b) => {
    const formula = String(b?.bypass ?? "").trim();
    if (!formula) return false;
    try {
      // `actor` may be null (a caller that could not supply the attacker). The
      // injected vars still resolve — CAN_REACH_FLYING is partly weapon-derived,
      // so a weapon-declared exception keeps working with no attacker in hand,
      // which is the contract that predates the attacker argument. Identifiers
      // that genuinely need the actor fold to 0, i.e. fail closed.
      bypassResolver ??= buildSkillResolver({ actor: attackerActor, vars });
      // Fallback 0 = "no bypass". An unparseable formula or a typo'd identifier
      // folds to 0 here, which RESTORES the block rather than lifting it — the
      // opposite of the usual gate default, and deliberately so: a broken exception
      // must never hand out reach it was not authored to grant.
      return !!evaluateFormula(formula, bypassResolver, 0);
    } catch (err) {
      warn("applyAttackRangeGate: bypass formula threw — block stands", formula, err);
      return false;
    }
  };
  const out = [];
  const newlyExcluded = [];
  for (const e of eligible) {
    const blocks = Array.isArray(e.targetingBlocks) ? e.targetingBlocks : [];
    const matchingReasons = [];
    for (const b of blocks) {
      const blockRanges = Array.isArray(b.ranges) ? b.ranges : [];
      if (!(blockRanges.includes("any") || blockRanges.includes(range))) continue;
      // The range matches; the block applies unless its exception clause says
      // otherwise. Cover and the Guest block carry no clause and so always apply;
      // the synthesised Flying block carries one, which is how "a flyer can melee
      // a flyer" is now expressed without a second code path.
      if (blockBypassed(b)) continue;
      matchingReasons.push(b.aeName);
    }
    if (matchingReasons.length) {
      newlyExcluded.push(Object.freeze({
        combatantId: e.combatantId,
        tokenId: e.tokenId,
        tokenUuid: e.tokenUuid,
        actorId: e.actorId,
        actorUuid: e.actorUuid,
        name: e.name,
        tokenImg: e.tokenImg,
        disposition: e.disposition,
        reasons: Object.freeze([...matchingReasons]),
      }));
      continue;
    }
    out.push(e);
  }
  // Union with the existing AE-driven exclusions (Vanish etc.). Both
  // groups render identically — the overlay code doesn't care WHY a
  // token is excluded, only that it is.
  const priorExcluded = Array.isArray(eligible.excluded) ? eligible.excluded : [];
  out.excluded = Object.freeze([...priorExcluded, ...newlyExcluded]);
  return out;
}

// ── Skill range gate (melee skills vs Flying / Cover) ─────────────────────────
// A skill whose `skill_range` is Melee meets the same target-side range blocks as
// a melee Attack: the synthesised Flying block (bypass ATTACKER_IS_FLYING ||
// CAN_REACH_FLYING) and Cover. Before this, applyAttackRangeGate only ran for
// Attack actions, so a melee SKILL reached flyers on every path (12-05: Asura
// Strike, Melee / All Enemy, hit a Flying Zarg twice; Deva's Ground Slam too).
// "WEAPON" (= the wielder's weapon range) gates with the actor's primary weapon.
// Only HARMFUL skills are gated: a melee-range heal or buff on a flying ally is
// not an attack. Other ranges ("", "-", Any, Range, Sight, Scene) are not gated
// here, so nothing changes for them. Attacker-side blocks (Snared / Obscure) stay
// Attack-only on purpose: whether they stop a melee skill is a rules call.
export function skillRangeGateShape(skill, attacker = null) {
  const raw = String(skill?.system?.props?.skill_range ?? "").trim().toLowerCase();
  if (raw === "melee") return { range: "melee", weaponType: "" };
  if (raw === "weapon") {
    const attackerActor = attacker?.actor ?? attacker ?? null;
    let w = null;
    try { w = resolvePrimaryAttackWeapon(attackerActor); } catch { w = null; }
    const wr = String(w?.range ?? "").trim().toLowerCase();
    if (!w || wr === "melee" || !wr) return w ? { ...w, range: "melee" } : { range: "melee", weaponType: "" };
    return null;
  }
  return null;
}

export function applySkillRangeGate(eligible, { skill = null, attacker = null, intent = null } = {}) {
  if (!Array.isArray(eligible) || !skill) return eligible;
  const shape = skillRangeGateShape(skill, attacker);
  if (!shape) return eligible;
  const offensiveSpell = skill?.system?.props?.isOffensiveSpell === true
    || String(skill?.system?.props?.isOffensiveSpell ?? "").toLowerCase() === "true";
  const resolved = intent != null ? String(intent) : classifyActionIntent(skill);
  if (!offensiveSpell && resolved.trim().toLowerCase() !== "harmful") return eligible;
  return applyAttackRangeGate(eligible, shape, attacker);
}

// ── Multi-target offensive block (Shadow Mask) ────────────────────────────────
// `cannot_be_targeted_by: "multi_offensive"` — the bearer "cannot be selected as a
// target for an attack or offensive spell that has multiple targets". A range
// TOKEN in the same vocabulary as melee/ranged/any, but it is deliberately NOT
// "any": hasUnconditionalTargetBlock ignores it, so heals, buffs, effect-row
// pools and single-target attacks/spells still see the bearer. Only the
// action-level target pools (the TARGET survey + the player composer) apply it,
// because only they know what the in-flight action is.
//
// "Multiple targets" is judged from the DECLARED target text (skillTargetIsMulti),
// so an "Up to three" spell counts as multi-target even when one creature is
// picked. "Offensive" = an attack (weapon / NPC attack item) or a skill whose
// `isOffensiveSpell` is set.
export function isMultiOffensiveAction({ isAttack = false, skill = null, skillTargetText = null } = {}) {
  const off = !!isAttack || skill?.system?.props?.isOffensiveSpell === true
    || String(skill?.system?.props?.isOffensiveSpell ?? "").toLowerCase() === "true";
  if (!off) return false;
  const text = skillTargetText ?? skill?.system?.props?.skill_target ?? "";
  return skillTargetIsMulti(text);
}

// Moves every candidate carrying a `multi_offensive` block into `.excluded`
// (greyed "🚫 <AE name>" in the picker), preserving prior exclusions exactly as
// applyAttackRangeGate does. No-op unless `opts` describes a multi-target
// offensive action.
export function applyMultiOffensiveGate(eligible, opts = {}) {
  if (!Array.isArray(eligible)) return eligible;
  if (!isMultiOffensiveAction(opts)) return eligible;
  return applyTargetingBlockToken(eligible, "multi_offensive");
}

// ── Single-target harmful block (Hidden) ─────────────────────────────────────
// `cannot_be_targeted_by: "single_target"` — the bearer "is unable to be targeted
// by single-target actions (AoE and multi-target actions still can)". Same token
// family as multi_offensive and likewise NOT "any": hasUnconditionalTargetBlock
// ignores it, so aid pools still see the bearer — an ally may still Remedy a
// Hidden friend. User ruling 2026-10-27: Hidden refuses only HARMFUL actions,
// which in practice means enemy attacks, offensive spells and debuff skills.
//
// "Single-target" is judged from the DECLARED target text (the inverse of
// skillTargetIsMulti): blank / "One creature" / "One enemy" count as single, so a
// weapon attack with no target text is single unless the weapon snapshot says
// otherwise. "Harmful" = an attack, a skill flagged isOffensiveSpell, or a skill
// whose classified intent is harmful (`intent` may be passed by a caller that has
// already classified it; otherwise it is classified here).
export function isSingleTargetHarmfulAction({ isAttack = false, skill = null, skillTargetText = null, intent = null } = {}) {
  const offensiveSpell = skill?.system?.props?.isOffensiveSpell === true
    || String(skill?.system?.props?.isOffensiveSpell ?? "").toLowerCase() === "true";
  let harmful = !!isAttack || offensiveSpell;
  if (!harmful) {
    const resolved = intent != null ? String(intent) : (skill ? classifyActionIntent(skill) : "");
    harmful = resolved.trim().toLowerCase() === "harmful";
  }
  if (!harmful) return false;
  const text = skillTargetText ?? skill?.system?.props?.skill_target ?? "";
  return !skillTargetIsMulti(text);
}

// Moves every candidate carrying a `single_target` block into `.excluded` (greyed
// "🚫 Hidden" in the picker). No-op unless `opts` describes a single-target
// harmful action. Applied at the same four seams as applyMultiOffensiveGate.
export function applySingleTargetGate(eligible, opts = {}) {
  if (!Array.isArray(eligible)) return eligible;
  if (!isSingleTargetHarmfulAction(opts)) return eligible;
  return applyTargetingBlockToken(eligible, "single_target");
}

// ── Area block (Fulgimite's Evasion) ─────────────────────────────────────────
// `cannot_be_targeted_by: "area"` — the bearer "can't be targeted by area actions
// or effects". Wider than multi_offensive, which only knows attacks and spells
// flagged offensive: this catches every HARMFUL action declaring several targets,
// and skill-targeting drops the bearer from hostile `mode: all` effect rows too.
// Aid still reaches it, and so does anything that names its targets outright: the
// Crystal blast does, on purpose (Evasion doesn't stop it, and Absorb Bolt heals).
export function isAreaHarmfulAction({ isAttack = false, skill = null, skillTargetText = null, intent = null } = {}) {
  const offensiveSpell = skill?.system?.props?.isOffensiveSpell === true
    || String(skill?.system?.props?.isOffensiveSpell ?? "").toLowerCase() === "true";
  let harmful = !!isAttack || offensiveSpell;
  if (!harmful) {
    const resolved = intent != null ? String(intent) : (skill ? classifyActionIntent(skill) : "");
    harmful = resolved.trim().toLowerCase() === "harmful";
  }
  if (!harmful) return false;
  return skillTargetIsMulti(skillTargetText ?? skill?.system?.props?.skill_target ?? "");
}

// Same four seams as applyMultiOffensiveGate.
export function applyAreaGate(eligible, opts = {}) {
  if (!Array.isArray(eligible)) return eligible;
  if (!isAreaHarmfulAction(opts)) return eligible;
  return applyTargetingBlockToken(eligible, "area");
}

// Shared body of the action-shape gates above: drop every candidate whose
// target-side blocks carry `token`, recording the blocking AE's name as the
// picker reason and preserving prior exclusions exactly as applyAttackRangeGate
// does. Returns the SAME array when nothing was excluded (callers rely on that
// identity to detect a no-op).
function applyTargetingBlockToken(eligible, token) {
  const out = [];
  const newlyExcluded = [];
  for (const e of eligible) {
    const blocks = Array.isArray(e?.targetingBlocks) ? e.targetingBlocks : [];
    const reasons = blocks
      .filter((b) => (Array.isArray(b?.ranges) ? b.ranges : []).includes(token))
      .map((b) => b.aeName);
    if (!reasons.length) { out.push(e); continue; }
    newlyExcluded.push(Object.freeze({
      combatantId: e.combatantId, tokenId: e.tokenId, tokenUuid: e.tokenUuid,
      actorId: e.actorId, actorUuid: e.actorUuid, name: e.name,
      tokenImg: e.tokenImg, disposition: e.disposition,
      reasons: Object.freeze([...reasons]),
    }));
  }
  if (!newlyExcluded.length) return eligible;
  const priorExcluded = Array.isArray(eligible.excluded) ? eligible.excluded : [];
  out.excluded = Object.freeze([...priorExcluded, ...newlyExcluded]);
  return out;
}

// ── Forced-inclusion taunt collector ("must include X as one of your targets") ──
// THIRD and distinct member of the targeting-constraint family. Keep the three
// SEPARATE — they are different questions with different enforcement:
//   1. "Cannot target X"   → cannot_be_targeted_by / cannot_target_uuids (Cover,
//      Vanish). REMOVES X from the pool (getTargetSideBlocks + applyAttackRangeGate,
//      or getCannotTargetReasons). X becomes unpickable.
//   2. "Can only target X" → must_target_applier (no shipped user). RESTRICTS the whole
//      pool to X — every NON-X target is excluded (getMustTargetReasons, enforced in
//      the eligibility loops). Exclusive.
//   3. "Must include X"    → must_be_targeted_by (THIS), and its attacker-side twin
//      must_include_applier (Provoked: include the creature that provoked you). REQUIRES X to be one of the
//      targets but leaves the other slots free — a multi-target attack still hits
//      others. It does NOT exclude anyone; it only pins X. Enforced as a picker /
//      autopilot MANDATORY target, never as a pool exclusion.
// Because (3) is inclusion-only, it must never route through the exclusion channels
// above — that would wrongly delete the spare-slot targets. This collector returns
// the pin set; callers pass it as `mandatoryTokenUuids` to the picker (or seed the
// autopilot's chosen list).
//
// Operates on an attacker's ALREADY range-gated ENEMY pool (post applyAttackRangeGate),
// so scoping is automatic: a taunter only pins attackers for whom it is a live,
// reachable enemy target. `attackerActor` (optional) applies the Super-Armor bypass —
// a dominating attacker (ignore_action_gating) ignores the pin, mirroring
// getMustTargetReasons. Returns [{ tokenUuid, actorUuid, name, reason }].
// Normalize an attack/aura range token to canonical form. The weapon sheet stores
// "Range"/"Ranged"/"Melee" (mixed casing + the "range"≡"ranged" shorthand), while
// auras author "ranged"/"melee"/"any" — a naive lowercase compare mismatches
// "range" vs "ranged". Mirror the substring convention ATTACK_IS_RANGED uses so all
// spellings line up.
function canonRange(r) {
  const s = String(r ?? "").trim().toLowerCase();
  if (!s) return "";
  if (s.includes("rang")) return "ranged";
  if (s.includes("mele")) return "melee";
  return s; // "any" or a custom token
}

// The acting creature's token disposition: its own token (unlinked), else its
// token on the canvas / any active token. null when it has none.
function actorDisposition(actor) {
  if (!actor) return null;
  const td = actor.token
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid)?.document
    ?? actor.getActiveTokens?.()?.[0]?.document
    ?? null;
  const d = Number(td?.disposition);
  return Number.isFinite(d) ? d : null;
}

// `actionKind` ("attack" | "spell" | null) additionally honours the ATTACKER-side
// pin `must_include_applier` (Provoked): the acting creature must include the
// creature that applied the AE, for the listed kinds only. Same inclusion rule
// as a taunter's pin — spare slots stay free — and "if possible" falls out of
// operating on the eligible pool: an absent, defeated or unreachable provoker is
// simply not in it. null = the caller has no attack / offensive-spell kind, so
// no attacker-side pin applies (a heal or buff is never forced onto the provoker).
export function collectForcedIncludeTargets(eligible, weaponRange, attackerActor = null, actionKind = null) {
  if (!Array.isArray(eligible) || !eligible.length) return [];
  if (attackerActor && hasIgnoreActionGating(attackerActor)) return [];
  const range = canonRange(weaponRange);
  const kind = String(actionKind ?? "").trim().toLowerCase();
  const appliers = kind ? getMustIncludeAppliers(attackerActor) : null;
  // A taunter pins only creatures hostile to it ("attacks against your party").
  // The pool is NOT always the attacker's enemies — a skill or spell that can
  // reach allies hands its whole pool in — so the side is checked here: same
  // disposition = same side, as snapshotEligibleTargets classifies it. Unknown
  // attacker side keeps the pin (the old behaviour).
  const attackerDisp = actorDisposition(attackerActor);
  const out = [];
  for (const e of eligible) {
    let reason = null;
    const sameSide = attackerDisp != null && attackerDisp !== 0 && Number(e.disposition) === attackerDisp;
    if (!sameSide) {
      const fi = Array.isArray(e.forcedInclude) ? e.forcedInclude : [];
      for (const b of fi) {
        const raw = Array.isArray(b.ranges) ? b.ranges : [];
        if (raw.includes("offensive") && (kind === "attack" || kind === "spell")) { reason = b.aeName; break; }
        if (!range) continue;
        const ranges = raw.filter((r) => r !== "offensive").map(canonRange);
        if (ranges.includes("any") || ranges.includes(range)) { reason = b.aeName; break; }
      }
    }
    if (!reason && appliers) {
      const pin = appliers.get(e.actorUuid);
      if (pin && pin.kinds.has(kind)) reason = pin.aeName;
    }
    if (reason) out.push({ tokenUuid: e.tokenUuid, actorUuid: e.actorUuid, name: e.name, reason });
  }
  return out;
}

// The kind a SKILL action presents to must_include_applier: "spell" for an
// offensive spell — the isOffensiveSpell flag decides it whatever skill_type says
// (18 offensive spells, Fire Bolt / Blind among them, are typed "Active") — or a
// Spell with a check; "attack" for a skill typed Attack; else null (a heal, a
// buff, a non-attack skill: never forced onto the provoker). The Attack command
// passes "attack" explicitly, which is what covers monster basic attacks that
// are authored as Active-typed skill items.
export function pinActionKindForSkill(skill) {
  const p = skill?.system?.props ?? {};
  const type = String(p.skill_type ?? "").trim().toLowerCase();
  if (p.isOffensiveSpell === true) return "spell";
  if (type === "attack") return "attack";
  if (type === "spell" && p.isCheck === true) return "spell";
  return null;
}

// ATTACKER-side "must include my applier" (Provoked, Peacock Dance): AE change
// `{ key: "must_include_applier", value: "Attack,Spell" }` on the ACTING creature.
// The applier comes from the apply-time `directorAppliedBy.reactorActorUuid`
// stamp (as must_target_applier), so one template serves every caster. Kinds are
// "attack" / "spell" (offensive spells). Returns Map<applierActorUuid,
// { aeName, kinds:Set }>; empty when none apply or the applier is unstamped.
// Distinct from must_target_applier, which EXCLUDES every non-applier target.
export function getMustIncludeAppliers(actor) {
  const out = new Map();
  if (!actor) return out;
  for (const ae of enumerateLiveEffects(actor)) {
    for (const ch of (ae?.changes ?? [])) {
      if (ch?.key !== "must_include_applier") continue;
      const applier = String(ae?.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? "").trim();
      if (!applier) continue;
      const entry = out.get(applier) ?? { aeName: String(ae.name ?? "").trim() || "Must include", kinds: new Set() };
      for (const k of String(ch.value ?? "").split(/[\s,]+/)) {
        const t = k.trim().toLowerCase();
        if (t) entry.kinds.add(t);
      }
      out.set(applier, entry);
    }
  }
  return out;
}

// Apply the Study guard to an eligible-targets array, preserving the
// `excluded` side-channel that target-picker reads to render the
// "🚫 <reason>" overlay (same path as Vanish / Provoked).
//
// `studiedTokenUuids` is the set of target tokens the studier has already
// Studied this fight (DirectorCombat.studiedTokensFor). Each matching target
// MOVES from the selectable pool into `.excluded` with the reason
// "Already studied" — so the token stays VISIBLE in the picker but greyed +
// labeled, exactly like a Provoked target, rather than vanishing. RAW Core
// p.74: "you can study the same aspect of a creature only once."
//
// IMPORTANT: like applyAttackRangeGate, this exists because
// Array.prototype.filter() returns a fresh array WITHOUT custom properties —
// inlining a filter at the call site would silently drop `.excluded`. Both
// the GM-side Study TARGET branch and the player-side composeStudy route
// through this one helper so the overlay contract holds uniformly.
export function applyStudyGuardExclusion(eligible, studiedTokenUuids) {
  if (!Array.isArray(eligible)) return eligible;
  const studied = new Set(Array.isArray(studiedTokenUuids) ? studiedTokenUuids : []);
  if (!studied.size) return eligible;   // nothing studied yet → untouched
  const out = [];
  const newlyExcluded = [];
  for (const e of eligible) {
    if (studied.has(e.tokenUuid)) {
      newlyExcluded.push(Object.freeze({
        combatantId: e.combatantId,
        tokenId: e.tokenId,
        tokenUuid: e.tokenUuid,
        actorId: e.actorId,
        actorUuid: e.actorUuid,
        name: e.name,
        tokenImg: e.tokenImg,
        disposition: e.disposition,
        reasons: Object.freeze(["Already studied"]),
      }));
    } else {
      out.push(e);
    }
  }
  // Union with any existing AE-driven exclusions (Vanish / Provoked). Both
  // groups render identically — the overlay code doesn't care WHY.
  const priorExcluded = Array.isArray(eligible.excluded) ? eligible.excluded : [];
  out.excluded = Object.freeze([...priorExcluded, ...newlyExcluded]);
  return out;
}

// Snapshot eligible targets for a given action category.
// `category`: "any" | "ally" | "enemy" | "self".
// For the prototype we keep this simple — token UUIDs + name + disposition.
export function snapshotEligibleTargets(combat, attackerSnapshot, { category = "any", defeated = "exclude" } = {}) {
  const combatants = combat?.combatants ?? [];
  const attackerDisp = attackerSnapshot?.disposition ?? 0;
  // AE-driven exclusion — same as the dCombat variant above. The legacy
  // Foundry combat carries `combatant.actor` references; we re-resolve
  // via game.actors as a fallback if the snapshot doesn't carry one.
  const attackerActorId = attackerSnapshot?.actorId ?? null;
  const attackerActor = attackerActorId
    ? (combat?.combatants?.find?.((c) => c.id === attackerSnapshot?.combatantId)?.actor
        ?? game.actors?.get?.(attackerActorId)
        ?? null)
    : null;
  const exclusionReasons = (category === "self")
    ? new Map()
    : getCannotTargetReasons(attackerActor);
  const allegianceOverrides = (category === "self") ? [] : getAllegianceOverrides(attackerActor);
  // Must-target (Provoked) — see the dCombat twin above for rationale.
  const mustTarget = (category === "self") ? null : getMustTargetReasons(attackerActor);
  const mustTargetActive = !!mustTarget && mustTarget.kinds.has("attack")
    && combatants.some((c) => {
      const a = c.actor; if (!a) return false;
      return readPropNum(a, ["current_hp", "hp"]) > 0 && mustTarget.uuids.has(a.uuid) && !isSideBlockedFor(a, attackerActor); // a provoker across the Dragon's Gate lapses
    });
  const out = [];
  const excluded = [];
  for (const c of combatants) {
    const token = c.token;
    const actor = c.actor;
    if (!token || !actor) continue;
    // "Nobody may target this creature" is about OTHER creatures. Applied to the
    // creature itself it would empty its own self-pool, silently costing a guest
    // any Self-targeted skill it is ever given. Mirrors the isSelf carve-out in
    // ActionReader's countSceneTargetsForRelation.
    if (c.id !== attackerSnapshot?.combatantId && hasUnconditionalTargetBlock(actor)) continue;
    if (c.id !== attackerSnapshot?.combatantId
      && isTargetBlockedFor(actor, attackerActor, { attackerDisp: attackerSnapshot?.disposition, targetDisp: token.disposition, targetTokenUuid: token.uuid })) continue;
    const disp = token.disposition;
    const hp = readPropNum(actor, ["current_hp", "hp"]);
    // Downed creatures belong to a KO pool only (see targetsKnockedOut).
    if (defeated === "only" ? hp > 0 : hp <= 0) continue;
    let ok = true;
    if (category === "ally" || category === "enemy") {
      const isSelf = c.id === attackerSnapshot?.combatantId;
      const natSide = ((disp === attackerDisp) && (disp !== 0)) ? "ally" : "enemy";
      // Never reclassify the acting creature itself (self-targeting is identity-
      // based; an ally:enemy override must not sweep the actor into its own AoE).
      const effSide = isSelf ? natSide : applyAllegianceOverride(natSide, token.uuid, actor.uuid, allegianceOverrides);
      ok = effSide === category;
    } else if (category === "self") {
      ok = c.id === attackerSnapshot?.combatantId;
    }
    if (!ok) continue;
    if (mustTargetActive && c.id !== attackerSnapshot?.combatantId && !mustTarget.uuids.has(actor.uuid)) {
      excluded.push(Object.freeze({
        combatantId: c.id,
        tokenId: token.id,
        tokenUuid: token.uuid,
        actorId: actor.id,
        actorUuid: actor.uuid,
        name: actor.name,
        tokenImg: token.document?.texture?.src ?? token.texture?.src ?? token.img ?? actor.img ?? null,
        disposition: disp,
        reasons: Object.freeze([mustTarget.reason]),
      }));
      continue;
    }
    if (exclusionReasons.size && exclusionReasons.has(actor.uuid)) {
      excluded.push(Object.freeze({
        combatantId: c.id,
        tokenId: token.id,
        tokenUuid: token.uuid,
        actorId: actor.id,
        actorUuid: actor.uuid,
        name: actor.name,
        tokenImg: token.document?.texture?.src ?? token.texture?.src ?? token.img ?? actor.img ?? null,
        disposition: disp,
        reasons: Object.freeze([...exclusionReasons.get(actor.uuid)]),
      }));
      continue;
    }
    out.push(Object.freeze({
      combatantId: c.id,
      tokenId: token.id,
      tokenUuid: token.uuid,
      actorId: actor.id,
      actorUuid: actor.uuid,
      worldActorUuid: (game.actors?.get?.(token.actorId)?.uuid) ?? actor.uuid,
      name: actor.name,
      tokenImg: token.document?.texture?.src ?? token.texture?.src ?? token.img ?? actor.img ?? null,
      disposition: disp,
      hp,
      maxHp: readPropNum(actor, ["max_hp"]),
      defense: readPropNum(actor, ["defense", "current_def", "def"]),
      magicDefense: readPropNum(actor, ["magic_defense", "current_mdef", "mdef"]),
      affinities: readAffinities(actor),
      conditions: Object.freeze(readActiveConditions(actor)),
      // Informational only — the melee-vs-Flying RULE travels as a synthesised
      // entry in `targetingBlocks` (see getTargetSideBlocks), not from this flag.
      isFlying: targetIsFlying(actor),
      // Living Undead / Zombie — a KO-ally revive may also aim here (A2).
      undeadOrZombie: hp > 0 && isReviveKillTarget(actor),
      targetingBlocks: Object.freeze(getTargetSideBlocks(actor).map((b) =>
        Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]), bypass: b.bypass ?? "" })
      )),
      // "Must include X" taunt (must_be_targeted_by) — distinct from targetingBlocks
      // ("cannot target"): read by collectForcedIncludeTargets to PIN this candidate
      // as a mandatory target, never to exclude anyone.
      forcedInclude: Object.freeze(getTargetSideForcedInclude(actor).map((b) =>
        Object.freeze({ aeName: b.aeName, ranges: Object.freeze([...b.ranges]) })
      )),
    }));
  }
  out.excluded = Object.freeze(excluded);
  return Object.freeze(out);
}

// Snapshot the action result computed by COMPUTE. Used by CONFIRM + RESOLVE.
export function freezeActionResult(obj, _depth = 0) {
  if (!obj || typeof obj !== "object") return obj;
  // NB: explicit lambda — Array.prototype.map passes (value, index, array),
  // which would feed the index in as `_depth` and mis-trip the depth-0 guard.
  if (Array.isArray(obj)) return Object.freeze(obj.map((v) => freezeActionResult(v, _depth + 1)));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = (v && typeof v === "object") ? freezeActionResult(v, _depth + 1) : v;
  }
  // Single source of truth for "this action rolls an accuracy/Check and can
  // therefore MISS". Derived ONCE on the actionResult root (depth 0) from its
  // own `kind` + `isCheck`, so every consumer reads one capability fact instead
  // of re-deriving `kind === "Attack" || isCheck` at each call site — whose
  // half-spellings caused real bugs (weapon attacks don't set the skill-level
  // isCheck prop; offensive spells/Check-skills do but aren't kind "Attack").
  // `kind` stays the routing/economy/UI axis; this is the capability axis.
  // `canMiss` is a readability synonym for `rollsAccuracy`. Guarded to objects
  // that look like an actionResult so unrelated frozen objects are untouched.
  if (_depth === 0 && (out.kind !== undefined || out.isCheck !== undefined)) {
    const rolls = out.kind === "Attack" || !!out.isCheck;
    out.rollsAccuracy = rolls;
    out.canMiss = rolls;
    // Stable per-action-instance id. Generated once for a given card's
    // actionResult and PRESERVED across every re-freeze (each re-freeze spreads
    // `...ar`, so the field is copied in the loop above before we reach here). It
    // lets a NON-DETERMINISTIC card mutation (check_reroll's random rerollDice)
    // memoize its rolled result across the SEPARATE preview + commit passes —
    // without it the two passes roll different dice and the target takes a value
    // that doesn't match the card. Non-actionResult objects never get one.
    if (!out._instanceId) out._instanceId = foundry.utils.randomID();
  }
  return Object.freeze(out);
}

// Re-read live actor HP/MP. Used when the snapshot is stale (rare in v1).
export function readLiveResources(actor) {
  if (!actor) return null;
  try {
    return {
      hp: readPropNum(actor, ["current_hp", "hp"]),
      maxHp: readPropNum(actor, ["max_hp"]),
      mp: readPropNum(actor, ["current_mp", "mp"]),
      maxMp: readPropNum(actor, ["max_mp"]),
    };
  } catch (e) {
    warn("readLiveResources failed", e);
    return null;
  }
}

// Capture a lightweight, serializable snapshot of a creature's reaction-relevant
// state — its active statuses/AEs (name + charges) — BEFORE it can leave battle.
// Threaded onto a queued post-resolve trigger's payload (as `subjectSnapshot`) so
// TARGET_* formula reads still resolve after a lethal KO deletes the token (e.g.
// Chomp stealing a slain target's Burn: the enemy is removed on schedule, then
// the post-resolve steal reads the burn count from here). GENERAL, not
// status-specific — it records every non-disabled AE, so any
// TARGET_AE_CHARGES_* / TARGET_AE_COUNT_* read (Burn, Poison, Grappled, …)
// survives the subject's removal. Extend the shape with resources/attributes as
// more TARGET_* identifiers need post-removal reads.
export function captureSubjectSnapshot(actor) {
  if (!actor) return null;
  try {
    const effects = actor.effects?.contents ?? Array.from(actor.effects ?? []);
    // From HP, the crisis reactor's own rule, not from the Crisis effect: that is
    // applied a moment after the HP write, so a second hit in the same action could
    // find it missing.
    const hp = Number(actor.system?.props?.current_hp);
    const threshold = crisisThreshold(actor);
    return {
      inCrisis: Number.isFinite(hp) && threshold != null && hp <= threshold,
      hp: Number.isFinite(hp) ? hp : null,
      crisisAt: threshold,
      effects: effects
        .filter((e) => !e.disabled)
        .map((e) => ({
          name: String(e?.name ?? "").trim(),
          charges: Number(e?.flags?.[FLAG_NS]?.charges ?? 0) || 0,
        })),
    };
  } catch (e) {
    warn("captureSubjectSnapshot failed", e);
    return null;
  }
}
