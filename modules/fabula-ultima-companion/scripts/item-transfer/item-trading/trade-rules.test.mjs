// node scripts/item-transfer/item-trading/trade-rules.test.mjs
import assert from "node:assert/strict";
import { newSession, reduce, settleCheck, bothReady, itemRefusal, LOCK_MS, MAX_ITEMS, sideOf } from "./trade-rules.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };
const bag = (extra = {}) => ({ inBag: true, inventory: true, worn: false, type: "consumable", held: 5, ...extra });
const open = (sys = {}) => { const s = newSession({ id: "t1", a: { userId: "ua", actorId: "A", ...sys.a }, b: { userId: "ub", actorId: "B", ...sys.b }, now: 0 }); s.state = "open"; return s; };
const step = (s, side, op, args, now = 10000) => { const r = reduce(s, side, op, args, now); return r; };

t("only your own bag items, not equipped, not Key Items", () => {
  assert.equal(itemRefusal(bag({ inBag: false })), "not-yours");
  assert.equal(itemRefusal(bag({ inventory: false })), "not-an-item");
  assert.equal(itemRefusal(bag({ worn: true })), "equipped");
  assert.equal(itemRefusal(bag({ type: "key" })), "key");
  assert.equal(itemRefusal(bag()), "");
  assert.equal(itemRefusal(null, { system: true }), "");   // the GM side gives from the world
});

t("an offer never shows more than you carry, across repeated drops", () => {
  let s = open();
  s = step(s, "a", "add", { itemId: "i1", qty: 3, info: bag() }).session;
  const r = step(s, "a", "add", { itemId: "i1", qty: 3, info: bag() });
  assert.equal(r.error, "none-left");
  s = step(s, "a", "add", { itemId: "i1", qty: 2, info: bag() }).session;
  assert.deepEqual(s.offers.a.map((o) => o.qty), [5]);
});

t("at most MAX_ITEMS different items per side; more of one already offered still fits", () => {
  let s = open();
  for (let i = 0; i < MAX_ITEMS; i++) s = step(s, "a", "add", { itemId: "i" + i, qty: 1, info: bag() }).session;
  assert.equal(step(s, "a", "add", { itemId: "extra", qty: 1, info: bag() }).error, "full");
  assert.equal(step(s, "a", "add", { itemId: "i0", qty: 1, info: bag() }).error, "");
  assert.equal(step(s, "b", "add", { itemId: "j", qty: 1, info: bag() }).error, "");
});

t("take an item back", () => {
  let s = open();
  s = step(s, "a", "add", { itemId: "i1", qty: 1, info: bag() }).session;
  s = step(s, "a", "remove", { itemId: "i1" }).session;
  assert.equal(s.offers.a.length, 0);
  assert.equal(step(s, "a", "remove", { itemId: "i1" }).error, "not-in-offer");
});

t("zenit is capped at the wallet; the GM side has no wallet", () => {
  const s = open({ b: { system: true, actorId: null } });
  assert.equal(step(s, "a", "zenit", { amount: 501, wallet: 500 }).error, "zenit-short");
  assert.equal(step(s, "a", "zenit", { amount: 500, wallet: 500 }).session.zenit.a, 500);
  assert.equal(step(s, "b", "zenit", { amount: 99999 }).session.zenit.b, 99999);
});

t("any change clears both Ready marks and bumps the revision", () => {
  let s = open();
  s = step(s, "a", "ready", { rev: 0 }, 9000).session;
  s = step(s, "b", "ready", { rev: 0 }, 9000).session;
  assert.ok(bothReady(s));
  s = step(s, "b", "zenit", { amount: 10, wallet: 50 }, 9500).session;
  assert.deepEqual([s.ready.a, s.ready.b, s.rev], [false, false, 1]);
});

t("Ready for an offer you did not see is refused (the confirm race)", () => {
  let s = open();
  const seen = s.rev;
  s = step(s, "b", "add", { itemId: "j", qty: 1, info: bag() }, 1000).session;   // B swaps just before A's click lands
  assert.equal(step(s, "a", "ready", { rev: seen }, 9000).error, "stale");
  assert.equal(step(s, "a", "ready", { rev: s.rev }, 9000).error, "");
});

t("Ready is locked for LOCK_MS after the OTHER side changed something", () => {
  let s = open();
  s = step(s, "b", "add", { itemId: "j", qty: 1, info: bag() }, 5000).session;
  assert.equal(step(s, "a", "ready", { rev: s.rev }, 5000 + LOCK_MS - 1).error, "locked");
  assert.equal(step(s, "a", "ready", { rev: s.rev }, 5000 + LOCK_MS).error, "");
  // your own change does not lock you
  s = step(s, "a", "add", { itemId: "i", qty: 1, info: bag() }, 8000).session;
  assert.equal(step(s, "a", "ready", { rev: s.rev }, 8001).error, "");
});

t("nothing changes once the trade is closed, and a request must be opened first", () => {
  const asking = newSession({ id: "x", a: { userId: "ua" }, b: { userId: "ub" }, now: 0 });
  assert.equal(step(asking, "a", "add", { itemId: "i", qty: 1, info: bag() }).error, "not-open");
  let s = open();
  s = step(s, "b", "cancel").session;
  assert.equal(s.state, "cancelled");
  assert.equal(s.reason, "cancelled-by-b");
  assert.equal(step(s, "a", "zenit", { amount: 1, wallet: 9 }).error, "closed");
});

t("settle: everything must still be there, all or nothing", () => {
  let s = open();
  s = step(s, "a", "add", { itemId: "i1", qty: 2, info: bag() }).session;
  s = step(s, "b", "zenit", { amount: 300, wallet: 300 }).session;
  assert.ok(settleCheck(s, { a: { items: { i1: bag({ held: 2 }) }, wallet: 0 }, b: { items: {}, wallet: 300 } }).ok);
  const gone = settleCheck(s, { a: { items: { i1: bag({ held: 1 }) }, wallet: 0 }, b: { items: {}, wallet: 300 } });
  assert.deepEqual(gone.problems.map((p) => p.reason), ["none-left"]);
  const equipped = settleCheck(s, { a: { items: { i1: bag({ held: 2, worn: true }) }, wallet: 0 }, b: { items: {}, wallet: 300 } });
  assert.deepEqual(equipped.problems.map((p) => p.reason), ["equipped"]);
  const spent = settleCheck(s, { a: { items: { i1: bag({ held: 2 }) }, wallet: 0 }, b: { items: {}, wallet: 299 } });
  assert.deepEqual(spent.problems.map((p) => [p.side, p.reason]), [["b", "zenit-short"]]);
  const missing = settleCheck(s, { a: { items: {} }, b: { wallet: 300 } });
  assert.deepEqual(missing.problems.map((p) => p.reason), ["not-yours"]);
});

t("sideOf finds the participant", () => {
  const s = open();
  assert.equal(sideOf(s, "ua"), "a"); assert.equal(sideOf(s, "ub"), "b"); assert.equal(sideOf(s, "uc"), null);
});

console.log(`\n${n} checks passed`);
