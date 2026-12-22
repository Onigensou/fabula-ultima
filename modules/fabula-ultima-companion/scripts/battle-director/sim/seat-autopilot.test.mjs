// node scripts/battle-director/sim/seat-autopilot.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  actorIdOf, normaliseSeatInput, passiveVerdict, activeOwners,
  decidesFor, standaloneChoice, noteDeclarer, actingNow, withSeatContext,
  seatAutoPick, humanPickOpened, humanPickClosed, anySeated,
  _resetForTest, _seatForTest,
} from "./seat-autopilot.js";
import { SimMode } from "./sim-mode.js";

const ZARG = "ZargZargZargZarg";
const KEREN = "KerenKerenKerenK";
const HINA = "HinaHinaHinaHina";

test("actorIdOf: every shape a decision site holds", () => {
  assert.equal(actorIdOf(ZARG), ZARG);
  assert.equal(actorIdOf(`Actor.${ZARG}`), ZARG);
  assert.equal(actorIdOf(`Scene.abcdefabcdefabcd.Token.abcdefabcdefabcd.Actor.${ZARG}`), ZARG);
  assert.equal(actorIdOf(`Actor.${ZARG}.Item.abcdefabcdefabcd`), ZARG);
  assert.equal(actorIdOf({ documentName: "Actor", id: ZARG }), ZARG);
  assert.equal(actorIdOf({ documentName: "Actor", id: "synthsynthsynths", isToken: true, token: { actorId: ZARG } }), ZARG);
  assert.equal(actorIdOf({ actorDoc: { documentName: "Actor", id: ZARG } }), ZARG);   // DirectorCombatant
  assert.equal(actorIdOf({ actorId: ZARG, name: "Zarg" }), ZARG);                      // turn snapshot
  assert.equal(actorIdOf({ actorUuid: `Actor.${ZARG}` }), ZARG);
  assert.equal(actorIdOf(null), null);
  assert.equal(actorIdOf("Zarg"), null);   // a name is not an id
});

test("normaliseSeatInput: list, single, per-character policy", () => {
  assert.deepEqual(normaliseSeatInput(["Zarg", "Keren"]).map((x) => x.key), ["Zarg", "Keren"]);
  assert.deepEqual(normaliseSeatInput("Zarg"), [{ key: "Zarg", policy: {} }]);
  assert.deepEqual(normaliseSeatInput({ Zarg: { reactions: "skip" } }), [{ key: "Zarg", policy: { reactions: "skip" } }]);
  assert.deepEqual(normaliseSeatInput(null), []);
});

test("passiveVerdict: take by default, per-name override, skip policy", () => {
  assert.equal(passiveVerdict({}, { carrierName: "High Speed" }), true);
  assert.equal(passiveVerdict({ passives: { "High Speed": false } }, { carrierName: "High Speed" }), false);
  assert.equal(passiveVerdict({ reactions: "skip" }, { carrierName: "Acceleration" }), false);
  assert.equal(passiveVerdict({ reactions: "skip", passives: { Acceleration: true } }, { carrierName: "Acceleration" }), true);
});

test("activeOwners: only logged-in non-GM owners count", () => {
  const actor = { ownership: { default: 0, u1: 3, u2: 3, gm: 3, u3: 2 } };
  const users = [
    { id: "u1", name: "P1", active: true, isGM: false },
    { id: "u2", name: "P2", active: false, isGM: false },
    { id: "gm", name: "GM", active: true, isGM: true },
    { id: "u3", name: "P3", active: true, isGM: false },   // observer only
  ];
  assert.deepEqual(activeOwners(actor, users).map((u) => u.name), ["P1"]);
  assert.deepEqual(activeOwners({ ownership: { default: 0 } }, users), []);
});

test("decidesFor: seated only, and never while a full sim runs", () => {
  _resetForTest();
  assert.equal(anySeated(), false);
  assert.equal(decidesFor(ZARG), false);
  _seatForTest(ZARG, "Zarg");
  assert.equal(decidesFor({ actorId: ZARG }), true);
  assert.equal(decidesFor({ actorId: HINA }), false);
  // A full sim already decides for everyone — the seat layer steps aside.
  const desc = Object.getOwnPropertyDescriptor(SimMode, "active");
  Object.defineProperty(SimMode, "active", { configurable: true, get: () => true });
  try { assert.equal(decidesFor(ZARG), false); }
  finally { Object.defineProperty(SimMode, "active", desc); }
  _resetForTest();
});

test("standaloneChoice: null for unseated reactors (their menu stays)", () => {
  _resetForTest();
  _seatForTest(ZARG, "Zarg");
  _seatForTest(KEREN, "Keren", { passives: { "High Speed": false } });
  assert.equal(standaloneChoice({ documentName: "Actor", id: ZARG }, { carrierName: "High Speed" }), true);
  assert.equal(standaloneChoice({ documentName: "Actor", id: KEREN }, { carrierName: "High Speed" }), false);
  assert.equal(standaloneChoice({ documentName: "Actor", id: HINA }, { carrierName: "High Speed" }), null);
  _resetForTest();
});

test("actingNow / seatAutoPick follow the declarer; a human's remote pick blocks it", async () => {
  _resetForTest();
  _seatForTest(ZARG, "Zarg");
  noteDeclarer({ actorId: HINA });
  assert.equal(actingNow(), false);
  noteDeclarer({ actorId: ZARG });
  assert.equal(actingNow(), true);
  assert.equal(seatAutoPick(), true);
  humanPickOpened();
  assert.equal(seatAutoPick(), false);   // Hina's racing copy on the GM screen is hers
  humanPickClosed();
  assert.equal(seatAutoPick(), true);
  // A seated reactor's chain on a human's turn auto-picks only while it runs.
  noteDeclarer({ actorId: HINA });
  let inside = null;
  await withSeatContext({ actorId: ZARG }, async () => { inside = actingNow(); });
  assert.equal(inside, true);
  assert.equal(actingNow(), false);
  // An unseated reactor's chain changes nothing.
  noteDeclarer({ actorId: ZARG });
  await withSeatContext({ actorId: HINA }, async () => { inside = actingNow(); });
  assert.equal(inside, true);   // the declarer (Zarg) is still the one acting
  _resetForTest();
  assert.equal(actingNow(), false);
});

test("slotActorOf: a check slot id names its actor", async () => {
  const { slotActorOf } = await import("./seat-autopilot.js");
  assert.equal(slotActorOf("Actor.AbCdEfGh12345678#0"), "Actor.AbCdEfGh12345678");
  assert.equal(slotActorOf("Scene.s.Token.t.Actor.x#2"), "Scene.s.Token.t.Actor.x");
  assert.equal(slotActorOf(""), null);
  assert.equal(slotActorOf(undefined), null);
});
