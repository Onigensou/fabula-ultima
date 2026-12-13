// Wiring seams of the scroll round banner: numeral (ZP -> III/II/I), crystal round -> crystalRound preset,
// normal rounds -> null (= the plain plate). Pure; no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { ascensionNumeral, BANNER_WARM } from "./boss-rules/boss-cycle.js";
import { presetFor, BANNER_PRESETS } from "./round-banner-presets.js";

test("numeral = 7 - ZP only for permanent, non-ascended state", () => {
  const st = { permanent: true };
  assert.equal(ascensionNumeral(st, 4), 3);
  assert.equal(ascensionNumeral(st, 5), 2);
  assert.equal(ascensionNumeral(st, 6), 1);
  assert.equal(ascensionNumeral(st, 0), 7);
  assert.equal(ascensionNumeral({ permanent: false }, 4), null);   // before the Oath: plain Crystal Round
  assert.equal(ascensionNumeral({ permanent: true, ascended: true }, 6), null);
  assert.equal(ascensionNumeral(null, 3), null);
});

test("presetFor: numeral -> ascension, crystal label -> crystal-round, nothing -> null", () => {
  assert.equal(presetFor({ roundLabel: "Crystal Round", numeral: 3 }).dockedLabel, "Ascension · III");
  assert.equal(presetFor({ roundLabel: "Crystal Round", numeral: 1 }).colors.hem, "#ff2a2a");
  assert.equal(presetFor({ roundLabel: "Crystal Round", numeral: null }).id, "crystal-round");
  assert.equal(presetFor({ roundLabel: null, numeral: null }), null);
  assert.equal(presetFor({}), null);
});

test("every warm-up id is a real preset", () => {
  for (const id of BANNER_WARM) assert.ok(BANNER_PRESETS[id], id);
});
