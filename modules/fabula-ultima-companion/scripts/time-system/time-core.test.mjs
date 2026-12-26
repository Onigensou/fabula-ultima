// ============================================================================
// Time System — pure core tests.
//
//     node scripts/time-system/time-core.test.mjs
//
// Data = the M2 slice scenario (binder design/M2_SLICE_SCENARIO.md §3-5):
// Suncrest..Bellday week, fog on Days 1/3/5 evening+night, Bellday morning fog,
// Goldwyn's routine with the foggy Suncrest/Crownday night delivery.
// ============================================================================

import * as T from "./time-core.js";

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`}`);
};

const EN = { evening: "fog", night: "fog" };
const CAL = {
  weekdays: ["Suncrest", "Brookday", "Harvestday", "Hearthday", "Crownday", "Moonday", "Bellday"],
  startWeekday: 0,
  weather: {
    days: { 1: EN, 2: "clear", 3: EN, 4: "rain", 5: EN, 6: "clear", 7: { morning: "fog" } },
    weekly: { Suncrest: EN, Harvestday: EN, Crownday: EN, Bellday: { morning: "fog" } },
    repeatFrom: 8,
  },
};
const at = (day, period, extra = {}) => ({ ...T.initialState(), day, period, ...extra });

// calendar
eq("Day 1 is Suncrest", T.weekdayName(1, CAL), "Suncrest");
eq("Day 3 is Harvestday", T.weekdayName(3, CAL), "Harvestday");
eq("Day 8 wraps to Suncrest", T.weekdayName(8, CAL), "Suncrest");
eq("Day 14 is Bellday", T.weekdayName(14, CAL), "Bellday");
eq("label", T.label(at(3, "evening"), CAL), "Day 3 · Harvestday · Evening · Fog");
eq("label clear", T.label(at(2, "morning"), CAL), "Day 2 · Brookday · Morning");

// fog
eq("Day 1 afternoon clear", T.isFoggy(at(1, "afternoon"), CAL), false);
eq("Day 1 evening fog", T.isFoggy(at(1, "evening"), CAL), true);
eq("Day 2 night clear", T.isFoggy(at(2, "night"), CAL), false);
eq("Day 7 morning fog (daylight fog)", T.isFoggy(at(7, "morning"), CAL), true);
eq("Day 7 night clear", T.isFoggy(at(7, "night"), CAL), false);
eq("Day 10 (Harvestday) evening repeats weekly fog", T.isFoggy(at(10, "evening"), CAL), true);
eq("Day 11 (Hearthday) evening clear", T.isFoggy(at(11, "evening"), CAL), false);
eq("GM override clears a scheduled fog", T.isFoggy(at(1, "night", { weatherOverrides: { "1:night": "clear" } }), CAL), false);
eq("GM override forces fog", T.isFoggy(at(2, "morning", { weatherOverrides: { "2:morning": "fog" } }), CAL), true);

