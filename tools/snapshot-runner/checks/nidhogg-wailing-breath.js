// Nidhogg's Wailing Breath + the general Massive keyword (massive-keyword.js) through the real engine.
//
// The author script's page half must run first, in the SAME page (runner writes do not outlive it):
//   cd tools/fvtt-playwright
//   node scripts/_author-nidhogg-wailing-breath.mjs --emit-eval <scratch>/wb-author.js
//   cat <scratch>/wb-author.js ../snapshot-runner/checks/nidhogg-wailing-breath.js > <scratch>/wb-run.js
//   node ../snapshot-runner/bin/run.mjs --snapshot snap-wailing --port 30147 --fast --eval <scratch>/wb-run.js --dump <out.json>
// Profile: runner.wailing.json. Sections are independent (a throw is recorded, the next runs).
//   A  data       author result: no mismatch / undeclared prop / missing option; pattern row upserted alone
//   B  compute    1 target: no Check (auto-hit), 300 before affinity, Poison, cost 200 MP on the ar
//   C  join card  who is dealt it: the 3 untargeted PCs; none for the target, Nidhogg, a 2nd target
//   D  join       +1 joiner 150 each, +3 joiners 75 each, joiners stamped addedVia.massive, hit list grows
//   E  resolve    RESOLVE on the joined set: 200 MP debited once, HP writes = the shares, Soul Master on
//                 every hit target incl. joiners, the join rows fire nothing at RESOLVE
//   F  AI         pattern odds at MP 299 / 300 and on activation 1 (CotM wins)
//   S0-S4 Illusory Shield (shield_redirect) rulings 2026-12-06 + review fixes (2026-12-06, fix2):
//     S0 setup     Keren's Fox fire (12 PV) counted by OWN_PHANTASM_COUNT; the REAL scan offers the shield
//     S1 massive   joins + shield on Wailing Breath through applyTargetSetMutation: divisor stays 4, the
//                  phantasm soaks 12, overflow -> Hina under HER affinity (RS), breakdown reconciles
//     S2 resolve   RESOLVE of S1 (perActorWrites), then Hina AB (heals) and IM (no HP write), in-run only
//     S3 missed    B1: Tail Stab (checked, vs DEF) beats the Fox fire's DEF, not Blanche's; Blanche resists
//                  Physical -> her overflow row is [RS]. Same assertion run on the pre-B1 code (fork of
//                  __WB_OLD_CM_SRC) to show it red there.
//     S4 failsafe  Q-a: the full re-derive fails on a Massive action -> the shield slot is dropped too
// `__AUTHOR` comes from the prepended author prelude. Optional prelude globals: `__WB_SECTIONS`
// (array of section keys to run; absent = all) and `__WB_OLD_CM_SRC` (pre-B1 card-mutations.js source).
const NS = "fabula-ultima-companion";
const out = { sections: {}, errors: {}, author: typeof __AUTHOR === "undefined" ? null : __AUTHOR };
const asserts = [];
const eq = (name, got, want) => asserts.push({ name, ok: JSON.stringify(got) === JSON.stringify(want), got, want });
const ok = (name, cond, got) => asserts.push({ name, ok: !!cond, got });
const num = (v) => Math.floor(Number(v)) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECTIONS = Array.isArray(globalThis.__WB_SECTIONS) ? globalThis.__WB_SECTIONS : null;
const section = async (k, fn) => { if (SECTIONS && !SECTIONS.includes(k)) { out.sections[k] = "skipped"; return; } try { out.sections[k] = await fn(); } catch (e) { out.errors[k] = String(e?.stack ?? e).slice(0, 1500); ok(`${k} ran without throwing`, false, out.errors[k].slice(0, 200)); } };
if (game.paused) await game.togglePause(false, true);
if (!out.author || out.author.error) return { error: "author prelude missing or failed", author: out.author };

const BD = "/modules/fabula-ultima-companion/scripts/battle-director";
const MK = await import(`${BD}/massive-keyword.js`);
const CM = await import(`${BD}/card-mutations.js`);
const SNAP = await import(`${BD}/snapshot.js`);
const { isSummonCombatant } = await import(`${BD}/summon-autopilot.js`);
const T = FUCompanion.api.test;

const nid = game.actors.getName("🌟 Nidhogg, Dragon King");
const wb = nid?.items.getName("Wailing Breath");
const pcs = ["Hina", "Keren", "Blanche", "Zarg"].map((n) => game.actors.getName(n));
if (!nid || !wb || pcs.some((a) => !a)) return { error: "missing documents", nid: !!nid, wb: !!wb, pcs: pcs.map((a) => !!a) };

// ── tokens on Training Ground ─────────────────────────────────────────────
const scene = canvas.scene;
const gs = scene.grid.size;
const mk = (a, x, y, disp) => ({ ...a.prototypeToken.toObject(), actorId: a.id, x: x * gs, y: y * gs, disposition: disp, hidden: false });
const toks = await scene.createEmbeddedDocuments("Token", [mk(nid, 3, 6, -1), ...pcs.map((a, i) => mk(a, 10, 3 + i * 2, 1))]);
const [nidTok, hinaT, kerenT, blancheT, zargT] = toks;
await sleep(800);
const byTok = new Map(toks.map((t) => [t.uuid, t.name]));
const nm = (u) => byTok.get(u) ?? toks.find((t) => t.actor?.uuid === u)?.name ?? u;
const combatants = toks.map((t) => ({ tokenUuid: t.uuid, tokenDoc: t, actorDoc: t.actor, side: t.disposition === -1 ? "enemy" : "party", defeated: false }));
const mpBefore = num(nid.system.props.current_mp);
out.data = {
  mp: mpBefore, linked: toks.map((t) => [t.name, !!t.actorLink]),
  poison: Object.fromEntries(toks.slice(1).map((t) => [t.name, t.actor.system.props.affinity_9 ?? null])),
};

// Expected HP damage for one target from its share: the share, then that target's own
// other damage mods (measured: Hina's Defensive Mastery -1 lands AFTER the division —
// 300 -> 299 on one target), then its own Poison affinity, via the engine helper.
// Returns null when the row's Massive part disagrees with the share (asserted below too).
const rowOf = (p) => ({ t: nm(p.tokenUuid), hit: p.hit, damage: p.damage, affinity: p.affinity, defense: p.defense, rawDamage: p.rawDamage, mods: p.damageModParts ?? [] });
const rowsOf = (ar) => (ar?.perTargetResults ?? []).map(rowOf);
const massivePart = (row) => row.mods.filter((m) => /^Massive/.test(String(m.source))).reduce((s, m) => s + num(m.amount), 0);
const otherMods = (row) => row.mods.filter((m) => !/^Massive/.test(String(m.source))).reduce((s, m) => s + num(m.amount), 0);
const expectFor = (row, share) => SNAP.applyAffinityToDamage(Math.max(0, share + otherMods(row)), row.affinity ?? "NE");

