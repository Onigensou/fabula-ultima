// Equipment swap — director-native helpers.
//
// Mirrors the legacy `[Macro] Equipment.js` data shape and commit logic
// so an actor swapped via the director's Equipment card has identical
// downstream state to a swap done through the legacy dialog:
//
//   - actor.system.props.main_hand / off_hand / accessory_name /
//     accessory2_name (display strings)
//   - actor.system.props.main_attrib_1/2 + off_attrib_1/2 (attribute pair
//     the Attack action will read from snapshot)
//   - actor.system.props.weapon1_base_mod / weapon1_base_damage / off_base_mod_1/2
//     (BASE check + damage; CSB recomputes the displayed weapon1_mod /
//     off_mod_1 from these + actor-level buffs)
//   - actor.system.props.weapon1_damagetype / weapon2_damagetype
//   - actor.system.props.main_details / off_details (description for sheet)
//   - actor.system.props.accessory_details / accessory2_details
//   - per-item `system.props.isEquipped` toggle (for items that appear in
//     the equipment selector to know what's worn)
//   - per-item Active Effects' `disabled` flag (items grant stat bonuses
//     via embedded AEs; toggling disabled syncs the bonus to equip state)
//
// Armor is intentionally NOT swappable here — RAW Core p.70: "you can't
// equip or put away [armor] -- there's simply not enough time for that
// during a single action." Legacy macro hides armor mid-combat too.

import { log, warn } from "./logger.js";
import { reconcileSetBonuses, withManagedEquip } from "./set-bonus.js";
import { getRegistry, resolveClass } from "../levelup-system/class-registry.js";
import { NAME as CODE_BACKED_NAME } from "../shared/code-backed-content.js";
import { resolveWornSlots, slotStamp } from "../shared/equipped-gear.js";
import { isTwoHandedFor, armorSlotWeaponCategories, fitsArmorSlotShape, canWieldInArmorSlot } from "../shared/hand-slots.js";

const FLAG_NS = "fabula-ultima-companion";

const ITEM_TYPE_WEAPON    = "weapon";
const ITEM_TYPE_SHIELD    = "shield";
const ITEM_TYPE_ACCESSORY = "accessory";
const ITEM_TYPE_ARMOR     = "armor";

// RAW Core p.???: shields can only be equipped in the OFF-hand slot.
// Dual Shieldbearer (Guardian Skill) relaxes this — owners may equip a
// shield in the main hand as well. Author-side gate read on both the
// UI (filter main-slot candidates) and the apply-side (reject stale
// submissions). Defaults to "no" → main-hand-shield blocked unless the
// actor owns the named skill.
// Declared in shared/code-backed-content.js (match: "exact" — this comparison is
// case-SENSITIVE, unlike most name lookups). That registry is the only place the
// fact "Dual Shieldbearer is implemented, in here" is discoverable.
const DSB_SKILL_NAME = CODE_BACKED_NAME.DUAL_SHIELDBEARER;
function actorOwnsDualShieldbearer(actor) {
  const items = actor?.items?.contents ?? (Array.isArray(actor?.items) ? actor.items : []);
  for (const item of items) {
    if (String(item?.name ?? "").trim() === DSB_SKILL_NAME) return true;
  }
  return false;
}

// Items flagged `hiddenUntilBattleEnd` (e.g. the Encyclopedia after its active
// skill makes it "disappear from your inventory until the end of this scene")
// must not appear in the Equipment picker NOR be re-equippable. Filtering them
// out of partitionInventory covers both — it feeds the card candidates AND
// applyEquipmentSwap. The flag is cleared at battle end (battle-end-cleanup).
function isHiddenItem(it) {
  return !!it?.flags?.["fabula-ultima-companion"]?.hiddenUntilBattleEnd;
}

// ─── Equip legality ─────────────────────────────────────────────────────
//
// Three separate rules, three separate sources — collected here so there is ONE
// definition of "can this actor wear this, in this slot":
//
//   martial weapons/shields → granted by CLASSES (class_list → class registry's
//                             martial*_equippable flags). There is no actor-level
//                             flag for these.
//   martial armor          → actor prop `is_martialarmor`
//   hand slots             → a two-handed weapon occupies both hands
//   shield in main hand    → Dual Shieldbearer (enforced authoritatively below
//                            in _applyEquipmentSwap; surfaced here for the UI)
//
// This is a PREDICATE, not a gate: applyEquipmentSwap does not reject on martial
// grounds, because adding a new rejection to the combat path would change
// behaviour that works today. Callers use it to disable options and explain why.
// Wiring BD's Equipment card to honour it is a deliberate, separate change.

/** Which martial proficiency an item requires, or null. Mirrors CC's martialNeed. */
export function martialNeedOf(item) {
  const p = item?.system?.props ?? {};
  if (!p.isMartial) return null;
  const type = String(p.item_type ?? "").toLowerCase();
  if (type === ITEM_TYPE_ARMOR) return "armor";
  if (type === ITEM_TYPE_SHIELD) return "shield";
  return String(p.weapon_range ?? "").toLowerCase() === "ranged" ? "ranged" : "melee";
}

/**
 * What martial proficiencies this actor actually has.
 * Weapons/shields come from the classes they own; armor is its own actor flag.
 * Fails OPEN on a registry miss — a missing class definition must not silently
 * tell a player they can't use gear they can.
 */
export function martialGrants(actor) {
  const out = { melee: false, ranged: false, armor: false, shield: false, resolved: true };
  if (!actor) return out;

  out.armor = !!actor.system?.props?.is_martialarmor;

  // Direct import — getRegistry() is synchronous and cached per boot, and is NOT
  // exposed on FUCompanion.api (a global lookup would just fail open forever).
  // class-registry only imports levelup-const, so there is no cycle back here.
  let registry = null;
  try {
    registry = getRegistry() ?? null;
  } catch { /* fall through — treated as unresolved below */ }

  const rows = Object.values(actor.system?.props?.class_list ?? {})
    .filter((r) => r && !r.$deleted && String(r.class_name ?? "").trim());

  if (!registry?.byKey) {
    // No registry available — we cannot prove a class grant either way.
    out.resolved = false;
    return out;
  }

  for (const row of rows) {
    // resolveClass matches the way the registry keys classes (idKey), so a
    // drifted spelling ("Dark Blade" / "Darkblade") still finds its class. The
    // registry is { byKey, list, duplicates } — reading it as a flat list once
    // matched nothing, and every martial item was refused to everyone.
    const cls = resolveClass(row.class_name);
    if (!cls) { out.resolved = false; continue; }   // a class we cannot read: fail open
    const free = cls.free ?? {};
    if (free.martialMelee) out.melee = true;
    if (free.martialRanged) out.ranged = true;
    if (free.martialArmor) out.armor = true;
    if (free.martialShield) out.shield = true;
  }
  return out;
}

