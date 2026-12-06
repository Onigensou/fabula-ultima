// Army of the Damned PHASE-3 redesign, headless step F (tools/handoffs/army-phase3-spec.md §2d + §5 "F asserts").
// Replaces the retired checks/army-of-the-damned-a(.pre).js (old Active-skill design).
// Real Battle Director + Soul Tithe on a throwaway snapshot; never the live world. Run from tools/fvtt-playwright:
//   node ../snapshot-runner/bin/run.mjs --snapshot <snap> --port 30191 --canvas off --time-warp 20 \
//     --eval ../snapshot-runner/checks/army-phase3.js --author ../snapshot-runner/checks/army-phase3-emit.mjs --dump <out.json>
// (--author implies --scenario: the SC library is prepended.) army-phase3-emit.mjs runs the REAL page half of
// tools/fvtt-playwright/scripts/_author-nidhogg-army-phase.mjs in-page (the snapshot holds the pre-author world).
// How the Boss Cycle is driven (REAL path, no state hand-written): the dragon's HP is WRITTEN to 0 at the end of a
// party turn (dragon phases 1-2: after his first turn; phase 3: round 2 once he has <= 2 turns left), so the engine's
// own pendingBeat plays the fall, onDown destroys the fragments, the round boundary exposes the Crystal and the next
// returns him with cycle + 1. The Crystal is topped back to full at every Crystal Round end (so it never dies first).
// At the end of the 2nd Crystal Round the PCs are set: Hina full, Keren max-20, Zarg full, Blanche 0 (KO).
// Probes (direct, inside the dragon's DECLARE barrier, board restored before he acts): Wailing Breath formula at
// cycle 0 / 1 with MP 350; Soul Devour / Soul Confluence AI pools on arranged fragment boards; save -> reconstruct;
// a second round_start dispatch. A pinned rider is killed (HP write) between TURN_END and TURN_START in phase-3 round 2.
const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", TAG = "armyOfTheDamned", ARMY = "Army of the Damned";
const PCS = ["Hina", "Keren", "Blanche", "Zarg"];
const WB_NEW = "CUR_MP >= 300 && BOSS_CYCLE >= 1";
const CF_AI_NEW = "ACTIVATION_NO == 1 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 2 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT >= 200 && CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT < 300 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT - CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT >= 50";
const RW = globalThis.__timeWarp?.real ?? null;
const realNow = () => (RW?.pn ? RW.pn() : performance.now());
const realInterval = (fn, ms) => (RW?.si ? RW.si.call(globalThis, fn, ms) : setInterval(fn, ms));
const T0 = realNow(); const ts = () => +((realNow() - T0) / 1000).toFixed(2);
const J = (v) => { try { return JSON.parse(JSON.stringify(v ?? null)); } catch { return String(v); } };
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const BR = await SC.mod("battle-director/boss-rules/boss-rules.js");
const BC = await SC.mod("battle-director/boss-rules/boss-cycle.js");
const PERS = await SC.mod("battle-director/persistence.js");
const CER = await SC.mod("conflict-event/conflict-event-runtime.js");
const R = { turns: [], pins: [], reval: [], boards: {}, preRS: {}, kills: [], declares: [], probes: {}, show: [], persist: null, rerun: null, riderKill: null, setPcs: null, coreTopUps: [], errs: [] };
const err = (k, e) => { if (R.errs.length < 60) R.errs.push(`${k}: ${String(e?.stack ?? e).slice(0, 300)}`); };

// ── 1. authored data landed (the author's real page half, then read back as the engine reads it) ──
let authorOk = false;
await SC.section("1 authored data landed", async () => {
  await SC.author("army-phase3-emit");
  const au = SC._authored["army-phase3-emit"]; SC.note("author", J(au));
  authorOk = !!au?.ok;
  const base = game.actors.get("UfL16aNJqFM6Zw55");
  const P = base._source.system.props, T = P.action_pattern_table;
  const it = (id) => base.items.get(id)?._source?.system?.props ?? {};
  SC.expect("1 Army item skill_type Passive", it("yP9hB7ylwkXr0nwM").skill_type, "eq", "Passive");
  SC.expect("1 Army item effect row 0 $deleted", it("yP9hB7ylwkXr0nwM").effect_table?.["0"]?.$deleted, "eq", true);
  SC.expect("1 Army item keeps animation_script", String(it("yP9hB7ylwkXr0nwM").animation_script ?? "").length, "gt", 0);
  SC.expect("1 AI row 7 (Army) $deleted", T["7"]?.$deleted, "eq", true, { evidence: T["7"]?.action_pattern_name });
  // 2026-12-05 (wb-inhale-spec): once the Wailing Breath author has run, row 4 is the forced release and the cycle gate lives on
  // the "Wailing Inhale" row (its string starts with WB_NEW). Without that author, row 4 still carries WB_NEW (the army author's write).
  const wiRow = Object.values(T).find((r) => r?.action_pattern_name === "Wailing Inhale" && !r?.$deleted);
  if (wiRow) {
    SC.expect("1 Wailing Breath row 4 = release gate (WB author ran)", T["4"]?.action_pattern_string, "eq", "AE_COUNT_WAILING_INHALE >= 1");
    SC.expect("1 Wailing Inhale row carries the cycle gate", String(wiRow.action_pattern_string ?? "").startsWith(WB_NEW), "eq", true, { evidence: wiRow.action_pattern_string });
  } else SC.expect("1 Wailing Breath row 4 string", T["4"]?.action_pattern_string, "eq", WB_NEW);
  SC.expect("1 Soul Confluence AI row 8 string", T["8"]?.action_pattern_string, "eq", CF_AI_NEW);
  SC.expect("1 Soul Devour target_eligibility", it("jySNvluZNVA4v9ee").target_eligibility, "eq", "TARGET_IS_CONFLICT_OBJECT_SOUL_FRAGMENT == 1 && TARGET_MAX_HP >= 50");
  SC.expect("1 Soul Devour row 3 conflict_action", it("jySNvluZNVA4v9ee").effect_table?.["3"]?.conflict_action, "eq", "destroy refund=max_only show=none remnant=armyOfTheDamned");
  SC.expect("1 Soul Confluence row 0 conflict_action", it("QUqlYIl5koAHVWJT").effect_table?.["0"]?.conflict_action, "eq", "mergeFragments show=none remnant=armyOfTheDamned");
  const cfg = BC.readCycleConfig(base);
  SC.expect("1 readCycleConfig phaseTags length 1", cfg?.phaseTags?.length, "eq", 1, { evidence: J(cfg?.phaseTags) });
  SC.expect("1 phaseTags[0] = armyOfTheDamned from 2, show yP9hB7ylwkXr0nwM", J(cfg?.phaseTags?.[0]), "eq", { tag: TAG, fromCycle: 2, toCycle: null, showItem: "yP9hB7ylwkXr0nwM" });
});
if (!authorOk) return await SC.end();

