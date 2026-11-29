"use strict";
// To-do 32: Abandoned Monastery (Valley_Map016) <-> Interior (Valley_Map017).
// Adds one invisible step-in warp on each map, copied from the Map016 exit tile.
// World scenes store + save slot 1 (a load deletes and recreates the saved tiles).
// Game closed. Dry run unless --apply. --scenes <dir> / --slot <file> = test copies.
const fs = require("node:fs"), path = require("node:path");
const { ClassicLevel } = require("classic-level");
const { WORLDS_DIR, DEFAULT_WORLD } = require(path.join(__dirname, "..", "lib", "paths.js"));
const MOD = "fabula-ultima-companion", OUT = "fWcFHcIHLO8WOrlr", IN = "YnGINTK5qxtt0rnO", TEMPLATE = "X6F7und9J8kmvaPW";
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const APPLY = process.argv.includes("--apply");
const world = path.join(WORLDS_DIR, DEFAULT_WORLD);
const scenesDir = arg("--scenes") ?? path.join(world, "data", "scenes");
const slotFile = arg("--slot") ?? path.join(world, "fu-saves", "slot-1.json");
// Landing points are token CENTERS.
const DOORS = [
  // lit doorway at the top of the stairs -> Interior, just inside the gate, south of Asura's trigger (y 670-730)
  { scene: OUT, id: "M16DoorIn2Int01x", name: "Door to Interior", x: 935, y: 222, width: 100, height: 88, dest: { type: "coords", x: 900, y: 960, sceneId: IN } },
  // gate at the south edge -> top of the stairs outside, below the doorway
  { scene: IN, id: "M17DoorOut2Mon01", name: "Door to Monastery", x: 790, y: 1050, width: 220, height: 80, dest: { type: "coords", x: 930, y: 375, sceneId: OUT } },
];
const build = (tpl, d) => {
  const t = structuredClone(tpl);
  Object.assign(t, { _id: d.id, x: d.x, y: d.y, width: d.width, height: d.height });
  t.flags[MOD].teleporter = { enabled: true, confirmMode: true, twoWay: false, sfxUrl: "", destination: d.dest };
  t.flags[MOD].draftTiles = "claude-2026-11-29";
  t.flags[MOD].draftName = d.name;
  return t;
};
(async () => {
  const db = new ClassicLevel(scenesDir, { valueEncoding: "json" });
  await db.open();
  const tpl = await db.get(`!scenes.tiles!${OUT}.${TEMPLATE}`);
  const slot = JSON.parse(fs.readFileSync(slotFile, "utf8"));
  const vis = slot.data.sceneTileVisibility;
  const ops = [];
  for (const d of DOORS) {
    if (d.id.length !== 16) throw new Error(`bad id ${d.id}`);
    const scene = await db.get(`!scenes!${d.scene}`);
    const t = build(tpl, d);
    if (!scene.tiles.includes(d.id)) scene.tiles.push(d.id);
    ops.push({ type: "put", key: `!scenes.tiles!${d.scene}.${d.id}`, value: t }, { type: "put", key: `!scenes!${d.scene}`, value: scene });
    vis[d.scene][d.id] = structuredClone(t);
    console.log(scene.name, d.name, "tiles world", scene.tiles.length, "slot", Object.keys(vis[d.scene]).length);
  }
  if (APPLY) {
    await db.batch(ops, { sync: true });
    fs.writeFileSync(slotFile, JSON.stringify(slot));
    const back = JSON.parse(fs.readFileSync(slotFile, "utf8")).data.sceneTileVisibility;
    for (const d of DOORS) {
      const w = await db.get(`!scenes.tiles!${d.scene}.${d.id}`);
      const sc = await db.get(`!scenes!${d.scene}`);
      console.log("read back", sc.name, sc.tiles.includes(d.id), JSON.stringify(w.flags[MOD].teleporter) === JSON.stringify(back[d.scene][d.id].flags[MOD].teleporter));
    }
  }
  await db.close();
  console.log(APPLY ? "APPLIED" : "dry run");
})().catch((e) => { console.error(e); process.exit(1); });
