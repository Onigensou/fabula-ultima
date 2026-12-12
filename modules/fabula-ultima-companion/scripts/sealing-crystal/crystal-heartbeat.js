// ============================================================================
// Sealing Crystal — the per-round heartbeat pulse (pure: no Foundry, no PIXI).
//
// The look the user approved on the sketch (tools/handoffs/heartbeat-sketch/, scenes 2-4, rev 5c/5d): on each beat ONE
// ghost, a real-colour copy of the LIVE crystal frame drawn in front of the crystal, swells 1.0 -> 1.6 about the
// crystal's visual centre; start alpha 0.3, 80 ms fade-in, then a cubic ease-out fade; life 0.9 s (at most 1.6 beat
// periods); a slight blur. Silent (no sound during rounds, the user's ruling).
//
// WHEN: the Ascension rounds only (the Oath has fired: the core's state AE `permanent`, the core down / exposed, not
// ascended). The rate per Crystal round from Nidhogg's Zero Power (4 = round 1, 5 = round 2, 6 = round 3) and the
// state's `ascArmedRound` (non-null = the 6/6 round): 36 / 60 / 84 bpm; round 3 quickens 84 -> 100 bpm over 90 s from
// when this client first sees `ascArmedRound` set, then holds 100 (the lead's call: game rounds are not timed). The
// step comes with the Zero Power tick (user ruling 2026-12-12), taken at the next beat. Each client beats on its own clock.
//
// The runtime (crystal-runtime.js) reads the state, asks heartbeatRound / bpmFor, steps a beat clock and draws the
// ghost from ghostAt. Everything here is plain numbers so Node can test it (crystal-heartbeat.test.mjs).
// ============================================================================

export const HEARTBEAT = Object.freeze({
  BPM: Object.freeze([36, 60, 84]),   // Crystal round 1 / 2 / 3
  RAMP_TO: 100,                       // round 3 ends at this
  RAMP_S: 90,                         // ...reached this long after round 3 began on this client
  A0: 0.3,                            // the ghost's start alpha
  S1: 1.6,                            // its end scale
  LIFE_S: 0.9,                        // its life...
  LIFE_K: 1.6,                        // ...at most this many beat periods
  FADE_IN_S: 0.08,
  FIRST_S: 0.4,                       // the first beat this long after the pulse starts (as the sketch)
  // the blur, in EFFECT px (sketch: 1.5 screen px on a ~230 px crystal; the game crystal is ~245 effect px tall)
  BLUR_FX: 1.6,
  // the visual centre of the crystal, effect px above its feet (the painted body spans ~132..439 of FRAME, floor 424)
  CENTER_UP_FX: 141,
  // the part of the frame the ghost copies (FRAME px): the crystal, its core and their near glow; not the crack beams,
  // which reach the frame's edges at stage 2-3 (a 1.6x copy of those reads as a second set of beams)
  BOX: Object.freeze({ x0: 184, y0: 116, x1: 424, y1: 452 }),
});

const PHASES_ON = new Set(["down", "exposed"]);
const BC_FLAG = "bossCycleState";
const NS = "fabula-ultima-companion";

/**
 * The boss-cycle state an actor's AE carries (the fields the pulse reads), or null. A copy of the reader's shape for
 * the four fields used here (boss-rules/boss-cycle.js readState is GM-module code with heavy imports).
 */
export function heartbeatStateOf(actor) {
  for (const e of actor?.effects?.contents ?? []) {
    const s = e?.flags?.[NS]?.[BC_FLAG];
    if (!s) continue;
    const r = s.ascArmedRound;
    return {
      phase: String(s.phase ?? "active"), permanent: s.permanent === true, ascended: s.ascended === true,
      ascArmedRound: r == null || r === "" || !Number.isFinite(Number(r)) ? null : Number(r),
    };
  }
  return null;
}

/**
 * Which Crystal round the pulse beats for: 0 = none (no Oath yet, not the Crystal phase, ascended), else 1 / 2 / 3.
 * zp: Nidhogg's Zero Power (null / NaN = unknown: round 1 unless armed).
 */
export function heartbeatRound(state, zp) {
  if (!state || state.permanent !== true || state.ascended === true || !PHASES_ON.has(state.phase)) return 0;
  if (state.ascArmedRound != null) return 3;
  const z = Number(zp);
  if (!Number.isFinite(z)) return 1;
  return z >= 6 ? 3 : z >= 5 ? 2 : 1;
}

/** The rate (bpm) for a round; r3S = seconds since `ascArmedRound` was first seen set on this client. */
export function bpmFor(round, r3S = 0) {
  const { BPM, RAMP_TO, RAMP_S } = HEARTBEAT;
  if (round === 1) return BPM[0];
  if (round === 2) return BPM[1];
  if (round === 3) {
    const k = Math.max(0, Math.min(1, (Number(r3S) || 0) / RAMP_S));
    return BPM[2] + (RAMP_TO - BPM[2]) * k;
  }
  return 0;
}

