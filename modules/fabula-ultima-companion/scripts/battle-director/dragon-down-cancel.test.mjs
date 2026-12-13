// Dragon down = the round is closed (user rule 2026-12-13: "cancel whatever is ongoing in that round and start
// fresh" when a cutRound boss's form reaches 0 HP),
// reworked to ONE rule ("stable and predictable": everything pending is DROPPED, nothing spent or destroyed). Design: tools/handoffs/dragon-down-cancel-extra-turns.md.
//   A. the extra-activation classifier on REAL export shapes (worlds/fabula-ultima-2/_authored-export)
//   B. G1 offer: findPassiveCandidates drops Acceleration's turn_end row while closed (no pill, no auto-fire)
//   C. G2 accept re-gate: firePreAcceptedCandidate refuses before the charge consume (charge KEPT)
//   D. modify_turns: a gain is refused while closed, a loss still lands
//   E. the purge at the fall (pending-activations.js) on a fake dCombat: drop only
//   F. a dropped Cast X / gauge release keeps its source; the normal tick re-queues it in the Crystal Round
//   H. the TURN_START cut clears the current id (review B2)
// Run: node scripts/battle-director/dragon-down-cancel.test.mjs
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
// a real getProperty: the deep stub reads every HP as 0 (isActorDefeated), which hides every reaction
const getProperty = (o, path) => String(path).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);
globalThis.foundry = new Proxy({ utils: new Proxy({ getProperty }, { get: (t, k) => t[k] ?? deep }) }, { get: (t, k) => t[k] ?? deep });
globalThis.document = { createElement: el, addEventListener() {}, head: {}, body: {} };
for (const k of ["PIXI", "foundry", "game", "canvas", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST", "fromUuid", "fromUuidSync"]) globalThis[k] ??= deep;

const SE = await import("./skill-effects.js");
const { registerBossRule, extraActivationsClosed } = await import("./boss-rules/boss-rules.js");
const PA = await import("./pending-activations.js");
const { freeActionQueue } = await import("./free-action-queue.js");
const CX = await import("./cast-x.js");
const GA = await import("./gauge.js");

let n = 0, failed = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e?.message ?? e); }
};
const quiet = async (fn) => { const l = console.log, w = console.warn, er = console.error; console.log = () => {}; console.warn = () => {}; console.error = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = er; } };
const NS = "fabula-ultima-companion";

// ── the export (tracked in git; same content in the main tree and a worktree) ──
const EXPORT = [
  process.env.FU_AUTHORED_EXPORT,
  fileURLToPath(new URL("../../../../worlds/fabula-ultima-2/_authored-export/", import.meta.url)),
  "e:/Works/Game Development/FoundryVTT/Data/worlds/fabula-ultima-2/_authored-export/",
].find((p) => p && existsSync(p + "/actors"));
assert.ok(EXPORT, "the authored export is reachable");
const actor = (id) => JSON.parse(readFileSync(`${EXPORT}/actors/${id}.json`, "utf8"));
const HINA = actor("dafTLBUscCDNgq8H"), ZARG = actor("Z4CFy505cD3nzl1W"), KEREN = actor("gdJZ1L1kv5mjTTMr");
const item = (a, name) => { const i = a.items.find((x) => x.name === name); assert.ok(i, `${a.name} has ${name}`); return i; };
const rcRow = (it, ref) => { const r = Object.values(it.system.props.reaction_config_table ?? {}).find((x) => !x.$deleted && x.reaction_effect_ref === ref); assert.ok(r, `${it.name} has a reaction row -> ${ref}`); return r; };
const accelAe = item(HINA, "Acceleration").effects.find((e) => e.name === "Acceleration");
const accelRow = accelAe.flags[NS].reactionConfig.reaction_config_table["0"];

