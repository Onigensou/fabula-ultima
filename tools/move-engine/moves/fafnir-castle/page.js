"use strict";
// The Fafnir Castle roster animation mockup (round 1, 2026-12-12), built from the repo: the moves (moves/fafnir-castle/head.js +
// moves.js), the page UI (moves/fafnir-castle/page), the move-engine mockup host, the review kit. Stage = FafnirCastle_Battlemap001
// (the castle's encounter arena) with its 3D preset from battle-stage-3d-rules.js. Assets are files next to the page (assets/…).
//   node tools/move-engine/moves/fafnir-castle/page.js [out.html] [--publish --version r1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const PARTY_SRC = path.join(ANIM, "Deva/src/assets");
const SRC = path.join(ANIM, "Fafnir Castle/src");   // the keyed Scrap Pile art + the Colossus idle's first frame (Reassemble pieces)
const MV = path.join(ANIM, "RPG Maker MV");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MOD = path.join(ME.ROOT, "..", "..", "modules", "fabula-ultima-companion", "assets");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const BEAST = path.join(MIRROR, "Beastiary");
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

// FafnirCastle_Battlemap001 (battle-stage-3d-rules.js): horizon -1.9, strength .468; scene 2560 x 1270 = the engine default
const PRESET = { horizon: -1.9, strength: .468 };
// the party line + one monster at a time on the enemy side, each at its prototype token texture scale (1x1; Fafnir 1.5x1.5 at 5)
const ACTORS = { ...ME.PARTY_LINE,
  colossus: { cx: 420, cy: 300, sc: 3.6402, kind: "enemy" }, scrap: { cx: 420, cy: 300, sc: 3.6402, kind: "enemy" },   // 12-12: +20% (user)
  orc: { cx: 440, cy: 330, sc: 1.84, kind: "enemy" }, guard: { cx: 430, cy: 330, sc: 1.9, kind: "enemy" },
  flame: { cx: 430, cy: 330, sc: 1.95, kind: "enemy" }, volt: { cx: 440, cy: 320, sc: 1.8, kind: "enemy" },
  roo: { cx: 450, cy: 330, sc: 1.5, kind: "enemy" }, fafnir: { cx: 360, cy: 300, sc: 7.5, kind: "enemy" } };
const ART = { colossus: "IronColossus_Battle_Idle.webm", orc: "DireOrc_Battle_Idle.webm", guard: "DragonGuard_Battle_Idle.webm", flame: "FlameDrake_Srandard.png",
  volt: "LightningDrake_Standard.png", roo: "Roo_Battle_Idle.webm", fafnir: "Fafnir/Fafnir_Lightning_NoShadow.png" };
const ICON = { colossus: "IronColossus_Standard.png", orc: "DireOrc_Standard.png", guard: "DragonGuard_Standard.png", flame: "FlameDrake_Srandard.png",
  volt: "LightningDrake_Standard.png", roo: "Wraith.png", fafnir: "Fafnir/Fafnir_Lightning_NoShadow.png" };

const SB = "Sound/Soundboard/";
const SFX = { dash: "Sound/DashA.wav", stomp: SB + "SE_footstamp2.wav", earth1: SB + "Earth1.ogg", earth3: SB + "Earth3.ogg", earth5: SB + "Earth5.ogg", collapse1: SB + "Collapse1.ogg",
  collapse3: SB + "Collapse3.ogg", crash: SB + "Crash.ogg", machine: SB + "Machine.ogg", hammer: SB + "Hammer.ogg", equip: SB + "Equip1.ogg", key: SB + "Key.ogg",
  blowL: SB + "SE_BTL_HitBlowL.ogg", blowM: SB + "SE_BTL_HitBlowM.ogg", swingA: SB + "SE_SWINGA.wav", swingB: SB + "SE_SWINGB.wav", swingF: SB + "SE_SWINGF.wav",
  slashL: SB + "SE_BTL_HitSlashL.ogg", slashM: SB + "SE_BTL_HitSlashM.wav", sword4: SB + "Sword4.ogg", crit: SB + "SE_BTL_HitCritical.ogg", jump: SB + "Jump1.ogg",
  growl: SB + "Growl.ogg", monster3: SB + "Monster3.ogg", monster5: SB + "Monster5.ogg", wind4: SB + "Wind4.ogg", wind7: SB + "Wind7.ogg",
  fire1: SB + "Fire1.ogg", fire2: SB + "Fire2.ogg", fire3: SB + "Fire3.ogg", hitfire: SB + "SE_BTL_HitFire.ogg", burn: "Sound/Condition_Burn.ogg",
  thunder3: SB + "Thunder3.ogg", thunder7: SB + "Thunder7.ogg", hitbolt: SB + "SE_BTL_HitElectric.ogg", paralyze: SB + "Paralyze1.ogg",
  stare: SB + "Stare.ogg", darkness3: SB + "Darkness3.ogg", down1: SB + "Down1.ogg", down2: SB + "Down2.ogg", dispel: "Sound/Dispel Magic.ogg", brk: SB + "Break.ogg",
  flash2: SB + "Flash2.ogg", miss: SB + "Miss.ogg", up: SB + "Up1.ogg" };
const MVCLIPS = ["001_hit_physical", "003_hit_fire", "005_hit_thunder", "006_slash_physical", "016_claw_physical", "037_shout", "054_powerdown_1", "055_powerdown_2", "064_paralyze", "091_wind_one_1"];
const PX = ["dg_breath", "dg_slam", "dg_dirt", "dg_celdust", "bb_blunt", "bb_slash", "bb_crit", "bb_spin", "bolt_static_ball", "bolt_static_burst", "fire_pillar", "nox_claw"];

