// inhale-loop-soak — does the Wailing Inhale linger loop (soul-fx-intake.js IntakeLoop) clean up after itself?
// fx-leak.js never plays it. This stages what the recorder's Wailing Inhale takes stage (Nidhogg + Keren + Keren's Soul
// Fragment), then N times: create the REAL "Soul Inhaled" AE (soulFx look "drawn", toward its origin = Nidhogg's Wailing
// Inhale) -> hold -> delete the AE -> wait until the loop is gone -> settle -> count. Written 2026-12-06 (look 7 hardening).
//
//   FVTT_GPU=true FVTT_NO_THROTTLE=true node tools/snapshot-runner/bin/run.mjs --snapshot snap-wb --port 30124 --canvas full \
//        --eval tools/snapshot-runner/checks/inhale-loop-soak.js --dump tools/snapshot-runner/results/inhale-loop-soak.json
//
// --canvas full (the loop only builds and draws when the fire steps on the ticker). No --time-warp: the hold, the
// release fade and the settle are real-time.
// Options: prepend `globalThis.__INHALE_SOAK_OPTS = {...};` in a wrapper file. reps (8), holdMs (4000), settleMs (2500).
// Pass = every count is back at its baseline after each rep, or plateaus after rep 1-2 (one-time caches), never rising
// every rep. Returns { ok, played, leaks, baseline, samples, during }.
const O = Object.assign({ reps: 8, holdMs: 4000, settleMs: 2500, releaseMaxMs: 15000 }, globalThis.__INHALE_SOAK_OPTS ?? {});
const NS = "fabula-ultima-companion";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SFX = `/modules/${NS}/scripts/conflict-event/soul-fx/`;
const intake = await import(SFX + "soul-fx-intake.js");   // the same module instance the runtime imported (same URL)

// ---- wait for the boot data migrations to stop writing items (they re-run on every runner boot) ----------------------
{
  let last = performance.now(), n = 0;
  const h = Hooks.on("updateItem", () => { last = performance.now(); n++; });
  const t0 = performance.now();
  while (performance.now() - last < 8000 && performance.now() - t0 < 180000) await sleep(500);
  Hooks.off("updateItem", h);
}

// ---- counters ---------------------------------------------------------------------------------------------------------
const tickerCount = (t) => { let n = 0; for (let l = t?._head?.next; l; l = l.next) n++; return n; };
function walk(root) {
  const c = { objects: 0, sprites: 0, containers: 0, graphics: 0, intakeNamed: 0 };
  const st = [root];
  while (st.length) {
    const o = st.pop(); if (!o) continue;
    c.objects++;
    if (o instanceof PIXI.Sprite) c.sprites++;
    else if (o instanceof PIXI.Graphics) c.graphics++;
    else c.containers++;
    if (typeof o.name === "string" && o.name.startsWith("fud-soul-intake")) c.intakeNamed++;
    if (o.children?.length) for (const ch of o.children) st.push(ch);
  }
  return c;
}
async function heapMB() {
  let used = null;
  if (typeof window.__runnerGC === "function") { await window.__runnerGC(); await sleep(0); used = await window.__runnerGC(); }
  else used = performance.memory?.usedJSHeapSize ?? null;
  return used == null ? null : +(used / 1048576).toFixed(1);
}
// live PIXI objects the page made since the probe went in, counted by construction minus destroy (a Sprite / Container
// destroyed is gone; one dropped without destroy stays counted: exactly the leak we look for)
const LIVE = globalThis.__inhaleSoakLive ??= (() => {
  const live = { sprite: 0, container: 0, texture: 0 };
  const wrapDestroy = (proto, key) => {
    const d = proto.destroy;
    proto.destroy = function (...a) { if (this.__soakCounted && !this.__soakGone) { this.__soakGone = true; live[key]--; } return d.apply(this, a); };
  };
  // construction: Sprite / Container both run their parent's ctor; mark on first sight through a property setter is too
  // invasive, so hook the cheapest per-instance init each class calls in its constructor
  const sp = PIXI.Sprite.prototype, so = sp._onTextureUpdate;
  sp._onTextureUpdate = function (...a) { if (!this.__soakCounted) { this.__soakCounted = true; live.sprite++; } return so.apply(this, a); };
  wrapDestroy(sp, "sprite");
  const tp = PIXI.Texture.prototype, tu = tp.updateUvs;
  tp.updateUvs = function (...a) { if (!this.__soakCounted) { this.__soakCounted = true; live.texture++; } return tu.apply(this, a); };
  wrapDestroy(tp, "texture");
  return live;
})();
function sample(label) {
  const R = canvas.app?.renderer;
  const S = globalThis.__FU_SOUL_FX__?.status?.() ?? {};
  const st = walk(canvas.stage), pr = walk(canvas.primary);
  return {
    label,
    intakeLoops: intake.liveIntakeLoops(),
    intakeHolds: intake.intakeHolds().length,
    fires: S.fires?.length ?? null,
    firesWithIntake: (S.fires ?? []).filter((f) => f.intake).length,
    stageObjects: st.objects, stageSprites: st.sprites, primaryObjects: pr.objects, intakeContainers: st.intakeNamed,
    liveSprites: LIVE.sprite, liveTextures: LIVE.texture,
    gpuTextures: R?.texture?.managedTextures?.length ?? null,
    framebuffers: R?.framebuffer?.managedFramebuffers?.length ?? null,
    cachedTextures: Object.keys(PIXI.utils.TextureCache).length,
    cachedBaseTextures: Object.keys(PIXI.utils.BaseTextureCache).length,
    tickerListeners: tickerCount(canvas.app?.ticker) + (canvas.app?.ticker === PIXI.Ticker.shared ? 0 : tickerCount(PIXI.Ticker.shared)),
    rendererListeners: (R?.listenerCount?.("prerender") ?? 0) + (R?.listenerCount?.("postrender") ?? 0),
    hooks: Object.values(Hooks.events ?? {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : a?.size ?? 0), 0),
  };
}

