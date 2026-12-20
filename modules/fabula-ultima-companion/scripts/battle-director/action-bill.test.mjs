// Before RESOLVE an add-on is payable only when the whole bill fits: the action's own cost, the add-ons
// already applied and this one, compared in the resources this one raises (card-mutations actionBill / gateAddOn).
//     node scripts/battle-director/action-bill.test.mjs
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

const { actionBill, gateAddOn, gateCardAddOns, applyTargetSetMutation } = await import("./card-mutations.js");
const { analyzeChainCost, previewReactionMenu, applyEffectRow } = await import("./skill-effects.js");

// ── Fixtures ────────────────────────────────────────────────────────────────
const table = (...rows) => Object.fromEntries(rows.map((r, i) => [i, r]));
const pay = (label, amount, resource = "mp", extra = {}) => ({ effect_kind: "consume_resource", effect_label: label, consume_resource: resource, consume_amount: String(amount), target_ref: "self", on_empty: "abort", ...extra });
const cost = (label, amount, op = "add", resource = "mp") => ({ effect_kind: "adjust_cost", effect_label: label, cost_resource: resource, cost_operation: op, cost_amount: String(amount) });
const chain = (label, ...steps) => ({ effect_kind: "chain", effect_label: label, chain_steps: steps.join(", ") });
const actorOf = (id, props) => {
  const a = { documentName: "Actor", id, name: id, uuid: `Actor.${id}`, flags: {}, items: [], effects: [], appliedEffects: [], isOwner: true,
    system: { props: { current_mp: 50, max_mp: 50, current_hp: 50, max_hp: 50, current_ip: 6, max_ip: 6, ...props } },
    getActiveTokens: () => [], getFlag: () => undefined, async update() {} };
  docs.set(a.uuid, a); return a;
};
const item = (name, rows, owner, props = {}) => {
  const i = { documentName: "Item", id: name, name, uuid: `Item.${name}`, parent: owner, flags: {}, effects: [], getFlag: () => undefined,
    system: { props: { effect_table: rows, level: 1, ...props } } };
  docs.set(i.uuid, i); return i;
};
const addOn = (name, rows, owner, extra = {}) => {
  const i = item(name, rows, owner);
  return { rowKey: "0", ref: rows[0].effect_label, carrierUuid: i.uuid, carrierKind: "item", carrierName: name, mode: "ask", available: true, payloadAtFire: {}, ...extra };
};
// The shape of Keren's gift: a menu, every option opens with the same 5 MP price.
const gift = (owner, extra) => addOn("Gift", table(
  { effect_kind: "open_action_menu", effect_label: "offer", menu_option_refs: "poison, ice", menu_option_labels: "Poison|Ice", menu_pick_count: "1" },
  chain("poison", "gift_pay"), chain("ice", "gift_pay"), pay("gift_pay", 5)), owner, extra);
const arOf = (actor, extra = {}) => ({ kind: "Skill", skillType: "Spell", attackerActorRef: actor.uuid, attacker: { actorUuid: actor.uuid, tokenUuid: "T.1" }, costSerialized: {}, targets: [], perTargetResults: [], round: 1, ...extra });
const stage = (mp, extra, props) => { docs.clear(); const actor = actorOf("Keren", { current_mp: mp, ...props }); return { actor, ar: arOf(actor, extra) }; };
const payable = async (a) => (await gateAddOn(a)).ok;

