// Particle flame: the Soul Fragment's standing flame (P3 of tools/handoffs/particle-flame-port-plan.md, 2026-12-11).
// Soul-green fire on a character silhouette: matter is born on the UPPER outline (head, shoulders, upper arms and
// flanks), up-facing edges strong, sides weaker, undersides faint, the lowest 30 % of the body none. Tuned so its
// crown sits within +-25 % of the current fragment flame's (39 px above the head row on the mock fragment body), at
// the user's "low-medium" strength (FRAGMENT_STRENGTH). No smoke (lead's decision for the trial).
// Pure: no DOM, no Foundry. Baked into a seamless loop by bake.js (bakeFragmentLoop).
import { LAB_KNOBS, DIAL } from "./flame-sim.js";
import { silhouetteSource } from "./flame-sources.js";

const abgr = (v) => ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0;

/**
 * The fragment look at strength 1 (= MEDIUM). Knobs are the lab's (flame-sim.js LAB_KNOBS) plus the port's look keys
 * (index.js LAB_PRESET): lean, bands, outline, glowColor. Tuned with tools/handoffs/particle-flame-port/tune-fragment.mjs
 * at FRAGMENT_STRENGTH (0.8): crown 41.7 px on the mock fragment body (current 39.4), 37-42 px on Hina/Keren/Zarg.
 */
export const FRAGMENT_PRESET = Object.freeze({
  ...LAB_KNOBS,
  rate: 15,          // births per rim px per s (lab 34): a body rim is ~10x the lab orb's surface
  life: 0.74,        // s (lab 0.5) with a slower rise: a 39 px crown that climbs calmly
  rise: 72,          // px/s (lab 88)
  riseAge: 0.8,      // (lab 0.6)
  turb: 18,          // px/s (lab 38): low-medium, the tongues sway instead of thrash
  turbScale: 10,     // px (lab 12): eddies sized to a fragment's tongues
  turbAge: 0.12,
  turbEvolve: 0.6,   // (lab 0.9)
  fine: 1.0,
  pulse: 0.35,       // (lab 0.55): gentler breathing
  converge: 40,      // px/s (lab 36): side flames lean in over the shoulders instead of standing off the body
  emitOut: 10,
  splat: 2.6,
  stretch: 0.03,
  gain: 0.26,        // with th4: a lone particle stays UNDER the cut (no beads), only overlapping puffs make flame
  th0: 0.94, th1: 0.88, th2: 0.76, th3: 0.58, th4: 0.24,
  glow: 0,           // no halo in the bake: the fragment keeps its 6 GPU glow sprites (makeSoulFlame.glows()); a halo
                     // here tripled the baked bytes (3.4-4.7 MB vs 1.0 MB a fragment) for light the sprites already give
  embers: 3,
  minBlob: 5,        // bake: flame blobs under 5 px are cleared (a lone puff over the cut reads as a bead); embers kept
  lean: 6,           // px/s of slow shared sway
  bands: Object.freeze([0, 1, 2, 3, 5]),   // FH0 white, FH1, FH2, FH3, then FH5 for the outer band (darker body, as the current flame's)
  outline: 6,        // FH6, the current flame's outline colour
  glowColor: abgr(0x2bd96b),
  airCell: 3,
  dial: DIAL,
});

/** The strength a fragment idles at: between LOW (0.6) and MEDIUM (1.0), the user's "low-medium". */
export const FRAGMENT_STRENGTH = 0.8;

/** The share of the flame particles drawn in FRONT of the body (a stable coin at birth, bake.js isFrontParticle), and how many px of the body's edge the front layer may cover. */
export const FRAGMENT_FRONT_SHARE = 0.15;
export const FRAGMENT_FRONT_RIM = 2;

/**
 * The foot ring: the current flame's own front shell (a thin burning outline hugging the body), kept where the particle
 * source does not burn. It is absent above `from` (a fraction of the body's height from the head down) and fully there
 * from `to`, dissolved between by a fixed per-pixel hash (no flicker from the dissolve itself).
 */
export const FRAGMENT_RING = Object.freeze({ from: 0.55, to: 0.8 });

/** Where on the outline it burns (silhouetteSource options). */
export const FRAGMENT_SOURCE_OPTS = Object.freeze({ cut: 0.7, side: 0.3, under: 0.05, shell: 0 });

/**
 * The fragment's source: the upper outline of a silhouette. sil = soul-fx-lib makeSil/placeSil object (or
 * { x, y, w, h, mask }), placed so the feet are the origin (placeSil(sil, -round(w / 2), -h)).
 */
export function fragmentSource(sil, o = {}) {
  return silhouetteSource(sil, { ...FRAGMENT_SOURCE_OPTS, ...o });
}

/**
 * The field box round a placed silhouette: 40 px each side, 150 px above the top, 16 below the feet. The same as
 * the current flame's extent with its default lift (makeSoulFlame: x -40..w+40, y -(2 LIFT + 150)..h+16 round the
 * silhouette's top-left, LIFT = 27), so a baked frame can drop into FragmentFire's back/front frames as it is.
 * Returns { x0, y0, w, h } in px round the source origin (the feet).
 */
export function fragmentBox(sil, o = {}) {
  const pad = o.pad ?? 40, up = o.up ?? (2 * 27 + 150), down = o.down ?? 16;
  const x0 = Math.floor((sil.x ?? 0) - pad), y0 = Math.floor((sil.y ?? 0) - up);
  return { x0, y0, w: sil.w + 2 * pad, h: sil.h + up + down };
}
