// soul-gifts/lib.mjs - shared helpers for the soul-gifts authoring script
// (tools/safe-edit/_author-soul-gifts.mjs). Content modules (hina, blanche-kg, keren, zarg)
// import ONLY this file and export `async function build(ctx)`.
//
// ---------------------------------------------------------------------------------------
// HELPER API  (every function is idempotent: run it twice -> the second run stages 0 changes)
//
//  ctx (built by the entry script; see makeCtx):
//    ctx.apply            true when --apply, else dry run (nothing written)
//    ctx.only             Set of requested group names or null (= everything)
//    ctx.wants("hina")    true if group is selected (hina|blanche|kg|keren|zarg|folders)
//    ctx.log(...)         console.log prefixed
//    ctx.id(name)         deterministic 16-char alphanumeric id for a unique name; same name
//                         -> same id on every run; two names mapping to one id THROW.
//                         Use namespaced names: "master:Lord of Soul", "pc:Hina:Lord of Soul",
//                         "ae:<ownerName>:<label>". Registry dump: ctx.idRegistry().
//    ctx.folders          { unique, hina, blanche, keren, zarg } folder ids (after ensureFolders)
//    ctx.read(ref)        deep clone of the (staged-else-stored) item doc at ref, or null
//    ctx.readEffects(ref) [effectDoc...] for that item (staged-else-stored)
//    ctx.actorId(name)    "Hina"|"Blanche"|"Keren"|"Zarg" -> actor id (name verified in the store)
//    ctx.readActor(id)    deep clone of the actor doc
//    ctx.stage            low-level staging (put/update); content modules rarely need it
//
//  refs:  {kind:"master", id}               -> !items!<id>            (+ !items.effects!<id>.<eff>)
//         {kind:"pc", actorId, id}          -> !actors.items!<actorId>.<id>
//                                              (+ !actors.items.effects!<actorId>.<id>.<eff>)
//
//  Exports:
//   ensureFolders(ctx)                      create Unique Skill (+Hina/Blanche/Keren/Zarg); returns ids
//   cloneDonor(ctx, donorRef, {id,name,img?,folder?,props?,container?,keepEffects?=true})
//        -> bundle {item, effects[], donor}: deep clone of a donor item (any ref) with its embedded
//           effects re-ided (ctx.id("ae:<newId>:<index or name>")), CSB originalId/originalParentId/
//           originalUuid rewritten. `props` = shallow overrides merged into system.props (use
//           setTableRows for *_table). NOTHING is written until ensureMaster/ensurePcCopy.
//   ensureMaster(ctx, bundle, {folder})     stage !items!<id> + its AEs; item.effects id list kept in sync
//   ensurePcCopy(ctx, {actorId, masterId, pcId?, container?, containerPcId?, effects?=true,
//                       compendiumSource?, folder?, ownership?})
//        -> pcId. Builds the actor-embedded copy of a master (items key, items.effects keys, AND the
//           actor's `items` id list). Standalone/container: _stats.compendiumSource="Item.<masterId>";
//           child (container set): compendiumSource null. system.uniqueId = masterId. children:
//           system.container = containerPcId (the PC container's own id). ownership/folder default to
//           the actor's most common values on its other items. PC AEs keep the MASTER effect ids.
//   setTableRows(ctx, ref, tableName, rows, {donor, allowColumns?})
//        replace system.props.<tableName> with EXACTLY these rows (array -> keys "0".."n-1", each row a
//        full object; never partial: CSB update deep-merges). `donor` = a ref/doc used by assertProps.
//   setProps(ctx, ref, propsObj, {donor, allowProps?})   set plain system.props keys (not tables)
//   ensureAE(ctx, ref, effectDoc)           add/replace an AE on an EXISTING item (master or pc);
//                                           effectDoc._id must be set (use ctx.id); item.effects list synced
//   assertProps(doc, donorDoc, {allowProps:[...], allowColumns:{table:[cols]|"*"}})
//        throws if doc.system.props has a key / table column the donor lacks and that is not allowed.
//        A donor table with zero rows cannot prove columns -> throws unless allowColumns[table]="*".
//   diffSummary(before, after)              short list of changed paths (used by the dry-run report)
//
//  Rules: build only through these helpers; every row is a donor clone overwritten key-by-key;
//  never dotted-array patches; remove table rows by re-setting the full table.
// ---------------------------------------------------------------------------------------
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const SAFE_EDIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIB = path.join(SAFE_EDIT_DIR, "lib");

