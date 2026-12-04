// ============================================================================
// DirectorCombat: follow-up turns (Army of the Damned phase 3, step A).
//
//     node scripts/battle-director/director-combat-followup.test.mjs
// ============================================================================

globalThis.Hooks = { on() {}, once() {}, callAll() {}, off() {} };
globalThis.canvas = { scene: null, tokens: { placeables: [] } };
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.CONFIG = {};
globalThis.foundry = { utils: { randomID: () => "test-" + Math.random().toString(36).slice(2) } };
globalThis.game = {
  user: { isGM: true }, combat: null, items: [],
  scenes: { contents: [], current: null },
  modules: { get: () => ({ api: {} }) },
  settings: { get: () => null, set: () => {} },
};

const { DirectorCombat, DirectorCombatant } = await import("./director-combat.js");

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`}`);
};


function combatant(id, side, { turns = 1, statuses = [], pin = null, hp = 10 } = {}) {
  const c = Object.create(DirectorCombatant.prototype);
  const actor = { appliedEffects: statuses.map((n) => ({ name: n })), system: { props: { activation: turns, current_hp: hp } } };
  const tokenDoc = { actor, getFlag: (_ns, k) => (k === "turnsPerRound" && pin !== null ? pin : undefined) };
  Object.assign(c, {
    id, name: id, side, actorUuid: `Actor.${id}`, tokenUuid: `Token.${id}`,
    actorDoc: actor, tokenDoc,
    turnsPerRound: pin ?? turns, turnsRemaining: pin ?? turns, flags: {}, phaseLock: null, turnPriority: null, followUp: null,
  });
  c.isDefeatedLive = () => !!c.defeated;
  return c;
}
function combat(units, { firstSide = "party" } = {}) {
  const dc = new DirectorCombat({ scene: { id: "S", name: "S" } });
  dc.engagement = "normal";
  dc.firstSide = firstSide;
  for (const u of units) dc.combatants.push(u);
  dc.start();
  dc.round = 1;
  return dc;
}
// One turn like TURN_START + TURN_END: honour a pinned id, else pick from the side.
function takeTurn(dc, hook = null) {
  let c = dc.currentCombatantId ? dc.findById(dc.currentCombatantId) : null;
  if (!c) {
    let pool = dc.eligibleOnSide(dc.currentSide);
    if (!pool.length) {
      const other = dc._otherSide(dc.currentSide);
      if (dc.eligibleOnSide(other).length) { dc.currentSide = other; pool = dc.eligibleOnSide(other); }
    }
    if (!pool.length) return null;
    c = pool[0];
    dc.currentCombatantId = c.id;
  }
  dc.lockPhase(c);
  if (hook) hook(c);
  dc.nextTurn();
  return c.name;
}
function playRound(dc, hook) {
  const seq = [];
  for (let g = 0; g < 50; g++) {
    const n = takeTurn(dc, hook);
    if (!n) break;
    seq.push(n);
    if (dc.pendingRoundWrap) break;
  }
  return seq;
}
const names = (dc) => dc.combatants.filter((c) => c.name.startsWith("F"));
const party4 = () => ["P1", "P2", "P3", "P4"].map((n) => combatant(n, "party"));
function setup(nFrag, { first = "enemy", bossStatuses = [], bossTurns = 4, hps = [] } = {}) {
  const boss = combatant("D", "enemy", { turns: bossTurns, statuses: bossStatuses });
  const fs = Array.from({ length: nFrag }, (_, i) => combatant(`F${i + 1}`, "enemy", { pin: 0, hp: hps[i] ?? (i + 1) }));
  const dc = combat([...party4(), boss, ...fs], { firstSide: first });
  const tier = dc.speedTierOf(boss);
  for (const f of fs) if (!f.followUp) dc.grantFollowUpTurn(f, { leaderId: "D" });
  return { dc, boss, fs, tier };
}

// 1. Main case.
eq("1a enemy first, 4 fragments", playRound(setup(4).dc),
  ["D","F1","P1","D","F2","P2","D","F3","P3","D","F4","P4"]);
eq("1b party first, 4 fragments", playRound(setup(4, { first: "party" }).dc),
  ["P1","D","F1","P2","D","F2","P3","D","F3","P4","D","F4"]);
