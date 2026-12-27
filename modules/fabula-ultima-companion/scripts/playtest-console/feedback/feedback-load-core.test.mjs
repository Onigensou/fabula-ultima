// Headless tests for the PT-F feedback-save loader core (Console v2, PM B6):
// snapshot kinds, version stamp, cheats read from PT-D state + the console log,
// compatibility check, note references from an exported report.
// Run: node <this file>
import * as L from "./feedback-load-core.js";
import * as FB from "./feedback-core.js";
import { isGreyBox } from "../checkpoints/pt-b-core.js";

let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

// ── kinds ──
check("kind: note with a save file → restorable", L.noteKind({ save: { file: "N-001-save.json" } }) === "restorable");
check("kind: note without a save → diagnostic", L.noteKind({ save: null }) === "diagnostic" && L.noteKind({}) === "diagnostic" && L.noteKind(null) === "diagnostic");
const itR = FB.buildItem({ localId: "N-001", session: "s", save: { file: "N-001-save.json" }, context: { cheats: { v: 1, active: true } } });
const itD = FB.buildItem({ localId: "N-002", session: "s", context: {} });
check("buildItem: snapshot field + cheats copied", itR.snapshot === "restorable" && itD.snapshot === "diagnostic" && itR.context.cheats?.active === true && itD.context.cheats === null);

// ── versions ──
check("compareVersions", L.compareVersions("1.0.891", "1.0.887") === 1 && L.compareVersions("1.0.9", "1.0.10") === -1 && L.compareVersions("1.0", "1.0.0") === 0 && L.compareVersions("abc", "1.0") === null && L.compareVersions(null, "1") === null);
check("splitWorld", JSON.stringify(L.splitWorld("mystery-of-mistilteinn 1.0")) === JSON.stringify({ id: "mystery-of-mistilteinn", version: "1.0" }) && L.splitWorld("w").version === null && L.splitWorld("? 1").id === null);

// ── cheats ──
const T0 = "2026-12-27T10:00:00.000Z";
const log = [
  { at: "2026-12-27T09:00:00.000Z", kind: "mutate", text: "old playtest edit", source: "pt-e.story" },          // before this playtest
  { at: "2026-12-27T10:01:00.000Z", kind: "pt-d.pace", text: "Event speed: 4x", source: "pt-d" },                 // a speed change itself is state, not a list item
  { at: "2026-12-27T10:02:00.000Z", kind: "pt-d.skip", text: "Skip dialogue started in Benedict (row 3)", source: "pt-d" },
  { at: "2026-12-27T10:02:30.000Z", kind: "pt-d.skip", text: "Skip dialogue stopped: reached a choice", source: "pt-d" },
  { at: "2026-12-27T10:03:00.000Z", kind: "pt-d.pace", text: "Fast-forwarded First Fog (12 rows)", source: "pt-d" },
  { at: "2026-12-27T10:04:00.000Z", kind: "mutate", ok: true, text: "Victory (round 2 vs Fog Wisp)", source: "pt-d.battle" },
  { at: "2026-12-27T10:05:00.000Z", kind: "mutate", ok: true, text: "Emergency End: Mary talk (row 4)", source: "pt-d.end" },
  { at: "2026-12-27T10:06:00.000Z", kind: "mutate", ok: true, text: "Set switch MS_FIRST_FOG on", source: "pt-e.story" },
  { at: "2026-12-27T10:07:00.000Z", kind: "mutate", ok: true, text: "Checkpoint M2-03: Day 2 morning", source: null },
  { at: "2026-12-27T10:08:00.000Z", kind: "mutate", ok: false, text: "Set switch X — failed", source: "pt-e.story" },   // failed: not a cheat
  { at: "2026-12-27T10:09:00.000Z", kind: "mutate", ok: true, text: "Something else", source: "pt-z" },
  { at: "2026-12-27T10:10:00.000Z", kind: "feedback", text: "Feedback N-001" },
];
const ch = L.readCheats({ active: true, enteredAt: T0, pace: { mode: "x4", skip: false }, battle: { encountersOff: true }, log });
check("cheats: speed + encounters from PT-D state", ch.speed === "x4" && ch.encountersOff === true && ch.skipping === false);
check("cheats: only this playtest's entries", !ch.storyEdits.some((e) => /old playtest/.test(e.text)) && ch.storyEdits.length === 1);
check("cheats: classified", ch.skipped.length === 1 && ch.fastForwarded.length === 1 && ch.forced.length === 1 && ch.emergencyEnds.length === 1 && ch.loads.length === 1 && ch.other.length === 1, JSON.stringify(ch));
check("cheats: any", L.anyCheats(ch) && !L.anyCheats(L.readCheats({ active: true, enteredAt: T0, log: [] })));
const off = L.readCheats({ active: false, enteredAt: T0, pace: { mode: "x4" }, battle: { encountersOff: true }, log });
check("cheats: mode off → nothing counts", !L.anyCheats(off) && off.speed === "normal" && off.encountersOff === false);
const lines = L.cheatLines(ch);
check("cheatLines: readable", lines.includes("Event speed: 4x") && lines.includes("Field encounters OFF") && lines.some((l) => /^Battle shortcut: Victory/.test(l)) && lines.some((l) => /^Event ended early: Emergency End/.test(l)) && lines.some((l) => /^Dialogue skipped:/.test(l)) && lines.some((l) => /^Story edit:/.test(l)) && lines.some((l) => /^Jump \/ load: Checkpoint/.test(l)), lines.join(" | "));
check("cheatLines: none / pre-v2", L.cheatLines(L.readCheats({ active: true, enteredAt: T0 }))[0].startsWith("None") && /before Console v2/.test(L.cheatLines(null)[0]));
const big = L.readCheats({ active: true, enteredAt: T0, log: Array.from({ length: 60 }, (_, i) => ({ at: `2026-12-27T11:${String(i).padStart(2, "0")}:00.000Z`, kind: "mutate", text: `e${i}`, source: "pt-e.story" })) });
check("cheats: bounded lists", big.storyEdits.length === 20 && big.storyEdits.at(-1).text === "e59");

