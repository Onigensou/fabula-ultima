// Tests for the CS001 port, party features: Pick Party Members, Run Check /
// Deal Damage targets named by a variable ({var:Dodge 1}) with the DL shown,
// and Scene Sound pause / resume. The real event files run against stand-ins
// for Foundry. No game required.
// What this cannot check: real audio (the fades are recorded, not heard), the
// Check Requester's panels on a player's screen, sockets between two clients,
// and Foundry replaying a scene's playlist on activation — those are sandbox checks.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const load = (path) => vm.runInThisContext(readFileSync(resolve(HERE, path), "utf8"), { filename: path });

const print = console.log.bind(console);
let fail = 0;
let pass = 0;
const check = (name, ok, detail = "") => {
  print(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (ok) pass++; else fail++;
};
const realLog = console.log, realWarn = console.warn;
const quiet = async (fn) => { console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = realLog; console.warn = realWarn; } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Stand-ins for Foundry
// ---------------------------------------------------------------------------
globalThis.window = globalThis;
console.debug = () => {};
console.groupCollapsed = () => {};
console.groupEnd = () => {};

const hooks = {};
globalThis.Hooks = {
  on: (name, fn) => { (hooks[name] ??= []).push(fn); return fn; },
  once: (name, fn) => { (hooks[name] ??= []).push(fn); return fn; },
  off: (name, fn) => { hooks[name] = (hooks[name] ?? []).filter(f => f !== fn); },
  callAll: (name, ...args) => { for (const fn of hooks[name] ?? []) fn(...args); }
};

let idCounter = 0;
globalThis.foundry = {
  utils: {
    randomID: () => `id${++idCounter}`,
    deepClone: (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))),
    mergeObject: (a, b) => ({ ...a, ...b })
  }
};

// Writes "system.props.a.b" paths into the object, as Document#update would.
function applyUpdate(doc, changes) {
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    let at = doc;
    for (const k of keys.slice(0, -1)) at = (at[k] ??= {});
    at[keys.at(-1)] = value;
  }
}

const member = (id, name) => ({ id, name, uuid: `Actor.${id}`, testUserPermission: () => false });
let members = [];
const party = { id: "party1", name: "Party", system: { props: {} }, flags: {}, async update(c) { applyUpdate(this, c); } };
// A world actor outside the party that shares a member's name (an old copy).
const outsider = member("x1", "Keren");
function setParty(list) {
  members = list;
  party.system.props = { global_switch_table: {}, global_variable_table: {} };
  list.forEach((m, i) => { party.system.props[`member_id_${i + 1}`] = m.id; party.system.props[`member_name_${i + 1}`] = m.name; });
}
const FOUR = [member("m1", "Hina"), member("m2", "Keren"), member("m3", "Blanche"), member("m4", "Zarg")];
setParty(FOUR);
const worldActors = () => [party, outsider, ...FOUR];
globalThis.fromUuid = async (uuid) => worldActors().find(a => `Actor.${a.id}` === uuid) ?? null;

const users = new Map([["gm1", { id: "gm1", isGM: true }], ["p1", { id: "p1", isGM: false }]]);
const socketSent = [];

