import test from "node:test";
import assert from "node:assert/strict";
import { analyseCensus, formatCensus } from "./surface-census.js";

const ev = (t, id, extra = {}) => ({ t, ev: "open", id, kind: "dialog", title: "", text: "", sel: ".dialog", decision: true, ...extra });
const close = (t, id) => ({ t, ev: "close", id });

test("a decision about a connected player's PC that only opened on the GM is flagged", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Zarg: Double Shot orbment" }), close(1500, "s1")] },
      { user: "Rinri", isGM: false, events: [] },
    ],
    owners: { Zarg: ["Rinri"] },
  });
  assert.equal(r.warnings.length, 1);
  assert.equal(r.warnings[0].code, "gm-only-decision");
  assert.deepEqual(r.warnings[0].owners, ["Rinri"]);
});

test("the same decision also reaching the owner is fine (GM mirror allowed)", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Zarg: Double Shot" }), close(1200, "s1")] },
      { user: "Rinri", isGM: false, events: [ev(1300, "s1", { title: "Double Shot" })] },
    ],
    owners: { Zarg: ["Rinri"] },
  });
  assert.equal(r.warnings.length, 0);
});

test("owner offline: the GM deciding is correct, no warning", () => {
  const r = analyseCensus({
    clients: [{ user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Zarg: Double Shot" }), close(1200, "s1")] }],
    owners: { Zarg: ["Rinri"] },
  });
  assert.equal(r.warnings.length, 0);
});

test("non-decision surfaces (no buttons) are never wrong-client", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Zarg takes 20", decision: false }), close(1100, "s1")] },
      { user: "Rinri", isGM: false, events: [] },
    ],
    owners: { Zarg: ["Rinri"] },
  });
  assert.equal(r.warnings.length, 0);
});

test("silent wait: GM decides for 5 s, players see nothing (Hinder shape)", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Hinder: pick a status" }), close(6000, "s1")] },
      { user: "Rinri", isGM: false, events: [] },
    ],
    owners: {},
  });
  assert.equal(r.warnings.map((w) => w.code).join(), "silent-wait");
});

test("silent wait is cleared by any player-side surface (a waiting banner)", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1000, "s1", { title: "Hinder: pick a status" }), close(6000, "s1")] },
      { user: "Rinri", isGM: false, events: [ev(1200, "s9", { title: "GM is choosing…", decision: false, kind: "overlay" })] },
    ],
    owners: {},
  });
  assert.equal(r.warnings.length, 0);
});

test("matrix counts per client and formats", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(1, "s1", { title: "Reaction" }), close(2, "s1")] },
      { user: "Rinri", isGM: false, events: [ev(1, "s1", { title: "Reaction" })] },
      { user: "Spectator", isGM: false, events: [] },
    ],
  });
  assert.deepEqual(r.matrix, [{ surface: "dialog: Reaction", GM: 1, Rinri: 1, Spectator: 0 }]);
  assert.match(formatCensus(r, ["GM", "Rinri", "Spectator"]), /dialog: Reaction/);
});

test("an earlier, unrelated player prompt does not excuse a later GM-only decision", () => {
  const r = analyseCensus({
    clients: [
      { user: "GM", isGM: true, events: [ev(5000, "s2", { title: "Zarg orbment" }), close(6000, "s2")] },
      { user: "Rinri", isGM: false, events: [ev(1500, "s1", { title: "some other prompt" }), close(4800, "s1")] },
    ],
    owners: { Zarg: ["Rinri"] },
  });
  assert.equal(r.warnings.filter((w) => w.code === "gm-only-decision").length, 1);
});
