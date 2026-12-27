// ============================================================================
// Playtest Console PT-D — pure battle-shortcut rules (battle-core.test.mjs)
// ============================================================================

export const OUTCOMES = Object.freeze(["victory", "defeat", "escaped"]);
export const OUTCOME_LABELS = Object.freeze({ victory: "Force victory", defeat: "Force defeat", escaped: "Escape" });

/**
 * Can an outcome be forced on this director right now? null = yes, else why not.
 * `d` is the Battle Director instance (or null); STATES its state names.
 */
export function forceBlocked(d, { BATTLE_ENDING = "BATTLE_ENDING", STOPPED = "STOPPED", ABORTED = "ABORTED" } = {}) {
  if (!d) return "No battle is running.";
  const dc = d.dCombat;
  if (!dc?.started || d._stopped || d.state === STOPPED) return "No battle is running.";
  if (d.state === BATTLE_ENDING || d.state === ABORTED || d.ctx?.endOfCombat) return "The battle is already ending.";
  if (dc.ended) return "The battle is already ending.";
  if (d.ctx?.battleEndPromptOpen) return "The battle-end window is already open.";
  return null;
}

/**
 * The restart point among the Battle Director's history (history(): newest
 * first, { id, label, round, ... }). The battle's start is round 0; with more
 * than 50 points the start may have rolled off, then the oldest kept point.
 * → { entry, isStart } or null.
 */
export function pickRestartPoint(list) {
  const all = Array.isArray(list) ? list.filter((e) => e && e.id) : [];
  if (!all.length) return null;
  const oldestFirst = [...all].reverse();
  const start = oldestFirst.find((e) => Number(e.round) === 0);
  return start ? { entry: start, isStart: true } : { entry: oldestFirst[0], isStart: false };
}

/** One line for the console. */
export function describeBattle(d) {
  if (!d?.dCombat?.started) return null;
  const dc = d.dCombat;
  const party = (dc.combatants ?? []).filter((c) => c.side === "party");
  const enemies = (dc.combatants ?? []).filter((c) => c.side === "enemy");
  const alive = (list) => list.filter((c) => !(c.isDefeatedLive?.() ?? false)).length;
  return {
    state: d.state ?? null,
    round: dc.round ?? 0,
    party: `${alive(party)}/${party.length}`,
    enemies: `${alive(enemies)}/${enemies.length}`,
    enemyNames: [...new Set(enemies.map((c) => c.actorDoc?.name ?? c.name).filter(Boolean))].slice(0, 4),
    source: d.payload?.meta?.source ?? d.ctx?.payload?.meta?.source ?? null,
  };
}
