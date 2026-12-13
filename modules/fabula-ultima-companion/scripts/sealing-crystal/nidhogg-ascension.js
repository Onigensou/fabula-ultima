// ============================================================================
// The Dragon King's Ascension (Nidhogg's Zero Power, the show that ends the fight in defeat): the CLOCK and the beat
// table. Pure (no DOM, no Foundry): nidhogg-ascension-show.js puts it on the canvas; timing changes land HERE only.
//
// Gate 3a (camera blockout, 2026-12-12), from the approved sketch (tools/handoffs/ascension-sketch.md) + the user's notes
// (no fragments; the camera lands BEHIND THE PARTY before the white spreads; his eyes seen behind the crystal; the text
// fades away at the end):
// v2 (2026-12-12, the user's blockout answers: all four heroes in frame; their BACKS = black silhouettes, mirrored):
//   0.0-0.6   battle framing, the HUD fades out
//   0.6-4.2   ONE smooth move round to a wide shot behind the party (all four in frame, the Crystal centred beyond them)
//             the heroes darken to black silhouettes over move 0.22-0.48 and are mirrored at 0.5 (fully black, the
//             camera side-on to them, the void behind: nothing to see flip); the Crystal's rim light comes up after
//   4.3-5.8   his eyes open in the black above / behind the Crystal and HOLD (the Crystal only faintly lit: the white
//             has not spread yet)
//   5.8-7.4   the white spreads (glow, rays, a slight lens push that keeps all four in); the eyes are swallowed 6.2-7.2
//   7.4-9.2   four HARD cuts: each hero's face (reverse shot), 0.45 s each, party order (no hold on the last)
// v3 (2026-12-12, the user on the v2 blockout: "after the 4 player quick cut, have the last cut to the player looking
// toward the crystal as the last cut before the white light fill the scene"):
//   9.2-10.0  a FIFTH hard cut: back behind the party (the push-end shot), the four heroes black silhouettes (rim lit,
//             mirrored backs) looking at the Crystal, blazing white beyond them; the small shake holds
//  10.0-11.2  the white FILLS the scene from the Crystal's soul (a disc growing outward over the silhouettes, swallowing
//             them; the full-screen plate only finishes it, over its last 0.24 s); the shake decays into it
//  11.2-12.8  white; 12.8-14.6 white -> black
// Text v2 (2026-12-13, the user: four centred lines, one at a time, then the text BURNS away, bottom-left -> top-right):
//  14.8-15.8 line 1 fades in · 17.3-18.3 line 2 · (line 3 = an empty spacer) · 20.3-21.3 line 4 ("...for eternity.")
//  21.3-25.8 the hold (the old 1.8 s reading hold + a few seconds) · 25.8-27.5 the soul-green fire eats the text, one
//  CHARACTER at a time (per-character burn, 2026-12-13: each glyph burns on its own 0.7 s clock; the ignition spreads
//  bottom-left -> top-right over 1.0 s, so many glyphs burn at once; ascension-text.js ASC_CHAR_BURN) · 27.5-28.0 black
// Gate 4 (detail, 2026-12-12; beats unchanged): ascState adds the light (haloR: one growth that never resets across the
// cuts; flood; cracks; rimFlare / heroWhite), ascSfx = the roar only (11.35), ascBeats adds fill + roar.
// ============================================================================

export const ASC_END = 28.0;
export const ASC_T = Object.freeze({
  hudOut: [0.0, 0.6],
  move: [0.6, 4.2],
  backs: [0.22, 0.48],   // in MOVE units (0..1 of the swing): the silhouette tint ramp; flip at backFlip
  backFlip: 0.5,
  rim: [0.5, 0.8],       // in MOVE units: the Crystal's rim light on the silhouettes
  push: [5.8, 7.4],
  shake: [5.0, 7.4],
  eyesIn: [4.3, 4.7],
  eyesOut: [6.2, 7.2],
  glow: [5.8, 7.4],      // the white spreading; before it the Crystal holds a faint glow (ASC_GLOW_PRE)
  rays: [5.8, 7.4],
  cuts: Object.freeze({ start: 7.4, len: 0.45, n: 4 }),
  partyCut: [9.2, 10.0],  // v3: the hard cut back behind the party (starts where the face cuts end), held
  toWhite: [10.0, 11.2],  // the white fills the scene from the Crystal (radial); the plate finishes it
  white: [11.2, 12.8],
  toBlack: [12.8, 14.6],
  lines: Object.freeze([[14.8, 15.8], [17.3, 18.3], [20.3, 21.3]]),   // fade-in windows of the text lines 1, 2, 4 (3 = the spacer)
  burn: [25.8, 27.5],    // the per-character burn (linear 0..1 = spread 1.0 + charBurn 0.7 s: ascension-text.js ASC_CHAR_BURN)
});
/** The closing text (text v2): four centred lines, the third an empty spacer; ascState().lines are the alphas of the
 *  NON-EMPTY lines in order. (The chat line keeps the single sentence: boss-cycle.js ASCENSION_TEXT.) */
