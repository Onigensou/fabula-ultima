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
export const LINGER_LOOKS = Object.freeze({
  drawn: Object.freeze({ lean: 0.6, bright: 0.25, glowDim: 0.2, tether: 0.55, flow: 22, rampS: 0.5, at: Object.freeze([0.5, 0.3]) }),
});
export const LEAN_MAX = 0.7;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (v == null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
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
    };
  }
  return null;
}

/** Same look? (a re-read that changed nothing keeps the fire's baked frames) */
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
