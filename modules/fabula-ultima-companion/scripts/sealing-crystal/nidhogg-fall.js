// ============================================================================
// Nidhogg's fall → his crystal: the whole show on one clock (pure; no DOM, no
// Foundry). docs/nidhogg-boss-design.md §8b, mockup v15 FINAL
// (tools/nidhogg-fall-mockup/work/script.js SHOW + render()).
//
// Two kinds:
//   first  (30.488 s; the "stepped" first fall, user-approved 2026-12-08, the DEFAULT) — the first time the dragon falls:
//          the smoke covers the party too, black at 7.4, the party back 9.4–10.4, three red + green blips (10.4 / 12.9 /
//          14.4), the choir, the crystal in 12 NES-style steps (luma, crystal-stepfade.js) 18.419 → 28.311, one quick 3D
//          flash 28.7 shows the soul, the HUD comes back over the last 0.8 s, the Crystal Round goes on. No camera move.
//          Tables: COMBO / SHOW / BEATS / FALL_SFX .firstLong.
//   repeat (5.8 s)  — every later fall: mockup 3's blip without its glass shards;
//          the party stays, no camera move, the HUD stays.
//
//   The OLD first fall (20.6 s, mockup v15: camera centres the crystal unseen, the crystal fades in smoothly, flash 17.2,
//   HUD back 19.4–19.9) is kept as an escape hatch for comparison: globalThis.__fuFirstFallTrial = { style: "off" } on the
//   GM before the fall (firstFallTrial). Tables: COMBO / SHOW / BEATS / FALL_SFX .first (unchanged, hash-checked).
//   { style: "edges" } still gives the rejected edges-first steps on the long timing.
//
// fallState(kind, T[, trial]) is everything the show (nidhogg-fall-show.js) draws at
// time T; FALL_SFX the user's sound picks (§8b "Sound — RULED"). `trial` (historic name) = the first fall's variant:
// omitted = the default (stepped, luma), null = the old show, { style } = the stepped show in that style.
// ============================================================================

import { FALL } from "./fall-smoke.js";
import { BIRTH, COMBO, comboAt } from "./void-birth.js";

export { FALL, BIRTH, COMBO };
export const KINDS = Object.freeze(["first", "repeat"]);

/** The soul (the heart the blips beat at) above the crystal's feet, in effect px (seed 68: 18 + bot - soulY). */
export const SOUL_UP_FX = 117.2;

/** The first fall's camera, party and HUD (s). The later fall moves none of them. */
export const SHOW = Object.freeze({
  // the OLD first fall (hatch: { style: "off" })
  first: Object.freeze({ camIn: Object.freeze([7.5, 8.2]), camOut: Object.freeze([18.2, 19.4]), partyIn: Object.freeze([18.5, 19.4]),
    hudOut: Object.freeze([0.15, 0.6]), hudIn: Object.freeze([19.4, 19.9]), end: COMBO.first.end }),
  repeat: Object.freeze({ end: BIRTH.repeat.end }),
  // the first fall (the default since 2026-12-08; the long, stepped one). No camera move at all (camIn null); the party
  // is back before the crystal starts (fully on the first heartbeat); the HUD comes back over the last 0.8 s.
  firstLong: Object.freeze({ camIn: null, camOut: null, partyIn: Object.freeze([9.4, 10.4]),
    hudOut: Object.freeze([0.15, 0.6]), hudIn: Object.freeze([COMBO.firstLong.end - 0.8, COMBO.firstLong.end]), end: COMBO.firstLong.end }),
});

/** Named beats a rule can wait on (s). */
export const BEATS = Object.freeze({
  first: Object.freeze({ engulf: FALL.first.engulfFrom, black: FALL.first.settleTo, crystal: COMBO.first.fadeFrom, soul: COMBO.first.clearAt, end: SHOW.first.end }),
  repeat: Object.freeze({ engulf: FALL.repeat.engulfFrom, black: FALL.repeat.settleTo, crystal: BIRTH.repeat.blip, soul: BIRTH.repeat.blip, end: SHOW.repeat.end }),
  firstLong: Object.freeze({ engulf: FALL.first.engulfFrom, black: FALL.first.settleTo, crystal: COMBO.firstLong.steps[0], soul: COMBO.firstLong.clearAt, end: SHOW.firstLong.end }),
});

/**
 * The first fall's variant (the stepped fade was a trial until the user approved it, 2026-12-08; the name stayed).
 * The DEFAULT is the stepped first fall in `luma` steps. A client can pick another one before the fall starts:
 *   globalThis.__fuFirstFallTrial = { style: "off" }     the OLD 20.6 s first fall (escape hatch, for comparison)
 *   globalThis.__fuFirstFallTrial = { style: "edges" }   the rejected edges-first steps (long timing)
 *   delete globalThis.__fuFirstFallTrial                 the default again ({ style: "luma" } = the same)
 * -> { style: "luma" | "edges" } (the long, stepped first fall) | null (the old one). null in (the value as it travels in
 * the broadcast) stays null; anything unrecognised reads as the default. The GM's choice travels with the broadcast
 * (nidhogg-fall-show.js), so every client plays the GM's variant.
 */
