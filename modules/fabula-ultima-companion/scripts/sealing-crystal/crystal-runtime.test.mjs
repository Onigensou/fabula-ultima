import test from "node:test";
import assert from "node:assert/strict";
import { makeFreshGate, gateHidden, gateVisible, gateFrame, gateOpen, FRESH_CAP_FRAMES } from "./crystal-fresh-gate.js";

test("never hidden: shows at once", () => {
  const g = makeFreshGate();
  gateVisible(g, 5, 0); assert.equal(gateOpen(g, 0), true);
});
test("hidden before any paint: no wait", () => {
  const g = makeFreshGate(); gateHidden(g, false); gateVisible(g, 0, 0); assert.equal(gateOpen(g, 0), true);
});
test("hidden then visible stays hidden until a new-seq frame", () => {
  const g = makeFreshGate(); gateFrame(g, 3); gateHidden(g, true);
  gateVisible(g, 3, 1000); assert.equal(gateOpen(g, 1000), false);
  gateVisible(g, 3, 1016); assert.equal(gateOpen(g, 1016), false);
  gateFrame(g, 3);                       // the stale in-flight one
  assert.equal(gateOpen(g, 1020), false);
  gateFrame(g, 4); gateVisible(g, 4, 1033); assert.equal(gateOpen(g, 1033), true);
});
test("cap by frames releases", () => {
  const g = makeFreshGate(); gateHidden(g, true); gateVisible(g, 0, 0);
  let n = 0; while (!gateOpen(g, n)) n++;
  assert.equal(n, FRESH_CAP_FRAMES);
});
test("cap by time releases", () => {
  const g = makeFreshGate(); gateHidden(g, true); gateVisible(g, 0, 0);
  assert.equal(gateOpen(g, 10), false); assert.equal(gateOpen(g, 100), true);
});
test("second hidden spell re-arms", () => {
  const g = makeFreshGate(); gateHidden(g, true); gateVisible(g, 0, 0); gateFrame(g, 1); assert.equal(gateOpen(g, 1), true);
  gateHidden(g, true); gateVisible(g, 1, 500); assert.equal(gateOpen(g, 500), false);
});
