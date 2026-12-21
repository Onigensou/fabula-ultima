/**
 * Battle Director — canonical trigger registry.
 *
 * Gap 4 from the canon-hardening retrospective. Triggers were
 * fragmented across three places (reaction-config-schema.md,
 * reaction-config-lint's DIRECTOR_TRIGGERS, director-boot's
 * DIRECTOR_BRIDGED_TRIGGERS); when a new trigger landed, all three had
 * to be updated by hand and it was easy to forget one — silent dispatch
 * drift was the result.
 *
 * Now: this module is the single source of truth for which triggers the
 * director understands. Both director-boot.js and reaction-config-lint.js
 * read from here.
 *
 * Two flavors:
 *
 *   • DIRECTOR_NATIVE_TRIGGERS — fired directly by director engine code
 *     (e.g. firePassiveTriggers calls from state-handlers.js). Not in
 *     the legacy `oni.ReactionTriggers` registry.
 *
 *   • LEGACY_BRIDGED_TRIGGERS — emitted by the legacy reaction system on
 *     the `oni:reactionPhase` Hook; director-boot subscribes and routes
 *     them through firePassiveTriggers so director skills can react to
 *     them too. These ARE in `oni.ReactionTriggers`.
 *
 * Adding a trigger:
 *   1. Add to the appropriate set below.
 *   2. Add a case to skill-effects.js's firePassiveTriggers / matcher
 *      if the payload shape needs custom handling.
 *   3. Run a template-surgery migration if the CSB sheet should offer
 *      it as a select-column option (otherwise authors can't write
 *      it from the editor).
 *   4. Update docs/reaction-config-schema.md's trigger table.
 *
 * Also published on `globalThis.FUCompanion.api.directorTriggers` so
 * classic-script consumers (like reaction-config-lint) can read without
 * needing dynamic import.
 */

