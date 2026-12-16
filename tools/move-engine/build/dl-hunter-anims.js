"use strict";
// Hunter (Low Fantasy Atlas): the approved mockup moves (class-design/dark-low-classes/anim/hunter.js, plan page
// WPgviRWzzYxhiWC2wKH3uh, approved r1-r5, 2026-12-16) → the game.
//   node tools/move-engine/build/dl-hunter-anims.js
//     → modules/fabula-ultima-companion/scripts/hunter/hunter-anims.js  (one script; scripts/hunter/hunter-anim.js plays it)
// A MODULE file, not in the items: the Hunter skills carry flags.animSolo = { family: "hun", move, turn: "none" }; their
// hunter_anim rows (and the Track rider cosmetic) hand hunter-anim.js a plan, it turns that into the variant and
// hunter-game.js plays the take. Approved sliders = the move defaults. Built on the Slayer build (dl-slayer-anims.js).
// The family head is the Dark/Low mockup's own head.js (moves/dl/head.js), byte for byte.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const XF = require("./dl-hunter-xform.js");   // the game-only closure-flag transform of hunter.js (see that file)
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "hunter", "hunter-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/dark-low-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
const SPEC = ["head", "hunter"];
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "dl", f + ".js"))) { console.error("moves/dl/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));   // its SFX table (+ hunter.assets.json) = the page's sounds
const ASSETS = JSON.parse(rd(path.join(DESIGN, "hunter.assets.json")));

// pixelfx: the page's list + hunter.assets.json + the core-martial takeover's bbFx set
const PX = ["bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield", "dark_smoke"];
for (const p of ASSETS.px || []) if (!PX.includes(p)) PX.push(p);
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: the takeover's weapon clips + the element hits, heal / cure, the page's EXTRA anchors, Siren's sonic wave
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1", "059_poison", "034_sonic_wave"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529], "059_poison": [.5, .5], "034_sonic_wave": [.4812, .6861] };
for (const e of ASSETS.extra || []) ANCH[e[0]] = [e[2], e[3]];
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical", "051_powerup_1", "054_powerdown_1"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
// the clips must exist on the Forge mirror (long-shipped RPG Maker / pixelfx files)
for (const [k, c] of Object.entries(clips)) { const rel = decodeURIComponent(String(c.url).slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel) && !upload.some((u) => u.forge === rel)) upload.push({ src: "(clip " + k + ")", forge: rel }); }
// the Ragnarok Online placed-trap sprite (hn_set): a new upload (Animation/Ragnarok Online/ro_trap_<k>.png), read by URL in hunter.js
for (const k of ["basic", "teal", "buff", "magenta", "darkblue"]) { const rel = "Animation/Ragnarok Online/ro_trap_" + k + ".png";
  if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(DESIGN, "img", "hunter", "trap_" + k + ".png"), forge: rel }); }

const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, ...(ASSETS.sfx || {}), Bell3: SB + "Bell3.ogg", wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", DashA: "Sound/DashA.wav", Poison: SB + "Poison.ogg", shing: SONIC.sfxSrc.shing };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["dl", f]), ["dl", "hunter-game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: (fam === "dl" && f === "hunter" ? XF.hunterGameText : (s) => s)(rd(path.join(ROOT, "moves", fam, f + ".js"))) }));
const text = files.map((f) => f.text).join("\n");
// every sound a move names: sfx("X") calls + any string literal that is a sound key
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint|hnPx)\("([a-z_]+)"/g)) if (!PX.includes(m[1]) && !/_$/.test(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
for (const m of text.matchAll(/: "(\d{3}_[a-z_0-9]+)"/g)) if (!clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
const sndMissing = [];
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) sndMissing.push({ key: k, forge: rel }); }
if (sndMissing.length) { console.error("sounds not on the Forge mirror:", sndMissing); process.exit(1); }

const r = GB.buildScript({ key: "hn_play", name: "Hunter", files, assets: { clips, sfx, sprites: {} }, cfg: { partyFoot: .97, seed: 1216, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const HN_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "dl", "hunter-game.js")).replace("...HN_TRAPS", JSON.stringify(JSON.parse(/const HN_TRAPS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "dl", "hunter-game.js")))[1])).slice(1, -1)))[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/dl-hunter-anims.js — do not edit by hand.", "// The approved Hunter mockup moves (tools/move-engine/moves/dl) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const HN_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds",
  upload.length ? "· NOT ON THE FORGE MIRROR: " + JSON.stringify(upload) : "· every asset is on the Forge mirror", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
module.exports = { sfx, upload };
