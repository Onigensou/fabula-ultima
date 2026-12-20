// Soul gifts authoring script (replayable, game CLOSED). See tools/handoffs/soul-gifts-plan.md sec 6/7/10
// and tools/safe-edit/soul-gifts/lib.mjs (helper API).
//   node tools/safe-edit/_author-soul-gifts.mjs --world <dir containing data/> [--apply] [--only hina|blanche|kg|keren|zarg|folders]... [--allow-live]
// No --apply = dry run (per-document diff summary, nothing written). Any unknown flag / missing value exits non-zero
// BEFORE a database is opened. The live world (worlds/fabula-ultima-2) is refused unless --allow-live is also given.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USAGE = `usage: node tools/safe-edit/_author-soul-gifts.mjs --world <dir containing data/> [--apply] [--only hina|blanche|kg|keren|zarg|folders] [--allow-live]`;
const GROUPS = ["hina", "blanche", "kg", "keren", "zarg", "folders"];
const MODULES = [["hina", ["hina"]], ["blanche-kg", ["blanche", "kg"]], ["keren", ["keren"]], ["zarg", ["zarg"]]];

function die(msg, code = 2) { console.error(msg + "\n" + USAGE); process.exit(code); }

// ---- strict arg parser (runs before ANY database/lib import) ---------------------------
const argv = process.argv.slice(2);
const opt = { world: null, apply: false, only: new Set(), allowLive: false };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--apply") opt.apply = true;
  else if (a === "--allow-live") opt.allowLive = true;
  else if (a === "--world" || a === "--only") {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) die(`missing value for ${a}`);
    i++;
    if (a === "--world") { if (opt.world) die("--world given twice"); opt.world = v; }
    else { if (!GROUPS.includes(v)) die(`bad --only value "${v}"`); opt.only.add(v); }
  } else die(`unknown argument "${a}"`);
}
if (!opt.world) die("--world is required (no default)");
const worldDir = path.resolve(opt.world);
if (!fs.existsSync(path.join(worldDir, "data"))) die(`no data/ directory in ${worldDir}`);

const L = await import("./soul-gifts/lib.mjs");
const live = L.isLiveWorld(worldDir);
if (live && opt.apply && !opt.allowLive) die(`REFUSED: ${worldDir} is the LIVE world; --apply needs --allow-live`, 3);

const token = L.useWorld(worldDir);
let lock;
try { lock = L.checkLocked(token); } catch (e) { die(`cannot check lock: ${e.message}`, 4); }
if (lock.running) die(`REFUSED: store locked (${lock.lockedCollections.join(", ")}); close Foundry first`, 4);

console.log(`[soul-gifts] world=${worldDir}${live ? " (LIVE)" : ""} mode=${opt.apply ? "APPLY" : "DRY RUN"} only=${opt.only.size ? [...opt.only].join(",") : "all"}`);
const ctx = L.makeCtx({ token, apply: opt.apply, only: opt.only.size ? opt.only : null, log: console.log });

await L.ensureFolders(ctx);
ctx.log("folders:", JSON.stringify(ctx.folders));

const missing = [];
for (const [mod, groups] of MODULES) {
  if (!groups.some((g) => ctx.wants(g))) continue;
  const f = path.join(HERE, "soul-gifts", `${mod}.mjs`);
  if (!fs.existsSync(f)) { missing.push(mod); console.log(`[soul-gifts] module ${mod}.mjs not found - skipped`); continue; }
  const m = await import(pathToFileURL(f).href);
  if (typeof m.build !== "function") throw new Error(`${mod}.mjs does not export build(ctx)`);
  ctx.log(`build ${mod}`);
  await m.build(ctx);
}

const sum = ctx.store.summary();
console.log(`[soul-gifts] ${sum.count} change(s) of ${sum.total} staged document(s)`);
sum.lines.forEach((l) => console.log(l));
if (!opt.apply) { console.log("[soul-gifts] dry run: nothing written"); process.exit(0); }
if (!sum.count) { console.log("[soul-gifts] 0 changes: nothing written"); process.exit(0); }
const rep = await ctx.store.commit();
for (const r of rep) console.log(`[soul-gifts] wrote ${r.written} doc(s) to ${r.col}; backup ${r.backupPath}`);
console.log(`[soul-gifts] done${missing.length ? ` (missing modules: ${missing.join(", ")})` : ""}`);
