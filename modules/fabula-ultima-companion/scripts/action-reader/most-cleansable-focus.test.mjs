// node scripts/action-reader/most-cleansable-focus.test.mjs
// `most_cleansable_debuffs` focus (Fairy's Purifying Glow, 2026-12-05): strict pick of the candidate with the most
// debuffs a cleanse can take; nobody with one = empty pool; ties keep pool order. Plus ANY_ALLY_HURT is wired.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)), mergeObject: (a, b) => ({ ...a, ...b }), getProperty: () => undefined } };
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
const here = path.dirname(fileURLToPath(import.meta.url));
const imp = (p) => import(pathToFileURL(path.join(here, p)).href);
const { narrowToMostCleansable: narrow, patternTargetFocusOptions } = await imp("actionReader-buildAndPickTargets.js");
const guard = await imp("../csb-extensions/csb-pattern-condition-guard.js");

let n = 0;
const ok = (label) => { process.stdout.write(`PASS  ${label}\n`); n++; };
const c = (id, k) => ({ id, k });
const count = (x) => x.k;
const ids = (l) => l.map((x) => x.id).join(",");

assert.equal(ids(narrow([c("a", 1), c("b", 3), c("c", 2)], count)), "b"); ok("picks the most cleansable debuffs");
assert.equal(ids(narrow([c("a", 0), c("b", 2), c("c", 2)], count)), "b"); ok("tie -> pool order (first)");
assert.equal(ids(narrow([c("a", 0), c("b", 0)], count)), ""); ok("nobody with one -> empty (no legal target)");
assert.deepEqual(narrow([], count), []); ok("empty pool stays empty");
assert.deepEqual(narrow(undefined, count), []); ok("undefined pool -> empty");
const pool = [c("a", 1), c("b", 2)];
narrow(pool, count); assert.equal(pool.length, 2); ok("input not mutated");

assert.ok(patternTargetFocusOptions().some((o) => o.key === "most_cleansable_debuffs")); ok("option offered on the sheet");
assert.ok(guard.WIDENED_FOCUS.includes("most_cleansable_debuffs")); ok("guard WIDENED_FOCUS lists it");

const src = readFileSync(path.join(here, "actionReader-buildAndPickTargets.js"), "utf8");
assert.match(src, /focusCtx\.focus === "most_cleansable_debuffs"/); ok("picker applies it");
assert.match(src, /narrowToMostCleansable\(legalCandidates, \(c\) => cleansableDebuffCount\(c\.actor\)\)/); ok("counts with ae-cleanse-rules");
const sf = readFileSync(path.join(here, "../battle-director/skill-formulas.js"), "utf8");
assert.match(sf, /case "ANY_ALLY_HURT":/); ok("ANY_ALLY_HURT formula var exists");

process.stdout.write(`\n${n} passed\n`);
