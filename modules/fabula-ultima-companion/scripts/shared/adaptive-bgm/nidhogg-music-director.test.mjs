// Adaptive BGM step 3a: the director's show rules (score-nidhogg.js director.shows) and the Army pre-roll. Step 3b: the victory + the battle end.
//   node scripts/shared/adaptive-bgm/nidhogg-music-director.test.mjs      (from modules/fabula-ultima-companion)
// Pure: planBossShow / resolveRule with stand-in docs (no Foundry, no audio). setSection itself is not run here.
const listeners = new Map();
globalThis.Hooks = {
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
  once() {}, off(name, fn) { const l = listeners.get(name); const i = l ? l.indexOf(fn) : -1; if (i >= 0) l.splice(i, 1); },
  callAll(name, ...args) { for (const fn of listeners.get(name) ?? []) fn(...args); return true; },
};
globalThis.game = { user: { isGM: true }, playlists: [], scenes: { get: () => null }, modules: { get: () => null }, paused: false, time: { serverTime: 1000000 } };
globalThis.canvas = { scene: null };

const D = await import("./nidhogg-music-director.js");
const SC = await import("./score-nidhogg.js");
const { showEndT } = await import("./music-state.js");
const { NIDHOGG_SCORE: score, ARMY, ARMY_TO_LOOP_B, RETURN_TO_LOOP_A, FIRST_FALL_SHOWS } = SC;

