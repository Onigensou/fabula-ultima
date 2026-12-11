// node scripts/battle-director/sim/bridge-brain.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { bridgeChoice } from "./bridge-brain.js";

test("Front, crash before my next turn: cross Behind", () => {
  assert.equal(bridgeChoice({ side: "right", front: "right", points: 12, x: 20 }), "cross");
});
test("Front, crash a round+ away: stay and hit", () => {
  assert.equal(bridgeChoice({ side: "right", front: "right", points: 10, x: 20 }), null);
});
test("Behind, crash a round+ away: cross to the Front", () => {
  assert.equal(bridgeChoice({ side: "left", front: "right", points: 0, x: 15 }), "cross");
});
test("Behind, crash before my next turn: stay Behind", () => {
  assert.equal(bridgeChoice({ side: "left", front: "right", points: 8, x: 15 }), null);
});
test("no side / no bar", () => {
  assert.equal(bridgeChoice({ side: "", front: "right" }), null);
  assert.equal(bridgeChoice({ side: "left", front: "right", x: 0 }), "cross");
});
test("faster bar shortens the warning", () => {
  assert.equal(bridgeChoice({ side: "right", front: "right", points: 0, x: 15, perRound: 20 }), "cross");
});
