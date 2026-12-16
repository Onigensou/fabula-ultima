// Hexer proof frames (1920x1080, sidebar collapsed): Abyss (Dread, Disease) and the Encroaching Hex burst played in the real
// client (GPU) on Training Ground's 3D stage, the core-wave3-look way (tokens on the board, director-animation play).
// Shots land in <snapshot>/shots/hx-*.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-hexer --port 30391 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-hexer-shots.js --dump hexer-shots.json
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 160 && !game.items.get("LLmPfmG5yRVzmD2x")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js");
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && (x.hasPlayerOwner || /Test|Imp/.test(name))) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const h = await mk("Hina"), e = await mk("Imp"), f = await mk("Imp");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(h, .62, .52); await put(e, .38, .46); await put(f, .34, .64); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [] };
const CASES = {
  dread: { item: "LLmPfmG5yRVzmD2x", variant: "hx_abyss:dread", t: [e, f], at: [4600, 6500, 7500, 8500, 9500, 10500, 11500] },
  disease: { item: "LLmPfmG5yRVzmD2x", variant: "hx_abyss:dis", t: [e], at: [4600, 6000, 7000, 8000, 9000, 10000] },
  burst: { item: "DO5WAMWcUFtLTxfi", variant: "hx_hexburst:h0p1d0d:mp15:a10", t: [e, f], at: [300, 450, 550, 650, 750, 900, 1100, 1600] },
};
for (const [k, q] of Object.entries(CASES)) {
  const spec = await T.soloSpec(game.items.get(q.item), q.variant);
  if (!spec?.script) { out.moves[k] = { none: true }; continue; }
  globalThis.__MOVE_LAST = null;
  const t0 = performance.now();
  for (const ms of q.at) setTimeout(async () => { try { out.shots.push(await window.__runnerShot?.(`hx-${k}-${ms}`)); } catch (x) { out.shots.push(String(x)); } }, ms);
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: h.document.uuid, targetTokenUuids: spec.targetTokenUuids ?? q.t.map((t) => t.document.uuid) }), wait(15000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 100 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  await wait(Math.max(0, Math.max(...q.at) - (performance.now() - t0)) + 800);
  const r = globalThis.__MOVE_LAST;
  out.moves[k] = { err, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings };
  await wait(1200);
}
await sc.deleteEmbeddedDocuments("Token", [h, e, f].map((t) => t.document.id));
clearInterval(hushIv);
return out;
