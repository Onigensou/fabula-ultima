// Node side of the scenario library: builds the eval body run.mjs / warm.mjs send to the page.
// This is the PREPEND CONTRACT T2 wires into the runner (README.md "Runner contract").
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The library as one in-page source string: sc-core (CommonJS guard disabled) + sc-page. */
export function scenarioSource() {
  const core = readFileSync(resolve(HERE, "sc-core.cjs"), "utf8");
  const page = readFileSync(resolve(HERE, "sc-page.js"), "utf8");
  // `module` is shadowed so sc-core publishes globalThis.__SC_CORE even if a page global `module` exists.
  return `// ── scenario library (tools/snapshot-runner/lib/scenario) ──\n(function (module) {\n${core}\n})(undefined);\n${page}\n`;
}

/**
 * Build the eval body: library, params, each author emit in its OWN block, then the check.
 *   params: JSON-able object -> globalThis.__SC_PARAMS (and globalThis.__ARM if params.arm is set)
 *   emits:  [{ label, src }] -- each emit runs inside `{ ... }` so two emits that both declare
 *           `const __AUTHOR` (the Soulflare emit does) cannot collide; its value is handed to
 *           SC._authored[label] (the `__AUTHOR` const, else the nox-style globalThis value given by `global`).
 * The runner evaluates `(async () => { <body> })()` and returns the check's return value.
 */
export function buildEval({ check, params = null, emits = [] } = {}) {
  if (typeof check !== "string" || !check.trim()) throw new Error("buildEval: check source required");
  const parts = [scenarioSource()];
  if (params) {
    parts.push(`globalThis.__SC_PARAMS = ${JSON.stringify(params)};`);
    if (params.arm !== undefined) parts.push(`globalThis.__ARM = ${JSON.stringify(params.arm)};`);
  }
  for (const e of emits) {
    if (!e?.label || typeof e.src !== "string") throw new Error("buildEval: each emit needs { label, src }");
    const grab = e.global ? `globalThis[${JSON.stringify(e.global)}]` : "undefined";
    const src = exposeAuthorFn(e.label, e.src);
    parts.push(`// ── author emit: ${e.label} ──\n{\n  let __scEmitErr = null;\n  try {\n${src}\n    SC._authored[${JSON.stringify(e.label)}] = (typeof __AUTHOR !== "undefined" ? __AUTHOR : ${grab});\n  } catch (err) { __scEmitErr = err; }\n  if (__scEmitErr) SC._authored[${JSON.stringify(e.label)}] = { error: "emit threw: " + (__scEmitErr?.message ?? __scEmitErr) };\n}`);
  }
  parts.push(`// ── check ──\n${check}`);
  return parts.join("\n");
}

/**
 * A `const __AUTHOR = await (<fn>)(<args JSON>);` emit (army / soulflare / requiem style) is rewritten so the page
 * function and its args stay reachable: globalThis.__scAuthorFns[label] = { fn, args }. A spec can then re-run the
 * author (idempotence: Q1) or run it on hand-broken args (preflight refusal: Q2). Any other emit shape is untouched.
 */
export function exposeAuthorFn(label, src) {
  const head = "const __AUTHOR = await (";
  const at = src.indexOf(head);
  const m = src.match(/\)\((\{.*\})\);\s*$/);
  if (at < 0 || !m || m.index < at) return src;
  const fn = src.slice(at + head.length, m.index);
  return `${src.slice(0, at)}const __scFn = (${fn});
const __scArgs = ${m[1]};
(globalThis.__scAuthorFns ??= {})[${JSON.stringify(label)}] = { fn: __scFn, args: __scArgs };
const __AUTHOR = await __scFn(JSON.parse(JSON.stringify(__scArgs)));
`;
}
