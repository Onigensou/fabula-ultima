// Nidhogg "Requiem of Soul" + Wailing Breath crystal gate + ENEMY_COUNT_LACKING_ headless check (Snapshot Runner, snap-noxa).
// Spec: tools/handoffs/nidhogg-requiem-author.md "Headless asserts (gate summary)" P0, A-J. Prepend the author emit + arm:
//   node tools/fvtt-playwright/scripts/_author-nidhogg-requiem.mjs --emit $S/rq-emit.js
//   ( echo 'globalThis.__ARM="S";'; cat $S/rq-emit.js; cat tools/snapshot-runner/checks/nidhogg-requiem.js ) > $S/rq-S.js
//   (cd tools/fvtt-playwright && node ../snapshot-runner/bin/run.mjs --snapshot snap-noxa --port 30152 --canvas off --eval $S/rq-S.js --dump $S/out-S.json)
//   arm R: same with __ARM="R" and --time-warp 20 (REAL battle director via X.sim.run).
// Arm S = runDirectorSkillSimulate casts (A, B, C, E, intent; DIRECT harness path, synthetic director, nothing commits).
// Arm R = real Battle Director: P0, identifier (F) via the real evaluatePatternFormula, AI pools (G) via the real
//   ActionReader stages with the real combat/combatant, WB gate (H), and ONE real brain-picked Requiem cast (A/B/D/E real path).
const NS = "fabula-ultima-companion";
const ARM = String(globalThis.__ARM ?? "S").toUpperCase();
const X = FUCompanion.api.experimental;
const M = "/modules/fabula-ultima-companion/scripts/";
const J = (v) => { try { return JSON.parse(JSON.stringify(v, (k, x) => (x && typeof x === "object" && x.documentName ? x.uuid ?? x.name : x))); } catch { return String(v); } };
const out = { arm: ARM, asserts: [], notes: {}, errs: {} };
const A = (id, ok, info) => out.asserts.push({ id, ok: !!ok, info: info === undefined ? null : J(info) });
const EQ = (id, got, want) => A(id, JSON.stringify(got) === JSON.stringify(want), { got, want });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realWait = async (cond, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { try { if (await cond()) return true; } catch {} await sleep(300); } return false; };
const T0 = performance.now(); const ts = () => +((performance.now() - T0) / 1000).toFixed(1);
const finish = () => { const f = out.asserts.filter((a) => !a.ok); out.pass = out.asserts.length - f.length; out.fail = f.length; out.failed = f.map((a) => a.id); out.wallS = ts(); return out; };
if (game.paused) await game.togglePause(false, true);
const RQ = "Requiem of Soul";

// ── P: author preconditions (both arms) ──
const AU = typeof __AUTHOR === "undefined" ? null : __AUTHOR;
const pre = AU?.preflight ?? AU?.r?.preflight ?? {};
out.author = AU ? { error: AU.error ?? null, bad: AU.bad ?? null, steps: AU.steps ?? null, item: AU.item ?? null, pattern: AU.pattern ? { ...AU.pattern, wbRowReadBack: undefined } : null, preflight: pre, otherItemsUnchanged: AU.otherItemsUnchanged ?? null } : null;
A("P author ran, no error / refusal", AU && !AU.error && !!AU.item?.id, out.author && { error: out.author.error, bad: out.author.bad });
if (!AU || AU.error) return finish();
EQ("P preflight undeclaredProps []", pre.undeclaredProps ?? null, []);
EQ("P preflight undeclaredCols []", pre.undeclaredCols ?? null, { reaction_config_table: [], effect_table: [] });
EQ("P preflight undeclaredPatternCols []", pre.undeclaredPatternCols ?? null, []);
A("P preflight options all true / 'text field'", pre.options && Object.values(pre.options).every((v) => v === true || v === "text field"), pre.options);
EQ("P Poisoned / Envenomed library count 1/1", [pre.poisonedTemplate?.count ?? null, pre.envenomedTemplate?.count ?? null], [1, 1]);
EQ("P engineVocab BOSS_CYCLE / CUR_MP / ENEMY_COUNT_LACKING_ family", [pre.engineVocab?.BOSS_CYCLE ?? null, pre.engineVocab?.CUR_MP ?? null, pre.engineVocab?.aiIdentifierFamily ?? null], [true, true, true]);
EQ("P cost flat 100 (x1, x3)", [pre.cost?.mp_x1 ?? null, pre.cost?.mp_x3 ?? null], [100, 100]);
EQ("P item.mismatch [] / strayRows []", [AU.item?.mismatch ?? null, AU.item?.strayRows ?? null], [[], { reaction_config_table: [], effect_table: [] }]);
EQ("P pattern othersUnchanged / wbOtherColsUnchanged / otherItemsUnchanged", [AU.pattern?.othersUnchanged ?? null, AU.pattern?.wbOtherColsUnchanged ?? null, AU.otherItemsUnchanged ?? null], [true, true, true]);
out.notes.animationKeys = AU.item?.animationKeys ?? null;
const nid = game.actors.get("UfL16aNJqFM6Zw55");
const baseRq = () => nid?.items?.getName(RQ);
{
  const p = baseRq()?._source?.system?.props ?? {};
  const et = p.effect_table ?? {};
  EQ("P0 Requiem effect_table 4 rows read back (chain/save_check/apply_ae x2)", Object.keys(et).sort().map((k) => et[k].effect_kind), ["chain", "save_check", "apply_ae", "apply_ae"]);
  const t = nid._source.system.props.action_pattern_table ?? {};
  const row = (n) => Object.entries(t).find(([, v]) => v?.action_pattern_name === n && !v.$deleted);
  EQ("P0 WB string read back", row("Wailing Breath")?.[1]?.action_pattern_string ?? null, "CUR_MP >= 300 && BOSS_CYCLE >= 1");
  EQ("P0 Requiem row: formula / string / prio 5 / cd 0", (([, v] = []) => v ? [v.action_pattern_condition, v.action_pattern_string, v.action_pattern_priority, v.action_pattern_cooldown] : null)(row(RQ)), ["formula", "ENEMY_COUNT_LACKING_POISONED__ENVENOMED >= 2", "5", "0"]);
}
const lib = (name) => { const hits = []; for (const it of game.items) if (it.type === "activeEffectContainer") for (const e of it.effects) if (e.name === name) hits.push({ container: it.name, data: e.toObject() }); return hits; };
const libP = lib("Poisoned"), libE = lib("Envenomed");
// DHsoSawNEZAxsnQ9 / StnYeDADYo2xX99O are the STATUS ids (statuses[]), not the AE _ids (check fix after run 2).
EQ("P library hits Poisoned/Envenomed in Debuff, statuses [DHsoSawNEZAxsnQ9] / [StnYeDADYo2xX99O]", [libP.length, libE.length, libP[0]?.container, libE[0]?.container, libP[0]?.data?.statuses ?? null, libE[0]?.data?.statuses ?? null], [1, 1, "Debuff", "Debuff", ["DHsoSawNEZAxsnQ9"], ["StnYeDADYo2xX99O"]]);
const aeData = (h) => { const d = foundry.utils.deepClone(h.data); delete d._id; return d; };
const IM_AE = (both = true) => ({ name: "RQ Test IM", changes: [{ key: "condition_poisoned", mode: 5, value: "IM" }, ...(both ? [{ key: "condition_envenomed", mode: 5, value: "IM" }] : [])] });
const NOX_AE = () => ({ name: "Nox Servant (RQ test)", changes: [{ key: "cannot_be_targeted_by", mode: 5, value: "opponent", priority: 50 }], flags: { [NS]: { noxServant: true } } });

