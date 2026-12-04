// Army of the Damned PHASE-3 remnants, headless step F-b: the REAL Soul Devour / Soul Confluence casts.
// Same rig as checks/army-phase3.js (author payloads in-page via army-phase3-emit.mjs, two real falls -> dragon phase 3).
// Run from tools/fvtt-playwright:
//   node ../snapshot-runner/bin/run.mjs --snapshot <snap> --port 30191 --canvas off --time-warp 20 \
//     --eval ../snapshot-runner/checks/army-phase3-casts.js --author ../snapshot-runner/checks/army-phase3-emit.mjs --dump <out.json>
// Casts: the dragon's own ActionReader picks every Nidhogg cast (the DECLARE barrier returns null = the brain plays).
// The board is ARRANGED before he picks (all written, listed in the handoff):
//   - his MP is written to 50 (Soul Devour row: CUR_MP < 100);
//   - phase 1 control: one Called fragment + its owner's Soul-Torn ledger set to 60 (the event's own AE shape);
//   - phase 3: owner HP written below Max at the round's last turn end, so the REAL round-end lock grows fragments;
//   - PCs are scripted (SimMode directives) to Guard in Army round 2, and Hina to Attack one remnant in round 3.
// The last pinned rider (party exhausted, no other follower) is killed by an HP write in the TURN_END->TURN_START window.
const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", TAG = "armyOfTheDamned";
const PCS = ["Hina", "Keren", "Blanche", "Zarg"];
const SD_ID = "jySNvluZNVA4v9ee", CF_ID = "QUqlYIl5koAHVWJT";
const RW = globalThis.__timeWarp?.real ?? null;
const realNow = () => (RW?.pn ? RW.pn() : performance.now());
const realInterval = (fn, ms) => (RW?.si ? RW.si.call(globalThis, fn, ms) : setInterval(fn, ms));
const realLater = (fn, ms) => (RW?.st ?? setTimeout).call(globalThis, fn, ms);
const T0 = realNow(); const ts = () => +((realNow() - T0) / 1000).toFixed(2);
const J = (v) => { try { return JSON.parse(JSON.stringify(v ?? null)); } catch { return String(v); } };
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const BR = await SC.mod("battle-director/boss-rules/boss-rules.js");
const BC = await SC.mod("battle-director/boss-rules/boss-cycle.js");
const TS = await SC.mod("battle-director/target-survey.js");
const SM = (await SC.mod("battle-director/sim/sim-mode.js")).SimMode;
const R = { turns: [], pins: [], reval: [], boards: {}, declares: [], trans: [], kills: [], ends: {}, errs: [], dturns: [], rem: {} };
const err = (k, e) => { if (R.errs.length < 60) R.errs.push(`${k}: ${String(e?.stack ?? e).slice(0, 300)}`); };

// ── 1. authored data landed ──
let authorOk = false;
await SC.section("1 authored data landed", async () => {
  await SC.author("army-phase3-emit");
  const au = SC._authored["army-phase3-emit"]; authorOk = !!au?.ok;
  const base = game.actors.get("UfL16aNJqFM6Zw55");
  const it = (id) => base.items.get(id)?._source?.system?.props ?? {};
  SC.expect("1 Soul Devour row 3 conflict_action", it(SD_ID).effect_table?.["3"]?.conflict_action, "eq", "destroy refund=max_only show=none remnant=armyOfTheDamned");
  SC.expect("1 Soul Confluence row 0 conflict_action", it(CF_ID).effect_table?.["0"]?.conflict_action, "eq", "mergeFragments show=none remnant=armyOfTheDamned");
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
const tagOf = () => { try { const x = BR.bossPhaseTag(dir(), TAG); return x ? { cycle: x.cycle, phaseRound: x.phaseRound } : null; } catch (e) { return { threw: String(e) }; } };
const coreSt = () => { try { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; const s = a ? BC.readState(a) : null; return a ? { hp: Number(a.system.props.current_hp), max: Number(a.system.props.max_hp), phase: s?.phase ?? null, cycle: s?.cycle ?? null } : null; } catch (e) { return { err: String(e) }; } };
const tornOf = (a) => a?.effects?.find?.((e) => e?.flags?.[NS]?.soulTorn === true) ?? null;
const fragRow = (c) => { const m = markOf(c)?.flags?.[NS] ?? {}; return { id: c.id, tok: c.tokenDoc?.id, who: label(c), owner: ownerOf(c), hp: hpOf(c), max: maxOf(c), perm: permOf(c), tr: c.turnsRemaining, fu: J(c.followUp ?? null),
  called: !!actOf(c)?.effects?.find?.((e) => e.name === "Called"), spawn: m.soulSpawnRound ?? null, calledRound: m.soulCalledRound ?? null, destroyedFired: m.soulDestroyedFired ?? null, roster: dcom()?.combatants?.indexOf(c), onScene: tokOnScene(c.tokenDoc?.id) }; };
const pcActor = (n) => { try { return SC.actor(n); } catch { return null; } };
const pcRow = (n) => { const a = pcActor(n); if (!a) return null; const t = tornOf(a)?.flags?.[NS] ?? null; const p = a.system.props;
  return { hp: Number(p.current_hp), max: Number(p.max_hp), torn: !!t, stolen: t?.soulStolen ?? 0, eaten: t?.soulEaten ?? 0, servant: !!a.effects?.find?.((e) => e?.flags?.[NS]?.noxServant) }; };
const nidRow = () => { const n = nidC(); if (!n) return null; const a = actOf(n); return { id: n.id, hp: hpOf(n), mp: Number(a.system.props.current_mp), tr: n.turnsRemaining, tpr: n.turnsPerRound, sdAe: (a.effects?.contents ?? []).filter((e) => e.name === "Soul Devour").length }; };
const board = (why) => { const c = dcom(); return { why, t: ts(), round: c?.round ?? null, state: SC.state(), cyc: cyc(), tag: tagOf(), core: coreSt(), nid: nidRow(), cur: label(c?.currentCombatantId ?? null),
  frags: frags().map(fragRow), pcs: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])), party: (c?.combatants ?? []).filter((x) => x.side === "party").map((x) => ({ who: label(x), tr: x.turnsRemaining })) }; };
