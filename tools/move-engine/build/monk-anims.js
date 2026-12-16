"use strict";
// Monk (Low Fantasy Atlas): the approved mockup moves (class-design/dark-low-classes/anim/monk.js: mk_renewal, mk_shot,
// mk_fortress, mk_beaded, all approved) → the game.
//   node tools/move-engine/build/monk-anims.js            build scripts/monk/monk-anims.js
//   node tools/move-engine/build/monk-anims.js --assets   also ask Forge itself (HEAD) for anything the mirror lacks
//     → modules/fabula-ultima-companion/scripts/monk/monk-anims.js  (one script; scripts/monk/monk-anim.js plays it)
// A MODULE file, not in the items: the Monk skills carry flags.animSolo = { family: "monk", move: <take>, turn: "none" }; their
// play_animation rows ("<skill>#<plan JSON or take>") and the API (FUCompanion.api.monkAnim) hand monk-anim.js a plan, it
// turns that into the variant and game.js plays the take. Approved sliders = the move defaults.
// The family head is the mockup's own head.js (the Dark + Low Fantasy shared head), byte for byte.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "monk", "monk-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/dark-low-classes/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
const SPEC = ["head", "monk"];
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "monk", f + ".js"))) { console.error("moves/monk/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
// the page's sound table, read from page.js's own lines (not required: page.js loads the mockup tooling at require time)
const PAGE_SFX = (() => { const src = rd(path.join(DESIGN, "page.js")), a = src.indexOf("const SB = "), b = src.indexOf("const PX = ");
  if (a < 0 || b < a) { console.error("page.js: no SFX table"); process.exit(1); }
  return new Function(src.slice(a, b) + "\nreturn SFX;")(); })();
const ASSETS = JSON.parse(rd(path.join(DESIGN, "monk.assets.json")));
Object.assign(PAGE_SFX, ASSETS.sfx || {});

// pixelfx: gm_mp (Soul Renewal MP beads) + monk.assets.json + the core-martial takeover's bbFx set
const PX = ["gm_mp", "bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];
for (const p of ASSETS.px || []) if (!PX.includes(p)) PX.push(p);
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: the takeover's weapon clips + heal / cure / powerup (the page's EXTRA anchors) + monk.assets.json extra
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k))
  .concat(["111_shoot_normal", "051_powerup_1", "054_powerdown_1", "041_heal_one_1", "045_cure_one_1", "052_powerup_2"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
const ANCH = { "041_heal_one_1": [.5, .885], "045_cure_one_1": [.5, .6], "052_powerup_2": [.5, .6508], "004_hit_ice": [.5, .5227], "005_hit_thunder": [.5, .5207] };
for (const [k, [ax, ay]] of Object.entries(ANCH)) if (clips[k]) Object.assign(clips[k], { ax, ay });
for (const [k, rel, ax, ay] of ASSETS.extra || []) { const e = MV[k]; clips[k] = { url: enc(rel), w: e ? e.width : 192, h: e ? e.height : 192, dur: e ? e.durationMs : 1000, ax, ay, k: .55, impact: e ? e.impactMs : 0, add: false }; }
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["001_hit_physical", "003_hit_fire", "006_slash_physical", "011_pierce_physical", "051_powerup_1", "054_powerdown_1"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
// the clips must exist on the Forge mirror
for (const [k, c] of Object.entries(clips)) { const rel = decodeURIComponent(String(c.url).slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel) && !upload.some((u) => u.forge === rel)) upload.push({ src: "(clip " + k + ")", forge: rel }); }

const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE_SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };
const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["monk", f]), ["monk", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
// every sound a move names: sfx("X") calls + any string literal that is a sound key (weapon tables, ternaries)
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).concat([...text.matchAll(/"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]).filter((k) => k in SRC)));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k]) { if (SRC[k]) sfx[k] = enc(SRC[k]); else missing.push("sfx " + k); }
for (const m of text.matchAll(/\b(?:bbFx|pxTint)\("([a-z_]+)"/g)) if (!PX.includes(m[1]) && !/_$/.test(m[1])) missing.push("px " + m[1]);
for (const m of text.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]] && !/_$/.test(m[1])) missing.push("clip " + m[1]);
for (const m of text.matchAll(/\bclip: "(\d{3}_[a-z_0-9]+)"/g)) if (!clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) upload.push({ src: "(sound " + k + ")", forge: rel }); }

const r = GB.buildScript({ key: "mk_play", name: "Monk", files, assets: { clips, sfx, sprites: {} }, cfg: { partyFoot: .97, seed: 1216, totalTimeoutMs: 30000 }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const MK_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "monk", "game.js")))[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/monk-anims.js — do not edit by hand.", "// The approved Monk mockup moves (tools/move-engine/moves/monk) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const MONK_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds",
  upload.length ? "· NOT ON THE FORGE MIRROR: " + JSON.stringify(upload) : "· every asset is on the Forge mirror", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
// the mirror lags Forge (later uploads are not mirrored): what the mirror lacks is asked of Forge itself (HEAD)
if (process.argv.includes("--assets") && upload.length) (async () => {
  for (const u of upload) { let have = false; try { have = (await fetch(enc(u.forge), { method: "HEAD" })).ok; } catch (e) { have = false; }
    console.log(have ? "on Forge (not mirrored):" : "NOT ON FORGE:", u.forge); }
})();
module.exports = { sfx, upload };