/**
 * The rate from the data every client has, per display frame: step(state, zp, nowS) -> { round, bpm }. The round moves
 * only when Zero Power / the state AE change (the Zero Trigger "Oath of Servitude" tick at a round's end: user ruling
 * 2026-12-12), never from the round number or turn order. Round 3's ramp clock starts when `ascArmedRound` is first
 * seen set (or set to a new round); round 3 by Zero Power alone (not armed) holds 84.
 */
export function makeRateTracker() {
  let armed = null, armedAt = null;
  return {
    reset() { armed = null; armedAt = null; },
    step(state, zp, nowS) {
      const round = heartbeatRound(state, zp);
      const a = round ? state.ascArmedRound : null;
      if (a == null) { armed = null; armedAt = null; }
      else if (a !== armed) { armed = a; armedAt = nowS; }
      return { round, bpm: bpmFor(round, armedAt == null ? 0 : nowS - armedAt) };
    },
  };
}

/** A ghost's life (s) for a beat period (s). */
export const ghostLife = (periodS) => Math.min(HEARTBEAT.LIFE_S, HEARTBEAT.LIFE_K * periodS);
const easeOut = (k) => 1 - (1 - k) ** 3;

/** The ghost `ageS` after its beat (the beat's period periodS): null (not alive) or { alpha, scale }. As the sketch. */
export function ghostAt(ageS, periodS) {
  const life = ghostLife(periodS);
  if (!(ageS >= 0) || !(life > 0) || ageS >= life) return null;
  const k = ageS / life;
  return { alpha: HEARTBEAT.A0 * Math.min(1, ageS / HEARTBEAT.FADE_IN_S) * (1 - k) ** 3, scale: 1 + (HEARTBEAT.S1 - 1) * easeOut(k) };
}

/**
 * The Oath's ONE strong beat (the sketch's scene 1, "rev 4e", approved 2026-12-12): 0.5 s after the 4th soul enters the
 * crystal, three ghosts (real colours, no tint, in front, sharp: no blur) start at 0 / 0.18 / 0.36 s, alpha 0.3 each,
 * scale 1.0 -> 2.2 over 1.3 s (cubic ease-out) while the alpha falls linearly to 0. With the strong heartbeat sound.
 * The soul entries before it have no beat. Played by nidhogg-oath-show.js through the crystal's hold (`ghosts`).
 */
export const OATH_BEAT = Object.freeze({
  AFTER_S: 0.5,                                  // after the last soul's entry
  STARTS: Object.freeze([0, 0.18, 0.36]),        // each ghost's start, s after the beat
  A0: 0.3, S1: 2.2, LIFE_S: 1.3,
  SOUND: "modules/fabula-ultima-companion/assets/sounds/heartbeat-strong.wav",
  SOUND_PEAK_S: 0.034,                           // its loudest moment, s into the file (measured: -3.0 dBFS at 0.034 s)
  SOUND_VOL: 0.9,
});
/** The Oath beat's ghosts `ageS` after the beat: one entry per ghost, null (not alive) or { alpha, scale }. */
export function oathBeatGhosts(ageS) {
  const { STARTS, A0, S1, LIFE_S } = OATH_BEAT;
  return STARTS.map((d) => {
    const u = ageS - d;
    if (!(u >= 0) || u >= LIFE_S) return null;
    const k = u / LIFE_S;
    return { alpha: A0 * (1 - k), scale: 1 + (S1 - 1) * easeOut(k) };
  });
}

/**
 * A beat clock: step(nowS, bpm) every display frame -> { beat: true on the frame a beat falls, age (s since the last
 * beat, null = none yet), period (that beat's period, s) }. The rate is taken AT EACH BEAT (user ruling 2026-12-12: a
 * Zero Power step finishes the current beat, the new rate starts from the next one): the interval already running keeps
 * the period it started with, so a rate change never jumps the phase or doubles a beat. A long gap (a hidden tab) gives
 * one beat, not a burst. bpm <= 0 stops it (reset()); the first beat falls FIRST_S after a (re)start.
 */
export function makeBeatClock() {
  let nextS = null, beatS = null, beatP = 0;
  const reset = () => { nextS = null; beatS = null; beatP = 0; };
  return {
    reset,
    step(nowS, bpm) {
      if (!(bpm > 0)) { reset(); return { beat: false, age: null, period: 0 }; }
      if (nextS == null) nextS = nowS + HEARTBEAT.FIRST_S;
      let beat = false;
      if (nowS >= nextS) {
        beat = true; beatS = nowS; beatP = 60 / bpm;   // this beat's period = the rate now, kept until the next beat
        nextS = Math.max(nextS + beatP, nowS + beatP * 0.5);   // on the grid; after a long gap, not a burst
      }
      return { beat, age: beatS == null ? null : nowS - beatS, period: beatP };
    },
  };
}
