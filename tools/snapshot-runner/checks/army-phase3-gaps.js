// Army of the Damned PHASE-3, headless step F-c: the coverage gaps the post-test review filed against F / F-b.
// Same rig as checks/army-phase3.js + army-phase3-casts.js (author payloads in-page via army-phase3-emit.mjs, two real
// falls -> dragon phase 3). Run from tools/fvtt-playwright:
//   node ../snapshot-runner/bin/run.mjs --snapshot <snap-p3f> --port 30191 --canvas off --time-warp 20 \
//     --eval ../snapshot-runner/checks/army-phase3-gaps.js --author ../snapshot-runner/checks/army-phase3-emit.mjs --dump <out.json>
// Plan (pr = Army round 1 of cycle 2):
//   end of the 2nd Crystal Round: Blanche written to 0 -> the return binds her (Nox Servant + permanent fragment).
//   pr: dwell suppression OFF around onRoundStart (show); at his first DECLARE a manual round_start re-dispatch (dwell OFF),
//       a strikeFragment probe on an all-1/1 board, the Soul Confluence gate boards (SC.aiPool), board restored. PCs Guard.
//   end of pr: owner HP written below Max so the REAL round-end lock grows the 1/1 fragments (Confluence board).
//   pr+1: dwell OFF around onRoundStart (show must NOT play); PCs Guard; his turn 1 = real AI pick (Confluence expected,
//       remnants); his turn 2: MP written to 50 -> real AI pick (Soul Devour expected, on the permanent / biggest).
//       Then his HP is written to 0 at a party turn end while a fragment turn is unplayed -> fall with remnants standing.
//   pr+2: Crystal Round; at its end all PCs written to full (Blanche included).
//   pr+3: return (cycle 3): Blanche (Servant, no fragment, Max > 1) must be raised through the Servant branch.
//   pr+4: board read: the round end of pr+3 did not tear again.
// Item 7 extra: MP written to 350 at his first DECLARE in dragon phase 1 and phase 2 (WB must not / may be picked).
const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", TAG = "armyOfTheDamned", ARMY = "Army of the Damned";
const PCS = ["Hina", "Keren", "Blanche", "Zarg"];
const RW = globalThis.__timeWarp?.real ?? null;
const realNow = () => (RW?.pn ? RW.pn() : performance.now());
const realInterval = (fn, ms) => (RW?.si ? RW.si.call(globalThis, fn, ms) : setInterval(fn, ms));
const realLater = (fn, ms) => (RW?.st ?? setTimeout).call(globalThis, fn, ms);
const T0 = realNow(); const ts = () => +((realNow() - T0) / 1000).toFixed(2);
const J = (v) => { try { return JSON.parse(JSON.stringify(v ?? null)); } catch { return String(v); } };
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const BR = await SC.mod("battle-director/boss-rules/boss-rules.js");
const BC = await SC.mod("battle-director/boss-rules/boss-cycle.js");
const CER = await SC.mod("conflict-event/conflict-event-runtime.js");
const PCK = await SC.mod("battle-director/presentation-clock.js");
const DA = await SC.mod("battle-director/director-animation.js");
const SM = (await SC.mod("battle-director/sim/sim-mode.js")).SimMode;
const R = { turns: [], pins: [], reval: [], boards: {}, declares: [], trans: [], kills: [], ends: {}, errs: [], dturns: [], rs: [], show: [], dwell: [], probes: {}, wb: {} };
const err = (k, e) => { if (R.errs.length < 60) R.errs.push(`${k}: ${String(e?.stack ?? e).slice(0, 300)}`); };

// ── 1. authored data landed ──
let authorOk = false;
await SC.section("1 authored data landed", async () => {
  await SC.author("army-phase3-emit");
  authorOk = !!SC._authored["army-phase3-emit"]?.ok;
  const it = (id) => game.actors.get("UfL16aNJqFM6Zw55").items.get(id)?._source?.system?.props ?? {};
  SC.expect("1 Soul Confluence AI row reads the new gate (others >= 50, top < 300)", game.actors.get("UfL16aNJqFM6Zw55")._source.system.props.action_pattern_table?.["8"]?.action_pattern_string, "eq",
    "ACTIVATION_NO == 1 && CONFLICT_OBJECT_COUNT_SOUL_FRAGMENT >= 2 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT >= 200 && CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT < 300 && CONFLICT_OBJECT_HP_SOUL_FRAGMENT - CONFLICT_OBJECT_TOP_HP_SOUL_FRAGMENT >= 50");
  SC.expect("1 Army item is a Passive", it("yP9hB7ylwkXr0nwM").skill_type, "eq", "Passive");
});
if (!authorOk) return await SC.end();

// ── accessors ──
const dir = () => SC.director({ required: false });
const dcom = () => dir()?.dCombat ?? null;
const actOf = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const isFrag = (c) => actOf(c)?.flags?.[NS]?.conflictObject === "soul-fragment";
const ownerUuid = (c) => c?.tokenDoc?.flags?.[NS]?.soulFragmentOwner ?? null;
const ownerOf = (c) => { const u = ownerUuid(c); if (!u) return null; try { return strip(fromUuidSync(u)?.name) || `?${u}`; } catch { return `?${u}`; } };
const nidC = () => (dcom()?.combatants ?? []).find((c) => strip(c.actorDoc?.name) === NID) ?? null;
const label = (idOrC) => { const c = typeof idOrC === "string" ? dcom()?.findById?.(idOrC) : idOrC; if (!c) return idOrC ? `?${String(idOrC).slice(0, 6)}` : null;
  if (isFrag(c)) return `F:${ownerOf(c)}`; if (c === nidC()) return "N"; return `${c.side === "party" ? "P" : "E"}:${strip(c.actorDoc?.name)}`; };
