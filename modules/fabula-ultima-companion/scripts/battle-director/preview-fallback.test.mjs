// node scripts/battle-director/preview-fallback.test.mjs
import assert from "node:assert/strict";
import { resolvePreviewSources, findSavedCombatant } from "./preview-fallback.js";

const saved = { dCombat: { round: 5, combatants: [
  { tokenUuid: "Scene.s.Token.TOK1", actionMemory: { lastActionName: "Call of the Master", usedRounds: { "Call of the Master": 5 } }, turnsPerRound: 4, turnsRemaining: 3 },
] } };
const before = JSON.stringify(saved);

// host dc wins
let r = resolvePreviewSources({ dc: { turnsPerRound: 3, turnsRemaining: 1, actionMemory: {} }, directorRound: 2, unit: { turnsPerRound: 9, turnsRemaining: 1 }, savedState: saved, tokenId: "TOK1" });
assert.equal(r.source, "director"); assert.equal(r.activationIndex, 3); assert.equal(r.round, 2);

// no dc: unit gives index, saved gives memory + round
r = resolvePreviewSources({ unit: { turnsPerRound: 4, turnsRemaining: 2 }, savedState: saved, tokenId: "TOK1" });
assert.equal(r.activationIndex, 3); assert.equal(r.round, 5);
assert.equal(r.memoryCombatant.actionMemory.lastActionName, "Call of the Master");
r.memoryCombatant.actionMemory.usedRounds.x = 1; // clone: must not leak
assert.equal(JSON.stringify(saved), before);

// no unit: falls back to saved combatant counts
r = resolvePreviewSources({ savedState: saved, tokenId: "TOK1" });
assert.equal(r.activationIndex, 2);

// nothing: old fallback
r = resolvePreviewSources({});
assert.deepEqual([r.activationIndex, r.memoryCombatant, r.round, r.source], [1, null, null, "none"]);
assert.equal(findSavedCombatant(saved, "NOPE"), null);
console.log("preview-fallback: ok");
