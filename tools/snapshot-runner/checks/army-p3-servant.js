// Army phase 3, Nox Servant rulings A + B (army-p3-S), headless check. Same rig as army-phase3-gaps.js
// (author payloads in-page via army-phase3-emit.mjs, two dragon falls forced -> dragon phase 3). Run from tools/fvtt-playwright:
//   node ../snapshot-runner/bin/run.mjs --snapshot <snap> --port 30191 --canvas off --time-warp 20 \
//     --eval ../snapshot-runner/checks/army-p3-servant.js --author ../snapshot-runner/checks/army-phase3-emit.mjs --dump <out.json>
// Plan (pr = Army round 1 of cycle 2; T = Blanche, or the first PC holding an ordinary fragment):
//   phases 1-2: dragon HP written to 0 after his 2nd turn; Crystal topped up; PCs written full at each round end.
//   pr: PCs Guard. At the first party turn end after the raise: T's HP WRITTEN to 0 while she holds an ORDINARY fragment
//       -> assert a (binding: same token, permanent, Max = held + (Max - 1), owner 1/1).
//   pr..pr+1: MP kept >= 150 at his DECLARE (Soul Devour off). First real Soul Strike on T's permanent -> b1 (full at next
//       round start). Fallback if none by his last turn of pr+1: HP write to half (said in the result).
//   pr+2: after his last turn, T's fragment HP WRITTEN to Max + 25 (overflow) -> b2 (not trimmed at the round end).
//   pr+3: first DECLARE: MP 50 + T's fragment HP 140 (Max kept) -> real Soul Devour on it -> c (round end: re-torn, full, 1/1).
//   pr+4: dragon HP written to 0 after his 1st turn. pr+5 (Crystal Round): T's fragment below Max (natural or HP write to half)
//       -> b3: no recovery through the Crystal Round; full after the first round end after he returns.
const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", TAG = "armyOfTheDamned";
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
const SM = (await SC.mod("battle-director/sim/sim-mode.js")).SimMode;
const R = { turns: [], boards: {}, declares: [], kills: [], ends: {}, errs: [], dturns: [], rs: [], writes: [], strikes: [], devours: [], bind: null, binds: [] };
const err = (k, e) => { if (R.errs.length < 60) R.errs.push(`${k}: ${String(e?.stack ?? e).slice(0, 300)}`); };

let authorOk = false;
await SC.section("0 authored data landed", async () => {
  await SC.author("army-phase3-emit");
  authorOk = !!SC._authored["army-phase3-emit"]?.ok;
  SC.expect("0 Army item is a Passive", game.actors.get("UfL16aNJqFM6Zw55").items.get("yP9hB7ylwkXr0nwM")?._source?.system?.props?.skill_type, "eq", "Passive");
});
if (!authorOk) return await SC.end();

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
const cyc = () => { try { return BR.bossCycle(dir()); } catch (e) { return `threw ${e}`; } };
const tagOf = () => { try { const x = BR.bossPhaseTag(dir(), TAG); return x ? { cycle: x.cycle, phaseRound: x.phaseRound } : null; } catch (e) { return { threw: String(e) }; } };
const coreSt = () => { try { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; const s = a ? BC.readState(a) : null; return a ? { hp: Number(a.system.props.current_hp), max: Number(a.system.props.max_hp), phase: s?.phase ?? null, cycle: s?.cycle ?? null } : null; } catch (e) { return { err: String(e) }; } };
const tornOf = (a) => a?.effects?.find?.((e) => e?.flags?.[NS]?.soulTorn === true) ?? null;
const fragRow = (c) => ({ tok: c.tokenDoc?.id, who: label(c), owner: ownerOf(c), hp: hpOf(c), max: maxOf(c), perm: permOf(c), tr: c.turnsRemaining });
const pcActor = (n) => { try { return SC.actor(n); } catch { return null; } };
const pcRow = (n) => { const a = pcActor(n); if (!a) return null; const t = tornOf(a)?.flags?.[NS] ?? null; const p = a.system.props;
  return { hp: Number(p.current_hp), max: Number(p.max_hp), stolen: t?.soulStolen ?? 0, servant: !!a.effects?.find?.((e) => e?.flags?.[NS]?.noxServant) }; };