// ── The bill ────────────────────────────────────────────────────────────────
test("native cost + stored override + an applied surcharge + an applied spend", async () => {
  const { actor, ar } = stage(50, { costSerialized: { mp: 20 }, costOverride: { mp: -4, _parts: [{ source: "x", label: "old", resource: "mp", amount: -4 }] } });
  const bill = await actionBill({ ar, actor, accepted: [addOn("Lead", table(cost("fml", 10)), actor), addOn("Spend", table(pay("p", 5)), actor)] });
  assert.equal(bill.mp, 31);
});
test("a free cast owes nothing for itself or its surcharges, only what its add-ons spend", async () => {
  const { actor, ar } = stage(50, { costSerialized: { mp: 20 } });
  const accepted = [addOn("Lead", table(cost("fml", 10)), actor), addOn("Spend", table(pay("p", 5)), actor)];
  assert.equal((await actionBill({ ar, actor, accepted, freeCast: true })).mp, 5);
});
test("a released Cast owes only what was added since it was paid", async () => {
  const { actor, ar } = stage(50, { costSerialized: { mp: 20 }, castRelease: { paid: { mp: 20 } } });
  assert.equal((await actionBill({ ar, actor })).mp, 0);
  assert.equal((await actionBill({ ar, actor, accepted: [addOn("Lead", table(cost("fml", 10)), actor)] })).mp, 10);
});
test("MP paid as HP: the gift needs only its own MP", async () => {
  const { actor, ar } = stage(5, { costSerialized: { hp: 20 } });
  assert.equal(await payable({ ar, actor, cand: gift(actor) }), true);
  actor.system.props.current_mp = 4;
  assert.equal((await gateAddOn({ ar, actor, cand: gift(actor) })).badge, "Low MP");
});

// ── Native cost (Detonate) and in-chain cost (Strike) ───────────────────────
for (const [mp, want] of [[24, false], [25, true]]) test(`20 MP spell + 5 MP gift at ${mp} MP: ${want ? "payable" : "Low MP"}`, async () => {
  const { actor, ar } = stage(mp, { costSerialized: { mp: 20 } });
  const g = await gateAddOn({ ar, actor, cand: gift(actor) });
  assert.deepEqual([g.ok, g.badge], want ? [true, null] : [false, "Low MP"]);
});
const strike = (actor) => item("Strike", table(chain("cast", "cps_self", "cps_cost", "pick"),
  { effect_kind: "targeting", effect_label: "cps_self", candidate_source: "self" }, pay("cps_cost", 10, "mp", { target_ref: "cps_self" }),
  { effect_kind: "open_action_menu", effect_label: "pick", menu_option_refs: "plain, dear", menu_option_labels: "Plain|Dear" },
  chain("plain"), pay("dear", 3)), actor, { on_activate_effect_ref: "cast", skill_type: "Spell" });
for (const [mp, want] of [[14, false], [15, true]]) test(`10 MP inside the chain (self by label) + gift at ${mp} MP: ${want ? "payable" : "Low MP"}`, async () => {
  const { actor, ar } = stage(mp); ar.skillUuid = strike(actor).uuid;
  assert.equal((await actionBill({ ar, actor })).mp, 10);
  assert.equal(await payable({ ar, actor, cand: gift(actor) }), want);
});
test("in-chain: a captured menu pick is priced, a skipped row (failed condition) is not", async () => {
  const { actor, ar } = stage(50); const s = strike(actor); ar.skillUuid = s.uuid;
  assert.equal((await actionBill({ ar: { ...ar, preActivateMenuPicks: { pick: ["Dear"] } }, actor })).mp, 13);
  s.system.props.effect_table[2].condition_formula = "0";
  assert.equal((await actionBill({ ar, actor })).mp ?? 0, 0);
});
test("in-chain: a discount lowers the skill's own price", async () => {
  const { actor, ar } = stage(50); ar.skillUuid = strike(actor).uuid;
  assert.equal((await actionBill({ ar, actor, accepted: [addOn("Focus", table(cost("d", -4)), actor)] })).mp, 6);
});

