// Tests for event-recovery.js (an event cut off by a GM reload). No game required.
// Loads the real file against small stand-ins for Foundry: a party actor that
// takes dotted updates, one scene with tokens / tiles, localStorage, the
// engine's Core / Flow / GameState hooks it calls.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
let pass = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (ok) pass++; else fail++;
};

globalThis.window = globalThis;
console.debug = () => {};
console.info = () => {};
const hooks = {};
globalThis.Hooks = {
  on: (n, fn) => { (hooks[n] ??= []).push(fn); },
  once: (n, fn) => { (hooks[n] ??= []).push(fn); },
  callAll: (n, ...a) => { for (const fn of [...(hooks[n] ?? [])]) fn(...a); },
  off: () => {}
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const MOD = "fabula-ultima-companion";
function applyDotted(target, changes) {
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split(".");
    let node = target;
    for (const p of parts.slice(0, -1)) node = (node[p] ??= {});
    const last = parts.at(-1);
    if (last.startsWith("-=")) delete node[last.slice(2)];
    else node[last] = JSON.parse(JSON.stringify(value));
  }
}
const party = {
  id: "party1",
  system: { props: { zenit: 100, global_switch_table: { 0: { global_switch_name: "fogSeen", global_switch_boolean: "off" } }, global_variable_table: {} } },
  flags: { [MOD]: { quests: { quests: {} }, investigation: { evidence: {} }, timeState: { day: 1 } } },
  async update(ch) { applyDotted(this, ch); }
};
function makeToken(id, data) {
  return { id, documentName: "Token", flags: {}, texture: { src: "a.webp", scaleX: 1, scaleY: 1 }, alpha: 1, rotation: 0, elevation: 0, width: 1, height: 1, ...data };
}
function makeCollection(arr) {
  const c = {
    get: (id) => arr.find((x) => x.id === id) ?? null,
    find: (fn) => arr.find(fn), filter: (fn) => arr.filter(fn), some: (fn) => arr.some(fn),
    get contents() { return arr; }, [Symbol.iterator]: () => arr[Symbol.iterator](), arr
  };
  return c;
}
const tokensA = [makeToken("mary", { name: "Mary", x: 100, y: 100, hidden: true }), makeToken("pt", { name: "Party", actorId: "party1", x: 500, y: 500, hidden: false })];
const tileA = { id: "fog", documentName: "Tile", name: "Fog tile", hidden: false, alpha: 1, texture: { src: "t.webp" }, flags: {} };
const sceneA = {
  id: "T01", name: "T01", grid: { size: 100 }, tokens: makeCollection(tokensA), tiles: makeCollection([tileA]), flags: {},
  async updateEmbeddedDocuments(kind, ups) { for (const u of ups) { const d = (kind === "Token" ? tokensA : [tileA]).find((x) => x.id === u._id); const { _id, ...rest } = u; applyDotted(d, rest); } },
  async deleteEmbeddedDocuments(kind, ids) { for (const id of ids) { const i = tokensA.findIndex((t) => t.id === id); if (i >= 0) tokensA.splice(i, 1); } },
  async activate() { scenes.active = sceneA; }, async view() {}
};
tokensA.forEach((t) => { t.update = async (ch) => applyDotted(t, ch); });
const scenes = Object.assign(makeCollection([sceneA]), { active: sceneA });
let rearmed = [], released = [];
globalThis.canvas = { ready: true, scene: sceneA };
globalThis.ui = { notifications: { info: () => {}, warn: (m) => console.log("  warn:", m) } };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, remove() {}, appendChild() {}, append() {}, addEventListener() {}, querySelectorAll: () => [], dataset: {}, classList: { add() {} } }), head: { appendChild() {} }, body: { appendChild() {} }, createTextNode: () => ({}) };
globalThis.game = {
  world: { id: "w" }, user: { id: "gm1", isGM: true }, scenes,
  actors: { get: (id) => (id === "party1" ? party : null) }
};
window.oni = {
  EventSystem: {
    GameState: { partyActor: () => party, partyMembers: () => [], partyItems: () => [], refresh: async () => party,
      async restore(snap) { party.system.props.global_switch_table = JSON.parse(JSON.stringify(snap.switches)); party.system.props.global_variable_table = JSON.parse(JSON.stringify(snap.variables)); return true; } },
    EventRegistry: { walkRows: (rows, fn) => rows.forEach((r) => fn(r)) },
    Core: { rearm: (id, sceneId, o = {}) => (o.keepStep ? released : rearmed).push(id) },
    Flow: { state: { running: new Map() } },
    GmChip: { notice: () => {} }
  }
};
vm.runInThisContext(readFileSync(resolve(HERE, "event-recovery.js"), "utf8"), { filename: "event-recovery.js" });
const R = window.oni.EventSystem.Recovery;
const P = R._pure;

// ── plain helpers ──
check("stable ignores key order", P.stable({ a: 1, b: { c: 2, d: 3 } }) === P.stable({ b: { d: 3, c: 2 }, a: 1 }));
const frames = [{ rows: [{ type: "a" }, { type: "cond" }, { type: "z" }], index: 1 }, { rows: [{ type: "b" }, { type: "pauseForGM" }, { type: "c" }], index: 1 }];
check("continuation = running row, its list's rest, then each parent's rest", P.continuationOf(frames).map((r) => r.type).join(",") === "pauseForGM,c,z");
check("pauseForGM is a restart row", R.isRestartRow({ type: "pauseForGM" }) && !R.isRestartRow({ type: "showText" }));

