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
  return { schemaVersion: SCHEMA_VERSION, day: 1, period: "morning", paused: false, weatherOverrides: {}, flags: {}, flagDays: {} };
}

/** Repair anything a save or a hand edit may have left odd. */
export function normalize(state) {
  const s = { ...initialState(), ...(state ?? {}) };
  s.day = Math.max(1, Math.floor(Number(s.day) || 1));
  if (!PERIODS.includes(s.period)) s.period = "morning";
  s.weatherOverrides = { ...(s.weatherOverrides ?? {}) };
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

// ── weather (Persona 4-style calendar weather; spec M2_SYSTEMS.md §1.5) ─────
export const WEATHERS = Object.freeze(["clear", "cloudy", "rain", "storm", "fog", "snow"]);
export const WEATHER_LABEL = Object.freeze({ clear: "Clear", cloudy: "Cloudy", rain: "Rain", storm: "Storm", fog: "Fog", snow: "Snow" });
/** Natural weather only: the climate roll and the forecast never produce fog (the fog is man-made). */
export const NATURAL = Object.freeze(["clear", "cloudy", "rain", "storm", "snow"]);

const slotKey = (day, period) => `${day}:${period}`;

/** Deterministic 0..1 from (seed, day): same world, same weather, every replay. */
function rand01(seed, day) {
  let h = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(day | 0, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A day's natural weather from the climate table (weights per weather). */
export function climateWeather(calendar, day) {
  const C = calendar?.weather?.climate;
  if (!C?.weights) return "clear";
  const entries = Object.entries(C.weights).filter(([w, n]) => NATURAL.includes(w) && n > 0);
  const total = entries.reduce((a, [, n]) => a + n, 0);
  if (!total) return "clear";
  let r = rand01(C.seed ?? 1, day) * total;
  for (const [w, n] of entries) { if ((r -= n) < 0) return w; }
  return entries.at(-1)[0];
}

/** An authored entry: a string = whole day; an object = per period ({ evening: "fog" }), with "day" for the rest. */
function authored(entry, period) {
  if (entry == null) return null;
  if (typeof entry === "string") return entry;
  return entry[period] ?? entry.day ?? null;
}

/**
 * The day's NATURAL weather (what the forecast shows): authored natural entry
 * for the day → weekly pattern → climate roll. Fog entries are ignored here.
 */
export function naturalWeather(calendar, day) {
  const W = calendar?.weather ?? {};
  const pick = (e) => { const v = typeof e === "string" ? e : e?.day; return NATURAL.includes(v) ? v : null; };
  const d = pick(W.days?.[String(day)]);
  if (d) return d;
  if (day >= (W.repeatFrom ?? 1)) { const wk = pick(W.weekly?.[weekdayName(day, calendar)]); if (wk) return wk; }
  return climateWeather(calendar, day);
}

/**
 * The weather at (day, period). Order: GM override for that slot → authored
 * day entry → weekly pattern (from repeatFrom) → the day's natural weather.
 */
export function weatherAt(state, calendar, day = state.day, period = state.period) {
  const ov = state?.weatherOverrides?.[slotKey(day, period)];
  if (WEATHERS.includes(ov)) return ov;
  const W = calendar?.weather ?? {};
  const off = (w) => (w === "fog" && fogOffOn(state, calendar, day) ? naturalWeather(calendar, day) : w);
  const d = authored(W.days?.[String(day)], period);
  if (WEATHERS.includes(d)) return off(d);
  if (day >= (W.repeatFrom ?? 1)) { const wk = authored(W.weekly?.[weekdayName(day, calendar)], period); if (WEATHERS.includes(wk)) return off(wk); }
  return naturalWeather(calendar, day);
}

/**
 * Opt-in, from the calendar content: `fogOff: { whenSwitch: "fogSystemDisabled" }`. From the day that story switch
 * turned on (the time system's flagDays record), the calendar's scheduled fog is gone: those periods show the
 * natural weather instead. A GM weather override still wins. The switch turning off again brings the schedule back.
 */
export function fogOffOn(state, calendar, day = state?.day) {
  const sw = calendar?.fogOff?.whenSwitch;
  if (!sw) return false;
  const since = state?.flagDays?.[sw];
  return since != null && day >= since;
}

/** The weather the calendar schedules at (day, period): authored day entry, then the weekly pattern, then natural weather.
 * No GM override and no fogOff: what was planned, for "the fog should have come" checks. */
export function scheduledWeather(calendar, day, period) {
  const W = calendar?.weather ?? {};
  const d = authored(W.days?.[String(day)], period);
  if (WEATHERS.includes(d)) return d;
  if (day >= (W.repeatFrom ?? 1)) { const wk = authored(W.weekly?.[weekdayName(day, calendar)], period); if (WEATHERS.includes(wk)) return wk; }
  return naturalWeather(calendar, day);
}

/** A period whose scheduled fog was switched off by calendar.fogOff, on a day AFTER the day the switch turned on
 * (the shutdown day itself never counts: the party may have shut the valve during that evening's fog). */
export function skippedFog(state, calendar, p) {
  const sw = calendar?.fogOff?.whenSwitch;
  const since = sw ? state?.flagDays?.[sw] : null;
  return since != null && Number(p?.day) > since && scheduledWeather(calendar, Number(p.day), p.period) === "fog";
}

export const isFoggy = (state, calendar, day = state.day, period = state.period) => weatherAt(state, calendar, day, period) === "fog";
/** Persona: sunny/cloudy = good weather, rain/thunder = poor. Fog and snow count as neither. */
export const isBadWeather = (w) => w === "rain" || w === "storm";

/** Forecast for the next n days: natural weather only (it never predicts the fog). */
export function forecast(state, calendar, n = 3) {
  const s = normalize(state);
  return Array.from({ length: n }, (_, i) => { const day = s.day + 1 + i; return { day, weekday: weekdayName(day, calendar), weather: naturalWeather(calendar, day), date: dateOf(day, calendar) }; });
}

// ── dates (month names; Persona calendar page) ───────────────────────────────
/** Day N → { month, monthIndex, dayOfMonth, text }. calendar.months = [{ name, days }], calendar.startDate = { month: 0, day: 12 } */
export function dateOf(day, calendar) {
  const months = calendar?.months;
  if (!Array.isArray(months) || !months.length) return { month: null, monthIndex: null, dayOfMonth: day, text: `Day ${day}` };
  let m = calendar.startDate?.month ?? 0, d = (calendar.startDate?.day ?? 1) + (day - 1);
  for (let guard = 0; guard < 1000 && d > months[m].days; guard++) { d -= months[m].days; m = (m + 1) % months.length; }
  return { month: months[m].name, monthIndex: m, dayOfMonth: d, text: `${months[m].name} ${d}` };
}

/** Everything an event condition or the HUD needs about "now". */
export function context(state, calendar) {
  const s = normalize(state);
  return {
    day: s.day,
    period: s.period,
    weekday: weekdayName(s.day, calendar),
    weekdayIndex: weekdayIndex(s.day, calendar),
    weather: weatherAt(s, calendar),
    fog: isFoggy(s, calendar),
    sky: naturalWeather(calendar, s.day), // natural weather under any artificial fog (forecast value)
    date: dateOf(s.day, calendar),
    flags: s.flags,
    flagDays: s.flagDays,
    stamp: stamp(s.day, s.period),
  };
}

/** "Day 3 · Harvestday · Evening · Fog" */
export function label(state, calendar) {
  const c = context(state, calendar);
  return [c.date.month ? c.date.text : `Day ${c.day}`, c.weekday, PERIOD_LABEL[c.period], c.weather !== "clear" ? WEATHER_LABEL[c.weather] : null].filter(Boolean).join(" · ");
}

/**
 * Pocket Watch choices: every period up to one full day ahead (spec §1.2).
 * From Day 3 Evening → Night, Day 4 Morning, Day 4 Afternoon, Day 4 Evening.
 */
export function watchTargets(state, calendar, maxAhead = 4, flags = null) {
  const s = normalize(state);
  const now = stamp(s.day, s.period);
  const stopOn = fogStopActive(s, calendar, flags);
  const out = [];
  for (let k = 1; k <= maxAhead; k++) {
    const t = fromStamp(now + k);
    out.push({ ...t, ahead: k, tomorrow: t.day > s.day, label: `${t.day > s.day ? "Tomorrow " : ""}${PERIOD_LABEL[t.period]}`, weather: weatherAt(s, calendar, t.day, t.period) });
    if (stopOn && fogArrivesAt(s, calendar, now + k)) break; // waiting stops when the fog rolls in
  }
  return out;
}

/** True when the period at stamp `n` is foggy and the one before it is not (the fog rolls in). */
function fogArrivesAt(state, calendar, n) {
  if (n < 1) return false;
  const t = fromStamp(n), p = fromStamp(n - 1);
  return weatherAt(state, calendar, t.day, t.period) === "fog" && weatherAt(state, calendar, p.day, p.period) !== "fog";
}

/**
 * Opt-in, from the calendar content: `fogStop: true` (every fog) or
 * `fogStop: { untilSwitch: "firstFogSeen" }` (only until that switch/time flag is on).
 * Absent = waits and sleep run through fog as before.
 */
function fogStopActive(state, calendar, flags) {
  const cfg = calendar?.fogStop;
  if (!cfg) return false;
  if (cfg === true) return true;
  const sw = cfg.untilSwitch;
  return !(sw && (flags?.[sw] || state?.flags?.[sw]));
}

/**
 * The first period in (now, target] where the fog rolls in, or null.
 * When the calendar opts in (fogStop), the Pocket Watch and sleep stop there, so
 * a story fog isn't skipped: the skip pauses and hands control back (SPINE
 * §Calendar skips; fog events are step-in tiles that need the party in the fog).
 * A fog that is already out when the wait starts doesn't stop it.
 */
export function fogStop(state, calendar, target, flags = null) {
  const s = normalize(state);
  if (!fogStopActive(s, calendar, flags)) return null;
  const from = stamp(s.day, s.period), to = stamp(Math.max(1, target.day), target.period);
  for (let n = from + 1; n <= to; n++) if (fogArrivesAt(s, calendar, n)) return fromStamp(n);
  return null;
}

/** Sleep target: the next morning, or the fog's arrival when the calendar's fogStop applies. */
export function sleepTarget(state, calendar = null, flags = null) {
  const s = normalize(state);
  const morning = { day: s.day + 1, period: "morning" };
  return (calendar && fogStop(s, calendar, morning, flags)) || morning;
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
 *   fog: true|false     weather: "rain" | ["rain","storm"]     badWeather: true|false
 *   dayMin / dayMax / day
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
  if (cond.weather != null && !list(cond.weather).includes(ctx.weather)) return false;
  if (cond.badWeather != null && !!cond.badWeather !== (isBadWeather(ctx.weather) || isBadWeather(ctx.sky))) return false;
  if (cond.sky != null && !list(cond.sky).includes(ctx.sky)) return false;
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

// ── sky: how a map looks at this time ────────────────────────────────────────
// mode "outdoor" = streets/fields (weather effect + day/night darkness),
// "indoor" = rooms (no weather, lamps keep it brighter at night),
// "painted" = a painted street with its own day/night art and grade
// (map-system/painted-look.js): the weather effect only, no darkness.
// Anything else = the map is left alone.
const DARK = Object.freeze({
  outdoor: { morning: 0, afternoon: 0.05, evening: 0.45, night: 0.8 },
  indoor:  { morning: 0, afternoon: 0, evening: 0.15, night: 0.35 },
  painted: { morning: 0, afternoon: 0, evening: 0, night: 0 },
});
const FX = Object.freeze({ rain: "rain", storm: "rainStorm", snow: "snow", fog: "fog" });

/** { weatherFx, darkness } for a map in this context, or null when the map has no sky mode. */
/**
 * The context a map's sky is drawn from. A map flagged fog-free (scene flag skyFogFree: places outside the town the
 * story says the man-made fog never reaches, like the lake and the watchtower) shows the natural weather under the
 * fog (ctx.sky). Everything else (routines, events, the HUD) keeps the real fog.
 */
export function skyContext(ctx, fogFree = false) {
  if (!fogFree || !ctx || ctx.weather !== "fog") return ctx;
  return { ...ctx, weather: ctx.sky ?? "clear", fog: false };
}

/** { weatherFx, darkness } for a map in this context, or null when the map has no sky mode.
 *  opts.roofed: the map is under a roof (a painted interior, paintedLook.interior): no weather effect, ever (12-27: rain
 *  and the fog were drawn inside the town's 18 painted interiors). */
export function skyLook(ctx, mode, opts = {}) {
  const d = DARK[mode]; if (!d || !ctx) return null;
  let darkness = d[ctx.period] ?? 0;
  if (mode === "outdoor") {
    if (ctx.weather === "storm") darkness += 0.2;
    else if (ctx.weather === "rain" || ctx.weather === "fog") darkness += 0.1;
    else if (ctx.weather === "cloudy") darkness += 0.05;
  }
  return { weatherFx: !opts.roofed && (mode === "outdoor" || mode === "painted") ? (FX[ctx.weather] ?? "") : "", darkness: Math.round(Math.min(0.9, darkness) * 100) / 100 };
}

/**
 * Appointments that ended unseen. A routine override may carry
 *   missed: { setSwitch: "M2_RECEIPT_LEFT" }
 * (e.g. Goldwyn's delivery night). When time moves past a period in which that
 * override was the NPC's active entry and the party recorded no meeting with the
 * NPC there in that period, the switch is returned for the caller to turn on
 * (missed-delivery fallback: tracks and a receipt stay behind).
 *   ended  : [{ day, period }] periods that FINISHED during the advance
 *   ctxAt  : ({ day, period }) => context for that period
 *   wasMet : (npcId, location, day, period) => boolean
 */
export function missedAppointments(routines, ended, ctxAt, wasMet) {
  const out = [];
  for (const when of ended ?? []) {
    const ctx = ctxAt(when);
    for (const r of routines ?? []) {
      const res = resolveRoutine(r, ctx);
      const id = String(res.source ?? "").startsWith("override:") ? res.source.slice(9) : null;
      const ov = id == null ? null : (r.overrides ?? []).find((o, i) => String(o.id ?? i) === id);
      if (!ov?.missed?.setSwitch || !res.present) continue;
      if (wasMet(r.npcId, res.location, when.day, when.period)) continue;
      out.push({ npcId: r.npcId, override: id, setSwitch: ov.missed.setSwitch, day: when.day, period: when.period });
    }
  }
  return out;
}

/** Periods that finished when the clock went from `from` through `steps` (the last step is the new now). */
export function endedPeriods(from, steps) {
  if (!steps?.length) return [];
  return [{ day: from.day, period: from.period }, ...steps.slice(0, -1).map((s) => ({ day: s.day, period: s.period }))];
}

/**
 * Story world events (opt-in, calendar.worldEvents): offscreen changes that happen when a given period ends, whether
 * the party is there or not (Mistilteinn S11A: Roland's last stand at the end of Day 1 night).
 *   { id, endOf: { day, period }, ifAll: [switch...], ifNone: [switch...], set: [switch...],
 *     setIf: [{ switch, ifAll, ifNone }], doneSwitch }
 * Instead of endOf, onSkippedFog: "<period>" (or true = any period) fires when such a period ends with its scheduled
 * fog switched off (opts.skippedFog(p), see skippedFog): "the fog never came".
 * Fires once per crossing of endOf (a skip or sleep past it counts) while its switch checks hold. setIf is read
 * BEFORE anything is set (a snapshot: who was there when it happened). doneSwitch, when given, makes it fire only once
 * and is set with the rest. sw(name) -> bool. Returns [{ id, set: [switch...] }] in content order.
 */
export function dueWorldEvents(events, ended, sw, opts = {}) {
  const out = [];
  const holds = (c) => (c?.ifAll ?? []).every((n) => sw(n)) && !(c?.ifNone ?? []).some((n) => sw(n));
  for (const ev of Array.isArray(events) ? events : []) {
    const at = ev?.endOf, sk = ev?.onSkippedFog;
    const hit = at ? (ended ?? []).some((p) => p.day === Number(at.day) && p.period === at.period)
      : sk ? typeof opts.skippedFog === "function" && (ended ?? []).some((p) => (sk === true || p.period === sk) && opts.skippedFog(p)) : false;
    if (!hit) continue;
    if (ev.doneSwitch && sw(ev.doneSwitch)) continue;
    if (!holds(ev)) continue;
    const set = [...(ev.set ?? [])];
    for (const c of ev.setIf ?? []) if (c?.switch && holds(c)) set.push(c.switch);
    if (ev.doneSwitch) set.push(ev.doneSwitch);
    out.push({ id: String(ev.id ?? ""), set: [...new Set(set)] });
  }
  return out;
}

/** Resolve a whole cast. */
export function resolveAll(routines, ctx) {
  return (routines ?? []).map((r) => resolveRoutine(r, ctx));
}
