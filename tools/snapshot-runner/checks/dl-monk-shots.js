// Monk proof frames (1920x1080, sidebar collapsed): the four approved takes (+ Beaded Weapon with its free attack, + the Fortress
// absorb take) played in the real client (GPU) on Training Ground's 3D stage, the dl-hexer-shots way (tokens on the board,
// director-animation play through the animSolo dispatch). Shots land in <snapshot>/shots/mk-*.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-monk --port 30377 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-monk-shots.js --dump monk-shots.json
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 160 && !game.items.get("D2OvRm2WM87MEOW6")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js");
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && (x.hasPlayerOwner || /Imp/.test(name))) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const h = await mk("Hina"), b = await mk("Blanche"), e = await mk("Imp"), f = await mk("Imp");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(h, .62, .50); await put(b, .68, .64); await put(e, .38, .46); await put(f, .34, .64); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [] };
const U = (t) => t.document.uuid;
// frame times are TAKE time (the move engine's __MOVE_SHOT_AT hook), not wall time: the director's pre-roll before a take
// (camera focus, preload) varies from 0 to ~1.5 s, so wall-clock timers miss the beats
const L = (a) => a;
// me: 0 = Hina is the first of her own targets (the runtime drops the caster's token; the take puts her back at that index)
const CASES = {
  renewal: { item: "D2OvRm2WM87MEOW6", plan: { m: "mk_renewal", n: 3, lim: 5, kinds: "ccr", me: 0, split: [{ hp: 2, mp: 0 }, { hp: 0, mp: 1 }], targets: [U(b)] }, at: L([300, 900, 1500, 1800, 2100, 2600, 3100]) },
  shot: { item: "GOm88TYWSrnpYENb", plan: { m: "mk_shot", n: 4, lim: 5, kinds: "ccrr", sl: 2, split: [{ hp: 2, mp: 0, hpHit: true, mpHit: false }, { hp: 0, mp: 2, hpHit: false, mpHit: true }], targets: [U(e), U(f)] }, at: L([300, 900, 1400, 1800, 1950, 2200, 2600]) },
  fortress: { item: "z2JKIODDjbJa4bLH", plan: { m: "mk_fortress", n: 3, lim: 5, kinds: "ccr", me: 0, split: [{ n: 2 }, { n: 1 }], targets: [U(b)] }, at: L([200, 500, 800, 1000, 1300, 1800, 2300]) },
  absorb: { item: "z2JKIODDjbJa4bLH", plan: { m: "mk_fortress", take: "absorb", n: 2, split: [{ n: 2 }], targets: [U(b)] }, at: L([50, 200, 400, 700, 1100]) },
  beaded: { item: "OW0ZWEJNhBtMwdc9", plan: { m: "mk_beaded", n: 5, lim: 5, kinds: "ccrrr", wpn: "Sword", atk: false, targets: [] }, at: L([200, 500, 900, 1250, 1500, 2500]) },
  beaded_atk: { item: "OW0ZWEJNhBtMwdc9", plan: { m: "mk_beaded", n: 5, lim: 5, kinds: "ccrrr", wpn: "Sword", atk: true, hit: true, targets: [U(e)] }, at: L([200, 700, 1250, 1900, 2250, 2400, 2550, 3000]) },
};
// ONE frame per play: a full-page screenshot takes a few hundred ms and they queue, so a second frame in the same play lands
// late (often after the take). Each frame replays the take; capMs = when the capture actually returned (take time).
const play1 = async (k, q, at) => {
  const spec = await T.soloSpec(game.items.get(q.item), JSON.stringify(q.plan));
  if (!spec?.script) return { none: true };
  globalThis.__MOVE_LAST = null;
  let shot = null;
  globalThis.__MOVE_SHOT_AT = at == null ? null : [{ at, name: `mk-${k}-${at}` }];
  globalThis.__MOVE_SHOT = (sh) => { const c0 = performance.now(); shot = Promise.resolve(window.__runnerShot?.(sh.name)).then((p) => ({ p, frameT: sh.frameT, capMs: Math.round(performance.now() - c0) })).catch((x) => String(x)); };
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: U(h), targetTokenUuids: spec.targetTokenUuids ?? q.plan.targets }), wait(15000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 100 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  if (shot) out.shots.push(await shot);
  globalThis.__MOVE_SHOT_AT = null;
  const r = globalThis.__MOVE_LAST;
  await wait(700);
  return { err, variant: spec.variant, targets: (spec.targetTokenUuids ?? []).length, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings };
};
for (const [k, q] of Object.entries(CASES)) for (const at of q.at) out.moves[k] = await play1(k, q, at);
await sc.deleteEmbeddedDocuments("Token", [h, b, e, f].map((t) => t.document.id));
clearInterval(hushIv);
return out;