console.log("A. classifier on the export");
await t("Acceleration AE (turn_end ask free_action) grants an extra activation; still action-creating", () => {
  assert.equal(accelRow.reaction_trigger, "turn_end");
  assert.equal(SE.grantsExtraActivationForAE(accelAe, accelRow), true);
  assert.equal(SE.isActionCreatingReactionForAE(accelAe, accelRow), true);
});
await t("Zarg Dance dance_free (turn_end) -> true; Dance dance_apply (turn_start, state) -> false", () => {
  const dance = item(ZARG, "Dance");
  const free = Object.values(dance.system.props.reaction_config_table).find((r) => r.reaction_trigger === "turn_end" && r.reaction_effect_ref === "dance_free");
  assert.ok(free);
  assert.equal(SE.grantsExtraActivation(dance, free), true);
  assert.equal(SE.grantsExtraActivation(dance, rcRow(dance, "dance_apply")), false);
});
await t("Ouroboros Dance take_turn_next (chain d_root -> live ouro_turn row; a $deleted twin is ignored) -> true; NOT action-creating", () => {
  const ouro = item(ZARG, "Ouroboros Dance");
  const synth = { reaction_effect_ref: "d_root", reaction_trigger: "turn_end" };
  assert.equal(SE.grantsExtraActivation(ouro, synth), true);
  assert.equal(SE.isActionCreatingReaction(ouro, synth), false, "peer deferral meaning unchanged");
});
await t("state-only rows stay offered: Hina Bimagus bim_sweep, Keren Rhapsody rh_unpend, Zarg Zero Trigger: Strategy -> false", () => {
  const bim = item(HINA, "Bimagus"), rh = item(KEREN, "Spellblade Rhapsody"), zt = item(ZARG, "Zero Trigger: Strategy");
  assert.equal(SE.grantsExtraActivation(bim, rcRow(bim, "bim_sweep")), false);
  assert.equal(SE.grantsExtraActivation(rh, rcRow(rh, "rh_unpend")), false);
  assert.equal(SE.grantsExtraActivation(zt, rcRow(zt, "ZP Strategy")), false);
});
await t("Keren Birth of the Cruel botc_minion_free / Numen numen_free (force free actions) -> true", () => {
  const botc = item(KEREN, "Birth of the Cruel"), numen = item(KEREN, "Create Phantasm: Numen");
  assert.equal(SE.grantsExtraActivation(botc, rcRow(botc, "botc_minion_free")), true);
  assert.equal(SE.grantsExtraActivation(numen, rcRow(numen, "numen_free")), true);
});
await t("modify_turns: Stop's -1 / blank (default -1) -> false; +1 -> true; a formula -> true (may come out positive)", () => {
  const row = { reaction_effect_ref: "m" };
  const tbl = (d) => ({ 0: { effect_kind: "modify_turns", effect_label: "m", ...(d === undefined ? {} : { turns_delta: d }) } });
  assert.equal(SE.effectTableGrantsExtraActivation(tbl("-1"), row), false);
  assert.equal(SE.effectTableGrantsExtraActivation(tbl(undefined), row), false);
  assert.equal(SE.effectTableGrantsExtraActivation(tbl("1"), row), true);
  assert.equal(SE.effectTableGrantsExtraActivation(tbl("SL"), row), true);
});

// ── a fake boss rule through the REAL boss-rules registry (the seam every gate reads) ──
let closed = false;
registerBossRule({ id: "test-closer", claims: (d) => !!d?.dCombat?.__closerTest, closesExtraActivations: () => closed });
const director = { ctx: {}, dCombat: { __closerTest: true, started: true, ended: false, round: 3, combatants: [] } };
globalThis.FUCompanion = { api: { experimental: { battleDirector: { getActiveDirector: () => director } } } };

// Zarg carrying a copy of Hina's Acceleration AE (the Staging scenario's setup)
const mkAe = () => {
  const ae = JSON.parse(JSON.stringify(accelAe));
  ae.uuid = "Actor.zarg.ActiveEffect.accel"; ae.id = "accel"; ae.disabled = false;
  ae.updates = []; ae.update = async (u) => { ae.updates.push(u); };
  return ae;
};
const mkZarg = (ae) => {
  const z = { id: "zarg", uuid: "Actor.zarg", name: "Zarg", type: "character", flags: {}, system: { props: { current_hp: 80, max_hp: 100, current_mp: 50, max_mp: 60 } },
    items: { contents: [] }, effects: { contents: [ae] }, appliedEffects: [ae], statuses: new Set(), deleted: [] };
  z.deleteEmbeddedDocuments = async (_t, ids) => { z.deleted.push(...ids); };
  return z;
};

