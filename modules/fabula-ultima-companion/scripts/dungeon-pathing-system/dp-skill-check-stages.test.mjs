// Tests for Skill Check stages + Event Library (dp-skill-check.js): where a
// preset plays, the On-the-board fallback, library tag matching and the
// played-log keys. No game: a few stub scenes stand in for the world.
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

const check1 = { type: "runCheck", attrA: "DEX", attrB: "MIG", dl: 10, targets: [{ kind: "party" }], combine: "all" };
const T = scene("T1", "Fafnir Castle - Interior", "theatre", { tiles: [
  tile("chain", "Swaying Chain Bridge", { skillCheckStage: "board" }, [{ type: "floatingText" }, check1]),
  tile("egg", "The Warm Egg", { skillCheckStage: "eventMap", skillCheckStageScene: "EM", skillCheckEntryX: 632, skillCheckEntryY: 1560, skillCheckExp: 2, skillCheckPassOnly: true },
    [{ type: "cameraPan" }, { type: "showChoices", options: [{ rows: [{ type: "moveToken" }, { ...check1, failureRows: [{ type: "jumpTo" }] }] }] }]),
  tile("voices", "Voices Below the Hall", {}, [check1]),
  tile("bad", "Bridge With A Pan", { skillCheckStage: "board" }, [{ ...check1, successRows: [{ type: "cameraPan" }] }]),
  tile("lost", "Lost Map", { skillCheckStage: "eventMap", skillCheckStageScene: "nope" }, [check1]),
] });
const LIB = scene("L1", "Event Library", "theatre", { tiles: [
  tile("glint", "Glint in the Rubble", { skillCheckStage: "board", skillCheckLibraryTags: "Castle, ruins" }, [check1]),
  tile("sea", "Salt Spray", { skillCheckLibraryTags: "coast" }, [check1]),
  tile("any", "Odd Echo", { skillCheckLibraryTags: "any" }, [check1]),
  tile("plain", "Not Shared", {}, [check1]),
] });
const BOARD = scene("B1", "Fafnir Castle - Chain Bridges", "dungeon", { net: ["Scene.T1"], general: { skillCheckLibraryTags: "castle" } });
const EM = scene("EM", "Event map: Hatchery", "exploration");
const OTHER = scene("B2", "Coast Road", "dungeon", { general: { skillCheckLibraryTags: "" } });

globalThis.window = globalThis;
globalThis.game = { scenes: new Coll(T, LIB, BOARD, EM, OTHER), user: { isGM: false } };
globalThis.Hooks = { once() {}, on() {} };
const labels = { cameraPan: "Camera Pan", moveToken: "Move Token", jumpTo: "Jump To" };
globalThis.oni = { EventSystem: {
  Core: { readEventData: (t) => ({ eventRows: t._rows }) },
  EventRegistry: {
    peek: (type) => (labels[type] ? { label: labels[type] } : null),
    walkRows(rows, fn) { (function walk(list) { for (const r of list ?? []) { fn(r); for (const k of ["successRows", "failureRows"]) walk(r[k]); for (const o of r.options ?? []) walk(o.rows); } })(rows); },
  },
} };
vm.runInThisContext(readFileSync(resolve(HERE, "dp-skill-check.js"), "utf8"), { filename: "dp-skill-check.js" });
const SC = globalThis.DungeonPathing?.SkillCheck;
check("SkillCheck API is published", !!SC?.stageOf && !!SC?.libraryPresetsFor);
if (!SC) process.exit(1);

// --- tags + map rows ------------------------------------------------------
check("parseTags trims, lowercases, drops blanks", JSON.stringify(SC.parseTags(" Castle, ruins ,, ")) === '["castle","ruins"]');
check("libraryTagsOf reads the dungeon's Scene Config", JSON.stringify(SC.libraryTagsOf(BOARD)) === '["castle"]');
check("mapRowKinds finds rows inside choices and branches",
  JSON.stringify(SC.mapRowKinds(T.tiles.get("egg")._rows).sort()) === '["cameraPan","jumpTo","moveToken"]');
check("mapRowKinds: screen-only rows need no map", SC.mapRowKinds(T.tiles.get("chain")._rows).length === 0);
check("Play Animation on the screen is fine, on a token is a map row",
  SC.mapRowKinds([{ type: "playAnimation", where: "screen" }]).length === 0 && SC.mapRowKinds([{ type: "playAnimation", where: "party" }]).length === 1);

// --- presets + stages -----------------------------------------------------
const theatre = SC.theatreFor(BOARD);
check("theatreFor finds the theatre in the Scene Network", theatre?.id === "T1");
const own = SC.presetsOn(theatre);
const by = (id) => own.find(p => p.id === id);
check("presetsOn reads stage, Event map, entry, EXP", by("egg").stage === "eventMap" && by("egg").stageSceneId === "EM"
  && by("egg").entry?.x === 632 && by("egg").entry?.y === 1560 && by("egg").exp === 2 && by("egg").passOnly === true && by("egg").homeId === "T1");
check("no stage set = theatre (default)", by("voices").stage === "" && SC.stageOf(by("voices"), theatre).kind === "theatre" && !SC.stageOf(by("voices"), theatre).fallback);
check("On the board with no map rows plays on the board", SC.stageOf(by("chain"), theatre).kind === "board");
{
  const st = SC.stageOf(by("bad"), theatre);
  check("On the board with a map row falls back to the theatre, naming the row", st.kind === "theatre" && st.fallback && /Camera Pan/.test(st.note), st.note);
}
check("Event map plays on its scene", SC.stageOf(by("egg"), theatre).kind === "eventMap" && SC.stageOf(by("egg"), theatre).scene.id === "EM");
check("a missing Event map scene falls back to the theatre", SC.stageOf(by("lost"), theatre).kind === "theatre" && SC.stageOf(by("lost"), theatre).fallback);
check("no theatre: the default plays in place", SC.stageOf(by("voices"), null).kind === "inPlace");

// --- Event Library ----------------------------------------------------------
const lib = SC.libraryPresetsFor(BOARD, theatre);
check("library: matching tag + 'any' slates show, others do not",
  JSON.stringify(lib.map(p => p.id).sort()) === '["any","glint"]', lib.map(p => p.id).join(","));
check("library presets are marked and keep their home scene", lib.every(p => p.library && p.homeId === "L1"));
check("the dungeon's own theatre is never read as a library", !lib.some(p => p.homeId === "T1"));
check("a map with no tags gets no library presets", SC.libraryPresetsFor(OTHER, null).length === 0);
check("a library preset set to Theatre uses the visiting dungeon's theatre", SC.stageOf(lib.find(p => p.id === "any"), theatre).scene?.id === "T1");

// --- played log -------------------------------------------------------------
const log = [
  { presetId: "voices", theatreId: "T1" },
  { presetId: "voices", theatreId: "T9" },                    // same id, another theatre
  { presetId: "glint", theatreId: "L1", library: true, mapId: "Bx" },
  { presetId: "glint", theatreId: "L1", library: true, mapId: "B1" },
];
check("theatre preset: counted per theatre (old rows read as before)", SC.playsOf(log, "T1", by("voices")).length === 1);
check("library preset: counted once across every dungeon", SC.playsOf(log, "T1", lib.find(p => p.id === "glint")).length === 2);
check("library rows never count for a theatre preset of the same id", SC.playsOf([{ presetId: "voices", theatreId: "T1", library: true }], "T1", by("voices")).length === 0);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
