// Bare-Node harness for the 2026-12-13 Soul Tithe write batch (perf): every document write of a round-end lock
// pass is counted with fakes that behave like Foundry + CSB where it costs (an ActiveEffect create without CSB's
// origin flags is followed by CSB's four setFlag writes, as CustomActiveEffect._onCreateOperation does).
//   node scripts/conflict-event/events/soul-tithe-batch.test.mjs
// Negative control: SOUL_TITHE_MODULE=<path to the pre-batch soul-tithe.js> with a loader that maps
// director-init.js / director-camera.js onto globalThis.__soulSpawnIo (see tools/handoffs/soul-tithe-batch.md):
// the count checks go red on the old one-at-a-time path.
globalThis.game = { user: { isGM: false }, actors: [], system: { id: "custom-system-builder" }, time: { serverTime: 1000 } };
globalThis.canvas = {};

const MOD = process.env.SOUL_TITHE_MODULE ?? "./soul-tithe.js";
const S = await import(MOD);
const { getConflictEvent } = await import("../conflict-event-registry.js");
const { setServantPredicate, setSpawnBlockResolver, setSheetPredicatesForTest } = S;

let pass = 0, fail = 0;
function ok(name, cond, info = "") { if (cond) pass++; else { fail++; console.error(`FAIL ${name}${info ? "  " + info : ""}`); } }
const eq = (name, a, b) => ok(`${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));

const NS = "fabula-ultima-companion", CSB = "custom-system-builder";
let nid = 0;
const rid = () => `id${String(++nid).padStart(14, "0")}`;
function setPath(obj, path, v) {
  const ks = path.split(".");
  let o = obj;
  for (const k of ks.slice(0, -1)) o = (o[k] ??= {});
  o[ks[ks.length - 1]] = v;
}
function applyUpdate(doc, u) { for (const [k, v] of Object.entries(u)) { if (k.includes(".")) setPath(doc, k, v); else doc[k] = v; } }

// ── The write log: one entry per document write (a socket message every client recomputes for) ──
let W = [];
const count = (kind) => W.filter((w) => w.kind === kind).length;
const countFor = (kind, who) => W.filter((w) => w.kind === kind && w.who === who).length;

/** Embedded AE create on `a`, logged as `kind`; CSB's 4 setFlag writes follow when originalUuid is missing. */
function aeCreator(a, kind) {
  return async (_t, list) => {
    W.push({ kind, who: a.name });
    const made = [];
    for (const d of list) {
      const ae = structuredClone(d);
      ae.id = d._id ?? rid();
      ae.update = async (u) => { W.push({ kind: "ae.update", who: a.name }); applyUpdate(ae, u); };
      ae.delete = async () => { W.push({ kind: "ae.delete", who: a.name }); a.effects.splice(a.effects.indexOf(ae), 1); };
      a.effects.push(ae);
      made.push(ae);
      if (!ae.flags?.[CSB]?.originalUuid) for (let i = 0; i < 4; i++) W.push({ kind: "csb.setFlag", who: a.name });
    }
    return made;
  };
}

function makePlayer(name, max, hp) {
  const a = { name, id: `A${name}`, uuid: `Actor.A${name}`, flags: {}, effects: [], _base: max, _hp: hp, img: `${name}.webp`, prototypeToken: { texture: { src: `${name}.webp`, scaleX: 1, scaleY: 1 } } };
  a.update = async (u) => {
    W.push({ kind: "actor.update", who: name });
    for (const [k, v] of Object.entries(u)) if (k === "system.props.current_hp") a._hp = v; else if (k.includes(".")) setPath(a, k, v);
  };
  a.createEmbeddedDocuments = aeCreator(a, "ae.create");
  a.system = { props: {
    get current_hp() { return a._hp; },
    get max_hp() { const t = a.effects.find((e) => e.flags?.[NS]?.soulTorn); return a._base - (Number(t?.flags?.[NS]?.soulStolen) || 0); },
    npc_rank: "", sprite_battle: `${name}-battle.webp`, default_facing_direction: "left",
  } };
  a.toObject = () => ({ system: { props: { defense: 12, magic_defense: 9 } }, effects: [] });
  a.items = { contents: [] };
  return a;
}

const template = {
  name: "Soul Fragment", id: "Tpl", uuid: "Actor.Tpl", img: "frag.webp",
  flags: { [NS]: { conflictObject: "soul-fragment" } },
  system: { props: { dex_base: 6, ins_base: 6, max_hp: 10, current_hp: 10, def_mod: "+0", mdef_mod: "+0" } },
  prototypeToken: { width: 1, height: 1 },
};
game.actors = [template];

/** A synthetic (unlinked) token actor: the template under the token's delta. */
function makeFragActor(td, delta = {}) {
  const a = {
    name: delta.name ?? template.name, id: template.id, img: delta.img ?? template.img,
    flags: structuredClone({ ...template.flags, [NS]: { ...template.flags[NS], ...(delta.flags?.[NS] ?? {}) } }),
    effects: [],
    system: { props: { ...structuredClone(template.system.props), ...structuredClone(delta.system?.props ?? {}) } },
  };
  a.uuid = `${td.uuid}.Actor.${a.id}`;
  for (const e of delta.effects ?? []) {
    const ae = structuredClone(e);
    ae.id = e._id ?? rid();
    ae.update = async (u) => { W.push({ kind: "frag.ae.update", who: a.name }); applyUpdate(ae, u); };
    a.effects.push(ae);
  }
  // An unlinked actor's update is a Token update (its delta).
  a.update = async (u) => { W.push({ kind: "frag.update", who: a.name }); for (const [k, v] of Object.entries(u)) { if (k.startsWith("system.props.")) a.system.props[k.slice(13)] = v; else if (k.includes(".")) setPath(a, k, v); else a[k] = v; } };
  a.createEmbeddedDocuments = aeCreator(a, "frag.ae.create");
  return a;
}

function makeWorld({ drop = () => false, stripDelta = false } = {}) {
  W = [];
  const scene = { id: "sc", uuid: "Scene.sc", grid: { size: 100 }, tokens: { contents: [], get(id) { return this.contents.find((t) => t.id === id) ?? null; } } };
  const dCombat = {
    round: 4, combatants: [],
    addCombatant(o) { const c = { ...o }; this.combatants.push(c); return c; },
  };
  scene.deleteEmbeddedDocuments = async (_t, ids) => {
    W.push({ kind: "token.delete" });
    scene.tokens.contents = scene.tokens.contents.filter((t) => !ids.includes(t.id));
    dCombat.combatants = dCombat.combatants.filter((c) => !ids.includes(c.tokenDoc?.id));
  };
  const logs = [];
  const ctx = { dCombat, scene, director: null, log: (m) => logs.push(m), warn: (m) => logs.push(`WARN ${m}`) };
  const spawnCalls = [];
  const makeToken = (data) => {
    const td = { id: data._id ?? rid(), name: data.name ?? template.name, alpha: data.alpha ?? 1, flags: structuredClone(data.flags ?? {}), texture: structuredClone(data.texture ?? {}), parent: scene, x: 0, y: 0 };
    td.uuid = `Scene.sc.Token.${td.id}`;
    td.actor = makeFragActor(td, stripDelta ? {} : (data.delta ?? {}));
    td.update = async (u) => { W.push({ kind: "token.update", who: td.name }); applyUpdate(td, u); };
    scene.tokens.contents.push(td);
    return td;
  };
  // director-init's spawnLiveDirectorTokens, faked: batch = ONE Token create; otherwise one per token.
  const io = {
    stageOf: () => ({ x: 0, y: 0, w: 2000, h: 1000 }),
    async spawnTokens({ actorUuids, perToken = null, batch = false, tokenData = null, exactCenter = null }) {
      spawnCalls.push({ n: actorUuids.length, batch, perToken: !!perToken });
      const datas = actorUuids.map((_u, k) => ({ ...(tokenData ?? {}), ...(perToken?.[k]?.tokenData ?? {}), _center: perToken?.[k]?.exactCenter ?? exactCenter }));
      const keep = datas.filter((d, k) => !drop(d, k));
      if (batch) { if (keep.length) W.push({ kind: "token.create", n: keep.length }); }
      else for (let i = 0; i < keep.length; i++) W.push({ kind: "token.create", n: 1 });
      return keep.map(makeToken);
    },
  };
  if (typeof S.setFragmentSpawnIo === "function") S.setFragmentSpawnIo(io); else globalThis.__soulSpawnIo = io;
  const addPlayer = (name, max, hp) => {
    const actor = makePlayer(name, max, hp);
    const tokenDoc = { id: `T${name}`, uuid: `Scene.sc.Token.T${name}`, actor, flags: { [NS]: {} }, parent: scene, texture: { src: `${name}.webp`, scaleX: 1, scaleY: 1 } };
    scene.tokens.contents.push(tokenDoc);
    const c = { side: "party", actorDoc: actor, tokenDoc };
    dCombat.combatants.push(c);
    return c;
  };
  return { ctx, dCombat, scene, logs, spawnCalls, addPlayer, makeToken };
}

const ev = getConflictEvent("soul-tithe");
const frags = (w) => w.dCombat.combatants.filter((c) => c.side === "enemy");
const markOf = (c) => c.actorDoc.effects.find((e) => e.flags?.[NS]?.soulFragmentMark);
const tornOf = (p) => p.actorDoc.effects.find((e) => e.flags?.[NS]?.soulTorn);
const ownerOf = (w, p) => frags(w).find((c) => c.tokenDoc.flags?.[NS]?.soulFragmentOwner === p.actorDoc.uuid);
const csbOk = (e) => !!e?.flags?.[CSB]?.originalUuid && e.flags[CSB].originalId === e.id && e.flags[CSB].isFromTemplate === false;
const writes = () => W.filter((w) => w.kind !== "token.delete").length;

setSpawnBlockResolver(() => false);
setServantPredicate(() => false);
setSheetPredicatesForTest({ isBuffOrDebuff: () => false, isTransient: () => false });
globalThis.CONFIG = { Actor: { documentClass: class { constructor(d) { this.system = d.system; } } } };

// ── 1. Four heroes, no fragment yet: the round-end lock ─────────────────────
{
  const w = makeWorld();
  const heroes = ["Hina", "Keren", "Blanche", "Zarg"].map((n) => w.addPlayer(n, 300, 100));
  await ev.onRoundEnd(w.ctx);
  const total = writes();
  console.log(`  4-hero lock pass: ${total} writes`, JSON.stringify(Object.fromEntries([...new Set(W.map((x) => x.kind))].map((k) => [k, count(k)]))));
  eq("4 heroes: one spawn call", w.spawnCalls.length, 1);
  eq("4 heroes: the call is a batch of 4", w.spawnCalls[0] && [w.spawnCalls[0].n, w.spawnCalls[0].batch], [4, true]);
  eq("4 heroes: ONE Token create for all four fragments", count("token.create"), 1);
  eq("4 heroes: no follow-up token update", count("token.update"), 0);
  eq("4 heroes: no fragment actor write (born whole; the tear's HP write is a no-op)", count("frag.update"), 0);
  eq("4 heroes: no separate mark AE create", count("frag.ae.create"), 0);
  eq("4 heroes: no CSB setFlag write (origins pre-stamped)", count("csb.setFlag"), 0);
  eq("4 heroes: one Soul-Torn create per hero", heroes.map((h) => countFor("ae.create", h.actorDoc.name)), [1, 1, 1, 1]);
  eq("4 heroes: ONE owner write per hero (the touch)", heroes.map((h) => countFor("actor.update", h.actorDoc.name)), [1, 1, 1, 1]);
  ok(`4 heroes: at most 9 writes in the pass (was 60 one at a time), got ${total}`, total <= 9);
  // Every fragment stands before anyone loses Max HP
  const firstCreate = W.findIndex((x) => x.kind === "token.create");
  const firstTorn = W.findIndex((x) => x.kind === "ae.create");
  ok("4 heroes: the fragments are created before the first Soul-Torn", firstCreate >= 0 && firstCreate < firstTorn);
  for (const h of heroes) {
    const n = h.actorDoc.name;
    const f = ownerOf(w, h);
    ok(`${n}: has a fragment on the roster`, !!f);
    if (!f) continue;
    eq(`${n}: Max 100 / HP 100 after the lock`, [h.actorDoc.system.props.max_hp, h.actorDoc.system.props.current_hp], [100, 100]);
    eq(`${n}: fragment Max/HP = the loss`, [f.actorDoc.system.props.max_hp, f.actorDoc.system.props.current_hp], [200, 200]);
    eq(`${n}: fragment name (token + actor)`, [f.tokenDoc.name, f.actorDoc.name], [`${n}'s Soul Fragment`, `${n}'s Soul Fragment`]);
    eq(`${n}: token flags (owner, pin, spawned, kept name)`, [f.tokenDoc.flags[NS].soulFragment, f.tokenDoc.flags[NS].turnsPerRound, f.tokenDoc.flags[NS].conflictSpawned, f.tokenDoc.flags[NS].keepName], [true, 0, true, `${n}'s Soul Fragment`]);
    eq(`${n}: owner look (alpha, tint, art, faces the party)`, [f.tokenDoc.alpha, f.tokenDoc.texture.tint, f.tokenDoc.texture.src, f.tokenDoc.texture.scaleX < 0], [0.9, "#a6ff9c", `${n}.webp`, true]);
    eq(`${n}: actor img / sprites / defeat style`, [f.actorDoc.img, f.actorDoc.system.props.sprite_battle, f.actorDoc.system.props.sprite_standard, f.actorDoc.flags[NS].defeatStyle != null], [`${n}.webp`, `${n}-battle.webp`, `${n}-battle.webp`, true]);
    eq(`${n}: DEF/MDEF mods from the status-free owner sheet`, [f.actorDoc.system.props.def_mod, f.actorDoc.system.props.mdef_mod], ["+6", "+3"]);
    const m = markOf(f);
    eq(`${n}: mark AE (spawn round, not called, not returned)`, m && [m.flags[NS].soulSpawnRound, m.flags[NS].soulCalledRound, m.flags[NS].soulReturned], [4, 0, false]);
    ok(`${n}: mark AE carries CSB's origin flags for its token actor`, csbOk(m) && m.flags[CSB].originalUuid === `Scene.sc.Token.${f.tokenDoc.id}.Actor.Tpl.ActiveEffect.${m.id}`);
    ok(`${n}: Soul-Torn carries CSB's origin flags`, csbOk(tornOf(h)) && tornOf(h).flags[CSB].originalUuid === `${h.actorDoc.uuid}.ActiveEffect.${tornOf(h).id}`);
    eq(`${n}: combatant pinned to 0 turns`, [f.turnsPerRound, f.turnsRemaining, f.side], [0, 0, "enemy"]);
  }
  // (Node has no show, banner or save: those warn; the spawn must not.)
  const spawnWarns = w.logs.filter((l) => /^WARN .*(fragment|DEF\/MDEF|mark|HP did not|spawn)/i.test(String(l)));
  ok("4 heroes: no spawn warning (the safety net stayed silent)", spawnWarns.length === 0, JSON.stringify(spawnWarns));
}

