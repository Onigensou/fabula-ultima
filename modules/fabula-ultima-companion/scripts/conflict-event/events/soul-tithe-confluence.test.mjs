// Bare-Node harness for Soul Confluence P1 (2026-11-24): planConfluence + the mergeFragments action.
//   node scripts/conflict-event/events/soul-tithe-confluence.test.mjs
globalThis.game = { user: { isGM: false } };   // emitBattlefieldObjectTrigger returns at once

const { planConfluence, servantStep, setServantPredicate } = await import("./soul-tithe.js");
const { getConflictEvent } = await import("../conflict-event-registry.js");

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.error(`FAIL ${name}`); } }
const eq = (name, a, b) => ok(`${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));

// ── planConfluence (pure) ───────────────────────────────────────────────────
eq("plan: highest HP receives, gain = the rest", planConfluence([{ id: "a", hp: 120, max: 120, slot: 0 }, { id: "b", hp: 90, max: 90, slot: 1 }, { id: "c", hp: 60, max: 60, slot: 2 }, { id: "d", hp: 40, max: 40, slot: 3 }]), { recipientId: "a", donorIds: ["b", "c", "d"], gain: 190 });
eq("plan: HP tie -> highest Max", planConfluence([{ id: "a", hp: 50, max: 60, slot: 0 }, { id: "b", hp: 50, max: 80, slot: 1 }])?.recipientId, "b");
eq("plan: HP and Max tie -> lowest party slot", planConfluence([{ id: "a", hp: 50, max: 60, slot: 2 }, { id: "b", hp: 50, max: 60, slot: 1 }, { id: "c", hp: 50, max: 60, slot: 3 }])?.recipientId, "b");
eq("plan: unknown slot sorts last", planConfluence([{ id: "a", hp: 50, max: 60, slot: -1 }, { id: "b", hp: 50, max: 60, slot: 3 }])?.recipientId, "b");
eq("plan: max beats slot", planConfluence([{ id: "a", hp: 50, max: 90, slot: 3 }, { id: "b", hp: 50, max: 60, slot: 0 }])?.recipientId, "a");
eq("plan: 1 fragment -> null", planConfluence([{ id: "a", hp: 50, max: 60, slot: 0 }]), null);
eq("plan: 0 HP fragments do not count", planConfluence([{ id: "a", hp: 50, max: 60, slot: 0 }, { id: "b", hp: 0, max: 60, slot: 1 }]), null);
eq("plan: empty", planConfluence([]), null);

const NS = "fabula-ultima-companion";
let nid = 0;
const rid = () => `id${++nid}`;
function setPath(obj, path, v) {
  const ks = path.split(".");
  let o = obj;
  for (const k of ks.slice(0, -1)) o = (o[k] ??= {});
  o[ks[ks.length - 1]] = v;
}
function applyUpdate(doc, u) {
  for (const [k, v] of Object.entries(u)) { if (k.includes(".")) setPath(doc, k, v); else doc[k] = v; }
}
function makeActor(name, { max, hp, fragment = false }) {
  const a = {
    name, uuid: `Actor.${name}`, flags: fragment ? { [NS]: { conflictObject: "soul-fragment" } } : {},
    effects: [], _base: max, _hp: hp, _fragMax: max, img: null, prototypeToken: {},
    async update(u) {
      for (const [k, v] of Object.entries(u)) {
        if (k === "system.props.current_hp") a._hp = v;
        else if (k === "system.props.max_hp") a._fragMax = v;
        else if (k.includes(".")) setPath(a, k, v);
      }
    },
    async createEmbeddedDocuments(_t, list) {
      for (const d of list) {
        const ae = structuredClone(d);
        ae.id = rid();
        ae.update = async (u) => applyUpdate(ae, u);
        ae.delete = async () => { a.effects.splice(a.effects.indexOf(ae), 1); };
        a.effects.push(ae);
      }
    },
  };
  a.system = {
    props: {
      get current_hp() { return a._hp; },
      get max_hp() {
        if (fragment) return a._fragMax;
        const torn = a.effects.find((e) => e.flags?.[NS]?.soulTorn);
        return a._base - (Number(torn?.flags?.[NS]?.soulStolen) || 0);
      },
      npc_rank: "",
    },
  };
  return a;
}
function makeWorld() {
  const scene = { id: "sc", tokens: { contents: [], get(id) { return this.contents.find((t) => t.id === id) ?? null; } } };
  const dCombat = { round: 4, combatants: [] };
  scene.deleteEmbeddedDocuments = async (_t, ids) => {
    scene.tokens.contents = scene.tokens.contents.filter((t) => !ids.includes(t.id));
    dCombat.combatants = dCombat.combatants.filter((c) => !ids.includes(c.tokenDoc?.id));
  };
  const logs = [];
  const ctx = { dCombat, scene, director: null, log: (m) => logs.push(m), warn: (m) => logs.push(`WARN ${m}`) };
  const token = (actor, flags = {}) => {
    const td = { id: rid(), actor, flags: { [NS]: flags }, parent: scene, texture: {} };
    td.uuid = `Scene.sc.Token.${td.id}`;
    scene.tokens.contents.push(td);
    return td;
  };
  const addPlayer = (name, max, hp) => {
    const actor = makeActor(name, { max, hp });
    const c = { side: "party", actorDoc: actor, tokenDoc: token(actor) };
    dCombat.combatants.push(c);
    return c;
  };
  const addTorn = async (player, stolen, eaten = 0) => {
    await player.actorDoc.createEmbeddedDocuments("ActiveEffect", [{
      name: "Soul-Torn", changes: [], flags: { [NS]: { soulTorn: true, soulStolen: stolen, ...(eaten ? { soulEaten: eaten } : {}) } },
    }]);
  };
  const addFragment = async (player, hp, max, calledRound, permanent = false) => {
    const actor = makeActor(`${player.actorDoc.name}Frag`, { max, hp, fragment: true });
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Soul Fragment", flags: { [NS]: { soulFragmentMark: true, soulSpawnRound: 1, soulCalledRound: calledRound, soulReturned: false, ...(permanent ? { soulPermanent: true } : {}) } },
    }]);
    const c = { side: "enemy", actorDoc: actor, tokenDoc: token(actor, { soulFragmentOwner: player.actorDoc.uuid }) };
    dCombat.combatants.push(c);
    return c;
  };
  return { ctx, dCombat, scene, logs, addPlayer, addTorn, addFragment };
}
const torn = (p) => p.actorDoc.effects.find((e) => e.flags?.[NS]?.soulTorn)?.flags?.[NS] ?? null;
const mark = (f) => f.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark)?.flags?.[NS] ?? {};
const onField = (w, c) => w.dCombat.combatants.includes(c);

const ev = getConflictEvent("soul-tithe");
ok("mergeFragments registered", typeof ev?.actions?.mergeFragments === "function");
const run = (w, effectCtx = { payload: {} }) => ev.actions.mergeFragments(w.ctx, { options: { show: "none" }, effectCtx });
const owned = (p) => ({ max: p.actorDoc.system.props.max_hp, hp: p.actorDoc.system.props.current_hp });
const fhp = (f) => f.actorDoc.system.props.current_hp;

// Four fragments: 120/120 90/90 60/60 40/40; each owner (Max 300) is torn by exactly that.
async function fourWorld() {
  const w = makeWorld();
  const names = ["Hina", "Keren", "Blanche", "Zarg"], sizes = [120, 90, 60, 40];
  const P = names.map((n) => w.addPlayer(n, 300, 100));
  const F = [];
  for (let i = 0; i < 4; i++) { await w.addTorn(P[i], sizes[i]); F.push(await w.addFragment(P[i], sizes[i], sizes[i], 2)); }
  return { w, P, F };
}
const markAeOf = (f) => f.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark);

{
  const { w, P, F } = await fourWorld();
  const e = { payload: {} };
  eq("merge: done", await run(w, e), true);
  eq("merge: recipient holds the sum, Max unchanged (overflow kept)", { hp: fhp(F[0]), max: F[0].actorDoc.system.props.max_hp }, { hp: 310, max: 120 });
  ok("merge: donors gone, recipient stands", onField(w, F[0]) && !onField(w, F[1]) && !onField(w, F[2]) && !onField(w, F[3]));
  // Owner Max 300 is the BASE; Soul-Torn stolen 90/60/40 released (max_only) -> Max back, current HP untouched (100).
  eq("merge: donor owners get Max back, current HP unchanged", [P[1], P[2], P[3]].map(owned), [{ max: 300, hp: 100 }, { max: 300, hp: 100 }, { max: 300, hp: 100 }]);
  eq("merge: recipient's owner keeps the loss", owned(P[0]), { max: 180, hp: 100 });
  eq("merge: chain var", e.payload._chainVars.confluence_hp, 310);
  ok("merge: donors paid max_only (done), never full", [F[1], F[2], F[3]].every((f) => mark(f).soulRefundDone === true));
  ok("merge: B1 raised per donor", w.logs.filter((m) => String(m).includes("soul_fragment_destroyed")).length === 3);
  eq("idempotent: a re-run has one fragment left and does nothing", await run(w), false);
  eq("idempotent: recipient unchanged", fhp(F[0]), 310);
  // Round-end Calling on the overflowed recipient steals 310 capped at owner Max - 1 (180 - 1).
  w.dCombat.round = 4;
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  eq("calling: owner Max 180 -> steals 179 (floor 1), fragment 310 + 179", { owner: owned(P[0]), frag: fhp(F[0]) }, { owner: { max: 1, hp: 1 }, frag: 489 });
}

// A Calling steals the FULL overflow when the owner can pay it
{
  const w = makeWorld();
  const a = w.addPlayer("Hina", 500, 400), b = w.addPlayer("Keren", 500, 400);
  await w.addTorn(a, 100); await w.addTorn(b, 100);
  const fa = await w.addFragment(a, 100, 100, 2);
  await w.addFragment(b, 100, 100, 2);
  await run(w);
  w.dCombat.round = 4;
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  eq("calling: 200 held, owner Max 400, steals 200 (Max 200)", { owner: owned(a), frag: { hp: fhp(fa), max: fa.actorDoc.system.props.max_hp } }, { owner: { max: 200, hp: 200 }, frag: { hp: 400, max: 300 } });
}

// < 2 fragments: no-op, no writes
{
  const w = makeWorld();
  const a = w.addPlayer("Hina", 300, 100); await w.addTorn(a, 60);
  const f = await w.addFragment(a, 60, 60, 2);
  const e = { payload: {} };
  eq("one fragment: false", await run(w, e), false);
  ok("one fragment: untouched, no stamp", onField(w, f) && fhp(f) === 60 && mark(f).soulMergeRound === undefined && mark(f).soulMergeHp === undefined);
  eq("one fragment: var 0", e.payload._chainVars.confluence_hp, 0);
  eq("no fragment: false", await run(makeWorld()), false);
  const b = w.addPlayer("Keren", 300, 100); await w.addTorn(b, 30);
  await w.addFragment(b, 0, 30, 2);
  eq("a 0 HP fragment is not a donor", await run(w), false);
}

// Ties: HP tie -> Max, then slot
{
  const w = makeWorld();
  const a = w.addPlayer("Hina", 300, 100), b = w.addPlayer("Keren", 300, 100), c = w.addPlayer("Zarg", 300, 100);
  for (const p of [a, b, c]) await w.addTorn(p, 50);
  const fa = await w.addFragment(a, 50, 50, 2), fb = await w.addFragment(b, 50, 50, 2), fc = await w.addFragment(c, 50, 50, 2);
  await run(w);
  ok("tie: slot order -> first party member receives", onField(w, fa) && !onField(w, fb) && !onField(w, fc) && fhp(fa) === 150);
}
{
  const w = makeWorld();
  const a = w.addPlayer("Hina", 300, 100), b = w.addPlayer("Keren", 300, 100);
  await w.addTorn(a, 50); await w.addTorn(b, 80);
  const fa = await w.addFragment(a, 50, 50, 2), fb = await w.addFragment(b, 50, 80, 2);
  await run(w);
  ok("tie: higher Max receives over the earlier slot", !onField(w, fa) && onField(w, fb) && fhp(fb) === 100);
}

// Permanent (Nox Servant) donor: destroyed like a devoured one; no fragment stands, so the Servant step re-tears it
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1), zarg = w.addPlayer("Zarg", 300, 100);
  await w.addTorn(hina, 119); await w.addTorn(zarg, 40);
  const fP = await w.addFragment(hina, 30, 119, 2, true);
  const fZ = await w.addFragment(zarg, 80, 40, 2);
  await run(w);
  ok("permanent donor: destroyed, recipient took its HP", !onField(w, fP) && onField(w, fZ) && fhp(fZ) === 110);
  eq("permanent donor: pays nothing, the Servant stays 1/1 (ruling 2026-12-05)", owned(hina), { max: 1, hp: 1 });
  eq("permanent donor: round end respawns it (step = respawn, ledger still holds 119)", servantStep({ hasFragment: false, fragmentPermanent: false, ownerMax: 1, ownerHp: 1, held: 119 }), "respawn");
}

// F5 mid-merge: stamps written, donors still standing -> the next call finishes it, once
{
  const { w, P, F } = await fourWorld();
  await markAeOf(F[0]).update({ [`flags.${NS}.soulMergeHp`]: 310 });
  for (const d of [F[1], F[2], F[3]]) await markAeOf(d).update({ [`flags.${NS}.soulMergedInto`]: F[0].tokenDoc.id });
  eq("resume: finishes the merge", await run(w), true);
  eq("resume: recipient 310 exactly once", fhp(F[0]), 310);
  ok("resume: donors gone, refunded max_only", !onField(w, F[1]) && !onField(w, F[2]) && !onField(w, F[3]) && owned(P[1]).hp === 100);
  eq("resume: nothing more to merge", await run(w), false);
}
{
  // the round end finishes a half-done merge too, and never pays the donor in full
  const { w, P, F } = await fourWorld();
  await markAeOf(F[0]).update({ [`flags.${NS}.soulMergeHp`]: 310 });
  await markAeOf(F[1]).update({ [`flags.${NS}.soulMergedInto`]: F[0].tokenDoc.id });
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  ok("round end: the stamped donor is destroyed max_only; unstamped ones stand", !onField(w, F[1]) && onField(w, F[2]) && owned(P[1]).hp === 100);
}


// ── Gate B2: stamp order, add-not-set, guards ───────────────────────────────
const stampDonors = async (F, idxs) => { for (const i of idxs) await markAeOf(F[i]).update({ [`flags.${NS}.soulMergedInto`]: F[0].tokenDoc.id }); };
const stampRec = (F, applied = false) => markAeOf(F[0]).update({ [`flags.${NS}.soulMergeHp`]: 310, [`flags.${NS}.soulMergeApplied`]: applied });
// F5 after k of 3 donor stamps (recipient not stamped): merge never began -> stamps cleared, nothing destroyed or written
for (const k of [0, 1, 2]) {
  const { w, P, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3].slice(0, k));
  eq(`F5 after ${k} of 3 donor stamps: no HP written`, fhp(F[0]), 120);
  await run(w);
  // the resume clears the stray stamps, then a fresh merge runs once: recipient 120+90+60+40
  eq(`F5 after ${k} donor stamps: one clean merge, no duplicate HP`, fhp(F[0]), 310);
  ok(`F5 after ${k} donor stamps: donors gone once, owners paid max_only`, [1, 2, 3].every((i) => !onField(w, F[i])) && owned(P[1]).hp === 100);
}
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2]);
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  ok("round end, donors stamped without a recipient stamp: all stand, stamps cleared (no destroy)",
    [1, 2, 3].every((i) => onField(w, F[i])) && mark(F[1]).soulMergedInto == null && mark(F[2]).soulMergedInto == null);
}
// F5 after all stamps and the recipient stamp, before the HP write
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F);
  await run(w);
  eq("recipient stamp, before HP write: added once", fhp(F[0]), 310);
  ok("recipient stamp, before HP write: stamps cleared", mark(F[0]).soulMergeHp == null && mark(F[0]).soulMergeApplied == null);
}
// F5 after the HP write and the applied record, before the destroys: no second add
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F, true);
  await F[0].actorDoc.update({ "system.props.current_hp": 310 });
  await run(w);
  eq("applied already: not added again", fhp(F[0]), 310);
  ok("applied already: donors destroyed", [1, 2, 3].every((i) => !onField(w, F[i])));
}
// F5 after the HP write but before the applied record: the planned total is recognised
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F, false);
  await F[0].actorDoc.update({ "system.props.current_hp": 310 });
  await run(w);
  eq("written, not recorded: not added again", fhp(F[0]), 310);
}
// Damage dealt to the recipient between the merge and the finish is kept
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F);
  await F[0].actorDoc.update({ "system.props.current_hp": 100 });   // hit for 20 after the stamps
  await run(w);
  eq("damage between merge and finish is kept (100 + 190)", fhp(F[0]), 290);
}
// A recipient at 0 HP is not restored (round end sweeps it first), donors are not destroyed for nothing
{
  const { w, P, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F);
  await F[0].actorDoc.update({ "system.props.current_hp": 0 });
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  ok("0 HP recipient: swept, not restored", !onField(w, F[0]) && fhp(F[0]) === 0);
  ok("0 HP recipient: donors survive with their stamps cleared", [1, 2, 3].every((i) => onField(w, F[i]) && mark(F[i]).soulMergedInto == null));
}
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F);
  await F[0].actorDoc.update({ "system.props.current_hp": 0 });
  await run(w);   // the action's own resume, before any sweep: the guard alone
  ok("0 HP recipient via the action: no HP lifted", fhp(F[0]) === 0 || !onField(w, F[0]));
}
{
  const { w, F } = await fourWorld();
  await stampDonors(F, [1, 2, 3]); await stampRec(F);
  await markAeOf(F[0]).update({ [`flags.${NS}.soulReturned`]: true });
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  eq("already returned recipient: not resurrected", fhp(F[0]) <= 120, true);
}

// ── Remnant mode: `mergeFragments show=none remnant=armyOfTheDamned` (ruling 2026-12-04) ──
{
  const { setPhaseTagResolver } = await import("./soul-tithe.js");
  const R = { remnant: true };
  eq("plan remnant: donors keep 1, gain = sum(hp - 1)", planConfluence([{ id: "a", hp: 120, max: 120, slot: 0 }, { id: "b", hp: 90, max: 90, slot: 1 }, { id: "c", hp: 60, max: 60, slot: 2 }, { id: "d", hp: 40, max: 40, slot: 3 }], R),
    { recipientId: "a", donorIds: ["b", "c", "d"], remnantIds: ["b", "c", "d"], gain: 187 });
  eq("plan remnant: a 1/1 is no donor", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "b", hp: 1, max: 1, slot: 1 }, { id: "c", hp: 40, max: 40, slot: 2 }], R),
    { recipientId: "a", donorIds: ["c"], remnantIds: ["c"], gain: 39 });
  eq("plan remnant: only 1/1s besides the recipient -> null", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "b", hp: 1, max: 1, slot: 1 }, { id: "c", hp: 1, max: 1, slot: 2 }], R), null);
  eq("plan remnant: a hurt donor (1/50) still counts, gives 0", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "b", hp: 1, max: 50, slot: 1 }], R),
    { recipientId: "a", donorIds: ["b"], remnantIds: ["b"], gain: 0 });
  // Ruling 2026-12-13: a permanent (Nox Servant) donor is a remnant too, giving only its HP above 1.
  eq("plan remnant: permanent donor is a remnant, gives hp - 1", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "p", hp: 30, max: 119, slot: 1, permanent: true }, { id: "c", hp: 40, max: 40, slot: 2 }], R),
    { recipientId: "a", donorIds: ["c", "p"], remnantIds: ["c", "p"], gain: 68 });
  eq("plan remnant: a permanent 1/1 is no donor", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "p", hp: 1, max: 1, slot: 1, permanent: true }, { id: "c", hp: 40, max: 40, slot: 2 }], R),
    { recipientId: "a", donorIds: ["c"], remnantIds: ["c"], gain: 39 });
  eq("plan remnant: only a permanent 1/1 besides the recipient -> null", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "p", hp: 1, max: 1, slot: 1, permanent: true }], R), null);
  eq("plan remnant OFF: permanent donor still gives all, no remnantIds (unchanged)", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "p", hp: 30, max: 119, slot: 1, permanent: true }, { id: "c", hp: 40, max: 40, slot: 2 }]),
    { recipientId: "a", donorIds: ["c", "p"], gain: 70 });
  eq("plan remnant off: today's object (1/1 donors counted)", planConfluence([{ id: "a", hp: 250, max: 250, slot: 0 }, { id: "b", hp: 1, max: 1, slot: 1 }]), { recipientId: "a", donorIds: ["b"], gain: 1 });

  const ARMY = (_d, tag) => (tag === "armyOfTheDamned" ? { c: { id: "boss" }, cycle: 2, phaseRound: 9, showItem: null } : null);
  const runR = (w, effectCtx = { payload: {} }) => ev.actions.mergeFragments(w.ctx, { options: { show: "none", remnant: "armyOfTheDamned" }, effectCtx });
  const fst = (f) => ({ hp: fhp(f), max: f.actorDoc.system.props.max_hp });
  const b1 = (w) => w.logs.filter((m) => String(m).includes("soul_fragment_destroyed")).length;

  { // four fragments, Army on
    const { w, P, F } = await fourWorld();
    F[2].turnsRemaining = 1; F[2].followUp = { round: 4, leaderId: "boss" };
    setPhaseTagResolver(ARMY);
    const e = { payload: {} };
    eq("remnant merge: done", await runR(w, e), true);
    eq("remnant merge: recipient 120 + 89 + 59 + 39 = 307", fst(F[0]), { hp: 307, max: 120 });
    ok("remnant merge: every donor still on the field", [1, 2, 3].every((i) => onField(w, F[i])));
    eq("remnant merge: donors 1/1", [1, 2, 3].map((i) => fst(F[i])), [{ hp: 1, max: 1 }, { hp: 1, max: 1 }, { hp: 1, max: 1 }]);
    eq("remnant merge: donor owners get all but 1 Max back, HP unmoved", [P[1], P[2], P[3]].map(owned), [{ max: 299, hp: 100 }, { max: 299, hp: 100 }, { max: 299, hp: 100 }]);
    eq("remnant merge: donor ledgers hold 1", [P[1], P[2], P[3]].map((p) => p.actorDoc.effects.find((x) => x.flags?.[NS]?.soulTorn)?.flags?.[NS]?.soulStolen), [1, 1, 1]);
    eq("remnant merge: recipient's owner keeps the loss", owned(P[0]), { max: 180, hp: 100 });
    eq("remnant merge: chain var", e.payload._chainVars.confluence_hp, 307);
    eq("remnant merge: no soul_fragment_destroyed", b1(w), 0);
    ok("remnant merge: donor stamps cleared, never paid out", [1, 2, 3].every((i) => mark(F[i]).soulMergedInto == null && mark(F[i]).soulMergeRemnant == null && mark(F[i]).soulReturned === false && mark(F[i]).soulRefundDone === undefined));
    ok("remnant merge: recipient stamps cleared", mark(F[0]).soulMergeHp == null && mark(F[0]).soulMergeApplied == null);
    eq("remnant merge: donor keeps its turn + follow-up stamp + Called round", { t: F[2].turnsRemaining, fu: F[2].followUp, c: mark(F[2]).soulCalledRound }, { t: 1, fu: { round: 4, leaderId: "boss" }, c: 2 });
    // Board is now one big + three 1/1s: a second merge has no real donor.
    eq("remnant merge again: no real donor -> false", await runR(w, { payload: {} }), false);
    eq("remnant merge again: nothing changed", { r: fst(F[0]), d: fst(F[1]), o: owned(P[1]) }, { r: { hp: 307, max: 120 }, d: { hp: 1, max: 1 }, o: { max: 299, hp: 100 } });
    // A later ordinary destroy of a remnant refunds exactly 1.
    setPhaseTagResolver(null);
    await ev.actions.destroy(w.ctx, { tokens: [F[1].tokenDoc], options: { show: "none" } });
    eq("later destroy of a remnant: +1 Max, +1 HP", owned(P[1]), { max: 300, hp: 101 });
  }
  { // Army OFF with the option: today's merge
    const { w, P, F } = await fourWorld();
    setPhaseTagResolver(() => null);
    eq("army off: done", await runR(w), true);
    ok("army off: donors destroyed as today", !onField(w, F[1]) && !onField(w, F[2]) && !onField(w, F[3]) && fhp(F[0]) === 310);
    eq("army off: owners get the whole Max back", owned(P[1]), { max: 300, hp: 100 });
  }
  { // no option, Army on: today's merge
    const { w, F } = await fourWorld();
    setPhaseTagResolver(ARMY);
    await run(w);
    ok("no option: donors destroyed even in an Army phase", !onField(w, F[1]) && fhp(F[0]) === 310);
  }
  { // one big + 1/1s only: false, nothing written, no stamp
    const w = makeWorld();
    const a = w.addPlayer("Hina", 400, 100), b = w.addPlayer("Keren", 300, 100), c = w.addPlayer("Zarg", 300, 100);
    await w.addTorn(a, 250); await w.addTorn(b, 1); await w.addTorn(c, 1);
    const fa = await w.addFragment(a, 250, 250, 2), fb = await w.addFragment(b, 1, 1, 0), fc = await w.addFragment(c, 1, 1, 0);
    setPhaseTagResolver(ARMY);
    const e = { payload: {} };
    eq("big + 1/1s: false", await runR(w, e), false);
    ok("big + 1/1s: untouched, no stamps", fhp(fa) === 250 && fhp(fb) === 1 && fhp(fc) === 1 && mark(fa).soulMergeHp === undefined && mark(fb).soulMergedInto === undefined);
    eq("big + 1/1s: var 0", e.payload._chainVars.confluence_hp, 0);
  }
  { // big + 1/1 + 40/40: only the 40 gives (39), the 1/1 is untouched
    const w = makeWorld();
    const a = w.addPlayer("Hina", 400, 100), b = w.addPlayer("Keren", 300, 100), c = w.addPlayer("Zarg", 300, 100);
    await w.addTorn(a, 250); await w.addTorn(b, 1); await w.addTorn(c, 40);
    const fa = await w.addFragment(a, 250, 250, 2), fb = await w.addFragment(b, 1, 1, 0), fc = await w.addFragment(c, 40, 40, 2);
    setPhaseTagResolver(ARMY);
    eq("mixed: done", await runR(w), true);
    eq("mixed: recipient +39, 1/1 untouched, 40 -> 1/1", { a: fhp(fa), b: fst(fb), c: fst(fc), ob: owned(b), oc: owned(c) }, { a: 289, b: { hp: 1, max: 1 }, c: { hp: 1, max: 1 }, ob: { max: 299, hp: 100 }, oc: { max: 299, hp: 100 } });
    ok("mixed: the 1/1 never stamped", mark(fb).soulMergedInto === undefined);
  }
  { // permanent donor in an Army phase (ruling 2026-12-13): a 1/1 remnant, gives hp - 1, pays nothing, ledger whole
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 120, 1), zarg = w.addPlayer("Zarg", 300, 100);
    await w.addTorn(hina, 119); await w.addTorn(zarg, 80);
    const fP = await w.addFragment(hina, 30, 119, 2, true);
    const fZ = await w.addFragment(zarg, 80, 80, 2);
    setPhaseTagResolver(ARMY);
    eq("permanent donor (Army): done", await runR(w), true);
    ok("permanent donor (Army): stays on the field as 1/1, recipient took 29", onField(w, fP) && onField(w, fZ) && fhp(fZ) === 109);
    eq("permanent donor (Army): fragment 1/1", fst(fP), { hp: 1, max: 1 });
    eq("permanent donor (Army): owner pays nothing, stays 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
    ok("permanent donor (Army): never paid out, stamps cleared, still permanent", mark(fP).soulReturned === false && mark(fP).soulRefundDone === undefined && mark(fP).soulMergedInto == null && mark(fP).soulMergeRemnant == null && mark(fP).soulPermanent === true);
    eq("permanent donor (Army): no soul_fragment_destroyed", b1(w), 0);
  }
  { // F5 mid remnant-merge: stamps written (remnant), recipient stamped, not applied -> resume adds hp-1 once, donors stay 1/1
    const { w, P, F } = await fourWorld();
    for (const i of [1, 2, 3]) await markAeOf(F[i]).update({ [`flags.${NS}.soulMergedInto`]: F[0].tokenDoc.id, [`flags.${NS}.soulMergeRemnant`]: true });
    await markAeOf(F[0]).update({ [`flags.${NS}.soulMergeHp`]: 307, [`flags.${NS}.soulMergeApplied`]: false });
    setPhaseTagResolver(() => null);   // the tag is off by now: the stamp decides
    eq("resume remnant: finishes", await run(w), true);
    eq("resume remnant: recipient 307 once", fhp(F[0]), 307);
    ok("resume remnant: donors 1/1 on the field, owners 299", [1, 2, 3].every((i) => onField(w, F[i]) && fhp(F[i]) === 1) && owned(P[1]).max === 299);
  }
  { // F5 after the first donor became a remnant (recipient applied): the next merge finishes the rest, no double add / refund
    // (the action's resume; the round end runs the same finishMerges, but its Calling + lock then move the numbers)
    const { w, P, F } = await fourWorld();
    for (const i of [1, 2, 3]) await markAeOf(F[i]).update({ [`flags.${NS}.soulMergedInto`]: F[0].tokenDoc.id, [`flags.${NS}.soulMergeRemnant`]: true });
    await markAeOf(F[0]).update({ [`flags.${NS}.soulMergeHp`]: 307, [`flags.${NS}.soulMergeApplied`]: true });
    await F[0].actorDoc.update({ "system.props.current_hp": 307 });
    // donor 1 already done (owner refunded, fragment 1/1), stamp not yet cleared
    const t1 = P[1].actorDoc.effects.find((x) => x.flags?.[NS]?.soulTorn);
    await t1.update({ [`flags.${NS}.soulStolen`]: 1 });
    await F[1].actorDoc.update({ "system.props.max_hp": 1, "system.props.current_hp": 1 });
    eq("partial resume: finishes", await run(w), true);
    eq("partial resume: recipient not added again, stamps cleared", { hp: fhp(F[0]), s: mark(F[0]).soulMergeHp ?? null }, { hp: 307, s: null });
    eq("partial resume: donor 1 still 1/1, owner 299 (no second refund)", { f: fst(F[1]), o: owned(P[1]).max }, { f: { hp: 1, max: 1 }, o: 299 });
    ok("partial resume: donors 2, 3 became remnants", [2, 3].every((i) => onField(w, F[i]) && mark(F[i]).soulMergedInto == null) && owned(P[2]).max === 299);
  }
  setPhaseTagResolver(null);
}

// ── Nox Servant rulings 2026-12-04 (A: Max 1 / HP 1, one permanent fragment holds the rest;
//    B: that fragment recovers to full at round end), through the real onRoundEnd ─────────
{
  const { refundSplit } = await import("./soul-tithe.js");
  const fmax = (f) => f.actorDoc.system.props.max_hp;
  const servant = (...names) => setServantPredicate((a) => names.includes(a?.name));
  { // mark + tear: owner 120/120 (base 150, torn 30) with a 30/30 ORDINARY fragment
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 150, 120); await w.addTorn(hina, 30);
    const f = await w.addFragment(hina, 30, 30, 4);   // Called this round already: no Calling noise
    servant("Hina");
    await ev.onRoundEnd(w.ctx);
    eq("A mark+tear: owner 1/1", owned(hina), { max: 1, hp: 1 });
    ok("A mark+tear: same token, now permanent", onField(w, f) && mark(f).soulPermanent === true && w.dCombat.combatants.filter((c) => c.side === "enemy").length === 1);
    eq("A mark+tear: fragment 149/149 (everything held)", { hp: fhp(f), max: fmax(f) }, { hp: 149, max: 149 });
    eq("A mark+tear: ledger exact (stolen 149, nothing eaten)", { stolen: torn(hina).soulStolen, eaten: torn(hina).soulEaten ?? 0 }, { stolen: 149, eaten: 0 });
    eq("A mark+tear: a later destroy refunds exactly what it holds", refundSplit({ stolen: torn(hina).soulStolen, eaten: torn(hina).soulEaten ?? 0 }), { returned: 149, keep: 0 });
    // a second round end: nothing more to take (keep), no second lock line
    const before = w.logs.filter((m) => String(m).startsWith("Hina locked")).length;
    w.dCombat.round = 5; await markAeOf(f).update({ [`flags.${NS}.soulCalledRound`]: 5 });
    await ev.onRoundEnd(w.ctx);
    ok("A keep: the next round end takes nothing", w.logs.filter((m) => String(m).startsWith("Hina locked")).length === before && owned(hina).max === 1 && fmax(f) === 149);
  }
  { // mark + tear on a HURT ordinary fragment: Max 149, then B recovers it to full the same round end
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 150, 120); await w.addTorn(hina, 30);
    const f = await w.addFragment(hina, 10, 30, 4);
    servant("Hina");
    await ev.onRoundEnd(w.ctx);
    eq("A+B hurt ordinary: grown to 149 Max and recovered to 149", { hp: fhp(f), max: fmax(f), perm: mark(f).soulPermanent }, { hp: 149, max: 149, perm: true });
  }
  { // grow: a permanent fragment stands, but the Servant's Max is back above 1 (a refund / an old save)
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 150, 20); await w.addTorn(hina, 119);   // Max 31
    const f = await w.addFragment(hina, 100, 119, 4, true);
    servant("Hina");
    await ev.onRoundEnd(w.ctx);
    eq("A grow: owner 1/1", owned(hina), { max: 1, hp: 1 });
    eq("A grow: the same permanent fragment holds 149, recovered full", { hp: fhp(f), max: fmax(f), stolen: torn(hina).soulStolen, n: w.dCombat.combatants.filter((c) => c.side === "enemy").length }, { hp: 149, max: 149, stolen: 149, n: 1 });
  }
  { // B: keep + recovery 96/192 -> 192/192; overflow 222/150 untouched; ordinary 40/80 untouched
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 193, 1); await w.addTorn(hina, 192);
    const keren = w.addPlayer("Keren", 151, 1); await w.addTorn(keren, 150);
    const zarg = w.addPlayer("Zarg", 300, 220); await w.addTorn(zarg, 80);
    const fh = await w.addFragment(hina, 96, 192, 4, true);
    const fk = await w.addFragment(keren, 222, 150, 4, true);
    const fz = await w.addFragment(zarg, 40, 80, 4);
    servant("Hina", "Keren");
    await ev.onRoundEnd(w.ctx);
    eq("B recover: 96/192 -> 192/192", { hp: fhp(fh), max: fmax(fh) }, { hp: 192, max: 192 });
    eq("B overflow: 222/150 untouched", { hp: fhp(fk), max: fmax(fk) }, { hp: 222, max: 150 });
    eq("B ordinary: 40/80 untouched", { hp: fhp(fz), max: fmax(fz) }, { hp: 40, max: 80 });
    eq("B owners unchanged", [owned(hina), owned(keren), owned(zarg)], [{ max: 1, hp: 1 }, { max: 1, hp: 1 }, { max: 220, hp: 220 }]);
    ok("B a recovery log line, without the words the gaps check greps (locked|spawned|tear)", w.logs.some((m) => /recovers to full/.test(String(m)) && !/locked|spawned|tear/.test(String(m))));
  }
  { // the binding (noxServant, tearDown): a KO'd player with an ordinary fragment -> mark + tear
    const w = makeWorld();
    const zarg = w.addPlayer("Zarg", 150, 0); await w.addTorn(zarg, 30);
    const f = await w.addFragment(zarg, 30, 30, 4);
    setServantPredicate(() => false);
    await ev.actions.noxServant(w.ctx, { tokens: [zarg.tokenDoc] });
    eq("A binding: Max 1 (HP stays 0: makeNoxServant revives)", owned(zarg), { max: 1, hp: 0 });
    eq("A binding: same token, permanent, holds 149", { perm: mark(f).soulPermanent, hp: fhp(f), max: fmax(f), stolen: torn(zarg).soulStolen, on: onField(w, f) }, { perm: true, hp: 149, max: 149, stolen: 149, on: true });
  }

  // ── Fix pass 6 (2026-12-05): the round end while a boss rule HOLDS the event (Nidhogg down:
  //    Crystal Round, or the permanent exposure after the Oath) runs onRoundEndHeld = the Servant
  //    step ONLY. No Calling, no ordinary lock, no recovery. The same world through the OPEN
  //    onRoundEnd is the control (it must do every one of those things, so this cannot pass vacuously).
  ok("held: onRoundEndHeld is registered on Soul Tithe", typeof ev.onRoundEndHeld === "function");
  const heldWorld = async () => {
    const w = makeWorld();
    const P = {};
    // Servants
    P.keren = w.addPlayer("Keren", 108, 21);                                    // no fragment (devoured last round), Max 108
    P.blanche = w.addPlayer("Blanche", 150, 20); await w.addTorn(P.blanche, 119); // Max 31, a HURT permanent fragment
    const fb = await w.addFragment(P.blanche, 100, 119, 4, true);
    P.mira = w.addPlayer("Mira", 150, 120); await w.addTorn(P.mira, 30);        // an ORDINARY fragment
    const fm = await w.addFragment(P.mira, 30, 30, 4);
    P.hina = w.addPlayer("Hina", 193, 1); await w.addTorn(P.hina, 192);         // already 1/1, hurt permanent 96/192
    const fh = await w.addFragment(P.hina, 96, 192, 4, true);
    P.kael = w.addPlayer("Kael", 50, 0);                                        // a KO'd Servant, no fragment
    P.gus = w.addPlayer("Gus", 200, 50); P.gus.actorDoc.flags[NS] = { bdGuest: true };   // a guest (never a player)
    // non-Servants
    P.zarg = w.addPlayer("Zarg", 300, 220); await w.addTorn(P.zarg, 80);        // ordinary fragment, may Call this round
    const fz = await w.addFragment(P.zarg, 40, 80, 2);
    P.tess = w.addPlayer("Tess", 300, 200);                                     // wounded, no fragment: the open lock tears her
    setServantPredicate((a) => ["Keren", "Blanche", "Mira", "Hina", "Kael", "Gus"].includes(a?.name));
    return { w, P, fb, fm, fh, fz };
  };
  const noFrag = (w, name) => w.logs.some((m) => String(m).startsWith("WARN") && String(m).includes(`${name} gets no fragment`));
  const lockLines = (w) => w.logs.filter((m) => / locked — /.test(String(m))).length;
  { // control: the OPEN round end does all of it
    const { w, P, fb, fz } = await heldWorld();
    await ev.onRoundEnd(w.ctx);
    ok("held control (open): Zarg's fragment Calls (40 -> 80)", fhp(fz) === 80 && owned(P.zarg).max === 180);
    ok("held control (open): Tess is locked (tear planned)", noFrag(w, "Tess"));
    ok("held control (open): Blanche's grown fragment recovers to full", fhp(fb) === 149);
    ok("held control (open): Keren's tear is planned", noFrag(w, "Keren"));
  }
  { // held
    const { w, P, fb, fm, fh, fz } = await heldWorld();
    await ev.onRoundEndHeld(w.ctx);
    ok("held: Keren (Servant, Max 108, no fragment) is planned for the tear", noFrag(w, "Keren"));
    eq("held: Keren keeps Max until a fragment stands (fragment first)", owned(P.keren), { max: 108, hp: 21 });
    eq("held: Blanche grows to 1/1, fragment 130/149 (grown, NOT recovered)", { o: owned(P.blanche), hp: fhp(fb), max: fmax(fb), perm: mark(fb).soulPermanent }, { o: { max: 1, hp: 1 }, hp: 130, max: 149, perm: true });
    eq("held: Mira's ordinary fragment is marked permanent and takes the rest", { o: owned(P.mira), hp: fhp(fm), max: fmax(fm), perm: mark(fm).soulPermanent }, { o: { max: 1, hp: 1 }, hp: 149, max: 149, perm: true });
    eq("held: Hina (already 1/1) keep; her hurt permanent fragment is NOT recovered", { o: owned(P.hina), hp: fhp(fh), max: fmax(fh) }, { o: { max: 1, hp: 1 }, hp: 96, max: 192 });
    ok("held: KO'd Servant Kael waits (no tear)", !noFrag(w, "Kael") && owned(P.kael).max === 50 && owned(P.kael).hp === 0);
    ok("held: the guest is never a player (no tear)", !noFrag(w, "Gus") && owned(P.gus).max === 200);
    eq("held: Zarg (non-Servant) untouched: no Calling", { o: owned(P.zarg), hp: fhp(fz), called: mark(fz).soulCalledRound }, { o: { max: 220, hp: 220 }, hp: 40, called: 2 });
    ok("held: Tess (non-Servant, wounded) untouched: no ordinary lock", !noFrag(w, "Tess") && owned(P.tess).max === 300 && owned(P.tess).hp === 200);
    ok("held: no Calling log, no recovery log", !w.logs.some((m) => / Calls — |recovers to full/.test(String(m))));
    eq("held: exactly two lock lines (Blanche grow, Mira mark)", lockLines(w), 2);
    // a replay (F5 inside ROUND_START before the wrap) changes nothing
    const snap = JSON.stringify([owned(P.blanche), owned(P.mira), owned(P.hina), fhp(fb), fmax(fb), fhp(fm), fmax(fm), fhp(fh), torn(P.blanche).soulStolen, torn(P.mira).soulStolen, w.dCombat.combatants.length]);
    await ev.onRoundEndHeld(w.ctx);
    eq("held: a second run is a no-op (keep)", JSON.stringify([owned(P.blanche), owned(P.mira), owned(P.hina), fhp(fb), fmax(fb), fhp(fm), fmax(fm), fhp(fh), torn(P.blanche).soulStolen, torn(P.mira).soulStolen, w.dCombat.combatants.length]), snap);
    eq("held: no new lock line on the replay", lockLines(w), 2);
  }
  setServantPredicate(null);
}

console.log(`soul-tithe-confluence: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
