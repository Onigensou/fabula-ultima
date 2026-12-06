// --author support: run an author script's `--emit` half and return the emits buildEval wants.
//   resolveAuthors("nox-servant,soulflare") -> [{ label, src, global? }]
// A short name maps to tools/fvtt-playwright/scripts/_author-nidhogg-<name>.mjs; a path (has / \ or .mjs) is used as is.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve, basename, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SCRIPTS = resolve(DATA, "tools/fvtt-playwright/scripts");
// Emits that publish their value on globalThis instead of `const __AUTHOR` (else the default).
const GLOBALS = { "nox-servant": "__noxServantAuthor" };

export function authorFile(name) {
  if (/[\/]|\.mjs$/.test(name)) return isAbsolute(name) ? name : resolve(process.cwd(), name);
  return resolve(SCRIPTS, `_author-nidhogg-${name}.mjs`);
}

export function resolveAuthors(list) {
  const names = (Array.isArray(list) ? list : String(list ?? "").split(",")).map((s) => s.trim()).filter(Boolean);
  const dir = mkdtempSync(resolve(tmpdir(), "sr-authors-"));
  return names.map((name) => {
    const file = authorFile(name);
    if (!existsSync(file)) throw new Error(`--author ${name}: no script at ${file}`);
    const label = basename(file).replace(/^_author-nidhogg-/, "").replace(/\.mjs$/, "");
    const out = resolve(dir, `${label}.js`);
    execFileSync(process.execPath, [file, "--emit", out], { cwd: resolve(DATA, "tools/fvtt-playwright"), stdio: ["ignore", "pipe", "pipe"] });
    const e = { label, src: readFileSync(out, "utf8") };
    if (GLOBALS[label]) e.global = GLOBALS[label];
    return e;
  });
}
