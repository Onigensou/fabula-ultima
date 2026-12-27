// node scripts/map-system/walk-facing-rules.test.mjs
// Walking tokens: which way a single sprite faces, which event walks turn a token and are heard,
// and the shared footstep beat of cutscene walkers.
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import vm from "node:vm";
vm.runInThisContext(readFileSync(fileURLToPath(new URL("./walk-facing-rules.js", import.meta.url)), "utf8"));
const R = globalThis.__ONI_WALK_FACING_RULES__;
const M = "fabula-ultima-companion";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };

// --- sideAfterMove: left faces left, right faces right, vertical keeps the side it had
ok(R.sideAfterMove(10, 0, "left") === "right", "moving right faces right");
ok(R.sideAfterMove(-10, 0, "right") === "left", "moving left faces left");
ok(R.sideAfterMove(10, 8, "left") === "right", "down-right faces right");
ok(R.sideAfterMove(-10, -8, "right") === "left", "up-left faces left");
ok(R.sideAfterMove(0, 10, "right") === "right" && R.sideAfterMove(0, -10, "left") === "left", "straight down / up keep the last side");
ok(R.sideAfterMove(2, 30, "left") === "left", "nearly vertical (inside the down slice) keeps the side");
ok(R.sideAfterMove(0, 0, "right") === "right", "no move keeps the side");
ok(R.sideAfterMove(0, 10, null) === null, "vertical with no side yet: none");

// --- meshSign: art drawn facing left is mirrored to face right, and the other way round
ok(R.meshSign("left", "left") === 1 && R.meshSign("right", "left") === -1, "left-drawn art: mirrored only to face right");
ok(R.meshSign("right", "right") === 1 && R.meshSign("left", "right") === -1, "right-drawn art (Cherry, Guy, Farin): mirrored only to face left");
ok(R.meshSign("right", "left", true) === 1, "straight-on art (down / up views) shows as drawn");

// --- isEventWalk: only an animated event move with a new position
ok(R.isEventWalk({ x: 10 }, { oniEventMove: true, animate: true }) === true, "Move Token step");
ok(R.isEventWalk({ y: 10 }, { oniEventMove: true }) === true, "y only, animate unset (Foundry default) still a walk");
ok(R.isEventWalk({ x: 10 }, { oniEventMove: true, animate: false }) === false, "placed without animation (turn-art swap, Set Token Position)");
ok(R.isEventWalk({ x: 10 }, { oniEventMove: true, teleport: true }) === false, "teleport");
ok(R.isEventWalk({ x: 10 }, { animate: true }) === false, "a player's own drag / keyboard walk is not an event walk");
ok(R.isEventWalk({ alpha: 0 }, { oniEventMove: true }) === false, "no position change");
ok(R.isEventWalk(null, { oniEventMove: true }) === false && R.isEventWalk({ x: 1 }, null) === false, "missing args");

// --- turnsOnEventWalk
const coach = { [M]: { turnArt: { up: { src: "coach-n.webp" } } } };
ok(R.turnsOnEventWalk({}) === true && R.turnsOnEventWalk(undefined) === true, "a plain NPC token turns");
ok(R.turnsOnEventWalk(coach) === false, "a coach with turn pictures keeps Move Token's own art swap");
ok(R.turnsOnEventWalk({ [M]: { facingLocked: true } }) === false, "token marked Never turns (the tentacle)");
ok(R.turnsOnEventWalk({}, { [M]: { facingLocked: true } }) === false, "character marked Never turns");
ok(R.turnsOnEventWalk({ [M]: { facingLocked: false } }, { [M]: { facingLocked: true } }) === true, "the token's own unlock wins over the character's");
ok(R.turnsOnEventWalk({ [M]: { pose: { pose: "sit" } } }) === false, "a seated copy holds its pose");

// --- stepsOnEventWalk
ok(R.stepsOnEventWalk({}) === true, "an NPC's walk is heard");
ok(R.stepsOnEventWalk(coach) === false, "a coach makes no footsteps");
ok(R.stepsOnEventWalk({ [M]: { footstepMuted: true } }) === false, "token marked No footsteps");
ok(R.stepsOnEventWalk({}, { [M]: { footstepMuted: true } }) === false, "character marked No footsteps");
ok(R.stepsOnEventWalk({ [M]: { facingLocked: true } }) === true, "Never turns does not silence");

// --- pickSharedStep: one beat for all cutscene walkers, nearest first
const c = [{ id: "far", dist: 900 }, { id: "near", dist: 50 }, { id: "mid", dist: 300 }];
ok(R.pickSharedStep(c, 1000, 0, 150) === "near", "the walker nearest the middle of the screen is heard");
ok(R.pickSharedStep(c, 1100, 1000, 150) === null, "a second step inside 150 ms is dropped (no machine-gun)");
ok(R.pickSharedStep(c, 1150, 1000, 150) === "near", "the beat opens again after 150 ms");
ok(R.pickSharedStep([], 5000, 0, 150) === null, "no walker stepped");
ok(R.pickSharedStep([{ id: "a", dist: 0 }], 0, undefined, 150) === "a", "first ever step");

// four walkers each striding every ~300 ms, offset: the shared beat never goes under 150 ms
{
  let last, heard = [], t;
  for (t = 0; t < 3000; t += 16) {
    const stepped = [0, 70, 140, 210].filter(o => ((t - o) % 304) < 16 && t >= o).map((o, i) => ({ id: "w" + i, dist: i * 10 }));
    const h = R.pickSharedStep(stepped, t, last, 150);
    if (h) { heard.push(t); last = t; }
  }
  const gaps = heard.slice(1).map((v, i) => v - heard[i]);
  ok(heard.length > 8 && Math.min(...gaps) >= 150, `4 walkers: ${heard.length} steps heard, min gap ${Math.min(...gaps)} ms`);
}

// --- distanceGain: same near / far fade as camp others
ok(R.distanceGain(1, 2, 10, 0.3) === 1, "near: full");
ok(Math.abs(R.distanceGain(6, 2, 10, 0.3) - 0.65) < 1e-9, "halfway: between");
ok(Math.abs(R.distanceGain(40, 2, 10, 0.3) - 0.3) < 1e-9, "far: floor");

// --- SECTORS shared with sprite-facing-runtime: 8 slices, sides mirror
ok(R.SECTORS.length === 8 && R.SECTORS[0].side === "right" && R.SECTORS[4].side === "left", "sector table");
ok(R.SECTORS[2].side === null && R.SECTORS[6].side === null, "down / up slices keep the side");

console.log(fail ? `${pass} passed, ${fail} failed` : `all ${pass} passed`);
process.exit(fail ? 1 : 0);
