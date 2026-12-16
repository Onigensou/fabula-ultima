/**
 * Slayer (Dark Fantasy Atlas) — pure rules, no Foundry. Tested by slayer-rules.test.mjs.
 *  - Wildlife Expert: the creatures of an area (encounter-table rows "Goblin, Goblin, Random" + enemies-table rows),
 *    how many a Slayer may pick (SL), who decides.
 *  - Exploit: may a target cancel it (a Villain with enough Ultima Points), the Trait list of a target.
 *  - The plan of each approved take from a reaction's payload.
 */

/** Encounter-row text → creature names ("Goblin, Goblin, Random" → ["Goblin"]); "Random" slots are not creatures. */
export function namesFromRows(rows) {
  const out = [];
  for (const raw of Array.isArray(rows) ? rows : []) {
    for (const part of String(raw ?? "").replace(/<[^>]*>/g, "").split(",")) {
      const n = part.replace(/^\s*\d+\s*[x×]\s*/i, "").trim();
      if (!n || /^random$/i.test(n) || out.includes(n)) continue;
      out.push(n);
    }
  }
  return out;
}

/** The area's creatures: encounter rows first, then the enemies table; only names that are real actors (`exists`). */
export function areaCreatures({ encounterRows = [], enemyRows = [], exists = () => true } = {}) {
  const names = namesFromRows([...encounterRows, ...enemyRows]);
  return names.filter((n) => exists(n));
}

/** Wildlife Expert: how many creatures a Slayer may pick (its SL, 1-3). 0 = it has no Wildlife Expert. */
export function wildlifePicks(level) {
  const n = Math.floor(Number(level) || 0);
  return Math.max(0, Math.min(3, n));
}

/** The creatures worth offering: drop the ones already at Details (13+), keep the order. */
export function offerList(names, bestOf = () => 0) {
  return (Array.isArray(names) ? names : []).map((n) => ({ name: n, best: Number(bestOf(n)) || 0 })).map((x) => ({ ...x, known: x.best >= 13 }));
}

/** Exploit: may this target cancel it? A creature with an npc_rank and at least `cost` Ultima Points. */
export function canVillainCancel(props, cost = 2) {
  const rank = String(props?.npc_rank ?? "").trim();
  if (!rank) return false;
  const up = Number(props?.ultima_point ?? 0) || 0;
  return up >= (Number(cost) || 2);
}

/** A target's Traits as a list (HTML / commas / new lines). */
export function traitList(raw) {
  return String(raw ?? "").replace(/<[^>]*>/g, ",").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}

/** Protective Strike: which other creatures carry a cover this coverer gave (one cover per coverer: those move). */
export function staleCovers(effectsByActor, covererUuid, keepActorUuid) {
  const out = [];
  for (const [actorUuid, effects] of Object.entries(effectsByActor ?? {})) {
    if (actorUuid === keepActorUuid) continue;
    for (const e of effects ?? []) if (e?.guardCoverBy === covererUuid) out.push({ actorUuid, id: e.id });
  }
  return out;
}
