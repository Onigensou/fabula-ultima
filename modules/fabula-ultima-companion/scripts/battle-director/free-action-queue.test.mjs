// node scripts/battle-director/free-action-queue.test.mjs
// Order rules of the free-action queue: FIFO, a caster's follow-up after the
// reactions (afterReactions), and a companion after its user (summonerUuid).
import assert from "node:assert/strict";
import { freeActionQueue as Q } from "./free-action-queue.js";

let n = 0;
const t = (name, fn) => { Q.clear(); fn(); n++; console.log(`ok - ${name}`); };
const req = (id, extra = {}) => ({ reactorActorId: id, reactorActorUuid: `Actor.${id}`, sourceLabel: id, ...extra });
const drain = () => { const out = []; while (!Q.isEmpty()) out.push(Q.dequeue().sourceLabel); return out; };

t("plain FIFO", () => {
  Q.enqueue(req("a")); Q.enqueue(req("b")); Q.enqueue(req("c"));
  assert.deepEqual(drain(), ["a", "b", "c"]);
});

t("companion queued first still acts after its user (Fairy vs Acceleration, 12-05)", () => {
  Q.enqueue(req("fairy", { summonerUuid: "Actor.hina" }));
  Q.enqueue(req("hina"));
  assert.equal(Q.peek().sourceLabel, "hina");
  assert.deepEqual(drain(), ["hina", "fairy"]);
});

t("user passed (nothing queued): the companion acts at once", () => {
  Q.enqueue(req("fairy", { summonerUuid: "Actor.hina" }));
  Q.enqueue(req("zarg"));
  assert.deepEqual(drain(), ["fairy", "zarg"]);
});

t("only the summoner holds the companion; other creatures keep FIFO", () => {
  Q.enqueue(req("zarg"));
  Q.enqueue(req("fairy", { summonerUuid: "Actor.hina" }));
  Q.enqueue(req("keren"));
  Q.enqueue(req("hina"));
  assert.deepEqual(drain(), ["zarg", "keren", "hina", "fairy"]);
});

t("all of the user's queued actions go first; two summons keep their own order", () => {
  Q.enqueue(req("fairy", { summonerUuid: "Actor.hina" }));
  Q.enqueue(req("sylph", { summonerUuid: "Actor.hina" }));
  Q.enqueue(req("hina", { sourceLabel: "hina1" }));
  Q.enqueue(req("hina", { sourceLabel: "hina2" }));
  assert.deepEqual(drain(), ["hina1", "hina2", "fairy", "sylph"]);
});

t("afterReactions still waits behind plain requests", () => {
  Q.enqueue(req("bimagus", { afterReactions: true }));
  Q.enqueue(req("ripples"));
  assert.deepEqual(drain(), ["ripples", "bimagus"]);
});

t("a waiting companion still runs when only afterReactions requests remain", () => {
  Q.enqueue(req("hina", { afterReactions: true }));
  Q.enqueue(req("fairy", { summonerUuid: "Actor.hina" }));
  // the user's only request is a post-reaction follow-up: never deadlock
  const first = Q.dequeue().sourceLabel;
  assert.ok(["fairy", "hina"].includes(first));
  assert.equal(Q.size(), 1);
  Q.dequeue();
  assert.ok(Q.isEmpty());
});

t("enqueueFront still jumps the line", () => {
  Q.enqueue(req("a")); Q.enqueueFront(req("b"));
  assert.deepEqual(drain(), ["b", "a"]);
});

console.log(`\n${n} checks passed`);
