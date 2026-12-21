#!/usr/bin/env node
// spec — run one spec or a whole directory of specs (the regression suite) through the runner.
// Contract: README.md "Specs (test toolkit T2)". Built 2026-12-21 (the README described it; the file
// had never been committed). One spec = one cold run.mjs; a directory = the suite, serially.
//
//   node tools/snapshot-runner/bin/spec.mjs <spec|dir> [--only name] [--code <ref>] [--no-control]
//        [--flag k=v ...] [--port n] [--runner-root <dir>] [--rebuild]
//   --rebuild      rebuild each spec's snapshot from the world on disk first (warns when one is > 7 days old)
//
//   --runner-root  the snapshot-runner whose run.mjs + snapshots are used (default: this one). From a
//                  git worktree, point it at Data/tools/snapshot-runner and pass --code <your branch>.
// Exit 0 only when every spec's verdict is PASS and every control behaved.
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync, mkdtempSync } from "node:fs";
import { resolve, dirname, basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { buildEval } from "../lib/scenario/index.mjs";
import { resolveAuthors } from "../lib/authors.mjs";
import { summarise, formatReport, formatSuiteTable } from "../lib/scenario/report.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = resolve(HERE, "..");
const argv = process.argv.slice(2);
const has = (k) => argv.includes(k);
const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const vals = (k) => argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []));
const target = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--") && !["--no-control", "--keep-going"].includes(argv[i - 1])));
if (!target) { console.error("usage: spec.mjs <spec.spec.mjs|dir> [--only name] [--code ref] [--no-control] [--flag k=v]"); process.exit(2); }

const RUNNER_ROOT = resolve(val("--runner-root") ?? TOOL);
const RUN = resolve(RUNNER_ROOT, "bin/run.mjs");
const BUILD = resolve(RUNNER_ROOT, "bin/build-snapshot.mjs");
const PW = resolve(RUNNER_ROOT, "../fvtt-playwright");
const OUTDIR = resolve(TOOL, "results/specs");
mkdirSync(OUTDIR, { recursive: true });

function parseFlagOverrides() {
  const o = {};
  for (const kv of vals("--flag")) { const [k, ...v] = String(kv).split("="); const raw = v.join("="); try { o[k] = JSON.parse(raw); } catch { o[k] = raw; } }
  return o;
}

async function loadSpecs(p) {
  const abs = resolve(process.cwd(), p);
  const files = statSync(abs).isDirectory()
    ? readdirSync(abs).filter((f) => f.endsWith(".spec.mjs")).sort().map((f) => join(abs, f))
    : [abs];
  const out = [];
  for (const f of files) {
    const mod = await import(pathToFileURL(f).href);
    const spec = mod.default;
    if (!spec?.name) throw new Error(`${f}: default export needs a name`);
    if (!spec.check && !spec.body) throw new Error(`${spec.name}: needs check(SC, params) or body`);
    out.push({ ...spec, file: f });
  }
  const only = val("--only");
  return only ? out.filter((s) => s.name === only) : out;
}

// The page-side wrapper: authors (a bad emit skips the body), the check inside SC.step, one SC.end().
function checkSource(spec) {
  const fn = spec.check ? `(${spec.check.toString()})` : `(async function (SC, params) {\n${spec.body}\n})`;
  const authors = JSON.stringify(spec.authors ?? []);
  const waits = spec.authorWait
    ? `const __waits = { ${Object.entries(spec.authorWait).map(([k, w]) => `${JSON.stringify(k)}: { waitFor: (${w.until}), retry: ${w.retry ? `(${w.retry})` : "undefined"}, timeout: ${Number(w.timeout ?? 30000)} }`).join(", ")} };`
    : `const __waits = {};`;
  return `
${waits}
const __params = globalThis.__SC_PARAMS ?? {};
let __authorsOk = true;
for (const __a of ${authors}) {
  const __w = __waits[__a] ?? {};
  const __ok = await SC.author(__a, undefined, __w.waitFor ? { waitFor: __w.waitFor, retry: __w.retry, timeout: __w.timeout } : undefined);
  if (__ok === false) __authorsOk = false;
}
if (__authorsOk) await SC.step(${JSON.stringify(spec.name)}, async () => { await ${fn}(SC, __params); });
return await SC.end();
`;
}

const MAX_AGE_DAYS = 7;
const rebuilt = new Set();
function ensureSnapshot(spec, port) {
  const snap = spec.snapshot ?? (spec.profile ? `snap-${spec.profile}` : "snapshot");
  const dir = resolve(RUNNER_ROOT, snap);
  // A snapshot is world DATA frozen at build time; code comes from --code. Old data against new code
  // stalls in ways that look like engine bugs (2026-12-21: a 7-week-old snap-battle parked in the
  // conflict-start window). --rebuild (or a missing snapshot) rebuilds it, once per run.
  let stale = null;
  try { const built = JSON.parse(readFileSync(resolve(dir, "meta.json"), "utf8")).builtAt; stale = (Date.now() - Date.parse(built)) / 86400000; } catch {}
  if (stale != null && stale > MAX_AGE_DAYS && !has("--rebuild")) console.warn(`[spec] ${snap} is ${Math.round(stale)} days old: world data may not match the code. --rebuild to refresh it.`);
  const want = !existsSync(dir) || (has("--rebuild") && !rebuilt.has(snap));
  if (want) {
    rebuilt.add(snap);
    if (!spec.profile) throw new Error(`${spec.name}: snapshot ${snap} missing and no profile to build it`);
    console.log(`[spec] building ${snap} (profile ${spec.profile})`);
    const r = spawnSync(process.execPath, [BUILD, "--profile", spec.profile, "--snapshot", snap], { cwd: PW, stdio: "inherit" });
    if (r.status !== 0) throw new Error(`build-snapshot failed for ${snap}`);
  }
  return snap;
}