console.log("B. G1 offer (findPassiveCandidates)");
await t("round open (control): Acceleration's turn_end row is offered", async () => {
  closed = false;
  const z = mkZarg(mkAe());
  const c = await quiet(() => SE.findPassiveCandidates({ casterActor: z, trigger: "turn_end", payload: { sourceActorUuid: z.uuid, subjectActorUuid: z.uuid }, includeUnavailable: true }));
  assert.equal(c.filter((x) => x.carrierName === "Acceleration").length, 1, JSON.stringify(c.map((x) => x.carrierName)));
});
await t("round closed: no Acceleration candidate at all (no pill, no auto-fire), the AE untouched", async () => {
  closed = true;
  const ae = mkAe(); const z = mkZarg(ae);
  const c = await quiet(() => SE.findPassiveCandidates({ casterActor: z, trigger: "turn_end", payload: { sourceActorUuid: z.uuid, subjectActorUuid: z.uuid }, includeUnavailable: true }));
  assert.equal(c.length, 0, JSON.stringify(c.map((x) => x.carrierName)));
  assert.equal(ae.flags[NS].charges, 2); assert.equal(ae.updates.length, 0); assert.equal(z.deleted.length, 0);
});
await t("round closed: a state-only AE row on the same trigger is still offered", async () => {
  closed = true;
  const ae = mkAe();
  ae.flags[NS].reactionConfig.effect_table["0"] = { effect_kind: "apply_ae", effect_label: "accel_freeact", ae_template_ref: "x" };
  const c = await quiet(() => SE.findPassiveCandidates({ casterActor: mkZarg(ae), trigger: "turn_end", payload: { sourceActorUuid: "Actor.zarg", subjectActorUuid: "Actor.zarg" }, includeUnavailable: true }));
  assert.equal(c.length, 1);
});

console.log("C. G2 accept re-gate (firePreAcceptedCandidate)");
await t("round closed: a late accept is refused with round-closed BEFORE the charge consume; charges stay 2, nothing queued", async () => {
  closed = true; freeActionQueue.clear();
  const ae = mkAe(); const z = mkZarg(ae);
  const prev = globalThis.fromUuid; globalThis.fromUuid = async (u) => (u === ae.uuid ? ae : u === z.uuid ? z : null);
  try {
    const cand = { carrierKind: "ae", carrierUuid: ae.uuid, carrierName: "Acceleration", rowKey: "0", ref: "accel_freeact", mode: "ask", available: true };
    const r = await quiet(() => SE.firePreAcceptedCandidate({ director, casterActor: z, candidate: cand, payload: {} }));
    assert.equal(r?.ok, false); assert.equal(r?.reason, "round-closed");
    assert.equal(ae.flags[NS].charges, 2); assert.equal(ae.updates.length, 0); assert.equal(z.deleted.length, 0);
    assert.equal(freeActionQueue.size(), 0);
  } finally { globalThis.fromUuid = prev; }
});
await t("round closed: a state-only candidate is NOT refused by the re-gate", async () => {
  closed = true;
  const ae = mkAe();
  ae.flags[NS].reactionConfig.effect_table["0"] = { effect_kind: "apply_ae", effect_label: "accel_freeact" };
  const prev = globalThis.fromUuid; globalThis.fromUuid = async (u) => (u === ae.uuid ? ae : null);
  try { assert.equal(await SE.candidateGrantsExtraActivation({ carrierKind: "ae", carrierUuid: ae.uuid, rowKey: "0" }), false); }
  finally { globalThis.fromUuid = prev; }
});

console.log("D. modify_turns");
await t("round closed: +1 is refused (turnsRemaining stays 0); -1 still lands; open control grants", async () => {
  const mk = () => ({ id: "c1", name: "Hina", tokenId: "tk", tokenDoc: { uuid: "Scene.s.Token.tk" }, actorDoc: { id: "h", system: { props: {} } }, turnsPerRound: 1, turnsRemaining: 0, flags: {} });
  const run = async (delta, isClosed) => {
    closed = isClosed;
    const c = mk(); if (delta < 0) c.turnsRemaining = 1;
    const dc = { __closerTest: true, started: true, ended: false, round: 3, combatants: [c], _notifyTurnActions() {} };
    const ctx = { director: { dCombat: dc }, resolvedTargets: new Map([["tg", { ok: true, tokens: [{ id: "tk", uuid: "Scene.s.Token.tk" }] }]]) };
    await quiet(() => SE.applyModifyTurnsEffect({ effect_kind: "modify_turns", target_ref: "tg", turns_delta: String(delta) }, ctx));
    return c.turnsRemaining;
  };
  assert.equal(await run(1, false), 1, "open: the gain lands");
  assert.equal(await run(1, true), 0, "closed: the gain is refused");
  assert.equal(await run(-1, true), 0, "closed: a loss still lands");
});

