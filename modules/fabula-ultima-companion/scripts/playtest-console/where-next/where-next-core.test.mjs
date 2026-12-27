// Headless tests for the "Where Next?" core (lane WN). No Foundry, no world files: a small synthetic campaign built
// from the same row shapes the binder builders write, run through the engine's real event-logic.js (conditions) and
// time-core.js (clock, fog, routines). The binder's tech/where-next/where-next.test.mjs runs the real progress map
// against real saves.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import * as W from "./where-next-core.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, "../..");
let fail = 0, pass = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? "  " + detail : ""}`); if (ok) pass++; else fail++; };

const Time = await import(pathToFileURL(resolve(SCRIPTS, "time-system/time-core.js")).href);
const sb = { console: { ...console, info() {}, debug() {} } }; sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["event-system/event-constants.js", "event-system/event-logic.js"]) vm.runInContext(readFileSync(resolve(SCRIPTS, f), "utf8"), sb, { filename: f });
const Logic = sb.oni.EventSystem.Logic;

// ── a tiny campaign ─────────────────────────────────────────────────────────
const calendar = {
  weekdays: ["Suncrest", "Brookday", "Harvestday", "Hearthday", "Crownday", "Moonday", "Bellday"],
  weather: { days: { "1": { evening: "fog", night: "fog" }, "3": { evening: "fog", night: "fog" } } },
  worldEvents: [{ id: "ROLAND_CAPTURED", endOf: { day: 1, period: "evening" }, ifAll: ["rolandPursuitOccurred"], ifNone: ["rolandCaptured"], set: ["rolandCaptured"], doneSwitch: "rolandCaptured" }],
};
const routines = [{ npcId: "MARY", name: "Mary", default: { location: "T02", anchor: "bar" }, schedule: { night: { present: false } } }];
let n = 0; const R = (o) => ({ id: `r${++n}`, ...o });
const sw = (name, value = "on") => R({ type: "setSwitch", scope: "story", name, slot: "A", value });
const SW = (name, want = "on") => ({ kind: "switch", name, want });
const TM = (test, o = {}) => ({ kind: "time", test, ...o });
const iff = (condition, thenRows, elseRows = [], more = []) => R({ type: "condition", condition, moreConditions: more, combine: "all", hasElse: elseRows.length > 0, thenRows, elseRows });
const choices = (opts) => R({ type: "showChoices", options: opts.map(([label, rows]) => ({ label, rows })) });
const tile = (id, name, rows, extra = {}) => ({ _id: id, name: "", hidden: false, flags: { "oni-event-system": { isEventTile: true, startMode: "stepIn", eventRows: rows, availableWhen: null, ...extra }, "fabula-ultima-companion": { m2name: name } } });
const token = (id, name, rows, routine = null, hidden = false) => ({ _id: id, name, hidden, flags: { "oni-event-system": { isEventTile: true, startMode: "button", eventRows: rows, availableWhen: null }, "fabula-ultima-companion": routine ? { routine } : {} } });

function world({ innTileRows = null, innHidden = false } = {}) {
  return [
    { _id: "sOPEN", name: "R00 Ravenfall Bridge", flags: { "fabula-ultima-companion": { locationCode: "R00" } }, tiles: [tile("tOpen", "opening", [sw("prologueComplete"), sw("millieMet"), sw("explorationUnlocked")])], tokens: [] },
    { _id: "sINN", name: "Sleeping Sheep Inn", flags: { "fabula-ultima-companion": { locationCode: "T02" } },
      tiles: [{ ...tile("tInn", "inn story", innTileRows ?? [iff(SW("innRegistered", "off"), [sw("innRegistered")])], { availableWhen: { kind: "switch", name: "explorationUnlocked", want: "on" } }), hidden: innHidden }],
      tokens: [token("kMary", "Mary", [iff(SW("LD_1"), [choices([["Cecilia?", [sw("s14CeciliaStay")]], ["Bye", []]])], [], [SW("innRegistered")])], { npcId: "MARY", anchor: "bar" })] },
    { _id: "sHALL", name: "T04 Town Hall", flags: { "fabula-ultima-companion": { locationCode: "T04" } },
      tiles: [tile("tMayor", "mayor", [iff(SW("mayorBriefed", "off"), [sw("mayorBriefed"), R({ type: "invAddLead", id: "LD_1" })], [], [TM("period", { values: ["morning", "afternoon"] })])])], tokens: [] },
    { _id: "sSTREET", name: "R-SOUTH Southern Approach", flags: { "fabula-ultima-companion": { locationCode: "R-SOUTH" } },
      tiles: [tile("tFog", "first fog", [iff(TM("fog"), [sw("firstFogSeen"), sw("rolandPursuitOccurred")], [], [SW("firstFogSeen", "off")])]),
        // a watch that passes time inside the event, then needs the fog (the tower's "wait until evening")
        tile("tWatch", "watch", [iff(TM("fog", { want: "no" }), [R({ type: "timePass", mode: "until", until: "evening" }), iff(TM("fog"), [sw("fogOriginObserved")])])]),
        // a vestry-style door: an unconditional write early, a branch that may undo it, a later check of the same switch
        tile("tDoor", "door", [sw("pick"), iff(TM("period", { values: ["night"] }), [sw("pick", "off")]), iff(SW("pick", "off"), [sw("doorOpen")])])], tokens: [] },
    { _id: "sEND", name: "U03 Sanctuary", flags: { "fabula-ultima-companion": { locationCode: "U03" } },
      tiles: [tile("tEnd", "finale", [iff(SW("churchCommitted"), [R({ type: "startBattle", victoryRows: [sw("maluciusDefeated"), sw("campaignComplete")], defeatRows: [] })])])], tokens: [] },
  ];
}
const MAP = {
  places: { T02: "Sleeping Sheep Inn", T04: "Town Hall", "R-SOUTH": "Southern Approach", U03: "the Sanctuary" },
  phases: [{ id: "PROLOGUE", when: [] }, { id: "TOWN", when: ["explorationUnlocked"] }, { id: "FINALE", when: ["churchCommitted"] }],
  closed: [{ when: ["churchCommitted", "!campaignComplete"], chapters: ["I", "II"], note: "behind the point of no return" }, { when: ["campaignComplete"], chapters: ["I", "II"], note: "the campaign is over" }],
  beats: [
    { id: "S00", chapter: "I", class: "fixed", order: 1, direct: true, title: "Opening", done: ["explorationUnlocked"], built: { sets: ["explorationUnlocked"] } },
    { id: "S05", chapter: "I", order: 10, title: "Mayor", action: "Meet the Mayor", place: "T04", needs: ["explorationUnlocked"], done: ["mayorBriefed"] },
    { id: "S06", chapter: "I", order: 11, title: "Inn welcome", action: "Enter the Sleeping Sheep Inn and speak to Mary", place: "T02", needs: ["explorationUnlocked"], done: ["innRegistered"] },
    { id: "S14", chapter: "II", order: 20, title: "Cecilia's stay", action: "Ask Mary about Cecilia", place: "T02", needs: ["explorationUnlocked", "LD_1", "innRegistered"], done: ["s14CeciliaStay"] },
    { id: "S08", chapter: "I", class: "fixed", order: 40, title: "The First Fog", action: "Be in town on Day 1 evening", place: "R-SOUTH", needs: ["explorationUnlocked", "fog"], done: ["firstFogSeen"], window: { at: { day: 1, period: "evening" } } },
    { id: "S10A", chapter: "I", class: "fixed", order: 41, offscreen: true, title: "Roland captured", needs: ["rolandPursuitOccurred"], done: ["rolandCaptured"], built: { worldEvent: "ROLAND_CAPTURED" } },
    { id: "S07", chapter: "I", order: 12, title: "Roland's promise", needs: ["explorationUnlocked", "day=1"], done: ["rolandPromiseSeen"], missed: [["day>=2", "!rolandPromiseSeen"]], built: { none: true } },
    { id: "S28", chapter: "II", class: "recurring", order: 48, title: "Tower view", needs: ["explorationUnlocked"], done: ["fogOriginObserved"] },
    { id: "DOOR", chapter: "II", order: 50, direct: true, title: "Vestry door", needs: ["explorationUnlocked"], done: ["doorOpen"] },
    { id: "S53", chapter: "V", class: "milestone", order: 77, direct: true, title: "Final battle", action: "Defeat Malucius", place: "U03", needs: ["churchCommitted"], done: ["campaignComplete"], built: { sets: ["maluciusDefeated"] } },
  ],
};
const deps = { Logic, Time, calendar, routines };
const table = (on) => Object.fromEntries(Object.entries(on).map(([k, v], i) => [String(i), { $deleted: false, global_switch_name: k, global_switch_boolean: v ? "on" : "off" }]));
function snap(on = {}, day = 1, period = "morning", opts = {}) {
  const party = { system: { props: { global_switch_table: table(on), global_variable_table: {}, member_name_1: "Hina" } }, flags: { "fabula-ultima-companion": { timeState: { schemaVersion: 1, day, period, flags: {}, flagDays: {}, weatherOverrides: {} } } } };
  return W.snapshotFromDocs({ party, scenes: world(opts), activeSceneId: opts.at ?? "sSTREET" });
}
const run = (s) => W.analyze({ map: MAP, snapshot: s, deps });
const st = (res, id) => res.beats.find((b) => b.id === id)?.status;

// 1. fresh New Game: nothing on, Day 1 morning
{
  const r = run(snap({}));
  check("new game: opening is available now and recommended", st(r, "S00") === "available" && r.recommended?.id === "S00");
  check("new game: Mayor / inn wait for the opening (Available later, intended, not a bug)", st(r, "S05") === "later" && st(r, "S06") === "later" && r.counts.blocked === 0);
  check("new game: later beats list the unmet design switch with its current value", r.beats.find((b) => b.id === "S06").unmet.some((u) => u.name === "explorationUnlocked" && u.want === "on" && u.current === "off"));
  check("new game: phase PROLOGUE, where = Day 1 morning", r.where.phase === "PROLOGUE" && r.where.day === 1 && r.where.period === "morning");
}
// 2. right after the opening (Oni's case: Day 1, before the inn)
const OPEN = { prologueComplete: true, millieMet: true, explorationUnlocked: true };
{
  const r = run(snap(OPEN));
  check("after opening: Mayor recommended, inn available too", r.recommended?.id === "S05" && st(r, "S06") === "available");
  check("after opening: S14 later (needs the Mayor's lead + the inn)", st(r, "S14") === "later");
  check("after opening: First Fog upcoming this evening", st(r, "S08") === "later" && r.upcoming.some((u) => u.id === "S08" && u.at.day === 1 && u.at.period === "evening"));
  check("after opening: the fog itself is listed as upcoming", r.upcoming.some((u) => u.id === "FOG"));
  check("after opening: nothing blocked", r.counts.blocked === 0, JSON.stringify(r.blocked.map((b) => [b.id, b.unmet])));
  const txt = W.formatText(r, MAP);
  check("text block: where / recommended / also / upcoming lines", /You're on Day 1 .*Morning/.test(txt) && /Recommended next \(complete path\): S05 Meet the Mayor/.test(txt) && /Also available: .*S06 Enter the Sleeping Sheep Inn/.test(txt) && /Upcoming: .*First Fog/.test(txt), txt);
  check("time gate: Mayor at night = Available later, opens next morning (not blocked)", (() => { const b = run(snap(OPEN, 1, "night")).beats.find((x) => x.id === "S05"); return b.status === "later" && b.opensAt?.day === 2 && b.opensAt?.period === "morning"; })());
}
// 3. after meeting the Mayor
{
  const r = run(snap({ ...OPEN, mayorBriefed: true, LD_1: true }, 1, "afternoon"));
  check("after Mayor: S05 completed, inn recommended", st(r, "S05") === "completed" && r.recommended?.id === "S06");
  check("after Mayor: S14 still later (inn first)", st(r, "S14") === "later");
  const r2 = run(snap({ ...OPEN, mayorBriefed: true, LD_1: true, innRegistered: true }, 1, "afternoon"));
  check("after Mayor + inn: S14 available through Mary's topic (choice step reported)", st(r2, "S14") === "available" && r2.beats.find((b) => b.id === "S14").steps?.some((t) => /Cecilia\?/.test(t)));
  const r3 = run(snap({ ...OPEN, mayorBriefed: true, LD_1: true, innRegistered: true }, 1, "night"));
  const b3 = r3.beats.find((b) => b.id === "S14");
  check("routine: Mary away at night = Available later (next morning), never blocked", b3.status === "later" && b3.opensAt?.day === 2 && b3.unmet.some((u) => u.kind === "presence"));
}
// 4. mid-investigation (Day 2, after the First Fog)
{
  const on = { ...OPEN, mayorBriefed: true, LD_1: true, innRegistered: true, firstFogSeen: true, rolandPursuitOccurred: true, rolandCaptured: true };
  const r = run(snap(on, 2, "afternoon"));
  check("mid-investigation: First Fog + capture completed", st(r, "S08") === "completed" && st(r, "S10A") === "completed");
  check("mid-investigation: Roland's promise missed (window closed)", st(r, "S07") === "missed");
  check("mid-investigation: Cecilia's stay recommended", r.recommended?.id === "S14");
  check("dry run: a Pass Time row inside the event reads the new period (tower: Day 2 has no fog, Day 3 afternoon does by evening)", st(r, "S28") === "later" && st(run(snap(on, 3, "afternoon")), "S28") === "available");
  check("dry run: a switch the event sets and clears itself is followed (door opens only at night)", st(r, "DOOR") === "later" && st(run(snap(on, 2, "night")), "DOOR") === "available");
  const pend = run(snap({ ...OPEN, firstFogSeen: true, rolandPursuitOccurred: true }, 1, "evening"));
  check("world event: capture upcoming at the end of Day 1 evening", st(pend, "S10A") === "later" && pend.upcoming.some((u) => u.id === "S10A"));
  check("world event: offscreen beats are never recommended", pend.recommended?.id !== "S10A");
}
// 5. after the finale
{
  const on = { ...OPEN, mayorBriefed: true, innRegistered: true, firstFogSeen: true, churchCommitted: true };
  const r = run(snap(on, 3, "night", { at: "sEND" }));
  check("finale: town beats closed behind the point of no return (missed, with the note)", st(r, "S06") === "completed" && st(r, "S14") === "missed" && /point of no return/.test(r.beats.find((b) => b.id === "S14").note ?? ""));
  check("finale: the final battle is recommended, its battle outcome named", r.recommended?.id === "S53" && r.recommended.steps?.includes("win the battle"));
  const done = run(snap({ ...on, maluciusDefeated: true, campaignComplete: true }, 3, "night", { at: "sEND" }));
  check("after the finale: campaign complete, nothing open, nothing blocked", st(done, "S53") === "completed" && done.counts.blocked === 0 && done.where.lastMilestone?.id === "S53", JSON.stringify({ c: done.counts, m: done.where.lastMilestone, b: done.blocked.map((x) => [x.id, x.unmet]) }));
}
// 6. should be open but the built gate is unmet = Unexpectedly blocked (with the exact condition)
{
  const bad = [iff(SW("innRegistered", "off"), [sw("innRegistered")], [], [SW("M2_INN_READY")])];   // a builder guard nobody sets
  const r = run(snap(OPEN, 1, "morning", { innTileRows: bad }));
  const b = r.beats.find((x) => x.id === "S06");
  check("blocked: inn welcome is Unexpectedly blocked", b.status === "blocked", JSON.stringify(b));
  check("blocked: names the responsible switch, wanted value and current value", b.unmet.some((u) => u.kind === "switch" && u.name === "M2_INN_READY" && u.want === "on" && u.current === "off"));
  check("blocked: names the event (scene + tile)", b.where?.scene === "Sleeping Sheep Inn" && b.where?.source === "inn story");
  check("blocked: text block carries the warning line", /⚠ S06 Inn welcome should be available, but its event is unexpectedly blocked/.test(W.formatText(r, MAP)) && /M2_INN_READY must be on \(now off\)/.test(W.formatText(r, MAP)));
  const hid = run(snap(OPEN, 1, "morning", { innHidden: true })).beats.find((x) => x.id === "S06");
  check("blocked: a hidden event tile blocks it too (and says so)", hid.status === "blocked" && hid.unmet.some((u) => u.kind === "presence"));
  const none = run(snap(OPEN, 1, "morning", { innTileRows: [sw("somethingElse")] })).beats.find((x) => x.id === "S06");
  check("blocked: no event sets the switch at all", none.status === "blocked" && none.noWriter === true);
}
// 7. parts
{
  check("parseCond: switch / not / day / period / fog / quest", JSON.stringify([W.parseCond("a"), W.parseCond("!a").want, W.parseCond("day>=2").op, W.parseCond("period=evening,night").values, W.parseCond("!fog").want, W.parseCond("quest:MQ01=notGiven").state]) === JSON.stringify([{ kind: "switch", name: "a", want: "on" }, "off", ">=", ["evening", "night"], "no", "notGiven"]));
  const w = W.collectWrites([iff(SW("x"), [sw("y")], [sw("z")]), R({ type: "invAddEvidence", id: "EV_A" }), R({ type: "questGive", id: "MQ1" })]);
  check("collectWrites: branch paths, evidence / quest switches", w.length === 4 && w[0].path[0].branch === true && w[1].path[0].branch === false && w[2].name === "EV_A" && w[3].name === "Q_MQ1");
  const save = { label: "L", savedAt: "x", data: { partyActorData: { system: { props: { global_switch_table: table({ a: true }) } }, flags: {} }, sceneTileVisibility: { S1: { t1: tile("t1", "n", [sw("q")]) } }, sceneTokenData: {}, activeScene: { sceneId: "S1", sceneName: "Scene One" } } };
  const s = W.snapshotFromSave(save, { scenes: { S1: { name: "Scene One", code: "T09" } } });
  check("snapshotFromSave: switches, events, active scene + code", s.switches.a === true && s.events.length === 1 && s.activeScene.code === "T09");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
