// Node checks: the inhaleHold motion (ease in / quiver / self ease-out, no pop at cancel) and the intake hold
// driver (rig-intake-hold.js) against a real RigAnimator. Run: node rig-intake-hold.test.mjs
// RIG_DIR=<dir> points the imports at another copy (scratch builds).
import { pathToFileURL } from "node:url";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const DIR = process.env.RIG_DIR ? resolve(process.env.RIG_DIR) : dirname(fileURLToPath(import.meta.url));
const { RigAnimator, CHANNELS, hasMotion } = await import(pathToFileURL(resolve(DIR, "rig-motions.js")).href);
const H = await import(pathToFileURL(resolve(DIR, "rig-intake-hold.js")).href);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.error("FAIL", m); } else console.log("ok  ", m); };
const tick = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
const quiet = () => { const A = new RigAnimator(); A.idleOn = false; A.idleK = 0; return A; };
const maxStep = (A, t0, t1, dt = 1 / 240) => { let prev = A.sample(t0), worst = 0; for (let t = t0 + dt; t <= t1 + 1e-9; t += dt) { const p = A.sample(t); for (const c of CHANNELS) worst = Math.max(worst, Math.abs(p[c] - prev[c])); prev = p; } return { worst, last: prev }; };

ok(hasMotion("inhaleHold"), "inhaleHold registered");
// held pose: starts at rest, eases in over 0.35 s, holds the show's open mouth: jaw 26 +/- 0.6, lift 8, breath 1.3, wings -6
{
  const A = quiet(); A.play("inhaleHold", {}, 0);
  ok(Math.abs(A.sample(0).jaw) < 1e-6, "starts at rest");
  const p = A.sample(0.175); ok(p.lift > 1.5 && p.lift < 6.5, `half-way through the ease in (lift ${p.lift.toFixed(2)})`);
  let jmin = 99, jmax = -99;
  for (let t = 0.5; t < 3.5; t += 0.01) { const q = A.sample(t); jmin = Math.min(jmin, q.jaw); jmax = Math.max(jmax, q.jaw); }
  const q = A.sample(3.5);
  ok(jmin > 25.3 && jmin < 25.5 && jmax > 26.5 && jmax < 26.7, `jaw held at 26 with a 0.6 quiver (${jmin.toFixed(2)}..${jmax.toFixed(2)})`);
  ok(Math.abs(q.lift - 8) < 1e-6 && Math.abs(q.wings + 6) < 1e-6 && Math.abs(q.breath - 1.3) < 1e-6, `lift 8 / wings -6 / breath 1.3 (${q.lift}, ${q.wings}, ${q.breath})`);
  ok(A.busy && A.sample(600).lift > 7.9, "still holding at 600 s (runs until released)");
}
// delay: nothing until the delay, then the ease in
{
  const A = quiet(); A.play("inhaleHold", { delay: 0.75 }, 0);
  ok(CHANNELS.every((c) => Math.abs(A.sample(0.7)[c]) < 1e-9), "delay 0.75: still at rest at 0.7 s");
  ok(A.sample(1.2).lift > 7.9, "delay 0.75: fully in by 1.2 s");
}
// release via a numeric releaseAtT: eases to zero over 0.3 s, no step bigger than a frame's worth
{
  const A = quiet(); A.play("inhaleHold", { releaseAtT: 2 }, 0);
  ok(A.sample(1.99).lift > 7.9, "held before releaseAtT");
  const s = maxStep(A, 1.99, 2.4);
  ok(CHANNELS.every((c) => Math.abs(s.last[c]) < 1e-9), "back to zero 0.3 s after releaseAtT");
  ok(s.worst < 0.6, `eases out with no pop (worst step ${s.worst.toFixed(3)} deg at 240 Hz)`);
}
// release via ctl (the driver's path): latched at the first sample after ctl.release; cancel() afterwards adds no step
{
  const A = quiet(); const ctl = { release: false, releaseAtT: null };
  const h = A.play("inhaleHold", { ctl }, 0); let done = null; h.done.then((r) => (done = r));
  A.sample(3.0); ctl.release = true;
  const s = maxStep(A, 3.0, 3.35);
  ok(Math.abs(ctl.releaseAtT - 3) < 1e-6, `ctl.releaseAtT latched at the first sample after ctl.release (${ctl.releaseAtT?.toFixed(4)})`);
  ok(s.worst < 0.6, `ctl release eases out (worst step ${s.worst.toFixed(3)})`);
  const before = A.sample(3.36); h.cancel(); const after = A.sample(3.37);
  ok(CHANNELS.every((c) => Math.abs(before[c]) < 1e-9 && Math.abs(after[c]) < 1e-9), "cancel() 0.35 s after the release: no pop (both zero)");
  await tick(); ok(done?.reason === "cancelled" && !A.busy, "cancel ends the motion");
}
// release DURING the ease in is continuous too
{
  const A = quiet(); A.play("inhaleHold", { releaseAtT: 0.2 }, 0);
  const s = maxStep(A, 0, 0.6); ok(s.worst < 0.6 && CHANNELS.every((c) => Math.abs(s.last[c]) < 1e-9), `release mid ease-in is continuous (worst ${s.worst.toFixed(3)})`);
}
// on top of the idle it stays additive and the idle is calmed, not stopped
{
  const A = new RigAnimator(); A.play("inhaleHold", {}, 0); for (let t = 0; t < 3; t += 1 / 60) A.sample(t);
  ok(A.idleK > 0.55 && A.idleK < 0.65, `idle calmed to ~0.6 while held (${A.idleK.toFixed(2)})`);
}

