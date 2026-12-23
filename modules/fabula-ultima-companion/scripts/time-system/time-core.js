// ============================================================================
// Time System — pure calendar math (Mystery of Mistilteinn, M2).
//
// Day number + 7-day week + four periods + an authored fog schedule, and the
// NPC routine resolver. Everything here is a pure function over plain JSON:
// no Foundry globals, no DOM, no async, so it runs from a bare console
// (node scripts/time-system/time-core.test.mjs).
//
// Spec: binder design/M2_SYSTEMS.md §1, design/M2_SLICE_SCENARIO.md §3-5,
// design/TIME_FOG_SCHEDULES.md §5.5 (resolution priority).
// ============================================================================

export const PERIODS = Object.freeze(["morning", "afternoon", "evening", "night"]);
export const PERIOD_LABEL = Object.freeze({ morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" });
export const SCHEMA_VERSION = 1;

/** A fresh clock: Day 1, morning, nothing seen yet. */
export function initialState() {
  return { schemaVersion: SCHEMA_VERSION, day: 1, period: "morning", paused: false, fogOverrides: {}, flags: {}, flagDays: {} };
}

/** Repair anything a save or a hand edit may have left odd. */
export function normalize(state) {
  const s = { ...initialState(), ...(state ?? {}) };
  s.day = Math.max(1, Math.floor(Number(s.day) || 1));
  if (!PERIODS.includes(s.period)) s.period = "morning";
  s.fogOverrides = { ...(s.fogOverrides ?? {}) };
  s.flags = { ...(s.flags ?? {}) };
  s.flagDays = { ...(s.flagDays ?? {}) };
  s.paused = !!s.paused;
  return s;
}

export const periodIndex = (p) => PERIODS.indexOf(p);
/** Absolute period count since Day 1 morning (Day 1 morning = 0). */
export const stamp = (day, period) => (day - 1) * 4 + periodIndex(period);
export const fromStamp = (n) => ({ day: Math.floor(n / 4) + 1, period: PERIODS[((n % 4) + 4) % 4] });

/** Weekday index 0..6 for a day, given the calendar's start (index of Day 1). */
export function weekdayIndex(day, calendar) {
  const start = calendar?.startWeekday ?? 0;
  return (((day - 1 + start) % 7) + 7) % 7;
}
export function weekdayName(day, calendar) {
  const names = calendar?.weekdays ?? ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7"];
  return names[weekdayIndex(day, calendar)];
}

const fogKey = (day, period) => `${day}:${period}`;

/**
 * Is it foggy at (day, period)?
 * Order: GM override for that exact slot → authored per-day entry → weekly pattern → clear.
 * calendar.fog = { days: { "3": ["evening","night"] }, weekly: { "Bellday": ["morning"] }, repeatFrom: 8 }
 * `weekly` applies to every day with no `days` entry (from `repeatFrom`, default 1).
 */
export function isFoggy(state, calendar, day = state.day, period = state.period) {
  const ov = state?.fogOverrides?.[fogKey(day, period)];
  if (typeof ov === "boolean") return ov;
  const F = calendar?.fog ?? {};
  const listed = F.days?.[String(day)];
  if (Array.isArray(listed)) return listed.includes(period);
  if (day < (F.repeatFrom ?? 1)) return false;
  const wk = F.weekly?.[weekdayName(day, calendar)];
  return Array.isArray(wk) ? wk.includes(period) : false;
}

/** Everything an event condition or the HUD needs about "now". */
export function context(state, calendar) {
  const s = normalize(state);
  return {
    day: s.day,
    period: s.period,
    weekday: weekdayName(s.day, calendar),
    weekdayIndex: weekdayIndex(s.day, calendar),
    fog: isFoggy(s, calendar),
    flags: s.flags,
    flagDays: s.flagDays,
    stamp: stamp(s.day, s.period),
  };
}

/** "Day 3 · Harvestday · Evening · Fog" */
export function label(state, calendar) {
  const c = context(state, calendar);
  return [`Day ${c.day}`, c.weekday, PERIOD_LABEL[c.period], c.fog ? "Fog" : null].filter(Boolean).join(" · ");
}

/**
 * Pocket Watch choices: every period up to one full day ahead (spec §1.2).
 * From Day 3 Evening → Night, Day 4 Morning, Day 4 Afternoon, Day 4 Evening.
 */
export function watchTargets(state, calendar, maxAhead = 4) {
  const s = normalize(state);
  const now = stamp(s.day, s.period);
  const out = [];
  for (let k = 1; k <= maxAhead; k++) {
    const t = fromStamp(now + k);
    out.push({ ...t, ahead: k, tomorrow: t.day > s.day, label: `${t.day > s.day ? "Tomorrow " : ""}${PERIOD_LABEL[t.period]}`, fog: isFoggy(s, calendar, t.day, t.period) });
  }
  return out;
}

/** Sleep target: the next morning. */
export function sleepTarget(state) {
  const s = normalize(state);
  return { day: s.day + 1, period: "morning" };
}

/**
 * Move time forward to (day, period). Never backwards (GM debug uses `setTo`).
 * Returns { state, steps } where steps lists every period passed THROUGH and
 * arrived at, in order, so skipped periods still run their schedule hooks
 * (deliveries, dated events, respawns; scenario §4 "process skipped periods").
 */
export function advanceTo(state, target) {
  const s = normalize(state);
  const from = stamp(s.day, s.period);
  const to = stamp(Math.max(1, target.day), target.period);
  if (!(to > from)) return { state: s, steps: [] };
  const steps = [];
  for (let n = from + 1; n <= to; n++) steps.push(fromStamp(n));
  return { state: { ...s, ...fromStamp(to) }, steps };
}
export function advanceBy(state, periods) {
  const s = normalize(state);
  return advanceTo(s, fromStamp(stamp(s.day, s.period) + Math.max(0, Math.floor(periods))));
}
/** GM debug: jump anywhere (also backwards). No steps are reported. */
export function setTo(state, target) {
  return { ...normalize(state), day: Math.max(1, Math.floor(target.day)), period: PERIODS.includes(target.period) ? target.period : "morning" };
}

/** Set a story flag; remember the day it first became true (for days-since). */
export function setFlag(state, key, value = true) {
  const s = normalize(state);
  s.flags = { ...s.flags, [key]: value };
  if (value && s.flagDays[key] == null) s.flagDays = { ...s.flagDays, [key]: s.day };
  return s;
}

// ── conditions ──────────────────────────────────────────────────────────────
/**
 * One condition object, all present keys must hold (AND):
 *   period: "night" | ["evening","night"]      weekday: "Harvestday" | [...]
 *   fog: true|false     dayMin / dayMax / day
 *   flag: "x" | ["x","y"]   notFlag: "x" | [...]
 *   daysSinceFlag: { flag: "x", min: 1, max?: n }
 *   any: [cond, cond]  (OR)     not: cond
 */
export function matches(cond, ctx) {
  if (!cond) return true;
  const list = (v) => (Array.isArray(v) ? v : [v]);
  if (cond.period != null && !list(cond.period).includes(ctx.period)) return false;
  if (cond.weekday != null && !list(cond.weekday).includes(ctx.weekday)) return false;
  if (cond.fog != null && !!cond.fog !== !!ctx.fog) return false;
  if (cond.day != null && ctx.day !== cond.day) return false;
  if (cond.dayMin != null && ctx.day < cond.dayMin) return false;
  if (cond.dayMax != null && ctx.day > cond.dayMax) return false;
  if (cond.flag != null && !list(cond.flag).every((f) => !!ctx.flags?.[f])) return false;
  if (cond.notFlag != null && list(cond.notFlag).some((f) => !!ctx.flags?.[f])) return false;
  if (cond.daysSinceFlag) {
    const d0 = ctx.flagDays?.[cond.daysSinceFlag.flag];
    if (d0 == null) return false;
    const since = ctx.day - d0;
    if (cond.daysSinceFlag.min != null && since < cond.daysSinceFlag.min) return false;
    if (cond.daysSinceFlag.max != null && since > cond.daysSinceFlag.max) return false;
  }
  if (cond.any && !cond.any.some((c) => matches(c, ctx))) return false;
  if (cond.not && matches(cond.not, ctx)) return false;
  return true;
}

// ── NPC routines ────────────────────────────────────────────────────────────
/**
 * routine = {
 *   npcId, name,
 *   default: { location, anchor?, activity?, dialogue? } | { present:false },
 *   schedule: { morning: {...}, afternoon: {...}, ... }            (by period)
 *   overrides: [ { priority, when: cond, present?:false, location, anchor, activity, dialogue } ]
 * }
 * Resolution (TIME_FOG_SCHEDULES §5.5): highest-priority matching override →
 * period schedule → default. Always ONE place or explicitly absent.
 * Returns { npcId, present, location, anchor, activity, dialogue, source }.
 */
export function resolveRoutine(routine, ctx) {
  const pick = (e, source) => {
    if (!e || e.present === false || e.location == null) return { npcId: routine.npcId, present: false, location: null, anchor: null, activity: e?.activity ?? null, dialogue: null, source };
    return { npcId: routine.npcId, present: true, location: e.location, anchor: e.anchor ?? null, activity: e.activity ?? null, dialogue: e.dialogue ?? null, source };
  };
  const ovs = [...(routine.overrides ?? [])].map((o, i) => ({ o, i })).sort((a, b) => (b.o.priority ?? 0) - (a.o.priority ?? 0) || a.i - b.i);
  for (const { o, i } of ovs) if (matches(o.when, ctx)) return pick(o, `override:${o.id ?? i}`);
  const sch = routine.schedule?.[ctx.period];
  if (sch) return pick(sch, `schedule:${ctx.period}`);
  return pick(routine.default, "default");
}

/** Resolve a whole cast. */
export function resolveAll(routines, ctx) {
  return (routines ?? []).map((r) => resolveRoutine(r, ctx));
}
