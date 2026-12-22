import test from "node:test";
import assert from "node:assert/strict";
import { createOniSfx } from "./oni-sfx.js";

function rig(over = {}) {
  const calls = [], warns = [], disposers = [], timers = [];
  const playSfx = over.playSfx ?? ((url, vol, opts) => { const h = { stopped: false, gain: { gain: { value: vol } }, stop() { this.stopped = true; } }; calls.push({ url, vol, opts, h }); return h; });
  const sfx = createOniSfx({
    sfxUrl: (n) => (n === "missing" ? null : "/s/" + n + ".wav"), playSfx, disposers,
    webAudio: over.webAudio ?? true, AudioCtor: over.AudioCtor,
    timers: { setTimeout: (f, ms) => { timers.push({ f, ms, on: true }); return timers.length - 1; }, clearTimeout: (i) => { if (timers[i]) timers[i].on = false; } },
    warn: (...a) => warns.push(a), isStale: over.isStale,
  });
  return { sfx, calls, warns, disposers, timers };
}

test("fade maps to seconds from the real start, plus rate/offset/volume", () => {
  const { sfx, calls } = rig();
  sfx("laser", { volume: 0.5, rate: 1.2, fadeAfter: 1140, fadeMs: 300, offset: 0.4 });
  const c = calls[0];
  assert.equal(c.vol, 0.5);
  assert.deepEqual(c.opts.fade, { at: 1.14, until: 1.44 });
  assert.equal(c.opts.rate, 1.2); assert.equal(c.opts.offset, 0.4);
  assert.equal(c.opts.maxLateMs, 1140);
});

test("no fadeAfter: no fade and never skipped for lateness", () => {
  const { sfx, calls } = rig();
  sfx("hit", {});
  assert.equal(calls[0].opts.fade, undefined); assert.equal(calls[0].opts.maxLateMs, undefined);
});

test("late-start skip rule warns via onSkip", () => {
  const { sfx, calls, warns } = rig();
  sfx("blast", { fadeAfter: 1900 });
  calls[0].opts.onSkip(2500);
  assert.match(warns[0][0], /skipped/); assert.equal(warns[0][1], "/s/blast.wav");
});

test("delay: schedules, returns null, dispose cancels", () => {
  const { sfx, calls, disposers, timers } = rig();
  assert.equal(sfx("a", { delay: 300 }), null);
  assert.equal(timers[0].ms, 300); assert.equal(calls.length, 0);
  disposers[0]();
  assert.equal(timers[0].on, false);
});

test("delay fires playSfx", () => {
  const { sfx, calls, timers } = rig();
  sfx("a", { delay: 100 }); timers[0].f();
  assert.equal(calls.length, 1);
});

test("handle: volume get/set drives gain, pause stops", () => {
  const { sfx, calls } = rig();
  const h = sfx("a", { volume: 0.8 });
  assert.equal(h.volume, 0.8);
  h.volume = 0.2; assert.equal(calls[0].h.gain.gain.value, 0.2);
  h.pause(); assert.equal(calls[0].h.stopped, true);
});

test("fallback to Audio element when WebAudio unavailable; rejection warns", async () => {
  const made = [];
  class FakeAudio { constructor(u) { this.url = u; made.push(this); } play() { return Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })); } }
  const { sfx, warns } = rig({ webAudio: false, AudioCtor: FakeAudio });
  const a = sfx("a", { volume: 0.4, rate: 2 });
  assert.equal(made.length, 1); assert.equal(a.volume, 0.4); assert.equal(a.playbackRate, 2);
  await new Promise((r) => setImmediate(r));
  assert.equal(warns[0][0], "[oni] sfx play rejected"); assert.equal(warns[0][2], "NotAllowedError");
});

test("playSfx throwing falls back; onError warns; missing name warns", () => {
  const made = [];
  class FakeAudio { constructor(u) { made.push(u); } play() { return Promise.resolve(); } }
  const r = rig({ playSfx: () => { throw Object.assign(new Error("b"), { name: "Boom" }); }, AudioCtor: FakeAudio });
  r.sfx("a"); assert.equal(made.length, 1);
  const r2 = rig(); r2.sfx("a"); r2.calls[0].opts.onError({ name: "EncodingError" });
  assert.equal(r2.warns[0][2], "EncodingError");
  assert.equal(r2.sfx("missing"), null); assert.match(r2.warns.at(-1)[0], /not found/);
});

test("stale run: cue skipped with one warn and a silent handle; delayed cue checked when it falls due", () => {
  let stale = false;
  const { sfx, calls, warns, timers } = rig({ isStale: () => stale });
  sfx("a"); assert.equal(calls.length, 1);
  sfx("b", { delay: 300 });
  stale = true;
  const h = sfx("c");
  assert.equal(calls.length, 1);
  h.volume = 0.5; h.pause(); assert.equal(h.volume, 0.5);
  timers[0].f();
  assert.equal(calls.length, 1);
  assert.equal(warns.length, 1); assert.match(warns[0][0], /hidden/);
});

test("no isStale given: behaves as before", () => {
  const { sfx, calls } = rig();
  sfx("a"); sfx("b"); assert.equal(calls.length, 2);
});
