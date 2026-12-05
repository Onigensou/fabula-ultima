import { test } from "node:test";
import assert from "node:assert/strict";
import { isMoveScriptId, beginMoveRun, moveRunsFor, _resetMoveRuns } from "./move-run-tracker.js";

const DEVA = "Scene.s1.Token.devaTok";

test("only move-engine script ids count", () => {
  assert.equal(isMoveScriptId("oni.move.fury_od"), true);
  assert.equal(isMoveScriptId("oni.anim.something"), false);
  assert.equal(isMoveScriptId(undefined), false);
});

test("no run for the caster -> null (the watch settles at once, as before)", () => {
  _resetMoveRuns();
  assert.equal(moveRunsFor(DEVA), null);
  const end = beginMoveRun("r1", "Scene.s1.Token.other");
  assert.equal(moveRunsFor(DEVA), null);
  end();
});

test("a playing run holds until it ends", async () => {
  _resetMoveRuns();
  const end = beginMoveRun("r1", DEVA);
  const p = moveRunsFor(DEVA);
  assert.ok(p);
  let done = false; p.then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(done, false);
  end();
  await p;
  assert.equal(done, true);
  assert.equal(moveRunsFor(DEVA), null);
});

test("matches by token id, whatever the uuid prefix", () => {
  _resetMoveRuns();
  const end = beginMoveRun("r1", "Scene.other.Token.devaTok");
  assert.ok(moveRunsFor(DEVA));
  end();
});
