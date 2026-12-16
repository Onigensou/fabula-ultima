// Slayer proof frames (1920x1080, sidebar collapsed): the five approved takes played in the real client (GPU) on Training Ground's
// 3D stage through the animSolo dispatch (the dl-monk-shots way). Frames are TAKE time (the move engine's __MOVE_SHOT_AT hook), one
// capture per play. Then the lasting Weak Point crosshair (aeCue weakNotch) in a real sim battle (Zarg marks on his ranged hit).
// Shots land in <snapshot>/shots/sl-*.png.
//   cd tools/fvtt-playwright && FVTT_HEADLESS=false FVTT_GPU=true node ../snapshot-runner/bin/run.mjs --snapshot snap-sly --port 30367 \
//     --canvas full --viewport 1920x1080 --eval ../snapshot-runner/checks/dl-slayer-shots.js --dump ../snapshot-runner/snap-sly/sly-shots.json
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const O = Object.assign({ only: null, cue: true }, globalThis.__SLYSHOT ?? {});
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
const item = (n) => game.items.find((i) => i.name === n && !i.parent);
for (let i = 0; i < 160 && !item("Weak Point")?.getFlag(NS, "animSolo"); i++) await wait(250);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js");
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name) => { const a = game.actors.find((x) => x.name === name && x.hasPlayerOwner) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const z = await mk("Zarg"), h = await mk("Hina"), e1 = await mk("Test Target Enemy");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
// the mockup's board: Zarg front right, the ally behind him, the foe left
await put(z, .62, .55); await put(h, .70, .42); await put(e1, .34, .52); await wait(1000);
const hush = () => { try { document.querySelectorAll("#notifications > *").forEach((n) => n.remove()); } catch { /* */ } };
const hushIv = setInterval(hush, 100);
const warns = []; { const ow = console.warn, oe = console.error; const f = (x) => x.map((v) => { try { return v instanceof Error ? (v.message + " @ " + String(v.stack).slice(0, 400)) : typeof v === "object" ? JSON.stringify(v) : String(v); } catch { return String(v); } }).join(" ");
  console.warn = (...x) => { const t = f(x); if (/slayer-fx/.test(t)) (globalThis.__SLY_WARN ??= []).push(t.slice(0, 400)); if (/Move|Slayer|slayer|sl_|Pseudo|anim/i.test(t)) warns.push("W " + t.slice(0, 300)); return ow(...x); };
  console.error = (...x) => { const t = f(x); if (/Move|Slayer|slayer|sl_|Pseudo|anim/i.test(t)) warns.push("E " + t.slice(0, 900)); return oe(...x); }; }
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {}, shots: [], warns };
const U = (t) => t.document.uuid;
// take time (ms) of each frame; the beats (test/sly-dry.js -v): protect dash 200, arc ◆ 540, settle 980; weakpt needle 168, ◆ 288,
// lasting 608; weakhit ◆ 160, status 230; exploit trace ◆ 168; harvest pop 0, catch 240, ◆ 800
const CASES = {
  protect: { item: "Protective Strike", plan: { m: "sl_protect", allies: [U(h)] }, at: [120, 400, 600, 800, 1200, 1800] },
  weakpt: { item: "Weak Point", plan: { m: "sl_weakpt", foes: [U(e1)] }, at: [100, 250, 400, 650, 900, 1300] },
  weakhit: { item: "Weak Point", plan: { m: "sl_weakhit", foes: [U(e1)], st: "dazed", cfg: { lvl: 1 } }, at: [80, 200, 300, 500] },
  exploit: { item: "Exploit", plan: { m: "sl_exploit", foes: [U(e1)] }, at: [100, 250, 400, 600] },
  harvest: { item: "Harvester", plan: { m: "sl_harvest", foes: [U(e1)], allies: [U(h)] }, at: [150, 400, 650, 850, 1100] },
};
const play1 = async (k, q, at) => {
  const it = item(q.item);
  const spec = it ? await T.soloSpec(it, JSON.stringify(q.plan)) : null;
  if (!spec?.script) return { none: true, item: !!it, spec: JSON.stringify(spec)?.slice(0, 200) };
  globalThis.__MOVE_LAST = null;
  let shot = null;
  globalThis.__MOVE_SHOT_AT = at == null ? null : [{ at, name: `sl-${k}-${at}` }];
  globalThis.__MOVE_SHOT = (sh) => { const c0 = performance.now(); shot = Promise.resolve(window.__runnerShot?.(sh.name)).then((p) => ({ p, frameT: sh.frameT, capMs: Math.round(performance.now() - c0) })).catch((x) => String(x)); };
  const director = { ctx: { actionResult: null }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: U(z), targetTokenUuids: spec.targetTokenUuids }), wait(15000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 100 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  if (shot) out.shots.push(await shot);
  globalThis.__MOVE_SHOT_AT = null;
  const r = globalThis.__MOVE_LAST;
  await wait(600);
  return { err, variant: spec.variant, targets: (spec.targetTokenUuids ?? []).length, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings };
};
for (const [k, q] of Object.entries(CASES)) { if (O.only && !O.only.includes(k)) continue; for (const at of (O.at ?? q.at)) out.moves[k] = await play1(k, q, at); }
await sc.deleteEmbeddedDocuments("Token", [z, h, e1].map((t) => t.document.id));

