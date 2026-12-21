import test from "node:test";
import assert from "node:assert/strict";
import * as P from "./playtest-probe-rules.js";

test("a declared row whose trigger is never scanned reads never-triggered", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "Fafnir", [{ carrierName: "Storm Gathering", rowKey: "0", trigger: "creature_lose_resource", mode: "force" }]);
  const r = P.buildCoverageReport(s);
  assert.equal(r.reactions.length, 1);
  assert.equal(r.reactions[0].verdict, "never-triggered");
  assert.equal(r.reactions[0].triggerEmitted, 0);
});

test("verdict ladder: filtered-out < always-refused < offered-unused < fired", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "A", [
    { carrierName: "F", rowKey: "0", trigger: "t" },
    { carrierName: "R", rowKey: "0", trigger: "t" },
    { carrierName: "O", rowKey: "0", trigger: "t" },
    { carrierName: "X", rowKey: "0", trigger: "t" },
  ]);
  P.recordFiltered(s, { actorName: "A", carrierName: "F", rowKey: "0", filter: "source_skill" });
  P.recordScan(s, { actorName: "A", trigger: "t", candidates: [
    { carrierName: "R", rowKey: "0", available: false, unavailableReason: "Conditions not met" },
    { carrierName: "O", rowKey: "0", available: true },
    { carrierName: "X", rowKey: "0", available: true },
  ] });
  P.recordFire(s, { actorName: "A", carrierName: "X", rowKey: "0", ok: true });
  const by = Object.fromEntries(P.buildCoverageReport(s).reactions.map((r) => [r.carrier, r]));
  assert.equal(by.F.verdict, "filtered-out");
  assert.deepEqual(by.F.filtered, ["source_skill ×1"]);
  assert.equal(by.R.verdict, "always-refused");
  assert.deepEqual(by.R.refused, ["Conditions not met ×1"]);
  assert.equal(by.O.verdict, "offered-unused");
  assert.equal(by.X.verdict, "fired");
});

test("report sorts the problems first", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "A", [{ carrierName: "Fired", rowKey: "0", trigger: "t" }, { carrierName: "Dead", rowKey: "0", trigger: "t" }]);
  P.recordFire(s, { actorName: "A", carrierName: "Fired", rowKey: "0", ok: true });
  const r = P.buildCoverageReport(s);
  assert.equal(r.reactions[0].carrier, "Dead");
});

test("ledger gap: MP spent with no creature_lose_resource(mp) is flagged (Storm Gathering shape)", () => {
  const s = P.createProbeStore();
  P.recordResourceDelta(s, { actorKey: "fafnir", actorName: "Fafnir", resource: "mp", before: 200, after: 140 });
  P.recordResourceDelta(s, { actorKey: "fafnir", actorName: "Fafnir", resource: "hp", before: 900, after: 850 });
  P.recordLedger(s, { actorKey: "fafnir", resource: "hp", direction: "loss", amount: 50 });
  const gaps = P.checkLedgerGaps(s);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].code, "ledger-gap");
  assert.match(gaps[0].message, /Fafnir lost 60 MP/);
});

test("ledger gap names when it happened", () => {
  const s = P.createProbeStore();
  P.recordResourceDelta(s, { actorKey: "f", actorName: "Fairy", resource: "hp", before: 10, after: 25, context: { round: 2, state: "TURN_START", lastAction: "Hina: Heal" } });
  assert.match(P.checkLedgerGaps(s)[0].message, /Seen at: R2 TURN_START after "Hina: Heal"/);
});

test("ledger: a partial mismatch is NOT a gap (overkill is capped)", () => {
  const s = P.createProbeStore();
  P.recordResourceDelta(s, { actorKey: "a", actorName: "A", resource: "hp", before: 10, after: 0 });
  P.recordLedger(s, { actorKey: "a", resource: "hp", direction: "loss", amount: 35 });
  assert.equal(P.checkLedgerGaps(s).length, 0);
});

