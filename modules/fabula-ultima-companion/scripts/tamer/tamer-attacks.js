/**
 * Tamer — Creature Attack (Negotiation rules): the stock's basic attacks as Attack-command entries (snapshot.js merges
 * them into the shared virtualAttacks list as hand "creature"; weapon-mode-picker shows them under "Creatures").
 * Each entry points at its hidden item (tamer-store syncAttackItems): its uuid is the animation item (flags.animSolo tm_strike)
 * and the action's cost (tamerCost "10 MP", priced by state-handlers' attack cost branch).
 * Damage = HR + the book NPC baseline by the Tamer's level (tm-price); accuracy = the attack's Attribute pair, the Tamer's dice.
 * Static import from snapshot.js: no Foundry access at load, light imports only.
 */
import * as R from "./tamer-rules.js";

const MOD = "fabula-ultima-companion";
const sceneKey = () => { try { const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.(); return d ? `combat:${d.dCombat?.id ?? d.id ?? "live"}` : null; } catch { return null; } };
const cap = (s) => { const t = String(s ?? ""); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t; };

export function resolveCreatureAttacks(actor) {
  const out = [];
  try {
    const items = (actor?.items?.contents ?? []).filter((i) => i.flags?.[MOD]?.tamerAttack);
    if (!items.length) return out;
    const st = actor.flags?.[MOD]?.tamerStock ?? {};
    const creatures = Array.isArray(st.creatures) ? st.creatures : [];
    const level = Number(actor.system?.props?.level ?? 0) || 0, mp = Number(actor.system?.props?.current_mp ?? 0) || 0, sk = sceneKey();
    for (const it of items) {
      const f = it.flags[MOD].tamerAttack, c = creatures.find((x) => x.key === f.key);
      if (!c) continue;
      const at = c.attacks?.[f.i] ?? {}, p = it.system?.props ?? {};
      const el = R.normElement(at.element ?? p.type_damage) ?? "physical";
      const range = /ranged/i.test(String(at.range ?? p.weapon_range ?? "")) ? "Ranged" : "Melee";
      const blocked = R.isSpent(c, sk) ? "Spent until the scene ends" : mp < R.CREATURE_ATTACK_MP ? `Needs ${R.CREATURE_ATTACK_MP} MP` : null;
      out.push(Object.freeze({
        hand: "creature", virtualIndex: -1,
        name: `${at.name ?? it.name} · ${c.name}`,
        A1: String(at.A1 ?? p.rolled_atr1 ?? "DEX").toUpperCase(), A2: String(at.A2 ?? p.rolled_atr2 ?? "MIG").toUpperCase(),
        checkBonus: 0, damageBonus: R.creatureDamageBonus(level), damageType: cap(el), range,
        weaponType: range === "Ranged" ? "Thrown" : "Brawling",
        canMeleeFlying: false, imageUrl: c.img ?? it.img ?? null, uuid: it.uuid, animationItemUuid: it.uuid,
        skillTarget: "One creature", descriptionHtml: String(p.description ?? ""), actionKeywords: "", defenseTargetType: "",
        tamerCost: `${R.CREATURE_ATTACK_MP} MP`, tamerKey: c.key, tamerRs: c.rs ?? null, tamerVu: c.vu ?? null, tamerName: c.name, tamerAttitude: c.attitude ?? null,
        blocked,
      }));
    }
  } catch (e) { console.warn("[FU Tamer] creature attacks", e); }
  return out;
}
