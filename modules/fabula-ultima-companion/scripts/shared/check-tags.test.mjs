// node scripts/shared/check-tags.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
vm.runInThisContext(read("./check-tags.js"));
const T = globalThis.ONI.CheckTags;
const keys = T.LIST.map((t) => t.key);

// Saved in event rows and gear: these must never go away.
for (const k of ["any", "study", "stealth", "strength", "mobility", "intimidation", "tracking", "lockpick", "dancing",
  "stealing", "cooking", "repair", "digging", "persuade", "appearance"]) assert.ok(T.has(k), `kept: ${k}`);
for (const k of ["perception", "endurance", "resolve", "deception", "empathy", "medicine"]) assert.ok(T.has(k), `new: ${k}`);
assert.equal(keys.length, 21);
assert.equal(new Set(keys).size, 21, "no duplicate keys");
assert.equal(T.has(""), false);
assert.equal(T.has("nonsense"), false);
for (const t of T.LIST) {
  assert.match(t.key, /^[a-z]+$/);
  assert.ok(t.label && t.icon && t.hint, t.key);
  assert.doesNotMatch(T.tip(t), /["<>&]/, "goes into a title attribute as is");
}
const sel = (h) => [...h.matchAll(/<option value="([^"]*)"[^>]* selected>/g)].map((m) => m[1]);
assert.deepEqual(sel(T.optionsHTML("empathy")), ["empathy"]);
assert.deepEqual(sel(T.optionsHTML("")), [""]);
assert.deepEqual(sel(T.optionsHTML(undefined)), [""]);
assert.equal((T.optionsHTML().match(/<option /g) ?? []).length, 22);

// Loads ahead of the classic scripts that read it.
const s = JSON.parse(read("../../module.json")).scripts;
const at = (p) => { const i = s.indexOf(p); assert.ok(i >= 0, p); return i; };
assert.ok(at("scripts/shared/check-tags.js") < at("scripts/check-requester/cr-sidebar-button.js"));
assert.ok(at("scripts/shared/check-tags.js") < at("scripts/event-system/event-rows-check.js"));
console.log("check-tags: ok");
