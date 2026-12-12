// Oath of Servitude clock (Node, no Foundry).
//   node scripts/sealing-crystal/nidhogg-oath.test.mjs
import { dizzyParams } from "./oath-dizzy-filter.js";
import { OATH_BEATS, OATH_END, OATH_T, OATH_HITS, oathBeats, oathState, oathBeatAt } from "./nidhogg-oath.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// the beat table: contiguous, monotonic, ends at OATH_END
ok(OATH_BEATS[0].a === 0, "table starts at 0");
ok(OATH_BEATS.at(-1).b === OATH_END && OATH_END === 31.6, "table ends at OATH_END 31.6");
for (let i = 0; i < OATH_BEATS.length; i++) {
  const e = OATH_BEATS[i];
  ok(e.b > e.a, `beat ${e.id} has a length`);
  if (i) ok(e.a === OATH_BEATS[i - 1].b, `beat ${e.id} starts where ${OATH_BEATS[i - 1].id} ended`);
}
ok(new Set(OATH_BEATS.map((e) => e.id)).size === OATH_BEATS.length, "beat ids are unique");

// the rule beats
const B = oathBeats();
ok(B.black === 10.4 && B.eyes === 15.4 && B.end === OATH_END, "black 10.4, eyes 15.4, end 31.6");
ok(B.down >= B.black && B.down <= B.black + 0.5, `down just after full black (${B.down})`);
ok(B.hidden >= B.black && B.hidden <= B.black + 0.5, `hidden just after full black (${B.hidden})`);
ok(B.reveal > B.black && B.reveal < B.eyes && B.eyes - B.reveal <= 1, `reveal inside the black, shortly before the eyes (${B.reveal})`);
ok(B.down <= B.hidden && B.hidden < B.reveal && B.eyes < B.drink && B.drink < B.end, "rule beats in order");
for (const k of ["down", "hidden", "reveal"]) ok(oathState(B[k]).black === 1, `${k} lands inside the black window`);

// state at each beat boundary: finite numbers, in range
const num = (v, p, bad) => { if (typeof v === "number") { if (!Number.isFinite(v)) bad.push(p); } else if (v && typeof v === "object") for (const k of Object.keys(v)) num(v[k], `${p}.${k}`, bad); };
for (const e of OATH_BEATS) for (const t of [e.a, (e.a + e.b) / 2, e.b]) {
  const s = oathState(t), bad = []; num(s, "s", bad);
  ok(!bad.length, `state at ${t} is finite (${bad.join(",")})`);
  ok(s.hud >= 0 && s.hud <= 1 && s.lid >= 0 && s.lid <= 1 && s.pulse >= 0 && s.pulse <= 1 && s.swell >= 0 && s.swell <= 1, `ranges at ${t}`);
  ok(near(s.lid + s.eyes, 1), `lid + eyes = 1 at ${t}`);
}
ok(oathState(-5).t === 0 && oathState(99).t === OATH_END && oathState(99).done, "t is clamped");
ok(oathBeatAt(0).id === "ui" && oathBeatAt(10.4).id === "black" && oathBeatAt(OATH_END).id === "back", "beat lookup");

// HUD: 1 at both ends, 0 mid-show
ok(oathState(0).hud === 1 && oathState(OATH_END).hud === 1, "HUD is 1 at 0 and at the end");
for (const t of [1, 5, 10, 12, 20, 28, 29.5]) ok(oathState(t).hud === 0, `HUD is 0 at ${t}`);
{ let prev = 1, mono = true; for (let t = 0; t <= 0.5; t += 0.05) { const h = oathState(t).hud; if (h > prev + 1e-9) mono = false; prev = h; } ok(mono, "HUD goes out monotonically"); }

// black + eyelids
for (let t = 10.4; t < 15.4; t += 0.1) { const s = oathState(t); ok(s.black === 1 && s.eyes === 0, `black and closed at ${t.toFixed(1)}`); }
ok(oathState(10.39).black === 0 && oathState(15.4).black === 0, "black window edges");
ok(oathState(5).eyes === 1 && oathState(8.0).eyes === 1, "eyes open before the dizziness");
ok(oathState(10.4).lid === 1, "lids shut at the black");
ok(oathState(17.9).eyes === 1 && oathState(25).eyes === 1, "eyes open again after 17.4");
ok(oathState(5).bodies === 0 && oathState(12).bodies === 1 && oathState(OATH_END).bodies === 0, "soul bodies: none, in the black, gone at the end");
ok(oathState(16).chains > 0 && oathState(5).chains === 0, "chains from the eyes");

// hits in order, 7.0 / 7.15 / 7.24 / 7.33
ok(OATH_HITS.join(",") === "7,7.15,7.24,7.33", `hit times ${OATH_HITS.join(",")}`);
ok(OATH_HITS.every((h, i) => !i || h > OATH_HITS[i - 1]), "hits in order");
{
  let last = -1;
  for (let i = 0; i < 4; i++) { const h = OATH_HITS[i]; ok(oathState(h - 0.001).orb[i].phase === "flight", `orb ${i} in flight just before its hit`); ok(oathState(h).orb[i].phase === "hit", `orb ${i} hits at ${h}`); ok(h > last, "order"); last = h; }
  ok(oathState(7.0).hitFlash === 0 && oathState(7.16).hitFlash === 1, "hit frame index");
  ok(oathState(7.0).hitAge[1] < 0 && oathState(7.2).hitAge[0] > 0, "hit ages");
}

// dizziness, speed, pulse, crystal
ok(oathState(7.7).dizzy === 0 && oathState(9).dizzy > 0 && oathState(11).dizzy === 0, "dizzy only in 7.8-10.4");
ok(oathState(5.0).speed.on === false && oathState(6).speed.on === true && oathState(7.9).speed.on === false, "speed field window");
ok(oathState(19).pulse === 0 && oathState(OATH_T.arrive1).pulse === 1, "pulse leaves the chest and arrives at the core");
{ let prev = 0, mono = true; for (let t = 19; t <= 29; t += 0.05) { const p = oathState(t).pulse; if (p < prev - 1e-9) mono = false; prev = p; } ok(mono, "pulse never goes back"); }
ok(oathState(26).crystal === 0 && oathState(27.5).crystal === 1, "crystal pan 26.0-27.5");
ok(oathState(27.9).swell === 0 && oathState(29.1).swell === 1, "swell 27.9-29.1");
ok(oathState(3.4).shake > 0.9 && oathState(2).shake === 0, "roar shake");

// dizzy blur starts at orb hit 1 (7.0), full from the first frame; sway/ghost/dark stay on 7.8
{ const T = { blurFrom: OATH_T.blurFrom, dizzy: OATH_T.dizzy, split: OATH_T.colorSplitFrom, eyes: [OATH_T.lidsOpen[0][0], OATH_T.leanDecay[1]] };
  const p = (t) => dizzyParams(t, oathState(t), 1920, 1080, T);
  ok(p(6.99) === null && p(OATH_HITS[0]) && p(OATH_HITS[0]).blur >= 3, "blur on at hit 1, clearly visible, no delay");
  ok(p(7.79).blur - p(7.0).blur < 0.5 && p(7.5).dark === 0 && p(7.5).taps[1][0] === p(7.5).taps[0][0], "7.0-7.8: blur only, no per-hit steps (no sway/ghost/dark)");
  ok(p(7.81).blur >= p(7.79).blur && p(9).blur > p(8).blur, "blur grows smoothly, ends at 5.6"); }

console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
