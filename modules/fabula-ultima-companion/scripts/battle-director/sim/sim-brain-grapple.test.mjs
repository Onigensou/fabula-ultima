// Run: node scripts/battle-director/sim/sim-brain-grapple.test.mjs   (from modules/fabula-ultima-companion)
// Sim party brain vs Grappled (2026-11-30): the victim breaks free (Objective), the others hold
// fire on the grappler when the splash would endanger the victim, a harmless splash is
// accepted, nothing changes when nobody is held, the choices are deterministic, and the
// tracker classifies starts / frees / falls / splash hits for the balance-run log.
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
const E = await import("./damage-estimate.js");
const PB = await import("./player-brain.js");
const PR = await import("./profiles.js");
const G = await import("./grapple-brain.js");

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ── fixtures ────────────────────────────────────────────────────────────────
let uid = 0;
const item = (name, props) => ({ name, uuid: `Item.${name.replace(/\W/g, "")}${++uid}`, system: { props } });
const spell = (name, props) => item(name, { skill_type: "Spell", defense_target_type: "mdef", isCheck: true, ...props });
const LUX = spell("Lux", { type_damage: "light", damage_bonus: "15", cost: "10 x T MP", skill_target: "Up to three creatures" });
const ICEBERG = spell("Iceberg", { type_damage: "Ice", damage_bonus: "25", cost: "20 MP", skill_target: "One creature" });
const HEAL = spell("Heal", { type_damage: "healing", cost: "10 x T MP", skill_target: "Up to three creatures", isCheck: false });
const METEOR = item("Meteor", { skill_type: "Active", type_damage: "fire", damage_bonus: "30", isCheck: false, skill_target: "All enemies", cost: "" });

const grappledBy = (tok, actor) => ({ name: "Grappled", disabled: false, flags: { [NS]: { directorAppliedBy: { reactorTokenUuid: tok, reactorActorUuid: actor } } } });
const dc = (id, actorDoc, side) => ({ tokenId: id, tokenUuid: `tok.${id}`, name: actorDoc.name, side, actorDoc, isDefeatedLive: () => false });
const hinaDoc = (mp = 122) => ({ uuid: "Actor.hina", name: "Hina", effects: [], items: [LUX, ICEBERG, HEAL],
  system: { props: { current_mp: mp, max_mp: 122, current_hp: 128, max_hp: 128, level: 47, ins_current: 12, wlp_current: 10, check_mod_all: 1, check_mod_magic: 6, extra_damage_mod_all: 2, dex_current: 6, mig_current: 8 } } });
const pcDoc = (name, hp, max, { held = false, dex = 8, mig = 8, def = 11 } = {}) => ({ uuid: `Actor.${name.toLowerCase()}`, name, items: [],
  effects: held ? [grappledBy("tok.dragon", "Actor.dragon")] : [],
  system: { props: { current_hp: hp, max_hp: max, defense: def, magic_defense: 10, dex_current: dex, mig_current: mig, current_mp: 50, max_mp: 50 } } });
const dragonDoc = () => ({ uuid: "Actor.dragon", name: "Nidhogg", effects: [], system: { props: { current_hp: 700, max_hp: 700, defense: 18, magic_defense: 18, arcane_ef: 100 } } });
const fragDoc = () => ({ uuid: "Actor.frag", name: "Hina's Fragment", effects: [], system: { props: { current_hp: 60, max_hp: 60, defense: 8, magic_defense: 8 } } });
const DRAGON_AFF = { light: "VU", poison: "IM", dark: "RS", fire: "RS" };
const affOf = (dc0, el) => (dc0?.tokenUuid === "tok.dragon" ? (DRAGON_AFF[String(el).toLowerCase()] ?? "NA") : "NA");