export const ASC_TEXT_LINES = Object.freeze(["The heroes succumb to the power of the dragon king.", "Now their soul is bound to their servitude...", "", "...for eternity."]);
/** Shake amplitudes, screen px: rising over ASC_T.shake to `peak`; `cut` through the cuts + the party cut; decays over the fill. */
export const ASC_SHAKE = Object.freeze({ peak: 9, cut: 4 });
/** The Crystal's glow before the white spreads (0..1 of the full white), reached by the landing. */
export const ASC_GLOW_PRE = 0.14;
/**
 * Gate 4 (detail, 2026-12-12): the white's LIGHT, one continuous growth from the landing to the full white (the user on
 * v3: "The expanding light reset after the cut (it should continue from before the players cuts)").
 *   haloR: the halo's radius (x screen height): 0.05 + 0.9 glow^2 to 0.95 at 7.4 (as v3), then still growing through the
 *          face cuts (unseen) and the party cut (+cutGrow by 10.0), then +fillGrow over the fill. Never shrinks.
 *   flood: the solid white out of the soul, 0..1 of its way to the far corner: reaches it at `floodFull` of the fill
 *          (BEHIND the heroes: the heroes stay black in front of it, then are swallowed by heroWhite)
 *   cracks: how many crack sets the Crystal shows (0..crackMax, fractional = the next set drawing in) as the white spreads
 *          (3.6: the death's set only 60 % drawn: its full set cost the Crystal's worker ~+10 ms a paint)
 *   rimFlare / heroWhite: the silhouettes' rims flare white, then the white swallows them (the show staggers both per
 *          hero by the flood front; these are the floors that make every one white by heroWhite[1])
 */
export const ASC_LIGHT = Object.freeze({ haloEnd: 0.95, cutGrow: 0.35, fillGrow: 1.2, floodFull: 0.8, cracks: [0.14, 0.75], crackMax: 3.6, rimFlare: [10.3, 10.85], heroWhite: [10.8, 11.15] });
/** The sound: the roar ONLY (the user, 2026-12-12: "remove the laugh (keep the roar). Remove the quick cut SFX and the
 *  charge up SFX"). The sketch roars 0.15 s into the full white (10.15 after 10.0): here white[0] + 0.15. */
export const ASC_ROAR_AFTER_WHITE = 0.15;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, [a, b]) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);
const eio = (t, w) => ease(prog(t, w));

/** The beat name at time t (status / rig labels). */
export function ascBeatAt(t) {
  const T = ASC_T, cutEnd = T.partyCut[0];   // the face cuts end where the party cut starts (not start + len x n: 9.200000000000001)
  if (t < T.hudOut[1]) return "hud-out";
  if (t < T.move[1]) return "swing";
  if (t < T.glow[0]) return "eyes";
  if (t < T.push[1]) return "white-spreads";
  if (t < cutEnd) return "cuts";
  if (t < T.toWhite[0]) return "party-cut";
  if (t < T.toWhite[1]) return "to-white";
  if (t < T.white[1]) return "white";
  if (t < T.toBlack[1]) return "to-black";
  if (t < ASC_END) return "text";
  return "end";
}

/**
 * The show's state at time t (s):
 *  hud 1..0 · move 0..1 (eased: the camera's travel round to behind the party) · push 0..1 (eased) · shake px
 *  backs 0..1 (the heroes' silhouette tint) · flip (mirrored: we see their backs) · rim 0..1 (the Crystal's rim light)
 *  eyes 0..1 (their visibility) · eyeS: seconds into the opening's drawEyes (opened, then HELD mid-hold)
 *  glow 0..1 (the Crystal's white) · rays 0..1 · cut -1 | 0..3 (the face cut on screen), cutAge s
 *  party (the party cut on screen: behind the party, through the fill), partyAge s · fill 0..1 (the white growing out of
 *  the Crystal's soul) · sil (the silhouette filter is drawn: backs on, no face card over them, the plate not full)
 *  plate { alpha, lum } (full-screen: white 255 .. black 0) · lines [a1, a2, a4] 0..1 (each line's eased fade-in; the
 *  spacer line has none) · burn 0..1 (the burn front, linear over ASC_T.burn) · text 0..1 (1 while any line shows and the
 *  burn is not over: older readers / status)
 */
