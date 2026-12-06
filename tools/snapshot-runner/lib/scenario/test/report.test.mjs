import { test } from "node:test";
import assert from "node:assert/strict";
import { summarise, formatReport, formatSuiteTable, suiteRow } from "../report.mjs";

const file = { spec: "st-x", verdict: "FAIL", staging: true, result: { verdict: "FAIL", pass: 1, fail: 1, void: 1, total: 3, wallS: 12.5,
  rows: [{ name: "a", status: "pass" }, { name: "b", status: "fail", message: "eq is false", evidence: { actual: 1 } }, { name: "c", status: "void", message: "pre" }],
  fps: { all: { n: 100, avgFps: 50, avgMs: 20, p95Ms: 30, worstMs: 90, over33: 2, over100: 0 }, spikes: [] } } };

test("summarise + formatReport show verdict, bad rows, fps", () => {
  const s = summarise(file);
  assert.deepEqual([s.verdict, s.pass, s.fail, s.void, s.bad.length], ["FAIL", 1, 1, 1, 2]);
  const out = formatReport(s).join("\n");
  assert.match(out, /st-x: FAIL  pass 1 \/ fail 1 \/ void 1/);
  assert.match(out, /FAIL  b  \[eq is false\]  evidence \{"actual":1\}/);
  assert.match(out, /VOID  c/);
  assert.match(out, /fps 50 avg/);
});
test("summarise tolerates a bare/odd result", () => {
  assert.equal(summarise({}).verdict, "NO-RESULT");
  assert.equal(summarise({ result: { rows: [{ status: "pass" }] } }).pass, 1);
});
test("suite table", () => {
  const rows = [suiteRow("st-x", file.result), { name: "st-y", verdict: "ERROR" }];
  const t = formatSuiteTable(rows);
  assert.match(t[0], /spec\s+verdict\s+P-F-V\s+wall\s+fps/);
  assert.match(t[2], /st-x\s+FAIL\s+1-1-1\s+12.5 s\s+50\/30\/90/);
  assert.match(t[3], /st-y\s+ERROR/);
  assert.equal(t.at(-1), "0/2 PASS");
});