// Board: Hina acting (or `actor`), Keren at `kerenHp` (held or not), the dragon, optional fragment.
function board({ actor = "hina", kerenHp = 40, kerenMax = 65, held = true, fragment = false, extraAllies = [] } = {}) {
  const hina = dc("hina", hinaDoc(), "party");
  const keren = dc("keren", pcDoc("Keren", kerenHp, kerenMax, { held }), "party");
  const dragon = dc("dragon", dragonDoc(), "enemy");
  const combatants = [hina, keren, dragon, ...extraAllies, ...(fragment ? [dc("frag", fragDoc(), "enemy")] : [])];
  const director = { dCombat: { round: 3, combatants } };
  const me = combatants.find((c) => c.tokenId === actor);
  const api = PB.makePolicyApi(director, { tokenId: actor }, me, []);
  api.affinityOf = affOf;
  return { api, director, hina, keren, dragon, me };
}

// ── who is held ─────────────────────────────────────────────────────────────
t("heldAllies: Keren (Grappled, stamped by the dragon's token) is held by the dragon", () => {
  const { api } = board();
  const held = api.held();
  assert.equal(held.length, 1);
  assert.equal(held[0].victim.name, "Keren");
  assert.equal(held[0].grappler.name, "Nidhogg");
});
t("heldAllies: a grappler out of play (not among foes) holds nothing that matters", () => {
  const keren = dc("keren", pcDoc("Keren", 40, 65, { held: true }), "party");
  assert.deepEqual(G.heldAllies([keren], []), []);
});

// ── attacks normally when nobody is held ────────────────────────────────────
t("nobody held: Hina's best spell is Lux on the dragon and nothing is refused", () => {
  const { api } = board({ held: false });
  const plan = api.bestDamaging({ types: ["spell"] });
  assert.equal(plan?.item?.name, "Lux");
  assert.deepEqual(plan.targets.map((d) => d.tokenId), ["dragon"]);
  assert.ok(api.castOn(LUX, plan.targets));
  assert.equal(api.grappleRefused().length, 0);
});

// ── holds fire when the splash is dangerous ─────────────────────────────────
t("danger: Lux on the dragon would splash Keren (40/65) below Crisis -> planner skips the dragon", () => {
  const { api } = board({ kerenHp: 40 });
  const r = api.grappleRefusal(LUX, [api.foes()[0]]);
  assert.ok(r?.dangerous, "refused");
  assert.equal(r.victim.name, "Keren");
  assert.ok(r.dmg > 7, `splash dmg ${r.dmg}`);
  assert.equal(api.bestDamaging({ types: ["spell"] }), null, "no safe target -> no plan");
});
t("danger: with a Soul Fragment on the field, Hina redirects her spell onto the fragment", () => {
  const { api } = board({ kerenHp: 40, fragment: true });
  const plan = api.bestDamaging({ types: ["spell"] });
  assert.ok(plan, "a plan");
  assert.deepEqual(plan.targets.map((d) => d.tokenId), ["frag"]);
});
t("danger: castOn refuses a fixed-target cast at the grappler (policy falls through)", () => {
  const { api, dragon } = board({ kerenHp: 40 });
  assert.equal(api.castOn(ICEBERG, [dragon]), null);
  assert.ok(api.grappleRefused().length >= 1);
});
t("danger: an ALL-enemies action cannot leave the grappler out -> planOn drops it whole", () => {
  const { api } = board({ kerenHp: 40, fragment: true });
  const o = { affinityOf: affOf, avoid: (i, d) => api.grappleAvoid(i, d) };
  assert.equal(E.planOn(hinaDoc(), METEOR, api.foes(), o), null);
  assert.ok(E.planOn(hinaDoc(), METEOR, api.foes(), { affinityOf: affOf }), "without the guard it plans");
});
t("danger: Hina's whole policy no longer aims at the dragon while Keren is in danger", () => {
  const { api } = board({ kerenHp: 40, fragment: true });
  api.hasAe = () => true;   // Acceleration up -> skip it
  const b = PR.PROFILES.Hina.policy(api);
  assert.ok(!b || !b.targetUuids.includes("tok.dragon"), `got ${JSON.stringify(b)}`);
});
t("danger: an already-in-Crisis victim is protected from a hit that leaves them at <= 25%", () => {
  assert.equal(G.splashDangerous({ system: { props: { current_hp: 30, max_hp: 100 } } }, 6), true);   // 24 <= 25
  assert.equal(G.splashDangerous({ system: { props: { current_hp: 30, max_hp: 100 } } }, 4), false);  // 26
  assert.equal(G.splashDangerous({ system: { props: { current_hp: 60, max_hp: 100 } } }, 10), true);  // 50 = Crisis line
  assert.equal(G.splashDangerous({ system: { props: { current_hp: 60, max_hp: 100 } } }, 9), false);  // 51
  assert.equal(G.splashDangerous({ system: { props: { current_hp: 10, max_hp: 100 } } }, 0), false);  // nothing lands
});
t("hold fire: the held ally is healed instead (Heal on Keren), not attacked", () => {
  const { api, me, dragon } = board({ kerenHp: 40 });
  assert.equal(api.castOn(LUX, [dragon]), null);
  const s = G.holdFireSupport({ held: api.held(), selfDc: me, findItem: (n) => api.findItem(n), castOn: (i, d) => api.castOn(i, d) });
  assert.equal(s?.bundle?._name, "Heal");
  assert.deepEqual(s.bundle.targetUuids, ["tok.keren"]);
});