// ── 2. One spawn fails: that hero loses nothing, the others are locked ──────
{
  const w = makeWorld({ drop: (d) => /Keren/.test(d.name ?? "") });
  const heroes = ["Hina", "Keren", "Blanche"].map((n) => w.addPlayer(n, 300, 100));
  await ev.onRoundEnd(w.ctx);
  const [hina, keren, blanche] = heroes;
  eq("failed spawn: Keren keeps Max 300, no Soul-Torn", [keren.actorDoc.system.props.max_hp, !!tornOf(keren)], [300, false]);
  eq("failed spawn: the others are locked", [hina.actorDoc.system.props.max_hp, blanche.actorDoc.system.props.max_hp], [100, 100]);
  eq("failed spawn: two fragments stand", frags(w).length, 2);
  ok("failed spawn: warned for Keren", w.logs.some((l) => /WARN .*Keren/.test(l)));
}

// ── 3. A Nox Servant's tear: the clamp rides the touch (one owner write) ────
{
  const w = makeWorld();
  setServantPredicate((a) => a?.name === "Hina");
  const hina = w.addPlayer("Hina", 300, 100);
  await ev.onRoundEnd(w.ctx);
  setServantPredicate(() => false);
  eq("servant: Max 1 / HP 1", [hina.actorDoc.system.props.max_hp, hina.actorDoc.system.props.current_hp], [1, 1]);
  eq("servant: ONE owner write (clamp + touch)", countFor("actor.update", "Hina"), 1);
  const f = ownerOf(w, hina);
  eq("servant: permanent fragment holding 299", f && [markOf(f)?.flags?.[NS]?.soulPermanent, f.actorDoc.system.props.max_hp], [true, 299]);
}

