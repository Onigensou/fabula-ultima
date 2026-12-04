"use strict";
// The Fists of Fury Overdrive finisher mockup: Deva's page (page.js, unchanged) with fury-finisher.js loaded after deva.js,
// three pixelfx clips + DashA added, the move list cut to the Fury moves, its own review-kit page id and its own text.
//   node tools/move-engine/moves/deva/fury-page.js <out.html> [--version r1]
const fs = require("fs");
const path = require("path");
const ME = require("../../build/mockup-parts.js");
const PAGE = require("./page.js");
const KITB = require("E:/Art(New Com)/DND/Fabula Ultima/Resource/Animation/mockup-kit/kit-build.js");

const PFX = "C:/Users/Oni/AppData/Local/Temp/claude/s/816202129999/scratchpad/fury-v1/pfx";
const MIRROR = "C:/Users/Oni/AppData/Local/FoundryVTT/Data/forge-mirror/610d918102e7ac281373ffcb";
// pixelfx exports (sheet2webm scale 3): size, anchor, length, the frame the hit lands on
const CLIPS = {
  pxfx_fury_charge: { file: "pxfx_fury_charge.webm", w: 384, h: 384, ax: .5, ay: .5, dur: 1733, impact: 1030, pos: "center" },
  pxfx_fury_crit: { file: "pxfx_fury_crit.webm", w: 648, h: 408, ax: .3889, ay: .7794, dur: 933, impact: 0, pos: "center" },
  pxfx_fury_slam: { file: "pxfx_fury_slam.webm", w: 864, h: 624, ax: .5, ay: .7885, dur: 3233, impact: 0, pos: "feet" },
};
const SFX = { dash: ["sfx_dash.wav", path.join(MIRROR, "Sound/DashA.wav"), "Sound/DashA.wav"],
  odfire: ["sfx_odfire.ogg", path.join(MIRROR, "Sound/Soundboard/Flash1.ogg"), "Sound/Soundboard/Flash1.ogg"],   // cast-bar CB.finSfx
  koswing: ["sfx_koswing.wav", path.join(MIRROR, "Sound/Soundboard/SE_SWINGC.wav"), "Sound/Soundboard/SE_SWINGC.wav"],   // defeat style "launched": the launch
  koboom: ["sfx_koboom.wav", path.join(MIRROR, "Sound/Soundboard/SE_EXPLODE3.wav"), "Sound/Soundboard/SE_EXPLODE3.wav"] };   // and the blast
const BD = path.join(ME.ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "battle-director");

// the game's Overdrive bar: cast-bar.js's CSS (its template evaluated with CB) + the r9 padlock, read from the repo as is
function gameBar() {
  const src = fs.readFileSync(path.join(BD, "cast-bar.js"), "utf8").replace(/\r\n/g, "\n"), castx = fs.readFileSync(path.join(BD, "cast-x.js"), "utf8");
  const num = (k) => { const m = new RegExp("export const " + k + " = (\\d+)").exec(castx); if (!m) throw new Error("cast-x " + k); return +m[1]; };
  const cbSrc = /export const CB = (\{[^]*?\n\});/.exec(src)[1];
  const CB = new Function("SLIDE_MS", "FINISH_MS", "FORGE", "return " + cbSrc)(num("SLIDE_MS"), num("FINISH_MS"), "");
  const tick = String.fromCharCode(96);
  const i0 = src.indexOf("const CSS = " + tick) + 13, i1 = src.indexOf("\n" + tick + ";", i0);
  const css = new Function("CB", "return " + tick + src.slice(i0, i1) + "\n" + tick)(CB);
  const lock = /const LOCK_SVG = '([^']*)';/.exec(src)[1];
  // on the page the bar sits in the stage's screen layer (stage px), not fixed to the window
  return { css: css + "\n#fu-cast-root{position:absolute;left:0;top:0;z-index:40}#fu-cast-root .fu-cb{position:absolute}", lock };
}