const rowOfTok = (b, tok) => (b?.frags ?? []).find((f) => f.tok === tok) ?? null;

// ── recorders ──
const logs = SC.captureLogs(["errors", { st: /\(soul-tithe\)|follow-up:|returns \(cycle|falls \(|no eligible|to ROUND_END|Servant|binds|stays-down/i, fsm: /^\[BD\] (ROUND_END|ROUND_START|TURN_START)/ }], { limit: 20000 });
const picks = await SC.recordPicks({});
const acts = SC.recordActs({ attribute: (cur) => ({ who: label(cur) }) });

// ── SimMode directives (captured so more can be armed mid-fight) ──
let curScripts = []; const origSet = SM.setScripts;
SM.setScripts = function (d) { curScripts = Array.isArray(d) ? d.filter(Boolean) : []; return origSet.call(this, d); };
const addScripts = (extra) => { curScripts = [...curScripts, ...extra]; origSet.call(SM, curScripts); };
const directive = (name, o) => ({ match: { name, uuid: null }, skill: o.skill ?? "scripted", targets: o.targets ?? "enemy", force: o.force ?? null, once: o.once ?? true, create: false, guard: !!o.guard, cover: false, attack: !!o.attack, attackMode: null, free: false, _tag: o.tag });

// ── arrangement helpers ──
// The owner's Soul-Torn ledger, written in the event's own AE shape (soul-tithe.js tornAeData / addStolen / setHeld).
async function arrangeHeld(fc, held) {
  const owner = fromUuidSync(ownerUuid(fc)); if (!owner) throw new Error("no owner");
  const ae = tornOf(owner); const eaten = Number(ae?.flags?.[NS]?.soulEaten ?? 0) || 0; const total = eaten + held;
  const change = { key: "max_hp", mode: 2, value: String(-total), priority: 20 };
  if (ae) await ae.update({ changes: [change], [`flags.${NS}.soulStolen`]: total });
  else await owner.createEmbeddedDocuments("ActiveEffect", [{ name: "Soul-Torn", transfer: false, disabled: false, changes: [change], flags: { [NS]: { soulTorn: true, soulStolen: total, directorPermanent: true, conflictScoped: true } } }]);
  await SC.sleep(150);
  const mx = Number(owner.system.props.max_hp), hp = Number(owner.system.props.current_hp);
  await owner.update({ "system.props.current_hp": Math.min(hp, mx) }, { diff: false, fuHpFloorBypass: true });
  await actOf(fc).update({ "system.props.max_hp": held, "system.props.current_hp": held }, { fuHpFloorBypass: true });
}
const setMp = async (v) => { const a = actOf(nidC()); const was = Number(a.system.props.current_mp); await a.update({ "system.props.current_mp": v }); return { was, now: Number(a.system.props.current_mp) }; };
const sdItem = () => actOf(nidC())?.items?.get?.(SD_ID) ?? actOf(nidC())?.items?.find?.((i) => i.name === "Soul Devour");
function survey() {
  try { const s = TS.surveyActionTargets({ dCombat: dcom(), performer: nidC(), action: sdItem(), round: dcom()?.round });
    const ids = (s?.eligible ?? []).map((e) => e.tokenId ?? e.tokenDoc?.id ?? e.id ?? null);
    return { ok: s?.ok, reason: s?.reason, available: s?.available, category: s?.category, eligible: (s?.eligible ?? []).map((e) => e.name ?? e.tokenName ?? e.tokenId ?? "?"), tokIds: ids };
  } catch (e) { return { threw: String(e?.stack ?? e).slice(0, 300) }; }
}
const P = (k) => (R.pr ? R.pr + k : null);   // Army round 1 + k
// a remnant = a fragment that was > 1/1 before one of his turns and is exactly 1/1 right after it
function regRemnants(why, b0, b1) { for (const f of b1?.frags ?? []) { const o = rowOfTok(b0, f.tok); if (f.hp === 1 && f.max === 1 && o && (o.max > 1 || o.hp > 1) && !R.rem[f.tok]) R.rem[f.tok] = { why, t: ts(), round: b1.round, owner: f.owner, before: o, after: f, ownerAt: J(b1.pcs?.[f.owner]) }; } }

// ── the dragon's DECLARE barrier ──
SC.atBarrier("nid-declare", async (ctx) => {
  const n = nidC(); const idx = n ? n.turnsPerRound - n.turnsRemaining + 1 : null; const tg = tagOf(); const cy = cyc(); const round = ctx.round;
  if (tg && !R.pr) R.pr = tg.phaseRound;
  R.declares.push({ t: ts(), round, cyc: cy, tag: !!tg, idx, tr: n?.turnsRemaining });
  try {
    // 4 control: dragon phase 1 (cycle 0), his 2nd turn, one Called fragment arranged to held 60
    if (cy === 0 && idx === 2 && !R.ctl) {
      const fc = frags().find((c) => hpOf(c) > 0 && !permOf(c) && ownerUuid(c));
      R.ctl = { t: ts(), round, idx, boardIn: board("ctl entry") };
      if (fc) { await arrangeHeld(fc, 60); R.ctl.mp = await setMp(50); R.ctl.tok = fc.tokenDoc.id; R.ctl.id = fc.id; R.ctl.owner = ownerOf(fc); R.ctl.pre = board("ctl pre"); R.ctl.survey = survey(); }
      else R.ctl.noFrag = true;
    }
    // 1 Soul Devour: Army round 2, his first turn
    if (tg && round === P(1) && idx === 1 && !R.sd) {
      R.sd = { t: ts(), round, idx, boardIn: board("sd entry") };
      let big = frags().filter((c) => hpOf(c) > 0 && maxOf(c) >= 50 && !permOf(c));
      R.sd.lockMade = big.map(fragRow);
      if (!big.length) { const fc = frags().find((c) => ownerOf(c) === "Hina" && hpOf(c) > 0); if (fc) { await arrangeHeld(fc, 61); R.sd.fallbackArranged = fragRow(fc); big = [fc]; } }
      R.sd.mp = await setMp(50);
      R.sd.tok = big[0]?.tokenDoc?.id ?? null; R.sd.id = big[0]?.id ?? null; R.sd.owner = big[0] ? ownerOf(big[0]) : null; R.sd.nBig = big.length;
      R.sd.survey = survey(); R.sd.pre = board("sd pre");
      // PCs (and party summons) Guard this round, so the 1/1 remnant survives to the round end
      const names = [...new Set((dcom()?.combatants ?? []).filter((c) => c.side === "party" && !isFrag(c)).map((c) => strip(c.actorDoc?.name)))];
      R.sd.guards = names; addScripts(names.map((nm) => directive(nm, { guard: true, skill: "guard", tag: "guardR2" })));
    }
    // 2 same round: survey at his 2nd turn
    if (tg && round === P(1) && idx === 2 && R.sd && !R.sd.survey2) { R.sd.survey2 = { t: ts(), idx, s: survey(), board: board("sd survey2") }; }
    // 5 Soul Confluence: Army round 3, his first turn
    if (tg && round === P(2) && idx === 1 && !R.cf) {
      for (const d of curScripts) if (d._tag === "guardR2" && !d._spent) { d._spent = true; d._retired = true; }
      R.cf = { t: ts(), round, idx, survey3: survey(), pre: board("cf pre") };
      // 3: Hina attacks the smallest non-Hina donor-to-be (it will be a 1/1 remnant after the merge)
      const fs = frags().filter((c) => hpOf(c) > 0 && !permOf(c));
      const top = [...fs].sort((a, b) => hpOf(b) - hpOf(a))[0];
      const tgt = fs.filter((c) => c !== top && ownerOf(c) !== "Hina" && (hpOf(c) > 1 || maxOf(c) > 1)).sort((a, b) => hpOf(a) - hpOf(b))[0]
        ?? fs.filter((c) => c !== top && ownerOf(c) !== "Hina").sort((a, b) => hpOf(a) - hpOf(b))[0];
      if (tgt) { R.kill3 = { armedAt: ts(), round, tok: tgt.tokenDoc.id, id: tgt.id, owner: ownerOf(tgt), uuid: tgt.tokenDoc.uuid }; addScripts([directive("Hina", { attack: true, skill: "attack", targets: [tgt.tokenDoc.uuid], once: false, tag: "kill3" })]); }
    }
    if (tg && round === P(3) && idx === 1 && !R.neg) R.neg = { t: ts(), round, idx, pre: board("neg pre") };
  } catch (e) { err(`barrier r${round} i${idx}`, e); }
  return null;
}, { caster: NID, repeat: true, when: () => true, optional: true });

const B = await SC.startBattle({ enemies: [NID], conflictEvent: "soul-tithe", guests: false, maxRounds: 12, expectedRounds: 12, seed: 11 });
await SC.until(() => B.finished || !!dcom(), 240000, { label: "dCombat" });
const dcx = dcom(); const D0 = dir();

// FSM transitions (every one, not a poll)
const origTr = D0.transitionTo;
D0.transitionTo = function (s, ...a) { try { if (R.trans.length < 3000) R.trans.push({ t: ts(), to: String(s), round: dcom()?.round ?? null, cur: label(dcom()?.currentCombatantId ?? null) }); } catch {} return origTr.call(this, s, ...a); };

const killDragon = (why) => { const n = nidC(); const rec = { t: ts(), why, round: dcx.round, cyc: cyc() }; R.kills.push(rec); actOf(n).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { rec.landedAt = ts(); }, (e) => { rec.err = String(e); }); };
const setHp = (n, v) => pcActor(n)?.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true });
const mx = (n) => Number(pcActor(n)?.system?.props?.max_hp);
const killed = {};
const origNext = dcx.nextTurn, origReval = dcx.revalidateFollowUpPin;
dcx.nextTurn = function (...args) {
  const acted = this.current; const round = this.round; const n = nidC();
  const pre = { t: ts(), round, who: label(acted), frag: isFrag(acted), actedId: acted?.id ?? null, stamped: isFrag(acted) && acted?.followUp?.round === round,
    partyLeft: this.combatants.filter((c) => c.side === "party" && c.turnsRemaining > 0 && !c.isDefeatedLive?.()).length, cyc: cyc(), tag: !!tagOf(),
    nidIdx: n ? n.turnsPerRound - n.turnsRemaining : null };
  const res = origNext.apply(this, args);
  try {
    pre.res = { followUp: !!res?.followUp }; pre.curAfter = label(this.currentCombatantId); pre.sideAfter = this.currentSide; R.turns.push(pre);
    const tg = tagOf();
    if (acted && acted === n) {
      const b = board(`after N r${round} i${pre.nidIdx}`); R.dturns.push({ round, idx: pre.nidIdx, b });
      if (R.ctl && !R.ctl.post && round === R.ctl.round) { R.ctl.post = b; realLater(() => { R.ctl.late = board("ctl +1.5 s"); }, 1500); }
      if (R.sd && !R.sd.post && round === R.sd.round) { R.sd.post = b; R.sd.surveyPost = survey(); regRemnants("sd", R.sd.pre, b); realLater(() => { R.sd.late = board("sd +1.5 s"); }, 1500); }
      if (R.cf && !R.cf.post && round === R.cf.round) { R.cf.post = b; regRemnants("cf", R.cf.pre, b); realLater(() => { R.cf.late = board("cf +1.5 s"); }, 1500); }
      if (R.neg && !R.neg.post && round === R.neg.round) R.neg.post = b;
    }
    if (res?.followUp && n) {
      const pinned = this.current;
      const cands = this.combatants.filter((c) => c.followUp?.round === round && c.followUp.leaderId === n.id && c.turnsRemaining > 0).map((c) => ({ id: c.id, who: label(c), hp: hpOf(c), roster: this.combatants.indexOf(c) }));
      const pin = { t: ts(), round, after: pre.who, pinned: label(pinned), pinnedId: pinned?.id, pinnedHp: hpOf(pinned), cands, partyLeft: pre.partyLeft }; R.pins.push(pin);
      // 7: the last rider (party exhausted, no other follower) killed in the TURN_END -> TURN_START window
      if (tg && !R.k7 && pre.who === "N" && pre.partyLeft === 0 && cands.length === 1 && n.turnsRemaining === 0 && pinned && pinned.id !== R.sd?.id && round >= P(3)) {
        R.k7 = { t: ts(), round, pinned: pin.pinned, pinnedId: pinned.id, tok: pinned.tokenDoc?.id, hp: hpOf(pinned), transAt: R.trans.length, nidTr: n.turnsRemaining };
        actOf(pinned).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { R.k7.landedAt = ts(); R.k7.revalAtLand = R.reval.length; }, (e) => { R.k7.err = String(e); });
      }
    }
    if (acted && acted.side === "party" && !isFrag(acted) && n) {
      const cy = cyc(), core = coreSt();
      if (cy === 0 && core?.phase === "active" && !killed[0] && (R.ctl?.post || (R.ctl?.noFrag && n.turnsRemaining < n.turnsPerRound) || n.turnsRemaining <= n.turnsPerRound - 3)) { killed[0] = true; killDragon("phase 1: after the control Soul Devour turn"); }
      if (cy === 1 && core?.phase === "active" && n.turnsRemaining < n.turnsPerRound && !killed[1]) { killed[1] = true; killDragon("phase 2: after his first turn"); }
    }
    const core = coreSt();
    if (core?.phase === "exposed" && core.hp < core.max) { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; a?.update({ "system.props.current_hp": core.max }).catch((e) => err("core top-up", e)); }
    const anyLeft = this.combatants.some((c) => c.turnsRemaining > 0 && !c.isDefeatedLive?.() && hpOf(c) > 0);
    if (!anyLeft) doEnd(round, core, tg, "nextTurn");
  } catch (e) { err("nextTurn wrap", e); }
  return res;
};
function doEnd(round, core, tg, via) {
      const key = `r${round}`;
      if (!R.ends[key]) {
        const rec = R.ends[key] = { t: ts(), round, before: board(`end r${round} before writes`) };
        (async () => { try {
          if (core?.phase === "exposed" && core.cycle === 1) { rec.kind = "setPcs"; for (const p of PCS) await setHp(p, mx(p)); }
          else if (tg && round === R.pr) { rec.kind = "lock-arrange"; await Promise.all([setHp("Hina", mx("Hina") - 60), setHp("Keren", mx("Keren") - 10), setHp("Blanche", mx("Blanche") - 3), setHp("Zarg", mx("Zarg") - 6)]); }
          else if (tg && round === R.pr + 1) { rec.kind = "cf-arrange"; await Promise.all([setHp("Blanche", mx("Blanche") - 150), setHp("Keren", mx("Keren")), setHp("Zarg", mx("Zarg"))]); }
          else if (tg && round === R.pr + 2) { rec.kind = "all-full"; await Promise.all(PCS.map((p) => setHp(p, mx(p)))); }
          else if (tg && round === R.pr + 3) {
            rec.kind = "ko-arrange"; const hasF = (nm) => frags().some((f) => ownerOf(f) === nm && hpOf(f) > 0);
            const ko = ["Zarg", "Keren", "Blanche"].find((nm) => !hasF(nm) && Number(pcActor(nm)?.system?.props?.current_hp) > 0) ?? null;
            rec.ko = ko; rec.koHadFrag = ko ? hasF(ko) : null;
            await Promise.all(PCS.filter((p) => p !== ko).map((p) => setHp(p, mx(p))));
            if (ko) await setHp(ko, 0);
          }
          if (tg) { const na = actOf(nidC()); if (Number(na.system.props.current_hp) < 0.5 * Number(na.system.props.max_hp)) { rec.nidTop = Number(na.system.props.current_hp); await na.update({ "system.props.current_hp": Number(na.system.props.max_hp) }); } }
          rec.after = board(`end r${round} after writes`); rec.doneAt = ts(); rec.via = via;
        } catch (e) { rec.err = String(e?.stack ?? e).slice(0, 300); } })();
      }
}
dcx.revalidateFollowUpPin = function (...args) {
  const before = this.currentCombatantId; const r = origReval.apply(this, args);
  try { if (r?.status && r.status !== "none") R.reval.push({ t: ts(), round: this.round, before: label(before), after: label(this.currentCombatantId), status: r.status, wrapped: !!r.wrappedRound, side: this.currentSide }); if (r?.wrappedRound) doEnd(this.round, coreSt(), tagOf(), "revalidate-wrap"); } catch (e) { err("reval wrap", e); }
  return r;
};

