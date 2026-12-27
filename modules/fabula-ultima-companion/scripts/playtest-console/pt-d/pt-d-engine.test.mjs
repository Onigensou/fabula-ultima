// PT-D engine hooks: console OFF = the engine behaves exactly as before.
// Runs the REAL event-flow.js and event-client.js (vm, fake Foundry) three ways:
//   A  no window.oni.PlaytestHooks at all (Dragonslayer, players, no console)
//   B  PT-D installed, playtest mode OFF (and mode ON at Normal speed)
//   C  PT-D installed, mode ON, 4x / skip: the hooks act
// and checks the hook sites in every shared engine file are the guarded forms
// described in CONTRACT.md §8.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { installEvents } from "./pt-d-events.js";
import { installBattle } from "./pt-d-battle.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, "..", "..");
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── fake Foundry + the real engine files ────────────────────────────────────
function boot() {
  const sent = [];
  const hooks = {};
  globalThis.window = globalThis;
  globalThis.Hooks = {
    on: (n, fn) => { (hooks[n] ??= []).push(fn); return fn; },
    once: (n, fn) => { (hooks[n] ??= []).push(fn); return fn; },
    off: (n, fn) => { hooks[n] = (hooks[n] ?? []).filter((f) => f !== fn); },
    callAll: (n, ...a) => { for (const fn of hooks[n] ?? []) fn(...a); },
  };
  globalThis.game = {
    user: { isGM: true, id: "gm", name: "GM" }, paused: false,
    socket: { emit: (ch, msg) => sent.push(msg), on() {} },
    users: { get: () => null, activeGM: { id: "gm" } },
    settings: { get: () => false },
    scenes: { get: () => null },
  };
  globalThis.canvas = { scene: { id: "s1", tokens: { get: () => null }, tiles: { get: () => null } }, ready: true };
  globalThis.foundry = { utils: { flattenObject: (o) => o, randomID: () => "rid" } };
  globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
  globalThis.oni = { EventSystem: { Constants: { EVENT_TYPES: {}, FLAG_SCOPE: "oni-event-system", MODULE_ID: "fabula-ultima-companion" }, EventRegistry: { register() {} } } };
  for (const f of ["event-flow.js", "event-client.js"]) {
    vm.runInThisContext(readFileSync(resolve(SCRIPTS, "event-system", f), "utf8"), { filename: f });
  }
  return { sent, hooks, Flow: oni.EventSystem.Flow, Client: oni.EventSystem.Client };
}

function fakePT(active) {
  const log = [];
  const st = { active };
  const modeFns = [];
  return {
    st, logged: log,
    isActive: () => st.active,
    status: () => ({ busy: false }),
    log: (e) => log.push(e),
    mutate: async (label, fn) => ({ ok: true, result: await fn({ label }) }),
    onModeChange: (fn) => { modeFns.push(fn); return () => {}; },
    setActive(v) { st.active = v; for (const fn of modeFns) fn({ active: v }); },
    registerSection: () => () => {},
    registerHomeWidget: () => () => {},
  };
}

async function timedWait(Flow, ms) {
  const t0 = performance.now();
  const ok = await Flow.wait("src", ms);
  return { ok, ms: performance.now() - t0 };
}

const PAN = () => ({ mode: "token", name: "Mary", durationMs: 2000 });

// ── A: no hooks ─────────────────────────────────────────────────────────────
let baseWait;
{
  const E = boot();
  check("A no PlaytestHooks object", globalThis.oni.PlaytestHooks === undefined);
  E.Flow.begin("src", "s1", null);
  baseWait = await timedWait(E.Flow, 200);
  check("A Flow.wait(200) waits ~200 ms and resolves true", baseWait.ok === true && baseWait.ms >= 190 && baseWait.ms < 320, `${baseWait.ms.toFixed(0)} ms`);
  const d = PAN();
  E.Client.run("src", "camera.pan", d);
  const msg = E.sent.at(-1);
  check("A Client.run sends the caller's own data object", msg.payload.data === d && d.durationMs === 2000);
  E.Flow.setActiveBubble("src", "b1");
  check("A setActiveBubble stores the bubble", E.Flow.state.running.get("src").bubbleId === "b1");
}