// Playlists: a fake Sound records its fades and fires "play" like Foundry's.
function makeSound() {
  const listeners = new Set();
  return {
    playing: false, fades: [],
    fade(volume, opts = {}) { this.fades.push({ volume, ...opts }); return Promise.resolve(); },
    addEventListener(type, fn) { if (type === "play") listeners.add(fn); },
    removeEventListener(type, fn) { listeners.delete(fn); },
    get listening() { return listeners.size; },
    start() { this.playing = true; for (const fn of [...listeners]) fn(); },
    stop() { this.playing = false; }
  };
}
function makePlaylist(id, names) {
  const pl = { id, sounds: null, played: [], stopped: [], allCount: 0 };
  const list = names.map((n, i) => ({ id: `${id}s${i}`, name: n, parent: pl, playing: false, volume: 0.4, sound: makeSound() }));
  pl.sounds = { get: (sid) => list.find(s => s.id === sid) ?? null, [Symbol.iterator]: () => list[Symbol.iterator]() };
  pl.playSound = async (ps) => { pl.played.push(ps.id); ps.playing = true; ps.sound.start(); };
  pl.stopSound = async (ps) => { pl.stopped.push(ps.id); ps.playing = false; ps.sound.stop(); };
  pl.playAll = async () => { pl.allCount += 1; await pl.playSound(list[0]); };
  return pl;
}
const playlists = new Map();
globalThis.game = {
  user: users.get("gm1"),
  users,
  paused: false,
  actors: {
    get: (id) => worldActors().find(a => a.id === id) ?? null,
    find: (fn) => worldActors().find(fn),
    [Symbol.iterator]: () => worldActors()[Symbol.iterator]()
  },
  playlists: { get: (id) => playlists.get(id) ?? null, [Symbol.iterator]: () => playlists.values() },
  socket: { emit: (ch, msg) => socketSent.push(msg), on: () => {} },
  settings: { register: () => {}, get: () => false }
};
const scene1 = { id: "scene1", playlist: null, playlistSound: null, tiles: { get: () => null }, tokens: { get: () => null } };
const scene2 = { id: "scene2", playlist: null, playlistSound: null, tiles: { get: () => null }, tokens: { get: () => null } };
globalThis.canvas = { ready: true, scene: scene1, tokens: { get: () => null, placeables: [] } };

const damaged = [];
globalThis.FUCompanion = {
  api: {
    getCurrentGameDb: async () => ({ db: party }),
    MovementControl: { getCurrentControllerUser: async () => ({ userId: "p1" }) },
    applyDamage: { applyToActor: async (o) => {
      damaged.push({ name: o.targetActor.name, amount: o.baseDamage });
      return { hp: { from: 30, to: Math.max(0, 30 - o.baseDamage) }, finalValue: o.baseDamage, affinity: "" };
    } },
    heldStatus: { applyNow: async ({ actors }) => ({ applied: actors }), statusNames: () => [] }
  }
};

// The Check Requester: records who was asked and with what options.
const asked = [];
let nextResults = [];
globalThis.ONI = {
  CheckRequester: { request: async (actors, opts) => {
    asked.push({ names: actors.map(a => a.name), uuids: actors.map(a => a.uuid), opts });
    return actors.map((a, i) => ({ actorUuid: a.uuid, actorName: a.name, total: 8, ...(nextResults[i] ?? { pass: true }) }));
  } }
};

load("event-logic.js");
load("event-constants.js");
// Show Text needs the dialogue system; nothing here shows text.
globalThis.oni.EventSystem.ShowText = { Execute: { installed: true, execute: async () => ({ ok: true }) } };
console.log = () => {};   // the registry's install notes
load("../shared/check-tags.js");
for (const file of [
  "event-client.js", "event-gameState.js", "event-eventRegistry.js", "event-flow.js",
  "event-rows-flow.js", "event-rows-check.js", "event-rows-party-pick.js", "event-rows-party-effects.js"
]) load(file);
console.log = realLog;

const ES = globalThis.oni.EventSystem;
const { EventRegistry, Flow, Logic, GameState } = ES;
const Pick = ES.RowsPartyPick;
Hooks.callAll("ready");
await GameState.refresh();

let seq = 0;
async function runEvent(rawRows, { end = true, sourceId = `t${++seq}` } = {}) {
  const rows = EventRegistry.normalizeRows(rawRows);
  Flow.begin(sourceId, "scene1", { flags: {} });
  const results = [];
  const runList = (list) => Logic.runRows(list, {
    aborted: () => Flow.isAborted(sourceId),
    isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,
    execute: async (row) => { const r = await EventRegistry.executeRow(row, { sceneId: "scene1", tileId: sourceId, requesterId: "gm1", runRows: runList }); results.push(r); return r; }
  });
  const out = await runList(rows);
  const finish = () => { Flow.end(sourceId); Hooks.callAll("oniEventExecuteDone", { sceneId: "scene1", sourceId }); };
  if (end) finish();
  return { out, results, sourceId, finish };
}
const v = (name) => GameState.getVariableText(name);

