// Bare-Node test: Soul Tithe never clones a hero's sheet inside the spawn (2026-12-19 lag fix).
//   node scripts/conflict-event/events/soul-tithe-sheet-settle.test.mjs
// A hero whose memo signature moved and who carries a status used to take a full CSB Actor clone
// per hero in the spawn (55-100+ ms each). Now the spawn uses the last known value, keeps the exact
// inputs (a snapshot), and clones them after the show; one corrective write if the value differs.
// Negative control: SOUL_TITHE_MODULE=<a copy with `onStale: null` in spawnFragments> fails the
// "no clone before the Token create" checks (see tools/handoffs/soul-tithe-settle-fix.md).
globalThis.game = { user: { isGM: true }, actors: [], system: { id: "custom-system-builder" }, time: { serverTime: 1000 } };
globalThis.canvas = {};

const MOD = process.env.SOUL_TITHE_MODULE ?? "./soul-tithe.js";
const S = await import(MOD);
const { getConflictEvent } = await import("../conflict-event-registry.js");

let pass = 0, fail = 0;
function ok(name, cond, info = "") { if (cond) pass++; else { fail++; console.error(`FAIL ${name}${info ? "  " + info : ""}`); } }
const eq = (name, a, b) => ok(`${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));

const NS = "fabula-ultima-companion";
let nid = 0;
const rid = () => `id${String(++nid).padStart(14, "0")}`;
function setPath(obj, path, v) { const ks = path.split("."); let o = obj; for (const k of ks.slice(0, -1)) o = (o[k] ??= {}); o[ks[ks.length - 1]] = v; }
function applyUpdate(doc, u) { for (const [k, v] of Object.entries(u)) { if (k.includes(".")) setPath(doc, k, v); else doc[k] = v; } }

// ── The fake CSB actor: DEF = dex + 4 + 3 (Gate effect present) + 2 (Crisis: HP <= half Max). ──
// The clone counter is the whole point; `failClone` makes the clone throw.
let clones = 0, failClone = false;
class FakeActor {
  constructor(d) {
    if (failClone) throw new Error("clone failed");
    clones++;
    const p = d.system.props;
    const gate = (d.effects ?? []).some((e) => e.gate === true);
    const crisis = Number(p.current_hp) <= Number(p.max_hp) / 2;
    this.system = { props: { defense: Number(p.dex_base) + 4 + (gate ? 3 : 0) + (crisis ? 2 : 0), magic_defense: 9 } };
  }
}
globalThis.CONFIG = { Actor: { documentClass: FakeActor } };
const preds = { isBuffOrDebuff: () => false, isTransient: (e) => e?.transient === true };
S.setSheetPredicatesForTest(preds);

let W = [];
const count = (kind) => W.filter((w) => w.kind === kind).length;
const marks = () => performance.getEntriesByName.bind(performance);
const measures = (n) => performance.getEntriesByName(n).length;

function makePlayer(name, max, hp) {
  const a = { name, id: `A${name}`, uuid: `Actor.A${name}`, documentName: "Actor", flags: {}, effects: [], _base: max, _hp: hp, dex: 8, img: `${name}.webp`,
    prototypeToken: { texture: { src: `${name}.webp`, scaleX: 1, scaleY: 1 } } };
  a.update = async (u) => { W.push({ kind: "actor.update", who: name }); for (const [k, v] of Object.entries(u)) if (k === "system.props.current_hp") a._hp = v; else if (k.includes(".")) setPath(a, k, v); };
  a.createEmbeddedDocuments = async (_t, list) => {
    W.push({ kind: "ae.create", who: name });
    return list.map((d) => {
      const ae = structuredClone(d); ae.id = d._id ?? rid();
      ae.update = async (u) => { W.push({ kind: "ae.update", who: name }); applyUpdate(ae, u); };
      a.effects.push(ae); return ae;
    });
  };
  a.system = { props: {
    get current_hp() { return a._hp; },
    get max_hp() { const t = a.effects.find((e) => e.flags?.[NS]?.soulTorn); return a._base - (Number(t?.flags?.[NS]?.soulStolen) || 0); },
    get dex_base() { return a.dex; },
    defense: 0, magic_defense: 9, npc_rank: "", sprite_battle: `${name}-battle.webp`, default_facing_direction: "left",
  } };
  a.toObject = () => ({ system: { props: { dex_base: a.dex, current_hp: a._hp, max_hp: a.system.props.max_hp } },
    effects: a.effects.map((e) => ({ _id: e.id, name: e.name, gate: e.gate, transient: e.transient })) });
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

function makeFragActor(td, delta = {}) {
  const a = { name: delta.name ?? template.name, id: template.id, img: template.img,
    flags: structuredClone({ ...template.flags, [NS]: { ...template.flags[NS], ...(delta.flags?.[NS] ?? {}) } }), effects: [],
    system: { props: { ...structuredClone(template.system.props), ...structuredClone(delta.system?.props ?? {}) } } };
  a.uuid = `${td.uuid}.Actor.${a.id}`;
  for (const e of delta.effects ?? []) { const ae = structuredClone(e); ae.id = e._id ?? rid(); ae.update = async (u) => applyUpdate(ae, u); a.effects.push(ae); }
  a.update = async (u) => { W.push({ kind: "frag.update", who: a.name, u, atClones: clones }); for (const [k, v] of Object.entries(u)) if (k.startsWith("system.props.")) a.system.props[k.slice(13)] = v; else a[k] = v; };
  a.createEmbeddedDocuments = async () => [];
  return a;
}

let events = [];   // ordered timeline: { e, clones }
const mark = (e) => events.push({ e, clones });

/** `audience`: a show whose `done` is awaited by the lock; `onTear` runs inside the show (after the spawn). */
function makeWorld({ audience = true, onTear = null } = {}) {
  W = []; events = [];
  const scene = { id: "sc", uuid: "Scene.sc", grid: { size: 100 }, tokens: { contents: [], get(id) { return this.contents.find((t) => t.id === id) ?? null; } } };
  const dCombat = { round: 4, combatants: [], addCombatant(o) { const c = { ...o }; this.combatants.push(c); return c; } };
  const logs = [];
  const ctx = { dCombat, scene, director: null, log: (m) => logs.push(m), warn: (m) => logs.push(`WARN ${m}`) };
  const io = {
    stageOf: () => ({ x: 0, y: 0, w: 2000, h: 1000 }),
    async spawnTokens({ actorUuids, perToken }) {
      mark("token.create");
      return actorUuids.map((_u, k) => {
        const data = perToken?.[k]?.tokenData ?? {};
        const td = { id: data._id ?? rid(), name: data.name, alpha: 1, flags: structuredClone(data.flags ?? {}), texture: {}, parent: scene };
        td.uuid = `Scene.sc.Token.${td.id}`; td.actor = makeFragActor(td, data.delta ?? {});
        scene.tokens.contents.push(td); return td;
      });
    },
  };
  S.setFragmentSpawnIo(io);
  let tears = 0;
  S.setTitheShowIo({
    watched: async () => audience,
    present: async () => ({
      T: { TITHE: { TEAR: 1 } },
      at: async () => { if (tears++ === 0) { mark("tear"); onTear?.(w); } },
      get done() { mark("show.done"); return new Promise((r) => setTimeout(r, 5)); },
    }),
  });
  const addPlayer = (name, max, hp, { status = true } = {}) => {
    const actor = makePlayer(name, max, hp);
    actor.effects.push({ id: `gate${name}`, name: "Gate", gate: true, flags: {} });
    const tokenDoc = { id: `T${name}`, uuid: `Scene.sc.Token.T${name}`, actor, flags: { [NS]: {} }, parent: scene, texture: { src: `${name}.webp`, scaleX: 1, scaleY: 1 } };
    scene.tokens.contents.push(tokenDoc);
    const c = { side: "party", actorDoc: actor, tokenDoc };
    dCombat.combatants.push(c);
    return c;
  };
  const w = { ctx, dCombat, scene, logs, addPlayer };
  return w;
}
const frags = (w) => w.dCombat.combatants.filter((c) => c.side === "enemy");
const fragOf = (w, p) => frags(w).find((c) => c.tokenDoc.flags?.[NS]?.soulFragmentOwner === p.actorDoc.uuid);
/** What the old synchronous spawn computed: the clone of the owner as it stands. */
const exactDef = (a) => { const p = a.system.props; return Number(a.dex) + 4 + (a.effects.some((e) => e.gate) ? 3 : 0) + (Number(p.current_hp) <= Number(p.max_hp) / 2 ? 2 : 0); };
const modsFor = (def) => S.fragmentDefenseMods({ ownerDef: def, ownerMdef: 9, fragDex: 6, fragIns: 6 });

/**
 * Give each hero a known value under an OLD signature, then move the signature and add a status.
 * `value`: "changed" (the stale DEF is wrong) or "same" (the stale DEF equals the exact one).
 */
function stale(heroes, value) {
  for (const h of heroes) {
    const a = h.actorDoc;
    a.effects = a.effects.filter((e) => !e.transient);
    a.system.props.defense = value === "same" ? exactDef(a) : exactDef(a) - 5;   // known earlier, read live (fast path)
    a.system.props.magic_defense = 9;
    S.ownerStatusFreeSheet(a, { preds });                                       // memo under signature 1
    a.note = 1; a.system.props.note = "moved";                                  // the signature moves...
    a.effects.push({ id: `slow${a.name}`, name: "Slow", transient: true });     // ...and the hero carries a status
  }
  clones = 0;
}
const fresh = () => { S.clearOwnerSheetMemo(); clones = 0; failClone = false; performance.clearMeasures?.(); };
const ev = getConflictEvent("soul-tithe");
const upd = (w, name) => W.filter((x) => x.kind === "frag.update" && x.who === `${name}'s Soul Fragment`);
S.setSpawnBlockResolver(() => false);
S.setServantPredicate(() => false);

// ── 1. Round-end lock, stale signature + a status, value CHANGED ────────────
{
  fresh();
  const w = makeWorld();
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "changed");
  const want = Object.fromEntries(heroes.map((h) => [h.actorDoc.name, modsFor(exactDef(h.actorDoc))]));   // as the old code would have computed at spawn
  await ev.onRoundEnd(w.ctx);
  const create = events.find((x) => x.e === "token.create"), done = events.find((x) => x.e === "show.done");
  eq("changed: no clone before the Token create", create?.clones, 0);
  eq("changed: no clone before the show ended", done?.clones, 0);
  eq("changed: exactly one clone per hero after it", clones, 2);
  for (const h of heroes) {
    const n = h.actorDoc.name, f = fragOf(w, h);
    eq(`${n}: exactly one corrective update`, upd(w, n).length, 1);
    eq(`${n}: mods equal the old synchronous result`, [f.actorDoc.system.props.def_mod, f.actorDoc.system.props.mdef_mod], [want[n].def_mod, want[n].mdef_mod]);
    ok(`${n}: the update came after the show`, (upd(w, n)[0]?.atClones ?? 0) >= 1);
  }
  eq("changed: measures sheet-stale x2, sheet-settle x2, sheet-miss 0", [measures("soul-tithe:sheet-stale"), measures("soul-tithe:sheet-settle"), measures("soul-tithe:sheet-miss")], [2, 2, 0]);
  eq("changed: the fragments are on the roster and the lock ran", [frags(w).length, heroes.map((h) => h.actorDoc.system.props.max_hp)], [2, [100, 100]]);
}