// 2. Five and two fragments.
eq("2a 5 fragments, enemy first", playRound(setup(5).dc),
  ["D","F1","P1","D","F2","P2","D","F3","P3","D","F4","P4","F5"]);
eq("2b 5 fragments, party first", playRound(setup(5, { first: "party" }).dc),
  ["P1","D","F1","P2","D","F2","P3","D","F3","P4","D","F4","F5"]);
eq("2c 2 fragments", playRound(setup(2).dc),
  ["D","F1","P1","D","F2","P2","D","P3","D","P4"]);
// 3. Leader Delayed (party Normal).
{
  const { dc } = setup(4, { bossStatuses: ["Delay"] });
  eq("3 leader Delayed", playRound(dc), ["P1","P2","P3","P4","D","F1","D","F2","D","F3","D","F4"]);
}
// 4. Leader Quickened, then with a 5th follower in the Normal tier.
eq("4a leader Quickened", playRound(setup(4, { bossStatuses: ["Quicken"] }).dc),
  ["D","F1","D","F2","D","F3","D","F4","P1","P2","P3","P4"]);
eq("4b Quickened + 5th follower", playRound(setup(5, { bossStatuses: ["Quicken"] }).dc),
  ["D","F1","D","F2","D","F3","D","F4","P1","F5","P2","P3","P4"]);
// 5. Leader loses a turn (Stop: 3 left, 4 fragments).
{
  const { dc, boss } = setup(4);
  boss.turnsRemaining = 3;
  eq("5 leader loses a turn", playRound(dc), ["D","F1","P1","D","F2","P2","D","F3","P3","F4","P4"]);
}
// 6. Follower destroyed before its ride: next-lowest rides; none left, no rider.
{
  const { dc, fs } = setup(4);
  const seq = playRound(dc, (c) => { if (c.name === "P1") fs[1].defeated = true; });
  eq("6a destroyed follower skipped", seq, ["D","F1","P1","D","F3","P2","D","F4","P3","D","P4"]);
}
{
  const { dc, fs } = setup(2);
  const seq = playRound(dc, (c) => { if (c.name === "D" && !dc._k) { dc._k = 1; fs[0].defeated = true; fs[1].defeated = true; } });
  eq("6b none left, no rider", seq, ["D","P1","D","P2","D","P3","D","P4"]);
}
// 7. Leader defeated mid-round: revoke first, then no rider, round wraps.
{
  const { dc, boss, fs } = setup(4);
  const seq = [];
  seq.push(takeTurn(dc)); // D (rider F1 pinned)
  seq.push(takeTurn(dc)); // F1
  seq.push(takeTurn(dc, () => {   // P1 kills D; revoke runs first
    boss.defeated = true;
    eq("7a revokeFollowUps counts every stamped follower (incl. the one that already rode)", dc.revokeFollowUps("D"), 4);
  }));
  eq("7b nothing rides, followers cleared", [fs.map((f) => f.turnsRemaining), fs.map((f) => f.followUp)], [[0,0,0,0],[null,null,null,null]]);
  for (let g = 0; g < 10 && !dc.pendingRoundWrap; g++) { const n = takeTurn(dc); if (!n) break; seq.push(n); }
  eq("7c rest of round has party only", seq, ["D","F1","P1","P2","P3","P4"]);
  eq("7d round wrapped", dc.pendingRoundWrap, true);
}
{
  // Leader defeated on its own turn, no revoke: followers are ordinary again.
  const { dc, boss } = setup(2);
  const seq = playRound(dc, (c) => { if (c.name === "D" && !dc._k) { dc._k = 1; boss.defeated = true; } });
  eq("7e leader dies on its turn: followers become ordinary", seq.filter((n) => n !== "P1" && n !== "P2" && n !== "P3" && n !== "P4"), ["D","F1","F2"]);
}
// 8. Forced-next wins; skipped follower plays later as an ordinary turn.
{
  const { dc } = setup(4);
  const extra = combatant("X", "enemy", { pin: 0 });
  dc.combatants.push(extra); extra.turnsRemaining = 1;
  let forced = false;
  const seq = playRound(dc, (c) => { if (c.name === "D" && !forced) { forced = true; dc.forceNextTurn("X"); } });
  eq("8 forced-next wins, no rider that time", seq.slice(0, 4), ["D","X","P1","D"]);
  eq("8b skipped follower still plays later", seq.includes("F1"), true);
}
// 9. Lowest HP first, tie = roster order.
{
  const { dc } = setup(4, { hps: [9, 3, 3, 7] });
  eq("9a lowest HP rides first, tie by roster", playRound(dc).filter((n) => n.startsWith("F")), ["F2","F3","F4","F1"]);
}
// 10. No premature wrap while the leader holds turns (Delayed leader, party exhausted).
{
  const { dc } = setup(4, { bossStatuses: ["Delay"] });
  for (let i = 0; i < 4; i++) takeTurn(dc);
  eq("10 party done, leader still has 4 turns: no wrap, phase held", [dc.pendingRoundWrap, dc.currentPhaseTier(), dc.eligibleOnSide("enemy").map((c) => c.name)], [false, dc.speedTierOf(dc.findById("D")), ["D"]]);
}
// 11. Stale stamp inert; leader spent makes follower ordinary; guards.
{
  const { dc, fs } = setup(2);
  dc.round = 2;
  eq("11a stale stamp: not a held follower", dc._isHeldFollower(fs[0]), false);
  eq("11b stale stamp: no leader", dc._followUpLeader(fs[0]), null);
  dc.round = 1;
  eq("11c held while leader has turns", dc._isHeldFollower(fs[0]), true);
  dc.findById("D").turnsRemaining = 0;
  eq("11d leader spent: ordinary", [dc._isHeldFollower(fs[0]), dc.eligibleOnSide("enemy").map((c) => c.name)], [false, ["F1","F2"]]);
  const f = combatant("Z", "enemy", { pin: 0 });
  f.defeated = true;
  eq("11e grant on defeated refused", [dc.grantFollowUpTurn(f, { leaderId: "D" }), f.turnsRemaining, f.followUp], [false, 0, null]);
  eq("11f grant without leader refused", dc.grantFollowUpTurn(fs[0], {}), false);
  // next round: reset gives fragments 0 turns again, stale stamp harmless
  dc.pendingRoundWrap = true; dc.beginPendingRound();
  eq("11g round reset: followers back to 0 turns", fs.map((f) => f.turnsRemaining), [0, 0]);
}
// 12. Persistence round-trip.
{
  const { fs, dc } = setup(1);
  const sc = JSON.parse(JSON.stringify({ followUp: fs[0].followUp ?? null }));
  const restored = (sc.followUp && typeof sc.followUp === "object") ? sc.followUp : null;
  eq("12a JSON round-trip keeps followUp", restored, { round: 1, leaderId: "D" });
  fs[0].followUp = restored;
  eq("12b restored stamp still holds", dc._isHeldFollower(fs[0]), true);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./persistence.js", import.meta.url), "utf8");
  eq("12c persistence saves + restores followUp (source check; persistence needs Foundry)",
    [/followUp: c\.followUp \?\? null/.test(src), /combatant\.followUp = /.test(src)], [true, true]);
}

