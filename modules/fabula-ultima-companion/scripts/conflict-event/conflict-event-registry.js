// ============================================================================
// Conflict Event System — registry.
//
// A "conflict event" is an additional rule that rides on top of the normal
// Battle Director conflict — a dungeon hazard, a boss arena gimmick, a story
// modifier. Standard conflicts run BD unchanged; a conflict event automates
// ONE extra rule inside BD's existing lifecycle.
//
// Exactly ONE event may be selected per conflict scene (scene mode
// "conflict"), chosen by the developer in the scene configuration. Events do
// not stack: a complex event is hard enough to reason about on its own, and
// two interacting hazards would multiply combinatorially for no payoff.
// Default is `none`, which is a true no-op — with `none` selected the
// director's behaviour is byte-identical to before this system existed.
//
// ── The boundary that keeps this honest ─────────────────────────────────────
//
// Battle Director owns the game state. An event NEVER reaches around it: it
// does not write HP, does not roll its own damage, does not keep a private
// model of the battle. It observes BD's own lifecycle and asks BD to do
// things through BD's own effect executor, so damage runs through
// apply-damage-core and picks up affinities, absorb, the resource ledger and
// the downstream trigger cascade for free.
//
// The scope split, which is what keeps event scripts small:
//
//   ACTOR-scoped behaviour  → an Active Effect carrying its own
//                             reactionConfig (works on PCs and NPCs alike,
//                             with no per-actor authoring)
//   BATTLEFIELD-scoped      → this system (no owner, no host token, nothing
//                             in the initiative order)
//
// Lightning Storm is the reference implementation: the per-turn strike lives
// on the `Lightning Rod` AE, and only the ownerless half — seed the Rod, move
// it when someone takes damage, sweep it at the end — lives in the event.
//
// ── The state rule (NOT optional) ───────────────────────────────────────────
//
// An event MUST NOT hold state. BD persists and rewinds through snapshot.js /
// persistence.js and supports F5 mid-battle resume; anything an event parks in
// a module-level Map or a closure desyncs on reload and is silently wrong
// after a rewind.
//
// Where state is genuinely needed:
//   • prefer making it an AE — Foundry persists it, F5 restores it, rewind
//     restores it, and the players can see it as a status chip for free
//     (Lightning Storm needs no other state at all: "who holds the Rod" IS
//     the AE)
//   • otherwise put a counter on `director.ctx` (geist-blackest-night.js's
//     `ctx._undyingTriggers` is the precedent) or on a scene flag
//
// This module is deliberately PURE — no Foundry globals, no imports from the
// director. That is what lets conflict-event-registry.test.mjs run in bare
// Node, and it is worth preserving.
// ============================================================================

/** The always-present "no additional rule" selection. */
export const NONE_ID = "none";

