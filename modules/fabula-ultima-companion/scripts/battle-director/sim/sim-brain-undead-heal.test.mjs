// Run: node scripts/battle-director/sim/sim-brain-undead-heal.test.mjs   (from modules/fabula-ultima-companion)
// Sim party brain vs healing that HARMS (2026-11-30): an Undead / Zombie ally (engine rule:
// skill-formulas shouldReverseHeal) is never a heal target and never counts as needing
// healing; an optional spread leaves him out; a forced all-allies heal or a Potion Rain
// spread is scored (good done - harm) and skipped when it would defeat him; ordinary allies
// are healed exactly as before; the tracker no longer calls heal damage a Grappling splash,
// and counts a real splash whose row is not in perTargetResults.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Hooks", "foundry", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [], Dice: { randomUniform: () => 0.5 } };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null }, items: [] };
globalThis.fromUuidSync = () => null;

const NS = "fabula-ultima-companion";
const { SimMode } = await import("./sim-mode.js");
const PB = await import("./player-brain.js");
const PR = await import("./profiles.js");
const G = await import("./grapple-brain.js");
const U = await import("./undead-heal-brain.js");
const { decideReactions } = await import("./reaction-brain.js");

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ── fixtures ────────────────────────────────────────────────────────────────
let uid = 0;
const item = (name, props) => ({ name, uuid: `Item.${name.replace(/\W/g, "")}${++uid}`, system: { props } });
const grant = (amount) => ({ 0: { effect_kind: "grant", grant_resource: "hp", grant_amount: amount, target_ref: "action_targets" } });
const HEAL = item("Heal", { skill_type: "Spell", type_damage: "healing", damage_bonus: "0", cost: "10 x T MP", skill_target: "Up to three creatures", isCheck: false,
  effect_table: grant("40 + 10 * floor(min(CHAR_LEVEL, 40) / 20)") });
const REMEDY = item("Remedy", { skill_type: "Active", type_damage: "Heal", damage_bonus: "100", cost: "", skill_target: "One Creature", isCheck: false, effect_table: grant("100") });
const ZERO = item("Zero Power: X", { skill_type: "Active", type_damage: "Heal", cost: "", skill_target: "All Ally", isCheck: false, isZeroPower: true,
  effect_table: { 0: { effect_kind: "chain" }, 1: { effect_kind: "grant", grant_resource: "hp", grant_amount: "40 + floor(CHAR_LEVEL / 2)", target_ref: "action_targets" } } });
const LUX = item("Lux", { skill_type: "Spell", type_damage: "light", damage_bonus: "15", cost: "10 x T MP", skill_target: "Up to three creatures", isCheck: true, defense_target_type: "mdef" });

const dc = (id, actorDoc, side = "party") => ({ tokenId: id, tokenUuid: `tok.${id}`, name: actorDoc.name, side, actorDoc, isDefeatedLive: () => false });
const doc = (name, hp, max, extra = {}) => ({ uuid: `Actor.${name.toLowerCase()}`, name, effects: [], items: extra.items ?? [], flags: extra.flags ?? {},
  system: { props: { current_hp: hp, max_hp: max, current_mp: 100, max_mp: 100, level: 47, species: "Human", ...(extra.props ?? {}) } } });
const undead = (hp, max = 300, flags = {}) => doc("Drakoza (Reanimated)", hp, max, { props: { species: "UNDEAD" }, flags });
const dragon = () => dc("dragon", doc("Nidhogg", 700, 700), "enemy");

function board({ actor = "blanche", drakHp = 30, keren = [60, 100], hina = [30, 100], flags = {}, items = [HEAL] } = {}) {
  const blanche = dc("blanche", doc("Blanche", 120, 120, { items }));
  const rows = [blanche, dc("keren", doc("Keren", keren[0], keren[1])), dc("hina", doc("Hina", hina[0], hina[1])), dc("drak", undead(drakHp, 300, flags)), dragon()];
  const director = { dCombat: { round: 3, combatants: rows } };
  const me = rows.find((c) => c.tokenId === actor);
  const api = PB.makePolicyApi(director, { tokenId: actor }, me, []);
  return { api, director, rows, byId: Object.fromEntries(rows.map((r) => [r.tokenId, r])) };
}
const targetsOf = (bundle) => bundle?.targetUuids ?? [];
const notes = (kind = "undead-heal") => SimMode.transcript.filter((e) => e.kind === kind).map((e) => e.text);
const sim = (fn) => () => { SimMode.begin({ pace: "fast" }); try { return fn(); } finally { SimMode.end(); } };