const nidRow = () => { const n = nidC(); if (!n) return null; const a = actOf(n); return { hp: hpOf(n), mp: Number(a.system.props.current_mp), tr: n.turnsRemaining, tpr: n.turnsPerRound }; };
const board = (why) => { const c = dcom(); return { why, t: ts(), round: c?.round ?? null, state: SC.state(), cyc: cyc(), tag: tagOf(), core: coreSt(), nid: nidRow(),
  frags: frags().map(fragRow), pcs: Object.fromEntries(PCS.map((p) => [p, pcRow(p)])) }; };
let T = null; // the target PC
const tFrags = () => (T ? frags().filter((c) => ownerOf(c) === T && hpOf(c) > 0) : []);
const tPerm = () => tFrags().find(permOf) ?? null;
const P = (k) => (R.pr ? R.pr + k : null);

const logs = SC.captureLogs(["errors", { st: /\(soul-tithe\)|strikeFragment|recovers to full|Servant|binds|stays-down|Zero Trigger|returns \(cycle|falls \(|raised|destroyed|locked|spawned|remnant/i, fsm: /^\[BD\] (ROUND_END|ROUND_START)/ }], { limit: 20000 });
const picks = await SC.recordPicks({});
const acts = SC.recordActs({ attribute: (cur) => ({ who: label(cur) }) });

let curScripts = []; const origSet = SM.setScripts;
SM.setScripts = function (d) { curScripts = Array.isArray(d) ? d.filter(Boolean) : []; return origSet.call(this, d); };
const addScripts = (extra) => { curScripts = [...curScripts, ...extra]; origSet.call(SM, curScripts); };
const directive = (name, o) => ({ match: { name, uuid: null }, skill: o.skill ?? "scripted", targets: o.targets ?? "enemy", force: null, once: false, create: false, guard: !!o.guard, cover: false, attack: false, attackMode: null, free: false, _tag: o.tag });
const guardAll = (tag) => { if (curScripts.some((d) => d._tag === tag)) return; addScripts(PCS.map((nm) => directive(nm, { guard: true, skill: "guard", tag }))); };

const conOrig = {};
for (const k of ["log", "info", "debug"]) { conOrig[k] = console[k]; console[k] = function (...a) {
  try { const txt = a.map((x) => (typeof x === "string" ? x : "")).join(" ");
    if (/round_start → soul-tithe\.onRoundStart/.test(txt)) {
      const tg = tagOf(), round = dcom()?.round ?? null;
      if (tg && tg.cycle >= 2) { if (!R.pr && tg.cycle === 2) R.pr = round; guardAll("guard3"); }
      R.rs.push({ t: ts(), round, tag: tg, pre: board("onRoundStart entry") });
    } else if (/Army of the Damned: \d+ raised/.test(txt)) { const rec = R.rs.at(-1); if (rec && !rec.post) { rec.post = board("raised line"); rec.line = txt.slice(0, 200); } }
    else if (T && /Nox Servant/.test(txt) && txt.includes(T)) { const rec = { t: ts(), line: txt.slice(0, 200), at: board("Nox Servant line") }; R.binds.push(rec); realLater(() => { rec.late = board("Nox Servant +3 s"); }, 3000); }
  } catch {}
  return conOrig[k].apply(this, a); }; }

const setF = async (c, hp, max) => { await actOf(c).update({ "system.props.max_hp": max, "system.props.current_hp": hp }, { fuHpFloorBypass: true }); };
const setMp = async (v) => { const a = actOf(nidC()); const was = Number(a.system.props.current_mp); await a.update({ "system.props.current_mp": v }); return { was, now: Number(a.system.props.current_mp) }; };
const setHp = (n, v) => pcActor(n)?.update({ "system.props.current_hp": v }, { fuHpFloorBypass: true });
const mx = (n) => Number(pcActor(n)?.system?.props?.max_hp);
const write = async (what, fn) => { const rec = { t: ts(), round: dcom()?.round ?? null, what, before: board("write before") }; R.writes.push(rec); try { await fn(); } catch (e) { rec.err = String(e); } rec.after = board("write after"); return rec; };

SC.atBarrier("nid-declare", async (ctx) => {
  const n = nidC(); const idx = n ? n.turnsPerRound - n.turnsRemaining + 1 : null; const tg = tagOf(); const round = ctx.round;
  const rec = { t: ts(), round, cyc: cyc(), tag: !!tg, idx, mp: nidRow()?.mp, tperm: tPerm() && fragRow(tPerm()) }; R.declares.push(rec);
  try {
    if (tg && tg.cycle === 2 && R.pr && round >= R.pr && round <= P(2) && Number(nidRow()?.mp) < 100) rec.mpWrite = await setMp(150);
    if (tg && tg.cycle === 2 && round === P(3) && !R.devours.length && tPerm()) {
      const a = { t: ts(), round, idx, mp: await setMp(50) }; (R.sdArr = R.sdArr ?? []).push(a);
      const c = tPerm(); if (c && hpOf(c) > 140) { a.hpWrite = { from: hpOf(c), max: maxOf(c) }; await setF(c, 140, maxOf(c)); }
      a.pre = board("sd pre");
    }
    if (tg && tg.cycle >= 3) rec.mpWrite = await setMp(400);
  } catch (e) { err(`barrier r${round} i${idx}`, e); }
  return null;
}, { caster: NID, repeat: true, when: () => true, optional: true });

const B = await SC.startBattle({ enemies: [NID], conflictEvent: "soul-tithe", guests: false, maxRounds: 15, expectedRounds: 15, seed: 11 });
await SC.until(() => B.finished || !!dcom(), 240000, { label: "dCombat" });
const dcx = dcom();
const killDragon = (why) => { const n = nidC(); const rec = { t: ts(), why, round: dcx.round, cyc: cyc(), before: board("kill before") }; R.kills.push(rec);
  actOf(n).update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true }).then(() => { rec.landedAt = ts(); realLater(() => { rec.late = board("kill +3 s"); }, 3000); }, (e) => { rec.err = String(e); }); };
