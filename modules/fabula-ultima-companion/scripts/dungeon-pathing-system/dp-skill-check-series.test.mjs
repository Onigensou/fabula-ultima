// Tests for Skill Check linked series (dp-skill-check.js): the slate fields,
// the part-N lock (played / pass), a missing part, the slate-form lint, and
// the played-log scope. No game: stub scenes stand in for the world.
// What this cannot check: the picker panel itself (lock look, preselect,
// Random) on a real GM screen — that is the live check.
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

const MOD = "fabula-ultima-companion";
class Coll extends Array { get(id) { return this.find(x => x.id === id); } get contents() { return [...this]; } }
const tile = (id, name, f, rows = []) => ({ id, flags: { [MOD]: { dungeonPathing: { skillCheckSlate: true, ...f } }, "monks-active-tiles": { name } }, _rows: rows });
const scene = (id, name, mode, extra = {}) => ({ id, name, tiles: new Coll(...(extra.tiles ?? [])), tokens: new Coll(), flags: { [MOD]: { oniFabula: { general: { sceneMode: mode, ...(extra.general ?? {}) }, sceneNetwork: JSON.stringify(extra.net ?? []) } } } });
const check1 = { type: "runCheck" };

const T = scene("T1", "Fafnir Castle - Interior", "theatre", { tiles: [
  tile("coin1", "A Coin That Runs", { skillCheckSeries: "Hoard Coin", skillCheckPart: 1, skillCheckPinnedOnly: true }, [check1]),
  tile("coin2", "The Pile Remembers", { skillCheckSeries: "hoard coin", skillCheckPart: "2", skillCheckPinnedOnly: "true" }, [check1]),
  tile("pass2", "Needs A Pass", { skillCheckSeries: "Trial", skillCheckPart: 2, skillCheckUnlock: "pass" }, [check1]),
  tile("pass1", "Trial One", { skillCheckSeries: "Trial", skillCheckPart: 1 }, [check1]),
  tile("gap3", "Orphan Part", { skillCheckSeries: "Gappy", skillCheckPart: 3 }, [check1]),
  tile("dup", "Double Part", { skillCheckSeries: "Trial", skillCheckPart: 1 }, [check1]),
  tile("wind", "Breach Wind", {}, [check1]),
  tile("guard", "Changing of the Guard", { skillCheckStage: "board", skillCheckPinnedOnly: true }, [{ type: "setToken" }, { type: "moveToken" }, check1]),
  tile("walker", "Walks Anywhere", { skillCheckStage: "board" }, [{ type: "moveToken" }, check1]),
] });

globalThis.window = globalThis;
globalThis.game = { scenes: new Coll(T), user: { isGM: false } };
globalThis.Hooks = { once() {}, on() {} };
globalThis.oni = { EventSystem: {
  Core: { readEventData: (t) => ({ eventRows: t._rows }) },
  EventRegistry: { peek: () => null, walkRows(rows, fn) { for (const r of rows ?? []) fn(r); } },
} };
vm.runInThisContext(readFileSync(resolve(HERE, "dp-skill-check.js"), "utf8"), { filename: "dp-skill-check.js" });
const SC = globalThis.DungeonPathing?.SkillCheck;
check("series API is published", !!SC?.seriesLock && !!SC?.seriesProblems && !!SC?.previousPart);
if (!SC) process.exit(1);

const all = SC.presetsOn(T);
const P = (id) => all.find(p => p.id === id);

// --- fields ---------------------------------------------------------------
check("series + part read (string part ok)", P("coin2").series === "hoard coin" && P("coin2").part === 2);
check("pinned only reads true / 'true'", P("coin1").pinnedOnly === true && P("coin2").pinnedOnly === true && P("wind").pinnedOnly === false);
check("unlock defaults to played", P("coin2").unlock === "played" && P("pass2").unlock === "pass");
check("one-off has no series, part 1", P("wind").series === "" && P("wind").part === 1);

// --- the lock ---------------------------------------------------------------
const playsWith = (log) => (p) => SC.playsOf(log, "T1", p);
const none = playsWith([]);
check("part 1 is never locked", SC.seriesLock(P("coin1"), all, none) === null);
check("a one-off is never locked", SC.seriesLock(P("wind"), all, none) === null);
check("series names match case-insensitively", SC.previousPart(P("coin2"), all)?.id === "coin1");
const lk = SC.seriesLock(P("coin2"), all, none);
check("part 2 locked before part 1 played", !!lk && lk.reason === 'after "A Coin That Runs"', lk?.reason);