// A seeded random source (mulberry32): the same seed, the same picks.
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------
check("registry: Pick Party Members and Scene Sound are registered",
  EventRegistry.peek("pickMembers")?.label === "Pick Party Members" && EventRegistry.peek("sceneSound")?.label === "Scene Sound");

// The mockup's rows (opening-rows.js), as written there.
const MOCK_PICK = { type: "pickMembers", count: 2, store: ["Dodge 1", "Dodge 2"], rest: ["Board 1", "Board 2"], $status: "option" };
const MOCK_SOUND = { type: "sceneSound", action: "pause", seconds: 1.5, wait: false, $status: "option" };
const mockCheck = (k) => ({ type: "runCheck", label: "Dodge the tentacle!", attrA: "DEX", attrB: "INS", dl: 10, hiddenDl: false,
  targets: [{ kind: "name", slot: 1, name: `{var:Dodge ${k}}` }], combine: "all", useSpecial: false, storeVar: "", action: "", examine: false,
  critRows: [], fumbleRows: [], successRows: [], failureRows: [] });
{
  const [p, s, c] = EventRegistry.normalizeRows([MOCK_PICK, MOCK_SOUND, mockCheck(1)]);
  check("mockup rows keep their fields through the row repair",
    p.count === 2 && p.store.join() === "Dodge 1,Dodge 2" && p.rest.join() === "Board 1,Board 2"
    && s.action === "pause" && s.seconds === 1.5 && s.wait === false
    && c.hiddenDl === false && c.targets[0].kind === "name" && c.targets[0].name === "{var:Dodge 1}",
    JSON.stringify([p, s, c.targets]));
  const [bare] = EventRegistry.normalizeRows([{ type: "pickMembers" }]);
  check("Pick Party Members: a bare row gets 2, no variables", bare.count === 2 && bare.store.length === 0 && bare.rest.length === 0);
  const [odd] = EventRegistry.normalizeRows([{ type: "pickMembers", count: 9, store: "x" }]);
  check("Pick Party Members: count is held to 1-4, a broken list becomes empty", odd.count === 4 && Array.isArray(odd.store) && !odd.store.length);
}

// ---------------------------------------------------------------------------
// Pick Party Members: the pure part
// ---------------------------------------------------------------------------
{
  const names = ["Hina", "Keren", "Blanche", "Zarg"];
  const a = Pick.shuffle(names, seeded(7)), b = Pick.shuffle(names, seeded(7));
  check("shuffle: a seed gives the same order twice", a.join() === b.join(), a.join());
  check("shuffle: a permutation (everyone once), input untouched",
    [...a].sort().join() === [...names].sort().join() && names.join() === "Hina,Keren,Blanche,Zarg");

  let allDistinct = true;
  const firsts = new Set();
  for (let s = 1; s <= 200; s += 1) {
    const r = Pick.pickFrom(names, 2, seeded(s));
    const all = [...r.picked, ...r.rest];
    if (r.picked.length !== 2 || r.rest.length !== 2 || new Set(all).size !== 4) allDistinct = false;
    firsts.add(r.picked[0]);
  }
  check("pickFrom: 2 picked + 2 rest, nobody twice (200 seeds)", allDistinct);
  check("pickFrom: every member can be picked first", firsts.size === 4, [...firsts].join());

  const small = Pick.pickFrom(["Hina"], 2, seeded(1));
  check("pickFrom: a party smaller than the count: everyone picked, no rest", small.picked.join() === "Hina" && small.rest.length === 0);

  const asg = Pick.assignments(MOCK_PICK, { picked: ["A", "B"], rest: ["C"] });
  check("assignments: picked then rest; a variable with nobody left is cleared",
    JSON.stringify(asg) === JSON.stringify([["Dodge 1", "A"], ["Dodge 2", "B"], ["Board 1", "C"], ["Board 2", ""]]), JSON.stringify(asg));
  const asg3 = Pick.assignments({ count: 3, store: ["P1", "", "P3", "P4"], rest: ["R1", "R2"] }, { picked: ["A", "B", "C"], rest: ["D"] });
  check("assignments: an empty box is skipped; boxes past the count / past the rest are ignored",
    JSON.stringify(asg3) === JSON.stringify([["P1", "A"], ["P3", "C"], ["R1", "D"]]), JSON.stringify(asg3));
}

