#!/usr/bin/env node
// campaign-fork — make a NEW campaign world from a copy of an existing one, minus a
// reviewed list of campaign-only documents.
//
//   node tools/campaign-fork/bin/campaign-fork.mjs plan  <config.json>   # review sheet, no writes to any world
//   node tools/campaign-fork/bin/campaign-fork.mjs build <config.json>   # write worlds/<targetWorld>
//
// Safety: the source world is READ from a temporary file copy (minus LOCK), so it can be open
// or closed and is never written. The build only ever writes worlds/<targetWorld>, refuses to
// overwrite an existing target without --replace, and refuses target === source.
//
// Unlike tools/staging-world (an allow-list that follows references INTO the world), a fork
// keeps everything except the removal list and REPORTS kept documents that still point at a
// removed one, so a reference never silently drags campaign content back in.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join, basename } from "node:path";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = resolve(HERE, "..");
// Run from a git worktree, the repo copy of worlds/ is the COMMITTED world, not the live one.
// Always resolve the live Foundry Data folder: FU_DATA, else the Data/ next to worktrees/.
const DATA = process.env.FU_DATA
  ?? (/[\\/]worktrees[\\/]/.test(TOOL) ? resolve(TOOL, "../../../../Data") : resolve(TOOL, "../.."));  // worktrees/<wt>/tools/campaign-fork → FoundryVTT/Data
const require = createRequire(import.meta.url);
const { ClassicLevel } = require(resolve(DATA, "tools/safe-edit/node_modules/classic-level"));

const [, , cmd, cfgArg, ...flags] = process.argv;
if (!["plan", "build"].includes(cmd) || !cfgArg) {
  console.log("usage: campaign-fork <plan|build> <config.json> [--replace]");
  process.exit(2);
}
const CFG = JSON.parse(readFileSync(resolve(process.cwd(), cfgArg), "utf8"));
const SRC = resolve(DATA, "worlds", CFG.sourceWorld);
// FU_TARGET_DATA: write the new world into another Data folder (a sandbox) for a trial boot.
const DST = resolve(process.env.FU_TARGET_DATA ?? DATA, "worlds", CFG.targetWorld);
const OUT = resolve(TOOL, "out");
const NS = "fabula-ultima-companion";
const ID_RE = /\b[A-Za-z0-9]{16}\b/g;
const mb = (n) => (n / 1048576).toFixed(2) + " MB";

if (CFG.targetWorld === CFG.sourceWorld || !CFG.targetWorld) throw new Error("targetWorld must differ from sourceWorld");
if (!existsSync(join(SRC, "world.json"))) throw new Error(`source world not found: ${SRC}`);

// ------------------------------------------------------------------ reading
async function readCollection(name, scratch) {
  const src = join(SRC, "data", name);
  if (!existsSync(src) || !existsSync(join(src, "CURRENT"))) return [];
  const dst = join(scratch, name);
  cpSync(src, dst, { recursive: true, filter: (p) => !/[\\/]LOCK$/.test(p) });
  const db = new ClassicLevel(dst, { keyEncoding: "utf8", valueEncoding: "utf8" });
  await db.open({ createIfMissing: false });
  const rows = [];
  for await (const [k, v] of db.iterator()) rows.push([k, v]);
  await db.close();
  return rows;
}
const rootIdOf = (key) => key.split("!")[2].split(".")[0];
const isRootKey = (key, coll) => key.startsWith(`!${coll}!`);

function groupByRoot(rows, coll) {
  const m = new Map();
  for (const [k, v] of rows) {
    const id = rootIdOf(k);
    let g = m.get(id);
    if (!g) m.set(id, (g = { id, rows: [], doc: null, bytes: 0 }));
    g.rows.push([k, v]);
    g.bytes += v.length;
    if (isRootKey(k, coll)) g.doc = JSON.parse(v);
  }
  return m;
}