// ── CheckRequester stub (both arms). Real CR saved; every swap restored in finally and asserted at the end ──
const realCR = globalThis.ONI?.CheckRequester ?? null;
let crCalls = [];
const stubCR = (kind) => {
  const base = globalThis.ONI.CheckRequester;
  globalThis.ONI.CheckRequester = { ...base, request: async (uuids, opts = {}) => {
    const call = { uuids: [...uuids], attrA: opts.attrA, attrB: opts.attrB, dl: opts.dl, mode: opts.mode, results: null }; crCalls.push(call);
    let res;
    if (kind === "silent") res = await base.request(uuids, { ...opts, mode: "silent" });
    else if (kind === "empty") res = [];
    else if (typeof kind === "function") res = uuids.map((u) => { const total = kind(u); return { actorUuid: u, total, pass: total >= Number(opts.dl) }; });
    else res = uuids.map((u) => ({ actorUuid: u, total: kind === "pass" ? 20 : 5, pass: kind === "pass" }));
    call.results = J(res); return res; } };
  return () => { globalThis.ONI.CheckRequester = base; };
};

if (ARM === "S") {
  const SI = await import(M + "battle-director/skill-intent.js");
  const T = FUCompanion.api.test;
  const pcs = ["Hina", "Keren", "Blanche", "Zarg"].map((n) => game.actors.getName(n));
  const hound = game.actors.getName("Hellhound");
  const scene = canvas?.scene ?? game.scenes.getName("Training Ground");
  const gs = scene.grid.size;
  const mk = (a, x, y, disp) => ({ ...a.prototypeToken.toObject(), actorId: a.id, x: x * gs, y: y * gs, disposition: disp, hidden: false });
  const toks = await scene.createEmbeddedDocuments("Token", [mk(nid, 3, 6, -1), mk(hound, 3, 9, -1), ...pcs.map((a, i) => mk(a, 10, 3 + i * 2, 1))]);
  const [nidTok, houndTok, hinaT, kerenT, blancheT, zargT] = toks; const P4 = [hinaT, kerenT, blancheT, zargT];
  await sleep(800);
  const NA = () => nidTok.actor; const rq = () => NA().items.getName(RQ);
  const nm = (u) => toks.find((t) => t.uuid === u || t.actor?.uuid === u)?.name ?? u;
  const mp0 = Math.floor(Number(NA().system.props.current_mp)) || 0;
  out.notes.setup = { rqOnToken: !!rq(), nidLinked: !!nidTok.actorLink, mp0, pcUuids: P4.map((t) => t.actor.uuid), gameCombat: game.combat?.id ?? null };
  A("P Requiem visible on Nidhogg's TOKEN actor; MP >= 100", !!rq() && mp0 >= 100, out.notes.setup);
  const runSim = async (label, targets, kind, extra = {}) => {
    crCalls = []; const l0 = (globalThis.__bdLog ?? []).length;
    const restore = stubCR(kind); let res;
    try { res = await T.runDirectorSkillSimulate({ skillUuid: (extra.skill ?? rq()).uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: targets.map((t) => t.uuid), force: extra.force ?? { rA: 5, rB: 4 }, liveCost: true, preApply: extra.preApply ?? [] }); }
    catch (e) { res = { ok: false, threw: String(e?.stack ?? e).slice(0, 600) }; }
    finally { restore(); }
    const ar = res.actionResult ?? {}, cap = res.captures ?? {};
    const r = { ok: res.ok, threw: res.threw ?? null, reason: res.reason ?? null, resolveError: res.resolveError ? String(res.resolveError.message ?? res.resolveError) : null,
      kind: ar.kind, skillType: ar.skillType, isCheck: ar.isCheck ?? null, roll: ar.roll ?? null, costSerialized: ar.costSerialized ?? null, intent: ar.actionIntent ?? ar.intent ?? null,
      rows: (ar.perTargetResults ?? []).map((p) => ({ t: nm(p.tokenUuid), hit: p.hit ?? null, damage: p.damage ?? null })),
      creates: (cap.aeCreates ?? []).map((c) => ({ on: nm(c.parentUuid), pu: c.parentUuid, name: c.name, st: c.statusIds, lbl: c.flags?.[NS]?.directorAppliedBy?.effectLabel ?? null })),
      updates: (cap.aeUpdates ?? []).map((u) => ({ on: nm(u.parentUuid), name: u.aeName })), deletes: (cap.aeDeletes ?? []).map((u) => ({ on: nm(u.parentUuid), name: u.aeName })),
      hpWrites: (cap.actorUpdates ?? []).filter((w) => w.actorUuid !== NA().uuid && JSON.stringify(w.patch ?? {}).includes("current_hp")).map((w) => nm(w.actorUuid)),
      mpWrites: (cap.actorUpdates ?? []).filter((w) => w.actorUuid === NA().uuid).map((w) => w.patch?.["system.props.current_mp"] ?? w.patch?.system?.props?.current_mp).filter((v) => v != null),
      calls: crCalls.map((c) => ({ n: c.uuids.map(nm), attrA: c.attrA, attrB: c.attrB, dl: c.dl, mode: c.mode, res: (c.results ?? []).map((x) => `${nm(x.actorUuid)}:${x.total}:${x.pass}`) })),
      log: (globalThis.__bdLog ?? []).slice(l0).filter((l) => /save_check|step-failed|rq_|no-targets|Requiem/.test(String(l))).slice(-14).map((l) => String(l).slice(0, 240)),
      preApplied: (res.preApplied ?? []).length };
    out.notes[label] = r;
    A(`S ${label}: simulate ok, no throw/resolveError`, r.ok && !r.threw && !r.resolveError, { threw: r.threw, re: r.resolveError, reason: r.reason });
    return r;
  };
  const on = (r, t, name) => r.creates.filter((c) => c.pu === t.actor.uuid && (!name || c.name === name)).length;
  const per = (r) => P4.map((t) => `${on(r, t, "Poisoned")}${on(r, t, "Envenomed")}`);
  try {
    // A + B all fail (4 targets) + H stamps + E 4-target cost
    const f = await runSim("allFail", P4, "fail");
    EQ("A kind Skill / skillType Spell", [f.kind, f.skillType], ["Skill", "Spell"]);
    A("A no accuracy check (isCheck falsy, no hit rows true)", !f.isCheck && !f.rows.some((x) => x.hit === true), { isCheck: f.isCheck, roll: f.roll, rows: f.rows });
    EQ("A 0 HP (damage) writes on targets", f.hpWrites, []);
    EQ("B stub: one call, 4 slots = the 4 PCs, MIG/WLP, dl 16", f.calls.map((c) => [c.n.length, c.attrA, c.attrB, c.dl]), [[4, "MIG", "WLP", 16]]);
    EQ("B all fail: Poisoned+Envenomed exactly 1 each per PC", per(f), ["11", "11", "11", "11"]);
    EQ("B all fail: 8 creates total, none on Nidhogg / Hellhound", [f.creates.length, on(f, nidTok), on(f, houndTok)], [8, 0, 0]);
    A("H statuses: Poisoned DHsoSawNEZAxsnQ9-lib statuses / Envenomed lib statuses; labels rq_poison / rq_envenom", f.creates.length === 8 && f.creates.every((c) => c.lbl === (c.name === "Poisoned" ? "rq_poison" : "rq_envenom") && JSON.stringify(c.st) === JSON.stringify((c.name === "Poisoned" ? libP : libE)[0]?.data?.statuses)), f.creates.map((c) => [c.on, c.name, c.st, c.lbl]));
    EQ("E 4 targets: costSerialized mp 100; ONE current_mp write = MP-100", [f.costSerialized?.mp ?? null, f.mpWrites], [100, [mp0 - 100]]);
    out.notes.intentAr = f.intent;
    const p = await runSim("allPass", P4, "pass");
    EQ("B all pass: 0 AE creates", p.creates.length, 0);
    out.notes.allPassReasonSeen = p.log.some((l) => /step-failed:rq_poison:no-targets/.test(l));
    const mx = await runSim("mixed", [hinaT, kerenT], (u) => (u === hinaT.actor.uuid ? 15 : 16));
    EQ("B mixed/DL boundary: Hina total 15 fails (both), Keren total 16 passes (none)", [on(mx, hinaT, "Poisoned"), on(mx, hinaT, "Envenomed"), on(mx, kerenT)], [1, 1, 0]);
    EQ("B mixed: dl sent 16", mx.calls.map((c) => c.dl), [16]);
    const em = await runSim("stubEmpty", P4, "empty");
    EQ("B stub [] -> every target fails (8 creates)", [em.creates.length, ...per(em)], [8, "11", "11", "11", "11"]);
    const sl = await runSim("silentReal", P4, "silent");
    const slRes = sl.calls[0]?.res ?? [];
    A("B one real silent dice run: results for 4 slots, each PC has both iff total < 16", slRes.length === 4 && P4.every((t) => { const x = slRes.find((s) => s.startsWith(t.name + ":")); if (!x) return false; const tot = Number(x.split(":")[1]); return (tot < 16) === (on(sl, t, "Poisoned") === 1 && on(sl, t, "Envenomed") === 1) && (tot >= 16) === (on(sl, t) === 0); }), { res: slRes, per: per(sl), mode: sl.calls[0]?.mode });
    // control: save_dl in page
    const setDl = async (v) => { await baseRq().update({ "system.props.effect_table.1.save_dl": v }); return rq()._source.system.props.effect_table["1"].save_dl; };
    try {
      EQ("B control PRECONDITION token item save_dl 99", await setDl("99"), "99");
      const c99 = await runSim("dl99", P4, "silent");
      EQ("B CONTROL dl 99: all fail (8 creates), dl sent 99", [c99.creates.length, c99.calls[0]?.dl], [8, 99]);
      await setDl("1"); const c1 = await runSim("dl1", P4, "silent");
      EQ("B CONTROL dl 1: all pass (0 creates), dl sent 1", [c1.creates.length, c1.calls[0]?.dl], [0, 1]);
      await setDl("0"); const c0 = await runSim("dl0", P4, "silent");
      out.notes.dl0 = { dlSent: c0.calls[0]?.dl, creates: c0.creates.length };   // `Number(eval) || 10`: a literal 0 becomes DL 10
    } finally { await setDl("16"); }
    EQ("B control restored save_dl 16", rq()._source.system.props.effect_table["1"].save_dl, "16");
    // C already affected
    const c1 = await runSim("prePoisoned", [hinaT], "fail", { preApply: [{ targetActorUuid: hinaT.actor.uuid, data: aeData(libP[0]) }] });
    A("C PRECONDITION pre-Poisoned installed", c1.preApplied === 1, c1.preApplied);
    EQ("C pre-Poisoned fail: 0 Poisoned writes (create/update/delete), 1 Envenomed", [on(c1, hinaT, "Poisoned"), c1.updates.filter((u) => u.name === "Poisoned").length, c1.deletes.filter((u) => u.name === "Poisoned").length, on(c1, hinaT, "Envenomed")], [0, 0, 0, 1]);
    const c2 = await runSim("preBoth", [hinaT], "fail", { preApply: [{ targetActorUuid: hinaT.actor.uuid, data: aeData(libP[0]) }, { targetActorUuid: hinaT.actor.uuid, data: aeData(libE[0]) }] });
    EQ("C pre-both fail: 0 creates (2 pre-applied)", [c2.preApplied, c2.creates.length], [2, 0]);
    const setDup = async (v) => { await baseRq().update({ "system.props.effect_table.2.ae_duplicate_mode": v }); return rq()._source.system.props.effect_table["2"].ae_duplicate_mode; };
    try {
      EQ("C control PRECONDITION ae_duplicate_mode replace", await setDup("replace"), "replace");
      const cr = await runSim("replaceCtl", [hinaT], "fail", { preApply: [{ targetActorUuid: hinaT.actor.uuid, data: aeData(libP[0]) }] });
      A("C CONTROL replace: a Poisoned write appears (update / delete / create)", cr.updates.some((u) => u.name === "Poisoned") || cr.deletes.some((u) => u.name === "Poisoned") || on(cr, hinaT, "Poisoned") > 0, { u: cr.updates, d: cr.deletes, c: cr.creates });
    } finally { await setDup("skip"); }
    EQ("C control restored skip", rq()._source.system.props.effect_table["2"].ae_duplicate_mode, "skip");
    const ci = await runSim("poisonIM", [hinaT], "fail", { preApply: [{ targetActorUuid: hinaT.actor.uuid, data: IM_AE(false) }] });
    EQ("C poisoned-IM fail: no Poisoned, Envenomed lands", [ci.preApplied, on(ci, hinaT, "Poisoned"), on(ci, hinaT, "Envenomed")], [1, 0, 1]);
    // E one target + WB control
    const e1 = await runSim("oneTarget", [blancheT], "fail");
    EQ("E 1 target: costSerialized mp 100; ONE write MP-100", [e1.costSerialized?.mp ?? null, e1.mpWrites], [100, [mp0 - 100]]);
    const wb = await runSim("wbCtl", [hinaT], "fail", { skill: NA().items.getName("Wailing Breath"), force: { hit: true } });
    EQ("E CONTROL WB debits 200", [wb.costSerialized?.mp ?? null, wb.mpWrites.at(-1) ?? null], [200, mp0 - 200]);
    // D direct (info): an explicit Servant target handed to the harness
    const sv = await runSim("servantExplicit", P4, "fail", { preApply: [{ targetActorUuid: zargT.actor.uuid, data: NOX_AE() }] });
    out.notes.servantExplicitDirect = { slots: sv.calls[0]?.n ?? null, zargCreates: on(sv, zargT) };
    // intent
    out.notes.intent = { classify: SI.classifyActionIntent(rq()) };
    EQ("A intent harmful (classifyActionIntent on the token item)", out.notes.intent.classify?.intent ?? out.notes.intent.classify, "harmful");
    await baseRq().update({ "system.props.action_intent": "" });
    try { out.notes.intent.blank = SI.classifyActionIntent(rq()); } finally { await baseRq().update({ "system.props.action_intent": "harmful" }); }
    A("A CONTROL blank action_intent: still harmful (gate expectation; author handoff predicts 'aid')", (out.notes.intent.blank?.intent ?? out.notes.intent.blank) === "harmful", out.notes.intent.blank);
    EQ("A intent restored", rq()._source.system.props.action_intent, "harmful");
  } catch (e) { out.errs.S = String(e?.stack ?? e).slice(0, 1500); A("S ran without throwing", false, out.errs.S); }
  finally { globalThis.ONI.CheckRequester = realCR; try { await scene.deleteEmbeddedDocuments("Token", toks.map((t) => t.id)); } catch {} }
  A("CheckRequester restored to the real object", globalThis.ONI.CheckRequester === realCR && !!realCR?.request, null);
  return finish();
}