export const TRIAL_STYLES = Object.freeze(["luma", "edges"]);
export const FIRST_FALL_STYLE = "luma";
export const FIRST_FALL_OFF = "off";
const DEFAULT_FIRST = Object.freeze({ style: FIRST_FALL_STYLE });
export function firstFallTrial(v = globalThis.__fuFirstFallTrial) {
  if (v === null) return null;
  const style = v && typeof v === "object" ? v.style : undefined;
  if (style === FIRST_FALL_OFF) return null;
  return { style: TRIAL_STYLES.includes(style) ? style : FIRST_FALL_STYLE };
}
/** The table key of a fall: "firstLong" (the first fall) | "first" (the old first fall, trial null) | "repeat". */
const keyOf = (kind, trial) => (kind === "first" ? (trial ? "firstLong" : "first") : "repeat");

/** A fall's length (s). trial omitted = the default first fall; null = the old one. */
export const fallEnd = (kind, trial = DEFAULT_FIRST) => SHOW[keyOf(kind, trial)].end;
/** The named beats of a fall (trial as fallEnd). */
export const fallBeats = (kind, trial = DEFAULT_FIRST) => BEATS[keyOf(kind, trial)];

/** The steps' pop: each step shows one level brighter for this long (2 frames at 60 fps; the painter's grid is 60 Hz). */
export const STEP_POP_S = 2 / 60 - 1e-6;

const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const ease2 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const span = (T, [a, b]) => ease2((T - a) / (b - a));

/**
 * Everything drawn at time T (s into the fall) of `kind`:
 *   smoke      — the smoke layer is drawn (the arena is drawn exactly as long: it once blinked back for 0.1 s)
 *   smokeOver  — the smoke is drawn OVER the party (first fall: it covers them too)
 *   arenaBlack — the arena is gone (pitch black from the smoke's settle on; the Crystal Round stays black)
 *   party      — the party + summons alpha (first fall: hidden under the black, back 18.5–19.4)
 *   hud        — the HUD's opacity (first fall: out 0.15–0.6, back 19.4–19.9)
 *   cam        — 0 = the battle framing, 1 = the crystal centred (first fall only)
 *   crystal    — null, or { alpha, reveal, opaque, sweep, flameK, scale (about the soul), hitAge (s, null = no hit),
 *                debris, stepFade? (the stepped first fall: { step 1..12, pop 0|1, style }) } for the crystal host
 *   void       — null, or { birth: the void-birth plan, k: its light } for the heart's effect layer
 *   swell      — the soft light as the soul shows (first fall)
 *   screenFlash — the blip's screen flash alpha (later fall)
 *   done       — the battle can go on (the Crystal Round)
 *   trial      — (the stepped first fall only) its style
 * trial: omitted = the default first fall (stepped, luma); null = the old first fall; { style } = stepped in that style.
 */
export function fallState(kind, T, trial = DEFAULT_FIRST) {
  const first = kind === "first", P = FALL[first ? "first" : "repeat"];
  const out = { kind: first ? "first" : "repeat", T, smoke: T < P.settleTo, smokeOver: first, arenaBlack: T >= P.settleTo,
    party: 1, hud: 1, cam: 0, crystal: null, void: null, swell: 0, screenFlash: 0, done: T >= fallEnd(kind, first ? trial : null) };
  if (first && trial) {
    // the first fall (stepped; firstFallTrial): no camera move; the crystal in 12 steps, whole (alpha 1, reveal 1: no smooth unveil
    // of its own), each step a level of crystal-stepfade.js, popped one level brighter for its first 2 frames
    const S = SHOW.firstLong, C = COMBO.firstLong, K = comboAt(T, C);
    out.trial = trial.style;
    out.party = T < P.settleTo ? 1 : span(T, S.partyIn);
    out.hud = clamp01(1 - span(T, S.hudOut) + span(T, S.hudIn));
    if (K.step > 0) out.crystal = { alpha: 1, reveal: 1, opaque: K.opaque, sweep: K.sweep, flameK: 1 + 0.6 * K.flare + 0.4 * K.swell, scale: 1, hitAge: null, debris: true,
      stepFade: { step: K.step, pop: K.age < STEP_POP_S ? 1 : 0, style: trial.style } };
    if (T >= C.beats[0]) out.void = { birth: C.birth, k: 1 - K.fade };
    out.swell = K.swell;
    return out;
  }
  if (first) {
    // the OLD first fall (trial null: the { style: "off" } hatch)
    const S = SHOW.first, C = COMBO.first, K = comboAt(T, C);
    out.cam = span(T, S.camIn) * (1 - span(T, S.camOut));
    out.party = T < P.settleTo ? 1 : span(T, S.partyIn);
    out.hud = clamp01(1 - span(T, S.hudOut) + span(T, S.hudIn));
    if (K.on) out.crystal = { alpha: Math.min(1, K.fade * 4), reveal: K.fade, opaque: K.opaque, sweep: K.sweep, flameK: 1 + 0.6 * K.flare + 0.4 * K.swell, scale: 1, hitAge: null, debris: true };
    if (T >= C.beats[0]) out.void = { birth: C.birth, k: 1 - K.fade };
    out.swell = K.swell;
    return out;
  }
  const B = BIRTH.repeat;
  if (T >= B.blip) {
    // the pop: 1.14 → 0.97 → 1, a white frame for 0.05 s, the hit's shake (no shards)
    const f = T - B.blip, s = f < 0.05 ? 1.14 : f < 0.16 ? 1.14 - 0.17 * ((f - 0.05) / 0.11) : f < 0.32 ? 0.97 + 0.03 * ((f - 0.16) / 0.16) : 1;
    out.crystal = { alpha: 1, reveal: 1, opaque: 0, sweep: null, flameK: 1, scale: s, hitAge: Math.max(0, f - 0.05), debris: false };
    if (f < 0.35) out.screenFlash = f < 0.05 ? B.flash : B.flash * Math.pow(1 - (f - 0.05) / 0.3, 2);
  }
  if (T >= B.sparkAt) out.void = { birth: B, k: 1 };
  return out;
}

