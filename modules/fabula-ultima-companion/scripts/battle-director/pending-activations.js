// ============================================================================
// Pending activations — drop every action still owed OUTSIDE the turn order.
//
// A boss rule can close the round's extra activations (boss-rules.js
// extraActivationsClosed: Nidhogg's dragon at 0 HP, through his fall, until the
// Crystal Round starts). User rule 2026-12-13, "stable and predictable": inside
// that window nothing extra happens. Every pending extra action is DROPPED, and
// nothing is spent, refunded or destroyed. A Cast X or a gauge whose release is
// dropped stays exactly as it is (full); its normal TURN_START tick re-queues it
// in the Crystal Round (cast-x.js tickCastsAtTurnStart, gauge.js tickGaugesAtTurnStart).
//
//   purgePendingActivations(director, reason)   one-shot, at the fall (boss-cycle
//     playFall): drops the free-action queue + the GM-local grant registry, the
//     forced-next slot, a between-turns pin whose turn has not started, the
//     follow-up pins and the held summon actions, and closes reaction menus on the
//     GM and on every other client (MENU_CLOSE).
//
//   forfeitQueuedActivations(reason)   the FREE_ACTION_WINDOW backstop: every
//     queued request is dropped and its grant cleared. Covers every producer
//     queued while the window is closed (the cut round's ROUND_END payout, a
//     reactor, a persistence restore after an F5).
//
// What is NOT touched: an action already resolving (its frame is on the stack;
// it finishes), AE charges (a suppressed offer never consumed one), Cast / gauge
// AEs, turn counters (the cut zeroes them; boss-cycle.js).
//
// Every outside dependency is injectable (`deps`) so the node test runs on fakes;
// the defaults are lazy imports, so importing this module costs nothing.
// ============================================================================

import { log, warn } from "./logger.js";
import { freeActionQueue } from "./free-action-queue.js";

async function resolveDeps(deps) {
  const registry = deps?.registry ?? (await import("./free-actions.js")).freeActions;
  return { queue: freeActionQueue, closeMenus: closeMenusEverywhere, ...(deps ?? {}), registry };
}

/**
 * Drop every queued free-action request and clear its grant. The source of a
 * release (a Cast, a gauge) is left as it is. -> { forfeited: [sourceLabel] }
 */
export async function forfeitQueuedActivations(reason = "round closed", deps = null) {
  const d = await resolveDeps(deps);
  const pending = d.queue.snapshot();
  for (const req of pending) {
    if (req?.reactorActorId) { try { d.registry.clear(req.reactorActorId); } catch { /* gone */ } }
    log(`pending-activations: "${req?.sourceLabel ?? "?"}" for ${req?.reactorActorId ?? "?"} dropped: ${reason}`);
  }
  d.queue.clear();
  return { forfeited: pending.map((r) => r?.sourceLabel ?? "?") };
}

/**
 * The one-shot purge at a round-closing fall. GM. Idempotent (a second run finds nothing).
 * -> a summary of what it dropped (for the log and the tests).
 */
export async function purgePendingActivations(director, reason = "round closed", deps = null) {
  const d = await resolveDeps(deps);
  const dc = director?.dCombat ?? null;
  const out = { queued: 0, forcedNext: false, pin: false, followUpPins: false, held: 0 };

  out.queued = (await forfeitQueuedActivations(reason, d)).forfeited.length;
  try { d.registry.clearAll(); } catch (e) { warn("pending-activations: grant registry clear threw", e); }

  if (dc) {
    if (dc.forcedNextCombatantId != null) { dc.forcedNextCombatantId = null; out.forcedNext = true; }
    // A between-turns pin (take_turn_next / nextTurn's forced or follow-up pin) whose turn has not
    // started: pinnedAheadId === currentCombatantId. The creature acting now (turn started) is not a pin.
    if (dc.pinnedAheadId != null) {
      if (dc.currentCombatantId === dc.pinnedAheadId) dc.currentCombatantId = null;
      dc.pinnedAheadId = null;
      out.pin = true;
    }
    if ((dc.combatants ?? []).some((c) => c?.followUp?.pin)) {
      out.followUpPins = true;
      try { dc._clearFollowUpPins?.(); } catch (e) { warn("pending-activations: follow-up pin clear threw", e); }
    }
    // Dropped, not skipped: left in the list they would release at the next round's round_start.
    if (Array.isArray(dc.heldSummonActions) && dc.heldSummonActions.length) {
      out.held = dc.heldSummonActions.length;
      dc.heldSummonActions = [];
    }
    try { dc._notifyTurnActions?.(); } catch { /* display only */ }
  }

  try { await d.closeMenus?.(reason); } catch (e) { warn("pending-activations: menu close threw", e); }
  log(`pending-activations: purged (${reason}) — queued ${out.queued}, forced-next ${out.forcedNext}, pin ${out.pin}, follow-up pins ${out.followUpPins}, held ${out.held}`);
  return out;
}

/**
 * TURN_START, when a boss rule cut the round there: nobody is current any more (the cut spent
 * every turn), so the next round's first turn comes from the picker. Covers a current id that is
 * not a recognised pin (restored by F5 without its pinnedAheadId, a re-pinned follow-up rider).
 * At TURN_END the current id must survive (nextTurn decrements it); the purge leaves it there.
 */
export function clearTurnForCut(dc) {
  if (!dc) return;
  dc.currentCombatantId = null;
  dc.pinnedAheadId = null;
}

/**
 * Close every reaction menu + indicator: on this (GM) client, and on every other online client
 * through the existing MENU_CLOSE socket path (ReactionMenu.despawnAll is local only; the player
 * mirrors close on reaction-menu-player.js's onMenuClose handler).
 */
export async function closeMenusEverywhere(reason = "round closed") {
  try {
    const { clearAllStandaloneMenus } = await import("./standalone-reactions.js");
    await clearAllStandaloneMenus();
  } catch (e) { warn("pending-activations: local menu clear threw", e); }
  try {
    const { getIntentChannel } = await import("./intent-channel.js");
    const channel = getIntentChannel();
    const others = (globalThis.game?.users?.contents ?? []).filter((u) => u.active && u.id !== globalThis.game?.user?.id).map((u) => u.id);
    if (!others.length) return;
    channel.broadcastMenuClose({ targetUserIds: others, kind: "reaction-menu", reason: `round-closed:${reason}` });
    // no tokenUuid: the player handler sweeps every reaction indicator
    channel.broadcastMenuClose({ targetUserIds: others, kind: "reaction-indicator", reason: `round-closed:${reason}` });
  } catch (e) { warn("pending-activations: MENU_CLOSE broadcast threw", e); }
}