async function loadWorld(scratch) {
  const raw = {};
  for (const n of readdirSync(join(SRC, "data"))) raw[n] = await readCollection(n, scratch);
  const folders = new Map((raw.folders ?? []).filter(([k]) => isRootKey(k, "folders")).map(([, v]) => { const d = JSON.parse(v); return [d._id, d]; }));
  const folderPath = (id) => { const p = []; let f = folders.get(id); while (f) { p.unshift(f.name); f = folders.get(f.folder); } return p.join("/"); };
  return { raw, folders, folderPath };
}

// ------------------------------------------------------------------ selection
// Per collection: mode "exclude" (keep all but removeIds / removeFolders) or "include"
// (keep only keepIds / keepFolders / keepNames). Collections in CFG.drop are left out entirely.
function select(world) {
  const sel = {};          // coll -> { keep: Map(id -> group), remove: Map(id -> {group, reason}) }
  const C = CFG.collections ?? {};
  for (const [coll, rows] of Object.entries(world.raw)) {
    if (coll === "folders" || coll === "settings" || coll === "users") continue;
    const groups = groupByRoot(rows, coll);
    const keep = new Map(), remove = new Map();
    const rule = C[coll];
    for (const [id, g] of groups) {
      const d = g.doc ?? {};
      const fp = world.folderPath(d.folder);
      let reason = null;
      if ((CFG.drop ?? []).includes(coll)) reason = "collection dropped";
      else if (rule?.mode === "include") {
        const hit = rule.keepIds?.includes(id) || rule.keepNames?.includes(d.name)
          || (rule.keepFolders ?? []).some((f) => fp === f || fp.startsWith(f + "/"));
        if (!hit) reason = "not in keep list";
      } else if (rule) {
        if (rule.removeIds?.[id]) reason = rule.removeIds[id];
        else if (rule.removeNames?.includes(d.name)) reason = "name";
        else { const f = (rule.removeFolders ?? []).find((f) => fp === f || fp.startsWith(f + "/")); if (f) reason = `folder ${f}`; }
        if (reason && rule.keepIds?.includes(id)) reason = null;   // explicit keep wins
      }
      (reason ? remove.set(id, { g, reason, name: d.name, folder: fp }) : keep.set(id, g));
    }
    sel[coll] = { keep, remove };
  }
  // Folders: drop a folder when it holds no kept document AND no kept sub-folder, and it (or an
  // ancestor) is named in that collection's removeFolders. Other empty folders stay (authoring scaffolds).
  const typeToColl = { Actor: "actors", Item: "items", Scene: "scenes", JournalEntry: "journal", Macro: "macros", RollTable: "tables", Playlist: "playlists", Cards: "cards" };
  const used = new Set(), hadDocs = new Set();
  const mark = (set, f) => { while (f && !set.has(f)) { set.add(f); f = world.folders.get(f)?.folder; } };
  for (const s of Object.values(sel)) {
    for (const g of s.keep.values()) mark(used, g.doc?.folder);
    for (const r of s.remove.values()) mark(hadDocs, r.g.doc?.folder);
  }
  const folderRemove = new Map();
  for (const [id, f] of world.folders) {
    const coll = typeToColl[f.type]; const rule = C[coll];
    const fp = world.folderPath(id);
    const named = (rule?.removeFolders ?? []).some((r) => fp === r || fp.startsWith(r + "/"))
      || (rule?.mode === "include" && !(rule.keepFolders ?? []).some((r) => fp === r || fp.startsWith(r + "/") || r.startsWith(fp + "/")))
      || hadDocs.has(id);   // every document under it was removed: the folder is campaign scaffolding
    if (!used.has(id) && named) folderRemove.set(id, fp);
  }
  sel.folders = { keepIds: new Set([...world.folders.keys()].filter((id) => !folderRemove.has(id))), remove: folderRemove };
  return sel;
}