/* ── Sound: the user's picks (2026-11-11/12, §8b). A one-shot starts at beat − peak (shared/sfx-cues.js). ── */

const C1 = COMBO.first;
export const FALL_SFX = Object.freeze({
  first: Object.freeze([
    { beat: FALL.first.flash, file: "Soundboard/Magic3.ogg", vol: 0.5, peak: 0.05, label: "his soul's light gathers" },
    { beat: FALL.first.flash, file: "Flash.mp3", vol: 0.55, peak: 0.5, label: "the white flash" },
    ...C1.beats.map((b, i) => ({ beat: b, file: "Soundboard/Blind.ogg", vol: 0.5, peak: 0.15, label: `blip ${i + 1}` })),
    { beat: C1.sweepAt + 0.15, file: "Soundboard/Wind1.ogg", vol: 0.55, peak: 0.4, label: "the flash passes through" },
    { beat: C1.clearAt + 0.05, file: "Soundboard/Fire1.ogg", vol: 0.5, peak: 0.35, label: "his soul shows" },
  ]),
  repeat: Object.freeze([
    { beat: FALL.repeat.flash, file: "Soundboard/Magic3.ogg", vol: 0.5, peak: 0.05, label: "his soul's light gathers" },
    { beat: FALL.repeat.flash, file: "Flash.mp3", vol: 0.55, peak: 0.5, label: "the white flash" },
    { beat: 3.95, file: "Soundboard/Magic2.ogg", vol: 0.45, peak: 0.6, label: "red motes gather" },
    { beat: BIRTH.repeat.blip, file: "Soundboard/Ice2.ogg", vol: 0.5, peak: 0, label: "the crystal pops in" },
  ]),
  // the (long, stepped) first fall: the same picks, the flash's two on its later sweep (no new sound for the steps);
  // `first` above is the old first fall's (hatch)
  firstLong: Object.freeze([
    { beat: FALL.first.flash, file: "Soundboard/Magic3.ogg", vol: 0.5, peak: 0.05, label: "his soul's light gathers" },
    { beat: FALL.first.flash, file: "Flash.mp3", vol: 0.55, peak: 0.5, label: "the white flash" },
    ...COMBO.firstLong.beats.map((b, i) => ({ beat: b, file: "Soundboard/Blind.ogg", vol: 0.5, peak: 0.15, label: `blip ${i + 1}` })),
    { beat: COMBO.firstLong.sweepAt + 0.15, file: "Soundboard/Wind1.ogg", vol: 0.55, peak: 0.4, label: "the flash passes through" },
    { beat: COMBO.firstLong.clearAt + 0.05, file: "Soundboard/Fire1.ogg", vol: 0.5, peak: 0.35, label: "his soul shows" },
  ]),
});
/** A fall's one-shots (trial as fallEnd). */
export const fallSfx = (kind, trial = DEFAULT_FIRST) => FALL_SFX[keyOf(kind, trial)];
/** The smoke swallows everything: a BED (fade in 0.8 s, loops, fades out over its last 1.2 s). */
export const FALL_BED = Object.freeze({
  first: Object.freeze({ from: 2.8, to: 7.4, file: "BGS/Darkness.ogg", vol: 0.5, fadeIn: 0.8, fadeOut: 1.2 }),
  repeat: Object.freeze({ from: 1.0, to: 3.25, file: "BGS/Darkness.ogg", vol: 0.5, fadeIn: 0.8, fadeOut: 1.2 }),
});
/** The bed's volume at T (0 outside it). */
export function bedVolume(bed, T) {
  if (!bed || T < bed.from || T >= bed.to) return 0;
  return bed.vol * Math.min(1, (T - bed.from) / bed.fadeIn) * Math.min(1, (bed.to - T) / bed.fadeOut);
}
