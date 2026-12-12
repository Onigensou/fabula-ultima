// ============================================================================
// Oath of Servitude: the clock (pure; no Foundry globals, importable in Node).
//
// The beat table and times are copied from tools/handoffs/oath-storyboard/motion-src.js (BEATS / T, revision 4);
// later timing changes land HERE only. nidhogg-oath-show.js puts it on the canvas; this file only answers
// "what is true at second t":
//
//   oathBeats()  -> the GM-side RULE beats { down, hidden, reveal, black, eyes, drink, end } (seconds)
//   oathState(t) -> the values the pictures are drawn from (see its doc)
//
// Plain data-driven: later packages may add fields to oathState; never remove one.
// ============================================================================

/** The sketch's beats (id, name, [from, to]) in seconds. Contiguous: each starts where the last ended. */
export const OATH_BEATS = Object.freeze([
  { id: "ui", n: "0 UI out", a: 0, b: 0.5 },
  { id: "form", n: "1 Key 1: fragments form", a: 0.5, b: 3.0 },
  { id: "roar", n: "2 The roar", a: 3.0, b: 3.8 },
  { id: "hang", n: "3a Orbs hang", a: 3.8, b: 4.3 },
  { id: "shoot", n: "3b Orbs shoot off", a: 4.3, b: 4.6 },
  { id: "empty", n: "3c Empty beat", a: 4.6, b: 4.8 },
  { id: "whip", n: "3d Camera whip", a: 4.8, b: 5.2 },
  { id: "speed", n: "3e Key 2: speed field", a: 5.2, b: 6.0 },
  { id: "swing", n: "3f Swing to chase view", a: 6.0, b: 7.0 },
  { id: "incoming", n: "4 Key 3.1: incoming", a: 7.0, b: 7.4 },
  { id: "entry", n: "5 Key 3.2: entry", a: 7.4, b: 7.8 },
  { id: "dizzy", n: "6 Key 4: dizzy", a: 7.8, b: 10.4 },
  { id: "black", n: "7 Black", a: 10.4, b: 15.4 },
  { id: "eyes", n: "8 Key 5: eyes open", a: 15.4, b: 17.9 },
  { id: "hold", n: "9 Hold", a: 17.9, b: 19.3 },
  { id: "push", n: "10a Push-in on Keren", a: 19.3, b: 20.9 },
  { id: "track", n: "10b Close tracking", a: 20.9, b: 26.0 },
  { id: "pan", n: "10c Pan ahead: Crystal", a: 26.0, b: 27.5 },
  { id: "drink", n: "11 Key 6.2: Crystal drinks", a: 27.5, b: 29.1 },
  { id: "back", n: "12 Key 6.3: back to battle", a: 29.1, b: 31.6 },
]);

/** Total length of the show (seconds). */
export const OATH_END = 31.6;

/** Fine timings (seconds), the sketch's T. */
export const OATH_T = Object.freeze({
  hudOut: [0, 0.5], pan1: [0.5, 3.0], fragStart: 0.9, fragGap: 0.35, fragDur: 0.9,
  collapse: [3.0, 3.4], roarShake: [3.0, 3.8], hang: [3.8, 4.3], shoot: 4.3, shootGap: 0.06, whip: [4.8, 5.2], whipBlend: [5.0, 5.2],
  speedField: [5.2, 6.4], pan: [6.4, 7.0],
  orbStart: 6.7, orbGap: 0.07, orbTravel: 0.5,
  entryLen: 0.4, blurFrom: 7.0 /* orb hit 1: the dizzy blur starts here, not at 7.8 */, dizzy: [7.8, 10.4], colorSplitFrom: 8.6,
  lidsDizzy: Object.freeze([[8.6, 0], [9.0, 0.35], [9.25, 0.1], [9.6, 0.55], [9.9, 0.25], [10.4, 1.05]]),
  lidsOpen: Object.freeze([[15.4, 1.05], [15.9, 0.55], [16.3, 0.95], [17.0, 0.05], [17.4, 0]]),
  blurOpen: [15.8, 17.7], leanDecay: [16.4, 17.9],
  push: [19.3, 20.9], form: [19.0, 20.3], leave: 20.3, ramp: 1.2, swap: 26.0, reveal: [26.0, 27.5], arrive1: 27.8,
  depthIn: [21.3, 22.3], depthOut: [25.7, 26.0], otherIn: [26.1, 26.8], back: [29.1, 31.6], hudIn: [29.6, 31.2], swell: [27.9, 29.1],
});
/**
 * (oath-v5-fix) A REAL fragment hands over to its look-alike over the collapse's first FRAG_SWAP_COL (fragCollapse 0..this,
 * ~3.0-3.07 s, about 4 frames): its mesh fades out as the look-alike's sprite fades in (the real one is drawn under the
 * scene's haze, the look-alike over it: a cut showed as a contrast step) while the look-alike holds still (it collapses on
 * the rest: one moving over the fading mesh ghosted at 0.2); the real fire stays on until then (the look-alike's fire,
 * the same loop on the same clock, lies exactly over it), then goes off and its soft lights fade.
 * (oath-v7) 0 = a HARD CUT on the collapse's first frame: the 0.08 cross-fade still ghosted in game (a double body on
 * Keren and Zarg at D 3.07, v7-r1 crops); the fire is continuous either way.
 */
