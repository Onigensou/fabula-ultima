// Tests for the Event System's row engine and actions. No game required.
//
// Part 1 checks event-logic.js on its own (plain calculation).
// Part 2 loads the real registry, flow, game state and action files against
// small stand-ins for Foundry (Hooks, game, an actor that takes dotted
// updates), and runs events the way event-executeCore.js does.
//
// What this cannot check: anything drawn (menus, fades, the camera glide on a
// canvas) and anything that crosses a socket between two clients.
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const load = (name) => vm.runInThisContext(readFileSync(resolve(HERE, name), "utf8"), { filename: name });

// Kept apart from console.log, which some checks silence while an event runs.
const print = console.log.bind(console);
let fail = 0;
const check = (name, ok, detail = "") => {
  print(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};
// A second name for it, for the block where "check" builds a Run Check row.
const verify = check;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Stand-ins for Foundry
// ---------------------------------------------------------------------------
globalThis.window = globalThis;
console.debug = () => {};
const realLog = console.log;

const hooks = {};
globalThis.Hooks = {
  on: (name, fn) => { (hooks[name] ??= []).push(fn); },
  once: (name, fn) => { (hooks[name] ??= []).push(fn); },
  callAll: (name, ...args) => { for (const fn of [...(hooks[name] ?? [])]) fn(...args); },
  off: (name, fn) => { hooks[name] = (hooks[name] ?? []).filter((f) => f !== fn); }
};

let idCounter = 0;
globalThis.foundry = {
  utils: {
    randomID: () => `id${++idCounter}`,
    deepClone: (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))),
    mergeObject: (a, b) => ({ ...a, ...b })
  }
};

// An actor that takes Foundry-style updates: dotted paths, and "-=key" to delete.
function makeActor(id, data) {
  const actor = {
    id,
    name: "Test Party",
    ...data,
    async update(changes) {
      for (const [path, value] of Object.entries(changes)) {
        const parts = path.split(".");
        let node = actor;
        for (const part of parts.slice(0, -1)) node = (node[part] ??= {});
        const last = parts.at(-1);
        if (last.startsWith("-=")) delete node[last.slice(2)];
        else node[last] = value;
      }
      Hooks.callAll("updateActor", actor, {});
    }
  };
  return actor;
}

const party = makeActor("party1", {
  system: {
    props: {
      global_switch_table: {},
      global_variable_table: {
        0: { $deleted: false, global_variable_name: "Festival Score", global_variable_value: "25" }
      }
    }
  },
  flags: {}
});

// Four party members, each owned by one player; the Current Game sheet, which
// remembers the last main controller's character; and one actor outside the party.
const member = (id, name, ownerId) => ({
  id, name, uuid: `Actor.${id}`,
  testUserPermission: (user) => user?.id === ownerId
});
const members = [member("m1", "Hina", "p1"), member("m2", "Keren", "p2"), member("m3", "Blanche", "p3"), member("m4", "Zarg", "p4")];
members.forEach((m, i) => { party.system.props[`member_id_${i + 1}`] = m.id; });
const currentGame = { id: "cg", name: "Current Game", flags: { "fabula-ultima-companion": { movementControlState: { controllerActorUuid: "Actor.m3" } } } };
const outsider = member("x1", "Otto", "nobody");
const worldActors = () => [party, currentGame, ...members, outsider];
globalThis.fromUuid = async (uuid) => worldActors().find(a => `Actor.${a.id}` === uuid) ?? null;

const socketListeners = {};
const users = new Map([
  ["gm1", { id: "gm1", isGM: true }],
  ["p1", { id: "p1", isGM: false }],   // the main controller
  ["p2", { id: "p2", isGM: false }]
]);

globalThis.game = {
  user: users.get("gm1"),
  users,
  actors: {
    get: (id) => worldActors().find(a => a.id === id) ?? null,
    find: (fn) => worldActors().find(fn),
    [Symbol.iterator]: () => worldActors()[Symbol.iterator]()
  },
  // Listeners kept, so a message from another client can be delivered.
  socket: { emit: () => {}, on: (channel, fn) => { (socketListeners[channel] ??= []).push(fn); } },
  settings: { register: () => {}, get: () => false }
};

globalThis.canvas = {
  ready: true,
  scene: { id: "scene1", tiles: { get: () => null }, tokens: { get: () => null } }
};

globalThis.FUCompanion = {
  api: {
    getCurrentGameDb: async () => ({ db: party }),
    MovementControl: { getCurrentControllerUser: async () => ({ userId: "p1" }) }
  }
};

// ---------------------------------------------------------------------------
// Part 1 — event-logic.js
// ---------------------------------------------------------------------------
load("event-logic.js");
const Logic = globalThis.oni.EventSystem.Logic;

check("nameKey: spacing, case and underscores are one name",
  Logic.nameKey("Festival Score") === Logic.nameKey("festival_score ") && Logic.nameKey("a") !== Logic.nameKey("b"));

{
  const defs = {
    showText: { defaultData: { speaker: "Self", text: "" } },
    branch: {
      defaultData: { thenRows: [] },
      prepare: (row) => { if (!Array.isArray(row.thenRows)) row.thenRows = []; },
      childLists: (row) => [{ label: "Then", rows: row.thenRows }]
    }
  };
  const getDef = (type) => defs[type] ?? null;

  const rows = Logic.normalizeRows([
    { type: "showText", text: "hi" },
    { id: "keep", type: "fromAnotherScript", anything: { a: 1 } },
    { type: "branch", thenRows: [{ text: "inner" }] },
    { text: "no type at all" }
  ], getDef);

  check("normalizeRows: defaults filled, given fields kept", rows[0].speaker === "Self" && rows[0].text === "hi" && !!rows[0].id);
  check("normalizeRows: an unregistered type is kept as written, not turned into Show Text",
    rows[1].type === "fromAnotherScript" && rows[1].anything.a === 1 && rows[1].id === "keep" && !("speaker" in rows[1]));
  check("normalizeRows: child lists are normalized too",
    rows[2].thenRows[0].type === "showText" && rows[2].thenRows[0].speaker === "Self");
  check("normalizeRows: a row with no type is Show Text", rows[3].type === "showText");
  check("normalizeRows: a JSON string is accepted", Logic.normalizeRows('[{"type":"showText"}]', getDef).length === 1);
  check("normalizeRows: garbage gives an empty list", Logic.normalizeRows("{nope", getDef).length === 0);

  let visited = 0;
  Logic.walkRows(rows, getDef, () => { visited += 1; });
  check("walkRows: visits children", visited === 5, `visited ${visited}`);
}

{
  const ran = [];
  const env = (over = {}) => ({
    execute: async (row) => { ran.push(row.id); return row.result ?? { ok: true }; },
    isCritical: (row) => row.critical === true,
    aborted: () => false,
    ...over
  });

  ran.length = 0;
  let out = await Logic.runRows([{ id: "a" }, { id: "b", result: { ok: false } }, { id: "c" }], env());
  check("runRows: a failed ordinary row is passed over", out.ok && ran.join("") === "abc");

  ran.length = 0;
  out = await Logic.runRows([{ id: "a" }, { id: "b", critical: true, result: { ok: false } }, { id: "c" }], env());
  check("runRows: a failed critical row ends the event", !out.ok && out.rowIndex === 1 && ran.join("") === "ab");

  ran.length = 0;
  out = await Logic.runRows([{ id: "a", result: { ok: true, stop: true } }, { id: "b" }], env());
  check("runRows: stop ends the list", out.ok && out.stop && ran.join("") === "a");

  ran.length = 0;
  out = await Logic.runRows([{ id: "a" }, { id: "b" }], env({ aborted: () => ran.length >= 1 }));
  check("runRows: an ended event runs nothing further", out.aborted === true && ran.join("") === "a");

  ran.length = 0;
  out = await Logic.runRows([{ id: "a" }, { id: "b" }], env({ execute: async (row) => { ran.push(row.id); throw new Error("boom"); } }));
  check("runRows: a throwing row is passed over like a failed one", out.ok && ran.join("") === "ab");
}