const killed = {}; const once = {};
const origNext = dcx.nextTurn;
dcx.nextTurn = function (...args) {
  const acted = this.current; const round = this.round; const n = nidC();
  const tpBefore = tPerm() ? fragRow(tPerm()) : null;
  const res = origNext.apply(this, args);
  try {
    R.turns.push({ t: ts(), round, who: label(acted) });
    if (acted && acted === n) {
      const b = board(`after N r${round}`); R.dturns.push({ round, b });
      const lastAct = (acts.acts ?? []).filter((x) => /Nidhogg/.test(String(x.performer ?? ""))).at(-1);
      const tpNow = tPerm() ? fragRow(tPerm()) : null;
      if (lastAct && /Soul Strike/.test(lastAct.skill ?? "")) R.strikes.push({ t: ts(), round, skill: lastAct.skill, targets: lastAct.targets, tpBefore, tpNow, b });
      if (lastAct && /Soul Devour/.test(lastAct.skill ?? "")) { const r = { t: ts(), round, skill: lastAct.skill, targets: lastAct.targets, tpBefore, tpNow, b }; R.devours.push(r); realLater(() => { r.late = board("devour +2 s"); }, 2000); }
      // b2: overflow right after his LAST turn of pr+2 (nothing of his can strike it after this)
      if (tagOf()?.cycle === 2 && round === P(2) && n.turnsRemaining === 0 && !once.b2) { const c = tPerm(); if (c) { once.b2 = true; const m = maxOf(c); write(`b2: ${T}'s permanent HP -> ${m + 25} (Max ${m})`, () => setF(c, m + 25, m)).then((w) => { R.b2Write = w; }); } }
    }
    // keep the other PCs standing in phase 3 (run 1: all four became Servants -> Dragon King's Ascension ended the fight)
    if (R.pr && round >= R.pr) for (const p of PCS) { if (p === T) continue; const r = pcRow(p); if (r && !r.servant && r.hp > 0 && r.hp < r.max) { R.topups = (R.topups ?? 0) + 1; setHp(p, r.max); } }
    const tg = tagOf();
    if (acted && acted.side === "party" && !isFrag(acted) && n) {
      const cy = cyc(), core = coreSt();
      if (cy === 0 && core?.phase === "active" && n.turnsRemaining <= n.turnsPerRound - 2 && !killed[0]) { killed[0] = true; killDragon("phase 1: after his 2nd turn"); }
      if (cy === 1 && core?.phase === "active" && n.turnsRemaining <= n.turnsPerRound - 2 && !killed[1]) { killed[1] = true; killDragon("phase 2: after his 2nd turn"); }
      // a: T falls while holding an ORDINARY fragment (pr, first party turn end after the raise)
      if (tg?.cycle === 2 && round === R.pr && !once.a) {
        const cand = ["Blanche", ...PCS.filter((p) => p !== "Blanche")].find((p) => { const r = pcRow(p); return r && r.hp > 0 && !r.servant && frags().some((c) => ownerOf(c) === p && hpOf(c) > 0 && !permOf(c)); });
        if (cand) { once.a = true; T = cand; const f = frags().find((c) => ownerOf(c) === T && hpOf(c) > 0); R.aPre = { t: ts(), round, T, frag: fragRow(f), owner: pcRow(T) }; write(`a: ${T} HP -> 0 (holds an ordinary fragment)`, () => setHp(T, 0)).then((w) => { R.aWrite = w; }); }
      }
      // b1 fallback: no strike on T's permanent by his last turn of pr+1
      if (tg?.cycle === 2 && round === P(1) && n.turnsRemaining === 0 && !once.b1 && !R.strikes.some((s) => s.tpBefore && s.tpNow && s.tpNow.hp < s.tpBefore.hp)) {
        const c = tPerm(); if (c) { once.b1 = true; R.b1Fallback = true; const h = Math.floor(hpOf(c) / 2); write(`b1 FALLBACK: ${T}'s permanent HP -> ${h}`, () => setF(c, h, maxOf(c))).then((w) => { R.b1Write = w; }); }
      }
      if (cy === 2 && core?.phase === "active" && round === P(4) && n.turnsRemaining <= n.turnsPerRound - 1 && !killed[2]) { killed[2] = true; killDragon("phase 3: after his 1st turn of pr+4"); }
      // b3: Crystal Round after the phase-3 fall
      if (core?.phase === "exposed" && cy === 2 && R.pr && round > P(3) && !once.b3) {
        const c = tPerm(); if (c) { once.b3 = true; const h = hpOf(c), m = maxOf(c);
          if (h < m) R.b3 = { natural: true, t: ts(), round, frag: fragRow(c) };
          else { const v = Math.floor(m / 2); R.b3 = { natural: false, t: ts(), round }; write(`b3: ${T}'s permanent HP -> ${v} in the Crystal Round`, () => setF(c, v, m)).then((w) => { R.b3.write = w; R.b3.frag = fragRow(c); }); } }
      }
    }
    const core = coreSt();
    if (core?.phase === "exposed" && core.hp < core.max) { const a = BC.bossCycleDebug.coreOf(dir())?.actorDoc; a?.update({ "system.props.current_hp": core.max }).catch((e) => err("core top-up", e)); }
    const anyLeft = this.combatants.some((c) => c.turnsRemaining > 0 && !c.isDefeatedLive?.() && hpOf(c) > 0);
    if (!anyLeft) doEnd(round);
  } catch (e) { err("nextTurn wrap", e); }
  return res;
};
function doEnd(round) {
  const key = `r${round}`; if (R.ends[key]) return;
  const rec = R.ends[key] = { t: ts(), round, before: board(`end r${round} before writes`) };
  (async () => { try {
    const others = PCS.filter((p) => p !== T && !pcRow(p)?.servant && pcRow(p)?.hp > 0);
    await Promise.all(others.map((p) => setHp(p, mx(p)))); rec.fullWrites = others;
    const na = actOf(nidC()); if (na && Number(na.system.props.current_hp) > 0 && Number(na.system.props.current_hp) < 0.5 * Number(na.system.props.max_hp)) { rec.nidTop = Number(na.system.props.current_hp); await na.update({ "system.props.current_hp": Number(na.system.props.max_hp) }); }
    rec.after = board(`end r${round} after writes`);
  } catch (e) { rec.err = String(e?.stack ?? e).slice(0, 300); } })();
}
let lastRoundBoard = 0;
const pollId = realInterval(() => {
  try { const st = SC.state(), c = dcom(); if (!c) return; const round = c.round;
    if (round > lastRoundBoard && (st === "TURN_START" || st === "DECLARE")) { lastRoundBoard = round; R.boards[round] = board("first TURN_START"); }
    if (T && !R.bind && pcRow(T)?.servant) { R.bind = { t: ts(), at: board("servant flag seen") }; realLater(() => { R.bind.late = board("servant +2 s"); }, 2000); }
  } catch (e) { err("poll", e); }
}, 15);