export const FRAG_SWAP_COL = 0;
const T = OATH_T;

/** The four heroes, in the sketch's order (the show maps these to the real party). */
export const OATH_HEROES = Object.freeze(["hina", "keren", "blanche", "zarg"]);
/** The hero whose chain the camera follows (Keren). */
export const OATH_FOLLOW = 1;

/** Hit-stop at the first strike: the later hits are shifted by it (the sketch's FRZ). */
export const OATH_HITSTOP = 0.06;
/** When orb i strikes its hero (seconds): 7.0 / 7.15 / 7.24 / 7.33 (rev 4). */
export const OATH_HITS = Object.freeze([7.0, 7.09, 7.18, 7.27].map((h, i) => +(i ? h + OATH_HITSTOP : h).toFixed(3)));

/** Rule beats (GM side): down and hidden shortly after full black, reveal shortly before the eyes open. */
const RULE = Object.freeze({ down: 10.6, hidden: 10.6, reveal: 14.8 });

/** Seconds the GM's rules wait for: { down, hidden, reveal, black, eyes, drink, end }. */
export function oathBeats() {
  return { down: RULE.down, hidden: RULE.hidden, reveal: RULE.reveal, black: T.dizzy[1], eyes: T.lidsOpen[0][0], drink: T.arrive1, end: OATH_END };
}

/* ── helpers ───────────────────────────────────────────────────────────── */
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);
const eio = (t, a, b) => ease(prog(t, a, b));
const lerp = (a, b, k) => a + (b - a) * k;
/** Keyframes [[t, v], ...] eased between; clamped outside. */
function kf(t, pts) {
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], ease(prog(t, pts[i - 1][0], pts[i][0])));
  return pts[pts.length - 1][1];
}
/** The beat t is in (the last one past the end). */
export function oathBeatAt(t) {
  let b = OATH_BEATS[0];
  for (const e of OATH_BEATS) if (t >= e.a) b = e;
  return b;
}
/** The followed pulse's place along its chain (0 = Keren's chest, 1 = the Crystal's core), seconds -> 0..1.
 *  Approximate (the sketch moves it in pixels): it leaves at T.leave on the sketch's ramp, is about 0.6 of the way at
 *  the swap, then speeds up to arrive at T.arrive1. */
const AT_SWAP = 0.6;
function pulsePos(t) {
  if (t <= T.leave) return 0;
  if (t < T.swap) {
    const D = T.ramp, x = prog(t, T.leave, T.leave + D);
    const s = (x < 1 ? D * (x * x * x - x * x * x * x / 2) : D / 2 + (t - T.leave - D));   // the sketch's sAt shape
    const sSwap = D / 2 + (T.swap - T.leave - D);
    return AT_SWAP * s / sSwap;
  }
  const u = prog(t, T.swap, T.arrive1);
  return lerp(AT_SWAP, 1, 0.35 * u + 0.65 * u * u);
}

