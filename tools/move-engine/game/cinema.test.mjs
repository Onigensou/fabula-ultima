// node --test tools/move-engine/game/cinema.test.mjs — the pure helpers of game/cinema.js (the part between
// "// ── pure" and "// ── end pure", evaluated on its own: the rest needs the game runtime)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "cinema.js"), "utf8");
const pure = src.slice(src.indexOf("// ── pure"), src.indexOf("// ── end pure"));
const { meCurveAt, meParI, mePivotFeet } = new Function(pure + "\nreturn { meCurveAt, meParI, mePivotFeet };")();
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test("curve: base before the first key, eased between, held after", () => {
  const k = [{ at: 100, ms: 200, from: 1, to: 0 }];
  assert.equal(meCurveAt(k, 50, 1), 1);
  near(meCurveAt(k, 200, 1), .5);
  assert.equal(meCurveAt(k, 400, 1), 0);
  const k2 = [...k, { at: 1000, ms: 0, from: 0, to: 1 }];
  assert.equal(meCurveAt(k2, 999, 1), 0);
  assert.equal(meCurveAt(k2, 1000, 1), 1);
});

test("parallax offset = the mockup's per-frame accumulation, as a pure function of time", () => {
  let acc = 0, last = 0;
  for (let t = 16; t <= 4200; t += 16) { acc += (t - last) * (.4 + .6 * Math.min(1, t / 600)); last = t; }
  near(meParI(last), acc, acc * .01);
  assert.equal(meParI(0), 0);
  near(meParI(600), .4 * 600 + .6 * 300);
});

test("centre pivot: no turn = feet under the centre; half a turn = feet above it", () => {
  assert.deepEqual(mePivotFeet(10, 50, 100, 0), { x: 10, y: 100 });
  const p = mePivotFeet(10, 50, 100, 180); near(p.x, 10); near(p.y, 0);
  const q = mePivotFeet(0, 0, 100, 90); near(q.x, -50); near(q.y, 0);
});
