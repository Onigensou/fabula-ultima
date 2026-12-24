// node scripts/scene-music/scene-music-core.test.mjs [path/to/music.json]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickTrack, wantedTrack, lint, PERIODS } from "./scene-music-core.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", name); };

const C = {
  nightPeriods: ["night"],
  tracks: { town: { day: "Day", night: "Night" }, interior: "Calm", eve: { evening: "Dusk", default: "Other" } },
  scenes: { T01: "town", "T01-ITEM": "interior", X: "Direct Sound", E: "eve" },
};

t("string set", () => assert.equal(pickTrack("Calm", "night"), "Calm"));
t("day/night set", () => {
  assert.equal(pickTrack(C.tracks.town, "morning"), "Day");
  assert.equal(pickTrack(C.tracks.town, "afternoon"), "Day");
  assert.equal(pickTrack(C.tracks.town, "evening"), "Day");
  assert.equal(pickTrack(C.tracks.town, "night"), "Night");
});
t("evening counts as night when listed", () => assert.equal(pickTrack(C.tracks.town, "evening", ["evening", "night"]), "Night"));
t("period key beats day/night, default catches the rest", () => {
  assert.equal(pickTrack(C.tracks.eve, "evening"), "Dusk");
  assert.equal(pickTrack(C.tracks.eve, "morning"), "Other");
});
t("scene lookups", () => {
  assert.equal(wantedTrack(C, "T01", "night"), "Night");
  assert.equal(wantedTrack(C, "T01-ITEM", "night"), "Calm");
  assert.equal(wantedTrack(C, "X", "morning"), "Direct Sound");
  assert.equal(wantedTrack(C, "NOPE", "morning"), null);
  assert.equal(wantedTrack(C, "", "morning"), null);
  assert.equal(wantedTrack(null, "T01", "morning"), null);
});
t("a track-set name is not looked up through Object.prototype", () => assert.equal(wantedTrack({ scenes: { A: "toString" }, tracks: {} }, "A", "morning"), "toString"));
t("lint", () => {
  assert.deepEqual(lint(C, ["Day", "Night", "Calm", "Direct Sound", "Dusk", "Other"]), []);
  assert.ok(lint(C, ["Day"]).some((p) => p.includes('"Night"')));
  assert.ok(lint({ scenes: { A: { morning: "x" } } }).some((p) => p.startsWith("A: no track")));
});

const file = process.argv[2];
if (file) t(`world file ${file}`, () => {
  const j = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(lint(j), []);
  for (const code of Object.keys(j.scenes)) for (const p of PERIODS) assert.ok(wantedTrack(j, code, p));
});
console.log(`${n} passed`);