/**
 * Lifecycle handlers an event may implement. Every one is optional; an event
 * implements only the beats it cares about.
 *
 *   prepareLayout(evtCtx)          — battle start, BEFORE the curtain drops: the tokens are spawned
 *                                    (still invisible) and there is NO combat yet (director / dCombat
 *                                    null). Put the field in its opening shape here so nobody ever sees
 *                                    the standard layout first (Dragon's Gate, user 2026-12-11).
 *                                    combatants()/allCombatants() list the spawned tokens. Keep it to
 *                                    layout: rules state belongs in onConflictStart.
 *   onConflictStart(evtCtx)        — the conflict has begun (round 0). Seed here.
 *   onRoundStart(evtCtx)           — a new round has begun. Re-seed / upkeep here.
 *   onTurnStart(evtCtx)            — a creature's turn is beginning. Dispatched
 *                                    AWAITED and BEFORE the forced reaction
 *                                    pass, so this is where a PRESENTATION beat
 *                                    goes — a cinematic that must play out ahead
 *                                    of the AE row it announces. The rules beat
 *                                    of a per-turn effect still belongs on an
 *                                    Active Effect. `evtCtx.payload` carries
 *                                    `actingActorUuid` — the trigger fans out
 *                                    across every combatant, so an event that
 *                                    cares who is acting must read it.
 *   onRoundEnd(evtCtx)             — the round is over and its round_end reactions
 *                                    have settled, so everything that was going to
 *                                    hurt this round already has. Awaited, ahead of
 *                                    the new round. Not called when the fight ended.
 *                                    Not called while a boss rule HOLDS the event
 *                                    (boss-rules.js holdsConflictEvent).
 *   onRoundEndHeld(evtCtx)         — the same round end, but while a boss rule holds
 *                                    the event: called INSTEAD of onRoundEnd. For the
 *                                    few upkeep steps that must not pause with the
 *                                    rest. An event without it does nothing then.
 *   onObjectDestroyed(evtCtx, info) — a battlefield object just reached 0 HP. Called
 *                                    from the defeat reactor BEFORE the removal, so
 *                                    the object's token and combatant still exist.
 *                                    info = { actor, tokenDoc, firedKeys }.
 *   onLedgerEvent(evtCtx, cfg)     — a resource/status ledger event is settling.
 *                                    Runs INSIDE settleInstance, awaited, with
 *                                    the shared `firedKeys` dedupe set. This is
 *                                    the damage-driven beat.
 *   onConflictEnd(evtCtx)          — the conflict is over. Sweep here.
 *
 * The handler names are validated on registration: a typo'd handler would
 * otherwise register cleanly and then simply never fire, which is a miserable
 * class of bug to chase at a live table.
 *
 * ⚠ This list and the frozen object built at the bottom of registerConflictEvent
 * are BOTH authoritative — a handler added to one and not the other is dropped
 * on registration with only a console warning to show for it. Adding a beat
 * means editing both, plus LIFECYCLE_HANDLERS in conflict-event-runtime.js.
 */
export const EVENT_HANDLERS = Object.freeze([
  "prepareLayout",
  "onConflictStart",
  "onRoundStart",
  "onTurnStart",
  "onRoundEnd",
  "onRoundEndHeld",
  "onObjectDestroyed",
  "onLedgerEvent",
  "onConflictEnd",
]);

/** Descriptive (non-handler) keys an event may carry. */
// `objectives` is battle-wide Objective-action config, read by objectives.js
// when the Octopath's Objective blade builds its list:
//
//   objectives: {
//     grant: ["sabotage_generator"],   // offered to every creature this battle
//     deny:  ["run"],                  // withheld, even from the world defaults
//     allow: ["run"],                  // bypasses an option's own gate formula
//   }
//
// A bare array is shorthand for `{ grant: [...] }`. Same vocabulary as the
// battle plan's objectiveGrant / objectiveDeny / objectiveAllow keys, so an
// event and a hand-authored plan say the same thing the same way.
//
// `actions` is what a skill may ask the event to do, by name, through the
// `conflict_event_action` effect row: { adjust_countdown(evtCtx, request), ... }.
// `request` = { tokens, amount, row, effectCtx }. See runConflictEventAction.
//
// `ruling` is what the players read in battle — the Conflict Event panel
// (conflict-event-panel.js): the emblem by the dice, its battle-start line and
// the tutorial pages. See normalizeRuling for the shape. An event with no
// `ruling` shows no emblem at all, which is how a story gimmick stays a surprise.
//
// `modifiers` is a battlefield rule that changes a number INSIDE BD's own
// executor, where no lifecycle handler can reach without racing it:
//
//   modifiers: {
//     statusCharges: { Burn: 1 },     // every application of N stacks lands N+1
//     statusDamage:  { Burn: 1.1 },   // the status's damage tick, ×1.1, floored
//   }
//
// Read by skill-effects.js (apply_ae, deal_damage) through
// conflictStatusModifier in conflict-event-runtime.js. Keyed by status NAME,
// case-insensitive. See normalizeModifiers.
//
// `objectiveGate(item, actor, director)` dims one Objective option for the moment:
// it returns a reason string (shown on the dimmed row) or null when the option is
// usable. Read by objectives.js (eventGateFor) whenever the list is built; not a
// lifecycle beat, so it is not in EVENT_HANDLERS. Free the Carriage dims Help the
// Driver once the round's Help cap is reached.
const EVENT_META = Object.freeze(["id", "label", "description", "objectives", "objectiveGate", "actions", "ruling", "modifiers"]);

