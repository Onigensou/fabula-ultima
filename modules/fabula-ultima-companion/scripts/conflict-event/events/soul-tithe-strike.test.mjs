// Bare-Node harness for Soul Strike (2026-11-27, damage = HALF the fragment's HP per the 2026-11-28 ruling): step 1 rankFragments + planStrike (pure),
// step 2 the strikeFragment action + its F5 repair (finishStrikes, run by sweepDestroyed).
//   node scripts/conflict-event/events/soul-tithe-strike.test.mjs
globalThis.game = { user: { isGM: false } };   // emitBattlefieldObjectTrigger returns at once

const { rankFragments, planStrike, planConfluence, servantStep, setServantPredicate } = await import("./soul-tithe.js");
const { getConflictEvent } = await import("../conflict-event-registry.js");

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.error(`FAIL ${name}`); } }
const eq = (name, a, b) => ok(`${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));
const ids = (l) => rankFragments(l).map((f) => f.id);

// rankFragments
eq("rank: HP desc", ids([{ id: "a", hp: 50, max: 90, slot: 0 }, { id: "b", hp: 80, max: 60, slot: 1 }]), ["b", "a"]);
eq("rank: HP tie -> Max desc", ids([{ id: "a", hp: 50, max: 60, slot: 0 }, { id: "b", hp: 50, max: 80, slot: 1 }]), ["b", "a"]);
eq("rank: HP+Max tie -> slot asc", ids([{ id: "a", hp: 50, max: 60, slot: 2 }, { id: "b", hp: 50, max: 60, slot: 1 }, { id: "c", hp: 50, max: 60, slot: 3 }]), ["b", "a", "c"]);
eq("rank: missing slot last", ids([{ id: "a", hp: 50, max: 60, slot: -1 }, { id: "b", hp: 50, max: 60, slot: 3 }, { id: "c", hp: 50, max: 60 }]), ["b", "a", "c"]);
eq("rank: empty / null", [ids([]), ids(null)], [[], []]);
const src = [{ id: "a", hp: 1, max: 1, slot: 0 }, { id: "b", hp: 2, max: 1, slot: 1 }];
rankFragments(src);
eq("rank: does not mutate input", src.map((f) => f.id), ["a", "b"]);
eq("confluence still uses the same order", planConfluence([{ id: "a", hp: 50, max: 60, slot: 0 }, { id: "b", hp: 50, max: 80, slot: 1 }])?.recipientId, "b");

// planStrike
const big = [{ id: "a", hp: 310, max: 120, slot: 0 }, { id: "b", hp: 40, max: 40, slot: 1 }];
eq("strike: hit 310/120 -> X 155, fragment keeps 155", planStrike({ list: big, hit: true }), { fragmentId: "a", hp: 310, amount: 155, loss: 155, newHp: 155, destroys: false });
eq("strike: hit 120 -> X 60", planStrike({ list: [{ id: "a", hp: 120, max: 120, slot: 0 }], hit: true }), { fragmentId: "a", hp: 120, amount: 60, loss: 60, newHp: 60, destroys: false });
eq("strike: odd hit 151 -> X 75 (floor)", planStrike({ list: [{ id: "a", hp: 151, max: 120, slot: 0 }], hit: true }), { fragmentId: "a", hp: 151, amount: 75, loss: 75, newHp: 76, destroys: false });
eq("strike: pierce miss halves X (ceil)", planStrike({ list: [{ id: "a", hp: 310, max: 120, slot: 0 }], pierceMiss: true }), { fragmentId: "a", hp: 310, amount: 155, loss: 78, newHp: 232, destroys: false });
eq("strike: odd pierce miss ceil of X", planStrike({ list: [{ id: "a", hp: 151, max: 120, slot: 0 }], pierceMiss: true }), { fragmentId: "a", hp: 151, amount: 75, loss: 38, newHp: 113, destroys: false });
eq("strike: 1 HP -> X 0, nothing lost, still standing", planStrike({ list: [{ id: "a", hp: 1, max: 5, slot: 0 }], hit: true }), { fragmentId: "a", hp: 1, amount: 0, loss: 0, newHp: 1, destroys: false });
eq("strike: neither hit nor pierceMiss -> loss 0", planStrike({ list: big }), { fragmentId: "a", hp: 310, amount: 155, loss: 0, newHp: 310, destroys: false });
{ let never = true; for (let hp = 1; hp <= 400; hp++) { const r = planStrike({ list: [{ id: "a", hp, max: 9, slot: 0 }], hit: true }); if (r.destroys || r.newHp <= 0 || r.newHp !== hp - Math.floor(hp / 2)) never = false; } ok("strike: a hit never destroys (hp 1..400), newHp = ceil(hp/2)", never); }
eq("strike: empty -> null", planStrike({ list: [] }), null);
eq("strike: no args -> null", planStrike(), null);
eq("strike: only dead -> null", planStrike({ list: [{ id: "a", hp: 0, max: 9, slot: 0 }], hit: true }), null);
eq("strike: picks top by rank (tie -> Max)", planStrike({ list: [{ id: "a", hp: 50, max: 60, slot: 0 }, { id: "b", hp: 50, max: 80, slot: 1 }], hit: true })?.fragmentId, "b");
eq("strike: hit on a fragment with low HP ignores dead ones", planStrike({ list: [{ id: "z", hp: 0, max: 99, slot: 0 }, { id: "a", hp: 30, max: 30, slot: 1 }], hit: true })?.fragmentId, "a");

// ── strikeFragment action (stand-in world, the soul-tithe-confluence.test.mjs pattern) ──
const NS = "fabula-ultima-companion";
let nid = 0;
const rid = () => `id${++nid}`;
// Every actor write, in order: { name, fragment, u }. The "never 0 HP" rule is asserted on these.
const WRITES = [];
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
      WRITES.push({ name, fragment, u: { ...u } });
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
  const addTorn = async (player, stolen) => {
    await player.actorDoc.createEmbeddedDocuments("ActiveEffect", [{
      name: "Soul-Torn", changes: [], flags: { [NS]: { soulTorn: true, soulStolen: stolen } },
    }]);
  };
  const addFragment = async (player, hp, max, permanent = false) => {
    const actor = makeActor(`${player.actorDoc.name}Frag`, { max, hp, fragment: true });
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Soul Fragment", flags: { [NS]: { soulFragmentMark: true, soulSpawnRound: 1, soulCalledRound: 2, soulReturned: false, ...(permanent ? { soulPermanent: true } : {}) } },
    }]);
    const c = { side: "enemy", actorDoc: actor, tokenDoc: token(actor, { soulFragmentOwner: player.actorDoc.uuid }) };
    dCombat.combatants.push(c);
    return c;
  };
  return { ctx, dCombat, scene, logs, addPlayer, addTorn, addFragment };
}
const mark = (f) => f.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark)?.flags?.[NS] ?? {};
const markAeOf = (f) => f.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark);
const onField = (w, c) => w.dCombat.combatants.includes(c);
const owned = (p) => ({ max: p.actorDoc.system.props.max_hp, hp: p.actorDoc.system.props.current_hp });
const fhp = (f) => f.actorDoc.system.props.current_hp;
const announced = (w) => w.logs.filter((m) => String(m).includes("soul_fragment_destroyed")).length;
const hpWrites = (name) => WRITES.filter((x) => x.name === name && "system.props.current_hp" in x.u).map((x) => x.u["system.props.current_hp"]);
const noZeroFragmentWrite = () => WRITES.every((x) => !x.fragment || x.u["system.props.current_hp"] !== 0);
const stampClear = (f) => { const m = mark(f); return m.soulStrikeKill == null && m.soulStrikeHp == null && m.soulStrikeRound == null; };

const ev = getConflictEvent("soul-tithe");
ok("strikeFragment registered", typeof ev?.actions?.strikeFragment === "function");
// The registered event is frozen, so onObjectDestroyed cannot be spied on. It is entered only by
// the engine on a 0 HP fragment; "no 0 HP write" + "owner HP unchanged" (a FULL refund raises it)
// are the discriminators.
const card = (row) => ({ payload: {}, actionResult: { perTargetResults: row ? [row] : [] } });
const strike = (w, effectCtx) => ev.actions.strikeFragment(w.ctx, { options: { show: "none" }, effectCtx });
// The sweep alone, through a path that runs it and nothing else on a one-fragment field
// (mergeFragments: finishMerges + sweepDestroyed, then "nothing to merge").
const sweep = (w) => ev.actions.mergeFragments(w.ctx, { options: { show: "none" }, effectCtx: { payload: {} } });

// Hina: base 300, HP 100, torn 120 (fragment 120/120); Keren: base 300, HP 100, torn 40 (fragment 40/40).
async function twoWorld({ hinaHp = 120, hinaMax = 120, permanent = false } = {}) {
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100), keren = w.addPlayer("Keren", 300, 100);
  await w.addTorn(hina, hinaMax); await w.addTorn(keren, 40);
  const fH = await w.addFragment(hina, hinaHp, hinaMax, permanent);
  const fK = await w.addFragment(keren, 40, 40);
  return { w, hina, keren, fH, fK };
}

// Hit: the fragment loses X = half its HP and SURVIVES; owner not refunded; no 0 write
{
  WRITES.length = 0;
  const { w, hina, keren, fH, fK } = await twoWorld();
  const e = card({ tokenUuid: "Scene.sc.Token.pc", hit: true });
  eq("hit: done", await strike(w, e), true);
  ok("hit: thrown fragment STILL on the field, other untouched", onField(w, fH) && onField(w, fK) && fhp(fK) === 40);
  eq("hit: 120 -> 60, one absolute write", [fhp(fH), hpWrites("HinaFrag")], [60, [60]]);
  eq("hit: owner NOT refunded (Max stays torn, HP unchanged)", owned(hina), { max: 180, hp: 100 });
  eq("hit: the other owner unchanged", owned(keren), { max: 260, hp: 100 });
  eq("hit: strike_amount on the chain = X", e.payload._chainVars.strike_amount, 60);
  eq("hit: soul_fragment_destroyed not raised", announced(w), 0);
  ok("hit: no refund stamps, strike stamps cleared", mark(fH).soulRefundDone !== true && stampClear(fH));
  ok("hit: no 0 write", noZeroFragmentWrite());
  ok("hit: log line", w.logs.some((m) => String(m).startsWith("strikeFragment: HinaFrag 120 -> 60 (hit)")));
}
// Overflowed fragment: X is half its whole HP; it survives with the rest
{
  WRITES.length = 0;
  const { w, hina, fH } = await twoWorld({ hinaHp: 310, hinaMax: 120 });
  const e = card({ hit: true });
  eq("overflow hit: done", await strike(w, e), true);
  eq("overflow hit: amount 155", e.payload._chainVars.strike_amount, 155);
  ok("overflow hit: survives at 155, owner not refunded", onField(w, fH) && fhp(fH) === 155 && JSON.stringify(owned(hina)) === JSON.stringify({ max: 180, hp: 100 }));
  ok("overflow hit: no 0 write", noZeroFragmentWrite());
}
// Pierce miss: fragment loses ceil(X/2), absolute set, stamps cleared, owner not refunded
{
  WRITES.length = 0;
  const { w, hina, fH, fK } = await twoWorld({ hinaHp: 151, hinaMax: 120 });
  const e = card({ hit: false, pierceMiss: true });
  eq("pierce miss: done", await strike(w, e), true);
  eq("pierce miss: 151 -> 113 (X 75, loss ceil 38), Max unchanged", { hp: fhp(fH), max: fH.actorDoc.system.props.max_hp }, { hp: 113, max: 120 });
  eq("pierce miss: one absolute HP write", hpWrites("HinaFrag"), [113]);
  ok("pierce miss: still standing, stamps cleared", onField(w, fH) && stampClear(fH));
  eq("pierce miss: owner not refunded", owned(hina), { max: 180, hp: 100 });
  ok("pierce miss: other fragment untouched, nothing announced", fhp(fK) === 40 && announced(w) === 0);
  ok("pierce miss: log line", w.logs.some((m) => String(m).startsWith("strikeFragment: HinaFrag 151 -> 113 (pierce-miss)")));
  // apply the stamped write twice = same HP: stamp as the action did, the sweep re-runs it
  // (one fragment on the field, so the sweep driver merges nothing)
  await w.scene.deleteEmbeddedDocuments("Token", [fK.tokenDoc.id]);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeHp`]: 113, [`flags.${NS}.soulStrikeKill`]: false });
  await sweep(w);
  eq("partial replayed by the sweep: same HP", fhp(fH), 113);
  ok("partial replayed: stamps cleared", stampClear(fH));
}
// 1 HP fragment: X = 0, nothing lost, nothing written (never destroyed by a strike)
{
  WRITES.length = 0;
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 1, 120);
  eq("1 HP: done", await strike(w, card({ pierceMiss: true })), true);
  ok("1 HP: still standing, owner not refunded, no write", onField(w, fH) && fhp(fH) === 1 && JSON.stringify(owned(hina)) === JSON.stringify({ max: 180, hp: 100 }) && WRITES.length === 0);
}
// Permanent (Nox Servant) fragment: halved like any other, stays on the field
{
  WRITES.length = 0;
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 120, 1);
  await w.addTorn(hina, 119);
  const fP = await w.addFragment(hina, 119, 119, true);
  eq("servant hit: done", await strike(w, card({ hit: true })), true);
  ok("servant hit: stands at 60 (X 59), owner not refunded", onField(w, fP) && fhp(fP) === 60 && JSON.stringify(owned(hina)) === JSON.stringify({ max: 1, hp: 1 }));
  ok("servant hit: no 0 write", noZeroFragmentWrite());
}
// No result row -> false, nothing written
{
  const { w, fH } = await twoWorld();
  WRITES.length = 0;
  eq("no actionResult: false", await strike(w, { payload: {} }), false);
  eq("no effectCtx: false", await strike(w, null), false);
  eq("empty perTargetResults: false", await strike(w, card(null)), false);
  ok("no row: nothing written, no stamp", WRITES.length === 0 && fhp(fH) === 120 && stampClear(fH) && onField(w, fH));
}
// loss 0 (neither hit nor pierceMiss: shielded out) -> true, nothing written
{
  const { w, fH } = await twoWorld();
  WRITES.length = 0;
  const e = card({ hit: false });
  eq("loss 0: true", await strike(w, e), true);
  ok("loss 0: nothing written, no stamp", WRITES.length === 0 && fhp(fH) === 120 && stampClear(fH) && onField(w, fH));
  eq("loss 0: X still on the chain (120 -> 60)", e.payload._chainVars.strike_amount, 60);
}
// No standing fragment -> false
{
  const w = makeWorld();
  w.addPlayer("Hina", 300, 100);
  eq("no fragment: false", await strike(w, card({ hit: true })), false);
}