// ── stamp ──
const versions = { foundry: "12.331", system: "custom-system-builder 3.x", engine: "1.0.891", world: "mystery-of-mistilteinn 1.0", content: "c1e6248", profile: "mistilteinn" };
const st = L.saveStamp({ localId: "N-003", session: "2026-12-27_1530", savedAt: "x", versions, saveVersion: 1, cheats: ch });
check("stamp: kind/v + made-on versions + cheats", st.kind === "feedback-save" && st.v === 2 && st.made.worldId === "mystery-of-mistilteinn" && st.made.worldVersion === "1.0" && st.made.engine === "1.0.891" && st.made.content === "c1e6248" && st.made.saveVersion === 1 && st.cheats.speed === "x4");

// ── compatibility ──
const scenes = new Map([
  ["sc1", { name: "Town Square", src: "maps/town-painted.webp", painted: true, storyBg: false, fallback: null }],
  ["sc2", { name: "Inn", src: "maps/inn-v2.webp", painted: true, storyBg: false, fallback: null }],
  ["sc3", { name: "Cutscene", src: "maps/cg.webp", painted: true, storyBg: true, fallback: null }],
]);
const current = { worldId: "mystery-of-mistilteinn", worldVersion: "1.0", engine: "1.0.891", content: "c1e6248", saveVersion: 1, profile: "mistilteinn" };
const blobOf = (made = {}, extra = {}) => ({ version: 1, savedAt: "x", label: "l", data: { activeScene: { sceneId: "sc1", sceneName: "Town Square" }, sceneBackgrounds: { sc1: "maps/town-painted.webp", sc2: "maps/inn-v2.webp", sc3: "worlds/x/assets/blockout/cg.webp" }, ...extra },
  playtest: { ...L.saveStamp({ localId: "N-1", session: "s", versions, saveVersion: 1, cheats: L.readCheats({ active: true, enteredAt: T0 }) }), made: { ...L.saveStamp({ versions }).made, saveVersion: 1, ...made } } });
