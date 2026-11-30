import test from "node:test";
import assert from "node:assert/strict";
import * as R from "./cast-x-rules.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-2, `${a} vs ${b}`);

test("cast time", () => {
  assert.equal(R.castTimeOf({}), 0);
  assert.equal(R.castTimeOf({ cast_time: "" }), 0);
  assert.equal(R.castTimeOf({ cast_time: "10" }), 10);
  assert.equal(R.castTimeOf({ cast_time: 99 }), 30);
  assert.equal(R.castTimeOf({ cast_time: -2 }), 0);
});

test("cast speed", () => {
  assert.equal(R.castSpeed({ dex: 6, ins: 10 }), 100);
  assert.equal(R.castSpeed({ dex: "d6", ins: "d12" }), 110);
  assert.equal(R.castSpeed({ dex: 12, ins: 12 }), 140);
  assert.equal(R.castSpeed({ dex: 6, ins: 6, bonus: -100 }), 50);
  assert.equal(R.castSpeed({ dex: 12, ins: 12, bonus: 300 }), 200);
});

test("a round is always 10 points, whoever dies", () => {
  const c = R.newClock(); R.syncClock(c, { round: 1 });
  let sum = 0;
  for (const left of [8, 7, 6, 3, 2, 1]) { sum += R.takeTurn(c, left); c.open = false; }
  near(sum + R.takeRest(c), 10);
  assert.equal(c.left, 0);
});

test("unpaid turns are paid at round end; Free Round is 5; a turn pays once", () => {
  const c = R.newClock(); R.syncClock(c, { round: 1 });
  assert.equal(R.takeTurn(c, 4), 2.5);
  assert.equal(R.takeTurn(c, 4), 0);
  assert.equal(R.takeRest(c), 7.5);
  R.syncClock(c, { round: 1, free: true });
  assert.equal(c.left, 5);
  R.syncClock(c, { round: 2 });
  assert.equal(c.left, 10);
  assert.equal(c.open, false);
});

test("extra turns do not add points to the round", () => {
  const c = R.newClock(); R.syncClock(c, { round: 1 });
  let sum = 0;
  for (const left of [2, 2, 1]) { sum += R.takeTurn(c, left); c.open = false; }
  near(sum + R.takeRest(c), 10);
});

test("the design example: Cast 10, declared third of eight", () => {
  const c = R.newClock(); R.syncClock(c, { round: 1 });
  let pts = 0;
  for (let left = 8; left >= 1; left--) {
    const s = R.takeTurn(c, left); c.open = false;
    if (left <= 5) pts = R.addPoints(pts, s, 100);
  }
  near(pts, 6.25);
  assert.ok(R.wouldDetonate({ points: pts, x: 10, share: 1.25, speedPct: 100 }));
  assert.ok(!R.isFull(pts + 2.5, 10));
  assert.ok(R.isFull(pts + 3.75, 10));
});

test("the +5 is not scaled by Cast Speed", () => {
  assert.equal(R.addPoints(0, 1, 120, 5), 6.2);
});

test("turn estimate", () => {
  const e = R.turnsLeftEstimate;
  assert.equal(e({ points: 0, x: 10, left: 10, turnsLeft: 8, turnsPerRound: 8 }), 8);
  assert.equal(e({ points: 6.25, x: 10, left: 10, turnsLeft: 8, turnsPerRound: 8 }), 3);
  assert.equal(e({ points: 0, x: 20, left: 5, turnsLeft: 4, turnsPerRound: 8 }), 16);
  assert.equal(e({ points: 0, x: 4, left: 0, turnsLeft: 0, turnsPerRound: 8 }), 4);
  assert.equal(e({ points: 10, x: 10, left: 5, turnsLeft: 4, turnsPerRound: 8 }), 0);
});

test("break check", () => {
  assert.equal(R.castCheckDL(41, 47), 9);
  assert.equal(R.castCheckDL(0, 47), 5);
  assert.equal(R.castCheck({ a: 1, b: 1, focus: 50, dl: 5 }).endured, false);
  assert.equal(R.castCheck({ a: 6, b: 6, dl: 99 }).endured, true);
  assert.equal(R.castCheck({ a: 5, b: 5, dl: 99 }).endured, false);
  assert.equal(R.castCheck({ a: 3, b: 2, focus: 4, dl: 9 }).endured, true);
  for (let i = 0; i < 200; i++) { const n = R.rollDie("d8"); assert.ok(n >= 1 && n <= 8); }
});

test("one action's damage is totalled, others' is not", () => {
  const ev = (amount, o = {}) => ({ trigger: "creature_lose_resource", payload: { resource: "hp", isDamage: true, subjectActorUuid: "A", damageInstance: "i", amount, ...o } });
  const batch = [ev(10), ev(7), ev(5, { damageInstance: "j" }), ev(5, { subjectActorUuid: "B" }), ev(5, { isDamage: false }), ev(5, { resource: "mp" })];
  assert.equal(R.damageOfInstance(batch, "A", "i"), 17);
});

test("retarget", () => {
  assert.deepEqual(R.retarget({ declared: ["a"], eligible: ["b", "c"] }), ["b"]);
  assert.deepEqual(R.retarget({ declared: ["a", "b"], eligible: ["b", "c"] }), ["b", "c"]);
  assert.deepEqual(R.retarget({ declared: ["a", "b"], eligible: ["b"] }), ["b"]);
  assert.deepEqual(R.retarget({ declared: ["a"], eligible: ["b", "c"], preferred: ["c"] }), ["c"]);
  assert.deepEqual(R.retarget({ declared: ["a"], eligible: [] }), []);
  assert.deepEqual(R.retarget({ declared: ["b"], eligible: ["b", "c"], preferred: ["c"] }), ["b"]);
});

test("effect changes add up", () => {
  const aes = [
    { changes: [{ key: "cast_focus", value: "4" }] },
    { disabled: true, changes: [{ key: "cast_focus", value: "9" }] },
    { changes: [{ key: "cast_focus", value: 1 }, { key: "x", value: 5 }] },
  ];
  assert.equal(R.sumChanges(aes, "cast_focus"), 5);
});