// weather (Persona-style)
const CLIM = { ...CAL, weather: { ...CAL.weather, climate: { seed: 7, weights: { clear: 5, cloudy: 3, rain: 2, storm: 1, fog: 99 } } } };
eq("Day 4 authored rain all day", [T.weatherAt(at(4, "morning"), CAL), T.weatherAt(at(4, "night"), CAL)], ["rain", "rain"]);
eq("rain is bad weather", T.isBadWeather("rain"), true);
eq("fog is not bad weather", T.isBadWeather("fog"), false);
eq("condition weather list", T.matches({ weather: ["rain", "storm"] }, T.context(at(4, "afternoon"), CAL)), true);
eq("condition badWeather false on fog night", T.matches({ badWeather: false }, T.context(at(1, "night"), CAL)), true);
{
  const days = Array.from({ length: 60 }, (_, i) => T.climateWeather(CLIM, 20 + i));
  eq("climate never rolls fog (weight ignored)", days.includes("fog"), false);
  eq("climate is deterministic", T.climateWeather(CLIM, 33), T.climateWeather(CLIM, 33));
  eq("climate varies", new Set(days).size > 2, true);
  const fc = T.forecast(at(2, "evening"), CLIM, 3);
  eq("forecast covers next 3 days", fc.map((d) => d.day), [3, 4, 5]);
  eq("forecast never predicts the fog (Day 3 shows natural weather)", fc[0].weather !== "fog", true);
  eq("forecast shows authored rain", fc[1].weather, "rain");
  eq("Day 3 evening is still fog in reality", T.weatherAt(at(3, "evening"), CLIM), "fog");
  eq("Day 3 morning falls to the day's natural weather", T.weatherAt(at(3, "morning"), CLIM), T.naturalWeather(CLIM, 3));
}
// dates
{
  const DC = { ...CAL, months: [{ name: "Harvestmoon", days: 30 }, { name: "Frostfall", days: 30 }], startDate: { month: 0, day: 27 } };
  eq("Day 1 date", T.dateOf(1, DC).text, "Harvestmoon 27");
  eq("Day 5 rolls into next month", T.dateOf(5, DC).text, "Frostfall 1");
  eq("label uses the date when months exist", T.label(at(3, "evening"), DC), "Harvestmoon 29 · Harvestday · Evening · Fog");
  eq("no months -> Day N", T.dateOf(9, CAL).text, "Day 9");
}

// advancing
{
  const { state, steps } = T.advanceTo(at(1, "afternoon"), { day: 2, period: "morning" });
  eq("advance afternoon -> next morning lands", [state.day, state.period], [2, "morning"]);
  eq("advance reports every skipped period", steps.map((s) => `${s.day}:${s.period}`), ["1:evening", "1:night", "2:morning"]);
}
eq("advance backwards does nothing", T.advanceTo(at(2, "evening"), { day: 2, period: "morning" }).steps.length, 0);
eq("advanceBy 3 from night", (({ state }) => [state.day, state.period])(T.advanceBy(at(4, "night"), 3)), [5, "evening"]);
eq("sleep from Day 1 evening -> Day 2 morning", T.sleepTarget(at(1, "evening")), { day: 2, period: "morning" });
eq("sleep from Day 1 night -> Day 2 morning", T.sleepTarget(at(1, "night")), { day: 2, period: "morning" });
eq("watch targets from Day 3 evening", T.watchTargets(at(3, "evening"), CAL).map((t) => t.label), ["Night", "Tomorrow Morning", "Tomorrow Afternoon", "Tomorrow Evening"]);
eq("watch target shows fog", T.watchTargets(at(3, "evening"), CAL)[0].weather, "fog");
eq("setTo goes backwards (GM)", [T.setTo(at(5, "night"), { day: 1, period: "evening" }).day], [1]);
eq("normalize repairs junk", (({ day, period }) => [day, period])(T.normalize({ day: -3, period: "teatime" })), [1, "morning"]);

// flags + days-since
{
  let s = T.setFlag(at(2, "afternoon"), "asked_edwin");
  eq("flag remembers first day", s.flagDays.asked_edwin, 2);
  s = T.setFlag({ ...s, day: 4 }, "asked_edwin");
  eq("re-setting keeps the first day", s.flagDays.asked_edwin, 2);
  const invoice = { daysSinceFlag: { flag: "asked_edwin", min: 1 } };
  eq("invoice not same day", T.matches(invoice, T.context({ ...s, day: 2 }, CAL)), false);
  eq("invoice next day", T.matches(invoice, T.context({ ...s, day: 3 }, CAL)), true);
  eq("days-since needs the flag", T.matches(invoice, T.context(at(9, "morning"), CAL)), false);
}

