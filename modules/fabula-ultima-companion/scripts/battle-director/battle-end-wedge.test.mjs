// Battle-end wedge (Lane B, 2026-12-26): a side wiped while TURN_START waits on the
// turn picker (the GM sets the boss to 0 HP on its sheet, a macro drops the last foe).
// Before the fix the latch (dCombat.ended) was set but TURN_START kept the dispatch
// lock waiting for a pick, nothing routed to BATTLE_ENDING, and the GM's End Battle
// button answered "No active BD battle".
//   A. checkSideWipe closes an open turn picker only while the FSM is in TURN_START
//   B. TURN_START: wipe while the picker is open -> INTERNAL_DONE with endOfCombat (no ABORT, no turn)
//   C. TURN_START: a pick that raced the wipe -> still routed, nobody acts
//   D. TURN_START control: a normal pick (no wipe) still starts the turn
//   E. wiring: battleEndManager no longer refuses a latched-but-parked battle
// Run: node scripts/battle-director/battle-end-wedge.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
const getProperty = (o, path) => String(path).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);
globalThis.foundry = new Proxy({ utils: new Proxy({ getProperty }, { get: (t, k) => t[k] ?? deep }) }, { get: (t, k) => t[k] ?? deep });
globalThis.document = { createElement: el, addEventListener() {}, head: {}, body: {} };
// A non-GM, settings-off game: publishTurnStatus no-ops, every autopilot reads "off".
globalThis.game = { user: { id: "gm1", isGM: false }, users: { contents: [] }, settings: { get: () => false, register() {} }, modules: { get: () => null }, scenes: { get: () => null } };
for (const k of ["PIXI", "canvas", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST", "fromUuid", "fromUuidSync"]) globalThis[k] ??= deep;

const quiet = async (fn) => { const l = console.log, w = console.warn, er = console.error, i = console.info, d = console.debug; console.log = console.warn = console.error = console.info = console.debug = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; console.error = er; console.info = i; console.debug = d; } };
const SH = await quiet(() => import("./state-handlers.js"));
const { TurnPicker } = await import("./turn-picker.js");
const { STATES } = await import("./states.js");
const { INTENTS } = await import("./intents.js");

let n = 0, failed = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e?.stack ?? e); }
};

// ── fakes ──
const mkActor = (hp) => ({ id: "a" + Math.random(), uuid: "Actor.x", flags: {}, system: { props: { current_hp: hp, max_hp: 100 } }, effects: { contents: [] }, appliedEffects: [], items: { contents: [] }, statuses: new Set() });
const mkC = (id, side, hp = 50) => {
  const actorDoc = mkActor(hp);
  return { id, name: id, side, actorId: id, actorDoc, turnsRemaining: 1, isDefeatedLive() { return Number(actorDoc.system.props.current_hp) <= 0; } };
};
const mkDirector = ({ state = STATES.TURN_START } = {}) => {
  const combatants = [mkC("hina", "party"), mkC("zarg", "party"), mkC("aldric", "enemy")];
  const dc = {
    id: "dc1", started: true, ended: false, round: 1, currentCombatantId: null, currentSide: "party", combatants,
    revalidateFollowUpPin: () => null,
    eligibleOnSide(side) { return combatants.filter((c) => c.side === side && !c.isDefeatedLive() && c.turnsRemaining > 0); },
    _otherSide: (s) => (s === "party" ? "enemy" : "party"),
    end() { this.ended = true; },
    lockPhase() {},
    get current() { return combatants.find((c) => c.id === this.currentCombatantId) ?? null; },
  };
  const q = [];
  return { state, ctx: {}, dCombat: dc, combatId: "dc1", intentChannel: null, q, enqueue(i) { q.push(i); }, async transitionTo(s) { q.push({ type: "transitionTo:" + s }); } };
};
// A picker the test controls: show() parks, despawn() resolves null (as the real one does).
let pending = null, onShow = null, despawns = 0;
TurnPicker.show = () => new Promise((resolve) => { pending = resolve; queueMicrotask(() => onShow?.(resolve)); });
TurnPicker.despawn = () => { despawns++; const r = pending; pending = null; r?.(null); };
const wipeEnemies = (d) => { for (const c of d.dCombat.combatants) if (c.side === "enemy") c.actorDoc.system.props.current_hp = 0; };

