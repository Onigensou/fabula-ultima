/**
 * Adaptive BGM step 2a (2026-12-07): replicated section state, late-join position alignment, turn-driven mix.
 *
 * 1. SECTION STATE (GM decides, Foundry replicates). One record on the playing PlaylistSound:
 *      flags["fabula-ultima-companion"].adaptiveState = { v, epoch, seq, section, entry, enteredAt, anchor, showAt, switchAt, xfadeS, by, writtenAt }
 *    Why a flag on the PlaylistSound: Foundry already replicates it to every client (updatePlaylistSound), persists it
 *    (a reload / late join reads it from the doc at once, no socket ask), it is scoped to the track that plays it, and
 *    only a GM can write it. The record describes the music as a TIMELINE: at server time `enteredAt` (ms, serverNow():
 *    since step 4e the music's own server-clock estimate, shared-clock.js; NOT game.time.serverTime) the music is at track position `anchor.offset` and then plays on by the voice rules
 *    (native loop `anchor.region`, crystal splice `anchor.then`, choir handover). Any client can compute where the
 *    music is at any moment from it (MusicEngine#specPosAt), so the record never needs a heartbeat.
 *      entry.kind: "start" (track start), "route" (score route, e.g. A_to_B natural), "show" (score show transition,
 *      showAt = the show's t=0), "bar" (crossfade at switchAt over xfadeS; also jump/bar fallbacks and victory jumps).
 *    GM: setSection(name, opts) runs the transition on its own engine, measures the result and writes the record.
 *    Every other client applies the same transition (show: same t=0 converted to its clock; bar: same switch time;
 *    natural route: the same re-point, deterministic because the playheads are aligned), idempotent on (epoch, seq),
 *    then checks its position against the timeline and re-aligns (0.3 s crossfade) if it is off by > resyncTolMs.
 *    The active GM stamps a "start" record when an adaptive track starts (anchor = its own engine start) and deletes
 *    the record when the track stops (a playlist pause = stop; the resume stamps a new start).
 *
 * 2. POSITION ALIGNMENT: playlist-adaptive.js asks resolveStart() before a Sound starts. With a record, the engine
 *    enters the timeline where it is now (MusicEngine#startAt: loop-wrapped, crystal splice, handover mapped) with a
 *    0.25 s fade-in. Clock: (serverTime, AudioContext time) pairs from getOutputTimestamp() (falls back to currentTime).
 *
 * 3. TURN MIX, derived locally on every client from Hooks "fu-hud-turn-status" with the score's turnMix table
 *    (score-nidhogg.js: the listen/app.js and listen/crystal.js battle emulators). Only adaptive Sounds that are
 *    playing are touched; with none playing, a status is only remembered. During a show the mix waits for the show's
 *    last step (a mode change would cancel the show's own mix steps), then the latest status applies.
 *
 * 4. SEAMS (not built; see tools/handoffs/bgm-step2a-state-mix.md): setSection is the single entry for game events —
 *    boss-cycle phase -> section, show landings (pass opts.at = the show's t=0 in server ms so the music lands on the
 *    animation), battle start / victory (setSection("ending")) / defeat (engine.defeat on every client: not a section).
 */
import { adaptiveSpecOf, getAdaptiveScore, setAdaptiveStartResolver, adaptiveSoundClassOrNull } from "./playlist-adaptive.js";
import { SharedClock, CLOCK_CONFIG } from "./shared-clock.js";

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[FUCompanion][AdaptiveBGM][state]";
const FLAG = "adaptiveState";
const TURN_FLAG = "adaptiveTurn";   // { n, key, at }: the active GM numbers each enemy action (dragon / calm-choir alternation), step 2b
const TURN_HOOK = "fu-hud-turn-status";
const START_HOOK = "fu-adaptive-bgm-start";
const SECTION_HOOK = "fu-adaptive-bgm-section";   // every client, after it applied a record: { doc, record, how, result }
const MIX_HOOK = "fu-adaptive-bgm-mix";           // every client, after a turn mix was requested: { doc, status, kind, mode, rampS, at }

export const MUSIC_STATE_CONFIG = {
  showLeadMs: 350,        // setSection with a show and no opts.at: the show's t=0 this far ahead, so every client schedules it the same
  barFallbackLeadMs: 300, // GM not playing locally: the crossfade starts this far ahead
  resyncTolMs: 120,       // a playing client off the shared timeline by more than this re-aligns
  resyncXfadeS: 0.3,
  joinFadeInS: 0.25,      // fade-in of an aligned (late) start
  ownStartWaitMs: 3000,   // GM: wait this long for its own engine start to stamp the start anchor exactly
  startLeadMs: 120,       // ... else the anchor is the hook time + this (the engine's start lead)
  verifyAfterMs: 250,     // after applying a change, check the position this long after the switch
  useOutputTimestamp: true,
  gamePauseTolMs: 80,     // after a GAME pause: a client off the shifted timeline by more than this re-aligns (crossfade)
  gamePauseSettleMs: 200, // ... measured this long after its audio context is running again (the output timestamp needs to settle)
};

// ---------------------------------------------------------------------------------------------------------------
// Clock. Step 4e: the music's own estimate of the server clock (shared-clock.js: min-round-trip "time" pings, slewed, frozen
// around landings / show holds), not Foundry's single-ping game.time.serverTime (kept as the fallback until the first sample).
/** Foundry's own estimate (game.time.serverTime), or NaN. Show code outside this folder stamps its hooks with it. */
export function foundryServerNow() {
  try { const t = game?.time?.serverTime; if (Number.isFinite(t) && t > 0) return t; } catch { /* none */ }
  return NaN;
}
function socketTimeRequest() {
  const sock = typeof game !== "undefined" ? game?.socket : null;
  if (!sock?.emit || sock.connected === false) return Promise.resolve(null);
  // the same server answer Foundry's GameTime.sync uses ({ serverTime, worldTime }); t1 taken inside the ack itself
  return new Promise((resolve) => { try { sock.emit("time", (r) => resolve({ serverTime: r?.serverTime, t1: performance.now() })); } catch { resolve(null); } });
}
/** Step 4e: no clock correction while a show hold runs or a record's landing is within freezeLeadMs (see shared-clock.js). */
function clockFrozen() {
  let now;
  try { now = CLOCK.now(); } catch { return false; }
  for (const doc of adaptiveDocs()) {
    if (!doc.playing) continue;
    const L = LOCAL.get(doc.id), S = liveSound(doc);
    if (S && L?.holdUntil && S.engine.clock.now() < L.holdUntil) return "show hold";
    const rec = recordOf(doc);
    if (rec) for (const t of [rec.showAt, rec.switchAt, rec.enteredAt, rec.mix?.at]) {
      if (Number.isFinite(t) && t > now - 250 && t < now + CLOCK_CONFIG.freezeLeadMs) return "landing within 1 s";
    }
  }
  return false;
}
function onClockEvent(ev) {
  // the rig compares clients through each engine's log: every clock event goes into the live engines' history too
  for (const s of liveSounds()) { try { s.engine.history.push({ t: "clock", at: s.engine.clock.now(), ...ev }); } catch { /* none */ } }
  if (ev.kind === "lock" && ev.playing && Math.abs(ev.vsFoundryMs) > 5) {
    // the first estimate arrived while the music already played on Foundry's: check every live track against its record (crossfade if > resyncTolMs)
    for (const s of liveSounds()) { const rec = recordOf(s._doc); if (rec) { try { scheduleVerify(s, rec, s.engine.clock.now()); } catch { /* none */ } } }
  }
  if (ev.kind !== "burst") console.debug?.(TAG, `clock ${ev.kind}`, ev);
}
export const CLOCK = new SharedClock({
  perfNow: () => performance.now(), request: socketTimeRequest, foundryNow: foundryServerNow,
  isPlaying: () => liveSounds().length > 0, isFrozen: clockFrozen, onEvent: onClockEvent,
});
export function serverNow() {
  try { const t = CLOCK.now(); if (Number.isFinite(t) && t > 0) return t; } catch { /* none */ }
  return Date.now();
}
/**
 * Step 4e: a server-ms stamp taken with Foundry's estimate (a show hook's startedAt: game.time.serverTime) on THIS client, as
 * the music clock. Both clocks run at the same rate between Foundry's re-syncs, so the difference read now converts a stamp
 * taken in the same tick (hooks are synchronous) exactly. Unchanged until the music clock has locked.
 */
export function musicMsFromFoundry(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || !CLOCK.locked) return v;
  const f = foundryServerNow();
  if (!Number.isFinite(f)) return v;
  return v + (serverNow() - f);
}
/** Debug: the music clock's offset, source and sample quality (getState().clock, api.clock()). */
export function clockState() { return CLOCK.state(); }
/** A (context time, server ms) pair taken together. With getOutputTimestamp: context time -> when it is HEARD. */
function clockPair(ctx) {
  const server = serverNow(), perf = performance.now();
  if (MUSIC_STATE_CONFIG.useOutputTimestamp && typeof ctx?.getOutputTimestamp === "function") {
    const ts = ctx.getOutputTimestamp();
    if (ts && ts.contextTime > 0 && ts.performanceTime > 0 && Math.abs(ts.performanceTime - perf) < 1000)
      return { ctxT: ts.contextTime, serverMs: server + (ts.performanceTime - perf), kind: "output" };
  }
  return { ctxT: ctx.currentTime, serverMs: server, kind: "current" };
}
const ctxOf = (ctx, ms, P = clockPair(ctx)) => P.ctxT + (ms - P.serverMs) / 1000;
const serverOf = (ctx, t, P = clockPair(ctx)) => P.serverMs + (t - P.ctxT) * 1000;