// ── 2. Value UNCHANGED: no update at all ────────────────────────────────────
{
  fresh();
  const w = makeWorld();
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "same");
  await ev.onRoundEnd(w.ctx);
  eq("same: one clone per hero after the show, no fragment update", [clones, count("frag.update")], [2, 0]);
  eq("same: no clone before the show ended", events.find((x) => x.e === "show.done")?.clones, 0);
}

// ── 3. Snapshot semantics: the tear removes the Gate and Crisis flips; the result is the SPAWN-time value ──
{
  fresh();
  const w = makeWorld({ onTear: (world) => { for (const c of world.dCombat.combatants.filter((x) => x.side === "party")) { c.actorDoc.effects = c.actorDoc.effects.filter((e) => !e.gate); c.actorDoc.dex = 20; } } });
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "changed");
  const want = Object.fromEntries(heroes.map((h) => [h.actorDoc.name, modsFor(exactDef(h.actorDoc))]));
  const wantAfter = modsFor(20 + 4);   // what the LIVE owner would give after the tear (no Gate, no Crisis, dex 20)
  await ev.onRoundEnd(w.ctx);
  for (const h of heroes) {
    const f = fragOf(w, h), n = h.actorDoc.name;
    eq(`${n} snapshot: mods = spawn-time value, not the live owner's`, [f.actorDoc.system.props.def_mod, f.actorDoc.system.props.mdef_mod], [want[n].def_mod, want[n].mdef_mod]);
    ok(`${n} snapshot: neg control: the live owner would have given something else`, wantAfter.def_mod !== want[n].def_mod);
  }
}