// conditions
const ctx = (d, p, extra) => T.context(at(d, p, extra), CAL);
eq("weekday list", T.matches({ weekday: ["Suncrest", "Crownday"] }, ctx(5, "night")), true);
eq("period mismatch", T.matches({ period: "night" }, ctx(5, "evening")), false);
eq("fog false", T.matches({ fog: false }, ctx(2, "night")), true);
eq("any/or", T.matches({ any: [{ day: 9 }, { weekday: "Bellday" }] }, ctx(7, "morning")), true);
eq("not", T.matches({ not: { fog: true } }, ctx(1, "night")), false);
eq("notFlag", T.matches({ notFlag: "goldwyn_out" }, ctx(1, "night", { flags: { goldwyn_out: true } })), false);

// Goldwyn's routine (scenario §5)
const GOLDWYN = {
  npcId: "NPC03", name: "Goldwyn",
  default: { present: false },
  schedule: {
    morning: { location: "T05", anchor: "goldwyn_desk", activity: "receiving_orders", dialogue: "goldwyn_morning" },
    afternoon: { location: "T06", anchor: "warehouse_desk", activity: "checking_inventory", dialogue: "goldwyn_afternoon" },
    evening: { location: "T02", anchor: "inn_table_goldwyn", activity: "supper", dialogue: "goldwyn_evening" },
    night: { present: false, activity: "home_offmap" },
  },
  overrides: [
    { id: "defeated", priority: 100, when: { flag: "goldwyn_out" }, present: false },
    { id: "delivery", priority: 50, when: { period: "night", fog: true, weekday: ["Suncrest", "Crownday"] }, location: "R05-B", anchor: "windmill_cart", activity: "unloading", dialogue: "goldwyn_caught" },
  ],
};
const where = (d, p, extra) => { const r = T.resolveRoutine(GOLDWYN, ctx(d, p, extra)); return r.present ? r.location : "absent"; };
eq("Goldwyn Day 1 morning at the Guild", where(1, "morning"), "T05");
eq("Goldwyn Day 1 afternoon at the warehouse", where(1, "afternoon"), "T06");
eq("Goldwyn Day 1 evening at the inn", where(1, "evening"), "T02");
eq("Goldwyn Day 1 night (fog, Suncrest) at the windmill", where(1, "night"), "R05-B");
eq("Goldwyn Day 3 night (fog, Harvestday) home: no delivery", where(3, "night"), "absent");
eq("Goldwyn Day 5 night (fog, Crownday) at the windmill", where(5, "night"), "R05-B");
eq("Goldwyn Day 2 night (clear) home", where(2, "night"), "absent");
eq("Goldwyn Day 8 night (Suncrest, weekly fog) delivers", where(8, "night"), "R05-B");
eq("Goldwyn GM-cleared Day 1 night: no delivery", where(1, "night", { weatherOverrides: { "1:night": "clear" } }), "absent");
eq("Goldwyn defeated beats everything", where(1, "morning", { flags: { goldwyn_out: true } }), "absent");
eq("resolve source names the override", T.resolveRoutine(GOLDWYN, ctx(1, "night")).source, "override:delivery");

// Pip: Harvestday afternoon only
const PIP = { npcId: "PIP", default: { present: false }, overrides: [{ id: "market", priority: 10, when: { weekday: "Harvestday", period: "afternoon" }, location: "T01", anchor: "fountain" }] };
eq("Pip on Harvestday afternoon", T.resolveRoutine(PIP, ctx(3, "afternoon")).location, "T01");
eq("Pip absent Harvestday morning", T.resolveRoutine(PIP, ctx(3, "morning")).present, false);
eq("Pip back next Harvestday (Day 10)", T.resolveRoutine(PIP, ctx(10, "afternoon")).location, "T01");

