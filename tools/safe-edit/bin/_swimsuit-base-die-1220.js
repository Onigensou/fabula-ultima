"use strict";
// 2026-12-20: re-apply migration 2026-12-20-swimsuit-base-die offline after taking the co-dev's
// actors/items stores in the v1.0.832 merge (their stores predate the GM-boot run; the ledger in
// settings already records the key, so the boot will not redo it).
// Swift Swimmer override_dex -> max(12 + target.bonus_dex, 1) at priority 60.
// Usage: node bin/_swimsuit-base-die-1220.js [--dry-run]
const { openCollection } = require("../lib/db");
const { snapshotCollection } = require("../lib/backup");
const journal = require("../lib/journal");

const NEW = '${and(isEquipped, ae("Wet")) ? max(12 + target.bonus_dex, 1) : 0}$';
const DRY = process.argv.includes("--dry-run");
const TARGETS = [
  { coll: "items", key: "!items.effects!lRk4pXxACoezIlOD.jBvfMYjwWoM8KK3u", uuid: "Item.lRk4pXxACoezIlOD" },
  { coll: "actors", key: "!actors.items.effects!gdJZ1L1kv5mjTTMr.BRNmLkWm9FSqbXRK.F7aMaP8tPVFtYD8U", uuid: "Actor.gdJZ1L1kv5mjTTMr.Item.BRNmLkWm9FSqbXRK" },
];

(async () => {
  for (const t of TARGETS) {
    const backup = DRY ? null : snapshotCollection(t.coll);
    const db = await openCollection(t.coll);
    try {
      const ae = await db.get(t.key);
      if (ae?.name !== "Swift Swimmer") throw new Error(`${t.key}: not Swift Swimmer (${ae?.name})`);
      const before = journal.hash(ae);
      const c = ae.changes.find((x) => x.key === "override_dex");
      console.log(t.coll, "before:", c.value, "p" + c.priority);
      if (c.value === NEW && Number(c.priority) === 60) { console.log("  already new"); continue; }
      c.value = NEW; c.priority = 60;
      if (DRY) continue;
      await db.put(t.key, ae);
      await db.compactRange("\x00", "\xff");
      const back = await db.get(t.key);
      journal.append({ uuid: t.uuid, collection: t.coll, key: t.key, beforeHash: before, afterHash: journal.hash(back),
        backupPath: backup, patch: { override_dex: NEW, priority: 60 }, note: "Swimsuit base-die re-apply after v1.0.832 merge" });
      console.log("  after:", back.changes.find((x) => x.key === "override_dex").value, "| backup", backup);
    } finally {
      await db.close();
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