// ── accessors ──
const dir = () => SC.director({ required: false });
const dcom = () => dir()?.dCombat ?? null;
const actOf = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const isFrag = (c) => actOf(c)?.flags?.[NS]?.conflictObject === "soul-fragment";
const ownerOf = (c) => { const u = c?.tokenDoc?.flags?.[NS]?.soulFragmentOwner; if (!u) return null; try { return strip(fromUuidSync(u)?.name) || `?${u}`; } catch { return `?${u}`; } };
const nidC = () => (dcom()?.combatants ?? []).find((c) => strip(c.actorDoc?.name) === NID) ?? null;
const label = (idOrC) => { const c = typeof idOrC === "string" ? dcom()?.findById?.(idOrC) : idOrC; if (!c) return idOrC ? `?${String(idOrC).slice(0, 6)}` : null;
  if (isFrag(c)) return `F:${ownerOf(c)}`; if (c === nidC()) return "N"; return `${c.side === "party" ? "P" : "E"}:${strip(c.actorDoc?.name)}`; };
const hpOf = (c) => Number(actOf(c)?.system?.props?.current_hp);
const maxOf = (c) => Number(actOf(c)?.system?.props?.max_hp);
const permOf = (c) => !!actOf(c)?.effects?.find?.((e) => e?.flags?.[NS]?.soulFragmentMark === true)?.flags?.[NS]?.soulPermanent;
const frags = () => (dcom()?.combatants ?? []).filter(isFrag);
const cyc = () => { try { return BR.bossCycle(dir()); } catch (e) { return `threw ${e}`; } };
const tagOf = () => { try { const x = BR.bossPhaseTag(dir(), TAG); return x ? { cycle: x.cycle, phaseRound: x.phaseRound, showItem: x.showItem, leader: x.c?.id ?? null } : null; } catch (e) { return { threw: String(e) }; } };
const coreSt = () => { try { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; const s = a ? BC.readState(a) : null; return a ? { hp: Number(a.system.props.current_hp), max: Number(a.system.props.max_hp), phase: s?.phase ?? null, cycle: s?.cycle ?? null, phaseRound: s?.phaseRound ?? null } : null; } catch (e) { return { err: String(e) }; } };
const fragRow = (c) => ({ id: c.id, who: label(c), hp: hpOf(c), max: maxOf(c), perm: permOf(c), tr: c.turnsRemaining, fu: J(c.followUp ?? null), dead: !!c.isDefeatedLive?.() });
const pcRow = (n) => { try { const s = SC.snap(n); const a = SC.actor(n); return { hp: s.hp, max: s.max, defeated: s.defeated, servant: !!a?.effects?.find?.((e) => e?.flags?.[NS]?.noxServant), torn: (a?.effects?.contents ?? []).filter((e) => /torn/i.test(e.name)).map((e) => e.name) }; } catch (e) { return { err: String(e?.message ?? e) }; } };
const board = (why) => { const c = dcom(), n = nidC(); return { why, t: ts(), round: c?.round ?? null, state: SC.state(), cyc: cyc(), tag: tagOf(), core: coreSt(),
  nid: n ? { id: n.id, hp: hpOf(n), tr: n.turnsRemaining, tpr: n.turnsPerRound } : null, cur: label(c?.currentCombatantId ?? null), side: c?.currentSide ?? null,
  frags: frags().map(fragRow), pcs: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])),
  kalinaFrag: frags().some((f) => ownerOf(f) === "Kalina"), party: (c?.combatants ?? []).filter((x) => x.side === "party").map((x) => ({ who: label(x), tr: x.turnsRemaining })) }; };

// ── recorders ──
const logs = SC.captureLogs(["ai", "errors", { army: /Army of the Damned:|follow-up:|boss-cycle: .*(returns|falls|phase |binds)|no eligible|Army show|the round goes on without it/i }], { limit: 4000 });
const picks = await SC.recordPicks({});
const acts = SC.recordActs({ attribute: (cur) => ({ who: label(cur) }) });

