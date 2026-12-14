"use strict";
// Floralist · Invoker · Merchant (Natural Fantasy Atlas): the approved mockup moves (class-design/nfa-classes/anim, all 25
// approved 2026-12-15) → the game.
//   node tools/move-engine/build/nfa-anims.js
//     → modules/fabula-ultima-companion/scripts/nfa/nfa-anims.js  (one script; scripts/nfa/nfa-anim.js plays it)
// A MODULE file, not in the items: scripts/nfa/nfa-anim.js turns a call (the API, or Invocation's animSolo) into the
// variant ({ k: take, ...switches }) and game.js plays the take it names. Approved sliders = the move defaults.
// Clips: pixelfx (Animation/pixelfx/, pxfx_mu_hit_poison uploaded 2026-12-15 for this port), RPG Maker MV, Guilty Gear twinkle.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "nfa", "nfa-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/nfa-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");

// the mockup's files ARE the spec: the copies here must match them byte for byte
const SPEC = ["head", "floralist", "invoker", "merchant"];
for (const f of SPEC) if (fs.existsSync(path.join(DESIGN, f + ".js")) && rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "nfa", f + ".js"))) { console.error("moves/nfa/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = fs.existsSync(path.join(DESIGN, "page.js")) ? require(path.join(DESIGN, "page.js")) : { SFX: {} };

// pixelfx: the page's list + each class's assets.json
const PX = ["ice_nova", "fire_pillar", "dark_smoke", "gm_heal", "gm_mp", "spot_amber", "spot_cyan", "spot_green", "spot_pink", "spot_violet", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];
const EXTRA = [["059_poison", .5, .7]];
for (const c of ["floralist", "invoker", "merchant"]) { const f = path.join(DESIGN, c + ".assets.json"); if (!fs.existsSync(f)) continue; const j = JSON.parse(rd(f));
  for (const p of j.px || []) if (!PX.includes(p)) PX.push(p); }
const clips = {};
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) clips["px_" + d + "_" + L] = { url: enc("Animation/pixelfx/" + v.file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; }
// RPG Maker MV: every weapon clip the takeover's helpers can ask for, plus the ones the moves name
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2", "101_darkness_one_1", "097_light_one_2", "086_earth_one_1", "091_wind_one_1", "059_poison"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
// the page's anchors for the MV clips it names (page.js EXTRA + assets.json extra): the game plays them where the page did
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207], "101_darkness_one_1": [.5, .5],
  "097_light_one_2": [.5, .5], "086_earth_one_1": [.5, .5], "091_wind_one_1": [.5, .8529] };
for (const [k, ax, ay] of EXTRA) ANCH[k] = [ax, ay];
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
// Guilty Gear twinkle (twinkles()), probed from the Forge mirror
const FFPROBE = "C:/Users/Oni/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffprobe.exe";
const probe = (f) => { const j = JSON.parse(cp.execFileSync(FFPROBE, ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", f]).toString()), v = j.streams.find((x) => x.codec_type === "video"); return { w: v.width, h: v.height, dur: Math.round(+j.format.duration * 1000) }; };
{ const rel = "Animation/Guilty Gear Strive/webm/twinkle_anim02.webm", p = probe(MIRROR + rel); clips.gg_twinkle = { url: enc(rel), w: p.w, h: p.h, dur: p.dur, ax: .5, ay: .5, k: .55, impact: 0, add: false }; }
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["gg_burst_anim02", "gg_spark_anim01", "001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", DashA: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["nfa", f]), ["nfa", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint)\("([a-z_]+)"/g)) if (!PX.includes(m[1]) && !/_$/.test(m[1])) missing.push("px " + m[1]);
// the sym_* families are named by prefix + element: every element they can take must be a pixelfx clip
// (shield: every Resistance seed element; stamp / pulse: the 7 wellsprings; draw / break: Ripples' 5 strike wellsprings)
const ELS = { sym_shield_: ["air", "earth", "fire", "bolt", "ice", "dark", "light", "poison"], sym_stamp_weakness_: ["air", "earth", "fire", "bolt", "ice", "dark", "light"],
  sym_pulse_elements_: ["air", "earth", "fire", "bolt", "ice", "dark", "light"], sym_draw_weakness_: ["air", "earth", "fire", "bolt", "ice"], sym_break_weakness_: ["air", "earth", "fire", "bolt", "ice"] };
for (const m of text.matchAll(/\bbbFx\("([a-z_]+_)" \+ /g)) { if (!ELS[m[1]]) { missing.push("px family " + m[1]); continue; } for (const el of ELS[m[1]]) if (!PX.includes(m[1] + el)) missing.push("px " + m[1] + el); }
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
// the element hit table names its clips by string (NF_HIT)
for (const m of text.matchAll(/: "(\d{3}_[a-z_0-9]+)"/g)) if (!clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
const r = GB.buildScript({ key: "nf_play", name: "Floralist · Invoker · Merchant", files, assets: { clips, sfx, sprites: {} }, cfg: { partyFoot: .97, seed: 1215, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = [...text.matchAll(/^def\("((?:fl|iv|me)_[a-z]+)"/gm)].map((m) => m[1]).concat(["me_nap_wake"]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/nfa-anims.js — do not edit by hand.", "// The approved Floralist / Invoker / Merchant mockup moves (tools/move-engine/moves/nfa) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const NFA_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
module.exports = { sfx };
