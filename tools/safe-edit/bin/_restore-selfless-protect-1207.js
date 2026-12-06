#!/usr/bin/env node
"use strict";
// 2026-12-07 week (user: "put it back on the armor, that's a bug"): the 12-05 live fix
// detached Hina's Protect from +4 The Selfless (container → null), which left the armor
// with no Protect of its own. Re-add a level-1 Protect child to the armor, cloned from
// Hina's own Protect (identical to the world gear child YBTRLqaFzBFu5xyt but for "1" vs 1).
// GAME CLOSED. node tools/safe-edit/bin/_restore-selfless-protect-1207.js [--dry]
const fs = require("fs");
const path = require("path");
const { openCollection } = require("../lib/db");
const DRY = process.argv.includes("--dry");
const HINA = "dafTLBUscCDNgq8H", ARMOR = "SCdL3yGW9VO3LnOC", OWN = "2wtmJwJBfSFmwHq8";
const rid = () => { const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (let i = 0; i < 16; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };
(async () => {
  const db = await openCollection("actors");
  try {
    const actorKey = `!actors!${HINA}`;
    const actor = await db.get(actorKey);
    const armor = await db.get(`!actors.items!${HINA}.${ARMOR}`);
    if (!/The Selfless/.test(armor.name)) throw new Error(`armor is "${armor.name}"`);
    // already restored?
    for await (const [, v] of db.iterator({ gte: `!actors.items!${HINA}.`, lt: `!actors.items!${HINA}/` })) {
      if (v.name === "Protect" && v.system?.container === ARMOR) { console.log(`SKIP: armor already holds Protect ${v._id}`); return; }
    }
    const own = await db.get(`!actors.items!${HINA}.${OWN}`);
    const effIds = own.effects ?? [];
    const effs = [];
    for (const e of effIds) effs.push(await db.get(`!actors.items.effects!${HINA}.${OWN}.${e}`));
    const backupDir = path.join(__dirname, "..", "..", "..", "save-backups", "2026-12-07-selfless-protect");
    if (!DRY) { fs.mkdirSync(backupDir, { recursive: true }); fs.writeFileSync(path.join(backupDir, "hina-actor.json"), JSON.stringify(actor)); }
    const newId = rid();
    const child = JSON.parse(JSON.stringify(own));
    child._id = newId;
    child.system.container = ARMOR;
    child.system.props.level = 1;
    const newEffIds = [];
    const effDocs = effs.map((e) => { const c = JSON.parse(JSON.stringify(e)); c._id = rid(); newEffIds.push(c._id); return c; });
    child.effects = newEffIds;
    console.log(`${DRY ? "WOULD ADD" : "ADD"} Protect ${newId} (lvl 1) inside ${armor.name} ${ARMOR}, effects ${newEffIds.join(",")}`);
    if (DRY) return;
    const ops = [{ type: "put", key: `!actors.items!${HINA}.${newId}`, value: child }];
    effDocs.forEach((e) => ops.push({ type: "put", key: `!actors.items.effects!${HINA}.${newId}.${e._id}`, value: e }));
    actor.items = [...actor.items, newId];
    ops.push({ type: "put", key: actorKey, value: actor });
    await db.batch(ops);
    console.log(`done; Hina items ${actor.items.length}; backup ${backupDir}`);
  } finally { await db.close(); }
})();
