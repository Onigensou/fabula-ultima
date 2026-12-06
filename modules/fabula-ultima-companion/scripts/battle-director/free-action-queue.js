// Free-action queue — FIFO list of pending FreeActionRequests produced
// by reaction chains' `open_action_menu free_mode` step. The FSM's
// FREE_ACTION_WINDOW state drains this queue one request at a time;
// each request runs through the full DECLARE → ... → RESOLVE pipeline
// with the reactor's turn snapshot swapped in + the `freeActions`
// singleton holding the bonus to apply at COMPUTE.
//
// FreeActionRequest shape:
//   {
//     reactorActorId:        string         — actor.id of the reactor
//     reactorActorUuid:      string         — Actor.X (for fromUuid)
//     reactorTokenUuid:      string         — Scene.Y.Token.Z (canvas lookup)
//     enabledLabels:         string[]       — Octopath filter ("Attack" / "Hinder" / ...)
//     checkBonus:            number         — COMPUTE adds to roll
//     damageBonus:           number         — COMPUTE adds to damage
//     maxMpCost:             number | null  — Spell cost cap (future)
//     lockedTargetTokenUuid: string | null  — Forced target (future, Painful Lesson)
//     sourceLabel:           string         — "High Speed" / "Acceleration" / etc.
//     sourceItemUuid:        string         — Actor.X.Item.Y of the granting skill/AE
//     preset:                object | null  — a fully-determined action bundle
//        (from the `free_action` effect_kind). null for compose-style grants
//        (open_action_menu free_mode / free_action with a type ref). When set,
//        DECLARE skips composeAction and stages this exact action. Shape mirrors
//        composeAction's bundle: { command, skillUuid?/npcAttackItemUuid?,
//        attackMode?, targetUuids? }.
//   }
//
// Ordering: FIFO. First reaction to fire wins. Matches the locked
// reaction-architecture rule (first-to-click after re-gate). Currently
// in-memory only — F5 mid-queue resets the queue (the standaloneFired
// flag is the persistence layer for which reactions have committed, so
// re-running the standalone trigger after F5 only re-spawns pills for
// undecided reactors). Scene-flag persistence is a future iteration if
// mid-queue F5 turns out to be a real-world concern.

import { log, warn } from "./logger.js";

const _queue = [];

// FIFO, except that a request marked `afterReactions` waits behind every request
// without the mark. That mark is set on a caster's own follow-up to a spell it
// just finished (Bimagus's second spell, fired from creature_completes_spell).
// That follow-up is queued at the card, before the spell's damage triggers
// anything, so plain FIFO ran the second spell ahead of the reactions to the
// first. Ripples then saw the hex still up and fired a second time, and the
// second spell got the hex bonus that Ripples should already have ended.
//
// A companion acts after its user (user, 12-05 live): a request from a summon
// (`summonerUuid` = the actor that summoned it, set by the producer) waits while
// its summoner still has a request queued. The Fairy's turn-end action is an
// auto trigger, queued in the forced pass; Hina's Acceleration is an ask, queued
// in the ask pass after it, so plain FIFO ran the Fairy first. A summoner with
// nothing queued holds nothing up; other creatures keep their FIFO order.
function waitsForSummoner(r) {
  const s = r?.summonerUuid;
  return !!s && _queue.some((o) => o !== r && o?.reactorActorUuid === s);
}
function nextIndex() {
  let i = _queue.findIndex((r) => !r?.afterReactions && !waitsForSummoner(r));
  if (i < 0) i = _queue.findIndex((r) => !r?.afterReactions);
  return i < 0 ? 0 : i;
}

export const freeActionQueue = {
  enqueue(request) {
    if (!request?.reactorActorId) {
      warn("freeActionQueue.enqueue: missing reactorActorId", request);
      return;
    }
    _queue.push({ ...request });
    log(`freeActionQueue: enqueued "${request.sourceLabel ?? "?"}" for ${request.reactorActorId} (len ${_queue.length})`);
  },

  // Jump the line: the request runs NEXT, ahead of everything already queued.
  // For a follow-up that belongs to the action that just resolved (a Minion's
  // setup → payoff), which must not wait behind another creature's grant.
  enqueueFront(request) {
    if (!request?.reactorActorId) {
      warn("freeActionQueue.enqueueFront: missing reactorActorId", request);
      return;
    }
    _queue.unshift({ ...request, afterReactions: false });
    log(`freeActionQueue: enqueued "${request.sourceLabel ?? "?"}" at the FRONT for ${request.reactorActorId} (len ${_queue.length})`);
  },

  peek() {
    return _queue[nextIndex()] ?? null;
  },

  dequeue() {
    if (_queue.length === 0) return null;
    const [popped] = _queue.splice(nextIndex(), 1);
    log(`freeActionQueue: dequeued "${popped.sourceLabel ?? "?"}" for ${popped.reactorActorId} (len ${_queue.length})`);
    return popped;
  },

  isEmpty() {
    return _queue.length === 0;
  },

  size() {
    return _queue.length;
  },

  clear() {
    if (_queue.length === 0) return;
    log(`freeActionQueue: clearing ${_queue.length} pending request(s)`);
    _queue.length = 0;
  },

  /** Diagnostic snapshot — plain array copy. */
  snapshot() {
    return _queue.map((r) => ({ ...r }));
  },
};
