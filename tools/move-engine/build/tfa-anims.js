"use strict";
// Esper · Mutant · Pilot (Techno Fantasy Atlas): the approved mockup moves (class-design/tfa-classes/anim, artifact 7fc82b03
// anims-esper / anims-mutant / anims-pilot r1-r6, all 24 approved 2026-12-15) → the game.
//   node tools/move-engine/build/tfa-anims.js            build scripts/tfa/tfa-anims.js
//   node tools/move-engine/build/tfa-anims.js --assets   also (re)write build/tfa-forge-assets.json (what Forge still lacks)
//     → modules/fabula-ultima-companion/scripts/tfa/tfa-anims.js  (one script; scripts/tfa/tfa-anim.js plays it)
// A MODULE file, not in the items: the skills carry flags.animSolo = { family: "tfa", move }; tfa-anim.js turns the action
// into the plan (the variant) and game.js plays the take it names. Approved sliders = the move defaults.
// NEW on Forge (listed in tfa-forge-assets.json, uploaded at ship time): the pixelfx es_* / mu_* / pi_* exports and the
// PixelLab module icons (Animation/TFA/pilot/mod_*; the four frame images ship in the module, assets/pilot/). Everything else (RPG Maker MV, Guilty Gear, Sonic, sounds) is on Forge already.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const MODULE = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion");
const OUT = path.join(MODULE, "scripts", "tfa", "tfa-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/tfa-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const SPEC = ["head", "esper", "mutant", "pilot"];

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "tfa", f + ".js"))) { console.error("moves/tfa/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));   // its SFX table = the page's sounds (all three classes)

// pixelfx: the page's base set + every class's own (anim/<class>.assets.json)
const PX = ["ice_nova", "fire_pillar", "dark_smoke", "gm_heal", "gm_mp", "spot_amber", "spot_cyan", "spot_green", "spot_pink", "spot_violet", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];   // + the core-martial takeover's bbFx set
for (const c of ["esper", "mutant", "pilot"]) for (const p of JSON.parse(rd(path.join(DESIGN, c + ".assets.json"))).px || []) if (!PX.includes(p)) PX.push(p);
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: every weapon clip the takeover's helpers can ask for, plus the ones the page names (page.js EXTRA)
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529] };
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
const FFPROBE = "C:/Users/Oni/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffprobe.exe";
const probe = (f) => { const j = JSON.parse(cp.execFileSync(FFPROBE, ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", f]).toString()), v = j.streams.find((x) => x.codec_type === "video"); return { w: v.width, h: v.height, dur: Math.round(+j.format.duration * 1000) }; };
{ const rel = "Animation/Guilty Gear Strive/webm/twinkle_anim02.webm", p = probe(MIRROR + rel); clips.gg_twinkle = { url: enc(rel), w: p.w, h: p.h, dur: p.dur, ax: .5, ay: .5, k: .55, impact: 0, add: false }; }
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["gg_burst_anim02", "gg_spark_anim01", "001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
// sounds: the page's table (+ the takeover's weapon sounds)
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
// the vehicle art + the module icons the swap shows (anim/img/pilot → Forge Animation/TFA/pilot/<file>), as the page names them
const ART = path.join(DESIGN, "img", "pilot"), sprites = {};
// the four frame images ship with the module (feat/tfa-pilot assets/pilot/*.png, the same bytes): one copy, no Forge upload
const BUNDLED = new Set(["steed.png", "exo_back.png", "exo_front.png", "mecha.png"]);
for (const f of fs.readdirSync(ART)) if (/\.(png|webp)$/.test(f)) { const rel = "Animation/TFA/pilot/" + f;
  if (BUNDLED.has(f)) { sprites["pilot_" + f.replace(/\.[^.]+$/, "")] = "modules/fabula-ultima-companion/assets/pilot/" + f; continue; }
  sprites["pilot_" + f.replace(/\.[^.]+$/, "")] = enc(rel); if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(ART, f), forge: rel }); }

const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["tfa", f]), ["tfa", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
// pixelfx the moves name (piFx / muFx / esFx / bbFx / pxTint …): each must be exported
for (const m of text.matchAll(/\b(?:bbFx|pxTint|piFx|muFx|esFx)\("([a-z0-9_]+)"/g)) if (!PX.includes(m[1]) && !/_$/.test(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
for (const m of text.matchAll(/\bM\.sprites\.([a-zA-Z0-9_]+)/g)) if (!sprites[m[1]]) missing.push("sprite " + m[1]);
for (const m of text.matchAll(/\bs\.(pilot_[a-z_]+)/g)) if (!sprites[m[1]]) missing.push("sprite " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) { console.error("sound not on the Forge mirror:", rel); process.exit(1); } }

const r = GB.buildScript({ key: "tf_play", name: "Esper · Mutant · Pilot", files, assets: { clips, sfx, sprites }, cfg: { partyFoot: .97, seed: 1215, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const TF_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "tfa", "game.js")))[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/tfa-anims.js — do not edit by hand.", "// The approved Esper / Mutant / Pilot mockup moves (tools/move-engine/moves/tfa) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  // the class art the persistent battler layers (scripts/tfa/tfa-layers.js) draw: the vehicle frames, by the page's sprite keys
  "export const ART = " + JSON.stringify(Object.fromEntries(Object.entries(sprites).filter(([k]) => /^pilot_(steed|exo_back|exo_front|mecha)$/.test(k)))) + ";",
  // the pixelfx clips the Mutant's lasting looks loop (scripts/tfa/tfa-layers.js), by clip key
  "export const LOOKS = " + JSON.stringify(Object.fromEntries(Object.entries(clips).filter(([k]) => /^px_(mu_|bolt_static_orbit1)/.test(k)))) + ";",
  "export const TFA_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds;", Object.keys(sprites).length, "sprites", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
// the mirror lags Forge (later uploads are not mirrored): what the mirror lacks is asked of Forge itself (HEAD), so the list
// holds only files Forge really does not have
if (process.argv.includes("--assets")) (async () => {
  const list = [];
  for (const u of upload) { let have = false; try { have = (await fetch(enc(u.forge), { method: "HEAD" })).ok; } catch (e) { have = false; }
    if (!have) list.push({ ...u, bytes: fs.statSync(u.src).size }); }
  const outA = path.join(__dirname, "tfa-forge-assets.json");
  fs.writeFileSync(outA, JSON.stringify({ note: "NEW Forge assets for the TFA anims (Forge answered 404 for each, 2026-12-15). Upload src → https://assets.forge-vtt.com/610d918102e7ac281373ffcb/<forge> at ship time, then copy into Data/forge-mirror/610d918102e7ac281373ffcb/<forge>.", count: list.length, bytes: list.reduce((a, u) => a + u.bytes, 0), files: list }, null, 1));
  console.log("assets:", list.length, "new files,", (list.reduce((a, u) => a + u.bytes, 0) / 1048576).toFixed(2), "MB →", path.relative(process.cwd(), outA));
})();
module.exports = { sfx };