{
  const reader = {
    switch: (name) => Logic.nameKey(name) === "bossdown",
    variable: (name) => (Logic.nameKey(name) === "score" ? 10 : 0),
    self: (slot) => slot === "B",
    runs: () => 2,
    erased: () => false
  };
  const K = Logic.CONDITION_KINDS;

  check("condition: none is always true", Logic.evalCondition(null, reader) && Logic.evalCondition({ kind: "nonsense" }, reader));
  check("condition: switch on / off",
    Logic.evalCondition({ kind: K.SWITCH, name: "Boss Down", want: "on" }, reader)
    && !Logic.evalCondition({ kind: K.SWITCH, name: "Boss Down", want: "off" }, reader)
    && Logic.evalCondition({ kind: K.SWITCH, name: "other", want: "off" }, reader));
  check("condition: variable compares as numbers",
    Logic.evalCondition({ kind: K.VARIABLE, name: "score", op: ">=", value: "10" }, reader)
    && !Logic.evalCondition({ kind: K.VARIABLE, name: "score", op: "<", value: 10 }, reader)
    && Logic.evalCondition({ kind: K.VARIABLE, name: "unset", op: "=", value: 0 }, reader));
  check("condition: this event's switch",
    Logic.evalCondition({ kind: K.SELF, slot: "B", want: "on" }, reader)
    && Logic.evalCondition({ kind: K.SELF, slot: "A", want: "off" }, reader));
  check("condition: has run",
    Logic.evalCondition({ kind: K.HAS_RUN, want: "yes" }, reader) && !Logic.evalCondition({ kind: K.HAS_RUN, want: "no" }, reader));

  check("start mode: anything unknown means the button",
    Logic.normalizeStartMode(undefined) === "button" && Logic.normalizeStartMode("nonsense") === "button" && Logic.normalizeStartMode("stepIn") === "stepIn");
  check("start mode: gm is kept", Logic.normalizeStartMode("gm") === "gm");
  check("gm start: only a GM sees the button",
    Logic.canSeeStartButton("gm", true) && !Logic.canSeeStartButton("gm", false)
    && Logic.canSeeStartButton("button", false) && !Logic.canSeeStartButton("stepIn", true));
  const stepIn = (o) => Logic.stepInStep({ inRange: true, wasInside: false, busy: false, available: true, ...o });
  check("step in: entering range starts it", stepIn().start && stepIn().inside);
  check("step in: standing in range does not start it again", !stepIn({ wasInside: true }).start && stepIn({ wasInside: true }).inside);
  check("step in: leaving range rearms it", !stepIn({ inRange: false }).inside && !stepIn({ inRange: false }).start);
  check("step in: moved off the spot by its own rows is not leaving it", stepIn({ inRange: false, wasInside: true, held: true }).inside && !stepIn({ wasInside: true, held: true }).start);
  check("step in: another event moving the party off still rearms it", !stepIn({ inRange: false, wasInside: true, busy: true }).inside);
  check("step in: while busy the step waits and still counts as new", !stepIn({ busy: true }).start && !stepIn({ busy: true }).inside);
  check("step in: an unavailable event does not start, and its step is used up", !stepIn({ available: false }).start && stepIn({ available: false }).inside);
  check("step in (eager): an unavailable event keeps the step for later", !stepIn({ available: false, eager: true }).start && !stepIn({ available: false, eager: true }).inside);
  check("step in (eager): once available while standing there, the next scan starts it", stepIn({ eager: true }).start && stepIn({ eager: true }).inside);
  check("step in (eager): standing in range after it started does not start it again", !stepIn({ wasInside: true, eager: true }).start);
  // page-load seed (Lane B 12-26): an eager tile that is not available yet is not seeded, so it still starts when it becomes available
  check("seed: standing in a plain step-in tile at load is seeded (no replay on load)", Logic.stepInSeed({ inRange: true, available: true }) && Logic.stepInSeed({ inRange: true, available: false }));
  check("seed: out of range is never seeded", !Logic.stepInSeed({ inRange: false, available: true, eager: true }));
  check("seed (eager): available at load stays seeded (no replay on load)", Logic.stepInSeed({ inRange: true, available: true, eager: true }));
  check("seed (eager): not available at load is not seeded; the next scan once available starts it", !Logic.stepInSeed({ inRange: true, available: false, eager: true }) && stepIn({ eager: true, wasInside: Logic.stepInSeed({ inRange: true, available: false, eager: true }) }).start);

  check("eventAvailable: once only hides an event that has run",
    !Logic.eventAvailable({ onceOnly: true }, reader) && Logic.eventAvailable({ onceOnly: true }, { ...reader, runs: () => 0 }));
  check("eventAvailable: erased hides it", !Logic.eventAvailable({}, { ...reader, erased: () => true }));
  check("eventAvailable: no settings means available", Logic.eventAvailable({}, reader) && Logic.eventAvailable(null, reader));
  check("eventAvailable: the condition is applied",
    !Logic.eventAvailable({ availableWhen: { kind: K.SWITCH, name: "other", want: "on" } }, reader));

  const getDef = (type) => (type === "condition" ? { childLists: (row) => [{ rows: row.thenRows }] } : {});
  check("usesRunMemory: only when something reads the run count",
    !Logic.usesRunMemory([{ type: "showText" }], {}, getDef)
    && Logic.usesRunMemory([], { onceOnly: true }, getDef)
    && Logic.usesRunMemory([], { availableWhen: { kind: K.HAS_RUN } }, getDef)
    && Logic.usesRunMemory([{ type: "condition", thenRows: [{ type: "condition", condition: { kind: K.HAS_RUN }, thenRows: [] }] }], {}, getDef));
  check("usesRunMemory: a Has Run check that is not the row's first one counts",
    Logic.usesRunMemory([{ type: "condition", condition: { kind: K.SWITCH, name: "x" }, moreConditions: [{ kind: K.HAS_RUN }], thenRows: [] }], {}, getDef));

  // --- The checks added for the Nether Bridge seal (Condition upgrade) ---
  const rich = {
    ...reader,
    fabula: () => 2,
    itemCount: (name) => (Logic.nameKey(name) === "potion" ? 3 : 0),
    offering: () => ({ items: [{ name: "Bloodied Coin", type: "material" }, { name: "Gryphon Whistle", type: "key" }], verdict: "Unsealed" }),
    zenit: (source) => ({ stash: 500, total: 1600, controller: 40 }[source] ?? 0),
    member: (name) => ["keren", "blanche"].includes(Logic.nameKey(name))
  };
  check("condition: controller's Fabula Points",
    Logic.evalCondition({ kind: K.FABULA, op: ">=", value: 1 }, rich) && !Logic.evalCondition({ kind: K.FABULA, op: ">=", value: 3 }, rich));
  check("condition: Fabula Points default is 'at least 1'",
    Logic.normalizeCondition({ kind: K.FABULA }).op === ">=" && Logic.normalizeCondition({ kind: K.FABULA }).value === 1);
  check("condition: party has item (by name, counts the stack)",
    Logic.evalCondition({ kind: K.HAS_ITEM, name: "POTION", op: ">=", value: 3 }, rich)
    && !Logic.evalCondition({ kind: K.HAS_ITEM, name: "Elixir", op: ">=", value: 1 }, rich));
  check("condition: last offering contains / is exactly / count / type",
    Logic.evalCondition({ kind: K.OFFERING, test: "contains", name: "bloodied coin" }, rich)
    && !Logic.evalCondition({ kind: K.OFFERING, test: "contains", name: "Apple" }, rich)
    && Logic.evalCondition({ kind: K.OFFERING, test: "exactly", names: "Gryphon Whistle, Bloodied Coin" }, rich)
    && !Logic.evalCondition({ kind: K.OFFERING, test: "exactly", names: "Gryphon Whistle" }, rich)
    && Logic.evalCondition({ kind: K.OFFERING, test: "count", op: "=", value: 2 }, rich)
    && Logic.evalCondition({ kind: K.OFFERING, test: "type", itemType: "key" }, rich)
    && !Logic.evalCondition({ kind: K.OFFERING, test: "type", itemType: "weapon" }, rich));
  check("condition: no offering yet reads as empty",
    !Logic.evalCondition({ kind: K.OFFERING, test: "contains", name: "x" }, reader)
    && Logic.evalCondition({ kind: K.OFFERING, test: "count", op: "=", value: 0 }, reader)
    && !Logic.evalCondition({ kind: K.VERDICT, name: "Unsealed" }, reader));
  check("condition: verdict", Logic.evalCondition({ kind: K.VERDICT, name: "unsealed" }, rich) && !Logic.evalCondition({ kind: K.VERDICT, name: "Not satisfied" }, rich));
  check("condition: zenit by source",
    Logic.evalCondition({ kind: K.ZENIT, source: "stash", op: ">=", value: 500 }, rich)
    && Logic.evalCondition({ kind: K.ZENIT, source: "total", op: ">", value: 1000 }, rich)
    && !Logic.evalCondition({ kind: K.ZENIT, source: "controller", op: ">=", value: 50 }, rich));
  check("condition: party member in / out",
    Logic.evalCondition({ kind: K.MEMBER, name: "Keren", want: "in" }, rich) && Logic.evalCondition({ kind: K.MEMBER, name: "Zarg", want: "out" }, rich));
  check("condition sets: all / any, and one check alone",
    Logic.evalConditionSet({ condition: { kind: K.FABULA, value: 1 }, moreConditions: [{ kind: K.MEMBER, name: "Keren" }] }, rich)
    && !Logic.evalConditionSet({ condition: { kind: K.FABULA, value: 1 }, moreConditions: [{ kind: K.MEMBER, name: "Zarg" }] }, rich)
    && Logic.evalConditionSet({ combine: "any", condition: { kind: K.FABULA, value: 9 }, moreConditions: [{ kind: K.MEMBER, name: "Keren" }] }, rich)
    && Logic.evalConditionSet({ condition: { kind: K.SWITCH, name: "Boss Down" } }, rich));
  check("needsController: Fabula and controller zenit only",
    Logic.needsController({ kind: K.FABULA }) && Logic.needsController({ kind: K.ZENIT, source: "controller" })
    && !Logic.needsController({ kind: K.ZENIT, source: "stash" }) && !Logic.needsController({ kind: K.SWITCH }));

  const offered = [{ name: "Bloodied Coin", type: "material" }, { name: "Draconic Claw", type: "weapon" }, { name: "Golem Soulstone", type: "consumable" }];
  check("judgeOffering: free choice passes anything offered", Logic.judgeOffering({ mode: "free" }, offered) && !Logic.judgeOffering({ mode: "free" }, []));
  check("judgeOffering: specific = the listed names, any order, nothing else",
    Logic.judgeOffering({ mode: "specific", names: "golem soulstone, Bloodied Coin, Draconic Claw" }, offered)
    && !Logic.judgeOffering({ mode: "specific", names: "Bloodied Coin, Draconic Claw" }, offered)
    && !Logic.judgeOffering({ mode: "specific", names: "Bloodied Coin, Draconic Claw, Apple" }, offered)
    && !Logic.judgeOffering({ mode: "specific", names: "" }, offered));
  check("judgeOffering: one type", Logic.judgeOffering({ mode: "type", itemType: "material" }, [offered[0]]) && !Logic.judgeOffering({ mode: "type", itemType: "material" }, offered));
  check("offerAllows: only 'one type' limits what goes in the box",
    Logic.offerAllows({ mode: "type", itemType: "key" }, { type: "key" }) && !Logic.offerAllows({ mode: "type", itemType: "key" }, { type: "weapon" }) && Logic.offerAllows({ mode: "free" }, { type: "weapon" }));
}

check("substituteVars: text prints as written, numbers as numbers",
  Logic.substituteVars("Go, {var:Party Name}! ({var:Wins} wins, {var:None})", (n) => ({ "Party Name": "EXFURSION", Wins: "2" })[n] ?? "") === "Go, EXFURSION! (2 wins, 0)");
check("substituteVars: prints a variable, 0 when unset",
  Logic.substituteVars("Score {var:Festival Score}, lost {VAR:nope}.", (n) => (Logic.nameKey(n) === "festivalscore" ? "25" : undefined)) === "Score 25, lost 0.");

{
  const table = {
    0: { $deleted: false, n: "Boss Down", v: "on" },
    1: { $deleted: true, n: "ghost", v: "on" },
    4: { $deleted: false, n: "other", v: "off" }
  };
  check("table: finds a row by loose name", Logic.findTableKey(table, "n", "boss_down") === "0");
  check("table: a removed row is not found", Logic.findTableKey(table, "n", "ghost") === null);
  check("table: next key is past every key, removed ones included", Logic.nextTableKey(table) === "5" && Logic.nextTableKey({}) === "0");
  check("table: names of live rows", Logic.tableNames(table, "n").join(",") === "Boss Down,other");
  check("isOn", Logic.isOn("on") && Logic.isOn("ON") && Logic.isOn(true) && !Logic.isOn("off") && !Logic.isOn(undefined));
}

{
  const from = { x: 0, y: 100, scale: 1 }, to = { x: 200, y: -100, scale: 2 };
  const start = Logic.glideAt(from, to, 1000, 1000, 1000);
  const mid = Logic.glideAt(from, to, 1000, 1000, 1500);
  const end = Logic.glideAt(from, to, 1000, 1000, 9999);
  check("glide: starts at from, ends at to", start.x === 0 && !start.done && end.x === 200 && end.y === -100 && end.scale === 2 && end.done);
  check("glide: halfway in time is halfway there (symmetric ease)", Math.abs(mid.x - 100) < 1e-9 && Math.abs(mid.scale - 1.5) < 1e-9);
  check("glide: eases in (a quarter of the time is less than a quarter of the way)", Logic.glideAt(from, to, 0, 1000, 250).x < 50);
  check("glide: no duration lands at once", Logic.glideAt(from, to, 0, 0, 0).done && Logic.glideAt(from, to, 0, 0, 0).x === 200);

  const near = { x: 1010, y: 630, scale: 2.4 }, far = { x: 1024, y: 1040, scale: 0.95 };
  const pull = (ms) => Logic.glideAt(near, far, 0, 1600, ms, "pullBack");
  const scales = [0, 200, 400, 600, 800, 1000, 1200, 1400, 1600].map(ms => pull(ms).scale);
  check("pull-back: starts at from, lands exactly on to", pull(0).scale === 2.4 && pull(0).y === 630 && Math.abs(pull(1600).scale - 0.95) < 1e-9 && Math.abs(pull(1600).y - 1040) < 1e-9 && pull(1600).done);
  check("pull-back: the zoom only ever falls", scales.every((s, i) => i === 0 || s < scales[i - 1]));
  check("pull-back: starts gently and settles softly", (scales[0] - scales[1]) < (scales[2] - scales[3]) && (scales[7] - scales[8]) < (scales[3] - scales[4]));
  check("pull-back: centre tracks the view size, so a map point holds still", (() => {
    const p = pull(700);
    const screenY = (y) => (y - p.y) * p.scale;
    const fixedY = near.y + (far.y - near.y) * ((1 / near.scale) / ((1 / near.scale) - (1 / far.scale)));
    const atStart = (fixedY - near.y) * near.scale;
    return Math.abs(screenY(fixedY) - atStart) < 1e-6;
  })());
  check("pull-back: no duration lands at once", Logic.glideAt(near, far, 0, 0, 0, "pullBack").done && Logic.glideAt(near, far, 0, 0, 0, "pullBack").scale === 0.95);
  check("glide: an unknown motion is the smooth one", Logic.glideAt(from, to, 0, 1000, 500, "nonsense").x === mid.x);
}

// ---------------------------------------------------------------------------
// Part 2 — the real registry, flow, game state and actions
// ---------------------------------------------------------------------------
load("event-constants.js");

