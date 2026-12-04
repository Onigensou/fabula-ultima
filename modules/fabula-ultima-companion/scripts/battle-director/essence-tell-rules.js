// essence-tell-rules.js — pure rules for Deva's Celestial Discipline tells (approved on mockup v23, 2026-12-04,
// artifact C7wZxC2jSAo15AAsJfQxRb, move "essence"). essence-tell.js draws them.
//   - Essence shift: each stack she gains plays a short clip (light = Strike Stack → Fury, dark = Magic Stack → Focus)
//     and one System Message line, after the attack that added it.
//   - Lean glow: while one stack type leads, a soft breathing glow in the leading side's colour, brighter the further
//     it leads (lead 1 .. 4+); none on a tie. The stacks are cleared when she changes form, so the glow goes with them.
// Numbers mirror the page's leanGlow (tools/move-engine/moves/deva/deva.js LEAN_RGB / LEAN_K, breathe 2.6 s).

export const STACK_SIDE = Object.freeze({ "Strike Stack": "fury", "Magic Stack": "focus" });
export const LEAN_RGB = Object.freeze({ fury: [255, 138, 40], focus: [70, 140, 255] });
export const LEAN_K = Object.freeze([0, 0.4, 0.6, 0.8, 1]);
export const BREATHE_MS = 2600;
export const GLOW_K = 4;          // outerStrength per unit of mockup strength (spell-fencer-cues SF_GLOW_K)
export const GLOW_DISTANCE = 12;  // the page's wide drop-shadow reaches 6 + 12·a px

/** Stack totals from AE-like records { name, charges }. */
export function stackTotals(effects) {
  let strike = 0, magic = 0;
  for (const e of effects ?? []) {
    const side = STACK_SIDE[e?.name];
    if (!side || e.disabled) continue;
    const n = Math.max(0, Math.floor(Number(e.charges ?? 1)) || 0);
    if (side === "fury") strike += n; else magic += n;
  }
  return { strike, magic };
}

/** The lean: null on a tie, else { side, lead (1..4), k }. */
export function leanOf(strike, magic) {
  const d = (Number(strike) || 0) - (Number(magic) || 0);
  if (!d) return null;
  const lead = Math.min(4, Math.abs(d));
  return { side: d > 0 ? "fury" : "focus", lead, k: LEAN_K[lead] };
}

/** The page's breathing: a = k · (0.75 + 0.25 · pulse), pulse = 0 .. 1 over BREATHE_MS. */
export function breath(ms, breatheMs = BREATHE_MS) {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * (Number(ms) || 0)) / Math.max(1, breatheMs));
}
export function glowParams(lean, ms, fade = 1) {
  if (!lean) return null;
  const [r, g, b] = LEAN_RGB[lean.side];
  const a = lean.k * (0.75 + 0.25 * breath(ms));
  return { color: (r << 16) | (g << 8) | b, distance: GLOW_DISTANCE, outerStrength: GLOW_K * (0.15 + 0.45 * a) * fade, alpha: fade };
}

/** How many stacks an AE change added (0 for none / a loss). prev undefined = unknown: a present stack counts once. */
export function chargesGained(prev, next) {
  const n = Math.max(0, Math.floor(Number(next)) || 0);
  if (prev === undefined || prev === null) return n > 0 ? 1 : 0;
  return Math.max(0, n - (Math.floor(Number(prev)) || 0));
}

export const shiftVariant = (side) => (side === "focus" ? "essence_dark" : "essence_light");
export const essenceLine = (name, side) => `${name}'s essence slightly shifts towards {w:${side === "focus" ? "Dark" : "Light"}}.`;