// Item-declared equip restrictions: an `equip_restrict` change on one of the
// item's own effects (read whether or not it is worn — the rule is about the
// pairing). Values:
//   "no_shield"                 nothing worn with it may be a shield (Luchador Gloves)
//   "weapon_category:a,b"       every weapon worn with it is one of these
//                               categories (Luchador Mask: brawling)
// Checked both ways: the candidate's rules against what stays worn, and what
// stays worn against the candidate. Returns a player-facing reason or null.
function equipRestrictionsOf(item) {
  const out = [];
  for (const ae of item?.effects ?? []) {
    for (const ch of (ae?.changes ?? [])) if (ch?.key === "equip_restrict") out.push(String(ch.value ?? "").trim().toLowerCase());
  }
  return out.filter(Boolean);
}
function restrictionBreach(restrictor, other) {
  const type = String(other?.system?.props?.item_type ?? "").toLowerCase();
  for (const r of equipRestrictionsOf(restrictor)) {
    if (r === "no_shield" && type === ITEM_TYPE_SHIELD) return `${restrictor.name}: cannot be worn with a shield`;
    const m = /^weapon_category\s*:\s*(.+)$/.exec(r);
    if (m && type === ITEM_TYPE_WEAPON) {
      const cats = m[1].split(/[\s,]+/).filter(Boolean);
      const cat = String(other.system?.props?.category ?? "").trim().toLowerCase();
      if (!cats.includes(cat)) return `${restrictor.name}: ${cats.map((c) => c[0].toUpperCase() + c.slice(1)).join(" / ")} weapons only`;
    }
  }
  return null;
}
function equipRestrictionClash(actor, item, slotKey) {
  const worn = resolveWornItems(actor);
  const p = item.system?.props ?? {};
  const twoHandedMain = slotKey === "main" && String(p.item_type ?? "").toLowerCase() !== ITEM_TYPE_SHIELD
    && isTwoHandedFor(actor, item);   // a skill may hold the category in one hand: shared/hand-slots.js
  const staying = [
    slotKey !== "main" ? worn.main : null,
    slotKey !== "off" && !twoHandedMain ? worn.off : null,
    slotKey !== "accessory1" ? worn.acc1 : null,
    slotKey !== "accessory2" ? worn.acc2 : null,
    slotKey !== "armor" ? worn.armorWorn : null,
    slotKey !== "armor" ? worn.armorHand : null,
  ].filter((it) => it && it.id !== item.id);
  for (const other of staying) {
    const why = restrictionBreach(item, other) ?? restrictionBreach(other, item);
    if (why) return why;
  }
  return null;
}

/**
 * Can `item` go in `slotKey` on `actor` right now?
 * @returns {{ok:boolean, reason:string|null}} reason is player-facing text.
 */
export function canEquip(actor, item, slotKey) {
  const ok = { ok: true, reason: null };
  if (!actor || !item || !slotKey) return ok;

  const p = item.system?.props ?? {};
  const type = String(p.item_type ?? "").toLowerCase();

  // ── slot/type sanity ────────────────────────────────────────────────────
  const handSlot = slotKey === "main" || slotKey === "off";
  if (handSlot && !(type === ITEM_TYPE_WEAPON || type === ITEM_TYPE_SHIELD)) {
    return { ok: false, reason: "Not a hand-slot item" };
  }
  if (slotKey.startsWith("accessory") && type !== ITEM_TYPE_ACCESSORY) {
    return { ok: false, reason: "Not an accessory" };
  }
  if (slotKey === "armor" && type === ITEM_TYPE_WEAPON) {
    // Triple Slash: a one-handed melee dagger / sword as a second off-hand, while both hands hold
    // one too (shared/hand-slots.js). The weapon must not already be in a hand.
    const cats = armorSlotWeaponCategories(actor);
    if (!cats.length) return { ok: false, reason: "Not armor" };
    if (!fitsArmorSlotShape(item, cats)) return { ok: false, reason: "Only a one-handed melee dagger or sword fits the armor slot" };
    const worn = resolveWornItems(actor);
    if (worn.main?.id === item.id || worn.off?.id === item.id) return { ok: false, reason: "Already in a hand" };
    if (!canWieldInArmorSlot(actor, item, { main: worn.main, off: worn.off })) {
      return { ok: false, reason: "Needs a one-handed melee dagger or sword in each hand" };
    }
  } else if (slotKey === "armor" && type !== ITEM_TYPE_ARMOR) {
    return { ok: false, reason: "Not armor" };
  }

  // ── hand-slot rules ─────────────────────────────────────────────────────
  const isTwoHanded = type !== ITEM_TYPE_SHIELD
    && isTwoHandedFor(actor, item);   // shared/hand-slots.js (Book and Blade: arcane in one hand)

  if (isTwoHanded && slotKey === "off") {
    return { ok: false, reason: "Two-handed — main hand only" };
  }
  if (isTwoHanded && slotKey === "main") {
    // Legal, but it costs the other hand. Callers surface this as a warning.
    ok.reason = "Two-handed — frees the off hand";
  }
  if (type === ITEM_TYPE_SHIELD && slotKey === "main" && !actorOwnsDualShieldbearer(actor)) {
    return { ok: false, reason: "Shields need Dual Shieldbearer for the main hand" };
  }
  // A two-handed weapon already worn in the main hand blocks the off hand.
  if (slotKey === "off") {
    const worn = equippedWeaponInSlot(actor, "main");
    const wornTwoH = worn && isTwoHandedFor(actor, worn);
    if (wornTwoH) return { ok: false, reason: `${worn.name} is two-handed` };
  }
  // A weapon worn in the armor slot (Triple Slash) needs a fitting weapon in each hand.
  if (handSlot && !ok.reason) {
    const worn = resolveWornItems(actor);
    if (worn.armorHand && worn.armorHand.id !== item.id) {
      const main = slotKey === "main" ? item : (worn.main?.id === item.id ? null : worn.main);
      const off = slotKey === "off" ? item : (isTwoHanded || worn.off?.id === item.id ? null : worn.off);
      if (!canWieldInArmorSlot(actor, worn.armorHand, { main, off })) ok.reason = `Unequips ${worn.armorHand.name} (armor slot)`;
    }
  }

  // ── item equip restrictions (both directions) ──────────────────────────
  const clash = equipRestrictionClash(actor, item, slotKey);
  if (clash) return { ok: false, reason: clash };

  // ── martial proficiency ─────────────────────────────────────────────────
  const need = martialNeedOf(item);
  if (need) {
    const grants = martialGrants(actor);
    // Unresolved registry → don't block; the player knows their own classes.
    if (grants.resolved && !grants[need]) {
      const label = { melee: "martial melee", ranged: "martial ranged", armor: "martial armor", shield: "martial shields" }[need];
      return { ok: false, reason: `Requires ${label} proficiency` };
    }
  }

  return ok;
}

// Pull every equipment-relevant item off the actor, grouped by category.
function partitionInventory(actor) {
  const all = Array.from(actor?.items ?? []).filter((i) => !isHiddenItem(i));
  return {
    weapons:     all.filter((i) => i?.system?.props?.item_type === ITEM_TYPE_WEAPON),
    shields:     all.filter((i) => i?.system?.props?.item_type === ITEM_TYPE_SHIELD),
    accessories: all.filter((i) => i?.system?.props?.item_type === ITEM_TYPE_ACCESSORY),
    armor:       all.filter((i) => i?.system?.props?.item_type === ITEM_TYPE_ARMOR),
  };
}

/**
 * The item worn in each slot. Identity is the item ID in the actor's equipSlots
 * flag; the name props are the label and the fallback (resolution order in
 * shared/equipped-gear.js — including the distinct-copy rule for two items that
 * share a name). Pools come from partitionInventory, so hidden items are never worn.
 */
export function resolveWornItems(actor) {
  const inv = partitionInventory(actor);
  const handItems = [...inv.weapons, ...inv.shields];
  const worn = resolveWornSlots(actor, { handPool: handItems, accessoryPool: inv.accessories });
  // Armor has no slot prop — its own isEquipped is the source of truth.
  const armorWorn = inv.armor.find((a) => !!a?.system?.props?.isEquipped) ?? null;
  // armorHand: a weapon worn in the armor slot (Triple Slash) — null while an armor is worn.
  return { ...inv, handItems, main: worn.main, off: worn.off, acc1: worn.acc1, acc2: worn.acc2, armorHand: worn.armorHand, armorWorn };
}

