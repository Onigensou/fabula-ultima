/**
 * Adaptive BGM step 2b (2026-12-07): game events -> music sections, GM side. Step 3a (2026-12-08): Army of the Damned.
 *
 * Listens to Hooks "fu.bossShowStart" (fired on the GM that presents a boss show):
 *   - sealing-crystal/nidhogg-fall-show.js presentNidhoggFall    { show: "nidhogg-fall", kind: "first" | "repeat", beats }
 *   - sealing-crystal/nidhogg-return-show.js presentNidhoggReturn { show: "nidhogg-return", kind: "return", plan }
 *   - conflict-event/events/soul-tithe.js announceArmyMusic       { show: "nidhogg-army", kind: "army", preRoll: true, played }
 *   all with { startedAt (server ms = the show's t=0), sceneId, coreTokenId }
 * and looks the event up in the PLAYING adaptive track's score: score.director.shows["<show>:<kind>"] (score-nidhogg.js).
 * A rule is { section, transition, leadS? }, { keep: true } (no change) or { when: <condition>, then, else }. Conditions:
 *   sectionFamilyIs: 'B'|[..] the family (score.families) of the section the music is in now (the replicated record's
 *                             section; else the live position) is one of these (unknown: else)
 *   beatNear: { beat, s, tolS } the show reports ev.beats[beat] within tolS of s (no such beat: else)
 * It then calls setSection(section, { at: startedAt, transition, force: true }): the GM runs the show transition against the
 * show's own t=0, and the replicated record (music-state.js) carries showAt, so every client (and a late / reloading one)
 * schedules the same landing on the same server-time clock.
 *
 * PRE-ROLL (step 3a): a show that can be held back fires the hook with `preRoll: true` BEFORE it starts and reads
 * `ev.holdS` back right after Hooks.callAll returns. When the resolved rule has `leadS` (its music turn starts that long
 * before the show's t=0: negative step times), planBossShow sets, synchronously inside the hook call,
 *   ev.holdS     = leadS + PREROLL_MARGIN_S     (the caller waits this long before it starts the show)
 *   ev.startedAt = hook time + ev.holdS * 1000   (the show's t=0 the music is scheduled against)
 * so the music turn falls PREROLL_MARGIN_S after the hook (time for the record to reach the players before the turn).
 * Every other outcome (no adaptive track, no rule, keep, a rule without leadS, not the GM) leaves ev.holdS = 0: no delay.
 * `played: false` (the show was due but will not play) runs the same transition with no show (the caller does not wait).
 *
 * Nothing happens when no adaptive track plays, its score has no director rules, or the event has no rule (an unflagged
 * battle track is untouched). Victory (step 3b): armVictory below.
 * Battle start (step 3c): openingStart below ("nidhogg-opening" hook from the opening show); step 4b: openingReanchor (its second
 * hook, kind "reanchor", when the awakening show really starts).
 * Step 4b: a rule's holdMixS (a number, or a length model, holdMixSOf) is the show's turn-mix hold: the turn mix resumes when the
 * show ends, not right after its landing. A pre-rolled show reports its real start afterwards (ev.t0Report: noteShowT0, logged).
 * Battle end (step 3b): music-state.js endAdaptiveTrack (called by director-vfx.js stopBattleBgm).
 * Named after the first score that uses it; the code is generic (rules are score data).
 */
import { adaptiveSpecOf, getAdaptiveScore } from "./playlist-adaptive.js";
import { setSection, setMix, retimeShow, serverNow, musicMsFromFoundry, MUSIC_STATE_CONFIG } from "./music-state.js";

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[FUCompanion][AdaptiveBGM][director]";
const STATE_FLAG = "adaptiveState";   // music-state.js FLAG (the replicated section record)
export const SHOW_START_HOOK = "fu.bossShowStart";
/** A pre-rolled music turn starts this long after the hook (s): the record reaches the players before the turn. */
export const PREROLL_MARGIN_S = (MUSIC_STATE_CONFIG?.showLeadMs ?? 350) / 1000;
/** A held show never waits longer than this (s), whatever a score says. */
export const MAX_HOLD_S = 6;

const LOG = [];   // last decisions (diagnostics / tests): { at, event, rule, section, transition, result }
const remember = (x) => { LOG.push(x); if (LOG.length > 20) LOG.shift(); return x; };
export const directorLog = () => LOG.slice();