// ---------------------------------------------------------------------------------------------------------------
// Docs, sounds, records
const isGM = () => !!game.user?.isGM;
function isActiveGM() {
  if (!isGM()) return false;
  const a = game.users?.activeGM;
  return !a || a.id === game.user.id;
}
function adaptiveDocs() {
  const out = [];
  for (const pl of (game.playlists ?? [])) for (const s of (pl.sounds ?? [])) if (adaptiveSpecOf(s)) out.push(s);
  return out;
}
/** The doc's AdaptiveSound if it is playing through the engine on this client, else null. */
function liveSound(doc) {
  const s = doc?.sound, C = adaptiveSoundClassOrNull();
  if (!s || !C || !(s instanceof C) || s.adaptiveMode !== "adaptive" || !s.engine?.session || !s.playing) return null;
  return s;
}
function liveSounds() { return adaptiveDocs().filter(d => d.playing).map(liveSound).filter(Boolean); }
function recordOf(doc) {
  const r = doc?.flags?.[MODULE_ID]?.[FLAG];
  return r && typeof r === "object" && Number.isFinite(r.seq) && r.section && r.anchor ? r : null;
}
function scoreOfDoc(doc) { const sp = adaptiveSpecOf(doc); return sp ? getAdaptiveScore(sp.score) : null; }
function findPlayingDoc() { return adaptiveDocs().find(d => d.playing) ?? null; }
function resolveDoc(sound) {
  if (!sound) return findPlayingDoc();
  if (typeof sound === "string") return adaptiveDocs().find(d => d.uuid === sound || d.id === sound || d.name === sound) ?? null;
  return sound;
}

const LOCAL = new Map();   // doc.id -> { appliedEpoch, appliedSeq, ignored, applied, holdUntil, holdTimer, verifyTimer, lastMix, lastAlign, resyncs, writes }
function local(doc) {
  let L = LOCAL.get(doc.id);
  if (!L) LOCAL.set(doc.id, L = { appliedEpoch: null, appliedSeq: 0, ignored: 0, applied: 0, holdUntil: 0, holdTimer: null, verifyTimer: null, lastMix: null, lastAlign: null, resyncs: 0, writes: Promise.resolve() });
  return L;
}

/** Anchor (record) -> engine spec. */
function specFromAnchor(score, a) {
  const spec = { offset: Number(a.offset) || 0, region: a.region ?? null, bank: a.bank || "main" };
  if (a.then) { spec.then = a.then; spec.region = null; }
  if (a.handover) {
    const src = Object.values(score.sections || {}).find(s => s.then === a.then && s.handover);
    if (src) spec.handover = src.handover;
  }
  return spec;
}
function anchorOf({ offset = 0, region = null, then = null, handover = false, bank = "main" } = {}) {
  return { offset: Number(offset) || 0, region: then ? null : (region ?? null), then: then ?? null, handover: !!handover, bank: bank || "main" };
}
function sectionAnchor(score, name) {
  const sec = score.sections[name];
  const region = sec.region !== undefined ? sec.region : null;
  return anchorOf({ offset: sec.offset ?? 0, region, then: sec.then, handover: !!sec.handover, bank: sec.bank });
}
/** A score section name for a track position (ranges -> sections). */
function sectionNameAt(score, music) {
  for (const [n, a, c] of score.ranges || []) {
    if (music >= a && music < c) {
      if (score.sections[n]) return n;
      if (n === "crystalChoir") return "crystal";
      return "bridge";   // breakdown, build-up before the climax
    }
  }
  return score.opening?.section ?? "intro";
}
/**
 * (oath-v7) The music's own flag writes do not re-render the playlist sidebar (it shows nothing of them): measured, the
 * re-render (jQuery / handlebars, 30-45 ms on every client) landed on a boss show's second frame. Hooks still fire.
 */
const NO_RENDER = { render: false };
/** Every key present (a flag update MERGES objects: a missing key would keep the previous record's value). */
function makeRecord(base) {
  return {
    v: 1, epoch: null, seq: 0, section: null,
    entry: { kind: "start", name: null, from: null, route: null },
    enteredAt: 0, anchor: anchorOf(), showAt: null, switchAt: null, xfadeS: null, holdMixS: null,
    by: game.user?.id ?? null, writtenAt: serverNow(), ...base,
  };
}
function writeRecord(doc, rec) {
  const L = local(doc);
  L.appliedEpoch = rec.epoch; L.appliedSeq = rec.seq;   // our own update echo is then ignored
  L.writes = L.writes.then(() => doc.update({ [`flags.${MODULE_ID}.${FLAG}`]: rec }, NO_RENDER)).catch(e => console.warn(TAG, "record write failed", e));
  return L.writes;
}
function clearRecord(doc) {
  const L = local(doc);
  L.writes = L.writes.then(() => (recordOf(doc) ? doc.update({ [`flags.${MODULE_ID}.-=${FLAG}`]: null }, NO_RENDER) : null)).catch(e => console.warn(TAG, "record clear failed", e));
  return L.writes;
}

// ---------------------------------------------------------------------------------------------------------------
// Position vs the shared timeline
function loopLenAround(E, a, b) {
  for (const k of ["A", "B"]) { const L = E.score.loops?.[k]; if (L && a >= L.start && a < L.end && b >= L.start && b < L.end) return L.end - L.start; }
  return null;
}
/** Signed error (s) of position got vs expected exp (positive = this client is ahead). Infinity = different bank. */
function posErr(E, exp, got) {
  if (exp.bank !== got.bank) return Infinity;
  let d = got.pos - exp.pos;
  const L = exp.bank !== "main" ? E.banks[exp.bank]?.lenS : loopLenAround(E, exp.pos, got.pos);
  if (L) { d = ((d % L) + L) % L; if (d > L / 2) d -= L; }
  return d;
}
/** Where this client's engine is vs where the record says the music is now. */
function measureAlignment(sound, rec) {
  const E = sound.engine, ctx = sound.context, P = clockPair(ctx), t = E.clock.now(), ms = serverOf(ctx, t, P);
  const exp = E.specPosAt(specFromAnchor(E.score, rec.anchor), (ms - rec.enteredAt) / 1000);
  if (!exp) return { pending: true, inMs: rec.enteredAt - ms };
  const got = E.position(t);
  if (got.state !== "playing") return { errMs: Infinity, exp, got: { state: got.state } };
  const e = posErr(E, exp, got);
  return { errMs: Number.isFinite(e) ? e * 1000 : Infinity, exp: { bank: exp.bank, pos: exp.pos, music: exp.music }, got: { bank: got.bank, pos: got.pos, music: got.music, section: got.section }, clock: P.kind, at: ms };
}
function resync(sound, rec, why) {
  const E = sound.engine, ctx = sound.context, L = local(sound._doc);
  const r = E.crossTo(specFromAnchor(E.score, rec.anchor), { anchorT: ctxOf(ctx, rec.enteredAt), xfadeS: MUSIC_STATE_CONFIG.resyncXfadeS, label: "resync" });
  L.resyncs++;
  console.debug?.(TAG, `re-aligned (${why})`, r);
  return r;
}
function scheduleVerify(sound, rec, atCtx) {
  const L = local(sound._doc), E = sound.engine;
  try { L.verifyTimer?.cancel?.(); } catch { /* gone */ }
  L.verifyTimer = E.clock.at(Math.max(E.clock.now(), atCtx) + MUSIC_STATE_CONFIG.verifyAfterMs / 1000, () => {
    L.verifyTimer = null;
    const cur = recordOf(sound._doc);
    if (!cur || cur.seq !== rec.seq || cur.epoch !== rec.epoch || liveSound(sound._doc) !== sound) return;
    const a = measureAlignment(sound, rec);
    L.lastAlign = { ...a, seq: rec.seq, phase: "verify" };
    if (!a.pending && !(Math.abs(a.errMs) <= MUSIC_STATE_CONFIG.resyncTolMs)) { resync(sound, rec, `off by ${Math.round(a.errMs)} ms after ${rec.entry.kind}`); L.lastAlign.resynced = true; }
  });
}

/**
 * Check the position against `rec` once the audio context is running (+ settle time), re-align by crossfade if off by > tolMs.
 * A context suspended for a different length than the shared pause (joined mid-pause, slow tab, other suspender) lands here.
 */
function verifyWhenRunning(sound, rec, tolMs, why) {
  const ctx = sound.context, L = local(sound._doc);
  const check = (retry = true) => {
    const cur = recordOf(sound._doc);
    if (!cur || cur.seq !== rec.seq || cur.epoch !== rec.epoch || liveSound(sound._doc) !== sound) return;
    const a = measureAlignment(sound, rec);
    if (a.pending) { if (retry) setTimeout(() => check(false), Math.max(30, a.inMs + 30)); return; }
    L.lastAlign = { ...a, seq: rec.seq, phase: "gamepause-verify" };
    if (!(Math.abs(a.errMs) <= tolMs)) { resync(sound, rec, `${why}: off by ${Math.round(a.errMs)} ms`); L.lastAlign.resynced = true; }
  };
  const arm = () => setTimeout(() => check(), MUSIC_STATE_CONFIG.gamePauseSettleMs);
  if (ctx.state === "running") { arm(); return; }
  const h = () => { if (ctx.state === "running") { ctx.removeEventListener?.("statechange", h); arm(); } };
  ctx.addEventListener?.("statechange", h);
}

