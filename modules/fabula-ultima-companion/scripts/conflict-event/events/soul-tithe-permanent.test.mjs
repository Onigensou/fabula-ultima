// Bare-Node harness for the 2026-12-05 ruling (Option 1): a Nox Servant's PERMANENT fragment, destroyed,
// pays NOTHING; the Servant stays at Max 1 / HP 1; the round end's Servant step ("respawn") brings it back.
//   node scripts/conflict-event/events/soul-tithe-permanent.test.mjs
globalThis.game = { user: { isGM: false } };   // emitBattlefieldObjectTrigger returns at once

const S = await import("./soul-tithe.js");
const { servantStep, permanentRefund, REFUND, isPermanentFragmentAe, setServantPredicate } = S;
const { getConflictEvent } = await import("../conflict-event-registry.js");

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.error(`FAIL ${name}`); } }
const eq = (name, a, b) => ok(`${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));

// ── pure: permanentRefund ───────────────────────────────────────────────────
eq("permanentRefund: permanent + FULL -> none", permanentRefund({ permanent: true, refund: REFUND.FULL }), "none");
eq("permanentRefund: permanent + MAX_ONLY -> none", permanentRefund({ permanent: true, refund: REFUND.MAX_ONLY }), "none");
eq("permanentRefund: ordinary + FULL unchanged", permanentRefund({ permanent: false, refund: REFUND.FULL }), "full");
eq("permanentRefund: ordinary + MAX_ONLY unchanged", permanentRefund({ permanent: false, refund: REFUND.MAX_ONLY }), "max_only");
eq("permanentRefund: no flag = ordinary", permanentRefund({ refund: "full" }), "full");
eq("permanentRefund: truthy non-true is not permanent", permanentRefund({ permanent: 1, refund: "full" }), "full");

// ── pure: servantStep "respawn" table ───────────────────────────────────────
const step = (o) => servantStep({ ownerMax: 1, ownerHp: 1, ...o });
eq("respawn: no fragment, 1/1, ledger holds 119", step({ hasFragment: false, held: 119 }), "respawn");
eq("respawn: held 1 is enough", step({ hasFragment: false, held: 1 }), "respawn");
eq("respawn: ledger empty -> wait", step({ hasFragment: false, held: 0 }), "wait");
eq("respawn: held omitted -> wait (a caller that must not respawn)", step({ hasFragment: false }), "wait");
eq("respawn: KO'd Servant -> wait (no respawn while down)", step({ hasFragment: false, ownerHp: 0, held: 119 }), "wait");
eq("respawn: KO'd but tearDown -> respawn (binding path would, but it passes held 0)", step({ hasFragment: false, ownerHp: 0, held: 119, tearDown: true }), "respawn");
eq("respawn: permanent fragment standing -> keep (no second one)", step({ hasFragment: true, fragmentPermanent: true, held: 119 }), "keep");
eq("respawn: ordinary fragment standing -> mark", step({ hasFragment: true, fragmentPermanent: false, held: 119 }), "mark");
eq("respawn: Max above 1 still tears (not respawn)", step({ hasFragment: false, ownerMax: 31, ownerHp: 20, held: 119 }), "tear");
eq("respawn: permanent standing, Max above 1 -> grow", step({ hasFragment: true, fragmentPermanent: true, ownerMax: 31, ownerHp: 20, held: 119 }), "grow");
eq("table: wait / tear unchanged without held", [step({ hasFragment: false }), step({ hasFragment: false, ownerMax: 50, ownerHp: 50 })], ["wait", "tear"]);

// ── world stub (as the confluence harness) ──────────────────────────────────
const NS = "fabula-ultima-companion";
let nid = 0;
const rid = () => `id${++nid}`;
function setPath(obj, path, v) { const ks = path.split("."); let o = obj; for (const k of ks.slice(0, -1)) o = (o[k] ??= {}); o[ks[ks.length - 1]] = v; }
function applyUpdate(doc, u) { for (const [k, v] of Object.entries(u)) { if (k.includes(".")) setPath(doc, k, v); else doc[k] = v; } }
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
  a.system = { props: {
    get current_hp() { return a._hp; },
    get max_hp() {
      if (fragment) return a._fragMax;
      const torn = a.effects.find((e) => e.flags?.[NS]?.soulTorn);
      return a._base - (Number(torn?.flags?.[NS]?.soulStolen) || 0);
    },
    npc_rank: "",
  } };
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
  const addTorn = (player, stolen, eaten = 0) => player.actorDoc.createEmbeddedDocuments("ActiveEffect", [{
    name: "Soul-Torn", changes: [], flags: { [NS]: { soulTorn: true, soulStolen: stolen, ...(eaten ? { soulEaten: eaten } : {}) } },
  }]);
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
const markAeOf = (f) => f.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark);
const mark = (f) => markAeOf(f)?.flags?.[NS] ?? {};
const onField = (w, c) => w.dCombat.combatants.includes(c);
const owned = (p) => ({ max: p.actorDoc.system.props.max_hp, hp: p.actorDoc.system.props.current_hp });
const fhp = (f) => f.actorDoc.system.props.current_hp;
const ev = getConflictEvent("soul-tithe");
const noFrag = (w, name) => w.logs.filter((m) => String(m).startsWith("WARN") && String(m).includes(`${name} gets no fragment`)).length;
const destroyedEvents = (w) => w.logs.filter((m) => String(m).includes("soul_fragment_destroyed")).length;
const kill = (w, f) => ev.onObjectDestroyed(w.ctx, { actor: f.actorDoc, tokenDoc: f.tokenDoc, firedKeys: new Set() });
const devour = (w, f, options = { refund: "max_only", show: "none" }) => ev.actions.destroy(w.ctx, { tokens: [f.tokenDoc], options });
// Hina: Max 120 base, torn 119 (Servant at Max 1), permanent fragment 119/119. The control owner is ordinary.
async function servantWorld(fhpNow = 0) {
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1); await w.addTorn(hina, 119);
  const f = await w.addFragment(hina, fhpNow, 119, 2, true);
  return { w, hina, f };
}
setServantPredicate((a) => a?.name === "Hina");

{ // 1. party kill (0 HP): nothing paid, ledger intact, marked done, token handled by the defeat style (not here)
  const { w, hina, f } = await servantWorld(0);
  await kill(w, f);
  eq("kill: Servant stays 1/1", owned(hina), { max: 1, hp: 1 });
  eq("kill: ledger untouched (stolen 119)", torn(hina)?.soulStolen, 119);
  ok("kill: marked returned + done + none", mark(f).soulReturned === true && mark(f).soulRefundDone === true && mark(f).soulRefundNone === true);
  ok("kill: log says no refund", w.logs.some((m) => /no refund/.test(String(m))));
  eq("kill: soul_fragment_destroyed still fires (raised once)", destroyedEvents(w), 1);
  // a second call (F5 / second path) pays nothing and writes nothing new
  const n = w.logs.filter((m) => /no refund/.test(String(m))).length;
  await kill(w, f);
  eq("kill twice: still 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  eq("kill twice: the paid-none mark stops a second 'no refund' write", [n, w.logs.filter((m) => /no refund/.test(String(m))).length], [1, 1]);
}
{ // 2. 0-HP sweep at the round end pays nothing, removes the token, and the same round end plans the respawn once
  const { w, hina, f } = await servantWorld(0);
  await ev.onRoundEnd(w.ctx);
  ok("sweep: the 0-HP fragment is removed", !onField(w, f));
  eq("sweep: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  eq("sweep: the same round end plans exactly ONE respawn (no fragment, ledger holds)", noFrag(w, "Hina"), 1);
  ok("sweep: no recovery line, no lock line", !w.logs.some((m) => /locked|recovers to full/.test(String(m))));
}
{ // 3. Soul Devour (destroy max_only): nothing paid
  const { w, hina, f } = await servantWorld(119);
  await devour(w, f);
  ok("devour: token removed", !onField(w, f));
  eq("devour: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
}
{ // 3b. Soul Devour with the Army remnant option (ruling 2026-12-13): a 1/1 remnant, still pays nothing
  const { w, hina, f } = await servantWorld(119);
  S.setPhaseTagResolver(() => ({ c: { id: "boss" }, cycle: 2, phaseRound: 1 }));
  await devour(w, f, { refund: "max_only", show: "none", remnant: "armyOfTheDamned" });
  S.setPhaseTagResolver(null);
  ok("devour+remnant: stays on the field as a remnant", onField(w, f) && fhp(f) === 1 && f.actorDoc.system.props.max_hp === 1);
  eq("devour+remnant: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
}
{ // 4. Soul Strike kill (F5 kill stamp): nothing paid
  const { w, hina, f } = await servantWorld(119);
  await markAeOf(f).update({ [`flags.${NS}.soulStrikeKill`]: true, [`flags.${NS}.soulStrikeRound`]: 4 });
  await ev.actions.strikeFragment(w.ctx, { options: { show: "none" }, effectCtx: { payload: {}, actionResult: { perTargetResults: [{ hit: true }] } } });
  ok("strike kill: token removed", !onField(w, f));
  eq("strike kill: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
}
{ // 5. Soul Confluence donor: the permanent donor pays nothing; the ordinary donor still gets Max back
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1), zarg = w.addPlayer("Zarg", 300, 100), kai = w.addPlayer("Kai", 300, 100);
  await w.addTorn(hina, 119); await w.addTorn(zarg, 80); await w.addTorn(kai, 40);
  const fP = await w.addFragment(hina, 30, 119, 2, true);
  const fZ = await w.addFragment(zarg, 80, 80, 2);
  const fK = await w.addFragment(kai, 10, 40, 2);
  eq("confluence: done", await ev.actions.mergeFragments(w.ctx, { options: { show: "none" }, effectCtx: { payload: {} } }), true);
  ok("confluence: donors gone, recipient stands", !onField(w, fP) && !onField(w, fK) && onField(w, fZ));
  eq("confluence: permanent donor's owner pays nothing", owned(hina), { max: 1, hp: 1 });
  eq("confluence: ordinary donor's owner gets Max back, HP unmoved (unchanged rule)", owned(kai), { max: 300, hp: 100 });
}
{ // 6. controls: ordinary fragments' refunds are unchanged
  const w = makeWorld();
  const a = w.addPlayer("Aly", 300, 100), b = w.addPlayer("Bo", 300, 100);
  await w.addTorn(a, 60); await w.addTorn(b, 60);
  const fa = await w.addFragment(a, 0, 60, 2), fb = await w.addFragment(b, 60, 60, 2);
  await kill(w, fa);
  eq("control kill (FULL): Max and HP back", owned(a), { max: 300, hp: 160 });
  await devour(w, fb);
  eq("control devour (MAX_ONLY): Max back, HP unmoved", owned(b), { max: 300, hp: 100 });
  ok("control: no 'no refund' line", !w.logs.some((m) => /no refund/.test(String(m))));
}
{ // 7. a hit-less F5: a permanent fragment marked paid-none, then a round end -> still no refund, still one respawn plan
  const { w, hina, f } = await servantWorld(0);
  await kill(w, f);
  await ev.onRoundEnd(w.ctx);
  eq("F5 then round end: 1/1, ledger 119, token gone", [owned(hina), torn(hina).soulStolen, onField(w, f)], [{ max: 1, hp: 1 }, 119, false]);
  eq("F5 then round end: exactly one respawn plan", noFrag(w, "Hina"), 1);
}
{ // 8. respawn is a ROUND-END step only: not at the binding, not at the held round end twice for one fragment
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1); await w.addTorn(hina, 119);   // no fragment at all
  await ev.actions.lock?.(w.ctx, { tokens: [hina.tokenDoc] });
  eq("mid-round lock action does not respawn", noFrag(w, "Hina"), 0);
  await ev.onRoundEndHeld(w.ctx);
  eq("held round end respawns (default Q3)", noFrag(w, "Hina"), 1);
  await ev.onRoundEnd(w.ctx);
  eq("the open round end plans one too (no fragment ever stood in the stub)", noFrag(w, "Hina"), 2);
}
{ // 9. KO'd Servant and an empty ledger: no respawn attempt
  const w = makeWorld();
  const kael = w.addPlayer("Kael", 120, 0); await w.addTorn(kael, 119);
  const nolost = w.addPlayer("Nia", 120, 1);
  setServantPredicate((a) => ["Kael", "Nia"].includes(a?.name));
  await ev.onRoundEnd(w.ctx);
  eq("KO'd Servant: no respawn", noFrag(w, "Kael"), 0);
  eq("Servant at 1 Max with no ledger and Max 120 base: tears, not respawn (rest > 0 path)", noFrag(w, "Nia"), 1);
}
{ // 10. a standing permanent fragment: no second one
  const { w, hina, f } = await servantWorld(119);
  await ev.onRoundEnd(w.ctx);
  eq("fragment standing: no respawn plan, stays on field", [noFrag(w, "Hina"), onField(w, f)], [0, true]);
  await ev.onRoundEndHeld(w.ctx);
  eq("fragment standing, held round end: still none", noFrag(w, "Hina"), 0);
}
// ── Army of the Damned remnant (user ruling 2026-12-13, choice a) ──────────────
// A Servant's permanent fragment counts as part of the Army: Soul Devour / Soul Confluence with
// `remnant=armyOfTheDamned` (tag on) leave it at 1/1, pay the Servant nothing, keep the ledger whole,
// and the round end grows it back to the full held amount (it never leaves the field).
setServantPredicate((a) => a?.name === "Hina");   // test 9 changed it
{ // 11. pure: restoredRemnant
  const R = S.restoredRemnant ?? (() => "restoredRemnant missing");   // keeps the file running on an old soul-tithe.js (negative control)
  eq("restoredRemnant: permanent 1/1, held 119 -> 119/119", R({ hp: 1, max: 1, held: 119, permanent: true }), { max: 119, hp: 119 });
  eq("restoredRemnant: overflowed remnant 11/1 keeps the overflow (11 + 118)", R({ hp: 11, max: 1, held: 119, permanent: true }), { max: 119, hp: 129 });
  eq("restoredRemnant: ordinary 1/1 remnant -> null (its ledger is 1)", R({ hp: 1, max: 1, held: 119, permanent: false }), null);
  eq("restoredRemnant: not a remnant (Max above 1) -> null (squareFragment's job)", R({ hp: 30, max: 50, held: 119, permanent: true }), null);
  eq("restoredRemnant: full permanent -> null", R({ hp: 119, max: 119, held: 119, permanent: true }), null);
  eq("restoredRemnant: overflowed full recipient 222/150 -> null (never trimmed)", R({ hp: 222, max: 150, held: 150, permanent: true }), null);
  eq("restoredRemnant: held 1 -> null", R({ hp: 1, max: 1, held: 1, permanent: true }), null);
  eq("restoredRemnant: 0 HP -> null (the sweep's)", R({ hp: 0, max: 1, held: 119, permanent: true }), null);
}
{ // 12. pure: remnantPlan for a permanent fragment pays nothing and keeps the whole ledger
  eq("remnantPlan permanent max_only: give 0, keep 119, owner 1/1", S.remnantPlan({ held: 119, ownerHp: 1, ownerMax: 1, refund: "max_only", permanent: true }),
    { give: 0, keep: 119, ownerMax: 1, ownerHp: 1, fragment: { hp: 1, max: 1 } });
  eq("remnantPlan permanent full: same", S.remnantPlan({ held: 119, ownerHp: 1, ownerMax: 1, refund: "full", permanent: true }).give, 0);
  eq("remnantPlan ordinary: unchanged (keep 1)", S.remnantPlan({ held: 119, ownerHp: 1, ownerMax: 1, refund: "max_only" }).keep, 1);
}
const ARMY = (_d, tag) => (tag === "armyOfTheDamned" ? { c: { id: "boss" }, cycle: 2, phaseRound: 1, showItem: null } : null);
const fmax = (f) => f.actorDoc.system.props.max_hp;
const fst = (f) => ({ hp: fhp(f), max: fmax(f) });
const regrow = (w) => w.logs.filter((m) => /permanent remnant\) grows back/.test(String(m))).length;
const corrected = (w) => w.logs.filter((m) => String(m).startsWith("WARN") && /corrected/.test(String(m))).length;
const runR = (w) => ev.actions.mergeFragments(w.ctx, { options: { show: "none", remnant: "armyOfTheDamned" }, effectCtx: { payload: {} } });
{ // 13. Soul Devour in the Army phase -> remnant; round end -> back to full held, same token
  const { w, hina, f } = await servantWorld(119);
  await markAeOf(f).update({ [`flags.${NS}.soulCalledRound`]: 4 });   // no Calling this round end (keeps the numbers readable)
  S.setPhaseTagResolver(ARMY);
  await devour(w, f, { refund: "max_only", show: "none", remnant: "armyOfTheDamned" });
  eq("army devour: remnant 1/1 on the field", [onField(w, f), fst(f)], [true, { hp: 1, max: 1 }]);
  eq("army devour: Servant unrefunded 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  ok("army devour: never paid out (no returned / refundDone / refundNone)", mark(f).soulReturned === false && mark(f).soulRefundDone === undefined && mark(f).soulRefundNone === undefined);
  ok("army devour: no destroyed event, log says permanent remnant", destroyedEvents(w) === 0 && w.logs.some((m) => /\(permanent\) left as a remnant — no refund/.test(String(m))));
  await devour(w, f, { refund: "max_only", show: "none", remnant: "armyOfTheDamned" });
  eq("army devour again: no-op", [fst(f), owned(hina), torn(hina).soulStolen], [{ hp: 1, max: 1 }, { max: 1, hp: 1 }, 119]);
  await devour(w, f, { refund: "full", show: "none", remnant: "armyOfTheDamned" });
  eq("army devour refund=full: still nothing paid", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  await ev.onRoundEnd(w.ctx);
  eq("round end: the same token is back at full 119/119", [onField(w, f), fst(f)], [true, { hp: 119, max: 119 }]);
  eq("round end: Servant still 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  eq("round end: one regrowth line, no desync warning, no respawn plan", [regrow(w), corrected(w), noFrag(w, "Hina")], [1, 0, 0]);
  await ev.onRoundEnd(w.ctx);
  eq("second round end: nothing more", [fst(f), regrow(w)], [{ hp: 119, max: 119 }, 1]);
  S.setPhaseTagResolver(null);
}
{ // 13b. the held round end (dragon down) grows it back as well
  const { w, hina, f } = await servantWorld(119);
  S.setPhaseTagResolver(ARMY);
  await devour(w, f, { refund: "max_only", show: "none", remnant: "armyOfTheDamned" });
  S.setPhaseTagResolver(null);
  await ev.onRoundEndHeld(w.ctx);
  eq("held round end: back to 119/119, Servant 1/1, ledger 119", [fst(f), owned(hina), torn(hina).soulStolen], [{ hp: 119, max: 119 }, { max: 1, hp: 1 }, 119]);
}
// Confluence world: Hina (Servant) permanent 30/119, Zarg ordinary 80/80 at full HP (no lock wound); nobody Calls this round end.
async function confluenceWorld() {
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1), zarg = w.addPlayer("Zarg", 300, 220);
  await w.addTorn(hina, 119); await w.addTorn(zarg, 80);
  const fP = await w.addFragment(hina, 30, 119, 4, true);
  const fZ = await w.addFragment(zarg, 80, 80, 4);
  return { w, hina, zarg, fP, fZ };
}
{ // 14. Soul Confluence in the Army phase: the permanent donor stays 1/1, gives 29, pays nothing; round end regrows it, recipient overflow untouched
  const { w, hina, zarg, fP, fZ } = await confluenceWorld();
  S.setPhaseTagResolver(ARMY);
  eq("army confluence: done", await runR(w), true);
  eq("army confluence: recipient 80 + 29 = 109 over Max 80; donor 1/1 on the field", [fst(fZ), fst(fP), onField(w, fP)], [{ hp: 109, max: 80 }, { hp: 1, max: 1 }, true]);
  eq("army confluence: Servant unrefunded, ledger 119; Zarg unchanged", [owned(hina), torn(hina).soulStolen, owned(zarg)], [{ max: 1, hp: 1 }, 119, { max: 220, hp: 220 }]);
  ok("army confluence: donor still permanent, never paid out, stamps cleared", mark(fP).soulPermanent === true && mark(fP).soulReturned === false && mark(fP).soulMergedInto == null && mark(fP).soulMergeRemnant == null);
  S.setPhaseTagResolver(null);
  await ev.onRoundEnd(w.ctx);
  eq("round end: permanent donor back to 119/119", fst(fP), { hp: 119, max: 119 });
  eq("round end: recipient overflow untouched (109/80)", fst(fZ), { hp: 109, max: 80 });
  eq("round end: Servant 1/1, ledger 119, no respawn, no desync warning", [owned(hina), torn(hina).soulStolen, noFrag(w, "Hina"), corrected(w)], [{ max: 1, hp: 1 }, 119, 0, 0]);
}
{ // 14b. Army OFF with the option: today's merge (permanent donor destroyed, gives all 30, pays nothing)
  const { w, hina, fP, fZ } = await confluenceWorld();
  S.setPhaseTagResolver(() => null);
  eq("army off confluence: done", await runR(w), true);
  ok("army off confluence: permanent donor destroyed, recipient took all 30", !onField(w, fP) && fhp(fZ) === 110);
  eq("army off confluence: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
}
{ // 15. F5 mid remnant-merge with a permanent donor: stamps written, recipient not applied -> the resume finishes once
  const { w, hina, fP, fZ } = await confluenceWorld();
  await markAeOf(fP).update({ [`flags.${NS}.soulMergedInto`]: fZ.tokenDoc.id, [`flags.${NS}.soulMergeRemnant`]: true });
  await markAeOf(fZ).update({ [`flags.${NS}.soulMergeHp`]: 109, [`flags.${NS}.soulMergeApplied`]: false });
  S.setPhaseTagResolver(() => null);   // the tag is off by now: the stamp decides
  eq("resume: finishes", await ev.actions.mergeFragments(w.ctx, { options: { show: "none" }, effectCtx: { payload: {} } }), true);
  eq("resume: recipient 109 once, donor 1/1 on the field", [fhp(fZ), fst(fP), onField(w, fP)], [109, { hp: 1, max: 1 }, true]);
  eq("resume: Servant unrefunded, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  ok("resume: stamps cleared", mark(fP).soulMergedInto == null && mark(fP).soulMergeRemnant == null && mark(fZ).soulMergeHp == null);
  eq("resume again: nothing to finish (no stamp) -> plain merge would need the tag; recipient unchanged", fhp(fZ), 109);
}
{ // 15b. the same F5, finished by the ROUND END: merge completed, then the permanent remnant regrows in the same beat
  const { w, hina, fP, fZ } = await confluenceWorld();
  await markAeOf(fP).update({ [`flags.${NS}.soulMergedInto`]: fZ.tokenDoc.id, [`flags.${NS}.soulMergeRemnant`]: true });
  await markAeOf(fZ).update({ [`flags.${NS}.soulMergeHp`]: 109, [`flags.${NS}.soulMergeApplied`]: false });
  await ev.onRoundEnd(w.ctx);
  eq("round-end resume: recipient 109/80, donor regrown 119/119, Servant 1/1, ledger 119", [fst(fZ), fst(fP), owned(hina), torn(hina).soulStolen], [{ hp: 109, max: 80 }, { hp: 119, max: 119 }, { max: 1, hp: 1 }, 119]);
}
{ // 16. a party kill of the remnant still removes it, pays nothing, and the round end respawns it (unchanged)
  const { w, hina, f } = await servantWorld(119);
  S.setPhaseTagResolver(ARMY);
  await devour(w, f, { refund: "max_only", show: "none", remnant: "armyOfTheDamned" });
  S.setPhaseTagResolver(null);
  await f.actorDoc.update({ "system.props.current_hp": 0 });
  await kill(w, f);
  eq("remnant killed: Servant 1/1, ledger 119", [owned(hina), torn(hina).soulStolen], [{ max: 1, hp: 1 }, 119]);
  await ev.onRoundEnd(w.ctx);
  eq("remnant killed: removed, one respawn plan at the round end", [onField(w, f), noFrag(w, "Hina")], [false, 1]);
}
ok("isPermanentFragmentAe sanity", isPermanentFragmentAe({ flags: { [NS]: { soulFragmentMark: true, soulPermanent: true } } }) === true);
setServantPredicate(null);

console.log(`\nsoul-tithe-permanent: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