// ── poll: first TURN_START board per round; Hina's kill directive retired once its target is gone ──
let lastRoundBoard = 0;
const pollId = realInterval(() => {
  try {
    const st = SC.state(), c = dcom(); if (!c) return; const round = c.round;
    if (round > lastRoundBoard && (st === "TURN_START" || st === "DECLARE")) { lastRoundBoard = round; R.boards[round] = board("first TURN_START"); }
    for (const [tok, m] of Object.entries(R.rem)) { if (m.goneAt) continue; const f = frags().find((x) => x.tokenDoc?.id === tok && hpOf(x) > 0);
      if (f) { m.lastSeen = pcRow(m.owner); m.lastFrag = fragRow(f); m.lastT = ts(); } else { m.goneAt = ts(); m.goneRound = round; const mm = m; realLater(() => { mm.late = board("remnant gone +2 s"); }, 2000); } }
    if (R.kill3 && !R.kill3.goneAt && frags().some((f) => f.tokenDoc?.id === R.kill3.tok && hpOf(f) > 0)) { R.kill3.lastSeen = pcRow(R.kill3.owner); R.kill3.lastFrag = fragRow(frags().find((f) => f.tokenDoc?.id === R.kill3.tok)); }
    if (R.kill3 && !R.kill3.goneAt && !frags().some((f) => f.tokenDoc?.id === R.kill3.tok && hpOf(f) > 0)) {
      R.kill3.goneAt = ts(); R.kill3.goneRound = round; R.kill3.boardGone = board("kill3 target gone");
      for (const d of curScripts) if (d._tag === "kill3") d._spent = true;
      realLater(() => { R.kill3.late = board("kill3 +2 s"); }, 2000);
    }
  } catch (e) { err("poll", e); }
}, 15);