// ══════════════════════ ARM R: real Battle Director ══════════════════════
const ARP = M + "action-reader/";
const { ActionReaderCore } = await import(ARP + "actionReader-core.js");
const { resolveActionReaderPerformer } = await import(ARP + "actionReader-resolvePerformer.js");
const { buildActionReaderContext } = await import(ARP + "actionReader-buildContext.js");
const { readActionReaderPatternTable } = await import(ARP + "actionReader-readPatternTable.js");
const { evaluateActionReaderConditions } = await import(ARP + "actionReader-evaluateConditions.js");
const { matchAndPickActionReaderAction } = await import(ARP + "actionReader-matchAndPickAction.js");
const { parseActionReaderTargetRule } = await import(ARP + "actionReader-parseTargetRule.js");
const { buildAndPickActionReaderTargets } = await import(ARP + "actionReader-buildAndPickTargets.js");
const director = () => X.battleDirector.getActiveDirector?.() ?? null;
const dc = () => director()?.dCombat ?? null;
const base = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const cmbs = () => dc()?.combatants ?? [];
const nidC = () => cmbs().find((c) => /Nidhogg, Dragon King/.test(c.actorDoc?.name ?? ""));
const nidA = () => nidC()?.tokenDoc?.actor ?? nidC()?.actorDoc ?? null;
const actOf = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const pcC = (n) => cmbs().find((c) => c.side === "party" && base(c.actorDoc?.name) === n);
const fcombat = () => director()?.combat ?? game.combat ?? null;
const fcombatant = () => fcombat()?.combatants?.find?.((c) => c.tokenId === nidC()?.tokenDoc?.id) ?? null;
const EV = (f) => Number(ActionReaderCore.battleProvider()?.evaluatePatternFormula?.(f, { performerActor: nidA() }));
const LACK = () => EV("ENEMY_COUNT_LACKING_POISONED__ENVENOMED"), NOSUCH = () => EV("ENEMY_COUNT_LACKING_NOSUCHSTATUS");
const survey = (n) => { const it = nidA()?.items?.getName?.(n); const c = nidC(); if (!it || !c) return { err: "missing" };
  try { const r = FUCompanion.api.battleContext.surveyTargets(it, { performerActor: nidA(), performerTokenDocument: c.tokenDoc });
    return { available: r?.available ?? null, names: (r?.eligible ?? []).map((t) => base(t?.name ?? t?.actor?.name ?? t?.document?.name ?? t?.actorName)) };
  } catch (e) { return { err: String(e).slice(0, 200) }; } };
