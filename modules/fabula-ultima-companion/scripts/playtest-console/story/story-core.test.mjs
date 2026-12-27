// Headless tests for PT-E story-core (no Foundry). Uses the engine's real
// time-core.js (routine resolution) and event-logic.js (event conditions), and
// reads the world's content files read-only when they exist.
// Run: node <this file>
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { SCENARIOS, STORY_SWITCHES, SWITCH_LABELS, RULES } from "./story-data.js";
import { resolveScenario, scenarioSwitchWrites, questSyncOps, exactInvestigation, checkConsistency, overlayOn, plainWhen, plainEventCond, explainRoutine, explainEvent, explainDoor, arrivalSpots, groupScenes, areaOf, changeSceneTargets } from "./story-core.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, "../..");
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

const Core = await import(pathToFileURL(resolve(SCRIPTS, "time-system/time-core.js")).href);
// event-logic.js is a classic IIFE on window.oni.EventSystem
const sandbox = { console, window: {}, globalThis: null };
sandbox.globalThis = sandbox; sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ["event-system/event-constants.js", "event-system/event-logic.js"]) vm.runInContext(readFileSync(resolve(SCRIPTS, f), "utf8"), sandbox, { filename: f });
const Logic = sandbox.oni?.EventSystem?.Logic;
check("engine Logic loaded", !!Logic?.evalCondition);

// ── scenarios ──
const ids = new Set();
for (const sc of SCENARIOS) {
  check(`scenario ${sc.id}: unique id`, !ids.has(sc.id)); ids.add(sc.id);
  let r; try { r = resolveScenario(sc.id); } catch (e) { check(`scenario ${sc.id}: resolves`, false, e.message); continue; }
  const unknown = [...r.on, ...r.off].filter((n) => !SWITCH_LABELS.has(n));
  check(`scenario ${sc.id}: every switch has a plain name`, unknown.length === 0, unknown.join());
  check(`scenario ${sc.id}: on/off disjoint`, !r.on.some((n) => r.off.includes(n)));
  if (!r.overlay) {
    const writes = scenarioSwitchWrites(r, { exact: true, isOn: () => true });
    const st = overlayOn(() => true, writes);
    const bad = checkConsistency(st, r.time);
    check(`scenario ${sc.id}: exact result is story-consistent (from an all-on state)`, bad.length === 0, bad.map((b) => b.id).join());
    check(`scenario ${sc.id}: has a time`, !!r.time);
  }
}
const tl = resolveScenario("townLiberated");
check("townLiberated merges its bases", ["ceciliaRescued", "silasCaptured", "fogSystemDisabled", "goldwynCaptured", "townLiberated", "maluciusDefeated", "waterwaysEntered"].every((n) => tl.on.includes(n)) && tl.time.day === 5);
const rs = resolveScenario("rolandSurvived");
check("rolandSurvived: rescued alive, never dead, Day 1 night", rs.on.includes("rolandRescued") && rs.off.includes("rolandDeathOccurred") && !rs.on.includes("rolandDeathOccurred") && rs.time.day === 1 && rs.time.period === "night");
const w1 = scenarioSwitchWrites(resolveScenario("firstFog"), { exact: false, isOn: (n) => n === "firstFogSeen" });
check("non-exact writes only real changes", !("firstFogSeen" in w1) && w1.millieAbductionOccurred === true && !("townLiberated" in w1));
const w2 = scenarioSwitchWrites(resolveScenario("firstFog"), { exact: true, isOn: (n) => n === "townLiberated" });
check("exact turns other story switches off", w2.townLiberated === false);
const w3 = scenarioSwitchWrites(resolveScenario("allEvidence"), { exact: true, isOn: (n) => n === "townLiberated", extraOn: ["EV_X"] });
check("overlay never clears", !("townLiberated" in w3) && w3.EV_X === true);

