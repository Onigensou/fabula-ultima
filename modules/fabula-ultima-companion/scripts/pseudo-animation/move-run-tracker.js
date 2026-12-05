/**
 * Move-engine runs still playing on THIS client.
 *
 * A move-engine script (tools/move-engine, script id "oni.move.<key>") tells the director it is done at its FIRST hit, so
 * damage lands on the punch; the move itself keeps playing (a barrage, the return home). The director used to take that
 * signal as the end of the action and start the next one mid-move (Kalina's Remedy card over Deva's Fists of Fury,
 * 2026-12-05). The pseudo player registers every move-engine run here while it plays; the director's true-end watch
 * (director-animation.js armAnimationEndWatch) waits for the caster's run before the turn / free action advances.
 *
 * Only runs this client actually plays are listed: a tab that drops the VFX (hidden tab) has none, so nothing waits.
 * Pure (no Foundry): node tests in move-run-tracker.test.mjs.
 */

const runs = new Map();   // runId -> { caster, done }

const tokenId = (uuid) => String(uuid ?? "").split(".Token.").pop() || null;

/** A move-engine script id ("oni.move.fury_od"). */
export function isMoveScriptId(scriptId) {
  return typeof scriptId === "string" && scriptId.startsWith("oni.move.");
}

/** The pseudo player starts a move-engine run. Returns the function that ends it. */
export function beginMoveRun(runId, casterTokenUuid) {
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  const key = runId ?? Symbol("run");
  runs.set(key, { caster: tokenId(casterTokenUuid), done });
  return () => { if (runs.get(key)?.done === done) runs.delete(key); resolve(); };
}

/** A promise for every move-engine run of this caster still playing here, or null when none is. */
export function moveRunsFor(casterTokenUuid) {
  const id = tokenId(casterTokenUuid);
  if (!id) return null;
  const list = [...runs.values()].filter((r) => r.caster === id).map((r) => r.done);
  return list.length ? Promise.all(list).then(() => undefined) : null;
}

/** Tests only. */
export function _resetMoveRuns() { runs.clear(); }
