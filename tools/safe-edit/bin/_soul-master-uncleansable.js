"use strict";
// 2026-12-12: Nidhogg's Soul Master strip must not be cleansable (co-worker report, user go-ahead).
// Sets flags.fabula-ultima-companion.uncleansable = true on the effect template the passive applies
// (Actor UfL16aNJqFM6Zw55 > Item b2rXFpq4TjJQ4ub9 > ActiveEffect fY1L3bfiZ1nCDG8P). Keeps the debuff tag.
// Game must be closed. Usage: node bin/_soul-master-uncleansable.js [--dry-run]
const { openCollection } = require("../lib/db");
const { snapshotCollection } = require("../lib/backup");
const journal = require("../lib/journal");

const NS = "fabula-ultima-companion";
const ACTOR = "UfL16aNJqFM6Zw55", ITEM = "b2rXFpq4TjJQ4ub9", EFF = "fY1L3bfiZ1nCDG8P";
const dry = process.argv.includes("--dry-run");

(async () => {
  const backupPath = dry ? null : snapshotCollection("actors");
  const db = await openCollection("actors");
  try {
    // The effect can live as its own embedded-effect key, or inline in the item's effects array.
    const effKey = `!actors.items.effects!${ACTOR}.${ITEM}.${EFF}`;
    const itemKey = `!actors.items!${ACTOR}.${ITEM}`;
    let eff = null;
    try { eff = await db.get(effKey); } catch (e) { if (e.code !== "LEVEL_NOT_FOUND") throw e; }
    if (eff) {
      const before = journal.hash(eff);
      eff.flags = eff.flags ?? {};
      eff.flags[NS] = { ...(eff.flags[NS] ?? {}), uncleansable: true };
      console.log("embedded key", effKey, "name", eff.name, "tags", JSON.stringify(eff.system?.tags), "flags", JSON.stringify(eff.flags[NS]));
      if (!dry) {
        await db.put(effKey, eff);
        journal.append({ uuid: `Actor.${ACTOR}.Item.${ITEM}.ActiveEffect.${EFF}`, collection: "actors", key: effKey,
          beforeHash: before, afterHash: journal.hash(eff), backupPath, patch: { [`flags.${NS}.uncleansable`]: true },
          note: "Soul Master strip uncleansable (2026-12-12)" });
      }
    }
    const item = await db.get(itemKey);
    console.log("item", item.name, "effects field:", JSON.stringify(item.effects).slice(0, 200));
    if (Array.isArray(item.effects) && item.effects.some((x) => typeof x === "object" && x?._id === EFF)) {
      const before = journal.hash(item);
      const e = item.effects.find((x) => x._id === EFF);
      e.flags = e.flags ?? {}; e.flags[NS] = { ...(e.flags[NS] ?? {}), uncleansable: true };
      console.log("inline effect patched", JSON.stringify(e.flags[NS]));
      if (!dry) {
        await db.put(itemKey, item);
        journal.append({ uuid: `Actor.${ACTOR}.Item.${ITEM}`, collection: "actors", key: itemKey,
          beforeHash: before, afterHash: journal.hash(item), backupPath, patch: { inlineEffect: EFF, uncleansable: true },
          note: "Soul Master strip uncleansable (2026-12-12)" });
      }
    }
    if (!eff && !(Array.isArray(item.effects) && item.effects.some((x) => x?._id === EFF))) throw new Error("effect not found");
    console.log(dry ? "DRY RUN, nothing written" : `written; backup ${backupPath}`);
  } finally { await db.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
