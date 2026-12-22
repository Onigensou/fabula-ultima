import test from "node:test";
import assert from "node:assert/strict";
import { createRunStaleness, STALE_HIDDEN_MS } from "./run-staleness.js";

function fakeDoc(state = "visible") {
  const ls = new Set();
  return {
    visibilityState: state,
    addEventListener: (t, f) => { if (t === "visibilitychange") ls.add(f); },
    removeEventListener: (t, f) => { if (t === "visibilitychange") ls.delete(f); },
    set(s) { this.visibilityState = s; for (const f of ls) f(); },
    get listeners() { return ls.size; },
  };
}
const clock = () => { let t = 0; const now = () => t; now.add = (ms) => { t += ms; }; return now; };

test("a run that stays visible is never stale", () => {
  const doc = fakeDoc(), now = clock();
  const r = createRunStaleness({ doc, now });
  now.add(10_000);
  assert.equal(r.isStale(), false);
});

test("a glance away shorter than the threshold keeps the run's sounds", () => {
  const doc = fakeDoc(), now = clock();
  const r = createRunStaleness({ doc, now });
  doc.set("hidden"); now.add(STALE_HIDDEN_MS - 1); doc.set("visible");
  assert.equal(r.isStale(), false);
});

test("hidden past the threshold: stale while hidden, and stays stale once shown again", () => {
  const doc = fakeDoc(), now = clock();
  const r = createRunStaleness({ doc, now });
  doc.set("hidden"); now.add(STALE_HIDDEN_MS);
  assert.equal(r.isStale(), true);
  doc.set("visible"); now.add(5);
  assert.equal(r.isStale(), true);
});

test("latches even when nobody asked while hidden (parked branches only ask on return)", () => {
  const doc = fakeDoc(), now = clock();
  const r = createRunStaleness({ doc, now });
  doc.set("hidden"); now.add(10_000); doc.set("visible");
  assert.equal(r.isStale(), true);
});

test("short glances do not add up", () => {
  const doc = fakeDoc(), now = clock();
  const r = createRunStaleness({ doc, now });
  for (let i = 0; i < 5; i++) { doc.set("hidden"); now.add(300); doc.set("visible"); now.add(100); }
  assert.equal(r.isStale(), false);
});

test("a run that starts hidden counts from its own start", () => {
  const doc = fakeDoc("hidden"), now = clock();
  now.add(60_000);
  const r = createRunStaleness({ doc, now });
  assert.equal(r.isStale(), false);
  now.add(STALE_HIDDEN_MS);
  assert.equal(r.isStale(), true);
});

test("dispose removes the listener; no document is fine", () => {
  const doc = fakeDoc();
  const r = createRunStaleness({ doc, now: clock() });
  assert.equal(doc.listeners, 1);
  r.dispose();
  assert.equal(doc.listeners, 0);
  const bare = createRunStaleness({ doc: undefined, now: clock() });
  assert.equal(bare.isStale(), false);
  bare.dispose();
});
