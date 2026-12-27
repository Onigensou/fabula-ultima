// Node checks: the scene-change reveal gate (reveal-gate.js) waits for every hold, never longer than its cap,
// takes holds only while a curtain is up, and a newer cover makes an older wait stale.
// Run: node reveal-gate.test.mjs
let pass = 0, fail = 0;
const ok = (name, c, got) => { if (c) pass++; else { fail++; console.log("FAIL", name, got === undefined ? "" : JSON.stringify(got)); } };

await import("./reveal-gate.js");
const { makeRevealGate, describeWait } = globalThis.oni.RevealGate;

// a fake clock with timers we fire by hand
let clock = 0, timers = new Map(), tid = 0;
const setTimer = (fn, ms) => { const id = ++tid; timers.set(id, { fn, at: clock + ms }); return id; };
const clearTimer = (id) => { timers.delete(id); };
const advance = async (ms) => {
  clock += ms;
  for (const [id, t] of [...timers]) if (t.at <= clock) { timers.delete(id); t.fn(); }
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const deferred = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const mk = () => makeRevealGate({ now: () => clock, maxMs: 7000, setTimer, clearTimer });

// 1. no curtain: holds are refused (a time-of-day art swap in play never holds anything)
{
  const g = mk();
  ok("closed gate refuses holds", g.hold("x", Promise.resolve()) === false);
  g.reset();
  ok("open gate takes holds", g.hold("x", Promise.resolve()) === true);
}

// 2. nothing held (Dragonslayer, battle maps): the wait is immediate
{
  const g = mk(); g.reset();
  const r = await g.wait();
  ok("no holds: not timed out", r.timedOut === false && r.ms === 0 && r.holds.length === 0, r);
  ok("closes after its wait", g.open === false);
  ok("nothing to say", describeWait(r) === null);
}

// 3. waits for the slowest hold, holds added while waiting included
{
  const g = mk(); g.reset();
  const art = deferred(), occ = deferred();
  g.hold("painted look storm", art.p);
  let done = null; g.wait().then((r) => { done = r; });
  await advance(500);
  g.hold("walk-behind overlays", occ.p);      // a late canvasReady handler
  art.resolve(); await advance(700);
  ok("still waiting on the late hold", done === null);
  occ.resolve(); await settle();
  ok("resolved once all holds settled", !!done && done.timedOut === false && done.pending.length === 0, done);
  ok("timed each hold", done.holds.find((h) => h.label === "painted look storm")?.ms === 1200, done?.holds);
  const msg = describeWait(done);
  ok("slow holds are logged", msg?.level === "info" && /painted look storm 1200 ms/.test(msg.text), msg);
}

// 4. a hold that never settles (a missing texture): the cap lifts the curtain and says what hung
{
  const g = mk(); g.reset();
  g.hold("painted look storm art", new Promise(() => {}));
  g.hold("fast", Promise.resolve());
  let done = null; g.wait().then((r) => { done = r; });
  await advance(6999);
  ok("not before the cap", done === null);
  await advance(1);
  ok("timed out at the cap", !!done && done.timedOut === true && done.ms === 7000, done);
  ok("names the hung hold", done.pending.length === 1 && done.pending[0] === "painted look storm art", done?.pending);
  const msg = describeWait(done);
  ok("timeout is a warning", msg?.level === "warn" && /still waiting on: painted look storm art/.test(msg.text), msg);
}

// 5. a failed hold does not keep the curtain up
{
  const g = mk(); g.reset();
  g.hold("broken", Promise.reject(new Error("404")));
  g.hold("throws", () => { throw new Error("sync"); });
  const r = await g.wait();
  ok("failed holds count as done", r.timedOut === false && r.holds.every((h) => h.failed), r);
  ok("failures are reported", describeWait(r)?.level === "warn");
}

// 6. a newer cover makes the older wait stale (a quick double scene change)
{
  const g = mk(); g.reset();
  const a = deferred();
  g.hold("old map", a.p);
  let first = null; g.wait().then((r) => { first = r; });
  g.reset();                                     // the next scene change covers again
  const second = g.wait();
  ok("new wait is its own", second !== undefined);
  const r2 = await second;
  ok("new cover: nothing held, immediate", r2.stale === false && r2.holds.length === 0, r2);
  a.resolve(); await settle();
  ok("old wait comes back stale", first?.stale === true, first);
  ok("stale wait says nothing", describeWait(first) === null);
}

// 7. two callers share one wait; close() (battle shatter) drops holds
{
  const g = mk(); g.reset();
  const d = deferred(); g.hold("x", d.p);
  const w1 = g.wait(), w2 = g.wait();
  ok("one shared wait", w1 === w2);
  d.resolve(); await w1;
  g.reset(); g.hold("y", new Promise(() => {}));
  g.close();
  ok("closed: no holds, refuses more", g.size === 0 && g.hold("z", Promise.resolve()) === false);
}

// 8. the timer is cleared when holds finish first (no stray timers piling up)
{
  timers.clear();
  const g = mk(); g.reset(); g.hold("q", Promise.resolve());
  await g.wait();
  ok("no timer left behind", timers.size === 0, timers.size);
}

console.log(`reveal-gate: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
