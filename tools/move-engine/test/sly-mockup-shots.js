"use strict";
// Slayer: frames of the APPROVED mockup page (class-design/dark-low-classes/anim/out/slayer-dl-anim.html, built by anim/page.js),
// at the same take times as the game frames (tools/snapshot-runner/checks/dl-slayer-shots.js), for side-by-sides.
// The page plays stand-in beats (the attack) before a take, so a frame's page time = game time + (page gate - game gate).
// One capture per play (a screenshot is slow; a second one in the same play lands late). GPU (ANGLE / D3D11).
//   node test/sly-mockup-shots.js <outDir> [take…]
const fs = require("fs"), path = require("path");
const { chromium } = require("C:/Users/Oni/AppData/Local/FoundryVTT/Data/tools/fvtt-playwright/node_modules/playwright");
const PAGE = "C:/Users/Oni/AppData/Local/FoundryVTT/class-design/dark-low-classes/anim/out/slayer-dl-anim.html";
const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(3);
// [page key, game gate (test/sly-dry.js), frames (game take time)] — the same list as dl-slayer-shots.js
const CASES = {
  protect: ["sl_protect", 540, [120, 400, 600, 800, 1200, 1800]],
  weakpt: ["sl_weakpt", 288, [100, 250, 400, 650, 900, 1300]],
  weakhit: ["sl_weakhit", 160, [80, 200, 300, 500]],
  exploit: ["sl_exploit", 168, [100, 250, 400, 600]],
  harvest: ["sl_harvest", 800, [150, 400, 650, 850, 1100]],
};
(async () => {
  const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--ignore-gpu-blocklist", "--enable-webgl", "--use-angle=d3d11", "--enable-gpu-rasterization"] });
  const p = await b.newPage({ viewport: { width: 1700, height: 1000 } }); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("file:///" + PAGE, { waitUntil: "load" }); await p.waitForTimeout(2500);
  const stage = (await p.$("#stage")) || (await p.$("#shake"));
  const res = {};
  // the page plays live, at wall time: play() resets GATE_AT, steps the beats (BEAT 0..n, then -1) and sets TOTAL at the end
  const play = async (key) => { await p.evaluate((k) => window.__LB.pickSkill(k), key); await p.waitForTimeout(300);
    const run0 = await p.evaluate(() => { const r = window.__LB.state().RUN; window.__LB.play(0); return r; }); return { t0: Date.now(), run0 }; };
  const settle = async (run0) => { for (let i = 0; i < 600; i++) { const st = await p.evaluate(() => window.__LB.state()); if (st.RUN > run0 && st.BEAT === -1 && st.TOTAL != null) return st; await p.waitForTimeout(25); } return null; };
  for (const [k, [key, gGame, ats]] of Object.entries(CASES)) { if (only.length && !only.includes(k)) continue;
    // 1. the page gate (wall ms from play)
    let { t0, run0 } = await play(key), gPage = null;
    for (let i = 0; i < 4000 && gPage == null; i++) { const st = await p.evaluate(() => window.__LB.state()); if (st.RUN > run0 && st.GATE_AT != null) gPage = st.GATE_AT; else await p.waitForTimeout(2); }
    const st1 = await settle(run0); res[k] = { gPage: Math.round(gPage), total: st1 && Math.round(st1.TOTAL), frames: [] }; await p.waitForTimeout(400);
    // 2. one capture per play at page time = gPage + (game time - game gate)
    for (const at of ats) { const r = await play(key); const want = gPage + (at - gGame);
      while (Date.now() - r.t0 < want) await p.waitForTimeout(2);
      const ms = Date.now() - r.t0, f = path.join(OUT, `mk-${k}-${at}.png`); await stage.screenshot({ path: f }); res[k].frames.push({ at, want: Math.round(want), ms });
      await settle(r.run0); await p.waitForTimeout(400); } }
  await b.close(); console.log(JSON.stringify({ res, errs }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
