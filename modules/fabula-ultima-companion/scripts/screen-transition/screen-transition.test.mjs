// Node checks: the scene-change curtain (screen-transition.js) with its reveal gate, on a fake page.
// A map whose set-up holds the reveal stays covered until the hold settles; nothing held = the reveal as before.
// Run: node screen-transition.test.mjs
let pass = 0, fail = 0;
const ok = (name, c, got) => { if (c) pass++; else { fail++; console.log("FAIL", name, got === undefined ? "" : JSON.stringify(got)); } };

// fake timers / frames / hooks / DOM
let now = 0, tid = 0; Date.now = () => now; const timers = new Map(); const frames = [];
globalThis.setTimeout = (fn, ms = 0) => { const id = ++tid; timers.set(id, { fn, at: now + ms }); return id; };
globalThis.clearTimeout = (id) => timers.delete(id);
globalThis.setInterval = (fn, ms) => { const id = ++tid; const t = { fn, at: now + ms, every: ms }; timers.set(id, t); return id; };
globalThis.clearInterval = (id) => timers.delete(id);
globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
async function run(ms) {
  const end = now + ms;
  for (;;) {
    await flush();
    while (frames.length) { frames.splice(0).forEach((f) => f()); await flush(); }
    const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) break;
    const [id, t] = next; now = Math.max(now, t.at);
    if (t.every) t.at = now + t.every; else timers.delete(id);
    t.fn();
  }
  now = end; await flush();
}
const hooks = new Map(), called = [];
globalThis.Hooks = {
  on: (h, fn) => { if (!hooks.has(h)) hooks.set(h, []); hooks.get(h).push(fn); },
  once: (h, fn) => globalThis.Hooks.on(h, fn),
  callAll: (h, ...a) => {
    called.push(h);
    // Foundry: canvas.loading is true for the whole draw (teardown .. canvasReady)
    if (h === "canvasTearDown") globalThis.canvas.loading = true;
    if (h === "canvasReady") globalThis.canvas.loading = false;
    for (const fn of hooks.get(h) ?? []) fn(...a);
  },
};
const listeners = {};
const overlay = { style: {}, offsetHeight: 0, addEventListener: (e, fn) => { listeners[e] = fn; } };
const bodyClasses = new Set();
globalThis.document = { createElement: () => overlay, body: { appendChild: () => {}, classList: { contains: (c) => bodyClasses.has(c) } } };
globalThis.window = globalThis;
globalThis.canvas = { loading: false, scene: { name: "T01 Market Square", flags: {} } };
const logs = []; console.info = (...a) => logs.push(["info", a.join(" ")]); const warn = console.warn; console.warn = (...a) => logs.push(["warn", a.join(" ")]);

await import("./reveal-gate.js");
await import("./screen-transition.js");
Hooks.callAll("ready");
const ST = window.oni.ScreenTransition;
const op = () => parseFloat(overlay.style.opacity || "0");

// 1. a map with nothing to wait for: fades as before (2 frames + 180 ms hold + 700 ms fade)
Hooks.callAll("canvasTearDown");
ok("covered black at once", op() === 1 && ST.state() === "COVERED");
Hooks.callAll("canvasReady");
await run(0);
ok("no holds: fading right away", ST.state() === "FADING_OUT", ST.state());
await run(180);
ok("fade starts after the usual hold", overlay.style.opacity === "0");
await run(800);
ok("revealed", ST.state() === "IDLE" && called.includes("oni:screenRevealed"));
ok("no log for a fast map", logs.length === 0, logs);

// 2. the painted look's art still loading: the curtain waits for it
called.length = 0;
Hooks.callAll("canvasTearDown");
let artDone; const art = new Promise((r) => { artDone = r; });
ok("hold taken while covered", ST.hold("painted look storm art", art) === true);
Hooks.callAll("canvasReady");
await run(2000);
ok("still covered while the art loads", op() === 1 && ST.state() === "PREPARING", ST.state());
let readyAt = null; ST.whenReady().then(() => { readyAt = now; });
artDone();
await run(0);
ok("whenReady answers as the fade begins", readyAt !== null && ST.state() === "FADING_OUT", { readyAt, st: ST.state() });
await run(1000);
ok("revealed after the hold", ST.state() === "IDLE" && op() === 0);
ok("the slow hold is logged", logs.some(([l, t]) => l === "info" && /painted look storm art 2000 ms/.test(t)), logs);
ok("lastReveal kept", ST.lastReveal()?.holds?.[0]?.label === "painted look storm art");

// 3. no curtain up: holds are refused (a time-of-day art change in play)
ok("hold refused with no curtain", ST.hold("x", new Promise(() => {})) === false);

// 4. a hold that never settles: forced reveal at 7 s, warned
logs.length = 0;
Hooks.callAll("canvasTearDown");
ST.hold("missing texture", new Promise(() => {}));
Hooks.callAll("canvasReady");
await run(6900);
ok("still covered before the cap", op() === 1);
await run(200);
ok("cap lifts the curtain", ST.state() === "FADING_OUT" || ST.state() === "IDLE", ST.state());
ok("timeout warned with the hung hold", logs.some(([l, t]) => l === "warn" && /still waiting on: missing texture/.test(t)), logs);
await run(1000);

// 5. covered again while preparing (two quick changes): the first reveal never fires on the second map
Hooks.callAll("canvasTearDown");
ST.hold("slow", new Promise(() => {}));
Hooks.callAll("canvasReady");
await run(500);
Hooks.callAll("canvasTearDown");              // the next scene change
ok("re-covered", ST.state() === "COVERED" && op() === 1);
await run(7000);
ok("the old wait did not reveal the new cover", ST.state() === "COVERED" && op() === 1, ST.state());
Hooks.callAll("canvasReady");
await run(1200);
ok("the new map reveals on its own canvasReady", ST.state() === "IDLE");

// 6. the battle shatter takes the swap mid-prepare: gate closed, no stray reveal
Hooks.callAll("canvasTearDown");
ST.hold("slow", new Promise(() => {}));
Hooks.callAll("canvasReady");
await run(100);
Hooks.callAll("fuc:shatterStart");
ok("shatter owns it", ST.state() === "SHATTER" && op() === 0);
await run(8000);
ok("no reveal under the shatter", ST.state() === "SHATTER");
Hooks.callAll("fuc:shatterDone");
ok("shatter done = revealed", ST.state() === "IDLE");

console.warn = warn;
console.log(`screen-transition: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
