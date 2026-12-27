// Standalone reaction dispatcher — fires at FSM transitions for triggers
// that aren't tied to an action card (conflict_start / conflict_end /
// turn_start / turn_end / round_start / round_end).
//
// Per [[reaction-menu-on-token]]: these are the canonical "no host card"
// triggers. For each reactor in the active combat we ask
// findPassiveCandidates for every matching non-deleted row (the
// reaction_isPassive/includeManual split was retired 2026-06-07 — each
// row's reaction_passive_mode decides surfacing), then spawn the token menu
// over the reactor's token. A blade click fires the reaction via
// firePreAcceptedCandidate; the Pass blade just closes the menu.
//
// Auto-mode passive ("on") candidates auto-fire on menu spawn rather
// than rendering a chip the player has to acknowledge — there's no
// "action card" to gate them behind. Ask-mode passives and ALL manual
// rows render as clickable blades.
//
// This file is GM-driven but mirrors to the reactor's owning player
// via the IntentChannel: when the GM spawns a menu over a player-
// owned reactor, it ALSO broadcasts `MENU_OPEN { kind: "reaction-menu" }`
// to that player. The player's client (registerPlayerReactionMenuHandler
// in reaction-menu-player.js) spawns the menu locally + emits
// `REACTION_CHOICE` back to the GM on click. The GM races local-vs-
// remote picks via Promise.race; first click wins.
//
// Visibility (Rule 1, [[reaction-architecture]]): the broadcast is
// targeted ONLY to the reactor's owner. Non-owners receive nothing —
// the stage-2 ally-indicator broadcast is a future slice.

import { log, warn } from "./logger.js";
import { watchGone, trackWait } from "./player-presence.js";
import { SimMode } from "./sim/sim-mode.js";
import { standaloneChoice as seatStandaloneChoice, decidesFor as seatDecidesFor, withSeatContext } from "./sim/seat-autopilot.js";
import { Journal } from "./sim/sim-journal.js";
import { INTENTS } from "./intents.js";
import { readEnemyInitScore } from "./director-initiative.js";
import { hotUrl } from "./hot-reload.js";
import { battleEndDecided } from "./battle-end/end-decided.js";

// ── Idempotency persistence (A) ─────────────────────────────────────
//
// Each accept/pass/auto-fire decision is written to a scene flag so a
// F5 mid-reaction doesn't double-fire on resume. Scope keys are
// trigger-aware so per-round / per-turn re-dispatches don't collide:
//
//   conflict_start / conflict_end  → "conflict_start"
//   round_start / round_end        → "round_start::r3"
//   turn_start / turn_end          → "turn_start::r3::Actor.<uuid>"
//
// **Storage shape** — a flat array of entries, NOT a nested object
// keyed by scope. The flat shape sidesteps Foundry's setFlag path-
// expansion quirk: dots in property names (Actor UUIDs are "Actor.xxx")
// would get re-interpreted as object paths on persist, mangling the
// stored key. With a flat array each entry carries its own `scope`
// string field so dots stay safely inside values.
//
//   { entries: [{ scope, reactorUuid, rowKey, carrierUuid, decision }, ...] }
//
// Skip set on next dispatch reads `${reactorUuid}::${rowKey}::${carrierUuid}`
// for entries whose `scope` matches the current dispatch's scope, so any
// prior decision (positive or negative) takes the row out of the running.
// Cleared on combat end via persistence.clearAllDirectorStateFlags.

const STANDALONE_FLAG_NS  = "fabula-ultima-companion";
const STANDALONE_FLAG_KEY = "standaloneFired";

// A reaction chain reports user-cancellation (a secondary picker — target
// selection / option menu — dismissed before committing) via `cancelled:true`
// on its result, with `reason` carrying "cancelled" as a fallback signal
// (single-consumer reactions propagate the reason but the chain wrapper sets
// the bool). Either marks the decision as "never mind", not a failure — the
// reactor menu should re-offer the reaction rather than consume it.
function isCancelledResult(res) {
  if (!res) return false;
  // Explicit bool — target-picker cancels (ok:false) and chain-forwarded cancels.
  if (res.cancelled === true) return true;
  // Picker/menu/confirm cancels: open_action_menu / prompt_element / confirm
  // abort with ok:true + reason "cancelled"; target-picker fails with ok:false
  // + reason "cancelled". Either is a "never mind", not a chain failure.
  return String(res.reason ?? "").includes("cancelled");
}

// ── Multi-reactor dispatch coordinator ──────────────────────────────────
//
// Cross-menu signalling for the serial-with-blocking model: when ANY
// reactor's menu commits an action-creating reaction (one whose chain
// queues a free action or spawns a follow-up card — see
// isActionCreatingReaction in skill-effects.js), other reactors'
// menus must close and become "deferred" so the player can SEE the
// action play out before committing their own reaction.
//
// After the action completes, STANDALONE_REACTION_WINDOW re-enters
// itself via the continuation stack: SRW pushed an `srwDetour:*` frame
// before routing to FAW; FAW exits to top.resumeAt = SRW after the
// queue drains, where SRW pops its own frame and re-dispatches for
// the deferred reactors with re-gated conditions.
//
// Coordinator is a plain EventTarget. dispatchReactionMenu registers
// a "stop-others" listener on entry; on commit-emit, every other
// dispatchReactionMenu's listener fires and the menu closes itself.
// The acting reactor's listener is no-op (filters by source uuid).
const _dispatchCoordinator = new EventTarget();

// Find the active non-GM user who owns this reactor actor (FU PCs
// typically have a single human owner). Returns the user id, or null
// if the reactor has no human owner online (NPC or owner-offline).
// Mirrors the resolveActingOwnerForActor helper in state-handlers.js; the
// shared Spectator helper keeps spectator clients out of the election.
function resolveReactorOwnerUserId(actor) {
  if (!actor) return null;
  const S = globalThis.FUCompanion?.api?.Spectator;
  // An away owner still owns it: their menu is cached for their return, and the
  // presence watch can pass for them. An online co-owner goes first.
  if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor) ?? S.deciderUserIdForActor(actor, { requireActive: false });
  const candidates = (game.users?.contents ?? []).filter((u) => {
    if (u.isGM) return false;
    if (!u.active) return false;
    try { return actor.testUserPermission?.(u, "OWNER"); }
    catch { return false; }
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.id.localeCompare(b.id));
  return candidates[0].id;
}

// Every active non-GM non-primary client EXCEPT the reactor's owner.
// Secondary GMs receive the full reaction-menu (same as the primary GM)
// so they are excluded here — they are NOT spectators to reactions.
function resolveAllyIndicatorRecipients(ownerUserId) {
  return (game.users?.contents ?? [])
    .filter((u) => !u.isGM && u.active && u.id !== ownerUserId)
    .map((u) => u.id);
}

function userDisplayName(userId) {
  const u = game.users?.get(userId);
  return u?.name ?? "Player";
}

function scopeKeyFor(trigger, payload) {
  const round = payload?.round ?? "?";
  if (trigger === "conflict_start" || trigger === "conflict_end") return trigger;
  if (trigger === "round_start" || trigger === "round_end") return `${trigger}::r${round}`;
  if (trigger === "turn_start" || trigger === "turn_end") {
    const actingUuid = payload?.actingActorUuid ?? payload?.currentActorUuid ?? "?";
    // Per-ACTIVATION discriminator. A boss/elite with multiple activations per
    // round acts several times as the SAME actor in the SAME round; a bare
    // round+actor scope would dedup a force turn_start reaction (Zero Trigger:
    // Suffering's per-turn ZP gain) to ONCE per round. The current combatant's
    // turnsRemaining differs each activation, so it separates them while still
    // deduping re-entry WITHIN one activation (free-action detour → SRW re-entry).
    const act = payload?.actingActivationsRemaining ?? "?";
    return `${trigger}::r${round}::${actingUuid}::a${act}`;
  }
  return trigger;
}

function entryKey(reactorUuid, rowKey, carrierUuid) {
  return `${reactorUuid}::${rowKey}::${carrierUuid}`;
}

// ── Declines inside ONE reaction window (Dragon's Gate playtest 2026-12-11) ──
// Pass is window-scoped (processPass): it never writes standaloneFired, so a
// declined reaction comes back next round. But a window that detours through
// FREE_ACTION_WINDOW (someone used High Speed) re-runs the ask pass on its
// re-entry, and that used to offer a reaction the player had JUST declined a
// second time in the same window. Remember those declines until the window
// starts fresh (StandaloneReactionWindow calls resetWindowDeclines on a first
// entry, not on a detour re-entry). A reaction that was only set aside because
// a peer was acting ("After Keren") is NOT a decline: it is asked once more.
// In memory only: an F5 mid-detour forgets them, which only re-asks.
const _windowDeclined = new Map();   // scope → Set(entryKey)
export function resetWindowDeclines() { _windowDeclined.clear(); }
function isWindowDeclined(scope, key) { return !!scope && !!_windowDeclined.get(scope)?.has(key); }
function noteWindowDecline(scope, key) {
  if (!scope) return;
  if (!_windowDeclined.has(scope)) _windowDeclined.set(scope, new Set());
  _windowDeclined.get(scope).add(key);
}