// ---------------------------------------------------------------------------------------------------------------
// GAME pause (Foundry's global pause; the pause screen suspends every client's music context). Keyed on game.paused / pauseGame,
// never on the context state. The shared music clock stands still for the pause: on unpause the active GM shifts every playing
// adaptive record by the paused time (entry {kind:"start", name:"game-pause"}); each client re-aligns only if it is off the
// shifted timeline by more than gamePauseTolMs (crossfade, never a hard jump).
const GAMEPAUSE = { startAt: null, pending: new Map() };   // pending: doc.id -> { name, opts, resolvers[] }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function onGamePause(paused) {
  if (paused) { GAMEPAUSE.startAt = serverNow(); return; }
  const startAt = GAMEPAUSE.startAt, unAt = serverNow();
  GAMEPAUSE.startAt = null;
  const writes = [];
  if (startAt != null && isActiveGM()) {
    for (const doc of adaptiveDocs()) {
      const rec = doc.playing ? recordOf(doc) : null;
      if (!rec) continue;
      const S = liveSound(doc);
      if (S?.engine?.paused && !S.engine.paused.ended) continue;   // locally paused track: its own resume shifts the record
      // A record stamped DURING the pause only starts sounding at the unpause: shift from its own time, not the pause start.
      const ref = Math.max(startAt, Math.min(rec.writtenAt ?? 0, rec.enteredAt ?? 0));
      const d = unAt - ref;
      if (!(d > 0)) continue;
      const sh = (v) => (v == null ? v : v + d);
      const next = { ...rec, seq: rec.seq + 1, enteredAt: rec.enteredAt + d, showAt: sh(rec.showAt), switchAt: sh(rec.switchAt), writtenAt: serverNow(),
        by: game.user?.id ?? rec.by, entry: { kind: "start", name: "game-pause", from: null, route: null } };
      local(doc).lastGamePause = { pausedMs: d, seq: next.seq };
      writes.push(writeRecord(doc, next).then(() => { const s = liveSound(doc); if (s) verifyWhenRunning(s, next, MUSIC_STATE_CONFIG.gamePauseTolMs, "game pause (GM)"); }));
    }
  }
  await Promise.all(writes);
  if (!GAMEPAUSE.pending.size) return;
  if (!isActiveGM()) await sleep(500);   // the active GM's shift record arrives first, so setSection builds on it
  const list = [...GAMEPAUSE.pending.values()]; GAMEPAUSE.pending.clear();
  for (const p of list) {
    const opts = { ...p.opts }; delete opts.at;   // an absolute `at` was meant for a moment inside the pause: stale now
    let res; try { res = await setSection(p.name, opts); } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
    for (const r of p.resolvers) r(res);
  }
}

/**
 * Context time at which a show's last step (mode ramps, bus / voice fades, landings) is over (a late join replays the show until then),
 * or, later, the end of its turn-mix hold: spec.holdMixS (the score's show length) or holdS (step 4b: a per-event length the record
 * carries, e.g. the Army show, whose length grows with its fragments). The turn mix waits for it.
 */
export function showEndT(spec, showT, holdS = null) {
  let end = showT;
  for (const st of spec.steps || []) {
    let t = st.at ?? 0;
    if (st.op === "busFade") t += st.durS;
    else if (st.op === "fadeVoices") t += st.durS ?? 0;   // step 3a: army_cover_long fades loop A over ~3 s (from before t=0 up to the roar)
    else if (st.op === "mode") t = st.endAt ?? (t + (st.rampS ?? 0.01));
    else if (st.op === "land") t += (st.fadeInS || 0);
    end = Math.max(end, showT + t);
  }
  const hold = Math.max(Number(spec.holdMixS) || 0, Number(holdS) || 0);   // step 3d / 4b: the turn mix waits for the show's end
  if (hold > 0) end = Math.max(end, showT + hold);
  return end + 0.05;
}
/** Step 3b: a show transition that ends the music by itself (an `end` step: the victory, the battle-end fade). */
export function endsMusic(tr) { return !!tr && tr.kind === "show" && (tr.steps || []).some(s => s.op === "end"); }
/** Show time (s) of a transition's last `end` step, or null. */
function endStepS(tr) { const e = (tr?.steps || []).filter(s => s.op === "end").map(s => s.at ?? 0); return e.length ? Math.max(...e) : null; }
/**
 * Step 3b: no turn mix while the record's entry is a show that ends the music (victory, battle-end fade) or one that says
 * holdTurnMix (none yet). The turn mix would otherwise issue its mode after the show's last mix step and spoil the ending.
 */
export function turnMixFrozen(score, rec) {
  if (!rec) return false;
  if (rec.mix && (score?.transitions?.[rec.mix.name]?.holdTurnMix || endsMusic(score?.transitions?.[rec.mix.name]))) return true;   // step 3d: the choir-alone Crystal Round; the Ascension's drain (a mix-only show that ends the music)
  if (rec.entry?.kind !== "show") return false;
  const tr = score?.transitions?.[rec.entry.name];
  return !!tr && (endsMusic(tr) || !!tr.holdTurnMix);
}
/** Step 4b: the record's entry is a show, or a show moved onto its true clock by retimeShow (a crossfade record that keeps the show's clock). */
export function isShowEntry(rec) { return rec?.entry?.kind === "show" || (rec?.entry?.kind === "bar" && rec.entry.route === RETIME_ROUTE); }
/** Step 3d: the record's newest change is a mix-only show (music-state.js setMix): clients run that show only, not the record's entry. */
export function isMixOnlyRecord(rec) { return !!rec?.mix && rec.mix.seq === rec.seq; }
/**
 * Step 3d: the mix a record's mix-only show gives at server time nowMs (late join / reload), from the score alone:
 * { name, inFlight, holds } or null (no mix show, or it is over and the normal turn mix applies). name = the mode of the last step
 * started (the transition's preMode before the first one); holds = the turn mix is still held (holdTurnMix, or inside holdMixS).
 * A record whose entry ends the music (the victory) has no mix.
 */
export function mixModeAt(score, rec, nowMs) {
  const mx = rec?.mix, tr = mx && score?.transitions?.[mx.name];
  if (!tr || tr.kind !== "show" || !Number.isFinite(mx.at)) return null;
  const ent = rec.entry?.kind === "show" ? score.transitions?.[rec.entry.name] : null;
  if (endsMusic(ent)) return null;
  const t = (nowMs - mx.at) / 1000, modes = (tr.steps || []).filter(s => s.op === "mode");
  let name = tr.preMode ?? null;
  for (const s of modes) if (s.at <= t) name = s.name;
  const stepsEnd = Math.max(0, ...modes.map(s => s.endAt ?? ((s.at ?? 0) + (s.rampS ?? 0.01))));
  // a mix-only show that ENDS the music (the Ascension's drain) is always replayed by a joiner, also after its end (its end step then stops everything at once)
  const ends = endsMusic(tr), inFlight = ends || t < stepsEnd, holds = ends || !!tr.holdTurnMix || t < (tr.holdMixS ?? 0);
  if (!inFlight && !holds) return null;
  return { name, inFlight, holds };
}
function primaryLand(spec) {
  const lands = (spec.steps || []).filter(s => s.op === "land");
  let idx = -1; lands.forEach((s, i) => { if (s.primary !== false) idx = i; });
  return idx < 0 ? null : { step: lands[idx], idx };
}
function holdMix(sound, untilT) {
  const L = local(sound._doc), E = sound.engine;
  L.holdUntil = Math.max(L.holdUntil || 0, untilT);
  try { L.holdTimer?.cancel?.(); } catch { /* gone */ }
  L.holdTimer = E.clock.at(L.holdUntil, () => { L.holdTimer = null; if (liveSound(sound._doc) === sound) applyTurnMix(sound); });
}