function playingAdaptiveDoc() {
  for (const pl of (game.playlists ?? [])) for (const s of (pl.sounds ?? [])) if (s.playing && adaptiveSpecOf(s)) return s;
  return null;
}
/**
 * The section the music is in now and its family: { section, family }. Explicit ev.musicSection wins (rigs); else the
 * replicated record's section (doc flag, the same on every client and after a reload; a `keep` leaves it as it was, so a
 * fight that reached loop B reads 'climax' / 'loopB' = family B through every later fall and return); else the live
 * engine position's range name; else nulls.
 */
export function musicSectionOf(score, { doc = null, ev = null } = {}) {
  let section = ev?.musicSection ?? null;
  if (!section) section = doc?.flags?.[MODULE_ID]?.[STATE_FLAG]?.section ?? null;
  if (!section && doc) {
    try { section = doc.sound?.engine?.position?.()?.section ?? null; } catch { section = null; }
  }
  if (section === "crystalChoir") section = "crystal";
  const family = section ? (score?.families?.[section] ?? null) : null;
  const mix = ev?.musicMix ?? doc?.flags?.[MODULE_ID]?.[STATE_FLAG]?.mix?.name ?? null;   // step 3d: the mix-only show the record carries
  return { section, family, mix };
}
/**
 * Step 4b: a rule's turn-mix hold (s after the show's t=0) for this event, or null. ev.showEndS (a show that reports its own end)
 * wins; else rule.holdMixS: a number, or a model { baseS, perS, minS, count, defaultCount } = max(minS, baseS + perS x (n - 1)) with
 * n = ev[count] (e.g. the Army's fragments; missing = defaultCount).
 */
export function holdMixSOf(rule, ev) {
  const own = Number(ev?.showEndS);
  if (Number.isFinite(own) && own > 0) return own;
  const h = rule?.holdMixS;
  if (typeof h === "number") return h > 0 ? h : null;
  if (!h || typeof h !== "object") return null;
  let n = Number(h.count ? ev?.[h.count] : NaN);
  if (!(Number.isFinite(n) && n >= 1)) n = Number(h.defaultCount) || 1;
  const v = Math.max(Number(h.minS) || 0, (Number(h.baseS) || 0) + (Number(h.perS) || 0) * (Math.round(n) - 1));
  return v > 0 ? v : null;
}
/**
 * Resolve a rule to { section, transition, leadS, holdMixS, why } or { keep: true, why } (no section change), or null.
 * env = { section, family } (musicSectionOf) for sectionFamilyIs.
 */
export function resolveRule(rule, ev, env = {}) {
  let why = null;
  for (let i = 0; rule && rule.when && i < 6; i++) {
    const w = rule.when;
    if (w.sectionFamilyIs != null) {
      const want = [].concat(w.sectionFamilyIs), fam = env?.family ?? null;
      const yes = fam != null && want.includes(fam);          // unknown section: the else branch
      why = { ...why, section: env?.section ?? null, family: fam, familyIs: want, branch: yes ? "then" : "else" };
      rule = yes ? rule.then : rule.else;
    } else if (w.mixIs != null) {
      const yes = env?.mix != null && env.mix === w.mixIs;   // step 3d: the record's mix-only show (the choir-alone Crystal Round)
      why = { ...why, mix: env?.mix ?? null, mixIs: w.mixIs, branch: yes ? "then" : "else" };
      rule = yes ? rule.then : rule.else;
    } else if (w.beatNear != null) {
      const { beat, s, tolS = 0.05 } = w.beatNear, got = Number(ev?.beats?.[beat]);
      const yes = Number.isFinite(got) && Math.abs(got - s) <= tolS;   // no such beat: the else branch
      why = { ...why, beat, beatS: Number.isFinite(got) ? got : null, near: s, branch: yes ? "then" : "else" };
      rule = yes ? rule.then : rule.else;
    } else rule = rule.then;
  }
  if (rule?.mix) { const dm = Number(rule.deferS); return { mix: rule.mix, keep: true, section: null, transition: null, leadS: 0, deferS: Number.isFinite(dm) && dm > 0 ? dm : 0, why }; }   // (oath-v3) deferS also for a mix-only show   // step 3d: a mix-only show, the section stays
  if (rule?.keep) return { keep: true, section: null, transition: null, leadS: 0, why };
  if (!rule?.section) return null;
  const lead = Number(rule.leadS), defer = Number(rule.deferS);
  return { section: rule.section, transition: rule.transition ?? null, leadS: Number.isFinite(lead) && lead > 0 ? lead : 0, holdMixS: holdMixSOf(rule, ev), deferS: Number.isFinite(defer) && defer > 0 ? defer : 0, why };
}

