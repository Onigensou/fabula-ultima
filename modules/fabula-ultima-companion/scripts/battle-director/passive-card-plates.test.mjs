// ============================================================================
// Passive card plates: what a new card is allowed to wait for.
//
//     node scripts/battle-director/passive-card-plates.test.mjs
//
// Bare Node, no Foundry. A new passive card waits (up to PLATE_WAIT) while one of
// the director-surfaces kinds in passive-card-config.js `plates` is registered,
// and a passive cannot join a live card meanwhile. That only works for kinds
// that end by themselves.
//
// The docked round bar ("round-banner") is registered for the whole round. While
// it was on the list (v1.0.521 to v1.0.708) every card after Round 1 came 1.5 s
// late on every client and replaced its character's card instead of joining it;
// on the GM a rewind hid the bug until the next round. Recorded on 2026-11-28:
// 121 of 132 cards on a player client waited a median 1.56 s.
//
// This reads the source for how each surface kind is registered and holds the
// list to timed animations plus the battle loader.
// ============================================================================
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PASSIVE_CARD_CONFIG as CFG } from "./passive-card-ui/passive-card-config.js";

const here = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log(`  ok   ${name}`); };

// Every .js under battle-director (tests aside), read once.
function sources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (e.name.endsWith(".js")) out.push([path.relative(here, p).replace(/\\/g, "/"), fs.readFileSync(p, "utf8")]);
  }
  return out;
}
const files = sources(here);

// registerAnimation({ kind: "x", durationMs: … }) unregisters itself when the time is up.
// registerSurface({ kind: "x" }) stays until its owner unregisters it.
const timed = new Map();     // kind → file
const held = new Map();      // kind → file
for (const [file, text] of files) {
  for (const m of text.matchAll(/registerAnimation\(\{\s*(?:id\s*:[^,}]+,\s*)?kind:\s*"([^"]+)"\s*,\s*durationMs\s*:/g)) timed.set(m[1], file);
  for (const m of text.matchAll(/registerSurface\(\{\s*(?:id\s*:[^,}]+,\s*)?kind:\s*"([^"]+)"/g)) held.set(m[1], file);
}

console.log("passive card plates");

ok("the scan finds the kinds this test is about", () => {
  assert.equal(timed.get("round-plate"), "round-plate.js");
  assert.equal(timed.get("turn-banner"), "turn-start-cue.js");
  assert.equal(held.get("round-banner"), "director-round-banner.js");
  assert.equal(held.get("battle-loader"), "director-battle-loader.js");
});

ok("plates is a frozen list of names", () => {
  assert.ok(Array.isArray(CFG.plates) && CFG.plates.length > 0);
  assert.ok(Object.isFrozen(CFG.plates));
  for (const k of CFG.plates) assert.equal(typeof k, "string");
});

ok("the docked round bar is not a plate", () => {
  assert.ok(!CFG.plates.includes("round-banner"), "\"round-banner\" stays registered for the whole round: a card would wait PLATE_WAIT every time");
});

// The loader is the one held kind a card may wait for: it covers the whole screen and
// hides itself (its own MAX_HOLD failsafe), and nothing fires a passive under it.
const HELD_BUT_BRIEF = new Set(["battle-loader"]);
ok("every plate ends by itself", () => {
  for (const k of CFG.plates) {
    if (HELD_BUT_BRIEF.has(k)) { assert.ok(held.has(k), `"${k}" is not registered anywhere`); continue; }
    assert.ok(timed.has(k), `"${k}" is not a timed animation (registerAnimation with durationMs)` + (held.has(k) ? `; ${held.get(k)} holds it until told to leave` : "; nothing registers it"));
  }
});

ok("the plates the mockup named are still waited for", () => {
  for (const k of ["round-plate", "turn-banner", "battle-loader"]) assert.ok(CFG.plates.includes(k), `"${k}" missing`);
});

ok("the join window fits inside a card's life", () => {
  const T = CFG.timing;
  assert.ok(T.JOIN <= T.HOLD, "a card takes a new line only while it still holds its newest one");
  assert.ok(T.JOIN < T.LIFE_CAP);
  assert.ok(T.MIN_AFTER <= T.HOLD);
});

console.log(`\n${passed} passed`);
