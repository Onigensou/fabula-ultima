"use strict";
// Symbolist wave 1: the approved mockup moves (rounds rmx1fug5z, rmx1g87zo, rmx1hogcs, rmx1hzg5x, all approved 2026-11-29) → the game.
//   node tools/move-engine/build/symbolist-anims.js
//     → modules/fabula-ultima-companion/data-migrations/_symbolist-anims.js (used by 2026-11-29-symbolist-wave1)
// Two carriers: FX (every move that keeps the live board) and CAM (moves that drive the camera: Rebirth). One script each, a
// play_animation "#variant" picks the move, and cfg.variantClips loads only that take's clips. Approved sliders = the defaults.
const fs = require("fs"), path = require("path");
const GB = require("./game-build.js");
const ROOT = path.join(__dirname, ".."), FAM = path.join(ROOT, "moves", "symbolist");
const PXOUT = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation/pixelfx/foundry/out";
const OUT = path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "data-migrations", "_symbolist-anims.js");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const enc = (rel) => GB.FORGE + rel.split("/").map(encodeURIComponent).join("/");
const PAGE = require("../moves/symbolist/page.js");
const PIGMENT = { truth: "azure", forbiddance: "vermilion", metamorphosis: "violet", rebirth: "gold", binding: "indigo", creation: "pearl", despair: "slate", destiny: "rose", elements: "teal", enmity: "vermilion", flux: "teal", growth: "verdant", prosperity: "gold", protection: "azure", rebellion: "orange", revenge: "vermilion", sacrifice: "rose", sorcery: "violet", weakness: "indigo" };
const EL = ["air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"], TINTED = ["weakness", "protection", "elements"];
const KEYS = Object.keys(PIGMENT), ALL = Object.keys(JSON.parse("{" + rd(path.join(FAM, "head.js")).match(/const SYM = \{([^]*?)\n\};/)[1].replace(/(\w+): \[/g, '"$1": [').replace(/,\s*$/, "") + "}"));
const CLIPS = {}, FILES = {};
function clipsOf(name) { const dir = path.join(PXOUT, "pxfx_" + name), cj = JSON.parse(rd(path.join(dir, "clip.json"))), keys = [];
  for (const L of Object.keys(cj.layers)) { const k = "px_" + name + "_" + L, file = cj.layers[L].file; FILES[file] = path.join(dir, file);
    CLIPS[k] = { url: enc("Animation/pixelfx/" + file), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, k: .55, impact: cj.impactMs, add: L === "light" }; keys.push(k); }
  return keys; }
const SK = JSON.parse(rd("E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation/Sonic Katar/src/assets/meta.json"));
const mv = (k) => { const c = SK.clips[k]; CLIPS[k] = { url: GB.clipUrl(k), w: c.w, h: c.h, dur: c.dur, ax: c.ax, ay: c.ay, k: .55, impact: c.impact, add: false }; return [k]; };
const fx = { byVariant: {}, variantTune: {}, variantClips: {} }, cam = { byVariant: {}, variantTune: {}, variantClips: {} };
const put = (set, v, move, tune, clips) => { set.byVariant[v] = move; if (tune) set.variantTune[v] = tune; set.variantClips[v] = clips; };
for (const k of KEYS) { const sym = ALL.indexOf(k), paint = [...clipsOf("sym_swing_" + PIGMENT[k]), ...clipsOf("sym_draw_" + k)], stamp = clipsOf("sym_stamp_" + k);
  put(fx, "inscribe:" + k, "inscribe", { sym }, [...paint, ...stamp]); put(fx, "load:" + k, "g_load", { sym }, paint); put(fx, "stamp:" + k, "g_stamp", { sym }, stamp); put(fx, "destroy:" + k, "destroy", { sym }, clipsOf("sym_break_" + k)); }
// the element symbols in their element's colour
for (const k of TINTED) EL.forEach((e, i) => { const sym = ALL.indexOf(k), ke = k + "_" + e, tune = { sym, symEl: i }, paint = [...clipsOf("sym_swing_" + e), ...clipsOf("sym_draw_" + ke)], stamp = clipsOf("sym_stamp_" + ke);
  put(fx, "inscribe:" + ke, "inscribe", tune, [...paint, ...stamp]); put(fx, "load:" + ke, "g_load", tune, paint); put(fx, "stamp:" + ke, "g_stamp", tune, stamp); put(fx, "destroy:" + ke, "destroy", tune, clipsOf("sym_break_" + ke));
  put(fx, k + ":" + e, "g_" + ke, null, [...clipsOf("sym_pulse_" + ke), ...(k === "protection" ? clipsOf("sym_shield_" + e) : k === "elements" ? clipsOf("sym_swing_" + e) : [])]); });
// wave 2: each symbol's own moment (game2.js)
for (const [v, key, strokes] of [["binding", "binding", ["bind_indigo"]], ["creation", "creation", ["break_creation"]], ["despair", "despair", ["drip_slate"]], ["destiny", "destiny", ["enso_rose"]], ["enmity", "enmity", ["fang_vermilion"]], ["flux:gain", "flux", ["wave_teal"]], ["flux:lose", "flux", ["wave_teal"]],
  ["growth", "growth", ["bloom_verdant", "enso_verdant"]], ["prosperity", "prosperity", []], ["rebellion", "rebellion", ["cross_orange"]], ["revenge", "revenge", []], ["sorcery", "sorcery", ["enso_violet"]]])
  put(fx, v, "g_" + v.replace(":", "_"), null, [...clipsOf("sym_pulse_" + key), ...strokes.flatMap((s) => clipsOf("sym_" + s))]);
// wave 3
for (const k of KEYS) { put(fx, "touch:" + k, "g_touch_" + k, null, []); put(fx, "magic:" + k, "g_magic_" + k, null, [...clipsOf("sym_pulse_" + k), ...clipsOf("sym_break_" + k), ...clipsOf("sym_swing_" + PIGMENT[k]), ...clipsOf("sym_enso_violet")]); }
put(fx, "clean", "g_clean", null, [...clipsOf("sym_swing_pearl"), ...clipsOf("sym_swipe_pearl")]);
put(fx, "arcane", "g_arcane", null, clipsOf("sym_enso_violet"));
put(fx, "truth", "truth", null, [...clipsOf("sym_enso_azure"), ...clipsOf("sym_pulse_truth")]);
put(fx, "forbiddance", "forbiddance", null, clipsOf("sym_cross_vermilion"));
put(fx, "metamorphosis", "metamorphosis", null, [...clipsOf("sym_wash_violet"), ...clipsOf("sym_pulse_metamorphosis")]);
put(cam, "rebirth", "w_rebirth2", null, [...clipsOf("sym_pulse_rebirth"), ...clipsOf("sym_break_rebirth"), ...clipsOf("sym_bloom_gold"), ...clipsOf("sym_ray_gold"), ...mv("051_powerup_1")]);
put(cam, "sacrifice", "g_sacrifice", null, [...clipsOf("sym_pulse_sacrifice"), ...clipsOf("sym_break_sacrifice"), ...mv("001_hit_physical")]);
const sfx = Object.fromEntries(Object.entries(PAGE.SFX).map(([k, rel]) => [k, enc(rel)]));
const files = ["head", "symbols", "game", "symbols2", "symbols2-drama", "game2"].map((f) => ({ name: "moves/symbolist/" + f + ".js", text: rd(path.join(FAM, f + ".js")) }));
const BASE = { partyFoot: 0.97, seed: 1129, totalTimeoutMs: 20000 };
const SCRIPTS = {
  FX: { key: "inscribe", name: "Symbolist · FX", set: fx, cfg: { ...BASE, skip: { inscribe: [0], truth: [1] } } },
  CAM: { key: "w_rebirth2", name: "Symbolist · FX (camera)", set: cam, cfg: { ...BASE, camera: true, casterPoses: { ko: "sprite_ko" }, targetPoses: { ko: "sprite_ko" } } },
};
const out = {};
for (const [id, s] of Object.entries(SCRIPTS)) {
  const want = new Set(Object.values(s.set.variantClips).flat());
  const r = GB.buildScript({ key: s.key, name: s.name, files, assets: { clips: Object.fromEntries(Object.entries(CLIPS).filter(([k]) => want.has(k))), sfx }, cfg: { ...s.cfg, variantClips: s.set.variantClips }, playOpts: { byVariant: s.set.byVariant, variantTune: s.set.variantTune }, timeout: 20000 });
  if (!r.ok) { console.error(id, r.errors); process.exit(1); }
  console.log(id, (r.chars / 1024).toFixed(0) + " KB", Object.keys(s.set.byVariant).length + " variants", want.size + " clips", r.warnings.join("; "));
  out[id] = r;
}
const ENGINE = /MOVE_ENGINE_VERSION = "([^"]+)"/.exec(rd(path.join(ROOT, "shared", "core.js")))[1];
fs.writeFileSync(OUT, ["// GENERATED by tools/move-engine/build/symbolist-anims.js — do not edit by hand.", "// The approved Symbolist mockup moves run unchanged on the game runtime (tools/move-engine/moves/symbolist).",
  "export const ENGINE_VERSION = " + JSON.stringify(ENGINE) + ";", ...Object.entries(out).map(([id, r]) => "export const " + id + "_SCRIPT = " + JSON.stringify(r.encoded) + ";"), ""].join("\n"));
fs.writeFileSync(path.join(ROOT, "out", "symbolist-forge-files.json"), JSON.stringify({ clips: FILES, icons: Object.fromEntries(ALL.map((k) => ["sym_" + k + ".png", path.join(PXOUT, "symbols", k + ".png")])) }, null, 1));
console.log("wrote", OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + " KB;", Object.keys(FILES).length, "clip files for Forge");
