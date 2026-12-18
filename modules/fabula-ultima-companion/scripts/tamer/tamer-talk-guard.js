// Tamer "in talks" guard (house rule, approved 2026-12-18).
// A creature a Tamer is negotiating with (an open talk: tamerStock.talk) is shielded from the Tamer's own side:
//   - AI performers on that side (GM-owned guests) never target it, single or multi;
//   - All / random targeting from that side skips it, whoever the performer is;
//   - a PLAYER may still pick it on purpose with a single-target action: a warning shows, and a harmful
//     action that resolves on it breaks off the talk (the clock is lost).
// The talk ends (shield off) when the creature joins, refuses, leaves or the battle stops.
// Zero imports: snapshot.js / target-survey.js / compose-action.js / state-handlers.js all read it.
const NS = "fabula-ultima-companion";

const talkOf = (actor) => actor?.flags?.[NS]?.tamerStock?.talk ?? null;
const sign = (d) => { const n = Number(d); return Number.isFinite(n) ? Math.sign(n) : null; };

function dispositionOf(actor, dCombat = null) {
  if (!actor) return null;
  const c = (dCombat?.combatants ?? []).find((x) => (x.actorDoc ?? x.tokenDoc?.actor) === actor || (x.actorDoc?.uuid && x.actorDoc.uuid === actor.uuid));
  if (c) return c.disposition ?? c.tokenDoc?.disposition ?? null;
  try { const t = actor.getActiveTokens?.()?.[0]; if (t) return t.document?.disposition ?? null; } catch { /* */ }
  return actor.prototypeToken?.disposition ?? null;
}

/** every open talk: [{ tamer, talk }] (world actors carry the stock; a Tamer is a linked PC) */
export function openTalks() {
  const out = [];
  for (const a of globalThis.game?.actors?.contents ?? []) { const t = talkOf(a); if (t?.targetTokenUuid) out.push({ tamer: a, talk: t }); }
  return out;
}

/** The talk shielding `targetTokenUuid` from `performerActor` (a Tamer on the performer's side), else null. */
export function talkShieldOf(targetTokenUuid, performerActor, dCombat = null) {
  if (!targetTokenUuid || !performerActor) return null;
  const talks = openTalks().filter((x) => x.talk.targetTokenUuid === targetTokenUuid);
  if (!talks.length) return null;
  const pS = sign(dispositionOf(performerActor, dCombat));
  if (pS == null || pS === 0) return null;
  for (const x of talks) {
    if (x.tamer === performerActor || x.tamer.uuid === performerActor.uuid) return x;
    if (sign(dispositionOf(x.tamer, dCombat)) === pS) return x;
  }
  return null;
}

/** AI-controlled = no player owns it (enemies, GM guests); the autopilot's own rule */
export const isAiPerformer = (actor) => !!actor && !actor.hasPlayerOwner;

/** drop shielded entries ({ tokenUuid } rows or uuid strings) for this performer */
export function withoutTalkShielded(list, performerActor, dCombat = null) {
  if (!Array.isArray(list) || !list.length || !openTalks().length) return list;
  return list.filter((e) => !talkShieldOf(typeof e === "string" ? e : (e?.tokenUuid ?? e?.uuid), performerActor, dCombat));
}

/** the talks a set of picked targets would break (player single pick) */
export function talksHitBy(tokenUuids, performerActor, dCombat = null) {
  const out = [];
  for (const u of tokenUuids ?? []) { const x = talkShieldOf(u, performerActor, dCombat); if (x && !out.includes(x)) out.push(x); }
  return out;
}

/** the player-side warning when a single pick lands on a creature in talks */
export function warnTalkPick(tokenUuids, performerActor) {
  for (const x of talksHitBy(tokenUuids, performerActor)) {
    globalThis.ui?.notifications?.warn(`${x.talk.name} is in talks with ${x.tamer.name}. Attacking it breaks off the talk.`);
  }
}
