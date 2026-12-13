// Per-mode vocals filters (vocalsHpHz / vocalsPeakDb) in engine.js, 15b mix. Mock WebAudio nodes, no audio.
//   node scripts/shared/adaptive-bgm/engine-vocals-fx.test.mjs      (from modules/fabula-ultima-companion)
class Param {
  constructor(v) { this.value = v; this.ev = []; }
  cancelScheduledValues(t) { this.ev.push(['cancel', t]); }
  setValueAtTime(v, t) { this.ev.push(['set', v, t]); }
  linearRampToValueAtTime(v, t) { this.ev.push(['lin', v, t]); }
  exponentialRampToValueAtTime(v, t) { this.ev.push(['exp', v, t]); }
}
class Node { connect(n) { (this.out ||= []).push(n); return n; } }
globalThis.GainNode = class extends Node { constructor(c, o = {}) { super(); this.gain = new Param(o.gain ?? 1); } };
globalThis.BiquadFilterNode = class extends Node {
  constructor(c, o = {}) { super(); this.type = o.type; this.frequency = new Param(o.frequency); this.Q = o.Q; this.gain = new Param(o.gain ?? 0); }
};
globalThis.ConvolverNode = class extends Node { constructor(c, o = {}) { super(); } };

const { MusicEngine } = await import("./engine.js");
const { NIDHOGG_SCORE: score, NIDHOGG_MODES: M } = await import("./score-nidhogg.js");

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.error(`FAIL ${n}`); } };
const near = (n, a, b, tol = 1e-6) => ok(`${n} (got ${a}, want ${b})`, Math.abs(a - b) <= tol);

const ctx = { sampleRate: 48000, createBuffer: (c, n, sr) => ({ getChannelData: () => new Float32Array(n) }) };
const mk = (sc) => {
  const E = new MusicEngine({ context: ctx, destination: new Node(), clock: { now: () => 0 } });
  E.score = sc; E.modes = sc.modes; E.layers = [0, 1, 2, 3].map((i) => ({ name: String(i) }));
  E._impulse = {};
  E.fxTarget = E._modeVals(sc.modes.dragon);
  const g = E.layers.map(() => new GainNode(ctx, { gain: 1 }));
  const s = { bus: new Node(), layerGains: g, fx: null };
  E.session = s; E._buildFx(s, E.fxTarget);
  return E;
};

// 1. absent field = old behaviour: values + (no vocals chain when the score has no vocalsFx)
const E = mk(score);
for (const [name, m] of Object.entries(M)) {
  if (name.startsWith("crystal-choir")) continue;
  const v = E._modeVals(m);
  ok(`${name}: vocals highpass bypassed (10 Hz)`, v.vhp === 10);
  ok(`${name}: vocals peak flat`, v.vpk === 0);
}
const old = { ...score, vocalsFx: undefined };
const E0 = mk(old);
ok("score without vocalsFx: no vocals filter nodes", !E0.session.fx.vhp && !E0.session.fx.vpk);
ok("score without vocalsFx: vocals layer wired straight to fx.in", E0.session.layerGains[2].out[0] === E0.session.fx.in);
ok("score without vocalsFx: the 'other' peak still on stem 3", E0.session.layerGains[3].out[0] === E0.session.fx.peak);

// 2. graph with vocalsFx: vocals -> hp -> peak -> fx.in; other -> peak -> fx.in unchanged
const fx = E.session.fx;
ok("vocals chain built", fx.vhp && fx.vpk && E.session.layerGains[2].out[0] === fx.vhp && fx.vhp.out[0] === fx.vpk && fx.vpk.out[0] === fx.in);
ok("other peak chain unchanged", E.session.layerGains[3].out[0] === fx.peak && fx.peak.out[0] === fx.in);
ok("drums/bass wired straight to fx.in", E.session.layerGains[0].out[0] === fx.in && E.session.layerGains[1].out[0] === fx.in);
ok("highpass starts at 10 Hz (bypassed), peak 3500 Hz Q 1.2 gain 0", fx.vhp.frequency.value === 10 && fx.vhp.type === "highpass" && fx.vpk.frequency.value === 3500 && fx.vpk.Q === 1.2 && fx.vpk.gain.value === 0);
near("highpass is Butterworth (Q -3.01 dB = 0.7071 linear)", Math.pow(10, fx.vhp.Q / 20), Math.SQRT1_2, 1e-4);

// 3. crystal-choir values + ramps follow rampS
const cc = E._modeVals(M["crystal-choir"]);
ok("crystal-choir: hp 280, peak -4", cc.vhp === 280 && cc.vpk === -4);
E._applyMode(E.session, "crystal-choir", cc, 10, 0.4, "test");
const hpEv = fx.vhp.frequency.ev, pkEv = fx.vpk.gain.ev;
ok("hp ramps exponentially 10 -> 280 ending at T0 + rampS", hpEv.some((e) => e[0] === "set" && e[1] === 10 && e[2] === 10) && hpEv.some((e) => e[0] === "exp" && e[1] === 280 && Math.abs(e[2] - 10.4) < 1e-9));
ok("peak ramps linearly 0 -> -4 ending at T0 + rampS", pkEv.some((e) => e[0] === "lin" && e[1] === -4 && Math.abs(e[2] - 10.4) < 1e-9));
near("_fxAt midway: hp is the geometric mean", E._fxAt(10.2).vhp, Math.sqrt(10 * 280), 1e-6);
near("_fxAt midway: peak -2 dB", E._fxAt(10.2).vpk, -2, 1e-9);

// 4. leaving crystal-choir back to dragon: filters ramp off again (no graph change)
E._applyMode(E.session, "dragon", E._partialVals(M.dragon, E._fxAt(20)), 20, 1.7, "test");
near("back to dragon: hp ends at 10 Hz", E._fxAt(30).vhp, 10);
near("back to dragon: peak ends at 0", E._fxAt(30).vpk, 0);

// 5. partial modes leave the vocals filters untouched
const E2 = mk(score);
E2._applyMode(E2.session, "crystal-choir", E2._modeVals(M["crystal-choir"]), 0, 0.01, "test");
const cur = E2._fxAt(1);
const part = E2._partialVals({ partial: true, reverbWet: 0.3 }, cur);
ok("partial: hp + peak held", part.vhp === 280 && part.vpk === -4);
const part2 = E2._partialVals({ partial: true, lowpassHz: 180, otherPeakDb: -3, stemDb: [0, 0, 0, 0] }, cur);
ok("partial (lowpass / peak / stems): hp + peak held", part2.vhp === 280 && part2.vpk === -4);
// a partial mode of the score (the Oath's muddy fade) keeps them too
const oath = Object.entries(M).filter(([, m]) => m.partial);
ok("score has partial modes to check", oath.length > 0);
for (const [n, m] of oath) { const p = E2._partialVals(m, cur); ok(`${n}: vocals filters held`, p.vhp === 280 && p.vpk === -4); }

// 6. a full non-crystal mode reads bypass regardless of what ran before
const full = E2._partialVals(M.dragon, cur);
ok("full dragon mode resets the filters", full.vhp === 10 && full.vpk === 0);

console.log(`engine-vocals-fx: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
