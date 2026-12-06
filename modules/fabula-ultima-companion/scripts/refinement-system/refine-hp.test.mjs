// node scripts/refinement-system/refine-hp.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
ctx.globalThis = ctx;
vm.runInNewContext(readFileSync(new URL("./refine-hp.js", import.meta.url), "utf8"), ctx);
const { hpAfterMaxChange: f } = ctx["oni.RefineHp"];

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

t("gain: full stays full (Zarg 123/123, +20)", () => assert.equal(f({ hp: 123, maxBefore: 123, maxAfter: 143 }), 143));
t("gain: wounded keeps the same wound", () => assert.equal(f({ hp: 75, maxBefore: 100, maxAfter: 102 }), 77));
t("loss: drops by the same amount", () => assert.equal(f({ hp: 100, maxBefore: 150, maxAfter: 100 }), 50));
t("loss: never below 1", () => assert.equal(f({ hp: 10, maxBefore: 150, maxAfter: 100 }), 1));
t("loss: already at 1 stays (no change)", () => assert.equal(f({ hp: 1, maxBefore: 150, maxAfter: 100 }), null));
t("no swap heal: equip then unequip returns to the start", () => {
  const a = f({ hp: 50, maxBefore: 100, maxAfter: 150 });
  assert.equal(a, 100);
  assert.equal(f({ hp: a, maxBefore: 150, maxAfter: 100 }), 50);
});
t("over max (stale) is capped by the new max", () => assert.equal(f({ hp: 200, maxBefore: 143, maxAfter: 150 }), 150));
t("fallen stays fallen", () => {
  assert.equal(f({ hp: 0, maxBefore: 100, maxAfter: 120 }), null);
  assert.equal(f({ hp: 0, maxBefore: 120, maxAfter: 100 }), null);
});
t("no Max HP change / bad input → null", () => {
  assert.equal(f({ hp: 50, maxBefore: 100, maxAfter: 100 }), null);
  assert.equal(f({ hp: "x", maxBefore: 100, maxAfter: 120 }), null);
  assert.equal(f({}), null);
  assert.equal(f(), null);
});
t("string numbers (CSB props) work", () => assert.equal(f({ hp: "123", maxBefore: "123", maxAfter: "143" }), 143));

console.log(`\n${n} checks passed`);
