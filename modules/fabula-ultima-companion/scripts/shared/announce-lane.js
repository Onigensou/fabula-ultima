// scripts/shared/announce-lane.js
//
// ANNOUNCE LANE — FU.AnnounceLane
//
// The party banners (Orbment, Refinement, Crafting, Healing, Ritual) all draw
// a parchment card in the SAME spot over the play area. Each one queues its
// own cards, but they did not know about each other: a refine result and an
// attune result arriving together drew on top of each other (session 12-21).
//
// The MMO answer: one screen spot = one lane = one queue. A banner asks the
// lane for the spot, draws its card, and hands the spot back when the card has
// left. Cards from every system play one at a time, in arrival order (the
// `at` stamp of the banner's oldest waiting card). Each banner keeps its own
// look, sounds, hover-hold and merge rules.
//
//   const lease = await FU.AnnounceLane.acquire("refinement", oldestCardAt, { onRevoke });
//   lease.linger(3000, dismiss)   // arm the card's exit; shortened while others wait
//   lease.cancel()                // stop the timer (pointer is on the card)
//   lease.release()               // card gone: next card in the lane goes up
//
// While other cards are waiting, a lingering card leaves after FAST_MS instead
// of its full linger (nothing is ever dropped). Hover still holds a card.
//
// Local to each client: nothing crosses the wire. Classic script (loaded before
// the classic refinement banner); ESM banners read the global at call time.

(() => {
  const TAG = "[FU AnnounceLane]";
  const FAST_MS = 1800;        // linger while other cards wait
  const WATCHDOG_MS = 60000;   // a lease nobody released (a banner threw): free the spot

  const waiters = [];          // { owner, at, seq, resolve, onRevoke }
  let holder = null;
  let seq = 0;
  let granting = false;

  function acquire(owner, at = Date.now(), { onRevoke } = {}) {
    return new Promise((resolve) => {
      waiters.push({ owner: String(owner ?? "?"), at: Number(at) || Date.now(), seq: seq++, resolve, onRevoke });
      waiters.sort((a, b) => (a.at - b.at) || (a.seq - b.seq));
      if (holder) holder._contend();
      else scheduleGrant();
    });
  }

  // Deferred a microtask, so a banner that releases and re-asks for its next
  // card in the same tick competes on its card's arrival time.
  function scheduleGrant() {
    if (granting) return;
    granting = true;
    queueMicrotask(() => { granting = false; grantNext(); });
  }

  function grantNext() {
    if (holder || !waiters.length) return;
    const w = waiters.shift();
    holder = makeLease(w);
    try { w.resolve(holder); } catch (e) { console.warn(TAG, "grant failed", e); }
  }

  function makeLease(w) {
    let timer = null, fn = null, ms = 0, armedAt = 0, released = false;
    const fire = () => { timer = null; const f = fn; fn = null; try { f?.(); } catch (e) { console.warn(TAG, `${w.owner} dismiss threw`, e); } };
    const watchdog = setTimeout(() => {
      if (released) return;
      console.warn(TAG, `${w.owner} held the lane ${WATCHDOG_MS} ms; freeing it`);
      try { w.onRevoke?.(); } catch (e) { /* the banner is already broken */ }
      lease.release();
    }, WATCHDOG_MS);
    const lease = {
      owner: w.owner,
      get contended() { return waiters.length > 0; },
      linger(lingerMs, onDone) {
        if (released) return;
        clearTimeout(timer);
        fn = onDone; ms = Math.max(0, Number(lingerMs) || 0); armedAt = Date.now();
        timer = setTimeout(fire, waiters.length ? Math.min(ms, FAST_MS) : ms);
      },
      cancel() { clearTimeout(timer); timer = null; fn = null; },
      release() {
        if (released) return;
        released = true;
        clearTimeout(timer); clearTimeout(watchdog);
        timer = null; fn = null;
        if (holder === lease) { holder = null; scheduleGrant(); }
      },
      // Someone joined the lane: an armed linger is cut to FAST_MS (from when it was armed).
      _contend() {
        if (!timer || ms <= FAST_MS) return;
        clearTimeout(timer);
        timer = setTimeout(fire, Math.max(0, armedAt + FAST_MS - Date.now()));
      },
    };
    return lease;
  }

  const state = () => ({ holder: holder?.owner ?? null, waiting: waiters.map((w) => w.owner) });

  globalThis.FU = globalThis.FU ?? {};
  globalThis.FU.AnnounceLane = Object.freeze({ acquire, state, FAST_MS });
})();