// ── 4. A standing fragment grows: Soul-Torn update + one touch + the fragment's HP ──
{
  const w = makeWorld();
  const keren = w.addPlayer("Keren", 300, 100);
  await ev.onRoundEnd(w.ctx);                       // round 4: tear 200 into a new fragment
  keren.actorDoc._hp = 60;                           // hurt: the next lock takes Max 100 -> 60
  markOf(ownerOf(w, keren)).flags[NS].soulCalledRound = 5;   // already Called this round: only the lock moves it
  W = [];
  w.dCombat.round = 5;
  await ev.onRoundEnd(w.ctx);
  const f = ownerOf(w, keren);
  eq("grow: Max 60, fragment Max 240", [keren.actorDoc.system.props.max_hp, f?.actorDoc.system.props.max_hp], [60, 240]);
  eq("grow: no spawn, no create", [count("token.create"), count("ae.create")], [0, 0]);
  eq("grow: Soul-Torn update 1, owner write 1, fragment write 1", [count("ae.update"), countFor("actor.update", "Keren"), count("frag.update")], [1, 1, 1]);
}

// ── 5. Blocked (crystal round): no spawn call, no write at all ──────────────
{
  const w = makeWorld();
  setSpawnBlockResolver(() => true);
  w.addPlayer("Hina", 300, 100); w.addPlayer("Keren", 300, 100);
  await ev.onRoundEnd(w.ctx);
  setSpawnBlockResolver(() => false);
  eq("blocked: no spawn call, no write", [w.spawnCalls.length, writes()], [0, 0]);
  eq("blocked: refused once per hero", w.logs.filter((l) => /none are created during crystal rounds/.test(l)).length, 2);
}

