// An open_action_menu option the chooser cannot pay for is dimmed and cannot be picked; a pick
// that is only being replayed at RESOLVE is never blocked (its price may already be paid).
//     node scripts/battle-director/menu-option-cost.test.mjs
import assert from "node:assert/strict";

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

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

const { applyEffectRow, previewReactionMenu } = await import("./skill-effects.js");

// The shape of Zarg's infusion menu: Cryo 2 IP, Soul 3 IP, plus a free option when asked for.
const ROWS = (menu = {}) => ({
  0: { effect_kind: "open_action_menu", effect_label: "offer", menu_option_refs: "cryo, soul", menu_option_labels: "Cryo|Soul (3 IP)", menu_pick_count: "1", ...menu },
  1: { effect_kind: "chain", effect_label: "cryo", chain_steps: "pay2" },
  2: { effect_kind: "chain", effect_label: "soul", chain_steps: "pay3" },
  3: { effect_kind: "consume_resource", effect_label: "pay2", consume_resource: "ip", consume_amount: "2", target_ref: "self", on_empty: "abort" },
  4: { effect_kind: "consume_resource", effect_label: "pay3", consume_resource: "ip", consume_amount: "3", target_ref: "self", on_empty: "abort" },
});
function stage({ ip, off = 0, menu }) {
  docs.clear();
  const actor = { documentName: "Actor", id: "Z", name: "Zarg", uuid: "Actor.Z", flags: {}, items: [], effects: [], appliedEffects: [], isOwner: true,
    system: { props: { current_ip: ip, max_ip: 10, current_mp: 50, max_mp: 50, current_hp: 50, max_hp: 50, ip_reduction_value: off } },
    getActiveTokens: () => [], getFlag: () => undefined, async update(u) { for (const [k, v] of Object.entries(u)) this.system.props[k.split(".").pop()] = v; } };
  const ae = { documentName: "ActiveEffect", id: "g", uuid: "AE.g", name: "Gadgets", parent: actor, flags: { "fabula-ultima-companion": { reactionConfig: { effect_table: ROWS(menu) } } } };
  docs.set(actor.uuid, actor); docs.set(ae.uuid, ae);
  return actor;
}
const apply = (actor, picks) => previewReactionMenu({ casterActor: actor, candidate: { ref: "offer", carrierUuid: "AE.g", carrierKind: "effect" }, payload: {}, picks });
const outcome = async (o, pick) => { const r = await apply(stage(o), [pick]); return r.cancelled ? "refused" : r.picks[0]; };

for (const [label, o, want] of [
  ["IP 1 with Deep Pockets", { ip: 1, off: 1 }, "refused"],
  ["IP 2 without a discount", { ip: 2 }, "refused"],
  ["IP 2 with Deep Pockets", { ip: 2, off: 1 }, "Soul (3 IP)"],
  ["IP 3 without a discount", { ip: 3 }, "Soul (3 IP)"],
]) test(`Soul, ${label}: ${want}`, async () => assert.equal(await outcome(o, "Soul (3 IP)"), want));

test("the cheaper option stays available when Soul is not", async () => {
  assert.equal(await outcome({ ip: 2 }, "Cryo"), "Cryo");
  assert.equal(await outcome({ ip: 1, off: 1 }, "Cryo"), "Cryo");
});
test("menu_hide_disabled does not hide it: the pick is refused, not swapped for another option", async () => {
  assert.equal(await outcome({ ip: 2, menu: { menu_hide_disabled: true } }, "Soul (3 IP)"), "refused");
});
test("a pick that matches nothing falls back to the first option that can be paid", async () => {
  assert.equal(await outcome({ ip: 2, menu: { menu_option_refs: "soul, cryo", menu_option_labels: "Soul (3 IP)|Cryo" } }, "nonsense"), "Cryo");
});