/**
 * Everything true at show second t (seconds, clamped to 0..OATH_END):
 *   t, beat (id), beatK (0..1 inside it)
 *   hud        0..1   the HUD's level (1 at 0 and at the end, 0 between)
 *   cam        { phase: beat id, k: 0..1 in it, whip: 0..1, push: 0..1, pan: 0..1 (the Crystal), back: 0..1 }
 *   frag[4]    0..1   fragment i's form progress; fragCollapse 0..1 (3.0-3.4)
 *   orb[4]     { phase: "none"|"collapse"|"hang"|"flight"|"hit"|"gone", k: 0..1 in the phase }
 *   speed      { on, k: 0..1 over 5.2-7.8, swing: 0..1 (side view -> chase view) }
 *   hitAge[4]  seconds since hero i was hit (negative before); hitFlash: index being struck now or -1
 *   dizzy      0..1 strength (7.8-10.4, else 0); split: colour split 0..1; blur: 0..1 (eyes opening, 1 = blurred)
 *   lid        0..1 eyelid CLOSURE (the sketch's value, clamped); eyes = 1 - lid (openness)
 *   black      0 or 1  (1 over the whole black window 10.4-15.4)
 *   bodies     0..1   soul-body presence (the PC meshes swapped for flame bodies: from the black, out through the pull-back)
 *   chains     0..1   the four chains' presence (from the eyes opening, fading in the pull-back)
 *   depth      0..1   the three other chains out of focus (21.3-26.0); other: 0..1 they appear (26.1-26.8)
 *   pulseForm  0..1   the followed pulse forming at the chest (19.0-20.3)
 *   pulse      0..1   the followed pulse's place along its chain (0 chest, 1 Crystal core)
 *   crystal    0..1   the Crystal's pan-in (26.0-27.5)
 *   swell      0..1   the Crystal's swell (27.9-29.1)
 *   shake      0..1   screen shake strength (roar 3.0-3.8)
 *   done       true from the end
 */
export function oathState(tIn) {
  const t = clamp(Number(tIn) || 0, 0, OATH_END), b = oathBeatAt(t);
  const beatK = prog(t, b.a, b.b);
  const black = t >= T.dizzy[1] && t < T.lidsOpen[0][0] ? 1 : 0;
  const lidRaw = t < T.lidsOpen[0][0] ? kf(t, T.lidsDizzy) : kf(t, T.lidsOpen);
  const lid = clamp(lidRaw, 0, 1);

  const frag = OATH_HEROES.map((_, i) => { const s0 = T.fragStart + T.fragGap * i; return eio(t, s0, s0 + T.fragDur); });
  const fragCollapse = eio(t, ...T.collapse);

  const orb = OATH_HEROES.map((_, i) => {
    const shootAt = T.shoot + T.shootGap * i, hit = OATH_HITS[i];
    if (t < T.collapse[0]) return { phase: "none", k: 0 };
    if (t < T.hang[0]) return { phase: "collapse", k: prog(t, T.collapse[0], T.hang[0]) };
    if (t < shootAt) return { phase: "hang", k: prog(t, T.hang[0], shootAt) };
    if (t < hit) return { phase: "flight", k: prog(t, shootAt, hit) };
    if (t < hit + T.entryLen) return { phase: "hit", k: prog(t, hit, hit + T.entryLen) };
    return { phase: "gone", k: 1 };
  });
  const hitAge = OATH_HITS.map((h) => +(t - h).toFixed(4));
  const hitFlash = hitAge.findIndex((a) => a >= 0 && a < 0.055);

  const hud = t < T.hudIn[0] ? 1 - eio(t, ...T.hudOut) : eio(t, ...T.hudIn);
  const backK = eio(t, ...T.back);

  return {
    t, beat: b.id, beatK,
    hud,
    cam: { phase: b.id, k: beatK, whip: prog(t, ...T.whip), push: eio(t, ...T.push), pan: eio(t, ...T.reveal), back: backK },
    frag, fragCollapse, orb,
    speed: { on: t >= T.speedField[0] && t < 7.8, k: prog(t, 5.2, 7.8), swing: eio(t, 6.0, 7.0) },
    hitAge, hitFlash,
    dizzy: t >= T.dizzy[0] && t < T.dizzy[1] ? prog(t, ...T.dizzy) : 0,
    split: t >= T.dizzy[0] && t < T.dizzy[1] ? prog(t, T.colorSplitFrom, T.dizzy[1]) : 0,
    blur: t < T.lidsOpen[0][0] ? 0 : 1 - eio(t, ...T.blurOpen),
    lid, eyes: 1 - lid,
    black,
    bodies: t < T.dizzy[1] ? 0 : 1 - backK,
    chains: t < T.lidsOpen[0][0] ? 0 : 1 - backK,
    depth: eio(t, ...T.depthIn) * (1 - eio(t, ...T.depthOut)), other: eio(t, ...T.otherIn),
    pulseForm: eio(t, ...T.form),
    pulse: pulsePos(t),
    crystal: eio(t, ...T.reveal),
    swell: eio(t, ...T.swell),
    shake: t >= T.roarShake[0] && t < T.roarShake[1] ? Math.sin(Math.PI * prog(t, ...T.roarShake)) : 0,
    done: t >= OATH_END,
  };
}
