// apply_ae drawing from a pool (ae_name_pool / ae_name_pool_alt / ae_pool_tag) announces
// creature_status_applied for what really landed, like a row with one fixed template.
//     node scripts/battle-director/pool-status-events.test.mjs
//
// Part 1 checks the events of a real draw. Part 2 runs each suppression case twice, once as a
// fixed-template row and once as a pool of that one name: the events must be the same.
import assert from "node:assert/strict";

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const deep = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : deep), apply: () => deep, construct: () => deep });
const el = () => ({ style: {}, addEventListener() {}, getContext: () => deep, width: 0, height: 0 });
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.document = { createElement: el, addEventListener() {}, getElementById: el, querySelector: () => null, head: {}, body: {} };
for (const k of ["PIXI", "ui", "CONFIG", "Handlebars", "Actor", "Item", "ChatMessage", "Roll", "CONST"]) globalThis[k] ??= deep;

const NS = "fabula-ultima-companion";
const docs = new Map();
const placeables = [];
globalThis.fromUuidSync = (u) => docs.get(u) ?? null;
globalThis.fromUuid = async (u) => docs.get(u) ?? null;
globalThis.foundry = { utils: { fromUuidSync, deepClone: (o) => structuredClone(o), randomID: () => "id", getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), mergeObject: Object.assign } };
globalThis.canvas = { tokens: { placeables } };
globalThis.game = { user: { isGM: true, id: "gm" }, users: [], combat: null, scenes: { contents: [] }, settings: { get: () => undefined }, items: [], actors: [], modules: { get: () => null } };
let immune = new Set();   // "<actor>|<status>"
globalThis.FUCompanion = { api: { conditionAffinity: { getConditionAffinity: (a, { name }) => (immune.has(`${a.id}|${name}`) ? "IM" : null) } } };

const { applyEffectRow, beginChainAeCoalesce, endChainAeCoalesce, setChainAeOwner } = await import("./skill-effects.js");

const tpl = (name, { statuses = [`st-${name}`], tags = ["debuff"], flags = {} } = {}) => {
  const data = { name, statuses, system: { tags }, changes: [], flags: { [NS]: { charges: 3, ...flags } }, duration: {} };
  return { ...data, id: name, toObject: () => structuredClone(data) };
};
const LIBRARY = [tpl("Slow", { tags: ["debuff", "slow"] }), tpl("Weak"), tpl("Dazed"), tpl("Stunned", { flags: { noReapply: true } }),
  tpl("Grounded", { statuses: [] }), tpl("Crisis"), tpl("Swift", { tags: ["buff"] })];

let seq = 0;
const actors = {};
function creature(id, carries = []) {
  const effects = [];
  const a = { documentName: "Actor", id, name: id, uuid: `Actor.${id}`, flags: {}, items: [], effects, appliedEffects: effects,
    system: { props: { current_hp: 50, max_hp: 50, current_mp: 10, max_mp: 60, level: id === "Caster" ? 20 : 5 } },
    getActiveTokens: () => [{ document: tok }], getFlag: () => undefined, isOwner: true, async update() {},
    async createEmbeddedDocuments(_, list) { return list.map((d) => add(d)); },
    async deleteEmbeddedDocuments(_, ids) { for (const i of ids) drop(i); } };
  const drop = (i) => { const n = effects.findIndex((e) => e.id === i); if (n >= 0) effects.splice(n, 1); };
  const add = (d) => {
    const e = { ...structuredClone(d), id: `e${++seq}`, parent: a, statuses: new Set(d.statuses ?? []) };
    e.uuid = `${a.uuid}.ActiveEffect.${e.id}`;
    e.delete = async () => drop(e.id);
    e.update = async (u) => { for (const [k, v] of Object.entries(u)) if (!k.includes(".")) e[k] = k === "statuses" ? new Set(v) : structuredClone(v); };
    effects.push(e);
    return e;
  };
  const tok = { documentName: "Token", id: `t${id}`, uuid: `Token.${id}`, name: id, actor: a, disposition: id === "Caster" ? 1 : -1, flags: {}, getFlag: () => undefined, hidden: false };
  docs.set(a.uuid, a); docs.set(tok.uuid, tok); actors[id] = a;
  placeables.push({ actor: a, document: tok, id: tok.id });
  for (const n of carries) add(LIBRARY.find((t) => t.name === n).toObject());
  return a;
}
function stage(carries = {}) {
  docs.clear(); placeables.length = 0; immune = new Set();
  game.items = [{ type: "activeEffectContainer", name: "Debuff", effects: LIBRARY }];
  for (const id of ["Caster", "A", "B", "C"]) creature(id, carries[id]);
}
const director = () => ({ state: "RESOLVE", ctx: { actionResult: { _instanceId: "act1" } } });