// missed appointments (delivery fallback)
{
  const ROUT = [{ npcId: "G", schedule: { night: { location: null } }, overrides: [{ id: "delivery", priority: 10, when: { period: "night", fog: true }, location: "R05-B", anchor: "cart", missed: { setSwitch: "RECEIPT" } }] }];
  const ctxAt = ({ day, period }) => ({ day, period, fog: day === 1, weekday: "x", weather: day === 1 ? "fog" : "clear" });
  eq("ended periods: from + all but the new now", T.endedPeriods({ day: 1, period: "evening" }, [{ day: 1, period: "night" }, { day: 2, period: "morning" }]), [{ day: 1, period: "evening" }, { day: 1, period: "night" }]);
  eq("ended periods: no move, nothing ended", T.endedPeriods({ day: 1, period: "evening" }, []), []);
  const ended = [{ day: 1, period: "evening" }, { day: 1, period: "night" }];
  eq("slept through the delivery: switch", T.missedAppointments(ROUT, ended, ctxAt, () => false).map((m) => m.setSwitch), ["RECEIPT"]);
  eq("met him at the cart: no switch", T.missedAppointments(ROUT, ended, ctxAt, (n, loc, d, p) => n === "G" && loc === "R05-B" && d === 1 && p === "night"), []);
  eq("no fog that night: no delivery, nothing missed", T.missedAppointments(ROUT, [{ day: 2, period: "night" }], ctxAt, () => false), []);
}

// opt-in fog stop (fog Days 1/3/5 evening+night)
{
  const FS = { ...CAL, fogStop: { untilSwitch: "firstFogSeen" } };
  eq("no fogStop in the calendar: watch runs through the fog", T.watchTargets(at(1, "morning"), CAL).length, 4);
  eq("no fogStop in the calendar: sleep to the next morning", T.sleepTarget(at(1, "afternoon"), CAL), { day: 2, period: "morning" });
  eq("watch from Day 1 morning stops at the evening fog", T.watchTargets(at(1, "morning"), FS).map((t) => t.period), ["afternoon", "evening"]);
  eq("watch inside the fog runs on (fog already out)", T.watchTargets(at(1, "evening"), FS).map((t) => `${t.day}${t.period}`), ["1night", "2morning", "2afternoon", "2evening"]);
  eq("watch from Day 2 morning: no fog on Day 2", T.watchTargets(at(2, "morning"), FS).length, 4);
  eq("switch on: the watch no longer stops", T.watchTargets(at(1, "morning"), FS, 4, { firstFogSeen: true }).length, 4);
  eq("fogStop: afternoon to tomorrow morning hits the evening fog", T.fogStop(at(1, "afternoon"), FS, { day: 2, period: "morning" }), { day: 1, period: "evening" });
  eq("fogStop: nothing on a clear stretch", T.fogStop(at(2, "morning"), FS, { day: 2, period: "night" }), null);
  eq("sleep on Day 1 afternoon wakes at the fog", T.sleepTarget(at(1, "afternoon"), FS), { day: 1, period: "evening" });
  eq("sleep on Day 1 afternoon after the first fog: next morning", T.sleepTarget(at(3, "afternoon"), FS, { firstFogSeen: true }), { day: 4, period: "morning" });
  eq("sleep in the fog night: next morning", T.sleepTarget(at(1, "night"), FS), { day: 2, period: "morning" });
  eq("sleep with no calendar: next morning", T.sleepTarget(at(1, "afternoon")), { day: 2, period: "morning" });
  eq("fogStop: true stops at every fog", T.sleepTarget(at(3, "afternoon"), { ...CAL, fogStop: true }, { firstFogSeen: true }), { day: 3, period: "evening" });
}