// ── Several add-ons, other creatures, other resources ───────────────────────
test("the second add-on counts the first", async () => {
  const { actor, ar } = stage(30, { costSerialized: { mp: 20 } });
  const one = addOn("One", table(pay("a", 10)), actor), two = gift(actor);
  assert.equal(await payable({ ar, actor, cand: two }), true);
  assert.equal(await payable({ ar, actor, accepted: [one], cand: two }), false);
  assert.equal(await payable({ ar, actor, accepted: [one], cand: one }), true, "a candidate is never counted twice");
});
test("another creature reacting pays only its own add-ons", async () => {
  const { actor, ar } = stage(50, { costSerialized: { mp: 20 } });
  const ally = actorOf("Ally", { current_mp: 10 });
  const mine = addOn("Protect", table(pay("p", 10)), ally, { reactorActorUuid: ally.uuid });
  assert.deepEqual(await actionBill({ ar, actor: ally, accepted: [addOn("Big", table(pay("b", 40)), actor)] }), {});
  assert.equal(await payable({ ar, actor: ally, accepted: [addOn("Big", table(pay("b", 40)), actor)], cand: mine }), true);
  assert.equal((await actionBill({ ar, actor, accepted: [mine] })).mp, 20, "nor is it on the caster's bill");
});
test("only the resources the add-on raises are compared", async () => {
  const { actor, ar } = stage(5, { costSerialized: { mp: 20 } });   // the caster is already short of MP
  assert.equal(await payable({ ar, actor, cand: addOn("IP", table(pay("i", 2, "ip")), actor) }), true);
});
test("an add-on that hit nobody is not billed", async () => {
  const { actor, ar } = stage(50);
  assert.deepEqual(await actionBill({ ar, actor, accepted: [addOn("Rider", table(pay("r", 5)), actor, { appliesToTargetUuids: [] })] }), {});
});
test("a drain never gates", async () => {
  const { actor, ar } = stage(0, { costSerialized: { mp: 20 } });
  assert.equal(await payable({ ar, actor, cand: addOn("Curse", table(pay("c", 10, "mp", { on_empty: "drain" })), actor) }), true);
});
test("a menu is payable when any option is", async () => {
  const { actor, ar } = stage(22, { costSerialized: { mp: 20 } });
  const menu = (refs) => addOn("Menu", table({ effect_kind: "open_action_menu", effect_label: "m", menu_option_refs: refs, menu_option_labels: "A|B" }, pay("big", 10), pay("small", 2)), actor);
  assert.equal(await payable({ ar, actor, cand: menu("big, small") }), true);
  assert.equal(await payable({ ar, actor, cand: menu("big") }), false);
  assert.equal(await payable({ ar, actor, cand: { ...menu("big, small"), chosenMenuPicks: ["A"] } }), false, "once answered, the picked option is the price");
});

// ── CONFIRM: discount first, forced rows, the parked mark ───────────────────
test("the discount counts before the gift is judged (no false Low MP)", async () => {
  const { actor, ar } = stage(21, { costSerialized: { mp: 20 } });
  const focus = addOn("Focus", table(cost("d", -4)), actor, { mode: "on" });
  const a = gift(actor); await gateCardAddOns({ ar, cands: [a, focus], attackerActor: actor });
  assert.deepEqual([a.available, focus.available], [true, true]);
  actor.system.props.current_mp = 20;
  const b = gift(actor); await gateCardAddOns({ ar, cands: [b, focus], attackerActor: actor });
  assert.deepEqual([b.available, b.unavailableKind, b.unavailableReason], [false, "bill", "Low MP"]);
});
test("a halving and a waive are counted too", async () => {
  const { actor, ar } = stage(15, { costSerialized: { mp: 20 } });
  const lead = addOn("Lead", table(cost("fml", 10)), actor);
  assert.equal(await payable({ ar, actor, cand: lead }), false);
  assert.equal(await payable({ ar, actor, accepted: [addOn("Half", table(cost("h", 0.5, "multiply")), actor)], cand: lead }), true);
  assert.equal(await payable({ ar, actor, accepted: [addOn("Waive", table(cost("w", 50, "subtract")), actor)], cand: lead }), true);
});
test("a forced surcharge is never refused, and what it costs counts for the rest", async () => {
  const { actor, ar } = stage(24, { costSerialized: { mp: 20 } });
  const tax = addOn("Tax", table(cost("t", 10)), actor, { mode: "force" }), auto = addOn("Auto", table(pay("a", 4)), actor, { mode: "on" });
  await gateCardAddOns({ ar, cands: [auto, tax], attackerActor: actor });
  assert.deepEqual([tax.available, auto.available], [true, false]);
});

