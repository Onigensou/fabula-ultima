// To-do 28 (2026-11-30): author Beowulf, Rocket Punch, Therion Ripper + Akromorphosis / Greater Akromorphosis.
// Documents come from lib/unarmed-gear-docs.js. Writes (game CLOSED, stores backed up first):
//   items   3 weapons (Rocket Punch text + flags), 3 new contained passives, 2 Mutant skills
//   actors  the stash copies + their own passives (EXFURSION Party), the Mutant class actor's 2 skills
//   slot 1  the stash part, in fu-saves (host machine only, not in git)
//   node tools/safe-edit/bin/_build-unarmed-gear.js            (dry run)
//   node tools/safe-edit/bin/_build-unarmed-gear.js --apply [--slot]
const path = require("path"), fs = require("fs"), { isDeepStrictEqual } = require("util");
const { ClassicLevel } = require(path.join(__dirname, "..", "node_modules", "classic-level"));
const { IDS, build } = require("../lib/unarmed-gear-docs.js");
const ROOT = path.join(__dirname, "..", "..", "..", "worlds", "fabula-ultima-2");
const APPLY = process.argv.includes("--apply"), SLOT = process.argv.includes("--slot");
const GM = "JQGNzKpDPHJmcUIW", NOW = Date.now();
const stats = (old) => ({ compendiumSource: null, duplicateSource: null, coreVersion: "12.343", systemId: "custom-system-builder", systemVersion: "4.8.5", createdTime: NOW, ...old, modifiedTime: NOW, lastModifiedBy: GM });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const same = (a, b) => isDeepStrictEqual({ ...a, _stats: 0 }, { ...b, _stats: 0 });

async function open(store) {
  const dir = path.join(ROOT, "data", store);
  const lock = path.join(dir, "LOCK");
  if (fs.existsSync(lock)) { try { fs.renameSync(lock, lock); } catch { throw new Error(`${dir} is locked: close Foundry first`); } }
  if (APPLY) {
    const bk = path.join(__dirname, "..", "backups", `${stamp}-fabula-ultima-2-${store}-unarmed-gear`);
    fs.cpSync(dir, bk, { recursive: true, filter: (p) => !/[\\/]LOCK$/.test(p) });
    console.log("backup:", bk);
  }
  const db = new ClassicLevel(dir, { valueEncoding: "json" });
  await db.open();
  return db;
}
const get = async (db, k) => { try { return (await db.get(k)) ?? null; } catch { return null; } };

(async () => {
  const items = await open("items"), actors = await open("actors");
  try {
    const W = {}, A = { [IDS.stash]: {}, [IDS.mutant]: {} };
    const need = [...Object.values(IDS.weapons).map((w) => w.world), IDS.hatchetPassive, IDS.akro.world, IDS.greater.world];
    for (const id of need) W[id] = await get(items, `!items!${id}`);
    for (const id of [...Object.values(IDS.weapons).map((w) => w.stash), IDS.hatchetStash]) A[IDS.stash][id] = await get(actors, `!actors.items!${IDS.stash}.${id}`);
    for (const id of [IDS.akro.mutant, IDS.greater.mutant]) A[IDS.mutant][id] = await get(actors, `!actors.items!${IDS.mutant}.${id}`);
    for (const [k, v] of [...Object.entries(W), ...Object.values(A).flatMap((o) => Object.entries(o))]) if (!v) throw new Error("missing document " + k);
    const out = build({ get: (id) => W[id], sub: (a, id) => A[a][id] });

    // One document → its own key plus one key per effect (stores hold effect ids on the parent).
    const plan = async (db, key, aeKey, doc, parentOld) => {
      const old = await get(db, key);
      // `effects` from the builder are full documents only where it rebuilt them.
      const full = (doc.effects ?? []).filter((e) => e && typeof e === "object");
      const ids = full.length ? full.map((e) => e._id) : (doc.effects ?? []);
      const ops = [];
      for (const e of full) {
        const oldAe = await get(db, aeKey(e._id));
        const next = { ...e, _stats: stats(oldAe?._stats) };
        if (!oldAe || !same(oldAe, next)) ops.push({ type: "put", key: aeKey(e._id), value: next });
      }
      if (full.length && old?.effects?.some((i) => !ids.includes(i))) throw new Error(`${doc.name}: would drop effects`);
      const next = { ...doc, effects: ids, _stats: old ? stats(old._stats) : stats() };
      if (!old || !same(old, next)) ops.push({ type: "put", key, value: next });
      console.log(old ? (ops.length ? "update" : "same  ") : "create", key, doc.name, `${full.length} effects`);
      return ops;
    };
    const itemOps = [], actorOps = [];
    for (const d of out.world) itemOps.push(...await plan(items, `!items!${d._id}`, (e) => `!items.effects!${d._id}.${e}`, d));
    for (const [aid, docs] of Object.entries(out.embedded)) {
      const actor = await get(actors, `!actors!${aid}`);
      const ids = [...actor.items];
      for (const d of docs) {
        actorOps.push(...await plan(actors, `!actors.items!${aid}.${d._id}`, (e) => `!actors.items.effects!${aid}.${d._id}.${e}`, d));
        if (!ids.includes(d._id)) ids.push(d._id);
      }
      if (ids.length !== actor.items.length) actorOps.push({ type: "put", key: `!actors!${aid}`, value: { ...actor, items: ids, _stats: stats(actor._stats) } });
    }
    console.log(`${itemOps.length} item writes, ${actorOps.length} actor writes${APPLY ? "" : " (dry run)"}`);
    if (APPLY) { if (itemOps.length) await items.batch(itemOps); if (actorOps.length) await actors.batch(actorOps); }
  } finally { await items.close(); await actors.close(); }

  if (SLOT) {
    const f = path.join(ROOT, "fu-saves", "slot-1.json");
    const s = JSON.parse(fs.readFileSync(f, "utf8"));
    const list = s.data.partyActorData.items;
    const at = (id) => list.findIndex((i) => i._id === id);
    const bases = { [IDS.hatchetPassive]: list[at(IDS.hatchetStash)] };
    const out = build({ get: (id) => bases[id] ?? list[at(Object.values(IDS.weapons).find((w) => w.world === id)?.stash)] ?? list[at(IDS.hatchetStash)], sub: (a, id) => list[at(id)] ?? list[at(IDS.hatchetStash)] });
    let n = 0;
    for (const d of out.embedded[IDS.stash]) {
      const i = at(d._id);
      if (i < 0) { list.push(d); n++; console.log("slot 1 create", d._id, d.name, "in", d.system.container); }
      else if (!isDeepStrictEqual(list[i], d)) { list[i] = d; n++; console.log("slot 1 update", d._id, d.name); }
      else console.log("slot 1 same", d._id, d.name);
    }
    if (APPLY && n) {
      const bk = path.join(ROOT, "..", "..", "..", "save-backups", `${stamp.slice(0, 10)}-unarmed-gear`);
      fs.mkdirSync(bk, { recursive: true });
      fs.copyFileSync(f, path.join(bk, `slot-1-${stamp}.json`));
      fs.writeFileSync(f, JSON.stringify(s));
      console.log("slot 1 written; backup:", bk);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