const hpOf = (c) => Number(actOf(c)?.system?.props?.current_hp);
const maxOf = (c) => Number(actOf(c)?.system?.props?.max_hp);
const markOf = (c) => actOf(c)?.effects?.find?.((e) => e?.flags?.[NS]?.soulFragmentMark === true) ?? null;
const permOf = (c) => !!markOf(c)?.flags?.[NS]?.soulPermanent;
const frags = () => (dcom()?.combatants ?? []).filter(isFrag);
const tokOnScene = (id) => (game.scenes?.contents ?? []).some((s) => !!s.tokens?.get?.(id));
const cyc = () => { try { return BR.bossCycle(dir()); } catch (e) { return `threw ${e}`; } };
const tagOf = () => { try { const x = BR.bossPhaseTag(dir(), TAG); return x ? { cycle: x.cycle, phaseRound: x.phaseRound, showItem: x.showItem ?? null } : null; } catch (e) { return { threw: String(e) }; } };
const coreSt = () => { try { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; const s = a ? BC.readState(a) : null; return a ? { hp: Number(a.system.props.current_hp), max: Number(a.system.props.max_hp), phase: s?.phase ?? null, cycle: s?.cycle ?? null } : null; } catch (e) { return { err: String(e) }; } };
const tornOf = (a) => a?.effects?.find?.((e) => e?.flags?.[NS]?.soulTorn === true) ?? null;
const fragRow = (c) => { const m = markOf(c)?.flags?.[NS] ?? {}; return { id: c.id, tok: c.tokenDoc?.id, who: label(c), owner: ownerOf(c), hp: hpOf(c), max: maxOf(c), perm: permOf(c), tr: c.turnsRemaining, fu: J(c.followUp ?? null),
  spawn: m.soulSpawnRound ?? null, onScene: tokOnScene(c.tokenDoc?.id) }; };
const pcActor = (n) => { try { return SC.actor(n); } catch { return null; } };
const pcRow = (n) => { const a = pcActor(n); if (!a) return null; const t = tornOf(a)?.flags?.[NS] ?? null; const p = a.system.props;
  return { hp: Number(p.current_hp), max: Number(p.max_hp), torn: !!t, stolen: t?.soulStolen ?? 0, eaten: t?.soulEaten ?? 0, servant: !!a.effects?.find?.((e) => e?.flags?.[NS]?.noxServant) }; };
const nidRow = () => { const n = nidC(); if (!n) return null; const a = actOf(n); return { id: n.id, hp: hpOf(n), mp: Number(a.system.props.current_mp), tr: n.turnsRemaining, tpr: n.turnsPerRound }; };
const watchedNow = () => { try { return { render: PCK.shouldRender(), others: PCK.hasOtherViewers(), dwell: PCK.isDwellSuppressed() }; } catch (e) { return { err: String(e) }; } };
const board = (why) => { const c = dcom(); return { why, t: ts(), round: c?.round ?? null, state: SC.state(), cyc: cyc(), tag: tagOf(), core: coreSt(), nid: nidRow(), cur: label(c?.currentCombatantId ?? null),
  frags: frags().map(fragRow), pcs: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])) }; };
const rowOfTok = (b, tok) => (b?.frags ?? []).find((f) => f.tok === tok) ?? null;
const P = (k) => (R.pr ? R.pr + k : null);

