"use strict";
// Reaper (custom class): the approved mockup moves (class-design/reaper/anim, artifact a1a16b00 rounds v1-v4, all 14 approved
// 2026-12-14) → the game.
//   node tools/move-engine/build/reaper-anims.js
//     → modules/fabula-ultima-companion/scripts/reaper/reaper-anims.js  (one script; scripts/reaper/reaper-anim.js plays it)
//     → out/reaper-forge-files.json (pixelfx clips, the RO ghost frames and RO sounds the script loads from Forge)
// A MODULE file, not in the items (18 skills, each with a class-sheet copy: one copy instead of 36 in the world payload).
// The items carry flags.animSolo = { family: "reaper", move: <variant> } (attack-takeover.js soloSpec → here); the play's
// variant picks the move (byVariant). Approved sliders = the move defaults; game.js reads the page's stand-in options off the board.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "reaper", "reaper-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/reaper/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const PAGE = require(path.join(DESIGN, "page.js"));

const PX = ["dark_crescent", "dark_burst", "dark_flame", "nox_reap", "dark_rahu_eclipse", "dark_column", "dark_aura_radtower", "dark_vortex", "nox_hands", "dark_eruption", "dark_explosion", "sym_shield_dark", "dark_smoke", "dark_aura_burst", "dark_aura"];
const PX_ON_FORGE = ["bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];   // the takeover helpers name them (core-martial uploaded them)
const clips = {}, FILES = {};
for (const d of PX_ON_FORGE) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) clips["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; }
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { FILES["Animation/pixelfx/" + v.file] = path.join(dir, v.file);
    clips["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; } }
// every weapon clip a category × element can ask for (takeover.js bbMelee reads the swung weapon), as core-martial
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k)).concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1"]);
for (const k of WANT) { const e = MV[k]; clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// RO rips (data.grf): uploaded with the build, never in git
const RO = { "Sound/Ragnarok Online/ro_ef_soulstrike.wav": path.join(DESIGN, "ro", "ef_soulstrike.wav"), "Sound/Ragnarok Online/ro_ef_hit2.wav": path.join(DESIGN, "ro", "ef_hit2.wav"),
  "Sound/Ragnarok Online/ro_enemy_hit_normal1.wav": path.join(DESIGN, "ro", "enemy_hit_normal1.wav") };
for (const n of [1, 2, 3]) RO["Animation/Ragnarok Online/ro_ghost" + n + ".png"] = path.join(DESIGN, "ro", "ghost" + n + ".png");
Object.assign(FILES, RO);
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX, SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg",
  dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing,
  ro_soulstrike: "Sound/Ragnarok Online/ro_ef_soulstrike.wav", ro_hit: "Sound/Ragnarok Online/ro_ef_hit2.wav", ro_enemyhit: "Sound/Ragnarok Online/ro_enemy_hit_normal1.wav" };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["reaper", "moves"], ["reaper", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint)\("([a-z_]+)"/g)) if (!PX.includes(m[1]) && !PX_ON_FORGE.includes(m[1])) missing.push("px " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
const sprites = { ro_ghost1: enc("Animation/Ragnarok Online/ro_ghost1.png"), ro_ghost2: enc("Animation/Ragnarok Online/ro_ghost2.png"), ro_ghost3: enc("Animation/Ragnarok Online/ro_ghost3.png") };
const byVariant = { gallow: "rg_gallow", cleaver: "rg_cleaver", scythe: "rg_scythe", harvest: "rg_harvest", strike: "rg_strike", rip: "rg_rip", shadow: "rg_shadow", corpse: "rg_corpse",
  convert: "rg_convert", requiem: "rg_requiem", keeper: "rg_keeper", keeper_start: "rg_keeper_start", soulgain: "rg_soulgain", crossreap: "rg_crossreap", beyond: "rg_beyond" };
for (const k of Object.values(byVariant)) if (!new RegExp('(def|rgDef)\\("' + k + '"').test(text)) { console.error("no move", k); process.exit(1); }
const r = GB.buildScript({ key: "rg_convert", name: "Reaper", files, assets: { clips, sfx, sprites }, cfg: { partyFoot: .97, seed: 1214, totalTimeoutMs: 30000, casterPoses: { ko: "sprite_ko" } }, playOpts: { byVariant }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/reaper-anims.js — do not edit by hand.", "// The approved Reaper mockup moves (tools/move-engine/moves/reaper) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const VARIANTS = " + JSON.stringify(Object.keys(byVariant)) + ";",
  "export const REAPER_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "out", "reaper-forge-files.json"), JSON.stringify(FILES, null, 1));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", Object.keys(FILES).length, "Forge files;", Object.keys(sfx).length, "sounds:", Object.keys(sfx).join(", "), r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
module.exports = { FILES, sfx };