let pass = 0, fail = 0;
const MS_END = (tr) => showEndT(tr, 0);
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.error(`FAIL ${n}${d ? "  " + d : ""}`); } };
const eq = (n, a, b) => ok(`${n} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));
const near = (n, a, b, tol = 1e-6) => ok(`${n} (got ${a}, want ${b})`, Number.isFinite(a) && Math.abs(a - b) <= tol);
const MID = "fabula-ultima-companion";
const NOW = 1000000;
const docIn = (section) => ({ playing: true, update: async () => {}, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" }, adaptiveState: section ? { v: 1, seq: 4, section, anchor: {} } : undefined } } });
const plan = (ev, section, extra = {}) => D.planBossShow(ev, { isGM: true, doc: docIn(section), score, now: NOW, ...extra });
const army = (played = true) => ({ show: "nidhogg-army", kind: "army", preRoll: true, played, holdS: 0, startedAt: NOW });
const LEAD = ARMY.lead[ARMY_TO_LOOP_B];

// -- constants --
eq("ARMY_TO_LOOP_B is the approved row a (equal power)", ARMY_TO_LOOP_B, "army_cover_long");
near("Army lead = build-up 3.023 - roar 1.10 = 1.923 s", LEAD, 1.922875);
eq("the army_cover_long fade is equal power and ends 30 ms before the roar", score.transitions.army_cover_long.steps.find((s) => s.op === "fadeVoices").curve, "power");
near("pre-roll margin = music-state showLeadMs (0.35 s)", D.PREROLL_MARGIN_S, 0.35);

// -- B: the first Army (music in loop A) -> army_cover_long + hold --
{
  const ev = army(), p = plan(ev, "loopA");
  eq("first Army in loop A: section climax via army_cover_long", [p?.r?.section, p?.r?.transition], ["climax", "army_cover_long"]);
  near("first Army: ev.holdS = lead + margin", ev.holdS, LEAD + 0.35);
  near("first Army: the show's t0 (ev.startedAt) = hook + hold", ev.startedAt, NOW + (LEAD + 0.35) * 1000, 1e-6);
  near("first Army: plan.at = ev.startedAt", p.at, ev.startedAt);
  near("first Army: the music turn (t0 - lead) falls the margin after the hook", (p.at - LEAD * 1000) - NOW, 350, 1e-6);
  const fv = score.transitions.army_cover_long.steps.find((s) => s.op === "fadeVoices"), ld = score.transitions.army_cover_long.steps.find((s) => s.op === "land");
  near("army_cover_long: loop A fade starts at the turn (t0 - lead)", fv.at, -LEAD);
  near("army_cover_long: loop A silent at the roar - 0.03", fv.at + fv.durS, ARMY.roar - 0.03);
  near("army_cover_long: climax downbeat on the roar (t0 + 1.10)", ld.at, 1.10);
  eq("army_cover_long: the land goes on into loop B (region B)", ld.region, "B");
  const ev2 = army(), p2 = plan(ev2, "intro");
  eq("first Army while still in the intro (family A): same transition", p2?.r?.transition, "army_cover_long");
}
// -- C: once in loop B: repeat Army keeps, no hold --
for (const sec of ["climax", "loopB"]) {
  const ev = army(), p = plan(ev, sec);
  ok(`repeat Army (music in ${sec}): keep, no transition`, p?.skip?.skipped?.startsWith("keep"), JSON.stringify(p?.skip));
  eq(`repeat Army (music in ${sec}): holdS 0, startedAt untouched`, [ev.holdS, ev.startedAt], [0, NOW]);
}
{ // Army while the music is in a Crystal Round section (should not happen: the return lands loop A first) -> keep, no hold
  const ev = army(), p = plan(ev, "crystalLoop");
  ok("Army with the music in the Crystal family: keep (not decided by the user; no new mix)", p?.skip?.skipped?.startsWith("keep") && ev.holdS === 0);
}
// -- no adaptive track / not GM / no record -> no hold --
{
  const ev = army(), p = D.planBossShow(ev, { isGM: true, doc: null, score, now: NOW });
  eq("no adaptive track: skipped, holdS 0", [p?.skip?.skipped, ev.holdS, ev.startedAt], ["no adaptive track playing", 0, NOW]);
  const ev2 = army(), p2 = D.planBossShow(ev2, { isGM: false, doc: docIn("loopA"), score, now: NOW });
  eq("not the GM: nothing, holdS 0", [p2, ev2.holdS], [null, 0]);
  const ev3 = army(), p3 = plan(ev3, null);
  ok("no section record and no live engine: unknown family -> keep, no hold", p3?.skip?.skipped?.startsWith("keep") && ev3.holdS === 0);
  const ev4 = { show: "nidhogg-army", kind: "army", startedAt: NOW }, p4 = plan(ev4, "loopA");
  ok("a hook WITHOUT preRoll runs the transition at its startedAt and never sets a hold", p4?.r?.transition === "army_cover_long" && p4.at === NOW && ev4.holdS === undefined);
  const ev5 = army(); D.planBossShow(ev5, { isGM: true, doc: docIn("loopA"), score: { ...score, director: { shows: { "nidhogg-army:army": { section: "climax", transition: "army_cover_long", leadS: 60 } } } }, now: NOW });
  near("a score lead over MAX_HOLD_S is clamped", ev5.holdS, D.MAX_HOLD_S);
}
// -- D: Army due but not played -> the same transition, no show --
{
  const ev = army(false), p = plan(ev, "loopA");
  eq("skipped Army (played false) in loop A: same transition", [p?.r?.transition, p?.played], ["army_cover_long", false]);
  near("skipped Army: the turn is the margin after the hook, the climax lead + 1.10 = 3.023 s after the turn", (p.at + ARMY.roar * 1000) - (p.at - LEAD * 1000), 3022.875, 1e-6);
  const ev2 = army(false), p2 = plan(ev2, "loopB");
  ok("skipped Army once in loop B: keep", p2?.skip?.skipped?.startsWith("keep"));
}
// -- A: every return before loop B lands loop A with return_build (round 1, 2, 3, unknown) --
for (const cycle of [0, 1, 2, null]) {
  const ev = { show: "nidhogg-return", kind: "return", startedAt: NOW, cycle };
  for (const sec of ["crystal", "crystalLoop"]) {
    const p = plan(ev, sec);
    eq(`return after Crystal Round ${cycle == null ? "?" : cycle + 1} (music ${sec}, not yet loop B): loop A via ${RETURN_TO_LOOP_A}`, [p?.r?.section, p?.r?.transition, p?.holdS], ["loopA", "return_build", 0]);
  }
}
eq("RETURN_TO_LOOP_A is return_build (approved)", RETURN_TO_LOOP_A, "return_build");
{
  const p = plan({ show: "nidhogg-return", kind: "return", startedAt: NOW, cycle: 2 }, "climax");
  ok("return once loop B is playing: keep", p?.skip?.skipped?.startsWith("keep"));
  ok("no rule anywhere selects return_climax any more", !JSON.stringify(score.director.shows).includes("return_climax"));
  ok("return_climax transition kept (pages / engine check T2)", !!score.transitions.return_climax);
}
// -- C: later falls --
{
  const p1 = plan({ show: "nidhogg-fall", kind: "repeat", startedAt: NOW, cycle: 1 }, "loopA");
  eq("repeat fall before loop B (music loop A): crystalLoop via fall_later", [p1?.r?.section, p1?.r?.transition], ["crystalLoop", "fall_later"]);
  const p2 = plan({ show: "nidhogg-fall", kind: "repeat", startedAt: NOW, cycle: 1 }, "loopB");
  ok("repeat fall in loop B: the track is not changed (no section, no transition); the mix goes to the choir alone (step 3d)", !p2?.skip && p2?.r?.mix === "choir_alone_in" && p2.r.section == null && p2.r.transition == null && p2.holdS === 0, JSON.stringify(p2?.r));
  const p3 = plan({ show: "nidhogg-fall", kind: "repeat", startedAt: NOW, cycle: 5 }, "loopA");
  eq("repeat fall at round 6 with the music still in loop A (Army never played): fall_later (by section, not by round)", p3?.r?.transition, "fall_later");
}
// -- F: the first fall follows the variant the show reports --
{
  const word = (tr) => score.transitions[tr].steps.find((s) => s.op === "land").at;
  const pl = plan({ show: "nidhogg-fall", kind: "first", startedAt: NOW, beats: { engulf: 0.2, black: 7.4, crystal: 18.419, soul: 29.15, end: 30.488 } }, "loopA");
  eq("first fall, long show (end 30.488): fall_first_long", pl?.r?.transition, "fall_first_long");
  near("fall_first_long: first word on +17.891", word("fall_first_long"), 17.891);
  near("fall_first_long: breath one-shot on the word (alignS 0.5: file starts 17.391)", score.transitions.fall_first_long.steps.find((s) => s.op === "oneShot").at, 17.891);
  near("fall_first_long: mode + bus at (7.0 + 17.891) / 2", score.transitions.fall_first_long.steps.find((s) => s.op === "mode").at, 12.4455);
  const ld = score.transitions.fall_first_long.steps.find((s) => s.op === "land");
  near("fall_first_long: the choir leaves (handover) on the Crystal Round 30.488", ld.at + (ld.handover.atMusic - ld.land), 30.488, 0.002);
  const po = plan({ show: "nidhogg-fall", kind: "first", startedAt: NOW, beats: { engulf: 0.2, black: 7.4, crystal: 13.2, soul: 17.65, end: 20.6 } }, "loopA");
  eq("first fall, old show (end 20.6, { style: 'off' }): fall_first", po?.r?.transition, "fall_first");
  near("fall_first: first word on +13.2 (unchanged)", word("fall_first"), 13.2);
  const pn = plan({ show: "nidhogg-fall", kind: "first", startedAt: NOW }, "loopA");
  eq("first fall with no beats: the default (long) show's transition", pn?.r?.transition, "fall_first_long");
}
// -- the score's first-fall numbers = the sealing-crystal tables (the show's own source) --
{
  const F = await import("../../sealing-crystal/nidhogg-fall.js");
  const V = await import("../../sealing-crystal/void-birth.js");
  near("FIRST_FALL_SHOWS.long.end = fallBeats('first').end", FIRST_FALL_SHOWS.long.end, F.fallBeats("first").end);
  near("FIRST_FALL_SHOWS.off.end = fallBeats('first', null).end", FIRST_FALL_SHOWS.off.end, F.fallBeats("first", null).end);
  near("FIRST_FALL_SHOWS.long.word = COMBO.firstLong.steps[0] - 0.528 (void-birth.js)", FIRST_FALL_SHOWS.long.word, V.COMBO.firstLong.steps[0] - 0.528, 1e-9);
  near("FIRST_FALL_SHOWS.off.word = the old show's crystal beat", FIRST_FALL_SHOWS.off.word, F.fallBeats("first", null).crystal);
  const pr = plan({ show: "nidhogg-fall", kind: "first", startedAt: NOW, beats: F.fallBeats("first") }, "loopA");
  const po = plan({ show: "nidhogg-fall", kind: "first", startedAt: NOW, beats: F.fallBeats("first", null) }, "loopA");
  eq("the real payload beats pick fall_first_long / fall_first", [pr?.r?.transition, po?.r?.transition], ["fall_first_long", "fall_first"]);
}
// -- E: showEndT counts fadeVoices --
{
  near("showEndT: a 3 s fadeVoices from t=0 is counted", showEndT({ steps: [{ op: "fadeVoices", at: 0, durS: 3 }] }, 100), 103.05);
  const tr = score.transitions.army_cover_long, fv = tr.steps.find((s) => s.op === "fadeVoices");
  ok("showEndT(army_cover_long) >= the end of loop A's fade", showEndT(tr, 0) >= fv.at + fv.durS + 0.05 - 1e-9, String(showEndT(tr, 0)));
  near("showEndT: busFade unchanged", showEndT({ steps: [{ op: "busFade", at: 1, durS: 2 }] }, 0), 3.05);
}
// -- the hook path itself (the listener registered at import, synchronous hold) --
{
  const doc = docIn("loopA");
  globalThis.game.playlists = [{ sounds: [doc] }];
  globalThis.game.time.serverTime = NOW;
  const ev = army();
  Hooks.callAll(D.SHOW_START_HOOK, ev);
  ok("through Hooks.callAll: ev.holdS is set before callAll returns", Math.abs(ev.holdS - (LEAD + 0.35)) < 0.01, String(ev.holdS));
  doc.flags[MID].adaptiveState.section = "climax";
  const ev2 = army();
  Hooks.callAll(D.SHOW_START_HOOK, ev2);
  eq("through Hooks.callAll in loop B: holdS 0", ev2.holdS, 0);
  globalThis.game.playlists = [];
  const ev3 = army();
  Hooks.callAll(D.SHOW_START_HOOK, ev3);
  eq("through Hooks.callAll with no adaptive track: holdS 0", ev3.holdS, 0);
}

// ======================= step 3b: the victory and the battle end =======================
const MS = await import("./music-state.js");
const { VICTORY, BATTLE_END_FADE_S, victoryTimeline, NIDHOGG_PICTURE } = SC;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// -- the victory is the approved one, timed to the crystal death show --
{
  eq("VICTORY = victory_fade_syllable (approved)", VICTORY, "victory_fade_syllable");
  eq("score.director.victory = crystal-death show -> section ending via VICTORY", score.director.victory, { show: "crystal-death", section: "ending", transition: "victory_fade_syllable" });
  const tl = victoryTimeline(VICTORY), tr = score.transitions[VICTORY], ld = tr.steps.find((s) => s.op === "land");
  eq("victory: soft stop on the blow (victory-knock at 0)", [tr.steps[0].op, tr.steps[0].name, tr.steps[0].at], ["mode", "victory-knock", 0]);
  near("victory: silent from 1.5 s (before the first flash at 2.0)", tl.silentAt, 1.5);
  near("victory: the music fades in 0.3 s after the crack (10.3 s)", tl.voiceIn, 10.3, 1e-3);
  near("victory: full level at 10.9 s", tl.entry, 10.9, 1e-3);
  near("victory: the shatter sits on track 249.096 s (after the choir's last syllable)", ld.land, 249.096, 1e-3);
  near("victory: land at the shatter (17.0 s)", ld.at, 17.0);
  near("victory: final hit 18.42 s after the blow", tl.finalHit, 18.42, 0.005);
  ok("victory: the session ends by itself (end step) before the black (26.3 s)", tl.end < NIDHOGG_PICTURE.death.black && tr.steps.some((s) => s.op === "end"), String(tl.end));
  const DD = await import("../../sealing-crystal/crystal-death.js");
  eq("the score's death beats = crystal-death.js DEATH (flashes, crack, shatter)", [NIDHOGG_PICTURE.death.flash1, NIDHOGG_PICTURE.death.flash2, NIDHOGG_PICTURE.death.flash3, NIDHOGG_PICTURE.death.flash4, NIDHOGG_PICTURE.death.crack, NIDHOGG_PICTURE.death.shatter], [...DD.DEATH.flashes, DD.DEATH.crack, DD.DEATH.shatter]);
  const f = MS.showRecordFields(ld, NOW);
  near("victory record (GM not playing): the voice enters at t0 + 10.3 s", f.enteredAt, NOW + tl.voiceIn * 1000, 1);
  eq("victory record: anchor = the land's from, no loop region", [f.anchor.offset, f.anchor.region, f.showAt], [ld.from, null, NOW]);
}
// -- armVictory: from loop B (choir-alone round) / the Crystal Round sections, anchored on the death show --
const vDoc = (section) => ({ ...docIn(section), id: "snd1" });
const arm = (section, extra = {}) => { const runs = []; const r = D.armVictory({ tokenUuid: "Scene.s1.Token.core1" }, { isGM: true, now: NOW, doc: vDoc(section), score, waitMs: 40, run: (a, at, anchor) => runs.push({ at, anchor, section: a.cfg.section, transition: a.cfg.transition }), ...extra }); return { r, runs }; };
for (const sec of ["loopB", "climax", "crystalLoop", "crystal"]) {
  D.cancelVictory();
  const { r, runs } = arm(sec);
  ok(`victory from ${sec}: armed (the defeat reactor does NOT cut the track)`, r.armed === true && runs.length === 0, JSON.stringify(r));
  D.noteDeathShow({ show: "crystal-death", startedAt: NOW + 30, tokenId: "core1" }, NOW + 35);
  eq(`victory from ${sec}: runs on the death show's start, into 'ending' via VICTORY (same sequence from any section)`, runs, [{ at: NOW + 30, anchor: "death show", section: "ending", transition: VICTORY }]);
}
{
  // loop A / intro = not a Crystal Round: no victory (the crystal can only die in a Crystal Round); the reactor cuts as before, one warning
  const warns = [], w0 = console.warn; console.warn = (...a) => warns.push(a.join(" "));
  for (const sec of ["loopA", "intro"]) {
    D.cancelVictory();
    const { r, runs } = arm(sec);
    D.noteDeathShow({ show: "crystal-death", startedAt: NOW + 30, tokenId: "core1" }, NOW + 35);
    await sleepMs(60);
    eq(`a kill reported while the music is in ${sec} (not a Crystal Round): not armed (plain hard stop), no victory runs`, [r.armed, runs.length, D._victoryTest.state().run], [false, 0, null]);
  }
  console.warn = w0;
  eq("... with exactly one console warning each", warns.length, 2);
}
{
  D.cancelVictory();
  D.noteDeathShow({ show: "crystal-death", startedAt: NOW - 5, tokenId: "core1" }, NOW - 3);
  const { r, runs } = arm("loopB");
  eq("death show hook BEFORE the arm (same blow): runs at once on the show's start", [r.armed, runs.length, runs[0]?.at], [true, 1, NOW - 5]);
  const again = arm("loopB");
  eq("a second arm for the same token (playDefeatFor after startDefeatOnHit): no second victory", [again.r.armed, again.r.already, again.runs.length], [true, true, 0]);
}
{
  D.cancelVictory();
  const { r, runs } = arm("loopB");
  await sleepMs(80);
  eq("no death show on this GM: anchored on the blow after the wait", [r.armed, runs.length, runs[0]?.at, runs[0]?.anchor?.startsWith("the blow")], [true, 1, NOW, true]);
}
{
  D.cancelVictory();
  D.noteDeathShow({ show: "crystal-death", startedAt: NOW, tokenId: "core1" }, NOW);
  ok("a death show hook alone (no arm, e.g. a rig) never starts a victory", D._victoryTest.state().run === null);
  D.cancelVictory();
  eq("no adaptive track: not armed -> the defeat reactor cuts as before", D.armVictory({ tokenUuid: "x" }, { isGM: true, now: NOW, doc: null, score }).armed, false);
  eq("score without a victory: not armed -> cut as before", D.armVictory({ tokenUuid: "x" }, { isGM: true, now: NOW, doc: vDoc("loopB"), score: { ...score, director: { shows: {} } } }).armed, false);
  eq("not the GM: not armed", D.armVictory({ tokenUuid: "x" }, { isGM: false, now: NOW, doc: vDoc("loopB"), score }).armed, false);
  D.cancelVictory();
  const doc = vDoc("loopB"); doc.playing = true;
  globalThis.game.playlists = [{ sounds: [doc] }];
  Hooks.callAll(D.SHOW_START_HOOK, { show: "crystal-death", kind: "black", startedAt: NOW + 12, tokenId: "core1" });
  eq("through Hooks.callAll: the death show is noted (and no show rule is looked up)", [D._victoryTest.state().lastDeath?.startedAt, D.directorLog().some((x) => x.event === "crystal-death:black")], [NOW + 12, false]);
  globalThis.game.playlists = [];
  D.cancelVictory();
}
// -- the turn mix stops once the victory (or the battle-end fade) is the record's entry --
{
  const rec = (name, kind = "show") => ({ seq: 9, section: "x", anchor: {}, entry: { kind, name } });
  eq("turn mix frozen: victory record", MS.turnMixFrozen(score, rec(VICTORY)), true);
  eq("turn mix frozen: battle-end fade record", MS.turnMixFrozen(score, rec("battle_end_fade")), true);
  eq("turn mix NOT frozen: fall_later / army / start / bar records", [MS.turnMixFrozen(score, rec("fall_later")), MS.turnMixFrozen(score, rec("army_cover_long")), MS.turnMixFrozen(score, rec("own-start", "start")), MS.turnMixFrozen(score, rec("bar", "bar")), MS.turnMixFrozen(score, null)], [false, false, false, false, false]);
  const tl = victoryTimeline(VICTORY);
  near("showEndT(victory) covers the whole ending (its end step): the turn-mix hold runs to the end", MS.showEndT(score.transitions[VICTORY], 0), tl.end + 0.05, 1e-6);
}
// -- the battle end: after the victory nothing is cut; otherwise a 2.0 s fade --
{
  eq("BATTLE_END_FADE_S = 2.0", BATTLE_END_FADE_S, 2.0);
  const F = score.transitions.battle_end_fade;
  eq("battle_end_fade: busFade 0 -> 2.0 s, then end", [F.steps[0].op, F.steps[0].at, F.steps[0].durS, F.steps[1].op], ["busFade", 0, 2.0, "end"]);
  const tl = victoryTimeline(VICTORY), vrec = (agoS) => ({ seq: 9, section: "ending", anchor: {}, showAt: NOW - agoS * 1000, entry: { kind: "show", name: VICTORY } });
  const p1 = MS.battleEndPlan(score, vrec(10), NOW);
  eq("battle end 10 s after the blow: the victory owns the ending (no fade, no cut)", p1.how, "ending-owns");
  near("... and the stop waits for the victory's own end", p1.waitMs, (tl.end - 10) * 1000, 1);
  eq("battle end after the victory is over (the prompt after the black): nothing to wait", [MS.battleEndPlan(score, vrec(27), NOW).how, MS.battleEndPlan(score, vrec(27), NOW).waitMs], ["ending-owns", 0]);
  const p2 = MS.battleEndPlan(score, { seq: 3, section: "loopB", anchor: {}, entry: { kind: "start", name: "own-start" } }, NOW);
  eq("battle end otherwise (flee / GM end / defeat): fade 2.0 s", [p2.how, p2.transition, p2.fadeS], ["fade", "battle_end_fade", 2.0]);
  near("... the stop follows the fade's end", p2.waitMs, 2000 + 128 / 48000 * 1000, 1e-6);
  eq("battle end with no record: fade", MS.battleEndPlan(score, null, NOW).how, "fade");
  eq("battle end during a running fade: no second fade", MS.battleEndPlan(score, { seq: 3, section: "loopB", anchor: {}, showAt: NOW - 500, entry: { kind: "show", name: "battle_end_fade" } }, NOW).how, "fade-running");
  eq("a score without battle_end_fade: stop as before", MS.battleEndPlan({ transitions: {} }, null, NOW).how, "none");
  // endAdaptiveTrack itself (GM not playing locally: the record only), with a stand-in doc
  const writes = [];
  const d = { ...docIn("loopB"), id: "snd2", update: async (u) => { writes.push(u); } };
  const t0 = Date.now(), [ra, rb] = await Promise.all([MS.endAdaptiveTrack(d), MS.endAdaptiveTrack(d)]);
  const w = writes[0]?.[`flags.${MID}.adaptiveState`];
  eq("endAdaptiveTrack (fade): one record write even with two callers", [writes.length, ra === rb || ra.how === rb.how], [1, true]);
  eq("... the record: entry battle_end_fade at now, seq + 1, the timeline kept", [w?.entry?.kind, w?.entry?.name, w?.showAt, w?.seq, w?.section], ["show", "battle_end_fade", NOW, 5, "loopB"]);
  ok("... it resolves after the 2.0 s fade (then the playlist stops the track)", Date.now() - t0 >= 1990, String(Date.now() - t0));
  const writes2 = [];
  const d2 = { id: "snd3", playing: true, update: async (u) => { writes2.push(u); }, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" }, adaptiveState: { ...vrec(30), v: 1 } } } };
  const r2 = await MS.endAdaptiveTrack(d2);
  eq("endAdaptiveTrack after the victory: no write (nothing cut or faded), no wait", [r2.how, r2.waitMs, writes2.length], ["ending-owns", 0, 0]);
  const plain = { id: "snd4", playing: true, update: async () => { throw new Error("must not write"); }, flags: {} };
  eq("endAdaptiveTrack on a plain (unflagged) track: nothing", (await MS.endAdaptiveTrack(plain)).how, "not playing");
}
// -- the game-side callers (source checks: battle-director cannot be imported under node) --
{
  const fs = await import("node:fs");
  const dr = fs.readFileSync(new URL("../../battle-director/defeat-reactor.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  ok("defeat-reactor: a non-adaptive track still goes straight to stopBattleBgm (the old hard stop)", /if \(adaptiveBgmPlaying\(\)\) \{[\s\S]*?return;\n  \}\n  cutBgmForDefeat\(payload, style\);/.test(dr) && /function cutBgmForDefeat\(payload, style\) \{\n  import\("\.\/director-vfx\.js"\)\n    \.then\(\(m\) => m\.stopBattleBgm\?\.\(payload\?\.battleConfig\?\.bgm\)\)/.test(dr));
  ok("defeat-reactor: an unarmed adaptive track is cut too", /if \(v\?\.armed\) \{[^\n]*\}\n\s*else cutBgmForDefeat\(payload, style\);/.test(dr));
  const vfx = fs.readFileSync(new URL("../../battle-director/director-vfx.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  ok("stopBattleBgm: a plain track skips the adaptive ending (stopped at once as before)", vfx.includes(`if (immediate || !snd?.playing || !snd.flags?.["fabula-ultima-companion"]?.adaptive) return;`));
  const ds = fs.readFileSync(new URL("../../sealing-crystal/crystal-death-show.js", import.meta.url), "utf8");
  ok("crystal-death-show.js fires the death show hook (show crystal-death, startedAt, tokenId)", /Hooks\.callAll\("fu\.bossShowStart", \{ show: "crystal-death", [^\n]*startedAt: game\.time\.serverTime, tokenId: token\.id/.test(ds));
}

// -- Step 3c: the battle start (the opening show's hook -> BATTLE_START, the swell hit on the roar) --
{
  const cfg = score.director.opening, tr = score.transitions[cfg.transition], land = tr.steps.find((x) => x.op === "land");
  eq("opening rule: show nidhogg-opening, section intro, transition BATTLE_START", [cfg.show, cfg.section, cfg.transition, SC.BATTLE_START], ["nidhogg-opening", "intro", "start_top", "start_top"]);
  near("start_top lands the swell hit (17.403 s) on the roar 21.7", land.at, 21.7);
  near("start_top plays the track from its first note, held back 4.297 s", land.at - (land.land - land.from), 4.297, 0.001);
  ok("start_top is a fromSilence show", tr.kind === "show" && tr.fromSilence === true);
  const T0 = 5_000_000, roarMs = T0 + 21700, ev = { show: "nidhogg-opening", kind: "start", startedAt: T0, speed: 1, beats: { roar: 8.3 + 13.4 } };
  const sleepAt = (clk) => async (ms) => { clk.t += ms; if (clk.onSleep) clk.onSleep(clk.t); };
  const mk = (clk, doc, extra = {}) => { const runs = []; return { runs, env: { isGM: true, now: () => clk.t, sleep: sleepAt(clk), getDoc: () => (clk.doc ?? doc), score, run: async (d, c, t0) => { runs.push({ section: c.section, transition: c.transition, t0, at: clk.t }); return { ok: true, local: { how: "show" } }; }, ...extra } }; };
  const adaptiveDoc = { id: "op1", playing: true, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" } } } };
  D._resetOpening();
  // on time: the track plays when the crack-out starts -> the start show runs on the show's t=0, joined at the start (not late)
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc), r = await D.openingStart(ev, m.env);
    eq("start on time: ONE start show run (intro / start_top) on the opening's t0", m.runs.map((x) => [x.section, x.transition, x.t0]), [["intro", "start_top", T0]]);
    ok("start on time: ok, not joined late (voice start 4.297 s after t0 is still ahead)", r.ok === true && r.joinedLateS === 0 && r.roarAt === roarMs, JSON.stringify(r)); }
  D._resetOpening();
  // the gate / playlist late but before the roar: the track starts 6 s after t0 (voice start was due at 4.297): joins at the position
  { const clk = { t: T0 }, doc = { ...adaptiveDoc, id: "op2", playing: true }, m = mk(clk, null);
    m.env.getDoc = () => (clk.t >= T0 + 2000 ? doc : null);   // plays from 2.0 s after the hook (a slow playlist round trip)
    const r = await D.openingStart(ev, m.env);
    ok("start when the track appears 2.0 s late: waited for it, one run, t0 unchanged", m.runs.length === 1 && m.runs[0].t0 === T0 && m.runs[0].at >= T0 + 2000 && m.runs[0].at < T0 + 2200, JSON.stringify(m.runs));
    near("... and the voice is 2.0 s into its own start (joins at the position it would have had)", r.joinedLateS, (m.runs[0].at - T0) / 1000 - 4.297 < 0 ? 0 : (m.runs[0].at - T0) / 1000 - 4.297, 1e-9);
    const p = D.planOpening(ev, doc, score, T0 + 9000);
    near("plan at +9.0 s (late, roar still ahead): the swell hit is still on the roar; lateS = 9.0 - startS", p.lateS, 9 - (land.at - land.land), 1e-9);
    ok("plan at +9.0 s: roarAt unchanged, track joins the timeline", p.roarAt === roarMs && p.cfg === cfg); }
  D._resetOpening();
  { const clk = { t: T0 + 9000 }, m = mk(clk, adaptiveDoc), r = await D.openingStart(ev, m.env);
    ok("start at +9.0 s (gate/track late, roar 12.7 s ahead): still one run on the original t0; voice 4.703 s late", m.runs.length === 1 && m.runs[0].t0 === T0 && Math.abs(r.joinedLateS - (9 - (land.at - land.land))) < 1e-9, JSON.stringify(r)); }
  D._resetOpening();
  // gate opens after the roar: the track starts after +21.7 s (or never within the wait): nothing, plain loop A as today
  { const clk = { t: T0 + 22000 }, m = mk(clk, adaptiveDoc), r = await D.openingStart(ev, m.env);
    ok("track appears after the roar: no start show (plays from its top into loop A as before)", m.runs.length === 0 && r.skipped === "the roar already passed", JSON.stringify(r)); }
  { const clk = { t: T0 + 10 }, m = mk(clk, null); m.env.getDoc = () => (clk.t >= T0 + 6000 ? adaptiveDoc : null);
    const r = await D.openingStart(ev, m.env);
    ok("track appears 6 s after the hook (past the 4 s wait): gave up, no run", m.runs.length === 0 && r.skipped === "no adaptive track playing" && clk.t < T0 + 4400, JSON.stringify(r) + " t=" + (clk.t - T0)); }
  { const ev2 = { ...ev, beats: { roar: 3 } }, clk = { t: T0 + 10 }, m = mk(clk, null);
    m.env.getDoc = () => null; const r = await D.openingStart(ev2, m.env);
    ok("no track at all: the wait never passes the roar beat (3 s) or the 4 s cap", r.skipped === "no adaptive track playing" && clk.t <= T0 + 3200, "t=" + (clk.t - T0)); }
  // no opening show: no hook = no call at all (the hook listener is the only entry); the director's log has no opening entry
  { const before = D.directorLog().filter((x) => x.event === "opening").length;
    Hooks.callAll("fu.bossShowStart", { show: "nidhogg-army", kind: "army", preRoll: true, played: false, holdS: 0, startedAt: NOW });
    await new Promise((r) => setTimeout(r, 20));
    eq("an Army hook never starts the opening", D.directorLog().filter((x) => x.event === "opening").length, before); }
  // non-adaptive track: no flagged playing doc = nothing; a plain doc is not adaptive
  { const clk = { t: T0 + 40 }, m = mk(clk, null); m.env.getDoc = () => null; clk.onSleep = null;
    const r = await D.openingStart({ ...ev, beats: { roar: 0.2 } }, m.env);
    ok("battle with no adaptive track: no run, no error", m.runs.length === 0 && r.skipped === "no adaptive track playing"); }
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc, { score: { sections: {}, transitions: {}, director: { shows: {} } } }), r = await D.openingStart(ev, m.env);
    ok("an adaptive track whose score has no opening rule: no run", m.runs.length === 0 && r.skipped === "no opening rule", JSON.stringify(r)); }
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc, { isGM: false }), r = await D.openingStart(ev, m.env);
    ok("a player client does nothing", m.runs.length === 0 && r === null); }
  // guards: a rig at another speed, a roar beat that does not match the score, a repeat hook, a refused setSection
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc), r = await D.openingStart({ ...ev, speed: 2 }, m.env);
    ok("a sped-up opening (rig) is left alone", m.runs.length === 0 && /speed/.test(r.skipped)); }
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc), r = await D.openingStart({ ...ev, beats: { roar: 18 } }, m.env);
    ok("a roar beat that differs from the score's 21.7 s: not run", m.runs.length === 0 && /roar beat differs/.test(r.skipped)); }
  D._resetOpening();
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc); await D.openingStart(ev, m.env); const r2 = await D.openingStart(ev, m.env);
    ok("a repeat hook for the same show clock does not restart it", m.runs.length === 1 && /already started/.test(r2.skipped)); }
  D._resetOpening();
  { const clk = { t: T0 + 40 }, m = mk(clk, adaptiveDoc, { run: async () => ({ ok: false, reason: "the adaptive track is not playing" }) }), r = await D.openingStart(ev, m.env);
    ok("a refused setSection is logged, not thrown (and may be retried)", r.ok === false && r.reason === "the adaptive track is not playing"); }
  // the game-side lines (source checks: the show file cannot be imported under node)
  const fs = await import("node:fs");
  const aw = fs.readFileSync(new URL("../../sealing-crystal/nidhogg-awakening-show.js", import.meta.url), "utf8");
  ok("awakening show: the crack-out is wrapped by ONE start hook (nidhogg-opening / start, startedAt server time, roar beat)", /const nidhoggCrackOut = \(ctx\) => \{ try \{ Hooks\.callAll\("fu\.bossShowStart", \{ show: "nidhogg-opening", kind: "start", startedAt: game\.time\.serverTime, speed: [^\n]*beats: \{ roar: CRACK_OUT_MS \/ 1000 \+ awakeningPlan\(\)\.pierce \} \}\); \} catch \{[^\n]*\} return crackOutBare\(ctx\); \};/.test(aw) && /crackOut: nidhoggCrackOut,/.test(aw) && (aw.match(/kind: "start"/g) || []).length === 1);
  // step 4b: the re-anchor hook, fired once when the awakening show really starts (its t0 - crackOutMs, the show's own pierce)
  ok("awakening show: ONE re-anchor hook on the show's real start (kind reanchor, startedAt = its t0 - CRACK_OUT_MS, roar = CRACK_OUT_MS / 1000 + its pierce), wrapped around play",
    /const reanchorMusic = \(r\) => \{ try \{ Hooks\.callAll\("fu\.bossShowStart", \{ show: "nidhogg-opening", kind: "reanchor", startedAt: game\.time\.serverTime \+ \(r\.show\.t0 - performance\.now\(\)\) - CRACK_OUT_MS, beats: \{ roar: CRACK_OUT_MS \/ 1000 \+ r\.show\.P\.pierce \} \}\); \} catch \{[^\n]*\} return r; \};/.test(aw)
    && /play: \(ctx\) => reanchorMusic\(playNidhoggAwakening\(ctx\)\),/.test(aw) && (aw.match(/nidhogg-opening/g) || []).length === 2 && (aw.match(/kind: "reanchor"/g) || []).length === 1);
  const AW = await import("../../sealing-crystal/nidhogg-awakening.js"), CO = 8300;
  near("the hook's roar beat = crackOutMs + awakeningPlan().pierce = the score's roar", CO / 1000 + AW.awakeningPlan().pierce, land.at, 1e-9);
  const ms = fs.readFileSync(new URL("./music-state.js", import.meta.url), "utf8");
  ok("music-state: the own-start stamp yields to a show record", /recordOf\(doc\)\?\.entry\?\.kind === "show"\) return;/.test(ms));
}