// Show Text needs the dialogue system; a stand-in records what it was asked to say.
const said = [];
globalThis.oni.EventSystem.ShowText = {
  Execute: { installed: true, execute: async (row) => { said.push(row.text); return row.text === "FAIL" ? { ok: false } : { ok: true }; } }
};

load("../shared/check-tags.js");
for (const file of [
  "event-client.js", "event-gameState.js", "event-eventRegistry.js", "event-flow.js",
  "event-rows-flow.js", "event-rows-choices.js", "event-rows-check.js", "event-rows-contest.js", "event-rows-float.js",
  "event-rows-offer.js", "event-rows-items.js"
]) load(file);

const ES = globalThis.oni.EventSystem;
const { Constants: C, EventRegistry, Flow, GameState, Client } = ES;

Hooks.callAll("ready");
await GameState.refresh();

check("registry: the built-in actions are all registered",
  ["showText", "setMovement", "wait", "condition", "endEvent", "eraseEvent", "setSwitch", "setVariable", "showChoices"]
    .every(t => EventRegistry.has(t)));
check("registry: registering makes a type known to the constants (no second list to edit)",
  C.isKnownEventType("showChoices") && C.EVENT_TYPE_LABELS.showChoices === "Show Choices");
check("registry: a new action did not replace Show Text",
  EventRegistry.peek("showText").label === "Show Text" && EventRegistry.peek("wait").label === "Wait");
check("registry: an unknown type is not Show Text", !EventRegistry.has("nope") && EventRegistry.has(""));

// Run an event the way event-executeCore.js does.
let eventSeq = 0;
async function runEvent(rawRows, { sourceId = `tile${++eventSeq}`, during = null } = {}) {
  const rows = EventRegistry.normalizeRows(rawRows);
  Flow.begin(sourceId, "scene1", { flags: {} });

  const runList = (list) => Logic.runRows(list, {
    aborted: () => Flow.isAborted(sourceId),
    isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,
    execute: (row) => EventRegistry.executeRow(row, { sceneId: "scene1", tileId: sourceId, runRows: runList })
  });

  const running = runList(rows);
  if (during) await during(sourceId);
  const outcome = await running;
  Flow.end(sourceId);
  Hooks.callAll("oniEventExecuteDone", { sceneId: "scene1", sourceId });
  return outcome;
}

const text = (t) => ({ type: "showText", text: t });
const quiet = async (fn) => { console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = realLog; console.warn = realLog; } };

// --- Switches, variables, conditions ---------------------------------------
await quiet(async () => {
  said.length = 0;
  await runEvent([
    { type: "condition", condition: { kind: "switch", name: "Boss Down", want: "on" }, thenRows: [text("after")], elseRows: [text("before")] },
    { type: "setSwitch", scope: "story", name: "boss_down", value: "on" },
    { type: "condition", condition: { kind: "switch", name: "BOSS DOWN", want: "on" }, thenRows: [text("after")], elseRows: [text("before")] }
  ]);
});
check("condition + Set Switch: Else before the switch, Then after", said.join(",") === "before,after", said.join(","));

await quiet(async () => {
  said.length = 0;
  await runEvent([
    { type: "condition", hasElse: false, condition: { kind: "switch", name: "Never Set", want: "on" }, thenRows: [text("then")], elseRows: [text("hidden else")] },
    { type: "condition", combine: "any", condition: { kind: "switch", name: "Never Set", want: "on" }, moreConditions: [{ kind: "switch", name: "Boss Down", want: "on" }], thenRows: [text("any")], elseRows: [text("no")] },
    text("after")
  ]);
});
check("condition: Else switched off runs nothing; 'any of' passes on its second check", said.join(",") === "any,after", said.join(","));
check("Set Switch: a new switch is added to the party sheet as a table row",
  party.system.props.global_switch_table[0]?.global_switch_name === "boss_down"
  && party.system.props.global_switch_table[0]?.global_switch_boolean === "on"
  && party.system.props.global_switch_table[0]?.$deleted === false);

await quiet(() => runEvent([{ type: "setSwitch", scope: "story", name: "Boss Down", value: "toggle" }]));
check("Set Switch: toggle updates the same row, whatever the spelling",
  Object.keys(party.system.props.global_switch_table).length === 1
  && party.system.props.global_switch_table[0].global_switch_boolean === "off" && !GameState.getSwitch("boss down"));

await quiet(() => runEvent([
  { type: "setVariable", name: "festival_score", op: "add", value: 5 },
  { type: "setVariable", name: "New Counter", op: "sub", value: 3 }
]));
check("Set Variable: adds to the existing row found by loose name",
  GameState.getVariable("Festival Score") === 30 && Object.keys(party.system.props.global_variable_table).length === 2);
check("Set Variable: a new variable starts from 0", GameState.getVariable("new counter") === -3);

await quiet(() => runEvent([{ type: "setVariable", name: "dice", op: "random", value: 3, max: 3 }]));
check("Set Variable: random stays in range", GameState.getVariable("dice") === 3);

// --- End Event, failures -----------------------------------------------------
await quiet(async () => {
  said.length = 0;
  const out = await runEvent([
    text("one"),
    { type: "condition", condition: { kind: "variable", name: "festival score", op: ">", value: 10 }, thenRows: [text("two"), { type: "endEvent" }, text("never")], elseRows: [] },
    text("never")
  ]);
  check("End Event inside a branch ends the whole event", out.ok && out.stop === true && said.join(",") === "one,two", said.join(","));
});

await quiet(async () => {
  said.length = 0;
  const out = await runEvent([{ type: "fromAnotherScript" }, { type: "setSwitch", scope: "story", name: "" }, text("still here")]);
  check("an unknown action and a failed action are passed over", out.ok && said.join(",") === "still here");

  said.length = 0;
  const bad = await runEvent([text("FAIL"), text("never")]);
  check("a failed line of text still ends the event", !bad.ok && said.join(",") === "FAIL");
});

// --- This event's own memory ------------------------------------------------
await quiet(async () => {
  await runEvent([{ type: "setSwitch", scope: "self", slot: "C", value: "on" }], { sourceId: "chest" });
  await GameState.markRun("scene1", "chest");
});
{
  const reader = GameState.readerFor("scene1", "chest");
  check("event memory: own switch and run count are per event",
    reader.self("C") === true && reader.self("A") === false && reader.runs() === 1
    && GameState.readerFor("scene1", "otherTile").runs() === 0
    && GameState.readerFor("scene2", "chest").runs() === 0);
  check("once only: available before, not after", !Logic.eventAvailable({ onceOnly: true }, reader)
    && Logic.eventAvailable({ onceOnly: true }, GameState.readerFor("scene1", "otherTile")));

  await quiet(() => runEvent([{ type: "eraseEvent" }], { sourceId: "pickup" }));
  check("Erase Event: the event is no longer available", !Logic.eventAvailable({}, GameState.readerFor("scene1", "pickup")));

  await GameState.resetEvent("scene1", "pickup");
  check("reset memory: it is available again", Logic.eventAvailable({}, GameState.readerFor("scene1", "pickup")));
}

// --- Snapshot / restore (the pre-push clean-up) ------------------------------
{
  const snap = GameState.snapshot();
  await quiet(async () => {
    await GameState.setSwitch("made in a play-test", true);
    await GameState.setVariable("Festival Score", "set", 9999);
    await GameState.markRun("scene9", "tile9");
  });
  const changed = GameState.getSwitch("made in a play-test") && GameState.getVariable("festival score") === 9999;
  await GameState.restore(snap);
  check("snapshot / restore: play-test progress is gone, earlier progress is back",
    changed && !GameState.switchNames().includes("made in a play-test")
    && GameState.getVariable("festival score") === 30
    && GameState.getMemory("scene9", "tile9").runs === 0
    && GameState.getMemory("scene1", "chest").runs === 1);
}

// --- Wait and ending early ---------------------------------------------------
{
  const startedAt = Date.now();
  await quiet(() => runEvent([{ type: "wait", seconds: 0.15 }]));
  check("Wait: waits", Date.now() - startedAt >= 140, `${Date.now() - startedAt} ms`);

  said.length = 0;
  const t0 = Date.now();
  const out = await quiet(() => runEvent([{ type: "wait", seconds: 30 }, text("never")], {
    during: async (id) => { await sleep(30); Flow.abort(id); }
  }));
  check("ending an event cuts a Wait short and runs nothing after it",
    out.aborted === true && Date.now() - t0 < 2000 && said.length === 0);
}

// --- Choices -----------------------------------------------------------------
const choice = (extra = {}) => ({
  type: "showChoices",
  prompt: "Open the chest? ({var:Festival Score})",
  options: [
    { label: "Yes", rows: [text("opened")] },
    { label: "No", cancel: true, rows: [text("left it")] }
  ],
  ...extra
});

// What the GM tells every client, captured from the one channel they all use.
const sent = [];
for (const kind of ["choice.open", "choice.highlight", "choice.roleplay", "choice.close"]) {
  Client.register(kind, (data, info) => { sent.push({ kind, data, sourceId: info.sourceId }); });
}
// A request from another client, as the GM running the event receives it.
const ask = (userId, data) => Flow.state.requestHandlers.get("choice")(data, userId);

// A fresh menu takes no answer for a moment (see pickGuardMs). Checked once
// here, then switched off so the other checks need not wait it out.
ES.RowsChoices.settings.pickGuardMs = 150;
await quiet(async () => {
  said.length = 0;
  await runEvent([choice()], {
    during: async (sourceId) => {
      await sleep(10);
      await ask("p1", { sourceId, op: "pick", index: 0 });
      await ask("p1", { sourceId, op: "cancel" });
      await sleep(20);
      check("choices: a press in the first moment after the menu opens picks nothing", said.length === 0);
      await ask("p1", { sourceId, op: "move", index: 1 });
      await sleep(180);
      await ask("p1", { sourceId, op: "pick", index: 1 });
    }
  });
  check("choices: after that moment the pick is taken", said.join(",") === "left it", said.join(","));
});
ES.RowsChoices.settings.pickGuardMs = 0;

await quiet(async () => {
  said.length = 0; sent.length = 0;
  const out = await runEvent([choice(), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      const open = sent.find(m => m.kind === "choice.open");
      check("choices: the menu opens with the question, the answers and the roleplay answer",
        open?.data.menu.options.length === 2 && open.data.menu.roleplay === true
        && open.data.menu.prompt === "Open the chest? (30)", JSON.stringify(open?.data.menu.prompt));

      await ask("p2", { sourceId, op: "pick", index: 0 });
      await sleep(10);
      check("choices: a player who is not the main controller cannot choose", said.length === 0);

      await ask("p1", { sourceId, op: "move", index: 1 });
      check("choices: the controller's highlight is told to everyone", sent.some(m => m.kind === "choice.highlight" && m.data.index === 1));

      await ask("p1", { sourceId, op: "pick", index: 0 });
    }
  });
  check("choices: the picked answer's events run, then the event carries on", out.ok && said.join(",") === "opened,after", said.join(","));
  check("choices: the menu is closed for everyone", sent.some(m => m.kind === "choice.close" && m.data.index === 0));
});

await quiet(async () => {
  said.length = 0;
  await runEvent([choice()], { during: async (sourceId) => { await sleep(10); await ask("p1", { sourceId, op: "cancel" }); } });
  check("choices: Cancel takes the answer marked for it", said.join(",") === "left it", said.join(","));

  said.length = 0;
  await runEvent([choice({ options: [{ label: "A", rows: [text("a")] }, { label: "B", rows: [text("b")] }] }), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      await ask("p1", { sourceId, op: "cancel" });
      await sleep(10);
      check("choices: Cancel does nothing when no answer is marked for it", said.length === 0);
      await ask("p1", { sourceId, op: "pick", index: 1 });
    }
  });
  check("choices: second answer runs its own events", said.join(",") === "b,after", said.join(","));
});

