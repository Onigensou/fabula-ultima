// node scripts/action-reader/highest-current-hp-focus.test.mjs
// `highest_current_hp` focus: strict pick of the most CURRENT HP (tie: highest Max HP, then pool order).
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

globalThis.foundry = { utils: { deepClone: (o) => JSON.parse(JSON.stringify(o)), mergeObject: (a, b) => ({ ...a, ...b }), getProperty: () => undefined } };
globalThis.CONFIG = { statusEffects: [] };
globalThis.game = { combat: null, user: { isGM: true }, actors: { get: () => null } };
const here = path.dirname(fileURLToPath(import.meta.url));
const imp = (p) => import(pathToFileURL(path.join(here, p)).href);
const { narrowToHighestCurrentHp: narrow, patternTargetFocusOptions } = await imp("actionReader-buildAndPickTargets.js");
const guard = await imp("../csb-extensions/csb-pattern-condition-guard.js");

let n = 0;
const ok = (label) => { process.stdout.write(`PASS  ${label}\n`); n++; };
const c = (id, hpCurrent, hpMax) => ({ id, hpCurrent, hpMax });
const ids = (l) => l.map((x) => x.id).join(",");

assert.equal(ids(narrow([c("a", 30, 100), c("b", 80, 90), c("c", 50, 500)])), "b"); ok("picks highest current HP, not highest max");
assert.equal(ids(narrow([c("a", 80, 90), c("b", 80, 200), c("c", 10, 999)])), "b"); ok("tie on current -> highest Max");
assert.equal(ids(narrow([c("a", 80, 100), c("b", 80, 100)])), "a"); ok("full tie -> pool order (first)");
assert.equal(ids(narrow([c("a", 0, 999), c("b", 5, 10)])), "b"); ok("0-HP candidate never wins");
assert.equal(ids(narrow([c("a", 0, 5), c("b", 0, 9)])), "a,b"); ok("all 0 HP -> pool untouched (fail-open)");
assert.deepEqual(narrow([]), []); ok("empty pool stays empty");
assert.deepEqual(narrow(undefined), []); ok("undefined pool -> empty");
const pool = [c("a", 1, 2), c("b", 3, 4)];
narrow(pool); assert.equal(pool.length, 2); ok("input not mutated");

const keys = patternTargetFocusOptions().map((o) => o.key);
for (const k of ["auto", "lowest_hp", "highest_hp", "highest_max_hp", "highest_current_hp"]) assert.ok(keys.includes(k), k);
ok("option list holds highest_hp, highest_max_hp (unchanged) and highest_current_hp");
assert.ok(guard.WIDENED_FOCUS.includes("highest_current_hp") && guard.WIDENED_FOCUS.includes("highest_max_hp")); ok("guard WIDENED_FOCUS lists both");
const flat = { "system.props.action_pattern_table.r1.action_pattern_target_focus": "highest_current_hp" };
const g = guard.guardPatternChange(flat, { r1: { action_pattern_target_focus: "highest_current_hp" } }, { installed: false });
assert.ok(Array.isArray(g.strip)); ok("guard accepts the new value as a widened one");

process.stdout.write(`\n${n} passed\n`);