// ── A. data ───────────────────────────────────────────────────────────────
await section("A_data", async () => {
  const a = out.author;
  eq("A no prop mismatch after write", a.item?.mismatch ?? null, []);
  // `name` is CSB's own root prop (the walker only sees layout keys); the basic-attacks author reports the same.
  eq("A no undeclared prop (besides CSB's root name)", (a.item?.undeclaredProps ?? null)?.filter((k) => k !== "name"), []);
  ok("A every select value is a declared option", Object.values(a.item?.options ?? {}).every((v) => v === true || v === "no option list"), a.item?.options);
  eq("A no AE on the item", a.item?.effects, 0);
  ok("A pattern row not in row 0", a.pattern?.key && a.pattern.key !== "0", a.pattern?.key);
  eq("A other pattern rows unchanged", a.pattern?.othersUnchanged, true);
  eq("A pattern columns declared", a.pattern?.undeclaredCols, []);
  // The layout's stored option list lacks `formula`; csb-pattern-condition-options.js widens it at
  // render, from the evaluator's own vocabulary — assert THAT list knows it.
  const rpt = await import("/modules/fabula-ultima-companion/scripts/action-reader/actionReader-readPatternTable.js").catch(() => null);
  const vocab = rpt?.patternConditionOptions ? (typeof rpt.patternConditionOptions === "function" ? rpt.patternConditionOptions() : rpt.patternConditionOptions) : null;
  ok("A the render-time option list knows `formula`", JSON.stringify(vocab ?? "").includes("formula"), vocab);
  eq("A gate CUR_MP resolves to current MP", a.pattern?.formulaCheck?.CUR_MP, a.pattern?.formulaCheck?.curMp);
  eq("A item keyword reads as Massive", MK.itemIsMassive(wb), true);
  return { item: a.item, pattern: a.pattern };
});

const compute = async (targets) => {
  const res = await T.runDirectorSkillCompute({ skillUuid: wb.uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: targets.map((t) => t.uuid) });
  return res;
};

// ── B. compute, one target ────────────────────────────────────────────────
let arOne = null;
await section("B_compute", async () => {
  const res = await compute([hinaT]);
  arOne = res.actionResult ?? null;
  const ar = arOne ?? {};
  const rows = rowsOf(ar);
  const r = { ok: res.ok, reason: res.reason ?? null, kind: ar.kind, isCheck: ar.isCheck, canMiss: ar.canMiss, roll: ar.roll ?? null,
    damageType: ar.damageType ?? null, cost: ar.costSerialized ?? ar.cost ?? null, hasDamage: ar.hasDamage, rows };
  ok("B compute ok", res.ok, res.reason);
  eq("B a spell (ar.kind Skill, skillType Spell — the house shape)", [ar.kind, ar.skillType], ["Skill", "Spell"]);
  eq("B raw cost 200 MP", ar.rawCost, "200 MP");
  ok("B no Accuracy check (guaranteed hit)", !ar.isCheck && !ar.canMiss, { isCheck: ar.isCheck, canMiss: ar.canMiss });
  ok("B Poison", /poison/i.test(String(ar.damageType)), ar.damageType);
  ok("B one row, hit", rows.length === 1 && rows[0].hit === true, rows);
  eq("B one target: no Massive part", rows[0] ? massivePart(rows[0]) : null, 0);
  eq("B Hina takes 300 through her own mods + affinity", rows[0]?.damage, rows[0] ? expectFor(rows[0], 300) : null);
  return r;
});

const asDecision = (c, reactor) => ({
  carrierKind: c.carrierKind, carrierUuid: c.carrierUuid, carrierName: c.carrierName, carrierImg: c.carrierImg,
  rowKey: c.rowKey, mode: c.mode, ref: c.ref, decision: "apply",
  reactorActorUuid: reactor.uuid, reactorActorName: reactor.name,
  subjectActorUuid: null, subjectTokenUuid: null, phaseTrigger: "creature_targeted_by_action",
});
const joinFor = (tok) => asDecision(MK.buildMassiveJoinCandidate({ skill: wb, reactorActor: tok.actor }), tok.actor);

// ── C. who is dealt the join card ─────────────────────────────────────────
await section("C_join_card", async () => {
  const sel = (targets) => MK.selectMassiveJoiners({ combatants, targets: targets.map((t) => ({ tokenUuid: t.uuid, actorUuid: t.actor.uuid })), attackerActorUuid: nid.uuid, isSummonCombatant }).map((c) => c.tokenDoc.name);
  const r = { oneTarget: sel([hinaT]), twoTargets: sel([hinaT, zargT]), allFour: sel([hinaT, kerenT, blancheT, zargT]) };
  eq("C Hina targeted: Keren, Blanche, Zarg get a card", r.oneTarget, [kerenT.name, blancheT.name, zargT.name]);
  eq("C Hina + Zarg targeted: only Keren, Blanche", r.twoTargets, [kerenT.name, blancheT.name]);
  eq("C everyone targeted: nobody", r.allFour, []);
  const rk = MK.buildMassiveJoinCandidate({ skill: wb, reactorActor: kerenT.actor }).rowKey;
  ok("C join rows resolve from the rowKey", !!MK.massiveJoinTables(rk), rk);
  return r;
});

