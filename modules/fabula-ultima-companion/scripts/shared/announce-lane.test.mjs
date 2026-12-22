// node modules/fabula-ultima-companion/scripts/shared/announce-lane.test.mjs
// FU.AnnounceLane: one spot, one card at a time, arrival order, short linger
// while others wait. Real timers (a few seconds).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";

const src = readFileSync(fileURLToPath(new URL("./announce-lane.js", import.meta.url)), "utf8");
vm.runInThisContext(src);
const Lane = globalThis.FU.AnnounceLane;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
const ok = (name) => { pass++; console.log("  ok  ", name); };

// 1. One holder at a time; the next waiter is granted only on release.
{
  const a = await Lane.acquire("orbment");
  let bGot = null;
  Lane.acquire("refinement").then((l) => { bGot = l; });
  await sleep(10);
  assert.equal(bGot, null, "second banner must wait");
  assert.deepEqual(Lane.state(), { holder: "orbment", waiting: ["refinement"] });
  a.release();
  await sleep(0);
  assert.equal(bGot?.owner, "refinement");
  bGot.release();
  await sleep(0);
  assert.deepEqual(Lane.state(), { holder: null, waiting: [] });
  ok("one card at a time, handed over on release");
}

// 2. Arrival order across banners: the older card goes first, even when a
//    banner releases and re-asks in the same tick.
{
  const t0 = Date.now();
  const a = await Lane.acquire("refinement", t0);
  const order = [];
  Lane.acquire("orbment", t0 + 20).then((l) => { order.push(l.owner); l.release(); });
  a.release();
  // refinement's 2nd card arrived before orbment's: re-asked in the same tick
  Lane.acquire("refinement", t0 + 10).then((l) => { order.push(l.owner); l.release(); });
  await sleep(10);
  assert.deepEqual(order, ["refinement", "orbment"]);
  ok("arrival order across banners");
}

// 3. Linger runs in full alone; cut to FAST_MS when someone joins the lane.
{
  const a = await Lane.acquire("crafting");
  let firedAt = 0;
  const start = Date.now();
  a.linger(5000, () => { firedAt = Date.now(); });
  await sleep(300);
  assert.equal(a.contended, false);
  let b = null;
  Lane.acquire("healing").then((l) => { b = l; });
  assert.equal(a.contended, true);
  await sleep(Lane.FAST_MS + 200);
  assert.ok(firedAt, "linger should have been cut short");
  const took = firedAt - start;
  assert.ok(took >= Lane.FAST_MS - 20 && took < Lane.FAST_MS + 150, `cut to FAST_MS from arming (took ${took})`);
  a.release();
  await sleep(0);
  assert.equal(b?.owner, "healing");
  // armed while contended: FAST_MS straight away
  let fired2 = 0;
  const s2 = Date.now();
  Lane.acquire("ritual").then((l) => l.release());
  b.linger(4000, () => { fired2 = Date.now(); });
  await sleep(Lane.FAST_MS + 150);
  assert.ok(fired2 && fired2 - s2 < Lane.FAST_MS + 100, "armed while others wait = FAST_MS");
  b.release();
  await sleep(10);
  ok("linger shortened while others wait");
}

// 4. Hover: cancel() stops the exit; a short linger is never lengthened.
{
  const a = await Lane.acquire("orbment");
  let fired = false;
  a.linger(300, () => { fired = true; });
  a.cancel();
  await sleep(400);
  assert.equal(fired, false, "cancel holds the card");
  a.linger(200, () => { fired = true; });
  Lane.acquire("refinement").then((l) => l.release());   // contention: 200 < FAST_MS, untouched
  await sleep(300);
  assert.equal(fired, true);
  a.release();
  a.release();                                            // double release is harmless
  await sleep(10);
  assert.deepEqual(Lane.state(), { holder: null, waiting: [] });
  ok("hover hold + short linger untouched + double release");
}

console.log(`\nannounce-lane: ${pass}/4 passed`);
process.exit(0);
