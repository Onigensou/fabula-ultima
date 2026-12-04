// _deva-stack-icons-1204 — Deva's stack counters get real icons (user 12-04, Deva to-do #4).
// Strike Stack (pushes her toward Fury / Light) → Buff Icon/Holy.png (gold sun);
// Magic Stack (toward Focus / Dark) → Buff Icon/Dark.png (violet vortex). Both were img null,
// so the Study card / status strip showed a blank counter. Game CLOSED. Dry run; --apply writes. Idempotent.
const { openCollection } = require("../lib/db");
const { snapshotCollection } = require("../lib/backup");
const APPLY = process.argv.includes("--apply");
const BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/";
const WANT = {
  "!actors.items.effects!amxILxU7mqQ0jKhZ.DvDisciplineP001.DvAeStrikeStack1": ["Strike Stack", `${BASE}Holy.png`],
  "!actors.items.effects!amxILxU7mqQ0jKhZ.DvDisciplineP001.DvAeMagicStack01": ["Magic Stack", `${BASE}Dark.png`],
};
(async () => {
  if (APPLY) console.log("snapshot", snapshotCollection("actors"));
  const db = await openCollection("actors");
  try {
    for (const [k, [name, img]] of Object.entries(WANT)) {
      const e = await db.get(k);
      if (e?.name !== name) throw new Error(`${k} is ${e?.name}`);
      if (e.img === img) { console.log(`skip  ${name} already set`); continue; }
      console.log(`${APPLY ? "write" : "would"} ${name}: ${e.img} → ${img.split("/").pop()}`);
      if (!APPLY) continue;
      e.img = img; if ("icon" in e) e.icon = img;
      await db.put(k, e);
      if ((await db.get(k)).img !== img) throw new Error("read-back failed");
    }
    // The parent item embeds its effects too — keep the inline copy in step.
    const ik = "!actors.items!amxILxU7mqQ0jKhZ.DvDisciplineP001";
    const it = await db.get(ik);
    const inline = (it.effects ?? []).filter((x) => typeof x === "object");
    console.log(`  item effects stored as ${inline.length ? "objects" : "ids"}`);
  } finally { await db.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