// ---------------------------------------------------------------------------
// Pick Party Members: the row, then rows that name the picked
// ---------------------------------------------------------------------------
await quiet(async () => {
  Pick.setRandom(seeded(42));
  const expected = Pick.pickFrom(FOUR.map(m => m.name), 2, seeded(42));
  const { results } = await runEvent([MOCK_PICK]);
  check("Pick Party Members: stores the seeded picks by name",
    results[0].ok && v("Dodge 1") === expected.picked[0] && v("Dodge 2") === expected.picked[1]
    && v("Board 1") === expected.rest[0] && v("Board 2") === expected.rest[1],
    [v("Dodge 1"), v("Dodge 2"), v("Board 1"), v("Board 2")].join());
  check("Pick Party Members: the four variables hold the four members",
    [v("Dodge 1"), v("Dodge 2"), v("Board 1"), v("Board 2")].sort().join() === "Blanche,Hina,Keren,Zarg");

  // A party of three: the last "rest" variable is cleared, not left on last time's name.
  setParty(FOUR.slice(0, 3));
  await runEvent([MOCK_PICK]);
  check("Pick Party Members: three members: Board 2 cleared",
    v("Board 2") === "" && [v("Dodge 1"), v("Dodge 2"), v("Board 1")].sort().join() === "Blanche,Hina,Keren");
  setParty(FOUR);

  setParty([]);
  const none = await runEvent([MOCK_PICK]);
  check("Pick Party Members: no members: the row says so (noMembers)", none.results[0].ok === false && none.results[0].reason === "noMembers");
  setParty(FOUR);
  Pick.setRandom(null);
});

// Run Check on {var:Dodge 1}: that member rolls, DEX + INS vs DL 10, DL shown.
await quiet(async () => {
  await GameState.setVariableText("Dodge 1", "Blanche");
  await GameState.setVariableText("Dodge 2", "Keren");
  asked.length = 0; nextResults = [{ pass: true }];
  await runEvent([mockCheck(1)]);
  check("Run Check {var:Dodge 1}: the stored member rolls", asked.length === 1 && asked[0].names.join() === "Blanche", JSON.stringify(asked.map(a => a.names)));
  check("Run Check {var:Dodge 1}: DEX + INS vs DL 10 with the DL shown (hiddenDl false)",
    asked[0]?.opts?.attrA === "DEX" && asked[0]?.opts?.attrB === "INS" && asked[0]?.opts?.dl === 10 && asked[0]?.opts?.hiddenDl === false);

  // The party member wins over an outside actor of the same name.
  asked.length = 0;
  await runEvent([mockCheck(2)]);
  check("Run Check {var:...}: the party member, not an outside actor of the same name",
    asked[0]?.uuids?.join() === "Actor.m2", JSON.stringify(asked[0]?.uuids));

  // Back-compat: a plain name still finds the first actor of that name, as before.
  asked.length = 0;
  await runEvent([{ type: "runCheck", attrA: "MIG", attrB: "WLP", dl: 12, targets: [{ kind: "name", name: "Keren" }] }]);
  check("Run Check plain name: unchanged (first world actor of that name), DL hidden by default",
    asked[0]?.uuids?.join() === "Actor.x1" && asked[0]?.opts?.hiddenDl === true, JSON.stringify(asked[0]));

  asked.length = 0;
  const unset = await runEvent([{ ...mockCheck(1), targets: [{ kind: "name", name: "{var:Never Set}" }] }]);
  check("Run Check {var:...} not set: nobody rolls, the row reports noRollers",
    asked.length === 0 && unset.results[0].ok === false && unset.results[0].reason === "noRollers", JSON.stringify(unset.results[0]));

  check("nameWithVars: plain names untouched; variables put in; a blank one gives nobody",
    ES.RowsCheck.nameWithVars("Hina") === "Hina" && ES.RowsCheck.nameWithVars(" {var:dodge 1} ") === "Blanche"
    && ES.RowsCheck.nameWithVars("{var:Never Set}") === "");
});

