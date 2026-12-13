// Army of the Damned phase 3 step C: armyRaisePlan, armyFollowPlan, onRoundStart, revoke on his fall.
//   node scripts/conflict-event/events/soul-tithe-army.test.mjs
// Real DirectorCombat, stand-in fragment documents (no Foundry).
globalThis.Hooks = { on() {}, once() {}, callAll() {}, off() {} };
globalThis.canvas = { scene: null, tokens: { placeables: [] } };
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.CONFIG = {};
globalThis.foundry = { utils: { randomID: () => "t-" + Math.random().toString(36).slice(2) } };
globalThis.game = { user: { isGM: false }, combat: null, items: [], scenes: { contents: [], current: null },
  modules: { get: () => ({ api: {} }) }, settings: { get: () => null, set: () => {} } };

const { armyServantIds, raisedOwnerHp, armyRaisePlan, armyFollowPlan, revokeArmyGrants, setPhaseTagResolver } = await import("./soul-tithe.js");
const S = await import("./soul-tithe.js");
const { getConflictEvent } = await import("../conflict-event-registry.js");
const { DirectorCombat, DirectorCombatant } = await import("../../battle-director/director-combat.js");

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.error(`FAIL ${n}`); } };
const eq = (n, a, b) => ok(`${n} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));
const NS = "fabula-ultima-companion";

// -- pure plans --
eq("raise: fine owner", armyRaisePlan([{ id: "a", hp: 30, max: 50, hasFragment: false }]), ["a"]);
eq("raise: KO'd skipped", armyRaisePlan([{ id: "a", hp: 0, max: 50, hasFragment: false }]), []);
eq("raise: at the Max HP floor skipped", armyRaisePlan([{ id: "a", hp: 1, max: 1, hasFragment: false }]), []);
eq("raise: max 2 still raised", armyRaisePlan([{ id: "a", hp: 2, max: 2, hasFragment: false }]), ["a"]);
eq("raise: already has a fragment skipped", armyRaisePlan([{ id: "a", hp: 30, max: 50, hasFragment: true }]), []);
eq("raise: mixed, order kept", armyRaisePlan([
  { id: "a", hp: 30, max: 50, hasFragment: false }, { id: "b", hp: 0, max: 50, hasFragment: false },
  { id: "c", hp: 9, max: 1, hasFragment: false }, { id: "d", hp: 9, max: 9, hasFragment: true }, { id: "e", hp: 5, max: 20, hasFragment: false },
]), ["a", "e"]);
eq("raise: empty", armyRaisePlan([]), []);
// Ruling 2026-12-04: EVERY Servant takes the Servant step at an Army round start (servantStep decides).
eq("servant ids: every Servant, fragment or not, KO'd included (the step waits)", armyServantIds([
  { id: "a", hp: 30, max: 50, hasFragment: false, isServant: true },
  { id: "b", hp: 30, max: 50, hasFragment: false },
  { id: "c", hp: 0, max: 50, hasFragment: false, isServant: true },
  { id: "d", hp: 30, max: 50, hasFragment: true, isServant: true },
]), ["a", "c", "d"]);
eq("servant ids: empty / no id", [armyServantIds([]), armyServantIds([{ isServant: true }])], [[], []]);
eq("clamp: full HP owner 60/60 -> 59", raisedOwnerHp({ ownerHp: 60, ownerMax: 60, wound: 1 }), 59);
eq("clamp: owner below new Max untouched", raisedOwnerHp({ ownerHp: 30, ownerMax: 60, wound: 1 }), 30);
eq("clamp: never negative", raisedOwnerHp({ ownerHp: 5, ownerMax: 1, wound: 3 }), 0);
const L = [
  { id: "a", hp: 10, followRound: null },
  { id: "b", hp: 0, followRound: null },   // dead
  { id: "d", hp: 5, followRound: 3 },      // stamped this round
  { id: "e", hp: 7, followRound: 2 },      // older stamp
];
eq("follow: HP>0, not stamped this round", armyFollowPlan(L, 3), ["a", "e"]);
eq("follow: idempotent after stamping", armyFollowPlan(L.map((f) => (["a", "e"].includes(f.id) ? { ...f, followRound: 3 } : f)), 3), []);
eq("follow: Free Round 0 unstamped grants, stamped 0 does not", [armyFollowPlan([{ id: "a", hp: 9, followRound: null }], 0), armyFollowPlan([{ id: "a", hp: 9, followRound: 0 }], 0)], [["a"], []]);
eq("follow: empty", armyFollowPlan([], 3), []);

// -- world --
let n = 0;
function makeActor(name, { hp, fragment = false, permanent = false, calledRound = 0 }) {
  const a = { name, uuid: `Actor.${name}`, flags: fragment ? { [NS]: { conflictObject: "soul-fragment" } } : {}, effects: [], _hp: hp,
    system: { props: { get current_hp() { return a._hp; }, max_hp: 50, npc_rank: "" } },
    appliedEffects: [],
    async update() {}, async createEmbeddedDocuments() {} };
  if (fragment) a.effects.push({ id: "m" + (++n), name: "Soul Fragment", flags: { [NS]: { soulFragmentMark: true, soulSpawnRound: 1, soulCalledRound: calledRound, soulReturned: false, ...(permanent ? { soulPermanent: true } : {}) } }, update: async () => {} });
  return a;
}
function makeWorld(round = 2) {
  const scene = { id: "sc", tokens: { contents: [], get(id) { return this.contents.find((t) => t.id === id) ?? null; } } };
  const dc = new DirectorCombat({ scene: { id: "S", name: "S" } });
  dc.engagement = "normal"; dc.firstSide = "enemy";
  const logs = [];
  const ctx = { dCombat: dc, scene, director: null, log: (m) => logs.push(m), warn: (m) => logs.push(`WARN ${m}`) };
  scene.deleteEmbeddedDocuments = async (_t, ids) => {
    scene.tokens.contents = scene.tokens.contents.filter((t) => !ids.includes(t.id));
    for (const c of [...dc.combatants]) if (ids.includes(c.tokenDoc?.id)) dc.removeCombatant(c);
  };
  const add = (name, side, actor, flags = {}, turns = 1) => {
    const td = { id: "tk" + (++n), actor, flags: { [NS]: flags }, parent: scene, texture: {}, getFlag: () => undefined };
    td.uuid = `Scene.sc.Token.${td.id}`;
    scene.tokens.contents.push(td);
    const c = Object.create(DirectorCombatant.prototype);
    Object.assign(c, { id: "c" + (++n), name, side, actorUuid: actor.uuid, tokenUuid: td.uuid, actorDoc: actor, tokenDoc: td,
      turnsPerRound: turns, turnsRemaining: turns, flags: {}, phaseLock: null, turnPriority: null });
    c.isDefeatedLive = () => Number(actor._hp) <= 0;
    dc.combatants.push(c);
    return c;
  };
  const frag = (name, hp, opts = {}) => add(name, "enemy", makeActor(name, { hp, fragment: true, ...opts }), { soulFragmentOwner: `Actor.owner-${name}` }, 0);
  const boss = add("Nidhogg", "enemy", makeActor("Nidhogg", { hp: 999 }));
  const other = add("Minion", "enemy", makeActor("Minion", { hp: 20 }));
  add("Hina", "party", makeActor("Hina", { hp: 80 }));
  dc.start(); dc.round = round;
  for (const c of dc.combatants) c.turnsRemaining = c.turnsPerRound;
  return { ctx, dc, scene, boss, other, frag, logs };
}
const ev = getConflictEvent("soul-tithe");
ok("registry: onRoundStart is a function", typeof ev?.onRoundStart === "function");
ok("registry: armyOfTheDamned action is gone", ev?.actions?.armyOfTheDamned === undefined);
ok("old exports are gone", S.armyGrantPlan === undefined && S.ARMY_PRIORITY === undefined);

const holderOf = (w, extra = {}) => ({ c: w.boss, cycle: 2, phaseRound: 99, showItem: null, ...extra });
const holderTag = (w, extra) => (_d, tag) => (tag === "armyOfTheDamned" ? holderOf(w, extra) : null);

{ // no tag -> nothing happens
  const w = makeWorld(2);
  const f = w.frag("F1", 10);
  setPhaseTagResolver(() => null);
  await ev.onRoundStart(w.ctx);
  ok("no phase tag: no follow-up granted", !f.followUp && f.turnsRemaining === 0);
}
{ // free round / ended / no combat
  const w = makeWorld(2); const f = w.frag("F1", 10);
  setPhaseTagResolver(holderTag(w));
  w.dc.freeRound = true; await ev.onRoundStart(w.ctx);
  ok("free round: skipped", !f.followUp);
  w.dc.freeRound = false; w.dc.ended = true; await ev.onRoundStart(w.ctx);
  ok("ended: skipped", !f.followUp);
  let threw = false; try { await ev.onRoundStart({ ...w.ctx, dCombat: null }); } catch { threw = true; }
  ok("no combat: skipped, no throw", !threw);
}
{ // grant: standing + permanent, not dead; idempotent
  const w = makeWorld(2);
  const f1 = w.frag("F1", 10), f2 = w.frag("F2", 12, { permanent: true }), dead = w.frag("D", 0);
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  ok("grant: normal and permanent got 1 turn", f1.turnsRemaining === 1 && f2.turnsRemaining === 1);
  ok("grant: stamped with round + leader", f1.followUp?.round === 2 && f1.followUp?.leaderId === w.boss.id);
  ok("grant: dead fragment gets none", !dead.followUp && dead.turnsRemaining === 0);
  f1.turnsRemaining = 0;   // it rode already
  await ev.onRoundStart(w.ctx);
  ok("re-run: no second turn (stamp)", f1.turnsRemaining === 0 && f2.turnsRemaining === 1);
}
{ // revoke
  const w = makeWorld(2);
  const f1 = w.frag("F1", 10), f2 = w.frag("F2", 12, { permanent: true });
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  const k = revokeArmyGrants(w.ctx);
  ok("revoke: both taken back", k === 2 && f1.turnsRemaining === 0 && f2.turnsRemaining === 0 && f1.followUp === null && f2.followUp === null);
  ok("revoke again: nothing", revokeArmyGrants(w.ctx) === 0);
}
{ // through destroyAllFragments: permanent survives with 0 turns, no stamp
  const w = makeWorld(2);
  const perm = w.frag("P", 10, { permanent: true });
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  ok("pre: permanent holds the follow-up turn", perm.turnsRemaining === 1);
  S.setServantSpawnExempt(true);   // the exemption on: permanent survives the fall (off = removed, soul-tithe-spawn-guard.test.mjs)
  await ev.actions.destroyAllFragments(w.ctx);
  S.setServantSpawnExempt(null);
  ok("destroyAllFragments: permanent kept, 0 turns, no stamp", w.dc.combatants.includes(perm) && perm.turnsRemaining === 0 && perm.followUp === null);
}
{ // stale stamp from another round is not revoked, and does not block this round
  const w = makeWorld(3);
  const f = w.frag("F", 10); f.followUp = { round: 2, leaderId: w.boss.id };
  ok("stale stamp: revoke touches nothing", revokeArmyGrants(w.ctx) === 0);
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  ok("stale stamp: new round still grants", f.followUp.round === 3 && f.turnsRemaining === 1);
}
{ // eaten fragment takes its turn with it
  const w = makeWorld(2);
  const a = w.frag("A", 30, { calledRound: 1 }), b = w.frag("B", 10, { calledRound: 1 });
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  const res = await ev.actions.consumeFragment(w.ctx, { tokens: [], row: { conflict_pick: "largest" }, effectCtx: { payload: {} } });
  ok("eaten: consumeFragment ran", res === true);
  ok("eaten: gone from the roster", !w.dc.combatants.includes(a));
  ok("eaten: the other still holds its turn", w.dc.combatants.includes(b) && b.turnsRemaining === 1);
}
{ // remnant (Soul Devour row option, ruling 2026-12-04) on a real DirectorCombat: the follow-up turn survives
  const w = makeWorld(2);
  const f = w.frag("F", 30, { calledRound: 1 }), g = w.frag("G", 20, { calledRound: 1 });
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  await ev.actions.destroy(w.ctx, { tokens: [f.tokenDoc], options: { refund: "max_only", show: "none", remnant: "armyOfTheDamned" } });
  ok("remnant: still on the roster with its follow-up turn + stamp", w.dc.combatants.includes(f) && f.turnsRemaining === 1 && f.followUp?.round === 2 && f.followUp?.leaderId === w.boss.id);
  ok("remnant: no destroyed trigger logged", !w.logs.some((m) => String(m).includes("soul_fragment_destroyed")));
  setPhaseTagResolver(() => null);
  await ev.actions.destroy(w.ctx, { tokens: [g.tokenDoc], options: { refund: "max_only", show: "none", remnant: "armyOfTheDamned" } });
  ok("tag off: destroyed and off the roster", !w.dc.combatants.includes(g));
}
{ // Servant with a STANDING permanent fragment and Max above 1: the Army round start tears the rest into it (step "grow")
  const w = makeWorld(2);
  const pf = w.frag("HinaFrag", 30, { permanent: true });
  pf.tokenDoc.flags[NS].soulFragmentOwner = "Actor.Hina";
  S.setServantPredicate((a) => a?.name === "Hina");
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  ok("army servant grow: Hina's Max 50 torn down to 1 into her permanent fragment (lock line, wound 49)", w.logs.some((m) => String(m).startsWith("Hina locked — lost 49 Max HP")));
  ok("army servant grow: summary counts 1 Servant step, 0 raised", w.logs.some((m) => String(m).includes("0 raised, 1 Servant step(s)")));
  S.setServantPredicate(null);
}
// Spawn stand-ins for the respawn cases: a fragment template + a fake director-init spawn (batch -> token + actor + combatant).
const TPL = { name: "Soul Fragment", id: "Tpl", uuid: "Actor.Tpl", img: "f.webp", flags: { [NS]: { conflictObject: "soul-fragment" } },
  system: { props: { dex_base: 6, ins_base: 6, max_hp: 10, current_hp: 10 } }, prototypeToken: { width: 1, height: 1 } };
function fakeSpawnIo(w) {
  return {
    stageOf: () => ({ x: 0, y: 0, w: 2000, h: 1000 }),
    async spawnTokens({ actorUuids, perToken }) {
      return actorUuids.map((_u, k) => {
        const d = perToken[k].tokenData;
        const td = { id: d._id, name: d.name, flags: structuredClone(d.flags), texture: {}, parent: w.scene, getFlag: () => undefined, update: async () => {} };
        td.uuid = `Scene.sc.Token.${td.id}`;
        const a = { name: d.name, uuid: `${td.uuid}.Actor.Tpl`, flags: structuredClone(TPL.flags), effects: [], appliedEffects: [],
          system: { props: { ...TPL.system.props, ...structuredClone(d.delta.system.props) } },
          async update(u) { for (const [key, v] of Object.entries(u)) if (key.startsWith("system.props.")) a.system.props[key.slice(13)] = v; },
          async createEmbeddedDocuments() { return []; } };
        for (const e of d.delta.effects) a.effects.push({ ...structuredClone(e), id: e._id ?? "m" + (++n), update: async () => {} });
        td.actor = a;
        w.scene.tokens.contents.push(td);
        return td;
      });
    },
  };
}
// the owner's own state: Max 1 / HP 1, Soul-Torn ledger holds `held`
function servantOwner(w, name, held) {
  const c = w.dc.combatants.find((x) => x.name === name);
  const a = c.actorDoc;
  a._max = 1; a._base = held + 1;
  Object.defineProperty(a.system.props, "max_hp", { get: () => a._max, configurable: true });
  a.effects.push({ id: "t-" + name, name: "Soul-Torn", flags: { [NS]: { soulTorn: true, soulStolen: held } }, update: async () => {} });
  a._hp = 1;
  return c;
}
const ownedFrags = (w, name) => w.dc.combatants.filter((c) => c.tokenDoc?.flags?.[NS]?.soulFragmentOwner === `Actor.${name}` && c.actorDoc?.flags?.[NS]?.conflictObject === "soul-fragment");
{ // ruling 2026-12-13 (run-9 bug): devour -> fall -> return into Army. The held round end could not respawn (spawns blocked while he is down);
  // the Army round start brings the destroyed permanent fragment back from the ledger.
  game.actors = [TPL];
  const w = makeWorld(11);
  const hina = servantOwner(w, "Hina", 59);
  S.setFragmentSpawnIo(fakeSpawnIo(w));
  S.setServantPredicate((a) => a?.name === "Hina");
  S.setSpawnBlockResolver(() => true);   // he is down
  await ev.onRoundEndHeld(w.ctx);
  eq("army respawn: held round end while he is down: no fragment", ownedFrags(w, "Hina").length, 0);
  S.setSpawnBlockResolver(() => false);  // he is back, Army phase
  setPhaseTagResolver(holderTag(w));
  await ev.onRoundStart(w.ctx);
  const fr = ownedFrags(w, "Hina");
  eq("army respawn: exactly one fragment for the Servant", fr.length, 1);
  const f = fr[0];
  ok("army respawn: it is permanent", !!f?.actorDoc?.effects?.some((e) => e.flags?.[NS]?.soulPermanent === true));
  eq("army respawn: fragment Max = HP = the ledger (59)", [f?.actorDoc?.system?.props?.max_hp, f?.actorDoc?.system?.props?.current_hp], [59, 59]);
  eq("army respawn: Servant still Max 1 / HP 1", [hina.actorDoc.system.props.max_hp, hina.actorDoc.system.props.current_hp], [1, 1]);
  ok("army respawn: it got the Army follow-up turn", f?.turnsRemaining === 1 && f?.followUp?.round === 11);
  ok("army respawn: log says it returns at full", w.logs.some((m) => String(m).includes("Hina's permanent fragment returns at full (59)")));
  await ev.onRoundStart(w.ctx);   // a round_start re-dispatched in the same round (F5)
  eq("army respawn: a replayed round start creates nothing new", ownedFrags(w, "Hina").length, 1);
  S.setServantPredicate(null); S.setSpawnBlockResolver(null); S.setFragmentSpawnIo(null); setPhaseTagResolver(null); game.actors = undefined;
}

{ // non-Army return (Crystal Round over): the plain round start brings the fragment back, grants no follow-up turn
  game.actors = [TPL];
  const w = makeWorld(11);
  const hina = servantOwner(w, "Hina", 59);
  S.setFragmentSpawnIo(fakeSpawnIo(w));
  S.setServantPredicate((a) => a?.name === "Hina");
  setPhaseTagResolver(() => null);
  S.setSpawnBlockResolver(() => true);   // crystal round
  await ev.onRoundEndHeld(w.ctx);
  await ev.onRoundStart(w.ctx);
  eq("plain respawn: crystal round (spawns blocked): round end and round start create nothing", ownedFrags(w, "Hina").length, 0);
  S.setSpawnBlockResolver(() => false);
  await ev.onRoundStart(w.ctx);
  const fr = ownedFrags(w, "Hina"), f = fr[0];
  eq("plain respawn: one fragment", fr.length, 1);
  ok("plain respawn: permanent", !!f?.actorDoc?.effects?.some((e) => e.flags?.[NS]?.soulPermanent === true));
  eq("plain respawn: Max = HP = ledger (59)", [f?.actorDoc?.system?.props?.max_hp, f?.actorDoc?.system?.props?.current_hp], [59, 59]);
  eq("plain respawn: Servant still 1/1", [hina.actorDoc.system.props.max_hp, hina.actorDoc.system.props.current_hp], [1, 1]);
  ok("plain respawn: NO follow-up turn", f?.turnsRemaining === 0 && !f?.followUp);
  await ev.onRoundStart(w.ctx);
  eq("plain respawn: a second round start creates nothing", ownedFrags(w, "Hina").length, 1);
  S.setServantPredicate(null); S.setSpawnBlockResolver(null); S.setFragmentSpawnIo(null); game.actors = undefined;
}
{ // the Army show: once per dragon phase, recorded BEFORE it starts
  const w = makeWorld(2);
  w.frag("F1", 10);
  const bossA = w.boss.actorDoc;
  bossA.update = async (u) => { for (const [k, v] of Object.entries(u)) { const ks = k.split("."); let o = bossA; for (const x of ks.slice(0, -1)) o = (o[x] ??= {}); o[ks[ks.length - 1]] = v; } };
  const calls = [];
  S.setArmyShowPlayer(async (_ctx, h) => { calls.push({ phaseRound: h.phaseRound, recordedFirst: bossA.flags?.[NS]?.[S.ARMY_SHOWN_FLAG] ?? null }); });
  setPhaseTagResolver(holderTag(w, { phaseRound: 2, showItem: "itm" }));
  await ev.onRoundStart(w.ctx);
  eq("show: played on the phase's first round", calls.length, 1);
  eq("show: the record was saved before the show started", calls[0]?.recordedFirst, S.armyShowKey(w.dc.id, 2));
  await ev.onRoundStart(w.ctx);   // a round_start re-dispatched in the same round (F5 inside the window)
  eq("show: a second dispatch in the same phaseRound does not play it again", calls.length, 1);
  w.dc.round = 3;
  await ev.onRoundStart(w.ctx);
  eq("show: a later round of the same phase does not play it", calls.length, 1);
  w.dc.round = 6;
  setPhaseTagResolver(holderTag(w, { phaseRound: 6, showItem: "itm" }));
  await ev.onRoundStart(w.ctx);
  eq("show: a new dragon phase (new phaseRound) plays it again", calls.map((c) => c.phaseRound), [2, 6]);
  const oldId = w.dc.id; w.dc.id = "another-battle";
  await ev.onRoundStart(w.ctx);
  eq("show: same phaseRound in ANOTHER battle (new combat id) plays", calls.length, 3);
  w.dc.id = oldId;
  setPhaseTagResolver(holderTag(w, { phaseRound: 6, showItem: null }));
  w.dc.id = "third";
  await ev.onRoundStart(w.ctx);
  eq("show: no show item -> nothing", calls.length, 3);
  S.setArmyShowPlayer(null);
}
{ // the Army show's HUD curtain: down before the fragments are made, back when the show ends, ALWAYS
  const mk = (extra = {}) => {
    const w = makeWorld(2);
    w.frag("F1", 10);
    const bossA = w.boss.actorDoc;
    bossA.update = async (u) => { for (const [k, v] of Object.entries(u)) { const ks = k.split("."); let o = bossA; for (const x of ks.slice(0, -1)) o = (o[x] ??= {}); o[ks[ks.length - 1]] = v; } };
    const log = [];
    S.setArmyHudCurtain({ hide: (r, o) => { log.push(["hide", r, o.broadcast, o.maxS]); return "tok"; }, show: (t, o) => { log.push(["show", t, o.broadcast]); } });
    return { w, log, ...extra };
  };
  { // hides before the lock/raise, lifts after the show
    const { w, log } = mk();
    w.logs.length = 0;
    S.setArmyShowPlayer(async () => { log.push(["show-plays"]); });
    setPhaseTagResolver(holderTag(w, { phaseRound: 2, showItem: "itm" }));
    await ev.onRoundStart(w.ctx);
    eq("hud: hide -> show plays -> show back, in that order", log.map((e) => e[0]), ["hide", "show-plays", "show"]);
    ok("hud: broadcast to every client + a failsafe cap", log[0][2] === true && log[0][3] === S.ARMY_HUD_MAX_S && log[2][2] === true);
    S.setArmyShowPlayer(null);
  }
  { // the show throws: the HUD still comes back
    const { w, log } = mk();
    S.setArmyShowPlayer(async () => { throw new Error("boom"); });
    setPhaseTagResolver(holderTag(w, { phaseRound: 2, showItem: "itm" }));
    let threw = false;
    try { await ev.onRoundStart(w.ctx); } catch { threw = true; }
    eq("hud: show throws -> still lifted", log.map((e) => e[0]), ["hide", "show"]);
    S.setArmyShowPlayer(null);
  }
  { // show not due (same phase, later round): the HUD is not touched
    const { w, log } = mk();
    S.setArmyShowPlayer(async () => {});
    setPhaseTagResolver(holderTag(w, { phaseRound: 2, showItem: "itm" }));
    await ev.onRoundStart(w.ctx);
    log.length = 0;
    await ev.onRoundStart(w.ctx);
    eq("hud: a show that does not play leaves the HUD alone", log.length, 0);
    S.setArmyShowPlayer(null);
  }
  { // holdArmyHud: release is idempotent; a curtain that fails never blocks
    const log = [];
    S.setArmyHudCurtain({ hide: () => "t", show: () => log.push("s") });
    const lift = await S.holdArmyHud({}); lift(); lift();
    eq("hud: lifting twice shows once", log.length, 1);
    S.setArmyHudCurtain({ hide: () => { throw new Error("x"); }, show: () => {} });
    const lift2 = await S.holdArmyHud({ warn() {} });
    ok("hud: a failing curtain degrades to a no-op", typeof lift2 === "function" && (lift2(), true));
  }
  S.setArmyHudCurtain(null);
}
{ // the music cue (adaptive BGM step 3a): announceArmyMusic, and the cue when the show is due but does not play
  const cues = [];
  const realCallAll = Hooks.callAll;
  Hooks.callAll = (name, e) => { if (name === "fu.bossShowStart") { cues.push({ ...e }); if (e.preRoll && e.played) e.holdS = 2.27; } };
  const w = makeWorld(2);
  const hold = S.announceArmyMusic(w.ctx, { c: w.boss });
  eq("music cue: the hold the director writes back is returned", hold, 2.27);
  eq("music cue: payload", [cues[0]?.show, cues[0]?.kind, cues[0]?.preRoll, cues[0]?.played, cues[0]?.holdS, cues[0]?.casterTokenId], ["nidhogg-army", "army", true, true, 0, w.boss.tokenDoc.id]);
  ok("music cue: startedAt is a number (the hook time; the director moves it to the show's t0)", Number.isFinite(cues[0]?.startedAt));
  eq("music cue: played false (due, not played) -> fired with played false, no hold", [S.announceArmyMusic(w.ctx, { c: w.boss }, { played: false }), cues[1]?.played], [0, false]);
  Hooks.callAll = (_n, e) => { e.holdS = 99; };
  eq("music cue: a hold over 6 s is clamped", S.announceArmyMusic(w.ctx, { c: w.boss }), 6);
  Hooks.callAll = () => { throw new Error("listener broke"); };
  eq("music cue: a throwing listener -> no hold, no throw", S.announceArmyMusic(w.ctx, { c: w.boss }), 0);
  Hooks.callAll = () => {};
  eq("music cue: no listener (no adaptive music) -> no hold", S.announceArmyMusic(w.ctx, { c: w.boss }), 0);
  // the show is due and nobody is watching (no test seam; watched() is false in Node): ONE cue with played false
  cues.length = 0;
  Hooks.callAll = (name, e) => { if (name === "fu.bossShowStart") cues.push({ ...e }); };
  const w2 = makeWorld(2);
  w2.frag("F1", 10);
  w2.boss.actorDoc.update = async () => {};
  setPhaseTagResolver(holderTag(w2, { phaseRound: 2, showItem: "itm" }));
  await ev.onRoundStart(w2.ctx);
  eq("due, not watched: one music cue, played false", cues.map((c) => [c.show, c.played]), [["nidhogg-army", false]]);
  w2.dc.round = 3;
  await ev.onRoundStart(w2.ctx);
  eq("not due (a later round of the phase): no music cue", cues.length, 1);
  setPhaseTagResolver(holderTag(w2, { phaseRound: 3, showItem: null }));
  await ev.onRoundStart(w2.ctx);
  eq("no show item (not due): no music cue", cues.length, 1);
  // the test seam replaces the show: no cue from onRoundStart itself (playArmyShow fires it)
  S.setArmyShowPlayer(async () => {});
  w2.dc.round = 7; setPhaseTagResolver(holderTag(w2, { phaseRound: 7, showItem: "itm" }));
  await ev.onRoundStart(w2.ctx);
  eq("played through the seam: onRoundStart fires no fallback cue", cues.length, 1);
  S.setArmyShowPlayer(null);
  setPhaseTagResolver(null);
  Hooks.callAll = realCallAll;
}
// pure: armyShowDue / armyShowKey
eq("showDue: first round, nothing recorded", S.armyShowDue({ round: 4, phaseRound: 4, showItem: "x", shown: null, combatId: "c" }), true);
eq("showDue: recorded for this phase", S.armyShowDue({ round: 4, phaseRound: 4, showItem: "x", shown: "c:4", combatId: "c" }), false);
eq("showDue: recorded for an EARLIER phase", S.armyShowDue({ round: 9, phaseRound: 9, showItem: "x", shown: "c:4", combatId: "c" }), true);
eq("showDue: not the phase's first round", S.armyShowDue({ round: 5, phaseRound: 4, showItem: "x", shown: null, combatId: "c" }), false);
eq("showDue: no show item", S.armyShowDue({ round: 4, phaseRound: 4, showItem: null, shown: null, combatId: "c" }), false);
eq("showDue: no phaseRound", S.armyShowDue({ round: 0, phaseRound: null, showItem: "x", shown: null, combatId: "c" }), false);
eq("showKey shape", S.armyShowKey("abc", 7), "abc:7");
setPhaseTagResolver(null);

console.log(`
${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