await quiet(async () => {
  said.length = 0; sent.length = 0;
  let optionId = null;
  await runEvent([choice(), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      optionId = sent.find(m => m.kind === "choice.open").data.menu.options[1].id;

      await ask("p1", { sourceId, op: "pick", index: 2 });   // the roleplay answer
      check("roleplay: picking it tells everyone, and picks no branch",
        sent.some(m => m.kind === "choice.roleplay") && said.length === 0);

      await ask("p1", { sourceId, op: "pick", index: 0 });
      await ask("p1", { sourceId, op: "resolve", how: "option", optionId });
      await sleep(10);
      check("roleplay: players can no longer pick, and cannot resolve", said.length === 0);

      await ask("gm1", { sourceId, op: "resolve", how: "option", optionId });
    }
  });
  check("roleplay: the GM resolves it as a written answer", said.join(",") === "left it,after", said.join(","));
});

await quiet(async () => {
  said.length = 0;
  const out = await runEvent([choice(), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      await ask("p1", { sourceId, op: "pick", index: 2 });
      await ask("gm1", { sourceId, op: "resolve", how: "none" });
    }
  });
  check("roleplay: the GM can resolve it with no branch, and the event carries on", out.ok && said.join(",") === "after", said.join(","));

  said.length = 0;
  const direct = await runEvent([choice(), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      const id = sent.filter(m => m.kind === "choice.open").at(-1).data.menu.options[0].id;
      await ask("gm1", { sourceId, op: "resolve", how: "option", optionId: id });
    }
  });
  check("choices: the GM can take an answer directly, with no roleplay first", direct.ok && said.join(",") === "opened,after", said.join(","));

  said.length = 0; sent.length = 0;
  const ended = await runEvent([choice(), text("never")], {
    during: async (sourceId) => { await sleep(10); await ask("p1", { sourceId, op: "pick", index: 2 }); Flow.abort(sourceId); }
  });
  check("roleplay: ending the event closes the menu and runs nothing more",
    ended.aborted === true && said.length === 0 && sent.some(m => m.kind === "choice.close"));
});

// --- Party votes and passing the choice ----------------------------------------
// The party: p1 (main controller, Hina), p2 (Keren), p3 (Blanche); p9 is online but
// outside the party; s1 is a spectator. Read from CampSystem.Party as the game does.
{
  for (const id of ["p1", "p2"]) users.get(id).active = true;
  users.set("p3", { id: "p3", isGM: false, active: true });
  users.set("p9", { id: "p9", isGM: false, active: true });
  users.set("s1", { id: "s1", isGM: false, active: true, spectator: true });
  globalThis.FUCompanion.api.Spectator = { isSpectator: (u = game.user) => !!u?.spectator };
  globalThis.CampSystem = {
    Party: {
      resolve: async () => [
        { actor: { name: "Hina", img: "hina.webp" }, actorId: "m1", userId: "p1" },
        { actor: { name: "Keren", img: "keren.webp" }, actorId: "m2", userId: "p2" },
        { actor: { name: "Blanche", img: "blanche.webp" }, actorId: "m3", userId: "p3" },
        { actor: { name: "Zarg", img: "zarg.webp" }, actorId: "m4", userId: "s1" }
      ]
    }
  };
  for (const kind of ["choice.votes", "choice.chooser"]) {
    Client.register(kind, (data, info) => { sent.push({ kind, data, sourceId: info.sourceId }); });
  }
  const lastOf = (kind) => sent.filter(m => m.kind === kind).at(-1)?.data;

  await quiet(async () => {
    said.length = 0; sent.length = 0;
    const out = await runEvent([choice(), text("after")], {
      during: async (sourceId) => {
        await sleep(10);
        const open = sent.find(m => m.kind === "choice.open")?.data;
        check("votes: the menu opens with the party's players, names and portraits, and the controller",
          open?.controllerId === "p1" && open.roster.map(r => `${r.userId}:${r.name}:${r.img}`).join(",") === "p1:Hina:hina.webp,p2:Keren:keren.webp,p3:Blanche:blanche.webp,s1:Zarg:zarg.webp"
          && open.chooserId === null && Object.keys(open.votes).length === 0);

        await ask("p2", { sourceId, op: "vote", index: 1 });
        await ask("p3", { sourceId, op: "vote", index: 1 });
        check("votes: party members who are not choosing lean, in the order they pressed",
          JSON.stringify(lastOf("choice.votes")) === JSON.stringify({ votes: { p2: 1, p3: 1 }, order: ["p2", "p3"] }));
        await ask("p2", { sourceId, op: "vote", index: 0 });
        check("votes: leaning again moves the vote and puts it last",
          lastOf("choice.votes")?.votes?.p2 === 0 && lastOf("choice.votes").votes.p3 === 1 && lastOf("choice.votes").order.join(",") === "p3,p2");
        await ask("p3", { sourceId, op: "vote", index: null });
        check("votes: a vote can be taken back", JSON.stringify(lastOf("choice.votes")?.votes) === JSON.stringify({ p2: 0 }));

        await ask("p9", { sourceId, op: "vote", index: 1 });
        await ask("s1", { sourceId, op: "vote", index: 1 });
        await ask("gm1", { sourceId, op: "vote", index: 1 });
        await ask("p1", { sourceId, op: "vote", index: 1 });
        await ask("p2", { sourceId, op: "vote", index: 7 });
        check("votes: outsiders, spectators, the GM and the one choosing never lean; a bad answer is refused",
          JSON.stringify(lastOf("choice.votes")?.votes) === JSON.stringify({ p2: 0 }));

        await ask("p2", { sourceId, op: "pick", index: 0 });
        await sleep(10);
        check("votes: a voter's press never picks", said.length === 0);

        await ask("p2", { sourceId, op: "pass", userId: "p3" });
        check("pass: only the one choosing (or the GM) can pass", !sent.some(m => m.kind === "choice.chooser"));
        await ask("p1", { sourceId, op: "pass", userId: "p9" });
        await ask("p1", { sourceId, op: "pass", userId: "s1" });
        check("pass: never to someone outside the party or a spectator", !sent.some(m => m.kind === "choice.chooser"));

        await ask("p1", { sourceId, op: "pass", userId: "p2" });
        const passed = lastOf("choice.chooser");
        check("pass: the choice goes to the member, marked who passed it, and their own vote is dropped",
          passed?.chooserId === "p2" && passed.passedBy === "p1" && !("p2" in passed.votes) && passed.controllerId === "p1");

        await ask("p1", { sourceId, op: "move", index: 1 });
        await ask("p1", { sourceId, op: "pick", index: 1 });
        await sleep(10);
        check("pass: the controller no longer picks; they can lean instead",
          said.length === 0 && !sent.some(m => m.kind === "choice.highlight" && m.data.index === 1));
        await ask("p1", { sourceId, op: "vote", index: 1 });
        check("pass: the controller's vote counts while the choice is passed", lastOf("choice.votes")?.votes?.p1 === 1);

        await ask("p2", { sourceId, op: "pass", userId: "p3" });
        check("pass: the new chooser can pass it on", lastOf("choice.chooser")?.chooserId === "p3" && lastOf("choice.chooser").passedBy === "p2");

        Hooks.callAll("userConnected", users.get("p3"), false);
        check("pass: the member holding it drops out, it goes back to the controller",
          lastOf("choice.chooser")?.chooserId === null && lastOf("choice.chooser").passedBy === null);
        await ask("p1", { sourceId, op: "vote", index: 1 });
        check("pass: back with the controller, their vote is gone and they cannot lean",
          !("p1" in (lastOf("choice.chooser")?.votes ?? {})) && !("p1" in (lastOf("choice.votes")?.votes ?? {})));

        await ask("gm1", { sourceId, op: "pass", userId: "p2" });
        check("pass: the GM can hand it to a member", lastOf("choice.chooser")?.chooserId === "p2" && lastOf("choice.chooser").passedBy === "gm1");
        await ask("p2", { sourceId, op: "pick", index: 0 });
      }
    });
    check("pass: the member it was passed to picks, and that answer runs", out.ok && said.join(",") === "opened,after", said.join(","));
  });

  // A roleplay ends the pass and clears the votes.
  await quiet(async () => {
    said.length = 0; sent.length = 0;
    await runEvent([choice()], {
      during: async (sourceId) => {
        await sleep(10);
        await ask("p2", { sourceId, op: "vote", index: 0 });
        await ask("p1", { sourceId, op: "pass", userId: "p3" });
        await ask("p3", { sourceId, op: "pick", index: 2 });
        await ask("p2", { sourceId, op: "vote", index: 1 });
        await ask("p3", { sourceId, op: "pass", userId: "p2" });
        check("roleplay: no more votes or passes once the table is roleplaying",
          sent.some(m => m.kind === "choice.roleplay") && lastOf("choice.votes")?.votes?.p2 === 0 && lastOf("choice.chooser")?.chooserId === "p3"
          && sent.filter(m => m.kind === "choice.votes").length === 1 && sent.filter(m => m.kind === "choice.chooser").length === 1);
        await ask("gm1", { sourceId, op: "resolve", how: "none" });
      }
    });
  });

  // Confirm (Yes / No) gets votes too.
  await quiet(async () => {
    said.length = 0; sent.length = 0;
    await runEvent([{ type: "confirm", text: "Go?", yesRows: [text("went")], noRows: [text("stayed")] }], {
      during: async (sourceId) => {
        await sleep(10);
        await ask("p2", { sourceId, op: "vote", index: 1 });
        check("confirm: party members lean on Yes / No too", lastOf("choice.votes")?.votes?.p2 === 1);
        await ask("p1", { sourceId, op: "pick", index: 0 });
      }
    });
    check("confirm: the controller still answers", said.join(",") === "went", said.join(","));
  });

  // No party read (no CampSystem): nobody votes; the menu works as before.
  const camp = globalThis.CampSystem;
  delete globalThis.CampSystem;
  await quiet(async () => {
    said.length = 0; sent.length = 0;
    await runEvent([choice()], {
      during: async (sourceId) => {
        await sleep(10);
        await ask("p2", { sourceId, op: "vote", index: 0 });
        check("votes: with no party to read, nobody leans", Object.keys(lastOf("choice.votes")?.votes ?? {}).length === 0);
        await ask("p1", { sourceId, op: "pick", index: 0 });
      }
    });
    check("votes: with no party to read, the controller still picks", said.join(",") === "opened", said.join(","));
  });
  globalThis.CampSystem = camp;

  delete globalThis.CampSystem;
  delete globalThis.FUCompanion.api.Spectator;
  for (const id of ["p3", "p9", "s1"]) users.delete(id);
}

// --- Confirm (Yes / No in the teleporter's box) ---------------------------------
const confirm = () => ({ type: "confirm", text: "Go to <b>Fafnir Castle - Entrance</b>?", yesRows: [text("went")], noRows: [text("stayed")] });
await quiet(async () => {
  said.length = 0; sent.length = 0;
  const out = await runEvent([confirm(), text("after")], {
    during: async (sourceId) => {
      await sleep(10);
      const open = sent.find(m => m.kind === "choice.open");
      check("confirm: opens in the teleporter look with Yes / No and no roleplay answer",
        open?.data.menu.look === "confirm" && open.data.menu.roleplay === false
        && open.data.menu.options.map(o => o.label).join("/") === "Yes/No" && open.data.menu.prompt === "Go to <b>Fafnir Castle - Entrance</b>?");
      await ask("p1", { sourceId, op: "pick", index: 0 });
    }
  });
  check("confirm: Yes runs the Yes list, then the event carries on", out.ok && said.join(",") === "went,after", said.join(","));

  said.length = 0;
  await runEvent([confirm(), text("after")], { during: async (sourceId) => { await sleep(10); await ask("p1", { sourceId, op: "cancel" }); } });
  check("confirm: Cancel answers No", said.join(",") === "stayed,after", said.join(","));

  said.length = 0;
  await runEvent([confirm()], { during: async (sourceId) => { await sleep(10); await ask("p2", { sourceId, op: "pick", index: 0 }); await sleep(10); check("confirm: only the main controller answers", said.length === 0); await ask("gm1", { sourceId, op: "resolve", how: "option", optionId: "no" }); } });
  check("confirm: the GM can answer for them", said.join(",") === "stayed", said.join(","));
});
check("confirm: the bold name is split out for the teleporter box",
  JSON.stringify(ES.RowsChoices.confirmParts("Go to <b>Fafnir Castle - Entrance</b>?")) === JSON.stringify(["Go to ", "Fafnir Castle - Entrance", "?"])
  && ES.RowsChoices.confirmParts("Leave?") === "Leave?");
