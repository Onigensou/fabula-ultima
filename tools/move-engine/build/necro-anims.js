"use strict";
// Necromancer (Fabula Ultima Bonus 01): the approved mockup moves (class-design/necromancer/anim, artifact 748dce6d anims.html
// r2-r3, all 6 approved 2026-12-15) → the game.
//   node tools/move-engine/build/necro-anims.js            build scripts/necro/necro-anims.js
//   node tools/move-engine/build/necro-anims.js --assets   also (re)write build/necro-forge-assets.json (what Forge still lacks)
// A MODULE file, not in the items: the skills carry flags.animSolo = { family: "necro", move, turn: "none" }; their effect rows
// play the take (play_animation "<skill>#<take>[:<token>]"), scripts/necro/necro-anim.js turns the row into the plan.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, "..");
const MODULE = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion");
const OUT = path.join(MODULE, "scripts", "necro", "necro-anims.js");
const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation", PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb/";
const DESIGN = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/necromancer/anim";
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const SPEC = ["head", "necro"];

// the mockup's anim files ARE the spec: the copies here must match them byte for byte
for (const f of SPEC) if (rd(path.join(DESIGN, f + ".js")) !== rd(path.join(ROOT, "moves", "necro", f + ".js"))) { console.error("moves/necro/" + f + ".js differs from the approved mockup's " + f + ".js"); process.exit(1); }
const PAGE = require(path.join(DESIGN, "page.js"));   // its SFX table = the page's sounds

const PX = ["bb_parry", "bb_spin", "bb_xslash", "bb_blunt", "bb_spark", "bb_shield"];   // the core-martial takeover's bbFx set
// the page loads every clip in necro.assets.json; the game ships only the ones the moves call (bbFx)
const USED = new Set([...rd(path.join(ROOT, "moves", "necro", "necro.js")).matchAll(/\bbbFx\("([a-z0-9_]+)"/g)].map((m) => m[1]));
for (const p of JSON.parse(rd(path.join(DESIGN, "necro.assets.json"))).px || []) if (USED.has(p) && !PX.includes(p)) PX.push(p);
const clips = {}, upload = [];
for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d); if (!fs.existsSync(path.join(dir, "clip.json"))) { console.error("pixelfx export missing: pxfx_" + d); process.exit(1); }
  const cj = JSON.parse(rd(path.join(dir, "clip.json")));
  for (const [L, v] of Object.entries(cj.layers)) { const rel = "Animation/pixelfx/" + v.file;
    clips["px_" + d + "_" + L] = { url: enc(rel), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" };
    if (!fs.existsSync(MIRROR + rel)) upload.push({ src: path.join(dir, v.file), forge: rel }); } }
