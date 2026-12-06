// take_turn_next end to end (2026-12-06, tools/handoffs/take-turn-next-fix2-2026-12-06.md).
//   cd tools/fvtt-playwright && FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-ttn --port 30198 \
//     --canvas off --time-warp 20 [--code HEAD for the OLD engine] --eval ../snapshot-runner/checks/take-turn-next-e2e.js --dump <out.json>
// snap-ttn = build-snapshot --profile leak --snapshot snap-ttn (every actor: Zarg's Dance kit, Geist, Living Shadow).
//
// P1 drives Zarg's REAL Ouroboros Dance item through the real Dance free action (rows 1/2 of "Dance", turn_start /
// turn_end, ask mode, auto-accepted by the sim). SimMode.scriptFor is replaced for the run, so EVERY declaration is
// scripted: every main turn is Guard (one Guard = one turn, so the Guard sequence IS the turn order), every Dance
// frame of Zarg is either the probe's Ouroboros Dance or a Lion Dance filler. The brain never chooses a dance; an
// Ouroboros Dance the probe did not order is counted and fails the run (the confound of the last probe).
// P2 lets Geist cast the real Living Shadow and reads the turn order after it.
// Every probe records the PRECONDITION it read at that instant; a probe whose precondition never held FAILS (not skipped).
const NS = "fabula-ultima-companion";
const BD = `/modules/${NS}/scripts/battle-director`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { env: {}, steps: {}, fails: [], errors: [], p1: {}, p2: {}, logs: {}, acts: {}, toasts: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const sim = FUCompanion.api.experimental.sim;
const SE = await import(`${BD}/skill-effects.js`);
const { SimMode } = await import(`${BD}/sim/sim-mode.js`);
const { freeActions } = await import(`${BD}/free-actions.js`);
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const dirOf = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();

// ---- which code is this? (the NEW boot logged module 1.0.517 last time)
try {
  const se = await (await fetch(`${BD}/skill-effects.js`, { cache: "no-store" })).text();
  const dcs = await (await fetch(`${BD}/director-combat.js`, { cache: "no-store" })).text();
  out.env = {
    moduleVersionReported: game.modules.get(NS)?.version,
    runnerCfgCode: window.__RUNNER_CFG?.code ?? null,
    apiStatus: await (await fetch("/api/status", { cache: "no-store" })).json(),
    servedSkillEffectsHas_alreadyNext: se.includes('"already-next"'),
    servedSkillEffectsHas_takeTurnNextRefusal: se.includes("takeTurnNextRefusal"),
    servedDirectorCombatHas_lastActedRound: dcs.includes("lastActedRound"),
    loadedExport_takeTurnNextRefusal: typeof SE.takeTurnNextRefusal,
  };
} catch (e) { out.errors.push("env: " + e); }

// ---- console + toast capture (the engine logs through console.log("[BD]", ...))
const LOG = []; let onLine = null;
const LINE_RE = /take_turn_next|nextTurn:|skill-effects\.summon: row|Round advanced/;
const origLog = console.log;
console.log = function (...a) {
  try {
    if (a[0] === "[BD]") {
      const s = a.slice(1).map((x) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ");
      if (LINE_RE.test(s)) { const dc = dirOf()?.dCombat; const e = { r: dc?.round, s: s.slice(0, 260) }; LOG.push(e); try { onLine?.(s, dc, e); } catch (x) { out.errors.push("onLine: " + x); } }
    }
  } catch { /* never break logging */ }
  return origLog.apply(this, a);
};
const notes = ui.notifications;
const origInfo = notes.info.bind(notes), origWarn = notes.warn.bind(notes);
notes.info = (m, ...r) => { if (/take turn next/i.test(String(m))) out.toasts.push(String(m)); return origInfo(m, ...r); };
notes.warn = (m, ...r) => { if (/take turn next/i.test(String(m))) out.toasts.push(String(m)); return origWarn(m, ...r); };

// keepAEs: Zarg keeps his "Dance" AE, so the turn_start Dance row (condition AE_COUNT_DANCE > 0, read before row 0
// re-applies it) can offer a free dance on round 1. A dance removes the Dance token, so after a dance only the
// turn_end row (row 0 re-applied it at turn start) offers the next one: one Dance frame per round after round 1.
const lean = async (n, keepAEs = []) => { const d = game.actors.getName(n).toObject(); delete d._id; d.name = n + " Lean"; d.effects = (d.effects ?? []).filter((e) => keepAEs.includes(e.name)); d.system.props.current_hp = d.system.props.max_hp; d.system.props.current_mp = d.system.props.max_mp ?? 60; return Actor.create(d); };
const vd = game.actors.getName("Imp").toObject(); delete vd._id; vd.name = "Bag"; vd.items = []; vd.effects = []; vd.system.props.action_pattern_table = {};
Object.assign(vd.system.props, { max_hp: 99999, current_hp: 99999 });
const bag = await Actor.create(vd);
const snapC = (c, dc) => c ? { name: strip(c.name), perRound: c.turnsPerRound, left: c.turnsRemaining, lastActedRound: c.lastActedRound, current: dc?.currentCombatantId === c.id, defeated: !!c.isDefeatedLive?.() } : null;
const actorOf = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const mpOf = (c) => Number(actorOf(c)?.system?.props?.current_mp ?? NaN);
const aes = (c) => [...(actorOf(c)?.effects ?? [])].map((e) => e.name).sort();
const grantOf = (c) => c ? (freeActions.get?.(c.actorId) ?? freeActions.get?.(actorOf(c)?.id) ?? null) : null;

// Replace SimMode.scriptFor for one fight. decide(c, grant, dc) returns a directive body or null (brain).
// Each returned directive gets a UNIQUE skill string (trailing spaces; the item lookup trims) so the sim's
// per-round "same declaration twice = bounce" guard never steals a frame; a hard cap stops a real bounce loop.
async function fight(tag, party, enemies, decide, onAct, maxRounds) {
  const acts = []; const calls = new Map(); let serial = 0;
  const orig = SimMode.scriptFor;
  SimMode.scriptFor = function ({ name, uuid } = {}) {
    try {
      const dc = dirOf()?.dCombat; if (!dc) return null;
      const want = strip(name).toLowerCase();
      const c = dc.combatants.find((x) => (uuid && x.actorUuid === uuid) || strip(x.name).toLowerCase() === want); if (!c) return null;
      const grant = grantOf(c);
      const key = `${dc.round}:${c.id}:${grant ? "free" : "main"}:${dc.turn ?? ""}`;
      const n = (calls.get(key) ?? 0) + 1; calls.set(key, n);
      if (n > 6) { out.errors.push(`${tag}: directive cap hit for ${key}`); return null; }
      const body = decide(c, grant, dc);
      if (!body) return null;
      serial++;
      return { match: { name, uuid }, targets: "self", force: null, once: false, ...body, skill: String(body.skill ?? "Guard") + " ".repeat(serial) };
    } catch (e) { out.errors.push(`${tag} scriptFor: ${String(e?.stack ?? e).slice(0, 300)}`); return null; }
  };
  const h = Hooks.on("fu-director-action", (a) => {
    const dc = dirOf()?.dCombat;
    const e = { i: acts.length, who: strip(a.actorName), kind: a.actionKind, name: String(a.actionName ?? "").trim(), round: dc?.round, targets: (a.targetNames ?? []).map(strip) };
    acts.push(e);
    try { Promise.resolve(onAct?.(e, dc, acts)).catch((x) => out.errors.push(tag + " onAct: " + String(x?.stack ?? x).slice(0, 300))); } catch (x) { out.errors.push(tag + " onAct sync: " + x); }
  });
  try {
    await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 0, pace: "fast", party: party.map((a) => a.uuid), enemies, maxRounds,
      scripts: [{ caster: bag.uuid, skill: "Guard", guard: true }] }), wait(40000000).then(() => { throw new Error("TIMEOUT " + tag); })]);
  } catch (e) { out.errors.push(tag + ": " + String(e?.stack ?? e).slice(0, 400)); }
  Hooks.off("fu-director-action", h);
  SimMode.scriptFor = orig;
  out.acts[tag] = acts.map((a) => `${a.round}:${a.who}:${a.kind}:${a.name}${a.targets.length ? " -> " + a.targets.join("+") : ""}`);
  await wait(1500);
  return acts;
}
const guardsIn = (acts, r) => acts.filter((a) => a.round === r && a.name === "Guard");

