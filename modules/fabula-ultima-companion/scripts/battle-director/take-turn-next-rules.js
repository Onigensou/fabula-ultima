// Pure rules for take_turn_next, shared by the RESOLVE refusal (skill-effects.js) and the
// ACTED_THIS_ROUND formula identifier (skill-formulas.js). Leaf module: no imports (skill-effects
// imports skill-formulas, so the formulas cannot import the effects).

// Why take_turn_next must NOT move combatant `c` up, or null if it may.
//   "acting-now"     c is the creature whose turn is running (a second turn back to back).
//   "already-next"   c is currentCombatantId but only PINNED (nextTurn's forced / follow-up
//                    pin, or an earlier take_turn_next between turns) and its turn has not
//                    started (dc.pinnedAheadId). It acts next anyway: the caller treats this
//                    as a no-op success, not a refusal.
//   "already-acted"  c TOOK a turn this round (c.lastActedRound === dc.round, stamped by
//                    nextTurn) and has none left (turnsPerRound > 0, turnsRemaining <= 0).
// Not refused (by design):
//   - never acted this round, whatever turnsRemaining says: a summon that entered unable
//     to act this round (1 per round / 0 left), an ally KO'd at the round wrap and revived
//     mid-round, an out-of-play creature. The effect then grants it a turn.
//   - acted but still has turns left (2+ activations, one used): moved up, as before.
//   - 0 turns of its own (turnsPerRound 0: Phantasm, Living Shadow): it only ever acts by
//     being pulled, so it may be pulled again in the same round. Living Shadow depends on
//     this: it acts after EACH of Geist's 4 turns.
export function takeTurnNextRefusal(dc, c) {
  if (dc?.currentCombatantId != null && dc.currentCombatantId === c?.id) {
    return (dc.pinnedAheadId != null && dc.pinnedAheadId === c.id) ? "already-next" : "acting-now";
  }
  const actedThisRound = c?.lastActedRound != null && dc?.round != null && c.lastActedRound === dc.round;
  if (actedThisRound && (Number(c?.turnsPerRound) || 0) > 0 && !(Number(c?.turnsRemaining) > 0)) return "already-acted";
  return null;
}

// 1 when take_turn_next would REFUSE `c` ("acting-now" / "already-acted"), else 0.
// "already-next" is 0: the effect treats it as a no-op success.
export function actedThisRound(dc, c) {
  const why = takeTurnNextRefusal(dc, c);
  return why === "acting-now" || why === "already-acted" ? 1 : 0;
}

// Roster entry for `actor`: token first, then the actor doc, then actorId for LINKED actors
// only (unlinked copies share actor.id, so an id match would answer for the first copy).
export function combatantForActor(dc, actor) {
  const list = dc?.combatants ?? [];
  if (!actor) return null;
  if (actor.isToken) {
    const t = actor.token?.uuid;
    if (t) { const hit = list.find((x) => x?.tokenDoc?.uuid === t); if (hit) return hit; }
  }
  const byDoc = list.find((x) => x?.actorDoc === actor);
  if (byDoc) return byDoc;
  if (!actor.isToken && actor.id) return list.find((x) => x?.actorId === actor.id) ?? null;
  return null;
}