// ── Fix pass 3: the pinned rider is re-validated at TURN_START ──────────────
// Full loop: TURN_START (revalidate, then pick) → act → TURN_END (nextTurn pins)
// → turn_end window (`win`, may kill / remove). "WRAP" = TURN_START routed to ROUND_END.
function turnStart(dc, log) {
  const fu = dc.revalidateFollowUpPin();
  if (log) log.push(fu);
  if (fu.wrappedRound) return "WRAP";
  let c = dc.currentCombatantId ? dc.findById(dc.currentCombatantId) : null;
  if (!c) {
    let pool = dc.eligibleOnSide(dc.currentSide);
    if (!pool.length) {
      const other = dc._otherSide(dc.currentSide);
      if (dc.eligibleOnSide(other).length) { dc.currentSide = other; pool = dc.eligibleOnSide(other); }
    }
    if (!pool.length) return null;
    c = pool[0];
    dc.currentCombatantId = c.id;
  }
  return c;
}
function playRoundRV(dc, win = null, log = null) {
  const seq = [];
  for (let g = 0; g < 50; g++) {
    const c = turnStart(dc, log);
    if (c === "WRAP") { seq.push("WRAP"); break; }
    if (!c) break;
    seq.push(c.name);
    dc.lockPhase(c);
    dc.nextTurn();
    if (dc.pendingRoundWrap) break;
    if (win) win(c, g);
  }
  return seq;
}
const firstD = (fn) => { let done = false; return (c) => { if (c.name === "D" && !done) { done = true; fn(); } }; };

