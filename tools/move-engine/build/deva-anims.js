"use strict";
// Deva: the approved mockup moves (page deva-anim v20, artifact C7wZxC2jSAo15AAsJfQxRb, rounds rmwzrtftn / rmwzszayz / rmwzti7z1,
// all approved 2026-11-28) → the game's animation scripts.
//   node tools/move-engine/build/deva-anims.js
//     → modules/fabula-ultima-companion/data-migrations/_deva-anims.js (used by 2026-11-28-deva-anims)
// Same files the mockup page runs (moves/deva/head.js + deva.js). Approved slider values = the move defaults (each round's
// moved sliders were made the defaults on the page), so no tune block is needed here.
const fs = require("fs");
const path = require("path");
const GB = require("./game-build.js");
const PAGE = require("../moves/deva/page.js");
const FURYPAGE = require("../moves/deva/fury-page.js");   // the Overdrive finisher page (r7 approved 2026-12-04): its extra clips + sounds
const ROOT = path.join(__dirname, "..");
const FAM = path.join(ROOT, "moves", "deva");
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "data-migrations", "_deva-anims.js");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const FORGE = GB.FORGE;
const enc = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");

// ── assets: clips on Forge (the page's clip table: sizes, anchors, impact), sounds = the page's Forge sources,
// sprites: the fist art as data: URIs (3-4 KB, like the shipped v1.0.575 barrage), the GG mask sheets and her idle clips on Forge
const CLIP_PATH = {
  d4_flash_ring_white: "Animation/Disgaea 4/webm/flash_ring_white.webm",
  ro_efst_magiccircle__mc: "Animation/Ragnarok Online/efst_magiccircle__mc.webm",
  ro_rl_explosion__boom: "Animation/Ragnarok Online/rl_explosion__boom.webm",
  pxfx_dark_rahu_eclipse_back: "Animation/pixelfx/pxfx_dark_rahu_eclipse_back.webm",
  pxfx_dark_rahu_eclipse_front: "Animation/pixelfx/pxfx_dark_rahu_eclipse_front.webm",
  pxfx_dark_rahu_eclipse_light: "Animation/pixelfx/pxfx_dark_rahu_eclipse_light.webm",
  // Essence shift (page v23, approved 2026-12-04): pixelfx fu/essence-shift, uploaded 2026-12-04
  pxfx_essence_light: "Animation/pixelfx/pxfx_essence_light.webm",
  pxfx_essence_dark: "Animation/pixelfx/pxfx_essence_dark.webm",
  // Fists of Fury Overdrive finisher (r7, approved 2026-12-04): pixelfx fu/solar-charge (recoloured), impacts/crit-hit,
  // impacts/ground-slam, uploaded 2026-12-04
  pxfx_fury_charge: "Animation/pixelfx/pxfx_fury_charge.webm",
  pxfx_fury_crit: "Animation/pixelfx/pxfx_fury_crit.webm",
  pxfx_fury_slam: "Animation/pixelfx/pxfx_fury_slam.webm",
  // Form Change v26 (approved 2026-12-05): pixelfx fu/dark-aura recoloured red / blue, uploaded 2026-12-05
  pxfx_form_aura_fury: "Animation/pixelfx/pxfx_form_aura_fury.webm",
  pxfx_form_aura_focus: "Animation/pixelfx/pxfx_form_aura_focus.webm",
};
function clips() { const out = {};
  for (const [k, c] of Object.entries(PAGE.CLIPS)) {
    const url = CLIP_PATH[k] ? enc(CLIP_PATH[k]) : GB.clipUrl(k); if (!url) throw new Error("no Forge path for clip " + k);
    out[k] = { url, w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: c.ro || /^ro_/.test(k) ? 1.1 : .55, impact: c.impact,
      add: /_light$/.test(k) };   // a pixelfx light layer is made on black for ADD: drawn with plus-lighter (fix 3f5af4e2)
  }
  return out; }
const dataUrl = (f) => "data:image/png;base64," + fs.readFileSync(path.join(PAGE.ASSETS, f)).toString("base64");
const SPRITES = {
  fist: dataUrl("fist_red.png"), fist_blue: dataUrl("fist_blue.png"),
  ggs_burst_anim01: enc("Animation/Guilty Gear Strive/sheets/ggs_burst_anim01.png"), ggs_burst_anim05: enc("Animation/Guilty Gear Strive/sheets/ggs_burst_anim05.png"),
  ggs_burst_anim07: enc("Animation/Guilty Gear Strive/sheets/ggs_burst_anim07.png"), ggs_spark_anim01: enc("Animation/Guilty Gear Strive/sheets/ggs_spark_anim01.png"),
  deva: enc("Beastiary/Deva_Battle_Idle.webm"), deva_fury: enc("Beastiary/Deva/Deva_Fury_Battle_Idle.webm"), deva_focus: enc("Beastiary/Deva/Deva_Focus_Battle_Idle.webm"),
};
const SFX = Object.fromEntries(Object.entries(PAGE.SFX).map(([k, [, forge]]) => [k, enc(forge)]));
const ASSETS = { clips: clips(), sfx: SFX, sprites: SPRITES };
// her three idle clips as caster poses (setForm), the same art the form AEs' poseArt shows on the board
const POSES = { std: SPRITES.deva, fury: SPRITES.deva_fury, focus: SPRITES.deva_focus };
// the finisher's own assets (only its script carries them, so every other script stays byte-identical)
const FURY_ASSETS = { ...ASSETS,
  clips: { ...ASSETS.clips, ...Object.fromEntries(Object.entries(FURYPAGE.CLIPS).map(([k, c]) => [k, { url: enc(CLIP_PATH[k]), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }])) },
  sfx: { ...ASSETS.sfx, ...Object.fromEntries(Object.entries(FURYPAGE.SFX).map(([k, [, , forge]]) => [k, enc(forge)])) } };