// ---------------------------------------------------------------------------------------------------------------
// Turn-driven mix
const TURN = { status: null, key: null, choice: null, enemyActs: 0, received: 0, adopted: null, heardAt: null };
function classify(st) {
  if (!st || typeof st !== "object") return "none";
  const enemy = st.side === "enemy";
  if (st.phase === "picking") return enemy ? "enemyPicking" : "partyPicking";
  if (st.phase === "acting") return enemy ? "enemyActing" : "partyActing";
  return "none";
}
function crystalState(sound, rec) {
  const E = sound.engine, C = E.score.turnMix?.crystal;
  if (!C) return { crystal: false, choirGone: false };
  const p = E.position();
  const enginePlaysCrystal = p.state === "playing" && (p.bank !== "main" || p.section === "crystalChoir" || p.section === "crystalLoop");
  const crystal = rec ? C.sections.includes(rec.section) : enginePlaysCrystal;
  const choirGone = p.state === "playing" && (p.bank !== "main" || (p.music ?? 0) >= C.choirOutAt);
  return { crystal, choirGone };
}
/** The approved mode for a turn situation. choice {kind, alt}; cs {crystal, choirGone}. */
export function turnModeFor(score, choice, cs) {
  const T = score?.turnMix; if (!T) return null;
  const kind = choice?.kind || "none";
  let e, family;
  if (cs?.crystal && T.crystal) {
    const C = T.crystal; family = "crystal";
    e = kind === "none" ? C.none : kind.endsWith("Picking") ? C.picking : C.acting;
    let name = e[0];
    if (cs.choirGone) name = C.choirOut[name] || name;
    return { name, dir: e[1], rampS: e[1] === "up" ? T.upS : T.downS, family };
  }
  family = "main";
  e = T.main[kind] || T.main.none;
  let name = e[0]; if (Array.isArray(name)) name = name[(choice?.alt ?? 0) % name.length];
  return { name, dir: e[1], rampS: e[1] === "up" ? T.upS : T.downS, family };
}
function applyTurnMix(sound, { immediate = false } = {}) {
  const doc = sound._doc, L = local(doc), E = sound.engine;
  const now = E.clock.now();
  if (L.holdUntil && now < L.holdUntil - 0.002) { if (!L.holdTimer) holdMix(sound, L.holdUntil); return { held: true, untilT: L.holdUntil }; }
  if (turnMixFrozen(E.score, recordOf(doc))) return { frozen: true };   // step 3b: the victory / battle-end fade owns the mix
  const choice = TURN.choice ?? { kind: "none", alt: 0 };
  const m = turnModeFor(E.score, choice, crystalState(sound, recordOf(doc)));
  if (!m) return null;
  const rampS = immediate ? 0.01 : m.rampS;
  const r = E.setMode(m.name, { quantize: "now", rampS, source: "turn" });
  L.lastMix = { kind: choice.kind, alt: choice.alt, mode: m.name, family: m.family, rampS, at: r?.at ?? null, appliedName: r?.name ?? null };
  try { Hooks.callAll(MIX_HOOK, { doc, status: TURN.status, ...L.lastMix }); } catch { /* ignore */ }
  return L.lastMix;
}
export function turnKeyOf(status) {
  return status ? JSON.stringify([status.phase, status.side, status.actorId ?? null, (status.eligibleActorIds || []).join(",")]) : "null";
}
function onTurnStatus(st) {
  const status = st && typeof st === "object" ? st : null;
  const key = turnKeyOf(status);
  if (key === TURN.key) return;   // the same status again (a re-publish) changes nothing, nor the dragon / calm-choir alternation
  const prevAt = TURN.heardAt;
  TURN.key = key; TURN.status = status; TURN.received++; TURN.adopted = null; TURN.heardAt = serverNow();
  const kind = classify(status);
  let alt = 0;
  if (kind === "enemyActing") {
    // Step 4e: a status the active GM has ALREADY numbered (its current status, flag `cur`, same key, written after the previous
    // status this client heard) keeps the GM's number. A reloaded client hears the running enemy action late (HUD
    // fetchTurnStatus) and would otherwise count it as a new one (bgm-4d row 5a: P played dragon while G was on calm-choir); a
    // live client whose flag update came before the HUD socket did the same. A `cur` older than the previous status is the
    // previous action of the same actor (same key): a new number. The active GM numbers; it never reads this back.
    const c = isActiveGM() ? null : liveTurnCur(findPlayingDoc());
    if (c && c.key === key && c.kind === "enemyActing" && Number.isFinite(c.alt) && !(prevAt != null && Number(c.at) < prevAt)) { alt = c.alt; TURN.enemyActs = Math.max(TURN.enemyActs, c.alt + 1); }
    else alt = TURN.enemyActs++;
  }
  TURN.choice = { kind, alt };
  writeTurnState(kind === "enemyActing" ? alt : null);
  for (const s of liveSounds()) { try { applyTurnMix(s); } catch (e) { console.warn(TAG, "turn mix failed", e); } }
}
/**
 * Step 2b: the dragon / calm-choir alternation, the same on every client. The active GM numbers each enemy action and
 * writes { n, key } on the playing adaptive track (replicated, persisted). Every client takes n + 1 as the next number,
 * and when the flag names the status it is applying now (same key) with another n, it corrects that mix. A reloaded
 * client reads the flag at start, so it continues the count the others are on. The turn status itself carries no counter.
 * Step 4e: the flag also carries the GM's CURRENT turn status, `cur` { key, kind, alt, status, epoch, at } (written at every
 * status change), so a client that loads mid-battle has the right turn mix from its first note (adoptTurnFromFlag), and a
 * late-heard status keeps the GM's number (onTurnStatus). `cur.epoch` = the section record's epoch it was written under: a
 * `cur` left from an earlier track start / battle is ignored.
 */
function turnFlagOf(doc) { const f = doc?.flags?.[MODULE_ID]?.[TURN_FLAG]; return f && Number.isFinite(f.n) ? f : null; }
/** The flag's `cur` if it belongs to the track's running timeline (record epoch), else null. */
function liveTurnCur(doc) {
  const c = doc?.flags?.[MODULE_ID]?.[TURN_FLAG]?.cur, rec = recordOf(doc);
  if (!c || typeof c !== "object" || !c.key || !c.kind || !rec || doc.playing === false || c.epoch !== rec.epoch) return null;
  return c;
}
/** Sanitized status (every key present: a flag update MERGES objects). */
function statusForFlag(st) {
  if (!st) return null;
  return { phase: st.phase ?? null, side: st.side ?? null, actorId: st.actorId ?? null, eligibleActorIds: Array.isArray(st.eligibleActorIds) ? [...st.eligibleActorIds] : [] };
}
/** Active GM: write the current turn status (+ the enemy-action number n when this score alternates and n is given). */
function writeTurnState(n = null, doc = findPlayingDoc()) {
  if (!isActiveGM() || !doc) return;
  const sc = scoreOfDoc(doc); if (!sc?.turnMix) return;
  const at = serverNow(), cur = { key: TURN.key ?? "null", kind: TURN.choice?.kind ?? "none", alt: TURN.choice?.alt ?? 0, status: statusForFlag(TURN.status), epoch: recordOf(doc)?.epoch ?? null, at };
  const val = { cur };
  if (n != null && Array.isArray(sc.turnMix.main?.enemyActing?.[0])) Object.assign(val, { n, key: TURN.key, at });   // this score alternates
  const L = local(doc);
  L.writes = L.writes.then(() => doc.update({ [`flags.${MODULE_ID}.${TURN_FLAG}`]: val }, NO_RENDER)).catch(e => console.warn(TAG, "turn state write failed", e));
}
/**
 * Step 4e: a client with no turn status of its own yet (fresh page: the HUD status is not replayed to it, or not yet) takes the
 * GM's current one from the flag. A status this client heard itself (HUD) always wins. Returns { adopted, kind, alt } or null.
 */