// ── 6. titheWound (one hero, mid-round) goes through the same one-create spawn ──
{
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 300);
  await ev.actions.titheWound(w.ctx, { tokens: [{ actor: hina.actorDoc }], amount: 40 });
  eq("titheWound: one Token create, nothing written after it on the fragment", [count("token.create"), count("token.update"), count("frag.update"), count("frag.ae.create"), count("csb.setFlag")], [1, 0, 0, 0, 0]);
  eq("titheWound: Max 260, fragment 40/40", [hina.actorDoc.system.props.max_hp, ownerOf(w, hina)?.actorDoc.system.props.max_hp, ownerOf(w, hina)?.actorDoc.system.props.current_hp], [260, 40, 40]);
}

// ── 7. Safety net: a delta that did not land (Foundry dropped it) is written apart, with a warning ──
{
  const w = makeWorld({ stripDelta: true });
  const hina = w.addPlayer("Hina", 300, 100);
  await ev.onRoundEnd(w.ctx);
  const f = ownerOf(w, hina);
  ok("safety net: the fragment still gets its mark and its HP", !!f && !!markOf(f) && f.actorDoc.system.props.max_hp === 200 && f.actorDoc.system.props.current_hp === 200);
  eq("safety net: one mark create + one HP write, no CSB setFlag", [count("frag.ae.create"), count("frag.update"), count("csb.setFlag")], [1, 1, 0]);
  ok("safety net: both warned", w.logs.filter((l) => /written apart/.test(l)).length === 2);
  eq("safety net: Hina locked", hina.actorDoc.system.props.max_hp, 100);
}

if (typeof S.setFragmentSpawnIo === "function") S.setFragmentSpawnIo(null);
setSpawnBlockResolver(null); setServantPredicate(null); setSheetPredicatesForTest(null);
console.log(`soul-tithe-batch: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