// ── one script per skill. cfg: camera = the move drives the camera (Fury / Focus push in, Enlightenment's close-up);
// gateOnNum = a non-Chain move's numbers land where the mockup shows them. Fury is a Chain (it cues its strikes),
// Focus shows its one number at the final impact (gameNum), the Missile Fist moves play from chain rows (timing "resolve").
const BASE = { partyFoot: 0.97, seed: 1109, totalTimeoutMs: 30000 };
const SCRIPTS = {
  VAJRA:   { key: "vajra", name: "Deva · Vajra Fist", cfg: { gateOnNum: true } },
  LANCE:   { key: "lance", name: "Deva · Mudra Lance", cfg: { gateOnNum: true } },
  SLAP:    { key: "slap",  name: "Deva · Double Slap", cfg: { gateOnNum: true, targetPoses: { walkd: "sprite_walk_down", walkdl: "sprite_walk_left", walkul: "sprite_walk_up_left" } } },
  SLAM:    { key: "slam",  name: "Deva · Ground Slam", cfg: { gateOnNum: true, poses: POSES } },
  SURYA:   { key: "surya", name: "Deva · Surya Palm", cfg: { gateOnNum: true, poses: POSES } },
  RAHU:    { key: "rahu",  name: "Deva · Rahu's Eclipse", cfg: { gateOnNum: true, poses: POSES } },
  KALA:    { key: "kala",  name: "Deva · Kala Strike", cfg: { gateOnNum: true, poses: POSES } },
  // Fists of Fury = her Overdrive finisher (fury-finisher.js "fury_od", page r7 approved 2026-12-04): the opt-in game/cinema.js
  // part (bystander fade, field blur, parallax strip, KO-fall pose), the strips built before the dry run, each target's
  // sprite_ko as a once-playing pose. Its Chain 12 is cued by the move (gameNum).
  FURY:    { key: "fury_od", name: "Deva · Fists of Fury", cfg: { camera: true, poses: POSES, parallax: true, posesOnce: { ko: "sprite_ko" } },
    files: ["game/cinema.js", "moves/deva/head.js", "moves/deva/deva.js", "moves/deva/fury-finisher.js"], assets: "fury" },
  FOCUS:   { key: "focus", name: "Deva · Fists of Focus", cfg: { camera: true, poses: POSES } },
  ENL:     { key: "enl",   name: "Deva · Enlightenment", cfg: { camera: true, poses: POSES } },
  MFIST:   { key: "fist",  name: "Deva · Missile Fist", cfg: {} },
  // the Missile Fist's own: Detonate (the fist casts it) and the break, played by its Fuse's creature_defeated row:
  // only the last beat (the third hit cracks it and it shatters), the first two hits are the party's own attacks
  F_BOOM:  { key: "boom",  name: "Missile Fist · Detonate", cfg: { gateOnNum: true } },
  F_BREAK: { key: "brk",   name: "Missile Fist · break", cfg: { skip: [0, 1, 2] } },
  // Celestial Discipline (her round-start passive) carries the round-start moves; its play_animation rows pick one by variant.
  // essence_light / essence_dark = the Essence shift tell (page v23): played by essence-tell.js (not a chain row) after the
  // attack that added the stack, never awaited; the System Message is broadcast there, so the move's own line is off (msg 1).
  // Form Change v26 (page approved 2026-12-05): its two takes drive the camera (cameraVariants); stance / essence stay on the live board.
  DISC:    { key: "stance", name: "Deva · Stance Change / Form Change / Essence shift", cfg: { poses: POSES, cameraVariants: ["form_fury", "form_focus"] },
    playOpts: { byVariant: { stance_maya: "stance", stance_vajra: "stance", form_fury: "form", form_focus: "form", essence_light: "essence", essence_dark: "essence" },
      variantTune: { stance_maya: { from: 0 }, stance_vajra: { from: 1 }, form_fury: { form: 0 }, form_focus: { form: 1 },
        essence_light: { dir: 0, msg: 1 }, essence_dark: { dir: 1, msg: 1 } } } },
};

const files = ["head", "deva"].map((f) => ({ name: "moves/deva/" + f + ".js", text: rd(path.join(FAM, f + ".js")) }));
const out = {};
for (const [id, s] of Object.entries(SCRIPTS)) {
  const fl = s.files ? s.files.map((p) => ({ name: p, text: rd(path.join(ROOT, p)) })) : files;
  const r = GB.buildScript({ key: s.key, name: s.name, files: fl, assets: s.assets === "fury" ? FURY_ASSETS : ASSETS, cfg: { ...BASE, ...s.cfg }, playOpts: s.playOpts || null, timeout: 30000 });
  if (!r.ok) { console.error(id, r.errors); process.exit(1); }
  console.log(id.padEnd(8), s.key.padEnd(7), (r.chars / 1024).toFixed(0) + " KB", r.warnings.length ? "· warnings: " + r.warnings.length : "");
  out[id] = r;
}
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
const body = [
  "// GENERATED by tools/move-engine/build/deva-anims.js — do not edit by hand.",
  "// The approved Deva mockup moves (page deva-anim v20) run unchanged on the game runtime.",
  "// Source: tools/move-engine/moves/deva/{head,deva}.js (the same files the mockup page runs).",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";",
  ...Object.entries(out).map(([id, r]) => "export const " + id + "_SCRIPT = " + JSON.stringify(r.encoded) + ";"),
  "",
].join("\n");
fs.writeFileSync(OUT, body);
console.log("wrote", OUT, (body.length / 1024).toFixed(0) + " KB");
module.exports = { SCRIPTS, ASSETS, files, BASE };