// ─── Weapon FORMS (Transform) ───────────────────────────────────────────
//
// A weapon may define alternate FORMS that share the weapon's identity (it's
// the SAME Item, so its linked skills are retained) and re-project a subset of
// its combat stats — element / weapon type / damage / accuracy. The form table
// lives on the weapon's own props (`weapon_forms`, CSB-coerced to an object
// keyed "0","1",… — same as weapon_list), with a flag fallback. The active
// form index is a runtime flag (`activeForm`, 0 = base). The actual stat
// re-projection happens in resolveAttackerWeapon (snapshot.js); here we only
// surface the table for the Equipment card and toggle the selection flag.
//
// Returns a normalised, render-ready array (≥2 forms) or null.
function weaponFormsOf(item) {
  const raw = item?.system?.props?.weapon_forms;
  const arr = (raw && typeof raw === "object")
    ? Object.values(raw)
    : (Array.isArray(item?.flags?.[FLAG_NS]?.weaponForms) ? item.flags[FLAG_NS].weaponForms : null);
  if (!Array.isArray(arr) || arr.length < 2) return null;
  // Shown values are what the attack will use: the item's LIVE damage/accuracy
  // plus the form's offset from form 0 (same rule as snapshot.resolveAttackerWeapon),
  // so a refined weapon's forms show the refine too.
  const n = (v) => (v === undefined || v === null || String(v).trim() === "") ? NaN : Number(v);
  const ip = item?.system?.props ?? {};
  const liveDmg = Number(ip.damage_bonus ?? 0) || 0;
  const liveAcc = Number(ip.check_bonus ?? 0) || 0;
  const refDmg = Number.isFinite(n(arr[0]?.damage_bonus)) ? n(arr[0].damage_bonus) : liveDmg;
  const refAcc = Number.isFinite(n(arr[0]?.check_bonus)) ? n(arr[0].check_bonus) : liveAcc;
  const eff = (v, live, ref) => Number.isFinite(n(v)) ? live + (n(v) - ref) : live;
  return arr.map((f, i) => ({
    idx: i,
    label: String(f?.label ?? f?.type_damage ?? `Form ${i + 1}`),
    element: String(f?.type_damage ?? ""),
    weaponType: String(f?.weapon_type ?? ""),
    damageBonus: eff(f?.damage_bonus, liveDmg, refDmg),
    checkBonus: eff(f?.check_bonus, liveAcc, refAcc),
    // Transforming weapons (Lionheart): optional per-form accuracy pair + range.
    attackStat: (f?.rolled_atr1 && f?.rolled_atr2) ? `${String(f.rolled_atr1).toUpperCase()}+${String(f.rolled_atr2).toUpperCase()}` : null,
    range: f?.weapon_range ? String(f.weapon_range) : null,
  }));
}

// After a form change in combat, tell the wielder's reactions about it:
// `creature_transforms_weapon` (subject = the wielder). A weapon's own passive
// can then react to ITS transform (Lionheart: entering Gun form grants a
// Cartridge + 15 Shield) via the TRANSFORMED_TO_FORM identifier. Forced pass
// only, GM + in-combat only — out of combat a transform is just a stat swap.
async function dispatchWeaponTransformed(actor, item, fromIdx, toIdx) {
  try {
    if (!game.user?.isGM) return;
    const director = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
    const dc = director?.dCombat;
    if (!dc?.started || dc.ended) return;
    const token = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid)
      ?? canvas?.tokens?.placeables?.find((t) => t.actor?.id === actor.id) ?? null;
    if (!token) return;
    const { dispatchReactionMenu } = await import("./standalone-reactions.js");
    await dispatchReactionMenu({
      director, reactor: token.actor ?? actor, token, trigger: "creature_transforms_weapon",
      payload: {
        trigger: "creature_transforms_weapon", transformedItemUuid: item.uuid, transformedItemId: item.id,
        formIndex: toIdx, fromFormIndex: fromIdx, sourceActorUuid: null, round: dc.round ?? null,
      },
      scope: null, scene: null, phase: "forced",
    });
  } catch (e) { warn("dispatchWeaponTransformed threw", e); }
}
function activeFormOf(item) {
  return Number(item?.flags?.[FLAG_NS]?.activeForm ?? 0) || 0;
}

// Resolve the weapon Item currently worn in a hand slot ("main" | "off") by
// matching the actor's slot prop (main_hand / off_hand) against item names —
// the same source-of-truth resolveAttackerWeapon + the equip slot props use.
function equippedWeaponInSlot(actor, slotKey) {
  const worn = resolveWornItems(actor);
  const item = slotKey === "off" ? worn.off : worn.main;
  return item?.system?.props?.item_type === ITEM_TYPE_WEAPON ? item : null;
}

// Set the active form on the weapon worn in `slotKey`. Idempotent (no write
// when already on that form). Returns a change descriptor for the card summary.
export async function applyWeaponForm(actor, slotKey, formIdx) {
  if (!actor) return { changed: false };
  const item = equippedWeaponInSlot(actor, slotKey);
  if (!item) return { changed: false };
  const forms = weaponFormsOf(item);
  if (!forms) return { changed: false };
  const idx = Math.max(0, Math.min(Number(formIdx) | 0, forms.length - 1));
  const cur = activeFormOf(item);
  const base = { slot: slotKey, weaponName: item.name, formIdx: idx, formLabel: forms[idx].label };
  if (cur === idx) return { changed: false, ...base };
  try {
    await item.setFlag(FLAG_NS, "activeForm", idx);
  } catch (e) {
    warn(`applyWeaponForm: setFlag failed on ${item.name}`, e);
    return { changed: false, ...base };
  }
  log(`applyWeaponForm: ${actor.name}'s ${item.name} → ${forms[idx].label} (form ${idx})`);
  await dispatchWeaponTransformed(actor, item, cur, idx);
  return { changed: true, fromIdx: cur, ...base };
}

// The hand ("main" | "off") that holds this weapon Item, or null when it is not in hand.
export function weaponSlotOfItem(actor, item) {
  if (!actor || !item) return null;
  const worn = resolveWornItems(actor);
  if (worn.main?.id === item.id) return "main";
  if (worn.off?.id === item.id) return "off";
  return null;
}
// How many forms the weapon in that hand has (0 when none).
export function weaponFormCount(actor, slotKey) {
  return weaponFormsOf(equippedWeaponInSlot(actor, slotKey))?.length ?? 0;
}

// Apply a { main, off } → formIndex selection map (the shape the Equipment card
// collects). Skips slots not present / not finite. Returns { changed, changes[] }.
export async function applyWeaponFormSelections(actor, selections) {
  const out = { changed: false, changes: [] };
  if (!actor || !selections || typeof selections !== "object") return out;
  for (const slotKey of ["main", "off"]) {
    if (!(slotKey in selections)) continue;
    const idx = Number(selections[slotKey]);
    if (!Number.isFinite(idx)) continue;
    const r = await applyWeaponForm(actor, slotKey, idx);
    if (r.changed) { out.changed = true; out.changes.push(r); }
  }
  return out;
}