// ---- stage: Nidhogg left, Keren right, Keren's fragment in the middle (record-motion's layout) ------------------------
const find = (n) => game.actors.getName(n) ?? game.actors.find((a) => a.name.includes(n));
const dragonA = find("Nidhogg, Dragon King"), kerenA = find("Keren");
const tmpl = game.actors.find((a) => a.flags?.[NS]?.conflictObject === "soul-fragment");
if (!dragonA || !kerenA || !tmpl) return { ok: false, error: `missing actor: dragon ${!!dragonA} keren ${!!kerenA} fragment template ${!!tmpl}` };
const inhaleItem = dragonA.items.getName("Wailing Inhale");
const sc = canvas.scene, G = sc.grid.size;
const stage = sc.flags?.[NS]?.conflict?.stage ?? { x: sc.dimensions.sceneRect.x, y: sc.dimensions.sceneRect.y, w: sc.dimensions.sceneRect.width, h: sc.dimensions.sceneRect.height };
const ref = (x, y) => ({ x: stage.x + x * stage.w / 1682, y: stage.y + y * stage.h / 788 });
const at = (td, c) => { td.x = Math.round(c.x - (td.width * G) / 2); td.y = Math.round(c.y - (td.height * G) / 2); td.hidden = false; return td; };
const old = sc.tokens.map((t) => t.id); if (old.length) await sc.deleteEmbeddedDocuments("Token", old);
const dTd = (await dragonA.getTokenDocument({})).toObject(); dTd.texture.scaleX = -Math.abs(Number(dTd.texture.scaleX) || 1); dTd.disposition = -1;
const kTd = (await kerenA.getTokenDocument({})).toObject(); { const bs = String(kerenA.system?.props?.sprite_battle ?? "").trim(); if (bs) kTd.texture.src = bs; } kTd.disposition = 1;
const [dragonDoc, kerenDoc] = await sc.createEmbeddedDocuments("Token", [at(dTd, ref(305, 370)), at(kTd, ref(1280, 330))]);
await sleep(2000);
const fTd = (await tmpl.getTokenDocument({})).toObject();
fTd.name = "Keren's Soul Fragment"; fTd.alpha = 0.9; fTd.disposition = -1;
fTd.texture = { ...fTd.texture, tint: "#a6ff9c", src: kerenDoc.texture.src, scaleX: -Math.abs(kerenDoc.texture.scaleX ?? 1), scaleY: kerenDoc.texture.scaleY ?? 1 };
fTd.flags = { ...fTd.flags, [NS]: { ...(fTd.flags?.[NS] ?? {}), soulFragment: true, soulFragmentOwner: kerenA.uuid, conflictSpawned: true, turnsPerRound: 0 } };
const [fragDoc] = await sc.createEmbeddedDocuments("Token", [at(fTd, { x: stage.x + stage.w * 0.40, y: stage.y + stage.h * 0.42 })]);
try { await fragDoc.actor.update({ name: fragDoc.name, "system.props.max_hp": 70, "system.props.current_hp": 70 }); } catch { /* look only */ }
try { const v = FUCompanion.api.camera.restViewFor(sc); canvas.stage.pivot.set(v.x, v.y); canvas.stage.scale.set(v.scale, v.scale); } catch { /* default view */ }
await sleep(4000);   // fire built, rig up, textures uploaded
const fragActor = () => canvas.tokens.get(fragDoc.id)?.document?.actor;
const aeData = {
  name: "Soul Inhaled", img: "icons/svg/aura.svg",
  origin: `Actor.${dragonA.id}.Item.${inhaleItem?.id ?? "recMotionItem001"}`,
  flags: { [NS]: { soulFx: { look: "drawn", toward: "origin", at: [0.13, 0.636] } } },
};