// Read the set of entry-keys whose decision is "fired" or "auto" — i.e.
// the reaction actually ran. These become "Used" stamps on SRW re-entry.
//
// Pre-2026-06-01 the persistence layer ALSO wrote decision: "passed" /
// "aborted" entries which were used to filter candidates out forever.
// That model was reverted (Pass is now window-scoped; aborts re-prompt
// the player); legacy "passed" / "aborted" entries on existing scenes
// are ignored here so they don't surface as bogus "Used" stamps.
function readFiredSet(scene, scopeKey) {
  if (!scene) return new Set();
  try {
    const stored = scene.getFlag(STANDALONE_FLAG_NS, STANDALONE_FLAG_KEY) ?? {};
    const entries = Array.isArray(stored.entries) ? stored.entries : [];
    const out = new Set();
    for (const e of entries) {
      if (e?.scope !== scopeKey) continue;
      const d = String(e?.decision ?? "").toLowerCase();
      if (d === "fired" || d === "auto") {
        out.add(entryKey(e?.reactorUuid, e?.rowKey, e?.carrierUuid));
      }
    }
    return out;
  } catch (e) {
    warn("standalone-reactions: readFiredSet failed", e);
    return new Set();
  }
}

async function appendFired(scene, scopeKey, entry) {
  if (!scene) return;
  try {
    const stored = scene.getFlag(STANDALONE_FLAG_NS, STANDALONE_FLAG_KEY) ?? {};
    const entries = Array.isArray(stored.entries) ? stored.entries.slice() : [];
    entries.push({ scope: scopeKey, ...entry });
    await scene.setFlag(STANDALONE_FLAG_NS, STANDALONE_FLAG_KEY, { entries });
  } catch (e) {
    warn("standalone-reactions: appendFired failed", e);
  }
}

// Both skill-effects.js and reaction-menu.js are dynamically imported
// with one-shot cache-bust so a fresh module load (harness or probe)
// picks up the live source rather than the boot-cached version. The
// static-import alternative bakes whichever version was loaded at boot
// into this module, and harness cache-busts only refresh THIS module
// — not the modules statically-imported by it.
let _seExtraModule = null;
async function getSkillEffectsExtras() {
  if (_seExtraModule) return _seExtraModule;
  _seExtraModule = await import(hotUrl("./skill-effects.js"));
  return _seExtraModule;
}
// Is a pre-evaluated candidate's row action-creating (isActionCreatingReaction,
// skill-effects.js)? Reads the carrier doc's reaction_config_table[rowKey] and
// walks its effect chain. The one copy of the classify used by the commit path,
// the peer-blocking stamp and the Unleash pick. Throws are the caller's to log.
async function isActionCreatingCandidate(cand) {
  const { isActionCreatingReaction, isActionCreatingReactionForAE } = await getSkillEffectsExtras();
  const carrier = await fromUuid(cand?.carrierUuid).catch(() => null);
  if (!carrier) return false;
  const isAe = cand.carrierKind === "ae";
  const cfg = isAe
    ? carrier?.flags?.[STANDALONE_FLAG_NS]?.reactionConfig?.reaction_config_table
    : carrier?.system?.props?.reaction_config_table;
  const row = cfg?.[cand.rowKey] ?? null;
  if (!row) return false;
  return isAe ? isActionCreatingReactionForAE(carrier, row) : isActionCreatingReaction(carrier, row);
}
let _rmModule = null;
async function getReactionMenu() {
  if (_rmModule) return _rmModule.ReactionMenu;
  _rmModule = await import(hotUrl("./reaction-menu.js"));
  return _rmModule.ReactionMenu;
}

// Walk the director's combatants and return [{ actor, token }] entries
// for every live reactor on the active battle. Skips combatants whose
// actor doc went stale or token isn't on canvas (they can't host a menu).
//
// `includeField` — also prepend the Field actor (scripts/field-system: the
// hidden holder of scene-wide effects) as `{ actor, token: null, isField }`.
// OPT-IN, not default: several callers hand these entries to code that
// dereferences `token` (defeat-reactor, the conflict-event ctx), so a
// tokenless entry there would throw. Only the two dispatchers below opt in,
// and dispatchReactionMenu knows to run a tokenless Field in forced mode.
// First, so a field beat (weather flips at round_start) lands before the
// creatures' own rows read the field.
export async function collectReactors(director, { includeField = false } = {}) {
  const out = [];
  const dc = director?.dCombat;
  if (!dc) return out;
  if (includeField) {
    const fe = globalThis.FUCompanion?.api?.field?.reactorEntry?.() ?? null;
    if (fe) out.push(fe);
  }
  const list = Array.isArray(dc.combatants) ? dc.combatants : Object.values(dc.combatants ?? {});
  for (const dcc of list) {
    // Skip DOWN combatants: the `defeated` flag AND the live H<=0 signal. A KO'd
    // creature is not offered lifecycle/observer reactions (turn_start, another
    // creature's death, etc.). The dying subject's OWN `creature_defeated` is
    // re-added explicitly by the defeat reactor, so its on-death still fires.
    if (!dcc || dcc.defeated || dcc.isDefeatedLive?.()) continue;
    let actor = dcc.actorDoc ?? null;
    if (!actor && dcc.actorUuid) {
      try { actor = await fromUuid(dcc.actorUuid); } catch (_) { actor = null; }
    }
    if (!actor) continue;
    // Find this actor's token on the current scene. Prefer the canvas
    // placeable so we get a PIXI Token with the .center accessor the
    // menu uses for anchoring.
    let token = null;
    if (dcc.tokenId) token = canvas?.tokens?.get(dcc.tokenId) ?? null;
    if (!token) {
      token = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid) ?? null;
    }
    if (!token) continue;
    out.push({ actor, token, combatantId: dcc.id });
  }
  return out;
}

// Human-readable phase label for the menu header chip. Kept short so it
// fits on one line over the token.
function labelForTrigger(trigger) {
  switch (trigger) {
    case "conflict_start": return "Start of Conflict";
    case "conflict_end":   return "End of Conflict";
    case "round_start":    return "Start of Round";
    case "round_end":      return "End of Round";
    case "turn_start":     return "Start of Turn";
    case "turn_end":       return "End of Turn";
    default:               return "Reaction";
  }
}

// Default payload shape for standalone triggers. Most rows don't read
// payload fields (the trigger key itself is the match condition), but
// some condition formulas reference round / phase metadata, so we ship
// what we can derive cheaply.
//
// Subject mapping: `findPassiveCandidates` → `shouldReactionPassiveFire`
// reads `payload.sourceActorUuid` (the subject creature) to evaluate
// `reaction_source` filters ("self" / "ally" / "enemy"). Per the trigger
// schema, turn_start/turn_end carry the acting combatant as their subject,
// so we surface `actingActorUuid` → `sourceActorUuid` here. Lifecycle
// triggers without a subject (conflict_start/end, round_start/end) leave
// the field null — those triggers' schema entries don't expose a source
// filter, so the matcher's "self" check fails-open via subjectMatchesSource
// returning false (correct: a row authored with `reaction_source: "self"`
// on conflict_start has no semantic meaning).
// Exported so a harness probe can hand a reactor the LIVE payload shape instead
// of its own defaults (the omission-fails-permissive trap).
export function buildStandalonePayload(director, trigger, extras) {
  const subjectTriggers = trigger === "turn_start" || trigger === "turn_end";
  const subjectActorUuid = subjectTriggers ? (extras?.actingActorUuid ?? null) : null;
  const subjectTokenUuid = subjectTriggers ? (extras?.actingTokenUuid ?? null) : null;
  return {
    trigger,
    round: director?.dCombat?.round ?? null,
    currentSide: director?.dCombat?.currentSide ?? null,
    currentActorUuid: director?.dCombat?.current?.actorUuid ?? null,
    currentTokenUuid: director?.dCombat?.current?.tokenUuid ?? null,
    sourceActorUuid: subjectActorUuid,
    sourceTokenUuid: subjectTokenUuid,
    // The SAME creature under its subject-side name, so `target_ref:
    // "trigger_subject"` (which reads subjectTokenUuid) resolves on turn_start /
    // turn_end. Without it a bystander row about the acting creature — the
    // Field's "at the start of each creature's turn it loses 5 MP" — scanned as
    // available, auto-fired and applied to NOBODY ("no-targets"), while the
    // harness probe passed because its default payload stamps the key live
    // never sent (post-test review, 2026-09-20). Corpus-audited: no authored
    // turn_start/turn_end row reads a subject-side identifier, so nothing
    // dormant changes behaviour. Null on the subject-less lifecycle triggers.
    subjectActorUuid,
    subjectTokenUuid,
    // Current combatant's remaining activations this round — the per-activation
    // discriminator the fired-set scope uses so multi-activation bosses re-fire
    // turn_start/turn_end reactions each activation (see scopeKeyFor).
    actingActivationsRemaining: subjectTriggers
      ? (director?.dCombat?.current?.turnsRemaining ?? null)
      : null,
    ...(extras ?? {}),
  };
}

