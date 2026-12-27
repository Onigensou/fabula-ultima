import { autoPromptResult, victoryBgmName, profileVictoryBgm } from "./battle-end-auto.js";
import assert from "node:assert/strict";
const scenes = new Map([["R", {}], ["S", {}]]);
let r = autoPromptResult({ outcome: "defeat", returnTo: { sceneId: "R" }, sourceSceneId: "S", partyActorIds: ["a", "b"], ending: { quiet: true, skipPrompt: true } }, scenes);
assert.equal(r.ok, true); assert.equal(r.outcome, "defeat"); assert.equal(r.returnSceneId, "R");
assert.deepEqual(r.expByActorId, { a: 0, b: 0 }); assert.deepEqual(r.zenitByActorId, { a: 0, b: 0 });
assert.equal(r.bgm.playMusic, false); assert.equal(r.fx.playAnimation, false); assert.equal(r.debug, false);
r = autoPromptResult({ outcome: "defeat", returnTo: { sceneId: "gone" }, sourceSceneId: "S", partyActorIds: [] }, scenes);
assert.equal(r.returnSceneId, "S");
r = autoPromptResult({ outcome: "defeat", partyActorIds: [] }, scenes);
assert.equal(r.returnSceneId, "");
// Victory track: profile pick > game DB victory_bgm > engine default.
assert.equal(victoryBgmName({ profileBgm: "Victory Fanfare", dbBgm: "DRG_Victory" }), "Victory Fanfare");
assert.equal(victoryBgmName({ profileBgm: "", dbBgm: " DRG_Victory " }), "DRG_Victory"); // Dragonslayer: unchanged
assert.equal(victoryBgmName({}), "Victory Fanfare");
const prof = (block) => ({ config: (k, fb) => (k === "battleEnd" ? block : fb) });
assert.equal(profileVictoryBgm(prof({ victoryBgm: " Victory Fanfare " })), "Victory Fanfare");
assert.equal(profileVictoryBgm(prof(null)), "");           // Dragonslayer profile has no battleEnd block
assert.equal(profileVictoryBgm(undefined), "");
assert.equal(profileVictoryBgm({ config: () => { throw new Error("x"); } }), "");
r = autoPromptResult({ outcome: "victory", partyActorIds: [] }, scenes);
assert.equal(r.bgm.name, "Victory Fanfare"); assert.equal(r.bgm.playMusic, true);
console.log("battle-end-auto: all passed");