// ── recorders ──
const logs = SC.captureLogs(["errors", { st: /\(soul-tithe\)|follow-up|revoked|returns \(cycle|falls \(|no eligible|to ROUND_END|Servant|binds|stays-down|Army show|goes on without/i, fsm: /^\[BD\] (ROUND_END|ROUND_START|TURN_START)/ }], { limit: 20000 });
const picks = await SC.recordPicks({});
const acts = SC.recordActs({ attribute: (cur) => ({ who: label(cur) }) });

let curScripts = []; const origSet = SM.setScripts;
SM.setScripts = function (d) { curScripts = Array.isArray(d) ? d.filter(Boolean) : []; return origSet.call(this, d); };
const addScripts = (extra) => { curScripts = [...curScripts, ...extra]; origSet.call(SM, curScripts); };
const directive = (name, o) => ({ match: { name, uuid: null }, skill: o.skill ?? "scripted", targets: o.targets ?? "enemy", force: null, once: false, create: false, guard: !!o.guard, cover: false, attack: false, attackMode: null, free: false, _tag: o.tag });
const guardAll = (tag) => { if (curScripts.some((d) => d._tag === tag)) return; addScripts(PCS.map((nm) => directive(nm, { guard: true, skill: "guard", tag }))); };
const unguard = (tag) => { for (const d of curScripts) if (d._tag === tag) d._spent = true; };

// ── dwell suppression OFF around a given onRoundStart (so watched() is true there); restored 8 s real later ──
function dwellOff(why) {
  const rec = { why, t: ts(), round: dcom()?.round ?? null, was: PCK.isDwellSuppressed() }; R.dwell.push(rec);
  PCK.setDwellSuppressed(false); rec.now = watchedNow();
  realLater(() => { try { PCK.setDwellSuppressed(true); rec.restoredAt = ts(); } catch (e) { rec.err = String(e); } }, 8000);
}
// ── onRoundStart, observed through its own log lines (registry entry frozen) ──
let manualRS = false;
const conOrig = {};
for (const k of ["log", "info", "debug"]) { conOrig[k] = console[k]; console[k] = function (...a) {
  try { const txt = a.map((x) => (typeof x === "string" ? x : "")).join(" ");
    if (/round_start → soul-tithe\.onRoundStart/.test(txt)) {
      const tg = tagOf(), round = dcom()?.round ?? null;
      if (tg && !manualRS && (round === tg.phaseRound || round === tg.phaseRound + 1) && tg.cycle === 2) dwellOff(`onRoundStart r${round}`);
      if (tg && !manualRS && round === tg.phaseRound && tg.cycle === 2) { if (!R.pr) R.pr = round; guardAll("guardA"); }
      if (tg && !manualRS && tg.cycle >= 3) guardAll("guardC");
      R.rs.push({ t: ts(), round, manual: manualRS, tag: tg, watchedEntry: watchedNow(), pre: board("onRoundStart entry"), showsBefore: R.show.length });
    } else if (/Army of the Damned: \d+ raised/.test(txt)) {
      const rec = R.rs.at(-1);
      if (rec && !rec.post) { rec.post = board("raised line"); rec.line = txt.slice(0, 200); const tg = tagOf();
        // the show test right after this line: round === holder.phaseRound && holder.showItem && watched()
        rec.terms = { round: dcom()?.round ?? null, phaseRound: tg?.phaseRound ?? null, roundEqPhaseRound: (dcom()?.round ?? null) === tg?.phaseRound, showItem: tg?.showItem ?? null, watched: watchedNow() };
        const r0 = rec; realLater(() => { r0.showsAfter = R.show.length; r0.late = board("+4 s real"); }, 4000); }
    }
  } catch {}
  return conOrig[k].apply(this, a); }; }

// ── probes (FSM parked in the dragon's DECLARE barrier; board restored before he acts) ──
const setF = async (c, hp, max) => { await actOf(c).update({ "system.props.max_hp": max, "system.props.current_hp": hp }, { fuHpFloorBypass: true }); };
const cand = (p, n) => { const x = (p?.candidates ?? []).find((c) => c.name === n); return x ? { feasible: x.feasible, reasons: x.reasons, unavailable: x.unavailable, cd: x.cooldownBlocked } : null; };
const poolSum = (p, n) => ({ chosen: p?.chosen ?? null, inPool: (p?.pool ?? []).some((x) => x.name === n), pool: (p?.pool ?? []).map((x) => x.name), cand: cand(p, n) });
async function replayTest() {
  const q = { t: ts(), before: board("replay entry"), showsBefore: R.show.length };
  dwellOff("manual re-dispatch"); q.watched = watchedNow(); manualRS = true;
  try { await CER.dispatchConflictEventLifecycle(dir(), "round_start"); } catch (e) { q.err = String(e?.stack ?? e).slice(0, 300); } finally { manualRS = false; }
  await SC.sleep(600); q.after = board("replay exit");
  await SC.realSleep?.(3500); q.showsAfter = R.show.length;
  return q;
}
async function boardProbes() {
  const out = { t: ts(), round: dcom()?.round, cyc: cyc(), tag: tagOf() };
  const fs = frags().filter((c) => hpOf(c) > 0);
  const keep = fs.map((c) => ({ c, hp: hpOf(c), max: maxOf(c) }));
  out.before = keep.map((k) => ({ who: label(k.c), hp: k.hp, max: k.max, perm: permOf(k.c) })); out.n = fs.length;
  try {
    // 3b: Soul Strike on an all-1/1 board. AI gate first (TOP_HP > 150), then the engine action strikeFragment with a hit row.
    for (const c of fs) await setF(c, 1, 1);
    out.ss_all1_ai = poolSum(await SC.aiPool(NID, { activationIndex: 2 }), "Soul Strike");
    const lines0 = logs.lines("st").length;
    let ret; try { ret = await CER.runConflictEventAction(dir(), "strikeFragment", { options: {}, effectCtx: { actionResult: { perTargetResults: [{ hit: true }] }, payload: {} } }); } catch (e) { ret = `threw ${e}`; }
    await SC.sleep(300);
    out.ss_all1_engine = { ret, after: frags().filter((c) => hpOf(c) > 0).map((c) => `${label(c)}:${hpOf(c)}/${maxOf(c)}`), lines: logs.lines("st").slice(lines0).map((l) => String(l.s).slice(0, 200)) };
    // 4: Soul Confluence gate boards (n fragments: top T, second O - (n - 2), the rest 1/1)
    const n = fs.length; out.cf = [];
    const shape = async (T, O) => { await setF(fs[0], T, T); await setF(fs[1], O - (n - 2), O - (n - 2)); for (let i = 2; i < n; i++) await setF(fs[i], 1, 1); };
    if (n >= 3) {
      for (const [k, T, O, act, want] of [["others 49", 200, 49, 1, false], ["others 50", 200, 50, 1, true], ["total 199", 149, 50, 1, false], ["total 200", 150, 50, 1, true],
        ["top 299", 299, 50, 1, true], ["top 300", 300, 50, 1, false], ["non-first turn (act 2)", 200, 50, 2, false], ["non-first turn (act 3)", 200, 50, 3, false]]) {
        await shape(T, O);
        const p = await SC.aiPool(NID, { activationIndex: act });
        out.cf.push({ k, T, O, act, want, board: fs.map((c) => `${hpOf(c)}/${maxOf(c)}`), total: fs.reduce((s, c) => s + hpOf(c), 0), ...poolSum(p, "Soul Confluence") });
      }
    }
  } catch (e) { out.err = String(e?.stack ?? e).slice(0, 400); }
  finally {
    try { for (const k of keep) await setF(k.c, k.hp, k.max); } catch (e) { out.restoreErr = String(e); }
    out.after = keep.map((k) => ({ who: label(k.c), hp: hpOf(k.c), max: maxOf(k.c) }));
  }
  return out;
}
const setMp = async (v) => { const a = actOf(nidC()); const was = Number(a.system.props.current_mp); await a.update({ "system.props.current_mp": v }); return { was, now: Number(a.system.props.current_mp) }; };

// ── the dragon's DECLARE barrier ──
SC.atBarrier("nid-declare", async (ctx) => {
  const n = nidC(); const idx = n ? n.turnsPerRound - n.turnsRemaining + 1 : null; const tg = tagOf(); const cy = cyc(); const round = ctx.round;
  R.declares.push({ t: ts(), round, cyc: cy, tag: !!tg, idx, tr: n?.turnsRemaining });
  try {
    // 7b: Wailing Breath gate in dragon phases 1 and 2: MP 350 at his first DECLARE, then the real pick
    // (run 1: at activation 1 Call of the Master's row is the only pool entry, so the gate is read at activation 2)
    if ((cy === 0 || cy === 1) && idx === 1 && !R.wb["c" + cy]) R.wb["c" + cy] = { t: ts(), round, cyc: cy, tag: tg, mp: await setMp(350), pool: poolSum(await SC.aiPool(NID, { activationIndex: 2 }), "Wailing Breath") };
    if ((cy === 0 || cy === 1) && idx === 2 && !R.wb["r" + cy]) R.wb["r" + cy] = { t: ts(), round, cyc: cy, tag: tg, mp: await setMp(350) };
    // cycle 3: keep Soul Devour's row (CUR_MP < 100) off so the Servant's new permanent fragment reaches the round end (run 1: devoured)
    if (tg && tg.cycle >= 3) { R.c3mp = R.c3mp ?? []; R.c3mp.push({ round, idx, ...(await setMp(400)) }); }
    if (tg && tg.cycle === 2 && round === P(0) && idx === 1 && !R.replay) { R.replay = await replayTest(); R.probes.b = await boardProbes(); }
    if (tg && tg.cycle === 2 && round === P(1) && idx === 1 && !R.cf) R.cf = { t: ts(), round, idx, pre: board("cf pre") };
    if (tg && tg.cycle === 2 && round === P(1) && idx === 2 && !R.sd) {
      R.sd = { t: ts(), round, idx, mp: await setMp(50) };
      // run 1: Soul Strike's row (TOP_HP > 150) outranks Soul Devour's, so the merged permanent (308) was struck, not devoured.
      // Bookkeeping write: the biggest permanent fragment's HP to 140 (Max kept), so the strike gate is off and he devours it.
      const big = frags().filter((c) => hpOf(c) > 150 && permOf(c));
      R.sd.hpWrites = []; for (const c of big) { R.sd.hpWrites.push({ who: label(c), from: hpOf(c), max: maxOf(c) }); await setF(c, 140, maxOf(c)); }
      R.sd.pre = board("sd pre");
    }
  } catch (e) { err(`barrier r${round} i${idx}`, e); }
  return null;
}, { caster: NID, repeat: true, when: () => true, optional: true });

const B = await SC.startBattle({ enemies: [NID], conflictEvent: "soul-tithe", guests: false, maxRounds: 13, expectedRounds: 13, seed: 11 });
const prevFU = globalThis.fromUuid;
globalThis.fromUuid = async function (uuid, ...rest) {
  const r = await prevFU.call(this, uuid, ...rest);
  try { if (r?.documentName === "Item" && r.name === ARMY && R.show.length < 200) R.show.push({ t: ts(), round: dcom()?.round ?? null, state: SC.state(), manual: manualRS, watched: watchedNow(), standing: frags().filter((c) => hpOf(c) > 0).map((c) => c.tokenDoc?.uuid) }); } catch {}
  return r;
};
await SC.until(() => B.finished || !!dcom(), 240000, { label: "dCombat" });
const dcx = dcom(); const D0 = dir();
const origTr = D0.transitionTo;
D0.transitionTo = function (s, ...a) { try { if (R.trans.length < 3000) R.trans.push({ t: ts(), to: String(s), round: dcom()?.round ?? null, cur: label(dcom()?.currentCombatantId ?? null) }); } catch {} return origTr.call(this, s, ...a); };

const killDragon = (why) => { const n = nidC(); const rec = { t: ts(), why, round: dcx.round, cyc: cyc(), tag: tagOf(), before: board("kill before") }; R.kills.push(rec);
  actOf(n).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { rec.landedAt = ts(); realLater(() => { rec.late = board("kill +3 s"); }, 3000); }, (e) => { rec.err = String(e); }); };
const setHp = (n, v) => pcActor(n)?.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true });
const mx = (n) => Number(pcActor(n)?.system?.props?.max_hp);
const killed = {};
const origNext = dcx.nextTurn, origReval = dcx.revalidateFollowUpPin;
dcx.nextTurn = function (...args) {
  const acted = this.current; const round = this.round; const n = nidC();
  const pre = { t: ts(), round, who: label(acted), frag: isFrag(acted), stamped: isFrag(acted) && acted?.followUp?.round === round, cyc: cyc(), tag: !!tagOf(),
    partyLeft: this.combatants.filter((c) => c.side === "party" && c.turnsRemaining > 0 && !c.isDefeatedLive?.()).length };
  const res = origNext.apply(this, args);
  try {
    pre.res = { followUp: !!res?.followUp }; pre.curAfter = label(this.currentCombatantId); R.turns.push(pre);
    if (acted && acted === n) {
      const b = board(`after N r${round}`); R.dturns.push({ round, b });
      if (R.cf && !R.cf.post && round === R.cf.round) { R.cf.post = b; realLater(() => { R.cf.late = board("cf +1.5 s"); }, 1500); }
      if (R.sd && !R.sd.post && round === R.sd.round && R.cf?.post && b.t > R.sd.t) { R.sd.post = b; realLater(() => { R.sd.late = board("sd +1.5 s"); }, 1500); }
    }
    if (res?.followUp && n) { const pinned = this.current; R.pins.push({ t: ts(), round, after: pre.who, pinned: label(pinned), pinnedHp: hpOf(pinned) }); }
    if (acted && acted.side === "party" && !isFrag(acted) && n) {
      const cy = cyc(), core = coreSt();
      if (cy === 0 && core?.phase === "active" && n.turnsRemaining <= n.turnsPerRound - 2 && !killed[0]) { killed[0] = true; killDragon("phase 1: after his 2nd turn"); }
      if (cy === 1 && core?.phase === "active" && n.turnsRemaining <= n.turnsPerRound - 2 && !killed[1]) { killed[1] = true; killDragon("phase 2: after his 2nd turn"); }
      if (cy === 2 && core?.phase === "active" && R.sd?.post && round === R.sd.round && !killed[2]) { killed[2] = true; killDragon("phase 3: after the Soul Devour turn, remnants standing"); }
    }
    const core = coreSt();
    if (core?.phase === "exposed" && core.hp < core.max) { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; a?.update({ "system.props.current_hp": core.max }).catch((e) => err("core top-up", e)); }
    const anyLeft = this.combatants.some((c) => c.turnsRemaining > 0 && !c.isDefeatedLive?.() && hpOf(c) > 0);
    if (!anyLeft) doEnd(round, core, tagOf(), "nextTurn");
  } catch (e) { err("nextTurn wrap", e); }
  return res;
};
function doEnd(round, core, tg, via) {
  const key = `r${round}`; if (R.ends[key]) return;
  const rec = R.ends[key] = { t: ts(), round, via, before: board(`end r${round} before writes`) };
  (async () => { try {
    if (core?.phase === "exposed" && core.cycle === 1) { rec.kind = "bind-blanche"; for (const p of ["Hina", "Keren", "Zarg"]) await setHp(p, mx(p)); await setHp("Blanche", 0); }
    else if (tg && tg.cycle === 2 && round === R.pr) { rec.kind = "lock-arrange"; await Promise.all([setHp("Hina", mx("Hina") - 100), setHp("Keren", mx("Keren") - 10), setHp("Zarg", mx("Zarg") - 6)]); }
    else if (core?.phase === "exposed" && core.cycle === 2) { rec.kind = "all-full"; await Promise.all(PCS.map((p) => setHp(p, mx(p)))); }
    if (tg) { const na = actOf(nidC()); if (na && Number(na.system.props.current_hp) > 0 && Number(na.system.props.current_hp) < 0.5 * Number(na.system.props.max_hp)) { rec.nidTop = Number(na.system.props.current_hp); await na.update({ "system.props.current_hp": Number(na.system.props.max_hp) }); } }
    if (round === P(1)) unguard("guardA");
    rec.after = board(`end r${round} after writes`); rec.doneAt = ts();
  } catch (e) { rec.err = String(e?.stack ?? e).slice(0, 300); } })();
}
dcx.revalidateFollowUpPin = function (...args) {
  const before = this.currentCombatantId; const r = origReval.apply(this, args);
  try { if (r?.status && r.status !== "none") R.reval.push({ t: ts(), round: this.round, before: label(before), after: label(this.currentCombatantId), status: r.status, wrapped: !!r.wrappedRound }); if (r?.wrappedRound) doEnd(this.round, coreSt(), tagOf(), "revalidate-wrap"); } catch (e) { err("reval wrap", e); }
  return r;
};

