// node scripts/action-reader/ai-enemy-object.test.mjs
// Battlefield objects that opt in with actor flag `bdObjectAiEnemy` (Soul Fragments, user ruling
// 2026-11-29): a party AI's enemy count and its "All enemies" pool include them; a Servant's
// permanent fragment (opponent block), an unflagged object (the Crystal), a 0-HP one, ally / self
// questions, and single-target picks are unchanged.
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

const permAE = { name: "Soul Fragment", disabled: false, flags: { [NS]: { soulFragmentMark: true, soulPermanent: true } }, changes: [] };
const markAE = { name: "Soul Fragment", disabled: false, flags: { [NS]: { soulFragmentMark: true } }, changes: [] };
const mkActor = (id, cur, max, effects = [], flags = {}) => ({ id, uuid: `Actor.${id}`, name: id, effects: { contents: effects },
  flags: { [NS]: flags }, system: { props: { current_hp: cur, max_hp: max } } });
const mkTok = (id, actor, disp) => { const d = { id, uuid: `Scene.s.Token.${id}`, disposition: disp, actor, name: id, hidden: false, flags: {} }; d.document = d; return d; };
const OBJ = { bdObject: true, bdObjectHpBar: true, conflictObject: "soul-fragment" };
const AI = { ...OBJ, bdObjectAiEnemy: true };

const kalinaA = mkActor("kalina", 100, 100), tKal = mkTok("tK", kalinaA, 1);
const pcA = mkActor("pc", 80, 100), tPc = mkTok("tP", pcA, 1);
const guardA = mkActor("guard", 100, 100), tGuard = mkTok("tG", guardA, -1);
const tDragon = mkTok("tD", mkActor("dragon", 300, 700), -1);
const tFrag1 = mkTok("tF1", mkActor("frag1", 60, 60, [markAE], AI), -1);
const tFrag2 = mkTok("tF2", mkActor("frag2", 40, 40, [markAE], AI), -1);
const tPerm = mkTok("tFp", mkActor("fragPerm", 90, 90, [permAE], AI), -1);
const tDead = mkTok("tFd", mkActor("fragDead", 0, 50, [markAE], AI), -1);
const tCrystal = mkTok("tC", mkActor("crystal", 1500, 1500, [], { bdObject: true, bdObjectHpBar: true, conflictObject: "lightning-crystal" }), -1);
const tFragOld = mkTok("tFo", mkActor("fragOld", 60, 60, [markAE], OBJ), -1); // same fragment, no opt-in flag

const scene = (toks) => { globalThis.canvas = { tokens: { placeables: toks } }; };
const count = (actor, tok, rel, toks) => { scene(toks); return AR.countSceneTargetsForRelation(actor, tok, rel); };
async function pick(actor, tok, toks, targetText, { survey = null, focus = "" } = {}) {
  scene(toks);
  const ctx = { performer: { actor, tokenDocument: tok, actorName: actor.name }, actorData: { actor, tokenDocument: tok },
    chosenAction: { name: "Move", row: { conditionKey: "always", raw: { action_pattern_target_focus: focus } }, skillTarget: targetText, item: {} } };
  if (survey) ctx.targetSurvey = () => ({ ok: true, eligible: survey.map((t) => ({ tokenId: t.id })) });
  await parseActionReaderTargetRule(ctx, { targetText });
  await buildAndPickActionReaderTargets(ctx, {});
  return ctx.chosenTargets.map((t) => t.tokenName).sort();
}
async function cond(actor, tok, toks, key, v1, v2) {
  scene(toks);
  const ctx = { actorData: { actor, tokenDocument: tok }, performer: { actor, tokenDocument: tok },
    patternRows: [{ conditionKey: key, value1: v1, value2: v2, value1Raw: String(v1), value2Raw: String(v2), chance: 100 }] };
  await evaluateActionReaderConditions(ctx, { includeFailedRows: true });
  return ctx.evaluatedRows[0].passedCondition;
}

const field = [tKal, tPc, tDragon, tFrag1, tFrag2, tPerm, tDead, tCrystal];

// flag reader
assert.equal(AR.isAiEnemyObject(tFrag1.actor), true); ok("isAiEnemyObject: flagged fragment");
assert.equal(AR.isAiEnemyObject(tCrystal.actor), false); ok("isAiEnemyObject: Crystal (no opt-in)");
assert.equal(AR.isAiEnemyObject({ flags: { [NS]: { bdObjectAiEnemy: true } } }), false); ok("isAiEnemyObject: opt-in without bdObject -> false");
assert.equal(AR.isUntargetableActor(tFrag1.actor), true); ok("default isUntargetableActor still true for the fragment");

