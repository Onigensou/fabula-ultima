import test from "node:test";
import assert from "node:assert/strict";
import { createBurstGuard } from "./sfx-burst-guard.js";

const clock = () => { let t = 0; const now = () => t; now.add = (ms) => { t += ms; }; return now; };

test("never blocks outside the refocus window (normal play keeps stacked impact cues)", () => {
  const now = clock(); const g = createBurstGuard({ now });
  now.add(5000);
  for (let i = 0; i < 8; i++) assert.equal(g.allow(), true);
});

test("right after refocus: 5 cues in the same frame -> only 2 start", () => {
  const now = clock(); const g = createBurstGuard({ now });
  now.add(5000); g.onShown();
  const got = [0, 1, 2, 3, 4].map(() => g.allow());
  assert.deepEqual(got, [true, true, false, false, false]);
});

test("cues spaced past frameMs still play during the window", () => {
  const now = clock(); const g = createBurstGuard({ now });
  g.onShown();
  for (let i = 0; i < 6; i++) { assert.equal(g.allow(), true); now.add(60); }
});

test("window closes after windowMs", () => {
  const now = clock(); const g = createBurstGuard({ now });
  g.onShown(); g.allow(); g.allow();
  assert.equal(g.allow(), false);
  now.add(1001);
  assert.equal(g.allow(), true); assert.equal(g.allow(), true); assert.equal(g.allow(), true);
});