const doneCond = () => B.finished || dcom()?.ended || (R.pr && R.boards[R.pr + 5]) || (dcom()?.round ?? 0) > 11;
try { await SC.until(doneCond, 16 * 60000, { label: "Army round 4 start", quiet: true }); } catch (e) { SC.note("runCap", String(e?.message ?? e)); }
await SC.realSleep?.(2500);
R.final = board("final");
clearInterval(pollId);
try { delete dcx.nextTurn; delete dcx.revalidateFollowUpPin; } catch {}
try { D0.transitionTo = origTr; delete D0.transitionTo; } catch {}
SM.setScripts = origSet;
R.st = logs.lines("st").map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.fsmL = logs.lines("fsm").map((l) => ({ t: l.t, s: String(l.s).slice(0, 160) }));
R.errLines = logs.lines("errors").map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.picks = (picks.actions?.() ?? []).map((p) => ({ t: p.t, round: p.round, cur: p.cur, chosen: p.chosen, pool: p.pool }));
R.acts = (acts.acts ?? []).map((a) => ({ t: a.t, round: a.round, who: a.who, performer: a.performer, skill: a.skill, targets: a.targets }));
R.scripts = curScripts.map((d) => ({ name: d.match?.name, tag: d._tag ?? null, guard: d.guard, attack: d.attack, spent: !!d._spent, retired: !!d._retired }));
SC.note("R", J(R));