/** Kept documents (and module code) that still name a removed document by id. */
function danglingRefs(world, sel) {
  const removed = new Map();
  for (const [coll, s] of Object.entries(sel)) if (s.remove instanceof Map && coll !== "folders") for (const [id, r] of s.remove) removed.set(id, `${coll}:${r.name ?? id}`);
  const out = [];
  for (const [coll, s] of Object.entries(sel)) {
    if (!(s.keep instanceof Map)) continue;
    for (const g of s.keep.values()) {
      const hits = new Set();
      for (const [, v] of g.rows) for (const m of v.matchAll(ID_RE)) if (removed.has(m[0])) hits.add(removed.get(m[0]));
      if (hits.size) out.push({ from: `${coll}:${g.doc?.name ?? g.id}`, id: g.id, to: [...hits].slice(0, 12), n: hits.size });
    }
  }
  for (const [k, v] of world.raw.settings ?? []) {
    const hits = new Set(); for (const m of v.matchAll(ID_RE)) if (removed.has(m[0])) hits.add(removed.get(m[0]));
    if (hits.size) out.push({ from: `setting:${JSON.parse(v).key}`, to: [...hits].slice(0, 12), n: hits.size });
  }
  const code = [];
  const walk = function* (dir) { if (!existsSync(dir)) return; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) yield* walk(p); } else if (/\.m?js$/.test(e.name) && !/\.test\.m?js$/.test(e.name)) yield p; } };
  for (const f of walk(resolve(DATA, "modules", NS, "scripts"))) {
    const src = readFileSync(f, "utf8"); const hits = new Set();
    for (const m of src.matchAll(ID_RE)) if (removed.has(m[0])) hits.add(removed.get(m[0]));
    if (hits.size) code.push({ file: f.slice(DATA.length + 1).replace(/\\/g, "/"), to: [...hits] });
  }
  return { docs: out, code };
}

