// node scripts/battle-director/symbols.test.mjs
import assert from "node:assert/strict";
import { roomNeeded, symbolLimit, symbolismLevel, isSymbol, symbolData } from "./symbols.js";
import { SYMBOLS, symbolEffects, symbolismRows, codeOf } from "../../data-migrations/_symbolist-data.js";

const actor = (level) => ({ items: level == null ? [] : [{ name: "Symbolism", system: { props: { level } } }] });
assert.equal(symbolismLevel(actor(null)), 0);
assert.equal(symbolLimit(actor(null)), 0);
assert.equal(symbolLimit(actor(2)), 3);
assert.equal(symbolLimit(actor("1")), 2);

const three = [{ bearerId: "a" }, { bearerId: "b" }, { bearerId: "c" }];
assert.equal(roomNeeded({ active: three, targetIds: ["x"], limit: 3 }).need, 1);
assert.equal(roomNeeded({ active: three, targetIds: ["x", "y"], limit: 3 }).need, 2);
assert.equal(roomNeeded({ active: three, targetIds: ["a"], limit: 3 }).need, 0);            // the new symbol replaces the old one there
assert.equal(roomNeeded({ active: three, targetIds: ["a", "x"], limit: 3 }).need, 1);
assert.deepEqual(roomNeeded({ active: three, targetIds: ["a"], limit: 3 }).candidates.map((c) => c.bearerId), ["b", "c"]);
assert.equal(roomNeeded({ active: [], targetIds: ["x"], limit: 2 }).need, 0);

assert.equal(isSymbol({ flags: { "fabula-ultima-companion": { symbol: { key: "truth" } } } }), true);
assert.equal(isSymbol({ disabled: true, flags: { "fabula-ultima-companion": { symbol: { key: "truth" } } } }), false);
assert.equal(symbolData({ flags: {} }), null);

// every code the menus can set has an effect template, and every ref names a row
const rows = symbolismRows(), labels = new Set(rows.map((r) => r.effect_label));
const codes = new Set(SYMBOLS.flatMap((s) => symbolEffects(s).map((e) => e.flags["fabula-ultima-companion"].symbol.code)));
assert.equal(new Set(SYMBOLS.flatMap((s) => symbolEffects(s).map((e) => e._id))).size, codes.size);
for (const r of rows) {
  for (const ref of String(r.menu_option_refs ?? r.chain_steps ?? "").split(",").map((x) => x.trim()).filter(Boolean)) assert.ok(labels.has(ref), `${r.effect_label} → ${ref}`);
  const m = /^sy_set_(\d+)$/.exec(r.effect_label);
  if (m) { assert.ok(codes.has(Number(m[1])), r.effect_label); assert.equal(r.prompt_min, m[1]); assert.equal(r.prompt_max, m[1]); }
}
for (const s of SYMBOLS) for (const e of symbolEffects(s)) assert.equal(e._id.length, 16, e._id);
assert.equal(codeOf(SYMBOLS[1], 5), 205);
console.log("symbols: ok");