// ---- thin adapter: let the safe-edit library target ANY world directory ----------------
// lib/paths.js resolves worlds only as names under <repo>/worlds. Its other modules destructure
// paths at require time, so patching the exports BEFORE they load redirects everything
// (db, backup, lock, journal) without editing tools/safe-edit/lib/.
const paths = require(path.join(LIB, "paths.js"));
const LIVE_WORLD_NAME = paths.DEFAULT_WORLD;
const LIVE_WORLD_DIR = path.join(paths.WORLDS_DIR, LIVE_WORLD_NAME);
const worldMap = new Map(); // token -> absolute world dir (dir that contains data/)
let customRoot = null;
const origWorldDataDir = paths.worldDataDir;
const origCollectionDir = paths.collectionDir;
const origBackupRoot = paths.backupRoot;
const origJournalPath = paths.journalPath;
paths.worldDataDir = (w) => (worldMap.has(w) ? path.join(worldMap.get(w), "data") : origWorldDataDir(w));
paths.collectionDir = (c, w) => (worldMap.has(w) ? path.join(worldMap.get(w), "data", c) : origCollectionDir(c, w));
paths.backupRoot = () => (customRoot ? path.join(customRoot, "_soul-backups") : origBackupRoot());
paths.journalPath = () => (customRoot ? path.join(customRoot, "_soul-journal.jsonl") : origJournalPath());

const lockMod = require(path.join(LIB, "lock.js"));
const { openCollection } = require(path.join(LIB, "db.js"));
const { snapshotCollection, restoreCollection } = require(path.join(LIB, "backup.js"));
const { validate } = require(path.join(LIB, "validate.js"));
const journal = require(path.join(LIB, "journal.js"));

export function isLiveWorld(worldDir) {
  const n = (p) => path.resolve(p).toLowerCase().replace(/[\\/]+$/, "");
  return n(worldDir) === n(LIVE_WORLD_DIR);
}

/** Register the target world; returns the token to pass as `world` to the safe-edit library. */
export function useWorld(worldDir) {
  const abs = path.resolve(worldDir);
  if (isLiveWorld(abs)) return LIVE_WORLD_NAME;
  const token = "soulworld-" + crypto.createHash("sha1").update(abs).digest("hex").slice(0, 8);
  worldMap.set(token, abs);
  customRoot = abs; // backups + journal for non-live worlds stay next to that world
  return token;
}
export const checkLocked = (token) => lockMod.gameRunning(token); // {running, lockedCollections}

// ---- constants -------------------------------------------------------------------------
export const SKILL_ROOT_FOLDER = "w7jZN8CMjtlWQtyW";
export const FOLDER_DONOR = "ip5BRdQzbnsmkpnU"; // Avatar of Vengeance (stats/shape donor)
export const ACTORS = {
  Hina: "dafTLBUscCDNgq8H",
  Keren: "gdJZ1L1kv5mjTTMr",
  Blanche: "uJFaNQCSvwwsr2AW",
  Zarg: "Z4CFy505cD3nzl1W",
};
export const CSB_VERSION = "4.8.5";

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

// ---- ids -------------------------------------------------------------------------------
export function makeIdRegistry() {
  const byId = new Map();
  const byName = new Map();
  function id(name) {
    if (byName.has(name)) return byName.get(name);
    const h = crypto.createHash("sha256").update("soul-gifts:" + name).digest();
    let out = "";
    for (let i = 0; i < 16; i++) out += ALPHA[h[i] % 62];
    if (byId.has(out) && byId.get(out) !== name) {
      throw new Error(`id collision: "${name}" and "${byId.get(out)}" both map to ${out}`);
    }
    byId.set(out, name);
    byName.set(name, out);
    return out;
  }
  return { id, dump: () => Object.fromEntries(byName) };
}