function runOnce(spec, { code, port }) {
  const flags = { canvas: "off", ...(spec.flags ?? {}), ...parseFlagOverrides() };
  const codeRef = code ?? flags.code ?? null;
  const snap = ensureSnapshot(spec, port);
  const tmp = mkdtempSync(resolve(tmpdir(), "spec-"));
  const emits = spec.authors?.length ? resolveAuthors(spec.authors) : [];
  const evalFile = resolve(tmp, `${spec.name}.js`);
  writeFileSync(evalFile, buildEval({ check: checkSource(spec), params: spec.params ?? {}, emits }));
  const dump = resolve(tmp, `${spec.name}.json`);
  const args = [RUN, "--snapshot", snap, "--port", String(port), "--eval", evalFile, "--dump", dump, "--canvas", String(flags.canvas)];
  if (codeRef) args.push("--code", String(codeRef));
  if (flags.timeWarp) args.push("--time-warp", String(flags.timeWarp));
  if (flags.reloadAfterBoot) args.push("--reload-after-boot");
  for (const [k, v] of Object.entries(flags.worldSettings ?? {})) args.push("--world-setting", `${k}=${JSON.stringify(v)}`);
  const known = new Set(["canvas", "code", "timeWarp", "reloadAfterBoot", "worldSettings", "viewport"]);
  for (const k of Object.keys(flags)) if (!known.has(k)) console.warn(`[spec] ${spec.name}: flag "${k}" is not passed to run.mjs`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: PW, encoding: "utf8", env: { ...process.env, FVTT_HEADLESS: "true", FVTT_CANVAS: String(flags.canvas) }, maxBuffer: 64 << 20 });
  let res = null;
  try { res = JSON.parse(readFileSync(dump, "utf8")); } catch { /* no dump: boot failed */ }
  const tail = String(r.stdout ?? "").split("\n").filter(Boolean).slice(-6).join("\n");
  return { res, wallS: Math.round((Date.now() - t0) / 1000), status: r.status, tail: res ? null : `${tail}\n${String(r.stderr ?? "").slice(-800)}`, code: codeRef };
}

function statusByName(res) { return Object.fromEntries((res?.rows ?? []).map((x) => [x.name, x.status])); }

const specs = await loadSpecs(target);
if (!specs.length) { console.error("no specs matched"); process.exit(2); }
const port = Number(val("--port") ?? 30161);
const table = [];
let allOk = true;
for (const spec of specs) {
  console.log(`\n[spec] ${spec.name}  (${basename(spec.file)})`);
  let main;
  try { main = runOnce(spec, { code: val("--code"), port }); }
  catch (e) { console.log(`  ERROR ${e.message}`); table.push({ name: spec.name, verdict: "ERROR" }); allOk = false; continue; }
  const s = summarise({ spec: spec.name, result: main.res ?? {}, verdict: main.res?.verdict ?? "NO-RESULT" });
  for (const line of formatReport({ ...s, wallS: main.wallS })) console.log(line);
  if (!main.res) console.log(main.tail);
  let controlOk = null;
  if (spec.control && !has("--no-control") && main.res) {
    console.log(`  control @ ${spec.control.code}: rows that must differ: ${(spec.control.differs ?? []).join(", ")}`);
    const ctl = runOnce(spec, { code: spec.control.code, port });
    const a = statusByName(main.res), b = statusByName(ctl.res);
    const missing = (spec.control.differs ?? []).filter((n) => !(n in a));
    const same = (spec.control.differs ?? []).filter((n) => n in a && a[n] === b[n]);
    controlOk = !!ctl.res && !missing.length && !same.length;
    console.log(`  control ${controlOk ? "OK (the named rows changed status on the old code)" : `DID NOT BEHAVE${missing.length ? `; missing in main run: ${missing.join(", ")}` : ""}${same.length ? `; same status: ${same.join(", ")}` : ""}${!ctl.res ? "; control run produced no result" : ""}`}`);
  }
  // open: "<note>" marks a KNOWN, not-yet-fixed bug. Its FAIL is reported as OPEN and does not
  // turn the suite red; a PASS says the bug looks fixed, so the open flag should come off.
  let verdict = s.verdict;
  if (spec.open) {
    if (s.verdict === "FAIL") { verdict = "OPEN"; console.log(`  OPEN (known bug, not counted): ${spec.open}`); }
    else if (s.verdict === "PASS") console.log(`  open bug now PASSES: fixed? remove \`open\` from ${basename(spec.file)}`);
  }
  const ok = (verdict === "PASS" || verdict === "OPEN") && controlOk !== false;
  if (!ok) allOk = false;
  const file = resolve(OUTDIR, `${spec.name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ spec: spec.name, verdict, open: spec.open ?? null, control: controlOk, code: main.code, wallS: main.wallS, result: main.res }, null, 1));
  table.push({ name: spec.name + (controlOk === false ? " (control!)" : ""), verdict, pass: s.pass, fail: s.fail, void: s.void, wallS: main.wallS, fps: s.fps });
}
if (specs.length > 1) { console.log(""); for (const l of formatSuiteTable(table)) console.log(l); }
process.exit(allOk ? 0 : 1);