// ======================= step 3d: the choir-alone Crystal Round (music in loop B) =======================
{
  const CI = score.transitions.choir_alone_in, CO = score.transitions.choir_alone_out;
  const docMix = (section, mix, at = NOW) => { const d = { ...docIn(section), id: "snd3d" }; if (mix) d.flags[MID].adaptiveState.mix = { name: mix, at, seq: 4 }; return d; };
  const planM = (ev, section, mix) => D.planBossShow(ev, { isGM: true, doc: docMix(section, mix), score, now: NOW });
  const fallEv = { show: "nidhogg-fall", kind: "repeat", startedAt: NOW - 20, cycle: 2 }, retEv = { show: "nidhogg-return", kind: "return", startedAt: NOW - 20, cycle: 2 };
  // fade times = the page's CC (listen/battle-flow.js) and SHOW
  const stepsOf = (tr) => tr.steps.map((s) => [s.op, s.name, s.at, s.rampS]);
  const nearArr = (n, got, want) => ok(`${n} (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`, got.length === want.length && got.every((r, i) => r[0] === want[i][0] && r[1] === want[i][1] && Math.abs(r[2] - want[i][2]) < 1e-9 && Math.abs(r[3] - want[i][3]) < 1e-9));
  nearArr("choir_alone_in = the page's out fade: knee 1.4 s from pop - 1.8 (2.5 s), then the choir alone over 0.4 s ending ON the pop (4.3 s)", stepsOf(CI), [["mode", "crystal-choir-out", 2.5, 1.4], ["mode", "crystal-choir", 3.9, 0.4]]);
  nearArr("choir_alone_out = the page's in fade: knee 0.3 s from roar - 2.0 (9.35 s), then the dragon mix over 1.7 s ending ON the roar (11.35 s)", stepsOf(CO), [["mode", "crystal-choir-in", 9.35, 0.3], ["mode", "dragon", 9.65, 1.7]]);
  near("the fall mix ends on the crystal's pop (LATER.crystal 4.3)", CI.steps[1].at + CI.steps[1].rampS, 4.3, 1e-9);
  near("the return mix ends on the roar (11.35)", CO.steps[1].at + CO.steps[1].rampS, 11.35, 1e-9);
  eq("both are mix-only shows (no landing, no voice step)", [CI, CO].map((t) => t.kind === "show" && t.mixOnly === true && t.steps.every((st) => st.op === "mode")), [true, true]);
  ok("every mode the steps name exists in the score's modes", [...CI.steps, ...CO.steps].every((st) => !!score.modes?.[st.name] || !!SC.NIDHOGG_MODES[st.name]));
  { const M = SC.NIDHOGG_MODES;
    eq("crystal-choir = the 15b mix (drums + bass 0, choir -12, orchestra off, no reverb)", [M["crystal-choir"].stemDb, M["crystal-choir"].reverbWet, M["crystal-choir"].lowpassHz, M["crystal-choir"].busDb], [[0, 0, -12, -80], 0, null, 0]);
    eq("crystal-choir vocals filters: highpass 280 Hz, peak -4 dB", [M["crystal-choir"].vocalsHpHz, M["crystal-choir"].vocalsPeakDb], [280, -4]);
    eq("the knee modes: drums/bass 0, choir -6, orchestra -30 (no dip); wet 0.1 out, 0.06 in", [M["crystal-choir-out"].stemDb, M["crystal-choir-out"].reverbWet, M["crystal-choir-in"].stemDb, M["crystal-choir-in"].reverbWet], [[0, 0, -6, -30], 0.1, [0, 0, -6, -30], 0.06]);
    eq("the knee vocals filters sit between bypass and crystal-choir", [M["crystal-choir-out"].vocalsHpHz, M["crystal-choir-out"].vocalsPeakDb, M["crystal-choir-in"].vocalsHpHz, M["crystal-choir-in"].vocalsPeakDb], [140, -2, 140, -2]);
    eq("no other mode names a vocals filter", Object.entries(M).filter(([k, m]) => !k.startsWith("crystal-choir") && (m.vocalsHpHz != null || m.vocalsPeakDb != null)).map(([k]) => k), []);
    eq("score.vocalsFx = vocals stem, 3500 Hz, Q 1.2", [score.vocalsFx.stem, score.vocalsFx.peakHz, score.vocalsFx.peakQ], [2, 3500, 1.2]); }
  near("the return show's length 15.75 s: the turn mix resumes after it (showEndT)", MS.showEndT(CO, 0), 15.75 + 0.05);
  near("the fall mix's showEndT = its last step (4.3 + 0.05)", MS.showEndT(CI, 0), 4.35, 1e-9);

  // fall in loop B: the track is not changed, the mix goes to the choir alone; fall in loop A: as before
  for (const sec of ["climax", "loopB", "bridge"]) {
    const p = planM(fallEv, sec, null);
    eq(`fall with the music in ${sec}: mix choir_alone_in on the fall's clock, no section change, no hold`, [p?.mix, p?.r?.section, p?.r?.transition, p?.at, p?.holdS], ["choir_alone_in", null, null, NOW - 20, 0]);
  }
  for (const sec of ["loopA", "intro", "crystalLoop"]) {
    const p = planM(fallEv, sec, null);
    eq(`fall with the music in ${sec} (before loop B): the percussion + bass loop as before`, [p?.mix ?? null, p?.r?.section, p?.r?.transition], [null, "crystalLoop", "fall_later"]);
  }
  { const p = planM(fallEv, "loopB", "choir_alone_in"); ok("a second fall hook while the choir alone is on: nothing (keep)", p?.skip?.skipped?.startsWith("keep") && !p.mix); }
  { const p = planM(fallEv, "loopB", "choir_alone_out"); eq("a fall after an earlier return (mix state = out): the choir alone again", p?.mix, "choir_alone_in"); }
  // the director runs setMix (not setSection) for the mix; setSection (not setMix) for loop A
  {
    const calls = [], env = (doc) => ({ isGM: true, doc, score, now: NOW, setMix: async (n, o) => { calls.push(["mix", n, o.at]); return { ok: true, local: { how: "mix" } }; }, setSection: async (n, o) => { calls.push(["section", n, o.transition]); return { ok: true, local: { how: "show" } }; } });
    const r1 = await D.onBossShowStart({ ...fallEv }, env(docMix("loopB")));
    eq("fall in loop B: setMix(choir_alone_in, at = the fall's start), setSection never called", [calls, r1.mix, r1.ok], [[["mix", "choir_alone_in", NOW - 20]], "choir_alone_in", true]);
    calls.length = 0;
    await D.onBossShowStart({ ...fallEv }, env(docMix("loopA")));
    eq("fall in loop A: setSection(crystalLoop, fall_later), setMix never called", calls, [["section", "crystalLoop", "fall_later"]]);
    calls.length = 0;
    const r3 = await D.onBossShowStart({ ...retEv }, env(docMix("loopB", "choir_alone_in")));
    eq("return out of the choir-alone round: setMix(choir_alone_out, at = the return's start)", [calls, r3.mix], [[["mix", "choir_alone_out", NOW - 20]], "choir_alone_out"]);
    calls.length = 0;
    await D.onBossShowStart({ ...retEv }, env(docMix("loopB")));
    eq("return with the music in loop B but no choir-alone round (no mix state): nothing (loop B keeps playing, no dip)", calls, []);
    await D.onBossShowStart({ ...retEv }, env(docMix("loopB", "choir_alone_out")));
    eq("a repeat return hook after the full music is back: nothing", calls, []);
    await D.onBossShowStart({ ...retEv }, env(docMix("loopA")));
    eq("return with the music in loop A: loop A lands via return_build, as before", calls, [["section", "loopA", "return_build"]]);
  }
  eq("a rig's explicit ev.musicMix is read like the record's", planM({ ...retEv, musicMix: "choir_alone_in" }, "loopB", null)?.mix, "choir_alone_out");

  // the players' turns: the turn mix is frozen for the whole choir-alone round (the page runs no turn mix there), and resumes after the return show
  const recIn = { seq: 9, section: "loopB", anchor: {}, entry: { kind: "bar", name: "bar" }, mix: { name: "choir_alone_in", at: NOW, seq: 9 } };
  const recOut = { ...recIn, seq: 10, mix: { name: "choir_alone_out", at: NOW + 60000, seq: 10 } };
  eq("turn mix frozen while the choir-alone round is the record's mix", MS.turnMixFrozen(score, recIn), true);
  eq("turn mix NOT frozen once the return mix is the record's (the hold to the end of the return show applies instead)", MS.turnMixFrozen(score, recOut), false);
  eq("turn mix NOT frozen for a plain loop B record (turns still drive loop B)", MS.turnMixFrozen(score, { ...recIn, mix: undefined }), false);
  const msSrc = (await import("node:fs")).readFileSync(new URL("./music-state.js", import.meta.url), "utf8");
  ok("music-state: applyTurnMix asks turnMixFrozen before every turn mode; a held show (holdUntil) stops it before that", /return \{ held: true, untilT: L\.holdUntil \}; \}\s*\r?\n\s*if \(turnMixFrozen\(E\.score, recordOf\(doc\)\)\) return \{ frozen: true \}/.test(msSrc));
  eq("isMixOnlyRecord: the record whose newest change is the mix (mix.seq = seq)", [MS.isMixOnlyRecord(recIn), MS.isMixOnlyRecord({ ...recIn, seq: 11 }), MS.isMixOnlyRecord({ ...recIn, mix: undefined })], [true, false, false]);
  ok("music-state: a mix-only record runs applyMix, not applyRecord (no bar crossfade / show replay of the old entry)", /isMixOnlyRecord\(rec\) \? applyMix\(S, rec\) : applyRecord\(S, rec\)/.test(msSrc));

  // late join / reload: the mix comes from the replicated record (mixModeAt = what resolveStart hands the engine)
  const atS = (rec, t) => MS.mixModeAt(score, rec, rec.mix.at + t * 1000);
  eq("join 1 s after the fall: still before the knee: turn mix + the show replays (inFlight)", [atS(recIn, 1)?.name, atS(recIn, 1)?.inFlight], [null, true]);
  eq("join in the knee (3.0 s): crystal-choir-out, replaying", [atS(recIn, 3.0)?.name, atS(recIn, 3.0)?.inFlight], ["crystal-choir-out", true]);
  eq("join in the last 0.4 s (4.2 s): crystal-choir, replaying", [atS(recIn, 4.2)?.name, atS(recIn, 4.2)?.inFlight], ["crystal-choir", true]);
  for (const t of [4.5, 20, 90]) eq(`join ${t} s into the Crystal Round: the choir-alone mix, nothing to replay, the turn mix held`, [atS(recIn, t)?.name, atS(recIn, t)?.inFlight, atS(recIn, t)?.holds], ["crystal-choir", false, true]);
  eq("join at the return's start: still the choir alone (replay the coming steps)", [atS(recOut, 0.5)?.name, atS(recOut, 0.5)?.inFlight], ["crystal-choir", true]);
  eq("join in the return's knee (9.5 s): crystal-choir-in", atS(recOut, 9.5)?.name, "crystal-choir-in");
  eq("join in the return's last 1.7 s (10.5 s): dragon, replaying", [atS(recOut, 10.5)?.name, atS(recOut, 10.5)?.inFlight], ["dragon", true]);
  eq("join after the roar, before the return show ends (13 s): the full mix, the turn mix still held", [atS(recOut, 13)?.name, atS(recOut, 13)?.inFlight, atS(recOut, 13)?.holds], ["dragon", false, true]);
  eq("join after the return show (16 s): no mix, the normal turn mix", atS(recOut, 16), null);
  eq("a record with no mix: nothing", MS.mixModeAt(score, { ...recIn, mix: undefined }, NOW), null);
  ok("music-state: resolveStart hands the joiner the mix mode and replays the remaining steps after the start", /const mixNow = mixModeAt\(E\.score, rec, serverNow\(\)\)/.test(msSrc) && /if \(L\.mixReplay\) \{/.test(msSrc));

  // victory from the choir-alone round (the victory itself is unchanged)
  {
    D.cancelVictory();
    const runs = [], r = D.armVictory({ tokenUuid: "Scene.s1.Token.core1" }, { isGM: true, now: NOW, doc: docMix("loopB", "choir_alone_in"), score, waitMs: 40, run: (a, at, anchor) => runs.push({ at, anchor, section: a.cfg.section, transition: a.cfg.transition }) });
    D.noteDeathShow({ show: "crystal-death", startedAt: NOW + 30, tokenId: "core1" }, NOW + 35);
    eq("victory from the choir-alone round: armed, runs on the death show's start into 'ending' via VICTORY (as from any section)", [r.armed, runs], [true, [{ at: NOW + 30, anchor: "death show", section: "ending", transition: VICTORY }]]);
    D.cancelVictory();
    const recV = { ...recIn, seq: 11, section: "ending", entry: { kind: "show", name: VICTORY, from: "loopB" }, showAt: NOW + 30 };   // setSection writes a fresh record; endAdaptiveTrack-style spreads would still carry the mix
    eq("the victory record: turn mix frozen by the ending, and the old mix no longer applies (no mix for a late joiner)", [MS.turnMixFrozen(score, recV), MS.mixModeAt(score, recV, NOW + 40000)], [true, null]);
    eq("the victory transition is untouched (still the soft stop on the blow, the same end)", [score.transitions[VICTORY].steps[0].name, score.transitions[VICTORY].steps.some((st) => st.op === "end")], ["victory-knock", true]);
    const recE = { ...recIn, seq: 12, entry: { kind: "show", name: "battle_end_fade" }, showAt: NOW };
    eq("battle-end fade out of the choir-alone round: frozen, no mix for a joiner", [MS.turnMixFrozen(score, recE), MS.mixModeAt(score, recE, NOW + 1000)], [true, null]);
  }
  ok("setMix refuses a transition that is not a mix-only show", /tr\.mixOnly/.test(msSrc) && !score.transitions.fall_later.mixOnly && !score.transitions[VICTORY].mixOnly);
}

