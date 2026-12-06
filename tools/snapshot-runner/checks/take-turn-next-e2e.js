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
// P3 (tools/handoffs/acted-this-round-design-2026-12-06.md G): at every P1 Dance frame, the Dance pick list for
// `IS_SOURCE == 0 && ACTED_THIS_ROUND == 0` (in-memory clone, no world write) vs takeTurnNextRefusal, on the GM
// survey and on a player-style compose (no dCombat global, baked list facts only); controls "" / TURNS_REMAINING;
// section D (unlinked plain-snapshot performer, IS_SOURCE). Handoff: tools/handoffs/acted-this-round-probe-2026-12-06.md.
// Post-data pass (tools/handoffs/acted-this-round-postdata-2026-12-06.md): P3's "new" formula is now the REAL stored
// target_eligibility on Zarg's Dance (no clone); P4 casts Hako's real Trailblaze Strike (stored tblaze_pick
// target_filter) in a real DirectorCombat through the real RESOLVE path (menu -> chain -> targeting -> take_turn_next);
// P5 = a seeded 2-turns-per-round ally with 1 used vs the stored Dance formula.
// Final pass (tools/handoffs/acted-this-round-final-2026-12-06.md): P4.c asserts the new "no eligible target" message on an
// empty menu-option pool (P4.a asserts its absence); P6 = a LIVE Ouroboros Dance with the STORED formula (legal pick resolves;
// a self pick at turn_end bounces at TARGET with no cost and the fight continues).
// TURNS_REMAINING pass (tools/handoffs/turns-remaining-gate-probe-2026-12-06.md): the stored gate is now "has an activation
// left" (Dance `IS_SOURCE == 0 && TURNS_REMAINING > 0`, Trailblaze row 4 `TURNS_REMAINING > 0`). The gate set is anchored on
// {allies with live turnsRemaining > 0, minus self}; takeTurnNextRefusal is deliberately LOOSER (null for the 0-turn Fairy and a
// revived ally) and is only RECORDED for those. P0 = stored strings; P6 adds the engine's own DECLARE bake (menuSpec captured at
// intentChannel.broadcastMenuOpen) at a turn_start and a turn_end Dance frame, and an all-allies-at-0 live cast (z).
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
const SNAP = await import(`${BD}/snapshot.js`);
const EA = await import(`${BD}/enemy-autopilot.js`);
const TS = await import(`${BD}/target-survey.js`);
const CA = await import(`${BD}/compose-action.js`);
const DCM = await import(`${BD}/director-combat.js`);
const TTR = await import(`${BD}/take-turn-next-rules.js`);
const strip = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
const dirOf = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();

// ---- P0: the STORED gate strings on the 5 real world documents (system AND _source), read before any fight
const F_NEW = "IS_SOURCE == 0 && TURNS_REMAINING > 0";        // Ouroboros Dance target_eligibility (stored, owner ruling 2026-12-06)
const TB_FILTER = "TURNS_REMAINING > 0";                       // Trailblaze Strike effect_table.4.target_filter (stored)
const F_ACTED = "IS_SOURCE == 0 && ACTED_THIS_ROUND == 0";     // the retired gate: in-memory clone only (one step)
{
  const te = (uuid) => { const it = fromUuidSync(uuid); return { uuid, name: it?.name ?? null, kind: "dance", sys: it?.system?.props?.target_eligibility ?? null, src: it?._source?.system?.props?.target_eligibility ?? null }; };
  const tf = (uuid) => { const it = fromUuidSync(uuid); const r = it?.system?.props?.effect_table?.["4"]; return { uuid, name: it?.name ?? null, kind: "trailblaze", label: r?.effect_label ?? null, sys: r?.target_filter ?? null, src: it?._source?.system?.props?.effect_table?.["4"]?.target_filter ?? null }; };
  out.p0 = { docs: [te("Actor.Z4CFy505cD3nzl1W.Item.bik5TL6rLy0NerM9"), te("Item.eAUaGhDdy3uogln7"), te("Actor.FhdBo2hgm9Psq2SY.Item.uLsbNu7EhDOFG5QH"),
    tf("Item.qAbN5stmggo316ku"), tf("Actor.srAH3OHOoK0tvFih.Item.cMU13sHZr80OGOnT")] };
  ok("P0 stored gate text on all 5 real docs (system AND _source): Ouroboros Dance x3 == \"IS_SOURCE == 0 && TURNS_REMAINING > 0\", Trailblaze Strike x2 row 4 (tblaze_pick) == \"TURNS_REMAINING > 0\"",
    out.p0.docs.length === 5 && out.p0.docs.every((d) => d.name && (d.kind === "dance" ? (d.name === "Ouroboros Dance" && d.sys === F_NEW && d.src === F_NEW) : (d.name === "Trailblaze Strike" && d.label === "tblaze_pick" && d.sys === TB_FILTER && d.src === TB_FILTER))), out.p0.docs);
}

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
    servedSnapshotBakes_actedThisRound: (await (await fetch(`${BD}/snapshot.js`, { cache: "no-store" })).text()).includes("actedThisRound: actedThisRound("),
    loadedExport_filterTargetEligibility: typeof CA.filterTargetEligibility,
    loadedExport_actedThisRound: typeof TTR.actedThisRound,
  };
} catch (e) { out.errors.push("env: " + e); }