const played1 = playsWith([{ presetId: "coin1", theatreId: "T1", result: "failure" }]);
check("part 2 unlocks once part 1 played, even on a fail", SC.seriesLock(P("coin2"), all, played1) === null);

const otherTheatre = playsWith([{ presetId: "coin1", theatreId: "OTHER", result: "success" }]);
check("a play logged on another theatre does not count", !!SC.seriesLock(P("coin2"), all, otherTheatre));

const lkPass = SC.seriesLock(P("pass2"), all, playsWith([{ presetId: "pass1", theatreId: "T1", result: "failure" }]));
check("'pass' rule: a fail keeps it locked", !!lkPass && lkPass.reason.startsWith("after a Pass"));
check("'pass' rule: a success unlocks", SC.seriesLock(P("pass2"), all, playsWith([{ presetId: "pass1", theatreId: "T1", result: "success" }])) === null);
check("'pass' rule: a crit unlocks", SC.seriesLock(P("pass2"), all, playsWith([{ presetId: "pass1", theatreId: "T1", result: "crit" }])) === null);

check("missing part before does not lock (lint warns instead)", SC.seriesLock(P("gap3"), all, none) === null);

// The picker gets the pinned-only filtered list for the tile, but locks are
// worked out against every preset (part 1 lives on another tile).
const atRoyalApproach = all.filter(p => !p.pinnedOnly || p.id === "coin2");
check("pinned-only: part 1 hidden on part 2's tile", !atRoyalApproach.some(p => p.id === "coin1"));
check("...but part 2 still locks against it", !!SC.seriesLock(P("coin2"), all, none) && SC.seriesLock(P("coin2"), atRoyalApproach, none) === null);

// --- board + map rows ----------------------------------------------------------
check("pinned-only board preset may move tokens on its own map", SC.stageOf(P("guard"), T).kind === "board");
check("a floating board preset with map rows still goes to the theatre", SC.stageOf(P("walker"), T).kind === "theatre" && SC.stageOf(P("walker"), T).fallback === true);

// --- lint ---------------------------------------------------------------------
check("lint: gap", SC.seriesProblems(P("gap3"), all).some(s => s.includes("no part 2")));
check("lint: two presets as the same part", SC.seriesProblems(P("dup"), all).some(s => s.includes("also part 1")));
check("lint: clean series", SC.seriesProblems(P("coin2"), all).length === 0 && SC.seriesProblems(P("wind"), all).length === 0);
const libPart = { ...P("coin2"), libraryTags: ["castle"] };
check("lint: library presets can't join", SC.seriesProblems(libPart, all).some(s => s.includes("Event Library")));

// --- the deciding check (rows report post-order: a nested check before its parent) ---
const run = (rows, reports) => { const t = SC.outcomeTracker(SC.walkAll); for (const [r, o] of reports) t.add(r, { outcome: o }); return t.outcome; };
{
  const haul = { id: "haul", type: "runCheck" };
  const runFor = { id: "run", type: "runCheck", failureRows: [{ type: "floatingText" }, haul] };
  const span = [{ type: "showChoices", options: [{ rows: [runFor] }] }];
  check("nested check decides (Span: fail, then haul crit)", run(span, [[haul, "crit"], [runFor, "failure"]]) === "crit");
  const plates = { id: "plates", type: "runCheck" };
  const mural = { id: "mural", type: "runCheck", failureRows: [{ type: "floatingText" }, plates] };
  check("nested check decides (Kings: mural fail, plates pass)", run([mural], [[plates, "success"], [mural, "failure"]]) === "success");
  const deep = { id: "deep", type: "runCheck" };
  const outer = { id: "outer", type: "runCheck", successRows: [{ type: "condition", thenRows: [deep], elseRows: [] }] };
  check("nested deeper (inside a condition)", run([outer], [[deep, "fumble"], [outer, "success"]]) === "fumble");
  const a = { id: "a", type: "runCheck" }, b = { id: "b", type: "runCheck" };
  check("checks one after another: last wins", run([a, b], [[a, "success"], [b, "failure"]]) === "failure");
  const lone = { id: "lone", type: "runCheck", successRows: [{ id: "x", type: "runCheck" }] };
  check("parent counts when its nested check never ran", run([lone], [[lone, "failure"]]) === "failure");
  check("no check: null", run([{ type: "floatingText" }], []) === null);
  check("other rows are ignored", run([], [[{ type: "dealDamage" }, "success"]]) === null);
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