// The CS001 chain: pick, check the picked one, a failure hurts them (Deal Damage on Failed the last check).
await quiet(async () => {
  Pick.setRandom(seeded(3));
  const expected = Pick.pickFrom(FOUR.map(m => m.name), 2, seeded(3));
  asked.length = 0; damaged.length = 0; nextResults = [{ pass: false }];
  const fail = { ...mockCheck(1), failureRows: [{ type: "dealDamage", targets: [{ kind: "lastFailed" }], amount: 10, element: "physical" }] };
  await runEvent([MOCK_PICK, fail]);
  check("chain: Pick -> Run Check {var:Dodge 1} fails -> Deal Damage hits only that member",
    asked[0]?.names?.join() === expected.picked[0] && damaged.length === 1 && damaged[0].name === expected.picked[0] && damaged[0].amount === 10,
    JSON.stringify({ asked: asked[0]?.names, damaged }));

  damaged.length = 0;
  await runEvent([{ type: "dealDamage", targets: [{ kind: "name", name: "{var:Dodge 2}" }], amount: 5, element: "physical" }]);
  check("Deal Damage with a {var:...} name hits the stored member", damaged.length === 1 && damaged[0].name === expected.picked[1], JSON.stringify(damaged));
  Pick.setRandom(null);
});

// ---------------------------------------------------------------------------
// Scene Sound
// ---------------------------------------------------------------------------
const sent = (kind) => socketSent.filter(m => m?.payload?.kind === kind).map(m => m.payload.data);

