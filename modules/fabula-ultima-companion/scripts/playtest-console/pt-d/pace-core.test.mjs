// PT-D pure rules: speed factors, stop list, identity when not paced.
// Run: node <this file>
import * as P from "./pace-core.js";
import * as B from "./battle-core.js";

let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

const N = { mode: "normal", skip: false };
const X2 = { mode: "x2", skip: false };
const X4 = { mode: "x4", skip: false };
const IN = { mode: "instant", skip: false };
const SK = { mode: "normal", skip: true };

// ── identity when not paced ──
check("normal: not paced", !P.isPaced(N) && !P.isPaced({}) && !P.isPaced(undefined));
for (const ms of [0, 1, 380, 800, 1000, 120000, -5, NaN, "800", undefined, null]) {
  check(`normal: scaleMs(${String(ms)}) is the same value`, Object.is(P.scaleMs(ms, N), ms));
}
{
  const t = { speed: 28, pace: "slow" };
  const r = P.lineTyping(t, N);
  check("normal: lineTyping keeps speed + pace", r.speed === 28 && r.pace === "slow" && r.instant === false);
  check("normal: holdMs null", P.holdMs(N) === null);
  const d = { durationMs: 800, effect: "fadeOut" };
  check("normal: clientData returns the SAME object", P.clientData("screen.effect", d, N) === d);
}
check("unknown mode → normal", P.normalizeMode("x9") === "normal" && P.factorOf({ mode: "bogus" }) === 1);

// ── factors ──
check("factors 1/2/4/8, skip 8", P.factorOf(N) === 1 && P.factorOf(X2) === 2 && P.factorOf(X4) === 4 && P.factorOf(IN) === 8 && P.factorOf(SK) === 8);
check("x4 scales 1000 → 250", P.scaleMs(1000, X4) === 250);
check("x2 scales 800 → 400", P.scaleMs(800, X2) === 400);
check("instant scales 120000 → 15000", P.scaleMs(120000, IN) === 15000);
check("floor: 100 at 8x → 30 (MIN_WAIT_MS)", P.scaleMs(100, IN) === 30);
check("floor never lengthens: 10 at 8x stays 10", P.scaleMs(10, IN) === 10);
check("0 and junk unchanged when paced", P.scaleMs(0, X4) === 0 && Number.isNaN(P.scaleMs(NaN, X4)) && P.scaleMs(-1, X4) === -1);

// ── text ──
{
  const a = P.lineTyping({ speed: 28, pace: null }, X4);
  check("x4: 28 cps → 112, not instant", a.speed === 112 && a.pace === null && a.instant === false);
  const b = P.lineTyping({ speed: 28, pace: "slow" }, X2);
  check("x2: slow line → plain 56 cps", b.speed === 56 && b.pace === null);
  check("instant: instant", P.lineTyping({ speed: 28 }, IN).instant === true);
  check("skip: instant", P.lineTyping({ speed: 28 }, SK).instant === true);
  check("missing speed → 28 base", P.lineTyping({}, X2).speed === 56);
  check("holds: x2 800, x4 400, instant 450, skip 120", P.holdMs(X2) === 800 && P.holdMs(X4) === 400 && P.holdMs(IN) === 450 && P.holdMs(SK) === P.SKIP_HOLD_MS);
}

// ── client effects ──
{
  const pan = { mode: "token", durationMs: 2000, name: "Mary" };
  const out = P.clientData("camera.pan", pan, X4);
  check("camera.pan x4: copy with 500 ms", out !== pan && out.durationMs === 500 && out.name === "Mary" && pan.durationMs === 2000);
  const fade = { playlistId: "p", soundId: "s", ms: 1000 };
  check("bgm.fade x2: ms 500", P.clientData("bgm.fade", fade, X2).ms === 500 && fade.ms === 1000);
  const snd = { src: "a.ogg", volume: 0.6 };
  check("sound.play untouched (same object)", P.clientData("sound.play", snd, X4) === snd);
  const jump = { durationMs: 900 };
  check("jump.hop untouched (not pure presentation)", P.clientData("jump.hop", jump, X4) === jump);
  const noDur = { effect: "flash" };
  check("screen.effect with no duration: same object", P.clientData("screen.effect", noDur, X4) === noDur);
}

