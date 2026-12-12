// Monster Reaction Autopilot — answers a monster's ask-mode reactions in live play.
//
// The enemy autopilot (enemy-autopilot.js) stops at the action card: reactions and
// Confirm stay with the GM. That is right for the party's cards, but a monster that
// carries a real reaction (the Iron Colossus's Protect, user 2026-12-12) would only
// ever use it if the GM remembered to click it. This file decides those pills the way
// the monster's AI would, through the SAME recordPillDecision path a click takes.
//
// Scope, on purpose small:
//   - live play only (a sim already runs sim/reaction-brain.js on every pill);
//   - only third-party pills whose reactor is an AI-controlled enemy combatant;
//   - only carriers with a policy below. Anything else stays with the GM.

import { log } from "./logger.js";
import { isAiControlledCombatant } from "./enemy-autopilot.js";

const norm = (s) => String(s ?? "").trim().toLowerCase();
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const rowsOf = (ar) => (Array.isArray(ar?.perTargetResults) ? ar.perTargetResults : []);

// Protect: step in front of the ONE ally this action is about to hurt.
//  - Never when the protector is already a target (Protect would make it take the hit twice).
//  - Only an ally the action actually hits for damage (a miss needs no cover).
//  - Exactly one such ally: with several, which one to cover is a pick the GM makes.
// The once-per-turn limit is the skill's own charge (protect_gate): a spent Protect is a
// dimmed pill and never reaches this policy.
function protectPolicy({ ar, dc }) {
  const rows = rowsOf(ar);
  if (rows.some((r) => (r?.tokenUuid && r.tokenUuid === dc.tokenUuid) || (r?.actorUuid && r.actorUuid === dc.actorDoc?.uuid))) {
    return { decision: "skip", why: "already a target" };
  }
  const victims = rows.filter((r) => r?.hit !== false && num(r?.damage) > 0);
  if (victims.length === 0) return { decision: "skip", why: "nobody is about to be hurt" };
  if (victims.length > 1) return { decision: "skip", why: `${victims.length} allies hit — left to the GM` };
  return { decision: "apply", why: `covering ${victims[0].name ?? "an ally"} (${num(victims[0].damage)} incoming)` };
}

const POLICIES = { protect: protectPolicy };

/** Decide this card's monster reactions. Returns [{ rowKey, carrierUuid, decision }] for the pills to apply. */
export function decideMonsterReactions({ cardReactions, ar, director, decided }) {
  const out = [];
  const combatants = director?.dCombat?.combatants ?? [];
  for (const p of cardReactions ?? []) {
    const key = `${p.rowKey}:${p.carrierUuid}`;
    if (decided?.has(key) || p.available === false || !p.reactorActorUuid) continue;
    const policy = POLICIES[norm(p.carrierName)];
    if (!policy) continue;
    const dc = combatants.find((c) => c.actorDoc?.uuid === p.reactorActorUuid || c.actorUuid === p.reactorActorUuid);
    if (!dc || dc.side !== "enemy" || !isAiControlledCombatant(dc)) continue;
    const v = policy({ ar, dc, director });
    log(`monster-reaction-autopilot: ${dc.actorDoc?.name ?? "?"} ${v.decision === "apply" ? "uses" : "holds"} ${p.carrierName} — ${v.why}`);
    if (v.decision === "apply") out.push({ rowKey: p.rowKey, carrierUuid: p.carrierUuid, decision: "apply" });
  }
  return out;
}