function adoptTurnFromFlag(doc) {
  if (TURN.received > 0) return null;
  const c = liveTurnCur(doc);
  if (!c || TURN.key === c.key) return null;
  TURN.key = c.key; TURN.status = c.status ?? null;
  TURN.choice = { kind: c.kind, alt: Number.isFinite(c.alt) ? c.alt : 0 };
  if (c.kind === "enemyActing") TURN.enemyActs = Math.max(TURN.enemyActs, TURN.choice.alt + 1);
  TURN.adopted = { key: c.key, at: c.at ?? null }; TURN.heardAt = Number.isFinite(Number(c.at)) ? Number(c.at) : null;
  return { adopted: true, kind: c.kind, alt: TURN.choice.alt };
}
function syncTurnCounter(doc, { correct = true, apply = true } = {}) {
  const f = turnFlagOf(doc);
  // the active GM numbers: an echo of its own earlier write (a cur-only status write queued before the newest n) never lowers it
  if (f) TURN.enemyActs = isActiveGM() ? Math.max(TURN.enemyActs, f.n + 1) : f.n + 1;
  const ad = adoptTurnFromFlag(doc);
  const c = liveTurnCur(doc);
  // the GM's number for the enemy action this client is applying now: `cur` (same key) first, else the step-2b { n, key }
  // (bgm-4f defect D: the { n, key } pair is used ONLY when there is no live `cur`. A cur-only write (e.g. "picking") merges
  // into the flag and leaves the previous action's n / key behind; the key has no per-action identity, so it matched the
  // next action of the same actor and flicked the player to the other mix for 10-30 ms.)
  const gmN = c ? (c.kind === "enemyActing" && c.key === TURN.key && Number.isFinite(c.alt) ? c.alt : null) : (f && TURN.key === f.key ? f.n : null);
  let corrected = false;
  if (!ad && correct && !isActiveGM() && TURN.choice?.kind === "enemyActing" && gmN != null && TURN.choice.alt !== gmN) {
    TURN.choice = { ...TURN.choice, alt: gmN }; corrected = true;
  }
  if ((ad || corrected) && apply) for (const s of liveSounds()) { try { applyTurnMix(s); } catch (e) { console.warn(TAG, "turn mix failed", e); } }
  if (!f && !ad) return c ? { corrected, adopted: false, n: null } : null;
  return { corrected, adopted: !!ad, n: f?.n ?? null, ...(ad ? { kind: ad.kind, alt: ad.alt } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------
// Start resolver (playlist-adaptive.js asks before every engine start)
function resolveStart(sound) {
  const doc = sound._doc;
  if (!doc || doc.playing === false) return null;
  // Resuming a pause of THIS engine: continue from the pause point. The GM shifts the shared timeline by the paused time
  // (onEngineStart, resume), so the record is stale until it lands and must not place this start.
  if (sound.engine?.paused && !sound.engine.paused.ended) return null;
  // A record wins over an explicit offset: Playlist#playSound keeps the doc's pausedTime while it plays after a resume, so a
  // reloading client would otherwise restart at the pause point. A pause (= stop) deletes the record, so the resume
  // itself (no record yet) still starts at pausedTime, and the GM's start stamp then anchors there.
  syncTurnCounter(doc, { correct: false, apply: false });   // a reloaded client continues the shared enemy-action count; step 4e: and takes the GM's current turn status
  const rec = recordOf(doc);
  if (!rec) return null;
  const E = sound.engine, ctx = sound.context, L = local(doc);
  L.mixReplay = null;
  const spec = specFromAnchor(E.score, rec.anchor);
  const P = clockPair(ctx), anchorT = ctxOf(ctx, rec.enteredAt, P);
  L.appliedSeq = Math.max(rec.epoch === L.appliedEpoch ? L.appliedSeq : 0, rec.seq); L.appliedEpoch = rec.epoch;
  // mix at the entry: the current turn's, in the record's section family
  const entryT = Math.max(E.clock.now() + E.leadS, anchorT);
  const pos = E.specPosAt(spec, entryT - anchorT) || { bank: "main", music: spec.offset };
  const C = E.score.turnMix?.crystal;
  const cs = { crystal: !!C && C.sections.includes(rec.section), choirGone: !!C && (pos.bank !== "main" || pos.music >= C.choirOutAt) };
  const m = turnModeFor(E.score, TURN.choice ?? { kind: "none", alt: 0 }, cs);
  let show = null;
  if (isShowEntry(rec) && rec.showAt != null) {   // joined before the show is over: the turn mix waits for its end
    const tr = E.score.transitions?.[rec.entry.name];
    if (tr) {
      const showT = ctxOf(ctx, rec.showAt, P), end = showEndT(tr, showT, rec.holdMixS);
      // step 3b: a show that ends the music (victory, battle-end fade) is replayed even after its end (its end step then stops
      // everything at once), so a late join never restarts the old timeline under a finished ending
      if (end > E.clock.now() || endsMusic(tr)) { L.holdUntil = end; show = { name: rec.entry.name, showT }; }   // step 2b: replay the show itself (stem fades, one-shots, both landings)
    }
  }
  // step 3d: a record with a mix-only show (the choir-alone Crystal Round): the joiner gets that mix, not the turn mix, and replays the
  // show's remaining mode steps once it has started (onEngineStart); the turn mix waits for the show's hold
  const mixNow = mixModeAt(E.score, rec, serverNow());
  let mode = m?.name ?? null;
  if (mixNow) {
    const mTr = E.score.transitions[rec.mix.name], mixT = ctxOf(ctx, rec.mix.at, P);
    if (mixNow.name) mode = mixNow.name;
    if (mixNow.inFlight) L.mixReplay = { name: rec.mix.name, showT: mixT };
    L.holdUntil = Math.max(L.holdUntil || 0, showEndT(mTr, mixT));
  }
  L.lastAlign = { phase: "join", seq: rec.seq, anchorInS: anchorT - E.clock.now(), expected: pos, show: show ? { name: show.name, showInS: show.showT - E.clock.now() } : null, mix: mixNow ? { name: rec.mix.name, mode: mixNow.name, inFlight: mixNow.inFlight } : null };
  return { spec, anchorT, fadeInS: MUSIC_STATE_CONFIG.joinFadeInS, mode, show };
}

function onEngineStart({ sound, doc, aligned, resume, pausedForS } = {}) {
  if (!sound || !doc) return;
  const L = local(doc);
  if (resume) {
    // A pause stops the shared music clock: the active GM shifts the record's timeline by the paused time, so a late join, a
    // reload or a local restart after it lands where the music is, and other clients re-align to it (start verify).
    const rec = recordOf(doc);
    if (rec && isActiveGM() && Number.isFinite(pausedForS) && pausedForS > 0) {
      const d = pausedForS * 1000, sh = (v) => (v == null ? v : v + d);
      const next = { ...rec, seq: rec.seq + 1, enteredAt: rec.enteredAt + d, showAt: sh(rec.showAt), switchAt: sh(rec.switchAt), writtenAt: serverNow(),
        by: game.user?.id ?? rec.by, entry: { kind: "start", name: "resume", from: null, route: null } };
      L.lastResume = { pausedForS, seq: next.seq };
      writeRecord(doc, next);
    }
  }
  if (aligned) {
    if (L.mixReplay) {   // step 3d: joined inside a mix-only show: run its remaining mode steps
      const mr = L.mixReplay; L.mixReplay = null;
      try { sound.engine.runTransition(mr.name, { at: mr.showT, allowPast: true }); } catch (e) { console.warn(TAG, "mix join failed", e); }
    }
    if (L.holdUntil > sound.engine.clock.now()) holdMix(sound, L.holdUntil);
    const rec = recordOf(doc);
    if (rec) scheduleVerify(sound, rec, sound.engine.clock.now());
    return;
  }
  if (TURN.choice) applyTurnMix(sound, { immediate: true });   // started mid-battle (no record yet): the current turn's mix
}

// ---------------------------------------------------------------------------------------------------------------
// Records arriving (every client)
function onRecordChange(doc) {
  const rec = recordOf(doc), L = local(doc);
  if (!rec) { L.appliedEpoch = null; L.appliedSeq = 0; return { how: "cleared" }; }
  if (rec.epoch === L.appliedEpoch && rec.seq <= L.appliedSeq) { L.ignored++; return { how: "ignored", seq: rec.seq }; }
  L.appliedEpoch = rec.epoch; L.appliedSeq = rec.seq; L.applied++;
  const S = liveSound(doc);
  if (!S) return { how: "stored", seq: rec.seq };   // not playing here: the next start aligns from it
  let out;
  try { out = isMixOnlyRecord(rec) ? applyMix(S, rec) : applyRecord(S, rec); } catch (e) { console.warn(TAG, "applying the section record failed; re-aligning", e); out = { how: "resync", result: resync(S, rec, "apply threw") }; }
  try { Hooks.callAll(SECTION_HOOK, { doc, record: rec, ...out }); } catch { /* ignore */ }
  return out;
}
/** Step 3d: a record whose newest change is a mix-only show (setMix): run that show only; section, anchor and entry are unchanged. */
function applyMix(S, rec) {
  const ctx = S.context, P = clockPair(ctx), tr = S.engine.score.transitions[rec.mix.name], showT = ctxOf(ctx, rec.mix.at, P);
  const res = S.engine.runTransition(rec.mix.name, { at: showT, allowPast: true });
  holdMix(S, showEndT(tr, showT));
  return { how: "mix", late: showT < S.engine.clock.now(), result: res && { showT: res.showT } };
}
function applyRecord(S, rec) {
  const E = S.engine, ctx = S.context, score = E.score, P = clockPair(ctx), now = E.clock.now();
  const kind = rec.entry?.kind;
  if (kind === "start" && rec.entry?.name === "game-pause") {
    // The shared clock was shifted by a game pause: this context may still be suspended (pause screen), so measure only once it runs.
    verifyWhenRunning(S, rec, MUSIC_STATE_CONFIG.gamePauseTolMs, "game pause");
    return { how: "gamepause-verify" };
  }
  if (kind === "start") {
    const a = measureAlignment(S, rec);
    local(S._doc).lastAlign = { ...a, seq: rec.seq, phase: "start" };
    if (!a.pending && !(Math.abs(a.errMs) <= MUSIC_STATE_CONFIG.resyncTolMs)) return { how: "start-resync", align: a, result: resync(S, rec, `start anchor off by ${Math.round(a.errMs)} ms`) };
    return { how: "start-ok", align: a };
  }
  if (kind === "show") {
    const showT = ctxOf(ctx, rec.showAt, P), tr = score.transitions[rec.entry.name];
    const res = E.runTransition(rec.entry.name, { at: showT, allowPast: true });
    holdMix(S, showEndT(tr, showT, rec.holdMixS));
    scheduleVerify(S, rec, Math.max(ctxOf(ctx, rec.enteredAt, P) + 0.6, now));
    return { how: "show", late: showT < now, result: res && { showT: res.showT, landT: res.landT } };
  }
  if (kind === "route") {
    const tr = score.transitions[rec.entry.name];
    let res = null;
    if (tr?.kind === "victory") res = E.victory(tr);
    else if (tr?.kind === "route") res = E.transition(tr.target, { ...tr, route: "natural", fallback: null });
    if (!res) return { how: "route-resync", result: resync(S, rec, `route ${rec.entry.name} refused: ${E.lastRefusal}`) };
    applyTurnMix(S);
    scheduleVerify(S, rec, now);
    return { how: "route", result: { route: res.route, switchT: res.switchT } };
  }
  // "bar": crossfade at the GM's switch time into the timeline
  const res = E.crossTo(specFromAnchor(score, rec.anchor), { anchorT: ctxOf(ctx, rec.enteredAt, P), at: ctxOf(ctx, rec.switchAt ?? rec.enteredAt, P), xfadeS: rec.xfadeS ?? 0.3, label: rec.section });
  if (isShowEntry(rec) && rec.showAt != null && score.transitions?.[rec.entry.name]) holdMix(S, showEndT(score.transitions[rec.entry.name], ctxOf(ctx, rec.showAt, P), rec.holdMixS));   // step 4b: a re-timed show keeps its hold
  applyTurnMix(S);
  scheduleVerify(S, rec, res.switchT + res.xfadeS);
  return { how: "bar", late: ctxOf(ctx, rec.switchAt ?? rec.enteredAt, P) < now, result: res };
}

// ---------------------------------------------------------------------------------------------------------------
// GM: setSection
function pickMove(score, from, to) {
  const fam = score.families || {};
  for (const [fs, ts, tr] of score.moves || []) if (fs.includes(fam[from]) && ts.includes(to)) return tr;
  return "bar";
}
/**
 * GM only. Move the playing adaptive track to section `name` through the musical transition for that pair of sections
 * (score.moves; else a crossfade on the next bar line), then replicate it.
 * opts: { transition (force a score transition name, or "bar"), at (server ms of a show's t=0: sync a landing to an
 *         animation; default now + showLeadMs), xfadeS ("bar" crossfade length; default one bar), sound (doc / uuid / name), force,
 *         holdMixS (step 4b: a show's turn-mix hold, s after its t=0, carried by the record: the turn mix resumes at the show's end) }.
 * Resolves { ok, state, local } or { ok:false, reason }.
 */
export async function setSection(name, opts = {}) {
  if (!isGM()) return { ok: false, reason: "GM only" };
  const doc = resolveDoc(opts.sound);
  if (!doc || !adaptiveSpecOf(doc)) return { ok: false, reason: "no adaptive track" };
  if (!doc.playing) return { ok: false, reason: "the adaptive track is not playing" };
  if (game.paused && !opts._fromGamePause) {
    // The music clock stands still during a game pause: the latest request per track waits for the unpause (opts.at is dropped).
    return new Promise((resolve) => {
      const p = GAMEPAUSE.pending.get(doc.id) ?? { resolvers: [] };
      p.name = name; p.opts = { ...opts, sound: doc }; p.resolvers.push(resolve);
      GAMEPAUSE.pending.set(doc.id, p);
    }).then((r) => ({ ...r, deferred: true }));
  }
  const score = scoreOfDoc(doc);
  if (!score?.sections?.[name]) return { ok: false, reason: `unknown section "${name}"` };
  const cur = recordOf(doc);
  const S = liveSound(doc);
  const from = cur?.section ?? (S ? sectionNameAt(score, S.engine.position().music ?? 0) : score.opening?.section ?? null);
  if (from === name && !opts.force) return { ok: true, noop: true, state: cur };
  let trName = opts.transition || pickMove(score, from, name);
  const holdOpt = Number(opts.holdMixS) > 0 ? Number(opts.holdMixS) : null;   // step 4b: this show's own turn-mix hold (s after its t=0)
  const rec = makeRecord({ epoch: cur?.epoch ?? serverNow(), seq: (cur?.seq ?? 0) + 1, section: name });
  rec.entry = { kind: "bar", name: trName, from, route: null };
  let localRes = null;

  const trM = score.transitions?.[trName], plM = !S && trM?.kind === "show" ? primaryLand(trM) : null;
  if (plM) {   // step 3b: a show (e.g. the victory) on a GM that does not play the track: recorded from the score, on the show's clock
    const showMs = opts.at != null ? Number(opts.at) : serverNow() + MUSIC_STATE_CONFIG.showLeadMs, st = plM.step;
    Object.assign(rec, showRecordFields(st, showMs), { holdMixS: holdOpt });
    rec.entry = { kind: "show", name: trName, from, route: null };
    localRes = { how: "model-show" };
  } else if (!S) {   // this GM does not play it (failed / still loading): a crossfade a little ahead, from the model
    const T = serverNow() + MUSIC_STATE_CONFIG.barFallbackLeadMs;
    Object.assign(rec, { anchor: sectionAnchor(score, name), enteredAt: T, switchAt: T, xfadeS: opts.xfadeS ?? MUSIC_STATE_CONFIG.resyncXfadeS });
    rec.entry.name = "bar";
    localRes = { how: "model-only" };
  } else {
    const E = S.engine, ctx = S.context, P = clockPair(ctx), now = E.clock.now();
    const tr = score.transitions?.[trName];
    const doBar = (why) => {
      const v = E._voiceAt(now) || E._voiceAt(now + E.leadS);
      const ref = v ? Math.max(now, v.startT) : now, nb = v ? E.nextBar(v, ref, E.leadS) : null;
      const T = nb ? ref + nb.d : now + E.leadS;
      const xf = opts.xfadeS ?? (nb ? E.barLenAt(E.toMusic(v.bank, nb.X)) : MUSIC_STATE_CONFIG.resyncXfadeS);
      const r = E.crossTo(name, { at: T, anchorT: T, xfadeS: xf, label: name });
      Object.assign(rec, { anchor: sectionAnchor(score, name), enteredAt: serverOf(ctx, T, P), switchAt: serverOf(ctx, T, P), xfadeS: r.xfadeS });
      rec.entry = { kind: "bar", name: "bar", from, route: why || "bar" };
      applyTurnMix(S);
      return { how: "bar", result: r };
    };
    if (!tr || trName === "bar") localRes = doBar("bar");
    else if (tr.kind === "route") {
      const pos = E.position(now), r = E.transition(tr.target, tr);
      if (!r) localRes = doBar(`route refused: ${E.lastRefusal}`);
      else if (r.route === "natural") {
        const L = pos.region && score.loops[pos.region];
        const tA = r.deferred && L ? now + (L.end - pos.pos) + E.guardS : now;   // a deferred re-point happens just after the seam
        const pA = E.position(tA);
        Object.assign(rec, { anchor: anchorOf({ offset: pA.music ?? pos.music, region: tr.target }), enteredAt: serverOf(ctx, tA, P) });
        rec.entry = { kind: "route", name: trName, from, route: "natural" };
        applyTurnMix(S);
        localRes = { how: "route", result: r };
      } else {   // the route's own fallback ran (bar / jump): replicate it as a timed crossfade
        const xf = r.xf ?? ((tr.xfadeMs ?? 20) / 1000);
        const centred = r.route === "jump";
        const tA = centred ? r.switchT - xf / 2 : r.switchT;
        const off = centred ? r.jump.to - xf / 2 : (r.entry ?? score.loops[tr.target].start);
        Object.assign(rec, { anchor: anchorOf({ offset: off, region: tr.target }), enteredAt: serverOf(ctx, tA, P), switchAt: serverOf(ctx, tA, P), xfadeS: xf });
        rec.entry = { kind: "bar", name: trName, from, route: r.route };
        applyTurnMix(S);
        localRes = { how: "route-fallback", result: r };
      }
    } else if (tr.kind === "show") {
      const showT = opts.at != null ? ctxOf(ctx, opts.at, P) : now + MUSIC_STATE_CONFIG.showLeadMs / 1000;
      // opts.at is the show's own t=0 (step 2b: a show-start hook). It is already a few ms past by the time it arrives here, and
      // without allowPast runTransition would move t=0 to now + leadS (measured: every landing 170 ms after the show's beat).
      const out = E.runTransition(trName, { at: showT, allowPast: opts.at != null });
      const pl = primaryLand(tr);
      if (!out || !pl || !out.voices[pl.idx]) localRes = doBar(`show ${trName} refused: ${E.lastRefusal}`);
      else {
        const pv = out.voices[pl.idx], st = pl.step;
        Object.assign(rec, { anchor: anchorOf({ offset: pv.offset, region: st.region ?? null, then: st.then, handover: !!st.handover, bank: st.bank }), enteredAt: serverOf(ctx, pv.startT, P), showAt: serverOf(ctx, out.showT, P), holdMixS: holdOpt });
        rec.entry = { kind: "show", name: trName, from, route: null };
        holdMix(S, showEndT(tr, out.showT, holdOpt));
        localRes = { how: "show", result: { showT: out.showT, landT: out.landT } };
      }
    } else if (tr.kind === "victory") {
      const pos = E.position(now), r = E.victory(tr);
      if (!r) localRes = doBar(`victory refused: ${E.lastRefusal}`);
      else if (r.route === "natural") {
        Object.assign(rec, { anchor: anchorOf({ offset: pos.music, region: null }), enteredAt: serverOf(ctx, now, P) });
        rec.entry = { kind: "route", name: trName, from, route: "natural" };
        localRes = { how: "victory", result: r };
      } else {
        const xf = (tr.xfadeMs ?? 300) / 1000;
        Object.assign(rec, { anchor: anchorOf({ offset: r.target, region: null }), enteredAt: serverOf(ctx, r.switchT, P), switchAt: serverOf(ctx, r.switchT, P), xfadeS: xf });
        rec.entry = { kind: "bar", name: trName, from, route: "jump" };
        localRes = { how: "victory-jump", result: r };
      }
    } else return { ok: false, reason: `transition "${trName}" (${tr.kind}) is not a section change` };
  }
  rec.writtenAt = serverNow();
  await writeRecord(doc, rec);
  try { Hooks.callAll(SECTION_HOOK, { doc, record: rec, how: "local", result: localRes }); } catch { /* ignore */ }
  return { ok: true, state: rec, local: localRes };
}

/**
 * Step 3d, GM only. Run a mix-only show (score transition with mixOnly: mode steps, no landing; the choir-alone Crystal Round) on the
 * playing adaptive track and replicate it: the record keeps its section / anchor / entry and gains `mix: { name, at, seq }` (the new
 * seq), so every client runs only that show, and a client that joins or reloads later reads the mix from the record (resolveStart).
 * opts: { sound, at (server ms of the show's t=0; default now + showLeadMs) }. Resolves { ok, state, local } or { ok:false, reason }.
 */
export async function setMix(name, opts = {}) {
  if (!isGM()) return { ok: false, reason: "GM only" };
  const doc = resolveDoc(opts.sound);
  if (!doc || !adaptiveSpecOf(doc)) return { ok: false, reason: "no adaptive track" };
  if (!doc.playing) return { ok: false, reason: "the adaptive track is not playing" };
  const score = scoreOfDoc(doc), tr = score?.transitions?.[name];
  if (!tr || tr.kind !== "show" || !tr.mixOnly) return { ok: false, reason: `transition "${name}" is not a mix-only show` };
  const cur = recordOf(doc);
  if (!cur) return { ok: false, reason: "no section record to attach the mix to" };
  const S = liveSound(doc), atMs = opts.at != null ? Number(opts.at) : serverNow() + MUSIC_STATE_CONFIG.showLeadMs;
  let localRes = { how: "model-mix" };
  if (S) {
    const out = S.engine.runTransition(name, { at: ctxOf(S.context, atMs), allowPast: opts.at != null });
    if (!out) return { ok: false, reason: `mix show ${name} refused: ${S.engine.lastRefusal}` };
    holdMix(S, showEndT(tr, out.showT));
    localRes = { how: "mix", result: { showT: out.showT } };
  }
  const seq = cur.seq + 1;
  const rec = { ...cur, seq, mix: { name, at: atMs, seq }, by: game.user?.id ?? cur.by, writtenAt: serverNow() };
  await writeRecord(doc, rec);
  try { Hooks.callAll(SECTION_HOOK, { doc, record: rec, how: "local", result: localRes }); } catch { /* ignore */ }
  return { ok: true, state: rec, local: localRes };
}

/**
 * Step 4b, GM only. Move the show the record's entry is running (`transition`, t=0 at `fromAt` server ms, default the record's
 * showAt) onto its TRUE t=0 `at` (server ms), e.g. the battle start once the awakening show really starts (the crack-out it was
 * announced from ends late by a varying amount). Section name = `name` (the record keeps its section).
 *   - |at - fromAt| < tolMs: nothing ({ ok, noop }).
 *   - a fromSilence show whose landing voice has not sounded yet (both the old and the new voice start are more than
 *     silentMarginMs ahead): the show is simply run again on the true clock (setSection; inaudible).
 *   - otherwise: an equal-power crossfade of xfadeS into the same landing timeline anchored on the true clock (the track seeks by
 *     the error), switched showLeadMs from now so every client switches at the same moment. Replicated as a crossfade record
 *     (entry { kind: "bar", name: <transition>, route: "retime" }, showAt = the true t=0, isShowEntry): live clients crossfade the
 *     same way, a late joiner lands on the corrected timeline and keeps the show's turn-mix hold.
 * opts: { sound, transition, at, fromAt, tolMs, xfadeS, holdMixS }. Resolves { ok, errMs, how, state } or { ok: false, reason }.
 */
export const RETIME_ROUTE = "retime";
export const RETIME_CONFIG = { tolMs: 30, xfadeS: 0.25, silentMarginMs: 150 };
export async function retimeShow(name, opts = {}) {
  if (!isGM()) return { ok: false, reason: "GM only" };
  const doc = resolveDoc(opts.sound);
  if (!doc || !adaptiveSpecOf(doc)) return { ok: false, reason: "no adaptive track" };
  if (!doc.playing) return { ok: false, reason: "the adaptive track is not playing" };
  if (game.paused) return { ok: false, reason: "the game is paused" };
  const score = scoreOfDoc(doc), trName = opts.transition, tr = score?.transitions?.[trName];
  const pl = tr?.kind === "show" ? primaryLand(tr) : null;
  if (!pl) return { ok: false, reason: `transition "${trName}" is not a show with a landing` };
  const at = Number(opts.at);
  if (!Number.isFinite(at)) return { ok: false, reason: "no true t=0" };
  const cur = recordOf(doc);
  if (isShowEntry(cur) && cur.entry.name !== trName) return { ok: false, reason: `the record runs another show (${cur.entry.name})` };
  const recAt = isShowEntry(cur) && cur.entry.name === trName ? cur.showAt : null;
  const fromAt = Number.isFinite(Number(opts.fromAt)) && opts.fromAt != null ? Number(opts.fromAt) : recAt;
  if (fromAt == null) return { ok: false, reason: "the record is not running this show" };
  const errMs = at - fromAt, tolMs = opts.tolMs ?? RETIME_CONFIG.tolMs;
  if (Math.abs(errMs) < tolMs) return { ok: true, noop: true, errMs, how: "noop" };
  const st = pl.step, f = showRecordFields(st, at), now = serverNow();
  const holdMixS = Number(opts.holdMixS) > 0 ? Number(opts.holdMixS) : (cur?.holdMixS ?? null);
  const oldEnter = fromAt + (st.at - (st.land - st.from)) * 1000;
  if (tr.fromSilence && Math.min(oldEnter, f.enteredAt) > now + RETIME_CONFIG.silentMarginMs) {
    const r = await setSection(name, { sound: doc, at, transition: trName, force: true, holdMixS: holdMixS ?? undefined });
    return { ...r, errMs, how: "rerun" };
  }
  const S = liveSound(doc), xfadeS = opts.xfadeS ?? RETIME_CONFIG.xfadeS, switchMs = now + MUSIC_STATE_CONFIG.showLeadMs;
  let localRes = { how: "model-retime" }, sw = switchMs, xf = xfadeS;
  if (S) {
    const E = S.engine, ctx = S.context, P = clockPair(ctx);
    const r = E.crossTo(specFromAnchor(score, f.anchor), { anchorT: ctxOf(ctx, f.enteredAt, P), at: ctxOf(ctx, switchMs, P), xfadeS, label: RETIME_ROUTE });
    sw = serverOf(ctx, r.switchT, P); xf = r.xfadeS;
    holdMix(S, showEndT(tr, ctxOf(ctx, at, P), holdMixS));
    localRes = { how: RETIME_ROUTE, result: { switchT: r.switchT, anchorT: r.anchorT, xfadeS: r.xfadeS } };
  }
  const rec = makeRecord({ epoch: cur?.epoch ?? now, seq: (cur?.seq ?? 0) + 1, section: cur?.section ?? name, anchor: f.anchor, enteredAt: f.enteredAt,
    showAt: at, switchAt: sw, xfadeS: xf, holdMixS });
  rec.entry = { kind: "bar", name: trName, from: cur?.section ?? null, route: RETIME_ROUTE };
  rec.writtenAt = serverNow();
  await writeRecord(doc, rec);
  try { Hooks.callAll(SECTION_HOOK, { doc, record: rec, how: "local", result: localRes }); } catch { /* ignore */ }
  return { ok: true, errMs, how: RETIME_ROUTE, state: rec, local: localRes };
}

/** Record fields of a show's primary landing from the score alone (no engine): voice start = t0 + at - (land - from). */
export function showRecordFields(st, showMs) {
  return { anchor: anchorOf({ offset: st.from, region: st.region ?? null, then: st.then, handover: !!st.handover, bank: st.bank }), enteredAt: showMs + (st.at - (st.land - st.from)) * 1000, showAt: showMs };
}

// ---------------------------------------------------------------------------------------------------------------
// GM: battle end (step 3b)
export const BATTLE_END_TRANSITION = "battle_end_fade";
export const BATTLE_END_MAX_WAIT_MS = 30000;
/** Step 4b: the battle end never waits longer than this for the fade record's write (a hung server round trip must not hold the stop). */
export const BATTLE_END_WRITE_MAX_MS = 1000;
/**
 * What the battle end does to a playing adaptive track, from its record (pure):
 *   { how: "ending-owns" | "fade-running", waitMs }  the record's entry is a show that ends the music (the victory, or a
 *                                                     battle-end fade already running): nothing new; wait for its end
 *   { how: "fade", transition, fadeS, waitMs }       anything else: fade out (score transition battle_end_fade)
 *   { how: "none", waitMs: 0 }                       the score has no battle_end_fade: stop as before
 */
export function battleEndPlan(score, rec, nowMs) {
  const tr = rec?.entry?.kind === "show" ? score?.transitions?.[rec.entry.name] : null;
  if (endsMusic(tr) && rec.showAt != null) {
    const endMs = rec.showAt + endStepS(tr) * 1000;
    return { how: rec.entry.name === BATTLE_END_TRANSITION ? "fade-running" : "ending-owns", name: rec.entry.name, waitMs: Math.min(BATTLE_END_MAX_WAIT_MS, Math.max(0, endMs - nowMs)) };
  }
  const mtr = rec?.mix ? score?.transitions?.[rec.mix.name] : null;   // a mix-only show that ends the music (the Ascension's drain) owns the ending too
  if (endsMusic(mtr) && Number.isFinite(rec.mix.at)) {
    const endMs = rec.mix.at + endStepS(mtr) * 1000;
    return { how: "ending-owns", name: rec.mix.name, waitMs: Math.min(BATTLE_END_MAX_WAIT_MS, Math.max(0, endMs - nowMs)) };
  }
  const F = score?.transitions?.[BATTLE_END_TRANSITION];
  if (!F) return { how: "none", waitMs: 0 };
  const fade = (F.steps || []).find(s => s.op === "busFade");
  return { how: "fade", transition: BATTLE_END_TRANSITION, fadeS: fade?.durS ?? 0, waitMs: (endStepS(F) ?? 0) * 1000 };
}
/**
 * GM, before the playlist stops an adaptive battle track (director-vfx.js stopBattleBgm). After the victory: nothing is cut,
 * resolves once the victory's own end has passed (normally already: the prompt comes after the black). Otherwise every
 * client fades the track out (battle_end_fade, replicated as a show record on the track) and this resolves when the fade
 * is over. Resolves { how, waitMs, ... }; never throws. A plain (unflagged) track never comes here.
 */
const _ending = new Map();   // doc.id -> the battle end in flight (two callers, e.g. End Battle + the battle-end FX, share one fade)
export function endAdaptiveTrack(sound = null) {
  const doc = resolveDoc(sound);
  if (doc?.id && _ending.has(doc.id)) return _ending.get(doc.id);
  const p = endAdaptiveTrackOnce(doc);
  if (doc?.id) { _ending.set(doc.id, p); p.finally(() => { if (_ending.get(doc.id) === p) _ending.delete(doc.id); }); }
  return p;
}
async function endAdaptiveTrackOnce(doc) {
  try {
    if (!isGM()) return { how: "not GM", waitMs: 0 };
    if (!doc || !adaptiveSpecOf(doc) || !doc.playing) return { how: "not playing", waitMs: 0 };
    const score = scoreOfDoc(doc);
    if (!score) return { how: "no score", waitMs: 0 };
    const cur = recordOf(doc), now = serverNow(), plan = battleEndPlan(score, cur, now), began = Date.now();
    if (plan.how === "fade") {
      const S = liveSound(doc), tr = score.transitions[plan.transition];
      if (S) {
        const E = S.engine, P = clockPair(S.context), out = E.runTransition(plan.transition, { at: ctxOf(S.context, now, P), allowPast: true });
        if (out) holdMix(S, showEndT(tr, out.showT));
      }
      const op = score.opening?.section ?? "intro";
      const base = cur ?? makeRecord({ epoch: now, seq: 0, section: op, anchor: sectionAnchor(score, op), enteredAt: now });
      const rec = { ...base, seq: (cur?.seq ?? 0) + 1, entry: { kind: "show", name: plan.transition, from: cur?.section ?? null, route: null }, showAt: now, switchAt: null, xfadeS: null, holdMixS: null, by: game.user?.id ?? null, writtenAt: serverNow() };
      const w = await Promise.race([writeRecord(doc, rec).then(() => "written"), sleep(BATTLE_END_WRITE_MAX_MS).then(() => "timeout")]);
      if (w === "timeout") console.warn(TAG, `battle end: the fade record was not written within ${BATTLE_END_WRITE_MAX_MS} ms (the track stops on time anyway)`);
    }
    // step 4b: the wait is counted from the call (the write above is inside it), so the stop comes at the fade's / victory's end
    const left = plan.waitMs - (Date.now() - began);
    if (plan.waitMs > 0 && left > 0) await sleep(left + 50);
    return plan;
  } catch (e) {
    console.warn(TAG, "battle end failed (the track stops now)", e);
    return { how: "error", waitMs: 0 };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// GM: start / stop stamps
const _ownStartWaiters = new Map();   // doc.id -> [resolve]
function waitOwnStart(doc, ms) {
  return new Promise((resolve) => {
    const list = _ownStartWaiters.get(doc.id) || []; _ownStartWaiters.set(doc.id, list);
    const t = setTimeout(() => { const i = list.indexOf(done); if (i >= 0) list.splice(i, 1); resolve(null); }, ms);
    function done(p) { clearTimeout(t); resolve(p); }
    list.push(done);
  });
}
function onDocPlaying(doc, playing) {
  if (!doc || !adaptiveSpecOf(doc) || !isActiveGM()) return;
  if (!playing) { clearRecord(doc); return; }
  const hookMs = serverNow(), wait = waitOwnStart(doc, MUSIC_STATE_CONFIG.ownStartWaitMs);
  (async () => {
    const st = await wait;
    if (!doc.playing) return;
    const score = scoreOfDoc(doc); if (!score) return;
    if (recordOf(doc)?.entry?.kind === "show") return;   // step 3c: the battle start's show record (director openingStart) is newer than this estimate
    let anchor, enteredAt, how;
    const v = st?.sound?.engine?.session?.voices?.[0];
    if (v && !st.aligned) {
      const m = v.meta || {};
      anchor = anchorOf({ offset: v.offset, region: v.region, then: m.then, handover: !!m.handover, bank: v.bank });
      enteredAt = serverOf(st.sound.context, v.startT); how = "own-start";
    } else {
      const off = Number(doc.pausedTime) || 0;
      anchor = off > 0 ? anchorOf({ offset: off, region: doc.repeat ? undefined : null }) : sectionAnchor(score, score.opening?.section ?? "intro");
      if (off > 0 && doc.repeat) { const L = score.loops; anchor.region = L.A && off < L.A.end ? "A" : L.B && off < L.B.end ? "B" : null; }
      enteredAt = hookMs + MUSIC_STATE_CONFIG.startLeadMs; how = st?.aligned ? "estimate (own start was aligned to an older record)" : "estimate";
    }
    const section = anchor.bank !== "main" ? "crystalLoop" : sectionNameAt(score, anchor.offset);
    const rec = makeRecord({ epoch: serverNow(), seq: 1, section, enteredAt, anchor });
    rec.entry = { kind: "start", name: how, from: null, route: null };
    await writeRecord(doc, rec);
    if (TURN.key != null) writeTurnState(null, doc);   // step 4e: the current turn status under the new epoch (a joiner reads it)
  })().catch(e => console.warn(TAG, "start stamp failed", e));
}

// ---------------------------------------------------------------------------------------------------------------
// API
export function getState(sound = null) {
  const doc = resolveDoc(sound);
  if (!doc) return { record: null, live: null, turn: { status: TURN.status, choice: TURN.choice, adopted: TURN.adopted }, clock: clockState() };
  const L = local(doc), S = liveSound(doc), rec = recordOf(doc);
  let live = null;
  if (S) {
    const E = S.engine, p = E.position();
    live = { section: p.section, bank: p.bank, pos: p.pos, music: p.music, region: p.region, mode: E.modeName, modeStatus: E.modeStatus(), alignment: rec ? measureAlignment(S, rec) : null };
  }
  return {
    doc: { id: doc.id, name: doc.name, uuid: doc.uuid, playing: doc.playing }, record: rec,
    applied: { epoch: L.appliedEpoch, seq: L.appliedSeq, ignored: L.ignored, applied: L.applied, resyncs: L.resyncs, holdUntil: L.holdUntil },
    live, lastAlign: L.lastAlign, lastMix: L.lastMix,
    turn: { status: TURN.status, choice: TURN.choice, received: TURN.received, adopted: TURN.adopted },
    clock: clockState(),
  };
}
export function alignment(sound = null) {
  const doc = resolveDoc(sound), S = doc && liveSound(doc), rec = doc && recordOf(doc);
  return S && rec ? measureAlignment(S, rec) : null;
}

/** Step 4e test seam (music-clock-turn.test.mjs): the turn-status internals and the start resolver, no Foundry needed. */
export const _turnTest = {
  onTurnStatus, syncTurnCounter, adoptTurnFromFlag, liveTurnCur, writeTurnState, resolveStart, clockFrozen,
  turn: () => ({ ...TURN }), local: (doc) => local(doc),
  reset() { Object.assign(TURN, { status: null, key: null, choice: null, enemyActs: 0, received: 0, adopted: null, heardAt: null }); LOCAL.clear(); },
};

let _hooked = false;
export function initMusicState() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  setAdaptiveStartResolver(resolveStart);
  Hooks.on(TURN_HOOK, (st) => { try { onTurnStatus(st); } catch (e) { console.warn(TAG, "turn status failed", e); } });
  Hooks.on(START_HOOK, (p) => {
    try {
      const list = p?.doc && _ownStartWaiters.get(p.doc.id);
      if (list?.length) for (const fn of list.splice(0)) fn(p);
      onEngineStart(p);
    } catch (e) { console.warn(TAG, "engine start handler failed", e); }
  });
  Hooks.on("updatePlaylistSound", (doc, changed) => {
    const f = changed?.flags?.[MODULE_ID];
    if (f && ((FLAG in f) || (`-=${FLAG}` in f))) { try { onRecordChange(doc); } catch (e) { console.warn(TAG, "record change failed", e); } }
    if (f && (TURN_FLAG in f)) { try { syncTurnCounter(doc); } catch (e) { console.warn(TAG, "turn counter sync failed", e); } }
    if (changed && "playing" in changed) onDocPlaying(doc, changed.playing);
  });
  // Playlist#playSound / stopSound update the PARENT playlist: no updatePlaylistSound hook for them.
  Hooks.on("updatePlaylist", (playlist, changed) => {
    for (const s of (Array.isArray(changed?.sounds) ? changed.sounds : [])) {
      if (s && "playing" in s) onDocPlaying(playlist.sounds?.get?.(s._id), s.playing);
    }
  });
  Hooks.on("pauseGame", (paused) => { onGamePause(!!paused).catch(e => console.warn(TAG, "game pause handler failed", e)); });
  Hooks.once("ready", () => {
    if (game.paused && GAMEPAUSE.startAt == null) GAMEPAUSE.startAt = serverNow();   // joined mid-pause: the pause length is under-estimated (clients re-align)
    // A record left on a track that is not playing (the GM was gone when it stopped) would place the next start wrongly.
    if (isActiveGM()) for (const d of adaptiveDocs()) if (!d.playing && recordOf(d)) clearRecord(d);
    { const d = findPlayingDoc(); if (d) syncTurnCounter(d, { correct: false }); }   // step 4e: also adopts the GM's current turn status
    CLOCK.start();   // step 4e: the music clock's boot burst (the music itself starts later, after the audio unlock)
    const api = {
      setSection, setMix, retimeShow, getState, alignment, turnModeFor, serverNow, stateConfig: MUSIC_STATE_CONFIG, endAdaptiveTrack, battleEndPlan, turnMixFrozen,
      clock: clockState, clockConfig: CLOCK_CONFIG, musicMsFromFoundry, foundryServerNow,
      resync: (sound = null) => { const doc = resolveDoc(sound), S = doc && liveSound(doc), rec = doc && recordOf(doc); return S && rec ? resync(S, rec, "api") : null; },
      _stateTest: { onRecordChange: (s) => onRecordChange(resolveDoc(s)), onTurnStatus, turnFlag: (s) => turnFlagOf(resolveDoc(s)), clockPair, local: (s) => { const d = resolveDoc(s); return d ? LOCAL.get(d.id) ?? null : null; }, turn: () => ({ ...TURN }), liveSounds: () => liveSounds().map(s => s._doc?.name) },
    };
    globalThis.FUCompanion = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    globalThis.FUCompanion.api.adaptiveBgm = Object.assign(globalThis.FUCompanion.api.adaptiveBgm || {}, api);
    try {
      const mod = game.modules?.get?.(MODULE_ID);
      if (mod) { mod.api = mod.api || {}; mod.api.adaptiveBgm = globalThis.FUCompanion.api.adaptiveBgm; }
    } catch { /* ignore */ }
  });
}

initMusicState();