console.log("E. the purge at the fall (drop only)");
const fakeDeps = () => {
  const calls = { registryClear: [], clearAll: 0, menus: [] };
  return { calls, deps: {
    registry: { clear: (id) => calls.registryClear.push(id), clearAll: () => { calls.clearAll++; } },
    closeMenus: async (why) => { calls.menus.push(why); },
  } };
};
const fakeDc = () => {
  const cb = (id, o = {}) => ({ id, name: id, turnsRemaining: 0, followUp: null, ...o });
  const dc = {
    combatants: [cb("zarg"), cb("ally"), cb("rider", { followUp: { pin: true, leader: "zarg" } })],
    currentCombatantId: "ally", pinnedAheadId: "ally", forcedNextCombatantId: "rider",
    heldSummonActions: [{ name: "Minion", tier: -1, round: 3, request: { reactorActorId: "minion" } }],
    _clearFollowUpPins() { for (const c of this.combatants) if (c.followUp?.pin) delete c.followUp.pin; },
    notified: 0, _notifyTurnActions() { this.notified++; },
  };
  return dc;
};
await t("purge drops the queue (releases included) + registry, forced-next / the between-turns pin / follow-up pins / held actions, closes menus", async () => {
  freeActionQueue.clear();
  freeActionQueue.enqueue({ reactorActorId: "zarg", sourceLabel: "Acceleration" });
  freeActionQueue.enqueue({ reactorActorId: "zarg", sourceLabel: "Dance" });
  freeActionQueue.enqueue({ reactorActorId: "keren", sourceLabel: "Gate Crash", castRelease: { aeId: "castAE", actorUuid: "Actor.keren" } });
  freeActionQueue.enqueue({ reactorActorId: "fafnir", sourceLabel: "Breath", gaugeRelease: { aeId: "gaugeAE", actorUuid: "Actor.f", id: "g1" } });
  const { calls, deps } = fakeDeps(); const dc = fakeDc();
  const r = await quiet(() => PA.purgePendingActivations({ dCombat: dc }, "Nidhogg fell", deps));
  assert.equal(freeActionQueue.size(), 0);
  assert.equal(calls.clearAll, 1);
  assert.deepEqual(calls.registryClear.sort(), ["fafnir", "keren", "zarg", "zarg"]);
  assert.equal(dc.forcedNextCombatantId, null);
  assert.equal(dc.currentCombatantId, null); assert.equal(dc.pinnedAheadId, null);
  assert.equal(dc.combatants.some((c) => c.followUp?.pin), false);
  assert.deepEqual(dc.heldSummonActions, []);
  assert.deepEqual(calls.menus, ["Nidhogg fell"]);
  assert.deepEqual({ q: r.queued, f: r.forcedNext, p: r.pin, fu: r.followUpPins, h: r.held }, { q: 4, f: true, p: true, fu: true, h: 1 });
});
await t("purge leaves the creature ACTING NOW (turn started: no pinnedAheadId) as current; a second purge is a no-op", async () => {
  freeActionQueue.clear();
  const { deps } = fakeDeps(); const dc = fakeDc(); dc.pinnedAheadId = null; dc.currentCombatantId = "zarg";
  await quiet(() => PA.purgePendingActivations({ dCombat: dc }, "x", deps));
  assert.equal(dc.currentCombatantId, "zarg");
  const again = await quiet(() => PA.purgePendingActivations({ dCombat: dc }, "x", deps));
  assert.deepEqual({ q: again.queued, f: again.forcedNext, p: again.pin, fu: again.followUpPins, h: again.held }, { q: 0, f: false, p: false, fu: false, h: 0 });
});
await t("FAW backstop: forfeitQueuedActivations drops every request (any producer) and clears each grant", async () => {
  freeActionQueue.clear();
  freeActionQueue.enqueue({ reactorActorId: "minion", sourceLabel: "held Minion" });
  freeActionQueue.enqueue({ reactorActorId: "hina", sourceLabel: "Bimagus 2nd spell", afterReactions: true });
  const { calls, deps } = fakeDeps();
  const r = await quiet(() => PA.forfeitQueuedActivations("round closed", deps));
  assert.equal(freeActionQueue.size(), 0);
  assert.deepEqual(r.forfeited, ["held Minion", "Bimagus 2nd spell"]);
  assert.deepEqual(calls.registryClear, ["minion", "hina"]);
});