check("confirm: a new row has a question, Yes and No lists",
  (r => r.text.includes("<b>") && Array.isArray(r.yesRows) && Array.isArray(r.noRows))(EventRegistry.makeDefaultRow("confirm")));

{
  const row = EventRegistry.normalizeRows([{ type: "showChoices", options: [{ label: "only" }, { cancel: true }, { cancel: true }, {}, {}, {}, {}, {}] }])[0];
  check("choices: at most six answers, each with an id and its own list",
    row.options.length === 6 && row.options.every(o => o.id && Array.isArray(o.rows)));
  check("choices: only one answer stands for Cancel", row.options.filter(o => o.cancel).length === 1);
  check("choices: fewer than two answers are padded to two",
    EventRegistry.normalizeRows([{ type: "showChoices", options: [] }])[0].options.length === 2);
  check("choices: a new row has two answers and the roleplay answer on",
    EventRegistry.makeDefaultRow("showChoices").options.length === 2 && EventRegistry.makeDefaultRow("showChoices").roleplay === true);
}

// --- Run Check ---------------------------------------------------------------
// The Check Requester is replaced by a stand-in that records who was asked to
// roll and answers with the results the test sets up.
{
  const asked = [];
  let nextResults = [];
  let nextGroup = null;
  globalThis.ONI = globalThis.ONI ?? {};
  globalThis.ONI.CheckRequester = {
    request: async (actors, opts) => {
      asked.push({ kind: "check", names: actors.map(a => a.name), opts });
      return actors.map((a, i) => ({ actorUuid: a.uuid, actorName: a.name, ...(nextResults[i] ?? { pass: false }) }));
    }
  };
  globalThis.ONI.GroupCheck = {
    request: async (opts) => { asked.push({ kind: "group", uuids: opts.allActorUuids, opts }); return nextGroup; }
  };

  const check = (extra = {}) => ({
    type: "runCheck", label: "Force the door", attrA: "MIG", attrB: "MIG", dl: 12,
    successRows: [text("success")], failureRows: [text("failure")],
    ...extra
  });
  const PASS = { pass: true }, FAIL = { pass: false };
  const CRIT = { pass: true, isCrit: true }, FUMBLE = { pass: false, isFumble: true };

  // Like runEvent, with the user who pressed the prompt.
  const runAs = async (requesterId, rows, opts = {}) => {
    const sourceId = `check${++eventSeq}`;
    const normalized = EventRegistry.normalizeRows(rows);
    Flow.begin(sourceId, "scene1", { flags: {} });
    const runList = (list) => Logic.runRows(list, {
      aborted: () => Flow.isAborted(sourceId),
      isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,
      execute: (row) => EventRegistry.executeRow(row, { sceneId: "scene1", tileId: sourceId, requesterId, runRows: runList })
    });
    const running = runList(normalized);
    if (opts.during) await opts.during(sourceId);
    const out = await running;
    Flow.end(sourceId);
    Hooks.callAll("oniEventExecuteDone", { sceneId: "scene1", sourceId });
    return out;
  };

  await quiet(async () => {
    // Who rolls.
    asked.length = 0; said.length = 0; nextResults = [PASS];
    await runAs("p2", [check()]);
    verify("Run Check: by default the roller is the character of the player who interacted", asked[0]?.names.join() === "Keren", asked[0]?.names.join());
    verify("Run Check: the check asked for is the one written",
      asked[0].opts.attrA === "MIG" && asked[0].opts.dl === 12 && asked[0].opts.label === "Force the door" && asked[0].opts.hiddenDl === true);
    verify("Run Check: a pass runs Success", said.join() === "success");
    verify("Run Check: no action tag by default, so no gear bonus is looked up",
      Array.isArray(asked[0].opts.checkBuffActions) && asked[0].opts.checkBuffActions.length === 0);

    asked.length = 0; nextResults = [PASS];
    await runAs("p2", [check({ action: "stealth" })]);
    verify("Run Check: 'Counts as' Stealth is sent to the roller like Request Check's tag",
      asked[0]?.opts.checkBuffActions?.join() === "stealth", JSON.stringify(asked[0]?.opts.checkBuffActions));
    asked.length = 0; nextResults = [PASS];
    await runAs("p2", [check({ action: "flying" })]);
    verify("Run Check: an unknown action tag is dropped", asked[0]?.opts.checkBuffActions?.length === 0);
    asked.length = 0; nextGroup = { leaderPass: true, helpers: [] };
    await runAs("p1", [check({ action: "stealth", combine: "group", targets: [{ kind: "party" }] })]);
    verify("Run Check: a Group Check passes the tag too", asked[0]?.kind === "group" && asked[0]?.opts.checkBuffActions?.join() === "stealth", asked[0]?.kind);
    nextGroup = null;

    asked.length = 0; said.length = 0; nextResults = [FAIL];
    await runAs("gm1", [check()]);
    verify("Run Check: when the GM interacted, the main controller's character rolls (p1 holds the controller)", asked[0]?.names.join() === "Hina", asked[0]?.names.join());
    verify("Run Check: a fail runs Failure", said.join() === "failure");

    asked.length = 0; nextResults = [PASS, PASS, PASS, PASS];
    await runAs("p1", [check({ targets: [{ kind: "party" }, { kind: "controller" }, { kind: "member", slot: 2 }] })]);
    verify("Run Check: whole party, and a character named twice rolls once", asked[0]?.names.join() === "Hina,Keren,Blanche,Zarg", asked[0]?.names.join());

    asked.length = 0; nextResults = [PASS, PASS];
    await runAs("p1", [check({ targets: [{ kind: "member", slot: 4 }, { kind: "name", name: "otto" }, { kind: "name", name: "nobody at all" }] })]);
    verify("Run Check: a slot and a character by name; a name that matches nobody is left out", asked[0]?.names.join() === "Zarg,Otto", asked[0]?.names.join());

    // Several rollers.
    said.length = 0; nextResults = [PASS, FAIL];
    await runAs("p1", [check({ targets: [{ kind: "member", slot: 1 }, { kind: "member", slot: 2 }], combine: "all" })]);
    said.push("|"); nextResults = [PASS, FAIL];
    await runAs("p1", [check({ targets: [{ kind: "member", slot: 1 }, { kind: "member", slot: 2 }], combine: "any" })]);
    verify("Run Check: 'everyone must succeed' fails on one failure, 'one is enough' passes", said.join("") === "failure|success", said.join(""));

    asked.length = 0; said.length = 0;
    nextGroup = { leaderPass: true, leaderResult: PASS, helperResults: [PASS, FAIL], bonus: 1 };
    await runAs("p1", [check({ targets: [{ kind: "party" }], combine: "group", storeVar: "door_successes" })]);
    verify("Run Check: a Group Check goes to the group orchestrator with every roller, and its leader decides",
      asked[0]?.kind === "group" && asked[0].uuids.length === 4 && asked[0].opts.leaderDl === 12 && said.join() === "success");
    verify("Run Check: the number of successes is stored (1 helper + the leader)", GameState.getVariable("door_successes") === 2);
    verify("Run Check: Group Check helpers roll against DL 10 (Fabula Ultima), the row's DL is the leader's",
      asked[0]?.opts.helperDl === 10 && asked[0]?.opts.leaderDl === 12);
    verify("Run Check: by default the players choose the leader", asked[0]?.opts.leaderUuid === null);

    asked.length = 0; said.length = 0;
    nextGroup = { leaderPass: false, leaderResult: FAIL, helperResults: [], bonus: 0 };
    await runAs("p1", [check({ label: "", targets: [{ kind: "party" }], combine: "group", groupLeader: "controller" })]);
    verify("Run Check: 'main controller leads' presets the controller's character as leader",
      typeof asked[0]?.opts.leaderUuid === "string" && asked[0].uuids.includes(asked[0].opts.leaderUuid) && said.join() === "failure",
      String(asked[0]?.opts.leaderUuid));
    verify("Run Check: a Group Check with no label is just 'Group Check'", asked[0]?.opts.label === "");

    asked.length = 0; said.length = 0; nextGroup = null;
    const closed = await runAs("p1", [check({ targets: [{ kind: "party" }], combine: "group" }), text("after")]);
    verify("Run Check: a Group Check closed without a roll runs neither list, and the event carries on", closed.ok && said.join() === "after", said.join());

    asked.length = 0; nextResults = [PASS];
    await runAs("p1", [check({ targets: [{ kind: "member", slot: 3 }], combine: "group" })]);
    verify("Run Check: a Group Check with one roller is an ordinary check", asked[0]?.kind === "check");

    // Critical and fumble.
    const special = { useSpecial: true, critRows: [text("crit")], fumbleRows: [text("fumble")] };
    said.length = 0;
    nextResults = [CRIT]; await runAs("p1", [check(special)]);
    nextResults = [FUMBLE]; await runAs("p1", [check(special)]);
    nextResults = [CRIT]; await runAs("p1", [check()]);
    nextResults = [FUMBLE]; await runAs("p1", [check()]);
    nextResults = [CRIT]; await runAs("p1", [check({ useSpecial: true })]);
    verify("Run Check: critical and fumble have their own lists only when turned on and filled in",
      said.join() === "crit,fumble,success,failure,success", said.join());

    said.length = 0; nextResults = [{ pass: false, isCrit: true }];
    await runAs("p1", [check()]);
    verify("Run Check: a critical succeeds even under the difficulty", said.join() === "success");

    // Nobody to roll, and the table picking.
    said.length = 0; asked.length = 0;
    const none = await runAs("p1", [check({ targets: [{ kind: "name", name: "nobody at all" }] }), text("after")]);
    verify("Run Check: with nobody to roll it is passed over and the event carries on", none.ok && asked.length === 0 && said.join() === "after");

    said.length = 0; asked.length = 0; sent.length = 0; nextResults = [PASS];
    await runAs("p1", [check({ targets: [{ kind: "pick" }] })], {
      during: async (sourceId) => {
        await sleep(10);
        const open = sent.find(m => m.kind === "choice.open");
        verify("Run Check: 'the table picks one' opens a menu of the party, with no roleplay answer",
          open?.data.menu.options.map(o => o.label).join() === "Hina,Keren,Blanche,Zarg" && open.data.menu.roleplay === false
          && open.data.menu.prompt === "Force the door: who attempts it?");
        await ask("p1", { sourceId, op: "pick", index: 2 });
      }
    });
    verify("Run Check: the picked character rolls", asked[0]?.names.join() === "Blanche" && said.join() === "success", asked[0]?.names.join());
  });

  const R = ES.RowsCheck;
  verify("Run Check: reading results — a crit among successes is a crit, a fumble among failures is a fumble",
    R.readIndividual([PASS, CRIT], "all").special === "crit" && R.readIndividual([FAIL, FUMBLE], "all").special === "fumble"
    && R.readIndividual([PASS, FUMBLE], "any").special === null && R.readIndividual([PASS, FUMBLE], "any").success === true
    && R.readIndividual([], "all").success === false);

  const miss = R.splitIndividual([
    { actorUuid: "A", pass: true, total: 14 },
    { actorUuid: "B", pass: false, total: 10 },
    { actorUuid: "C", pass: false, total: 12 },
    { actorUuid: "D", pass: false, isFumble: true, total: 2 },
    { actorUuid: "E", pass: false }
  ], 13).miss;
  verify("Run Check: a failure records how far it missed (fumble = 99, no total = 1)",
    miss.A === undefined && miss.B === 3 && miss.C === 1 && miss.D === 99 && miss.E === 1, JSON.stringify(miss));

  const row = EventRegistry.normalizeRows([{ type: "runCheck", attrA: "nonsense", targets: [{ kind: "nonsense" }], dl: "x" }])[0];
  verify("Run Check: a damaged row is repaired to a usable default",
    row.attrA === "DEX" && row.dl === 10 && row.targets.length === 1 && row.targets[0].kind === "controller"
    && [row.successRows, row.failureRows, row.critRows, row.fumbleRows].every(Array.isArray));
}