// Run one apply_ae row on `targets`; rolls feed Math.random in order. Returns the result + the events.
async function run(row, targets, { rolls = [], payload = {}, dir = director() } = {}) {
  const ctx = { director: dir, reactorActor: actors.Caster, reactorToken: docs.get("Token.Caster"), payload,
    skill: { name: "Roar", uuid: "Item.roar", effects: [] },
    resolvedTargets: new Map([["hits", { ok: true, tokens: targets.map((t) => docs.get(`Token.${t}`)) }]]) };
  const real = Math.random; const queue = [...rolls];
  Math.random = () => (queue.length ? queue.shift() : 0);
  let result;
  try { result = await applyEffectRow({ effect_label: "r", effect_kind: "apply_ae", target_ref: "hits", ...row }, ctx); }
  finally { Math.random = real; }
  const events = (dir.ctx?._postResolveTriggers ?? []).filter((t) => t.trigger === "creature_status_applied");
  return { result, events, who: events.map((e) => `${e.casterActor.id}:${e.payload.status}`) };
}
const names = (id) => [...actors[id].effects].map((e) => e.name);

// ── 1. a real draw ───────────────────────────────────────────────────────────
test("each target's event carries the effect drawn for that target", async () => {
  stage();
  const { events, who } = await run({ ae_name_pool: "Slow|Weak|Dazed" }, ["A", "B", "C"], { rolls: [0.9, 0, 0.5] });
  assert.deepEqual([names("A"), names("B"), names("C")], [["Dazed"], ["Slow"], ["Weak"]]);
  assert.deepEqual(who, ["A:Dazed", "B:Slow", "C:Weak"]);
  const p = events[1].payload;
  assert.deepEqual(p.statusTags, ["debuff", "slow"]);
  assert.equal(p.sourceSkillName, "Roar");
  assert.equal(p.causeActorUuid, "Actor.Caster"); assert.equal(p.causeTokenUuid, "Token.Caster");
  assert.equal(p.subjectActorUuid, "Actor.B"); assert.equal(p.sourceActorUuid, "Actor.B"); assert.equal(p.subjectTokenUuid, "Token.B");
  assert.equal(p.damageInstance, "act1");
});

test("an immune target in the middle announces nothing and shifts nobody's name", async () => {
  stage(); immune.add("B|Weak");
  const { who } = await run({ ae_name_pool: "Slow,Weak,Dazed" }, ["A", "B", "C"], { rolls: [0, 0.5, 0.9] });
  assert.deepEqual(names("B"), []);
  assert.deepEqual(who, ["A:Slow", "C:Dazed"]);
});

test("a miss (nobody hit) applies and announces nothing", async () => {
  stage();
  const { result, events } = await run({ ae_name_pool: "Slow,Weak" }, []);
  assert.equal(result.ok, false); assert.equal(result.reason, "no-targets");
  assert.equal(events.length, 0);
});

test("alternative pool and tag pool announce the drawn name too", async () => {
  stage();
  const alt = await run({ ae_name_pool: "Slow", ae_name_pool_alt: "Weak", ae_pool_alt_condition: "TARGET_LEVEL < CHAR_LEVEL" }, ["A"]);
  assert.deepEqual(names("A"), ["Weak"]);
  assert.deepEqual(alt.who, ["A:Weak"]);
  stage();
  const tag = await run({ ae_pool_tag: "buff" }, ["A"]);
  assert.deepEqual(tag.who, ["A:Swift"]);
});

test("a pool that mixes statuses with plain effects announces only the statuses", async () => {
  stage();
  const { who } = await run({ ae_name_pool: "Grounded,Slow" }, ["A", "B"], { rolls: [0, 0.9] });
  assert.deepEqual([names("A"), names("B")], [["Grounded"], ["Slow"]]);
  assert.deepEqual(who, ["B:Slow"]);
});

