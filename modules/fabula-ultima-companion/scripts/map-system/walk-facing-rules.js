/**
 * walk-facing-rules.js
 * Fabula Ultima Companion - plain rules for walking tokens (no Foundry calls)
 * Foundry VTT v12
 *
 * Shared by sprite-facing-runtime.js (which way a sprite faces) and
 * footstep-runtime.js (whose steps are heard), and tested in node
 * (walk-facing-rules.test.mjs).
 *
 * Cutscene walks: an event's Move Token, Spread Party and Gather Back move a
 * token with the update option oniEventMove. Such a token walks like the
 * party token does: it faces the way it walks (its single picture mirrored
 * when it has no art for the direction) and its steps are heard.
 * Left out: a token with turn pictures (a coach: Move Token swaps its art
 * per heading), a token marked "Never turns" (facing only) or "No
 * footsteps" (sound only), and a token holding a pose.
 *
 * Globals:
 *   globalThis.__ONI_WALK_FACING_RULES__
 */

(() => {
  const GLOBAL_KEY = "__ONI_WALK_FACING_RULES__";
  if (globalThis[GLOBAL_KEY]?.installed) return;

  const MODULE_ID = "fabula-ultima-companion";

  // Movement split into eight 45-degree slices, counting clockwise from
  // "right" on screen (y down): the drawn direction to show, and which side
  // it faces (null = keep the side it had). Straight up or down keeps the
  // last side, so a single picture does not turn on a vertical walk.
  const SECTORS = Object.freeze([
    { dir: "left",     side: "right" },
    { dir: "downLeft", side: "right" },
    { dir: "down",     side: null },
    { dir: "downLeft", side: "left" },
    { dir: "left",     side: "left" },
    { dir: "upLeft",   side: "left" },
    { dir: "up",       side: null },
    { dir: "upLeft",   side: "right" }
  ]);

  /** Which of the eight slices a movement falls in (0 = right, clockwise). */
  function sectorOf(dx, dy) {
    return ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  }

  /**
   * The side a token faces after moving dx, dy: "left" or "right", or the
   * side it already had (`current`) for a straight up or down move or no move.
   */
  function sideAfterMove(dx, dy, current = null) {
    if (!(Math.hypot(dx, dy) > 1e-6)) return current;
    return SECTORS[sectorOf(dx, dy)].side ?? current;
  }

  /**
   * The sign of the sprite's x scale that shows `facing` on screen, for art
   * drawn facing `drawn` ("left" unless marked "Art is drawn facing right").
   * Straight-on art (down or up views) is shown as drawn.
   */
  function meshSign(facing, drawn = "left", straightOn = false) {
    if (straightOn) return 1;
    return facing === drawn ? 1 : -1;
  }

  /** True for a token update that is an event's walk: animated, with a new x or y. */
  function isEventWalk(change, options) {
    if (!options?.oniEventMove) return false;
    if (options.animate === false || options.teleport === true) return false;
    return !!change && (("x" in change) || ("y" in change));
  }

  function flagsOf(source) {
    return source?.[MODULE_ID] ?? {};
  }

  /**
   * Does a cutscene walk turn this token? `tokenFlags` is the token's own
   * flags object, `actorFlags` its character's prototype token flags (either
   * may be missing). The token's own "Never turns" wins over the character's.
   */
  function turnsOnEventWalk(tokenFlags, actorFlags = null) {
    const own = flagsOf(tokenFlags);
    if (own.turnArt?.up?.src) return false;
    if (own.pose) return false;
    const locked = (own.facingLocked === true || own.facingLocked === false)
      ? own.facingLocked
      : flagsOf(actorFlags).facingLocked === true;
    return !locked;
  }

  /** Are a cutscene walker's steps heard? Not a coach's, not a token marked "No footsteps". */
  function stepsOnEventWalk(tokenFlags, actorFlags = null) {
    const own = flagsOf(tokenFlags);
    if (own.turnArt?.up?.src) return false;
    const muted = (own.footstepMuted === true || own.footstepMuted === false)
      ? own.footstepMuted
      : flagsOf(actorFlags).footstepMuted === true;
    return !muted;
  }

  /**
   * Cutscene steps share one beat: at most one step every `gapMs` across all
   * cutscene walkers, so four people walking at once is a light shuffle. Of
   * the walkers that took a step this frame, the nearest to the middle of the
   * screen is heard. `candidates` is [{ id, dist }]. Returns the id heard, or
   * null (none, or too soon after the last one).
   */
  function pickSharedStep(candidates, now, lastAt, gapMs) {
    if (!candidates?.length) return null;
    if ((now - (lastAt ?? -Infinity)) < gapMs) return null;
    let best = candidates[0];
    for (const c of candidates) if (c.dist < best.dist) best = c;
    return best.id;
  }

  /**
   * How loud a step is at `distGrids` grid squares from the listener: full
   * up to `near`, then fading in a line down to `farGain` at `far`.
   */
  function distanceGain(distGrids, near, far, farGain) {
    if (!(distGrids > near)) return 1;
    const t = Math.min(1, (distGrids - near) / Math.max(1e-6, far - near));
    return 1 - (t * (1 - farGain));
  }

  globalThis[GLOBAL_KEY] = {
    installed: true,
    SECTORS,
    sectorOf,
    sideAfterMove,
    meshSign,
    isEventWalk,
    turnsOnEventWalk,
    stepsOnEventWalk,
    pickSharedStep,
    distanceGain
  };
})();
