/**
 * video-play-guard — a video that starts playing before it has a size must not blow the call stack.
 *
 * Runner fight 2026-12-05 (Hina's Glacies Finis vs Deva): "RangeError: Maximum call stack size exceeded", twice, at
 * VideoResource.update < _onCanPlay < _onPlayStart < _onCanPlay ... PIXI 7.4.2:
 *
 *   _onPlayStart() { this.valid || this._onCanPlay(); this._configureAutoUpdate(); }
 *   _onCanPlay()   { ...this.update(); ... this._isSourcePlaying() ? this._onPlayStart() : ... }
 *
 * and _isSourcePlaying() is only "not paused, not ended". So when the element's "play" event fires while the video
 * still has no dimensions (slow or failed load), the texture never turns valid and the two call each other until the
 * stack runs out. The throw also leaves the texture without its canplay listener, so the effect never draws.
 *
 * Animation scripts hit this whenever their own load wait times out before the video arrives (Glacies Finis waits
 * 1.5 s, then makes the texture and plays). The guard covers every script: with no size yet, _onPlayStart skips the
 * _onCanPlay call and (re)arms the canplay listeners, so the texture completes normally once the video is ready.
 */

const TAG = "[FU][video-guard]";
const MARK = "__fuVideoPlayGuard";

/** The resource cannot turn valid right now: it is destroyed, or its video has no dimensions yet. */
export function mustWaitForSize(res) {
  if (!res || res.valid) return false;
  if (res.destroyed) return true;
  const el = res.source;
  return !(el && el.videoWidth > 0 && el.videoHeight > 0);
}

/** Patch a VideoResource-shaped prototype. Returns the original _onPlayStart (null when already patched / absent). */
export function installOn(proto) {
  if (!proto || typeof proto._onPlayStart !== "function" || Object.prototype.hasOwnProperty.call(proto, MARK)) return null;
  const orig = proto._onPlayStart;
  proto._onPlayStart = function () {
    if (!mustWaitForSize(this)) return orig.call(this);
    try {
      const el = this.source;
      if (el && !this.destroyed && typeof this._onCanPlay === "function") {
        // same listener reference: adding it again while it is still attached is a no-op
        el.addEventListener("canplay", this._onCanPlay);
        el.addEventListener("canplaythrough", this._onCanPlay);
      }
    } catch { /* element gone */ }
    try { this._configureAutoUpdate?.(); } catch { /* */ }
  };
  Object.defineProperty(proto, MARK, { value: orig, configurable: true });
  return orig;
}

/** Undo installOn (tests and the runner proof's control case). */
export function uninstallFrom(proto) {
  if (!proto || !Object.prototype.hasOwnProperty.call(proto, MARK)) return false;
  proto._onPlayStart = proto[MARK];
  delete proto[MARK];
  return true;
}

// PIXI's handlers are bound per instance in the constructor, so this must be in place before a video texture is made:
// module load is early enough (PIXI is a core script).
try {
  const proto = globalThis.PIXI?.VideoResource?.prototype;
  if (proto && !installOn(proto) && !Object.prototype.hasOwnProperty.call(proto, MARK)) console.warn(`${TAG} PIXI.VideoResource has no _onPlayStart; guard not installed`);
} catch (e) { console.warn(`${TAG} install failed`, e); }