/**
 * (oath-v7, 2026-12-12) A rule's `deferS`: the GM runs its setSection that long after the show's t=0 instead of inside the
 * show-start hook. Measured in the Oath's live plays: the hook's synchronous work (runTransition: ~12 ms of AudioParam curves)
 * fell on the show's first frame, and the record write's re-render the frame after (31-74 ms frames). The transition is
 * scheduled against the show's own t=0 either way (setSection with `at` = the show's start runs with allowPast), so the
 * landing times do not move as long as the run comes before the transition's first step. Clamped to the first step's time
 * less DEFER_MARGIN_S (the record's trip to the players); no deferral for a pre-rolled show (its lead runs before t=0).
 */
export const DEFER_MARGIN_S = 1.5;
/** The earliest show second a show transition acts on (a land step: when its voice starts), or null. */
export function firstStepS(tr) {
  let m = Infinity;
  for (const s of tr?.steps ?? []) {
    const at = Number(s.at);
    if (!Number.isFinite(at)) continue;
    const t = s.op === "land" ? at - ((Number(s.land) || 0) - (Number(s.from) || 0)) : at;
    if (t < m) m = t;
  }
  return Number.isFinite(m) ? m : null;
}
/** The deferral (s after the show's t=0) planBossShow uses for resolved rule r: 0 = run inside the hook, as before. */
export function deferSOf(r, score, ev = null) {
  if (!(r?.deferS > 0) || ev?.preRoll || r.leadS > 0) return 0;
  const tr = score?.transitions?.[r.transition];
  const first = tr?.kind === "show" ? firstStepS(tr) : null;
  if (first == null) return 0;
  return Math.max(0, Math.min(r.deferS, first - DEFER_MARGIN_S));
}

/**
 * Synchronous part of a show event (runs inside Hooks.callAll): find the track, resolve the rule, and for a pre-rolled
 * event with a lead set ev.holdS / ev.startedAt (see the header). Returns { skip } (a log entry) or a plan for runPlan.
 * `env` (tests / rigs): { isGM, doc, score, now } replace the Foundry lookups.
 */
export function planBossShow(ev, env = {}) {
  if (ev && typeof ev === "object" && ev.preRoll && !(Number(ev.holdS) > 0)) ev.holdS = 0;
  const isGM = env.isGM ?? !!game.user?.isGM;
  if (!isGM || !ev?.show) return null;
  const now = env.now ?? serverNow();
  const key = `${ev.show}:${ev.kind ?? ""}`;
  const doc = env.doc !== undefined ? env.doc : playingAdaptiveDoc();
  if (!doc) return { skip: { at: now, event: key, skipped: "no adaptive track playing" } };
  const score = env.score ?? getAdaptiveScore(adaptiveSpecOf(doc)?.score);
  const rule = score?.director?.shows?.[key];
  if (!rule) return { skip: { at: now, event: key, skipped: score?.director ? "no rule for this event" : "score has no director rules" } };
  const music = musicSectionOf(score, { doc, ev });
  const r = resolveRule(rule, ev, music);
  if (!r) return { skip: { at: now, event: key, skipped: "rule resolved to nothing", why: null } };
  if (r.mix) return { doc, key, r, at: Number(ev.startedAt) > 0 ? Number(ev.startedAt) : now, holdS: 0, played: ev.played !== false, mix: r.mix, deferS: ev.played !== false ? deferSOf({ deferS: r.deferS, transition: r.mix, leadS: 0 }, score, ev) : 0 };   // step 3d: no hold, the section stays
  if (r.keep) return { skip: { at: now, event: key, skipped: "keep: the playing section continues", why: r.why } };
  let at = Number(ev.startedAt) > 0 ? Number(ev.startedAt) : now, holdS = 0;
  if (ev.preRoll && r.leadS > 0) {
    holdS = Math.min(MAX_HOLD_S, r.leadS + PREROLL_MARGIN_S);
    at = now + holdS * 1000;
    ev.holdS = holdS; ev.startedAt = at;
  }
  return { doc, key, r, at, holdS, played: ev.played !== false, deferS: ev.played !== false ? deferSOf(r, score, ev) : 0 };
}
/** ms from now until a deferred plan's run (0 = run now). */
export function deferMsOf(plan, now = serverNow()) {
  if (!plan || plan.skip || !(plan.deferS > 0)) return 0;
  return Math.max(0, plan.at + plan.deferS * 1000 - now);
}

