"use strict";
// Rituals in battle (Begin / Channel / Complete Ritual): the approved mockup moves (class-design/battle-rituals-anim,
// artifact 5f8787c2 round r1, all 3 approved 2026-12-14) → the game.
//   node tools/move-engine/build/ritual-anims.js
//     → modules/fabula-ultima-companion/scripts/ritual-system/ritual-anims.js  (one script; ritual-anim.js plays it)
//     → out/ritual-forge-files.json (the pixelfx clips the script loads from Forge that the Forge mirror does not hold yet)
// A MODULE file, not in the items: the Objectives carry flags.animSolo = { family: "ritual", move, turn }; ritual-anim.js
// turns the action (its picks, its roll, the ritual's clock) into the plan and game.js plays the take it names.
// Approved sliders = the move defaults.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "ritual-system", "ritual-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/battle-rituals-anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");

// the mockup's moves.js IS the spec: the copy here must match it byte for byte
if (rd(path.join(DESIGN, "moves.js")) !== rd(path.join(ROOT, "moves", "ritual", "moves.js"))) { console.error("moves/ritual/moves.js differs from the approved mockup's moves.js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));

const PX = ["aeg_circle", "aeg_runes", "aeg_pillar", "dark_implosion", "dark_burst"];
const PX_ON_FORGE = ["bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];   // the takeover helpers name them (core-martial uploaded them)
const clips = {}, FILES = {};
const pxClip = (d, up) => { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { if (up && !fs.existsSync(MIRROR + "Animation/pixelfx/" + v.file)) FILES["Animation/pixelfx/" + v.file] = path.join(dir, v.file);
    clips["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; } };
for (const d of PX_ON_FORGE) pxClip(d, false);
for (const d of PX) pxClip(d, true);
// RPG Maker MV clips: every weapon clip the takeover's bbRanged can ask for
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k)).concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1"]);
for (const k of WANT) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// the Sonic Katar Guilty Gear clips (Forge: Animation/Guilty Gear Strive/webm)
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["gg_burst_anim02", "gg_spark_anim01"]) { const c = SONIC.clips[k]; clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["ritual", "moves"], ["ritual", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint|pxfx|rtPx\(C,)\s*\(?"([a-z_]+)"/g)) if (!PX.includes(m[1]) && !PX_ON_FORGE.includes(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!m[1].endsWith("_") && !clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
const sprites = {};
const r = GB.buildScript({ key: "rt_play", name: "Rituals in battle", files, assets: { clips, sfx, sprites }, cfg: { partyFoot: .97, seed: 1215, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = [...rd(path.join(ROOT, "moves", "ritual", "game.js")).matchAll(/^  ([a-z_]+): \(\) =>/gm)].map((m) => m[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/ritual-anims.js — do not edit by hand.", "// The approved Rituals-in-battle mockup moves (tools/move-engine/moves/ritual) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const RITUAL_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "out", "ritual-forge-files.json"), JSON.stringify(FILES, null, 1));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(FILES).length, "Forge files;", Object.keys(sfx).length, "sounds", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
module.exports = { FILES, sfx };