// ── a harmless splash is accepted ───────────────────────────────────────────
t("harmless: Keren at 180/200 can take a Lux splash -> Hina still casts at the dragon", () => {
  const { api } = board({ kerenHp: 180, kerenMax: 200 });
  const plan = api.bestDamaging({ types: ["spell"] });
  assert.equal(plan?.item?.name, "Lux");
  assert.deepEqual(plan.targets.map((d) => d.tokenId), ["dragon"]);
  assert.equal(api.grappleRefused().length, 0);
});
t("harmless: a non-damaging harmful action (Stop) on the grappler is never held", () => {
  const STOP = spell("Stop", { type_damage: "", cost: "10 MP", skill_target: "One creature", isCheck: false });
  const { api, dragon } = board({ kerenHp: 5 });
  assert.ok(api.castOn(STOP, [dragon]));
});
t("victim: Keren's OWN attack never splashes onto herself -> she is free to hit the dragon", () => {
  const { api } = board({ actor: "keren", kerenHp: 20 });
  const o = { affinityOf: affOf, avoid: (i, d) => api.grappleAvoid(i, d) };
  assert.ok(E.planOn(hinaDoc(), LUX, api.foes(), o), "Lux at the dragon is allowed for the victim");
  assert.equal(api.grappleRefused().length, 0);
});

