// ============================================================================
// Battlefield objects — combatants that are THINGS, not creatures.
//
// A battlefield object sits in the conflict as a real token and a real
// DirectorCombatant, so every skill, picker and damage path can reach it with
// no special targeting code. What it is NOT is a participant: it takes no
// turns, it cannot win or lose the fight, and it is worth nothing when the
// fight ends. First user: the Lightning Crystal
// (conflict-event/events/lightning-crystal.js).
//
// The marker is an ACTOR flag, `flags.fabula-ultima-companion.bdObject`, for
// the same reason the guest marker is: it describes what the thing IS, and an
// unlinked token's synthetic actor inherits it from the world actor for free.
//
// Read sites (keep this list honest — an object that one of them forgets is a
// fight that never ends, or a crystal that pays out EXP):
//
//   state-handlers.js        countsForSideWipe — never keeps its side "alive"
//   battle-end-rewards.js    no EXP / Zenit
//   director-hp-bar.js       no HP bar (it has no HP worth showing)
//   actionReader-core.js     isUntargetableActor — the AI never picks it, and
//                            it never inflates a pattern's creature counts.
//                            (ActionReader has zero imports by design, so it
//                            reads the same flag itself; the CONTRACT is
//                            shared, not this function.)
//                            Opt-out: actor flag `bdObjectAiEnemy` (Soul Fragment
//                            template) makes it an ordinary enemy for an enemy
//                            count and an "All enemies" AI pool (isAiEnemyObject).
//   conflict-event/events/soul-tithe.js
//                            reads isPermanentSoulFragment (below) for a Nox Servant's
//                            fragment: destroyAllFragments (Nidhogg's fall) keeps it,
//                            the Servant round-end step grows / respawns it, it
//                            recovers to full at round end, it is never left as a
//                            remnant, and Soul Confluence plans around it. It is NOT
//                            a target block any more (ruling 2026-12-05): the party
//                            may attack it; destroyed, it pays nothing back and
//                            returns at the round end.
//   sim/hazard-brain.js      reads isPermanentSoulFragment for the sim's fragment
//                            choice (spec wb-inhale 4f: to revisit after that ruling).
//
// Leaf module: no imports, so anything may import it without a cycle.
// ============================================================================

const FLAG_NS = "fabula-ultima-companion";

/** The actor flag that marks a battlefield object. */
export const BATTLEFIELD_OBJECT_FLAG = "bdObject";

export function isBattlefieldObject(actorDoc) {
  try {
    return actorDoc?.flags?.[FLAG_NS]?.[BATTLEFIELD_OBJECT_FLAG] === true;
  } catch { return false; }
}

/**
 * A field object (actor flag `fieldObject`, e.g. Deva's Missile Fists): a thing on
 * the field that takes turns but is not a creature on stage. Its turns run QUIETLY:
 * no lineup icon or spotlight, no turn banner, no action card, and a name banner
 * only when the action does something (Detonate yes, Hover no). Turn logic is
 * unchanged. Not the same flag as `bdObject` above.
 */
export const FIELD_OBJECT_FLAG = "fieldObject";

export function isFieldObject(actorDoc) {
  try {
    return actorDoc?.flags?.[FLAG_NS]?.[FIELD_OBJECT_FLAG] === true;
  } catch { return false; }
}

/**
 * A Nox Servant's permanent Soul Fragment: the fragment's mark AE carries
 * soulFragmentMark AND soulPermanent (written by soul-tithe.js in the same
 * create as the mark, so a spawn is permanent atomically). It survives Nidhogg's
 * fall sweep; the scene-boundary sweeps still remove it at conflict end.
 */
export function isPermanentSoulFragment(actorDoc) {
  try {
    const effects = actorDoc?.effects;
    if (!effects) return false;
    const list = Array.isArray(effects) ? effects : Array.from(effects.contents ?? effects);
    return list.some((e) => e?.flags?.[FLAG_NS]?.soulFragmentMark === true && e?.flags?.[FLAG_NS]?.soulPermanent === true);
  } catch { return false; }
}
