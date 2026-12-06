// take_turn_next must not give a turn back to a creature that already TOOK one this round, nor to the
// one acting now; a creature that has not taken a turn this round stays pullable.
//     node scripts/battle-director/take-turn-next.test.mjs
// Live proof: tools/snapshot-runner/checks/take-turn-next-acted.js (+ take-turn-next-shadow.js)
import assert from "node:assert/strict";
const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.document = { createElement: el, addEventListener() {}, head: {}, body: {} };
for (const k of ["PIXI", "foundry", "game", "canvas", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST", "fromUuid", "fromUuidSync"]) globalThis[k] ??= deep;

const { takeTurnNextRefusal } = await import("./skill-effects.js");
const { DirectorCombat } = await import("./director-combat.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok", name); };
const R = 3;   // the live round in these fixtures
const dc = (cur, extra = {}) => ({ currentCombatantId: cur ?? null, round: R, pinnedAheadId: null, ...extra });

t("took its turn this round (1 per round, 0 left) -> already-acted", () =>
  assert.equal(takeTurnNextRefusal(dc(null), { id: "z", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R }), "already-acted"));
t("the creature acting now (turn started) -> acting-now", () =>
  assert.equal(takeTurnNextRefusal(dc("z"), { id: "z", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }), "acting-now"));
t("ally that has not acted -> allowed", () =>
  assert.equal(takeTurnNextRefusal(dc("z"), { id: "a", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }), null));
t("fresh Phantasm summon (0 per round, 0 left, never acted) -> allowed", () =>
  assert.equal(takeTurnNextRefusal(dc("k"), { id: "numen", turnsPerRound: 0, turnsRemaining: 0, lastActedRound: null }), null));
t("0-turn summon pulled once already this round (Living Shadow after Geist's 2nd turn) -> allowed", () =>
  assert.equal(takeTurnNextRefusal(dc("g"), { id: "sh", turnsPerRound: 0, turnsRemaining: 0, lastActedRound: R }), null));
t("2 per round, took 1, 1 left -> allowed (moved up, unchanged behaviour)", () =>
  assert.equal(takeTurnNextRefusal(dc(null), { id: "n", turnsPerRound: 2, turnsRemaining: 1, lastActedRound: R }), null));
t("2 per round, took both -> already-acted", () =>
  assert.equal(takeTurnNextRefusal(dc(null), { id: "n", turnsPerRound: 2, turnsRemaining: 0, lastActedRound: R }), "already-acted"));
t("ally KO'd at the wrap, revived mid-round, not acted (1 per round / 0 left, stamp = last round) -> allowed (F1b)", () =>
  assert.equal(takeTurnNextRefusal(dc("z"), { id: "h", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R - 1 }), null));
t("summon that entered unable to act this round (1 per round / 0 left, never acted) -> allowed (F1a)", () =>
  assert.equal(takeTurnNextRefusal(dc("z"), { id: "s", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: null }), null));
t("undefined counters + no stamp -> allowed; undefined dc fields do not throw", () => {
  assert.equal(takeTurnNextRefusal(dc(null), { id: "u" }), null);
  assert.equal(takeTurnNextRefusal({}, { id: "u", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: 1 }), null);
  assert.equal(takeTurnNextRefusal(undefined, undefined), null);
});
t("pinned to act next, turn not started (turn_end window after a forced/follow-up pin) -> already-next", () =>
  assert.equal(takeTurnNextRefusal(dc("f", { pinnedAheadId: "f" }), { id: "f", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }), "already-next"));

// Stamp plumbing on a real DirectorCombat: nextTurn stamps the acting combatant, pins set/clear pinnedAheadId.
t("DirectorCombat.nextTurn stamps lastActedRound; forced pin sets pinnedAheadId; lockPhase clears it", () => {
  const d = Object.create(DirectorCombat.prototype);
  const mk = (id, side) => ({ id, name: id, side, turnsPerRound: 1, turnsRemaining: 1, lastActedRound: null, followUp: null, phaseLock: null, flags: {}, isDefeatedLive: () => false });
  const z = mk("z", "party"), h = mk("h", "party"), e = mk("e", "enemy");
  Object.assign(d, { started: true, ended: false, round: R, combatants: [z, h, e], currentCombatantId: "z", currentSide: "party", forcedNextCombatantId: "h", pinnedAheadId: null, _turnsTakenThisRound: 0, _notifyTurnActions() {}, _clearFollowUpPins() {}, speedTierOf: () => 0 });
  const r = d.nextTurn();
  assert.equal(z.lastActedRound, R); assert.equal(z.turnsRemaining, 0);
  assert.equal(r.forced, true); assert.equal(d.currentCombatantId, "h"); assert.equal(d.pinnedAheadId, "h");
  assert.equal(takeTurnNextRefusal(d, h), "already-next");
  assert.equal(takeTurnNextRefusal(d, z), "already-acted");
  d.lockPhase(h);
  assert.equal(d.pinnedAheadId, null);
  assert.equal(takeTurnNextRefusal(d, h), "acting-now");
  d.round = R + 1;   // next round: the stamp is stale, nothing to reset
  z.turnsRemaining = 1;
  assert.equal(takeTurnNextRefusal(d, z), null);
});
console.log(`${n} passed`);
process.exit(0);
