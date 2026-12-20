// "The battle's end is decided" — the one test every late prompt asks before it
// opens (bug 12-19, Nidhogg's end).
//
// Once the last side is wiped (dCombat.ended latched by checkSideWipe) or the
// last foe's ending has begun on the killing blow (the Sealing Crystal's death
// ends on black: defeat-reactor startDefeatOnHit marks it here), nothing more of
// the fight can be chosen. A reaction prompt opened after that point sat UNDER
// the ending's black on a player's screen while the FSM waited on it forever.
//
// Callers:
//   standalone-reactions dispatchReactionMenu — ask menus are not offered,
//     automatic rows still run (state stays consistent for the battle end).
//   state-handlers DECLARE / FREE_ACTION_WINDOW — no new action starts; the
//     FSM goes to BATTLE_ENDING instead.
//
// An undying rule (Geist's Blackest Night) un-latches dCombat.ended and resumes
// the same fight; the BATTLE_ENDING commit clears the mark with endOfCombat.

/** Mark the battle's end as decided (the last foe's ending started). Never throws. */
export function markBattleEndDecided(director, why = "") {
  try {
    if (!director?.ctx) return;
    if (!director.ctx.battleEndDecided) director.ctx.battleEndDecided = why || true;
  } catch { /* no director */ }
}

/** Forget the mark (the same fight resumes, or a fresh conflict starts in place). */
export function clearBattleEndDecided(director) {
  try { if (director?.ctx) director.ctx.battleEndDecided = null; } catch { /* no director */ }
}

/** True once the battle can only end: a side is wiped, or the last foe's ending began. */
export function battleEndDecided(director) {
  if (!director) return false;
  const dc = director.dCombat ?? director.ctx?.dCombat ?? null;
  if (dc?.started && dc.ended) return true;
  return !!director.ctx?.battleEndDecided;
}