// ── stop list ──
for (const t of ["showChoices", "confirm", "pauseForGM", "runCheck", "runContest", "pickMembers", "offerItem", "nameInput", "questOffer", "cardDuel", "startMinigame", "showTutorial"]) {
  check(`stop: ${t} is input`, P.stopKind(t) === "input");
}
for (const t of ["startBattle", "changeScene", "timeSleep", "playCredits"]) check(`stop: ${t} is transition`, P.stopKind(t) === "transition");
for (const t of ["showText", "floatingText"]) check(`text: ${t}`, P.stopKind(t) === "text");
for (const t of ["wait", "setSwitch", "setVariable", "cameraPan", "screenEffect", "playBGM", "moveToken", "timePass", "questGive", "invAddEvidence", undefined]) {
  check(`runs through: ${t}`, P.stopKind(t) === null);
}
check("no row is both input and transition", !P.INPUT_ROWS.some((t) => P.TRANSITION_ROWS.includes(t)));

// ── records ──
{
  const r = P.newRecord({ sourceId: "abc", name: "Mary's welcome" });
  check("empty record → no log line", P.summarize(r) === null);
  P.noteMode(r, X4); P.noteMode(r, X4); P.noteMode(r, SK); P.noteMode(r, N);
  r.lines = 7; r.skipped = 3; r.rows = 12; r.stops.push("Show Choices", "Pause for GM");
  const s = P.summarize(r);
  check("summary names modes, counts and stops", s === "Mary's welcome: 4x + skip dialogue — 7 lines auto-advanced; 3 skipped; 12 rows at speed; stopped at Show Choices, Pause for GM", s);
}

// ── battle-core ──
{
  check("force: no director", B.forceBlocked(null) === "No battle is running.");
  const live = { state: "TURN_START", ctx: {}, dCombat: { started: true, ended: false } };
  check("force: live battle ok", B.forceBlocked(live) === null);
  check("force: ending refused", B.forceBlocked({ ...live, state: "BATTLE_ENDING" }) !== null && B.forceBlocked({ ...live, ctx: { endOfCombat: true } }) !== null && B.forceBlocked({ ...live, dCombat: { started: true, ended: true } }) !== null);
  check("force: prompt open refused", B.forceBlocked({ ...live, ctx: { battleEndPromptOpen: true } }) !== null);
  check("force: stopped refused", B.forceBlocked({ ...live, _stopped: true }) !== null && B.forceBlocked({ ...live, state: "STOPPED" }) !== null);
  const hist = [{ id: "c", label: "Round 2", round: 2 }, { id: "b", label: "Round 1", round: 1 }, { id: "a", label: "Battle Start", round: 0 }];
  const p = B.pickRestartPoint(hist);
  check("restart: picks round 0", p.entry.id === "a" && p.isStart);
  const q = B.pickRestartPoint(hist.slice(0, 2));
  check("restart: start rolled off → oldest, flagged", q.entry.id === "b" && !q.isStart);
  check("restart: none", B.pickRestartPoint([]) === null && B.pickRestartPoint(null) === null);
  const d = { state: "TURN_START", payload: { meta: { source: "event-start-battle" } }, dCombat: { started: true, round: 3, combatants: [
    { side: "party", isDefeatedLive: () => false }, { side: "party", isDefeatedLive: () => true },
    { side: "enemy", actorDoc: { name: "Wolf" }, isDefeatedLive: () => false }, { side: "enemy", actorDoc: { name: "Wolf" }, isDefeatedLive: () => true } ] } };
  const info = B.describeBattle(d);
  check("describe battle", info.round === 3 && info.party === "1/2" && info.enemies === "1/2" && info.enemyNames.join() === "Wolf" && info.source === "event-start-battle", JSON.stringify(info));
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
