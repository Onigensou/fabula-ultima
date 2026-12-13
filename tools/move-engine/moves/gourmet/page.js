"use strict";
// Gourmet class action animations mockup: moves/gourmet, on top of moves/core-martial (head helpers),
// the Sonic Katar HUD replica and the review kit. One file, every asset inlined as data: URIs.
//   node moves/gourmet/page.js [out.html] [--publish --version r1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const SONIC = path.join(ANIM, "Sonic Katar/src/assets");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const MIME = { webm: "video/webm", webp: "image/webp", png: "image/png", gif: "image/gif", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg" };
const uri = (f) => "data:" + MIME[path.extname(f).slice(1).toLowerCase()] + ";base64," + fs.readFileSync(f).toString("base64");

const SB = "Sound/Soundboard/";
const SFX = Object.fromEntries([["fire1", "Fire1"], ["equip2", "Equip2"], ["wind4", "Wind4"], 
  ["item1", "Item1"], ["item3", "Item3"], ["heal1", "Heal1"], ["recovery", "Recovery"], ["saint1", "Saint1"], ["saint2", "Saint2"], ["saint3", "Saint3"], ["saint5", "Saint5"], ["water1", "Water1"],
  ["blow3", "Blow3"], ["slash1", "Slash1"], ["sword2", "Sword2"], ["flash2", "Flash2"], ["magic2", "Magic2"], ["up1", "Up1"], ["darkness2", "Darkness2"], ["darkness3", "Darkness3"], ["powerup", "Powerup"],
  ["jump1", "Jump1"], ["cursor", "Cursor1"], ["decide", "Decision1"]].map(([k, f]) => [k, SB + f + ".ogg"]));
Object.assign(SFX, { jelly: "Sound/BattleCursor_2.wav", flower: "Sound/Flower.ogg", success1: "Sound/Success_1.wav", success3: "Sound/success_3.wav", success4: "Sound/success_4.wav", bell3: "Sound/Soundboard/Bell3.ogg" });
const FOOD = "Item Icon/Food/";
const ICONS = {
  ing_bitter: FOOD + "Ingredient/turnip_gph.webp", ing_salty: FOOD + "Ingredient/cheese_gph.webp", ing_sour: FOOD + "Ingredient/cucumber_gph.webp",
  ing_sweet: FOOD + "Ingredient/cabbage_gph.webp", ing_umami: FOOD + "Ingredient/bean-paste_gph.webp",
  dish_greens: FOOD + "Genshin/Item_Jade_Parcels.webp", dish_stew: FOOD + "Genshin/Item_Cream_Stew.webp", dish_pickle: FOOD + "Genshin/Item_Bamboo_Shoot_Soup.webp",
  dish_crab: FOOD + "Genshin/Item_Golden_Crab.webp", dish_house: FOOD + "Genshin/Item_Adeptus%27_Temptation.webp",
};
const PX = ["gm_steam", "gm_heal", "gm_mp", "gm_buff", "gm_cure", "gm_splat", "gm_glint", "gm_sun", "gm_bloom", "bb_slash", "dark_eruption"];
const CLIPS = ["051_powerup_1", "054_powerdown_1"];
const MV = { "041_heal_one_1": { w: 546, h: 548, ax: .5, ay: .6, dur: 1400, impact: 300, pos: "feet" }, "045_cure_one_1": { w: 700, h: 754, ax: .5, ay: .6, dur: 1134, impact: 300, pos: "feet" } };