// A weapon's free transform is available for `round` unless its own per-round
// marker already stamps that round (per-weapon scope — each transformable weapon
// has its own once-per-round free transform).
function activeFormFreeAvailable(item, round) {
  const used = Number(item?.flags?.[FLAG_NS]?.transformFreeUsedRound);
  return !(Number.isFinite(used) && used === Number(round));
}

// The currently-equipped item id per slot (null when empty). Mirrors how the
// Equipment card resolves "current" so a no-change submission reads as no change.
function currentEquippedIds(actor) {
  const w = resolveWornItems(actor);
  return {
    main: w.main?.id ?? null,
    off: w.off?.id ?? null,
    accessory1: w.acc1?.id ?? null,
    accessory2: w.acc2?.id ?? null,
    armor: w.armorWorn?.id ?? null,
  };
}

// Decide the Equipment action's turn-economy at confirmation time. Per-weapon
// scope: a transform is free if THAT weapon hasn't used its once-per-round free
// transform. The whole Equipment action is FREE (returns to the menu, no action
// spent) only when there is NO gear swap AND every changed weapon's transform is
// individually free. A gear swap, or any already-used free transform, makes the
// action cost the turn (but the transforms still apply). `freeUsedItemIds` lists
// the weapons that consume their free allowance on this (free) action — RESOLVE
// stamps each so a second free transform of the same weapon this round is paid.
//
// Returns { gearChanged, formChanged, free, freeUsedItemIds }.
export function planEquipmentActionCost(actor, { equipmentSelections, weaponFormSelections } = {}, round = 0) {
  const out = { gearChanged: false, formChanged: false, free: true, freeUsedItemIds: [] };
  if (!actor) return out;

  if (equipmentSelections && typeof equipmentSelections === "object") {
    const cur = currentEquippedIds(actor);
    for (const k of ["main", "off", "accessory1", "accessory2", "armor"]) {
      if (!(k in equipmentSelections)) continue;
      if ((equipmentSelections[k] || null) !== (cur[k] || null)) { out.gearChanged = true; break; }
    }
  }

  const slotPlans = [];
  if (weaponFormSelections && typeof weaponFormSelections === "object") {
    for (const slotKey of ["main", "off"]) {
      if (!(slotKey in weaponFormSelections)) continue;
      const weapon = equippedWeaponInSlot(actor, slotKey);
      const forms = weaponFormsOf(weapon);
      if (!weapon || !forms) continue;
      const want = Math.max(0, Math.min(Number(weaponFormSelections[slotKey]) | 0, forms.length - 1));
      if (want === activeFormOf(weapon)) continue; // no change in this slot
      out.formChanged = true;
      slotPlans.push({ itemId: weapon.id, freeAvail: activeFormFreeAvailable(weapon, round) });
    }
  }

  const paidTransform = slotPlans.some((p) => !p.freeAvail);
  out.free = !out.gearChanged && !paidTransform;
  out.freeUsedItemIds = out.free ? slotPlans.filter((p) => p.freeAvail).map((p) => p.itemId) : [];
  return out;
}

// Public: gather everything the Equipment card needs to render the
// 4 slots (Main, Off, Acc 1, Acc 2) with current selection + candidates.
//
// Shape:
//   {
//     slots: [
//       { key: "main"|"off"|"accessory1"|"accessory2",
//         label: "Main Hand"|...,
//         currentItemId: string|null,
//         currentName: string,
//         candidates: [
//           { id, name, img, typeIcon, category: "weapon"|"shield"|"accessory",
//             element: string|null,     // damage type (Fire/Physical/…) — weapons only
//             weaponType: string|null,  // sword/bow/brawling/… — weapons only
//             attackStat: string|null,  // "DEX+INS" — weapons only
//             defenseLine: string|null, // "DEF +1 • MDEF +1" — shields only
//             isTwoHanded: bool,        // true when hand_slots === "Two-handed"
//             checkBonus: number,       // weapons only — accuracy modifier
//             damageBonus: number,      // weapons only — damage modifier
//             description: string       // raw HTML, surfaced via tooltip
//           }, ...
//         ]
//       }, ...
//     ],
//     hasUnarmed: bool,
//   }
// Exported so the Treasure Roulette equip-comparison window can describe a
// not-yet-owned template item with the SAME field set the Equipment card shows.
// Pure read-only projection — no behaviour change for BD.
export function buildHandCandidate(it, actor = null) {
  const p = it.system?.props ?? {};
  const isShield = p.item_type === ITEM_TYPE_SHIELD;
  // `hand_slots` is a string ("One-handed" / "Two-handed") per the
  // [Item] template — see Game Object/Template/[Item] Blazing Sword.json.
  // Match case-insensitively + on the substring "two" so any locale or
  // capitalisation variant still trips the flag.
  const handSlotsRaw = String(p.hand_slots ?? "").trim();
  // With an actor, a skill may hold the category in one hand (shared/hand-slots.js); without one, the item's own data.
  const isTwoHanded = !isShield && (actor ? isTwoHandedFor(actor, it) : handSlotsRaw.toLowerCase().includes("two"));
  const base = {
    id: it.id,
    name: p.name ?? it.name ?? "(unnamed)",
    img: it.img ?? null,
    category: p.item_type ?? "weapon",
    typeIcon: isShield ? "🛡️" : "⚔️",
    element: null,
    weaponType: null,
    weaponRange: null,
    handSlots: null,
    isMartial: false,
    rarity: null,
    attackStat: null,
    defenseLine: null,
    isTwoHanded,
    checkBonus: 0,
    damageBonus: 0,
    description: String(p.description ?? ""),
  };
  if (isShield) {
    const def  = Number(p.item_def_bonus ?? 0)  || 0;
    const mdef = Number(p.item_mdef_bonus ?? 0) || 0;
    base.defenseLine = `DEF ${def >= 0 ? "+" : ""}${def} • MDEF ${mdef >= 0 ? "+" : ""}${mdef}`;
    base.handSlots = handSlotsRaw || null;
    base.rarity    = String(p.item_rarity ?? "") || null;
  } else {
    base.element     = String(p.type_damage ?? "Physical");
    // CSB stores weapon class in `category` (Arcane / Bow / Spear / Sword …);
    // legacy world data sometimes has `weapon_type` or `type` instead.
    base.weaponType  = String(p.category ?? p.weapon_type ?? p.type ?? "");
    base.weaponRange = String(p.weapon_range ?? "") || null;
    base.handSlots   = handSlotsRaw || null;
    base.isMartial   = !!p.isMartial;
    base.rarity      = String(p.item_rarity ?? "") || null;
    base.checkBonus  = Number(p.check_bonus ?? 0)  || 0;
    base.damageBonus = Number(p.damage_bonus ?? 0) || 0;
    const a1 = String(p.rolled_atr1 ?? "").toUpperCase();
    const a2 = String(p.rolled_atr2 ?? "").toUpperCase();
    base.attackStat = a1 && a2 ? `${a1} + ${a2}` : (a1 || a2 || null);
  }
  return base;
}
export function buildAccCandidate(it) {
  const p = it.system?.props ?? {};
  return {
    id: it.id,
    name: p.name ?? it.name ?? "(unnamed)",
    img: it.img ?? null,
    category: "accessory",
    typeIcon: "🔮",
    element: null,
    weaponType: null,
    attackStat: null,
    defenseLine: null,
    isTwoHanded: false,
    description: String(p.description ?? ""),
  };
}
export function buildArmorCandidate(it) {
  const p = it.system?.props ?? {};
  const def  = Number(p.item_def_bonus ?? 0)  || 0;
  const mdef = Number(p.item_mdef_bonus ?? 0) || 0;
  return {
    id: it.id,
    name: p.name ?? it.name ?? "(unnamed)",
    img: it.img ?? null,
    category: "armor",
    typeIcon: "🛡️",
    element: null,
    weaponType: null,
    attackStat: null,
    defenseLine: `DEF ${def >= 0 ? "+" : ""}${def} • MDEF ${mdef >= 0 ? "+" : ""}${mdef}`,
    isTwoHanded: false,
    isMartial: !!p.isMartial,
    rarity: String(p.item_rarity ?? "") || null,
    description: String(p.description ?? ""),
  };
}

