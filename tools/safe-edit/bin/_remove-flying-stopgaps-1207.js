#!/usr/bin/env node
"use strict";
// Batch B #2 (2026-12-07 week): melee skills are now range-gated against Flying in
// code (snapshot.js applySkillRangeGate). The two live stopgaps from the 12-05
// session, `target_eligibility: "1 - TARGET_IS_FLYING"`, come off: they ignored the
// bypass (a flying attacker / CAN_REACH_FLYING) that the code gate honours.
//   Asura  0AwQ7wEDz4ISA9mA  Asura Strike  NFruWlBHrgfNSJmM
//   Deva   amxILxU7mqQ0jKhZ  Ground Slam   DvGroundSlam0001
// GAME CLOSED. Run from the Data checkout whose world you mean (live = Data/):
//   node tools/safe-edit/bin/_remove-flying-stopgaps-1207.js [--dry]
// Edits the embedded item keys (`!actors.items!<actor>.<item>`); re-check save
// slots after (slotdiff) since a slot may carry its own Asura/Deva copy.
const { openCollection } = require("../lib/db");
const DRY = process.argv.includes("--dry");
const TARGETS = [
  ["0AwQ7wEDz4ISA9mA", "NFruWlBHrgfNSJmM", "Asura Strike"],
  ["amxILxU7mqQ0jKhZ", "DvGroundSlam0001", "Ground Slam"],
];
const STOPGAP = "1 - TARGET_IS_FLYING";
(async () => {
  const db = await openCollection("actors");
  try {
    for (const [aid, iid, name] of TARGETS) {
      const key = `!actors.items!${aid}.${iid}`;
      let doc;
      try { doc = await db.get(key); } catch { console.log(`MISSING ${name} (${key})`); continue; }
      const cur = String(doc.system?.props?.target_eligibility ?? "");
      if (doc.name !== name) { console.log(`SKIP ${key}: name is "${doc.name}", expected "${name}"`); continue; }
      if (cur.trim() !== STOPGAP) { console.log(`SKIP ${name}: target_eligibility is "${cur}" (not the stopgap)`); continue; }
      console.log(`${DRY ? "WOULD CLEAR" : "CLEAR"} ${name}: target_eligibility "${cur}" -> ""`);
      if (!DRY) { doc.system.props.target_eligibility = ""; await db.put(key, doc); }
    }
  } finally { await db.close(); }
})();
