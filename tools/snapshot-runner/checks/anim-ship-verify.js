// anim-ship-verify (2026-12-06): play Nidhogg's STORED Wailing Inhale + Terrifier animation_script through the real
// path (director-animation.js playSkillAnimation -> resolveAnimationSpec reads the WORLD ITEM), on a snapshot cut from
// the world AFTER the ship write. Asserts the precondition (sha256 of the stored raw script == the shipped sha).
//
//   node tools/snapshot-runner/bin/build-snapshot.mjs --profile wailing --snapshot snap-ship
//   FVTT_GPU=true FVTT_NO_THROTTLE=true node tools/with-slot.mjs --owner anim-ship-verify -- node tools/snapshot-runner/bin/run.mjs \
//      --snapshot snap-ship --port 30125 --canvas full --eval tools/snapshot-runner/checks/anim-ship-verify.js --dump tools/snapshot-runner/results/anim-ship-verify.json
const NS = "fabula-ultima-companion";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BD = `/modules/${NS}/scripts/battle-director/`;
const SFX = `/modules/${NS}/scripts/conflict-event/soul-fx/`;
const anim = await import(BD + "director-animation.js");
const intake = await import(SFX + "soul-fx-intake.js");
const out = { asserts: [], notes: [] };
const ok = (name, cond, got) => out.asserts.push({ name, ok: !!cond, got });
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

// ---- wait for boot migrations to stop writing items ----
{ let last = performance.now(); const h = Hooks.on("updateItem", () => { last = performance.now(); }); const t0 = performance.now();
  while (performance.now() - last < 8000 && performance.now() - t0 < 180000) await sleep(500); Hooks.off("updateItem", h); }
if (game.paused) await game.togglePause(false, true);

// ---- capture: console, errors, audio ----
const cap = { errors: [], warns: [], audio: [] };
const origErr = console.error, origWarn = console.warn;
console.error = (...a) => { cap.errors.push(a.map((x) => String(x?.stack ?? x)).join(" ").slice(0, 400)); origErr.apply(console, a); };
console.warn = (...a) => { cap.warns.push(a.map((x) => String(x?.stack ?? x)).join(" ").slice(0, 400)); origWarn.apply(console, a); };
window.addEventListener("error", (e) => cap.errors.push("window.error: " + (e.message ?? e)));
window.addEventListener("unhandledrejection", (e) => cap.errors.push("unhandledrejection: " + String(e.reason?.stack ?? e.reason).slice(0, 400)));
const origPlay = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function (...a) { cap.audio.push({ src: this.currentSrc || this.src, via: "media.play" }); return origPlay.apply(this, a); };
try {
  const AH = foundry.audio.AudioHelper; const oAH = AH.play;
  AH.play = function (data, ...rest) { cap.audio.push({ src: data?.src, via: "AudioHelper.play" }); return oAH.call(this, data, ...rest); };
} catch (e) { out.notes.push("AudioHelper hook failed " + e); }

