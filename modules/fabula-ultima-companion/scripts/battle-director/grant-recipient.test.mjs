// Recipient-relative grant: TARGET_* in a grant row's amount reads each recipient.
//     node scripts/battle-director/grant-recipient.test.mjs
//
// Part 1 fires a force reaction through firePreAcceptedCandidate (the live path): an enemy
// loses HP, the chain picks the ally with the lowest HP % and heals them. The trigger's
// subject (the enemy) has a very different Max HP, so a wrong read can't pass by luck.
// Part 2 is the amount itself. Part 3 is the action card.
import assert from "node:assert/strict";

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.document = { createElement: el, addEventListener() {}, getElementById: el, querySelector: () => null, head: {}, body: {} };
for (const k of ["PIXI", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST"]) globalThis[k] ??= deep;

const docs = new Map();
const placeables = [];
globalThis.fromUuidSync = (u) => docs.get(u) ?? null;
globalThis.fromUuid = async (u) => docs.get(u) ?? null;
globalThis.foundry = { utils: { fromUuidSync, deepClone: (o) => structuredClone(o), randomID: () => "id", getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), mergeObject: Object.assign } };
globalThis.canvas = { tokens: { placeables } };
globalThis.game = { user: { isGM: true, id: "gm" }, users: [], combat: null, scenes: { contents: [] }, settings: { get: () => undefined }, items: [], actors: [], modules: { get: () => null } };

const { firePreAcceptedCandidate, applyEffectRow, describeGrant, grantReadsRecipient, previewEffectRow } = await import("./skill-effects.js");
const { computeActionProfile, projectProfileToActionResult } = await import("./action-profile.js");

const actors = {};
function creature(id, { hp, max, side = 1, mp = 10, level = 5, effects = [], props = {} }) {
  const a = { documentName: "Actor", id, name: id, uuid: `Actor.${id}`, flags: {}, items: [], effects, appliedEffects: effects,
    system: { props: { current_hp: hp, max_hp: max, current_mp: mp, max_mp: 60, level, ...props } },
    getActiveTokens: () => [{ document: tok }], getFlag: () => undefined, isOwner: true,
    async update(u) { for (const [k, v] of Object.entries(u)) if (k.startsWith("system.props.")) a.system.props[k.slice(13)] = v; } };
  const tok = { documentName: "Token", id: `t${id}`, uuid: `Token.${id}`, name: id, actor: a, disposition: side, flags: {}, getFlag: () => undefined, hidden: false };
  docs.set(a.uuid, a); docs.set(tok.uuid, tok); actors[id] = a;
  placeables.push({ actor: a, document: tok, id: tok.id });
  return a;
}
function stage() {
  docs.clear(); placeables.length = 0;
  creature("Caster", { hp: 90, max: 100 });
  creature("Frail", { hp: 10, max: 210 });       // lowest HP %
  creature("Sturdy", { hp: 60, max: 80 });
  creature("Boss", { hp: 500, max: 9000, side: -1, level: 40 });
}
const hp = (id) => actors[id].system.props.current_hp;
const tokenOf = (id) => docs.get(`Token.${id}`);
const recip = (id) => ({ actorUuid: `Actor.${id}`, tokenUuid: `Token.${id}` });
const trigger = { subjectActorUuid: "Actor.Boss", subjectTokenUuid: "Token.Boss", resource: "hp", subjectSnapshot: { inCrisis: true, effects: [] } };
const pick = { effect_label: "pick", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "exact", count: "1",
  target_filter: "CUR_HP >= 1", target_sort: "lowest_hp_pct", skip_when_passive: true };
const heal = (grant_amount, target_ref = "pick") => ({ effect_label: "heal", effect_kind: "grant", grant_resource: "hp", grant_amount, target_ref });
const chain = { effect_label: "go", effect_kind: "chain", chain_steps: "pick,heal" };

async function fire(rows) {
  const carrier = { documentName: "ActiveEffect", uuid: "AE.carrier", name: "Carrier", parent: actors.Caster, statuses: new Set(),
    flags: { "fabula-ultima-companion": { reactionConfig: {
      reaction_config_table: { 0: { reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_effect_ref: "go" } },
      effect_table: Object.fromEntries(rows.map((r, i) => [i, r])) } } } };
  docs.set(carrier.uuid, carrier);
  return firePreAcceptedCandidate({ director: null, casterActor: actors.Caster, payload: { ...trigger },
    candidate: { ref: "go", carrierKind: "ae", carrierUuid: carrier.uuid, carrierName: "Carrier", rowKey: "0", mode: "force" } });
}

// ── 1. the live path ─────────────────────────────────────────────────────────
test("force reaction -> targeting row -> grant: 3% of the RECIPIENT's Max HP", async () => {
  stage();
  const r = await fire([chain, pick, heal("ceil(TARGET_MAX_HP * 0.03)")]);
  assert.equal(r.ok, true);
  assert.equal(hp("Frail"), 10 + 7, "ceil(210 * 0.03) = 7; the Boss would give 270, the caster 3");
  assert.deepEqual([hp("Caster"), hp("Sturdy"), hp("Boss")], [90, 60, 500]);
});

test("the caster can be the one picked", async () => {
  stage(); actors.Caster.system.props.current_hp = 1;
  await fire([chain, pick, heal("ceil(TARGET_MAX_HP * 0.03)")]);
  assert.equal(hp("Caster"), 1 + 3);
});

test("several recipients in one row: each reads their own sheet", async () => {
  stage();
  await fire([chain, { ...pick, mode: "all", count: "", target_sort: "" }, heal("ceil(TARGET_MAX_HP * 0.03)")]);
  assert.deepEqual([hp("Caster"), hp("Frail"), hp("Sturdy"), hp("Boss")], [93, 17, 63, 500]);
});

test("a drain, and a recipient whose amount is 0", async () => {
  stage();
  const ctx = () => ({ reactorActor: actors.Caster, payload: { ...trigger }, resolvedTargets: new Map([["both", { ok: true, tokens: [tokenOf("Frail"), tokenOf("Sturdy")] }]]) });
  await applyEffectRow(heal("0 - floor(TARGET_MAX_HP / 20)", "both"), ctx());
  assert.deepEqual([hp("Frail"), hp("Sturdy")], [0, 56]);
  stage();
  const r = await applyEffectRow(heal("(TARGET_MAX_HP > 100) * 5", "both"), ctx());
  assert.deepEqual([hp("Frail"), hp("Sturdy")], [15, 60]);
  assert.equal(r.applied.length, 1);
  const none = await applyEffectRow(heal("TARGET_MAX_HP * 0", "both"), ctx());
  assert.equal(none.reason, "zero-amount");
});

test("ordinary rows keep reading the caster", async () => {
  stage();
  await fire([chain, pick, heal("ceil(MAX_HP * 0.05) + CASTER_LEVEL")]);
  assert.equal(hp("Frail"), 10 + 5 + 5);
});

// ── 2. the amount ────────────────────────────────────────────────────────────
test("which rows count as recipient-relative", () => {
  const yes = (f, ref) => grantReadsRecipient(heal(f, ref));
  assert.equal(yes("ceil(TARGET_MAX_HP * 0.03)"), true);
  assert.equal(yes("10 + 5*TARGET_AE_COUNT_BURN", "hit_action_targets"), true);
  assert.equal(yes("TARGET_MAX_HP", "self"), false);
  for (const f of ["20", "SL * 10", "2 * ACTION_TARGETS_MAX_HP", "10 / ACTION_TARGET_COUNT", "ANY_TARGET_HAS_MY_FOCUS * 2", "5 * TARGET_WAS_IN_CRISIS", ""]) assert.equal(yes(f), false, f);
});

test("only TARGET_* moves to the recipient; the rest of the formula does not", () => {
  stage();
  const ctx = { reactorActor: actors.Caster, payload: { ...trigger } };
  const amt = (f, r, ref) => describeGrant(heal(f, ref), ctx, r).amount;
  assert.equal(amt("TARGET_MAX_HP + MAX_HP", recip("Frail")), 310);
  assert.equal(amt("TARGET_LEVEL * 100 + CASTER_LEVEL", recip("Sturdy")), 505);
  assert.equal(amt("TARGET_MAX_HP + 1000 * TARGET_WAS_IN_CRISIS", recip("Frail")), 1210, "the event snapshot stays the trigger's");
  assert.equal(amt("TARGET_MAX_HP", recip("Caster"), "self"), 9000, "a self row still reads the trigger's subject");
});

// ── 3. the card ──────────────────────────────────────────────────────────────
const target = (id) => ({ ...recip(id), name: id, disposition: 1 });
const caster = { actorUuid: "Actor.Caster", tokenUuid: "Token.Caster", name: "Caster", disposition: 1 };
async function card(row, ids) {
  const view = { kind: "Skill", effect_table: { 0: row }, fire_points: { on_activate_effect_ref: "heal" } };
  const ar = { kind: "Skill", attackerActorRef: "Actor.Caster" };
  const targets = ids.map(target);
  const profile = await computeActionProfile({ view, ar, attacker: caster, liveAttacker: actors.Caster, targets, dice: null });
  return { profile, flat: projectProfileToActionResult(profile) };
}
const rowsOf = (c) => Object.fromEntries(c.flat.perTargetResults.map((r) => [r.name, r.grantAmount]));

test("card rows = applied amounts, with recipients that differ", async () => {
  stage();
  const row = heal("ceil(TARGET_MAX_HP * 0.1)", "action_targets");
  const c = await card(row, ["Frail", "Sturdy"]);
  assert.deepEqual(rowsOf(c), { Frail: 21, Sturdy: 8 });
  assert.equal(c.flat.damage.finalIfHit, 21);
  assert.deepEqual(c.flat.damage.amountRange, { min: 8, max: 21 });
  const before = { Frail: hp("Frail"), Sturdy: hp("Sturdy") };
  await applyEffectRow(row, { reactorActor: actors.Caster, payload: {}, actionResult: c.flat,
    resolvedTargets: new Map([["action_targets", { ok: true, tokens: [tokenOf("Frail"), tokenOf("Sturdy")] }]]) });
  assert.deepEqual({ Frail: hp("Frail") - before.Frail, Sturdy: hp("Sturdy") - before.Sturdy }, rowsOf(c));
});

test("a card boost still lands on a recipient whose own amount is 0", async () => {
  stage();
  const row = heal("(TARGET_MAX_HP > 100) * 20", "action_targets");
  const c = await card(row, ["Frail", "Sturdy"]);
  assert.deepEqual(rowsOf(c), { Frail: 20, Sturdy: 0 });
  const boosted = { ...c.flat, perTargetResults: c.flat.perTargetResults.map((r) => (r.name === "Sturdy" ? { ...r, grantAmount: 6 } : r)) };
  await applyEffectRow(row, { reactorActor: actors.Caster, payload: {}, actionResult: boosted,
    resolvedTargets: new Map([["action_targets", { ok: true, tokens: [tokenOf("Frail"), tokenOf("Sturdy")] }]]) });
  assert.deepEqual([hp("Frail"), hp("Sturdy")], [30, 66]);
});

test("card headline: one target prints one number; an ordinary row is unchanged", async () => {
  stage();
  const one = await card(heal("ceil(TARGET_MAX_HP * 0.1)", "action_targets"), ["Sturdy"]);
  assert.equal(one.flat.damage.finalIfHit, 8);
  assert.equal(one.flat.damage.amountRange, undefined);
  const plain = await card(heal("30", "action_targets"), ["Frail", "Sturdy"]);
  assert.deepEqual(rowsOf(plain), { Frail: 30, Sturdy: 30 });
  assert.equal(plain.flat.damage.finalIfHit, 30);
  assert.equal(plain.flat.damage.amountRange, undefined);
});

test("effect preview never prints the trigger subject's number", () => {
  stage();
  const row = heal("ceil(TARGET_MAX_HP * 0.1)");
  const ctx = { liveAttacker: actors.Caster, payload: { ...trigger } };
  assert.equal(previewEffectRow(row, ctx).value, row.grant_amount, "recipient not known yet");
  assert.equal(previewEffectRow(row, { ...ctx, recipients: [recip("Sturdy")] }).value, 8);
  assert.equal(previewEffectRow(row, { ...ctx, recipients: [recip("Sturdy"), recip("Frail")] }).value, row.grant_amount);
  assert.equal(previewEffectRow(heal("30"), ctx).value, 30);
});

// One at a time (they share the stage). Explicit exit: the chain's cosmetics leave timers running.
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.message); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