function meta() {
  const m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} }, sk = JSON.parse(rd(path.join(SONIC, "meta.json")));
  m.sprites.tg_bg = uri(path.join(SONIC, "valley001.webp")); m.sprites.tg_depth = uri(path.join(SONIC, "valley001_depth.webp"));
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = uri(path.join(SONIC, "spr_" + id + ".webm")); m.sprites["pose_" + id + "_hurt"] = uri(path.join(SONIC, "spr_" + id + "_hurt.webm"));
    m.sprites["portrait_" + id] = uri(path.join(SONIC, "portrait_" + id + ".webp")); }
  m.sprites.portrait_cook = m.sprites.portrait_blanche;
  for (const id of ["hina", "zarg", "keren", "blanche"]) m.sprites["cutin_" + id] = m.sprites["portrait_" + id];
  m.sprites.orc = m.sprites.orcB = m.sprites.orcC = uri(path.join(SONIC, "orc.webm"));
  for (const [k, rel] of Object.entries(ICONS)) m.sprites[k] = uri(path.join(MIRROR, rel));
  const SK_ICON = (n) => path.join(__dirname, "icons", n);
  for (const [k, f] of [["i_cooking", "cooking.png"], ["i_knife", "knife.png"], ["i_love", "love.png"], ["i_ayce", "ayce.png"], ["i_spec", "specialty.png"]]) m.sprites[k] = uri(SK_ICON(f));
  m.sprites.icon = m.sprites.icon_gb = m.sprites.i_cooking;
  for (const k of CLIPS) { if (!sk.clips[k]) throw new Error("clip " + k); m.clips[k] = { ...sk.clips[k], src: uri(path.join(SONIC, sk.clips[k].src)) }; }
  for (const [k, c] of Object.entries(MV)) m.clips[k] = { ...c, src: uri(path.join(MIRROR, "Animation/RPG Maker MV", k + ".webm")) };
  for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
    for (const L of Object.keys(cj.layers)) m.clips["px_" + d + "_" + L] = { src: uri(path.join(dir, cj.layers[L].file)), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, impact: cj.impactMs, pos: "feet" }; }
  for (const [k, rel] of Object.entries(SFX)) { m.sfx[k] = uri(path.join(MIRROR, rel)); m.sfxSrc[k] = rel; }
  for (const [k, f] of [["shing", "sfx_shing.mp3"], ["dash", "sfx_dash.wav"]]) { m.sfx[k] = uri(path.join(SONIC, f)); m.sfxSrc[k] = (sk.sfxSrc && sk.sfxSrc[k]) || f; }
  return { m };
}

function build({ out, version = "test", publish = false } = {}) {
  const KITB = require(path.join(ANIM, "mockup-kit/kit-build.js"));
  let head = ME.pageHead();
  const rep = (a, b) => { if (typeof a === "string" ? !head.includes(a) : !a.test(head)) throw new Error("miss " + String(a).slice(0, 70)); head = head.replace(a, () => b); };
  rep("<title>Nox Legion Actions</title>", "<title>Gourmet Animations</title>\n<meta name=\"claude:search\" content=\"A playable mockup of a fantasy RPG cook's battle animations on a pixel-art battle stage: ingredients drop into a skillet, a toss in steam, the dish flies to an ally who eats it. Play each move, scrub beats, tune sliders and leave review notes.\">");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Gourmet · class animations · mockup ${version}</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Gourmet</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, `<p>Round 1: the six battle animations from the approved plan, built on the game's own battle stage, ingredient and food icons, sounds and effect beats. Approve each one, write a note, pause anywhere to comment, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "Valley_Battlemap001 · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`, `<p class="muted" style="margin:0">Heal, MP and damage numbers are the game's own look. The animations draw no text.</p>`);
  const css = rd(path.join(__dirname, "..", "sonic-katar", "page", "page.css")), cut = css.indexOf("/* ── the trigger gauge"); if (cut < 0) throw new Error("page.css");
  rep("</style>", ME.css(["hud", "dn", "hpbar", "namecard"]) + "\n" + css.slice(0, cut) + "\n</style>");
  const { m } = meta();
  const stage = ME.stageScript({ preset: ME.PRESETS.valley001, actors: { ...ME.PARTY_LINE, orc: { cx: 470, cy: 330, sc: 1.84, kind: "enemy" } }, seed: 1213,
    roles: "{ caster: () => ACT[WIELD], target: (i = 0) => [ACT.orc][i] || null }" });
  const parts = [ME.engine(), ME.common(), rd(path.join(__dirname, "..", "sonic-katar", "page", "part-hud.js")), ME.fxMelee(), ME.moves(), ME.family("core-martial", "head"), ME.family("gourmet", "moves"), rd(path.join(PAGE, "part-ui.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "gourmet-anim", version } : { page: "gourmet-anim-me", version: "me-test" });
  const html = "<!DOCTYPE html>\n" + head + "\n" + rd(path.join(PAGE, "page-lower.html")) + "\n<script>\nwindow.META = " + JSON.stringify(m) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return { out };
}
module.exports = { build, SFX, ICONS };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(ME.ROOT, "out", "gourmet", "gourmet-anim.html");
  const r = build({ out, publish: pub, version: vi >= 0 ? a[vi + 1] : pub ? "r1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e6).toFixed(2) + " MB");
}