// Generic reaction-menu dispatcher for a SINGLE reactor.
//
// Handles the full multi-client flow:
//   - findPassiveCandidates (matcher gates the row's filters/formula)
//   - Auto-fire "on"/"force" passives silently (no menu surface).
//   - For ask-mode candidates: spawn ReactionMenu over the reactor's
//     token, broadcast the same menu to the reactor's player owner,
//     broadcast a dimmed indicator to non-owner active players, race
//     local-vs-remote click via Promise.race + awaitIntent.
//   - On blade pick → firePreAcceptedCandidate, re-render with remaining
//     candidates (if any) or close.
//   - On Pass/Cancel → close, mark all remaining as passed (in scope
//     idempotency if scope+scene supplied).
//
// Returns `{ cancelled, fired }`:
//   - `cancelled: true`  → user clicked Pass/Cancel without firing
//                          anything (including auto-fires). The caller
//                          should treat this as "the reactor declined."
//   - `cancelled: false` → at least one reaction fired (auto-fire OR
//                          ask-mode pick). The caller proceeds.
//   - `fired` is the array of candidate objects that actually applied.
//
// Idempotency persistence (optional): pass `scope` (string) + `scene`
// (SceneDocument) to record decisions in the scene's standaloneFired
// flag — used by standalone triggers so F5 mid-reaction doesn't double-
// fire on resume. Synchronous callers (Vismagus in TARGET) omit both.
//
// `passLabel` (optional): bottom-button text. Defaults to "Pass" for
// standalone triggers; Vismagus passes "Cancel" because declining =
// can't afford the spell, so we return the player to the action picker.
export async function dispatchReactionMenu({
  director,
  reactor,
  token,
  trigger,
  payload,
  label = null,
  passLabel = "Pass",
  scope = null,
  scene = null,
  // skipEvaluated: [{ carrierUuid, rowKey }] entries the caller has
  // already dispatched (pre-resolve pill accepts, cross-trigger relay).
  // Used by post-resolve creature_completes_spell so a Spell that fired
  // pre-resolve passives at CONFIRM doesn't re-prompt the same rows.
  skipEvaluated = null,
  // Firing-phase filter for the transactional instance frame:
  //   "forced" → process only auto-fire (force/on); skip the ask menu.
  //   "ask"    → surface only ask-mode; skip auto-fire (already ran in the
  //              forced pass).
  //   null     → both, in one pass (legacy behavior, all non-phased triggers).
  phase = null,
  // Leave Unleash rows out of this pass; dispatchNextUnleash fires them, one at
  // a time. Set by dispatchStandaloneTrigger for conflict_start's forced pass.
  holdUnleash = false,
  // This caller runs a paired "forced" then "ask" pass, and a row in the forced pass
  // can change an ask row's gate. A harness-accepted ask row then answers in the ask
  // pass, re-read, as a real player would; without this it fires in the forced pass
  // from candidates read before that pass ran, and is thrown away in the ask pass.
  askPassFollows = false,
} = {}) {
  // `director` and `token` are required by the ASK path only — menu anchoring,
  // the IntentChannel broadcast, and the fired-set persistence all need them.
  // The FORCED pass touches neither: it runs findPassiveCandidates (no director
  // arg at all) then firePreAcceptedCandidate, which is null-safe on `director`
  // and resolves its own reactor token, skipping the passive card when there
  // isn't one. Guarding both phases on all four made every out-of-conflict
  // dispatch a SILENT no-op — the early return is shaped exactly like "no rows
  // matched", so nothing upstream could tell refusal from absence.
  // See dispatchForcedTriggerForActors below.
  if (!reactor || !trigger) return { cancelled: false, fired: [] };
  if (phase !== "forced" && (!director || !token)) {
    // The Field actor (scripts/field-system) never has a token. Its rows are
    // force/on by contract — there is nothing to hang an ask-menu on — so a
    // combined-phase dispatch (the ledger drain in instance-settle passes no
    // phase) runs its FORCED pass instead of silently doing nothing. An explicit
    // "ask" pass still skips it. Scoped to the Field on purpose: a creature
    // without a canvas token keeps the old no-op, since widening that would
    // start firing rows the card/menu path could never have surfaced.
    const isField = !!reactor?.flags?.[STANDALONE_FLAG_NS]?.isField;
    if (!(isField && director && phase !== "ask")) {
      return { cancelled: false, fired: [] };
    }
    phase = "forced";
  }
  // The battle's end is decided (a side wiped, or the last foe's ending began
  // on the killing blow): no reaction menu opens any more. One opened after the
  // Sealing Crystal's last-foe death sat under the ending's black on a player's
  // screen and the FSM waited on it forever (bug 12-19). Automatic rows still
  // run so the state the battle end reads stays consistent.
  if (phase !== "forced" && director && battleEndDecided(director)) {
    if (phase === "ask") {
      log(`reaction[${trigger}]: battle end decided — no ask menu for ${reactor?.name}`);
      return { cancelled: false, fired: [] };
    }
    phase = "forced";
  }
  const { findPassiveCandidates, firePreAcceptedCandidate } = await getSkillEffectsExtras();
  const fired = [];

  const skipSet = new Set(
    (Array.isArray(skipEvaluated) ? skipEvaluated : [])
      .map((e) => `${e?.rowKey ?? ""}:${e?.carrierUuid ?? ""}`)
  );

  // Harness override (Phase 2.1): when `__FU_HARNESS_ACCEPT_PASSIVES__`
  // is set, treat askable candidates as auto-accepted/declined without
  // spawning the menu. Mirrors the legacy firePassiveTriggers behavior
  // so existing harness scenarios (acceptPassives: true / per-skill map)
  // keep working when dispatched through this unified menu path.
  function harnessChoiceFor(c) {
    // A SEATED reactor (sim/seat-autopilot.js) answers like the sim's harness
    // flag would — take, unless its seat policy says pass — without the menu.
    const seatChoice = seatStandaloneChoice(reactor, c);
    if (seatChoice !== null) return seatChoice;
    const ov = globalThis.__FU_HARNESS_ACCEPT_PASSIVES__;
    if (ov === undefined || ov === null) return null;
    if (typeof ov === "boolean") return ov;
    if (typeof ov === "object") {
      for (const [name, val] of Object.entries(ov)) {
        if (String(c.carrierName ?? "").includes(name) || name.includes(String(c.carrierName ?? ""))) return !!val;
      }
      return null;
    }
    return null;
  }

  // Used-badge derivation — keep previously-fired reactions VISIBLE
  // (stamped "Used"), don't filter them out. Pass is now window-scoped
  // (see processPass below) — only "fired" / "auto" decisions persist
  // in standaloneFired, and those become the Used stamps on re-entry.
  // The set is scoped per trigger+round (see scopeKeyFor); fired-set
  // is cleared on combat end via persistence.clearAllDirectorStateFlags.
  const firedSet = (scope && scene) ? readFiredSet(scene, scope) : new Set();

  let candidates;
  try {
    // includeUnavailable: surface reactions that fail their condition
    // formula or affordability check as disabled blades with badges
    // ("Low MP" / "Conditions not met") rather than dropping them
    // silently. The MP-bug class (player clicks, nothing happens, no
    // feedback) is what we're guarding against.
    candidates = await findPassiveCandidates({
      casterActor: reactor,
      trigger,
      payload,
      includeUnavailable: true,
    });
  } catch (e) {
    warn(`reaction[${trigger}]: findPassiveCandidates threw for ${reactor?.name}`, e);
    return { cancelled: false, fired: [] };
  }
  // Apply skipEvaluated filter — drop candidates the caller already
  // dispatched in an earlier phase.
  if (skipSet.size) {
    candidates = candidates.filter((c) => !skipSet.has(`${c.rowKey}:${c.carrierUuid}`));
  }
  // A Chain (one action, many strikes — chain-plan.js) emits one event per
  // strike. Automatic reactions fire on every one, but a reaction that ASKS is
  // offered once per target per action — on that target's first event; the
  // repeats carry `chainRepeat`. Free actions are capped the same way where
  // they are enqueued (free_action effect). User rule, 2026-10-29.
  if (payload?.chainRepeat) {
    candidates = candidates.filter((c) => c?.mode !== "ask");
  }
  // A separate Chain also splits WHO hears its events (user rule 2026-10-29):
  // the move's own rows (reactions on the acting item) hear every strike —
  // `chainOwnOnly` — and everyone else's hear one combined event per target —
  // `chainExcludeOwn` — so a passive like Absorb MP fires once per action.
  // Both markers carry the move: { actorId, itemId }.
  const chainOwner = payload?.chainOwnOnly ?? payload?.chainExcludeOwn ?? null;
  if (chainOwner) {
    const isOwn = (c) => !!chainOwner.itemId && reactor?.id === chainOwner.actorId
      && String(c?.carrierUuid ?? "").split(".").pop() === chainOwner.itemId;
    candidates = candidates.filter((c) => (payload.chainOwnOnly ? isOwn(c) : !isOwn(c)));
  }
  // Sim diagnostic. A candidate that fails its CONDITION is dropped silently a few
  // lines below (by design — surfacing it to a player is noise), which means an AI that
  // "just never uses" a reaction gives you nothing to go on. Acceleration's free-action
  // charge was vanishing exactly this way. Costs nothing outside a sim run.
  if (SimMode.active) {
    for (const c of candidates) {
      Journal.write("candidate", `${reactor?.name}: ${c.carrierName} [${trigger}]`, {
        phase: phase ?? "single",
        mode: c.mode,
        available: c.available !== false,
        unavailableKind: c.unavailableKind ?? null,
        unavailableReason: c.unavailableReason ?? null,
      });
    }
  }

  // Tokenless reactors (the Field) are never held: dispatchNextUnleash only walks
  // creatures with a token, so a held Field row would never fire at all.
  if (holdUnleash && token && candidates?.length) {
    const kept = [];
    for (const c of candidates) {
      if (!(await isUnleashCandidate(c))) kept.push(c);
    }
    candidates = kept;
  }

  if (!candidates?.length) return { cancelled: false, fired: [] };

  // Auto-skip ONLY when every candidate has already been used in this
  // scope. "Used" is permanent for the scope, so there's nothing the
  // player can do — spawning a menu of all-stamped blades just to make
  // them click Pass is friction. Other unavailability sources (Low MP,
  // peer-acting, condition formulas) might clear, so those still get
  // shown stamped + the player decides via Pass.
  const allAlreadyUsed = candidates.every((c) =>
    firedSet.has(entryKey(reactor.uuid, c.rowKey, c.carrierUuid))
  );
  if (allAlreadyUsed) {
    log(`reaction[${trigger}]: ${reactor.name} — all candidates already used this scope, auto-skip`);
    return { cancelled: false, fired: [] };
  }

  // Auto-fire "on" + "force" passives silently — but ONLY when they're
  // currently available AND not already-used in this scope. An auto
  // passive that can't pay its cost (or already fired this scope) falls
  // through to the askable list with its badge so the player sees WHY
  // it didn't fire (rather than silently no-op).
  const autoFire = [];
  const askable = [];
  const harnessSkipped = [];
  const harnessInAskPass = [];
  for (const c of candidates) {
    const isAutoMode = c.mode === "on" || c.mode === "force";
    const wasUsed = firedSet.has(entryKey(reactor.uuid, c.rowKey, c.carrierUuid));
    if (isAutoMode && c.available && !wasUsed) {
      autoFire.push(c);
      continue;
    }
    // Exclude from askable:
    //   - "off" — explicit player opt-out
    //   - "force" — engine-mandatory + UI-invisible per [[force-mode-canonical-rows]]
    //   - wasUsed — already fired/auto'd this scope
    //   - unavailableKind === "condition" — the trigger fundamentally doesn't
    //     apply right now (e.g. Agony with no Bond toward any damaged creature).
    //     Surfacing it is noise / info-leak, matching findPassiveCandidates'
    //     "condition → keep hidden" contract. COST unavailability is different —
    //     "you could react but can't pay" is actionable, so cost-disabled rows
    //     still show dimmed with a badge ("Low MP") so the player knows why.
    if (c.mode === "off" || c.mode === "force" || wasUsed) continue;
    if (c.unavailableKind === "condition") continue;
    // Declined earlier in this same window (before a free-action detour).
    if (isWindowDeclined(scope, entryKey(reactor.uuid, c.rowKey, c.carrierUuid))) continue;
    if (isAutoMode && !c.available) continue;

    // Harness override — auto-resolve without spawning the menu when the
    // test harness has stamped __FU_HARNESS_ACCEPT_PASSIVES__. true →
    // promote to autoFire; false → silently skip. null/no-match → fall
    // through to interactive askable.
    const harnessChoice = harnessChoiceFor(c);
    if (harnessChoice === true && c.available) {
      if (!askPassFollows) autoFire.push(c);
      else if (phase === "ask") harnessInAskPass.push(c);
    }
    else if (harnessChoice === false) harnessSkipped.push(c);
    else askable.push(c);
  }
  // Sim diagnostic — WHERE did each candidate end up, and did the fire loop run?
  // Acceleration reports available:true in both passes yet never fires, so the answer
  // is in this split, not in the availability check.
  if (SimMode.active) {
    Journal.write("candidate-split", `${reactor?.name} [${trigger}]`, {
      phase: phase ?? "single",
      willFire: phase !== "ask",
      autoFire: autoFire.map((c) => c.carrierName),
      askable: askable.map((c) => c.carrierName),
      harnessSkipped: harnessSkipped.map((c) => c.carrierName),
      harnessFlag: globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ ?? null,
    });
  }

  // Phase: "ask" suppresses auto-fire (force/on already ran in the forced
  // pass); "forced"/null run it.
  // A passive that fires on its own can still ask its owner something (Reaper's
  // Tempered Soul: "what do your Souls empower?" at conflict start). Without a
  // remotePrompt the chain's picker fell back to the GM's screen and the player
  // never saw it. Route it to the reactor's player; remotePick still races a GM
  // copy, so an away player cannot stall the fire.
  const autoOwnerUid = resolveReactorOwnerUserId(reactor);
  const autoRemotePrompt = (director?.intentChannel && autoOwnerUid && autoOwnerUid !== game.user?.id
      && !game.users?.get(autoOwnerUid)?.isGM && !SimMode.active && !seatDecidesFor(reactor))
    ? { channel: director.intentChannel, targetUserId: autoOwnerUid, combatId: director.combatId ?? null }
    : null;
  for (const c of (phase === "ask" ? harnessInAskPass : autoFire)) {
    try {
      // ANNOTATE, don't filter. The ask path below drops a candidate whose chain
      // returned !ok, but here `fired` is also what feeds appendFired's scope
      // idempotency — dropping a failed auto-fire would make it re-offerable on
      // the next dispatch in the same scope, which is a live behaviour change
      // for every in-combat standalone trigger. So record the outcome on the
      // entry instead and let each caller decide what it means. Callers that
      // REPORT to a human (dispatchForcedTriggerForActors) must count `chainOk`,
      // not length: an out-of-conflict chain that resolved zero targets returns
      // ok:false, and counting it as applied turns a silent no-op into a
      // confident false claim that the effect landed.
      // withSeatContext: a menu this chain opens on the GM's screen belongs to the
      // reactor, so a SEATED reactor's answers itself (no-op for anyone else).
      const chainResult = await withSeatContext(reactor, () => firePreAcceptedCandidate({
        director, casterActor: reactor, candidate: c, payload, remotePrompt: autoRemotePrompt,
      }));
      const chainOk = chainResult?.ok !== false;
      fired.push(Object.assign({}, c, { chainOk, chainReason: chainResult?.reason ?? null }));
      log(`reaction[${trigger}]: auto-fired "${c.carrierName}" for ${reactor.name}` +
          (chainOk ? "" : ` — chain did NOT apply (${chainResult?.reason ?? "unknown"})`));
      if (SimMode.active) {
        const { freeActionQueue } = await import("./free-action-queue.js");
        Journal.write("reaction-fired", `${reactor.name}: ${c.carrierName} [${trigger}]`, {
          phase: phase ?? "single",
          freeActionsQueued: freeActionQueue.size(),
        });
      }
    } catch (e) {
      warn(`reaction[${trigger}]: auto-fire threw for ${c.carrierName}`, e);
      if (SimMode.active) {
        Journal.write("reaction-fire-failed", `${reactor.name}: ${c.carrierName} [${trigger}]`, {
          error: String(e?.message ?? e),
        });
      }
    }
    if (scope && scene) {
      await appendFired(scene, scope, {
        reactorUuid: reactor.uuid, rowKey: c.rowKey, carrierUuid: c.carrierUuid,
        decision: "auto",
      });
    }
  }

  // Forced pass of the transaction: auto-fires are done; the ask menu is the
  // caller's separate ask pass. Don't surface anything here.
  if (phase === "forced") {
    return { cancelled: false, fired };
  }

  if (!askable.length) {
    // Nothing left to interact with. cancelled stays false — auto-fires
    // (if any) already counted as "fired"; with zero auto-fires the
    // caller sees `{ cancelled: false, fired: [] }` and proceeds.
    return { cancelled: false, fired };
  }

  // Auto-skip when EVERY askable candidate is unavailable. Mirrors the
  // "all already used" auto-skip above: spawning a menu of pure-disabled
  // blades just so the player can click Pass is friction. Spawn-time
  // unavailability sources (`Low MP`, `No Charge`, `Conditions not met`)
  // are intrinsic to the reactor's state at THIS instant and won't clear
  // within the reaction window — there's no in-window event that can
  // refill MP / re-arm a charge / flip a condition formula before the
  // player decides. Peer-acting badges are session-local + set AFTER
  // spawn, so they don't factor into the spawn decision.
  const allUnavailable = askable.every((c) => !c.available);
  if (allUnavailable) {
    log(`reaction[${trigger}]: ${reactor.name} — all askable candidates unavailable, auto-skip`);
    return { cancelled: false, fired };
  }

  // Spawn the interactive menu.
  const ReactionMenu = await getReactionMenu();
  const combatId = director?.combatId ?? director?.dCombat?.id ?? null;
  let resolveClose;
  const closed = new Promise((r) => { resolveClose = r; });

  // When battle end is triggered mid-reaction, the director signals this
  // one-shot promise. All in-flight dispatchReactionMenu calls race against
  // it so their `closed` promise resolves immediately, releasing the lock.
  const interruptPromise = director?._battleEndInterruptPromise ?? null;
  if (interruptPromise) {
    interruptPromise.then(() => resolveClose());
  }

  let remaining = askable.slice();
  let cancelled = false;
  // Three-source disabled-blade overlay (merged at spawn + patch time):
  //   - costBadges:  intrinsic per-reactor unavailability surfaced by
  //                  findPassiveCandidates' affordability walker /
  //                  condition_formula evaluator. Built ONCE here from
  //                  the candidate's `unavailableReason`; never mutated
  //                  thereafter. Re-derived from scratch only on SRW
  //                  re-entry.
  //   - usedBadges:  per-scope "Used" stamp for reactions already fired
  //                  in this trigger window (read from standaloneFired
  //                  scene flag). Built ONCE here; never mutated.
  //                  Permanent for the scope (until combat end).
  //   - peerBadges:  session-local "{Actor} Acting" overlay added by
  //                  stopHandler when a peer commits an action-creating
  //                  reaction. Cleared on SRW re-entry.
  //
  // Priority: peer > used > cost (most-current state wins). Peer is
  // transient ("right now they're acting"); used is permanent for
  // scope; cost is intrinsic-but-recoverable.
  const costBadges = {};
  for (const c of askable) {
    if (!c.available && c.unavailableReason) {
      costBadges[`${c.carrierUuid}::${c.rowKey}`] = c.unavailableReason;
    }
  }
  const usedBadges = {};
  for (const c of askable) {
    if (firedSet.has(entryKey(reactor.uuid, c.rowKey, c.carrierUuid))) {
      usedBadges[`${c.carrierUuid}::${c.rowKey}`] = "Used";
    }
  }
  let peerBadges = {};
  function mergedDisabledLabels() {
    return { ...costBadges, ...usedBadges, ...peerBadges };
  }

  const ownerUserId = resolveReactorOwnerUserId(reactor);
  // Active GMs other than the primary director. They receive the full
  // reaction-menu (same path as the player owner) so they can resolve
  // reactions just like the primary GM.
  const secondaryGmIds = (game.users?.contents ?? [])
    .filter((u) => u.isGM && u.active && u.id !== game.user?.id)
    .map((u) => u.id);
  const channel = director?.intentChannel ?? null;
  const indicatorRecipients = resolveAllyIndicatorRecipients(ownerUserId);
  const ownerLabel = ownerUserId
    ? `${userDisplayName(ownerUserId)} reacting…`
    : `${reactor.name ?? "Reactor"} reacting…`;
  const menuLabel = label ?? labelForTrigger(trigger);
  // A GM (this host, or a secondary GM's remote pick) answered a PLAYER's
  // menu: the player's plate says so — on the close, or on the re-opened menu
  // after a Use. Cleared once sent.
  let gmAnswer = null;
  const noteGmAnswer = (byUserId, text) => {
    if (!ownerUserId || !byUserId || byUserId === ownerUserId || !game.users?.get(byUserId)?.isGM) return;
    gmAnswer = { by: byUserId, text };
  };

  function closeMenusEverywhere() {
    ReactionMenu.despawn({ combatId, tokenId: token.id });
    if (channel) {
      const closeRecipients = [...(ownerUserId ? [ownerUserId] : []), ...secondaryGmIds];
      if (closeRecipients.length) {
        try {
          channel.broadcastMenuClose({
            targetUserIds: closeRecipients,
            kind: "reaction-menu",
            reason: "fired-or-passed",
            // Which menu closed: a player running several heroes can have several
            // open at once, and only this one is answered (the player side used to
            // sweep them all, so a second hero's window vanished while we waited).
            data: {
              tokenUuid: token.document?.uuid ?? token.uuid ?? null, combatId,
              ...(gmAnswer ? { answeredBy: gmAnswer.by, answerText: gmAnswer.text } : {}),
            },
          });
          gmAnswer = null;
        } catch (e) { warn(`reaction[${trigger}]: broadcastMenuClose(menu) threw`, e); }
      }
      const indicatorTokenUuid = token.document?.uuid ?? token.uuid ?? null;
      if (indicatorRecipients.length) {
        try {
          channel.broadcastMenuClose({
            targetUserIds: indicatorRecipients,
            kind: "reaction-indicator",
            reason: "fired-or-passed",
            data: { tokenUuid: indicatorTokenUuid, combatId },
          });
        } catch (e) { warn(`reaction[${trigger}]: broadcastMenuClose(indicator) threw`, e); }
      }
    }
  }

  function buildIndicatorSpec() {
    return {
      kind: "reaction-indicator",
      combatId,
      tokenUuid: token.document?.uuid ?? token.uuid ?? null,
      reactorActorUuid: reactor.uuid,
      label: ownerLabel,
      trigger,
      // Players' "Waiting for…" tab: whose menu it is and the trigger's name.
      ownerUserId: ownerUserId ?? null,
      triggerLabel: menuLabel,
      // …and what it waits for: the reaction itself when the menu offers just one
      // ("Waiting for Keren · High Speed"), else the window ("Start of Conflict").
      reasonLabel: (() => {
        const names = [...new Set((remaining ?? []).map((c) => String(c?.carrierName ?? "").trim()).filter(Boolean))];
        return names.length === 1 ? names[0] : menuLabel;
      })(),
    };
  }

  function buildPlayerMenuSpec() {
    const serialised = remaining.map((c) => ({
      rowKey: c.rowKey,
      carrierUuid: c.carrierUuid,
      carrierName: c.carrierName,
      carrierImg: c.carrierImg,
      carrierDescription: c.carrierDescription,
      carrierFrom: c.carrierFrom,
      carrierTarget: c.carrierTarget,
      carrierCost: c.carrierCost,
      mode: c.mode,
      kind: c.kind,
      ref: c.ref,
    }));
    return {
      kind: "reaction-menu",
      combatId,
      tokenUuid: token.document?.uuid ?? token.uuid ?? null,
      reactorActorUuid: reactor.uuid,
      candidates: serialised,
      trigger,
      label: menuLabel,
      passLabel,
      disabledLabels: mergedDisabledLabels(),
      answeredBy: gmAnswer?.by ?? null,
      answerText: gmAnswer?.text ?? null,
    };
  }

  async function processDecision(cand, remotePrompt = null) {
    // GM-side authoritative stale-click safeguard. If a player click
    // arrives for a blade that's currently disabled (peer-acting badge
    // OR cost-walker badge), reject it before firing the chain. Two
    // scenarios this catches:
    //   1) Player click raced a MENU_PATCH — their client hadn't
    //      received the latest disabledLabels yet, so the blade still
    //      looked clickable on their end.
    //   2) Same as #1 but for cost-walker badges that became active
    //      between the initial MENU_OPEN and re-evaluation.
    // The acting reactor's own emit is filtered out at stopHandler
    // entry, so this never blocks the click that TRIGGERED the stop.
    {
      const key = `${cand.carrierUuid}::${cand.rowKey}`;
      // Priority matches mergedDisabledLabels: peer > used > cost.
      const badge = peerBadges[key] ?? usedBadges[key] ?? costBadges[key] ?? null;
      if (badge) {
        log(`reaction[${trigger}]: REJECT stale click on "${cand.carrierName}" (currently disabled: "${badge}")`);
        try { ui.notifications?.info(`${cand.carrierName}: ${badge}`); } catch {}
        return remaining.length > 0;  // keep menu open
      }
    }
    // Classify BEFORE firing the chain — if action-creating, signal
    // peers to close their menus so the player can see the action
    // play out before they commit. The classifier reads the carrier
    // doc's reaction_config_table[rowKey] + walks its effect chain.
    let isActionCreating = false;
    try {
      isActionCreating = await isActionCreatingCandidate(cand);
    } catch (e) {
      warn(`reaction[${trigger}]: action-creating classification threw`, e);
    }
    if (isActionCreating) {
      log(`reaction[${trigger}]: ${reactor.name} → action-creating commit "${cand.carrierName}", signalling peers to defer`);
      try {
        _dispatchCoordinator.dispatchEvent(new CustomEvent("stop-others", {
          detail: { sourceReactorUuid: reactor.uuid, actorName: reactor.name ?? "Someone", trigger, carrierName: cand.carrierName },
        }));
      } catch (e) { warn(`reaction[${trigger}]: stop-others dispatch threw`, e); }
    }
    // Fire the chain + capture its result. If it aborts (consume_resource
    // insufficient, condition_formula failure on a nested row, etc.) we
    // record the decision as "aborted" rather than "fired" so the
    // reaction stays clickable on SRW re-entry (the player didn't get
    // their action). The action-creating peer-defer is NOT undone — by
    // the time we know the chain failed, peers have already stopped,
    // and re-emitting "resume" would race with their pending stop UI.
    // A cleaner reversal is future work; for now, the safer behavior is
    // to let peers see SRW re-enter (the queue is empty so SRW exits if
    // nothing else fired, or re-dispatches if there's more to do).
    let chainResult = null;
    try {
      chainResult = await firePreAcceptedCandidate({
        director, casterActor: reactor, candidate: cand, payload,
        // Route any secondary picker (e.g. Cognitive Focus's target pick)
        // to the reactor's OWN client when a player accepted this lifecycle
        // reaction remotely. Null on a GM-local accept → GM picks locally.
        // Mirrors the action-card pill's remote-prompt routing so a
        // standalone (turn_start/…) ask reaction no longer forces the GM to
        // make the player's pick.
        remotePrompt,
      });
      if (isCancelledResult(chainResult)) {
        // The player backed out of a secondary picker (target selection /
        // option menu) BEFORE committing. That's not a failure — it's
        // "never mind, take me back". Checked FIRST because menu/confirm
        // cancels report ok:true (abort) yet must NOT count as fired. The
        // short-circuit below leaves the candidate clickable + re-renders.
        log(`reaction[${trigger}]: "${cand.carrierName}" cancelled by ${reactor.name} → back to menu`);
      } else if (chainResult?.ok) {
        fired.push(cand);
        log(`reaction[${trigger}]: fired "${cand.carrierName}" for ${reactor.name}`);
      } else {
        log(`reaction[${trigger}]: chain ABORTED for "${cand.carrierName}" (${chainResult?.reason ?? "?"}) — not marking fired`);
        ui.notifications?.warn(`${cand.carrierName} could not fire: ${chainResult?.reason ?? "chain aborted"}`);
      }
    } catch (e) {
      warn(`reaction[${trigger}]: firePreAcceptedCandidate threw for ${cand.carrierName}`, e);
    }
    // Cancellation = back to the menu. Don't write a fired/aborted ledger
    // entry and don't drop the candidate from `remaining` — the reaction
    // stays in the menu so the player can re-pick it (or choose another).
    // Returning keepGoing re-renders the menu via the onPick handler.
    if (isCancelledResult(chainResult)) {
      return remaining.length > 0;
    }
    if (scope && scene) {
      await appendFired(scene, scope, {
        reactorUuid: reactor.uuid, rowKey: cand.rowKey, carrierUuid: cand.carrierUuid,
        decision: chainResult?.ok ? "fired" : "aborted",
      });
    }
    remaining = remaining.filter(
      (r) => !(r.rowKey === cand.rowKey && r.carrierUuid === cand.carrierUuid)
    );
    // Action-creating commits end this reactor's pre-action decision —
    // the player committed to running their free action / spawned card.
    // Closing the menu now (rather than re-rendering with leftover
    // reactions) unblocks SRW so FREE_ACTION_WINDOW can drain the queue
    // and the action plays out. The reactor's un-fired reactions come
    // back on SRW re-entry post-action — standaloneFired only marked
    // the fired one, so the others re-emerge in the next dispatch with
    // freshly re-gated conditions.
    if (isActionCreating && chainResult?.ok) return false;
    // Chain aborted — don't close, let the player try another reaction.
    return remaining.length > 0;
  }

  async function processPass({ deferred = false } = {}) {
    log(`reaction[${trigger}]: ${deferred ? "deferred (a peer is acting)" : "passed"} for ${reactor.name}`);
    // A real Pass declines what the reactor could still have used, for the rest
    // of this window (see resetWindowDeclines). Rows that were stamped (Low MP,
    // Used, a peer acting) were not a choice, so they stay offerable; a
    // deferral declines nothing.
    if (!deferred) {
      const stamped = mergedDisabledLabels();
      for (const c of remaining) {
        if (stamped[`${c.carrierUuid}::${c.rowKey}`]) continue;
        noteWindowDecline(scope, entryKey(reactor.uuid, c.rowKey, c.carrierUuid));
      }
    }
    // Pass is WINDOW-SCOPED — don't write standaloneFired entries.
    // On SRW re-entry the reactor's menu re-spawns with the same
    // candidates (any that fired in this scope show stamped "Used"
    // via the usedBadges map). The legacy behavior wrote
    // decision: "passed" for every remaining candidate which filtered
    // them out forever — that was wrong: Pass should mean "save it
    // for later, ask me again next round", not "never offer again".
    cancelled = fired.length === 0;
    remaining = [];
  }

  // Race an intent await across all remote reaction-menu participants:
  // the player owner (if any) + every secondary GM. Returns a combined
  // object whose .then/.catch race via Promise.race and whose .abort
  // cancels every individual await so orphaned awaits don't consume
  // future REACTION_CHOICE intents from the next reaction window.
  function armRemoteAwaits() {
    if (!channel) return null;
    const participantIds = [
      ...(ownerUserId ? [ownerUserId] : []),
      ...secondaryGmIds,
    ];
    if (!participantIds.length) return null;
    const awaits = participantIds.map((uid) => {
      try {
        return channel.awaitIntent(INTENTS.REACTION_CHOICE, {
          fromUserId: uid,
          timeoutMs: 30 * 60 * 1000,
        });
      } catch (e) {
        warn(`reaction[${trigger}]: awaitIntent(${uid}) threw`, e);
        return null;
      }
    }).filter(Boolean);
    if (!awaits.length) return null;
    return {
      abort(reason) { for (const a of awaits) try { a.abort?.(reason); } catch {} },
      then(fn) { return Promise.race(awaits).then(fn); },
      catch(fn) { return Promise.race(awaits).catch(fn); },
    };
  }

  let liveRender = null;
  const renderMenu = () => {
    if (!remaining.length) {
      closeMenusEverywhere();
      resolveClose();
      return;
    }
    // renderMenu re-runs after EVERY blade decision, so this is the hottest
    // broadcast in the director. Build the spec once (it was being rebuilt per
    // recipient) and ship it in a single emit addressed to the owner + every
    // secondary GM.
    const menuRecipients = [...(ownerUserId ? [ownerUserId] : []), ...secondaryGmIds];
    if (channel && menuRecipients.length) {
      try {
        channel.broadcastMenuOpen({
          targetUserIds: menuRecipients,
          menuSpec: buildPlayerMenuSpec(),
        });
      } catch (e) { warn(`reaction[${trigger}]: broadcastMenuOpen threw`, e); }
    }
    gmAnswer = null;
    if (channel && indicatorRecipients.length) {
      try {
        channel.broadcastMenuOpen({ targetUserIds: indicatorRecipients, menuSpec: buildIndicatorSpec() });
      } catch (e) { warn(`reaction[${trigger}]: broadcastMenuOpen(indicator) threw`, e); }
    }
    const remoteAwait = armRemoteAwaits();
    // One record per render, so a re-render (a late GM, below) can retire this
    // one: once `picked` is set its menu and remote awaits are ignored.
    const render = { remoteAwait, picked: false };
    liveRender = render;

    ReactionMenu.spawn({
      director, token,
      candidates: remaining,
      combatId,
      trigger,
      label: menuLabel,
      passLabel,
      disabledLabels: mergedDisabledLabels(),
      onPick: async (cand) => {
        if (render.picked) return;
        render.picked = true;
        try { remoteAwait?.abort?.("local-won"); } catch {}
        noteGmAnswer(game.user?.id, `used ${cand?.carrierName ?? "a reaction"}`);
        const keepGoing = await processDecision(cand);
        if (keepGoing) renderMenu();
        else { closeMenusEverywhere(); resolveClose(); }
      },
      onPass: async () => {
        if (render.picked) return;
        render.picked = true;
        try { remoteAwait?.abort?.("local-won"); } catch {}
        noteGmAnswer(game.user?.id, passLabel && /cancel/i.test(passLabel) ? "cancelled" : "passed");
        await processPass();
        closeMenusEverywhere();
        resolveClose();
      },
    });

    if (remoteAwait) {
      remoteAwait.then(async (intent) => {
        if (render.picked) return;
        render.picked = true;
        // Abort remaining awaits so orphaned remote windows don't consume
        // future REACTION_CHOICE intents from the next reaction window.
        try { remoteAwait.abort("remote-won"); } catch {}
        const body = intent?.body ?? {};
        // Acknowledge receipt to the picking player so their token menu cancels
        // its no-response re-spawn timer (the pick landed; the close /
        // rebroadcast follows). Only sent for picks we actually act on — a
        // stale/unknown rowKey is NOT acked, so the player's menu re-spawns and
        // they can pick again.
        const fromUid = intent?.fromUserId ?? null;
        const sendAck = () => {
          if (!fromUid || !channel) return;
          try {
            channel.broadcastMenuPatch({
              targetUserId: fromUid,
              patch: { kind: "reaction-menu-ack", combatId, tokenId: token.id },
            });
          } catch (e) { warn(`reaction[${trigger}]: ack broadcast threw`, e); }
        };
        if (body.decision === "pass") {
          sendAck();
          noteGmAnswer(fromUid, passLabel && /cancel/i.test(passLabel) ? "cancelled" : "passed");
          await processPass();
          closeMenusEverywhere();
          resolveClose();
          return;
        }
        const cand = remaining.find(
          (c) => c.rowKey === body.rowKey && c.carrierUuid === body.carrierUuid
        );
        if (!cand) {
          warn(`reaction[${trigger}]: remote REACTION_CHOICE rowKey ${body.rowKey} not found in remaining`);
          render.picked = false;
          return;
        }
        sendAck();
        noteGmAnswer(fromUid, `used ${cand.carrierName ?? "a reaction"}`);
        // A PLAYER or SUPPORT GM accepted remotely → route any secondary
        // picker in the chain (target pick, option menu) back to THEIR client
        // (mirrors the action-card pill's routeUserId guard). The host still
        // races its own copy, but it may be a headless client nobody watches.
        const remotePrompt = (fromUid && channel && fromUid !== game.user?.id)
          ? { channel, targetUserId: fromUid, combatId }
          : null;
        const keepGoing = await processDecision(cand, remotePrompt);
        if (keepGoing) renderMenu();
        else { closeMenusEverywhere(); resolveClose(); }
      }).catch((e) => {
        if (!/local-won|rearm|director-stop/.test(String(e?.message ?? e))) {
          warn(`reaction[${trigger}]: awaitIntent rejected`, e);
        }
      });
    }
  };

  // Cross-reactor stop signal — another reactor committed an
  // action-creating reaction. Stamp action-creating blades on MY menu
  // with "After {Actor}"; state-only blades + Pass stay clickable.
  // If every blade ends up stamped, the menu steps aside on its own
  // (deferForPeer, 2026-12-11: waiting for a manual Pass stalled the
  // window with nothing to answer). That is not a decline, so the
  // reactor gets a fresh menu on SRW re-entry after the action.
  //
  // Update path: in-place DOM mutation via ReactionMenu.updateDisabledLabels
  // (GM-side) + broadcastMenuPatch (player-side). NO despawn+respawn —
  // the entrance-animation replay was the jarring redraw we're avoiding.
  //
  // Source filter: ignore my own emit so the acting reactor doesn't
  // re-stamp itself.
  const stopHandler = async (ev) => {
    const sourceUuid = ev?.detail?.sourceReactorUuid ?? null;
    if (sourceUuid && sourceUuid === reactor.uuid) return;
    const actorName = ev?.detail?.actorName ?? "Someone";
    // "After Keren": the reaction is not gone, it is asked again once their
    // action has played (SRW re-entry re-offers it; it is not a decline).
    const blockLabel = `After ${actorName}`;
    let blockedCount = 0;
    for (const cand of remaining) {
      const key = `${cand.carrierUuid}::${cand.rowKey}`;
      // Already-stamped sources win (per merge priority: peer > used >
      // cost). If cost or used already covers this blade, peer-acting
      // adds no new info. Skip — keeps the existing stamp text.
      if (costBadges[key] || usedBadges[key]) continue;
      let isAC = false;
      try { isAC = await isActionCreatingCandidate(cand); }
      catch (e) { warn(`reaction[${trigger}]: classify on stop threw`, e); }
      if (isAC) {
        peerBadges[key] = blockLabel;
        blockedCount++;
      }
    }
    log(`reaction[${trigger}]: ${reactor.name} ${blockedCount} blade(s) blocked by "${actorName}"`);
    // GM-side: directly mutate the open menu's DOM (zero-churn).
    try {
      ReactionMenu.updateDisabledLabels({
        combatId, tokenId: token.id,
        disabledLabels: mergedDisabledLabels(),
      });
    } catch (e) { warn(`reaction[${trigger}]: GM-side updateDisabledLabels threw`, e); }
    // Player-side: send MENU_PATCH; their handler applies the same
    // in-place mutation. Best-effort — lag-resilient. The GM is
    // authoritative; the stale-click safeguard in processDecision
    // handles late clicks against now-stamped blades.
    const patchRecipients = [...(ownerUserId ? [ownerUserId] : []), ...secondaryGmIds];
    if (channel && patchRecipients.length) {
      try {
        channel.broadcastMenuPatch({
          targetUserIds: patchRecipients,
          patch: {
            kind: "reaction-menu-disabled",
            combatId,
            tokenId: token.id,
            disabledLabels: mergedDisabledLabels(),
          },
        });
      } catch (e) { warn(`reaction[${trigger}]: broadcastMenuPatch threw`, e); }
    }
    // Nothing left this reactor could answer right now, and a peer's action is
    // what blocked it: step aside on its own. The window would otherwise wait
    // on a menu of dead rows (the GM desk said "0 to answer", the acting
    // player saw "Waiting on Zarg") and the queued free action never started
    // until someone found the Pass (Dragon's Gate playtest 2026-12-11). Not a
    // decline: the blocked reaction is offered again after the action.
    // A reactor that still has a usable row keeps its menu open.
    if (blockedCount > 0) {
      const stamped = mergedDisabledLabels();
      const open = remaining.filter((c) => !stamped[`${c.carrierUuid}::${c.rowKey}`]);
      if (!open.length) await deferForPeer(actorName);
    }
  };
  _dispatchCoordinator.addEventListener("stop-others", stopHandler);
  // Step aside for a peer's action (see the end of stopHandler).
  const deferForPeer = async (actorName) => {
    const r = liveRender;
    if (!r || r.picked) return;
    r.picked = true;
    try { r.remoteAwait?.abort?.("local-won"); } catch {}
    log(`reaction[${trigger}]: ${reactor.name} waits for ${actorName}'s action (asked again after it)`);
    await processPass({ deferred: true });
    closeMenusEverywhere();
    resolveClose();
  };

  // A GM who joins (or first loads) while this menu is open was not online when
  // it opened: it was never sent to them and no answer from them is awaited.
  // With a headless host that left the battle waiting on a menu only the host
  // could see (user, 2026-10-22). Add them and re-open the menu for everyone.
  // A GM already on the list who reloads gets the cached menu replayed instead.
  const offHello = channel?.onPeerHello?.(({ userId }) => {
    const u = game.users?.get(userId);
    if (!u?.isGM || userId === game.user?.id || secondaryGmIds.includes(userId)) return;
    secondaryGmIds.push(userId);
    log(`reaction[${trigger}]: ${u.name} joined while ${reactor.name}'s menu is open — re-opening it for them`);
    const r = liveRender;
    if (!r || r.picked) return;      // a pick is in flight: its re-render includes them
    r.picked = true;
    try { r.remoteAwait?.abort?.("rearm"); } catch {}
    renderMenu();
  }) ?? null;

  // The owner is gone: Pass for them. Pass is window-scoped (see processPass), so
  // nothing is lost and the reaction is offered again next time.
  const passForOwner = async (why) => {
    const r = liveRender;
    if (!r || r.picked) return;
    r.picked = true;
    try { r.remoteAwait?.abort?.("local-won"); } catch {}
    log(`reaction[${trigger}]: passing for ${reactor.name}'s owner (${why})`);
    await processPass();
    closeMenusEverywhere();
    resolveClose();
  };
  const stopAwayWatch = watchGone(ownerUserId, () => {
    ui.notifications?.info(`${userDisplayName(ownerUserId)} is away: passed ${reactor.name}'s reaction.`);
    return passForOwner("away");
  });
  const stopWait = trackWait({
    userId: ownerUserId, label: `${reactor.name}'s reaction`,
    actions: [{ id: "pass", label: "Pass", run: () => passForOwner("GM") }],
  });

  try {
    renderMenu();
    await closed;
  } finally {
    stopAwayWatch();
    stopWait();
    _dispatchCoordinator.removeEventListener("stop-others", stopHandler);
    try { offHello?.(); } catch {}
  }
  // `deferred` is gone — the auto-close-on-allDisabled branch was
  // removed in favor of always keeping the menu open with stamped
  // blades. Callers that read `deferred` will get undefined (truthy-
  // false), which matches the old "not deferred" case.
  return { cancelled, fired };
}