test("round condition read as 0 during BD round >= 1 warns once (Ruinous Breath shape)", () => {
  const s = P.createProbeStore();
  const row = { actionName: "Ruinous Breath", rowIndex: 3, conditionKey: "round" };
  for (let i = 0; i < 4; i++) P.recordPattern(s, { actorName: "Fafnir", row, passed: false, reason: "0 vs A+Bx", conditionKey: "round", ctxRound: 0, bdRound: 2 });
  const w = s.warnings.filter((x) => x.code === "round-reads-core-combat");
  assert.equal(w.length, 1);
  const r = P.buildCoverageReport(s);
  assert.equal(r.patterns[0].verdict, "never-passed");
  assert.equal(r.patterns[0].evaluated, 4);
});

test("round condition with a real round does not warn", () => {
  const s = P.createProbeStore();
  P.recordPattern(s, { actorName: "A", row: { actionName: "X", rowIndex: 0 }, passed: true, conditionKey: "round", ctxRound: 2, bdRound: 2 });
  assert.equal(s.warnings.length, 0);
});

test("unknown condition key warns", () => {
  const s = P.createProbeStore();
  P.recordPattern(s, { actorName: "A", row: { actionName: "X", rowIndex: 0 }, passed: false, conditionKey: "hp_below", reason: 'Unknown condition key "hp_below".' });
  assert.equal(s.warnings[0].code, "unknown-condition");
});

test("pattern rows: used when the actor takes that action", () => {
  const s = P.createProbeStore();
  P.recordPattern(s, { actorName: "Imp", row: { actionName: "Steal", rowIndex: 1 }, passed: true, conditionKey: "always" });
  P.recordPattern(s, { actorName: "Imp", row: { actionName: "Taunt", rowIndex: 2 }, passed: true, conditionKey: "always" });
  P.recordAction(s, { by: "Imp", name: "Steal", kind: "skill", round: 1 });
  const by = Object.fromEntries(P.buildCoverageReport(s).patterns.map((p) => [p.action, p.verdict]));
  assert.equal(by.Steal, "used");
  assert.equal(by.Taunt, "passed-never-picked");
});

test("acting state after the director stopped warns (Nidhogg end-of-fight shape)", () => {
  const s = P.createProbeStore();
  P.recordState(s, { state: "RESOLVE", prev: "CONFIRM", t: 100 });
  P.recordStopped(s, { t: 200 });
  P.recordState(s, { state: "STOPPED", prev: "RESOLVE", t: 201 });
  assert.equal(s.warnings.length, 0);
  P.recordState(s, { state: "DECLARE", prev: "STOPPED", t: 202 });
  assert.equal(s.warnings[0].code, "state-after-stop");
});

test("an accepted row with no effect warns (no-ref)", () => {
  const s = P.createProbeStore();
  P.recordFire(s, { actorName: "Zarg", carrierName: "Counterattack", rowKey: "0", ok: false, reason: "no-ref" });
  assert.equal(s.warnings[0].code, "fire-no-ref");
});

test("warnings dedupe per code+key", () => {
  const s = P.createProbeStore();
  P.addWarning(s, "x", "k", "m");
  P.addWarning(s, "x", "k", "m");
  P.addWarning(s, "x", "k2", "m");
  assert.equal(s.warnings.length, 2);
});

test("text digest lists warnings and never-fired rows", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "Fafnir", [{ carrierName: "Storm Gathering", rowKey: "0", trigger: "creature_lose_resource" }]);
  P.recordResourceDelta(s, { actorKey: "f", actorName: "Fafnir", resource: "mp", before: 50, after: 20 });
  const txt = P.formatCoverageText(P.buildCoverageReport(s));
  assert.match(txt, /ledger-gap/);
  assert.match(txt, /never-triggered\s+Fafnir \/ Storm Gathering #0/);
});

