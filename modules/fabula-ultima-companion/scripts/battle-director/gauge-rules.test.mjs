import test from "node:test";
import assert from "node:assert/strict";
import * as R from "./gauge-rules.js";
import { takeTurn, takeRest, newClock, syncClock } from "./cast-x-rules.js";

test("spec defaults: a locked, time-filled, round-end gauge of 10", () => {
  const s = R.normalizeSpec({ action_ref: "Fists of Fury" });
  assert.equal(s.skill, "Fists of Fury");
  assert.equal(s.id, "overdrive");
  assert.equal(s.name, "Overdrive");
  assert.equal(s.x, 10);
  assert.deepEqual(s.fill, { time: 1, turn: 0, hit: 0, damage: 0 });
  assert.equal(s.release, "round_end");
  assert.equal(s.atRoundEnd, "full");
  assert.equal(s.lock, true);
  assert.equal(s.repeat, false);
});

test("spec from row fields (strings, checkboxes)", () => {
  const s = R.normalizeSpec({
    action_ref: "X", gauge_x: "20", gauge_fill_time: "0", gauge_fill_hit: "2", gauge_fill_damage: "0.1",
    gauge_release: "on_full", gauge_at_round_end: "always", gauge_lock: false, gauge_repeat: "true",
    gauge_target_focus: "lowest_hp_pct", gauge_name: "Limit",
  });
  assert.equal(s.x, 20);
  assert.deepEqual(s.fill, { time: 0, turn: 0, hit: 2, damage: 0.1 });
  assert.equal(s.release, "on_full");
  assert.equal(s.atRoundEnd, "always");
  assert.equal(s.lock, false);
  assert.equal(s.repeat, true);
  assert.equal(s.targetFocus, "lowest_hp_pct");
  assert.equal(R.fillLabel(s.fill), "hits");
  assert.equal(R.normalizeSpec({ gauge_release: "bogus", gauge_x: 999 }).release, "round_end");
  assert.equal(R.normalizeSpec({ gauge_x: 999 }).x, R.GAUGE_MAX);
});

test("fill labels", () => {
  assert.equal(R.fillLabel({ time: 1 }), "time");
  assert.equal(R.fillLabel({ time: 1, hit: 1 }), "time + hits");
  assert.equal(R.fillLabel({ time: 1, turn: 3, damage: 0.2 }), "time + turns + hits");
});

test("time only: a gauge started at round start is full at round end, never on a turn", () => {
  const clock = syncClock(newClock(), { round: 2 });
  const fill = { time: 1, turn: 0 };
  let g = { points: 0, x: 10, release: "round_end", atRoundEnd: "always", fill };
  const turns = 7;
  for (let i = 0; i < 5; i++) {   // 5 of 7 turns happen (two lost to KO / Stop)
    g.points = R.addTo(g.points, g.x, R.timePoints(fill, takeTurn(clock, turns - i), i === 2));
    clock.open = false;
    assert.equal(R.shouldRelease(g, "tick"), false);
  }
  assert.ok(g.points < 10);
  g.points = R.addTo(g.points, g.x, R.timePoints(fill, takeRest(clock)));
  assert.ok(R.isFull(g.points, g.x));
  assert.equal(R.shouldRelease(g, "round_end"), true);
});

test("own-turn bonus counts only when the bearer acts", () => {
  assert.equal(R.timePoints({ time: 1, turn: 3 }, 2, false), 2);
  assert.equal(R.timePoints({ time: 1, turn: 3 }, 2, true), 5);
  assert.equal(R.timePoints({ time: 0, turn: 3 }, 2, true), 3);
});

test("hits: per instance + per HP; nothing for 0 damage", () => {
  assert.equal(R.hitPoints({ hit: 2, damage: 0.1 }, 40), 6);
  assert.equal(R.hitPoints({ hit: 2 }, 0), 0);
  assert.equal(R.hitPoints({}, 40), 0);
});

test("never overfills", () => {
  assert.equal(R.addTo(8, 10, 5), 10);
});

test("release rules", () => {
  const base = { points: 10, x: 10, fill: {} };
  assert.equal(R.shouldRelease({ ...base, release: "on_full" }, "tick"), true);
  assert.equal(R.shouldRelease({ ...base, release: "round_end" }, "tick"), false);
  assert.equal(R.shouldRelease({ ...base, release: "round_end" }, "round_end"), true);
  assert.equal(R.shouldRelease({ ...base, points: 4, release: "round_end", atRoundEnd: "full" }, "round_end"), false);
  assert.equal(R.shouldRelease({ ...base, points: 4, release: "round_end", atRoundEnd: "always" }, "round_end"), true);
  assert.equal(R.shouldRelease({ ...base, release: "on_full", firing: true }, "tick"), false);
});