// King Gorger's Smash KO: defeat-styles.js "launched" (its config) + defeat-fx.js's pure canvas drawing, read from the repo as is
function gameLaunch() {
  const fx = fs.readFileSync(path.join(BD, "defeat-fx.js"), "utf8").replace(/\r\n/g, "\n"), st = fs.readFileSync(path.join(BD, "defeat-styles.js"), "utf8").replace(/\r\n/g, "\n");
  const fn = (name) => { const i = fx.indexOf("\nfunction " + name + "("); if (i < 0) throw new Error("defeat-fx " + name);
    const line = fx.slice(i + 1, fx.indexOf("\n", i + 1)); if (line.trimEnd().endsWith("}")) return line;   // one-liners
    return fx.slice(i + 1, fx.indexOf("\n}\n", i) + 2); };
  const names = ["drawGlow", "drawHitDim", "rollSpeedLines", "drawSpeedLines", "drawImpact", "makeBeam", "bloomTexture", "drawBeam", "drawJetTrail", "drawAirRing", "clamp01", "rand"];
  const i0 = st.indexOf("\n  launched: {"), i1 = st.indexOf("\n  },\n", i0);
  if (i0 < 0 || i1 < 0) throw new Error("defeat-styles launched");
  const rgb = /export const ELEMENT_RGB = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(BD, "gather-styles.js"), "utf8"))[1];
  const cfg = st.slice(st.indexOf("{", i0), i1 + 4);
  return `window.ODL = (() => {\nconst SFX_BASE = "", ELEMENT_RGB = ${rgb};\nlet _bloom = null;\n${names.map(fn).join("\n")}\nconst cfg = ${cfg};\nreturn { cfg, ${names.join(", ")} };\n})();`;
}

