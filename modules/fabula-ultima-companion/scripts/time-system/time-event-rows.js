// ============================================================================
// Time System — event rows (games with the time system only).
//
//   Pass Time    move the clock forward N periods, or to the next Morning /
//                Afternoon / Evening / Night. For actions that cost time
//                ("Searching the archive takes until evening").
//   Sleep        to the next morning (inn beds, camp).
//   Set Weather  force the weather for this period (or clear back to Auto),
//                e.g. the first fog rolling in during a scene.
//
// Registered on "ready" and only when FU.Time is enabled, so the row picker
// of a game without the clock (Dragonslayer) is unchanged. Rows run on the
// GM, so they use the GM ops (no Pocket Watch permission check).
// ============================================================================

const PERIODS = ["morning", "afternoon", "evening", "night"];
const WEATHERS = ["clear", "cloudy", "rain", "storm", "fog", "snow"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function register() {
  const ES = window.oni?.EventSystem;
  const R = ES?.EventRegistry;
  const Time = globalThis.FU?.Time;
  if (!R || !Time?.enabled) return;

  const done = (r, type) => (r?.ok === false ? { ok: false, type, error: String(r.reason ?? "time request refused") } : { ok: true, type });

  R.register({
    type: "timePass",
    label: "Pass Time",
    category: "Time",
    defaultData: { type: "timePass", mode: "until", until: "evening", periods: 1 },
    summary: (row) => (row.mode === "periods" ? `Pass ${row.periods ?? 1} period(s)` : `Pass time until ${cap(row.until ?? "evening")}`),
    execute: async (row) => {
      const T = globalThis.FU.Time;
      if (row.mode === "periods") return done(await T.request("advanceBy", { periods: Math.max(1, Number(row.periods) || 1), reason: "event" }), "timePass");
      const st = T.state();
      const want = PERIODS.includes(row.until) ? row.until : "evening";
      // the next time it is `want` (later today, else tomorrow); never backwards
      const day = PERIODS.indexOf(want) > PERIODS.indexOf(st.period) ? st.day : st.day + 1;
      return done(await T.request("advanceTo", { target: { day, period: want }, reason: "event" }), "timePass");
    },
    buildFields: (row, kit) => kit.fields(
      kit.field("Pass", `<select class="tm-mode">${kit.options([["until", "until the next…"], ["periods", "a number of periods"]], row.mode ?? "until")}</select>`),
      kit.field("Until", `<select class="tm-until">${kit.options(PERIODS.map((p) => [p, cap(p)]), row.until ?? "evening")}</select>`),
      kit.field("Periods", kit.numberInput("tm-periods", row.periods ?? 1, { min: 1, step: 1 })),
      kit.field("Note", `<span>Plays the watch transition for everyone. NPC routines, fog and field monsters update to the new time.</span>`)
    ),
    collectFields: (rowEl, kit) => ({
      mode: kit.own(rowEl, ".tm-mode")?.value === "periods" ? "periods" : "until",
      until: kit.own(rowEl, ".tm-until")?.value ?? "evening",
      periods: kit.readNumber(rowEl, ".tm-periods", 1),
    }),
  });

  R.register({
    type: "timeSleep",
    label: "Sleep",
    category: "Time",
    defaultData: { type: "timeSleep" },
    summary: () => "Sleep until the next morning",
    execute: async () => done(await globalThis.FU.Time.request("advanceTo", { target: (() => { const s = globalThis.FU.Time.state(); return { day: s.day + 1, period: "morning" }; })(), reason: "sleep" }), "timeSleep"),
    buildFields: (row, kit) => kit.fields(kit.field("Sleep", `<span>Moves the clock to the next morning, with the calendar page turning.</span>`)),
    collectFields: () => ({}),
  });

  R.register({
    type: "timeWeather",
    label: "Set Weather",
    category: "Time",
    defaultData: { type: "timeWeather", weather: "fog" },
    summary: (row) => (row.weather ? `Weather now: ${cap(row.weather)}` : "Weather back to Auto"),
    execute: async (row) => done(await globalThis.FU.Time.request("setWeather", { weather: WEATHERS.includes(row.weather) ? row.weather : null }), "timeWeather"),
    buildFields: (row, kit) => kit.fields(
      kit.field("Weather", `<select class="tm-weather">${kit.options([["", "Auto (the calendar's)"], ...WEATHERS.map((w) => [w, cap(w)])], row.weather ?? "")}</select>`),
      kit.field("Note", `<span>For this period only. The almanac forecast is not changed.</span>`)
    ),
    collectFields: (rowEl, kit) => ({ weather: kit.own(rowEl, ".tm-weather")?.value || "" }),
  });
}

Hooks.once("fuTimeReady", register);