// ---- keys ------------------------------------------------------------------------------
export function itemKey(ref) {
  if (ref.kind === "master") return ["items", `!items!${ref.id}`];
  if (ref.kind === "pc") return ["actors", `!actors.items!${ref.actorId}.${ref.id}`];
  throw new Error("bad ref " + JSON.stringify(ref));
}
export function effectKey(ref, effId) {
  if (ref.kind === "master") return ["items", `!items.effects!${ref.id}.${effId}`];
  return ["actors", `!actors.items.effects!${ref.actorId}.${ref.id}.${effId}`];
}
const effectPrefix = (ref) =>
  ref.kind === "master" ? `!items.effects!${ref.id}.` : `!actors.items.effects!${ref.actorId}.${ref.id}.`;

// ---- diff ------------------------------------------------------------------------------
function flat(o, p = "", out = {}) {
  if (o === null || typeof o !== "object") { out[p] = o; return out; }
  const keys = Object.keys(o);
  if (!keys.length) { out[p] = Array.isArray(o) ? "[]" : "{}"; return out; }
  for (const k of keys) flat(o[k], p ? `${p}.${k}` : k, out);
  return out;
}
export function diffSummary(before, after, max = 12) {
  const a = flat(before ?? {}), b = flat(after ?? {});
  const paths = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = [];
  for (const k of paths) {
    if (k.startsWith("_stats.modifiedTime") || k.startsWith("_stats.createdTime")) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  }
  return out.length > max ? [...out.slice(0, max), `(+${out.length - max} more)`] : out;
}
const stripVolatile = (d) => { const c = clone(d); if (c && c._stats) { delete c._stats.modifiedTime; delete c._stats.createdTime; } return c; };
const sameDoc = (a, b) => JSON.stringify(stripVolatile(a)) === JSON.stringify(stripVolatile(b));

// ---- assertProps -----------------------------------------------------------------------
const isTable = (k, v) => k.endsWith("_table") && v && typeof v === "object" && !Array.isArray(v);
export function assertProps(doc, donorDoc, { allowProps = [], allowColumns = {} } = {}) {
  const dp = donorDoc?.system?.props ?? {};
  const p = doc?.system?.props ?? {};
  const bad = [];
  for (const [k, v] of Object.entries(p)) {
    if (!(k in dp) && !allowProps.includes(k)) { bad.push(`prop "${k}" not on donor`); continue; }
    if (isTable(k, v)) {
      const allow = allowColumns[k];
      if (allow === "*") continue;
      const donorCols = new Set();
      for (const row of Object.values(dp[k] ?? {})) if (row && typeof row === "object") Object.keys(row).forEach((c) => donorCols.add(c));
      const rows = Object.values(v).filter((r) => r && typeof r === "object");
      if (!donorCols.size && rows.length) { bad.push(`table "${k}": donor has no rows, columns unprovable (allowColumns["${k}"]="*" to waive)`); continue; }
      for (const [ri, row] of Object.entries(v)) {
        if (!row || typeof row !== "object") continue;
        for (const c of Object.keys(row)) if (!donorCols.has(c) && !(allow ?? []).includes(c)) bad.push(`table "${k}" row ${ri}: column "${c}" not on donor`);
      }
    }
  }
  if (bad.length) throw new Error(`assertProps failed on "${doc?.name}":\n  - ${bad.join("\n  - ")}`);
}