// ── The last guard (card preview + CONFIRM commit) ──────────────────────────
test("an applied add-on the bill has outgrown is dropped with its reason, the earlier one stays", async () => {
  const { actor, ar } = stage(26, { costSerialized: { mp: 20 } });
  const one = addOn("One", table(pay("a", 5)), actor), two = addOn("Two", table(pay("b", 5)), actor);
  const r = await applyTargetSetMutation({ ar, accepted: [one, two], attackerActor: actor });
  assert.deepEqual(r.acceptedAfterGm.map((c) => c.carrierName), ["One"]);
  assert.deepEqual(r.gmDroppedReactions.map((c) => [c.carrierName, c.dropReason]), [["Two", "Low MP"]]);
  actor.system.props.current_mp = 30;
  const again = await applyTargetSetMutation({ ar, accepted: [one, two], attackerActor: actor });
  assert.equal(again.acceptedAfterGm.length, 2); assert.equal(two.dropReason, null);
});

// ── Menus and the chain walk ────────────────────────────────────────────────
const nested = table(
  { effect_kind: "open_action_menu", effect_label: "outer", menu_option_refs: "inner", menu_option_labels: "Inner" },
  { effect_kind: "open_action_menu", effect_label: "inner", menu_option_refs: "leaf", menu_option_labels: "Leaf" }, pay("leaf", 5));
test("reserved (and the payload) reach a nested menu", async () => {
  const { actor } = stage(10);
  assert.equal(analyzeChainCost(nested, "outer", actor).sufficient, true);
  assert.equal(analyzeChainCost(nested, "outer", actor, null, {}, { reserved: { mp: 6 } }).badge, "Low MP");
  nested[2].consume_amount = "ACTION_COST_MP";
  assert.equal(analyzeChainCost(nested, "outer", actor, null, { costMp: 11 }).badge, "Low MP");
});
test("reserved only matters in the resources the chain spends", async () => {
  const { actor } = stage(10);
  assert.equal(analyzeChainCost(table(pay("i", 2, "ip")), "i", actor, null, {}, { reserved: { mp: 99 } }).sufficient, true);
});
test("a cost aimed at oneself through a label is seen; one aimed at the targets is not", async () => {
  const { actor } = stage(5);
  const t = (src) => table(pay("c", 10, "mp", { target_ref: "who" }), { effect_kind: "targeting", effect_label: "who", candidate_source: src });
  assert.equal(analyzeChainCost(t("self"), "c", actor).badge, "Low MP");
  assert.equal(analyzeChainCost(t("combat"), "c", actor).sufficient, true);
});
test("the gift menu refuses a pick that does not fit the bill", async () => {
  const { actor, ar } = stage(14); ar.skillUuid = strike(actor).uuid;
  const c = gift(actor), run = async () => previewReactionMenu({ casterActor: actor, candidate: c, payload: {}, picks: ["Poison"], reserved: await actionBill({ ar, actor }) });
  assert.equal((await run()).cancelled, true);
  actor.system.props.current_mp = 15;
  assert.deepEqual((await run()).picks, ["Poison"]);
});
test("a replay at RESOLVE is never blocked, whatever is reserved", async () => {
  const { actor } = stage(0); const c = gift(actor), rows = docs.get(c.carrierUuid).system.props.effect_table;
  const r = await applyEffectRow(rows[0], { reactorActor: actor, payload: {}, resolvedTargets: new Map(), runtimeEffectTable: rows, actionTargetUuids: [], menuPicks: ["Poison"], costReserved: { mp: 99 } });
  assert.deepEqual(r.selectedLabels, ["Poison"]);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.stack?.split("\n").slice(0, 4).join("\n    ")); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