// =====================================================================================================
// P1: Zarg's Ouroboros Dance, scripted frame by frame
// =====================================================================================================
const zarg = await lean("Zarg", ["Dance"]), hina = await lean("Hina"), blanche = await lean("Blanche");
const ZN = "Zarg Lean", HN = "Hina Lean", BN = "Blanche Lean";
const acted = {};                         // round -> Set(names), from the engine's own "nextTurn: X acted" lines
const P1 = out.p1; P1.probes = {}; P1.frames = []; P1.unscriptedOuroboros = 0; P1.scriptedOuroboros = 0;
const pending = ["b", "a", "c", "d", "e"];
let live = null;                          // the probe whose Ouroboros is in flight
let koName = null, koRound = null, revived = false, revivedRound = null;
let P1acts_live = [];
let delayAe = null;                       // a Delayed status on Zarg (speed phase), so allies act BEFORE him (probe d)
onLine = (s, dc, e) => {
  const m = /nextTurn: (.+?) acted/.exec(s);
  if (m) (acted[e.r] ??= new Set()).add(strip(m[1]));
  if (live && /take_turn_next|FORCED|FOLLOW-UP/.test(s)) (live.lines ??= []).push(s.slice(0, 200));
};
const hasActed = (dc, c) => !!acted[dc.round]?.has(strip(c.name));
const zcOf = (dc) => dc.combatants.find((c) => strip(c.name) === ZN);
const byName = (dc, n) => dc.combatants.find((c) => strip(c.name) === n);
const allyPref = (list) => list.find((c) => strip(c.name) === HN) ?? list[0] ?? null;
function pickProbe(dc, zc, frame) {
  const allies = dc.combatants.filter((c) => c.side === zc.side && c !== zc && !c.isDefeatedLive());
  const notActed = allies.filter((c) => !hasActed(dc, c) && c.turnsRemaining > 0 && dc.currentCombatantId !== c.id);
  const spent = allies.filter((c) => hasActed(dc, c) && !(c.turnsRemaining > 0));
  for (const id of pending) {
    if (id === "b" && frame === "turn_start" && notActed.length) return { id, target: allyPref(notActed), why: "ally has not acted, has a turn left, not current" };
    if (id === "a" && frame === "turn_end" && hasActed(dc, zc) && !(zc.turnsRemaining > 0)) return { id, target: zc, why: "Zarg acted this round, 0 left" };
    if (id === "c" && frame === "turn_end" && notActed.length) return { id, target: allyPref(notActed), why: "ally has not acted, has a turn left, not current" };
    if (id === "d" && frame === "turn_end" && spent.length) return { id, target: allyPref(spent), why: "ally acted this round, 0 left" };
    if (id === "e" && frame === "turn_end" && revived && revivedRound <= dc.round) {
      const x = byName(dc, koName);
      if (x && !x.isDefeatedLive() && !hasActed(dc, x)) return { id, target: x, why: "KO'd last round, revived this round, has not acted" };
    }
  }
  return null;
}
const P1acts = await fight("P1", [zarg, hina, blanche], [{ uuid: bag.uuid, quantity: 1 }], (c, grant, dc) => {
  if (!grant) return { guard: true };                                           // every main turn: Guard
  if (strip(c.name) !== ZN) return null;                                        // nobody else is scripted in a free frame
  const isDance = JSON.stringify(grant.allowedSkillRefs ?? "").toLowerCase().includes("dance") || /dance/i.test(grant.sourceLabel ?? "");
  if (!isDance) { P1.frames.push({ r: dc.round, frame: "other-free", label: grant.sourceLabel ?? null }); return null; }
  const zc = c;
  const frame = dc.currentCombatantId === zc.id ? "turn_start" : "turn_end";
  const pk = (live && !live.declared) ? null : pickProbe(dc, zc, frame);
  P1.frames.push({ r: dc.round, frame, probe: pk?.id ?? "filler", currentCombatantId: dc.currentCombatantId, pinnedAheadId: dc.pinnedAheadId ?? null });
  if (!pk) return { skill: "Lion Dance", targets: "self", free: true };
  pending.splice(pending.indexOf(pk.id), 1);
  const t = pk.target;
  live = {
    id: pk.id, frame, round: dc.round, target: strip(t.name), precondition: pk.why,
    // a turn_start dance comes BEFORE Zarg's own main action: that Guard is still his turn, not the next one
    skipOwnGuard: frame === "turn_start",
    pre: { target: snapC(t, dc), zarg: snapC(zc, dc), currentSide: dc.currentSide, currentCombatantId: dc.currentCombatantId,
      bagLeft: dc.combatants.find((x) => x.side !== zc.side)?.turnsRemaining, actedThisRound: [...(acted[dc.round] ?? [])],
      zargMp: mpOf(zc), zargAEs: aes(zc), zargGuardsThisRound: guardsIn(P1acts_live, dc.round).filter((a) => a.who === ZN).length },
  };
  P1.probes[pk.id] = live;
  return { skill: "Ouroboros Dance", targets: [t.tokenUuid ?? t.tokenDoc?.uuid], free: true };
}, async (e, dc, acts) => {
  P1acts_live = acts;
  if (e.who === ZN && /Ouroboros Dance/.test(e.name)) {
    if (live && !live.declared) { live.declared = { i: e.i, round: e.round, targets: e.targets }; P1.scriptedOuroboros++; }
    else P1.unscriptedOuroboros++;
    return;
  }
  // the first GUARD after the probe's Ouroboros = the next turn's actor
  if (live?.declared && !live.post && live.skipOwnGuard && e.name === "Guard" && e.who === ZN && e.i > live.declared.i) { live.skipOwnGuard = false; live.ownGuardSkipped = e.i; }
  else if (live?.declared && !live.post && e.name === "Guard" && e.i > live.declared.i) {
    const zc = zcOf(dc); const t = byName(dc, live.target);
    live.post = { nextGuard: e.who, nextGuardRound: e.round, zargMp: mpOf(zc), zargAEs: aes(zc), target: snapC(t, dc), zarg: snapC(zc, dc) };
    live.mpDelta = live.post.zargMp - live.pre.zargMp;
    live = null;
  }
  // d set-up: Zarg acts first in the party every round (initiative), so no ally has acted at his turn end. Once a-c
  // are done, give him the real Delayed status (speed phase: acts in the Delay phase, after everyone in Normal) from
  // the NEXT round (this round's phase is locked at his turn start). Removed once d has run.
  if (e.who === ZN && e.name === "Guard" && dc && !delayAe && pending.includes("d") && !pending.some((p) => p === "a" || p === "b" || p === "c")) {
    const [ae] = await actorOf(zcOf(dc)).createEmbeddedDocuments("ActiveEffect", [{ name: "Delayed", statuses: ["delayed"], img: "icons/svg/clockwork.svg" }]);
    delayAe = ae; P1.delay = { appliedRound: dc.round };
  }
  if (delayAe && !pending.includes("d") && !P1.delay.removedRound && dc) {
    P1.delay.removedRound = dc.round; try { await delayAe.delete(); } catch (x) { out.errors.push("delay remove: " + x); }
  }
  // F1b set-up: KO an ally (not Zarg) at Zarg's main turn once a-d are done; revive at Zarg's main turn next round
  if (e.who === ZN && e.name === "Guard" && dc) {
    if (!koName && !pending.some((p) => p !== "e")) {
      const x = byName(dc, BN) && !byName(dc, BN).isDefeatedLive() ? byName(dc, BN) : byName(dc, HN);
      koName = strip(x.name); koRound = dc.round;
      await actorOf(x).update({ "system.props.current_hp": 0 });
      P1.ko = { name: koName, round: koRound, after: snapC(x, dc) };
    } else if (koName && !revived && dc.round > koRound) {
      const x = byName(dc, koName);
      P1.reviveBefore = snapC(x, dc);
      revived = true; revivedRound = dc.round;
      await actorOf(x).update({ "system.props.current_hp": Number(actorOf(x).system.props.max_hp) || 50 });
      P1.reviveAfter = snapC(x, dc);
    }
  }
}, 8);
out.logs.P1 = LOG.splice(0).map((l) => `${l.r}| ${l.s}`);