// ---- run --------------------------------------------------------------------------------------------------------------
const result = { opts: O, gcForced: typeof window.__runnerGC === "function", rigged: !!globalThis.__ONI_CREATURE_RIG__, inhaleItem: !!inhaleItem,
  staged: { dragon: dragonDoc.id, keren: kerenDoc.id, fragment: fragDoc.id }, samples: [], during: [], leaks: [] };
await sleep(O.settleMs);
result.baseline = { ...sample("baseline"), heapMB: await heapMB() };
for (let i = 1; i <= O.reps; i++) {
  const t0 = performance.now();
  const [eff] = await fragActor().createEmbeddedDocuments("ActiveEffect", [aeData]);
  // hold: record the peak while the loop plays (proves it built and drew)
  let peak = null;
  const tEnd = performance.now() + O.holdMs;
  while (performance.now() < tEnd) {
    await sleep(250);
    const S = globalThis.__FU_SOUL_FX__?.status?.();
    const f = (S?.fires ?? []).find((x) => x.intake);
    if (f && (!peak || f.intake.out > peak.out)) peak = { k: f.intake.k, out: f.intake.out, air: f.intake.air, swirl: f.intake.swirl, sparks: f.intake.sparks, target: f.intake.target, loops: intake.liveIntakeLoops(), holds: intake.intakeHolds().length, stageObjects: walk(canvas.stage).objects, liveSprites: LIVE.sprite };
  }
  await fragActor().deleteEmbeddedDocuments("ActiveEffect", [eff.id]);
  const tRel = performance.now();
  while (intake.liveIntakeLoops() > 0 && performance.now() - tRel < O.releaseMaxMs) await sleep(100);
  const releaseMs = Math.round(performance.now() - tRel);
  await sleep(O.settleMs);
  result.during.push({ rep: i, peak, releaseMs, loopGone: intake.liveIntakeLoops() === 0 });
  result.samples.push({ rep: i, ms: Math.round(performance.now() - t0), ...sample(`rep${i}`), heapMB: await heapMB() });
}
result.played = result.during.every((d) => d.peak && d.peak.out > 0);

// a count that rises on EVERY rep from rep 2 on is a leak; one back at baseline (or flat after rep 1-2) is clean
const MIN = { intakeLoops: 1, intakeHolds: 1, firesWithIntake: 1, stageObjects: 1, stageSprites: 1, primaryObjects: 1, intakeContainers: 1, liveSprites: 1, liveTextures: 1,
  gpuTextures: 1, framebuffers: 1, cachedTextures: 1, cachedBaseTextures: 1, tickerListeners: 1, rendererListeners: 1, hooks: 1, heapMB: 1 };
const s = result.samples.slice(1);
for (const k of Object.keys(MIN)) {
  const v = s.map((x) => x[k]);
  if (v.some((x) => x == null)) continue;
  const rising = v.every((x, i) => i === 0 || x > v[i - 1]);
  const perRep = (v.at(-1) - v[0]) / (v.length - 1);
  const vsBase = result.samples.at(-1)[k] - result.baseline[k];
  if (rising && perRep >= MIN[k]) result.leaks.push({ key: k, values: v, perRep: +perRep.toFixed(2), vsBase });
  else (result.endVsBaseline ??= {})[k] = vsBase;
}
// a loop that never went away is a leak even if flat
for (const d of result.during) if (!d.loopGone) result.leaks.push({ key: "loopNotDestroyed", rep: d.rep, releaseMs: d.releaseMs });
result.ok = result.played && result.leaks.filter((l) => l.key !== "heapMB").length === 0;
// clean up the staging
try { await sc.deleteEmbeddedDocuments("Token", [dragonDoc.id, kerenDoc.id, fragDoc.id].filter((id) => sc.tokens.get(id))); } catch { /* runner throws the world away */ }
return result;
