// Run Contest's tutorial card and Run Check's best total. No game required: the real contest
// engine + rules, the real rows, a HUD and a tutorial system that only record what they were told.
// What this cannot check: the ring landing on the cards (tutorial-spotlight.js draws it) or the
// card sitting above the Contest window — those are sandbox checks.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";

const HERE = dirname(fileURLToPath(import.meta.url));
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };
const log = [];
const ready = [];
// Imported before `window` exists: with one, the card's own imports expect a real page.
globalThis.Hooks = { on: () => 0, once: () => 0, off: () => 0, callAll: () => {} };
const { MISTILTEINN_TUTORIALS, tutorialDef } = await import("../system-tutorial/tutorials-mistilteinn.js");
const { spotlightIds } = await import("../system-tutorial/tutorial-spotlight.js");
globalThis.window = globalThis;
globalThis.Hooks = { on: () => 0, once: (k, fn) => { if (k === "ready") ready.push(fn); return 0; }, off: () => 0, callAll: () => {} };
const gm = { id: "gm", isGM: true, active: true };
globalThis.game = { user: gm, users: Object.assign([gm], { get: (id) => (id === "gm" ? gm : null), activeGM: gm }), actors: [], socket: { on() {}, emit() {} } };
globalThis.foundry = { utils: { randomID: () => "sid" + Math.random() } };
globalThis.canvas = { scene: { tokens: [] } };
const actor = (id, name, player, dice) => ({ documentName: "Actor", id, uuid: `Actor.${id}`, name, hasPlayerOwner: player,
  system: { props: { ...dice, fabula_point: 0 } }, getFlag: () => null, testUserPermission: () => player });
const HERO = actor("hero", "Hero", true, { ins_current: 8, wlp_current: 8 });
const MARY = actor("mary", "Mary", false, { ins_current: 6, wlp_current: 6 });
const byUuid = (u) => [HERO, MARY].find((a) => a.uuid === u) ?? null;

let dice = [];                       // the next rolls, in order
globalThis.ONI = { CheckRequester: { _internal: {
  resolveActorInput: async (x) => byUuid(x), getDieSize: (a, attr) => a.system.props[`${attr.toLowerCase()}_current`],
  resolveEquippedCheckBuffMods: async () => [], isNpcActor: (a) => a === MARY, getTraitResource: (a) => (a === MARY ? { key: "ultima_point" } : { key: "fabula_point" }),
  getTraitPoints: (a) => a.system.props.fabula_point ?? 0, collectBonds: () => [], findLuckyState: () => null, getTokenImg: () => "",
  findDivinationAe: () => null, emitCheckReactions: () => {}, emitOpposedLoss: () => {},
  rollDie: async (f) => { log.push("die"); return dice.length ? dice.shift() : f - 1; },
} } };
globalThis.ONI.ContestHUD = { event: async (sid, ev) => { log.push(`hud:${ev.t}`); }, whenIdle: async () => {} };

const switches = new Map(), variables = new Map();
const registered = [];
window.oni = { EventSystem: {
  Logic: { toNumber: (v, d) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : d) },
  EventRegistry: { register: (d) => registered.push(d) },
  Client: { setMarker() {}, register() {}, run() {} },
  Flow: { hold() {}, release() {}, onAbort: () => () => {} },
  GameState: { getSwitch: (k) => switches.get(k) === true, setSwitch: async (k, v) => { log.push(`switch:${k}`); switches.set(k, v); }, setVariable: async (k, op, v) => variables.set(k, v) },
} };
const CARDS = { "contest-check": { title: "Contest Checks", pages: [] } };
let shown = 0;
globalThis.FUCompanion = { api: { getCurrentGameDb: async () => ({ db: { system: { props: { member_id_1: "hero" } } } }), systemTutorial: {
  get: (id) => CARDS[id] ?? null, list: () => [], closeEverywhere() {},
  showToEveryone: async (id) => { shown++; log.push(`card:${id}`); await new Promise((r) => setTimeout(r, 20)); log.push("card closed"); },
} } };
const load = (name) => vm.runInThisContext(readFileSync(resolve(HERE, name), "utf8"), { filename: name });
load("../shared/check-rules.js");
load("../check-requester/cr-contest-logic.js");
load("../check-requester/cr-contest.js");
globalThis.game.actors = Object.assign([HERO, MARY], { get: (id) => [HERO, MARY].find((a) => a.id === id) });
load("event-rows-check.js");
load("event-rows-contest.js");
ready.forEach((fn) => fn());
const def = (type) => registered.find((d) => d.type === type);
const ES = window.oni.EventSystem;