function build(out, version) {
  // fury-finisher.js rides right after deva.js; the review kit gets this page's own id
  const fam = ME.family, wrap = KITB.wrap;
  ME.family = (f, file) => { const s = fam(f, file); return f === "deva" && file === "deva" ? s + "\n" + fs.readFileSync(path.join(__dirname, "fury-finisher.js"), "utf8").replace(/\r\n/g, "\n") : s; };
  KITB.wrap = (js, cfg) => wrap(js, { page: "deva-fury-finisher", version });
  let r;
  try { r = PAGE.build({ out, version, publish: true }); } finally { ME.family = fam; KITB.wrap = wrap; }
  let html = fs.readFileSync(out, "utf8");
  const rep = (a, b) => { const hit = typeof a === "string" ? html.includes(a) : a.test(html); if (!hit) throw new Error("miss " + String(a).slice(0, 80)); html = html.replace(a, b); };
  const bar = gameBar();
  rep("<title>Deva Action Animations</title>", "<title>Deva · Fists of Fury Overdrive</title>");
  rep("</style>", () => bar.css + "\n</style>");
  rep(/<div class="eyebrow">[^<]*<\/div>/, `<div class="eyebrow">Battle Director · Deva · Fists of Fury Overdrive finisher · mockup ${version} · move-engine</div>`);
  rep("<h1>Deva · Action Animations</h1>", "<h1>Deva · Fists of Fury (Overdrive finisher)</h1>");
  rep(/(<h1>Deva · Fists of Fury \(Overdrive finisher\)<\/h1>\s*)<p>[^]*?<\/p>/, `$1<p>Fists of Fury is now her Overdrive finisher: one target (the lowest HP % player), Crush and Execute, fired at round end. This page has round ${version.replace(/^r/, "")} of the finisher, built on the first version of the move that we recovered, next to that v1 itself and the barrage the game plays today. Same stage, battler sizes and review kit as her main page. Approve it, write notes, pause anywhere to comment, drag any slider, then press Send feedback.</p>`);
  // the extra clips and the run-up sound, and the party's KO sprites (sheet prop sprite_ko) for the landing (r6)
  const files = {};
  const meta = { clips: {}, sfx: {}, sfxSrc: {}, sprites: {} };
  for (const [id, nm] of [["hina", "Hina"], ["keren", "Keren"], ["blanche", "Blanche"], ["zarg", "Zarg"]]) { const f = "spr_pose_" + id + "_ko.webm"; meta.sprites["pose_" + id + "_ko"] = "assets/" + f; files["assets/" + f] = path.join(MIRROR, "Character", nm, nm + "_KO.webm"); }
  for (const [k, c] of Object.entries(CLIPS)) { const { file, ...rest } = c; meta.clips[k] = { ...rest, src: "assets/" + file }; files["assets/" + file] = path.join(PFX, file); }
  for (const [k, [file, src, forge]] of Object.entries(SFX)) { meta.sfx[k] = "assets/" + file; meta.sfxSrc[k] = forge; files["assets/" + file] = src; }
  rep("\nwindow.HPBAR_T = ", `\nObject.assign(window.META.clips, ${JSON.stringify(meta.clips)}); Object.assign(window.META.sprites, ${JSON.stringify(meta.sprites)}); Object.assign(window.META.sfx, ${JSON.stringify(meta.sfx)}); Object.assign(window.META.sfxSrc, ${JSON.stringify(meta.sfxSrc)}); window.OD_LOCK_SVG = ${JSON.stringify(bar.lock).replace(/\$/g, "$$$$")};\n${gameLaunch().replace(/\$/g, "$$$$")}\nwindow.HPBAR_T = `);
  // only the Fury moves, the finisher first
  rep(/\bCUR = "[a-z_]+";\n(const STATUS_TXT)/, `CUR = "fury_od"; SKL.splice(0, SKL.length, "fury_od", "fury_v1", "fury");\n$1`);
  // the lower cards
  rep(/<div class="lower">[^]*?<footer>[^]*?<\/footer>/, `<div class="lower">
    <section class="card">
      <h2>What's on this page (${version})</h2>
      <ol class="plan">
        <li><b>Fists of Fury · Overdrive (round 4, needs review)</b><span>Your r3 note: with "The target" set to Survives, the punch now sends the sprite all the way off the right edge of the frame. The camera and the field come home, then the target flies back in from the LEFT edge, as if it went right round the world, tumbling end over end on an arc, and lands on its own spot with dust, a thump and a squash. No slide back. New sliders: tumble turns, arc height, flight time, pause off screen. Everything else is as in r3, which you approved.</span></li>
        <li><b>Round 3 (approved)</b><span>Your r2 note, all in. During the barrage the field is blurred and a fake parallax background streams past behind the pair: three seamless layers moving at different speeds (her arena floor, blurred and mirrored so it tiles, then dust smears, then bright streaks), so the world rushes by as the target is driven back. Guilty Gear dash-smoke clouds kick up at the target's feet the whole way, and behind Deva. The final punch now launches the target off the edge of the screen with King Gorger's own Smash KO (the game's defeat style "launched"). Its config and drawing code are read straight from the game files, so the freeze, the white strobe, the spinning flight, the jet trail, the air rings and the colour beam are the game's.</span></li>
        <li><b>New select: "The target"</b><span>The finisher doesn't always KO. <b>KO'd</b>: launched off the screen, and the edge erupts in the colour beam. <b>Survives</b>: launched off the screen with no beam; after the camera is home it flies back in from the opposite edge, tumbling, and lands on its own spot (r4). "Target in Crisis" (Execute) still adds the second, darker blow, now inside the freeze.</span></li>
        <li><b>Earlier rounds</b><span>r2: black dim, the others fade out, the Fists of Focus teleport, the narrow cone, the 4.2 s barrage with the push, blur and speed lines, the r9 bar firing first. r1: built on the recovered v1, one target, no length cap, Execute keeps its own blow.</span></li>
        <li><b>Fists of Fury · v1 rush (reference)</b><span>The first version, recovered from the 11-08 session (mockup v3): a dash beside each random target, a point-blank burst on each, a giant last fist. Played as it was.</span></li>
        <li><b>Fists of Fury (in game today)</b><span>The v20 full-screen cone barrage the game plays now, for comparison. It still hits everyone.</span></li>
      </ol>
    </section>
    <section class="card">
      <h2>Not shown here</h2>
      <ol class="plan">
        <li><b>The Overdrive bar</b><span>Drawn with the game's own bar CSS and padlock (r9). Here it starts full; in the game it fills over the round. Its icon here is her Fury portrait; in the game it is the Fists of Fury skill icon.</span></li>
        <li><b>The game</b><span>Nothing goes into the game until you approve the finisher here.</span></li>
      </ol>
    </section>
    <section class="card">
      <h2>How to review</h2>
      <ol class="plan">
        <li><b>Play it</b><span>Approve it, ask for changes or reject it, and write a note.</span></li>
        <li><b>Pause &amp; comment (C)</b><span>Pins the exact moment; Space pauses and resumes.</span></li>
        <li><b>Tune</b><span>Every number is a slider.</span></li>
        <li><b>Send feedback</b><span>One button in the side panel.</span></li>
      </ol>
    </section>
  </div>
  <footer>Deva · Fists of Fury Overdrive finisher mockup ${version} · 2026-12-04 · move-engine (moves/deva/fury-finisher.js) on Valley_Battlemap007. Effects: RPG Maker MV and Guilty Gear Strive clips from your library, pixelfx fu/solar-charge (recoloured), impacts/crit-hit and impacts/ground-slam; sounds from your Soundboard and DashA.</footer>`);
  fs.writeFileSync(out, html);
  const outDir = path.dirname(out);
  for (const [pub, src] of Object.entries(files)) { const dst = path.join(outDir, pub); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); }
  return { out, files: [...r.files, ...Object.keys(files)] };
}
module.exports = { build, CLIPS, SFX };
if (require.main === module) {
  const a = process.argv.slice(2), vi = a.indexOf("--version"), version = vi >= 0 ? a[vi + 1] : "r1";
  const out = a.find((x, i) => !x.startsWith("--") && a[i - 1] !== "--version");
  const r = build(out, version);
  console.log("ok", r.out, (fs.statSync(r.out).size / 1e3).toFixed(0) + " KB +", r.files.length, "asset files");
}