// ── probes ──
const evalF = async (f, a) => { try { return await FUCompanion.api.battleContext.evaluatePatternFormula(f, { performerActor: a }); } catch (e) { return `threw ${e}`; } };
async function wbProbe() {
  const a = SC.actor(NID); const mp0 = Number(a.system.props.current_mp);
  await a.update({ "system.props.current_mp": 350 });
  const r = { cyc: cyc(), mp0, mpSet: Number(a.system.props.current_mp), wb: await evalF(WB_NEW, a), bossCycle: await evalF("BOSS_CYCLE", a), mpPart: await evalF("CUR_MP >= 300", a) };
  await a.update({ "system.props.current_mp": mp0 }); r.mpRestored = Number(a.system.props.current_mp);
  return r;
}
const cand = (p, n) => { const x = (p?.candidates ?? []).find((c) => c.name === n); return x ? { feasible: x.feasible, reasons: x.reasons, unavailable: x.unavailable, cd: x.cooldownBlocked } : null; };
const poolSum = (p, n) => ({ chosen: p?.chosen ?? null, pool: (p?.pool ?? []).map((x) => x.name), cand: cand(p, n), names: (p?.candidates ?? []).map((c) => c.name) });
async function sdcfProbes() {
  const out = { t: ts(), round: dcom()?.round };
  const a = SC.actor(NID); const mp0 = Number(a.system.props.current_mp);
  const fs = frags().filter((c) => hpOf(c) > 0);
  const keep = fs.map((c) => ({ c, hp: hpOf(c), max: maxOf(c) }));
  const setF = async (c, hp, max) => { await actOf(c).update({ "system.props.max_hp": max, "system.props.current_hp": hp }, { fuHpFloorBypass: true }); };
  out.before = keep.map((k) => ({ who: label(k.c), hp: k.hp, max: k.max, perm: permOf(k.c) }));
  try {
    const ord = fs.filter((c) => !permOf(c));
    out.nOrd = ord.length; out.nAll = fs.length;
    // 7a: every fragment under Max 50, MP 50
    await a.update({ "system.props.current_mp": 50 });
    for (const c of fs) await setF(c, 1, 1);
    out.sd_allSmall = poolSum(await SC.aiPool(NID, { activationIndex: 2 }), "Soul Devour");
    // 7b: one ordinary fragment at 60/60
    if (ord[0]) { await setF(ord[0], 60, 60); out.sd_one60 = { target: label(ord[0]), ...poolSum(await SC.aiPool(NID, { activationIndex: 2 }), "Soul Devour") }; await setF(ord[0], 1, 1); }
    await a.update({ "system.props.current_mp": mp0 });
    // 8: activation 1 boards (Soul Confluence row needs ACTIVATION_NO == 1)
    const tri = [...ord, ...fs.filter((c) => permOf(c))].slice(0, 3); out.cfBoard = tri.map(label);
    if (tri.length >= 3) {
      const others = fs.filter((c) => !tri.includes(c)); for (const c of others) await setF(c, 1, 1);
      await setF(tri[0], 250, 250); await setF(tri[1], 1, 1); await setF(tri[2], 1, 1);
      out.cf_big_1_1 = poolSum(await SC.aiPool(NID, { activationIndex: 1 }), "Soul Confluence");
      await setF(tri[1], 60, 60);
      out.cf_big_60_1 = poolSum(await SC.aiPool(NID, { activationIndex: 1 }), "Soul Confluence");
      await setF(tri[0], 310, 310);
      out.cf_310_60_1 = poolSum(await SC.aiPool(NID, { activationIndex: 1 }), "Soul Confluence");
    }
  } catch (e) { out.err = String(e?.stack ?? e).slice(0, 400); }
  finally {
    try { await a.update({ "system.props.current_mp": mp0 }); for (const k of keep) await setF(k.c, k.hp, k.max); } catch (e) { out.restoreErr = String(e); }
    out.after = keep.map((k) => ({ who: label(k.c), hp: hpOf(k.c), max: maxOf(k.c) })); out.mpAfter = Number(a.system.props.current_mp); out.mp0 = mp0;
  }
  return out;
}
async function persistTest(pinnedId) {
  const d = dir(), c = d.dCombat; const out = { t: ts(), round: c.round, pinned: label(pinnedId) };
  try {
    out.live = frags().map((f) => ({ id: f.id, who: label(f), tr: f.turnsRemaining, fu: J(f.followUp ?? null) })); out.liveCur = c.currentCombatantId;
    await PERS.saveDirectorState(d); const f = PERS.findSavedDirectorState(); out.found = !!f;
    const rdc = f ? await PERS.reconstructDirectorCombat(f.state, f.scene) : null;
    out.restCur = rdc?.currentCombatantId ?? null;
    out.rest = rdc ? out.live.map((l) => { const x = rdc.combatants.find((y) => y.id === l.id); return x ? { id: x.id, tr: x.turnsRemaining, fu: J(x.followUp ?? null) } : { id: l.id, missing: true }; }) : null;
    try { out.restEligibleEnemy = rdc ? rdc.eligibleOnSide("enemy").map((x) => label(x.id)) : null; } catch (e) { out.restEligibleEnemy = `threw ${e}`; }
    try { out.restPick = rdc && rdc.findById(rdc.currentCombatantId) ? label(rdc.currentCombatantId) : null; } catch {}
  } catch (e) { out.err = String(e?.stack ?? e).slice(0, 400); }
  return out;
}
let manualRS = false;
async function rerunTest() {
  const out = { t: ts(), before: board("rerun before") };
  manualRS = true;
  try { out.ret = J(await CER.dispatchConflictEventLifecycle(dir(), "round_start")); } catch (e) { out.err = String(e?.stack ?? e).slice(0, 300); }
  finally { manualRS = false; }
  await SC.sleep(600); out.after = board("rerun after");
  return out;
}

// ── show spy: every fromUuid that resolves to the Army item (playSkillAnimation / resolveAnimationSpec resolve it) ──
// ── the dragon's DECLARE barrier: probes run here while the FSM is parked ──
SC.atBarrier("nid-declare", async (ctx) => {
  const n = nidC(); const idx = n ? n.turnsPerRound - n.turnsRemaining + 1 : null; const tg = tagOf(); const cy = cyc();
  R.declares.push({ t: ts(), round: ctx.round, cyc: cy, tag: !!tg, idx, tr: n?.turnsRemaining });
  if ((cy === 0 || cy === 1) && !R.probes["wb" + cy]) R.probes["wb" + cy] = await wbProbe();
  if (tg && ctx.round === tg.phaseRound && idx === 1 && !R.rerun) { R.rerun = await replayTest(); R.probes.sdcf = await sdcfProbes(); }
  return null;
}, { caster: NID, repeat: true, when: () => true, optional: true });

