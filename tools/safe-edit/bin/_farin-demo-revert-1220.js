"use strict";
// 2026-12-20: revert Farin's 12-18/19 class demo leftovers (user call: Farin keeps Ace of Cards
// as her main class; the Tamer + Gourmet demo additions go). Removes the 10 Tamer/Gourmet skill
// items (+ their embedded effects), class_list rows Tamer/Gourmet, and flags tamerStock/gourmet.
// Ace of Cards skills + aceDeck flag stay. Usage: node bin/_farin-demo-revert-1220.js [--dry-run]
const { openCollection } = require("../lib/db");
const { snapshotCollection } = require("../lib/backup");
const journal = require("../lib/journal");

const ACTOR = "XIuH4g1Z6LHRiDwy";
const DROP_CLASSES = new Set(["Tamer", "Gourmet"]);
const DRY = process.argv.includes("--dry-run");

(async () => {
  const backup = DRY ? null : snapshotCollection("actors");
  const db = await openCollection("actors");
  try {
    const key = `!actors!${ACTOR}`;
    const actor = await db.get(key);
    const before = journal.hash(actor);
    const drop = [];
    for (const id of actor.items) {
      const it = await db.get(`!actors.items!${ACTOR}.${id}`);
      const cls = it?.system?.props?.class;
      if (DROP_CLASSES.has(cls)) drop.push({ id, name: it.name, effects: it.effects || [] });
    }
    console.log("drop items:", drop.map((d) => d.name).join(", "));
    const ops = [];
    for (const d of drop) {
      ops.push({ type: "del", key: `!actors.items!${ACTOR}.${d.id}` });
      for (const e of d.effects) ops.push({ type: "del", key: `!actors.items.effects!${ACTOR}.${d.id}.${e}` });
    }
    const dropIds = new Set(drop.map((d) => d.id));
    actor.items = actor.items.filter((id) => !dropIds.has(id));
    const cl = actor.system.props.class_list;
    const kept = Object.values(cl).filter((r) => !DROP_CLASSES.has(r.class_name));
    actor.system.props.class_list = Object.fromEntries(kept.map((r, i) => [String(i), r]));
    const f = actor.flags["fabula-ultima-companion"];
    delete f.tamerStock;
    delete f.gourmet;
    console.log("class_list:", kept.map((r) => `${r.class_name} ${r.level}`).join(", "), "| items left", actor.items.length, "| ops", ops.length);
    if (DRY) return;
    ops.push({ type: "put", key, value: actor });
    await db.batch(ops);
    await db.compactRange("\x00", "\xff");
    const back = await db.get(key);
    journal.append({ uuid: `Actor.${ACTOR}`, collection: "actors", key, beforeHash: before, afterHash: journal.hash(back),
      backupPath: backup, patch: { removedItems: drop.map((d) => d.name), removedClasses: [...DROP_CLASSES], removedFlags: ["tamerStock", "gourmet"] },
      note: "Farin demo leftovers revert (keep Ace of Cards)" });
    console.log("done; backup", backup);
  } finally {
    await db.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
