// node scripts/battle-director/pending-choices.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { matchOption, guessFor, cleanText } from "./pending-choices.js";

const OPTS = [
  { n: 0, label: "Take High Speed" },
  { n: 1, label: "Pass" },
  { n: 2, label: "Speedster" },
];

test("matchOption: index, exact, word-start, substring", () => {
  assert.equal(matchOption(OPTS, 1).label, "Pass");
  assert.equal(matchOption(OPTS, "2").label, "Speedster");
  assert.equal(matchOption(OPTS, "pass").label, "Pass");
  assert.equal(matchOption(OPTS, "ster").label, "Speedster");          // substring fallback
  assert.equal(matchOption(OPTS, "speed").label, "Take High Speed");   // both start a word: first in order wins
  assert.equal(matchOption(OPTS, "nope"), null);
  assert.equal(matchOption([], "x"), null);
});

test("guessFor: longest roster name mentioned", () => {
  assert.equal(guessFor("High Speed", "Zarg may act first", ["Zarg", "Keren"]), "Zarg");
  assert.equal(guessFor("Choose", "Keren Blackwood: which element?", ["Keren", "Keren Blackwood"]), "Keren Blackwood");
  assert.equal(guessFor("Choose", "nothing here", ["Zarg"]), null);
});

test("cleanText collapses whitespace and trims", () => {
  assert.equal(cleanText("  a \n  b  "), "a b");
  assert.equal(cleanText("abcdef", 3), "abc");
});
