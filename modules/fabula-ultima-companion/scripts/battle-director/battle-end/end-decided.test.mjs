// Run: node scripts/battle-director/battle-end/end-decided.test.mjs
// Bug 12-19 (Nidhogg end hang): once the battle's end is decided no reaction
// menu opens, no free action runs and DECLARE does not start a turn.
// state-handlers / standalone-reactions need Foundry globals: a tolerant stub,
// only to let them LOAD.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null }, users: { contents: [] } };

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("  ok", name); };

const ED = await import("./end-decided.js");
const { STATES } = await import("../states.js");
const { INTENTS } = await import("../intents.js");

console.log("end-decided");
await t("not decided while the fight runs", () => {
  assert.equal(ED.battleEndDecided({ dCombat: { started: true, ended: false }, ctx: {} }), false);
  assert.equal(ED.battleEndDecided(null), false);
});
await t("decided once a side is wiped (dCombat.ended)", () => {
  assert.equal(ED.battleEndDecided({ dCombat: { started: true, ended: true }, ctx: {} }), true);
});
await t("decided once the last foe's ending began; cleared again", () => {
  const d = { dCombat: { started: true, ended: false }, ctx: {} };
  ED.markBattleEndDecided(d, "last foe Nidhogg");
  assert.equal(ED.battleEndDecided(d), true);
  ED.clearBattleEndDecided(d);
  assert.equal(ED.battleEndDecided(d), false);
});
await t("BATTLE_ENDING commits (undying / follow-up) clear the mark", async () => {
  const { TRANSITIONS } = await import("../states.js");
  const rule = TRANSITIONS[STATES.BATTLE_ENDING].INTERNAL_DONE;
  const a = { pendingUndying: { resumeAt: STATES.TURN_START }, battleEndDecided: "x", endOfCombat: true };
  await rule.commit(a);
  assert.equal(a.battleEndDecided, null);
  const b = { pendingFollowup: { payload: {} }, battleEndDecided: "x", endOfCombat: true };
  await rule.commit(b);
  assert.equal(b.battleEndDecided, null);
});

console.log("reaction menus");
const { dispatchReactionMenu } = await import("../standalone-reactions.js");
await t("ask pass opens nothing once the end is decided", async () => {
  const director = { dCombat: { started: true, ended: true }, ctx: {} };
  const r = await dispatchReactionMenu({ director, reactor: { name: "Zarg", uuid: "A.z" }, token: { id: "t" }, trigger: "creature_status_applied", payload: {}, phase: "ask" });
  assert.deepEqual(r, { cancelled: false, fired: [] });
});

console.log("DECLARE");
const { STATE_HANDLERS } = await import("../state-handlers.js");
const mkDirector = ({ ended }) => {
  const calls = [];
  const d = {
    state: STATES.DECLARE, _stateEpoch: 1,
    dCombat: { started: true, ended },
    ctx: { turnSnapshot: null },
    enqueue: (i) => calls.push(["enqueue", i.type]),
    transitionTo: async (s) => calls.push(["transitionTo", s]),
  };
  return { d, calls };
};
await t("a turn after the battle ended goes to BATTLE_ENDING", async () => {
  const { d, calls } = mkDirector({ ended: true });
  await STATE_HANDLERS[STATES.DECLARE].onEnter(d);
  assert.deepEqual(calls, [["transitionTo", STATES.BATTLE_ENDING]]);
  assert.equal(d.ctx.endOfCombat, true);
});
await t("a free action after the battle ended unwinds through FAW (TIMEOUT)", async () => {
  const { d, calls } = mkDirector({ ended: true });
  // The stack lives under the module's own key: push through its API.
  const cs = await import("../continuation-stack.js");
  cs.pushFrame(d, { reason: "freeAction:x", resumeAt: STATES.STANDALONE_REACTION_WINDOW });
  assert.ok(cs.topIsFreeAction(d.ctx));
  await STATE_HANDLERS[STATES.DECLARE].onEnter(d);
  assert.deepEqual(calls, [["enqueue", INTENTS.TIMEOUT]]);
});
await t("a live battle still reaches the old path (no snapshot -> ABORT)", async () => {
  const { d, calls } = mkDirector({ ended: false });
  await STATE_HANDLERS[STATES.DECLARE].onEnter(d);
  assert.deepEqual(calls, [["enqueue", INTENTS.ABORT]]);
});

console.log(`\nend-decided: ${n} passed`);