// --- Floating Text -----------------------------------------------------------
// The dialogue system is replaced by a stand-in that records each line shown
// and each time the floating text is cleared.
{
  const log = [];
  let floating = 0;
  globalThis.FU = {
    Dialog: {
      showFloating: async (opts) => {
        log.push({ show: opts.text, opts });
        floating += 1;
        return { bubbleId: `float${log.length}`, finished: Promise.resolve() };
      }
    },
    DialogUI: {
      renderFloat: () => {},
      isFloating: () => floating > 0,
      clearFloating: () => { log.push({ clear: true }); floating = 0; },
      FLOAT_FADE_OUT_MS: 1,
      control: () => {}, isShowing: () => false, isDone: () => true
    }
  };

  const float = (t, extra = {}) => ({ type: "floatingText", text: t, ...extra });
  const trace = () => log.map(e => (e.clear ? "CLEAR" : e.show)).join(" > ");

  // runEvent, passing each row the type of the row after it, as the executor does.
  const runFloat = async (rows, { sourceDoc = null, locked = true } = {}) => {
    const sourceId = `float${++eventSeq}`;
    const normalized = EventRegistry.normalizeRows(rows);
    Flow.begin(sourceId, "scene1", { flags: { "oni-event-system": { lockMovement: locked } } });
    const runList = (list) => Logic.runRows(list, {
      aborted: () => Flow.isAborted(sourceId),
      isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,
      execute: (row, index, total, next) => EventRegistry.executeRow(row, {
        sceneId: "scene1", tileId: sourceId, sourceDoc, nextRowType: next?.type ?? null, runRows: runList
      })
    });
    const out = await runList(normalized);
    Flow.end(sourceId);
    return out;
  };

  await quiet(async () => {
    log.length = 0; said.length = 0;
    await runFloat([float("one"), float("two"), text("spoken"), float("three")]);
    verify("Floating Text: lines that follow one another stay; the passage is cleared once, when another kind of row comes next",
      trace() === "one > two > CLEAR > three > CLEAR" && said.join() === "spoken", trace());

    log.length = 0;
    await runFloat([float("a"), { type: "condition", condition: { kind: "none" }, thenRows: [float("b"), float("c")], elseRows: [] }]);
    verify("Floating Text: a passage inside a branch is cleared at the end of that branch", trace() === "a > CLEAR > b > c > CLEAR", trace());

    log.length = 0;
    await runFloat([float("Score {var:Festival Score}", { startFresh: true })]);
    verify("Floating Text: variables are printed, and 'start fresh' is passed on",
      log[0].show === "Score 30" && log[0].opts.startFresh === true, log[0].show);

    log.length = 0;
    await runFloat([float("   ")]);
    verify("Floating Text: an empty line shows nothing", !log.some(e => e.show));

    // Waiting for a press, or not.
    log.length = 0;
    await runFloat([float("locked")], { locked: true });
    await runFloat([float("free")], { locked: false });
    await runFloat([float("timed", { autoSeconds: 2.5 })], { locked: true });
    const [locked, free, timed] = log.filter(e => e.show).map(e => e.opts);
    verify("Floating Text: in a locked event a line waits for a press; in a free one it does not",
      locked.waitForInput === true && free.waitForInput === false && locked.controlled === true);
    verify("Floating Text: 'advance by itself' holds for that long and does not wait for a press",
      timed.waitForInput === false && timed.holdMs === 2500 && locked.holdMs === null);

    // Where it goes.
    log.length = 0;
    await runFloat([float("auto"), float("bottom", { place: "bc", nudgeX: 40, nudgeY: -20 }), float("here", { place: "source" })],
      { sourceDoc: { documentName: "Tile", id: "tileX" } });
    const [auto, bottom, here] = log.filter(e => e.show).map(e => e.opts);
    verify("Floating Text: Auto is the upper centre of the screen, with no nudge", auto.anchor === "tc" && auto.nudge === null && !auto.target);
    verify("Floating Text: a screen place and its nudge are passed on", bottom.anchor === "bc" && bottom.nudge.x === 40 && bottom.nudge.y === -20);
    verify("Floating Text: 'beside this event' attaches the line to the event's own tile", here.target?.kind === "tile" && here.target.id === "tileX");
  });

  const row = EventRegistry.normalizeRows([{ type: "floatingText", place: "nonsense", autoSeconds: 999, nudgeX: "x" }])[0];
  verify("Floating Text: a damaged row is repaired to a usable default", row.place === "auto" && row.autoSeconds === 60 && row.nudgeX === 0 && row.text === "");

  // The executor hands each row the one that follows it.
  const seen = [];
  await Logic.runRows([{ id: 1 }, { id: 2 }], { execute: async (r, i, total, next) => { seen.push(next?.id ?? null); return { ok: true }; } });
  verify("runRows: each row is told which row comes next", seen.join() === "2,");
}

// ---------------------------------------------------------------------------
// Jump To and Run Code
// ---------------------------------------------------------------------------
{
  for (const file of ["event-rows-jump.js", "event-rows-code.js"]) load(file);
  globalThis.ui = { notifications: { warn: () => {}, error: () => {}, info: () => {} } };

  // A scene with a party token and two hidden markers on a 60 px grid.
  const updates = [];
  const tokenDoc = (id, name, x, y, hidden = false) => ({ id, name, x, y, width: 1, height: 1, hidden, actor: null });
  const scene = {
    id: "jumpScene",
    grid: { size: 60 },
    tokens: null,
    async updateEmbeddedDocuments(kind, changes) {
      updates.push(...changes);
      for (const c of changes) Object.assign(this.tokens.get(c._id), { x: c.x, y: c.y });
    }
  };
  const docs = [tokenDoc("party", "Party", 100, 100), tokenDoc("s1", "Stone 01", 200, 100, true), tokenDoc("s2", "Stone 02", 300, 160, true)];
  docs.forEach(d => { d.parent = scene; });
  scene.tokens = { contents: docs, get: (id) => docs.find(d => d.id === id) ?? null };
  const oldScenes = game.scenes;
  game.scenes = { get: (id) => (id === scene.id ? scene : null) };

  const hops = [];
  Client.register("jump.hop", (data) => { hops.push(data); });
  const Jump = ES.Jump;

  check("Jump To: both new actions are registered", EventRegistry.has("jumpTo") && EventRegistry.has("runCode"));
  const p = Jump.resolvePoint(scene, "845, 562");
  check("Jump To: a line like '845, 562' is a map point", p?.x === 845 && p?.y === 562);
  const m = Jump.resolvePoint(scene, "stone 02");
  check("Jump To: a marker is found by name (any case), at its centre", m?.x === 330 && m?.y === 190);
  check("Jump To: an unknown marker is null", Jump.resolvePoint(scene, "Stone 99") === null);

  const def = EventRegistry.peek("jumpTo");
  check("Jump To: the summary lists the path", def.summary({ target: "party", path: "Stone 01\nStone 02" }) === "the party → Stone 01 → Stone 02");

  const t0 = Date.now();
  const res = await def.execute({ target: "party", path: "Stone 01\nStone 02", hopMs: 150, pauseMs: 0, arcPct: 100 }, { sceneId: scene.id, tokenId: "party", tileId: null });
  const party = scene.tokens.get("party");
  check("Jump To: the party lands on each marker in turn and ends on the last", res.ok === true && updates.length === 2 && party.x === 300 && party.y === 160);
  check("Jump To: every client is sent one hop per marker, from where the last one ended",
    hops.length === 2 && hops[0].from.x === 130 && hops[0].to.x === 230 && hops[1].from.x === 230 && hops[1].to.y === 190);
  check("Jump To: the arc grows with the hop and the default take-off sound is on", hops[0].arc > 30 && /SE_JUMPLANDA/.test(hops[0].takeoffSrc));
  check("Jump To: a hop takes the squeeze, the flight and the landing", (Date.now() - t0) >= 2 * (260 + 70 + 120 + 190) - 50);

  const miss = await def.execute({ target: "party", path: "Stone 99" }, { sceneId: scene.id, tokenId: "party" });
  check("Jump To: a missing marker skips the jump, with the reason", miss.ok === false && miss.reason === "missingMarker" && updates.length === 2);

  // Run Code
  const code = EventRegistry.peek("runCode");
  check("Run Code: a syntax error is caught before running", !!ES.RunCode.syntaxError("await ctx.jump(") && ES.RunCode.syntaxError("return 1;") === null);
  let seenMarker = null;
  globalThis.__runCodeProbe = (v) => { seenMarker = v; };
  const okRun = await code.execute({ code: "globalThis.__runCodeProbe(ctx.marker('Stone 01')); await ctx.wait(5);" }, { sceneId: scene.id, tokenId: "party", tileId: null });
  check("Run Code: the script runs with ctx and is awaited", okRun.ok === true && seenMarker?.x === 230 && seenMarker?.y === 130);
  const thrown = await code.execute({ code: "throw new Error('boom');" }, { sceneId: scene.id, tokenId: "party" });
  check("Run Code: a script that throws ends the event", thrown.ok === false && thrown.stop === true);
  const broken = await code.execute({ code: "await ctx.jump(" }, { sceneId: scene.id, tokenId: "party" });
  check("Run Code: a script that does not parse ends the event without running", broken.ok === false && broken.stop === true && broken.reason === "syntax");
  await code.execute({ code: "await ctx.jumpPath(ctx.party, ['Stone 01'], { hopMs: 150 });" }, { sceneId: scene.id, tokenId: "party", tileId: null });
  check("Run Code: ctx.jumpPath jumps the same way as the Jump To row", party.x === 200 && party.y === 100 && hops.length === 3);
  let seenCheck = null;
  globalThis.__runCodeProbe = (v) => { seenCheck = v; };
  const runRows = async () => ({ ok: true });
  ES.RowsCheck?.rememberCheck?.({ runRows }, { passed: ["Actor.a"], failed: ["Actor.b"] });
  await code.execute({ code: "globalThis.__runCodeProbe(ctx.lastCheck());" }, { sceneId: scene.id, tokenId: "party", tileId: null, runRows });
  check("Run Code: ctx.lastCheck() reads this run's last Run Check", ES.RowsCheck ? (seenCheck?.failed?.[0] === "Actor.b" && seenCheck?.passed?.[0] === "Actor.a") : Array.isArray(seenCheck?.failed));
  game.scenes = oldScenes;
}

