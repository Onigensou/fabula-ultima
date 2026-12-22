// Run staleness — has this client's window been hidden long enough, during one pseudo-animation run, that what
// is left of the run is no longer worth hearing?
//
// Why: a run that ARRIVES while the window is hidden is already dropped (FUCompanion.api.vfxSuppressed). A run
// that STARTED while visible and is then hidden mid-way is not. The browser stops drawing frames in a hidden
// window, so every step of the script that waits on a frame (a ticker tween, a clip's `ended`) parks. When the
// window comes back, all parked branches finish in the same frame and each plays the sound that follows it:
// measured 2026-12-22, five per-target hit cues started within 1 ms, 10 s late (the "SFX stack on refocus" bug —
// the player acts, alt-tabs to another app before the animation ends, and comes back to a loud burst).
//
// Same rule as the rest of the presentation layer: skip the show, never the rules. Damage and state sync on their
// own; only the stale sound is dropped. A glance away shorter than `thresholdMs` keeps the run's sounds.
//
// Pure (document + clock injected) so it is testable in Node.

export const STALE_HIDDEN_MS = 500;

export function createRunStaleness({
  doc = globalThis.document,
  now = () => (globalThis.performance?.now?.() ?? Date.now()),
  thresholdMs = STALE_HIDDEN_MS,
} = {}) {
  const hidden = () => { try { return doc?.visibilityState === "hidden"; } catch { return false; } };
  let hiddenSince = hidden() ? now() : null;
  let stale = false;
  const onVisibility = () => {
    if (hidden()) { if (hiddenSince == null) hiddenSince = now(); return; }
    if (hiddenSince != null && now() - hiddenSince >= thresholdMs) stale = true;
    hiddenSince = null;
  };
  try { doc?.addEventListener?.("visibilitychange", onVisibility); } catch { /* non-browser */ }
  return {
    // True once the window has been hidden continuously for `thresholdMs` at any point of this run. Latches:
    // a run that went stale stays stale after the window comes back (that is the moment the burst happens).
    isStale() {
      if (!stale && hiddenSince != null && now() - hiddenSince >= thresholdMs) stale = true;
      return stale;
    },
    dispose() { try { doc?.removeEventListener?.("visibilitychange", onVisibility); } catch { /* gone */ } },
  };
}