// ── B: PT-D installed, mode off, then on at Normal ──────────────────────────
for (const [cell, active] of [["B1 mode off", false], ["B2 mode on, Normal speed", true]]) {
  const E = boot();
  const PT = fakePT(active);
  const H = { ptD: true };
  installEvents(PT, H);
  installBattle(PT, H);
  globalThis.oni.PlaytestHooks = Object.freeze(H);
  E.Flow.begin("src", "s1", null);
  const w = await timedWait(E.Flow, 200);
  check(`${cell}: Flow.wait(200) unchanged`, w.ok === true && Math.abs(w.ms - baseWait.ms) < 60, `${w.ms.toFixed(0)} ms vs ${baseWait.ms.toFixed(0)} ms`);
  const d = PAN();
  E.Client.run("src", "camera.pan", d);
  check(`${cell}: Client.run sends the same data object`, E.sent.at(-1).payload.data === d && d.durationMs === 2000);
  const t = { speed: 28, pace: "slow" };
  check(`${cell}: line typing unchanged (same object)`, H.line(t) === t);
  const g = H.beforeRow("src", { type: "startBattle" }, { label: "Start Battle" });
  check(`${cell}: beforeRow returns true synchronously (no await)`, g === true);
  check(`${cell}: waitMs identity`, H.waitMs("src", 1234) === 1234 && Object.is(H.waitMs("src", NaN), NaN));
  check(`${cell}: encountersOff() false`, H.encountersOff() === false);
  // The controls refuse speeds while the mode is off.
  if (!active) {
    const ptd = { events: installEvents(PT, {}) };
    check(`${cell}: speed refused while off`, ptd.events.setMode("x4").ok === false);
  }
  check(`${cell}: nothing logged`, PT.logged.length === 0, JSON.stringify(PT.logged));
}

// ── C: mode on, 4x, skip, stops ─────────────────────────────────────────────
{
  const E = boot();
  const PT = fakePT(true);
  const H = { ptD: true };
  const ev = installEvents(PT, H);
  const bt = installBattle(PT, H);
  globalThis.oni.PlaytestHooks = Object.freeze(H);
  E.Flow.begin("src", "s1", null);
  ev.setMode("x4");
  const w = await timedWait(E.Flow, 400);
  check("C 4x: Flow.wait(400) ~100 ms", w.ok && w.ms >= 90 && w.ms < 200, `${w.ms.toFixed(0)} ms`);
  const d = PAN();
  E.Client.run("src", "camera.pan", d);
  const sentData = E.sent.at(-1).payload.data;
  check("C 4x: players get a 500 ms pan; caller's object untouched", sentData.durationMs === 500 && d.durationMs === 2000 && sentData.name === "Mary");
  check("C 4x: line 28 → 112 cps", H.line({ speed: 28, pace: null }).speed === 112);
  check("C 4x: ordinary row passes", H.beforeRow("src", { type: "setSwitch" }, { label: "Set Switch" }) === true);
  check("C 4x: input row passes (it waits by itself)", H.beforeRow("src", { type: "showChoices" }, { label: "Show Choices" }) === true);

  // A transition holds the event (Flow.hold) until the GM says go on.
  const gate = H.beforeRow("src", { type: "changeScene" }, { label: "Change Scene" });
  check("C 4x: transition returns a promise", gate && typeof gate.then === "function");
  await sleep(20);
  check("C 4x: event held while stopped", E.Flow.state.running.get("src").held === 1 && ev.state().holds.length === 1);
  ev.go("src", true);
  check("C go on at normal: resolves true, released, speed Normal", (await gate) === true && E.Flow.state.running.get("src").held === 0 && ev.state().mode === "normal");

  // Ending the event while it is stopped: the gate resolves false (the event stops).
  ev.setMode("x2");
  const gate2 = H.beforeRow("src", { type: "startBattle" }, { label: "Start Battle" });
  E.Flow.abort("src");
  check("C abort while stopped: resolves false", (await gate2) === false);

  // Skip dialogue ends at the next input row and at a hold.
  E.Flow.begin("src2", "s1", null);
  const diag = E.Flow.diagnose;
  E.Flow.diagnose = () => ({ running: [{ sourceId: "src2", name: "Roland's Promise", row: "3/40 Show Text", held: 0 }] });
  ev.setMode("normal");
  const sk = ev.startSkip();
  check("C skip starts", sk.ok === true && ev.state().skip?.sourceId === "src2");
  check("C skip: waits 8x", H.waitMs("src2", 800) === 100);
  check("C skip: instant lines", H.line({ speed: 28 }).instant === true);
  H.beforeRow("src2", { type: "showText" }, { label: "Show Text" });
  H.beforeRow("src2", { type: "confirm" }, { label: "Confirm" });
  check("C skip ends at the first decision", ev.state().skip === null && ev.state().mode === "normal");
  ev.startSkip();
  E.Flow.hold("src2");
  await sleep(220);
  check("C skip ends when the event is held by any menu", ev.state().skip === null);
  E.Flow.release("src2");
  E.Flow.diagnose = diag;

  // Encounters switch + mode off resets everything.
  check("C encounters off", bt.setEncounters(true).ok && H.encountersOff() === true);
  ev.setMode("x4");
  PT.setActive(false);
  check("C mode off: encounters back on, speed Normal, hooks identity", H.encountersOff() === false && ev.state().mode === "normal" && H.waitMs("src", 500) === 500);
  check("C log names every override", PT.logged.some((e) => /Event speed: 4x/.test(e.text)) && PT.logged.some((e) => /Skip dialogue started/.test(e.text)) && PT.logged.some((e) => /Field encounters OFF/.test(e.text)), PT.logged.map((e) => e.text).join(" | "));
}