// fog off (Mistilteinn S33A: the party shuts the fog machinery down)
{
  const FO = { ...CAL, fogOff: { whenSwitch: "fogSystemDisabled" } };
  eq("fogOff: scheduled fog while the switch is off", T.weatherAt(at(3, "evening"), FO), "fog");
  eq("fogOff: no fog from the day the switch turned on", T.weatherAt(at(3, "evening", { flagDays: { fogSystemDisabled: 3 } }), FO), T.naturalWeather(FO, 3));
  eq("fogOff: later fog days are gone too", T.isFoggy(at(10, "evening", { flagDays: { fogSystemDisabled: 3 } }), FO), false);
  eq("fogOff: days before the switch keep their fog", T.weatherAt(at(1, "evening", { flagDays: { fogSystemDisabled: 3 } }), FO), "fog");
  eq("fogOff: authored rain is untouched", T.weatherAt(at(4, "day", { flagDays: { fogSystemDisabled: 1 } }), FO), "rain");
  eq("fogOff: a GM fog override still wins", T.weatherAt(at(5, "evening", { flagDays: { fogSystemDisabled: 1 }, weatherOverrides: { "5:evening": "fog" } }), FO), "fog");
  eq("fogOff: no calendar opt-in = no change", T.weatherAt(at(3, "evening", { flagDays: { fogSystemDisabled: 1 } }), CAL), "fog");
  eq("fogOff: the watch no longer stops for fog", T.watchTargets(at(3, "morning", { flagDays: { fogSystemDisabled: 2 } }), { ...FO, fogStop: true }).length, 4);
}

// sky look
eq("sky: unknown mode leaves the map alone", T.skyLook({ period: "night", weather: "clear" }, "dungeon"), null);
eq("sky: outdoor clear morning", T.skyLook({ period: "morning", weather: "clear" }, "outdoor"), { weatherFx: "", darkness: 0 });
eq("sky: outdoor rainy evening", T.skyLook({ period: "evening", weather: "rain" }, "outdoor"), { weatherFx: "rain", darkness: 0.55 });
eq("sky: outdoor storm night is capped", T.skyLook({ period: "night", weather: "storm" }, "outdoor"), { weatherFx: "rainStorm", darkness: 0.9 });
eq("sky: painted interior never draws weather", T.skyLook({ period: "night", weather: "fog" }, "painted", { roofed: true }), { weatherFx: "", darkness: 0 });
eq("sky: painted street still draws rain", T.skyLook({ period: "afternoon", weather: "rain" }, "painted").weatherFx, "rain");
eq("sky: outdoor fog", T.skyLook({ period: "afternoon", weather: "fog" }, "outdoor").weatherFx, "fog");
eq("sky: fog-free map shows the sky under the fog", T.skyContext({ period: "evening", weather: "fog", fog: true, sky: "cloudy" }, true), { period: "evening", weather: "cloudy", fog: false, sky: "cloudy" });
eq("sky: fog-free map without a sky value is clear", T.skyContext({ period: "evening", weather: "fog", fog: true }, true).weather, "clear");
eq("sky: fog-free map keeps real rain", T.skyContext({ period: "evening", weather: "rain", fog: false, sky: "rain" }, true).weather, "rain");
eq("sky: ordinary map keeps the fog", T.skyContext({ period: "evening", weather: "fog", fog: true, sky: "clear" }, false).weather, "fog");
eq("sky: painted night stays undarkened (the art is the night)", T.skyLook({ period: "night", weather: "storm" }, "painted"), { weatherFx: "rainStorm", darkness: 0 });
eq("sky: painted fog shows the fog effect", T.skyLook({ period: "evening", weather: "fog" }, "painted"), { weatherFx: "fog", darkness: 0 });
eq("sky: indoor never rains", T.skyLook({ period: "night", weather: "storm" }, "indoor"), { weatherFx: "", darkness: 0.35 });

