"use strict";
// The Dragon's Gate animation mockup (round 1, 2026-12-10), built from the repo: the moves (moves/dragons-gate/head.js + gate.js),
// the page UI (moves/dragons-gate/page), the move-engine mockup host, the review kit. Stage = the shipped Dragon's Gate hall
// (DragonsGate_Hall backdrop + depth map + its 3D preset), seen one side at a time like the game's player view.
// Assets are files next to the page (assets/…).
//   node tools/move-engine/moves/dragons-gate/page.js [out.html] [--publish --version r1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const PARTY_SRC = path.join(ANIM, "Deva/src/assets");
const MV = path.join(ANIM, "RPG Maker MV");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MOD = path.join(ME.ROOT, "..", "..", "modules", "fabula-ultima-companion", "assets");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const POSE = "E:/Art(New Com)/DND/Fabula Ultima/Quest/The Legend of Dragonslayer/Sprite/Monster/Dragons Gate/_poses/DragonsGate_Ram.webp";
const ICONS = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/dragons-gate/icons";
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

// DragonsGate_Hall (battle-stage-3d-rules.js): horizon -1.9, strength .468; hall 4000 x 1333, stage rect (1480, 300, 1682, 788)
const PRESET = { horizon: -1.9, strength: .468, scene: { w: 4000, h: 1333 }, stage: { x: 1480, y: 300, w: 1682, h: 788 } };
const tokenScaleAt = (y) => Math.min(1.12, Math.max(.6, Math.pow(Math.max(y + 1.9, 442 * .05) / 441.9, .468)));
// The looks (Gate_Face_Idle 744 x 938, foot 278,930; Gate_Back_Idle 658 x 938, foot 413.3,930), both mirrored (Front = left).
// Measured on the in-game 1080p player views (r5 proof): wall foot on the stage + drawn px per art px.
function gateActor(foot, k, art) { const bottom = foot.y + (938 - 930) * k, cx = foot.x - ((art.w - art.fx) - art.w / 2) * k;
  return { cx, cy: bottom - 938 * (k / tokenScaleAt(bottom)) / 2, sc: 1, pxK: k / tokenScaleAt(bottom), kind: "enemy" }; }
// After a Turn the other look stands on each side, unmirrored (game: foot + look.x with the other mirror). Placed from the
// 1080p sandbox run with the face pointing right: back look on the left view foot (1904.5, 801.2) 2.1509 px/art px; face on
// the right view (743.1, 865.9) 2.1807. Page frame = screen / 1.1415 (y about 394 + (gy - 540) / 1.1415), minus the view offset.
function gateActorR(foot, k, art) { const bottom = foot.y + (938 - 930) * k, cx = foot.x - (art.fx - art.w / 2) * k;
  return { cx, cy: bottom - 938 * (k / tokenScaleAt(bottom)) / 2, sc: 1, pxK: k / tokenScaleAt(bottom), kind: "enemy" }; }
const ACTORS = {
  ...ME.PARTY_LINE,
  gateF: gateActor({ x: 532.1, y: 661.3 }, 1.902, { w: 744, fx: 278 }),
  gateB: gateActor({ x: 243.9, y: 647.2 }, 1.914, { w: 658, fx: 413.3 }),
  gateBT: gateActorR({ x: 836.4, y: 622.8 }, 1.884, { w: 658, fx: 413.3 }),
  gateFT: gateActorR({ x: 591.0, y: 679.3 }, 1.910, { w: 744, fx: 278 }),
};
// where the heroes stand (feet, stage px). Front = left of the wall (x 430), Behind = right.
// Party foot spots, solved so each hero lands where the game draws them at 1920x1080 (sandbox, 12-10, after the
// formation fix 48bfd133): Front = left formation, Behind = right formation.
const SPOTS = { "3-1": { keren: ["front", -638, 335], blanche: ["front", -595, 380], zarg: ["front", -521, 590], hina: ["behind", 1215, 419] },
  "2-2": { blanche: ["front", -595, 380], zarg: ["front", -521, 590], hina: ["behind", 1215, 419], keren: ["behind", 1268, 605] } };

const SB = "Sound/Soundboard/";
const SFX = { growl: SB + "Growl.ogg", swingb: SB + "SE_SWINGB.wav", swingf: SB + "SE_SWINGF.wav", bite: SB + "SE_BTL_HitSlashM.wav", blow3: SB + "Blow3.ogg", blow1: SB + "Blow1.ogg",
  fire1: SB + "Fire1.ogg", fire2: SB + "Fire2.ogg", fire3: SB + "Fire3.ogg", wind4: SB + "Wind4.ogg", wind7: SB + "Wind7.ogg", hitfire: SB + "SE_BTL_HitFire.ogg", equip: SB + "Equip1.ogg",
  key: SB + "Key.ogg", close: SB + "Close1.ogg", dash: "Sound/DashA.wav", miss: SB + "Miss.ogg", confuse: SB + "Wind1.ogg", stun: SB + "Paralyze1.ogg", earth1: SB + "Earth1.ogg",
  earth3: SB + "Earth3.ogg", earth5: SB + "Earth5.ogg", spit: SB + "Blow2.ogg", machine: SB + "Machine.ogg", quake: SB + "Earth4.ogg", collapse1: SB + "Collapse1.ogg", collapse3: SB + "Collapse3.ogg",
  crack: SB + "Break.ogg", charge: SB + "Earth2.ogg", crash: SB + "Crash.ogg", blowL: SB + "SE_BTL_HitBlowL.ogg", evade: SB + "Evasion1.ogg" };