/** The modifier kinds BD knows how to read. */
export const MODIFIER_KINDS = Object.freeze(["statusCharges", "statusDamage"]);

/**
 * Validate and freeze an event's `modifiers`. Unknown kinds and non-numeric
 * values are dropped with a warning; a bonus of 0 or a multiplier of 1 is
 * dropped silently (it would do nothing). Keys are lower-cased status names.
 * Returns null when nothing usable is left.
 */
export function normalizeModifiers(raw, { id = "?", warn = console.warn } = {}) {
  if (raw == null) return null;
  if (typeof raw !== "object") {
    warn(`[FU][ConflictEvent] "${id}": modifiers must be an object — ignored`);
    return null;
  }
  const out = {};
  for (const [kind, table] of Object.entries(raw)) {
    if (!MODIFIER_KINDS.includes(kind)) {
      warn(`[FU][ConflictEvent] "${id}": unknown modifier "${kind}" — ignored. Known: ${MODIFIER_KINDS.join(", ")}`);
      continue;
    }
    const rows = {};
    for (const [status, value] of Object.entries(table ?? {})) {
      const key = String(status ?? "").trim().toLowerCase();
      const n = Number(value);
      if (!key || !Number.isFinite(n)) {
        warn(`[FU][ConflictEvent] "${id}": ${kind}.${status} must be a number — ignored`);
        continue;
      }
      if (kind === "statusCharges" && n === 0) continue;
      if (kind === "statusDamage" && (n === 1 || n < 0)) continue;
      rows[key] = n;
    }
    if (Object.keys(rows).length) out[kind] = Object.freeze(rows);
  }
  return Object.keys(out).length ? Object.freeze(out) : null;
}

/**
 * What a registered event's modifier says for one status, or the neutral value
 * (0 for statusCharges, 1 for statusDamage) when it says nothing.
 */
export function statusModifierOf(event, kind, statusName) {
  const neutral = kind === "statusDamage" ? 1 : 0;
  const key = String(statusName ?? "").trim().toLowerCase();
  if (!key) return neutral;
  const v = event?.modifiers?.[kind]?.[key];
  return Number.isFinite(v) ? v : neutral;
}

/** The emblem colour of an event whose `ruling` names none. */
export const DEFAULT_RULING_COLOR = "#b3261e";

/**
 * Validate and freeze an event's `ruling`:
 *
 *   ruling: {
 *     color: "#6a3cc4",              // the sigil + its trigger ring; optional
 *     line:  "One sentence.",        // the battle-start label
 *     pages: [                       // one tutorial page per rule, in order
 *       { image: "modules/…/x.jpg", text: "Plain text with **bold** words." },
 *     ],
 *   }
 *
 * Returns null when there is nothing a player could read (no pages), so the
 * panel never shows an empty screen. A page with no text is dropped; a page
 * with no image still shows its text.
 */
export function normalizeRuling(raw, { id = "?", warn = console.warn } = {}) {
  if (raw == null) return null;
  if (typeof raw !== "object") {
    warn(`[FU][ConflictEvent] "${id}": ruling must be an object — ignored`);
    return null;
  }
  const pages = (Array.isArray(raw.pages) ? raw.pages : [])
    .map((p) => ({ image: String(p?.image ?? "").trim(), text: String(p?.text ?? "").trim() }))
    .filter((p) => p.text);
  if (!pages.length) {
    warn(`[FU][ConflictEvent] "${id}": ruling has no pages with text — no panel for this event`);
    return null;
  }
  const color = String(raw.color ?? "").trim();
  return Object.freeze({
    color: /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color) ? color : DEFAULT_RULING_COLOR,
    line: String(raw.line ?? "").trim(),
    pages: Object.freeze(pages.map((p) => Object.freeze(p))),
  });
}