// 1. counts, party-side performer (Kalina)
assert.equal(count(kalinaA, tKal, "enemy", field), 4); ok("Kalina enemy count = dragon + 2 ordinary fragments + the permanent one (0-HP, Crystal excluded; ruling 2026-12-05)");
assert.equal(count(kalinaA, tKal, "creature", field), 4); ok("Kalina creature count = same as enemy");
assert.equal(count(kalinaA, tKal, "enemy", [tKal, tDragon, tPerm]), 2); ok("permanent flagged fragment -> counted (ruling 2026-12-05)");
assert.equal(count(kalinaA, tKal, "enemy", [tKal, tDragon, tCrystal]), 1); ok("unflagged object (Crystal) -> not counted");
assert.equal(count(kalinaA, tKal, "enemy", [tKal, tDragon, tDead]), 1); ok("0-HP flagged fragment -> not counted");
assert.equal(count(kalinaA, tKal, "enemy", [tKal, tDragon, tFragOld]), 1); ok("fragment without the opt-in flag -> not counted (old behaviour)");
assert.equal(count(kalinaA, tKal, "ally", field), 2); ok("Kalina ally count unchanged (self + PC)");
assert.equal(count(kalinaA, tKal, "self", field), 1); ok("Kalina self count unchanged");

// 2. monster-side performer (Dragon Guard): fragments are its allies -> nothing changes
const guardField = [tGuard, tKal, tPc, tDragon, tFrag1, tFrag2, tPerm, tCrystal];
const guardFieldOld = [tGuard, tKal, tPc, tDragon, tFragOld, tCrystal];
assert.equal(count(guardA, tGuard, "enemy", guardField), 2); ok("Dragon Guard enemy count = Kalina + PC (fragments are allies)");
assert.equal(count(guardA, tGuard, "ally", guardField), count(guardA, tGuard, "ally", guardFieldOld)); ok("Dragon Guard ally count: flagged fragments not added");

// 3. enemy_count pattern row (Kalina's Dragonfire Dive row: 3-99)
assert.equal(await cond(kalinaA, tKal, [tKal, tDragon, tFrag1, tFrag2], "enemy_count", 3, 99), true); ok("enemy_count 3-99: dragon + 2 fragments -> passes");
assert.equal(await cond(kalinaA, tKal, [tKal, tDragon, tFrag1], "enemy_count", 3, 99), false); ok("enemy_count 3-99: dragon + 1 fragment -> fails");
assert.equal(await cond(kalinaA, tKal, [tKal, tDragon, tPerm, tCrystal, tDead], "enemy_count", 3, 99), false); ok("enemy_count 3-99: dragon + perm + Crystal + 0-HP -> fails (count 2)");

// 4. "All enemies" pool for Kalina
assert.deepEqual(await pick(kalinaA, tKal, field, "All Enemy"), ["tD", "tF1", "tF2", "tFp"]); ok("All Enemy (no survey) = dragon + all fragments incl. the permanent one");
// The survey lists the Crystal and both ordinary fragments (the permanent one is no longer blocked).
assert.deepEqual(await pick(kalinaA, tKal, field, "All Enemy", { survey: [tDragon, tFrag1, tFrag2, tCrystal] }), ["tD", "tF1", "tF2"]);
ok("All Enemy (survey incl. Crystal) = dragon + ordinary fragments, no Crystal");
assert.deepEqual(await pick(kalinaA, tKal, field, "All Enemy", { survey: [tDragon, tFrag1, tFrag2, tPerm, tCrystal] }), ["tD", "tF1", "tF2", "tFp"]);
ok("All Enemy (survey listing the permanent fragment) -> kept (ruling 2026-12-05)");
assert.deepEqual(await pick(kalinaA, tKal, [tKal, tDragon, tFragOld, tCrystal], "All Enemy"), ["tD"]); ok("All Enemy without the opt-in flag = dragon only (old behaviour)");
assert.deepEqual(await pick(kalinaA, tKal, field, "All Ally"), ["tK", "tP"]); ok("All Ally unchanged");

// 5. single target: never a fragment (decision: ALL actions only)
for (let i = 0; i < 40; i++) assert.deepEqual(await pick(kalinaA, tKal, field, "One Enemy"), ["tD"]);
ok("One Enemy (auto focus) x40 -> always the dragon");
for (let i = 0; i < 20; i++) assert.deepEqual(await pick(kalinaA, tKal, field, "One Enemy", { survey: [tDragon, tFrag1, tFrag2, tCrystal] }), ["tD"]);
ok("One Enemy with survey x20 -> always the dragon");

// 6. monster-side "All Enemy": fragments are allies, never in its pool
assert.deepEqual(await pick(guardA, tGuard, guardField, "All Enemy"), ["tK", "tP"]); ok("Dragon Guard All Enemy = Kalina + PC");
assert.deepEqual(await pick(guardA, tGuard, guardField, "All Ally"), ["tD", "tG"]); ok("Dragon Guard All Ally unchanged (no fragments)");

out(`ai-enemy-object: ${n} passed`);
