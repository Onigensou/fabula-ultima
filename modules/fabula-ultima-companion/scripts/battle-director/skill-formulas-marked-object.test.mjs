// node scripts/battle-director/skill-formulas-marked-object.test.mjs
// MARKED_OBJECT_HP_<AE> (current HP of the conflict object carrying an AE),
// IS_PLAYER_CHARACTER and ENEMY_PLAYER_CHARACTER_COUNT (wb-S3a, 2026-12-05).
import assert from "node:assert/strict";
globalThis.CONFIG ??= { statusEffects: [] };
globalThis.foundry ??= { utils: {} };
globalThis.foundry.utils.getProperty ??= (o, p) => String(p).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);
globalThis.Hooks ??= { once() {}, on() {}, callAll() {} };
const NS = "fabula-ultima-companion";
const ae = (name, disabled = false) => ({ name, disabled, changes: [], flags: {} });
const obj = (kind, hp, effects = []) => ({ flags: { [NS]: { conflictObject: kind } }, system: { props: { current_hp: hp } }, effects: { contents: effects } });
const tok = (id, actor) => ({ id, actor });
const setDirector = (dCombat) => {
  globalThis.FUCompanion = { api: { experimental: { battleDirector: { getActiveDirector: () => (dCombat ? { dCombat } : null) } } } };
};
const setScene = (tokens, combatants = []) => {
  globalThis.game = { combat: { combatants }, user: { isGM: true }, actors: { get: () => null }, scenes: { active: { tokens } } };
};
const { buildSkillResolver, evaluateFormula } = await import("./skill-formulas.js");
const runAs = (actor, f) => evaluateFormula(f, buildSkillResolver({ actor, payload: null, skill: null }), -99);
const run = (f) => runAs({ name: "Nidhogg" }, f);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

setDirector(null);