export function ascState(t) {
  t = Math.max(0, Number(t) || 0);
  const T = ASC_T, c = T.cuts, cutEnd = T.partyCut[0];
  const hud = 1 - eio(t, T.hudOut);
  const move = eio(t, T.move), push = eio(t, T.push);
  // the backs follow the camera's travel (not the clock): dark before the camera is side-on, flipped once fully black
  const backs = ease(prog(move, T.backs)), flip = move >= T.backFlip, rim = ease(prog(move, T.rim));
  let shake = 0;
  if (t >= T.shake[0] && t < T.shake[1]) shake = ASC_SHAKE.peak * Math.pow(prog(t, T.shake), 1.6);
  else if (t >= c.start && t < T.toWhite[0]) shake = ASC_SHAKE.cut;
  else if (t >= T.toWhite[0] && t < T.toWhite[1]) shake = ASC_SHAKE.cut * (1 - prog(t, T.toWhite));
  const eyes = t < T.eyesOut[0] ? (t >= T.eyesIn[0] ? 1 : 0) : 1 - eio(t, T.eyesOut);
  // drawEyes' own clock: the open (0.4 s) runs from eyesIn[0]; held inside its hold (before 1.75 s, where it recedes)
  const eyeS = t < T.eyesIn[0] ? -1 : Math.min(1.5, t - T.eyesIn[0]);
  const glow = t >= c.start ? 1 : t < T.glow[0] ? ASC_GLOW_PRE * prog(t, [T.move[0], T.move[1]]) : ASC_GLOW_PRE + (1 - ASC_GLOW_PRE) * Math.pow(prog(t, T.glow), 1.3);
  const rays = t < c.start ? eio(t, T.rays) : 0;
  let cut = -1, cutAge = 0;
  if (t >= c.start && t < cutEnd) { cut = Math.min(c.n - 1, Math.floor((t - c.start) / c.len)); cutAge = t - c.start - cut * c.len; }
  const party = t >= T.partyCut[0] && t < T.toWhite[1], partyAge = party ? t - T.partyCut[0] : 0;
  const fill = t < T.toWhite[0] ? 0 : eio(t, T.toWhite);
  // the plate only finishes the fill (its last 20 %): the white is the disc out of the Crystal, not a flat fade
  let plate = { alpha: 0, lum: 255 };
  if (t >= T.toWhite[0] && t < T.toWhite[1]) plate = { alpha: eio(t, [T.toWhite[1] - 0.2 * (T.toWhite[1] - T.toWhite[0]), T.toWhite[1]]), lum: 255 };
  else if (t >= T.toWhite[1]) plate = { alpha: 1, lum: Math.round(255 * (1 - eio(t, T.toBlack))) };
  const lines = T.lines.map((w) => eio(t, w)), burn = prog(t, T.burn);
  const text = Math.max(...lines) * (burn < 1 ? 1 : 0);
  const sil = backs > 0.001 && cut < 0 && plate.alpha < 1;
  // the light (gate 4): one growth, never reset by the cuts
  const LT = ASC_LIGHT;
  const haloR = t < c.start ? 0.05 + 0.9 * glow * glow
    : t < T.toWhite[0] ? LT.haloEnd + LT.cutGrow * prog(t, [c.start, T.toWhite[0]])
    : LT.haloEnd + LT.cutGrow + LT.fillGrow * fill;
  const flood = clamp(fill / LT.floodFull);
  const cracks = LT.crackMax * prog(glow, LT.cracks);
  const rimFlare = eio(t, LT.rimFlare), heroWhite = eio(t, LT.heroWhite);
  return { t, beat: ascBeatAt(t), hud, move, push, shake, backs, flip, rim, eyes, eyeS, glow, rays, cut, cutAge, cutEnd, party, partyAge, fill, sil, plate, lines, burn, text, haloR, flood, cracks, rimFlare, heroWhite };
}

/** The show's sound cues (sfx-cues.js shape): the roar only, Monster5 + Growl both at 0.85 (the sketch's mix 1.0 / 0.55). */
export function ascSfx() {
  const at = ASC_T.white[0] + ASC_ROAR_AFTER_WHITE;
  return [
    { beat: at, file: "Soundboard/Monster5.ogg", vol: 0.85, peak: 0, rate: 0.85, label: "the Dragon King roars in the white" },
    { beat: at, file: "Soundboard/Growl.ogg", vol: 0.47, peak: 0, rate: 0.85, label: "under the roar" },
  ];
}