console.log("F. a dropped release keeps its source; the normal tick re-queues it in the Crystal Round (real cast-x / gauge)");
const setPath = (o, path, v) => { const ks = path.split("."); let x = o; for (const k of ks.slice(0, -1)) x = (x[k] ??= {}); x[ks.at(-1)] = v; };
const mkEffect = (id, key, data) => {
  const e = { id, name: data.name ?? data.skillName, disabled: false, changes: [], flags: { [NS]: { [key]: data } } };
  e.update = async (u) => { for (const [k, v] of Object.entries(u)) setPath(e, k, v); };
  return e;
};
const mkCaster = (effects) => {
  const list = [...effects];
  const a = { id: "k", uuid: "Actor.k", name: "Keren", deletes: [], creates: [], appliedEffects: [], items: { contents: [] },
    system: { props: { current_hp: 50, max_hp: 80, current_mp: 40, max_mp: 60, dex_base: 8, ins_base: 8 } } };
  a.effects = { get: (id) => list.find((e) => e.id === id) ?? null, find: (f) => list.find(f), filter: (f) => list.filter(f), contents: list };
  a.deleteEmbeddedDocuments = async (_t, ids, opts) => { a.deletes.push({ ids, opts }); for (const id of ids) { const i = list.findIndex((e) => e.id === id); if (i >= 0) list.splice(i, 1); } };
  a.createEmbeddedDocuments = async (_t, arr) => { a.creates.push(...arr); };
  return a;
};
// round 3 = the cut round, round 4 = the Crystal Round. Nobody acting at the tick (between turns).
const mkBattle = (actor) => {
  const c = { id: "ck", name: "Keren", actorDoc: actor, turnsRemaining: 1, turnsPerRound: 1 };
  return { ctx: {}, dCombat: { round: 3, started: true, ended: false, combatants: [c], current: null } };
};
const fullCast = () => mkEffect("castAE", "cast", { skillName: "Gate Crash", command: "Spell", skillUuid: "Item.gc", x: 10, points: 10, paid: { mp: 20 }, costSerialized: { mp: 20 }, targetUuids: ["Scene.s.Token.t"] });
const gaugeData = (o = {}) => ({ id: "g1", name: "Overdrive", skillName: "Fists of Fury", skillUuid: "Item.ff", command: "Skill", x: 10, points: 10, release: "on_full", atRoundEnd: "full", fill: { time: 1, turn: 0, hit: 0, damage: 0 }, repeat: false, lock: true, round: 2, fires: 0, firing: false, ...o });
const queued = (key) => freeActionQueue.snapshot().filter((r) => r?.[key]);
const noDeps = { registry: { clear() {}, clearAll() {} }, closeMenus: async () => {} };
const withActor = async (a, fn) => { const prev = globalThis.fromUuid; globalThis.fromUuid = async (u) => (u === a.uuid ? a : null); try { return await fn(); } finally { globalThis.fromUuid = prev; } };