// ---- stage ----
const find = (n) => game.actors.getName(n) ?? game.actors.find((a) => a.name.includes(n));
const dragonA = find("Nidhogg, Dragon King"), kerenA = find("Keren"), hinaA = find("Hina");
const tmpl = game.actors.find((a) => a.flags?.[NS]?.conflictObject === "soul-fragment");
if (!dragonA || !kerenA || !tmpl) return { error: "missing actor", dragon: !!dragonA, keren: !!kerenA, tmpl: !!tmpl };
const wi = dragonA.items.get("nSU9wB3j93CqL96G"), ter = dragonA.items.get("LJZTD7qReWt3NgvS");
ok("items exist by id on the world actor", wi?.name === "Wailing Inhale" && ter?.name === "Terrifier", [wi?.name, ter?.name, dragonA.id]);
const sc = canvas.scene, G = sc.grid.size;
const stage = sc.flags?.[NS]?.conflict?.stage ?? { x: sc.dimensions.sceneRect.x, y: sc.dimensions.sceneRect.y, w: sc.dimensions.sceneRect.width, h: sc.dimensions.sceneRect.height };
const ref = (x, y) => ({ x: stage.x + x * stage.w / 1682, y: stage.y + y * stage.h / 788 });
const at = (td, c) => { td.x = Math.round(c.x - (td.width * G) / 2); td.y = Math.round(c.y - (td.height * G) / 2); td.hidden = false; return td; };
const old = sc.tokens.map((t) => t.id); if (old.length) await sc.deleteEmbeddedDocuments("Token", old);
const dTd = (await dragonA.getTokenDocument({})).toObject(); dTd.texture.scaleX = -Math.abs(Number(dTd.texture.scaleX) || 1); dTd.disposition = -1;
const kTd = (await kerenA.getTokenDocument({})).toObject(); { const bs = String(kerenA.system?.props?.sprite_battle ?? "").trim(); if (bs) kTd.texture.src = bs; } kTd.disposition = 1;
const [dragonDoc, kerenDoc] = await sc.createEmbeddedDocuments("Token", [at(dTd, ref(305, 370)), at(kTd, ref(1280, 330))]);
await sleep(2000);
async function mkFrag(owner, ownerDoc, nm, fx, fy) {
  const f = (await tmpl.getTokenDocument({})).toObject();
  f.name = nm; f.alpha = 0.9; f.disposition = -1;
  f.texture = { ...f.texture, tint: "#a6ff9c", src: ownerDoc.texture.src, scaleX: -Math.abs(ownerDoc.texture.scaleX ?? 1), scaleY: ownerDoc.texture.scaleY ?? 1 };
  f.flags = { ...f.flags, [NS]: { ...(f.flags?.[NS] ?? {}), soulFragment: true, soulFragmentOwner: owner.uuid, conflictSpawned: true, turnsPerRound: 0 } };
  const [d] = await sc.createEmbeddedDocuments("Token", [at(f, { x: stage.x + stage.w * fx, y: stage.y + stage.h * fy })]);
  try { await d.actor.update({ name: nm, "system.props.max_hp": 70, "system.props.current_hp": 70 }); } catch {}
  return d;
}
const fragDoc = await mkFrag(kerenA, kerenDoc, "Keren's Soul Fragment", 0.40, 0.42);
await mkFrag(hinaA ?? kerenA, kerenDoc, "Hina's Soul Fragment", 0.34, 0.62);
try { const v = FUCompanion.api.camera.restViewFor(sc); canvas.stage.pivot.set(v.x, v.y); canvas.stage.scale.set(v.scale, v.scale); } catch {}
await sleep(4000);

