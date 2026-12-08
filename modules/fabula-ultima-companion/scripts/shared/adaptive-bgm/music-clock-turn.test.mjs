// Adaptive BGM step 4e: the music's own server-clock estimate (shared-clock.js) and the turn status a client has at ready
// (music-state.js adoptTurnFromFlag / onTurnStatus / resolveStart).
//   node scripts/shared/adaptive-bgm/music-clock-turn.test.mjs      (from modules/fabula-ultima-companion)
// Pure: a fake perf clock and fake exchanges for the clock; stand-in docs / engine for the turn status. No Foundry, no audio.
const listeners = new Map();
globalThis.Hooks = {
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
  once() {}, off() {}, callAll(name, ...args) { for (const fn of listeners.get(name) ?? []) fn(...args); return true; },
};
const NOW = 5000000;
globalThis.game = { user: { id: "P", isGM: false }, users: { activeGM: { id: "G" } }, playlists: [], scenes: { get: () => null }, modules: { get: () => null }, paused: false, time: { serverTime: NOW } };
globalThis.canvas = { scene: null };

const { SharedClock, CLOCK_CONFIG } = await import("./shared-clock.js");
const MS = await import("./music-state.js");
const D = await import("./nidhogg-music-director.js");
const { NIDHOGG_SCORE: score } = await import("./score-nidhogg.js");

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.error(`FAIL ${n}${d ? "  " + d : ""}`); } };
const eq = (n, a, b) => ok(`${n} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));
const near = (n, a, b, tol) => ok(`${n} (got ${a}, want ${b} +- ${tol})`, Number.isFinite(a) && Math.abs(a - b) <= tol);

// ------------------------------------------------------------------------------------------------------------------
// Clock. True server time = perf + OFF. An exchange: request leaves at t0, reaches the server after `up` ms (serverTime =
// floor(server time then), as Foundry's Date.now()), the ack is processed after `down` more ms (a busy page = a big `down`).
const OFF = 1765000000123.4;
function rig({ playing = false, frozen = false, foundryErr = -362, config = {} } = {}) {
  const S = { perf: 1000, playing, frozen, foundryErr, events: [] };
  S.clock = new SharedClock({
    perfNow: () => S.perf, foundryNow: () => S.perf + OFF + S.foundryErr,
    isPlaying: () => S.playing, isFrozen: () => S.frozen, onEvent: (e) => S.events.push(e), config,
  });
  S.exchange = (up, down) => { const t0 = S.perf; const srv = Math.floor(t0 + up + OFF); S.perf += up + down; return S.clock.addSample(t0, S.perf, srv); };
  S.advance = (ms) => { S.perf += ms; };
  S.err = () => S.clock.now() - (S.perf + OFF);   // the music clock's error now (ms)
  return S;
}
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

{ // fallback before any sample = Foundry's estimate
  const S = rig();
  eq("unlocked: source foundry", S.clock.source, "foundry");
  near("unlocked: now() = Foundry's estimate (its -362 ms error)", S.err(), -362, 1e-6);
  S.foundryErr = -293; near("unlocked: Foundry's re-sync jump passes through (fallback only)", S.err(), -293, 1e-6);
}
{ // jittery round trips (0.3..2.5 ms each way) + busy outliers: the min-rtt sample wins
  const S = rig();
  for (let i = 0; i < 12; i++) {
    const busy = i % 4 === 1;
    S.exchange(0.3 + rnd() * 2.2, busy ? 60 + rnd() * 90 : 0.3 + rnd() * 2.2);
    S.advance(80);
  }
  eq("jitter: locked on the server pings", [S.clock.locked, S.clock.source], [true, "server-ping"]);
  ok("jitter: the best sample is a fast one (rtt < 5 ms)", S.clock.best.rtt < 5, `rtt ${S.clock.best.rtt}`);
  near("jitter: estimate within 1.5 ms of the true server clock", S.err(), 0, 1.5);
  const st = S.clock.state();
  ok("state: offset, source, quality and the Foundry difference are exposed", st.source === "server-ping" && Number.isFinite(st.offsetMs) && st.quality?.errBoundMs <= 2.5 && Math.abs(st.foundryDeltaMs - 362) < 2, JSON.stringify({ q: st.quality, f: st.foundryDeltaMs }));
}
{ // a busy outlier: rejected outright over maxRttMs; under it accepted but never chosen over a fast one
  const S = rig();
  S.exchange(1, 1); S.advance(80);
  const before = S.clock.target;
  const r1 = S.exchange(1, 600);
  eq("busy outlier over maxRttMs: rejected", [r1.accepted, S.clock.stats.rejected], [false, 1]);
  S.advance(80);
  const r2 = S.exchange(1, 150);   // its offset is ~74 ms off
  ok("busy sample under maxRttMs: kept in the window ...", r2.accepted && S.clock.samples.length === 2);
  near("... but the estimate stays on the fast sample", S.clock.target, before, 1e-9);
  near("... error still under 1.5 ms", S.err(), 0, 1.5);
}
{ // the first lock comes from a busy sample (page still loading); idle: a later fast sample snaps it
  const S = rig();
  S.exchange(1, 80); near("lock on a busy sample: off by ~ -40 ms", S.err(), -39.5, 1.5);
  eq("lock event logged with the Foundry difference", [S.events[0]?.kind, typeof S.events[0]?.vsFoundryMs], ["lock", "number"]);
  S.advance(80); S.exchange(0.8, 0.8);
  near("no music playing here: the better sample snaps at once", S.err(), 0, 1.5);
}
{ // slew while playing: never more than slewMsPerS * dt, never over 5 ms at once, converges
  const S = rig();
  S.exchange(1, 80); S.playing = true; S.advance(80); S.exchange(0.8, 0.8);
  const gap = S.clock.target - S.clock.cur;
  ok("playing: the better sample does NOT jump the clock", Math.abs(gap) > 35, `gap ${gap}`);
  let maxStep = 0, maxJump = 0, overCap = 0, prev = S.clock.now() - S.perf;
  for (let i = 0; i < 400; i++) {
    const last = S.clock.lastTick;
    S.advance(CLOCK_CONFIG.tickMs);
    const st = Math.abs(S.clock.tick()); maxStep = Math.max(maxStep, st);
    if (st > CLOCK_CONFIG.slewMsPerS * (S.perf - last) / 1000 + 1e-9) overCap++;
    const o = S.clock.now() - S.perf; maxJump = Math.max(maxJump, Math.abs(o - prev)); prev = o;
  }
  ok(`slew: every tick step <= slewMsPerS * elapsed (${CLOCK_CONFIG.slewMsPerS} ms/s)`, overCap === 0, `${overCap} over, max ${maxStep}`);
  ok(`slew: a regular tick moves at most ${CLOCK_CONFIG.slewMsPerS * CLOCK_CONFIG.tickMs / 1000} ms (first tick after the lock: its own longer dt)`, maxStep <= CLOCK_CONFIG.slewMsPerS * (CLOCK_CONFIG.tickMs + 82) / 1000 + 1e-9, `max ${maxStep}`);
  ok("slew: the clock never moves more than 5 ms at once", maxJump < 5, `max ${maxJump}`);
  near("slew: converged within 100 s (40 ms at 1 ms/s)", S.err(), 0, 1.5);
  // a throttled (hidden) tab: one tick after 60 s still moves at most slewMsPerS * maxTickDtMs
  const S2 = rig(); S2.exchange(1, 80); S2.playing = true; S2.advance(80); S2.exchange(0.8, 0.8);
  S2.clock.tick(); S2.advance(60000);
  ok("throttled tab: a 60 s tick moves at most 1 ms", Math.abs(S2.clock.tick()) <= CLOCK_CONFIG.slewMsPerS * CLOCK_CONFIG.maxTickDtMs / 1000 + 1e-9);
}
{ // frozen (show hold / landing within 1 s): no correction at all, by tick or by snap; resumes after
  const S = rig();
  S.exchange(1, 80); S.frozen = "show hold"; S.advance(80); S.exchange(0.8, 0.8);
  const cur0 = S.clock.cur;
  for (let i = 0; i < 40; i++) { S.advance(250); S.clock.tick(); }
  near("frozen + not playing: no snap and no slew for 10 s", S.clock.cur, cur0, 1e-12);
  ok("frozen ticks counted", S.clock.stats.frozenTicks >= 40);
  S.playing = true; S.frozen = false; S.advance(250); const st = S.clock.tick();
  ok("unfrozen: slews again (one capped step)", st > 0 && st <= 0.25 + 1e-9, `step ${st}`);
}
{ // hard snap: a playing client off by more than hardSnapMs (broken estimate) does not slew for minutes
  const S = rig(); S.exchange(1, 1); S.playing = true;
  S.clock.cur -= 400; S.advance(250); const st = S.clock.tick();
  near("hard snap: one step of 400 ms", st, 400, 1e-9);
  eq("hard snap logged", S.events.at(-1)?.kind, "hard-snap");
}
{ // the reference lost (server / socket gone): the last estimate is kept, never Foundry's
  const S = rig(); S.exchange(0.8, 0.8);
  const off0 = S.clock.now() - S.perf;
  S.clock.d.request = () => Promise.resolve(null);
  const r = await S.clock.sampleOnce();
  eq("no answer: a failure, nothing accepted", [r.accepted, S.clock.stats.failures], [false, 1]);
  S.advance(5 * 60000); S.foundryErr = -293;
  near("5 min later, Foundry re-synced: the music clock keeps its own estimate", S.clock.now() - S.perf, off0, 1e-9);
  eq("source stays server-ping", S.clock.source, "server-ping");
  ok("state says stale after 3 refresh periods without an answer", S.clock.state().stale === true);
}
{ // every exchange fails from the start: Foundry's estimate stays the clock (fallback)
  const S = rig({ config: { timeoutMs: 15 } });
  S.clock.d.request = () => new Promise(() => {});   // never answers
  const r = await S.clock.sampleOnce();
  eq("timeout: not accepted", r.accepted, false);
  near("never locked: the clock is Foundry's estimate", S.err(), -362, 1e-6);
  S.clock.d.request = () => Promise.resolve({ worldTime: 5 });   // an answer without serverTime (server not ready)
  eq("answer without serverTime: not accepted", (await S.clock.sampleOnce()).accepted, false);
  eq("still the fallback", S.clock.source, "foundry");
}
{ // a server restart moved its clock: three good disagreeing samples drop the old ones
  const S = rig(); S.exchange(0.8, 0.8); S.advance(100); S.exchange(0.8, 0.8);
  const shift = 500, tgt0 = S.clock.target;
  for (let i = 0; i < 3; i++) {
    S.advance(100); const t0 = S.perf; S.perf += 1.6; S.clock.addSample(t0, S.perf, Math.floor(t0 + 0.8 + OFF + shift));
    if (i === 0) near("rebase: ONE disagreeing good sample is held back (the estimate does not move)", S.clock.target, tgt0, 1e-9);
  }
  eq("rebase: logged once, two samples held before it", [S.clock.stats.rebases, S.clock.stats.held], [1, 2]);
  near("rebase: estimate follows the new server clock", S.clock.target - OFF, shift, 1.5);
}
{ // burst through the injected request (real timers, tiny gaps): sequential samples, frozen refresh skipped
  const S = rig({ config: { bootGapMs: 1 } });
  S.clock.d.request = () => { S.perf += 1; const srv = Math.floor(S.perf + OFF); S.perf += 1; return Promise.resolve({ serverTime: srv }); };
  const b = await S.clock.burst(4, "boot");
  eq("boot burst: 4 of 4 accepted", [b.got, b.of], [4, 4]);
  S.frozen = "landing within 1 s";
  const b2 = await S.clock.burst(3, "refresh");
  eq("refresh while frozen: nothing sampled", [b2.got, S.clock.stats.frozenSkips], [0, 1]);
}

// ------------------------------------------------------------------------------------------------------------------
// music-state wiring: Foundry-stamped hook times -> music clock; frozen around landings
const MID = "fabula-ultima-companion";
const EPOCH = NOW - 100000;
function mkDoc({ rec = {}, turn = null } = {}) {
  const writes = [];
  const doc = { id: "snd1", name: "Nidhogg", uuid: "PS.snd1", playing: true, writes,
    update: async (u) => { writes.push(u); }, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" },
      adaptiveState: { v: 1, epoch: EPOCH, seq: 7, section: "loopA", entry: { kind: "bar", name: "bar", from: "intro", route: "bar" }, enteredAt: NOW - 60000, anchor: { offset: 30, region: "A", then: null, handover: false, bank: "main" }, showAt: null, switchAt: NOW - 60000, xfadeS: 0.3, holdMixS: null, ...rec },
      ...(turn ? { adaptiveTurn: turn } : {}) } } };
  game.playlists = [{ sounds: [doc] }];
  return doc;
}
{
  MS._turnTest.reset();
  const P0 = performance.now(); game.time = { get serverTime() { return NOW + (performance.now() - P0); } };   // Foundry's estimate runs on, as in Foundry
  near("musicMsFromFoundry: identity while the music clock is not locked", MS.musicMsFromFoundry(NOW + 1234), NOW + 1234, 1e-9);
  // lock the module's clock 300 ms ahead of Foundry's estimate (Foundry's single ping was busy)
  const t0 = performance.now(); MS.CLOCK.addSample(t0, t0 + 1, game.time.serverTime + 300 - 0.5 + 0.5);
  near("musicMsFromFoundry: a Foundry stamp converts by the clocks' difference", MS.musicMsFromFoundry(NOW + 1234) - (NOW + 1234), 300, 2);
  const ev = { show: "nidhogg-fall", kind: "first", startedAt: NOW + 1000 };
  D.toMusicClock(ev); near("director: a show hook's startedAt is moved onto the music clock", ev.startedAt - (NOW + 1000), 300, 2);
  const s1 = ev.startedAt; D.toMusicClock(ev); near("director: never converted twice", ev.startedAt, s1, 1e-9);
  const t0r = { show: "nidhogg-army", kind: "army", t0Report: true, plannedAt: s1, startedAt: NOW + 1000 }; D.toMusicClock(t0r);
  eq("director: a t0Report keeps plannedAt (already music clock), converts startedAt", [t0r.plannedAt === s1, Math.abs(t0r.startedAt - s1) < 2], [true, true]);
  // frozen: a record landing within 1 s of the music clock's now
  const now = MS.serverNow();
  mkDoc({ rec: { switchAt: now + 800, enteredAt: now + 800 } });
  eq("clockFrozen: a landing 0.8 s ahead freezes the clock", MS._turnTest.clockFrozen(), "landing within 1 s");
  mkDoc({ rec: { switchAt: now + 1600, enteredAt: now + 1600 } });
  eq("clockFrozen: a landing 1.6 s ahead does not", MS._turnTest.clockFrozen(), false);
  mkDoc({ rec: { entry: { kind: "show", name: "return_build", from: "crystal", route: null }, showAt: now - 5000, enteredAt: now + 6000 } });
  eq("clockFrozen: a show 5 s in, landing 6 s ahead, no live engine: not frozen by the record", MS._turnTest.clockFrozen(), false);
  game.playlists = [];
}

// ------------------------------------------------------------------------------------------------------------------
// Turn status at ready (defect C, bgm-4d row 5a): a fresh page takes the GM's current status from the flag
const T = MS._turnTest;
const st = {
  enemy: { phase: "acting", side: "enemy", actorId: "nid", eligibleActorIds: [] },
  enemyPick: { phase: "picking", side: "enemy", actorId: "nid", eligibleActorIds: ["nid"] },
  partyPick: { phase: "picking", side: "party", actorId: null, eligibleActorIds: ["hina", "keren"] },
  partyAct: { phase: "acting", side: "party", actorId: "hina", eligibleActorIds: [] },
};
const curOf = (s, kind, alt, epoch = EPOCH) => ({ key: MS.turnKeyOf(s), kind, alt, status: s, epoch, at: NOW - 500 });
const modeOf = (choice, crystal = false) => MS.turnModeFor(score, choice, { crystal, choirGone: false })?.name;
// a stand-in for the AdaptiveSound resolveStart is asked about (clock: context time = server ms / 1000 - base)
const BASE = Math.floor(NOW / 1000) - 1000;
function mkSound(doc) {
  const ctxNow = () => MS.serverNow() / 1000 - BASE;
  return { _doc: doc, context: { get currentTime() { return ctxNow(); } },
    engine: { score, leadS: 0.12, paused: null, clock: { now: ctxNow }, specPosAt: (spec, dt) => ({ bank: spec.bank || "main", music: spec.offset + Math.max(0, dt), pos: spec.offset + Math.max(0, dt) }) } };
}
const join = (doc) => { T.reset(); return T.resolveStart(mkSound(doc)); };

{ // enemy turn: G is on calm-choir (enemy action n = 3), the page reloads
  const doc = mkDoc({ turn: { n: 3, key: MS.turnKeyOf(st.enemy), at: NOW - 500, cur: curOf(st.enemy, "enemyActing", 3) } });
  const r = join(doc);
  eq("join in an enemy turn: adopted the GM's status", [T.turn().choice, !!T.turn().adopted], [{ kind: "enemyActing", alt: 3 }, true]);
  eq("join in an enemy turn: the start mode is calm-choir (as G), not dragon", r?.mode, "calm-choir");
  // the HUD's late status (fetchTurnStatus) for the SAME action: no new number
  T.onTurnStatus(st.enemy);
  eq("the same status heard later from the HUD: still action 3", T.turn().choice, { kind: "enemyActing", alt: 3 });
  // ... and when the HUD status comes FIRST (before the adoption): it keeps the GM's number instead of counting a new action
  T.reset(); T.onTurnStatus(st.enemy);
  eq("HUD status first on a fresh page: the GM's number (3), not a new one", T.turn().choice, { kind: "enemyActing", alt: 3 });
  // the alternation goes on: picking, then the NEXT enemy action (same actor = same key) is number 4 -> dragon
  T.onTurnStatus(st.enemyPick); T.onTurnStatus(st.enemy);
  eq("next enemy action after a picking: number 4 (dragon)", [T.turn().choice.alt, modeOf(T.turn().choice)], [4, "dragon"]);
  // a live client whose flag update (the GM's cur for action 5) came BEFORE the HUD socket status: the GM's number
  T.onTurnStatus(st.enemyPick);
  doc.flags[MID].adaptiveTurn = { n: 5, key: MS.turnKeyOf(st.enemy), at: MS.serverNow() + 50, cur: { ...curOf(st.enemy, "enemyActing", 5), at: MS.serverNow() + 50 } };
  T.syncTurnCounter(doc);
  T.onTurnStatus(st.enemy);
  eq("flag before the HUD status on a live client: the GM's number 5 (calm-choir)", [T.turn().choice.alt, modeOf(T.turn().choice)], [5, "calm-choir"]);
}
{ // PC turns
  const docP = mkDoc({ turn: { n: 2, key: "x", at: NOW, cur: curOf(st.partyPick, "partyPicking", 0) } });
  eq("join in a PC picking turn: menu", join(docP)?.mode, "menu");
  const docA = mkDoc({ turn: { n: 2, key: "x", at: NOW, cur: curOf(st.partyAct, "partyActing", 0) } });
  eq("join while a PC acts: low", join(docA)?.mode, "low");
  const docE = mkDoc({ turn: { n: 2, key: "x", at: NOW, cur: curOf(st.enemyPick, "enemyPicking", 0) } });
  eq("join while the enemy picks: menu-high", join(docE)?.mode, "menu-high");
}
{ // guards
  const stale = mkDoc({ turn: { n: 3, key: "x", at: NOW, cur: curOf(st.enemy, "enemyActing", 3, EPOCH - 1) } });
  const r = join(stale);
  eq("a cur from an earlier track start (other epoch): ignored, the default mix", [T.turn().adopted, r?.mode], [null, "dragon"]);
  const doc = mkDoc({ turn: { n: 3, key: MS.turnKeyOf(st.enemy), at: NOW, cur: curOf(st.enemy, "enemyActing", 3) } });
  T.reset(); T.onTurnStatus(st.partyPick);
  T.syncTurnCounter(doc);
  eq("a status this client heard itself wins over the flag", T.turn().choice.kind, "partyPicking");
  const old = mkDoc({ turn: { n: 3, key: MS.turnKeyOf(st.enemy), at: NOW } });   // a pre-4e flag (no cur): still counts on
  T.reset(); T.syncTurnCounter(old, { correct: false });
  eq("a pre-4e flag: no adoption, the count continues (n + 1)", [T.turn().choice, T.turn().enemyActs], [null, 4]);
}
{ // GM writes cur at every status change; the active GM numbers on its own (never reads cur back)
  game.user = { id: "G", isGM: true };
  const doc = mkDoc({ turn: { n: 5, key: MS.turnKeyOf(st.enemy), at: NOW, cur: curOf(st.enemy, "enemyActing", 5) } });
  T.reset(); T.syncTurnCounter(doc, { correct: false, apply: false });
  T.onTurnStatus(st.partyPick); T.onTurnStatus(st.enemy);
  await T.local(doc).writes; await new Promise((r) => setTimeout(r, 5));
  const last = doc.writes.at(-1)?.[`flags.${MID}.adaptiveTurn`];
  eq("GM: an enemy action after the adopted one is number 6", T.turn().choice.alt, 6);
  eq("GM: the flag gets cur { key, kind, alt, epoch } and n", [last?.cur?.kind, last?.cur?.alt, last?.cur?.epoch, last?.n, last?.cur?.key], ["enemyActing", 6, EPOCH, 6, MS.turnKeyOf(st.enemy)]);
  const pick = doc.writes.at(-2)?.[`flags.${MID}.adaptiveTurn`];
  eq("GM: a PC status writes cur only (n untouched), every status key present", [pick?.cur?.kind, "n" in (pick ?? {}), Object.keys(pick?.cur?.status ?? {})], ["partyPicking", false, ["phase", "side", "actorId", "eligibleActorIds"]]);
  doc.flags[MID].adaptiveTurn = { n: 5, key: "old", at: NOW, cur: pick.cur };   // the echo of the picking write (queued before n = 6) arrives late
  T.syncTurnCounter(doc);
  eq("GM: a late echo of its own older write never lowers its count", T.turn().enemyActs, 7);
  game.user = { id: "P", isGM: false };
}
{ // a join during a show hold (return_build running): the show is replayed, the turn mix waits, then the adopted status applies
  const now = MS.serverNow();
  const doc = mkDoc({ rec: { section: "loopA", entry: { kind: "show", name: "return_build", from: "crystal", route: null }, showAt: now - 3000, enteredAt: now + 5000, holdMixS: null },
    turn: { n: 3, key: MS.turnKeyOf(st.enemy), at: NOW, cur: curOf(st.enemy, "enemyActing", 3) } });
  const r = join(doc), L = T.local(doc);
  eq("join in a show hold: the show is replayed", r?.show?.name, "return_build");
  ok("join in a show hold: the turn mix is held to the show's end", L.holdUntil > mkSound(doc).engine.clock.now() + 10, `holdUntil ${L.holdUntil}`);
  eq("join in a show hold: after the hold the adopted enemy action's mix (calm-choir)", modeOf(T.turn().choice), "calm-choir");
}
{ // a join in the choir-alone Crystal Round: the record's mix wins at once, the turn mix stays held
  const now = MS.serverNow();
  const doc = mkDoc({ rec: { section: "crystal", entry: { kind: "show", name: "fall_later", from: "loopB", route: null }, showAt: now - 40000, enteredAt: now - 35700, mix: { name: "choir_alone_in", at: now - 40000, seq: 7 } },
    turn: { n: 9, key: "x", at: NOW, cur: curOf(st.partyPick, "partyPicking", 0) } });
  const r = join(doc);
  eq("join in the choir-alone round: choir alone (crystal-choir)", r?.mode, "crystal-choir");
  ok("join in the choir-alone round: the turn mix is frozen there", MS.turnMixFrozen(score, doc.flags[MID].adaptiveState));
  eq("join in the choir-alone round: the adopted PC status gives the crystal menu once the hold lifts", modeOf(T.turn().choice, true), "crystal-menu");
}
{ // a join during the victory: the ending show is replayed (it owns the mix), the turn mix is frozen
  const now = MS.serverNow();
  const vName = Object.entries(score.transitions).find(([, t]) => MS.endsMusic(t) && (t.steps || []).some((s) => s.op === "land"))?.[0];
  const doc = mkDoc({ rec: { section: "ending", entry: { kind: "show", name: vName, from: "crystal", route: null }, showAt: now - 4000, enteredAt: now - 3000 },
    turn: { n: 9, key: "x", at: NOW, cur: curOf(st.enemy, "enemyActing", 9) } });
  const r = join(doc);
  eq(`join in the victory (${vName}): the ending show is replayed`, r?.show?.name, vName);
  ok("join in the victory: the turn mix is frozen (the ending owns it)", MS.turnMixFrozen(score, doc.flags[MID].adaptiveState));
}

console.log(`\nmusic-clock-turn: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