export const DIRECTOR_NATIVE_TRIGGERS = new Set([
  // Cost-substitution: caster declares an action whose cost exceeds the
  // declared resource pool. Vismagus listens to convert MP→HP.
  "caster_short_on_mp",
  // After a successful spell resolve (Spell type checks). Spiritual
  // Magic + Heart-of-Light style passives chain off this.
  "creature_completes_spell",
  // Post-resolve attack hook — fires ONCE per Attack action after all
  // per-target creature_deals_damage fires. Carries allTargetsHit so
  // "if all targets hit, do X" passives (e.g. Centauros Blazing Sweep
  // repeat) can gate on a single clean event rather than per-target fires.
  "creature_completes_attack",
  // Pre-resolve item hook — fires DURING the Item action card so a player can
  // react before the item resolves (pills on the card). Action-level, once per
  // action. Payload carries actionKind/actionName + targets. The post-resolve
  // counterpart is `creature_completes_item`.
  "creature_uses_item",
  // Post-resolve item hook — fires ONCE after a creature uses an Item (the
  // Item action, items-as-skill-shaped). Lets reactions hook "when a creature
  // uses an item". Payload carries actionKind/actionName + targets.
  "creature_completes_item",
  // Unified post-resolve hook — fires ONCE per action (Attack / Spell / Skill)
  // that caused at least one creature to LOSE HP, regardless of action kind.
  // Distinct from creature_lose_resource (per HP-loss EVENT, so multi-target
  // fires N times) and from the kind-specific completes_attack/spell/item: this
  // is the "after you cause a creature to lose HP, once per action" primitive.
  // Payload carries actionKind + the HP-losing target list (targetActorUuids /
  // targetTokenUuids) so ACTION_IS_SPELL and ANY_TARGET_HAS_<STATUS> resolve.
  // First consumers: Consume (spell + weapon loadout) and Fear Is the Key.
  "creature_completes_action",
  // Fires ONCE per action of ANY kind (hit or miss, damage or not), observer-aware: Trap Card ("after an enemy
  // performs an action") and High or Low (your check crit / fumbled, ATTACK_IS_CRIT / ATTACK_IS_FUMBLE).
  "creature_finishes_action",
  // "A specific skill (or reaction) completed" hook — fires when a NAMED skill
  // resolves, so follow-up combos ("after you use <Skill>, you may …") are
  // authorable as DATA via the `reaction_source_skill` name filter. Generic:
  // the engine never branches on a skill name — the row carries it. The payload
  // forwards the completing skill's name + its context (for a reaction-skill like
  // Crossfire, the reacted-to attack's attacker / accuracy Result / weapon range)
  // so downstream gates (ATTACK_CHECK_RESULT, ATTACK_IS_RANGED, trigger_actor)
  // resolve. First consumer: Bullet Break (after Crossfire negates). When emitted
  // from within an action-card reaction window, it is injected into that card's
  // pill list by the reactive re-derive (see action-card recomputeTargetPreviews).
  "creature_completes_skill",
  // Pre-resolve attack damage hook — fires per-target AFTER COMPUTE has
  // locked rawDamage + affinity but BEFORE the action card commits the
  // damage. Reactions matching this trigger surface as pre-resolve
  // pills on the action card; accepted effects can modify rawDamage
  // (via effect_kind: "add_damage" et al.), and RESOLVE recomputes
  // post-affinity `damage` before applyDamageToTarget runs. Used by
  // Cheap Shot's "deal extra damage when hitting a single statused
  // target" pattern. Per the user's locked timing rule: reactions that
  // manipulate action values fire pre-resolve (action card), not post.
  // The post-resolve `creature_deals_damage` trigger stays for
  // Drain-Spirit-style grants that fire after damage commits.
  "creature_will_deal_damage",
  // Performer-side "I acted" hook — fires DURING the action card, scanned twice
  // at CONFIRM (once for the action-taker's own riders, once over bystanders who
  // can react to someone else acting). Barrage / Adversity / Divination.
  "creature_performs_action",
  // Defender-side "something targeted me" hook — fires DURING the action card,
  // scanned per target × per combatant, plus a mid-card re-derive for creatures
  // dragged in by a redirect / add_target. Protect / Ninja Log / Stubborn Scion.
  //
  // Both of these were absent from this file entirely until 2026-08-02 while
  // driving three of the seven card scans. The lint never flagged it because its
  // vocabulary is the UNION of this set and the legacy `oni.ReactionTriggers`
  // registry, which already carried them — so this is a consistency fix, not a
  // behavioural one.
  "creature_targeted_by_action",
  // Post-Guard trigger — fires once per Guard action with whether the
  // guarder covered an ally. Bodyguard (Guardian Core RAW p.197) listens
  // with `didCoverAlly === true` to apply RS-to-all-affinities AE to the
  // covered ally. Future reactions: Hawkeye's `!didCoverAlly` gate, etc.
  // Payload shape:
  //   { guarderUuid, didCoverAlly, coveredAllyUuid, coveredAllyTokenUuid,
  //     guarderTokenUuid, targets, targetTokenUuids }
  // The `targets`/`targetTokenUuids` carry the covered ally's token UUID
  // (when present) so `target_ref: "action_targets"` in the apply_ae chain
  // resolves cleanly.
  "creature_guards",
  // A cover WITHOUT the Guard action (Protective Strike: "cover an ally as though you took the Guard action"). Fired
  // on the coverer (slayer/slayer-rows.js runCover), same payload shape as creature_guards (didCoverAlly, the covered
  // ally in targets). Guard itself does NOT fire it, so a row on both never doubles. First consumer: Paladin Armor.
  "creature_covers",
  // Cast X: a Cast was declared (cost paid, targets locked). The going-off moment
  // has no hook of its own: it is a normal action with the normal hooks.
  "creature_starts_casting",
  // Resource-ledger triggers — the SINGLE post-commit event family for any
  // resource value moving (HP, MP, IP, FP, zero_power, shield, zenit, enmity).
  // "Damage" is NOT a separate event family — it's a `cause` of a loss (the
  // payload carries cause: damage|hazard|cost|drain|grant|heal + attacker
  // context when cause==damage). `damage` = creature-inflicted attack;
  // `hazard` = Burn/Poison/environment (deal_damage default), which must NOT
  // trip player-inflicted-damage reactions. Reactions filter via reaction_resource_filter
  // + reaction_cause_filter. Fired (subject = the creature whose resource
  // changed) from every BD commit point: the damage loop, consume_resource,
  // grant, and applyToActor. NOTE: attacker-side `creature_deals_damage` stays
  // separate (it's not a resource change on the actor), as does the PRE-commit
  // damage-adjustment layer (Guard/DR/Mercy reduce before the write).
  "creature_lose_resource",
  "creature_gain_resource",
  // Status-ledger triggers — fired (subject = the creature whose status changed)
  // when an AE that represents a status lands/leaves during a settle. The
  // built-in crisis reactor emits these when it applies/removes the Crisis AE,
  // so reactions (On the Hunt: "when an enemy enters Crisis") can chain off them.
  "creature_status_applied",
  "creature_loses_status",
  // Defeat hook — fired (subject = the defeated creature) when a creature is
  // reduced to 0 HP / shattered. Observer-aware (LEDGER_FAMILY): an onlooker
  // reacts to ANOTHER creature's defeat, gated by condition_formula. First
  // consumer: Phantasmal Echo (recover MP when MY phantasm is shattered, gated
  // by SUBJECT_IS_MY_PHANTASM). Queued onto the resource ledger by destroy_summon.
  "creature_defeated",
  // Knockout revive (Auto-Life / Reraise) — fired by the defeat reactor for the
  // KO'd creature ITSELF, after the KO status lands, only while it holds such a
  // row (knockout-revive.js). Side wipe and Soldier/Elite removal wait for it.
  "creature_knocked_out",
  // Stays down — fired by the defeat reactor for a creature still at 0 HP after
  // the KO and every immediate revive (onlooker heal, Auto-Life). Subject = the
  // downed creature; OBSERVERS only (its own rows never answer it). The side wipe
  // waits for it (stays-down.js). First consumer: Nidhogg's Zero Trigger: Nox Servant.
  "creature_stays_down",
  // Standalone phase triggers — fire outside any action card and don't
  // manipulate an active action's values. Examples per RAW: High Speed
  // ("at the start of a conflict, you may spend 10 MP and..."),
  // Sentinel ("at the start of your turn..."), etc. UI: token-anchored
  // reaction-menu blade list (legacy reaction-buttonUI pattern); user
  // confirmed direction 2026-05-29. Dispatch from director FSM
  // transitions — see [[reaction-menu-on-token]].
  "conflict_start",
  "conflict_end",
  "round_start",
  "round_end",
  "turn_start",
  "turn_end",
  // Out-of-conflict lifecycle — fires ONCE when the party finishes a Rest, from
  // camp-system's RestAPI.perform (after the HP/MP restore, the temporary-AE
  // sweep and the campRestCharges tick, so rows see the POST-rest state).
  // Party-level: nobody "did" it, so the payload carries no subject and
  // `reaction_source` is meaningless on these rows — same as conflict_start.
  // The payload carries `partyActorUuids` (the whole resting party).
  //
  // FORCED-ONLY, and this is a hard property of where it fires, not a
  // simplification: at a Rest there is no conflict, no director instance, and
  // the camp scene carries no PC tokens to anchor a menu to. It dispatches
  // through dispatchForcedTriggerForActors with `phase: "forced"`, so only
  // `on` / `force` rows run. An `ask` row authored against party_rested will
  // NEVER surface a blade — it will simply do nothing, silently.
  "party_rested",
  // Out-of-conflict lifecycle — fires ONCE when a new play SESSION begins.
  // RAW "at the end of each session" / "at the beginning of each session"
  // clauses ride this (Hina's Instability decay, Keren's bodyguard Fatigue
  // recovery, Lucky Seven's reset to 7).
  //
  // Fired at session START, not end, on purpose: a session's END cannot be
  // observed — groups stop by closing the tab, not by clicking anything. A
  // start-of-session fire discharges the previous session's end-of-session
  // clause before anyone rolls, which is the same table outcome and is
  // actually knowable. It also fires whether or not the party ever camped.
  //
  // Boundary detection is currently MANUAL: the GM presses the Start Session
  // control (scripts/session-system/). An automatic detector (idle-gap +
  // save-load) can bump the same dispatch later without touching these rows.
  //
  // FORCED-ONLY for the same reason as party_rested — see that entry.
  "session_started",
  // Equip lifecycle — fire (subject = the wearer) when a gear item's isEquipped
  // flips, emitted by a standing updateItem hook. Let a gear `_skill` arm/clean up
  // its own state declaratively (Apple o' Archer: arm the ranged-taunt aura on
  // equip, remove it on unequip). The unequip trigger reaches the just-removed
  // item's `_skill` via a containerReactionInPlay bypass (the equip gate is already
  // false by the time it fires — mirrors the used-weapon bypass).
  "creature_equips_item",
  "creature_unequips_item",
  // Weapon transform (Lionheart, 2026-11-21) — fired by equipment-swap.applyWeaponForm
  // after a transforming weapon changes form in combat (subject = the wielder).
  // Payload: transformedItemUuid, formIndex, fromFormIndex (→ TRANSFORMED_TO_FORM).
  "creature_transforms_weapon",
  // Floralist (2026-12-21) — a magiseed left the Floralist's garden (full Growth Clock, Graft, Wrathful
  // Carnation's uproot). Fired by floralist-garden.seedLeaves on the Floralist alone (subject = self), as a
  // token-menu / hand window: Tree of Life and Greater Chloromancy are dealt there as reaction cards.
  // Payload: seedId, seedName, why (bloom | graft | uproot).
  "magiseed_leaves_garden",
  // Soul Tithe (Fragment Eater, 2026-11-19) — a Soul Fragment was destroyed for
  // any reason except battle-end cleanup (party kill, eaten, Beheading). Fanned
  // out to every combatant by defeat-reactor.emitBattlefieldObjectTrigger;
  // payload carries fragmentHp (→ FRAGMENT_HP). The Nox Priest's Soul Siphon.
  "soul_fragment_destroyed",
]);