const doneCond = () => B.finished || dcom()?.ended || (R.pr && R.boards[R.pr + 7]) || (dcom()?.round ?? 0) > 14;
try { await SC.until(doneCond, 20 * 60000, { label: "pr+7 start", quiet: true }); } catch (e) { SC.note("runCap", String(e?.message ?? e)); }
await SC.realSleep?.(2500);
R.final = board("final");
clearInterval(pollId);
try { delete dcx.nextTurn; } catch {}
for (const k of Object.keys(conOrig)) console[k] = conOrig[k];
SM.setScripts = origSet;
R.T = T;
R.st = logs.lines("st").filter((l) => !/Custom System Builder|condition_formula|ActionReader/.test(String(l.s))).map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.fsmL = logs.lines("fsm").map((l) => ({ t: l.t, s: String(l.s).slice(0, 120) }));
R.errLines = logs.lines("errors").map((l) => ({ t: l.t, s: String(l.s).slice(0, 260) }));
R.picks = (picks.actions?.() ?? []).filter((p) => /Nidhogg/.test(p.cur ?? "")).map((p) => ({ t: p.t, round: p.round, chosen: p.chosen, pool: p.pool }));
R.acts = (acts.acts ?? []).map((a) => ({ t: a.t, round: a.round, who: a.who, skill: a.skill, targets: a.targets }));
SC.note("R", J(R));

