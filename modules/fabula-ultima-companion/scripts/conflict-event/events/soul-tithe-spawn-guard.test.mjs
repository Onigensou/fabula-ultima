// Bare-Node harness for the 2026-12-12 ruling: no Soul Fragment is created during crystal rounds or from the Oath on
// (spawnFragment's guard, boss-cycle fragmentSpawnBlocked). A refused spawn takes NO Max HP (both call sites: runLock, titheWound).
// The world has no fragment template, so a spawn that is let through ends at "no world actor is flagged ..." (a WARN): that line
// proves the guard did not refuse; the guard's own line proves it did.
//   node scripts/conflict-event/events/soul-tithe-spawn-guard.test.mjs
globalThis.game = { user: { isGM: false } };

const S = await import("./soul-tithe.js");
const { setServantPredicate, setSpawnBlockResolver, setServantSpawnExempt, SERVANT_SPAWN_EXEMPT, setDestroyShowPlayer } = S;
const { getConflictEvent } = await import("../conflict-event-registry.js");

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.error(`FAIL ${name}`); } }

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

const ev = getConflictEvent("soul-tithe");
const REFUSED = /none are created during crystal rounds/, NO_TEMPLATE = /WARN no world actor is flagged/;
const owned = (p) => ({ max: p.actorDoc.system.props.max_hp, hp: p.actorDoc.system.props.current_hp });
const tornOf = (p) => p.actorDoc.effects.filter((e) => e.flags?.[NS]?.soulTorn).length;
const fragsOf = (w) => w.dCombat.combatants.filter((c) => c.side === "enemy").length;
const has = (w, re) => w.logs.some((m) => re.test(String(m)));
const fresh = () => { const w = makeWorld(); const p = w.addPlayer("Hina", 300, 100); return { w, p }; };

ok("SERVANT_SPAWN_EXEMPT is false (ruled 2026-12-12: no fragment on screen in a crystal round)", SERVANT_SPAWN_EXEMPT === false);

// runLock, ordinary owner, blocked: refused, no Max HP lost, no Soul-Torn, no fragment
{
  const { w, p } = fresh();
  setServantPredicate(() => false); setSpawnBlockResolver(() => true);
  await ev.onRoundEnd(w.ctx);
  ok("lock blocked: refusal logged", has(w, REFUSED));
  ok("lock blocked: Max HP and HP untouched, no Soul-Torn, no fragment", owned(p).max === 300 && owned(p).hp === 100 && tornOf(p) === 0 && fragsOf(w) === 0);
}
// control: same world, not blocked -> the guard lets it through (the stub world then has no template)
{
  const { w, p } = fresh();
  setServantPredicate(() => false); setSpawnBlockResolver(() => false);
  await ev.onRoundEnd(w.ctx);
  ok("lock control: not refused, reaches the template lookup", !has(w, REFUSED) && has(w, NO_TEMPLATE));
  ok("lock control: Max HP still untouched (no fragment spawned in this stub)", owned(p).max === 300 && tornOf(p) === 0);
}
// titheWound (Soul Ripper), blocked
{
  const { w, p } = fresh();
  setSpawnBlockResolver(() => true);
  const r = await ev.actions.titheWound(w.ctx, { tokens: [{ actor: p.actorDoc }], amount: 40 });
  ok("titheWound blocked: returns false, refusal logged", r === false && has(w, REFUSED));
  ok("titheWound blocked: Max HP and HP untouched, no Soul-Torn, no fragment", owned(p).max === 300 && owned(p).hp === 100 && tornOf(p) === 0 && fragsOf(w) === 0);
}
{
  const { w, p } = fresh();
  setSpawnBlockResolver(() => false);
  await ev.actions.titheWound(w.ctx, { tokens: [{ actor: p.actorDoc }], amount: 40 });
  ok("titheWound control: not refused", !has(w, REFUSED) && has(w, NO_TEMPLATE));
}
// Nox Servant tear in a crystal round: exempt ON lets it through, exempt OFF refuses it (and takes no Max HP)
{
  setServantPredicate((a) => a?.name === "Hina"); setSpawnBlockResolver(() => true);
  setServantSpawnExempt(true);
  const on = fresh();
  await ev.onRoundEnd(on.w.ctx);
  ok("servant, exempt ON: not refused (reaches the template lookup)", !has(on.w, REFUSED) && has(on.w, NO_TEMPLATE));
  setServantSpawnExempt(false);
  const off = fresh();
  await ev.onRoundEnd(off.w.ctx);
  ok("servant, exempt OFF: refused", has(off.w, REFUSED));
  ok("servant, exempt OFF: Max HP untouched (no tear without a fragment), no Soul-Torn, no fragment", owned(off.p).max === 300 && owned(off.p).hp === 100 && tornOf(off.p) === 0 && fragsOf(off.w) === 0);
  // an ORDINARY owner is refused whatever the exemption says
  setServantPredicate(() => false); setServantSpawnExempt(true);
  const ord = fresh();
  await ev.onRoundEnd(ord.w.ctx);
  ok("non-servant, exempt ON: still refused", has(ord.w, REFUSED));
  setServantSpawnExempt(null);
}
setServantPredicate(null); setSpawnBlockResolver(null);