// ── Unleash ─────────────────────────────────────────────────────────────
//
// Unleash has no field of its own: the keyword is text, and False Appearance
// doesn't even carry the link. What every one of them IS, mechanically, is a
// `force` conflict_start row whose chain creates an action (Dreadwyrm Descent,
// Explosive Entrance, False Appearance).
//
// Order (user ruling, 2026-11-01):
//   - after the other forced rows, so Protect / Rampart / gear are up for the hit;
//   - before any ask reaction, so High Speed is decided after seeing the result;
//   - higher static Initiative Score (`props.init`, never rolled) first. No score
//     (a PC) counts as 0, after the monsters; PC die sizes are not on that scale;
//   - ties by spawn order, so a rewind or reload replays the same order;
//   - one actor's several Unleashes run back to back, by item sort, then name.
// One at a time: the next is only fired once the last has fully resolved, so its
// conditions and checks read the battlefield that Unleash left behind.
async function isUnleashCandidate(cand) {
  if (cand?.mode !== "force") return false;
  return isActionCreatingCandidate(cand);
}

// Fire the next Unleash due, or return null when none is left. The caller drains
// whatever it queued before calling again. `attempted` guards the caller's loop
// if the fired-set write fails: without it the same row would be picked forever.
export async function dispatchNextUnleash({ director, payload: extraPayload = null, attempted = null } = {}) {
  if (!director) return null;
  const trigger = "conflict_start";
  const { findPassiveCandidates, firePreAcceptedCandidate } = await getSkillEffectsExtras();
  // A FRESH payload per fire: roll_dice / group_check cache their vars on it, so
  // sharing one would hand a second Unleash the first one's result.
  const payload = buildStandalonePayload(director, trigger, extraPayload);
  const scene = director?.dCombat?.scene ?? null;
  const scope = scopeKeyFor(trigger, payload);
  const firedSet = scene ? readFiredSet(scene, scope) : new Set();

  const pending = [];
  const reactors = await collectReactors(director);
  for (let spawn = 0; spawn < reactors.length; spawn++) {
    const { actor } = reactors[spawn];
    let candidates = [];
    try {
      candidates = await findPassiveCandidates({ casterActor: actor, trigger, payload });
    } catch (e) {
      warn(`dispatchNextUnleash: findPassiveCandidates threw for ${actor?.name}`, e);
      continue;
    }
    for (const c of candidates) {
      const key = entryKey(actor.uuid, c.rowKey, c.carrierUuid);
      if (firedSet.has(key) || attempted?.has(key)) continue;
      if (!(await isUnleashCandidate(c))) continue;
      const item = actor.items?.get?.(String(c.carrierUuid ?? "").split(".").pop()) ?? null;
      pending.push({
        actor, candidate: c, key, spawn,
        init: readEnemyInitScore(actor) ?? 0,
        sort: Number(item?.sort ?? 0) || 0,
        name: String(c.carrierName ?? ""),
      });
    }
  }
  if (!pending.length) return null;
  pending.sort((a, b) => (b.init - a.init) || (a.spawn - b.spawn) || (a.sort - b.sort) || a.name.localeCompare(b.name));

  const { actor, candidate, key, init } = pending[0];
  attempted?.add(key);
  let chainResult = null;
  try {
    chainResult = await firePreAcceptedCandidate({ director, casterActor: actor, candidate, payload });
    log(`Unleash: "${candidate.carrierName}" for ${actor.name} (init ${init}, ${pending.length - 1} more due)`);
    if (SimMode.active) {
      Journal.write("reaction-fired", `${actor.name}: ${candidate.carrierName} [${trigger}]`, { phase: "unleash", init });
    }
  } catch (e) {
    warn(`dispatchNextUnleash: "${candidate.carrierName}" threw for ${actor.name}`, e);
  }
  if (scene) {
    await appendFired(scene, scope, {
      reactorUuid: actor.uuid, rowKey: candidate.rowKey, carrierUuid: candidate.carrierUuid,
      decision: "auto",
    });
  }
  return { actor, candidate, chainResult };
}