const rowOf = (o = {}) => ({ type: "runContest", label: "Press Mary", sideA: { kind: "name", name: "Hero", attrA: "INS", attrB: "WLP" },
  sideB: { kind: "name", name: "Mary", attrA: "INS", attrB: "WLP" }, npcAutoRoll: true, tutorial: "contest-check", tutorialSwitch: "tutContestCheck",
  aRows: ["A"], bRows: ["B"], ...o });
// Both sides roll without a hand on the mouse: patch the engine call to autoRoll all, no wait at the end.
const real = ONI.Contest.request;
ONI.Contest.request = (o) => real({ ...o, autoRoll: "all", holdMs: 0, postChat: false });
const run = async (row, rolls) => { log.length = 0; dice = rolls; let ran = null; const r = await def("runContest").execute(row, { tileId: "t", runRows: async (rows) => { ran = rows; return { ok: true }; } }); return { r, ran }; };

await t("the card opens after the window and before the first die", async () => {
  const { r, ran } = await run(rowOf(), [7, 6, 2, 3]);
  assert.equal(r.outcome, "a"); assert.deepEqual(ran, ["A"]); assert.equal(shown, 1);
  const at = (k) => log.indexOf(k);
  assert.ok(at("hud:open") >= 0 && at("hud:open") < at("card:contest-check"), "window first");
  assert.ok(at("card closed") < at("die"), "no die before the card is closed");
  assert.equal(switches.get("tutContestCheck"), true);
});
await t("a second contest skips the card, and a loss runs side B", async () => {
  const { r, ran } = await run(rowOf(), [2, 3, 5, 6]);
  assert.equal(r.outcome, "b"); assert.deepEqual(ran, ["B"]); assert.equal(shown, 1);
});
await t("without a switch the card shows every time; without a tutorial never", async () => {
  await run(rowOf({ tutorialSwitch: "" }), [7, 6, 2, 3]); assert.equal(shown, 2);
  await run(rowOf({ tutorial: "" }), [7, 6, 2, 3]); assert.equal(shown, 2);
});
await t("an unknown card, or one that throws, never blocks the contest", async () => {
  switches.clear();
  assert.equal((await run(rowOf({ tutorial: "nope" }), [7, 6, 2, 3])).r.outcome, "a");
  const T = FUCompanion.api.systemTutorial, was = T.showToEveryone;
  T.showToEveryone = async () => { throw new Error("no card"); };
  assert.equal((await run(rowOf(), [7, 6, 2, 3])).r.outcome, "a");
  T.showToEveryone = was;
});
await t("old rows without the new fields still run", async () => {
  const row = rowOf(); delete row.tutorial; delete row.tutorialSwitch;
  assert.equal((await run(row, [7, 6, 2, 3])).r.outcome, "a"); assert.equal(row.tutorial, "");
});