// ══ asserts ══
const stIn = (t0, t1, rx) => R.st.filter((l) => l.t >= t0 && l.t <= t1 && rx.test(l.s));
const pickAt = (round, t0) => R.picks.find((p) => p.round === round && p.t >= t0 && /Nidhogg/.test(p.cur ?? "")) ?? null;
const DESTR = /soul_fragment_destroyed raised/;

await SC.section("0 preconditions", async () => {
  SC.info("0 Army round 1 (phaseRound)", R.pr);
  SC.info("0 declares", R.declares);
});

await SC.section("4 control: Soul Devour in dragon phase 1 destroys", async () => {
  const C = R.ctl;
  SC.pre("4 control arranged in phase 1 (cycle 0, tag null) on a fragment at held 60", !!C?.pre && C.pre.cyc === 0 && C.pre.tag === null && rowOfTok(C.pre, C.tok)?.max === 60, C && { cyc: C.pre?.cyc, tag: C.pre?.tag, frag: rowOfTok(C.pre, C.tok), noFrag: C.noFrag, mp: C.mp, survey: C.survey });
  const pk = pickAt(C?.round, C?.t ?? 0);
  SC.expect("4 the dragon's AI picked Soul Devour", pk?.chosen, "eq", "Soul Devour", { evidence: pk });
  const own = C?.owner, pp = C?.pre?.pcs?.[own], lp = C?.post?.pcs?.[own];
  SC.expect("4 the fragment left the field (token gone, not in roster)", [!!rowOfTok(C?.late, C?.tok), tokOnScene(C?.tok ?? "x")], "eq", [false, false], { evidence: { late: C?.late?.frags } });
  SC.expect("4 owner Max + whole held (60), HP unmoved (max_only), Soul-Torn cleared", [lp?.max - pp?.max, lp?.hp - pp?.hp, lp?.torn], "eq", [60, 0, false], { evidence: { owner: own, pre: pp, post: lp, late: C?.late?.pcs?.[own] } });
  SC.expect("4 MP + 2 x 60", C?.post?.nid?.mp - C?.pre?.nid?.mp, "eq", 120, { evidence: { pre: C?.pre?.nid, post: C?.post?.nid } });
  const own4 = { test: (x) => x.includes(`${C?.owner} [SIM]'s Soul Fragment destroyed — soul_fragment_destroyed`) };
  SC.expect("4 soul_fragment_destroyed raised once for it", stIn(C?.t ?? 0, (C?.late?.t ?? 0) + 1, own4).length, "eq", 1, { evidence: stIn(C?.t ?? 0, (C?.late?.t ?? 0) + 1, /soul-tithe/) });
});

