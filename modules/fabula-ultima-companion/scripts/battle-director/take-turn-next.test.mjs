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
const { actedThisRound, combatantForActor } = await import("./take-turn-next-rules.js");
const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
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
// ACTED_THIS_ROUND: the same predicate as the refusal, readable from a formula.
t("drift guard: actedThisRound === (refusal is acting-now or already-acted) over every fixture", () => {
  const fx = [
    [dc(null), { id: "z", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R }],
    [dc("z"), { id: "z", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }],
    [dc("z"), { id: "a", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }],
    [dc("k"), { id: "numen", turnsPerRound: 0, turnsRemaining: 0, lastActedRound: null }],
    [dc("g"), { id: "sh", turnsPerRound: 0, turnsRemaining: 0, lastActedRound: R }],
    [dc(null), { id: "n", turnsPerRound: 2, turnsRemaining: 1, lastActedRound: R }],
    [dc(null), { id: "n", turnsPerRound: 2, turnsRemaining: 0, lastActedRound: R }],
    [dc("z"), { id: "h", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R - 1 }],
    [dc("z"), { id: "s", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: null }],
    [dc(null), { id: "u" }],
    [{}, { id: "u", turnsPerRound: 1, turnsRemaining: 0, lastActedRound: 1 }],
    [dc("f", { pinnedAheadId: "f" }), { id: "f", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }],
  ];
  assert.equal(fx.length, 12);
  for (const [d, c] of fx) {
    const why = takeTurnNextRefusal(d, c);
    assert.equal(actedThisRound(d, c), why === "acting-now" || why === "already-acted" ? 1 : 0, JSON.stringify(c));
  }
  assert.equal(actedThisRound(undefined, undefined), 0);
});

const withDc = (d, fn) => { const prev = globalThis.__fudActiveDCombat; globalThis.__fudActiveDCombat = d; try { return fn(); } finally { if (prev === undefined) delete globalThis.__fudActiveDCombat; else globalThis.__fudActiveDCombat = prev; } };
const acted = (actor, vars) => evaluateFormula("ACTED_THIS_ROUND", buildSkillResolver({ actor, payload: null, skill: null, vars }), -99);
const turns = (actor) => evaluateFormula("TURNS_REMAINING", buildSkillResolver({ actor, payload: null, skill: null }), -99);
const room = (list, extra = {}) => dc(null, { combatants: list, ...extra });
const cb = (id, actor, o = {}) => ({ id, actorId: actor.id, actorDoc: actor, turnsPerRound: 1, turnsRemaining: 1, lastActedRound: null, ...o });