// ---- staging store ---------------------------------------------------------------------
export function makeStore(token, { apply }) {
  const orig = new Map(); // `${col}|${key}` -> doc|null (as stored)
  const staged = new Map(); // -> {col,key,before,after,opts,leaf}
  const k = (c, key) => `${c}|${key}`;

  // Dry run must not touch the target files at all (opening LevelDB rewrites MANIFEST/log), so
  // it reads from a throwaway copy of each collection made once under os.tmpdir().
  const dryCopies = new Map();
  async function openRead(col) {
    if (apply) return openCollection(col, token);
    if (!dryCopies.has(col)) {
      const dst = fs.mkdtempSync(path.join(os.tmpdir(), "soul-dry-"));
      fs.cpSync(paths.collectionDir(col, token), dst, { recursive: true });
      dryCopies.set(col, dst);
    }
    const { ClassicLevel } = require(path.join(SAFE_EDIT_DIR, "node_modules", "classic-level"));
    const db = new ClassicLevel(dryCopies.get(col), { valueEncoding: "json" });
    await db.open();
    return db;
  }
  process.on("exit", () => { for (const d of dryCopies.values()) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });
  async function withDb(col, fn) {
    const db = await openRead(col);
    try { return await fn(db); } finally { await db.close(); }
  }
  async function get(col, key) {
    const s = staged.get(k(col, key));
    if (s) return clone(s.after);
    if (!orig.has(k(col, key))) {
      orig.set(k(col, key), await withDb(col, async (db) => {
        try { return await db.get(key); } catch (e) { if (e.code === "LEVEL_NOT_FOUND") return null; throw e; }
      }));
    }
    return clone(orig.get(k(col, key)));
  }
  /** scan stored docs whose key starts with prefix (staged docs NOT merged; only stored state). */
  async function scan(col, prefix) {
    return withDb(col, async (db) => {
      const out = [];
      for await (const [key, v] of db.iterator({ gte: prefix, lt: prefix + "\uffff" })) out.push([key, v]);
      return out;
    });
  }
  async function put(col, key, doc, leaf, opts = {}) {
    if (!orig.has(k(col, key))) await get(col, key);
    const before = orig.get(k(col, key));
    staged.set(k(col, key), { col, key, before: clone(before), after: clone(doc), leaf, opts });
  }
  async function update(col, key, leaf, fn, opts) {
    const cur = await get(col, key);
    if (!cur) throw new Error(`update: no document at ${col} ${key}`);
    const next = (await fn(clone(cur))) ?? cur;
    await put(col, key, next, leaf, opts);
  }
  const changes = () => [...staged.values()].filter((s) => !s.before || !sameDoc(s.before, s.after));

  function summary() {
    const ch = changes();
    const lines = [];
    for (const s of ch) {
      const what = s.before ? "CHANGE" : "CREATE";
      const nm = s.after.name ?? s.after._id;
      lines.push(`  ${what} ${s.col} ${s.key}  "${nm}"` + (s.before ? `\n      ~ ${diffSummary(s.before, s.after).join(", ")}` : ""));
    }
    return { count: ch.length, total: staged.size, lines };
  }

  async function commit() {
    const ch = changes();
    const byCol = new Map();
    for (const s of ch) { if (!byCol.has(s.col)) byCol.set(s.col, []); byCol.get(s.col).push(s); }
    const report = [];
    for (const [col, list] of byCol) {
      // validate everything first (nothing written if any doc fails)
      const prepared = list.map((s) => {
        const after = clone(s.after);
        after._stats = { ...(after._stats || {}) };
        const now = Date.now();
        after._stats.modifiedTime = now;
        if (!s.before) after._stats.createdTime = after._stats.createdTime ?? now;
        const r = validate({
          collection: col, key: s.key, before: s.before, after,
          allowSystemKeyRemoval: !!s.opts.allowKeyRemoval,
          isEmbedded: s.key.split("!")[1].includes("."),
          leafDocType: s.leaf, leafId: after._id,
        });
        if (!r.ok) throw new Error(`Validation failed for ${s.key}:\n  - ${r.errors.join("\n  - ")}`);
        return { s, after };
      });
      lockMod.assertGameClosed(token);
      const backupPath = snapshotCollection(col, token);
      const db = await openCollection(col, token);
      let readBack;
      try {
        await db.batch(prepared.map((p) => ({ type: "put", key: p.s.key, value: p.after })));
        readBack = await Promise.all(prepared.map((p) => db.get(p.s.key)));
      } finally { await db.close(); }
      const bad = prepared.filter((p, i) => journal.hash(readBack[i]) !== journal.hash(p.after));
      if (bad.length) {
        restoreCollection(backupPath, col, token);
        throw new Error(`Read-back mismatch on ${bad.length} doc(s) in ${col}; rolled back from ${backupPath}`);
      }
      for (const p of prepared) {
        journal.append({
          uuid: p.s.key, collection: col, key: p.s.key,
          beforeHash: p.s.before ? journal.hash(p.s.before) : null, afterHash: journal.hash(p.after),
          backupPath, patch: { _soulGifts: p.s.before ? "update" : "create" }, note: "soul-gifts author script",
        });
      }
      report.push({ col, written: prepared.length, backupPath });
    }
    return report;
  }
  return { get, scan, put, update, changes, summary, commit };
}

