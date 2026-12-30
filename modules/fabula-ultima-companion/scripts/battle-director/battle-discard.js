// Battle Director — end a battle for good, because a save is about to be loaded.
//
// A load used to run over a battle that was still going: the battle carried on
// above the loaded world, and its own clean-up later pulled everyone back to
// the map it had started from. This is the "cancelled battle" way out: no
// victory, no rewards, no defeat scene, no after-battle rows.
//
// The rule that comes before every other one here: THE GM ALWAYS REACHES THE
// SAVE. Every wait is bounded. A battle that does not stop in time is dropped
// by force and its stored state cleared; the load then goes on.
//
// `createBattleDiscard(deps)` holds only the decisions, so node can test it.
// director-boot.js supplies the live parts.

export const END_BUDGET_MS = 10_000;     // ending the battle, everything included
export const CLEAR_BUDGET_MS = 3_000;    // clearing what is stored
export const HOST_BUDGET_MS = 16_000;    // the same, asked of another GM's client
export const STOP_LIMIT_MS = 180_000;     // a battle that has been stopping this long is a dead one, for a save (the Mutant's "keep the form?" may take a minute each)
export const ASK_LIVE_MS = 5_000;        // asking another GM's client whether it really runs a battle
const SETTLE_MS = 400;                   // class listeners put their decks/beads away after the stop, unawaited
const POLL_MS = 50;

export const DISCARD_REASON = "save-load";

