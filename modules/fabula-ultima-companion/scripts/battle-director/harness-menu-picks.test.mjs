// stampMenuPicks (the harness's way of giving a candidate its menu picks) with a stubbed previewReactionMenu.
//     node scripts/battle-director/harness-menu-picks.test.mjs
import assert from "node:assert/strict";
import { stampMenuPicks } from "./_harness-menu-picks.js";

const cand = { ref: "offer", carrierName: "Gadgets", carrierUuid: "AE.g", carrierKind: "effect" };
const stub = (res) => { const calls = []; const fn = async (a) => { calls.push(a); return res; }; fn.calls = calls; return fn; };

// Enough of Foundry to load skill-effects.js in plain node (same stubs as menu-option-cost.test.mjs).
const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.document = { createElement: el, addEventListener() {}, getElementById: el, querySelector: () => null, head: {}, body: {} };
for (const k of ["PIXI", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST"]) globalThis[k] ??= deep;
const docs = new Map();
globalThis.fromUuidSync = (u) => docs.get(u) ?? null;
globalThis.fromUuid = async (u) => docs.get(u) ?? null;
globalThis.foundry = { utils: { fromUuidSync, deepClone: (o) => structuredClone(o), randomID: () => "id", getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), mergeObject: Object.assign } };
globalThis.canvas = { tokens: { placeables: [] } };
globalThis.game = { user: { isGM: true, id: "gm" }, users: [], combat: null, scenes: { contents: [] }, settings: { get: () => undefined }, items: [], actors: [], modules: { get: () => null } };
globalThis.FUCompanion = { api: {} };
let windows = 0;
globalThis.ONI = { CheckRequester: { rollCost: async () => { windows++; return { total: 7, rolls: [7] }; } }, Dice: { roll: async () => ({ total: 2, rolls: [2] }) } };
const E = await import("./skill-effects.js");
const NUM = { effect_kind: "prompt_number", effect_label: "num", prompt_var: "amt", prompt_min: "10", prompt_max: "50", prompt_step: "10" };
async function stage() {
  windows = 0; docs.clear();
  const actor = { documentName: "Actor", id: "Z", name: "Zarg", uuid: "Actor.Z", flags: {}, items: [], effects: [], appliedEffects: [], isOwner: true,
    system: { props: { current_mp: 50, max_mp: 50, current_hp: 50, max_hp: 50 } }, getActiveTokens: () => [], getFlag: () => undefined };
  docs.set(actor.uuid, actor);
  docs.set("AE.g", { documentName: "ActiveEffect", id: "g", uuid: "AE.g", name: "Cataclysm", parent: actor, flags: { "fabula-ultima-companion": { reactionConfig: { effect_table: {
    0: NUM, 1: { effect_kind: "roll_dice", effect_label: "roll", prompt_var: "cost", dice_count: "1", dice_faces: "8", roll_interactive: true } } } } } });
  return { actor, payload: { trigger: "t" }, c: (ref) => ({ ref, carrierUuid: "AE.g", carrierKind: "effect", carrierName: "Cataclysm" }) };
}
const replay = (actor, row, payload, harnessNumbers) => E.applyEffectRow(row, { reactorActor: actor, payload, harnessNumbers, isPassive: true, resolvedTargets: new Map() });

const tests = [
  ["no picks: the candidate is returned untouched and nothing is asked", async () => {
    const p = stub({ cancelled: true });
    const r = await stampMenuPicks(cand, null, { previewReactionMenu: p });
    assert.equal(r.candidate, cand); assert.equal(r.refused, null); assert.equal(p.calls.length, 0);
  }],
  ["picks go through previewReactionMenu and the RETURNED picks are stamped", async () => {
    const p = stub({ cancelled: false, hasMenu: true, picks: ["Cryo"] });
    const r = await stampMenuPicks(cand, ["cryo"], { casterActor: { id: "Z" }, previewReactionMenu: p });
    assert.deepEqual(r.candidate.chosenMenuPicks, ["Cryo"]); assert.equal(r.refused, null);
    assert.deepEqual(p.calls[0].picks, ["cryo"]); assert.equal(cand.chosenMenuPicks, undefined);
  }],
  ["a cancelled preview is a visible refusal: not applied, candidate name + picks reported", async () => {
    const r = await stampMenuPicks(cand, ["Soul (3 IP)"], { previewReactionMenu: stub({ cancelled: true, picks: [] }) });
    assert.deepEqual(r.refused, { candidate: "Gadgets", ref: "offer", picks: ["Soul (3 IP)"] });
    assert.equal(r.candidate.chosenMenuPicks, undefined);
  }],
  ["a chain with no menu keeps the requested picks (old behaviour)", async () => {
    const r = await stampMenuPicks(cand, ["x"], { previewReactionMenu: stub({ cancelled: false, hasMenu: false, picks: [] }) });
    assert.deepEqual(r.candidate.chosenMenuPicks, ["x"]);
  }],
  ["numbers are handed to the preview; none given is still a non-null map (no roll window)", async () => {
    const p = stub({ cancelled: false, hasMenu: true, picks: [] });
    await stampMenuPicks(cand, ["x"], { previewReactionMenu: p, harnessNumbers: { amt: 20 } });
    await stampMenuPicks(cand, ["x"], { previewReactionMenu: p });
    assert.deepEqual(p.calls.map((c) => c.harnessNumbers), [{ amt: 20 }, {}]);
  }],
  // ── the real previewReactionMenu ──
  ["real engine: the number handed in is stored (not the default) and RESOLVE reuses it", async () => {
    const { actor, c, payload } = await stage();
    const r = await stampMenuPicks(c("num"), ["-"], { casterActor: actor, payload, harnessNumbers: { amt: 20 } });
    assert.equal(r.refused, null);
    assert.equal(r.candidate.payloadAtFire._chainVars.amt, 20);
    const again = await replay(actor, NUM, r.candidate.payloadAtFire, { amt: 40 });
    assert.equal(again.value, 20);
  }],
  ["real engine: no number handed in takes the row's default, opens no dialog, and leaves no flag behind", async () => {
    const { actor, c, payload } = await stage();
    let dialogs = 0; globalThis.Dialog = class { constructor() { dialogs++; } render() { return this; } };
    try {
      const r = await Promise.race([stampMenuPicks(c("num"), ["-"], { casterActor: actor, payload }), new Promise((s) => setTimeout(() => s("hung"), 1000))]);
      assert.notEqual(r, "hung"); assert.equal(dialogs, 0);
      assert.equal(r.candidate.payloadAtFire._chainVars.amt, 50);
      assert.equal("__FU_HARNESS_HEADLESS__" in globalThis, false);
    } finally { delete globalThis.Dialog; }
  }],
  ["real engine: candidates sharing one payload do not inherit each other's number", async () => {
    const { actor, c, payload } = await stage();
    const a = await stampMenuPicks(c("num"), ["-"], { casterActor: actor, payload, harnessNumbers: { amt: 20 } });
    const b = await stampMenuPicks(c("num"), ["-"], { casterActor: actor, payload, harnessNumbers: { amt: 30 } });
    assert.deepEqual([a, b].map((x) => x.candidate.payloadAtFire._chainVars.amt), [20, 30]);
    assert.equal(payload._chainVars, undefined);
  }],
  ["real engine: an interactive roll takes the number handed in, and never opens the roll window", async () => {
    const { actor, c, payload } = await stage();
    const r = await stampMenuPicks(c("roll"), ["-"], { casterActor: actor, payload, harnessNumbers: { cost: 5 } });
    assert.equal(r.candidate.payloadAtFire._chainVars.cost, 5);
    const n = await stampMenuPicks(c("roll"), ["-"], { casterActor: actor, payload });
    assert.equal(n.candidate.payloadAtFire._chainVars.cost, 2);   // the silent ONI.Dice roll
    assert.equal(windows, 0);
  }],
  ["real engine: live play (no harnessNumbers) still opens the roll window", async () => {
    const { actor, c } = await stage();
    const payload = {};
    await E.previewReactionMenu({ casterActor: actor, candidate: c("roll"), payload });
    assert.equal(windows, 1); assert.equal(payload._chainVars.cost, 7);
  }],
];
let failed = 0;
for (const [name, fn] of tests) { try { await fn(); console.log("  ok", name); } catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.message); } }
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