// ── Soul Tithe onRoundStart, observed through its own log lines (the registry entry is frozen, run 2): the runtime logs
//    "round_start → soul-tithe.onRoundStart()" right before the call and the handler logs "Army of the Damned: N raised"
//    after its raise + grant + save (before the show). A sync board snapshot at each line = entry / exit state. ──
const PCK = await SC.mod("battle-director/presentation-clock.js");
R.rs = []; R.rsWrapped = true;
const conOrig = {};
for (const k of ["log", "info", "debug"]) { conOrig[k] = console[k]; console[k] = function (...a) {
  try { const txt = a.map((x) => (typeof x === "string" ? x : "")).join(" ");
    if (/round_start → soul-tithe\.onRoundStart/.test(txt) && !manualRS && !R.visForced) { const tg0 = tagOf(); if (tg0 && dcom()?.round === tg0.phaseRound) {
      // The runner page reports document.hidden = true (headless), so watched() is false and the show is skipped BY DESIGN.
      // For this one onRoundStart (Army round 1) report the page visible so the show CALL can be seen; restored 6 s real later.
      // (run 4: document.hidden is already false; the gate is SimMode's setDwellSuppressed(pace !== "watch"), sim-mode.js:260.)
      R.visForced = { t: ts(), hiddenWas: document.hidden, dwellWas: PCK.isDwellSuppressed() }; PCK.setDwellSuppressed(false);
      (RW?.st ?? setTimeout).call(globalThis, () => { try { PCK.setDwellSuppressed(R.visForced.dwellWas); R.visForced.restoredAt = ts(); R.visForced.dwellNow = PCK.isDwellSuppressed(); } catch (e) { R.visForced.err = String(e); } }, 6000);
    } }
    if (/round_start → soul-tithe\.onRoundStart/.test(txt)) R.rs.push({ t: ts(), round: dcom()?.round ?? null, tag: tagOf(), manual: manualRS, watched: (() => { try { return { render: PCK.shouldRender(), others: PCK.hasOtherViewers() }; } catch (e) { return String(e); } })(), pre: board("onRoundStart entry"), showsBefore: R.show.length });
    else if (/Army of the Damned: \d+ raised/.test(txt)) { const rec = R.rs.at(-1); if (rec && !rec.post) { rec.post = board("onRoundStart log"); rec.line = txt.slice(0, 200); try { rec.watchedAtLine = { render: PCK.shouldRender(), others: PCK.hasOtherViewers() }; } catch {} const r0 = rec; (RW?.st ?? setTimeout).call(globalThis, () => { r0.showsAfter = R.show.length; r0.late = board("+3 s real"); }, 3000); } }
  } catch {}
  return conOrig[k].apply(this, a); }; }
async function replayTest() {
  const q = { t: ts(), before: board("replay entry"), showsBefore: R.show.length }; manualRS = true;
  try { await CER.dispatchConflictEventLifecycle(dir(), "round_start"); } catch (e) { q.err = String(e?.stack ?? e).slice(0, 300); } finally { manualRS = false; }
  await SC.sleep(600); q.after = board("replay exit"); q.showsAfter = R.show.length;
  return q;
}
const B = await SC.startBattle({ enemies: [NID], conflictEvent: "soul-tithe", guests: true, maxRounds: 10, expectedRounds: 10, seed: 11 });
const prevFU = globalThis.fromUuid;
globalThis.fromUuid = async function (uuid, ...rest) {
  const r = await prevFU.call(this, uuid, ...rest);
  try { if (r?.documentName === "Item" && r.name === ARMY && R.show.length < 200) R.show.push({ t: ts(), round: dcom()?.round ?? null, state: SC.state(), manual: manualRS, uuid: String(uuid).slice(-60) }); } catch {}
  return r;
};
await SC.until(() => B.finished || !!dcom(), 240000, { label: "dCombat" });
const dcx = dcom();

// ── nextTurn / revalidate wrappers on the live DirectorCombat (sync; any write they start is fire-and-forget) ──
const killed = {};
const killDragon = (why) => { const n = nidC(); const rec = { t: ts(), why, round: dcx.round, cyc: cyc(), tag: !!tagOf(), nidTr: n?.turnsRemaining, frags: frags().map(fragRow), core: coreSt() };
  R.kills.push(rec); actOf(n).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { rec.landedAt = ts(); }, (e) => { rec.err = String(e); }); };
