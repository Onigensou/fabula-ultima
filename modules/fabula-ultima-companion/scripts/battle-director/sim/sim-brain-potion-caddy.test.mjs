// Run: node scripts/battle-director/sim/sim-brain-potion-caddy.test.mjs   (from modules/fabula-ultima-companion)
// The party defers MP potions to its caddy (Zarg) only while he can actually pay: the
// "can he?" read must use the same IP-minus-reserve sum he uses himself (run 9, 2026-12-13).
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };

const { canPayForRestore } = await import("./player-brain.js");
const { TUNING } = await import("./profiles.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("ok -", name); };

// An IP-priced augment (Zarg's Gadgets): no target, a reaction trigger, cost in IP.
const gadgets = { name: "Gadgets", system: { props: { skill_target: "-", cost: "2 IP", reaction_config_table: { 0: { reaction_trigger: "creature_performs_action" } } } } };
const actor = (ip, items = []) => ({ name: "X", items, system: { props: { current_ip: ip } } });
const elixir = { doc: { name: "Elixir", system: { props: { type_damage: "MP", damage_bonus: 50 } } }, ipCost: 2 };
const appleJuice = { doc: { name: "Apple Juice", system: { props: { effect_table: { a: { effect_kind: "grant", grant_resource: "hp", grant_amount: 30 } } } } }, ipCost: 1 };
const R = TUNING.itemIpReserve;   // 4 today

t("reserve is the augment owner's (sanity)", () => assert.ok(R > 0));
t("caddy with an IP augment and only reserve + 1 IP can NOT pay for an Elixir", () => {
  assert.equal(canPayForRestore(actor(R + 1, [gadgets]), "mp", [elixir]), false);
});
t("old bug shape: 2..reserve+1 IP read as 'can restore' — now false across that band", () => {
  for (let ip = 2; ip < R + 2; ip++) assert.equal(canPayForRestore(actor(ip, [gadgets]), "mp", [elixir]), false, `ip=${ip}`);
});
t("caddy with reserve + Elixir cost CAN pay", () => {
  assert.equal(canPayForRestore(actor(R + 2, [gadgets]), "mp", [elixir]), true);
});
t("no augment: 2 IP is enough for an Elixir", () => {
  assert.equal(canPayForRestore(actor(2), "mp", [elixir]), true);
  assert.equal(canPayForRestore(actor(1), "mp", [elixir]), false);
});
t("prices by the cheapest recipe for THAT resource (Apple Juice is HP, not MP)", () => {
  assert.equal(canPayForRestore(actor(1), "hp", [elixir, appleJuice]), true);
  assert.equal(canPayForRestore(actor(1), "mp", [elixir, appleJuice]), false);
});
t("no recipe list -> 2 IP default", () => {
  assert.equal(canPayForRestore(actor(2), "mp", []), true);
  assert.equal(canPayForRestore(actor(1), "mp"), false);
});
console.log(`${pass} passed`);