// ---- ctx -------------------------------------------------------------------------------
export function makeCtx({ token, apply, only, log }) {
  const reg = makeIdRegistry();
  const store = makeStore(token, { apply });
  const ctx = {
    token, apply, only, store, stage: store,
    log: (...a) => log("[soul-gifts]", ...a),
    id: reg.id, idRegistry: reg.dump, folders: null,
    wants: (g) => !only || only.has(g),
    async read(ref) { const [c, key] = itemKey(ref); return store.get(c, key); },
    async readEffects(ref) {
      const [c] = itemKey(ref);
      const out = [];
      const item = await ctx.read(ref);
      for (const eid of item?.effects ?? []) {
        const [, ek] = effectKey(ref, eid);
        const d = await store.get(c, ek);
        if (d) out.push(d);
      }
      return out;
    },
    async actorId(name) {
      const id = ACTORS[name];
      if (!id) throw new Error(`unknown actor ${name}`);
      const a = await store.get("actors", `!actors!${id}`);
      if (!a || a.name !== name) throw new Error(`actor ${name} (${id}) not found / name mismatch (${a?.name})`);
      return id;
    },
    readActor: (id) => store.get("actors", `!actors!${id}`),
  };
  return ctx;
}

// ---- folders ---------------------------------------------------------------------------
export async function ensureFolders(ctx) {
  const { store } = ctx;
  const donor = await store.get("folders", `!folders!${FOLDER_DONOR}`);
  const root = await store.get("folders", `!folders!${SKILL_ROOT_FOLDER}`);
  if (!donor || !root) throw new Error("folder donor / Skill root folder missing in this world");
  const mk = (name, parent, sort) => {
    const id = ctx.id("folder:" + name);
    return { id, make: () => ({
      name, type: "Item", folder: parent, sorting: "a", _id: id, description: "", sort, color: null, flags: {},
      _stats: { ...clone(donor._stats), compendiumSource: null, duplicateSource: null },
    }) };
  };
  const unique = mk("Unique Skill", SKILL_ROOT_FOLDER, 900000);
  const kids = ["Hina", "Blanche", "Keren", "Zarg"].map((n, i) => ({ n, ...mk(n === "Hina" ? "Hina" : n, unique.id, (i + 1) * 100000) }));
  // child folder names are not unique across the id registry, so namespace them
  const out = {};
  for (const [name, f] of [["Unique Skill", unique], ...kids.map((x) => [x.n, x])]) {
    const doc = f.make();
    const key = `!folders!${f.id}`;
    const cur = await store.get("folders", key);
    if (cur && (cur.name !== doc.name || cur.type !== "Item")) throw new Error(`folder id collision at ${f.id}: existing "${cur.name}"`);
    if (cur) { // keep what exists, only enforce name/parent
      const next = { ...cur, name: doc.name, folder: doc.folder, type: "Item" };
      await store.put("folders", key, next, "Folder");
    } else await store.put("folders", key, doc, "Folder");
    out[name === "Unique Skill" ? "unique" : name.toLowerCase()] = f.id;
  }
  // children share the name "Hina" etc.; ids come from ctx.id("folder:<name>") so they cannot clash
  ctx.folders = out;
  return out;
}