const rowKey = (n) => Object.entries(nidA()?._source?.system?.props?.action_pattern_table ?? {}).find(([, v]) => v?.action_pattern_name === n && !v.$deleted)?.[0] ?? null;
const setRowStr = async (n, v) => { const k = rowKey(n); await nidA().update({ [`system.props.action_pattern_table.${k}.action_pattern_string`]: v }); return nidA()._source.system.props.action_pattern_table[k].action_pattern_string; };
const probe = async ({ idx = 2, build = false } = {}) => { try {
  const c = nidC(); const ctx = ActionReaderCore.createBaseContext();
  await resolveActionReaderPerformer(ctx, { token: canvas.tokens.get(c.tokenDoc.id), combat: fcombat(), combatant: fcombatant() });
  await buildActionReaderContext(ctx, { overrides: { activationIndex: idx } });
  await readActionReaderPatternTable(ctx); await evaluateActionReaderConditions(ctx);
  await matchAndPickActionReaderAction(ctx, { recordMemory: false });
  const r = { pool: (ctx.actionPickPool ?? []).map((p) => p.name), w: (ctx.actionPickPool ?? []).map((p) => `${p.name}:${p.weight}`), chosen: ctx.chosenAction?.name ?? null,
    memoryHost: ctx.actionMatchMeta?.memoryHost ?? null, passed: (ctx.evaluatedRows ?? []).map((x) => x.actionName ?? x.name ?? null),
    cands: (ctx.actionCandidatesAll ?? []).map((x) => ({ n: x.itemName, f: x.feasibilityReasons ?? null })) };
  if (build && ctx.chosenAction) { await parseActionReaderTargetRule(ctx); await buildAndPickActionReaderTargets(ctx); r.targets = (ctx.chosenTargets ?? []).map((t) => base(t?.tokenDocument?.name ?? t?.name ?? t?.actor?.name ?? t?.uuid)); }
  return r; } catch (e) { return { err: String(e?.stack ?? e).slice(0, 400), pool: [] }; } };