// 13. Rider killed after the pin.
{
  const { dc, fs } = setup(4);
  const log = [];
  const seq = playRoundRV(dc, firstD(() => { fs[0].defeated = true; }), log);
  eq("13a rider killed in the window: next-lowest rides", seq, ["D","F2","P1","D","F3","P2","D","F4","P3","D","P4"]);
  eq("13b revalidate reported the swap", [log[1].status, log[1].riderId, log[1].reasons], ["repinned", "F2", ["F1 defeated"]]);
}
{
  const { dc, fs } = setup(2);
  const log = [];
  const seq = playRoundRV(dc, firstD(() => { fs[0].defeated = true; fs[1].defeated = true; }), log);
  eq("13c every rider killed: party acts next, no D-D", seq, ["D","P1","D","P2","D","P3","D","P4"]);
  eq("13d unpinned, side = party", [log[1].status, log[1].currentSide, log[1].wrappedRound], ["unpinned", "party", false]);
}
{
  // Rider lost its turn (Stop) in the window: next follower rides.
  const { dc, fs } = setup(2);
  const seq = playRoundRV(dc, firstD(() => { fs[0].turnsRemaining = 0; }));
  eq("13e rider loses its turn: next rides", seq.slice(0, 3), ["D","F2","P1"]);
}
// 14. Rider removed after the pin (each removal path).
{
  const { dc } = setup(4);
  let after = null;
  const seq = playRoundRV(dc, firstD(() => { dc.removeCombatant("F1"); after = [dc.currentCombatantId, dc.currentSide]; }));
  eq("14a removeCombatant: next follower pinned at once", after, ["F2", "enemy"]);
  eq("14b removeCombatant: order", seq, ["D","F2","P1","D","F3","P2","D","F4","P3","D","P4"]);
}
{
  const { dc } = setup(1);
  let after = null;
  const seq = playRoundRV(dc, firstD(() => { dc.removeCombatant("F1"); after = [dc.currentCombatantId, dc.currentSide]; }));
  eq("14c removeCombatant, none left: pin cleared, side = party", after, [null, "party"]);
  eq("14d removeCombatant, none left: party acts next", seq, ["D","P1","D","P2","D","P3","D","P4"]);
}
{
  const { dc } = setup(1);
  const seq = playRoundRV(dc, firstD(() => { dc.removeCombatantById("F1"); }));
  eq("14e removeCombatantById (live API path): party acts next", seq, ["D","P1","D","P2","D","P3","D","P4"]);
}
{
  const { dc } = setup(2);
  for (const c of dc.combatants) c.tokenId = c.id;
  let gone = new Set();
  dc.scene.tokens = { get: (id) => (gone.has(id) ? null : {}) };
  const seq = playRoundRV(dc, firstD(() => { gone.add("F1"); dc.pruneStaleCombatants(); }));
  eq("14f pruneStaleCombatants (token deleted): next follower rides", seq.slice(0, 3), ["D","F2","P1"]);
}
// 15. Leader defeated after the pin: no rider turn, the pin drops so TURN_START's boss beat runs.
{
  const { dc, boss } = setup(4);
  const seq = [];
  let c = turnStart(dc); seq.push(c.name); dc.lockPhase(c); dc.nextTurn();   // D, F1 pinned
  eq("15a rider pinned", dc.currentCombatantId, "F1");
  boss.defeated = true;                                                      // window kills D
  const fu = dc.revalidateFollowUpPin();
  eq("15b leader defeated: unpinned, nothing current (boss beat guard opens), party next",
    [fu.status, fu.reasons, dc.currentCombatantId, dc.currentSide], ["unpinned", ["leader defeated"], null, "party"]);
  eq("15c pin consumed", "pin" in dc.findById("F1").followUp, false);
}
{
  // Leader removed from the roster after the pin: same.
  const { dc } = setup(2);
  const seq = playRoundRV(dc, firstD(() => { dc.removeCombatant("D"); }));
  eq("15d leader removed: no rider, party next", seq.slice(0, 2), ["D","P1"]);
}
// 16. Other side exhausted: the leader legitimately continues; wrap when nobody is left.
{
  const { dc, fs } = setup(1, { bossTurns: 2 });
  for (const p of dc.combatants.filter((c) => c.side === "party")) p.turnsRemaining = 0;
  const seq = playRoundRV(dc, firstD(() => { fs[0].defeated = true; }));
  eq("16a party exhausted, rider killed: D goes again", seq, ["D","D"]);
}
{
  const { dc, fs } = setup(1, { bossTurns: 1 });
  for (const p of dc.combatants.filter((c) => c.side === "party")) p.turnsRemaining = 0;
  const seq = playRoundRV(dc, firstD(() => { fs[0].defeated = true; }));
  eq("16b nobody left: TURN_START routes to ROUND_END", [seq, dc.pendingRoundWrap, dc.ended], [["D","WRAP"], true, false]);
}
{
  const { dc } = setup(1, { bossTurns: 1 });
  for (const p of dc.combatants.filter((c) => c.side === "party")) p.turnsRemaining = 0;
  const seq = playRoundRV(dc, firstD(() => { dc.removeCombatant("F1"); }));
  eq("16c removal wraps the round: TURN_START routes to ROUND_END", [seq, dc.pendingRoundWrap, dc._followUpWrapPending], [["D","WRAP"], true, false]);
  dc.beginPendingRound();
  eq("16d next round starts normally", dc.revalidateFollowUpPin().status, "none");
}
// 17. Forced-next pins are untouched.
{
  const { dc, boss } = setup(4);
  const x = combatant("X", "enemy", { pin: 0 });
  dc.combatants.push(x); x.turnsRemaining = 1;
  let c = turnStart(dc); dc.lockPhase(c); dc.forceNextTurn("X"); dc.nextTurn();
  boss.defeated = true;
  const fu = dc.revalidateFollowUpPin();
  eq("17a forced pin + leader defeated: untouched", [fu.status, dc.currentCombatantId, dc.currentSide], ["none", "X", "enemy"]);
}
{
  // Forced pin on a FOLLOWER (stamped) whose leader then falls: still untouched.
  const { dc, boss } = setup(4);
  let c = turnStart(dc); dc.lockPhase(c); dc.forceNextTurn("F3"); dc.nextTurn();
  boss.defeated = true;
  const fu = dc.revalidateFollowUpPin();
  eq("17b forced pin on a follower: untouched", [fu.status, dc.currentCombatantId], ["none", "F3"]);
  dc.removeCombatant("F3");
  eq("17c removing a forced pin: old behaviour (id cleared, side kept)", [dc.currentCombatantId, dc.currentSide], [null, "enemy"]);
}
// 18. A fight with no followUp stamps is untouched.
{
  const mk = () => combat([...party4(), combatant("D", "enemy", { turns: 4 }), combatant("E", "enemy", { turns: 1 })], { firstSide: "enemy" });
  const log = [];
  const a = playRound(mk());
  const b = playRoundRV(mk(), null, log);
  eq("18a same order with and without revalidate", b, a);
  eq("18b revalidate always 'none'", [...new Set(log.map((r) => r.status))], ["none"]);
  const dc = mk();
  let c = turnStart(dc); dc.lockPhase(c); dc.nextTurn();     // D acted; picker leaves current null
  c = turnStart(dc); eq("18c picker unaffected", [c.name, dc.currentSide], ["P1", "party"]);
  dc.removeCombatant("P1");
  eq("18d removing the current (no stamps): old behaviour", [dc.currentCombatantId, dc.currentSide], [null, "party"]);
}
// 19. Pin persistence + hygiene.
{
  const { dc, fs } = setup(2);
  let c = turnStart(dc); dc.lockPhase(c); dc.nextTurn();
  const saved = JSON.parse(JSON.stringify(fs[0].followUp));
  eq("19a pin rides on the saved stamp", saved, { round: 1, leaderId: "D", pin: { fromSide: "enemy" } });
  fs[0].followUp = saved;                                   // as persistence restores it
  fs[0].defeated = true;
  eq("19b restored pin still re-validated", [dc.revalidateFollowUpPin().riderId, dc.currentCombatantId], ["F2", "F2"]);
  eq("19c no pin left after TURN_START", fs.map((f) => "pin" in f.followUp), [false, false]);
  fs[1].followUp.pin = { fromSide: "enemy" };               // a caller that skipped TURN_START
  dc.nextTurn();
  eq("19d nextTurn drops a leftover pin", "pin" in fs[1].followUp, false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
