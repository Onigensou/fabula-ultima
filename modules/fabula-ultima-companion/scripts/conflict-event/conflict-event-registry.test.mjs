// ============================================================================
// Conflict Event System — registry regression harness.
//
//     node scripts/conflict-event/conflict-event-registry.test.mjs
//
// Runs in bare Node: no Foundry, no browser, no game world. That is only
// possible because conflict-event-registry.js is pure, and keeping this
// runnable is the reason to keep it pure. Exits non-zero on failure.
//
// The load-bearing assertions are the rejection ones. Every rejected case here
// is a bug that would otherwise be SILENT at a live table: a misspelled
// handler that never fires, a duplicate id that shadows a real event, an
// event that overrides `none` and turns every standard conflict into a
// hazard. The registry is the only place these can be caught cheaply.
// ============================================================================

import {
  NONE_ID,
  EVENT_HANDLERS,
  registerConflictEvent,
  getConflictEvent,
  hasConflictEvent,
  listConflictEvents,
  clearConflictEvents,
  normalizeRuling,
  DEFAULT_RULING_COLOR,
  normalizeModifiers,
  statusModifierOf,
} from "./conflict-event-registry.js";

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${label}${ok ? "" : `\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`}`);
};

// Registration failures are EXPECTED in most cases below, so swallow the
// console noise and let the assertions speak.
const quiet = { warn: () => {} };
const noop = () => {};

// ── Happy path ──────────────────────────────────────────────────────────────

clearConflictEvents();
eq("registers a well-formed event",
  registerConflictEvent({ id: "storm", label: "Lightning Storm", onConflictStart: noop }, quiet), true);
eq("getConflictEvent returns it", getConflictEvent("storm")?.id, "storm");
eq("hasConflictEvent true", hasConflictEvent("storm"), true);
eq("label is kept", getConflictEvent("storm")?.label, "Lightning Storm");
eq("id is trimmed", (registerConflictEvent({ id: "  spaced  ", onRoundStart: noop }, quiet),
  hasConflictEvent("spaced")), true);
eq("unimplemented handlers normalise to null", getConflictEvent("storm")?.onRoundStart, null);

// A partial event is legal — an event implements only the beats it needs.
clearConflictEvents();
eq("ledger-only event is legal",
  registerConflictEvent({ id: "ledger-only", onLedgerEvent: noop }, quiet), true);

// ── `none` is reserved ──────────────────────────────────────────────────────
// If an event could claim "none", selecting "no additional rules" would
// silently arm a hazard on every standard conflict in the world.

clearConflictEvents();
eq("cannot register the reserved none id",
  registerConflictEvent({ id: NONE_ID, onConflictStart: noop }, quiet), false);
eq("none never resolves to an event", getConflictEvent(NONE_ID), null);
eq("blank never resolves to an event", getConflictEvent(""), null);
eq("undefined never resolves to an event", getConflictEvent(undefined), null);
eq("unknown id resolves to null", getConflictEvent("no-such-event"), null);

// ── Malformed registrations ─────────────────────────────────────────────────

clearConflictEvents();
eq("rejects a missing id", registerConflictEvent({ onConflictStart: noop }, quiet), false);
eq("rejects a blank id", registerConflictEvent({ id: "   ", onConflictStart: noop }, quiet), false);
eq("rejects a non-object", registerConflictEvent(null, quiet), false);
eq("rejects an event with no handlers at all",
  registerConflictEvent({ id: "inert", label: "Inert" }, quiet), false);
eq("rejects a non-function handler",
  registerConflictEvent({ id: "bad-handler", onConflictStart: "yes please" }, quiet), false);
eq("a rejected event is not registered", hasConflictEvent("bad-handler"), false);

// A typo'd handler is the nastiest silent failure: the event registers, the
// developer sees no error, and the rule simply never fires. It must not count
// as a handler — so an event with ONLY a typo'd handler is rejected outright.
clearConflictEvents();
eq("a typo'd handler does not count as a handler",
  registerConflictEvent({ id: "typo", onRoundStarts: noop }, quiet), false);

// ── Duplicates ──────────────────────────────────────────────────────────────
// First registration wins, so a stray second copy can never shadow the real
// event with a stub.

clearConflictEvents();
registerConflictEvent({ id: "dupe", label: "First", onConflictStart: noop }, quiet);
eq("duplicate id is rejected",
  registerConflictEvent({ id: "dupe", label: "Second", onConflictStart: noop }, quiet), false);
eq("the FIRST registration survives", getConflictEvent("dupe")?.label, "First");

// ── Dropdown choices ────────────────────────────────────────────────────────

clearConflictEvents();
registerConflictEvent({ id: "zulu", label: "Zulu", onConflictStart: noop }, quiet);
registerConflictEvent({ id: "alpha", label: "Alpha", onConflictStart: noop }, quiet);
const choices = listConflictEvents();
eq("none is always the first choice", choices[0].id, NONE_ID);
eq("the rest are sorted by label", choices.slice(1).map((c) => c.id), ["alpha", "zulu"]);
eq("an empty registry still offers none", (clearConflictEvents(), listConflictEvents().map((c) => c.id)), [NONE_ID]);

// ── Contract shape ──────────────────────────────────────────────────────────
// The runtime dispatches by iterating EVENT_HANDLERS. If a handler is added
// here without a dispatch site (or vice versa) the two drift silently, so the
// list is pinned.
//
// This pin has now earned itself twice over. Adding a handler means editing
// THREE places — this list, the frozen object registerConflictEvent builds, and
// LIFECYCLE_HANDLERS in the runtime — and missing the second one registers the
// event with only a console warning to show for it. That is exactly how
// onTurnStart came back "registered" but absent from the event object during
// the 2026-08-18 build; live-testing caught it, this pin would have caught it
// sooner. Update it deliberately, never reflexively.

eq("handler list is pinned", [...EVENT_HANDLERS],
  ["prepareLayout", "onConflictStart", "onRoundStart", "onTurnStart", "onRoundEnd", "onRoundEndHeld", "onObjectDestroyed", "onLedgerEvent", "onConflictEnd"]);

// The drift this pin exists to catch: a name in the list that registerConflictEvent
// forgets to copy onto the frozen event. Register an event implementing EVERY
// handler and assert all of them survive registration.
const allHandlers = Object.fromEntries(EVENT_HANDLERS.map((k) => [k, noop]));
clearConflictEvents();
registerConflictEvent({ id: "every-handler", label: "Every", ...allHandlers }, quiet);
eq("every pinned handler survives registration",
  EVENT_HANDLERS.filter((k) => typeof getConflictEvent("every-handler")?.[k] === "function"),
  [...EVENT_HANDLERS]);
clearConflictEvents();

// A registered event is frozen: a buggy sub-script must not be able to mutate
// another event's handlers at runtime.
clearConflictEvents();
registerConflictEvent({ id: "frozen", onConflictStart: noop }, quiet);
const ev = getConflictEvent("frozen");
try { ev.onConflictStart = () => "hijacked"; } catch { /* strict-mode throw is fine too */ }
eq("registered events are frozen", ev.onConflictStart, noop);

// ── Descriptive keys survive registration ───────────────────────────────────
// `objectives` was accepted by the typo guard but left off the frozen event, so
// objectives.js always read nothing. Pin every descriptive key that is copied.

clearConflictEvents();
registerConflictEvent({ id: "with-objectives", onConflictStart: noop, objectives: ["sabotage"] }, quiet);
eq("objectives survive registration", getConflictEvent("with-objectives")?.objectives, ["sabotage"]);
eq("no objectives → null", (registerConflictEvent({ id: "plain", onConflictStart: noop }, quiet),
  getConflictEvent("plain")?.objectives), null);
// objectiveGate (Free the Carriage's Help cap) was dropped the same way: live, Help the
// Driver never dimmed (lane HV, 12-27).
const gate = () => "closed";
registerConflictEvent({ id: "with-gate", onConflictStart: noop, objectiveGate: gate }, quiet);
eq("objectiveGate survives registration", getConflictEvent("with-gate")?.objectiveGate, gate);
eq("objectiveGate is no typo", (() => { let warned = false;
  registerConflictEvent({ id: "gate-quiet", onConflictStart: noop, objectiveGate: gate }, { warn: () => { warned = true; } }); return warned; })(), false);
eq("no objectiveGate → null", getConflictEvent("plain")?.objectiveGate, null);
eq("a non-function objectiveGate → null", (registerConflictEvent({ id: "gate-bad", onConflictStart: noop, objectiveGate: "yes" }, quiet),
  getConflictEvent("gate-bad")?.objectiveGate), null);

// ── ruling (the Conflict Event panel) ───────────────────────────────────────

const page = (text, image = "a.jpg") => ({ image, text });
clearConflictEvents();
registerConflictEvent({ id: "ruled", onConflictStart: noop,
  ruling: { color: "#6a3cc4", line: "One line.", pages: [page("First."), page("Second.")] } }, quiet);
const ruled = getConflictEvent("ruled")?.ruling;
eq("ruling survives registration", ruled?.pages?.map((p) => p.text), ["First.", "Second."]);
eq("ruling keeps its colour and line", [ruled?.color, ruled?.line], ["#6a3cc4", "One line."]);
eq("an event with no ruling has none (no emblem)", getConflictEvent("plain")?.ruling ?? null, null);

eq("a ruling with no colour gets the default red",
  normalizeRuling({ pages: [page("x")] }, quiet).color, DEFAULT_RULING_COLOR);
eq("a bad colour gets the default red",
  normalizeRuling({ color: "violet", pages: [page("x")] }, quiet).color, DEFAULT_RULING_COLOR);
eq("pages with no text are dropped",
  normalizeRuling({ pages: [page(""), page("kept")] }, quiet).pages.map((p) => p.text), ["kept"]);
eq("a page may have no image", normalizeRuling({ pages: [{ text: "words only" }] }, quiet).pages[0].image, "");
eq("a ruling with no readable page is no ruling", normalizeRuling({ pages: [page("  ")] }, quiet), null);
eq("a non-object ruling is ignored", normalizeRuling("rules", quiet), null);
eq("ruling is not mistaken for a typo'd handler",
  (clearConflictEvents(), registerConflictEvent({ id: "r", onConflictStart: noop, ruling: { pages: [page("x")] } }, quiet)), true);

// ── modifiers (Sylphid Blaze) ───────────────────────────────────────────────

const sb = { statusCharges: { Burn: 1 }, statusDamage: { Burn: 1.1 } };
eq("modifiers normalise to lower-cased status keys",
  normalizeModifiers(sb, quiet), { statusCharges: { burn: 1 }, statusDamage: { burn: 1.1 } });
eq("an unknown modifier kind is dropped",
  normalizeModifiers({ statusHeal: { Burn: 2 } }, quiet), null);
eq("non-numbers are dropped", normalizeModifiers({ statusCharges: { Burn: "lots" } }, quiet), null);
eq("a +0 bonus and a ×1 multiplier do nothing, so they are dropped",
  normalizeModifiers({ statusCharges: { Burn: 0 }, statusDamage: { Burn: 1 } }, quiet), null);
eq("a modifiers-only event registers without handlers",
  (clearConflictEvents(), registerConflictEvent({ id: "sb", modifiers: sb }, quiet)), true);
eq("modifiers is not mistaken for a typo'd handler",
  (() => { let warned = false; clearConflictEvents();
    registerConflictEvent({ id: "sb", modifiers: sb }, { warn: () => { warned = true; } }); return warned; })(), false);
eq("an event with neither handlers nor modifiers is still refused",
  (clearConflictEvents(), registerConflictEvent({ id: "empty", modifiers: { statusCharges: { Burn: 0 } } }, quiet)), false);
clearConflictEvents();
registerConflictEvent({ id: "sb", modifiers: sb }, quiet);
eq("statusModifierOf: Burn charges +1 (any case)", statusModifierOf(getConflictEvent("sb"), "statusCharges", "BURN"), 1);
eq("statusModifierOf: Burn damage ×1.1", statusModifierOf(getConflictEvent("sb"), "statusDamage", "Burn"), 1.1);
eq("statusModifierOf: Poison is neutral (charges 0)", statusModifierOf(getConflictEvent("sb"), "statusCharges", "Poison"), 0);
eq("statusModifierOf: Poison is neutral (damage 1)", statusModifierOf(getConflictEvent("sb"), "statusDamage", "Poison"), 1);
eq("statusModifierOf: no event is neutral", statusModifierOf(null, "statusDamage", "Burn"), 1);

console.log(`\n${fail === 0 ? "PASS" : "FAIL"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