// The fall (onDown destroyAllFragments): with the exemption OFF a Servant's permanent fragment goes too, without a refund
{
  const build = async () => {
    const w = makeWorld();
    const hina = w.addPlayer("Hina", 150, 1), keren = w.addPlayer("Keren", 150, 100);
    await w.addTorn(hina, 149); await w.addTorn(keren, 40);
    const perm = await w.addFragment(hina, 149, 149, 4, true), ord = await w.addFragment(keren, 40, 40, 4);
    return { w, hina, keren, perm, ord };
  };
  const on = (w, c) => w.dCombat.combatants.includes(c);
  setServantSpawnExempt(false);
  { const { w, hina, keren, perm, ord } = await build();
    await ev.actions.destroyAllFragments(w.ctx);
    ok("fall, exempt OFF: no fragment left on the field", !on(w, perm) && !on(w, ord));
    ok("fall, exempt OFF: permanent pays NOTHING (owner stays Max 1), ordinary refunds as usual", owned(hina).max === 1 && owned(keren).max === 150, JSON.stringify([owned(hina), owned(keren)]));
    // fix-batch-6: the doomed permanent's "paid nothing" mark write is skipped (the token is removed in the same call); the destroyed event stamp stays
    ok("fall, exempt OFF: permanent's destroyed event stamped, no paid-none write", (() => { const m = perm.actorDoc.effects.find((e) => e.flags?.["fabula-ultima-companion"]?.soulFragmentMark)?.flags?.["fabula-ultima-companion"] ?? {}; return m.soulDestroyedFired === true && m.soulRefundDone !== true; })()); }
  setServantSpawnExempt(true);
  { const { w, perm, ord } = await build();
    await ev.actions.destroyAllFragments(w.ctx);
    ok("fall, exempt ON: permanent kept, ordinary destroyed", on(w, perm) && !on(w, ord)); }
  setServantSpawnExempt(null);
}

// fix-batch-6c: the Oath's down beat (request.silent) destroys ordinary fragments with NO show but still refunds; the fall keeps the show
{
  const shows = [];
  setDestroyShowPlayer(async (_c, kind, items) => { shows.push([kind, items.length]); return null; });
  const run = async (req) => {
    shows.length = 0;
    const w = makeWorld(), keren = w.addPlayer("Keren", 150, 100);
    await w.addTorn(keren, 40);
    const ord = await w.addFragment(keren, 40, 40, 4);
    await ev.actions.destroyAllFragments(w.ctx, req);
    return { gone: !w.dCombat.combatants.includes(ord), max: owned(keren).max };
  };
  const fall = await run({});
  ok("fall: the destroy show is requested", shows.length === 1 && shows[0][0] === "destroy", JSON.stringify(shows));
  ok("fall: fragment gone, refunded", fall.gone && fall.max === 150);
  const oath = await run({ silent: true });
  ok("oath (silent): no destroy show", shows.length === 0, JSON.stringify(shows));
  ok("oath (silent): fragment gone, refunded in full", oath.gone && oath.max === 150, JSON.stringify(oath));
  setDestroyShowPlayer(null);
}

console.log(`soul-tithe-spawn-guard: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
