#!/usr/bin/env node
// Print a coverage dump (checks/coverage.js via run.mjs --dump) as a readable digest.
//   node bin/coverage-text.mjs results/coverage-x.json [--all] [--max 80]
// Exit code 1 when the probe raised any warning, so a script can gate on it.
import { readFileSync } from "node:fs";
import { formatCoverageText } from "../../../modules/fabula-ultima-companion/scripts/battle-director/playtest-probe-rules.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) { console.error("usage: coverage-text.mjs <dump.json> [--max N]"); process.exit(2); }
const mi = args.indexOf("--max");
const maxRows = mi >= 0 ? Number(args[mi + 1]) : 60;

const raw = JSON.parse(readFileSync(file, "utf8"));
// run.mjs --dump may wrap the eval result; find the object that carries `report`.
const find = (o, d = 0) => (o && typeof o === "object" && d < 4) ? (o.report ? o : Object.values(o).map((v) => find(v, d + 1)).find(Boolean)) : null;
const res = find(raw);
if (!res) { console.error("no coverage report in", file, raw?.error ?? ""); process.exit(2); }
if (res.error) { console.error(res.error); process.exit(2); }

for (const f of res.fights ?? []) {
  console.log(`fight seed ${f.seed}: ${f.outcome ?? "?"} in ${f.rounds ?? "?"} round(s), ${Math.round(f.ms / 1000)} s${f.error ? `  ERROR ${f.error.split("\n")[0]}` : ""}`);
}
console.log("");
console.log(formatCoverageText(res.report, { maxRows, showInactive: args.includes("--inactive") }));
if (res.focus) {
  console.log("\nFOCUS");
  for (const r of res.focus.reactions) console.log(`  ${r.verdict.padEnd(16)} ${r.id} [${r.trigger}]`);
  for (const p of res.focus.patterns) console.log(`  ${p.verdict.padEnd(20)} ${p.id} [${p.condition}] eval ${p.evaluated} pass ${p.passed}`);
}
process.exit(res.report.warnings.length ? 1 : 0);