await t("Cast X queued at the fall: dropped, stays full, re-queued at the Crystal Round's first TURN_START; MP debited once (no refund, release owes 0)", async () => {
  freeActionQueue.clear();
  const ae = fullCast(); const a = mkCaster([ae]); const B = mkBattle(a);
  await withActor(a, async () => {
    await quiet(() => CX.tickCastsAtTurnStart(B));
    assert.equal(queued("castRelease").length, 1, "precondition: the full Cast is queued before the fall");
    await quiet(() => PA.purgePendingActivations(B, "Nidhogg fell", noDeps));
    assert.equal(freeActionQueue.size(), 0, "dropped");
    assert.equal(a.deletes.length, 0, "the Cast is not broken / removed");
    assert.equal(CX.castOf(a)?.points, 10, "still full");
    assert.equal(a.system.props.current_mp, 40, "no refund");
    // the cut round's ROUND_END payout re-queues it while still closed; the FAW backstop drops it again
    await quiet(() => CX.payCastsAtRoundEnd(B));
    await quiet(() => PA.forfeitQueuedActivations("round closed", noDeps));
    assert.equal(freeActionQueue.size(), 0); assert.equal(a.deletes.length, 0);
    // the Crystal Round: the normal tick sends it
    B.dCombat.round = 4;
    await quiet(() => CX.tickCastsAtTurnStart(B));
    const rel = queued("castRelease");
    assert.equal(rel.length, 1, "re-queued once");
    assert.equal(rel[0].castRelease.aeId, "castAE");
    assert.deepEqual(rel[0].castRelease.paid, { mp: 20 });
    // RESOLVE settles only costSerialized - paid for a release (state-handlers.js Cast cost settlement): 0 here
    const owed = Object.keys(rel[0].castRelease.costSerialized).map((k) => Number(rel[0].castRelease.costSerialized[k]) - Number(rel[0].castRelease.paid[k] ?? 0));
    assert.deepEqual(owed, [0]);
    assert.equal(a.system.props.current_mp, 40);
  });
  freeActionQueue.clear();
});

const gaugeCase = async (name, data, fillInWindow) => t(name, async () => {
  freeActionQueue.clear();
  const ae = mkEffect("gaugeAE", "gauge", gaugeData(data)); const a = mkCaster([ae]); const B = mkBattle(a);
  await withActor(a, async () => {
    await quiet(() => fillInWindow(B, a, ae));
    assert.equal(queued("gaugeRelease").length, 1, "precondition: the full gauge is queued inside the window");
    await quiet(() => PA.forfeitQueuedActivations("round closed", noDeps));
    assert.equal(freeActionQueue.size(), 0, "dropped");
    assert.equal(a.deletes.length, 0, "the gauge is not removed"); assert.equal(a.creates.length, 0, "nothing restarted");
    const g = ae.flags[NS].gauge;
    assert.equal(g.points, 10, "still full"); assert.equal(g.fires, data.fires ?? 0, "fires unchanged");
    B.dCombat.round = 4;
    await quiet(() => CX.tickCastsAtTurnStart(B));
    const rel = queued("gaugeRelease");
    assert.equal(rel.length, 1, "re-queued at the Crystal Round's first TURN_START");
    assert.equal(rel[0].gaugeRelease.aeId, "gaugeAE");
  });
  freeActionQueue.clear();
});
await gaugeCase("gauge (on_full, one-shot) queued at the fall", {}, async (B) => { await CX.tickCastsAtTurnStart(B); await PA.purgePendingActivations(B, "Nidhogg fell", noDeps); await CX.payCastsAtRoundEnd(B); });
await gaugeCase("repeating gauge queued at the fall (no restart, fires kept)", { repeat: true, fires: 1 }, async (B) => { await CX.tickCastsAtTurnStart(B); });
await gaugeCase("round_end gauge filled by the cut round's ROUND_END payout (re-queued as overdue)", { release: "round_end", points: 5 }, async (B) => { await CX.payCastsAtRoundEnd(B); });
await gaugeCase("on_full gauge filled by a reactor (hit) inside the window", { points: 6, fill: { time: 0, turn: 0, hit: 4, damage: 0 } }, async (B, a) => {
  const ev = { trigger: "creature_lose_resource", casterActor: a, payload: { isDamage: true, resource: "hp", amount: 12, damageInstance: "d1", subjectActorUuid: a.uuid } };
  await GA.gaugeReactor(B, ev, { firedKeys: new Set(), batch: [ev] });
});
await t("atRoundEnd 'always' gauge, not full: its cut-round release is dropped; it goes at its next normal point (the Crystal Round's end), fill kept", async () => {
  freeActionQueue.clear();
  const ae = mkEffect("gaugeAE", "gauge", gaugeData({ release: "round_end", atRoundEnd: "always", points: 2, fill: { time: 0, turn: 0, hit: 0, damage: 0 } }));
  const a = mkCaster([ae]); const B = mkBattle(a);
  await withActor(a, async () => {
    await quiet(() => CX.payCastsAtRoundEnd(B));
    assert.equal(queued("gaugeRelease").length, 1, "precondition: queued at the cut round's payout");
    await quiet(() => PA.forfeitQueuedActivations("round closed", noDeps));
    assert.equal(a.deletes.length, 0); assert.equal(ae.flags[NS].gauge.points, 2);
    B.dCombat.round = 4;
    await quiet(() => CX.tickCastsAtTurnStart(B));
    assert.equal(queued("gaugeRelease").length, 0, "not full: no mid-round release (normal rule)");
    await quiet(() => CX.payCastsAtRoundEnd(B));
    assert.equal(queued("gaugeRelease").length, 1, "released at the Crystal Round's end");
  });
  freeActionQueue.clear();
});
await t("ROUND_START fall: what the previous round's payout queued is dropped; the Cast and the gauge stay intact and re-queue at the first TURN_START", async () => {
  freeActionQueue.clear();
  const cast = mkEffect("castAE", "cast", { ...fullCast().flags[NS].cast, points: 8 });
  const gae = mkEffect("gaugeAE", "gauge", gaugeData({ release: "round_end", points: 5 }));
  const a = mkCaster([cast, gae]); const B = mkBattle(a);
  await withActor(a, async () => {
    await quiet(() => CX.payCastsAtRoundEnd(B));
    assert.equal(queued("castRelease").length, 1, "precondition: the payout filled + queued the Cast");
    assert.equal(queued("gaugeRelease").length, 1, "precondition: the payout filled + queued the gauge");
    B.dCombat.round = 4;   // ROUND_START of the next round: the dragon falls to a round_end DoT
    await quiet(() => PA.purgePendingActivations(B, "Nidhogg fell", noDeps));
    assert.equal(freeActionQueue.size(), 0); assert.equal(a.deletes.length, 0);
    assert.ok(CX.castOf(a).points >= 10, "the Cast is full (points may run past X)"); assert.equal(gae.flags[NS].gauge.points, 10);
    await quiet(() => CX.tickCastsAtTurnStart(B));   // ROUND_START wrote exposed; the first TURN_START
    assert.equal(queued("castRelease").length, 1); assert.equal(queued("gaugeRelease").length, 1);
  });
  freeActionQueue.clear();
});