const resolveCtx = (actor, extra) => ({ reactorActor: actor, payload: {}, resolvedTargets: new Map(), runtimeEffectTable: ROWS(), actionTargetUuids: [], ...extra });
test("RESOLVE replay (apply-click picks) is not blocked by the menu", async () => {
  const r = await applyEffectRow(ROWS()[0], resolveCtx(stage({ ip: 2 }), { menuPicks: ["Soul (3 IP)"] }));
  assert.deepEqual(r.selectedLabels, ["Soul (3 IP)"]);
});
test("RESOLVE replay (pre-card capture) is not blocked by the menu", async () => {
  const r = await applyEffectRow(ROWS()[0], resolveCtx(stage({ ip: 2 }), { capturedMenuPicksByLabel: { offer: ["Soul (3 IP)"] } }));
  assert.deepEqual(r.selectedLabels, ["Soul (3 IP)"]);
});
test("a harness pick at RESOLVE is a first choice: refused", async () => {
  const r = await applyEffectRow(ROWS()[0], resolveCtx(stage({ ip: 2 }), { harnessPicks: ["Soul (3 IP)"] }));
  assert.equal(r.reason, "cancelled");
});

test("a passive auto-pick refuses when nothing is payable (does not take the dimmed option)", async () => {
  const menu = { menu_option_refs: "soul", menu_option_labels: "Soul (3 IP)", skip_when_passive: true };
  const r = await applyEffectRow(ROWS(menu)[0], resolveCtx(stage({ ip: 2 }), { isPassive: true, runtimeEffectTable: ROWS(menu) }));
  assert.equal(r.reason, "cancelled");
});
test("a passive auto-pick still takes the first PAYABLE option", async () => {
  const menu = { skip_when_passive: true, menu_option_refs: "soul, cryo", menu_option_labels: "Soul (3 IP)|Cryo" };
  const r = await applyEffectRow(ROWS(menu)[0], resolveCtx(stage({ ip: 2 }), { isPassive: true, runtimeEffectTable: ROWS(menu) }));
  assert.deepEqual(r.selectedLabels, ["Cryo"]);
});
// A fake remote prompt channel answers the interactive single-pick menu with a fixed LOCAL index.
const answering = (value) => ({ remotePrompt: { channel: { awaitIntent: async () => ({ body: { value } }), broadcastMenuOpen() {}, broadcastMenuClose() {} }, targetUserId: "u1", combatId: null } });
test("interactive single pick: a disabled row returned by the picker is refused", async () => {
  const r = await applyEffectRow(ROWS()[0], resolveCtx(stage({ ip: 2 }), answering(1)));
  assert.equal(r.reason, "cancelled");
});
test("interactive single pick: a payable row returned by the picker is taken", async () => {
  const r = await applyEffectRow(ROWS()[0], resolveCtx(stage({ ip: 2 }), answering(0)));
  assert.deepEqual(r.selectedLabels, ["Cryo"]);
});

// The harness helper, on the REAL previewReactionMenu: an unpayable pick is refused like live, a payable one is stamped.
const { stampMenuPicks } = await import("./_harness-menu-picks.js");
const cand = { ref: "offer", carrierUuid: "AE.g", carrierKind: "effect", carrierName: "Gadgets" };
test("harness helper: an unpayable pick is refused and reported", async () => {
  const r = await stampMenuPicks(cand, ["Soul (3 IP)"], { casterActor: stage({ ip: 2 }), payload: {} });
  assert.deepEqual(r.refused, { candidate: "Gadgets", ref: "offer", picks: ["Soul (3 IP)"] });
});
test("harness helper: a payable pick is stamped from what the menu returned", async () => {
  const r = await stampMenuPicks(cand, ["Soul (3 IP)"], { casterActor: stage({ ip: 3 }), payload: {} });
  assert.equal(r.refused, null); assert.deepEqual(r.candidate.chosenMenuPicks, ["Soul (3 IP)"]);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.stack?.split("\n").slice(0, 4).join("\n    ")); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