/** The beats a caller times against (rules: none wait on it; the loss follows the end). */
export function ascBeats() {
  const c = ASC_T.cuts;
  // roar: the show's only sound (ascSfx). The defeat music's drain (adaptive-bgm, another step) times against these:
  // it should be SILENT by `white` (the sketch cut its choir at full white, then the roar rang in silence)
  return { swing: ASC_T.move[0], behind: ASC_T.move[1], eyes: ASC_T.eyesIn[0], spread: ASC_T.glow[0], cuts: c.start, partyCut: ASC_T.partyCut[0], fill: ASC_T.toWhite[0], white: ASC_T.toWhite[1], roar: +(ASC_T.white[0] + ASC_ROAR_AFTER_WHITE).toFixed(3), black: ASC_T.toBlack[1], end: ASC_END, cutTimes: Array.from({ length: c.n }, (_, i) => +(c.start + i * c.len).toFixed(3)) };
}

/**
 * The silhouette filter's fragment shader (WebGL1 / PIXI v7 filter): mixes the sprite toward black by uK (alpha kept),
 * with a rim of uRimCol on its edges (all round x 0.45, plus the edge facing uDir, screen px toward the light) x uRim.
 * inputSize is ALSO declared (highp) by PIXI's default filter vertex: declaring it mediump here failed the LINK
 * ("Could not initialize shader", v2 run2) and the filtered token drew nothing at all (v2 run1).
 */
// Gate 4: the rim reads the BODY only. The heroes' art carries a painted ground-shadow ellipse (alpha ~0.24-0.37, the
// older art convention, sprite-shadow-renderer.js) and soft inner pixels; v2/v3 rimmed those too (an outlined ellipse
// at every hero's feet). Body = smoothstep(BODY_A) of alpha: below it a pixel is plain dark (alpha kept), never rimmed.
// uRimW widens the rim (the flare before the white swallows them); uWhite turns the whole silhouette white (alpha kept).
export const SIL_BODY_A = Object.freeze([0.45, 0.7]);
export const SILHOUETTE_FRAG = `
precision mediump float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;
uniform highp vec4 inputClamp;
uniform float uK;
uniform float uRim;
uniform float uRimW;
uniform float uWhite;
uniform vec3 uRimCol;
uniform vec2 uDir;
float B(float a) { return smoothstep(${SIL_BODY_A[0].toFixed(2)}, ${SIL_BODY_A[1].toFixed(2)}, a); }
float A(vec2 o) { return B(texture2D(uSampler, clamp(vTextureCoord + o * uRimW * inputSize.zw, inputClamp.xy, inputClamp.zw)).a); }
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord);
  float a = c.a;
  float b = B(a);
  float aMin = min(min(A(vec2(1.5, 0.0)), A(vec2(-1.5, 0.0))), min(A(vec2(0.0, 1.5)), A(vec2(0.0, -1.5))));
  float rim = clamp(clamp(b - aMin, 0.0, 1.0) * 0.45 + clamp(b - A(uDir), 0.0, 1.0), 0.0, 1.0) * uRim * b;
  vec3 sil = mix(uRimCol * clamp(rim, 0.0, 1.0) * a, vec3(a), uWhite);
  gl_FragColor = vec4(mix(c.rgb, sil, uK), a);
}`;

/** The token chrome (besides the mesh) that stays on screen when only the sprite is faded: the bars (Foundry + Bar Brawl),
 *  nameplate, effect icons, border, tooltip, target marks. Same list as the out-of-play render (out-of-play-render.js). */
export const TOKEN_CHROME = ["bars", "nameplate", "effects", "tooltip", "border", "targetArrows", "targetPips"];
/** Hide a token's chrome (call every frame: refreshToken re-shows it). Returns true when anything was hidden. */
export function hideTokenChrome(t) {
  let n = 0;
  for (const k of TOKEN_CHROME) { const o = t?.[k]; if (o && !o.destroyed && o.visible) { o.visible = false; n++; } }
  return n > 0;
}
/** Give the chrome back: ask Foundry to redraw it (its own refresh sets the right visibility). */
export function restoreTokenChrome(t) {
  if (!t || t.destroyed) return;
  try { t.renderFlags?.set?.({ refreshState: true, refreshBars: true, refreshNameplate: true, refreshEffects: true, refreshVisibility: true }); } catch { /* older core */ }
}

/** Pure. The black hold ends on a canvasReady of ANOTHER scene than the one it began on (a redraw of the same scene, or a missing id, never ends it). */
export const ascHoldReleases = (heldSceneId, readySceneId) => !!readySceneId && readySceneId !== (heldSceneId ?? null);
