// Adaptive BGM step 3a: the director's show rules (score-nidhogg.js director.shows) and the Army pre-roll. Step 3b: the victory + the battle end.
//   node scripts/shared/adaptive-bgm/nidhogg-music-director.test.mjs      (from modules/fabula-ultima-companion)
// Pure: planBossShow / resolveRule with stand-in docs (no Foundry, no audio). setSection itself is not run here.
const listeners = new Map();
globalThis.Hooks = {
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
  once() {}, off() {},
  callAll(name, ...args) { for (const fn of listeners.get(name) ?? []) fn(...args); return true; },
};
globalThis.game = { user: { isGM: true }, playlists: [], scenes: { get: () => null }, modules: { get: () => null }, paused: false, time: { serverTime: 1000000 } };
globalThis.canvas = { scene: null };

const D = await import("./nidhogg-music-director.js");
const SC = await import("./score-nidhogg.js");
const { showEndT } = await import("./music-state.js");
const { NIDHOGG_SCORE: score, ARMY, ARMY_TO_LOOP_B, RETURN_TO_LOOP_A, FIRST_FALL_SHOWS } = SC;

let pass = 0, fail = 0;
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
  ok("awakening show: the crack-out is wrapped by ONE hook (nidhogg-opening / start, startedAt server time, roar beat)", /const nidhoggCrackOut = \(ctx\) => \{ try \{ Hooks\.callAll\("fu\.bossShowStart", \{ show: "nidhogg-opening", kind: "start", startedAt: game\.time\.serverTime, speed: [^\n]*beats: \{ roar: CRACK_OUT_MS \/ 1000 \+ awakeningPlan\(\)\.pierce \} \}\); \} catch \{[^\n]*\} return crackOutBare\(ctx\); \};/.test(aw) && /crackOut: nidhoggCrackOut,/.test(aw) && (aw.match(/nidhogg-opening/g) || []).length === 1);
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
  eq("crystal-choir = the choir alone (no bass, drums, orchestra, reverb)", [SC.NIDHOGG_MODES["crystal-choir"].stemDb, SC.NIDHOGG_MODES["crystal-choir"].reverbWet], [[-80, -80, 0, -80], 0]);
  eq("the knee modes = the page's ccKnee (everything but the choir at -30 dB; wet 0.1 out, 0.06 in)", [SC.NIDHOGG_MODES["crystal-choir-out"].stemDb, SC.NIDHOGG_MODES["crystal-choir-out"].reverbWet, SC.NIDHOGG_MODES["crystal-choir-in"].stemDb, SC.NIDHOGG_MODES["crystal-choir-in"].reverbWet], [[-30, -30, 0, -30], 0.1, [-30, -30, 0, -30], 0.06]);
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

await new Promise((r) => setTimeout(r, 50));   // let the hook path's (failing, stand-in) setSection settle
console.log(`\nnidhogg-music-director: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
