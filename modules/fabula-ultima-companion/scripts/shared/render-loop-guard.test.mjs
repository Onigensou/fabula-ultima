// node --test scripts/shared/render-loop-guard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeadTexture, replacementFor, isStalled } from "./render-loop-guard.js";

const live = () => ({ orig: { width: 112, height: 250 }, frame: {}, _frame: {}, baseTexture: { destroyed: false } });

test("dead texture: missing, destroyed, or stripped by destroy()", () => {
  assert.equal(isDeadTexture(live()), false);
  assert.equal(isDeadTexture(null), true);
  assert.equal(isDeadTexture({ ...live(), destroyed: true }), true);
  assert.equal(isDeadTexture({ ...live(), orig: null }), true);                 // what Texture#destroy leaves (Blanche, 12-05)
  assert.equal(isDeadTexture({ ...live(), baseTexture: null }), true);
  assert.equal(isDeadTexture({ ...live(), baseTexture: { destroyed: true } }), true);
});

test("replacement: own image when it can draw, else empty", () => {
  const EMPTY = { empty: true };
  const own = live();
  assert.equal(replacementFor(own, EMPTY), own);
  assert.equal(replacementFor({ ...own, orig: null }, EMPTY), EMPTY);
  assert.equal(replacementFor(null, EMPTY), EMPTY);
});

test("stall: only a running, visible ticker that drew nothing for longer than the window", () => {
  assert.equal(isStalled({ started: true, hidden: false, lastFrameAt: 0, now: 3500 }), true);
  assert.equal(isStalled({ started: true, hidden: false, lastFrameAt: 0, now: 2000 }), false);
  assert.equal(isStalled({ started: false, hidden: false, lastFrameAt: 0, now: 9000 }), false);  // paused on purpose
  assert.equal(isStalled({ started: true, hidden: true, lastFrameAt: 0, now: 9000 }), false);    // background tab: rAF throttled
  assert.equal(isStalled({ started: true, hidden: false, lastFrameAt: NaN, now: 9000 }), false);
});
