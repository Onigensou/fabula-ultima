// Symbolist wave 2 (feat/symbolist): the data symbols and the small hooks. Runner only, same command line as symbolist-w1.js.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], fights: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
out.lines = []; const oL = console.log; console.log = (...a) => { const s = a.map((x) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return ""; } })())).join(" "); if (/Revenge|sy_rv|hit_by_action|Barrage|applied .* dmg to/.test(s) && out.lines.length < 200) out.lines.push(s.slice(0, 260)); return oL(...a); };
const oE = console.error; console.error = (...a) => { const s = a.map((x) => (typeof x === "string" ? x : x?.stack ?? x?.message ?? "")).join(" "); if (!/Invalid Asset/.test(s)) out.errors.push(s.slice(0, 300)); return oE(...a); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const B = `/modules/${NS}/scripts/battle-director/`;
const mig = await import(`/modules/${NS}/data-migrations/2026-11-29-symbolist-wave2.js`);
const m1 = await mig.migrate(game, () => {}), m2 = await mig.migrate(game, () => {});
out.mig = m1.summary.slice(0, 600);
ok("migration idempotent", /already in place/.test(m2.summary), m2.summary.slice(0, 300));
const [S, SF, SN, TS] = await Promise.all(["symbols.js", "skill-formulas.js", "snapshot.js", "target-survey.js"].map((f) => import(B + f)));
const zarg = game.actors.getName("Zarg"), hina = game.actors.getName("Hina"), keren = game.actors.getName("Keren"), hound = game.actors.getName("Hellhound");
const put = async (actor, code) => { const t = S.symbolTemplate(code); if (!t) throw new Error("no template " + code); const o = t.toObject(); delete o._id; o.flags[NS].directorAppliedBy = { reactorActorUuid: zarg.uuid };
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [o]); await wait(250); return ae; };
const step = async (n, f) => { try { await f(); } catch (e) { ok(n, false, String(e?.stack ?? e).slice(0, 400)); } };
const P = (a) => a.system.props;