function assetFiles() {
  const f = {}, m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} };
  const add = (name, src) => { if (!fs.existsSync(src)) throw new Error("missing asset " + src); f["assets/" + name] = src; return "assets/" + name; };
  m.sprites.tg_bg = add("fafnircastle_battlemap001.webp", path.join(MIRROR, "Campaign/The Legend of Dragonslayer/Image/Battlemap/FafnirCastle_Battlemap001.webp"));
  m.sprites.tg_depth = add("fafnircastle_battlemap001_depth.webp", path.join(MOD, "battle-depth", "FafnirCastle_Battlemap001.webp"));
  for (const [k, file] of Object.entries(ART)) m.sprites[k] = add("mon_" + k + path.extname(file), path.join(BEAST, file));
  m.sprites.scrap = m.sprites.ra_pile = add("scrap_pile.png", path.join(SRC, "scrap_pile.png"));
  m.sprites.ra_col = add("colossus_f0.png", path.join(SRC, "colossus_f0.png"));
  for (const [k, file] of Object.entries(ICON)) m.sprites["icon_" + k] = add("icon_" + k + path.extname(file), path.join(BEAST, file));
  m.sprites.icon_scrap = m.sprites.scrap;
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = add("spr_" + id + ".webm", path.join(PARTY_SRC, "spr_" + id + ".webm"));
    m.sprites["pose_" + id + "_hurt"] = add(`spr_pose_${id}_hurt.webm`, path.join(PARTY_SRC, `spr_pose_${id}_hurt.webm`)); }
  const man = JSON.parse(rd(path.join(MV, "manifest.json"))).effects;
  for (const k of MVCLIPS) { const e = man[k]; m.clips[k] = { src: add(k + ".webm", path.join(MV, e.file)), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, impact: e.impactMs, pos: e.position }; }
  for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
    for (const L of Object.keys(cj.layers)) m.clips["px_" + d + "_" + L] = { src: add(cj.layers[L].file, path.join(dir, cj.layers[L].file)), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, impact: cj.impactMs, pos: "feet" }; }
  for (const [k, rel] of Object.entries(SFX)) { m.sfx[k] = add("sfx_" + k + path.extname(rel), path.join(MIRROR, rel)); m.sfxSrc[k] = rel; }
  return { meta: m, files: f };
}

function build({ out, version = "test", publish = false } = {}) {
  const KITB = require(path.join(ANIM, "mockup-kit/kit-build.js"));
  let head = ME.pageHead();
  const rep = (a, b) => { if (typeof a === "string" ? !head.includes(a) : !a.test(head)) throw new Error("miss " + String(a).slice(0, 70)); head = head.replace(a, () => b); };
  rep("<title>Nox Legion Actions</title>", "<title>Fafnir Castle Action Animations</title>\n<meta name=\"claude:search\" content=\"An animation review page for the monsters of a fantasy RPG castle dungeon: an iron colossus that reassembles from a scrap pile, an orc, a dragon guard, two drakes, a lantern ghost and a dragon boss's roar. Each move plays on a 3D battle stage with sliders, notes and approval controls.\">");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Battle Director · Fafnir Castle · animation mockup ${version} · move-engine</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Fafnir Castle · Action Animations</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, `<p>Every Fafnir Castle action that still plays the default animation in game: 17 moves across 8 monsters, in the castle's own battle arena on the 3D stage, each monster at its in-game token size. Reassemble (high budget) flies the Scrap Pile's own pieces up into the Iron Colossus; Grinding Quake (medium) slams the floor and grinds under the whole party; the rest are standard. Approve each move, write a note, pause anywhere to comment, drag any slider, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "FafnirCastle_Battlemap001 · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`,
    `<p class="muted" style="margin:0">Damage numbers are the game's own look. The status tags (Miss, Shaken, Slow, Burn, Paralyzed, Frightened, Dispelled, Resisted) are stand-ins: the game shows its own.</p>`);
  rep(/\.num \{[^\n]*\}\n\.num\.heal \{[^\n]*\}\n/, "");
  rep("</style>", ME.css(["dn"]) + "\n" + rd(path.join(PAGE, "page.css")) + "\n</style>");
  const { meta, files } = assetFiles();
  const stage = ME.stageScript({ preset: PRESET, actors: ACTORS, seed: 1212, roles: "{ caster: () => ACT[(SK[CUR] && SK[CUR].who) || 'colossus'], target: (i = 0) => PARTY[i] || PARTY[0] }" });
  const parts = [ME.engine(), ME.common(), ME.fxMelee(), ME.moves(), ME.family("fafnir-castle", "head"), ME.family("fafnir-castle", "moves"), rd(path.join(PAGE, "part-ui.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "fafnir-castle-anim", version } : { page: "fafnir-castle-anim-me", version: "me-test" });
  const lower = rd(path.join(PAGE, "page-lower.html")).replace(/\{\{VERSION\}\}/g, version);
  const html = head + "\n" + lower + "\n<script>\nwindow.META = " + JSON.stringify(meta) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const outDir = path.dirname(out);
  for (const [pub, src] of Object.entries(files)) { const dst = path.join(outDir, pub); fs.mkdirSync(path.dirname(dst), { recursive: true }); if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) fs.copyFileSync(src, dst); }
  return { out, files: Object.keys(files) };
}
function gameCheck() { const GB = require("../../build/game-build.js"); return GB.checkMoveSource(["head", "moves"].map((f) => path.join(__dirname, f + ".js"))); }
module.exports = { build, gameCheck, ACTORS, PRESET, SFX };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(__dirname, "..", "..", "out", "fafnir-castle", "index.html");
  const r = build({ out, publish: pub, version: vi >= 0 ? a[vi + 1] : pub ? "r1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e3).toFixed(0) + " KB +", r.files.length, "asset files");
}