// ======================= step 4b: timing fixes from the first in-game run (tools/handoffs/bgm-step4a-staging-run.md) =======================
const AWK = await import("../../sealing-crystal/nidhogg-awakening.js");
const CRACK_OUT_S = 8.3, PIERCE = AWK.awakeningPlan().pierce;
// -- defect 1: the battle start re-anchors on the awakening show's real start --
{
  const cfg = score.director.opening, tr = score.transitions[cfg.transition], land = tr.steps.find((x) => x.op === "land");
  eq("opening re-anchor config: tolerance 30 ms, crossfade 0.25 s", cfg.reanchor, { tolMs: 30, xfadeS: 0.25 });
  ok("the track's lead before its swell hit (17.403 s) is LONGER than the awakening show's start -> roar (13.4 s): the first hook cannot move, a re-anchor is needed",
    land.land - land.from > PIERCE, `${land.land - land.from} vs ${PIERCE}`);
  const T0 = 7_000_000, startEv = { show: "nidhogg-opening", kind: "start", startedAt: T0, speed: 1, beats: { roar: CRACK_OUT_S + PIERCE } };
  const adaptiveDoc = { id: "op4b", playing: true, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" } } } };
  // the awakening show really starts CRACK_OUT + late ms after the crack-out hook; the hook reports startedAt = that start - crackOutMs
  const reEv = (showStartMs) => ({ show: "nidhogg-opening", kind: "reanchor", startedAt: showStartMs - CRACK_OUT_S * 1000, beats: { roar: CRACK_OUT_S + PIERCE } });
  const runLate = async (lateMs) => {
    D._resetOpening();
    const clk = { t: T0 + 40 }, calls = [];
    const env = { isGM: true, now: () => clk.t, sleep: async (ms) => { clk.t += ms; }, getDoc: () => adaptiveDoc, score,
      run: async () => ({ ok: true, local: { how: "show" } }),
      retime: async (d, c, at, fromAt, o) => { calls.push({ section: c.section, transition: c.transition, at, fromAt, ...o }); return { ok: true, how: "retime" }; } };
    await D.openingStart(startEv, env);
    const showStart = T0 + CRACK_OUT_S * 1000 + lateMs;
    clk.t = showStart + 3;   // the hook reaches the director a few ms after the show's t0
    const r = await D.openingReanchor(reEv(showStart), env);
    const musicT0 = calls.length ? calls[calls.length - 1].at : T0;   // the start show's t=0 the music runs on after the hook
    return { r, calls, offsetMs: (musicT0 + land.at * 1000) - (showStart + PIERCE * 1000) };   // music swell hit - picture roar
  };
  for (const late of [175, 164, 600, 2500]) {
    const { r, calls, offsetMs } = await runLate(late);
    eq(`crack-out ${late} ms late: one re-anchor (retimeShow intro / start_top) from the first hook's t0 onto the true one, crossfade 0.25 s`,
      calls.map((c) => [c.section, c.transition, c.at - T0, c.fromAt - T0, c.tolMs, c.xfadeS]), [["intro", "start_top", late, 0, 0, 0.25]]);
    ok(`crack-out ${late} ms late: |music - picture| at the roar < 30 ms after the re-anchor (got ${offsetMs.toFixed(1)} ms; was ${-late})`, Math.abs(offsetMs) < 30 && r.ok === true && Math.abs(r.errMs - late) < 1e-9, JSON.stringify(r));
  }
  for (const late of [0, 20, -25]) {
    const { r, calls, offsetMs } = await runLate(late);
    ok(`crack-out ${late} ms off: inside the 30 ms tolerance -> no crossfade at all (residual ${offsetMs} ms by design)`, calls.length === 0 && r.how === "within tolerance" && Math.abs(offsetMs) < 30, JSON.stringify(r));
  }
  { const { calls } = await runLate(175);
    ok("after a re-anchor the director's start run is on the true clock", D._openingTest.run()?.startedAt === T0 + 175 && D._openingTest.run()?.firstAt === T0 && calls.length === 1);
    const clk = { t: T0 + 50 }, runs = [];
    const r2 = await D.openingStart(startEv, { isGM: true, now: () => clk.t, sleep: async () => {}, getDoc: () => adaptiveDoc, score, run: async () => { runs.push(1); return { ok: true }; } });
    ok("a repeat START hook after a re-anchor does not restart the track", runs.length === 0 && /already started/.test(r2.skipped), JSON.stringify(r2)); }
  { D._resetOpening();
    const r = await D.openingReanchor(reEv(T0 + 8475), { isGM: true, now: () => T0 + 8480, getDoc: () => adaptiveDoc, score, retime: async () => { throw new Error("must not run"); } });
    eq("re-anchor with no start run (the first hook skipped / no adaptive track then): nothing", r.skipped, "no opening start to re-anchor"); }
  { const late = await runLate(0); void late;   // start run exists (t0 = T0)
    const r = await D.openingReanchor(reEv(T0 + 8475), { isGM: true, now: () => T0 + 23000, getDoc: () => adaptiveDoc, score, retime: async () => { throw new Error("must not run"); } });
    ok("re-anchor after the roar: nothing", /roar already passed/.test(r.skipped ?? ""), JSON.stringify(r));
    const r2 = await D.openingReanchor(reEv(T0 + 8475), { isGM: true, now: () => T0 + 8480, getDoc: () => ({ ...adaptiveDoc, id: "other" }), score, retime: async () => { throw new Error("must not run"); } });
    eq("re-anchor when another track plays: nothing", r2.skipped, "the started track is not playing");
    eq("re-anchor on a player client: nothing", await D.openingReanchor(reEv(T0 + 8475), { isGM: false }), null);
    const r3 = await D.openingReanchor({ ...reEv(T0 + 8475), beats: { roar: 18 } }, { isGM: true, now: () => T0 + 8480, getDoc: () => adaptiveDoc, score, retime: async () => { throw new Error("must not run"); } });
    ok("re-anchor with a roar beat that differs from the score: nothing", /roar beat differs/.test(r3.skipped ?? ""), JSON.stringify(r3)); }
  // through the hook: kind reanchor goes to openingReanchor, never to openingStart
  { D._resetOpening(); const mark = { show: "x-mark", kind: "y" }; D.noteShowT0(mark);   // a marker entry: the log keeps the last 20 only
    Hooks.callAll(D.SHOW_START_HOOK, reEv(T0 + 8475)); await new Promise((r) => setTimeout(r, 10));
    const L = D.directorLog(), i = L.findIndex((x) => x.event === "x-mark:y:t0"), after = L.slice(i + 1);
    eq("through Hooks.callAll: a reanchor hook is handled by openingReanchor (one log entry), never as a new start", after.map((x) => [x.event, x.skipped ?? null]), [["opening:reanchor", "no opening start to re-anchor"]]); }

  // retimeShow itself (music-state.js), GM not playing the track locally (the record is the model)
  const writes = [], rdoc = (rec) => ({ id: "rt1", name: "rt", playing: true, update: async (u) => { writes.push(u[`flags.${MID}.adaptiveState`]); }, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" }, adaptiveState: rec } } });
  const S0 = 9_000_000, startRec = { v: 1, epoch: 1, seq: 3, section: "intro", anchor: { offset: 0, region: "A", then: null, handover: false, bank: "main" }, entry: { kind: "show", name: "start_top", from: "intro", route: null }, showAt: S0, enteredAt: S0 + 4297, switchAt: null, xfadeS: null };
  const startS = land.at - (land.land - land.from);
  globalThis.game.time.serverTime = S0 + 8480;   // the awakening show started 8.475 s after the crack-out hook (175 ms late)
  { writes.length = 0;
    const r = await MS.retimeShow("intro", { sound: rdoc({ ...startRec }), transition: "start_top", at: S0 + 175, xfadeS: 0.25 });
    const w = writes[0];
    eq("retimeShow (voice already sounding): a crossfade record (entry bar / start_top / retime), the true t=0 kept as showAt", [r.ok, r.how, w?.entry?.kind, w?.entry?.name, w?.entry?.route, w?.showAt, w?.seq, w?.section], [true, "retime", "bar", "start_top", "retime", S0 + 175, 4, "intro"]);
    near("... the landing timeline moved by the error (voice start = true t0 + 4.297 s)", w?.enteredAt, S0 + 175 + startS * 1000, 1e-6);
    eq("... the same landing anchor (offset 0, loop A), switched showLeadMs ahead on every client, 0.25 s", [w?.anchor?.offset, w?.anchor?.region, w?.switchAt - (S0 + 8480), w?.xfadeS], [0, "A", 350, 0.25]);
    ok("... isShowEntry: a late joiner keeps the show's clock and turn-mix hold", MS.isShowEntry(w) && !MS.turnMixFrozen(score, w) && MS.battleEndPlan(score, w, S0 + 9000).how === "fade"); }
  { writes.length = 0;
    const r = await MS.retimeShow("intro", { sound: rdoc({ ...startRec }), transition: "start_top", at: S0 + 20 });
    eq("retimeShow within 30 ms: nothing written", [r.ok, r.noop, writes.length], [true, true, 0]); }
  { writes.length = 0; globalThis.game.time.serverTime = S0 + 1000;   // nothing has sounded yet (voice start 4.297 s after t0)
    const r = await MS.retimeShow("intro", { sound: rdoc({ ...startRec }), transition: "start_top", at: S0 + 175 });
    const w = writes[0];
    eq("retimeShow before the landing voice sounds (fromSilence): the show simply runs again on the true clock (a show record)", [r.ok, r.how, w?.entry?.kind, w?.entry?.name, w?.showAt], [true, "rerun", "show", "start_top", S0 + 175]); }
  { writes.length = 0; globalThis.game.time.serverTime = S0 + 8480;
    const r = await MS.retimeShow("loopA", { sound: rdoc({ ...startRec, entry: { kind: "show", name: "return_build" } }), transition: "start_top", at: S0 + 175 });
    const r2 = await MS.retimeShow("loopA", { sound: rdoc({ ...startRec, entry: { kind: "show", name: "return_build" } }), transition: "start_top", at: S0 + 175, fromAt: S0 });
    eq("retimeShow when the record runs another show (with or without the director's fromAt): refused, nothing written", [r.ok, r2.ok, writes.length], [false, false, 0]); }
  globalThis.game.time.serverTime = NOW;
}

// -- defect 3: the turn mix resumes when the SHOW ends, not right after its landing --
{
  const T = score.transitions, A = SC.NIDHOGG_PICTURE.army;
  near("return_build: the turn mix is held to the return show's end (15.75 s), like choir_alone_out", MS.showEndT(T.return_build, 0), 15.75 + 0.05, 1e-9);
  near("... = choir_alone_out's hold (the case that worked in game)", MS.showEndT(T.return_build, 0), MS.showEndT(T.choir_alone_out, 0), 1e-9);
  near("return_climax (pages only): the same hold", MS.showEndT(T.return_climax, 0), 15.8, 1e-9);
  near("fall_first_long: held to the long fall's end (30.488 s = the Crystal Round), not the word +17.94", MS.showEndT(T.fall_first_long, 0), FIRST_FALL_SHOWS.long.end + 0.05, 1e-9);
  near("fall_first (old show): held to its end 20.6 s", MS.showEndT(T.fall_first, 0), FIRST_FALL_SHOWS.off.end + 0.05, 1e-9);
  near("start_top: held until the opening has arrived (party in, 28.07 s), not the roar +21.75", MS.showEndT(T.start_top, 0), SC.NIDHOGG_PICTURE.opening.partyIn + 0.05, 1e-9);
  ok("fall_later: its own steps already outlast the 5.8 s show (crystal-inst-menu ramp ends 6.4 s): unchanged, no hold field", MS.showEndT(T.fall_later, 0) >= 5.8 && T.fall_later.holdMixS === undefined, String(MS.showEndT(T.fall_later, 0)));
  ok("victory: the whole ending holds (end step) and the turn mix is frozen by it (unchanged)", MS.showEndT(T[VICTORY], 0) >= victoryTimeline(VICTORY).end && MS.turnMixFrozen(score, { seq: 1, section: "ending", anchor: {}, entry: { kind: "show", name: VICTORY } }));
  // the Army: its length grows with the fragments (army-of-the-damned.inner.js TOTAL)
  const rule = score.director.shows["nidhogg-army:army"].then;
  const len = (n) => Math.max(A.endMinS, A.endBaseS + A.endPerFragmentS * (n - 1));
  eq("Army show length model = the inner's TOTAL: 1 fragment 3.2 s (roar hold bound), 2 -> 3.25, 4 -> 3.69", [1, 2, 3, 4].map((n) => +D.holdMixSOf(rule, { fragments: n }).toFixed(3)), [3.2, 3.25, 3.47, 3.69]);
  near("Army: no fragment count -> a party of 4", D.holdMixSOf(rule, {}), len(4), 1e-9);
  near("Army: a show that reports its own end wins", D.holdMixSOf(rule, { fragments: 4, showEndS: 5.5 }), 5.5, 1e-9);
  near("showEndT(army_cover_long, 0, the Army's 4-fragment length) = the show's end, not the climax + 0.1", MS.showEndT(T.army_cover_long, 0, D.holdMixSOf(rule, { fragments: 4 })), 3.69 + 0.05, 1e-9);
  ok("showEndT: a hold shorter than the steps changes nothing", Math.abs(MS.showEndT(T.army_cover_long, 0, 0.5) - MS.showEndT(T.army_cover_long, 0)) < 1e-12);
  // the director hands the hold to setSection (army with its fragments; returns via the transition; a skipped Army: none)
  const calls = [], env = (section) => ({ isGM: true, doc: docIn(section), score, now: NOW, setSection: async (n, o) => { calls.push([n, o.transition, o.holdMixS ?? null]); return { ok: true, local: { how: "show" } }; } });
  await D.onBossShowStart({ ...army(), fragments: 3 }, env("loopA"));
  await D.onBossShowStart({ ...army(false), fragments: 3 }, env("loopA"));
  await D.onBossShowStart({ show: "nidhogg-return", kind: "return", startedAt: NOW }, env("crystalLoop"));
  eq("director -> setSection: Army holdMixS 3.47 s (3 fragments); skipped Army (no show): none; return: none (the transition's own 15.75)", calls.map((c) => [c[0], c[1], c[2] == null ? null : +c[2].toFixed(3)]), [["climax", "army_cover_long", 3.47], ["climax", "army_cover_long", null], ["loopA", "return_build", null]]);
  // setSection records the hold (GM not playing locally: the model record) and a later record resets it (flag merge)
  const w = [], d = { id: "hm1", name: "hm", playing: true, update: async (u) => { w.push(u[`flags.${MID}.adaptiveState`]); }, flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" }, adaptiveState: { v: 1, epoch: 1, seq: 2, section: "loopA", anchor: { offset: 60, region: "A" }, entry: { kind: "show", name: "return_build" } } } } };
  await MS.setSection("climax", { sound: d, at: NOW + 2273, transition: "army_cover_long", force: true, holdMixS: 3.47 });
  await MS.setSection("crystalLoop", { sound: d, at: NOW + 9000, transition: "fall_later", force: true });
  eq("setSection: the Army record carries holdMixS 3.47; the next show record writes holdMixS null (no stale hold after a flag merge)", [w[0]?.entry?.name, w[0]?.holdMixS, w[1]?.entry?.name, "holdMixS" in (w[1] ?? {}), w[1]?.holdMixS], ["army_cover_long", 3.47, "fall_later", true, null]);
  const msSrc = (await import("node:fs")).readFileSync(new URL("./music-state.js", import.meta.url), "utf8");
  ok("music-state: every client's show apply, the GM's own show and a late joiner hold the turn mix with the record's holdMixS",
    /holdMix\(S, showEndT\(tr, showT, rec\.holdMixS\)\)/.test(msSrc) && /holdMix\(S, showEndT\(tr, out\.showT, holdOpt\)\)/.test(msSrc) && /end = showEndT\(tr, showT, rec\.holdMixS\)/.test(msSrc));
}

// -- defect 2: the Army show is warmed up BEFORE the cue, so its real t0 follows the music's t=0 --
{
  globalThis.ui = globalThis.ui ?? { notifications: { warn() {}, info() {}, error() {} } };
  globalThis.CONFIG = globalThis.CONFIG ?? {};
  globalThis.foundry = globalThis.foundry ?? { utils: { randomID: () => "r" + Math.random().toString(36).slice(2) } };
  globalThis.game.settings = globalThis.game.settings ?? { get: () => null, set: () => {} };
  globalThis.game.items = globalThis.game.items ?? [];
  const ST = await import("../../conflict-event/events/soul-tithe.js");
  const realTime = globalThis.game.time;
  globalThis.game.time = { get serverTime() { return Date.now(); } };   // a moving server clock (the hold and the reports are real time here)
  const frag = (i) => ({ actorDoc: { flags: { [MID]: { conflictObject: "soul-fragment" } }, system: { props: { current_hp: 10 } } }, tokenDoc: { uuid: `Scene.s.Token.f${i}`, id: `f${i}` } });
  const world = (casterId, n) => ({ ctx: { dCombat: { combatants: Array.from({ length: n }, (_, i) => frag(i)) }, director: null, warn: (...a) => console.warn(...a) },
    holder: { showItem: "army", c: { actorDoc: { items: { get: () => ({ uuid: "Item.army" }) } }, tokenDoc: { uuid: `Scene.s.Token.${casterId}`, id: casterId } } } });
  const RESIDUAL_MS = 6;   // the script's own start (imports, warm-up draw, rig.roar), measured 6 ms in game
  // A stand-in show: staging costs `warmMs` (on every client, capped); playSkillAnimation stages unless told it is staged (stageJob null)
  const io = (casterId, warmMs, log) => ({
    prepare: async () => { await sleepMs(warmMs); log.prepared = Date.now(); return { staged: true }; },
    play: async (o) => {
      log.playAt = Date.now(); log.stageJob = o.stageJob;
      await sleepMs((o.stageJob === null ? 0 : warmMs) + RESIDUAL_MS);
      log.t0 = Date.now();
      Hooks.callAll("oni:animationStart", { type: "oni.nidhogg.army-of-the-damned", sourceTokenId: casterId });
      return { played: true, endPromise: Promise.resolve() };
    },
  });
  const doc = docIn("loopA");
  globalThis.game.playlists = [{ sounds: [doc] }];
  const runOne = async (casterId, warmMs, { prepare = true } = {}) => {
    const w = world(casterId, 4), log = {}, t = io(casterId, warmMs, log);
    if (!prepare) t.prepare = async () => null;   // control: no warm-up before the cue (the 4a behaviour)
    ST.setArmyShowIo(t);
    const t00 = Date.now();
    await ST.playArmyShow(w.ctx, w.holder);
    const rep = D.directorLog().filter((x) => x.event === "nidhogg-army:army:t0").slice(-1)[0];
    return { log, rep, t00 };
  };
  const results = [];
  for (const warm of [0, 900, 2500]) {
    const { log, rep, t00 } = await runOne(`boss${warm}`, warm);
    results.push(rep?.errMs);
    ok(`Army, warm-up ${warm} ms: staged before the cue, the show plays without staging again (stageJob null)`, log.stageJob === null && log.prepared - t00 >= warm - 5, JSON.stringify(log));
    ok(`Army, warm-up ${warm} ms: the show's real t0 is within 50 ms of the music's t=0 (got ${rep?.errMs} ms; the climax is then within 50 ms of the roar)`, rep && Math.abs(rep.errMs) < 50 && rep.plannedAt != null, JSON.stringify(rep));
  }
  { const { rep } = await runOne("bossCtl", 900, { prepare: false });
    ok(`control (no warm-up before the cue, the 4a code path): the show starts ~0.9 s late (got ${rep?.errMs} ms): the check above can go red`, rep && rep.errMs >= 850, JSON.stringify(rep)); }
  const army4 = D.directorLog().filter((x) => x.event === "nidhogg-army:army" && x.holdMixS != null).slice(-1)[0];
  near("the Army cue carries its 4 fragments: the music holds its turn mix to the show's end (3.69 s)", army4?.holdMixS, 3.69, 1e-9);
  // no adaptive track (or a repeat Army in loop B): no hold, and no delay added (the warm-up only moved before the cue)
  globalThis.game.playlists = [];
  for (const warm of [0, 900]) {
    const w = world(`plain${warm}`, 4), log = {}; ST.setArmyShowIo(io(`plain${warm}`, warm, log));
    const n0 = D.directorLog().filter((x) => x.event === "nidhogg-army:army:t0").length, t00 = Date.now();
    await ST.playArmyShow(w.ctx, w.holder);
    ok(`no adaptive track, warm-up ${warm} ms: the show starts warm-up + its start after the banner, as before (no hold, ${log.t0 - t00} ms), and no t0 report`, log.t0 - t00 < warm + RESIDUAL_MS + 60 && log.t0 - t00 >= warm && D.directorLog().filter((x) => x.event === "nidhogg-army:army:t0").length === n0, JSON.stringify(log));
  }
  { const d2 = docIn("climax"); globalThis.game.playlists = [{ sounds: [d2] }];
    const w = world("rep", 4), log = {}; ST.setArmyShowIo(io("rep", 0, log)); const t00 = Date.now();
    await ST.playArmyShow(w.ctx, w.holder);
    ok(`repeat Army in loop B: keep, no hold (${log.t0 - t00} ms)`, log.t0 - t00 < RESIDUAL_MS + 60, JSON.stringify(log)); }
  ST.setArmyShowIo(null);
  globalThis.game.playlists = [];
  globalThis.game.time = realTime;
  eq("noteShowT0 logs plannedAt / startedAt / errMs", (() => { const r = D.noteShowT0({ show: "x", kind: "y", plannedAt: 100, startedAt: 112 }); return [r.event, r.errMs]; })(), ["x:y:t0", 12]);
  const dan = (await import("node:fs")).readFileSync(new URL("../../battle-director/director-animation.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  ok("playSkillAnimation: stageJob defaults to undefined (every other caller stages as before) and is handed to executeAnimationScript",
    /export async function playSkillAnimation\(\{ skillUuid, casterTokenUuid, targetTokenUuids = \[\], variant = null, impactPicks = undefined, stageJob = undefined \} = \{\}\)/.test(dan)
    && /runId: endWatch\.runId,\n    stageJob,\n  \}\);/.test(dan) && /const staged = await waitStaged\(stageJob !== undefined \? stageJob : stageScript\(script\)\);/.test(dan));
}

// -- investigate: the battle end never waits on the music longer than the victory's remaining time (+ the bounded write) --
{
  const hang = { id: "hang1", playing: true, update: () => new Promise(() => {}), flags: { [MID]: { adaptive: { score: "nidhogg", baseUrl: "x" }, adaptiveState: { v: 1, seq: 3, section: "loopB", anchor: {}, entry: { kind: "start", name: "own-start" } } } } };
  const t0 = Date.now(), warns = [], w0 = console.warn; console.warn = (...a) => warns.push(a.join(" "));
  const r = await MS.endAdaptiveTrack(hang);
  console.warn = w0;
  const ms = Date.now() - t0;
  ok(`battle end with a server write that never returns: the stop still comes after the 2.0 s fade (${ms} ms), never later than fade + 1 s`, r.how === "fade" && ms >= 1990 && ms < 2000 + MS.BATTLE_END_WRITE_MAX_MS + 300 && warns.some((x) => /not written within/.test(x)), JSON.stringify({ r, ms, warns }));
  const tl = victoryTimeline(VICTORY);
  for (const ago of [0.5, 10, 25, 26.3, 40]) {
    const p = MS.battleEndPlan(score, { seq: 9, section: "ending", anchor: {}, showAt: NOW - ago * 1000, entry: { kind: "show", name: VICTORY } }, NOW);
    ok(`battle end ${ago} s after the blow: waits only the victory's remaining time (${p.waitMs} ms <= ${(Math.max(0, tl.end - ago) * 1000).toFixed(0)} ms), capped at 30 s`, p.how === "ending-owns" && p.waitMs <= Math.max(0, tl.end - ago) * 1000 + 1 && p.waitMs <= MS.BATTLE_END_MAX_WAIT_MS);
  }
  const fs = await import("node:fs");
  const be = fs.readFileSync(new URL("../../battle-director/battle-end/battle-end-orchestrator.js", import.meta.url), "utf8");
  const fx = fs.readFileSync(new URL("../../battle-director/battle-end/battle-end-fx.js", import.meta.url), "utf8");
  ok("the battle end prompt never awaits the music: the orchestrator has no stopBattleBgm / music call before showBattleEndPrompt, the FX (after the prompt) stops it",
    !/stopBattleBgm|endAdaptiveTrack|adaptive-bgm/.test(be.slice(0, be.indexOf("showBattleEndPrompt(endCtx)"))) && /export async function runBattleEndFx[\s\S]*?await stopBattleBgm/.test(fx));
  const dr = fs.readFileSync(new URL("../../battle-director/defeat-reactor.js", import.meta.url), "utf8");
  ok("the defeat reactor arms the victory without awaiting it (a .then chain, game flow goes on)", /if \(adaptiveBgmPlaying\(\)\) \{\s*\r?\n\s*import\("\.\.\/shared\/adaptive-bgm\/nidhogg-music-director\.js"\)\s*\r?\n\s*\.then\(\(d\) => d\.armVictory/.test(dr) && !/await import\("\.\.\/shared\/adaptive-bgm/.test(dr));
}

// ======================= short return show (repeat returns: roar 8.25 s, end 12.65 s) =======================
{
  const T = score.transitions, FULL = { roar: 11.35, end: 15.75 }, SHORT = { roar: 8.25, end: 12.65 };
  const ATS = (tr) => tr.steps.filter((st) => st.op === "land").map((st) => st.at);
  const RET = (beats, extra = {}) => ({ show: "nidhogg-return", kind: "return", startedAt: NOW, cycle: 2, ...(beats ? { beats } : {}), ...extra });
  const docMix = (section, mix) => { const d = { ...docIn(section), id: "snd-sr" }; if (mix) d.flags[MID].adaptiveState.mix = { name: mix, at: NOW, seq: 4 }; return d; };
  const planM = (ev, section, mix) => D.planBossShow(ev, { isGM: true, doc: docMix(section, mix), score, now: NOW });
  // return_build: the full twin is unchanged, the short one lands loop A on 8.25 and holds the mix to 12.65
  eq("return_build (full) lands on 11.35, holds to 15.75", [ATS(T.return_build), T.return_build.holdMixS], [[11.35, 11.35], 15.75]);
  eq("return_build_short lands (build + loop A) on 8.25, holds to 12.65", [ATS(T.return_build_short), T.return_build_short.holdMixS], [[8.25, 8.25], 12.65]);
  eq("return_build full steps: busFade 3.6, mode 5.0, bus 5.5", [T.return_build.steps[0].durS, T.return_build.steps[2].at, T.return_build.steps[3].at], [3.6, 5.0, 5.5]);
  eq("return_build_short steps: busFade 1.5, mode 2.0, bus 2.5", [T.return_build_short.steps[0].durS, T.return_build_short.steps[2].at, T.return_build_short.steps[3].at], [1.5, 2.0, 2.5]);
  const bs = T.return_build_short.steps;
  ok("short build-up starts after its fade ends (8.25 - 3.023 s > 1.5 s): no overlap with the bus fade", 8.25 - (SC.ARMY.buildS) > 1.5 + 0.01);
  near("return_build_short: the build ends ON the roar (fadeOutAt + XF), stopAt past it", bs[4].fadeOutAt + bs[4].fadeOutS, 8.25, 1e-9);
  near("return_build_short showEndT = 12.65 + 0.05", showEndT(T.return_build_short, 0), 12.7, 1e-9);
  // choir_alone_out
  eq("choir_alone_out (full) steps unchanged", T.choir_alone_out.steps.map((st) => [st.name, +st.at.toFixed(6), +st.rampS.toFixed(6)]), [["crystal-choir-in", 9.35, 0.3], ["dragon", 9.65, 1.7]]);
  eq("choir_alone_out_short: knee from 6.25, dragon from 6.55 ending ON 8.25", T.choir_alone_out_short.steps.map((st) => [st.name, +st.at.toFixed(6), +st.rampS.toFixed(6)]), [["crystal-choir-in", 6.25, 0.3], ["dragon", 6.55, 1.7]]);
  near("choir_alone_out_short ends on the short roar", T.choir_alone_out_short.steps[1].at + T.choir_alone_out_short.steps[1].rampS, 8.25, 1e-9);
  eq("choir_alone_out_short: mix-only, preMode crystal-choir, hold 12.65", [T.choir_alone_out_short.mixOnly, T.choir_alone_out_short.preMode, T.choir_alone_out_short.holdMixS], [true, "crystal-choir", 12.65]);
  // return_climax
  eq("return_climax full / short land on 11.35 / 8.25", [ATS(T.return_climax), ATS(T.return_climax_short)], [[11.35], [8.25]]);
  // selection by the hook's beats
  for (const [n, beats, want] of [["full beats", { roar: 11.35, end: 15.75 }, "return_build"], ["short beats", { roar: 8.25, end: 12.65 }, "return_build_short"], ["NO beats (fail-safe: full)", null, "return_build"], ["beats off both (full)", { roar: 9.5, end: 13 }, "return_build"], ["short beats within tolerance", { roar: 8.27, end: 12.65 }, "return_build_short"]]) {
    const p = planM(RET(beats), "loopA", null);
    eq(`return in loop A, ${n}: ${want}`, [p?.r?.section, p?.r?.transition], ["loopA", want]);
  }
  eq("RETURN_TO_LOOP_A_SHORT is return_build_short", SC.RETURN_TO_LOOP_A_SHORT, "return_build_short");
  for (const [n, beats] of [["full", { roar: 11.35, end: 15.75 }], ["short", SHORT], ["no beats", null]]) {
    const p = planM(RET(beats), "loopB", null);
    ok(`return in loop B (${n} beats): keep, no landing`, p?.skip?.skipped?.startsWith("keep"));
  }
  for (const [n, beats, want] of [["full", FULL, "choir_alone_out"], ["short", SHORT, "choir_alone_out_short"], ["no beats", null, "choir_alone_out"]]) {
    const p = planM(RET(beats), "loopB", "choir_alone_in");
    eq(`return out of a choir-alone round, ${n} beats: mix ${want}`, p?.mix, want);
  }
  // the director really runs the chosen transition
  {
    const calls = [], env = (doc) => ({ isGM: true, doc, score, now: NOW, setMix: async (n, o) => { calls.push(["mix", n]); return { ok: true, local: {} }; }, setSection: async (n, o) => { calls.push(["section", n, o.transition]); return { ok: true, local: {} }; } });
    await D.onBossShowStart(RET(SHORT), env(docMix("loopA")));
    await D.onBossShowStart(RET(SHORT), env(docMix("loopB", "choir_alone_in")));
    eq("onBossShowStart with short beats: loop A via return_build_short, choir-alone via choir_alone_out_short", calls, [["section", "loopA", "return_build_short"], ["mix", "choir_alone_out_short"]]);
  }
}

// -- The Oath v4: muddy fade, loop B choir back muddy on the eyes then echo-y to the heartbeat (start or continue), the band after the heartbeat (user 2026-12-12) --
{
  const O = await import("../../sealing-crystal/nidhogg-oath.js");
  const B = O.oathBeats(), TS = score.transitions.oath_loopb_start, TC = score.transitions.oath_loopb_continue, OA = SC.OATH, M = SC.NIDHOGG_MODES, NS = SC.NIDHOGG_SAMPLES;
  const sS = TS.steps, sC = TC.steps;
  near("OATH.black = the show's black beat", OA.black, B.black); near("OATH.eyes = the eyes beat", OA.eyes, B.eyes); near("OATH.drink = the show's drink beat", OA.drink, B.drink);
  near("OATH.end = OATH_END", OA.end, O.OATH_END); near("OATH.blurFrom = the show's blur start (orb hit 1)", OA.blurFrom, O.OATH_T.blurFrom);
  ok("v4: no clearAt / clearEnd any more (the echo holds to the heartbeat)", OA.clearAt === undefined && OA.clearEnd === undefined);
  near("OATH.heart = the show's hudIn start / heartbeat (29.6)", OA.heart, O.OATH_T.hudIn[0]);
  try { const OS = await import("../../sealing-crystal/nidhogg-oath-show.js"); near("OATH.heart = OATH_HEARTBEAT_AT", OA.heart, OS.OATH_HEARTBEAT_AT, 0.2); } catch { /* the show module needs a canvas: the hudIn start above is the check */ }
  const oath = () => ({ show: "nidhogg-oath", kind: "oath", startedAt: NOW, beats: B });
  // rule: loop A (or anything not B/C) -> START loop B; family B -> CONTINUE (a mix-only show); crystal family -> keep
  for (const sec of ["loopA", "intro"]) {
    const ev = oath(), p = plan(ev, sec);
    eq(`Oath with the music in ${sec}: loopB record via oath_loopb_start, no hold`, [p?.r?.section, p?.r?.transition, ev.holdS ?? 0], ["loopB", "oath_loopb_start", 0]);
  }
  for (const sec of ["loopB", "bridge", "climax", "build"]) { const p = plan(oath(), sec); eq(`Oath with the music in ${sec} (family B): CONTINUE = mix-only oath_loopb_continue`, [p?.mix, p?.r?.section], ["oath_loopb_continue", null]); }
  for (const sec of ["crystal", "crystalLoop"]) { const p = plan(oath(), sec); ok(`Oath with the music already in ${sec}: keep`, p?.skip?.skipped?.startsWith("keep")); }
  ok("the continue transition is mix-only (record section + anchor stay) and a show", TC.kind === "show" && TC.mixOnly === true && TS.kind === "show" && !TS.mixOnly);
  eq("no holdTurnMix / holdMode on either (v2's hold is gone)", [TS.holdTurnMix, TC.holdTurnMix, TS.holdMode, TC.holdMode, score.transitions.oath_to_crystal], [undefined, undefined, undefined, undefined, undefined]);
  ok("music-state.resolveStart has no holdMode special case any more", !/holdMode/.test((await import("node:fs")).readFileSync(new URL("./music-state.js", import.meta.url), "utf8")));
  // the front (shared by both): muddy partial modes, fade 7.4-12.4, bus tail, choir-only muddy mode
  for (const [nm, st] of [["start", sS], ["continue", sC]]) {
    const mIn = st.find((s) => s.op === "mode" && s.name === "oath-muddy-in"), mDeep = st.find((s) => s.op === "mode" && s.name === "oath-muddy-deep");
    eq(`${nm}: muddy ramp in from the blur start, ends ON the black; values`, [mIn.at, mIn.at + mIn.rampS, M["oath-muddy-in"].lowpassHz, M["oath-muddy-in"].reverbWet], [O.OATH_T.blurFrom, B.black, 450, 0.7]);
    eq(`${nm}: muddy ramp deep from the black over 2 s`, [mDeep.at, mDeep.rampS, M["oath-muddy-deep"].lowpassHz, M["oath-muddy-deep"].reverbWet], [B.black, 2.0, 180, 0.95]);
    const fv = st.find((s) => s.op === "fadeVoices"), bf = st.find((s) => s.op === "busFade"), bus = st.find((s) => s.op === "bus"), mm = st.find((s) => s.op === "mode" && s.name === "oath-choir-muddy");
    eq(`${nm}: voices fade 7.4 -> 12.4`, [fv.at, fv.at + fv.durS], [7.4, 12.4]);
    ok(`${nm}: bus tail 12.4 -> 14.2, bus open + the muddy choir-only mode at 14.5 (before the eyes)`, bf.at === 12.4 && Math.abs(bf.at + bf.durS - 14.2) < 1e-9 && bus.value === 1 && bus.at === 14.5 && mm.at === 14.5 && mm.at < B.eyes);
    eq(`${nm}: the choir-only muddy mode = the fade's end (180 Hz, wet 0.95), choir 0 dB, the rest off`, [M["oath-choir-muddy"].stemDb, M["oath-choir-muddy"].lowpassHz, M["oath-choir-muddy"].reverbWet, M["oath-choir-muddy"].busDb], [[-80, -80, 0, -80], 180, 0.95, 0]);
  }
  ok("START stops the old voices after the tail; CONTINUE keeps them (keep) and never stops one", sS.some((s) => s.op === "stopVoices" && s.at >= 14.2) && !sC.some((s) => s.op === "stopVoices") && sC.find((s) => s.op === "fadeVoices").keep === true && !sS.find((s) => s.op === "fadeVoices").keep);
  // START: loop B from its natural entry, on the eyes; CONTINUE: the running voice's choir fades back in on the eyes
  const land = sS.find((s) => s.op === "land"), rev = sC.find((s) => s.op === "reviveVoices");
  eq("START: loop B lands at its beginning (189.67), region B, ON the eyes, fade-in 1.8", [land.from, land.land, land.region, land.at, land.fadeInS], [NS.loopB[0] / 48000, NS.loopB[0] / 48000, "B", B.eyes, 1.8]);
  eq("START: no mid-loop-B entry (from = land = the loop B start), no then / no crystal bank", [land.from === land.land, land.then], [true, undefined]);
  eq("CONTINUE: no landing; the kept voices come back ON the eyes over 1.8 s", [sC.some((s) => s.op === "land"), rev.at, rev.durS], [false, B.eyes, 1.8]);
  const hole = [191.6, 193.9].map((x) => +(x - NS.loopB[0] / 48000 + B.eyes).toFixed(2));
  ok(`START: the loop B vocals hole (191.6-193.9) lands at show ${hole[0]}-${hole[1]}: inside the echo-y hold (eyes..heartbeat)`, hole[0] > B.eyes && hole[1] < OA.heart);
  // the muddy -> clean ramp and the band
  for (const [nm, st] of [["start", sS], ["continue", sC]]) {
    const ech = st.find((s) => s.op === "mode" && s.name === "oath-choir-echo"), b1 = st.find((s) => s.name === "oath-band-1"), b2 = st.find((s) => s.name === "dragon");
    const E = M["oath-choir-echo"], mu = M["oath-choir-muddy"];
    eq(`${nm}: the choir eases muddy -> echo-y from the eyes over ${OA.echoRampS} s (2-3 s), choir-only`, [ech.at, ech.rampS >= 2 && ech.rampS <= 3, E.stemDb], [B.eyes, true, [-80, -80, 0, -80]]);
    ok(`${nm}: echo-y = lighter than muddy (lowpass 700-1200 Hz > 180, wet high but below the muddy wet)`, E.lowpassHz >= 700 && E.lowpassHz <= 1200 && E.reverbWet >= 0.6 && E.reverbWet <= mu.reverbWet);
    ok(`${nm}: nothing between the echo ramp and the heartbeat changes the mix (echo-y holds ${B.eyes}..${OA.heart})`, ech.at + ech.rampS < OA.heart && !st.some((s) => s.op === "mode" && s.at > ech.at && s.at < OA.heart && s.name !== "oath-choir-echo") && !st.some((s) => s.name === "crystal-choir"));
    ok(`${nm}: the clear = stage 1 (clean oath-band-1, no filter, no reverb) starting ON the heartbeat, ending on a bar line`, b1.at === OA.heart && M["oath-band-1"].lowpassHz === null && M["oath-band-1"].reverbWet === 0 && b1.endOnBar === true);
    ok(`${nm}: the band returns AFTER the heartbeat: stage 1 (bass + orchestra) ends on a bar line, stage 2 (full 'dragon' mix, drums) one-two bars later`, b1.at >= OA.heart && b1.endOnBar === true && b2.endOnBar === true && b2.at > b1.at + b1.rampS && b2.at - b1.at - b1.rampS <= 3.5);
    eq(`${nm}: stage 1 = bass + orchestra on top of the choir, clean; stage 2 = the full normal mix`, [M["oath-band-1"].stemDb, M["oath-band-1"].lowpassHz, M["oath-band-1"].reverbWet, M.dragon.stemDb], [[-80, 0, 0, 0], null, 0, [0, 0, 0, 0]]);
    ok(`${nm}: every mode named exists; the transition's last mode is the normal full mix`, st.filter((s) => s.op === "mode").every((s) => M[s.name]) && st.filter((s) => s.op === "mode").at(-1).name === "dragon");
    ok(`${nm}: the turn mix waits for the band (holdMixS) and then follows (showEndT covers the last stage, bars + slack)`, (nm === "start" ? TS : TC).holdMixS >= b2.at + b2.rampS + 1.75 && MS_END(nm === "start" ? TS : TC) >= b2.at + b2.rampS + 1.75);
  }
  // music-state: the turn mix is NOT frozen after the show (normal loop B turn mixes), a mix show replays for a joiner
  const MSx = await import("./music-state.js");
  eq("turn mix not frozen after the start show (record loopB, entry = the show)", MSx.turnMixFrozen(score, { seq: 5, section: "loopB", anchor: {}, entry: { kind: "show", name: "oath_loopb_start" } }), false);
  eq("turn mix not frozen with the continue mix on the record", MSx.turnMixFrozen(score, { seq: 5, section: "loopB", anchor: {}, entry: { kind: "start", name: "x" }, mix: { name: "oath_loopb_continue", at: NOW, seq: 5 } }), false);
  { const rec = { seq: 5, section: "loopB", anchor: {}, entry: { kind: "start" }, mix: { name: "oath_loopb_continue", at: NOW, seq: 5 } };
    eq("a joiner at 20 s and 28 s: the echo-y choir", [MSx.mixModeAt(score, rec, NOW + 20000)?.name, MSx.mixModeAt(score, rec, NOW + 28000)?.name], ["oath-choir-echo", "oath-choir-echo"]);
    eq("a joiner at 16 s (inside the muddy -> echo-y ease): echo mode, in flight", [MSx.mixModeAt(score, rec, NOW + 16000)?.name, MSx.mixModeAt(score, rec, NOW + 16000)?.inFlight], ["oath-choir-echo", true]);
    eq("a joiner at 31 s (the band's first stage): 'oath-band-1'", MSx.mixModeAt(score, rec, NOW + 31000)?.name, "oath-band-1");
    eq("a joiner after the hold (40 s): no mix, the normal turn mix", MSx.mixModeAt(score, rec, NOW + 40000), null); }
  eq("the record family after the start show is B (a repeat return / fall of the Ascension rounds read loop B)", [score.families.loopB, plan({ show: "nidhogg-return", kind: "return", startedAt: NOW }, "loopB")?.skip?.skipped?.slice(0, 4)], ["B", "keep"]);
  // oath-v7: the GM runs the plan at show 3.6 s (deferS), off the show's first frames; the landing times stay on the show's t=0
  for (const sec of ["loopA", "loopB"]) {
    const p = plan(oath(), sec);
    near(`Oath (${sec}): the music plan is deferred to show 3.6 s (OATH.planAt)`, p.deferS, 3.6);
    near(`Oath (${sec}): deferMsOf = 3600 ms after the hook when the show starts on the hook`, D.deferMsOf(p, NOW), 3600);
    near(`Oath (${sec}): deferMsOf counts from the show's t=0, not the hook (hook 1 s late = 2.6 s left)`, D.deferMsOf(p, NOW + 1000), 2600);
    eq(`Oath (${sec}): the plan keeps at = the show's t=0`, p.at, NOW);
  }
  near("oath_loopb_start / continue: first step = the muddy ramp at 7.0", D.firstStepS(TS), 7.0); near("continue first step", D.firstStepS(TC), 7.0);
  near("deferSOf clamps a too-long deferS to first step - margin", D.deferSOf({ deferS: 10, transition: "oath_loopb_start", leadS: 0 }, score), 7.0 - D.DEFER_MARGIN_S);
  eq("deferSOf: a pre-rolled event or a lead never defers", [D.deferSOf({ deferS: 3, transition: "oath_loopb_start", leadS: 0 }, score, { preRoll: true }), D.deferSOf({ deferS: 3, transition: "oath_loopb_start", leadS: 1 }, score)], [0, 0]);
  near("firstStepS of a land step = its voice start (at - (land - from))", D.firstStepS({ steps: [{ op: "land", at: 5, from: 1, land: 3 }, { op: "mode", at: 4 }] }), 3);
  const pa = plan(army(), "loopA");
  eq("the Army (pre-roll) and the return keep running in the hook (deferS 0)", [pa.deferS, plan({ show: "nidhogg-return", kind: "return", startedAt: NOW }, "loopA")?.deferS ?? 0], [0, 0]);
  eq("a played:false event never defers", [plan({ ...oath(), played: false }, "loopA").deferS, plan({ ...oath(), played: false }, "loopB").deferS], [0, 0]);
  { const calls = [], env = (doc) => ({ isGM: true, doc, score, now: NOW, setMix: async (n) => { calls.push(["mix", n]); return { ok: true, local: {} }; }, setSection: async (n, o) => { calls.push(["section", n, o.transition]); return { ok: true, local: {} }; } });
    await D.onBossShowStart(oath(), env(docIn("loopA"))); await D.onBossShowStart(oath(), env(docIn("loopB")));
    eq("onBossShowStart: loop A -> setSection loopB oath_loopb_start; loop B -> setMix oath_loopb_continue", calls, [["section", "loopB", "oath_loopb_start"], ["mix", "oath_loopb_continue"]]); }
  const src = (await import("node:fs")).readFileSync(new URL("./music-state.js", import.meta.url), "utf8");
  eq("music-state: the record + turn flag writes do not re-render the sidebar (render: false)", (src.match(/doc\.update\(\{ \[`flags\.\$\{MODULE_ID\}\.[^\n]*\}, NO_RENDER\)/g) ?? []).length, 3);
}

// ======================= the Ascension's defeat music (tools/handoffs/defeat-drain.md) =======================
{
  const MSa = await import("./music-state.js"), ASCN = await import("../../sealing-crystal/nidhogg-ascension.js");
  const B = ASCN.ascBeats(), A = SC.ASC, TR = score.transitions.ascension_drain, steps = TR.steps;
  eq("ASC beats = the show's ascBeats (swing, white, roar)", [A.swing, A.white, A.roar], [B.swing, B.white, B.roar]);
  eq("ascension_drain: a mix-only show that holds the turn mix and ends the music; no landing, no one-shot (music drain only)", [TR.kind, TR.mixOnly, TR.holdTurnMix, MSa.endsMusic(TR), steps.some((x) => x.op === "land" || x.op === "oneShot")], ["show", true, true, true, false]);
  const fv = (i) => steps.find((x) => x.op === "fadeVoices" && x.stems[0] === i), endOf = (x) => x.at + x.durS;
  const [fd, fb, fo, fc] = [fv(0), fv(1), fv(3), fv(2)];
  near("the drain starts on the swing: first step = 0.6", D.firstStepS(TR), B.swing);
  eq("each stem leaves on its own voice gains, one fadeVoices each, equal power", steps.filter((x) => x.op === "fadeVoices").map((x) => [x.stems.join(), x.curve]), [["0", "power"], ["1", "power"], ["3", "power"], ["2", "power"]]);
  ok("order the stems LEAVE (fade end): drums < bass < orchestra < choir", endOf(fd) < endOf(fb) && endOf(fb) < endOf(fo) && endOf(fo) < endOf(fc), [endOf(fd), endOf(fb), endOf(fo), endOf(fc)].join());
  ok("order they START: drums first, the choir last", fd.at <= fb.at && fb.at < fo.at && fo.at < fc.at);
  ok("the choir is still full while the band thins (starts after the orchestra is half gone)", fc.at >= fo.at + fo.durS / 2);
  ok("every stem is gone before the white; the bus fade ends ON the white", [fd, fb, fo, fc].every((x) => endOf(x) < B.white) && Math.abs(endOf(steps.find((x) => x.op === "busFade")) - B.white) < 1e-9);
  const stop = steps.find((x) => x.op === "stopVoices"), en = steps.find((x) => x.op === "end");
  ok("voices stopped and the music ended on the white (+ the 128-frame guard), before the roar (nothing resumes, silence for the roar)", stop.at >= B.white && en.at >= B.white && en.at < B.roar && stop.at < B.roar, `${stop.at} ${en.at}`);
  ok("nothing happens after the end step (no step later than the end)", steps.every((x) => (x.at ?? 0) <= en.at));
  const modes = steps.filter((x) => x.op === "mode");
  eq("the receding is the Oath's own muddy modes (no new sound): oath-muddy-in then oath-muddy-deep", modes.map((x) => x.name), ["oath-muddy-in", "oath-muddy-deep"]);
  eq("... with the Oath's values", [SC.NIDHOGG_MODES["oath-muddy-in"].lowpassHz, SC.NIDHOGG_MODES["oath-muddy-deep"].lowpassHz, SC.NIDHOGG_MODES["oath-muddy-deep"].reverbWet], [450, 180, 0.95]);
  ok("the filter ramps end before the bus tail goes (deep ramp ends by 10.4 < the white)", modes[1].at + modes[1].rampS <= 10.4 + 1e-9 && modes[1].at >= modes[0].at + modes[0].rampS - 1e-9);
  // the rule: any section
  for (const sec of ["intro", "loopA", "loopB", "climax", "crystal", "crystalLoop", null]) {
    const ev = { show: "nidhogg-ascension", kind: "ascension", startedAt: NOW, beats: B }, p = plan(ev, sec);
    eq(`Ascension hook (music in ${sec}): setMix ascension_drain, no deferral, no hold`, [p?.mix, p?.deferS, p?.holdS, p?.skip], ["ascension_drain", 0, 0, undefined]);
  }
  { const calls = [], r = await D.onBossShowStart({ show: "nidhogg-ascension", kind: "ascension", startedAt: NOW, beats: B }, { isGM: true, doc: docIn("loopB"), score, now: NOW, setMix: async (n, o) => { calls.push([n, o.at]); return { ok: true, local: {} }; }, setSection: async () => { calls.push(["section!"]); return { ok: true, local: {} }; } });
    eq("onBossShowStart: setMix(ascension_drain, at = the show's t=0), no setSection", [calls, r.mix], [[["ascension_drain", NOW]], "ascension_drain"]); }
  eq("a GM-less client / no track: nothing", [D.planBossShow({ show: "nidhogg-ascension", kind: "ascension", startedAt: NOW }, { isGM: false, doc: docIn("loopB"), score, now: NOW }), plan({ show: "nidhogg-ascension", kind: "ascension", startedAt: NOW }, "loopB", { doc: null })?.skip?.skipped], [null, "no adaptive track playing"]);
  // the record + the battle end after it
  const recD = { seq: 20, section: "loopB", anchor: {}, entry: { kind: "bar", name: "bar" }, mix: { name: "ascension_drain", at: NOW, seq: 20 } };
  eq("the record: turn mix frozen for good", [MSa.turnMixFrozen(score, recD), MSa.turnMixFrozen(score, { ...recD, mix: undefined })], [true, false]);
  const bp = (t) => MSa.battleEndPlan(score, recD, NOW + t * 1000);
  eq("battle end during the drain (at 6 s): the drain owns the ending, waits to its end step, adds NO battle_end_fade", [bp(6).how, bp(6).name], ["ending-owns", "ascension_drain"]);
  near("... and waits until the end step (en.at - 6 s)", bp(6).waitMs, (en.at - 6) * 1000, 1e-6);
  eq("battle end after the drain is over (the defeat prompt, 20 s): nothing to wait, still ending-owns (no fade restarts anything)", [bp(20).how, bp(20).waitMs], ["ending-owns", 0]);
  eq("a plain record still gets the battle_end_fade", MSa.battleEndPlan(score, { ...recD, mix: undefined }, NOW).how, "fade");
  eq("a choir-alone mix record (does not end the music) still gets the battle_end_fade", MSa.battleEndPlan(score, { ...recD, mix: { name: "choir_alone_in", at: NOW, seq: 20 } }, NOW).how, "fade");
  // late joiner / reload: the show replays (its end step stops everything at once when it is over)
  const jn = (t) => MSa.mixModeAt(score, recD, NOW + t * 1000);
  eq("joiner at 1 / 5 / 9 / 13 / 40 s: the mix replays (inFlight) and the turn mix is held", [1, 5, 9, 13, 40].map((t) => [jn(t)?.inFlight, jn(t)?.holds]), [[true, true], [true, true], [true, true], [true, true], [true, true]]);
  eq("joiner's start mode follows the last started mode step", [jn(1)?.name, jn(5)?.name, jn(8)?.name, jn(40)?.name], ["oath-muddy-in", "oath-muddy-in", "oath-muddy-deep", "oath-muddy-deep"]);
  eq("a drain mix over a record whose entry ended the music (battle_end_fade): no mix (as before)", MSa.mixModeAt(score, { ...recD, entry: { kind: "show", name: "battle_end_fade" } }, NOW + 5000), null);
  eq("the old defeat placeholders are not wired (no rule runs them)", Object.values(score.director.shows).some((r) => JSON.stringify(r).includes("defeat_")), false);
}

await new Promise((r) => setTimeout(r, 50));   // let the hook path's (failing, stand-in) setSection settle
console.log(`\nnidhogg-music-director: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
