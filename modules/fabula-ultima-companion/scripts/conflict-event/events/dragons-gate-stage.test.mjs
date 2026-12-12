// ============================================================================
// Dragon's Gate stage dressing — pure helpers (mockup r23 numbers).
//
//     node scripts/conflict-event/events/dragons-gate-stage.test.mjs
//
// Bare Node: the stage file imports the 3D camera only inside Foundry.
// ============================================================================

import { pickGateMove, GRAB_CHANCE, MOVE_MARKS, shouldTurn, isTurnCycle, BREATH_MP } from "./dragons-gate.js";
import { looksAt, moteAt, crashRound, cssGrade, STAGE } from "./dragons-gate-stage.js";

let fails = 0;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
function check(name, ok, info = "") {
  if (ok) console.log("  ok  " + name);
  else { fails++; console.log("FAIL  " + name + (info ? "  " + info : "")); }
}

// Looks: face from the Front, back from Behind, nothing shown edge-on mid-turn.
check("looks: face right, see right = face", JSON.stringify(looksAt(38, "right")) === JSON.stringify({ face: 1, back: 0 }));
check("looks: face right, see left = back", JSON.stringify(looksAt(38, "left")) === JSON.stringify({ face: 0, back: 1 }));
check("looks: face left, see left = face", looksAt(218, "left").face === 1);
check("looks: mid-turn both edge-on", looksAt(128, "right").face === 0 && looksAt(128, "right").back === 0);
check("looks: a quarter in, back squeezing out", near(looksAt(83, "right").back, 0) && near(looksAt(173, "right").back, 0.5));

// Motes: start out on the Front floor, end in the breach.
const m0 = moteAt(0, 0, 1), m1 = moteAt(0, 0.9999, 1);
check("motes: start 620 px out on the Front side", near(m0.x, STAGE.breach.x + 620) && near(m0.y, STAGE.breach.y - 110));
check("motes: end at the breach", near(m1.x, STAGE.breach.x, 0.2) && near(m1.y, STAGE.breach.y, 0.1));
check("motes: Front left mirrors", near(moteAt(5, 0.3, -1).x - STAGE.breach.x, -(moteAt(5, 0.3, 1).x - STAGE.breach.x)));
check("motes: fade in and out", near(moteAt(2, 0, 1).alpha, 0) && near(moteAt(2, 0.5, 1).alpha, 1));

// Gate Crash round: the bar's last third (30 points fill 10 a round; the round it reaches 20 is the one it goes off).
check("crash: 0 / 10 points = calm", !crashRound({ x: 30, points: 0 }) && !crashRound({ x: 30, points: 10 }));
check("crash: 20 points = this round", crashRound({ x: 30, points: 20 }));
check("crash: 19.6 (time share rounding) still counts", crashRound({ x: 30, points: 19.6 }));
check("crash: firing = over", !crashRound({ x: 30, points: 30, firing: true }));
check("crash: no bar = calm", !crashRound(null));

// Colour grade: identity, grey, brightness.
const id = cssGrade();
check("grade: identity", [0, 6, 12].every((i) => near(id[i], 1, 1e-3)) && [1, 2, 5, 7, 10, 11].every((i) => near(id[i], 0, 1e-3)) && id[18] === 1);
const grey = cssGrade({ sat: 0 });
check("grade: saturate(0) = luminance rows", near(grey[0], 0.213) && near(grey[1], 0.715) && near(grey[2], 0.072) && near(grey[10], 0.213));
const b = cssGrade({ bright: 0.5 });
check("grade: brightness scales", near(b[0], 0.5, 1e-3) && near(b[6], 0.5, 1e-3));
const h = cssGrade({ hue: 360 });
check("grade: hue 360 = identity", near(h[0], 1, 1e-3) && near(h[1], 0, 1e-3));

// Camera to the action (dragons-gate-view.js): where most targets stand, else the user's side.
const { sideOfAction } = await import("./dragons-gate-view.js");
check("action: one target on the left", sideOfAction(["left"], "both") === "left");
check("action: most targets win", sideOfAction(["right", "left", "right"], "left") === "right");
check("action: a tie goes to the user's side", sideOfAction(["right", "left"], "left") === "left");
check("action: the Gate (both) as target is ignored", sideOfAction([null, "right"], null) === "right");
check("action: no targets = the user's side", sideOfAction([], "left") === "left");
check("action: nothing to go on = stay", sideOfAction([null], null) === null);