test("breaks: a locked gauge only on KO", () => {
  assert.equal(R.breaksOn({ lock: true }, { blockedBy: "Stunned" }), null);
  assert.equal(R.breaksOn({ lock: true }, { ko: true }), "KO");
  assert.equal(R.breaksOn({ lock: false }, { blockedBy: "Silenced" }), "Silenced");
  assert.equal(R.breaksOn({ lock: false }, {}), null);
});

test("bar label = the move it sets off", () => {
  assert.equal(R.barLabel({ name: "Overdrive", skillName: "Fists of Fury" }), "Fists of Fury");
  assert.equal(R.barLabel({ name: "Overdrive" }), "Overdrive");
  assert.equal(R.barLabel({ name: "Limit", skillName: "  " }), "Limit");
  assert.equal(R.barLabel(null), "Overdrive");
});

test("a restarted gauge keeps its fill in the same round only", () => {
  assert.equal(R.carriedPoints({ points: 6, round: 4 }, 10, 4), 6);
  assert.equal(R.carriedPoints({ points: 12, round: 4 }, 10, 4), 10);
  assert.equal(R.carriedPoints({ points: 6, round: 2 }, 10, 4), 0);
  assert.equal(R.carriedPoints({ points: 6, round: 4, firing: true }, 10, 4), 0);
  assert.equal(R.carriedPoints(null, 10, 4), 0);
  assert.equal(R.carriedPoints({ points: 6, round: null }, 10, null), 0);
});

test("late start: the time fill is scaled so a gauge started mid-round is full at round end", () => {
  assert.equal(R.lateStartScale(10, 10), 1);                 // started at round start
  assert.equal(R.lateStartScale(10, 2.5), 4);                // 3/4 of the round gone
  assert.equal(R.lateStartScale(10, 0), null);               // round already over: start full
  assert.equal(R.lateStartScale(10, 12), 1);                 // never slows a gauge down
  // the rest of the round, paid at the scale, fills x 10 exactly: 2.5 left = 1.5 + 1 (two more turns)
  const s = R.lateStartScale(10, 2.5);
  assert.equal(R.timePoints({ time: 1 }, 1.5, false, s) + R.timePoints({ time: 1 }, 1, false, s), 10);
  assert.equal(R.timePoints({ time: 1 }, 1.5), 1.5);         // unscaled default unchanged
});

test("random size: gauge_x_min..gauge_x_max rolls on every start and stays on the spec", () => {
  const lo = R.normalizeSpec({ action_ref: "X", gauge_x_min: "15", gauge_x_max: "20", rand: () => 0 });
  const hi = R.normalizeSpec({ action_ref: "X", gauge_x_min: "15", gauge_x_max: "20", rand: () => 0.9999999 });
  assert.equal(lo.x, 15); assert.equal(hi.x, 20);
  assert.equal(lo.xMin, 15); assert.equal(lo.xMax, 20);
  // a restart re-normalises the stored gauge: it rolls again
  assert.equal(R.normalizeSpec({ ...lo, rand: () => 0.5 }).x, 18);
  // no range (or a bad one) = the fixed size, no xMin/xMax kept
  const fixed = R.normalizeSpec({ action_ref: "X", gauge_x: "30", gauge_x_min: "20", gauge_x_max: "10" });
  assert.equal(fixed.x, 30); assert.equal(fixed.xMin, undefined);
});

test("normalizeSpec: repeat size range kept for restarts, empty fire flag (Dragon's Gate 12-11)", () => {
  const s = R.normalizeSpec({ gauge_x_min: "25", gauge_x_max: "30", gauge_repeat_x_min: "15", gauge_repeat_x_max: "20", gauge_empty_fire: true, rand: () => 0 });
  assert.equal(s.x, 25);
  assert.equal(s.repeatXMin, 15);
  assert.equal(s.repeatXMax, 20);
  assert.equal(s.emptyFire, true);
  const again = R.normalizeSpec({ ...s, xMin: s.repeatXMin, xMax: s.repeatXMax, rand: () => 0.999 });
  assert.equal(again.x, 20);
  assert.equal(again.repeatXMin, 15);
  assert.equal(R.normalizeSpec({}).emptyFire, false);
  assert.equal(R.normalizeSpec({}).repeatXMin, undefined);
});
