// Node checks: Change Scene's door sound (door-sound.js): indoor <-> outdoor walks only, never map edges, cutscenes
// or a door that already plays its own sound; the row can force it on / off.
// Run: node door-sound.test.mjs
let pass = 0, fail = 0;
const ok = (name, c, got) => { if (c) pass++; else { fail++; console.log("FAIL", name, got === undefined ? "" : JSON.stringify(got)); } };

await import("./door-sound.js");
const DS = globalThis.oni.DoorSound;
const MOD = "fabula-ultima-companion";
const sc = (flags) => ({ flags: { [MOD]: flags } });
const look = (interior) => ({ v: 1, variants: [{ id: "day", src: "x.webp" }], ...(interior ? { interior: true } : {}) });

// Mistilteinn scenes as they are (realsnap 12-27)
const RSOUTH = sc({ sky: "painted", paintedLook: look(false), townBuild: true });
const T01 = sc({ sky: "painted", paintedLook: look(false), townBuild: true });
const INN = sc({ paintedLook: look(true), m2slice: true });                    // Sleeping Sheep Inn: no sky flag
const GUEST = sc({ paintedLook: look(true) });
const CRYPT = sc({ sky: "indoor", paintedLook: look(true) });
const RETIRED = sc({ sky: "outdoor" });                                       // no painted look: the sky flag
const THEATRE = sc({ cs001: "carriage" });                                    // R00b Carriage Interior
const DRAGONSLAYER = { flags: {} };

ok("painted street = outdoor", DS.spaceOf(RSOUTH) === "outdoor");
ok("painted interior = indoor", DS.spaceOf(INN) === "indoor");
ok("sky flag when no painted look", DS.spaceOf(RETIRED) === "outdoor");
ok("nothing known = null", DS.spaceOf(THEATRE) === null && DS.spaceOf(DRAGONSLAYER) === null && DS.spaceOf(null) === null);
ok("explicit flag wins", DS.spaceOf(sc({ mapSpace: "none", paintedLook: look(true) })) === "none" && DS.spaceOf(sc({ mapSpace: "outdoor", paintedLook: look(true) })) === "outdoor");

const door = { type: "changeScene", arrival: "token" };
ok("leave the inn -> street: door", DS.decide({ row: door, from: INN, to: RSOUTH }).play === true);
ok("street -> inn with no own sound: door", DS.decide({ row: door, from: RSOUTH, to: INN }).play === true);
ok("street -> inn after its own Door1 row: one sound only", DS.decide({ row: door, from: RSOUTH, to: INN, recentSoundMs: 40 }).play === false);
ok("an old sound long ago does not count", DS.decide({ row: door, from: RSOUTH, to: INN, recentSoundMs: 60000 }).play === true);
ok("map-edge walk outdoor -> outdoor: silent", DS.decide({ row: door, from: RSOUTH, to: T01 }).play === false);
ok("room to room indoors: silent", DS.decide({ row: door, from: INN, to: GUEST }).play === false);
ok("down to the crypt (outdoor chapel -> indoor): door", DS.decide({ row: door, from: sc({ sky: "painted", paintedLook: look(false) }), to: CRYPT }).play === true);
ok("cutscene cut (screen staged): silent", DS.decide({ row: door, from: INN, to: RSOUTH, staged: true }).play === false);
ok("theatre arrival: silent", DS.decide({ row: { ...door, arrival: "theatre" }, from: RSOUTH, to: INN }).play === false);
ok("unknown scenes (Dragonslayer): silent", DS.decide({ row: door, from: DRAGONSLAYER, to: DRAGONSLAYER }).play === false);
ok("to a theatre scene: silent", DS.decide({ row: door, from: RSOUTH, to: THEATRE }).play === false);
ok("mapSpace none: silent", DS.decide({ row: door, from: sc({ mapSpace: "none" }), to: RSOUTH }).play === false);
ok("row on: plays even in a cutscene", DS.decide({ row: { ...door, doorSound: "on" }, from: RSOUTH, to: T01, staged: true }).play === true);
ok("row off: never", DS.decide({ row: { ...door, doorSound: "off" }, from: INN, to: RSOUTH }).play === false);
ok("old rows (no field) are auto", DS.modeOf({}) === "auto" && DS.modeOf({ doorSound: "weird" }) === "auto");

console.log(`door-sound: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
