// node --test scripts/shared/video-play-guard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mustWaitForSize, installOn, uninstallFrom } from "./video-play-guard.js";

// PIXI 7.4.2's VideoResource, reduced to the handlers that recurse (same bodies, same per-instance binding).
function makeClass() {
  return class FakeVideoResource {
    constructor(source) {
      this.source = source; this._width = 0; this._height = 0; this.destroyed = false; this.resolved = 0; this.configured = 0;
      this._onCanPlay = this._onCanPlay.bind(this);
      this._onPlayStart = this._onPlayStart.bind(this);
      source.addEventListener("play", this._onPlayStart);
      source.addEventListener("canplay", this._onCanPlay);
      source.addEventListener("canplaythrough", this._onCanPlay);
    }
    get valid() { return !!this._width && !!this._height; }
    update() { if (!this.destroyed) { this._width = this.source.videoWidth; this._height = this.source.videoHeight; } }
    _configureAutoUpdate() { this.configured++; }
    _isSourcePlaying() { return !this.source.paused && !this.source.ended; }
    _onPlayStart() { this.valid || this._onCanPlay(); this._configureAutoUpdate(); }
    _onCanPlay() {
      const t = this.source;
      t.removeEventListener("canplay", this._onCanPlay); t.removeEventListener("canplaythrough", this._onCanPlay);
      const e = this.valid;
      this.update();
      if (!e && this.valid) this.resolved++;
      if (this._isSourcePlaying()) this._onPlayStart();
    }
  };
}
function fakeVideo() {
  const el = new EventTarget();
  Object.assign(el, { videoWidth: 0, videoHeight: 0, paused: true, ended: false });
  return el;
}

test("rule: wait only while the resource is invalid and cannot get a size", () => {
  assert.equal(mustWaitForSize({ valid: true, source: { videoWidth: 0, videoHeight: 0 } }), false);
  assert.equal(mustWaitForSize({ valid: false, source: { videoWidth: 0, videoHeight: 0 } }), true);
  assert.equal(mustWaitForSize({ valid: false, source: { videoWidth: 1000, videoHeight: 1000 } }), false);
  assert.equal(mustWaitForSize({ valid: false, destroyed: true, source: { videoWidth: 1000, videoHeight: 1000 } }), true);
  assert.equal(mustWaitForSize({ valid: false, source: null }), true);
});

test("control: unpatched, a play event before the video has a size overflows the stack", () => {
  const C = makeClass(); const el = fakeVideo(); const res = new C(el);
  el.paused = false;
  assert.throws(() => res._onPlayStart(), RangeError);
});

test("patched: play before size does not recurse, and the texture completes on canplay", () => {
  const C = makeClass();
  assert.equal(typeof installOn(C.prototype), "function");
  assert.equal(installOn(C.prototype), null);                      // second install is a no-op
  const el = fakeVideo(); const res = new C(el);
  el.paused = false;
  el.dispatchEvent(new Event("play"));                             // what vid.play() does after the script's 1.5 s wait ran out
  assert.equal(res.valid, false);
  assert.equal(res.configured, 1);
  el.videoWidth = 1000; el.videoHeight = 1000;
  el.dispatchEvent(new Event("canplay"));                          // the video arrives
  assert.equal(res.valid, true);
  assert.equal(res.resolved, 1);
});

test("patched: PIXI's own failed pass (canplay listener already removed) is re-armed", () => {
  const C = makeClass(); installOn(C.prototype);
  const el = fakeVideo(); const res = new C(el);
  el.paused = false;
  res._onCanPlay();                                                // e.g. load() saw readyState > 2 with no size yet
  assert.equal(res.valid, false);
  el.videoWidth = 400; el.videoHeight = 400;
  el.dispatchEvent(new Event("canplaythrough"));
  assert.equal(res.valid, true);
});

test("patched: a video that already has its size behaves exactly as before", () => {
  const C = makeClass(); installOn(C.prototype);
  const el = fakeVideo(); el.videoWidth = 400; el.videoHeight = 400;
  const res = new C(el);
  el.paused = false;
  el.dispatchEvent(new Event("play"));
  assert.equal(res.valid, true);
  assert.equal(res.resolved, 1);
});

test("patched: a destroyed resource whose video still plays does not recurse", () => {
  const C = makeClass(); installOn(C.prototype);
  const el = fakeVideo(); el.videoWidth = 400; el.videoHeight = 400;
  const res = new C(el); res.destroyed = true;
  el.paused = false;
  assert.doesNotThrow(() => el.dispatchEvent(new Event("play")));
});

test("uninstall puts the original back", () => {
  const C = makeClass(); const orig = C.prototype._onPlayStart;
  installOn(C.prototype);
  assert.notEqual(C.prototype._onPlayStart, orig);
  assert.equal(uninstallFrom(C.prototype), true);
  assert.equal(C.prototype._onPlayStart, orig);
  assert.equal(uninstallFrom(C.prototype), false);
});