// ── the engine's own rule ───────────────────────────────────────────────────
t("isHealHarmed asks the engine: Undead species yes, a human no, an exempt Undead no, a Zombie status yes", () => {
  assert.equal(U.isHealHarmed(undead(30)), true);
  assert.equal(U.isHealHarmed(doc("Blanche", 50, 100)), false);
  assert.equal(U.isHealHarmed(undead(30, 300, { [NS]: { healReversalExempt: true } })), false);
  const z = doc("Zed", 50, 100); z.effects = [{ name: "Zombie", disabled: false, statuses: ["zombie"] }];
  assert.equal(U.isHealHarmed(z), true);
});
t("hpHealOf reads the grant row by behaviour, evaluating the level formula (Heal at level 47 = 60)", () => {
  assert.deepEqual(U.hpHealOf(HEAL, { level: 47 }), { heals: true, amount: 60 });
  assert.equal(U.hpHealOf(REMEDY).amount, 100);
  assert.equal(U.hpHealOf(LUX).heals, false);
});

// ── the ally lists ──────────────────────────────────────────────────────────
t("api.allies() keeps him (buffs, Protect), api.healAllies() does not", () => {
  const { api } = board();
  assert.ok(api.allies().some((d) => d.tokenId === "drak"));
  assert.ok(!api.healAllies().some((d) => d.tokenId === "drak"));
  assert.equal(api.healAllies().length, api.allies().length - 1);
});
t("he does not count as someone who needs healing (KO-risk list for the HP-item / revive gates)", () => {
  const { api } = board({ drakHp: 5, keren: [90, 100], hina: [95, 100] });
  const dying = PR.healTargets(api).filter((d) => d.actorDoc.system.props.current_hp / d.actorDoc.system.props.max_hp <= PR.TUNING.healKoRiskFraction);
  assert.equal(dying.length, 0);
  assert.equal(PR.partyPressure(api).under, false, "no pressure from an ally nobody may heal");
});

// ── single-target: never picks him ─────────────────────────────────────────
t("single-target heal on him is refused; on an ordinary ally it is built as before", sim(() => {
  const { api, byId } = board({ items: [REMEDY] });
  assert.equal(api.castOn(REMEDY, [byId.drak]), null);
  assert.deepEqual(targetsOf(api.castOn(REMEDY, [byId.keren])), ["tok.keren"]);
  assert.equal(api.useItem(REMEDY, [byId.drak]), null);
  assert.deepEqual(targetsOf(api.useItem(REMEDY, [byId.keren])), ["tok.keren"]);
  assert.equal(api.createItem({ doc: REMEDY, itemUuid: REMEDY.uuid, key: "r", ipCost: 2, name: "Remedy" }, [byId.drak]), null);
  const n = notes();
  assert.ok(n.length >= 3 && n.every((x) => x.startsWith("avoided:")), n.join(" | "));
}));
t("Blanche's real team-heal policy never aims at him, and still heals the hurt humans", sim(() => {
  const { api } = board({ drakHp: 20, keren: [20, 100], hina: [30, 100] });
  const bundle = PR.teamHealPolicy({ spellName: "Heal", mpPerTarget: 10 })(api);
  assert.ok(bundle, "heals somebody");
  assert.deepEqual(targetsOf(bundle).sort(), ["tok.hina", "tok.keren"]);
  assert.equal(notes().length, 0, "nothing had to be steered: he was never offered");
}));
t("only the Undead is hurt: no heal is cast at all", sim(() => {
  const { api } = board({ drakHp: 5, keren: [100, 100], hina: [100, 100] });
  assert.equal(PR.teamHealPolicy({ spellName: "Heal", mpPerTarget: 10 })(api), null);
}));