// ══ asserts ══
const stIn = (t0, t1, rx) => R.st.filter((l) => l.t >= t0 && l.t <= t1 && rx.test(l.s));
const tRow = (b) => (b?.frags ?? []).filter((f) => f.owner === T && f.hp > 0);
await SC.section("a binding on a PC holding an ORDINARY fragment", async () => {
  const pre = R.aPre, post = R.bind?.late;
  SC.pre("a phase 3 (cycle 2, tag on), T holds one ordinary standing fragment before the fall", !!pre && pre.frag && !pre.frag.perm && R.aWrite?.before?.cyc === 2 && !!R.aWrite?.before?.tag, { pre, cyc: R.aWrite?.before?.cyc });
  const f1 = tRow(post), o1 = post?.pcs?.[T];
  SC.expect("a T bound: Servant, owner Max 1 / HP 1", [o1?.servant, o1?.max, o1?.hp], "eq", [true, 1, 1], { evidence: { o1, bindAt: R.bind?.at?.pcs?.[T], lines: stIn(pre?.t ?? 0, (post?.t ?? 0) + 1, new RegExp(T ?? "^$")).map((l) => l.s) } });
  SC.expect("a SAME fragment token, now permanent, Max = held + (owner Max - 1)", [f1.length, f1[0]?.tok, f1[0]?.perm, f1[0]?.max], "eq", [1, pre?.frag?.tok, true, (pre?.frag?.max ?? 0) + (pre?.owner?.max ?? 0) - 1], { evidence: { preFrag: pre?.frag, preOwner: pre?.owner, f1 } });
  SC.info("a fragment HP after the mark (expect held HP + rest)", { hp: f1[0]?.hp, preHp: pre?.frag?.hp, rest: (pre?.owner?.max ?? 0) - 1 });
});
await SC.section("b1 struck permanent recovers at the next round end", async () => {
  const rx = new RegExp(`strikeFragment: ${T} \\[SIM\\]'s Soul Fragment (\\d+) -> (\\d+)`);
  const tokAt = (t) => { const b = Object.values(R.boards).filter((x) => x.t <= t).at(-1); return tRow(b).find((f) => f.perm) ?? null; };
  const strikes = R.st.filter((l) => rx.test(l.s)).map((l) => { const m = rx.exec(l.s); const nb = Object.values(R.boards).find((x) => x.t > l.t); const f0 = tokAt(l.t);
    const f = (nb?.frags ?? []).find((x) => x.tok === f0?.tok); const wr = R.writes.filter((w) => w.t > l.t && w.t < (nb?.t ?? 0)).map((w) => w.what);
    return { t: l.t, from: +m[1], to: +m[2], tok: f0?.tok, max: f0?.max, nextRound: nb?.round, next: f && { hp: f.hp, max: f.max }, writesBetween: wr, recLine: stIn(l.t, nb?.t ?? 0, /recovers to full/).map((x) => x.s) }; });
  SC.info("b1 every real Soul Strike on T's permanent fragment", strikes);
  const clean = strikes.filter((x) => x.to < (x.max ?? 0) && !x.writesBetween.length);
  SC.pre("b1 at least one REAL Soul Strike left T's permanent below Max, no write before the next round", clean.length > 0, strikes);
  SC.expect("b1 each: next round's first board has the same token at full HP", clean.map((x) => x.next?.hp === x.max), "eq", clean.map(() => true), { evidence: clean });
});
await SC.section("b2 overflow is not trimmed", async () => {
  const w = R.b2Write; const f0 = tRow(w?.after)[0];
  SC.pre("b2 T's permanent written above Max after his last turn", !!f0 && f0.hp > f0.max, f0);
  const nb = R.boards[(w?.round ?? -9) + 1]; const f = (nb?.frags ?? []).find((x) => x.tok === f0?.tok);
  SC.expect("b2 next round's first board: HP still above Max (same value)", [f?.hp, f?.max], "eq", [f0?.hp, f0?.max], { evidence: { f } });
});
await SC.section("c devoured Servant fragment returns at the round end, full", async () => {
  // run 2: the act recorder appends after nextTurn, so R.devours (read in nextTurn) stayed empty; read the acts + the destroy line instead
  const da = R.acts.find((a) => a.who === "N" && /Soul Devour/.test(a.skill ?? "") && (a.targets ?? []).some((x) => String(x).startsWith(`${T} [SIM]'s Soul Fragment`))) ?? null;
  const dl = da ? R.st.find((l) => l.t >= da.t - 1 && new RegExp(`${T} \\[SIM\\]'s Soul Fragment destroyed \\(max_only\\)`).test(l.s)) : null;
  const d = da && dl ? { round: da.round, t: dl.t, targets: da.targets, line: dl.s, late: Object.values(R.boards).filter((b) => b.t <= dl.t).at(-1) } : null;
  SC.pre("c a real Soul Devour took T's permanent fragment (destroyed max_only line)", !!d, { da, line: dl?.s });
  const nb = R.boards[(d?.round ?? -9) + 1]; const f = tRow(nb); const o = nb?.pcs?.[T];
  SC.info("c devour", d && { round: d.round, line: d.line });
  SC.expect("c next round's first board: T 1/1 Servant, one permanent fragment at full HP", [o?.servant, o?.max, o?.hp, f.length, f[0]?.perm, f[0]?.hp === f[0]?.max && f[0]?.max > 1], "eq", [true, 1, 1, 1, true, true], { evidence: { o, f, lines: stIn(d?.t ?? 0, nb?.t ?? 0, new RegExp(T ?? "^$")).map((l) => l.s) } });
});
await SC.section("b3 no recovery during a Crystal Round", async () => {
  const b3 = R.b3; const f0 = b3?.frag;
  SC.pre("b3 T's permanent below Max during the Crystal Round", !!f0 && f0.hp < f0.max, b3);
  const rr = Object.keys(R.boards).map(Number).filter((r) => r > (b3?.round ?? 99) && R.boards[r]?.core?.phase === "active").sort((a, b) => a - b);
  const ret = rr[0]; SC.pre("b3 he returned after that Crystal Round (a later active round was boarded)", Number.isFinite(ret), { rr }); const fR = (R.boards[ret]?.frags ?? []).find((x) => x.tok === f0?.tok); const fN = (R.boards[ret + 1]?.frags ?? []).find((x) => x.tok === f0?.tok);
  SC.expect("b3 return round's first board: HP unchanged (no recovery through the Crystal Round)", fR?.hp, "eq", f0?.hp, { evidence: { ret, fR, core: R.boards[ret]?.core } });
  SC.expect("b3 the round after: full (first round end after the return)", [fN?.hp, fN?.max], "eq", [f0?.max, f0?.max], { evidence: { fN } });
});
SC.info("Z boards per round", Object.fromEntries(Object.entries(R.boards).map(([r, b]) => [r, { cyc: b.cyc, tag: !!b.tag, core: b.core?.phase, nid: b.nid, frags: b.frags.map((f) => `${f.who}:${f.hp}/${f.max}${f.perm ? "P" : ""}`), pcs: Object.entries(b.pcs).map(([k, v]) => `${k}:${v?.hp}/${v?.max}${v?.servant ? "S" : ""}`) }])));
SC.info("Z writes", R.writes.map((w) => ({ t: w.t, round: w.round, what: w.what, err: w.err })));
return await SC.end();
