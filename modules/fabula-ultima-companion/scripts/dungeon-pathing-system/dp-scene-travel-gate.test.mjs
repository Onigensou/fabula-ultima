// isEnabledTeleporter x Story Gate (Fast Travel). The function lives inside an IIFE, so it is cut out of the source.
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("./dp-scene-travel.js", import.meta.url), "utf8");
const m = src.match(/function isEnabledTeleporter\(tile\) \{[\s\S]*?\n  \}\n/);
assert.ok(m, "isEnabledTeleporter not found");
const make = (SG) => new Function("MODULE_ID", "globalThis", `${m[0]}; return isEnabledTeleporter;`)("mod", { oni: SG ? { StoryGate: SG } : {} });
const tile = (o = {}) => ({ flags: { mod: { teleporter: { enabled: true, destination: { sceneId: "S" }, ...o } } } });
const SG = (closed = [], disabled = false) => ({ isClosed: (n) => closed.includes(n), teleporterDisabled: () => disabled });
assert.equal(make(null)(tile()), true, "no StoryGate = old behaviour");
assert.equal(make(null)(tile({ requiresSwitch: "X" })), true);
assert.equal(make(SG())(tile()), true, "before the switch");
assert.equal(make(SG([], true))(tile()), false, "disabledWhen ON");
assert.equal(make(SG(["X"]))(tile({ requiresSwitch: "X" })), false, "requiresSwitch closed");
assert.equal(make(SG())(tile({ requiresSwitch: "X" })), true, "requiresSwitch open");
assert.equal(make(SG([], true))(tile({ enabled: false })), false);
assert.equal(make(SG())(tile({ destination: null })), false);
console.log("dp-scene-travel-gate: ok");
