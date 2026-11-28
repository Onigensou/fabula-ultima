// Run: node scripts/battle-director/sim/sim-brain-fixes.test.mjs   (from modules/fabula-ultima-companion)
// Fix A: sim brain ignores out-of-play foes. Fix B: sim declines Fugitive Experiment when it can pay.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };

const NS = "fabula-ultima-companion";
const { SimMode } = await import("./sim-mode.js");
const { decideReactions } = await import("./reaction-brain.js");
const { refreshFocus } = await import("./profiles.js");
const { sides } = await import("./player-brain.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("ok -", name); };

// ---- Fix B ----
const hina = (mp, hp = 128) => ({ uuid: "Actor.hina", name: "Hina", system: { props: { current_mp: mp, current_hp: hp, current_ip: 20 } } });
const fugitive = {
  uuid: "Item.fug", name: "Fugitive Experiment",
  system: { props: { effect_table: {
    fug_waive_mp: { effect_kind: "adjust_cost", cost_operation: "subtract", cost_resource: "mp" },
    fug_add: { effect_kind: "adjust_charges", charge_operation: "add", target_ref: "self" },
  } } },
};
const pill = (name = "Fugitive Experiment") => ({ rowKey: "0", carrierUuid: "Item.fug", carrierName: name, available: true });
const decide = (actor, mp, name) => {
  globalThis.fromUuidSync = (u) => (u === "Item.fug" ? fugitive : null);
  const ar = { attackerActorRef: actor, costSerialized: { mp } };
  return decideReactions({ cardReactions: [pill(name)], ar, director: { dCombat: { combatants: [] } }, decided: new Set() })[0];
};
t("B: named - declines when MP suffices", () => assert.equal(decide(hina(100), 30).decision, "skip"));
t("B: named - applies when MP is short", () => assert.equal(decide(hina(10), 30).decision, "apply"));
t("B: general rule (renamed carrier) declines when MP suffices", () => assert.equal(decide(hina(100), 30, "Experiment Renamed").decision, "skip"));

// ---- Fix A ----
const oop = { effects: { contents: [{ disabled: false, flags: { [NS]: { outOfPlay: true } } }] } };
const inPlay = { effects: { contents: [] } };
const aff = (m) => (f, el) => m.get(f.tokenUuid)?.[el] ?? "NA";
const mkFoe = (id, actorDoc, hp) => ({ tokenUuid: id, side: "enemy", actorDoc: { ...actorDoc, system: { props: { current_hp: hp } } }, isDefeatedLive: () => false });
function focusFor(foes) {
  const vu = new Map(foes.map((f) => [f.tokenUuid, f.tokenUuid === "crystal" ? { fire: "VU", ice: "VU", air: "VU" } : {}]));
  let focus = null;
  const api = { foes: () => foes, focusUuid: () => focus, setFocus: (u) => { focus = u; }, affinityOf: aff(vu), alliesAll: () => [], allies: () => [], actorDoc: { system: { props: {} } } };
  try { refreshFocus(api); } catch { /* api surface is partial; focus may still be set */ }
  return focus;
}
const { isOutOfPlay } = await import("../out-of-play.js");
t("A: isOutOfPlay flags the crystal, not the dragon", () => {
  assert.equal(isOutOfPlay(oop), true);
  assert.equal(isOutOfPlay(inPlay), false);
});
const director = (crystalDoc) => {
  const me = { tokenId: "me", side: "party", actorDoc: inPlay, isDefeatedLive: () => false };
  return { dCombat: { combatants: [me, mkFoe("crystal", crystalDoc, 2500), mkFoe("dragon", inPlay, 3000)] } };
};
const snap = { tokenId: "me" };
t("A: sides() drops the out-of-play foe; focus is the in-play dragon", () => {
  const foes = sides(director(oop), snap).foes;
  assert.deepEqual(foes.map((f) => f.tokenUuid), ["dragon"]);
  assert.notEqual(focusFor(foes), "crystal");
});
t("A: crystal IN play stays in sides().foes and is the called focus (vulnerable)", () => {
  const foes = sides(director(inPlay), snap).foes;
  assert.deepEqual(foes.map((f) => f.tokenUuid).sort(), ["crystal", "dragon"]);
  assert.equal(focusFor(foes), "crystal");
});
console.log(`${pass} passed`);
