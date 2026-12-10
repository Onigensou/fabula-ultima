// Fails when the lint's candidate_source allow-list misses a value the engine
// resolves.   node scripts/lint/candidate-source-sync.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lintSrc = readFileSync(join(here, "reaction-config-lint.js"), "utf8");
const engSrc = readFileSync(join(here, "..", "battle-director", "skill-targeting.js"), "utf8");

const start = engSrc.indexOf("function buildCandidatePoolRaw");
assert.ok(start > 0, "buildCandidatePoolRaw not found");
const end = engSrc.indexOf("\nfunction collectSelfTokens", start);
const body = engSrc.slice(start, end > 0 ? end : start + 6000);

const cases = new Set([...body.matchAll(/case\s+"([^"]+)"\s*:/g)].map((m) => m[1]));
const prefixes = new Set([...body.matchAll(/source\.startsWith\("([^"]+)"\)/g)].map((m) => m[1]));
assert.ok(cases.size > 20, `engine case parse too small (${cases.size})`);
assert.ok(prefixes.size >= 2, "engine prefix parse found < 2");

const setBody = lintSrc.match(/CANDIDATE_SOURCE_VALUES = new Set\(\[([\s\S]*?)\]\)/)[1];
const lintVals = new Set([...setBody.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const pfxBody = lintSrc.match(/CANDIDATE_SOURCE_PREFIXES = \[([^\]]*)\]/)[1];
const lintPfx = new Set([...pfxBody.matchAll(/"([^"]+)"/g)].map((m) => m[1]));

const missing = [...cases].filter((c) => !lintVals.has(c));
const missingPfx = [...prefixes].filter((p) => !lintPfx.has(p));
assert.deepEqual(missing, [], `lint CANDIDATE_SOURCE_VALUES missing engine cases: ${missing}`);
assert.deepEqual(missingPfx, [], `lint CANDIDATE_SOURCE_PREFIXES missing: ${missingPfx}`);
console.log(`ok: ${cases.size} engine cases + ${prefixes.size} prefixes covered by the lint`);
