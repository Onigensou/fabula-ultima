// TileEventRegistry.dispatch x per-tile "Blank after use" (dungeonPathing.blankAfterUse).
// The registry is a browser IIFE that hangs off globalThis.DungeonPathing, so it runs in a fake global.
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("./dp-tile-registry.js", import.meta.url), "utf8");
const g = { DungeonPathing: { MODULE_ID: "mod", PATHING_ROOT_KEY: "dungeonPathing" } };
new Function("globalThis", src)(g);
const R = g.DungeonPathing.TileEventRegistry;
let ran = 0;
R.register("event", { label: "Event", clearAfterTrigger: false, handler: async () => { ran++; } });
R.register("treasure", { label: "Treasure", clearAfterTrigger: true, handler: async () => {} });
R.register("boom", { label: "Boom", clearAfterTrigger: false, handler: async () => { throw new Error("x"); } });
const tile = (flag) => ({ getFlag: (m, k) => (m === "mod" && k === "dungeonPathing.blankAfterUse") ? flag : undefined });

assert.deepEqual(await R.dispatch("event", tile(undefined)), { ok: true, cleared: false }, "Event stays by default");
assert.deepEqual(await R.dispatch("event", tile(true)), { ok: true, cleared: true }, "ticked Event empties");
assert.deepEqual(await R.dispatch("event", tile("true")), { ok: true, cleared: true }, "string true from the form");
assert.deepEqual(await R.dispatch("event", tile(false)), { ok: true, cleared: false });
assert.deepEqual(await R.dispatch("treasure", tile(false)), { ok: true, cleared: true }, "types that clear still clear");
assert.deepEqual(await R.dispatch("event", null), { ok: true, cleared: false }, "no tile doc");
assert.deepEqual(await R.dispatch("boom", tile(true)), { ok: false, cleared: false }, "a failed handler never empties the tile");
assert.equal(ran, 5);
console.log("dp-tile-registry-blank: ok");
