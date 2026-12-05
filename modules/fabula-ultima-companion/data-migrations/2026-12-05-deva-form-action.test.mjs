// node --test data-migrations/2026-12-05-deva-form-action.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { newText } from "./2026-12-05-deva-form-action.js";

const OLD = "<p>… adds a <strong>Magic</strong> stack if it checked her Magic Defense. On even rounds she takes the form the larger stack calls for, <strong>Fury</strong> or <strong>Focus</strong>, and the stacks reset.</p>"
  + "<p>In an Offense round her <strong>Overdrive</strong> fills as the round goes on. At round end it unleashes her form's finisher, and nothing can stop it.</p>";

test("text: the form sentence moves into the action paragraph, once", () => {
  const t = newText(OLD);
  assert.ok(t.includes("her first action is <strong>Celestial Discipline</strong>"));
  assert.equal((t.match(/On even rounds/g) ?? []).length, 1);
  assert.equal(newText(t), null);          // idempotent
  assert.equal(newText("hand-edited"), null); // unknown text is left alone
});