// ── 4. titheWound (one hero, mid-round), with a show ────────────────────────
{
  fresh();
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 300);
  stale([hina], "changed");
  const want = modsFor(exactDef(hina.actorDoc));
  await ev.actions.titheWound(w.ctx, { tokens: [{ actor: hina.actorDoc }], amount: 40 });
  eq("titheWound: no clone before the Token create / the show end", [events.find((x) => x.e === "token.create")?.clones, events.find((x) => x.e === "show.done")?.clones], [0, 0]);
  const f = fragOf(w, hina);
  eq("titheWound: one clone after, one update, mods = old result", [clones, upd(w, "Hina").length, f?.actorDoc.system.props.def_mod, f?.actorDoc.system.props.mdef_mod], [1, 1, want.def_mod, want.mdef_mod]);
}
{ // titheWound + snapshot semantics
  fresh();
  const w = makeWorld({ onTear: (world) => { const a = world.dCombat.combatants[0].actorDoc; a.effects = a.effects.filter((e) => !e.gate); a.dex = 20; } });
  const hina = w.addPlayer("Hina", 300, 300);
  stale([hina], "changed");
  const want = modsFor(exactDef(hina.actorDoc));
  await ev.actions.titheWound(w.ctx, { tokens: [{ actor: hina.actorDoc }], amount: 40 });
  const f = fragOf(w, hina);
  eq("titheWound snapshot: mods = spawn-time value", [f?.actorDoc.system.props.def_mod, f?.actorDoc.system.props.mdef_mod], [want.def_mod, want.mdef_mod]);
}

