"use strict";
// Pit Road story tile (Valley_Map019 -> Feeding Pit): expire on the switch
// "Rakshasa Defeated" instead of on landing. World scenes store + save slot 1.
// Game closed. Dry run unless --apply.
const fs = require("node:fs"), path = require("node:path");
const { ClassicLevel } = require("classic-level");
const { WORLDS_DIR, DEFAULT_WORLD } = require(path.join(__dirname, "..", "lib", "paths.js"));
const MOD = "fabula-ultima-companion", SCENE = "ST03Wjy5ZaVRND4m", TILE = "uIfufi9iQR9uBhOR", SWITCH = "Rakshasa Defeated";
const APPLY = process.argv.includes("--apply");
const world = path.join(WORLDS_DIR, DEFAULT_WORLD);
(async () => {
  const db = new ClassicLevel(path.join(world, "data", "scenes"), { valueEncoding: "json" });
  await db.open();
  const key = `!scenes.tiles!${SCENE}.${TILE}`;
  const doc = await db.get(key);
  const dp = doc.flags[MOD].dungeonPathing;
  console.log("world:", dp.expireSwitch ?? "(none)", "expired:", dp.expired ?? false, "keys:", Object.keys(dp).length);
  if (APPLY) { dp.expireSwitch = SWITCH; await db.put(key, doc); }
  console.log("world now:", (await db.get(key)).flags[MOD].dungeonPathing.expireSwitch ?? "(none)");
  await db.close();
  const p = path.join(world, "fu-saves", "slot-1.json");
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  const sdp = j.data.sceneTileVisibility[SCENE][TILE].flags[MOD].dungeonPathing;
  console.log("slot 1:", sdp.expireSwitch ?? "(none)");
  if (APPLY) { sdp.expireSwitch = SWITCH; fs.writeFileSync(p, JSON.stringify(j)); console.log("slot 1 now:", JSON.parse(fs.readFileSync(p, "utf8")).data.sceneTileVisibility[SCENE][TILE].flags[MOD].dungeonPathing.expireSwitch); }
})().catch((e) => { console.error(e); process.exit(1); });
