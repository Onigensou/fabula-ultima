// SFX burst guard — the safety net under playSfx for the moment a hidden window comes back.
//
// Anything that waited on a frame while the window was hidden resumes in the same frame when it is shown again,
// and every sound behind it starts together (see pseudo-animation/run-staleness.js, which drops those per run).
// This guard catches whatever still gets through, from any caller: for `windowMs` after the window is shown, at
// most `maxPerFrame` cues may start within any `frameMs`. Outside that window it never blocks anything, so normal
// play (several cues on one impact) is untouched.
//
// Pure (clock injected) so it is testable in Node.

export function createBurstGuard({
  now = () => (globalThis.performance?.now?.() ?? Date.now()),
  windowMs = 1000,
  frameMs = 50,
  maxPerFrame = 2,
} = {}) {
  let shownAt = -Infinity;
  let recent = [];
  return {
    // Call when the window becomes visible again.
    onShown() { shownAt = now(); recent = []; },
    // True = this cue may start now.
    allow() {
      const t = now();
      if (t - shownAt > windowMs) return true;
      recent = recent.filter((r) => t - r < frameMs);
      if (recent.length >= maxPerFrame) return false;
      recent.push(t);
      return true;
    },
  };
}
