// Intent type constants.
// Every event that enters director.dispatch() carries one of these as `type`.
// Adding a new intent requires updating both this enum AND the transition
// table in states.js — they're meant to stay in sync.

export const INTENTS = Object.freeze({
  // External — sent by API caller / GM
  START_COMBAT:    "START_COMBAT",
  STOP_COMBAT:     "STOP_COMBAT",

  // External — sent by Turn UI on the GM's client
  DECLARE_COMMAND: "DECLARE_COMMAND",   // body: { command: "Attack" | "Guard" | ... }

  // External — sent by a player client when they finish composing an
  // action locally (composeAction.js). Carries the entire commit bundle
  // so the GM doesn't have to ask back per-pick. See
  // [[director-player-driven-input]].
  ACTION_COMPOSED: "ACTION_COMPOSED",   // body: { bundle: {...} }

  // External — sent by a player client when they click "Take Action" on
  // one of their owned combatants in the turn picker. GM-side TURN_START
  // races this against its own local picker click; whoever clicks first
  // wins.
  TURN_COMBATANT_PICKED: "TURN_COMBATANT_PICKED", // body: { combatantId: string }

  // External — sent by Target Picker
  TARGET_PICKED:   "TARGET_PICKED",     // body: { targetTokenUuids: string[] }
  TARGET_BACK:    "TARGET_BACK",        // user wants to re-pick command

  // External — sent by Action Card buttons (GM-local OR player-owner
  // via socket). Carry no body — the FSM reads ctx.actionResult.
  CONFIRM_ACTION:  "CONFIRM_ACTION",
  CANCEL_ACTION:   "CANCEL_ACTION",

  // External — sent by a SUPPORT GM's mirror action card when they hand-edit a
  // value on it (accuracy total, a target's hit/miss, damage, DEF/MDEF). The
  // host GM (the client holding `_instance`) is the sole writer: it validates
  // the sender is a GM, merges the patch into ar.gmOverride, re-runs the shared
  // recompute, and broadcasts the resulting delta back to every client — so the
  // support GM sees their own edit only once the host has echoed it. Rejected
  // outright from non-GM senders. See gm-card-override.js.
  // Body: { patch: { accuracyTotal?, perTarget?: { <tokenUuid>: { hit?, damage?, defense? } }, reset? } }
  // A null field value CLEARS that override; `reset: true` drops all of them.
  // awaitIntent-only — never reaches the FSM transition table.
  EDIT_CARD: "EDIT_CARD",

  // External — sent by the owner player's mirror card when they click
  // Invoke Trait or Invoke Bond. GM-side postActionCard validates, pays
  // FP/UP, rerolls, patches its DOM, then broadcasts the updated result
  // back via action-card-invoke-update MENU_OPEN.
  // Body: { type: "trait"|"bond", choice?: "A"|"B"|"AB", bondIndex?: number }
  INVOKE_CHOICE: "INVOKE_CHOICE",

  // External — sent by the owner player's mirror card the moment they OPEN an
  // invoke HUD (before they've picked anything). The GM relays this as a
  // read-only "invoke-hud-spectator" MENU_OPEN to every OTHER active client so
  // the table sees the dimmer/aura/panel + hears the cue while the actor is
  // still deciding. Paired with INVOKE_HUD_CLOSE (cancel) or INVOKE_CHOICE
  // (commit), either of which tears the spectator HUD down.
  // Body: { type: "trait"|"bond" }
  INVOKE_HUD_OPEN: "INVOKE_HUD_OPEN",

  // External — sent by the owner player's mirror card when they DISMISS an
  // invoke HUD without committing (cancel / toggle-off). GM tears down the
  // spectator HUD on all other clients. Body: { type: "trait"|"bond" }
  INVOKE_HUD_CLOSE: "INVOKE_HUD_CLOSE",

  // External — high-frequency selection echo while the actor navigates an open
  // invoke HUD (Phase 2 live-selection): die toggles (trait) or row focus
  // (bond), BEFORE committing. The GM relays it as an "invoke-hud-spectator-
  // select" MENU_PATCH (uncached, in-place) so spectators watch the choice
  // being made. Body: { type: "trait", sel: { a, b } } | { type: "bond", sel: { idx } }
  INVOKE_HUD_SELECT: "INVOKE_HUD_SELECT",

  // External — sent by Reaction UIs (pill on action card OR token-
  // anchored menu) when a player owner clicks Apply / Skip / Pass /
  // a specific reaction blade. Two body shapes share this intent type:
  //
  //   Pre-resolve pill click (action-card.js):
  //     { rowKey, carrierUuid, decision: "apply" | "skip" }
  //   Standalone / post-resolve menu click (standalone-reactions.js,
  //   reaction-menu-player.js):
  //     { reactorActorUuid, rowKey, carrierUuid, decision: "apply" | "pass" }
  //
  // The optional `reactorActorUuid` lets multi-reactor dispatch route
  // a player's click back to the correct GM-side awaitIntent. Older
  // handlers that ignore the field still work — the pill flow has
  // historically been single-reactor (caster = reactor).
  REACTION_CHOICE: "REACTION_CHOICE",

  // External — sent by a player client while they hold one of their reaction
  // cards in a drag (reaction-hand.js / reaction-drag.js), and again when they
  // let go. Body: { rowKey, carrierUuid, on }. Display only: the host relays it
  // to the other players as a "holding" pill-update so the ally's small card
  // glows; nothing is decided. A separate type ON PURPOSE: the REACTION_CHOICE
  // handlers map any decision they don't know to "skip". An older host has no
  // awaiter for this, so it falls to director.dispatch and is dropped.
  REACTION_HOLD: "REACTION_HOLD",

  // External — sent by a player client to return the result of a secondary
  // picker (target selection / option-menu) the GM routed to them mid-
  // reaction. Body: { requestId, value }. Resolved by a GM-side awaitIntent
  // inside remote-pick.js (remotePick); never reaches the FSM transition
  // table. See [[director-player-driven-input]] + remote-pick.js.
  REMOTE_PICK_RESULT: "REMOTE_PICK_RESULT",

  // External — sent by the acting actor's owner when they confirm/cancel the
  // pre-roll Attribute-die swap picker (Psychokinesis et al.) the GM routed to
  // them. GM-side rollCheck (check.js) races this against its own local picker.
  // Body: { swaps: [{ slot:"A1"|"A2", from, to }] } (empty = kept the roll).
  // awaitIntent-only — never reaches the FSM transition table.
  DIE_SWAP_PICKED: "DIE_SWAP_PICKED",

  // External — sent by a Chimerist's owner when they answer the Spell Mimic prompt
  // (chimerist/mimic-battle.js) the GM routed to them at the end of RESOLVE.
  // Body: { token, answer: { pick, quiet, roll?, forgetKeys?, keepSeen? } }.
  // awaitIntent-only — never reaches the FSM transition table.
  MIMIC_ANSWERED: "MIMIC_ANSWERED",

  // External — sent by the Soul Steal action owner when they close the shared
  // loot-result overlay. The result is broadcast to EVERY client (read-only for
  // non-owners); only the GM or the owner can close it, and either unblocks the
  // GM-side RESOLVE await. awaitIntent-only — never reaches the FSM table.
  SOUL_STEAL_CLOSED: "SOUL_STEAL_CLOSED",

  // External — sent by GM or API to skip the currently playing animation
  // and advance directly to RESOLVE. Also acts as the transition key when
  // the animation controller is already null (i.e. gate already resolved).
  SKIP_ANIMATION:  "SKIP_ANIMATION",

  // Universal escape hatch
  ABORT:           "ABORT",

  // Internal — generated by Director
  TIMEOUT:         "TIMEOUT",
  INTERNAL_DONE:   "INTERNAL_DONE",     // emitted by a synchronous state to advance
  TRIGGER_EMIT:    "TRIGGER_EMIT",      // a reaction trigger fired from RESOLVE
});

export const ALL_INTENT_TYPES = new Set(Object.values(INTENTS));

export function isValidIntent(intent) {
  return !!intent && typeof intent === "object" && ALL_INTENT_TYPES.has(intent.type);
}