await quiet(async () => {
  // The carriage: a scene with one Playlist Sound, the storm.
  const amb = makePlaylist("amb", ["Storm", "Wind"]);
  playlists.set("amb", amb);
  scene1.playlist = amb; scene1.playlistSound = amb.sounds.get("ambs0");
  const storm = scene1.playlistSound;
  await amb.playSound(storm);
  amb.played.length = 0;

  socketSent.length = 0;
  const p1 = await runEvent([MOCK_SOUND], { end: false });
  const fades = sent(Pick.KIND_FADE_OUT);
  check("pause: every client is told to fade the scene's sound over 1.5 s",
    fades.length === 1 && fades[0].ms === 1500 && fades[0].refs.length === 1 && fades[0].refs[0].soundId === "ambs0", JSON.stringify(fades));
  check("pause: this client fades it to silence (linear, 1500 ms)",
    storm.sound.fades.at(-1)?.volume === 0 && storm.sound.fades.at(-1)?.duration === 1500 && storm.sound.fades.at(-1)?.type === "linear");
  check("pause (wait off): the row does not wait; the sound is stopped after the fade", p1.results[0].ok && storm.playing === true);
  await sleep(1600);
  check("pause: after the fade the GM stops it (world state)", storm.playing === false && amb.stopped.includes("ambs0"));

  // Resume: played again, faded in from silence as it starts.
  storm.sound.fades.length = 0; socketSent.length = 0;
  await runEvent([{ type: "sceneSound", action: "resume", seconds: 2 }], { sourceId: p1.sourceId, end: false });
  const fin = storm.sound.fades.at(-1);
  check("resume: the sound plays again and fades in from 0 over 2 s",
    storm.playing === true && amb.played.includes("ambs0") && fin?.from === 0 && fin?.volume === 0.4 && fin?.duration === 2000, JSON.stringify(fin));
  check("resume: no listener left on the sound", storm.sound.listening === 0);
  p1.finish();

  // Resume during the pause's fade: the stop is called off.
  amb.stopped.length = 0;
  const p2 = await runEvent([{ ...MOCK_SOUND, seconds: 0.1 }, { type: "sceneSound", action: "resume", seconds: 0.2 }], { end: false });
  await sleep(250);
  check("resume during the fade: the sound is not stopped, it fades back up",
    storm.playing === true && amb.stopped.length === 0 && storm.sound.fades.at(-1)?.volume === 0.4);
  p2.finish();

  // Wait on: the row waits for the fade and the stop.
  const p3 = await runEvent([{ ...MOCK_SOUND, seconds: 0.05, wait: true }], { end: false });
  check("pause with wait: stopped by the time the next row runs", storm.playing === false);
  // The event ends on this scene without a Resume: the sound comes back.
  amb.played.length = 0;
  p3.finish();
  await sleep(10);
  check("event ends on the paused scene: the sound plays again", storm.playing === true && amb.played.includes("ambs0"));

  // The scene changes during the fade: the GM leaves the sound alone (Foundry
  // plays the next scene's own sound), and the event end does not touch it.
  amb.stopped.length = 0; amb.played.length = 0;
  const p4 = await runEvent([{ ...MOCK_SOUND, seconds: 0.05 }], { end: false });
  canvas.scene = scene2;
  Hooks.callAll("canvasTearDown");
  await sleep(120);
  check("scene changed during the fade: not stopped by the row", amb.stopped.length === 0);
  p4.finish();
  canvas.scene = scene1;
  check("scene changed: the event end does not replay anything", amb.played.length === 0);

  // Nothing playing: nothing to do, no message.
  await amb.stopSound(storm);
  socketSent.length = 0;
  const p5 = await runEvent([MOCK_SOUND]);
  check("pause with nothing playing: ok, no client message", p5.results[0].ok && p5.results[0].sounds === 0 && sent(Pick.KIND_FADE_OUT).length === 0);

  // A whole-playlist scene: only what was playing is paused, and only that comes back.
  scene1.playlistSound = null;
  const wind = amb.sounds.get("ambs1");
  await amb.playSound(wind);
  amb.played.length = 0; amb.stopped.length = 0; amb.allCount = 0;
  await runEvent([{ ...MOCK_SOUND, seconds: 0.05, wait: true }, { type: "sceneSound", action: "resume", seconds: 0.05 }]);
  check("whole playlist: the playing track is paused and resumed, not the playlist from the top",
    amb.stopped.join() === "ambs1" && amb.played.join() === "ambs1" && amb.allCount === 0 && storm.playing === false,
    JSON.stringify({ stopped: amb.stopped, played: amb.played, all: amb.allCount }));

  // Resume with no memory of a pause (e.g. after a reload): the scene's playlist plays as on activation.
  await amb.stopSound(wind);
  amb.played.length = 0;
  await runEvent([{ type: "sceneSound", action: "resume", seconds: 0.05 }]);
  check("resume without a pause: the scene's playlist plays as Foundry would on activation", amb.allCount === 1);

  // A scene with no playlist: nothing happens.
  scene1.playlist = null;
  const p6 = await runEvent([MOCK_SOUND, { type: "sceneSound", action: "resume" }]);
  check("a scene with no playlist: both actions do nothing, ok", p6.results.every(r => r.ok && r.sounds === 0));

  const sum = EventRegistry.peek("sceneSound").summary({ action: "pause", seconds: 1.5 });
  check("Scene Sound summary", sum === "pause, 1.5 s fade", sum);
});

print(`\n${fail ? `${fail} FAILED, ${pass} passed` : `all ${pass} passed`}`);
process.exit(fail ? 1 : 0);
