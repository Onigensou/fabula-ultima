/**
 * Character Level-Up System — after-change listeners
 * ---------------------------------------------------------------------------
 * Systems that keep state tied to a skill's level register here and are AWAITED, GM-side, after a level-up write
 * lands (a Foundry Hook is fire-and-forget, so a listener's writes could interleave with the next staged operation).
 * Spell Mimic is the first: its memory limit follows Spell Mimic's SL and Chimeric Mastery's takes, so a refund
 * stashes learned spells over the new limit and a re-buy brings them back.
 *
 * A listener receives { actor, key, op, level, prevLevel }:
 *   key    the skill's idKey; op "spend" | "refund" | "heroic" | "unlearn" | "choose" | "swap"
 *   level  the skill level after the change (0 = gone), prevLevel before it.
 *   asideKeys  (refund / unlearn) what the player chose to put aside, when the change leaves too little room (Spell Mimic).
 * A listener that throws is logged and skipped: the level change itself has already been written and paid.
 */

const listeners = [];

/** Register an async listener; returns an unregister function. */
export function onSkillChange(fn) {
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** Run every listener in order (levelup-api calls this after each successful write). */
export async function runSkillChange(ctx) {
  for (const fn of listeners) {
    try { await fn(ctx); }
    catch (e) { console.error("[FU LevelUp] skill-change listener failed", e); }
  }
}