// --- Offer Item + Change Items (Nether Bridge seal) --------------------------
{
  const party = await GameState.refresh();
  const mk = (id, name, type, qty = 1) => ({ id, uuid: `Actor.${party.id}.Item.${id}`, name, img: "", system: { props: { item_type: type, item_quantity: qty, description: "" } } });
  const bag = [mk("coin", "Bloodied Coin", "material"), mk("claw", "Draconic Claw", "weapon"), mk("stone", "Golem Soulstone", "consumable", 2), mk("whistle", "Gryphon Whistle", "key"), mk("recipe", "Tonic Recipe", "recipe")];
  bag.get = (id) => bag.find(i => i.id === id);
  const oldItems = party.items;
  party.items = bag;
  // Box ids are "<owner actor id>.<item id>": the stash here.
  const P = (id) => `${party.id}.${id}`;

  users.set("gm2", { id: "gm2", isGM: true, name: "GM II" });
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  const oldPrimary = globalThis.FUCompanion.primaryGM;
  globalThis.FUCompanion.primaryGM = () => users.get("gm1");

  const removed = [];
  window["oni.ItemTransferCore"] = {
    removeItemFromActor: async (p) => { removed.push(p); },
    grantItemToActor: async (p) => { removed.push({ grant: p }); },
    adjustZenit: async (p) => { removed.push({ zenit: p }); }
  };

  const offerSent = [];
  for (const kind of ["offer.open", "offer.slots", "offer.judging", "offer.reopen", "offer.close"]) {
    Client.register(kind, (data, info) => { offerSent.push({ kind, data, sourceId: info.sourceId }); });
  }
  const offerAsk = (userId, data) => Flow.state.requestHandlers.get("offerItem")(data, userId);
  const offer = (extra = {}) => ({
    type: "offerItem", count: 2, mode: "free", judge: "gm",
    presets: [{ id: "ok", label: "Unsealed", rows: [text("open")] }, { id: "no", label: "Not satisfied", rows: [text("nope")] }],
    withdrawnRows: [text("withdrawn")],
    ...extra
  });

  check("offer: the bag is the party's real items only (no recipes), sorted by type",
    ES.RowsOffer.bagForBox().map(i => i.id).join() === "party1.whistle,party1.coin,party1.stone,party1.claw", ES.RowsOffer.bagForBox().map(i => i.id).join());
  check("offer: a stack fills as many slots as it has units, unknown ids and over-use are dropped",
    ES.RowsOffer.cleanSlots([P("stone"), P("stone"), P("stone"), P("nope")], ES.RowsOffer.bagForBox(), { mode: "free" }, 4).join() === "party1.stone,party1.stone,,");

  // GM Prompt: only the main GM's verdict counts.
  let sourceUsed = null;
  await quiet(async () => {
    said.length = 0; offerSent.length = 0;
    await runEvent([offer(), text("after")], {
      during: async (sourceId) => {
        sourceUsed = sourceId;
        await sleep(10);
        const open = offerSent.find(m => m.kind === "offer.open");
        check("offer: the box opens on every screen with the bag and the GM's presets",
          open?.data.box.count === 2 && open.data.bag.length === 4 && open.data.box.presets.map(p => p.label).join() === "Unsealed,Not satisfied");
        await offerAsk("gm1", { sourceId, op: "slots", slots: [P("coin"), P("claw")] });
        check("offer: a GM does not move items for the table", !offerSent.some(m => m.kind === "offer.slots"));
        await offerAsk("p1", { sourceId, op: "slots", slots: [P("coin"), P("claw")] });
        check("offer: the controller's slots are told to everyone", offerSent.some(m => m.kind === "offer.slots" && m.data.slots.join() === "party1.coin,party1.claw"));
        await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("claw")] });
        check("offer: confirming with GM Prompt waits for the GM", offerSent.some(m => m.kind === "offer.judging") && said.length === 0);
        await offerAsk("gm2", { sourceId, op: "verdict", presetId: "ok" });
        await sleep(20);
        check("offer: GM II (an assistant) cannot give the verdict", said.length === 0 && !offerSent.some(m => m.kind === "offer.close"));
        await offerAsk("p1", { sourceId, op: "verdict", presetId: "ok" });
        await sleep(20);
        check("offer: a player cannot give the verdict", said.length === 0);
        await offerAsk("gm1", { sourceId, op: "verdict", presetId: "ok" });
      }
    });
  });
  check("offer: the main GM's verdict runs that preset's branch, then the event carries on", said.join() === "open,after", said.join());
  const mem = GameState.readerFor("scene1", sourceUsed).offering();
  check("offer: the offering and its verdict are remembered for later checks",
    mem?.verdict === "Unsealed" && mem.items.map(i => i.name).join() === "Bloodied Coin,Draconic Claw" && mem.items[0].type === "material");
  check("offer: nothing is taken from the bag by the offer itself", removed.length === 0);
  check("offer: a later Condition reads it",
    Logic.evalCondition({ kind: "offering", test: "contains", name: "draconic claw" }, GameState.readerFor("scene1", sourceUsed))
    && Logic.evalCondition({ kind: "verdict", name: "Unsealed" }, GameState.readerFor("scene1", sourceUsed)));

  // Hand back, then withdraw.
  await quiet(async () => {
    said.length = 0; offerSent.length = 0;
    await runEvent([offer(), text("after")], {
      during: async (sourceId) => {
        await sleep(10);
        await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("whistle")] });
        await offerAsk("gm1", { sourceId, op: "verdict", presetId: "__handBack" });
        check("offer: 'hand back' reopens the box with the items still in it",
          offerSent.some(m => m.kind === "offer.reopen" && m.data.slots.join() === "party1.coin,party1.whistle"));
        await offerAsk("p1", { sourceId, op: "withdraw" });
      }
    });
  });
  check("offer: taking the items back runs Withdrawn", said.join() === "withdrawn,after", said.join());

  // Automatic, specific items.
  const auto = (extra) => offer({ judge: "auto", mode: "specific", names: "Draconic Claw, Bloodied Coin", acceptedRows: [text("yes")], refusedRows: [text("no")], ...extra });
  await quiet(async () => {
    said.length = 0;
    await runEvent([auto()], { during: async (sourceId) => { await sleep(10); await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("claw")] }); } });
    await runEvent([auto()], { during: async (sourceId) => { await sleep(10); await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("stone")] }); } });
  });
  check("offer: automatic + specific accepts the listed items in any order, refuses others", said.join() === "yes,no", said.join());

  // An item that left the bag before Offer was pressed.
  await quiet(async () => {
    said.length = 0; offerSent.length = 0;
    await runEvent([offer({ judge: "auto", acceptedRows: [text("yes")] })], {
      during: async (sourceId) => {
        await sleep(10);
        const claw = bag.findIndex(i => i.id === "claw");
        const [gone] = bag.splice(claw, 1);
        await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("claw")] });
        check("offer: an item no longer in the bag empties its slot instead of being offered",
          said.length === 0 && offerSent.some(m => m.kind === "offer.slots" && m.data.slots.join() === "party1.coin,"));
        bag.push(gone);
        await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), P("claw")] });
      }
    });
  });
  check("offer: ... and it can then be offered again", said.join() === "yes");

  // Ending the event while the box is open.
  await quiet(async () => {
    said.length = 0; offerSent.length = 0;
    const out = await runEvent([offer(), text("never")], { during: async (sourceId) => { await sleep(10); Flow.abort(sourceId); } });
    check("offer: ending the event closes the box and runs nothing after", out.aborted === true && said.length === 0 && offerSent.some(m => m.kind === "offer.close"));
  });

  // Change Items: the offered items, by name, zenit.
  await quiet(async () => {
    removed.length = 0; said.length = 0;
    await runEvent([offer({ count: 3, presets: [{ id: "ok", label: "Take", rows: [{ type: "changeItems", op: "remove", what: "offered" }] }] })], {
      during: async (sourceId) => {
        await sleep(10);
        await offerAsk("p1", { sourceId, op: "confirm", slots: [P("stone"), P("stone"), P("coin")] });
        await offerAsk("gm1", { sourceId, op: "verdict", presetId: "ok" });
      }
    });
  });
  check("Change Items: 'the offered items' removes one per slot (a stack of 2 offered twice loses 2)",
    removed.length === 2 && removed.find(r => r.itemUuid?.endsWith("stone"))?.quantity === 2 && removed.find(r => r.itemUuid?.endsWith("coin"))?.quantity === 1,
    JSON.stringify(removed.map(r => [r.itemUuid, r.quantity])));
  await quiet(async () => {
    removed.length = 0;
    await runEvent([{ type: "changeItems", op: "remove", what: "item", name: "golem soulstone", amount: 5 }, { type: "changeItems", op: "add", what: "zenit", amount: 50 }]);
  });
  check("Change Items: removing by name takes at most what the bag has; zenit goes to the party stash",
    removed[0]?.quantity === 2 && removed[1]?.zenit?.delta === 50 && removed[1].zenit.actorUuid === party.uuid);

  // Members' own bags: tabs, owners, worn gear, stash-first removal.
  {
    const keren = members[1];
    const own = (actor, id, name, type, qty, extra = {}) => ({ id, uuid: `Actor.${actor.id}.Item.${id}`, name, img: "", system: { props: { item_type: type, item_quantity: qty, description: "", ...extra } } });
    const kBag = [own(keren, "k1", "Golem Soulstone", "consumable", 3), own(keren, "k2", "Iron Sword", "weapon", 1, { isEquipped: true }),
      own(keren, "k3", "Old Bell", "key", 1), own(keren, "k4", "Empty Flask", "material", "0")];
    kBag.get = (id) => kBag.find(i => i.id === id);
    keren.items = kBag;
    const stashBag = party.items;
    // A transfer core that really takes the items (and throws after the
    // delete, like gear with skills inside does).
    const take = (p) => {
      for (const list of [stashBag, kBag]) {
        const it = list.find(i => i.uuid === p.itemUuid);
        if (!it) continue;
        const left = Number(it.system.props.item_quantity) - p.quantity;
        if (left > 0) it.system.props.item_quantity = left;
        else { list.splice(list.indexOf(it), 1); if (it.id === "k3") throw new Error(`Item "child" does not exist!`); }
      }
    };
    window["oni.ItemTransferCore"].removeItemFromActor = async (p) => { removed.push(p); take(p); return { ok: true, removedQty: p.quantity }; };

    const box = ES.RowsOffer.bagForBox();
    const owners = ES.RowsOffer.ownersForBox();
    check("member bags: one tab per owner, the stash first",
      owners.map(o => o.name).join() === "Party Stash,Hina,Keren,Blanche,Zarg", owners.map(o => o.name).join());
    check("member bags: a member's items are offered under their name; worn gear and empty (0) stacks are not",
      box.filter(i => i.owner === "m2").map(i => i.id).sort().join() === "m2.k1,m2.k3" && box.find(i => i.id === "m2.k1")?.ownerName === "Keren",
      box.filter(i => i.owner === "m2").map(i => i.id).join());
    const rd = GameState.readerFor("scene1", "x");
    check("member bags: 'Has item' counts the stash and every member, worn gear too",
      rd.itemCount("golem soulstone") === 5 && rd.itemCount("Iron Sword") === 1 && rd.itemCount("Empty Flask") === 0);

    let src = null;
    await quiet(async () => {
      removed.length = 0; said.length = 0;
      await runEvent([offer({ count: 2, presets: [{ id: "ok", label: "Take", rows: [{ type: "changeItems", op: "remove", what: "offered" }] }] })], {
        during: async (sourceId) => {
          src = sourceId;
          await sleep(10);
          await offerAsk("p1", { sourceId, op: "confirm", slots: [P("coin"), "m2.k3"] });
          await offerAsk("gm1", { sourceId, op: "verdict", presetId: "ok" });
        }
      });
    });
    const memo = GameState.readerFor("scene1", src).offering();
    check("member bags: the offering remembers who gave each item",
      memo?.items.map(i => `${i.name}/${i.from}/${i.fromId}`).join() === "Bloodied Coin/Party Stash/party1,Old Bell/Keren/m2",
      JSON.stringify(memo?.items));
    check("member bags: 'the offered items' are taken from whoever gave them (a core error after the delete still counts)",
      removed.map(r => `${r.itemUuid}@${r.senderActorUuid}`).join() === `Actor.party1.Item.coin@${party.uuid},Actor.m2.Item.k3@Actor.m2`
      && !kBag.get("k3") && !stashBag.get("coin"),
      JSON.stringify(removed.map(r => [r.itemUuid, r.senderActorUuid])));

    let res = null;
    await quiet(async () => {
      removed.length = 0;
      res = await ES.EventRegistry.get("changeItems").execute({ type: "changeItems", op: "remove", what: "item", name: "Golem Soulstone", amount: 4 }, { tileId: "x" });
    });
    check("member bags: removing by name empties the stash first, then a member's bag, and says whose",
      res?.removed === 4 && res.taken.map(t => `${t.qty}@${t.from}`).join() === "2@Party Stash,2@Keren" && kBag.get("k1")?.system.props.item_quantity === 1,
      JSON.stringify(res));
    delete keren.items;
  }

  party.items = oldItems;
  users.delete("gm2");
  globalThis.FUCompanion.primaryGM = oldPrimary;
}

