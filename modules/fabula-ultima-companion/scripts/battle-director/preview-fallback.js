// Pure helper for the GM Desk "AI next" preview on a NON-host GM (no live
// director). Picks where activationIndex / action memory / round come from.
// Priority: live director combatant (host) > Desk unit snapshot + the persisted
// scene flag `directorState` (non-host). Never mutates its inputs.

const clone = (v) => { try { return v ? JSON.parse(JSON.stringify(v)) : null; } catch { return null; } };

/** Find the saved combatant for a token id in a persisted directorState. */
export function findSavedCombatant(savedState, tokenId) {
  const list = savedState?.dCombat?.combatants ?? savedState?.combatants ?? [];
  if (!tokenId || !Array.isArray(list)) return null;
  return list.find((c) => c?.tokenId === tokenId
    || (typeof c?.tokenUuid === "string" && c.tokenUuid.split(".").pop() === tokenId)) ?? null;
}

const idx = (per, rem) => (Number.isFinite(per) && Number.isFinite(rem) ? Math.max(1, per - rem + 1) : null);

/**
 * @returns {{ activationIndex:number, memoryCombatant:object|null, round:number|null, source:string }}
 */
export function resolvePreviewSources({ dc = null, directorRound = null, unit = null, savedState = null, tokenId = null } = {}) {
  if (dc) {
    return {
      activationIndex: idx(dc.turnsPerRound, dc.turnsRemaining) ?? 1,
      memoryCombatant: dc, round: directorRound, source: "director",
    };
  }
  const saved = findSavedCombatant(savedState, tokenId);
  const activationIndex = idx(Number(unit?.turnsPerRound), Number(unit?.turnsRemaining))
    ?? idx(Number(saved?.turnsPerRound), Number(saved?.turnsRemaining)) ?? 1;
  const mem = clone(saved?.actionMemory);
  const r = savedState?.dCombat?.round ?? savedState?.round;
  return {
    activationIndex,
    memoryCombatant: mem ? { actionMemory: mem } : null,
    round: Number.isFinite(Number(r)) ? Number(r) : null,
    source: saved || unit ? "snapshot" : "none",
  };
}