await SC.section("1 Soul Devour real cast in phase 3 leaves a 1/1 remnant", async () => {
  const S = R.sd; const pre = S?.pre, post = S?.post, late = S?.late;
  SC.pre("1 phase 3: bossCycle 2 + tag non-null at the cast", pre?.cyc === 2 && !!pre?.tag, pre && { cyc: pre.cyc, tag: pre.tag, round: pre.round });
  SC.pre("1 a fragment with Max >= 50 on the board (round-end lock, or fallback arrangement)", !!S?.tok && rowOfTok(pre, S.tok)?.max >= 50, { lockMade: S?.lockMade, fallback: S?.fallbackArranged ?? null, nBig: S?.nBig, survey: S?.survey });
  const pk = pickAt(S?.round, S?.t ?? 0);
  SC.expect("1 the dragon's AI picked Soul Devour", pk?.chosen, "eq", "Soul Devour", { evidence: pk });
  const fr0 = rowOfTok(pre, S?.tok), fr1 = rowOfTok(late, S?.tok), frP = rowOfTok(post, S?.tok);
  SC.expect("1 fragment stays on the field at 1/1 right after the cast (roster + scene)", [frP?.max, frP?.hp, frP?.onScene], "eq", [1, 1, true], { evidence: { pre: fr0, post: frP, late: fr1 } });
  const own = S?.owner, p0 = pre?.pcs?.[own], p1 = post?.pcs?.[own]; const held0 = (p0?.stolen ?? 0) - (p0?.eaten ?? 0);
  SC.expect("1 owner Max + (held - 1), HP unmoved", [p1?.max - p0?.max, p1?.hp - p0?.hp], "eq", [held0 - 1, 0], { evidence: { owner: own, held0, pre: p0, post: p1, late: late?.pcs?.[own] } });
  SC.expect("1 owner's held (stolen - eaten) reads exactly 1", (p1?.stolen ?? 0) - (p1?.eaten ?? 0), "eq", 1, { evidence: p1 });
  SC.expect("1 MP + 2 x pre-devour Max", post?.nid?.mp - pre?.nid?.mp, "eq", 2 * (fr0?.max ?? NaN), { evidence: { pre: pre?.nid, post: post?.nid, max0: fr0?.max } });
  SC.expect("1 no soul_fragment_destroyed, no 'destroyed' line during the cast", stIn(S?.t ?? 0, (late?.t ?? 0), /soul_fragment_destroyed|Soul Fragment\(s\) destroyed/).length, "eq", 0, { evidence: stIn(S?.t ?? 0, (late?.t ?? 0) + 0.5, /./) });
  SC.expect("1 remnant keeps its turn + followUp stamp (pre tr 1)", fr0?.tr === 1 ? [frP?.tr, frP?.fu?.round] : "rode-before", "eq", fr0?.tr === 1 ? [1, S?.round] : "rode-before", { evidence: { pre: fr0, post: frP } });
  const pin = R.pins.find((p) => p.round === S?.round && p.after === "N" && p.t >= (S?.t ?? 0));
  SC.expect("1 remnant is the next pinned rider after his turn", pin?.pinnedId, "eq", S?.id, { evidence: pin });
  SC.expect("1 his Soul Devour AE is on (spent normally)", [pre?.nid?.sdAe, post?.nid?.sdAe], "eq", [0, 1]);
  SC.info("1 Soul Devour AE at the next round's start (lifetime round_end)", R.boards[(S?.round ?? 0) + 1]?.nid);
});

await SC.section("2 the remnant is refused by Soul Devour afterwards", async () => {
  const S = R.sd;
  const s2 = S?.survey2?.s; const s3 = R.cf?.survey3; const sp = S?.surveyPost;
  SC.pre("2 survey taken right after the cast with the remnant alive", !!sp?.ok && rowOfTok(S?.post, S?.tok)?.hp === 1, { sp, rem: rowOfTok(S?.post, S?.tok) });
  SC.expect("2 right after the cast: survey excludes the remnant (Max 1 < 50)", (sp?.tokIds ?? []).includes(S?.tok), "eq", false, { evidence: sp });
  SC.info("2 his 2nd turn same round: survey + remnant row", { s2, remnant: rowOfTok(S?.survey2?.board, S?.tok) });
  SC.info("2 same round: survey available", s2?.available);
  const rem3 = rowOfTok(R.cf?.pre, S?.tok);
  SC.info("2 next round: remnant row + survey (the round-end lock re-grows a wounded owner's remnant, which makes it eligible again by design)", { rem3, s3 });
  if (rem3 && rem3.max < 50) SC.expect("2 next round (still Max < 50): survey excludes the remnant", (s3?.tokIds ?? []).includes(S?.tok), "eq", false);
});

await SC.section("6 round end after a remnant exists", async () => {
  const cases = [];
  for (const [tok, m] of Object.entries(R.rem)) for (const [k, E] of Object.entries(R.ends)) {
    const fr0 = rowOfTok(E.after ?? E.before, tok); if (!fr0 || fr0.hp <= 0) continue;
    const nb = R.boards[E.round + 1]; const own = m.owner; const pE = E.after?.pcs?.[own] ?? E.before?.pcs?.[own];
    cases.push({ tok, owner: own, round: E.round, endFrag: fr0, pE, wound: (pE?.max ?? 0) - (pE?.hp ?? 0), next: rowOfTok(nb, tok), nextOwnerFrags: (nb?.frags ?? []).filter((f) => f.owner === own).map((f) => f.tok), nb: !!nb, t0: E.t, t1: nb?.t ?? 1e9 });
  }
  SC.pre("6 a remnant reached a round end alive", cases.length > 0, { rem: R.rem });
  for (const c of cases) {
    const calls = stIn(c.t0, c.t1, /Calls —/).filter((l) => l.s.includes(`${c.owner} [SIM]'s Soul Fragment`));
    SC.info(`6 r${c.round} ${c.owner}: remnant Calls lines at that round end (called=${c.endFrag.called})`, calls);
    const expMax = c.endFrag.max + c.wound;   // a Calling moves Max from owner to fragment (wound unchanged in total)
    SC.expect(`6 r${c.round} ${c.owner}: lock grows the SAME token (max = ${c.endFrag.max} + wound ${c.wound})`, [!!c.next, c.next?.max], "eq", [true, expMax], { evidence: { ...c, lock: stIn(c.t0, c.t1, { test: (x) => x.includes(`${c.owner} [SIM] locked`) }) } });
    SC.expect(`6 r${c.round} ${c.owner}: one fragment for that owner next round, the same token (raise skipped)`, c.nextOwnerFrags, "eq", [c.tok], { evidence: stIn(c.t0, c.t1, /Army of the Damned: \d+ raised/) });
  }
});

