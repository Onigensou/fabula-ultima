// ============================================================================
// creature-rig/rig-intake-hold.js — the held rig pose behind a soul-fx intake loop (2026-12-06)
//
// soul-fx-intake.js owns a ref-counted seam (setIntakeHoldDriver): `start(token, motion, info)` when the
// first intake loop on a target is built, `stop(handle, token)` when the last one is released or destroyed.
// This driver answers it with the creature rig: it plays the held motion (`inhaleHold`) LOCALLY on this
// client and lets it ease itself out (sample() latches the release moment; cancel() follows 0.35 s later,
// once the pose is back at zero, so nothing pops).
//
//   live start (info.fresh false): the AE lands at the inhale show's gate (~1.55 s). Since look pass 3 the show keeps
//     its jaw open (`inhale` with keep): the hold TAKES OVER that kept gape at the same weight (takeOver "inhale", see
//     RigAnimator.play), so the mouth stays open from the show into the loop. With no kept gape to take over (an older
//     show script that still snaps shut and settles until ~2.32 s, or no show at all) it WAITS (LIVE_DELAY_S) and eases in.
//   fresh start (an F5 / late joiner): no show is running, so it eases in at once.
//   Wailing Breath start (`oni:animationStart`, type "oni.nidhogg.wailing-breath"): released there, not at
//     the AE removal (the Breath's gate comes seconds later), so it never stacks with `beamBreath`'s jaw.
//
// Pure factory: everything Foundry-shaped is injected (Node test: rig-intake-hold.test.mjs). The boot wiring
// is in rig-boot.js. A null handle (no rig, a throw) is legal everywhere.
// ============================================================================

export const HOLD_MOTION = "inhaleHold";
export const LIVE_DELAY_S = 0.75;          // no kept gape to take over: AE at ~1.55 s + 0.75 = eases in from ~2.3 s (an old show has settled)
export const TAKE_OVER = "inhale";         // the show's motion whose kept gape the hold replaces in place
export const CANCEL_AFTER_MS = 350;        // the motion's ease out is 0.3 s; cancel a little after it reached zero
export const BREATH_TYPE = "oni.nidhogg.wailing-breath";

/**
 * deps: {
 *   rig()        -> the creature-rig API ({ playLocal, isRigged }) or null (looked up per call: it boots async)
 *   setTimer(fn, ms)   (default globalThis.setTimeout)
 *   warn(...a)         (default console.warn)
 * }
 * Returns { start, stop, onAnimationStart, live() }. Pass { start, stop } to setIntakeHoldDriver and hook
 * onAnimationStart on "oni:animationStart".
 */
export function createIntakeHoldDriver(deps = {}) {
  const rig = typeof deps.rig === "function" ? deps.rig : () => null;
  const setTimer = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const warn = deps.warn ?? ((...a) => console.warn(...a));
  const live = new Set();   // holds playing (or easing out) on this client

  function release(h) {
    if (!h || h.released) return;
    h.released = true;
    h.ctl.release = true;                       // the next rig sample latches ctl.releaseAtT and eases out over 0.3 s
    setTimer(() => { try { h.play?.cancel?.(); } catch (e) { warn("[creature-rig] inhale hold cancel failed", e); } live.delete(h); }, CANCEL_AFTER_MS);
  }

  function start(token, motion, info = null) {
    const api = rig();
    if (!api?.playLocal || !token) return null;
    try { if (api.isRigged && !api.isRigged(token)) return null; } catch { return null; }
    const ctl = { release: false, releaseAtT: null };
    const fresh = info?.fresh === true;
    // restart: a hold still easing out on this token (the AE re-added inside 0.35 s) is replaced, not joined (a joined
    // hold would carry the released ctl and fade away under the new loop)
    const play = api.playLocal(token, motion || HOLD_MOTION, { ctl, delay: fresh ? 0 : LIVE_DELAY_S, restart: true, takeOver: TAKE_OVER });
    const h = { token, tokenId: token.id ?? token.document?.id ?? null, ctl, play, released: false, fresh };
    live.add(h);
    Promise.resolve(play?.done).then(() => { if (!h.released) { h.released = true; live.delete(h); } }, () => live.delete(h));
    return h;
  }

  function stop(handle /* , token */) { release(handle); }

  /** `oni:animationStart` payload: release the holds of the Breath's caster (all holds when it names none). */
  function onAnimationStart(p) {
    if (!p || p.type !== BREATH_TYPE) return;
    const src = p.sourceTokenId ?? null;
    for (const h of [...live]) if (!src || h.tokenId === src) release(h);
  }

  return { start, stop, onAnimationStart, live: () => [...live].map((h) => ({ tokenId: h.tokenId, released: h.released, fresh: h.fresh })) };
}