const xi = exactInvestigation({ evidence: { EV_A: {}, EV_B: {} }, leads: { LD_1: {} } }, { evidence: ["EV_B", "EV_C"], leads: [] });
check("exact investigation: extra evidence/leads removed with their switches", xi.evidence.EV_A === false && xi.evidence.EV_B === true && xi.evidence.EV_C === true && xi.leads.LD_1 === false && ["EV_A", "LD_1", "LD_1_MET"].every((n) => xi.switchesOff.includes(n)) && !xi.switchesOff.includes("EV_B"));
const w4 = scenarioSwitchWrites(resolveScenario("firstFog"), { exact: true, isOn: (n) => n === "EV_A", extraOff: ["EV_A"] });
check("extraOff switches go off", w4.EV_A === false);
// quest sync
const defs = new Map([["MQ06_WATERWAYS", { id: "MQ06_WATERWAYS", objectives: [{ id: "enter", auto: { type: "switch", switch: "waterwaysEntered" } }, { id: "fog", hidden: true, auto: { type: "switch", switch: "artificialFogConfirmed" } }, { id: "x", auto: { type: "talk" } }] }]]);
const ops = questSyncOps(["MQ06_WATERWAYS", "NOPE"], defs, (n) => n === "waterwaysEntered" || n === "artificialFogConfirmed");
check("quest sync: give + complete switch goals, reveal hidden", JSON.stringify(ops) === JSON.stringify([{ op: "give", id: "MQ06_WATERWAYS" }, { op: "completeObjective", id: "MQ06_WATERWAYS", obj: "enter" }, { op: "reveal", id: "MQ06_WATERWAYS", obj: "fog" }, { op: "completeObjective", id: "MQ06_WATERWAYS", obj: "fog" }]));

// ── consistency rules fire ──
const S = (...on) => (n) => on.includes(n);
const fires = (id, on, ctx = { day: 1 }) => checkConsistency(on, ctx).some((w) => w.id === id);
check("rule: Roland rescued and dead", fires("roland-both", S("rolandRescued", "rolandDeathOccurred", "rolandPursuitOccurred")));
check("rule: Cecilia rescued but never found", fires("cecilia-never-found", S("ceciliaRescued")));
check("rule: Cecilia rescued via prison is fine", !fires("cecilia-never-found", S("ceciliaRescued", "prisonDiscovered")));
check("rule: liberated before the fog chamber", fires("liberated-before-chamber", S("townLiberated", "maluciusDefeated")));
check("rule: First Fog prevented + seen", fires("fog-prevented-and-seen", S("firstFogPrevented", "firstFogSeen")));
check("rule: Day 2 with Roland alive and unrescued", fires("roland-day2-alive", S("rolandPursuitOccurred", "firstFogSeen"), { day: 2 }));
check("rule: same on Day 1 is fine", !fires("roland-day2-alive", S("rolandPursuitOccurred", "firstFogSeen"), { day: 1 }));
check("rule ids unique", new Set(RULES.map((r) => r.id)).size === RULES.length);
const unk = RULES.flatMap((r) => r.keys).filter((k) => !SWITCH_LABELS.has(k));
check("rule keys are catalogued", unk.length === 0, unk.join());

// ── plain words ──
check("plainWhen rain", plainWhen({ weather: "rain" }) === "it's raining", plainWhen({ weather: "rain" }));
check("plainWhen delivery night", /it's night, it's Suncrest or Crownday, the fog is out and not yet: Goldwyn is gone/.test(plainWhen({ period: "night", fog: true, weekday: ["Suncrest", "Crownday"], notFlag: "goldwyn_removed" })), plainWhen({ period: "night", fog: true, weekday: ["Suncrest", "Crownday"], notFlag: "goldwyn_removed" }));
check("plainWhen daysSince today", /Walter is rescued today/.test(plainWhen({ flag: "walterRescued", daysSinceFlag: { flag: "walterRescued", min: 0, max: 0 } })));
check("plainEventCond switch off", plainEventCond({ kind: "switch", name: "firstFogSeen", want: "off" }) === "not yet: the First Fog has happened");
check("plainEventCond day", plainEventCond({ kind: "time", test: "day", op: ">=", value: 2 }) === "it's Day 2 or later");
check("plainEventCond quest falls back to the engine's words", /MQ02/.test(plainEventCond(Logic.normalizeCondition({ kind: "quest", quest: "MQ02_TAKEN", obj: "bakery", state: "open" }), Logic.describeCondition)));

// ── inspector: routines with the engine's resolver ──
const cal = { weekdays: ["Suncrest", "Brookday", "Harvestday", "Hearthday", "Crownday", "Moonday", "Bellday"] };
const ctxOf = (o) => ({ day: 4, period: "afternoon", weekday: "Hearthday", weather: "clear", fog: false, sky: "clear", flags: {}, flagDays: {}, ...o });
const pip = { npcId: "NPC_PIP", name: "Pip", schedule: { morning: { location: "R05", anchor: "yard" }, afternoon: { location: "R05", anchor: "yard" }, evening: { location: "T05", anchor: "inn" }, night: { present: false } },
  overrides: [{ id: "rainyDay", priority: 50, when: { weather: ["rain", "storm"] }, present: false }, { id: "taken", priority: 200, when: { flag: "pipTaken" }, present: false }] };
