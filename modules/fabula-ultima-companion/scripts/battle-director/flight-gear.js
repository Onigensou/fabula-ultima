// Flight gear outside battle (Bamboo Copter; Icarus Wing uses a derived-status rule).
//
// A gear `_skill`'s creature_equips_item / creature_unequips_item rows fire in a
// battle only (director-boot). Firing EVERY gear's rows out of battle would also
// arm curses there (Muramasa's Doom, Ball Gag, Blindfold…), so out of battle only
// gear that grants FLYING fires them, and only the gear that changed: its own
// rows, through the same candidate scan + fire path as a battle.
// Also re-armed when a battle ends (the scene-end sweep takes the battle's Flying).
import { findPassiveCandidates, firePreAcceptedCandidate } from "./skill-effects.js";
import { log, warn } from "./logger.js";

const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const isGear = (item) => GEAR.has(String(item?.system?.props?.item_type ?? "").toLowerCase());
const isPrimary = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? !!game.user?.isGM;

// The skill's own Flying template, when one of its apply_ae rows uses it.
export function grantsFlying(skill) {
  const rows = Object.values(skill?.system?.props?.effect_table ?? {});
  const flying = [...(skill?.effects ?? [])].filter((e) => String(e?.name ?? "").trim().toLowerCase() === "flying");
  return flying.some((e) => rows.some((r) => r && !r.$deleted && r.effect_kind === "apply_ae"
    && (String(r.ae_template_ref ?? "").split(".").pop() === (e.id ?? e._id) || String(r.ae_template_ref ?? "").trim() === e.name)));
}

export function flightSkillsOf(actor, gear) {
  return [...(actor?.items ?? [])].filter((i) => i?.system?.container === gear?.id && grantsFlying(i));
}

export async function fireFlightGear(actor, gear, trigger) {
  const skills = flightSkillsOf(actor, gear);
  if (!skills.length) return 0;
  const uuids = new Set(skills.map((s) => s.uuid));
  const payload = { trigger, unequippedItemUuid: gear.uuid, equippedItemUuid: gear.uuid, sourceActorUuid: null, round: null };
  let n = 0;
  try {
    const cands = await findPassiveCandidates({ casterActor: actor, trigger, payload });
    for (const c of cands) {
      if (c.mode === "ask" || !uuids.has(c.carrierUuid) || c.available === false) continue;
      const r = await firePreAcceptedCandidate({ director: null, casterActor: actor, candidate: c, payload });
      if (r?.ok) n++;
    }
    if (n) log(`flight-gear: ${actor.name} ${trigger} ${gear.name}`);
  } catch (e) { warn(`flight-gear: ${trigger} on ${actor?.name} threw`, e); }
  return n;
}

// Every worn flight piece on these actors (battle end).
export async function rearmFlightGear(actors) {
  for (const a of actors ?? []) {
    for (const g of [...(a?.items ?? [])]) {
      if (isGear(g) && g.system?.props?.isEquipped === true) await fireFlightGear(a, g, "creature_equips_item");
    }
  }
}

// inBattle(actor) → the battle's own equip hook handles it.
export function installFlightGear({ inBattle }) {
  Hooks.on("updateItem", (item, changes) => {
    const eq = changes?.system?.props?.isEquipped;
    const actor = item?.parent;
    if (eq === undefined || !isPrimary() || actor?.documentName !== "Actor" || !isGear(item) || inBattle(actor)) return;
    fireFlightGear(actor, item, eq ? "creature_equips_item" : "creature_unequips_item");
  });
  // The gear leaves the actor while worn (sold, moved to the stash): its Flying goes.
  Hooks.on("preDeleteItem", (item) => {
    const actor = item?.parent;
    if (actor?.documentName !== "Actor" || !isGear(item)) return;
    const skills = new Set(flightSkillsOf(actor, item).map((s) => s.uuid));
    if (!skills.size) return;
    const ids = [...actor.effects].filter((e) => skills.has(e.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.skillUuid)
      && String(e.name).toLowerCase() === "flying").map((e) => e.id);
    if (ids.length) actor.deleteEmbeddedDocuments("ActiveEffect", ids).catch((e) => warn("flight-gear: cleanup on delete failed", e));
  });
}
