// shared/unarmed.js — the unarmed strike (core book p.129-130).
//
// "These are the character's empty hands, and while they do count as one-handed weapons, they are automatically
//  'equipped' whenever a hand slot is empty." The attack is read from the WORLD item (Unarmed Strike) and is never
// embedded on the actor: nothing is saved, the inventory and the saves stay as they are.
//
// Category: Brawling, unless a live AE change says otherwise (Akromorphosis):
//   key   unarmed_category      value  "sword"   (one weapon category; the last live one wins)
// Bow / firearm / thrown make the strike Ranged. A weapon whose item flag
//   flags.fabula-ultima-companion.followsUnarmed = true    (Therion Ripper)
// always has the category (and range) of its wielder's unarmed strikes.
//
// Greater Akromorphosis rides two more rule keys on the skill's own AE:
//   unarmed_targets_insight     value  "arcane, brawling, dagger, thrown"   DEF counts as the target's INS die
//   unarmed_reach_flying        value  "flail, spear"                       may target Flying creatures
// Polypoda (Mutant therioform): "Your attacks with unarmed strikes gain multi (3)."
//   unarmed_multi               value  "3"                                  the strike targets up to N creatures
import { resolveWornSlots } from "./equipped-gear.js";
import { isTwoHandedFor } from "./hand-slots.js";
import { getActorKind } from "../battle-director/actor-shape.js";
import { aliasCategories } from "../battle-director/weapon-alias.js";

const NS = "fabula-ultima-companion";
export const UNARMED_STRIKE_ID = "bwqZvS4NXw7bCrmV";
const RANGED_CATEGORIES = new Set(["bow", "firearm", "thrown"]);
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const CATEGORY_KEY = "unarmed_category";

export const isUnarmedUuid = (uuid) => String(uuid ?? "").trim() === `Item.${UNARMED_STRIKE_ID}`;
export const unarmedStrikeItem = () => globalThis.game?.items?.get?.(UNARMED_STRIKE_ID) ?? null;
export const followsUnarmed = (item) => item?.flags?.[NS]?.followsUnarmed === true;

/** Live values of one AE rule key on the actor (a GEAR carrier only counts while equipped). */
function liveValues(actor, key) {
  const out = [];
  let effs = [];
  try { effs = Array.from(actor?.appliedEffects ?? actor?.effects?.contents ?? []); } catch { effs = []; }
  for (const ae of effs) {
    if (!ae || ae.disabled) continue;
    const item = ae.parent?.documentName === "Item" ? ae.parent : null;
    const itype = String(item?.system?.props?.item_type ?? "").toLowerCase();
    if (GEAR.has(itype) && item?.system?.props?.isEquipped !== true) continue;
    for (const ch of ae.changes ?? []) if (ch?.key === key) out.push(String(ch.value ?? "").trim().toLowerCase());
  }
  return out.filter(Boolean);
}

/** The category (lowercase) of the actor's unarmed strikes right now. */
export function unarmedCategory(actor) {
  return liveValues(actor, CATEGORY_KEY).at(-1) ?? "brawling";
}

/** { category, range } of the actor's unarmed strikes (lowercase category; "Melee" / "Ranged"). */
export function unarmedShape(actor) {
  const category = unarmedCategory(actor);
  return { category, range: RANGED_CATEGORIES.has(category) ? "Ranged" : "Melee" };
}

/** Multi (N) the actor's unarmed strikes gain from a live AE (Polypoda), 0 without one. Highest wins. */
export function unarmedMulti(actor) {
  const n = liveValues(actor, "unarmed_multi").map((v) => Math.floor(Number(v))).filter((v) => Number.isFinite(v) && v > 1);
  return n.length ? Math.max(...n) : 0;
}

/** The targeting text of an unarmed strike: as authored, or "Up to N creatures" under unarmed_multi. */
export function unarmedTargetText(actor, authored) {
  const n = unarmedMulti(actor);
  return n > 1 ? `Up to ${n} creatures` : String(authored ?? "").trim();
}

/** Greater Akromorphosis on an attack that counts as an unarmed strike. */
export function unarmedAttackRules(actor) {
  const { category, range } = unarmedShape(actor);
  const mine = [category, ...aliasCategories(actor, category, range.toLowerCase())];
  const grants = (key) => liveValues(actor, key).some((v) => v.split(/[\s,]+/).some((c) => mine.includes(c)));
  return { targetsInsight: grants("unarmed_targets_insight"), reachesFlying: grants("unarmed_reach_flying") };
}

/**
 * True when `actor` (a PC) has nothing in that hand. The slot label decides, as everywhere
 * else; a hand holding up a two-handed weapon is not empty. A weapon that is only a typed
 * name (old NPCs, no item behind it) may be two-handed, so it leaves no free hand either.
 */
export function isEmptyHand(actor, which) {
  if (!actor || getActorKind(actor) !== "pc") return false;
  const props = actor.system?.props ?? {};
  const worn = resolveWornSlots(actor);
  // The old Equipment macro typed "Unarmed Strike" into an empty slot: still empty.
  const label = (slot) => {
    const s = String(props[slot === "main" ? "main_hand" : "off_hand"] ?? "").trim();
    return (!worn[slot] && s.toLowerCase() === "unarmed strike") ? "" : s;
  };
  if (label(which)) return false;
  const other = which === "main" ? "off" : "main";
  if (!label(other)) return true;
  const item = worn[other];
  return !!item && !isTwoHandedFor(actor, item);
}

/** Does the actor have an unarmed strike (any empty hand)? */
export const hasUnarmedStrike = (actor) => isEmptyHand(actor, "main") || isEmptyHand(actor, "off");

/**
 * The Attack picker's greyed "Unarmed Strike" row (Mutant UX, 2026-12-21): a PC whose
 * skills or live effects boost unarmed strikes (Akromorphosis, manifested therioforms,
 * any live unarmed_* rule key) but whose hands are both full gets told why there is no
 * unarmed strike to pick. Core p.129: only an empty hand strikes; freeing one takes the
 * Equipment action. Null when the strike is available or nothing boosts it.
 */
export function unarmedHintFor(actor) {
  if (!actor || getActorKind(actor) !== "pc" || hasUnarmedStrike(actor)) return null;
  let boosted = false;
  try {
    boosted = (actor.items ?? []).some((i) => /^(greater )?akromorphosis$/i.test(String(i?.name ?? "").trim()))
      || (actor.effects ?? []).some((e) => !e?.disabled && e?.flags?.[NS]?.tfaForm)
      || ["unarmed_category", "unarmed_multi", "unarmed_targets_insight", "unarmed_reach_flying"].some((k) => liveValues(actor, k).length);
  } catch { boosted = false; }
  if (!boosted) return null;
  const item = unarmedStrikeItem();
  return { name: String(item?.name ?? "Unarmed Strike"), imageUrl: item?.img ?? null, reason: "Hands full: use Equipment to free a hand" };
}

/**
 * Does a weapon swing made with `uuid` count as an unarmed strike? `strict` leaves out weapons
 * that only share its category and Greater Akromorphosis (Therion Ripper).
 */
export function countsAsUnarmed(uuid, item, { strict = false } = {}) {
  return isUnarmedUuid(uuid) || (!strict && followsUnarmed(item));
}
