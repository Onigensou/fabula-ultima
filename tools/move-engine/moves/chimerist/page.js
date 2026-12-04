"use strict";
// Core book skills wave 3 mockup (Volcano, Comet, Magic Guard, Predictable!, Iron Forest, Mathemagic, Triple Slash): moves/core-wave3,
// on top of moves/core-heroic and
// moves/core-martial (head + takeover: weapon looks, Counterattack), page stand-ins, the Sonic Katar HUD replica, the review kit.
// One file, every asset inlined as data: URIs.   node moves/core-wave3/page.js [out.html] [--publish --version v1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");

const ANIM = "E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation";
const SONIC = path.join(ANIM, "Sonic Katar/src/assets");
const PXOUT = path.join(ANIM, "pixelfx/foundry/out");
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
const PAGE = path.join(__dirname, "page");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const MIME = { webm: "video/webm", webp: "image/webp", png: "image/png", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg" };
const uri = (f) => "data:" + MIME[path.extname(f).slice(1).toLowerCase()] + ";base64," + fs.readFileSync(f).toString("base64");

const SB = "Sound/Soundboard/";
const SFX = { thunder: SB + "Thunder3.ogg", monster: SB + "Growl.ogg", poison: SB + "Poison.ogg", saint5: SB + "Saint5.ogg", bell3: SB + "Bell3.ogg", guard: SB + "SE_GUARDC.wav", evade: SB + "Evasion1.ogg", parry: SB + "Parry.ogg", wind7: SB + "Wind7.ogg", wind4: SB + "Wind4.ogg", swingd: SB + "SE_SWINGD.wav", swingf: SB + "SE_SWINGF.wav",
  blowL: SB + "SE_BTL_HitBlowL.ogg", blowS: SB + "SE_BTL_HitBlowS.ogg", earth1: SB + "Earth1.ogg", stare: SB + "Stare.ogg", magic1: SB + "Magic1.ogg", down1: SB + "Down1.ogg", down2: SB + "Down2.ogg", absorb1: SB + "Absorb1.ogg",
  darkness1: SB + "Darkness1.ogg", darkness3: SB + "Darkness3.ogg", darkness5: SB + "Darkness5.ogg", bell1: SB + "Bell1.ogg", saint1: SB + "Saint1.ogg", saint2: SB + "Saint2.ogg", up2: SB + "Up2.ogg", fire2: SB + "Fire2.ogg", heal2: SB + "Heal2.ogg", fire1: SB + "Fire1.ogg", fire3: SB + "Fire3.ogg", magic2: SB + "Magic2.ogg", magic3: SB + "Magic3.ogg", magic4: SB + "Magic4.ogg", explosion1: SB + "Explosion1.ogg", explosion2: SB + "Explosion2.ogg", earth2: SB + "Earth2.ogg", earth3: SB + "Earth3.ogg", darkness2: SB + "Darkness2.ogg", cancel2: SB + "Cancel2.ogg", buzzer: SB + "Buzzer1.ogg",
  crash: SB + "Crash.ogg", crack: SB + "Break.ogg", crossbow: SB + "Crossbow.ogg", sword2: SB + "Sword2.ogg", sword4: SB + "Sword4.ogg", sword5: SB + "Sword5.ogg", slashL: SB + "SE_BTL_HitSlashL.ogg",
  wslash: SB + "SE_BTL_HitSlashS.ogg", wblowm: SB + "SE_BTL_HitBlowM.ogg", wpierce: "Sound/Hit_Piercing.wav", wswing: SB + "SE_SWINGA.wav", gunshot: "Sound/GunshotA.ogg", key: SB + "Key.ogg", flash2: SB + "Flash2.ogg", cursor: SB + "Cursor1.ogg", decide: SB + "Decision1.ogg", powerup: SB + "Powerup.ogg", jump1: SB + "Jump1.ogg" };
const ICON = "Skill Icon/Elsword/", XIV = "Skill Icon/FFXIVIcons Battle(PvE)/";
const BLU = XIV + "BLU/";
const ICONS = { i_mimic: BLU + "condensed_libra.png", i_breath: BLU + "flame_thrower.png", i_stinger: BLU + "high_voltage.png", i_consume: BLU + "blood_drain.png", i_patho: BLU + "bad_breath.png", i_rule: BLU + "peculiar_light.png", i_counter: ICON + "Els/LordKnightSkill6.png", i_bladestorm: ICON + "Els/SwordBlasting2.png", i_bone: ICON + "Els/LordKnightSkill2.png", i_breach: ICON + "Els/SwordKnightSkill5.png",
  i_crossfire: ICON + "Rena/RenaSkill1.png", i_hawkeye: ICON + "Rena/GrandArcherPassive1.png", i_tempest: ICON + "Els/MaelstromRage.png",
  i_heartbreaker: XIV + "03_DRK/Comeuppance.png", i_fleeting: XIV + "10_SAM/fuko.png", i_disarm: XIV + "05_SCH/indomitability.png", i_withstand: "Item Icon/glove.png", i_volcano: ICON + "Aisha/PluviaAureaStage3.png", i_comet: ICON + "Aisha/VoidPrincessSkill4.png", i_magicguard: XIV + "14_SMN/radiant_shield.png", i_predictable: ICON + "Aisha/MysticAlchemistTSkill1.png", i_ironforest: XIV + "01_PLD/Blade_of_Honor.png", i_mathemagic: XIV + "SGE/panhaima.png", i_tripleslash: XIV + "GNB/keen_edge.png",
  i_barrage: "Skill Icon/FFXIVIcons Battle(PvE)/11_BRD/barrage.png", i_warning: "Skill Icon/FFXIVIcons Battle(PvE)/11_BRD/bloodletter.png" };
const PX = [];
const CLIPS = ["001_hit_physical", "006_slash_physical", "011_pierce_physical", "051_powerup_1", "054_powerdown_1", "gg_burst_anim02", "gg_spark_anim01"];

function meta() {
  const m = { sprites: {}, clips: {}, sfx: {}, sfxSrc: {} }, sk = JSON.parse(rd(path.join(SONIC, "meta.json")));
  m.sprites.tg_bg = uri(path.join(SONIC, "valley001.webp")); m.sprites.tg_depth = uri(path.join(SONIC, "valley001_depth.webp"));
  for (const id of ["hina", "zarg", "keren", "blanche"]) { m.sprites[id] = uri(path.join(SONIC, "spr_" + id + ".webm")); m.sprites["pose_" + id + "_hurt"] = uri(path.join(SONIC, "spr_" + id + "_hurt.webm"));
    m.sprites["portrait_" + id] = uri(path.join(SONIC, "portrait_" + id + ".webp")); }
  m.sprites.orc = m.sprites.orcB = uri(path.join(SONIC, "orc.webm"));
  // the real monsters: their world token art, and the JB2A clips their own animations play (Flame Breath, Volt Stinger)
  m.sprites.hound = m.sprites.houndB = uri(path.join(MIRROR, "Beastiary/Hellhound_Standard.png")); m.sprites.ray = uri(path.join(MIRROR, "Beastiary/Mana Ray_Standard.png"));
  const JB = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/modules/JB2A_DnD5e/Library/";
  m.clips.jb_cone_fire = { src: uri(JB + "Generic/Template/Cone/Breath_Weapon/BreathWeapon_Fire01_Regular_Orange_30ft_Cone_Burst_600x600.webm"), w: 600, h: 600, dur: 8500, ax: 0, ay: .5, impact: 3300, pos: "center" };
  m.clips.jb_bolt_blue = { src: uri(JB + "3rd_Level/Lightning_Bolt/LightningBolt_01_Regular_Blue_4000x200.webm"), w: 4000, h: 200, dur: 2000, ax: 0, ay: .5, impact: 300, pos: "center" };
  const missing = [];
  for (const [k, rel] of Object.entries(ICONS)) { const p = path.join(MIRROR, rel); if (fs.existsSync(p)) m.sprites[k] = uri(p); else { missing.push(rel); m.sprites[k] = uri(path.join(SONIC, "icon_sonicblow.png")); } }
  m.sprites.icon = m.sprites.i_mimic;
  for (const k of CLIPS) { if (!sk.clips[k]) throw new Error("clip " + k); m.clips[k] = { ...sk.clips[k], src: uri(path.join(SONIC, sk.clips[k].src)) }; }
  { const e = JSON.parse(rd(path.join(ANIM, "RPG Maker MV/manifest.json"))).effects["111_shoot_normal"]; m.clips["111_shoot_normal"] = { src: uri(path.join(ANIM, "RPG Maker MV", e.file)), w: e.width, h: e.height, dur: e.durationMs, ax: e.anchor.x, ay: e.anchor.y, impact: e.impactMs, pos: e.position }; }
  for (const d of PX) { const dir = path.join(PXOUT, "pxfx_" + d), cj = JSON.parse(rd(path.join(dir, "clip.json")));
    for (const L of Object.keys(cj.layers)) m.clips["px_" + d + "_" + L] = { src: uri(path.join(dir, cj.layers[L].file)), w: cj.width, h: cj.height, dur: cj.durationMs, ax: cj.anchor.x, ay: cj.anchor.y, impact: cj.impactMs, pos: "feet" }; }
  for (const [k, rel] of Object.entries(SFX)) { m.sfx[k] = uri(path.join(MIRROR, rel)); m.sfxSrc[k] = rel; }
  for (const [k, f] of [["shing", "sfx_shing.mp3"], ["dash", "sfx_dash.wav"]]) { m.sfx[k] = uri(path.join(SONIC, f)); m.sfxSrc[k] = (sk.sfxSrc && sk.sfxSrc[k]) || f; }
  return { m, missing };
}

// the game's drawer-views.js, bundled as is (as on the Symbolist page): imports -> page stubs, exports dropped
const BD = path.join(ME.ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "battle-director");
function drawerViews() {
  const src = rd(path.join(BD, "drawer-views.js")).replace(/^import [^\n]*\n/gm, "").replace(/^export (async )?function/gm, "$1function").replace(/^export const/gm, "const");
  if (/^\s*(import|export)\s/m.test(src)) throw new Error("drawer-views still has module syntax");
  const names = ["pickDocked", "setPlateCard", "ensureDrawerStyles", "footerHTML"];
  return "const { " + names.join(", ") + " } = (() => { const log = () => {}, warn = console.warn, Hooks = { callAll() {} }, playUiHoverSfx = () => sfx(\"cursor\", .25), playUiClickSfx = () => sfx(\"decide\", .3), hasOverflow = () => false, overflowGradient = () => \"none\";\n" + src + "\nreturn { " + names.join(", ") + " }; })();";
}

// the game's System Message panel (shared/system-message.js + its rules), bundled as is: imports dropped, Foundry stubbed
function systemMessage() {
  const SH = path.join(BD, "..", "shared");
  const strip = (f) => rd(path.join(SH, f)).replace(/^import [^\n]*\n/gm, "").replace(/^export (async )?function/gm, "$1function").replace(/^export const/gm, "const");
  const src = strip("system-message-rules.js") + "\n" + strip("system-message.js");
  if (/^\s*(import|export)\s/m.test(src)) throw new Error("system-message still has module syntax");
  return "(() => { const Hooks = { once() {}, on() {} }, game = {};\n" + src + "\n})();";
}

function build({ out, version = "test", publish = false } = {}) {
  const KITB = require(path.join(ANIM, "mockup-kit/kit-build.js"));
  let head = ME.pageHead();
  const rep = (a, b) => { if (typeof a === "string" ? !head.includes(a) : !a.test(head)) throw new Error("miss " + String(a).slice(0, 70)); head = head.replace(a, () => b); };
  rep("<title>Nox Legion Actions</title>", "<title>Chimerist · Spell Mimic</title>");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Chimerist class · animation + gameplay · mockup ${version}</div>`);
  rep("<h1>Nox Legion Actions</h1>", "<h1>Chimerist · Spell Mimic</h1>");
  rep(/<p>Every active move[^]*?<\/p>/, `<p>Round 2: the Spell Mimic prompt now lives in Keren's plate drawer, with the INS + WLP learning check, the guard and no lost chances (Rule 3), the Learnable flag (Rule 2) and the elite change (Rule 6). Start with the first entry: it plays from Keren's view, and its options switch the roll, the DL, Not now and the guard. Keren as the Chimerist (she has the class), a Hellhound and a Mana Ray from our world. Four animations: learning a spell, casting what you learned (a chimeric echo, then the monster's own animation from Keren), Consume and Pathogenesis. Then nine rules to decide, starting with the balance fix (Mimic Tiers) and the Forget me Nut refunds. Under the stage: the Grimoire sandbox on our real monster spells. Approve each entry, write a note, pause anywhere to comment, then press Send feedback.</p>`);
  rep("Valley_Battlemap004 · 3D stage", "Valley_Battlemap001 · 3D stage");
  rep(`<p class="muted" style="margin:0">Damage, heal and MP numbers are the game's own look. The real scripts won't draw text.</p>`, `<p class="muted" style="margin:0">Numbers, MISS and the HUD are the game's own look. The animations draw no text.</p>`);
  rep(/\.num \{[^\n]*\}\n\.num\.heal \{[^\n]*\}\n/, "");
  const css = rd(path.join(__dirname, "..", "sonic-katar", "page", "page.css")), cut = css.indexOf("/* ── the trigger gauge"); if (cut < 0) throw new Error("page.css");
  rep("</style>", ME.css(["hud", "dn", "hpbar", "namecard"]) + "\n" + css.slice(0, cut) + "\n" + rd(path.join(PAGE, "page.css")) + "\n</style>");
  const { m, missing } = meta();
  const stage = ME.stageScript({ preset: ME.PRESETS.valley001, actors: { ...ME.PARTY_LINE, hound: { cx: 430, cy: 290, sc: 1.6, kind: "enemy" }, houndB: { cx: 340, cy: 480, sc: 1.6, kind: "enemy" }, ray: { cx: 300, cy: 470, sc: 1.6, kind: "enemy" } }, seed: 1203,
    roles: "{ caster: () => ACT[WIELD], target: (i = 0) => (typeof ENEMIES !== 'undefined' && ENEMIES[i]) || null }" });
  const parts = [ME.engine(), ME.common(), rd(path.join(__dirname, "..", "sonic-katar", "page", "part-hud.js")), ME.fxMelee(), ME.moves(), ME.family("core-martial", "head"), ME.family("core-martial", "moves"), ME.family("core-martial", "takeover"), ME.family("chimerist", "moves"), drawerViews(), systemMessage(), rd(path.join(PAGE, "part-stand.js")), rd(path.join(PAGE, "part-ui.js")), rd(path.join(PAGE, "part-grim.js"))];
  const js = KITB.wrap(parts.join("\n"), publish ? { page: "chimerist-mimic", version } : { page: "chimerist-mimic-me", version: "me-test" });
  const html = head + "\n" + rd(path.join(PAGE, "page-lower.html")) + "\n<script>\nwindow.META = " + JSON.stringify(m) + ";\nwindow.HPBAR_T = " + ME.hpbarTiming() + ";\nwindow.MIMIC = " + rd(path.join(PAGE, "mimic-data.json")) + ";\n" + stage + "\n</script>\n<script>\n" + js + "\n</script>\n";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return { out, missing };
}
module.exports = { build, SFX, ICONS };
if (require.main === module) {
  const a = process.argv.slice(2), pub = a.includes("--publish"), vi = a.indexOf("--version");
  const out = a.find((x) => !x.startsWith("--") && a[a.indexOf(x) - 1] !== "--version") || path.join(ME.ROOT, "out", "chimerist", "chimerist-mimic.html");
  const r = build({ out, publish: pub, version: vi >= 0 ? a[vi + 1] : pub ? "v1" : "test" });
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e6).toFixed(2) + " MB", r.missing.length ? "missing icons: " + r.missing.join(", ") : "");
}
