// node scripts/action-reader/player-crisis-servant.test.mjs
// player_in_crisis must ignore Nox Servants (condition + target narrowing); ally_in_crisis and other
// ally conditions keep counting them (current behaviour pinned so a later change is visible).
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)), mergeObject: (a, b) => ({ ...a, ...b }), getProperty: (o, p) => String(p).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o) } };
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
const here = path.dirname(fileURLToPath(import.meta.url));
const imp = (p) => import(pathToFileURL(path.join(here, p)).href);
const { ActionReaderCore: AR } = await imp("actionReader-core.js");
const { evaluateActionReaderConditions } = await imp("actionReader-evaluateConditions.js");
const { buildAndPickActionReaderTargets } = await imp("actionReader-buildAndPickTargets.js");
const { parseActionReaderTargetRule } = await imp("actionReader-parseTargetRule.js");

const NS = "fabula-ultima-companion";
let n = 0;
const out = (s) => process.stdout.write(s + String.fromCharCode(10));
console.log = console.table = console.info = console.debug = () => {}; // silence AR debug
const ok = (label) => { out(`PASS  ${label}`); n++; };

const servantAE = (disabled = false) => ({ name: "Nox Servant", disabled, flags: { [NS]: { noxServant: true } },
  changes: [{ key: "cannot_be_targeted_by", mode: 5, value: "opponent" }, { key: "hp_floor", mode: 5, value: "1" }] });
const mkActor = (id, cur, max, effects = [], props = {}) => ({ id, uuid: `Actor.${id}`, name: id, effects: { contents: effects },
  system: { props: { current_hp: cur, max_hp: max, ...props } } });
const mkTok = (id, actor, disp = 1, flags = {}) => { const d = { id, uuid: `Scene.s.Token.${id}`, disposition: disp, actor, name: id, hidden: false, flags }; d.document = d; return d; };

const kalinaA = mkActor("kalina", 100, 100), kalina = mkTok("tK", kalinaA, 1);
const servantA = (dis = false, cur = 1) => mkActor("servant", cur, 129, [servantAE(dis)]);
const pcA = mkActor("pc", 10, 100);
const summonA = mkActor("summon", 1, 50), summonTok = mkTok("tSum", summonA, 1, { [NS]: { isSummon: true } });
const guestA = mkActor("guest", 1, 50, [{ name: "Guest", disabled: false, changes: [{ key: "cannot_be_targeted_by", value: "any" }] }]);
const healthyPcA = mkActor("pc2", 100, 100);

function scene(extra) { globalThis.canvas = { tokens: { placeables: [kalina, ...extra] } }; }
async function cond(key, extra) {
  scene(extra);
  const ctx = { actorData: { actor: kalinaA, tokenDocument: kalina }, performer: { actor: kalinaA, tokenDocument: kalina },
    patternRows: [{ conditionKey: key, value1: 1, value2: 99, value1Raw: "1", value2Raw: "99", chance: 100 }] };
  await evaluateActionReaderConditions(ctx, { includeFailedRows: true });
  return ctx.evaluatedRows[0].passedCondition;
}
async function pick(extra, patch = {}) {
  scene(extra);
  const ctx = { ...patch, performer: { actor: kalinaA, tokenDocument: kalina, actorName: "Kalina" }, actorData: { actor: kalinaA, tokenDocument: kalina },
    chosenAction: { name: "Remedy", row: { conditionKey: "player_in_crisis" }, skillTarget: "One ally", ...(patch.chosenActionExtra ?? {}) } };
  await parseActionReaderTargetRule(ctx, { targetText: "One ally" });
  await buildAndPickActionReaderTargets(ctx, {});
  return ctx.chosenTargets.map((t) => t.tokenName);
}

// mirror helper
assert.equal(AR.isNoxServantActor(servantA()), true); ok("mirror: enabled Servant AE -> true");
assert.equal(AR.isNoxServantActor(servantA(true)), false); ok("mirror: disabled Servant AE -> false");
assert.equal(AR.isNoxServantActor(pcA), false); ok("mirror: plain PC -> false");
assert.equal(AR.isNoxServantActor({ appliedEffects: [servantAE()], effects: [] }), true); ok("mirror: appliedEffects-only, array-shaped -> true");
assert.equal(AR.isNoxServantActor(null), false); ok("mirror: null -> false");