// Dispatch a standalone trigger across every live reactor. Each reactor's
// menu fires concurrently; the Promise resolves only when ALL reactors
// have resolved their menu (block-the-FSM semantics).
//
// `restrictTo` (optional): when present, only this reactor actor is
// considered — used by turn_start/turn_end to fire only for the
// acting combatant.
export async function dispatchStandaloneTrigger({ director, trigger, restrictTo = null, payload: extraPayload = null, phase = null } = {}) {
  if (!director || !trigger) return 0;
  // includeField: scene-wide effects react to lifecycle beats too (a hazard's
  // round_end tick, a weather that flips at round_start). Skipped on the ask
  // pass by dispatchReactionMenu (the Field has no menu surface).
  let reactors = await collectReactors(director, { includeField: phase !== "ask" });
  if (restrictTo) {
    const wantedUuid = String(restrictTo?.uuid ?? "");
    reactors = reactors.filter((r) => r.actor?.uuid === wantedUuid);
  }
  if (!reactors.length) return 0;

  const payload = buildStandalonePayload(director, trigger, extraPayload);
  const scene = director?.dCombat?.scene ?? null;
  const scope = scopeKeyFor(trigger, payload);
  const triggerLabel = labelForTrigger(trigger);

  const dispatchOne = ({ actor, token }) =>
    dispatchReactionMenu({
      director,
      reactor: actor,
      token,
      trigger,
      payload,
      label: triggerLabel,
      passLabel: "Pass",
      scope,
      scene,
      phase,
      holdUnleash: phase === "forced" && trigger === "conflict_start",
    }).catch((e) => {
      warn(`dispatchStandaloneTrigger[${trigger}]: reactor ${actor?.name} threw`, e);
      return { cancelled: true, fired: [] };
    });
  // FORCED pass: strictly SEQUENTIAL (reaction-architecture Rule 2 — decisions
  // apply in order, each next reactor re-gates against fresh state). A parallel
  // fan-out here let one reactor's auto-fired chain MUTATE another reactor
  // mid-dispatch (Lingering Scorn's pop writes debuff AEs onto sibling souls
  // whose own discovery was in flight) — the raced dispatch threw and was
  // silently swallowed by the per-reactor catch, so that reactor just skipped
  // the window ("inconsistent" Half-Life ticks/pops, 2026-07-16). Ask-mode
  // menus stay parallel: multiple players deciding simultaneously is the
  // designed first-to-click flow, and ask menus don't auto-mutate state.
  let results;
  if (phase === "forced") {
    results = [];
    for (const r of reactors) results.push(await dispatchOne(r));
  } else {
    results = await Promise.all(reactors.map(dispatchOne));
  }
  const involved = results.filter((r) => r.fired.length || !r.cancelled).length;
  log(`dispatchStandaloneTrigger[${trigger}]: ${results.length} reactor(s) processed`);
  return involved;
}