// ---- donor clone -----------------------------------------------------------------------
export async function cloneDonor(ctx, donorRef, { id, name, img, folder, props, container, keepEffects = true }) {
  const donor = await ctx.read(donorRef);
  if (!donor) throw new Error("cloneDonor: donor not found " + JSON.stringify(donorRef));
  const item = clone(donor);
  item._id = id; item.name = name;
  if (img) item.img = img;
  if (folder !== undefined) item.folder = folder;
  item.system.uniqueId = id;
  if (container !== undefined) item.system.container = container;
  if (props) item.system.props = { ...item.system.props, ...clone(props) };
  item._stats = { ...item._stats, compendiumSource: null, duplicateSource: null };
  const effects = [];
  if (keepEffects) {
    let i = 0;
    for (const e of await ctx.readEffects(donorRef)) {
      const ne = clone(e);
      ne._id = ctx.id(`ae:${id}:${e.name || ""}:${i++}`);
      ne.origin = null;
      const csb = ne.flags?.["custom-system-builder"];
      if (csb) { csb.originalParentId = id; csb.originalId = ne._id; csb.originalUuid = `Item.${id}.ActiveEffect.${ne._id}`; }
      effects.push(ne);
    }
  }
  item.effects = effects.map((e) => e._id);
  return { item, effects, donor };
}

async function putEffects(ctx, ref, effects) {
  for (const e of effects) {
    const [c, key] = effectKey(ref, e._id);
    await ctx.store.put(c, key, e, "ActiveEffect");
  }
}

export async function ensureMaster(ctx, bundle, { folder } = {}) {
  const ref = { kind: "master", id: bundle.item._id };
  const [c, key] = itemKey(ref);
  const cur = await ctx.store.get(c, key);
  if (cur && cur.name !== bundle.item.name) throw new Error(`master id collision at ${key}: existing "${cur.name}"`);
  const item = clone(bundle.item);
  if (folder) item.folder = folder;
  if (bundle.ownership) item.ownership = clone(bundle.ownership);
  item.system.uniqueId = item._id;
  item.flags = { ...(item.flags || {}), "custom-system-builder": { ...(item.flags?.["custom-system-builder"] || {}), version: CSB_VERSION } };
  assertProps(item, bundle.donor, bundle.allow || {});
  if (cur) {
    // preserve creation stats of an existing master
    item._stats = { ...item._stats, createdTime: cur._stats?.createdTime, modifiedTime: cur._stats?.modifiedTime };
  }
  await ctx.store.put(c, key, item, "Item");
  await putEffects(ctx, ref, bundle.effects);
  return ref;
}