await step("binding", async () => {
  const before = P(hina).dex_current, base = P(hina).dex_base, d0 = P(hina).defense;
  const [up] = await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "T up", changes: [{ key: "dex_current", mode: 2, priority: 1, value: "2" }] }]); await wait(300);
  const boosted = P(hina).dex_current; const ae = await put(hina, 500); const bound = P(hina).dex_current, d1 = P(hina).defense;
  ok("Binding: a boosted die reads as its base", Number(boosted) > Number(base) && Number(bound) === Number(base), { before, base, boosted, bound, d0, d1 });
  await up.delete(); const [dn] = await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "T down", changes: [{ key: "dex_current", mode: 2, priority: 1, value: "-2" }] }]); await wait(300);
  ok("Binding: a lowered die stays lowered", Number(P(hina).dex_current) === Number(before) - 2, P(hina).dex_current);
  await dn.delete(); await ae.delete(); await wait(300); ok("Binding: gone with the symbol", String(P(hina).dex_current) === String(before), P(hina).dex_current);
});
await step("protection", async () => {
  const a0 = P(hound).affinity_7, f0 = P(hound).affinity_6; const ae = await put(hound, 1406), a1 = P(hound).affinity_7; await ae.delete();
  const ae2 = await put(hound, 1405), f1 = P(hound).affinity_6; await ae2.delete();
  out.prot = { a0, a1, f0, f1 }; const want = (v) => (v === "IM" || v === "AB" ? v : v === "VU" ? "NA" : "RS");
  ok("Protection: Resistance, by the affinity rule", a1 === want(a0 || "NA") && f1 === want(f0 || "NA"), out.prot);
});
await step("weakness", async () => {
  const ae = await put(hound, 1906);   // Ice
  const r = (el, raw) => SF.resolveIncomingReduction({ actor: hound, elementType: el, raw }).value;
  out.weak = { ice: r("ice", 20), fire: r("fire", 20), zero: r("ice", 0), v: P(hound).damage_receiving_mod_ice }; await ae.delete();
  const base = SF.resolveIncomingReduction({ actor: hound, elementType: "ice", raw: 20 }).value;
  ok("Weakness: +5 of its type only", out.weak.ice === base + 5 && out.weak.fire === SF.resolveIncomingReduction({ actor: hound, elementType: "fire", raw: 20 }).value, { ...out.weak, base });
  ok("Weakness: an attack that deals no damage still deals none", out.weak.zero === 0, out.weak.zero);
});
await step("despair", async () => {
  const ae = await put(hina, 700); const h = SF.applyHealReceiving(hina, 21), m = SF.applyMpReceiving?.(hina, 21), k = SF.healReceivingMultiplier(hina); await ae.delete();
  ok("Despair: halved", k === 0.5, { h, m, k, fns: Object.keys(SF).filter((n) => /receiv/i.test(n)) });
});
await step("flux", async () => {
  const c0 = P(hina).condition_slow; const ae = await put(hina, 1103), c1 = P(hina).condition_slow; await ae.delete();
  const [im] = await hina.createEmbeddedDocuments("ActiveEffect", [{ name: "T im", changes: [{ key: "condition_slow", mode: 5, priority: 20, value: "IM" }] }]); await wait(250);
  const ae2 = await put(hina, 1107), c2 = P(hina).condition_slow; await ae2.delete(); await im.delete();
  ok("Flux: gains immunity / loses it", c1 === "IM" && c2 === "NA", { c0, c1, c2 });
});
await step("enmity", async () => {
  const hp = P(hina).current_hp, ae = await put(hina, 1000); const f1 = SN.getTargetSideForcedInclude(hina);
  await hina.update({ "system.props.current_hp": 1 }); const f2 = SN.getTargetSideForcedInclude(hina).map((x) => [...x.ranges]);
  const el = [{ tokenUuid: "t", actorUuid: hina.uuid, name: "Hina", disposition: 1, forcedInclude: SN.getTargetSideForcedInclude(hina).map((x) => ({ aeName: x.aeName, ranges: [...x.ranges] })) }];
  const pin = (k, r) => SN.collectForcedIncludeTargets(el, r, hound, k).length;
  out.enmity = { f1: f1.length, f2, melee: pin("attack", "Melee"), spell: pin("spell", ""), buff: pin(null, "") };
  await hina.update({ "system.props.current_hp": hp }); await ae.delete();
  ok("Enmity: only in Crisis; attacks and offensive spells", f1.length === 0 && out.enmity.melee === 1 && out.enmity.spell === 1 && out.enmity.buff === 0, out.enmity);
});
await step("sorcery", async () => {
  ok("Sorcery: numbers", S.sorceryTotal(20, 1) === 15 && S.sorceryTotal(20, 3) === 5 && S.sorceryTotal(20, 9) === 5 && S.sorceryTotal(5, 1) === 5 && S.sorceryTotal(0, 1) === 0 && S.sorceryTotal(8, 1) === 5);
});
await step("prosperity", async () => {
  const z = Number(P(hina).zenit) || 0, fp = Number(P(hina).fabula_point) || 0, ae = await put(hina, 1300); await hina.update({ "system.props.fabula_point": 2 });
  const IC = await import(B + "invoke/invoke-core.js"); await IC.payPoint(hina); await wait(300);
  ok("Prosperity: +100 zenit on an invoke", Number(P(hina).zenit) === z + 100 && Number(P(hina).fabula_point) === 1, { z, now: P(hina).zenit });
  await ae.delete(); await IC.payPoint(hina); await wait(200); ok("Prosperity: nothing without the symbol", Number(P(hina).zenit) === z + 100); await hina.update({ "system.props.zenit": z, "system.props.fabula_point": fp });
});
await step("growth", async () => {
  const sp = keren.items.find((i) => /up to three/i.test(i.system.props.skill_target ?? "") && /spell/i.test(i.system.props.skill_type ?? "")) ?? game.items.find((i) => /up to three/i.test(i.system.props.skill_target ?? "") && /spell/i.test(i.system.props.skill_type ?? ""));
  const fn = Object.keys(TS).find((k) => /count/i.test(k) && typeof TS[k] === "function"); out.growthFns = Object.keys(TS); out.growthSpell = sp?.name ?? null;
  ok("Growth: a spell to test with", !!sp, out.growthFns);
});
await step("rebellion", async () => {
  const ae = await put(hina, 1500); const no = S.rebellionActive(hina); const tok = canvas.scene.tokens.find((t) => t.actor && t.actor.name === "Test Target Enemy");
  await tok.actor.update({ "system.props.isVillain": true }); await game.scenes.get(canvas.scene.id)?.activate?.().catch?.(() => {}); const yes = S.rebellionActive(hina); await tok.actor.update({ "system.props.isVillain": false }); await ae.delete();
  const L = globalThis.ONI?.CheckRequester?.ContestLogic ?? globalThis.ONI?.ContestLogic; out.logic = Object.keys(globalThis.ONI ?? {});
  ok("Rebellion: only with a Villain present", no === false && yes === true, { no, yes });
});

out.errors = [...new Set(out.errors)].slice(0, 15);
return out;