// ---- P1 assertions
const A = P1acts;
const guardSeqRound = (r) => guardsIn(A, r).map((a) => a.who);
P1.guardOrder = {}; for (const r of [...new Set(A.map((a) => a.round))]) P1.guardOrder[r] = guardSeqRound(r);
ok("P1 no Ouroboros Dance the probe did not order (brain never danced it)", P1.unscriptedOuroboros === 0, { unscripted: P1.unscriptedOuroboros, scripted: P1.scriptedOuroboros });
const pr = P1.probes;
const ran = (id) => !!pr[id]?.declared && !!pr[id]?.post;
for (const id of ["a", "b", "c", "d", "e"]) ok(`P1.${id} ran (frame reached, precondition held, Ouroboros declared, next turn seen)`, ran(id), pr[id] ?? { pendingAtEnd: pending, frames: P1.frames.slice(0, 30) });
if (ran("a")) {
  const p = pr.a, zGuards = guardsIn(A, p.round).filter((x) => x.who === ZN).length;
  ok("P1.a precondition: Zarg already acted this round (engine line), 0 left, turn_end frame, not current",
    p.frame === "turn_end" && p.pre.actedThisRound.includes(ZN) && p.pre.zarg.left === 0 && !p.pre.zarg.current, p.pre);
  ok("P1.a self at turn_end -> refused (engine logged already-acted)", (p.lines ?? []).some((l) => /refused .*already-acted/.test(l)), p.lines);
  const zActed = LOGP1().filter((l) => l.startsWith(`${p.round}|`) && /nextTurn: Zarg Lean.* acted/.test(l)).length;
  ok("P1.a no second Zarg turn that round (1 Guard, 1 engine 'acted' line)", zGuards === 1 && zActed === 1, { zargGuardsInRound: zGuards, zargActedLines: zActed, guardOrder: P1.guardOrder[p.round] });
  ok("P1.a next turn is not Zarg and is on the side nextTurn chose", p.post.nextGuard !== ZN && (p.post.nextGuardRound > p.round || sideOf(p.post.nextGuard) === p.pre.currentSide), { next: p.post.nextGuard, nextRound: p.post.nextGuardRound, expectedSide: p.pre.currentSide });
}
if (ran("b")) {
  const p = pr.b;
  ok("P1.b precondition: target has not acted, has a turn, not current; turn_start frame (Zarg current)",
    p.frame === "turn_start" && !p.pre.actedThisRound.includes(p.target) && p.pre.target.left > 0 && !p.pre.target.current && p.pre.zarg.current, p.pre);
  ok("P1.b target is the very next turn (next Guard) and the engine took the FORCED path", p.post.nextGuard === p.target && (p.lines ?? []).some((l) => l.includes("FORCED next turn") && l.includes(p.target)) , { next: p.post.nextGuard, lines: p.lines, enemyHadTurnLeft: p.pre.bagLeft });
}
if (ran("c")) {
  const p = pr.c;
  ok("P1.c precondition: target has not acted, has a turn, not current; turn_end frame",
    p.frame === "turn_end" && !p.pre.actedThisRound.includes(p.target) && p.pre.target.left > 0 && !p.pre.target.current, p.pre);
  ok("P1.c target is the very next turn (next Guard)", p.post.nextGuard === p.target && p.post.nextGuardRound === p.round, { next: p.post.nextGuard, side: p.pre.currentSide, enemyHadTurnLeft: p.pre.bagLeft });
}
if (ran("d")) {
  const p = pr.d, tGuards = guardsIn(A, p.round).filter((x) => x.who === p.target).length;
  ok("P1.d precondition: ally acted this round (engine line), 0 left, turn_end frame",
    p.frame === "turn_end" && p.pre.actedThisRound.includes(p.target) && p.pre.target.left === 0, p.pre);
  ok("P1.d acted ally -> refused (engine logged already-acted)", (p.lines ?? []).some((l) => /refused .*already-acted/.test(l)), p.lines);
  ok("P1.d no second turn for that ally this round; next turn is on the side nextTurn chose", tGuards === 1 && !(p.post.nextGuard === p.target && p.post.nextGuardRound === p.round) && (p.post.nextGuardRound > p.round || sideOf(p.post.nextGuard) === p.pre.currentSide), { targetGuardsInRound: tGuards, next: p.post.nextGuard, nextRound: p.post.nextGuardRound, expectedSide: p.pre.currentSide, roundWrapped: p.post.nextGuardRound > p.round });
}
if (ran("e")) {
  const p = pr.e;
  ok("P1.e precondition: KO'd last round, revived this round, 1 per round / 0 left, has not acted (F1b shape)",
    P1.ko && P1.reviveBefore?.defeated === true && p.pre.target.defeated === false && p.pre.target.perRound >= 1 && p.pre.target.left === 0 && !p.pre.actedThisRound.includes(p.target), { ko: P1.ko, before: P1.reviveBefore, pre: p.pre });
  ok("P1.e revived ally is pulled: the very next turn", p.post.nextGuard === p.target && p.post.nextGuardRound === p.round, { next: p.post.nextGuard, lines: p.lines });
}
P1.cost = Object.fromEntries(Object.entries(pr).map(([k, p]) => [k, { target: p.target, refused: (p.lines ?? []).some((l) => /refused/.test(l)), mpBefore: p.pre?.zargMp, mpAfter: p.post?.zargMp, mpDelta: p.mpDelta, aesBefore: p.pre?.zargAEs, aesAfter: p.post?.zargAEs }]));
function sideOf(n) { return n === "Bag" ? "enemy" : "party"; }
function LOGP1() { return out.logs.P1 ?? []; }

