// Sealing Crystal — Node checks for the heartbeat pulse (crystal-heartbeat.js; no Foundry, no PIXI).
//   node scripts/sealing-crystal/crystal-heartbeat.test.mjs
import { readFileSync } from "node:fs";
import { HEARTBEAT, heartbeatStateOf, heartbeatRound, bpmFor, ghostAt, ghostLife, makeBeatClock, makeRateTracker, OATH_BEAT, oathBeatGhosts } from "./crystal-heartbeat.js";

let pass = 0, fail = 0;
const ok = (c, msg, extra) => { if (c) pass++; else { fail++; console.log("FAIL", msg, extra ?? ""); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// 1. the state reader: the AE's bossCycleState fields the pulse uses
const aeActor = (s) => ({ effects: { contents: [{ flags: {} }, { flags: { "fabula-ultima-companion": { bossCycleState: s } } }] } });
ok(heartbeatStateOf(null) === null && heartbeatStateOf({ effects: { contents: [] } }) === null, "no actor / no state AE -> null");
const s1 = heartbeatStateOf(aeActor({ phase: "exposed", permanent: true, ascArmedRound: "7" }));
ok(s1.phase === "exposed" && s1.permanent === true && s1.ascended === false && s1.ascArmedRound === 7, "state read (ascArmedRound numeric)", s1);
ok(heartbeatStateOf(aeActor({ phase: "exposed", permanent: true, ascArmedRound: "" })).ascArmedRound === null, "blank ascArmedRound -> null");

// 2. the round: only the Ascension rounds (Oath fired, core down / exposed, not ascended)
const P = (o = {}) => ({ phase: "exposed", permanent: true, ascended: false, ascArmedRound: null, ...o });
ok(heartbeatRound(null, 4) === 0, "no state -> off");
ok(heartbeatRound(P({ permanent: false }), 4) === 0, "before the Oath (not permanent) -> off");
ok(heartbeatRound(P({ phase: "active" }), 4) === 0 && heartbeatRound(P({ phase: "falling" }), 4) === 0, "dragon phase / falling -> off");
ok(heartbeatRound(P({ ascended: true }), 6) === 0, "ascended -> off");
ok(heartbeatRound(P(), 4) === 1 && heartbeatRound(P({ phase: "down" }), 4) === 1, "ZP 4 -> round 1");
ok(heartbeatRound(P(), 3) === 1 && heartbeatRound(P(), null) === 1, "ZP below 4 / unknown -> round 1");
ok(heartbeatRound(P(), 5) === 2, "ZP 5 -> round 2");
ok(heartbeatRound(P(), 6) === 3 && heartbeatRound(P({ ascArmedRound: 9 }), 6) === 3, "ZP 6 / armed -> round 3");
ok(heartbeatRound(P({ ascArmedRound: 9 }), null) === 3, "armed with no boss found -> round 3");

// 3. the rates: 36 / 60 / 84 -> 100 over 90 s, then held
ok(bpmFor(0) === 0 && bpmFor(1) === 36 && bpmFor(2) === 60 && bpmFor(3, 0) === 84, "36 / 60 / 84 bpm");
ok(near(bpmFor(3, 45), 92) && bpmFor(3, 90) === 100 && bpmFor(3, 600) === 100 && bpmFor(3, -5) === 84, "round 3 ramps 84 -> 100 over 90 s, then holds");

// 4. the rate tracker: driven by the data (ZP / ascArmedRound), the ramp clock from when armed is first seen
{
  const t = makeRateTracker();
  ok(t.step(P(), 4, 0).bpm === 36 && t.step(P(), 5, 10).bpm === 60, "ZP 4 -> 5 steps 36 -> 60");
  ok(t.step(P(), 6, 20).bpm === 84, "ZP 6 not armed yet -> 84 (no ramp)");
  ok(t.step(P(), 6, 50).bpm === 84, "...still 84 while not armed");
  ok(t.step(P({ ascArmedRound: 3 }), 6, 60).bpm === 84, "armed first seen at 60 s -> ramp starts at 84");
  ok(near(t.step(P({ ascArmedRound: 3 }), 6, 105).bpm, 92), "45 s after armed -> 92");
  ok(t.step(P({ ascArmedRound: 3 }), 6, 160).bpm === 100, "90+ s after armed -> 100");
  ok(t.step(P({ ascArmedRound: 4 }), 6, 161).bpm === 84, "re-armed at a new round -> the ramp restarts");
  ok(t.step(P(), 5, 170).bpm === 60 && t.step(P({ ascArmedRound: 5 }), 6, 171).bpm === 84, "disarmed then armed again -> restarts");
  ok(t.step(P({ ascended: true, ascArmedRound: 5 }), 6, 172).round === 0, "ascended -> off");
}

// 5. the ghost curve: alpha .3 with an 80 ms fade-in, cubic fade; scale 1 -> 1.6 (cubic ease-out); life .9 (<= 1.6 periods)
ok(ghostLife(60 / 36) === 0.9 && ghostLife(0.5) === 0.8 && ghostLife(60 / 100) === 0.9, "life 0.9 s capped at 1.6 periods");
ok(ghostAt(-0.01, 1) === null && ghostAt(0.9, 1) === null && ghostAt(5, 1) === null, "dead outside [0, life)");
const g0 = ghostAt(0, 1), g40 = ghostAt(0.04, 1), g80 = ghostAt(0.08, 1);
ok(g0.alpha === 0 && near(g0.scale, 1), "born invisible at scale 1");
ok(near(g40.alpha, 0.3 * 0.5 * (1 - 0.04 / 0.9) ** 3), "half way through the fade-in", g40);
ok(near(g80.alpha, 0.3 * (1 - 0.08 / 0.9) ** 3) && g80.alpha > g40.alpha, "the peak just after 80 ms", g80);
let prevA = 1, prevS = 0, mono = true;
for (let a = 0.08; a < 0.9; a += 0.02) { const g = ghostAt(a, 1); if (!(g.alpha <= prevA && g.scale >= prevS)) mono = false; prevA = g.alpha; prevS = g.scale; }
ok(mono && prevS < HEARTBEAT.S1 && prevS > 1.59, "fades and grows monotonically toward 1.6");
ok(HEARTBEAT.A0 === 0.3 && HEARTBEAT.S1 === 1.6 && HEARTBEAT.FADE_IN_S === 0.08, "the approved values (rev 5c/5d)");

// 6. the beat clock: one beat per period; a rate change takes effect at the NEXT beat (no phase jump, no doubled beat)
function run(clock, from, to, bpmAt, dt = 1 / 60) {
  const beats = [];
  for (let t = from; t < to; t += dt) if (clock.step(t, bpmAt(t)).beat) beats.push(t);
  return beats;
}
{
  const c = makeBeatClock(), b = run(c, 0, 20, () => 60);
  ok(near(b[0], 0.4, 1 / 60 + 1e-9), "first beat ~0.4 s after the start", b[0]);
  ok(b.length === 20 && b.slice(1).every((t, i) => near(t - b[i], 1, 1 / 60 + 1e-9)), "60 bpm -> one beat a second", b.length);
}
{
  const c = makeBeatClock(), b = run(c, 0, 30, () => 36);
  ok(b.slice(1).every((t, i) => near(t - b[i], 60 / 36, 1 / 60 + 1e-9)), "36 bpm -> 1.667 s apart");
}
{
  // ZP 4 -> 5 at t = 2.0 (mid-interval: beats at 0.4, 2.0667 at 36 bpm): the running interval finishes at the old rate
  const c = makeBeatClock(), b = run(c, 0, 8, (t) => (t < 2.0 ? 36 : 60));
  const gaps = b.slice(1).map((t, i) => t - b[i]);
  ok(near(gaps[0], 60 / 36, 1 / 60 + 1e-9), "the interval running when the rate steps keeps the old period", gaps);
  ok(gaps.slice(1).every((g) => near(g, 1, 1 / 60 + 1e-9)), "from the next beat on: the new rate", gaps);
  ok(gaps.every((g) => g > 0.5), "no doubled beat");
}
{
  // a step mid-interval that would land "now" under a phase accumulator: 36 -> 100 at 1.5 s must not fire at once
  const c = makeBeatClock(), b = run(c, 0, 4, (t) => (t < 1.5 ? 36 : 100));
  ok(!b.some((t) => t > 1.49 && t < 2.0), "no beat forced by the step itself", b);
}
{
  const c = makeBeatClock();
  run(c, 0, 3, () => 60);
  const r = c.step(13, 60);   // a 10 s gap (hidden tab)
  const b = run(c, 13 + 1 / 60, 16, () => 60);
  ok(r.beat === true && b.length <= 3 && b.every((t) => t > 13.4), "a long gap gives one beat, not a burst", b);
  c.step(20, 0);
  ok(c.step(20.1, 60).age === null && run(c, 20.2, 21, () => 60).length === 1, "bpm 0 resets: the next start beats after ~0.4 s again");
}
{
  // round 3's ramp: intervals shrink from 0.714 to 0.6 and hold
  const t = makeRateTracker(), c = makeBeatClock();
  const b = run(c, 0, 120, (s) => t.step(P({ ascArmedRound: 3 }), 6, s).bpm);
  const g = b.slice(1).map((x, i) => x - b[i]);
  ok(near(g[0], 60 / 84, 1 / 60 + 1e-9) && near(g[g.length - 1], 0.6, 1 / 60 + 1e-9), "round 3: 84 bpm at its start, 100 after the ramp", [g[0], g[g.length - 1]]);
}

// 7. the runtime wiring (source checks: the runtime needs PIXI + Foundry)
const rt = readFileSync(new URL("./crystal-runtime.js", import.meta.url), "utf8");
ok(/from "\.\/crystal-heartbeat\.js"/.test(rt), "the runtime uses the pure module");
ok(/this\.#pulse\(now\);\s*this\.#showBeat\(show\);\s*if \(!vis \|\| !this\.ready/.test(rt), "the pulse is stepped every frame, before the paint gate (it hides its ghost when off)");
ok(/!this\.showFn && !this\.dying && this\.deathT == null && !_frozen && this\.root\.visible && !otherShowPlaying\(\)/.test(rt), "no beat during a show hold, a death, a fall show, or when not drawn");
ok(/this\.dropGhost\(\);[^\n]*\n\s*try \{ this\.root\.parent\?\.removeChild\(this\.root\); this\.root\.destroy/.test(rt), "the ghost is dropped before the crystal's root (shared base textures)");
ok(/baseTexture: false/.test(rt) && /src\.texture\.baseTexture/.test(rt), "the ghost shares the live base textures, never destroys them");
ok(!/heartbeat[^\n]*(playSfx|AudioHelper|playBed)/i.test(rt), "silent: no heartbeat sound");
const co = readFileSync(new URL("../shared/client-options.js", import.meta.url), "utf8");
ok(/key: "crystalHeartbeat",\s*\n\s*label: "Crystal heartbeat pulse"/.test(co) && /OPTION_GROUPS[\s\S]*crystalHeartbeat[\s\S]*HIDDEN_OPTIONS/.test(co), "the per-player option is listed (not hidden), default on");
ok(/key === "crystalHeartbeat"\) applyHeartbeatOption\(\)/.test(rt), "the option is followed live");


// the Oath's one strong beat (rev 4e): 3 ghosts at 0 / 0.18 / 0.36 s, alpha 0.3, 1.0 -> 2.2 over 1.3 s, fading out
{
  ok(oathBeatGhosts(-0.01).every((g) => g === null), "oath beat: nothing before it");
  const g0 = oathBeatGhosts(0);
  ok(g0.length === 3 && near(g0[0].alpha, 0.3) && near(g0[0].scale, 1) && g0[1] === null && g0[2] === null, "oath beat: ghost 1 starts at 0 (alpha .3, scale 1); 2 and 3 not yet", g0);
  const g2 = oathBeatGhosts(0.36);
  ok(g2.every(Boolean) && near(g2[2].alpha, 0.3) && near(g2[1].alpha, 0.3 * (1 - 0.18 / 1.3)), "oath beat: ghosts 2 / 3 start at .18 / .36", g2);
  const end = oathBeatGhosts(1.3 - 1e-6)[0];
  ok(end && end.alpha < 1e-5 && near(end.scale, 2.2, 1e-4), "oath beat: 2.2x and faded out at 1.3 s", end);
  ok(oathBeatGhosts(1.3)[0] === null && oathBeatGhosts(1.661)[2] === null && oathBeatGhosts(1.65)[2] !== null, "oath beat: each gone after its 1.3 s");
  ok(OATH_BEAT.AFTER_S === 0.5 && /assets\/sounds\/heartbeat-strong\.wav$/.test(OATH_BEAT.SOUND), "oath beat: 0.5 s after the last soul, the strong heartbeat sound");
  ok(/#showBeat\(show\)/.test(rt) && /fud-crystal-show-beat/.test(rt) && /root\.destroy\(\{ children: true, texture: true, baseTexture: false \}\)/.test(rt), "oath beat: drawn by the host from the hold, sharing (never destroying) the live base textures");
}

{
  // the Oath show: the beat 0.5 s after the 4th soul's entry, the crystal never grows (no swell, no per-arrival kick)
  const sh = readFileSync(new URL("./nidhogg-oath-show.js", import.meta.url), "utf8");
  const cs = sh.slice(sh.indexOf("  #crystalState() {"), sh.indexOf("  /** Seconds since the show began. */"));
  ok(/flameK: 1, flameSee: 0\.4, scale: 1/.test(cs) && !/swell|kick/.test(cs.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")) && /ghosts: oathBeatGhosts\(D - OATH_HEARTBEAT_AT\)/.test(cs), "oath show: no swell, the beat's ghosts in the hold");
  ok(/OATH_HEARTBEAT_AT = \+\(OATH_T\.arrive1 \+ Math\.max\(\.\.\.PULSE_DELAY\) \+ OATH_BEAT\.AFTER_S\)/.test(sh), "oath show: the beat after the LAST soul's entry");
}

console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
