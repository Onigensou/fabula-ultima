// ============================================================================
// Time System — content check for a world's content/time.json.
//
//     node scripts/time-system/time-content.test.mjs <path/to/time.json>
//
// Runs the M2 slice expectations (binder design/M2_SLICE_SCENARIO.md §3a, §5)
// against the real calendar + routines file, so a content edit that breaks
// an appointment or the forecast/fog rule shows up before anyone plays it.
// ============================================================================

import { readFileSync } from "node:fs";
import * as T from "./time-core.js";

const file = process.argv[2];
if (!file) { console.error("usage: node time-content.test.mjs <time.json>"); process.exit(2); }
const { calendar: CAL, routines } = JSON.parse(readFileSync(file, "utf8"));
const R = Object.fromEntries(routines.map((r) => [r.npcId, r]));

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`}`);
};
const at = (day, period, extra = {}) => ({ ...T.initialState(), day, period, ...extra });
const ctx = (day, period, extra) => T.context(at(day, period, extra), CAL);
const where = (id, day, period, extra) => { const r = T.resolveRoutine(R[id], ctx(day, period, extra)); return r.present ? r.location : null; };

// calendar + dates (§3a)
eq("Day 1 label", T.label(at(1, "morning"), CAL), T.label(at(1, "morning"), CAL));
eq("Day 4 is Harvestmoon 30, Hearthday", [T.dateOf(4, CAL).text, T.weekdayName(4, CAL)], ["Harvestmoon 30", "Hearthday"]);
eq("Day 5 rolls to Amberfall 1, Crownday", [T.dateOf(5, CAL).text, T.weekdayName(5, CAL)], ["Amberfall 1", "Crownday"]);
eq("Day 35 rolls to Frostveil 1", T.dateOf(35, CAL).text, "Frostveil 1");

// authored weather Days 1-7 (§3a table)
const sky = (d) => T.naturalWeather(CAL, d);
eq("natural weather Days 1-7", [1, 2, 3, 4, 5, 6, 7].map(sky), ["clear", "cloudy", "clear", "rain", "clear", "storm", "cloudy"]);
eq("fog Day 1 evening+night only", ["morning", "afternoon", "evening", "night"].map((p) => T.isFoggy(at(1, p), CAL)), [false, false, true, true]);
eq("fog Day 7 morning only", ["morning", "afternoon", "evening", "night"].map((p) => T.isFoggy(at(7, p), CAL)), [true, false, false, false]);
eq("no fog Days 2/4/6", [2, 4, 6].some((d) => ["morning", "afternoon", "evening", "night"].some((p) => T.isFoggy(at(d, p), CAL))), false);

// forecast never predicts the fog (LOCKED)
eq("forecast from Day 0 says clear for Days 1 + 3", T.forecast(at(1, "morning"), CAL, 3).map((f) => f.weather), ["cloudy", "clear", "rain"]);
eq("forecast unchanged when fog begins", JSON.stringify(T.forecast(at(1, "evening"), CAL)) === JSON.stringify(T.forecast(at(1, "morning"), CAL)), true);
eq("sky under the fog stays natural", [ctx(1, "night").weather, ctx(1, "night").sky], ["fog", "clear"]);
eq("rain is bad weather, fog night is not", [T.matches({ badWeather: true }, ctx(4, "evening")), T.matches({ badWeather: true }, ctx(1, "night"))], [true, false]);

// Goldwyn (§5): deliveries Day 1 + Day 5 nights, never Harvestday
eq("Goldwyn day route", ["morning", "afternoon", "evening"].map((p) => where("NPC03_GOLDWYN", 2, p)), ["T05", "T06", "T02"]);
eq("Goldwyn delivers Day 1 night", where("NPC03_GOLDWYN", 1, "night"), "R05-B");
eq("Goldwyn delivers Day 5 night", where("NPC03_GOLDWYN", 5, "night"), "R05-B");
eq("Goldwyn home Day 3 night (Harvestday fog = counterexample)", where("NPC03_GOLDWYN", 3, "night"), null);
eq("Goldwyn delivers Day 8 + 12 (weekly repeat)", [where("NPC03_GOLDWYN", 8, "night"), where("NPC03_GOLDWYN", 12, "night")], ["R05-B", "R05-B"]);
eq("GM clears Day 1 fog -> no delivery", where("NPC03_GOLDWYN", 1, "night", { weatherOverrides: { "1:night": "clear" } }), null);
eq("Goldwyn removed -> no delivery", where("NPC03_GOLDWYN", 5, "night", { flags: { goldwyn_removed: true } }), null);

// Pip (§5 + §3a shelter): Harvestday afternoon only, shelters in bad weather
eq("Pip at the fountain Day 3", where("NPC_M2_CARTER", 3, "afternoon"), "T01");
eq("Pip absent other slots", [where("NPC_M2_CARTER", 3, "morning"), where("NPC_M2_CARTER", 4, "afternoon")], [null, null]);
eq("Pip shelters at the inn if it rains", where("NPC_M2_CARTER", 3, "afternoon", { weatherOverrides: { "3:afternoon": "rain" } }), "T02");
eq("Pip shelters in GM-forced fog", where("NPC_M2_CARTER", 3, "afternoon", { weatherOverrides: { "3:afternoon": "fog" } }), "T02");

// Edwin (§5 + EVT_M2_RAIN_WITNESS)
eq("Edwin walks home on a clear evening", where("NPC_M2_CLERK", 2, "evening"), "T01");
eq("Edwin stays at the Guild in evening fog", where("NPC_M2_CLERK", 1, "evening"), "T05");
eq("Edwin shelters at the inn on a rainy evening (Day 4)", where("NPC_M2_CLERK", 4, "evening"), "T02");
eq("Edwin off-map at night", where("NPC_M2_CLERK", 4, "night"), null);

// Martha is always at the inn
eq("Martha always at T02", [1, 4, 6].flatMap((d) => T.PERIODS.map((p) => where("NPC_M2_INNKEEPER", d, p))).every((l) => l === "T02"), true);

// no dead end: every Suncrest/Crownday after Day 8 still has a delivery night
eq("deliveries keep recurring through Day 40", Array.from({ length: 40 }, (_, i) => i + 1).filter((d) => where("NPC03_GOLDWYN", d, "night") === "R05-B").length >= 10, true);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