// ---- precondition: stored script == shipped sha ----
const SHIPPED = { wi: "a8c1a0a0", ter: "94908ef0" };
async function pre(item, key) {
  const raw = String(item.system.props.animation_script ?? "");
  const s = await sha(raw);
  const spec = await anim.resolveAnimationSpec({ skillUuid: item.uuid });
  const specSha = await sha(spec.script ?? "");
  const urls = String(item.system.props.animation_preload_urls ?? "").split(/\s+/).filter(Boolean);
  const stat = [...new Set([...(spec.script ?? "").matchAll(/https?:\/\/[^\s"'`\\)]+\.(?:ogg|mp3|wav|webm|m4a)/g)].map((m) => m[0]))];
  ok(`${key}: stored raw sha256 starts ${SHIPPED[key]}`, s.startsWith(SHIPPED[key]), { sha: s.slice(0, 16), len: raw.length });
  ok(`${key}: resolveAnimationSpec hasScript from the world item`, spec.hasScript && spec.script.length > 20000, { hasScript: spec.hasScript, len: spec.script?.length, specSha: specSha.slice(0, 16), timingMode: spec.timingMode });
  return { raw: undefined, rawSha: s.slice(0, 16), specSha: specSha.slice(0, 16), specLen: spec.script?.length, preload: urls, staticSoundUrls: stat };
}
out.pre = { wi: await pre(wi, "wi"), ter: await pre(ter, "ter") };

// ---- play ----
async function play(item, key, targets) {
  const e0 = cap.errors.length, w0 = cap.warns.length, a0 = cap.audio.length;
  const t0 = performance.now();
  const r = await anim.playSkillAnimation({ skillUuid: item.uuid, casterTokenUuid: dragonDoc.uuid, targetTokenUuids: targets });
  const tGate = Math.round(performance.now() - t0);
  const end = await Promise.race([r?.endPromise?.then?.(() => "ended") ?? "no-endPromise", sleep(45000).then(() => "timeout")]);
  const ms = Math.round(performance.now() - t0);
  await sleep(2500);   // late sfx / cleanup
  const audio = cap.audio.slice(a0).map((x) => x.src);
  const res = { returned: r && { played: r.played, reason: r.reason }, gateMs: tGate, endMs: ms, end, newErrors: cap.errors.slice(e0), newWarns: cap.warns.slice(w0), audio: [...new Set(audio)], audioRaw: audio.length };
  ok(`${key}: played`, r?.played === true, r);
  ok(`${key}: ran to completion (endPromise settled before 45 s timeout)`, end === "ended", { end, ms });
  ok(`${key}: no console error / unhandled rejection`, res.newErrors.length === 0, res.newErrors);
  ok(`${key}: no 'animation script threw' warning`, !res.newWarns.some((w) => /threw/i.test(w)), res.newWarns.slice(0, 5));
  const pre_ = out.pre[key];
  const reqSet = new Set(res.audio), preSet = new Set(pre_.preload), statSet = new Set(pre_.staticSoundUrls);
  res.requestedNotPreloaded = [...reqSet].filter((u) => !preSet.has(u));
  res.preloadedNotRequested = [...preSet].filter((u) => !reqSet.has(u));
  res.staticNotPreloaded = [...statSet].filter((u) => !preSet.has(u));
  ok(`${key}: >=1 sound requested`, reqSet.size >= 1, [...reqSet]);
  ok(`${key}: every preload URL was requested`, res.preloadedNotRequested.length === 0, res.preloadedNotRequested);
  ok(`${key}: no requested sound missing from preload`, res.requestedNotPreloaded.length === 0, res.requestedNotPreloaded);
  ok(`${key}: script's static sound URLs all in preload`, res.staticNotPreloaded.length === 0, res.staticNotPreloaded);
  ok(`${key}: no Scream / laugh / Devil sound requested`, ![...reqSet, ...pre_.staticSoundUrls, ...pre_.preload].some((u) => /scream|laugh|devil/i.test(u)), [...reqSet]);
  return res;
}
out.wi = await play(wi, "wi", [fragDoc.uuid]);
await sleep(1500);
out.ter = await play(ter, "ter", [dragonDoc.uuid]);

// ---- Wailing Inhale RESOLVE (simulate: engine path, writes captured not committed) -> AE -> loop ----
try {
  const T = FUCompanion.api.test;
  const sim = await T.runDirectorSkillSimulate({ skillUuid: wi.uuid, casterTokenUuid: dragonDoc.uuid, targetTokenUuids: [fragDoc.uuid], force: { hit: true } });
  out.sim = { ok: sim?.ok, reason: sim?.reason, resolveError: sim?.resolveError, aeCreates: sim?.captures?.aeCreates, perActorWrites: sim?.perActorWrites };
  const aes = sim?.captures?.aeCreates ?? [];
  const inh = aes.find((a) => /Soul Inhaled/i.test(a.name ?? ""));
  ok("wi RESOLVE (simulate) creates 'Soul Inhaled' on the marked fragment", !!inh, { inh: inh && { parent: inh.parentName, parentUuid: inh.parentUuid, flags: inh.flags } });
  if (inh) {
    const fragActor = () => canvas.tokens.get(fragDoc.id)?.document?.actor;
    const targetActor = (inh.parentUuid && await fromUuid(inh.parentUuid).catch(() => null)) || fragActor();
    const base = intake.liveIntakeLoops();
    const data = { name: inh.name, img: inh.img ?? "icons/svg/aura.svg", origin: inh.origin ?? `Actor.${dragonA.id}.Item.${wi.id}`, flags: foundry.utils.deepClone(inh.flags ?? {}), changes: foundry.utils.deepClone(inh.changes ?? []), statuses: inh.statusIds ?? [] };
    out.aeData = { name: data.name, origin: data.origin, flags: data.flags, nChanges: data.changes.length, parent: targetActor?.name, sameAsFragToken: targetActor?.id === fragActor()?.id };
    const [eff] = await targetActor.createEmbeddedDocuments("ActiveEffect", [data]);
    let peak = null; const tEnd = performance.now() + 4500;
    while (performance.now() < tEnd) {
      await sleep(250);
      const S = globalThis.__FU_SOUL_FX__?.status?.(); const f = (S?.fires ?? []).find((x) => x.intake);
      if (f && (!peak || f.intake.out > peak.out)) peak = { k: f.intake.k, out: f.intake.out, air: f.intake.air, swirl: f.intake.swirl, target: f.intake.target, loops: intake.liveIntakeLoops() };
    }
    ok("AE on the marked target + linger loop started", !!targetActor.effects.get(eff.id) && intake.liveIntakeLoops() > base && peak && peak.out > 0, { peak, loops: intake.liveIntakeLoops(), base });
    await targetActor.deleteEmbeddedDocuments("ActiveEffect", [eff.id]);
    const tRel = performance.now(); while (intake.liveIntakeLoops() > base && performance.now() - tRel < 15000) await sleep(100);
    ok("loop stops after the AE is removed", intake.liveIntakeLoops() === base, { loops: intake.liveIntakeLoops(), releaseMs: Math.round(performance.now() - tRel) });
  }
} catch (e) { ok("wi sim/loop section ran without throwing", false, String(e?.stack ?? e).slice(0, 800)); }

out.allOk = out.asserts.every((a) => a.ok);
out.failed = out.asserts.filter((a) => !a.ok).map((a) => a.name);
return out;