// ── the lasting crosshair (aeCue weakNotch) in a real battle: Zarg's bow hit marks the dummy; frames at the mark + 0.8 s / 2.5 s
if (O.cue) {
  const sim = FUCompanion.api.experimental?.sim; const zA = game.actors.find((a) => a.name === "Zarg" && a.hasPlayerOwner), foe = game.actors.getName("Test Target Enemy");
  const x = item("Weak Point").toObject(); delete x._id; x.system.props.level = 1; const [wp] = await zA.createEmbeddedDocuments("Item", [x]);
  const fp = { max_hp: foe.system.props.max_hp, current_hp: foe.system.props.current_hp }; await foe.update({ "system.props.max_hp": 3000, "system.props.current_hp": 3000 });
  globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ = { "Weak Point": true };
  const cue = out.cue = { shots: [] }; let fired = false;
  const hk = Hooks.on("createActiveEffect", (e) => { if (e.name !== "Weak Point" || fired) return; fired = true;
    const tok = canvas.tokens.placeables.find((t) => t.actor === e.parent || t.actor?.id === e.parent?.id);
    cue.aeCue = JSON.stringify(e.flags?.[NS]?.aeCue ?? null); cue.mesh = tok ? { visible: tok.visible, mesh: !!tok.mesh, meshVisible: tok.mesh?.visible, alpha: tok.mesh?.worldAlpha } : null;
    for (const ms of [800, 2500]) setTimeout(async () => { cue.shots.push(window.__runnerShot?.(`sl-cue-weaknotch-${ms}`));
      const BF = await import(BD + "battle-focus.js"); const tk = canvas.tokens.placeables.find((t) => t.actor?.effects?.some((x) => x.name === "Weak Point"));
      const gfx = (canvas.primary?.children ?? []).filter((o) => o instanceof PIXI.Graphics).map((g) => ({ n: g.geometry?.graphicsData?.length ?? 0, vis: g.visible, wv: g.worldVisible, wa: Math.round((g.worldAlpha ?? 0) * 100) / 100, z: g.zIndex, el: g.elevation, sl: g.sortLayer, b: (() => { try { const r = g.getBounds(); return [r.x, r.y, r.width, r.height].map(Math.round); } catch { return null; } })() }));
      (cue.probe ??= []).push({ ms, gfx, primary: { vis: canvas.primary?.visible, rend: canvas.primary?.renderable, wa: canvas.primary?.worldAlpha }, mesh: (() => { const tk2 = canvas.tokens.placeables.find((t) => t.actor?.effects?.some((x) => x.name === "Weak Point")); if (!tk2) return null; const r = tk2.mesh.getBounds(); return { b: [r.x, r.y, r.width, r.height].map(Math.round), z: tk2.mesh.zIndex, el: tk2.mesh.elevation, sl: tk2.mesh.sortLayer, wa: tk2.mesh.worldAlpha, rend: tk2.mesh.renderable, dmb: (() => { const d = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMeshBounds?.(tk2); return d ? [d.x, d.y, d.width, d.height].map(Math.round) : null; })() }; })(), slyWarn: (globalThis.__SLY_WARN ?? []).slice(0, 5), battle: BF.battleActive(), cues: FUCompanion.api.slayerFx?.cues?.(), hosts: FUCompanion.api.slayerFx?.hosts?.(), tok: tk ? { id: tk.id, name: tk.name, applied: [...(tk.actor.appliedEffects ?? [])].map((x) => x.name + ":" + JSON.stringify(x.flags?.[NS]?.aeCue ?? null)) } : null }); }, ms); });
  const rnd0 = CONFIG.Dice.randomUniform; CONFIG.Dice.randomUniform = () => 0.0001;
  try { await sim.run({ enemies: [{ uuid: foe.uuid, quantity: 1 }], party: [zA.uuid], pace: "fast", maxRounds: 1, expectedRounds: 1, guests: false,
    scripts: [{ caster: zA.uuid, skill: "Attack", attack: true, targets: "enemy", once: true }] }); } catch (e) { cue.err = String(e).slice(0, 300); }
  CONFIG.Dice.randomUniform = rnd0; Hooks.off("createActiveEffect", hk); delete globalThis.__FU_HARNESS_ACCEPT_PASSIVES__;
  cue.shots = await Promise.all(cue.shots);
  await zA.deleteEmbeddedDocuments("Item", [wp.id]); await foe.update({ "system.props.max_hp": fp.max_hp, "system.props.current_hp": fp.current_hp });
}
clearInterval(hushIv);
return out;