// the show's kept gape (inhale keep, look pass 3) -> the hold (takeOver): the jaw never closes in between
{
  const SH = { swallow: 1.3, jaw: 26, head: 8, thrust: -4, keep: 2 };
  const A = quiet(); const show = A.play("inhale", SH, 0); let showDone = null; show.done.then((r) => (showDone = r));
  let prev = A.sample(0), worst = 0, jmin = 99;
  for (let t = 1 / 240; t <= 1.55; t += 1 / 240) { const p = A.sample(t); if (t >= 1.28) jmin = Math.min(jmin, p.jaw); prev = p; }
  ok(jmin > 22, `kept gape: the jaw stays wide through the old snap at 1.3-1.42 s (min ${jmin.toFixed(1)})`);
  const ctl = { release: false, releaseAtT: null };
  const h = A.play("inhaleHold", { ctl, delay: H.LIVE_DELAY_S, restart: true, takeOver: "inhale" }, 1.55);
  jmin = 99;
  for (let t = 1.55 + 1 / 240; t <= 4.5; t += 1 / 240) { const p = A.sample(t); for (const c of CHANNELS) worst = Math.max(worst, Math.abs(p[c] - prev[c])); prev = p; jmin = Math.min(jmin, p.jaw); }
  await tick();
  ok(showDone?.reason === "replaced" && A.active.length === 1 && A.active[0].name === "inhaleHold", "the hold replaced the kept inhale (one motion left)");
  ok(worst < 0.6 && jmin > 24, `hand-over: no step (worst ${worst.toFixed(3)} deg at 240 Hz), the jaw never closes (min ${jmin.toFixed(1)})`);
  ok(Math.abs(prev.lift - 8) < 1e-6 && Math.abs(prev.breath - 1.3) < 1e-6 && Math.abs(prev.wings + 6) < 1e-6, "held at the show's pose after it");
  ctl.release = true; const s = maxStep(A, 4.5, 4.9);
  ok(s.worst < 0.6 && CHANNELS.every((c) => Math.abs(s.last[c]) < 1e-9), `the loop's end eases it shut (worst ${s.worst.toFixed(3)})`);
  h.cancel();
}
// nothing kept to take over (an old show that snaps shut, or none): the hold starts as asked (its delay), the snap is left alone
{
  const A = quiet(); const show = A.play("inhale", { swallow: 1.3, jaw: 26, head: 8, thrust: -4 }, 0);
  for (let t = 0; t <= 1.55; t += 1 / 60) A.sample(t);
  A.play("inhaleHold", { delay: 0.75, takeOver: "inhale" }, 1.55);
  ok(A.active.length === 2 && Math.abs(A.sample(2.2).jaw) < 3, "old show (no keep): not taken over, the hold waits its delay");
  ok(A.sample(3.3).lift > 7.9, "old show: the hold is in after its delay + ease in");
  show.cancel();
}
// a kept gape already easing shut (a late AE): taken over at the weight it still shows (no jump up)
{
  const A = quiet(); A.play("inhale", { swallow: 1.3, jaw: 26, head: 8, thrust: -4, keep: 0.5, keepOutS: 0.5 }, 0);
  let prev = null; for (let t = 0; t <= 2.05; t += 1 / 240) prev = A.sample(t);
  A.play("inhaleHold", { delay: 0.75, takeOver: "inhale" }, 2.05);
  const s = maxStep(A, 2.05, 3.0);
  ok(Math.abs(A.sample(2.05 + 1e-6).jaw - prev.jaw) < 0.6 && s.worst < 0.6 && s.last.jaw > 25, `late take-over from the ease out: continuous (worst ${s.worst.toFixed(3)}), back to the full gape`);
}

