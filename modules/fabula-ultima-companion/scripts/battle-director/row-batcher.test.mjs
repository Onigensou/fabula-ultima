import test from "node:test";
import assert from "node:assert/strict";
import { createRowBatcher } from "./row-batcher.js";

function rig(budgetMs = 6, costPerRow = 2) {
  let t = 0; const frames = []; const painted = [];
  const b = createRowBatcher({ paint: (id) => { painted.push(id); t += costPerRow; }, raf: (fn) => frames.push(fn), now: () => t, budgetMs });
  const runFrame = () => { const f = frames.shift(); f?.(); };
  return { b, painted, frames, runFrame };
}

test("sync first slice stops at budget, rest on later frames", () => {
  const { b, painted, frames, runFrame } = rig();
  b.enqueue(["a", "b", "c", "d", "e", "f", "g"], { sync: true });
  assert.deepEqual(painted, ["a", "b", "c"]);     // 3 x 2 ms hits the 6 ms budget
  assert.equal(frames.length, 1);
  runFrame(); assert.deepEqual(painted.slice(3), ["d", "e", "f"]);
  runFrame(); assert.deepEqual(painted.slice(6), ["g"]);
  assert.equal(frames.length, 0);
});

test("a re-enqueued row paints once (latest generation wins)", () => {
  const { b, painted, runFrame } = rig();
  b.enqueue(["a", "b", "c", "d"]);
  b.enqueue(["a"], { front: true });
  runFrame();
  assert.equal(painted.filter((x) => x === "a").length, 1);
  assert.equal(painted[0], "a");
  while (b.pending) runFrame();
  assert.deepEqual([...painted].sort(), ["a", "b", "c", "d"]);
});

test("a row painted early is not painted again by its stale queue entry", () => {
  const { b, painted, runFrame } = rig(100, 1);
  b.enqueue(["x", "y"]);
  b.enqueue(["y"], { front: true });
  runFrame();
  assert.deepEqual(painted, ["y", "x"]);
});
