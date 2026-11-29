"use strict";
// The Symbolist animation mockup: moves/symbolist (head.js + symbols.js), the page's own parts (page/), the HUD replica of the
// Sonic Katar page, the game's drawer-views.js bundled as is, the move-engine mockup host, the review kit. Assets are files
// next to the page (assets/…), or inlined as data: URIs with --inline (one file, under the 16 MB page limit: the published page).   node tools/move-engine/moves/symbolist/page.js [out.html] [--publish --version v1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const SONIC = path.join(ANIM, "Sonic Katar/src/assets");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const BD = path.join(ME.ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "battle-director");
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const SB = "Sound/Soundboard/";
const SFX = { book1: SB + "Book1.ogg", liquid: SB + "Liquid.ogg", twine: SB + "Twine.ogg", water2: SB + "Water2.ogg", splash: SB + "Splash.ogg", water5: SB + "Water5.ogg", sewater: SB + "SE_WATER.wav", hammer: SB + "Hammer.ogg",
  magic1: SB + "Magic1.ogg", skill2: SB + "Skill2.ogg", skill1: SB + "Skill1.ogg", bell3: SB + "Bell3.ogg", starlight: SB + "Starlight.ogg", manto: SB + "SE_manto.wav", wind7: SB + "Wind7.ogg", swingf: SB + "SE_SWINGF.wav", jump1: SB + "Jump1.ogg",
  key: SB + "Key.ogg", shot1: SB + "Shot1.ogg", evade: SB + "Evasion1.ogg", sword2: SB + "Sword2.ogg", move1: SB + "Move1.ogg", slashL: SB + "SE_BTL_HitSlashL.ogg", crack: SB + "Break.ogg", raise1: SB + "Raise1.ogg", saint3: SB + "Saint3.ogg", powerup: SB + "Powerup.ogg",
  down: SB + "Down1.ogg", coin: SB + "Coin.ogg", flower: "Sound/Flower.ogg", guard: SB + "SE_GUARDC.wav", cursor: SB + "Cursor1.ogg", decide: SB + "Decision1.ogg" };

function assetFiles(round = 1) {
  // round 2 leaves out what only round 1 plays (painting, stamping); round 1 leaves out the element-tinted and round-2 strokes
  const R2 = /^pxfx_sym_(?!draw_|stamp_)/, R1 = /^pxfx_sym_((draw|stamp)_[a-z]+$|(pulse|break)_(truth|forbiddance|metamorphosis|rebirth)$|swing_(azure|vermilion|violet|gold|indigo|pearl|slate|rose|teal|verdant|orange)$|(enso_azure|cross_vermilion|wash_violet|bloom_gold)$)/;
  const f = {};
  const add = (name, src) => { if (!fs.existsSync(src)) throw new Error("missing asset " + src); f["assets/" + name] = src; return "assets/" + name; };
  const m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} }, sk = JSON.parse(rd(path.join(SONIC, "meta.json")));
  m.sprites.tg_bg = add("valley001.webp", path.join(SONIC, "valley001.webp")); m.sprites.tg_depth = add("valley001_depth.webp", path.join(SONIC, "valley001_depth.webp"));
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = add("spr_" + id + ".webm", path.join(SONIC, "spr_" + id + ".webm")); m.sprites["pose_" + id + "_hurt"] = add("spr_" + id + "_hurt.webm", path.join(SONIC, "spr_" + id + "_hurt.webm"));
    m.sprites["portrait_" + id] = add("portrait_" + id + ".webp", path.join(SONIC, "portrait_" + id + ".webp")); }
  if (round === 2) m.sprites.pose_blanche_ko = add("spr_pose_blanche_ko.webm", path.join(ANIM, "Deva/src/assets/spr_pose_blanche_ko.webm"));
  m.sprites.orc = m.sprites.orcB = add("orc.webm", path.join(SONIC, "orc.webm"));
  for (const k of ["001_hit_physical", "006_slash_physical", "051_powerup_1"]) m.clips[k] = { ...sk.clips[k], src: add(k + ".webm", path.join(SONIC, sk.clips[k].src)) };
  for (const k of fs.readdirSync(path.join(PXOUT, "symbols"))) m.sprites["sym_" + k.replace(".png", "")] = add("sym_" + k, path.join(PXOUT, "symbols", k));
  for (const d of fs.readdirSync(PXOUT).filter((d) => (round === 2 ? R2 : R1).test(d) && fs.existsSync(path.join(PXOUT, d, "clip.json")))) {
    const cj = JSON.parse(rd(path.join(PXOUT, d, "clip.json")));
    for (const L of Object.keys(cj.layers)) m.clips["px_" + d.slice(5) + "_" + L] = { src: add(cj.layers[L].file, path.join(PXOUT, d, cj.layers[L].file)), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, impact: cj.impactMs, pos: "feet" }; }
  for (const [k, rel] of Object.entries(SFX)) { m.sfx[k] = add("sfx_" + k + path.extname(rel), path.join(MIRROR, rel)); m.sfxSrc[k] = rel; }
  return { meta: m, files: f };
}

