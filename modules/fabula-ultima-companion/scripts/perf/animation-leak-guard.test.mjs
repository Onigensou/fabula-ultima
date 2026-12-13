// node animation-leak-guard.test.mjs : the guard still tracks what it tracked, and costs no timing object per call.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert";

const src = fs.readFileSync(new URL("./animation-leak-guard.js", import.meta.url), "utf8");
let calls = 0;
function load() {
  calls = 0;
  const intervals = [];
  class Element {}
  Element.prototype.animate = function (kf, o) {
    // the real getComputedTiming: fill 'auto' resolves to 'none'; a number is a duration
    const opts = typeof o === "number" ? { duration: o } : (o || {});
    const t = { fill: opts.fill && opts.fill !== "auto" ? opts.fill : "none", iterations: opts.iterations ?? 1 };
    const el = this;
    return { playState: "running", effect: { target: el, getComputedTiming: () => { calls++; return t; } }, cancel() { this.playState = "idle"; }, finished: Promise.resolve() };
  };
  const g = { Element, setInterval: (f) => intervals.push(f), console, performance };
  g.globalThis = g; vm.createContext(g); vm.runInContext(src, g);
  return { g, Element, intervals };
}

const cases = [
  [undefined, false], [500, false], [{ duration: 1 }, false], [{ fill: "none" }, false], [{ fill: "backwards" }, false],
  [{ fill: "forwards" }, true], [{ fill: "both" }, true], [{ iterations: Infinity }, true], [{ iterations: 3 }, false], [{ fill: "auto", iterations: 2 }, false],
  [{ iterations: "Infinity" }, false],   // falls to the exact check
];
const { g, Element, intervals } = load();
const el = new Element();
for (const [o, want] of cases) {
  const before = g.__fuAnimGuard.tracked;
  el.animate([], o);
  assert.strictEqual(g.__fuAnimGuard.tracked - before, want ? 1 : 0, JSON.stringify(o));
}
console.log("tracking decisions ok:", cases.length);

// sweep: off-page element is cancelled after two sweeps, on-page is kept
const a1 = el.animate([], { fill: "both" }); el.isConnected = true;
const el2 = new Element(); el2.isConnected = false; const a2 = el2.animate([], { fill: "both" });
intervals[0](); intervals[0]();
assert.strictEqual(a2.playState, "idle"); assert.strictEqual(a1.playState, "running");
assert.ok(g.__fuAnimGuard.cancelled >= 1);
console.log("sweep ok");

// timing: 500 calls, exact-check calls avoided
const { Element: E2 } = load(); const e = new E2();
const t0 = performance.now(); for (let i = 0; i < 500; i++) e.animate([], { duration: 100, fill: "both" });
console.log("500 calls, getComputedTiming calls:", calls, `(old guard: 500), ${(performance.now() - t0).toFixed(2)} ms`);
assert.strictEqual(calls, 0);
