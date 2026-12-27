// ============================================================================
// Free the Carriage — pure-rule harness.
//
//     node scripts/conflict-event/events/free-the-carriage.test.mjs
//
// Bare Node. The Help cap, the "clock full" test and the order the tutorial cards
// come in are the rules a table would notice going wrong.
// ============================================================================

// The event file pulls in the tutorial + sim modules, which hook Foundry on load: stub just enough.
globalThis.Hooks ??= { once() {}, on() {}, off() {}, callAll() {} };
const { helpGainedInRound, helpGateReason, HELP_CAP_REASON, clockIsFull, cardForTurn, CARDS, HELP_DL, HELP_CAP_PER_ROUND, CLOCK_SECTIONS, footToScene, BOARD, LINES, linesAt, lineMessage } = await import("./free-the-carriage.js");
const { HELP_DRIVER, HELP_DL: ITEM_DL } = await import("../../../data-migrations/2026-12-24-cs001-ravenfall-battle.js");

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`}`);
};

const h = (cause, delta = 1) => ({ cause, delta });

// Help cap
eq("no help yet", helpGainedInRound([], 1), 0);
eq("round-end ticks are not help", helpGainedInRound([h("The coachman keeps working")], 1), 0);
eq("two helps in round 1", helpGainedInRound([h("help:r1:1"), h("help:r1:2")], 1), 2);
eq("help open below the cap", helpGateReason([h("help:r1:1")], 1), null);
eq("help dimmed at the cap", helpGateReason([h("help:r1:1"), h("help:r1:2")], 1), HELP_CAP_REASON);
eq("a new round reopens help", helpGateReason([h("help:r1:1"), h("help:r1:2")], 2), null);
eq("last round's help does not count", helpGainedInRound([h("help:r1:1"), h("help:r1:2")], 2), 0);
eq("r1 does not match r11", helpGainedInRound([h("help:r11:1")], 1), 0);
eq("a zero-delta entry is not a gain", helpGainedInRound([h("help:r2:1", 0)], 2), 0);
eq("cap is 2 (mockup)", HELP_CAP_PER_ROUND, 2);
eq("clock is 4 sections (mockup)", CLOCK_SECTIONS, 4);

// Clock full
eq("3/4 is not full", clockIsFull({ value: 3, sections: 4, state: "active" }), false);
eq("4/4 is full", clockIsFull({ value: 4, sections: 4, state: "active" }), true);
eq("resolved is full", clockIsFull({ value: 2, sections: 4, state: "resolved" }), true);
eq("no clock is not full", clockIsFull(null), false);

// Card order (mockup: actions, damage, defence, help, kit)
eq("first PC turn: actions", cardForTurn({ side: "party", pcTurns: 0, shown: ["objective"] }), "actions");
eq("first enemy turn: damage", cardForTurn({ side: "enemy", pcTurns: 1, shown: ["objective", "actions"] }), "damage");
eq("enemy first: damage before actions", cardForTurn({ side: "enemy", pcTurns: 0, shown: ["objective"] }), "damage");
eq("second PC turn: defence", cardForTurn({ side: "party", pcTurns: 1, shown: ["actions", "damage"] }), "defence");
eq("third PC turn: kit (help is shown at the start)", cardForTurn({ side: "party", pcTurns: 2, shown: [] }), "kit");
eq("fourth PC turn: nothing", cardForTurn({ side: "party", pcTurns: 3, shown: [] }), null);
eq("help is never a turn card", [0, 1, 2, 3, 4].map((n) => cardForTurn({ side: "party", pcTurns: n, shown: [] })).includes("help"), false);
eq("second enemy turn: nothing", cardForTurn({ side: "enemy", pcTurns: 2, shown: ["damage"] }), null);
eq("a shown card never repeats", cardForTurn({ side: "party", pcTurns: 0, shown: ["actions"] }), null);
eq("unknown side: nothing", cardForTurn({ side: null, pcTurns: 0, shown: [] }), null);