const setHp = (a, v) => a.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true });
const setMp = async (v) => { await nidA().update({ "system.props.current_mp": v }); await sleep(100); return Number(nidA().system.props.current_mp); };
// board: every change recorded and undone in reverse
const board = { undo: [] };
const addAE = async (a, d) => { const [ae] = await a.createEmbeddedDocuments("ActiveEffect", [d]); board.undo.push(() => a.effects.get(ae.id)?.delete()); return ae; };
const afflict = async (c, which = "both", disabled = false) => { const a = actOf(c);
  if (which !== "E") await addAE(a, { ...aeData(libP[0]), disabled }); if (which !== "P") await addAE(a, { ...aeData(libE[0]), disabled }); };
const ko = async (c) => { const a = actOf(c); const hp = Number(a.system.props.current_hp); await setHp(a, 0); board.undo.push(() => setHp(a, hp)); };
const hide = async (c) => { await c.tokenDoc.update({ hidden: true }); board.undo.push(() => c.tokenDoc.update({ hidden: false })); };
const reset = async () => { while (board.undo.length) { try { await board.undo.pop()(); } catch (e) { out.errs.reset = String(e); } } await sleep(250); };
const scen = async (label, setup, measure) => { try { await setup(); await sleep(250); const m = await measure(); out.notes[label] = m; return m; } catch (e) { out.errs[label] = String(e?.stack ?? e).slice(0, 600); return { err: out.errs[label] }; } finally { await reset(); } };
const core = () => cmbs().find((c) => c.tokenDoc?.flags?.[NS]?.bossCycleCore === true) ?? null;
const coreHp = async (frac) => { const a = actOf(core()); const max = Number(a.system.props.max_hp); const hp0 = Number(a.system.props.current_hp); const v = Math.round(max * frac);
  await a.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true }); board.undo.push(() => a.update({ "system.props.current_hp": hp0 }, { fuHpFloorBypass: true })); await sleep(150); return { v, max, ratio: v / max }; };

// hooks on the real cast
let act = 0; const casts = { aes: [], hp: [], mp: [] };
const H = []; const hon = (h, fn) => H.push([h, Hooks.on(h, fn)]);
hon("createActiveEffect", (e) => { if (act === 1 && /^(Poisoned|Envenomed)$/.test(e.name)) casts.aes.push({ t: ts(), who: base(e.parent?.name), name: e.name, lbl: e.flags?.[NS]?.directorAppliedBy?.effectLabel ?? null }); });
hon("preUpdateActor", (a, ch) => { const p = ch?.system?.props ?? {}; if (act !== 1) return;
  if ("current_hp" in p && !/Nidhogg/.test(a.name) && Number(p.current_hp) < Number(a.system.props.current_hp)) casts.hp.push({ who: base(a.name), from: a.system.props.current_hp, to: p.current_hp });
  if ("current_mp" in p && /Nidhogg, Dragon King/.test(a.name)) casts.mp.push({ from: Number(a.system.props.current_mp), to: Number(p.current_mp) }); });