// ── D. joining: shares + markers ─────────────────────────────────────────
const joined = {};
await section("D_join", async () => {
  if (!arOne) throw new Error("no compute ar from B");
  const r = {};
  for (const [label, joiners, share] of [["plus1", [kerenT], 150], ["plus3", [kerenT, blancheT, zargT], 75]]) {
    const m = await CM.applyTargetSetMutation({ ar: arOne, accepted: joiners.map(joinFor), attackerActor: nid, round: 1 });
    const rows = (m.perTargetResults ?? []).map(rowOf);
    const targets = (m.targets ?? []).map((t) => ({ t: nm(t.tokenUuid), massive: !!t.addedVia?.massive }));
    r[label] = { mutationsApplied: m.mutationsApplied, cancelled: !!m.cancelled, targets, rows, hit: (m.hitTokenUuids ?? []).map(nm) };
    joined[label] = m;
    const n = joiners.length + 1;
    eq(`D ${label}: ${n} targets`, targets.length, n);
    eq(`D ${label}: joiners marked addedVia.massive, Hina not`, targets.map((t) => t.massive), [false, ...joiners.map(() => true)]);
    ok(`D ${label}: every row hit`, rows.length === n && rows.every((x) => x.hit), rows);
    eq(`D ${label}: every row's Massive part = ${share} - 300`, rows.map(massivePart), rows.map(() => share - 300));
    eq(`D ${label}: each takes ${share} through its own mods + affinity`, rows.map((x) => x.damage), rows.map((x) => expectFor(x, share)));
    // Sum what the rows ACTUALLY carry (pre-affinity rawDamage), not the check's own share constant.
    ok(`D ${label}: the rows' rawDamage sums to <= 300`, rows.length === n && rows.every((x) => Number.isFinite(x.rawDamage))
      && rows.reduce((t, x) => t + x.rawDamage, 0) <= 300, rows.map((x) => x.rawDamage));
    eq(`D ${label}: hit list = every target`, r[label].hit.slice().sort(), targets.map((t) => t.t).sort());
  }
  // Same joiner twice = one extra target (add_target dedups).
  const dup = await CM.applyTargetSetMutation({ ar: arOne, accepted: [joinFor(kerenT), joinFor(kerenT)], attackerActor: nid, round: 1 });
  eq("D a joiner applied twice is added once", (dup.targets ?? []).length, 2);

  // ── NB1 fail-safe control: the `!massiveRederived` branch of applyTargetSetMutation.
  // A module namespace cannot be stubbed, so the check runs a FORK of card-mutations.js
  // whose only change is the recompute import (-> globalThis.__wbRecomputeStub); every
  // other import is rewritten to the same absolute URL, so it shares the live singletons.
  // A passthrough stub first proves the fork behaves like the real module; then the
  // re-derive is made to throw / return {} for ONE call each.
  const AP = await import(`${BD}/action-profile.js`);
  const cmSrc = await (await fetch(`${BD}/card-mutations.js?wbfork=${Date.now()}`, { cache: "no-store" })).text();
  const NEEDLE = 'import("./action-profile.js" + sfx)';
  eq("D fail-safe: fork seam (the recompute import) found exactly once", cmSrc.split(NEEDLE).length - 1, 1);
  const abs = `${location.origin}${BD}/`;
  const forkSrc = cmSrc.replace(NEEDLE, "Promise.resolve(globalThis.__wbRecomputeStub)")
    .replace(/(\bfrom\s*|\bimport\s*\(\s*)(["'])\.\//g, `$1$2${abs}`);
  ok("D fail-safe: fork has no relative import left", !/(\bfrom\s*|\bimport\s*\(\s*)["']\.\.?\//.test(forkSrc));
  const blobUrl = URL.createObjectURL(new Blob([forkSrc], { type: "text/javascript" }));
  const FORK = await import(blobUrl);
  const joiners3 = [kerenT, blancheT, zargT];
  const joinTok = new Set(joiners3.map((t) => t.uuid));
  const forkRun = async (stub) => {
    globalThis.__wbRecomputeStub = stub;
    const ws = [];
    const realWarn = console.warn;
    console.warn = (...a) => { ws.push(a.map((x) => (typeof x === "string" ? x : String(x?.message ?? x))).join(" ")); realWarn(...a); };
    try { return { m: await FORK.applyTargetSetMutation({ ar: arOne, accepted: joiners3.map(joinFor), attackerActor: nid, round: 1 }), ws }; }
    finally { console.warn = realWarn; delete globalThis.__wbRecomputeStub; }
  };
  const pass = await forkRun({ recomputeActionProfile: (...a) => AP.recomputeActionProfile(...a) });
  r.forkPassthrough = { targets: (pass.m.targets ?? []).map((t) => nm(t.tokenUuid)), rows: (pass.m.perTargetResults ?? []).map(rowOf), warns: pass.ws.filter((w) => /Massive/.test(w)) };
  eq("D fail-safe control: fork + passthrough = the real module (4 targets, 75 each)",
    [r.forkPassthrough.targets.length, r.forkPassthrough.rows.map(massivePart)], [4, [-225, -225, -225, -225]]);
  eq("D fail-safe control: fork + passthrough keeps the joiners and warns nothing", r.forkPassthrough.warns, []);
  const sig = (rows) => rows.map((x) => [x.tokenUuid, x.hit, x.damage, x.rawDamage]);
  const origRows = sig(arOne.perTargetResults ?? []);
  const origTargets = (arOne.targets ?? []).map((t) => t.tokenUuid);
  for (const [label, stub] of [
    ["throws", { recomputeActionProfile: async () => { throw new Error("forced re-derive failure (wailing-breath check)"); } }],
    ["returns {}", { recomputeActionProfile: async () => ({}) }],
  ]) {
    const { m, ws } = await forkRun(stub);
    const kept = (m.acceptedAfterGm ?? []).filter((d) => MK.isMassiveJoinRowKey(d?.rowKey));
    const moot = (m.gmDroppedReactions ?? []).filter((d) => MK.isMassiveJoinRowKey(d?.rowKey)).map((d) => d.rowKey).sort();
    r[`failSafe_${label}`] = { targets: (m.targets ?? []).map((t) => nm(t.tokenUuid)), rows: (m.perTargetResults ?? []).map(rowOf),
      hit: Array.isArray(m.hitTokenUuids) ? m.hitTokenUuids.map(nm) : m.hitTokenUuids, keptJoins: kept.length, moot, warns: ws.filter((w) => /Massive/.test(w)) };
    ok(`D fail-safe (${label}): not cancelled / negated`, !m.cancelled && !m.negated, { cancelled: m.cancelled, negated: m.negated });
    eq(`D fail-safe (${label}): targets back to the original`, (m.targets ?? []).map((t) => t.tokenUuid), origTargets);
    ok(`D fail-safe (${label}): no target marked addedVia.massive`, !(m.targets ?? []).some((t) => t?.addedVia?.massive), m.targets);
    eq(`D fail-safe (${label}): rows back to the original (token, hit, damage, rawDamage)`, sig(m.perTargetResults ?? []), origRows);
    ok(`D fail-safe (${label}): hit list has no joiner`, m.hitTokenUuids == null || !m.hitTokenUuids.some((u) => joinTok.has(u)), m.hitTokenUuids);
    // The pill readout: a dropped join must not stay in the accepted (= "Applied") list that
    // CONFIRM stamps onto acceptedCardReactions; it rides the moot list the card marks instead.
    eq(`D fail-safe (${label}): no join decision left in the accepted ("Applied") list`, kept.length, 0);
    eq(`D fail-safe (${label}): every dropped join is reported moot (pill un-Applied)`, moot,
      joiners3.map((t) => MK.massiveJoinRowKey(t.actor.id)).sort());
    ok(`D fail-safe (${label}): the fail-safe warn fired (3 joiners dropped)`, ws.some((w) => /Massive re-derive failed — 3 joiner\(s\) dropped/.test(w)), ws);
  }
  URL.revokeObjectURL(blobUrl);
  return r;
});

// ── E. RESOLVE on the joined set ─────────────────────────────────────────
await section("E_resolve", async () => {
  const m = joined.plus1;
  if (!m) throw new Error("no joined set from D");
  const res = await T.runDirectorSkillSimulate({
    skillUuid: wb.uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: [hinaT.uuid],
    arOverride: { targets: m.targets, perTargetResults: m.perTargetResults, hitTokenUuids: m.hitTokenUuids,
      acceptedCardReactions: [joinFor(kerenT)] },
  });
  const w = res.perActorWrites ?? [];
  const writesOf = (tok) => w.filter((x) => x.actorUuid === tok.actor.uuid);
  const hpOf = (tok) => writesOf(tok).map((x) => x.propPatches?.["system.props.current_hp"] ?? x.propPatches?.current_hp).filter((v) => v != null);
  const mpW = writesOf(nidTok).map((x) => x.propPatches?.["system.props.current_mp"] ?? x.propPatches?.current_mp).filter((v) => v != null);
  const sm = (tok) => writesOf(tok).flatMap((x) => x.aeApplied).filter((a) => a.name === "Soul Master").length;
  const hp0 = (tok) => num(tok.actor.system.props.current_hp);
  const rowFor = (tok) => (m.perTargetResults ?? []).find((p) => p.tokenUuid === tok.uuid);
  const r = { ok: res.ok, resolveError: res.resolveError ?? null, writes: w.map((x) => ({ a: nm(x.actorUuid), props: x.propPatches, ae: x.aeApplied.map((e) => e.name) })),
    hp: { hina: [hp0(hinaT), hpOf(hinaT)], keren: [hp0(kerenT), hpOf(kerenT)] }, mp: [mpBefore, mpW] };
  ok("E resolve ok", res.ok && !res.resolveError, res.resolveError);
  // (MP: the harness compute leaves costSerialized {} — TARGET serializes the cost in play, and
  //  RESOLVE debits from it — so the 200 MP debit is asserted in the real battle check, G4.)
  eq("E Hina's HP drops by her share", hpOf(hinaT).at(-1), Math.max(0, hp0(hinaT) - num(rowFor(hinaT)?.damage)));
  // Keren's share (150) exceeds her HP; she lands on 1 (a hold-on rule of hers), so assert she took it, not the floor.
  ok("E Keren (joiner) HP drops by her share (or to her hold-on floor)", hpOf(kerenT).length && hpOf(kerenT).at(-1) <= Math.max(1, hp0(kerenT) - num(rowFor(kerenT)?.damage)), { hp0: hp0(kerenT), w: hpOf(kerenT), dmg: rowFor(kerenT)?.damage });
  eq("E Soul Master on Hina", sm(hinaT), 1);
  eq("E Soul Master on Keren (joiner)", sm(kerenT), 1);
  eq("E no writes on the untargeted Blanche / Zarg", [writesOf(blancheT).length, writesOf(zargT).length], [0, 0]);
  return r;
});

// ── F. AI pick ────────────────────────────────────────────────────────────
await section("F_ai", async () => {
  const { previewEnemyActionOdds } = await import(`${BD}/enemy-autopilot.js`);
  const at = (act) => ({ dCombat: { findByTokenId: () => ({ turnsPerRound: 4, turnsRemaining: 4 - (act - 1) }) }, combat: null });
  const odds = async (act) => (await previewEnemyActionOdds({ tokenId: nidTok.id, director: at(act) })) ?? [];
  const setMp = async (v) => { await nidTok.actor.update({ "system.props.current_mp": v }); await sleep(200); };
  const r = {};
  try {
    await setMp(300); r.mp300_act2 = await odds(2); r.mp300_act1 = await odds(1);
    await setMp(299); r.mp299_act2 = await odds(2);
  } finally { await setMp(mpBefore); }
  eq("F MP 300, activation 2: Wailing Breath only", r.mp300_act2.map((e) => e.name), ["Wailing Breath"]);
  eq("F MP 300, activation 1 (no fragment): Call of the Master only", r.mp300_act1.map((e) => e.name), ["Call of the Master"]);
  ok("F MP 299, activation 2: no Wailing Breath", r.mp299_act2.length && !r.mp299_act2.some((e) => e.name === "Wailing Breath"), r.mp299_act2);
  return r;
});

// ═════════════════════════════════════════════════════════════════════════
// S. Illusory Shield (shield_redirect): rulings 2026-12-06 + review fixes B1 / B2 / Q-a / Q-b.
// Every number is derived from the engine's own rows (control run without the shield), never a constant.
// ═════════════════════════════════════════════════════════════════════════
const SE = await import(`${BD}/skill-effects.js`);
const RD = await import(`${BD}/reaction-derive.js`);
const SF = await import(`${BD}/skill-formulas.js`);
const SHIELD_ITEM_ID = "zBJhr4X59vKtQlsh";
const SHIELD_PV = 12;
let foxT = null;
const hpOfW = (w, tok) => w.filter((x) => x.actorUuid === tok.actor.uuid)
  .map((x) => x.propPatches?.["system.props.current_hp"] ?? x.propPatches?.current_hp).filter((v) => v != null).map(num);
const sigRow = (p) => p ? JSON.stringify([p.hit, p.damage, p.rawDamage, p.affinity, p.damageModParts ?? []]) : null;
const rowByTok = (m, tok) => (m?.perTargetResults ?? []).find((p) => p.tokenUuid === tok.uuid) ?? null;
const prepFox = async () => {
  if (foxT) return foxT;
  const base = game.actors.get("VLaGqwrMzpmq0whe") ?? game.actors.getName("Fox fire");
  if (!base) throw new Error("no Fox fire actor in the snapshot");
  const proto = base.prototypeToken.toObject();
  const [t] = await scene.createEmbeddedDocuments("Token", [{ ...proto, actorId: base.id, actorLink: false, x: 12 * gs, y: 9 * gs, disposition: 1, hidden: false,
    // exactly what the summon effect stamps for summon_type "phantasm" (skill-effects.js ~:13874)
    flags: { ...(proto.flags ?? {}), [NS]: { ...(proto.flags?.[NS] ?? {}), summonedBy: kerenT.actor.uuid, isSummon: true, isPhantasm: true } } }]);
  toks.push(t); byTok.set(t.uuid, "Fox fire");
  await sleep(500);
  await t.actor.update({ "system.props.current_hp": SHIELD_PV });
  await sleep(300);
  foxT = t;
  return t;
};
// The REAL creature_targeted_by_action scan for Keren (the payload CONFIRM's third-party loop builds,
// reaction-derive.buildTargetedPayload), stamped the way probeTargetedReactions stamps a defender candidate.
const shieldDecision = async (ar, defendedTok) => {
  const keren = kerenT.actor;
  const cardCtx = {
    targetTokenUuids: (ar.targets ?? []).map((t) => t.tokenUuid),
    attackerActorUuid: ar.attackerActorRef ?? nid.uuid, attackerTokenUuid: ar.attacker?.tokenUuid ?? nidTok.uuid,
    actionIntent: ar.actionIntent ?? (ar.kind === "Attack" ? "harmful" : null), actionKind: ar.kind ?? null,
    actionSkillType: String(ar.skillType ?? "").toLowerCase(), actionIsCheck: !!ar.isCheck,
    actionName: ar.skillName ?? ar.kind ?? null, sourceSkillName: ar.skillName ?? null,
    checkTotal: Number(ar.roll?.total ?? 0) || 0, isCrit: !!ar.roll?.isCrit, isFumble: !!ar.roll?.isFumble,
    damageType: ar.damageType ?? null,
    defenseResolved: ar.canMiss ? (SNAP.resolvesVsMagicDefense({ defenseTargetType: ar.defenseTargetType, isSpell: String(ar.skillType ?? "").toLowerCase() === "spell" }) ? "mdef" : "def") : null,
  };
  const pt = (ar.perTargetResults ?? []).find((p) => p.tokenUuid === defendedTok.uuid);
  const subject = { actorUuid: defendedTok.actor.uuid, tokenUuid: defendedTok.uuid, name: defendedTok.name, incomingDamage: pt?.hit ? num(pt.damage) : 0, hit: !!pt?.hit };
  const payload = RD.buildTargetedPayload(subject, cardCtx);
  const cands = await SE.findPassiveCandidates({ casterActor: keren, trigger: "creature_targeted_by_action", payload, includeUnavailable: true });
  const c = (cands ?? []).find((x) => String(x?.carrierUuid ?? "").endsWith(SHIELD_ITEM_ID)) ?? null;
  return {
    cand: c, scanned: (cands ?? []).map((x) => ({ n: x.carrierName, avail: x.available !== false, why: x.unavailableReason ?? null })),
    stamped: c ? { ...c, reactorActorUuid: keren.uuid, reactorActorName: keren.name, reactorIsField: false,
      subjectActorUuid: subject.actorUuid, subjectTokenUuid: subject.tokenUuid, phaseTrigger: "creature_targeted_by_action", payloadAtFire: payload,
      pickedSubjectActorUuid: subject.actorUuid, pickedShieldPhantasmUuid: foxT.actor.uuid } : null,
  };
};
// A fork of card-mutations.js from a source string (relative imports -> the live absolute URLs, so it shares
// every singleton). `seam` swaps the recompute import for globalThis.__wbRecomputeStub (as in section D).
const forkCM = async (src, { seam = false } = {}) => {
  const abs = `${location.origin}${BD}/`;
  const NEEDLE = 'import("./action-profile.js" + sfx)';
  let s = src;
  if (seam) {
    if (s.split(NEEDLE).length - 1 !== 1) throw new Error("fork seam not found exactly once");
    s = s.replace(NEEDLE, "Promise.resolve(globalThis.__wbRecomputeStub)");
  }
  s = s.replace(/(\bfrom\s*|\bimport\s*\(\s*)(["'])\.\//g, `$1$2${abs}`);
  if (/(\bfrom\s*|\bimport\s*\(\s*)["']\.\.?\//.test(s)) throw new Error("fork has a relative import left");
  const url = URL.createObjectURL(new Blob([s], { type: "text/javascript" }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
};
const withWarns = async (fn) => {
  const ws = []; const realWarn = console.warn;
  console.warn = (...a) => { ws.push(a.map((x) => (typeof x === "string" ? x : String(x?.message ?? x))).join(" ")); realWarn(...a); };
  try { return { v: await fn(), ws }; } finally { console.warn = realWarn; }
};
const S = {};   // shared between the S sections

await section("S0_setup", async () => {
  // Fixture: session shield_value on the PCs soaks RESOLVE damage before HP. Seed 0, in-run only.
  for (const tok of [hinaT, kerenT, blancheT, zargT]) await tok.actor.update({ "system.props.shield_value": 0 });
  await prepFox();
  const opc = Number(SF.evaluateFormula("OWN_PHANTASM_COUNT", SF.buildSkillResolver({ actor: kerenT.actor }), -1));
  const shieldItem = kerenT.actor.items.get(SHIELD_ITEM_ID);
  const r = { opc, foxActor: foxT.actor.uuid, foxHp: num(foxT.actor.system.props.current_hp), foxFlags: foxT.flags?.[NS] ?? null,
    shieldItem: shieldItem?.name ?? null, hinaPoison: hinaT.actor.system.props.affinity_9 ?? null };
  ok("S0 Keren owns Illusory Shield (zBJhr4X59vKtQlsh)", !!shieldItem, r.shieldItem);
  ok("S0 OWN_PHANTASM_COUNT >= 1 for Keren (else the shield cannot engage)", opc >= 1, opc);
  eq("S0 Fox fire at 12 PV", r.foxHp, SHIELD_PV);
  return r;
});

await section("S1_shield_massive", async () => {
  if (!foxT) throw new Error("no Fox fire from S0");
  // Current world: the release is gated to the creature carrying "Breath Target" (in-run AE only).
  const elig = String(wb.system.props.target_eligibility ?? "");
  if (/BREATH_TARGET/i.test(elig) && !hinaT.actor.effects.some((e) => e.name === "Breath Target")) {
    await hinaT.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Breath Target", img: "icons/svg/target.svg" }]);
    await sleep(200);
  }
  const res = await compute([hinaT]);
  const ar = res.actionResult ?? null;
  if (!res.ok || !ar) throw new Error(`compute failed: ${res.reason}`);
  const one = rowsOf(ar)[0];
  const base = num(one.rawDamage) - otherMods(one);      // the action's damage before any target's own mods
  const share = Math.floor(base / 4);
  const sh = await shieldDecision(ar, hinaT);
  ok("S1 precondition: the real scan offers Illusory Shield for Hina, available", !!sh.cand && sh.cand.available !== false, sh.scanned);
  if (!sh.stamped) throw new Error("no shield candidate");
  const joins = () => [joinFor(kerenT), joinFor(blancheT), joinFor(zargT)];
  const ctrl = await CM.applyTargetSetMutation({ ar, accepted: joins(), attackerActor: nid, round: 1 });
  const m = await CM.applyTargetSetMutation({ ar, accepted: [...joins(), sh.stamped], attackerActor: nid, round: 1 });
  S.wbAr = ar; S.ctrl = ctrl; S.m = m; S.shieldStamped = sh.stamped; S.base = base; S.share = share;
  const hina = rowByTok(m, hinaT), fox = rowByTok(m, foxT);
  const foxIncoming = fox ? expectFor(rowOf(fox), share) : null;
  const overflow = foxIncoming == null ? null : Math.max(0, foxIncoming - SHIELD_PV);
  const r = { base, share, foxIncoming, overflow, mutationsApplied: [ctrl.mutationsApplied, m.mutationsApplied],
    targets: (m.targets ?? []).map((t) => ({ t: nm(t.tokenUuid), shieldedVia: !!t.shieldedVia, massive: !!t.addedVia?.massive })),
    rows: (m.perTargetResults ?? []).map(rowOf), ctrlRows: (ctrl.perTargetResults ?? []).map(rowOf),
    hina: hina ? { ...rowOf(hina), shieldedBy: hina.shieldedBy ?? null } : null, fox: fox ? { ...rowOf(fox), shieldAbsorbed: fox.shieldAbsorbed } : null,
    hit: (m.hitTokenUuids ?? []).map(nm), shieldLinks: m.shieldLinks ?? null };
  // Preconditions: the shield really engaged.
  eq("S1 precondition: mutationsApplied counts the shield (control + 1)", num(m.mutationsApplied), num(ctrl.mutationsApplied) + 1);
  ok("S1 precondition: Hina's row carries shieldedBy", !!hina?.shieldedBy, hina?.shieldedBy);
  eq("S1 precondition: Hina resists Poison on her sheet", String(hinaT.actor.system.props.affinity_9 ?? "").toUpperCase(), "RS");
  eq("S1 5 targets with the shield (4 PCs + Fox fire), 4 in control", [r.targets.length, (ctrl.targets ?? []).length], [5, 4]);
  eq("S1 exactly one shieldedVia slot, and it is the Fox fire", r.targets.filter((t) => t.shieldedVia).map((t) => t.t), ["Fox fire"]);
  ok("S1 ruling 2: every row's Massive part reads (÷4), shield run", r.rows.length === 5 && r.rows.every((x) => x.mods.some((p) => p.source === "Massive (÷4)")), r.rows.map((x) => x.mods));
  ok("S1 ruling 2: every row's Massive part reads (÷4), control run", r.ctrlRows.length === 4 && r.ctrlRows.every((x) => x.mods.some((p) => p.source === "Massive (÷4)")), r.ctrlRows.map((x) => x.mods));
  for (const tok of [kerenT, blancheT, zargT]) eq(`S1 ${tok.name}'s row identical to control`, sigRow(rowByTok(m, tok)), sigRow(rowByTok(ctrl, tok)));
  ok("S1 precondition: the Fox fire's incoming share exceeds its PV (else no overflow to test)", foxIncoming > SHIELD_PV, { foxIncoming });
  eq("S1 Fox fire row: damage 12, shieldAbsorbed 12", [fox?.damage, fox?.shieldAbsorbed], [SHIELD_PV, SHIELD_PV]);
  eq("S1 shieldedBy: absorbed 12 + overflow (pre-reduction) = the Fox fire's share", [hina?.shieldedBy?.absorbed, hina?.shieldedBy?.overflow], [SHIELD_PV, overflow]);
  eq("S1 ruling 1: Hina's row affinity RS (the real code)", hina?.affinity, "RS");
  // Ruling 2026-12-06 (2): Hina's OWN flat reduction applies to the overflow, before affinity.
  // PRECONDITION: her unshielded control row really carries a flat reduction part (non-Massive, not a percent
  // part), else the assertions below prove nothing. Her control row = what her own row does without the shield.
  const hinaCtrl = rowByTok(ctrl, hinaT);
  const ctrlFlat = (hinaCtrl?.damageModParts ?? []).filter((p) => !/^Massive/.test(String(p.source)) && !/%\)$/.test(String(p.source)) && num(p.amount) < 0);
  const flatSum = ctrlFlat.reduce((s, p) => s + num(p.amount), 0);
  S.hinaFlat = flatSum;
  ok("S1 precondition: Hina's UNSHIELDED control row shows a flat reduction part (else the reduction test is vacuous)", ctrlFlat.length >= 1 && flatSum < 0, hinaCtrl?.damageModParts);
  eq("S1 control: Hina's unshielded row = affinity(share + her parts)", hinaCtrl?.damage, SNAP.applyAffinityToDamage(Math.max(0, share + otherMods(rowOf(hinaCtrl))), "RS"));
  const reduced = Math.max(0, overflow + flatSum);
  r.reduced = reduced; r.flatSum = flatSum; r.ctrlHinaDamage = hinaCtrl?.damage;
  eq("S1 flat reduction: Hina takes ceil((overflow + flat) / 2)  [reduction BEFORE affinity]", hina?.damage, SNAP.applyAffinityToDamage(reduced, "RS"));
  ok("S1 flat reduction: the number actually moved vs the old overflow-only result", hina?.damage !== SNAP.applyAffinityToDamage(overflow, "RS"), { old: SNAP.applyAffinityToDamage(overflow, "RS"), now: hina?.damage });
  eq("S1 Q-b: Hina's rawDamage = the overflow after her flat reduction (pre-affinity)", hina?.rawDamage, reduced);
  ok("S1 Q-b: Hina's breakdown lists her reduction part(s) with their real source labels", ctrlFlat.every((c) => (hina?.damageModParts ?? []).some((p) => p.source === c.source && num(p.amount) === num(c.amount))), { ctrlFlat, parts: hina?.damageModParts });
  ok("S1 Q-b: Hina's breakdown names the phantasm (-12)", (hina?.damageModParts ?? []).some((p) => p.source === "Absorbed by Fox fire (Illusory Shield)" && num(p.amount) === -SHIELD_PV), hina?.damageModParts);
  eq("S1 Q-b: base + Hina's parts = her rawDamage (the tooltip reconciles)", base + (hina?.damageModParts ?? []).reduce((s, p) => s + num(p.amount), 0), hina?.rawDamage);
  ok("S1 hit list: Hina out, Fox fire in", !(m.hitTokenUuids ?? []).includes(hinaT.uuid) && (m.hitTokenUuids ?? []).includes(foxT.uuid), r.hit);
  eq("S1 B1: the split used the engine-derived code (link.overflowAffinity)", (m.shieldLinks ?? []).map((l) => l.overflowAffinity ?? null), ["RS"]);
  return r;
});

await section("S2_resolve", async () => {
  if (!S.m) throw new Error("no shielded result from S1");
  const sim = (mm, accepted) => T.runDirectorSkillSimulate({ skillUuid: wb.uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: [hinaT.uuid],
    arOverride: { targets: mm.targets, perTargetResults: mm.perTargetResults, hitTokenUuids: mm.hitTokenUuids, acceptedCardReactions: accepted } });
  const joins = () => [joinFor(kerenT), joinFor(blancheT), joinFor(zargT)];
  const hp0 = (tok) => num(tok.actor.system.props.current_hp);
  const r = {};
  {
    const res = await sim(S.m, [...joins(), S.shieldStamped]);
    const w = res.perActorWrites ?? [];
    const dmg = (tok) => num(rowByTok(S.m, tok)?.damage);
    r.ne = { ok: res.ok, err: res.resolveError ?? null, hp0: Object.fromEntries([hinaT, foxT, kerenT, blancheT, zargT].map((t) => [t.name, hp0(t)])),
      writes: Object.fromEntries([hinaT, foxT, kerenT, blancheT, zargT].map((t) => [t.name, hpOfW(w, t)])), rows: Object.fromEntries([hinaT, foxT, kerenT, blancheT, zargT].map((t) => [t.name, dmg(t)])) };
    ok("S2 resolve ok", res.ok && !res.resolveError, res.resolveError);
    eq("S2 Hina's HP drops by her row (the RS overflow)", hpOfW(w, hinaT).at(-1), Math.max(0, hp0(hinaT) - dmg(hinaT)));
    eq("S2 flat reduction: that row is affinity(overflow + her flat reduction), and HP is written by exactly it", [dmg(hinaT), hpOfW(w, hinaT).at(-1)],
      [SNAP.applyAffinityToDamage(Math.max(0, num(S.m.perTargetResults.find((p) => p.tokenUuid === hinaT.uuid)?.shieldedBy?.overflow) + num(S.hinaFlat)), "RS"), Math.max(0, hp0(hinaT) - SNAP.applyAffinityToDamage(Math.max(0, num(S.m.perTargetResults.find((p) => p.tokenUuid === hinaT.uuid)?.shieldedBy?.overflow) + num(S.hinaFlat)), "RS"))]);
    eq("S2 Fox fire's HP drops by 12 (to 0)", hpOfW(w, foxT).at(-1), Math.max(0, hp0(foxT) - SHIELD_PV));
    for (const tok of [blancheT, zargT]) eq(`S2 ${tok.name} takes her control share`, hpOfW(w, tok).at(-1), Math.max(0, hp0(tok) - num(rowByTok(S.ctrl, tok)?.damage)));
    ok("S2 Keren takes her control share (or lands on her hold-on floor)", hpOfW(w, kerenT).length && hpOfW(w, kerenT).at(-1) <= Math.max(1, hp0(kerenT) - num(rowByTok(S.ctrl, kerenT)?.damage)), { hp0: hp0(kerenT), w: hpOfW(w, kerenT) });
  }
  // Ruling 1, AB and IM: Hina's Poison affinity changed in-run only, HP lowered so a heal is visible.
  const props0 = { aff: hinaT.actor.system.props.affinity_9, hp: hp0(hinaT) };
  try {
    for (const code of ["AB", "IM"]) {
      await hinaT.actor.update({ "system.props.affinity_9": code, "system.props.current_hp": 60 });
      await sleep(250);
      const sh = await shieldDecision(S.wbAr, hinaT);
      const m = await CM.applyTargetSetMutation({ ar: S.wbAr, accepted: [...joins(), sh.stamped], attackerActor: nid, round: 1 });
      const hina = rowByTok(m, hinaT);
      const overflow = num(hina?.shieldedBy?.overflow);
      const res = await sim(m, [...joins(), sh.stamped]);
      const w = res.perActorWrites ?? [];
      const maxHp = num(hinaT.actor.system.props.max_hp);
      r[code] = { sheet: hinaT.actor.system.props.affinity_9, row: hina ? { ...rowOf(hina), shieldedBy: hina.shieldedBy } : null, hpWrites: hpOfW(w, hinaT), ok: res.ok, err: res.resolveError ?? null };
      eq(`S2 ${code} precondition: sheet reads ${code} and the shield engaged`, [String(r[code].sheet).toUpperCase(), !!hina?.shieldedBy, overflow > 0], [code, true, true]);
      eq(`S2 ${code}: Hina's row affinity`, hina?.affinity, code);
      if (code === "AB") {
        const red = Math.max(0, overflow + num(S.hinaFlat));   // reduction first, as a normal absorb row does
        eq("S2 AB: row keeps the REDUCED overflow amount under AB", hina?.damage, red);
        eq("S2 AB: Hina's HP goes UP by the reduced overflow (RESOLVE heals)", hpOfW(w, hinaT).at(-1), Math.min(maxHp, 60 + red));
      } else {
        eq("S2 IM: row damage 0 (still a forced hit)", [hina?.damage, hina?.hit], [0, true]);
        ok("S2 IM: no HP loss for Hina", hpOfW(w, hinaT).every((v) => v >= 60), hpOfW(w, hinaT));
      }
    }
  } finally {
    await hinaT.actor.update({ "system.props.affinity_9": props0.aff, "system.props.current_hp": props0.hp });
    await sleep(200);
  }
  return r;
});

await section("S3_missed_row", async () => {
  if (!foxT) throw new Error("no Fox fire from S0");
  const ts = nid.items.getName("Tail Stab");
  if (!ts) throw new Error("no Tail Stab on Nidhogg");
  const tcompute = (tok, force = null) => T.runDirectorSkillCompute({ skillUuid: ts.uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: [tok.uuid], ...(force ? { force } : {}) });
  // Learn the real check shape (bonus, dice sizes) and both defences from the engine.
  const pB = await tcompute(blancheT), pF = await tcompute(foxT);
  const roll = pB.actionResult?.roll ?? null;
  const bonus = roll ? num(roll.total) - num(roll.rA) - num(roll.rB) : null;
  const dA = num(roll?.dA ?? roll?.attrs?.dA ?? 0) || 12, dB = num(roll?.dB ?? roll?.attrs?.dB ?? 0) || 12;
  const defB = num(pB.actionResult?.perTargetResults?.[0]?.defense), defF = num(pF.actionResult?.perTargetResults?.[0]?.defense);
  // Highest qualifying High Roll first (a bigger hit), never doubles (no crit, no fumble).
  let dice = null;
  for (let a = dA; a >= 1; a--) for (let b = dB; b >= 1; b--) {
    if (a === b) continue;
    const tot = a + b + bonus;
    if (tot >= defF && tot < defB && (!dice || Math.max(a, b) > Math.max(dice.rA, dice.rB))) dice = { rA: a, rB: b };
  }
  const r = { element: pB.actionResult?.damageType ?? null, isCheck: !!pB.actionResult?.isCheck, bonus, dA, dB, defB, defF, dice };
  ok("S3 precondition: Tail Stab has an Accuracy Check", r.isCheck, r);
  ok("S3 precondition: a non-double roll beats the Fox fire's DEF but not Blanche's", !!dice, r);
  if (!dice) return r;
  const res = await tcompute(blancheT, dice);
  const ar = res.actionResult;
  if (!res.ok || !ar) throw new Error(`Tail Stab compute failed: ${res.reason}`);
  const own = (ar.perTargetResults ?? [])[0];
  const elKey = String(ar.damageType ?? "").trim().toLowerCase();
  const sheetCode = SNAP.readAffinities(blancheT.actor)[elKey];
  r.roll = ar.roll; r.ownRow = own ? { ...rowOf(own), keys: Object.keys(own) } : null; r.sheetCode = sheetCode;
  eq("S3 precondition: Blanche's own row MISSED (real flat row: hit false, affinity NE, no element key)", [own?.hit, own?.affinity, own ? ("element" in own) : null], [false, "NE", false]);
  eq("S3 precondition: Blanche resists the element on her sheet", sheetCode, "RS");
  // Tail Stab is a small hit (run 2: 6 on the Fox fire), so the phantasm gets 1 PV here (in-run) to leave an overflow.
  const pv0 = num(foxT.actor.system.props.current_hp);
  const PV3 = 1;
  await foxT.actor.update({ "system.props.current_hp": PV3 });
  await sleep(250);
  r.pv = PV3;
  try {
  const runOn = async (mod, label) => {
    const sh = await shieldDecision(ar, blancheT);
    if (!sh.stamped) throw new Error(`${label}: no shield candidate (${JSON.stringify(sh.scanned)})`);
    const m = await mod.applyTargetSetMutation({ ar, accepted: [sh.stamped], attackerActor: nid, round: 1 });
    const b = rowByTok(m, blancheT), f = rowByTok(m, foxT);
    return { m, stamped: sh.stamped, out: { blanche: b ? { ...rowOf(b), shieldedBy: b.shieldedBy ?? null } : null, fox: f ? { ...rowOf(f), shieldAbsorbed: f.shieldAbsorbed } : null, mutationsApplied: m.mutationsApplied } };
  };
  // The ONE assertion, applied to both codes.
  const b1 = (o) => {
    const ov = num(o.blanche?.shieldedBy?.overflow);
    // Flat-reduction ruling (2026-12-06 (2)): Blanche's own flat reduction (here Defensive Mastery -5 and Reduction
    // (Physical) -6 = 11 >= the overflow 11) is taken off the overflow BEFORE the affinity, so the new code's number is
    // 0 and the discriminator for B1 is the affinity CODE (RS vs the pre-B1 NE) and the damage (0 vs the raw 11).
    const red = o.blanche?.shieldedBy?.reduced != null ? num(o.blanche.shieldedBy.reduced) : ov;
    const want = SNAP.applyAffinityToDamage(red, "RS");
    return { pre: !!o.fox?.hit && !!o.blanche?.shieldedBy && ov > 0,
      pass: o.blanche?.affinity === "RS" && o.blanche?.damage === want,
      got: { affinity: o.blanche?.affinity, damage: o.blanche?.damage, overflow: ov, reduced: red }, want: { affinity: "RS", damage: want } };
  };
  const NEW = await runOn(CM, "new");
  r.new = NEW.out; r.newVerdict = b1(NEW.out);
  ok("S3 precondition: the Fox fire was hit and the shield engaged with an overflow (new code)", r.newVerdict.pre, NEW.out);
  ok("S3 B1 [current code]: Blanche's overflow row is [RS] with the halved overflow", r.newVerdict.pass, r.newVerdict);
  if (typeof globalThis.__WB_OLD_CM_SRC === "string") {
    const OLD = await forkCM(globalThis.__WB_OLD_CM_SRC);
    const o = await runOn(OLD, "old");
    r.old = o.out; r.oldVerdict = b1(o.out);
    // The red half: recorded, and asserted as "the pre-B1 code reproduces the reviewer's bug".
    ok("S3 RED-HALF precondition: the shield engaged with an overflow on the pre-B1 code too", r.oldVerdict.pre, o.out);
    ok("S3 RED-HALF: the same B1 assertion FAILS on the pre-B1 code (it gives NE + the raw overflow)", !r.oldVerdict.pass && o.out.blanche?.affinity === "NE"
      && o.out.blanche?.damage === num(o.out.blanche?.shieldedBy?.overflow), r.oldVerdict);
  } else r.old = "no __WB_OLD_CM_SRC prelude: red half not run";
  // RESOLVE the green result: Blanche loses the RS overflow, the Fox fire its 12.
  const sim = await T.runDirectorSkillSimulate({ skillUuid: ts.uuid, casterTokenUuid: nidTok.uuid, targetTokenUuids: [blancheT.uuid], force: dice,
    arOverride: { targets: NEW.m.targets, perTargetResults: NEW.m.perTargetResults, hitTokenUuids: NEW.m.hitTokenUuids, acceptedCardReactions: [NEW.stamped] } });
  const w = sim.perActorWrites ?? [];
  const hp0 = (tok) => num(tok.actor.system.props.current_hp);
  r.resolve = { ok: sim.ok, err: sim.resolveError ?? null, blanche: [hp0(blancheT), hpOfW(w, blancheT)], fox: [hp0(foxT), hpOfW(w, foxT)] };
  ok("S3 resolve ok", sim.ok && !sim.resolveError, sim.resolveError);
  eq("S3 RESOLVE: Blanche's HP drops by her RS overflow row (0 here: her flat reduction eats the overflow, so no HP write)", hpOfW(w, blancheT).at(-1) ?? hp0(blancheT), Math.max(0, hp0(blancheT) - num(NEW.out.blanche?.damage)));
  eq("S3 flat reduction: overflow 11 fully eaten by Blanche's reduction -> row damage 0, hit false", [NEW.out.blanche?.damage, NEW.out.blanche?.hit, NEW.out.blanche?.rawDamage], [0, false, 0]);
  eq("S3 RESOLVE: the Fox fire's HP drops by its PV (to 0)", hpOfW(w, foxT).at(-1), Math.max(0, hp0(foxT) - PV3));
  } finally {
    await foxT.actor.update({ "system.props.current_hp": pv0 });
    await sleep(200);
  }
  return r;
});

await section("S4_failsafe", async () => {
  if (!S.wbAr || !S.m) throw new Error("no Wailing Breath shield result from S1");
  const AP = await import(`${BD}/action-profile.js`);
  const src = await (await fetch(`${BD}/card-mutations.js?wbfork2=${Date.now()}`, { cache: "no-store" })).text();
  const FORK = await forkCM(src, { seam: true });
  const run = async (stub) => {
    globalThis.__wbRecomputeStub = stub;
    try {
      const sh = await shieldDecision(S.wbAr, hinaT);
      const accepted = [joinFor(kerenT), joinFor(blancheT), joinFor(zargT), sh.stamped];
      return await withWarns(() => FORK.applyTargetSetMutation({ ar: S.wbAr, accepted, attackerActor: nid, round: 1 }));
    } finally { delete globalThis.__wbRecomputeStub; }
  };
  const r = {};
  const pass = await run({ recomputeActionProfile: (...a) => AP.recomputeActionProfile(...a) });
  r.passthrough = { targets: (pass.v.targets ?? []).map((t) => nm(t.tokenUuid)), hina: rowOf(rowByTok(pass.v, hinaT) ?? {}) };
  eq("S4 control: fork + passthrough = the real module (same rows as S1)", (pass.v.perTargetResults ?? []).map(sigRow), (S.m.perTargetResults ?? []).map(sigRow));
  const origHina = sigRow(rowByTok(S.wbAr, hinaT));
  for (const [label, stub] of [
    ["throws", { recomputeActionProfile: async () => { throw new Error("forced re-derive failure (shield fail-safe check)"); } }],
    ["returns {}", { recomputeActionProfile: async () => ({}) }],
  ]) {
    const { v: m, ws } = await run(stub);
    const shieldMoot = (m.gmDroppedReactions ?? []).filter((d) => String(d?.carrierUuid ?? "").endsWith(SHIELD_ITEM_ID));
    const shieldKept = (m.acceptedAfterGm ?? []).filter((d) => String(d?.carrierUuid ?? "").endsWith(SHIELD_ITEM_ID));
    r[label] = { targets: (m.targets ?? []).map((t) => ({ t: nm(t.tokenUuid), shieldedVia: !!t.shieldedVia, outOfChain: !!t.shieldedOutOfChain })),
      rows: (m.perTargetResults ?? []).map(rowOf), hit: Array.isArray(m.hitTokenUuids) ? m.hitTokenUuids.map(nm) : m.hitTokenUuids,
      shieldMoot: shieldMoot.map((d) => d.dropReason ?? null), shieldKept: shieldKept.length, warns: ws.filter((x) => /Illusory Shield|Massive/.test(x)) };
    ok(`S4 (${label}) precondition: the fail-safe path ran (Massive warn for the joiners)`, ws.some((x) => /Massive re-derive failed — 3 joiner/.test(x)), r[label].warns);
    ok(`S4 (${label}): the shield warn fired`, ws.some((x) => /Illusory Shield slot\(s\) dropped/.test(x)), r[label].warns);
    ok(`S4 (${label}): no shield slot and no Fox fire target left`, !(m.targets ?? []).some((t) => t?.shieldedVia || t?.tokenUuid === foxT.uuid), r[label].targets);
    ok(`S4 (${label}): no Fox fire row, no row carries shieldedBy`, !(m.perTargetResults ?? []).some((p) => p.tokenUuid === foxT.uuid || p.shieldedBy), r[label].rows);
    eq(`S4 (${label}): Hina's row is back to the original undivided-free one`, sigRow(rowByTok(m, hinaT)), origHina);
    ok(`S4 (${label}): Hina no longer marked out of the chain`, !(m.targets ?? []).some((t) => t?.shieldedOutOfChain), r[label].targets);
    eq(`S4 (${label}): the shield decision moved to the moot list, none kept`, [shieldMoot.length, shieldKept.length], [1, 0]);
    eq(`S4 (${label}): result carries no shield link`, m.shieldLinks ?? null, null);
  }
  return r;
});

try { await scene.deleteEmbeddedDocuments("Token", toks.map((t) => t.id)); } catch {}
const failed = asserts.filter((a) => !a.ok);
return { passed: asserts.length - failed.length, failedCount: failed.length, failed, asserts, ...out };
