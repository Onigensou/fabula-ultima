#!/usr/bin/env node
"use strict";
// 2026-12-06 gear skill level, Part 3 (user: "proceed as you recommend"): the Adept Fire Wand master
// (world Items folder, LJn3h9S03gES5tG6) held Ignis Alta TWICE — 2OaOMrYZMKcO0skA and UaATBKfxvV8ab0SJ,
// identical but for their ids (an accidental duplicate). Its "+1 Ignis Alta" effect is the one grant;
// keep the first copy, delete the second and its rows in the wand's item_skill_active / related_item_list.
// (The GM user's CSB sheet sort order still names the id: harmless UI state, left alone.)
// GAME CLOSED.  node tools/safe-edit/bin/_gear-sl-wand-dupe-1206.js [--apply]
const fs = require("fs");
const path = require("path");
const { openCollection } = require("../lib/db");
const { assertGameClosed } = require("../lib/lock");
const { snapshotCollection } = require("../lib/backup");

const APPLY = process.argv.includes("--apply");
const WAND = "LJn3h9S03gES5tG6", KEEP = "2OaOMrYZMKcO0skA", DROP = "UaATBKfxvV8ab0SJ";
const REPORT_DIR = path.join(__dirname, "..", "..", "..", "save-backups", "2026-12-06-gear-sl");

(async () => {
  assertGameClosed();
  // backup BEFORE opening the store (a copy of an open store fails on its LOCK)
  const bak = APPLY ? snapshotCollection("items") : null;
  const db = await openCollection("items");
  try {
    const get = async (k) => { try { return await db.get(k); } catch { return null; } };
    const wand = await get(`!items!${WAND}`), keep = await get(`!items!${KEEP}`), drop = await get(`!items!${DROP}`);
    if (!wand || wand.name !== "Adept Fire Wand") throw new Error(`wand is ${wand?.name}`);
    if (!keep || keep.name !== "Ignis Alta" || keep.system?.container !== WAND) throw new Error("kept copy missing");
    if (!drop) {
      const left = ["item_skill_active", "related_item_list"].filter((t) => wand.system?.props?.[t]?.[DROP]);
      if (!left.length) { console.log("SKIP: already removed"); return; }
    } else {
      if (drop.name !== "Ignis Alta" || drop.system?.container !== WAND) throw new Error(`drop is ${drop.name} in ${drop.system?.container}`);
      // identical apart from ids?
      const norm = (d) => { const c = JSON.parse(JSON.stringify(d)); delete c._id; delete c._stats; if (c.system) delete c.system.uniqueId; return JSON.stringify(c); };
      if (norm(keep) !== norm(drop)) throw new Error("the two copies differ: not a pure duplicate, stopping");
      if ((drop.effects ?? []).length) throw new Error("the duplicate has effects: stopping");
    }
    const ops = [];
    const w = JSON.parse(JSON.stringify(wand));
    for (const t of ["item_skill_active", "related_item_list"]) if (w.system?.props?.[t]?.[DROP]) delete w.system.props[t][DROP];
    ops.push({ type: "put", key: `!items!${WAND}`, value: w });
    if (drop) ops.push({ type: "del", key: `!items!${DROP}` });
    console.log(`${APPLY ? "APPLY" : "DRY RUN"}: delete Ignis Alta ${DROP}${drop ? "" : " (already gone)"}; wand rows removed from item_skill_active / related_item_list; keep ${KEEP}`);
    if (!APPLY) return;
    console.log("backup items:", bak);
    fs.appendFileSync(path.join(REPORT_DIR, "README.md"), `\n## Part 3: Adept Fire Wand duplicate Ignis Alta (${DROP}) deleted ${new Date().toISOString()}\nItems backup: ${bak}\n`);
    await db.batch(ops);
    console.log("done");
  } finally { await db.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