let lastRoundBoard = 0;
const pollId = realInterval(() => {
  try { const st = SC.state(), c = dcom(); if (!c) return; const round = c.round;
    if (round > lastRoundBoard && (st === "TURN_START" || st === "DECLARE")) { lastRoundBoard = round; R.boards[round] = board("first TURN_START"); }
  } catch (e) { err("poll", e); }
}, 15);

const doneCond = () => B.finished || dcom()?.ended || (R.pr && R.boards[R.pr + 4]) || (dcom()?.round ?? 0) > 12;
try { await SC.until(doneCond, 18 * 60000, { label: "cycle-3 round 2 start", quiet: true }); } catch (e) { SC.note("runCap", String(e?.message ?? e)); }
await SC.realSleep?.(2500);
R.final = board("final");
clearInterval(pollId);
try { delete dcx.nextTurn; delete dcx.revalidateFollowUpPin; } catch {}
try { D0.transitionTo = origTr; delete D0.transitionTo; } catch {}
globalThis.fromUuid = prevFU;
for (const k of Object.keys(conOrig)) console[k] = conOrig[k];
SM.setScripts = origSet;
try { const it = game.actors.get("UfL16aNJqFM6Zw55")?.items?.get?.("yP9hB7ylwkXr0nwM"); const sp = it ? await DA.resolveAnimationSpec({ skillUuid: it.uuid }) : null; R.spec = { uuid: it?.uuid, type: it?.system?.props?.skill_type, hasScript: sp?.hasScript ?? null, timingMode: sp?.timingMode ?? null, scriptLen: String(sp?.script ?? "").length }; } catch (e) { R.spec = { err: String(e) }; }
R.st = logs.lines("st").map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.fsmL = logs.lines("fsm").map((l) => ({ t: l.t, s: String(l.s).slice(0, 160) }));
R.errLines = logs.lines("errors").map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.picks = (picks.actions?.() ?? []).map((p) => ({ t: p.t, round: p.round, cur: p.cur, chosen: p.chosen, pool: p.pool }));
R.acts = (acts.acts ?? []).map((a) => ({ t: a.t, round: a.round, who: a.who, performer: a.performer, skill: a.skill, targets: a.targets }));
SC.note("R", J(R));