// Dispatch a FORCED-only trigger to an EXPLICIT list of actors, with no
// director and no combat — the out-of-conflict counterpart to
// dispatchStandaloneTrigger.
//
// dispatchStandaloneTrigger sources its reactors from
// `director.dCombat.combatants` and drops anyone without a canvas token,
// because it may need to hang a menu over them. Out of conflict neither
// exists: at a Rest there is no combat at all, and a camp scene carries no PC
// tokens. So the CALLER supplies the actor list, and only auto-fire rows
// (`on` / `force`) run — with no surface to ask on, an `ask` row has nowhere
// to go and is left alone rather than silently auto-accepted.
//
// No `scope` / `scene` idempotency: those keys are round/turn-shaped and are
// cleared at combat end, so they mean nothing here. That makes idempotency the
// CALLER's job — RestAPI.perform runs once per rest, on the primary GM only.
//
// SEQUENTIAL per [[reaction-architecture]] Rule 2: each reactor re-gates
// against state the previous one may already have written. A parallel fan-out
// is the exact shape that let one auto-fired chain mutate a sibling mid-
// discovery (see the note in dispatchStandaloneTrigger).
//
// Returns the flat list of `{ reactorUuid, reactorName, candidate }` that fired.
export async function dispatchForcedTriggerForActors({
  trigger,
  actors = [],
  payload: extraPayload = null,
} = {}) {
  if (!trigger || !actors.length) return [];

  const fired = [];
  for (const actor of actors) {
    if (!actor) continue;
    // A FRESH payload per actor. makeChainContext stores the payload BY
    // REFERENCE, and roll_dice both writes `payload._chainVars[var]` and
    // short-circuits on it ("already captured; skipping roll"). Sharing one
    // object across the party means actor #2's 1d6 silently inherits actor #1's
    // result whenever two rows happen to use the same prompt_var — and this
    // trigger is party-wide bookkeeping, so same-named vars are the natural
    // authoring outcome, not an exotic case.
    const payload = {
      trigger,
      // Declared explicitly rather than left absent: an omitted field reads as
      // 0/blank downstream, and for several gates that is the PERMISSIVE answer.
      round: null,
      sourceActorUuid: null,
      sourceTokenUuid: null,
      ...(extraPayload ?? {}),
    };
    try {
      const res = await dispatchReactionMenu({
        director: null,
        reactor: actor,
        token: null,
        trigger,
        payload,
        phase: "forced",
      });
      for (const c of res?.fired ?? []) {
        fired.push({
          reactorUuid: actor.uuid,
          reactorName: actor.name,
          candidate: c,
          // Did the chain actually APPLY? See the annotate-don't-filter note in
          // dispatchReactionMenu's auto-fire loop.
          applied: c?.chainOk !== false,
          reason: c?.chainReason ?? null,
        });
      }
    } catch (e) {
      warn(`dispatchForcedTriggerForActors[${trigger}]: reactor ${actor?.name} threw`, e);
    }
  }
  const appliedCount = fired.filter((f) => f.applied).length;
  log(`dispatchForcedTriggerForActors[${trigger}]: ${actors.length} actor(s) scanned, ` +
      `${fired.length} reaction(s) dispatched, ${appliedCount} applied`);
  for (const f of fired.filter((x) => !x.applied)) {
    warn(`dispatchForcedTriggerForActors[${trigger}]: "${f.candidate?.carrierName}" on ` +
         `${f.reactorName} matched but applied NOTHING (${f.reason ?? "unknown"})`);
  }
  return fired;
}

