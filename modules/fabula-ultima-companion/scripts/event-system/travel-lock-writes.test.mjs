// Tests for two engine bugs from the Cecilia playthrough (12-28):
//  1. two NEW switches / variables written at the same moment must both be kept (event-gameState.js write queue)
//  2. a cutscene that changes map keeps its movement lock (and so the hidden HUD) until it is handed over (event-flow.js)
// Real files under test: event-logic, event-gameState, event-flow. Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const out = console.log;
const check = (name, ok, detail = "") => { out(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? "  " + detail : ""}`); ok ? pass++ : fail++; };
console.debug = console.info = console.log = () => {};
globalThis.window = globalThis;
globalThis.document = { body: null, addEventListener() {}, removeEventListener() {} };
const hooks = {};
const fire = (n, ...a) => { for (const f of hooks[n] ?? []) f(...a); };
globalThis.Hooks = { on: (n, f) => ((hooks[n] ??= []).push(f), 0), once: (n, f) => ((hooks[n] ??= []).push(f), 0), off() {}, callAll: fire };
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };
const setPath = (o, path, v) => { const k = path.split("."), last = k.pop(); let t = o; for (const x of k) t = t[x] ??= {}; if (last.startsWith("-=")) delete t[last.slice(2)]; else t[last] = v; };
globalThis.foundry = { utils: { deepClone: structuredClone, flattenObject: (x) => x, getProperty: (o, p) => p.split(".").reduce((x, k) => x?.[k], o), setProperty: setPath } };
globalThis.canvas = { scene: { id: "s1", tokens: new Map(), tiles: new Map([["ev", { flags: {} }]]) } };
let failNext = false;
const party = { id: "PA", name: "P", flags: {}, system: { props: {} },
  async update(ch) { await new Promise((r) => setTimeout(r, 5)); if (failNext) { failNext = false; throw new Error("write failed"); } for (const [k, v] of Object.entries(ch)) setPath(this, k, v); return this; } };
globalThis.game = { world: { id: "w" }, user: { id: "gm", isGM: true }, users: Object.assign(new Map(), { contents: [], activeGM: { id: "gm" } }), actors: { get: () => party, contents: [party] }, scenes: { contents: [], get() {} }, settings: { get() {}, register() {} }, socket: { on() {}, emit() {} } };
globalThis.FUCompanion = { api: { getCurrentGameDb: async () => ({ db: party }), isPrimaryGM: () => true } };
const locks = new Set();
globalThis.__ONI_MOVEMENT_CONTROL_CAMERA_RUNTIME__ = { state: {}, lockMovement: (id) => locks.add(id), unlockMovement: (id) => locks.delete(id), haltWalk() {} };
window.oni = { EventSystem: { Core: {}, EventRegistry: { register() {} } } };
for (const f of ["event-constants.js", "event-logic.js", "event-client.js", "event-gameState.js", "event-flow.js"]) vm.runInThisContext(readFileSync(resolve(HERE, f), "utf8"), { filename: f });
const GS = window.oni.GameState, Flow = window.oni.EventSystem.Flow;
await GS.refresh();

// 1. writes at the same moment
const names = Array.from({ length: 13 }, (_, i) => `SW_${i}`);
await Promise.all(names.map((n) => GS.setSwitch(n, true)));
check("13 new switches written at once are all kept", names.every((n) => GS.getSwitch(n) === true), names.filter((n) => !GS.getSwitch(n)).join());
await Promise.all([GS.setVariable("a", "add", 1), GS.setVariable("a", "add", 1), GS.setVariable("b", "set", 7), GS.setVariableText("c", "hi")]);
check("new variables written at once are all kept, adds add up", GS.getVariable("a") === 2 && GS.getVariable("b") === 7 && GS.getVariableText("c") === "hi", `${GS.getVariable("a")} ${GS.getVariable("b")} ${GS.getVariableText("c")}`);
check("toggle twice at once ends where it began", (await Promise.all([GS.setSwitch("SW_0", "toggle"), GS.setSwitch("SW_0", "toggle")])).join() === "false,true" && GS.getSwitch("SW_0"));
failNext = true;
const r = await Promise.allSettled([GS.setSwitch("X1", true), GS.setSwitch("X2", true)]);
check("a failed write is reported and does not hold up the next", r[0].status === "rejected" && r[1].value === true && GS.getSwitch("X2") && !GS.getSwitch("X1"));

// 2. the lock while the map changes (a player: nothing running here)
const start = () => { canvas.scene.id = "s1"; fire("oniEventExecuteStart", { sceneId: "s1", sourceId: "ev", gmUserId: "gm" }); };
const locked = () => locks.has("event:ev");
start(); check("a cutscene locks", locked());
fire("oniEventTravel", { sourceId: "ev" }); fire("canvasTearDown");
check("Change Scene: still locked while the map changes", locked() && !Flow.state.active.has("ev"));
canvas.scene.id = "s2"; fire("oniEventExecuteStart", { sceneId: "s2", sourceId: "ev", gmUserId: "gm" });
check("handed over: locked, its timer gone", locked() && Flow.state.carriedLocks.size === 0);
fire("oniEventExecuteDone", { sourceId: "ev" }); check("its end unlocks", !locked());
start(); fire("oniEventTravel", { sourceId: "ev" }); fire("canvasTearDown"); fire("oniEventExecuteDone", { sourceId: "ev" });
check("ended during the map change: unlocked", !locked() && Flow.state.carriedLocks.size === 0);
start(); fire("canvasTearDown"); check("leaving the map on one's own: unlocked at once, as before", !locked());
start(); fire("oniEventTravel", { sourceId: "ev" }); fire("canvasTearDown"); fire("canvasTearDown");
check("a second teardown does not drop the kept lock early", locked());
fire("oniEventExecuteDone", { sourceId: "ev" });
const real = globalThis.setTimeout; let due = null; globalThis.setTimeout = (fn, ms) => { if (ms === 12000) due = fn; return 0; };
start(); fire("oniEventTravel", { sourceId: "ev" }); fire("canvasTearDown"); globalThis.setTimeout = real;
due?.(); check("nobody hands it over: unlocked after the wait", !!due && !locked());

out(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