console.log("A. checkSideWipe releases the picker only in TURN_START");
await t("TURN_START: the wipe latches and closes the picker", async () => {
  const d = mkDirector(); despawns = 0;
  wipeEnemies(d);
  const r = await quiet(() => SH.checkSideWipe(d));
  assert.equal(r, true); assert.equal(d.dCombat.ended, true); assert.equal(despawns, 1);
});
await t("RESOLVE (any other state): the wipe latches, the picker is left alone", async () => {
  const d = mkDirector({ state: STATES.RESOLVE }); despawns = 0;
  wipeEnemies(d);
  assert.equal(await quiet(() => SH.checkSideWipe(d)), true);
  assert.equal(despawns, 0);
});
await t("no wipe: nothing latches, the picker is left alone", async () => {
  const d = mkDirector(); despawns = 0;
  assert.equal(await quiet(() => SH.checkSideWipe(d)), false);
  assert.equal(d.dCombat.ended, false); assert.equal(despawns, 0);
});

const TurnStart = SH.STATE_HANDLERS[STATES.TURN_START];
const runTurnStart = (d) => quiet(() => Promise.race([TurnStart.onEnter(d, {}), new Promise((_, rej) => setTimeout(() => rej(new Error("TURN_START still waiting on the picker (wedged)")), 2000))]));

console.log("B-D. TURN_START around the picker");
await t("B. wipe while the picker is open -> INTERNAL_DONE + endOfCombat, no ABORT, nobody acts", async () => {
  const d = mkDirector();
  onShow = () => { wipeEnemies(d); SH.checkSideWipe(d); };
  await runTurnStart(d);
  assert.equal(d.ctx.endOfCombat, true);
  assert.deepEqual(d.q.map((x) => x.type), [INTENTS.INTERNAL_DONE]);
  assert.equal(d.dCombat.currentCombatantId, null);
});
await t("C. a pick that raced the wipe -> routed to BATTLE_ENDING, the picked one does not act", async () => {
  const d = mkDirector();
  onShow = (resolve) => { wipeEnemies(d); d.dCombat.end(); pending = null; resolve("hina"); };
  await runTurnStart(d);
  assert.equal(d.ctx.endOfCombat, true);
  assert.deepEqual(d.q.map((x) => x.type), [INTENTS.INTERNAL_DONE]);
  assert.equal(d.ctx.turnSnapshot ?? null, null, "no turn snapshot was taken");
  assert.equal(d.dCombat.currentCombatantId, null, "the pick was not committed as the current turn");
});
await t("D. control: battleEndManager-style close (endOfCombat set, ABORT queued elsewhere) adds nothing", async () => {
  const d = mkDirector();
  onShow = () => { d.ctx.endOfCombat = true; TurnPicker.despawn(); };
  await runTurnStart(d);
  assert.deepEqual(d.q, []);
});
await t("D. control: picker closed with no wipe and no GM end -> the old ABORT (no combatant picked)", async () => {
  const d = mkDirector();
  onShow = () => { TurnPicker.despawn(); };
  await runTurnStart(d);
  assert.deepEqual(d.q.map((x) => x.type), [INTENTS.ABORT]);
  assert.equal(d.ctx.abortReason, "no combatant picked");
});

console.log("E. battleEndManager wiring");
await t("a latched (dCombat.ended) battle that is not ending is routed, not refused", () => {
  const src = readFileSync(fileURLToPath(new URL("./director-boot.js", import.meta.url)), "utf8");
  const i = src.indexOf("_mod.api.battleEndManager = async");
  assert.ok(i > 0);
  const body = src.slice(i, src.indexOf("showBattleEndPrompt(promptEndCtx)", i));
  assert.doesNotMatch(body, /dCombat\.ended\)\s*\{\s*return \{ ok: false, error: "No active BD battle"/);
  const latched = body.slice(body.indexOf("if (d.dCombat.ended) {"));
  assert.match(latched, /if \(d\.ctx\.endOfCombat \|\| d\.state === STATES\.ABORTED\)[\s\S]*Battle end already in progress/);
  assert.match(latched, /TurnPicker\.despawn[\s\S]*_composeCancelToken[\s\S]*_signalBattleEnd\(\)[\s\S]*INTENTS\.ABORT/);
});

console.log(failed ? `FAILED ${failed} (passed ${n})` : `all ${n} passed`);
process.exit(failed ? 1 : 0);
