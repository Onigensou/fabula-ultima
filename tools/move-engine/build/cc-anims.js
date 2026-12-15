"use strict";
// Core rulebook classes (Elementalist · Entropist · Spiritist · Arcanist · Darkblade): the approved mockup moves
// (class-design/core-classes/anim, artifact a0b90cbf "Core classes · animations") → the game.
//   node tools/move-engine/build/cc-anims.js            build scripts/core-classes/cc-anims.js
//   node tools/move-engine/build/cc-anims.js --assets   also (re)write build/cc-forge-assets.json (what Forge still lacks)
// A MODULE file, not in the items: the skills carry flags.animSolo = { family: "cc", move, turn }; scripts/core-classes/
// cc-anim.js turns the action into the plan (the variant) and game.js plays the take it names. Approved sliders = the move
// defaults. Everything the moves draw is on Forge already (pixelfx exports, RPG Maker MV, sounds); --assets checks it.
// SPEC = the approved class files (a class file joins when its page is approved; CC_KEYS in game.js lists the takes).
const fs = require("fs"), path = require("path"), cp = require("child_process");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const MODULE = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion");
const OUT = path.join(MODULE, "scripts", "core-classes", "cc-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/core-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const CLASSES = ["arcdark", "elementalist", "entropist", "spiritist"];   // the approved class files (game.js CC_KEYS = the approved takes)
const SPEC = ["head", ...CLASSES];

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "core-classes", f + ".js"))) { console.error("moves/core-classes/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));   // its SFX table = the page's sounds (+ each class's assets.json)

// pixelfx: the page's base set + the core-martial takeover's bbFx set + every approved class's own
const PX = ["ice_nova", "fire_pillar", "dark_smoke", "gm_heal", "gm_mp", "spot_amber", "spot_cyan", "spot_green", "spot_pink", "spot_violet", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];
const EXTRA = [];
for (const c of CLASSES) { const j = JSON.parse(rd(path.join(DESIGN, c + ".assets.json"))); for (const p of j.px || []) if (!PX.includes(p)) PX.push(p); for (const e of j.extra || []) EXTRA.push(e); }
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: every weapon clip the takeover's helpers can ask for, plus the page's base set and each class's extras
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "004_hit_ice", "005_hit_thunder", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// the page's own anchors win (page.js EXTRA + the class extras): the mockup played them there
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529] };
for (const [k, rel, ax, ay] of EXTRA) { const mk = path.basename(rel).replace(/\.webm$/, ""); const e = MV[mk];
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
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
for (const c of CLASSES) Object.assign(SRC, JSON.parse(rd(path.join(DESIGN, c + ".assets.json"))).sfx || {});

const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["core-classes", f]), ["core-classes", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint)\("([a-z0-9_]+)"/g)) if (!PX.includes(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) { console.error("sound not on the Forge mirror:", rel); process.exit(1); } }

const r = GB.buildScript({ key: "cc_play", name: "Core classes", files, assets: { clips, sfx, sprites: {} }, cfg: { partyFoot: .97, seed: 1215, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const CC_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "core-classes", "game.js")))[1].replace(/'/g, '"'));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/cc-anims.js — do not edit by hand.", "// The approved core-class mockup moves (tools/move-engine/moves/core-classes) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const CC_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
if (process.argv.includes("--assets")) (async () => {
  const list = [];
  for (const u of upload) { let have = false; try { have = (await fetch(enc(u.forge), { method: "HEAD" })).ok; } catch (e) { have = false; }
    if (!have) list.push({ ...u, bytes: fs.statSync(u.src).size }); }
  const outA = path.join(__dirname, "cc-forge-assets.json");
  fs.writeFileSync(outA, JSON.stringify({ note: "NEW Forge assets for the core-class anims (Forge answered 404 for each). Upload src → https://assets.forge-vtt.com/610d918102e7ac281373ffcb/<forge> at ship time, then copy into the mirror.", count: list.length, bytes: list.reduce((a, u) => a + u.bytes, 0), files: list }, null, 1));
  console.log("assets:", list.length, "new files →", path.relative(process.cwd(), outA));
})();