const origNext = dcx.nextTurn, origReval = dcx.revalidateFollowUpPin;
dcx.nextTurn = function (...args) {
  const acted = this.current; const round = this.round; const n = nidC();
  const pre = { t: ts(), round, who: label(acted), frag: isFrag(acted), stamped: isFrag(acted) && acted?.followUp?.round === round,
    followersLeft: n ? this.combatants.filter((c) => c.followUp?.round === round && c.followUp.leaderId === n.id && c.turnsRemaining > 0 && hpOf(c) > 0).length : 0,
    partyLeft: this.combatants.filter((c) => c.side === "party" && c.turnsRemaining > 0 && !c.isDefeatedLive?.()).length, cyc: cyc(), tag: !!tagOf() };
  const res = origNext.apply(this, args);
  try {
    pre.res = { followUp: !!res?.followUp, eligible: (res?.eligibleIds ?? []).map(label), keys: Object.keys(res ?? {}) }; pre.curAfter = label(this.currentCombatantId); pre.sideAfter = this.currentSide;
    R.turns.push(pre);
    const tg = tagOf();
    if (res?.followUp && n) {
      const pinned = this.current;
      const cands = this.combatants.filter((c) => c.followUp?.round === round && c.followUp.leaderId === n.id && c.turnsRemaining > 0).map((c) => ({ id: c.id, who: label(c), hp: hpOf(c), roster: this.combatants.indexOf(c) }));
      const pin = { t: ts(), round, after: pre.who, pinned: label(pinned), pinnedId: pinned?.id, pinnedHp: hpOf(pinned), cands, pinMark: J(pinned?.followUp?.pin ?? null) }; R.pins.push(pin);
      if (tg && round === tg.phaseRound && !R.persist) { R.persist = { pending: true }; setTimeout(async () => { R.persist = await persistTest(pinned.id); }, 0); }
      if (tg && round === tg.phaseRound + 1 && !R.riderKill && cands.length >= 2) {
        R.riderKill = { t: ts(), round, pinned: pin.pinned, pinnedId: pinned.id, cands };
        actOf(pinned).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { R.riderKill.landedAt = ts(); R.riderKill.revalCountAtLand = R.reval.length; }, (e) => { R.riderKill.err = String(e); });
      }
    }
    if (acted && acted.side === "party" && !isFrag(acted) && n) {
      const cy = cyc(), core = coreSt();
      if ((cy === 0 || cy === 1) && core?.phase === "active" && n.turnsRemaining < n.turnsPerRound && !killed[cy]) { killed[cy] = true; killDragon(`phase ${cy + 1}: after his first turn`); }
      if (tg && round === tg.phaseRound + 1 && n.turnsRemaining < n.turnsPerRound && !killed[2] && R.riderKill && this.combatants.some((c) => isFrag(c) && c.turnsRemaining > 0 && hpOf(c) > 0)) { killed[2] = true; killDragon("phase 3 round 2: mid-round, a fragment turn unplayed"); }
    }
    const core = coreSt();
    if (core?.phase === "exposed" && core.hp < core.max) { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; R.coreTopUps.push({ t: ts(), round, from: core.hp }); a?.update({ "system.props.current_hp": core.max }).catch((e) => err("core top-up", e)); }
    const anyLeft = this.combatants.some((c) => c.turnsRemaining > 0 && !c.isDefeatedLive?.() && hpOf(c) > 0);
    if (core?.phase === "exposed" && core.cycle === 1 && !anyLeft && !R.setPcs) {
      R.setPcs = { t: ts(), round, before: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])) };
      (async () => { try {
        const set = async (nm, v) => { await SC.actor(nm).update({ "system.props.current_hp": v }, { fuHpFloorBypass: true }); };
        const mx = (nm) => Number(SC.actor(nm).system.props.max_hp);
        await set("Hina", mx("Hina")); await set("Keren", mx("Keren") - 20); await set("Zarg", mx("Zarg")); await set("Blanche", 0);
        R.setPcs.after = Object.fromEntries(PCS.map((p) => [p, pcRow(p)])); R.setPcs.doneAt = ts();
      } catch (e) { R.setPcs.err = String(e); } })();
    }
  } catch (e) { err("nextTurn wrap", e); }
  return res;
};
dcx.revalidateFollowUpPin = function (...args) {
  const before = this.currentCombatantId; const r = origReval.apply(this, args);
  try { if (r?.status && r.status !== "none") R.reval.push({ t: ts(), round: this.round, before: label(before), after: label(this.currentCombatantId), status: r.status, reasons: J(r.reasons ?? null), wrapped: !!r.wrappedRound, side: this.currentSide }); } catch {}
  return r;
};

// ── poll: boards at the first TURN_START of each round, ROUND_START entry, Crystal top-up + PC setup at ROUND_END ──
let lastSt = null, lastRoundBoard = 0, reread = {};
const pollId = realInterval(() => {
  try {
    const st = SC.state(), c = dcom(); if (!c) return; const round = c.round;
    if (st !== lastSt) {
      if (st === "ROUND_START" && !R.preRS[round + 1]) R.preRS[round + 1] = board("ROUND_START entry");
      if (st === "ROUND_END") {
        const core = coreSt();
        if (core && (core.phase === "exposed") && core.hp < core.max) { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; R.coreTopUps.push({ t: ts(), round, from: core.hp }); a?.update({ "system.props.current_hp": core.max }).catch((e) => err("core top-up", e)); }
        if (core?.phase === "exposed" && core.cycle === 1 && !R.setPcs) {
          R.setPcs = { t: ts(), round, before: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])) };
          (async () => { try {
            const set = async (n, v) => { const a = SC.actor(n); await a.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true }); };
            const mx = (n) => Number(SC.actor(n).system.props.max_hp);
            await set("Hina", mx("Hina")); await set("Keren", mx("Keren") - 20); await set("Zarg", mx("Zarg")); await set("Blanche", 0);
            R.setPcs.after = Object.fromEntries(PCS.map((p) => [p, pcRow(p)])); R.setPcs.doneAt = ts();
          } catch (e) { R.setPcs.err = String(e); } })();
        }
      }
      lastSt = st;
    }
    if (round > lastRoundBoard && (st === "TURN_START" || st === "DECLARE")) {
      lastRoundBoard = round; R.boards[round] = board("first TURN_START");
      const r0 = round; setTimeout(() => {}, 0);
      (RW?.st ?? setTimeout).call(globalThis, () => { reread[r0] = board("+1 s real"); }, 1000);
    }
  } catch (e) { err("poll", e); }
}, 15);

// ── run until the Crystal Round after the phase-3 fall (or a wall-clock cap) ──
const doneCond = () => B.finished || dcom()?.ended || (killed[2] && coreSt()?.phase === "exposed" && R.boards[(R.kills.at(-1)?.round ?? 99) + 1]) || (dcom()?.round ?? 0) > 9;
try { await SC.until(doneCond, 15 * 60000, { label: "phase-3 fall + Crystal Round", quiet: true }); } catch (e) { SC.note("runCap", String(e?.message ?? e)); }
await SC.realSleep?.(1500);
R.final = board("final");
clearInterval(pollId);
try { delete dcx.nextTurn; delete dcx.revalidateFollowUpPin; } catch {}
globalThis.fromUuid = prevFU;
for (const k of Object.keys(conOrig)) console[k] = conOrig[k];
try { if (R.visForced && !R.visForced.restoredAt) PCK.setDwellSuppressed(R.visForced.dwellWas); } catch {}
R.armyLog = logs.lines("army").map((l) => ({ t: l.t, s: l.s }));
R.picks = (picks.actions?.() ?? []).map((p) => ({ t: p.t, round: p.round, cur: p.cur, chosen: p.chosen, pool: p.pool }));
R.acts = (acts.acts ?? []).map((a) => ({ t: a.t, round: a.round, who: a.who, performer: a.performer, skill: a.skill, targets: a.targets }));
R.reread = reread;

