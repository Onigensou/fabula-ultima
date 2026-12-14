"use strict";
// Commander · Dancer · Chanter (High Fantasy Atlas): the approved mockup moves (class-design/hfa-classes/anim, artifact
// 0518cf33 anims.html v1-v4, all 25 approved 2026-12-14) → the game.
//   node tools/move-engine/build/hfa-anims.js
//     → modules/fabula-ultima-companion/scripts/hfa/hfa-anims.js  (one script; scripts/hfa/hfa-anim.js plays it)
// A MODULE file, not in the items: the skills carry flags.animSolo = { family: "hfa", move, turn }; hfa-anim.js turns the
// action into the plan (the variant) and game.js plays the take it names. Approved sliders = the move defaults.
// Every clip is already on Forge (pixelfx spots / heal / mp / ice / fire / smoke, RPG Maker MV, Guilty Gear): nothing to upload.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "hfa", "hfa-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/hfa-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");

// the mockup's moves.js IS the spec: the copy here must match it byte for byte
if (rd(path.join(DESIGN, "moves.js")) !== rd(path.join(ROOT, "moves", "hfa", "moves.js"))) { console.error("moves/hfa/moves.js differs from the approved mockup's moves.js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));

const PX = ["ice_nova", "fire_pillar", "dark_smoke", "gm_heal", "gm_mp", "spot_amber", "spot_cyan", "spot_green", "spot_pink", "spot_violet", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];
const clips = {};
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) clips["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; }
// RPG Maker MV: every weapon clip the takeover's helpers can ask for, plus the ones the moves name
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// the page's anchors for the MV clips it names (page.js EXTRA): the game plays them where the page did
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529] };
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
// Guilty Gear twinkle (the dances' sparkles), probed from the Forge mirror
const FFPROBE = "C:/Users/Oni/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffprobe.exe";
const probe = (f) => { const j = JSON.parse(cp.execFileSync(FFPROBE, ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", f]).toString()), v = j.streams.find((x) => x.codec_type === "video"); return { w: v.width, h: v.height, dur: Math.round(+j.format.duration * 1000) }; };
{ const rel = "Animation/Guilty Gear Strive/webm/twinkle_anim02.webm", p = probe(MIRROR + rel); clips.gg_twinkle = { url: enc(rel), w: p.w, h: p.h, dur: p.dur, ax: .5, ay: .5, k: .55, impact: 0, add: false }; }
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["gg_burst_anim02", "gg_spark_anim01", "001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["hfa", "moves"], ["hfa", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint)\("([a-z_]+)"/g)) if (!PX.includes(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
// the tone table names its hit clips by string (CH_HIT): each must be a clip too
for (const m of text.matchAll(/\["(\d{3}_[a-z_0-9]+)", "[A-Za-z0-9]+"/g)) if (!clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
// Charging Cavalry's sword: the game's Item Icon/sword.png (50 px), inlined: the move draws it on the effects canvas, and a
// data URI never taints it
const sprites = { cm_sword: "data:image/png;base64," + fs.readFileSync(MIRROR + "Item Icon/sword.png").toString("base64") };
const r = GB.buildScript({ key: "hf_play", name: "Commander · Dancer · Chanter", files, assets: { clips, sfx, sprites }, cfg: { partyFoot: .97, seed: 1214, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = [...rd(path.join(ROOT, "moves", "hfa", "game.js")).matchAll(/^  ([a-z_]+): \(\) =>/gm)].map((m) => m[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/hfa-anims.js — do not edit by hand.", "// The approved Commander / Dancer / Chanter mockup moves (tools/move-engine/moves/hfa) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const HFA_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes + 9 dances;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
module.exports = { sfx };