// ── world events (calendar.worldEvents) ──
{
  const WE = [{ id: "S11A", endOf: { day: 1, period: "night" }, ifAll: ["pursuit"], ifNone: ["rescued", "dead"], set: ["dead"],
    setIf: [{ switch: "witM", ifAll: ["milleTaken"], ifNone: ["milleFree"] }, { switch: "witC", ifNone: ["cecFree"] }], doneSwitch: "s11aDone" }];
  const swOf = (on) => (n) => on.includes(n);
  const n1 = { day: 1, period: "night" }, m2 = { day: 2, period: "morning" };
  eq("world event: night ends, pursuit, nobody rescued -> dead + both witnesses + done",
    T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf(["pursuit", "milleTaken"])), [{ id: "S11A", set: ["dead", "witM", "witC", "s11aDone"] }]);
  eq("world event: Cecilia already freed -> she did not see it",
    T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf(["pursuit", "milleTaken", "cecFree"])), [{ id: "S11A", set: ["dead", "witM", "s11aDone"] }]);
  eq("world event: rescued that night -> nothing", T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf(["pursuit", "rescued"])), []);
  eq("world event: no pursuit -> nothing", T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf([])), []);
  eq("world event: already told in the cells (dead on) -> nothing", T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf(["pursuit", "dead"])), []);
  eq("world event: fired before -> never twice", T.dueWorldEvents(WE, T.endedPeriods(n1, [m2]), swOf(["pursuit", "s11aDone"])), []);
  eq("world event: evening -> night is not the end of the night",
    T.dueWorldEvents(WE, T.endedPeriods({ day: 1, period: "evening" }, [n1]), swOf(["pursuit"])), []);
  eq("world event: a sleep from the evening through the night counts",
    T.dueWorldEvents(WE, T.endedPeriods({ day: 1, period: "evening" }, [n1, m2]), swOf(["pursuit"])).map((d) => d.id), ["S11A"]);
  eq("world event: a later day's night does not fire it", T.dueWorldEvents(WE, T.endedPeriods({ day: 3, period: "night" }, [{ day: 4, period: "morning" }]), swOf(["pursuit"])), []);
  // onSkippedFog: "the fog never came" (fog scheduled on Suncrest evenings, valve shut on day 3)
  const CAL = { weekdays: ["Moonday", "Suncrest", "D3", "D4", "D5", "D6", "D7"], weather: { repeatFrom: 1, weekly: { Suncrest: { evening: "fog" } } }, fogOff: { whenSwitch: "off" } };
  const fogDay = [4, 5, 6, 7, 8, 9, 10, 11, 12].find((d) => T.weekdayName(d, CAL) === "Suncrest" && d > 3);
  const ST = { day: fogDay + 1, period: "morning", flagDays: { off: 3 } };
  const SK = [{ id: "MISS", onSkippedFog: "evening", ifAll: ["off"], set: ["missed"], doneSwitch: "missed" }];
  const skip = (st) => (p) => T.skippedFog(st, CAL, p);
  eq("skipped fog: a scheduled fog evening after the shutdown day fires",
    T.dueWorldEvents(SK, T.endedPeriods({ day: fogDay, period: "evening" }, [{ day: fogDay, period: "night" }]), swOf(["off"]), { skippedFog: skip(ST) }).map((d) => d.set), [["missed"]]);
  eq("skipped fog: a non-fog evening does not", T.dueWorldEvents(SK, T.endedPeriods({ day: fogDay + 1, period: "evening" }, [{ day: fogDay + 1, period: "night" }]), swOf(["off"]), { skippedFog: skip(ST) }), []);
  eq("skipped fog: the shutdown day itself never counts", T.skippedFog({ flagDays: { off: fogDay } }, CAL, { day: fogDay, period: "evening" }), false);
  eq("skipped fog: switch never on -> false", T.skippedFog({ flagDays: {} }, CAL, { day: fogDay, period: "evening" }), false);
  eq("skipped fog: no opts (older caller) -> nothing", T.dueWorldEvents(SK, [{ day: fogDay, period: "evening" }], swOf(["off"])), []);
  eq("scheduled weather ignores fogOff", T.scheduledWeather(CAL, fogDay, "evening"), "fog");
  eq("world event: no events / bad input", [T.dueWorldEvents(null, [n1], swOf([])), T.dueWorldEvents([{ id: "x" }], [n1], swOf([]))], [[], []]);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