let done = false; const R = out.notes;
const cotmStr = { v: null };
const stage1 = async () => {
  const d = director();
  R.p0 = { gameCombat: game.combat?.id ?? null, directorCombat: d?.combat?.id ?? null, canvasReady: !!canvas?.ready, placeables: canvas?.tokens?.placeables?.length ?? null,
    nidIsTokenActor: !!nidA()?.isToken, nidRq: !!nidA()?.items?.getName?.(RQ), side: cmbs().map((c) => `${c.side}:${base(c.actorDoc?.name)}:${Number(actOf(c)?.system?.props?.current_hp)}:${c.tokenDoc?.hidden ? "H" : ""}${c.actorDoc?.flags?.[NS]?.bdGuest ? "G" : ""}`),
    core: !!core(), coreHp: core() ? [actOf(core()).system.props.current_hp, actOf(core()).system.props.max_hp] : null, mp: Number(nidA()?.system?.props?.current_mp) };
  // heal party, MP 400
  for (const c of cmbs()) { const a = actOf(c); if (c.side === "party" && a?.system?.props?.max_hp && Number(a.system.props.current_hp) > 0) await setHp(a, Number(a.system.props.max_hp)); }
  R.p0.mpSet = await setMp(400);
  const s0 = survey(RQ); const R0 = NOSUCH();
  Object.assign(R.p0, { ENEMY_COUNT: EV("ENEMY_COUNT"), R0, LACK0: LACK(), survey: s0, BOSS_STAGE: EV("BOSS_STAGE") });
  // F identifier
  const F = R.F = { R0, base: LACK() };
  F.bothHina = (await scen("F.bothHina", () => afflict(pcC("Hina")), () => ({ lack: LACK() }))).lack;
  F.poisOnly = (await scen("F.poisOnly", () => afflict(pcC("Hina"), "P"), () => ({ lack: LACK() }))).lack;
  F.servant = await scen("F.servant", () => addAE(actOf(pcC("Zarg")), NOX_AE()), () => ({ lack: LACK(), nosuch: NOSUCH(), survey: survey(RQ), build: null }));
  F.ko = await scen("F.ko", () => ko(pcC("Keren")), () => ({ lack: LACK(), nosuch: NOSUCH(), survey: survey(RQ) }));
  F.imBoth = (await scen("F.imBoth", () => addAE(actOf(pcC("Blanche")), IM_AE(true)), () => ({ lack: LACK(), aff: FUCompanion.api.conditionAffinity?.getConditionAffinity?.(actOf(pcC("Blanche")), { name: "poisoned" }) ?? null })));
  F.imOne = (await scen("F.imOne", () => addAE(actOf(pcC("Blanche")), IM_AE(false)), () => ({ lack: LACK() }))).lack;
  F.hidden = await scen("F.hidden", () => hide(pcC("Hina")), () => ({ lack: LACK(), nosuch: NOSUCH(), survey: survey(RQ) }));
  F.disabled = (await scen("F.disabled", () => afflict(pcC("Hina"), "both", true), () => ({ lack: LACK() }))).lack;
  F.allAfflicted = await scen("F.all", async () => { for (const c of cmbs().filter((c) => c.side === "party")) await afflict(c); }, () => ({ lack: LACK(), nosuch: NOSUCH() }));
  // G pools (real stages, idx 2 unless noted)
  const G = R.G = {};
  G.clean400 = await probe({ build: true });
  const elig = () => cmbs().filter((c) => c.side === "party" && (s0.names ?? []).includes(base(c.actorDoc?.name)));
  G.oneLacking = await scen("G.one", async () => { for (const c of elig().slice(1)) await afflict(c); }, async () => {
    const p = await probe(); const lack = LACK(); const s = await setRowStr(RQ, "1"); let ctl; try { ctl = await probe(); } finally { await setRowStr(RQ, "ENEMY_COUNT_LACKING_POISONED__ENVENOMED >= 2"); } return { lack, p, ctlStr: s, ctl }; });
  G.rqRowRestored = nidA()._source.system.props.action_pattern_table[rowKey(RQ)]?.action_pattern_string;
  G.mp99 = await scen("G.mp99", async () => { const m = await setMp(99); board.undo.push(() => setMp(400)); }, () => probe());
  G.wb49 = await scen("G.wb49", () => coreHp(0.49), async () => ({ stage: EV("BOSS_STAGE"), cycle: EV("BOSS_CYCLE"), p: await probe() }));
  G.cotm = await probe({ idx: 1 });
  G.fragments = EV("CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT");
  G.koGuard = await scen("G.koGuard", async () => { const e = elig(); for (const c of e.slice(0, 2)) await afflict(c); for (const c of e.slice(2)) await ko(c); }, async () => ({ lack: LACK(), p: await probe() }));
  G.imGuard = await scen("G.imGuard", async () => { const e = elig(); for (const c of e.slice(0, 2)) await afflict(c); for (const c of e.slice(2)) await addAE(actOf(c), IM_AE(true)); }, async () => ({ lack: LACK(), p: await probe() }));
  // H WB gate
  const Hh = R.H = {};
  const wbIn = async () => { const p = await probe(); return { stage: EV("BOSS_STAGE"), wb: p.pool.includes("Wailing Breath"), pool: p.w, wbPassed: p.passed.includes("Wailing Breath") }; };
  for (const [k, f] of [["c51", 0.51], ["c50", 0.5], ["c49", 0.49]]) Hh[k] = await scen("H." + k, () => coreHp(f), async () => ({ hp: [actOf(core()).system.props.current_hp, actOf(core()).system.props.max_hp], ...(await wbIn()) }));
  Hh.c49mp299 = await scen("H.c49mp299", async () => { await coreHp(0.49); await setMp(299); board.undo.push(() => setMp(400)); }, wbIn);
  Hh.oath = await scen("H.oath", async () => { await coreHp(1); const a = actOf(core()); const st = a.effects.find((e) => e.flags?.[NS]?.bossCycleState);
      if (st) { const old = foundry.utils.deepClone(st.flags[NS].bossCycleState); await st.update({ [`flags.${NS}.bossCycleState`]: { ...old, oath: { bossHp: 1, gain: 0, coreHpBefore: 1, coreMaxBefore: 2, round: 1, stageBefore: 2 } } }); board.undo.push(() => st.update({ [`flags.${NS}.bossCycleState`]: old })); }
      else await addAE(a, { name: "Boss Cycle (RQ test)", changes: [], flags: { [NS]: { bossCycleState: { phase: "active", oath: { stageBefore: 2 } } } } }); },
    async () => ({ stateWas: actOf(core()).effects.some((e) => e.flags?.[NS]?.bossCycleState), ...(await wbIn()) }));
  Hh.noCore = await scen("H.noCore", async () => { await coreHp(0.49); const arr = dc().combatants; const c = core(); const i = arr.indexOf(c); if (i >= 0) { arr.splice(i, 1); board.undo.push(() => { arr.splice(i, 0, c); }); } }, async () => ({ coreSeen: !!core(), ...(await wbIn()) }));
  Hh.oldStr = await scen("H.oldStr", async () => { await coreHp(0.51); const s = await setRowStr("Wailing Breath", "CUR_MP >= 300"); board.undo.push(() => setRowStr("Wailing Breath", "CUR_MP >= 300 && BOSS_CYCLE >= 1")); return s; }, wbIn);
  Hh.restored = nidA()._source.system.props.action_pattern_table[rowKey("Wailing Breath")]?.action_pattern_string;
  // set up the REAL cast: CotM off for this run, Servant on Zarg, all-fail stub, brain picks
  cotmStr.v = nidA()._source.system.props.action_pattern_table[rowKey("Call of the Master")]?.action_pattern_string;
  R.castSetup = { cotmOff: await setRowStr("Call of the Master", "0") };
  const z = await addAE(actOf(pcC("Zarg")), NOX_AE()); R.castSetup.servantId = z.id; board.undo = [];   // keep the Servant through the cast
  R.castSetup.mp = await setMp(400); R.castSetup.lack = LACK(); R.castSetup.survey = survey(RQ); R.castSetup.probe = await probe({ build: true });
  R.castSetup.uuidMap = Object.fromEntries(cmbs().map((c) => [actOf(c)?.uuid, base(c.actorDoc?.name)]));
  casts.aes = []; casts.hp = []; casts.mp = [];   // check fix (run 3): the window opens HERE, not at stage1 entry (setup writes leaked in)
  R.crBeforeStub = { same: globalThis.ONI.CheckRequester === realCR, sameReq: globalThis.ONI.CheckRequester?.request === realCR?.request };
  crCalls = []; R.restoreCR = stubCR("fail");
};
const stage2 = async () => {
  try { R.restoreCR?.(); } catch {}
  R.cast = { calls: crCalls.map((c) => ({ n: c.uuids.map((u) => R.castSetup.uuidMap[u] ?? u), attrA: c.attrA, attrB: c.attrB, dl: c.dl })), aes: casts.aes, hp: casts.hp, mp: casts.mp,
    afterMp: Number(nidA().system.props.current_mp), lack: LACK() };
  R.G.after = await probe();
  try { await setRowStr("Call of the Master", cotmStr.v); } catch (e) { out.errs.cotm = String(e); }
  R.cotmRestored = nidA()._source.system.props.action_pattern_table[rowKey("Call of the Master")]?.action_pattern_string;
  done = true;
};
const realFromUuid = globalThis.fromUuid;
globalThis.fromUuid = async function (uuid, ...rest) {
  if (typeof uuid === "string" && uuid.startsWith("Park.")) {
    if (done) return null;
    act++;
    try { if (act === 1) await stage1(); else if (act === 2) await stage2(); } catch (e) { out.errs["stage" + act] = String(e?.stack ?? e).slice(0, 900); if (act === 1) { try { R.restoreCR?.(); } catch {} done = true; } }
    return null;
  }
  return realFromUuid.call(this, uuid, ...rest);
};
const skipT = setInterval(() => { try { if (X.battleDirector.status?.()?.running) X.battleDirector.skipAnimation?.(); } catch {} }, 50);
let simRes = null, simErr = null, finished = false;
X.sim.run({ enemies: [{ uuid: nid.uuid, quantity: 1 }], pace: "fast", maxRounds: 4, expectedRounds: 4, guests: true, scripts: [{ caster: nid.uuid, skill: "Park.R", targets: ["Hina"], once: true }] })
  .then((r) => { simRes = r; }, (e) => { simErr = String(e?.stack ?? e).slice(0, 800); }).finally(() => { finished = true; });
