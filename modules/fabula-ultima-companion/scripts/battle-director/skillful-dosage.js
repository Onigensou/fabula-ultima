/**
 * Skillful Dosage (Heroic; Gourmet, Loremaster, Merchant, Tinkerer — Natural Fantasy Atlas p.167)
 * ---------------------------------------------------------------------------
 * "Potions and delicacies you create, as well as spells you cast, can now cause creatures to recover Hit Points and
 *  Mind Points beyond their maximum HP and MP scores ... not above 150% ... at the end of each scene ... equal to the
 *  maximum score."
 *
 * The rule lives on the HEALER: a recovery whose source holds Skillful Dosage and is a spell, a delicacy (Cooking) or
 * an item (a potion) may raise HP / MP up to 150% of Max. The two heal paths ask here:
 *   - skill-effects grant rows (writeResourceDelta: delicacies, spell heal rows)
 *   - apply-damage-core hpRecovery / mpRecovery (isSpellish / isItem, the attacker = the healer)
 * A creature above Max carries flags.<ns>.dosageOver; mayExceedMax (resources.js) reads it, so a later loss subtracts
 * from the real value and an ordinary heal never pulls it down. The scene's end (the combat ends, or the active scene
 * changes) trims HP / MP back to Max and clears the flag (primary GM).
 */
const NS = "fabula-ultima-companion";
const NAME_KEY = "skillfuldosage";
export const DOSAGE_CAP = 1.5;
export const OVER_FLAG = "dosageOver";
const idKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const num = (v) => Number(v) || 0;

/** Does this actor hold Skillful Dosage (its own copy, not a container template)? */
export function hasDosage(actor) {
  try {
    return !!(actor?.items ?? []).find?.((i) => idKey(i.name) === NAME_KEY && !String(i.system?.props?.container ?? "").trim());
  } catch { return false; }
}

/** Is this action source one the Heroic covers: a spell, a delicacy (Cooking), or an item (a potion)? */
export function isDosageSource(item) {
  if (!item) return false;
  const p = item.system?.props ?? {};
  if (String(p.skill_type ?? "").toLowerCase() === "spell") return true;
  if (idKey(item.name) === "cooking") return true;
  // a consumable / potion item (not a skill): items carry an item_type / quantity, skills a skill_type
  return !p.skill_type && (p.item_quantity !== undefined || /potion|consumable|tonic|elixir/i.test(String(p.item_type ?? p.category ?? "")));
}

/** The highest value a recovery from this source may reach on this resource (Max, or 150% of Max with the Heroic). */
export function recoveryCeiling(max, { healer = null, source = null, spellish = false, item = false } = {}) {
  if (!Number.isFinite(max) || max <= 0) return max;
  const covered = source ? isDosageSource(source) : (spellish || item);
  return covered && hasDosage(healer) ? Math.floor(max * DOSAGE_CAP) : max;
}

/** The update fields for a write that ends at `next` on `resource` ("hp" | "mp"): sets / keeps the over-Max flag. */
export function overFlagUpdate(actor, nextHp = null, nextMp = null) {
  const p = actor?.system?.props ?? {};
  const hp = nextHp ?? num(p.current_hp), mp = nextMp ?? num(p.current_mp);
  const over = hp > num(p.max_hp) || mp > num(p.max_mp);
  const had = !!actor?.flags?.[NS]?.[OVER_FLAG];
  if (over && !had) return { [`flags.${NS}.${OVER_FLAG}`]: true };
  return {};
}

/** End of a scene: everyone still above Max comes back to Max. Primary GM only. */
export async function trimOverMax(reason = "scene end") {
  const isPrimaryGM = !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;
  if (!isPrimaryGM) return [];
  const seen = new Set(), out = [];
  const actors = [...game.actors];
  for (const s of game.scenes ?? []) for (const t of s.tokens ?? []) if (!t.actorLink && t.actor) actors.push(t.actor);
  for (const a of actors) {
    if (!a || seen.has(a.uuid) || !a.flags?.[NS]?.[OVER_FLAG]) continue;
    seen.add(a.uuid);
    const p = a.system?.props ?? {}, upd = { [`flags.${NS}.-=${OVER_FLAG}`]: null };
    if (num(p.current_hp) > num(p.max_hp)) upd["system.props.current_hp"] = num(p.max_hp);
    if (num(p.current_mp) > num(p.max_mp)) upd["system.props.current_mp"] = num(p.max_mp);
    try { await a.update(upd); out.push(a.name); } catch (e) { console.warn("[Skillful Dosage] trim failed", a.name, e); }
  }
  if (out.length) console.log(`[Skillful Dosage] ${reason}: back to Max — ${out.join(", ")}`);
  return out;
}

// the classic-script heal path (apply-damage-core.js) cannot import
globalThis.FUCompanionDosage = { hasDosage, isDosageSource, recoveryCeiling, overFlagUpdate, trimOverMax, DOSAGE_CAP, OVER_FLAG };

Hooks.on("deleteCombat", () => { trimOverMax("the battle ended").catch(() => {}); });
Hooks.on("updateScene", (scene, diff) => { if (diff?.active === true) trimOverMax("a new scene").catch(() => {}); });