export const LEGACY_BRIDGED_TRIGGERS = new Set([
  "creature_performs_check",
  "creature_fumbles_check",
  // Fires when a reactive INTERVENTION during check resolution changes a
  // check's numbers — reroll / die-swap / +accuracy / −DEF·MDEF / invoke.
  // (Passive statuses baked into the base roll do NOT count — only an
  // "action that changes the check".) Payload carries before/after number
  // snapshots, the causer (who applied it), the mechanism (which effect),
  // and resultChanged (did pass/fail or any per-target miss↔hit flip). The
  // generalisation of the retired `creature_check_outcome_flipped`, which
  // only fired on an open-check pass↔fail; consumers gate the result-change
  // case via the CHECK_RESULT_CHANGED identifier. First consumer: Zero
  // Trigger: Foresight (CHECK_ADJUSTED_BY_ME && CHECK_RESULT_CHANGED).
  "creature_check_adjusted",
  "creature_recovers_hp",
  "creature_recovers_mp",
  "creature_lose_mp",
  // An Opposed Check (contest) ended and the subject LOST it; causeActorUuid = the
  // winner. Emitted by check-requester (ONI.Contest + contest_check's silent path).
  // First consumer: Psychic Backlash (TFA Esper), "after an enemy succeeds on an
  // Opposed Check against you" (reaction_damage_source enemy reads the winner).
  "creature_loses_opposed_check",
]);