// ── the hook sites in shared engine files ───────────────────────────────────
const SITES = {
  "event-system/event-flow.js": [/const pt = window\.oni\?\.PlaytestHooks;\r?\n\s+if \(pt\?\.waitMs\) ms = pt\.waitMs\(sourceId, ms\);/, /if \(run && bubbleId\) window\.oni\?\.PlaytestHooks\?\.onLine\?\.\(String\(sourceId\), bubbleId\);/],
  "event-system/event-client.js": [/const pt = window\.oni\?\.PlaytestHooks;\r?\n\s+if \(pt\?\.clientData\) data = pt\.clientData\(String\(kind \|\| ""\), data\);/],
  "event-system/event-showText-execute.js": [/const typing = pt\?\.line \? pt\.line\(\{ speed: payload\.speed \|\| 28, pace: payload\.pace \|\| null \}\) : null;/, /speed: typing \? typing\.speed : \(payload\.speed \|\| 28\),/, /pace: typing \? typing\.pace : \(payload\.pace \|\| null\),/],
  "event-system/event-rows-float.js": [/speed: pt\?\.line \? pt\.line\(\{ speed: DEFAULT_CPS, pace: null \}\)\.speed : DEFAULT_CPS,/],
  "event-system/event-executeCore.js": [/const ptGate = window\.oni\?\.PlaytestHooks\?\.beforeRow\?\.\(safeTileId, row, def\);\r?\n\s+if \(ptGate !== undefined && ptGate !== true && !\(await ptGate\)\) \{/],
  "dungeon-pathing-system/dp-random-battle.js": [/if \(!fixed && window\.oni\?\.PlaytestHooks\?\.encountersOff\?\.\(\) === true\) \{/],
  "time-system/field-monsters.js": [/if \(window\.oni\?\.PlaytestHooks\?\.encountersOff\?\.\(\) === true\) return;/],
};
for (const [file, pats] of Object.entries(SITES)) {
  const src = readFileSync(resolve(SCRIPTS, file), "utf8");
  const n = (src.match(/PlaytestHooks/g) ?? []).length;
  check(`site ${file}: ${pats.length} guarded hook(s) present`, pats.every((p) => p.test(src)));
  check(`site ${file}: no other PlaytestHooks reads`, n === (file.endsWith("event-flow.js") ? 2 : 1), `found ${n}`);
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
