// ============================================================================
// Soul FX — LINGERING looks on a fragment's own fire, driven by an Active Effect.
//
// An AE on a Soul Fragment's actor can ask its idle fire for a look that lasts as
// long as the AE does, through a flag (never by the AE's name):
//
//   flags["fabula-ultima-companion"].soulFx = { look: "drawn", toward: "origin", at: [0.13, 0.64] }
//
//   look    a key of LINGER_LOOKS. Unknown keys are ignored (the fire stays as it is).
//   toward  who draws on it: "origin" (default) = the AE's own `origin` (the engine stamps
//           the casting skill's uuid there, so it resolves to the caster's token), or any
//           uuid containing "Token.<id>" or starting "Actor.<id>".
//   at      [fx, fy] the point on that token's art the look reaches for, as fractions of its
//           mesh box (mirrored with the token's texture). Default: the look's own `at`.
//   lean / bright / tether   optional per-AE overrides of the look's numbers (clamped).
//
// This file is pure (no PIXI, no canvas): soul-fx-runtime.js reads the AE through it
// whenever an AE / actor / token hook marks a fire stale (and when a fire is first built,
// which covers an F5 and late joiners), then draws the look with the fire's own pass.
// ============================================================================

export const SOUL_FX_FLAG = "soulFx";
const NS = "fabula-ultima-companion";

/**
 * The looks. Every number is steady (no pulse):
 *   lean     the fire's wind toward `toward` (0..LEAN_MAX; the fire's frame fits up to 0.8)
 *   bright   the mesh's paleness (the lift mixed toward the soul's pale step, 0..1)
 *   glowDim  how much the soft lights drop (0..1)
 *   tether   the strength of the thin line from its chest to the anchor (0 = none)
 *   flow     how fast the beads on the line travel toward the anchor (effect px / s)
 *   rampS    the fade in when it starts on a live fire (it always ends at once)
 *   at       the default anchor on the target's art (fractions of its box)
 */
/**
 * The sustained "being drawn" loop (the Wailing Inhale linger), an extra on the `drawn` look: the show's gathering goes on
 * (its air spiralling into the open mouth, its rings, its halo), the same air runs backwards out of the fragment toward him,
 * soul-fire pixels peel off it and spiral into his mouth, and `bright` breathes and flickers (soul-fx-intake.js; look
 * pass 3, 2026-12-06). Only sprites move (no fire re-bake), so these numbers are NOT part of sameLook (compare with
 * sameIntake). Each is clamped by INTAKE_RANGE; an AE can override them through `soulFx.intake = { key: n }` (unknown keys
 * ignored). The shape itself is fixed (INTAKE_K, the show's numbers); since look pass 3 several keys are read but unused,
 * kept so the AE schema and saved AEs stay valid:
 *   moteRate / maxMotes   unused (the wisps' count and timing are fixed, the show's)
 *   beadGap / beadSpeed   unused (no bead stream / ribbon since look pass 3)
 *   pullPeriodS           one pull period, s: the paleness breathing, the feet ring and the body glow pulse
 *   pulseBright           +/- breathing of `bright` at the pull period (quantise to 0.01 when drawing)
 *   holderRampS           the extras fade in, s
 *   fadeOutS              the extras fade out when the AE goes away, s
 *   swirlArms / swirlBeads   unused (the rings at the mouth are the show's: 3 rings x 3 arms)
 *   hold                  the rig motion Nidhogg holds while it lasts (a string; not overridable by the AE)
 * The mouth anchor is the AE's static `at` (not the posed mouth).
 */
export const INTAKE_RANGE = Object.freeze({
  moteRate: [0, 30], maxMotes: [0, 14], beadGap: [4, 40], beadSpeed: [10, 120], pullPeriodS: [0.4, 4],
  pulseBright: [0, 0.15], holderRampS: [0.05, 1.5], fadeOutS: [0, 1], swirlArms: [0, 3], swirlBeads: [0, 6],
});
const INTAKE_INT = new Set(["maxMotes", "swirlArms", "swirlBeads"]);
export const INTAKE_DEFAULT = Object.freeze({
  moteRate: 9, maxMotes: 14, beadGap: 11, beadSpeed: 55, pullPeriodS: 1.2, pulseBright: 0.12,
  holderRampS: 0.35, fadeOutS: 0.25, swirlArms: 3, swirlBeads: 6, hold: "inhaleHold",
});