// `includeArmor` adds a 5th "armor" slot — RAW forbids armor swaps mid-combat,
// so it's opt-in and the caller only enables it inside a debug/lean battle.
// `armorWeapons` (with includeArmor) also offers the weapons that may be worn in the armor slot
// (armor_slot_weapon_categories — Triple Slash); out-of-battle equip flows only.
export function gatherEquipmentSlots(actor, { round = null, includeArmor = false, armorWeapons = false } = {}) {
  if (!actor) return { slots: [], hasUnarmed: false };

  const worn = resolveWornItems(actor);
  const { accessories, armor, handItems } = worn;

  // Main-hand-shield gate. RAW: shields are off-hand by default; the
  // Dual Shieldbearer skill relaxes the rule for owners. UI hides
  // shields from the main slot's candidate list when the actor doesn't
  // own the skill. applyEquipmentSwap repeats the check authoritatively.
  const allowShieldInMain = actorOwnsDualShieldbearer(actor);
  const mainHandItems = allowShieldInMain
    ? handItems
    : handItems.filter((i) => i?.system?.props?.item_type !== ITEM_TYPE_SHIELD);
  const mainHandCandidates = mainHandItems.map((it) => buildHandCandidate(it, actor));
  const offHandCandidates  = handItems.map((it) => buildHandCandidate(it, actor));
  const accCandidates      = accessories.map(buildAccCandidate);

  const mainIdx = worn.main ? handItems.indexOf(worn.main) : -1;
  const offIdx  = worn.off ? handItems.indexOf(worn.off) : -1;
  const acc1Idx = worn.acc1 ? accessories.indexOf(worn.acc1) : -1;
  const acc2Idx = worn.acc2 ? accessories.indexOf(worn.acc2) : -1;

  return {
    slots: [
      {
        key: "main", label: "Main Hand",
        currentItemId: mainIdx >= 0 ? handItems[mainIdx].id : null,
        currentName: mainIdx >= 0 ? handItems[mainIdx].system?.props?.name : "Unarmed",
        candidates: mainHandCandidates,
        forms: mainIdx >= 0 ? weaponFormsOf(handItems[mainIdx]) : null,
        activeForm: mainIdx >= 0 ? activeFormOf(handItems[mainIdx]) : 0,
        freeAvail: (mainIdx >= 0 && round != null) ? activeFormFreeAvailable(handItems[mainIdx], round) : true,
      },
      {
        key: "off", label: "Off Hand",
        currentItemId: offIdx >= 0 ? handItems[offIdx].id : null,
        currentName: offIdx >= 0 ? handItems[offIdx].system?.props?.name : "Unarmed",
        candidates: offHandCandidates,
        forms: offIdx >= 0 ? weaponFormsOf(handItems[offIdx]) : null,
        activeForm: offIdx >= 0 ? activeFormOf(handItems[offIdx]) : 0,
        freeAvail: (offIdx >= 0 && round != null) ? activeFormFreeAvailable(handItems[offIdx], round) : true,
      },
      {
        key: "accessory1", label: "Accessory",
        currentItemId: acc1Idx >= 0 ? accessories[acc1Idx].id : null,
        currentName: acc1Idx >= 0 ? accessories[acc1Idx].system?.props?.name : "—",
        candidates: accCandidates,
      },
      {
        key: "accessory2", label: "Accessory 2",
        currentItemId: acc2Idx >= 0 ? accessories[acc2Idx].id : null,
        currentName: acc2Idx >= 0 ? accessories[acc2Idx].system?.props?.name : "—",
        candidates: accCandidates,
      },
      // Armor (debug-battle only). Single slot — its own `isEquipped` is the
      // source of truth (no hand/accessory slot prop). Omitted entirely unless
      // includeArmor, so a normal battle's card is unchanged.
      // A weapon worn in the armor slot (Triple Slash) shows as the slot's item; weapons are
      // offered as candidates only with `armorWeapons` (the out-of-battle Party Menu) — the
      // in-battle Equipment card never changes the armor slot's weapon.
      ...(includeArmor ? [(() => {
        const wornArmor = worn.armorHand ?? worn.armorWorn;
        const cats = armorWeapons ? armorSlotWeaponCategories(actor) : [];
        const weaponCands = cats.length
          ? worn.weapons.filter((w) => fitsArmorSlotShape(w, cats)).map((w) => buildHandCandidate(w, actor))
          : [];
        return {
          key: "armor", label: "Armor",
          currentItemId: wornArmor?.id ?? null,
          currentName: wornArmor?.system?.props?.name ?? "—",
          candidates: [...armor.map(buildArmorCandidate), ...weaponCands],
        };
      })()] : []),
    ],
    hasUnarmed: true,
  };
}

// ─── Active Effect sync helpers (mirrors legacy queueItemEffectState) ──

function unpackContainer(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object") return Object.values(value);
  return [];
}

function getConfiguredItemEffectRefs(item) {
  return [
    ...unpackContainer(item?.system?.props?.item_activeEffect),
    ...unpackContainer(item?.system?.item_activeEffect),
    ...unpackContainer(item?.item_activeEffect),
  ].filter(Boolean);
}

function findOwnedEffectMatch(item, ref) {
  const all = item?.effects?.contents ?? [];
  if (!all.length || !ref) return null;
  const directId = ref._id ?? ref.id ?? null;
  if (directId && item.effects?.get(directId)) return item.effects.get(directId);

  const refFlags = ref.flags?.["custom-system-builder"] ?? {};
  const refOriginalId   = refFlags.originalId   ?? ref.originalId   ?? null;
  const refOriginalUuid = refFlags.originalUuid ?? ref.originalUuid ?? null;
  if (refOriginalId) {
    const m = all.find((fx) => (fx.flags?.["custom-system-builder"]?.originalId ?? null) === refOriginalId);
    if (m) return m;
  }
  if (refOriginalUuid) {
    const m = all.find((fx) => (fx.flags?.["custom-system-builder"]?.originalUuid ?? null) === refOriginalUuid);
    if (m) return m;
  }
  const refName = String(ref.name ?? "").trim().toLowerCase();
  if (refName) {
    const m = all.find((fx) => String(fx.name ?? "").trim().toLowerCase() === refName);
    if (m) return m;
  }
  return null;
}