await SC.section("5 Soul Confluence real cast in phase 3", async () => {
  const C = R.cf; const pre = C?.pre, late = C?.late, post = C?.post;
  SC.pre("5 phase 3 + his first turn", pre?.cyc === 2 && !!pre?.tag && C?.idx === 1, pre && { cyc: pre.cyc, tag: pre.tag, idx: C?.idx });
  const fs = (pre?.frags ?? []).filter((f) => f.hp > 0);
  const sorted = [...fs].sort((a, b) => b.hp - a.hp || b.max - a.max); const rec = sorted[0];
  const donors = sorted.slice(1).filter((f) => f.perm || f.hp > 1 || f.max > 1), ones = sorted.slice(1).filter((f) => !donors.includes(f));
  SC.info("5 board at his first turn (hp/max)", fs.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`));
  const pk = pickAt(C?.round, C?.t ?? 0);
  SC.expect("5 the AI picked Soul Confluence on his first turn", pk?.chosen, "eq", "Soul Confluence", { evidence: pk });
  const gain = donors.reduce((n, d) => n + (d.perm ? d.hp : d.hp - 1), 0);
  SC.expect("5 receiver gains sum(hp - 1) of the donors", rowOfTok(post, rec?.tok)?.hp - rec?.hp, "eq", gain, { evidence: { rec, recPost: rowOfTok(post, rec?.tok), recLate: rowOfTok(late, rec?.tok), donors } });
  for (const d of donors.filter((x) => !x.perm)) {
    const l = rowOfTok(post, d.tok), p0 = pre?.pcs?.[d.owner], p1 = post?.pcs?.[d.owner]; const held0 = (p0?.stolen ?? 0) - (p0?.eaten ?? 0);
    SC.expect(`5 donor ${d.who} stays as a 1/1 remnant`, [l?.hp, l?.max, l?.onScene], "eq", [1, 1, true], { evidence: { pre: d, late: l } });
    SC.expect(`5 donor owner ${d.owner}: Max + (held - 1), held 1`, [p1?.max - p0?.max, (p1?.stolen ?? 0) - (p1?.eaten ?? 0)], "eq", [held0 - 1, 1], { evidence: { pre: p0, late: p1 } });
  }
  for (const o of ones) SC.expect(`5 1/1 ${o.who} untouched`, [rowOfTok(post, o.tok)?.hp, rowOfTok(post, o.tok)?.max], "eq", [1, 1]);
  SC.expect("5 nothing 'destroyed' fires", stIn(C?.t ?? 0, late?.t ?? 0, /soul_fragment_destroyed|Soul Fragment\(s\) destroyed/).length, "eq", 0, { evidence: stIn(C?.t ?? 0, (late?.t ?? 0) + 0.5, /./) });
  const N = R.neg; const nfs = (N?.pre?.frags ?? []).filter((f) => f.hp > 0).map((f) => `${f.who}:${f.hp}/${f.max}`);
  const pn = pickAt(N?.round, N?.t ?? 0);
  SC.pre("5b negative board: one big + only 1/1s at his first turn", (N?.pre?.frags ?? []).filter((f) => f.hp > 0).sort((a, b) => b.hp - a.hp).slice(1).every((f) => f.hp === 1 && f.max === 1) && (N?.pre?.frags ?? []).filter((f) => f.hp > 1).length === 1, nfs);
  SC.expect("5b [big,1,1]: Soul Confluence NOT picked, another action is", [pn?.chosen !== "Soul Confluence", !!pn?.chosen], "eq", [true, true], { evidence: { board: nfs, pick: pn } });
});

await SC.section("3 a party member kills a remnant by a real attack", async () => {
  const deaths = Object.entries(R.rem).filter(([, m]) => m.goneAt && m.lastFrag?.hp === 1 && m.lastFrag?.max === 1).map(([tok, m]) => ({ tok, ...m }));
  SC.info("3 remnants that died at 1/1 (who hit them)", deaths.map((d) => ({ tok: d.tok, owner: d.owner, round: d.goneRound, gone: d.goneAt, hits: R.acts.filter((a) => a.t >= d.lastT - 0.6 && a.t <= d.goneAt + 0.3 && (a.targets ?? []).some((x) => x.startsWith(`${d.owner} [SIM]'s Soul Fragment`))).map((a) => [a.t, a.performer, a.skill]) })));
  const partyHit = (d) => R.acts.some((a) => a.t >= d.lastT - 0.6 && a.t <= d.goneAt + 0.3 && !/Nidhogg|Soul Fragment/.test(a.performer ?? "") && (a.targets ?? []).some((x) => x.startsWith(`${d.owner} [SIM]'s Soul Fragment`)));
  const D = deaths.find((d) => partyHit(d) && d.late?.pcs?.[d.owner]?.max - d.lastSeen?.max === 1 && d.late?.pcs?.[d.owner]?.hp - d.lastSeen?.hp === 1) ?? deaths.find((d) => R.acts.some((a) => a.t >= d.lastT - 0.6 && a.t <= d.goneAt + 0.3 && !/Nidhogg|Soul Fragment/.test(a.performer ?? "") && (a.targets ?? []).some((x) => x.startsWith(`${d.owner} [SIM]'s Soul Fragment`))));
  SC.pre("3 a 1/1 remnant was killed by a party action", !!D, { deaths: deaths.map((d) => [d.owner, d.goneRound]) });
  const p0 = D?.lastSeen, p1 = D?.late?.pcs?.[D?.owner];
  SC.expect("3 owner +1 Max and +1 HP", [p1?.max - p0?.max, p1?.hp - p0?.hp], "eq", [1, 1], { evidence: { owner: D?.owner, pre: p0, late: p1 } });
  const destr = stIn((D?.lastT ?? 0) - 0.1, (D?.late?.t ?? 0), { test: (x) => x.includes(`${D?.owner} [SIM]'s Soul Fragment destroyed — soul_fragment_destroyed`) });
  SC.expect("3 soul_fragment_destroyed fires once", destr.length, "eq", 1, { evidence: stIn((D?.lastT ?? 0) - 0.1, (D?.late?.t ?? 0), /soul-tithe/) });
  SC.expect("3 token leaves the field", [!!rowOfTok(D?.late, D?.tok)], "eq", [false]);
  SC.info("3 owner's Soul-Torn after the kill (cleared = torn false, or left at the eaten amount)", { torn: p1?.torn, stolen: p1?.stolen, eaten: p1?.eaten });
  SC.info("3 Hina's scripted Attack directive (backup path)", { kill3: R.kill3 && { owner: R.kill3.owner, armed: R.kill3.armedAt, gone: R.kill3.goneAt }, scripts: R.scripts });
});

await SC.section("7 last pinned rider killed, party exhausted", async () => {
  const K = R.k7;
  SC.pre("7 kill armed (phase 3, party exhausted, one follower)", !!K && !K.err, K);
  const fl = (R.fsmL ?? []).filter((l) => l.t >= (K?.t ?? 1e9)); const iRS = fl.findIndex((l) => /ROUND_START/.test(l.s));
  const upto = iRS >= 0 ? fl.slice(0, iRS + 1) : fl.slice(0, 12);
  SC.expect("7 ROUND_END log exactly once, then ROUND_START, no TURN_START between", [upto.filter((l) => /ROUND_END/.test(l.s)).length, iRS >= 0, upto.filter((l) => /TURN_START/.test(l.s)).length], "eq", [1, true, 0], { evidence: { upto, trans: R.trans.filter((x) => x.t >= (K?.t ?? 0)).slice(0, 6) } });
  const warns = R.st.concat(R.errLines ?? []).filter((l) => /no eligible/i.test(l.s) && l.t >= (K?.t ?? 0) && l.t <= (K?.t ?? 0) + 30);
  SC.expect("7 no 'no eligible' warning", warns, "eq", []);
  const nxt = R.turns.find((x) => x.t > (K?.t ?? 0));
  SC.expect("7 the next turn is in the next round (no fragment / dragon turn after the kill)", nxt?.round, "eq", (K?.round ?? 0) + 1, { evidence: nxt });
  SC.info("7 revalidations around the kill", R.reval.filter((x) => x.round === K?.round));
});

await SC.section("8/9 KO'd owner at an Army round start (Nidhogg binds the fallen as Nox Servants)", async () => {
  const E = Object.values(R.ends).find((e) => e.kind === "ko-arrange"); const ko = E?.ko; const nb = R.boards[(E?.round ?? 0) + 1]; const nb2 = R.boards[(E?.round ?? 0) + 2];
  SC.pre("8 an owner KO'd with no fragment at a phase-3 round end", !!ko && E?.koHadFrag === false && E?.after?.pcs?.[ko]?.hp === 0, E && { ko, had: E.koHadFrag, after: E.after?.pcs });
  const pc = nb?.pcs?.[ko], fs = (nb?.frags ?? []).filter((f) => f.owner === ko);
  SC.info(`8/9 ${ko} at the next round start (servant / fragments)`, { pc, fs, lines: R.st.filter((l) => l.t >= (E?.t ?? 0) && l.t <= (nb?.t ?? 0) && new RegExp(`${ko}|Servant|binds|raised`).test(l.s)) });
  if (pc?.servant) {
    SC.expect(`9 ${ko} (bound Servant, no fragment): real Servant tear = owner 1/1, one permanent fragment holding Max - 1`, [pc.max, pc.hp, fs.length, fs[0]?.perm, fs[0]?.max], "eq", [1, 1, 1, true, (E?.after?.pcs?.[ko]?.max ?? 0) - 1], { evidence: { pre: E?.after?.pcs?.[ko], pc, fs } });
    const f2 = (nb2?.frags ?? []).filter((f) => f.owner === ko);
    SC.info(`9 ${ko} one round later (the tear does not repeat while the permanent fragment stands)`, { pc: nb2?.pcs?.[ko], f2, sameTok: f2.map((f) => f.tok).join() === fs.map((f) => f.tok).join() });
  } else SC.expect(`8 ${ko} (KO'd, not bound): no fragment raised`, fs.length, "eq", 0, { evidence: { pc, fs } });
});
SC.info("Z turn sequence per round (* = stamped rider)", Object.fromEntries([...new Set(R.turns.map((x) => x.round))].map((r) => [r, R.turns.filter((x) => x.round === r).map((x) => x.who + (x.stamped ? "*" : "")).join(" ")])));
SC.info("Z boards per round", Object.fromEntries(Object.entries(R.boards).map(([r, b]) => [r, { cyc: b.cyc, tag: !!b.tag, core: b.core?.phase, nid: b.nid, frags: b.frags.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""} tr${f.tr}`), pcs: Object.entries(b.pcs).map(([k, v]) => `${k}:${v?.hp}/${v?.max} st${v?.stolen}`) }])));
SC.info("Z dragon picks", R.picks.filter((p) => /Nidhogg/.test(p.cur ?? "")).map((p) => `${p.round}:${p.chosen}`));
SC.info("Z round-end writes", Object.fromEntries(Object.entries(R.ends).map(([k, v]) => [k, { kind: v.kind ?? null, ko: v.ko ?? null, err: v.err ?? null, nidTop: v.nidTop ?? null }])));
SC.note("errs", R.errs);
return await SC.end();
