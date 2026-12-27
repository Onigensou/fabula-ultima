// ============================================================================
// Playtest Console PT-D — pure pace rules (no Foundry globals; pace-core.test.mjs)
// ----------------------------------------------------------------------------
// Fast-forward and Skip dialogue for the GM running an event. The event's own
// logic always runs; only its presentation is sped up:
//
//   text      a line types faster (speed x factor) or appears at once, and
//             moves on by itself after a short hold
//   waits     Flow.wait (Wait rows, "wait for completion", menu fade-outs)
//             counts factor times faster
//   effects   camera pans, screen fades and BGM fades are sent to every
//             client with a shorter duration (the players see the same speed)
//
// Never sped up: the campaign clock, safety timers (line max wait, lock time
// limit), network acknowledgements, battles.
//
// Stops (stopKind): an INPUT row waits for its answer as always (choices, GM
// pause, checks, menus...) and ends a skip; a TRANSITION row (battle start,
// scene change, sleep, credits) holds the event before it until the GM says
// go on. Anything that holds the event (Flow.hold: any menu or GM panel the
// list does not know) also ends a skip.
// ============================================================================

export const MODES = Object.freeze(["normal", "x2", "x4", "instant"]);
export const MODE_LABELS = Object.freeze({ normal: "Normal", x2: "2x", x4: "4x", instant: "Instant text" });

// How much faster waits and effects run per mode. Instant text runs them 8x.
const FACTORS = Object.freeze({ normal: 1, x2: 2, x4: 4, instant: 8 });
// Skip dialogue: instant text, waits as fast as instant.
export const SKIP_FACTOR = 8;

// Hold after a line is complete before it moves on by itself (ms).
const HOLDS = Object.freeze({ x2: 800, x4: 400, instant: 450 });
export const SKIP_HOLD_MS = 120;

// Shortest wait / effect we ever ask for: keeps ordering sane on every client.
export const MIN_WAIT_MS = 30;

// ── stop list ───────────────────────────────────────────────────────────────
// Rows that wait for a player or the GM. They are never answered for anyone.
export const INPUT_ROWS = Object.freeze([
  "showChoices", "confirm", "pauseForGM",
  "runCheck", "runContest",
  "pickMembers", "offerItem", "nameInput",
  "questOffer", "showTutorial",
  "cardDuel", "startMinigame",
]);
// Rows after which there is no going back in the event: the GM decides to go on.
export const TRANSITION_ROWS = Object.freeze([
  "startBattle", "changeScene", "timeSleep", "playCredits",
]);
// Text rows that fast-forward drives (auto-advance).
export const TEXT_ROWS = Object.freeze(["showText", "floatingText"]);

const INPUT = new Set(INPUT_ROWS);
const TRANSITION = new Set(TRANSITION_ROWS);
const TEXT = new Set(TEXT_ROWS);

/** "input" | "transition" | "text" | null for a row type. */
export function stopKind(type) {
  const t = String(type ?? "");
  if (INPUT.has(t)) return "input";
  if (TRANSITION.has(t)) return "transition";
  if (TEXT.has(t)) return "text";
  return null;
}

// ── state ───────────────────────────────────────────────────────────────────
export function normalizeMode(m) {
  return MODES.includes(m) ? m : "normal";
}

/** Is anything sped up? `skip` = a Skip dialogue in progress. */
export function isPaced({ mode, skip } = {}) {
  return !!skip || normalizeMode(mode) !== "normal";
}

/** The factor waits and effects run at (1 = as authored). */
export function factorOf({ mode, skip } = {}) {
  if (skip) return SKIP_FACTOR;
  return FACTORS[normalizeMode(mode)];
}

/** A timed wait under this pace. Identity (same number) when not paced. */
export function scaleMs(ms, pace) {
  const f = factorOf(pace);
  if (f === 1) return ms;
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return ms;
  return Math.max(Math.min(n, MIN_WAIT_MS), Math.round(n / f));
}

/**
 * A text line's typing under this pace: { speed, pace, instant }.
 * Not paced → the same speed and pace back (instant false).
 * A "slow" line (stops at full stops) types at its plain speed x factor.
 */
export function lineTyping({ speed, pace: linePace = null } = {}, pace) {
  if (!isPaced(pace)) return { speed, pace: linePace, instant: false };
  const f = factorOf(pace);
  const instant = !!pace.skip || normalizeMode(pace.mode) === "instant";
  const base = Number(speed) > 0 ? Number(speed) : 28;
  return { speed: Math.round(base * f), pace: null, instant };
}

/** How long a complete line stays before it moves on by itself (ms); null = not paced. */
export function holdMs(pace) {
  if (!isPaced(pace)) return null;
  if (pace.skip) return SKIP_HOLD_MS;
  return HOLDS[normalizeMode(pace.mode)] ?? null;
}

// Client effects whose duration is presentation only (no logic waits on the
// client's own copy finishing): camera pans, screen fades/flashes, BGM fades.
export const SCALED_CLIENT_KINDS = Object.freeze({
  "camera.pan": ["durationMs"],
  "screen.effect": ["durationMs"],
  "bgm.fade": ["ms"],
});

/**
 * The data a client effect is sent with. Not paced, or a kind that is not
 * pure presentation → the SAME object back (identity). Otherwise a shallow
 * copy with its duration keys scaled.
 */
export function clientData(kind, data, pace) {
  const keys = SCALED_CLIENT_KINDS[String(kind ?? "")];
  if (!keys || !isPaced(pace) || !data || typeof data !== "object") return data;
  let out = null;
  for (const k of keys) {
    if (!(k in data)) continue;
    const v = scaleMs(data[k], pace);
    if (v === data[k]) continue;
    out ??= { ...data };
    out[k] = v;
  }
  return out ?? data;
}

// ── run records (what the log says afterwards) ──────────────────────────────
export function newRecord({ sourceId, name, at } = {}) {
  return { sourceId: String(sourceId ?? ""), name: name ?? null, at: at ?? null, rows: 0, lines: 0, skipped: 0, modes: [], stops: [], ended: null };
}

export function noteMode(rec, pace) {
  const tag = pace.skip ? "skip" : normalizeMode(pace.mode);
  if (tag !== "normal" && !rec.modes.includes(tag)) rec.modes.push(tag);
  return rec;
}

/** One log line for a finished event that was sped up; null if nothing was. */
export function summarize(rec) {
  if (!rec || (!rec.rows && !rec.lines && !rec.skipped && !rec.stops.length)) return null;
  const labels = rec.modes.map((m) => (m === "skip" ? "skip dialogue" : MODE_LABELS[m] ?? m));
  const bits = [];
  if (rec.lines) bits.push(`${rec.lines} line${rec.lines === 1 ? "" : "s"} auto-advanced`);
  if (rec.skipped) bits.push(`${rec.skipped} skipped`);
  if (rec.rows) bits.push(`${rec.rows} row${rec.rows === 1 ? "" : "s"} at speed`);
  if (rec.stops.length) bits.push(`stopped at ${rec.stops.slice(0, 4).join(", ")}${rec.stops.length > 4 ? "…" : ""}`);
  return `${rec.name || rec.sourceId}: ${labels.join(" + ") || "paced"} — ${bits.join("; ")}${rec.ended ? ` (${rec.ended})` : ""}`;
}