async function runPlan(plan, env = {}) {
  if (!plan) return null;
  if (plan.skip) return remember(plan.skip);
  const { doc, key, r, at, holdS, played } = plan;
  let res;
  if (plan.mix) {   // step 3d: the choir-alone Crystal Round (a mix-only show on the show's own clock; no section change)
    try { res = await (env.setMix ?? setMix)(plan.mix, { sound: doc, at }); }
    catch (e) { console.warn(TAG, "setMix failed", e); res = { ok: false, reason: String(e) }; }
    if (!res?.ok) console.warn(TAG, `${key} -> mix ${plan.mix} refused: ${res?.reason}`);
    return remember({ at: serverNow(), event: key, startedAt: at, holdS, played, mix: plan.mix, deferS: plan.deferS || 0, why: r.why, ok: !!res?.ok, how: res?.local?.how ?? null, reason: res?.reason ?? null });
  }
  // step 4b: holdMixS only for a show that plays (a skipped show, played: false, has no picture to wait for)
  const holdMixS = played && r.holdMixS > 0 ? r.holdMixS : undefined;
  try { res = await (env.setSection ?? setSection)(r.section, { sound: doc, at, transition: r.transition ?? undefined, force: true, holdMixS }); }
  catch (e) { console.warn(TAG, "setSection failed", e); res = { ok: false, reason: String(e) }; }
  if (!res?.ok) console.warn(TAG, `${key} -> ${r.section} refused: ${res?.reason}`);
  return remember({ at: serverNow(), event: key, startedAt: at, holdS, played, section: r.section, transition: r.transition, holdMixS: holdMixS ?? null, deferS: plan.deferS || 0, why: r.why, ok: !!res?.ok, how: res?.local?.how ?? null, reason: res?.reason ?? null, landT: res?.local?.result?.landT ?? null });
}

/**
 * Step 4b: a pre-rolled show reports when it REALLY started (soul-tithe.js playArmyShow: the show's oni:animationStart on the GM),
 * { show, kind, t0Report: true, plannedAt (the t=0 the music was scheduled on, ev.startedAt of the cue), startedAt }. Logged
 * (directorLog: event "<show>:<kind>:t0", errMs = startedAt - plannedAt; positive = the picture is late, the music early) for the
 * in-game measurement; the music is not moved (the show is warmed up before the cue, so the error is small by design).
 */
export function noteShowT0(ev) {
  const plannedAt = Number(ev?.plannedAt), startedAt = Number(ev?.startedAt);
  const errMs = Number.isFinite(plannedAt) && Number.isFinite(startedAt) ? startedAt - plannedAt : null;
  if (errMs != null && Math.abs(errMs) > 50) console.warn(TAG, `${ev.show}:${ev.kind} started ${Math.round(errMs)} ms off the music's t=0`);
  return remember({ at: serverNow(), event: `${ev?.show}:${ev?.kind ?? ""}:t0`, plannedAt: Number.isFinite(plannedAt) ? plannedAt : null, startedAt: Number.isFinite(startedAt) ? startedAt : null, errMs });
}

export async function onBossShowStart(ev, env = {}) {
  return runPlan(planBossShow(ev, env), env);
}

// ---------------------------------------------------------------------------------------------------------------
// Step 3b: the victory (score.director.victory = { show, section, transition }).
// The defeat reactor (battle-director/defeat-reactor.js stopBgmForDefeat, GM, on the killing blow of a stopsBgm style)
// calls armVictory instead of cutting an adaptive track. The victory's t=0 is the death show's own start: the
// "fu.bossShowStart" hook { show: "crystal-death", startedAt, tokenId } its CrystalDeathShow fires on every client that
// draws it (crystal-death-show.js). The hook and the arm come in either order within a few ms (both follow the blow in
// one task); a hook seen up to VICTORY_RECENT_MS before the arm counts. No hook within VICTORY_ANCHOR_WAIT_MS (a GM that
// draws nothing) = t=0 is the blow (the arm's time). The hook alone (a rig playing a death) never starts a victory.
/** Wait this long (ms) for the GM's death show hook after the arm, then anchor on the blow. */
export const VICTORY_ANCHOR_WAIT_MS = 250;
/** A death show hook seen this long (ms) before the arm still anchors it. */
export const VICTORY_RECENT_MS = 3000;
export const DEATH_SHOW = "crystal-death";
export const OPENING_SHOW = "nidhogg-opening";
let LAST_DEATH = null;   // { tokenId, startedAt, seenAt }
let ARMED = null;        // the armed victory waiting for its anchor
let VICTORY_RUN = null;  // { docId, tokenId, at, anchor } once started (one per token; a repeat arm is a no-op)
const tokenIdOf = (uuid) => (uuid ? String(uuid).split(".").pop() : null);

