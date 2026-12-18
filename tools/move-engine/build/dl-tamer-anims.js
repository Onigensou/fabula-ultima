"use strict";
// Tamer (Dark Fantasy Atlas): the approved mockup moves (class-design/dark-low-classes/anim, plan page WPgviRWzzYxhiWC2wKH3uh
// anims-tamer, approved 2026-12-16: "all approved, go ahead and build") → the game.
//   node tools/move-engine/build/dl-tamer-anims.js            build scripts/tamer/tamer-anims.js
//   node tools/move-engine/build/dl-tamer-anims.js --assets   also (re)write build/dl-tamer-forge-assets.json (what Forge still lacks)
// A MODULE file, not in the items: the skills carry flags.animSolo = { family: "tamer", move, turn }; scripts/tamer/tamer-anim.js
// turns the action into the plan (the variant) and moves/dl/tamer-game.js plays the take it names. Approved sliders = the move defaults.
// Two carriers: TM_SCRIPT keeps the live board (strike, recruit, intercept, rapid fusion, unleash); TM_CAM_SCRIPT = the same files
// with cfg.camera (the game battle camera drives FCAM) for Negotiate and the All-Out Attack. tm_fuse is a class-page DOM move:
// scripts/tamer/tamer-fuse.js ports it by hand.
// moves/dl/head.js is the SHARED Dark/Low family head (byte copy of the mockup's head.js); the other DL classes add their own
// <class>.js + <class>-game.js next to it.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const MODULE = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion");
const OUT = path.join(MODULE, "scripts", "tamer", "tamer-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/dark-low-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const SPEC = ["head", "tamer", "tamer-talk"];   // tamer-talk.js: Negotiate r3 (approved 2026-12-18, page BmS4o3a7WnrKnVb3Zh2PJU)

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "dl", f + ".js"))) { console.error("moves/dl/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));   // its SFX table = the page's sounds (+ the class's assets.json)
const HX = JSON.parse(rd(path.join(DESIGN, "tamer.assets.json")));
const HT = JSON.parse(rd(path.join(DESIGN, "tamertalk.assets.json")));   // the r3 page's own sounds (dice, stamps, rows)

// pixelfx: the page's base set + the core-martial takeover's bbFx set + the Tamer's own
const PX = ["ice_nova", "fire_pillar", "dark_smoke", "gm_heal", "gm_mp", "spot_amber", "spot_cyan", "spot_green", "spot_pink", "spot_violet", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];
for (const p of HX.px || []) if (!PX.includes(p)) PX.push(p);
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: every weapon clip the takeover's helpers can ask for, plus the page's base set and the class's extras
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "004_hit_ice", "005_hit_thunder", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// the page's own anchors win (page.js EXTRA + the class extras): the mockup played them there
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529] };
for (const [k, rel, ax, ay] of HX.extra || []) { const mk = path.basename(rel).replace(/\.webm$/, ""); const e = MV[mk];
  if (e) clips[k] = { url: GB.clipUrl(mk), w: e.width, h: e.height, dur: e.durationMs, ax, ay, k: .55, impact: e.impactMs, add: false }; else { console.error("extra clip not in the MV manifest", k, rel); process.exit(1); } }
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
const FFPROBE = "C:/Users/Oni/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffprobe.exe";
const probe = (f) => { const j = JSON.parse(cp.execFileSync(FFPROBE, ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", f]).toString()), v = j.streams.find((x) => x.codec_type === "video"); return { w: v.width, h: v.height, dur: Math.round(+j.format.duration * 1000) }; };
{ const rel = "Animation/Guilty Gear Strive/webm/twinkle_anim02.webm", p = probe(MIRROR + rel); clips.gg_twinkle = { url: enc(rel), w: p.w, h: p.h, dur: p.dur, ax: .5, ay: .5, k: .55, impact: 0, add: false }; }
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["gg_burst_anim02", "gg_spark_anim01", "001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
// sounds: the page's table (+ the class assets + the takeover's weapon sounds)
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, ...(HX.sfx || {}), ...(HT.sfx || {}), wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };

// tamer.js names its Tamer `TM`, the game runtime's timeline is `TM` too: the class file + its game file run in one block of
// their own (the block's `TM` shadows the runtime's inside it; def() still registers on the shared SK). The text is unchanged.
const files0 = [["core-martial", "head"], ["core-martial", "takeover"], ["dl", "head"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const files = [...files0, { name: "moves/dl/tamer.js + tamer-talk.js + tamer-game.js (block)", text: "{\n" + rd(path.join(ROOT, "moves", "dl", "tamer.js")) + "\n" + rd(path.join(ROOT, "moves", "dl", "tamer-talk.js")) + "\n" + rd(path.join(ROOT, "moves", "dl", "tamer-game.js")) + "\n}" }];
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
// pixelfx the moves name (bbFx / hxPx / hxGeyser keys …): each must be exported
for (const m of text.matchAll(/\b(?:bbFx|pxTint|hxPx)\("([a-z0-9_]+)"/g)) if (!PX.includes(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) { console.error("sound not on the Forge mirror:", rel); process.exit(1); } }

const BASE = { partyFoot: .97, seed: 1216, totalTimeoutMs: 30000 };
const out = {};
// TM_TALK: Negotiate r3 waits on the Tamer (the question, the card, a critical, the price) inside one move: no 30 s cap
for (const [id, cfg] of [["TM", BASE], ["TM_CAM", { ...BASE, camera: true }], ["TM_TALK", { ...BASE, camera: true, totalTimeoutMs: 1800000 }]]) {
  const r = GB.buildScript({ key: "tm_play", name: id === "TM" ? "Tamer" : id === "TM_CAM" ? "Tamer (camera)" : "Tamer (talk)", files, assets: { clips, sfx, sprites: {} }, cfg, timeout: 30000 });
  if (!r.ok) { console.error(id, r.errors); process.exit(1); }
  out[id] = r;
}
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const TM_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "dl", "tamer-game.js")))[1].replace(/\s+/g, " "));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/dl-tamer-anims.js — do not edit by hand.", "// The approved Tamer mockup moves (tools/move-engine/moves/dl head.js + tamer.js + tamer-game.js) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const TM_SCRIPT = " + JSON.stringify(out.TM.script) + ";", "export const TM_CAM_SCRIPT = " + JSON.stringify(out.TM_CAM.script) + ";", "export const TM_TALK_SCRIPT = " + JSON.stringify(out.TM_TALK.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds", [...out.TM.warnings, ...out.TM_CAM.warnings].length ? "· warnings: " + [...out.TM.warnings, ...out.TM_CAM.warnings].join("; ") : "");
// the mirror lags Forge (later uploads are not mirrored): what the mirror lacks is asked of Forge itself (HEAD), so the list
// holds only files Forge really does not have
if (process.argv.includes("--assets")) (async () => {
  const list = [];
  for (const u of upload) { let have = false; try { have = (await fetch(enc(u.forge), { method: "HEAD" })).ok; } catch (e) { have = false; }
    if (!have) list.push({ ...u, bytes: fs.statSync(u.src).size }); }
  const outA = path.join(__dirname, "dl-tamer-forge-assets.json");
  fs.writeFileSync(outA, JSON.stringify({ note: "NEW Forge assets for the Tamer anims (Forge answered 404 for each). Upload src → https://assets.forge-vtt.com/610d918102e7ac281373ffcb/<forge>.", count: list.length, bytes: list.reduce((a, u) => a + u.bytes, 0), files: list }, null, 1));
  console.log("assets:", list.length, "new files,", (list.reduce((a, u) => a + u.bytes, 0) / 1048576).toFixed(2), "MB →", path.relative(process.cwd(), outA));
})();
module.exports = { sfx };