// ---- console + toast capture (the engine logs through console.log("[BD]", ...))
const LOG = []; let onLine = null;
let p4Live = null;                         // P4: the Trailblaze activation in flight (full [BD] trace + every toast while set)
const LINE_RE = /take_turn_next|nextTurn:|skill-effects\.summon: row|Round advanced/;
const bdStr = (a) => a.slice(1).map((x) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ");
let p6Live = null;                         // P6: the live stored-formula Ouroboros probe in flight (same trace/toast capture)
const p4Trace = (lvl, s) => {
  if (p6Live && (p6Live.trace ??= []).length < 200) p6Live.trace.push(`${lvl}: ${s.slice(0, 300)}`);
  if (!p4Live) return; if (p4Live.menuAnswered && /STANDALONE_REACTION_WINDOW/.test(s)) p4Live.hintWindowClosed = true; if ((p4Live.trace ??= []).length < 160) p4Live.trace.push(`${lvl}: ${s.slice(0, 300)}`);
};
const origLog = console.log, origCWarn = console.warn, origCErr = console.error;
console.log = function (...a) {
  try {
    if (a[0] === "[BD]") {
      const s = bdStr(a);
      p4Trace("log", s);
      if (LINE_RE.test(s)) { const dc = dirOf()?.dCombat; const e = { r: dc?.round, s: s.slice(0, 260) }; LOG.push(e); try { onLine?.(s, dc, e); } catch (x) { out.errors.push("onLine: " + x); } }
    }
  } catch { /* never break logging */ }
  return origLog.apply(this, a);
};
console.warn = function (...a) { try { if (p4Live || p6Live) p4Trace("WARN", a[0] === "[BD]" ? bdStr(a) : bdStr(["", ...a])); } catch {} return origCWarn.apply(this, a); };
console.error = function (...a) { try { if (p4Live || p6Live) p4Trace("ERROR", a[0] === "[BD]" ? bdStr(a) : bdStr(["", ...a])); } catch {} return origCErr.apply(this, a); };
const notes = ui.notifications;
const origInfo = notes.info.bind(notes), origWarn = notes.warn.bind(notes), origErr = notes.error.bind(notes);
const p4Toast = (kind, m) => { if (p4Live) (p4Live.toasts ??= []).push(`${kind}: ${String(m).slice(0, 200)}`); if (p6Live) (p6Live.toasts ??= []).push(`${kind}: ${String(m).slice(0, 200)}`); };
notes.info = (m, ...r) => { if (/take turn next/i.test(String(m))) out.toasts.push(String(m)); p4Toast("info", m); return origInfo(m, ...r); };
notes.warn = (m, ...r) => { if (/take turn next/i.test(String(m))) out.toasts.push(String(m)); p4Toast("warn", m); return origWarn(m, ...r); };
notes.error = (m, ...r) => { p4Toast("error", m); return origErr(m, ...r); };

// keepAEs: Zarg keeps his "Dance" AE, so the turn_start Dance row (condition AE_COUNT_DANCE > 0, read before row 0
// re-applies it) can offer a free dance on round 1. A dance removes the Dance token, so after a dance only the
// turn_end row (row 0 re-applied it at turn start) offers the next one: one Dance frame per round after round 1.
const lean = async (n, keepAEs = [], src = null, edit = null) => { const d = (src ?? game.actors.getName(n)).toObject(); delete d._id; d.name = n + " Lean"; d.effects = (d.effects ?? []).filter((e) => keepAEs.includes(e.name)); if (keepAEs.includes("Dance") && !d.effects.some((e) => e.name === "Dance")) { d.effects.push({"changes":[],"description":"","disabled":false,"duration":{"combat":null,"rounds":null,"seconds":null,"startRound":null,"startTime":298800,"startTurn":null,"turns":null},"flags":{"custom-system-builder":{"isFromTemplate":false,"originalId":"EwZ0W720qBswq1Xr","originalParentId":"Z4CFy505cD3nzl1W","originalUuid":"Actor.Z4CFy505cD3nzl1W.ActiveEffect.EwZ0W720qBswq1Xr"},"fabula-ultima-companion":{"category":"Other","directorAppliedBy":{"appliedAtRound":1,"effectLabel":"dance_apply","reactorActorUuid":"Actor.Z4CFy505cD3nzl1W","reactorTokenUuid":"Scene.XHe8LfutYAkPuR5B.Token.IdnNTp4rQNh3X9lB","skillUuid":"Actor.Z4CFy505cD3nzl1W.Item.B5EA1iq4j0wYzpo5"},"directorPermanent":true},"statuscounter":{"config":{"multiplyEffect":true,"type":"default"},"value":1,"visible":false}},"img":"icons/svg/upgrade.svg","name":"Dance","origin":"Actor.Z4CFy505cD3nzl1W.Item.B5EA1iq4j0wYzpo5","sort":0,"statuses":[],"system":{"tags":["dance-token"]},"tint":"#ffffff","transfer":false,"type":"base"}); out.seededDance = true; } d.system.props.current_hp = d.system.props.max_hp; d.system.props.current_mp = d.system.props.max_mp ?? 60; edit?.(d); return Actor.create(d); };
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
      try { const d = dirOf(); if (d && d._MAX_TRANSITIONS_PER_WINDOW !== 5000) { d._MAX_TRANSITIONS_PER_WINDOW = 5000; (out.guardLifted ??= []).push(tag); } } catch {}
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
    const simRes = await Promise.race([sim.run({ reactions: "skip", guests: false, startingZp: 0, pace: "fast", party: party.map((a) => a.uuid), enemies, maxRounds,
      scripts: [{ caster: bag.uuid, skill: "Guard", guard: true }] }), wait(40000000).then(() => { throw new Error("TIMEOUT " + tag); })]);
    (out.outcomes ??= {})[tag] = simRes?.outcome ?? null;
    if (simRes?.outcome === "stalled") out.errors.push(tag + ": sim.run outcome STALLED (director stopped; look for a Transition rate-limit console line)");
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
// Zarg Lean's Dance copy gets target_eligibility BLANKED at creation (runner-only actor, never the world). With the
// stored formula the GM refuses a self / acted-ally Dance pick at declare (run 1 of the post-data pass: probe a never
// declared), so P1 could no longer reach the RESOLVE refusal it tests. P3 surveys Zarg's WORLD item (stored formula).
const zarg = await lean("Zarg", ["Dance"], null, (d) => {
  const it = (d.items ?? []).find((i) => i._id === "bik5TL6rLy0NerM9");
  out.p1.leanDance = { found: !!it, storedBefore: it?.system?.props?.target_eligibility ?? null };
  if (it) it.system.props.target_eligibility = "";
}), hina = await lean("Hina"), blanche = await lean("Blanche");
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

// =====================================================================================================
// P3 (acted-this-round-design-2026-12-06.md section G): the Ouroboros Dance pick list vs the refusal.
// Captured SYNC at every Zarg Dance frame of P1 (inside scriptFor, before the probe's own pick), the player-style
// compose runs at the end of P1 (bdApi.stop wrapped: director halted, tokens still on the board, global nulled).
// =====================================================================================================
const P3 = out.p3 = { frames: [], captureErrors: [], d: null, player: null };
const F_NONE = "";                         // F_NEW (stored, TURNS_REMAINING) / F_ACTED (retired, in-memory) are defined with P0
// The stored formula, read from the world documents themselves (design F). Zarg Lean's Dance is a toObject copy of Zarg's.
const Z_DANCE_ID = "bik5TL6rLy0NerM9";
{
  const te = (it) => it ? { uuid: it.uuid, name: it.name, stored: it.system?.props?.target_eligibility ?? null } : null;
  P3.worldStored = {
    zarg: te(game.actors.get("Z4CFy505cD3nzl1W")?.items?.get(Z_DANCE_ID)),
    worldItem: te(game.items.get("eAUaGhDdy3uogln7")),
    dancerTemplate: te(game.actors.get("FhdBo2hgm9Psq2SY")?.items?.get("uLsbNu7EhDOFG5QH")),
  };
}
const REFUSED = new Set(["acting-now", "already-acted"]);
const p3Keep = [];                         // live objects per frame (lists, clones, snapshots): not serialised
const cloneWith = (item, props) => item.clone({ system: { props } }, { keepId: true });
function p3Capture(dc, zc, frame) {
  if (P3.frames.length >= 16) return;
  const zActor = actorOf(zc);
  // "new" = Zarg's REAL WORLD Dance item with its STORED formula (no clone, untouched). "acted" (the retired
  // ACTED_THIS_ROUND gate) / "none" stay in-memory clones of it (controls; "none" = the formula blanked in memory).
  const zWorld = game.actors.get("Z4CFy505cD3nzl1W");
  const item = zWorld?.items?.get(Z_DANCE_ID) ?? null;
  const leanDance = zActor?.items?.getName?.("Ouroboros Dance") ?? null;
  const clones = item ? { new: item, acted: cloneWith(item, { target_eligibility: F_ACTED }), none: cloneWith(item, { target_eligibility: F_NONE }) } : {};
  const snapZ = SNAP.snapshotDirectorCombatant(zc);
  const list = SNAP.snapshotEligibleTargetsFromDCombat(dc, snapZ, { category: "ally" });
  const entries = list.map((e) => {
    const c = dc.combatants.find((x) => x.id === e.combatantId);
    return { name: strip(e.name), self: e.combatantId === zc.id, refusal: c ? SE.takeTurnNextRefusal(dc, c) : "no-combatant",
      bakedActed: e.actedThisRound, bakedLeft: e.turnsRemaining, liveActed: c ? TTR.actedThisRound(dc, c) : null,
      liveLeftRaw: c?.turnsRemaining ?? null, liveLeft: c ? Math.max(0, Number(c.turnsRemaining) || 0) : null,
      lastActedRound: c?.lastActedRound ?? null, perRound: c?.turnsPerRound ?? null, engineActed: c ? hasActed(dc, c) : null };
  });
  const survey = (cl) => { if (!cl) return null; const r = TS.surveyActionTargets({ dCombat: dc, performer: snapZ, action: cl }); return { ok: r.ok, reason: r.reason, names: (r.eligible ?? []).map((e) => strip(e.name)).sort() }; };
  const fr = {
    i: P3.frames.length, r: dc.round, frame, currentIsZarg: dc.currentCombatantId === zc.id,
    combatClass: dc.constructor?.name ?? null, isDirectorCombat: dc instanceof DCM.DirectorCombat, harnessCombat: !!dc.__isHarnessCombat,
    globalIsDc: globalThis.__fudActiveDCombat === dc,
    item: item ? { uuid: item.uuid, parent: strip(item.parent?.name), storedFormula: item.system?.props?.target_eligibility ?? null, sourceFormula: item._source?.system?.props?.target_eligibility ?? null,
      collectionHasOriginal: zWorld.items.get(item.id) === item, sameIdAsWorld: item.id === Z_DANCE_ID, parentIsWorldZarg: item.parent === zWorld,
      leanDanceFormula: leanDance?.system?.props?.target_eligibility ?? null } : null,
    clones: Object.fromEntries(Object.entries(clones).map(([k, c]) => [k, { formula: c.system?.props?.target_eligibility ?? null, sameId: c.id === item.id, isOriginal: c === item, inCollection: zWorld.items.get(c.id) === c }])),
    entries,
    // the gate's contract: allies with a LIVE activation left, minus self (not the refusal: it is looser by design)
    expected: entries.filter((e) => !e.self && e.liveLeft > 0).map((e) => e.name).sort(),
    gm: { new: survey(clones.new), acted: survey(clones.acted), none: survey(clones.none) },
    ko: koName ? { name: koName, round: koRound, revived, revivedRound } : null,
  };
  P3.frames.push(fr);
  p3Keep.push({ fr, list, snapZ, zActor, clones });
  if (!P3.d) p3D(dc, item);
}
// Section D: an UNLINKED performer given as a plain snapshot (no `actor`, no performerActor): IS_SOURCE must
// see the token's synthetic actor (target-survey roster lookup), not the world actor.
function p3D(dc, item) {
  const unl = (c) => c?.tokenDoc?.actorLink === false;
  const pc = dc.combatants.find((c) => strip(c.name) === "Bag" && unl(c)) ?? dc.combatants.find(unl) ?? null;
  P3.d = { performer: pc ? strip(pc.name) : null };
  if (!pc || !item) { P3.d.missing = !pc ? "no unlinked combatant" : "no Dance item"; return; }
  const plain = { ...SNAP.snapshotDirectorCombatant(pc) };
  const base = game.actors.get(plain.actorId) ?? null;
  const sk = cloneWith(item, { skill_target: "One creature", target_eligibility: "IS_SOURCE == 0" });
  const sk0 = cloneWith(item, { skill_target: "One creature", target_eligibility: "" });
  const names = (r) => ({ ok: r.ok, reason: r.reason, names: (r.eligible ?? []).map((e) => strip(e.name)).sort() });
  Object.assign(P3.d, {
    actorLink: pc.tokenDoc?.actorLink, synthIsToken: !!pc.actorDoc?.isToken, synthUuid: pc.actorDoc?.uuid ?? null, baseUuid: base?.uuid ?? null,
    plainHasActor: "actor" in plain, plainCombatantId: plain.combatantId === pc.id, skillTarget: sk.system?.props?.skill_target, formula: sk.system?.props?.target_eligibility,
    withFormula: names(TS.surveyActionTargets({ dCombat: dc, performer: plain, action: sk })),
    noFormula: names(TS.surveyActionTargets({ dCombat: dc, performer: plain, action: sk0 })),
    // the pre-fix answer: the world actor as the performer (what the old fallback resolved)
    baseActorPerformer: base ? names(TS.surveyActionTargets({ dCombat: dc, performer: plain, action: sk, performerActor: base })) : null,
  });
}
// Player-style compose: no dCombat global, facts only from the baked list (vars). Runs once, at the end of P1.
async function p3Player() {
  if (P3.player) return; P3.player = { frames: [] };
  const PL = P3.player;
  try { PL.halted = await dirOf()?.halt?.({ timeoutMs: 8000 }); } catch (e) { PL.haltError = String(e); }
  const prevG = globalThis.__fudActiveDCombat, hadH = "__FU_HARNESS_HEADLESS__" in globalThis, prevH = globalThis.__FU_HARNESS_HEADLESS__;
  const prevHint = SimMode.takePickHint;
  const never = new Promise(() => {});
  try {
    globalThis.__fudActiveDCombat = null; globalThis.__FU_HARNESS_HEADLESS__ = true;
    if (typeof prevHint === "function") SimMode.takePickHint = () => null;     // no brain hint may steer the headless pick
    PL.globalNullAtStart = globalThis.__fudActiveDCombat == null;
    for (const k of p3Keep) {
      const { fr, list, snapZ, zActor, clones } = k;
      const tokensResolve = list.every((e) => !!globalThis.fromUuidSync?.(e.tokenUuid)?.actor);
      const setOf = async (src, l = list) => (await CA.filterTargetEligibility(l, { source: src, actor: zActor, snap: snapZ, director: null })).map((e) => strip(e.name)).sort();
      const noLeft = list.map((e) => { const o = { ...e }; delete o.turnsRemaining; return o; });   // A5 control: the baked counter removed
      const ent = (e) => fr.entries.find((x) => x.name === strip(e.name));
      // the creature the gate must NOT pick, placed FIRST: the revived ally (F3), else an acted ally, else a 0-turn creature, else self
      const forb = (fr.ko?.revived && list.find((e) => strip(e.name) === fr.ko.name && ent(e)?.liveLeft === 0))
        || list.find((e) => e.combatantId !== snapZ.combatantId && REFUSED.has(ent(e)?.refusal) && ent(e)?.liveLeft === 0)
        || list.find((e) => e.combatantId !== snapZ.combatantId && ent(e)?.liveLeft === 0)
        || list.find((e) => e.combatantId === snapZ.combatantId) || null;
      const order = forb ? [forb, ...list.filter((e) => e !== forb)] : [...list];
      const pick = async (src) => {
        const r = await CA.resolveTargetsForSource({ director: null, snap: snapZ, actor: zActor, eligible: { allies: order, enemies: [] }, source: src, cancelSentinel: never });
        const ids = r?.targetUuids ?? [];
        return { cancelled: !!r?.cancelled, reason: r?.reason ?? null, picked: ids.map((u) => strip(list.find((e) => e.tokenUuid === u)?.name ?? u)) };
      };
      PL.frames.push({ i: fr.i, r: fr.r, frame: fr.frame, tokensResolve, forbidden: forb ? strip(forb.name) : null, forbiddenIsSelf: forb?.combatantId === snapZ.combatantId,
        orderFirst: order[0] ? strip(order[0].name) : null, leftTypes: list.map((e) => typeof e.turnsRemaining),
        sets: { new: await setOf(clones.new), acted: await setOf(clones.acted), none: await setOf(clones.none), newNoLeft: await setOf(clones.new, noLeft), noneNoLeft: await setOf(clones.none, noLeft) },
        pick: { new: await pick(clones.new), none: await pick(clones.none) } });
    }
    PL.globalNullAtEnd = globalThis.__fudActiveDCombat == null;
  } catch (e) { PL.error = String(e?.stack ?? e).slice(0, 500); }
  finally {
    globalThis.__fudActiveDCombat = prevG;
    if (hadH) globalThis.__FU_HARNESS_HEADLESS__ = prevH; else delete globalThis.__FU_HARNESS_HEADLESS__;
    SimMode.takePickHint = prevHint;
  }
}
const bdApi = FUCompanion.api.experimental.battleDirector;
const origBdStop = bdApi.stop;
bdApi.stop = async function (...a) { try { await p3Player(); } catch (e) { out.errors.push("p3Player: " + e); } return origBdStop.apply(this, a); };
P3.stopWrapped = bdApi.stop !== origBdStop;

const P1acts = await fight("P1", [zarg, hina, blanche], [{ uuid: bag.uuid, quantity: 1 }], (c, grant, dc) => {
  if (!grant) return { guard: true };                                           // every main turn: Guard
  if (strip(c.name) !== ZN) return null;                                        // nobody else is scripted in a free frame
  const isDance = JSON.stringify(grant.allowedSkillRefs ?? "").toLowerCase().includes("dance") || /dance/i.test(grant.sourceLabel ?? "");
  if (!isDance) { P1.frames.push({ r: dc.round, frame: "other-free", label: grant.sourceLabel ?? null }); return null; }
  const zc = c;
  const frame = dc.currentCombatantId === zc.id ? "turn_start" : "turn_end";
  try { p3Capture(dc, zc, frame); } catch (x) { P3.captureErrors.push(String(x?.stack ?? x).slice(0, 300)); }
  const pk =(live && !live.declared) ? null : pickProbe(dc, zc, frame);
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
bdApi.stop = origBdStop;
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

// =====================================================================================================
// P4: Hako's REAL Trailblaze Strike in a real DirectorCombat, real RESOLVE path (open_action_menu -> chain ->
// tblaze_pick targeting with the STORED target_filter -> take_turn_next). Turn order is made deterministic with
// the real speed phases: Keren Quickened (acts first), Hako Normal, Blanche Delayed (acts last). So at Hako's turn
// Keren has acted and Blanche has not (frames a, b). After b: Blanche loses Delayed, Hako gains it -> Hako acts
// last, every ally has acted (frame c).
// Pool evidence through the real picker: tblaze_pick is exact 1 + auto_confirm_when_obvious + auto_target confirm,
// so a 1-candidate pool goes to the LOCKED confirm (no pick hint asked) and a 2+ pool asks the sim picker for a hint.
// The probe answers every such hint with the ACTED ally: if she is in the pool she is picked.
// =====================================================================================================
const P4 = out.p4 = { frames: {}, hintCalls: [], forceCalls: [], statusOps: [], p5: null, frameLog: [] };
const HKN = "Hako Lean", KN = "Keren Lean", BN4 = "Blanche Lean";
const row4 = (it) => { const r = it?.system?.props?.effect_table?.["4"]; return it ? { uuid: it.uuid, name: it.name, label: r?.effect_label ?? null, kind: r?.effect_kind ?? null, category: r?.category ?? null, excludeSelf: r?.exclude_self ?? null, filter: r?.target_filter ?? null, sourceFilter: it._source?.system?.props?.effect_table?.["4"]?.target_filter ?? null } : null; };
const setTbFilter = (it, v) => { it.system.props.effect_table["4"].target_filter = v; const s = it._source?.system?.props?.effect_table?.["4"]; if (s) s.target_filter = v; };
{
  const hakoSrc = game.actors.get("srAH3OHOoK0tvFih");
  P4.stored = { worldItem: row4(game.items.get("qAbN5stmggo316ku")), hakoWorld: row4(hakoSrc?.items?.get("cMU13sHZr80OGOnT")), hakoName: hakoSrc?.name ?? null };
  const kerenSrc = game.actors.getName("Keren");
  const hako = hakoSrc ? await lean("Hako", [], hakoSrc) : null, keren = kerenSrc ? await lean("Keren") : null, blanche4 = await lean("Blanche");
  const tbItem = hako?.items?.getName("Trailblaze Strike") ?? null;
  P4.stored.hakoLean = row4(tbItem);
  P4.stored.hakoLeanSameId = tbItem?.id === "cMU13sHZr80OGOnT";
  if (hako && keren && tbItem) {
    await keren.createEmbeddedDocuments("ActiveEffect", [{ name: "Quickened", statuses: ["quickened"], img: "icons/svg/clockwork.svg" }]);
    await blanche4.createEmbeddedDocuments("ActiveEffect", [{ name: "Delayed", statuses: ["delayed"], img: "icons/svg/clockwork.svg" }]);
    const p4Pending = ["a", "b", "c"]; const p4Items = {};
    const acted4 = {};
    onLine = (s, dc, e) => {
      const m = /nextTurn: (.+?) acted/.exec(s); if (m) (acted4[e.r] ??= new Set()).add(strip(m[1]));
      if (p4Live && /take_turn_next|FORCED|FOLLOW-UP/.test(s)) (p4Live.lines ??= []).push({ r: e.r, s: s.slice(0, 220), forcedNext: dc?.forcedNextCombatantId ?? null, pinned: dc?.pinnedAheadId ?? null });
    };
    const origTake = SimMode.takePickHint;
    SimMode.takePickHint = function (...a) {
      const L = p4Live;
      if (!L) return origTake.apply(this, a);
      const lines = String(new Error().stack ?? "").split("\n");
      const at = lines.find((l) => /(list-picker|target-picker|action-card|player-brain|skill-targeting)\.js/.test(l)) ?? "";
      const who = /list-picker\.js/.test(at) ? "list-picker" : /target-picker\.js/.test(at) ? "target-picker" : "other";
      const pendingHint = origTake.apply(this, a);
      let ret = pendingHint;
      if (who === "list-picker" && !L.menuAnswered) { L.menuAnswered = true; ret = { label: "Blaze a trail" }; }
      else if (who === "target-picker" && L.menuAnswered && !L.hintWindowClosed) ret = L.hintAlly ? { tokenUuid: L.hintAlly } : null;
      P4.hintCalls.push({ frame: L.id, who, windowOpen: !!L.menuAnswered && !L.hintWindowClosed, menuAnsweredBefore: who === "list-picker" ? false : L.menuAnswered, pendingBrainHint: pendingHint ? JSON.stringify(pendingHint).slice(0, 120) : null, returned: ret ? JSON.stringify(ret).slice(0, 160) : null, at: at.trim().slice(0, 160) });
      return ret;
    };
    const hcOf = (dc) => dc.combatants.find((c) => strip(c.name) === HKN);
    const allyRows = (dc, hc) => dc.combatants.filter((x) => x.side === hc.side && x !== hc).map((x) => ({
      name: strip(x.name), id: x.id, tokenUuid: x.tokenUuid ?? x.tokenDoc?.uuid ?? null, refusal: SE.takeTurnNextRefusal(dc, x), acted: TTR.actedThisRound(dc, x),
      engineActed: !!acted4[dc.round]?.has(strip(x.name)), perRound: x.turnsPerRound, left: x.turnsRemaining, lastActedRound: x.lastActedRound ?? null,
      defeated: !!x.isDefeatedLive?.(), tier: dc.speedTierOf?.(x) ?? null }));
    // P5 (step 4): seed a 2-turns-per-round ally with 1 used, SYNC (no await: the engine cannot observe it), and ask the
    // GM survey with Zarg's WORLD Dance item (stored formula), performer = Hako. Control: the same ally unseeded.
    const p5 = (dc, hc, ally) => {
      const zDance = game.actors.get("Z4CFy505cD3nzl1W")?.items?.get(Z_DANCE_ID) ?? null;
      const snapH = SNAP.snapshotDirectorCombatant(hc);
      const ask = () => {
        const r = TS.surveyActionTargets({ dCombat: dc, performer: snapH, action: zDance });
        const e = SNAP.snapshotEligibleTargetsFromDCombat(dc, snapH, { category: "ally" }).find((x) => x.combatantId === ally.id);
        return { ok: r.ok, reason: r.reason ?? null, names: (r.eligible ?? []).map((x) => strip(x.name)).sort(), refusal: SE.takeTurnNextRefusal(dc, ally), liveActed: TTR.actedThisRound(dc, ally),
          baked: e ? { acted: e.actedThisRound, left: e.turnsRemaining } : null, perRound: ally.turnsPerRound, left: ally.turnsRemaining, lastActedRound: ally.lastActedRound ?? null };
      };
      const keep = { per: ally.turnsPerRound, left: ally.turnsRemaining };
      const real = ask(); let seeded = null;
      try { ally.turnsPerRound = 2; ally.turnsRemaining = 1; seeded = ask(); } finally { ally.turnsPerRound = keep.per; ally.turnsRemaining = keep.left; }
      P4.p5 = { r: dc.round, item: zDance ? { uuid: zDance.uuid, stored: zDance.system?.props?.target_eligibility ?? null } : null, ally: strip(ally.name), performer: strip(hc.name),
        real, seeded, restored: ally.turnsPerRound === keep.per && ally.turnsRemaining === keep.left, seededNote: "turnsPerRound 2 / turnsRemaining 1 set IN-RUN on the live combatant for one sync survey, then restored" };
    };
    const p4Acts = await fight("P4", [hako, keren, blanche4], [{ uuid: bag.uuid, quantity: 1 }], (c, grant, dc) => {
      if (!dc.__p4ForceWrapped) {
        const o = dc.forceNextTurn.bind(dc);
        dc.forceNextTurn = (id) => { P4.forceCalls.push({ r: dc.round, frame: p4Live?.id ?? null, id, name: strip(dc.combatants.find((x) => x.id === id)?.name) }); return o(id); };
        dc.__p4ForceWrapped = true;
      }
      if (grant) return null;
      if (strip(c.name) !== HKN || p4Live || !p4Pending.length) return { guard: true };
      const hc = c, allies = allyRows(dc, hc);
      const alive = allies.filter((x) => !x.defeated && x.perRound > 0);
      const actedA = alive.filter((x) => x.refusal === "already-acted"), notActed = alive.filter((x) => x.refusal === null && x.left > 0);
      const id = p4Pending[0];
      const fits = id === "c" ? alive.length > 0 && actedA.length === alive.length : actedA.length >= 1 && notActed.length >= 1;
      P4.frameLog.push({ r: dc.round, want: id, fits, allies: allies.map((x) => `${x.name}:${x.refusal ?? "-"}:${x.perRound}/${x.left}:t${x.tier}`) });
      if (!fits) return { guard: true };
      p4Pending.shift();
      const bagC = dc.combatants.find((x) => strip(x.name) === "Bag");
      if (id === "a") { try { p5(dc, hc, dc.combatants.find((x) => x.id === actedA[0].id)); } catch (x) { out.errors.push("P5: " + String(x?.stack ?? x).slice(0, 300)); } }
      const tbLive = actorOf(hc)?.items?.getName("Trailblaze Strike") ?? null;   // the copy the engine reads (token actor)
      p4Items[id] = tbLive;
      if (id === "b") { setTbFilter(tbItem, "1"); if (tbLive && tbLive !== tbItem) setTbFilter(tbLive, "1"); }
      p4Live = {
        id, round: dc.round, menuAnswered: false, hintAlly: actedA[0]?.tokenUuid ?? null, hintAllyName: actedA[0]?.name ?? null, trace: [], toasts: [], lines: [],
        pre: { combatClass: dc.constructor?.name ?? null, isDirectorCombat: dc instanceof DCM.DirectorCombat, harnessCombat: !!dc.__isHarnessCombat, globalIsDc: globalThis.__fudActiveDCombat === dc,
          hakoCurrent: dc.currentCombatantId === hc.id, hakoRefusal: SE.takeTurnNextRefusal(dc, hc), hakoTier: dc.speedTierOf?.(hc) ?? null, allies,
          filterAtDeclare: row4(tbLive), filterBaseAtDeclare: row4(tbItem), tbLiveIsBase: tbLive === tbItem, hakoActorIsToken: !!actorOf(hc)?.isToken, tbLiveSameId: tbLive?.id === "cMU13sHZr80OGOnT", hakoMp: mpOf(hc), bagAEs: aes(bagC), forcedNext: dc.forcedNextCombatantId ?? null, pinned: dc.pinnedAheadId ?? null },
      };
      return { skill: "Trailblaze Strike", targets: "enemy", force: { crit: true } };
    }, async (e, dc) => {
      const L = p4Live; if (!L || !dc) return;
      if (e.who === HKN && /Trailblaze/.test(e.name) && !L.declared) { L.declared = { i: e.i, round: e.round, targets: e.targets, forcedNext: dc.forcedNextCombatantId ?? null }; return; }
      const bounced = !L.declared && e.who === HKN && e.name === "Guard";
      if (!(bounced || (L.declared && e.name === "Guard" && e.i > L.declared.i))) return;
      const hc = hcOf(dc), bagC = dc.combatants.find((x) => strip(x.name) === "Bag");
      L.post = { bounced, nextGuard: e.who, nextGuardRound: e.round, hakoMp: mpOf(hc), bagAEs: aes(bagC), allies: allyRows(dc, hc), forcedNext: dc.forcedNextCombatantId ?? null, pinned: dc.pinnedAheadId ?? null };
      L.mpDelta = L.post.hakoMp - L.pre.hakoMp;
      L.hints = P4.hintCalls.filter((h) => h.frame === L.id);
      L.forces = P4.forceCalls.filter((f) => f.frame === L.id);
      P4.frames[L.id] = L;
      p4Live = null;
      if (L.id === "b") {
        setTbFilter(tbItem, TB_FILTER); if (p4Items.b && p4Items.b !== tbItem) setTbFilter(p4Items.b, TB_FILTER); L.filterRestored = row4(p4Items.b); L.filterBaseRestored = row4(tbItem);
        try {
          const bAct = actorOf(byName(dc, BN4)), hAct = actorOf(hc);
          const d = bAct?.effects?.find((x) => x.name === "Delayed"); if (d) await d.delete();
          await hAct.createEmbeddedDocuments("ActiveEffect", [{ name: "Delayed", statuses: ["delayed"], img: "icons/svg/clockwork.svg" }]);
          P4.statusOps.push({ r: dc.round, blancheDelayedRemoved: !!d, hakoDelayedAdded: true });
        } catch (x) { out.errors.push("P4 status swap: " + x); }
      }
    }, 6);
    SimMode.takePickHint = origTake;
    if (p4Live) { P4.frames[p4Live.id] = { ...p4Live, unfinished: true }; p4Live = null; }
    setTbFilter(tbItem, TB_FILTER); if (p4Items.b && p4Items.b !== tbItem) setTbFilter(p4Items.b, TB_FILTER);
    P4.pendingAtEnd = p4Pending;
    out.logs.P4 = LOG.splice(0).map((l) => `${l.r}| ${l.s}`);
  } else P4.missing = { hako: !!hako, keren: !!keren, tbItem: !!tbItem };
}

// ---- P4 / P5 assertions
{
  const F = P4.frames, S = P4.stored;
  const fr = (n, f, pred, extra) => { if (!f) return ok(n, false, { notReached: true, frameLog: P4.frameLog, missing: P4.missing ?? null }); let v = false; try { v = pred(f); } catch (e) { v = false; extra = { threw: String(e) }; } ok(n, v, { id: f.id, round: f.round, pre: f.pre, post: f.post, declared: f.declared, hints: f.hints, forces: f.forces, lines: f.lines, toasts: f.toasts, mpDelta: f.mpDelta, ...(extra ?? {}) }); };
  const animLine = (f) => (f.trace ?? []).find((t) => /ANIMATION: .*Trailblaze Strike/.test(t)) ?? null;
  const landed = (f) => !!animLine(f) && !/\(miss\)/.test(animLine(f));
  const realDc = (f) => f.pre.isDirectorCombat && f.pre.combatClass === "DirectorCombat" && !f.pre.harnessCombat && f.pre.globalIsDc;
  const isRow = (r) => !!r && r.name === "Trailblaze Strike" && r.label === "tblaze_pick" && r.kind === "targeting" && r.category === "ally" && r.excludeSelf === true;
  ok("P4.0 precondition: STORED tblaze_pick row 4 target_filter == \"TURNS_REMAINING > 0\" on the world item, Hako's embedded copy and Hako Lean's copy (system and _source)",
    isRow(S?.worldItem) && isRow(S?.hakoWorld) && isRow(S?.hakoLean) && [S.worldItem, S.hakoWorld, S.hakoLean].every((r) => r.filter === TB_FILTER) && S.hakoLean.sourceFilter === TB_FILTER && S.hakoLeanSameId, S);
  const shapeAB = (f) => realDc(f) && f.pre.hakoCurrent && f.pre.hakoRefusal === "acting-now"
    && f.pre.allies.some((x) => x.name === KN && x.refusal === "already-acted" && x.engineActed) && f.pre.allies.some((x) => x.name === BN4 && x.refusal === null && x.left > 0 && !x.engineActed);
  // a. stored filter
  fr("P4.a precondition: real DirectorCombat (not __isHarnessCombat), Hako acting, Keren acted (engine line + refusal), Blanche not acted with a turn left, stored filter at declare, the strike LANDED (forced crit, animation not a miss)",
    F.a, (f) => shapeAB(f) && f.pre.filterAtDeclare?.filter === TB_FILTER && landed(f), { animLine: animLine(F.a ?? {}) });
  fr("P4.a the real menu offered and took \"Blaze a trail\" (list-picker hint matched), the action declared on Bag", F.a,
    (f) => !!f.declared && f.hints.some((h) => h.who === "list-picker") && f.trace.some((t) => /list-picker: hint matched "blaze a trail"/i.test(t)) && f.trace.some((t) => /auto-picked "Blaze a trail"/.test(t)));
  // A7: the pool contract = allies with a live activation left (Keren 0, Blanche 1); no 0-turn creature in this fight (recorded)
  const leftAllies = (f) => f.pre.allies.filter((x) => !x.defeated && Number(x.left) > 0).map((x) => x.name).sort();
  P4.fairyInFight = F.a ? F.a.pre.allies.filter((x) => x.perRound === 0).map((x) => x.name) : null;
  fr("P4.a tblaze_pick pool == {allies with turnsRemaining > 0} == [Blanche]: the picker never asked for a choice (1-candidate locked confirm), the performer and the 0-left acted ally were not taken", F.a,
    (f) => JSON.stringify(leftAllies(f)) === JSON.stringify([BN4]) && f.pre.allies.some((x) => x.name === KN && Number(x.left) === 0)
      && !f.hints.some((h) => h.who === "target-picker" && h.windowOpen) && f.forces.length === 1 && f.forces[0].name === BN4 && !f.lines.some((l) => /refused/.test(l.s)),
    { alliesWithLeft: F.a ? leftAllies(F.a) : null, zeroTurnCreaturesInFight: P4.fairyInFight });
  fr("P4.a take_turn_next lands on Blanche: forceNextTurn(Blanche) captured, engine FORCED line, and the very next turn is Blanche in the same round", F.a,
    (f) => f.forces.some((x) => x.name === BN4) && f.lines.some((l) => /FORCED next turn/.test(l.s) && l.s.includes(BN4)) && f.post?.nextGuard === BN4 && f.post.nextGuardRound === f.round);
  // b. control: the same row with target_filter "1" in memory
  fr("P4.b precondition: same turn shape as a (strike landed), and row 4's filter is \"1\" IN MEMORY at declare (system and _source), restored afterwards", F.b,
    (f) => shapeAB(f) && landed(f) && f.pre.filterAtDeclare?.filter === "1" && f.pre.filterAtDeclare?.sourceFilter === "1" && f.filterRestored?.filter === TB_FILTER && f.filterRestored?.sourceFilter === TB_FILTER);
  fr("P4.b control: with filter \"1\" the pool lists the ACTED ally: the picker asked for a choice, the hinted acted ally was taken (engine refused her: already-acted), Blanche not pulled (the test can fail)", F.b,
    (f) => f.hints.some((h) => h.who === "target-picker" && h.windowOpen && /tokenUuid/.test(h.returned ?? "")) && f.lines.some((l) => /refused/.test(l.s) && l.s.includes(KN) && /already-acted/.test(l.s)) && !f.forces.some((x) => x.name === BN4));
  // c. every ally acted: RECORD what happens (the precondition is asserted, the outcome is not)
  fr("P4.c precondition: real DirectorCombat, Hako acting LAST (Delayed), every ally with turns has acted (already-acted), stored filter at declare", F.c,
    (f) => realDc(f) && f.pre.hakoCurrent && f.pre.filterAtDeclare?.filter === TB_FILTER && f.pre.allies.filter((x) => !x.defeated && x.perRound > 0).length > 0
      && f.pre.allies.filter((x) => !x.defeated && x.perRound > 0).every((x) => x.refusal === "already-acted"));
  // c/a: the chain-stop message (skill-effects notifyMenuOptionNoTarget, acted-this-round-final-2026-12-06 item 1)
  const NO_TGT_TOAST = /no eligible target for "Blaze a trail"/i, NO_TGT_LOG = /menu option "tblaze_ally"|menu option "Blaze a trail" found no eligible target/i;
  const CHAIN_STOP = /chain: step "tblaze_pick" returned ok=false \(no-candidates\); stopping chain/;
  fr("P4.c every ally at 0 left: the empty tblaze_pick pool TELLS the player: chain stopped on tblaze_pick (no-candidates) AND a warn toast 'no eligible target for \"Blaze a trail\"' AND the engine's notify log line; NO take_turn_next (no forceNextTurn, no FORCED line)", F.c,
    (f) => f.trace.some((t) => CHAIN_STOP.test(t)) && f.toasts.some((t) => /^warn: /.test(t) && NO_TGT_TOAST.test(t)) && f.trace.some((t) => NO_TGT_LOG.test(t))
      && f.forces.length === 0 && f.lines.length === 0 && !f.trace.some((t) => /take_turn_next|FORCED next turn/.test(t))
      && f.pre.allies.filter((x) => !x.defeated).every((x) => Number(x.left) === 0),
    { chainStop: (F.c?.trace ?? []).filter((t) => CHAIN_STOP.test(t)), notifyLines: (F.c?.trace ?? []).filter((t) => /no eligible target/i.test(t)) });
  fr("P4.a normal case (pool = Blanche): NO 'no eligible target' toast and no notify log line (the message is not noise)", F.a,
    (f) => !f.toasts.some((t) => /no eligible target/i.test(t)) && !f.trace.some((t) => /found no eligible target/i.test(t)) && !f.trace.some((t) => CHAIN_STOP.test(t)));
  P4.bNoTargetMessage = F.b ? { toasts: F.b.toasts.filter((t) => /no eligible target/i.test(t)), lines: F.b.trace.filter((t) => /found no eligible target/i.test(t)) } : null;
  if (F.c) P4.cObservation = {
    declared: !!F.c.declared, animLine: animLine(F.c), menuHint: F.c.hints.filter((h) => h.who === "list-picker"),
    menuLines: F.c.trace.filter((t) => /list-picker|menu|Blaze|Stagger/i.test(t)).slice(0, 12),
    targetPickerAsked: F.c.hints.some((h) => h.who === "target-picker" && h.windowOpen), hintCalls: F.c.hints,
    tblazeLines: F.c.trace.filter((t) => /tblaze|eligible|take_turn_next|chain|targeting|fizzl|no-targets|empty/i.test(t)).slice(0, 20),
    toasts: F.c.toasts, warnsErrors: F.c.trace.filter((t) => /^(WARN|ERROR)/.test(t)).slice(0, 20),
    mpBefore: F.c.pre.hakoMp, mpAfter: F.c.post?.hakoMp ?? null, mpDelta: F.c.mpDelta,
    bagAEsBefore: F.c.pre.bagAEs, bagAEsAfter: F.c.post?.bagAEs ?? null, staggerAdded: !(F.c.pre.bagAEs ?? []).includes("Stagger") && (F.c.post?.bagAEs ?? []).includes("Stagger"),
    forces: F.c.forces, next: F.c.post ? `${F.c.post.nextGuardRound}:${F.c.post.nextGuard}` : null, bounced: F.c.post?.bounced ?? null, unfinished: !!F.c.unfinished,
    simOutcomeP4: out.outcomes?.P4 ?? null,
  };
  // P5
  const p = P4.p5;
  ok("P5 precondition: Zarg's world Dance stores F_NEW; the seeded ally really read 2/round with 1 left and acted this round; values restored after",
    !!p && p.item?.stored === F_NEW && p.seeded?.perRound === 2 && p.seeded?.left === 1 && p.seeded?.lastActedRound === p.r && p.restored, p);
  ok("P5 (A4, SEEDED) a 2-turns-per-round ally with 1 used is LISTED by the stored Dance formula (GM survey, baked turnsRemaining 1); the same ally unseeded (acted, 0 left) is NOT; performer absent",
    !!p && p.seeded?.ok && p.seeded.names.includes(p.ally) && p.seeded.refusal === null && p.seeded.baked?.left === 1 && p.real?.ok && !p.real.names.includes(p.ally) && p.real.left === 0 && p.real.baked?.left === 0 && p.real.refusal === "already-acted" && !p.seeded.names.includes(p.performer), p);
}

// =====================================================================================================
// P6 (tools/handoffs/acted-this-round-final-2026-12-06.md): a LIVE Ouroboros Dance with the STORED formula.
// P1's Zarg Lean has his Dance formula blanked (so P1 still reaches the RESOLVE refusal); P6 uses a second runner-only
// copy, "Zarg Lean" again, whose Dance KEEPS target_eligibility == F_NEW. Same scripted-Guard fight shape as P1.
//   a: r1 turn_start (Zarg acting): Dance on an ally who has not acted -> declares, resolves, FORCED next turn, MP spent.
//   b: the first later turn_end frame where Zarg has acted (0 left): Dance scripted on HIMSELF -> bounced at TARGET
//      before any cost (MP unchanged, no Ouroboros declared), the free action forfeited/returned as the engine does,
//      and the fight goes on (later rounds reached, outcome not stalled).
// TURNS_REMAINING pass:
//   bake s / e: the first turn_start (s) and then turn_end (e) Dance frame after b. Zarg's free action is DECLINED (every
//      name blocked for the sim brain -> autopilot null -> DECLARE's manual-compose path), which runs the engine's own
//      pre-bake (state-handlers.js ~3617-3630) and the compose-action broadcast (~3696). Spectator.deciderUserIdForActor is
//      patched ONLY while armed so Zarg has a (non-GM) recipient; intentChannel.broadcastMenuOpen is wrapped and the menuSpec
//      CAPTURED (not forwarded). The baked counters are compared with the live ones at that instant; the player-style list
//      is computed from the captured menuSpec at stop (director halted, global nulled, director: null).
//   z: after e, Zarg gets Delayed (acts last); the first turn_end frame where every ally (and Zarg) is at 0: Ouroboros on
//      an ally -> RECORD the no-eligible outcome (message, nothing spent).
// =====================================================================================================
const P6 = out.p6 = { probes: {}, frames: [], reasks: [], unscriptedOuroboros: 0, maxRound: 0, bake: {}, bakeArms: {}, bakeErrors: [], bakeMissed: {}, declines: [], delay: null, player: null };
const p6Keep = {};
async function p6Player() {
  if (P6.player) return; P6.player = { frames: {} };
  const PL = P6.player;
  try { PL.halted = await dirOf()?.halt?.({ timeoutMs: 8000 }); } catch (e) { PL.haltError = String(e); }
  const prevG = globalThis.__fudActiveDCombat, hadH = "__FU_HARNESS_HEADLESS__" in globalThis, prevH = globalThis.__FU_HARNESS_HEADLESS__;
  try {
    globalThis.__fudActiveDCombat = null; globalThis.__FU_HARNESS_HEADLESS__ = true;
    PL.globalNullAtStart = globalThis.__fudActiveDCombat == null;
    for (const [id, k] of Object.entries(p6Keep)) {
      const { allies, snap, zActor, item } = k;
      const setOf = async (src, l) => (await CA.filterTargetEligibility(l, { source: src, actor: zActor, snap, director: null })).map((e) => strip(e.name)).sort();
      const noLeft = allies.map((e) => { const o = { ...e }; delete o.turnsRemaining; return o; });
      const none = item ? cloneWith(item, { target_eligibility: F_NONE }) : null;
      PL.frames[id] = { tokensResolve: allies.every((e) => !!globalThis.fromUuidSync?.(e.tokenUuid)?.actor), formula: item?.system?.props?.target_eligibility ?? null,
        new: item ? await setOf(item, allies) : null, newNoLeft: item ? await setOf(item, noLeft) : null, none: none ? await setOf(none, allies) : null, noneNoLeft: none ? await setOf(none, noLeft) : null };
    }
    PL.globalNullAtEnd = globalThis.__fudActiveDCombat == null;
  } catch (e) { PL.error = String(e?.stack ?? e).slice(0, 500); }
  finally { globalThis.__fudActiveDCombat = prevG; if (hadH) globalThis.__FU_HARNESS_HEADLESS__ = prevH; else delete globalThis.__FU_HARNESS_HEADLESS__; }
}
{
  const zarg6 = await lean("Zarg", ["Dance"]), hina6 = await lean("Hina"), blanche6 = await lean("Blanche");
  const leanItem6 = zarg6.items.get(Z_DANCE_ID) ?? zarg6.items.getName("Ouroboros Dance");
  P6.leanDance = { found: !!leanItem6, stored: leanItem6?.system?.props?.target_eligibility ?? null, source: leanItem6?._source?.system?.props?.target_eligibility ?? null };
  const acted6 = {};
  const has6 = (dc, c) => !!acted6[dc.round]?.has(strip(c.name));
  let acts6Len = 0;
  onLine = (s, dc, e) => {
    const m = /nextTurn: (.+?) acted/.exec(s); if (m) (acted6[e.r] ??= new Set()).add(strip(m[1]));
    if (p6Live && /take_turn_next|FORCED|FOLLOW-UP/.test(s)) (p6Live.lines ??= []).push(s.slice(0, 200));
  };
  const danceOf = (zc) => actorOf(zc)?.items?.getName?.("Ouroboros Dance") ?? null;   // the copy the engine reads (token actor)
  // ---- bake capture plumbing (armed for ONE declined Dance frame at a time)
  const SPEC = FUCompanion.api?.Spectator ?? null;
  const recipient = (game.users?.contents ?? []).find((u) => !u.isGM) ?? null;
  const origDecider = SPEC?.deciderUserIdForActor;
  let bakeArm = null;
  P6.bakePlumbing = { spectator: !!SPEC, frozen: SPEC ? Object.isFrozen(SPEC) : null, hadDecider: typeof origDecider === "function", recipient: recipient ? { id: recipient.id, name: recipient.name, isGM: recipient.isGM, active: recipient.active } : null, deciderPatched: false, icWrapped: false };
  if (SPEC && recipient && typeof origDecider === "function" && !Object.isFrozen(SPEC)) {
    try {
      SPEC.deciderUserIdForActor = function (actor, ...r) {
        if (bakeArm && strip(actor?.name) === ZN) { bakeArm.deciderCalls = (bakeArm.deciderCalls ?? 0) + 1; return recipient.id; }
        return origDecider.call(this, actor, ...r);
      };
      P6.bakePlumbing.deciderPatched = SPEC.deciderUserIdForActor !== origDecider;
    } catch (x) { P6.bakeErrors.push("decider patch: " + x); }
  }
  const captureBake = (args) => {
    const A = bakeArm; bakeArm = null;
    const ms = args.menuSpec, dc = dirOf()?.dCombat, zc = dc ? zcOf(dc) : null;
    const allies = JSON.parse(JSON.stringify(ms?.eligible?.allies ?? []));
    const snap = JSON.parse(JSON.stringify(ms?.snap ?? null));
    const item = zc ? danceOf(zc) : null;
    const entries = allies.map((e) => {
      const c = dc?.combatants?.find((x) => x.id === e.combatantId);
      return { name: strip(e.name), combatantId: e.combatantId, self: e.combatantId === zc?.id, bakedLeft: e.turnsRemaining, bakedLeftType: typeof e.turnsRemaining, bakedActed: e.actedThisRound,
        liveLeftRaw: c?.turnsRemaining ?? null, liveLeft: c ? Math.max(0, Number(c.turnsRemaining) || 0) : null, perRound: c?.turnsPerRound ?? null, lastActedRound: c?.lastActedRound ?? null,
        engineActed: c ? has6(dc, c) : null, refusal: c ? SE.takeTurnNextRefusal(dc, c) : "no-combatant", defeated: !!c?.isDefeatedLive?.() };
    });
    let gm = null;
    try { const r = TS.surveyActionTargets({ dCombat: dc, performer: SNAP.snapshotDirectorCombatant(zc), action: item }); gm = { ok: r.ok, reason: r.reason ?? null, names: (r.eligible ?? []).map((e) => strip(e.name)).sort() }; } catch (x) { gm = { error: String(x) }; }
    P6.bake[A.id] = { id: A.id, armedRound: A.r, armedFrame: A.frame, r: dc?.round ?? null, currentIsZarg: dc?.currentCombatantId === zc?.id, kind: ms?.kind ?? null,
      recipients: args.targetUserIds ?? (args.targetUserId ? [args.targetUserId] : []), grantLabel: ms?.freeActionGrant?.sourceLabel ?? null, snapName: strip(snap?.name), snapIsZarg: snap?.combatantId === zc?.id,
      deciderCalls: A.deciderCalls ?? 0, isDirectorCombat: dc instanceof DCM.DirectorCombat, harnessCombat: !!dc?.__isHarnessCombat, globalIsDc: globalThis.__fudActiveDCombat === dc,
      formula: item?.system?.props?.target_eligibility ?? null, sourceFormula: item?._source?.system?.props?.target_eligibility ?? null,
      enemiesBaked: (ms?.eligible?.enemies ?? []).length, entries, gm, expected: entries.filter((e) => !e.self && e.liveLeft > 0).map((e) => e.name).sort() };
    p6Keep[A.id] = { allies, snap, zActor: zc ? actorOf(zc) : null, item };
  };
  const wrapIC = () => {
    const ic = dirOf()?.intentChannel; if (!ic || ic.__p6Wrapped) return;
    const o = ic.broadcastMenuOpen;
    ic.broadcastMenuOpen = function (args, ...rest) {
      try { if (bakeArm && args?.menuSpec?.kind === "compose-action") { captureBake(args); return; } } catch (x) { P6.bakeErrors.push("capture: " + String(x?.stack ?? x).slice(0, 300)); }
      return o.call(this, args, ...rest);
    };
    ic.__p6Wrapped = true; P6.bakePlumbing.icWrapped = true; P6.bakePlumbing.icRestore = () => { ic.broadcastMenuOpen = o; delete ic.__p6Wrapped; };
  };
  // decline a Dance frame: every name Zarg could spend it on is blocked for the sim brain under the engine's own turn key
  // (enemy-autopilot.js freeActionTurnKey: round:combatantId:free:sourceLabel#grant-ordinal), so autopilot returns null
  const decline = (dc, zc, grant, why) => {
    const snapZ = SNAP.snapshotDirectorCombatant(zc);
    const key = EA.freeActionTurnKey(dc.round, snapZ, freeActions.get(snapZ?.actorId) ?? grant);
    const names = [...new Set([...(actorOf(zc)?.items ?? [])].map((i) => i.name).concat(["Attack", "Guard", "Skill", "Spell", "Item", "Study", "Objective", "Hinder", "Inventory", "Equipment"]))];
    for (const n of names) SimMode.blockForTurn(key, n);
    P6.declines.push({ r: dc.round, why, key, blocked: names.length });
    return null;
  };
  bdApi.stop = async function (...a) { try { await p6Player(); } catch (e) { out.errors.push("p6Player: " + e); } return origBdStop.apply(this, a); };
  const acts6 = await fight("P6", [zarg6, hina6, blanche6], [{ uuid: bag.uuid, quantity: 1 }], (c, grant, dc) => {
    wrapIC();
    if (!grant) return { guard: true };
    if (strip(c.name) !== ZN) return null;
    const isDance = JSON.stringify(grant.allowedSkillRefs ?? "").toLowerCase().includes("dance") || /dance/i.test(grant.sourceLabel ?? "");
    if (!isDance) { P6.frames.push({ r: dc.round, frame: "other-free", label: grant.sourceLabel ?? null }); return null; }
    const zc = c, frame = dc.currentCombatantId === zc.id ? "turn_start" : "turn_end";
    const item = danceOf(zc);
    let pk = null, bakeId = null;
    if (bakeArm) { P6.frames.push({ r: dc.round, frame, probe: `reask-bake-${bakeArm.id}` }); return decline(dc, zc, grant, `re-ask while bake ${bakeArm.id} armed`); }
    if (!p6Live) {
      const allies = dc.combatants.filter((x) => x.side === zc.side && x !== zc && !x.isDefeatedLive() && x.turnsPerRound > 0);
      const notActed = allies.filter((x) => !has6(dc, x) && x.turnsRemaining > 0 && dc.currentCombatantId !== x.id && SE.takeTurnNextRefusal(dc, x) === null);
      if (!P6.probes.a && frame === "turn_start" && notActed.length) pk = { id: "a", target: allyPref(notActed), why: "ally has not acted, has a turn left, not current" };
      else if (P6.probes.a?.post && !P6.probes.b && frame === "turn_end" && has6(dc, zc) && !(zc.turnsRemaining > 0)) pk = { id: "b", target: zc, why: "Zarg acted this round, 0 left: self pick" };
      else if (P6.probes.b?.post && !P6.bakeArms.s && frame === "turn_start") bakeId = "s";
      else if (P6.bake.s && !P6.bakeArms.e && frame === "turn_end") bakeId = "e";
      else if (P6.delay?.appliedRound != null && !P6.probes.z && frame === "turn_end" && dc.round > P6.delay.appliedRound && has6(dc, zc) && !(zc.turnsRemaining > 0)
        && allies.length > 0 && allies.every((x) => has6(dc, x) && !(x.turnsRemaining > 0))) pk = { id: "z", target: allyPref(allies), why: "every ally (and Zarg) acted this round, 0 left" };
      else if (((P6.bake.s && !P6.bake.e) || (P6.bake.e && !P6.probes.z)) && frame === "turn_start") { P6.frames.push({ r: dc.round, frame, probe: "decline-keep-token", formula: item?.system?.props?.target_eligibility ?? null }); return decline(dc, zc, grant, "keep the Dance token for a turn_end frame"); }
    }
    if (bakeId) {
      bakeArm = { id: bakeId, r: dc.round, frame, atLen: acts6Len };
      P6.bakeArms[bakeId] = { r: dc.round, frame, decider: P6.bakePlumbing.deciderPatched, ic: P6.bakePlumbing.icWrapped,
        live: dc.combatants.filter((x) => x.side === zc.side).map((x) => `${strip(x.name)}:${x.turnsPerRound}/${x.turnsRemaining}${has6(dc, x) ? ":acted" : ""}`) };
      P6.frames.push({ r: dc.round, frame, probe: `bake-${bakeId}`, formula: item?.system?.props?.target_eligibility ?? null });
      return decline(dc, zc, grant, `bake ${bakeId}`);
    }
    P6.frames.push({ r: dc.round, frame, probe: pk?.id ?? (p6Live ? `reask-${p6Live.id}` : bakeArm ? `reask-bake-${bakeArm.id}` : "filler"), formula: item?.system?.props?.target_eligibility ?? null });
    if (!pk) { if (p6Live) P6.reasks.push({ r: dc.round, frame, during: p6Live.id }); return { skill: "Lion Dance", targets: "self", free: true }; }
    const t = pk.target;
    let pool = null;
    try { const r = TS.surveyActionTargets({ dCombat: dc, performer: SNAP.snapshotDirectorCombatant(zc), action: item }); pool = { ok: r.ok, reason: r.reason ?? null, names: (r.eligible ?? []).map((e) => strip(e.name)).sort() }; } catch (x) { pool = { error: String(x) }; }
    p6Live = {
      id: pk.id, frame, round: dc.round, target: strip(t.name), precondition: pk.why, atI: acts6Len, skipOwnGuard: frame === "turn_start", trace: [], toasts: [], lines: [],
      pre: { target: snapC(t, dc), zarg: snapC(zc, dc), currentSide: dc.currentSide, actedThisRound: [...(acted6[dc.round] ?? [])], refusal: SE.takeTurnNextRefusal(dc, t),
        formula: item?.system?.props?.target_eligibility ?? null, sourceFormula: item?._source?.system?.props?.target_eligibility ?? null, itemId: item?.id ?? null,
        pool, zargMp: mpOf(zc), zargAEs: aes(zc), isDirectorCombat: dc instanceof DCM.DirectorCombat, harnessCombat: !!dc.__isHarnessCombat,
        allies: dc.combatants.filter((x) => x.side === zc.side && x !== zc).map((x) => ({ ...snapC(x, dc), engineActed: has6(dc, x), refusal: SE.takeTurnNextRefusal(dc, x) })),
        zargEngineActed: has6(dc, zc) },
    };
    P6.probes[pk.id] = p6Live;
    return { skill: "Ouroboros Dance", targets: [t.tokenUuid ?? t.tokenDoc?.uuid], free: true };
  }, async (e, dc, acts) => {
    acts6Len = acts.length;
    if (dc && e.round > P6.maxRound) P6.maxRound = e.round;
    if (bakeArm && e.i >= bakeArm.atLen) { P6.bakeMissed[bakeArm.id] = { armed: { ...bakeArm }, firstActionAfter: `${e.round}:${e.who}:${e.name}` }; bakeArm = null; }
    // z set-up: once bake e is captured, give Zarg the real Delayed status (acts after everyone in Normal) from the next round
    if (P6.bake.e && !P6.delay && dc) {
      P6.delay = { appliedRound: dc.round, after: `${e.round}:${e.who}:${e.name}` };
      try { const [ae] = await actorOf(zcOf(dc)).createEmbeddedDocuments("ActiveEffect", [{ name: "Delayed", statuses: ["delayed"], img: "icons/svg/clockwork.svg" }]); P6.delay.ae = ae; P6.delay.applied = !!ae; }
      catch (x) { out.errors.push("P6 delay apply: " + x); }
    }
    if (P6.probes.z?.post && P6.delay?.ae && !P6.delay.removedRound && dc) {
      P6.delay.removedRound = dc.round; try { await P6.delay.ae.delete(); } catch (x) { out.errors.push("P6 delay remove: " + x); }
    }
    const L = p6Live;
    if (e.who === ZN && /Ouroboros Dance/.test(e.name)) {
      if (L && !L.declared) L.declared = { i: e.i, round: e.round, targets: e.targets }; else P6.unscriptedOuroboros++;
      return;
    }
    if (!L || !dc || e.name !== "Guard" || e.i < L.atI) return;
    if (L.declared && L.skipOwnGuard && e.who === ZN && e.i > L.declared.i) { L.skipOwnGuard = false; L.ownGuardSkipped = e.i; return; }
    if (L.id === "a" && !L.declared) return;                                     // a must declare first; a stall shows as "never posted"
    const zc = zcOf(dc), t = byName(dc, L.target);
    L.post = { nextGuard: e.who, nextGuardRound: e.round, zargMp: mpOf(zc), zargAEs: aes(zc), target: snapC(t, dc), zarg: snapC(zc, dc) };
    L.mpDelta = L.post.zargMp - L.pre.zargMp;
    p6Live = null;
  }, 9);
  bdApi.stop = origBdStop;
  try { if (P6.bakePlumbing.deciderPatched) SPEC.deciderUserIdForActor = origDecider; P6.bakePlumbing.deciderRestored = SPEC?.deciderUserIdForActor === origDecider; } catch (x) { out.errors.push("P6 decider restore: " + x); }
  try { P6.bakePlumbing.icRestore?.(); delete P6.bakePlumbing.icRestore; } catch (x) { out.errors.push("P6 ic restore: " + x); }
  if (bakeArm) { P6.bakeMissed[bakeArm.id] = { armed: { ...bakeArm }, firstActionAfter: "fight ended" }; bakeArm = null; }
  if (P6.delay) { P6.delay.aeName = P6.delay.ae?.name ?? null; delete P6.delay.ae; }
  if (p6Live) { p6Live.unfinished = true; p6Live = null; }
  out.logs.P6 = LOG.splice(0).map((l) => `${l.r}| ${l.s}`);
  P6.outcome = out.outcomes?.P6 ?? null;
  P6.guardRounds = [...new Set(acts6.filter((a) => a.name === "Guard").map((a) => a.round))].sort((x, y) => x - y);

  const pa = P6.probes.a, pb = P6.probes.b;
  const det = (p) => p ? { id: p.id, round: p.round, frame: p.frame, target: p.target, pre: p.pre, declared: p.declared ?? null, post: p.post ?? null, mpDelta: p.mpDelta, lines: p.lines, toasts: p.toasts, unfinished: !!p.unfinished } : { notReached: true, frames: P6.frames, reasks: P6.reasks };
  ok("P6 precondition: the P6 Zarg Lean's Dance copy KEEPS the stored formula (F_NEW, system and _source)", P6.leanDance.found && P6.leanDance.stored === F_NEW && P6.leanDance.source === F_NEW, P6.leanDance);
  ok("P6 no Ouroboros Dance the probe did not order", P6.unscriptedOuroboros === 0, { unscripted: P6.unscriptedOuroboros, acts: out.acts.P6?.slice(0, 30) });
  // a. legal pick
  ok("P6.a precondition: real DirectorCombat, turn_start frame (Zarg acting-now), target has not acted, has a turn, refusal null, IN the stored-formula pool; the engine's copy stores F_NEW",
    !!pa && pa.frame === "turn_start" && pa.pre.zarg.current && pa.pre.isDirectorCombat && !pa.pre.harnessCombat && !pa.pre.actedThisRound.includes(pa.target) && pa.pre.target.left > 0 && !pa.pre.target.current
      && pa.pre.refusal === null && pa.pre.formula === F_NEW && pa.pre.sourceFormula === F_NEW && !!pa.pre.pool?.ok && pa.pre.pool.names.includes(pa.target) && !pa.pre.pool.names.includes(ZN), det(pa));
  ok("P6.a legal pick DECLARES and RESOLVES: Ouroboros declared on the target, engine FORCED line, the very next turn is the target (same round), no refusal",
    !!pa?.declared && pa.declared.targets.length === 1 && pa.declared.targets[0] === pa.target && pa.lines.some((l) => l.includes("FORCED next turn") && l.includes(pa.target))
      && !pa.lines.some((l) => /refused/.test(l)) && pa.post?.nextGuard === pa.target && pa.post.nextGuardRound === pa.round, det(pa));
  ok("P6.a the cast PAID: Zarg's MP went down", !!pa?.post && Number.isFinite(pa.mpDelta) && pa.mpDelta < 0, { mpBefore: pa?.pre?.zargMp, mpAfter: pa?.post?.zargMp, mpDelta: pa?.mpDelta });
  // b. self pick at turn_end: bounced at TARGET
  const BOUNCE = /resolveActionTargets: pick left ZERO eligible targets for Zarg Lean.*bouncing \(no_eligible\)/;
  const EMPTY_POOL = /No eligible .* on this scene/;
  const FORFEIT = /FREE_ACTION_WINDOW: free action .* FORFEITED \(no eligible target\)/;
  if (pb) P6.bBounce = { bounceLines: pb.trace.filter((t) => BOUNCE.test(t)), emptyPoolToasts: pb.toasts.filter((t) => EMPTY_POOL.test(t)), toasts: pb.toasts,
    forfeitLines: pb.trace.filter((t) => FORFEIT.test(t)), freeActionLines: pb.trace.filter((t) => /FREE_ACTION_WINDOW|TARGET_BACK|no_eligible|re-declare|bounce/i.test(t)).slice(0, 20),
    reasksDuringB: P6.reasks.filter((x) => x.during === "b"), costLines: pb.trace.filter((t) => /consume|cost|MP/i.test(t)).slice(0, 10) };
  ok("P6.b precondition: turn_end frame, Zarg acted this round (engine line) with 0 left, the stored-formula pool is non-empty and EXCLUDES Zarg (a forbidden self pick)",
    !!pb && pb.frame === "turn_end" && pb.target === ZN && pb.pre.actedThisRound.includes(ZN) && pb.pre.zarg.left === 0 && pb.pre.formula === F_NEW && !!pb.pre.pool?.ok && pb.pre.pool.names.length > 0 && !pb.pre.pool.names.includes(ZN), det(pb));
  ok("P6.b self pick BOUNCED at TARGET: never declared, the engine logged 'pick left ZERO eligible targets ... bouncing (no_eligible)' and warned the table",
    !!pb && !pb.declared && pb.trace.some((t) => BOUNCE.test(t)) && pb.toasts.some((t) => /^warn: No eligible target left for this action/.test(t)), { ...det(pb), bounce: P6.bBounce });
  ok("P6.b no cost paid: Zarg's MP at the next turn == MP at the frame",
    !!pb?.post && pb.post.zargMp === pb.pre.zargMp, { mpBefore: pb?.pre?.zargMp, mpAfter: pb?.post?.zargMp, aesBefore: pb?.pre?.zargAEs, aesAfter: pb?.post?.zargAEs });
  ok("P6.b the free action is FORFEITED (sim performer: no real choice) or returned to the performer, as the engine does",
    !!pb && (pb.trace.some((t) => FORFEIT.test(t)) || P6.reasks.some((x) => x.during === "b")), P6.bBounce ?? null);
  ok("P6.b the fight CONTINUES: Guards in at least the two rounds after the bounce round, outcome not stalled, no P6 error",
    !!pb && P6.guardRounds.includes(pb.round + 1) && P6.guardRounds.includes(pb.round + 2) && !!P6.outcome && P6.outcome !== "stalled" && !out.errors.some((x) => /^P6/.test(x)),
    { bounceRound: pb?.round, guardRounds: P6.guardRounds, outcome: P6.outcome, maxRound: P6.maxRound });

  // ---- the engine's own DECLARE bake (menuSpec) at a turn_start (s) and a turn_end (e) Dance frame
  const sameA = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
  const BK = P6.bake, PLB = P6.player?.frames ?? {};
  const bdet = (id) => ({ arm: P6.bakeArms[id] ?? null, bake: BK[id] ?? null, player: PLB[id] ?? null, missed: P6.bakeMissed[id] ?? null, plumbing: P6.bakePlumbing, errors: P6.bakeErrors, declines: P6.declines.slice(0, 12), frames: P6.frames });
  const bakeReal = (b) => !!b && b.kind === "compose-action" && b.snapIsZarg && b.deciderCalls > 0 && b.isDirectorCombat && !b.harnessCombat && b.formula === F_NEW && b.sourceFormula === F_NEW;
  const fresh = (b) => b.entries.length > 0 && b.entries.every((x) => x.bakedLeftType === "number" && x.bakedLeft === x.liveLeft);
  ok("P6.bake plumbing: Spectator.deciderUserIdForActor patched (armed-only) and restored, intentChannel.broadcastMenuOpen wrapped and restored, no capture error",
    P6.bakePlumbing.deciderPatched && P6.bakePlumbing.deciderRestored && P6.bakePlumbing.icWrapped && !("icRestore" in P6.bakePlumbing) && P6.bakeErrors.length === 0, { plumbing: P6.bakePlumbing, errors: P6.bakeErrors });
  ok("P1 precondition (engine bake, turn_start s): the compose-action menuSpec the engine built for Zarg's declined Dance at a turn_start frame (Zarg current) was CAPTURED; every eligible.allies entry has typeof turnsRemaining === \"number\" and equals the live counter at that instant (FRESH bake)",
    bakeReal(BK.s) && BK.s.armedFrame === "turn_start" && BK.s.currentIsZarg && fresh(BK.s), bdet("s"));
  ok("P1 precondition (engine bake, turn_end e): same at a turn_end frame (Zarg not current, acted): typeof turnsRemaining number on every entry, == live; Zarg's own baked left == 0 (post-nextTurn) though it was 1 in bake s",
    bakeReal(BK.e) && BK.e.armedFrame === "turn_end" && !BK.e.currentIsZarg && fresh(BK.e) && BK.e.entries.find((x) => x.self)?.bakedLeft === 0 && BK.s?.entries?.find((x) => x.self)?.bakedLeft === 1, bdet("e"));
  ok("P6.bake player-style precondition: the player list was computed from the CAPTURED menuSpec at stop: director halted, __fudActiveDCombat null before and after, director: null, every baked token resolves, no error",
    !!P6.player && P6.player.globalNullAtStart === true && P6.player.globalNullAtEnd === true && !P6.player.error && ["s", "e"].every((id) => PLB[id]?.tokensResolve === true && PLB[id]?.formula === F_NEW),
    { halted: P6.player?.halted, haltError: P6.player?.haltError, nullStart: P6.player?.globalNullAtStart, nullEnd: P6.player?.globalNullAtEnd, error: P6.player?.error, frames: PLB });
  const fairyOf = (b) => b?.entries?.find((x) => x.perRound === 0 && !x.self) ?? null;
  ok("A1 (bake s, natural): an ally with 1 left is LISTED on the player list (from the menuSpec) and on the GM survey; player list == GM list == {allies with live left > 0, minus self}",
    !!BK.s && !!PLB.s && BK.s.entries.some((x) => !x.self && x.liveLeft === 1 && x.perRound === 1 && PLB.s.new?.includes(x.name) && BK.s.gm?.names?.includes(x.name))
      && sameA(PLB.s.new, BK.s.gm?.names) && sameA(BK.s.gm?.names, BK.s.expected), bdet("s"));
  ok("A2 (bake s and e, natural): the 0-turn Fairy (turnsPerRound 0) is ABSENT from the player and GM lists; takeTurnNextRefusal(Fairy) === null recorded (looser by design)",
    ["s", "e"].every((id) => { const f = fairyOf(BK[id]); return !!f && f.liveLeft === 0 && !PLB[id]?.new?.includes(f.name) && !BK[id].gm?.names?.includes(f.name) && f.refusal === null; }),
    { s: fairyOf(BK.s), e: fairyOf(BK.e), playerS: PLB.s?.new, playerE: PLB.e?.new, gmS: BK.s?.gm?.names, gmE: BK.e?.gm?.names });
  ok("A6 (bake e, natural): turn_end with the dancer at 0 left: dancer absent from both lists, player == GM == {allies with live left > 0, minus self} (post-nextTurn counters)",
    !!BK.e && !!PLB.e && BK.e.entries.find((x) => x.self)?.liveLeft === 0 && !PLB.e.new?.includes(ZN) && !BK.e.gm?.names?.includes(ZN) && sameA(PLB.e.new, BK.e.gm?.names) && sameA(BK.e.gm?.names, BK.e.expected), bdet("e"));
  ok("A5 control (bake s and e): turnsRemaining DELETED from the menuSpec entries -> the player list goes EMPTY (the baked value drives the result; the gate fails closed); formula \"\" on the same entries is NOT empty (the control can fail)",
    ["s", "e"].every((id) => Array.isArray(PLB[id]?.newNoLeft) && PLB[id].newNoLeft.length === 0 && (PLB[id]?.noneNoLeft?.length ?? 0) > 0 && (PLB[id]?.new?.length ?? 0) > 0),
    { s: PLB.s, e: PLB.e });

  // ---- z: every ally at 0 left, a live Ouroboros on an ally with the stored formula: RECORD the no-eligible outcome
  const pz = P6.probes.z;
  if (pz) P6.zOutcome = { declared: !!pz.declared, bounceLines: pz.trace.filter((t) => /ZERO eligible|no_eligible|No eligible/i.test(t)).slice(0, 8), toasts: pz.toasts,
    forfeitLines: pz.trace.filter((t) => FORFEIT.test(t)), mpBefore: pz.pre.zargMp, mpAfter: pz.post?.zargMp ?? null, aesBefore: pz.pre.zargAEs, aesAfter: pz.post?.zargAEs ?? null, lines: pz.lines, next: pz.post ? `${pz.post.nextGuardRound}:${pz.post.nextGuard}` : null };
  ok("A6 z precondition: real DirectorCombat, turn_end, Zarg acted with 0 left, EVERY ally acted with 0 left (Fairy 0/0 present), stored formula; the stored-formula GM pool is EMPTY",
    !!pz && pz.frame === "turn_end" && pz.pre.isDirectorCombat && !pz.pre.harnessCombat && pz.pre.zargEngineActed && pz.pre.zarg.left === 0 && pz.pre.formula === F_NEW
      && pz.pre.allies.filter((x) => !x.defeated && x.perRound > 0).length > 0 && pz.pre.allies.filter((x) => !x.defeated && x.perRound > 0).every((x) => x.engineActed && x.left === 0)
      && pz.pre.allies.some((x) => x.perRound === 0) && !pz.pre.pool?.error && Array.isArray(pz.pre.pool?.names) && pz.pre.pool.names.length === 0, det(pz));
  ok("A6 z outcome: no Ouroboros declared, a 'no eligible' message reached the table, nothing spent (MP at the next turn == MP at the frame), no take_turn_next",
    !!pz && !pz.declared && !!pz.post && pz.post.zargMp === pz.pre.zargMp && pz.toasts.some((t) => /no eligible/i.test(t)) && !pz.lines.some((l) => /FORCED next turn/.test(l)),
    { ...det(pz), outcome: P6.zOutcome ?? null, delay: P6.delay ? { appliedRound: P6.delay.appliedRound, applied: P6.delay.applied, removedRound: P6.delay.removedRound ?? null } : null });
}

// =====================================================================================================
// P3 assertions. A frame that was never reached FAILS its step (detail says so); nothing is skipped.
// =====================================================================================================
{
  const FR = P3.frames, PLf = (f) => P3.player?.frames?.find((x) => x.i === f?.i) ?? null;
  const brief = (f) => f ? { i: f.i, r: f.r, frame: f.frame, entries: f.entries.map((e) => `${e.name}${e.self ? "(self)" : ""}:${e.refusal ?? "-"}:acted${e.bakedActed}/left${e.bakedLeft}`), expected: f.expected, gmNew: f.gm.new?.names, gmActed: f.gm.acted?.names, gmNone: f.gm.none?.names, player: PLf(f) } : null;
  const frameList = () => FR.map((f) => `${f.r}:${f.frame}:${f.entries.map((e) => `${e.name}=${e.refusal ?? "-"}/${e.bakedLeft}`).join(",")}`);
  const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
  const step = (n, f, pred, extra) => { if (!f) return ok(n, false, { notReached: true, frames: frameList(), captureErrors: P3.captureErrors }); let v = false; try { v = pred(f); } catch (e) { v = false; extra = { threw: String(e) }; } ok(n, v, { ...brief(f), ...(extra ?? {}) }); };
  const selfName = (f) => f.entries.find((e) => e.self)?.name;
  // ---- 1. preconditions
  ok("P3.1a precondition: every captured Dance frame is a real DirectorCombat (not __isHarnessCombat), published as the GM global; no capture error",
    FR.length > 0 && P3.captureErrors.length === 0 && FR.every((f) => (f.isDirectorCombat || f.combatClass === "DirectorCombat") && !f.harnessCombat && f.globalIsDc),
    { frames: FR.map((f) => ({ i: f.i, r: f.r, frame: f.frame, combatClass: f.combatClass, instanceofDirectorCombat: f.isDirectorCombat, harness: f.harnessCombat, globalIsDc: f.globalIsDc })), captureErrors: P3.captureErrors });
  const WS = P3.worldStored;
  ok("P3.1b precondition: the world STORES the formula (Zarg's Dance, the world item, the Dancer template: exactly F_NEW, not null/blank)",
    !!WS && [WS.zarg, WS.worldItem, WS.dancerTemplate].every((x) => x && x.name === "Ouroboros Dance" && x.stored === F_NEW), WS);
  ok("P1 precondition: Zarg Lean's Dance copy (runner-only actor) had the stored formula and was BLANKED at creation, so P1 still reaches the RESOLVE refusal",
    P1.leanDance?.found && P1.leanDance.storedBefore === F_NEW && FR.length > 0 && FR.every((f) => f.item?.leanDanceFormula === ""), { leanDance: P1.leanDance, perFrame: FR.map((f) => f.item?.leanDanceFormula) });
  ok("P3.1b the survey's \"new\" action IS Zarg's real WORLD Dance item (Actor.Z4CFy505cD3nzl1W.Item.bik5TL6rLy0NerM9), its STORED formula == F_NEW (system and _source) at every frame; controls acted/\"\" are in-memory clones outside the collection",
    FR.length > 0 && FR.every((f) => f.item && f.item.parent === "Zarg" && f.item.parentIsWorldZarg && f.item.collectionHasOriginal && f.item.sameIdAsWorld && f.item.storedFormula === F_NEW && f.item.sourceFormula === F_NEW
      && f.clones.new?.isOriginal && f.clones.new?.inCollection && f.clones.new?.formula === F_NEW
      && f.clones.acted?.formula === F_ACTED && f.clones.none?.formula === F_NONE && ["acted", "none"].every((k) => !f.clones[k].isOriginal && !f.clones[k].inCollection && f.clones[k].sameId)),
    { item: FR[0]?.item, clones: FR[0]?.clones, frames: FR.map((f) => f.item?.storedFormula) });
  const bad = FR.flatMap((f) => f.entries.filter((e) => !(typeof e.bakedActed === "number" && typeof e.bakedLeft === "number" && e.bakedActed === e.liveActed && e.bakedLeft === e.liveLeft && e.bakedActed === (REFUSED.has(e.refusal) ? 1 : 0))).map((e) => ({ r: f.r, frame: f.frame, ...e })));
  ok("P3.1c precondition: every entry of the real snapshotEligibleTargetsFromDCombat list has NUMERIC actedThisRound/turnsRemaining equal to the live values (and acted == refusal in {acting-now, already-acted})",
    FR.length > 0 && FR.every((f) => f.entries.length > 0) && bad.length === 0, { mismatches: bad, entriesChecked: FR.reduce((n, f) => n + f.entries.length, 0) });
  // anchor: the engine's own turn log and the live counters agree (an engine-acted 1-per-round creature has 0 left)
  const logOff = FR.flatMap((f) => f.entries.filter((e) => e.engineActed && e.perRound === 1 && e.liveLeft !== 0).map((e) => ({ r: f.r, frame: f.frame, ...e })));
  ok("P3.1d precondition: the engine's turn log ('nextTurn: X acted') and the live counters agree at every frame (every engine-acted 1-per-round creature has 0 left)",
    FR.length > 0 && logOff.length === 0, { off: logOff });
  // ---- 2. frames (picked from the real run by the live state, not by round number)
  const F1 = FR.find((f) => f.frame === "turn_start" && f.currentIsZarg && f.entries.some((e) => e.self && e.refusal === "acting-now") && f.entries.some((e) => !e.self && e.refusal === null && e.liveLeft === 1));
  const F2 = FR.find((f) => f.frame === "turn_end" && f.entries.some((e) => !e.self && e.refusal === "already-acted" && e.engineActed));
  const F3 = FR.find((f) => f.ko?.revived && f.r >= f.ko.revivedRound && f.entries.some((e) => e.name === f.ko.name && e.refusal === null && e.lastActedRound !== f.r && e.bakedLeft === 0 && e.perRound >= 1));
  const fairy = (f) => f?.entries?.find((e) => !e.self && e.perRound === 0) ?? null;
  const FF = FR.find((f) => !!fairy(f));
  P3.framesUsed = { F1: F1 ? `${F1.r}:${F1.frame}` : null, F2: F2 ? `${F2.r}:${F2.frame}` : null, F3: F3 ? `${F3.r}:${F3.frame}` : null, FF: FF ? `${FF.r}:${FF.frame}` : null };
  step("P3.2a (A1) turn_start (Zarg acting-now): GM survey excludes Zarg, lists every ally with 1 left, == {allies with live left > 0, minus self}", F1,
    (f) => f.gm.new?.ok && !f.gm.new.names.includes(selfName(f)) && f.entries.filter((e) => !e.self && e.liveLeft > 0).every((e) => f.gm.new.names.includes(e.name)) && same(f.gm.new.names, f.expected));
  step("P3.2b (A4) turn_end after allies acted (engine 'acted' line, 0 left): GM survey excludes them and Zarg, == {allies with live left > 0, minus self}", F2,
    (f) => f.gm.new?.ok && !f.gm.new.names.includes(selfName(f)) && f.entries.some((e) => !e.self && e.engineActed && e.liveLeft === 0)
      && f.entries.filter((e) => !e.self && e.engineActed).every((e) => !f.gm.new.names.includes(e.name)) && same(f.gm.new.names, f.expected));
  step("P3.2c (A3) REVIVED ally (KO'd last round, revived this round, 1/round, 0 left, never acted this round): NOT listed by the GM survey; takeTurnNextRefusal === null recorded (looser by design)", F3,
    (f) => { const k = f.entries.find((e) => e.name === f.ko.name); return !!f.gm.new?.ok && !!k && k.liveLeft === 0 && !k.engineActed && k.refusal === null && !f.gm.new.names.includes(f.ko.name) && same(f.gm.new.names, f.expected); },
    { revived: F3 ? F3.entries.find((e) => e.name === F3.ko.name) : null });
  step("P3.2e (A2) the 0-turn Fairy (turnsPerRound 0): NOT listed by the GM survey at ANY frame; takeTurnNextRefusal(Fairy) === null recorded (looser by design)", FF,
    () => FR.filter((f) => fairy(f)).every((f) => fairy(f).liveLeft === 0 && fairy(f).refusal === null && f.gm.new?.ok && !f.gm.new.names.includes(fairy(f).name)),
    { fairyPerFrame: FR.map((f) => fairy(f) ? `${f.r}:${f.frame}:left${fairy(f).liveLeft}:refusal=${fairy(f).refusal}:inGm=${!!f.gm.new?.names?.includes(fairy(f).name)}` : `${f.r}:${f.frame}:none`) });
  const offF = FR.filter((f) => !(f.gm.new?.ok && same(f.gm.new.names, f.expected)));
  ok("P3.2d every captured Dance frame: GM survey (stored formula) == {allies with live turnsRemaining > 0, minus self}", FR.length > 0 && offF.length === 0, { frames: FR.length, off: offF.map(brief) });
  // ---- 3. player-style compose
  const PL = P3.player;
  ok("P3.3a player precondition: bdApi.stop wrapped, director halted, __fudActiveDCombat null before AND after, director: null, every captured token still resolves, every baked turnsRemaining is a number, no error",
    P3.stopWrapped && !!PL && PL.halted !== undefined && PL.globalNullAtStart === true && PL.globalNullAtEnd === true && !PL.error && PL.frames.length === FR.length && PL.frames.every((x) => x.tokensResolve && x.leftTypes.length > 0 && x.leftTypes.every((t) => t === "number")),
    PL ? { halted: PL.halted, haltError: PL.haltError, nullStart: PL.globalNullAtStart, nullEnd: PL.globalNullAtEnd, error: PL.error, frames: PL.frames.length, tokensResolve: PL.frames.map((x) => x.tokensResolve), leftTypes: PL.frames.map((x) => x.leftTypes) } : { player: null, note: "bdApi.stop was never called with the director running" });
  for (const [k, f] of [["F1", F1], ["F2", F2], ["F3", F3], ["FF", FF]]) {
    step(`P3.3b ${k} player filterTargetEligibility (vars from the baked list) == GM survey set`, f, (x) => same(PLf(x)?.sets?.new, x.gm.new?.names));
  }
  const offP = FR.filter((f) => !same(PLf(f)?.sets?.new, f.gm.new?.names));
  ok("P3.3b every captured frame: player set == GM survey set", FR.length > 0 && !!PL && offP.length === 0, { off: offP.map(brief) });
  // headless pick with the forbidden creature FIRST: never picks it; picks one member of the gate set, or nothing when that set is empty
  const pickOk = (f, p) => !!p && !!p.forbidden && p.orderFirst === p.forbidden && !p.pick.new.picked.includes(p.forbidden) && p.pick.new.picked.every((n) => f.gm.new.names.includes(n))
    && (f.gm.new.names.length === 0 ? p.pick.new.picked.length === 0 : (!p.pick.new.cancelled && p.pick.new.picked.length === 1));
  step("P3.3c F2 player headless pick (resolveTargetsForSource, director null) with the ACTED ally placed FIRST does not pick it", F2,
    (f) => { const p = PLf(f); return !!p && !p.forbiddenIsSelf && pickOk(f, p); });
  step("P3.3c F3 player headless pick with the REVIVED ally (0 left) placed FIRST does not pick it", F3,
    (f) => { const p = PLf(f); return !!p && p.forbidden === f.ko.name && pickOk(f, p); });
  step("P3.3c F1 player headless pick with a 0-left creature (Fairy) placed FIRST does not pick it", F1,
    (f) => { const p = PLf(f); return !!p && p.forbidden === fairy(f)?.name && pickOk(f, p); });
  // ---- 4. controls
  step("P3.4a control formula \"\" (F2): the acted ally IS in the player set and IS picked (the test can fail)", F2,
    (f) => { const p = PLf(f); return !!p && p.sets.none.includes(p.forbidden) && same(p.pick.none.picked, [p.forbidden]) && f.gm.none?.names.includes(p.forbidden); });
  step("P3.4b ACTED_THIS_ROUND still evaluates (in-memory clone, F2): excludes every engine-acted ally and Zarg, lists the never-acting Fairy; the \"\" control lists the acted allies", F2,
    (f) => { const acted = f.entries.filter((e) => !e.self && e.engineActed).map((e) => e.name); const fy = fairy(f);
      return !!f.gm.acted?.ok && acted.length > 0 && acted.every((n) => !f.gm.acted.names.includes(n) && f.gm.none?.names?.includes(n)) && !f.gm.acted.names.includes(selfName(f)) && !!fy && f.gm.acted.names.includes(fy.name); },
    { gmActed: F2?.gm?.acted, gmNone: F2?.gm?.none });
  step("P3.4c (A5) control (F1, builder list): turnsRemaining DELETED from the player entries -> the stored formula's player set is EMPTY; formula \"\" on the same entries is not", F1,
    (f) => { const p = PLf(f); return !!p && p.sets.new.length > 0 && Array.isArray(p.sets.newNoLeft) && p.sets.newNoLeft.length === 0 && p.sets.noneNoLeft.length > 0; });
  // ---- 5. section D
  const D = P3.d;
  ok("P3.5a precondition: an UNLINKED performer (synthetic actor uuid != world actor uuid) given as a plain snapshot (no actor, no performerActor)",
    !!D && !D.missing && D.actorLink === false && D.synthIsToken && !!D.synthUuid && D.synthUuid !== D.baseUuid && !D.plainHasActor && D.plainCombatantId, D);
  ok("P3.5b survey of an in-memory 'One creature' skill with IS_SOURCE == 0: the performer itself is excluded (listed without the formula)",
    !!D && !D.missing && D.withFormula?.ok && D.noFormula?.ok && D.noFormula.names.includes(D.performer) && !D.withFormula.names.includes(D.performer)
      && same(D.withFormula.names, D.noFormula.names.filter((n) => n !== D.performer)), D);
  ok("P3.5c control: the pre-fix answer (the WORLD actor as performer) does NOT exclude self (the test can fail)",
    !!D && !D.missing && !!D.baseActorPerformer && D.baseActorPerformer.names.includes(D.performer), D?.baseActorPerformer ?? null);
}

console.log = origLog; console.warn = origCWarn; console.error = origCErr; notes.info = origInfo; notes.warn = origWarn; notes.error = origErr;
out.verdict = out.fails.length === 0 && out.errors.length === 0 ? "PASS" : "FAIL";
return out;