function fireVictory(a, at, anchor) {
  if (a.done) return null;
  a.done = true;
  clearTimeout(a.timer);
  if (ARMED === a) ARMED = null;
  VICTORY_RUN = { docId: a.doc?.id ?? null, tokenId: a.tokenId, at, anchor, transition: a.cfg.transition };
  return a.run(a, at, anchor);
}
async function runVictory(a, at, anchor) {
  let res;
  try { res = await setSection(a.cfg.section ?? "ending", { sound: a.doc, at, transition: a.cfg.transition, force: true }); }
  catch (e) { console.warn(TAG, "victory setSection failed", e); res = { ok: false, reason: String(e) }; }
  if (!res?.ok) console.warn(TAG, `victory ${a.cfg.transition} refused: ${res?.reason}`);
  return remember({ at: serverNow(), event: "victory", startedAt: at, anchor, blowAt: a.blowAt, section: a.cfg.section ?? "ending", transition: a.cfg.transition, ok: !!res?.ok, how: res?.local?.how ?? null, reason: res?.reason ?? null });
}
/** The death show's hook (every client; only an armed GM acts on it). Returns true for a death show event. */
export function noteDeathShow(ev, nowMs = serverNow()) {
  if (!ev || ev.show !== DEATH_SHOW) return false;
  const startedAt = Number(ev.startedAt) > 0 ? Number(ev.startedAt) : nowMs;
  LAST_DEATH = { tokenId: ev.tokenId ?? null, startedAt, seenAt: nowMs };
  const a = ARMED;
  if (a && !a.done && (!a.tokenId || !LAST_DEATH.tokenId || a.tokenId === LAST_DEATH.tokenId)) fireVictory(a, startedAt, "death show");
  return true;
}
/**
 * GM, on the killing blow of a stopsBgm defeat. Synchronous answer: { armed: true } = the playing adaptive track plays
 * its victory (do NOT cut it); { armed: false, reason } = no adaptive track / no victory in its score / the music is not in a
 * Crystal Round (loop A / intro: the crystal can only die in a Crystal Round, so there is no designed victory from there; one
 * console warning): cut as before.
 * env (tests / rigs): { isGM, now, doc, score, run(a, at, anchor), waitMs }.
 */
export function armVictory({ tokenUuid = null } = {}, env = {}) {
  const isGM = env.isGM ?? !!game.user?.isGM;
  if (!isGM) return { armed: false, reason: "not GM" };
  const now = env.now ?? serverNow();
  const doc = env.doc !== undefined ? env.doc : playingAdaptiveDoc();
  if (!doc) return { armed: false, reason: "no adaptive track playing" };
  const score = env.score ?? getAdaptiveScore(adaptiveSpecOf(doc)?.score);
  const cfg = score?.director?.victory;
  if (!cfg?.transition || !score.transitions?.[cfg.transition]) return { armed: false, reason: "score has no victory" };
  if (musicSectionOf(score, { doc }).family === "A") {   // loop A / intro: not a Crystal Round (the crystal only dies in one)
    console.warn(TAG, "a defeat that stops the music was reported while the music is in loop A (not a Crystal Round): plain hard stop, no victory");
    return { armed: false, reason: "music not in a Crystal Round" };
  }
  const tokenId = tokenIdOf(tokenUuid);
  if (VICTORY_RUN && VICTORY_RUN.docId === (doc.id ?? null) && VICTORY_RUN.tokenId === tokenId) return { armed: true, already: true, transition: cfg.transition };
  if (ARMED && !ARMED.done && ARMED.tokenId === tokenId) return { armed: true, already: true, transition: cfg.transition };
  if (ARMED) { clearTimeout(ARMED.timer); ARMED.done = true; }
  const a = ARMED = { tokenId, blowAt: now, doc, score, cfg, done: false, timer: null, run: env.run ?? runVictory };
  const d = LAST_DEATH;
  if (d && now - d.seenAt <= VICTORY_RECENT_MS && (!tokenId || !d.tokenId || d.tokenId === tokenId)) fireVictory(a, d.startedAt, "death show (seen before the arm)");
  else a.timer = setTimeout(() => fireVictory(a, a.blowAt, "the blow (no death show on this GM)"), env.waitMs ?? VICTORY_ANCHOR_WAIT_MS);
  return { armed: true, transition: cfg.transition };
}
/** The defeat was undone (defeat-reactor resumeBgmAfterUndoneDefeat): forget the victory so a later blow arms again. */
export function cancelVictory() {
  if (ARMED) { clearTimeout(ARMED.timer); ARMED.done = true; ARMED = null; }
  VICTORY_RUN = null; LAST_DEATH = null;
}
export const _victoryTest = { state: () => ({ armed: ARMED ? { tokenId: ARMED.tokenId, blowAt: ARMED.blowAt, done: ARMED.done } : null, run: VICTORY_RUN, lastDeath: LAST_DEATH }) };

