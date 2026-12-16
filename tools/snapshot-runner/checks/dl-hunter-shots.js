// Hunter proof frames (1920x1080, sidebar collapsed): the Set Trap beat (RO trap sprite), trap triggers (Explosive, Snare Net
// on a flyer, Soul Mirror, Bear, Smoke bomb, Mocking, Sting Thing), Lock-On and Track, played in the real client (GPU) on
// Training Ground's 3D stage through the animSolo dispatch (the dl-monk-shots way). Frames are TAKE time (the move engine's
// __MOVE_SHOT_AT hook), one capture per play. Shots land in <snapshot>/shots/hn-*.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-hun --port 30368 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-hunter-shots.js --dump ../snapshot-runner/snap-hun/hun-shots.json
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const O = Object.assign({ only: null }, globalThis.__HUNSHOT ?? {});
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
const item = (n) => game.items.find((i) => i.name === n && !i.parent);
for (let i = 0; i < 160 && !item("Explosive Trap")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js");
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && x.hasPlayerOwner) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const z = await mk("Zarg"), e1 = await mk("Test Target Enemy"), e2 = await mk("Test Target Enemy"), e3 = await mk("Test Target Enemy");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(z, .64, .55); await put(e1, .36, .42); await put(e2, .30, .58); await put(e3, .40, .70); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const warns = []; { const ow = console.warn, oe = console.error, ol = console.log; const f = (x) => x.map((v) => { try { return v instanceof Error ? (v.message + " @ " + String(v.stack).slice(0, 400)) : typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" ");
  console.warn = (...x) => { const t = f(x); if (/Move|Hunter|hunter|hn_|Pseudo|anim/i.test(t)) warns.push("W " + t.slice(0, 300)); return ow(...x); };
  console.error = (...x) => { const t = f(x); if (/Move|Hunter|hunter|hn_|Pseudo|anim/i.test(t)) warns.push("E " + t.slice(0, 900)); return oe(...x); };
  console.log = (...x) => { const t = f(x); if (/\[ONI\]\[Move|Pseudo|hn_/i.test(t)) warns.push("L " + t.slice(0, 300)); return ol(...x); }; }
const t00 = performance.now(); const out = { t: () => Math.round(performance.now() - t00), stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [] };
const U = (t) => t.document.uuid;
const FOES = [U(e1), U(e2), U(e3)];
// frame times follow the approved mockup strips (anim/shots/st_hn_<take>_<ms>.png) where there are some
const STRIP = [500, 800, 1100, 1400, 1700, 2200];
const CASES = {
  set: { item: "Throw Trap", plan: { m: "hn_set", foes: FOES }, at: [300, 600, 800, 1000, 1200, 1500, 1900, 2300] },
  explosive: { item: "Explosive Trap", plan: { m: "hn_explosive", foes: FOES, caught: [FOES[0], FOES[2]] }, at: [500, 800, 1000, 1200, 1400, 1700, 2200] },
  snare: { item: "Snare Net Trap", plan: { m: "hn_snare", foes: FOES, caught: FOES, flying: [FOES[1]] }, at: [700, 1100, 1350, 1600, 1900, 2200] },
  mirror: { item: "Soul Mirror Trap", plan: { m: "hn_mirror", foes: [FOES[0]], caught: [FOES[0]] }, at: STRIP },
  bear: { item: "Bear Trap", plan: { m: "hn_bear", foes: FOES, caught: FOES }, at: [500, 800, 1100, 1400, 1700, 2200] },
  smoke: { item: "Smoke bomb Trap", plan: { m: "hn_smoke", foes: FOES, caught: [FOES[0], FOES[1]] }, at: [500, 800, 1100, 1400, 1700, 2200] },
  mocking: { item: "Mocking Trap", plan: { m: "hn_mocking", foes: FOES, caught: FOES }, at: STRIP },
  sting: { item: "Sting Thing Trap", plan: { m: "hn_sting", foes: FOES, caught: FOES, v: "bolt" }, at: [500, 1100, 1700] },
  lockon: { item: "Lock-On", plan: { m: "hn_lockon", foes: [FOES[0]] }, at: STRIP },
  track: { item: "Track", plan: { m: "hn_track", foes: [FOES[0]] }, at: [300, 700, 1100, 1500, 2000] },
};
const play1 = async (k, q, at) => {
  const it = item(q.item);
  const spec = it ? await T.soloSpec(it, JSON.stringify(q.plan)) : null;
  if (!spec?.script) return { none: true, item: !!it, spec: JSON.stringify(spec)?.slice(0, 200) };
  globalThis.__MOVE_LAST = null;
  let shot = null;
  globalThis.__MOVE_SHOT_AT = at == null ? null : [{ at, name: `hn-${k}-${at}` }];
  globalThis.__MOVE_SHOT = (sh) => { const c0 = performance.now(); shot = Promise.resolve(window.__runnerShot?.(sh.name)).then((p) => ({ p, frameT: sh.frameT, capMs: Math.round(performance.now() - c0) })).catch((x) => String(x)); };
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: U(z), targetTokenUuids: spec.targetTokenUuids ?? q.plan.foes }), wait(15000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 100 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  if (shot) out.shots.push(await shot);
  globalThis.__MOVE_SHOT_AT = null;
  const r = globalThis.__MOVE_LAST;
  await wait(600);
  return { err, variant: spec.variant, targets: (spec.targetTokenUuids ?? []).length, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings };
};
for (const [k, q] of Object.entries(CASES)) { if (O.only && !O.only.includes(k)) continue; for (const at of (O.at ?? q.at)) out.moves[k] = await play1(k, q, at); }
await sc.deleteEmbeddedDocuments("Token", [z, e1, e2, e3].map((t) => t.document.id));
clearInterval(hushIv);
out.warns = warns.slice(0, 60);
return out;