// An item's own AEs serve two unrelated purposes, and only one of them tracks
// equip state:
//
//   • EQUIP-LINKED — a `transfer:true` bonus, or a `deriveStatus` rule (the
//     reactor gates on BOTH `disabled` and the carrier's isEquipped, and its
//     equip gate is opt-out, so read the spec rather than testing for it).
//     These must be enabled iff the item is worn.
//   • TEMPLATES — the AE an `apply_ae` row clones onto a target. That path copies
//     the template verbatim and never resets `disabled` (skill-effects.js:6062),
//     so disabling one silently makes every FUTURE grant inert.
//
// Flipping the second kind is a real defect with real damage: Blacksmith Shade's
// "Muscly Arm" was found in live world data with its "Frightened" and "Stagger"
// templates disabled against a master that has both enabled. 544 of 1136 item
// AEs are transfer:false and all but one are templates or status containers, so
// the untargeted fallback below was flipping ~48% of the corpus for no reason.
export function isEquipLinkedEffect(e) {
  // A carried trinket (Life Charm: "used automatically when HP reaches 0" while in the
  // inventory) works without being equipped: its transfer AE is never equip-linked.
  if (isCarriedEffect(e)) return false;
  if (e?.transfer === true) return true;
  const spec = e?.flags?.[FLAG_NS]?.deriveStatus;
  if (!spec) return false;
  return (Array.isArray(spec) ? spec : [spec]).some((r) => r?.requireEquipped !== false);
}

// flags.fabula-ultima-companion.activeWhileCarried — the AE stays on while the item is
// merely carried; no equip path may disable it.
export function isCarriedEffect(e) {
  const v = e?.flags?.[FLAG_NS]?.activeWhileCarried;
  return v === true || v === "true";
}

function resolveItemEffectDocs(item) {
  const owned = item?.effects?.contents ?? [];
  if (!owned.length) return [];
  const refs = getConfiguredItemEffectRefs(item);
  // Explicit `item_activeEffect` refs are author intent and are honoured as
  // given. The FALLBACK is what needed narrowing — "every owned effect" swept up
  // templates alongside bonuses.
  if (!refs.length) return owned.filter(isEquipLinkedEffect);
  const out = new Map();
  for (const ref of refs) {
    const live = findOwnedEffectMatch(item, ref);
    if (live && !isCarriedEffect(live)) out.set(live.id, live);
  }
  return out.size ? [...out.values()] : owned.filter(isEquipLinkedEffect);
}

// Sync an item's resident AE `disabled` state to its OWN `isEquipped` prop.
//
// The slot-driven paths (applyEquipmentSwap / reconcileEquip) toggle AE-disabled
// for hand/accessory gear off the SLOT source-of-truth. Armor has no slot — it's
// equipped directly on the CSB sheet, so its own `isEquipped` IS the truth. This
// helper closes the loop for such gear: a worn item's effects are enabled, an
// unworn item's effects are disabled. Idempotent (only writes wrong-way flips);
// returns the number of effects flipped.
export async function syncItemEffectsToEquip(item) {
  if (!item?.id) return 0;
  const equipped = !!item.system?.props?.isEquipped;
  const docs = resolveItemEffectDocs(item);
  const updates = docs
    .filter((fx) => !!fx.disabled === equipped) // currently wrong-way → flip
    .map((fx) => ({ _id: fx.id, disabled: !equipped }));
  if (!updates.length) return 0;
  try {
    await item.updateEmbeddedDocuments("ActiveEffect", updates);
  } catch (e) {
    warn(`syncItemEffectsToEquip: AE sync failed for ${item.name}`, e);
  }
  return updates.length;
}

// Switch OFF an item's equip-linked AEs (carried effects are left alone).
// For a hand/accessory item that just arrived unworn: it shipped with whatever
// `disabled` the world item had, which is often `false` (Gravedigger Shovel's
// "Cursed"). Disable-only, idempotent; returns the number of effects flipped.
export async function disableItemEquipEffects(item) {
  if (!item?.id) return 0;
  const updates = resolveItemEffectDocs(item)
    .filter((fx) => !fx.disabled)
    .map((fx) => ({ _id: fx.id, disabled: true }));
  if (!updates.length) return 0;
  try {
    await item.updateEmbeddedDocuments("ActiveEffect", updates);
  } catch (e) {
    warn(`disableItemEquipEffects: AE sync failed for ${item.name}`, e);
  }
  return updates.length;
}

// ─── Public: apply the swap ─────────────────────────────────────────

// `selections` = { main: itemIdOrNull, off: itemIdOrNull,
//                  accessory1: itemIdOrNull, accessory2: itemIdOrNull,
//                  armor: itemIdOrNull }   // armor only honored with allowArmor
//
// `opts.allowArmor` — commit the `armor` slot too. RAW forbids armor swaps
// mid-combat, so callers pass this ONLY inside a debug/lean battle. When false
// (default), a stale/forged `armor` selection is ignored — this is the
// authoritative gate, mirroring the shield-in-main re-check.
//
// Compares against the actor's current equipped state, builds the same
// three commit batches the legacy macro does (item updates, item-AE
// updates, actor update), and applies them in the legacy's safe order:
// items → AEs → actor.
//
// Returns a summary { changes: [...], skipped: bool }.
export async function applyEquipmentSwap(actor, selections, opts = {}) {
  if (!actor) { warn("applyEquipmentSwap: no actor"); return { changes: [], skipped: true }; }
  if (!selections || typeof selections !== "object") {
    warn("applyEquipmentSwap: no selections");
    return { changes: [], skipped: true };
  }
  // BD owns this equip: suppress the ambient set-bonus hook for the actor while
  // we drive it, so BD reconciles (below) on its own terms and the hook can't
  // race or pre-empt a BD pre-step. The hook resumes for out-of-band changes.
  return withManagedEquip(actor, () => _applyEquipmentSwap(actor, selections, opts));
}