// =====================================================================================================
// P2: Living Shadow (Geist)
// =====================================================================================================
const geist = game.actors.get("UYAabJiUZJ1uKers");   // ⭐️ Geist (activation 4), NOT "Geist (Overworld)"
ok("P2 precondition: ⭐️ Geist with Living Shadow, activation 4, exists in the snapshot", !!geist?.items?.getName("Living Shadow"), { name: geist?.name, activation: geist?.system?.props?.activation });
if (geist) {
  const P2 = out.p2; let cast = false; P2.shadowAtSummon = null;
  onLine = (s, dc) => {
    if (/row "lsh_summon" summoned/.test(s) && dc) {
      const sh = dc.combatants.find((c) => /Living Shadow/.test(c.name));
      P2.shadowAtSummon = { ...snapC(sh, dc), round: dc.round, isPhantasm: !!sh?.tokenDoc?.flags?.[NS]?.isPhantasm };
    }
  };
  const hina2 = await lean("Hina"), blanche2 = await lean("Blanche");
  const acts = await fight("P2", [hina2, blanche2], [{ uuid: geist.uuid, quantity: 1 }], (c, grant) => {
    if (grant) return null;
    if (/Geist/.test(c.name) && !cast) { cast = true; return { skill: "Living Shadow", targets: "self" }; }
    return { guard: true };
  }, null, 4);
  out.logs.P2 = LOG.splice(0).map((l) => `${l.r}| ${l.s}`);
  const gi = acts.findIndex((a) => /Geist/.test(a.who) && /Living Shadow/.test(a.name));
  ok("P2 Geist cast Living Shadow", gi >= 0, out.acts.P2.slice(0, 12));
  ok("P2 precondition: shadow state read right after the summon, before lsh_act", !!P2.shadowAtSummon, P2.shadowAtSummon);
  if (gi >= 0) {
    const castRound = acts[gi].round;
    const nxt = acts[gi + 1];
    P2.castRound = castRound; P2.afterCast = nxt ? `${nxt.round}:${nxt.who}:${nxt.name}` : null;
    ok("P2 the shadow acts right after Geist on the cast round", nxt && /Living Shadow/.test(nxt.who) && nxt.round === castRound, P2.afterCast);
    const R2 = castRound + 1;
    const inR2 = acts.filter((a) => a.round === R2);
    const geistTurns = inR2.map((a, i) => ({ a, i })).filter(({ a }) => /Geist/.test(a.who) && a.name === "Guard");
    const followed = geistTurns.map(({ i }) => inR2[i + 1] ? `${inR2[i + 1].who}:${inR2[i + 1].name}` : null);
    P2.round2 = { geistTurns: geistTurns.length, followedBy: followed, seq: inR2.map((a) => `${a.who}:${a.name}`) };
    ok("P2 precondition: Geist took 2+ turns in the round after the cast", geistTurns.length >= 2, P2.round2);
    ok("P2 the shadow acts right after EACH of Geist's turns that round", geistTurns.length >= 2 && followed.every((f) => f && /Living Shadow/.test(f)), P2.round2);
    P2.pullLines = out.logs.P2.filter((l) => /take_turn_next|FORCED/.test(l));
  }
}

console.log = origLog; notes.info = origInfo; notes.warn = origWarn;
out.verdict = out.fails.length === 0 && out.errors.length === 0 ? "PASS" : "FAIL";
return out;
