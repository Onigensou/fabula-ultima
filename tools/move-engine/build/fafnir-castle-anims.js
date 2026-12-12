"use strict";
// Fafnir Castle roster: the approved mockup moves (artifact QZK5sQBJr56PspaDjhH4Cg, round r2, all 17 approved 2026-12-12)
// → the game's animation scripts.
//   node tools/move-engine/build/fafnir-castle-anims.js
//     → modules/fabula-ultima-companion/data-migrations/_fafnir-castle-anims.js (used by 2026-12-12-fafnir-castle-anims)
// Same files the mockup page runs (moves/fafnir-castle/head.js + moves.js). Approved slider values = the move defaults
// (no slider was moved in the reviews), so no tune block is needed here.
// cfg.who = the move's monster (whose points on the art the move reads; the page knows it from the chosen move).
// Reassemble: cfg.reassemble = the piece size (its "tile" default), the two arts it cuts into pieces ship with the module
// (assets/fafnir-castle/, same origin, so they can be read pixel by pixel) and cfg.poses.colossus lets the pile token show
// the Colossus art until transform_into swaps the token (moves.js, the game branch of its last beat).
const fs = require("fs");
const path = require("path");
const GB = require("./game-build.js");
const PAGE = require("../moves/fafnir-castle/page.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "data-migrations", "_fafnir-castle-anims.js");
const PXOUT = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation/pixelfx/foundry/out";
const MV = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation/RPG Maker MV";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const FORGE = GB.FORGE;
const enc = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");

// ── assets. Clips: the RPG Maker MV set (Forge, by key) + the pixelfx clips (Animation/pixelfx/ on Forge; dg_breath,
// bb_slash, bb_crit, nox_claw uploaded 2026-12-12 for this port).
const MVCLIPS = ["001_hit_physical", "003_hit_fire", "005_hit_thunder", "006_slash_physical", "016_claw_physical", "037_shout", "054_powerdown_1", "055_powerdown_2", "064_paralyze", "091_wind_one_1"];
const PX = ["dg_breath", "dg_slam", "dg_dirt", "dg_celdust", "bb_blunt", "bb_slash", "bb_crit", "bb_spin", "bolt_static_ball", "bolt_static_burst", "fire_pillar", "nox_claw"];
function clips() {
  const out = {};
  const man = JSON.parse(rd(path.join(MV, "manifest.json"))).effects;
  for (const k of MVCLIPS) { const e = man[k]; out[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
  for (const d of PX) {
    const cj = JSON.parse(rd(path.join(PXOUT, "pxfx_" + d, "clip.json")));
    for (const [L, v] of Object.entries(cj.layers)) out["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs,
      ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };   // a pixelfx light layer is made on black for ADD
  }
  return out;
}
const ART = "modules/fabula-ultima-companion/assets/fafnir-castle/";
const SFX = Object.fromEntries(Object.entries(PAGE.SFX).map(([k, rel]) => [k, enc(rel)]));
const ASSETS = { clips: clips(), sfx: SFX, sprites: { ra_pile: ART + "ScrapPile_Pieces.png", ra_col: ART + "Colossus_Pieces.png" } };

// ── one script per skill. gateOnNum: the numbers land where the mockup shows them.
const BASE = { partyFoot: 0.97, seed: 1212, totalTimeoutMs: 30000 };
const FILES = ["moves/fafnir-castle/head.js", "moves/fafnir-castle/moves.js"];
const RA_TILE = 22;   // Reassemble's "Piece size" default (moves.js)
const SCRIPTS = {
  SIEGE:      { key: "siege",      who: "colossus", name: "Iron Colossus · Siege Fist" },
  STOMP:      { key: "stomp",      who: "colossus", name: "Iron Colossus · Seismic Stomp" },
  QUAKE:      { key: "quake",      who: "colossus", name: "Iron Colossus · Grinding Quake" },
  REASSEMBLE: { key: "reassemble", who: "scrap",    name: "Iron Scrap Pile · Reassemble", cfg: { reassemble: RA_TILE, poses: { colossus: ART + "Colossus_Pieces.png" } } },
  DORMANT:    { key: "dormant",    who: "scrap",    name: "Iron Scrap Pile · Lie Dormant" },
  SKULL:      { key: "skull",      who: "orc",      name: "Dire Orc · Skull Splitter" },
  CLEAVER:    { key: "cleaver",    who: "orc",      name: "Dire Orc · Cleaver" },
  HOWL:       { key: "howl",       who: "orc",      name: "Dire Orc · War Howl" },
  SABER:      { key: "saber",      who: "guard",    name: "Dragon Guard · Saber" },
  SWEEP:      { key: "sweep",      who: "guard",    name: "Dragon Guard · Halberd Sweep" },
  FBREATH:    { key: "fbreath",    who: "guard",    name: "Dragon Guard · Flame Breath" },
  FCLAW:      { key: "fclaw",      who: "flame",    name: "Flame Drake · Dragon Claw" },
  IMMOLATE:   { key: "immolate",   who: "flame",    name: "Flame Drake · Immolate" },
  VCLAW:      { key: "vclaw",      who: "volt",     name: "Lightning Drake · Dragon Claw" },
  ARCVOLT:    { key: "arcvolt",    who: "volt",     name: "Lightning Drake · Arc Volt" },
  STARE:      { key: "stare",      who: "roo",      name: "Roo · Empty Stare" },
  ROAR:       { key: "roar",       who: "fafnir",   name: "Fafnir · Spellbreaker Roar" },
  HROAR:      { key: "roar",       who: "hilde",    name: "Hilde-Fafnir · Spellbreaker Roar" },   // user 12-12: Hilde-Fafnir roars too (her own art points)
};

const out = {};
const fl = FILES.map((p) => ({ name: p, text: rd(path.join(ROOT, p)) }));
for (const [id, s] of Object.entries(SCRIPTS)) {
  const r = GB.buildScript({ key: s.key, name: s.name, files: fl, assets: ASSETS, cfg: { ...BASE, gateOnNum: true, who: s.who, ...(s.cfg || {}) }, playOpts: null, timeout: 30000 });
  if (!r.ok) { console.error(id, r.errors); process.exit(1); }
  console.log(id.padEnd(11), s.key.padEnd(11), (r.chars / 1024).toFixed(0) + " KB", r.warnings.length ? "· warnings: " + r.warnings.length : "");
  out[id] = r;
}
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const body = [
  "// GENERATED by tools/move-engine/build/fafnir-castle-anims.js — do not edit by hand.",
  "// The approved Fafnir Castle roster mockup moves (artifact QZK5sQBJr56PspaDjhH4Cg, r2) run unchanged on the game runtime.",
  "// Source: tools/move-engine/moves/fafnir-castle/{head,moves}.js (the same files the mockup page runs).",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";",
  ...Object.entries(out).map(([id, r]) => "export const " + id + "_SCRIPT = " + JSON.stringify(r.encoded) + ";"),
  "",
].join("\n");
fs.writeFileSync(OUT, body);
console.log("wrote", OUT, (body.length / 1024).toFixed(0) + " KB");
module.exports = { SCRIPTS, ASSETS, BASE };