// ── MARKED_OBJECT_HP_<AE> ───────────────────────────────────────────────────
t("one marked fragment: its current HP; the unmarked ones are ignored", () => {
  setScene([tok("a", obj("soul-fragment", 120, [ae("Soul Inhaled")])), tok("b", obj("soul-fragment", 300)), tok("c", obj("lightning-crystal", 900))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 120);
  assert.equal(run("150 + MARKED_OBJECT_HP_SOUL_INHALED"), 270);
});
t("none marked / empty board / typo -> 0 (the damage reads 150 flat)", () => {
  setScene([tok("a", obj("soul-fragment", 120)), tok("b", obj("soul-fragment", 300))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
  assert.equal(run("150 + MARKED_OBJECT_HP_SOUL_INHALED"), 150);
  setScene([]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
  setScene([tok("a", obj("soul-fragment", 120, [ae("Soul Inhaled")]))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALD"), 0);
  assert.equal(run("MARKED_OBJECT_HP_"), 0);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALD > 0"), 0);   // a `> 0` gate fails closed
});
t("carrier at 0 HP -> 0", () => {
  setScene([tok("a", obj("soul-fragment", 0, [ae("Soul Inhaled")])), tok("b", obj("soul-fragment", 300))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
});
t("disabled AE does not count; needle is case/space/hyphen-insensitive", () => {
  setScene([tok("a", obj("soul-fragment", 80, [ae("Soul Inhaled", true)]))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
  setScene([tok("a", obj("soul-fragment", 80, [ae("soul-inhaled")]))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 80);
});
t("two marked -> the HIGHEST current HP wins; any conflict-object kind counts", () => {
  setScene([tok("a", obj("soul-fragment", 120, [ae("Soul Inhaled")])), tok("b", obj("lightning-crystal", 410, [ae("Soul Inhaled")])), tok("c", obj("soul-fragment", 999))]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 410);
});
t("a non-object creature carrying the AE is never read", () => {
  const pc = { flags: {}, system: { props: { current_hp: 700 } }, effects: { contents: [ae("Soul Inhaled")] } };
  setScene([tok("p", pc)]);
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
});
t("removed: a roster entry whose token left the scene is skipped (no ghost read)", () => {
  const frag = obj("soul-fragment", 120, [ae("Soul Inhaled")]);
  const sceneTokens = new Map();                          // the token is gone from the scene
  const td = { id: "a", parent: { tokens: sceneTokens } };
  setScene([]);
  setDirector({ combatants: [{ tokenDoc: td, actorDoc: frag }] });
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 0);
  sceneTokens.set("a", td);                               // still on the scene -> read
  assert.equal(run("MARKED_OBJECT_HP_SOUL_INHALED"), 120);
  // CONFLICT_OBJECT_COUNT_ keeps its old (roster-trusting) behaviour.
  sceneTokens.delete("a");
  assert.equal(run("CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT"), 1);
  setDirector(null);
});

// ── IS_PLAYER_CHARACTER / ENEMY_PLAYER_CHARACTER_COUNT ──────────────────────
const servantAE = { name: "Nox Servant", disabled: false, flags: { [NS]: { noxServant: true } }, changes: [{ key: "cannot_be_targeted_by", mode: 5, value: "opponent" }] };
const mkA = (name, { hp = 100, rank = "", species = "", flags = {}, effects = [], token = null, disp = 1 } = {}) => ({
  uuid: `Actor.${name}`, name, flags: { [NS]: flags }, token,
  system: { props: { current_hp: hp, npc_rank: rank, species } },
  effects: { contents: effects }, appliedEffects: effects, prototypeToken: { disposition: disp },
});
const boss = mkA("Nidhogg", { hp: 700, rank: "champion", species: "beast", disp: -1 });
const hina = mkA("Hina");
const keren = mkA("Keren", { effects: [servantAE] });
const kalina = mkA("Kalina", { flags: { bdGuest: true } });
const summon = mkA("Gorger", { token: { flags: { [NS]: { isSummon: true } } } });
const persist = mkA("Minion", { flags: { isPersistentSummon: true } });
const frag = mkA("Soul Fragment", { rank: "soldier", species: "ELEMENTAL", flags: { conflictObject: "soul-fragment", bdObject: true }, disp: -1 });
const down = mkA("Zarg", { hp: 0 });

t("IS_PLAYER_CHARACTER: PCs (Servant included) 1; NPC / guest / summon / persistent / object 0", () => {
  assert.equal(runAs(hina, "IS_PLAYER_CHARACTER"), 1);
  assert.equal(runAs(keren, "IS_PLAYER_CHARACTER"), 1);
  for (const a of [boss, kalina, summon, persist, frag]) assert.equal(runAs(a, "IS_PLAYER_CHARACTER"), 0, a.name);
  assert.equal(runAs(null, "IS_PLAYER_CHARACTER"), 0);
});
const cb = (actorDoc, disposition) => ({ actorDoc, tokenDoc: { disposition, hidden: false }, disposition });
t("ENEMY_PLAYER_CHARACTER_COUNT: living, targetable PCs only (Servant blocked, guest/summon/object/KO out)", () => {
  setScene([]);
  setDirector({ combatants: [cb(boss, -1), cb(frag, -1), cb(hina, 1), cb(keren, 1), cb(kalina, 1), cb(summon, 1), cb(persist, 1), cb(down, 1)] });
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT"), 1);          // Hina
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT >= 1"), 1);
});
t("every PC a Servant -> 0 (the inhale gate reads 0)", () => {
  const s2 = mkA("Blanche", { effects: [servantAE] });
  setDirector({ combatants: [cb(boss, -1), cb(keren, 1), cb(s2, 1), cb(kalina, 1)] });
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT >= 1"), 0);
  // precondition: the same roster plus one free PC reads 1, and a freed Keren counts.
  setDirector({ combatants: [cb(boss, -1), cb(keren, 1), cb(s2, 1), cb(kalina, 1), cb(hina, 1)] });
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT"), 1);
  const freeKeren = mkA("Keren2");
  setDirector({ combatants: [cb(boss, -1), cb(freeKeren, 1), cb(hina, 1)] });
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT"), 2);
});
t("no director -> 0 (fails closed)", () => {
  setDirector(null);
  setScene([tok("h", hina)]);
  assert.equal(runAs(boss, "ENEMY_PLAYER_CHARACTER_COUNT"), 0);
});
console.log(`${n} passed`);