export const LINGER_LOOKS = Object.freeze({
  drawn: Object.freeze({ lean: 0.6, bright: 0.5, glowDim: 0.2, tether: 0.55, flow: 22, rampS: 0.5, at: Object.freeze([0.5, 0.3]), intake: INTAKE_DEFAULT }),
});
export const LEAN_MAX = 0.7;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (v == null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
/** The intake numbers: the look's defaults, with the AE's overrides clamped (unknown keys / non-numbers ignored). null when the look has none. */
export function readIntake(base, over) {
  if (!base) return null;
  const out = { hold: base.hold };
  for (const k of Object.keys(INTAKE_RANGE)) {
    const [lo, hi] = INTAKE_RANGE[k];
    const v = clamp(num(over && typeof over === "object" ? over[k] : null, base[k]), lo, hi);
    out[k] = INTAKE_INT.has(k) ? Math.round(v) : v;
  }
  return out;
}
const effectsOf = (a) => { const e = a?.effects; return !e ? [] : Array.isArray(e) ? e : (e.contents ?? [...e]); };

/** The look an actor asks for now, or null: the first enabled, unsuppressed AE with a known soulFx look. A dead fragment (HP <= 0) asks for none. */
export function readLingerLook(actor) {
  if (!actor) return null;
  const hp = actor.system?.props?.current_hp;
  if (hp != null && hp !== "" && Number.isFinite(Number(hp)) && Number(hp) <= 0) return null;
  for (const e of effectsOf(actor)) {
    if (!e || e.disabled || e.isSuppressed) continue;
    const spec = e.flags?.[NS]?.[SOUL_FX_FLAG];
    const base = spec && typeof spec === "object" ? LINGER_LOOKS[spec.look] : null;
    if (!base) continue;
    const at = Array.isArray(spec.at) && spec.at.length === 2 && spec.at.every((v) => Number.isFinite(Number(v))) ? [clamp(Number(spec.at[0]), -1, 2), clamp(Number(spec.at[1]), -1, 2)] : [base.at[0], base.at[1]];
    const toward = typeof spec.toward === "string" && spec.toward && spec.toward !== "origin" ? spec.toward : (typeof e.origin === "string" ? e.origin : null);
    return {
      look: spec.look, effectId: e.id ?? null, toward, at,
      lean: clamp(num(spec.lean, base.lean), 0, LEAN_MAX),
      bright: clamp(num(spec.bright, base.bright), 0, 1),
      tether: clamp(num(spec.tether, base.tether), 0, 1),
      glowDim: base.glowDim, flow: base.flow, rampS: base.rampS,
      intake: readIntake(base.intake, spec.intake),
    };
  }
  return null;
}

/** Same intake numbers? (sprites only: kept out of sameLook so a change never re-bakes the fire) */
export function sameIntake(a, b) {
  if (!a || !b) return a === b;
  return a.hold === b.hold && Object.keys(INTAKE_RANGE).every((k) => a[k] === b[k]);
}

/** Same look? (a re-read that changed nothing keeps the fire's baked frames; the intake extras are NOT part of it) */
export function sameLook(a, b) {
  if (!a || !b) return a === b;
  return a.look === b.look && a.toward === b.toward && a.at[0] === b.at[0] && a.at[1] === b.at[1] && a.lean === b.lean && a.bright === b.bright && a.tether === b.tether;
}

const isFragTok = (t) => t?.document?.flags?.[NS]?.soulFragment === true;
/** The token `ref` names among `tokens` (never `self`, never another fragment for an actor match), or null. */
export function resolveToward(ref, tokens, self = null) {
  if (typeof ref !== "string" || !ref) return null;
  const live = (t) => t && t !== self && !t.destroyed;
  const tm = /(?:^|\.)Token\.([A-Za-z0-9]{16})(?:\.|$)/.exec(ref);
  if (tm) { for (const t of tokens ?? []) if (live(t) && (t.id === tm[1] || t.document?.id === tm[1])) return t; return null; }
  const am = /^Actor\.([A-Za-z0-9]{16})(?:\.|$)/.exec(ref);
  if (!am) return null;
  let best = null;
  for (const t of tokens ?? []) {
    if (!live(t) || isFragTok(t)) continue;
    if (t.document?.actorId === am[1] || t.actor?.id === am[1]) { if (t.document?.actorLink) return t; best ??= t; }
  }
  return best;
}

/** The fade-in amount at `nowMs` for a look started at `t0` (rampS 0 or t0 null: full). */
export function lingerAmount(t0, nowMs, rampS) {
  if (t0 == null || !(rampS > 0)) return 1;
  return clamp((nowMs - t0) / (rampS * 1000), 0, 1);
}

/** Does an actor-level hook concern this fire's token? (its synthetic or linked actor) */
export function actorConcernsToken(actor, token) {
  if (!actor || !token) return false;
  const ta = token.actor;
  return ta === actor || (!!ta?.id && ta.id === actor.id) || (!!token.document?.actorId && token.document.actorId === actor.id);
}