// ══ asserts ══
const stIn = (t0, t1, rx) => R.st.filter((l) => l.t >= t0 && l.t <= t1 && rx.test(l.s));
const nidPick = (round, t0) => R.picks.find((p) => p.round === round && p.t >= t0 && /Nidhogg/.test(p.cur ?? "")) ?? null;
const pr = R.pr;
const clustersOf = (arr) => { const cl = []; for (const s of arr) { const last = cl.at(-1); if (last && s.t - last.t1 < 3) { last.t1 = s.t; last.n++; } else cl.push({ t0: s.t, t1: s.t, n: 1, round: s.round, manual: s.manual, state: s.state, watched: s.watched, standing: s.standing?.length ?? 0 }); } return cl; };

await SC.section("1 Army show plays once (watched() true at every call site)", async () => {
  const r1 = R.rs.find((x) => x.round === pr && !x.manual), r2 = R.rs.find((x) => x.round === P(1) && !x.manual), q = R.replay;
  SC.pre("1 phase 3 at Army round 1: bossCycle 2 + tag non-null", r1?.pre?.cyc === 2 && !!r1?.tag, r1 && { cyc: r1.pre?.cyc, tag: r1.tag });
  SC.pre("1 watched() true at the show test in Army round 1, Army round 2 and the re-dispatch", [r1?.terms?.watched?.render || r1?.terms?.watched?.others, r2?.terms?.watched?.render || r2?.terms?.watched?.others, q?.watched?.render || q?.watched?.others].every(Boolean),
    { r1: r1?.terms, r2: r2?.terms, replay: q?.watched, dwell: R.dwell });
  const cl = clustersOf(R.show.filter((s) => s.round >= pr && s.round <= P(1)));
  SC.info("1 call-site terms (round, phaseRound, round===phaseRound, watched)", { r1: r1?.terms, r2: r2?.terms, replayWatched: q?.watched, replayRound: q?.before?.round, replayShows: [q?.showsBefore, q?.showsAfter] });
  // one show = 2 fromUuid resolutions of the Army item (resolveAnimationSpec + the pose read in playSkillAnimation)
  const nat = R.show.filter((s) => s.round === pr && s.t < (q?.t ?? 1e9)).length, rep = R.show.filter((s) => s.round === pr && s.t >= (q?.t ?? 1e9)).length, r2n = R.show.filter((s) => s.round === P(1)).length;
  SC.info("1 Army-item resolutions: natural round-1 onRoundStart / re-dispatch / Army round 2", { nat, rep, r2n, clusters: cl });
  SC.expect("1 natural Army round 1 onRoundStart: one show (2 resolutions)", nat, "eq", 2);
  SC.expect("1 total show calls across Army round 1 + re-dispatch + Army round 2 = exactly one show", nat + rep + r2n, "eq", 2, { evidence: { nat, rep, r2n } });
  SC.expect("1 Army round 2 onRoundStart (watched, round != phaseRound): no show call", (r2?.showsAfter ?? NaN) - (r2?.showsBefore ?? NaN), "eq", 0, { evidence: r2?.terms });
  SC.expect("1 re-dispatch of round_start in Army round 1 (watched): show calls (spec 'once per dragon phase' => 0)", (q?.showsAfter ?? NaN) - (q?.showsBefore ?? NaN), "eq", 0, { evidence: { q: q && { watched: q.watched, before: q.showsBefore, after: q.showsAfter }, cl } });
  SC.info("1 Army item animation spec (resolveAnimationSpec) + standing fragment targets at the first show call", { spec: R.spec, firstShow: R.show.find((s) => s.round === pr && !s.manual) });
});