// ── a run that completes is never offered ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
check("start: note kept in this browser", store.size === 1 && JSON.parse([...store.values()][0]).pending.fog);
R.finish("fog", { outcome: "done" });
check("normal end: note dropped", store.size === 0 && !R.state().pending.length);

// ── an interrupted run: nothing changed → silent re-arm on the next load ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
const saved = [...store.values()][0];
R._mem.pending.clear(); R._mem.loaded = false;   // the page reloads
rearmed = [];
await R._checkOnLoad();
check("reload, nothing changed: re-armed silently", rearmed.join() === "fog" && !R.state().prompted.length && store.size === 0);

// ── an interrupted run that changed things → prompt; blocks a restart; Undo puts it back ──
store.set("oni.eventRecovery.v1.w.gm1", saved);
party.system.props.global_switch_table[0].global_switch_boolean = "on";
party.flags[MOD].investigation.evidence.EV_X = { at: 1 };
party.flags[MOD].quests.quests.MQ02 = { status: "active" };
tokensA[0].hidden = false; tokensA[0].x = 300; tokensA[0].flags[MOD] = { facingDir: "left" };
tileA.hidden = true;
R._mem.loaded = false; rearmed = [];
await R._checkOnLoad();
check("reload after changes: GM prompt, no auto re-arm", R.state().prompted.join() === "fog" && rearmed.length === 0);
check("the event does not start while the GM has not answered", R.blocks("fog") === true && R.blocks("other") === false);
const d = R.check("fog");
check("changes found", d.switches.length === 1 && d.evidence === 1 && d.quests.length === 1 && d.tokens === 1 && d.tiles === 1, P.describe(d));
const rec = R._mem.pending.get("fog");
const r = await R.undo(rec);
check("Undo ok", r.ok === true, JSON.stringify(r));
check("switch back off", party.system.props.global_switch_table[0].global_switch_boolean === "off");
check("evidence and quest gone", !party.flags[MOD].investigation.evidence.EV_X && !party.flags[MOD].quests.quests.MQ02);
check("Mary hidden at her place, facing flag gone", tokensA[0].hidden === true && tokensA[0].x === 100 && tokensA[0].flags[MOD]?.facingDir === undefined);
check("tile shown again", tileA.hidden === false);
check("re-armed after Undo, note dropped, no longer blocks", rearmed.join() === "fog" && store.size === 0 && !R.blocks("fog"));

// ── the GM's End: not offered on the next load; a manual Undo note only if something changed ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
party.system.props.global_switch_table[0].global_switch_boolean = "on";
R.finish("fog", { outcome: "ended", reason: "end" });
check("End: nothing kept for the next load", store.size === 0);
check("End with changes: manual Undo note", R.state().ended?.sourceId === "fog" && R.state().notices.includes("ended:fog"));
R._mem.loaded = false; rearmed = [];
await R._checkOnLoad();
check("End: no prompt after a reload", !R.state().prompted.length && rearmed.length === 0);
party.system.props.global_switch_table[0].global_switch_boolean = "off";

// ── the lock's time limit is not the GM's choice: offered at once ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
R.finish("fog", { outcome: "ended", reason: "timeout" });
check("timeout: prompt now, note kept", R.state().prompted.join() === "fog" && store.size === 1);

// ── a GM pause noted as a restart point; a save load drops everything ──
R.restartPoint("fog", [{ type: "pauseForGM" }, { type: "setSwitch" }], "RS");
check("restart point stored", JSON.parse(store.get("oni.eventRecovery.v1.w.gm1")).pending.fog.restart.rows.length === 2);
released = []; rearmed = [];
Hooks.callAll("fuSaveApplied", {});
check("save load: every client lets go of the cut-off event, without starting it", released.join() === "fog" && !rearmed.length);
check("save load: notes and prompts dropped", store.size === 0 && !R.state().prompted.length && !R.state().pending.length && !R.state().ended);

// ── "Keep changes": over as well, so nothing counts it as running ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
released = []; rearmed = [];
R.keep(R._mem.pending.get("fog"));
check("Keep changes: let go on every client, not started again", released.join() === "fog" && !rearmed.length && store.size === 0);

// ── a note from another party is dropped ──
R.begin({ sceneId: "T01", playSceneId: "T01", sourceId: "fog", doc: tileA, data: { eventRows: [], startMode: "stepIn" } });
const other = JSON.parse(store.get("oni.eventRecovery.v1.w.gm1")); other.pending.fog.snap.partyActorId = "partyX";
store.set("oni.eventRecovery.v1.w.gm1", JSON.stringify(other));
R._mem.pending.clear(); R._mem.loaded = false; rearmed = [];
await R._checkOnLoad();
check("another party's note: dropped, nothing offered", store.size === 0 && !R.state().prompted.length && rearmed.length === 0);

console.log(fail ? `${fail} failed, ${pass} passed` : `all ${pass} passed`);
process.exit(fail ? 1 : 0);