// Standalone triggers — fire independent of any action card. Used by
// the upcoming token-anchored reaction-menu UI to know when to spawn
// blade lists vs. attach pills to a card. Membership reads from the
// runtime registry at boot.
export const STANDALONE_TRIGGERS = new Set([
  "party_rested",
  "session_started",
  "conflict_start",
  "conflict_end",
  "round_start",
  "round_end",
  "turn_start",
  "turn_end",
  "creature_equips_item",
  "creature_unequips_item",
  "creature_transforms_weapon",
  "magiseed_leaves_garden",
]);

// ── Phase classification — single source of truth for UI routing ────
//
// Locked 2026-05-30: the reaction system runs TWO co-existing UIs,
// not one. Each trigger declares which phase it belongs to.
//
// This map is ENFORCED, not decorative (2026-08-02): every card scan in
// state-handlers CONFIRM funnels its candidates through
// `addCardReactions(trigger, cands)`, which warns if `phaseOf(trigger)`
// is not "pre-resolve". It does NOT dispatch — each scan still builds its
// own payload and walks its own iteration shape, because the payload IS
// the per-trigger identifier vocabulary and can't be parameterized. See
// [[project-card-reaction-scan-registry]] for what a real registry would
// have to absorb.
//
//   "pre-resolve"  — the trigger fires DURING an action card window
//                    and can manipulate the action's values. UI:
//                    pills on the action card. Card-level lock until
//                    every ask-mode pill is decided. Live preview
//                    updates as decisions toggle.
//                    Per user rule: "If it manipulates the values in
//                    the action, the reaction shows during the Action
//                    Card."
//
//   "post-resolve" — the trigger fires AFTER the action commits. The
//                    action is already done; the reaction's effects
//                    are independent. UI: token-anchored reaction
//                    menu over the reactor's token. No action-card
//                    lock needed. Counterattack / Absorb MP / Painful
//                    Lesson canonical examples.
//
//   "standalone"   — the trigger fires OUTSIDE any action — FSM phase
//                    transitions like start-of-turn or start-of-
//                    conflict. UI: token-anchored reaction menu. No
//                    action card exists at all. High Speed canonical
//                    example.
//
// Authoring: when adding a NEW trigger to DIRECTOR_NATIVE_TRIGGERS,
// also add it here. The lint enforces every native trigger has a
// declared phase (see runTemplateEngineEnums).
//
// ⚠ The reverse does NOT hold: `creature_performs_action` and
// `creature_targeted_by_action` are declared here (they drive three of
// CONFIRM's card scans) but are deliberately NOT in
// DIRECTOR_NATIVE_TRIGGERS — that set feeds reaction-config-lint's
// accepted trigger vocabulary for authored rows, so adding them is a
// separate, content-affecting decision.
export const TRIGGER_PHASE = Object.freeze({
  // Pre-resolve — pills on the action card.
  "caster_short_on_mp":         "pre-resolve",
  "creature_completes_spell":   "pre-resolve",
  "creature_will_deal_damage":  "pre-resolve",
  "creature_uses_item":         "pre-resolve",
  // Card-scoped: cascades into the live action-card pill list via re-derive when
  // a reaction completes during the card's reaction window (Bullet Break).
  "creature_completes_skill":   "pre-resolve",
  // Performer-side ("I acted") + observer variant. Scanned twice at CONFIRM —
  // once for the action-taker's own riders, once over the bystanders — both
  // landing on the same card. Barrage / Adversity / Divination ride this.
  "creature_performs_action":   "pre-resolve",
  // Defender-side ("something targeted me"). Scanned at CONFIRM per target ×
  // per combatant, plus the mid-card re-derive in reaction-derive.js. Protect /
  // Ninja Log / Stubborn Scion ride this.
  "creature_targeted_by_action": "pre-resolve",
  // Named "post-Guard" by RAW shape, but it is SCANNED AT CONFIRM and its rows
  // surface as pills on the Guard action card (Bodyguard's "Active" chip), so
  // its UI phase is pre-resolve. Was mis-declared post-resolve until 2026-08-02.
  "creature_guards":            "pre-resolve",
  "creature_starts_casting":    "post-resolve",
  "creature_covers":            "post-resolve",
  // Post-resolve — token-anchored menu, fires after action commits.
  "creature_deals_damage":      "post-resolve",
  "creature_completes_attack":  "post-resolve",
  "creature_completes_item":    "post-resolve",
  "creature_completes_action":  "post-resolve",
  "creature_finishes_action":   "post-resolve",
  "creature_takes_damage":      "post-resolve",
  // Resource-ledger family (post-commit, subject = the changed creature).
  "creature_lose_resource":     "post-resolve",
  "creature_gain_resource":     "post-resolve",
  // Status-ledger family (post-commit, subject = the creature gaining/losing it).
  "creature_status_applied":    "post-resolve",
  "creature_loses_status":      "post-resolve",
  // Defeat (post-commit, subject = the defeated creature; observer-aware).
  "creature_defeated":          "post-resolve",
  "creature_knocked_out":       "post-resolve",
  "creature_stays_down":        "post-resolve",
  // Legacy-bridged triggers — all post-resolve by RAW shape.
  "creature_performs_check":      "post-resolve",
  "creature_fumbles_check":       "post-resolve",
  "creature_check_adjusted":      "post-resolve",
  "creature_recovers_hp":         "post-resolve",
  "creature_recovers_mp":         "post-resolve",
  "creature_lose_mp":             "post-resolve",
  "creature_loses_opposed_check": "post-resolve",
  // Token-anchored menu after the destroying action commits (no card lock).
  "soul_fragment_destroyed":      "post-resolve",
  // Standalone — token-anchored menu at FSM transitions.
  // party_rested is the one standalone trigger with NO menu at all (forced-only,
  // fires out of conflict). It is declared here so the lint's "every native
  // trigger has a phase" rule passes; "standalone" is the truthful class.
  "party_rested":               "standalone",
  "session_started":            "standalone",
  "conflict_start":             "standalone",
  "conflict_end":               "standalone",
  "round_start":                "standalone",
  "round_end":                  "standalone",
  "turn_start":                 "standalone",
  "turn_end":                   "standalone",
  "creature_equips_item":       "standalone",
  "creature_unequips_item":     "standalone",
  "creature_transforms_weapon": "standalone",
  "magiseed_leaves_garden":     "standalone",
});