// ══ asserts ══
const T = R.turns;
const tagRounds = Object.values(R.boards).filter((b) => b.tag).map((b) => b.round);
const pr = R.boards[tagRounds[0]]?.tag?.phaseRound ?? null;   // Army round 1
const b1 = R.boards[pr], b2 = R.boards[pr + 1];
const armyLines = (R.armyLog ?? []).map((l) => l.s);
SC.note("R", J(R));

await SC.section("0 preconditions", async () => {
  const ctl = Object.values(R.boards).filter((b) => b.core?.phase === "active" && (b.cyc === 0 || b.cyc === 1));
  SC.expect("0 control: dragon phases 1-2 seen (cycle 0 and cycle 1 boards)", [...new Set(ctl.map((b) => b.cyc))].sort(), "eq", [0, 1], { evidence: ctl.map((b) => ({ round: b.round, cyc: b.cyc, tag: b.tag })) });
  SC.expect("0 control: tag null in every dragon phase 1-2 board", ctl.every((b) => b.tag === null), "eq", true);
  SC.expect("0 control: no follow-up stamp / pin in phases 1-2", T.filter((x) => x.cyc <= 1).some((x) => x.res?.followUp) || R.pins.some((p) => ctl.some((b) => b.round === p.round)), "eq", false);
  const iRet2 = armyLines.findIndex((l) => /returns \(cycle 2\)/.test(l)), iArmy = armyLines.findIndex((l) => /Army of the Damned: \d+ raised/.test(l));
  SC.expect("0 control: the first 'Army of the Damned: N raised' log comes after the return with cycle 2 (none in phases 1-2)", iRet2 >= 0 && iArmy > iRet2, "eq", true, { evidence: { iRet2, iArmy, lines: armyLines.filter((l) => /Army of the Damned:|returns \(cycle/.test(l)) } });
  SC.pre("0 phase 3 reached: bossCycle 2 and tag non-null at the Army round's first TURN_START", b1?.cyc === 2 && !!b1?.tag, { b1: b1 && { round: b1.round, cyc: b1.cyc, tag: b1.tag, core: b1.core } });
});

const rsOf = (r) => (R.rs ?? []).find((x) => x.round === r && !x.manual) ?? null;
const ownersAt = (b) => { const live = new Set((b?.frags ?? []).filter((f) => f.hp > 0).map((f) => f.who.replace(/^F:/, ""))); return { live, eligible: PCS.filter((n) => (b?.pcs?.[n]?.hp ?? 0) > 0 && !live.has(n)) }; };
const newFrags = (rec) => { const old = new Set((rec?.pre?.frags ?? []).map((f) => f.id)); return (rec?.post?.frags ?? []).filter((f) => !old.has(f.id)); };
await SC.section("2 raise, Army round 1", async () => {
  const rec = rsOf(pr); const pre = rec?.pre?.pcs, post = rec?.post?.pcs, later = R.reread[pr]?.pcs;
  SC.pre("2 onRoundStart seen in Army round 1 (tag on at entry, exit line logged)", !!rec?.tag && !!rec?.post, { wrapped: R.rsWrapped, rec: rec && { round: rec.round, tag: rec.tag, watched: rec.watched } });
  SC.info("2 PCs set at the last turn end of the 2nd Crystal Round (Hina full, Keren -20, Zarg full, Blanche 0)", R.setPcs);
  const { eligible } = ownersAt(rec?.pre);
  const nf = newFrags(rec);
  SC.expect("2 one new 1/1 ordinary fragment per eligible owner (HP > 0, no standing fragment at entry)", nf.map((f) => [f.who, f.hp, f.max, f.perm]).sort(), "eq", eligible.map((n) => [`F:${n}`, 1, 1, false]).sort(), { evidence: { eligible, pre: rec?.pre?.frags, post: rec?.post?.frags } });
  for (const n of eligible) SC.expect(`2 ${n}: Max -1 across the raise`, post?.[n]?.max, "eq", pre?.[n]?.max - 1, { evidence: { pre: pre?.[n], post: post?.[n] } });
  const full = eligible.filter((n) => pre?.[n]?.hp === pre?.[n]?.max), hurt = eligible.filter((n) => pre?.[n]?.hp < pre?.[n]?.max - 1);
  SC.expect("2 a full-HP owner is in the raise (precondition for the clamp)", full.length, "gt", 0, { evidence: { full, hurt } });
  for (const n of full) { SC.expect(`2 ${n} (full HP): current HP clamped to the new Max`, post?.[n]?.hp, "eq", pre?.[n]?.max - 1); SC.expect(`2 ${n}: still clamped 1 s later`, later?.[n]?.hp, "eq", pre?.[n]?.max - 1, { evidence: later?.[n] }); }
  for (const n of hurt) SC.expect(`2 ${n} (wounded): current HP not clamped`, post?.[n]?.hp, "eq", pre?.[n]?.hp, { evidence: { pre: pre?.[n], post: post?.[n] } });
  const ko = PCS.filter((n) => (pre?.[n]?.hp ?? 1) <= 0);
  for (const n of ko) SC.expect(`2 ${n} (KO'd at entry): no fragment raised`, nf.filter((f) => f.who === `F:${n}`).length, "eq", 0);
  SC.expect("2 guest Kalina owns no fragment", rec?.post?.kalinaFrag, "eq", false);
  SC.info("2 Blanche at entry / exit", { pre: pre?.Blanche, post: post?.Blanche, frags: (rec?.post?.frags ?? []).filter((f) => f.who === "F:Blanche") });
});

await SC.section("3 follow-up turns + order, Army round 1", async () => {
  const fs = (b1?.frags ?? []).filter((f) => f.hp > 0);
  SC.expect("3 every standing fragment tr 1 + followUp {round, leader = dragon}", fs.every((f) => f.tr === 1 && f.fu?.round === pr && f.fu?.leaderId === b1?.nid?.id) && fs.length >= 3, "eq", true, { evidence: fs });
  const rt = T.filter((x) => x.round === pr);
  const seq = rt.map((x) => x.who);
  SC.info("3 turn sequence Army round 1 (acted order)", seq);
  const dTurns = rt.filter((x) => x.who === "N");
  SC.expect("3 after every dragon turn with a follower left, a fragment rides", dTurns.every((x) => x.res.followUp === (x.followersLeft > 0)), "eq", true, { evidence: dTurns.map((x) => ({ fl: x.followersLeft, fu: x.res.followUp, next: x.curAfter })) });
  const dd = seq.map((w, i) => (w === "N" && seq[i + 1] === "N" ? { i, partyLeft: rt[i].partyLeft } : null)).filter(Boolean);
  SC.expect("3 no dragon back-to-back turn while the party holds a turn", dd.filter((x) => x.partyLeft > 0), "eq", []);
  const riders = rt.filter((x) => x.stamped);
  SC.expect("3 after a rider the party acts (when it holds a turn)", riders.every((x) => !x.partyLeft || /^P:/.test(x.curAfter ?? "") || x.curAfter === null), "eq", true, { evidence: riders.map((x) => ({ who: x.who, partyLeft: x.partyLeft, next: x.curAfter, side: x.sideAfter })) });
  const pins = R.pins.filter((p) => [pr, pr + 1].includes(p.round));
  SC.expect("3 every pinned rider has the lowest current HP among the leader's followers", pins.every((p) => p.pinnedHp === Math.min(...p.cands.map((c) => c.hp))), "eq", true, { evidence: pins.map((p) => ({ r: p.round, pinned: p.pinned, hp: p.pinnedHp, cands: p.cands.map((c) => `${c.who}:${c.hp}`) })) });
  const armyPicks = R.picks.filter((p) => p.chosen === ARMY);
  SC.expect("3 the dragon never picks Army of the Damned (whole run)", armyPicks.length, "eq", 0, { evidence: armyPicks });
});

await SC.section("4 dragon falls mid-round in phase 3", async () => {
  const k = R.kills.find((x) => x.tag);
  SC.pre("4 phase-3 kill happened with a fragment turn unplayed", !!k && k.frags.some((f) => f.tr > 0 && f.hp > 0), k);
  const after = R.boards[k?.round + 1];
  const restOfRound = T.filter((x) => x.round === k?.round && x.t > k?.t);
  SC.expect("4 no fragment turn after the fall in that round", restOfRound.filter((x) => x.frag && x.t > (k?.landedAt ?? k?.t)).map((x) => x.who), "eq", [], { evidence: restOfRound.map((x) => [x.t, x.who]) });
  SC.expect("4 next round is a Crystal Round (core exposed, tag null)", [after?.core?.phase, after?.tag], "eq", ["exposed", null], { evidence: after && { round: after.round, core: after.core } });
  SC.expect("4 no ordinary fragment left; permanent ones at 0 turns, no stamp", (after?.frags ?? []).filter((f) => f.hp > 0 && (!f.perm || f.tr > 0 || f.fu?.round === after.round)), "eq", [], { evidence: after?.frags });
});

await SC.section("5 Army round 2", async () => {
  const rec = rsOf(pr + 1);
  SC.pre("5 Army round 2 reached (cycle 2, tag on at onRoundStart entry)", !!rec?.tag && b2?.cyc === 2, rec && { round: rec.round, tag: rec.tag });
  const { live, eligible } = ownersAt(rec?.pre); const nf = newFrags(rec);
  SC.expect("5 raise only for owners with no standing fragment at entry (new fragments' owners == eligible)", nf.map((f) => f.who.replace(/^F:/, "")).sort(), "eq", [...eligible].sort(), { evidence: { live: [...live], eligible, pre: rec?.pre?.frags, post: rec?.post?.frags, prePcs: rec?.pre?.pcs } });
  const fs = (rec?.post?.frags ?? []).filter((f) => f.hp > 0);
  SC.expect("5 every standing fragment holds 1 turn + this round's stamp", fs.length > 0 && fs.every((f) => f.tr === 1 && f.fu?.round === pr + 1), "eq", true, { evidence: fs });
  const shows = R.show.filter((s) => !s.manual);
  const clusters = []; for (const s of shows) { const last = clusters.at(-1); if (last && s.t - last.t1 < 3) { last.t1 = s.t; last.n++; } else clusters.push({ t0: s.t, t1: s.t, n: 1, round: s.round, state: s.state }); }
  SC.expect("5 Army show asked for exactly once, in Army round 1 (fromUuid of the show item)", clusters.map((c) => c.round), "eq", [pr], { evidence: { clusters, manual: R.show.filter((s) => s.manual).length, watched: (R.rs ?? []).map((x) => [x.round, x.watched, x.watchedAtLine ?? null, x.showsBefore, x.showsAfter]), visForced: R.visForced ?? null } });
  SC.expect("5 no show call in Army round 2's onRoundStart", rec?.showsAfter - rec?.showsBefore, "eq", 0);
});

await SC.section("6 Wailing Breath gate", async () => {
  SC.expect("6 WB formula at cycle 0, MP 350 -> 0", R.probes.wb0?.wb, "eq", 0, { evidence: R.probes.wb0 });
  SC.expect("6 WB formula at cycle 1, MP 350 -> 1", R.probes.wb1?.wb, "eq", 1, { evidence: R.probes.wb1 });
});

await SC.section("7/8 Soul Devour + Soul Confluence AI rows (probe boards)", async () => {
  const P = R.probes.sdcf;
  SC.pre("7 probe ran in phase 3", !!P && !P.err, P);
  SC.expect("7 all fragments < Max 50, MP 50: Soul Devour not chosen", P?.sd_allSmall?.chosen !== "Soul Devour", "eq", true, { evidence: P?.sd_allSmall });
  SC.expect("7 one fragment at 60/60, MP 50: Soul Devour chosen", P?.sd_one60?.chosen, "eq", "Soul Devour", { evidence: P?.sd_one60 });
  SC.pre("8 Confluence boards had 3 fragments", (P?.cfBoard ?? []).length === 3, P?.cfBoard);
  SC.expect("8 [250,1,1] act 1: Soul Confluence not chosen", P?.cf_big_1_1?.chosen !== "Soul Confluence", "eq", true, { evidence: P?.cf_big_1_1 });
  SC.expect("8 [250,60,1] act 1: Soul Confluence chosen", P?.cf_big_60_1?.chosen, "eq", "Soul Confluence", { evidence: P?.cf_big_60_1 });
  SC.expect("8 [310,60,1] act 1: Soul Confluence not chosen", P?.cf_310_60_1?.chosen !== "Soul Confluence", "eq", true, { evidence: P?.cf_310_60_1 });
  SC.expect("7/8 probe board restored", J(P?.after), "eq", J((P?.before ?? []).map((b) => ({ who: b.who, hp: b.hp, max: b.max }))));
});

await SC.section("9 pinned rider killed between TURN_END and TURN_START", async () => {
  const K = R.riderKill;
  SC.pre("9 rider kill armed (phase-3 round 2, >= 2 followers)", !!K && !K.err, K);
  const rv = R.reval.find((x) => x.t >= K?.t && x.round === K?.round);
  const others = (K?.cands ?? []).filter((c) => c.id !== K?.pinnedId);
  const nextLow = others.reduce((b, c) => (!b || c.hp < b.hp ? c : b), null);
  SC.expect("9 TURN_START re-validated the pin: repinned to the next-lowest follower", rv && [rv.status, rv.after], "eq", ["repinned", nextLow?.who], { evidence: { rv, K, landedBeforeReval: K?.revalCountAtLand } });
  const i = T.findIndex((x) => x.t > K?.t && x.round === K?.round);
  SC.expect("9 the turn after the dragon's is not the dragon (no D-D)", T[i]?.who !== "N", "eq", true, { evidence: T.slice(Math.max(0, i - 2), i + 3).map((x) => x.who) });
});

await SC.section("10 save -> reconstruct mid-round + onRoundStart replay", async () => {
  const P = R.persist;
  SC.pre("10 persist ran at the first Army-round pin", !!P && !P.pending && !P.err && P.found, P);
  SC.expect("10 reconstruct keeps every fragment's tr + followUp (incl. pin)", J(P?.rest), "eq", J(P?.live?.map((l) => ({ id: l.id, tr: l.tr, fu: l.fu }))));
  SC.expect("10 reconstruct keeps the pinned rider as current", P?.restCur, "eq", P?.liveCur);
  const Q = R.rerun;
  SC.pre("10 round_start re-dispatched in Army round 1 (parked in the dragon's first DECLARE)", !!Q && !Q.err && !!Q.before?.tag, Q && { err: Q.err, tag: Q.before?.tag });
  const { live: lv, eligible: el } = ownersAt(Q?.before); const nfq = newFrags({ pre: Q?.before, post: Q?.after });
  SC.expect("10 replay raises only owners whose fragment is gone (none twice)", nfq.map((f) => f.who.replace(/^F:/, "")).sort(), "eq", [...el].sort(), { evidence: { live: [...lv], eligible: el, before: Q?.before?.frags, after: Q?.after?.frags } });
  const keep = (b) => J((b?.frags ?? []).filter((f) => (Q?.before?.frags ?? []).some((x) => x.id === f.id)).map((f) => [f.id, f.hp, f.max, f.tr, f.fu?.round]));
  SC.expect("10 replay grants no second turn to an already-stamped fragment", keep(Q?.after), "eq", keep(Q?.before));
  SC.expect("10 replay tears nothing from owners who still hold a fragment", J([...lv].map((n) => Q?.after?.pcs?.[n]?.max)), "eq", J([...lv].map((n) => Q?.before?.pcs?.[n]?.max)));
  SC.info("10 the replay's show calls (spec: the show replays when the round still equals phaseRound)", Q && Q.showsAfter - Q.showsBefore);
});
SC.info("11 Nox Servant owner at an Army round start (Blanche KO'd in the Crystal Round; the return binds the fallen)", (R.rs ?? []).filter((x) => x.tag).map((x) => ({ round: x.round, blanche: x.pre?.pcs?.Blanche, blancheFrags: (x.post?.frags ?? []).filter((f) => f.who === "F:Blanche") })));
SC.info("Z turn sequence per round (acted order; * = stamped rider)", Object.fromEntries([...new Set(T.map((x) => x.round))].map((r) => [r, T.filter((x) => x.round === r).map((x) => x.who + (x.stamped ? "*" : "")).join(" ")])));
SC.info("Z pins / revalidations / kills", { pins: R.pins.map((p) => [p.round, p.after, p.pinned, p.pinnedHp, p.cands.map((c) => c.who + ":" + c.hp).join(",")]), reval: R.reval, kills: R.kills.map((k) => [k.round, k.why, k.cyc, k.nidTr, k.frags.map((f) => f.who + ":" + f.hp + "/" + f.tr).join(",")]), coreTopUps: R.coreTopUps.length, setPcs: R.setPcs });
SC.info("Z onRoundStart records", (R.rs ?? []).map((x) => ({ round: x.round, tag: !!x.tag, watched: x.watched, shows: [x.showsBefore, x.showsAfter], pre: x.pre?.frags?.map((f) => f.who + ":" + f.hp + "/" + f.max), post: x.post?.frags?.map((f) => f.who + ":" + f.hp + "/" + f.max + " tr" + f.tr), pcsPre: x.pre?.pcs, pcsPost: x.post?.pcs })));
SC.info("Z Army log lines", armyLines.filter((l) => /Army of the Damned:|returns \(cycle|binds|Army show|goes on without/.test(l)));
SC.note("errs", R.errs);
return await SC.end();