const ex = (ctx, code, tag = {}) => explainRoutine({ routine: pip, resolved: Core.resolveRoutine(pip, ctx), sceneCode: code, tag, placeName: (c) => `Place ${c}`, matches: (c) => Core.matches(c, ctx), ctx, name: "Pip" });
const rain = ex(ctxOf({ weather: "rain" }), "R05");
check("inspector: absent because of rain", rain.here === false && rain.headline === "Pip isn't here because it's raining or stormy (not out anywhere right now).", rain.headline);
const sched = ex(ctxOf({ period: "evening" }), "R05");
check("inspector: elsewhere by schedule", sched.here === false && /Pip is at Place T05 \(inn\) because of the evening schedule/.test(sched.headline), sched.headline);
const here = ex(ctxOf({}), "R05", { anchor: "yard" });
check("inspector: here by schedule, higher rules listed", here.here === true && here.lines.some((l) => /rainyDay/.test(l)), here.headline + " | " + here.lines.join(" | "));
const anchor = ex(ctxOf({}), "R05", { anchor: "stall" });
check("inspector: other spot on the same map", anchor.here === false && /"yard" spot/.test(anchor.headline), anchor.headline);
const flagged = ex(ctxOf({ flags: { pipTaken: true } }), "R05");
check("inspector: absent by a story switch", flagged.here === false && /pipTaken/.test(flagged.headline), flagged.headline);
const nor = explainRoutine({ routine: null, name: "Barrel" });
check("inspector: no routine", /no routine/.test(nor.headline));

// ── inspector: events with the engine's evaluator ──
const mkReader = (sw, mem = {}, tctx = ctxOf({})) => ({ switch: (n) => !!sw[n], variable: () => 0, self: () => false, runs: () => mem.runs ?? 0, erased: () => !!mem.erased, timeContext: () => tctx, questStatus: (id) => (id === "MQ02_TAKEN" ? "active" : null), questObjective: (id, obj) => (id === "MQ02_TAKEN" && obj === "bakery" ? "done" : null) });
const evx = (data, sw, mem, tctx) => { const R = mkReader(sw, mem, tctx); return explainEvent({ name: "The bakery", data, mem, evalCond: (c) => Logic.evalCondition(c, R), norm: Logic.normalizeCondition, describe: Logic.describeCondition, evalSet: (row) => Logic.evalConditionSet(row, R) }); };
const seen = evx({ availableWhen: null, eventRows: [{ type: "condition", condition: { kind: "switch", name: "firstFogSeen", want: "off" }, thenRows: [{ type: "showText" }], elseRows: [] }] }, { firstFogSeen: true }, { runs: 1 });
check("inspector: event already seen (guard switch)", seen.available === true && seen.idle === true && /needs not yet: the First Fog has happened/.test(seen.headline), seen.headline);
const qgate = evx({ availableWhen: { kind: "quest", quest: "MQ02_TAKEN", obj: "bakery", state: "open", want: "yes" }, eventRows: [{ type: "showText" }] }, {}, {});
check("inspector: gated by quest stage", qgate.available === false && /MQ02_TAKEN/.test(qgate.headline), qgate.headline);
const fogGate = evx({ availableWhen: { kind: "time", test: "fog", want: "yes" }, eventRows: [{ type: "showText" }] }, {}, {}, ctxOf({ fog: false }));
check("inspector: gated by fog", fogGate.available === false && /the fog is out/.test(fogGate.headline), fogGate.headline);
const open = evx({ availableWhen: { kind: "switch", name: "rolandPursuitOccurred", want: "on" }, startMode: "button", eventRows: [{ type: "showText" }] }, { rolandPursuitOccurred: true }, {});
check("inspector: examine point offered", open.available === true && /is offered right now \(Roland chased the kidnappers\)/.test(open.headline), open.headline);
const once = evx({ onceOnly: true, eventRows: [] }, {}, { runs: 2 });
check("inspector: once-only already run", once.available === false && /already run/.test(once.headline));
const door = explainDoor({ name: "The vestry door", flags: { enabled: true, requiresSwitch: "vestryUnlocked" }, isOn: () => false });
check("inspector: door closed by switch", door.available === false && /the vestry is unlocked/.test(door.headline), door.headline);

