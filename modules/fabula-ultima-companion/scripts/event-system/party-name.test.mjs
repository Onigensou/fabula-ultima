// Tests for the party naming itself (GameProfile feature "partyNaming"): the
// Name Input row on the party (typed, emptied), GameState.renameParty (actor,
// prototype token, placed tokens on every map), the save's "partyName" part
// (stored, restored, a save without it) and the clean start's default name.
// The same calls in a Dragonslayer world: nothing stored, nobody renamed by a load.
// Real files under test: game-profile, event-logic, event-gameState,
// event-rows-story, save-constants, save-extractors, clean-start.
// What this cannot check: the panel itself and a load in a running world (sandbox checks).
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url)), SCRIPTS = resolve(HERE, "..");
let pass = 0, fail = 0;
const J = JSON.stringify;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? "  " + detail : ""}`); if (ok) pass++; else fail++; };
const MOD = "fabula-ultima-companion";

globalThis.window = globalThis;
console.debug = () => {}; console.info = () => {}; console.log = ((l) => (...a) => (String(a[0]).startsWith("[") ? undefined : l(...a)))(console.log);
globalThis.document = { body: null, addEventListener() {} };
const hooks = {};
globalThis.Hooks = { on: (n, f) => ((hooks[n] ??= []).push(f), 0), once: (n, f) => ((hooks[n] ??= []).push(f), 0), off() {}, callAll() {} };
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };
const setPath = (o, path, v) => { const k = path.split("."), last = k.pop(); let t = o; for (const x of k) t = t[x] ??= {}; if (last.startsWith("-=")) delete t[last.slice(2)]; else t[last] = v; };
globalThis.foundry = { utils: { deepClone: (x) => (x === undefined ? undefined : structuredClone(x)), mergeObject: Object.assign, objectsEqual: (a, b) => J(a) === J(b), getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), setProperty: setPath } };
globalThis.CONST = {}; globalThis.canvas = {}; globalThis.CONFIG = {};

// One party actor with tokens on two maps, one NPC token.
let party, scenes, writes;
function world(id, name = "Mistilteinn Party") {
  writes = [];
  party = { id: "PA", uuid: "Actor.PA", name, prototypeToken: { name }, flags: {}, system: { props: {} },
    async update(ch) { writes.push(ch); for (const [k, v] of Object.entries(ch)) setPath(this, k, v); return this; } };
  const mk = (sid, toks) => ({ id: sid, name: sid, tokens: Object.assign(new Map(toks.map((t) => [t.id, t])), { contents: toks }),
    async updateEmbeddedDocuments(_, ups) { writes.push(...ups); for (const u of ups) Object.assign(toks.find((t) => t.id === u._id), u); } });
  scenes = [mk("inn", [{ id: "t1", actorId: "PA", name }, { id: "mary", actorId: "NPC", name: "Mary" }, { id: "led", actorId: "PA", name: "Hina" }]), mk("town", [{ id: "t2", actorId: "PA", name }])];
  globalThis.game = { world: { id }, actors: { get: (x) => (x === "PA" ? party : undefined), contents: [party, { id: "H", name: "Hina" }] }, scenes: Object.assign([...scenes], { contents: scenes, get: (x) => scenes.find((s) => s.id === x) }),
    users: { contents: [], get: () => null }, user: { id: "gm", isGM: true }, settings: { get() { throw 0; }, register() {} } };
}
world("mystery-of-mistilteinn");
globalThis.FUCompanion = { api: { getCurrentGameDb: async () => ({ db: party }) }, isPrimaryGM: () => true };
const requests = new Map(), rows = new Map(), runs = [];
window.oni = { EventSystem: { Constants: { MODULE_ID: MOD }, EventRegistry: { register: (d) => rows.set(d.type, d) },
  Client: { register() {}, run: (_, kind, data) => runs.push({ kind, data }), addCleanup() {}, removeCleanup() {}, setMarker() {} },
  Flow: { wait: async () => true, hold() {}, release() {}, onAbort: () => () => {}, onRequest: (n, f) => requests.set(n, f), isUserInteractor: async () => true, isLocalUserInteractor: () => true } } };
const load = (f) => vm.runInThisContext(readFileSync(resolve(SCRIPTS, f), "utf8"), { filename: f });
for (const f of ["game-profile/game-profile.js", "event-system/event-logic.js", "event-system/event-gameState.js", "event-system/event-rows-story.js", "save-system/save-constants.js", "save-system/save-extractors.js"]) load(f);
for (const f of hooks.ready ?? []) { try { f(); } catch { /* another part's ready hook */ } }
const GS = window.oni.GameState;
await GS.refresh();
const names = () => [party.name, party.prototypeToken.name, scenes[0].tokens.get("t1").name, scenes[1].tokens.get("t2").name];
const all = (n) => names().every((x) => x === n);
const part = SaveSystem.getExtractors().find((e) => e.key === "partyName");
const order = SaveSystem.getExtractors().map((e) => e.key);
const save = async () => JSON.parse(J({ partyName: await part.extract({ partyActor: party }) }));
const DEF = "Mistilteinn Party";

// ── Mistilteinn ──────────────────────────────────────────────────────────────
check("feature is on in Mistilteinn only", GS.partyNaming() === true && FU.GameProfile.profiles.dragonslayer.features.partyNaming === undefined);
check("saves: the name is applied after the tokens", order.indexOf("partyName") > order.indexOf("sceneTokenData") && order.indexOf("sceneTokenData") > 0);

const nameRow = rows.get("nameInput");
const vars = new Map(); GS.setVariableText && Object.assign(GS, { setVariableText: async (n, v) => vars.set(n, v), getVariableText: (n) => vars.get(n) ?? "" });
async function type(name, extra = {}) {
  const row = { ...structuredClone(nameRow.defaultData), suffix: "", max: 24, emptyKeeps: true, ...extra };
  nameRow.prepare(row); runs.length = 0;
  const going = nameRow.execute(row, { tileId: "T", sceneId: "inn" });
  await new Promise((r) => setTimeout(r, 5));
  await requests.get("story.name")({ sourceId: "T", name }, "gm");
  return going;
}
await type("");
check("emptied: the default stays and the variable holds it", all(DEF) && vars.get("Party Name") === DEF, J([names(), [...vars]]));
check("emptied: no default to go back to is noted", party.flags[MOD]?.partyNameDefault === undefined);
await type("  The <b>Lamp</b>{lighters} ");
check("typed: markup and spaces around it never reach the name", all("The bLamp/blighters"), J(names()));
await type("Lamplighters");
check("typed: actor, prototype and the tokens of both maps", all("Lamplighters"), J(names()));
check("typed: other tokens are left alone", scenes[0].tokens.get("mary").name === "Mary");
check("typed: a walking token that wears its controller's name keeps it", scenes[0].tokens.get("led").name === "Hina");
check("the default is the name before the FIRST renaming", party.flags[MOD].partyNameDefault === DEF);

const named = await save();
check("save: holds the name", named.partyName?.name === "Lamplighters" && named.partyName.uuid === "Actor.PA");
await GS.renameParty("Owls");
scenes[0].tokens.get("t1").name = "Lamplighters";   // the saved tokens are back already
await part.apply({ partyActor: party }, named.partyName);
check("load: the save's name is back everywhere", all("Lamplighters"), J(names()));
scenes[1].tokens.get("t2").name = "Mistilteinn Party (placeholder)";   // an old save's token
await part.apply({ partyActor: party }, undefined);
check("load of a save without a name: the current name stays, its old tokens follow", all("Lamplighters"), J(names()));

await import(pathToFileURL(resolve(SCRIPTS, "title-screen/clean-start.js")).href);
hooks.init?.forEach((f) => { try { f(); } catch { /* settings */ } });
globalThis.fetch = async () => ({ ok: true, json: async () => ({ version: 1, props: {}, scenes: {}, bakedAt: "x" }) });
const realRestore = GS.restore; GS.restore = async () => {};
Object.defineProperty(game.actors, Symbol.iterator, { value: function* () { yield party; } });
game.scenes.map = () => [];
const cs = await FU.CleanStart.apply();
GS.restore = realRestore;
check("New Game: the default name is back on actor, prototype and tokens", cs.ok && all(DEF), J([cs, names()]));
check("New Game: and nothing is left to go back to", !("partyNameDefault" in (party.flags[MOD] ?? {})));
writes.length = 0;
check("a second reset writes nothing", (await GS.resetPartyName()) === false && writes.length === 0);
await part.apply({ partyActor: party }, named.partyName);
check("load after New Game: named again", all("Lamplighters"));

// ── Dragonslayer ─────────────────────────────────────────────────────────────
world("fabula-ultima-2", "Database: Dragonslayer"); await GS.refresh();
check("Dragonslayer: a save stores no name (no key in the file)", !("partyName" in (await save())));
await part.apply({ partyActor: party }, undefined);
await part.apply({ partyActor: party }, { uuid: "Actor.PA", name: "Lamplighters" });
party.flags[MOD] = { partyNameDefault: "Other" };
await GS.resetPartyName();
check("Dragonslayer: neither a load nor a New Game writes anything", writes.length === 0 && all("Database: Dragonslayer"), J(writes));
await GS.renameParty("Wolves Party");
check("Dragonslayer: a Name Input row renames the actor only, as before", J(writes) === J([{ name: "Wolves Party" }]) && party.prototypeToken.name === "Database: Dragonslayer");
party.name = "Rookies Party"; writes.length = 0;
{ // default row data (emptyKeeps off): an empty answer changes nothing
  const r = await type("", { emptyKeeps: false, suffix: " Party" });
  check("a row without \"Empty box\": an empty answer writes nothing", r.ok && writes.length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