// ── frees when possible ─────────────────────────────────────────────────────
t("break free: the victim declares the Break Free Objective when it is legal", () => {
  const { api, keren } = board({ actor: "keren" });
  const c = G.breakFreeChoice({ selfDc: keren, held: api.held(), side: api.alliesAll(), available: true, dl: 10 });
  assert.deepEqual(c?.bundle, { command: "Objective", objectiveId: "break_free", _name: "Break Free" });
  assert.ok(c.chance > 0.4 && c.chance < 0.5, `d8+d8 vs 10: ${c.chance}`);
  assert.equal(c.grappler.name, "Nidhogg");
});
t("break free: not when the Objective is unavailable, nobody else could splash, or the odds are hopeless", () => {
  const { api, keren } = board({ actor: "keren" });
  assert.equal(G.breakFreeChoice({ selfDc: keren, held: api.held(), side: api.alliesAll(), available: false }), null);
  assert.equal(G.breakFreeChoice({ selfDc: keren, held: api.held(), side: [keren], available: true }), null);
  const weak = dc("keren", pcDoc("Keren", 40, 65, { held: true, dex: 4, mig: 4 }), "party");
  assert.equal(G.breakFreeChoice({ selfDc: weak, held: [{ victim: weak, grappler: api.foes()[0] }], side: api.alliesAll(), available: true, dl: 10 }), null);
  // each refusal names its own reason (the run-11 note merged two of them)
  const why = {};
  G.breakFreeChoice({ selfDc: weak, held: [{ victim: weak, grappler: api.foes()[0] }], side: api.alliesAll(), available: true, dl: 10, why });
  assert.match(why.reason, /^chance too low: \d+% \(d4\+d4 vs DL 10\), needs 25%$/);
  G.breakFreeChoice({ selfDc: keren, held: api.held(), side: [keren], available: true, why });
  assert.equal(why.reason, "nobody else could hit the grappler");
});
t("break free: an ally who is NOT held never gets the bundle (only the victim can end it)", () => {
  const { api, hina } = board();
  assert.equal(G.breakFreeChoice({ selfDc: hina, held: api.held(), side: api.alliesAll(), available: true }), null);
});
t("break free (wired): decidePlayerAction -> the victim's turn is the Objective, validated by objectives.js", async () => {
  // The real Break Free option item, as authored (MV3cvmYEtB1N6TmA) minus its gate formula.
  globalThis.game.items = [{ type: "equippableItem", name: "Break Free", uuid: "Item.MV3cvmYEtB1N6TmA", img: "",
    flags: { [NS]: { coreAction: "objective:break_free", objectiveScope: "all" } },
    system: { props: { skill_target: "Self", isCheck: true, rolled_atr1: "DEX", rolled_atr2: "MIG", check_difficulty_level: "10", cost: "" } } }];
  try {
    const { director } = board({ actor: "keren" });
    director.ctx = {};   // a live director always has one
    const b = await PB.decidePlayerAction(director, { tokenId: "keren", name: "Keren" }, new Set());
    assert.deepEqual(b, { command: "Objective", objectiveId: "break_free", _name: "Break Free" });
    // TARGET reads ctx.objectiveRow; the machine-declare path skips DECLARE's backstop that
    // stamps it, so the brain must (run 11: the action bounced back to DECLARE without it).
    assert.equal(director.ctx?.objectiveRow?.id, "break_free", "validated row stamped for TARGET");
    assert.equal(director.ctx.objectiveRow.uuid, "Item.MV3cvmYEtB1N6TmA");
    // bounced once already this turn -> not offered again
    const b2 = await PB.decidePlayerAction(director, { tokenId: "keren", name: "Keren" }, new Set(["break free"]));
    assert.notEqual(b2?.command, "Objective");
    // Dazed greys the Objective blade -> no Break Free
    const b3 = await PB.decidePlayerAction(director, { tokenId: "keren", name: "Keren", blockedActions: [{ label: "Objective", reason: "Dazed" }] }, new Set());
    assert.notEqual(b3?.command, "Objective");
  } finally { globalThis.game.items = []; }
});

// ── determinism ─────────────────────────────────────────────────────────────
t("determinism: same board -> same choices, and the grapple path draws no randomness", () => {
  const run = () => {
    const { api, keren } = board({ kerenHp: 40, fragment: true });
    api.hasAe = () => true;
    const plan = api.bestDamaging({ types: ["spell"] });
    const pol = PR.PROFILES.Hina.policy(api);
    const bf = G.breakFreeChoice({ selfDc: keren, held: api.held(), side: api.alliesAll(), available: true, dl: 10 });
    return JSON.stringify({ plan: plan && [plan.item.name, plan.targets.map((d) => d.tokenId), plan.ev], pol, bf: bf && [bf.bundle, bf.chance], refused: api.grappleRefused().map((r) => [r.item, r.dmg, r.hpAfter]) });
  };
  const rnd = Math.random;
  Math.random = () => { throw new Error("Math.random used"); };
  try {
    const a = run(), b = run();
    assert.equal(a, b);
  } finally { Math.random = rnd; }
});