// ── travel spots ──
const scenes = [
  { id: "A", name: "Plaza", folder: "Town", code: "T01", grid: 100, width: 2000, height: 2000, spawn: { x: 100, y: 100 },
    tiles: [{ id: "dA", x: 0, y: 0, width: 100, height: 100, door: { enabled: true, destination: { type: "tile", sceneId: "B", tileId: "dB" }, promptName: "Inn" } },
      { id: "eA", x: 500, y: 500, width: 100, height: 100, event: { name: "Notice board", startMode: "button" } }],
    tokens: [{ id: "m", name: "from_T05", x: 300, y: 300, width: 100, height: 100, hidden: true, actorId: null }] },
  { id: "B", name: "Inn", folder: "Town/Interiors", code: "T05", grid: 100, width: 1000, height: 1000, tiles: [{ id: "dB", x: 200, y: 200, width: 100, height: 100, door: { enabled: true, destination: { type: "tile", sceneId: "A", tileId: "dA" } } }], tokens: [] },
  { id: "C", name: "Battle map", folder: "Battle", grid: 100, width: 800, height: 600, tiles: [], tokens: [] },
];
const sp = arrivalSpots(scenes);
check("travel: incoming door spot", sp.get("B").some((s) => s.kind === "door" && s.tileId === "dB" && /Door from Plaza \(Inn\)/.test(s.label)));
check("travel: marker + spawn + examine", ["mark", "spawn", "examine"].every((k) => sp.get("A").some((s) => s.kind === k)));
check("travel: fallback centre", sp.get("C")[0].kind === "centre" && sp.get("C")[0].x === 400);
const gs = groupScenes(scenes);
check("travel: grouped by area, uncoded last", gs.map((g) => g.title).join() === "Town,Town · interiors,Other: Battle", gs.map((g) => g.title).join());
check("travel: areas", areaOf({ code: "U01-C" }) === "Waterways" && areaOf({ code: "U02-A" }) === "Catacombs" && areaOf({ code: "R05-B" }) === "Outskirts" && areaOf({ code: "T01-BAKERY", folder: "St. Mistilteinn (interiors)" }) === "Town · interiors");
const tg = changeSceneTargets([{ type: "condition", thenRows: [{ type: "showChoices", options: [{ rows: [{ type: "changeScene", scene: "Inn", mark: "from_T01" }] }] }] }]);
check("travel: Change Scene rows found deep in a door event", tg.length === 1 && tg[0].scene === "Inn" && tg[0].mark === "from_T01");
const sp2 = arrivalSpots([{ ...scenes[0], incoming: [{ from: "T05 Inn", mark: "from_T05" }] }]);
check("travel: marker named by the door that leads there", sp2.get("A").some((x) => x.kind === "mark" && x.label === "Door from T05 Inn (from_T05)"));

// ── against the real content (read only) ──
const W = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/worlds/mystery-of-mistilteinn/content";
if (existsSync(`${W}/time.json`) && existsSync(`${W}/quests.json`)) {
  const time = JSON.parse(readFileSync(`${W}/time.json`, "utf8"));
  const qs = JSON.parse(readFileSync(`${W}/quests.json`, "utf8"));
  const qlist = Array.isArray(qs) ? qs : (qs.quests ?? Object.values(qs));
  const qids = new Set(qlist.map((q) => q.id));
  const want = [...new Set(SCENARIOS.flatMap((s) => s.quests ?? []))];
  check("content: every scenario quest exists in quests.json", want.every((q) => qids.has(q)), want.filter((q) => !qids.has(q)).join());
  const inv = JSON.parse(readFileSync(`${W}/investigation.json`, "utf8"));
  const evIds = new Set((inv.evidence ?? []).map((e) => e.id));
  const evWant = [...new Set(SCENARIOS.flatMap((s) => s.evidence ?? []))];
  check("content: every scenario evidence id exists", evWant.every((e) => evIds.has(e)), evWant.filter((e) => !evIds.has(e)).join());
  // every routine resolves and explains on Day 2 morning, rain
  const c = Core.context({ day: 2, period: "morning", weatherOverrides: { "2:morning": "rain" } }, time.calendar ?? {});
  let n = 0, bad = [];
  for (const r of time.routines ?? []) { try { const x = explainRoutine({ routine: r, resolved: Core.resolveRoutine(r, c), sceneCode: "T05", matches: (k) => Core.matches(k, c), ctx: c }); if (!x.headline) bad.push(r.npcId); n++; } catch (e) { bad.push(`${r.npcId}:${e.message}`); } }
  check(`content: all ${n} routines explain`, bad.length === 0 && n > 0, bad.join());
  // every switch referenced by the catalogue is used somewhere in the world content or engine docs is not checkable here; skip
} else console.log("SKIP content checks (world content not found)");

console.log(fail ? `\n${fail} FAILED` : "\nALL PASS");
process.exit(fail ? 1 : 0);