const MVCLIPS = ["001_hit_physical", "003_hit_fire", "057_bind", "063_confusion", "064_paralyze"];
const PX = ["dg_smogbreath", "dg_crit", "dg_thud", "dg_slam", "dg_dirt", "dg_lash", "dg_celdust"];
const ICON = { i_turn: "about1", i_fang: "fang1", i_breath: "breath1", i_grasp: "faces2", i_lash: "lash1", i_spit: "spit1", i_settle: "plate1", i_crash: "slam1" };

function assetFiles() {
  const f = {}, m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} };
  const add = (name, src) => { if (!fs.existsSync(src)) throw new Error("missing asset " + src); f["assets/" + name] = src; return "assets/" + name; };
  m.sprites.tg_bg = add("dragonsgate_hall.webp", path.join(MOD, "battle-backdrops", "DragonsGate_Hall.webp"));
  m.sprites.tg_depth = add("dragonsgate_hall_depth.webp", path.join(MOD, "battle-depth", "DragonsGate_Hall.webp"));
  m.sprites.gateF = add("gate_face_idle.webm", path.join(MOD, "dragons-gate", "Gate_Face_Idle.webm"));
  m.sprites.gateB = add("gate_back_idle.webm", path.join(MOD, "dragons-gate", "Gate_Back_Idle.webm"));
  m.sprites.gateBT = m.sprites.gateB; m.sprites.gateFT = m.sprites.gateF;
  for (const n of [1, 2, 3]) { const p = path.join(path.dirname(POSE), "DragonsGate_Turn" + n + ".webp"); if (fs.existsSync(p)) m.sprites["gate_turn" + n] = add("gate_turn" + n + ".webp", p); }
  if (fs.existsSync(POSE)) m.sprites.gate_ram = add("gate_ram.webp", POSE);
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = add("spr_" + id + ".webm", path.join(PARTY_SRC, "spr_" + id + ".webm"));
    m.sprites["pose_" + id + "_hurt"] = add(`spr_pose_${id}_hurt.webm`, path.join(PARTY_SRC, `spr_pose_${id}_hurt.webm`)); }
  for (const [k, n] of Object.entries(ICON)) m.sprites[k] = add("icon_" + n + ".png", path.join(ICONS, n + ".png"));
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
  rep("<title>Nox Legion Actions</title>", "<title>Dragon's Gate Action Animations</title>\n<meta name=\"claude:search\" content=\"An animation review page for a giant walled-gate dragon boss in a fantasy RPG battle. Each of its seven attacks plays on a 3D battle stage with sliders, notes and approval controls. Reviewers pause, comment on moments and send feedback.\">");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Battle Director · Dragon's Gate · animation mockup ${version} · move-engine</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Dragon's Gate · Action Animations</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, `<p>A first pass at all seven of the Gate's actions, in its own hall, with the shipped face and back looks at their in-game spots and size. Each move plays on the side it lands on, the way every player's camera slides there in game. Gate Crash (high budget) has a new charge pose; Kiln Breath (medium) has the fire cone and the glowing kiln cracks; the rest are short. Approve each move, write a note, pause anywhere to comment, drag any slider, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "Dragon's Gate hall · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`,
    `<p class="muted" style="margin:0">Damage numbers are the game's own look. The status tags (Miss, Grappled, Confused, Stunned, Dodged) are stand-ins: the game shows its own.</p>`);
  rep(/\.num \{[^\n]*\}\n\.num\.heal \{[^\n]*\}\n/, "");
  rep("</style>", ME.css(["dn"]) + "\n" + rd(path.join(PAGE, "page.css")) + "\n</style>");
  const { meta, files } = assetFiles();
  const stage = ME.stageScript({ preset: PRESET, actors: ACTORS, seed: 1210, roles: "{ caster: () => gateOn(), target: (i = 0) => PARTY[i] || PARTY[0] }" });
  // the field's particle canvases must reach the Front side (negative stage x): clear the whole (wider) canvas, draw offset
  const engine = ME.engine();
  const CLR = "const c = CTX[L]; c.clearRect(0, 0, W, H);";
  if (engine.split(CLR).length !== 2) throw new Error("engine clearRect anchor");
  const parts = [engine.replace(CLR, "const c = CTX[L]; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.setTransform(1, 0, 0, 1, c.canvas._ox || 0, c.canvas._oy || 0);"),
    ME.common(), ME.fxMelee(), ME.moves(), "window.DG_SPOTS = " + JSON.stringify(SPOTS) + ";", ME.family("dragons-gate", "head"), ME.family("dragons-gate", "gate"), rd(path.join(PAGE, "part-ui.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "dragons-gate-anim", version } : { page: "dragons-gate-anim-me", version: "me-test" });
  const lower = rd(path.join(PAGE, "page-lower.html")).replace(/\{\{VERSION\}\}/g, version);
  const html = head + "\n" + lower + "\n<script>\nwindow.META = " + JSON.stringify(meta) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const outDir = path.dirname(out);
  for (const [pub, src] of Object.entries(files)) { const dst = path.join(outDir, pub); fs.mkdirSync(path.dirname(dst), { recursive: true }); if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) fs.copyFileSync(src, dst); }
  return { out, files: Object.keys(files) };
}
module.exports = { build, ACTORS, PRESET, SFX, SPOTS };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(__dirname, "..", "..", "out", "dragons-gate", "dragons-gate-anim.html");
  const r = build({ out, publish: pub, version: vi >= 0 ? a[vi + 1] : pub ? "r1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e3).toFixed(0) + " KB +", r.files.length, "asset files");
}