// Card text = the mockup TUT table, word for word (<em> = **)
const MOCK = {
  objective: ["Battle Objectives", ["This fight has a goal: fill the <em>Free the Carriage</em> clock.", "When the clock fills, the battle is <em>won</em>, even if enemies are still standing."]],
  actions: ["Taking a Turn", ["On your turn, pick an <em>action</em>, then a <em>target</em>.", "Attacks roll an <em>Accuracy Check</em> against the target's <em>Defense</em>."]],
  damage: ["Damage and HP", ["A hit deals damage to <em>HP</em>; at 0 HP a character is <em>down</em>.", "The appendages hit hard, so keep an eye on your HP."]],
  defence: ["Defense", ["Enemies roll against your <em>Defense</em> or <em>Magic Defense</em>.", "<em>Guard</em> halves the damage you take until your next turn."]],
  help: ["Help the Driver", ["<em>Help the Driver</em> is an Objective action: a check against <em>DL {dl}</em>.", "On a success, the clock gains <em>1 section</em>, at most 2 from Help each round."]],
  tick: ["Round End", ["The coachman keeps working: at the end of every <em>round</em>, the clock gains 1 section on its own."]],
  kit: ["Skills, Spells and Items", ["<em>Skills</em> and <em>spells</em> cost MP; <em>items</em> are shared by the party.", "Use them to stay standing until the clock fills."]],
  win: ["Clock Full", ["The carriage is free.", "You don't always have to defeat every enemy: sometimes <em>surviving</em> is the win."]],
};
const toMock = (s) => s.replace(/\*\*(.+?)\*\*/g, "<em>$1</em>");
for (const [k, [title, pages]] of Object.entries(MOCK)) {
  eq(`card "${k}" matches the mockup`, [CARDS[k][0], CARDS[k][1].map(toMock)], [title, pages.map((p) => p.replace("{dl}", String(HELP_DL)))]);
}
eq("card order keys match", Object.keys(CARDS), Object.keys(MOCK));

// The item and the card agree on the DL; the item asks the event by name
eq("item DL = card DL", ITEM_DL, HELP_DL);
eq("item rolls the DL it states", HELP_DRIVER.props.check_difficulty_level, String(HELP_DL));
eq("success row is gated on the DL", HELP_DRIVER.props.effect_table["0"].condition_formula, `TOTAL >= ${HELP_DL}`);
eq("success row calls help_driver", HELP_DRIVER.props.effect_table["0"].conflict_action, "help_driver");
eq("grant-only objective", HELP_DRIVER.flags.objectiveScope, "none");

// Board: the mockup camera maps onto the scene as it should
const r1 = (o) => ({ x: Math.round(o.x * 10) / 10, y: Math.round(o.y * 10) / 10 });
eq("camera origin -> scene 0,0", r1(footToScene({ x: BOARD.cam.x, y: BOARD.cam.y })), { x: 0, y: 0 });
eq("foe A foot in scene", r1(footToScene(BOARD.foes[0])), { x: 815.7, y: 538.6 });
eq("foe B foot in scene", r1(footToScene(BOARD.foes[1])), { x: 701.8, y: 779.5 });

// In-battle lines: the mockup's opening-lines.json T1-T3, word for word, and when they come
const MOCK_LINES = {
  T1: { who: "Coachman", text: "Buy me time! A few more pulls and she's free!" },
  T2: { who: "Coachman", text: "Lend me a shoulder if you can spare one!" },
  T3: { who: "Roland", text: "Good form! Er\u2014 keep it up!" },
};
eq("line ids", Object.keys(LINES), Object.keys(MOCK_LINES));
for (const [id, l] of Object.entries(MOCK_LINES)) { eq(id + " speaker", LINES[id].who, l.who); eq(id + " text", LINES[id].text, l.text); }
eq("T1 after the objective card", linesAt("start"), ["T1"]);
eq("T2 leads into the Help card", linesAt("before:help"), ["T2"]);
eq("no line before other cards", ["objective", "actions", "damage", "defence", "kit", "tick", "win"].flatMap((k) => linesAt("before:" + k)), []);
eq("T3 after the round-1 tick", linesAt("round1-end"), ["T3"]);
eq("a said line is not said again", linesAt("start", ["T1"]), []);
eq("speech box payload, no battler", lineMessage("T3"), { kind: "speech", speaker: "Roland", text: MOCK_LINES.T3.text });
eq("unknown id = no payload", lineMessage("T9"), null);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