test("skip-existing: an already carried effect is never drawn; a full target refreshes one and announces it", async () => {
  stage({ A: ["Slow", "Weak"], B: ["Slow", "Weak", "Dazed"] });
  const row = { ae_name_pool: "Slow|Weak|Dazed", ae_pool_skip_existing: true, ae_duplicate_mode: "replace", ae_duration_rounds: "1" };
  const { who } = await run(row, ["A", "B"], { rolls: [0, 0.5] });
  assert.deepEqual(who, ["A:Dazed", "B:Weak"]);
  assert.equal(actors.B.effects.length, 3, "refreshed in place, not stacked");
  assert.equal(actors.B.effects.find((e) => e.name === "Weak").flags[NS].charges, 1);
});

// ── 2. same rules as a fixed-template row ────────────────────────────────────
const CASES = {
  "fresh": { name: "Slow", expect: ["A:Slow", "B:Slow"] },
  "refresh in place": { name: "Slow", carries: { A: ["Slow"] }, expect: ["A:Slow", "B:Slow"] },
  "skip an existing one": { name: "Slow", row: { ae_duplicate_mode: "skip" }, carries: { A: ["Slow"] }, expect: ["B:Slow"] },
  "stack": { name: "Slow", row: { ae_duplicate_mode: "stack" }, carries: { A: ["Slow"] }, expect: ["A:Slow", "B:Slow"] },
  "add charges": { name: "Slow", row: { ae_duplicate_mode: "add_charges", ae_initial_charges: "1" }, carries: { A: ["Slow"] }, expect: ["A:Slow", "B:Slow"] },
  "remove": { name: "Slow", row: { ae_duplicate_mode: "remove" }, carries: { A: ["Slow"], B: ["Slow"] }, expect: [] },
  "cannot be reapplied": { name: "Stunned", carries: { A: ["Stunned"] }, expect: ["B:Stunned"] },
  "immune": { name: "Slow", immune: ["A|Slow"], expect: ["B:Slow"] },
  "chance failed": { name: "Slow", row: { ae_chance_percent: "0" }, expect: [] },
  "not a status": { name: "Grounded", expect: [] },
  "Crisis is announced elsewhere": { name: "Crisis", expect: [] },
  "no battle": { name: "Slow", dir: null, expect: [] },
};
for (const [label, c] of Object.entries(CASES)) {
  test(`same as a fixed row: ${label}`, async () => {
    const once = async (row) => {
      stage(c.carries); (c.immune ?? []).forEach((i) => immune.add(i));
      const r = await run({ ...c.row, ...row }, ["A", "B"], c.dir === null ? { dir: {} } : {});
      return { who: r.who, payloads: r.events.map((e) => e.payload), carried: [names("A"), names("B")] };
    };
    const fixed = await once({ ae_template_ref: c.name });
    const pool = await once({ ae_name_pool: c.name });
    assert.deepEqual(fixed.who, c.expect);
    assert.deepEqual(pool, fixed);
  });
}

test("same as a fixed row: a Chain's repeat strikes reach only the move's own rows", async () => {
  const once = async (row) => {
    stage();
    beginChainAeCoalesce("act1"); setChainAeOwner("act1", { actorId: "Caster", itemId: "roar" });
    const dir = director(); globalThis.FUCompanion.api.experimental = { battleDirector: { getActiveDirector: () => dir } };
    try { for (const s of [1, 2, 3]) await run(row, ["A"], { dir, payload: { chainRepeat: s } }); }
    finally { await endChainAeCoalesce("act1"); delete globalThis.FUCompanion.api.experimental; }
    return dir.ctx._postResolveTriggers.map((t) => [t.payload.status, t.payload.chainOwnOnly ?? null]);
  };
  const own = { actorId: "Caster", itemId: "roar" };
  const fixed = await once({ ae_template_ref: "Slow" });
  assert.deepEqual(fixed, [["Slow", null], ["Slow", own], ["Slow", own]]);
  assert.deepEqual(await once({ ae_name_pool: "Slow" }), fixed);
});

// One at a time (they share the stage). Explicit exit: cosmetics leave timers running.
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.message); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