const sv = mkTok("tS", servantA(), 1), pc = mkTok("tP", pcA, 1), hp2 = mkTok("tH", healthyPcA, 1);

// 1. Servant alone at 1 HP
assert.equal(await cond("player_in_crisis", [sv, hp2]), false); ok("Servant 1/129 + healthy PC -> player_in_crisis false");
assert.equal(await cond("player_in_crisis", [sv]), false); ok("Servant alone -> player_in_crisis false");
// 2. Servant + hurt PC
assert.equal(await cond("player_in_crisis", [sv, pc]), true); ok("Servant + hurt PC -> player_in_crisis true");
for (let i = 0; i < 20; i++) assert.deepEqual(await pick([sv, pc]), ["tP"]);
ok("Servant + hurt PC: chosen target is the PC (x20), never the Servant");
// 3. Servant AE disabled -> counts again
const svOff = mkTok("tSo", servantA(true), 1);
assert.equal(await cond("player_in_crisis", [svOff]), true); ok("disabled Servant AE -> counts again (condition true)");
assert.deepEqual(await pick([svOff]), ["tSo"]); ok("disabled Servant AE -> targetable by the pick");
// 4. ally conditions unchanged
assert.equal(await cond("ally_in_crisis", [sv, hp2]), true); ok("ally_in_crisis still counts a Servant (current behaviour)");
assert.equal(await cond("ally_count", [sv]), true); ok("ally_count still counts a Servant (current behaviour)");
// 5. summon / untargetable still excluded
assert.equal(await cond("player_in_crisis", [summonTok]), false); ok("summon alone -> player_in_crisis false");
assert.equal(await cond("player_in_crisis", [mkTok("tG", guestA, 1)]), false); ok("untargetable actor alone -> player_in_crisis false");
assert.equal(await cond("ally_in_crisis", [summonTok]), true); ok("ally_in_crisis still counts a summon (current behaviour)");
assert.equal(AR.isPlayerAlly(summonA, summonTok), false); ok("isPlayerAlly: summon false");
assert.equal(AR.isPlayerAlly(guestA), false); ok("isPlayerAlly: untargetable false");
assert.equal(AR.isPlayerAlly(pcA, pc), true); ok("isPlayerAlly: PC true");
// 6. Q2: survey-authoritative pool (live play) holding [Servant, PC]
const survey = (...toks) => () => ({ ok: true, eligible: toks.map((t) => ({ tokenId: t.id })) });
for (let i = 0; i < 20; i++) assert.deepEqual(await pick([sv, pc], { targetSurvey: survey(sv, pc), chosenActionExtra: { item: {} } }), ["tP"]);
ok("survey pool [Servant, PC]: pick is the PC (x20), never the Servant");
// 7. Q1: hurt PC absent from the pool (e.g. heal-reversed, dropped by the survey) -> Servant never picked
for (let i = 0; i < 20; i++) assert.ok(!(await pick([sv, hp2])).includes("tS"));
ok("pool = hurt Servant + healthy PC (hurt PC absent): Servant never picked (x20)");
for (let i = 0; i < 20; i++) assert.ok(!(await pick([sv, pc], { targetSurvey: survey(sv, hp2), chosenActionExtra: { item: {} } })).includes("tS"));
ok("survey drops the hurt PC, keeps [Servant, healthy PC]: Servant never picked (x20)");
assert.ok(!(await pick([sv])).includes("tS")); ok("Servant-only scene: Servant never picked (Kalina herself is the only ally left)");
// 8. condition true with a hurt PC and no Servant in the scene
assert.equal(await cond("player_in_crisis", [pc]), true); ok("hurt PC, no Servant in scene -> player_in_crisis true");
out(`player-crisis-servant: ${n} passed`);