// ------------------------------------------------------------------ settings + users
function forkSettings(rows) {
  const reset = new Set(CFG.settings?.resetKeys ?? []);
  const resetPrefix = CFG.settings?.resetPrefixes ?? [];
  const out = [], dropped = [];
  const have = new Set();
  for (const [k, v] of rows) {
    const d = JSON.parse(v);
    have.add(d.key);
    if (reset.has(d.key) || resetPrefix.some((p) => d.key.startsWith(p))) { dropped.push(d.key); continue; }
    if (CFG.settings?.set && d.key in CFG.settings.set) { d.value = JSON.stringify(CFG.settings.set[d.key]); out.push([k, JSON.stringify(d)]); continue; }
    out.push([k, v]);
  }
  for (const [key, value] of Object.entries(CFG.settings?.set ?? {})) {
    if (have.has(key)) continue;
    const id = randomId();
    out.push([`!settings!${id}`, JSON.stringify({ _id: id, key, value: JSON.stringify(value), user: null, _stats: { coreVersion: "12.343" } })]);
  }
  return { rows: out, dropped };
}
function randomId() { const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (let i = 0; i < 16; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }

function forkUsers(rows, sel, activeSceneId) {
  const kept = { Actor: sel.actors?.keep, Scene: sel.scenes?.keep, Item: sel.items?.keep, JournalEntry: sel.journal?.keep };
  return rows.map(([k, v]) => {
    const d = JSON.parse(v);
    if (activeSceneId && "viewedScene" in d) d.viewedScene = activeSceneId;
    if (d.character && !sel.actors?.keep.has(d.character)) d.character = null;   // PCs are campaign-specific
    const csb = d.flags?.["custom-system-builder"];
    for (const [type, ids] of Object.entries(kept)) if (ids && csb?.[type] && typeof csb[type] === "object") for (const id of Object.keys(csb[type])) if (!ids.has(id)) delete csb[type][id];
    return [k, JSON.stringify(d)];
  });
}

// ------------------------------------------------------------------ report
function report(world, sel, refs) {
  const lines = [], sum = {};
  lines.push(`# Fork plan: ${CFG.sourceWorld} → ${CFG.targetWorld}`, "", `Generated ${new Date().toISOString()} from a temp copy of the live world (read-only).`, "");
  lines.push("| Collection | Keep | Remove | Keep size | Removed size |", "|---|---|---|---|---|");
  for (const [coll, s] of Object.entries(sel)) {
    if (coll === "folders") { lines.push(`| folders | ${s.keepIds.size} | ${s.remove.size} | | |`); sum.folders = { keep: s.keepIds.size, remove: s.remove.size }; continue; }
    const kb = [...s.keep.values()].reduce((a, g) => a + g.bytes, 0), rb = [...s.remove.values()].reduce((a, r) => a + r.g.bytes, 0);
    lines.push(`| ${coll} | ${s.keep.size} | ${s.remove.size} | ${mb(kb)} | ${mb(rb)} |`);
    sum[coll] = { keep: s.keep.size, remove: s.remove.size, keepBytes: kb, removeBytes: rb };
  }
  for (const coll of ["actors", "scenes", "journal", "items", "tables", "playlists", "macros"]) {
    const s = sel[coll]; if (!s) continue;
    lines.push("", `## ${coll}: removed (${s.remove.size})`, "");
    const byReason = new Map();
    for (const [id, r] of s.remove) { const k = r.reason; if (!byReason.has(k)) byReason.set(k, []); byReason.get(k).push(`${r.name ?? id}`); }
    for (const [why, names] of byReason) lines.push(`- **${why}** (${names.length}): ${names.slice(0, 60).join(", ")}${names.length > 60 ? ", …" : ""}`);
    if (["actors", "scenes"].includes(coll)) {
      lines.push("", `### ${coll}: kept (${s.keep.size})`, "");
      const byFolder = new Map();
      for (const g of s.keep.values()) { const f = world.folderPath(g.doc?.folder) || "(root)"; if (!byFolder.has(f)) byFolder.set(f, []); byFolder.get(f).push(g.doc?.name); }
      for (const [f, names] of [...byFolder].sort()) lines.push(`- ${f} (${names.length}): ${names.slice(0, 40).join(", ")}${names.length > 40 ? ", …" : ""}`);
    }
  }
  lines.push("", `## Dangling references (kept → removed): ${refs.docs.length} docs, ${refs.code.length} code files`, "");
  for (const r of refs.docs.slice(0, 120)) lines.push(`- ${r.from} → ${r.to.join("; ")}${r.n > r.to.length ? " …" : ""}`);
  for (const r of refs.code) lines.push(`- code ${r.file} → ${r.to.join("; ")}`);
  return { md: lines.join("\n"), sum };
}

// ------------------------------------------------------------------ write
async function writeCollection(name, rows) {
  const dir = join(DST, "data", name);
  mkdirSync(dir, { recursive: true });
  const db = new ClassicLevel(dir, { keyEncoding: "utf8", valueEncoding: "utf8" });
  await db.open();
  for (let i = 0; i < rows.length; i += 500) { const b = db.batch(); for (const [k, v] of rows.slice(i, i + 500)) b.put(k, v); await b.write(); }
  let n = 0; for await (const _ of db.keys()) n++;
  await db.compactRange("\u0000", "\uffff");
  await db.close();
  if (n !== rows.length) throw new Error(`${name}: wrote ${rows.length} keys, read back ${n}`);
  return n;
}

async function main() {
  console.log(`Data: ${DATA}\nsource: ${CFG.sourceWorld}  target: ${CFG.targetWorld}`);
  const scratch = mkdtempSync(join(tmpdir(), "campaign-fork-"));
  try {
    const world = await loadWorld(scratch);
    const sel = select(world);
    const refs = danglingRefs(world, sel);
    const rep = report(world, sel, refs);
    mkdirSync(OUT, { recursive: true });
    const base = join(OUT, `${CFG.targetWorld}.plan`);
    writeFileSync(base + ".md", rep.md);
    const manifest = { builtAt: new Date().toISOString(), source: CFG.sourceWorld, target: CFG.targetWorld, summary: rep.sum, removed: {}, dangling: refs };
    for (const [coll, s] of Object.entries(sel)) manifest.removed[coll] = coll === "folders" ? [...s.remove].map(([id, p]) => ({ id, path: p })) : [...s.remove].map(([id, r]) => ({ id, name: r.name, folder: r.folder, reason: r.reason }));
    writeFileSync(base + ".json", JSON.stringify(manifest, null, 1));
    console.table(rep.sum);
    console.log(`dangling: ${refs.docs.length} docs, ${refs.code.length} code files\nreview sheet: ${base}.md`);
    if (cmd === "plan") return;

    // ---------------- build
    if (existsSync(DST)) {
      if (!flags.includes("--replace")) throw new Error(`${DST} exists — pass --replace to rebuild it`);
      if (!DST.replace(/\\/g, "/").endsWith(`/worlds/${CFG.targetWorld}`)) throw new Error(`refusing to wipe ${DST}`);
      rmSync(join(DST, "data"), { recursive: true, force: true });
    }
    mkdirSync(join(DST, "data"), { recursive: true });
    const counts = {};
    let tokensStripped = 0;
    const activeName = CFG.activeScene;
    const active = [...(sel.scenes?.keep.values() ?? [])].find((g) => g.doc?.name === activeName || g.id === activeName);
    for (const [coll, s] of Object.entries(sel)) {
      if (coll === "folders") continue;
      if ((CFG.drop ?? []).includes(coll)) { counts[coll] = 0; continue; }
      let rows = [...s.keep.values()].flatMap((g) => g.rows);
      if (coll === "scenes") {
        // Tokens of removed actors (PCs, story NPCs) come out of kept scenes. The scene root lists its
        // embedded token ids, so drop the id there too, or Foundry holds a pointer to nothing.
        const removedActors = sel.actors?.remove ?? new Map();
        const dropTok = new Set();
        for (const [k, v] of rows) if (k.startsWith("!scenes.tokens!")) { const t = JSON.parse(v); if (t.actorId && removedActors.has(t.actorId)) dropTok.add(t._id); }
        tokensStripped = dropTok.size;
        // "!scenes.tokens!<scene>.<token>" and its "!scenes.tokens.delta!<scene>.<token>[...]" rows
        rows = rows.filter(([k]) => !(k.startsWith("!scenes.tokens") && dropTok.has(k.split("!")[2].split(".")[1])))
          .map(([k, v]) => {
            if (!isRootKey(k, "scenes")) return [k, v];
            const d = JSON.parse(v); d.active = d._id === active?.id; if (d.flags?.[NS]) delete d.flags[NS].directorState;
            if (Array.isArray(d.tokens)) d.tokens = d.tokens.filter((t) => !dropTok.has(typeof t === "string" ? t : t?._id));
            return [k, JSON.stringify(d)];
          });
      }
      counts[coll] = await writeCollection(coll, rows);
    }
    counts.folders = await writeCollection("folders", (world.raw.folders ?? []).filter(([k]) => sel.folders.keepIds.has(rootIdOf(k))));
    const st = forkSettings(world.raw.settings ?? []);
    counts.settings = await writeCollection("settings", st.rows);
    counts.users = await writeCollection("users", forkUsers(world.raw.users ?? [], sel, active?.id));

    const wj = JSON.parse(readFileSync(join(SRC, "world.json"), "utf8"));
    Object.assign(wj, { id: CFG.targetWorld, title: CFG.targetTitle ?? CFG.targetWorld, description: CFG.targetDescription ?? wj.description, playtime: 0 });
    delete wj.lastPlayed;
    if (CFG.background !== undefined) wj.background = CFG.background;
    for (const p of wj.packs ?? []) {
      const from = join(SRC, p.path), to = join(DST, p.path);
      rmSync(to, { recursive: true, force: true });
      if (existsSync(from)) cpSync(from, to, { recursive: true, filter: (q) => !/[\\/]LOCK$/.test(q) });
    }
    writeFileSync(join(DST, "world.json"), JSON.stringify(wj, null, 2));
    writeFileSync(join(DST, "FORK-MANIFEST.json"), JSON.stringify({ ...manifest, counts, tokensStripped, settingsReset: st.dropped, activeScene: active?.doc?.name ?? null }, null, 1));
    console.log(`\nbuilt worlds/${CFG.targetWorld}:`, counts, `\nsettings reset: ${st.dropped.length}  tokens stripped: ${tokensStripped}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error("campaign-fork:", e.message); process.exitCode = 1; });