const ok = L.compatCheck({ blob: blobOf(), current, scenes, isGreyBox });
check("compat: same versions, clean → ok", ok.level === "ok" && !ok.warnings.length && !ok.blockers.length, JSON.stringify(ok.warnings));
check("compat: storyBg scene's grey-box is left alone (not counted)", ok.staleBackgrounds.length === 0);
const older = L.compatCheck({ blob: blobOf({ engine: "1.0.850" }), current, scenes, isGreyBox });
check("compat: older engine → warn", older.level === "warn" && older.warnings.some((w) => /older engine \(1\.0\.850/.test(w)));
const newer = L.compatCheck({ blob: blobOf({ engine: "1.0.950" }), current, scenes, isGreyBox });
check("compat: newer engine → warn (update first)", newer.level === "warn" && newer.warnings.some((w) => /NEWER engine/.test(w)));
const content = L.compatCheck({ blob: blobOf({ content: "aaaa111" }), current, scenes, isGreyBox });
check("compat: content build differs → warn", content.level === "warn" && content.warnings.some((w) => /Content build differs/.test(w)));
const world = L.compatCheck({ blob: blobOf({ worldId: "fabula-ultima-2" }), current, scenes, isGreyBox });
check("compat: other world → block", world.level === "block" && world.blockers.some((b) => /fabula-ultima-2/.test(b)));
const fmt = L.compatCheck({ blob: { ...blobOf(), version: 2 }, current, scenes, isGreyBox });
check("compat: newer save format → block", fmt.level === "block" && fmt.blockers.some((b) => /save format/.test(b)));
const prof = L.compatCheck({ blob: blobOf(), current: { ...current, profile: "dragonslayer" }, scenes, isGreyBox });
check("compat: not Mistilteinn → block", prof.level === "block");
const nodata = L.compatCheck({ blob: { version: 1 }, current, scenes });
check("compat: no data → block", nodata.level === "block");
const rp = L.compatCheck({ blob: { ...blobOf(), playtest: { kind: "restore-point", seq: 3 } }, current, scenes, isGreyBox });
check("compat: a restore point file is not a feedback save → block", rp.level === "block");
const sup = L.compatCheck({ blob: blobOf({}, { sceneBackgrounds: { sc1: "worlds/x/assets/blockout/town.webp", sc2: "maps/inn-v1.webp" } }), current, scenes, superseded: ["maps/inn-v1.webp"], isGreyBox });
check("compat: grey-box + superseded backgrounds → warn, named", sup.level === "warn" && sup.staleBackgrounds.join() === "Town Square,Inn" && sup.warnings.some((w) => /Outdated map pictures/.test(w)));
const gone = L.compatCheck({ blob: blobOf({}, { activeScene: { sceneId: "zz", sceneName: "Old Map" }, sceneBackgrounds: { zz: "a.webp", sc1: "maps/town-painted.webp" } }), current, scenes, isGreyBox });
check("compat: active map not in this world → block; missing maps counted", gone.level === "block" && gone.missingScenes.join() === "zz" && gone.blockers.some((b) => /Old Map/.test(b)));
const cheaty = L.compatCheck({ blob: { ...blobOf(), playtest: { ...blobOf().playtest, cheats: ch } }, current, scenes, isGreyBox });
check("compat: cheats at capture → warn + carried", cheaty.level === "warn" && cheaty.cheats.speed === "x4" && cheaty.warnings.some((w) => /Console overrides/.test(w)));
// A PT-C (v1) save: no made-on stamp; the note's context versions stand in.
const v1blob = { version: 1, data: { activeScene: { sceneId: "sc1" }, sceneBackgrounds: {} }, playtest: { kind: "feedback-save", localId: "N-001", session: "s", savedAt: "x" } };
const v1 = L.compatCheck({ blob: v1blob, item: { context: { versions: { engine: "1.0.887", world: "mystery-of-mistilteinn 1.0", content: "9117b60" } } }, current, scenes, isGreyBox });
check("compat: v1 save → note versions used, older engine + content warned, no cheats recorded", v1.made.from === "note" && v1.made.engine === "1.0.887" && v1.level === "warn" && v1.notes.some((n) => /before Console v2/.test(n)), JSON.stringify(v1.warnings));
const bare = L.compatCheck({ blob: v1blob, item: null, current, scenes, isGreyBox });
check("compat: no versions anywhere → warn (outdated?)", bare.level === "warn" && bare.made.from === "none" && bare.warnings.some((w) => /before Console v2/.test(w)));

// ── references from a report ──
const refs = [
  ["2026-12-27_1530/N-003", "2026-12-27_1530|N-003"],
  ["feedback/2026-12-27_1530/N-003-save.json", "2026-12-27_1530|N-003"],
  ["worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/2026-12-27_table/N-012.json", "2026-12-27_table|N-012"],
  ["C:\\Users\\Oni\\AppData\\Local\\FoundryVTT\\Data\\worlds\\mystery-of-mistilteinn\\fu-saves\\playtest\\feedback\\2026-12-27_1530\\N-003-save.json", "2026-12-27_1530|N-003"],
  ["save `worlds/w/fu-saves/playtest/feedback/2026-12-27_1530/N-004-save.json`", "2026-12-27_1530|N-004"],
  ["N-003", null], ["", null], ["2026-12-27_1530", null],
];
for (const [t, want] of refs) { const r = L.parseNoteRef(t); check(`parseNoteRef ${JSON.stringify(t).slice(0, 60)}`, (r ? `${r.session}|${r.localId}` : null) === want, JSON.stringify(r)); }

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