// the game's drawer-views.js, bundled as is: imports → page stubs, exports dropped
function drawerViews() {
  const src = rd(path.join(BD, "drawer-views.js")).replace(/^import [^\n]*\n/gm, "").replace(/^export (async )?function/gm, "$1function").replace(/^export const/gm, "const");
  if (/^\s*(import|export)\s/m.test(src)) throw new Error("drawer-views still has module syntax");
  const names = ["pickDocked", "setPlateCard", "ensureDrawerStyles"];
  return "const { " + names.join(", ") + " } = (() => { const log = () => {}, warn = console.warn, Hooks = { callAll() {} }, playUiHoverSfx = () => sfx(\"cursor\", .25), playUiClickSfx = () => sfx(\"decide\", .3), hasOverflow = () => false, overflowGradient = () => \"none\";\n" + src + "\nreturn { " + names.join(", ") + " }; })();";
}

const MIME = { webm: "video/webm", webp: "image/webp", png: "image/png", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg" };
function build({ out, version = "test", publish = false, inline = false, round = 1 } = {}) {
  const KITB = require(path.join(ANIM, "mockup-kit/kit-build.js"));
  let head = ME.pageHead();
  const rep = (a, b) => { if (typeof a === "string" ? !head.includes(a) : !a.test(head)) throw new Error("miss " + String(a).slice(0, 70)); head = head.replace(a, b); };
  rep("<title>Nox Legion Actions</title>", publish ? round === 2 ? "<title>Symbolist Animations Round 2</title>" : "<title>Symbolist Animations</title>" : "<title>Symbolist Animations (test)</title>");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Battle Director · class animations · Symbolist · mockup ${version}</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Symbolist · Painted Symbols" + (round === 2 ? " · Round 2" : "") + "</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, round === 2 ? `<p>The other 15 symbols at work, each in its short moment, and the class and Heroic Skills. Approve each entry, write a note, pause anywhere to comment on that moment, drag any slider, then press Send feedback.</p>` : `<p>Zarg's new class. Placing a symbol, his four symbols at work, the mark a bearer carries, the break, all 19 glyphs, and the picker flow. Approve each entry, write a note, pause anywhere to comment on that moment, drag any slider, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "Valley_Battlemap001 · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`, `<p class="muted" style="margin:0">Damage and MP numbers, the namecard and the plate are the game's own look. The animations themselves draw no text.</p>`);
  rep(/\.num \{[^\n]*\}\n\.num\.heal \{[^\n]*\}\n/, "");
  const sonicCss = rd(path.join(__dirname, "..", "sonic-katar", "page", "page.css")); const cut = sonicCss.indexOf("/* ── the trigger gauge"); if (cut < 0) throw new Error("sonic page.css section");
  rep("</style>", ME.css(["hud", "dn", "hpbar", "namecard"]) + "\n" + sonicCss.slice(0, cut) + rd(path.join(PAGE, "page.css")) + "\n</style>");
  const { meta, files } = assetFiles(round);
  if (inline) { const uri = (pub) => "data:" + MIME[path.extname(pub).slice(1).toLowerCase()] + ";base64," + fs.readFileSync(files[pub]).toString("base64");
    for (const k of Object.keys(meta.sprites)) meta.sprites[k] = uri(meta.sprites[k]); for (const c of Object.values(meta.clips)) c.src = uri(c.src); for (const k of Object.keys(meta.sfx)) meta.sfx[k] = uri(meta.sfx[k]); }
  const stage = ME.stageScript({ preset: ME.PRESETS.valley001, actors: { ...ME.PARTY_LINE, orc: { cx: 400, cy: 300, sc: 1.84, kind: "enemy" }, orcB: { cx: 660, cy: 500, sc: 1.84, kind: "enemy" } }, seed: 1129, roles: "{ caster: () => ACT.zarg, target: (i = 0) => [ACT.orc, ACT.orcB][i] }" });
  const parts = [ME.engine(), ME.common(), rd(path.join(__dirname, "..", "sonic-katar", "page", "part-hud.js")), "function gaugeMount() {}\nfunction gaugeClose() {}", ME.fxMelee(), ME.moves(), ME.family("symbolist", "head"), ME.family("symbolist", round === 2 ? "symbols2" : "symbols"), ...(round === 2 ? [ME.family("symbolist", "symbols2-drama")] : []),
    drawerViews(), "const PAGE_ROUND = " + round + ";", rd(path.join(PAGE, "part-page.js")), rd(path.join(PAGE, "part-ui.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "symbolist-anim" + (round === 2 ? "-r2" : ""), version } : { page: "symbolist-anim-me", version: "me-test" });
  const html = head + "\n" + rd(path.join(PAGE, round === 2 ? "page-lower2.html" : "page-lower.html")) + "\n<script>\nwindow.META = " + JSON.stringify(meta) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const outDir = path.dirname(out);
  if (!inline) for (const [pub, src] of Object.entries(files)) { const dst = path.join(outDir, pub); fs.mkdirSync(path.dirname(dst), { recursive: true }); if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs) fs.copyFileSync(src, dst); }
  return { out, files: Object.keys(files), bytes: Object.values(files).reduce((a, s) => a + fs.statSync(s).size, 0) };
}
function gameCheck() { const GB = require("../../build/game-build.js"); return GB.checkMoveSource(["head", "symbols"].map((f) => path.join(__dirname, f + ".js"))); }
module.exports = { build, gameCheck, SFX };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(ME.ROOT, "out", "symbolist", "symbolist-anim.html");
  const r = build({ out, publish: pub, inline: a.includes("--inline"), round: a.includes("--r2") ? 2 : 1, version: vi >= 0 ? a[vi + 1] : pub ? "v1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e3).toFixed(0) + " KB +", r.files.length, "files", (r.bytes / 1e6).toFixed(1) + " MB");
  if (a.includes("--game")) console.log(JSON.stringify(gameCheck(), null, 1).slice(0, 2000));
}
