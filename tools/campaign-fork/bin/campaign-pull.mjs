// campaign-pull — copy documents from one campaign world into another (or back), whole: actors with
// their items and effects, scenes with tokens/tiles/walls/lights, journals with pages, tables with results.
//
//   node tools/campaign-fork/bin/campaign-pull.mjs export --from <world> --out <bundle.json> <ref>...
//   node tools/campaign-fork/bin/campaign-pull.mjs import --to <world> --bundle <bundle.json> [--replace] [--port N]
//   node tools/campaign-fork/bin/campaign-pull.mjs pull   --from <world> --to <world> <ref>... [--replace] [--port N]
//   node tools/campaign-fork/bin/campaign-pull.mjs find   --from <world> <text>          # search names, read-only
//
// <ref>:  actors:<id or exact name>   items:<...>   scenes:<...>   journal:<...>   tables:<...>
//         playlists:<...>   macros:<...>   cards:<...>   folder:<collection>:<Folder/Path>  (everything in it)
//
// Safety
// - EXPORT only reads: it copies the source world's database to a temp folder (minus LOCK) and reads that,
//   so the source can be open in Foundry and is never written.
// - IMPORT writes through Foundry's own document API in the running target world (as GM), never raw
//   database files. Before connecting it asks the server which world is running (/api/status): if a
//   different world is up (for example a live Dragonslayer session) it stops without logging in, so it
//   can never take over someone's GM seat. If no server answers it starts one headless on --port.
// - Protected worlds (default: fabula-ultima-2, the Dragonslayer world) refuse imports unless --allow-protected.
// - Same ids are kept (keepId), so engine references by id keep working. An id that already exists in the
//   target is skipped and reported, unless --replace (then the target copy is deleted and re-created).
// - Folders are matched by path and type, and created in the target when missing.
// - The report lists ids the pulled documents point at that the target does not have ("missing links"),
//   so you can pull those too.
import { readFileSync, writeFileSync, readdirSync, existsSync, cpSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = resolve(HERE, "..");
// LIVE = the real Foundry Data folder (tools, node modules). Source / target worlds default to it;
// FU_FROM_DATA / FU_TO_DATA point either side at another Data folder (for example a sandbox).
const LIVE = process.env.FU_DATA ?? (/[\\/]worktrees[\\/]/.test(TOOL) ? resolve(TOOL, "../../../../Data") : resolve(TOOL, "../.."));
const FROM_DATA = process.env.FU_FROM_DATA ?? LIVE, TO_DATA = process.env.FU_TO_DATA ?? LIVE;
const ROOT = resolve(TO_DATA, "..");                    // target Foundry user-data folder (holds Config/ and Data/)
const require = createRequire(import.meta.url);
const { ClassicLevel } = require(resolve(LIVE, "tools/safe-edit/node_modules/classic-level"));
const PROTECTED = (process.env.FU_PROTECTED_WORLDS ?? "fabula-ultima-2").split(",").map((s) => s.trim()).filter(Boolean);
const DOC = { actors: "Actor", items: "Item", scenes: "Scene", journal: "JournalEntry", tables: "RollTable", playlists: "Playlist", macros: "Macro", cards: "Cards" };
const ID_RE = /\b[A-Za-z0-9]{16}\b/g;

// ------------------------------------------------------------------ args
const [, , cmd, ...rest] = process.argv;
const opt = {}, refs = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith("--")) { const k = a.slice(2); if (["replace", "allow-protected", "dry"].includes(k)) opt[k] = true; else opt[k] = rest[++i]; }
  else refs.push(a);
}
const USAGE = "usage: campaign-pull <export|import|pull|find> (see the header of this file)";
if (!["export", "import", "pull", "find"].includes(cmd)) { console.log(USAGE); process.exit(1); }

