// ═════════ Core martial · GAME ONLY: one attack from its plan (attack-takeover-rules.js planTakeover), built from the approved
// moves' own beats. BB_PLAN (head.js) is the play's variant, a JSON plan:
//   { windup, windup2, strike, losers, takes }   a takeover        { interrupt: "crossfire" }      { impact: [moves], takes }
//   { solo: "hawkeye", take: "aim" }             a move that plays alone (also disarm, withstand: core-heroic)
//   windup "fleeting" (core-heroic) takes Counterattack's place: alone it plays whole; with a strike move, Counterattack's opening then that strike
const bbC = {};
const bbCtx = (k) => bbC[k] || (bbC[k] = { cfg: Object.fromEntries(SK[k].tune.map((t) => [t.k, t.v])) });
const bbBeats = (k, from = 0, to) => SK[k].beats.slice(from, to).map((b) => ({ name: k + " · " + b.name, run: () => b.run(bbCtx(k)) }));
const bbPicks = (k) => ((BB_PLAN && BB_PLAN.takes && BB_PLAN.takes[k]) || []);
// Hawkeye's snap shot as a wind-up: the eye, the reticle (no gate: the shot after it owns the moment)
const bbHawkWindup = { name: "hawkeye · eye", run: async () => { const C = bbCtx("hawkeye"); await SK.hawkeye.beats[0].run(C); const c = center(ORC); sfx("cursor", .4); reticle(c, { r0: 90 * ORC.s, r1: 22 * ORC.s, ms: tv(C, "ret") * .45, hold: 100 }); await wait(tv(C, "ret") * .45); sfx("key", .4); await wait(140); fdim(0, 260).catch(() => {}); } };
// the weapon's own shot, once, at every target (Hawkeye's free attack)
const bbPlainShot = { name: "shot", run: async () => { const a = WA(), L = foeList(), w = bbRanged(bbCtx("warning")), R = L.map((t) => moveCheck(t, () => ({ hit: true }))); let gate = false;
  await Promise.all(L.map(async (t, i) => { await wait(i * 110); const c = center(t); await bbShot(a, w, R[i].hit ? c : { x: c.x - 70, y: c.y - 50 }); if (!gate) { gate = true; markGate(); } bbLand(t, R[i], w, 0); })); slide(a, -face(a) * 12, 90, 0).then(() => slide(a, 0, 240, 0)).catch(() => {}); await wait(520); } };
// a losing move: its effect on everyone hit, nothing else
function bbImpactBeat(k, played) { return { name: k + " · impact only", run: async () => { const hit = foeList().filter((t) => moveCheck(t, () => ({ hit: true })).hit); if (!hit.length) return; const names = bbPicks(k);
  if (k === "bone") for (const n of names) bbBoneEffect(bbCtx("bone"), hit, Math.max(0, ["dazed", "weak", "mp"].indexOf(n)), 0, played);
  else if (k === "warning") for (const n of names) bbWarnEffect(bbCtx("warning"), hit, Math.max(0, ["shaken", "slow", "mp"].indexOf(n)), 0);
  else if (k === "breach") { const n = names[0] || "expose"; for (const t of hit) { const b = n === "expose" ? null : guardBreak(t, { shield: n === "shield", rgb: n === "shield" ? "190,208,232" : "214,190,150" }); if (b) setGuardBreak(b); else { impactRays(center(t), 12, 10, 130 * t.s, 420, BB_RED); ring(center(t), { rgb: BB_RED, r0: 60 * t.s, r1: 18 * t.s, ms: 600, sy: 1, w: 4, layer: "hit" }); } } sfx(n === "expose" ? "down1" : "crash", .5); }
  else return; await wait(760); } }; }
function setGuardBreak(b) { (async () => { await wait(180); b(); })().catch(() => {}); }
// Perfect Aim: the second option's effect follows the first
function bbExtra(k) { const n = bbPicks(k); return n.length > 1 ? [{ name: k + " · second option", run: async () => { const hit = bbCtx(k).hit || []; if (!hit.length) return; if (k === "bone") bbBoneEffect(bbCtx(k), hit, ["dazed", "weak", "mp"].indexOf(n[1]), 0); else bbWarnEffect(bbCtx(k), hit, ["shaken", "slow", "mp"].indexOf(n[1]), 0); await wait(700); } }] : []; }
function bbCompose(P) {
  if (!P) return [];
  if (P.solo) { const C = bbCtx(P.solo), t = SK[P.solo].tune.find((x) => x.k === "take"); if (t && P.take != null) C.cfg.take = P.take; return bbBeats(P.solo); }
  if (P.interrupt) return bbBeats(P.interrupt);
  if (P.impact) return P.impact.map((k) => bbImpactBeat(k, []));
  const out = [], W = P.windup, W2 = P.windup2, S = P.strike; let strike = [];
  if (W === "barrage" && S === "warning") { const x = bbExtra("warning"); bbC.warning = bbCtx("combo_bw"); return [...bbBeats("combo_bw"), ...x]; }
  if (S) { strike = bbBeats(S); if (W === "counter" || W === "fleeting") out.push(...bbBeats("counter", 0, 3)); else if (W === "hawkeye") out.push(bbHawkWindup); else if (W === "bladestorm") out.push({ name: "bladestorm · whirl", run: async () => { const C = bbCtx("bladestorm"); await bbStormWindup(C, tv(C, "turns"), tv(C, "gap"), tv(C, "size") / 100); } });
    else if (W === "barrage") out.push({ name: "barrage · ready", run: async () => { const C = bbCtx("barrage"); await bbBarrageWindup(C, tv(C, "ready"), tv(C, "readyMs")); } });
    const tail = [...bbExtra(S), ...(P.losers || []).filter((k) => ["bone", "warning", "breach"].includes(k)).map((k) => bbImpactBeat(k, S === "breach" ? ["stare"] : []))];
    const melee = ["bone", "breach", "tempest"].includes(S); if (tail.length) strike.splice(melee ? strike.length - 1 : strike.length, 0, ...tail);
    return [...out, ...strike]; }
  if (W === "counter" && W2 === "bladestorm") return [...bbBeats("counter", 0, 3), { name: "bladestorm · targets", run: async () => { const C = bbCtx("bladestorm"); C.L = foeList(); C.R = bbResults(C, C.L, true); } }, ...bbBeats("bladestorm", 1)];
  if (W === "hawkeye") { if (W2 === "barrage") return [bbHawkWindup, { name: "barrage · targets", run: async () => { const C = bbCtx("barrage"); C.L = foeList(); C.R = bbResults(C, C.L, true); } }, ...bbBeats("barrage", 1)]; return [bbHawkWindup, bbPlainShot]; }
  return W ? bbBeats(W) : [];
}
def("attack_plan", { boss: "combo", name: "Attack plan (game)", tag: "", tune: [], beats: bbCompose(BB_PLAN) });
