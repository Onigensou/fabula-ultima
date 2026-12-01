// Attack takeovers: every move played in the real client (GPU), captured as film strips. Clips come from Data/_corelab, not Forge.
// FVTT_GPU=true node run.mjs --snapshot snap-core --port 30171 --code <sha> --canvas full --eval checks/attack-takeover-look.js --dump out.json
const NS = "fabula-ultima-companion", BD = `/modules/${NS}/scripts/battle-director/`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion?.api?.animStudio?.preview; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
for (let i = 0; i < 120 && !game.items.getName("Bone Crusher")?.getFlag(NS, "attackTakeover"); i++) await wait(250);
const A = await import(BD + "attack-takeover-anims.js");
for (const c of Object.values(A.CLIPS)) if (c.url.includes("/pixelfx/")) c.url = "/_corelab/" + c.url.split("/").pop();
const T = await import(BD + "attack-takeover.js"), DA = await import(BD + "director-animation.js");
const sc = game.scenes.getName("Training Ground"); await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const mk = async (name, flip) => { const a = game.actors.find((x) => x.name === name && (x.hasPlayerOwner || /Test|Hound/.test(name))) ?? game.actors.getName(name), d = (await a.getTokenDocument()).toObject(); d.x = 500; d.y = 500; d.hidden = false; const [t] = await sc.createEmbeddedDocuments("Token", [d]); for (let i = 0; i < 40 && !t.object; i++) await wait(100); return t.object; };
const b = await mk("Blanche"), z = await mk("Zarg"), e = await mk("Hellhound"), f = await mk("Test Target Enemy");
const sr = canvas.dimensions.sceneRect, put = (t, fx, fy) => t.document.update({ x: Math.round(sr.x + sr.width * fx), y: Math.round(sr.y + sr.height * fy) }, { animate: false });
await put(b, .6, .5); await put(z, .66, .6); await put(e, .4, .48); if (f !== e) await put(f, .38, .62); await wait(800);
canvas.animatePan({ x: (b.center.x + e.center.x) / 2, y: (b.center.y + z.center.y) / 2, scale: 1.6, duration: 0 }); await wait(600);
function grab() { const app = canvas.app; app.renderer.render(app.stage); const v = app.view, o = document.createElement("canvas"); o.width = 480; o.height = Math.round(480 * v.height / v.width); const g = o.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 480, o.height); g.drawImage(v, 0, 0, 480, o.height);
  const ov = document.querySelector(".oni-timeline-overlay"); if (ov) { const r = ov.getBoundingClientRect(), q = v.getBoundingClientRect(), k = 480 / q.width; g.drawImage(ov, (r.left - q.left) * k, (r.top - q.top) * k, r.width * k, r.height * k); } return o.toDataURL("image/jpeg", .8); }