// ------------------------------------------------------------------ read a world (temp copy, read-only)
async function readWorld(worldId, colls) {
  const src = resolve(FROM_DATA, "worlds", worldId, "data");
  if (!existsSync(src)) throw new Error(`world not found: ${worldId}`);
  const scratch = mkdtempSync(join(tmpdir(), "campaign-pull-"));
  const rows = new Map();   // key -> value (all sublevels of the requested collections + folders)
  try {
    for (const name of readdirSync(src)) {
      const base = name.split(".")[0];
      if (!(colls.includes(base) || base === "folders")) continue;
      if (!existsSync(join(src, name, "CURRENT"))) continue;
      cpSync(join(src, name), join(scratch, name), { recursive: true, filter: (p) => !/[\\/]LOCK$/.test(p) });
      const db = new ClassicLevel(join(scratch, name), { keyEncoding: "utf8", valueEncoding: "utf8" });
      await db.open({ createIfMissing: false });
      for await (const [k, v] of db.iterator()) rows.set(k, v);
      await db.close();
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  const sublevels = new Set([...rows.keys()].map((k) => k.split("!")[1]));
  const folders = new Map([...rows].filter(([k]) => k.startsWith("!folders!")).map(([, v]) => { const d = JSON.parse(v); return [d._id, d]; }));
  const folderPath = (id) => { const p = []; let f = folders.get(id); while (f) { p.unshift(f.name); f = folders.get(f.folder); } return p.join("/"); };
  return { rows, sublevels, folders, folderPath };
}

/** Rebuild one document with every embedded document inlined (as Foundry's toObject() would give it). */
function assemble(W, coll, path) {
  const raw = W.rows.get(`!${coll}!${path}`);
  if (!raw) return null;
  const d = JSON.parse(raw);
  for (const sub of W.sublevels) {
    if (!sub.startsWith(coll + ".") || sub.split(".").length !== coll.split(".").length + 1) continue;
    const field = sub.split(".").pop(), val = d[field];
    if (Array.isArray(val)) d[field] = val.map((cid) => (typeof cid === "string" ? assemble(W, sub, `${path}.${cid}`) : cid)).filter(Boolean);
    else if (typeof val === "string" && val.length === 16) { const one = assemble(W, sub, `${path}.${val}`); if (one) d[field] = one; }
    else if (val == null) { const one = assemble(W, sub, path); if (one) d[field] = one; }   // singleton sub-document (e.g. token delta)
  }
  return d;
}

function resolveRefs(W, list) {
  const out = [], misses = [];
  for (const ref of list) {
    const m = ref.match(/^(folder:)?([a-z]+):(.+)$/);
    if (!m || !DOC[m[2]]) { misses.push(`${ref} (expected <collection>:<id or name>)`); continue; }
    const [, isFolder, coll, what] = m;
    const roots = [...W.rows].filter(([k]) => k.startsWith(`!${coll}!`)).map(([k, v]) => [k.split("!")[2], JSON.parse(v)]);
    const hits = isFolder
      ? roots.filter(([, d]) => { const fp = W.folderPath(d.folder); return fp === what || fp.startsWith(what + "/"); })
      : roots.filter(([id, d]) => id === what || d.name === what);
    if (!hits.length) { misses.push(ref); continue; }
    if (!isFolder && hits.length > 1) { misses.push(`${ref} matches ${hits.length} documents: use one of the ids ${hits.map(([id]) => id).join(", ")}`); continue; }
    for (const [id] of hits) out.push({ coll, id });
  }
  return { out, misses };
}

async function doExport(from, list) {
  const W = await readWorld(from, Object.keys(DOC));
  const known = new Map(); for (const [k, v] of W.rows) { const [, sub, id] = k.split("!"); if (DOC[sub]) known.set(id, `${sub}:${JSON.parse(v).name}`); }
  const { out, misses } = resolveRefs(W, list);
  const seen = new Set(), docs = [];
  for (const { coll, id } of out) {
    if (seen.has(coll + id)) continue; seen.add(coll + id);
    const data = assemble(W, coll, id);
    const fp = W.folderPath(data.folder);
    docs.push({ collection: coll, documentName: DOC[coll], id, name: data.name, folderPath: fp, data });
  }
  // ids these documents mention (outside themselves): candidates for "missing links" on import
  const own = new Set(); const walk = (o) => { if (o && typeof o === "object") { if (typeof o._id === "string") own.add(o._id); for (const v of Object.values(o)) walk(v); } };
  docs.forEach((d) => walk(d.data));
  const mentioned = new Map(); for (const d of docs) for (const id of JSON.stringify(d.data).match(ID_RE) ?? []) if (!own.has(id) && known.has(id)) mentioned.set(id, known.get(id));
  return { from, exportedAt: new Date().toISOString(), docs, mentioned: [...mentioned].map(([id, ref]) => ({ id, ref })), misses };
}

// ------------------------------------------------------------------ import (online, Foundry API)
async function serverStatus(base) {
  try { const r = await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(3000) }); return r.ok ? await r.json() : { up: true }; } catch { return null; }
}

