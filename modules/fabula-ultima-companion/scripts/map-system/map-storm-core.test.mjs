// ============================================================================
// Map storm: pure-half harness.
//
//     node scripts/map-system/map-storm-core.test.mjs
//
// Bare Node, no Foundry. The load-bearing cases: no flag / no zones = no storm,
// "below" never draws bolts or clips, timings stay inside their ranges.
// ============================================================================

import { readStormConfig, nextDelayMs, pickStrike, patternFor, levelAt, patternLength, makeBolt, thunderFor, DEFAULT_SOUNDS, pickAbyssStrike, abyssLevels, inPoly } from "./map-storm-core.js";

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.log("FAIL", label); } };
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

// off cases
ok("no flag", readStormConfig(undefined) === null);
ok("not an object", readStormConfig("storm") === null);
ok("disabled", readStormConfig({ enabled: false, zones: [{ x: [0, 1], y: [0, 1] }] }) === null);
ok("no zones", readStormConfig({ mode: "above" }) === null);
ok("bad zones only", readStormConfig({ zones: [{ x: [0], y: "a" }] }) === null);

// above
const solid = [[0, 0], [100, 0], [100, 100]];
const A = readStormConfig({ mode: "above", zones: [{ x: [20, 250], y: [380, 640] }, { x: [20, 200], y: [1050, 1400], sheet: true, far: 0.7 }], solid });
ok("above mode", A.mode === "above");
ok("above defaults every", A.every[0] === 6 && A.every[1] === 14);
ok("above keeps solid", A.solid.length === 3);
ok("above default sounds", A.sounds === DEFAULT_SOUNDS && A.sounds.length === 5);
ok("above zone sheet flag", A.zones[0].sheet === false && A.zones[1].sheet === true);
ok("above far floor", readStormConfig({ zones: [{ x: [0, 1], y: [0, 1], far: 0 }] }).zones[0].far === 0.3);
ok("reversed pair sorted", readStormConfig({ zones: [{ x: [9, 1], y: [5, 2] }] }).zones[0].x[0] === 1);

// below
const B = readStormConfig({ mode: "below", zones: [{ x: [250, 650], y: [1150, 1350] }], solid });
ok("below drops solid", B.solid === null);
ok("below zones are sheet", B.zones[0].sheet === true);
ok("below quieter", B.volume < A.volume && B.rate[1] < A.rate[0]);
ok("below flash softer", B.flash < A.flash);

// timing
ok("delay lo", nextDelayMs(A, () => 0) === 6000);
ok("delay hi", nextDelayMs(A, () => 0.999999) <= 14000 && nextDelayMs(A, () => 0.999999) > 13900);
ok("every min 1 s", readStormConfig({ every: [0, 0], zones: [{ x: [0, 1], y: [0, 1] }] }).every[0] === 1);

// strikes land inside their zone
for (let i = 0; i < 200; i++) {
  const s = pickStrike(A);
  const z = A.zones.find((q) => s.x >= q.x[0] && s.x <= q.x[1] && s.y >= q.y[0] && s.y <= q.y[1]);
  if (!z) { ok("strike in a zone", false); break; }
}
ok("strike rand=1 stays in range", (() => { const s = pickStrike(A, () => 0.9999999); return s.x <= 200 && s.y <= 1400; })());

// patterns
const bolt = patternFor(A, { sheet: false }), sheet = patternFor(A, { sheet: true }), below = patternFor(B, { sheet: true });
ok("bolt peaks at 1", levelAt(bolt, 0) === 1);
ok("between keys interpolates", Math.abs(levelAt(bolt, 30) - 0.625) < 1e-9);
ok("after end is 0", levelAt(bolt, patternLength(bolt) + 1) === 0);
ok("sheet softer", levelAt(sheet, 0) < levelAt(bolt, 0));
ok("below differs", below !== sheet && patternLength(below) === 400);

// bolt geometry
const bl = makeBolt(100, 500, seq(0.5, 0.1, 0.9, 0.3, 0.7));
ok("bolt starts above the map", bl.main[0][1] < 0);
ok("bolt ends at its y", bl.main[bl.main.length - 1][1] === 500);
ok("bolt descends", bl.main.every((p, i) => i === 0 || p[1] >= bl.main[i - 1][1]));

// thunder
const tn = thunderFor(A, { sheet: false, far: 1 }, () => 0);
ok("thunder near delay", tn.delayMs === 300 && tn.volume === A.volume && tn.src === A.sounds[0]);
const tf = thunderFor(A, { sheet: true, far: 2 }, () => 1);
ok("sheet thunder later + quieter", tf.delayMs === 900 + 1300 * 2 && tf.volume < A.volume);
ok("below thunder pitched down", thunderFor(B, { sheet: true, far: 1 }, () => 0.5).rate < 0.8);

// abyss (Fafnir Encounter): strikes inside the holes, in the from band; the mockup's timings
const HOLES = [[[0, 774], [157, 822], [290, 725], [399, 629], [520, 629], [520, 750], [484, 846], [399, 919], [363, 1086], [0, 1086]],
  [[1028, 725], [1137, 725], [1149, 774], [1209, 846], [1391, 870], [1451, 846], [1451, 1086], [1209, 1086], [1137, 967], [1064, 870]]];
const Y = readStormConfig({ mode: "abyss", holes: HOLES, from: [600, 1086] });
ok("abyss mode", Y.mode === "abyss" && Y.holes.length === 2);
ok("abyss defaults", Y.every[0] === 2.4 && Y.every[1] === 6.2 && Y.volume === 0.2 && Y.flash === 0 && Y.mapFlash === 0);
ok("abyss no holes = off", readStormConfig({ mode: "abyss", holes: [] }) === null);
ok("abyss thunder rate 0.7", thunderFor(Y, { far: 1 }, () => 0.5).rate === 0.7);
ok("abyss thunder delay 300-900", thunderFor(Y, { far: 1 }, () => 0).delayMs === 300 && thunderFor(Y, { far: 1 }, () => 0.999).delayMs <= 900);
let inside = 0, band = 0, bolts = 0;
for (let i = 0; i < 300; i++) {
  const st = pickAbyssStrike(Y);
  if (!st) continue;
  if (HOLES.some((h) => inPoly(st.x, st.y, h))) inside++;
  if (st.y >= 600 && st.y <= 1086) band++;
  const rise = st.y - st.pts[0][1];
  if (st.pts.length === 7 && rise >= 90 && rise <= 170 && st.pts[6][1] === st.y) bolts++;
}
ok("abyss strikes in holes", inside === 300 && band === 300);
ok("abyss bolt 6 segments, 90-170 up", bolts === 300);
ok("abyss bolt shows 0-170 and 230-300", abyssLevels(100).bolt && !abyssLevels(200).bolt && abyssLevels(250).bolt && !abyssLevels(320).bolt);
ok("abyss lift linear 600", abyssLevels(0).lift === 1 && Math.abs(abyssLevels(300).lift - 0.5) < 1e-9 && abyssLevels(600).lift === 0);
ok("abyss glow 0.5 fading 650", abyssLevels(0).glow === 0.5 && abyssLevels(650).glow === 0);

console.log(`map-storm-core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