// Iron Grasp: the face turn, one hold at a time (review round 4).
check("grab: face turn, nobody held, low roll", pickGateMove({ turnNo: 1, frontCount: 3, backCount: 2, grabRoll: 0 }) === "grab");
check("grab: high roll keeps breath / fang", pickGateMove({ turnNo: 1, frontCount: 3, backCount: 2, grabRoll: GRAB_CHANCE }) === "breath"
  && pickGateMove({ turnNo: 1, frontCount: 1, backCount: 2, grabRoll: 0.99 }) === "fang");
check("grab: never while holding", pickGateMove({ turnNo: 1, frontCount: 3, backCount: 2, holding: true, grabRoll: 0 }) === "breath");
check("nobody in Front: face spits at Behind", pickGateMove({ turnNo: 1, frontCount: 0, backCount: 2, grabRoll: 0 }) === "spit");
check("nobody Behind: tail spits at Front", pickGateMove({ turnNo: 2, frontCount: 3, backCount: 0, roll: 0.9 }) === "spit");
check("nobody anywhere = Settle", pickGateMove({ turnNo: 1, frontCount: 0, backCount: 0 }) === "idle"
  && pickGateMove({ turnNo: 2, frontCount: 0, backCount: 0 }) === "idle");
check("Breath needs 30 MP", BREATH_MP === 30
  && pickGateMove({ turnNo: 1, frontCount: 3, backCount: 1, grabRoll: 0.99, mp: 30 }) === "breath"
  && pickGateMove({ turnNo: 1, frontCount: 3, backCount: 1, grabRoll: 0.99, mp: 29 }) === "fang");
check("low MP never blocks Grasp or Turn", pickGateMove({ turnNo: 1, frontCount: 3, backCount: 1, grabRoll: 0, mp: 0 }) === "grab"
  && pickGateMove({ turnNo: 1, frontCount: 3, backCount: 1, turn: true, mp: 0 }) === "turn");
check("grab: never on the tail turn", ["lash", "spit"].includes(pickGateMove({ turnNo: 2, frontCount: 3, backCount: 2, grabRoll: 0 })));
check("grab: has a marker", MOVE_MARKS.grab === "Gate Move: Iron Grasp");

// Turn rhythm (user 12-11): No Turn / Turn / No Turn / Turn by Gate Crash cycle, charging or not, >= 0.75 round of warning.
check("turn: cycle 0 (before the first crash) never", !shouldTurn({ fires: 0, faceNo: 3, points: 2, x: 20 }));
check("turn: cycle 2 never, cycle 1 and 3 may", !shouldTurn({ fires: 2, faceNo: 2, points: 2, x: 20 })
  && shouldTurn({ fires: 1, faceNo: 2, points: 5, x: 20 }) && shouldTurn({ fires: 3, faceNo: 2, points: 5, x: 20 }));
check("turn: once per cycle", !shouldTurn({ fires: 1, faceNo: 2, turnedCycle: 1, points: 5, x: 20 }));
check("turn: x 20, first face with 18 left waits", !shouldTurn({ fires: 1, faceNo: 1, points: 2, x: 20 }));
check("turn: x 15, first face with 13 left waits (8 left at the next face)", !shouldTurn({ fires: 1, faceNo: 1, points: 2, x: 15 }));
check("turn: x 15, first face with 12 left turns now", shouldTurn({ fires: 1, faceNo: 1, points: 3, x: 15 }));
check("turn: under 0.75 round left = too late, skips", !shouldTurn({ fires: 1, faceNo: 2, points: 13, x: 20 }));
check("turn: exactly 0.75 round left still turns", shouldTurn({ fires: 1, faceNo: 2, points: 12.5, x: 20 }));
check("turn: picked move is turn; empty Front without the rhythm = Settle",
  pickGateMove({ turnNo: 1, frontCount: 2, backCount: 2, turn: true }) === "turn"
  && pickGateMove({ turnNo: 1, frontCount: 0, backCount: 2, turn: false }) === "spit");
check("turn: pattern over cycles 0-5", [0, 1, 2, 3, 4, 5].map((c) => isTurnCycle(c)).join() === "false,true,false,true,false,true");

// Hurt flinch (in-mesh, user 12-11): shakes, squashes and flashes red, then ends.
{
  const { hurtAt, HURT } = await import("./dragons-gate-stage.js");
  check("hurt: before the hit = none", hurtAt(-1) === null);
  check("hurt: over after its time", hurtAt(HURT.normal.ms) === null && !!hurtAt(HURT.normal.ms - 1));
  check("hurt: strong lasts longer", !!hurtAt(300, true) && hurtAt(300) === null);
  const mid = hurtAt(HURT.normal.ms * 0.25);
  check("hurt: red + squash at its peak", mid.red > 0.4 && mid.kx < 1 && mid.ky > 1);
  check("hurt: shake dies out", Math.abs(hurtAt(HURT.normal.ms * 0.999).dx) < 0.1);
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