async function doImport(to, bundle) {
  if (PROTECTED.includes(to) && !opt["allow-protected"]) throw new Error(`refusing to write into protected world "${to}" (pass --allow-protected only if Oni asked for it)`);
  if (!existsSync(resolve(TO_DATA, "worlds", to, "world.json"))) throw new Error(`target world not found: ${to}`);
  const port = opt.port ?? "30006", base = `http://localhost:${port}`;
  const st = await serverStatus(base);
  if (st && st.world && st.world !== to) throw new Error(`a server on :${port} is running world "${st.world}", not "${to}". Not connecting. Close it or pick another --port.`);
  if (!st && existsSync(join(ROOT, "Config", "options.json.lock"))) throw new Error(`Foundry's data folder is locked (another server is running on ${ROOT}). Not starting a second one.`);
  if (opt.dry) return { dryRun: true, wouldImport: bundle.docs.map((d) => `${d.collection}:${d.name} [${d.id}] -> ${d.folderPath || "(no folder)"}`) };
  const started = !st;
  const { connect } = await import(pathToFileURL(resolve(LIVE, "tools/fvtt-playwright/lib/foundry.js")).href);
  const h = await connect({ baseURL: base, world: to, dataPath: ROOT, launcher: "node", autoStartServer: true, headless: true, canvas: "off", autoAnswer: false });
  const errs = []; h.page.on("pageerror", (e) => errs.push(e.message.slice(0, 160)));
  try {
    const world = await h.page.evaluate(() => game.world.id);
    if (world !== to) throw new Error(`connected to world "${world}", expected "${to}": nothing imported`);
    const res = await h.page.evaluate(async ({ docs, mentioned, replace }) => {
      if (!game.user.isGM) throw new Error("GM only");
      const out = { created: [], replaced: [], skipped: [], folders: [], failed: [] };
      async function folderFor(type, path) {
        if (!path) return null;
        let parent = null; const done = [];
        for (const name of path.split("/")) { done.push(name);
          let f = game.folders.find((x) => x.type === type && x.name === name && (x.folder?.id ?? null) === (parent?.id ?? null));
          if (!f) { f = await Folder.create({ name, type, folder: parent?.id ?? null }); out.folders.push(`${type}:${done.join("/")}`); }
          parent = f;
        }
        return parent.id;
      }
      for (const d of docs) {
        try {
          const cls = getDocumentClass(d.documentName), col = game.collections.get(d.documentName);
          const data = foundry.utils.duplicate(d.data);
          data.folder = await folderFor(d.documentName, d.folderPath);
          if (col.get(d.id)) { if (!replace) { out.skipped.push(`${d.name} [${d.id}] already here`); continue; } await col.get(d.id).delete(); out.replaced.push(d.name); }
          await cls.create(data, { keepId: true });
          if (!out.replaced.includes(d.name)) out.created.push(`${d.collection}:${d.name}`);
        } catch (e) { out.failed.push(`${d.name}: ${e.message}`); }
      }
      // links: ids the pulled documents mention that this world does not have
      const have = (id) => [...game.collections.values()].some((c) => c.get?.(id)) || game.folders.get(id) || game.users.get(id);
      out.missingLinks = mentioned.filter((m) => !have(m.id)).map((m) => `${m.ref} [${m.id}]`);
      return out;
    }, { docs: bundle.docs, mentioned: bundle.mentioned ?? [], replace: !!opt.replace });
    return { world, serverStartedByTool: started, ...res, pageErrors: errs };
  } finally {
    await h.close();
    if (started) await stopServer(port);
  }
}

async function stopServer(port) {
  // Stop only the server this tool started (matched by its --port on the command line), then clear the
  // lock folder Foundry leaves behind when killed, so the normal server can start again.
  const { execSync } = await import("node:child_process");
  try {
    execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='node.exe'\\" | ?{ $_.CommandLine -match 'main.js' -and $_.CommandLine -match '--port=${port}' } | %{ Stop-Process -Id $_.ProcessId -Force }"`, { stdio: "ignore" });
  } catch {}
  await new Promise((r) => setTimeout(r, 1500));
  const lock = join(ROOT, "Config", "options.json.lock");
  if (existsSync(lock) && !(await serverStatus(`http://localhost:${port}`))) { try { rmSync(lock, { recursive: true, force: true }); } catch {} }
}

// ------------------------------------------------------------------ main
const OUT = resolve(TOOL, "out", "pulls");
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
if (cmd === "find") {
  const from = opt.from ?? "fabula-ultima-2", text = refs.join(" ").toLowerCase();
  const W = await readWorld(from, Object.keys(DOC));
  for (const [k, v] of W.rows) { if (k.split("!")[1].includes(".") || k.startsWith("!folders!")) continue; const d = JSON.parse(v); if ((d.name ?? "").toLowerCase().includes(text)) console.log(`${k.split("!")[1]}:${k.split("!")[2]}  ${d.name}  (${W.folderPath(d.folder) || "no folder"})`); }
} else if (cmd === "export") {
  if (!opt.from || !refs.length) { console.log(USAGE); process.exit(1); }
  const b = await doExport(opt.from, refs);
  const file = opt.out ?? join(OUT, `${opt.from}-${stamp()}.json`); mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(b, null, 1));
  console.log(`exported ${b.docs.length} document(s) from ${opt.from} -> ${file}`); b.docs.forEach((d) => console.log(`  ${d.collection}:${d.name} [${d.id}]`));
  if (b.misses.length) console.log("not found:", b.misses);
} else if (cmd === "import") {
  if (!opt.to || !opt.bundle) { console.log(USAGE); process.exit(1); }
  console.log(JSON.stringify(await doImport(opt.to, JSON.parse(readFileSync(opt.bundle, "utf8"))), null, 1));
} else if (cmd === "pull") {
  if (!opt.from || !opt.to || !refs.length) { console.log(USAGE); process.exit(1); }
  if (opt.from === opt.to) throw new Error("--from and --to are the same world");
  const b = await doExport(opt.from, refs);
  const file = join(OUT, `${opt.from}-to-${opt.to}-${stamp()}.json`); mkdirSync(OUT, { recursive: true }); writeFileSync(file, JSON.stringify(b, null, 1));
  if (b.misses.length) console.log("not found:", b.misses);
  if (!b.docs.length) process.exit(1);
  console.log(`bundle (kept as a record): ${file}`);
  console.log(JSON.stringify(await doImport(opt.to, b), null, 1));
}
