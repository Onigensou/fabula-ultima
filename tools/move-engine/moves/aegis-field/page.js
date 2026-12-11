"use strict";
// Aegis Field (Shield of Egis spell) animation mockup: moves/aegis-field, on top of moves/core-martial (head + takeover helpers),
// the Sonic Katar HUD replica and the review kit. One file, every asset inlined as data: URIs.
//   node moves/aegis-field/page.js [out.html] [--publish --version v1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const SONIC = path.join(ANIM, "Sonic Katar/src/assets");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const AEG = path.join(ANIM, "Aegis Field/src");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const MIME = { webm: "video/webm", webp: "image/webp", png: "image/png", gif: "image/gif", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg" };
const uri = (f) => "data:" + MIME[path.extname(f).slice(1).toLowerCase()] + ";base64," + fs.readFileSync(f).toString("base64");

const SB = "Sound/Soundboard/";
const SFX = { magic1: SB + "Magic1.ogg", magic4: SB + "Magic4.ogg", up2: SB + "Up2.ogg", saint1: SB + "Saint1.ogg", saint2: SB + "Saint2.ogg", flash2: SB + "Flash2.ogg",
  bell1: SB + "Bell1.ogg", starlight: SB + "Starlight.ogg", powerup: SB + "Powerup.ogg", reflection: SB + "Reflection.ogg", heal2: SB + "Heal2.ogg", item3: SB + "Item3.ogg", wind4: SB + "Wind4.ogg", saint3: SB + "Saint3.ogg", saint5: SB + "Saint5.ogg", up3: SB + "Up3.ogg", up4: SB + "Up4.ogg", bell2: SB + "Bell2.ogg", magic3: SB + "Magic3.ogg",
  // the HUD replica and shared helpers reach for these
  cursor: SB + "Cursor1.ogg", decide: SB + "Decision1.ogg" };
const ICONS = { i_aegis: "Item Icon/Bradium Shield.gif" };
const PX = ["aeg_circle", "aeg_pillar", "aeg_godrays", "aeg_feathers_a", "aeg_feathers_b", "aeg_featherburst", "aeg_shield"];
const CLIPS = ["051_powerup_1"];

function meta() {
  const m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} }, sk = JSON.parse(rd(path.join(SONIC, "meta.json")));
  m.sprites.tg_bg = uri(path.join(SONIC, "valley001.webp")); m.sprites.tg_depth = uri(path.join(SONIC, "valley001_depth.webp"));
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = uri(path.join(SONIC, "spr_" + id + ".webm")); m.sprites["pose_" + id + "_hurt"] = uri(path.join(SONIC, "spr_" + id + "_hurt.webm"));
    m.sprites["portrait_" + id] = uri(path.join(SONIC, "portrait_" + id + ".webp")); }
  m.sprites.orc = m.sprites.orcB = m.sprites.orcC = uri(path.join(SONIC, "orc.webm"));
  for (const [k, rel] of Object.entries(ICONS)) m.sprites[k] = uri(path.join(MIRROR, rel));
  m.sprites.icon = m.sprites.i_aegis;
  m.sprites.aeg_sigil = uri(path.join(AEG, "sigil_r1_alpha.webp"));
  m.sprites.aeg_guardian = uri(path.join(AEG, "guardian_r1.webp"));
  for (const k of CLIPS) { if (!sk.clips[k]) throw new Error("clip " + k); m.clips[k] = { ...sk.clips[k], src: uri(path.join(SONIC, sk.clips[k].src)) }; }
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
  rep("<title>Nox Legion Actions</title>", "<title>Aegis Field Animation</title>\n<meta name=\"claude:search\" content=\"A playable mockup of a fantasy RPG spell animation on a pixel-art battle stage: a sigil of light spreads across the battlefield floor, feathers fall, and a golden ward settles on every combatant. Play it, scrub beats, tune sliders and leave review notes and comments.\">");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Shield of Egis · spell · mockup ${version}</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Aegis Field</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, `<p>Round 2: the move you liked is kept, and a colossal shield guardian now descends into it like a summon, then flares to ward every creature. Approve it, write a note, pause anywhere to comment, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "Valley_Battlemap001 · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`, `<p class="muted" style="margin:0">The HUD is the game's own look. The animation draws no text.</p>`);
  rep(/\.num \{[^\n]*\}\n\.num\.heal \{[^\n]*\}\n/, "");
  const css = rd(path.join(__dirname, "..", "sonic-katar", "page", "page.css")), cut = css.indexOf("/* ── the trigger gauge"); if (cut < 0) throw new Error("page.css");
  rep("</style>", ME.css(["hud", "dn", "hpbar", "namecard"]) + "\n" + css.slice(0, cut) + "\n</style>");
  const { m } = meta();
  const foe = { sc: 1.84, kind: "enemy" };
  const stage = ME.stageScript({ preset: ME.PRESETS.valley001, actors: { ...ME.PARTY_LINE, orc: { cx: 470, cy: 250, ...foe }, orcB: { cx: 380, cy: 380, ...foe }, orcC: { cx: 520, cy: 500, ...foe } }, seed: 1211,
    roles: "{ caster: () => ACT[WIELD], target: (i = 0) => [ACT.hina, ACT.zarg, ACT.keren, ACT.blanche, ACT.orc, ACT.orcB, ACT.orcC][i] || null }" });
  const parts = [ME.engine(), ME.common(), rd(path.join(__dirname, "..", "sonic-katar", "page", "part-hud.js")), ME.fxMelee(), ME.moves(), ME.family("core-martial", "head"), ME.family("core-martial", "takeover"), ME.family("aegis-field", "moves"), rd(path.join(PAGE, "part-ui.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "aegis-field-anim", version } : { page: "aegis-field-anim-me", version: "me-test" });
  const html = "<!DOCTYPE html>\n" + head + "\n" + rd(path.join(PAGE, "page-lower.html")) + "\n<script>\nwindow.META = " + JSON.stringify(m) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return { out };
}
module.exports = { build, SFX, ICONS };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(ME.ROOT, "out", "aegis-field", "aegis-field-anim.html");
  const r = build({ out, publish: pub, version: vi >= 0 ? a[vi + 1] : pub ? "v1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e6).toFixed(2) + " MB");
}