// ── 5. No audience: no show; the settle still runs before the lock returns ──
{
  fresh();
  const w = makeWorld({ audience: false });
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "changed");
  const want = modsFor(exactDef(heroes[0].actorDoc));
  const p = ev.onRoundEnd(w.ctx);
  await p;
  eq("no audience: no clone at the Token create", events.find((x) => x.e === "token.create")?.clones, 0);
  eq("no audience: one clone and one update per hero by the time the lock returns", [clones, count("frag.update")], [2, 2]);
  eq("no audience: Hina's mods = old result", fragOf(w, heroes[0])?.actorDoc.system.props.def_mod, want.def_mod);
}
{ // titheWound, no audience
  fresh();
  const w = makeWorld({ audience: false });
  const hina = w.addPlayer("Hina", 300, 300);
  stale([hina], "changed");
  await ev.actions.titheWound(w.ctx, { tokens: [{ actor: hina.actorDoc }], amount: 40 });
  eq("titheWound, no audience: one clone and one update after the spawn", [clones, count("frag.update")], [1, 1]);
}

// ── 6. A fragment deleted before the settle: skipped, no clone for it ───────
{
  fresh();
  const w = makeWorld({ onTear: (world) => {
    const f = frags(world)[0]; world.scene.tokens.contents = world.scene.tokens.contents.filter((t) => t.id !== f.tokenDoc.id);
  } });
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "changed");
  await ev.onRoundEnd(w.ctx);
  eq("deleted fragment: one clone, one update (the other hero only)", [clones, count("frag.update")], [1, 1]);
  ok("deleted fragment: the round did not warn about it", !w.logs.some((l) => /^WARN .*DEF\/MDEF/.test(String(l))), JSON.stringify(w.logs.filter((l) => /WARN/.test(l))));
}

// ── 7. A settle that throws: warns, keeps the provisional value, the round completes ──
{
  fresh();
  const w = makeWorld({ onTear: () => { failClone = true; } });
  const heroes = ["Hina", "Keren"].map((n) => w.addPlayer(n, 300, 100));
  stale(heroes, "changed");
  const provisional = modsFor(exactDef(heroes[0].actorDoc) - 5);
  let threw = false;
  try { await ev.onRoundEnd(w.ctx); } catch { threw = true; }
  failClone = false;
  ok("settle throws: the round still completes", !threw);
  eq("settle throws: no update, the provisional mods stay", [count("frag.update"), fragOf(w, heroes[0])?.actorDoc.system.props.def_mod], [0, provisional.def_mod]);
  ok("settle throws: warned", w.logs.some((l) => /^WARN .*(unavailable|provisional)/.test(String(l))), JSON.stringify(w.logs.filter((l) => /WARN/.test(l))));
  eq("settle throws: both heroes still locked", heroes.map((h) => h.actorDoc.system.props.max_hp), [100, 100]);
}