await SC.section("4 Soul Confluence gate boundaries (real ActionReader on arranged boards, phase 3)", async () => {
  const b = R.probes.b;
  SC.pre("4 probe in phase 3 (cycle 2, tag on), >= 3 fragments", b?.cyc === 2 && !!b?.tag && b?.n >= 3, b && { cyc: b.cyc, tag: b.tag, n: b.n, err: b.err });
  for (const x of b?.cf ?? []) SC.expect(`4 ${x.k} [${x.board.join(",")}] total ${x.total}, act ${x.act}: Soul Confluence in pool = ${x.want}`, x.inPool, "eq", x.want, { evidence: { chosen: x.chosen, pool: x.pool, cand: x.cand } });
  for (const x of (b?.cf ?? []).filter((y) => y.want)) SC.info(`4 ${x.k}: chosen`, x.chosen);
  SC.expect("4 board restored after the probes", J(b?.after), "eq", J((b?.before ?? []).map((y) => ({ who: y.who, hp: y.hp, max: y.max }))));
});

await SC.section("3b Soul Strike on a 1/1 (AI gate + engine path)", async () => {
  const b = R.probes.b;
  SC.pre("3b phase 3", b?.cyc === 2 && !!b?.tag, { cyc: b?.cyc, tag: b?.tag });
  SC.expect("3b AI: all-1/1 board -> Soul Strike not in the pool (TOP_HP > 150)", b?.ss_all1_ai?.inPool, "eq", false, { evidence: b?.ss_all1_ai });
  SC.expect("3b engine: strikeFragment(hit) on a 1/1 top -> returns true, fragment untouched (X = 0)", [b?.ss_all1_engine?.ret, (b?.ss_all1_engine?.after ?? []).every((s) => /:1\/1$/.test(s))], "eq", [true, true], { evidence: b?.ss_all1_engine });
  const ss = R.picks.filter((p) => /Nidhogg/.test(p.cur ?? "") && p.chosen === "Soul Strike");
  SC.info("3b real Soul Strike picks in the fight (round + boards before/after his turn)", ss.map((p) => { const after = R.dturns.find((d) => d.round === p.round && d.b.t > p.t); const before = [...R.dturns].reverse().find((d) => d.b.t < p.t); return { round: p.round, t: p.t, cyc: after?.b?.cyc, tag: !!after?.b?.tag, before: (before?.b ?? R.boards[p.round])?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`), after: after?.b?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`), lines: stIn(p.t, p.t + 8, /strikeFragment/).map((l) => l.s) }; }));
});