await t("a townsperson with no actor of her own stands in under her token's name, and the bonus counts", async () => {
  const shared = actor("villager", "Villager", false, { ins_current: 6, wlp_current: 6 });
  globalThis.game.actors = Object.assign([HERO], { get: (id) => (id === "hero" ? HERO : null) });
  globalThis.game.scenes = { get: (id) => (id === "inn" ? { tokens: [{ name: "Sleeping Sheep", actor: null }, { name: "Mary", hidden: true, actor: null }, { name: "Mary", actor: shared, texture: { src: "mary.png" } }] } : null) };
  const real2 = ONI.Contest.request; let spec = null;
  ONI.Contest.request = (o) => { spec = o; return real2(o); };
  log.length = 0; dice = [3, 3, 4, 5];
  const row = rowOf({ sideA: { kind: "name", name: "Hero", attrA: "INS", attrB: "WLP", bonus: 4, bonusLabel: "Mary likes you" }, tutorial: "" });
  const r = await def("runContest").execute(row, { tileId: "t", sceneId: "inn", runRows: async () => ({ ok: true }) });
  assert.equal(r.outcome, "a"); assert.equal(r.margin, 1);            // 3 + 3 + 4 against 4 + 5
  assert.equal(spec.sides[1].actor, shared); assert.equal(spec.sides[1].name, "Mary"); assert.equal(spec.sides[1].img, "mary.png");
  assert.deepEqual(spec.sides[0].modifiers, [{ label: "Mary likes you", value: 4 }]); assert.equal(spec.sides[1].modifiers, undefined);
  const nobody = await def("runContest").execute(rowOf({ sideB: { kind: "name", name: "Nobody" } }), { tileId: "t", sceneId: "inn", runRows: async () => ({ ok: true }) });
  assert.equal(nobody.reason, "noSide");
  ONI.Contest.request = real2;
});

const R = (total, o = {}) => ({ actorUuid: `Actor.${total}`, total, pass: true, isCrit: false, isFumble: false, ...o });
await t("best total: the highest one, a fumble never counts", () => {
  const { bestTotal } = ES.RowsCheck;
  assert.equal(bestTotal([R(7), R(12), R(9)]), 12);
  assert.equal(bestTotal([R(7), R(20, { isFumble: true })]), 7);
  assert.equal(bestTotal([R(2, { isFumble: true })]), 0);
  assert.equal(bestTotal([]), 0); assert.equal(bestTotal(null), 0);
});
await t("a DL 0 party check tells fumble / total / critical apart", async () => {
  const check = async (results) => {
    ONI.CheckRequester.request = async () => results; variables.clear(); let ran = null;
    const row = { type: "runCheck", label: "x", attrA: "INS", attrB: "WLP", dl: 0, targets: [{ kind: "name", name: "Hero" }], combine: "all", useSpecial: true, storeTotal: "best",
      successRows: ["S"], failureRows: ["F"], critRows: ["C"], fumbleRows: ["FU"] };
    await def("runCheck").execute(row, { tileId: "t", runRows: async (rows) => { ran = rows; return { ok: true }; } });
    return [ran[0], variables.get("best")];
  };
  assert.deepEqual(await check([R(7), R(11)]), ["S", 11]);
  assert.deepEqual(await check([R(7), R(16, { isCrit: true })]), ["C", 16]);
  assert.deepEqual(await check([R(14), R(2, { isFumble: true, pass: false })]), ["FU", 14]);
});

// The card itself
await t("contest-check: one spotlight per page, known ids, above the Contest window", () => {
  const d = tutorialDef("contest-check"), known = spotlightIds();
  assert.equal(d.pages.length, 3);
  for (const p of d.pages) assert.ok(known.includes(p.spotlight), p.spotlight);
  const hudZ = Number(readFileSync(resolve(HERE, "../check-requester/cr-contest-hud.js"), "utf8").match(/#oni-ct-root\{[^}]*z-index:(\d+)/)[1]);
  assert.ok(d.zIndex > hudZ); assert.equal(d.place, "bottom");
});
await t("contest-check: the button the text names is the button the window has", () => {
  assert.match(tutorialDef("contest-check").pages[2].text, /\*\*Accept\*\*/);
  assert.match(readFileSync(resolve(HERE, "../check-requester/cr-contest-hud.js"), "utf8"), />Accept result</);
});
await t("the older cards are built exactly as before", () => {
  for (const id of ["skill-check", "field-monsters"]) assert.deepEqual(tutorialDef(id), { kicker: "System tutorial", title: MISTILTEINN_TUTORIALS[id][0], accent: "#b3261e", textOnly: true, pages: MISTILTEINN_TUTORIALS[id][1].map((text) => ({ text })) });
});
console.log(`${n} passed`);
process.exit(0);