export function createBattleDiscard(deps) {
  const { sleep, now, warn = () => {}, log = () => {} } = deps;

  // The promise's value, or `fallback` once `ms` is over (or it threw).
  async function within(promise, ms, label, fallback) {
    let timedOut = false;
    const value = await Promise.race([
      Promise.resolve(promise).catch((e) => { warn(`discard: ${label} threw`, e); return fallback; }),
      sleep(ms).then(() => { timedOut = true; return fallback; }),
    ]);
    return { value, timedOut };
  }

  /**
   * The battle a load would run over, or null.
   *   { phase: "running" | "ending", here: boolean, hostName }
   * A battle that is only STORED (nobody runs it) is not one: a load forgets it
   * without asking.
   */
  function current() {
    const d = deps.instance();
    if (d) {
      const ending = deps.isStopping() || d.state === "BATTLE_ENDING" || d.state === "STOPPED" || d._stopped === true;
      return { phase: ending ? "ending" : "running", here: true, hostName: null };
    }
    if (deps.isMounting()) return { phase: "running", here: true, hostName: null };
    const host = deps.otherHost();
    if (host) return { phase: "running", here: false, hostName: host.name ?? null };
    return null;
  }

  /**
   * The battle that forbids SAVING, or null. Stricter than current(): what is only
   * left over of a battle must never forbid it for good. Not a battle here:
   *   - one whose state machine has stopped and that nobody is taking down
   *     (the transition limit; a clean-up that threw)
   *   - one whose clean-up has been running longer than STOP_LIMIT_MS
   * Another GM's battle is only a claim at this point: ask with liveAnywhere().
   */
  function live() {
    const battle = current(), d = battle?.here ? deps.instance() : null;
    if (!d || !(d._stopped === true || d.state === "STOPPED")) return battle;
    const since = deps.isStopping() ? deps.stoppingSince?.() ?? now() : null;
    return since != null && now() - since < STOP_LIMIT_MS ? battle : null;
  }

  /**
   * live(), and another GM's battle counts only if that client says so itself: its
   * "I stopped" can get lost, and then it would seem to host for as long as it is online.
   */
  async function liveAnywhere() {
    const battle = live();
    if (!battle || battle.here) return battle;
    const r = await within(Promise.resolve().then(() => deps.askHostLive()), ASK_LIVE_MS, "asking the hosting GM for its battle", null);
    if (r.value !== true) warn(`discard: ${battle.hostName ?? "the other GM"} was thought to run a battle, but does not say so: saving is open`);
    return r.value === true ? battle : null;
  }

  async function endHere() {
    const until = now() + END_BUDGET_MS;
    const left = () => Math.max(0, until - now());

    // A reload into the battle is still mounting it: there is nothing to stop yet.
    while (!deps.instance() && deps.isMounting() && left() > 0) await sleep(POLL_MS);

    const d = deps.instance();
    if (!d) return { ok: true, forced: false };

    // Read by the battle-end sequence, its scene change and the battle's own
    // saves: from here on none of them may write any more.
    d._discarded = true;
    try { deps.closePrompts(); } catch (e) { warn("discard: closing the battle end prompt threw", e); }

    // The event that started this battle waits for its result. End it, or its
    // after-battle rows (or its lock on the party) outlive the load.
    const event = within(deps.endEvent(d), END_BUDGET_MS, "ending the event", false);

    // The conflict event takes back what it put on the combatants, as the normal
    // battle end does it: once no step runs any more, and BEFORE the stop sweeps
    // and deletes the tokens. A battle dropped in the middle of its ending may not
    // have got that far, so it is done there too (a second time finds nothing).
    let tornDown = null;
    const tearDown = () => (tornDown ??= within(Promise.resolve().then(() => deps.teardownEvent(d)), CLEAR_BUDGET_MS, "conflict event teardown"));

    const stopped = await within(Promise.resolve().then(() => deps.stop({ reason: DISCARD_REASON, afterHalt: tearDown })).then(() => true), left(), "stop", false);
    // stop() abandons a step that will not finish; give that step the rest of the time.
    while (stopped.value && Number(d._entriesInFlight) > 0 && left() > 0) await sleep(POLL_MS);
    await Promise.race([event, sleep(left())]);

    const clean = stopped.value === true && deps.instance() !== d && !(Number(d._entriesInFlight) > 0);
    await tearDown();   // a stop that was already under way, or never got past its halt
    if (!clean) {
      warn(`discard: the battle did not end within ${END_BUDGET_MS / 1000} s (state ${d.state}) — dropping it`);
      await within(Promise.resolve().then(() => deps.force(d)), CLEAR_BUDGET_MS, "forced clean-up");
    }
    // What only the normal battle end puts back (items hidden for the battle, the victory music).
    await within(Promise.resolve().then(() => deps.tidy?.(d)), CLEAR_BUDGET_MS, "putting back what the battle end would");
    return { ok: true, forced: !clean };
  }

  /** Forget the stored battle, so a reload does not bring it back. */
  async function forget() {
    const r = await within(deps.clearStored().then(() => true), CLEAR_BUDGET_MS, "clearing the stored battle", false);
    if (!r.value) warn("discard: the stored battle may not be fully cleared");
    return r.value === true;
  }

  /**
   * End whatever battle there is and forget it. Never throws, never asks.
   * Resolves { ended, forced, forgot }: ended = there was a live battle,
   * forgot = something stored was cleared.
   */
  async function end() {
    const battle = current();
    if (!battle && !deps.hasStored()) return { ended: false, forced: false, forgot: false };
    let forced = false;
    try {
      if (battle?.here) ({ forced } = await endHere());
      else if (battle) {
        const r = await within(deps.askHost(), HOST_BUDGET_MS, "asking the hosting GM", null);
        forced = r.value?.ok !== true || r.value?.forced === true;
        if (r.value?.ok !== true) warn(`discard: ${battle.hostName ?? "the hosting GM"} did not end the battle`);
      }
    } catch (e) { forced = true; warn("discard: ending the battle threw", e); }
    await forget();
    if (battle) await sleep(SETTLE_MS);
    log(`discard: ${battle ? `battle (${battle.phase}) ended${forced ? " by force" : ""}` : "a stored battle was forgotten"}`);
    return { ended: !!battle, forced, forgot: true };
  }

  return { current, live, liveAnywhere, end, forget };
}