await SC.section("3a fall with 1/1 remnants standing", async () => {
  const C = R.cf, S = R.sd, K = R.kills.find((k) => k.cyc === 2);
  SC.pre("3a phase 3 at both casts", C?.pre?.cyc === 2 && !!C?.pre?.tag && S?.pre?.cyc === 2 && !!S?.pre?.tag, { cf: C?.pre && { cyc: C.pre.cyc, tag: C.pre.tag }, sd: S?.pre && { cyc: S.pre.cyc, tag: S.pre.tag } });
  SC.info("3a turn 1 board + pick", { board: C?.pre?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`), pick: nidPick(C?.round, C?.t ?? 0)?.chosen, post: C?.post?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""} tr${f.tr}`) });
  SC.info("3a turn 2 board + pick", { board: S?.pre?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`), pick: nidPick(S?.round, S?.t ?? 0)?.chosen, mp: S?.mp, post: S?.post?.frags?.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""} tr${f.tr}`) });
  const rem = (K?.before?.frags ?? []).filter((f) => f.hp === 1 && f.max === 1 && !f.perm && f.hp > 0);
  SC.pre("3a at least one 1/1 remnant standing when the dragon falls, made by a real cast this round", !!K && rem.length > 0 && rem.some((f) => { const o = rowOfTok(C?.pre, f.tok) ?? rowOfTok(S?.pre, f.tok); return o && (o.max > 1 || o.hp > 1); }), { kill: K && { round: K.round, cyc: K.cyc, frags: K.before?.frags } });
  const late = K?.late;
  SC.expect("3a every non-permanent fragment destroyed (none left after the fall)", (late?.frags ?? []).filter((f) => !f.perm && f.hp > 0).map((f) => f.who), "eq", [], { evidence: late?.frags });
  for (const f of rem) { const p0 = K.before.pcs?.[f.owner], p1 = late?.pcs?.[f.owner];
    SC.expect(`3a remnant ${f.who}: owner refunded exactly 1 Max HP`, (p1?.max ?? NaN) - (p0?.max ?? NaN), "eq", 1, { evidence: { pre: p0, late: p1, lines: stIn(K.t, (late?.t ?? K.t) + 1, { test: (s) => s.includes(`${f.owner} [SIM]'s Soul Fragment`) }).map((l) => l.s) } }); }
  const unplayed = (K?.before?.frags ?? []).filter((f) => f.tr > 0 && f.hp > 0);
  SC.info("3a fragments holding an unplayed turn at the kill", unplayed.map((f) => `${f.who} tr${f.tr}`));
  SC.expect("3a no fragment turn after the kill in that round", R.turns.filter((x) => x.t > (K?.landedAt ?? K?.t ?? 1e9) && x.round === K?.round && x.frag).map((x) => x.who), "eq", []);
  SC.expect("3a revoke line logged", stIn(K?.t ?? 0, (K?.t ?? 0) + 20, /revoked/).length, "gt", 0, { evidence: stIn(K?.t ?? 0, (K?.t ?? 0) + 20, /revoked|destroyed|falls/).map((l) => l.s) });
  SC.expect("3a Crystal Round follows (next round core exposed, tag null)", [R.boards[(K?.round ?? 0) + 1]?.core?.phase, R.boards[(K?.round ?? 0) + 1]?.tag], "eq", ["exposed", null]);
});