const it = (n) => game.items.find((i) => i.name === n && i.getFlag(NS, "attackTakeover"));
const acc = (n, pick, o = {}) => ({ carrierKind: "item", carrierUuid: it(n).uuid, mode: "ask", chosenMenuPicks: pick ? [pick] : null, appliesToTargetUuids: [1], ...o });
const SWORD = { range: "Melee", weaponType: "Sword", damageType: "Physical", skillTarget: "Up to three creatures" }, SPEAR = { ...SWORD, weaponType: "Spear" }, HEAVY = { ...SWORD, weaponType: "Heavy", damageType: "Fire" }, BOW = { range: "Ranged", weaponType: "Bow", damageType: "Physical" }, GUN = { ...BOW, weaponType: "Firearm" };
const CASES = {
  counter: { c: b, t: [e], w: SWORD, g: "Counterattack", trig: "creature_hit_by_action" }, counter_evade: { c: b, t: [e], w: SPEAR, g: "Counterattack", trig: "creature_miss_action" }, counter_miss: { c: b, t: [e], w: SWORD, g: "Counterattack", miss: 1 },
  bladestorm: { c: b, t: [e, f], w: SWORD, add: ["Bladestorm"] }, bone: { c: b, t: [e], w: HEAVY, a: [acc("Bone Crusher", "Drain Mind Points")] }, breach: { c: b, t: [e], w: SPEAR, a: [acc("Breach", "Destroy armor")] },
  tempest: { c: b, t: [e], w: SWORD, a: [acc("Tempest Strike")] }, storm_bone: { c: b, t: [e, f], w: SWORD, add: ["Bladestorm"], a: [acc("Bone Crusher", "Inflict Weak")] }, breach_bone: { c: b, t: [e], w: SWORD, a: [acc("Breach", "Expose"), acc("Bone Crusher", "Inflict Dazed")] },
  barrage: { c: z, t: [e, f], w: BOW, add: ["Barrage"] }, warning: { c: z, t: [e], w: GUN, a: [acc("Warning Shot", "Inflict Slow")] }, barrage_warning: { c: z, t: [e, f], w: GUN, add: ["Barrage"], a: [acc("Warning Shot", "Inflict Shaken")] },
  hawkeye: { c: z, t: [e], w: BOW, g: "Hawkeye" }, crossfire: { c: e, t: [b], w: GUN, a: [acc("Crossfire", null, { reactorTokenUuid: z.document.uuid })], miss: 1 },
};
const out = { stage3d: !!globalThis.__ONI_BATTLE_STAGE_3D__?.cameraLive?.(), moves: {} };
for (const [k, q] of Object.entries(CASES)) {
  if (globalThis.__ATKL && !globalThis.__ATKL.includes(k)) continue;
  const res = q.t.map((t) => ({ tokenUuid: t.document.uuid, hit: !q.miss, crit: false }));
  const ar = { kind: "Attack", _instanceId: k, attacker: { tokenUuid: q.c.document.uuid }, targets: q.t.map((t) => ({ tokenUuid: t.document.uuid })), perTargetResults: res, weapon: q.w, damageType: q.w.damageType,
    acceptedCardReactions: q.a ?? [], acceptedAddTargets: (q.add ?? []).map((n) => ({ carrierUuid: it(n).uuid })), freeActionGrant: q.g ? { sourceItemUuid: it(q.g).uuid, sourceTrigger: q.trig ?? null } : null };
  const spec = await T.resolveAttackTakeover(ar); if (!spec?.script) { out.moves[k] = { none: true, spec }; continue; }
  const shots = [], t0 = performance.now(); globalThis.__MOVE_LAST = null; globalThis.__oniTimelineLast = null;
  const iv = setInterval(() => { try { shots.push({ at: Math.round(performance.now() - t0), data: grab() }); } catch (er) { shots.push({ err: String(er) }); } }, 200);
  const director = { ctx: { actionResult: ar }, dispatch() {}, send() {} }; let err = null;
  try { await Promise.race([DA.playDirectorAnimation({ spec: { script: spec.script, variant: spec.variant, timingMode: "default", timingOffset: 0 }, director, casterTokenUuid: spec.casterTokenUuid ?? q.c.document.uuid, targetTokenUuids: spec.targetTokenUuids ?? q.t.map((t) => t.document.uuid) }), wait(12000)]); } catch (x) { err = String(x?.stack ?? x).slice(0, 300); }
  for (let i = 0; i < 80 && globalThis.__MOVE_LAST?.wallMs == null; i++) await wait(100);
  await wait(400); clearInterval(iv);
  const r = globalThis.__MOVE_LAST, tl = globalThis.__oniTimelineLast;
  out.moves[k] = { err, gate: r?.gate, total: r?.total, wall: r?.wallMs, warn: r?.warnings, fps: tl?.ranMs ? Math.round(tl.frames / tl.ranMs * 1000) : null, shots, pos: [q.c, ...q.t].map((t) => [Math.round(t.mesh?.position?.x - t.center.x), t.mesh?.alpha]) };
}
return out;