// ---------------------------------------------------------------------------------------------------------------
// Step 3c: the battle start (score.director.opening = { show, kind, section, transition }).
// The opening show fires "fu.bossShowStart" { show: "nidhogg-opening", kind: "start", startedAt (= the crack-out's start, server
// ms), speed, beats: { roar } } on every client that plays its crack-out; only the GM acts. The track is already playing (or
// about to: the playlist start and the crack-out race), from its first note. The director runs the start show (BATTLE_START, a
// fromSilence show: a fresh session whose landing hits the roar) with t=0 = startedAt, so the swell hit lands on the roar.
// The ready gate is not touched: playBattleBgm still waits for it, the curtain still waits up to 20 s for it, and the
// opening only starts after both, so this never starts a track that is not loaded.
//   - track playing when the hook comes: the show runs now (allowPast: when the track's own start put it ahead of the show's
//     t=0 the voice joins at the position it would have had, so the swell still lands on the roar);
//   - track not playing yet: wait for it (it is the playlist round trip) for at most OPENING_WAIT_MS and never past the roar,
//     then the same;
//   - the roar already passed, or no adaptive track by then, or the roar beat / speed differs from the score's: nothing, the
//     track plays from its top into loop A exactly as before.
/** The opening's track may start this long (ms) after the hook; later = it plays from its top as before. */
export const OPENING_WAIT_MS = 4000;
export const OPENING_POLL_MS = 100;
/** The show's reported roar beat may differ from the transition's landing time by this much (s). */
export const OPENING_BEAT_TOL_S = 0.05;
let OPENING_RUN = null;   // { docId, startedAt }: one start per track and show clock
/** Pure: what the start would do for this doc at `now`. { skip } or { cfg, t0, roarAt, startS, lateS, landS }. */
export function planOpening(ev, doc, score, now = serverNow()) {
  const cfg = score?.director?.opening;
  if (!cfg) return { skip: { at: now, event: "opening", skipped: score?.director ? "no opening rule" : "score has no director rules" } };
  const tr = score.transitions?.[cfg.transition], land = tr?.steps?.find((x) => x.op === "land");
  if (!tr || tr.kind !== "show" || !land) return { skip: { at: now, event: "opening", skipped: "opening transition is not a show with a land step" } };
  if (ev?.speed != null && Number(ev.speed) !== 1) return { skip: { at: now, event: "opening", skipped: "opening plays at a changed speed", speed: ev.speed } };
  const beat = Number(ev?.beats?.roar);
  if (Number.isFinite(beat) && Math.abs(beat - land.at) > OPENING_BEAT_TOL_S) return { skip: { at: now, event: "opening", skipped: "roar beat differs from the transition", beat, landAt: land.at } };
  const t0 = Number(ev?.startedAt) > 0 ? Number(ev.startedAt) : now, roarAt = t0 + land.at * 1000;
  const startS = land.at - (land.land - land.from), lateS = (now - (t0 + startS * 1000)) / 1000;   // lateS > 0: the voice would have started already
  if (now >= roarAt) return { skip: { at: now, event: "opening", skipped: "the roar already passed", late: (now - roarAt) / 1000 } };
  return { cfg, t0, roarAt, startS, lateS, landS: land.land };
}
/** The opening show's hook. env (tests / rigs): { isGM, getDoc(), now(), sleep(ms), run(doc, cfg, t0) }. */
export async function openingStart(ev, env = {}) {
  const isGM = env.isGM ?? !!game.user?.isGM;
  const nowF = env.now ?? serverNow, getDoc = env.getDoc ?? playingAdaptiveDoc, sleep = env.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!isGM) return null;
  const t00 = nowF(), hookRoar = (Number(ev?.startedAt) > 0 ? Number(ev.startedAt) : t00) + (Number(ev?.beats?.roar) || 0) * 1000;
  const deadline = Math.min(t00 + OPENING_WAIT_MS, hookRoar > t00 ? hookRoar : t00 + OPENING_WAIT_MS);
  let doc = getDoc();
  while (!doc && nowF() < deadline) { await sleep(OPENING_POLL_MS); doc = getDoc(); }
  if (!doc) return remember({ at: nowF(), event: "opening", skipped: "no adaptive track playing" });
  const score = env.score ?? getAdaptiveScore(adaptiveSpecOf(doc)?.score);
  const now = nowF(), p = planOpening(ev, doc ? doc : null, score, now);
  if (p.skip) return remember(p.skip);
  if (OPENING_RUN && OPENING_RUN.docId === (doc.id ?? null) && (OPENING_RUN.startedAt === p.t0 || OPENING_RUN.firstAt === p.t0)) return remember({ at: now, event: "opening", skipped: "already started for this show" });
  OPENING_RUN = { docId: doc.id ?? null, startedAt: p.t0, firstAt: p.t0, section: p.cfg.section, transition: p.cfg.transition };
  let res;
  try { res = await (env.run ?? ((d, c, t0) => setSection(c.section, { sound: d, at: t0, transition: c.transition, force: true })))(doc, p.cfg, p.t0); }
  catch (e) { console.warn(TAG, "opening setSection failed", e); res = { ok: false, reason: String(e) }; }
  if (!res?.ok) { OPENING_RUN = null; console.warn(TAG, `opening ${p.cfg.transition} refused: ${res?.reason}`); }
  return remember({ at: nowF(), event: "opening", startedAt: p.t0, roarAt: p.roarAt, joinedLateS: Math.max(0, p.lateS), section: p.cfg.section, transition: p.cfg.transition, ok: !!res?.ok, how: res?.local?.how ?? null, reason: res?.reason ?? null, landT: res?.local?.result?.landT ?? null });
}
/**
 * Step 4b: the opening's second hook { show: "nidhogg-opening", kind: "reanchor", startedAt = the awakening show's real start -
 * crackOutMs (the crack-out start it SHOULD have had), beats: { roar } }, fired when the awakening show really starts (GM acts).
 * The first hook timed the start on the crack-out's start + its nominal length; the crack-out ends late by a varying amount (its
 * painter warm-up, ~0.17 s measured), and the track's lead before the swell hit (17.4 s) is longer than show start -> roar (13.4 s),
 * so the first hook cannot simply move. Here the running start is moved onto the true clock (music-state.js retimeShow) when it
 * is off by >= opening.reanchor.tolMs. Nothing without a start run for this track; nothing once the roar has passed.
 * env (tests / rigs): { isGM, getDoc(), now(), score, retime(doc, cfg, at, fromAt, opts) }.
 */