await SC.section("2 Servant with no fragment at the next return's Army round start", async () => {
  const rc = R.rs.find((x) => !x.manual && x.tag?.cycle >= 3 && x.round === x.tag?.phaseRound);
  const pre = rc?.pre, post = rc?.post; const p0 = pre?.pcs?.Blanche, p1 = post?.pcs?.Blanche;
  const f0 = (pre?.frags ?? []).filter((f) => f.owner === "Blanche" && f.hp > 0), f1 = (post?.frags ?? []).filter((f) => f.owner === "Blanche" && f.hp > 0);
  SC.pre("2 at the return's onRoundStart: cycle >= 3, tag on, Blanche Servant, Max > 1, no fragment", !!rc && pre?.cyc >= 3 && !!rc.tag && p0?.servant && p0?.max > 1 && f0.length === 0, { cyc: pre?.cyc, tag: rc?.tag, blanche: p0, f0 });
  SC.expect("2 Blanche raised via the Servant branch: owner 1/1, one PERMANENT fragment holding Max - 1", [p1?.max, p1?.hp, f1.length, f1[0]?.perm, f1[0]?.max], "eq", [1, 1, 1, true, (p0?.max ?? 0) - 1], { evidence: { p0, p1, f1, line: rc?.line, lines: stIn(rc?.t ?? 0, rc?.post?.t ?? 0, /Blanche|Servant/).map((l) => l.s) } });
  SC.expect("2 the new fragment holds a follow-up turn this round", [f1[0]?.tr, f1[0]?.fu?.round], "eq", [1, rc?.round]);
  SC.expect("2 it took its follow-up turn that round", R.turns.some((x) => x.round === rc?.round && x.who === "F:Blanche" && x.stamped), "eq", true, { evidence: R.turns.filter((x) => x.round === rc?.round).map((x) => x.who + (x.stamped ? "*" : "")) });
  const nb = R.boards[(rc?.round ?? 0) + 1]; const f2 = (nb?.frags ?? []).filter((f) => f.owner === "Blanche" && f.hp > 0);
  SC.pre("2 the permanent fragment stood to the round end", !!nb && f2.length > 0, { nb: nb && nb.frags });
  const E = R.ends[`r${rc?.round}`];
  SC.expect("2 the round end did not tear again: same token, owner still Max 1, no Blanche lock line", [f2.map((f) => f.tok).join(), nb?.pcs?.Blanche?.max, stIn(E?.t ?? 0, nb?.t ?? 0, /Blanche \[SIM\].*(locked|spawned|tear)/).length], "eq", [f1.map((f) => f.tok).join(), 1, 0], { evidence: { f1, f2, pcs: nb?.pcs?.Blanche, lines: stIn(E?.t ?? 0, nb?.t ?? 0, /Blanche/).map((l) => l.s) } });
});

await SC.section("7b Wailing Breath gate (MP 350 at his first DECLARE)", async () => {
  SC.info("7b phase 1 (cycle 0) probe at activation 2", R.wb.c0);
  SC.info("7b phase 2 (cycle 1) probe at activation 2", R.wb.c1);
  SC.pre("7b gates read in dragon phases 1 and 2 (cycle 0 / 1, tag null)", R.wb.c0?.cyc === 0 && R.wb.c1?.cyc === 1 && !R.wb.c0?.tag && !R.wb.c1?.tag, { c0: R.wb.c0?.cyc, c1: R.wb.c1?.cyc });
  SC.expect("7b phase 1, MP 350: WB not in the pool", R.wb.c0?.pool?.inPool, "eq", false, { evidence: R.wb.c0?.pool });
  SC.expect("7b phase 2, MP 350: WB in the pool", R.wb.c1?.pool?.inPool, "eq", true, { evidence: R.wb.c1?.pool });
  SC.info("7b real picks at his 2nd turn with MP 350 (phase 1 / phase 2)", { p1: { ...R.wb.r0, pick: nidPick(R.wb.r0?.round, R.wb.r0?.t ?? 0) }, p2: { ...R.wb.r1, pick: nidPick(R.wb.r1?.round, R.wb.r1?.t ?? 0) } });
  SC.expect("7b real pick, phase 1 2nd turn (MP 350): not Wailing Breath", nidPick(R.wb.r0?.round, R.wb.r0?.t ?? 0)?.chosen !== "Wailing Breath" && !!R.wb.r0, "eq", true);
  SC.expect("7b real pick, phase 2 2nd turn (MP 350): Wailing Breath", nidPick(R.wb.r1?.round, R.wb.r1?.t ?? 0)?.chosen, "eq", "Wailing Breath");
  SC.info("7b WB real casts per cycle", R.picks.filter((p) => /Nidhogg/.test(p.cur ?? "") && p.chosen === "Wailing Breath").map((p) => ({ round: p.round, cyc: R.boards[p.round]?.cyc })));
});
SC.info("Z turn sequence per round (* = stamped rider)", Object.fromEntries([...new Set(R.turns.map((x) => x.round))].map((r) => [r, R.turns.filter((x) => x.round === r).map((x) => x.who + (x.stamped ? "*" : "")).join(" ")])));
SC.info("Z boards per round", Object.fromEntries(Object.entries(R.boards).map(([r, b]) => [r, { cyc: b.cyc, tag: b.tag, core: b.core?.phase, nid: b.nid, frags: b.frags.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""} tr${f.tr}`), pcs: Object.entries(b.pcs).map(([k, v]) => `${k}:${v?.hp}/${v?.max}${v?.servant ? "S" : ""}`) }])));
SC.info("Z dragon picks", R.picks.filter((p) => /Nidhogg/.test(p.cur ?? "")).map((p) => `${p.round}:${p.chosen}`));
SC.info("Z round-end writes", Object.fromEntries(Object.entries(R.ends).map(([k, v]) => [k, { kind: v.kind ?? null, err: v.err ?? null, nidTop: v.nidTop ?? null }])));
SC.note("errs", R.errs);
return await SC.end();