// Clear every reaction menu + indicator spawned by the standalone
// dispatcher. Called from FSM teardown (Stopped.onEnter) so menus
// don't linger past combat end, AND from director-boot's stop() so
// rewind tears down menus even when the FSM transition can't fully
// unwind (mid-await dispatch). Lazy-imports so a probe / harness sees
// the live source (matches dispatchStandaloneTrigger's lazy pattern).
export async function clearAllStandaloneMenus() {
  const ReactionMenu = await getReactionMenu();
  try { ReactionMenu.despawnAll(); } catch {}
  try {
    const ri = await import(hotUrl("./reaction-indicator.js"));
    ri.ReactionIndicator.despawnAll();
  } catch (e) { warn("clearAllStandaloneMenus: indicator despawn threw", e); }
}

// Clear the standaloneFired idempotency flag on a scene. Invoked via
// persistence.clearAllDirectorStateFlags alongside directorState +
// directorHistory so a finished battle leaves no state behind.
export async function clearStandaloneFiredFlag(scene) {
  if (!scene) return;
  try {
    if (scene.getFlag(STANDALONE_FLAG_NS, STANDALONE_FLAG_KEY)) {
      await scene.unsetFlag(STANDALONE_FLAG_NS, STANDALONE_FLAG_KEY);
    }
  } catch (e) {
    warn("standalone-reactions: clearStandaloneFiredFlag failed", e);
  }
}