export async function openingReanchor(ev, env = {}) {
  const isGM = env.isGM ?? !!game.user?.isGM;
  if (!isGM) return null;
  const nowF = env.now ?? serverNow, getDoc = env.getDoc ?? playingAdaptiveDoc, now = nowF();
  const run = OPENING_RUN, doc = getDoc();
  if (!run) return remember({ at: now, event: "opening:reanchor", skipped: "no opening start to re-anchor" });
  if (!doc || (doc.id ?? null) !== run.docId) return remember({ at: now, event: "opening:reanchor", skipped: "the started track is not playing" });
  const score = env.score ?? getAdaptiveScore(adaptiveSpecOf(doc)?.score);
  const p = planOpening(ev, doc, score, now);
  if (p.skip) return remember({ ...p.skip, event: "opening:reanchor" });
  const cfg = p.cfg, R = cfg.reanchor ?? {}, tolMs = Number(R.tolMs ?? 30), errMs = p.t0 - run.startedAt;
  if (Math.abs(errMs) < tolMs) return remember({ at: now, event: "opening:reanchor", startedAt: run.startedAt, trueAt: p.t0, errMs, how: "within tolerance", ok: true });
  let res;
  try { res = await (env.retime ?? ((d, c, at, fromAt, o) => retimeShow(c.section, { sound: d, transition: c.transition, at, fromAt, ...o })))(doc, cfg, p.t0, run.startedAt, { tolMs: 0, xfadeS: R.xfadeS }); }
  catch (e) { console.warn(TAG, "opening re-anchor failed", e); res = { ok: false, reason: String(e) }; }
  if (res?.ok) OPENING_RUN = { ...run, startedAt: p.t0 };
  else console.warn(TAG, `opening re-anchor refused: ${res?.reason}`);
  return remember({ at: nowF(), event: "opening:reanchor", startedAt: run.startedAt, trueAt: p.t0, roarAt: p.roarAt, errMs, ok: !!res?.ok, how: res?.how ?? null, reason: res?.reason ?? null });
}
export function _resetOpening() { OPENING_RUN = null; }
export const _openingTest = { run: () => (OPENING_RUN ? { ...OPENING_RUN } : null) };