// --- Change Scene keeps the screen through the teardown -----------------------
{
  const ran = [];
  Client.addCleanup("tvl", "screen", () => ran.push("screen"), { keepOnTravel: true });
  Client.addCleanup("tvl", "sprite", () => ran.push("sprite"));
  Client.addCleanup("other", "screen", () => ran.push("other-screen"), { keepOnTravel: true });
  Client.run("tvl", Client.KIND_TRAVEL, {});
  Client.teardownCleanups();
  check("travel: the travelling event keeps its screen undo, drops the rest; other events clear as before",
    ran.join(",") === "sprite,other-screen", ran.join(","));
  Client.teardownCleanups();
  check("travel: kept only through one teardown", ran.join(",") === "sprite,other-screen,screen", ran.join(","));
  ran.length = 0;
  Client.addCleanup("tvl2", "screen", () => ran.push("end"), { keepOnTravel: true });
  Client.run("tvl2", Client.KIND_TRAVEL, {});
  Client.teardownCleanups();
  Client.runCleanups("tvl2");
  check("travel: the event's own end still lifts the kept screen", ran.join(",") === "end", ran.join(","));
}

// --- The GM views another scene while an event runs (12-27 P0) -----------------
// It used to end the event, and with it the table's pending answer. Now the event
// goes on: what waits can be answered from anywhere, and rows that act on the GM's
// canvas wait for the GM to come back. Run the way event-executeCore.js does, gate included.
{
  const SCENE1 = canvas.scene, SCENE2 = { id: "scene2", tiles: { get: () => null }, tokens: { get: () => null } };
  const out = [];
  const realEmit = game.socket.emit;
  game.socket.emit = (channel, msg) => out.push(msg);
  const deliver = (msg) => { for (const fn of socketListeners["module.fabula-ultima-companion"] ?? []) fn(msg); };
  const leave = () => { Hooks.callAll("canvasTearDown"); canvas.scene = SCENE2; Hooks.callAll("canvasReady"); };
  const back = () => { Hooks.callAll("canvasTearDown"); canvas.scene = SCENE1; Hooks.callAll("canvasReady"); };
  const choiceCleanups = [];
  Client.register("choice.open", (data, info) => {
    sent.push({ kind: "choice.open", data, sourceId: info.sourceId });
    Client.addCleanup(info.sourceId, "choice", () => choiceCleanups.push(info.sourceId), { keepOnLeave: true });
  });

  async function runGated(rawRows, sourceId, during) {
    const rows = EventRegistry.normalizeRows(rawRows);
    Flow.begin(sourceId, "scene1", { flags: {} });
    Hooks.callAll("oniEventExecuteStart", { sceneId: "scene1", sourceId, gmUserId: "gm1" });
    const runList = (list) => Logic.runRows(list, {
      aborted: () => Flow.isAborted(sourceId),
      isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,
      execute: async (row) => {
        const def = EventRegistry.peek(row?.type);
        if (def?.offStage !== true && !(await Flow.whenOnStage(sourceId))) return { ok: true, stop: true, aborted: true };
        return EventRegistry.executeRow(row, { sceneId: "scene1", tileId: sourceId, runRows: runList });
      }
    });
    const running = runList(rows);
    await during(sourceId);
    const outcome = await running;
    Flow.end(sourceId);
    Hooks.callAll("oniEventExecuteDone", { sceneId: "scene1", sourceId });
    return outcome;
  }

  const away = (extra = {}) => choice({ options: [
    { label: "Yes", rows: [{ type: "setSwitch", scope: "story", name: "Away Answer", value: "on" }, text("opened")] },
    { label: "No", cancel: true, rows: [text("left it")] }
  ], ...extra });

  // (a) the GM leaves with a choice pending; the player's pick arrives from the event's scene
  await quiet(async () => {
    said.length = 0; sent.length = 0; out.length = 0; choiceCleanups.length = 0;
    const res = await runGated([away(), text("after")], "awayA", async (id) => {
      await sleep(10);
      leave();
      await sleep(10);
      check("GM away: the event is not ended by the GM's scene change", !Flow.isAborted(id) && Flow.isRunningHere(id) && !sent.some(m => m.kind === "choice.close"));
      check("GM away: the pending menu's undo is kept on the GM (its panel stays answerable)", choiceCleanups.length === 0, choiceCleanups.join(","));
      check("GM away: the GM's own presses for the event stop while it views another scene", !Flow.state.active.has(id));
      const mark = out.length;
      deliver({ type: "ONI_EVENT_FLOW_V1", payload: { action: "request", sceneId: "scene1", userId: "p1", name: "choice", data: { sourceId: id, op: "pick", index: 0 } } });
      await sleep(400);
      const close = out.find(m => m.type === Client.MSG_CLIENT && m.payload.kind === "choice.close");
      check("GM away: the player's pick from the event's scene reaches the GM; the menu closes on that scene",
        close?.payload?.sceneId === "scene1", JSON.stringify(close?.payload ?? null));
      check("GM away: a row that needs no canvas (Set Switch) runs at once", GameState.getSwitch("Away Answer") === true);
      check("GM away: a row that acts on the canvas waits for the GM", said.length === 0 && Flow.state.running.get(id)?.held > 0, said.join(","));
      const held = out.slice(mark).find(m => m.type === "ONI_EVENT_FLOW_V1" && m.payload.action === "held" && m.payload.held === true);
      check("GM away: the players' safety timers are held, on the event's scene", held?.payload?.sceneId === "scene1", JSON.stringify(held?.payload ?? null));
      back();
      check("GM back: its presses for the event come back", Flow.state.active.has(id));
    });
    check("GM back: the event goes on from where it waited, exactly once", res.ok && !res.aborted && said.join(",") === "opened,after", said.join(","));
  });

  // (b) a pick sent from another scene is still refused, as before
  await quiet(async () => {
    said.length = 0;
    const res = await runGated([away()], "awayB", async (id) => {
      await sleep(10);
      deliver({ type: "ONI_EVENT_FLOW_V1", payload: { action: "request", sceneId: "elsewhere", userId: "p1", name: "choice", data: { sourceId: id, op: "pick", index: 1 } } });
      await sleep(30);
      check("a request from a scene no event of this GM plays on is ignored", said.length === 0 && Flow.isRunningHere(id));
      await ask("p1", { sourceId: id, op: "pick", index: 1 });
    });
    check("…and the event then answers normally", res.ok && said.join(",") === "left it", said.join(","));
  });

  // (b2) the GM leaves and comes back while the menu is still open (no row boundary between)
  await quiet(async () => {
    said.length = 0;
    const res = await runGated([away()], "awayB2", async (id) => {
      await sleep(10);
      leave();
      back();
      check("GM back mid-menu: its presses come back, the menu still waits", Flow.state.active.has(id) && Flow.state.active.get(id).held === true && !Flow.isAborted(id));
      await ask("p1", { sourceId: id, op: "pick", index: 1 });
    });
    check("…and the answer runs at once (the GM is on the scene)", res.ok && said.join(",") === "left it", said.join(","));
  });

  // (c) the GM leaves before any menu; End while it waits
  await quiet(async () => {
    said.length = 0;
    const res = await runGated([{ type: "wait", seconds: 0.05 }, text("never")], "awayC", async (id) => {
      leave();
      await sleep(200);
      check("GM away, no menu: the event waits before its next canvas row", said.length === 0 && Flow.isRunningHere(id) && !Flow.isAborted(id));
      Flow.abort(id);
    });
    back();
    check("GM away: End still ends it, and nothing after runs", res.aborted === true && said.length === 0, JSON.stringify(res));
  });

  // (d) another client's event: leaving its scene drops it, as before
  {
    Hooks.callAll("oniEventExecuteStart", { sceneId: "scene1", sourceId: "foreign", gmUserId: "gm2" });
    const had = Flow.state.active.has("foreign");
    leave();
    check("leaving a scene still drops the events this client does not run", had && !Flow.state.active.has("foreign"));
    back();
  }

  game.socket.emit = realEmit;
  canvas.scene = SCENE1;
}

// ---- Time conditions (games with the time system; reader.timeContext = FU.Time.context) ----
{
  const K = Logic.CONDITION_KINDS;
  const ctx = { day: 5, period: "night", weekday: "Crownday", weather: "fog", sky: "rain", fog: true, flagDays: { met_edwin: 3 } };
  const r = { timeContext: () => ctx };
  const T = (c) => Logic.evalCondition({ kind: K.TIME, ...c }, r);
  check("time: period list", T({ test: "period", values: "evening, night" }) && !T({ test: "period", values: "morning" }));
  check("time: weekday (case-insensitive)", T({ test: "weekday", values: ["crownday"] }) && !T({ test: "weekday", values: "Suncrest" }));
  check("time: weather is what you see", T({ test: "weather", values: "fog" }) && !T({ test: "weather", values: "rain" }));
  check("time: fog yes/no", T({ test: "fog", want: "yes" }) && !T({ test: "fog", want: "no" }));
  check("time: bad weather counts the rain under the fog", T({ test: "badWeather", want: "yes" }));
  check("time: day compare", T({ test: "day", op: ">=", value: 5 }) && !T({ test: "day", op: "<", value: 5 }));
  check("time: days since a switch", T({ test: "daysSince", name: "met_edwin", op: ">=", value: 1 }) && !T({ test: "daysSince", name: "met_edwin", op: ">=", value: 3 }));
  check("time: days since an unset switch fails", !T({ test: "daysSince", name: "never", op: ">=", value: 0 }));
  check("time: no clock in this game = fails", !Logic.evalCondition({ kind: K.TIME, test: "period", values: "night" }, {}));
  check("time: describe", Logic.describeCondition({ kind: K.TIME, test: "weekday", values: "Suncrest, Crownday" }) === "Weekday is Suncrest or Crownday");
}

// Lane IN (Oni 12-27): a client whose map changed under a running event is still inside it until the GM
// hands it over on the new map, so a step-in tile the party lands on waits (it started mid-opening before).
{
  Flow.state.carried.clear();   // events earlier checks left behind on a map change
  const sid = "travelProbe";
  Hooks.callAll("oniEventExecuteStart", { sceneId: "scene1", sourceId: sid });
  const wasActive = Flow.state.active.has(sid);
  Hooks.callAll("canvasTearDown");
  const pendingAfterMove = Flow.arrivalPending() && !Flow.state.active.has(sid);
  Hooks.callAll("oniEventExecuteStart", { sceneId: "scene1", sourceId: sid });
  const handedOver = !Flow.arrivalPending() && Flow.state.active.has(sid);
  Hooks.callAll("canvasTearDown");
  Hooks.callAll("oniEventExecuteDone", { sourceId: sid });
  const endedOnTheWay = !Flow.arrivalPending();
  check("arrival: a running event dropped by a map change holds step-ins until it is handed over", wasActive && pendingAfterMove && handedOver);
  check("arrival: an event that ends on the way frees the step-ins", endedOnTheWay);
  Flow.begin("travelGM", "scene1", { flags: {} });
  Flow.travel("travelGM");
  const gmTravelling = Flow.arrivalPending();
  Flow.end("travelGM");
  check("arrival (GM): its own travelling event holds step-ins until it ends", gmTravelling && !Flow.arrivalPending());
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