// ── optional spread: excluded ──────────────────────────────────────────────
t("an optional 'up to three' heal handed him anyway leaves him out and says so", sim(() => {
  const { api, byId } = board();
  const b = api.castOn(HEAL, [byId.drak, byId.keren, byId.hina]);
  assert.deepEqual(targetsOf(b), ["tok.keren", "tok.hina"]);
  assert.match(notes()[0], /^avoided: Blanche leaves him out: Heal would hurt Drakoza \(Reanimated\) \(30 HP, would take 30, defeated\)/);
}));
t("an optional heal whose ONLY target is him is skipped", sim(() => {
  const { api, byId } = board();
  assert.equal(api.castOn(HEAL, [byId.drak]), null);
  assert.match(notes()[0], /^avoided: Blanche skips it/);
}));

// ── forced all-allies heal: scored down / skipped ──────────────────────────
t("forced all-allies heal that would defeat him is skipped", sim(() => {
  const { api } = board({ drakHp: 30, keren: [10, 100], hina: [10, 100] });
  assert.equal(api.castOn(ZERO, api.allies()), null);
  assert.match(notes()[0], /^avoided: Blanche skips it: Zero Power: X would hurt Drakoza.*defeated/);
}));
t("forced all-allies heal that does not defeat him but does more harm than good is skipped", sim(() => {
  const { api } = board({ drakHp: 250, keren: [95, 100], hina: [98, 100] });   // good ~7, harm 63
  assert.equal(api.castOn(ZERO, api.allies()), null);
}));
t("forced all-allies heal is still cast when the good clearly outweighs a survivable harm", sim(() => {
  const { api } = board({ drakHp: 250, keren: [10, 100], hina: [10, 100] });   // good 63+63, harm 63
  const b = api.castOn(ZERO, api.allies());
  assert.ok(b, "cast");
  assert.ok(targetsOf(b).includes("tok.drak"), "he cannot be left out of an all-allies cast");
  assert.equal(notes().length, 0, "avoided is for steered/skipped; the harm is logged by the tracker when it lands");
}));
t("guardHeal numbers: all-allies, net = good - harm", () => {
  const { rows } = board({ drakHp: 250, keren: [10, 100], hina: [10, 100] });
  const g = U.guardHeal({ item: ZERO, targetDcs: rows.slice(0, 4), level: 47 });
  assert.equal(g.verdict, "accepted");
  assert.equal(g.harm, 63);
  assert.ok(g.good >= 126, `good ${g.good}`);
});

// ── Potion Rain ────────────────────────────────────────────────────────────
function rain(party) {
  const rows = party.map(([id, name, hp, max, isUndead]) => { const d = dc(id, doc(name, hp, max), "party"); if (isUndead) d.actorDoc.system.props.species = "UNDEAD"; return d; });
  const director = { dCombat: { combatants: [...rows, dragon()] } };
  return decideReactions({ cardReactions: [{ rowKey: "0", carrierUuid: "Item.pr", carrierName: "Potion Rain", available: true }],
    ar: { attackerActorRef: rows[0].actorDoc, perTargetResults: [] }, director, decided: new Set() })[0];
}
t("Potion Rain is skipped when the spread would defeat the Undead ally", sim(() => {
  const v = rain([["zarg", "Zarg", 60, 120], ["keren", "Keren", 40, 100], ["drak", "Drakoza", 30, 300, true]]);
  assert.equal(v.decision, "skip");
  assert.match(notes()[0], /^avoided: Potion Rain skipped: the spread would hurt Drakoza/);
}));
t("Potion Rain is skipped when it hurts him more than it heals the others", sim(() => {
  const v = rain([["zarg", "Zarg", 118, 120], ["keren", "Keren", 98, 100], ["drak", "Drakoza", 250, 300, true]]);
  assert.equal(v.decision, "skip");
}));
t("Potion Rain with ordinary allies is taken exactly as before (no-regression)", sim(() => {
  assert.equal(rain([["zarg", "Zarg", 60, 120], ["keren", "Keren", 40, 100], ["hina", "Hina", 100, 100]]).decision, "apply");
  assert.equal(notes().length, 0);
}));
t("Potion Rain is still taken when the good outweighs a survivable harm", sim(() => {
  assert.equal(rain([["zarg", "Zarg", 10, 120], ["keren", "Keren", 10, 100], ["drak", "Drakoza", 250, 300, true]]).decision, "apply");
}));