t("ACTED_THIS_ROUND resolver on a roster: acted 1/0 -> 1, fresh -> 0", () => {
  const a = { id: "A" }, b = { id: "B" };
  const d = room([cb("ca", a, { turnsRemaining: 0, lastActedRound: R }), cb("cb", b)]);
  withDc(d, () => { assert.equal(acted(a), 1); assert.equal(acted(b), 0); });
});
t("revived ally (stamp from last round, 1 per round / 0 left) -> ACTED 0 while TURNS_REMAINING 0", () => {
  const a = { id: "A" };
  withDc(room([cb("ca", a, { turnsRemaining: 0, lastActedRound: R - 1 })]), () => { assert.equal(acted(a), 0); assert.equal(turns(a), 0); });
});
t("summon 1/0 never acted -> 0; Living Shadow (perRound 0, acted) -> 0", () => {
  const s = { id: "S" }, l = { id: "L" };
  withDc(room([cb("cs", s, { turnsRemaining: 0 }), cb("cl", l, { turnsPerRound: 0, turnsRemaining: 0, lastActedRound: R })]), () => { assert.equal(acted(s), 0); assert.equal(acted(l), 0); });
});
t("acting now -> 1", () => {
  const a = { id: "A" };
  withDc(room([cb("ca", a)], { currentCombatantId: "ca" }), () => assert.equal(acted(a), 1));
});
t("two unlinked copies answer per token", () => {
  const mk = (u) => ({ id: "NPC", isToken: true, token: { uuid: u } });
  const t1 = mk("Scene.s.Token.t1"), t2 = mk("Scene.s.Token.t2");
  const list = [
    { id: "c1", actorId: "NPC", tokenDoc: { uuid: "Scene.s.Token.t1" }, turnsPerRound: 1, turnsRemaining: 1, lastActedRound: null },
    { id: "c2", actorId: "NPC", tokenDoc: { uuid: "Scene.s.Token.t2" }, turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R },
  ];
  assert.equal(combatantForActor(room(list), t2).id, "c2");
  withDc(room(list), () => { assert.equal(acted(t1), 0); assert.equal(acted(t2), 1); });
});
t("no global + vars -> the var; no global no vars -> 0; vars null falls through", () => {
  const a = { id: "A" };
  withDc(undefined, () => {
    assert.equal(acted(a, { ACTED_THIS_ROUND: 1 }), 1);
    assert.equal(acted(a), 0);
    assert.equal(acted(a, null), 0);
  });
});
t("harness combat answers through actedThisRoundFor", () => {
  const a = { id: "A" };
  const h = { __isHarnessCombat: true, actedThisRoundFor: (id) => (id === "A" ? 1 : 0) };
  withDc(h, () => { assert.equal(acted(a), 1); assert.equal(acted({ id: "B" }), 0); });
});
// A boss rule closed the round (dragon at 0 HP / falling / down; user rule 2026-12-13):
// take_turn_next refuses BEFORE its grant, so the cut's turnsRemaining = 0 is not overridden and no pin is set.
// The rule is a fake registered through the real boss-rules registry (the seam skill-effects reads).
{
  const { applyTakeTurnNextEffect } = await import("./skill-effects.js");
  const { registerBossRule } = await import("./boss-rules/boss-rules.js");
  let closed = false;
  registerBossRule({ id: "test-closer-ttn", claims: (d) => !!d?.dCombat?.__closerTest, closesExtraActivations: () => closed });
  const mkWorld = () => {
    const ally = { id: "ally", name: "Hina", side: "party", tokenId: "tokA", tokenDoc: { uuid: "Scene.s.Token.tokA" }, turnsPerRound: 1, turnsRemaining: 0, lastActedRound: R - 1 };
    const d = { __closerTest: true, started: true, ended: false, round: R, combatants: [ally], currentCombatantId: null, currentSide: "enemy",
      forcedNextCombatantId: null, pinnedAheadId: null, _notifyTurnActions() {}, forceNextTurn(id) { this.forcedNextCombatantId = id; } };
    const ctx = { director: { dCombat: d }, isPassive: true, resolvedTargets: new Map([["ouro_pick", { ok: true, tokens: [{ id: "tokA", uuid: "Scene.s.Token.tokA" }] }]]) };
    return { ally, d, ctx };
  };
  const row = { effect_kind: "take_turn_next", effect_label: "ouro_turn", target_ref: "ouro_pick" };
  const mute = async (fn) => { const l = console.log, w = console.warn; console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; } };

  // control: the round is open -> the cut ally is granted a turn and pinned (the bug path at the fall)
  closed = false;
  { const { ally, d, ctx } = mkWorld();
    const r = await mute(() => applyTakeTurnNextEffect(row, ctx));
    t("control (round open): take_turn_next grants the turn and pins between turns", () => {
      assert.equal(r.ok, true); assert.equal(ally.turnsRemaining, 1); assert.equal(d.currentCombatantId, "ally"); assert.equal(d.pinnedAheadId, "ally");
    }); }
  // closed: refused, nothing touched
  closed = true;
  { const { ally, d, ctx } = mkWorld();
    const r = await mute(() => applyTakeTurnNextEffect(row, ctx));
    t("round closed: take_turn_next refuses with round-closed; turnsRemaining stays 0, no pin, no forced-next", () => {
      assert.equal(r.ok, false); assert.equal(r.reason, "round-closed");
      assert.equal(ally.turnsRemaining, 0); assert.equal(d.currentCombatantId, null); assert.equal(d.pinnedAheadId, null); assert.equal(d.forcedNextCombatantId, null);
    }); }
  // closed, mid-turn (the forceNextTurn branch) -> refused too
  { const { ally, d, ctx } = mkWorld(); d.currentCombatantId = "zarg";
    const r = await mute(() => applyTakeTurnNextEffect(row, ctx));
    t("round closed, mid-turn: no forceNextTurn either", () => {
      assert.equal(r.reason, "round-closed"); assert.equal(d.forcedNextCombatantId, null); assert.equal(ally.turnsRemaining, 0);
    }); }
  // the refusal predicate the ACTED_THIS_ROUND formula shares is unchanged by the closed round
  t("takeTurnNextRefusal itself is unchanged (round state is not its business)", () =>
    assert.equal(takeTurnNextRefusal(dc("z"), { id: "a", turnsPerRound: 1, turnsRemaining: 1, lastActedRound: R - 1 }), null));
  closed = false;
}
console.log(`${n} passed`);
process.exit(0);
