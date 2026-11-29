// Symbolist wave 1: the shipped animation scripts played in the real client (GPU). Clips come from Data/_symlab (local copies), not Forge.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
const errs = []; const ow = console.warn; console.warn = (...a) => { const t = a.map((x) => String(x?.message ?? x)).join(' '); if (/oniTimeline|clip|move-engine/i.test(t)) errs.push('W ' + t.slice(0, 200)); ow.apply(console, a); }; const oe = console.error; console.error = (...a) => { errs.push(a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" ").slice(0, 300)); oe.apply(console, a); };
const F = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
await (await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave1.js`)).migrate(game, () => {});
const local = async () => { for (const id of ["SymbolistFx00001", "SymbolistFx00002"]) { const it = game.items.get(id); await it.update({ "system.props.animation_script": it.system.props.animation_script.replaceAll(F + "Animation/pixelfx/pxfx_sym_", "http://127.0.0.1:30199/pxfx_sym_") }); } };
await wait(12000); await local();
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const z = canvas.tokens.placeables.find((t) => t.name === "Zarg"), b = canvas.tokens.placeables.find((t) => t.name === "Blanche"), e = canvas.tokens.placeables.find((t) => t.name === "Test Target Enemy");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(z, .62, .5); await put(b, .52, .56); await put(e, .42, .5); await wait(800);
canvas.animatePan({ x: (z.center.x + e.center.x) / 2, y: z.center.y, scale: 2.6, duration: 0 }); await wait(600);
function grab() { const app = canvas.app; app.renderer.render(app.stage); const v = app.view, out = document.createElement("canvas"); out.width = 640; out.height = Math.round(640 * v.height / v.width); const g = out.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 640, out.height); g.drawImage(v, 0, 0, 640, out.height);
  const ov = document.querySelector(".oni-timeline-overlay"); if (ov) { const r = ov.getBoundingClientRect(), vr = v.getBoundingClientRect(), k = 640 / vr.width; g.drawImage(ov, (r.left - vr.left) * k, (r.top - vr.top) * k, r.width * k, r.height * k); } return out.toDataURL("image/jpeg", 0.8); }
const DA = await import(`/modules/${NS}/scripts/battle-director/director-animation.js`);
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {} };
const CASES = [["inscribe:truth", z, [z]], ["inscribe:forbiddance", z, [b]], ["load:truth", z, [z]], ["stamp:forbiddance", z, [e]], ["destroy:truth", z, [e]], ["truth", z, [e]], ["forbiddance", e, [e]], ["metamorphosis", z, [e]], ["rebirth", b, [b], 2]];
for (const [v, c, ts, n] of CASES) {
  await local(); await wait(300); const shots = [], frames = []; const e0 = errs.length, t0 = performance.now();
  const tick = () => frames.push(performance.now()); canvas.app.ticker.add(tick);
  globalThis.__MOVE_LAST = null; globalThis.__oniTimelineLast = null;
  const iv = setInterval(() => { try { shots.push({ at: Math.round(performance.now() - t0), data: grab() }); } catch (er) { shots.push({ err: String(er) }); } }, 300);
  let r; try { r = await Promise.race([DA.playSkillAnimation({ skillUuid: "Item.SymbolistFx0000" + (n ?? 1), casterTokenUuid: c.document.uuid, targetTokenUuids: ts.map((t) => t.document.uuid), variant: v }), wait(15000).then(() => "TIMEOUT")]); if (r?.endPromise) await Promise.race([r.endPromise, wait(12000)]); } catch (er) { r = String(er?.stack ?? er); }
  for (let i = 0; i < 80 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  await wait(500); clearInterval(iv); canvas.app.ticker.remove(tick);
  const rep = globalThis.__MOVE_LAST, tl = globalThis.__oniTimelineLast; let slow = 0; for (let i = 1; i < frames.length; i++) if (frames[i] - frames[i - 1] > 100) slow++;
  out.moves[v] = { r: typeof r === "object" ? { played: r?.played, reason: r?.reason } : r, total: rep?.total, wall: rep?.wallMs, warn: rep?.warnings, ranMs: tl?.ranMs, fps: tl?.ranMs ? Math.round(tl.frames / tl.ranMs * 1000) : null, slow, errs: errs.slice(e0).filter((x) => !/Invalid Asset/.test(x)).slice(0, 5), shots };
}
// the standing mark, on the bearer
const S = await import(`/modules/${NS}/scripts/battle-director/symbols.js`);
const t = S.symbolTemplate(100).toObject(); delete t._id; t.flags[NS].directorAppliedBy = { reactorActorUuid: game.actors.getName("Zarg").uuid };
await e.actor.createEmbeddedDocuments("ActiveEffect", [t]); await wait(800);
out.leftover = canvas.stage.children.length;
return out;