await realWait(() => finished || done, 420000);
try { if (!finished) await X.sim.abort?.(); } catch (e) { out.notes.abortErr = String(e); }
await realWait(() => finished, 60000);
clearInterval(skipT); globalThis.fromUuid = realFromUuid; for (const [h, id] of H) Hooks.off(h, id);
try { R.restoreCR?.(); } catch {}
out.notes.crRestoredBySim = globalThis.ONI.CheckRequester === realCR;
out.notes.crEnd = { sameReq: globalThis.ONI.CheckRequester?.request === realCR?.request, reqSrc: String(globalThis.ONI.CheckRequester?.request ?? "").slice(0, 160), simActive: !!X.sim?.status?.()?.active, desc: (() => { try { const d = Object.getOwnPropertyDescriptor(globalThis.ONI, "CheckRequester"); return d ? { get: !!d.get, writable: d.writable ?? null } : null; } catch (e) { return String(e); } })() };
if (globalThis.ONI.CheckRequester !== realCR && realCR) globalThis.ONI.CheckRequester = realCR;
out.sim = { outcome: simRes?.outcome ?? null, err: simErr, finished, acts: act };

// ── asserts (R) ──
const p0 = R.p0 ?? {}, F = R.F ?? {}, G = R.G ?? {}, Hh = R.H ?? {}, C = R.cast ?? null, CS = R.castSetup ?? {};
const PCS = ["Hina", "Keren", "Blanche", "Zarg"];
A("R PRECONDITION reached Nidhogg's DECLARE twice (stage1 + stage2 ran)", act >= 2 && !out.errs.stage1 && !out.errs.stage2, { act, errs: out.errs });
A("P0 game.combat null recorded (director runs on dCombat)", p0.gameCombat === null, { gameCombat: p0.gameCombat, directorCombat: p0.directorCombat });
out.notes.placeables = { canvasReady: p0.canvasReady, placeables: p0.placeables };
A("P0 Nidhogg is a TOKEN actor carrying Requiem", p0.nidIsTokenActor && p0.nidRq, { tok: p0.nidIsTokenActor, rq: p0.nidRq });
A("P0 roster R0 (NOSUCHSTATUS) == survey eligible count, includes 4 PCs, no Kalina", Number.isFinite(F.R0) && F.R0 === (p0.survey?.names ?? []).length && PCS.every((n) => p0.survey.names.includes(n)) && !p0.survey.names.includes("Kalina"), { R0: F.R0, survey: p0.survey, side: p0.side });
A("P0 ENEMY_COUNT from Nidhogg token == R0 (living targetable)", p0.ENEMY_COUNT === F.R0, { ENEMY_COUNT: p0.ENEMY_COUNT, R0: F.R0 });
A("P0 BOSS_STAGE finite and moves with core HP (51% -> 1, 49% -> 2)", Number.isFinite(p0.BOSS_STAGE) && Hh.c51?.stage === 1 && Hh.c49?.stage === 2, { s0: p0.BOSS_STAGE, c51: Hh.c51?.stage, c49: Hh.c49?.stage, core: p0.coreHp });
EQ("F all clean: LACKING == R0", F.base, F.R0);
EQ("F one PC both statuses: R0-1", F.bothHina, F.R0 - 1);
EQ("F Poisoned-only counts (lacks Envenomed): R0", F.poisOnly, F.R0);
EQ("F Servant PC excluded: R0-1, drift NOSUCH == survey", [F.servant?.lack, F.servant?.nosuch, (F.servant?.survey?.names ?? []).length, (F.servant?.survey?.names ?? []).includes("Zarg")], [F.R0 - 1, F.R0 - 1, F.R0 - 1, false]);
EQ("F KO'd PC excluded: R0-1, drift NOSUCH == survey", [F.ko?.lack, F.ko?.nosuch, (F.ko?.survey?.names ?? []).length], [F.R0 - 1, F.R0 - 1, F.R0 - 1]);
EQ("F IM-both PC excluded: R0-1 (affinity IM)", [F.imBoth?.lack, F.imBoth?.aff], [F.R0 - 1, "IM"]);
EQ("F IM-poisoned only (lacks Envenomed, not IM to it): counts R0", F.imOne, F.R0);
EQ("F hidden token excluded: R0-1, drift NOSUCH == survey", [F.hidden?.lack, F.hidden?.nosuch, (F.hidden?.survey?.names ?? []).length], [F.R0 - 1, F.R0 - 1, F.R0 - 1]);
EQ("F disabled AEs count as lacking: R0", F.disabled, F.R0);
EQ("F all party afflicted: LACKING 0; CONTROL NOSUCHSTATUS still R0", [F.allAfflicted?.lack, F.allAfflicted?.nosuch], [0, F.R0]);
EQ("G MP400 stage0 >=2 lacking: pool == [Requiem]", G.clean400?.pool, [RQ]);
const nn = (a) => [...(a ?? [])].map((n) => String(n).split(" (")[0]).sort();   // check fix (run 3): token name "Gigas" vs actor "Gigas (Reanimated)"
A("G/D AI target build (All Enemies) = survey eligible, no ally", G.clean400?.targets && JSON.stringify(nn(G.clean400.targets)) === JSON.stringify(nn(p0.survey?.names)), { targets: G.clean400?.targets, survey: p0.survey?.names });
A("G 1 lacking: Requiem absent, basics present", G.oneLacking?.lack === 1 && !G.oneLacking.p.pool.includes(RQ) && G.oneLacking.p.pool.includes("Claw") && G.oneLacking.p.pool.includes("Tail Stab"), G.oneLacking && { lack: G.oneLacking.lack, pool: G.oneLacking.p.w });
A("G CONTROL Requiem row '1' on that board: Requiem in pool; restored", G.oneLacking?.ctlStr === "1" && G.oneLacking.ctl.pool.includes(RQ) && G.rqRowRestored === "ENEMY_COUNT_LACKING_POISONED__ENVENOMED >= 2", G.oneLacking && { ctl: G.oneLacking.ctl.w, restored: G.rqRowRestored });
A("G MP99: Requiem not in pool, 'Needs 100 MP', basics present", G.mp99 && !G.mp99.pool.includes(RQ) && G.mp99.pool.includes("Claw") && (G.mp99.cands.find((c) => c.n === RQ)?.f ?? []).some((w) => /Needs 100 MP/.test(w)), G.mp99 && { pool: G.mp99.w, rq: G.mp99.cands.find((c) => c.n === RQ) });
// 2026-12-04 (army phase 3): the WB gate is BOSS_CYCLE >= 1 (was BOSS_STAGE >= 2). Core 49% in dragon phase 1 (cycle 0):
// stage 2, but WB is NOT in the pool.
EQ("G stage 2, cycle 0, MP>=300: WB absent (BOSS_CYCLE gate)", [G.wb49?.stage, G.wb49?.cycle, (G.wb49?.p?.pool ?? []).includes("Wailing Breath")], [2, 0, false]);
A("G CotM qualifying (activation 1, 0 fragments): Requiem absent, CotM in pool", G.fragments === 0 && G.cotm?.pool.includes("Call of the Master") && !G.cotm.pool.includes(RQ), { frags: G.fragments, pool: G.cotm?.w });
A("G loop guard: 2 afflicted + rest KO'd -> LACKING 0, Requiem NOT in pool", G.koGuard?.lack === 0 && G.koGuard.p.pool.length > 0 && !G.koGuard.p.pool.includes(RQ), G.koGuard && { lack: G.koGuard.lack, pool: G.koGuard.p.w });
A("G loop guard: 2 afflicted + rest IM-both -> LACKING 0, Requiem NOT in pool", G.imGuard?.lack === 0 && G.imGuard.p.pool.length > 0 && !G.imGuard.p.pool.includes(RQ), G.imGuard && { lack: G.imGuard.lack, pool: G.imGuard.p.w });
out.notes.memoryHost = G.clean400?.memoryHost ?? null;
EQ("H 51%: stage 1, WB absent", [Hh.c51?.stage, Hh.c51?.wb], [1, false]);
// 2026-12-04 (army phase 3): the WB gate is BOSS_CYCLE >= 1, not BOSS_STAGE >= 2. These scenarios run in dragon phase 1
// (cycle 0), so WB is absent whatever the core HP; BOSS_STAGE itself is still served and still moves with core HP.
EQ("H 50%: stage 2, WB absent at cycle 0 (new gate)", [Hh.c50?.stage, Hh.c50?.wb], [2, false]);
EQ("H 49%: stage 2, WB absent at cycle 0 (new gate)", [Hh.c49?.stage, Hh.c49?.wb], [2, false]);
EQ("H 49% + MP 299: WB absent", Hh.c49mp299?.wb, false);
EQ("H Oath floor (core 100%, stageBefore 2): stage 2, WB absent at cycle 0 (new gate)", [Hh.oath?.stage, Hh.oath?.wb], [2, false]);
EQ("H no core: core unseen, stage 0, WB absent", [Hh.noCore?.coreSeen, Hh.noCore?.stage, Hh.noCore?.wb], [false, 0, false]);
EQ("H CONTROL old string at 51%: WB present; WB string restored", [Hh.oldStr?.wb, Hh.restored], [true, "CUR_MP >= 300 && BOSS_CYCLE >= 1"]);
// real cast (activation 1, brain-picked)
EQ("A/R cast setup: CotM off, MP 400, pool == [Requiem]", [CS.cotmOff, CS.mp, CS.probe?.pool], ["0", 400, [RQ]]);
A("A/R REAL cast happened: one CheckRequester call (MIG/WLP dl 16)", C && C.calls.length === 1 && C.calls[0].attrA === "MIG" && C.calls[0].attrB === "WLP" && C.calls[0].dl === 16, C?.calls);
const slots = C?.calls?.[0]?.n ?? [];
A("D/R slots = survey eligible at cast (Servant Zarg, Kalina, Nidhogg side absent)", slots.length && !slots.includes("Zarg") && !slots.includes("Kalina") && !slots.some((n) => /Nidhogg|Hellhound|Soul Fragment/.test(n)) && JSON.stringify([...slots].sort()) === JSON.stringify([...(CS.survey?.names ?? [])].sort()), { slots, survey: CS.survey?.names });
A("B/R all-fail: each slot creature got exactly 1 Poisoned + 1 Envenomed (rq labels), none elsewhere", C && slots.every((n) => C.aes.filter((x) => x.who === n && x.name === "Poisoned" && x.lbl === "rq_poison").length === 1 && C.aes.filter((x) => x.who === n && x.name === "Envenomed" && x.lbl === "rq_envenom").length === 1) && C.aes.length === slots.length * 2, C?.aes);
EQ("A/R no HP drop on targets during the cast; MP 400 -> 300 once", [C?.hp?.length, (C?.mp ?? []).map((m) => m.to)], [0, [300]]);
A("G after the all-fail cast: re-pick -> Requiem absent, basics present", C && !G.after?.pool.includes(RQ) && G.after?.pool.includes("Claw"), { pool: G.after?.w, lack: C?.lack });
EQ("R CotM string restored", R.cotmRestored, cotmStr.v);
A("CheckRequester restored to the real object (by the stub restore + sim end, before any forced reset)", out.notes.crRestoredBySim === true && !!realCR?.request, out.notes.crRestoredBySim);
return finish();
