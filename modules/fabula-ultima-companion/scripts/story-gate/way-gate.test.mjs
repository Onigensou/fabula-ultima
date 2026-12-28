// node scripts/story-gate/way-gate.test.mjs
// Ways that are not open yet: what counts as closed, what plays instead, the clock and the inn while it lasts, the GM's way out.
const { fits, liveWays, leadsTo, insteadOf, timeHeld, restHeld, earlyOffer } = await import("./way-gate-core.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const sw = (...on) => (n) => on.includes(n);

const T = (text) => [{ type: "showText", text }];
const WAYS = [{ id: "opening", while: { on: ["begun"], off: ["open"] },
  open: ["Street", "Inn", { scene: "Square", on: ["checkedIn"] }],
  say: [{ from: "Street", off: ["checkedIn"], rows: T("lodging first") }, { from: "Square", to: ["Shop"], rows: T("shop later") }, { rows: T("later") }],
  clock: { why: "Not yet.", gmWhy: "Not yet (GM).", noWeather: ["fog"] }, rest: { why: "It is morning." }, early: { button: "Open", on: ["skipped", "open"] } }];
const go = (scene) => ({ type: "changeScene", scene });
const door = (scene) => [{ type: "condition", condition: { kind: "time" }, thenRows: [{ type: "playSound" }, go(scene)], elseRows: T("closed") }];

ok(fits({}, sw()) && fits(null, sw()) && fits({ on: ["a"], off: ["b"] }, sw("a")) && !fits({ on: ["a"], off: ["b"] }, sw("a", "b")) && !fits({ on: ["a"] }, sw()), "on / off switches");
ok(liveWays(WAYS, sw()).length === 0 && liveWays(WAYS, sw("begun")).length === 1 && liveWays(WAYS, sw("begun", "open")).length === 0, "the stretch: not before, not after");
ok(liveWays(undefined, sw("begun")).length === 0 && liveWays([{ id: "x" }], sw("begun")).length === 0, "no content / no while = nothing is ever shut");

ok(JSON.stringify(leadsTo([...door("Shop"), { type: "showChoices", options: [{ rows: [go("Inn")] }, { label: "no" }] }, { type: "loop", rows: [go("Shop"), go("Mill")] }])) === '["Shop","Inn","Mill"]', "finds every Change Scene, however deep, once");
ok(leadsTo(null).length === 0 && leadsTo([null, { type: "showText" }]).length === 0, "ordinary events lead nowhere");

const b = sw("begun"), c = sw("begun", "checkedIn");
ok(insteadOf(WAYS, b, "Street", door("Inn")) === null, "the way on is free");
ok(insteadOf(WAYS, b, "Street", T("hello")) === null, "talking to somebody is free");
ok(insteadOf(WAYS, b, "Street", [go("Square")])?.rows[0].text === "lodging first", "the square before the inn: closed, with the inn line");
ok(insteadOf(WAYS, c, "Street", [go("Square")]) === null, "the square after the inn: open");
ok(insteadOf(WAYS, c, "Street", door("Shop"))?.rows[0].text === "later", "a shop: closed, falls to the last entry");
ok(insteadOf(WAYS, c, "Square", door("Shop"))?.rows[0].text === "shop later" && insteadOf(WAYS, c, "Square", door("Shop")).to === "Shop", "the entry for this exit wins over the general one");
ok(insteadOf(WAYS, sw("begun", "open"), "Street", door("Shop")) === null && insteadOf(WAYS, sw(), "Street", door("Shop")) === null, "over (or not begun): every way is free");
ok(insteadOf([{ ...WAYS[0], say: [] }], c, "Square", door("Shop"))?.rows.length === 0, "nothing to say is still closed");

const now = { day: 1, period: "morning" };
for (const op of ["watch", "sleep", "advanceBy", "advanceTo", "setTo"]) ok(timeHeld(WAYS, b, op, { target: { day: 1, period: "evening" } }, now, false) === "Not yet.", `${op}: held`);
ok(timeHeld(WAYS, b, "sleep", {}, now, true) === "Not yet (GM).", "the GM gets their own answer");
ok(timeHeld(WAYS, b, "advanceTo", { target: now }, now, true) === null, "staying where the clock is: fine");
ok(timeHeld(WAYS, b, "reset", {}, now, true) === null && timeHeld(WAYS, b, "setPaused", {}, now, true) === null, "New Game's reset and the pause are free");
ok(timeHeld(WAYS, b, "setWeather", { weather: "fog" }, now, true) !== null && timeHeld(WAYS, b, "setWeather", { weather: "rain" }, now, true) === null, "no fog by hand, other weather is free");
ok(timeHeld(WAYS, sw("begun", "open"), "sleep", {}, now, false) === null && timeHeld([], b, "sleep", {}, now, false) === null, "over / no content: the clock is free");
ok(restHeld(WAYS, b) === "It is morning." && restHeld(WAYS, sw()) === null, "no night at the inn while it lasts");
ok(earlyOffer(WAYS, b)?.on.join() === "skipped,open" && earlyOffer(WAYS, sw("begun", "open")) === null, "the GM's way out is offered only while something is shut");

console.log(fail ? `${pass} passed, ${fail} failed` : `all ${pass} passed`);
process.exit(fail ? 1 : 0);
