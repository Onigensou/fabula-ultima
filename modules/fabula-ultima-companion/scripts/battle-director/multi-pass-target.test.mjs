// node scripts/battle-director/multi-pass-target.test.mjs
// Two-weapon rules: "each attack loses the multi property". Every pass of a "two-weapon*" attack
// (Double Arrow, Triple Slash, Spider's Web, multi-attack grants) aims at ONE target; a single attack keeps its weapon's text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
globalThis.Hooks ??= { once() {}, on() {}, off() {}, callAll() {} };
globalThis.game ??= { actors: { get: () => null }, settings: { get: () => null }, scenes: [], user: { isGM: true } };
globalThis.CONFIG ??= { statusEffects: [] };
globalThis.foundry ??= { utils: { getProperty: (o, p) => String(p).split(".").reduce((a, k) => a?.[k], o) } };
const { attackPassTargetText } = await import("./weighted-rules.js");
const { resolveTargetPlan } = await import("./target-survey.js");

const MULTI = ["two-weapon", "two-weapon-off-first", "two-weapon-multi", "two-weapon-triple", "two-weapon-flail"];
const SINGLE = ["main", "off", "virtual:0", "npc", null];
const actor = { id: "a", name: "Zarg", uuid: "Actor.a", system: { props: {} }, effects: [], appliedEffects: [], items: [], flags: {} };
// What the picker would offer: the text goes through the same plan parser the TARGET state uses.
const offer = (mode, weapon) => {
  const text = attackPassTargetText(mode, weapon);
  const { mode: pick, count, randomize } = resolveTargetPlan({ actor, skill: null, skillTargetText: text, eligibleCount: 4 });
  return { text, pick, count, randomize };
};
const one = (mode, skillTarget) => { const o = offer(mode, { skillTarget }); assert.deepEqual([o.pick, o.count], ["exact", 1], `${mode} / ${skillTarget}: ${JSON.stringify(o)}`); return o; };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

for (const mode of MULTI) {
  test(`${mode}: "Up to two creatures" offers one creature`, () => assert.match(one(mode, "Up to two creatures").text, /creature/i));
  test(`${mode}: the side of the text is kept`, () => {
    assert.match(one(mode, "Up to 5 creatures").text, /creature/i);
    assert.match(one(mode, "Two Creature").text, /creature/i);
    assert.match(one(mode, "Up to two enemies").text, /enem/i);
    assert.match(one(mode, "One Enemy").text, /enem/i);
    assert.match(one(mode, "Up to three allies").text, /\bally\b/i);
    assert.match(one(mode, "").text, /enem/i);
  });
  test(`${mode}: an "All" weapon and a formula count give one target too`, () => {
    assert.match(one(mode, "All Enemy").text, /enem/i);
    assert.match(one(mode, "All creatures").text, /creature/i);
    one(mode, "Up to (1 + 2 * (ROUND % 2 == 0 && ROUND > 0)) creatures");
  });
  test(`${mode}: a random weapon stays random, one target`, () => {
    for (const [w, side] of [[{ skillTarget: "Up to three random enemies" }, /enem/i], [{ skillTarget: "Two Random Creatures" }, /creature/i], [{ skillTarget: "One Random Creature" }, /creature/i], [{ skillTarget: "Up to two creatures", hasRoulette: true }, /creature/i]]) {
      const o = offer(mode, w);
      assert.deepEqual([o.pick, o.count, o.randomize], ["random", 1, false], JSON.stringify(o));
      assert.match(o.text, side);
    }
  });
}
for (const mode of SINGLE) test(`${mode}: a single attack keeps the authored text`, () => {
  for (const t of ["Up to two creatures", "All Enemy", "Up to three random enemies", "One Enemy"]) assert.equal(attackPassTargetText(mode, { skillTarget: t }), t);
  assert.equal(attackPassTargetText(mode, { skillTarget: "" }), "One Enemy");
  assert.equal(attackPassTargetText(mode, null), "One Enemy");
  assert.equal(attackPassTargetText(mode, { skillTarget: "Up to two creatures", hasRoulette: true }), "One Random Creature");
  const o = offer(mode, { skillTarget: "Up to two creatures" });
  assert.deepEqual([o.pick, o.count], ["up_to", 2]);
});
test("the TARGET state asks this helper for the text it hands to the resolver", () => {
  const src = readFileSync(new URL("./state-handlers.js", import.meta.url), "utf8");
  assert.match(src, /const weaponSkillTarget = attackPassTargetText\(director\.ctx\.attackMode, currentWeapon\);/);
  assert.match(src, /skillTargetText:\s+weaponSkillTarget,/);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("  ok", name); }
  catch (e) { failed++; console.log("  FAIL", name, "\n   ", e.stack?.split("\n").slice(0, 4).join("\n    ")); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