// ---- the driver ----
function fakeRig() {
  const A = quiet(); let now = 0;
  const api = {
    rigged: true, calls: [],
    isRigged: () => api.rigged,
    playLocal(token, motion, opts) { const { waitMs, ...o } = opts; api.calls.push({ token, motion, opts }); return A.play(motion, { ...o }, now); },
  };
  return { A, api, at: (t) => { now = t; return A.sample(t); } };
}
const timers = []; const setTimer = (fn, ms) => timers.push({ fn, ms });
const flush = () => { while (timers.length) timers.shift().fn(); };
const tok = (id) => ({ id, name: "Nidhogg, Dragon King" });
{
  const R = fakeRig(); const d = H.createIntakeHoldDriver({ rig: () => R.api, setTimer, warn: () => {} });
  const h = d.start(tok("N1"), "inhaleHold", { fresh: false, fragmentId: "F1" });
  ok(h && R.api.calls[0].opts.delay === H.LIVE_DELAY_S && R.api.calls[0].opts.restart === true && R.api.calls[0].opts.takeOver === "inhale", `live start: takeOver "inhale", else waits ${H.LIVE_DELAY_S} s (an old show's inhale settles), restart`);
  ok(Math.abs(R.at(0.5).lift) < 1e-9 && R.at(1.5).lift > 7.9, "live start with no kept gape: at rest during the delay, held after");
  // a Breath of ANOTHER caster does nothing; this caster's Breath releases
  d.onAnimationStart({ type: H.BREATH_TYPE, sourceTokenId: "OTHER" }); ok(!h.released, "another caster's Breath leaves it alone");
  d.onAnimationStart({ type: "oni.nidhogg.claw", sourceTokenId: "N1" }); ok(!h.released, "another show leaves it alone");
  d.onAnimationStart({ type: H.BREATH_TYPE, sourceTokenId: "N1" });
  ok(h.released && h.ctl.release === true && timers.length === 1 && timers[0].ms === H.CANCEL_AFTER_MS, "Breath start releases (ease out) and schedules cancel");
  R.at(2.0); const s = maxStep(R.A, 2.0, 2.0 + H.CANCEL_AFTER_MS / 1000);
  ok(s.worst < 0.6 && CHANNELS.every((c) => Math.abs(s.last[c]) < 1e-9), `eased to zero before the cancel (worst ${s.worst.toFixed(3)})`);
  flush(); await tick(); ok(!R.A.busy && d.live().length === 0, "cancelled after the ease out");
  d.stop(h, tok("N1")); d.stop(h, tok("N1")); ok(timers.length === 0, "stop after the Breath release is a no-op (idempotent)");
}
{
  const R = fakeRig(); const d = H.createIntakeHoldDriver({ rig: () => R.api, setTimer, warn: () => {} });
  const h = d.start(tok("N2"), "inhaleHold", { fresh: true });
  ok(R.api.calls[0].opts.delay === 0 && R.at(0.4).lift > 7.9, "fresh start (F5) eases in at once");
  d.stop(h, tok("N2")); ok(h.released && timers.length === 1, "stop releases (AE removed)");
  d.onAnimationStart({ type: H.BREATH_TYPE, sourceTokenId: "N2" }); ok(timers.length === 1, "a Breath after the stop does nothing more");
  flush(); await tick();
  // AE re-added: a new hold replaces (restart) instead of joining a released one
  const h2 = d.start(tok("N2"), "inhaleHold", { fresh: false }); ok(h2 && !h2.released && R.A.active.length === 1, "a new start after a stop plays a fresh hold");
  d.onAnimationStart({ type: H.BREATH_TYPE }); ok(h2.released, "a Breath with no sourceTokenId releases every hold");
  timers.length = 0;
}
{
  const R = fakeRig(); R.api.rigged = false; const d = H.createIntakeHoldDriver({ rig: () => R.api, setTimer });
  ok(d.start(tok("X"), "inhaleHold", {}) === null && R.api.calls.length === 0, "not rigged: null handle, nothing played");
  const d2 = H.createIntakeHoldDriver({ rig: () => null, setTimer });
  ok(d2.start(tok("X"), "inhaleHold", {}) === null, "no rig API: null handle");
  d2.stop(null, tok("X")); d2.onAnimationStart(null); d2.onAnimationStart({ type: H.BREATH_TYPE }); ok(timers.length === 0, "null handle / null payload tolerated");
  const d3 = H.createIntakeHoldDriver({ rig: () => ({ isRigged: () => { throw new Error("x"); }, playLocal: () => { throw new Error("y"); } }), setTimer });
  ok(d3.start(tok("X"), "inhaleHold", {}) === null, "isRigged throwing: null handle");
}
// the rig motion ending by itself (rest(), etc.) clears the live record
{
  const R = fakeRig(); const d = H.createIntakeHoldDriver({ rig: () => R.api, setTimer });
  const h = d.start(tok("N3"), "inhaleHold", { fresh: true }); R.A.rest(100); await tick();
  ok(h.released && d.live().length === 0, "a rest() that ends the motion clears the hold record");
  d.stop(h); ok(timers.length === 0, "stop after that is a no-op");
}
// the seam end to end: soul-fx-intake's holdAcquire / holdRelease -> this driver
{
  const SEAM = process.env.SOUL_FX_INTAKE ? resolve(process.env.SOUL_FX_INTAKE) : resolve(DIR, "../conflict-event/soul-fx/soul-fx-intake.js");
  const I = await import(pathToFileURL(SEAM).href);
  const R = fakeRig(); const d = H.createIntakeHoldDriver({ rig: () => R.api, setTimer });
  I.setIntakeHoldDriver({ start: d.start, stop: d.stop });
  const T = tok("N4");
  I.holdAcquire(T, "inhaleHold", { fresh: false, fragmentId: "A" }); I.holdAcquire(T, "inhaleHold", { fresh: false, fragmentId: "B" });
  ok(R.api.calls.length === 1 && d.live().length === 1, "two loops on one target: ONE hold played");
  I.holdRelease(T); ok(timers.length === 0, "first release: still held (ref count 1)");
  I.holdRelease(T); ok(timers.length === 1 && d.live()[0].released, "last release: eased out");
  flush(); I.setIntakeHoldDriver(null);
}
console.log(fails ? `${fails} FAILED of ${n}` : `all ${n} passed`); process.exit(fails ? 1 : 0);