// ── logging: the counters the balance run reads ─────────────────────────────
t("tracker: classifyGrappleEnd sorts fell / freed by action / freed by the free check / other", () => {
  assert.equal(G.classifyGrappleEnd({ victimHp: 0 }), "fell");
  assert.equal(G.classifyGrappleEnd({ victimHp: 30, victimDefeated: true }), "fell");
  assert.equal(G.classifyGrappleEnd({ victimHp: 30, isCurrent: true, pendingRound: 4, round: 4 }), "freed-action");
  assert.equal(G.classifyGrappleEnd({ victimHp: 30, isCurrent: true, pendingRound: 3, round: 4 }), "freed-check");
  assert.equal(G.classifyGrappleEnd({ victimHp: 30, isCurrent: false }), "ended-other");
});
t("tracker: a splash hit = an ally's action whose targets include the held unit AND its grappler", () => {
  const ar = { perTargetResults: [{ tokenUuid: "tok.dragon" }, { tokenUuid: "tok.keren" }] };
  const grappler = { tokenUuid: "tok.dragon" };
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.keren", performerSide: "party", performerTok: "tok.hina", grappler, ar }), true);
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.keren", performerSide: "enemy", performerTok: "tok.dragon", grappler, ar }), false, "the dragon's own hit");
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.keren", performerSide: "party", performerTok: "tok.keren", grappler, ar }), false, "her own action");
  assert.equal(G.isSplashHit({ victimSide: "party", victimTok: "tok.keren", performerSide: "party", performerTok: "tok.hina", grappler, ar: { perTargetResults: [{ tokenUuid: "tok.dragon" }] } }), false);
});
t("tracker: hooks count start, splash HP, break-free declared + freed by action, and a fall", () => {
  const H = {}; const hooks = { on: (k, f) => { (H[k] ??= []).push(f); } };
  const { director, keren, hina } = board({ actor: "keren" });
  director.combatId = "c-test";
  director.dCombat.current = keren;
  director.ctx = { actionResult: null };
  G.installGrappleTracker({ hooks, getDirector: () => director, force: true });
  SimMode.begin({ pace: "fast" });
  try {
    const ae = keren.actorDoc.effects[0];
    H.createActiveEffect[0]({ ...ae, parent: keren.actorDoc });
    // Hina's Lux on the dragon splashes Keren for 12
    director.dCombat.current = hina;
    director.ctx.actionResult = { skillName: "Lux", perTargetResults: [{ tokenUuid: "tok.dragon" }, { tokenUuid: "tok.keren" }] };
    H.preUpdateActor[0](keren.actorDoc, { system: { props: { current_hp: 28 } } });
    // the dragon's own claw on Keren is not a splash
    director.dCombat.current = director.dCombat.combatants.find((c) => c.tokenId === "dragon");
    H.preUpdateActor[0](keren.actorDoc, { system: { props: { current_hp: 20 } } });
    // Keren declares Break Free in R3 and succeeds on her turn
    director.dCombat.current = keren;
    G.noteBreakFreeDeclared(keren, { name: "Nidhogg" }, 3, 0.45);
    H.deleteActiveEffect[0]({ ...ae, parent: keren.actorDoc });
    // a second grapple ends with Keren at 0 HP
    H.createActiveEffect[0]({ ...ae, parent: keren.actorDoc });
    keren.actorDoc.system.props.current_hp = 0;
    director.dCombat.current = hina;
    H.deleteActiveEffect[0]({ ...ae, parent: keren.actorDoc });
    const s = G.grappleStats();
    assert.equal(s.start, 2);
    assert.equal(s.splash, 1);
    assert.equal(s.splashHp, 12);
    assert.equal(s.breakFreeDeclared, 1);
    assert.equal(s.freedAction, 1);
    assert.equal(s.fell, 1);
    const notes = SimMode.transcript.filter((e) => e.kind === "grapple").map((e) => e.text.split(":")[0]);
    assert.deepEqual(notes, ["start", "splash", "break-free", "freed-action", "start", "fell"]);
  } finally { SimMode.end(); }
});
t("redirect log: one 'redirect' note per refused decision, naming the victim and the choice", () => {
  G.resetGrappleStats("c-redirect");
  SimMode.begin({ pace: "fast" });
  try {
    const { api, dragon } = board({ kerenHp: 40 });
    api.castOn(LUX, [dragon]);
    G.noteRedirect("Hina", { command: "Spell", _name: "Heal" }, api.grappleRefused(), 3);
    const s = G.grappleStats();
    assert.equal(s.redirect, 1);
    const n = SimMode.transcript.filter((e) => e.kind === "grapple").at(-1);
    assert.match(n.text, /^redirect: Hina holds fire on Nidhogg .*splash Keren.*takes Spell "Heal"/);
  } finally { SimMode.end(); }
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n   ", e?.stack?.split("\n").slice(0, 3).join("\n    ") ?? e); }
}
console.log(`${pass} passed, ${fail} failed`);
// The wired decidePlayerAction test and SimMode.begin leave module timers behind (real
// modules on a fake Foundry), which would keep node alive: exit explicitly.
process.exit(fail ? 1 : 0);
