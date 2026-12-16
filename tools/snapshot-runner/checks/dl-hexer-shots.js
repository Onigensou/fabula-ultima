// Hexer proof frames (1920x1080, sidebar collapsed): all 16 approved takes played in the real client (GPU) on Training Ground's
// 3D stage (tokens on the board, director-animation play), the dl-monk-shots way: frame times are TAKE time (the move engine's
// __MOVE_SHOT_AT hook), ONE capture per play (the director's pre-roll varies and a full-page capture takes ~0.9 s, so wall-clock
// timers or several frames per play land late). Shots land in <snapshot>/shots/hx-<case>-<ms>.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-hexer --port 30391 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-hexer-shots.js --dump hexer-shots.json
// ONLY (below) narrows a rerun to some cases.
const ONLY = null;
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 160 && !game.items.get("LLmPfmG5yRVzmD2x")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const DA = await import(BD + "director-animation.js"), HA = await import(`/modules/${NS}/scripts/hexer/hexer-anim.js`);
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && (x.hasPlayerOwner || /Imp/.test(name))) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const h = await mk("Hina"), b = await mk("Blanche"), e = await mk("Imp"), f = await mk("Imp");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(h, .62, .50); await put(b, .68, .64); await put(e, .38, .46); await put(f, .34, .64); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [] };
const U = (t) => t.document.uuid;
const AR = (targets, extra = {}) => ({ attacker: { tokenUuid: U(h) }, targets: targets.map(U), ...extra });
// case: [move, variant, action result (the picks hexer-anim reads), frame times (take ms)]
const CASES = {
  acid: ["hx_acid", null, AR([e], { preActivateTargets: { acid_splash: [U(f)] } }), [400, 760, 1000, 1400]],
  decay: ["hx_decay", null, AR([b]), [700, 1300, 1700, 2100]],
  blind: ["hx_blind", null, AR([e]), [500, 900, 1200, 1550]],
  det: ["hx_det", null, AR([e], { preActivateMenuPicks: { det_menu: ["Weak"] } }), [500, 820, 1200, 1900]],
  muddle: ["hx_muddle", null, AR([e]), [600, 1100, 1400, 1750]],
  plague: ["hx_plague", null, AR([e], { preActivateMenuPicks: { plague_menu: ["Recover from Weak"] } }), [450, 800, 1100, 1500]],
  press: ["hx_press", null, AR([e, f]), [500, 950, 1200, 1500]],
  blight: ["hx_blight", null, AR([e], { preActivateMenuPicks: { blight_menu: ["Recover from Slow"] } }), [500, 900, 1150, 1500]],
  mask: ["hx_mask", null, AR([b]), [600, 1000, 1350, 1900]],
  life: ["hx_life", null, AR([h, b], { preActivateTargets: { tl_donor: [U(h)], tl_recv: [U(b)] } }), [400, 750, 1100, 1600]],
  venom: ["hx_venom", null, AR([b]), [600, 1000, 1300, 1700]],
  venom_atk: ["hx_venom", "hx_venom:atk", AR([e], { weapon: { weaponType: "sword" } }), [700, 1400, 1850, 2500]],
  abyss_dis: ["hx_abyss", "hx_abyss:dis", AR([e]), [1200, 2600, 3800, 4600, 5500, 6500]],
  abyss_dread: ["hx_abyss", "hx_abyss:dread", AR([e, f]), [1200, 2600, 3800, 4850, 5800, 6800]],
  contagion: ["hx_contagion", null, AR([e, f]), [200, 450, 650]],
  lethal: ["hx_lethal", null, AR([e, f]), [150, 320, 600]],
  hexfill: ["hx_hexfill", null, AR([e]), [200, 500, 800]],
  hexburst: ["hx_hexburst", "hx_hexburst:h0d1p:mp10:a6", AR([e, f]), [300, 560, 800, 1100]],
};
const play1 = async (k, [move, variant, ar, _at], at) => {
  const spec = await HA.soloSpec({ family: "hexer", move }, variant, ar);
  if (!spec?.script) return { none: true };
  globalThis.__MOVE_LAST = null;
  let shot = null;
  globalThis.__MOVE_SHOT_AT = [{ at, name: `hx-${k}-${at}` }];
  globalThis.__MOVE_SHOT = (sh) => { const c0 = performance.now(); shot = Promise.resolve(window.__runnerShot?.(sh.name)).then((p) => ({ p, frameT: sh.frameT, capMs: Math.round(performance.now() - c0) })).catch((x) => String(x)); };
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  const targets = spec.targetTokenUuids ?? ar.targets.filter((u) => u !== U(h));
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: U(h), targetTokenUuids: targets }), wait(20000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 120 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  if (shot) out.shots.push(await shot);
  globalThis.__MOVE_SHOT_AT = null;
  const r = globalThis.__MOVE_LAST;
  await wait(700);
  return { err, variant: spec.variant, targets: targets.length, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings };
};
for (const [k, q] of Object.entries(CASES)) { if (ONLY && !ONLY.includes(k)) continue; for (const at of q[3]) out.moves[k] = await play1(k, q, at); }
await sc.deleteEmbeddedDocuments("Token", [h, b, e, f].map((t) => t.document.id));
clearInterval(hushIv);
return out;