// ── tracker labels ─────────────────────────────────────────────────────────
t("heal damage on a held Undead ally is NOT a splash: the grappler is not a target and no row is added", () => {
  const ar = { targets: [{ tokenUuid: "tok.drak" }, { tokenUuid: "tok.hina" }], perTargetResults: [{ tokenUuid: "tok.drak" }, { tokenUuid: "tok.hina" }] };
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.drak", performerSide: "party", performerTok: "tok.zarg", grappler: { tokenUuid: "tok.dragon" }, ar }), false);
});
t("a real splash counts even when the added row is missing from perTargetResults (targets [dragon, victim])", () => {
  const grappler = { tokenUuid: "tok.dragon" };
  const ar = { targets: [{ tokenUuid: "tok.dragon" }, { tokenUuid: "tok.drak", addedVia: { via: "Grappling" } }], perTargetResults: [{ tokenUuid: "tok.dragon" }] };
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.drak", performerSide: "party", performerTok: "tok.kalina", grappler, ar }), true);
  const ar2 = { targets: [{ tokenUuid: "tok.dragon" }, { tokenUuid: "tok.drak" }], perTargetResults: [{ tokenUuid: "tok.dragon" }] };
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.drak", performerSide: "party", performerTok: "tok.kalina", grappler, ar: ar2 }), true, "both are targets");
});
t("tracker hooks: Kalina's splash (40) counts as splash; Zarg's Remedy on the same held Undead is logged harmed, not splash", sim(() => {
  const H = {}; const hooks = { on: (k, f) => { (H[k] ??= []).push(f); } };
  G.resetGrappleStats("c-undead");
  const drakDoc = undead(73);
  drakDoc.effects = [{ name: "Grappled", disabled: false, flags: { [NS]: { directorAppliedBy: { reactorTokenUuid: "tok.dragon", reactorActorUuid: "Actor.nidhogg" } } } }];
  const drak = dc("drak", drakDoc), zarg = dc("zarg", doc("Zarg", 100, 100)), kalina = dc("kalina", doc("Kalina", 100, 100)), dr = dragon();
  const director = { combatId: "c-undead", dCombat: { round: 2, combatants: [drak, zarg, kalina, dr], current: kalina }, ctx: { actionResult: null } };
  G.installGrappleTracker({ hooks, getDirector: () => director, force: true });
  const fire = (actor, hp) => H.preUpdateActor.forEach((f) => f(actor, { system: { props: { current_hp: hp } } }));
  director.ctx.actionResult = { skillName: "Skyfall Dive", targets: [{ tokenUuid: "tok.dragon" }, { tokenUuid: "tok.drak", addedVia: { via: "Grappling" } }], perTargetResults: [{ tokenUuid: "tok.dragon" }] };
  fire(drakDoc, 33);                       // -40 splash
  drakDoc.system.props.current_hp = 33;
  director.dCombat.current = zarg; director.dCombat.round = 3;
  director.ctx.actionResult = { skillName: "Remedy", targets: [{ tokenUuid: "tok.drak" }, { tokenUuid: "tok.hina" }], perTargetResults: [{ tokenUuid: "tok.drak" }, { tokenUuid: "tok.hina" }] };
  fire(drakDoc, 0);                        // -33 heal reversed
  const s = G.grappleStats();
  assert.equal(s.splash, 1);
  assert.equal(s.splashHp, 40);
  const harmed = notes();
  assert.equal(harmed.length, 1);
  assert.equal(harmed[0], "harmed: Drakoza (Reanimated) takes 33 from Zarg's Remedy (R3)");
}));
t("an ordinary ally's HP loss from a friendly action is not logged as harmed", () => {
  const ok = U.isHealHarmHit({ victimDoc: doc("Keren", 50, 100), victimSide: "party", victimTok: "tok.keren", performerSide: "party", performerTok: "tok.zarg", loss: 10, ar: { targets: [{ tokenUuid: "tok.keren" }] } });
  assert.equal(ok, false);
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n   ", e?.stack?.split("\n").slice(0, 4).join("\n    ") ?? e); }
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