// What applyEquipmentSwap WOULD write, without writing it: the actor props, the
// per-item `isEquipped` patches and the item-AE `disabled` flips, in the shape
// the commit below applies them. Pure (reads the actor only), so a preview can
// apply the same plan to an unsaved copy of the actor — the Party Menu's equip
// comparison does — and the two can never disagree about what a swap changes.
// `rejectedShieldMain` names a shield refused in the main hand (the commit
// reports it); the plan then keeps the current main hand, as the swap does.
export function planEquipmentSwap(actor, selections, opts = {}) {
  const { allowArmor = false } = opts;
  const { weapons, shields, accessories, armor } = partitionInventory(actor);
  const handItems = [...weapons, ...shields];

  const findById = (list, id) => id ? list.find((it) => it.id === id) ?? null : null;

  // Resolve the desired items per slot from the IDs supplied by the card.
  // Null = nothing equipped in that slot (empty hand / no accessory).
  let wantMain = findById(handItems, selections.main);
  const wantOff  = findById(handItems, selections.off);
  const wantAcc1 = findById(accessories, selections.accessory1);
  const wantAcc2 = findById(accessories, selections.accessory2);

  // Main-hand-shield gate. Authoritative rejection: even if the UI
  // somehow let a stale client submit a shield for the main slot, only
  // Dual Shieldbearer owners may actually equip one there. Drop the
  // attempt + notify; the swap proceeds with main untouched (curMain
  // stays equipped).
  let rejectedShieldMain = null;
  if (wantMain?.system?.props?.item_type === ITEM_TYPE_SHIELD
      && !actorOwnsDualShieldbearer(actor)) {
    rejectedShieldMain = wantMain.name;
    wantMain = resolveWornItems(actor).main;
  }

  const { main: curMain, off: curOff, acc1: curAcc1, acc2: curAcc2, armorHand: curArmorHand } = resolveWornItems(actor);

  // ARMOR-SLOT WEAPON (Triple Slash). Chosen like armor — only an honoured `armor` selection
  // (allowArmor) can put one there or take it off; every other swap keeps the current one. It
  // drops whenever the new hands no longer qualify (both one-handed melee daggers / swords).
  const armorSelected = allowArmor && ("armor" in selections);
  const selArmorWeapon = armorSelected ? findById(weapons, selections.armor) : null;
  let wantArmorHand = armorSelected ? selArmorWeapon : curArmorHand;
  if (wantArmorHand && (wantArmorHand.id === wantMain?.id || wantArmorHand.id === wantOff?.id
      || !canWieldInArmorSlot(actor, wantArmorHand, { main: wantMain, off: wantOff }))) {
    wantArmorHand = null;
  }

  const actorUpdates = {};
  const itemUpdateMap = new Map();   // itemId → { _id, ...patch }
  const aeUpdateMap   = new Map();   // itemId → Map(effectId → { _id, disabled })
  const changes = [];

  const addItemPatch = (id, key, value) => {
    if (!id) return;
    const cur = itemUpdateMap.get(id) ?? { _id: id };
    cur[key] = value;
    itemUpdateMap.set(id, cur);
  };
  const queueEffectSync = (item, shouldEnable) => {
    if (!item?.id) return;
    const docs = resolveItemEffectDocs(item);
    if (!docs.length) return;
    const desiredDisabled = !shouldEnable;
    let bucket = aeUpdateMap.get(item.id);
    for (const fx of docs) {
      if (!!fx.disabled === desiredDisabled) continue;
      if (!bucket) { bucket = new Map(); aeUpdateMap.set(item.id, bucket); }
      const cur = bucket.get(fx.id) ?? { _id: fx.id };
      cur.disabled = desiredDisabled;
      bucket.set(fx.id, cur);
    }
  };

  // Per-slot diff + actor-level field writes (mirrors legacy applyHand /
  // accessory slot loop in [Macro] Equipment.js).
  const applyHandSlot = ({ slotName, curItem, newItem, isMain }) => {
    if ((curItem?.id ?? null) === (newItem?.id ?? null)) return;
    const isWeapon = newItem?.system?.props?.item_type === ITEM_TYPE_WEAPON;
    // Id flag + label + cached stats, from the one shared mapping
    // (shared/equipped-gear.js slotStamp — the GM equip sync writes through it too).
    Object.assign(actorUpdates, slotStamp(isMain ? "main" : "off", newItem));
    changes.push({
      slot: slotName,
      fromName: curItem?.system?.props?.name ?? "Unarmed",
      toName:   newItem?.system?.props?.name ?? "Unarmed",
      icon: isWeapon ? "⚔️" : (newItem ? "🛡️" : "✋"),
    });
  };
  const applyAccSlot = ({ slotName, curItem, newItem, propBase }) => {
    if ((curItem?.id ?? null) === (newItem?.id ?? null)) return;
    Object.assign(actorUpdates, slotStamp(propBase === "accessory" ? "acc1" : "acc2", newItem));
    changes.push({
      slot: slotName,
      fromName: curItem?.system?.props?.name ?? "—",
      toName:   newItem?.system?.props?.name ?? "—",
      icon: "🔮",
    });
  };

  applyHandSlot({ slotName: "Main Hand",   curItem: curMain, newItem: wantMain, isMain: true  });
  applyHandSlot({ slotName: "Off Hand",    curItem: curOff,  newItem: wantOff,  isMain: false });
  applyAccSlot({  slotName: "Accessory",   curItem: curAcc1, newItem: wantAcc1, propBase: "accessory"  });
  applyAccSlot({  slotName: "Accessory 2", curItem: curAcc2, newItem: wantAcc2, propBase: "accessory2" });

  // isEquipped toggles + AE sync — mirrors legacy. Each item that's now
  // worn gets isEquipped=true; each item no longer worn gets false.
  const desiredHandIds = new Set([wantMain?.id, wantOff?.id, wantArmorHand?.id].filter(Boolean));
  for (const item of handItems) {
    const cur = !!item.system?.props?.isEquipped;
    const next = desiredHandIds.has(item.id);
    if (cur !== next) addItemPatch(item.id, "system.props.isEquipped", next);
    queueEffectSync(item, next);
  }
  const desiredAccIds = new Set([wantAcc1?.id, wantAcc2?.id].filter(Boolean));
  for (const acc of accessories) {
    const cur = !!acc.system?.props?.isEquipped;
    const next = desiredAccIds.has(acc.id);
    if (cur !== next) addItemPatch(acc.id, "system.props.isEquipped", next);
    queueEffectSync(acc, next);
  }

  // ARMOR (debug-battle only — gated by allowArmor; RAW forbids mid-combat armor
  // swaps). Single slot: equipping one armor unequips every other. Armor has no
  // hand/accessory slot prop, so its `isEquipped` + resident-AE `disabled` (the
  // Ghostly-Sheet pattern) is the whole of its equip state. Same commit batches
  // as above (items → AEs). An armor selection is ignored entirely when the flag
  // is off — the authoritative counterpart to the card only showing the slot in
  // a debug battle.
  if (allowArmor && ("armor" in selections)) {
    const wantArmor = selections.armor ? (armor.find((a) => a.id === selections.armor) ?? null) : null;
    const curArmor  = armor.find((a) => !!a?.system?.props?.isEquipped) ?? null;
    if ((curArmor?.id ?? null) !== (wantArmor?.id ?? null)) {
      for (const a of armor) {
        const cur = !!a.system?.props?.isEquipped;
        const next = !!wantArmor && a.id === wantArmor.id;
        if (cur !== next) addItemPatch(a.id, "system.props.isEquipped", next);
        queueEffectSync(a, next);
      }
      // The sheet's armor display fields, as the legacy Equipment macro writes
      // them. Two need care (the macro follows the same rule):
      //  - `init_penalty` is written ONLY from an armor item that carries the
      //    field. None does yet, while 28 actors hold a hand-set signed value —
      //    defaulting a missing field to 0 zeroed them on every armor change.
      //  - `is_martialarmor` is never written: martialGrants reads it as armor
      //    PROFICIENCY, not "the worn armor is martial".
      const ap = wantArmor?.system?.props ?? {};
      const martial = !!ap.isMartial;
      actorUpdates["system.props.armor_name"]        = wantArmor ? (ap.name ?? wantArmor.name ?? "") : "";
      actorUpdates["system.props.armor_mod"]         = wantArmor ? (Number(martial ? ap.item_baseDef : ap.item_def_bonus) || 0) : 0;
      actorUpdates["system.props.magic_defense_mod"] = wantArmor ? (Number(martial ? ap.item_baseMdef : ap.item_mdef_bonus) || 0) : 0;
      actorUpdates["system.props.armor_details"]     = wantArmor ? String(ap.description ?? "") : "";
      const rawPenalty = ap.init_penalty ?? ap.item_init_penalty ?? ap.initiative_penalty;
      if (wantArmor && rawPenalty != null && String(rawPenalty).trim() !== "") {
        actorUpdates["system.props.init_penalty"] = Number(rawPenalty) || 0;
      }
      changes.push({
        slot: "Armor",
        fromName: curArmor?.system?.props?.name ?? "None",
        toName:   wantArmor?.system?.props?.name ?? "None",
        icon: "🛡️",
      });
    }
  }

  // Armor-slot weapon stamp — AFTER the armor block, which blanks the armor label when a weapon
  // replaces the armor. Taking the weapon off only blanks the label when no armor goes on.
  if ((curArmorHand?.id ?? null) !== (wantArmorHand?.id ?? null)) {
    const stamp = slotStamp("armorHand", wantArmorHand);
    const armorGoesOn = armorSelected && !!selections.armor && armor.some((a) => a.id === selections.armor);
    if (wantArmorHand || !armorGoesOn) Object.assign(actorUpdates, stamp);
    else actorUpdates[`flags.${FLAG_NS}.equipSlots.armorHand`] = null;
    // One row for the slot: an armor ↔ weapon swap merges with the armor block's row.
    const armorRow = changes.find((c) => c.slot === "Armor");
    const row = {
      slot: "Armor",
      fromName: curArmorHand?.system?.props?.name ?? armorRow?.fromName ?? "None",
      toName:   wantArmorHand?.system?.props?.name ?? armorRow?.toName ?? "None",
      icon: wantArmorHand ? "⚔️" : "🛡️",
    };
    if (armorRow) Object.assign(armorRow, row); else changes.push(row);
  }

  return {
    actorUpdates,
    itemUpdates: Array.from(itemUpdateMap.values()),
    effectUpdates: Array.from(aeUpdateMap, ([itemId, fxMap]) => [itemId, [...fxMap.values()]]),
    changes,
    rejectedShieldMain,
  };
}

