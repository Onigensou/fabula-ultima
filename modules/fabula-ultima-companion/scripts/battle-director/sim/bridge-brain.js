// ============================================================================
// Sim brain: Cross the Bridge (Dragon's Gate conflict event), user 12-11.
//
// How players play the Gate: they stand in Front for full damage (Behind, the Back Plating halves it) and cross
// Behind only when Gate Crash is about to come down, on their LAST turn before it goes off.
//   - In Front, Gate Crash fills before my next turn (less than a round of fill left) -> cross Behind now.
//   - Behind, Gate Crash does NOT fill before my next turn -> cross to the Front (more damage).
//   - Otherwise: stay and act.
// "Before my next turn" = about one round of the bar's fill (10 a round at speed 1). Grappled heroes can't cross
// (the Objective is not offered); the caller asks objectives.js, so every other gate still applies.
// ============================================================================

const BACK_PLATING = "back_plating";
const GAUGE_ID = "overdrive";
const NS = "fabula-ultima-companion";

export const CROSS_OBJECTIVE = "cross_hall";

/** Pure: "cross" or null. `side` = my battle_side, `front` = the Gate's face side, gauge = { points, x, perRound }. */
export function bridgeChoice({ side, front, points = 0, x = 0, perRound = 10 }) {
  if (!side || !front || side === "both") return null;
  const X = Number(x) || 0;
  const per = Math.max(0.1, Number(perRound) || 10);
  const crashSoon = X > 0 && X - (Number(points) || 0) < per;   // it goes off before my next turn
  const inFront = side === front;
  if (inFront && crashSoon) return "cross";
  if (!inFront && !crashSoon) return "cross";
  return null;
}

function changeOf(actor, key) {
  for (const ae of actor?.effects ?? []) {
    if (!ae || ae.disabled) continue;
    for (const ch of ae.changes ?? []) if (ch?.key === key) return String(ch.value ?? "").trim().toLowerCase();
  }
  return "";
}

/** The Gate on the board (it carries Back Plating), or null. */
function findGateActor() {
  for (const t of globalThis.canvas?.tokens?.placeables ?? []) {
    const a = t?.actor;
    if (!a) continue;
    if ((a.effects ?? []).some((ae) => !ae?.disabled && (ae.changes ?? []).some((c) => c?.key === BACK_PLATING))) return a;
  }
  return null;
}

/** What the brain needs from the board for `actor`, or null when there is no Gate fight. */
export function readBridge(actor) {
  const gate = findGateActor();
  if (!gate || gate === actor) return null;
  const side = changeOf(actor, "battle_side");
  const front = changeOf(gate, "gate_front") || "right";
  const g = (gate.effects ?? []).map((ae) => ae?.flags?.[NS]?.gauge).find((x) => x && x.id === GAUGE_ID) ?? null;
  const perRound = 10 * (Number(g?.fill?.time) || 1) * (Number(g?.fillScale) || 1);
  return { side, front, points: Number(g?.points) || 0, x: Number(g?.x) || 0, perRound };
}
