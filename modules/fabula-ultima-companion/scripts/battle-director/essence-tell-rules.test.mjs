import test from "node:test";
import assert from "node:assert/strict";
import * as R from "./essence-tell-rules.js";

test("stack totals read charges by name; other AEs and disabled ones ignored", () => {
  assert.deepEqual(R.stackTotals([{ name: "Strike Stack", charges: 3 }, { name: "Magic Stack", charges: 1 }, { name: "Vajra Stance" }]), { strike: 3, magic: 1 });
  assert.deepEqual(R.stackTotals([{ name: "Strike Stack" }]), { strike: 1, magic: 0 });
  assert.deepEqual(R.stackTotals([{ name: "Magic Stack", charges: 2, disabled: true }]), { strike: 0, magic: 0 });
});

test("lean: none on a tie, side by the leader, lead capped at 4", () => {
  assert.equal(R.leanOf(2, 2), null);
  assert.equal(R.leanOf(0, 0), null);
  assert.deepEqual(R.leanOf(3, 1), { side: "fury", lead: 2, k: 0.6 });
  assert.deepEqual(R.leanOf(0, 1), { side: "focus", lead: 1, k: 0.4 });
  assert.deepEqual(R.leanOf(9, 0), { side: "fury", lead: 4, k: 1 });
});

test("glow: colour by side, stronger with the lead, breathes, fades", () => {
  const f = R.glowParams(R.leanOf(1, 0), 0), b = R.glowParams(R.leanOf(0, 4), 0);
  assert.equal(f.color, 0xff8a28);
  assert.equal(b.color, 0x468cff);
  assert.ok(b.outerStrength > f.outerStrength);
  const lo = R.glowParams(R.leanOf(2, 0), 0).outerStrength, hi = R.glowParams(R.leanOf(2, 0), R.BREATHE_MS / 2).outerStrength;
  assert.ok(hi > lo);
  assert.equal(R.glowParams(R.leanOf(2, 0), 0, 0).outerStrength, 0);
  assert.equal(R.glowParams(null, 0), null);
});

test("charges gained", () => {
  assert.equal(R.chargesGained(undefined, 1), 1);
  assert.equal(R.chargesGained(2, 3), 1);
  assert.equal(R.chargesGained(3, 3), 0);
  assert.equal(R.chargesGained(3, 1), 0);
  assert.equal(R.chargesGained(undefined, 0), 0);
});

test("shift variant + System Message line", () => {
  assert.equal(R.shiftVariant("fury"), "essence_light");
  assert.equal(R.shiftVariant("focus"), "essence_dark");
  assert.equal(R.essenceLine("Deva", "fury"), "Deva's essence slightly shifts towards {w:Light}.");
  assert.equal(R.essenceLine("Deva", "focus"), "Deva's essence slightly shifts towards {w:Dark}.");
});
