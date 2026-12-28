// ============================================================================
// Ways that are not open yet: the plain part (no Foundry), used by way-gate.js
// and its tests.
//
// A game can have a stretch where the party may go to a few places only (the
// opening of Mystery of Mistilteinn: the inn, then the Mayor, then the town).
// Doors and street exits are events with a Change Scene row, so ONE rule reads
// where an event leads instead of a gate on every door: while the stretch
// lasts, an event that leads to a place not on the list plays a short "not
// now" list of rows in place of its own.
//
// Content: worlds/<world>/content/ways.json
//   { "ways": [ {
//       "id": "opening",
//       "while": { "on": ["millieMet"], "off": ["explorationUnlocked"] },
//                     the stretch: every "on" switch on and every "off" one off
//       "open": [ "Scene name", { "scene": "Scene name", "on": [], "off": [] } ],
//                     where the party may go (with switches: only while they fit)
//       "say":  [ { "from": "Scene", "to": ["Scene"], "on": [], "off": [], "rows": [event rows] } ],
//                     what plays instead: the first entry that fits (every key but rows is optional)
//       "clock": { "why": "...", "gmWhy": "...", "noWeather": ["fog"] },
//                     time stands still; these are the answers to somebody who tries
//       "rest":  { "why": "..." },      no night at an inn (a short rest is fine)
//       "early": { "title", "button", "ask", "on": [switches] }
//                     the GM's own way out (time panel): what it turns on
//   } ] }
// ============================================================================

const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const KIDS = ["thenRows", "elseRows", "rows", "aRows", "bRows", "successRows", "failureRows", "critRows", "fumbleRows"];

/** Every "on" switch on and every "off" switch off. sw(name) -> bool. */
export const fits = (rule, sw) => list(rule?.on).every((n) => !!sw(n)) && list(rule?.off).every((n) => !sw(n));

/** The stretches in force now. */
export const liveWays = (ways, sw) => list(ways).filter((w) => w?.while && fits(w.while, sw));

/** Every scene a list of event rows can lead to (names, once each). */
export function leadsTo(rows, out = []) {
  for (const r of list(rows)) {
    if (!r || typeof r !== "object") continue;
    if (r.type === "changeScene" && r.scene && !out.includes(r.scene)) out.push(r.scene);
    for (const k of KIDS) if (Array.isArray(r[k])) leadsTo(r[k], out);
    for (const k of ["options", "choices"]) for (const o of list(r[k])) if (Array.isArray(o?.rows)) leadsTo(o.rows, out);
  }
  return out;
}

export const isOpen = (way, scene, sw) => list(way?.open).some((o) => (typeof o === "string" ? o === scene : o?.scene === scene && fits(o, sw)));

/** The rows that play instead of an event that leads somewhere closed; null = the event is free to run. */
export function insteadOf(ways, sw, fromScene, rows) {
  const live = liveWays(ways, sw);
  if (!live.length) return null;
  const to = leadsTo(rows);
  for (const way of live) {
    const shut = to.find((s) => !isOpen(way, s, sw));
    if (!shut) continue;
    const say = list(way.say).find((e) => (e.from == null || e.from === fromScene) && (e.to == null || list(e.to).includes(shut)) && fits(e, sw));
    return { way: way.id, to: shut, rows: list(say?.rows) };
  }
  return null;
}

const MOVES_TIME = new Set(["watch", "sleep", "advanceBy", "advanceTo", "setTo"]);

/** Why the clock may not do this now (text), or null. op / payload = the time system's request, now = { day, period }. */
export function timeHeld(ways, sw, op, payload, now, isGM) {
  for (const way of liveWays(ways, sw)) {
    const c = way.clock;
    if (!c) continue;
    const t = payload?.target;
    const same = (op === "advanceTo" || op === "setTo") && t && t.day === now?.day && t.period === now?.period;
    const held = (MOVES_TIME.has(op) && !same) || (op === "setWeather" && list(c.noWeather).includes(payload?.weather));
    if (held) return String((isGM && c.gmWhy) || c.why || "Not now.");
  }
  return null;
}

/** Why there is no night's rest now (text), or null. */
export const restHeld = (ways, sw) => liveWays(ways, sw).find((w) => w.rest)?.rest.why ?? null;

/** The GM's way out that applies now, or null. */
export const earlyOffer = (ways, sw) => liveWays(ways, sw).find((w) => w.early)?.early ?? null;
