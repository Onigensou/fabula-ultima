// node scripts/shared/shield-badge.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
ctx.globalThis = ctx;
vm.runInNewContext(readFileSync(new URL("./shield-badge.js", import.meta.url), "utf8"), ctx);
const B = ctx.FUShieldBadge;

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

t("read: positive shield only; type ignored (one look)", () => {
  assert.deepEqual({ ...B.read({ shield_value: 10, shield_type: "Physical" }) }, { v: 10 });
  assert.deepEqual({ ...B.read({ system: { props: { shield_value: "12", shield_type: "Magical" } } }) }, { v: 12 });
  assert.equal(B.read({ shield_value: 0 }), null);
  assert.equal(B.read({ shield_value: -3 }), null);
  assert.equal(B.read({}), null);
  assert.equal(B.read(null), null);
  assert.equal(B.read({ shield_value: 9.6 }).v, 10);
});

t("html: badge with number and tooltip; empty with no shield", () => {
  const h = B.html({ shield_value: 10, shield_type: "Physical" }, { cls: "x-sh" });
  assert.match(h, /^<span class="x-sh" data-st="shield"/);
  assert.match(h, /<b>10<\/b><\/span>$/);
  assert.match(h, /Shield 10/);
  assert.match(B.html({ shield_value: 5, shield_type: "magic" }), /class="fu-shb" /);
  assert.equal(B.html({ shield_value: 0 }), "");
});

t("html: shield_type text never reaches the markup", () => {
  assert.ok(!B.html({ shield_value: 3, shield_type: "<b>x" }).includes("<b>x"));
});

const L = (o) => JSON.parse(JSON.stringify(B.barLayout(o)));

t("barLayout: room left: segment from the HP edge to HP + shield", () => {
  assert.deepEqual(L({ hp: 121, shield: 10, full: 140 }), { fill: 86.4286, seg: { left: 86.4286, width: 7.1429 } });
  assert.deepEqual(L({ hp: 50, shield: 20, full: 100, fit: "cover" }), { fill: 50, seg: { left: 50, width: 20 } });
});

t("barLayout squeeze (default): full HP still shows the shield; the scale grows to HP + shield", () => {
  assert.deepEqual(L({ hp: 100, shield: 25, full: 100 }), { fill: 80, seg: { left: 80, width: 20 } });
  assert.deepEqual(L({ hp: 95, shield: 20, full: 100 }), { fill: 82.6087, seg: { left: 82.6087, width: 17.3913 } });
});

t("barLayout cover: the scale stays Max HP; the segment covers the end of the green", () => {
  assert.deepEqual(L({ hp: 100, shield: 25, full: 100, fit: "cover" }), { fill: 100, seg: { left: 75, width: 25 } });
  assert.deepEqual(L({ hp: 30, shield: 150, full: 100, fit: "cover" }), { fill: 30, seg: { left: 0, width: 100 } });
});

t("barLayout: no shield / no scale; KO shows the shield from 0", () => {
  assert.deepEqual(L({ hp: 50, shield: 0, full: 100 }), { fill: 50, seg: null });
  assert.deepEqual(L({ hp: 50, shield: 10, full: 0 }), { fill: 0, seg: null });
  assert.deepEqual(L({ hp: 0, shield: 10, full: 100 }), { fill: 0, seg: { left: 0, width: 10 } });
  assert.deepEqual(L({ hp: 0, shield: 300, full: 100 }), { fill: 0, seg: { left: 0, width: 100 } });
});

console.log(`\n${n} checks passed`);
