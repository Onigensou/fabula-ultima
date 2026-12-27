// Reveal gate: the scene-change curtain (screen-transition.js) stays up until this client's map is set up.
// Plain logic, no DOM. A classic script (module.json "scripts", before screen-transition.js); node tests import it.
//
// While the curtain is up, any system that still has work to do before the map looks right (the painted look's
// story/time art, the walk-behind overlays...) hands the gate a promise: oni.ScreenTransition.hold(label, promise).
// The reveal waits for every hold, holds added while it waits included, or for maxMs at most: a missing asset never
// traps the player behind the curtain. A map with no holds (Dragonslayer, battle maps) reveals as before.
(() => {
  function makeRevealGate({ now = () => Date.now(), maxMs = 7000, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    let holds = [];
    let open = false;   // takes holds: from the cover until its gate has been waited out
    let seq = 0;        // one per cover; a newer cover makes an older wait stale
    let waiting = null; // the running wait, shared by every caller
    let waitSeq = -1;

    const gate = {
      /** A new cover: forget the old holds, take new ones. */
      reset() { seq++; holds = []; open = true; waiting = null; },
      /** Stop taking holds (the curtain is down or a battle shatter owns the swap). */
      close() { seq++; holds = []; open = false; waiting = null; },
      get open() { return open; },
      get size() { return holds.length; },
      /** Hold the reveal until `work` (a promise, or a function returning one) settles. False when no curtain is up. */
      hold(label, work) {
        if (!open) return false;
        const e = { label: String(label || "hold"), t0: now(), done: false, failed: false, ms: null };
        let p;
        try { p = Promise.resolve(typeof work === "function" ? work() : work); } catch (err) { p = Promise.reject(err); }
        e.p = p.then(() => { e.done = true; e.ms = now() - e.t0; }, (err) => { e.done = true; e.failed = true; e.error = err; e.ms = now() - e.t0; });
        holds.push(e);
        return true;
      },
      /**
       * Wait for every hold (holds added meanwhile too) or maxMs. Resolves
       * { stale, ms, timedOut, holds: [{ label, ms, failed }], pending: [labels] }; stale when a newer cover came.
       */
      wait() {
        if (waiting && waitSeq === seq) return waiting;
        const my = seq, start = now();
        waitSeq = my;
        waiting = (async () => {
          let timer = null, timedOut = false;
          const timeout = new Promise((r) => { timer = setTimer(() => r("timeout"), maxMs); });
          try {
            for (;;) {
              if (my !== seq) break;
              const pending = holds.filter((e) => !e.done);
              if (!pending.length) break;
              const r = await Promise.race([Promise.all(pending.map((e) => e.p)), timeout]);
              if (r === "timeout") { timedOut = true; break; }
            }
          } finally { clearTimer(timer); }
          const stale = my !== seq;
          const list = stale ? [] : holds;
          if (!stale) open = false;
          return {
            stale, ms: now() - start, timedOut,
            holds: list.map((e) => ({ label: e.label, ms: e.done ? e.ms : null, failed: e.failed })),
            pending: list.filter((e) => !e.done).map((e) => e.label),
          };
        })();
        return waiting;
      },
    };
    return gate;
  }

  /** One console line for a finished wait: null when there is nothing worth saying. */
  function describeWait(r, { slowMs = 400 } = {}) {
    if (!r || r.stale) return null;
    const slow = r.holds.filter((h) => h.ms != null && h.ms >= slowMs).map((h) => `${h.label} ${Math.round(h.ms)} ms`);
    const failed = r.holds.filter((h) => h.failed).map((h) => h.label);
    if (r.timedOut) return { level: "warn", text: `reveal forced after ${Math.round(r.ms)} ms; still waiting on: ${r.pending.join(", ") || "?"}${slow.length ? `; slow: ${slow.join(", ")}` : ""}` };
    if (failed.length) return { level: "warn", text: `revealed after ${Math.round(r.ms)} ms; failed: ${failed.join(", ")}` };
    if (slow.length) return { level: "info", text: `revealed after ${Math.round(r.ms)} ms; slow: ${slow.join(", ")}` };
    return null;
  }

  const api = { makeRevealGate, describeWait };
  globalThis.oni = globalThis.oni || {};
  globalThis.oni.RevealGate = api;
  if (typeof window !== "undefined") { window.oni = window.oni || globalThis.oni; window.oni.RevealGate = api; }
})();