const _events = new Map();

/**
 * Register a conflict event. Called once at boot by each event sub-script.
 *
 * Returns true when the event was registered. Registration is deliberately
 * forgiving at runtime (a broken event must never take the module down with
 * it) but loud in the console, because every failure mode here is silent at
 * the table.
 */
export function registerConflictEvent(event, { warn = console.warn } = {}) {
  if (!event || typeof event !== "object") {
    warn("[FU][ConflictEvent] registerConflictEvent: expected an event object");
    return false;
  }

  const id = String(event.id ?? "").trim();
  if (!id) {
    warn("[FU][ConflictEvent] registerConflictEvent: event needs an id");
    return false;
  }
  if (id === NONE_ID) {
    warn(`[FU][ConflictEvent] "${NONE_ID}" is reserved — it is the no-op selection`);
    return false;
  }
  if (_events.has(id)) {
    warn(`[FU][ConflictEvent] duplicate event id "${id}" — the later registration is ignored`);
    return false;
  }

  // Typo guard. An unknown key is almost always a misspelled handler
  // ("onRoundStarts", "onConflictStarted"), which would register happily and
  // then never fire.
  for (const key of Object.keys(event)) {
    if (EVENT_HANDLERS.includes(key) || EVENT_META.includes(key)) continue;
    warn(`[FU][ConflictEvent] "${id}": unknown key "${key}" — ignored. Handlers are: ${EVENT_HANDLERS.join(", ")}`);
  }

  for (const key of EVENT_HANDLERS) {
    if (event[key] != null && typeof event[key] !== "function") {
      warn(`[FU][ConflictEvent] "${id}": ${key} must be a function — event not registered`);
      return false;
    }
  }

  if (event.objectiveGate != null && typeof event.objectiveGate !== "function") {
    warn(`[FU][ConflictEvent] "${id}": objectiveGate must be a function — ignored`);
  }

  const modifiers = normalizeModifiers(event.modifiers, { id, warn });

  // An event that only carries modifiers (Sylphid Blaze) does its work inside
  // BD's executor and needs no handler.
  if (!modifiers && !EVENT_HANDLERS.some((key) => typeof event[key] === "function")) {
    warn(`[FU][ConflictEvent] "${id}": implements no handlers — it would never do anything`);
    return false;
  }

  _events.set(id, Object.freeze({
    id,
    label: String(event.label ?? id),
    description: String(event.description ?? ""),
    prepareLayout: event.prepareLayout ?? null,
    onConflictStart: event.onConflictStart ?? null,
    onRoundStart: event.onRoundStart ?? null,
    onTurnStart: event.onTurnStart ?? null,
    onRoundEnd: event.onRoundEnd ?? null,
    onRoundEndHeld: event.onRoundEndHeld ?? null,
    onObjectDestroyed: event.onObjectDestroyed ?? null,
    onLedgerEvent: event.onLedgerEvent ?? null,
    onConflictEnd: event.onConflictEnd ?? null,
    objectives: event.objectives ?? null,
    objectiveGate: typeof event.objectiveGate === "function" ? event.objectiveGate : null,
    actions: Object.freeze({ ...(event.actions ?? {}) }),
    ruling: normalizeRuling(event.ruling, { id, warn }),
    modifiers,
  }));
  return true;
}

/** The registered event, or null for `none` / unknown / blank. */
export function getConflictEvent(id) {
  const key = String(id ?? "").trim();
  if (!key || key === NONE_ID) return null;
  return _events.get(key) ?? null;
}

export function hasConflictEvent(id) {
  return getConflictEvent(id) != null;
}

/**
 * Choices for the scene-configuration dropdown, `none` first and the rest
 * sorted by label so the list is stable as events are added.
 */
export function listConflictEvents() {
  const rest = Array.from(_events.values())
    .map(({ id, label, description }) => ({ id, label, description }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [{ id: NONE_ID, label: "None", description: "No additional rules — a standard conflict." }, ...rest];
}

/** Test / hot-reload support. */
export function clearConflictEvents() {
  _events.clear();
}
