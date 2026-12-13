import test from "node:test";
import assert from "node:assert/strict";
import { createIdleQueue } from "./desk-chip-warmup.js";

function rig() {
  const slots = []; const ran = [];
  const q = createIdleQueue({ run: (k, a) => ran.push([k, a]), idle: (fn) => slots.push(fn) });
  return { q, ran, slots, slot: () => slots.shift()?.() };
}
test("one job per idle slot, FIFO", () => {
  const { q, ran, slot, slots } = rig();
  q.enqueue("a"); q.enqueue("b"); q.enqueue("c");
  assert.equal(slots.length, 1);
  slot(); assert.deepEqual(ran.map((r) => r[0]), ["a"]);
  slot(); slot(); assert.deepEqual(ran.map((r) => r[0]), ["a", "b", "c"]);
  assert.equal(slots.length, 0); assert.equal(q.pending, 0);
});
test("re-queued key supersedes its older entry (newer wins, runs once)", () => {
  const { q, ran, slot } = rig();
  q.enqueue("a", 1); q.enqueue("b", 1); q.enqueue("a", 2);
  slot(); slot(); slot();
  assert.deepEqual(ran, [["b", 1], ["a", 2]]);
});
test("clear drops pending jobs", () => {
  const { q, ran, slot } = rig();
  q.enqueue("a"); q.clear(); slot();
  assert.equal(ran.length, 0);
});
test("a throwing job does not stall the queue", () => {
  const slots = []; const ran = [];
  const q = createIdleQueue({ run: (k) => { if (k === "a") throw new Error("x"); ran.push(k); }, idle: (f) => slots.push(f) });
  q.enqueue("a"); q.enqueue("b");
  slots.shift()(); slots.shift()();
  assert.deepEqual(ran, ["b"]);
});