console.log("H. TURN_START cut (review B2)");
await t("clearTurnForCut clears a NON-pinned current id (F5-restored / re-pinned rider) and the pin mark", () => {
  const dc = { currentCombatantId: "ally", pinnedAheadId: null };
  PA.clearTurnForCut(dc);
  assert.equal(dc.currentCombatantId, null); assert.equal(dc.pinnedAheadId, null);
  const dc2 = { currentCombatantId: "rider2", pinnedAheadId: "rider1" };
  PA.clearTurnForCut(dc2);
  assert.equal(dc2.currentCombatantId, null); assert.equal(dc2.pinnedAheadId, null);
});
await t("wiring: TURN_START's cut branch calls clearTurnForCut before it goes to ROUND_END", () => {
  const src = readFileSync(fileURLToPath(new URL("./state-handlers.js", import.meta.url)), "utf8");
  const i = src.indexOf('runBossPendingBeat(director, "turn_start")');
  assert.ok(i > 0);
  const branch = src.slice(i, src.indexOf("await director.transitionTo(STATES.ROUND_END)", i));
  assert.match(branch, /if \(cut\) \{[\s\S]*clearTurnForCut\(director\.dCombat\)/);
});

console.log("G. predicate seam");
await t("extraActivationsClosed reads the registered rule; an unclaimed battle / null director is open", () => {
  closed = true;
  assert.equal(extraActivationsClosed(director), true);
  assert.equal(extraActivationsClosed({ dCombat: { combatants: [] } }), false);
  assert.equal(extraActivationsClosed(null), false);
  closed = false;
  assert.equal(extraActivationsClosed(director), false);
});

freeActionQueue.clear();
console.log(`${n} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