// ---- PC copy ---------------------------------------------------------------------------
async function actorMostCommon(ctx, actorId) {
  const rows = await ctx.store.scan("actors", `!actors.items!${actorId}.`);
  const tally = (f) => {
    const m = new Map();
    for (const [, v] of rows) { const s = JSON.stringify(f(v)); m.set(s, (m.get(s) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const own = tally((v) => v.ownership), fol = tally((v) => v.folder ?? null);
  return { ownership: own ? JSON.parse(own) : undefined, folder: fol !== undefined ? JSON.parse(fol) : null };
}

export async function ensurePcCopy(ctx, { actorId, masterId, pcId, container, containerPcId, effects = true, compendiumSource, folder, ownership }) {
  const masterRef = { kind: "master", id: masterId };
  const master = await ctx.read(masterRef);
  if (!master) throw new Error("ensurePcCopy: master not staged/stored: " + masterId);
  const id = pcId || ctx.id(`pc:${actorId}:${masterId}`);
  const ref = { kind: "pc", actorId, id };
  const [c, key] = itemKey(ref);
  const cur = await ctx.store.get(c, key);
  const common = await actorMostCommon(ctx, actorId);
  const isChild = !!(container ?? containerPcId ?? master.system.container);
  const pc = clone(master);
  pc._id = id;
  pc.folder = folder !== undefined ? folder : common.folder;
  pc.ownership = ownership ?? common.ownership ?? master.ownership;
  pc.system.uniqueId = masterId;
  if (containerPcId) pc.system.container = containerPcId;
  pc._stats = { ...master._stats, compendiumSource: (compendiumSource ?? !isChild) ? `Item.${masterId}` : null, duplicateSource: null };
  pc.flags = { ...(master.flags || {}), "custom-system-builder": { ...(master.flags?.["custom-system-builder"] || {}), version: CSB_VERSION } };
  if (cur) { pc._stats.createdTime = cur._stats?.createdTime; pc._stats.modifiedTime = cur._stats?.modifiedTime; }
  const mEff = effects ? await ctx.readEffects(masterRef) : [];
  pc.effects = mEff.map((e) => e._id);
  await ctx.store.put(c, key, pc, "Item");
  for (const e of mEff) {
    const pe = clone(e);
    if (pe.flags?.["custom-system-builder"]) { // PC AEs keep master ids, originalParentId = master item
      pe.flags["custom-system-builder"].originalParentId = masterId;
      pe.flags["custom-system-builder"].originalId = e._id;
      pe.flags["custom-system-builder"].originalUuid = `Item.${masterId}.ActiveEffect.${e._id}`;
    }
    const [ec, ek] = effectKey(ref, e._id);
    await ctx.store.put(ec, ek, pe, "ActiveEffect");
  }
  await ctx.store.update("actors", `!actors!${actorId}`, "Actor", (a) => {
    a.items = Array.isArray(a.items) ? a.items : [];
    if (!a.items.includes(id)) a.items.push(id);
    return a;
  });
  return id;
}

// ---- edits on existing items -----------------------------------------------------------
async function donorDoc(ctx, donor) {
  if (!donor) return null;
  if (donor.kind) return ctx.read(donor);
  return donor; // already a doc
}
export async function setTableRows(ctx, ref, tableName, rows, { donor, allowColumns = {}, allowProps = [] } = {}) {
  const [c, key] = itemKey(ref);
  const arr = Array.isArray(rows) ? rows : Object.values(rows);
  const table = {};
  arr.forEach((r, i) => { table[String(i)] = clone(r); });
  await ctx.store.update(c, key, "Item", async (doc) => {
    doc.system.props[tableName] = table;
    const dd = await donorDoc(ctx, donor);
    if (dd) assertProps({ ...doc, system: { props: { [tableName]: table } } }, dd, { allowColumns, allowProps });
    return doc;
  });
}
export async function setProps(ctx, ref, propsObj, { donor, allowProps = [], allowColumns = {} } = {}) {
  const [c, key] = itemKey(ref);
  await ctx.store.update(c, key, "Item", async (doc) => {
    Object.assign(doc.system.props, clone(propsObj));
    const dd = await donorDoc(ctx, donor);
    if (dd) assertProps({ ...doc, system: { props: clone(propsObj) } }, dd, { allowProps, allowColumns });
    return doc;
  });
}
export async function ensureAE(ctx, ref, effectDoc) {
  if (!effectDoc?._id) throw new Error("ensureAE: effectDoc._id required (use ctx.id)");
  const [c, key] = itemKey(ref);
  const [ec, ek] = effectKey(ref, effectDoc._id);
  await ctx.store.put(ec, ek, effectDoc, "ActiveEffect");
  await ctx.store.update(c, key, "Item", (it) => {
    it.effects = Array.isArray(it.effects) ? it.effects : [];
    if (!it.effects.includes(effectDoc._id)) it.effects.push(effectDoc._id);
    return it;
  });
}