async function _applyEquipmentSwap(actor, selections, opts = {}) {
  const { actorUpdates, itemUpdates, effectUpdates, changes, rejectedShieldMain } = planEquipmentSwap(actor, selections, opts);
  if (rejectedShieldMain) {
    warn(`applyEquipmentSwap: ${actor.name} cannot equip shield "${rejectedShieldMain}" in main hand without Dual Shieldbearer — dropped.`);
    try { ui.notifications?.warn(`${actor.name} cannot equip a shield in the main hand without the Dual Shieldbearer skill.`); } catch {}
  }

  if (!changes.length) {
    return { changes: [], skipped: true };
  }

  // Commit order matters (legacy comment at top of macro): items first
  // so isEquipped is in place when AE-disabled flips read it; effects
  // second so the actor-update finds the new derived stats; actor third.
  try {
    if (itemUpdates.length) {
      await actor.updateEmbeddedDocuments("Item", itemUpdates);
    }
  } catch (e) {
    warn("applyEquipmentSwap: item updates failed", e);
  }
  for (const [itemId, fxUpdates] of effectUpdates) {
    const item = actor.items?.get?.(itemId);
    if (!item) continue;
    try {
      await item.updateEmbeddedDocuments("ActiveEffect", fxUpdates);
    } catch (e) {
      warn(`applyEquipmentSwap: AE updates failed for ${item.name}`, e);
    }
  }
  if (Object.keys(actorUpdates).length) {
    try {
      await actor.update(actorUpdates);
    } catch (e) {
      warn("applyEquipmentSwap: actor.update failed", e);
    }
  }

  // Equipment SET BONUSES — reconcile after isEquipped is committed so the count
  // of equipped set pieces is accurate (e.g. aquatic 2-piece → "always Wet").
  try { await reconcileSetBonuses(actor); }
  catch (e) { warn("applyEquipmentSwap: set-bonus reconcile failed", e); }

  log(`Equipment swap applied (${changes.length} change${changes.length === 1 ? "" : "s"}) for ${actor.name}`);
  return { changes, skipped: false };
}

// ─── Public: reconcile isEquipped to the slots ──────────────────────────
//
// Repair helper for the equip dual-source-of-truth. The actor's hand/accessory
// SLOT props (main_hand / off_hand / accessory_name / accessory2_name) are the
// source of truth for "what's worn" — resolveAttackerWeapon + the sheet read
// them. The per-item `isEquipped` boolean is a SEPARATE flag that loadout
// formula gates read (HAS_RANGED_WEAPON / HAS_SHIELD / HAS_MARTIAL_ARMOR / …).
// They DESYNC whenever equip state is mutated outside applyEquipmentSwap —
// cloning an actor, bulk item add (the Test Battle dev tool), raw writes,
// migrations — which silently breaks those gates (e.g. a worn-by-slot weapon
// whose isEquipped is false → HAS_RANGED_WEAPON returns 0).
//
// This drives isEquipped (+ item-resident AE enable) FROM the slots WITHOUT
// changing the slots, healing the drift. Idempotent; returns { changed }. Run
// on actor create/clone, after bulk item edits, or as a repair sweep. (To
// CHANGE what's worn, call applyEquipmentSwap instead — this only reconciles.)
export async function reconcileEquip(actor) {
  if (!actor) return { changed: 0 };
  // Same BD-orchestration guard as applyEquipmentSwap: this is a BD-driven
  // repair sweep, so the ambient hook stands down while it runs.
  return withManagedEquip(actor, () => _reconcileEquip(actor));
}

async function _reconcileEquip(actor) {
  const { weapons, shields, accessories } = partitionInventory(actor);
  const handItems = [...weapons, ...shields];

  const worn = resolveWornItems(actor);
  const wornHandIds = new Set([worn.main?.id, worn.off?.id, worn.armorHand?.id].filter(Boolean));
  const wornAccIds = new Set([worn.acc1?.id, worn.acc2?.id].filter(Boolean));

  const itemUpdates = [];
  const aeWork = [];
  const sync = (item, worn) => {
    if (!!item.system?.props?.isEquipped !== worn) {
      itemUpdates.push({ _id: item.id, "system.props.isEquipped": worn });
      aeWork.push({ itemId: item.id, enable: worn });
    }
  };
  for (const it of handItems) sync(it, wornHandIds.has(it.id));
  for (const ac of accessories) sync(ac, wornAccIds.has(ac.id));

  if (itemUpdates.length) {
    try { await actor.updateEmbeddedDocuments("Item", itemUpdates); }
    catch (e) { warn("reconcileEquip: item updates failed", e); }

    // Item-resident AE enable/disable, mirroring applyEquipmentSwap's sync.
    for (const { itemId, enable } of aeWork) {
      const item = actor.items?.get?.(itemId);
      if (!item) continue;
      const docs = resolveItemEffectDocs(item);
      const fxUpdates = docs
        .filter((fx) => !!fx.disabled === enable)   // currently wrong-way → flip
        .map((fx) => ({ _id: fx.id, disabled: !enable }));
      if (fxUpdates.length) {
        try { await item.updateEmbeddedDocuments("ActiveEffect", fxUpdates); }
        catch (e) { warn(`reconcileEquip: AE sync failed for ${item.name}`, e); }
      }
    }
    log(`reconcileEquip: synced ${itemUpdates.length} item(s) to slots on ${actor.name}`);
  }

  // Armor has no hand/accessory SLOT — its own `isEquipped` is the source of
  // truth (RAW: armor is equipped out of combat on the sheet, never slot-swapped
  // here). Heal its resident-AE state to that, so a load/clone repair sweep fixes
  // armor-borne transfer AEs (e.g. Ghostly Sheet) the same way the slot loops
  // above fix weapon/accessory effects.
  let armorSynced = 0;
  for (const it of Array.from(actor.items ?? [])) {
    if (String(it?.system?.props?.item_type ?? "").trim().toLowerCase() !== "armor") continue;
    armorSynced += await syncItemEffectsToEquip(it);
  }
  if (armorSynced) log(`reconcileEquip: synced ${armorSynced} armor effect(s) on ${actor.name}`);

  // Set bonuses — reconcile even when nothing changed here, so a load/clone repair
  // sweep restores a missing set-bonus AE (e.g. aquatic 2-piece → "always Wet").
  let setBonus = null;
  try { setBonus = await reconcileSetBonuses(actor); }
  catch (e) { warn("reconcileEquip: set-bonus reconcile failed", e); }

  return { changed: itemUpdates.length + armorSynced, setBonus };
}