/**
 * Step 4e: the show code stamps `startedAt` with Foundry's estimate (game.time.serverTime); the music runs on its own server-clock
 * estimate (music-state.js serverNow / shared-clock.js). Converted once, in place, on arrival (the hook is synchronous, so the
 * two clocks' difference read now is the one the stamp was taken under). `plannedAt` (a t0Report) is a value this director handed
 * out (ev.startedAt after planBossShow), already on the music clock. Returns ev.
 */
export function toMusicClock(ev, conv = musicMsFromFoundry) {
  if (!ev || typeof ev !== "object" || ev.musicClock) return ev;
  const s = Number(ev.startedAt);
  if (Number.isFinite(s) && s > 0) { const m = conv(s); if (Number.isFinite(m)) ev.startedAt = m; }
  try { ev.musicClock = true; } catch { /* frozen object */ }
  return ev;
}

let _hooked = false;
export function initNidhoggMusicDirector() {
  if (_hooked || typeof Hooks === "undefined") return;
  _hooked = true;
  // planBossShow runs synchronously inside Hooks.callAll (a pre-rolled show reads ev.holdS right after the call returns)
  Hooks.on(SHOW_START_HOOK, (ev) => {
    toMusicClock(ev);
    try { if (noteDeathShow(ev)) return; } catch (e) { console.warn(TAG, "death show hook failed", e); return; }   // step 3b: the victory's anchor
    if (ev?.t0Report) { try { noteShowT0(ev); } catch (e) { console.warn(TAG, "show t0 report failed", e); } return; }   // step 4b: a held show's real start
    if (ev?.show === OPENING_SHOW) {   // step 3c: the battle start; step 4b: its re-anchor on the awakening show's real start
      (ev.kind === "reanchor" ? openingReanchor(ev) : openingStart(ev)).catch((e) => console.warn(TAG, "opening start failed", e));
      return;
    }
    let plan = null;
    try { plan = planBossShow(ev); } catch (e) { console.warn(TAG, "show start plan failed", e); return; }
    const go = () => runPlan(plan).catch(e => console.warn(TAG, "show start handler failed", e));
    const ms = deferMsOf(plan);   // oath-v7: a rule's deferS keeps the music work off the show's first frames
    if (ms > 0) setTimeout(go, ms); else go();
  });
  Hooks.once("ready", () => {
    globalThis.FUCompanion = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    const api = globalThis.FUCompanion.api.adaptiveBgm = globalThis.FUCompanion.api.adaptiveBgm || {};
    api.director = { onBossShowStart, planBossShow, resolveRule, deferSOf, firstStepS, holdMixSOf, musicSectionOf, armVictory, cancelVictory, noteDeathShow, noteShowT0, openingStart, openingReanchor, planOpening, log: () => LOG.slice(), hook: SHOW_START_HOOK };
    try { const mod = game.modules?.get?.(MODULE_ID); if (mod?.api?.adaptiveBgm) mod.api.adaptiveBgm.director = api.director; } catch { /* ignore */ }
  });
}

initNidhoggMusicDirector();