// Convenience accessors derived from TRIGGER_PHASE.
export const PRE_RESOLVE_TRIGGERS = new Set(
  Object.entries(TRIGGER_PHASE).filter(([, p]) => p === "pre-resolve").map(([t]) => t)
);
export const POST_RESOLVE_TRIGGERS = new Set(
  Object.entries(TRIGGER_PHASE).filter(([, p]) => p === "post-resolve").map(([t]) => t)
);

// Lookup helper. Returns "pre-resolve" | "post-resolve" | "standalone"
// | null. Default to "post-resolve" for unknown triggers so a stray
// trigger doesn't crash the dispatch — but the lint will flag it.
export function phaseOf(trigger) {
  return TRIGGER_PHASE[trigger] ?? null;
}

export const ALL_DIRECTOR_TRIGGERS = new Set([
  ...DIRECTOR_NATIVE_TRIGGERS,
  ...LEGACY_BRIDGED_TRIGGERS,
]);

if (typeof globalThis !== "undefined") {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.directorTriggers = {
    native: DIRECTOR_NATIVE_TRIGGERS,
    legacyBridged: LEGACY_BRIDGED_TRIGGERS,
    standalone: STANDALONE_TRIGGERS,
    preResolve: PRE_RESOLVE_TRIGGERS,
    postResolve: POST_RESOLVE_TRIGGERS,
    phase: TRIGGER_PHASE,
    phaseOf,
    all: ALL_DIRECTOR_TRIGGERS,
  };
}