test("a new battle clears the stop mark (several fights in one probe)", () => {
  const s = P.createProbeStore();
  P.recordStopped(s, { t: 10 });
  P.recordStarted(s, { t: 20 });
  P.recordState(s, { state: "DECLARE", prev: "TURN_START", t: 21 });
  assert.equal(s.warnings.length, 0);
  assert.equal(P.buildCoverageReport(s).summary.battles, 1);
});

test("report lists resource movement next to what the ledger heard", () => {
  const s = P.createProbeStore();
  P.recordResourceDelta(s, { actorKey: "h", actorName: "Hina", resource: "mp", before: 40, after: 30 });
  P.recordLedger(s, { actorKey: "h", resource: "mp", direction: "loss", amount: 10 });
  assert.deepEqual(P.buildCoverageReport(s).resources, [{ actor: "Hina", resource: "mp", direction: "loss", amount: 10, events: 1, ledgered: 10 }]);
});

test("gear not in play is inactive, not a filter bug, and hidden from the digest", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "Zarg", [{ carrierName: "Cursed Sword", rowKey: "0", trigger: "turn_start" }]);
  P.recordFiltered(s, { actorName: "Zarg", carrierName: "Cursed Sword", rowKey: "0", filter: "container not in play" });
  const r = P.buildCoverageReport(s);
  assert.equal(r.reactions[0].verdict, "inactive");
  assert.doesNotMatch(P.formatCoverageText(r), /Cursed Sword/);
  assert.match(P.formatCoverageText(r, { showInactive: true }), /Cursed Sword/);
});

test("trigger reached the reactor but the row was never scanned = dropped-silently", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "Hina", [{ carrierName: "Instability", rowKey: "0", trigger: "creature_completes_action" }]);
  P.recordTrigger(s, { trigger: "creature_completes_action", reactorName: "Hina" });
  P.recordTrigger(s, { trigger: "creature_completes_action", reactorName: "Zarg" });
  const row = P.buildCoverageReport(s).reactions[0];
  assert.equal(row.verdict, "dropped-silently");
  assert.equal(row.sentToReactor, 1);
});

test("source-skill row whose skill was never used = skill-unused (quiet); used = still filtered-out", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "King Gorger", [{ carrierName: "Elemental Overflow", rowKey: "0", trigger: "creature_status_applied", sourceSkill: "Element Gorge" }]);
  P.recordFiltered(s, { actorName: "King Gorger", carrierName: "Elemental Overflow", rowKey: "0", filter: "source_skill filter failed" });
  let r = P.buildCoverageReport(s);
  assert.equal(r.reactions[0].verdict, "skill-unused");
  assert.doesNotMatch(P.formatCoverageText(r), /Elemental Overflow/);
  P.recordAction(s, { by: "King Gorger", name: "Element Gorge", kind: "Skill", round: 2 });
  r = P.buildCoverageReport(s);
  assert.equal(r.reactions[0].verdict, "filtered-out");
});

test("target-answered rows ignore bystander filter noise", () => {
  const s = P.createProbeStore();
  P.declareReactionRows(s, "Fafnir", [{ carrierName: "Condemn", rowKey: "0", trigger: "creature_targeted_by_action", sourceSkill: "Condemn", responder: "target" }]);
  P.recordFiltered(s, { actorName: "Fafnir", carrierName: "Condemn", rowKey: "0", filter: "source_skill filter failed" });
  assert.equal(P.buildCoverageReport(s).reactions[0].verdict, "never-triggered");
  P.recordScan(s, { actorName: "Fafnir", trigger: "creature_targeted_by_action", candidates: [{ carrierName: "Condemn", rowKey: "0", available: true }] });
  assert.equal(P.buildCoverageReport(s).reactions[0].verdict, "target-choice");
});

test("a write that sets max too is a re-stat, not a heal", () => {
  assert.equal(P.isRestatWrite({ current_hp: 45, max_hp: 45 }, "current_hp"), true);
  assert.equal(P.isRestatWrite({ current_hp: 45 }, "current_hp"), false);
  assert.equal(P.isRestatWrite({ current_mp: 10, max_hp: 45 }, "current_mp"), false);
});