// RPG Maker MV: the clips the page names (page.js EXTRA) + what the takeover's helpers can ask for
const MV = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects;
const WANT = Object.keys(MV).filter((k) => /^0(0[1-9]|1\d|2[0-9])_/.test(k) && /^\d{3}_(hit|slash|pierce|claw|arrow)/.test(k)).concat(["051_powerup_1", "054_powerdown_1", "101_darkness_one_1"]);
for (const k of [...new Set(WANT)]) { const e = MV[k]; if (!e) { console.error("no MV clip", k); process.exit(1); } clips[k] = { url: GB.clipUrl(k), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, k: .55, impact: e.impactMs, add: false }; }
if (clips["101_darkness_one_1"]) Object.assign(clips["101_darkness_one_1"], { ax: .5, ay: .5 });
const SONIC = JSON.parse(rd(path.join(ANIM, "Sonic Katar/src/assets/meta.json")));
for (const k of ["001_hit_physical", "006_slash_physical", "051_powerup_1", "054_powerdown_1"]) { const c = SONIC.clips[k]; if (!c) continue;
  clips[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; }
const SB = "Sound/Soundboard/";
const CORE = require("../moves/core-wave3/page.js").SFX;
const SRC = { ...CORE, ...PAGE.SFX, wblow: SB + "SE_BTL_HitBlowS.ogg", el_fire: SB + "SE_BTL_HitFire.ogg", el_ice: SB + "SE_BTL_HitIce_1.mp3", el_bolt: SB + "SE_BTL_HitElectric.ogg", dash: "Sound/DashA.wav", shing: SONIC.sfxSrc.shing };

const files = [["core-martial", "head"], ["core-martial", "takeover"], ...SPEC.map((f) => ["necro", f]), ["necro", "game"]].map(([fam, f]) => ({ name: "moves/" + fam + "/" + f + ".js", text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const text = files.map((f) => f.text).join("\n");
// the sounds the necro moves name (the takeover's own weapon sounds come with it)
const named = new Set([...text.matchAll(/\bsfx\("([a-zA-Z0-9_]+)"/g)].map((m) => m[1]));
const sfx = {}, missing = [];
for (const k of named) { if (k === "el_") continue; const rel = SRC[k]; if (!rel || !/^Sound\//.test(rel)) { missing.push("sfx " + k); continue; } sfx[k] = enc(rel); }
for (const k of ["wslash", "wblowm", "wpierce", "wswing", "crossbow", "gunshot"]) if (!sfx[k] && SRC[k]) sfx[k] = enc(SRC[k]);
for (const m of text.matchAll(/\bbbFx\("([a-z0-9_]+)"/g)) if (!PX.includes(m[1])) missing.push("px " + m[1]);
for (const m of rd(path.join(ROOT, "moves", "necro", "necro.js")).matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) if (!clips[m[1]]) missing.push("clip " + m[1]);
if (missing.length) { console.error("missing", [...new Set(missing)]); process.exit(1); }
for (const [k, u] of Object.entries(sfx)) { const rel = decodeURIComponent(u.slice(GB.FORGE.length)); if (!fs.existsSync(MIRROR + rel)) { console.error("sound not on the Forge mirror:", rel); process.exit(1); } }

const r = GB.buildScript({ key: "nc_play", name: "Necromancer", files, assets: { clips, sfx, sprites: {} }, cfg: { partyFoot: .97, seed: 1215, totalTimeoutMs: 30000, casterPoses: { ko: "sprite_ko" } }, timeout: 30000 });
if (!r.ok) { console.error(r.errors); process.exit(1); }
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const TAKES = JSON.parse(/const NC_KEYS = (\[[^\]]+\])/.exec(rd(path.join(ROOT, "moves", "necro", "game.js")))[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/necro-anims.js — do not edit by hand.", "// The approved Necromancer mockup moves (tools/move-engine/moves/necro) on the game runtime.",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", "export const TAKES = " + JSON.stringify(TAKES) + ";",
  "export const NECRO_SCRIPT = " + JSON.stringify(r.script) + ";", ""].join("\n"));
console.log("wrote", path.basename(OUT), (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", TAKES.length, "takes;", Object.keys(clips).length, "clips;", Object.keys(sfx).length, "sounds", r.warnings.length ? "· warnings: " + r.warnings.join("; ") : "");
if (process.argv.includes("--assets")) (async () => {
  const list = [];
  for (const u of upload) { let have = false; try { have = (await fetch(enc(u.forge), { method: "HEAD" })).ok; } catch (e) { have = false; }
    if (!have) list.push({ ...u, bytes: fs.statSync(u.src).size }); }
  const outA = path.join(__dirname, "necro-forge-assets.json");
  fs.writeFileSync(outA, JSON.stringify({ note: "NEW Forge assets for the Necromancer anims (Forge answered 404 for each). Upload src → https://assets.forge-vtt.com/610d918102e7ac281373ffcb/<forge> at ship time, then copy into Data/forge-mirror/610d918102e7ac281373ffcb/<forge>.", count: list.length, bytes: list.reduce((a, u) => a + u.bytes, 0), files: list }, null, 1));
  console.log("assets:", list.length, "new files →", path.relative(process.cwd(), outA));
})();
module.exports = { sfx };