// ── 8. Nothing ever known for a hero: the spawn still clones (sheet-miss), no provisional ──
{
  fresh();
  const w = makeWorld();
  const hina = w.addPlayer("Hina", 300, 100);
  hina.actorDoc.effects.push({ id: "slowH", name: "Slow", transient: true });
  await ev.onRoundEnd(w.ctx);
  eq("never known: cloned inside the spawn (sheet-miss 1, stale 0, settle 0)", [clones, measures("soul-tithe:sheet-miss"), measures("soul-tithe:sheet-stale"), measures("soul-tithe:sheet-settle")], [1, 1, 0, 0]);
  eq("never known: no corrective update", count("frag.update"), 0);
}

// ── 9. Conflict start seeds a hero carrying a status; a captured hero is not cloned ──
{
  fresh();
  const w = makeWorld();
  const carrier = w.addPlayer("Hina", 300, 300), free = w.addPlayer("Keren", 300, 300);
  carrier.actorDoc.effects.push({ id: "slowC", name: "Slow", transient: true });
  carrier.actorDoc.system.props.defense = 15; free.actorDoc.system.props.defense = 15;
  await ev.onConflictStart(w.ctx);
  await S.seedOwnerSheetsDone();
  eq("conflict start: the carrier was cloned once, the captured hero not", [clones, S.ownerSheetIsCurrent(carrier.actorDoc), S.ownerSheetIsCurrent(free.actorDoc)], [1, true, true]);
  eq("conflict start: measures seed 1", measures("soul-tithe:sheet-seed"), 1);
  // A second battle with nothing changed clones nothing; its spawn is exact (memo hit), not provisional.
  clones = 0;
  await S.seedOwnerSheets([carrier.actorDoc, free.actorDoc]);
  eq("a second seeding with nothing changed clones nothing", clones, 0);
  carrier.actorDoc._hp = 200;
  await ev.onRoundEnd(w.ctx);
  eq("the seeded carrier's spawn: no miss, no stale, no settle", [measures("soul-tithe:sheet-miss"), measures("soul-tithe:sheet-stale"), measures("soul-tithe:sheet-settle")], [0, 0, 0]);
  // The dungeon case: new gear while carrying a status -> the kept value is out of date -> cloned again.
  carrier.actorDoc.dex = 14; clones = 0;
  const run = S.seedOwnerSheets([carrier.actorDoc, free.actorDoc]);
  eq("seeding never clones on the caller's own path", clones, 0);
  await run;
  eq("out-of-date value at conflict start: that hero is cloned once", [clones, S.ownerSheetIsCurrent(carrier.actorDoc)], [1, true]);
}

// ── 10. The lock body throws after the spawn: the fragments are settled all the same ──
for (const how of ["onRoundEnd", "titheWound"]) {
  fresh();
  const w = makeWorld({ onTear: () => { throw new Error("show broke"); } });
  const hina = w.addPlayer("Hina", 300, how === "onRoundEnd" ? 100 : 300);
  stale([hina], "changed");
  const want = modsFor(exactDef(hina.actorDoc));
  let threw = false;
  try { await (how === "onRoundEnd" ? ev.onRoundEnd(w.ctx) : ev.actions.titheWound(w.ctx, { tokens: [{ actor: hina.actorDoc }], amount: 40 })); } catch { threw = true; }
  ok(`${how} throws mid-show: the error still reaches the caller, as before`, threw);
  eq(`${how} throws mid-show: exact mods, one corrective update`, [count("frag.update"), fragOf(w, hina)?.actorDoc.system.props.def_mod], [1, want.def_mod]);
}

S.setFragmentSpawnIo(null); S.setTitheShowIo(null); S.setSpawnBlockResolver(null); S.setServantPredicate(null); S.setSheetPredicatesForTest(null);
console.log(`soul-tithe-sheet-settle: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