// ── F5: stamps an F5 left behind ────────────────────────────────────────────
// Kill stamp, fragment standing -> the sweep pays max_only (a FULL refund would raise HP to 220)
{
  WRITES.length = 0;
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 120, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeHp`]: 0, [`flags.${NS}.soulStrikeKill`]: true, [`flags.${NS}.soulStrikeAmount`]: 120 });
  await sweep(w);
  ok("F5 kill stamp: sweep destroys it", !onField(w, fH));
  eq("F5 kill stamp: max_only (HP unchanged, never full)", owned(hina), { max: 300, hp: 100 });
  ok("F5 kill stamp: announced once, no 0 write", announced(w) === 1 && noZeroFragmentWrite());
}
// Kill stamp at round end (onRoundEnd's sweep)
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 120, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeKill`]: true });
  setServantPredicate(() => false);
  await ev.onRoundEnd(w.ctx);
  ok("F5 kill stamp, round end: destroyed max_only", !onField(w, fH) && JSON.stringify(owned(hina)) === JSON.stringify({ max: 300, hp: 100 }));
}
// Kill stamp from an OLDER round still finishes max_only
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 120, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 2, [`flags.${NS}.soulStrikeKill`]: true });
  await sweep(w);
  ok("F5 old kill stamp: destroyed max_only", !onField(w, fH) && JSON.stringify(owned(hina)) === JSON.stringify({ max: 300, hp: 100 }));
}
// Kill stamp and the fragment at 0 HP (no HP event): max_only, not the 0 HP FULL path
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 0, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeKill`]: true });
  await sweep(w);
  ok("F5 kill stamp at 0 HP: max_only", !onField(w, fH) && JSON.stringify(owned(hina)) === JSON.stringify({ max: 300, hp: 100 }));
}
// Kill stamp, refund half-written (soulReturned + the max_only target, not done): resumes at the same target
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 120, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeKill`]: true, [`flags.${NS}.soulReturned`]: true, [`flags.${NS}.soulRefundFrom`]: 100, [`flags.${NS}.soulRefundHp`]: 100 });
  await sweep(w);
  ok("F5 mid-refund: finished, HP unchanged", !onField(w, fH) && JSON.stringify(owned(hina)) === JSON.stringify({ max: 300, hp: 100 }));
}
// Partial stamp, HP above the stamp (the set never landed) -> set to the stamp, not subtracted
{
  WRITES.length = 0;
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 151, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeHp`]: 75, [`flags.${NS}.soulStrikeKill`]: false });
  await sweep(w);
  eq("F5 partial: set to the stamp", fhp(fH), 75);
  ok("F5 partial: standing, stamps cleared, owner not refunded", onField(w, fH) && stampClear(fH) && owned(hina).max === 180 && owned(hina).hp === 100);
  await sweep(w);
  eq("F5 partial: a second sweep changes nothing", hpWrites("HinaFrag"), [75]);
}
// Partial stamp, HP below the stamp (hit since) -> left alone
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 60, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeHp`]: 75, [`flags.${NS}.soulStrikeKill`]: false });
  await sweep(w);
  ok("F5 partial, HP below stamp: unchanged, cleared", fhp(fH) === 60 && stampClear(fH));
}
// Partial stamp from an older round -> cleared, nothing written (no subtract, no refund)
{
  WRITES.length = 0;
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  await w.addTorn(hina, 120);
  const fH = await w.addFragment(hina, 151, 120);
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 2, [`flags.${NS}.soulStrikeHp`]: 75, [`flags.${NS}.soulStrikeKill`]: false });
  await sweep(w);
  ok("F5 old partial: HP untouched, stamps cleared, warned", fhp(fH) === 151 && stampClear(fH) && hpWrites("HinaFrag").length === 0 && w.logs.some((m) => String(m).startsWith("WARN strikeFragment")));
}
// The action's own resume: a same-round stamp means its earlier run; it is finished, not thrown again
{
  WRITES.length = 0;
  const { w, hina, keren, fH, fK } = await twoWorld({ hinaHp: 151, hinaMax: 120 });
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeHp`]: 75, [`flags.${NS}.soulStrikeKill`]: false, [`flags.${NS}.soulStrikeAmount`]: 151 });
  const e = card({ pierceMiss: true });
  eq("resume partial: true", await strike(w, e), true);
  eq("resume partial: HP = stamp, not halved again", fhp(fH), 75);
  ok("resume partial: other fragment untouched, amount from the stamp", fhp(fK) === 40 && e.payload._chainVars.strike_amount === 151);
  ok("resume partial: owners untouched", owned(hina).max === 180 && owned(keren).max === 260);
}
{
  const { w, hina, fH, fK } = await twoWorld();
  await markAeOf(fH).update({ [`flags.${NS}.soulStrikeRound`]: 4, [`flags.${NS}.soulStrikeKill`]: true, [`flags.${NS}.soulStrikeAmount`]: 120 });
  eq("resume kill: true", await strike(w, card({ hit: true })), true);
  ok("resume kill: thrown one destroyed max_only, the next fragment NOT thrown", !onField(w, fH) && onField(w, fK) && fhp(fK) === 40
    && JSON.stringify(owned(hina)) === JSON.stringify({ max: 300, hp: 100 }));
  eq("resume kill: announced once", announced(w), 1);
}
// An older-round stamp does not swallow a fresh throw
{
  const { w, fH, fK } = await twoWorld();
  await markAeOf(fK).update({ [`flags.${NS}.soulStrikeRound`]: 2, [`flags.${NS}.soulStrikeHp`]: 20, [`flags.${NS}.soulStrikeKill`]: false });
  eq("old stamp + new throw: true", await strike(w, card({ pierceMiss: true })), true);
  ok("old stamp + new throw: old one cleared untouched, top fragment lost ceil(X/2)", fhp(fK) === 40 && stampClear(fK) && fhp(fH) === 90);
}
ok("never a 0 HP write to any fragment across the F5 cases", noZeroFragmentWrite());

console.log(`soul-tithe-strike: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
