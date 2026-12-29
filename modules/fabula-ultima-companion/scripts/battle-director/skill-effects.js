// Skill effect dispatcher — director-native equivalent of legacy
// `FUCompanion.api.reactionSystem.applyEffectByLabel` (in
// scripts/reaction-system/reaction-grant.js).
//
// Handles seven effect_kinds in B.1.x:
//   - targeting        (delegated to skill-targeting.resolveTargetRef)
//   - grant            — apply a resource delta (HP / MP / IP / etc.)
//   - apply_ae         — create an Active Effect on the target
//   - consume_charge   — decrement a charge-tracked AE; abort chain if empty
//   - chain            — run a sequence of effect_labels in order
//   - open_action_menu — pop picker, dispatch chosen option (B.1.2)
//   - remove_tagged_ae — pick + remove an AE filtered by system.tags (B.1.4)
//
// B.2 will add: consume_resource, redirect_target.
//
// Context object (`ctx`) shape — built by skill-targeting.makeChainContext:
//   reactorActor, reactorToken, skill, dCombat, payload, actionTargetUuids,
//   isPassive, resolvedTargets (Map, mutated as resolution proceeds).

import { log, warn } from "./logger.js";
import { arWeaponType } from "./action-weapon-category.js";
import { watchGone } from "./player-presence.js";
import { stageOf } from "./director-camera.js";
import { readTimedStrikeConfig, strikeDamage, finisherDamage } from "./timed-strikes-rules.js";
import { resolveOutgoingDamageParts, directorOpponentsOf } from "./skill-formulas.js";
import * as EffectDamageRules from "./effect-damage-preview-rules.js";
import { shortSkillName, evaluateFormula, buildSkillResolver, isFormulaString, resolveRestoreParts, sumRestoreParts, applyGrantAdjust, applyAdjustOp, isNullifyOp, effectiveDamageOps, readAdjustment, applyHealReceiving, applyMpReceiving, arcanumQuickSummonLock, shouldReverseHeal, isHealReversedActor, isReviveKillImmune, rowIgnoresUndead, summonerUuidOf } from "./skill-formulas.js";
import { pickFromList } from "./list-picker.js";
import { sourceSkillMatches } from "./source-skill-filter.js";
import { polymorphItemInPlay } from "../polymorph/polymorph-gates.js";
// The amount selector lives in its own leaf module so remote-pick can render it
// on a player's client without dragging the effect engine along. Re-exported
// below for the existing importers of `promptNumberDialog`.
import { promptNumberDialog } from "./number-picker.js";
import { resolveTargetRef, tokenMatchesTargetCategory } from "./skill-targeting.js";
import { buildTherioformMenuOptions, speciesLines } from "./mutant-forms.js";
import { emitLeaveExit } from "./leave-exit-fx.js";
import { RESOURCE_REGISTRY, capAwareNext, mayExceedMax } from "./resources.js";
import { recoveryCeiling, overFlagUpdate } from "./skillful-dosage.js";
import { findAndConsume, findOnActor as findChargeAEsOnActor, isPersistentCounter } from "./skill-charges.js";
import { foldChargeSteps, aeRefreshIsNoop } from "./chain-strikes.js";
import { resolveAttackerWeapon, attrDieSize } from "./snapshot.js";
import { lockedGrantVerdict, refusalMessage, notifyGrantRefused, grantDisplayName, isPayloadTargetRef, ownerUserIdForActor } from "./free-action-lock-gate.js";
import { captureSubjectSnapshot, readPropNum, resolveAffinity, skillDeclaresVersatile, resolvesVsMagicDefense, actorLiveRuleValues, getActionLabelBlockers, getPassiveSuppression, canonActionLabel, GATEABLE_ACTION_LABELS, GATING_EXEMPT_TAG_PREFIX, targetsKnockedOutAlly, grappleHoldCap } from "./snapshot.js";
import { tokensGrappledBy } from "./grappled.js";
import { INVENTORY_ACTION_TAG } from "./skill-intent.js";
import { isActorDefeated, settleRevive } from "./defeat-reactor.js";
import { bearsSymbol, inBattle } from "./symbols.js";
import { computeIncomingDamage, aeOutgoingActionKeywords } from "./damage-ruleset.js";
import { appendBattleLog, buildDamageRow } from "./director-battle-log.js";
import { isAutoFireReactionMode } from "./reaction-modes.js";
import { getIntentChannel } from "./intent-channel.js";
import { SimMode } from "./sim/sim-mode.js";
import { decidesFor as seatDecidesFor, seatOf, seatAutoPick, userById } from "./sim/seat-autopilot.js";
// Refusal notices for locked free-action grants: silent only when nobody is at the table (sim / harness / no DOM).
// NOT noHumanToAsk(): reaction chains run isPassive:true, which would silence every reaction-fired refusal in play.
function refusalUnattended() {
  return SimMode.stripsPresentation || globalThis.__FU_HARNESS_HEADLESS__ === true
    || globalThis.__fudActiveDCombat?.__isHarnessCombat === true || typeof document === "undefined";
}

import { INTENTS } from "./intents.js";
import { NAME as CODE_BACKED_NAME } from "../shared/code-backed-content.js";
import { potionRainHalves } from "../healing-system/potion-rain.js";
import { boundSummonRef } from "../shared/summon-bindings.js";
import { findCampBuff } from "../camp-system/camp-buffs-rules.js";
import { isRoundEndSwept, roundEndsLeftAfterSweep, ROUND_ENDS_LEFT_FLAG } from "../shared/round-end-sweep.js";
import { skillLevelOf } from "../shared/skill-level.js";
import { companionOf, isCompanionKind, announceCompanionRefused } from "../shared/companion-rule.js";
import { classifyEffect, isStatusTier } from "./status-classifier.js";
import { tagSweepTakes } from "./ae-cleanse-rules.js";
import { hotUrl } from "./hot-reload.js";
import { isMassiveJoinRowKey } from "./massive-keyword.js";
import { actorHpFloor, floorHp } from "../shared/hp-floor.js";
import { resolveWornSlots } from "../shared/equipped-gear.js";
import { deferVfxTable } from "./impact-offsets.js";
import { flushPendingFollowUpsFor, resolveLastOrder } from "./deferred-followups.js";
import { bakedStatusesFor } from "./summon-clone-status.js";
import { WEAPON_READ_FAMILIES, weaponReadFamilyOf } from "./weapon-read-family.js";
import { extraActivationsClosed } from "./boss-rules/boss-rules.js";
import { applyBattleRitualEffect, buildRitualMenuOptions, clockPassesTagFilter } from "./battle-ritual.js";

const FLAG_NS = "fabula-ultima-companion";

// Resource definitions — match skill-cost.js. Out-of-bounds writes
// clamp to [0, max] when a max is defined.
// Resource storage map — now sourced from the shared registry (resources.js)
// so grant/consume, restore-previews, and the card stay in lockstep. Keyed
// lookup is unchanged: RESOURCE_PROPS[resource] → { prop, max, hardMin, hardMax }.
const RESOURCE_PROPS = RESOURCE_REGISTRY;

// ── Public entry points ─────────────────────────────────────────────────

// Classify an AE as "transient" (should be swept at scene/battle end) or
// "persistent" (keep — passive trait, equipped-item AE, or explicit
// cross-scene opt-in).
//
// Transient if ANY of:
//   - has `flags.fabula-ultima-companion.directorAppliedBy` (director-applied)
//   - has any duration set (`duration.rounds | .turns | .seconds`)
//   - `system.tags` includes "buff" or "debuff" (opt-in classification)
// Always persistent if EITHER opt-out is set:
//   - `flags.fabula-ultima-companion.crossScene === true`
//   - `flags.fabula-ultima-companion.directorPermanent === true`
//
// Passive AEs (equipment-derived, class-trait, etc.) typically have no
// duration, no buff/debuff tag, and no director stamp — they fall through
// to "keep".
export function isTransientAE(eff) {
  const fuFlags = eff?.flags?.[FLAG_NS] ?? {};
  // A conflict event's own marker: never ticked (directorPermanent), but it must
  // not outlive the battle, even one that ended without its teardown.
  if (fuFlags.conflictScoped === true) return true;
  if (fuFlags.crossScene === true) return false;
  if (fuFlags.directorPermanent === true) return false;
  if (fuFlags.directorAppliedBy) return true;
  const d = eff?.duration ?? {};
  if (d.rounds != null || d.turns != null || d.seconds != null) return true;
  const tags = eff?.system?.tags;
  if (Array.isArray(tags) && (tags.includes("buff") || tags.includes("debuff"))) return true;
  return false;
}

// Classify an AE as a cleansable buff/debuff — the shared predicate used by
// `remove_tagged_ae` (Cleanse/Dispel) AND the on-KO cleanse in defeat-reactor.js
// so the two can't drift. True only if the effect is ACTIVE and opts in via
// `system.tags` ("buff" or "debuff"), and is NOT a resource tracker:
// `lifetimeMode: "persistent_counter"` (clocks / point-pools — Prophecy Points,
// class clocks) are never buffs/debuffs by construction, exactly as guarded in
// applyRemoveTaggedAeEffect. Equipment/passive/trait AEs carry no buff/debuff
// tag → excluded. The Crisis AE (tags []) and the KO marker AE → excluded.
export function isBuffOrDebuffAE(eff) {
  if (!eff || eff.disabled === true) return false;
  const lifetimeMode = String(eff?.flags?.[FLAG_NS]?.lifetimeMode ?? "").trim().toLowerCase();
  if (lifetimeMode === "persistent_counter") return false;
  const tags = eff?.system?.tags;
  return Array.isArray(tags) && (tags.includes("buff") || tags.includes("debuff"));
}

// Sweep every TRANSIENT AE from every actor in the world. Used by
// `director-boot.stop()` to clean up battle-applied AEs and other
// duration-bearing effects when the scene/battle ends. Passive AEs
// (equipment / class traits / cross-scene-flagged) are preserved.
// See [[ae-default-3-turn-duration]] for the classification rule.
//
// Returns `{ swept, perActor }` for logging.
// Collect every actor that can BEAR a director-applied AE: world/linked actors
// (game.actors) PLUS unlinked token actors on the relevant scenes (canvas +
// active + any scene with a combat). Unlinked tokens (test dummies, most NPC
// enemies) carry a SYNTHETIC actor that is NOT in game.actors — so a sweep over
// game.actors alone never ticks/cleans AEs on them. THAT is why a Focus on an
// unlinked enemy never expired at the applier's turn while a linked ally's did.
// Deduped by actor.uuid; only unlinked token actors are added (linked tokens
// share their world actor, already enumerated by game.actors).
function collectDirectorAEBearers() {
  const seen = new Set();
  const out = [];
  const add = (a) => { if (a?.uuid && !seen.has(a.uuid)) { seen.add(a.uuid); out.push(a); } };
  for (const a of game.actors ?? []) add(a);
  const scenes = new Set();
  if (globalThis.canvas?.scene) scenes.add(globalThis.canvas.scene);
  const active = game.scenes?.active; if (active) scenes.add(active);
  for (const c of game.combats ?? []) { if (c?.scene) scenes.add(c.scene); }
  for (const scene of scenes) {
    for (const t of (scene.tokens ?? [])) { if (!t.actorLink) add(t.actor); }
  }
  return out;
}

export async function sweepTransientAEsAtSceneEnd() {
  const deleteByActor = new Map();   // actorUuid -> Set<aeId>
  let swept = 0;
  for (const actor of collectDirectorAEBearers()) {
    for (const eff of actor.effects ?? []) {
      if (!isTransientAE(eff)) continue;
      let set = deleteByActor.get(actor.uuid);
      if (!set) { set = new Set(); deleteByActor.set(actor.uuid, set); }
      set.add(eff.id);
      swept += 1;
    }
  }
  await Promise.all(Array.from(deleteByActor.entries()).map(async ([actorUuid, ids]) => {
    try {
      const actor = await fromUuid(actorUuid);
      if (!actor) return;
      const existing = Array.from(ids).filter((id) => !!actor.effects?.get?.(id));
      if (!existing.length) return;
      // Battle over: a buff ending here is not "lost" (no onRemoveApply follow-up).
      await actor.deleteEmbeddedDocuments("ActiveEffect", existing, { fuNoFollowup: true });
    } catch (e) {
      warn(`sweepTransientAEsAtSceneEnd: delete failed for ${actorUuid}`, e);
    }
  }));
  if (swept) log(`sweepTransientAEsAtSceneEnd: cleared ${swept} transient AE(s) across ${deleteByActor.size} actor(s)`);
  return { swept, perActor: deleteByActor.size };
}

// Quick Summoning's "you cannot dismiss until your next turn" belongs to the
// battle it was stamped in, but the merge outlives that battle (directorPermanent)
// and the stamp is a bare round number, so the next battle's early rounds read as
// still locked: no Dismiss offer, and a tooltip saying you cannot dismiss. Drop the
// lock's stamps when a battle ends, and again before one starts in case the last one
// never reached a clean stop. `quickSummonNoDismissEffect` stays: it lasts for the
// summoning, not the battle.
export async function clearQuickSummonLocks() {
  let cleared = 0;
  for (const actor of collectDirectorAEBearers()) {
    for (const eff of actor.effects ?? []) {
      const f = eff.flags?.[FLAG_NS];
      if (!f?.[ARCANUM_MERGE_FLAG] || (f.quickSummonRound == null && f.quickSummonOpts == null)) continue;
      try {
        await eff.update({ [`flags.${FLAG_NS}.-=quickSummonOpts`]: null, [`flags.${FLAG_NS}.-=quickSummonRound`]: null });
        cleared += 1;
      } catch (e) { warn(`clearQuickSummonLocks: update failed on ${actor.name}`, e); }
    }
  }
  if (cleared) log(`clearQuickSummonLocks: cleared ${cleared} Quick Summoning lock(s)`);
  return cleared;
}

// ── Damage-taken reaction resolver ─────────────────────────────────────
//
// Generic data-driven hook called BEFORE the director writes
// `current_hp` on a damage-application path. Walks the target's AEs for
// any `reactionConfig` declaring a `creature_takes_damage` trigger whose
// filter (e.g. `reaction_damage_outcome: "would_reduce_to_zero"`)
// matches the pending damage. Matching AEs' INCOMING `adjust_damage` rows
// mutate the landed damage (which derives the final HP) — cap it (Mercy),
// reduce it, reflect, etc.
//
// Incoming damage adjustment (effect_kind: "adjust_damage",
// damage_stage: "incoming"): applies `damage_operation` (add | subtract |
// multiply | set | cap | floor) with `damage_amount` (a formula; CUR_HP /
// MAX_HP resolve to the VICTIM's sheet) to the running landed damage. The
// new HP is `curHp − adjustedDamage`. Mercy ("survive at 1 HP") = an
// incoming `cap` at `CUR_HP - 1` (only binds when the hit would be lethal).
//
// Reaction config shape (on the AE's flags.fabula-ultima-companion.reactionConfig):
//   {
//     name: "Mercy",
//     reaction_config_table: {
//       "0": {
//         reaction_trigger: "creature_takes_damage",
//         reaction_source: "self",
//         reaction_damage_outcome: "would_reduce_to_zero",
//         reaction_effect_ref: "mercy_clamp",
//         reaction_isPassive: true
//       }
//     },
//     effect_table: {
//       "0": {
//         effect_label: "mercy_clamp",
//         effect_kind: "adjust_damage",
//         damage_stage: "incoming",
//         damage_operation: "cap",
//         damage_amount: "CUR_HP - 1",
//         consume_self: true
//       }
//     }
//   }
//
// Usage:
//   const { newHp, consumedAeIds, fired } =
//     await resolveDamageReactions({ target: actor, curHp, rawDamage });
//   await actor.update({ "system.props.current_hp": newHp });
//   // Consume AEs that fired with consume_self:
//   for (const id of consumedAeIds) {
//     const ae = actor.effects?.get?.(id);
//     if (ae) await ae.delete();
//   }
// Injectable decision hook for "ask"-mode incoming damage reductions in
// resolveDamageReactions. Live play leaves this null → the owner-routed opt-in
// below. The harness sets it to drive the yes/no without UI. Signature:
// async ({ target, ae, row, effectRow, damage, curHp }) => boolean. Set it via
// the SAME (non-cache-busted) module import the engine uses, or the singleton
// won't match.
let _damageReactionAskDecider = null;
export function setDamageReactionAskDecider(fn) {
  _damageReactionAskDecider = (typeof fn === "function") ? fn : null;
}

// "Use this reaction?" for an OPTIONAL incoming-damage reduction, asked of the
// creature actually taking the hit. Rendered as the shared two-row list picker
// (same UI family as every other BD choice) rather than a raw Foundry Dialog,
// and routed to the DEFENDER's online owner with the GM racing an identical
// local copy — so a player decides whether to burn their own Ninja Log, and the
// GM can still answer for an NPC or an idle/offline player.
//
// Cancel / dismiss / timeout = DECLINE, matching the old dialog's `close`
// behavior: an optional mitigation must never fire on a non-answer.
// ── Human-gate detection ───────────────────────────────────────────────────
// "Is there a human who can answer a blocking dialog right now?"
//
// Three ways the answer is NO: a passive/preview evaluation (`ctx.isPassive`),
// an automated playtest (`SimMode.active`), or the DIRECTOR TEST HARNESS, which
// drives real COMPUTE/RESOLVE from a script with nobody at the keyboard.
//
// The harness case was missing, and the failure mode was the worst kind: a chain
// containing a `confirm` row rendered a modal into a headless client and awaited
// a click forever. The run never returned, so `runDirectorSkillSimulate`'s
// `finally` never restored its write-capture prototype patches — after which
// EVERY later write in that page was silently swallowed (an `item.update()` that
// reports success and changes nothing). Measured on `Zarg :: See you later`
// (chain: confirm → consume → leave) and on any `prePassives` run whose reaction
// needs an answer. One unanswerable dialog therefore poisoned the whole client.
//
// `__FU_HARNESS_HEADLESS__` follows the harness's existing global idiom
// (`__FU_HARNESS_FORMULA_OVERRIDES__`, `__FU_HARNESS_ACCEPT_PASSIVES__`), each
// set + restored by an install* helper in _test-harness-director.js.
export function noHumanToAsk(ctx) {
  return !!(ctx?.isPassive
    || SimMode.active
    || globalThis.__FU_HARNESS_HEADLESS__ === true
    // A SEATED character's chain (sim/seat-autopilot.js) has nobody at the
    // keyboard either — unless the prompt is routed to a logged-in player.
    || (seatAutoPick() && !(ctx?.remotePrompt?.targetUserId && userById(ctx.remotePrompt.targetUserId)?.active))
    || typeof Dialog === "undefined"
    || typeof document === "undefined");
}

// Lazy: the rules are imported statically above, the asking only when a buff is there.
const campBuffs = () => import("../camp-system/camp-buffs.js");
const gourmetCook = () => import("../gourmet/gourmet-cook.js");
const acePlay = () => import("../ace/ace-play.js");
const hexerPlay = () => import("../hexer/hexer-play.js");
const tamerPlay = () => import("../tamer/tamer-play.js");
const acePassives = () => import("../ace/ace-passives.js");
const monkPlay = () => import("../monk/monk-play.js");
const chanterVerse = () => import("../chanter/chanter-verse.js");
const floralistGarden = () => import("../floralist/floralist-garden.js");
const pilotVehicle = () => import("../pilot/pilot-vehicle.js");
const tailorBattle = () => import("../tailor/tailor-battle.js");
const tailorMarionette = () => import("../tailor/tailor-marionette.js");
// The holder's Double Portion / Pep Talk on an HP / MP recovery about to be written.
async function campRecovery(actor, resource, amount) {
  if (!(amount > 0) || !findCampBuff(actor, resource === "hp" ? "doublePortion" : resource === "mp" ? "pepTalk" : "")) return amount;
  try { return await (await campBuffs()).askRecovery(actor, resource, amount); }
  catch (e) { warn("camp buff (recovery) threw", e); return amount; }
}
const promptDefenderOptIn = ({ target, ae, damage }) => promptOwnerOptIn({
  target, title: ae?.name || "Reaction", img: ae?.img || null, yes: `Use ${ae?.name ?? "reaction"}`,
  subtitle: `${target?.name ?? "Target"} is about to take ${damage} damage — use ${ae?.name ?? "this reaction"}?`,
});
// A yes / no put to ONE creature's own player (the GM for the rest), from anywhere in the GM's resolve.
export async function promptOwnerOptIn({ target, title, subtitle, img = null, yes = "Yes" }) {
  if (typeof document === "undefined") return false;
  if (globalThis.__FU_HARNESS_HEADLESS__ === true) return false;   // non-answer = DECLINE
  const listArgs = {
    title,
    subtitle,
    options: [
      { primary: yes, value: 1, imageUrl: img, cardHtml: `<p>${subtitle}</p>` },   // the command drawer shows the row's card, not the subtitle
      { primary: "Decline", value: 0 },
    ],
    cancelLabel: "Decline",
  };
  let picked = null;
  const ownerUserId = game.user?.isGM ? ownerUserIdForDamageTarget(target) : null;
  const channel = ownerUserId ? getIntentChannel() : null;
  if (ownerUserId && channel) {
    const director = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
    const { remotePick, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
    picked = await remotePick({
      channel, targetUserId: ownerUserId, combatId: director?.combatId ?? null,
      kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null, spec: listArgs,
    });
  } else {
    picked = await pickFromList(listArgs);
  }
  // pickFromList resolves the chosen row's `value`; only the accept row is 1.
  return picked === 1;
}

// First ACTIVE non-GM owner of the creature taking the hit. Same canonical
// shape as soul-steal-result.ownerUserIdForActor; inlined so the damage path
// doesn't pull a UI module in mid-resolve.
function ownerUserIdForDamageTarget(actor) {
  if (!actor) return null;
  const S = globalThis.FUCompanion?.api?.Spectator;
  if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor);
  const candidates = (game.users?.contents ?? []).filter((u) => {
    if (u.isGM) return false;
    if (!u.active) return false;
    try { return actor.testUserPermission?.(u, "OWNER"); } catch { return false; }
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.id.localeCompare(b.id));
  return candidates[0].id;
}

// `consume_shared`: delete every OTHER combatant's copy of a spent aura save.
// Awaited inside the damage write, so a second ally in the same area attack can
// no longer spend the same save.
async function dropSharedSaveCopies(spender, names) {
  const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
  const list = dc?.combatants ? (Array.isArray(dc.combatants) ? dc.combatants : Object.values(dc.combatants)) : [];
  const seen = new Set([spender?.uuid]);
  for (const c of list) {
    const a = c?.actor ?? c?.actorDoc ?? c?.token?.actor ?? null;
    if (!a || seen.has(a.uuid)) continue;
    seen.add(a.uuid);
    for (const ae of (a.effects?.contents ?? []).filter((e) => names.includes(e.name))) {
      try { await ae.delete(); }
      catch (e) { warn("dropSharedSaveCopies: delete failed", e); }
    }
  }
}

export async function resolveDamageReactions({ target, curHp, rawDamage, sourceActor = null, element = null, skipAeNames = null, actionHit = null } = {}) {
  const result = { newHp: Math.max(0, curHp - rawDamage), dealtDamage: Math.max(0, rawDamage), consumedAeIds: [], consumedSharedNames: [], fired: [], followUp: [] };
  if (!target || rawDamage <= 0) return result;
  // AE names to leave out of this write — a Chain whose card already spent a
  // one-shot blocker (Ninja Log) on one strike must not let the same blocker
  // fire again on the remaining strikes' summed write.
  const _skipAe = skipAeNames?.size ? skipAeNames : null;

  // What the hit looked like on arrival, before any row below touched it.
  // `element` feeds TRIGGER_DAMAGE_IS_<EL> (a row can gate on the element — Earthen
  // Wire only takes Bolt); `incomingDamage` feeds INCOMING_DAMAGE, in the
  // condition/amount formulas here AND in the chain follow-ups run after the
  // write — so a redirect can zero the hit and re-deal exactly that amount
  // elsewhere (Obsidrax's Earthen Wire → `deal_damage` "INCOMING_DAMAGE").
  const hitPayload = {
    subjectActorUuid: sourceActor?.uuid ?? null,
    element: element ? String(element).toLowerCase() : null,
    incomingDamage: rawDamage,
    // Only an action's own hit carries these (state-handlers' damage loop). They
    // give a reaction the attacker for target_ref "cause_actor", and
    // HIT_ACTION_AIMED_AT_ME for "was I picked, or merely caught in an area".
    causeTokenUuid: actionHit?.causeTokenUuid ?? null,
    causeActorUuid: actionHit?.causeActorUuid ?? null,
    actionAimedAtMe: actionHit?.aimedAtTarget === true,
  };

  // Running landed-damage value the incoming adjust_damage rows mutate.
  let dmg = rawDamage;
  let resolver = null;
  const getResolver = async () => {
    if (resolver) return resolver;
    const { buildSkillResolver } = await getSkillFormulas();
    // actor = victim, so CUR_HP / MAX_HP resolve to the victim's sheet
    // (current_hp is still the pre-damage value at this point).
    resolver = buildSkillResolver({
      actor: target,
      payload: hitPayload,
      skill: null, round: 0,
    });
    return resolver;
  };

  // Walk `appliedEffects` (not `.effects`) so equipped-gear AEs are seen too:
  // a `transfer:true` AE on an accessory surfaces here when worn and drops out
  // when equipment-swap disables it on unequip. Direct actor AEs (Mercy) are
  // a subset of appliedEffects, so no regression. appliedEffects already
  // excludes disabled, but keep the guard for the rare direct-disabled case.
  // LAST-RESORT rows (`reaction_last_resort: true` — Life Charm) run after every other
  // reaction and only when the hit is STILL lethal at that point: another death-save that
  // already capped it (Beyond the Realms of Death), or an auto-revive waiting on the KO
  // (a `creature_knocked_out` reaction on the victim), means the consumable is not spent
  // on a stacked save (user rule, 2026-11-11).
  const _allAes = (target.appliedEffects ?? target.effects?.contents ?? Array.from(target.effects ?? []))
    .filter((ae) => !ae.disabled && !(_skipAe && _skipAe.has(String(ae.name ?? "").trim().toLowerCase())));
  const _rowsOf = (ae) => Object.values(ae.flags?.[FLAG_NS]?.reactionConfig?.reaction_config_table ?? {});
  const _isLast = (r) => r?.reaction_last_resort === true || r?.reaction_last_resort === "true";
  const _pendingKoRevive = _allAes.some((ae) => _rowsOf(ae).some((r) => !_isLast(r)
    && r?.reaction_trigger === "creature_knocked_out" && String(r?.reaction_passive_mode ?? "").toLowerCase() !== "off"
    && ["self", "", undefined].includes(r?.reaction_source)));
  let _deathSaveFired = false;
  // Order: automatic rows (Aegis Field, Mercy-style engine saves) -> "ask" rows (the defender's
  // optional reducers) -> last-resort rows. An ask row is offered only once the automatic ones have
  // run, so a hit a ward already zeroed never prompts (Hina's Aegis Field + Mercy, 12-12 playtest).
  const _isAsk = (r) => String(r?.reaction_passive_mode ?? "").trim().toLowerCase() === "ask";
  for (const _pass of ["auto", "ask", "last"])
  for (const ae of _allAes) {
    const cfg = ae.flags?.[FLAG_NS]?.reactionConfig;
    if (!cfg || typeof cfg !== "object") continue;
    const _lastPass = _pass === "last";
    const triggerRows = Object.values(cfg.reaction_config_table ?? {})
      .filter((r) => (_lastPass ? _isLast(r) : !_isLast(r) && _isAsk(r) === (_pass === "ask")));
    const effectTable = cfg.effect_table ?? {};

    for (const tRow of triggerRows) {
      if (tRow.reaction_trigger !== "creature_takes_damage") continue;
      if (_lastPass) {
        if ((curHp - dmg) > 0) { log(`damage-reaction: ${target.name} "${ae.name}" (last resort) not needed — the hit is no longer lethal`); continue; }
        if (_deathSaveFired || _pendingKoRevive) { log(`damage-reaction: ${target.name} "${ae.name}" (last resort) held — another save ${_deathSaveFired ? "already fired" : "waits on the KO"}`); continue; }
      }
      // reaction_source defaults to "self" — reactor IS the damage target.
      const src = tRow.reaction_source ?? "self";
      if (src !== "self" && src !== "all" && src !== "") continue;

      // Firing mode. Blank / force / on → AUTO-apply (Mercy, Beyond — engine-
      // mandatory or always-on reducers; unchanged). "off" → skip. "ask" → the
      // reduction is the defender's CHOICE (gated below, just before it applies)
      // so a "you MAY halve it" reducer doesn't fire — and doesn't pay its cost —
      // unless the player opts in.
      //
      // ⚠ This is the HP-WRITE path, reached ONLY by `creature_takes_damage`
      // (see the trigger filter above). A defender reaction that should show its
      // soak on the action card BEFORE Apply is authored
      // `creature_targeted_by_action` and handled by
      // card-mutations.applyAdjustDamageMutation instead — a different surface,
      // not a different spelling of this one. Keren's Stubborn Scion was cited
      // here as this path's example and is NOT one: it is a card-pill reaction.
      // Both homes are legitimate; see "the two-surface rule" in
      // docs/skill-authoring-canon.md before moving a reducer between them.
      const dmgReactMode = String(tRow.reaction_passive_mode ?? "").trim().toLowerCase();
      if (dmgReactMode === "off") continue;

      // Optional condition_formula gate, evaluated against the victim. Lets a
      // once-per-conflict reducer (Ninja Log) refuse to re-fire while its
      // wearer-side spent-marker is up ("HAS_STATUS_NINJA_LOG_SPENT == 0").
      const condRaw = String(tRow.condition_formula ?? "").trim();
      if (condRaw) {
        try {
          const { evaluateFormula } = await getSkillFormulas();
          if (!Number(evaluateFormula(condRaw, await getResolver(), 0))) continue;
        } catch (e) {
          warn(`resolveDamageReactions: condition_formula "${condRaw}" threw on AE "${ae.name}"`, e);
          continue;
        }
      }

      // Filter: damage_outcome (evaluated against the ORIGINAL incoming damage).
      const outcome = tRow.reaction_damage_outcome ?? "any";
      if (outcome === "would_reduce_to_zero" && (curHp - rawDamage) > 0) continue;

      // `reaction_effect_ref` may point DIRECTLY at an incoming adjust_damage
      // row, OR at a `chain` whose steps are exactly one adjust_damage (the
      // reduction, run synchronously here) plus follow-ups (e.g. apply_ae a
      // "spent" marker). The follow-ups are stashed on result.followUp and run
      // by the caller through the normal executor AFTER the HP write.
      let effRow = Object.values(effectTable).find((r) => r.effect_label === tRow.reaction_effect_ref && !r.$deleted);
      if (!effRow) continue;
      let followUpRows = [];
      if (String(effRow.effect_kind ?? "").toLowerCase() === "chain") {
        const stepRows = String(effRow.chain_steps ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
          .map((lbl) => Object.values(effectTable).find((r) => r.effect_label === lbl && !r.$deleted)).filter(Boolean);
        effRow = stepRows.find((r) => String(r.effect_kind ?? "").toLowerCase() === "adjust_damage");
        if (!effRow) continue;
        followUpRows = stepRows.filter((r) => r !== effRow);
      }
      if (String(effRow.effect_kind ?? "").toLowerCase() !== "adjust_damage") continue;
      const { op, amountFormula, stage } = readAdjustRow(effRow);
      if (stage !== "incoming" || !DAMAGE_OPS.has(op)) continue;

      // "ask" mode: the defender opts in BEFORE the hit lands (true optional
      // pre-mitigation). Decline → the whole row is skipped (no reduction, no
      // follow-up cost). The injected decider drives the harness; otherwise the
      // choice is OWNER-ROUTED — it belongs to the DEFENDER, who is usually not
      // the actor whose action is resolving, so it can't ride ctx.remotePrompt
      // (that points at the attacker). promptDefenderOptIn resolves the victim's
      // own owner and races the GM locally. Headless with no decider = decline
      // (safe default for an OPTIONAL reaction).
      if (dmgReactMode === "ask") {
        // Nothing left to stop: an earlier reaction already zeroed the hit, or (a death save)
        // it is no longer lethal. Don't ask, and don't let the player pay for a no-op.
        if (dmg <= 0) { log(`damage-reaction: ${target.name} "${ae.name}" (ask) not offered — the hit is already 0`); continue; }
        if (outcome === "would_reduce_to_zero" && (curHp - dmg) > 0) { log(`damage-reaction: ${target.name} "${ae.name}" (ask) not offered — the hit is no longer lethal`); continue; }
        let accept = false;
        try {
          if (_damageReactionAskDecider) {
            accept = !!(await _damageReactionAskDecider({ target, ae, row: tRow, effectRow: effRow, damage: dmg, curHp }));
          } else if (seatDecidesFor(target)) {
            // A SEATED defender (sim/seat-autopilot.js) answers the way the sim's
            // decider does: take it (the engine already narrowed the ask to the
            // hits where it matters), unless the seat says reactions: "skip".
            accept = seatOf(target)?.reactions !== "skip";
            log(`[SEAT] ${target.name}: ${accept ? "takes" : "declines"} "${ae.name}" against ${dmg} damage`);
          } else {
            accept = await promptDefenderOptIn({ target, ae, damage: dmg });
          }
        } catch (e) {
          warn(`resolveDamageReactions: ask-mode prompt threw on "${ae.name}"`, e);
          accept = false;
        }
        if (!accept) {
          log(`damage-reaction: ${target.name} declined "${ae.name}" (ask mode)`);
          continue;
        }
      }

      let amount = 0;
      try {
        const { evaluateFormula } = await getSkillFormulas();
        amount = Number(evaluateFormula(amountFormula, await getResolver())) || 0;
      } catch (e) {
        warn(`resolveDamageReactions: damage_amount eval threw on AE "${ae.name}"`, e);
      }

      const before = dmg;
      dmg = Math.max(0, Math.floor(applyDamageOp(dmg, op, amount)));
      if (dmg !== before) {
        if (outcome === "would_reduce_to_zero") _deathSaveFired = true;
        log(`damage-reaction: ${target.name} ${op} ${amount} → damage ${before} → ${dmg} via AE "${ae.name}"`);
        // wornCarrier: the AE lives on an item the target wears (Ninja Log's transfer AE), so that
        // item is the block's carrier and its own animation may play with the BLOCK float. A copy
        // applied by someone's spell (Aegis Field) is not: its spell animation is the CAST, and
        // replaying it on every block was the 12-12 playtest bug.
        result.fired.push({ aeId: ae.id, aeName: ae.name, op, amount, from: before, to: dmg, wornCarrier: ae.parent?.documentName === "Item" });
        if (effRow.consume_self && !result.consumedAeIds.includes(ae.id)) {
          result.consumedAeIds.push(ae.id);
        }
        // consume_shared — the save is ONE charge carried as an aura by several
        // creatures (Fairy's Grace). The caller drops every other bearer's copy
        // before the next target of the same action is written.
        if (effRow.consume_shared === true && !result.consumedSharedNames.includes(ae.name)) {
          result.consumedSharedNames.push(ae.name);
        }
        // Stash chain follow-ups (e.g. apply_ae the "spent" marker) for the
        // caller to run post-write through the normal executor.
        if (followUpRows.length) {
          // The carrier's picture rides along for a "card" notify step (Life
          // Charm's save): the follow-up runs with no skill, so the card had
          // nothing to show but 📜. A worn item's AE has the item as its
          // parent; a copied one points back to it through `origin`.
          let carrier = ae.parent?.documentName === "Item" ? ae.parent : null;
          if (!carrier && ae.origin) { try { carrier = globalThis.fromUuidSync?.(ae.origin) ?? null; } catch { carrier = null; } }
          result.followUp.push({ rows: followUpRows, effectTable, aeName: ae.name, carrierImg: carrier?.img ?? ae.img ?? null, payload: { ...hitPayload } });
        }
      }
    }
  }
  // Daydream (camp buff): the holder may cut what is about to reach their HP.
  if (dmg > 0 && findCampBuff(target, "daydream")) {
    const to = await campBuffs().then((m) => m.askDaydream(target, dmg)).catch((e) => { warn("resolveDamageReactions: Daydream threw", e); return dmg; });
    if (to < dmg) {
      log(`damage-reaction: ${target.name} Daydream → damage ${dmg} → ${to}`);
      result.fired.push({ aeId: null, aeName: "Daydream", op: "set", amount: to, from: dmg, to });
      dmg = to;
    }
  }
  // Card Vanguard (Ace of Cards): the Ace may reveal a vanguard; a joker or the damage's type → no damage, that much MP.
  if (dmg > 0) {
    try {
      const vg = await acePassives().then((m) => m.vanguardFor({ target, damage: dmg, element }));
      if (vg?.blocked) {
        log(`damage-reaction: ${target.name} Card Vanguard → damage ${dmg} → 0 (+${vg.mp} MP)`);
        result.fired.push({ aeId: null, aeName: "Card Vanguard", op: "set", amount: 0, from: dmg, to: 0 });
        dmg = 0;
      }
    } catch (e) { warn("resolveDamageReactions: Card Vanguard threw", e); }
  }
  // Symbol of Sacrifice: the Symbolist may take what is left of the hit. Asked last, of the Symbolist's own player.
  if (dmg > 0) {
    try {
      const sac = await (await import("./symbols.js")).sacrificeFor({ target, damage: dmg, curHp });
      if (sac) {
        result.fired.push({ aeId: sac.ae.id, aeName: sac.ae.name, op: "set", amount: 0, from: dmg, to: 0, sacrifice: true });
        result.consumedAeIds.push(sac.ae.id);
        result.followUp.push({ rows: sac.rows, effectTable: {}, aeName: sac.ae.name, carrierImg: sac.ae.img ?? null, payload: { ...hitPayload, incomingDamage: dmg }, resolvedTargets: sac.resolvedTargets, ownCinematic: true });
        dmg = 0;
      }
    } catch (e) { warn("resolveDamageReactions: Symbol of Sacrifice threw", e); }
  }
  result.newHp = Math.max(0, curHp - dmg);
  // The TRUE damage dealt to HP (post-reaction), NOT clamped to the HP floor —
  // so the floating number reads "100" for 100 dmg onto a 50-HP target, even
  // though HP only drops by 50.
  result.dealtDamage = dmg;
  return result;
}

// Lazy fire-and-forget bridge to the resource-loss VFX (floating damage
// number + impact + sound). Kept as a dynamic import so this logic module
// doesn't statically depend on the VFX layer, and so a missing/broken VFX
// module can never break the damage write. Never awaited — the cinematic
// must not gate HP/MP application.
// `after` runs once the number has been emitted (or the VFX layer failed) —
// the on-hit defeat rides it, so the freeze can never come before the number.
function fireResourceLossVfx(opts, after = null) {
  try {
    return import("./director-vfx.js")
      .then((m) => m.playResourceLossVfx?.(opts))
      .catch((e) => warn("fireResourceLossVfx import failed", e))
      .finally(() => { try { after?.(); } catch (e) { warn("fireResourceLossVfx: after threw", e); } });
  } catch (e) {
    warn("fireResourceLossVfx threw", e);
  }
}

// Lazy fire-and-forget bridge to defeat-reactor's on-hit start (see
// startDefeatOnHit). Same contract as fireResourceLossVfx: never awaited, and a
// failure can never touch the damage write.
function fireDefeatOnHit(opts) {
  try {
    import("./defeat-reactor.js")
      .then((m) => m.startDefeatOnHit?.(opts))
      .catch((e) => warn("fireDefeatOnHit import failed", e));
  } catch (e) {
    warn("fireDefeatOnHit threw", e);
  }
}

// Status-immune counterpart — violet "<STATUS> NULLIFIED" float when a
// condition AE is refused by IM condition affinity (deliberately distinct
// from the damage IMMUNE slab). Same lazy fire-and-forget contract.
// RS counterpart: "<STATUS> RESISTED" when a condition lands shortened.
function fireStatusResistVfx(opts) {
  try {
    import("./director-vfx.js")
      .then((m) => m.playStatusResistVfx?.(opts))
      .catch((e) => warn("fireStatusResistVfx import failed", e));
  } catch (e) {
    warn("fireStatusResistVfx threw", e);
  }
}

function fireStatusImmuneVfx(opts) {
  try {
    import("./director-vfx.js")
      .then((m) => m.playStatusImmuneVfx?.(opts))
      .catch((e) => warn("fireStatusImmuneVfx import failed", e));
  } catch (e) {
    warn("fireStatusImmuneVfx threw", e);
  }
}

// Gain counterpart — floats a recover number on a heal / restore. Same
// lazy fire-and-forget contract as fireResourceLossVfx.
// Per-move opt-out of gain-number merging (gain-coalesce.js). Default = merge;
// a move whose item carries flags.<NS>.separateNumbers keeps one float per
// gain. Read from the move running the chain: its skill, else the carrier
// (AE / item) firing the reaction.
function moveKeepsSeparateNumbers(ctx) {
  try {
    if (ctx?.skill?.flags?.[FLAG_NS]?.separateNumbers === true) return true;
    const src = ctx?.sourceUuid ? globalThis.fromUuidSync?.(ctx.sourceUuid) : null;
    if (src?.flags?.[FLAG_NS]?.separateNumbers === true) return true;
    const owner = src?.parent?.documentName === "Item" ? src.parent : null;
    return owner?.flags?.[FLAG_NS]?.separateNumbers === true;
  } catch { return false; }
}
function fireResourceGainVfx(opts) {
  try {
    import("./director-vfx.js")
      .then((m) => m.playResourceGainVfx?.(opts))
      .catch((e) => warn("fireResourceGainVfx import failed", e));
  } catch (e) {
    warn("fireResourceGainVfx threw", e);
  }
}

// Transient NPC HP bar — after any HP write on a STUDIED hostile NPC, a bare
// bar slides to the new fill under the token (approximate condition, no
// numbers). The hostile/studied gates + fraction conversion live in the bar
// module (emitNpcHpBar), so callers just pass the raw HP facts from the seam.
// Same lazy fire-and-forget contract as fireResourceLossVfx.
function fireNpcHpBar(opts) {
  try {
    return import("./damage-numbers/director-hp-bar.js")
      .then((m) => m.emitNpcHpBar?.(opts))
      .catch((e) => warn("fireNpcHpBar import failed", e));
  } catch (e) {
    warn("fireNpcHpBar threw", e);
  }
}

// Affinity-specific feedback. Immune (IM → 0 damage) gets no loss/gain VFX
// otherwise, so it'd land silently; absorb (AB) gets an absorb-specific look so
// it doesn't masquerade as a plain heal. Same lazy fire-and-forget contract.
function fireImmuneVfx(opts) {
  try {
    return import("./director-vfx.js")
      .then((m) => m.playImmuneVfx?.(opts))
      .catch((e) => warn("fireImmuneVfx import failed", e));
  } catch (e) {
    warn("fireImmuneVfx threw", e);
  }
}
function fireAbsorbVfx(opts) {
  try {
    return import("./director-vfx.js")
      .then((m) => m.playAbsorbVfx?.(opts))
      .catch((e) => warn("fireAbsorbVfx import failed", e));
  } catch (e) {
    warn("fireAbsorbVfx threw", e);
  }
}

// Block counterpart — a HIT a defender reaction (Ninja Log's adjust_damage)
// soaked to 0 on the shared damage-write path. The loss VFX early-returns on
// amount 0, so a non-action damage block (DoT/hazard/fixed-damage) would land
// with no feedback. Floats the steel "BLOCK" cue — the twin of the action-card
// RESOLVE block (state-handlers). Same lazy fire-and-forget contract.
function fireBlockVfx(opts) {
  try {
    return import("./director-vfx.js")
      .then((m) => m.playBlockVfx?.(opts))
      .catch((e) => warn("fireBlockVfx import failed", e));
  } catch (e) {
    warn("fireBlockVfx threw", e);
  }
}

// Spend counterpart — floats a `−N` over a payer paying a self-paid cost
// (reaction / free-action `consume_resource`). Same lazy fire-and-forget
// contract; distinct look from the loss VFX (no impact / hit sound).
function fireResourceSpendVfx(opts) {
  try {
    import("./director-vfx.js")
      .then((m) => m.playResourceSpendVfx?.(opts))
      .catch((e) => warn("fireResourceSpendVfx import failed", e));
  } catch (e) {
    warn("fireResourceSpendVfx threw", e);
  }
}

// ── Damage application (shared by Attack + Skill RESOLVE) ─────────────
//
// The single source of truth for "apply this per-target damage result to
// an actor": handles AB-affinity heal flip (HP only), routes through
// resolveDamageReactions (so Mercy and similar AEs work for ANY damage
// source), consumes reacted AEs, and writes the appropriate resource.
//
// Inputs:
//   - target:       the live target actor doc
//   - damage:       the post-affinity damage value (can be 0 — no-op then)
//   - affinity:     "AB" | "VU" | "RS" | "IM" | "NE" (HP-resource only;
//                   ignored when resource === "mp")
//   - resource:     "hp" (default) or "mp"
//   - targetName:   for log strings
//   - logPrefix:    e.g. "Skill Heal:" — appears before the log line
//   - logSuffix:    e.g. " (pass 2/2)" — appears at end
//
// Returns:
//   { resource, finalValue, valueDirection, fired }
//     - resource:        "hp" | "mp"
//     - finalValue:      effective amount that came off (or healed for AB)
//     - valueDirection:  "loss" | "recover" | "none"
//     - fired:           reaction-fired descriptors (for post_damage payload)
export async function applyDamageToTarget({
  target,
  damage,
  affinity = "NE",
  resource = "hp",
  targetName = "",
  tokenUuid = null,
  logPrefix = "",
  logSuffix = "",
  // Battle-log: when present, this commit pushes ONE {entry,row} record (built
  // from the attacker-side context here + the bands computed below) into
  // `logContext.sink` (an array the owning action flushes once via
  // appendBattleLog → Multi-N action = ONE write). Carries: attackerName,
  // element, weaponType?, efficiency?, range?, accuracy?, isCrit?, sourceType?,
  // sink. Absent → no log emit (silent callers stay quiet).
  logContext = null,
  // Damage goes straight to HP and leaves `shield_value` untouched (a deal_damage
  // row's `damage_skip_shield`). For self-inflicted HP costs that must land on HP
  // even through a Shield — Robe of Flesh drops its wearer into Crisis and THEN
  // hands out a fresh Shield. Default off: RAW Shield soaks damage first.
  skipShield = false,
  // Who landed it — only steers the direction of a defeat style that starts on
  // the hit ("launched": he flies away from the attacker). Optional.
  sourceTokenUuid = null,
  // Write, log and react, but float nothing: a Chain's strikes were already
  // shown one by one by the presenter, and this is their single commit.
  silent = false,
  // Incoming-damage AE reactions to leave out (lowercase names) — see
  // resolveDamageReactions. A Chain passes the blocker its card already spent.
  skipIncomingAeNames = null,
  // { causeTokenUuid, causeActorUuid, aimedAtTarget } when an action's own hit is
  // landing. See resolveDamageReactions' hitPayload.
  actionHit = null,
  // The action's animation CLAIMED this hit's impact sound (a default
  // animation, or an authored one flagged animOwnsImpact): the number keeps its
  // pop and flinch but drops its impact burst and hit sound. hit-sound-rules.js.
  impactClaimed = false,
  // (fn) => Promise|void: the action's impact presenter for THIS target
  // (impact-offsets.js). Each presentation below (number + flinch, HP bar,
  // block / immune / absorb cue, and an on-hit defeat riding the number) is
  // handed to it instead of running now, so a staggered animation shows each
  // target's hit on its own impact. The WRITES are never deferred.
  // null (default) = present now, as before.
  deferPresentation = null,
  // (array) Damage-reaction follow-ups (Life Charm's fall-and-revive, Ninja
  // Log's marker, Earthen Wire's redirect) are COLLECTED here instead of run
  // before this call returns: one `{ tokenUuid, targetName, aeNames, run }` per
  // target, where `run()` waits for this target's own presentation and then
  // runs its chains serially, exactly as the inline path does. The caller owns
  // running them (in push order) before anything reads the result of the
  // follow-ups. The RESOLVE hits loop passes one so a seconds-long chain on one
  // target no longer holds the next target's write and number.
  // null (default) = run them inline, before returning, as before.
  deferFollowUps = null,
} = {}) {
  const empty = { resource, finalValue: 0, valueDirection: "none", fired: [] };
  if (!target) return empty;
  // A damage-reaction chain still pending on this creature (deferred by the
  // RESOLVE hits loop, deferred-followups.js) lands first: this write must
  // read the creature after its own reaction, never fire a once-only save
  // (Life Charm, Survivor's Crest) a second time. null = nothing pending.
  {
    const _pending = flushPendingFollowUpsFor({ tokenUuid, actorUuid: target.uuid ?? null });
    if (_pending) await _pending;
  }
  // Every presentation call below goes through these, so `silent` is one switch.
  const _vfxNow = silent ? null : {
    loss: fireResourceLossVfx, absorb: fireAbsorbVfx, bar: fireNpcHpBar,
    block: fireBlockVfx, immune: fireImmuneVfx,
  };
  // Every deferred presentation's promise (resolves once it has been shown), so
  // this target's damage-reaction follow-ups can wait for its own hit below.
  const _shown = [];
  const _defer = typeof deferPresentation === "function"
    ? (fn) => { const p = deferPresentation(fn); if (p && typeof p.then === "function") _shown.push(p); return p; }
    : null;
  const vfx = _defer ? deferVfxTable(_vfxNow, _defer) : _vfxNow;
  const prefix = logPrefix ? `${logPrefix} ` : "";
  // Floating-number enrichment: the BD damage-number subsystem colors the
  // numeral by element and raises the gold CRITICAL banner on a crit. Both come
  // from the attacker-side logContext (null for silent callers → safe defaults).
  const _vfxElement = logContext?.element ?? "elementless";
  const _vfxIsCrit = !!logContext?.isCrit;
  const _vfxPierce = !!logContext?.pierce;
  // Build a battle-log record from this commit's facts + the caller's context
  // and push it to the sink. The single damage/heal logging seam (misses, which
  // have no commit, are logged by the attack RESOLVE loop). Never throws into
  // the damage write.
  const _pushLog = (fields) => {
    if (!logContext?.sink) return;
    try { logContext.sink.push(buildDamageRow({ ...logContext, targetName, ...fields })); }
    catch (e) { warn("applyDamageToTarget: battle-log row build failed", e); }
  };

  // MP path — drain spells ("mp" damage type, always NE) and Mana Burn hits (an
  // elemental hit whose resource is MP; its affinity is already folded into
  // `damage` by the profile). No reactions (could add later for an MP-clamp AE).
  if (resource === "mp") {
    let curMp = readPropNum(target, ["current_mp", "mp"]);
    // Mana Burn into an Absorb: the element restores MP instead (user ruling
    // 2026-11-26 — affinity applies to Mana Burn like any hit of its element).
    if (affinity === "AB") {
      const maxMp = readPropNum(target, ["max_mp"], curMp);
      const restored = await campRecovery(target, "mp", Math.max(0, damage));
      curMp = readPropNum(target, ["current_mp", "mp"], curMp);
      const gained = Math.max(0, Math.min(restored, maxMp - curMp));
      if (gained > 0) {
        await target.update({ "system.props.current_mp": curMp + gained });
        log(`${prefix}absorbed ${gained} MP on ${targetName}: ${curMp} → ${curMp + gained}${logSuffix}`);
        vfx?.absorb({ tokenUuid, amount: gained });
        _pushLog({ resource: "mp", affinity: "AB", value: gained, valueDirection: "recover", bands: { mp: { from: curMp, to: curMp + gained } } });
      }
      return { resource: "mp", finalValue: gained, valueDirection: "recover", fired: [] };
    }
    if (damage <= 0) {
      if (affinity === "IM") vfx?.immune({ tokenUuid });
      return empty;
    }
    const newMp = Math.max(0, curMp - damage);
    // ACTUAL MP reduced, clamped to what the target had. Drain Spirit recovers
    // half of THIS (MP_DEALT), so a target at 0 MP — or one whose loss the clamp
    // capped — yields a proportionally smaller (or zero) drain. Returning raw
    // `damage` here would over-credit the drain. Mirrors the HP path's finalValue.
    const mpLost = curMp - newMp;
    await target.update({ "system.props.current_mp": newMp });
    log(`${prefix}applied ${mpLost} MP damage to ${targetName}: ${curMp} → ${newMp}${logSuffix}`);
    vfx?.loss({ tokenUuid, resource: "mp", amount: mpLost, affinity, element: _vfxElement, isCrit: _vfxIsCrit });
    _pushLog({ resource: "mp", affinity, value: mpLost, valueDirection: "loss", bands: { mp: { from: curMp, to: newMp } } });
    return { resource: "mp", finalValue: mpLost, valueDirection: "loss", fired: [] };
  }

  // HP path — full affinity rules.
  let curHp = readPropNum(target, ["current_hp", "hp"]);
  const maxHp = readPropNum(target, ["max_hp"], curHp);

  // AB → heal flip.
  if (affinity === "AB") {
    const healed = await campRecovery(target, "hp", Math.max(0, damage));
    curHp = readPropNum(target, ["current_hp", "hp"], curHp);   // it may have moved while its player was asked
    let newHp = curHp;
    if (healed > 0) {
      newHp = capAwareNext(curHp, healed, maxHp, { allowOverflow: mayExceedMax(target) });
      await target.update({ "system.props.current_hp": newHp });
      log(`${prefix}absorbed ${healed} on ${targetName}: ${curHp} → ${newHp} (heal)${logSuffix}`);
      vfx?.absorb({ tokenUuid, amount: newHp - curHp });
      const _sh = readPropNum(target, ["shield_value"], 0);
      vfx?.bar({ tokenUuid, actor: target, hpBefore: curHp, hpAfter: newHp, maxHp, shieldBefore: _sh, shieldAfter: _sh });
      _pushLog({ resource: "hp", affinity: "AB", value: healed, valueDirection: "recover", bands: { hp: { from: curHp, to: newHp } } });
    } else {
      log(`${prefix}no HP change for ${targetName} [AB]${logSuffix} (damage was ${damage})`);
    }
    return { resource: "hp", finalValue: healed, valueDirection: "recover", fired: [] };
  }

  // Normal damage path.
  if (damage > 0) {
    // ── Shield absorption (RAW: Shield soaks damage before HP) ──
    // `shield_value` is a temporary buffer; incoming damage hits it first and
    // only the overflow reaches HP. Absorbs all damage types (shield_type is
    // cosmetic for now). Batched into the same actor.update as the HP write.
    const curShield = readPropNum(target, ["shield_value"], 0);
    let toHp = damage;
    let absorbed = 0;
    let newShield = curShield;
    if (curShield > 0 && !skipShield) {
      absorbed = Math.min(curShield, damage);
      newShield = curShield - absorbed;
      toHp = damage - absorbed;
      log(`${prefix}shield absorbed ${absorbed} on ${targetName}: shield ${curShield} → ${newShield}${logSuffix}`);
      vfx?.loss({ tokenUuid, resource: "shield", amount: absorbed, affinity, element: _vfxElement, isCrit: _vfxIsCrit, pierce: _vfxPierce, impactOwned: !!impactClaimed });
    }

    // Fully absorbed — only the shield changed; HP untouched. The HP bar still
    // shows: its white shield segment takes the hit (emit self-gates otherwise).
    if (toHp <= 0) {
      await target.update({ "system.props.shield_value": newShield });
      vfx?.bar({ tokenUuid, actor: target, hpBefore: curHp, hpAfter: curHp, maxHp, shieldBefore: curShield, shieldAfter: newShield });
      _pushLog({ resource: "shield", affinity, value: damage, valueDirection: "loss", bands: { shield: { from: curShield, to: newShield }, hp: { from: curHp, to: curHp } } });
      return { resource: "hp", finalValue: damage, valueDirection: "loss", fired: [], shieldAbsorbed: absorbed };
    }

    // Overflow → HP, via the reaction AEs (Mercy clamp etc.).
    const { newHp: _reactedHp, dealtDamage, consumedAeIds, consumedSharedNames, fired, followUp } = await resolveDamageReactions({
      target, curHp, rawDamage: toHp,
      // "elementless" is the log's display default, not an element.
      element: (_vfxElement && _vfxElement !== "elementless") ? _vfxElement : null,
      skipAeNames: Array.isArray(skipIncomingAeNames) && skipIncomingAeNames.length
        ? new Set(skipIncomingAeNames.map((n) => String(n ?? "").trim().toLowerCase()).filter(Boolean))
        : null,
      actionHit,
    });
    // HP may have moved while a player was being asked (a heal landing meanwhile):
    // the hit comes off what is there NOW, or that change would be overwritten.
    let reactedHp = _reactedHp;
    const liveHp = readPropNum(target, ["current_hp", "hp"], curHp);
    if (liveHp !== curHp) { curHp = liveHp; reactedHp = Math.max(0, liveHp - dealtDamage); }
    // `hp_floor` AE (Nox Servant): report the post-floor HP the preUpdateActor clamp will write.
    const newHp = floorHp(reactedHp, { curHp, maxHp, floor: actorHpFloor(target) });
    const update = { "system.props.current_hp": newHp };
    if (absorbed > 0) update["system.props.shield_value"] = newShield;
    await target.update(update);
    for (const aeId of consumedAeIds) {
      const ae = target.effects?.get?.(aeId);
      if (ae) {
        try { await ae.delete(); }
        catch (e) { warn("applyDamageToTarget: consume AE delete failed", e); }
      }
    }
    if (consumedSharedNames?.length) await dropSharedSaveCopies(target, consumedSharedNames);
    // A defender reaction (Ninja Log) soaked the hit to 0 — the loss VFX
    // early-returns on amount 0, so float the "BLOCK" cue instead. This is the
    // universal-damage twin of the action-card RESOLVE block (state-handlers),
    // so a non-accuracy source (DoT/hazard/fixed-damage) nullified here still
    // shows feedback. Gated on a fired reduction that brought the landed damage
    // to 0 (a true block), not a plain 0-roll. Ahead of the follow-ups below: they
    // can run for seconds, and the block is what sets them off.
    const blockedByReaction = dealtDamage <= 0
      && fired.some((f) => Number(f.to) <= 0 && Number(f.from) > 0);
    if (blockedByReaction && !fired.some((f) => f.sacrifice)) {
      const blocker = fired.find((f) => Number(f.to) <= 0 && Number(f.from) > 0);
      vfx?.block({ tokenUuid, via: blocker?.wornCarrier ? blocker.aeName : null });
    }
    const reactionNote = fired.length ? ` (reactions: ${fired.map((f) => f.aeName).join(", ")})` : "";
    const shieldNote = absorbed > 0 ? ` [shield −${absorbed}]` : "";
    log(`${prefix}applied ${toHp} dmg to ${targetName} [${affinity}]: ${curHp} → ${newHp}${shieldNote}${reactionNote}${logSuffix}`);
    if (!blockedByReaction) {
      // A killing blow on a creature whose defeat style starts on the hit:
      // begin it right after its damage number pops, not when the action
      // settles. The removal still happens in the settle (defeat-reactor).
      // (A silent Chain commit started it already, on the killing strike.)
      const killing = newHp === 0 && dealtDamage > 0;
      vfx?.loss({ tokenUuid, resource: "hp", amount: dealtDamage, affinity, element: _vfxElement, isCrit: _vfxIsCrit, pierce: _vfxPierce, impactOwned: !!impactClaimed },
        killing ? () => fireDefeatOnHit({ tokenUuid, actor: target, hpAfter: newHp, causeTokenUuid: sourceTokenUuid }) : null);
    }
    if (dealtDamage > 0 && !silent) {
      Promise.all(_shown).catch(() => {}).then(() => import("./symbols.js"))
        .then((m) => m.onDamageShown({ target, tokenUuid, element: _vfxElement, affinity }))
        .catch((e) => warn("applyDamageToTarget: symbol moment failed", e));
    }
    // Transient HP bar (studied hostile NPCs only — gated inside). Carries the
    // shield band so a partially-soaked hit shows white + green shrinking in
    // one sweep. No-ops when nothing changed (reaction clamp to 0).
    vfx?.bar({ tokenUuid, actor: target, hpBefore: curHp, hpAfter: newHp, maxHp, shieldBefore: curShield, shieldAfter: newShield });
    _pushLog({ resource: "hp", affinity, value: damage, valueDirection: "loss", bands: { hp: { from: curHp, to: newHp }, shield: { from: curShield, to: newShield } } });
    // Run post-reduction follow-up effects (Ninja Log → apply "Ninja Log Spent"
    // marker on the wearer) through the normal executor, AFTER the HP write —
    // and after the hit's own number and bar, so a follow-up that plays for
    // seconds (Life Charm's fall-and-revive) stages AFTER the hit it answers.
    // The marker is a direct actor AE independent of the gear, so the once-per-
    // conflict gate survives unequip/re-equip.
    if (Array.isArray(followUp) && followUp.length) {
      const _runFollowUps = async () => {
        // Staggered impacts: this target's number / bar / BLOCK went to the
        // presenter, so wait until they are shown. The follow-ups (and their
        // passive fallback) answer a hit the table can already see. The writes
        // above are done; only this target's own follow-ups wait. Without a
        // deferral _shown is empty and nothing waits.
        if (_shown.length) {
          try { await Promise.all(_shown); }
          catch (e) { warn("applyDamageToTarget: waiting for the deferred hit failed", e); }
        }
        const bdf = globalThis.FUCompanion?.api?.experimental?.battleDirector;
        const dirf = bdf?.getActiveDirector?.() ?? null;
        const tokf = target.getActiveTokens?.()?.[0]?.document ?? null;
        for (const fu of followUp) {
          // `runtimeEffectTable` is where target_ref looks up a labelled targeting
          // row (skill-targeting.findTargetingRow) — without it a follow-up could
          // only aim at reserved refs like "self" (Ninja Log), never at a pick made
          // by an earlier step of the same chain (Earthen Wire's random enemy).
          const fctx = { director: dirf, reactorActor: target, reactorToken: tokf, skill: null, carrierImg: fu.carrierImg ?? null, payload: { ...(fu.payload ?? {}) }, effect_table: fu.effectTable, runtimeEffectTable: fu.effectTable, dCombat: dirf?.dCombat ?? null, ...(fu.resolvedTargets ? { resolvedTargets: fu.resolvedTargets } : {}) };
          // Passive fallback (passive-anim.js): damage dealt by a damage-reaction
          // follow-up is a redirect (Earthen Wire) — an arc from the wearer.
          fctx.__passiveRec = { records: [] };
          // A pick in the defender's own follow-up (a targeting / menu row)
          // opens on the DEFENDER's player, like the opt-in before it
          // (promptDefenderOptIn); before, it fell to the GM (to-do #27).
          try {
            const fuOwner = (!SimMode.active && dirf?.intentChannel) ? ownerUserIdForDamageTarget(target) : null;
            if (fuOwner && fuOwner !== game.user?.id) fctx.remotePrompt = { channel: dirf.intentChannel, targetUserId: fuOwner, combatId: dirf.combatId ?? null };
          } catch { /* local pick */ }
          for (const frow of (fu.rows ?? [])) {
            try { await applyEffectRow(frow, fctx); }
            catch (e) { warn(`applyDamageToTarget: follow-up "${frow.effect_label}" failed`, e); }
          }
          if (!silent && !fu.ownCinematic) {
            import("./passive-anim.js")
              .then((m) => m.playPassiveFallback({ ctx: fctx, carrierName: fu.aeName ?? "passive", redirect: true }))
              .catch((e) => warn("applyDamageToTarget: passive fallback import failed", e));
          }
        }
      };
      // Collected (the RESOLVE hits loop): the caller runs it after every
      // target's write. Otherwise inline, before returning, as always.
      if (Array.isArray(deferFollowUps)) {
        deferFollowUps.push({ tokenUuid, actorUuid: target.uuid ?? null, targetName, aeNames: followUp.map((fu) => fu.aeName ?? null), run: _runFollowUps });
      } else {
        await _runFollowUps();
      }
    }
    return {
      resource: "hp",
      finalValue: Math.max(0, curHp - newHp) + absorbed,
      valueDirection: "loss",
      fired,
      shieldAbsorbed: absorbed,
      // The whole hit before the HP floor of 0 cut it: overkill counts toward MVP damage
      // (grade-tally; user 2026-12-20). Only meaningful when the hit dropped HP to 0.
      dealt: Math.max(0, Math.floor(Number(damage) || 0)),
      // HP right after this hit, before the follow-ups above ran.
      hpAfterHit: newHp,
    };
  }

  // Immune (IM) zeroed the damage — fire the immune cue so the hit isn't silent
  // (other 0-damage cases, e.g. a 0 roll, stay quiet).
  if (affinity === "IM") {
    vfx?.immune({ tokenUuid });
    _pushLog({ resource: "hp", affinity: "IM", value: 0, valueDirection: "none", noEffectReason: "Immune", bands: { hp: { from: curHp, to: curHp } } });
  }
  log(`${prefix}no HP change for ${targetName} [${affinity}]${logSuffix} (damage was ${damage})`);
  return empty;
}

// ── Damage-type override ────────────────────────────────────────────────
//
// Three scopes, written via AE changes rows, looked up in priority order:
//   - `override_attack_damage_type` — overrides ATTACK damage only
//   - `override_spell_damage_type`  — overrides SPELL damage only
//   - `override_all_damage_type`    — overrides BOTH (catch-all)
//
// Resolution: scope-specific key first → `override_all_damage_type` →
// native (the weapon/skill's declared element).
//
// AE author writes ONE changes row depending on intent:
//   - Soul Weapon (RAW: weapon imbue): `override_attack_damage_type`
//   - Future "Pyromancer Affinity" (all spells become Fire):
//     `override_spell_damage_type`
//   - Future "Voidstrider Form" (everything is Dark):
//     `override_all_damage_type`
//
// Treats "" / "None" / null as "no override" so the sheet's default
// passes through cleanly. Backward compatibility: still reads the legacy
// `override_damage_type` key as an alias for the attack scope. That key
// is the pre-refactor name; this kept here so any old AE / migration in
// flight doesn't silently lose its override before being repathed.
export function resolveDamageElementOverride({ actor, scope, native } = {}) {
  if (!actor) return native;
  const props = actor.system?.props ?? {};
  const isReal = (v) => {
    const s = String(v ?? "").trim();
    return s && s.toLowerCase() !== "none";
  };
  const norm = (v) => String(v).trim().toLowerCase();
  // Scope-specific first.
  if (scope === "attack") {
    if (isReal(props.override_attack_damage_type)) return norm(props.override_attack_damage_type);
    // Back-compat alias.
    if (isReal(props.override_damage_type)) return norm(props.override_damage_type);
  } else if (scope === "spell") {
    if (isReal(props.override_spell_damage_type)) return norm(props.override_spell_damage_type);
  }
  // Catch-all fallback.
  if (isReal(props.override_all_damage_type)) return norm(props.override_all_damage_type);
  return native;
}

// ── Passive trigger layer (reaction_config_table-driven) ───────────────
//
// Reaction behaviors live in any item's `system.props.reaction_config_table`.
// The dispatcher walks every item on the caster (not just skill_type==="Passive"
// — buffs / equipment with reactionConfig blobs work the same way), matches rows
// by `reaction_trigger` + filters, and fires the linked `reaction_effect_ref`
// against the item's `effect_table` per the row's `reaction_passive_mode`.
//
// Row fields honored by this dispatcher:
//   reaction_trigger          — must equal the event key (e.g. "creature_completes_spell")
//   reaction_passive_mode     — force/on auto-fire, ask = clickable, off = skip
//                               (the reaction_isPassive boolean was retired 2026-06-07)
//   reaction_source           — "self" / "ally" / "enemy" filters the SUBJECT's disposition vs reactor
//   reaction_action_target    — "ally" / "enemy" / "neutral" requires at least 1 such target in payload
//   condition_formula         — optional formula gate, evaluated against the reactor
//   reaction_passive_mode     — "on" / "ask" / "off" (default "ask"); GM dialog when "ask"
//   reaction_effect_ref       — `effect_label` in the same item's `effect_table` to fire
//
// Fire ctx mirrors the action's chain ctx: reactorActor = the casting
// actor; actionTargetUuids = the action's target token UUIDs.

function dispositionOf(actorOrToken) {
  // Resolve a token document → disposition number. Tries (in order):
  //   1. Direct: actorOrToken.disposition (TokenDocument fast path)
  //   2. Canvas: token on the currently-rendered scene
  //   3. getActiveTokens: linked tokens Foundry tracks across scenes
  //   4. Cross-scene walk: any TokenDocument in any scene whose actor
  //      uuid matches. Needed when the reactor isn't on the active scene
  //      (test harness running RESOLVE off-scene, multi-scene combats).
  // Final fallback: 0 (neutral).
  if (!actorOrToken) return 0;
  if (typeof actorOrToken.disposition === "number") return actorOrToken.disposition;
  let tok = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actorOrToken?.uuid)?.document
    ?? actorOrToken?.getActiveTokens?.()?.[0]?.document
    ?? null;
  if (!tok) {
    const targetUuid = actorOrToken?.uuid;
    const targetId   = actorOrToken?.id;
    for (const scene of game.scenes ?? []) {
      const td = scene.tokens?.find?.((t) => t.actor?.uuid === targetUuid || t.actorId === targetId);
      if (td) { tok = td; break; }
    }
  }
  return Number(tok?.disposition ?? 0);
}

// True if at least one token in `targetUuids` matches `wantDisp` relative
// to `reactorDisp`. wantDisp: "ally" | "enemy" | "neutral".
async function payloadHasTargetOfDisposition(targetUuids, reactorDisp, wantDisp) {
  for (const u of targetUuids) {
    try {
      const t = await fromUuid(u);
      if (!t) continue;
      const td = Number(t.disposition ?? 0);
      if (wantDisp === "ally" && (td === reactorDisp || td === 0)) return true;
      if (wantDisp === "enemy" && reactorDisp !== 0 && td === -reactorDisp) return true;
      if (wantDisp === "neutral" && td === 0) return true;
    } catch (_) {}
  }
  return false;
}

// True if `subjectActorUuid` matches `wantSource` (self/ally/enemy/all)
// relative to the reactor. Used for `reaction_source` filtering.
function subjectMatchesSource(wantSource, subjectActorUuid, reactorActor) {
  if (!wantSource || wantSource === "all") return true;
  if (wantSource === "self") return subjectActorUuid === reactorActor?.uuid;
  // ally/enemy need canvas tokens for both reactor + subject.
  const reactorDisp = dispositionOf(reactorActor);
  const subjTok = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === subjectActorUuid)?.document ?? null;
  const subjDisp = Number(subjTok?.disposition ?? 0);
  // ABSOLUTE sides (the subject's own disposition, whoever is reacting) — what a
  // reactor with no side needs: the Field actor (scripts/field-system) reads as
  // neutral, so "ally"/"enemy" from it would match nobody / only neutrals.
  if (wantSource === "party")   return subjDisp === 1;
  if (wantSource === "hostile") return subjDisp === -1;
  if (wantSource === "ally") return subjectActorUuid !== reactorActor?.uuid && (subjDisp === reactorDisp || subjDisp === 0);
  if (wantSource === "enemy") return reactorDisp !== 0 && subjDisp === -reactorDisp;
  if (wantSource === "neutral") return subjDisp === 0;
  return true;
}

// Lazy + one-shot cache-bust for the skill-formulas import. The
// runtime dispatches via dynamic-import every time it evaluates a
// condition_formula or damage_amount; without this, the boot-time
// cached skill-formulas wins forever and any new identifier (Phase 1
// of Cheap Shot added SINGLE_TARGET_ATTACK + TARGET_STATUS_COUNT)
// resolves to 0 → falsy gate → reaction silently rejected. The
// `?cb=` query forces a fresh fetch on FIRST call; subsequent calls
// reuse the cached promise. Pattern mirrors
// state-handlers.getSkillEffectsExtras (skill-canon-hardening).
let _formulaModulePromise = null;
async function getSkillFormulas() {
  if (_formulaModulePromise) return _formulaModulePromise;
  _formulaModulePromise = import(hotUrl("./skill-formulas.js"));
  return _formulaModulePromise;
}

// Hard-gate match filters (source / action_target / action_intent).
// Returns false if the row doesn't apply to this trigger AT ALL — caller
// drops the row from consideration. condition_formula is intentionally
// NOT evaluated here; see evaluateConditionFormula below.
async function passesMatchFilters(row, item, reactorActor, payload) {
  // 1. Subject-side source filter (e.g. only "self" performed the action).
  const wantSource = String(row.reaction_source ?? "").trim().toLowerCase();
  const subjectActorUuid = payload?.sourceActorUuid ?? null;
  if (!subjectMatchesSource(wantSource, subjectActorUuid, reactorActor)) {
    log(`passive ${item.name}: source filter failed — wantSource="${wantSource}" subjectActorUuid="${subjectActorUuid}" reactorUuid="${reactorActor?.uuid}"`);
    return false;
  }

  // 1b. Damage-SOURCE disposition filter — the WHO that CAUSED the change
  //     (payload.causeActorUuid: the attacker/applier), scoped self/ally/enemy
  //     relative to the reactor. Distinct from reaction_source (section 1),
  //     which scopes the event SUBJECT (the creature the change happened TO).
  //     On a resource-ledger event the subject is the victim (reaction_source
  //     "self") while the cause is the attacker — so "react when an ENEMY makes
  //     ME lose HP" = reaction_source "self" + reaction_damage_source "enemy".
  //     Blank = any (no-op). Pairs with reaction_cause_filter "damage" to mean
  //     "an enemy CREATURE dealt the damage" and exclude self-recoil / a Burn
  //     tick (which has no attacker cause, or whose cause is the original
  //     applier — gated out by the cause filter, not this one). Universal: the
  //     legacy reaction-system already honors this field; this teaches the BD
  //     ledger path the same gate (it was silently ignored before).
  const wantDamageSource = String(row.reaction_damage_source ?? "").trim().toLowerCase();
  if (wantDamageSource) {
    const causeActorUuid = payload?.causeActorUuid ?? null;
    if (!subjectMatchesSource(wantDamageSource, causeActorUuid, reactorActor)) {
      log(`passive ${item.name}: damage_source filter failed — want="${wantDamageSource}" causeActorUuid="${causeActorUuid}" reactorUuid="${reactorActor?.uuid}"`);
      return false;
    }
  }

  // 2. Target-disposition filter — at least one ally/enemy/neutral in payload.
  const wantActionTarget = String(row.reaction_action_target ?? "").trim().toLowerCase();
  if (wantActionTarget && wantActionTarget !== "any") {
    const reactorDisp = dispositionOf(reactorActor);
    const targets = Array.isArray(payload?.targetTokenUuids) ? payload.targetTokenUuids : [];
    if (!(await payloadHasTargetOfDisposition(targets, reactorDisp, wantActionTarget))) {
      log(`passive ${item.name}: action_target filter failed — want="${wantActionTarget}" reactorDisp=${reactorDisp} targets=${targets.length}`);
      return false;
    }
  }

  // 3. Action-intent filter (harmful / aid / neutral).
  const wantIntent = String(row.reaction_action_intent ?? "").trim().toLowerCase();
  if (wantIntent) {
    const payloadIntent = String(payload?.actionIntent ?? "").trim().toLowerCase();
    if (payloadIntent !== wantIntent) {
      log(`passive ${item.name}: action_intent filter failed — want="${wantIntent}" got="${payloadIntent}"`);
      return false;
    }
  }

  // 3b. Action-kind filter — comma-list of action TYPES this reaction accepts
  //     (Attack / Skill / Spell / Item / Guard / …), matched case-insensitively
  //     against payload.actionKind. Blank = any kind. Lets a creature_performs_action
  //     reaction scope to a subset of action types without a hardcoded trigger
  //     (Shadow Possession's Creeped: "Attack,Skill,Spell"; Barrage: "Attack").
  const wantKindRaw = String(row.reaction_action_kind ?? "").trim().toLowerCase();
  //     A dispatch can flip blank to "not you": the Item damage window
  //     (state-handlers' creature_will_deal_damage) stamps
  //     requireExplicitActionKind, so only rows that name Item ride a thrown
  //     shard, not every blank-kind damage rider authored against attacks.
  if (!wantKindRaw && payload?.requireExplicitActionKind === true) {
    log(`passive ${item.name}: action_kind filter failed — blank kind, dispatch requires an explicit one (got="${payload?.actionKind}")`);
    return false;
  }
  if (wantKindRaw) {
    const wantKinds = wantKindRaw.split(",").map((s) => s.trim()).filter(Boolean);
    const gotKind = String(payload?.actionKind ?? "").trim().toLowerCase();
    // FAIL-OPEN when the payload carries no actionKind: a dispatch path that
    // omits the kind must NOT silently drop the reaction (that hid the Tinkerer
    // infusion offer on attacks). Only EXCLUDE when the kind is KNOWN and
    // doesn't match — so Attack-vs-Skill scoping still works whenever the
    // dispatch supplies actionKind (creature_performs_action always does;
    // creature_will_deal_damage does too once the payload includes it).
    if (gotKind && !wantKinds.includes(gotKind)) {
      log(`passive ${item.name}: action_kind filter failed — want="${wantKindRaw}" got="${gotKind}"`);
      return false;
    }
  }

  // 3c. Source-skill name filter — the NAME of the skill whose completion fired
  //     this trigger (payload.sourceSkillName), matched case-insensitively. Blank
  //     = any (no-op for every existing row). Lets a follow-up reaction key off a
  //     SPECIFIC named skill ("after you use Crossfire …") as DATA, with no
  //     skill-name branch in the engine. Primarily for creature_completes_skill.
  //     A comma list names several skills; any of them passes (source-skill-filter.js).
  const wantSkill = String(row.reaction_source_skill ?? "").trim().toLowerCase();
  if (wantSkill && !sourceSkillMatches(wantSkill, payload?.sourceSkillName)) {
    log(`passive ${item.name}: source_skill filter failed — want="${wantSkill}" got="${payload?.sourceSkillName}"`);
    return false;
  }

  // 4. Resource-ledger filters (creature_lose_resource / creature_gain_resource).
  //    Blank = any (no-op for every existing row). reaction_resource_filter
  //    matches payload.resource (hp/mp/ip/fp/…); reaction_cause_filter matches
  //    payload.cause (damage/cost/drain/grant/heal).
  const wantResource = String(row.reaction_resource_filter ?? "").trim().toLowerCase();
  if (wantResource && String(payload?.resource ?? "").toLowerCase() !== wantResource) {
    log(`passive ${item.name}: resource filter failed — want="${wantResource}" got="${payload?.resource}"`);
    return false;
  }
  const wantCause = String(row.reaction_cause_filter ?? "").trim().toLowerCase();
  if (wantCause && String(payload?.cause ?? "").toLowerCase() !== wantCause) {
    log(`passive ${item.name}: cause filter failed — want="${wantCause}" got="${payload?.cause}"`);
    return false;
  }
  // 4b. Damage-SOURCE (origin) filter — the NAME of the effect/skill/status that
  //     dealt this resource change (payload.originLabel: "Burn", "Poison", a
  //     weapon/skill name, …), matched case-insensitively. Blank = any (no-op for
  //     every existing row). This is WHAT caused the change, distinct from the
  //     reaction_source/causeActor "WHO". Lets a reaction key off a specific
  //     damage source as DATA — the engine never branches on "Burn": Wandering
  //     Flame's Ignition fires on `creature_lose_resource` with
  //     reaction_origin_filter "Burn" (whenever a creature loses HP to Burn),
  //     and Poison/Bleed/a named weapon reuse the same filter. The Burn DoT tick
  //     carries originLabel "Burn" (the carrier AE name); a skill that explicitly
  //     "triggers Burn" (Flame Claw / Meteor) labels its detonation row
  //     attacker_name "Burn" so it counts too.
  //     A leading "!" negates it: "!Solar Beam" = any origin EXCEPT Solar Beam (a
  //     charge that must not feed itself from its own release).
  const wantOrigin = String(row.reaction_origin_filter ?? "").trim().toLowerCase();
  const gotOrigin = String(payload?.originLabel ?? "").trim().toLowerCase();
  if (wantOrigin.startsWith("!")) {
    if (gotOrigin === wantOrigin.slice(1).trim()) {
      log(`passive ${item.name}: origin filter failed — excluded="${wantOrigin}" got="${payload?.originLabel}"`);
      return false;
    }
  } else if (wantOrigin && gotOrigin !== wantOrigin) {
    log(`passive ${item.name}: origin filter failed — want="${wantOrigin}" got="${payload?.originLabel}"`);
    return false;
  }
  // 5. Status-ledger filter (creature_status_applied / creature_loses_status).
  //    Blank = any. reaction_status_filter matches payload.status (e.g. "Crisis").
  //    Used by On the Hunt ("when an enemy enters Crisis").
  const wantStatus = String(row.reaction_status_filter ?? "").trim().toLowerCase();
  if (wantStatus && String(payload?.status ?? "").toLowerCase() !== wantStatus) {
    log(`passive ${item.name}: status filter failed — want="${wantStatus}" got="${payload?.status}"`);
    return false;
  }
  return true;
}

// Soft-gate condition formula. Returns `{ ok, raw, value }`:
//   - ok=true  → formula is empty OR evaluates truthy. Row is available.
//   - ok=false → formula evaluated falsy. Row exists for the trigger
//                (matched the hard gates) but is not currently usable —
//                surfaces as a disabled blade with badge.
// A reaction row's own blade label (reaction_offer_label), with {{FORMULA}} slots evaluated
// against the same resolver as its condition_formula. For an "ask" offer whose blade must
// say what it does, e.g. For Whom the Bell Tolls: "Spend 1 Grave Point: +{{SL * 2 + TARGET_STATUS_COUNT}} damage".
// The skill name stays as carrierOwnName.
async function offerLabelFields(row, reactorActor, payload, item) {
  const raw = String(row?.reaction_offer_label ?? "").trim();
  if (!raw) return {};
  try {
    const { evaluateFormula, buildSkillResolver } = await getSkillFormulas();
    const resolver = buildSkillResolver({ actor: reactorActor, payload, skill: item, round: Number(payload?.round ?? 0) || 0 });
    const name = raw.replace(/\{\{([^}]+)\}\}/g, (m, expr) => {
      const v = evaluateFormula(expr.trim(), resolver, 0);
      return Number.isFinite(+v) ? String(Math.round(+v)) : String(v ?? "");
    });
    return { carrierName: name, carrierOwnName: item?.name ?? null };
  } catch (e) { warn(`offer label ${item?.name ?? "?"}: ${e?.message ?? e}`); return {}; }
}

async function evaluateConditionFormula(row, reactorActor, payload, item) {
  const condRaw = String(row.condition_formula ?? "").trim();
  if (!condRaw) return { ok: true, raw: "", value: null };
  const { evaluateFormula, buildSkillResolver } = await getSkillFormulas();
  // ROUND-aware conditions (e.g. Prophetic Defender's even-round Prophecy gain
  // "ROUND % 2 == 0 && ROUND > 0") read the BD round from the trigger payload.
  // The lifecycle dispatch stamps payload.round = director.dCombat.round
  // (buildStandalonePayload); hardcoding round:0 here made every ROUND condition
  // evaluate against 0 (so "ROUND > 0" never passed). Falls back to 0 for
  // payloads that don't carry a round (no regression — those don't use ROUND).
  const round = Number(payload?.round ?? 0) || 0;
  const resolver = buildSkillResolver({ actor: reactorActor, payload, skill: item, round });
  const val = evaluateFormula(condRaw, resolver, 0);
  if (!val) log(`passive ${item?.name ?? "?"}: condition_formula="${condRaw}" → ${val} (falsy)`);
  return { ok: !!val, raw: condRaw, value: val };
}

// Combined helper preserved for callers that want the legacy "matched
// AND condition passed" boolean (firePassiveTriggers, etc.). Pre-resolve
// callers (findPassiveCandidates) split the two phases for badge surfacing.
async function shouldReactionPassiveFire(row, item, reactorActor, payload) {
  if (!(await passesMatchFilters(row, item, reactorActor, payload))) return false;
  const cond = await evaluateConditionFormula(row, reactorActor, payload, item);
  return cond.ok;
}

// ── Auto-affordability walker ─────────────────────────────────────────
//
// Statically walk an effect chain from `startLabel` and tally the
// resources it would debit on the reactor if fired. NO side effects, NO
// document writes, NO async I/O — safe to call inline from
// findPassiveCandidates' hot path.
//
// Used by the standalone reaction dispatcher to surface unaffordable
// reactions as disabled blades with "Not enough MP/HP/IP" badges instead
// of silently filtering them out. The MP-bug class (player clicks a
// reaction that has no MP, nothing happens, no feedback) is the bug
// this exists to prevent.
//
// Walks: `chain` (every step), `consume_resource` (resource tally),
// `consume_charge` (charge tally — only when on_empty defaults to
// "abort"; "skip" rows are soft, no shortfall). Does NOT walk into
// `open_action_menu` options (player choice — each option's cost is
// checked when picked). Other effect_kinds (grant, apply_ae,
// remove_tagged_ae, etc.) don't gate the reactor, so they're a no-op.
//
// consume_charge note: the walker checks the REACTOR's matching charge
// AE regardless of the row's target_ref. The canonical pattern is
// bearer-self charges (Protect / Rampart / Counterattack-style) where
// reactor == target. A non-self target_ref would over-restrict the
// blade rather than under-restrict, which is the safer failure mode.
//
// Inputs:
//   effectTable — { [key]: row } from skill.system.props.effect_table OR
//                 an AE's reactionConfig.effect_table.
//   startLabel  — effect_label of the chain's entry row.
//   actor       — the reactor whose pools / charges are checked.
//   skill       — optional carrier (skill item) for the formula resolver.
//                 Pass when available so SL / CHAR_LEVEL / HAS_SKILL_*
//                 evaluate against the right skill context.
//
// Returns:
//   { ok, debit, chargeDebit, sufficient, shortfalls, badge }
//   - ok           : chain was walkable (start row found).
//   - debit        : Record<resource, totalAmount> after walking.
//   - chargeDebit  : Record<chargeKey, totalCount> after walking.
//   - sufficient   : actor.current >= debit for every resource AND
//                    actor has >= required charges for every chargeKey.
//   - shortfalls   : [{ kind: "resource"|"charge", ... }] for failures.
//                    Resource form: { kind:"resource", resource, required, current }.
//                    Charge form:   { kind:"charge", chargeKey, required, current }.
//   - badge        : "Low MP" / "No Charge" / "Low MP, No Charge" style
//                    label, or null when ok.
// Deep Pockets et al.: an actor's `ip_reduction_value` lowers every IP SPEND
// by that much, never below 1. Mirrors command-itemCreate.buildReducedIpCost so
// BD item-create and skill-config IP spends behave identically (same store, same
// floor). Populate the store via a permanent AE (Deep Pockets).
function actorIpReduction(actor) {
  const n = Number(actor?.system?.props?.ip_reduction_value);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}
export function ipReducedAmount(amount, actor) {
  return amount > 0 ? Math.max(1, amount - actorIpReduction(actor)) : amount;
}

// Estimate the resource cost a `creature_performs_action` SELF-reaction will
// charge when `skill` is performed — so a card can DISPLAY that cost even when
// the skill's own native `cost` is blank because the charge lives on a reaction.
// (The base Dance skill bills its "managed" dances via a `bd_cost` adjust_cost,
// so each dance carries no printed cost of its own.) DISPLAY-ONLY: the reaction's
// `adjust_cost` composes into ar.costOverride and RESOLVE debits it from there, so
// callers must NOT fold this estimate into the action's costSerialized — that would
// be counted twice. Its job is purely to give the card a cost bullet to render
// (and later repaint) at spawn, before any reaction has been composed.
// Returns a resource→amount map (e.g. { mp: 10 }). Each reaction's
// condition_formula + cost formulas evaluate against a payload describing THIS
// skill, so dynamic costs (the dance repeat-discount reading PERFORMED_SKILL /
// AE_FLAG) resolve to the real 10 vs 5.
// `forcedOnly`: count only rows that always fire (force / on). An "ask" row is a surcharge the
// player may decline (Linked Invocation), so a hard affordability gate must not count it.
export function estimatePerformReactionCost(attackerActor, skill, { forcedOnly = false } = {}) {
  const out = {};
  if (!attackerActor?.items || !skill) return out;
  const payload = {
    sourceSkillName: skill.name,
    skillTags: String(skill.system?.props?.skill_tags ?? ""),
  };
  const resolver = buildSkillResolver({ actor: attackerActor, payload, skill, round: 0 });
  for (const item of attackerActor.items) {
    const rct = item.system?.props?.reaction_config_table;
    const et = item.system?.props?.effect_table;
    if (!rct || !et) continue;
    for (const row of Object.values(rct)) {
      if (!row || row.$deleted) continue;
      if (String(row.reaction_trigger ?? "").trim() !== "creature_performs_action") continue;
      if (String(row.reaction_source ?? "self").trim() !== "self") continue;
      if (forcedOnly && !["force", "on"].includes(String(row.reaction_passive_mode ?? "").trim().toLowerCase())) continue;
      const cond = String(row.condition_formula ?? "").trim();
      if (cond && !(Number(evaluateFormula(cond, resolver, 0)) || 0)) continue;
      const ref = String(row.reaction_effect_ref ?? "").trim();
      if (!ref) continue;
      const { debit } = analyzeChainCost(et, ref, attackerActor, item, payload);
      for (const [res, amt] of Object.entries(debit ?? {})) {
        if (amt > 0) out[res] = (out[res] ?? 0) + amt;
      }
    }
  }
  return out;
}

// Is this target_ref the creature itself: "self", or the label of a targeting row whose pool is `self`
// (cps_self, is_self)? `byLabel`: Map of effect_label → row.
export function targetRefIsSelf(ref, byLabel) {
  const r = String(ref ?? "").trim() || "self";
  if (r === "self") return true;
  const row = byLabel?.get?.(r);
  return String(row?.effect_kind ?? "").trim().toLowerCase() === "targeting"
    && String(row.candidate_source ?? "").trim().toLowerCase() === "self";
}

// The resources of `debit` this actor cannot pay. `reserved` = what is already spoken for (the action's
// own cost + the add-ons applied before this one); only the resources in `debit` are compared.
export function resourceShortfalls(actor, debit, reserved = null) {
  const out = [];
  for (const [resource, required] of Object.entries(debit ?? {})) {
    const def = RESOURCE_PROPS[resource];
    if (!def) continue;
    const current = Number(actor?.system?.props?.[def.prop] ?? 0) || 0;
    if (resource === "ip" && bearsSymbol(actor, "creation") && inBattle()) continue;   // Symbol of Creation can pay it
    if (resource === "fp" && globalThis.FUCompanion?.api?.merchant?.canPayFabula?.(actor, required)) continue;   // For a Better Future: Trade Points
    if (current - (Number(reserved?.[resource]) || 0) < required) out.push({ kind: "resource", resource, required, current });
  }
  return out;
}

// "Low MP", "Low MP/HP"; null when nothing is short.
export function lowResourceBadge(shortfalls) {
  if (!shortfalls?.length) return null;
  return "Low " + shortfalls.map((s) => (s.resource === "zero_power" ? "ZP" : s.resource.toUpperCase())).join("/");
}

// `reserved`: see resourceShortfalls. Only a caller that still has the action's cost AHEAD of it (a card
// before RESOLVE) passes it; afterwards the pool already shows it.
export function analyzeChainCost(effectTable, startLabel, actor, skill = null, payload = {}, { reserved = null } = {}) {
  const out = {
    ok: false, debit: {}, chargeDebit: {}, variable: false,
    sufficient: true, shortfalls: [], badge: null,
  };
  if (!effectTable || typeof effectTable !== "object" || !startLabel || !actor) return out;
  const byLabel = new Map();
  for (const r of Object.values(effectTable)) {
    if (!r || r.$deleted) continue;
    const lbl = String(r.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  if (!byLabel.has(startLabel)) return out;

  const resolver = buildSkillResolver({ actor, payload, skill, round: 0 });
  const seen = new Set();
  const debit = {};
  // What the action's PRICE reads when it differs from what the gate must allow:
  // Bind and Summon is gated at its cheapest option (25 MP) but costs 30 unless a
  // Quick Summoning option is taken. Display only, never part of affordability.
  const listExtra = {};
  const chargeDebit = {};
  let variable = false;

  // Does `label`'s reachable chain contain a SELF resource/charge cost? Used to
  // flag choice-gated costs (open_action_menu options / confirm branches) as
  // "variable" so the picker can show e.g. "Varied" instead of undercounting.
  const hasCostUnder = (lbl, seenC = new Set()) => {
    if (!lbl || seenC.has(lbl)) return false;
    seenC.add(lbl);
    const r = byLabel.get(lbl); if (!r) return false;
    const k = String(r.effect_kind ?? "").trim().toLowerCase();
    if (k === "consume_resource") {
      return targetRefIsSelf(r.target_ref, byLabel) && !!RESOURCE_PROPS[String(r.consume_resource ?? "").trim().toLowerCase()];
    }
    // A surcharge folded into the ACTION's cost is still the reactor's own spend.
    if (k === "adjust_cost") {
      return !["subtract", "multiply"].includes(String(r.cost_operation ?? "add").trim().toLowerCase())
        && !!RESOURCE_PROPS[String(r.cost_resource ?? "mp").trim().toLowerCase()];
    }
    if (k === "consume_charge") return String(r.on_empty ?? "abort").toLowerCase() === "abort" && !!String(r.charge_key ?? "").trim();
    if (k === "chain") return parseEffectRefList(r.chain_steps).some((s) => hasCostUnder(s, seenC));
    if (k === "open_action_menu") return parseEffectRefList(r.menu_option_refs).some((s) => hasCostUnder(s, seenC));
    if (k === "confirm") return parseEffectRefList(r.confirm_button_refs).some((s) => hasCostUnder(s, seenC));
    return false;
  };

  function walk(label) {
    if (!label || seen.has(label)) return;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row) return;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "consume_resource") {
      // Only the actor's OWN spend is a cost — a consume targeting an enemy
      // (e.g. an MP-drain) is a mechanic, not the caster's cost.
      if (!targetRefIsSelf(row.target_ref, byLabel)) return;
      // A DRAIN is not a cost. `on_empty:"drain"` takes whatever is left rather
      // than demanding the full amount, so being short must NOT mark the row
      // unavailable — otherwise a forced HP-loss curse (Cursed Sword) switches
      // itself off at exactly the moment it matters, gated "Low HP" while the
      // wielder is dying. Affordability only means "can you pay in full", which
      // a drain never requires.
      if (String(row.on_empty ?? "").trim().toLowerCase() === "drain") return;
      const resource = String(row.consume_resource ?? row.grant_resource ?? "").trim().toLowerCase();
      const def = RESOURCE_PROPS[resource];
      if (!def) return;
      const amountRaw = row.consume_amount ?? row.grant_amount;
      let amount = Number(evaluateFormula(amountRaw, resolver, 0)) || 0;
      // IP spends honor the actor's ip_reduction_value (Deep Pockets) so the
      // "Low IP" gate matches the actually-debited cost.
      if (resource === "ip") amount = ipReducedAmount(amount, actor);
      if (amount > 0) debit[resource] = (debit[resource] ?? 0) + amount;
      return;
    }
    if (kind === "adjust_cost") {
      // A SURCHARGE the reaction adds to the host action's cost (Barrage's extra
      // target, the Dance engine's per-dance MP). It leaves the reactor's pool at
      // RESOLVE instead of mid-chain, but it's still their own spend — so it gates
      // availability exactly like consume_resource. Without this an auto-fire
      // (force/on) pill would light up for an actor who can't pay, which is the
      // very state `available:false` exists to prevent. A DISCOUNT never gates: it
      // lowers the bill.
      const resource = String(row.cost_resource ?? "mp").trim().toLowerCase();
      const def = RESOURCE_PROPS[resource];
      if (!def) return;
      // A factor (multiply, e.g. Ceaseless Battlefield's halving) is not a debit of its own.
      if (String(row.cost_operation ?? "add").trim().toLowerCase() === "multiply") return;
      let amount = Number(evaluateFormula(row.cost_amount, resolver, 0)) || 0;
      if (String(row.cost_operation ?? "add").trim().toLowerCase() === "subtract") amount = -Math.abs(amount);
      if (resource === "ip" && amount > 0) amount = ipReducedAmount(amount, actor);
      if (amount > 0) debit[resource] = (debit[resource] ?? 0) + amount;
      return;
    }
    if (kind === "consume_charge") {
      // on_empty: "abort" (default) → missing charge fails the chain
      // → real gate. on_empty: "skip" → missing charge silently noops
      // → soft, don't surface as shortfall.
      const onEmpty = String(row.on_empty ?? "abort").trim().toLowerCase();
      if (onEmpty !== "abort") return;
      const chargeKey = String(row.charge_key ?? "").trim();
      if (!chargeKey) return;
      const count = Math.max(1, Math.floor(Number(row.count ?? 1) || 1));
      chargeDebit[chargeKey] = (chargeDebit[chargeKey] ?? 0) + count;
      return;
    }
    if (kind === "chain") {
      const steps = String(row.chain_steps ?? "")
        .split(/[,\n]+/g).map((s) => s.trim()).filter(Boolean);
      for (const s of steps) walk(s);
      return;
    }
    if (kind === "open_action_menu") {
      // Arcanum dynamic-source menu (Bind and Summon): the summon MP cost lives on
      // the menu row (all summon options share it). Surface it for affordability —
      // Free while merged (the pick is a free Pulse/Dismiss). Mirrors the preview.
      if (String(row.menu_dynamic_source ?? "").trim().toLowerCase() === "arcanum") {
        let merged = 0;
        try { merged = Number(evaluateFormula("ARCANUM_MERGED", resolver, 0)) || 0; } catch {}
        if (merged > 0) return;
        const amount = summonCostViaResolver(row, resolver);
        if (amount > 0) debit.mp = (debit.mp ?? 0) + amount;
        const listPrice = summonCostViaResolver(row, resolver, { quickReduce: false });
        if (listPrice > amount) listExtra.mp = (listExtra.mp ?? 0) + (listPrice - amount);
        return;
      }
      // Options are player choices — NOT summed into the fixed cost (you pick
      // ONE). But if any option carries a self-cost, flag the action variable.
      if (row.free_mode !== true) {
        const optRefs = parseEffectRefList(row.menu_option_refs);
        if (optRefs.some((r) => hasCostUnder(r))) variable = true;
        const inline = Array.isArray(row.menu_options) ? row.menu_options
          : (row.menu_options && typeof row.menu_options === "object" ? Object.values(row.menu_options) : []);
        if (inline.some((o) => ["consume_resource", "consume_charge"].includes(String(o?.effect_kind ?? "").toLowerCase()))) variable = true;
        // Affordability: a menu is only usable if AT LEAST ONE option is
        // affordable. When EVERY option costs more than the actor has, the menu
        // can't be opened to anything — surface the CHEAPEST option's shortfall
        // so the pill disables (Gadgets: all infusions cost 2 IP → unusable at
        // 0 IP). A cost-free option is always affordable, so one free choice
        // keeps the menu open. A single option the actor cannot pay for is dimmed
        // in the menu itself (buildMenuOptions); this only gates the
        // all-unaffordable case. (Ref-based options only — inline-object option
        // costs stay choice-gated via the variable flag.)
        if (optRefs.length) {
          let anyAffordable = false;
          let cheapest = null;
          for (const r of optRefs) {
            const s = analyzeChainCost(effectTable, r, actor, skill, payload, { reserved });
            if (!s.ok || s.sufficient) { anyAffordable = true; break; }
            const tot = Object.values(s.debit).reduce((a, b) => a + b, 0)
                      + Object.values(s.chargeDebit).reduce((a, b) => a + b, 0);
            if (!cheapest || tot < cheapest.tot) cheapest = { debit: s.debit, chargeDebit: s.chargeDebit, tot };
          }
          if (!anyAffordable && cheapest) {
            for (const [res, amt] of Object.entries(cheapest.debit)) debit[res] = (debit[res] ?? 0) + amt;
            for (const [k, c] of Object.entries(cheapest.chargeDebit)) chargeDebit[k] = (chargeDebit[k] ?? 0) + c;
          }
        }
      }
      return;
    }
    if (kind === "confirm") {
      // Branch buttons are player choices — flag variable if any branch costs.
      if (parseEffectRefList(row.confirm_button_refs).some((r) => hasCostUnder(r))) variable = true;
      return;
    }
    if (kind === "summon_arcanum") {
      // The summon MP cost lives inside the effect_kind (cancel-safe: pick then
      // debit), so surface it here for affordability. Free while merged (the
      // action is a free Pulse/Dismiss). Mirrors the preview cost chip.
      let merged = 0;
      try { merged = Number(evaluateFormula("ARCANUM_MERGED", resolver, 0)) || 0; } catch {}
      if (merged > 0) return;
      const amount = summonCostViaResolver(row, resolver);
      if (amount > 0) debit.mp = (debit.mp ?? 0) + amount;
      const listPrice = summonCostViaResolver(row, resolver, { quickReduce: false });
      if (listPrice > amount) listExtra.mp = (listExtra.mp ?? 0) + (listPrice - amount);
      return;
    }
    // grant / apply_ae / remove_tagged_ae / leave_combat / etc.: not a gate on
    // the reactor; no-op.
  }
  walk(startLabel);

  out.ok = true;
  out.debit = debit;
  out.listExtra = listExtra;
  out.chargeDebit = chargeDebit;
  out.variable = variable;

  // Resource shortfalls.
  out.shortfalls.push(...resourceShortfalls(actor, debit, reserved));
  if (out.shortfalls.length) out.sufficient = false;
  // Charge shortfalls — sum the reactor's matching enabled charge AEs
  // for each required key. findChargeAEsOnActor excludes disabled AEs.
  for (const [chargeKey, required] of Object.entries(chargeDebit)) {
    const hits = findChargeAEsOnActor(actor, { key: chargeKey });
    const current = hits.reduce((acc, h) => acc + (Number(h.charges) || 0), 0);
    if (current < required) {
      out.shortfalls.push({ kind: "charge", chargeKey, required, current });
      out.sufficient = false;
    }
  }

  if (!out.sufficient) {
    // Short badge — rubber-stamp overlay has limited horizontal space.
    // Resources: "Low MP" / "Low MP/HP" (existing convention).
    // Charges:   "No Charge" (singular; players don't think of the
    //            internal chargeKey, just "the skill's charge").
    // Mixed:     "Low MP, No Charge".
    const resShort   = out.shortfalls.filter((s) => s.kind === "resource");
    const chargeShort = out.shortfalls.filter((s) => s.kind === "charge");
    const parts = [];
    if (resShort.length) parts.push(lowResourceBadge(resShort));
    if (chargeShort.length) parts.push("No Charge");
    out.badge = parts.join(", ");
  }
  return out;
}

// Resolve the four-state mode (on/ask/off/force) for a reaction-config
// passive row. Reads `reaction_passive_mode`, default "ask".
//
// Modes (per [[force-mode-for-engine-mandatory-reactions]]):
//   "on"    — auto-fire on match; surfaces as Auto chip / pill (player
//             sees what fired)
//   "ask"   — player decides (pill button / menu blade)
//   "off"   — never fires (toggle-off for intrusive passives)
//   "force" — auto-fires like "on" but UI-invisible — for engine
//             housekeeping (Protect charge refresh etc.). NOT shown
//             in pill row, NOT shown in menu, NOT shown in Passive
//             Manager toggle list.
function resolveReactionPassiveMode(row) {
  const explicit = String(row?.reaction_passive_mode ?? "").trim().toLowerCase();
  if (explicit === "on" || explicit === "ask" || explicit === "off" || explicit === "force") return explicit;
  return "ask";
}

// Note: the legacy `resolvePassiveMode(props)` shim that read top-level
// `passive_mode` / `passive_optional` was removed 2026-05-30 along with
// the template columns. Mode lives exclusively on
// `reaction_config_table[N].reaction_passive_mode` now; read it via
// `resolveReactionPassiveMode` above.

async function promptPassiveOptin(itemName, reactorActor, description) {
  if (!ui?.notifications) return true;
  if (typeof Dialog !== "function") return true;
  return new Promise((resolve) => {
    new Dialog({
      title: `Passive: ${itemName}`,
      content: `<p><strong>${reactorActor?.name ?? "Reactor"}</strong> may fire <strong>${itemName}</strong>.</p>${description ?? ""}<p><em>Apply this passive's effect now?</em></p>`,
      buttons: {
        apply: { label: "Apply", callback: () => resolve(true) },
        skip:  { label: "Skip",  callback: () => resolve(false) },
      },
      default: "apply",
      close: () => resolve(false),
    }).render(true);
  });
}

// Pre-resolve reaction candidates — same matcher as firePassiveTriggers
// but DOES NOT execute the effects. Returns the metadata the action card
// (or token-anchored reaction menu) needs to surface reaction options
// before Confirm:
//   { carrierKind, carrierUuid, carrierName, rowKey, mode, kind, ref,
//     carrierImg, carrierDescription }
//
// Modes (passive only — manual reactions ignore this and always require
// a click):
//   "on"  → caller treats as auto-accepted (renders as Auto chip, applied
//           on resolve)
//   "ask" → caller renders as clickable; pending player decision
//   "off" → caller auto-rejects (not rendered, not applied)
//
// Kinds (DERIVED from `reaction_passive_mode` — the reaction_isPassive
// boolean was retired 2026-06-07):
//   "passive" → mode on/force/off. on/force auto-fire; off auto-rejected.
//   "manual"  → mode ask. Requires the player to click; surfaces in the
//               menu as an active blade. (Kept as a label for downstream
//               readers; it is purely `mode === "ask"`.)
//
// Classify a reaction row as "action-creating" or "state-only" by
// walking its effect chain from `reaction_effect_ref` through any
// `chain` / `open_action_menu` references. An action-creating reaction
// is one whose acceptance would spawn a player-driven action — a free
// action (open_action_menu free_mode) OR (future) a post-resolve card
// like Counterattack. State-only reactions resolve immediately
// (apply_ae, grant, modify_damage_taken, etc.).
//
// Used by the multi-reactor dispatch orchestrator: action-creating
// reactions are EXCLUSIVE (one runs at a time, others' pills show
// "<actor> Acting" until re-gate); state-only reactions are
// CONCURRENT (fire freely).
//
// Effect_kinds that mark a row as action-creating:
//   - `open_action_menu` with `free_mode: true` → enqueues free action
//   - (future) `spawn_action_card` / `post_resolve_card` etc.
//
// Returns `true` if any reachable effect in the chain is action-creating.
export function isActionCreatingReaction(item, reactionRow) {
  if (!item || !reactionRow) return false;
  return reactionChainHas(item.system?.props?.effect_table ?? {}, reactionRow, rowIsActionCreating);
}

// A row that, by itself, enqueues a player-driven action.
function rowIsActionCreating(row) {
  if (!row) return false;
  const kind = String(row.effect_kind ?? "").trim().toLowerCase();
  // open_action_menu with free_mode → enqueues free action via FREE_ACTION_WINDOW
  if (kind === "open_action_menu" && row.free_mode === true) return true;
  // free_action ALWAYS enqueues a free action (its whole purpose)
  if (kind === "free_action") return true;
  // Future post-resolve card spawns wire here. Add new effect_kinds
  // to this list as they ship.
  // if (kind === "spawn_action_card") return true;
  return false;
}

// A row that grants an activation OUTSIDE the turn order: an action-creating
// row, a take_turn_next (moves a creature up / grants it a turn), or a
// modify_turns that may ADD a turn (a positive literal, or a formula that is
// not a plain number: it can come out positive). Stop's "-1" is not one.
function rowGrantsExtraActivation(row) {
  if (rowIsActionCreating(row)) return true;
  const kind = String(row?.effect_kind ?? "").trim().toLowerCase();
  if (kind === "take_turn_next") return true;
  if (kind === "modify_turns") {
    const raw = String(row.turns_delta ?? "").trim() || "-1";
    const n = Number(raw);
    return Number.isFinite(n) ? n > 0 : true;
  }
  return false;
}

// A reaction whose whole effect is a free ATTACK (plus its animation): Reaper's
// Cross Reaping ("when you reduce a creature to 0 HP, perform a free attack").
// With no opponent left standing it has nothing to hit, so it is not offered
// (session 2026-12-19: it procced on the last monster). A chain with any other
// effect (a heal, a status, a resource) keeps its offer. Pure.
export function reactionIsOnlyFreeAttack(effectTable, refLabel) {
  const startRef = String(refLabel ?? "").trim();
  if (!startRef) return false;
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const label = String(r.effect_label ?? "").trim();
    if (label) byLabel.set(label, r);
  }
  const seen = new Set();
  const queue = [startRef];
  let attacks = 0;
  while (queue.length) {
    const label = queue.shift();
    if (seen.has(label)) continue;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row) return false;   // an unresolved step: don't guess
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "chain") {
      for (const s of String(row.chain_steps ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean)) queue.push(s);
      continue;
    }
    if (kind === "play_animation") continue;
    if (kind === "free_action" && /^attack$/i.test(String(row.action_ref ?? "").trim())) { attacks += 1; continue; }
    return false;
  }
  return attacks > 0;
}

// True only when a Battle Director fight is running and no opponent of `actor`
// is left standing (living, visible, targetable). Outside a fight: false.
function noOpponentStanding(actor) {
  try {
    const dc = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat;
    if (!dc?.combatants) return false;
    return directorOpponentsOf(actor).length === 0;
  } catch { return false; }
}

// Walk a reaction row's effect chain from `reaction_effect_ref` through any
// `chain` steps and `open_action_menu` options (refs + inline); true when
// `pred` holds for any reachable row. Pure.
export function reactionChainHas(effectTable, reactionRow, pred) {
  if (!reactionRow || typeof pred !== "function") return false;
  const startRef = String(reactionRow.reaction_effect_ref ?? "").trim();
  if (!startRef) return false;

  // Build a lookup of effect rows by label from the carrier's effect_table.
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const label = String(r.effect_label ?? "").trim();
    if (label) byLabel.set(label, r);
  }

  const seen = new Set();
  const queue = [startRef];
  while (queue.length) {
    const label = queue.shift();
    if (seen.has(label)) continue;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row) continue;
    if (pred(row)) return true;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    // Chain: walk every step.
    if (kind === "chain") {
      const steps = String(row.chain_steps ?? "").split(/[,\n]/).map(s => s.trim()).filter(Boolean);
      for (const s of steps) queue.push(s);
      continue;
    }
    // open_action_menu (non-free_mode): walk both refs form + inline.
    // Each inline option carries its own effect_kind.
    if (kind === "open_action_menu") {
      const refs = String(row.menu_option_refs ?? "").split(/[,\n]/).map(s => s.trim()).filter(Boolean);
      for (const ref of refs) queue.push(ref);
      const opts = row.menu_options;
      const inline = Array.isArray(opts) ? opts
        : (opts && typeof opts === "object" ? Object.values(opts) : []);
      for (const opt of inline) {
        if (opt && typeof opt === "object" && pred(opt)) return true;
      }
    }
  }
  return false;
}

// Does this reaction row grant an activation outside the turn order? The
// family a boss rule's closed round refuses (boss-rules.js
// extraActivationsClosed; user rule 2026-12-13). A superset of
// isActionCreatingReaction, whose meaning (peer deferral) is unchanged.
// State-only rows (Bimagus bim_sweep, Rhapsody rh_unpend) are false.
export function grantsExtraActivation(item, reactionRow) {
  if (!item || !reactionRow) return false;
  return reactionChainHas(item.system?.props?.effect_table ?? {}, reactionRow, rowGrantsExtraActivation);
}
export function grantsExtraActivationForAE(ae, reactionRow) {
  if (!ae || !reactionRow) return false;
  return reactionChainHas(ae.flags?.[FLAG_NS]?.reactionConfig?.effect_table ?? {}, reactionRow, rowGrantsExtraActivation);
}
// Table form, for a caller that already holds the carrier's effect_table.
export const effectTableGrantsExtraActivation = (effectTable, reactionRow) =>
  reactionChainHas(effectTable, reactionRow, rowGrantsExtraActivation);

// A pre-evaluated candidate ({ carrierUuid, carrierKind, rowKey }): does its
// row grant an extra activation? Reads the carrier doc. Never throws.
export async function candidateGrantsExtraActivation(cand) {
  try {
    const carrier = cand?.carrierUuid ? await fromUuid(cand.carrierUuid).catch(() => null) : null;
    if (!carrier) return false;
    const isAe = cand.carrierKind === "ae";
    const cfg = isAe ? carrier.flags?.[FLAG_NS]?.reactionConfig?.reaction_config_table : carrier.system?.props?.reaction_config_table;
    const row = cfg?.[cand.rowKey] ?? null;
    if (!row) return false;
    return isAe ? grantsExtraActivationForAE(carrier, row) : grantsExtraActivation(carrier, row);
  } catch { return false; }
}

// Is the round closed to extra activations? (boss-rules.js; a boss rule
// decides, e.g. Nidhogg from 0 HP through his fall.) Sync; no director = open.
export function extraActivationsClosedNow(director = null) {
  return extraActivationsClosed(director ?? getActiveBdDirector());
}

// AE-borne reactions (carrier is an AE, not an Item). Same walker,
// reads from the AE's flags.fabula-ultima-companion.reactionConfig.
export function isActionCreatingReactionForAE(ae, reactionRow) {
  if (!ae || !reactionRow) return false;
  const cfg = ae.flags?.[FLAG_NS]?.reactionConfig;
  const fakeItem = { system: { props: { effect_table: cfg?.effect_table ?? {} } } };
  return isActionCreatingReaction(fakeItem, reactionRow);
}

// Single-mode model (2026-06-07): every matching non-deleted row is
// returned regardless of mode — the caller surfaces it per its
// `reaction_passive_mode` (off = auto-reject, ask = clickable, on/force =
// auto). The old `includeManual` filter (which dropped manual rows) is gone.
//
// `includeUnavailable` (default false) controls whether reactions that
// pass the hard match gates BUT fail their condition_formula or chain
// affordability check are returned. Default behavior (legacy) drops them
// for callers that just want "what can fire right now" — Cheap Shot
// card-reaction aggregator, etc. The standalone-reaction dispatcher opts
// in with `includeUnavailable: true` so it can surface them as disabled
// blades with badges ("Not enough MP" / "Conditions not met") rather
// than silently filtering them — the player gets visible feedback for
// WHY the reaction isn't usable.
//
// Each returned candidate carries:
//   { ..., available: boolean, unavailableReason: string|null }
// `available: false` candidates are still in the array; the caller
// decides how to render them.
// Weapons now carry reaction_config_table (Option B — weapons are skill-shaped
// action sources). Unlike skills/AEs, a weapon's reactions are only live when
// the weapon is actually in play, so we gate weapon-type carriers:
//
//   - The ACTING creature (the one whose action fired this trigger — i.e.
//     casterActor === payload.sourceActorUuid) only fires the weapon that
//     struck. payload.weaponUuid identifies it, so a second equipped weapon
//     (two-weapon) or an inventory weapon doesn't also fire its on-hit row.
//   - A BYSTANDER reactor (target / ally reacting to someone else's action)
//     fires its own EQUIPPED weapons; payload.weaponUuid belongs to the
//     attacker and must not gate the bystander's gear out.
//   - No weapon context (lifecycle triggers etc.) → equipped weapons only.
//
// Non-weapon carriers (skills, equipment, accessories, AEs) are never gated.
export function weaponReactionInPlay(item, payload, casterActor) {
  // Polymorph: while transformed only the FORM's copied items carry live
  // reactions — the bearer's class passives and gear are dormant. Sits here
  // because this is the one item-carrier gate every trigger scan and the
  // reaction deck already call; AE-borne reactions are unaffected.
  if (!polymorphItemInPlay(item, casterActor)) return false;
  if (String(item?.system?.props?.item_type ?? "").toLowerCase() !== "weapon") return true;
  const usedUuid = payload?.weaponUuid ?? null;
  const actingActorUuid = payload?.sourceActorUuid ?? null;
  const reactorIsActor = !!actingActorUuid && casterActor?.uuid === actingActorUuid;
  if (usedUuid && reactorIsActor) return item.uuid === usedUuid;
  return item?.system?.props?.isEquipped === true;
}

// Container-linked reaction carriers — the gear `_skill`-inside model: a
// skill_type "Passive" `_skill` whose `system.container` points at an equippable
// gear shell (Skull Orb, Ninja Log). Its reaction is only LIVE while that shell
// is equipped. Mirrors weaponReactionInPlay's equip gate, but keyed off the
// CONTAINER item's `isEquipped` (the `_skill` itself has no equip state).
// Fail-open when the container is missing/dangling or isn't equippable gear, so
// ordinary (non-gear-linked) skill/AE reactions are never gated.
// Does `actor` hold its OWN (not inside any container) skill with `item`'s name?
function actorKnowsOwnSkill(actor, item) {
  const name = String(item?.name ?? "").trim().toLowerCase();
  if (!name) return false;
  for (const it of actor?.items ?? []) {
    if (it === item || it?.id === item?.id) continue;
    if (!String(it.system?.props?.skill_type ?? "").trim()) continue;
    const c = String(it.system?.container ?? "").trim();
    if (c && c !== "-") continue;
    if (String(it.name ?? "").trim().toLowerCase() === name) return true;
  }
  return false;
}

export function containerReactionInPlay(item, casterActor, payload) {
  const containerId = item?.system?.container;
  if (!containerId) return true;
  const container = casterActor?.items?.get?.(containerId);
  if (!container) return true;
  // Arcanum children (Merge/Pulse/Dismiss `_skill`s) are LIVE only while their
  // Arcanum is merged — the reaction analogue of the gear-equip gate below. Before
  // summon (no merge AE) the Arcanum sits bound but dormant, so its Merge regen
  // reaction must NOT fire. Checked BEFORE the GEAR gate: an Arcanum isn't gear, so
  // it would otherwise hit the fail-open path and leak its reaction pre-summon.
  if (isArcanumContainer(container)) return isArcanumMerged(casterActor, container);
  const itemType = String(container.system?.props?.item_type ?? "").toLowerCase();
  const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
  if (!GEAR.has(itemType)) return true;
  // ONE copy of a skill is offered (AE gate isActiveSkillCopy, 12-06): the learned
  // copy, else the first worn gear copy. The others sleep; their item's level still
  // adds to the skill (the ONE skill-level rule). 12-06: Hina's own Protect + The
  // Selfless's Protect. Without the gate (unit tests): the learned-copy check alone.
  const gateApi = globalThis.FUCompanion?.api?.activeEffectConditionalGate;
  const activeCopy = typeof gateApi?.isActiveSkillCopy === "function"
    ? gateApi.isActiveSkillCopy(casterActor, item)
    : !actorKnowsOwnSkill(casterActor, item);
  if (!activeCopy) return false;
  // `Versatile` (Keyword Repository RJqcUnjSTQeMiA7Z): "This ability can be used
  // even if you don't have this item equipped" — a declared opt-out of the equip
  // gate, declared on the `_skill` (checkbox prop or the durable flag — see
  // skillDeclaresVersatile). Per-`_skill` rather than per reaction row because
  // Versatile is a property of the ABILITY, and because the skill PICKER has its
  // own separate equip gate that must read the same declaration (an activatable
  // ability may own no reaction rows at all).
  if (skillDeclaresVersatile(item)) return true;
  if (container.system?.props?.isEquipped === true) return true;
  // A WEAPON container that was actually USED in the triggering action counts as
  // "in play" even when it isn't flagged isEquipped — NPC weapons are almost never
  // marked equipped (they rely on weapon-USED gating, as the legacy on-weapon
  // `weaponReactionInPlay` path did). Mirror that: only the acting attacker, only
  // the matching weapon. Per-row `reaction_requires_weapon_used` still constrains
  // WHICH rows fire; this just stops the equip flag from gating the item out.
  if (itemType === "weapon") {
    const usedUuid = payload?.weaponUuid ?? null;
    const actingUuid = payload?.sourceActorUuid ?? null;
    const reactorIsActor = !!actingUuid && casterActor?.uuid === actingUuid;
    if (usedUuid && reactorIsActor && container.uuid === usedUuid) return true;
  }
  // The item being UNEQUIPPED counts as "in play" for its OWN unequip trigger,
  // even though isEquipped is already false by the time the hook fires — so a gear
  // `_skill` can clean up on removal (Apple o' Archer: remove its ranged-taunt aura).
  // Scoped to the just-removed item via payload.unequippedItemUuid, mirroring the
  // used-weapon bypass above.
  if (payload?.trigger === "creature_unequips_item" && payload?.unequippedItemUuid
      && container.uuid === payload.unequippedItemUuid) return true;
  return false;
}

// ── Reaction gating: action-blocking debuffs + Suppressed ──────────────────
// Ruling (Onigensou, 2026-11-04): a debuff that blocks a command blocks every
// use of that action type, wherever it is offered — not just the menu button.
// "Reaction" is only the mechanism; what the debuffs read is Active vs Passive:
//   Active  = the player chooses to use it  → reaction_passive_mode "ask"
//   Passive = fires on its own              → "on" / "force"
// skill_type can't tell them apart (Barrage AND Cheap Shot are typed Passive).
//
//   Check A (ask rows on ITEMS): the category of what the reaction comes from —
//     gear-granted → Equipment (Disarmed), consumable → Item (Panic),
//     skill_type Spell → Spell (Silence), anything else → Skill (Paralyzed).
//     Rows carried by an AE / granted by someone else's skill skip A: the action
//     that put them there already passed its own gate.
//   Check B (every ask row): the free actions it grants. Blocked only when the
//     reaction's WHOLE payload is free actions (plus cost/target plumbing) and
//     every label they grant is blocked. Anything with another outcome
//     (Glowstick's damage step, High Speed's menu) stays open; the free-action
//     menu / DECLARE backstop already greys the blocked part. A grant is sorted
//     by what it COUNTS AS, not which picker it opens: a Skill/Spell grant
//     restricted to tag:inventory skills is an Inventory (Item) action, per the
//     2026-09-28 ruling DECLARE already enforces (countsAsItem) — so Emergency
//     Item's "Item, or an inventory Skill" is all-Item and Panic stops it.
//   Suppressed (`disable_passive`), players and monsters alike: on/force rows
//     of a non-gear skill labelled Passive that has NO ask row. Choosable rows
//     are the command debuffs' job, never Suppressed's (no reaction is blocked
//     by both families); a skill with a choosable row is Active, and its auto
//     rows are its machinery (Dance's cost).
//
// Exemptions: Domination State (all gates inert), and ignore_gating_<ae> skill
// tags on the carrier (must name every AE blocking that label), as the menu.
// Only the LABEL gates feed A/B; the Charm-style intent filter stays per-entry.
const REACTION_GEAR_ITEM_TYPES = new Set(["accessory", "armor", "weapon", "shield"]);
const _lc = (v) => String(v ?? "").trim().toLowerCase();

// Category of an item-carried reaction, for Check A.
export function reactionCarrierCategory(item, actor) {
  const p = item?.system?.props ?? {};
  const own = _lc(p.item_type);
  if (REACTION_GEAR_ITEM_TYPES.has(own)) return "Equipment";
  const cid = item?.system?.container;
  const cont = cid ? actor?.items?.get?.(cid) : null;
  // Gear `_skill`-inside model. Legacy gear shells carry a blank item_type
  // (Dark Ring, Robe of Flesh) — any non-Arcanum container with no type is gear.
  if (cont && !isArcanumContainer(cont)) {
    const ct = _lc(cont.system?.props?.item_type);
    if (REACTION_GEAR_ITEM_TYPES.has(ct) || ct === "") return "Equipment";
  }
  if (own === "consumable") return "Item";
  if (_lc(p.skill_type) === "spell") return "Spell";
  return "Skill";
}

// Plumbing that doesn't count as an outcome of its own for Check B.
const GRANT_PASSTHROUGH_KINDS = new Set(["chain", "targeting", "consume_resource", "consume_charge", "adjust_cost", "free_action"]);
// Set of canonical action labels the reaction's payload grants, or null when it
// does anything besides granting gateable free actions.
function reactionGrantedActionLabels(effectTable, refLabel) {
  if (!refLabel || !effectTable) return null;
  const byLabel = new Map();
  for (const r of Object.values(effectTable)) {
    if (!r || r.$deleted) continue;
    const l = String(r.effect_label ?? "").trim();
    if (l) byLabel.set(l, r);
  }
  const labels = new Set();
  const seen = new Set();
  const walk = (lbl) => {
    if (seen.has(lbl)) return true;
    seen.add(lbl);
    const r = byLabel.get(lbl);
    if (!r) return true;
    const kind = _lc(r.effect_kind);
    if (!GRANT_PASSTHROUGH_KINDS.has(kind)) return false;
    if (kind === "chain") {
      for (const step of String(r.chain_steps ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
        if (!walk(step)) return false;
      }
    } else if (kind === "free_action") {
      const allow = String(r.allowed_skill_refs ?? "").split(/[,\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      const inventoryOnly = allow.length > 0 && allow.every((a) => a === `tag:${INVENTORY_ACTION_TAG}`);
      for (const part of String(r.action_ref ?? "").split(/[,|]/).map((s) => s.trim()).filter(Boolean)) {
        let L = canonActionLabel(part);
        if (inventoryOnly && (L === "Skill" || L === "Spell")) L = "Item";
        // An item-named grant (Lightning Rod) is not a gateable command.
        if (!GATEABLE_ACTION_LABELS.includes(L)) return false;
        labels.add(L);
      }
    }
    return true;
  };
  if (!walk(refLabel) || !labels.size) return null;
  return labels;
}

function _carrierSkillTags(item) {
  return new Set(String(item?.system?.props?.skill_tags ?? "").split(/[\s,]+/)
    .map((t) => t.trim().toLowerCase().split("@")[0]).filter(Boolean));
}

function _hasAskRow(item) {
  return Object.values(item?.system?.props?.reaction_config_table ?? {}).some((r) =>
    r && !r.$deleted && String(r.reaction_trigger ?? "").trim()
    && resolveReactionPassiveMode(r) === "ask");
}

// Returns null (allowed) or { kind, reason }. kind "blocked" surfaces as a
// dimmed pill naming the debuff (like "cost"); kind "condition" is hidden and
// never fires — used for Suppressed auto passives (no card: nothing happened).
//   carrierKind: "item" (the reactor's own item) | "ae" | "granted"
export function getReactionGate(actor, { carrier, carrierKind, row, effectTable, refLabel } = {}) {
  if (!actor || !row) return null;
  const mode = resolveReactionPassiveMode(row);
  if (mode === "off") return null;

  if (carrierKind === "item" && carrier && mode !== "ask") {
    const sup = getPassiveSuppression(actor);
    if (sup && _lc(carrier.system?.props?.skill_type) === "passive"
        && reactionCarrierCategory(carrier, actor) !== "Equipment"
        && !_hasAskRow(carrier)) {
      return { kind: "condition", reason: sup };
    }
  }

  if (mode !== "ask") return null;
  const blockers = getActionLabelBlockers(actor);
  if (!blockers.size) return null;
  const tags = carrierKind === "item" ? _carrierSkillTags(carrier) : new Set();
  const blockedBy = (label) => {
    const b = blockers.get(label);
    if (!b) return null;
    if ([...b.slugs].every((s) => tags.has(`${GATING_EXEMPT_TAG_PREFIX}${s}`))) return null;
    return b.reason;
  };

  if (carrierKind === "item" && carrier) {
    const why = blockedBy(reactionCarrierCategory(carrier, actor));
    if (why) return { kind: "blocked", reason: why };
  }
  const granted = reactionGrantedActionLabels(effectTable, refLabel);
  if (granted) {
    const reasons = [...granted].map(blockedBy);
    if (reasons.every(Boolean)) return { kind: "blocked", reason: reasons[0] };
  }
  return null;
}

// Per-ROW KO opt-in (checkbox column `reaction_works_while_ko`). A KO'd creature
// reacts to nothing (findPassiveCandidates) unless the row says it may — a rule
// that explicitly lets a downed character act (Oathsworn Paladin 3pc). The row's
// own condition_formula should still gate the KO-only case (CUR_HP <= 0) and its
// chain should pay whatever the rule charges for it.
export function rowWorksWhileKo(row) {
  const v = row?.reaction_works_while_ko;
  return v === true || v === 1 || v === "true" || v === "1";
}

// Per-ROW weapon-USED gate. A reaction row may DECLARE (via the checkbox column
// `reaction_requires_weapon_used`) that it only fires when the weapon BACKING it
// is the one actually used in the triggering action — the gear `_skill`-inside-
// a-weapon rider (Morrigan's "on hit with THIS weapon, recover MP"). This is
// opt-in PER ROW, NOT inferred from container type: a weapon-container skill left
// UNCHECKED stays equip-activated (accessory-like), so future "just by equipping"
// weapon effects keep working. The backing weapon = the carrier item itself if a
// weapon, else its `system.container` if THAT is a weapon. Only the ACTING
// attacker is constrained (a bystander reacting to someone else's hit isn't gated
// by the attacker's weapon); a spell / different-weapon hit fails the gate
// (payload.weaponUuid null or mismatched). Fail-open when the row doesn't opt in
// or has no weapon backing, so ordinary rows are never affected.
function reactionWeaponUsedSatisfied(row, item, casterActor, payload) {
  const w = row?.reaction_requires_weapon_used;
  const wants = (w === true || w === 1 || w === "true" || w === "1");
  if (!wants) return true;
  const actingUuid = payload?.sourceActorUuid ?? null;
  const reactorIsActor = !!actingUuid && casterActor?.uuid === actingUuid;
  if (!reactorIsActor) return true; // only constrains the acting attacker
  let weapon = null;
  if (String(item?.system?.props?.item_type ?? "").toLowerCase() === "weapon") {
    weapon = item;
  } else {
    const cId = item?.system?.container;
    const c = cId ? casterActor?.items?.get?.(cId) : null;
    if (c && String(c.system?.props?.item_type ?? "").toLowerCase() === "weapon") weapon = c;
  }
  if (!weapon) return true; // misauthored (no weapon backing) → don't silently kill it
  return weapon.uuid === (payload?.weaponUuid ?? null); // spell → null → false
}

// NOTE: the old `skillActionPassiveApplies` item-level gate (which used an
// item's `skill_type` to decide whether its reaction rows were "ambient" vs.
// "self-scoped to the acting skill") was REMOVED 2026-06-15. `skill_type`
// conflates "is this skill invokable?" with "should this reaction fire on
// other actions?" — two orthogonal axes — which silently hid ambient reaction
// skills (Warning Shot / Gadgets / Barrage, all skill_type "Active") on basic
// attacks because their UUID didn't match the acting weapon's.
//
// Self-scoping is now a PER-ROW config concern: a reaction row that should
// only fire when its own skill is the acting one sets `reaction_source_skill`
// to that skill's name (matched against `payload.sourceSkillName` in
// passesMatchFilters). Riders (Fiery Onslaught's blaze_chain, monster on-hit
// effects) set it; ambient reactions leave it blank. `weaponReactionInPlay`
// still handles weapon-item two-weapon scoping (unrelated to skill_type).

// Does the effect reached by `ref` (following one level of chain steps) include
// an `add_target` row? Used to tag ONLY Barrage-style add_target reactions for
// the onAddTargetApply path — other creature_performs_action reactions (Creeped
// negate/buff) resolve as ordinary pre-resolve pills.
function effectRefUsesAddTarget(effectTable, ref, depth = 0) {
  if (!effectTable || !ref || depth > 8) return false;
  const row = Object.values(effectTable).find((r) => r?.effect_label === ref && !r?.$deleted);
  if (!row) return false;
  if (row.effect_kind === "add_target") return true;
  if (row.effect_kind === "chain") {
    return String(row.chain_steps ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
      .some((s) => effectRefUsesAddTarget(effectTable, s, depth + 1));
  }
  return false;
}

// The `category` of each targeting row an add_target in this chain picks from
// (Barrage: barrage_add → barrage_pick, category "enemy"). Empty when the
// add_target has no targeting row of its own, in which case callers do not
// narrow by side.
function effectRefAddTargetCategories(effectTable, ref, depth = 0, out = new Set()) {
  if (!effectTable || !ref || depth > 8) return out;
  const rows = Object.values(effectTable).filter((r) => r && !r.$deleted);
  const row = rows.find((r) => r.effect_label === ref);
  if (!row) return out;
  if (row.effect_kind === "add_target") {
    const pick = rows.find((r) => r.effect_label === row.target_ref && r.effect_kind === "targeting");
    const cat = String(pick?.category ?? "").trim().toLowerCase();
    if (cat) out.add(cat);
  } else if (row.effect_kind === "chain") {
    for (const s of String(row.chain_steps ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean)) {
      effectRefAddTargetCategories(effectTable, s, depth + 1, out);
    }
  }
  return out;
}

// Who an Attack's add_target (Barrage) could still add: the attack's own
// range-gated pool, minus who it already targets, narrowed to the side the
// add_target's targeting row accepts. Without the side filter an "Up to two
// creatures" bow counted Zarg's allies as spare, so against a lone boss the
// pill stayed live and Apply found nobody (pill stuck pending, Confirm locked).
export function spareAddTargets({ eligible = [], alreadyTokenUuids = [], categories = [], attackerTokenUuid = null } = {}) {
  const already = new Set(alreadyTokenUuids);
  let spare = (eligible ?? []).filter((e) => e?.tokenUuid && !already.has(e.tokenUuid));
  const cats = [...(categories ?? [])].filter(Boolean);
  if (!cats.length || !spare.length) return spare;
  const reactorToken = attackerTokenUuid ? (globalThis.fromUuidSync?.(attackerTokenUuid) ?? null) : null;
  if (!reactorToken) return spare;
  return spare.filter((e) => {
    const tok = globalThis.fromUuidSync?.(e.tokenUuid) ?? null;
    return !!tok && cats.some((c) => tokenMatchesTargetCategory(tok, c, { reactorToken }));
  });
}

// ── Reaction fire cap (reaction_max_per_round + reaction_max_scope) ──────────
// A reaction row may carry `reaction_max_per_round: N` to bound how many times it
// auto/ask-fires (Wandering Flame's Ignition: at most 3 Burn-triggered MP/ZP gains
// per round). The counter lives on the active director, keyed by carrier+row+scope,
// and is wiped with the director at combat end. 0/blank/non-finite = uncapped.
//
// `reaction_max_scope` picks WHAT the quota resets against. It was per-round only;
// widening it to a scope dimension is what lets "once per target" be ordinary
// config instead of a second bespoke ledger:
//
//   round         (default)  — N per BD round. Today's behaviour, unchanged.
//   battle                   — N for the whole fight.
//   target                   — N per SUBJECT creature, for the whole fight.
//                              ("Each enemy suffers this from you only once.")
//   target_round             — N per subject per round.
//   target_action            — N per subject per damage instance (one action card, or
//                              one tick). All of a carrier's rows on this scope share
//                              ONE quota: a kill reports both a defeat and an HP loss,
//                              and that is one event for the rule being capped.
//   action                   — N per damage instance, whoever was hit: one Lux on three
//                              enemies is ONE instance. Keyed by payload.damageInstance
//                              (the action card, else the single event). Sunflower
//                              Staff: "one Solar Charge per instance of Light damage".
//
// Why here and not a new mechanism: Study's once-per-target rule already exists as
// a hand-rolled `studyLog` Map on DirectorCombat (markStudied / hasStudied), which
// only the Study picker consults — invisible to authored reactions, and a second
// copy of the same idea. Keying THIS counter by subject covers both, so authored
// gear and the built-in action can share one notion of "already did this to you".
// (Study itself still uses studyLog; it needs the list of spent targets to grey
// out picker entries, not just a yes/no, so migrating it is a separate job.)
const REACTION_MAX_SCOPES = new Set(["round", "battle", "target", "target_round", "target_action", "action", "skill"]);
// Player-facing reason on a capped pill — must name the scope, or "once per
// target" reads as a bug ("why is this greyed out, it hasn't fired this round?").
const CAP_REASONS = Object.freeze({
  round:        "Per-round limit reached",
  battle:       "Limit for this battle reached",
  target:       "Already used against this target",
  target_round: "Already used against this target this round",
  target_action: "Already used against this target by this action",
  action:       "Already used for this action",
  skill:        "Already used for this skill this battle",
});
// Inherent action keywords declared on a skill's own `action_keywords` prop
// (comma/newline list, case-insensitive) — the same parse action-profile.js
// uses for execute / cripple / fickle. Engine-behaviour keywords read here:
//   silent — the skill announces itself with its own effect; no passive card.
function hasInherentKeyword(item, keyword) {
  const raw = item?.system?.props?.action_keywords ?? "";
  return String(raw).split(/[,\n]+/).map((k) => k.trim().toLowerCase()).includes(String(keyword).toLowerCase());
}
// "SL" = the carrier skill's own level (Reaper's Cross Reaping: "up to SL times per turn"), so a copy raised by a
// level-up never carries a stale number. Needs the carrier item; without one "SL" reads as uncapped.
export function readReactionMaxPerRound(row, carrier = null) {
  const raw = row?.reaction_max_per_round;
  if (raw === undefined || raw === null || raw === "") return 0;
  if (String(raw).trim().toUpperCase() === "SL") {
    if (!carrier?.system?.props) return 0;
    try { return Math.max(1, Math.floor(Number(skillLevelOf(carrier.parent ?? null, carrier, { blankAs: 1, zeroAsBlank: true, floor: 1 })) || 1)); } catch { return 1; }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
export function readReactionMaxScope(row) {
  const raw = String(row?.reaction_max_scope ?? "").trim().toLowerCase();
  return REACTION_MAX_SCOPES.has(raw) ? raw : "round";
}
// The creature a "target"-scoped quota is counted against: the OTHER party in
// the interaction, whichever side of it the reactor is on.
//
// The trigger decides where that creature lives on the payload, and the two
// families disagree — so a naive `subjectActorUuid` read is wrong half the time:
//   creature_will_deal_damage / _deals_damage → subject IS the victim  ✔
//   creature_targeted_by_action               → subject IS the reactor itself,
//                                               and the other party is the
//                                               ATTACKER (see TARGETED_PAYLOAD_KEYS)
// Keying Pantie's "once per target" on the subject there would count every
// attacker into ONE bucket and fire exactly once per battle.
//
// Rule: take the subject; if that IS the reactor, fall through to the attacker /
// cause. Token uuid preferred over actor uuid so two tokens sharing a base actor
// spend separate quotas — the same discriminator TARGET_GRAPPLED_BY_SELF and
// actorHasNamedStatusFromApplier use.
function capSubjectRef(payload, reactorUuid = null) {
  const subjA = String(payload?.subjectActorUuid ?? "").trim();
  const isSelf = reactorUuid && subjA && subjA === String(reactorUuid).trim();
  if (!isSelf) {
    const ref = String(payload?.subjectTokenUuid ?? subjA ?? "").trim();
    if (ref) return ref;
  }
  return String(
    payload?.attackerTokenUuid ?? payload?.attackerActorUuid
    ?? payload?.causeTokenUuid ?? payload?.causeActorUuid ?? ""
  ).trim();
}
// target_action's bucket. The actor, not the token: a defeat can arrive with its token
// already gone, and it has to land in the same bucket as the HP loss that caused it.
function capActionRef(payload) {
  const subject = String(payload?.subjectActorUuid ?? "").trim();
  const instance = String(payload?.damageInstance ?? "").trim();
  return subject && instance ? `${subject}@${instance}` : "";
}
function capRefFor(scope, payload, reactorUuid) {
  if (scope === "action") return String(payload?.damageInstance ?? "").trim();
  // "skill": N per triggering SKILL (by name) for the whole battle — Keter Rod's
  // Veil: "an offensive spell you cast for the first time this scene".
  // The bucket carries the reactor's `skillCapCycle` flag (ADD-summed from AEs):
  // bumping it re-opens every skill's quota ("every offensive spell counts as
  // new again" after Ain Soph Aur — its chain stacks a +1 AE).
  if (scope === "skill") {
    const name = String(payload?.sourceSkillName ?? "").trim().toLowerCase();
    if (!name) return "";
    let cycle = 0;
    try { cycle = Number((reactorUuid ? globalThis.fromUuidSync?.(reactorUuid) : null)?.flags?.[FLAG_NS]?.skillCapCycle) || 0; } catch { cycle = 0; }
    return `${name}#${cycle}`;
  }
  return scope === "target_action" ? capActionRef(payload) : capSubjectRef(payload, reactorUuid);
}
// A target-scoped row with NO resolvable subject must not silently collapse every
// creature into one shared bucket (that would cap the row globally after N fires).
// Sentinel keeps it per-fire-safe: an unresolvable subject never blocks.
// NOTE: the escape MUST stay written as \u0000 — a RAW NUL byte here makes
// ripgrep classify this whole file as binary and SKIP it in every content
// search, silently. Guarded by tools/safe-edit/hooks/pre-commit.
const CAP_NO_SUBJECT = "\u0000nosubject";
export function reactionRoundCountKey(carrierUuid, rowKey, scope, round, subjectRef) {
  if (scope === "target_action") return `${carrierUuid}::action::${subjectRef}`;
  if (scope === "action") return `${carrierUuid}::${rowKey}::a:${subjectRef}`;
  const bucket = scope === "battle" ? "all"
    : scope === "skill" ? `s:${subjectRef}`
    : scope === "target" ? `t:${subjectRef}`
    : scope === "target_round" ? `t:${subjectRef}@${round}`
    : String(round);
  return `${carrierUuid}::${rowKey}::${bucket}`;
}
function getActiveBdDirector() {
  return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
}
function reactionRoundCount(director, carrierUuid, rowKey, scope, subjectRef) {
  const m = director?._reactionRoundCounts;
  if (!(m instanceof Map)) return 0;
  const round = director?.dCombat?.round ?? 0;
  return m.get(reactionRoundCountKey(carrierUuid, rowKey, scope, round, subjectRef)) ?? 0;
}
// Returns true if the row is at/over its cap right now (so it should be surfaced
// as unavailable / skipped). No cap or no director ⇒ never capped.
function reactionRoundCapReached(row, carrierUuid, rowKey, payload, reactorUuid = null, director = getActiveBdDirector()) {
  let carrier = null;
  if (String(row?.reaction_max_per_round ?? "").trim().toUpperCase() === "SL") { try { carrier = fromUuidSync(carrierUuid); } catch { carrier = null; } }
  const max = readReactionMaxPerRound(row, carrier);
  if (!max || !director) return false;
  const scope = readReactionMaxScope(row);
  const subjectRef = capRefFor(scope, payload, reactorUuid);
  // Target-scoped with nothing to key on: never cap (see CAP_NO_SUBJECT).
  if ((scope === "target" || scope === "target_round" || scope === "target_action" || scope === "action" || scope === "skill") && !subjectRef) return false;
  return reactionRoundCount(director, carrierUuid, rowKey, scope, subjectRef) >= max;
}
// Increment the fire count for a capped row after it actually fires.
export function bumpReactionRoundCount(director, carrierUuid, rowKey, row = null, payload = null, reactorUuid = null) {
  if (!director || !carrierUuid || rowKey == null) return;
  if (!(director._reactionRoundCounts instanceof Map)) director._reactionRoundCounts = new Map();
  const round = director?.dCombat?.round ?? 0;
  const scope = readReactionMaxScope(row);
  const subjectRef = capRefFor(scope, payload, reactorUuid) || CAP_NO_SUBJECT;
  const k = reactionRoundCountKey(carrierUuid, rowKey, scope, round, subjectRef);
  director._reactionRoundCounts.set(k, (director._reactionRoundCounts.get(k) ?? 0) + 1);
  // The reaction deck (reaction-deck.js) shows a used-up quota as SPENT on the
  // players' screens; the counter only lives here, so the host publishes it.
  try { Hooks.callAll("fuReactionFireCounted", { carrierUuid, rowKey }); } catch { /* display only */ }
}

// ── Playtest probe taps (playtest-probe.js) ─────────────────────────────────
// Inert unless a test or the dev setting turned the probe on: one property read.
// The probe records what the engine checked so a scripted fight can report rows
// that never fired, and why. It never changes a result.
function probeFiltered(actor, carrierName, rowKey, trigger) {
  const P = globalThis.__fuProbe;
  if (!P?.active || P.rerun) return;
  try {
    // passesMatchFilters logs its reason ("passive X: source filter failed — …")
    // to the BD ring just before it returns false; read it back instead of
    // threading a reason through 16 exits.
    const tail = (globalThis.__bdLog ?? []).slice(-4).reverse().find((l) => l.includes(carrierName)) ?? "";
    const m = /:\s*([^:—]*?(?:filter|gate)[^:—]*?)(?:\s+—|$)/i.exec(tail);
    P.tapFiltered({ actor, carrierName, rowKey, trigger, filter: m ? m[1].trim() : "match filter" });
  } catch (_e) { /* probe never throws into the engine */ }
}
function probeItemGate(actor, item, rc, trigger, why) {
  const P = globalThis.__fuProbe;
  if (!P?.active || P.rerun) return;
  try {
    for (const key of Object.keys(rc ?? {})) {
      const row = rc[key];
      if (!row || row.$deleted || String(row.reaction_trigger ?? "").trim() !== trigger) continue;
      P.tapFiltered({ actor, carrierName: item.name, rowKey: key, trigger, filter: why });
    }
  } catch (_e) { /* probe never throws into the engine */ }
}

// Wrapper: the real scan is _findPassiveCandidates below. With the probe on, the
// result (and the rows a caller asked to leave out) is recorded for coverage.
export async function findPassiveCandidates(args) {
  const out = await _findPassiveCandidates(args);
  const P = globalThis.__fuProbe;
  if (P?.active && !P.rerun) {
    try { await P.tapScan(args, out, _findPassiveCandidates); } catch (_e) { /* never into the engine */ }
  }
  return out;
}

async function _findPassiveCandidates({ casterActor, trigger, payload, includeUnavailable = false }) {
  if (!casterActor || !trigger) return [];
  // A defeated creature (HP <= 0) triggers NO reaction — with ONE exception: its
  // own `creature_defeated` on-death emit (the sanctioned death hook, e.g. Flame
  // Burst), which the defeat reactor dispatches while the token still exists. Any
  // other trigger (targeted / takes-damage / performs-action / lifecycle) is
  // suppressed so a KO'd creature can't react. Mirrors the free-action defeat gate.
  // ...and out-of-conflict lifecycle triggers, which are not reactions to
  // anything happening in a fight. A PC who ended the last session at 0 HP is
  // precisely the one who most needs her start-of-session bookkeeping to run:
  // Hina's own Instability row drives her to 0 HP and a Surrender, so gating
  // session_started on HP would strand her in the state the decay exists to
  // clear. Narrow by construction — only these two triggers newly reach the
  // scan, and only for an already-defeated reactor.
  const OUT_OF_CONFLICT_TRIGGERS = new Set(["party_rested", "session_started"]);
  // creature_knocked_out is the KO'd creature's own Auto-Life / Reraise, fired by
  // the defeat reactor after the KO lands (knockout-revive.js) — down by definition.
  // ONE opt-in exception: a row ticked `reaction_works_while_ko` still reaches a
  // KO'd reactor (Oathsworn Paladin 3pc: "spend 1 FP to Protect while you are
  // KO"). Every other row of that reactor stays suppressed, so the default rule
  // (a KO'd creature can't react) holds for everything that doesn't ask.
  const reactorDown = trigger !== "creature_defeated"
      && trigger !== "creature_knocked_out"
      && !OUT_OF_CONFLICT_TRIGGERS.has(trigger)
      && isActorDefeated(casterActor);
  const out = [];
  // A boss rule closed the round (Nidhogg: from 0 HP through his fall; user rule
  // 2026-12-13): a row that would grant an activation outside the turn order is
  // not offered at all — no pill, no auto-fire, so a charge it would spend
  // (Acceleration) is KEPT. State-only rows (Bimagus bim_sweep, Rhapsody
  // rh_unpend) still surface: they are the round's cleanup.
  const roundClosed = extraActivationsClosedNow();
  const closedDrop = (effectTable, row, carrierName) => {
    if (!roundClosed || !effectTableGrantsExtraActivation(effectTable, row)) return false;
    log(`reaction[${trigger}]: "${carrierName}" not offered — the round is closed to extra activations`);
    return true;
  };

  // Single-mode model (reaction_isPassive retired 2026-06-07): every row's
  // behavior comes from `reaction_passive_mode` ∈ {force, on, ask, off}.
  // `kind` is derived (ask → "manual" pill, on/force/off → "passive") only
  // for back-compat with downstream readers; the auth-time manual/passive
  // split and the `includeManual` filter are gone — every matching non-deleted
  // row surfaces here, and the mode decides how (off is auto-rejected by the
  // caller). See [[reaction-passive-mode-single-field]].
  function shouldKeep(row) {
    if (!row || row.$deleted) return false;
    if (String(row.reaction_trigger ?? "").trim() !== trigger) return false;
    if (reactorDown && !rowWorksWhileKo(row)) return false;
    return true;
  }
  function modeFor(row) {
    return resolveReactionPassiveMode(row);
  }
  function kindForMode(mode) {
    return mode === "ask" ? "manual" : "passive";
  }

  // Evaluate availability for a row that already passed the hard match
  // gates. Returns { available, unavailableKind, unavailableReason }.
  //
  // CONDITION is checked FIRST: a row whose condition_formula is false doesn't
  // apply to this trigger at all (callers hide it). Only once the condition
  // passes does an unaffordable cost become a "could react, can't pay" state —
  // which callers may SURFACE as a dimmed pill with the cost badge ("Low IP").
  // `unavailableKind` lets the UI distinguish: "cost" → show dimmed; "condition"
  // → keep hidden (trigger doesn't apply; surfacing it is noise / info-leak).
  //
  // The gate is checked in TWO places: the reaction_config_table row's own
  // condition_formula AND the condition_formula on the EFFECT-CHAIN ENTRY row the
  // reaction points to (reaction_effect_ref). Canon puts conditional behavior in
  // effect_table rows, so authors commonly leave the reaction row blank and gate
  // the linked chain instead (Agony's `agony_recover` chain carries
  // "BOND_WITH_ANY_TARGET >= 1"). Without the second check that reaction always
  // reads as available — surfacing a useless "react" blade (or auto-firing into a
  // no-op chain) even when the gate can't pass. We gate on the ENTRY row only: a
  // falsy entry-row condition skips the whole referenced effect at fire-time
  // (applyEffectRow), so it maps 1:1 to "this reaction can't do anything now".
  // Chain STEP conditions stay soft per-step skips, so they don't gate here.
  async function evaluateAvailability(row, effectTable, refLabel, carrierForFormula) {
    const cond = await evaluateConditionFormula(row, casterActor, payload, carrierForFormula);
    if (!cond.ok) {
      return { available: false, unavailableKind: "condition", unavailableReason: "Conditions not met" };
    }
    const entryRow = refLabel
      ? Object.values(effectTable ?? {}).find((r) => r?.effect_label === refLabel && !r?.$deleted)
      : null;
    if (entryRow && entryRow !== row) {
      const chainCond = await evaluateConditionFormula(entryRow, casterActor, payload, carrierForFormula);
      if (!chainCond.ok) {
        return { available: false, unavailableKind: "condition", unavailableReason: "Conditions not met" };
      }
    }
    // A free attack with nobody left to hit does nothing: not offered, not auto-fired.
    if (reactionIsOnlyFreeAttack(effectTable, refLabel) && noOpponentStanding(casterActor)) {
      return { available: false, unavailableKind: "condition", unavailableReason: "No target left" };
    }
    const cost = analyzeChainCost(effectTable, refLabel, casterActor, carrierForFormula);
    if (cost.ok && !cost.sufficient) {
      return { available: false, unavailableKind: "cost", unavailableReason: cost.badge };
    }
    return { available: true, unavailableKind: null, unavailableReason: null };
  }

  for (const item of casterActor.items?.contents ?? []) {
    const rc = item.system?.props?.reaction_config_table;
    if (!rc || typeof rc !== "object") continue;
    if (!weaponReactionInPlay(item, payload, casterActor)) { probeItemGate(casterActor, item, rc, trigger, "weapon not in play"); continue; }
    if (!containerReactionInPlay(item, casterActor, payload)) { probeItemGate(casterActor, item, rc, trigger, "container not in play"); continue; }
    const effectTable = item.system?.props?.effect_table ?? {};
    for (const key of Object.keys(rc)) {
      const row = rc[key];
      if (!shouldKeep(row)) continue;
      if (closedDrop(effectTable, row, item.name)) continue;
      if (!reactionWeaponUsedSatisfied(row, item, casterActor, payload)) { globalThis.__fuProbe?.active && !globalThis.__fuProbe.rerun && globalThis.__fuProbe.tapFiltered({ actor: casterActor, carrierName: item.name, rowKey: key, trigger, filter: "weapon_used filter" }); continue; }
      if (!(await passesMatchFilters(row, item, casterActor, payload))) { probeFiltered(casterActor, item.name, key, trigger); continue; }
      const refLabel = String(row.reaction_effect_ref ?? "").trim();
      let { available, unavailableKind, unavailableReason } =
        await evaluateAvailability(row, effectTable, refLabel, item);
      // An unimplemented shell — blank reaction_effect_ref AND no live effect
      // rows on the carrier — has nothing it could do: firePreAcceptedCandidate
      // returns {ok:false, reason:"no-ref"}. Left actionable it becomes an ask
      // blade that parks RESOLVE and does nothing when clicked. 31 such rows
      // exist corpus-wide, incl. every authored Counterattack; they were inert
      // only because creature_hit_by_action was never emitted.
      //
      // Downgraded rather than skipped: every production caller passes
      // includeUnavailable:true, so a `continue` guarded on that flag would be
      // dead code exactly where it is needed. "condition" is the kind
      // dispatchReactionMenu drops from `askable`, and autoFire requires
      // `available` — so this blocks both routes while staying diagnosable.
      if (available && !refLabel
          && !Object.values(effectTable ?? {}).some((e) => e && e.$deleted !== true)) {
        available = false;
        unavailableKind = "condition";
        unavailableReason = "unimplemented — no effect ref and no effect rows";
      }
      // Per-round cap: hide the row (as "condition") once it's fired its quota
      // this round, so it doesn't auto-fire or surface as a dimmed pill.
      if (available && reactionRoundCapReached(row, item.uuid, key, payload, casterActor?.uuid)) {
        available = false; unavailableKind = "condition";
        unavailableReason = CAP_REASONS[readReactionMaxScope(row)];
      }
      // Action-blocking debuffs / Suppressed (see getReactionGate). Outranks a
      // cost shortfall (the debuff is the real reason), never a failed condition.
      if (available || unavailableKind === "cost") {
        const gate = getReactionGate(casterActor, { carrier: item, carrierKind: "item", row, effectTable, refLabel });
        if (gate) { available = false; unavailableKind = gate.kind; unavailableReason = gate.reason; }
      }
      if (!includeUnavailable && !available) continue;
      const mode = modeFor(row);
      out.push({
        carrierKind: "item",
        carrierUuid: item.uuid,
        carrierName: item.name,
        carrierImg:  item.img,
        carrierDescription: item.system?.props?.description ?? "",
        ...(await offerLabelFields(row, casterActor, payload, item)),
        rowKey: key,
        kind: kindForMode(mode),
        mode,
        ref: refLabel,
        // Fire quota (0 = uncapped); the fire path bumps the counter. `maxScope`
        // decides which bucket it counts into (round / battle / per-target) and
        // MUST travel with the candidate — the fire path has no row in hand.
        maxPerRound: readReactionMaxPerRound(row, item),
        maxScope: readReactionMaxScope(row),
        // The row's disposition scope (self/ally/enemy/all/""). Lets a dispatch
        // path distinguish self-riders from bystander reactions — the observer
        // creature_performs_action scan surfaces only explicit all/ally/enemy.
        reactionSource: String(row.reaction_source ?? "").trim().toLowerCase(),
        // The row's action-kind filter, so a dispatch path can tell rows that name an action kind explicitly (Guard).
        actionKinds: String(row.reaction_action_kind ?? "").trim().toLowerCase(),
        usesAddTarget: effectRefUsesAddTarget(effectTable, refLabel),

        addTargetCategories: [...effectRefAddTargetCategories(effectTable, refLabel)],
        available,
        unavailableKind,
        unavailableReason,
        // The trigger payload at fire-time (targets, actionKind, sourceTokenUuid…)
        // so a card-mutation handler's resolver can read it (e.g. Hypercognition's
        // FOCUS_IS_ONLY_TARGET needs the action's target list). Mirrors the
        // will_deal_damage path's explicit payloadAtFire.
        payloadAtFire: payload ?? null,
      });
    }
  }
  // Walk `appliedEffects` (not `.effects`) so equipped-gear reaction AEs surface:
  // a `transfer:true` AE on a worn accessory/weapon (Ninja Log, Skull Orb) lives
  // in appliedEffects when equipped and drops out when equipment-swap disables it
  // on unequip — the same set resolveDamageReactions walks. Direct actor AEs
  // (Mercy etc.) are a subset, so no regression / double-count. Mirrors the
  // case-2a "engine expands equipped gear" model.
  for (const ae of (casterActor.appliedEffects ?? casterActor.effects?.contents ?? Array.from(casterActor.effects ?? []))) {
    if (ae.disabled) continue;
    const cfg = ae.flags?.[FLAG_NS]?.reactionConfig;
    if (!cfg || typeof cfg !== "object") continue;
    const rc = cfg.reaction_config_table;
    if (!rc || typeof rc !== "object") continue;
    const effectTable = cfg.effect_table ?? {};
    const fakeItem = { name: ae.name, system: { props: { effect_table: effectTable } } };
    for (const key of Object.keys(rc)) {
      const row = rc[key];
      if (!shouldKeep(row)) continue;
      if (closedDrop(effectTable, row, ae.name)) continue;
      if (!(await passesMatchFilters(row, ae, casterActor, payload))) { probeFiltered(casterActor, ae.name, key, trigger); continue; }
      const refLabel = String(row.reaction_effect_ref ?? "").trim();
      let { available, unavailableKind, unavailableReason } =
        await evaluateAvailability(row, effectTable, refLabel, fakeItem);
      // An unimplemented shell — blank reaction_effect_ref AND no live effect
      // rows on the carrier — has nothing it could do: firePreAcceptedCandidate
      // returns {ok:false, reason:"no-ref"}. Left actionable it becomes an ask
      // blade that parks RESOLVE and does nothing when clicked. 31 such rows
      // exist corpus-wide, incl. every authored Counterattack; they were inert
      // only because creature_hit_by_action was never emitted.
      //
      // Downgraded rather than skipped: every production caller passes
      // includeUnavailable:true, so a `continue` guarded on that flag would be
      // dead code exactly where it is needed. "condition" is the kind
      // dispatchReactionMenu drops from `askable`, and autoFire requires
      // `available` — so this blocks both routes while staying diagnosable.
      if (available && !refLabel
          && !Object.values(effectTable ?? {}).some((e) => e && e.$deleted !== true)) {
        available = false;
        unavailableKind = "condition";
        unavailableReason = "unimplemented — no effect ref and no effect rows";
      }
      // Fire cap (see item path above).
      if (available && reactionRoundCapReached(row, ae.uuid, key, payload, casterActor?.uuid)) {
        available = false; unavailableKind = "condition";
        unavailableReason = CAP_REASONS[readReactionMaxScope(row)];
      }
      // AE-carried: granted-action check only (see getReactionGate).
      if (available || unavailableKind === "cost") {
        const gate = getReactionGate(casterActor, { carrier: ae, carrierKind: "ae", row, effectTable, refLabel });
        if (gate) { available = false; unavailableKind = gate.kind; unavailableReason = gate.reason; }
      }
      if (!includeUnavailable && !available) continue;
      const mode = modeFor(row);
      out.push({
        carrierKind: "ae",
        carrierUuid: ae.uuid,
        carrierName: ae.name,
        carrierImg:  ae.img ?? ae.icon,
        carrierDescription: ae.description ?? "",
        ...(mode === "ask" ? offerPresentationFields(casterActor, effectTable, refLabel, ae.name) : {}),
        rowKey: key,
        kind: kindForMode(mode),
        mode,
        ref: refLabel,
        // Fire quota + its bucket scope (0 = uncapped); see item path above.
        maxPerRound: readReactionMaxPerRound(row),
        maxScope: readReactionMaxScope(row),
        // See item path above — disposition scope for observer-scan filtering.
        reactionSource: String(row.reaction_source ?? "").trim().toLowerCase(),
        // The row's action-kind filter, so a dispatch path can tell rows that name an action kind explicitly (Guard).
        actionKinds: String(row.reaction_action_kind ?? "").trim().toLowerCase(),
        usesAddTarget: effectRefUsesAddTarget(effectTable, refLabel),

        addTargetCategories: [...effectRefAddTargetCategories(effectTable, refLabel)],
        available,
        unavailableKind,
        unavailableReason,
        payloadAtFire: payload ?? null,
      });
    }
  }
  return out;
}

// What an ASK offer shows when its whole effect is to perform another skill: THAT
// skill's name and text, not its carrier's. The merge AE offers "Dismiss" at the
// turn edges, and the player was being shown the merge status's own name and
// description, which never mention what pressing it does.
//
// Reads the action_ref of a free_action row. Only merged_arcanum:<role> names one
// skill today, and it resolves live, so one shared merge AE serves every Arcanum.
// Returns null for anything else, which leaves the carrier's own text in place.
const OFFER_PASS_LINE = "<p>Pass to stay merged. You are asked again at the start and end of each of your turns.</p>";
export function presentReactionOffer(actor, effectTable, refLabel) {
  const rows = Object.values(effectTable ?? {}).filter((r) => r && r.$deleted !== true);
  const entry = rows.find((r) => String(r.effect_label ?? "").trim() === String(refLabel ?? "").trim()) ?? null;
  if (String(entry?.effect_kind ?? "").trim() !== "free_action") return null;
  const ref = String(entry.action_ref ?? "").trim().toLowerCase();
  if (!ref.startsWith("merged_arcanum:") || !actor) return null;
  const role = ref.slice("merged_arcanum:".length).trim();
  const mergeAe = findMergedArcanumAe(actor);
  const arcanum = mergeAe ? arcanumForMergeAe(actor, mergeAe) : null;
  const child = arcanum ? findArcanumChild(actor, arcanum, role) : null;
  if (!child) return null;
  const props = child.system?.props ?? {};
  const shown = {
    name: shortSkillName(child, actor),
    img: child.img ?? null,
    from: arcanum.name,
    target: String(props.skill_target ?? "").trim().replace(/^-$/, ""),
    description: String(props.description ?? ""),
    cost: "Free",
  };
  if (role !== "dismiss") return shown;
  // Both Quick Summoning options: pressing this only ends the merge. It must not
  // read like the Dismiss it replaces (free_action's plain-unmerge branch).
  if (arcanumQuickSummonLock(actor).noEffect) {
    shown.name = "End Merge";
    shown.target = "";
    shown.description = "<p>Ends the merge with <strong>no damage</strong>. You took both Quick Summoning options, so this summoning has no Dismiss effect.</p>";
  }
  shown.description += OFFER_PASS_LINE;
  return shown;
}
function offerPresentationFields(actor, effectTable, refLabel, carrierName) {
  const shown = presentReactionOffer(actor, effectTable, refLabel);
  if (!shown) return {};
  return {
    carrierName: shown.name,
    carrierImg: shown.img,
    carrierDescription: shown.description,
    carrierFrom: shown.from,
    carrierTarget: shown.target,
    carrierCost: shown.cost,
    carrierOwnName: carrierName,
  };
}

// Skill-granted, TARGET-owned reaction candidates (reaction_responder:
// "target"). Unlike findPassiveCandidates — which walks a REACTOR's own items
// /AEs (reactor = carrier owner) — these reactions live on the ACTING skill but
// are answered by the action's TARGET. The skill grants its target a decision
// (Condemn/Torment: "you may redirect this to an ally"). The caller injects one
// candidate per target, stamping reactorActorUuid = that target, so the rest of
// the reaction pipeline (pill ownership, accepted-mutation dispatch) treats the
// target as the reactor. Condition/cost are evaluated RELATIVE TO THE TARGET
// (the responder), keeping the "reactor-relative" contract intact.
// Wrapper: the real scan is _findTargetOwnedCandidates below; the playtest probe
// counts these rows under the skill's OWNER (they are declared there).
export async function findTargetOwnedCandidates(args) {
  const out = await _findTargetOwnedCandidates(args);
  const P = globalThis.__fuProbe;
  if (P?.active && !P.rerun && typeof P.tapTargetOwned === "function") {
    try { await P.tapTargetOwned(args, out, _findTargetOwnedCandidates); } catch (_e) { /* never into the engine */ }
  }
  return out;
}
async function _findTargetOwnedCandidates({ skill, trigger, targetActor, payload, includeUnavailable = false }) {
  if (!skill || !trigger || !targetActor) return [];
  const rc = skill.system?.props?.reaction_config_table;
  if (!rc || typeof rc !== "object") return [];
  const effectTable = skill.system?.props?.effect_table ?? {};
  const out = [];
  for (const key of Object.keys(rc)) {
    const row = rc[key];
    if (!row || row.$deleted) continue;
    if (String(row.reaction_trigger ?? "").trim() !== trigger) continue;
    if (String(row.reaction_responder ?? "").trim().toLowerCase() !== "target") continue;
    // closed round (see findPassiveCandidates): no activation outside the turn order
    if (extraActivationsClosedNow() && effectTableGrantsExtraActivation(effectTable, row)) continue;
    const refLabel = String(row.reaction_effect_ref ?? "").trim();
    // Availability — cost + condition_formula, both vs the TARGET (reactor).
    // Condition first (hidden if it fails); then cost (surfaceable as dimmed).
    let available = true, unavailableKind = null, unavailableReason = null;
    const cond = await evaluateConditionFormula(row, targetActor, payload, skill);
    if (!cond.ok) { available = false; unavailableKind = "condition"; unavailableReason = "Conditions not met"; }
    if (available) {
      const cost = analyzeChainCost(effectTable, refLabel, targetActor, skill);
      if (cost.ok && !cost.sufficient) { available = false; unavailableKind = "cost"; unavailableReason = cost.badge; }
    }
    // The decision is granted by the ACTOR's skill, so only the target's
    // granted-action check applies (see getReactionGate).
    if (available || unavailableKind === "cost") {
      const gate = getReactionGate(targetActor, { carrier: skill, carrierKind: "granted", row, effectTable, refLabel });
      if (gate) { available = false; unavailableKind = gate.kind; unavailableReason = gate.reason; }
    }
    if (!includeUnavailable && !available) continue;
    const mode = resolveReactionPassiveMode(row);
    out.push({
      carrierKind: "item",
      carrierUuid: skill.uuid,
      carrierName: skill.name,
      carrierImg:  skill.img,
      carrierDescription: skill.system?.props?.description ?? "",
      rowKey: key,
      kind: mode === "ask" ? "manual" : "passive",
      mode,
      ref: refLabel,
      usesAddTarget: effectRefUsesAddTarget(effectTable, refLabel),

      addTargetCategories: [...effectRefAddTargetCategories(effectTable, refLabel)],
      available,
      unavailableKind,
      unavailableReason,
    });
  }
  return out;
}

// Fire a single pre-evaluated candidate, given the same payload that
// findPassiveCandidates was called with. Used by the resolve path to
// apply pre-accepted candidates. Mirrors the dispatch in
// firePassiveTriggers' main loop, minus the matcher/mode gating
// (caller has already done both).
// Clock triggers: the reaction fires because time passed, not because something
// happened. On a status AE that makes it the status's own tick.
const CLOCK_TRIGGERS = new Set(["turn_start", "turn_end", "pre_turn_end", "round_start", "round_end", "start_of_turn", "end_of_turn"]);
function isStatusClockTick(carrier, cfg, rowKey) {
  const row = cfg?.reaction_config_table?.[rowKey] ?? cfg?.reaction_effect_table?.[rowKey] ?? null;
  if (!CLOCK_TRIGGERS.has(String(row?.reaction_trigger ?? "").trim())) return false;
  try { return isStatusTier(classifyEffect(carrier)); } catch { return false; }
}

// Wrapper: with the probe on, records whether an accepted row actually fired.
export async function firePreAcceptedCandidate(args) {
  const r = await _firePreAcceptedCandidate(args);
  const P = globalThis.__fuProbe;
  if (P?.active) { try { P.tapFire(args, r); } catch (_e) { /* never into the engine */ } }
  return r;
}

async function _firePreAcceptedCandidate({ director, casterActor, candidate, payload, remotePrompt = null }) {
  if (!candidate?.ref) return { ok: false, reason: "no-ref" };
  // A built-in card-mutation reaction (the Massive join card, massive-keyword.js)
  // did all it does at the card-mutation phase; it has no chain to fire here.
  if (isMassiveJoinRowKey(candidate.rowKey)) return { ok: true, reason: "card-mutation-only" };
  // Accept re-gate (user rule 2026-12-13): a boss rule closed the round after
  // this candidate was offered (a pill clicked late, a harness/sim auto-accept,
  // a candidate list read before the 0-HP blow). Refused BEFORE anything fires,
  // so the carrier's charge (Acceleration) is not consumed. The player's
  // REACTION_CHOICE is fired here on the GM, so this is authoritative.
  if (extraActivationsClosedNow(director) && await candidateGrantsExtraActivation(candidate)) {
    log(`firePreAcceptedCandidate: "${candidate.carrierName ?? "?"}" refused — the round is closed to extra activations`);
    return { ok: false, reason: "round-closed" };
  }
  const { makeChainContext } = await import("./skill-targeting.js");
  // Token resolution. The first two lookups are ACTIVE-SCENE ONLY — `placeables`
  // is the current canvas, and Actor#getActiveTokens is documented as "in the
  // current active Scene". Fine while every dispatch came from a live battle on
  // the scene the reactor stands on; an out-of-conflict trigger (party_rested /
  // session_started) fires from wherever the GM happens to be standing.
  //
  // With no token, `target_ref: "self"` resolves to ZERO tokens (collectSelfTokens
  // returns [] on a null reactorToken), so adjust_charges / grant / apply_ae each
  // return { ok:false, reason:"no-targets" } and applyChainEffect stops the chain
  // — a silent no-op indistinguishable from "no rows matched". Walk every scene
  // as a last resort, mirroring what firePassiveTriggers already does above for
  // this exact reason. A cross-scene token would be wrong for anything
  // POSITIONAL, but the out-of-conflict triggers are bookkeeping (charges,
  // resources, AEs) and the alternative is doing nothing at all, silently.
  let reactorToken = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === casterActor.uuid)?.document
    ?? casterActor?.getActiveTokens?.()?.[0]?.document ?? null;
  if (!reactorToken) {
    for (const scene of game.scenes?.contents ?? []) {
      const tok = scene.tokens?.contents?.find((t) => t.actor?.uuid === casterActor.uuid);
      if (tok) { reactorToken = tok; break; }
    }
  }
  let runtimeEffectTable;
  let firePoints;
  let skillForCtx;
  let carrier;
  let aeReactionCfg = null;  // Captured for AE post-fire bookkeeping below.
  // Applier attribution — for AE-carried reactions, the actor/token that applied
  // the AE (e.g. Searing Brand's caster). Threaded into ctx so a deal_damage rider
  // credits the caster, not the bearer. Null for item-carried reactions.
  let appliedByActorUuid = null;
  let appliedByTokenUuid = null;
  if (candidate.carrierKind === "item") {
    carrier = await fromUuid(candidate.carrierUuid);
    if (!carrier) return { ok: false, reason: "carrier-gone" };
    const { getRuntimeSkillView } = await import("./skill-recipes.js");
    const view = getRuntimeSkillView(carrier);
    runtimeEffectTable = view.effect_table;
    firePoints = view.fire_points;
    skillForCtx = carrier;
  } else {
    carrier = await fromUuid(candidate.carrierUuid);
    if (!carrier) return { ok: false, reason: "carrier-gone" };
    aeReactionCfg = carrier.flags?.[FLAG_NS]?.reactionConfig ?? {};
    runtimeEffectTable = aeReactionCfg.effect_table ?? aeReactionCfg.reaction_effect_table ?? {};
    firePoints = null;
    // Resolve the AE's ORIGIN skill so formula ids that need the source skill —
    // notably SL — and apply_ae-by-name (resolveAeTemplate searches ctx.skill's
    // embedded AEs) resolve in AE-carried reactions. Without it ctx.skill is null
    // → SL falls back to 1, so an AE reaction's "SL × …" effect under-scales at
    // higher skill levels (e.g. Beyond the Realms of Death's "SL × Grave Points"
    // death-save heal). Only DIRECTOR-applied AEs carry a recorded skillUuid;
    // manually-placed AEs keep the null/SL-1 behavior.
    skillForCtx = null;
    const dab = carrier.flags?.[FLAG_NS]?.directorAppliedBy ?? null;
    const originSkillUuid = dab?.skillUuid ?? null;
    if (originSkillUuid) {
      try {
        const originSkill = await fromUuid(originSkillUuid);
        if (originSkill?.documentName === "Item") skillForCtx = originSkill;
      } catch { /* origin skill gone — fall back to null/SL-1 */ }
    }
    appliedByActorUuid = dab?.reactorActorUuid ?? null;
    appliedByTokenUuid = dab?.reactorTokenUuid ?? null;
  }
  const ctx = makeChainContext({
    reactorActor: casterActor,
    reactorToken,
    skill: skillForCtx,
    dCombat: director?.dCombat ?? null,
    director: director ?? null,
    // Carrier identity for itemized resource-ledger lines (originLabel/Uuid):
    // the AE or item running these effects (e.g. "Burn").
    sourceLabel: carrier?.name ?? null,
    sourceUuid: carrier?.uuid ?? null,
    payload,
    // Pass the action's target list through — `target_ref:
    // "ally_action_targets"` (Healing Power) + `hit_action_targets`
    // (Support Magic) resolve via these. Without them, the targeting
    // candidate list is empty and the grant/apply_ae no-ops silently.
    //
    // Accepts both naming conventions: `targetTokenUuids`/`hitTargetTokenUuids`
    // (legacy firePassiveTriggers payloads) and `targets`/`hitTargets`
    // (newer creature_deals_damage payloads).
    actionTargetUuids: payload?.targetTokenUuids ?? payload?.targets ?? [],
    hitActionTargetUuids:
      payload?.hitTargetTokenUuids
      ?? payload?.hitTargets
      ?? payload?.targetTokenUuids
      ?? payload?.targets
      ?? [],
    firePoints,
    runtimeEffectTable,
    isPassive: true,
    // Replay menu picks the player already made at Apply-click
    // (previewReactionMenu cached them on the candidate). With these set,
    // open_action_menu dispatches the chosen options without re-prompting.
    menuPicks: Array.isArray(candidate.chosenMenuPicks) ? candidate.chosenMenuPicks : null,
    // Route any RESOLVE-time / add_target pick to the reaction owner's client
    // when the GM is firing a player-applied reaction. Null = local (GM/NPC).
    // Falls back to the route the card stamped on the candidate when the player
    // applied it (or it auto-fired for a player's PC), so RESOLVE call sites
    // that pass none still re-ask THAT player, not the GM (to-do #27).
    remotePrompt: remotePrompt ?? candidate?._remotePrompt ?? null,
    // Caster attribution for AE-carried deal_damage riders (Searing Brand's
    // explosion credits Fafnir, not the bearer). Null for item carriers.
    appliedByActorUuid,
    appliedByTokenUuid,
  });
  // The trigger this candidate answers, read off its reaction row. free_action
  // reads it to order the free-action queue (free-action-queue.js nextIndex).
  try {
    const rcTable = candidate.carrierKind === "item"
      ? carrier.system?.props?.reaction_config_table
      : (aeReactionCfg?.reaction_config_table ?? null);
    ctx.reactionTrigger = String(rcTable?.[candidate.rowKey]?.reaction_trigger ?? "").trim() || null;
  } catch { ctx.reactionTrigger = null; }
  // Show the passive card for auto-fire rows (on / force); ask-mode rows
  // already have a blade menu as visual feedback. FIRE-AND-FORGET: the game
  // flow never blocks on the card. Passive card v2 (2026-11-03):
  // beginPassiveCard decides whether this firing gets a card and its tier. A
  // chain it can't wait for (a prompt, an animation, damage) gets its card now,
  // before it runs; a quick one is decided by settle() from what changed on its
  // owner, so a failed roll, a re-arm of something already Ready or a +0 bonus
  // shows nothing. Pacing happens on each client (director-passive-card-ui.js).
  //
  // The `silent` action keyword (`action_keywords` on the carrier skill — the
  // same inherent-keyword prop execute / fickle / blitz live on) opts the skill
  // OUT of the card: a skill whose chain plays its own cinematic (play_animation)
  // or drives an AE token tint already has a tell, and the badge would sit on
  // top of it (King Gorger's Elemental Overflow: the wave IS the announcement).
  // For an AE-carried reaction the keyword is read off the ORIGIN skill.
  const hideCard = hasInherentKeyword(skillForCtx ?? carrier, "silent");
  // Token status plan "G + E" (2026-10-27): a status's own clock tick (Burn
  // at turn start, Regen…) is not a passive. No card: its pip / strip tile
  // flashes on every client instead, and the damage number carries the amount.
  const statusTick = candidate.carrierKind === "ae" && isStatusClockTick(carrier, aeReactionCfg, candidate.rowKey);
  if (statusTick && ctx.reactorToken) {
    try {
      const { broadcastStatusTick } = await import("./passive-card-ui/director-passive-card-ui.js");
      broadcastStatusTick({ casterToken: ctx.reactorToken, name: carrier?.name });
    } catch (e) { warn("firePreAcceptedCandidate: status tick flash threw", e); }
  }
  let passiveCard = null;
  if (isAutoFireReactionMode(candidate.mode) && ctx.reactorToken && !hideCard && !statusTick
      && chainShowsPassiveCard(director, ctx.reactorToken?.document?.uuid ?? ctx.reactorToken?.uuid ?? null, candidate)) {
    try {
      const { beginPassiveCard } = await import("./passive-card-ui/director-passive-card-ui.js");
      // The card carries the row's mode (on vs force): the reaction deck
      // auto-plays only `on` rows (a force row is engine bookkeeping, e.g.
      // Protect's turn-start refill).
      passiveCard = beginPassiveCard({
        candidate, carrier, item: skillForCtx ?? carrier, table: runtimeEffectTable,
        actor: casterActor, casterToken: ctx.reactorToken, payload,
        round: director?.dCombat?.round ?? game.combat?.round ?? 0,
      });
    } catch (e) {
      warn("firePreAcceptedCandidate: passive card threw", e);
    }
  }

  // Passive fallback: record what this chain does, show it where it lands once
  // it is done (passive-anim.js). A status tick is BD's own flash, not a beat.
  if (!statusTick) ctx.__passiveRec = { records: [] };
  const r = await applyEffectByLabel(candidate.ref, ctx);
  if (ctx.__passiveRec && r?.ok) {
    import("./passive-anim.js")
      .then((m) => m.playPassiveFallback({ ctx, carrierName: carrier?.name ?? "passive" }))
      .catch((e) => warn("firePreAcceptedCandidate: passive fallback import failed", e));
  }
  if (passiveCard) {
    Promise.resolve(passiveCard.settle(r)).catch((e) => warn("firePreAcceptedCandidate: passive card settle threw", e));
  }

  // ── Encyclopedia witness ──────────────────────────────────────────────
  // The party just saw this passive resolve — the passive card broadcast its
  // NAME to every client a moment ago — so the journal entry must stop showing
  // "???" for it. Only on `r.ok`: a chain that aborted (condition failed, cost
  // unpayable) produced no visible effect, so it reveals nothing.
  //
  // Gated on the REACTOR's token (the carrier owner), not the action-taker: a
  // PC's Protect riding on a monster's attack must not write to the monster's
  // page. witnessNpcAbility drops everything that isn't a catalogued ability on
  // a hostile creature. Fire-and-forget — journal bookkeeping never blocks or
  // fails an effect chain.
  if (r?.ok && ctx.reactorToken) {
    try {
      const { witnessFiredCandidate } = await import("./encyclopedia-witness.js");
      witnessFiredCandidate({
        candidate,
        reactorTokenUuid: ctx.reactorToken?.uuid ?? ctx.reactorToken?.document?.uuid ?? null,
      }).catch((e) => warn("firePreAcceptedCandidate: witness threw", e));
    } catch (e) {
      warn("firePreAcceptedCandidate: witness import threw", e);
    }
  }

  // Wait for any cinematic started by a `play_animation` step to FULLY finish
  // before the round advances. The step returns at the damage gate (so deal_damage
  // lands at impact), but the return-home motion is still playing — without this
  // the round_end dispatch continues mid-animation. Failsafe-bounded (35s each) so
  // a stuck script can't hang the round.
  if (Array.isArray(ctx.pendingAnimations) && ctx.pendingAnimations.length) {
    try { await Promise.all(ctx.pendingAnimations); }
    catch (e) { warn("firePreAcceptedCandidate: pending animation await threw", e); }
  }

  // Fire-cap bookkeeping: count this fire so reaction_max_per_round can hide the
  // row once its quota is spent for whatever reaction_max_scope selects. Only
  // capped rows are counted (keeps the Map small); requires the live director for
  // the bucket key. The scope + subject must match what reactionRoundCapReached
  // read at scan time, so both derive from the SAME row and payloadAtFire.
  if (r?.ok && candidate?.maxPerRound > 0) {
    bumpReactionRoundCount(
      director ?? getActiveBdDirector(), candidate.carrierUuid, candidate.rowKey,
      { reaction_max_scope: candidate.maxScope }, candidate.payloadAtFire,
      candidate.reactorActorUuid ?? casterActor?.uuid ?? null,
    );
  }

  // ── AE post-fire bookkeeping ─────────────────────────────────────────
  // Moved here from firePassiveTriggers so EVERY dispatch path (standalone
  // ReactionMenu, post-resolve firePassiveTriggers, pre-resolve pill accept)
  // honors consume_self / charges semantics. Signals supported:
  //   - row.consume_self === true       → unconditional delete after fire
  //   - effRow.consume_self === true    → effect-row-driven delete
  //   - AE carries charges flag AND its Expiry is "After effect activation"
  //     (lifetimeMode === "on_activation") → decrement; auto-delete at 0.
  // The expiry gate is what lets a charge-bearing AE NOT consume on fire:
  // e.g. a Poison that stacks (charges = intensity) but expires by turn-tick
  // uses lifetimeMode "" / "round_end" so its charges persist. Only the
  // "on_activation" expiry (Burn, Hawkeye, Protect refills, …) consumes here.
  if (candidate.carrierKind === "ae" && r?.ok && carrier) {
    try {
      const row = aeReactionCfg?.reaction_config_table?.[candidate.rowKey] ?? null;
      const effRow = candidate.ref
        ? Object.values(runtimeEffectTable ?? {}).find((er) => er?.effect_label === candidate.ref)
        : null;
      const consumeSelfFlag = row?.consume_self === true || effRow?.consume_self === true;
      const chargeFlags = carrier.flags?.[FLAG_NS] ?? {};
      const lifetimeMode = String(chargeFlags.lifetimeMode ?? "").trim().toLowerCase();
      const hasCharges = chargeFlags.charges != null || chargeFlags.chargesMax != null;
      if (consumeSelfFlag) {
        try {
          await carrier.delete();
          log(`firePreAcceptedCandidate: ${candidate.carrierName} consume_self → AE deleted`);
        } catch (e) { warn("consume_self delete failed", e); }
      } else if (hasCharges && lifetimeMode === "on_activation") {
        const { consume: consumeCharge } = await import("./skill-charges.js");
        const res = await consumeCharge(carrier, { count: 1 });
        log(`firePreAcceptedCandidate: ${candidate.carrierName} charge consumed (remaining=${res?.remaining ?? "?"}, deleted=${!!res?.deleted})`);
      }
    } catch (e) {
      warn("firePreAcceptedCandidate: AE post-fire bookkeeping threw", e);
    }
  }

  return { ok: !!r?.ok, kind: r?.kind, applied: r?.applied, reason: r?.reason ?? null, abort: !!r?.abort };
}

// ── Unified damage adjustment (effect_kind: "adjust_damage") ─────────────
// One kind replaces the former `add_damage` (outgoing/sender-side) and
// `modify_damage_taken` (incoming/receiver-side). Every row is:
//   { effect_kind: "adjust_damage",
//     damage_operation: "add"|"subtract"|"multiply"|"set"|"cap"|"floor",
//     damage_amount:    <formula>,          // the operand
//     damage_stage:     "outgoing"|"incoming" }   // default "outgoing"
// "outgoing" rows adjust the attacker's base damage pre-resolve (read by
// computeSenderDamageBonuses); "incoming" rows adjust the landed damage at
// HP-write (read by resolveDamageReactions). `cap` = upper bound, `floor` =
// lower bound. Mercy ("survive at 1") = incoming cap at `CUR_HP - 1`.
// "percent" = a signed % that joins the Damage % / damage-reduction % families at
// the damage fold (skill-formulas applyAdjustOp; action-profile buildPerTarget).
const DAMAGE_OPS = new Set(["add", "subtract", "multiply", "set", "cap", "floor", "percent"]);
export function applyDamageOp(d, op, amount) {
  return applyAdjustOp(d, op, amount); // shared op table (skill-formulas)
}
function readAdjustRow(row) {
  return readAdjustment(row, "damage"); // {op, amountFormula, stage, …} — damage uses op/amountFormula/stage
}

// Phase 2: sender-side damage accumulator for pre-resolve outgoing
// adjust_damage candidates (Cheap Shot, Hawkeye, Warning Shot et al.).
//
// Walks the accepted pre-resolve candidates and finds every effect row
// of `effect_kind: "add_damage"`. For each, evaluates `damage_amount`
// against the candidate's payload + carrier skill and accumulates a
// **base-damage** bonus on the candidate's subject (the specific hit
// target). Returns Map<subjectActorUuid, totalBaseDamageBonus>.
//
// The result feeds `recomputePerTargetDamages` below, which produces a
// new perTargetResults array with `damage` re-derived from
// `applyAffinityToDamage(rawDamage + bonus, affinity)`. So affinity
// re-applies once over the combined total — the user's "base damage,
// affinity applied once" rule.
//
// Candidate shape (as augmented by the per-target dispatch in Phase 3):
//   {
//     ...findPassiveCandidates fields...,
//     subjectActorUuid,         // which target this candidate targets
//     subjectTokenUuid,
//     payloadAtFire,            // the payload at trigger fire-time
//                               // (carries rawDamage, damageType, etc.)
//   }
//
// dCombat.round threads through to the resolver so ROUND-aware formulas
// (and SL via the carrier skill's level) resolve cleanly.
export async function computeSenderDamageBonuses({
  casterActor,
  acceptedCardReactions,
  dCombat,
} = {}) {
  const out = new Map();
  if (!Array.isArray(acceptedCardReactions) || !acceptedCardReactions.length) return out;

  // Per-subject base (pre-bonus) damage — used to project FINAL_DAMAGE for any
  // keyword condition gates (e.g. pierce "FINAL_DAMAGE >= 100"). Same value the
  // recompute starts each entry from (entry.rawDamage).
  const subjectBaseRaw = new Map();
  // actorUuid → tokenUuid aliases, applied AFTER Phase 2 so the same ops array is
  // also reachable by tokenUuid (linked-token disambiguation).
  const tokenAlias = new Map();

  for (const cand of acceptedCardReactions) {
    if (!cand?.ref) continue;
    // A bystander's reaction (Psychic Field: the Esper reacts to an ALLY's damage)
    // (observer scan) reads its formulas off the REACTOR's sheet (the
    // Esper's own Brainwave Clock), not the attacker's. Only the observer scan sets it.
    let formulaActor = casterActor;
    if (cand.observerReactor && cand.reactorActorUuid && cand.reactorActorUuid !== casterActor?.uuid) {
      formulaActor = (await fromUuid(cand.reactorActorUuid).catch(() => null)) ?? casterActor;
    }
    // Carrier resolution mirrors firePreAcceptedCandidate so item-bound
    // and AE-bound effects both work. Bail on missing carriers — a
    // deleted skill mid-resolve shouldn't crash the recompute pass.
    let runtimeEffectTable;
    let carrierSkill = null;
    if (cand.carrierKind === "item") {
      const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
      if (!carrier) continue;
      const { getRuntimeSkillView } = await import("./skill-recipes.js");
      const view = getRuntimeSkillView(carrier);
      runtimeEffectTable = view.effect_table;
      carrierSkill = carrier;
    } else {
      const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
      if (!carrier) continue;
      const cfg = carrier.flags?.[FLAG_NS]?.reactionConfig ?? {};
      runtimeEffectTable = cfg.effect_table ?? cfg.reaction_effect_table ?? {};
      // An AE carrier has no level of its own, so with no skill SL read 1 here
      // (Lockdown SL 2 cut 2, not SL × 2 = 4). Use the skill that APPLIED the AE,
      // as card-mutations.js already does for AE carriers.
      const appliedBySkill = carrier.flags?.[FLAG_NS]?.directorAppliedBy?.skillUuid;
      carrierSkill = (appliedBySkill ? await fromUuid(appliedBySkill).catch(() => null) : null)
        ?? (carrier.parent?.documentName === "Item" ? carrier.parent : null);
    }
    // Walk from cand.ref through the effect table, summing every
    // add_damage row reachable via chain steps. Handles both the simple
    // case (cand.ref points directly to an add_damage row) and the
    // chained case (cand.ref points to a chain that contains add_damage
    // rows — e.g. Salamander Blaze: blaze_chain → blaze_damage + blaze_consume).
    let subjectUuids;
    if (Array.isArray(cand.appliesToTargetUuids) && cand.appliesToTargetUuids.length) {
      subjectUuids = cand.appliesToTargetUuids;
    } else {
      const single = String(cand.subjectActorUuid ?? cand.payloadAtFire?.subjectActorUuid ?? "").trim();
      if (!single) continue;
      subjectUuids = [single];
    }
    // Parallel token-uuid list (by index) when the candidate carries one — lets
    // the opsMap also key by tokenUuid so buildPerTarget can disambiguate two
    // LINKED tokens sharing one world actor (which collide on actorUuid).
    // refreshReactionSubjects / the harness populate appliesToTokenUuids.
    const subjectTokenUuids = Array.isArray(cand.appliesToTokenUuids)
      && cand.appliesToTokenUuids.length === subjectUuids.length
      ? cand.appliesToTokenUuids : null;
    // Parallel list of the creatures each subject's slot(s) were ORIGINALLY aimed
    // at (redirect-aware, from refreshReactionSubjects). Feeds ORIGINAL_TARGET_*.
    const subjectOriginalUuids = Array.isArray(cand.appliesToOriginalActorUuids)
      && cand.appliesToOriginalActorUuids.length === subjectUuids.length
      ? cand.appliesToOriginalActorUuids : null;

    // Effect-table label map — static across subjects, built once.
    const byLabel = new Map();
    for (const r of Object.values(runtimeEffectTable ?? {})) {
      if (!r || r.$deleted) continue;
      const lbl = String(r.effect_label ?? "").trim();
      if (lbl) byLabel.set(lbl, r);
    }

    // Evaluate the outgoing ops PER SUBJECT so per-target formulas
    // (TARGET_AE_CHARGES_*, TARGET_*) resolve against EACH subject's own state.
    // A multi-target Blaze (Fiery Onslaught: +5×each target's OWN Burn) yields a
    // different bonus per target; evaluating once off payloadAtFire would apply
    // the first hit target's value to every subject. Single-subject candidates
    // and flat ops (Hawkeye +N) are unaffected — same amount, re-derived.
    const candBaseRaw = Number(cand.payloadAtFire?.rawDamage ?? cand.payload?.rawDamage);
    let formulas = null;
    try { formulas = await getSkillFormulas(); }
    catch (e) { warn(`computeSenderDamageBonuses: getSkillFormulas threw`, e); }
    for (let si = 0; si < subjectUuids.length; si++) {
      const uuid = subjectUuids[si];
      const tokenUuid = subjectTokenUuids ? subjectTokenUuids[si] : null;
      const ops = []; // ordered outgoing damage operations for THIS subject
      if (formulas) {
        try {
          const { buildSkillResolver, evaluateFormula } = formulas;
          const resolver = buildSkillResolver({
            actor: formulaActor,
            payload: {
              ...(cand.payloadAtFire ?? {}),
              subjectActorUuid: uuid,
              ...(subjectOriginalUuids ? { originalSubjectActorUuids: subjectOriginalUuids[si] } : {}),
            },
            skill: carrierSkill,
            round: dCombat?.round ?? 0,
          });
          const seen = new Set();
          const walkDamage = (label) => {
            if (!label || seen.has(label)) return;
            seen.add(label);
            const row = byLabel.get(label);
            if (!row) return;
            const kind = String(row.effect_kind ?? "").toLowerCase();
            if (kind === "adjust_damage") {
              const { op, amountFormula, stage } = readAdjustRow(row);
              // "final": sized per target at the damage fold (action-profile
              // buildPerTarget), once the hit's other bonuses and affinity are known,
              // so the amount can read PREDICTED_DAMAGE. It re-runs on every
              // recompute, so an Invoke or an accepted rider counts.
              if (stage === "final" && DAMAGE_OPS.has(op)) {
                ops.push({ op, finalFormula: amountFormula, finalContext: { payload: cand.payloadAtFire ?? {}, skill: carrierSkill },
                  source: cand.carrierName || carrierSkill?.name || "Reaction" });
                return;
              }
              if (stage !== "outgoing" || !DAMAGE_OPS.has(op)) return; // incoming handled receiver-side
              const amount = Number(evaluateFormula(amountFormula, resolver)) || 0;
              // `source` lets the action-card damage breakdown attribute this
              // in-flight bonus to its carrier (e.g. Bite's +50%-vs-Grappled) instead
              // of silently folding it into the per-target total. See action-profile
              // projectProfileToActionResult / buildPerTarget.
              // damage_to_action_targets: a performer-side (creature_performs_action, self) row whose subject is the
              // attacker: the bonus lands on the action's targets (Tamer All-Out Attack "+damage" option)
              const toTargets = row.damage_to_action_targets === true || String(row.damage_to_action_targets ?? "").toLowerCase() === "true";
              ops.push({ op, amount, source: cand.carrierName || carrierSkill?.name || "Reaction", ...(toTargets ? { toTargets: true } : {}) });
            } else if (kind === "apply_action_keyword") {
              // Tag the hit with an action keyword (pierce, …). Carried as a
              // non-numeric op so recomputePerTargetDamages can apply its damage-calc
              // effect after the numeric ops. Extensible: new keywords are new strings.
              const kw = String(row.action_keyword ?? "").trim().toLowerCase();
              // Optional gate evaluated AFTER the numeric ops (Phase 2 below), so the
              // formula can reference FINAL_DAMAGE (the post-bonus, pre-affinity hit).
              const condition = String(row.condition_formula ?? "").trim() || null;
              if (kw) ops.push({ op: "keyword", keyword: kw, condition, source: cand.carrierName || carrierSkill?.name || "Keyword" });
            } else if (kind === "change_damage_element") {
              // Override the in-flight attack's element for THIS subject (Tinkerer
              // Infusions: Cryo→ice, Pyro→fire, …). The element is a literal
              // ("ice") or a VAR_<NAME> chain-var (a prompt_element pick). Affinity
              // for the new element is resolved per-subject AFTER the walk (needs
              // the victim's sheet — async). Carried as a non-numeric op so the
              // recompute applies it together with the +5 (one affinity pass).
              const rawEl = String(row.change_element ?? row.damage_element ?? row.element ?? "").trim();
              let element = rawEl.toLowerCase();
              if (/^var_/i.test(rawEl)) {
                const vkey = rawEl.slice(4).toLowerCase().trim();
                const v = cand.payloadAtFire?._chainVars?.[vkey] ?? cand.payload?._chainVars?.[vkey];
                element = String(v ?? "").trim().toLowerCase();
              }
              // element_no_absorb: an Absorb to the new element reads as normal
              // damage (Silver Bolt: "converted damage can't be Absorbed").
              const nab = row.element_no_absorb;
              const noAbsorb = nab === true || nab === 1 || nab === "true" || nab === "1";
              if (element) ops.push({ op: "element", element, source: cand.carrierName || carrierSkill?.name || "Infusion", ...(noAbsorb ? { noAbsorb: true } : {}) });
            } else if (kind === "chain") {
              const steps = String(row.chain_steps ?? "").split(/[,\n]+/g).map((s) => s.trim()).filter(Boolean);
              for (const s of steps) walkDamage(s);
            } else if (kind === "open_action_menu") {
              // Follow the player's CHOSEN option(s) — captured at apply-click on
              // cand.chosenMenuPicks (by display label) — so a menu that selects
              // WHICH damage modifier to apply (Tinkerer Infusions: pick "Pyro" →
              // its fire-element + 5 chain) feeds the recompute. Unchosen options
              // are NOT walked (else every infusion's +5 would stack). With no
              // captured pick we can't know which → walk nothing.
              const picks = Array.isArray(cand.chosenMenuPicks) ? cand.chosenMenuPicks : [];
              if (picks.length) {
                const optRefs = parseEffectRefList(row.menu_option_refs);
                const optLabels = (row.menu_option_labels == null || String(row.menu_option_labels).trim() === "")
                  ? [] : String(row.menu_option_labels).split("|").map((s) => s.trim());
                const labelToRef = new Map();
                for (let oi = 0; oi < optRefs.length; oi++) {
                  const oref = optRefs[oi];
                  const orow = byLabel.get(oref);
                  const lbl = (optLabels[oi] && optLabels[oi] !== "")
                    ? optLabels[oi] : String(orow?.menu_label ?? orow?.effect_label ?? oref);
                  labelToRef.set(String(lbl).trim().toLowerCase(), oref);
                  // picks hold the DISPLAYED label: a "${...}" option (Tamer All-Out "+${2 * TAMER_ATTITUDE_MAX} damage")
                  // also matches by its interpolated text, the same context card-mutations Phase 2b uses
                  if (String(lbl).includes("${")) {
                    try {
                      const shown = interpolateMenuText(lbl, { reactorActor: formulaActor, payload: cand.payloadAtFire ?? null, skill: carrierSkill, dCombat: dCombat ?? { round: 0 } });
                      labelToRef.set(String(shown).trim().toLowerCase(), oref);
                    } catch { /* raw match only */ }
                  }
                }
                for (const pk of picks) {
                  const oref = labelToRef.get(String(pk).trim().toLowerCase());
                  if (oref) walkDamage(oref);
                }
              }
            }
          };
          walkDamage(cand.ref);
        } catch (e) {
          warn(`computeSenderDamageBonuses: adjust_damage eval threw on ${cand.carrierName}`, e);
          ops.length = 0;
        }
      }
      // damage_to_action_targets ops move from the attacker to each target of the action (actor-keyed, token alias)
      if (ops.some((o) => o.toTargets)) {
        const moved = ops.filter((o) => o.toTargets).map(({ toTargets, ...o }) => o);
        const kept = ops.filter((o) => !o.toTargets);
        ops.length = 0; ops.push(...kept);
        for (const tk of (cand.payloadAtFire?.targetTokenUuids ?? cand.payloadAtFire?.targets ?? [])) {
          let au = null;
          try { const td = fromUuidSync(tk); au = td?.actor?.uuid ?? (td?.documentName === "Actor" ? td.uuid : null); } catch { au = null; }
          if (!au) continue;
          out.set(au, (out.get(au) ?? []).concat(moved.map((o) => ({ ...o }))));
          if (tk !== au && !tokenAlias.has(au)) tokenAlias.set(au, tk);
          if (Number.isFinite(candBaseRaw) && !subjectBaseRaw.has(au)) subjectBaseRaw.set(au, candBaseRaw);
        }
      }
      if (!ops.length) continue;
      // Resolve the new-element affinity per subject (async — reads the victim's
      // affinity_<slot>). Done here (not in walkDamage, which is sync) so the
      // recompute can apply the chosen element's affinity to (raw + numeric ops).
      const elementOps = ops.filter((o) => o.op === "element" && o.affinity === undefined);
      if (elementOps.length) {
        const subjectActor = await fromUuid(uuid).catch(() => null);
        for (const eop of elementOps) {
          eop.affinity = subjectActor ? resolveAffinity(subjectActor, eop.element) : "NE";
        }
      }
      out.set(uuid, (out.get(uuid) ?? []).concat(ops));
      // Record the subject's tokenUuid so we can ALIAS the actor-keyed ops under
      // the tokenUuid AFTER Phase 2 (below) — keyed by token, a per-token reader
      // (buildPerTarget) can disambiguate linked tokens sharing one world actor.
      // Aliasing after Phase 2 avoids the conditional-keyword gate processing the
      // same ops twice with a mismatched FINAL_DAMAGE base.
      if (tokenUuid && tokenUuid !== uuid) tokenAlias.set(uuid, tokenUuid);
      if (Number.isFinite(candBaseRaw) && !subjectBaseRaw.has(uuid)) subjectBaseRaw.set(uuid, candBaseRaw);
    }
  }

  // Phase 2 — resolve keyword condition gates against FINAL_DAMAGE (the
  // post-numeric-ops, pre-affinity hit — what the recompute will produce). A
  // keyword op with a `condition` is kept only if it passes; unconditional
  // keyword ops always pass. This is where "pierce when FINAL_DAMAGE >= 100"
  // fires AFTER the ×Kill-Frenzy multiply (which a discovery-time reaction
  // condition couldn't see).
  for (const [uuid, ops] of out) {
    if (!ops.some((o) => o.op === "keyword" && o.condition)) continue;
    const numeric = ops.filter((o) => o.op !== "keyword" && o.op !== "element" && !o.finalFormula);
    let d = Number(subjectBaseRaw.get(uuid)) || 0;
    for (const { op, amount } of effectiveDamageOps(numeric)) d = applyDamageOp(d, op, amount);
    d = Math.max(0, Math.floor(d));
    let resolver = null;
    try {
      const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
      const kept = [];
      for (const o of ops) {
        if (o.op !== "keyword" || !o.condition) { kept.push(o); continue; }
        if (!resolver) resolver = buildSkillResolver({ actor: casterActor, payload: { finalDamage: d }, round: dCombat?.round ?? 0 });
        if (Number(evaluateFormula(o.condition, resolver, 0))) kept.push(o);
      }
      out.set(uuid, kept);
    } catch (e) {
      warn(`computeSenderDamageBonuses: keyword condition eval threw`, e);
    }
  }
  // Alias the (post-Phase-2) actor-keyed ops under each subject's tokenUuid so a
  // per-token reader can disambiguate linked tokens sharing one world actor.
  for (const [actorUuid, tokenUuid] of tokenAlias) {
    const ops = out.get(actorUuid);
    if (ops && !out.has(tokenUuid)) out.set(tokenUuid, ops);
  }
  return out;
}

// True when a card reaction's whole job is one "final" stage damage bonus that
// fires by itself. Its pill would show on every attack whether or not the bonus
// applies, and only the fold knows, so the card hides the pill and the damage
// breakdown names it instead. An ask row keeps its pill: it needs an answer.
export async function isGatedDamageBonus(cand) {
  if (cand?.mode === "ask") return false;
  try {
    const carrier = await fromUuid(cand?.carrierUuid).catch(() => null);
    const table = cand?.carrierKind === "ae"
      ? carrier?.flags?.[FLAG_NS]?.reactionConfig?.effect_table
      : carrier?.system?.props?.effect_table;
    const row = Object.values(table ?? {}).find((r) => !r?.$deleted && r?.effect_label === cand?.ref);
    return String(row?.effect_kind ?? "").toLowerCase() === "adjust_damage" && String(row?.damage_stage ?? "").trim().toLowerCase() === "final";
  } catch { return false; }
}

// True when a card reaction only adjusts outgoing damage by itself (Giant Killer,
// Rakshasa Armor): on a hit that deals no damage it did nothing, so RESOLVE shows no
// card for it. The reaction that nullifies the damage is never one of these.
export async function isPlainDamageBonus(cand) {
  if (cand?.mode === "ask") return false;
  try {
    const carrier = await fromUuid(cand?.carrierUuid).catch(() => null);
    const cfg = carrier?.flags?.[FLAG_NS]?.reactionConfig ?? {};
    const table = cand?.carrierKind === "ae"
      ? (cfg.effect_table ?? cfg.reaction_effect_table)
      : carrier?.system?.props?.effect_table;
    const row = Object.values(table ?? {}).find((r) => r && !r.$deleted && r.effect_label === cand?.ref);
    if (String(row?.effect_kind ?? "").toLowerCase() !== "adjust_damage") return false;
    const { op, amountFormula, stage } = readAdjustRow(row);
    return stage !== "incoming" && !isNullifyOp({ op, amount: amountFormula });
  } catch { return false; }
}

// Re-resolve which CURRENT action targets each accepted creature_will_deal_damage
// reaction applies to (`appliesToTargetUuids`). That list is snapshotted at the
// will_deal_damage dispatch against the ORIGINAL targets; a mid-card mutation
// (add_target splash, redirect) changes the target set, so without this the
// reaction's damage/element/keyword ops miss the new slots — e.g. a Tinkerer
// Infusion's element change not reaching a Barrage-added target.
//
// Re-runs the SAME per-target matcher (findPassiveCandidates) against the live
// HIT targets and rewrites `appliesToTargetUuids` IN PLACE on each accepted
// will_deal_damage candidate. Idempotent (re-derives from current state every
// call). Only touches creature_will_deal_damage candidates that carry a subject
// list; everything else is left alone. Mutates the candidate objects so the
// caller's subsequent computeSenderDamageBonuses sees the refreshed subjects.
export async function refreshReactionSubjects({ acceptedCardReactions, ar, attackerActor } = {}) {
  if (!Array.isArray(acceptedCardReactions) || !acceptedCardReactions.length || !attackerActor || !ar) return;
  const hitRows = (ar.perTargetResults ?? []).filter((r) => r?.hit && r?.actorUuid);
  if (!hitRows.length) return;
  const allTargetUuids = (ar.targets ?? []).map((t) => t.tokenUuid).filter(Boolean);
  const hitTokenUuids = hitRows.map((r) => r.tokenUuid).filter(Boolean);
  // Token → every creature ORIGINALLY targeted in a slot that token now holds
  // (redirectedFrom, else the slot's own actor). A Prophetic Defender covering N
  // allies holds N slots on one token, and subjects are deduped by token below,
  // so this keeps who each slot was aimed at. Read ONLY by the opt-in
  // ORIGINAL_TARGET_* formula identifiers (Hilde-Fafnir's Reinslaughter) —
  // nothing else consumes it, so redirect behavior elsewhere is unchanged.
  const originalsByToken = new Map();
  for (const r of hitRows) {
    const tk = r.tokenUuid ?? r.actorUuid;
    const orig = r.redirectedFrom?.actorUuid ?? r.actorUuid;
    if (!originalsByToken.has(tk)) originalsByToken.set(tk, []);
    if (orig && !originalsByToken.get(tk).includes(orig)) originalsByToken.get(tk).push(orig);
  }
  // Same derivation as CONFIRM's actionBase. Without it ATTACK_VS_DEF /
  // ATTACK_VS_MDEF read 0 here, so a Defense-gated damage rider (Tincture of
  // Strength / Spirit) matched at CONFIRM and then silently lost every subject
  // the moment a mid-card mutation (add_target, redirect) re-ran this matcher.
  const defenseResolved = ar.canMiss
    ? (resolvesVsMagicDefense({
        defenseTargetType: ar.defenseTargetType,
        isSpell: String(ar.skillType ?? "").toLowerCase() === "spell",
      }) ? "mdef" : "def")
    : null;

  for (const cand of acceptedCardReactions) {
    if (!cand || !Array.isArray(cand.appliesToTargetUuids)) continue; // not a per-target aggregated cand
    // Confirm this candidate is a creature_will_deal_damage reaction (only those
    // carry the per-target subject list this function maintains).
    let trigger = "";
    try {
      const carrier = await fromUuid(cand.carrierUuid).catch(() => null);
      const rc = cand.carrierKind === "ae"
        ? (carrier?.flags?.[FLAG_NS]?.reactionConfig?.reaction_config_table ?? carrier?.flags?.[FLAG_NS]?.reactionConfig?.reaction_effect_table)
        : carrier?.system?.props?.reaction_config_table;
      trigger = String(rc?.[cand.rowKey]?.reaction_trigger ?? "").trim();
    } catch { /* carrier gone — leave the snapshot as-is */ }
    if (trigger !== "creature_will_deal_damage") continue;
    // An observer's row (Psychic Field: the Esper reacts to an ally's hit) lives on the
    // REACTOR, not the attacker: re-match it there, or every subject is lost here.
    let scanActor = attackerActor;
    if (cand.observerReactor && cand.reactorActorUuid) scanActor = (await fromUuid(cand.reactorActorUuid).catch(() => null)) ?? attackerActor;

    // Dedup by TOKEN (hitRows are per-token) so two LINKED tokens sharing one
    // world actor each survive as a distinct subject — keyed by actorUuid they'd
    // collapse to one. appliesToTargetUuids may therefore carry a repeated actor
    // uuid (harmless: opsMap.set overwrites with the same ops; the parallel
    // appliesToTokenUuids disambiguates downstream).
    const matchedActors = [];
    const matchedTokens = [];
    const matchedOriginals = [];
    const seenTok = new Set();
    for (const r of hitRows) {
      const payload = {
        subjectActorUuid: r.actorUuid,
        subjectTokenUuid: r.tokenUuid,
        actionKind: ar.kind ?? null,
        // Same spell / check fields the CONFIRM scan carries (state-handlers ~6086). Spells are stamped
        // ar.kind "Skill", so without these ACTION_IS_SPELL / ACTION_IS_OFFENSIVE_SPELL / ACTION_ROLLS_ACCURACY read 0
        // on this second pass and a spell-gated will_deal_damage row (Mystic Infusion's apply_ae) lost every subject.
        actionSkillType: String(ar.skillType ?? "").toLowerCase(),
        actionIsCheck: !!ar.isCheck,
        actionCanMiss: !!ar.canMiss,
        // Same Item gate + create/use mode as the CONFIRM scan. Without itemMode
        // an ACTION_IS_ITEM_CREATE row matched at CONFIRM and then lost every
        // subject here, so its damage silently never landed.
        requireExplicitActionKind: ar.kind === "Item" && !!ar.hasDamage,
        itemMode: ar.itemSelection?.mode ?? (ar.countsAsItem ? "create" : null),
        targets: allTargetUuids,
        hitTargets: hitTokenUuids,
        rawDamage: r.rawDamage,
        damageType: ar.damageType ?? ar.damage?.element ?? null,
        // Same aliases the CONFIRM scan carries (state-handlers Phase 3), so a
        // positive TRIGGER_DAMAGE_IS_<EL> / DAMAGE_IS_<RES> gate that surfaced
        // there doesn't lose its subjects here.
        element: ar.damageType ?? ar.damage?.element ?? null,
        valueType: String(r.resource ?? ar.valueType ?? ar.damage?.resource ?? "hp").toLowerCase(),
        weaponType: arWeaponType(ar),
        weaponRange: ar.weapon?.range ?? ar.weapon?.weapon_range ?? null,
        affinity: r.affinity,
        sourceTokenUuid: ar.attacker?.tokenUuid ?? null,
        sourceActorUuid: ar.attackerActorRef,
        actionIntent: ar.actionIntent,
        targetTokenUuids: allTargetUuids,
        hitTargetTokenUuids: hitTokenUuids,
        skillUuid: ar.skillUuid ?? null,
        weaponUuid: ar.weapon?.uuid ?? null,
        actionWeaponCategory: ar.actionWeaponCategory ?? null,
        sourceSkillName: ar.skillName ?? ar.weapon?.name ?? null,
        defenseResolved,
        // The roll, as the CONFIRM scan carries it (state-handlers actionBase):
        // without these a roll-gated row (ATTACK_CHECK_RESULT, ATTACK_IS_CRIT,
        // HIT_MARGIN: the Gunblade's odd total, a Snipe / Conquer rider) matched
        // at CONFIRM and then lost every subject here, so it never landed.
        isCrit: !!ar.roll?.isCrit,
        isFumble: !!ar.roll?.isFumble,
        checkTotal: Number(ar.roll?.total ?? 0) || 0,
        hitMargin: (Number(ar.roll?.total ?? 0) || 0) - (Number(r.defense ?? 0) || 0),
        hr: ar.roll?.hr ?? 0,
        ...(ar.round != null ? { round: ar.round } : {}),
      };
      let cands;
      try {
        cands = await findPassiveCandidates({
          casterActor: scanActor,
          trigger: "creature_will_deal_damage",
          payload,
          includeUnavailable: true,
        });
      } catch { cands = []; }
      // A copy whose condition FAILED on this target (includeUnavailable keeps it,
      // for the dimmed cost pill) does not make the target a subject.
      if ((cands ?? []).some((c) => c.rowKey === cand.rowKey && c.carrierUuid === cand.carrierUuid
          && !(c.available === false && c.unavailableKind === "condition"))) {
        const tk = r.tokenUuid ?? r.actorUuid;
        if (seenTok.has(tk)) continue;
        seenTok.add(tk);
        matchedActors.push(r.actorUuid);
        matchedTokens.push(r.tokenUuid ?? null);
        matchedOriginals.push(originalsByToken.get(tk) ?? [r.actorUuid]);
      }
    }
    cand.appliesToTargetUuids = matchedActors;
    cand.appliesToTokenUuids = matchedTokens;
    cand.appliesToOriginalActorUuids = matchedOriginals;
    // The fire-time resolver reads payloadAtFire (frozen at CONFIRM): refresh its
    // target lists too, or ACTION_TARGET_COUNT stays at the pre-mutation count
    // after an add_target spread (Gevurah Robe: 3 × targets per target).
    if (cand.payloadAtFire && typeof cand.payloadAtFire === "object") {
      cand.payloadAtFire = { ...cand.payloadAtFire, targets: allTargetUuids, hitTargets: hitTokenUuids };
    }
  }
}

// RETIRED (2026-06-17, Action-Card single-line refactor Stage 5): the per-target
// "apply opsMap over stored rows" overlay. Its logic now lives in ONE place —
// action-profile.buildPerTarget (numeric + element + keyword fold), reached via
// recomputeActionProfile — so there is no second per-target math path to drift.
// `computeSenderDamageBonuses` (the opsMap producer) is still used: buildPerTarget
// consumes its output. If you're looking for where reaction damage/element/keyword
// ops are applied to a hit, see action-profile.buildPerTarget's targetOps fold.

// Walk every reaction_config_table row on the reactor's items, fire any
// passive rows matching `trigger`. Replaces the old passive_trigger-field
// dispatcher.
// Post-resolve passive trigger dispatcher.
//
// As of the promptPassiveOptin → ReactionMenu migration, this is a thin
// wrapper over dispatchReactionMenu (standalone-reactions.js). The
// candidate-iteration / Dialog-per-candidate model is gone; the token-
// anchored ReactionMenu unifies the UI with standalone triggers
// (conflict_start et al.) per [[reaction-menu-on-token]].
//
// What this still owns: locating a token for the caster (off-scene
// safe so harness scenarios on the Training Ground scene work when the
// GM is viewing a different scene). Everything else — candidate
// collection, auto-fire, ask-mode menu, harness override, AE consume-
// self / charges bookkeeping — happens downstream in dispatchReactionMenu
// → firePreAcceptedCandidate.
// ── Resource-ledger trigger ──────────────────────────────────────────────
// Queue a `creature_lose_resource` / `creature_gain_resource` event for
// post-save, supervised dispatch (drained at RESOLVE's tail via
// firePassiveTriggers — same path + timing as creature_deals_damage, so
// reaction-applied AEs land after the rewind anchor). This is the SINGLE
// post-commit "resource ledger" family: HP/MP/IP/FP/zero_power/shield/etc.
// "Damage" is a `cause`, not its own event — the payload carries
// cause ∈ damage|hazard|cost|drain|grant|heal (+ attacker/source for
// cause==damage). damage = inflicted attack; hazard = Burn/Poison/environment.
// Reactor (= subject) is the creature whose resource changed; its own
// reaction_source:"self" rows fire, and Part 2's built-in crisis reactor reads
// the subject. No-op without a director (out of combat) — resource reactions
// are combat-context by design. Rows filter via reaction_resource_filter +
// reaction_cause_filter (see passesMatchFilters).
// A checkbox column as stored on a row: true, or the string "true".
function isTruthyRowFlag(v) {
  return v === true || String(v ?? "").trim().toLowerCase() === "true";
}

export function fireResourceChangeTrigger({ director, actor, tokenUuid, resource, direction, amount, cause, subjectSnapshot = null, isDamage = false, damageInstance = null, source = {}, element = null, originLabel = null, originUuid = null, weaponType = null, weaponRange = null, actionKind = null, actionIntent = null, isCrit = null, isFumble = null, accuracyTotal = null, highRoll = null, pierce = null, appliedEffectTags = [], chainStrike = null, chainStrikes = null, chainRepeat = false, skillTags = null, extra = null }) {
  if (!director?.ctx || !actor || !resource || !(amount > 0)) return;
  if (direction !== "loss" && direction !== "recover") return;
  { const P = globalThis.__fuProbe; if (P?.active) { try { P.tapLedger({ actor, resource, direction, amount, cause }); } catch (_e) { /* probe only */ } } }
  if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
  const eventId = foundry.utils.randomID();
  director.ctx._postResolveTriggers.push({
    casterActor: actor,
    trigger: direction === "loss" ? "creature_lose_resource" : "creature_gain_resource",
    payload: {
      // Identity of THIS ledger line. The event fans out to every combatant, so
      // it is what lets an apply_ae `ae_once_per_event` count it exactly once.
      eventId,
      resource: String(resource).toLowerCase(),
      amount,
      cause: cause ?? null,
      direction,
      // ── Itemized source identity (NEVER summed across lines) ──
      // Distinct from `cause` (the deferred category axis): these answer
      // "which effect contributed this exact line + by how much", so the
      // turn breakdown can render "−5 Burn / −10 Poison" and a per-source
      // reaction can match exactly one line. `element` = fire|poison|… ;
      // `originLabel` = display name (the AE/skill, e.g. "Burn"); `originUuid`
      // = the originating effect/item.
      element: element ?? null,
      originLabel: originLabel ?? null,
      originUuid: originUuid ?? null,
      // ── "How it changed" context (attack/skill losses only; null for tick/
      // status damage, which has no weapon or roll). Additive + future-facing:
      // populated at the attack-damage site, available for "react when my HP
      // drops to a melee/crit/<element> hit" style gates once a reader identifier
      // exists for the field. All null-safe — absence reads as "not applicable".
      weaponType: weaponType ?? null,       // sword | bow | brawling | dagger | …
      weaponRange: weaponRange ?? null,     // melee | ranged
      actionKind: actionKind ?? null,       // Attack | Skill | Spell | Item
      actionIntent: actionIntent ?? null,
      isCrit: isCrit ?? null,
      isFumble: isFumble ?? null,
      accuracyTotal: accuracyTotal ?? null, // the to-hit total that landed it
      highRoll: highRoll ?? null,           // HR of the producing roll
      pierce: pierce ?? null,               // hit through immunity/affinity
      // The reaction_source filter (self/ally/enemy) keys off
      // `payload.sourceActorUuid` — so it MUST be the SUBJECT of this event =
      // the creature whose resource changed (its own "self" rows fire; an
      // observer's "enemy" rows resolve against it). Mirrors how
      // creature_deals_damage sets sourceActorUuid = the acting creature.
      sourceActorUuid: actor.uuid,
      sourceTokenUuid: tokenUuid ?? null,
      subjectActorUuid: actor.uuid,
      subjectTokenUuid: tokenUuid ?? null,
      // The subject as it was BEFORE this loss. A killing blow removes a soldier's
      // or elite's token before this event is dispatched, so its Crisis and species
      // are unreadable by then: "when a creature in Crisis loses HP" (Beyond the
      // Realms of Death) never heard a kill. See captureSubjectSnapshot.
      subjectSnapshot,
      // Damage, as opposed to HP paid as a cost or a scripted drop. Only the two damage
      // routes set it, so anything else reads as "not damage".
      isDamage: !!isDamage,
      // Which damage instance this loss belongs to: the action card when the caller
      // says so (its hit and its own riders), otherwise this event alone (a Burn tick,
      // a reaction's damage). See the target_action fire cap.
      damageInstance: damageInstance ?? eventId,
      subjectSpecies: String(actor.flags?.[FLAG_NS]?.species_override ?? actor.system?.props?.species ?? ""),
      // Who/what CAUSED the change (e.g. the attacker, for cause==damage) — for
      // reflect/leech-style reactions (Painful Lesson). NOT the source filter.
      causeActorUuid: source.actorUuid ?? null,
      causeTokenUuid: source.tokenUuid ?? null,
      // Tags of every AE whose damage-increase change was ACTUALLY APPLIED to
      // this hit (element-gated — see collectAppliedIncreaseTags). Backs the
      // generic AFFECTED_BY_<TAG> reaction identifier: "react when the damage
      // was amplified by a <tag> effect." Empty for tick/heal/unhexed lines.
      appliedEffectTags: Array.isArray(appliedEffectTags) ? appliedEffectTags : [],
      // The `skill_tags` of the skill/spell behind this change, so a resource
      // reaction can gate on SKILL_HAS_TAG_<X> like an action trigger does.
      // Sleep's wake row reads SKILL_HAS_TAG_DREAM: "dream" damage (Nightmare)
      // hurts without waking the sleeper. Read from the origin document when the
      // caller does not pass it.
      skillTags: skillTags != null ? String(skillTags) : skillTagsOfOrigin(originUuid),
      // A Chain action emits one ledger line per landed strike. A target's
      // repeat lines (`chainRepeat`) fire automatic reactions only
      // (dispatchReactionMenu).
      ...(chainStrike ? { chainStrike, chainStrikes: chainStrikes ?? null, chainRepeat: !!chainRepeat } : {}),
      // Caller-specific read-only context (additive, never read by the matcher).
      // grantApply passes { requested, preValue } so the Battle Grade tally can
      // tell overheal and "healed an ally in Crisis". See battle-grade/grade-tally.js.
      ...(extra && typeof extra === "object" ? extra : {}),
    },
  });
}

// `skill_tags` of the item a resource change came from, or "" when there is
// none. Sync (fromUuidSync) so the trigger push stays synchronous.
function skillTagsOfOrigin(originUuid) {
  if (!originUuid) return "";
  try {
    const doc = globalThis.fromUuidSync?.(String(originUuid));
    return String(doc?.system?.props?.skill_tags ?? "");
  } catch { return ""; }
}

// Collect the `system.tags` of every ACTIVE Active Effect on `actor` that
// contributed a positive `damage_taken_increased_<element>` change — i.e. the
// tagged effects whose bump was actually APPLIED to a hit of THIS element.
// Backs the generic AFFECTED_BY_<TAG> reaction identifier (skill-formulas.js).
//
// Element-gating falls out for free: an effect that writes no key for the dealt
// element contributes nothing, so it isn't collected. An Invoker Hex covering
// {bolt, fire} thus registers as "affected" on a fire hit but NOT on an ice hit,
// exactly matching RAW "if that damage was increased by … your hex invocations."
// Reads `appliedEffects` (Foundry's non-disabled, non-suppressed set) so it
// mirrors the same AEs that seeded the summed accumulator flag.
export function collectAppliedIncreaseTags(actor, element) {
  const el = String(element ?? "").toLowerCase().trim();
  if (!actor || !el) return [];
  const key = `flags.fabula-ultima-companion.damage_taken_increased_${el}`;
  const out = new Set();
  try {
    const effects = actor.appliedEffects ?? actor.effects ?? [];
    for (const eff of effects) {
      if (!eff || eff.disabled) continue;
      const changes = Array.isArray(eff.changes) ? eff.changes : [];
      if (!changes.some((c) => c?.key === key && Number(c?.value) > 0)) continue;
      const tags = eff.system?.tags;
      if (Array.isArray(tags)) {
        for (const t of tags) {
          const s = String(t ?? "").trim().toLowerCase();
          if (s) out.add(s);
        }
      }
    }
  } catch { /* non-fatal — no attribution rather than a thrown resolve */ }
  return [...out];
}

export async function firePassiveTriggers({ director, casterActor, trigger, payload, skipEvaluated }) {
  if (!casterActor || !trigger) return { fired: [] };

  // ── Outward observation hook ──────────────────────────────────────────────
  // Until now the director's triggers were dispatched ONLY to reaction rows, so
  // no other subsystem could observe combat events at all. This re-broadcasts
  // every trigger as a plain Foundry hook, additively: it changes no dispatch,
  // consumes no result, and cannot influence resolution.
  //
  // Deliberately fired BEFORE the token guard below. A reaction menu needs a
  // token to anchor to; an observer (the clock system's automation rows, a
  // logger, a stream overlay) does not, and dropping the event for a tokenless
  // actor would be a silent gap.
  //
  // Subscribers MUST treat the payload as read-only and MUST NOT assume they
  // run on one client — this fires on whichever client is running the director.
  // First consumer: clock-automation.js (see [[project_clock_system]]).
  try {
    Hooks.callAll("fu-director-trigger", { director, casterActor, trigger, payload });
  } catch (e) {
    warn(`fu-director-trigger hook threw for "${trigger}"`, e);
  }

  // Token resolution preference:
  //   1. Active canvas scene — the menu anchors to the token's pixel
  //      position via canvas.stage.toGlobal(); using a token on a
  //      different scene yields off-viewport menu placement (Vanish
  //      reaction menu rendered in the letterbox below the battle map).
  //   2. game.scenes walk — fallback for harness / cross-scene runs
  //      where the GM is viewing a scene that doesn't contain the actor.
  let casterToken = null;
  const activeScene = canvas?.scene ?? null;
  if (activeScene) {
    casterToken = activeScene.tokens?.contents?.find((t) => t.actor?.uuid === casterActor.uuid) ?? null;
  }
  if (!casterToken) {
    for (const scene of game.scenes?.contents ?? []) {
      const tok = scene.tokens?.contents?.find((t) => t.actor?.uuid === casterActor.uuid);
      if (tok) { casterToken = tok; break; }
    }
  }
  if (!casterToken) {
    log(`firePassiveTriggers[${trigger}]: no token for ${casterActor.name}, skipping`);
    return { fired: [] };
  }

  // Dynamic import preserves the existing cache-bust pattern this module
  // uses for cross-module hops.
  const mod = await import(hotUrl("./standalone-reactions.js"));
  const result = await mod.dispatchReactionMenu({
    director,
    reactor: casterActor,
    token: casterToken,
    trigger,
    payload,
    skipEvaluated,
    // Single-mode model: every non-off row for this trigger surfaces here.
    // `ask` rows render as clickable blades in the token reaction menu;
    // `on`/`force` auto-fire. (Previously `includeManual: false` excluded
    // manual rows, leaving "may"-on-post-resolve skills — Consume, Painful
    // Lesson, Life Transference — dormant.) See [[reaction-passive-mode-single-field]].
    // No scope/scene — post-resolve trigger events are not persistent
    // across actions. Each new event prompts fresh; firedSet stays empty.
  });
  return { fired: Array.isArray(result?.fired) ? result.fired : [] };
}

// Sweep AEs whose `directorAppliedBy.lifetimeMode === "round_end"` —
// removes them at the end of any round (the FSM's round_end transition
// calls this from director-boot / state-handlers). Independent of the
// applier-turn ticker; AEs marked with this lifetime live for at most
// the remainder of the round they were applied in.
//
// First consumer: Rampart's playtest-2025 mechanic ("RS to all + cannot
// suffer status effects until the end of the round"). The Rampart AE
// template stamps `flags.fabula-ultima-companion.lifetimeMode = "round_end"`
// and applyApplyAeEffect forwards it onto the cloned AE's
// `directorAppliedBy.lifetimeMode`.
//
// Returns `{ swept: <number>, names: [<aeName>] }` for logging.
//
// SCOPE: `game.actors` alone misses UNLINKED-token bearers — their AEs live on
// the token-synthetic actor, not the world actor (the Domination State
// "outlives the round" bug). Callers with a live combat pass the combatants'
// token actors via `extraActors`; both pools are swept, deduped by uuid.
//
// `cutRound: true` — a boss rule cut the round and carries round effects over
// (Boss Cycle carryRoundEffects): only AEs flagged `endsOnCutRound` are swept,
// the rest carry into the next round. See shared/round-end-sweep.js.
export async function tickDirectorAEsAtRoundEnd({ extraActors = [], cutRound = false } = {}) {
  const pool = new Map();   // actorUuid -> actor doc (world + token-synthetic)
  for (const a of game.actors ?? []) if (a?.uuid) pool.set(a.uuid, a);
  for (const a of extraActors) if (a?.uuid && !pool.has(a.uuid)) pool.set(a.uuid, a);
  const names = [];
  let swept = 0;
  await Promise.all(Array.from(pool.values()).map(async (actor) => {
    const ids = [];
    const keep = [];   // round_end AEs with round ends left (roundEndsLeft) — count down
    for (const eff of actor.effects ?? []) {
      if (!isRoundEndSwept(eff, { cutRound })) continue;
      const left = cutRound ? null : roundEndsLeftAfterSweep(eff);
      if (left != null) { keep.push({ _id: eff.id, [`flags.${FLAG_NS}.${ROUND_ENDS_LEFT_FLAG}`]: left }); continue; }
      ids.push(eff.id);
      names.push(eff.name);
    }
    if (keep.length) {
      try { await actor.updateEmbeddedDocuments("ActiveEffect", keep); }
      catch (e) { warn(`tickDirectorAEsAtRoundEnd: count-down failed for ${actor.uuid}`, e); }
    }
    if (!ids.length) return;
    try {
      await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
      swept += ids.length;
    } catch (e) { warn(`tickDirectorAEsAtRoundEnd: delete failed for ${actor.uuid}`, e); }
  }));
  return { swept, names };
}

// Tick down the `charges` counter on every AE in the world whose
// `directorAppliedBy.reactorActorUuid` matches the given applier. Called
// from TurnStart.onEnter when the applier's next turn begins
// (homebrew rule [[ae-default-3-turn-duration]]). AEs that reach 0 are
// deleted in batch per owning actor. AEs with NO charges counter are
// scene-long (the sweep ends them) and are skipped.
//
// Returns `{ ticked: <number>, expired: [<aeName>] }` for logging.
//
// `phase`: "start" (default, TURN_START) ticks every applier-keyed AE EXCEPT
// lifetimeMode "applier_turn_end"; "end" (TURN_END) ticks ONLY those. That mode
// is RAW "until the end of your next turn" (Tinkerer Alchemy's die-up buffs):
// charges 2 → the applier's current turn end → 1, their next turn end → gone.
export async function tickDirectorAEsForApplier(applierActorUuid, { phase = "start" } = {}) {
  if (!applierActorUuid) return { ticked: 0, expired: [] };
  const atEnd = phase === "end";
  const deleteByActor = new Map();    // actorUuid -> Set<aeId>
  const updateByActor = new Map();    // actorUuid -> [{_id, flags.fabula-ultima-companion.charges}]
  const expiredNames = [];
  let ticked = 0;
  for (const actor of collectDirectorAEBearers()) {
    for (const eff of actor.effects ?? []) {
      const stamp = eff.flags?.[FLAG_NS]?.directorAppliedBy;
      if (!stamp) continue;
      if (stamp.reactorActorUuid !== applierActorUuid) continue;
      const mode = String(stamp.lifetimeMode ?? "").trim().toLowerCase();
      // Bearer-keyed AEs belong to the bearer ticks, not this one — skip so
      // they're not double-counted.
      if (mode === "target_turn_end" || mode === "target_turn_start") continue;
      if ((mode === "applier_turn_end") !== atEnd) continue;
      // Modes that are not turn-ticked at all (charge pools, round-end, DoTs
      // spent on activation, and the once-per-X gates now authored as
      // persistent_counter) keep their charges until consumed or swept.
      if (UNTICKED_LIFETIME_MODES.has(mode)) continue;
      const upd = chargeTickFor(eff);
      if (!upd) continue;              // no counter → permanent for this scene
      ticked += 1;
      if (upd.__delete) {
        let set = deleteByActor.get(actor.uuid);
        if (!set) { set = new Set(); deleteByActor.set(actor.uuid, set); }
        set.add(eff.id);
        expiredNames.push(eff.name);
      } else {
        let arr = updateByActor.get(actor.uuid);
        if (!arr) { arr = []; updateByActor.set(actor.uuid, arr); }
        arr.push(upd);
      }
    }
  }
  // Batch by owning actor + parallel-await across actors.
  await Promise.all([
    ...Array.from(updateByActor.entries()).map(async ([actorUuid, updates]) => {
      try {
        const actor = await fromUuid(actorUuid);
        if (!actor) return;
        await actor.updateEmbeddedDocuments("ActiveEffect", updates);
      } catch (e) { warn(`tickDirectorAEsForApplier: update failed for ${actorUuid}`, e); }
    }),
    ...Array.from(deleteByActor.entries()).map(async ([actorUuid, ids]) => {
      try {
        const actor = await fromUuid(actorUuid);
        if (!actor) return;
        await actor.deleteEmbeddedDocuments("ActiveEffect", Array.from(ids));
      } catch (e) { warn(`tickDirectorAEsForApplier: delete failed for ${actorUuid}`, e); }
    }),
  ]);
  if (ticked) log(`tickDirectorAEsForApplier: ticked ${ticked} AE(s) for ${applierActorUuid}; expired ${expiredNames.length}: ${expiredNames.join(", ")}`);
  return { ticked, expired: expiredNames };
}

// Tick down the `charges` counter on every AE OWNED BY the given bearer whose
// lifetimeMode is "target_turn_end" — called from TURN_END for the actor whose
// turn just ended. This is the "lasts N of the AFFECTED creature's turns,
// decrement at the END of each of their turns" model used by the homebrew
// action-gating Advanced Debuffs (Frightened/Silence/Confused/Disarmed/Berserk).
// Distinct from tickDirectorAEsForApplier (applier-turn-START tick): here the
// counter is keyed to the BEARER (the AE's owning actor), not the applier, so a
// debuff lands and runs out on the victim's own turns regardless of who cast it.
// AEs reaching 0 are deleted. Returns `{ ticked, expired: [names] }`.
export async function tickDirectorAEsForBearerTurnEnd(bearerActorUuid) {
  if (!bearerActorUuid) return { ticked: 0, expired: [] };
  const actor = await fromUuid(bearerActorUuid).catch(() => null);
  if (!actor?.effects) return { ticked: 0, expired: [] };
  const updates = [];
  const deletes = [];
  const expiredNames = [];
  for (const eff of actor.effects) {
    const stamp = eff.flags?.[FLAG_NS]?.directorAppliedBy;
    if (!stamp) continue;
    if (stamp.lifetimeMode !== "target_turn_end") continue;
    // The charge IS the lifetime: tick it down at the END of each of the
    // bearer's turns and delete at 0, so the player watches 3 → 2 → 1 → gone.
    // Re-application (ae_duplicate_mode "replace") resets it to the template's
    // charges. A charge-less template (Confused/Disarmed) was seeded from its
    // duration at apply time, so it ticks here too — same one counter.
    const upd = chargeTickFor(eff);
    if (!upd) continue;
    if (upd.__delete) { deletes.push(eff.id); expiredNames.push(eff.name); }
    else updates.push(upd);
  }
  try {
    if (updates.length) await actor.updateEmbeddedDocuments("ActiveEffect", updates);
    if (deletes.length) await actor.deleteEmbeddedDocuments("ActiveEffect", deletes);
  } catch (e) { warn(`tickDirectorAEsForBearerTurnEnd: write failed for ${bearerActorUuid}`, e); }
  const ticked = updates.length + deletes.length;
  if (ticked) log(`tickDirectorAEsForBearerTurnEnd: ticked ${ticked} AE(s) on ${actor.name}; expired ${expiredNames.length}: ${expiredNames.join(", ")}`);
  return { ticked, expired: expiredNames };
}

// Bearer-turn-START twin of tickDirectorAEsForBearerTurnEnd. Ticks AEs OWNED BY
// the given bearer whose lifetimeMode is "target_turn_start" — called from
// TURN_START for the actor whose turn just began, BEFORE the turn_start reaction
// window dispatches. Placement matters: a mark that expires this turn must be
// gone before its own turn_start "transfer" prompt would appear (Searing Brand).
// The charge IS the lifetime (3 → 2 → 1 → gone); re-apply resets it. A template
// with no charges was seeded from its duration at apply time — same one counter.
// AEs reaching 0 are deleted. Returns `{ ticked, expired: [names] }`.
export async function tickDirectorAEsForBearerTurnStart(bearerActorUuid) {
  if (!bearerActorUuid) return { ticked: 0, expired: [] };
  const actor = await fromUuid(bearerActorUuid).catch(() => null);
  if (!actor?.effects) return { ticked: 0, expired: [] };
  const updates = [];
  const deletes = [];
  const expiredNames = [];
  for (const eff of actor.effects) {
    const stamp = eff.flags?.[FLAG_NS]?.directorAppliedBy;
    if (!stamp) continue;
    if (stamp.lifetimeMode !== "target_turn_start") continue;
    const upd = chargeTickFor(eff);
    if (!upd) continue;
    if (upd.__delete) { deletes.push(eff.id); expiredNames.push(eff.name); }
    else updates.push(upd);
  }
  try {
    if (updates.length) await actor.updateEmbeddedDocuments("ActiveEffect", updates);
    if (deletes.length) await actor.deleteEmbeddedDocuments("ActiveEffect", deletes);
  } catch (e) { warn(`tickDirectorAEsForBearerTurnStart: write failed for ${bearerActorUuid}`, e); }
  const ticked = updates.length + deletes.length;
  if (ticked) log(`tickDirectorAEsForBearerTurnStart: ticked ${ticked} AE(s) on ${actor.name}; expired ${expiredNames.length}: ${expiredNames.join(", ")}`);
  return { ticked, expired: expiredNames };
}

// Reap orphaned APPLIER-TIED AEs when their applier leaves the battle (defeated
// or removed from combat). The default lifetime mode decrements only at the
// START of the applier's turn (tickDirectorAEsForApplier) — so if the applier
// never gets another turn, the AE is stranded on the bearer until the conflict-
// end sweep. This reaps exactly that stuck set: director-applied AEs whose
// `directorAppliedBy.reactorActorUuid` is the departing actor AND that are
// applier-turn-tied (default mode: a charge counter + no explicit lifetimeMode).
//
// Deliberately NARROW — leaves alone everything that does NOT depend on the
// applier's turns, so they're never wrongly dropped when the applier dies:
//   - bearer-tied AEs (lifetimeMode "target_turn_end") — keyed to the victim;
//   - round-end / charge-governed / once-per-X gates (lifetimeMode
//     "round_end" / "on_activation" / "persistent_counter");
//   - counter-less AEs (no `charges` — scene-long until the sweep).
// Target-resident DoTs (Burn = charge/on_activation, etc.) are therefore NOT reaped.
//
// GM-authoritative (driven by the director, which is GM-only). Returns
// `{ reaped, names }`.
//
// Bearers = collectDirectorAEBearers() (world actors + UNLINKED token actors):
// most monsters are unlinked, so a sweep over game.actors alone never saw a
// debuff sitting on an enemy (12-05: King Gorger's "Element Gorge (Ice)" stayed
// on Asura after King Gorger fell). The applier matches by actor uuid OR token
// uuid (`applierTokenUuid`): an unlinked applier's stamp may carry its synthetic
// actor uuid while a caller only knows the token, or the reverse.
export async function reapApplierTiedAEs(applierActorUuid, { applierTokenUuid = null } = {}) {
  if (!applierActorUuid && !applierTokenUuid) return { reaped: 0, names: [] };
  const deleteByActor = new Map();   // actorUuid -> Set<aeId>
  const names = [];
  for (const actor of collectDirectorAEBearers()) {
    for (const eff of actor.effects ?? []) {
      const stamp = eff.flags?.[FLAG_NS]?.directorAppliedBy;
      if (!stamp) continue;
      const byActor = !!applierActorUuid && stamp.reactorActorUuid === applierActorUuid;
      const byToken = !!applierTokenUuid && stamp.reactorTokenUuid === applierTokenUuid;
      if (!byActor && !byToken) continue;
      if (eff.flags?.[FLAG_NS]?.charges == null) continue;  // no counter → not applier-tied
      if (eff.flags?.[FLAG_NS]?.directorPermanent === true) continue;
      // Applier-tied = the DEFAULT mode (applier-turn-start) and applier_turn_end
      // (Alchemy's "until the end of your next turn" — that turn never comes if
      // the applier left, so the AE would strand).
      if (stamp.lifetimeMode && stamp.lifetimeMode !== "applier_turn_end") continue;
      let set = deleteByActor.get(actor.uuid);
      if (!set) { set = new Set(); deleteByActor.set(actor.uuid, set); }
      set.add(eff.id);
      names.push(eff.name);
    }
  }
  await Promise.all(Array.from(deleteByActor.entries()).map(async ([actorUuid, ids]) => {
    try {
      const actor = await fromUuid(actorUuid);
      if (actor) await actor.deleteEmbeddedDocuments("ActiveEffect", Array.from(ids));
    } catch (e) { warn(`reapApplierTiedAEs: delete failed for ${actorUuid}`, e); }
  }));
  if (names.length) log(`reapApplierTiedAEs: applier ${applierActorUuid ?? applierTokenUuid} left battle → reaped ${names.length} stranded AE(s): ${names.join(", ")}`);
  return { reaped: names.length, names };
}

// ── Generic rider-AE linkage ─────────────────────────────────────────────
//
// A "rider" AE declares `flags.fabula-ultima-companion.riderOf = "<parent>"`
// (the parent AE's NAME or chargeKey). When the parent AE leaves the bearer —
// by ANY means: turn-tick expiry, early cleanse, manual removal — every rider
// of it on the SAME actor is removed too. This is the generic, declarative
// equivalent of the bespoke Guard Cover→riders linkage (grappled.js): author a
// rider purely by stamping `riderOf` on its template, no per-skill code.
//
// First consumer: Draconic Domination — the boss's domination effect rides the
// generic "Charmed" status (riderOf "Charmed"), so cleansing Charm also ends
// the domination, while the domination AE itself is NOT a debuff (won't be
// swept by generic debuff-removal).
//
// GM-authoritative + idempotent (guarded). The handler is cheap: it only scans
// the deleting AE's own bearer, and only when that bearer still carries a rider.
let _riderLinkageInstalled = false;
export function installRiderAeLinkage() {
  if (_riderLinkageInstalled) return;
  _riderLinkageInstalled = true;
  Hooks.on("deleteActiveEffect", (effect, _options, _userId) => {
    try {
      // Multi-GM dedupe: this hook installs on EVERY client at ready and fires
      // on BOTH GM clients. A plain isGM gate lets both GMs reap the same riders
      // → both call deleteEmbeddedDocuments (mostly a no-op via the re-existence
      // filter below, but redundant socket writes). Restrict to the single
      // primary GM, matching derived-status-reactor. Fail-open to isGM if the
      // helper isn't loaded.
      const primary = globalThis.FUCompanion?.isPrimaryGM;
      if (primary ? !primary() : !game.user?.isGM) return;   // primary GM owns AE cascades
      const actor = effect?.parent;
      if (!actor || actor.documentName !== "Actor") return;
      // Identify the departing AE by name + chargeKey (riders may key on either).
      const deadName   = String(effect?.name ?? "").trim().toLowerCase();
      const deadCharge = String(effect?.flags?.[FLAG_NS]?.chargeKey ?? "").trim().toLowerCase();
      if (!deadName && !deadCharge) return;
      const riderIds = [];
      for (const eff of (actor.effects ?? [])) {
        if (eff.id === effect.id) continue;          // skip the one being removed
        const rof = String(eff?.flags?.[FLAG_NS]?.riderOf ?? "").trim().toLowerCase();
        if (!rof) continue;
        if (rof === deadName || (deadCharge && rof === deadCharge)) riderIds.push(eff.id);
      }
      if (!riderIds.length) return;
      // Re-check existence at delete time (a bulk sweep may already be removing them).
      const live = riderIds.filter((id) => actor.effects.get(id));
      if (!live.length) return;
      actor.deleteEmbeddedDocuments("ActiveEffect", live)
        .then(() => log(`rider-linkage: "${effect.name}" removed → reaped ${live.length} rider(s) on ${actor.name}`))
        .catch((e) => warn(`rider-linkage: rider delete failed on ${actor.name}`, e));
    } catch (e) {
      warn("rider-linkage: hook threw", e);
    }
  });
  log("rider-linkage: deleteActiveEffect cascade installed");
}

// ── Generic on-remove follow-up ──────────────────────────────────────────
//
// An AE that declares `flags.fabula-ultima-companion.onRemoveApply = "<ref>"`
// applies that AE template to its OWN bearer when it leaves — by ANY in-battle
// means: turn-tick expiry, Cleanse / Dispel / strip rows, a remove_ae row,
// manual deletion. The follow-up goes through the normal apply_ae handler, so
// it gets the template's lifetime/charges and the usual status triggers. `<ref>`
// is anything apply_ae's `ae_template_ref` accepts (a full AE UUID is safest).
//
// First consumer: Crystal Powder — "Crystal High" (+2 stages to every
// attribute) leaves "Crystal Withdraw" (−2 stages) behind when it ends.
//
// Fires ONLY while a battle is running, and never for the bulk clean-ups that
// are not "losing the status": the battle-end sweep, a rewind restore and the
// on-KO cleanse pass `{ fuNoFollowup: true }` in their delete options, and a
// bearer at 0 HP is skipped as a second guard. Out of battle (Rest, camp,
// scene tools) nothing fires.
let _onRemoveFollowupInstalled = false;
export function installOnRemoveFollowup() {
  if (_onRemoveFollowupInstalled) return;
  _onRemoveFollowupInstalled = true;
  Hooks.on("deleteActiveEffect", (effect, options, _userId) => {
    try {
      const ref = String(effect?.flags?.[FLAG_NS]?.onRemoveApply ?? "").trim();
      if (!ref) return;
      const primary = globalThis.FUCompanion?.isPrimaryGM;
      if (primary ? !primary() : !game.user?.isGM) return;   // one GM acts
      if (options?.fuNoFollowup) return;
      const actor = effect?.parent;
      if (!actor || actor.documentName !== "Actor") return;
      const director = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
      if (!director?.dCombat) {
        log(`on-remove follow-up: "${effect.name}" left ${actor.name} outside battle — no follow-up`);
        return;
      }
      const hp = Number(actor.system?.props?.current_hp);
      if (Number.isFinite(hp) && hp <= 0) return;
      const tokenDoc = actor.token
        ?? actor.getActiveTokens?.(false, true)?.[0]
        ?? null;
      if (!tokenDoc) {
        warn(`on-remove follow-up: no token for ${actor.name}; "${ref}" not applied`);
        return;
      }
      const row = {
        effect_label: "on_remove_followup",
        effect_kind: "apply_ae",
        ae_template_ref: ref,
        ae_duplicate_mode: "replace",
        target_ref: "self",
      };
      const ctx = {
        reactorActor: actor,
        reactorToken: tokenDoc,
        director,
        dCombat: director.dCombat,
        skill: null,
      };
      applyEffectRow(row, ctx)
        .then((res) => log(`on-remove follow-up: "${effect.name}" left ${actor.name} → ${res?.ok ? "applied" : "FAILED"} "${ref}"${res?.reason ? ` (${res.reason})` : ""}`))
        .catch((e) => warn(`on-remove follow-up: apply threw for ${actor.name}`, e));
    } catch (e) {
      warn("on-remove follow-up: hook threw", e);
    }
  });
  log("on-remove follow-up: deleteActiveEffect hook installed");
}

// Apply an effect by its `effect_label`. Looks up the row in the
// skill's effect_table and dispatches to the right handler.
// Returns `{ ok, kind, applied, reason?, abort?, skipBody? }`.
export async function applyEffectByLabel(effectLabel, ctx) {
  if (!effectLabel) return { ok: false, reason: "no-label" };
  const row = findEffectRow(ctx, effectLabel);
  if (!row) {
    warn(`skill-effects: effect_label "${effectLabel}" not found`);
    return { ok: false, reason: "no-row" };
  }
  return applyEffectRow(row, ctx);
}

// ── Effect-kind registry — SINGLE SOURCE OF TRUTH ────────────────────────────
// One map drives BOTH the runtime dispatch (applyEffectRow) AND the CSB template
// `effect_kind` dropdown (the `effect-kind-template-options` boot migration
// imports SUPPORTED_EFFECT_KINDS + EFFECT_KIND_LABELS and ensures every key is a
// template option). This kills the recurring class of bug where a new effect_kind
// works in data/harness but CSB STRIPS it the moment a human opens the sheet
// (select values absent from the option list are silently dropped → effect_kind
// "" → falls back to "grant" → "unknown resource"). Add a new kind in ONE place
// (here) and both the engine + the dropdown stay in sync. See
// [[feedback_csb_template_gating]] + [[feedback_effect_kind_check_all_passive_modes]].
//
// ── adjust_charges ───────────────────────────────────────────────────────
//
// Charge arithmetic on a TARGET's named charge-AE — the charge-side twin of
// adjust_damage. For each resolved target, read the current total charges on
// AEs named `charge_ae_name`, apply `charge_operation` (add/subtract/multiply/
// set/cap/floor) with `charge_amount` (number or per-target formula), clamp ≥0
// (+ optional `charge_max`), then write the result back — consolidating into one
// AE (deletes the rest). No-op if the target has no such AE (can't multiply a
// nonexistent stack). Used by Enkindle ("double the target's Burn": Burn ×2).
// ── adjust_cost, previewed at COMPUTE ─────────────────────────────────────
//
// A skill that captures a value BEFORE its card is built (a `pre_activate`
// prompt_number — Bimagus's "spend 20–50 MP") already knows what its own
// `adjust_cost` rows will come to. Evaluating them here lets the card print the
// real price instead of the printed floor, and lets §1 debit it in ONE go.
//
// Safe to double-run: the deltas are composed through skill-cost.composeCostDelta
// with this skill's name + the row's effect_label, and the RESOLVE-time handler
// composes with the SAME pair — so the chain step dedups against this preview
// rather than billing again. Anything missed here still lands at RESOLVE and is
// reconciled by the settlement pass; the preview is an optimisation for the
// DISPLAY, never the source of truth.
//
// Deliberately conservative — only rows that are certain now:
//   - `chain_steps` only. A `menu_option_refs` / `confirm_button_refs` branch is
//     a choice not yet made; pre-billing an unpicked branch would overcharge.
//   - rows with a `condition_formula` are SKIPPED. A gate can read true now and
//     false at RESOLVE (or the reverse), and a preview that guessed wrong would
//     be locked in by its own dedup.
export async function precomposeChainCostAdjustments({ skill, effectTable, startLabel, actor, chainVars, round = 0, isFreeCast = false }) {
  const start = String(startLabel ?? "").trim();
  if (!effectTable || !start) return null;
  const byLabel = new Map();
  for (const r of Object.values(effectTable)) {
    if (!r || r.$deleted) continue;
    const l = String(r.effect_label ?? "").trim();
    if (l) byLabel.set(l, r);
  }
  const seen = new Set();
  const reachable = [];
  const walk = (lbl) => {
    if (!lbl || seen.has(lbl)) return;
    seen.add(lbl);
    const r = byLabel.get(lbl);
    if (!r) return;
    reachable.push(r);
    for (const n of parseEffectRefList(r.chain_steps)) walk(n);
  };
  walk(start);

  const rows = reachable.filter((r) =>
    String(r.effect_kind ?? "").trim().toLowerCase() === "adjust_cost"
    && !String(r.condition_formula ?? "").trim());
  if (!rows.length) return null;

  const { readAdjustment, buildSkillResolver, evaluateFormula } = await getSkillFormulas();
  const { composeCostDelta } = await import("./skill-cost.js");
  const resolver = buildSkillResolver({
    actor, skill, round,
    payload: { _chainVars: { ...(chainVars ?? {}) } },
  });
  const source = skill?.name ?? "chain";
  let override = null;
  for (const row of rows) {
    const { op, amountFormula } = readAdjustment(row, "cost");
    let delta = 0;
    try { delta = Number(evaluateFormula(amountFormula, resolver, 0)) || 0; } catch { delta = 0; }
    if (op === "subtract") delta = -Math.abs(delta);
    if (!delta) continue;
    override = composeCostDelta(override, {
      resource: String(row.cost_resource ?? "mp").trim().toLowerCase(),
      delta, source, label: String(row.effect_label ?? "").trim() || null,
      // The card must preview what RESOLVE will actually compose, and RESOLVE
      // drops discounts on a free cast — previewing one here would print a
      // price the debit never matches.
      isFreeCast,
    });
  }
  return override;
}

// ── adjust_cost (resolve-time chain path) ─────────────────────────────────
//
// The chain-step twin of card-mutations.applyAdjustCostMutation. Same fields,
// same signed-delta semantics, same composer — the only difference is WHEN it
// runs, and resolveAction's settlement pass absorbs that difference so the
// author never has to care.
//
// Because it runs inside the chain, its amount formula can read chain-local
// vars: `cost_amount: "VAR_BIMAGUS - 20"` resolves against the value a
// `prompt_number` step captured earlier in the same chain. That is the whole
// reason to author one here rather than on a reaction.
//
// Fields: cost_resource (default mp), cost_operation (add|subtract),
//         cost_amount (formula), condition_formula (optional extra gate).
async function applyAdjustCostEffect(row, ctx) {
  const { readAdjustment, buildSkillResolver, evaluateFormula } = await getSkillFormulas();
  const { op, amountFormula } = readAdjustment(row, "cost");
  const resource = String(row.cost_resource ?? "mp").trim().toLowerCase();
  const resolver = buildSkillResolver({
    actor: ctx.reactorActor ?? null,
    payload: ctx.payload,
    skill: ctx.skill,
    round: ctx.dCombat?.round ?? 0,
  });
  const cond = String(row.condition_formula ?? "").trim();
  if (cond) {
    let pass = 0;
    try { pass = Number(evaluateFormula(cond, resolver, 0)) || 0; } catch { pass = 0; }
    if (!pass) return { ok: true, kind: "adjust_cost", applied: [], skipped: true, reason: "condition-false" };
  }
  let delta = 0;
  try { delta = Number(evaluateFormula(amountFormula, resolver, 0)) || 0; } catch { delta = 0; }
  if (op === "multiply") {
    const { composeCostFactor } = await import("./skill-cost.js");
    ctx.costOverride = composeCostFactor(ctx.costOverride ?? null, {
      resource, factor: delta, source: ctx.skill?.name ?? "chain", label: String(row.effect_label ?? "").trim() || null,
      isFreeCast: ctx.payload?.actionIsFreeCast === true,
    });
    return { ok: true, kind: "adjust_cost", applied: [{ resource, factor: delta }], reason: "composed-into-cost-override" };
  }
  if (op === "subtract") delta = -Math.abs(delta);
  else if (op !== "add") warn(`skill-effects.adjust_cost: unsupported cost_operation "${op}" on "${row.effect_label}" — treating as add`);
  if (delta === 0) return { ok: true, kind: "adjust_cost", applied: [], reason: "zero-delta" };

  const { composeCostDelta } = await import("./skill-cost.js");
  const source = ctx.skill?.name ?? "chain";
  const label = String(row.effect_label ?? "").trim() || null;
  // Seed the map when the action had no override at all, and thread it back onto
  // ctx so both the settlement pass AND in-chain consume_resource discounting see
  // the same object.
  ctx.costOverride = composeCostDelta(ctx.costOverride ?? null, {
    resource, delta, source, label,
    // Free cast -> the composer drops a discount (it would only shrink the
    // effective cost a granting budget reads) but keeps a surcharge.
    isFreeCast: ctx.payload?.actionIsFreeCast === true,
  });
  return { ok: true, kind: "adjust_cost", applied: [{ resource, delta }], reason: "composed-into-cost-override" };
}

async function applyAdjustChargesEffect(row, ctx) {
  const aeName = String(row.charge_ae_name ?? "").trim();
  if (!aeName) {
    warn(`skill-effects.adjust_charges: missing charge_ae_name on "${row.effect_label}"`);
    return { ok: false, kind: "adjust_charges", reason: "no-ae-name" };
  }
  const op = String(row.charge_operation ?? "set").trim().toLowerCase();
  if (!DAMAGE_OPS.has(op)) {
    warn(`skill-effects.adjust_charges: bad charge_operation "${op}" on "${row.effect_label}"`);
    return { ok: false, kind: "adjust_charges", reason: "bad-op" };
  }
  const targetResult = await resolveTargetRef(row.target_ref, ctx);
  // on_empty "skip" (as apply_ae): an empty list is a legitimate answer for a branch that only applies to SOME
  // targets (Reaper's Scythe: countdown −1 on the already-Doomed ones), so it must not stop the chain.
  if (targetResult.ok && !targetResult.tokens?.length && String(row.on_empty ?? "").trim().toLowerCase() === "skip") {
    return { ok: true, kind: "adjust_charges", applied: [], reason: "no-targets" };
  }
  if (!targetResult.ok || !targetResult.tokens?.length) {
    return { ok: false, kind: "adjust_charges", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  }
  const needle = aeName.toLowerCase();
  const maxRaw = String(row.charge_max ?? "").trim();
  const capN = maxRaw === "" ? null : (Number.isFinite(Number(maxRaw)) ? Number(maxRaw) : null);
  const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();

  const applied = [];
  for (const token of targetResult.tokens) {
    const actor = token.actor;
    if (!actor) continue;
    const matches = Array.from(actor.effects ?? []).filter(
      (e) => !e.disabled && String(e?.name ?? "").trim().toLowerCase() === needle
    );
    if (!matches.length) {
      log(`skill-effects.adjust_charges: ${actor.name} has no "${aeName}" — skipping`);
      continue;
    }
    const current = matches.reduce((s, e) => s + (Number(e.flags?.[FLAG_NS]?.charges ?? 0) || 0), 0);
    // Per-target resolver so the amount formula can read the target's own state.
    const resolver = buildSkillResolver({ actor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    const amount = Number(evaluateFormula(String(row.charge_amount ?? "0"), resolver, 0)) || 0;
    let next = Math.max(0, Math.floor(applyDamageOp(current, op, amount)));
    if (capN != null) next = Math.min(next, capN);
    try {
      // A "persistent counter" AE (a clock / points pool — Grave, Adoration,
      // Fatigue, Instability — marked lifetimeMode "persistent_counter") treats 0
      // as a valid resting state and is CLAMPED to 0 instead of deleted, matching
      // skill-charges consume()/set(). Ordinary charge-AEs (gates / stacks) still
      // delete at 0 so the next refresh re-grants a fresh one.
      const primary = matches[0];
      const keepPool = matches.some((e) => isPersistentCounter(e));
      if (next <= 0 && !keepPool) {
        await actor.deleteEmbeddedDocuments("ActiveEffect", matches.map((e) => e.id).filter(Boolean));
      } else {
        const upd = { [`flags.${FLAG_NS}.charges`]: Math.max(0, next) };
        // Keep the visible statuscounter badge in sync with the pool (author
        // opted in via statuscounter.visible === true; hidden charge-AEs untouched).
        if (primary.flags?.statuscounter?.visible === true) upd["flags.statuscounter.value"] = Math.max(0, next);
        await primary.update(upd);
        if (matches.length > 1) {
          await actor.deleteEmbeddedDocuments("ActiveEffect", matches.slice(1).map((e) => e.id).filter(Boolean));
        }
      }
      applied.push({ actorUuid: actor.uuid, aeName, op, from: current, to: next });
      log(`skill-effects.adjust_charges: ${actor.name} "${aeName}" ${op} ${amount}: ${current} → ${next}`);
    } catch (e) {
      warn(`skill-effects.adjust_charges: write failed on ${actor.name}`, e);
    }
  }
  return { ok: true, kind: "adjust_charges", applied };
}

// Owner-routed amount picker. Same contract as promptMenuList: when the ctx
// carries a `remotePrompt` (the acting/reacting actor has an online player
// owner) the wheel opens on THEIR client with the GM racing an identical local
// copy; otherwise it renders GM-local as before. Without this, a player casting
// a "choose how much" skill never saw the prompt — the GM picked the amount on
// their behalf. See remote-pick.js.
async function promptNumberRouted(numberArgs, ctx) {
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
    return await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId,
      combatId: ctx.remotePrompt.combatId ?? null, kind: REMOTE_PICK_KINDS.NUMBER,
      onTimeoutValue: null, spec: numberArgs,
    });
  }
  return await promptNumberDialog(numberArgs);
}

// ── prompt_number ─────────────────────────────────────────────────────────
//
// Interactive amount picker. Opens a number-input Dialog (min..max), clamps the
// entry, and stashes it as a chain-local variable on `ctx.payload._chainVars`
// under `prompt_var`, where later rows read it via the VAR_<NAME> formula
// identifier (e.g. Blazing Tether's two adjust_charges move VAR_MOVE_AMOUNT Burn
// stacks from giver to receiver). Generic: any "choose how much" skill.
//
// Presents a horizontal, scrollable strip of stepped options (min, min+step, …,
// up to max) — the player clicks one (double-click = pick + confirm). Cataclysm:
// min 10 / step 10 → 10, 20, 30 …
//
// Fields:
//   prompt_var      — variable name to store under (e.g. "move_amount").
//   prompt_label    — dialog prompt text.
//   prompt_min      — formula/number, default 0.
//   prompt_max      — formula/number, default unbounded. Evaluated against
//                     prompt_max_ref's first token's actor if set, else caster.
//   prompt_max_ref  — optional target ref whose actor the formulas read (so
//                     prompt_max "AE_CHARGES_BURN" reads the GIVER's Burn).
//   prompt_default  — formula/number for the starting selection (default max).
//   prompt_step     — formula/number, the increment between options (default 1).
//
// Harness: inject via ctx.harnessNumbers[prompt_var] to skip the dialog so the
// deterministic downstream rows are sim-verifiable. Passive auto-fire / no DOM
// → falls back to the (clamped) default with no UI.
async function applyPromptNumberEffect(row, ctx) {
  const varName = String(row.prompt_var ?? "").trim().toLowerCase();
  if (!varName) {
    warn(`skill-effects.prompt_number: missing prompt_var on "${row.effect_label}"`);
    return { ok: false, kind: "prompt_number", reason: "no-var" };
  }
  // Idempotent: if this amount was already captured in the SAME payload (a
  // reaction's apply-click preview via previewReactionMenu, then replayed at
  // RESOLVE), reuse it instead of popping the dialog a second time. Mirrors
  // prompt_element's pre-captured short-circuit.
  const already = ctx?.payload?._chainVars?.[varName];
  if (already != null && Number.isFinite(Number(already))) {
    log(`skill-effects.prompt_number: ${varName} already captured = ${already}; skipping prompt`);
    return { ok: true, kind: "prompt_number", value: Number(already) };
  }
  const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();

  // Actor the min/max/default formulas read from (prompt_max_ref or the caster).
  let formulaActor = ctx.reactorActor ?? null;
  if (row.prompt_max_ref) {
    const r = await resolveTargetRef(String(row.prompt_max_ref), ctx);
    const tok = r?.tokens?.[0];
    if (tok?.actor) formulaActor = tok.actor;
  }
  const resolver = buildSkillResolver({ actor: formulaActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
  const minV = Math.floor(Number(evaluateFormula(String(row.prompt_min ?? "0"), resolver, 0)) || 0);
  const maxRaw = String(row.prompt_max ?? "").trim();
  let maxV = maxRaw ? Math.floor(Number(evaluateFormula(maxRaw, resolver, 0)) || 0) : 1e9;
  if (maxV < minV) maxV = minV;
  // Increment between selectable options (Cataclysm: 10 → 10,20,30,…). Default 1.
  const stepV = Math.max(1, Math.floor(Number(evaluateFormula(String(row.prompt_step ?? "1"), resolver, 1)) || 1));
  // Largest value on the min+step grid that doesn't exceed maxV — the options run
  // minV, minV+step, …, maxOption. `snap` rounds any value onto that grid.
  const maxOption = minV + Math.floor((maxV - minV) / stepV) * stepV;
  const snap = (n) => {
    const c = Math.floor(Number(n) || 0);
    if (c <= minV) return minV;
    if (c >= maxOption) return maxOption;
    return minV + Math.round((c - minV) / stepV) * stepV;
  };
  const defRaw = String(row.prompt_default ?? "").trim();
  let defV = snap(defRaw ? (Number(evaluateFormula(defRaw, resolver, maxOption)) || 0) : maxOption);

  let value = defV;
  const injected = ctx?.harnessNumbers?.[varName];
  // Only when the AUTHORED min and max are the same expression — never when a
  // resource-capped max (Bimagus "min(50, CUR_MP)") merely evaluated at or below
  // the min: those must keep their dialog / refusal path.
  const minRaw = String(row.prompt_min ?? "").trim();
  if (minRaw && minRaw === maxRaw) {
    // A one-value range needs no question: store it silently. This is how a row
    // COPIES a computed value into a var (Alchemy: "Die 2 → target" stores
    // VAR_ALC_2 into alc_t via prompt_min = prompt_max = "VAR_ALC_2").
    value = minV;
  } else if (injected != null && Number.isFinite(Number(injected))) {
    value = snap(injected);
  } else if (noHumanToAsk(ctx)) {
    // Auto-fire / sim / headless — take the default, no UI. A sim reaches this
    // only when the skill is DECLARED as an action (Marigold's Blazing Tether,
    // which sits in her action_pattern_table); the reaction path already lands on
    // `isPassive`. `prompt_default` defaults to the max option, so the sim spends
    // the whole allowance — the same choice the auto-fire path makes.
    value = defV;
    if (SimMode.active && !ctx.isPassive) {
      SimMode.note("prompt", `${ctx.skill?.name ?? "skill"}: ${varName} = ${defV} (default — no picker in a sim)`);
    }
  } else {
    const entered = await promptNumberRouted({
      label: String(row.prompt_label ?? "Enter a number"),
      min: minV, max: maxOption, step: stepV, def: defV, title: ctx.skill?.name ?? "Choose Amount",
    }, ctx);
    // Cancel / close / Escape (null) is an ABORT, NOT a min pick — don't capture a
    // value, and clear any stale one so a re-open re-prompts. The caller
    // (previewReactionMenu) turns abort into a reverted reaction pill.
    if (entered == null) {
      if (ctx.payload?._chainVars) delete ctx.payload._chainVars[varName];
      log(`skill-effects.prompt_number: "${row.effect_label}" cancelled by user`);
      return { ok: true, kind: "prompt_number", applied: [], reason: "cancelled", abort: true };
    }
    value = snap(entered);
  }

  if (!ctx.payload) ctx.payload = {};
  if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
  ctx.payload._chainVars[varName] = value;
  log(`skill-effects.prompt_number: ${varName} = ${value} (range ${minV}..${maxOption} step ${stepV})`);
  return { ok: true, kind: "prompt_number", value };
}

// ── roll_dice ──────────────────────────────────────────────────────────────
//
// Roll <dice_count> dice of size <dice_faces> and stash the summed total as a
// chain-local variable under `prompt_var`, read later via the VAR_<NAME> formula
// identifier — the auto-rolling counterpart to prompt_number (no dialog). Rolls
// through the shared ONI.Dice.roll primitive (check-requester/cr-api.js) so
// every random roll in the system goes through ONE code path; falls back to a
// local Roll if the Check Requester base hasn't installed yet.
//
// Fields:
//   dice_count  — number of dice (number or formula). Default 1.
//   dice_faces  — die size, e.g. 6 → d6 (number or formula). Default 6.
//   prompt_var  — variable name to store the total under (shared with prompt_*).
//
// Idempotent: a value already captured under the same var in this payload is
// reused (COMPUTE→RESOLVE replays don't re-roll). Harness: inject via
// ctx.harnessNumbers[prompt_var] to force a deterministic total.
async function applyRollDiceEffect(row, ctx) {
  const varName = String(row.prompt_var ?? "").trim().toLowerCase();
  if (!varName) {
    warn(`skill-effects.roll_dice: missing prompt_var on "${row.effect_label}"`);
    return { ok: false, kind: "roll_dice", reason: "no-var" };
  }
  if (!ctx.payload) ctx.payload = {};
  if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
  const already = ctx.payload._chainVars[varName];
  if (already != null && Number.isFinite(Number(already))) {
    log(`skill-effects.roll_dice: ${varName} already captured = ${already}; skipping roll`);
    return { ok: true, kind: "roll_dice", value: Number(already) };
  }
  // Each face is ALSO stored as <var>_<i> (1-based) so a row can read single dice
  // (Alchemy assigns one d20 to target and one to effect). Additive: the sum var
  // is unchanged. Harness: inject faces as harnessNumbers["<var>_1"], "<var>_2" …
  // (their sum becomes <var>), or the sum alone as harnessNumbers[<var>].
  const storeFaces = (faces) => {
    faces.forEach((f, i) => { ctx.payload._chainVars[`${varName}_${i + 1}`] = Math.floor(Number(f) || 0); });
  };
  const injectedFaces = [];
  for (let i = 1; i <= 100; i++) {
    const f = ctx?.harnessNumbers?.[`${varName}_${i}`];
    if (f == null || !Number.isFinite(Number(f))) break;
    injectedFaces.push(Math.floor(Number(f)));
  }
  if (injectedFaces.length) {
    const v = injectedFaces.reduce((a, b) => a + b, 0);
    ctx.payload._chainVars[varName] = v;
    storeFaces(injectedFaces);
    log(`skill-effects.roll_dice: ${varName} = ${v} (harness-injected faces [${injectedFaces.join(", ")}])`);
    return { ok: true, kind: "roll_dice", value: v, rolls: injectedFaces };
  }
  const injected = ctx?.harnessNumbers?.[varName];
  if (injected != null && Number.isFinite(Number(injected))) {
    const v = Math.floor(Number(injected));
    ctx.payload._chainVars[varName] = v;
    log(`skill-effects.roll_dice: ${varName} = ${v} (harness-injected)`);
    return { ok: true, kind: "roll_dice", value: v };
  }
  const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
  const resolver = buildSkillResolver({ actor: ctx.reactorActor ?? null, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
  const count = Math.max(1, Math.min(100, Math.floor(Number(evaluateFormula(String(row.dice_count ?? "1"), resolver, 1)) || 1)));
  const faces = Math.max(1, Math.min(1000, Math.floor(Number(evaluateFormula(String(row.dice_faces ?? "6"), resolver, 6)) || 6)));

  // Interactive mode — route the roll to the reactor's OWNER via the Check
  // Requester's cost-roll UI (player clicks to roll, Request Check-style). Only
  // in live play on the GM client with a DOM; the harness (harnessNumbers set)
  // and headless paths fall through to the silent auto-roll below.
  const interactive = row.roll_interactive === true || String(row.roll_interactive ?? "").trim().toLowerCase() === "true";
  const canInteractive = interactive
    && ctx.harnessNumbers == null
    && !globalThis.__FU_SUPPRESS_INTERACTIVE_ROLL
    && typeof document !== "undefined"
    && !!globalThis.game?.user?.isGM
    && typeof globalThis.ONI?.CheckRequester?.rollCost === "function";
  if (canInteractive) {
    const actorUuid = ctx.reactorActor?.uuid ?? null;
    if (actorUuid) {
      try {
        const r = await globalThis.ONI.CheckRequester.rollCost({
          actorUuid, faces, count,
          label: String(row.roll_label ?? "").trim() || (ctx.skill?.name ?? "Cost"),
          title: ctx.skill?.name ?? "Cost Roll",
        });
        const t = Math.floor(Number(r?.total) || 0);
        ctx.payload._chainVars[varName] = t;
        if (Array.isArray(r?.rolls)) storeFaces(r.rolls);
        log(`skill-effects.roll_dice: ${varName} = ${t} (interactive ${count}d${faces})`);
        return { ok: true, kind: "roll_dice", value: t, rolls: Array.isArray(r?.rolls) ? r.rolls : [] };
      } catch (e) {
        warn(`skill-effects.roll_dice: interactive roll failed — falling back to auto`, e);
      }
    }
  }

  let total = 0;
  let rolls = [];
  try {
    const roller = globalThis.ONI?.Dice?.roll;
    if (typeof roller === "function") {
      const r = await roller(count, faces);
      total = Math.floor(Number(r?.total) || 0);
      rolls = Array.isArray(r?.rolls) ? r.rolls : [];
    } else {
      const roll = new Roll(`${count}d${faces}`);
      await roll.evaluate();
      total = Math.floor(Number(roll.total) || 0);
      rolls = (roll.dice?.[0]?.results ?? []).map((x) => Number(x.result) || 0);
    }
  } catch (e) {
    warn(`skill-effects.roll_dice: roll failed for "${row.effect_label}"`, e);
    return { ok: false, kind: "roll_dice", reason: "roll-failed" };
  }
  ctx.payload._chainVars[varName] = total;
  storeFaces(rolls);
  log(`skill-effects.roll_dice: ${varName} = ${total} (${count}d${faces} → [${rolls.join(", ")}])`);
  return { ok: true, kind: "roll_dice", value: total, rolls };
}

// ── prompt_element ─────────────────────────────────────────────────────────
// Pop a damage-type picker and stash the chosen element STRING as a chain-local
// variable on ctx.payload._chainVars[prompt_var]. A later row reads it back via
// the VAR_<NAME> reference — e.g. `deal_damage` with `damage_element:
// "VAR_ELEMENT"`, so ONE deal_damage deals whatever type the player picked
// instead of one hard-coded row per element. The string counterpart to
// prompt_number; generic for any "choose a damage type, then apply it" skill
// (Meteor Shower; later the Infusion line's damage-type override).
//
// Fields:
//   prompt_var       — variable name to store under (e.g. "element").
//   element_options  — optional `|`/`,`/newline-separated element id list; default
//                      the 9 FU types. Labels are auto-capitalized in the picker.
//   menu_title       — picker title (falls back to prompt_label / a default).
// Reuses selectMenuPicks (the open_action_menu picker), so harness picks
// (ctx.harnessPicks / picks:[...] by label), passive auto-pick, and the parchment
// UI all come for free. Cancel → abort (chain stops before any cost/damage).
const DEFAULT_DAMAGE_ELEMENTS = ["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];
async function applyPromptElementEffect(row, ctx) {
  const varName = String(row.prompt_var ?? "").trim().toLowerCase();
  if (!varName) {
    warn(`skill-effects.prompt_element: missing prompt_var on "${row.effect_label}"`);
    return { ok: false, kind: "prompt_element", reason: "no-var" };
  }
  // Already captured (pre_activate ran the pick before the card; the value was
  // rehydrated onto _chainVars at RESOLVE) → use it, don't re-prompt.
  const pre = ctx?.payload?._chainVars?.[varName];
  if (typeof pre === "string" && pre.trim() !== "") {
    log(`skill-effects.prompt_element: ${varName} already captured = ${pre}; skipping prompt`);
    return { ok: true, kind: "prompt_element", value: pre };
  }
  const raw = String(row.element_options ?? "").trim();
  const elements = raw
    ? raw.split(/[|,\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_DAMAGE_ELEMENTS.slice();
  if (!elements.length) {
    warn(`skill-effects.prompt_element: no element options on "${row.effect_label}"`);
    return { ok: false, kind: "prompt_element", reason: "no-options" };
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const options = elements.map((e) => ({ label: cap(e) }));
  // Build a picker row: reuse the option-menu title + passive auto-pick knob so a
  // passive/headless reuse never hangs (interactive Active casts still prompt).
  const pickRow = {
    ...row,
    menu_title: row.menu_title ?? row.prompt_label ?? "Choose a damage type",
    skip_when_passive: true,
  };
  const { chosenIndices, cancelled } = await selectMenuPicks(pickRow, ctx, options);
  if (cancelled) {
    log(`skill-effects.prompt_element: "${row.effect_label}" cancelled by user`);
    return { ok: true, kind: "prompt_element", applied: [], reason: "cancelled", abort: true };
  }
  const idx = chosenIndices?.[0] ?? 0;
  const chosen = elements[idx] ?? elements[0];
  if (!ctx.payload) ctx.payload = {};
  if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
  ctx.payload._chainVars[varName] = chosen;
  log(`skill-effects.prompt_element: ${varName} = ${chosen}`);
  return { ok: true, kind: "prompt_element", value: chosen };
}

// Re-export so importers that reached for the amount selector through
// skill-effects keep working after the move to number-picker.js.
export { promptNumberDialog };

// ── confirm — N-button decision dialog (gate or branch) ──────────────────
// A reusable confirmation/decision step rendered as a parchment overlay
// (matching the shared list-picker UI family). Modes:
//   GATE   (no confirm_button_refs): [OK][Cancel]. OK → chain continues;
//          Cancel / dismiss → { abort: true } (the chain stops, so a later
//          consume_resource never fires — order cost AFTER this gate).
//   BRANCH (confirm_button_refs set): one button per ref (any number) + a
//          Cancel button. Clicking dispatches that ref's effect, then stops
//          the parent chain (the branch IS the outcome).
// Buttons are uniform width and accept a named style: default | danger |
// primary | warning | success. Player-facing — in a passive/headless ctx it
// auto-proceeds (gate) / auto-runs the first ref (branch), never blocking.
const FUD_CONFIRM_STYLE_ID = "fud-confirm-style";
// Parchment overlay matching the shared list-picker (.fud-lp-*) so confirm
// dialogs read as the same UI family as targeting / option menus — not a raw
// Foundry Dialog. Style variants tint within the parchment palette.
function ensureConfirmStyle() {
  if (typeof document === "undefined") return;
  if (document.getElementById(FUD_CONFIRM_STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = FUD_CONFIRM_STYLE_ID;
  el.textContent = `
    .fud-confirm-backdrop { position:fixed; inset:0; z-index:100; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,0.34); }
    .fud-confirm-card {
      min-width:280px; max-width:min(92vw,440px); padding:0 0 12px; overflow:hidden;
      border:2px solid var(--fud-stroke,#7a6a55); border-radius:14px;
      background:linear-gradient(180deg, var(--fud-parchment-top,#f6f1e6), var(--fud-parchment-bot,#ebe3d0));
      box-shadow:0 14px 44px rgba(0,0,0,0.5);
      color:var(--fud-ink,#3a3228); font-family:"Inter","Signika","Segoe UI",system-ui,sans-serif;
      transform:scale(0.96); opacity:0; transition:transform 140ms ease-out, opacity 140ms ease-out;
    }
    .fud-confirm-card.is-visible { transform:scale(1); opacity:1; }
    .fud-confirm-card .fud-confirm-title {
      font-size:14px; font-weight:900; letter-spacing:0.32px; text-transform:uppercase; text-align:center;
      padding:10px 14px; border-bottom:2px solid var(--fud-stroke,#7a6a55);
    }
    .fud-confirm-card .fud-confirm-message {
      font-size:12px; line-height:1.45; padding:13px 16px; color:var(--fud-ink-soft,#4b4338);
    }
    .fud-confirm-card .fud-confirm-buttons { display:flex; gap:8px; padding:0 12px; }
    .fud-confirm-card .fud-cbtn {
      flex:1 1 0; min-width:0; padding:9px 10px; border-radius:9px;
      border:2px solid var(--fud-stroke,#7a6a55);
      background:linear-gradient(180deg,#e5d6c5,#c9b294); color:var(--fud-ink,#3a3228);
      font-weight:800; letter-spacing:0.32px; text-transform:uppercase; font-size:11px;
      cursor:pointer; user-select:none; text-align:center;
      box-shadow:0 3px 0 rgba(41,33,24,0.55), 0 0 0 1px rgba(255,255,255,0.7) inset;
      transition:filter 100ms ease, transform 60ms ease;
    }
    .fud-confirm-card .fud-cbtn:hover { filter:brightness(1.05); }
    .fud-confirm-card .fud-cbtn:active { transform:translateY(2px); box-shadow:0 1px 0 rgba(41,33,24,0.55), 0 0 0 1px rgba(255,255,255,0.7) inset; }
    .fud-confirm-card .fud-cbtn-danger  { background:linear-gradient(180deg,#caa0a0,#a86b6b); border-color:#7a3a3a; color:#3a1414; }
    .fud-confirm-card .fud-cbtn-primary { background:linear-gradient(180deg,#a8bcd0,#6f93b8); border-color:#3a5a7a; color:#142433; }
    .fud-confirm-card .fud-cbtn-warning { background:linear-gradient(180deg,#d8c79a,#bda35f); border-color:#7a5f1f; color:#3a2e0a; }
    .fud-confirm-card .fud-cbtn-success { background:linear-gradient(180deg,#a8c9ad,#6f9d77); border-color:#2f6d3a; color:#143a1c; }
  `;
  document.head.appendChild(el);
}

// Render an N-button confirm overlay (parchment theme). `buttons` =
// [{key,label,style}]; always appends a Cancel button. Resolves to the chosen
// button key, or null on Cancel / Escape / backdrop click.
async function confirmButtonDialog({ title, message, buttons, cancelLabel, cancelStyle }, ctx = null) {
  // The acting player answers their own skill's question (Rogue's "See you later":
  // "Leave the battle?"). It used to open only on the GM, so the player waited on
  // a question they never saw. Routed like every other in-skill choice: the
  // player's drawer gets it (the other players watch it there, ally-watch.js),
  // the GM races a copy. No player to route to = the GM dialog below, as before.
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
    const picked = await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId,
      combatId: ctx.remotePrompt.combatId ?? null, kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null,
      spec: {
        title: String(title ?? "Confirm"), subtitle: message ? String(message) : null,
        cancelLabel: String(cancelLabel ?? "Cancel"),
        options: buttons.map((b) => ({
          value: b.key, primary: String(b.label ?? b.key),
          ...(String(b.style ?? "").toLowerCase() === "danger" ? { glow: "danger" } : {}),
        })),
      },
    });
    return picked == null ? null : String(picked);
  }
  // GM Battle Desk: the same choices as tiles in the console.
  try {
    const { deskConfirm } = await import("./gm-desk.js");
    const docked = deskConfirm({ title, message, buttons, cancelLabel });
    if (docked !== undefined) return await docked;
  } catch (e) { warn("confirmButtonDialog: desk route threw — using the dialog", e); }
  ensureConfirmStyle();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return new Promise((resolve) => {
    let resolved = false;
    let onKey = null;
    const backdrop = document.createElement("div");
    backdrop.className = "fud-confirm-backdrop";
    const done = (v) => {
      if (resolved) return; resolved = true;
      if (onKey) document.removeEventListener("keydown", onKey, true);
      backdrop.querySelector(".fud-confirm-card")?.classList.remove("is-visible");
      setTimeout(() => { try { backdrop.remove(); } catch { /* noop */ } }, 140);
      resolve(v);
    };
    const btnHtml = buttons.map((b) =>
      `<button type="button" class="fud-cbtn fud-cbtn-${esc(String(b.style ?? "default").toLowerCase())}" data-key="${esc(b.key)}">${esc(b.label)}</button>`
    ).join("");
    const cancelHtml = `<button type="button" class="fud-cbtn fud-cbtn-${esc(String(cancelStyle ?? "default").toLowerCase())}" data-key="__cancel__">${esc(cancelLabel ?? "Cancel")}</button>`;
    backdrop.innerHTML = `
      <div class="fud-confirm-card" role="dialog" aria-modal="true">
        <div class="fud-confirm-title">${esc(title ?? "Confirm")}</div>
        <div class="fud-confirm-message">${esc(message ?? "")}</div>
        <div class="fud-confirm-buttons">${btnHtml}${cancelHtml}</div>
      </div>`;
    backdrop.addEventListener("click", (ev) => {
      const btn = ev.target?.closest?.("[data-key]");
      if (btn) { const k = btn.getAttribute("data-key"); done(k === "__cancel__" ? null : k); return; }
      if (ev.target === backdrop) done(null);   // backdrop click = cancel
    });
    onKey = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); done(null); } };
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => backdrop.querySelector(".fud-confirm-card")?.classList.add("is-visible"));
  });
}

async function applyConfirmEffect(row, ctx) {
  const title = String(row.confirm_title ?? ctx.skill?.name ?? "Confirm");
  const message = String(row.confirm_message ?? "Are you sure?");
  const headless = noHumanToAsk(ctx);
  const refs = parseEffectRefList(row.confirm_button_refs);

  if (refs.length) {
    // BRANCH mode.
    if (headless) {
      const first = findEffectRow(ctx, refs[0]);
      if (first?.effect_kind) await applyEffectRow({ ...first, effect_label: `${row.effect_label ?? "confirm"}:${refs[0]}` }, ctx);
      return { ok: true, kind: "confirm", branch: refs[0], auto: true, abort: true };
    }
    const buttons = refs.map((ref) => {
      const r = findEffectRow(ctx, ref);
      return { key: ref, label: String(r?.button_label ?? r?.menu_label ?? r?.effect_label ?? ref), style: r?.button_style ?? "default" };
    });
    const chosen = await confirmButtonDialog({ title, message, buttons, cancelLabel: row.confirm_cancel_label, cancelStyle: row.confirm_cancel_style }, ctx);
    if (chosen == null) return { ok: true, kind: "confirm", reason: "cancelled", abort: true };
    const r = findEffectRow(ctx, chosen);
    let sub = null;
    if (r?.effect_kind) sub = await applyEffectRow({ ...r, effect_label: `${row.effect_label ?? "confirm"}:${chosen}` }, ctx);
    // A branch is the whole outcome — stop the parent chain either way.
    return { ok: sub ? sub.ok : true, kind: "confirm", branch: chosen, nested: sub, abort: true };
  }

  // GATE mode.
  if (headless) return { ok: true, kind: "confirm", confirmed: true, auto: true };
  const okKey = "__ok__";
  const chosen = await confirmButtonDialog({
    title, message,
    buttons: [{ key: okKey, label: String(row.confirm_ok_label ?? "Confirm"), style: row.confirm_ok_style ?? "default" }],
    cancelLabel: row.confirm_cancel_label ?? "Cancel",
    cancelStyle: row.confirm_cancel_style,
  }, ctx);
  if (chosen === okKey) return { ok: true, kind: "confirm", confirmed: true };
  return { ok: true, kind: "confirm", confirmed: false, abort: true };
}

// ── transform_into — become another creature on the same spot ─────────────
// The bearer (target_ref, default self) is swapped for a fresh token of
// `transform_actor` (world actor name or uuid) on the exact same spot, same side.
// HP keeps its PERCENTAGE (Iron Scrap Pile -> Iron Colossus, user 2026-12-12):
// new current = max(1, round(old% x new max)). MP starts full. The new creature
// is a normal combatant (own kit, AI, affinities; NOT a summon) and acts from its
// next turn: it inherits the old one's turns left this round, capped at its own.
// The new token goes in FIRST so removing the old one never trips the side-wipe
// check (Lightning Crystal impostor precedent). Rewards were counted at battle
// start, so the bearer must carry the reward/loot of what it becomes.
async function applyTransformIntoEffect(row, ctx) {
  if (ctx?.mode === "preview" || ctx?.captureMode) return { ok: true, kind: "transform_into", applied: [] };
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "transform_into", reason: tr.reason ?? "no-targets" };
  const ref = String(row.transform_actor ?? "").trim();
  let into = null;
  try { into = ref.includes(".") ? await fromUuid(ref) : (game.actors?.getName?.(ref) ?? game.actors?.find?.((a) => a.name === ref) ?? null); } catch (_e) { into = null; }
  if (!into || into.documentName !== "Actor") { warn(`skill-effects.transform_into: actor "${ref}" not found`); return { ok: false, kind: "transform_into", reason: "actor-not-found" }; }
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const director = ctx?.director ?? bd?.getActiveDirector?.() ?? null;
  const dc = director?.dCombat;
  if (!dc?.started || dc.ended) return { ok: false, kind: "transform_into", reason: "no-battle" };
  const { spawnLiveDirectorTokens } = await import("./director-init.js");
  const applied = [];
  for (const token of tr.tokens) {
    const td = token.document ?? token;
    const oldActor = td.actor ?? token.actor;
    const scene = td.parent ?? dc.scene;
    const oldC = (dc.combatants ?? []).find((c) => c.tokenUuid === td.uuid) ?? null;
    if (!oldActor || !scene || !oldC) continue;
    const cur = readPropNum(oldActor, ["current_hp", "hp"]);
    const max = readPropNum(oldActor, ["max_hp"]);
    const pct = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 1;
    if (!(cur > 0)) continue; // a KO'd bearer stays down
    const grid = scene.grid?.size ?? 100;
    const exactCenter = { x: td.x + ((td.width ?? 1) * grid) / 2, y: td.y + ((td.height ?? 1) * grid) / 2 };
    try {
      const [tokenDoc] = await spawnLiveDirectorTokens({ scene, actorUuids: [into.uuid], disposition: td.disposition ?? -1, exactCenter });
      if (!tokenDoc) { warn("skill-effects.transform_into: spawn produced no token"); continue; }
      const newMax = readPropNum(tokenDoc.actor, ["max_hp"]) || readPropNum(into, ["max_hp"]);
      const newMpMax = readPropNum(tokenDoc.actor, ["max_mp"]);
      const upd = { "system.props.current_hp": Math.max(1, Math.round(pct * newMax)) };
      if (newMpMax > 0) upd["system.props.current_mp"] = newMpMax;
      await tokenDoc.actor.update(upd);
      const c = dc.addCombatant({ tokenDoc, actorDoc: tokenDoc.actor, side: oldC.side, disposition: td.disposition ?? -1 });
      // The new creature arrives with its own full turns this round (user 12-12: the
      // 2-turn Iron Colossus must act twice on the round it stands up, not inherit the pile's 1).
      c.turnsRemaining = Math.max(0, Number(c.turnsPerRound ?? 1));
      try { const { refreshTurnActions } = await import("./director-round-banner.js"); refreshTurnActions?.(dc); } catch (_e) { /* banner only */ }
      try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "add", combatantId: c.id }); } catch (_e) { /* observers only */ }
      const res = await bd?.removeCombatant?.({ tokenUuid: td.uuid });
      if (!res?.ok) warn(`skill-effects.transform_into: removing the old creature failed — ${res?.error}`);
      try { const { saveDirectorState } = await import("./persistence.js"); await saveDirectorState(director, { skipHistory: true }); } catch (e) { warn("skill-effects.transform_into: save failed", e); }
      log(`transform_into: ${oldActor.name} -> ${tokenDoc.name} at ${Math.round(pct * 100)}% HP`);
      applied.push(tokenDoc.uuid);
    } catch (e) { warn("skill-effects.transform_into threw", e); }
  }
  return { ok: applied.length > 0, kind: "transform_into", applied };
}

// ── leave_combat — remove the target from the active conflict ─────────────
// Drops the target's combatant from the director's turn order (dCombat) AND
// removes its token from the scene (RAW "vanish from the scene"). Re-entry is
// GM narrative. Self-targeted in practice (See you later). Routes through the
// director's removeCombatant API so the FSM/turn-order/banner stay consistent.
async function applyLeaveCombatEffect(row, ctx) {
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "leave_combat", reason: tr.reason ?? "no-targets", abort: true, cancelled: !!tr.cancelled };
  // The director API lives at FUCompanion.api.experimental.battleDirector.
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const applied = [];
  // The exit plays here, not as an item script: this row only runs once its
  // condition has passed, so a passed Run Away check never shows it.
  const exitStyle = String(row.leave_exit ?? "").trim().toLowerCase() || "run";
  const playExit = exitStyle !== "none" && !ctx?.captureMode && ctx?.mode !== "preview";
  // Counts as Defeated (Disarming Rhetoric, 2026-12-02): the creature leaves through the DEFEAT path so EXP, loot and
  // on-defeat reactions run as for a kill. Its HP goes to 0 on the ledger (defeat-reactor reads every hp event at the
  // settle) and its defeat style is "walked_off": no death effect, the token just finishes fading (the skill's own
  // animation already walked it off).
  if (row.leave_counts_defeated === true || String(row.leave_counts_defeated ?? "").toLowerCase() === "true") {
    if (ctx?.mode === "preview" || ctx?.captureMode) return { ok: true, kind: "leave_combat", applied: [] };
    const director = ctx?.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
    for (const token of tr.tokens) {
      const actor = token.actor; if (!actor) continue;
      const hpBefore = readPropNum(actor, ["current_hp", "hp"]);
      if (!(hpBefore > 0)) continue;
      try {
        // Hide it now on every client: the animation's end put the token back on the board, and the defeat settles later.
        try { const { playDefeatFx } = await import("./defeat-fx.js"); playDefeatFx({ tokenUuid: token.uuid ?? token.document?.uuid, style: "walked_off" }).catch(() => {}); } catch (_e) { /* the defeat hides it */ }
        const subjectSnapshot = captureSubjectSnapshot(actor);
        await actor.setFlag("fabula-ultima-companion", "defeatStyle", "walked_off");
        await actor.update({ "system.props.current_hp": 0 });
        if (director) fireResourceChangeTrigger({ director, actor, subjectSnapshot, tokenUuid: token.uuid ?? token.document?.uuid ?? null, resource: "hp",
          direction: "loss", amount: hpBefore, cause: "leave", originLabel: ctx.skill?.name ?? row.effect_label ?? "Leave", originUuid: ctx.skill?.uuid ?? null,
          source: { actorUuid: ctx.reactorActor?.uuid ?? null, tokenUuid: ctx.reactorToken?.uuid ?? null }, extra: { leftAsDefeated: true } });
        applied.push(token.uuid);
      } catch (e) { warn("skill-effects.leave_combat: counts-as-defeated threw", e); }
    }
    return { ok: true, kind: "leave_combat", applied, asDefeat: true };
  }
  for (const token of tr.tokens) {
    if (typeof bd?.removeCombatant === "function") {
      try {
        if (playExit) await emitLeaveExit({ tokenUuid: token.uuid, style: exitStyle });
        const res = await bd.removeCombatant({ tokenUuid: token.uuid });
        if (res?.ok) applied.push(token.uuid);
        else warn(`skill-effects.leave_combat: removeCombatant failed — ${res?.error}`);
      } catch (e) { warn("skill-effects.leave_combat: removeCombatant threw", e); }
    } else {
      warn("skill-effects.leave_combat: director removeCombatant API unavailable");
    }
  }
  return { ok: true, kind: "leave_combat", applied };
}

// ── set_battle_outcome — declare how this conflict ends ───────────────────
//
// Stamps the outcome the battle-end pipeline will report, overriding the
// victory/defeat inference in battle-end-orchestrator.detectOutcome. The reason
// this exists is Run Away: `leave_combat` across the party empties the party
// side, and an EMPTY party side does not satisfy detectOutcome's
// `party.length > 0 && every defeated` defeat test — so a fleeing party would
// fall through to "victory" and be handed the full EXP/Zenit prompt.
//
// 🪤 ORDER IS LOAD-BEARING. Author this row BEFORE the `leave_combat` that
// empties the side: removeCombatant calls checkSideWipe synchronously, which
// ends dCombat, and the battle-end sequence reads the marker from there.
//
//   { effect_kind: "set_battle_outcome", outcome_value: "escaped",
//     condition_formula: "VAR_ESCAPE == 1" }
//
// In-memory on dCombat by design: persistence.save returns early once
// dCombat.ended is set, so there is no reload window between the wipe and the
// battle-end sequence for a persisted marker to cover.
const BATTLE_OUTCOMES = new Set(["escaped", "victory", "defeat"]);

async function applySetBattleOutcomeEffect(row, ctx) {
  const value = String(row.outcome_value ?? "").trim().toLowerCase();
  if (!BATTLE_OUTCOMES.has(value)) {
    warn(`skill-effects.set_battle_outcome: outcome_value "${row.outcome_value}" is not one of `
      + `${[...BATTLE_OUTCOMES].join(" / ")} — row skipped`);
    return { ok: false, kind: "set_battle_outcome", reason: "bad-outcome" };
  }
  const dc = ctx.dCombat ?? ctx.director?.dCombat ?? null;
  if (!dc) {
    warn("skill-effects.set_battle_outcome: no live DirectorCombat — nothing stamped");
    return { ok: false, kind: "set_battle_outcome", reason: "no-dcombat" };
  }
  dc.outcomeOverride = value;
  log(`skill-effects.set_battle_outcome: this conflict will end as "${value}"`);
  return { ok: true, kind: "set_battle_outcome", applied: [value] };
}

// ── place_symbol — a Symbolist's symbol lands on its bearer(s) (symbols.js) ──
//
// apply_ae with the symbol rules around it: the new symbol replaces whatever the
// bearer bears (one per creature), and when the symbolist is at the Symbolism
// limit (SL + 1) the owner chooses which of their other symbols to destroy FIRST
// (High Fantasy Atlas p.147). Backing out of that choice places nothing.
//   { effect_kind: "place_symbol", symbol_code: "VAR_SY", target_ref: "...", symbol_fx: "inscribe" }
// symbol_code picks the symbol: every symbol AE template carries flags.symbol.code, and
// lives on a world item tagged "symbol" (one effect per choice, so no row per choice).
// symbol_fx plays the symbol animation with the symbol's key as its variant:
//   inscribe (paint + stamp on the bearer) · stamp (on each enemy the free attack hit)
//   load (paint the symbol onto the weapon: an animation only, nothing is placed)
async function applyPlaceSymbolEffect(row, ctx) {
  const owner = ctx?.reactorActor;
  if (!owner) return { ok: false, kind: "place_symbol", reason: "no-owner" };
  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  if (!tr.ok) return { ok: false, kind: "place_symbol", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  const S = await import("./symbols.js");
  const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
  const code = Math.trunc(Number(evaluateFormula(String(row.symbol_code ?? ""), buildSkillResolver({ actor: owner, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 }), 0)) || 0);
  const tpl = S.symbolTemplate(code);
  if (!tpl) { warn(`skill-effects.place_symbol: no symbol with code ${code} (${row.symbol_code})`); return { ok: false, kind: "place_symbol", reason: "unknown-symbol" }; }
  const meta = S.symbolData(tpl), fx = String(row.symbol_fx ?? "").trim().toLowerCase();
  const playFx = async (targetTokenUuids) => {
    if (!fx || ctx?.captureMode || ctx?.mode === "preview") return;
    // the same etiquette as a play_animation row: overlays away, and the chain's caller waits for the whole cinematic
    const res = await applyPlayAnimationEffect({ action_ref: `${S.SYMBOL_FX_UUID}#${fx}:${S.fxKey(meta)}`, target_ref: "__symbol_fx" },
      { ...ctx, resolvedTargets: new Map([...(ctx.resolvedTargets ?? new Map()), ["__symbol_fx", { ok: true, tokens: targetTokenUuids.map((u) => fromUuidSync(u)).filter(Boolean) }]]) });
    if (!res?.played) log(`skill-effects.place_symbol: no animation (${fx}:${meta.key})`);
  };
  // `creation_pays_ip`: a symbolist who bears Creation is asked BEFORE the new symbol lands (it could replace Creation). Paid that way, the
  // chain's own payment row skips itself (VAR_SY_PAID). Declined = the row pays as usual.
  const prePay = async () => {
    const ip = Number(row.creation_pays_ip) || 0;
    if (!(ip > 0) || ctx?.captureMode || ctx?.mode === "preview" || !bearsSymbol(owner, "creation")) return true;
    const need = ipReducedAmount(ip, owner);
    if (await S.payWithCreation(owner, need)) { if (ctx.payload) (ctx.payload._chainVars ??= {}).sy_paid = 1; return true; }
    return (Number(owner.system?.props?.current_ip) || 0) >= need;
  };
  if (fx === "load") { if (!(await prePay())) return { ok: true, kind: "place_symbol", applied: [], reason: "not-paid", abort: true }; await playFx([]); return { ok: true, kind: "place_symbol", applied: [], loaded: meta.key }; }
  const npcOnly = meta.npcOnly === true;
  let tokens = (tr.tokens ?? []).filter((t) => t?.actor && (!npcOnly || String(t.actor.system?.props?.npc_rank ?? "").trim()));
  if (!tokens.length) return { ok: true, kind: "place_symbol", applied: [], reason: "no-targets" };
  // Rune Bearer (armor) is a bearer of its own: choose the wearer or the armor.
  let slot = null;
  if (tokens.length === 1 && fx !== "stamp" && S.runeBearerOf(tokens[0].actor)) {
    let pick = S.symbolBorneBy(tokens[0].actor, null) ? 1 : 0;   // no one to ask: the free place
    if (!noHumanToAsk(ctx)) {
      pick = await promptMenuList({ title: meta.name ?? tpl.name, subtitle: "Who bears the symbol?", cancelLabel: "Back",
        options: [{ value: 0, primary: tokens[0].actor.name, imageUrl: tokens[0].actor.img }, { value: 1, primary: "Rune Bearer", imageUrl: S.runeBearerOf(tokens[0].actor).img }] }, ctx, { effect_label: row.effect_label });
      if (pick == null) return { ok: true, kind: "place_symbol", applied: [], reason: "cancelled", abort: true };
    }
    if (Number(pick) === 1) slot = S.ARMOR_SLOT;
  }
  const idOf = (a) => S.bearerKey(a, slot);
  const limit = S.symbolLimit(owner);
  const active = S.symbolsOf(owner.uuid);
  if (limit > 0 && tokens.length > limit) {
    log(`skill-effects.place_symbol: ${tokens.length} bearers over the limit of ${limit} — the first ${limit} get one`);
    tokens = tokens.slice(0, limit);
  }
  const { need, candidates } = S.roomNeeded({ active, targetIds: tokens.map((t) => idOf(t.actor)), limit });
  let doomed = [];
  if (need > 0 && limit > 0) {
    let picks;
    if (noHumanToAsk(ctx)) picks = candidates.slice(0, need).map((_, i) => i);   // the oldest go
    else {
      do {
        picks = await promptMenuList({
          title: "Symbol limit", subtitle: `Limit ${limit}: destroy ${need} of your symbols to place ${tokens.length > 1 ? `${tokens.length} copies` : "this one"}.`,
          options: candidates.map(S.symbolRow), multiSelect: true, maxSelect: need, confirmLabel: "Destroy", cancelLabel: "Back",
        }, ctx, { effect_label: row.effect_label });
        if (picks == null) { log("skill-effects.place_symbol: the limit choice was cancelled — nothing placed"); return { ok: true, kind: "place_symbol", applied: [], reason: "cancelled", abort: true }; }
      } while (picks.length < need);
    }
    doomed = picks.map((i) => candidates[i]).filter(Boolean);
  }
  if (!(await prePay())) return { ok: true, kind: "place_symbol", applied: [], reason: "not-paid", abort: true };
  // what the new symbol replaces breaks too, whoever made it
  const replaced = tokens.map((t) => { const eff = S.symbolBorneBy(t.actor, slot); return eff ? { eff, actor: t.actor, bearerId: idOf(t.actor), name: eff.name } : null; }).filter(Boolean);
  if (doomed.length || replaced.length) await S.destroySymbols([...doomed, ...replaced], { reason: doomed.length ? "over the limit / replaced" : "replaced" });
  await playFx(tokens.map((t) => t.uuid ?? t.document?.uuid).filter(Boolean));
  const inner = { ...row, effect_kind: "apply_ae", ae_template_ref: tpl.uuid, ae_family: slot ? S.ARMOR_FAMILY : S.SYMBOL_FAMILY, ae_duplicate_mode: "replace_family", ae_duration_rounds: "scene" };
  const res = npcOnly || tokens.length !== (tr.tokens ?? []).length
    ? await applyApplyAeEffect({ ...inner, target_ref: "__symbol_targets" }, { ...ctx, resolvedTargets: new Map([...(ctx.resolvedTargets ?? new Map()), ["__symbol_targets", { ok: true, tokens }]]) })
    : await applyApplyAeEffect(inner, ctx);
  if (res.ok && slot && !ctx?.captureMode && ctx?.mode !== "preview") await S.moveToArmor(tokens[0].actor, owner.uuid, code);
  if (res.ok && S.LANDED_FX[meta.key] && (res.applied ?? []).length && !ctx?.captureMode && ctx?.mode !== "preview") {
    await applyPlayAnimationEffect({ action_ref: `${S.SYMBOL_FX_UUID}#${S.LANDED_FX[meta.key](meta)}`, target_ref: "__symbol_fx" },
      { ...ctx, resolvedTargets: new Map([["__symbol_fx", { ok: true, tokens }]]) });
  }
  return { ...res, kind: "place_symbol" };
}

// ── break_free — end a Grapple, with the grappler-side cleanup ────────────
//
// NOT a `remove_ae` on "Grappled". Grappling is a RECIPROCAL pair: the victim
// carries Grappled, the grappler carries Grappling, and deleting only the
// victim's half leaves the grappler holding a stale AE that still hosts the
// shared-space splash reaction. grappled.breakFree captures the grapplers before
// deletion and re-syncs each one, which is why this row delegates to it rather
// than deleting the effect itself.
//
// Powers the Objective-action re-attempt the Grappled rules text has always
// promised ("the grappled unit may choose to use the Objective action in their
// turn to reattempt the check"), which was deferred while the action did not
// exist. Gate it on the action's own check:
//
//   { effect_kind: "break_free", target_ref: "self",
//     condition_formula: "TOTAL >= 10" }
async function applyBreakFreeEffect(row, ctx) {
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (!tr.ok || !tr.tokens.length) {
    return { ok: false, kind: "break_free", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  }
  const { breakFree } = await import("./grappled.js");
  const applied = [];
  for (const token of tr.tokens) {
    const actor = token?.actor;
    if (!actor) continue;
    try {
      const removed = await breakFree(actor, { reason: row.effect_label ?? "break_free effect" });
      if (removed > 0) applied.push(actor.uuid);
    } catch (e) { warn(`skill-effects.break_free: threw on ${actor?.name}`, e); }
  }
  log(`skill-effects.break_free: freed ${applied.length} creature(s)`);
  return { ok: true, kind: "break_free", applied };
}

// ── reveal_affinities — learn a creature's Affinities (Bestiary) ───────────
//
// "Your attacks gain Conquer 5: learn the target's Affinities" (Calibration
// Goggles, 2026-12-07). Records EVERY element as learned on each target's
// Monster Encyclopedia page — the same store the hit-witness fills one element
// at a time (encyclopedia-witness.js), so the battle UI and the Party Menu
// Bestiary show them at once. Party members (disposition 1) are skipped. GM-only
// API; the director harness never teaches the real Bestiary.
//
//   { effect_kind: "reveal_affinities", target_ref: "trigger_subject" }
const REVEAL_ELEMENTS = ["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];
async function applyRevealAffinitiesEffect(row, ctx) {
  const tr = await resolveTargetRef(row.target_ref || "trigger_subject", ctx);
  if (!tr.ok || !tr.tokens.length) {
    return { ok: false, kind: "reveal_affinities", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  }
  const api = globalThis.FUCompanion?.api?.encyclopedia ?? null;
  const applied = [];
  if (!api?.recordLearnedAffinities || !api?.resolveActorPrototypeUuid) {
    warn("skill-effects.reveal_affinities: encyclopedia API missing");
    return { ok: true, kind: "reveal_affinities", applied };
  }
  if (globalThis.__fudActiveDCombat?.__isHarnessCombat === true) {
    log("skill-effects.reveal_affinities: harness combat — Bestiary untouched");
    return { ok: true, kind: "reveal_affinities", applied, harness: true };
  }
  const seen = new Set();
  for (const token of tr.tokens) {
    const doc = token?.document ?? token;
    if (Number(doc?.disposition) === 1) continue;
    const tokenUuid = doc?.uuid ?? null;
    if (!tokenUuid) continue;
    try {
      const proto = await api.resolveActorPrototypeUuid(tokenUuid);
      if (!proto || seen.has(proto)) continue;
      seen.add(proto);
      const res = await api.recordLearnedAffinities({ actorUuid: proto, elements: REVEAL_ELEMENTS });
      applied.push({ actorUuid: proto, added: res?.added ?? [] });
    } catch (e) { warn(`skill-effects.reveal_affinities: threw on ${tokenUuid}`, e); }
  }
  log(`skill-effects.reveal_affinities: ${applied.length} creature(s)`);
  return { ok: true, kind: "reveal_affinities", applied };
}

// ── polymorph_revert — end a Polymorph form (the "Revert" Objective) ───────
//
// Delegates to FUCompanion.api.polymorph.revert, which carries HP/MP back,
// removes the copied form items and clears the state. Awaited here so the free
// return to the action menu (skill_free_action on the Revert option) re-reads a
// creature that is already back in its own body. NOT a `remove_ae` on the Form
// effect: that would leave the HP/item cleanup to an un-awaited delete hook.
//
//   { effect_kind: "polymorph_revert", target_ref: "self" }
async function applyPolymorphRevertEffect(row, ctx) {
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (!tr.ok || !tr.tokens.length) {
    return { ok: false, kind: "polymorph_revert", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  }
  const api = globalThis.FUCompanion?.api?.polymorph;
  if (!api?.revert) return { ok: false, kind: "polymorph_revert", reason: "no-polymorph-api" };
  const applied = [];
  for (const token of tr.tokens) {
    const actor = token?.actor;
    if (!actor || !api.isTransformed(actor)) continue;
    try {
      const r = await api.revert(actor, { reason: row.effect_label ?? "objective" });
      if (r?.ok) applied.push(actor.uuid);
    } catch (e) { warn(`skill-effects.polymorph_revert: threw on ${actor?.name}`, e); }
  }
  log(`skill-effects.polymorph_revert: reverted ${applied.length} creature(s)`);
  return { ok: true, kind: "polymorph_revert", applied };
}

// ── clock_advance — move a Clock System clock from inside an action ────────
//
// The ONLY sanctioned way the Battle Director writes a clock. The Clock System
// keeps its API; BD calls it through the effect pipeline so the ACTION stays
// FSM-governed — card, reactions, invokes, rewind and the GM card override all
// apply, because the roll happened at COMPUTE on the action card.
//
// The alternative (calling the clock system's own player path) resolves the
// roll in a Check Requester session that the director never sees: no
// creature_performs_action scan, no card reactions, no rewind entry. That is
// precisely what this row exists to avoid.
//
//   { effect_kind: "clock_advance",
//     clock_ref:       "VAR_CLOCK",     // clock id, or a VAR_ holding one
//     clock_direction: "high",          // high | low | "" (use the side's pole)
//     clock_mode:      "roll",          // roll | fixed
//     clock_sections:  "1" }            // fixed mode only; number or formula
//
// `roll` mode commits the ACTION's own check (ar.roll, threaded on the payload)
// through the clock's RAW margin rules via applyRoll — so a better roll fills
// more sections, exactly like a panel click. `fixed` moves a flat count.
//
// Single-writer: applyRoll / advance are NOT in the clock system's PLAYER_OPS,
// so they are GM-only, and RESOLVE runs GM-side. Where the director host is not
// game.users.activeGM (a two-GM table), the clock API's own dispatch relays to
// the one that is — so exactly one client writes either way.
async function applyClockAdvanceEffect(row, ctx) {
  const clocks = globalThis.FUCompanion?.api?.clocks ?? null;
  if (!clocks) {
    warn("skill-effects.clock_advance: the Clock System API is unavailable");
    return { ok: false, kind: "clock_advance", reason: "no-clock-api" };
  }

  // `clock_ref` may name a clock id directly or a chain var holding one (the
  // Objective's picker stashes the player's choice that way).
  let clockId = String(row.clock_ref ?? "").trim();
  if (/^VAR_/i.test(clockId)) {
    const key = clockId.slice(4).toLowerCase();
    clockId = String(ctx?.payload?._chainVars?.[key] ?? "").trim();
  }
  if (!clockId) {
    warn(`skill-effects.clock_advance: row "${row.effect_label}" resolved no clock id`);
    return { ok: false, kind: "clock_advance", reason: "no-clock" };
  }
  const clock = clocks.get(clockId);
  if (!clock) {
    warn(`skill-effects.clock_advance: no clock "${clockId}" — it may have resolved or been swept`);
    return { ok: false, kind: "clock_advance", reason: "clock-gone" };
  }

  const dirRaw = String(row.clock_direction ?? "").trim().toLowerCase();
  const direction = (dirRaw === "high" || dirRaw === "low") ? dirRaw : null;
  const mode = String(row.clock_mode ?? "roll").trim().toLowerCase();
  const cause = `${ctx?.reactorActor?.name ?? "Someone"}: ${ctx?.skill?.name ?? "Objective"}`;

  if (mode === "fixed") {
    const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
    const resolver = buildSkillResolver({
      actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
    });
    const sections = Math.trunc(Number(evaluateFormula(String(row.clock_sections ?? "1"), resolver, 1))) || 1;
    const res = await clocks.advance(clockId, { direction, sections, cause, actorUuid: ctx.reactorActor?.uuid ?? null });
    log(`skill-effects.clock_advance: "${clock.name}" ${direction ?? "(own pole)"} ${sections} — ${res ? "applied" : "refused"}`);
    return { ok: !!res, kind: "clock_advance", applied: res ? [clockId] : [] };
  }

  // roll mode — commit the action's OWN check, the one already shown on the
  // action card. The on_activate chain payload carries the roll FLAT
  // (`total` / `isCrit` / `isFumble`, see resolveAction's chainPayload), not
  // nested under `roll`; the nested forms are accepted as a fallback for a row
  // fired from some other window.
  const p = ctx?.payload ?? {};
  const nested = p.actionRoll ?? p.roll ?? null;
  const result = Number(p.total ?? nested?.total ?? NaN);
  if (!Number.isFinite(result) || result === 0) {
    warn(`skill-effects.clock_advance: mode "roll" but the action carries no check `
      + `— set isCheck on the option, or use clock_mode "fixed"`);
    return { ok: false, kind: "clock_advance", reason: "no-roll" };
  }
  const res = await clocks.applyRoll(clockId, {
    direction: direction ?? clocks.playerGoalDirection(clock),
    result,
    difficulty: clock.check?.dl ?? clocks.DL_DEFAULT,
    isCritical: !!(p.isCrit ?? nested?.isCrit),
    isFumble: !!(p.isFumble ?? nested?.isFumble),
    doubleOrNothing: !!p.doubleOrNothing,
    actorUuid: ctx.reactorActor?.uuid ?? null,
    cause,
  });
  log(`skill-effects.clock_advance: "${clock.name}" rolled ${result} vs DL `
    + `${clock.check?.dl ?? "?"}${p.isCrit ? " (crit)" : ""}${p.doubleOrNothing ? " double or nothing" : ""} — ${res ? "applied" : "refused"}`);
  return { ok: !!res, kind: "clock_advance", applied: res ? [clockId] : [] };
}

// ── destroy_summon — remove one of my summons/phantasms from play ──────────
// The DESTROY half of the summon family. Drops the targeted summon's HP to 0
// (so the universal creature-defeated emitter fires `creature_defeated` →
// Phantasmal Echo + battle cleanup, while the token still exists) then despawns
// it via the director's removeCombatant (drops the combatant AND the token).
// First user: Detonate Phantasm; Illusory Shield + Zero Power will reuse it.
async function applyDestroySummonEffect(row, ctx) {
  if (ctx?.mode === "preview") return { ok: true, kind: "destroy_summon", applied: [], reason: "preview" };
  // suppress_defeat — shatter the summons WITHOUT emitting creature_defeated and
  // WITHOUT the HP→0 trip, so no on-shatter reaction fires (Phantasmal Echo MP
  // recover, Zero Trigger ZP gain). Used by Zero Power: Last Den of Cinders, where
  // self-shattering your own Phantasms must not refund resources (too strong).
  // Default off → normal shatter still feeds those reactions.
  const suppressDefeat = row.suppress_defeat === true
    || String(row.suppress_defeat ?? "").trim().toLowerCase() === "true";
  // only_clones — restrict the destroy set to summon_clone_target spawns (tokens
  // carrying a `cloneActorUuid`). Lets a broad target_ref like "own_summons"
  // destroy JUST a reanimated minion / captured monster without also shattering
  // the caster's Phantasms (Birth of the Cruel's Keren-KO + manual-destroy paths:
  // she is an Illusionist, so own_summons also contains phantasms). Default off.
  const onlyClones = row.only_clones === true
    || String(row.only_clones ?? "").trim().toLowerCase() === "true";
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (onlyClones && tr.ok && Array.isArray(tr.tokens)) {
    tr.tokens = tr.tokens.filter((t) => {
      // An actor CARRIER (own_persistent_summons, out of conflict) has no token
      // flags — it IS the persisted clone, so judge it on the ACTOR's own
      // isPersistentSummon stamp instead of the token's cloneActorUuid.
      if (t?.actorOnly) return !!t.actor?.flags?.["fabula-ultima-companion"]?.isPersistentSummon;
      const f = t?.flags?.["fabula-ultima-companion"] ?? t?.document?.flags?.["fabula-ultima-companion"] ?? {};
      return !!f.cloneActorUuid;
    });
  }
  if (!tr.ok || !tr.tokens.length) {
    // A silent mass-shatter (suppress_defeat) tolerates an empty/unresolved set:
    // "shatter all my summons" is valid even with zero out, so it must NOT abort
    // the enclosing on_activate chain (which would skip the action's damage — see
    // state-handlers RESOLVE). A normal targeted destroy (Detonate) still aborts.
    if (suppressDefeat) return { ok: true, kind: "destroy_summon", applied: [], reason: "no-summons" };
    return { ok: false, kind: "destroy_summon", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  }
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const director = ctx.director ?? bd?.getActiveDirector?.() ?? null;
  const applied = [];
  for (const token of tr.tokens) {
    const actor = token.actor;

    // ── ACTOR-CARRIER branch (own_persistent_summons, no TokenDocument) ───────
    // A standing persistent summon between battles has no token anywhere, so the
    // token pipeline below has nothing to act on and `bd.removeCombatant` has no
    // uuid to take. Destroying it means deleting the PERSISTED world Actor — that
    // Actor is the minion. Any live token is despawned first so an in-conflict
    // dismiss still clears the board.
    //
    // Guarded hard on isPersistentSummon: this branch DELETES a world Actor, and
    // it must never be reachable for anything but a summon the reactor owns.
    if (token?.actorOnly) {
      const pf = actor?.flags?.["fabula-ultima-companion"] ?? {};
      if (!pf.isPersistentSummon) {
        warn(`skill-effects.destroy_summon: refusing to delete non-summon actor ${actor?.name}`);
        continue;
      }
      try {
        // ALL scenes, not Actor#getActiveTokens — that reads canvas.tokens.placeables
        // (the active scene only), and a standing minion can be parked anywhere.
        const live = [];
        for (const sc of (globalThis.game?.scenes?.contents ?? [])) {
          for (const td of (sc.tokens ?? [])) if (td?.actorId === actor.id) live.push(td);
        }
        for (const td of live) {
          let removed = false;
          if (typeof bd?.removeCombatant === "function") {
            // removeCombatant RESOLVES {ok:false} for "GM only" / "no active battle" /
            // "combatant not found" — it does not throw. Out of conflict the second of
            // those is the normal case, so the delete fallback must still run.
            try { const r = await bd.removeCombatant({ tokenUuid: td.uuid }); removed = !!r?.ok; }
            catch (_e) { removed = false; }
          }
          if (removed) continue;
          try { await (td.document?.delete?.() ?? td.delete?.()); }
          catch (e) { warn(`skill-effects.destroy_summon: token delete failed for ${td.uuid}`, e); }
        }
      } catch (e) { warn("skill-effects.destroy_summon: carrier token despawn threw", e); }
      // A summon somebody PICKED in the Party Menu (persistentSummonBound) is a
      // real world actor — possibly a bestiary entry — not an engine clone.
      // Release it from its owner instead of deleting it.
      if (pf.persistentSummonBound === true) {
        try {
          await actor.update({
            "flags.fabula-ultima-companion.-=isPersistentSummon": null,
            "flags.fabula-ultima-companion.-=summonOwnerActorUuid": null,
            "flags.fabula-ultima-companion.-=persistentSummonKind": null,
            "flags.fabula-ultima-companion.-=persistentSummonBound": null,
          });
          applied.push(actor.uuid);
          log(`skill-effects.destroy_summon: released bound summon actor ${actor.name} (kept — it was picked, not cloned)`);
        } catch (e) { warn(`skill-effects.destroy_summon: release threw for ${actor?.name}`, e); }
        continue;
      }
      try {
        await actor.delete();
        applied.push(actor.uuid);
        log(`skill-effects.destroy_summon: deleted persistent summon actor ${actor.name}`);
      } catch (e) { warn(`skill-effects.destroy_summon: actor delete threw for ${actor?.name}`, e); }
      continue;
    }

    // Capture clone-cleanup flags BEFORE despawn (the token is gone afterward). A
    // summon_clone_target spawn carries the persisted clone-actor uuid; delete it
    // on despawn unless summon_persist archived it.
    const _cf = token.flags?.["fabula-ultima-companion"] ?? token.document?.flags?.["fabula-ultima-companion"] ?? {};
    const _cloneUuid = _cf.cloneActorUuid ?? null;
    // Delete the persisted clone Actor when the token despawns-for-good (non-persist
    // within-battle clone) OR when a persistent summon is explicitly DESTROYED here
    // (deleteCloneOnDeath — destroy_summon is an intentional kill, so reclaim it).
    const _delClone = !!_cloneUuid && (
      _cf.deleteCloneOnDespawn === true || String(_cf.deleteCloneOnDespawn) === "true"
      || _cf.deleteCloneOnDeath === true || String(_cf.deleteCloneOnDeath) === "true"
    );
    // 0. Queue a creature_defeated event onto the resource ledger BEFORE despawn,
    //    so the payload carries the summoner identity even after the token is
    //    gone. It fans out observer-aware (LEDGER_FAMILY) at the post-resolve
    //    settle → an onlooker's reaction (Phantasmal Echo) matches via
    //    SUBJECT_IS_MY_PHANTASM. summonedBy is the summoner's ACTOR uuid.
    //    Skipped under suppress_defeat (silent shatter).
    try {
      const NS = "fabula-ultima-companion";
      const flags = token.flags?.[NS] ?? token.document?.flags?.[NS] ?? {};
      if (!suppressDefeat && director?.ctx) {
        if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
        director.ctx._postResolveTriggers.push({
          casterActor: actor,
          trigger: "creature_defeated",
          payload: {
            // subject = the defeated creature (reaction_source self/ally/enemy keys off this)
            sourceActorUuid: actor?.uuid ?? null,
            sourceTokenUuid: token.uuid ?? null,
            subjectActorUuid: actor?.uuid ?? null,
            subjectTokenUuid: token.uuid ?? null,
            summonedBy: flags.summonedBy ?? null,
            isPhantasm: !!(actor?.system?.props?.isPhantasm || flags.isPhantasm),
            summonKind: flags.persistentSummonKind ?? actor?.flags?.[NS]?.persistentSummonKind ?? null,
            isClone: !!flags.cloneActorUuid,
            cause: "shatter",
            causeActorUuid: ctx.reactorActor?.uuid ?? null,   // who shattered it
          },
        });
      }
    } catch (e) { warn(`skill-effects.destroy_summon: queue creature_defeated failed for ${token.uuid}`, e); }
    // 1. HP → 0 — also trips the universal creature-defeated emitter / cleanup.
    //    Skipped under suppress_defeat so the HP→0 transition never fires the
    //    emitter (a silent shatter just despawns; the token leaves with no event).
    if (!suppressDefeat) {
      try {
        const cur = Number(actor?.system?.props?.current_hp ?? 0) || 0;
        if (actor && cur > 0) await actor.update({ "system.props.current_hp": 0 });
      } catch (e) { warn(`skill-effects.destroy_summon: HP-zero failed for ${token.uuid}`, e); }
    }
    // 2. Despawn — remove the combatant + token (mirrors leave_combat).
    if (typeof bd?.removeCombatant === "function") {
      try {
        const res = await bd.removeCombatant({ tokenUuid: token.uuid });
        if (res?.ok) applied.push(token.uuid);
        else if (/no active battle/i.test(String(res?.error ?? ""))) {
          // Out of a conflict there is no combatant to remove — the summon is just
          // a token. Delete it (the actor-carrier branch above already does this).
          // Under a harness write-capture ("nothing commits") the deletion is
          // RECORDED instead of committed.
          const sink = globalThis.__FU_HARNESS_WRITE_CAPTURE__;
          if (sink && Array.isArray(sink.tokenDeletes)) {
            sink.tokenDeletes.push({ tokenUuid: token.uuid, name: token.name ?? actor?.name ?? null, via: "destroy_summon" });
            applied.push(token.uuid);
          } else {
            try { await (token.document?.delete?.() ?? token.delete?.()); applied.push(token.uuid); }
            catch (e) { warn("skill-effects.destroy_summon: token delete (no battle) threw", e); }
          }
        }
        else warn(`skill-effects.destroy_summon: removeCombatant failed — ${res?.error}`);
      } catch (e) { warn("skill-effects.destroy_summon: removeCombatant threw", e); }
    } else {
      try { await (token.document?.delete?.() ?? token.delete?.()); applied.push(token.uuid); }
      catch (e) { warn("skill-effects.destroy_summon: token delete threw", e); }
    }
    // 3. Clone cleanup — delete the persisted clone Actor (summon_clone_target).
    if (_delClone) {
      try {
        const ca = await fromUuid(_cloneUuid).catch(() => null);
        if (ca?.documentName === "Actor") await ca.delete();
      } catch (e) { warn("skill-effects.destroy_summon: clone actor delete threw", e); }
    }
  }
  // Had targets but destroyed NOTHING ⇒ report failure so the enclosing chain
  // halts. Previously this returned ok:true unconditionally, which let a follow-up
  // step run as if the destroy had happened (Birth of the Cruel: Dismiss would
  // refund the Grave Toll while the Minion was still alive). `suppress_defeat`
  // keeps its tolerant contract — a silent mass-shatter of nothing is still fine.
  if (!applied.length && !suppressDefeat) {
    warn(`skill-effects.destroy_summon: ${tr.tokens.length} target(s) resolved but none were destroyed ("${row.effect_label}")`);
    return { ok: false, kind: "destroy_summon", reason: "destroy-failed", applied };
  }
  return { ok: true, kind: "destroy_summon", applied };
}

// ── notify — surface a short message (chat + UI toast) ────────────────────
// Generic "tell the player something" step. Primary use: branch STUBS for
// not-yet-built subsystems (the Gadgets Alchemy/Magitech branches notify
// "not yet implemented" so the skill is complete-shaped and fills in later
// with no restructuring). Reads:
//   notify_message — the text (required)
//   notify_type    — "info" | "warning" | "error" (UI toast level; default info)
//                    | "card" — show the message as a PASSIVE CARD on the
//                    reactor's token instead (an effect-carried reaction such as
//                    Life Charm's death-save never gets the auto-fire card)
//   notify_abort   — truthy → stop the chain after notifying (default true: a
//                    stub branch has nothing more to do)
// Headless (passive/no-DOM) → no toast, message logged; still returns ok.
// The swing of a timed_strikes row (shared by the card preview and the apply):
// the caster's main-hand weapon damage with HR = half the higher of the two
// CURRENT accuracy dice of the active form (user 2026-11-21: Sword MIG/WLP,
// d10/d8 → HR 5, floored — there is no roll) + flat outgoing bonuses ONCE, or
// the row's strike_swing formula. Synchronous (the preview is sync).
function computeTimedStrikeSwing(row, caster, payload = null, skill = null, round = 0) {
  const weapon = caster ? resolveAttackerWeapon(caster, { which: "main" }) : null;
  const element = String(row.damage_element ?? "").trim().toLowerCase() || String(weapon?.damageType ?? "physical").toLowerCase();
  const rangeKind = /melee/i.test(weapon?.range ?? "") ? "melee" : (/rang/i.test(weapon?.range ?? "") ? "ranged" : null);
  const weaponKey = String(weapon?.weaponType ?? "").toLowerCase() || null;
  let swing, swingParts = [];
  const swingFormula = String(row.strike_swing ?? "").trim();
  if (swingFormula) {
    const resolver = buildSkillResolver({ actor: caster, payload, skill, round });
    swing = Math.max(0, Math.floor(Number(evaluateFormula(swingFormula, resolver, 0)) || 0));
  } else {
    // No roll: HR = floor(max(die A1, die A2) / 2) for the active form's pair.
    const HR = weapon ? Math.floor(Math.max(attrDieSize(caster, weapon.A1), attrDieSize(caster, weapon.A2)) / 2) : 0;
    swingParts = caster ? (resolveOutgoingDamageParts({ actor: caster, props: caster.system?.props ?? null, kind: rangeKind, elementType: element, weaponKey }) ?? []) : [];
    const outgoing = swingParts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    swing = Math.max(0, Math.floor(HR + (Number(weapon?.damageBonus ?? 0) || 0) + outgoing));
  }
  return { weapon, element, rangeKind, weaponKey, swing, swingParts,
    hr: swingFormula ? null : (weapon ? Math.floor(Math.max(attrDieSize(caster, weapon.A1), attrDieSize(caster, weapon.A2)) / 2) : 0) };
}

// Card preview for timed_strikes (needs the caster: pctx.casterActor, passed by
// action-profile.gatherEffectPreviews). Pre-affinity numbers per strike, plus
// the fumble (0 triggers) → perfect (all triggers + finisher) total.
function previewTimedStrikes(row, pctx = {}) {
  const caster = pctx.casterActor ?? null;
  if (!caster) return null;
  const cfg = readTimedStrikeConfig(row);
  const { element, swing, hr } = computeTimedStrikeSwing(row, caster, null, null, 0);
  const hit = strikeDamage(swing, true, cfg), miss = strikeDamage(swing, false, cfg);
  const finisher = cfg.finisherMult > 0 ? finisherDamage(swing, cfg) : 0;
  return {
    type: "timed_strikes", valence: "harmful", source: row.effect_label, targetRef: row.target_ref ?? "action_targets",
    element, swing, hr, count: cfg.count, hit, miss, finisher, finisherLabel: cfg.finisherLabel || null,
    min: miss * cfg.count, max: hit * cfg.count + finisher,
  };
}

// ── adapt_weapon_keyword ─────────────────────────────────────────────────
// Aenigma of Adaptation: "When you get hit by an attack, skill or spell, if the
// triggering action has keywords, choose one of that keyword. This weapon gain the
// chosen keyword until its next attack or until you've chosen a new keyword."
// Fires on creature_hit_by_action; the options are the hit's payload.actionKeywordList
// (state-handlers §7c-bis). The weapon is the gear that holds this passive (its
// `system.container`), or the carrier itself when it IS a weapon. The pick opens on the
// bearer's player (ctx.remotePrompt, routed by the standalone auto-fire) through the
// shared option menu; nobody to ask (sim / headless) → the first keyword. The choice is
// the weapon's flags.<NS>.adaptedKeyword — read by snapshot, spent by its next Attack.
// Row fields: menu_title, menu_subtitle (optional).
async function applyAdaptWeaponKeywordEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "adapt_weapon_keyword", skipped: true };
  const actor = ctx.reactorActor ?? null;
  if (!actor) return { ok: false, kind: "adapt_weapon_keyword", reason: "no-actor" };
  const AK = await import("./adapt-keyword.js");
  const list = Array.isArray(ctx?.payload?.actionKeywordList) ? ctx.payload.actionKeywordList : [];
  if (!list.length) return { ok: true, kind: "adapt_weapon_keyword", applied: [], reason: "no-keywords" };
  const isWeapon = (it) => String(it?.system?.props?.item_type ?? "").toLowerCase() === "weapon";
  const cid = String(ctx.skill?.system?.container ?? "").trim();
  const weapon = isWeapon(ctx.skill) ? ctx.skill : (cid ? (actor.items?.get?.(cid) ?? null) : null);
  if (!weapon || !isWeapon(weapon)) return { ok: false, kind: "adapt_weapon_keyword", reason: "no-weapon" };
  const held = AK.adaptedKeywordOf(weapon);
  const options = list.map((k) => {
    const term = AK.adaptableTerm(k.keyword) ?? {};
    return { label: String(k.label ?? k.keyword), icon: term.icon ?? null,
      description: held && String(held.keyword) === String(k.keyword) ? "Already on your weapon" : null };
  });
  // User 12-20: when the weapon already holds a keyword, the bearer may keep it
  // ("until you've chosen a new keyword"). Last option; closing the menu also keeps it.
  const keepIdx = held ? options.length : -1;
  if (held) options.push({ label: `Keep ${held.label ?? held.keyword}`, icon: null, description: "Your weapon keeps its current keyword" });
  let idx = 0;
  const seam = globalThis.__FU_ADAPT_KEYWORD_TEST;   // runner checks: the label to pick
  if (typeof seam === "string" && seam) {
    const i = options.findIndex((o) => o.label.toLowerCase() === seam.toLowerCase());
    idx = i >= 0 ? i : 0;
  } else if (!(SimMode.active || globalThis.__FU_HARNESS_HEADLESS__ === true || typeof document === "undefined")) {
    const pickRow = {
      ...row,
      menu_title: row.menu_title ?? `${weapon.name}: choose a keyword`,
      menu_subtitle: row.menu_subtitle ?? "Your weapon gains it until its next attack.",
      skip_when_passive: false,
    };
    const { chosenIndices, cancelled } = await selectMenuPicks(pickRow, ctx, options);
    // Closing the menu keeps the held keyword; with none held, "choose one" takes the first.
    idx = (!cancelled && Number.isInteger(chosenIndices?.[0])) ? chosenIndices[0] : (held ? keepIdx : 0);
  }
  if (held && idx === keepIdx) {
    log(`skill-effects.adapt_weapon_keyword: ${actor.name}'s ${weapon.name} keeps "${held.label ?? held.keyword}"`);
    return { ok: true, kind: "adapt_weapon_keyword", applied: [], kept: true, keyword: String(held.keyword), label: String(held.label ?? held.keyword), weaponName: weapon.name };
  }
  const pick = list[idx] ?? list[0];
  const value = { keyword: String(pick.keyword), label: String(pick.label ?? pick.keyword), key: pick.key ?? null };
  try {
    await weapon.setFlag(AK.NS, AK.ADAPT_FLAG, value);
  } catch (e) {
    warn("skill-effects.adapt_weapon_keyword: setFlag failed", e);
    return { ok: false, kind: "adapt_weapon_keyword", reason: "write-failed" };
  }
  log(`skill-effects.adapt_weapon_keyword: ${actor.name}'s ${weapon.name} gains "${value.label}"${held ? ` (was "${held.label ?? held.keyword}")` : ""}`);
  return { ok: true, kind: "adapt_weapon_keyword", applied: [weapon.uuid], keyword: value.keyword, label: value.label, weaponName: weapon.name };
}

// ── transform_weapon ─────────────────────────────────────────────────────
//
// Transform the weapon that carries this row (its CSB container; else the
// reactor's main hand) to another form — the same write the Equipment card's
// form chips make (equipment-swap.applyWeaponForm: activeForm flag +
// creature_transforms_weapon) — and spend that weapon's free transform for the
// round (transformFreeUsedRound), so a transform before the action and one after
// it share ONE allowance. Gunblade's "before OR after an action" (the Transform
// keyword) uses it from a turn_end ask row (2026-11-21).
// Row fields: weapon_form ("next" = cycle, default; or a form index),
//   spend_free_transform (default true).
async function applyTransformWeaponEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "transform_weapon", skipped: true };
  const actor = ctx.reactorActor ?? null;
  if (!actor) return { ok: false, kind: "transform_weapon", reason: "no-actor" };
  const { applyWeaponForm, weaponSlotOfItem, weaponFormCount } = await import("./equipment-swap.js");
  const cid = String(ctx.skill?.system?.container ?? "").trim();
  const carrier = cid ? (actor.items?.get?.(cid) ?? null) : null;
  const slot = carrier ? weaponSlotOfItem(actor, carrier) : "main";
  if (!slot) return { ok: false, kind: "transform_weapon", reason: "weapon-not-in-hand" };
  const item = carrier ?? null;
  const n = weaponFormCount(actor, slot);
  if (n < 2) return { ok: false, kind: "transform_weapon", reason: "no-forms" };
  const cur = Number(item?.flags?.["fabula-ultima-companion"]?.activeForm ?? 0) || 0;
  const raw = String(row.weapon_form ?? "next").trim().toLowerCase();
  const to = raw === "next" || raw === "" ? (cur + 1) % n : Math.max(0, Math.min(n - 1, Number(raw) | 0));
  const r = await applyWeaponForm(actor, slot, to);
  const spend = !(row.spend_free_transform === false || String(row.spend_free_transform ?? "").trim().toLowerCase() === "false");
  const round = Number(ctx.dCombat?.round ?? ctx.director?.dCombat?.round ?? 0) || 0;
  if (r.changed && spend) {
    const it = actor.items?.find?.((i) => i.name === r.weaponName && !i.system?.container) ?? item;
    try { await it?.setFlag?.("fabula-ultima-companion", "transformFreeUsedRound", round); } catch (e) { warn("skill-effects.transform_weapon: free-use stamp failed", e); }
  }
  log(`skill-effects.transform_weapon: ${actor.name}'s ${r.weaponName ?? "weapon"} → ${r.formLabel ?? to} (${r.changed ? "changed" : "unchanged"})`);
  return { ok: true, kind: "transform_weapon", changed: !!r.changed, formIdx: to, formLabel: r.formLabel ?? null, weaponName: r.weaponName ?? null };
}

// ── timed_strikes ────────────────────────────────────────────────────────
//
// N weapon strikes on the target(s), each scaled by a timing gauge the ACTING
// player plays (Lionheart's Renzokuken, 2026-11-21). No accuracy roll: the move
// is auto-hit (never misses, never crits). Per strike:
//   round(swing × strike_hit_mult) on a TRIGGER, round(swing × strike_miss_mult)
//   otherwise; a perfect set adds a finisher round(swing × finisher_mult).
// swing = the caster's main-hand weapon damage with HR = half the higher of the
// active form's two current accuracy dice (floored; user ruling 2026-11-21 —
// there is no roll), with the caster's flat outgoing bonuses (extra_damage_mod_* — Powerful Shot etc.)
// folded in ONCE. Each strike is then dealt with damage_skip_outgoing, so those
// bonuses are never re-added per strike; affinity (VU/RS/IM/AB), damage
// reduction and weapon efficiency still apply to every strike. An optional
// strike_swing formula replaces the computed swing.
// Row fields: strike_count, strike_hit_mult, strike_miss_mult, finisher_mult,
//   finisher_label, gauge_title, gauge_sweep_ms, gauge_zone ("70-92"),
//   gauge_gap_ms, auto_rate (0.7), damage_element (blank = weapon element),
//   strike_swing (formula, optional), target_ref (default action_targets).
// The gauge: timed-strike-gauge.js (player client judges; auto at auto_rate in
// the sim or without an active player). Result stashed on
// ctx.payload._chainVars.timed_strike_hits / _total for later chain rows.
async function applyTimedStrikesEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "timed_strikes", skipped: true };
  const R = await import("./timed-strikes-rules.js");
  const cfg = R.readTimedStrikeConfig(row);
  const caster = ctx.reactorActor ?? ctx.liveAttacker ?? null;
  if (!caster) return { ok: false, kind: "timed_strikes", reason: "no-caster" };
  const targetRef = row.target_ref || "action_targets";
  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok || !targetResult.tokens?.length) {
    return { ok: false, kind: "timed_strikes", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  }

  // ── swing (computed once) ──
  const { weapon, element, rangeKind, weaponKey, swing, swingParts, hr } = computeTimedStrikeSwing(row, caster, ctx.payload, ctx.skill, ctx.dCombat?.round ?? 0);
  log(`skill-effects.timed_strikes: ${caster.name} swing ${swing} (HR ${hr} [${weapon?.A1}/${weapon?.A2}], weapon ${weapon?.name ?? "none"} +${weapon?.damageBonus ?? 0}`
    + `${swingParts.length ? `, outgoing ${swingParts.map((p) => `${p.source}:${p.amount}`).join(" ")}` : ""}) ${element} ${rangeKind ?? "-"} ${weaponKey ?? "-"}`);

  const strikeRow = (amount, label) => ({
    effect_kind: "deal_damage", effect_label: label, damage_amount: String(amount), damage_element: element,
    damage_cause: "damage", damage_range: rangeKind ?? "", damage_weapon_type: weaponKey ?? "", damage_skip_outgoing: true,
    target_ref: targetRef, attacker_name: caster.name,
  });
  const alive = () => targetResult.tokens.some((t) => (readPropNum(t.actor, ["current_hp", "hp"]) ?? 0) > 0);
  const strikes = [];
  let total = 0;
  let ctl = null;
  const deal = async (amount, label, meta) => {
    if (amount <= 0 || !alive()) { strikes.push({ ...meta, amount, dealt: 0, skipped: true }); return; }
    const sr = strikeRow(amount, label);
    const r = await dealDamageApply(sr, ctx, describeDealDamage(sr, ctx));
    const dealt = (r?.applied ?? []).reduce((s, a) => s + (Number(a.ruled ?? a.amount) || 0), 0);
    total += dealt;
    strikes.push({ ...meta, amount, dealt, affinity: (r?.applied ?? []).map((a) => a.affinity).join("/") });
    try { ctl?.setTotal?.(total); } catch (_) {}
  };

  // ── the gauge ──
  const sim = SimMode.active;
  const ownerUserId = sim ? null : (ctx.remotePrompt?.targetUserId ?? null);
  const owner = ownerUserId ? game.users?.get(ownerUserId) : null;
  const presentation = sim ? SimMode.config?.pace === "watch" : (typeof document !== "undefined");
  const { runTimedStrikeGauge } = await import("./timed-strike-gauge.js");
  // who stands where, for the cinematic every client plays (timed-strike-cinematic.js)
  const tokId = (t) => t?.id ?? t?.document?.id ?? null;
  let casterTokenId = tokId(ctx.reactorToken) ?? tokId(ctx.casterToken);
  if (!casterTokenId) { try { casterTokenId = tokId((await resolveTargetRef("self", ctx))?.tokens?.[0]); } catch (_) { casterTokenId = null; } }
  // the game's combo counter ("N HIT / X DAMAGE", as the approved mockup shows it) over the strikes:
  // a timed_strikes skill has no damage formula, so the action itself never opens its window
  let hc = null;
  if (presentation) {
    try {
      hc = await import("./hit-counter.js");
      const disp = Number(caster.getActiveTokens?.()?.[0]?.document?.disposition ?? 1);
      hc.beginHitCounter({ id: `tsg-${casterTokenId ?? caster.id}`, side: disp === -1 ? "enemy" : "party" });
    } catch (e) { hc = null; warn("skill-effects.timed_strikes: hit counter begin threw", e); }
  }
  const run = await runTimedStrikeGauge({
    ownerUserId: (owner && !owner.isGM) ? ownerUserId : null,
    presentation,
    spec: { title: cfg.title || ctx.skill?.name || "Timed strikes", icon: ctx.skill?.img ?? null, actorName: caster.name,
      count: cfg.count, sweepMs: cfg.sweepMs, zone: cfg.zone, gapMs: cfg.gapMs, autoRate: cfg.autoRate,
      casterTokenId, targetTokenIds: targetResult.tokens.map(tokId).filter(Boolean), sceneId: canvas?.scene?.id ?? null,
      finisher: cfg.finisherMult > 0, finisherLabel: cfg.finisherLabel || null },
    onStrike: async (i, hit) => {
      await deal(R.strikeDamage(swing, hit, cfg), `${row.effect_label ?? "timed"}_s${i + 1}`, { i, hit });
    },
  });
  ctl = run.ctl;
  try { ctl?.setTotal?.(total); } catch (_) {}
  const hits = run.hits.filter(Boolean).length;
  let finisher = null;
  if (hits >= cfg.count && cfg.finisherMult > 0) {
    // the finisher's wind-up plays on every client; its damage lands on the hit
    try { await ctl?.finisher?.({ label: cfg.finisherLabel || null }); } catch (e) { warn("skill-effects.timed_strikes: finisher cue threw", e); }
    await deal(R.finisherDamage(swing, cfg), `${row.effect_label ?? "timed"}_finisher`, { i: cfg.count, hit: true, finisher: cfg.finisherLabel || "Finisher" });
    finisher = strikes[strikes.length - 1];
  }
  const tier = R.tierOf(hits, cfg.count);
  try { hc?.endHitCounter?.({ id: `tsg-${casterTokenId ?? caster.id}` }); } catch (_) {}
  try { await ctl?.finish?.({ tier, total }); } catch (e) { warn("skill-effects.timed_strikes: finish threw", e); }
  log(`skill-effects.timed_strikes: ${caster.name} ${ctx.skill?.name ?? ""} — ${tier} ${hits}/${cfg.count} (${run.judgedBy}) swing ${swing}: `
    + strikes.map((s) => `${s.finisher ? s.finisher : `#${s.i + 1}`}${s.hit ? "T" : "-"}=${s.amount}>${s.dealt}${s.affinity ? `[${s.affinity}]` : ""}`).join(" ")
    + ` total ${total}`);
  try {
    ctx.payload = ctx.payload ?? {};
    ctx.payload._chainVars = { ...(ctx.payload._chainVars ?? {}), timed_strike_hits: hits, timed_strike_total: total };
  } catch (_) {}
  return { ok: true, kind: "timed_strikes", swing, hits, count: cfg.count, tier, total, strikes, finisher, judgedBy: run.judgedBy };
}

async function applyNotifyEffect(row, ctx) {
  const message = String(row.notify_message ?? "").trim();
  const type = String(row.notify_type ?? "info").trim().toLowerCase();
  const abort = row.notify_abort === undefined ? true : !!row.notify_abort;
  if (message && type === "card") {
    if (ctx?.captureMode || ctx?.mode === "preview" || ctx?.isPassive) return { ok: true, kind: "notify", message, abort, skipped: true };
    const casterToken = ctx.reactorToken
      ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === ctx.reactorActor?.uuid)?.document
      ?? null;
    // The carrier's picture: a damage-reaction follow-up passes it as
    // `carrierImg` (it runs with no skill); any other chain has its skill.
    const icon = ctx?.carrierImg ?? ctx?.skill?.img ?? null;
    try {
      const { enqueuePassiveCard } = await import("./passive-card-ui/director-passive-card-ui.js");
      await enqueuePassiveCard({ title: message, casterToken, icon, mode: "force" });
    } catch (e) { warn("skill-effects.notify: passive card failed", e); }
    return { ok: true, kind: "notify", message, abort };
  }
  if (message) {
    const headless = ctx.isPassive || typeof ui === "undefined" || !ui?.notifications;
    if (headless) {
      log(`skill-effects.notify: ${message}`);
    } else {
      const fn = ui.notifications[type] ? type : "info";
      try { ui.notifications[fn](message); } catch { /* non-fatal */ }
    }
  }
  return { ok: true, kind: "notify", message, abort };
}

// ── show_traits ──────────────────────────────────────────────────────────
// The system message panel (FU.SystemMessage, every client) lists each target's Traits (actor props.traits, HTML → text):
// "Rakshasa's Traits: brutal, proud, hungry". Predictable! shows what the Loremaster read before choosing the action.
async function applyShowTraitsEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "show_traits", skipped: true };
  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  const lines = [];
  for (const t of tr?.tokens ?? []) {
    const a = t?.actor ?? t?.document?.actor ?? null;
    if (!a) continue;
    const raw = String(a.system?.props?.traits ?? "");
    const text = raw.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    const name = String(t?.name ?? a.name ?? "").replace(/[{}]/g, "");
    lines.push(text ? `{w:${name}}'s Traits: ${text.replace(/[{}]/g, "")}` : `{w:${name}} shows no Traits.`);
  }
  if (!lines.length) return { ok: true, kind: "show_traits", shown: 0 };
  try {
    const SM = globalThis.FU?.SystemMessage;
    if (SM?.broadcast) SM.broadcast(lines); else log(`skill-effects.show_traits: ${lines.join(" | ")}`);
  } catch (e) { warn("skill-effects.show_traits: system message failed", e); }
  return { ok: true, kind: "show_traits", shown: lines.length };
}

// ── show_species ─────────────────────────────────────────────────────────
// The system message panel (every client) names each target's Species: "Rakshasa is a Demon." Genoclepsis
// ("you learn their Species"). Same panel as show_traits.
async function applyShowSpeciesEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "show_species", skipped: true };
  const tr = await resolveTargetRef(row.target_ref || "trigger_subject", ctx);
  const lines = speciesLines(tr?.tokens ?? []);
  if (!lines.length) return { ok: true, kind: "show_species", shown: 0 };
  try {
    const SM = globalThis.FU?.SystemMessage;
    if (SM?.broadcast) SM.broadcast(lines); else log(`skill-effects.show_species: ${lines.join(" | ")}`);
  } catch (e) { warn("skill-effects.show_species: system message failed", e); }
  SimMode.note?.("species", lines.join(" | ").replace(/[{}]|w:/g, ""));
  return { ok: true, kind: "show_species", shown: lines.length };
}

// ── delay ────────────────────────────────────────────────────────────────
//
// Pause the chain for `delay_ms` milliseconds (number or formula) so multi-step
// / repeated effects play out one at a time instead of landing simultaneously —
// e.g. Starfall's 3 comets read as three hits when a `delay` sits between the
// repeated damage steps. Composable: drop it anywhere in a chain's step list.
// Skipped in capture/preview (no real timeline to space out) and clamped to 5s
// so a mis-typed value can't wedge the resolve loop.
async function applyDelayEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "delay", skipped: true };
  let ms = 0;
  const raw = String(row.delay_ms ?? "").trim();
  if (raw) {
    const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
    const resolver = buildSkillResolver({ actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    ms = Math.floor(Number(evaluateFormula(raw, resolver, 0)) || 0);
  }
  ms = Math.max(0, Math.min(5000, ms));
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  return { ok: true, kind: "delay", ms };
}

// ── summon_hidden reveal ───────────────────────────────────────────────────
// A summon_hidden token spawns at alpha 0 flagged REVEAL_AFTER_ANIM; the play_animation that targets it shows it when
// the cinematic ends. The fallback shows it anyway after REVEAL_FALLBACK_MS (no animation row, a skipped or hung
// cinematic), so a summon can never stay invisible. GM writes only.
const REVEAL_AFTER_ANIM = "revealAfterAnim";
const REVEAL_FALLBACK_MS = 20000;
async function revealAfterAnim(tokenUuids) {
  if (!game.user?.isGM) return;
  for (const uuid of tokenUuids ?? []) {
    try {
      const doc = await fromUuid(uuid);
      if (!doc?.getFlag?.(FLAG_NS, REVEAL_AFTER_ANIM)) continue;
      await doc.update({ alpha: 1, [`flags.${FLAG_NS}.-=${REVEAL_AFTER_ANIM}`]: null });
    } catch (e) { warn("skill-effects: summon reveal failed", uuid, e); }
  }
}
function scheduleRevealFallback(uuid) { setTimeout(() => { revealAfterAnim([uuid]); }, REVEAL_FALLBACK_MS); }

// ── play_animation ─────────────────────────────────────────────────────────
//
// Play a referenced skill's authored `animation_script` cinematic from the effect
// engine. This is the bridge that lets a REACTION (notably a round_end guest
// action) show the SAME cinematic a normal turn action would — the FSM ANIMATION
// state is only reached by card-driven turns, so reaction-fired effects otherwise
// get only the damage-number floats. `action_ref` (an existing effect-row column,
// reused here) names the skill whose animation to play: a skill NAME on the
// reactor actor, or a full Item UUID. Caster = the reactor's token; targets =
// `target_ref` (the same tokens a following deal_damage will hit). AWAITS the
// animation's damage-timing gate (oni:animationEnd / offset), so authoring a
// chain [play_animation, deal_damage] lands the hit at the script's impact
// moment, exactly like a turn action. No-op in capture/preview; never breaks the
// chain on failure (a missing/blank script just skips).
async function applyPlayAnimationEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "play_animation", skipped: true };
  const reactor = ctx.reactorActor ?? null;
  // "<skill>#<variant>" picks one take of a multi-take script (Bane Oils#slow:beast);
  // the script reads it as payload.variant. No "#" = the default take, as before.
  const rawRef = String(row.action_ref ?? "").trim();
  const hashAt = rawRef.indexOf("#");
  const ref = hashAt >= 0 ? rawRef.slice(0, hashAt).trim() : rawRef;
  // {var} in the variant = that chain var (Gamble: "self#en_gamble:r9:e{gelem}"), like free_anim_ref
  const cv = ctx.payload?._chainVars ?? {};
  const variant = hashAt >= 0 ? rawRef.slice(hashAt + 1).replace(/\{([a-z0-9_]+)\}/gi, (_m, k) => String(cv[k] ?? cv[k.toLowerCase()] ?? "")).trim() || null : null;
  // "self" = the skill running this chain (the move plays its own take at this point of the chain)
  let skillUuid = ref === "self" ? (ctx.skill?.uuid ?? null) : /Item\./.test(ref) ? ref : null;
  if (!skillUuid && ref && reactor) skillUuid = reactor.items?.getName?.(ref)?.uuid ?? null;
  if (!skillUuid) return { ok: true, kind: "play_animation", skipped: true, reason: "no-skill-ref" };

  // A move that replaces the attack's animation has already played as the attack (attack-takeover.js): never a second
  // time. When the weapon kept its own animation (Chain, cinematic), only the move's effect plays here.
  let impactPicks;
  {
    const { playAnimationVerdict } = await import("./attack-takeover.js");
    const item = await fromUuid(skillUuid).catch(() => null);
    const verdict = playAnimationVerdict(item, ctx, ctx.director ?? null);
    if (verdict === "skip") return { ok: true, kind: "play_animation", skipped: true, reason: "takeover" };
    if (verdict === "impact") impactPicks = ctx.menuPicks ?? null;
  }

  const casterTokenUuid = ctx.reactorToken?.uuid
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === reactor?.uuid)?.document?.uuid
    ?? null;

  let targetTokenUuids = [];
  try {
    const tr = await resolveTargetRef(row.target_ref, ctx);
    targetTokenUuids = (tr?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean);
  } catch (e) { /* a caster-only animation is still fine */ }

  // JRPG cinematic etiquette, matching the ANIMATION state's. state-handlers
  // hides the Dominance Crests, aspect auras and brand marks in
  // Animation.onEnter and restores them in onExit/onAbort -- but a chain-fired
  // play_animation NEVER ENTERS that state, so a Zero Power launched from
  // inside its own branch (Fafnir's Cruel Ultimatum is the first) played its
  // whole cinematic with the crest still painted over it.
  //
  // Restored when the FULL cinematic ends, not at the damage gate: the gate
  // is the impact and the shot usually runs on past it.
  let restoreOverlays = null;
  try {
    const mods = await Promise.all([
      import("./domination-crest.js"),
      import("./aspect-aura.js"),
      import("./brand-mark.js"),
      import("../tfa/tfa-layers.js"),
    ]);
    const [crest, aura, mark, tfa] = mods;
    const set = (hidden) => {
      try { crest.emitCrestsHidden(hidden); } catch {}
      try { aura.emitAurasHidden(hidden); } catch {}
      try { mark.emitMarksHidden(hidden); } catch {}
      try { tfa.emitTfaLayersHidden(hidden); } catch {}
    };
    set(true);
    restoreOverlays = () => set(false);
  } catch (e) { warn("skill-effects.play_animation: overlay hide unavailable", e); }

  try {
    const anim = await import("./director-animation.js");
    const res = await anim.playSkillAnimation({ skillUuid, casterTokenUuid, targetTokenUuids, variant, ...(impactPicks !== undefined ? { impactPicks } : {}) });
    // playSkillAnimation RETURNS at the damage gate (drop-stop) so a following
    // deal_damage lands at impact. But the full cinematic (return-home motion) is
    // still playing — stash its end-promise so the reaction dispatcher waits for
    // the WHOLE animation before advancing the round (see firePreAcceptedCandidate).
    if (res?.endPromise) {
      if (!Array.isArray(ctx.pendingAnimations)) ctx.pendingAnimations = [];
      ctx.pendingAnimations.push(res.endPromise);
    }
    // summon_hidden tokens among the targets appear when the whole cinematic has ended (not at the gate)
    if (res?.endPromise) Promise.resolve(res.endPromise).finally(() => revealAfterAnim(targetTokenUuids));
    else revealAfterAnim(targetTokenUuids);
    if (restoreOverlays) {
      // Hang the restore off the end-promise so the overlays come back when
      // the cinematic actually finishes. finally() so a rejected or aborted
      // animation cannot leave the crest hidden for the rest of the fight.
      if (res?.endPromise) Promise.resolve(res.endPromise).finally(restoreOverlays);
      else restoreOverlays();
    }
    return { ok: true, kind: "play_animation", played: !!res?.played };
  } catch (e) {
    warn("skill-effects.play_animation: threw", e);
    revealAfterAnim(targetTokenUuids);
    try { if (restoreOverlays) restoreOverlays(); } catch {}
    return { ok: true, kind: "play_animation", played: false, reason: "threw" };
  }
}

// ── play_pose ──────────────────────────────────────────────────────────────
//
// Show a battler pose (battler-pose.js) on the `target_ref` tokens — the reactor's
// own token when blank. Lets a chain stage a body beat the engine would not show
// by itself: Life Charm fires on creature_defeated BEFORE the KO marker exists, so
// it plays "ko" here, and "idle" releases that held KO once the revive heals.
// Held poses (ko / leap / fly) stay until released; one-shots hand back on their
// own. No pose art = nothing shown (the fallback), never a chain failure.
async function applyPlayPoseEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "play_pose", skipped: true };
  const pose = String(row.pose_name ?? "").trim().toLowerCase();
  if (!pose) return { ok: true, kind: "play_pose", skipped: true, reason: "no-pose" };

  let tokenUuids = [];
  if (String(row.target_ref ?? "").trim()) {
    try {
      const tr = await resolveTargetRef(row.target_ref, ctx);
      tokenUuids = (tr?.tokens ?? []).map((t) => t?.uuid ?? t?.document?.uuid).filter(Boolean);
    } catch (e) { warn("skill-effects.play_pose: target_ref threw", e); }
  } else {
    const reactor = ctx.reactorActor ?? null;
    const own = ctx.reactorToken?.uuid
      ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === reactor?.uuid)?.document?.uuid;
    if (own) tokenUuids = [own];
  }
  if (!tokenUuids.length) return { ok: true, kind: "play_pose", skipped: true, reason: "no-tokens" };

  try {
    const { emitBattlerPose } = await import("./battler-pose.js");
    const { HOLD } = await import("./battler-pose-rules.js");
    for (const tokenUuid of tokenUuids) emitBattlerPose({ tokenUuid, pose, hold: HOLD.has(pose) });
    return { ok: true, kind: "play_pose", pose, count: tokenUuids.length };
  } catch (e) {
    warn("skill-effects.play_pose: threw", e);
    return { ok: true, kind: "play_pose", played: false, reason: "threw" };
  }
}

// ── gauge fill heal ────────────────────────────────────────────────────────
// gauge.js regenPct: the bearer recovers `amount` HP through the grant path (heal numbers,
// NPC HP bar, recovery ledger). Self-grant: the bearer is its own source.
export async function gaugeFillHeal(tokenUuid, amount, label = "Gauge") {
  if (!tokenUuid || !(amount > 0)) return null;
  const tokenDoc = await fromUuid(tokenUuid).catch(() => null);
  if (!tokenDoc?.actor) return null;
  const director = getActiveBdDirector() ?? null;
  const ctx = { mode: "apply", reactorToken: tokenDoc, reactorActor: tokenDoc.actor, director,
    dCombat: director?.dCombat ?? null, sourceLabel: label };
  return grantApply({ effect_label: `${label} (fill heal)`, target_ref: "self" }, ctx,
    { resource: "hp", targetRef: "self", amount: Math.round(amount) });
}

// ── start_gauge ────────────────────────────────────────────────────────────
//
// Put a gauge (gauge.js) on the target_ref creatures (self when blank): a bar they
// fill without spending turns that sets off action_ref when ready. Deva's
// Overdrive: { effect_kind: "start_gauge", action_ref: "Fists of Fury",
// gauge_release: "round_end", gauge_at_round_end: "always", gauge_lock: true,
// gauge_target_focus: "lowest_hp_pct" }. Fill / release options: gauge-rules.js.
async function applyStartGaugeEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "start_gauge", skipped: true };
  if (!String(row.action_ref ?? "").trim()) return { ok: false, kind: "start_gauge", reason: "no-action-ref" };
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "start_gauge", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  const { startGauge } = await import("./gauge.js");
  const dc = getActiveBdDirector()?.dCombat ?? null;
  const round = dc?.round ?? null;
  let clock = null;
  try { if (dc) clock = (await import("./cast-x.js")).roundClockNow(dc); } catch (e) { warn("skill-effects.start_gauge: no round clock", e); }
  const applied = [];
  for (const token of tr.tokens) {
    const actor = token?.actor;
    if (!actor) continue;
    try {
      const g = await startGauge(actor, row, { tokenUuid: token?.uuid ?? token?.document?.uuid ?? null, round, clock });
      if (g) applied.push(actor.uuid);
    } catch (e) { warn(`skill-effects.start_gauge: threw on ${actor?.name}`, e); }
  }
  return { ok: true, kind: "start_gauge", applied };
}

// ── Conflict-event modifiers — a battlefield rule that changes a number ──────
//
// The active conflict event's `modifiers` (conflict-event-registry.js), read at
// the two places a number is decided: apply_ae's stack count and deal_damage's
// status tick. Sylphid Blaze: { statusCharges: { Burn: 1 }, statusDamage: { Burn: 1.1 } }.
// Neutral (0 / 1) out of combat, with `none`, or when the event names nothing.
let _conflictRuntime = null;
async function conflictEventModifier(ctx, kind, statusName) {
  const neutral = kind === "statusDamage" ? 1 : 0;
  try {
    const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
    const director = ctx?.director ?? bd?.getActiveDirector?.() ?? null;
    if (!director?.dCombat) return neutral;
    _conflictRuntime ??= await import("../conflict-event/conflict-event-runtime.js");
    return _conflictRuntime.conflictStatusModifier(director, kind, statusName);
  } catch (e) {
    warn("skill-effects: conflict-event modifier lookup failed — neutral", e);
    return neutral;
  }
}

// ── conflict_event_action — a skill asks the active conflict event to act ────
//
//   { effect_kind: "conflict_event_action",
//     conflict_action: "adjust_countdown",  // a name the event's `actions` offers
//     conflict_amount: "-2",                // number or formula, read by the action
//     target_ref: "action_targets" }
//
// The action name may be followed by `key=value` options, which reach the action
// as `request.options`: "destroy refund=max_only" asks Soul Tithe to destroy the
// targeted fragments with only their Max HP returned (Nidhogg's Soul Devour). A
// bare name sends `options: {}`, so every existing row reads as before.
//
// The event owns the state (a Crystal's countdown lives on its AE), so a skill
// never writes it directly. It waits for any cinematic an earlier row of the same
// chain left running: `reveal` removes the very token that cinematic is playing on.
export function parseConflictActionText(text) {
  const [name = "", ...rest] = String(text ?? "").trim().split(/\s+/);
  const options = {};
  for (const part of rest) {
    const at = part.indexOf("=");
    if (at > 0) options[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return { action: name, options };
}

async function applyConflictEventActionEffect(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "conflict_event_action", skipped: true };
  const { action, options } = parseConflictActionText(row.conflict_action);
  if (!action) return { ok: false, kind: "conflict_event_action", reason: "no-action" };
  if (Array.isArray(ctx.pendingAnimations) && ctx.pendingAnimations.length) {
    await Promise.allSettled(ctx.pendingAnimations);
  }
  const tr = await resolveTargetRef(row.target_ref || "self", ctx);
  let amount = 0;
  const rawAmount = String(row.conflict_amount ?? "").trim();
  if (rawAmount) {
    const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
    amount = Number(evaluateFormula(rawAmount, buildSkillResolver({ actor: ctx.reactorActor ?? null, payload: ctx.payload ?? null, skill: ctx.skill ?? null, round: ctx.dCombat?.round ?? 0 }), 0)) || 0;
  }
  const director = ctx.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
  const { runConflictEventAction, conflictEventOffersAction } = await import("../conflict-event/conflict-event-runtime.js");
  // No event in play / no such action is a legal state (a chain such as Crystal Disguise runs on):
  // ok:true, skipped. Only a handler that RAN and reported failure (false / threw) stops the chain.
  if (!conflictEventOffersAction(director, action)) return { ok: true, kind: "conflict_event_action", skipped: true, applied: [] };
  const done = await runConflictEventAction(director, action, { tokens: tr?.tokens ?? [], amount, options, row, effectCtx: ctx });
  if (!done) return { ok: false, kind: "conflict_event_action", reason: "action-not-run", applied: [] };
  return { ok: true, kind: "conflict_event_action", applied: [action] };
}

// Data-only kinds (adjust_damage / redirect_target / adjust_accuracy) return ok
// without acting — their real work happens earlier (computeSenderDamageBonuses /
// resolveDamageReactions / card-mutations at the CONFIRM write site); ok keeps
// the chain running so downstream cost steps still fire ([[consume-last-in-chain]]).
// trigger_opportunity — offer the caster N Opportunity picks via the ONI
// OpportunitySystem (the same wheel a crit raises). `count` (formula, default 1)
// = how many; `distinct:true` removes already-chosen options from later wheels
// (RAW "the same Opportunity cannot be chosen twice"). The dramatic intro plays
// ONCE (first pick); picks 2..N chain straight into the wheel. A decline stops
// the run (the resource cost is already paid by the action). First consumer:
// Hina's "Zero Power: A Million Possibility" (count 3, distinct).
async function applyTriggerOpportunityEffect(row, ctx) {
  const actor = ctx.casterActor ?? ctx.reactorActor ?? null;
  if (!actor) return { ok: false, kind: "trigger_opportunity", reason: "no-actor" };
  const oppSys = globalThis.ONI?.OpportunitySystem;
  if (!oppSys?.offer) {
    warn("skill-effects.trigger_opportunity: OpportunitySystem not available");
    return { ok: false, kind: "trigger_opportunity", reason: "no-opportunity-system" };
  }
  const resolver = buildSkillResolver({ actor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
  const count = Math.max(1, Math.floor(Number(evaluateFormula(String(row.count ?? "1"), resolver, 1)) || 1));
  const distinct = row.distinct === true || String(row.distinct ?? "").trim().toLowerCase() === "true";
  const title = String(row.opportunity_title ?? "").trim() || null;

  const excludeIds = [];
  const picked = [];
  for (let i = 0; i < count; i++) {
    const res = await oppSys.offer({
      actorUuid: actor.uuid,
      actorName: actor.name,
      source: "skill",
      context: { source: "trigger_opportunity", skill: ctx.skill?.name ?? null, index: i, total: count },
      excludeIds: distinct ? [...excludeIds] : [],
      announce: i === 0,   // dramatic intro once; subsequent picks chain in
      title,
      // Fired during a battle, the offer ends with it (director-boot stop).
      battleBound: !!globalThis.FUCompanion?.api?.experimental?.battleDirector?.isRunning?.(),
    }).catch((e) => { warn("skill-effects.trigger_opportunity: offer threw", e); return { cancelled: true }; });
    if (res?.cancelled || !res?.optionId) break;   // a decline ends the run
    picked.push(res.optionId);
    if (distinct) excludeIds.push(res.optionId);
  }
  log(`skill-effects.trigger_opportunity: ${picked.length}/${count} opportunit(ies) resolved for ${actor.name} [${picked.join(", ")}]`);
  return { ok: picked.length > 0, kind: "trigger_opportunity", count: picked.length, picked };
}

// ── effect_kind: "weapon_read" ───────────────────────────────────────────────
// "It learns the weapon you just hit it with." A least-recently-used window over
// weapon-efficiency lanes: attacking with family X drops X's efficiency to the
// floor and lets every OTHER lane recover one step, so a lane only returns to
// full once `read_window` DIFFERENT families have been shown. Rakshasa's
// Adaptive Defense; see docs/rakshasa-design-proposal.md §4.
//
// WHY THIS IS CODE AND NOT AUTHORED ROWS
// The declarative layer has no ordered-list or counter-arithmetic primitive, so
// expressing the window in data needs four tier AEs per lane plus a step-down row
// per (lane x tier) across two triggers — ~100 rows for ten lanes, none of which
// the reaction linter can check for ordering errors. This is ~70 lines, is a pure
// state transition over one flag, and any future "it adapts to X" monster is one
// authored row.
//
// STATE lives in ONE actor flag (`weaponReads`: family -> freshness counter) and
// the derived `<family>_ef` props are rewritten from it on every read. Deriving
// the whole table each time rather than nudging one lane is deliberate: the other
// lanes moved too, and a table that only refreshed the attacked lane drifts out of
// step with its own counters within two swings.
//
// Fields:
//   read_window  — how many OTHER families fully clear a lane (default 4)
//   read_curve   — comma list, counter=window..1 -> EF%. Default "25,40,60,80".
//                  Counter 0 (cleared) is always 100.
//   read_evict   — "0"/"false" freezes recovery: nothing steps down, so lanes only
//                  ever fall. That is how a Crisis phase that stops forgetting is
//                  authored — a second row gated on Crisis, not a second mechanic.
//
// ⚠ Values are floored at 1, never 0. `readWeaponEfficiency` (snapshot.js:125)
// treats a stored 0 as 100 while apply-damage-core honours it, so a 0 lane would
// behave differently depending on which damage path fired.
// (WEAPON_READ_FAMILIES comes from weapon-read-family.js.)

// Which lane did this attack come from? The rule (item → payload.weaponType →
// spell = arcane) lives in weapon-read-family.js so it can be unit-tested; this
// only looks the weapon item up. Returns null when nothing resolves, so the row
// fails CLOSED rather than charging some arbitrary lane.
async function resolveWeaponReadFamily(payload) {
  let itemProps = null;
  const uuid = String(payload?.weaponUuid ?? "").trim();
  if (uuid) {
    try { itemProps = (await fromUuid(uuid))?.system?.props ?? null; } catch (_e) { itemProps = null; }
  }
  return weaponReadFamilyOf(payload, itemProps);
}

function weaponReadEfficiency(counter, window, curve) {
  if (!(counter > 0)) return 100;
  const idx = Math.min(Math.max(window - counter, 0), curve.length - 1);
  const v = Number(curve[idx]);
  return Number.isFinite(v) ? Math.max(1, v) : 100;
}

async function applyWeaponReadEffect(row, ctx) {
  const actor = ctx.reactorActor ?? ctx.casterActor ?? null;
  if (!actor) { warn("skill-effects.weapon_read: no reactor actor"); return { ok: false, kind: "weapon_read" }; }

  const family = await resolveWeaponReadFamily(ctx.payload);
  if (!family) {
    log("skill-effects.weapon_read: no weapon family on the payload — no read (fails closed)");
    return { ok: false, kind: "weapon_read", reason: "no_family" };
  }

  const window = Math.max(1, Math.floor(Number(row.read_window ?? 4) || 4));
  const curve = String(row.read_curve ?? "25,40,60,80")
    .split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
  if (!curve.length) curve.push(25);

  const evictRaw = String(row.read_evict ?? "1").trim().toLowerCase();
  const evict = !(evictRaw === "0" || evictRaw === "false" || evictRaw === "no");

  const counters = { ...(actor.getFlag?.(FLAG_NS, "weaponReads") ?? {}) };
  const before = Object.fromEntries(Object.entries(counters).map(([k, n]) => [k, weaponReadEfficiency(n, window, curve)]));
  if (evict) {
    for (const k of Object.keys(counters)) {
      if (k !== family && counters[k] > 0) counters[k] -= 1;
    }
  }
  counters[family] = window;

  const props = {};
  for (const [k, n] of Object.entries(counters)) {
    if (!WEAPON_READ_FAMILIES.includes(k)) continue;
    props[`system.props.${k}_ef`] = String(weaponReadEfficiency(n, window, curve));
  }

  // ONE write: the derived props and the state they derive from land together, so
  // a crash can never leave the table disagreeing with its own counters.
  try {
    await actor.update({ ...props, [`flags.${FLAG_NS}.weaponReads`]: counters });
  } catch (e) {
    warn("skill-effects.weapon_read: actor.update failed", e);
    return { ok: false, kind: "weapon_read" };
  }

  const shown = weaponReadEfficiency(counters[family], window, curve);
  log(`skill-effects.weapon_read: ${actor.name} read ${family} -> ${shown}%`
    + `${evict ? "" : " (FROZEN — nothing recovers)"}`
    + `  [${Object.entries(counters).map(([k, n]) => `${k}:${n}`).join(" ")}]`);

  // What the table did, for the passive fallback's beats and System Message
  // lines (passive-anim-rules.js): efficiency DOWN = the owner's resistance UP.
  //   raised  — the read lane dropped (a new read, or a lane read again before it cleared)
  //   maxed   — read again while already at the floor: nothing changed
  //   lowered — the OTHER lanes that recovered a step (resistance down)
  const was = before[family] ?? 100;
  const raised = shown < was;
  const lowered = Object.keys(counters).filter((k) => k !== family && WEAPON_READ_FAMILIES.includes(k)
    && weaponReadEfficiency(counters[k], window, curve) > (before[k] ?? 100));
  return { ok: true, kind: "weapon_read", family, efficiency: shown, frozen: !evict,
    raised, maxed: !raised, lowered };
}

const EFFECT_KIND_DISPATCH = {
  weapon_read:         applyWeaponReadEffect,
  targeting:           applyTargetingEffect,
  trigger_opportunity: applyTriggerOpportunityEffect,
  grant:               grantRun,             // UNIFIED (see grantRun)
  set_resource:        setResourceRun,       // UNIFIED (see setResourceRun)
  apply_ae:            applyApplyAeEffect,
  consume_charge:      consumeChargeRun,     // UNIFIED (see consumeChargeRun)
  chain:               applyChainEffect,
  chance:              applyChanceEffect,
  open_action_menu:    applyOpenActionMenuEffect,
  summon_arcanum:      applySummonArcanumEffect,
  free_action:         applyFreeActionEffect,
  remove_scene_spells: applyRemoveSceneSpellsEffect,
  adjust_charges:      applyAdjustChargesEffect,
  trigger_status:      triggerStatusRun,     // UNIFIED (see triggerStatusRun) — fire a status's tick N×
  prompt_number:       applyPromptNumberEffect,
  prompt_element:      applyPromptElementEffect,
  roll_dice:           applyRollDiceEffect,
  // remove_ae is the canonical spelling; remove_tagged_ae is the same handler
  // under its original name (61 authored rows) and simply passes no ae_template_ref.
  remove_ae:           applyRemoveTaggedAeEffect,
  remove_tagged_ae:    applyRemoveTaggedAeEffect,
  transfer_ae:         applyTransferAeEffect,
  summon:              applySummonEffect,
  take_turn_next:      applyTakeTurnNextEffect,
  modify_turns:        applyModifyTurnsEffect,
  create_bond:         applyCreateBondEffect,
  substitute_cost:     applySubstituteCostEffect,
  consume_resource:    consumeResourceRun,   // UNIFIED (see consumeResourceRun)
  confirm:             applyConfirmEffect,
  leave_combat:        applyLeaveCombatEffect,
  transform_into:      applyTransformIntoEffect,
  set_battle_outcome:  applySetBattleOutcomeEffect,
  clock_advance:       applyClockAdvanceEffect,
  battle_ritual:       applyBattleRitualEffect,   // battle-ritual.js (Rituals during Conflicts)
  conflict_event_action: applyConflictEventActionEffect,
  break_free:          applyBreakFreeEffect,
  reveal_affinities:   applyRevealAffinitiesEffect,
  place_symbol:        applyPlaceSymbolEffect,
  polymorph_revert:    applyPolymorphRevertEffect,
  destroy_summon:      applyDestroySummonEffect,
  add_target:          applyAddTargetEffect,
  save_check:          applySaveCheckEffect,
  contest_check:       applyContestCheckEffect,
  group_check:         applyGroupCheckEffect,
  adjust_grant:        applyAdjustGrantEffect,
  roll_loot_table:     applyRollLootTableEffect,
  // Gourmet's Cooking (gourmet/gourmet-cook.js): Kitchen capture → pay → serve, plus the Strike's on-hit dish.
  gourmet_kitchen:     (row, ctx) => gourmetCook().then((m) => m.runKitchen(row, ctx)),
  gourmet_pay:         (row, ctx) => gourmetCook().then((m) => m.runPay(row, ctx)),
  gourmet_serve:       (row, ctx) => gourmetCook().then((m) => m.runServe(row, ctx)),
  gourmet_anim:        (row, ctx) => gourmetCook().then((m) => m.runAnim(row, ctx)),
  gourmet_dish:        (row, ctx) => gourmetCook().then((m) => m.runDish(row, ctx)),
  // Ace of Cards (ace/ace-play.js): Card Hand capture → pay → animation → set effect; Magic Pair's free attack;
  // Card Vanguard's own action; the Mulligan ask at the end of the Ace's turn.
  ace_hand:            (row, ctx) => acePlay().then((m) => m.runHand(row, ctx)),
  ace_pay:             (row, ctx) => acePlay().then((m) => m.runPay(row, ctx)),
  ace_anim:            (row, ctx) => acePlay().then((m) => m.runAnim(row, ctx)),
  ace_resolve:         (row, ctx) => acePlay().then((m) => m.runResolve(row, ctx)),
  ace_pair:            (row, ctx) => acePlay().then((m) => m.runPair(row, ctx)),
  ace_vanguard:        (row, ctx) => acePlay().then((m) => m.runVanguardPick(row, ctx)),
  ace_turn_end:        (row, ctx) => acePlay().then((m) => m.runTurnEnd(row, ctx)),
  hexer_hex_rec:       (row, ctx) => hexerPlay().then((m) => m.runHexRec(row, ctx)),
  hexer_hex_burst:     (row, ctx) => hexerPlay().then((m) => m.runHexBurst(row, ctx)),
  ace_trap:            (row, ctx) => acePassives().then((m) => m.runTrap(row, ctx)),
  ace_hol:             (row, ctx) => acePassives().then((m) => m.runHighLow(row, ctx)),
  // Slayer (slayer/slayer-rows.js): Protective Strike's cover (one per Slayer, stamped, announced), the approved takes at a
  // chain's ◆ beat, Exploit's invoked Trait in the System Message.
  slayer_cover:        (row, ctx) => import("../slayer/slayer-rows.js").then((m) => m.runCover(row, ctx)),
  slayer_anim:         (row, ctx) => import("../slayer/slayer-rows.js").then((m) => m.runAnim(row, ctx)),
  slayer_trait:        (row, ctx) => import("../slayer/slayer-rows.js").then((m) => m.runTrait(row, ctx)),
  // Monk's Soul Beads (monk/monk-play.js): the bead split (capture) → spend → take → effect; Spiritual Fortress; the turn tick.
  monk_split:          (row, ctx) => monkPlay().then((m) => m.runSplit(row, ctx)),
  monk_pay:            (row, ctx) => monkPlay().then((m) => m.runPay(row, ctx)),
  monk_anim:           (row, ctx) => monkPlay().then((m) => m.runAnim(row, ctx)),
  monk_resolve:        (row, ctx) => monkPlay().then((m) => m.runResolve(row, ctx)),
  monk_fortress:       (row, ctx) => monkPlay().then((m) => m.runFortress(row, ctx)),
  monk_turn_start:     (row, ctx) => monkPlay().then((m) => m.runTurnStart(row, ctx)),
  monk_turn_end:       (row, ctx) => monkPlay().then((m) => m.runTurnEnd(row, ctx)),
  // Tamer (tamer/tamer-play.js): Negotiate / Help Negotiate (clock, price, Pay / Refuse, recruit), Interceptor's spend, Rapid Hybridization.
  tamer_talk:          (row, ctx) => tamerPlay().then((m) => m.runTalk(row, ctx)),
  tamer_intercept:     (row, ctx) => tamerPlay().then((m) => m.runIntercept(row, ctx)),
  tamer_rapid:         (row, ctx) => tamerPlay().then((m) => m.runRapid(row, ctx)),
  // Chanter's Magichant (chanter/chanter-verse.js): verse capture → sing (+ the after-verse skills), and the prompts' options.
  chanter_compose:     (row, ctx) => chanterVerse().then((m) => m.runCompose(row, ctx)),
  chanter_sing:        (row, ctx) => chanterVerse().then((m) => m.runSing(row, ctx)),
  chanter_theme_start: (row, ctx) => chanterVerse().then((m) => m.runThemeStart(row, ctx)),
  chanter_res_rally:   (row, ctx) => chanterVerse().then((m) => m.runResRally(row, ctx)),
  chanter_res_echo:    (row, ctx) => chanterVerse().then((m) => m.runResEcho(row, ctx)),
  chanter_noop:        (row, ctx) => chanterVerse().then((m) => m.runNoop(row, ctx)),
  chanter_hypercog:    (row, ctx) => chanterVerse().then((m) => m.runHypercog(row, ctx)),
  // Esper's Clairvoyance (esper/esper-clairvoyance.js): mark the NPC, post the question box (whispered to the GM).
  clairvoyance_ask:    (row, ctx) => import("../esper/esper-clairvoyance.js").then((m) => m.runAsk(row, ctx)),
  // Necromancer's Children of the Grave (necromancer/necro-speak.js): once per scene, one undead answers one question.
  speak_with_dead:     (row, ctx) => import("../necromancer/necro-speak.js").then((m) => m.runSpeak(row, ctx)),
  // Floralist's garden (floralist/floralist-garden.js): seed pick (capture) → plant / graft; turn end; scene clear; Brambleheart fill.
  floralist_pick: (row, ctx) => floralistGarden().then((m) => m.run("floralist_pick", row, ctx)),
  floralist_plant: (row, ctx) => floralistGarden().then((m) => m.run("floralist_plant", row, ctx)),
  floralist_turn_end: (row, ctx) => floralistGarden().then((m) => m.run("floralist_turn_end", row, ctx)),
  floralist_clear: (row, ctx) => floralistGarden().then((m) => m.run("floralist_clear", row, ctx)),
  floralist_fill: (row, ctx) => floralistGarden().then((m) => m.run("floralist_fill", row, ctx)),
  floralist_mark: (row, ctx) => floralistGarden().then((m) => m.run("floralist_mark", row, ctx)),
  floralist_anim: (row, ctx) => floralistGarden().then((m) => m.run("floralist_anim", row, ctx)),
  floralist_greater: (row, ctx) => floralistGarden().then((m) => m.run("floralist_greater", row, ctx)),
  floralist_bg: (row, ctx) => floralistGarden().then((m) => m.run("floralist_bg", row, ctx)),
  // Pilot's vehicle (pilot/pilot-vehicle.js): board / leave / call / ride, the panel picks, the heroics.
  pilot_board: (row, ctx) => pilotVehicle().then((m) => m.runBoard(row, ctx)),
  pilot_leave: (row, ctx) => pilotVehicle().then((m) => m.runLeave(row, ctx)),
  pilot_call: (row, ctx) => pilotVehicle().then((m) => m.runCall(row, ctx)),
  pilot_stow: (row, ctx) => pilotVehicle().then((m) => m.runStow(row, ctx)),
  pilot_ride: (row, ctx) => pilotVehicle().then((m) => m.runRide(row, ctx)),
  pilot_ride_to: (row, ctx) => pilotVehicle().then((m) => m.runRideTo(row, ctx)),
  pilot_battle_start: (row, ctx) => pilotVehicle().then((m) => m.runBattleStart(row, ctx)),
  pilot_heart: (row, ctx) => pilotVehicle().then((m) => m.runHeart(row, ctx)),
  pilot_flex: (row, ctx) => pilotVehicle().then((m) => m.runFlex(row, ctx)),
  pilot_witch: (row, ctx) => pilotVehicle().then((m) => m.runWitch(row, ctx)),
  pilot_witch_spent: (row, ctx) => pilotVehicle().then((m) => m.runWitchSpent(row, ctx)),
  pilot_witch_arm:   (row, ctx) => pilotVehicle().then((m) => m.runWitchArm(row, ctx)),
  pilot_anim:        (row, ctx) => pilotVehicle().then((m) => m.runAnim(row, ctx)),
  pilot_overload: (row, ctx) => pilotVehicle().then((m) => m.runOverload(row, ctx)),
  pilot_sync: (row, ctx) => pilotVehicle().then((m) => m.runSync(row, ctx)),
  pilot_sync_with: (row, ctx) => pilotVehicle().then((m) => m.runSyncWith(row, ctx)),
  pilot_sync_next: (row, ctx) => pilotVehicle().then((m) => m.runSyncNext(row, ctx)),
  pilot_noop: (row, ctx) => pilotVehicle().then((m) => m.runNoop(row, ctx)),
  tailor_model: (row, ctx) => tailorBattle().then((m) => m.runModel(row, ctx)),
  tailor_mark: (row, ctx) => tailorBattle().then((m) => m.runMark(row, ctx)),
  tailor_thread_pay: (row, ctx) => tailorBattle().then((m) => m.runThreadPay(row, ctx)),
  tailor_bond_pay: (row, ctx) => tailorBattle().then((m) => m.runBondPay(row, ctx)),
  tailor_spindle: (row, ctx) => tailorBattle().then((m) => m.runSpindle(row, ctx)),
  tailor_spindle_copy: (row, ctx) => tailorBattle().then((m) => m.runSpindleCopy(row, ctx)),
  tailor_downsize: (row, ctx) => tailorBattle().then((m) => m.runDownsize(row, ctx)),
  tailor_downsize_pick: (row, ctx) => tailorBattle().then((m) => m.runDownsizePick(row, ctx)),
  tailor_noop: (row, ctx) => tailorBattle().then((m) => m.runNoop(row, ctx)),
  tailor_thread_payer: (row, ctx) => tailorBattle().then((m) => m.runThreadPayer(row, ctx)),
  tailor_rider_cue: (row, ctx) => tailorBattle().then((m) => m.runRiderCue(row, ctx)),
  tailor_marionette_anim: (row, ctx) => tailorBattle().then((m) => m.runMarionetteAnim(row, ctx)),
  tailor_marionette_vuln: (row, ctx) => tailorMarionette().then((m) => m.runVuln(row, ctx)),
  tailor_marionette_vuln_pick: (row, ctx) => tailorMarionette().then((m) => m.runVulnPick(row, ctx)),
  life_thread: (row) => ({ ok: true, kind: "life_thread", applied: [], reason: "applied-at-card-mutation-phase" }),
  // Hunter (hunter/hunter-rows.js): one kind, the op in `hunter_op` (trap pre/anim/split/lose_action/ae, Lock-On, Throw Trap, Track).
  hunter:              (row, ctx) => import("../hunter/hunter-rows.js").then((m) => m.run(row, ctx)),
  deal_damage:         dealDamageRun,        // UNIFIED (see dealDamageRun)
  equip_swap:          applyEquipSwapEffect,
  hide_item:           applyHideItemEffect,
  consume_item:        applyConsumeItemEffect,
  encyclopedia_record: applyEncyclopediaRecordEffect,
  notify:              applyNotifyEffect,
  show_traits:         applyShowTraitsEffect,
  show_species:        applyShowSpeciesEffect,
  timed_strikes:       applyTimedStrikesEffect,
  transform_weapon:    applyTransformWeaponEffect,
  adapt_weapon_keyword: applyAdaptWeaponKeywordEffect,
  adjust_damage:       (row) => ({ ok: true, kind: "adjust_damage", applied: [], reason: "data-only" }),
  // check_buff: a PASSIVE marker, not an executed effect. It declares "+N to a
  // named action's Check" (check_buff_action = csv of action_commands, e.g.
  // "study,attack"; check_buff_amount = number/formula). It lives on an equipped
  // gear's linked passive _skill and is READ at the action's COMPUTE step by
  // sumEquippedCheckBuffs() — never fired at RESOLVE. Registered here as a
  // recognized no-op so the parity guard / canon lint accept it in authored data.
  check_buff:          (row) => ({ ok: true, kind: "check_buff", applied: [], reason: "data-only (read at check COMPUTE)" }),
  // change_damage_element: override the in-flight attack's damage element for the
  // chosen targets (Tinkerer Infusions: Cryo/Pyro/Volt/… make the attack "become"
  // ice/fire/bolt/…). Data-only here — the real work rides the SAME per-subject
  // damage-recompute path as adjust_damage: computeSenderDamageBonuses extracts an
  // {op:"element"} (resolving the new element's affinity per victim) and
  // recomputePerTargetDamages applies that affinity to (rawDamage + any +N), so
  // element + bonus compose in one affinity pass. Element is read from
  // row.change_element (literal) or VAR_<NAME> via _chainVars.
  //
  // Inside an add_target window (ctx.payload._preRoll sink present — Rondo of
  // Nightmare) it instead queues `sink.elementOverride`, mirroring adjust_grant's
  // sink.grantAdjust: the performer-side splice (onAddTargetApply's rolled-skill
  // branch) rebuilds EVERY row — original + added targets — with that element
  // and persists it on the actionResult, so RESOLVE commits the new element.
  change_damage_element: (row, ctx) => {
    const sink = ctx?.payload?._preRoll;
    if (!sink) return { ok: true, kind: "change_damage_element", applied: [], reason: "applied-at-damage-recompute" };
    const rawEl = String(row.change_element ?? row.damage_element ?? row.element ?? "").trim();
    let element = rawEl.toLowerCase();
    if (/^var_/i.test(rawEl)) element = String(ctx?.payload?._chainVars?.[rawEl.slice(4).toLowerCase().trim()] ?? "").trim().toLowerCase();
    if (!element) return { ok: true, kind: "change_damage_element", applied: [], reason: "no-element" };
    sink.elementOverride = element;
    const lk = row.lock_element;
    if (lk === true || lk === 1 || lk === "true" || lk === "1") { sink.elementLock = true; sink.elementLockSource = String(row.lock_label ?? "").trim() || ctx?.carrierName || ctx?.item?.name || "Locked"; }
    log(`skill-effects.change_damage_element: queued element "${element}" for the add_target window`);
    return { ok: true, kind: "change_damage_element", applied: [], element };
  },
  // apply_action_keyword: tag the in-flight per-target hit with an action keyword
  // (pierce, …). Data-only here — the real work is in computeSenderDamageBonuses
  // (collects the keyword per subject) + recomputePerTargetDamages (applies its
  // damage-calc effect, e.g. pierce → Resistance treated as neutral). A generic,
  // extensible slot: new keywords add one option + one recompute branch.
  apply_action_keyword: (row) => ({ ok: true, kind: "apply_action_keyword", applied: [], reason: "applied-at-damage-recompute" }),
  redirect_target:     (row) => ({ ok: true, kind: "redirect_target", applied: [], reason: "applied-at-card-mutation-phase" }),
  // Illusory Shield: a Phantasm interposes for a threatened ally. The slot add +
  // PV-capped damage split + status-nullification all happen in the card-mutation
  // phase (card-mutations.applyShieldRedirectMutation + applyShieldSplit), so the
  // chain step itself is a no-op here — exactly like redirect_target.
  shield_redirect:     (row) => ({ ok: true, kind: "shield_redirect", applied: [], reason: "applied-at-card-mutation-phase" }),
  adjust_accuracy:     (row) => ({ ok: true, kind: "adjust_accuracy", applied: [], reason: "applied-at-card-mutation-phase" }),
  // check_reroll: Divination — reroll the action-taker's accuracy dice. Data-only
  // here; the real work runs at the card-mutation phase
  // (card-mutations.applyCheckRerollMutation), exactly like adjust_accuracy.
  check_reroll:        (row) => ({ ok: true, kind: "check_reroll", applied: [], reason: "applied-at-card-mutation-phase" }),
  // set_check_die: replace one of the action's rolled dice with a value (literal /
  // formula / a carrier AE's charge), optionally writing the old face back to that
  // charge. Data-only here; the real work runs at the card-mutation phase
  // (card-mutations.applySetCheckDieMutation), exactly like check_reroll. A build
  // can let the player choose the die via the reaction's open_action_menu
  // (which_die), in which case it reaches the card-mutation phase through Phase 2b.
  // First user: Hina's Lucky Seven.
  set_check_die:       (row) => ({ ok: true, kind: "set_check_die", applied: [], reason: "applied-at-card-mutation-phase" }),
  // adjust_defense: the DEFENDER-side twin of adjust_accuracy. A
  // creature_targeted_by_action reaction on the TARGET raises its OWN effective
  // defense for the in-flight action (Matador Verónica: +2 DEF when targeted).
  // NO-OP in the effect pipeline — the real work runs at the card-mutation phase
  // (card-mutations.applyAdjustDefenseMutation). Registered so the row validates
  // + shows in the dropdown.
  adjust_defense:      (row) => ({ ok: true, kind: "adjust_defense", applied: [], reason: "applied-at-card-mutation-phase" }),
  // adjust_cost: signed modifier on the ACTION's resource cost (the cost member
  // of the adjust_* family). Works in EITHER channel and means the same thing in
  // both: composed at CONFIRM when it sits in a reaction chain
  // (card-mutations.applyAdjustCostMutation), composed HERE when it sits in a
  // resolve-time chain (on_activate / post_damage / …), with resolveAction
  // settling the difference against what it already debited.
  //   Until 2026-08-09 this was a registry no-op returning ok:true — so a row
  //   authored in an on_activate chain silently charged nothing, with no error
  //   and no lint. Bimagus lost its entire variable cost that way (pick 50, pay
  //   20). An effect_kind that works in one place and not another is invisible
  //   to the author; there is one composer now, in skill-cost.
  adjust_cost:         applyAdjustCostEffect,
  // check_die_swap: standing config read PRE-ROLL by check.rollCheck (Psychokinesis
  // — replace one accuracy-check Attribute die with a larger one, e.g. WLP). NO-OP
  // in the effect pipeline; the row's own swap_mode (on/ask/off) controls auto-swap.
  // Registered so the row validates + shows in the dropdown.
  // (The melee-vs-Flying exception is NOT an effect_kind — it's a `can_target_flying_with`
  //  AE change, read by snapshot.attackerCanMeleeFlying, mirroring cannot_be_targeted_by.)
  check_die_swap:      (row) => ({ ok: true, kind: "check_die_swap", applied: [], reason: "applied-pre-roll" }),
  // negate_action: nullify the performer's in-flight action (Shadow Possession's
  // Creeped). Data-only here — the real work is at the card-mutation phase
  // (card-mutations.js Phase 0 sets ar.negated + a Blocked override) and RESOLVE
  // (skips outcome + effect/reaction firing when ar.negated). The reaction's OTHER
  // rows (Frightened, consume_self) still fire normally.
  negate_action:       (row) => ({ ok: true, kind: "negate_action", applied: [], reason: "applied-at-card-mutation-phase" }),
  delay:               applyDelayEffect,
  play_animation:      applyPlayAnimationEffect,
  play_pose:           applyPlayPoseEffect,
  start_gauge:         applyStartGaugeEffect,
};

// Canonical effect_kind keys (every kind the engine dispatches). The template
// migration ensures each has a dropdown option.
export const SUPPORTED_EFFECT_KINDS = Object.keys(EFFECT_KIND_DISPATCH);

// Publish for classic-script consumers that can't import ESM — chiefly the
// reaction-config lint, which otherwise hardcodes (and drifts from) this list
// and emits false EFFECT_KIND_UNKNOWN errors. Mirrors api.directorTriggers.
try {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.effectKinds = { all: new Set(SUPPORTED_EFFECT_KINDS) };
} catch { /* non-fatal */ }

// Human-readable dropdown labels for the CSB template `effect_kind` select.
// One entry per SUPPORTED_EFFECT_KINDS key (the migration falls back to the key
// itself if a label is missing, but keep this complete).
export const EFFECT_KIND_LABELS = {
  targeting:           "Targeting (produce token list)",
  trigger_opportunity: "Trigger Opportunity (offer N distinct Opportunity picks)",
  grant:               "Grant / Drain Resource",
  set_resource:        "Set Resource",
  apply_ae:            "Apply Active Effect",
  consume_charge:      "Consume Charge",
  chain:               "Chain (invoke other effects)",
  chance:              "Chance (X% gate → then/else effect)",
  open_action_menu:    "Open Action Menu",
  summon_arcanum:      "Summon Arcanum (Arcanist)",
  free_action:         "Free Action (perform single action)",
  remove_scene_spells: "Remove Scene Spells (effects of spells with a Scene duration)",
  adjust_charges:      "Adjust Charges (multiply/add a target's stacks)",
  trigger_status:      "Trigger Status (fire a status's tick N×, e.g. Burn)",
  adjust_cost:         "Adjust Cost (standing MP/IP cost modifier — e.g. focus discount)",
  check_die_swap:      "Check Die Swap (pre-roll: replace one accuracy die — e.g. → WLP)",
  prompt_number:       "Prompt Number (ask the user for an amount)",
  prompt_element:      "Prompt Element (ask the user for a damage type)",
  remove_ae:           "Remove AE (delete by name and/or tag — include_persistent for a clock)",
  remove_tagged_ae:    "Remove Tagged AE (alias of Remove AE — prefer remove_ae)",
  transfer_ae:         "Transfer AE (move an AE to another creature, keeping charges)",
  summon:              "Summon (spawn actor(s) as own-turn combatants)",
  take_turn_next:      "Take Turn Next (a creature acts immediately after this turn)",
  modify_turns:        "Modify Turns (adjust a target's action count — Stop = -1, min 0)",
  create_bond:         "Create Bond (form an FU Bond toward a creature — e.g. hatred)",
  substitute_cost:     "Substitute Cost",
  consume_resource:    "Consume Resource",
  confirm:             "Confirm (decision dialog — gate / multi-button)",
  leave_combat:        "Leave Combat (remove self from the conflict)",
  transform_into:      "Transform Into (become another creature on the same spot, keep HP %)",
  set_battle_outcome:  "Set Battle Outcome (escaped / victory / defeat — author BEFORE the leave_combat that empties a side)",
  clock_advance:       "Clock Advance (move a Clock System clock — roll mode commits this action's own check)",
  conflict_event_action: "Conflict Event Action (ask the active conflict event to act — adjust a Crystal's countdown, reveal an impostor)",
  break_free:          "Break Free (end a Grapple, incl. the grappler-side Grappling cleanup)",
  reveal_affinities:   "Reveal Affinities (learn every Affinity of the target in the Bestiary)",
  place_symbol:        "Place Symbol (Symbolist: one per creature, limit SL + 1)",
  polymorph_revert:    "Polymorph Revert (end the target's Polymorph form; HP/MP carry back)",
  destroy_summon:      "Destroy Summon (shatter/despawn one of my summons)",
  add_target:          "Add Target",
  save_check:          "Save Check (each target rolls vs a DL; failures → save_failed_targets)",
  contest_check:       "Contest Check (performer and target both roll, higher wins, ties reroll; losers → contest_lost_targets. contest_mode lowest: targets contest each other, lowest total(s) lose; contest_hud interactive: each contest on the Contest Check HUD; VAR_CONTEST_MARGIN = performer total - target total)",
  group_check:         "Group Check (FU leader + helpers vs a DL; leader result → VAR_<gc_var>)",
  adjust_grant:        "Adjust Grant (op on the action's restore — multiply/set/cap/floor/add)",
  roll_loot_table:     "Roll Loot Table",
  gourmet_kitchen:     "Gourmet Kitchen (pre_activate: the cook's Kitchen; sets VAR_CK_MODE 1 serve / 2 strike / 3 knife strike, VAR_CK_N, VAR_CK_IP, VAR_CK_MP)",
  gourmet_pay:         "Gourmet Pay (take the planned ingredients, write new Cookbook pairs; abort if the Pantry changed)",
  gourmet_serve:       "Gourmet Serve (the cooked dish's effects on target_ref)",
  gourmet_anim:        "Gourmet Animation (the approved move for the cooked plan on target_ref; a Strike leaves its hit half to the free attack)",
  gourmet_dish:        "Gourmet Dish (the cooked dish's effects on each creature hit, for a free attack's on_hit_effect_refs)",
  tamer_talk:          "Tamer Negotiate (tamer_op negotiate | help: the Negotiation Clock, the price, Pay / Refuse, the recruit)",
  tamer_intercept:     "Tamer Interceptor (spend the guarding creature for the scene; the reduction is the chain's adjust_damage)",
  tamer_rapid:         "Tamer Rapid Hybridization (tamer_op pick: the fusion pick; else fuse + wear the new affinities)",
  ace_hand:            "Ace Card Hand (pre_activate: the Ace's Card Hand; sets VAR_AC_MODE 1 all-enemy damage / 2 Double Trouble / 3 recover / 4 Full Status / 5 Magic Pair / 6 dig / 7 vanguard, VAR_AC_MP)",
  ace_pay:             "Ace Pay (re-check the cards, discard + draw; abort if the hand changed)",
  ace_anim:            "Ace Animation (the approved take for the played set)",
  ace_resolve:         "Ace Resolve (the set's effect: damage / recovery / statuses)",
  ace_pair:            "Ace Magic Pair (the free attack in the pair's type; Duel Master rider)",
  ace_vanguard:        "Ace Card Vanguard (pre_activate: pick a hand card to set face down)",
  ace_turn_end:        "Ace Mulligan (turn end: discard up to SL cards, draw that many)",
  hexer_hex_rec:       "Hexer Encroaching Hex: record one instance (target_ref pick + damage_element dark/poison)",
  hexer_hex_burst:     "Hexer Encroaching Hex: the burst take (row hex_anim) then each instance via hex_dmg_dark / hex_dmg_poison on hex_cur",
  ace_trap:            "Ace Trap Card (after an enemy acts: flip the deck's bottom card; a joker or the armed suit → a free spell up to SL × 5 MP)",
  ace_hol:             "Ace High or Low (your check crit / fumbled: draw 1, then drop 1)",
  slayer_cover:        "Slayer Cover (Protective Strike: cover target_ref as though you Guarded; one cover per coverer; fires creature_covers)",
  slayer_anim:         "Slayer Animation (the approved take action_ref on the trigger subject / target_ref, gated)",
  slayer_trait:        "Slayer Trait (Exploit: names the invoked Trait in the System Message)",
  monk_split:          "Monk bead split (pre_activate: the Bead panel; monk_mode renewal / shot / beaded; sets VAR_MK_N, VAR_MK_MP)",
  monk_pay:            "Monk spend (re-check + release the beads, Core first)",
  monk_anim:           "Monk animation (the approved take)",
  monk_resolve:        "Monk resolve (Soul Renewal heals / Spirit Shot damage / Beaded Weapon overlay)",
  monk_fortress:       "Monk Spiritual Fortress (apply click: the split; card: flat cut before affinities; RESOLVE: spend + take)",
  monk_turn_start:     "Monk turn start (+2 Resolve beads after the first release)",
  monk_turn_end:       "Monk turn end (the Clarity loadout locks)",
  floralist_pick: "Floralist pick (floralist/floralist-garden.js)",
  floralist_plant: "Floralist plant (floralist/floralist-garden.js)",
  floralist_turn_end: "Floralist turn end (floralist/floralist-garden.js)",
  floralist_clear: "Floralist clear (floralist/floralist-garden.js)",
  floralist_fill: "Floralist fill (floralist/floralist-garden.js)",
  floralist_mark: "Floralist mark (floralist/floralist-garden.js)",
  floralist_anim: "Floralist anim (floralist/floralist-garden.js)",
  floralist_greater: "Floralist Greater Chloromancy (reaction card: 20 MP, the Garden panel's row pick, the row fires)",
  floralist_bg: "Floralist Battle Gardening (reaction card: marks the plant's one free action taken)",
  chanter_compose:     "Chanter Compose (pre_activate: the singer's Verse composer; sets VAR_MC_VOL 1 low / 2 medium / 3 high, VAR_MC_MP, VAR_MC_FP)",
  chanter_sing:        "Chanter Sing (the composed verse on the volume's targets, then Sound Barrier / Power Chord / Theme Song / Resonance / Vibrato)",
  chanter_theme_start: "Chanter Theme Start (start the singer's theme song)",
  chanter_res_rally:   "Chanter Resonance Rally (allies deal SL extra damage to the verse's enemies)",
  chanter_res_echo:    "Chanter Resonance Echo (the singer recovers SL MP whenever one of the verse's enemies suffers damage)",
  chanter_noop:        "Chanter No-op (a prompt's 'not now' option)",
  chanter_hypercog:    "Chanter Hypercognition (Esper: the verse's MP drops by SL, or SL × 2 when your focus is its only target)",
  clairvoyance_ask:    "Clairvoyance question (Esper: marks the NPC as used, posts the question box; the GM's answer is whispered back)",
  speak_with_dead:     "Speak with the Dead (Necromancer: once per scene, an undead target answers one question in its own voice; the Clairvoyance question box)",
  pilot_board: "Pilot Board (Objective: enter your vehicle; modules take your hand/armor slots; Rapid Interface's extra action)",
  pilot_leave: "Pilot Leave (free: leave your vehicle, or a passenger leaves theirs; your own gear comes back)",
  pilot_stow: "Pilot Stow (Compression Tech: the vehicle disappears; nobody aboard)",
  pilot_call: "Pilot Call (Compression Tech: 2 IP, free with an Exoskeleton, +1 FP after an Overload Burst; then aboard)",
  pilot_ride: "Pilot Ride (a passenger boards a Pilot's vehicle with a free seat)",
  pilot_ride_to: "Pilot Ride To (pilot_ride's menu option: the picked vehicle)",
  pilot_battle_start: "Pilot Battle Start (conflict_start: board before the Initiative Check?)",
  pilot_heart: "Pilot Heart in the Engine (turn start while driving: the panel's Overdrive / Brace / Purge ask)",
  pilot_flex: "Pilot Flexible Configuration (the panel's swap: up to SL out, as many or fewer in; flex_sl overrides)",
  pilot_witch: "Pilot Steel Witch (after the first spell of your turn while driving: swap 1 / +5 next damaging spell / +10 next healing spell)",
  pilot_witch_spent: "Pilot Witch Mend spent (after a spell that restored HP)",
  pilot_witch_arm:   "Pilot Witch Spark armed (after the spell that granted it)",
  pilot_anim:        "Pilot TFA animation take (anim_take, on the pilot; Counterstrike)",
  pilot_overload: "Pilot Overload Burst (eject at 1 HP, vehicle gone, Crisis-score damage of the chosen type to one creature)",
  pilot_sync: "Pilot Dynamic Synchronization (turn start while driving: pick a partner)",
  pilot_sync_with: "Pilot Sync With (pilot_sync's menu option: synchronize with the picked PC)",
  pilot_sync_next: "Pilot Sync Next (turn end: the partner may act right after you)",
  pilot_noop: "Pilot No-op (a prompt's 'not now' option)",
  tailor_model: "Tailor: choose your Model (Taking Measurement)",
  tailor_mark: "Tailor: Measure the enemy that damaged you or your Model",
  tailor_thread_pay: "Tailor: pay 1 IP for a Life Thread",
  tailor_bond_pay: "Tailor: pay part of your Model's item IP (Our Bond)",
  tailor_spindle: "Tailor: Extra Spindle menu",
  tailor_spindle_copy: "Tailor: copy one Spell effect onto your Model",
  tailor_downsize: "Tailor: Down to Size menu",
  tailor_downsize_pick: "Tailor: shrink one Attribute die",
  tailor_noop: "Tailor No-op (a menu's 'not now' option)",
  tailor_thread_payer: "Tailor: one Life Thread payer (menu option)",
  tailor_rider_cue: "Tailor: chalk flare on the first hit vs the Measured foe (animation)",
  tailor_marionette_anim: "Tailor: the Marionette's bow (animation)",
  tailor_marionette_vuln: "Tailor: choose the Marionette's vulnerability (menu)",
  tailor_marionette_vuln_pick: "Tailor: set one Marionette vulnerability",
  life_thread: "Life Thread (Tailor + Model split a hit; Shared Attribution)",
  hunter:              "Hunter (hunter_op: pre | anim | split | lose_action | ae | lock | lock_end | relock | throw | track_start | pursuit_* | track_end)",
  deal_damage:         "Deal Damage",
  equip_swap:          "Equip Swap",
  hide_item:           "Hide Item (unequip + vanish from inventory until battle end — Encyclopedia)",
  consume_item:        "Consume Item (spend one unit of a carried consumable — Life Charm)",
  encyclopedia_record: "Encyclopedia Record",
  notify:              "Notify (show a message — stub / info)",
  show_traits:         "Show Traits (a system message on every client lists each target's Traits — Predictable!)",
  show_species:        "Show Species (a system message on every client names each target's Species — Genoclepsis)",
  timed_strikes:       "Timed Strikes (N weapon strikes, each scaled by a player timing gauge — Renzokuken)",
  transform_weapon:    "Transform Weapon (switch this weapon to another form, spending its free transform — Gunblade)",
  adapt_weapon_keyword: "Adapt Weapon Keyword (on being hit: pick one of the action's keywords; this weapon gains it until its next attack — Aenigma of Adaptation)",
  adjust_damage:       "Adjust Damage",
  check_buff:          "Check Buff (passive +N to a named action's Check — read at COMPUTE, e.g. +2 Study)",
  change_damage_element: "Change Damage Element (override in-flight element)",
  apply_action_keyword: "Apply Action Keyword (Pierce, …)",
  redirect_target:     "Redirect Target",
  shield_redirect:     "Shield Redirect (Phantasm interposes; PV-capped soak, overflow to ally)",
  adjust_accuracy:     "Adjust Accuracy",
  check_reroll:        "Check Reroll (reroll the action's accuracy dice — Divination)",
  set_check_die:       "Set Check Die (replace one rolled die with a value / stored charge)",
  adjust_defense:      "Adjust Defense (defender raises own DEF for the action)",
  negate_action:       "Negate Action (block — no outcome/reactions)",
  delay:               "Delay (pause the chain N ms — space out multi-hit effects)",
  play_animation:      "Play Animation (a referenced skill's cinematic — bridges reaction/round-end actions into the animation system; action_ref = the skill)",
  play_pose:           "Play Pose (show a battler pose on target_ref, self when blank — ko/leap/fly hold until 'idle' releases them; Life Charm's fall)",
  start_gauge:         "Start Gauge (a bar target_ref fills without spending turns; sets off action_ref when ready — Overdrive)",
};

// ── Effect-kind PREVIEW registry (ActionProfile / Action Card) ───────────────
// The COMPUTE-side twin of EFFECT_KIND_DISPATCH. Each entry is a PURE function
// `(row, pctx) => EffectPreview | null` that describes what the row WILL do
// (for the card) without writing anything. `computeActionProfile` walks effects
// in preview; `resolveAction` walks the SAME rows in apply (EFFECT_KIND_DISPATCH).
// Card and commit cannot disagree because both read the same row fields.
//
// pctx (preview context) carries (all optional):
//   resolver   — a buildSkillResolver() result; when present, formula amounts
//                are evaluated to concrete numbers (per-target callers pass a
//                per-target resolver so MAX_HP/CUR_HP read the victim's sheet).
//   targetRef  — the row's resolved target_ref (provenance only).
//   defaultValence — fallback valence when the kind can't infer one.
//
// EffectPreview shape: see docs/battle-director-action-profile-contract.md.
// A null return = "nothing to show on the card" (pure plumbing rows like
// `targeting`, or host-mutation rows handled at the reaction layer).

function _previewAmount(formula, pctx) {
  // Concrete number when a resolver is available; else the raw formula string
  // so the card can render "?"/a range placeholder. Mirrors the apply path's
  // evaluateFormula(..., 0) default.
  if (formula == null || formula === "") return 0;
  if (pctx?.resolver) return evaluateFormula(formula, pctx.resolver, 0);
  return String(formula);
}

function _valenceForResource(resource, amount) {
  // hp/mp grant: positive = beneficial (heal/restore), negative = harmful (drain).
  if (typeof amount === "number") return amount >= 0 ? "beneficial" : "harmful";
  return "neutral";
}

const EFFECT_KIND_PREVIEW = {
  // Pure plumbing — produces a token list, nothing visible on the card.
  targeting: () => null,

  // Renzokuken's per-strike numbers + fumble→perfect range (see previewTimedStrikes).
  timed_strikes: (row, pctx) => previewTimedStrikes(row, pctx),

  // Writes a flag on the bearer's weapon after a hit; nothing on the card.
  adapt_weapon_keyword: () => null,

  // add_target augments the action's target set; the host (Barrage) renders the
  // extra rows. Surface a neutral marker so a chain audit can list it.
  add_target: (row) => ({ type: "grant", what: "target", amount: 1,
    valence: "neutral", source: row.effect_label, targetRef: row.target_ref ?? null }),

  // adjust_grant declares a restore op (e.g. Potion Rain's multiply 0.5) consumed
  // by the add_target splice. No standalone card chip — the adjusted numbers show
  // in the per-target rows the splice rebuilds.
  adjust_grant: () => null,
  // trigger_opportunity offers wheel pickers at apply-time — nothing to preview.
  trigger_opportunity: () => null,

  // grant: UNIFIED — preview lives in grantRun (mode:"preview"). Override below.

  // set_resource: UNIFIED — preview lives in setResourceRun (mode:"preview"). Override below.

  // deal_damage: UNIFIED — preview lives in dealDamageRun (mode:"preview"). Override below.

  // consume_resource: UNIFIED — preview lives in consumeResourceRun (mode:"preview").
  // Kept out of this table; the override below points EFFECT_KIND at the run handler.

  // consume_charge: UNIFIED — preview lives in consumeChargeRun (mode:"preview"). Override below.

  apply_ae: (row) => ({
    type: "status",
    status: String(row.ae_template_ref ?? "").trim(),
    dupMode: String(row.ae_duplicate_mode ?? "replace").trim().toLowerCase(),
    valence: "neutral",   // refined by the profile builder from the AE's tags
    source: row.effect_label, targetRef: row.target_ref ?? null,
  }),

  remove_tagged_ae: (row) => ({
    type: "cleanse",
    filter: String(row.filter_tag ?? "").trim().toLowerCase()
      || String(row.ae_template_ref ?? "").trim().toLowerCase() || null,
    valence: "beneficial", source: row.effect_label, targetRef: row.target_ref ?? null,
  }),
  remove_ae: (row) => ({
    type: "cleanse",
    filter: String(row.filter_tag ?? "").trim().toLowerCase()
      || String(row.ae_template_ref ?? "").trim().toLowerCase() || null,
    valence: "beneficial", source: row.effect_label, targetRef: row.target_ref ?? null,
  }),

  // transfer_ae moves an existing AE between creatures (mark relocation) — it
  // fires inside a reaction, never on the casting card, so there is nothing to
  // surface in the action-profile preview.
  transfer_ae: () => null,

  // summon spawns combatants at RESOLVE — nothing to surface on the casting card.
  summon: () => null,
  take_turn_next: () => null,
  // modify_turns mutates the turn tracker at RESOLVE — no inline card preview.
  modify_turns: () => null,
  // create_bond writes actor bond props at RESOLVE — no inline card preview.
  create_bond: () => null,

  // check_buff is a passive marker read at COMPUTE (sumEquippedCheckBuffs) — it
  // never fires as a card effect, so there is nothing to surface here. The bonus
  // it contributes shows on the card via the action's checkBonusParts instead.
  check_buff: () => null,

  encyclopedia_record: (row) => ({
    type: "reveal", aspect: "encyclopedia", tier: null,
    valence: "neutral", source: row.effect_label, targetRef: row.target_ref ?? null,
  }),

  equip_swap: (row) => ({
    type: "equip", change: null,
    valence: "neutral", source: row.effect_label, targetRef: "self",
  }),

  // hide_item unequips + vanishes a gear at RESOLVE (Encyclopedia "disappears
  // until end of scene"); a state change with no inline card preview.
  hide_item: () => null,

  roll_loot_table: (row) => ({
    type: "random", label: String(row.effect_label ?? "Random"), possibilities: [],
    valence: "neutral", source: row.effect_label, targetRef: row.target_ref ?? "self",
  }),

  // open_action_menu surfaces as a Decision node, not an inline EffectPreview —
  // the profile builder handles it separately. Return null here. EXCEPTION: the
  // Arcanum dynamic-source menu (Bind and Summon) carries the summon MP cost on the
  // menu row itself, so surface a cost chip (dynamic: Emergency/Crisis baked into
  // summon_cost_formula; Free while merged, when the pick is a free Pulse/Dismiss).
  open_action_menu: (row, pctx) => {
    if (String(row?.menu_dynamic_source ?? "").trim().toLowerCase() !== "arcanum") return null;
    const resolver = pctx?.resolver;
    if (!resolver) return null;
    let merged = 0;
    try { merged = Number(evaluateFormula("ARCANUM_MERGED", resolver, 0)) || 0; } catch {}
    if (merged > 0) return null;
    // Once the Arcanum option is picked (computeActionProfile hands the menu row
    // back with _dynamicPicks), price THAT option: its Quick Summoning set is in
    // its label. Before the pick: the cheapest summon on offer.
    const picks = Array.isArray(row._dynamicPicks) ? row._dynamicPicks : null;
    const quickReduce = picks ? picks.some((l) => parseQuickSummonLabel(l).includes("cost")) : null;
    let amount = 0;
    try { amount = summonCostViaResolver(row, resolver, { quickReduce }); } catch {}
    if (amount <= 0) return null;
    return { type: "cost", resource: "mp", amount, valence: "neutral", source: row.effect_label };
  },

  // summon_arcanum is a RESOLVE-time control surface (its own picker), but it DOES
  // surface a cost chip so the action card shows the summon MP (dynamic: the
  // Emergency Arcanum / Crisis reduction is baked into summon_cost_formula, and it
  // reads Free while merged, when the action is a free Pulse/Dismiss). Mirrors how
  // a declarative consume_resource row previews its formula amount.
  summon_arcanum: (row, pctx) => {
    const resolver = pctx?.resolver;
    if (!resolver) return null;
    let merged = 0;
    try { merged = Number(evaluateFormula("ARCANUM_MERGED", resolver, 0)) || 0; } catch {}
    if (merged > 0) return null;  // Pulse/Dismiss — no summon cost
    // An executor row synthesised by the menu carries its chosen option set.
    const quickReduce = row.quick_summon_opts == null ? null
      : String(row.quick_summon_opts).split(",").map((x) => x.trim()).includes("cost");
    let amount = 0;
    try { amount = summonCostViaResolver(row, resolver, { quickReduce }); } catch {}
    if (amount <= 0) return null;
    return { type: "cost", resource: "mp", amount, valence: "neutral", source: row.effect_label };
  },

  // prompt_element is a RESOLVE-time player prompt (pick a damage type) — no
  // inline card preview. (prompt_number has its own entry below.)
  prompt_element: () => null,

  // free_action enqueues a free turn-action (drained by FREE_ACTION_WINDOW) —
  // not a target-facing inline row. No standalone card preview.
  free_action: () => null,
  remove_scene_spells: () => null,

  // save_check rolls per-target saves at RESOLVE (via ONI.CheckRequester) — the
  // outcome isn't known at card time, so no inline preview row.
  save_check: () => null,

  // contest_check rolls BOTH sides at RESOLVE — same reason as save_check, and
  // additionally the performer's own roll doesn't exist yet at card time.
  contest_check: () => null,

  // adjust_charges mutates a target's charge-AE at apply time — no card row.
  adjust_charges: () => null,

  // prompt_number opens an input dialog at apply time — no target-facing row.
  prompt_number: () => null,

  // confirm pops a decision dialog at apply time; leave_combat removes a
  // combatant — neither is a target-facing inline card row.
  confirm: () => null,
  leave_combat: () => null,
  // Bookkeeping for the battle-end pipeline — nothing to preview on the card.
  set_battle_outcome: () => null,
  clock_advance: () => null,
  conflict_event_action: () => null,
  break_free: () => null,
  reveal_affinities: () => null,
  place_symbol: () => null,
  gourmet_kitchen: () => null,
  gourmet_pay: () => null,
  gourmet_serve: () => null,
  gourmet_anim: () => null,
  gourmet_dish: () => null,
  ace_hand: () => null,
  tamer_talk: () => null,
  tamer_intercept: () => null,
  tamer_rapid: () => null,
  ace_pay: () => null,
  ace_anim: () => null,
  ace_resolve: () => null,
  ace_pair: () => null,
  ace_vanguard: () => null,
  ace_turn_end: () => null,
  hexer_hex_rec: () => null,
  hexer_hex_burst: () => null,
  ace_trap: () => null,
  ace_hol: () => null,
  slayer_cover: () => null,
  slayer_anim: () => null,
  slayer_trait: () => null,
  monk_split: () => null,
  monk_pay: () => null,
  monk_anim: () => null,
  monk_resolve: () => null,
  monk_fortress: () => null,
  monk_turn_start: () => null,
  monk_turn_end: () => null,
  chanter_compose: () => null,
  floralist_pick: () => null,
  floralist_plant: () => null,
  floralist_turn_end: () => null,
  floralist_clear: () => null,
  floralist_fill: () => null,
  floralist_mark: () => null,
  floralist_anim: () => null,
  chanter_sing: () => null,
  chanter_theme_start: () => null,
  chanter_res_rally: () => null,
  chanter_res_echo: () => null,
  chanter_noop: () => null,
  chanter_hypercog: () => null,
  clairvoyance_ask: () => null,
  speak_with_dead: () => null,
  pilot_board: () => null,
  pilot_leave: () => null,
  pilot_call: () => null,
  pilot_stow: () => null,
  pilot_ride: () => null,
  pilot_ride_to: () => null,
  pilot_battle_start: () => null,
  pilot_heart: () => null,
  pilot_flex: () => null,
  pilot_witch: () => null,
  pilot_witch_spent: () => null,
  pilot_witch_arm:   () => null,
  pilot_anim:        () => null,
  pilot_overload: () => null,
  pilot_sync: () => null,
  pilot_sync_with: () => null,
  pilot_sync_next: () => null,
  pilot_noop: () => null,
  tailor_model: () => null,
  tailor_mark: () => null,
  tailor_thread_pay: () => null,
  tailor_bond_pay: () => null,
  tailor_spindle: () => null,
  tailor_spindle_copy: () => null,
  tailor_downsize: () => null,
  tailor_downsize_pick: () => null,
  tailor_noop: () => null,
  tailor_thread_payer: () => null,
  tailor_rider_cue: () => null,
  tailor_marionette_anim: () => null,
  tailor_marionette_vuln: () => null,
  tailor_marionette_vuln_pick: () => null,
  life_thread: () => null,
  hunter: () => null,
  polymorph_revert: () => null,
  destroy_summon: () => null,

  // chain recurses; the profile builder expands sub-steps. No standalone card row.
  chain: () => null,

  // Host-mutation / data-only kinds: their effect is on the in-flight action
  // (handled at the reaction / card-mutation layer), not a target-facing row.
  substitute_cost: () => null,
  adjust_damage: () => null,
  redirect_target: () => null,
  shield_redirect: () => null,
  adjust_accuracy: () => null,
  check_reroll: () => null,
  set_check_die: () => null,
  negate_action: () => null,
};

// ── Unified effect-kind registry (single source of truth) ────────────────────
// The card's preview and RESOLVE's apply are TWO views of ONE behavior. This
// registry is the seam that lets them be implemented once instead of twice.
//
// Each entry is one of:
//   { run(row, ctx) }                       — UNIFIED. ctx.mode ∈ {"preview","apply"}.
//                                             Derives its values ONCE and either
//                                             returns an EffectPreview (preview)
//                                             or performs the writes (apply). The
//                                             number shown == the number applied,
//                                             by construction.
//   { preview(row, pctx), apply(row, ctx) } — LEGACY split (pre-migration). The
//                                             two functions are kept in lockstep
//                                             by hand until the kind is unified.
//
// Both `previewEffectRow` (card) and `applyEffectRow` (RESOLVE) dispatch through
// `runEffectKind`, so a kind that has been unified can no longer drift.
const EFFECT_KIND = {};
for (const kind of new Set([...Object.keys(EFFECT_KIND_DISPATCH), ...Object.keys(EFFECT_KIND_PREVIEW)])) {
  EFFECT_KIND[kind] = {
    preview: EFFECT_KIND_PREVIEW[kind] ?? (() => null),
    apply: EFFECT_KIND_DISPATCH[kind] ?? null,
  };
}

// ── Unified kinds ────────────────────────────────────────────────────────────
// As each effect_kind is collapsed to a single mode-aware `run`, register it
// here. `run` takes precedence over the legacy {preview, apply} pair in
// `runEffectKind`, so card and commit go through ONE function. Migrate kinds off
// the legacy tables into this list one at a time (each independently testable).
EFFECT_KIND.consume_resource = { run: consumeResourceRun };
EFFECT_KIND.grant = { run: grantRun };
EFFECT_KIND.deal_damage = { run: dealDamageRun };
EFFECT_KIND.set_resource = { run: setResourceRun };
EFFECT_KIND.consume_charge = { run: consumeChargeRun };
EFFECT_KIND.trigger_status = { run: triggerStatusRun };

// ── Parity guard (load-time) ─────────────────────────────────────────────────
// The unified registry's whole purpose is that the card preview and RESOLVE apply
// cannot diverge. This guard enforces the invariants that keep that true and
// surfaces a regression as a console warning instead of a silent blanked chip or
// an unhandled effect_kind:
//   1. Every dispatched kind resolves to a handler (a unified `run`, or a legacy
//      `apply`).
//   2. Preview is SYNCHRONOUS. A kind whose preview returns a Promise — e.g. an
//      `async run` that forgot to split preview (sync) from apply (async) — blanks
//      the chip, because previewEffectRow doesn't await. This is the exact bug the
//      consume_resource migration hit; the guard would have caught it at load.
function assertEffectKindParity() {
  const problems = [];
  for (const kind of Object.keys(EFFECT_KIND)) {
    const h = EFFECT_KIND[kind];
    if (typeof h?.run !== "function" && typeof h?.apply !== "function") {
      problems.push(`"${kind}": no run/apply handler`);
      continue;
    }
    // Probe the preview path with a minimal synthetic row — must return sync.
    try {
      const out = runEffectKind(kind, { effect_kind: kind, effect_label: "__parity__" }, {}, "preview");
      if (out && typeof out.then === "function") {
        problems.push(`"${kind}": preview returned a Promise (async handler not split — chip will blank)`);
      }
    } catch { /* a throw on a synthetic row is fine; the guard only flags Promises */ }
  }
  if (problems.length) {
    warn(`skill-effects: EFFECT_KIND parity guard found ${problems.length} issue(s):\n  - ${problems.join("\n  - ")}`);
  } else {
    log(`skill-effects: EFFECT_KIND parity guard OK (${Object.keys(EFFECT_KIND).length} kinds)`);
  }
  return problems;
}
assertEffectKindParity();

// Single dispatch point for both modes. `mode` selects which view we want;
// unified handlers branch internally, legacy handlers route to their twin.
//   preview → EffectPreview | null   (never throws — defensive null on error)
//   apply   → ApplyResult            ({ ok, kind, applied, ... })
function runEffectKind(kind, row, ctx, mode) {
  const h = EFFECT_KIND[kind];
  if (!h) {
    if (mode === "preview") return null;
    warn(`skill-effects: unknown effect_kind "${kind}" on row "${row?.effect_label}"`);
    return { ok: false, kind, reason: "unknown-kind" };
  }
  if (typeof h.run === "function") return h.run(row, { ...(ctx ?? {}), mode });
  if (mode === "preview") return (h.preview ?? (() => null))(row, ctx ?? {});
  if (h.apply) return h.apply(row, ctx);
  warn(`skill-effects: unknown effect_kind "${kind}" on row "${row?.effect_label}"`);
  return { ok: false, kind, reason: "unknown-kind" };
}

// Preview a single effect row. Returns an EffectPreview or null (nothing to
// render). Defensive: an unknown kind returns null rather than throwing.
export function previewEffectRow(row, pctx = {}) {
  if (!row) return null;
  const kind = String(row.effect_kind ?? "").trim().toLowerCase();
  try {
    const out = runEffectKind(kind, row, pctx, "preview");
    if (out && out.id == null) out.id = `${kind}:${row.effect_label ?? ""}`;
    return out ?? null;
  } catch (e) {
    warn(`skill-effects.previewEffectRow: "${kind}" threw on row "${row.effect_label}"`, e);
    return null;
  }
}

export { EFFECT_KIND_PREVIEW };

// Dispatch a single effect row. Callers that already have the row
// (e.g. chain steps) call this directly.
// effect_kinds whose `condition_formula` is evaluated in a LATER phase (not at
// dispatch) — exempt from the dispatch-time gate below so we don't double-gate
// them against a payload that lacks the deferred value. apply_action_keyword's
// gate (e.g. Chomp "FINAL_DAMAGE >= 100") is resolved in computeSenderDamageBonuses'
// keyword pass; FINAL_DAMAGE isn't in the dispatch payload, so gating here would
// always skip a row whose dispatch is a data-only no-op anyway.
const DISPATCH_CONDITION_EXEMPT_KINDS = new Set(["apply_action_keyword"]);

// The only effect kinds permitted to surface targeting-SELECTION UI: the
// targeting picker itself, and add_target (Barrage's "pick an extra enemy").
// Every other kind resolves its target_ref as a silent consequence — see the
// _skipTargetConfirm gate in applyEffectRow + resolveTargetingRow.
const OWNS_TARGETING_UI = new Set(["targeting", "add_target"]);

export async function applyEffectRow(row, ctx) {
  if (!row) return { ok: false, reason: "no-row" };
  const kind = String(row.effect_kind ?? "").trim().toLowerCase();

  // Effect-row condition gate. A non-empty `condition_formula` gates the row at
  // dispatch: falsy → SKIP this row and CONTINUE the chain (ok, not a failure).
  // Mirrors the reaction-level gate; lets fire-point / chain rows be conditional
  // (Prepare to Charge: apply Swift only if no Slow; Soul Steal HIT_COUNT>0;
  // Quaking Titan HAS_MARTIAL_ARMOR==1). Evaluated against the reactor + payload.
  //
  // `on_condition_fail: "abort"` upgrades that skip into a REFUSAL of the whole
  // action. Skipping is right for a rider ("apply Swift only if…"); it is wrong
  // for a REQUIREMENT, and there was no way to express one. Quaking Titan is the
  // case: RAW makes martial armour a precondition of using the skill, but a
  // skip-only gate let an unarmoured caster resolve the action and PAY THE COST
  // for a zeroed effect. `availability_formula` cannot cover it — that is read in
  // exactly one place (skill-picker.js:380) and only greys a player's picker row,
  // so GM force, the AI chooser, free-action grants and every harness entry point
  // walk straight past it.
  //
  // Deliberately a row-level option on the EXISTING gate rather than a new effect
  // kind, so any row at any fire point can state a requirement, and it reuses the
  // vocabulary consume_charge already established (`on_empty: "abort"`).
  //
  // 🪤 Put it on a row that actually RUNS at the fire point you need. This gate is
  // evaluated ABOVE the captureMode filter, so it fires at pre_activate for any
  // kind — but pre_activate is the only window that precedes the §1 cost debit.
  // The same option on an on_activate row aborts AFTER the caster has paid.
  const condRaw = String(row.condition_formula ?? "").trim();
  if (condRaw && !DISPATCH_CONDITION_EXEMPT_KINDS.has(kind)) {
    try {
      const { evaluateFormula, buildSkillResolver } = await getSkillFormulas();
      const resolver = buildSkillResolver({
        actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
      });
      const val = evaluateFormula(condRaw, resolver, 0);
      if (!val) {
        const onFail = String(row.on_condition_fail ?? "skip").trim().toLowerCase();
        if (onFail === "abort") {
          log(`skill-effects: row "${row.effect_label}" condition_formula="${condRaw}" → falsy with on_condition_fail="abort"; REFUSING the action`);
          return { ok: true, kind, applied: [], skipped: true, reason: "requirement-unmet", abort: true };
        }
        log(`skill-effects: row "${row.effect_label}" condition_formula="${condRaw}" → falsy; skipping (chain continues)`);
        return { ok: true, kind, applied: [], skipped: true, reason: "condition-false" };
      }
    } catch (e) {
      // Fail-open: a broken formula shouldn't silently drop the effect.
      warn(`skill-effects: condition_formula eval threw on "${row.effect_label}" — running row anyway`, e);
    }
  }

  // Capture mode (the pre_activate window, fired BEFORE the action card is
  // built). Only CHOICE rows run — they record the player's picks (element via
  // prompt_element, menu options via open_action_menu) into the payload so the
  // card can reflect them and RESOLVE can replay them. Consequence rows
  // (deal_damage, apply_ae, consume_resource, …) are NO-OP here; they fire for
  // real at RESOLVE (on_activate). This is what lets a skill gather its choices
  // up front so the cast animation flows straight into damage with no mid-
  // resolve prompts. See fireActivationEffectPre.
  if (ctx?.captureMode) {
    // `targeting` is capturable too: it PROMPTS the pick pre-card and records the
    // chosen tokens (so a no-eligible-target case aborts back to the Action Menu
    // before the card is built). applyTargetingEffect handles the capture branch.
    const CAPTURE_KINDS = new Set(["chain", "prompt_element", "prompt_number", "open_action_menu", "remove_tagged_ae", "remove_ae", "targeting", "roll_dice", "gourmet_kitchen", "chanter_compose", "floralist_pick", "ace_hand", "ace_vanguard", "monk_split"]);
    if (!CAPTURE_KINDS.has(kind)) {
      return { ok: true, kind, applied: [], skipped: true, reason: "capture-mode-noop" };
    }
  }

  // Suppress the redundant targeting CONFIRMATION overlay for consequence
  // effects. A consequence (apply_ae / deal_damage / adjust_charges / grant /
  // save_check / …) resolves its `target_ref` inline; for an ASSURED set (self /
  // cover ally / the action's targets) the engine already knows the target, so a
  // locked-confirm at RESOLVE is pure noise. resolveTargetingRow reads this flag
  // and skips the confirm for assured sets only — a genuine multi-candidate PICK
  // (pool > count) still prompts. EXCLUDED: the two kinds that legitimately own
  // targeting UI — `targeting` (the picker itself) and `add_target` (Barrage's
  // "pick an extra enemy"). Restored in finally so nested dispatch is unaffected.
  const _prevSkipConfirm = ctx._skipTargetConfirm;
  ctx._skipTargetConfirm = !OWNS_TARGETING_UI.has(kind);
  try {
    const res = await runEffectKind(kind, row, ctx, "apply");
    // Passive fallback recorder (passive-anim.js): only a reaction chain turns
    // it on; it keeps every row that RAN with its real recipients.
    if (ctx?.__passiveRec) { try { ctx.__passiveRec.records.push({ kind, row, res }); } catch { /* cosmetic */ } }
    return res;
  }
  finally { ctx._skipTargetConfirm = _prevSkipConfirm; }
}

// Fire the skill's `on_activate_effect_ref` hook — runs after the skill
// activates but before damage applies. Returns the dispatch result, or
// null if the skill doesn't declare one.
//
// Fire-point label is read from `ctx.firePoints` when provided (recipe-
// merged), else from the skill's raw props.
export async function fireActivationEffect(skill, ctx) {
  const label = String(
    ctx?.firePoints?.on_activate_effect_ref
    ?? skill?.system?.props?.on_activate_effect_ref
    ?? ""
  ).trim();
  if (!label) return null;
  return applyEffectByLabel(label, ctx);
}

// Clear a choice step's captured value so re-running it RE-PROMPTS (used by the
// pre_activate wizard's back-navigation). prompt_element/prompt_number stash a
// chain var; open_action_menu stashes its picks under its effect_label.
function clearCapturedForStep(row, ctx) {
  if (!row) return;
  const kind = String(row.effect_kind ?? "").trim().toLowerCase();
  if (kind === "prompt_element" || kind === "prompt_number") {
    const v = String(row.prompt_var ?? "").trim().toLowerCase();
    if (v && ctx?.payload?._chainVars) delete ctx.payload._chainVars[v];
  } else if (kind === "open_action_menu") {
    const lbl = row.effect_label;
    if (lbl && ctx?.payload?._capturedMenuPicks) delete ctx.payload._capturedMenuPicks[lbl];
  } else if (kind === "targeting") {
    const lbl = row._menuOptionOf ?? row.effect_label;
    if (lbl && ctx?.payload?._capturedTargets) delete ctx.payload._capturedTargets[lbl];
  } else if (kind === "gourmet_kitchen") {
    // Back from the target pick re-opens the Kitchen with a clean plan.
    if (ctx?.payload?._chainVars) for (const v of ["ck_plan", "ck_mode", "ck_n", "ck_ip", "ck_mp"]) delete ctx.payload._chainVars[v];
  } else if (kind === "ace_hand" || kind === "ace_vanguard") {
    // Back from the Double Trouble target pick re-opens the Card Hand with a clean plan.
    if (ctx?.payload?._chainVars) for (const v of ["ac_plan", "ac_mode", "ac_mp", "ac_n"]) delete ctx.payload._chainVars[v];
  } else if (kind === "floralist_pick") {
    if (ctx?.payload?._chainVars) for (const v of ["fl_seed", "fl_mode"]) delete ctx.payload._chainVars[v];
  } else if (kind === "monk_split") {
    if (ctx?.payload?._chainVars) for (const v of ["mk_plan", "mk_n", "mk_mp", "defense_by_target"]) delete ctx.payload._chainVars[v];
  } else if (kind === "chanter_compose") {
    // Back from the Low-volume target pick re-opens the Verse composer.
    if (ctx?.payload?._chainVars) for (const v of ["mc_plan", "mc_vol", "mc_mp", "mc_fp"]) delete ctx.payload._chainVars[v];
  }
}

// Clear every captured CHOICE under `row` (its chain steps, nested menus under
// their synthetic `<menu>:<option>` keys, targeting picks, prompt values) so a
// re-prompted parent menu starts clean. Rolled dice (roll_dice vars) are KEPT on
// purpose: stepping back must not become a free re-roll.
function clearCapturedUnder(row, ctx, depth = 0) {
  if (!row || depth > 20) return;
  const kind = String(row.effect_kind ?? "").trim().toLowerCase();
  if (kind !== "roll_dice") clearCapturedForStep(row, ctx);
  const lbl = String(row.effect_label ?? "");
  const picks = ctx?.payload?._capturedMenuPicks;
  if (picks && lbl) for (const k of Object.keys(picks)) if (k.startsWith(`${lbl}:`)) delete picks[k];
  if (kind === "chain") {
    for (const step of parseEffectRefList(row.chain_steps)) clearCapturedUnder(findEffectRow(ctx, step), ctx, depth + 1);
  } else if (kind === "open_action_menu") {
    for (const ref of parseEffectRefList(row.menu_option_refs)) clearCapturedUnder(findEffectRow(ctx, ref), ctx, depth + 1);
  }
}

// Fire the skill's `pre_activate_effect_ref` hook in CAPTURE mode — runs BEFORE
// the action card is built (skill COMPUTE). Choice rows (prompt_element /
// open_action_menu) prompt and RECORD the player's picks onto ctx.payload
// (_chainVars for element vars, _capturedMenuPicks for menu option labels);
// consequence rows are no-op here (applyEffectRow's capture guard). The caller
// persists the captured picks onto the actionResult and rehydrates them at
// RESOLVE so the on_activate chain replays them with NO re-prompt — letting the
// player make all choices up front, then watch the animation flow straight into
// damage.
//
// WIZARD back-navigation: when the pre_activate root is a `chain`, its steps run
// as an ordered wizard. Cancelling a step goes BACK to the previous step (re-
// prompting it) rather than aborting; cancelling the FIRST step returns
// { abort:true } so the caller drops to the Action Menu. So for Meteor Shower:
// cancel the status pick → re-show the element pick; cancel the element pick →
// Action Menu. No shared-picker change — a picker's "cancel" is reinterpreted
// here as "step back". Non-chain roots run once. Returns the result, or null if
// no pre_activate hook.
export async function fireActivationEffectPre(skill, ctx) {
  const label = String(
    ctx?.firePoints?.pre_activate_effect_ref
    ?? skill?.system?.props?.pre_activate_effect_ref
    ?? ""
  ).trim();
  if (!label) return null;

  const capCtx = { ...ctx, captureMode: true };
  const root = findEffectRow(capCtx, label);
  if (!root) {
    warn(`skill-effects.fireActivationEffectPre: no effect row "${label}"`);
    return { ok: false, reason: "no-row" };
  }
  // Non-chain root → single run (no wizard).
  if (String(root.effect_kind ?? "").trim().toLowerCase() !== "chain") {
    return applyEffectRow(root, capCtx);
  }

  const steps = parseEffectRefList(root.chain_steps);
  let i = 0;
  while (i < steps.length) {
    const stepRow = findEffectRow(capCtx, steps[i]);
    if (!stepRow) { i += 1; continue; }
    const res = await applyEffectRow(stepRow, capCtx);
    // Cancel = step back. First step → Action Menu (abort up to the caller).
    if (res?.abort && res?.reason === "cancelled") {
      if (i === 0) return { ok: true, abort: true, reason: "cancelled-to-menu" };
      i -= 1;
      clearCapturedForStep(findEffectRow(capCtx, steps[i]), capCtx); // re-prompt prev step
      continue;
    }
    if (res?.abort) return res; // a real abort (e.g. consume-on-empty) — propagate
    i += 1;
  }
  return { ok: true };
}

// Fire `post_damage_effect_ref` for ONE damage event. Caller invokes
// this once per damaged target so per-event formulas (HP_DEALT etc.)
// see the correct payload. `damagePayload` overrides ctx.payload for
// this fire so the formula resolver sees the per-target finalValue.
//
// The fire-point label is read from `ctx.firePoints` (recipe-merged).
// The legacy `?? skill.system.props.post_damage_effect_ref` raw-prop
// fallback was dropped 2026-05-30 when the top-level column was
// removed from the template — the `drain` recipe still expands into
// `firePoints.post_damage_effect_ref` so that path remains active for
// recipe-authored skills.
export async function firePostDamageEffect(skill, ctx, damagePayload) {
  const label = String(ctx?.firePoints?.post_damage_effect_ref ?? "").trim();
  if (!label) return null;
  const subCtx = { ...ctx, payload: damagePayload, resolvedTargets: new Map() };
  return applyEffectByLabel(label, subCtx);
}

// ── Row lookup ──────────────────────────────────────────────────────────

function findEffectRow(ctxOrSkill, label) {
  if (!ctxOrSkill || !label) return null;
  // Caller passes the chain context (with possibly recipe-merged
  // effect_table) OR the raw skill item. Support both shapes — the
  // recipe-merged table wins when present.
  const isCtx = ctxOrSkill.skill !== undefined || ctxOrSkill.runtimeEffectTable !== undefined;
  const skill = isCtx ? ctxOrSkill.skill : ctxOrSkill;
  const tables = [
    isCtx ? ctxOrSkill.runtimeEffectTable : null,
    skill?.system?.props?.effect_table,
    skill?.system?.props?.reaction_effect_table,  // legacy alias
  ];
  for (const table of tables) {
    if (!table) continue;
    for (const key of Object.keys(table)) {
      const row = table[key];
      if (!row || row.$deleted) continue;
      if (row.effect_label === label) return row;
    }
  }
  return null;
}

// ── targeting ──────────────────────────────────────────────────────────
// Direct effect_kind:"targeting" invocation (rare — usually targeting
// rows are referenced via target_ref). Just resolves and reports.

const RESOLVE_TIME_TARGET_SOURCES = new Set([
  "contest_won_targets", "contest_lost_targets", "save_failed_targets", "last_summoned",
]);
async function applyTargetingEffect(row, ctx) {
  const label = row._menuOptionOf ?? row.effect_label;
  // Pre-card CAPTURE: prompt the pick now and record the chosen token uuids on
  // ctx.payload._capturedTargets[label]. RESOLVE replays them (resolveTargetRef
  // short-circuits on the captured list — no re-prompt). No eligible candidate
  // OR a user cancel → abort, which the pre_activate caller turns into
  // TARGET_BACK (back to the Action Menu, nothing spent). First user: Detonate's
  // "pick a Phantasm to detonate" gate.
  if (ctx?.captureMode) {
    // Pools that only exist AFTER consequence rows run (a contest / save outcome,
    // the creature just summoned) are not choices: resolving them pre-card would
    // read empty and abort the whole action. Leave them to RESOLVE.
    const src = String(row.candidate_source ?? "").trim().toLowerCase();
    if (RESOLVE_TIME_TARGET_SOURCES.has(src) || src.startsWith("save_tier_")) {
      return { ok: true, kind: "targeting", applied: [], skipped: true, reason: "resolve-time-pool" };
    }
    const result = await resolveTargetRef(label, ctx);
    if (result?.cancelled) return { ok: true, kind: "targeting", abort: true, reason: "cancelled" };
    const toks = result?.tokens ?? [];
    // allow_empty: an empty set is a legitimate answer, not "no eligible target".
    // Nothing is recorded, so RESOLVE re-resolves it fresh.
    // An "up to N" pick answered with none is the player's answer, recorded as such
    // (RESOLVE must not ask again: Acid Splash's splash targets).
    if (result?.ok && !toks.length && row.allow_empty) {
      if (String(row.mode ?? "").trim().toLowerCase() === "up_to") {
        if (!ctx.payload._capturedTargets) ctx.payload._capturedTargets = {};
        ctx.payload._capturedTargets[label] = [];
      }
      return { ok: true, kind: "targeting", applied: [], captured: 0 };
    }
    if (!result?.ok || !toks.length) {
      // no eligible target — hard abort (back to menu regardless of wizard step)
      return { ok: true, kind: "targeting", abort: true, reason: "no-candidates" };
    }
    const uuids = toks.map((t) => t.uuid ?? t.document?.uuid).filter(Boolean);
    if (!ctx.payload._capturedTargets) ctx.payload._capturedTargets = {};
    ctx.payload._capturedTargets[label] = uuids;
    return { ok: true, kind: "targeting", applied: toks, captured: uuids.length };
  }
  const result = await resolveTargetRef(label, ctx);
  return { ok: !!result.ok, kind: "targeting", applied: result.tokens ?? [], reason: result.reason };
}

// ── add_target ───────────────────────────────────────────────────────────
// Target augmentation (Barrage). Resolves a `target_ref` targeting row —
// typically "pick 1 enemy not already targeted" (category: enemy,
// exclude_action_targets: true, skip_when_passive: false so it prompts even
// inside the passive reaction chain) — and stashes the picked token uuids on
// the mutable side-channel `ctx.payload._preRoll.addedTokenUuids`. The CONFIRM
// onAddTargetApply callback reads them back and splices them into the action,
// projecting the new target(s) against the already-rolled accuracy total so
// they share the single accuracy roll ("shared roll, post-roll pick").
//
// Returns abort when nothing was picked (empty pool / all already targeted /
// player cancelled) so a downstream consume_resource cost is skipped — the
// player pays only when a target is actually added ([[consume-last-in-chain]]:
// place the cost AFTER add_target in the chain).
async function applyAddTargetEffect(row, ctx) {
  const ref = row.target_ref;
  if (!ref) {
    warn(`skill-effects.add_target: row "${row.effect_label}" missing target_ref`);
    return { ok: false, kind: "add_target", reason: "no-target-ref", abort: true };
  }
  const res = await resolveTargetRef(ref, ctx);
  const tokens = res?.tokens ?? [];
  if (!res?.ok || !tokens.length) {
    return {
      ok: false, kind: "add_target",
      reason: res?.reason ?? "no-target",
      cancelled: !!res?.cancelled,
      abort: true,
    };
  }
  const sink = ctx?.payload?._preRoll;
  if (!sink || !Array.isArray(sink.addedTokenUuids)) {
    warn("skill-effects.add_target: no add-target sink on payload — fired outside an add_target window?");
    return { ok: false, kind: "add_target", reason: "no-sink", abort: true };
  }
  // add_target_replace (Mathemagic): the picks BECOME the action's targets (an original target stays only if picked)
  if (row.add_target_replace === true || String(row.add_target_replace).toLowerCase() === "true") sink.replace = true;
  const added = [];
  for (const t of tokens) {
    const uuid = t?.uuid ?? t?.document?.uuid ?? null;
    if (uuid) { sink.addedTokenUuids.push(uuid); added.push(uuid); }
  }
  log(`skill-effects.add_target: queued ${added.length} extra target(s) for the add_target window`);
  return { ok: true, kind: "add_target", applied: added };
}

// ── adjust_grant ─────────────────────────────────────────────────────────────
// The heal counterpart of adjust_damage's op model: a relative op on the action's
// RESTORE (multiply / add / set / cap / floor). Authored as its OWN chain row
// AFTER add_target (Potion Rain: pr_add → pr_halve = multiply 0.5), it writes the
// op onto the add_target window sink so the splice (onAddTargetApply) rebuilds
// every per-target row through it — and the splice persists it on the
// actionResult so RESOLVE's applyGrantEffect adjusts identically (single-source:
// preview == result). Absent → a normal restore is untouched.
//
// Row fields: grant_operation ("multiply"|"add"|"set"|"cap"|"floor", default
//   "add"), grant_amount (formula, e.g. "0.5"), grant_round ("up"|"down", for
//   fractional multiply; default "up").
async function applyAdjustGrantEffect(row, ctx) {
  const sink = ctx?.payload?._preRoll;
  if (!sink) {
    // No add_target sink → this is a REACTION-context adjust_grant (Cognitive
    // Focus's per-target heal boost): the card-mutation phase
    // (card-mutations.applyAdjustGrantMutation) owns it, so the in-chain handler
    // is a clean no-op here. (Pre-#6 this was treated as an authoring slip.)
    log(`skill-effects.adjust_grant: no add_target sink on "${row.effect_label}" — handled at card-mutation phase`);
    return { ok: true, kind: "adjust_grant", applied: [], reason: "card-mutation-or-no-sink" };
  }
  const resolver = buildSkillResolver({
    actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
  });
  const a = readAdjustment(row, "grant");
  const adjust = {
    op: a.op,
    value: Number(evaluateFormula(a.amountFormula, resolver, 0)) || 0,
    round: a.round,
  };
  // Apothecary Robes: the wearer's Potion Rain is not halved. Only Potion Rain's
  // own row is skipped; any other adjust_grant on any other skill is untouched.
  if (shortSkillName(ctx.skill).toLowerCase() === CODE_BACKED_NAME.POTION_RAIN.toLowerCase()
      && !potionRainHalves(ctx.reactorActor)) {
    sink.grantAdjust = null;
    log(`skill-effects.adjust_grant: "${row.effect_label}" skipped — ${ctx.reactorActor?.name} wears ${CODE_BACKED_NAME.APOTHECARY_ROBES} (Potion Rain not halved)`);
    return { ok: true, kind: "adjust_grant", applied: [], reason: "apothecary-robes" };
  }
  sink.grantAdjust = adjust;
  log(`skill-effects.adjust_grant: queued restore ${adjust.op} ${adjust.value} (round ${adjust.round}) for the add_target window`);
  return { ok: true, kind: "adjust_grant", adjust };
}

// ── grant ──────────────────────────────────────────────────────────────
//
// ── UNIFIED (preview chip + apply write + heal headline share one amount) ──
// `describeGrant` is the SINGLE place that resolves a grant's CASTER-SIDE amount
// (formula + restore-modifier bonus + action grant-adjust). The heal/grant chip
// (preview), the resource write (apply), AND action-profile's heal headline all
// read it, so the number can't drift. Per-RECIPIENT scaling (Bleed's incoming-
// heal −50%, Vismagus self-suppress) is per target and stays in the apply loop /
// per-target preview — it is NOT part of this caster-side figure.
//
// RECIPIENT-RELATIVE amounts: an amount that names a TARGET_* identifier
// ("ceil(TARGET_MAX_HP * 0.03)") is resolved once per recipient, with that
// recipient as the target. Everything else in the formula (SL, MAX_HP, SUBJECT_*,
// VAR_*…) still reads the caster and the trigger. See grantReadsRecipient.
//
// The restore-bonus / grant-adjust only apply when there's a numeric amount, a
// caster to read the restore parts from (ctx.reactorActor at apply, or a threaded
// ctx.liveAttacker at preview), and a positive HP/MP restore. Without a caster
// (e.g. a bare effect-table audit) it degrades to the raw formula amount.
// Surface a value-bearing effect row whose AMOUNT field is missing — the other
// half of the silent-0 trap. A misnamed/omitted amount (e.g. `grant_amonut`)
// makes evaluateFormula fold to 0, so the row returns ok:true "zero-amount" and
// silently does nothing. We can only tell "field omitted" (== null) from a
// deliberate 0 at the read site, so the check lives beside each kind's read.
// Deduped per (kind+label) so the per-render re-eval of card pills doesn't
// flood. Warn-only — the fold-to-0 behavior is unchanged; this just makes the
// typo / wrong-field-name visible instead of a no-op that reports success.
const _MISSING_AMOUNT_WARNED = new Set();
function warnMissingAmount(kind, row, fieldLabel, value) {
  if (value != null && String(value).trim() !== "") return;
  const label = row?.effect_label || "(unlabeled)";
  const key = `${kind}:${label}`;
  if (_MISSING_AMOUNT_WARNED.has(key)) return;
  _MISSING_AMOUNT_WARNED.add(key);
  warn(
    `skill-effects.${kind}: row "${label}" has no amount (expected "${fieldLabel}") ` +
    `→ evaluates to 0 and silently does nothing. Check for a typo or a field ` +
    `name that doesn't belong to this effect_kind.`,
  );
}

// Does this grant row's amount depend on WHO receives it? True when the formula
// names a TARGET_* identifier and the row can reach someone else. Two exceptions:
//   - target_ref "self" / blank: the caster is the only recipient and MAX_HP already
//     reads them, so TARGET_* keeps its usual meaning there (the trigger's subject:
//     "recover HP equal to half the fallen creature's Max HP").
//   - TARGET_WAS_IN_CRISIS is a snapshot of the trigger event, never of a recipient.
// ACTION_TARGET_*, ANY_TARGET_* etc. are whole-action reads and don't count.
const EVENT_ONLY_TARGET_IDS = new Set(["TARGET_WAS_IN_CRISIS"]);
const isRecipientId = (name) => /^TARGET_[A-Z]/.test(name) && !EVENT_ONLY_TARGET_IDS.has(name);
export function grantReadsRecipient(row) {
  const ref = String(row?.target_ref ?? "").trim().toLowerCase();
  if (!ref || ref === "self") return false;
  return (String(row?.grant_amount ?? "").match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).some(isRecipientId);
}

// `recipient` ({ actorUuid, tokenUuid }) matters only to a recipient-relative row:
// its TARGET_* identifiers then read that creature. Without one they read the
// trigger's subject, so callers must pass it (grantApply, attachHealEffects).
export function describeGrant(row, ctx = {}, recipient = null) {
  const resource = String(row.grant_resource ?? "").trim().toLowerCase();
  const targetRef = row.target_ref ?? null;
  const casterActor = ctx.reactorActor ?? ctx.liveAttacker ?? null;
  // CASTER_LEVEL — same caster-scoped identifier the deal_damage path injects, so
  // heal / MP-drain formulas scale on the caster's level uniformly (here the resolver
  // actor IS the caster, so it equals CHAR_LEVEL, but exposing CASTER_LEVEL keeps
  // invocation authoring consistent across deal_damage + grant rows).
  const _casterLevel = Number(casterActor?.system?.props?.level ?? 0) || 0;
  let resolver = ctx.resolver
    ?? (casterActor
      ? buildSkillResolver({ actor: casterActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0, vars: { CASTER_LEVEL: _casterLevel } })
      : null);
  if (recipient?.actorUuid && resolver != null && grantReadsRecipient(row)) {
    const base = resolver;
    const ofRecipient = buildSkillResolver({
      actor: casterActor, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
      // subjectSnapshot belongs to the trigger's subject, so it must not stand in for the recipient.
      payload: { ...(ctx.payload ?? {}), subjectActorUuid: recipient.actorUuid, subjectTokenUuid: recipient.tokenUuid ?? null, subjectSnapshot: null },
    });
    resolver = (name, args) => (isRecipientId(name) ? ofRecipient : base)(name, args);
  }
  let amount = resolver != null
    ? evaluateFormula(row.grant_amount, resolver, 0)
    : _previewAmount(row.grant_amount, ctx);
  warnMissingAmount("grant", row, "grant_amount", row.grant_amount);
  // Itemized restore-modifier parts (e.g. "Secret Formula: +20") — returned so the
  // heal headline's tooltip and the applied heal read ONE list. Positive HP/MP only.
  let restoreParts = [];
  if (typeof amount === "number" && amount > 0 && (resource === "hp" || resource === "mp") && casterActor) {
    // skillType = the CASTING ITEM's skill_type. Required because BD stamps both
    // Skill and Spell as ar.kind "Skill", so `kind` alone can't identify a spell
    // (this is what ACTION_IS_SPELL keys off too). Powers Healing Up.
    restoreParts = resolveRestoreParts({
      actor: casterActor,
      // ar.countsAsItem: a Skill that also counts as an Inventory action
      // (skill_tags "inventory" — Tinkerer Alchemy) takes the item restore bonus.
      kind: ctx.actionResult?.countsAsItem ? "Item" : (ctx.actionResult?.kind ?? ctx.actionKind),
      skillType: ctx.skill?.system?.props?.skill_type ?? ctx.actionResult?.skillType ?? null,
      resource,
    });
    const restoreBonus = sumRestoreParts(restoreParts);
    if (restoreBonus > 0) amount += restoreBonus;
    // Potion Rain spread (adjust_grant): apply the action's restore op to the
    // FINAL amount (after Secret Formula). No-op when there's no grant adjustment.
    amount = applyGrantAdjust(amount, ctx.actionResult?.grantAdjust ?? ctx.grantAdjust);
  }
  return { resource, targetRef, amount, restoreParts };
}

// Undead / Zombie heal reversal (A1) — commits a reversed HP heal as DAMAGE through
// the normal damage write (applyDamageToTarget: shield, Mercy-style clamps, loss
// VFX, KO via the HP-derived defeat path), then itemizes it on the resource ledger
// as a damage loss caused by the healer, so damage reactions ("when I take damage",
// leech/reflect) hear it. Elementless, no affinity/DR ruling: it is the heal's own
// amount turned around, not an elemental hit. Returns an `applied` entry or null.
async function applyReversedHealDamage({ actor, token, amount, row, ctx, skipShield = false, logTag = "undead reversal" }) {
  const dmg = Math.floor(Number(amount) || 0);
  if (!actor || dmg <= 0) return null;
  const healerName = ctx.reactorActor?.name || ctx.skill?.name || "Heal";
  const inheritedSink = Array.isArray(ctx.battleLogSink) ? ctx.battleLogSink : null;
  const battleLogSink = inheritedSink ?? [];
  const tokenUuid = token?.uuid ?? token?.document?.uuid ?? null;
  try {
    // A pending damage-reaction chain on this creature lands before HP-before is read.
    {
      const _pending = flushPendingFollowUpsFor({ tokenUuid, actorUuid: actor.uuid ?? null });
      if (_pending) await _pending;
    }
    const hpBefore = readPropNum(actor, ["current_hp", "hp"]);
    const subjectSnapshot = captureSubjectSnapshot(actor);
    const res = await applyDamageToTarget({
      target: actor, damage: dmg, affinity: "NE", resource: "hp",
      targetName: actor.name, tokenUuid,
      sourceTokenUuid: ctx.reactorToken?.uuid ?? null,
      logPrefix: `${healerName} (${logTag}):`,
      logContext: { attackerName: healerName, element: "elementless", sourceType: "effect", sink: battleLogSink },
      skipShield,
    });
    const _director = ctx?.director
      ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
    if (_director) {
      const hpAfter = res?.hpAfterHit ?? readPropNum(actor, ["current_hp", "hp"]);
      const delta = hpAfter - hpBefore;
      if (delta !== 0) {
        try {
          fireResourceChangeTrigger({
            director: _director, actor, subjectSnapshot, isDamage: true,
            damageInstance: (!ctx?.isPassive && _director.state === "RESOLVE")
              ? (_director.ctx?.actionResult?._instanceId ?? null) : null,
            tokenUuid, resource: "hp",
            direction: delta < 0 ? "loss" : "recover", amount: Math.abs(delta),
            cause: "damage", element: "elementless",
            originLabel: ctx.sourceLabel ?? ctx.skill?.name ?? row.effect_label ?? "Heal",
            originUuid: ctx.sourceUuid ?? ctx.skill?.uuid ?? null,
            source: { actorUuid: ctx.reactorActor?.uuid ?? null, tokenUuid: ctx.reactorToken?.uuid ?? null },
            extra: { healReversed: true },
          });
        } catch (e) { warn("skill-effects.grant: reversed-heal ledger emit threw", e); }
      }
    }
    if (!inheritedSink && battleLogSink.length) await appendBattleLog(battleLogSink);
    log(`skill-effects: ${actor.name} is Undead/Zombie — ${logTag}: ${dmg} HP dealt as damage (row "${row.effect_label}")`);
    return { actorUuid: actor.uuid, resource: "hp", delta: -(res?.finalValue ?? dmg), healReversed: true };
  } catch (e) {
    warn(`skill-effects: ${logTag} failed on ${actor.name}`, e);
    return null;
  }
}

// The target text of the action running this chain — the cast item's own
// `skill_target`, else (a linked `_skill` inside a consumable) its container's.
function actionTargetTextOf(ctx) {
  const item = ctx?.skill ?? null;
  const own = String(item?.system?.props?.skill_target ?? "").trim();
  if (own) return own;
  try {
    const cid = String(item?.system?.container ?? "").trim();
    const container = cid ? item?.parent?.items?.get?.(cid) : null;
    return String(container?.system?.props?.skill_target ?? "").trim();
  } catch { return ""; }
}

// Revive on Undead (A2) — a KO-ally revive on a LIVING Undead / Zombie'd creature
// defeats it outright: its whole current HP as damage, past its Shield, through
// the normal commit (KO via the HP-derived defeat path, damage reactions fire).
// No affinity / DR (crush-like). Elites are not immune. A Mercy-style clamp AE on
// the victim can still hold it at 1 HP — the commit's own rules apply.
async function applyReviveOnUndead({ actor, token, row, ctx }) {
  const cur = readPropNum(actor, ["current_hp", "hp"]);
  if (!(cur > 0)) return null;
  return applyReversedHealDamage({ actor, token, amount: cur, row, ctx, skipShield: true, logTag: "revive on undead" });
}

// Sync dispatcher (see consumeResourceRun for why this is NOT async): preview →
// the heal/grant chip; apply → the async write path's promise.
function grantRun(row, ctx) {
  let { resource, targetRef, amount } = describeGrant(row, ctx);
  if (ctx?.mode === "preview") {
    // Recipient-relative: one number only when every known recipient gets the same.
    // Otherwise the formula, as _previewAmount does when it can't resolve: never the
    // trigger subject's figure.
    if (grantReadsRecipient(row)) {
      const each = new Set((ctx.recipients ?? []).map((r) => describeGrant(row, ctx, r).amount));
      amount = each.size === 1 ? [...each][0] : String(row.grant_amount);
    }
    // hp/mp render as a heal chip; other resources (fp/ip/shield/charge) as grant.
    if (resource === "hp" || resource === "mp") {
      return { type: "heal", resource, value: amount,
        valence: _valenceForResource(resource, amount), source: row.effect_label, targetRef };
    }
    return { type: "grant", what: resource, amount,
      valence: _valenceForResource(resource, amount), source: row.effect_label, targetRef };
  }
  return grantApply(row, ctx, { resource, targetRef, amount });
}

async function grantApply(row, ctx, { resource, targetRef, amount }) {
  const def = RESOURCE_PROPS[resource];
  if (!def) {
    warn(`skill-effects.grant: unknown resource "${row.grant_resource}" on row "${row.effect_label}"`);
    return { ok: false, kind: "grant", reason: "unknown-resource" };
  }

  // target_ref resolves to a token list. Without one, fail.
  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok) {
    return { ok: false, kind: "grant", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  }
  const tokens = targetResult.tokens;
  if (!tokens.length) {
    return { ok: false, kind: "grant", reason: "no-targets" };
  }
  // Recipient-relative row: one caster-side amount per recipient.
  const perRecipient = grantReadsRecipient(row)
    ? new Map(tokens.filter((t) => t?.actor).map((t) => [t, describeGrant(row, ctx,
        { actorUuid: t.actor.uuid, tokenUuid: t.uuid ?? t.document?.uuid ?? null }).amount]))
    : null;
  const amounts = perRecipient ? [...perRecipient.values()] : [amount];
  if (amounts.every((v) => v === 0)) {
    log(`skill-effects.grant: amount evaluated to 0 (row "${row.effect_label}"); skipping write`);
    return { ok: true, kind: "grant", applied: [], reason: "zero-amount" };
  }

  // Expiration Date (Merchant): a healing potion / delicacy the Merchant created may deal poison damage instead.
  // The amount is the skill's own (half level + SL x 10, halved on 2+ targets); poison can't be retyped.
  if (resource === "hp" && amounts.some((v) => v > 0) && ctx?.mode !== "preview" && !ctx?.captureMode) {
    let exp = null;
    try { exp = await globalThis.FUCompanion?.api?.merchant?.expiredFor?.(ctx, tokens); }
    catch (e) { warn("skill-effects.grant: Expiration Date ask threw", e); }
    if (exp?.amount > 0) {
      const expRow = { effect_label: `${row.effect_label}_expired`, effect_kind: "deal_damage", damage_amount: String(exp.amount),
        damage_element: "poison", damage_element_locked: true, damage_cause: "damage", attacker_name: "Expiration Date", target_ref: "__me_expired" };
      const expCtx = { ...ctx, resolvedTargets: new Map([...(ctx.resolvedTargets ?? new Map()), ["__me_expired", { ok: true, tokens }]]) };
      const r = await EFFECT_KIND_DISPATCH.deal_damage(expRow, expCtx);
      log(`skill-effects.grant: Expiration Date turned "${row.effect_label}" into ${exp.amount} poison damage`);
      return { ...(r ?? {}), ok: r?.ok !== false, kind: "grant", expired: true, applied: r?.applied ?? [] };
    }
  }

  const applied = [];
  const suppressSelfHpHeal = !!ctx.payload?.vismagusHpPaid && resource === "hp";
  // Apply-from-profile: for the PRIMARY grant (the one the COMPUTE profile previewed),
  // the per-target amount is already final — incoming-heal mult, Vismagus suppress, and
  // the per-target grant bonus are all baked into perTargetResults[].grantAmount. Consume
  // it instead of recomputing, so preview == applied by construction (one source).
  // Secondary / chain grants (no matching profile row) keep recomputing below.
  const primaryLabel = ctx.actionResult?.damage?.sourceLabel ?? null;
  const fromProfile = (primaryLabel && row.effect_label === primaryLabel)
    ? new Map((ctx.actionResult?.perTargetResults ?? [])
        .filter((r) => typeof r.grantAmount === "number")
        .map((r) => [r.tokenUuid, r.grantAmount]))
    : null;
  for (const token of tokens) {
    const actor = token.actor;
    if (!actor) {
      warn(`skill-effects.grant: token has no actor (${token.uuid})`);
      continue;
    }
    // The caster-side amount for THIS recipient (the same for all on an ordinary row).
    const baseAmount = perRecipient ? perRecipient.get(token) : amount;
    // Nothing to give, unless a card boost (adjust_grant) raised this recipient's figure.
    if (perRecipient && baseAmount === 0 && !(fromProfile?.get(token.uuid) > 0)) continue;
    // Vismagus self-heal suppression — if the caster paid HP for the
    // spell, they can't ALSO recover HP from it. Other targets unaffected.
    if (suppressSelfHpHeal && baseAmount > 0 && actor.uuid === ctx.reactorActor?.uuid) {
      log(`skill-effects.grant: Vismagus suppresses caster self-heal on row "${row.effect_label}"`);
      continue;
    }
    // Undead / Zombie heal reversal (A1): a positive HP heal lands as damage of the
    // caster-side amount (heal_receiving_* not applied). `baseAmount` is the caster-side
    // figure from describeGrant — the same one the profile previewed as reversed.
    // On the primary grant the profile's per-target figure wins (it already
    // skipped heal_receiving for a reversed row, and carries any card mutation).
    if (shouldReverseHeal(actor, { resource, amount: baseAmount, row })) {
      const revAmount = (fromProfile && fromProfile.has(token.uuid))
        ? (Number(fromProfile.get(token.uuid)) || 0) : baseAmount;
      const rev = await applyReversedHealDamage({ actor, token, amount: revAmount, row, ctx });
      if (rev) applied.push(rev);
      continue;
    }
    let recipAmount;
    if (fromProfile && fromProfile.has(token.uuid)) {
      // Single source: the precomputed per-target amount (already fully scaled).
      recipAmount = fromProfile.get(token.uuid);
    } else {
      // Re-exec path (secondary / chain grants). Incoming-restore adjustment
      // (RECIPIENT side): scale HP recovery by the healed actor's
      // heal_receiving_mod_all (Bleed -50%), then add heal_receiving_flat_all
      // (Vitality Up +5). MP recovery takes the same treatment through its own
      // key pair (Wither -50% mana gain) — the two resources are scoped
      // separately so a status can dampen one without touching the other.
      recipAmount = baseAmount;
      if (baseAmount > 0) {
        if (resource === "hp")      recipAmount = applyHealReceiving(actor, baseAmount);
        else if (resource === "mp") recipAmount = applyMpReceiving(actor, baseAmount);
      }
      // Performer-side per-target heal boosts (Cognitive Focus "+SL×2 to my focus")
      // are NOT re-derived here — they ride the adjust_grant card-mutation and are
      // already baked into the PRIMARY grant's perTargetResults (the fromProfile
      // branch above). Secondary/chain grants don't carry the boost by design.
    }
    // Camp buffs: Double Portion / Pep Talk raise a recovery, Daydream cuts an
    // HP loss somebody else's effect causes (a loss from your own is a price).
    if (resource === "hp" || resource === "mp") recipAmount = await campRecovery(actor, resource, recipAmount);
    if (resource === "hp" && recipAmount < 0 && actor.uuid !== ctx.reactorActor?.uuid && findCampBuff(actor, "daydream")) {
      try { recipAmount = -(await (await campBuffs()).askDaydream(actor, -recipAmount)); }
      catch (e) { warn("skill-effects.grant: Daydream threw", e); }
    }
    const subjectSnapshot = resource === "hp" && recipAmount < 0 ? captureSubjectSnapshot(actor) : null;
    // Skillful Dosage: the healer's spell / delicacy / potion may lift HP / MP to 150% of Max
    const dosage = (resource === "hp" || resource === "mp") && recipAmount > 0 ? { healer: ctx.reactorActor ?? null, source: ctx.skill ?? null } : null;
    const result = await writeResourceDelta(actor, def, recipAmount, { dosage });
    if (result.ok) {
      if (result.applied > 0 && (resource === "hp" || resource === "mp")) import("./symbols.js").then((m) => m.onRecovery(actor, token?.uuid ?? token?.document?.uuid ?? null)).catch(() => {});
      applied.push({ actorUuid: actor.uuid, resource, delta: result.applied, newValue: result.newValue });
      // Itemize onto the director's post-commit resource ledger, the way
      // deal_damage / consume_resource / the attack path already do. The ledger
      // family documents `cause: grant`, but no effect-row grant ever emitted it,
      // so a "when I gain MP" reaction (Elemental Overflow's mid-turn trigger)
      // could be probed with a hand-built payload and still never fire in play.
      // Uses the ACTUAL applied delta (clamped at max), so a grant that moves
      // nothing emits nothing. No-op out of combat (getActiveDirector() → null).
      if (result.applied) {
        const _director = ctx?.director
          ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
        if (_director) {
          try {
            fireResourceChangeTrigger({
              director: _director, actor, subjectSnapshot,
              tokenUuid: token.uuid ?? token.document?.uuid ?? null,
              resource, direction: result.applied > 0 ? "recover" : "loss", amount: Math.abs(result.applied),
              cause: "grant",
              source: { actorUuid: ctx.reactorActor?.uuid ?? null, tokenUuid: ctx.reactorToken?.uuid ?? null },
              originLabel: ctx.sourceLabel ?? ctx.skill?.name ?? row.effect_label ?? "Grant",
              originUuid: ctx.sourceUuid ?? ctx.skill?.uuid ?? null,
              extra: { requested: Math.abs(Number(recipAmount) || 0), preValue: result.newValue - result.applied },
            });
          } catch (e) { warn("skill-effects.grant: ledger emit threw", e); }
        }
      }
      // Recover VFX on a positive grant (heal / restore). A negative grant
      // (drain authored as a grant) is a loss; per the loss-VFX scoping
      // decision that path stays silent, so we only float gains here.
      if (result.applied > 0) {
        fireResourceGainVfx({ tokenUuid: token.uuid, resource, amount: result.applied, noMerge: moveKeepsSeparateNumbers(ctx) });
        if (resource === "hp" || resource === "shield") {
          // hp grant: HP band moves, standing shield rides along. shield
          // grant: shield band moves, current HP rides along.
          const isShield = resource === "shield";
          const hpNow = readPropNum(actor, ["current_hp", "hp"]);
          const shNow = readPropNum(actor, ["shield_value"], 0);
          fireNpcHpBar({
            tokenUuid: token.uuid, actor,
            hpBefore: isShield ? hpNow : result.newValue - result.applied,
            hpAfter: isShield ? hpNow : result.newValue,
            maxHp: readPropNum(actor, ["max_hp"]),
            shieldBefore: isShield ? result.newValue - result.applied : shNow,
            shieldAfter: isShield ? result.newValue : shNow,
          });
        }
      }
    }
  }
  log(`skill-effects.grant: row "${row.effect_label}" applied ${amounts.join("/")} ${resource} to ${applied.length} actor(s)`);
  return { ok: true, kind: "grant", applied };
}

// ── set_resource (raise-to-value / shield-apply / restore-revive) ────────
//
// Sets a resource UP TO a value — newValue = clamp(max(current, amount),
// hardMin, max). NEVER lowers (raise-only). Two canonical uses:
//   - Shield application — RAW: a new Shield does NOT stack; you keep the
//     BIGGER of the two (Golem Soulstone "gain 10 Shield" → max(cur, 10)).
//   - Restore-to-value revive — Phoenix Feather "restore HP to the Crisis
//     score" → max(cur, MAX_HP/2); a KO ally (0 HP) comes back at Crisis.
//     Setting HP > 0 un-defeats them (defeated is HP-derived, no flag).
//
// Row fields: grant_resource (hp|mp|shield|…), grant_amount (formula —
//   evaluated per target so MAX_HP reads the VICTIM's sheet), target_ref.
// ── UNIFIED set_resource ───────────────────────────────────────────────────
// Shared field reads (resource / amount FORMULA / target). The value is
// evaluated PER TARGET at apply (reads the victim's sheet), so describe carries
// the formula; the preview chip shows _previewAmount of the same formula.
function describeSetResource(row) {
  warnMissingAmount("set_resource", row, "grant_amount/set_amount", row.grant_amount ?? row.set_amount);
  return {
    resource: String(row.grant_resource ?? row.set_resource ?? "").trim().toLowerCase(),
    amountFormula: row.grant_amount ?? row.set_amount,
    targetRef: row.target_ref ?? null,
  };
}

function setResourceRun(row, ctx) {
  const d = describeSetResource(row);
  if (ctx?.mode === "preview") {
    const value = _previewAmount(d.amountFormula, ctx);
    return { type: (d.resource === "hp" || d.resource === "mp") ? "heal" : "grant",
      resource: d.resource, what: d.resource, value, amount: value, valence: "beneficial",
      source: row.effect_label, targetRef: d.targetRef };
  }
  return setResourceApply(row, ctx, d);
}

async function setResourceApply(row, ctx, { resource, amountFormula, targetRef }) {
  const def = RESOURCE_PROPS[resource];
  if (!def) {
    warn(`skill-effects.set_resource: unknown resource "${resource}" on row "${row.effect_label}"`);
    return { ok: false, kind: "set_resource", reason: "unknown-resource" };
  }
  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok || !targetResult.tokens.length) {
    return { ok: false, kind: "set_resource", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  }
  const applied = [];
  // Revive on Undead (A2): a KO-ally revive (Phoenix Feather) cast on a LIVING
  // Undead / Zombie'd creature defeats it outright instead of raising HP.
  const reviveOnUndead = resource === "hp" && !rowIgnoresUndead(row)
    && targetsKnockedOutAlly(actionTargetTextOf(ctx));
  for (const token of targetResult.tokens) {
    const actor = token.actor;
    if (!actor) continue;
    if (reviveOnUndead && readPropNum(actor, ["current_hp", "hp"]) > 0 && isHealReversedActor(actor)) {
      // A revive-kill-immune creature (Nidhogg) shrugs the revive off: no kill, no HP.
      if (isReviveKillImmune(actor)) { log(`skill-effects: ${actor.name} is immune to revive kills — revive has no effect`); continue; }
      const rev = await applyReviveOnUndead({ actor, token, row, ctx });
      if (rev) applied.push(rev);
      continue;
    }
    // CASTER_LEVEL — the acting creature's level, as grant/deal_damage expose it.
    // The formula is evaluated with the TARGET as actor (CUR_HP / MAX_HP read the
    // victim), so a caster-bracket amount needs this: Placebo Energy raises
    // current HP by exactly the caster-level amount its fade later removes,
    // untouched by heal-receiving modifiers (a set, not a heal).
    const _casterLvl = Number((ctx.reactorActor ?? ctx.liveAttacker)?.system?.props?.level ?? 0) || 0;
    const resolver = buildSkillResolver({ actor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0, vars: { CASTER_LEVEL: _casterLvl } });
    let value = Math.floor(Number(evaluateFormula(amountFormula, resolver, 0)) || 0);
    const maxVal = def.max ? (Number(actor.system?.props?.[def.max]) || null) : null;
    if (maxVal != null) value = Math.min(value, maxVal);
    value = Math.max(def.hardMin ?? 0, value);
    const cur = Number(actor.system?.props?.[def.prop] ?? 0) || 0;
    const newValue = Math.max(cur, value); // raise-only
    if (newValue === cur) {
      log(`skill-effects.set_resource: ${actor.name} ${resource} already ≥ ${value} (cur ${cur}); no change`);
      continue;
    }
    try {
      await actor.update({ [`system.props.${def.prop}`]: newValue });
      applied.push({ actorUuid: actor.uuid, resource, from: cur, to: newValue });
      try { fireResourceGainVfx({ tokenUuid: token.uuid, resource, amount: newValue - cur, noMerge: moveKeepsSeparateNumbers(ctx) }); } catch {}
      if (resource === "hp" || resource === "shield") {
        // Covers both the restore-revive (hp) and shield-apply (Golem
        // Soulstone "gain 10 Shield") uses of set_resource.
        const isShield = resource === "shield";
        const hpNow = readPropNum(actor, ["current_hp", "hp"]);
        const shNow = readPropNum(actor, ["shield_value"], 0);
        fireNpcHpBar({
          tokenUuid: token.uuid, actor,
          hpBefore: isShield ? hpNow : cur, hpAfter: isShield ? hpNow : newValue,
          maxHp: readPropNum(actor, ["max_hp"]),
          shieldBefore: isShield ? cur : shNow, shieldAfter: isShield ? newValue : shNow,
        });
      }
      log(`skill-effects.set_resource: ${actor.name} ${resource} ${cur} → ${newValue} (row "${row.effect_label}")`);
      // Off the resource ledger, so a revive from 0 HP stands the creature up
      // here (KO status + pose) instead of at its next HP event.
      if (resource === "hp" && cur <= 0) {
        await settleRevive(actor).catch((e) => warn(`skill-effects.set_resource: revive settle failed on ${actor.name}`, e));
      }
    } catch (e) { warn(`skill-effects.set_resource: update failed on ${actor.name}`, e); }
  }
  return { ok: true, kind: "set_resource", applied };
}

// ── deal_damage ────────────────────────────────────────────────────────
//
// Deal element-typed damage OUTRIGHT to the target(s) — the offensive
// counterpart to `grant` (a raw resource delta with no affinity). Routes
// through the BD-native damage path: `computeIncomingDamage` (the incoming
// ruleset — DR + affinity + damage_taken_mult) → `applyDamageToTarget` (the
// single BD-supervised commit), so target affinity (VU ×2 / RS ½ / IM ×0 /
// AB → heal) applies automatically and the hit shares the attack pipeline's
// shield/Mercy/VFX handling. (Was the Gen-2 Universal Damage API,
// `FUCompanion.api.applyDamage.applyToActor`, which dragged in legacy chat-card
// display; retired here as part of the Gen-3 damage unification.)
// For status ticks (Burn) and any reaction that INFLICTS flat/elemental
// damage rather than modifying an in-flight attack (that is `add_damage`).
//
// Row fields:
//   damage_element  | element   — "fire" | "ice" | … | "physical" (default "elementless")
//   damage_amount   | amount    — formula evaluated PER TARGET (so MAX_HP / CUR_HP
//                                 read the VICTIM's sheet). Floored; ≤0 skips.
//   target_ref                  — defaults to "self".
//   attacker_name               — display label (default the skill/AE name).
// (`damage_verbosity` is no longer honored — Gen 3 has no verbosity knob yet;
//  the hit surfaces via the director VFX + log. Re-add if a silent tick is needed.)
// No attacker outgoing modifiers are applied (status/environmental damage),
// so a self-tick is not inflated by the bearer's own damage bonuses.
// ── UNIFIED deal_damage ────────────────────────────────────────────────────
// describeDealDamage centralizes the row field reads — element, amount FORMULA,
// target, ledger cause, ignore-affinity — shared by the damage chip (preview)
// and the per-victim damage write (apply). The amount is evaluated PER TARGET at
// apply (MAX_HP/CUR_HP read the victim's sheet), so describe carries the formula,
// not a number. The VAR_<elem> fallback differs by mode: the preview shows
// "varies" while the element pick is still pending, apply falls back to
// "elementless" — so describe returns the raw resolution and each mode finishes.
function describeDealDamage(row, ctx = {}) {
  // Element may be a literal ("fire") OR a chain-local variable reference
  // ("VAR_ELEMENT") set earlier by a `prompt_element` row, so one deal_damage can
  // deal whatever type the player just chose (Meteor Shower, Infusions). VAR_
  // reads the STRING stashed on _chainVars (preview: ctx.chainVars; apply:
  // ctx.payload._chainVars — the same bag prompt_number uses for numbers).
  const rawElement = String(row.damage_element ?? row.element ?? "elementless").trim();
  const isVar = /^var_/i.test(rawElement);
  let resolvedElement = null;
  if (isVar) {
    const key = rawElement.slice(4).toLowerCase().trim();
    const chainVars = ctx.chainVars ?? ctx.payload?._chainVars ?? null;
    const v = chainVars?.[key];
    resolvedElement = (typeof v === "string" && v.trim()) ? v.toLowerCase() : null;
  } else {
    resolvedElement = rawElement.toLowerCase();
  }
  return {
    isVar, resolvedElement,
    amountFormula: row.damage_amount ?? row.amount ?? "0",
    targetRef: row.target_ref || "self",
    // Opt-out of affinity (RS/VU/IM/AB) for flat/"true" effect damage — e.g. a
    // fixed opposed-check consequence (Pounce's 20) that should land regardless of
    // the target's resistances. Default off, so elemental ticks (Burn) respect it.
    ignoreAffinity: row.damage_ignore_affinity === true || String(row.damage_ignore_affinity).toLowerCase() === "true",
    // Resource-ledger cause: deal_damage is direct/elemental damage (status ticks,
    // opposed-check consequences, riders), HAZARD by default so it doesn't trip
    // "player-inflicted damage" reactions; authors set damage_cause:"damage" for
    // inflicted deal_damage that should count as an attack.
    damageCause: String(row.damage_cause ?? "").trim().toLowerCase() || "hazard",
    // Which resource the damage comes off — "hp" (default) or "mp" (MP-burn:
    // Curse's drain, MP-damage spells). The "mp" route uses applyDamageToTarget's
    // MP path, which clamps at 0 and fires the −N loss VFX but skips affinity /
    // shield / the HP crisis-ledger (MP loss has none of those).
    damageResource: String(row.damage_resource ?? "hp").trim().toLowerCase() || "hp",
    // Action keywords carried by THIS damage instance (comma/newline list) —
    // the effect-damage counterpart of a weapon's `action_keywords` prop and of
    // an `apply_action_keyword` reaction. `crush` and `expose` are read by the
    // incoming ruleset (Crush: bypasses Immunity + damage reduction; Expose: affinity one stage lower), which is what
    // lets a curse/drain land past DR and Immunity.
    damageKeywords: String(row.damage_keywords ?? "").trim(),
    // HP-only damage that ignores the victim's Shield (see applyDamageToTarget's
    // skipShield). Default off.
    skipShield: row.damage_skip_shield === true || String(row.damage_skip_shield ?? "").trim().toLowerCase() === "true",
    // Weapon-strike identity for effect damage (timed_strikes / Renzokuken): the
    // range ("melee"/"ranged") feeds range-keyed incoming DR and the weapon family
    // ("sword") the target's weapon efficiency. Blank = ambient effect damage.
    damageRange: String(row.damage_range ?? "").trim().toLowerCase() || null,
    damageWeaponType: String(row.damage_weapon_type ?? "").trim().toLowerCase() || null,
    // The amount already carries the dealer's outgoing bonuses (a pre-computed
    // weapon swing) — skip the outgoing pass so they are not added per strike.
    skipOutgoing: row.damage_skip_outgoing === true || String(row.damage_skip_outgoing ?? "").trim().toLowerCase() === "true",
  };
}

function dealDamageRun(row, ctx) {
  const d = describeDealDamage(row, ctx);
  if (ctx?.mode === "preview") {
    return {
      type: "damage",
      element: d.isVar ? (d.resolvedElement ?? "varies") : d.resolvedElement,
      resource: d.damageResource, damageClass: "effect",
      value: _previewAmount(d.amountFormula, ctx),
      valence: "harmful", source: row.effect_label, targetRef: d.targetRef,
    };
  }
  return dealDamageApply(row, ctx, d);
}

// One victim's damage from a deal_damage row, WITHOUT applying it: the amount (the formula read against the victim,
// the conflict-event multiplier), the dealer's outgoing pass, the keywords (the row's + the dealer's AE ones), the
// hazard rule and the incoming ruleset (DR, affinity, class, multipliers). dealDamageApply commits what this returns;
// the action card's Result preview (previewEffectDamage) shows it, so the two cannot disagree.
// `vars` overrides resolver identifiers — the preview passes CUR_HP / CUR_MP as an earlier row left them.
// Returns { amount, element, isMp, ruled } (ruled null for MP loss and for amount ≤ 0).
async function ruleDealDamageForVictim(row, d, ctx, { actor, applierActor = null, casterLevel = 0, casterShield = 0, vars = null } = {}) {
  let element = d.isVar ? (d.resolvedElement ?? "elementless") : d.resolvedElement;
  // Menacing (Chanter tone): the bearer's first damage before the singer's next turn becomes the key's type (HP damage
  // only; the AE consumes itself on creature_takes_damage). Twin of the attack path in action-profile.buildPerTarget.
  if (d.damageResource !== "mp" && row?.damage_element_locked !== true) {   // a locked type (Expiration Date's poison) never changes
    const men = String(actor?.flags?.["fabula-ultima-companion"]?.menacing_element ?? "").trim().toLowerCase();
    if (men) element = men;
  }
  const amountFormula = d.amountFormula;
  const ignoreAffinity = d.ignoreAffinity;
  // Per-target resolver so MAX_HP / CUR_HP read the VICTIM's sheet.
  const resolver = buildSkillResolver({
    actor,
    payload: ctx.payload,
    skill: ctx.skill,
    round: ctx.dCombat?.round ?? 0,
    // APPLIER_LEVEL (Hexer's Aura of Decay, 2026-12-16): the level of the creature that APPLIED the AE carrying this
    // row (a "cast on an ally, scales with MY level" aura). CASTER_LEVEL there reads the bearer; off an AE it is the caster.
    vars: { CASTER_LEVEL: casterLevel, CASTER_SHIELD: casterShield,
      APPLIER_LEVEL: Number(applierActor?.system?.props?.level ?? NaN) || casterLevel, ...(vars ?? {}) },
  });
  let amount = Math.floor(Number(evaluateFormula(amountFormula, resolver, 0)) || 0);
  // Conflict-event status-damage multiplier (Sylphid Blaze: Burn ×1.1). Keyed
  // on `emit_status`, which the status's own tick row carries AND the
  // trigger_status replay sets (Flame Claw / Meteor run the same tick).
  // Before affinity, floored — same place the tick's own formula lands.
  {
    const tickStatus = String(row.emit_status ?? "").trim();
    if (tickStatus && amount > 0) {
      const mult = await conflictEventModifier(ctx, "statusDamage", tickStatus);
      if (mult !== 1) {
        const next = Math.floor(amount * mult);
        log(`skill-effects.deal_damage: conflict event ${tickStatus} ×${mult} on ${actor.name} — ${amount} → ${next}`);
        amount = next;
      }
    }
  }
  if (amount <= 0) return { amount, element, isMp: d.damageResource === "mp", ruled: null };
  // BD-native incoming ruleset → BD-supervised commit (Gen 3). Replaces the
  // Gen-2 apply-damage-core path (which dragged in the legacy chat-card
  // display). No attacker OUTGOING modifiers — status/environmental damage
  // isn't inflated by the bearer's own bonuses; the base is baked in the
  // damage_amount formula. The commit also applies shield absorption and the
  // Mercy reaction-AE clamp (shared with the attack pipeline).
  // MP-burn (damage_resource "mp") goes straight to applyDamageToTarget's MP
  // path — no affinity/shield ruling (MP loss has neither). HP damage takes the
  // full incoming ruleset. Both clamp at 0 + fire their loss VFX inside the commit.
  // EXCEPTION (ruling 2026-08-02) — when the damage IS sourced from a
  // creature, that creature's outgoing modifiers apply. This covers a
  // consumable they use, a spell's deal_damage rider, and an AE-carried
  // rider such as delayed damage (credited to the APPLIER, not the bearer).
  // What stays ambient, per the same ruling:
  //   • canonical status ticks (Burn, Envenom, …) — a condition is not
  //     "owned" by anyone; neither the bearer's nor the applier's bonuses
  //     inflate it. Detected via the curated Debuff/Buff containers by
  //     status id, so it holds for any condition added later.
  //   • anything where the source resolves to the victim itself.
  // Reuses the public pure-math entry so the outgoing key family stays in
  // one place. targetProps is deliberately omitted — target-side reduction
  // and affinity belong to computeIncomingDamage below; passing it here
  // would apply them twice. attackRange/isSpellish/weaponType are left at
  // their defaults, so only `_all`, `_{element}` and `_item` contribute: an
  // effect row has no weapon and no melee/ranged identity to speak of.
  // `_item` DOES apply when the row's source is a consumable — using an item
  // is exactly what `extra_damage_mod_item` scores (Zarg's +4 → Wind Stone
  // 40 becomes 44). Both the consumable-carries-effect_table shape and the
  // linked-`_skill`-inside-a-container shape count as an item use.
  // Same caster chain CASTER_LEVEL/describeGrant use — reactorActor is the
  // acting creature on a direct cast, liveAttacker at preview, applierActor
  // only for an AE-carried rider. (An earlier `isPassive === false` gate here
  // was dead: on a direct cast the flag is undefined, so no caster ever
  // resolved and the whole outgoing pass silently no-opped.)
  let _srcActor = ctx.reactorActor ?? ctx.liveAttacker ?? applierActor ?? null;
  // A Skill that also counts as an Inventory action (ar.countsAsItem, skill_tags
  // "inventory" — Tinkerer Alchemy) is an item use for extra_damage_mod_item.
  let _isItemUse = !ctx.sourceUuid && ctx.actionResult?.countsAsItem === true;
  if (_srcActor && !_isItemUse) {
    try {
      // The row's carrier. `ctx.sourceUuid` is populated only for AE-carried
      // rows (riders / ticks); a DIRECT cast leaves it null and exposes the
      // cast document as `ctx.skill` — keying off sourceUuid alone made this
      // whole branch dead for the ordinary "use a consumable" case.
      const _carrier = ctx.sourceUuid ? await fromUuid(ctx.sourceUuid).catch(() => null) : null;
      if (_carrier?.documentName === "ActiveEffect"
          && resolveCanonicalConditionTemplate(_carrier.statuses)) {
        _srcActor = null;   // ambient condition tick
      }
      const _srcItem = _carrier?.documentName === "Item" ? _carrier : (ctx.skill ?? null);
      if (_srcActor && _srcItem) {
        const _own = String(_srcItem.system?.props?.item_type ?? "").toLowerCase();
        if (_own === "consumable") _isItemUse = true;
        else {
          // Linked `_skill` — the consumable identity lives on its container.
          // Resolve against the item's OWN parent actor, not the caster: a
          // shared-stash item is used by someone who doesn't own it.
          const _cid = String(_srcItem.system?.container ?? "").trim();
          const _container = _cid ? _srcItem.parent?.items?.get?.(_cid) : null;
          _isItemUse = String(_container?.system?.props?.item_type ?? "").toLowerCase() === "consumable";
        }
      }
    } catch { /* carrier gone — treat as ambient */ }
  }
  if (_srcActor && _srcActor.id === actor.id) _srcActor = null;
  let _outgoing = amount;
  if (_srcActor && !d.skipOutgoing) {
    try {
      const _c = globalThis.FUCompanion?.api?.applyDamage?.compute?.({
        baseDamage: amount,
        elementType: element,
        isItem: _isItemUse,
        attackerProps: _srcActor.system?.props ?? null,
      });
      if (Number.isFinite(_c?.finalPreAffinity)) _outgoing = _c.finalPreAffinity;
    } catch (e) {
      warn("skill-effects.deal_damage: outgoing-modifier pass failed", e);
    }
  }
  // MP-burn keeps the RAW `amount`, not `_outgoing`: the extra_damage_mod_*
  // family scores damage dealt, and draining MP is resource denial rather
  // than damage (it already skips affinity and shield for the same reason).
  const isMp = d.damageResource === "mp";
  // The dealer's AE-granted outgoing keywords (outgoing_action_keywords —
  // Phantom Strength's ignore_affinity) join the row's own. Not on self-damage
  // (_srcActor is nulled for that above) and not on an ambient condition tick.
  const _aeKw = _srcActor ? aeOutgoingActionKeywords(_srcActor) : [];
  const _kw = _aeKw.length
    ? [...new Set([...(Array.isArray(d.damageKeywords) ? d.damageKeywords : String(d.damageKeywords ?? "").split(/[,\n]/))
        .map((k) => String(k).trim().toLowerCase()).filter(Boolean), ..._aeKw])]
    : d.damageKeywords;
  // Field-hazard damage (Traveler's Cloak / Hunter Boots halve it). NOT the
  // ledger cause alone: blank-cause rows default to "hazard" and that covers
  // monster riders, consumables and self-recoil. A hazard is damage carried
  // by a status-condition AE (Burn, Envenomed ticks) or by an AE tagged
  // "hazard" (Scorching Ground, the Valley storm's Lightning Rod). Lethal
  // formulas (Doomed / Virus read CUR_HP) and Crush stay untouched.
  let _hazardTick = false;
  if (!isMp && d.damageCause === "hazard") {
    try {
      const _hc = ctx.sourceUuid ? await fromUuid(ctx.sourceUuid).catch(() => null) : null;
      if (_hc?.documentName === "ActiveEffect") {
        const _tags = Array.from(_hc.system?.tags ?? []).map((t) => String(t).toLowerCase());
        _hazardTick = _tags.includes("hazard") || !!resolveCanonicalConditionTemplate(_hc.statuses);
      }
    } catch { /* carrier gone — not a hazard */ }
    if (_hazardTick) {
      const _kwl = (Array.isArray(_kw) ? _kw : String(_kw ?? "").split(/[,\n]/))
        .map((k) => String(k).trim().toLowerCase());
      if (_kwl.includes("crush") || /\bCUR(RENT)?_HP\b/i.test(String(amountFormula ?? ""))) _hazardTick = false;
    }
  }
  const ruled = isMp ? null : computeIncomingDamage(actor, {
    base: _outgoing, element, ignoreAffinity, keywords: _kw,
    range: d.damageRange, weaponType: d.damageWeaponType,
    hazard: _hazardTick, attackerActor: _srcActor,
  });
  return { amount, element, isMp, ruled };
}

// ── Effect-damage preview (the action card's Result for a no-Check action, user 2026-12-05) ─────────────────
// What each target would take from the activation's deal_damage rows aimed at the action's targets, computed with
// ruleDealDamageForVictim — the exact numbers dealDamageApply commits. Rows run in chain order and each one sees the
// target as the rows before it left it (Rahu's Eclipse: the HP row reads CUR_MP before the MP row drains it). Rows
// whose condition_formula is false are skipped, as at dispatch. Nothing is written. Returns null when the activation
// has no such row, else [{ tokenUuid, actorUuid, name, disposition, hp, maxHp, mp, maxMp, lines:[{ resource,
// element, amount, affinity }] }] — plain data, safe to ship to player clients.
// Not modelled (the card is a forecast, the hit is the truth): rows between the damage rows that change the target
// (an apply_ae that makes it Vulnerable), Shields (absorbed at commit), the Mercy clamp, reactions at Confirm.
export async function previewEffectDamage({ effectTable, startRef, targets = [], casterActor = null, skill = null, round = 0, chainVars = null, countsAsItem = false } = {}) {
  const R = EffectDamageRules;
  const rows = R.actionTargetDamageRows(effectTable, startRef);
  if (!rows.length || !Array.isArray(targets) || !targets.length) return null;
  const { evaluateFormula: evalF, buildSkillResolver: buildR } = await getSkillFormulas();
  const payload = { targets, _chainVars: chainVars };
  const ctx = { payload, skill, dCombat: { round }, reactorActor: casterActor, actionResult: { countsAsItem: !!countsAsItem }, chainVars };
  const casterLevel = Number(casterActor?.system?.props?.level ?? 0) || 0;
  const casterShield = Number(casterActor?.system?.props?.shield_value ?? 0) || 0;
  // Dispatch-time condition gate, judged once against the caster (applyEffectRow's resolver).
  const live = rows.filter((row) => {
    const cond = String(row.condition_formula ?? "").trim();
    if (!cond) return true;
    try { return !!evalF(cond, buildR({ actor: casterActor, payload, skill, round }), 0); } catch { return true; }
  });
  if (!live.length) return null;
  const out = [];
  for (const t of targets) {
    let actor = null;
    try {
      const td = t?.tokenUuid ? await fromUuid(t.tokenUuid) : null;
      actor = td?.actor ?? (t?.actorUuid ? await fromUuid(t.actorUuid) : null);
    } catch { actor = null; }
    if (!actor) continue;
    const P = actor.system?.props ?? {};
    let state = { hp: Number(P.current_hp) || 0, maxHp: Number(P.max_hp) || 0, mp: Number(P.current_mp) || 0 };
    const start = { ...state, maxMp: Number(P.max_mp) || 0 };
    const lines = [];
    for (const row of live) {
      const d = describeDealDamage(row, ctx);
      let r = null;
      try {
        r = await ruleDealDamageForVictim(row, d, ctx, { actor, casterLevel, casterShield, vars: { CUR_HP: state.hp, CUR_MP: state.mp } });
      } catch (e) { warn(`skill-effects.previewEffectDamage: "${row.effect_label}" threw on ${actor.name}`, e); continue; }
      if (!r || r.amount <= 0) continue;
      const line = r.isMp
        ? { resource: "mp", element: r.element, amount: Math.min(r.amount, Math.max(0, state.mp)), affinity: "NE" }
        : { resource: "hp", element: r.element, amount: Math.max(0, Math.floor(Number(r.ruled?.damage) || 0)), affinity: r.ruled?.affinity ?? "NE" };
      lines.push(line);
      state = R.stepState(state, line);
    }
    // A target that takes nothing (0 MP to lose) stays listed, as "No damage": every target is on the card.
    out.push({
      tokenUuid: t.tokenUuid ?? null, actorUuid: t.actorUuid ?? actor.uuid ?? null, name: t.name ?? actor.name,
      disposition: t.disposition ?? null, hp: start.hp, maxHp: start.maxHp, mp: start.mp, maxMp: start.maxMp, lines,
    });
  }
  return out.length ? out : null;
}

async function dealDamageApply(row, ctx, d) {
  // Suppression: a menu-picked invocation's damage is LIFTED into the action's
  // primary (perTargetResults) at COMPUTE and applied there with the full reaction
  // set. The chain's own deal_damage would then double-apply, so RESOLVE sets
  // ctx.suppressDealDamage to make it a no-op. Scoped to lifted skills only.
  if (ctx?.suppressDealDamage) {
    return { ok: true, kind: "deal_damage", suppressed: true, applied: [] };
  }
  const element = d.isVar ? (d.resolvedElement ?? "elementless") : d.resolvedElement;
  const amountFormula = d.amountFormula;
  const targetRef = d.targetRef;
  const ignoreAffinity = d.ignoreAffinity;
  const damageCause = d.damageCause;
  // Caster attribution — for an AE-carried reaction rider (Searing Brand's
  // explosion), credit the AE's applier (Fafnir) as the damage CAUSE so the hit
  // reads as caster-inflicted: reflect/leech reactions on the bearer point back
  // at the caster, and the battle log names them. Falls back to the carrier/skill
  // name when no applier is attributed (status ticks, self-effects).
  const applierActor = ctx.appliedByActorUuid
    ? await fromUuid(ctx.appliedByActorUuid).catch(() => null)
    : null;
  const attackerName = row.attacker_name || applierActor?.name || ctx.skill?.name || "Effect";
  const causeSource = ctx.appliedByActorUuid
    ? { actorUuid: ctx.appliedByActorUuid, tokenUuid: ctx.appliedByTokenUuid ?? null }
    : {};

  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok || !targetResult.tokens.length) {
    return { ok: false, kind: "deal_damage", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  }
  // Battle-log sink: inherit the owning action's sink when fired as a rider
  // (so an attack + its deal_damage riders coalesce into ONE write), else own a
  // local sink and flush it here (a standalone Burn tick = one write; a multi-
  // target deal_damage = one write for all its targets).
  const inheritedSink = Array.isArray(ctx.battleLogSink) ? ctx.battleLogSink : null;
  const battleLogSink = inheritedSink ?? [];
  // CASTER_LEVEL — the ACTING creature's total level, injected so a caster-scaled
  // formula (e.g. Invoker invocations: +5 damage at Lv20, +10 at Lv40) reads the
  // CASTER's level even though the per-target resolver below binds `actor` to the
  // VICTIM (for MAX_HP/CUR_HP). Threaded via the resolver's `vars` hook. Falls back
  // to the AE applier for rider damage, then 0 (no bonus) when no caster is known.
  const _casterLevel = Number(
    (ctx.reactorActor ?? ctx.liveAttacker ?? applierActor)?.system?.props?.level ?? 0
  ) || 0;
  // CASTER_SHIELD — the ACTING creature's live shield buffer, injected so a
  // caster-scoped shield formula reads the CASTER's remaining shield even though
  // the per-target resolver below binds `actor` to the VICTIM. `CUR_SHIELD` there
  // would read the victim's (usually 0) shield — the wrong actor. Powers Geist's
  // Shadow Wall detonate: "deal Dark to all enemies = the caster's REMAINING
  // shield at round-end" (evaluated at fire-time, so chipping the shield during
  // the round lowers the blast). Same `vars`-hook pattern as CASTER_LEVEL.
  const _casterShield = Number(
    (ctx.reactorActor ?? ctx.liveAttacker ?? applierActor)?.system?.props?.shield_value ?? 0
  ) || 0;
  const applied = [];
  for (const token of resolveLastOrder(targetResult.tokens, (t) => t?.actor)) {
    const actor = token.actor;
    if (!actor) continue;
    // A damage-reaction chain still pending on this victim (deferred-followups.js)
    // lands before its amount, affinity and HP-before are read.
    {
      const _pending = flushPendingFollowUpsFor({ tokenUuid: token.uuid ?? token.document?.uuid ?? null, actorUuid: actor.uuid ?? null });
      if (_pending) await _pending;
    }
    // The victim's number: amount (formula + conflict multiplier), the dealer's outgoing pass, keywords, hazard and
    // the incoming ruleset. Shared with the card's preview (previewEffectDamage) so the card can't drift from the hit.
    let _rd = null;
    try {
      _rd = await ruleDealDamageForVictim(row, d, ctx, { actor, applierActor, casterLevel: _casterLevel, casterShield: _casterShield });
    } catch (e) {
      warn(`skill-effects.deal_damage: ruling the damage failed on ${actor.name}`, e);
      continue;
    }
    const amount = _rd.amount;
    if (amount <= 0) {
      log(`skill-effects.deal_damage: amount ≤ 0 for ${actor.name} (row "${row.effect_label}"); skipping`);
      continue;
    }
    try {
      const isMp = _rd.isMp;
      const ruled = _rd.ruled;
      const hpBefore = readPropNum(actor, ["current_hp", "hp"]);
      const subjectSnapshot = captureSubjectSnapshot(actor);
      const res = await applyDamageToTarget({
        target: actor,
        damage: isMp ? amount : ruled.damage,
        affinity: isMp ? "NE" : ruled.affinity,
        resource: isMp ? "mp" : "hp",
        targetName: actor.name,
        tokenUuid: token.uuid ?? token.document?.uuid ?? null,
        sourceTokenUuid: causeSource?.tokenUuid ?? null,
        logPrefix: `${attackerName}:`,
        // Effect/tick damage → Battle Log (one row per target, flushed once
        // below). sourceType "effect" so the log distinguishes ticks/riders
        // from weapon attacks. No weapon/efficiency/range (status damage).
        logContext: { attackerName, element, sourceType: "effect", sink: battleLogSink },
        skipShield: d.skipShield,
      });
      applied.push({ actorUuid: actor.uuid, amount, element, final: res?.finalValue ?? null, direction: res?.valueDirection,
        affinity: isMp ? "NE" : (ruled?.affinity ?? "NE"), ruled: isMp ? amount : (ruled?.damage ?? null) });

      // Resource-ledger (cause taxonomy): itemize this hit onto the running
      // director's post-commit ledger so the Start-of-Turn transaction's settle
      // (crisis reactor etc.) and the turn breakdown see one line per source.
      // Derived from the ACTUAL committed HP delta (re-read the now-mutated
      // in-memory actor) — Gen 3 absorbs shield before HP, so the HP delta can
      // be < `ruled.damage`. deal_damage is HP-only, so we ledger only the HP
      // line; a tick fully soaked by shield moves no HP and (by design) emits no
      // ledger line. NOTE: the old Gen-2 path also itemized shield/mp bands —
      // restore those lines here if a shield-loss reaction ever needs to fire on
      // tick damage. No-op out of combat (getActiveDirector() → null).
      const _director = ctx?.director
        ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
      if (_director) {
        // At the hit, not now: a follow-up can have healed already (Life Charm's rise),
        // which turned a capped hit into a net "recover" that nobody heard as a loss.
        const hpAfter = res?.hpAfterHit ?? readPropNum(actor, ["current_hp", "hp"]);
        const delta = hpAfter - hpBefore;
        if (delta !== 0) {
          fireResourceChangeTrigger({
            director: _director,
            actor,
            subjectSnapshot,
            isDamage: true,
            // The running card's own rider shares the card's instance. A reaction runs
            // with isPassive even inside the card's settle: its damage is its own.
            damageInstance: (!ctx?.isPassive && _director.state === "RESOLVE")
              ? (_director.ctx?.actionResult?._instanceId ?? null) : null,
            tokenUuid: token.uuid ?? token.document?.uuid ?? null,
            resource: "hp",
            direction: delta < 0 ? "loss" : "recover",
            amount: Math.abs(delta),
            cause: damageCause,          // hazard (default) | damage (declared)
            element,                     // itemized identity
            // Source name for the breakdown: an explicit attacker_name wins,
            // else the carrier (AE/item, e.g. "Burn"), else the skill, else
            // the generic damage label.
            originLabel: row.attacker_name || ctx.sourceLabel || ctx.skill?.name || attackerName,
            originUuid: ctx.sourceUuid ?? ctx.skill?.uuid ?? null,
            // Who CAUSED the loss — the AE's applier (Fafnir) for an attributed
            // rider, so reflect/leech reactions on the bearer point at the caster.
            source: causeSource,
            // Tag-provenance of any AE-sourced increase applied to this line —
            // element-gated. Only meaningful on an HP loss (heals don't hex).
            appliedEffectTags: delta < 0 ? collectAppliedIncreaseTags(actor, element) : [],
            // The full hit (overkill included) for the Battle Grade's MVP damage.
            ...(delta < 0 && Number.isFinite(Number(res?.dealt)) ? { extra: { dealt: Number(res.dealt) } } : {}),
          });
        }
      }

      // Emit a GENERIC "a status triggered" event when this damage REPRESENTS a
      // status producing its effect — set `emit_trigger:"creature_status_triggered"`
      // + `emit_status:"<Status>"` on the row (the Burn DoT tick row carries it;
      // the trigger_status effect_kind replays that row for Flame Claw / Meteor).
      // DECOUPLED from the HP delta: gated on the pre-affinity `amount > 0` (we
      // already `continue`d past a 0 amount above), so an ABSORBED (heal) or
      // IMMUNE (0) tick STILL counts as triggered — the fix for "Burn that heals
      // an absorber didn't fire Ignition". Batched callers (trigger_status with N
      // stacks => one N×amount row) emit ONCE per target, so a listener counts
      // per-creature, not per-stack. Observer-aware drain (the trigger is in
      // instance-settle's LEDGER_FAMILY). No-op out of combat (no director).
      if (row.emit_trigger && _director?.ctx) {
        if (!Array.isArray(_director.ctx._postResolveTriggers)) _director.ctx._postResolveTriggers = [];
        const emitStatus = String(row.emit_status ?? "").trim()
          || row.attacker_name || ctx.sourceLabel || ctx.skill?.name || attackerName;
        _director.ctx._postResolveTriggers.push({
          casterActor: actor,
          trigger: String(row.emit_trigger).trim(),
          payload: {
            sourceActorUuid: actor.uuid,
            sourceTokenUuid: token.uuid ?? token.document?.uuid ?? null,
            subjectActorUuid: actor.uuid,
            subjectTokenUuid: token.uuid ?? token.document?.uuid ?? null,
            status: emitStatus,
            element,
            originLabel: row.attacker_name || ctx.sourceLabel || ctx.skill?.name || attackerName,
            amount,
          },
        });
      }
    } catch (e) {
      warn(`skill-effects.deal_damage: applyDamageToTarget failed on ${actor.name}`, e);
    }
  }
  // Flush only when WE own the sink — if a parent action lent us theirs, they
  // flush after their own loop so the whole action is one write.
  if (!inheritedSink && battleLogSink.length) await appendBattleLog(battleLogSink);
  log(`skill-effects.deal_damage: row "${row.effect_label}" dealt ${element} to ${applied.length} actor(s)`);
  return { ok: true, kind: "deal_damage", applied };
}

// ── trigger_status ───────────────────────────────────────────────────────
//
// "Trigger a status's effect on the target(s)" — fire a charge-based status's
// own tick the way the engine does at turn start, instead of a hand-copied
// look-alike. A skill that 'triggers Burn' (Flame Claw, Meteor Impact) uses this
// so it runs the REAL Burn tick (right formula, right element, right affinity) AND
// announces the SAME `creature_status_triggered` signal a natural tick does — so
// "react when a creature's Burn triggers" (Ignition) fires identically for the
// natural tick and the skill-driven one. DRY: the tick formula is read from the
// status's common-AE definition, so if Burn's DoT changes, every trigger follows.
//
// BATCHED: triggering N stacks compiles to ONE N×(per-tick) deal_damage per
// target (one calc, one event), NOT N separate ticks — so a listener counts
// per-creature, and it stays cheap. The per-victim resolver evaluates both the
// count and the tick formula against each target, so a mixed-stack AoE is correct.
//
// Row fields:
//   status_name      — the status/AE to trigger (e.g. "Burn"). Required.
//   target_ref       — whose status to trigger (hit_action_targets / action_targets / …).
//   trigger_count    — formula, per-victim, how many stacks to trigger. Default "1".
//                      "AE_CHARGES_BURN" = all of the target's stacks.
//   consume_charges  — bool. When true, also remove `trigger_count` charges of the
//                      status from each target (Flame Claw: trigger 1 + consume 1).
//                      When false, the SKILL manages charges (Meteor triggers all,
//                      then halves via a separate adjust_charges). Default false.
//
// Sync dispatcher (preview must not return a Promise — parity guard): the preview
// chip is the underlying deal_damage's; apply runs the damage then the optional
// consume.
function triggerStatusRun(row, ctx) {
  const statusName = String(row.status_name ?? "").trim();
  const triggerCount = String(row.trigger_count ?? "1").trim() || "1";
  const tick = statusName ? findStatusTickDef(statusName) : null;
  // Synthetic per-tick deal_damage = (count) × (the status's OWN tick formula),
  // labelled so its originLabel + emit_status read the status name (→ Ignition).
  const dmgRow = {
    effect_kind: "deal_damage",
    effect_label: `${row.effect_label ?? "trigger_status"}__tick`,
    damage_element: tick?.element ?? "elementless",
    damage_amount: tick ? `(${triggerCount}) * (${tick.amount})` : "0",
    target_ref: row.target_ref,
    damage_cause: row.damage_cause ?? "damage",
    attacker_name: statusName || "Status",
    // Emit the generic "a status triggered" signal so listeners (e.g. Ignition)
    // react — UNLESS the row opts out via suppress_status_trigger. Meteor Impact
    // sets this so detonating Burn doesn't feed Wandering Flame's own Ignition
    // (it would refund Zero Power instantly => infinite Meteor loop). Damage,
    // element and affinity are unaffected; only the reaction signal is muted.
    emit_trigger: row.suppress_status_trigger ? "" : "creature_status_triggered",
    emit_status: statusName,
    damage_verbosity: row.damage_verbosity ?? "full",
  };
  if (ctx?.mode === "preview") return dealDamageRun(dmgRow, ctx);
  return triggerStatusApply(dmgRow, row, ctx, { statusName, triggerCount, tick });
}

async function triggerStatusApply(dmgRow, row, ctx, { statusName, triggerCount, tick }) {
  if (!statusName) {
    warn(`skill-effects.trigger_status: missing status_name on "${row.effect_label}"`);
    return { ok: false, kind: "trigger_status", reason: "no-status" };
  }
  if (!tick) {
    warn(`skill-effects.trigger_status: no tick deal_damage definition for status "${statusName}" (row "${row.effect_label}")`);
    return { ok: false, kind: "trigger_status", reason: "no-tick-def" };
  }
  // Read stacks BEFORE consuming so the damage scales off the full count.
  const damage = await dealDamageRun(dmgRow, ctx);
  let consumed = null;
  const wantConsume = row.consume_charges === true || String(row.consume_charges).trim().toLowerCase() === "true";
  if (wantConsume) {
    const consumeRow = {
      effect_kind: "adjust_charges",
      effect_label: `${row.effect_label ?? "trigger_status"}__consume`,
      charge_ae_name: statusName,
      charge_operation: "subtract",
      charge_amount: triggerCount,
      target_ref: row.target_ref,
    };
    try { consumed = await applyAdjustChargesEffect(consumeRow, ctx); }
    catch (e) { warn(`skill-effects.trigger_status: consume failed on "${row.effect_label}"`, e); }
  }
  return { ok: true, kind: "trigger_status", status: statusName, damage, consumed };
}

// Read a charge-based status's tick deal_damage definition (formula + element)
// from its common-AE master, so trigger_status replays the REAL tick rather than
// a hand-copied number. Sync (game.items is in-memory). Returns null if the
// status has no carried deal_damage tick row.
function findStatusTickDef(statusName) {
  const needle = String(statusName ?? "").trim().toLowerCase();
  if (!needle) return null;
  for (const it of game.items?.contents ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    for (const ae of it.effects ?? []) {
      if (String(ae?.name ?? "").trim().toLowerCase() !== needle) continue;
      const et = ae.flags?.[FLAG_NS]?.reactionConfig?.effect_table
        ?? ae.flags?.[FLAG_NS]?.reactionConfig?.reaction_effect_table;
      if (!et || typeof et !== "object") continue;
      for (const r of Object.values(et)) {
        if (r?.effect_kind === "deal_damage") {
          return { amount: String(r.damage_amount ?? "0"), element: r.damage_element ?? "elementless" };
        }
      }
    }
  }
  return null;
}

// ── consume_resource ───────────────────────────────────────────────────
//
// Spend a fixed amount of a resource (mp/hp/ip) on the target(s). Mirrors
// the legacy reaction-grant.js semantics: the cost is debited at chain
// fire time, BEFORE the next chain step. On insufficient funds, the
// chain aborts (`on_empty: "abort"` default — only "abort" is supported
// in this shipping; other behaviors deferred).
//
// Row fields:
//   consume_resource | grant_resource — "mp" | "hp" | "ip" (latter alias
//                                       for legacy compatibility)
//   consume_amount   | grant_amount   — formula string (SL, CHAR_LEVEL, ...)
//   target_ref                        — defaults to "self" if omitted
//   on_empty                          — "abort" (default) | "warn" | "skip"
//
// Used by High Speed (spend 10 MP for a free action), Stolen Time
// (variable cost), and any other "spend X to fire next step" pattern.
//
// ── UNIFIED (preview + apply share one derivation) ───────────────────────
// `describeConsumeResource` is the SINGLE place that reads resource / amount /
// target from the row. The cost chip (preview mode) and the debit (apply mode)
// both go through it, so the number the card shows is the number RESOLVE spends.
// The amount formula is evaluated against the preview's resolver (built from the
// live caster) or an apply-time resolver — identical math either way.
function describeConsumeResource(row, ctx = {}) {
  const resource = String(row.consume_resource ?? row.grant_resource ?? "").trim().toLowerCase();
  const targetRef = row.target_ref || "self";
  const resolver = ctx.resolver
    ?? (ctx.reactorActor
      ? buildSkillResolver({ actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 })
      : null);
  const amount = resolver != null
    ? evaluateFormula(row.consume_amount ?? row.grant_amount, resolver, 0)
    : _previewAmount(row.consume_amount ?? row.grant_amount, ctx);
  warnMissingAmount("consume_resource", row, "consume_amount/grant_amount", row.consume_amount ?? row.grant_amount);
  return { resource, targetRef, amount };
}

// Unified dispatcher. NOT async: preview must return a plain value synchronously
// (previewEffectRow / the profile builder don't await), while apply returns the
// async write path's promise. Mixing the two under one `async` would wrap the
// preview in a Promise and silently blank the card chip.
function consumeResourceRun(row, ctx) {
  const derived = describeConsumeResource(row, ctx);

  // ── preview: the cost chip the card renders (sync) ──
  if (ctx?.mode === "preview") {
    return {
      type: "cost", resource: derived.resource, amount: derived.amount,
      valence: "neutral", source: row.effect_label, targetRef: derived.targetRef,
    };
  }

  // ── apply: debit the resource (async) ──
  return consumeResourceApply(row, ctx, derived);
}

async function consumeResourceApply(row, ctx, { resource, targetRef, amount }) {
  const def = RESOURCE_PROPS[resource];
  if (!def) {
    warn(`skill-effects.consume_resource: unknown resource "${resource}" on row "${row.effect_label}"`);
    return { ok: false, kind: "consume_resource", reason: "unknown-resource", abort: true };
  }
  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok || !targetResult.tokens.length) {
    return { ok: false, kind: "consume_resource", reason: targetResult.reason ?? "no-targets", abort: true, cancelled: !!targetResult.cancelled };
  }
  // adjust_cost discount (Hypercognition): an accepted cost reaction threads a
  // signed per-resource delta on ctx.costOverride. Subtract it from THIS row's
  // amount (clamp >= 0) and decrement the override, so a spell's total cost drops
  // once across however many consume rows it has. Only present when a cost
  // reaction fired for THIS action (gated spell + focus), so any MP consume of
  // such a spell is its cost.
  // A row aimed at the ACTION's targets (action_targets / hit_action_targets …)
  // is an effect on those creatures, never a cost — even when the target is the
  // caster (Omega reflected by Mirror, a self-targeted cast). It is evaluated per
  // target below and takes no cost discount. Costs reach the caster through
  // `self` or a self-resolving label (is_self, cps_self, dread_self …).
  const _perTargetRow = /action_targets$/i.test(String(row.target_ref ?? "").trim());
  const _costOv = ctx?.costOverride;
  if (!_perTargetRow && _costOv && Number(_costOv[resource]) < 0 && amount > 0) {
    const reduce = Math.min(amount, -Number(_costOv[resource]));
    amount -= reduce;
    _costOv[resource] += reduce;
    if (reduce > 0) log(`skill-effects.consume_resource: adjust_cost −${reduce} ${resource} on "${row.effect_label}" → ${amount}`);
  }
  // The caster-side amount only decides for SELF debits. A row that also hits
  // other creatures is evaluated per target in the loop below (a purely
  // target-relative formula — "TARGET_LEVEL" — reads 0 here, before any subject
  // is bound), so it must reach the loop; each target then skips itself on <= 0.
  const _hitsOthers = _perTargetRow || targetResult.tokens.some((t) => t?.actor && t.actor.uuid !== ctx?.reactorActor?.uuid);
  if (amount <= 0 && !_hitsOthers) {
    log(`skill-effects.consume_resource: amount evaluated to ${amount} (row "${row.effect_label}"); no debit`);
    return { ok: true, kind: "consume_resource", applied: [], reason: "zero-amount" };
  }
  const onEmpty = String(row.on_empty ?? "abort").toLowerCase();
  // `consume_can_defeat` — report an HP debit from this row to the battle
  // director (fireResourceChangeTrigger) so the settle's Crisis and Defeat
  // reactors see it. A plain consume writes HP silently: Crisis still lands
  // (derived-status-reactor's standing updateActor hook), but DEFEAT does NOT —
  // auto-defeat.js is NPC-only (it gates on npc_rank) and the PC KO path lives
  // in the BD settle, which only reads ledgered changes. So without this a
  // "you lose X HP" curse can empty your HP bar and never knock you out.
  // Off by default: an ordinary cost should not be able to defeat its payer.
  // ORTHOGONAL to draining below the available amount — that is `on_empty`.
  const canDefeat = row.consume_can_defeat === true || String(row.consume_can_defeat).toLowerCase() === "true";
  const applied = [];
  for (const token of targetResult.tokens) {
    const actor = token.actor;
    if (!actor) continue;
    // A debit on ANOTHER creature is evaluated per target, with that target bound
    // as the subject — Omega's "20 + half the TARGET's level". describeConsumeResource
    // evaluates once against the caster with no subject, so TARGET_LEVEL read 0
    // and every target lost a flat 20. Caster-only identifiers (every shipped
    // non-self row: SL * 10, DEX_CURRENT_DIE, 5) are unchanged by the binding;
    // a self debit (a cost) keeps the once-evaluated, discount-adjusted amount.
    let rowAmount = amount;
    if (ctx?.reactorActor && (_perTargetRow || actor.uuid !== ctx.reactorActor.uuid)) {
      try {
        const perTarget = buildSkillResolver({
          actor: ctx.reactorActor,
          payload: { ...(ctx.payload ?? {}), subjectActorUuid: actor.uuid, subjectTokenUuid: token.uuid ?? token.document?.uuid ?? null },
          skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
        });
        rowAmount = Number(evaluateFormula(row.consume_amount ?? row.grant_amount, perTarget, 0)) || 0;
      } catch (e) { warn(`skill-effects.consume_resource: per-target amount failed on "${row.effect_label}"`, e); }
    }
    if (rowAmount <= 0) continue;
    // IP spends honor the payer's own ip_reduction_value (Deep Pockets), never
    // below 1 — same rule as BD item-create. Per-target so each payer's mod applies.
    // A SPEND is a creature debiting itself. IP taken from someone else (Bandit
    // Roo's Robbed Blind, Hrotti's Avarice) is a theft, not a cost: Deep Pockets
    // cut a 3-IP rob to 2 and left the victim 1 IP.
    const isSpend = !ctx?.reactorActor || actor.uuid === ctx.reactorActor.uuid;
    const effAmount = (resource === "ip" && isSpend) ? ipReducedAmount(rowAmount, actor) : rowAmount;
    if (resource === "ip" && isSpend && !ctx?.captureMode && bearsSymbol(actor, "creation")
        && await (await import("./symbols.js")).payWithCreation(actor, effAmount)) {
      applied.push({ actorUuid: actor.uuid, resource, amount: 0, waivedBy: "Symbol of Creation" });
      continue;
    }
    // Private Stock (Merchant): a Merchant may pay a small IP spend with 1 Trade Point.
    if (resource === "ip" && isSpend && !ctx?.captureMode && ctx?.mode !== "preview"
        && await globalThis.FUCompanion?.api?.merchant?.privateStock?.(actor, effAmount)) {
      applied.push({ actorUuid: actor.uuid, resource, amount: 0, waivedBy: "Private Stock" });
      continue;
    }
    // For a Better Future (Merchant): Trade Points may pay Fabula Points.
    if (resource === "fp" && isSpend && !ctx?.captureMode && ctx?.mode !== "preview"
        && await globalThis.FUCompanion?.api?.merchant?.fabulaPay?.(actor, effAmount, { what: ctx?.skill?.name ?? "" })) {
      applied.push({ actorUuid: actor.uuid, resource, amount: 0, waivedBy: "For a Better Future" });
      continue;
    }
    // An HP loss on a creature whose damage-reaction chain is still pending
    // (deferred-followups.js): the chain lands first, as it did inline.
    if (resource === "hp") {
      const _pending = flushPendingFollowUpsFor({ tokenUuid: token.uuid ?? token.document?.uuid ?? null, actorUuid: actor.uuid ?? null });
      if (_pending) await _pending;
    }
    const cur = Number(actor.system?.props?.[def.prop] ?? 0) || 0;
    if (cur < effAmount) {
      log(`skill-effects.consume_resource: ${actor.name} has ${cur} ${resource}, needs ${effAmount}; ${onEmpty}`);
      if (onEmpty === "abort") {
        return { ok: false, kind: "consume_resource", reason: "insufficient", abort: true };
      }
      // "drain" takes whatever is left — writeResourceDelta clamps at the
      // resource's hardMin, so this lands the actor on 0 rather than refusing.
      // A curse must still bite when you can't afford it.
      if (onEmpty !== "drain") continue;               // abort handled above; skip / warn: unchanged
    }
    const hpBefore = canDefeat ? readPropNum(actor, ["current_hp", "hp"]) : 0;
    const subjectSnapshot = canDefeat ? captureSubjectSnapshot(actor) : null;
    // MP / IP: ledgered (a spend is a "cost", taking it from someone else is a
    // "drain"). HP keeps its own opt-in route below (consume_can_defeat).
    const result = await writeResourceDelta(actor, def, -effAmount, {
      costLedger: (resource === "mp" || resource === "ip") ? {
        resource,
        label: ctx?.sourceLabel ?? ctx?.skill?.name ?? row.effect_label ?? null,
        cause: isSpend ? "cost" : (String(row.consume_cause ?? "").trim().toLowerCase() || "drain"),
      } : null,
    });
    if (result.ok && canDefeat && resource === "hp") {
      // Itemize onto the director's ledger so the settle sees this loss (crisis
      // + defeat). No-op out of combat (getActiveDirector() → null).
      const _director = ctx?.director
        ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
      if (_director) {
        const delta = readPropNum(actor, ["current_hp", "hp"]) - hpBefore;
        if (delta < 0) {
          fireResourceChangeTrigger({
            director: _director, actor, subjectSnapshot,
            tokenUuid: token.uuid ?? token.document?.uuid ?? null,
            resource: "hp", direction: "loss", amount: Math.abs(delta),
            // Omega's "the target loses HP" is damage dealt; a row on its own creature
            // is a cost (Shadow Strike) or a curse's bite (Cursed Sword).
            isDamage: String(row.target_ref ?? "").trim().toLowerCase() !== "self",
            damageInstance: (!ctx?.isPassive && _director.state === "RESOLVE")
              ? (_director.ctx?.actionResult?._instanceId ?? null) : null,
            cause: String(row.consume_cause ?? "hazard").trim().toLowerCase() || "hazard",
            // WHO caused the loss — an AE rider's applier, else the creature
            // running this chain (a "you lose X HP" skill/curse). Mirrors
            // deal_damage's causeSource so reaction_damage_source / cause_actor
            // (Psychic Backlash: "an enemy causes you to lose HP") see the enemy.
            source: ctx.appliedByActorUuid
              ? { actorUuid: ctx.appliedByActorUuid, tokenUuid: ctx.appliedByTokenUuid ?? null }
              : (ctx.reactorActor?.uuid ? { actorUuid: ctx.reactorActor.uuid, tokenUuid: ctx.reactorToken?.uuid ?? ctx.reactorToken?.document?.uuid ?? null } : {}),
            originLabel: ctx.sourceLabel ?? ctx.skill?.name ?? row.effect_label ?? "Loss",
            originUuid: ctx.sourceUuid ?? ctx.skill?.uuid ?? null,
          });
        }
      }
    }
    if (result.ok) {
      applied.push({ actorUuid: actor.uuid, resource, delta: result.applied, newValue: result.newValue });
      // Spend float over the payer's token. `result.applied` is negative for
      // a debit; the VFX shows its magnitude as `−N`.
      const spent = Math.abs(result.applied);
      if (spent > 0) fireResourceSpendVfx({ tokenUuid: token.uuid, resource, amount: spent });
      // Bimagus — when this MP debit is part of a SPELL action (e.g. Cataclysm
      // raising the spell's cost at the damage window), count it toward the
      // payer's per-turn spell-MP tally so MP_SPENT_THIS_TURN includes it.
      // Gated on the originating action being a spell (actionSkillType stamp).
      // A REACTION's own MP cost is not spell MP (user ruling 2026-09-28): only
      // the spell's own chain counts. Reaction chains run with isPassive:true
      // (firePreAcceptedCandidate) — and since the post-resolve payload now
      // carries actionSkillType, an unscoped read would bill every reaction a
      // spell triggers (Thermokinesis, Warning Shot, Crossfire…) to Bimagus.
      if (resource === "mp" && spent > 0 && !ctx?.isPassive
          && String(ctx?.payload?.actionSkillType ?? "").toLowerCase() === "spell"
          && ctx?.dCombat && actor?.id) {
        ctx.dCombat.addSpellMpSpent(actor.id, spent);
      }
    }
  }
  log(`skill-effects.consume_resource: row "${row.effect_label}" debited ${applied.map((a) => Math.abs(Number(a.delta) || 0)).join("/") || 0} ${resource} from ${applied.length} actor(s)`);
  return { ok: true, kind: "consume_resource", applied };
}

// costLedger { resource, label, cause }: an MP / IP debit is stamped on the update
// (fuCostSpend, see skill-cost COST_SPEND_OPTION) so the host GM queues
// creature_lose_resource for it. Before 2026-12-21 a consume_resource cost (a
// reaction's MP, a rider's IP) reached no ledger at all.
async function writeResourceDelta(actor, resourceDef, delta, { dosage = null, costLedger = null } = {}) {
  const cur = Number(actor.system?.props?.[resourceDef.prop] ?? 0) || 0;
  const max = resourceDef.max ? Number(actor.system?.props?.[resourceDef.max] ?? 0) || 0 : null;
  const hardMin = Number.isFinite(resourceDef.hardMin) ? resourceDef.hardMin : 0;
  const hardMax = Number.isFinite(resourceDef.hardMax) ? resourceDef.hardMax : Infinity;

  const dosageCeil = dosage && max ? recoveryCeiling(max, dosage) : null;
  let next = capAwareNext(cur, delta, max, { allowOverflow: mayExceedMax(actor), ceiling: dosageCeil });
  // hardMax caps a GAIN only, and never pulls a total that is already above it
  // back down (a character on 12 FP who spends 1 lands on 11, not 10).
  const ceiling = delta > 0 ? Math.max(cur, hardMax) : Infinity;
  next = Math.min(ceiling, Math.max(hardMin, next));
  if (next === cur) return { ok: true, applied: 0, newValue: cur };

  try {
    const over = max && next > max && (resourceDef.prop === "current_hp" || resourceDef.prop === "current_mp")
      ? overFlagUpdate(actor, resourceDef.prop === "current_hp" ? next : null, resourceDef.prop === "current_mp" ? next : null) : {};
    const ledgerOpts = costLedger && next < cur && (costLedger.resource === "mp" || costLedger.resource === "ip")
      ? { fuCostSpend: { spent: { [costLedger.resource]: cur - next }, label: costLedger.label ?? null, cause: costLedger.cause ?? "cost" } }
      : {};
    await actor.update({ [`system.props.${resourceDef.prop}`]: next, ...over }, ledgerOpts);
    return { ok: true, applied: next - cur, newValue: next };
  } catch (e) {
    warn("skill-effects.grant: actor.update threw", e);
    return { ok: false, applied: 0, newValue: cur, error: e };
  }
}

// ── apply_ae ───────────────────────────────────────────────────────────

// Condition-affinity lookup ("IM" | "RS" | null) — thin wrapper over the
// shared resolver (scripts/shared/condition-affinity.js), which owns the
// status-id → CONFIG.statusEffects name → `condition_<slug>` prop resolution
// plus the name/slug alias map (Doomed→doom, Cursed→curse, …). apply_ae uses
// IM to refuse the AE entirely and RS to clamp the charges counter to 1.
//
// Custom non-status ids ("fud-bodyguard", "reinforced-slow", …) resolve to no
// `condition_*` prop, so the lookup returns null and no gate triggers.
export function getConditionAffinityFor(actor, { statuses, name } = {}) {
  const api = globalThis.FUCompanion?.api?.conditionAffinity;
  return api?.getConditionAffinity?.(actor, { statuses, name }) ?? null;
}

// Does the APPLIER waive the target's immunity to this status? Rule key
// `ignore_condition_immunity` (comma list of status names, or "all") on the
// applier's live AEs — equip-gated gear carriers included (Luchador Mask).
function applierIgnoresImmunity(applier, statusName) {
  if (!applier) return false;
  const want = String(statusName ?? "").trim().toLowerCase();
  for (const raw of actorLiveRuleValues(applier, "ignore_condition_immunity")) {
    for (const n of String(raw).split(/[,;|]/).map((s) => s.trim().toLowerCase()).filter(Boolean)) {
      if (n === "all" || n === "*" || n === want) return true;
    }
  }
  return false;
}

// Back-compat boolean form (action-profile's per-target preview flag).
export function isTargetImmuneToStatuses(actor, statuses) {
  return getConditionAffinityFor(actor, { statuses }) === "IM";
}

// True iff a string value looks like a NUMERIC formula (worth baking) rather
// than a bare string literal. Real formulas carry arithmetic/grouping/comma
// punctuation, OR a function call (parens), OR an ALL-CAPS schema identifier
// (2+ consecutive capitals: SL, HR, TOTAL, BOND_STRENGTH, HP_DEALT, CUR_MP …).
// Bare words ("melee", "ranged", "Light") have none and must pass through
// unbaked — used as OVERRIDE (mode 5) change values.
function looksLikeNumericFormula(s) {
  const str = String(s);
  if (/[+\-*/%(),]/.test(str)) return true;
  if (/[A-Z]{2,}/.test(str)) return true;
  return false;
}

// Hinder's card-picked status → canonical AE name. The Common/Hinder item
// uses `ae_template_ref: "status_value"` and the apply_ae handler resolves the
// concrete debuff name from ctx.actionResult.statusValue at fire time.
const HINDER_STATUS_NAMES = { dazed: "Dazed", shaken: "Shaken", slow: "Slow", weak: "Weak" };

// ── AE-create batching (lever B) ─────────────────────────────────────────
// Within a `chain`, consecutive apply_ae CREATES to the same actor are queued
// and flushed in ONE createEmbeddedDocuments per actor — collapsing N CSB
// re-derives + sheet/token repaints into 1. Big win for AoE multi-debuff ults
// (Fafnir Torment = 6 AEs/target; Zarg Meteor Shower = 4).
//
// SAFETY MODEL — only fresh CREATES are deferred. Deletes, replace-in-place
// updates (lever A), and add_charges stay IMMEDIATE (they touch committed
// docs). The owning chain (applyChainEffect) flushes the batch (a) before any
// NON-apply_ae step and (b) at chain end, so every read — condition_formula,
// grant, deal_damage, findDuplicateAe on a committed doc — sees committed
// state. A queued create that would COLLIDE (same name/status) with a later
// apply_ae on the same actor forces a pre-flush, so dup detection never misses
// a pending AE. Distinct-name multi-debuffs never collide → full batching.
function makeAeBatch() {
  // pending: Map<actorUuid, { actor, entries: [{ data, applied }] }>
  return { pending: new Map() };
}
// True iff a queued (not-yet-committed) create on `actorUuid` shares the
// template's name OR any of its status ids — i.e. would be seen by
// findDuplicateAe (name) or findSameStatusAe (status/name). Forces a pre-flush
// so the dup/skip/remove/replace logic runs against the committed AE.
function aeBatchConflicts(batch, actorUuid, template) {
  const bucket = batch?.pending?.get(actorUuid);
  if (!bucket?.entries?.length) return false;
  const wantName = String(template?.name ?? "").trim().toLowerCase();
  const wantStatuses = new Set((Array.isArray(template?.statuses) ? template.statuses : []).map((s) => String(s).toLowerCase()));
  for (const e of bucket.entries) {
    const n = String(e.data?.name ?? "").trim().toLowerCase();
    if (wantName && n === wantName) return true;
    const st = Array.isArray(e.data?.statuses) ? e.data.statuses : [];
    if (st.some((s) => wantStatuses.has(String(s).toLowerCase()))) return true;
  }
  return false;
}
// Current HP/MP of an ordinary creature may not stay above their maximum (a
// Soul Fragment is exempt, see mayExceedMax). An AE that lowers a maximum
// (Grave Toll) is the only thing that can open that gap from this side, and
// nothing else closes it: heals clamp, but they only run when something heals,
// and the excess carried into the next battle (98/85). Reads the maximum after
// the AE is committed, so what the actor derives is what gets compared. Only
// runs for an AE that touches a maximum, and writes only when over; never to 0,
// since losing maximum HP is not a killing blow.
const AE_MAX_VITAL_KEY = /(?:^|\.)(?:max|bonus)_(hp|mp)$/;
async function clampVitalsToMax(actor, aes) {
  const vitals = new Set();
  for (const ae of aes ?? []) {
    for (const c of ae?.changes ?? []) {
      const m = AE_MAX_VITAL_KEY.exec(String(c?.key ?? ""));
      if (m) vitals.add(m[1]);
    }
  }
  if (!vitals.size || !actor) return;
  if (mayExceedMax(actor)) return; // a Soul Fragment keeps its overflow
  const upd = {};
  for (const v of vitals) {
    const cur = readPropNum(actor, [`current_${v}`], NaN);
    const max = readPropNum(actor, [`max_${v}`], NaN);
    if (Number.isFinite(cur) && Number.isFinite(max) && cur > max) upd[`system.props.current_${v}`] = Math.max(1, max);
  }
  if (!Object.keys(upd).length) return;
  try {
    await actor.update(upd);
    log(`skill-effects.apply_ae: ${actor.name} clamped to its lowered maximum`, upd);
  } catch (e) { warn(`skill-effects.apply_ae: vital clamp failed on ${actor.name}`, e); }
}

// Commit every queued create — one createEmbeddedDocuments per actor. Clears
// `pending` BEFORE awaiting so a re-entrant flush can't double-commit. Backfills
// each queued `applied` record's aeId from the created doc (by reference, so the
// chain's aggregated result reflects the real ids once the owner flush returns).
async function flushAeBatch(batch) {
  if (!batch?.pending?.size) return;
  const buckets = Array.from(batch.pending.values());
  batch.pending = new Map();
  for (const { actor, entries } of buckets) {
    if (!entries.length) continue;
    try {
      const created = await actor.createEmbeddedDocuments("ActiveEffect", entries.map((e) => e.data));
      entries.forEach((e, i) => { if (e.applied) e.applied.aeId = created?.[i]?.id ?? null; });
      await clampVitalsToMax(actor, created);
    } catch (e) {
      warn(`skill-effects.apply_ae: batched createEmbeddedDocuments failed on ${actor?.name}`, e);
    }
  }
}

// ── Chain N: one status write per target per apply phase ─────────────────
// A Chain action fires its on-hit statuses on every landed strike (user rule
// 2026-10-29), and every AE write re-derives the whole CSB actor on every
// client (~300-600 ms on a PC — project_scorched_tile_lag_rootcause). So while
// a Chain resolves, the writes its REPEAT strikes cause (payload.chainRepeat)
// are folded:
//   - add_charges onto an existing stack: the extra strikes' charges queue
//     here (each with its own RS clamp and cap) and land as ONE update per
//     actor at the end of the apply phase — after the on-hit re-runs, and after
//     each settle pass. A status event raised in a pass is read in the next
//     one, so every later reader sees the same totals as strike-by-strike.
//   - replace (refresh in place) that would rewrite exactly what is already
//     there: skipped.
// Results, stack totals and creature_status_applied events are unchanged;
// only the number of writes drops. Not folded: once-per-event rows, persistent
// counters (Grave Points-style pools), creates, deletes. Keyed by the action's
// instance id, so a nested action (a free action) never folds into it.
// On globalThis, not module scope: reaction effects run in a cache-busted copy
// of this module (standalone-reactions imports "./skill-effects.js?cb=…"), and
// every copy must see the same open coalescer.
const _chainAeCoalescers = (globalThis.__FU_CHAIN_AE_COALESCE__ ??= new Map());   // instanceId → { pending: Map<aeUuid, { doc, steps:[{ add, max }] }> }

export function beginChainAeCoalesce(instanceId) {
  if (!instanceId) return;
  // An action that threw before its end leaves an entry behind; lookups are by
  // instance id, so a stale one never matches — just keep the map small.
  while (_chainAeCoalescers.size >= 8) _chainAeCoalescers.delete(_chainAeCoalescers.keys().next().value);
  _chainAeCoalescers.set(instanceId, { pending: new Map(), cards: new Set(), statuses: new Set(), owner: null });
}

// Who "the move" is ({ actorId, itemId }) — its rows hear every strike's events;
// everyone else's hear each creature's status once (creature_status_applied).
export function setChainAeOwner(instanceId, owner) {
  const co = instanceId ? _chainAeCoalescers.get(instanceId) : null;
  if (co) co.owner = owner ?? null;
}

// The open Chain of the action resolving now, strike 1 included — or null.
function chainCoalescerOfAction(director) {
  if (!_chainAeCoalescers.size) return null;
  const d = director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
  const id = d?.ctx?.actionResult?._instanceId ?? null;
  return id ? (_chainAeCoalescers.get(id) ?? null) : null;
}

// A passive that fires on every strike of a Chain shows its card ONCE per
// token for the action: the first firing tells the table, and N identical
// cards would only queue up behind it (~0.3 s each, stacked on the token).
// The effect itself still applies every time. True = show it.
function chainShowsPassiveCard(director, tokenUuid, candidate) {
  const co = chainCoalescerOfAction(director);
  if (!co?.cards) return true;
  const key = `${tokenUuid ?? ""}|${candidate?.carrierUuid ?? candidate?.carrierName ?? ""}|${candidate?.rowKey ?? ""}`;
  if (co.cards.has(key)) return false;
  co.cards.add(key);
  return true;
}

// The coalescer for a REPEAT strike's apply_ae, or null (strike 1, other actions).
function chainCoalescerFor(ctx) {
  if (!ctx?.payload?.chainRepeat || !_chainAeCoalescers.size) return null;
  const director = ctx.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
  const id = director?.ctx?.actionResult?._instanceId ?? null;
  return id ? (_chainAeCoalescers.get(id) ?? null) : null;
}

const foldCharges = foldChargeSteps;

// Commit the queued charges: one updateEmbeddedDocuments per actor. Re-reads
// each stack at flush time, so a write that landed meanwhile is built on.
export async function flushChainAeCoalesce(instanceId) {
  const co = instanceId ? _chainAeCoalescers.get(instanceId) : null;
  if (!co?.pending?.size) return 0;
  const slots = Array.from(co.pending.values());
  co.pending = new Map();
  const byActor = new Map();
  let steps = 0;
  for (const { doc, steps: st } of slots) {
    const actor = doc?.parent ?? null;
    const live = actor?.effects?.get?.(doc?.id) ?? null;
    if (!live) continue;                // cleansed or gone since it was queued
    steps += st.length;
    const cur = Number(live.flags?.[FLAG_NS]?.charges ?? 0) || 0;
    if (!byActor.has(actor)) byActor.set(actor, []);
    byActor.get(actor).push({ _id: live.id, [`flags.${FLAG_NS}.charges`]: foldCharges(cur, st) });
  }
  let writes = 0;
  for (const [actor, updates] of byActor) {
    try { await actor.updateEmbeddedDocuments("ActiveEffect", updates); writes++; }
    catch (e) { warn(`skill-effects.apply_ae: Chain merged charge write failed on ${actor?.name}`, e); }
  }
  log(`skill-effects.apply_ae: Chain — ${steps} strike charge step(s) merged into ${writes} write(s)`);
  return writes;
}

export async function endChainAeCoalesce(instanceId) {
  if (!instanceId || !_chainAeCoalescers.has(instanceId)) return;
  try { await flushChainAeCoalesce(instanceId); }
  finally { _chainAeCoalescers.delete(instanceId); }
}

// A refresh that would rewrite what is already there (chain-strikes.js).
const refreshIsNoop = (existing, data) => aeRefreshIsNoop(existing, data, FLAG_NS);

async function applyApplyAeEffect(row, ctx) {
  let aeRef = String(row.ae_template_ref ?? "").trim();
  // "TRIGGER_STATUS" = the status whose application fired this reaction (a creature_status_applied payload's
  // `status`): "the same status on another creature", through apply_ae so condition immunity still holds (Contagion).
  if (aeRef.toUpperCase() === "TRIGGER_STATUS") {
    aeRef = String(ctx?.payload?.status ?? "").trim();
    if (!aeRef) return { ok: true, kind: "apply_ae", applied: [], reason: "no-trigger-status" };
    // Not a library status (a spell's own effect, e.g. Muddle): the template on the skill that applied it.
    if (!(await resolveAeTemplate(aeRef, ctx))) {
      try {
        const cause = ctx.payload.causeActorUuid ? await fromUuid(ctx.payload.causeActorUuid) : null;
        const src = cause?.items?.getName?.(String(ctx.payload.sourceSkillName ?? "")) ?? null;
        const eff = (src?.effects?.contents ?? []).find((e) => e.name === aeRef);
        if (eff) aeRef = eff.uuid;
      } catch (e) { warn("skill-effects.apply_ae: TRIGGER_STATUS source template lookup failed", e); }
    }
  }
  // Dynamic ref: resolve the debuff name from the action's picked status
  // (Hinder). Done before the empty-check so a missing pick fails cleanly.
  if (aeRef === "status_value" || aeRef === "{status_value}") {
    const sv = String(ctx.actionResult?.statusValue ?? "").trim().toLowerCase();
    aeRef = HINDER_STATUS_NAMES[sv] ?? "";
    if (!aeRef) {
      warn(`skill-effects.apply_ae: status_value ref but no/unknown actionResult.statusValue ("${ctx.actionResult?.statusValue}")`);
      return { ok: false, kind: "apply_ae", reason: "no-status-value" };
    }
  }
  // Random-pool mode — instead of a single `ae_template_ref`, the row may carry
  // `ae_name_pool` (comma/semicolon/pipe-separated AE names): one is picked at
  // random PER TARGET. An optional second pool `ae_name_pool_alt` is drawn from
  // instead when the per-target formula `ae_pool_alt_condition` is truthy for
  // that target (resolver = caster actor + subjectActorUuid=target, so a formula
  // like "TARGET_LEVEL < CHAR_LEVEL" compares the target's level to the caster's).
  // Generic "inflict a random debuff, a stronger one on weaker foes" primitive
  // (Draconic Roar; reusable by any roar/breath skill). Per-target template
  // resolution happens inside the loop; cached so each distinct name resolves once.
  // `ae_pool_tag` is the LIVE counterpart to a hand-listed `ae_name_pool`: it
  // builds the pool from every curated status carrying that tag, so "inflict a
  // random debuff" keeps meaning the whole debuff library as the library grows
  // (Magic Mushroom). Symmetric with remove_tagged_ae's `filter_tag`. It also
  // inherits the tag's own safety: KO/Death are deliberately UNTAGGED, so a
  // tag-driven roll can never inflict them.
  const splitNames = (s) => String(s ?? "").split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
  const poolTag = String(row.ae_pool_tag ?? "").trim().toLowerCase();
  const poolMain = poolTag ? collectTaggedAeNames(poolTag) : splitNames(row.ae_name_pool);
  if (poolTag && !poolMain.length) {
    warn(`skill-effects.apply_ae: ae_pool_tag "${poolTag}" matched no curated AE on "${row.effect_label}"`);
  }
  const poolAlt  = splitNames(row.ae_name_pool_alt);
  const poolAltCond = String(row.ae_pool_alt_condition ?? "").trim();
  const poolMode = poolMain.length > 0;
  const poolSkipExisting = /^(1|true|yes|on)$/i.test(String(row.ae_pool_skip_existing ?? "").trim());
  const _tplCache = new Map();

  if (!aeRef && !poolMode) {
    warn(`skill-effects.apply_ae: missing ae_template_ref on "${row.effect_label}"`);
    return { ok: false, kind: "apply_ae", reason: "no-ae-ref" };
  }
  const dupMode = String(row.ae_duplicate_mode ?? "replace").trim().toLowerCase();
  // Per-caster modes (`replace_per_caster`, `skip_per_caster`,
  // `remove_per_caster`) restrict the duplicate match to AEs that THIS
  // caster previously applied — read from
  // `flags.fabula-ultima-companion.directorAppliedBy.reactorActorUuid`,
  // stamped on every AE created via this dispatcher. Lets buffs from
  // different casters coexist on the same target (Spiritist A's
  // Reinforce(Dazed) + Spiritist B's Reinforce(Dazed) = two AEs) while
  // a single caster re-casting only ever maintains one instance.
  const isPerCaster = dupMode.endsWith("_per_caster");
  const baseMode = isPerCaster ? dupMode.slice(0, -"_per_caster".length) : dupMode;
  const casterUuid = ctx.reactorActor?.uuid ?? null;

  // `ae_chance_percent` — the AoE twin of `effect_kind: "chance"`. That kind
  // gates the WHOLE row on ONE roll, which on a multi-target row means all
  // targets share a single coin flip (four Paralyzed or none). This field rolls
  // INDEPENDENTLY per target inside the loop below, which is what "X% chance to
  // inflict <status> on each creature hit" actually means.
  //
  // Why it has to live here: an Attack fires `creature_deals_damage` once per
  // hit target, so a per-target `chance(50)` in a reaction's condition_formula
  // works there (Electro Slime's Static Shot) — but a Skill/Spell fires it ONCE
  // for the whole cast (state-handlers RESOLVE step 6b), so an AoE spell has no
  // per-target hook to hang a roll on. Blank/absent = always applies.
  // First user: Kirin's Rail Stream.
  const chanceRaw = String(row.ae_chance_percent ?? "").trim();

  const targetResult = await resolveTargetRef(row.target_ref, ctx);
  if (!targetResult.ok) return { ok: false, kind: "apply_ae", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  const tokens = targetResult.tokens;
  // `on_empty: "skip"` — an empty target list is a legitimate answer for this row
  // (a branch of a chain that only applies to SOME targets), so it must not stop
  // the chain. Opt-in: the default stays a failed step.
  if (!tokens.length) {
    return String(row.on_empty ?? "").trim().toLowerCase() === "skip"
      ? { ok: true, kind: "apply_ae", applied: [], reason: "no-targets" }
      : { ok: false, kind: "apply_ae", reason: "no-targets" };
  }

  // Resolve the AE template data. B.1 supports:
  //   - "Item.<id>.ActiveEffect.<id>"  full UUID
  //   - the AE's name as it appears on the skill's effects collection
  //   - an effect's _id on the skill's effects collection
  // Single-template mode resolves once up front; pool mode defers to the loop.
  let sharedTemplate = null;
  if (!poolMode) {
    sharedTemplate = await resolveAeTemplate(aeRef, ctx);
    if (!sharedTemplate) {
      warn(`skill-effects.apply_ae: AE template "${aeRef}" not found`);
      return { ok: false, kind: "apply_ae", reason: "template-not-found" };
    }
  }

  // Charge counts (ae_initial_charges / _max) may be FORMULAS — evaluated per
  // target so they can read the victim's state or chain vars (Blazing Tether's
  // "give" = apply_ae Burn add_charges ae_initial_charges "VAR_MOVE_AMOUNT" → add
  // the entered move amount, creating the AE if the receiver has none). A plain
  // number string ("3") takes evaluateFormula's literal fast-path; an unparseable
  // value folds to null (same as the old Number()→NaN→template-default behavior).
  const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
  const applied = [];
  // Pool mode: which template each `applied` entry came from. { at: applied.length when the draw was made, template };
  // an entry belongs to the last draw made at or before its index (a target that got nothing leaves no entry).
  const poolDraws = [];
  for (const token of tokens) {
    const actor = token.actor;
    if (!actor) continue;
    // Diagnostic (session 2026-12-19, open case): Hina's Acceleration landed on her Soul Fragment, and
    // the path could not be rebuilt offline. Name the route whenever a status lands on a fragment from
    // its owner's own side, so the next occurrence shows which pick produced it.
    try {
      const ownerUuid = (token.document ?? token)?.flags?.[FLAG_NS]?.soulFragmentOwner;
      const performer = ctx.reactorActor ?? ctx.casterActor ?? null;
      if (ownerUuid) {
        const owner = await fromUuid(ownerUuid).catch(() => null);
        const ownerDisp = owner?.getActiveTokens?.()?.[0]?.document?.disposition ?? null;
        const perfDisp = performer?.getActiveTokens?.()?.[0]?.document?.disposition ?? null;
        if (ownerDisp != null && ownerDisp === perfDisp) {
          warn(`apply_ae: "${aeRef || "(pool)"}" lands on ${token.name ?? actor.name} (Soul Fragment of ${owner?.name ?? "?"}) `
            + `from ${performer?.name ?? "?"} via "${row.effect_label}" target_ref=${row.target_ref ?? ""} `
            + `actionTargets=${JSON.stringify(ctx.actionTargetUuids ?? ctx.payload?.targetTokenUuids ?? ctx.payload?.targets ?? null)}`);
        }
      }
    } catch { /* diagnostic only */ }
    // Per-target AE template. Pool mode picks one at random (alt pool when the
    // per-target condition holds — caster resolver with this target as subject);
    // single-template mode reuses the up-front `sharedTemplate`.
    let template = sharedTemplate;
    if (poolMode) {
      let pool = poolMain;
      if (poolAlt.length && poolAltCond) {
        const condResolver = buildSkillResolver({
          actor: ctx.reactorActor,
          payload: { ...(ctx.payload ?? {}), subjectActorUuid: actor.uuid },
          skill: ctx.skill,
          round: ctx.dCombat?.round ?? 0,
        });
        if (Number(evaluateFormula(poolAltCond, condResolver, 0)) > 0) pool = poolAlt;
      }
      // Draw WITHOUT replacement (`ae_pool_skip_existing`). Several rows drawing
      // from one pool in a single chain is how a "the worse you rolled, the more
      // statuses you take" action is authored (Carlbero's Stinky Breath: six
      // save_tier rows). With plain replacement those draws collide and the
      // action silently under-delivers — 6 draws from a 6-name pool yield ~4
      // distinct statuses, and the collisions read as "the effect did nothing".
      // Excluded: names the target ALREADY carries (so a second cast escalates
      // into what they haven't got yet) plus names drawn earlier in THIS chain
      // (ctx-scoped, so it spans rows — a batched create isn't on actor.effects
      // yet, which is exactly the case a per-row check would miss).
      // Exhausting the pool falls back to the full list rather than skipping the
      // target: a refreshed duration is a truer "you took another one" than
      // nothing happening.
      if (poolSkipExisting) {
        const already = new Set();
        for (const eff of actor.effects ?? []) {
          if (eff?.name) already.add(String(eff.name).trim().toLowerCase());
        }
        for (const n of (ctx._aePoolDrawn?.get(actor.uuid) ?? [])) already.add(n);
        const fresh = pool.filter((n) => !already.has(String(n).trim().toLowerCase()));
        if (fresh.length) pool = fresh;
        else log(`skill-effects.apply_ae: pool exhausted on ${actor.name} for "${row.effect_label}" — redrawing from the full pool`);
      }
      const pickName = pool[Math.floor(Math.random() * pool.length)];
      if (poolSkipExisting) {
        ctx._aePoolDrawn ??= new Map();
        const seen = ctx._aePoolDrawn.get(actor.uuid) ?? new Set();
        seen.add(String(pickName).trim().toLowerCase());
        ctx._aePoolDrawn.set(actor.uuid, seen);
      }
      if (!_tplCache.has(pickName)) _tplCache.set(pickName, await resolveAeTemplate(pickName, ctx));
      template = _tplCache.get(pickName);
      if (!template) {
        warn(`skill-effects.apply_ae: pool AE "${pickName}" not found on "${row.effect_label}" — skipping ${actor.name}`);
        continue;
      }
      poolDraws.push({ at: applied.length, template });
    }
    // Lever B dup-visibility guard. If an earlier chain step queued a create
    // that this row's dup/skip/remove/replace logic would need to see (same
    // name or status), commit the batch NOW so findDuplicateAe / findSameStatusAe
    // run against the committed AE. Distinct-name multi-debuffs never trip this.
    if (ctx._aeBatch && aeBatchConflicts(ctx._aeBatch, actor.uuid, template)) {
      await flushAeBatch(ctx._aeBatch);
    }
    // Refresh-in-place target. When `replace` mode finds an existing same-
    // template AE, we UPDATE it in place (one write) instead of delete+create
    // (two writes → two CSB re-derives + sheet re-renders). The fully-built
    // `data` overwrites the existing AE's fields, so the result is identical to
    // a fresh instance — but the AE keeps its id (rewind-snapshot friendly) and
    // the target's sheet/token repaints once instead of twice. Stutter halver
    // for the very common "re-cast a buff/debuff that's already on the target".
    let replaceTarget = null;
    const chargeResolver = buildSkillResolver({ actor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    const evalCharge = (raw) => {
      if (raw == null || String(raw).trim() === "") return null;
      const n = Number(evaluateFormula(String(raw), chargeResolver, NaN));
      return Number.isFinite(n) ? n : null;
    };

    // Condition-affinity gate (per-actor `condition_<slug>` props; also how
    // Rampart's "cannot suffer status effects" lands, via IM AE writes).
    //   IM — skip the entire AE for this target + float the status-immune cue
    //        (otherwise the refusal is invisible on the battlefield).
    //   RS — the AE lands, but clamped: at most 1 charge per application
    //        (see the clamp sites below).
    // Only fires when the prop EXISTS — non-status template ids like
    // "fud-bodyguard" have no matching prop so they pass through.
    // `ignore_condition_immunity: true` on the row skips this gate entirely: a
    // curse that "nothing can block" (Muramasa's self-Doom vs an Omamori wearer).
    // The APPLIER may carry the same waiver as a rule key on its gear:
    // `ignore_condition_immunity` = comma list of status names ("Grappled"; "all"
    // = every status) — Luchador Mask: "You ignore the target's Grappled immunity",
    // whichever row applies it (the gloves' hold, the pant's counter-grapple).
    const ignoreImmunity = row.ignore_condition_immunity === true || String(row.ignore_condition_immunity ?? "").toLowerCase() === "true"
      || applierIgnoresImmunity(ctx.reactorActor, template.name);
    const conditionAffinity = ignoreImmunity ? null : getConditionAffinityFor(actor, { statuses: template.statuses, name: template.name });
    if (conditionAffinity === "IM") {
      if (!ctx?.captureMode && ctx?.mode !== "preview") import("./symbols.js").then((m) => m.onStatusBlocked(actor, template.name)).catch(() => {});
      log(`skill-effects.apply_ae: ${actor.name} immune to "${template.name}" (condition_<slug>=IM)`);
      fireStatusImmuneVfx({ tokenUuid: token?.document?.uuid ?? token?.uuid ?? null, statusName: template.name });
      continue;
    }

    // Status trade (`status_trade` rule key on the TARGET's gear, an AE change
    // "Slow>Swift,Dazed>Focus,…" — read like weapon_category_alias: equipped gear
    // only). Moon Dancer Ornament: "When you would gain Slow/Dazed/Weak/Shaken,
    // you may lose its matching buff to block it." The matching buff is spent
    // and the status never lands. Waived like immunity.
    if (!ignoreImmunity) {
      const pairs = statusTradePairs(actor);
      if (pairs.length) {
        const want = String(template.name ?? "").trim().toLowerCase();
        const pair = pairs.find(([st]) => st.toLowerCase() === want);
        const buffAe = pair ? actor.effects?.find?.((e) => !e.disabled && e.name?.toLowerCase() === pair[1].toLowerCase()) : null;
        if (buffAe) {
          try {
            await actor.deleteEmbeddedDocuments("ActiveEffect", [buffAe.id]);
            log(`skill-effects.apply_ae: ${actor.name} spent ${buffAe.name} to block "${template.name}" (status_trade)`);
            fireStatusImmuneVfx({ tokenUuid: token?.document?.uuid ?? token?.uuid ?? null, statusName: template.name });
            continue;
          } catch (e) { warn(`skill-effects.apply_ae: status_trade on ${actor.name} failed`, e); }
        }
      }
    }

    // Grapple hold cap (`grapple_max` rule key on the grappler, snapshot.js).
    // A new Grappled from an applier already holding its cap does not land; one
    // it already holds is a refresh and passes. No rule = no cap (monster grabs).
    if (!ctx._reciprocalApply && ctx.reactorActor && String(template.name ?? "").trim().toLowerCase() === "grappled") {
      const cap = grappleHoldCap(ctx.reactorActor);
      if (Number.isFinite(cap)) {
        // Held = committed holds ∪ holds queued earlier in this chain (a batched
        // apply_ae is not on the victim yet), keyed by victim actor uuid.
        ctx._grappleAdds ??= new Map();
        const queued = ctx._grappleAdds.get(ctx.reactorActor.uuid) ?? new Set();
        const held = new Set([...queued, ...tokensGrappledBy({ actorUuid: ctx.reactorActor.uuid }).map((t) => t.actor?.uuid ?? t.uuid)]);
        if (!held.has(actor.uuid) && held.size >= cap) {
          log(`skill-effects.apply_ae: ${ctx.reactorActor.name} already holds ${held.size}/${cap} — "${template.name}" not applied to ${actor.name}`);
          continue;
        }
        queued.add(actor.uuid);
        ctx._grappleAdds.set(ctx.reactorActor.uuid, queued);
      }
    }

    // Per-target probability gate (see `chanceRaw` above). Deliberately AFTER
    // the IM check: an immune creature always shows its immune cue rather than
    // sometimes losing a silent coin flip first, so "why did nothing happen?"
    // has one answer per target. The formula resolver uses the CASTER with this
    // target as subject, so a percent can scale off the victim
    // (e.g. "TARGET_HP_PERCENT < 50 ? 75 : 50").
    if (chanceRaw) {
      const chanceResolver = buildSkillResolver({
        actor: ctx.reactorActor ?? ctx.casterActor ?? null,
        payload: { ...(ctx.payload ?? {}), subjectActorUuid: actor.uuid },
        skill: ctx.skill,
        round: ctx.dCombat?.round ?? 0,
      });
      const pct = Math.max(0, Math.min(100, Number(evaluateFormula(chanceRaw, chanceResolver, 0)) || 0));
      const rolled = Math.random() * 100;
      if (!(rolled < pct)) {
        log(`skill-effects.apply_ae: ${actor.name} escaped "${template.name}" — ${pct}% chance, rolled ${rolled.toFixed(1)}`);
        continue;
      }
      log(`skill-effects.apply_ae: ${actor.name} caught "${template.name}" — ${pct}% chance, rolled ${rolled.toFixed(1)}`);
    }

    // Training (camp buff): the holder may suffer none of this source's statuses.
    // After the chance roll, so it is only asked about a status that would land.
    try {
      if (await (await campBuffs()).trainingBlocksInChain(actor, template, ctx, { unblockable: ignoreImmunity })) {
        log(`skill-effects.apply_ae: ${actor.name} blocked "${template.name}" with Training`);
        fireStatusImmuneVfx({ tokenUuid: token?.document?.uuid ?? token?.uuid ?? null, statusName: template.name });
        continue;
      }
    } catch (e) { warn("skill-effects.apply_ae: Training threw", e); }

    // `familyEvictsOtherCasters` (template flag) — landing this AE removes every
    // same-family AE a DIFFERENT caster applied, then the row's own duplicate mode
    // runs as usual. The Provoked family (aeFamily "taunt": Fury Provoke, Thread
    // the Horns, Capote, Peacock Dance, the hub Provoked): RAW Provoke's compulsion
    // "ends … if they are successfully provoked by someone else" (USER 2026-09-27:
    // yes, and in both directions). Deliberately NOT replace_family — that deletes
    // the caster's OWN taunts too, and one creature's Fury Provoke + Thread the
    // Horns must coexist. Runs after the immunity / chance gates above, so a taunt
    // that did not land evicts nothing.
    {
      // `||`, not `??`: a declared column arrives as "" (sheet render re-stamps
      // blanks), and `??` would keep that "" instead of falling back to the template.
      const evictFam = (String(row.ae_family ?? "").trim() || String(template.flags?.[FLAG_NS]?.aeFamily ?? "").trim());
      if (evictFam && casterUuid && template.flags?.[FLAG_NS]?.familyEvictsOtherCasters === true) {
        for (const ex of findFamilyAes(actor, evictFam)) {
          const exCaster = ex.flags?.[FLAG_NS]?.directorAppliedBy?.reactorActorUuid ?? null;
          if (!exCaster || exCaster === casterUuid) continue;
          try {
            await ex.delete();
            log(`skill-effects.apply_ae: "${template.name}" evicted "${ex.name}" (family "${evictFam}", another caster) from ${actor.name}`);
          } catch (e) { warn("apply_ae familyEvictsOtherCasters delete failed", e); }
        }
      }
    }

    // `replace_same_status` — Hinder semantics. Distinct statuses coexist
    // (Weak + Slow together is RAW-legal), but re-applying the SAME status
    // replaces the prior instance. Match by the template's canonical Foundry
    // status ids OR the literal name (the four basic debuffs share one parent
    // world Item, so name/status — not parent id — distinguishes them). This
    // folds the bespoke Hinder dedup (state-handlers.js) into apply_ae.
    // `add_charges` — find existing AE by name; if found, increment its
    // charges by ae_initial_charges (or the template's charges value) up
    // to ae_initial_charges_max (or the existing AE's chargesMax). If no
    // existing AE, fall through to create a fresh one with the normal path.
    // `noReapply` (template flag) — "cannot be reapplied while active" (Stunned,
    // Sleep; user 2026-11-26). Landing it on a creature that already has it does
    // nothing: no new instance, no refreshed duration, whatever the row's duplicate
    // mode. A `remove` row still removes it (Sleep's own wake row is one).
    if (template.flags?.[FLAG_NS]?.noReapply === true && baseMode !== "remove") {
      const already = findDuplicateAe(actor, template, null);
      if (already) {
        log(`skill-effects.apply_ae: ${actor.name} already has "${template.name}" — cannot be reapplied while active`);
        applied.push({ actorUuid: actor.uuid, aeId: already.id, name: already.name, skipped: "no-reapply" });
        continue;
      }
    }

    if (baseMode === "add_charges") {
      const rowChargesAdd = evalCharge(row.ae_initial_charges);
      const rowChargesMax = evalCharge(row.ae_initial_charges_max);
      const existing = findDuplicateAe(actor, template, null);
      // `ae_once_per_event` — count each triggering EVENT once, however many
      // carriers react to it. An observer-aware trigger (the creature_lose_resource
      // ledger fans out to every combatant) reaches every bearer of the same
      // skill, so N pack members would each add a charge for ONE hit (Tempered
      // Voidog's Follow the Leader). The stack records the event that last moved
      // it; a second row for the same event is a no-op. Needs an event id on the
      // payload (the resource ledger stamps one) — absent, it is plain add_charges.
      const onceEventId = isTruthyRowFlag(row.ae_once_per_event) ? String(ctx.payload?.eventId ?? "") : "";
      if (existing && onceEventId && existing.flags?.[FLAG_NS]?.lastEventId === onceEventId) {
        log(`skill-effects.apply_ae add_charges: "${template.name}" on ${actor.name} already counted event ${onceEventId} — skipped`);
        applied.push({ actorUuid: actor.uuid, aeId: existing.id, name: existing.name, chargesAdded: 0, skipped: "same-event" });
        continue;
      }
      if (existing) {
        const curCharges = Number(existing.flags?.[FLAG_NS]?.charges ?? 0) || 0;
        let addCharges = (rowChargesAdd != null && Number.isFinite(rowChargesAdd))
          ? rowChargesAdd
          : (Number(template.flags?.[FLAG_NS]?.charges ?? 0) || 0);
        // RS (resist): each application grants at most 1 charge — a resisted
        // Burn-stacker only ever adds 1 per hit no matter the formula.
        if (conditionAffinity === "RS" && addCharges > 1) {
          log(`skill-effects.apply_ae add_charges: ${actor.name} resists "${template.name}" — +${addCharges} clamped to +1`);
          addCharges = 1;
        }
        // Conflict-event stack bonus (Sylphid Blaze: Burn +1). After the RS
        // clamp — a resisted Burn lands 1, then +1. Only on a real gain.
        if (addCharges > 0) {
          const bonus = await conflictEventModifier(ctx, "statusCharges", template.name);
          if (bonus) {
            log(`skill-effects.apply_ae add_charges: conflict event "${template.name}" ${bonus > 0 ? "+" : ""}${bonus} on ${actor.name}`);
            addCharges = Math.max(0, addCharges + bonus);
          }
        }
        const maxCharges = (rowChargesMax != null && Number.isFinite(rowChargesMax))
          ? rowChargesMax
          : (Number(existing.flags?.[FLAG_NS]?.chargesMax ?? template.flags?.[FLAG_NS]?.chargesMax ?? 99999) || 99999);
        // A Chain's repeat strike: queue the charges for the phase-end write.
        const co = !onceEventId && !isPersistentCounter(existing) ? chainCoalescerFor(ctx) : null;
        if (co) {
          const slot = co.pending.get(existing.uuid) ?? { doc: existing, steps: [] };
          slot.steps.push({ add: addCharges, max: maxCharges });
          co.pending.set(existing.uuid, slot);
          const projected = foldCharges(curCharges, slot.steps);
          log(`skill-effects.apply_ae add_charges: "${template.name}" on ${actor.name} +${addCharges} queued (Chain strike) — ${curCharges} → ${projected} at phase end`);
          applied.push({ actorUuid: actor.uuid, aeId: existing.id, name: existing.name, chargesAdded: addCharges, newCharges: projected, deferred: true });
          continue;
        }
        const newCharges = Math.min(maxCharges, curCharges + addCharges);
        const chargeUpd = { [`flags.${FLAG_NS}.charges`]: newCharges };
        if (onceEventId) chargeUpd[`flags.${FLAG_NS}.lastEventId`] = onceEventId;
        // For a persistent-counter POOL (Grave Points, Adoration, Fatigue — a
        // points ceiling, not a transient stack), when the grant row carries an
        // explicit ceiling (ae_initial_charges_max) keep the AE's stored chargesMax
        // + any visible badge max in sync with the cap the grant actually enforces —
        // otherwise the enforced cap (e.g. SL+1) and the displayed cap (a stale
        // seed's chargesMax) diverge ("4/3"). Scoped to pools so transient stacks
        // (Burn et al., whose per-application ae_initial_charges_max is a one-shot
        // cap, not the AE's identity) keep their existing chargesMax semantics.
        if (isPersistentCounter(existing)
            && rowChargesMax != null && Number.isFinite(rowChargesMax)
            && Number(existing.flags?.[FLAG_NS]?.chargesMax ?? NaN) !== rowChargesMax) {
          chargeUpd[`flags.${FLAG_NS}.chargesMax`] = rowChargesMax;
          if (existing.flags?.statuscounter?.visible === true) chargeUpd["flags.statuscounter.config.max"] = rowChargesMax;
        }
        await existing.update(chargeUpd);
        log(`skill-effects.apply_ae add_charges: "${template.name}" on ${actor.name} charges ${curCharges}+${addCharges}=${newCharges} (max=${maxCharges})`);
        applied.push({ actorUuid: actor.uuid, aeId: existing.id, name: existing.name, chargesAdded: addCharges, newCharges });
        continue;
      }
      // No existing AE — fall through to create a new one below.
    } else if (baseMode === "replace_same_status") {
      const existingSame = findSameStatusAe(actor, template);
      if (existingSame) { try { await existingSame.delete({ fuReplace: true }); } catch (e) { warn("apply_ae replace_same_status delete failed", e); } }   // fuReplace: a re-cast, not a recovery (Deteriorate)
      // fall through to create the fresh instance
    } else if (baseMode === "replace_family") {
      // "Only a single effect of its kind on a creature." Match by the AE's
      // `aeFamily` flag (from the row's ae_family override or the template's
      // own flag) so re-casting a DIFFERENT variant of the same effect
      // (e.g. Elemental Shroud Fire over Ice) replaces the prior one even
      // though name + status differ. DELETE every existing family member and
      // fall through to a fresh create — NOT refresh-in-place: siblings carry
      // different `statuses`/`name`/`changes`, and an in-place update merges
      // (rather than replaces) the Set-typed `statuses`, leaving the old
      // element's token icon behind. A clean delete+create guarantees the new
      // variant fully supplants the old one.
      const family = (String(row.ae_family ?? "").trim() || String(template.flags?.[FLAG_NS]?.aeFamily ?? "").trim());
      if (family) {
        const fam = findFamilyAes(actor, family, isPerCaster ? casterUuid : null);
        for (const ex of fam) {
          try { await ex.delete({ fuReplace: true }); } catch (e) { warn("apply_ae replace_family delete failed", e); }
        }
      } else {
        // No family resolvable — degrade to a plain by-name replace so the row
        // is never worse than the default.
        warn(`skill-effects.apply_ae: replace_family on "${row.effect_label}" but no ae_family / template aeFamily — falling back to name replace`);
        const existing = findDuplicateAe(actor, template, isPerCaster ? { casterActorUuid: casterUuid } : null);
        if (existing) replaceTarget = existing;
      }
    } else {
      const existing = findDuplicateAe(actor, template, isPerCaster ? { casterActorUuid: casterUuid } : null);
      if (existing) {
        if (baseMode === "skip") { log(`skill-effects.apply_ae: ${actor.name} already has "${template.name}"${isPerCaster ? " from this caster" : ""} (skip)`); continue; }
        if (baseMode === "remove") { try { await existing.delete(); applied.push({ actorUuid: actor.uuid, removed: existing.name }); } catch (e) { warn("apply_ae remove failed", e); } continue; }
        // replace → refresh in place (one write). Capture the existing AE; the
        // create site below updates it with the fresh `data` instead of
        // deleting + recreating. See replaceTarget declaration above.
        if (baseMode === "replace") { replaceTarget = existing; }
        // "stack" falls through to create a new one
      }
    }

    // Build the data — stamp `origin` to the firing skill so the AE
    // tracks back to its source (matches legacy behavior).
    const data = foundry.utils.deepClone(template);
    delete data._id;  // let Foundry assign a fresh id
    // ae_initial_charges / ae_initial_charges_max — row-level charge
    // override. Lets the effect row stamp a specific charge count onto an
    // otherwise chargeless world-template AE (e.g. the "Burn" Debuff
    // container entry has no charges; the burn_apply row specifies 3).
    {
      const rowC = evalCharge(row.ae_initial_charges);
      const rowCMax = evalCharge(row.ae_initial_charges_max);
      const hasC = rowC != null && Number.isFinite(rowC) && rowC > 0;
      const hasCMax = rowCMax != null && Number.isFinite(rowCMax);
      // chargesMax is stamped from ae_initial_charges_max INDEPENDENTLY of
      // ae_initial_charges — a "seed the pool's ceiling but not its current
      // level" row (Grave Points' bortd_seed_gp: ae_initial_charges_max "SL + 1",
      // ae_initial_charges blank) must be able to set the cap. The old guard
      // required a positive charges value too, so such a seed silently kept the
      // template's default chargesMax → the enforced cap (SL+1) and the displayed
      // cap (template's 3) diverged ("4/3").
      if (hasC || hasCMax) {
        data.flags = data.flags ?? {};
        data.flags[FLAG_NS] = data.flags[FLAG_NS] ?? {};
        if (hasC) data.flags[FLAG_NS].charges = rowC;
        if (hasCMax) {
          data.flags[FLAG_NS].chargesMax = rowCMax;
          // Keep a visible statuscounter badge's max in sync with the pool cap.
          if (data.flags?.statuscounter?.visible === true && data.flags.statuscounter.config) {
            data.flags.statuscounter.config.max = rowCMax;
          }
        }
      }
      // RS (resist): a fresh application lands with at most 1 charge (row
      // override or template default, whichever ended up on the clone).
      // Chargeless AEs are seeded from their duration further below
      // (computeConditionCharges), which applies its own RS clamp.
      if (conditionAffinity === "RS") {
        const cur = Number(data.flags?.[FLAG_NS]?.charges);
        if (Number.isFinite(cur) && cur > 1) {
          log(`skill-effects.apply_ae: ${actor.name} resists "${template.name}" — initial charges ${cur} clamped to 1`);
          data.flags[FLAG_NS].charges = 1;
        }
      }
    }
    // Clear Foundry core duration fields so the core AE-expiry system never
    // touches director-applied AEs. BD uses the `charges` counter instead. Without this, world-template AEs that carry duration.rounds
    // (e.g. the Debuff-container Burn has duration.rounds=3) expire via
    // Foundry core mid-turn when the BD advances the combat turn for a free
    // action — causing the AE to be deleted before the second sweep can find it.
    if (data.duration) {
      data.duration.rounds    = null;
      data.duration.turns     = null;
      data.duration.seconds   = null;
      data.duration.startRound = null;
      data.duration.startTurn  = null;
    }
    // Force `transfer: false` on the clone. Foundry's `transfer` flag
    // only fires for AE-on-Item → equip-to-Actor transfers; once we've
    // CLONED the template onto a target actor it's not transferable
    // by definition. Authors should also uncheck "Apply to parent" on
    // their templates for sheet hygiene (see [[opt-in-ae-classification]]),
    // but the engine guarantees the runtime invariant either way.
    data.transfer = false;
    if (!data.origin) data.origin = ctx.skill?.uuid ?? ctx.reactorActor?.uuid ?? null;

    // ── Bake formula identifiers in `changes[].value` at apply-time ──
    //
    // AE templates often carry identifiers like `BOND_STRENGTH` or
    // `SL` as the change's `value`. CSB's own AE-formula bridge resolves
    // against the BEARER actor (the ally), which is wrong for caster-
    // derived values — caster's bond toward THIS specific ally has to
    // be evaluated NOW, against the caster + this target's pair.
    //
    // We resolve via the director's buildSkillResolver and write the
    // computed literal number into `data.changes[].value`. Each target's
    // AE then carries its own baked value (Ally A: bonus_check += 3;
    // Ally B: bonus_check += 1). Non-formula values (plain numbers,
    // strings like "Light") pass through unchanged.
    // A template flagged `bakeOnTarget` bakes against the RECEIVING creature instead: its value describes the bearer,
    // not the caster (Heroic Companion's bond on the companion: its own Might die, its own SUMMONER_* identifiers).
    const bakeOnTarget = data?.flags?.[FLAG_NS]?.bakeOnTarget === true;
    let bakeResolver = null;
    function getBakeResolver() {
      if (bakeResolver) return bakeResolver;
      bakeResolver = buildSkillResolver({
        actor: bakeOnTarget ? actor : ctx.reactorActor,
        skill: ctx.skill,
        payload: {
          ...(ctx.payload ?? {}),
          subjectName: actor.name,
          targetName:  actor.name,
          actorName:   actor.name,
          tokenName:   token.name ?? actor.name,
        },
        round: ctx.dCombat?.round ?? 0,
      });
      // APPLIER_LEVEL: at apply time the applier is the caster (Aura of Decay's bite, 10/15/20 by the Hexer's level).
      const baseBake = bakeResolver;
      const applierLv = Number(ctx.reactorActor?.system?.props?.level ?? NaN);
      if (typeof baseBake === "function" && Number.isFinite(applierLv)) {
        bakeResolver = (name, ...rest) => (name === "APPLIER_LEVEL" ? applierLv : baseBake(name, ...rest));
      }
      return bakeResolver;
    }

    // String-token pre-bake. Substitutes a fixed allowlist of identifier
    // tokens with non-numeric literal strings (e.g. the caster's actor
    // UUID) BEFORE the numeric formula bake. Numeric values would bail
    // the evaluateFormula path below (`!Number.isFinite(resolved)`), so
    // string substitutions live here as a pre-step.
    //
    // Tokens use the same `${name}$` syntax as numeric formulas so authors
    // get a consistent feel. Allowlist is intentionally narrow; each
    // entry's getter returns null/empty if the source isn't resolvable
    // (rare — apply_ae always has the caster in ctx). First consumer:
    // Vanish's `cannot_target_uuids` AE change writes `${casterActorUuid}$`
    // and target-picker filters read the baked UUID literal.
    const STRING_TOKEN_GETTERS = {
      casterActorUuid: () => ctx.reactorActor?.uuid ?? "",
      casterTokenUuid: () => ctx.reactorToken?.uuid ?? "",
      targetActorUuid: () => actor?.uuid ?? "",
      targetTokenUuid: () => token?.uuid ?? "",
      // every OTHER creature this row lands on (Hexer's Abyss, Dread: "cannot target the other chosen creatures")
      otherTargetActorUuids: () => tokens.map((t) => t?.actor?.uuid).filter((u) => u && u !== actor?.uuid).join(","),
    };
    if (Array.isArray(data.changes) && data.changes.length) {
      for (const ch of data.changes) {
        if (typeof ch?.value !== "string") continue;
        let v = ch.value;
        for (const [token, get] of Object.entries(STRING_TOKEN_GETTERS)) {
          const pat = `\${${token}}$`;
          if (v.includes(pat)) {
            const replacement = String(get() ?? "");
            v = v.split(pat).join(replacement);
          }
        }
        if (v !== ch.value) {
          log(`apply_ae bake (string-token): "${ch.value}" → "${v}" (target=${actor.name})`);
          ch.value = v;
        }
      }
    }
    if (Array.isArray(data.changes) && data.changes.length) {
      for (const ch of data.changes) {
        if (typeof ch?.value !== "string") continue;
        // Affinity-slot changes carry affinity CODES (VU/RS/IM/AB/NE) — bare
        // 2-letter all-caps tokens that collide with the all-caps-identifier
        // heuristic below, which would "evaluate" the unknown code to 0 and
        // corrupt e.g. Oil/Wet's affinity_N "VU" → "0". These are never numeric
        // formulas; never bake them (the per-target affinity-override filter
        // further down owns affinity_N handling).
        //
        // `condition_<slug>` (condition affinity — condition_hypothermia,
        // condition_slow, …) carries the SAME codes and was missing from this
        // guard: a bare "RS" baked to "0" and silently set the affinity to zero
        // instead of Resistant. Hot Chocolate.
        const chKey = String(ch.key ?? "");
        if (/^(?:system\.props\.)?affinity_\d+$/.test(chKey)) continue;
        if (/^(?:system\.props\.)?condition_[a-z0-9_]+$/i.test(chKey)) continue;
        // `attribute` (the creature's element) carries the same kind of all-caps
        // code (LIGHT, DARK, FIRE…): baked, "LIGHT" became "0". Deva's form AEs.
        if (/^(?:system\.props\.)?attribute$/.test(chKey)) continue;
        // Conditional-change-gate directives (aeWhen / aeAffinityFloor / …) are
        // CSB syntax evaluated at DERIVATION by syntaxExtender-conditionalChangeGate.
        // They are function calls, so `looksLikeNumericFormula` says yes and the
        // bake would fold the whole directive to "0" — the same corruption, one
        // level up. Leave them verbatim for the gate to interpret.
        if (/\b(?:aeWhen|aeUuidWhen|aeStatusWhen|aeEquippedWhen|aeNotEquippedWhen|aeSlotEquippedWhen|aeAffinityFloor|aeAffinityStep|aeAffinityCap|aeAffinityStrip|aeAffinityBreak|aeAttrCap)\s*\(/i.test(ch.value)) continue;
        if (!isFormulaString(ch.value)) continue;
        // Only bake values that actually LOOK like a numeric formula. A bare
        // word string-literal change ("melee", "Light", "ranged" — used by
        // OVERRIDE (mode 5) directives like cannot_be_targeted_by) is not a
        // number, but evaluateFormula would resolve its unknown identifier to
        // 0 and silently corrupt it. Real formulas always carry arithmetic /
        // grouping punctuation OR an ALL-CAPS schema identifier (SL, HR,
        // BOND_STRENGTH, HP_DEALT, CUR_MP, …) OR a function call (parens).
        if (!looksLikeNumericFormula(ch.value)) continue;
        const resolved = evaluateFormula(ch.value, getBakeResolver(), null);
        if (resolved == null || !Number.isFinite(resolved)) continue;
        log(`apply_ae bake: "${ch.value}" → ${resolved} (target=${actor.name})`);
        ch.value = String(resolved);
      }
    }

    // Gap 9 from canon hardening: bake formula identifiers in a narrow
    // set of `flags["fabula-ultima-companion"].*` fields at apply-time.
    // Same rationale as the changes[].value bake — the caster's state at
    // apply-time is what we want recorded, not the bearer's state at
    // fire-time. Allowlist (intentionally narrow):
    //   • chargesMax — integer; consumed by skill-charges.consume.
    //     Authors may want `chargesMax: "SL"` etc.
    //   • <anything>Formula — convention for "this flag carries a formula".
    //     Bake to a literal numeric value.
    function shouldBakeFlagKey(k) {
      if (k === "chargesMax") return true;
      if (typeof k === "string" && k.endsWith("Formula")) return true;
      return false;
    }
    if (data.flags?.[FLAG_NS]) {
      for (const [k, v] of Object.entries(data.flags[FLAG_NS])) {
        if (!shouldBakeFlagKey(k)) continue;
        if (typeof v !== "string") continue;
        if (!isFormulaString(v)) continue;
        const resolved = evaluateFormula(v, getBakeResolver(), null);
        if (resolved == null || !Number.isFinite(resolved)) continue;
        log(`apply_ae bake: flags.${FLAG_NS}.${k} "${v}" → ${resolved} (target=${actor.name})`);
        data.flags[FLAG_NS][k] = Number.isInteger(resolved) ? resolved : Number(resolved);
      }
    }

    // Bake reaction-formula fields on the cloned AE's carried reactionConfig.
    // An applied buff AE's reaction (e.g. Hawkeye's "+SL×2 to your next ranged
    // attack") lives in flags.<ns>.reactionConfig.effect_table[*]. SL there
    // resolves against the CARRIER AE at fire-time — but an applied AE has no
    // level, so SL would fall back to 1 and lose the granting skill's scaling.
    // Resolve `damage_amount` / `grant_amount` formulas NOW (against the
    // caster + granting skill in ctx), writing literals so the buff reflects
    // the skill's SL at apply-time. Same gate as changes[] (skip bare-word
    // string literals; only bake true numeric formulas). Reusable for any
    // SL-scaling applied-buff reaction, not just Hawkeye.
    // consume_amount: an AE-borne resource LOSS scaled on the caster (Placebo
    // Energy's fade "40 + 10 * floor(min(CHAR_LEVEL, 40) / 20)" must be the
    // CASTER's bracket, the same amount the cast granted). Corpus audit
    // 2026-09-28: every other AE-borne consume_amount is a literal or MAX_MP
    // (volatile, skipped below), so nothing else changes.
    const REACTION_FORMULA_FIELDS = ["damage_amount", "grant_amount", "consume_amount"];
    // FIRE-TIME-volatile identifiers: their value at apply-time differs from
    // fire-time, so baking them freezes the WRONG value. AE_CHARGES_*/AE_COUNT_*
    // count charges/stacks the bearer accrues AFTER this AE lands; CUR_*/MAX_*/
    // TARGET_*/*_DEALT/STATUS_COUNT/HIT_* read fire-time state. Example: Beyond the
    // Realms of Death's death-save heal "SL × AE_CHARGES_GRAVE_POINTS" would bake to
    // 0 at SEED (Grave Points are 0 then) and never scale with the points held at
    // death. MAX_HP/MAX_MP/MAX_IP are the BEARER's stat read per-victim at fire-time
    // — a DoT like Burn ("MAX_HP * 0.1") must be 10% of the AFFLICTED creature's max
    // HP, NOT the applier's. Baking it against the caster froze e.g. the Wandering
    // Flame's 22 (10% of 220) onto every Burn it applied, dealing 22 to any victim.
    // SL and other apply-time-stable ids stay resolvable at fire-time via the AE's
    // origin skill (see firePreAcceptedCandidate), so they don't need baking.
    const REACTION_FORMULA_VOLATILE = /AE_CHARGES_|AE_COUNT_|TARGET_|MAX_HP|MAX_MP|MAX_IP|CUR_HP|CUR_MP|CUR_IP|CUR_SHIELD|CASTER_SHIELD|HP_DEALT|HP_LOST|MP_DEALT|SHIELD_DEALT|DAMAGE_DEALT|TRIGGER_AMOUNT|STATUS_COUNT|HIT_/;
    const rcfg = data.flags?.[FLAG_NS]?.reactionConfig;
    const rcfgTable = rcfg?.effect_table ?? rcfg?.reaction_effect_table;
    if (rcfgTable && typeof rcfgTable === "object") {
      for (const erow of Object.values(rcfgTable)) {
        if (!erow || typeof erow !== "object" || erow.$deleted) continue;
        for (const f of REACTION_FORMULA_FIELDS) {
          const raw = erow[f];
          if (typeof raw !== "string") continue;
          if (!isFormulaString(raw) || !looksLikeNumericFormula(raw)) continue;
          if (REACTION_FORMULA_VOLATILE.test(raw)) continue;   // resolve at fire-time, not seed-time
          const resolved = evaluateFormula(raw, getBakeResolver(), null);
          if (resolved == null || !Number.isFinite(resolved)) continue;
          log(`apply_ae bake (reactionConfig.${f}): "${raw}" → ${resolved} (target=${actor.name})`);
          erow[f] = String(resolved);
        }
      }
    }

    if (!data.flags) data.flags = {};
    data.flags[FLAG_NS] = data.flags[FLAG_NS] ?? {};
    // Family tag (replace_family). Carry the resolved family onto the created
    // AE so a FUTURE cast of a sibling variant can find + replace it. Prefer
    // the row override; otherwise the template's own aeFamily (already cloned
    // into data.flags) stands. Stamping here means a row-only ae_family works
    // even on a template that doesn't declare the flag itself.
    {
      const familyTag = (String(row.ae_family ?? "").trim() || String(data.flags[FLAG_NS].aeFamily ?? "").trim());
      if (familyTag) data.flags[FLAG_NS].aeFamily = familyTag;
    }
    // Per-AE duration counter (homebrew rule: default 3 turns, tick at
    // the start of the AE applier's turn; see [[ae-default-3-turn-duration]]).
    // Templates can override by setting `duration.rounds` to a positive
    // integer; setting it to 0 (or stamping `directorPermanent` in
    // the template's `flags.fabula-ultima-companion`) opts out of
    // ticking entirely.
    const flagsNS = template.flags?.[FLAG_NS] ?? {};
    // `ae_duration_rounds` lets a row override the template's duration for THIS
    // application (mirrors `ae_initial_charges` / `ae_lifetime_mode`), so a
    // "for the rest of the scene" item does NOT need its own copy of a shared
    // status — Blue Bovine grants the canonical Strong scene-long while Milk
    // still grants the same Strong for the default 3 turns.
    // "scene" (or "0") = no turn counter; anything else = that many turns.
    const rowDuration = String(row.ae_duration_rounds ?? "").trim().toLowerCase();
    const sceneLong = rowDuration === "scene" || rowDuration === "0";
    const explicit = rowDuration && !sceneLong
      ? Number(rowDuration)
      : Number(template.duration?.rounds);
    // `ae_lifetime_mode` lets a row override the template's lifecycle for THIS
    // application (mirrors `ae_initial_charges`) — e.g. apply the canonical Flying
    // as a bearer-turn charge countdown (`target_turn_end` + `ae_initial_charges`)
    // so the BD charge badge shows N → … → 1 on the token, without a per-skill copy.
    const lifetimeMode = String(row.ae_lifetime_mode ?? flagsNS.lifetimeMode ?? "").trim().toLowerCase();
    // ONE counter. Precedence for the count, highest first:
    //   1. `ae_duration_rounds` on the row — an explicit per-application
    //      override, so it BEATS a template's own charges (Charm's "inflict
    //      Charmed for 1 Round" must win over the Charmed template's 3).
    //      `scene`/0 means no counter at all.
    //   2. charges already on the clone (`ae_initial_charges` row, else the
    //      template's own `charges`) — an authored counter is never reseeded.
    //   3. seeded from the template's `duration.rounds`, else the 3-turn default.
    const rowCount = (!sceneLong && Number.isFinite(Number(rowDuration)) && Number(rowDuration) > 0)
      ? Number(rowDuration) : null;
    const seededCharges = rowCount ?? computeConditionCharges({
      flagsNS, explicitRounds: explicit, lifetimeMode, affinity: conditionAffinity, sceneLong,
      existingCharges: data.flags[FLAG_NS].charges,
    });
    // RS cut it short: show it, so a status gone after one turn reads as resisted.
    if (conditionAffinity === "RS" && rowCount == null && seededCharges === 1) {
      const full = computeConditionCharges({ flagsNS, explicitRounds: explicit, lifetimeMode, affinity: null, sceneLong, existingCharges: data.flags[FLAG_NS].charges });
      if (Number(full) > 1) fireStatusResistVfx({ tokenUuid: token?.document?.uuid ?? token?.uuid ?? null, statusName: template.name });
    }
    // applier_turn_end ("until the end of YOUR next turn"): the authored count
    // assumes it was applied on the applier's own turn (that turn's end is the
    // first tick). Applied OFF-turn (Emergency Item in Crisis, a reaction) the
    // applier's next turn end is the only one left, so one fewer charge.
    if (lifetimeMode === "applier_turn_end") {
      const cur = ctx.dCombat?.current ?? globalThis.__fudActiveDCombat?.current ?? null;
      const applierId = String(ctx.reactorActor?.id ?? "");
      const onOwnTurn = !cur || (applierId && String(cur.actorId ?? "") === applierId);
      const base = Number(seededCharges ?? data.flags[FLAG_NS].charges);
      if (!onOwnTurn && Number.isFinite(base) && base > 1) {
        data.flags[FLAG_NS].charges = base - 1;
        if (data.flags?.statuscounter?.visible === true) data.flags.statuscounter.value = base - 1;
      } else if (seededCharges != null) {
        data.flags[FLAG_NS].charges = seededCharges;
        if (data.flags?.statuscounter?.visible === true) data.flags.statuscounter.value = seededCharges;
      }
    } else if (seededCharges != null) {
      data.flags[FLAG_NS].charges = seededCharges;
      if (data.flags?.statuscounter?.visible === true) data.flags.statuscounter.value = seededCharges;
    } else if (sceneLong) {
      // "rest of the scene" — strip any inherited counter so nothing ticks it.
      delete data.flags[FLAG_NS].charges;
    }
    data.flags[FLAG_NS].directorAppliedBy = {
      skillUuid: ctx.skill?.uuid ?? null,
      reactorActorUuid: ctx.reactorActor?.uuid ?? null,
      // Applier's TOKEN — needed by relationship statuses that must resolve the
      // SPECIFIC token (not just the world actor), e.g. Grappled tracks the
      // grappler's token for its "same space" / redirect-targeting rule and for
      // unlinked NPC tokens that share one base actor. See [[project_grappled_advanced_debuff]].
      reactorTokenUuid: ctx.reactorToken?.uuid ?? null,
      effectLabel: row.effect_label,
      appliedAtRound: ctx.dCombat?.round ?? 0,
      ...(lifetimeMode ? { lifetimeMode } : {}),
    };
    // Guard-cover marker (Grappled rule #2 — [[project_grappled_advanced_debuff]]).
    // The Covered AE is the canonical "this ally is being covered by X" effect;
    // `target_ref: "cover_target"` is the generic signal (only Guard's
    // guard_cover row targets it). Stamp the guarder so endGuardCoverProvidedBy
    // can find + remove this cover (and its riders) when the guarder becomes
    // Grappled. The guarder keeps its own self-Guard (a separate AE on itself).
    // `ae_cover_marker` (opt-in): a cover given WITHOUT the Guard action (Protective Strike) carries the same stamp,
    // so Grappled ends it like a Guard cover.
    if ((row?.target_ref === "cover_target" || row?.ae_cover_marker === true || String(row?.ae_cover_marker ?? "") === "true") && ctx.reactorActor?.uuid) {
      data.flags[FLAG_NS].guardCoverBy = ctx.reactorActor.uuid;
    }
    // Action-memory marker (opt-in via `ae_remember_action`). Stamps the NAME of
    // the action whose performance triggered this apply (payload.sourceSkillName)
    // onto the AE as `rememberedAction`. A later formula reads it back with the
    // general `AE_FLAG("<name>","rememberedAction")` accessor and compares to
    // `PERFORMED_SKILL` (string ==/!=), e.g. base Dance's single "Dancing" marker
    // records which dance, so re-dancing the SAME dance is full price while a
    // different dance earns the repeat-discount. General "marker remembers what
    // created it" — reusable for cooldowns-per-skill, combo/echo detection, etc.
    // `ae_remember_value` (engine-synthesised by the subject_actions dynamic menu,
    // never authored) overrides the payload's action with the PICKED one (Lockdown).
    if (row?.ae_remember_action) {
      data.flags[FLAG_NS].rememberedAction = String(row.ae_remember_value ?? ctx.payload?.sourceSkillName ?? "");
    }
    // `ae_remember_from: "<AE name>"` — copy THAT AE's rememberedAction (on the
    // same target) instead of the triggering action. Snapshots a moving marker:
    // Moonlight Dancer stamps "Last Turn Dance" from base Dance's "Dancing" at
    // turn start, so a 2nd dance this turn still compares against LAST turn's.
    const _rememberFrom = String(row?.ae_remember_from ?? "").trim();
    if (_rememberFrom) {
      const _src = actor?.effects?.find?.((e) => e.name === _rememberFrom);
      data.flags[FLAG_NS].rememberedAction = String(_src?.flags?.[FLAG_NS]?.rememberedAction ?? "");
    }
    // Once-per-event counting (`ae_once_per_event`, add_charges) — remember the
    // event that created the stack, so another observer of the SAME event cannot
    // add to it. See the add_charges branch above.
    if (isTruthyRowFlag(row?.ae_once_per_event) && ctx.payload?.eventId) {
      data.flags[FLAG_NS].lastEventId = String(ctx.payload.eventId);
    }
    // Affinity-override protection: an AE that OVERRIDES element-affinity props
    // (affinity_1..9 — e.g. Guard's "Resistance to all") must NOT downgrade an
    // element the target is natively Immune/Absorbing to. Drop those specific
    // override changes per target so IM/AB are preserved. Generic — applies to
    // any affinity-buff AE, keeping the affinity props the single source of truth.
    if (Array.isArray(data.changes) && data.changes.length) {
      const nativeProps = actor.system?.props ?? {};
      data.changes = data.changes.filter((c) => {
        const m = /^(?:system\.props\.)?(affinity_\d+)$/.exec(String(c?.key ?? ""));
        if (!m) return true; // non-affinity change — keep
        // A RELATIVE step (aeAffinityStep — "reduce their resistance by one
        // level") is meant to reach an Immune/Absorbing target: IM→RS is the
        // whole point. Only absolute overrides (Guard's "RS to all") must
        // yield to a native IM/AB.
        // aeAffinityCap (Anomaly: "reduced to Neutral") exists to reach IM/AB too.
        // aeAffinityBreak keeps IM/AB by itself, and must stay on the effect in case
        // another effect lowers that IM/AB while this one lasts.
        if (/\baeAffinity(?:Step|Cap|Strip|Break|Lock)\s*\(/i.test(String(c?.value ?? ""))) return true;
        const native = String(nativeProps[m[1]] ?? "").trim().toUpperCase();
        if (native === "IM" || native === "AB") {
          log(`apply_ae: ${actor.name} natively ${native} on ${m[1]} — dropping "${data.name}" affinity override (preserve IM/AB)`);
          return false;
        }
        return true;
      });
    }
    // Conflict-event stack bonus on a FRESH application (Sylphid Blaze: a first
    // Burn of 3 lands as 4). The add_charges branch above covers stacking onto
    // an existing one. `charges` is final here: row override, RS clamp and the
    // duration seeding have all run.
    {
      const cur = Number(data.flags?.[FLAG_NS]?.charges);
      if (Number.isFinite(cur) && cur > 0) {
        const bonus = await conflictEventModifier(ctx, "statusCharges", template.name);
        if (bonus) {
          const cap = Number(data.flags[FLAG_NS].chargesMax);
          const next = Math.max(1, Number.isFinite(cap) && cap > 0 ? Math.min(cap, cur + bonus) : cur + bonus);
          log(`skill-effects.apply_ae: conflict event "${template.name}" on ${actor.name} — charges ${cur} → ${next}`);
          data.flags[FLAG_NS].charges = next;
          if (data.flags?.statuscounter?.visible === true) data.flags.statuscounter.value = next;
        }
      }
    }
    if (replaceTarget) {
      // Refresh in place (one write). `data` carries no `_id` (deleted above),
      // so the update merges the fresh template over the existing AE: name,
      // changes[] (arrays overwrite wholesale — see [[no-dotted-array-updates]]),
      // duration, statuses, and flags (directorAppliedBy / reactionConfig /
      // charges are full objects in `data` → overwrite the stale ones). Same
      // result as delete+create, but one CSB re-derive + one sheet repaint.
      // `update` MERGES flags, so a key deleted from `data` survives on the old
      // AE. A scene-long refresh over a timed copy (a Magic Mushroom Anomaly,
      // then the Anomaly spell) would otherwise keep the old counter and expire.
      if (sceneLong && replaceTarget.flags?.[FLAG_NS]?.charges != null) {
        data.flags[FLAG_NS]["-=charges"] = null;
      }
      // A Chain's repeat strike re-inflicting what an earlier strike just put
      // there writes nothing; it still counts as applied (status events).
      if (chainCoalescerFor(ctx) && refreshIsNoop(replaceTarget, data)) {
        log(`skill-effects.apply_ae: "${data.name}" on ${actor.name} already current (Chain strike) — refresh skipped`);
        applied.push({ actorUuid: actor.uuid, aeId: replaceTarget.id, name: data.name, refreshedInPlace: true, unchanged: true });
        continue;
      }
      try {
        await replaceTarget.update(data);
        applied.push({ actorUuid: actor.uuid, aeId: replaceTarget.id, name: data.name, refreshedInPlace: true });
        await clampVitalsToMax(actor, [replaceTarget]);
      } catch (e) {
        warn(`skill-effects.apply_ae: replace-in-place update failed on ${actor.name}`, e);
      }
    } else if (ctx._aeBatch) {
      // Lever B — defer the fresh create. The owning chain flushes one
      // createEmbeddedDocuments per actor (before any non-apply_ae step + at
      // chain end). `appliedEntry` is shared with the batch so flush backfills
      // its aeId. The conflict pre-flush above guarantees no committed dup was
      // missed, so reaching here means a genuine create.
      const appliedEntry = { actorUuid: actor.uuid, aeId: null, name: data.name, batched: true };
      let bucket = ctx._aeBatch.pending.get(actor.uuid);
      if (!bucket) { bucket = { actor, entries: [] }; ctx._aeBatch.pending.set(actor.uuid, bucket); }
      bucket.entries.push({ data, applied: appliedEntry });
      applied.push(appliedEntry);
    } else {
      try {
        const [created] = await actor.createEmbeddedDocuments("ActiveEffect", [data]);
        applied.push({ actorUuid: actor.uuid, aeId: created?.id ?? null, name: data.name });
        await clampVitalsToMax(actor, [created]);
      } catch (e) {
        warn(`skill-effects.apply_ae: createEmbeddedDocuments failed on ${actor.name}`, e);
      }
    }
  }
  // Reciprocal AE (declarative, director-supervised). A template may carry
  // flags[FLAG_NS].reciprocalAe = "<AE name>" to ALSO apply that AE to the
  // APPLIER (ctx.reactorActor) whenever this AE lands. Grappled → "Grappling"
  // on the grappler, which hosts the shared-space splash reaction (rule #1).
  // Runs INSIDE this supervised apply flow (stamped + snapshot/rewind-safe) —
  // deliberately NOT a global hook. Applied once via a self-targeted recursive
  // call with skip-dup; recursion-safe (the reciprocal carries no reciprocalAe
  // of its own + the _reciprocalApply guard). See [[project_grappled_advanced_debuff]].
  // Single-template mode only: in pool mode `sharedTemplate` is null and the
  // reciprocal is null-safely skipped.
  const reciprocalName = String(sharedTemplate?.flags?.[FLAG_NS]?.reciprocalAe ?? "").trim();
  if (reciprocalName && applied.length && !ctx._reciprocalApply && ctx.reactorActor) {
    try {
      await applyApplyAeEffect(
        {
          effect_label: `${row.effect_label}__reciprocal`,
          effect_kind: "apply_ae",
          ae_template_ref: reciprocalName,
          target_ref: "self",
          ae_duplicate_mode: "skip",
        },
        { ...ctx, _reciprocalApply: true },
      );
    } catch (e) { warn(`skill-effects.apply_ae: reciprocal "${reciprocalName}" apply failed`, e); }
  }
  // Emit `creature_status_applied` for each freshly-landed STATUS condition so
  // gear/equipment reactions ("when YOU apply a status …", Skull Orb) can chain
  // off it. Gated on the template carrying `statuses` (a real status condition,
  // not a plain non-status AE) and on NEW applications only (skip removals).
  // Subject = the bearer (matcher reads sourceActorUuid); cause = the applier
  // (so CAUSE_IS_SELF scopes "applied BY me"). Mirrors crisis-reactor's
  // queueStatusEvent; the settle loop dispatches observer-aware. Crisis is
  // emitted by crisis-reactor at its own create site — skip it here so the
  // ledger never carries a duplicate Crisis event.
  // Pool mode (ae_name_pool / _alt / ae_pool_tag) emits by the same rules, each
  // entry under the template drawn for that target.
  const announcesStatus = (t) => Array.isArray(t?.statuses) && t.statuses.length > 0 && (t.name ?? "Effect") !== "Crisis";
  const templateOfEntry = (i) => sharedTemplate ?? poolDraws.findLast((d) => d.at <= i)?.template ?? null;
  if (applied.some((_, i) => announcesStatus(templateOfEntry(i)))) {
    const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
    const director = ctx.director ?? bd?.getActiveDirector?.() ?? null;
    if (director?.ctx) {
      if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
      const causeActorUuid = ctx.appliedByActorUuid ?? ctx.reactorActor?.uuid ?? null;
      const causeTokenUuid = ctx.appliedByTokenUuid ?? ctx.reactorToken?.uuid ?? null;
      // A separate Chain re-applies its statuses strike by strike. Everyone
      // else's "a status landed" passives hear each creature's status ONCE per
      // action; the move's repeats reach only its own rows (chainOwnOnly). A
      // status from any other source is never held back.
      const chainCo = chainCoalescerOfAction(director);
      const fromMoveStrike = !!(ctx.payload?.chainRepeat || ctx.payload?.chainOwnOnly);
      for (const [i, a] of applied.entries()) {
        // `skipped` = drawn or named, but nothing was written (cannot be reapplied,
        // or this same event already counted): no status landed, so nobody hears it.
        if (!a || a.removed || a.skipped || !a.actorUuid) continue;
        const landed = templateOfEntry(i);
        if (!announcesStatus(landed)) continue;
        const statusName = landed.name ?? "Effect";
        const subjActor = await fromUuid(a.actorUuid).catch(() => null);
        if (!subjActor) continue;
        const subjTok = subjActor.getActiveTokens?.()?.[0]?.document ?? null;
        let chainScope = null;
        if (chainCo?.statuses) {
          const key = `${a.actorUuid}|${statusName}`;
          if (fromMoveStrike && chainCo.statuses.has(key)) chainScope = chainCo.owner ? { chainOwnOnly: chainCo.owner } : "drop";
          else chainCo.statuses.add(key);
        }
        if (chainScope === "drop") continue;
        director.ctx._postResolveTriggers.push({
          casterActor: subjActor,
          trigger: "creature_status_applied",
          payload: {
            ...(chainScope ?? {}),
            status: statusName,
            // The status AE's tags (STATUS_HAS_TAG_<X>) — lets a row key off a
            // FAMILY of statuses whose names differ (every Arcanum's merge AE
            // carries "arcanum-merge": Arcane Regeneration / Arcane Circle).
            statusTags: aeTagsOf(landed).map((t) => String(t).toLowerCase()),
            direction: "applied",
            sourceActorUuid: a.actorUuid, sourceTokenUuid: subjTok?.uuid ?? null,
            subjectActorUuid: a.actorUuid, subjectTokenUuid: subjTok?.uuid ?? null,
            causeActorUuid, causeTokenUuid,
            originLabel: statusName,
            // The skill whose row applied it (PERFORMED_SKILL) — lets a
            // reactor scope to "when YOUR Hinder lands" (Fell Resonance).
            sourceSkillName: ctx.skill?.name ?? null,
            // The action this status rode in on — reaction_max_scope "action"
            // keys on it ("once per action", Contagion). Null outside an action.
            damageInstance: (!ctx?.isPassive && director.state === "RESOLVE")
              ? (director.ctx?.actionResult?._instanceId ?? null) : null,
          },
        });
      }
    }
  }
  log(`skill-effects.apply_ae: row "${row.effect_label}" applied "${sharedTemplate?.name ?? row.ae_template_ref ?? "AE"}" to ${applied.length} actor(s)`);
  return { ok: true, kind: "apply_ae", applied };
}

// Every curated status name carrying `tag` on its `system.tags`, across the
// `activeEffectContainer` library Items (Debuff / Buff / …) — the same source
// resolveAeTemplate falls back to. Powers apply_ae's `ae_pool_tag`.
function collectTaggedAeNames(tag) {
  const want = String(tag ?? "").trim().toLowerCase();
  if (!want) return [];
  const names = new Set();
  for (const it of game.items ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    for (const eff of it.effects ?? []) {
      const raw = eff.system?.tags;
      const list = Array.isArray(raw) ? raw
        : (raw && typeof raw.has === "function" ? Array.from(raw) : []);
      if (list.some((t) => String(t).trim().toLowerCase() === want)) names.add(eff.name);
    }
  }
  return Array.from(names);
}

async function resolveAeTemplate(aeRef, ctx) {
  // 0. A code-built template riding the ctx (runtimeAeTemplates: { <name>: AE data }) — the twin of
  //    runtimeEffectTable for code that builds its rows at run time and whose AEs depend on a run-time
  //    choice (the Chanter's verse: "Menacing (Fire)", "Lively (Might)", one per key / attribute).
  const rt = ctx?.runtimeAeTemplates?.[aeRef];
  if (rt && typeof rt === "object") return foundry.utils.deepClone(rt);
  // 1. Full UUID with /ActiveEffect/?
  if (aeRef.includes("ActiveEffect.")) {
    try {
      const eff = await fromUuid(aeRef);
      if (eff) return eff.toObject();
    } catch {}
    // 1b. Dead link. An item copied between actors (stash → PC) keeps its effects'
    //     ids but its rows still point at the SOURCE copy; once that is gone, the
    //     skill's own effect with that id is the same template (Icarus Wing, 11-28).
    const deadId = aeRef.split("ActiveEffect.").pop();
    const own = ctx.skill?.effects?.get?.(deadId) ?? [...(ctx.skill?.effects ?? [])].find((e) => e?.id === deadId);
    if (own) return own.toObject();
  }
  // 2. Search skill's own effects by name / id (per-skill local templates,
  //    e.g. Reinforce's "Reinforced (Dazed)").
  const skillEffects = ctx.skill?.effects ?? [];
  for (const eff of skillEffects) {
    if (eff.name === aeRef || eff.id === aeRef) return eff.toObject();
  }
  // 3. Fallback: any `activeEffectContainer` Item in the world holding an
  //    effect by that name. This is how the canonical status library
  //    works — the GM curates "Debuff" / "Buff" / "Active Effects"
  //    container Items, and skills reference status AEs by bare name
  //    (`"Slow"`, `"Enraged"`, ...). Returns the FIRST match; logs a
  //    warning if multiple containers expose the same name so authors
  //    can disambiguate via UUID if it ever matters.
  const matches = [];
  for (const it of game.items ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    for (const eff of it.effects ?? []) {
      if (eff.name === aeRef) matches.push({ container: it.name, effect: eff });
    }
  }
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    warn(`skill-effects.resolveAeTemplate: "${aeRef}" matched ${matches.length} containers — using "${matches[0].container}". Use the full ActiveEffect UUID for explicit selection.`);
  }
  return matches[0].effect.toObject();
}

// Resolve the CANONICAL condition template (the charge/reactionConfig-bearing
// AE curated in an `activeEffectContainer` Item — "Debuff"/"Buff"/…) for a set
// of Foundry status ids. This is how the adoption path recovers a full BD
// condition from a bare CONFIG.statusEffects clone: e.g. an AEM-applied Bane
// carries only status `gX1fA3onNG7wsyap` and no charges, but the Debuff
// container's Bane carries `charges:3` + `lifetimeMode:target_turn_end` + its
// stat `changes`. Matches by status id (robust across name drift). Synchronous
// (reads already-loaded world Items) so it's safe to call inside a
// `preCreateActiveEffect` hook. Returns a plain AE object or null.
// `status_trade` pairs [status, buff] from the actor's live AEs; a gear carrier
// counts only while equipped (same rule as weapon-alias.js liveAliasChanges).
const STATUS_TRADE_GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
export function statusTradePairs(actor) {
  const out = [];
  const effs = actor?.appliedEffects ?? actor?.effects?.contents ?? [];
  for (const ae of effs) {
    if (!ae || ae.disabled) continue;
    const item = ae.parent?.documentName === "Item" ? ae.parent : null;
    const itype = String(item?.system?.props?.item_type ?? "").toLowerCase();
    if (STATUS_TRADE_GEAR.has(itype) && item?.system?.props?.isEquipped !== true) continue;
    for (const ch of ae.changes ?? []) {
      if (ch?.key !== "status_trade") continue;
      for (const p of String(ch.value ?? "").split(/[,\n]/)) {
        const [st, buff] = p.split(">").map((s) => s.trim());
        if (st && buff) out.push([st, buff]);
      }
    }
  }
  return out;
}

export function resolveCanonicalConditionTemplate(statuses) {
  const list = statuses
    ? (typeof statuses.has === "function" ? Array.from(statuses)
      : Array.isArray(statuses) ? statuses : [])
    : [];
  if (!list.length) return null;
  const want = new Set(list.map((s) => String(s)));
  for (const it of game.items ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    for (const eff of it.effects ?? []) {
      const est = eff.statuses;
      const ids = est ? (typeof est.has === "function" ? Array.from(est) : (Array.isArray(est) ? est : [])) : [];
      if (ids.some((s) => want.has(String(s)))) return eff.toObject();
    }
  }
  return null;
}

// ─── ONE counter: charges ───────────────────────────────────────────────
//
// An AE carries exactly ONE number — `flags[FLAG_NS].charges` — and
// `lifetimeMode` says WHEN it moves. There is no second counter: the old
// `directorAppliedBy.turnsRemaining` is gone. It existed in parallel with
// charges and the two disagreed about which was authoritative — the applier
// tick read turnsRemaining and ignored charges (Charmed's charges sat frozen at
// 3 forever), while the bearer ticks read charges and ignored turnsRemaining
// (Bleed's turnsRemaining sat frozen at 3). Whichever number a formula or badge
// happened to read, it was right half the time. See `AE_CHARGES_*`.
//
// Modes that are NOT turn-ticked return null (nothing to seed):
//   directorPermanent / round_end / on_activation / persistent_counter,
// plus `sceneLong` ("for the rest of the scene" — no counter; the scene-end
// sweep removes it, since the AE is transient via `directorAppliedBy`).
//
// A template that DECLARES its own charges already has its counter; we never
// overwrite it (returns null = "leave what's there"). Only a charge-less AE is
// seeded, from `explicitRounds` (template `duration.rounds`) or the 3-turn
// homebrew default. RS (resist) clamps a fresh seed >1 down to 1.
export function computeConditionCharges({ flagsNS = {}, explicitRounds, lifetimeMode = "", affinity = null, sceneLong = false, existingCharges = null } = {}) {
  if (sceneLong) return null;
  if (flagsNS.directorPermanent === true) return null;
  if (lifetimeMode === "round_end") return null;
  if (lifetimeMode === "on_activation") return null;
  if (lifetimeMode === "persistent_counter") return null;
  // Authored charges ARE the counter — never reseed over them.
  if (existingCharges != null) return null;
  const explicit = Number(explicitRounds);
  let n = Number.isFinite(explicit) && explicit > 0 ? explicit : 3;
  if (affinity === "RS" && n > 1) n = 1;
  return n;
}

// Which lifetimeModes are turn-ticked at all. Anything else keeps its charges
// until something consumes them or the scene-end sweep runs.
const UNTICKED_LIFETIME_MODES = new Set(["round_end", "on_activation", "persistent_counter"]);

// Decrement the single counter on one AE. Returns null when this AE is not
// turn-ticked, else `{ _id, ... }` update or `{ _id, __delete: true }`.
function chargeTickFor(eff) {
  const f = eff.flags?.[FLAG_NS] ?? {};
  if (f.directorPermanent === true) return null;
  const cur = f.charges;
  if (cur == null) return null;                    // no counter → never expires by turns
  const next = Number(cur) - 1;
  if (next <= 0) return { _id: eff.id, __delete: true };
  const upd = { _id: eff.id, [`flags.${FLAG_NS}.charges`]: next };
  // Keep an opted-in statuscounter badge in step with the counter.
  if (eff.flags?.statuscounter?.visible === true) upd["flags.statuscounter.value"] = next;
  return upd;
}

// Turn a canonical condition template into AE-creation data shaped exactly like
// what apply_ae produces: core Foundry duration cleared (BD owns the lifecycle
// via `directorAppliedBy`), `transfer:false`, and a `directorAppliedBy` stamp
// carrying the template's `lifetimeMode` (falling back to `target_turn_end` —
// bearer-keyed — since an adopted condition has no meaningful "applier" whose
// turns an applier-tied default mode would count). RS clamps charges>1 → 1 and
// the turn counter → 1; chargeless conditions stay chargeless (duration-clamped
// only). Used by the condition-adoption hook to reconstitute a bare
// non-BD-applied condition (AEM UI, etc.) into a proper BD condition that the
// existing turn/charge tickers can expire.
export function buildAdoptedConditionData(template, { affinity = null } = {}) {
  const data = foundry.utils.deepClone(template);
  delete data._id;
  if (data.duration) {
    data.duration.rounds = null; data.duration.turns = null; data.duration.seconds = null;
    data.duration.startRound = null; data.duration.startTurn = null;
  }
  data.transfer = false;
  data.flags = data.flags ?? {};
  const ns = data.flags[FLAG_NS] = data.flags[FLAG_NS] ?? {};
  const flagsNS = template.flags?.[FLAG_NS] ?? {};
  // Bearer-keyed default: a manually-applied condition has no applier, so the
  // applier-turn-start tick (default mode) would never fire. Fall back to
  // target_turn_end so it ticks on the victim's own turns.
  const lifetimeMode = String(flagsNS.lifetimeMode ?? "").trim().toLowerCase() || "target_turn_end";
  // RS: charge-governed conditions land with at most 1 charge.
  if (affinity === "RS" && Number(ns.charges) > 1) ns.charges = 1;
  // ONE counter: seed `charges` from the template's duration only when the
  // condition doesn't already declare its own.
  const seededCharges = computeConditionCharges({
    flagsNS, explicitRounds: template.duration?.rounds, lifetimeMode, affinity,
    existingCharges: ns.charges,
  });
  if (seededCharges != null) {
    ns.charges = seededCharges;
    if (data.flags?.statuscounter?.visible === true) data.flags.statuscounter.value = seededCharges;
  }
  ns.bdAdopted = true;   // recursion guard — the adoption hook skips AEs carrying this
  ns.directorAppliedBy = {
    skillUuid: null,
    reactorActorUuid: null,
    reactorTokenUuid: null,
    effectLabel: `adopted:${data.name ?? "condition"}`,
    appliedAtRound: game.combat?.round ?? 0,
    ...(lifetimeMode ? { lifetimeMode } : {}),
  };
  return data;
}

function findDuplicateAe(actor, template, scope = null) {
  if (!actor?.effects) return null;
  const targetName = template.name;
  // Scope.casterActorUuid restricts the match to AEs THIS caster
  // applied. Identified via the `directorAppliedBy.reactorActorUuid`
  // flag we stamp in applyApplyAeEffect. Other casters' AEs with the
  // same name are skipped — they coexist alongside the new one.
  const casterFilter = scope?.casterActorUuid ?? null;
  for (const eff of actor.effects) {
    if (eff.name !== targetName) continue;
    if (casterFilter != null) {
      const aeCaster = eff.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.reactorActorUuid ?? null;
      if (aeCaster !== casterFilter) continue;
    }
    return eff;
  }
  return null;
}

// `replace_family` matcher. An AE belongs to a "family" when it carries
// `flags.fabula-ultima-companion.aeFamily === <family>`. Unlike findDuplicateAe
// (name) / findSameStatusAe (status), this groups AEs that differ in name AND
// status but represent ONE mutually-exclusive effect — e.g. all five
// "Elemental Shroud (<element>)" AEs share `aeFamily: "elemental-shroud"`, so
// re-casting with a different element replaces the prior one ("only a single
// effect of its kind on a creature"). Returns ALL matches (in iteration order)
// so the caller can refresh the first in place and delete the rest.
// `casterFilter` (the per-caster variant) restricts to AEs this caster
// applied, same as findDuplicateAe's scope.
function findFamilyAes(actor, family, casterFilter = null) {
  const fam = String(family ?? "").trim();
  if (!actor?.effects || !fam) return [];
  const out = [];
  for (const eff of actor.effects) {
    const aeFamily = String(eff.flags?.["fabula-ultima-companion"]?.aeFamily ?? "").trim();
    if (aeFamily !== fam) continue;
    if (casterFilter != null) {
      const aeCaster = eff.flags?.["fabula-ultima-companion"]?.directorAppliedBy?.reactorActorUuid ?? null;
      if (aeCaster !== casterFilter) continue;
    }
    out.push(eff);
  }
  return out;
}

// `replace_same_status` matcher (Hinder). An existing enabled AE is "the same
// status" if it shares any of the template's canonical Foundry status ids OR
// has the same literal name. This distinguishes Weak from Slow even though the
// four basic debuffs share one parent world Item — mirrors the bespoke Hinder
// dedup in state-handlers.js.
function findSameStatusAe(actor, template) {
  if (!actor?.effects) return null;
  const canonical = new Set(
    (Array.isArray(template.statuses) ? template.statuses : []).map((s) => String(s).toLowerCase())
  );
  const wantName = String(template.name ?? "").toLowerCase();
  for (const eff of actor.effects) {
    if (eff.disabled) continue;
    const effStatuses = eff.statuses ? Array.from(eff.statuses).map((s) => String(s).toLowerCase()) : [];
    if (effStatuses.some((s) => canonical.has(s))) return eff;
    if (wantName && String(eff.name ?? "").toLowerCase() === wantName) return eff;
  }
  return null;
}

// ── check_buff (passive action-scoped Check bonus) ─────────────────────────
// Generic, reusable "+N to a named action's Check" knob. Any EQUIPPED gear can
// carry a linked passive _skill (skill_type "Passive", container = the gear id)
// whose effect_table holds one or more `check_buff` rows:
//   { effect_kind:"check_buff", check_buff_action:"study,attack", check_buff_amount:"2" }
// At an action's COMPUTE step the relevant handler calls this with the acting
// actor + the action_command being rolled; the returned `total` is folded into
// the Check's checkBonus and `parts` appended to checkBonusParts (card display).
// Read-time only (nothing is written), so it is reload-safe and stacks across
// every equipped source that matches the command. `check_buff_amount` may be a
// literal or a wielder-relative formula (CHAR_LEVEL, etc.).
export function sumEquippedCheckBuffs(actor, command, opts = {}) { return sumEquippedCheckBuffsImpl(actor, command, opts); }
// The check's TARGET side: an effect on the creature being checked that raises Checks made against it (Symbol of Truth:
// +2 to Checks that examine or locate its bearer). flags.fabula-ultima-companion.checksAgainst = { study: 2, ... }.
export function sumTargetCheckBuffs(actor, command) {
  const cmd = String(command ?? "").trim().toLowerCase(), out = { total: 0, parts: [] };
  for (const eff of actor?.effects ?? []) {
    if (!eff || eff.disabled) continue;
    const n = Number(eff.flags?.[FLAG_NS]?.checksAgainst?.[cmd]);
    if (Number.isFinite(n) && n) { out.total += n; out.parts.push({ source: eff.name, amount: n }); }
  }
  return out;
}
function sumEquippedCheckBuffsImpl(actor, command, { payload = null, round = null } = {}) {
  const cmd = String(command ?? "").trim().toLowerCase();
  const out = { total: 0, parts: [] };
  if (!actor?.items || !cmd) return out;
  // One row scanner, three carriers: an equipped gear's linked passive _skill,
  // the actor's OWN uncontained passive skill (Fell Resonance "+SL on Hinder
  // Checks"), and a live AE's reactionConfig.effect_table (Shadow Mask "+2 to
  // stealth"). `skill` scopes SL/formula resolution; `source` labels the part.
  const scanRows = (rows, skill, source) => {
    if (!rows || typeof rows !== "object") return;
    for (const row of Object.values(rows)) {
      if (!row || row.effect_kind !== "check_buff") continue;
      const actions = String(row.check_buff_action ?? "")
        .toLowerCase().split(/[,;|]+/).map((s) => s.trim()).filter(Boolean);
      // "any"/"*" = wildcard: a stat/action-agnostic bonus that applies to EVERY
      // check regardless of which action is queried (e.g. Cat Ears "+1 to any
      // check"). Otherwise the action token must match by string.
      const isWildcard = actions.includes("any") || actions.includes("*");
      if (!isWildcard && !actions.includes(cmd)) continue;
      const raw = String(row.check_buff_amount ?? row.check_buff_value ?? "0");
      let amt = 0;
      try {
        amt = isFormulaString(raw)
          ? (Number(evaluateFormula(raw, buildSkillResolver({ actor, payload, skill, round }), 0)) || 0)
          : (Number(raw) || 0);
      } catch { amt = Number(raw) || 0; }
      if (amt) {
        out.total += amt;
        out.parts.push({ source, amount: amt });
      }
    }
  };
  // CSB skills are ALSO `equippableItem`, so skill-vs-gear is decided by the
  // item template (the _Skill templates), never by item.type.
  const SKILL_TEMPLATES = new Set(["j0F5Msw5RZ8aIB3j", "FZmpKcQRP7hZQqbV"]);
  const isSkillDoc = (it) => SKILL_TEMPLATES.has(String(it?.system?.template ?? ""));
  const gearIds = new Set();
  for (const gear of actor.items) {
    if (gear.type !== "equippableItem") continue;
    if (!isSkillDoc(gear)) gearIds.add(gear.id);
    if (!gear.system?.props?.isEquipped) continue;
    const gearId = gear.id;
    // Resolve the gear's linked passive _skill(s) directly off actor.items
    // (container back-ref) rather than the derived item_skill_passive projection,
    // which can be half-baked on cold load (same race the picker hit).
    for (const sk of actor.items) {
      if (sk === gear) continue;
      if (String(sk.system?.container ?? "") !== gearId) continue;
      if (String(sk.system?.props?.skill_type ?? "") !== "Passive") continue;
      scanRows(sk.system?.props?.effect_table, sk, gear.name ?? "Equipment");
    }
  }
  // The actor's own passive skills that are NOT contained by gear (a class
  // skill). A gear-contained _skill was handled above, equip-gated.
  for (const sk of actor.items) {
    if (!isSkillDoc(sk)) continue;
    if (String(sk.system?.props?.skill_type ?? "") !== "Passive") continue;
    const cont = String(sk.system?.container ?? "");
    if (cont && gearIds.has(cont)) continue;
    scanRows(sk.system?.props?.effect_table, sk, sk.name ?? "Skill");
  }
  // Live Active Effects carrying a reactionConfig effect_table (spell buffs).
  for (const ae of actor.effects ?? []) {
    if (ae.disabled) continue;
    const rc = ae.flags?.["fabula-ultima-companion"]?.reactionConfig;
    if (!rc?.effect_table) continue;
    scanRows(rc.effect_table, null, ae.name ?? "Effect");
  }
  return out;
}

// ── equip_swap (Equipment action) ────────────────────────────────────────
// Commits the per-slot equipment selections the Equipment card collected onto
// the acting actor. Wraps the proven `applyEquipmentSwap` (equipment-swap.js)
// so behavior is byte-identical to the bespoke RESOLVE branch — this is just
// the declarative entry point. Selections are threaded onto ctx.actionResult
// by resolveAction (ar.equipmentSelections). Dynamic import avoids a static
// circular dependency with the action pipeline.
async function applyEquipSwapEffect(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "equip_swap", reason: "no-actor" };
  const selections = ctx.actionResult?.equipmentSelections ?? null;
  // Weapon-form transform rides on the SAME Equipment card (see equipment-swap
  // weaponFormsOf). Either / both may be present on a single Equipment action.
  const formSelections = ctx.actionResult?.weaponFormSelections ?? null;
  if (!selections && !formSelections) {
    log("skill-effects.equip_swap: no slot/form selections on action result — no-op");
    return { ok: true, kind: "equip_swap", reason: "no-selections", applied: [] };
  }
  try {
    const { applyEquipmentSwap, applyWeaponFormSelections } = await import("./equipment-swap.js");
    const applied = [];
    let gearChanged = false;
    if (selections) {
      // Armor swaps are RAW-forbidden mid-combat and only surfaced in a debug /
      // lean battle. Re-derive that gate here (authoritatively, from the running
      // director — never trusting the card) so a forged `armor` selection can't
      // swap armor in a real fight.
      const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
      const director = ctx.director ?? bd?.getActiveDirector?.() ?? null;
      const allowArmor = !!(
        director?.ctx?.payload?.options?.devMode ||
        director?.ctx?.payload?.context?.lean
      );
      const result = await applyEquipmentSwap(actor, selections, { allowArmor });
      if (!result?.skipped) {
        gearChanged = (result?.changes?.length ?? 0) > 0;
        applied.push(...(result?.changes ?? []));
      }
    }
    // Apply form AFTER the gear swap so the form lands on whatever weapon ends
    // up worn in the slot. A transform keeps the item (skills retained) and only
    // re-projects its stats via the snapshot overlay.
    let formChanged = false;
    if (formSelections) {
      const tx = await applyWeaponFormSelections(actor, formSelections);
      formChanged = tx.changed;
      for (const c of tx.changes ?? []) {
        applied.push({
          slot: c.slot === "off" ? "Off Hand" : "Main Hand",
          fromName: c.weaponName,
          toName: `${c.weaponName} · ${c.formLabel}`,
          icon: "🜂",
        });
      }
    }
    if (!applied.length) {
      log(`skill-effects.equip_swap: no changes for ${actor.name}`);
      return { ok: true, kind: "equip_swap", reason: "no-change", applied: [] };
    }
    log(`skill-effects.equip_swap: committed ${applied.length} change(s) for ${actor.name}`);
    // transformOnly = this action ONLY changed a weapon form (no gear swap), so
    // it can qualify for the free-1st-per-round economy gate (wired separately).
    return { ok: true, kind: "equip_swap", applied, transformOnly: formChanged && !gearChanged };
  } catch (e) {
    warn("skill-effects.equip_swap threw", e);
    return { ok: false, kind: "equip_swap", reason: "threw" };
  }
}

// ── hide_item (unequip + vanish until battle end) ──────────────────────────
// Encyclopedia RAW: "Unequip this weapon, it disappears from your inventory
// until the end of this scene." Generic primitive: unequips a gear from whatever
// slot holds it (reusing applyEquipmentSwap so isEquipped + item-AE state stay
// consistent) and flags it `hiddenUntilBattleEnd`, which makes partitionInventory
// (equipment-swap.js) drop it from BOTH the Equipment picker AND any re-equip
// attempt. The flag is cleared at battle end by battle-end-cleanup's restore pass,
// so the item reappears (unequipped) next scene.
//
// ⚠ It is NOT cleared by a gauntlet continuation. Battle-end's follow-up branch
// returns before the restore, and the battle-START sweep skips an in-place
// reinforce — so a sequel fight inherits whatever was taken. That is the point
// of the Imp's Strip skills: what it steals stays stolen until the fight is
// genuinely over.
//
// WHOSE item (first match wins):
//   row.target_ref → hide on EVERY resolved token's actor (the Imp's Strip
//                    skills aim it at `contest_lost_targets`)
//   else           → the reactor itself (Encyclopedia's self-hide)
//
// WHICH item (first match wins):
//   row.hide_item_id   → that embedded item id
//   row.hide_item_name → first item with that name
//   row.hide_item_slot → whatever that EQUIPMENT SLOT currently holds:
//                        armor | main | off | weapon (main, else off) |
//                        accessory1 | accessory2 | accessory (1, else 2)
//   else               → the gear that granted this skill (ctx.skill.container)
//
// The slot mode is the one that makes "strip their armour" authorable at all:
// the other three need to already know the item, which an attacker never does.
const HIDE_ITEM_SLOT_ALIASES = {
  armor: ["armor"], armour: ["armor"],
  main: ["main"], main_hand: ["main"], mainhand: ["main"],
  off: ["off"], off_hand: ["off"], offhand: ["off"],
  // "weapon" is the useful authoring unit for a disarm: take what they are
  // actually holding, main hand first, and fall through to a one-handed
  // off-hand rather than no-op'ing on a left-handed loadout.
  weapon: ["main", "off"],
  accessory1: ["accessory1"], accessory2: ["accessory2"],
  accessory: ["accessory1", "accessory2"],
  // Breach's "destroy one shield": the hands, off first, but ONLY an item typed
  // shield — a main-hand sword must never be taken for want of a shield.
  shield: ["off", "main"],
};
const HIDE_ITEM_SLOT_TYPE = { shield: "shield" };

function resolveHideItemBySlot(actor, slotRaw, slots) {
  const alias = String(slotRaw ?? "").trim().toLowerCase();
  const keys = HIDE_ITEM_SLOT_ALIASES[alias];
  if (!keys) return null;
  const wantType = HIDE_ITEM_SLOT_TYPE[alias] ?? null;
  for (const key of keys) {
    const slot = slots.find((s) => s.key === key);
    const id = slot?.currentItemId ?? null;
    if (id) {
      const item = actor.items?.get?.(id) ?? null;
      if (!item) continue;
      if (wantType && String(item.system?.props?.item_type ?? "").trim().toLowerCase() !== wantType) continue;
      return item;
    }
  }
  return null;
}

// Hide ONE item on ONE actor. Returns an `applied` entry or null.
async function hideItemOnActor(row, ctx, actor) {
  if (!actor) return { ok: false, reason: "no-actor" };

  const { applyEquipmentSwap, gatherEquipmentSlots } = await import("./equipment-swap.js");
  // includeArmor: armor is omitted from the slot list by default (RAW forbids
  // mid-combat armor swaps, so the Equipment card never offers it). A hide is
  // not a swap — it is gear being taken off you — so the armor slot has to be
  // visible here or `hide_item_slot: "armor"` could never resolve anything.
  const slots = gatherEquipmentSlots(actor, { includeArmor: true }).slots ?? [];

  let item = null;
  const explicitId = String(row.hide_item_id ?? "").trim();
  const explicitName = String(row.hide_item_name ?? "").trim().toLowerCase();
  const slotRaw = String(row.hide_item_slot ?? "").trim();
  if (explicitId) item = actor.items?.get?.(explicitId) ?? null;
  if (!item && explicitName) {
    item = actor.items?.find?.((i) => String(i.name ?? "").trim().toLowerCase() === explicitName) ?? null;
  }
  if (!item && slotRaw) item = resolveHideItemBySlot(actor, slotRaw, slots);
  if (!item && !slotRaw) {
    const containerId = String(ctx.skill?.system?.container ?? "").trim();
    if (containerId) item = actor.items?.get?.(containerId) ?? null;
  }
  if (!item) {
    // A slot-addressed hide that finds nothing is a NORMAL outcome — the target
    // was already stripped, or fights bare-handed. Log it, don't warn.
    if (slotRaw) log(`skill-effects.hide_item: ${actor.name} has nothing in slot "${slotRaw}" — nothing to take`);
    else warn(`skill-effects.hide_item: no item to hide on ${actor.name}`);
    return { ok: false, reason: "no-item" };
  }

  // `hide_item_restore`: the reverse — give a hidden item back NOW instead of at
  // battle end (it returns unequipped, like the battle-end restore). The Cross:
  // locked away while its Crucified creature lives, back once that creature dies.
  if (row.hide_item_restore === true || String(row.hide_item_restore ?? "").trim().toLowerCase() === "true") {
    if (!item.flags?.["fabula-ultima-companion"]?.hiddenUntilBattleEnd) {
      log(`skill-effects.hide_item: "${item.name}" on ${actor.name} is not hidden — nothing to restore`);
      return { ok: true, reason: "not-hidden", entry: null };
    }
    try {
      await item.update({ "flags.fabula-ultima-companion.-=hiddenUntilBattleEnd": null });
    } catch (e) {
      warn("skill-effects.hide_item: restore update threw", e);
      return { ok: false, reason: "update-threw" };
    }
    log(`skill-effects.hide_item: ${actor.name} — "${item.name}" restored to the inventory`);
    return { ok: true, entry: { actor: actor.uuid, itemId: item.id, itemName: item.name, restored: true } };
  }
  // Idempotent: if already hidden, do nothing. Re-running would be a no-op at
  // best — but worse, the partitionInventory hidden-filter (step 1 below) would
  // no longer see the item, so applyEquipmentSwap couldn't find it to empty its
  // slot. Bail before that can desync the equip slot from isEquipped.
  if (item.flags?.["fabula-ultima-companion"]?.hiddenUntilBattleEnd) {
    log(`skill-effects.hide_item: "${item.name}" already hidden on ${actor.name} — no-op`);
    return { ok: true, reason: "already-hidden", entry: null };
  }

  // 1) Unequip from whichever slot wears it — reuse applyEquipmentSwap so the
  //    actor's slot props, isEquipped, and item-resident AEs all stay coherent
  //    (empties that hand → "Unarmed", leaving the other slots untouched).
  //    allowArmor mirrors includeArmor above: without it applyEquipmentSwap
  //    silently DROPS an armor selection, and the armour's own AEs — the DEF it
  //    grants — would stay live on an actor who is no longer wearing it.
  let fromSlot = null; // the slot it was worn in, kept for hide_item_reequip below
  try {
    const sel = {};
    let wasWorn = false;
    for (const s of slots) {
      sel[s.key] = s.currentItemId ?? null;
      if (s.currentItemId === item.id) { sel[s.key] = null; wasWorn = true; fromSlot = fromSlot ?? s.key; }
    }
    if (wasWorn) await applyEquipmentSwap(actor, sel, { allowArmor: true });
  } catch (e) { warn("skill-effects.hide_item: unequip via applyEquipmentSwap threw", e); }

  // 2) Flag hidden + force isEquipped false. The flag drops it out of
  //    partitionInventory until battle-end cleanup restores it.
  //    `hide_item_until: "action"` = unequip only: the item is kept out of the NEXT free
  //    action's Equipment card, then FREE_ACTION_WINDOW gives it back (Rocket Punch).
  const untilAction = String(row.hide_item_until ?? "").trim().toLowerCase() === "action";
  // `hide_item_reequip` (2026-12-13, Imp Strip Weapon / Strip Armor): the battle-end
  // restore puts the item back ON, in the slot it was taken from (if that slot is
  // still empty), instead of returning it to the bag. Opt-in per row: Encyclopedia,
  // Breach, The Cross and Rocket Punch keep returning it unequipped.
  const reequip = row.hide_item_reequip === true || String(row.hide_item_reequip ?? "").trim().toLowerCase() === "true";
  try {
    await item.update({
      "system.props.isEquipped": false,
      "flags.fabula-ultima-companion.hiddenUntilBattleEnd": untilAction ? "action" : true,
      ...(reequip && fromSlot ? { "flags.fabula-ultima-companion.hiddenFromSlot": fromSlot } : {}),
    });
  } catch (e) {
    warn("skill-effects.hide_item: flag update threw", e);
    return { ok: false, reason: "update-threw" };
  }

  log(`skill-effects.hide_item: ${actor.name} — "${item.name}" unequipped + hidden until ${untilAction ? "its free action is over" : "battle end"}`);
  return { ok: true, entry: { actor: actor.uuid, itemId: item.id, itemName: item.name } };
}

async function applyHideItemEffect(row, ctx) {
  // Subjects. De-duplicated by actor, unlike save_check's per-slot multiplicity:
  // hiding the same item twice is a no-op by construction, so slot count carries
  // no meaning here.
  const targetRef = String(row.target_ref ?? "").trim();
  let actors = [];
  if (targetRef) {
    try {
      const tr = await resolveTargetRef(targetRef, ctx);
      const seen = new Set();
      for (const tok of (tr.ok && Array.isArray(tr.tokens) ? tr.tokens : [])) {
        const a = tok.actor;
        if (!a || seen.has(a.uuid)) continue;
        seen.add(a.uuid);
        actors.push(a);
      }
    } catch (e) { warn(`skill-effects.hide_item: target_ref "${targetRef}" resolve threw`, e); }
    if (!actors.length) {
      log(`skill-effects.hide_item: target_ref "${targetRef}" resolved to nobody`);
      return { ok: true, kind: "hide_item", applied: [], reason: "no-targets" };
    }
  } else {
    const self = ctx.reactorActor;
    if (!self) return { ok: false, kind: "hide_item", reason: "no-actor" };
    actors = [self];
  }

  const applied = [];
  let anyOk = false;
  for (const actor of actors) {
    const res = await hideItemOnActor(row, ctx, actor);
    if (res.ok) anyOk = true;
    if (res.entry) applied.push(res.entry);
  }
  // ok reflects "the effect ran", not "it found something" — a strip that lands
  // on an already-bare target must not abort the rest of the chain.
  return { ok: true, kind: "hide_item", applied, reason: anyOk ? undefined : "nothing-hidden" };
}

// consume_item — spend ONE unit of a carried consumable. The permanent twin of
// hide_item: where hide_item vanishes an item until battle end, this uses it up.
//
// Delegates the actual spend to item-resource.consumeOne, the same routine the
// normal "drink a potion" flow uses, so the three rules stay in one place:
// isUnique is never consumed, qty > 1 decrements, qty <= 1 deletes the item.
//
// Item resolution mirrors hide_item (explicit id → explicit name → the firing
// skill's container). ⚠ An AE-CARRIED reaction has no firing skill —
// resolveDamageReactions runs its follow-ups with `skill: null` — so those rows
// must carry consume_item_name. Life Charm is the canonical use: a trinket that
// saves you from a killing blow and is spent doing it.
async function applyConsumeItemEffect(row, ctx) {
  const actor = ctx.reactorActor;
  if (!actor) return { ok: false, kind: "consume_item", reason: "no-actor" };

  let item = null;
  const explicitId = String(row.consume_item_id ?? "").trim();
  const explicitName = String(row.consume_item_name ?? "").trim().toLowerCase();
  if (explicitId) item = actor.items?.get?.(explicitId) ?? null;
  if (!item && explicitName) {
    item = actor.items?.find?.((i) => String(i.name ?? "").trim().toLowerCase() === explicitName) ?? null;
  }
  if (!item) {
    const containerId = String(ctx.skill?.system?.container ?? "").trim();
    if (containerId) item = actor.items?.get?.(containerId) ?? null;
  }
  if (!item) {
    warn(`skill-effects.consume_item: no item to consume on ${actor.name}`);
    return { ok: false, kind: "consume_item", reason: "no-item" };
  }

  try {
    const { consumeOne } = await import("./item-resource.js");
    const res = await consumeOne(actor, item);
    if (!res?.ok) {
      warn(`skill-effects.consume_item: consumeOne refused "${item.name}" on ${actor.name} (${res?.reason})`);
      return { ok: false, kind: "consume_item", reason: res?.reason ?? "consume-failed" };
    }
    log(`skill-effects.consume_item: ${actor.name} spent "${item.name}"`
      + (res.skipped ? ` (${res.reason})` : ` — ${res.before} → ${res.after}${res.deleted ? " (removed)" : ""}`));
    return {
      ok: true, kind: "consume_item",
      applied: [{ actor: actor.uuid, itemId: item.id, itemName: item.name,
        before: res.before ?? null, after: res.after ?? null, deleted: !!res.deleted, skipped: !!res.skipped }],
    };
  } catch (e) {
    warn("skill-effects.consume_item: threw", e);
    return { ok: false, kind: "consume_item", reason: "threw" };
  }
}

// Gear unequipped with `hide_item_until: "action"` (Rocket Punch) comes back to the
// inventory, unequipped, once the free action it paid for is over. The battle start / end
// restore below is the safety net.
export async function restoreActionHiddenItems(actor) {
  const NS = "fabula-ultima-companion";
  const upd = Array.from(actor?.items ?? [])
    .filter((i) => i?.flags?.[NS]?.hiddenUntilBattleEnd === "action")
    .map((i) => ({ _id: i.id, [`flags.${NS}.hiddenUntilBattleEnd`]: false }));
  if (!upd.length) return 0;
  await actor.updateEmbeddedDocuments("Item", upd);
  log(`skill-effects.restoreActionHiddenItems: ${actor.name} — ${upd.length} item(s) back in the inventory`);
  return upd.length;
}

// A battle dropped for a save load: hidden items are simply back in the bag. No slot is
// touched and nothing is re-equipped (restoreHiddenItems does): the load sets those.
export async function unhideItems(actor) {
  const NS = "fabula-ultima-companion";
  const upd = Array.from(actor?.items ?? [])
    .filter((i) => i?.flags?.[NS]?.hiddenUntilBattleEnd)
    .map((i) => ({ _id: i.id, [`flags.${NS}.hiddenUntilBattleEnd`]: false, [`flags.${NS}.hiddenFromSlot`]: null }));
  if (upd.length) await actor.updateEmbeddedDocuments("Item", upd);
  return upd.length;
}

// Counterpart to hide_item: bring back every item flagged `hiddenUntilBattleEnd`
// on an actor. Called at battle START (PREP — robust, runs for every new fight)
// and battle END (best-effort cleanup). Idempotent.
//
// Beyond clearing the flag it also NULLS any equip-slot prop that still NAMES a
// restored item. A hidden item can't be worn, so such a reference is stale (e.g.
// from a hide that desynced) — leaving it would let a later reconcileEquip
// silently RE-EQUIP the just-returned item. The item returns UNEQUIPPED, unless
// its hide recorded `hiddenFromSlot` (hide_item_reequip): then, once the flag is
// cleared, it goes back on in that slot through a full-loadout applyEquipmentSwap,
// only if the slot is still empty (anything the player put on since stays put).
export async function restoreHiddenItems(actor) {
  const NS = "fabula-ultima-companion";
  const hidden = Array.from(actor?.items ?? []).filter(
    (i) => i?.flags?.[NS]?.hiddenUntilBattleEnd,
  );
  if (!hidden.length) return 0;

  // Which slots still point at a hidden item — resolved by slot item id
  // (shared/equipped-gear.js), hidden items included in the pools on purpose.
  const hiddenIds = new Set(hidden.map((i) => i.id));
  const worn = resolveWornSlots(actor, { includeHidden: true });
  const inSlot = (slot) => !!worn[slot] && hiddenIds.has(worn[slot].id);
  const actorUpd = {};
  for (const slot of ["main", "off", "acc1", "acc2"]) {
    if (inSlot(slot)) actorUpd[`flags.${NS}.equipSlots.${slot}`] = null;
  }
  if (inSlot("main")) {
    Object.assign(actorUpd, {
      "system.props.main_hand": "", "system.props.main_attrib_1": "DEX",
      "system.props.main_attrib_2": "DEX", "system.props.weapon1_base_mod": 0,
      "system.props.weapon1_base_damage": 0, "system.props.weapon1_damagetype": "-",
      "system.props.main_details": "",
    });
  }
  if (inSlot("off")) {
    Object.assign(actorUpd, {
      "system.props.off_hand": "", "system.props.off_attrib_1": "DEX",
      "system.props.off_attrib_2": "DEX", "system.props.off_base_mod_1": 0,
      "system.props.off_base_mod_2": 0, "system.props.weapon2_damagetype": "-",
      "system.props.off_details": "",
    });
  }
  if (inSlot("acc1")) {
    Object.assign(actorUpd, { "system.props.accessory_name": "", "system.props.accessory_details": "" });
  }
  if (inSlot("acc2")) {
    Object.assign(actorUpd, { "system.props.accessory2_name": "", "system.props.accessory2_details": "" });
  }

  const itemUpd = hidden.map((i) => ({ _id: i.id, [`flags.${NS}.hiddenUntilBattleEnd`]: false }));
  try {
    await actor.updateEmbeddedDocuments("Item", itemUpd);
    if (Object.keys(actorUpd).length) await actor.update(actorUpd);
  } catch (e) {
    warn(`skill-effects.restoreHiddenItems: failed for ${actor?.name}`, e);
    return 0;
  }
  log(`skill-effects.restoreHiddenItems: ${actor.name} — restored ${hidden.length} (${hidden.map((i) => i.name).join(", ")})`);
  await reequipRestoredItems(actor, hidden);
  return hidden.length;
}

// Put restored items with a recorded `hiddenFromSlot` back on. Runs after the
// hidden flag is cleared (partitionInventory would hide them from the swap
// otherwise). Best-effort: a refused swap leaves the item in the bag, as before.
async function reequipRestoredItems(actor, restored) {
  const NS = "fabula-ultima-companion";
  const wants = restored
    .map((i) => ({ id: i.id, name: i.name, slot: String(i.flags?.[NS]?.hiddenFromSlot ?? "").trim() }))
    .filter((w) => w.slot);
  if (!wants.length) return 0;
  let done = 0;
  try {
    const { applyEquipmentSwap, gatherEquipmentSlots } = await import("./equipment-swap.js");
    const slots = gatherEquipmentSlots(actor, { includeArmor: true }).slots ?? [];
    const sel = {};
    for (const s of slots) sel[s.key] = s.currentItemId ?? null;
    const back = [];
    for (const w of wants) {
      if (!(w.slot in sel) || sel[w.slot]) { log(`skill-effects.restoreHiddenItems: ${actor.name} — "${w.name}" stays in the bag (${w.slot} is taken)`); continue; }
      if (!actor.items?.get?.(w.id)) continue;
      sel[w.slot] = w.id;
      back.push(w);
    }
    if (back.length) {
      await applyEquipmentSwap(actor, sel, { allowArmor: true });
      done = back.length;
      log(`skill-effects.restoreHiddenItems: ${actor.name} — re-equipped ${back.map((w) => `${w.name} (${w.slot})`).join(", ")}`);
    }
  } catch (e) { warn(`skill-effects.restoreHiddenItems: re-equip failed for ${actor?.name}`, e); }
  try {
    await actor.updateEmbeddedDocuments("Item", wants.filter((w) => actor.items?.get?.(w.id)).map((w) => ({ _id: w.id, [`flags.${NS}.-=hiddenFromSlot`]: null })));
  } catch (e) { warn("skill-effects.restoreHiddenItems: hiddenFromSlot clear threw", e); }
  return done;
}

// ── encyclopedia_record (Study action) ────────────────────────────────────
// Records the Study Open-Check result on the studied creature's Monster
// Encyclopedia page (party-wide best result; lower rolls don't downgrade).
// Wraps the existing `encApi.recordResult`. Per RAW Core p.74 a Fumble yields
// no information — skip the record. Reads the studied target + roll from
// ctx.actionResult. Presentation (token VFX, opening the sheet) stays in the
// Study RESOLVE wrapper — this effect_kind is the data write only.
async function applyEncyclopediaRecordEffect(row, ctx) {
  const ar = ctx.actionResult;
  const encApi = globalThis.FUCompanion?.api?.encyclopedia;
  if (!encApi?.recordResult) {
    warn("skill-effects.encyclopedia_record: encyclopedia.recordResult unavailable");
    return { ok: false, kind: "encyclopedia_record", reason: "no-api" };
  }
  if (ar?.roll?.isFumble) {
    log("skill-effects.encyclopedia_record: fumble — no information gained (RAW)");
    return { ok: true, kind: "encyclopedia_record", reason: "fumble", recordedUuid: null };
  }
  const candidates = [ar?.target?.worldActorUuid, ar?.target?.actorUuid].filter(Boolean);
  for (const uuid of candidates) {
    try {
      const result = await encApi.recordResult({
        actorUuid: uuid,
        total: ar?.roll?.total ?? 0,
        studierActorId: ar?.attacker?.actorId ?? null,
        isCrit: !!ar?.roll?.isCrit,
        isFumble: !!ar?.roll?.isFumble,
      });
      log(`skill-effects.encyclopedia_record: ${ar?.target?.name ?? uuid} — changed=${!!result?.changed}`);
      return { ok: true, kind: "encyclopedia_record", recordedUuid: uuid, changed: !!result?.changed,
               previousBest: result?.previousBest ?? null, newBest: result?.newBest ?? null };
    } catch (e) {
      warn("skill-effects.encyclopedia_record: recordResult threw on", uuid, e);
    }
  }
  return { ok: false, kind: "encyclopedia_record", reason: "no-record" };
}

// ── consume_charge ──────────────────────────────────────────────────────

// ── UNIFIED consume_charge ─────────────────────────────────────────────────
function describeConsumeCharge(row) {
  return {
    chargeKey: String(row.charge_key ?? "").trim(),
    count: Math.max(1, Math.floor(Number(row.count ?? 1) || 1)),
    targetRef: row.target_ref ?? null,
  };
}

function consumeChargeRun(row, ctx) {
  const d = describeConsumeCharge(row);
  if (ctx?.mode === "preview") {
    return { type: "cost", resource: `charge:${d.chargeKey}`, amount: d.count,
      valence: "neutral", source: row.effect_label, targetRef: row.target_ref ?? "self" };
  }
  return consumeChargeApply(row, ctx, d);
}

async function consumeChargeApply(row, ctx, { chargeKey, count, targetRef }) {
  if (!chargeKey) {
    warn(`skill-effects.consume_charge: missing charge_key on "${row.effect_label}"`);
    return { ok: false, kind: "consume_charge", reason: "no-charge-key" };
  }
  const onEmpty = String(row.on_empty ?? "abort").trim().toLowerCase();

  const targetResult = await resolveTargetRef(targetRef, ctx);
  if (!targetResult.ok) return { ok: false, kind: "consume_charge", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  const tokens = targetResult.tokens;
  if (!tokens.length) return { ok: false, kind: "consume_charge", reason: "no-targets" };

  const applied = [];
  let anyFailed = false;
  for (const token of tokens) {
    const actor = token.actor;
    if (!actor) continue;
    const r = await findAndConsume(actor, chargeKey, { count });
    if (r.ok) applied.push({ actorUuid: actor.uuid, consumed: r.consumed, remaining: r.remaining, deleted: r.deleted });
    else anyFailed = true;
  }

  if (anyFailed && onEmpty === "abort") {
    log(`skill-effects.consume_charge: "${chargeKey}" empty/missing; aborting chain (on_empty=abort)`);
    return { ok: true, kind: "consume_charge", applied, abort: true, reason: "empty" };
  }
  // on_empty=skip: silently no-op the failures; chain continues.
  return { ok: true, kind: "consume_charge", applied };
}

// ── substitute_cost ─────────────────────────────────────────────────────
//
// Generalizes Vismagus-style "spend X instead of Y" cost-substitution.
// Fires from a reaction on `caster_short_on_mp` (or any future trigger
// thread that hands us a cost map). The effect MUTATES
// `ctx.payload.costMap` in-place — the calling cost gate re-reads it
// after the reaction returns.
//
// Row fields:
//   from_resource    "mp" | "hp" | "ip" | "zenit" | ... — the resource
//                    the caster can't afford
//   to_resource      "hp" | "mp" | "ip" | ... — the substitute
//   multiplier       Number — to_amount = from_amount * multiplier.
//                    Default 2 (RAW Vismagus: 2× HP for missing MP).
//   min_remaining    Number — minimum the caster must retain in the
//                    target resource AFTER substitution. Default 1
//                    (Vismagus: "cannot reduce yourself to 0 HP").
//   suppress_self_grant
//                    Optional. When true, also stamps a flag on the
//                    payload so RESOLVE suppresses any grant TO the
//                    substituting resource on the caster (Vismagus
//                    RAW: "if the spell would heal you, you recover
//                    no HP"). Renamed from the legacy `vismagusHpPaid`
//                    AR flag; we set BOTH for back-compat.
// "0" / 0 set on purpose — blank / null / undefined is NOT a waive (defaults to 2).
function isExplicitZeroMultiplier(v) {
  if (v === undefined || v === null) return false;
  const s = String(v).trim();
  return s !== "" && Number(s) === 0;
}

async function applySubstituteCostEffect(row, ctx) {
  const fromRes = String(row.from_resource ?? "mp").trim().toLowerCase();
  const toRes   = String(row.to_resource   ?? "hp").trim().toLowerCase();
  // An EXPLICIT multiplier of 0 = WAIVE the from-resource (Phantasmal Recycling:
  // "shatter one of your Phantasms instead" — the price is paid by a later row,
  // not in another resource). Blank still defaults to 2 (RAW Vismagus). A waive
  // writes nothing to `toRes`, skips the affordability check (it exists for the
  // moment the caster has 0 of everything) and suppresses no self-grant.
  const isWaive = isExplicitZeroMultiplier(row.multiplier);
  const multiplier   = Number(row.multiplier ?? 2) || 2;
  const minRemaining = Number(row.min_remaining ?? 1) || 1;
  const suppressSelf = !isWaive && (row.suppress_self_grant === true || fromRes === "mp"); // RAW Vismagus default

  const costMap = ctx.payload?.costMap;
  if (!costMap) {
    warn(`substitute_cost: no costMap on payload for row "${row.effect_label}"`);
    return { ok: false, kind: "substitute_cost", reason: "no-cost-map" };
  }

  // Read the current required amount of `fromRes` from the cost map.
  const readMap = (k) => Number(
    (costMap.get ? costMap.get(k) : costMap[k]) ?? 0
  ) || 0;
  const writeMap = (k, v) => {
    if (costMap.set) costMap.set(k, v);
    else costMap[k] = v;
  };
  const deleteMap = (k) => {
    if (costMap.delete) costMap.delete(k);
    else delete costMap[k];
  };

  const fromAmount = readMap(fromRes);
  if (fromAmount <= 0) {
    return { ok: false, kind: "substitute_cost", reason: "from-not-required" };
  }

  if (isWaive) {
    deleteMap(fromRes);
    ctx.payload.costWaivedBy = String(ctx.skill?.name ?? row.effect_label ?? "").trim() || "cost waived";
    log(`substitute_cost: WAIVED ${fromAmount} ${fromRes} (caster=${ctx.reactorActor?.name ?? "?"})`);
    return { ok: true, kind: "substitute_cost", fromResource: fromRes, toResource: null,
      fromAmount, toAmount: 0, waived: true, suppressSelfGrantOf: null };
  }

  // Affordability check on the TARGET resource: caster must have enough
  // to pay AND still retain `minRemaining` after the substitution.
  const actor = ctx.reactorActor;
  const propKey = ({ hp: "current_hp", mp: "current_mp", ip: "current_ip" })[toRes] ?? `current_${toRes}`;
  const curTo = Number(actor?.system?.props?.[propKey] ?? 0) || 0;
  const newToCost = fromAmount * multiplier;
  if (curTo - newToCost < minRemaining) {
    log(`substitute_cost: ${actor?.name ?? "?"} cur ${toRes}=${curTo}, needs ${newToCost}, min_remaining=${minRemaining} → reject`);
    return {
      ok: false, kind: "substitute_cost", reason: "not-enough-target-resource",
      curTo, needed: newToCost, minRemaining,
    };
  }

  // Rewrite the cost map: remove `fromRes`, add `toRes`.
  deleteMap(fromRes);
  writeMap(toRes, readMap(toRes) + newToCost);
  if (suppressSelf) {
    ctx.payload.suppressSelfGrantOf = toRes;
    // Back-compat: legacy RESOLVE grant handler reads `vismagusHpPaid`.
    if (toRes === "hp") ctx.payload.vismagusHpPaid = true;
  }
  log(`substitute_cost: rewrote ${fromAmount} ${fromRes} → ${newToCost} ${toRes} (caster=${actor?.name ?? "?"})`);
  return {
    ok: true, kind: "substitute_cost",
    fromResource: fromRes, toResource: toRes,
    fromAmount, toAmount: newToCost,
    suppressSelfGrantOf: suppressSelf ? toRes : null,
  };
}

// ── shared helpers for ref-list–style effect_kinds ──────────────────────

// Parse a comma- or newline-separated list of effect_table labels (used
// by `chain.chain_steps` and `open_action_menu.menu_option_refs`).
// Returns the trimmed labels in declaration order, blanks dropped.
function parseEffectRefList(raw) {
  return String(raw ?? "")
    .split(/[,\n]+/g)
    .map((s) => s.trim())
    .filter(Boolean);
}

// ── open_action_menu ────────────────────────────────────────────────────
//
// Pause the effect chain, show a picker overlay listing the row's
// options, then run the SELECTED option's effect against the same ctx
// and resume. Two equivalent author forms:
//
// 1) Refs form (CSB-friendly): `menu_option_refs` is a comma-separated
//    list of effect_label values; each referenced row uses its own
//    `effect_kind` + params, and provides `menu_label` (+ optional
//    `menu_description`) for the picker display. Mirrors `chain_steps`.
//
//      {
//        effect_label:     "reinforce_pick",
//        effect_kind:      "open_action_menu",
//        menu_title:       "Reinforce: pick one",
//        menu_option_refs: "reinforce_dazed, reinforce_shaken, ..."
//      }
//      // ↑ each ref is a normal effect_table row with `menu_label` set.
//
// 2) Inline form (JSON-spec friendly): `menu_options` is an array of
//    self-contained option objects, each with its own `effect_kind` +
//    params + `label`/`description`. No separate rows needed.
//
//      {
//        effect_label:  "reinforce_pick",
//        effect_kind:   "open_action_menu",
//        menu_title:    "...",
//        menu_options: [
//          { label: "Dazed", effect_kind: "apply_ae", ... },
//          ...
//        ]
//      }
//
// Both forms produce identical runtime behavior. When both are present
// on the same row, refs win (CSB sheet's view of the data is the
// authoritative one).
//
// On cancel (Escape / Cancel button) the chain aborts with abort:true
// so callers can decide whether to short-circuit downstream effects.
// The host action card stays up; only the chain stops.
//
// Passive paths (`ctx.isPassive === true`) auto-pick the first option
// — passives must never prompt mid-resolution.

// Build the menu's option list (refs preferred, inline fallback). Returns
// { options: [{label, description}], optionRows: [sourceRow] } — parallel
// arrays. Shared by the live dispatch (applyOpenActionMenuEffect) and the
// apply-click preview (previewReactionMenu) so both see the identical menu.
//
// Option display TEXT lives on the menu row (the open_action_menu row), NOT on
// the option rows: `menu_option_labels` + `menu_option_descriptions` are
// `|`-separated lists positionally paired with the comma-separated
// `menu_option_refs`. The option rows then carry only their mechanical data.
// Back-compat: if the menu row doesn't supply a label/description for an option,
// fall back to that option row's legacy `menu_label` / `menu_description`
// (so skills authored under the old per-option shape still render correctly).
// Interpolate ${...} placeholders in author-facing menu text against the LIVE
// reaction context, so a menu can show real values instead of static prose.
// ${TOKEN} resolves a STRING var first (die-attribute names the payload carries —
// formulas are numeric so a name like "DEX" can't come through the evaluator),
// else evaluates TOKEN as a numeric skill-formula (CHECK_DIE_A, CHECK_DIE_B,
// AE_CHARGES_LUCKY_NUMBER, …). On an unknown token / eval failure the placeholder
// is left intact (visible tell, not a silent 0). No-op on text without "${" — so
// every existing static menu is unaffected. First user: Lucky Seven's die picker
// ("First die (DEX): 3 → 7"). The resolver is cached on ctx across calls.
export function interpolateMenuText(str, ctx) {
  const s = str == null ? "" : String(str);
  if (!s.includes("${")) return s;
  const p = ctx?.payload ?? {};
  const strVars = {
    CHECK_DIE_A_ATTR: p.rollDieAAttr ?? "",
    CHECK_DIE_B_ATTR: p.rollDieBAttr ?? "",
  };
  return s.replace(/\$\{([^}]+)\}/g, (m, raw) => {
    const expr = String(raw).trim();
    if (Object.prototype.hasOwnProperty.call(strVars, expr)) {
      const v = strVars[expr];
      return (v === "" || v == null) ? m : String(v);
    }
    try {
      if (!ctx.__menuTextResolver) {
        ctx.__menuTextResolver = buildSkillResolver({
          actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
        });
      }
      const n = evaluateFormula(expr, ctx.__menuTextResolver, NaN);
      return Number.isFinite(n) ? String(n) : m;
    } catch { return m; }
  });
}

// True when this menu's pick was already made and is only being replayed: the
// pre_activate capture (by menu label) or a reaction's apply-click queue
// (ctx.menuPicks). previewReactionMenu IS the apply-click, so picks handed to it
// up front are a first choice, not a replay.
function isMenuReplay(row, ctx) {
  if (ctx?.menuPreviewPass) return false;
  const captured = ctx?.capturedMenuPicksByLabel?.[row?.effect_label];
  if (Array.isArray(captured) && captured.length) return true;
  return Array.isArray(ctx?.menuPicks) && ctx.menuPicks.length > (ctx._harnessPicksCursor ?? 0);
}

function buildMenuOptions(row, ctx) {
  // Dynamic option source: generate the option list from live actor data instead
  // of authored refs/inline. The open_action_menu machinery (pre-card capture,
  // cancel-to-menu, icons, owner-remote routing) is unchanged — only the option
  // list is computed. `menu_dynamic_source: "arcanum"` → the caster's bound Arcana
  // (not merged) or the active Arcanum's Pulse/Dismiss (merged).
  const dynSource = String(row.menu_dynamic_source ?? "").trim().toLowerCase();
  if (dynSource === "arcanum") return buildArcanumMenuOptions(row, ctx);
  // `clock` → the live Clock System clocks this creature may push. Powers the
  // Clock Interaction Objective; the list is runtime state, so it cannot be
  // authored as refs.
  if (dynSource === "clock") return buildClockMenuOptions(row, ctx);
  // `ritual_discipline | ritual_potency | ritual_area | ritual_material` → the
  // Begin / Complete Ritual Objective menus (battle-ritual.js).
  if (dynSource.startsWith("ritual_")) return buildRitualMenuOptions(dynSource, row, ctx);
  // `subject_actions` → one option per basic attack / spell of the trigger
  // SUBJECT (Lockdown: "choose one of the target's basic attacks or spells").
  if (dynSource === "subject_actions") return buildSubjectActionMenuOptions(row, ctx);
  // `subject_traits` → the single target's Traits when known, else "A Trait you can see" (Exploit).
  if (dynSource === "subject_traits") return buildSubjectTraitMenuOptions(row, ctx);
  // `therioforms` → Genoclepsis: the authored form options, the trigger subject's Species suggestions first and
  // highlighted (mutant-forms.js).
  if (dynSource === "therioforms") return buildTherioformMenuOptions(row, ctx, (l) => findEffectRow(ctx, l));

  const refs = parseEffectRefList(row.menu_option_refs);
  const splitPipe = (s) =>
    (s == null || String(s).trim() === "") ? [] : String(s).split("|").map((x) => x.trim());
  const rowLabels = splitPipe(row.menu_option_labels);
  const rowDescs  = splitPipe(row.menu_option_descriptions);
  const rowIcons  = splitPipe(row.menu_option_icons);
  const rowColors = splitPipe(row.menu_option_colors);
  // An option whose row carries a non-empty `condition_formula` evaluating falsy
  // is DROPPED from the menu entirely (hidden, not disabled) — the clean shape
  // for "you don't own this option". Mirrors the dispatch-time row gate, so the
  // menu only ever offers options that would actually fire. Used by the Tinkerer
  // Gadgets menu to show only tier-unlocked infusions (GADGET_INFUSION_TIER >= N).
  // Options with no condition_formula are unaffected (every existing menu).
  //
  // MENU-LEVEL override: `menu_hide_disabled` on the open_action_menu row forces
  // EVERY disabled (gate-failed) option to be HIDDEN, regardless of its per-option
  // `disable_ui_type`. Default (absent/false) keeps the per-option behavior below
  // (hide by default; show greyed when disable_ui_type is "dim"/"disabled"). Use it
  // for large gated menus where showing 10+ disabled rows is noise — e.g. the Invoker
  // Invocation menu, where wellspring + SL gating leaves most of the 20 options
  // unavailable at any moment.
  const menuHideDisabled = row?.menu_hide_disabled === true
    || String(row?.menu_hide_disabled ?? "").trim().toLowerCase() === "true";
  let _menuResolver = null;
  const optionGatePasses = (optRow) => {
    const cond = String(optRow?.condition_formula ?? "").trim();
    if (!cond) return true;
    try {
      if (!_menuResolver) {
        _menuResolver = buildSkillResolver({
          actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
        });
      }
      return !!evaluateFormula(cond, _menuResolver, 0);
    } catch (e) {
      // Fail-open: a broken gate shouldn't silently hide a legit option.
      warn(`skill-effects.open_action_menu: option condition_formula="${cond}" threw — showing anyway`, e);
      return true;
    }
  };
  // An option whose own chain costs more than the chooser has is shown DIMMED with
  // the shortfall ("Low IP"), never offered as a pick: a rider's damage is folded
  // in at CONFIRM, before its consume_resource row runs, so an unpayable option
  // would otherwise grant its damage for free and only then abort. Same cost walk
  // as the pill and the menu's own gate (analyzeChainCost: Deep Pockets, Symbol of
  // Creation). Always dimmed, even under `menu_hide_disabled`: the reason is the
  // useful part. NOT checked while replaying picks made earlier (RESOLVE) — the
  // price may already be paid by then.
  const costTable = ctx?.runtimeEffectTable ?? ctx?.skill?.system?.props?.effect_table ?? null;
  const replaying = isMenuReplay(row, ctx);
  const optionShortfall = (ref) => {
    if (replaying || !costTable || !ctx?.reactorActor) return null;
    try {
      const c = analyzeChainCost(costTable, ref, ctx.reactorActor, ctx.skill ?? null, ctx.payload ?? {}, { reserved: ctx.costReserved ?? null });
      return c.ok && !c.sufficient ? (c.badge || "Can't afford") : null;
    } catch (e) {
      warn(`skill-effects.open_action_menu: cost check threw for option "${ref}" — showing anyway`, e);
      return null;
    }
  };
  let options = [];
  let optionRows = [];
  if (refs.length) {
    for (let i = 0; i < refs.length; i++) {
      const ref = refs[i];
      const refRow = findEffectRow(ctx, ref);
      if (!refRow) {
        warn(`skill-effects.open_action_menu: ref "${ref}" → no matching effect_table row; skipping`);
        continue;
      }
      const _gatePass = optionGatePasses(refRow);
      // condition_formula gates the option. A FAILED gate is HIDDEN by default,
      // OR — when `disable_ui_type` is set ("dim"/"disabled") — shown greyed and
      // non-clickable with a `disabled_reason` badge (the Action-Menu look). So
      // Tinkerer Gadgets keeps hiding tier-locked options, while Create Phantasm
      // dims "Command an existing Phantasm" + "No Phantasm on the field" when none.
      const _uiType = String(refRow?.disable_ui_type ?? "").trim().toLowerCase();
      if (!_gatePass && (menuHideDisabled || !_uiType || _uiType === "hide")) continue;
      // Menu-row text wins; fall back to the option row's legacy fields, then
      // to the ref label. (Empty entries in the |-list also fall through.)
      const label = interpolateMenuText((rowLabels[i] && rowLabels[i] !== "")
        ? rowLabels[i]
        : String(refRow.menu_label ?? refRow.effect_label ?? ref), ctx);
      const desc = interpolateMenuText((rowDescs[i] && rowDescs[i] !== "")
        ? rowDescs[i]
        : (refRow.menu_description ?? null), ctx) || null;
      // Optional per-option presentation (icon image + accent color). Menu-row
      // pipe-list wins; fall back to the option row's own field. Absent → null,
      // and the picker renders a plain row (back-compat for every existing menu).
      const icon = (rowIcons[i] && rowIcons[i] !== "")
        ? rowIcons[i]
        : (refRow.menu_icon ?? null);
      const color = (rowColors[i] && rowColors[i] !== "")
        ? rowColors[i]
        : (refRow.menu_color ?? null);
      const short = _gatePass ? optionShortfall(ref) : null;
      options.push({ label, description: desc ? String(desc) : null, icon: icon || null, color: color || null,
        disabled: !_gatePass || !!short, unaffordable: !!short,
        badge: _gatePass ? short : String(refRow?.disabled_reason ?? "Unavailable") });
      optionRows.push(refRow);
    }
  }
  if (!options.length) {
    // Inline form. `menu_options` may be an array or numeric-keyed object.
    const optsRaw = row.menu_options;
    const inline = Array.isArray(optsRaw)
      ? optsRaw
      : (optsRaw && typeof optsRaw === "object" ? Object.values(optsRaw) : []);
    const named = inline.filter((o) => o && typeof o === "object" && o.label);
    options = []; optionRows = [];
    for (const o of named) {
      const gatePass = optionGatePasses(o);
      const uiType = String(o?.disable_ui_type ?? "").trim().toLowerCase();
      if (!gatePass && (menuHideDisabled || !uiType || uiType === "hide")) continue;
      options.push({
        label: interpolateMenuText(String(o.label), ctx),
        description: o.description ? interpolateMenuText(String(o.description), ctx) : null,
        icon: o.menu_icon ?? o.icon ?? null,
        color: o.menu_color ?? o.color ?? null,
        disabled: !gatePass,
        badge: gatePass ? null : String(o?.disabled_reason ?? "Unavailable"),
      });
      optionRows.push(o);
    }
  }
  return { options, optionRows };
}

// Select which option indices to dispatch from an option-menu row. Returns
// { chosenIndices: number[], cancelled: bool }. pickCount is `menu_pick_count`
// (default 1, formula-aware — Perfect Aim → 2 via "1 + HAS_SKILL_PERFECT_AIM").
// Sources, in precedence: a pre-chosen queue (`ctx.harnessPicks` for tests, or
// `ctx.menuPicks` = picks the player already made at Apply-click, replayed at
// RESOLVE); else passive auto-pick (only when `skip_when_passive: true`); else
// an interactive prompt per pick over the remaining options. Cancelling the
// FIRST interactive pick → {cancelled:true}; a later cancel keeps prior picks.
// Shared by the live dispatch + the apply-click preview so both pick identically.
// Escape author text for the list-picker (it renders primary/secondary as HTML).
function escapeMenuHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

// Map menu options ({label, description, icon?, color?}) to list-picker rows.
// `value` is the LOCAL index — the caller maps it back into its own list.
function menuOptionsToRows(opts) {
  return opts.map((o, i) => ({
    value: i,
    // `label` is the pick's capture key; `displayLabel` is what the row reads
    // when the two differ (buildArcanumMenuOptions).
    primary: escapeMenuHtml(o.displayLabel ?? o.label),
    secondary: o.description ? escapeMenuHtml(o.description) : null,
    // Rich text for the plate's description panel, and its cost chip.
    ...(o.cardHtml ? { cardHtml: String(o.cardHtml) } : {}),
    ...(o.costText ? { tooltip: { name: o.displayLabel ?? o.label, cost: o.costText } } : {}),
    imageUrl: o.icon ?? null,
    color: o.color ?? null,
    // disable_ui_type:"dim" options arrive disabled + reason-badged (greyed,
    // non-clickable, skipped by keyboard nav — see list-picker).
    disabled: !!o.disabled,
    badge: o.badge ? escapeMenuHtml(o.badge) : null,
    badgeTone: o.badge ? "danger" : undefined,
  }));
}

// Resolve the active non-GM users who own a creature on the OPPOSITE side from
// `casterActor` — the "enemy players" who answer a `menu_responder:"enemy"` menu
// (Cruel Ultimatum's victim-side choice). Disposition is read from the caster's
// active token; enemies are tokens of the negated disposition. Returns distinct
// active owner user ids (empty if the caster is neutral or no enemy is owned by
// an online player → caller falls back to a GM-local pick).
function resolveEnemyPlayerUserIds(casterActor, casterToken = null) {
  if (!casterActor) return [];
  const tok = casterToken
    ?? casterActor.getActiveTokens?.()?.[0]?.document
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === casterActor.uuid)?.document
    ?? null;
  const casterDisp = Number(tok?.disposition ?? -1);
  if (casterDisp === 0) return [];   // neutral caster → no defined enemy side
  const userIds = new Set();
  for (const t of (canvas?.tokens?.placeables ?? [])) {
    if (Number(t.document?.disposition ?? 0) !== -casterDisp) continue;
    const actor = t.actor;
    if (!actor) continue;
    for (const u of (game.users?.contents ?? [])) {
      if (u.isGM || !u.active) continue;
      if (globalThis.FUCompanion?.api?.Spectator?.isSpectator?.(u)) continue;
      try { if (actor.testUserPermission(u, "OWNER")) userIds.add(u.id); } catch {}
    }
  }
  return Array.from(userIds);
}

// Route an open_action_menu prompt to the correct client and return the RAW pick.
// The SINGLE place that owns pick routing (was duplicated across the single-pick
// loop + the multi-select branch):
//   1. menu_responder:"enemy" (opt-in via allowEnemyResponder) — broadcast to the
//      VICTIM side; loudest wins; no enemy online/answers → GM-local fallback. On a
//      win, ctx.remotePrompt is set so this action's FOLLOW-ON picks go to the winner.
//   2. ctx.remotePrompt — the single reaction-owner (a player's own reaction).
//   3. GM-local pickFromList (NPC casts, GM-owned reactions).
// Returns whatever the picker resolves: single-select → the chosen option's `value`
// (a number) or null; multi-select (listArgs.multiSelect) → an array of values or
// null. Caller maps values back to its own option list. `row` supplies
// menu_responder + effect_label (logging); the same `listArgs` renders identically
// local or remote (remote-pick relays multiSelect/maxSelect).
// A non-reactor responder (menu_responder:"target") who declines returns this
// instead of null, so selectMenuPicks reports an EMPTY pick rather than a cancel.
// MENU_DECLINED_PICK is the label recorded for it in the apply-click picks, so
// RESOLVE's replay also chooses nothing instead of re-prompting.
const MENU_TARGET_DECLINED = Object.freeze({ declined: true });
export const MENU_DECLINED_PICK = "__declined__";
// The skill a menu belongs to, as a card: a docked row with no text of its own
// shows it ("From Thermokinesis") instead of an empty column. Plain data — it
// rides the remote-pick spec to the player's client.
function skillContextCard(skill) {
  if (!skill?.name) return null;
  return { name: String(skill.name), img: skill.img ?? null, body: String(skill.system?.props?.description ?? "").slice(0, 6000) };
}
async function promptMenuList(listArgs, ctx, row, { allowEnemyResponder = false } = {}) {
  if (listArgs && !listArgs.contextCard) {
    const card = skillContextCard(ctx?.skill);
    if (card) listArgs = { ...listArgs, contextCard: card };
  }
  const responder = String(row.menu_responder ?? "").trim().toLowerCase();
  // menu_responder:"target" — the action's first TARGET's online owner picks
  // (Reassuring Presence: the covered ally heals a status "of their choice").
  // No online non-GM owner (NPC target, offline player) → fall through to the
  // reactor's own routing below, so the GM / reactor owner still gets the menu.
  if (responder === "target") {
    try {
      const first = (Array.isArray(ctx?.actionTargetUuids) ? ctx.actionTargetUuids : [])[0] ?? null;
      const doc = first ? fromUuidSync(String(first)) : null;
      const tActor = doc?.actor ?? doc ?? null;
      // The player whose assigned CHARACTER is the target wins; only then any
      // other active owner (id order). A party-shared actor (Zarg is owned by
      // every player) must not hand one player's choice to whoever sorts first.
      const tUuid = tActor?.uuid ?? null;
      const owners = (game.users?.contents ?? [])
        .filter((u) => !u.isGM && u.active && (() => { try { return tActor?.testUserPermission?.(u, "OWNER"); } catch { return false; } })())
        .sort((a, b) => {
          const ac = (tUuid && a.character?.uuid === tUuid) ? 0 : 1;
          const bc = (tUuid && b.character?.uuid === tUuid) ? 0 : 1;
          return ac - bc || a.id.localeCompare(b.id);
        });
      const director = ctx?.director
        ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()
        ?? null;
      const channel = director?.intentChannel ?? ctx?.remotePrompt?.channel ?? null;
      if (owners.length && channel) {
        const { remotePick, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
        log(`open_action_menu: routing "${row.effect_label}" to the target's owner ${owners[0].name}`);
        const picked = await remotePick({
          channel, targetUserId: owners[0].id, combatId: director?.combatId ?? ctx?.remotePrompt?.combatId ?? null,
          kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null, spec: listArgs,
        });
        // The target closing / ignoring THEIR choice is "chose nothing" — it must
        // never cancel the REACTOR's accepted reaction (which would revert the
        // whole thing: no MP paid, none recovered). Callers map this to an empty,
        // non-cancelled pick.
        if (picked == null) {
          log(`open_action_menu: "${row.effect_label}" target declined / timed out — no option chosen`);
          return MENU_TARGET_DECLINED;
        }
        return picked;
      }
      log(`open_action_menu: "${row.effect_label}" target responder has no online owner — reactor routing`);
    } catch (e) { warn(`open_action_menu: target-responder routing threw for "${row.effect_label}" — reactor routing`, e); }
  }
  if (allowEnemyResponder && responder === "enemy" && !ctx?.remotePrompt) {
    const director = ctx.director
      ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()
      ?? null;
    const channel = director?.intentChannel ?? null;
    const enemyUserIds = resolveEnemyPlayerUserIds(ctx.reactorActor, ctx.reactorToken);
    if (channel && enemyUserIds.length) {
      const { remotePickAny, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
      log(`open_action_menu: routing "${row.effect_label}" to ${enemyUserIds.length} enemy player(s) — loudest wins`);
      const res = await remotePickAny({
        channel, targetUserIds: enemyUserIds, combatId: director?.combatId ?? null,
        kind: REMOTE_PICK_KINDS.LIST, onTimeoutValue: null, spec: listArgs,
      });
      if (res?.stopped) {
        log(`open_action_menu: battle stopped while "${row.effect_label}" waited on an enemy player`);
        return null;
      }
      let picked = res?.value ?? null;
      // Route this action's follow-on picks to the SAME player who answered.
      if (picked != null && res?.winnerUserId) {
        ctx.remotePrompt = { channel, targetUserId: res.winnerUserId, combatId: director?.combatId ?? null };
      }
      if (picked == null) {
        log(`open_action_menu: no enemy answered "${row.effect_label}" — GM-local fallback`);
        picked = await pickFromList(listArgs);
      }
      return picked;
    }
    // No online enemy player owns a target → GM picks on their behalf.
    return await pickFromList(listArgs);
  }
  if (ctx?.remotePrompt?.channel && ctx.remotePrompt.targetUserId) {
    const { remotePick, REMOTE_PICK_KINDS } = await import("./remote-pick.js");
    return await remotePick({
      channel: ctx.remotePrompt.channel, targetUserId: ctx.remotePrompt.targetUserId,
      combatId: ctx.remotePrompt.combatId ?? null, kind: REMOTE_PICK_KINDS.LIST,
      onTimeoutValue: null, spec: listArgs,
    });
  }
  return await pickFromList(listArgs);
}

async function selectMenuPicks(row, ctx, options) {
  // Replay captured picks — the pre_activate window recorded these BEFORE the
  // card was built; RESOLVE replays them so the menu applies without re-
  // prompting (keyed by the menu row's effect_label). Mirrors the reaction
  // apply-click → RESOLVE replay, but for the caster's own skill.
  const captured = ctx?.capturedMenuPicksByLabel?.[row.effect_label];
  if (Array.isArray(captured) && captured.length) {
    const idxs = [];
    for (const label of captured) {
      const want = String(label).trim().toLowerCase();
      const i = options.findIndex((o) => String(o.label).trim().toLowerCase() === want);
      if (i >= 0 && !idxs.includes(i)) idxs.push(i);
    }
    if (idxs.length) {
      log(`skill-effects.selectMenuPicks: replaying captured picks for "${row.effect_label}" → ${idxs.map((i) => options[i].label).join(", ")}`);
      return { chosenIndices: idxs, cancelled: false };
    }
  }
  let pickCount = 1;
  const pcRaw = row.menu_pick_count;
  if (pcRaw !== undefined && pcRaw !== null && String(pcRaw).trim() !== "") {
    const resolver = buildSkillResolver({
      actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
    });
    const n = Number(evaluateFormula(String(pcRaw), resolver, 1));
    if (Number.isFinite(n) && n >= 1) pickCount = Math.floor(n);
  }
  pickCount = Math.max(1, Math.min(pickCount, options.length));

  // ── Multi-pick → ONE multi-select picker (checkboxes), not N menus ────────
  // When a menu asks for MORE THAN ONE option (Warning Shot + Perfect Aim →
  // menu_pick_count "1 + HAS_SKILL_PERFECT_AIM" = 2; Meteor Shower = 2), present a
  // single checkbox picker ("choose up to N" + Confirm) instead of N consecutive
  // single-select menus. Only for genuinely INTERACTIVE picks — a queued
  // harness/replay context, a passive auto-pick (skip_when_passive), or an
  // enemy-responder broadcast still use the per-pick loop below. Routes to the
  // reaction owner (ctx.remotePrompt) when set, else GM-local. Picks are distinct
  // by construction (checkboxes); order is menu order. pickCount==1 is untouched,
  // and the capture-mode preview goes through here too (RESOLVE replays the labels),
  // so preview + resolve still pick identically.
  const _hasPickQueue =
    (Array.isArray(ctx?.harnessPicks) && ctx.harnessPicks.length > (ctx._harnessPicksCursor ?? 0)) ||
    (Array.isArray(ctx?.menuPicks)   && ctx.menuPicks.length   > (ctx._harnessPicksCursor ?? 0));
  const _passiveSkip = ctx.isPassive && row.skip_when_passive === true;
  const _enemyResponder = String(row.menu_responder ?? "").trim().toLowerCase() === "enemy";
  if (pickCount > 1 && !_hasPickQueue && !_passiveSkip && !_enemyResponder) {
    const baseSubtitle = row.menu_subtitle ? interpolateMenuText(String(row.menu_subtitle), ctx) : null;
    const listArgs = {
      title: interpolateMenuText(String(row.menu_title ?? "Choose an option"), ctx),
      subtitle: `${baseSubtitle ? baseSubtitle + " — " : ""}choose up to ${pickCount}`,
      options: menuOptionsToRows(options),
      multiSelect: true,
      maxSelect: pickCount,
      confirmLabel: "Confirm",
      zIndex: 97,
    };
    // Enemy-responder is excluded above (_enemyResponder guard) — this menu is always
    // the reactor's OWN pick → owner-remote or GM-local via the shared router.
    const picked = await promptMenuList(listArgs, ctx, row, { allowEnemyResponder: false });
    if (picked === MENU_TARGET_DECLINED) return { chosenIndices: [], cancelled: false, declined: true };
    if (picked == null) return { chosenIndices: [], cancelled: true };
    // multiSelect resolves to an array of chosen `value`s (= local option indices,
    // since menuOptionsToRows sets value=i). Filter to enabled + distinct, cap at N.
    const arr = Array.isArray(picked) ? picked : [picked];
    const seen = new Set();
    const chosen = [];
    for (const v of arr) {
      const i = Number(v);
      if (!Number.isInteger(i) || i < 0 || i >= options.length) continue;
      if (options[i].disabled || seen.has(i)) continue;
      seen.add(i); chosen.push(i);
      if (chosen.length >= pickCount) break;
    }
    // Confirming zero selections reads as "no effect chosen" → cancel (matches the
    // per-pick loop's first-pick-cancel; for Warning Shot the damage-nullify step
    // already ran earlier in the chain, exactly as before).
    return { chosenIndices: chosen, cancelled: chosen.length === 0 };
  }

  const chosenIndices = [];
  const remainingIdx = options.map((_, i) => i);
  const takeIndex = (idx) => {
    chosenIndices.push(idx);
    const pos = remainingIdx.indexOf(idx);
    if (pos !== -1) remainingIdx.splice(pos, 1);
  };
  const firstPayable = () => remainingIdx.find((i) => !options[i].unaffordable) ?? remainingIdx[0];

  for (let pick = 0; pick < pickCount; pick++) {
    const queue = Array.isArray(ctx?.harnessPicks) ? ctx.harnessPicks
      : (Array.isArray(ctx?.menuPicks) ? ctx.menuPicks : null);
    // A replay that runs dry mid-menu means the player picked FEWER than the
    // cap ("up to 2" → they ticked 1). That is the whole answer: asking again
    // at RESOLVE opened a second, unasked-for Warning Shot menu (and the
    // harness auto-filled Slow). Only a menu that STARTED on a queue stops
    // here; one that starts with the queue empty still prompts as before.
    if (_hasPickQueue && pick > 0 && !(queue && queue.length > (ctx._harnessPicksCursor ?? 0))) {
      log(`skill-effects.open_action_menu: replayed ${pick} of up to ${pickCount} pick(s) for "${row.effect_label}" — no more chosen`);
      break;
    }
    let idx = -1;
    if (queue && queue.length > (ctx._harnessPicksCursor ?? 0)) {
      const cursor = ctx._harnessPicksCursor ?? 0;
      ctx._harnessPicksCursor = cursor + 1;
      const next = queue[cursor];
      // Replay of a target responder who chose nothing at apply-click.
      if (next === MENU_DECLINED_PICK) {
        log(`skill-effects.open_action_menu: replaying a declined pick for "${row.effect_label}" — nothing chosen`);
        return { chosenIndices, cancelled: false, declined: true };
      }
      if (typeof next === "number" && Number.isFinite(next)) idx = next;
      else if (typeof next === "string") {
        const want = next.trim().toLowerCase();
        idx = options.findIndex((o) => String(o.label).trim().toLowerCase() === want);
      } else if (next && typeof next === "object") {
        if (Number.isFinite(next.index)) idx = next.index;
        else if (next.menuLabel) {
          const want = String(next.menuLabel).trim().toLowerCase();
          idx = options.findIndex((o) => String(o.label).trim().toLowerCase() === want);
        }
      }
      if (idx < 0 || idx >= options.length || !remainingIdx.includes(idx)) {
        warn(`skill-effects.open_action_menu: pre-chosen pick ${JSON.stringify(next)} did not match a remaining option — falling back to first remaining`);
        idx = firstPayable();
      }
      // A player cannot click a dimmed row, so a queued pick must not take it either.
      if (options[idx]?.unaffordable) {
        warn(`skill-effects.open_action_menu: pre-chosen pick "${options[idx].label}" refused — ${options[idx].badge}`);
        return { chosenIndices: [], cancelled: true };
      }
      log(`skill-effects.open_action_menu: pre-chosen pick → "${options[idx].label}"`);
    } else if (ctx.isPassive && row.skip_when_passive === true) {
      // Option-menus PROMPT by default even in a passive ctx (firePreAcceptedCandidate
      // runs Applied "ask" chains with isPassive:true). Only auto-pick when the row
      // explicitly opts in with skip_when_passive:true. Mirrors targeting's knob.
      idx = firstPayable();
      // firstPayable falls back to a dimmed option when nothing is payable: refuse it like a queued unaffordable pick.
      if (options[idx]?.unaffordable) {
        warn(`skill-effects.open_action_menu: passive auto-pick refused — nothing payable ("${options[idx].label}": ${options[idx].badge})`);
        return { chosenIndices: [], cancelled: true };
      }
      log(`skill-effects.open_action_menu: passive + skip_when_passive — auto-picking "${options[idx].label}"`);
    } else {
      const baseSubtitle = row.menu_subtitle ? interpolateMenuText(String(row.menu_subtitle), ctx) : null;
      const subtitle = pickCount > 1
        ? `${baseSubtitle ? baseSubtitle + " — " : ""}choose ${pickCount} (${pick + 1}/${pickCount})`
        : baseSubtitle;
      const remOptions = remainingIdx.map((i) => options[i]);
      // Single-select pick over the REMAINING options, routed by the shared helper
      // (enemy-responder → owner-remote → GM-local). Returns a value = index into
      // remOptions, mapped back to the full list via remainingIdx below.
      const pickedLocal = await promptMenuList({
        title: interpolateMenuText(String(row.menu_title ?? "Choose an option"), ctx),
        subtitle,
        options: menuOptionsToRows(remOptions),
        zIndex: 97,  // above the action card (95) during RESOLVE
      }, ctx, row, { allowEnemyResponder: true });
      if (pickedLocal === MENU_TARGET_DECLINED) return { chosenIndices, cancelled: false, declined: true };
      if (pickedLocal == null) {
        if (pick === 0) return { chosenIndices: [], cancelled: true };
        // Capture mode (pre_activate wizard): a multi-pick menu steps BACK one
        // sub-pick on cancel — undo the previous selection and re-prompt it
        // (e.g. cancel debuff 2/2 → re-pick debuff 1/2). Cancelling at 1/2 falls
        // to the pick===0 branch above → cancelled → the wizard steps back to the
        // previous choice. Non-capture menus keep "stop early, keep partials".
        if (ctx?.captureMode) {
          const last = chosenIndices.pop();
          if (last != null && !remainingIdx.includes(last)) {
            remainingIdx.push(last);
            remainingIdx.sort((a, b) => a - b);
          }
          pick -= 2; // for-loop's pick++ lands us back on the previous sub-pick
          continue;
        }
        log(`skill-effects.open_action_menu: player stopped after ${pick} pick(s)`);
        break;
      }
      idx = remainingIdx[pickedLocal];
      // Same guard as the multi-select branch: a dimmed / unknown row is never a valid pick.
      if (!options[idx] || options[idx].disabled) {
        warn(`skill-effects.open_action_menu: picked option ${JSON.stringify(pickedLocal)} is disabled or unknown — refused`);
        if (pick === 0) return { chosenIndices: [], cancelled: true };
        break;
      }
    }
    takeIndex(idx);
  }
  return { chosenIndices, cancelled: false };
}

// Describe an option's gameplay RIDER effects for the action card's Effect
// panel — human-readable, no commit. Returns an ARRAY (a chain option has
// several riders). The panel shows only effects OUTSIDE of damage: applied
// statuses and special keywords (Drain → self-heal). Cost (consume_resource)
// and damage (adjust_damage / change_damage_element / the chosen element)
// are intentionally OMITTED — cost is implied by the pick and element/+N
// render in the Damage panel. A chain option (Tinkerer infusions:
// inf_venom → inf_pay,inf_el_poison,inf_plus5,inf_poison) is WALKED so the
// panel reads "Poisoned" / "Heal 50%", not the bare option label. An option
// with no riders (a pure element infusion: Pyro = element + 5 only) returns
// [] → no Effect panel for it (its element shows in the Damage panel).
function describeMenuOptionEffect(optionRow, ctx) {
  const out = [];
  const seen = new Set();
  const walk = (row) => {
    if (!row) return;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "apply_ae") {
      out.push({ kind: "apply_ae", statusName: String(row.ae_template_ref ?? row.menu_label ?? "Effect") });
    } else if (kind === "apply_action_keyword") {
      const kw = String(row.action_keyword ?? "").trim().toLowerCase();
      if (kw === "drain") out.push({ kind: "keyword", keyword: "drain", label: "Heal 50% of damage" });
      else if (kw) out.push({ kind: "keyword", keyword: kw, label: kw.charAt(0).toUpperCase() + kw.slice(1) });
    } else if (kind === "chain") {
      const steps = String(row.chain_steps ?? "").split(/[,\n]+/g).map((s) => s.trim()).filter(Boolean);
      for (const s of steps) {
        if (seen.has(s)) continue;
        seen.add(s);
        walk(findEffectRow(ctx, s));
      }
    }
    // consume_resource (cost) + adjust_damage / change_damage_element (damage)
    // are deliberately not surfaced here (riders-only Effect panel).
  };
  walk(optionRow);
  return out;
}

// Apply-click PREVIEW of a reaction's option-menu(s). Walks the candidate's
// chain, prompts every open_action_menu (skipping free_mode), and returns the
// chosen pick LABELS (to cache on the candidate + replay at RESOLVE via
// ctx.menuPicks) plus human-readable effect descriptors (for the card's Effect
// panel). COMMITS NOTHING — the AEs / costs apply later at RESOLVE. Returns
// { ok, cancelled, hasMenu, picks: string[], effects: [...] }.
// `reserved`: what the chooser already owes on this card (card-mutations actionBill); an option that does
// not fit next to it is dimmed.
export async function previewReactionMenu({ casterActor, candidate, payload, dCombat, picks = null, isPassive = false, remotePrompt = null, harnessNumbers = null, reserved = null } = {}) {
  if (!candidate?.ref || !casterActor) return { ok: true, cancelled: false, hasMenu: false, picks: [], effects: [] };

  // Resolve the carrier's effect_table (mirror firePreAcceptedCandidate).
  let runtimeEffectTable;
  let skillForCtx = null;
  const carrier = await fromUuid(candidate.carrierUuid).catch(() => null);
  if (!carrier) return { ok: false, reason: "carrier-gone", cancelled: false, hasMenu: false, picks: [], effects: [] };
  if (candidate.carrierKind === "item") {
    const { getRuntimeSkillView } = await import("./skill-recipes.js");
    runtimeEffectTable = getRuntimeSkillView(carrier).effect_table;
    skillForCtx = carrier;
  } else {
    const cfg = carrier.flags?.[FLAG_NS]?.reactionConfig ?? {};
    runtimeEffectTable = cfg.effect_table ?? cfg.reaction_effect_table ?? {};
  }

  const { makeChainContext } = await import("./skill-targeting.js");
  const reactorToken = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === casterActor.uuid)?.document
    ?? casterActor?.getActiveTokens?.()?.[0]?.document ?? null;
  const ctx = makeChainContext({
    reactorActor: casterActor,
    reactorToken,
    skill: skillForCtx,
    dCombat: dCombat ?? null,
    payload,
    actionTargetUuids: payload?.targetTokenUuids ?? payload?.targets ?? [],
    hitActionTargetUuids: payload?.hitTargetTokenUuids ?? payload?.hitTargets ?? payload?.targetTokenUuids ?? payload?.targets ?? [],
    runtimeEffectTable,
    // ask (apply-click) → isPassive false = always PROMPT. on/force (spawn
    // auto-apply) → isPassive true, so selectMenuPicks honors skip_when_passive
    // (auto-pick the first option) but still PROMPTS when it's not set — an
    // auto-applied reaction with a real choice must still let the player choose.
    isPassive: !!isPassive,
    // Optional pre-supplied picks (tests / auto-callers) → selectMenuPicks
    // consumes them instead of prompting. Omitted in real apply-click use.
    menuPicks: Array.isArray(picks) ? picks : null,
    // Test harness only (stampMenuPicks): answers for prompt_number / roll_dice rows. Null in live play.
    harnessNumbers,
    // Route the option-menu to the reaction owner's client (player apply).
    remotePrompt: remotePrompt ?? null,
  });
  ctx.menuPreviewPass = true;   // this IS the choice: `picks` here are not a replay (isMenuReplay)
  ctx.costReserved = reserved;

  // Collect open_action_menu rows reachable from candidate.ref (chain-aware,
  // skipping free_mode rows which run a separate flow). Read-only walk.
  const byLabel = new Map();
  for (const r of Object.values(runtimeEffectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const lbl = String(r.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  const menuRows = [];
  const numberRows = [];   // prompt_number amount pickers reachable from candidate.ref
  const rollRows = [];     // INTERACTIVE roll_dice cost rolls reachable from candidate.ref
  const monkRows = [];     // Spiritual Fortress: the bead split (monk/monk-play.js previewFortress)
  let damageNullified = false;   // chain zeroes outgoing damage (Warning Shot)
  const seen = new Set();
  // A row whose condition_formula is already false here will be SKIPPED at
  // RESOLVE, so don't prompt its menu now (Strength of the Five Wellsprings: the
  // Attribute menu is only for earth / Moon / Sun invocations). Same resolver the
  // dispatch gate builds; a throw keeps the row (prompting is the old behaviour).
  let condResolver = null;
  try { const F = await getSkillFormulas(); condResolver = { F, r: F.buildSkillResolver({ actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 }) }; } catch (_) { condResolver = null; }
  const condSkips = (r) => {
    const raw = String(r?.condition_formula ?? "").trim();
    if (!raw || !condResolver || String(r.on_condition_fail ?? "skip").trim().toLowerCase() === "abort") return false;
    try { return !condResolver.F.evaluateFormula(raw, condResolver.r, 1); } catch (_) { return false; }
  };
  (function walk(label) {
    if (!label || seen.has(label)) return;
    seen.add(label);
    const r = byLabel.get(label);
    if (!r) return;
    const kind = String(r.effect_kind ?? "").trim().toLowerCase();
    if (kind === "open_action_menu" && condSkips(r)) return;
    if (kind === "chain") {
      for (const s of String(r.chain_steps ?? "").split(/[,\n]+/g).map((x) => x.trim()).filter(Boolean)) walk(s);
    } else if (kind === "open_action_menu" && r.free_mode !== true) {
      menuRows.push(r);
    } else if (kind === "prompt_number") {
      numberRows.push(r);
    } else if (kind === "monk_fortress") {
      monkRows.push(r);
    } else if (kind === "roll_dice" && (r.roll_interactive === true || String(r.roll_interactive ?? "").trim().toLowerCase() === "true")) {
      rollRows.push(r);
    } else if (kind === "adjust_damage") {
      const op = String(r.damage_operation ?? "").trim().toLowerCase();
      const stage = String(r.damage_stage ?? "outgoing").trim().toLowerCase();
      const amt = Number(r.damage_amount);
      if (stage === "outgoing" && ((op === "multiply" && amt === 0) || (op === "set" && amt === 0))) {
        damageNullified = true;
      }
    }
  })(candidate.ref);

  // Run any prompt_number amount pickers at apply-click — the SAME window the
  // option-menu prompts in. Each opens the scrollable number dialog and stashes
  // VAR_<NAME> onto ctx.payload._chainVars, the bag the reaction's adjust_cost /
  // adjust_damage read back at RESOLVE (Cataclysm's overcharge → MP cost + damage).
  // A dismissed number dialog picks the min (not a cancel, unlike a menu).
  // Spiritual Fortress: the Monk splits beads among the threatened creatures; the split rides the payload's chain vars
  // (mk_fort) to the card mutation (the flat cut) and to RESOLVE (the spend). Cancelling the panel cancels the reaction.
  const monkChips = [];
  for (const mRow of monkRows) {
    const res = await (await import("../monk/monk-play.js")).previewFortress(mRow, ctx);
    if (res?.abort) return { ok: true, cancelled: true, hasMenu: true, picks: [], effects: [], damageNullified };
    if (res?.beads) monkChips.push({ kind: "keyword", keyword: "fortress", label: `${res.beads} Soul Bead${res.beads === 1 ? "" : "s"}: −${res.perBead} damage a bead` });
  }
  const numberChips = [...monkChips];
  for (const numRow of numberRows) {
    const res = await applyPromptNumberEffect(numRow, ctx);
    // Cancelling the amount picker aborts the whole reaction — report cancelled so
    // recordPillDecision reverts the pill (identical to cancelling an option menu).
    if (res?.abort) return { ok: true, cancelled: true, hasMenu: true, picks: [], effects: [], damageNullified };
    const vk = String(numRow.prompt_var ?? "").trim().toLowerCase();
    const picked = ctx.payload?._chainVars?.[vk];
    if (picked != null) numberChips.push({ kind: "keyword", keyword: "overcharge", label: `+${picked} MP → +${Math.floor(Number(picked) / 2)} damage` });
  }
  // Run any INTERACTIVE roll_dice cost rolls at apply-click too — the player
  // rolls when they COMMIT to the reaction (Request Check-style). The rolled
  // total stashes onto ctx.payload._chainVars (VAR_<NAME>), is persisted to
  // payloadAtFire below, and the RESOLVE chain's roll_dice short-circuits to
  // that captured value (so the downstream adjust_charges runs NON-BLOCKING —
  // firing the roll at RESOLVE stalled the chain, so the cost never landed).
  const rollChips = [];
  for (const rollRow of rollRows) {
    await applyRollDiceEffect(rollRow, ctx);
    const rk = String(rollRow.prompt_var ?? "").trim().toLowerCase();
    const rolled = ctx.payload?._chainVars?.[rk];
    if (rolled != null) rollChips.push({ kind: "keyword", keyword: "cost", label: `${String(rollRow.roll_label ?? "Cost").trim() || "Cost"}: ${rolled}` });
  }
  // Persist captured chain-vars onto the candidate's payloadAtFire so the
  // RESOLVE-time cost/damage fold reads them (makeChainContext may hand us a
  // distinct payload object; payloadAtFire may also have been null).
  if (ctx.payload?._chainVars) {
    if (!candidate.payloadAtFire) candidate.payloadAtFire = ctx.payload;
    else if (ctx.payload !== candidate.payloadAtFire) {
      candidate.payloadAtFire._chainVars = { ...(candidate.payloadAtFire._chainVars ?? {}), ...ctx.payload._chainVars };
    }
  }

  // Nothing interactive to resolve — still report damageNullified so the card can
  // strike the damage panel for a no-menu "deal no damage" reaction.
  if (!menuRows.length && !numberRows.length && !rollRows.length) return { ok: true, cancelled: false, hasMenu: false, picks: [], effects: monkChips, damageNullified };

  const chosenLabels = [];
  const effects = [...numberChips, ...rollChips];
  for (const menuRow of menuRows) {
    const { options, optionRows } = buildMenuOptions(menuRow, ctx);
    if (!options.length) continue;
    const { chosenIndices, cancelled, declined } = await selectMenuPicks(menuRow, ctx, options);
    if (cancelled) return { ok: true, cancelled: true, hasMenu: true, picks: [], effects: [], damageNullified };
    // A target responder chose nothing: record the sentinel so RESOLVE's replay
    // (menuPicks) also chooses nothing instead of prompting again.
    if (declined && !chosenIndices.length) { chosenLabels.push(MENU_DECLINED_PICK); continue; }
    for (const idx of chosenIndices) {
      chosenLabels.push(options[idx].label);
      // describeMenuOptionEffect now returns an ARRAY of rider descriptors
      // (walks chain options) — spread them into the panel's effect list.
      effects.push(...describeMenuOptionEffect(optionRows[idx], ctx));
    }
  }
  return { ok: true, cancelled: false, hasMenu: true, picks: chosenLabels, effects, damageNullified };
}

// ── summon_arcanum (Arcanist control surface) ────────────────────────────
//
// The one entry point for the Arcanist's bind/summon loop, authored on Bind and
// Summon's on_activate. Behaviour splits on whether the caster currently has an
// Arcanum MERGED — detected by an AE flagged `arcanumMerge` (the merge AE doubles
// as the "summoned" marker + carries the merge-benefit reaction):
//
//   • NOT merged → pick one of the caster's bound Arcana (its `class:"Arcanum"`
//     container items), debit the summon cost (`summon_cost_formula`, default
//     "40" — the Emergency Arcanum reduction rides inside the formula), then run
//     that Arcanum's Merge child skill, which applies the merge AE.
//   • MERGED → offer the active Arcanum's Pulse / Dismiss child skills. Summoning
//     another is blocked (FU RAW: dismiss first). Dismiss removes the merge AE
//     after its own effect resolves.
//
// Arcana ↔ children use the CSB container model: each child `_skill` has
// `system.container === arcanum.id` and `system.props.arcanum_role ∈
// {merge,pulse,dismiss}`. Nothing is hard-coded per-Arcanum — any Arcanum on the
// _Arcanum Template with those three roles works.
const ARCANUM_MERGE_FLAG = "arcanumMerge";
const ARCANUM_UID_FLAG   = "arcanumUniqueId";
const ARCANUM_ROLE_PROP  = "arcanum_role";

function findMergedArcanumAe(actor) {
  for (const ae of (actor?.effects ?? [])) {
    if (ae?.disabled) continue;
    if (ae?.flags?.[FLAG_NS]?.[ARCANUM_MERGE_FLAG]) return ae;
  }
  return null;
}

// Resolve the "_Arcanum Template" document id at runtime (by name — no hard-coded
// UUID in the engine, so it stays lint-clean and world-portable). Cached; the
// cache self-heals if the template is recreated with a new id.
const ARCANUM_TEMPLATE_NAME = "_Arcanum Template";
let _arcanumTemplateIdCache = null;
function arcanumTemplateId() {
  if (_arcanumTemplateIdCache && globalThis.game?.items?.get(_arcanumTemplateIdCache)) {
    return _arcanumTemplateIdCache;
  }
  const t = globalThis.game?.items?.find(
    (it) => it.type === "_equippableItemTemplate" && it.name === ARCANUM_TEMPLATE_NAME);
  _arcanumTemplateIdCache = t?.id ?? null;
  return _arcanumTemplateIdCache;
}

// An Arcanum is identified INTRINSICALLY by sitting on the _Arcanum Template —
// gather the actor's items of that template, no flag or container hard-link
// needed. Falls back to the namespaced flag / legacy `class:"Arcanum"` prop for
// hand-authored data or if the template can't be resolved.
export function isArcanumContainer(item) {
  const tid = arcanumTemplateId();
  if (tid && String(item?.system?.template ?? "") === tid) return true;
  if (item?.flags?.[FLAG_NS]?.isArcanum) return true;
  return String(item?.system?.props?.class ?? "").trim().toLowerCase() === "arcanum";
}

function listBoundArcana(actor) {
  const out = [];
  for (const it of (actor?.items ?? [])) if (isArcanumContainer(it)) out.push(it);
  return out;
}

// The child _skills carry `system.container` = the arcanum's embedded id (CSB uses
// "-" as the empty-container sentinel). Match on id, with uniqueId as a fallback.
function findArcanumChild(actor, arcanum, role) {
  if (!arcanum) return null;
  const aid = String(arcanum.id ?? "").trim();
  const uid = String(arcanum.system?.uniqueId ?? "").trim();
  const want = String(role).trim().toLowerCase();
  for (const it of (actor?.items ?? [])) {
    const c = String(it?.system?.container ?? "").trim();
    if (!c || c === "-") continue;
    if (c !== aid && (!uid || c !== uid)) continue;
    if (String(it?.system?.props?.[ARCANUM_ROLE_PROP] ?? "").trim().toLowerCase() === want) return it;
  }
  return null;
}

// Resolve the Arcanum container that a merge AE belongs to (by the uniqueId the
// merge AE stamped, else by name match on a container item).
function arcanumForMergeAe(actor, mergeAe) {
  const uid = String(mergeAe?.flags?.[FLAG_NS]?.[ARCANUM_UID_FLAG] ?? "").trim();
  if (uid) {
    const byUid = (actor?.items ?? []).find((it) => isArcanumContainer(it)
      && String(it.system?.uniqueId ?? "").trim() === uid);
    if (byUid) return byUid;
  }
  const name = String(mergeAe?.name ?? "").trim().toLowerCase();
  return (actor?.items ?? []).find((it) => isArcanumContainer(it)
    && String(it.name ?? "").trim().toLowerCase() === name) ?? null;
}

// Is THIS specific Arcanum the one currently merged on the actor? Only one Arcanum
// can be merged at a time (FU RAW: dismiss before re-summon), so it's "the merge AE
// resolves to this container." Matches on the stamped uniqueId, with the embedded id
// and a name fallback for hand-authored data. Used to gate the Arcanum's child skills
// (usable + reactive) to the merged window.
export function isArcanumMerged(actor, arcanum) {
  if (!actor || !arcanum) return false;
  const mergeAe = findMergedArcanumAe(actor);
  if (!mergeAe) return false;
  const stampedUid = String(mergeAe.flags?.[FLAG_NS]?.[ARCANUM_UID_FLAG] ?? "").trim();
  const arcUid = String(arcanum.system?.uniqueId ?? "").trim();
  if (stampedUid && arcUid) return stampedUid === arcUid;
  const resolved = arcanumForMergeAe(actor, mergeAe);
  return !!resolved && resolved.id === arcanum.id;
}

// Is `item` a child `_skill` of the Arcanum that is currently merged? The picker uses
// this to let a merged Arcanum's Pulse/Dismiss (and any usable child) surface as
// first-class actor skills — a container child is normally hidden from the standalone
// list, but while its Arcanum is merged its children are genuinely available. "-" is
// CSB's empty-container sentinel, not a link.
export function isMergedArcanumChild(item, actor) {
  const c = String(item?.system?.container ?? "").trim();
  if (!c || c === "-" || !actor) return false;
  const container = actor.items?.get?.(c);
  if (!container || !isArcanumContainer(container)) return false;
  return isArcanumMerged(actor, container);
}

// Dispatch a child _skill's own on_activate chain. The sub-ctx swaps `skill` to
// the child and CLEARS the parent's recipe-merged fire-points / effect-table so
// findEffectRow + fireActivationEffect read the CHILD's props, not Bind and
// Summon's. reactorActor / payload / targets carry through unchanged.
async function runArcanumChild(child, ctx) {
  const subCtx = { ...ctx, skill: child, firePoints: {}, runtimeEffectTable: null };
  return fireActivationEffect(child, subCtx);
}

// ── STEP 1: retrieve arcanum data (the dynamic option source) ──────────────
// Build the open_action_menu option list from the caster's live Arcana. Returns
// { options, optionRows } in the EXACT shape buildMenuOptions produces for authored
// menus, so ALL the existing open_action_menu machinery (pre-card capture, cancel-
// to-menu, icons, owner-remote routing) is reused unchanged. Each optionRow is a
// `summon_arcanum` EXECUTOR row (no picker of its own):
//   • not merged → one option per bound Arcanum → summon_target = its uniqueId
//   • merged     → the active Arcanum's Pulse / Dismiss → arcanum_action = role
// `menu_dynamic_source: "clock"` — one option per LIVE clock the acting side may
// push, two rows per clock when both poles are contested (fill / erase).
//
// Synthesises a `clock_advance` row per option, so the pick carries its own clock
// id and direction and nothing has to be authored per-clock. The clock list is
// runtime state; authored refs could never track it.
//
// Scope: ACTIVE clocks only, GM-only clocks hidden from players, and — unless the
// row sets `menu_all_clocks` — only clocks flagged `requiresAction`. That flag is
// the author's statement that this clock is worth a turn action; an unflagged one
// is still freely clickable on its panel, so offering it here would spend an
// action on something free.
function buildClockMenuOptions(row, ctx) {
  const options = [];
  const optionRows = [];
  const clocks = globalThis.FUCompanion?.api?.clocks ?? null;
  if (!clocks) {
    warn("skill-effects.open_action_menu: menu_dynamic_source \"clock\" but the Clock System API is unavailable");
    return { options, optionRows };
  }
  const all = String(row.menu_all_clocks ?? "").trim().toLowerCase() === "true";
  const baseLabel = row.effect_label ?? "clock";
  const isGM = !!game.user?.isGM;

  let live = [];
  try { live = clocks.list({ state: clocks.CLOCK_STATE.ACTIVE }) ?? []; }
  catch (e) { warn("skill-effects.open_action_menu: clock list threw", e); return { options, optionRows }; }

  for (const clock of live) {
    if (!clock) continue;
    if (clock.visibility === clocks.VISIBILITY?.GM && !isGM) continue;
    if (!all && !clock.requiresAction) continue;
    // Ritual Clocks belong to Channel Ritual (`menu_clock_tag: "ritual"`); every
    // other clock menu skips them. battle-ritual.js.
    if (!clockPassesTagFilter(clock, row)) continue;

    // The direction the players WANT is the natural default; the opposite is
    // offered too, because a clock can be worth pushing either way (a struggle
    // clock, or an ally sabotaging their own progress bar).
    const goal = clocks.playerGoalDirection(clock);
    const dirs = clock.poles?.high && clock.poles?.low
      ? [goal, goal === clocks.POLE.HIGH ? clocks.POLE.LOW : clocks.POLE.HIGH]
      : [goal];

    for (const dir of dirs) {
      if (!dir) continue;
      const verb = dir === clocks.POLE.HIGH ? "Fill" : "Erase";
      options.push({
        label: `${verb}: ${clock.name}`,
        description: `${clock.value} / ${clock.sections}`
          + (clock.check?.hiddenDl ? "" : ` • DL ${clock.check?.dl ?? clocks.DL_DEFAULT}`),
        icon: clock.icon ?? null,
        disabled: false,
        badge: `${clock.value}/${clock.sections}`,
      });
      optionRows.push({
        effect_kind: "clock_advance",
        clock_ref: clock.id,
        clock_direction: dir,
        clock_mode: String(row.clock_mode ?? "roll"),
        clock_sections: String(row.clock_sections ?? "1"),
        effect_label: `${baseLabel}:${clock.id}:${dir}`,
      });
    }
  }
  return { options, optionRows };
}

// `menu_dynamic_source: "subject_actions"` — one option per basic attack or spell
// of the trigger SUBJECT (payload.subjectActorUuid): every embedded item whose
// skill_type is Attack or Spell (NPC attacks are skill_type "Attack" items), plus
// each EQUIPPED weapon (a PC's basic attack is named after its weapon — the BD
// stamps sourceSkillName = ar.skillName ?? ar.weapon.name). The option row is a
// shallow clone of the FIRST `menu_option_refs` row with `ae_remember_value` set
// to the item's NAME, so an `ae_remember_action` apply_ae records the PICKED
// action instead of the action that triggered the reaction. The action list is
// runtime data on another creature, so it cannot be authored as refs.
// `menu_dynamic_source: "subject_traits"` — one option per Trait of the action's
// single target (Exploit: "invoke one of the target's Traits"). The Traits show
// when the party knows them: the target is not a monster (no npc_rank), or its
// Monster Encyclopedia page reached the Identity tier (Study 7+). Otherwise, or
// when it has none written, one option "A Trait you can see". Each option is a
// shallow clone of the FIRST `menu_option_refs` row with `trait_name` set (the
// Slayer's slayer_trait row names it in the System Message at RESOLVE).
function buildSubjectTraitMenuOptions(row, ctx) {
  const options = [];
  const optionRows = [];
  const baseRef = parseEffectRefList(row.menu_option_refs)[0] ?? "";
  const baseRow = baseRef ? findEffectRow(ctx, baseRef) : null;
  if (!baseRow) {
    warn(`skill-effects.open_action_menu: menu_dynamic_source "subject_traits" needs menu_option_refs naming the row to run per pick (got "${row.menu_option_refs ?? ""}")`);
    return { options, optionRows };
  }
  const p = ctx?.payload ?? {};
  const tokUuid = String((p.targetTokenUuids ?? p.targets ?? [])[0] ?? p.subjectTokenUuid ?? "").trim();
  let tok = null;
  try { tok = tokUuid ? fromUuidSync(tokUuid) : null; } catch { tok = null; }
  const actor = tok?.actor ?? (p.subjectActorUuid ? _resolveActorByUuidSyncSE(String(p.subjectActorUuid)) : null);
  const raw = String(actor?.system?.props?.traits ?? "");
  const traits = raw.replace(/<[^>]*>/g, ",").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  let known = !String(actor?.system?.props?.npc_rank ?? "").trim();
  if (!known && actor) {
    const world = tok?.actorId ? game.actors?.get?.(tok.actorId) : null;
    const enc = globalThis.FUCompanion?.api?.encyclopedia;
    for (const u of [world?.uuid, actor.uuid].filter(Boolean)) {
      const page = enc?.getPageForActor?.(u);
      const best = Number(page?.flags?.[FLAG_NS]?.encyclopedia?.bestResult ?? 0) || 0;
      if (best >= 7) { known = true; break; }
    }
  }
  const base = baseRow.effect_label ?? "trait";
  if (known && traits.length) {
    traits.forEach((t, i) => {
      options.push({ label: t, description: `${actor?.name ?? "The target"}'s Trait`, icon: null, color: null, disabled: false, badge: null });
      optionRows.push({ ...baseRow, trait_name: t, effect_label: `${base}:${i}` });
    });
  } else {
    options.push({ label: "A Trait you can see", description: "Name it out loud; Study reveals the Traits.", icon: null, color: null, disabled: false, badge: null });
    optionRows.push({ ...baseRow, trait_name: "", effect_label: `${base}:seen` });
  }
  return { options, optionRows };
}

function buildSubjectActionMenuOptions(row, ctx) {
  const options = [];
  const optionRows = [];
  const baseRef = parseEffectRefList(row.menu_option_refs)[0] ?? "";
  const baseRow = baseRef ? findEffectRow(ctx, baseRef) : null;
  if (!baseRow) {
    warn(`skill-effects.open_action_menu: menu_dynamic_source "subject_actions" needs menu_option_refs naming the row to run per pick (got "${row.menu_option_refs ?? ""}")`);
    return { options, optionRows };
  }
  const subjUuid = String(ctx?.payload?.subjectActorUuid ?? "").trim();
  const subject = subjUuid ? _resolveActorByUuidSyncSE(subjUuid) : null;
  if (!subject) return { options, optionRows };
  const seen = new Set();
  for (const item of subject.items ?? []) {
    const p = item?.system?.props ?? {};
    const st = String(p.skill_type ?? "").trim().toLowerCase();
    const isWeapon = String(p.item_type ?? "").trim().toLowerCase() === "weapon" && p.isEquipped === true;
    if (!(st === "attack" || st === "spell" || isWeapon)) continue;
    const name = String(item.name ?? "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    options.push({
      label: name,
      description: isWeapon ? "Basic attack (weapon)" : (st === "spell" ? "Spell" : "Basic attack"),
      icon: item.img ?? null, color: null, disabled: false, badge: null,
    });
    optionRows.push({ ...baseRow, ae_remember_value: name, effect_label: `${baseRow.effect_label}:${item.id}` });
  }
  // A PC's basic attack is named by its HAND prop (snapshot.resolveAttackerWeapon:
  // weapon.name = props.main_hand / off_hand), which need not have an embedded item.
  const sp = subject.system?.props ?? {};
  for (const hand of ["main_hand", "off_hand"]) {
    const name = String(sp[hand] ?? "").trim();
    if (!name || name === "-" || seen.has(name)) continue;
    seen.add(name);
    options.push({ label: name, description: "Basic attack (weapon)", icon: null, color: null, disabled: false, badge: null });
    optionRows.push({ ...baseRow, ae_remember_value: name, effect_label: `${baseRow.effect_label}:${hand}` });
  }
  return { options, optionRows };
}

function buildArcanumMenuOptions(row, ctx) {
  const caster = ctx.reactorActor;
  const options = [];
  const optionRows = [];
  if (!caster) return { options, optionRows };
  const baseLabel = row.effect_label ?? "arcanum";
  const costFormula = String(row.summon_cost_formula ?? row.summon_cost ?? "40");
  const mergeAe = findMergedArcanumAe(caster);
  if (mergeAe) {
    // While merged there is nothing to summon (RAW: dismiss first). Pulse and
    // Dismiss are NOT offered here any more: run from this menu they inherit Bind
    // and Summon's Self-locked targets, so Pulse burned the caster. They reach the
    // player as the merged Arcanum's own skills (Pulse in the Action Menu, Dismiss
    // via the merge AE's free-action reaction), each with its own targeting. One
    // disabled row carries the reason, so every caller that bypasses the picker's
    // availability greying still gets a refusal it can show.
    const arcanum = arcanumForMergeAe(caster, mergeAe);
    options.push({ label: arcanum?.name ?? "Arcanum", description: "Already merged.", icon: arcanum?.img ?? null, disabled: true, badge: "Already merged" });
    optionRows.push({ effect_kind: "summon_arcanum", arcanum_action: "none", effect_label: `${baseLabel}:merged` });
  } else {
    // Affordability is decided HERE, at pick time: the debit runs at RESOLVE,
    // after the card is committed, so an unaffordable pick used to spend the
    // turn and summon nothing. Same cost the debit will take (summonCost).
    //
    // Quick Summoning (owner, during a conflict turn): each Arcanum is offered
    // once per option set — none / −SL×5 MP / Pulse / both — so the CHOICE is
    // captured pre-card with the Arcanum pick (one pick, the existing capture
    // path) and every option's cost is the cost its debit will take.
    const mp = Number(caster.system?.props?.[RESOURCE_PROPS.mp?.prop ?? "current_mp"] ?? 0) || 0;
    const qs = quickSummonMods(caster);
    const qsLive = qs.owns && quickSummonInTurn(ctx);
    const bound = listBoundArcana(caster);
    const keepsEffect = quickSummonKeepsDismissEffect(caster);
    for (const arc of bound) {
      const dom = String(arc.system?.props?.domain ?? "").trim();
      const hasPulse = !!findArcanumChild(caster, arc, "pulse");
      const hasDismiss = !!findArcanumChild(caster, arc, "dismiss");
      const sets = qsLive
        ? [[], ...(qs.costReduction > 0 ? [["cost"]] : []), ...(hasPulse ? [["pulse"]] : []),
           ...(qs.costReduction > 0 && hasPulse ? [["cost", "pulse"]] : [])]
        : [[]];
      for (const set of sets) {
        const cost = summonCost(row, ctx, { quickReduce: set.includes("cost") });
        const short = mp < cost;
        const noEffect = set.length === 2 && !keepsEffect;
        const words = quickSummonOptionWords({ arc, set, reduction: qs.costReduction, noEffect, hasPulse, hasDismiss, several: bound.length > 1 });
        const description = [`${cost} MP`, set.includes("pulse") ? "Free Pulse" : null, set.length ? words.consequence : (dom ? `Domain: ${dom}` : null)]
          .filter(Boolean).join(" · ");
        options.push({
          label: quickSummonOptionLabel(arc.name, set, qs.costReduction), displayLabel: words.rowLabel,
          description, costText: `${cost} MP`,
          cardHtml: `${words.panelLead}${String(arc.system?.props?.description ?? "")}`,
          cardEffectHtml: words.cardHtml,
          icon: arc.img ?? null, disabled: short, badge: short ? "Not enough MP" : null,
        });
        optionRows.push({
          effect_kind: "summon_arcanum",
          summon_target: String(arc.system?.uniqueId ?? arc.id ?? "").trim(),
          summon_cost_formula: costFormula,
          quick_summon_opts: set.join(","),
          effect_label: `${baseLabel}:summon:${arc.id}${set.length ? `:qs-${set.join("-")}` : ""}`,
        });
      }
    }
  }
  return { options, optionRows };
}

// Quick Summoning option labels. The label IS the pre-card capture key (the pick
// is recorded by label), so the card's cost chip recovers the chosen option set
// from it with parseQuickSummonLabel — keep the two in lock-step.
const QS_LABEL_SEP = " · Quick: ";
function quickSummonOptionLabel(arcName, set, reduction) {
  if (!set.length) return arcName;
  const parts = [];
  if (set.includes("cost")) parts.push(`−${reduction} MP`);
  if (set.includes("pulse")) parts.push("Pulse");
  return `${arcName}${QS_LABEL_SEP}${parts.join(" + ")}`;
}
// The words one summon option shows: its row, its panel, its action card. The row
// name drops the Arcanum's when there is only one (the two Quick rows otherwise
// cut off to the same text on the player's menu) and keeps it when there are
// several, so the player can still tell whose option it is.
function quickSummonOptionWords({ arc, set, reduction, noEffect, hasPulse, hasDismiss, several }) {
  const name = escapeMenuHtml(arc.name);
  const QS = "<strong>Quick Summoning:</strong>";
  const summonLine = `<p><strong>Summon ${name}</strong> and merge with it.</p>`;
  if (!set.length) {
    const usage = [hasPulse ? "Its Pulse joins your Skill list." : "", hasDismiss ? "Dismiss is offered at the start and end of your turn." : ""].filter(Boolean).join(" ");
    return { rowLabel: arc.name, panelLead: "", consequence: null, cardHtml: `${summonLine}${usage ? `<p>${usage}</p>` : ""}` };
  }
  const cost = set.includes("cost"), pulse = set.includes("pulse");
  const parts = [...(cost ? [`−${reduction} MP`] : []), ...(pulse ? ["Free Pulse"] : [])];
  const rowLabel = `${several ? `${arc.name} · ` : ""}Quick: ${parts.join(" + ")}`;
  const gain = cost && pulse ? `costs ${reduction} less, with a free Pulse`
    : cost ? `costs ${reduction} less` : "a free Pulse right after summoning";
  const panelLead = `<p>${QS} ${gain}. You cannot dismiss until your next turn${noEffect ? ", and Dismiss then only ends the merge" : ""}.</p>`;
  const cardLine = pulse
    ? `${QS} free Pulse right after. You cannot dismiss until your next turn${noEffect ? ", and Dismiss then only ends the merge, with no damage" : ""}.`
    : `${QS} you cannot dismiss until your next turn.`;
  return {
    rowLabel, panelLead,
    consequence: noEffect ? "Dismiss will only end the merge" : "No dismiss until your next turn",
    cardHtml: `${summonLine}<p>${cardLine}</p>`,
  };
}
// The action card's words for a dynamic menu's pick, plus the price that option
// actually costs. Menus built from authored rows get theirs from each option's
// menu_description at COMPUTE; a dynamic menu has no authored rows to read, so its
// builder writes them on the option (`cardEffectHtml`, `costText`). A source that
// writes none keeps the skill's own description on the card.
export function describeDynamicMenuPick(menuRow, picks, ctx) {
  const wanted = (Array.isArray(picks) ? picks : []).map((p) => String(p).trim().toLowerCase());
  if (!wanted.length) return null;
  let options = [];
  try { ({ options } = buildMenuOptions(menuRow, ctx)); }
  catch (e) { warn("skill-effects.describeDynamicMenuPick: options threw", e); return null; }
  const picked = options.find((o) => wanted.includes(String(o.label ?? "").trim().toLowerCase()));
  if (!picked?.cardEffectHtml) return null;
  return { html: picked.cardEffectHtml, costText: picked.costText ?? null };
}
export function parseQuickSummonLabel(label) {
  const s = String(label ?? "");
  const i = s.indexOf(QS_LABEL_SEP);
  if (i < 0) return [];
  const tail = s.slice(i + QS_LABEL_SEP.length);
  const out = [];
  if (/MP/.test(tail)) out.push("cost");
  if (/Pulse/.test(tail)) out.push("pulse");
  return out;
}
// RAW: "When you summon an Arcanum DURING YOUR TURN". Only a live BD conflict
// has turns; out of conflict the options are not offered.
function quickSummonInTurn(ctx) {
  return !!(ctx?.dCombat ?? ctx?.director?.dCombat ?? globalThis.__fudActiveDCombat);
}

// ── Quick Summoning (Arcanist passive) ─────────────────────────────────────
// June-22-2026 variant: "When you summon an Arcanum during your turn, choose up
// to two options: reduce its MP cost by (SL × 5); and/or after you summon the
// Arcanum, if you are merged with it, perform its pulse. If you choose at least
// one option, you cannot willingly dismiss that Arcanum until the start of your
// next turn; if you choose both, that Arcanum's dismiss effect will not be
// available during this summoning."
//
// The CHOICE is the Bind and Summon dynamic menu itself (buildArcanumMenuOptions
// offers each Arcanum once per option set), so it is captured pre-card with the
// Arcanum pick. doSummonArcanum applies exactly the chosen options and stamps
// the consequences on the merge AE (quickSummonOpts / quickSummonRound /
// quickSummonNoDismissEffect), which arcanumQuickSummonLock (skill-formulas)
// reads for every willing-dismiss route: the merge AE's turn-edge dismiss free
// action (refused while locked; a plain unmerge with no effect when the effect
// is gone) and the skill picker's Dismiss child (dimmed in both cases).
// Revelation (variant): in Crisis with both options, the dismiss effect stays.
// Grand Summoning (variant) "only when summoned without Quick Summoning" = a
// merge AE whose quickSummonOpts is empty (not automated; no Grand Summoning doc).
//
// The name is DECLARED in shared/code-backed-content.js — this skill carries no
// config rows of its own, so that registry is the only place the fact "Quick
// Summoning is implemented, in here" is discoverable. Keep them in lock-step.
const QUICK_SUMMONING_NAME = CODE_BACKED_NAME.QUICK_SUMMONING.toLowerCase();
function findQuickSummoning(actor) {
  for (const it of (actor?.items ?? [])) {
    if (!String(it?.system?.props?.skill_type ?? "")) continue;
    if (String(it.name ?? "").trim().toLowerCase() === QUICK_SUMMONING_NAME) return it;
  }
  return null;
}
// Exported for unit tests + any future consumer. Returns { level, costReduction }.
export function quickSummonMods(actor) {
  const qs = findQuickSummoning(actor);
  const level = qs ? skillLevelOf(actor, qs, { blankAs: 0, floor: 0 }) : 0;
  return { owns: !!qs, level, costReduction: level * 5 };
}
// Revelation (June-22 variant): "When you summon an Arcanum, if you are in Crisis
// and choose both options of the Quick Summoning Skill, you only suffer the first
// penalty (the dismiss effect … will be available for this summoning)."
function quickSummonKeepsDismissEffect(actor) {
  let crisis = 0;
  try { crisis = Number(evaluateFormula("HAS_STATUS_CRISIS", buildSkillResolver({ actor }), 0)) || 0; } catch {}
  return crisis > 0 && ownsRevelation(actor);
}
function ownsRevelation(actor) {
  return (actor?.items ?? []).some((it) => /^revelation\b/i.test(String(it?.name ?? "").trim())
    && !!String(it?.system?.props?.skill_type ?? ""));
}

// ── The ONE summon-cost function ────────────────────────────────────────────
// summon_cost_formula (default 40; the Emergency Arcanum reduction rides inside
// it) minus Quick Summoning's SL × 5 when that option applies, floored at 0.
// Resolver-based so every seam shares it: the affordability walk
// (analyzeChainCost), both card cost chips (open_action_menu / summon_arcanum
// previews), the menu's per-option greying and the RESOLVE debit.
//   quickReduce: true  → subtract (the option was chosen)
//                false → do not
//                null   → "cheapest summon on offer": subtract iff the reduction
//                         option exists (owner, in a conflict) — the pre-pick
//                         affordability question, so 25–29 MP is not refused.
export function summonCostViaResolver(row, resolver, { quickReduce = null } = {}) {
  const formula = String(row.summon_cost_formula ?? row.summon_cost ?? "40").trim() || "40";
  const base = Number(evaluateFormula(formula, resolver, 0)) || 0;
  let sl = 0;
  try { sl = Number(evaluateFormula("SL_QUICK_SUMMONING", resolver, 0)) || 0; } catch {}
  const reduce = quickReduce == null ? (sl > 0 && quickSummonInTurn(null)) : !!quickReduce;
  return Math.max(0, base - (reduce ? sl * 5 : 0));
}
function summonCost(row, ctx, opts = {}) {
  const resolver = buildSkillResolver({
    actor: ctx.reactorActor, payload: ctx.payload ?? null, skill: ctx.skill ?? null, round: ctx.dCombat?.round ?? 0,
  });
  return summonCostViaResolver(row, resolver, opts);
}

async function doSummonArcanum(arc, row, ctx) {
  const caster = ctx.reactorActor;
  const qs = quickSummonMods(caster);
  // The chosen Quick Summoning options ride the picked option row. A row without
  // them (no QS, out of conflict, a stale capture) = no options.
  const opts = qs.owns && quickSummonInTurn(ctx)
    ? String(row.quick_summon_opts ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => s === "cost" || s === "pulse")
    : [];
  const amount = summonCost(row, ctx, { quickReduce: opts.includes("cost") });
  const costRow = { effect_label: "summon:cost", consume_resource: "mp", consume_amount: String(amount), target_ref: "self", on_empty: "abort" };
  const derived = describeConsumeResource(costRow, ctx);
  if (opts.includes("cost")) log(`skill-effects.summon_arcanum: Quick Summoning −${qs.costReduction} MP (→ ${derived.amount})`);
  const paid = await consumeResourceApply(costRow, ctx, derived);
  if (!paid?.ok) {
    ui.notifications?.warn(`${caster.name} can't afford to summon ${arc.name} (${derived.amount} MP).`);
    return { ok: true, kind: "summon_arcanum", abort: true, reason: "insufficient-mp" };
  }
  const mergeChild = findArcanumChild(caster, arc, "merge");
  if (!mergeChild) {
    warn(`skill-effects.summon_arcanum: "${arc.name}" has no Merge child skill`);
    return { ok: false, kind: "summon_arcanum", reason: "no-merge-child" };
  }
  const mres = await runArcanumChild(mergeChild, ctx);
  log(`skill-effects.summon_arcanum: ${caster.name} summoned "${arc.name}" (−${derived.amount} MP)${opts.length ? ` [Quick Summoning: ${opts.join(" + ")}]` : ""}`);

  let autoPulsed = false;
  let noDismissEffect = false;
  if (opts.length && isArcanumMerged(caster, arc)) {
    // Option 2 — Pulse. Granted as a FREE ACTION, never run inline: running the
    // Pulse child here reused Bind and Summon's Self-locked targets, so every
    // summon burned the Arcanist. The merged_arcanum: preset stages the child as
    // its own action — its own targeting, composed by the player.
    if (opts.includes("pulse") && findArcanumChild(caster, arc, "pulse")) {
      log(`skill-effects.summon_arcanum: Quick Summoning grants a free Pulse of "${arc.name}"`);
      try {
        const fr = await applyFreeActionEffect({ effect_kind: "free_action", effect_label: "quick_summoning:pulse", action_ref: "merged_arcanum:pulse", source_label: "Quick Summoning" }, ctx);
        autoPulsed = !!fr?.ok;
      } catch (e) { warn(`skill-effects.summon_arcanum: Quick Summoning free Pulse failed: ${e.message}`); }
    }
    // Consequences, stamped on the merge AE (read by arcanumQuickSummonLock).
    noDismissEffect = opts.length === 2 && !quickSummonKeepsDismissEffect(caster);
    const mergeAe = findMergedArcanumAe(caster);
    const round = Number(ctx.dCombat?.round ?? globalThis.__fudActiveDCombat?.round ?? 0) || 0;
    if (mergeAe) {
      try {
        await mergeAe.update({
          [`flags.${FLAG_NS}.quickSummonOpts`]: opts,
          [`flags.${FLAG_NS}.quickSummonRound`]: round,
          [`flags.${FLAG_NS}.quickSummonNoDismissEffect`]: noDismissEffect,
        });
      } catch (e) { warn(`skill-effects.summon_arcanum: Quick Summoning stamp failed: ${e.message}`); }
    }
  }
  return { ok: true, kind: "summon_arcanum", mode: "summon", arcanum: arc.name, mergeResult: mres,
    quickSummon: qs.owns ? { opts, costReduction: opts.includes("cost") ? qs.costReduction : 0, autoPulsed, noDismissEffect } : null };
}

// A willing dismiss that ONLY unmerges (no dismiss effect): Quick Summoning's
// "both options" summoning, and RAW's "you are free to ignore a dismiss effect".
// Goes through remove_ae (filter_tag arcanum-merge) so creature_loses_status is
// emitted with cause = the Arcanist — Arcane Regeneration (variant) / Arcane
// Circle see it as the willing dismissal it is.
export async function unmergeArcanumNoEffect(ctx) {
  return applyRemoveTaggedAeEffect({ effect_kind: "remove_ae", effect_label: "arcanum:unmerge", filter_tag: "arcanum-merge", target_ref: "self", count: "all" }, ctx);
}

// ── summon_arcanum — the per-option EXECUTOR ───────────────────────────────
// The SELECTION is owned by the open_action_menu (menu_dynamic_source:"arcanum")
// on Bind and Summon — that's the verified pre-card capture + cancel + icons path.
// This kind just performs the chosen option:
//   • summon_target  → doSummonArcanum (debit + merge)
//   • arcanum_action → run the active Arcanum's Pulse/Dismiss child (Dismiss also
//                      removes the merge AE)
// A legacy self-picker path remains for direct invocation / back-compat.
async function applySummonArcanumEffect(row, ctx) {
  const caster = ctx.reactorActor;
  if (!caster) return { ok: false, kind: "summon_arcanum", reason: "no-caster" };

  const summonTarget = String(row.summon_target ?? "").trim();
  if (summonTarget) {
    const arc = listBoundArcana(caster).find(
      (a) => String(a.system?.uniqueId ?? "").trim() === summonTarget || a.id === summonTarget);
    if (!arc) {
      ui.notifications?.warn(`${caster.name}: that Arcanum is no longer bound.`);
      return { ok: true, kind: "summon_arcanum", abort: true, reason: "arcanum-gone" };
    }
    return doSummonArcanum(arc, row, ctx);
  }

  const arcanumAction = String(row.arcanum_action ?? "").trim().toLowerCase();
  if (arcanumAction === "pulse" || arcanumAction === "dismiss") {
    // Legacy route (unreachable from play since B&S gates on ARCANUM_MERGED == 0)
    // — still honour Quick Summoning's dismiss consequences if anything calls it.
    if (arcanumAction === "dismiss") {
      const lock = arcanumQuickSummonLock(caster);
      if (lock.locked) return { ok: true, kind: "summon_arcanum", abort: true, reason: "quick-summoning-locked" };
      if (lock.noEffect) { const ur = await unmergeArcanumNoEffect(ctx); return { ok: true, kind: "summon_arcanum", mode: "unmerge", childResult: ur }; }
    }
    const mergeAe = findMergedArcanumAe(caster);
    const arcanum = mergeAe ? arcanumForMergeAe(caster, mergeAe) : null;
    const child = arcanum ? findArcanumChild(caster, arcanum, arcanumAction) : null;
    if (!child) {
      ui.notifications?.warn(`${caster.name}: no ${arcanumAction} available.`);
      return { ok: true, kind: "summon_arcanum", abort: true, reason: `no-${arcanumAction}` };
    }
    const cres = await runArcanumChild(child, ctx);
    if (arcanumAction === "dismiss" && mergeAe) {
      try { await mergeAe.delete(); }
      catch (e) { warn(`skill-effects.summon_arcanum: failed to remove merge AE "${mergeAe?.name}": ${e.message}`); }
      log(`skill-effects.summon_arcanum: ${caster.name} dismissed "${mergeAe?.name}"`);
    }
    return { ok: true, kind: "summon_arcanum", mode: arcanumAction, child: child.name, childResult: cres };
  }

  // ── Legacy self-picker (back-compat). Bind and Summon now selects via the
  //    open_action_menu dynamic source; this only runs on direct invocation. ──
  const { options, optionRows } = buildArcanumMenuOptions({ ...row, effect_label: row.effect_label ?? "arcanum_control" }, ctx);
  if (!options.some((o) => !o.disabled)) {
    const why = options.find((o) => o.badge)?.badge ?? "no Arcana action available";
    ui.notifications?.warn(`${caster.name}: ${why}.`);
    return { ok: true, kind: "summon_arcanum", abort: true, reason: "no-options" };
  }
  const menuRow = {
    effect_label: row.effect_label ?? "arcanum_control",
    menu_title: findMergedArcanumAe(caster) ? "Arcanum" : "Summon Arcanum",
    menu_subtitle: row.menu_subtitle ?? null, menu_pick_count: 1, skip_when_passive: true,
  };
  const { chosenIndices, cancelled } = await selectMenuPicks(menuRow, ctx, options);
  if (cancelled || !chosenIndices.length) return { ok: true, kind: "summon_arcanum", abort: true, reason: "cancelled" };
  if (ctx?.captureMode) {
    if (!ctx.payload) ctx.payload = {};
    if (!ctx.payload._capturedMenuPicks) ctx.payload._capturedMenuPicks = {};
    ctx.payload._capturedMenuPicks[menuRow.effect_label] = [options[chosenIndices[0]].label];
    return { ok: true, kind: "summon_arcanum", captured: true, selectedLabel: options[chosenIndices[0]].label };
  }
  return applyEffectRow(optionRows[chosenIndices[0]], ctx);
}

async function applyOpenActionMenuEffect(row, ctx) {
  // Free-action mode (legacy reaction-grant.js parity). When `free_mode`
  // is true, the row does NOT show an inline picker; instead it
  // registers a free-action grant on the reactor and spawns a mini-turn
  // via composeAction restricted to `allowed_types`. Used by High Speed,
  // Acceleration, Painful Lesson, Stolen Time, etc.
  if (row.free_mode === true) {
    // A free-action grant is a CONSEQUENCE, not a choice — never fire it from the
    // pre-card capture pass (reachable now that capture descends into options:
    // Elemental Weapon / Nocebo Weapon chain a free_mode menu under each option).
    if (ctx?.captureMode) return { ok: true, kind: "open_action_menu", applied: [], skipped: true, reason: "capture-mode-noop" };
    const { freeActionQueue } = await import("./free-action-queue.js");
    const reactor = ctx.reactorActor;
    if (!reactor) {
      warn(`skill-effects.open_action_menu free_mode: no reactorActor on ctx`);
      return { ok: false, kind: "open_action_menu", reason: "no-reactor" };
    }
    const allowedRaw = String(row.allowed_types ?? "").trim();
    const enabledLabels = allowedRaw
      ? allowedRaw.split(/[,\n]/).map(s => s.trim()).filter(Boolean)
      : [];
    const resolver = buildSkillResolver({
      actor: reactor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
    });
    const checkBonus  = evaluateFormula(row.check_bonus_formula  ?? "", resolver, 0) || 0;
    const damageBonus = evaluateFormula(row.damage_bonus_formula ?? "", resolver, 0) || 0;
    // free_hr_as_zero: the granted free attack treats High Roll as 0 for damage
    // (Hawkeye option b, Soaring Strike-style). Declarative — any free_mode row
    // can set it; threaded to the grant → consumed at Attack COMPUTE.
    const hrAsZero = row.free_hr_as_zero === true || String(row.free_hr_as_zero ?? "").toLowerCase() === "true";
    const sourceLabel = ctx.skill?.name ?? row.effect_label ?? "Free Action";
    freeActionQueue.enqueue({
      reactorActorId:   reactor.id,
      reactorActorUuid: reactor.uuid,
      reactorTokenUuid: ctx.reactorToken?.uuid ?? null,
      enabledLabels, checkBonus, damageBonus, hrAsZero,
      weaponRange: String(row.free_weapon_range ?? "").trim().toLowerCase() || null,
      sourceLabel,
      sourceItemUuid: ctx.skill?.uuid ?? null,
      maxMpCost:             null,    // future: row.max_mp_cost
      lockedTargetTokenUuid: null,    // future: Painful Lesson
      // a summon's action waits behind its summoner's (free-action-queue.js)
      summonerUuid: summonerUuidOf(reactor) || null,
    });
    log(`open_action_menu free_mode: enqueued "${sourceLabel}" request for ${reactor.name} (enabled: ${enabledLabels.join(", ") || "any"}, +${checkBonus} check / +${damageBonus} dmg)`);
    // The queue persists in-memory until drained. FREE_ACTION_WINDOW
    // pops one request at a time, swaps in the reactor's turn snapshot,
    // sets the `freeActions` singleton from the request, and routes to
    // DECLARE so the player composes + commits the free action with
    // bonuses applied. See [[free-actions]].
    return { ok: true, kind: "open_action_menu", freeMode: true, queued: true, applied: [{ actor: reactor.uuid, sourceLabel, enabledLabels, checkBonus, damageBonus }] };
  }

  // Resolve options (refs preferred, inline fallback) via the shared helper —
  // so the apply-click preview (previewReactionMenu) builds the identical list.
  const { options, optionRows } = buildMenuOptions(row, ctx);
  // A DYNAMIC source with nothing PICKABLE is live state, not an authoring error
  // (an Arcanist with no bound Arcanum or too little MP, no clock to push): abort.
  // From pre_activate that drops back to the Action Menu with nothing spent; from
  // an on_activate-only row (Clock Interaction) it only ends the chain early. The
  // legacy summon_arcanum path gives the same answer. A static menu with no
  // options stays a plain failure.
  if (String(row.menu_dynamic_source ?? "").trim() && !options.some((o) => !o.disabled)) {
    const why = options.length ? options.find((o) => o.badge)?.badge ?? "nothing available" : "nothing to choose from";
    ui.notifications?.warn(`${ctx?.reactorActor?.name ?? "This creature"}: ${row.menu_title || "this action"} — ${why}.`);
    return { ok: true, kind: "open_action_menu", abort: true, reason: "no-options" };
  }
  if (!options.length) {
    warn(`skill-effects.open_action_menu: row "${row.effect_label}" has no usable options`);
    return { ok: false, kind: "open_action_menu", reason: "no-options" };
  }

  // Select the option indices (pickCount-driven; harness / cached / passive /
  // interactive). Shared with the apply-click preview (previewReactionMenu).
  const { chosenIndices, cancelled, declined } = await selectMenuPicks(row, ctx, options);
  // A target responder (menu_responder:"target") chose nothing: the menu row
  // SUCCEEDS with no option applied, so the reactor's chain carries on
  // (Reassuring Presence still fills its Brainwave section).
  if (declined && !cancelled && !chosenIndices.length) {
    log(`skill-effects.open_action_menu: row "${row.effect_label}" — responder chose nothing; chain continues`);
    return { ok: true, kind: "open_action_menu", applied: [], reason: "declined", selectedIndices: [], selectedLabels: [], nestedResults: [], abort: false };
  }
  if (cancelled) {
    // Backing out of THIS menu ends its step-back episode too (cap is per menu-open).
    if (ctx) delete ctx[`_menuReprompt:${row.effect_label}`];
    log(`skill-effects.open_action_menu: row "${row.effect_label}" cancelled by user`);
    return { ok: true, kind: "open_action_menu", applied: [], reason: "cancelled", abort: true };
  }

  // Capture mode (pre_activate window): record the chosen option LABELS onto the
  // payload and return WITHOUT dispatching — the options apply for real at
  // RESOLVE, where selectMenuPicks replays these via capturedMenuPicksByLabel.
  if (ctx?.captureMode) {
    if (!ctx.payload) ctx.payload = {};
    if (!ctx.payload._capturedMenuPicks) ctx.payload._capturedMenuPicks = {};
    const labels = chosenIndices.map((i) => options[i].label);
    ctx.payload._capturedMenuPicks[row.effect_label] = labels;
    log(`skill-effects.open_action_menu: capture mode — recorded "${row.effect_label}" → ${labels.join(", ")} (not dispatched)`);
    // DESCEND into the chosen option(s), still in capture mode, so every CHOICE
    // under them (a nested menu, a targeting pick, a prompt, a dice roll) is
    // decided before the card too — not mid-RESOLVE, where cancelling a later
    // menu would already have spent the action (Tinkerer Gadgets → Alchemy →
    // mix → die → effect). Consequence rows are still no-ops (applyEffectRow's
    // CAPTURE_KINDS filter). The option is run under the SAME synthetic label the
    // RESOLVE dispatch below uses, so a nested menu's recorded picks replay by
    // key. Cancelling inside an option steps back: this menu is re-prompted.
    // Dynamic-source menus synthesise their options (Bind and Summon) and keep
    // the old record-only behaviour.
    if (!String(row.menu_dynamic_source ?? "").trim()) {
      for (const idx of chosenIndices) {
        const selectedRow = optionRows[idx];
        if (!selectedRow?.effect_kind) continue;
        const syntheticRow = { ...selectedRow, effect_label: `${row.effect_label ?? "menu"}:${options[idx].label}`, _menuOptionOf: selectedRow.effect_label };
        const sub = await applyEffectRow(syntheticRow, ctx);
        if (sub?.abort && (sub?.reason === "cancelled" || sub?.cancelled)) {
          delete ctx.payload._capturedMenuPicks[row.effect_label];
          clearCapturedUnder(syntheticRow, ctx);
          // Bound the step-back: a non-interactive pick (harness / passive / cached)
          // re-picks the same option, which cancels again — an unbounded recursion.
          const reKey = `_menuReprompt:${row.effect_label}`;
          ctx[reKey] = (ctx[reKey] ?? 0) + 1;
          if (ctx[reKey] > 8) {
            warn(`skill-effects.open_action_menu: capture — "${row.effect_label}" re-prompted ${ctx[reKey]}× — giving up`);
            return { ok: true, kind: "open_action_menu", applied: [], reason: "cancelled", abort: true };
          }
          log(`skill-effects.open_action_menu: capture — option "${options[idx].label}" cancelled; re-prompting "${row.effect_label}"`);
          return applyOpenActionMenuEffect(row, ctx);
        }
        if (sub?.abort) return { ...sub, kind: sub.kind ?? "open_action_menu" };
      }
    }
    // The pick completed without a cancel: this menu-open's step-back episode is
    // over, so the re-prompt cap starts fresh the next time it is opened.
    delete ctx[`_menuReprompt:${row.effect_label}`];
    return { ok: true, kind: "open_action_menu", captured: true, selectedLabels: labels };
  }

  // Dispatch each chosen option in pick order. Refs path: the referenced row
  // IS the dispatch row. Inline path: the inline option object IS the row.
  const nestedResults = [];
  let anyAbort = false;
  for (const idx of chosenIndices) {
    const selectedRow = optionRows[idx];
    if (!selectedRow?.effect_kind) {
      warn(`skill-effects.open_action_menu: option "${options[idx].label}" missing effect_kind`);
      continue;
    }
    // Stamp a traceable label without mutating the source row.
    const syntheticRow = {
      ...selectedRow,
      effect_label: `${row.effect_label ?? "menu"}:${options[idx].label}`,
      // The option's REAL label — a targeting row resolves / captures under it
      // (the synthetic label matches no row: "Command an existing Phantasm" warned
      // no-row and picked nothing).
      _menuOptionOf: selectedRow.effect_label,
    };
    log(`skill-effects.open_action_menu: row "${row.effect_label}" → option "${options[idx].label}" (${syntheticRow.effect_kind})`);
    const sub = await applyEffectRow(syntheticRow, ctx);
    nestedResults.push(sub);
    if (sub.abort) { anyAbort = true; break; }
  }

  return {
    ok: nestedResults.length > 0 && nestedResults.every((s) => s.ok),
    kind: "open_action_menu",
    // Plural results for multi-pick; singular aliases kept for back-compat.
    selectedIndices: chosenIndices,
    selectedLabels: chosenIndices.map((i) => options[i].label),
    nestedResults,
    selectedIndex: chosenIndices[0] ?? -1,
    selectedLabel: chosenIndices.length ? options[chosenIndices[0]].label : null,
    nestedResult: nestedResults[0] ?? null,
    abort: anyAbort,
  };
}

// ── free_action ──────────────────────────────────────────────────────────
//
// Perform ONE free turn-action — no option menu (contrast open_action_menu,
// which is the Hinder/Hawkeye-style CHOICE picker). Reuses the SAME free-action
// queue + FREE_ACTION_WINDOW + bonus machinery as open_action_menu's free_mode,
// so it inherits snapshot-swap, check/damage bonuses, HR-as-0, and "free action
// doesn't consume the turn". The one addition is a `preset` on the request: when
// `action_ref` names a SPECIFIC action (a skill name, or "self" = the carrier
// skill), DECLARE skips composeAction and stages that exact action directly,
// then flows normally through TARGET → COMPUTE → RESOLVE (so targeting + Confirm
// happen by role — GM picks/auto, owner gets the picker).
//
// `action_ref` forms:
//   - "self"                       → re-perform the carrier skill (Blazing Sweep
//                                     repeats itself).
//   - a skill/item NAME on the actor → perform that exact skill (preset).
//   - an action TYPE or comma-list  → no preset; behaves like free_mode (compose
//     ("Attack" / "Attack,Hinder")    filtered by type). Lets the player choose
//                                     the specific action within those types.
// Bonus fields mirror free_mode: check_bonus_formula / damage_bonus_formula /
// free_hr_as_zero / max_mp_cost. `target_ref` (optional) locks the action's
// targets (e.g. Counterattack → the triggering attacker); empty → picked at TARGET.
const FREE_ACTION_TYPES = new Set([
  "attack", "skill", "spell", "guard", "hinder", "study", "equipment", "item", "objective",
]);

async function applyFreeActionEffect(row, ctx) {
  const { freeActionQueue } = await import("./free-action-queue.js");
  const reactor = ctx.reactorActor;
  if (!reactor) {
    warn(`skill-effects.free_action: no reactorActor on ctx`);
    return { ok: false, kind: "free_action", reason: "no-reactor" };
  }
  // A Chain re-fires automatic reactions on every strike, but a free action is
  // granted once per target per action — on that target's first event; the
  // repeats carry `chainRepeat` (see dispatchReactionMenu). User rule, 2026-10-29.
  if (ctx?.payload?.chainRepeat) {
    log(`skill-effects.free_action: skipped on a repeat Chain event (strike ${ctx.payload.chainStrike ?? "?"}) — once per action`);
    return { ok: true, kind: "free_action", skipped: "chain-repeat" };
  }

  // performer_ref — the ACTOR that performs the granted free action. Default =
  // the reactor (the reaction's bearer). When set, the free action is granted to
  // a RESOLVED ally instead (Glowstick: "an ally other than yourself performs a
  // free Magichant/Dance"). Re-points the enqueued request's reactor fields + the
  // skill resolver + the compose picker's candidate list (which reads the enqueued
  // reactorActor's items). The free-action queue/window drain by request, not by
  // whose turn it is, so an off-turn ally performs it just like a Counterattacker.
  let performer = reactor;
  let performerToken = ctx.reactorToken ?? null;
  const performerRefRaw = String(row.performer_ref ?? "").trim();
  if (performerRefRaw) {
    try {
      const pr = await resolveTargetRef(performerRefRaw, ctx);
      const tok = pr.ok ? pr.tokens?.[0] : null;
      const tokDoc = tok?.document ?? tok ?? null;
      const pActor = tokDoc?.actor ?? tok?.actor ?? null;
      if (pActor) { performer = pActor; performerToken = tokDoc; }
      else {
        // 🩸 ABORT, never fall back to the reactor. Silently retargeting the grant
        // was permissive in the worst direction: an author who NAMES a performer
        // never means "give it to the reaction's bearer instead". Birth of the
        // Cruel grants its Minion an action at Keren's turn end — with the old
        // fallback, a turn where the Minion was off-field handed KEREN a free
        // Attack/Skill every round, reported as success. The same hole sat under
        // Create Phantasm: Numen (own_numen) and Glowstick (glowstick_ally).
        // A BLANK performer_ref still means "the reactor" — that default is
        // untouched; only a set-and-unresolved ref fails now, and it fails closed.
        warn(`skill-effects.free_action: performer_ref "${performerRefRaw}" resolved no actor — ABORTING the grant (not defaulting to the reactor)`);
        return { ok: false, kind: "free_action", reason: "performer-unresolved" };
      }
    } catch (e) {
      warn(`skill-effects.free_action: performer_ref "${performerRefRaw}" resolve threw`, e);
      return { ok: false, kind: "free_action", reason: "performer-resolve-threw" };
    }
  }

  const resolver = buildSkillResolver({
    actor: performer, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
  });
  const checkBonus  = evaluateFormula(row.check_bonus_formula  ?? "", resolver, 0) || 0;
  const damageBonus = evaluateFormula(row.damage_bonus_formula ?? "", resolver, 0) || 0;
  const hrAsZero = row.free_hr_as_zero === true || String(row.free_hr_as_zero ?? "").toLowerCase() === "true";
  // max_mp_cost is a FORMULA (Bimagus #1: "20 + MP_SPENT_THIS_TURN"; Bimagus #2:
  // "AE_CHARGES_BIMAGUS" — the half-of-first cap stashed in the AE charge). A
  // bare number still parses (a constant evaluates to itself). Empty = no cap;
  // a parse failure also degrades to no cap. Floored at 0.
  const mpRaw = String(row.max_mp_cost ?? "").trim();
  let maxMpCost = null;
  if (mpRaw !== "") {
    const evald = Number(evaluateFormula(mpRaw, resolver, NaN));
    maxMpCost = Number.isFinite(evald) ? Math.max(0, Math.floor(evald)) : null;
  }
  // free_of_cost — the granted action pays NO resource cost (RAW Bimagus:
  // "perform Spell action FREE … spells cost no MP"). Threaded onto the grant;
  // the Skill/Spell RESOLVE branch passes skipCost when it's set. The
  // max_mp_cost cap still gates WHICH spell is eligible (by printed cost).
  const freeOfCost = row.free_of_cost === true || String(row.free_of_cost ?? "").trim().toLowerCase() === "true";

  // free_weapon_range — restrict the granted Attack to a weapon RANGE CLASS
  // ("melee" / "ranged"). RAW shapes like Counterattack ("this attack must be a
  // melee attack") and Bullet Break could not be expressed before: action_ref is
  // a TYPE filter and allowed_skill_refs only reaches the Skill/Spell picker,
  // never the Attack path's weapon selection. Declarative and general — any
  // grant can set it; composeAttack filters the weapon picker to matching
  // weapons. ⚠ PLAYER compose only so far — the NPC compose path and the AI
  // fallback do not read it. Empty = unrestricted (unchanged).
  const weaponRange = String(row.free_weapon_range ?? "").trim().toLowerCase() || null;

  // Optional locked targets.
  let presetTargetTokenUuids = null;
  if (String(row.target_ref ?? "").trim()) {
    try {
      const tr = await resolveTargetRef(row.target_ref, ctx);
      {
        // Q1: a target_ref that resolves to NOTHING (a Nox Servant dropped from a direct ref, a dead
        // pick) must not yield an UNLOCKED grant; a lock the performer may not target is refused too.
        const verdict = lockedGrantVerdict(tr, performer, { dCombat: ctx.dCombat ?? null });
        if (verdict.refuse) {
          log(`skill-effects.free_action: "${row.effect_label ?? "?"}" NOT granted - ${verdict.why === "untargetable" ? `locked target ${(verdict.token.document ?? verdict.token).name ?? "?"} is not targetable by ${performer.name}` : `target_ref "${row.target_ref}" resolved no targets (grant would be unlocked)`}`);
          await notifyGrantRefused(performer, refusalMessage(verdict, grantDisplayName(row, ctx), performer), { sim: refusalUnattended() });
          return { ok: true, kind: "free_action", skipped: "locked-target-untargetable" };
        }
        presetTargetTokenUuids = tr.tokens.map((t) => t.uuid ?? t.document?.uuid).filter(Boolean);
      }
    } catch (e) { warn(`skill-effects.free_action: target_ref "${row.target_ref}" resolve threw`, e); }
  }

  // Resolve action_ref → a specific item (preset) OR a type filter.
  const ref = String(row.action_ref ?? "").trim();
  let presetItem = null;
  let enabledLabels = [];
  let copiedItem = false;
  if (ref.toLowerCase() === "self") {
    presetItem = ctx.skill ?? null;
  } else if (ref.toLowerCase() === "container") {
    // The carrier passive's CONTAINER item — "perform an Attack with THIS weapon"
    // from a weapon's (Passive) (Moon Dancer Chakram's swap-out throw). Resolved on
    // the carrier's own actor, so refine prefixes ("+2 …") and renames don't matter.
    const cid = String(ctx.skill?.system?.container ?? "").trim();
    presetItem = (cid && ctx.skill?.parent?.items?.get?.(cid)) || null;
    if (!presetItem) warn(`skill-effects.free_action: action_ref "container" — ${ctx.skill?.name ?? "?"} has no container item on its actor`);
  } else if (ref.toLowerCase() === "trigger_item") {
    // Copycat (2026-11-25): perform the consumable the TRIGGER's Item action used,
    // as a copy — "create" mode at 0 IP, so nothing is taken from anyone's bag.
    // The used carrier may already be gone (last one consumed), so fall back to
    // the world item of the same name.
    const p = ctx.payload ?? {};
    let src = null;
    try { src = p.sourceItemUuid ? await fromUuid(p.sourceItemUuid) : null; } catch { src = null; }
    if (!src && p.sourceItemName) {
      const want = String(p.sourceItemName).trim().toLowerCase();
      src = game.items?.find?.((i) => !i.system?.container
        && String(i.name ?? "").trim().toLowerCase() === want
        && String(i.system?.props?.item_type ?? "").toLowerCase() === "consumable") ?? null;
    }
    presetItem = src;
    copiedItem = !!src;
    if (!src) warn(`skill-effects.free_action: action_ref "trigger_item" — the used item could not be found (${p.sourceItemName ?? p.sourceItemUuid ?? "no item on the trigger"})`);
  } else if (ref.toLowerCase().startsWith("merged_arcanum:")) {
    // Dynamic preset: perform a child of the performer's CURRENTLY-MERGED Arcanum, by
    // arcanum_role. `merged_arcanum:dismiss` stages that Arcanum's Dismiss child; general
    // across every Arcanum (resolved via the live merge AE → its container → the role child),
    // so a shared merge-AE reaction can offer "dismiss the merged Arcanum" without naming a
    // specific skill. No merged Arcanum (or no such child) → no preset → warn + no-op.
    const role = ref.slice("merged_arcanum:".length).trim().toLowerCase();
    // Quick Summoning's dismiss consequences (arcanumQuickSummonLock): a locked
    // merge refuses the willing dismiss outright; an effect-less summoning
    // dismisses by a plain unmerge (remove_ae → creature_loses_status) instead
    // of staging the Dismiss child, whose action IS the dismiss effect.
    if (role === "dismiss") {
      const lock = arcanumQuickSummonLock(performer);
      if (lock.locked) {
        ui.notifications?.info?.(`${performer.name}: Quick Summoning — this Arcanum can't be dismissed until the start of your next turn.`);
        log(`skill-effects.free_action: merged_arcanum:dismiss refused — Quick Summoning lock on ${performer.name}`);
        return { ok: true, kind: "free_action", applied: [], reason: "quick-summoning-locked" };
      }
      if (lock.noEffect) {
        const ur = await unmergeArcanumNoEffect({ ...ctx, resolvedTargets: new Map(), reactorActor: performer, reactorToken: performerToken ?? performer.getActiveTokens?.()?.[0]?.document ?? null });
        log(`skill-effects.free_action: merged_arcanum:dismiss → plain unmerge (Quick Summoning: no dismiss effect this summoning)`);
        // This runs inside the turn-edge window's ASK pass, which comes AFTER
        // that window's settle — so the creature_loses_status the unmerge just
        // queued would otherwise sit in the ledger until the NEXT creature's
        // window settles it (wrong turn: ON_MY_TURN 0, Crisis re-read later).
        // Settle it now, while this is still the Arcanist's window. (The
        // effect-dismiss route needs no help: the staged Dismiss child is a real
        // action, and its RESOLVE settles.)
        try {
          const dir = ctx.director ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
          if (dir?.ctx && (dir.ctx._postResolveTriggers ?? []).length) {
            const { settleInstance } = await import("./instance-settle.js");
            await settleInstance(dir, { reason: "arcanum-unmerge" });
          }
        } catch (e) { warn("skill-effects.free_action: settle after unmerge threw", e); }
        return { ok: true, kind: "free_action", applied: ur?.applied ?? [], unmerged: true, reason: "quick-summoning-no-effect" };
      }
    }
    const mergeAe = findMergedArcanumAe(performer);
    const mergedArc = mergeAe ? arcanumForMergeAe(performer, mergeAe) : null;
    presetItem = mergedArc ? findArcanumChild(performer, mergedArc, role) : null;
    if (!presetItem) warn(`skill-effects.free_action: action_ref "merged_arcanum:${role}" — no merged Arcanum / no ${role} child on ${performer.name}`);
  } else if (ref) {
    const parts = ref.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const allTypes = parts.length > 0 && parts.every((p) => FREE_ACTION_TYPES.has(p.toLowerCase()));
    if (allTypes) {
      // Type-filter path — identical to open_action_menu free_mode.
      enabledLabels = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
    } else {
      // Skill-name path — find the named item on the reactor.
      const wanted = parts[0].toLowerCase();
      presetItem = (performer.items?.find?.((i) => String(i.name ?? "").trim().toLowerCase() === wanted)) ?? null;
      if (!presetItem) warn(`skill-effects.free_action: action_ref "${parts[0]}" — no matching item on ${performer.name}`);
    }
  }

  // Build the preset bundle for a specific action (skill name / self).
  let preset = null;
  if (presetItem) {
    let kind = "Skill";
    try {
      const { getRuntimeActionView } = await import("./skill-recipes.js");
      kind = getRuntimeActionView(presetItem).kind || "Skill";
    } catch (e) { warn(`skill-effects.free_action: getRuntimeActionView threw for ${presetItem.name}`, e); }
    const targetUuids = presetTargetTokenUuids ?? undefined;
    if (copiedItem) {
      // `copy_pays_ip` (Copycat, 2026-11-25 balance): the copy costs the item's IP,
      // debited by the Item TARGET step's "create" cost (affordability-gated there).
      const paysIp = row.copy_pays_ip === true || String(row.copy_pays_ip ?? "").toLowerCase() === "true";
      const ipCost = paysIp ? (Number.parseInt(String(presetItem.system?.props?.ip_cost ?? "0"), 10) || 0) : 0;
      preset = { command: "Item", skillUuid: presetItem.uuid, sourceItemUuid: presetItem.uuid,
        itemMode: "create", itemCost: ipCost, targetUuids };
    } else if (kind === "Attack") {
      preset = { command: "Attack", attackMode: "npc", npcAttackItemUuid: presetItem.uuid, targetUuids };
    } else if (kind === "Spell") {
      preset = { command: "Spell", skillUuid: presetItem.uuid, sourceItemUuid: presetItem.uuid, targetUuids };
    } else if (kind === "Skill") {
      preset = { command: "Skill", skillUuid: presetItem.uuid, sourceItemUuid: presetItem.uuid, targetUuids };
    } else {
      preset = { command: kind, skillUuid: presetItem.uuid, targetUuids };
    }
    // A preset autocast is an ENGINE-staged action (the exact skill is already
    // determined). Its obvious (self / all) target set should auto-resolve at
    // TARGET without the post-c43c1d33 locked Confirm — there's no player to
    // acknowledge a forced Unleash (Explosive Entrance) re-casting itself at
    // "All Enemy". The action-level twin of ctx._skipTargetConfirm (2ff6e919);
    // honored in resolveActionTargets' obvious-set branch only, so a genuine
    // pick (One Enemy / pool > count) still prompts.
    preset.skipTargetConfirm = true;
    // What the target picker shows: nothing else on screen says this is the free
    // action, or what it does (the panel would otherwise still hold whatever
    // opened the free action, e.g. the summon that granted a free Pulse).
    // Words only: never let them stop the free action.
    try {
      preset.presentation = freeActionPresentation(presetItem, performer, {
        source: String(row.source_label ?? ctx.skill?.name ?? "").trim(), freeOfCost,
      });
    } catch (e) { warn(`skill-effects.free_action: presentation threw for ${presetItem.name}`, e); }
    // Keep the grant's type filter consistent with the preset command.
    enabledLabels = [preset.command];
  }

  // Optional skill allow-list — restrict a COMPOSE-style free action's Skill/Spell
  // menu to a specific set of skills (by NAME or by UUID). The reusable seam behind
  // "perform a <subset> action as a free action" (Matador's Counter Pass → only
  // Passes). Comma/newline list; matched case-insensitively against each candidate's
  // name AND uuid in the picker. Empty = no restriction (any skill of the enabled type).
  let allowedSkillRefs = String(row.allowed_skill_refs ?? "")
    .split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  // `exclude_skill_refs` — names to drop from the allow-list, plus
  // `remembered:<AE name>` = the action that AE remembered (Moonlight Dancer
  // Robe: the extra Dance "must differ from your first" → remembered:Dancing).
  // Resolved HERE into an explicit name list over the reactor's own skills, so
  // the picker, compose and autopilot keep reading one plain allow-list.
  {
    const ex = new Set();
    for (const r of String(row.exclude_skill_refs ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const m = r.match(/^remembered:(.+)$/i);
      if (m) {
        const ae = reactor.effects?.find?.((e) => e.name === m[1].trim());
        const v = String(ae?.flags?.[FLAG_NS]?.rememberedAction ?? "").trim();
        if (v) ex.add(v.toLowerCase());
      } else ex.add(r.toLowerCase());
    }
    if (ex.size && allowedSkillRefs.length) {
      const names = new Set(), tags = new Set();
      for (const r of allowedSkillRefs) {
        const s = r.toLowerCase();
        if (s.startsWith("tag:")) tags.add(s.slice(4).trim()); else names.add(s);
      }
      allowedSkillRefs = (reactor.items?.contents ?? [...(reactor.items ?? [])])
        .filter((i) => {
          const n = String(i.name ?? "").trim().toLowerCase();
          if (ex.has(n)) return false;
          if (names.has(n)) return true;
          const t = String(i.system?.props?.skill_tags ?? "").split(/[\s,]+/).map((x) => x.trim().toLowerCase().split("@")[0]);
          return t.some((x) => tags.has(x));
        })
        .map((i) => i.name);
      // Everything excluded → keep an impossible ref so the grant stays restricted.
      if (!allowedSkillRefs.length) allowedSkillRefs = ["(none)"];
    }
  }

  // element_override — force the spawned action's damage element (Ripples: "all
  // its damage becomes of the same type dealt by your ally"). The literal
  // `trigger_element` resolves to the trigger payload's element (the ally's damage
  // type); any other value is taken as a literal element. Empty = no override.
  // Generic knob: reusable by any free-action attack that changes element.
  const eoRaw = String(row.element_override ?? "").trim().toLowerCase();
  let elementOverride = null;
  if (eoRaw === "trigger_element" || eoRaw === "payload_element") {
    elementOverride = String(ctx.payload?.element ?? "").trim().toLowerCase() || null;
  } else if (eoRaw) {
    elementOverride = eoRaw;
  }

  // on_hit_effect_refs — effect_label(s) on THIS (the granting) skill's effect_table
  // to run AFTER the spawned attack RESOLVES, against its struck targets
  // (hit_action_targets). Gated on a hit at the RESOLVE site. Ripples ends all
  // "hex" AEs on the struck enemy via a remove_tagged_ae row. Generic on-hit rider
  // for a spawned free attack — the source skill declares the effect, no engine
  // logic per skill.
  const onHitEffectRefs = String(row.on_hit_effect_refs ?? "")
    .split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

  // An AE carrier has no ctx.skill (Paladin Armor's transfer AE): its row names
  // itself with source_label, else the window showed the raw effect_label.
  const sourceLabel = ctx.skill?.name ?? (String(row.source_label ?? "").trim() || row.effect_label) ?? "Free Action";
  // free_anim_ref — "<skill>#<variant>": the granted attack plays THAT skill's animation_script instead of the weapon's
  // (Gourmet Strike: the dish rides the attack). <skill> = "self" (the granting skill), a NAME on the performer, or an
  // Item UUID. {var} in the variant = that chain var (the plan the chain already made). Blank = the weapon's own animation.
  let animRef = null;
  {
    const raw = String(row.free_anim_ref ?? "").trim();
    if (raw) {
      const at = raw.indexOf("#"), ref = (at >= 0 ? raw.slice(0, at) : raw).trim();
      const cv = ctx.payload?._chainVars ?? {};
      const variant = at >= 0 ? raw.slice(at + 1).replace(/\{([a-z0-9_]+)\}/gi, (_m, k) => String(cv[k] ?? cv[k.toLowerCase()] ?? "")).trim() || null : null;
      const skillUuid = ref === "self" ? (ctx.skill?.uuid ?? null) : /Item\./.test(ref) ? ref : (performer.items?.getName?.(ref)?.uuid ?? null);
      if (skillUuid) animRef = { skillUuid, variant };
      else warn(`skill-effects.free_action: free_anim_ref "${raw}" names no skill — the weapon's own animation plays`);
    }
  }
  const request = {
    reactorActorId:   performer.id,
    reactorActorUuid: performer.uuid,
    reactorTokenUuid: performerToken?.uuid ?? ctx.reactorToken?.uuid ?? null,
    enabledLabels, checkBonus, damageBonus, hrAsZero, freeOfCost, weaponRange,
    sourceLabel,
    sourceItemUuid: ctx.skill?.uuid ?? null,
    // the reaction trigger that granted it (Counterattack: hit or missed picks the animation)
    sourceTrigger: ctx.reactionTrigger ?? null,
    maxMpCost,
    // Forced target (e.g. Counter Pass "must target the triggering enemy"): the
    // first token resolved from row.target_ref. Carried to the grant so the
    // composed action can pre-target it. null when the row sets no target_ref.
    lockedTargetTokenUuid: presetTargetTokenUuids?.[0] ?? null,
    // Skill menu allow-list (compose-style only). Empty array = unrestricted.
    allowedSkillRefs: allowedSkillRefs.length ? allowedSkillRefs : null,
    // Rider knobs (Ripples): force the spawned attack's element + run on-hit
    // effect refs from THIS skill after it resolves. Both null/empty when unset.
    elementOverride,
    onHitEffectRefs: onHitEffectRefs.length ? onHitEffectRefs : null,
    // free_no_damage — "this attack deals no damage" (Symbolism's free attack): every hit
    // ends at 0 like a ×0 reaction op, and later damage bonuses are skipped.
    noDamage: isTruthyRowFlag(row.free_no_damage),
    // free_no_multi — "this attack cannot gain Multi" (Reaper's Cross Reaping): one target whatever the weapon says,
    // and no add_target reaction (Barrage) may widen it. Two-weapon is already off on every free attack.
    noMulti: isTruthyRowFlag(row.free_no_multi),
    // free_multi — "this attack gains Multi N" (Reaper's Spirit Cleaver): the weapon's target text becomes up to N.
    multiTargets: Math.max(0, Math.floor(Number(row.free_multi) || 0)) || null,
    // free_action_keywords — inherent action keywords the granted attack gains ("execute": Executioner's Gallow).
    actionKeywords: String(row.free_action_keywords ?? "").trim() || null,
    animRef,
    // The choices this chain already made, for the on-hit effect refs (which symbol to stamp).
    carryVars: ctx.payload?._chainVars && onHitEffectRefs.length ? { ...ctx.payload._chainVars } : null,
    preset,                                    // null = compose; set = staged directly in DECLARE
    // chain: this free action is a CHAIN strike, not a "free attack" — it
    // BYPASSES preventFreeAttack (a "no Free Attacks" debuff must not stop a
    // Chain N attack). freeActions.get/set honor this flag. Default false.
    chain: row.chain === true || String(row.chain ?? "").trim().toLowerCase() === "true",
    // A free_action grant IS a "free attack" (Core p.69: no two-weapon fighting
    // on one). open_action_menu free_mode grants are extra ACTIONS (High Speed)
    // and do not set this, so they keep two-weapon.
    freeAttack: true,
    // A follow-up to a spell the performer just finished runs after the reactions
    // to that spell (see free-action-queue.js nextIndex).
    afterReactions: ctx.reactionTrigger === "creature_completes_spell",
    // A companion acts after its user: a summon's action waits while its
    // summoner still has one queued (free-action-queue.js; the Fairy vs Hina's
    // Acceleration at turn end, 12-05).
    summonerUuid: summonerUuidOf(performer) || null,
  };

  // A summon with no turn of its own (Birth of the Cruel's Minion) under
  // Quicken or Delay acts at the END of its phase instead of right now (user
  // ruling, 2026-11-09): the request is held on the combat and released by the
  // standalone window when that phase ends. Without either status — or with
  // both — it acts right after the turn that granted it, as before.
  const held = holdSummonFreeAction({ request, ctx, reactor, performer, performerToken, chain: request.chain });
  if (held) {
    return { ok: true, kind: "free_action", queued: true, held: true, freeMode: true, applied: [{ actor: performer.uuid, sourceLabel, enabledLabels, held: held.tier > 0 ? "quicken" : "delay" }] };
  }

  freeActionQueue.enqueue(request);
  if (ctx.reactionTrigger === "creature_completes_spell") log(`free_action: "${sourceLabel}" waits for the reactions to the spell`);
  log(`free_action: enqueued "${sourceLabel}" for ${performer.name} — ${preset ? `preset ${preset.command} (${presetItem?.name})` : `compose [${enabledLabels.join(", ") || "any"}]`} (+${checkBonus} check / +${damageBonus} dmg)`);
  return { ok: true, kind: "free_action", queued: true, freeMode: true, applied: [{ actor: performer.uuid, sourceLabel, enabledLabels, checkBonus, damageBonus, preset: preset ? preset.command : null }] };
}

// Hold a free action for a turn-less summon under Quicken/Delay (see the call
// site in applyFreeActionEffect). Returns the held entry, or null when the
// action should be queued now. Only a summon GRANTED an action by someone else
// (its summoner) qualifies — a creature's own free action (a guest's Late Actor)
// already has its place in the round. Phantasms act inside their summoner's
// own action, and Chain strikes are part of the action that triggered them.
function holdSummonFreeAction({ request, ctx, reactor, performer, performerToken, chain }) {
  try {
    if (chain) return null;
    const dc = ctx?.dCombat
      ?? ctx?.director?.dCombat
      ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()?.dCombat
      ?? null;
    if (!dc?.started || dc.ended || typeof dc.holdSummonAction !== "function") return null;
    if (!performer || performer === reactor || performer.uuid === reactor?.uuid) return null;
    const tokDoc = performerToken?.document ?? performerToken ?? null;
    const flags = tokDoc?.flags?.["fabula-ultima-companion"] ?? {};
    if (!flags.isSummon || flags.isPhantasm) return null;
    const c = dc.combatants.find((x) => x.tokenUuid === tokDoc?.uuid) ?? null;
    if (!c || Number(c.turnsPerRound) > 0) return null;
    const tier = dc.speedTierOf(c);
    if (!tier) return null;
    // The phase of the turn that granted it (the summoner's, locked at its
    // turn start), so "end of the Quicken phase" means THIS round's when the
    // summoner was Quickened too.
    const reactorTokUuid = ctx?.reactorToken?.uuid ?? ctx?.reactorToken?.document?.uuid ?? null;
    const src = dc.combatants.find((x) => (reactorTokUuid && x.tokenUuid === reactorTokUuid) || x.actorUuid === reactor?.uuid) ?? null;
    return dc.holdSummonAction({
      request, tier, performerTokenUuid: tokDoc.uuid, name: performer.name,
      sourcePhase: src ? dc.speedTierOf(src) : undefined,
    });
  } catch (e) {
    warn("skill-effects.free_action: summon hold check threw — acting now", e);
    return null;
  }
}

function freeActionPresentation(item, performer, { source = "", freeOfCost = false } = {}) {
  const p = item.system?.props ?? {};
  const name = shortSkillName(item, performer);
  const target = String(p.skill_target ?? "").trim().replace(/^-$/, "");
  let free = freeOfCost;
  if (!free && !String(p.cost ?? "").trim().replace(/^-$/, "")) {
    const ref = String(p.on_activate_effect_ref ?? "").trim();
    const ac = ref ? analyzeChainCost(p.effect_table ?? {}, ref, performer, item) : null;
    free = !ac?.ok || !Object.values(ac.debit ?? {}).some((n) => Number(n) > 0);
  }
  return {
    prompt: `Free ${name} targets`,
    card: {
      key: `free|${item.uuid}`, name, kind: `Free ${name}`, img: item.img ?? null,
      chips: [...(target ? [{ text: target, tone: "tag" }] : []), ...(free ? [{ text: "Free", tone: "tag" }] : [])],
      body: `<p>${source ? `From ${escapeMenuHtml(source)}. ` : ""}This does not use your action.</p>${stripUsesYourAction(p.description)}`,
    },
  };
}
// A description may open by saying it uses your action (Pulse). A free action does
// not, so anything showing that skill AS a free action drops the sentence.
export function stripUsesYourAction(html) {
  return String(html ?? "").replace(/^(\s*<p>\s*)(?:<(strong|b|em)>)?\s*(?:Uses your action|Spend your action [^.<]*)\.\s*(?:<\/\2>)?\s*/i, "$1");
}

// ── save_check ──────────────────────────────────────────────────────────────
//
// How many `save_tiers` buckets a single row may declare. Matches the
// save_tier_1..save_tier_N target sources registered in skill-targeting.js —
// raising one without the other silently strands the extra tiers.
export const SAVE_TIER_MAX = 8;
//
// Each creature in `target_ref` rolls a Difficulty-Level Check (via the legacy
// ONI.CheckRequester UI — interactive player rolls with Trait/Bond invokes); the
// creatures that FAIL are recorded on ctx so the `save_failed_targets` target
// source routes follow-up effects to them. Mirrors FU "all enemies roll a DL X
// 【A】+【B】 Check; on a failure they suffer …".
//
// Author shape (effect_table row):
//   { effect_label, effect_kind: "save_check",
//     target_ref: "action_targets",          // who rolls (default action_targets)
//     save_attr1: "mig", save_attr2: "wlp",  // the two Check attributes
//     save_dl:    "15",                        // Difficulty Level (number OR formula)
//     save_mode:  "interactive",               // "interactive" (default) | "silent"
//     save_tiers: "16,14,12,10,8,6" }          // optional MAGNITUDE buckets
//
// Runs at RESOLVE (on_activate / chain), AFTER the Action Card is confirmed — so a
// Protect-style redirect has already mutated the target set and the roll lands on
// the FINAL slots. A target with no returned result (offline / no client) defaults
// to FAIL (RAW: a save you don't make, you fail).
//
// ── save_tiers: consequences that scale with HOW BADLY you rolled ────────────
// Plain save_check is binary — pass or fail. `save_tiers` additionally buckets
// each target by its roll TOTAL (CheckRequester already returns it; this handler
// used to discard it). Thresholds are CUMULATIVE and descending, so a target sits
// in every tier its total falls at or below:
//
//   save_tiers: "16,14,12,10,8,6"   → rolled 15 ⇒ tier 1 only
//                                     rolled  9 ⇒ tiers 1-4
//                                     rolled  3 ⇒ tiers 1-6
//
// Each tier is exposed as its own target source (`save_tier_1` … `save_tier_8`),
// so N follow-up rows aimed at successive tiers land N consequences on the worst
// roller and one on the luckiest. Carlbero's Stinky Breath: six apply_ae rows
// drawing from Basic / Denial / Rot pools — the lower you roll, the more of the
// Bad Breath you eat.
//
// A target occupying several slots is bucketed on its WORST (lowest) total, which
// matches the failure-multiplicity rule above: extra exposure never helps you.
// An unrunnable check (no CheckRequester / it threw / no result for a slot) puts
// the target in EVERY tier — the same "a save you don't make, you fail" direction
// the binary pools already take, carried through to magnitude.
async function applySaveCheckEffect(row, ctx) {
  const targetRef = String(row.target_ref ?? "action_targets").trim() || "action_targets";
  let tokens = [];
  try {
    const tr = await resolveTargetRef(targetRef, ctx);
    if (tr.ok && Array.isArray(tr.tokens)) tokens = tr.tokens;
  } catch (e) { warn(`save_check: target_ref "${targetRef}" resolve threw`, e); }

  // Descending, de-duplicated tier thresholds. Blank/absent → no tier pools, and
  // the handler behaves exactly as it did before save_tiers existed.
  const tierThresholds = String(row.save_tiers ?? "")
    .split(/[,;|]/).map((s) => Number(String(s).trim()))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a)
    .slice(0, SAVE_TIER_MAX);

  // Reset pools so a re-run / empty set doesn't leak a prior result.
  ctx.saveFailedTargetUuids = [];
  ctx.saveFailedTokenUuids  = [];
  ctx.savePassedTargetUuids = [];
  ctx.saveTierTokenUuids    = tierThresholds.map(() => []);
  if (!tokens.length) {
    log(`save_check: no targets for "${row.effect_label}"`);
    return { ok: true, kind: "save_check", failed: [], passed: [] };
  }

  // Per-SLOT actor list — deliberately NOT deduped. The same actor can occupy
  // multiple target slots (a Protector who redirects an ally's slot onto
  // themselves while already targeted rolls a save for EACH exposure, per FU
  // rules). One entry per slot → CheckRequester opens one panel per slot.
  // actorToToken keeps the first token per actor so the failed pool (a per-token
  // effect set) resolves back to a token.
  const actorToToken = new Map();
  const slotActorUuids = [];
  const slotCount = new Map();
  for (const tok of tokens) {
    const a = tok.actor; if (!a) continue;
    const tokUuid = tok.document?.uuid ?? tok.uuid ?? null;
    slotActorUuids.push(a.uuid);
    slotCount.set(a.uuid, (slotCount.get(a.uuid) ?? 0) + 1);
    if (!actorToToken.has(a.uuid)) actorToToken.set(a.uuid, tokUuid);
  }
  const uniqueActorUuids = [...slotCount.keys()];

  const attrA = (String(row.save_attr1 ?? "mig").trim().toUpperCase()) || "MIG";
  const attrB = (String(row.save_attr2 ?? "wlp").trim().toUpperCase()) || "WLP";
  let dl = 10;
  try {
    const resolver = buildSkillResolver({ actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    dl = Number(evaluateFormula(String(row.save_dl ?? "10"), resolver, 10)) || 10;
  } catch (e) { warn(`save_check: save_dl eval threw`, e); }
  const label = ctx.skill?.name ?? row.effect_label ?? "Save";
  const mode = String(row.save_mode ?? "interactive").trim().toLowerCase() === "silent" ? "silent" : "interactive";

  const CR = globalThis.ONI?.CheckRequester;
  let results = null;
  if (CR?.request) {
    try {
      results = await CR.request(slotActorUuids, { attrA, attrB, dl, label, mode, allowInvokes: true, postChat: true });
    } catch (e) { warn(`save_check: CheckRequester threw`, e); }
  } else {
    warn(`save_check: ONI.CheckRequester unavailable`);
  }

  // No Request Check / it threw → every target FAILS (the effect still lands —
  // better than silently doing nothing).
  if (!Array.isArray(results)) {
    // Every SLOT fails — so the failed-token list carries multiplicity (one
    // entry per failed slot), matching the resolved-results path below.
    ctx.saveFailedTargetUuids = [...uniqueActorUuids];
    ctx.saveFailedTokenUuids  = [];
    for (const u of uniqueActorUuids) {
      const tok = actorToToken.get(u);
      if (!tok) continue;
      for (let i = 0; i < (slotCount.get(u) ?? 1); i++) ctx.saveFailedTokenUuids.push(tok);
      // Unrunnable check ⇒ WORST magnitude too, not just "failed".
      for (const pool of ctx.saveTierTokenUuids) pool.push(tok);
    }
    log(`save_check: no results — defaulting ${slotActorUuids.length} slot(s) to FAIL`);
    return { ok: true, kind: "save_check", failed: [...uniqueActorUuids], passed: [], reason: "no-results" };
  }

  // Aggregate per-slot results to a per-token FAIL COUNT. A token's count = how
  // many of its slot-saves failed (an expected-but-missing result counts as a
  // fail — "a save you don't make, you fail"). The failed-token list then carries
  // MULTIPLICITY: a token that failed N slots appears N times, so a follow-up
  // consequence on `save_failed_targets` lands once PER failed save. This is the
  // RAW intent for a Protector who soaks several allies' Checks at once (Wandering
  // Flame's Explosive Entrance: each failed exposure = another 30 Fire + 3 Burn
  // stacks). Idempotent consequences (a plain status — Dreadwyrm's Frightened)
  // re-apply harmlessly; the normal one-slot-per-target case is unchanged
  // (multiplicity 1). The deal_damage / apply_ae executors iterate the resolved
  // token list directly (apply_ae's _aeBatch dup-visibility guard makes repeated
  // add_charges on one token accumulate), so duplicates scale correctly.
  const passByActor = new Map();   // actorUuid → array of per-slot pass booleans
  const worstTotal  = new Map();   // actorUuid → LOWEST total rolled across slots
  for (const r of results) {
    if (!r?.actorUuid) continue;
    const arr = passByActor.get(r.actorUuid) ?? [];
    arr.push(!!r.pass);
    passByActor.set(r.actorUuid, arr);
    const t = Number(r.total);
    if (Number.isFinite(t)) {
      const prev = worstTotal.get(r.actorUuid);
      if (prev === undefined || t < prev) worstTotal.set(r.actorUuid, t);
    }
  }
  const failCount = new Map();     // actorUuid → number of FAILED slots
  for (const u of uniqueActorUuids) {
    const arr = passByActor.get(u) ?? [];
    const expected = slotCount.get(u) ?? 1;
    const missing = Math.max(0, expected - arr.length);     // unreturned slots = fails
    const explicitFails = arr.reduce((n, p) => n + (p ? 0 : 1), 0);
    failCount.set(u, missing + explicitFails);
  }
  const failed = uniqueActorUuids.filter((u) => (failCount.get(u) ?? 0) > 0);
  const passed = uniqueActorUuids.filter((u) => (failCount.get(u) ?? 0) === 0);
  ctx.saveFailedTargetUuids = failed;
  ctx.saveFailedTokenUuids  = [];
  for (const u of failed) {
    const tok = actorToToken.get(u);
    if (!tok) continue;
    for (let i = 0; i < (failCount.get(u) ?? 1); i++) ctx.saveFailedTokenUuids.push(tok);
  }
  ctx.savePassedTargetUuids = passed;

  // Magnitude buckets. Cumulative and descending: a total of 9 against
  // "16,14,12,10,8,6" lands in tiers 1-4. A target whose total never came back
  // (slot rolled but returned nothing readable) is bucketed at the worst tier,
  // matching the fail direction. Multiplicity is deliberately NOT carried here —
  // a tier row should land once per target, however many slots it occupied.
  if (tierThresholds.length) {
    const tierNames = [];
    for (const u of uniqueActorUuids) {
      const tok = actorToToken.get(u);
      if (!tok) continue;
      const total = worstTotal.has(u) ? worstTotal.get(u) : -Infinity;
      let depth = 0;
      for (let i = 0; i < tierThresholds.length; i++) {
        if (total <= tierThresholds[i]) { ctx.saveTierTokenUuids[i].push(tok); depth = i + 1; }
      }
      tierNames.push(`${u.split(".").pop()}:${total === -Infinity ? "?" : total}→T${depth}`);
    }
    log(`save_check: tiers [${tierThresholds.join(",")}] — ${tierNames.join(" ")}`);
  }

  const totalFails = [...failCount.values()].reduce((a, b) => a + b, 0);
  log(`save_check: DL ${dl} ${attrA}+${attrB} — ${slotActorUuids.length} roll(s), ${totalFails} failed save(s) across ${failed.length} target(s) / ${passed.length} passed`);
  return { ok: true, kind: "save_check", failed, passed, tiers: ctx.saveTierTokenUuids.map((p) => p.length) };
}

// ── contest_check ───────────────────────────────────────────────────────────
//
// A Fabula Ultima CONTEST: the performer and each target both roll a Check with
// two Attributes, and the HIGHER TOTAL WINS. RAW ties are re-rolled — here by
// BOTH sides, and only for the targets still tied — until the tie breaks or the
// reroll budget runs out.
//
// DISTINCT from `save_check`, which rolls only the target against a static
// (possibly formula-derived) DL. A contest is the right shape whenever the
// performer's own roll is part of the fiction ("beat my sleight of hand"), and
// it is the only shape where the performer can roll badly and simply lose.
//
// Author shape (effect_table row):
//   { effect_label, effect_kind: "contest_check",
//     target_ref:      "action_targets",   // who contests (default action_targets)
//     contest_attr1:   "dex",              // the PERFORMER's two Attributes
//     contest_attr2:   "ins",
//     contest_bonus:   "5",                // performer's flat modifier (number OR formula)
//     save_attr1:      "dex",              // the TARGETS' two Attributes (shared
//     save_attr2:      "ins",              //   with save_check — same columns)
//     save_mode:       "interactive",      // how the TARGETS roll (shared)
//     contest_max_rerolls: "5" }
//
// Targets that LOSE the contest land in `contest_lost_targets`; targets that WIN
// land in `contest_won_targets`. Both are ordinary target sources, so the
// consequence is authored as the next row(s) in the chain.
//
// Runs at RESOLVE, after the Action Card is confirmed — same placement as
// save_check, so a redirect has already settled the final target set.
//
// ── the two failure directions, and why they differ ─────────────────────────
// An UNRUNNABLE contest (no CheckRequester, the request threw, a slot returned
// nothing) makes the target LOSE. That is save_check's "a check you don't make,
// you fail" carried over, and it is what keeps the effect meaningful in the
// harness and the offline sim, which have no CheckRequester at all.
//
// An UNBROKEN TIE — the budget exhausted with both sides still level — goes the
// other way: the TARGET WINS and the effect does not land. A contest is the
// performer's claim to make, so a contest that never resolves is a contest they
// did not win. (At two 2d rolls a run of 5 ties is ~1 in 10^7; this branch is
// insurance, not a design lever.)
const CONTEST_MAX_REROLLS_CAP = 20;

async function rollContestPerformer(actor, { attrA, attrB, mods, label }) {
  const CR = globalThis.ONI?.CheckRequester;
  if (!CR?.request) return null;
  try {
    // Always SILENT and non-invokable: the performer is an NPC acting inside the
    // director's turn, and an interactive panel here would block on the GM.
    // hiddenDl keeps the chat card from advertising a DL the contest never used.
    const res = await CR.request([actor.uuid], {
      attrA, attrB, dl: 0, label, mode: "silent",
      allowInvokes: false, postChat: true, hiddenDl: true, modifiers: mods,
      // An Opposed Check, so opposed-scoped bonuses apply (check_mod_opposed_*).
      context: { checkContext: "opposed" },
    });
    const total = Number(res?.[0]?.total);
    if (!Number.isFinite(total)) return null;
    const hr = Number(res?.[0]?.hr);
    return { total, hr: Number.isFinite(hr) ? hr : 0 };
  } catch (e) {
    warn("contest_check: performer roll threw", e);
    return null;
  }
}

async function applyContestCheckEffect(row, ctx) {
  // VAR_CONTEST_HR: the performer's High Roll on this contest, for consequences
  // that scale with it (Hunter traps: "HR + 10"). Starts at 0 so a contest that
  // never rolls cannot leak an earlier contest's HR into this chain.
  // Harness: inject harnessNumbers.contest_hr for a deterministic value.
  const publishContestHr = (hr) => {
    if (!ctx.payload) return;
    if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
    const injected = ctx?.harnessNumbers?.contest_hr;
    ctx.payload._chainVars.contest_hr = (injected != null && Number.isFinite(Number(injected)))
      ? Math.floor(Number(injected))
      : (Number(hr) || 0);
  };
  publishContestHr(0);
  // VAR_CONTEST_MARGIN: the performer's total minus the (first) target's total
  // on the deciding roll — negative when the performer lost. For consequences
  // that grow with the win (Contest Check 2026-11-27: "VAR_CONTEST_MARGIN >= 6").
  // Harness: inject harnessNumbers.contest_margin.
  const publishContestMargin = (m) => {
    if (!ctx.payload) return;
    if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
    const injected = ctx?.harnessNumbers?.contest_margin;
    ctx.payload._chainVars.contest_margin = (injected != null && Number.isFinite(Number(injected)))
      ? Math.floor(Number(injected))
      : (Number(m) || 0);
  };
  publishContestMargin(0);

  const targetRef = String(row.target_ref ?? "action_targets").trim() || "action_targets";
  let tokens = [];
  try {
    const tr = await resolveTargetRef(targetRef, ctx);
    if (tr.ok && Array.isArray(tr.tokens)) tokens = tr.tokens;
  } catch (e) { warn(`contest_check: target_ref "${targetRef}" resolve threw`, e); }

  ctx.contestLostTargetUuids = [];
  ctx.contestLostTokenUuids  = [];
  ctx.contestWonTargetUuids  = [];
  ctx.contestWonTokenUuids   = [];

  const performer = ctx.reactorActor ?? null;
  if (!performer) {
    warn(`contest_check: no performer for "${row.effect_label}"`);
    return { ok: false, kind: "contest_check", reason: "no-performer" };
  }
  if (!tokens.length) {
    log(`contest_check: no targets for "${row.effect_label}"`);
    return { ok: true, kind: "contest_check", lost: [], won: [] };
  }

  // Per-SLOT actor list, deliberately NOT deduped — the same actor can occupy
  // several target slots (a Protector who redirected an ally's slot onto
  // themselves contests once per exposure). A target LOSES if ANY of its slots
  // lost: extra exposure never helps you, exactly as in save_check.
  const actorToToken = new Map();
  const slotActorUuids = [];
  for (const tok of tokens) {
    const a = tok.actor; if (!a) continue;
    slotActorUuids.push(a.uuid);
    if (!actorToToken.has(a.uuid)) actorToToken.set(a.uuid, tok.document?.uuid ?? tok.uuid ?? null);
  }
  const uniqueActorUuids = [...new Set(slotActorUuids)];
  if (!slotActorUuids.length) {
    log(`contest_check: no target actors for "${row.effect_label}"`);
    return { ok: true, kind: "contest_check", lost: [], won: [] };
  }

  const pAttrA = (String(row.contest_attr1 ?? "dex").trim().toUpperCase()) || "DEX";
  const pAttrB = (String(row.contest_attr2 ?? "ins").trim().toUpperCase()) || "INS";
  const tAttrA = (String(row.save_attr1 ?? "dex").trim().toUpperCase()) || "DEX";
  const tAttrB = (String(row.save_attr2 ?? "ins").trim().toUpperCase()) || "INS";

  let bonus = 0;
  try {
    const resolver = buildSkillResolver({ actor: performer, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    bonus = Number(evaluateFormula(String(row.contest_bonus ?? "0"), resolver, 0)) || 0;
  } catch (e) { warn("contest_check: contest_bonus eval threw", e); }
  const perfMods = bonus ? [{ label: `${performer.name} bonus`, value: bonus }] : [];

  const label = ctx.skill?.name ?? row.effect_label ?? "Contest";
  const mode = String(row.save_mode ?? "interactive").trim().toLowerCase() === "silent" ? "silent" : "interactive";

  // contest_mode "lowest" — the targets contest EACH OTHER and the performer does
  // not roll (Rumble!: "every creature inflicted with Enraged must make a contest
  // check; the creature(s) who make the lowest check take …"). Everyone rolls
  // tAttrA + tAttrB once; the creature(s) holding the minimum total LOSE (a tie
  // at the bottom loses together — RAW's "creature(s)"), everyone else WINS.
  // Same outputs as the default mode (contest_lost/won_targets), so consequences
  // author identically. Failure direction mirrors the default: an unrunnable
  // roll or an unreadable total counts as a LOSS for that creature. A lone
  // participant is the lowest by definition and is not asked to roll.
  if (String(row.contest_mode ?? "").trim().toLowerCase() === "lowest") {
    const CRl = globalThis.ONI?.CheckRequester;
    const totals = new Map();   // actorUuid → total (NaN = unreadable)
    if (uniqueActorUuids.length > 1 && CRl?.request) {
      let results = null;
      try {
        results = await CRl.request(uniqueActorUuids, {
          attrA: tAttrA, attrB: tAttrB, dl: 0, label, hiddenDl: true,
          mode, allowInvokes: true, postChat: true,
          context: { checkContext: "opposed" },
        });
      } catch (e) { warn("contest_check(lowest): roll threw", e); }
      for (const r of (Array.isArray(results) ? results : [])) {
        if (r?.actorUuid && !totals.has(r.actorUuid)) totals.set(r.actorUuid, Number(r.total));
      }
    } else if (uniqueActorUuids.length > 1) {
      warn(`contest_check(lowest): no CheckRequester — all ${uniqueActorUuids.length} participant(s) default to LOSS`);
    }
    const finite = [...totals.values()].filter((v) => Number.isFinite(v));
    const minTotal = finite.length ? Math.min(...finite) : null;
    const lostL = uniqueActorUuids.filter((u) => {
      if (uniqueActorUuids.length === 1) return true;
      const t = totals.get(u);
      return !Number.isFinite(t) || (minTotal != null && t <= minTotal);
    });
    const wonL = uniqueActorUuids.filter((u) => !lostL.includes(u));
    ctx.contestLostTargetUuids = lostL;
    ctx.contestWonTargetUuids  = wonL;
    for (const u of lostL) { const t = actorToToken.get(u); if (t) ctx.contestLostTokenUuids.push(t); }
    for (const u of wonL)  { const t = actorToToken.get(u); if (t) ctx.contestWonTokenUuids.push(t); }
    log(`contest_check(lowest): ${tAttrA}+${tAttrB} among ${uniqueActorUuids.length} — totals {${uniqueActorUuids.map((u) => totals.has(u) ? totals.get(u) : "-").join(", ")}} low ${minTotal ?? "-"} → ${lostL.length} lost / ${wonL.length} won`);
    return { ok: true, kind: "contest_check", mode: "lowest", lost: lostL, won: wonL, lowestTotal: minTotal,
      totals: Object.fromEntries(totals) };
  }

  // contest_hud "interactive" — each performer-vs-target contest runs on the
  // Contest Check HUD (ONI.Contest): both sides on screen, the side behind may
  // invoke, ties clash and reroll inside the contest. One contest per target
  // slot, in order (each is its own Opposed Check). Same outputs and the same
  // failure direction as the silent path: an unrunnable contest = the target loses.
  const CT = globalThis.ONI?.Contest;
  if (String(row.contest_hud ?? "").trim().toLowerCase() === "interactive" && CT?.request && ctx?.mode !== "preview") {
    const lostI = new Set();
    let firstDone = false, lastPerf = null;
    for (const u of slotActorUuids) {
      let r = null;
      try {
        r = await CT.request({
          sides: [
            { actor: performer, attrA: pAttrA, attrB: pAttrB, modifiers: perfMods },
            { actorUuid: u, attrA: tAttrA, attrB: tAttrB },
          ],
          label, autoRoll: "npc", allowInvokes: true, postChat: true,
          context: { source: "contest_check", effect: row.effect_label ?? "" },
        });
      } catch (e) { warn("contest_check(interactive): contest threw", e); }
      if (!r?.winner) { lostI.add(u); continue; }
      const p = r.sides?.[0], t = r.sides?.[1];
      lastPerf = p?.total ?? lastPerf;
      if (!firstDone) {
        firstDone = true;
        publishContestHr(Math.max(Number(p?.rollA) || 0, Number(p?.rollB) || 0));
        publishContestMargin((Number(p?.total) || 0) - (Number(t?.total) || 0));
      }
      if (r.winner.index === 0) lostI.add(u);
    }
    const lostIa = uniqueActorUuids.filter((u) => lostI.has(u));
    const wonIa = uniqueActorUuids.filter((u) => !lostI.has(u));
    ctx.contestLostTargetUuids = lostIa;
    ctx.contestWonTargetUuids = wonIa;
    for (const u of lostIa) { const t = actorToToken.get(u); if (t) ctx.contestLostTokenUuids.push(t); }
    for (const u of wonIa) { const t = actorToToken.get(u); if (t) ctx.contestWonTokenUuids.push(t); }
    log(`contest_check(interactive): ${performer.name} vs ${slotActorUuids.length} target slot(s) — ${lostIa.length} lost / ${wonIa.length} won`);
    return { ok: true, kind: "contest_check", mode: "interactive", lost: lostIa, won: wonIa, performerTotal: lastPerf };
  }

  const maxRerolls = Math.min(
    CONTEST_MAX_REROLLS_CAP,
    Math.max(0, Math.floor(Number(String(row.contest_max_rerolls ?? "5").trim()) || 0)),
  );

  const CR = globalThis.ONI?.CheckRequester;
  const lostSlots = new Set();     // actorUuid → lost at least one slot
  // Real outcomes only (an unrunnable contest's default loss and a tie left at the
  // reroll budget are nobody's success): feed creature_loses_opposed_check below.
  const beatenSlots = new Set(), beatPerformerSlots = new Set();
  let pending = [...slotActorUuids];
  let round = 0;
  let lastPerformerTotal = null;

  while (pending.length) {
    const performerRoll = await rollContestPerformer(performer, { attrA: pAttrA, attrB: pAttrB, mods: perfMods, label });
    const performerTotal = performerRoll?.total ?? null;
    lastPerformerTotal = performerTotal;
    // One trap, one High Roll: a tie rerolls only the tied targets, and the HR
    // stays the first roll's so every loser takes the same damage.
    if (round === 0) publishContestHr(performerRoll?.hr ?? 0);

    // No performer roll ⇒ no contest can run. House rule: the targets LOSE, so a
    // headless/sim context still exercises the consequence.
    if (performerTotal == null || !CR?.request) {
      warn(`contest_check: unrunnable (performerTotal=${performerTotal}, CheckRequester=${!!CR?.request}) — ${pending.length} slot(s) default to LOSS`);
      for (const u of pending) lostSlots.add(u);
      pending = [];
      break;
    }

    // dl = performerTotal + 1 so the panel's own PASS/FAIL badge reads true: a
    // displayed pass is a real win. A tie displays as a fail and is re-rolled
    // immediately below, which is the one moment the badge is ahead of itself.
    let results = null;
    try {
      results = await CR.request(pending, {
        attrA: tAttrA, attrB: tAttrB, dl: performerTotal + 1, label,
        mode, allowInvokes: true, postChat: true,
        context: { checkContext: "opposed" },
      });
    } catch (e) { warn("contest_check: target roll threw", e); }

    if (!Array.isArray(results)) {
      for (const u of pending) lostSlots.add(u);
      pending = [];
      break;
    }

    // Bucket this round's slots. A slot with no readable total is a loss.
    const byActor = new Map();
    for (const r of results) {
      if (!r?.actorUuid) continue;
      const arr = byActor.get(r.actorUuid) ?? [];
      arr.push(Number(r.total));
      byActor.set(r.actorUuid, arr);
    }
    const stillTied = [];
    let firstSeen = false;
    for (const u of pending) {
      const arr = byActor.get(u) ?? [];
      const total = arr.length ? arr.shift() : NaN;   // one entry per pending slot
      byActor.set(u, arr);
      // The first target slot's roll sets VAR_CONTEST_MARGIN; while it is still
      // tied and rerolled, each round overwrites it, so it ends on the deciding roll.
      if (!firstSeen && u === slotActorUuids[0] && Number.isFinite(total)) { firstSeen = true; publishContestMargin(performerTotal - total); }
      if (!Number.isFinite(total)) { lostSlots.add(u); continue; }
      if (total > performerTotal) { beatPerformerSlots.add(u); continue; }
      if (total < performerTotal) { lostSlots.add(u); beatenSlots.add(u); continue; }
      stillTied.push(u);                              // exact tie → contest again
    }

    if (!stillTied.length) { pending = []; break; }
    if (round >= maxRerolls) {
      // Budget spent and still level. The performer did not win, so nothing lands.
      log(`contest_check: ${stillTied.length} slot(s) still tied after ${round} reroll(s) — target keeps it`);
      
      pending = [];
      break;
    }
    round += 1;
    log(`contest_check: tie at ${performerTotal} — rerolling ${stillTied.length} slot(s) (reroll ${round}/${maxRerolls})`);
    try { ui.notifications?.info?.(`${label}: contest tied at ${performerTotal} — rerolling.`); } catch (_) {}
    pending = stillTied;
  }

  const lost = uniqueActorUuids.filter((u) => lostSlots.has(u));
  const won  = uniqueActorUuids.filter((u) => !lostSlots.has(u));
  ctx.contestLostTargetUuids = lost;
  ctx.contestWonTargetUuids  = won;
  for (const u of lost) { const t = actorToToken.get(u); if (t) ctx.contestLostTokenUuids.push(t); }
  for (const u of won)  { const t = actorToToken.get(u); if (t) ctx.contestWonTokenUuids.push(t); }

  // The Opposed Check's loser hears about it (creature_loses_opposed_check, cause = the
  // winner): Psychic Backlash "after an enemy succeeds on an Opposed Check against you".
  // The interactive branch above goes through ONI.Contest, which emits it itself.
  if (ctx?.mode !== "preview") {
    const emitLoss = globalThis.ONI?.CheckRequester?._internal?.emitOpposedLoss;
    if (typeof emitLoss === "function") {
      for (const u of beatenSlots) emitLoss({ loserUuid: u, winnerUuid: performer.uuid, label });
      for (const u of beatPerformerSlots) emitLoss({ loserUuid: performer.uuid, winnerUuid: u, label });
    }
  }

  log(`contest_check: ${performer.name} ${pAttrA}+${pAttrB}${bonus ? `+${bonus}` : ""} rolled ${lastPerformerTotal ?? "?"} vs ${tAttrA}+${tAttrB} — ${lost.length} lost / ${won.length} won (${round} reroll(s))`);
  return { ok: true, kind: "contest_check", lost, won, performerTotal: lastPerformerTotal, rerolls: round };
}

// ── group_check ─────────────────────────────────────────────────────────────
//
// A Fabula Ultima GROUP CHECK: the group nominates a leader who performs the
// Check, every other participant rolls the same Check, and each helper success
// grants the leader +1. The leader's pass/fail is recorded as a chain variable
// so a LATER row can branch on it.
//
// DISTINCT from `save_check`, which is N INDEPENDENT saves — each target rolls
// for itself and the failures collect into `save_failed_targets`. Reach for
// group_check when the party collectively succeeds or fails at ONE thing
// ("stop the Gorger running away"), and for save_check when each creature
// suffers its own consequence ("everyone hit rolls or is Poisoned").
//
// Author shape (effect_table rows):
//
//   { effect_label: "party_pool",  effect_kind: "targeting",
//     candidate_source: "combat", category: "enemy",
//     exclude_self: true, mode: "all" }
//
//   { effect_label: "escape_check", effect_kind: "group_check",
//     target_ref:  "party_pool",     // who participates
//     gc_attr1:    "dex",
//     gc_attr2:    "ins",
//     gc_dl:       "15",             // number OR formula
//     gc_var:      "ESCAPE" }        // -> VAR_ESCAPE = 1 on leader PASS, else 0
//
//   { effect_kind: "leave_combat", target_ref: "self",
//     condition_formula: "VAR_ESCAPE == 0" }
//
// This is a thin adapter over `ONI.GroupCheck.request` (cr-group-check.js) —
// the same orchestrator the Initiative Group Check uses. Phase A rolls the
// helpers, the passes become a named "+N Helper Bonus" modifier, Phase B rolls
// the leader, and a combined chat card is posted.
//
// 🪤 `gc_mode: "open"` opens the Group Check LOBBY and BLOCKS until the GM
// presses Start. That is right for a story beat and wrong inside a combat turn,
// so the default is "designated": the leader and helpers are settled here and
// the rolls fire immediately. cr-group-check skips the lobby exactly when a
// leader is preset AND the mode is not "open" (`needsLobby`), so both halves
// must hold — do not preset a leader and leave the mode "open".
async function applyGroupCheckEffect(row, ctx) {
  if (ctx?.mode === "preview") {
    return { ok: true, kind: "group_check", applied: [], reason: "preview" };
  }

  // Stored LOWERCASED, matching prompt_number / roll_dice / prompt_element.
  // The formula side reads `VAR_<NAME>` as `_chainVars[name.toLowerCase()]`
  // (skill-formulas.js:1430), so an uppercase key is silently unreadable — the
  // gate would just always see 0.
  const varName = String(row.gc_var ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
  // Fail-safe direction on an unrunnable check, matching save_check's "a save
  // you don't make, you fail". Authorable because the safe default depends on
  // which side the failure favours.
  const onError = String(row.gc_on_error ?? "fail").trim().toLowerCase() === "pass" ? 1 : 0;

  const setVar = (value) => {
    if (!varName) return;
    if (!ctx.payload) ctx.payload = {};
    if (!ctx.payload._chainVars) ctx.payload._chainVars = {};
    ctx.payload._chainVars[varName] = value;
  };

  // ── participants ──
  const targetRef = String(row.target_ref ?? "").trim();
  let tokens = [];
  if (targetRef) {
    try {
      const tr = await resolveTargetRef(targetRef, ctx);
      if (tr.ok && Array.isArray(tr.tokens)) tokens = tr.tokens;
    } catch (e) { warn(`group_check: target_ref "${targetRef}" resolve threw`, e); }
  }

  // Dedup by ACTOR — unlike save_check, a creature occupying two target slots
  // does not roll twice here. A Group Check has one roll per participant.
  const actorByUuid = new Map();
  for (const tok of tokens) {
    const a = tok?.actor;
    if (a?.uuid && !actorByUuid.has(a.uuid)) actorByUuid.set(a.uuid, a);
  }
  const participants = [...actorByUuid.values()];

  if (!participants.length) {
    // Nobody is present to attempt it. Treat as a failed check rather than a
    // no-op: "no one stopped it" and "everyone tried and missed" are the same
    // outcome for the caller.
    log(`group_check: no participants for "${row.effect_label}" — recording ${varName || "(no var)"} = 0`);
    setVar(0);
    return { ok: true, kind: "group_check", leaderPass: false, reason: "no-participants" };
  }

  const attrA = (String(row.gc_attr1 ?? "dex").trim().toUpperCase()) || "DEX";
  const attrB = (String(row.gc_attr2 ?? "ins").trim().toUpperCase()) || "INS";

  let dl = 10;
  try {
    const resolver = buildSkillResolver({
      actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0,
    });
    dl = Number(evaluateFormula(String(row.gc_dl ?? "10"), resolver, 10)) || 10;
  } catch (e) { warn(`group_check: gc_dl eval threw`, e); }

  const helperBonus = Number(row.gc_helper_bonus ?? 1) || 1;
  const openLobby = String(row.gc_mode ?? "designated").trim().toLowerCase() === "open";

  // Leader: authored, else the participant best at the Check actually being
  // rolled (highest attrA + attrB). Reading the rolled attributes rather than a
  // fixed pair keeps the auto-pick correct for any Group Check, not just DEX+INS.
  const dieSize = (actor, attr) => {
    const p = actor?.system?.props ?? {};
    const k = attr.toLowerCase();
    return Number(p[`${k}_current`] ?? p[`${k}_base`] ?? 0) || 0;
  };
  let leaderUuid = String(row.gc_leader ?? "").trim();
  // `self` sentinel — the creature performing the action leads. A shared Common
  // item (Run Away) cannot hardcode an Actor UUID, and the auto-pick fallback
  // below would hand leadership to whoever has the best dice instead of to the
  // creature spending its turn. Resolved against the SAME actor identity the
  // participants were deduped by, so the membership test below is meaningful.
  if (/^(self|performer|leader_self)$/i.test(leaderUuid)) {
    const selfUuid = String(ctx.reactorActor?.uuid ?? ctx.reactorToken?.actor?.uuid ?? "").trim();
    if (selfUuid && actorByUuid.has(selfUuid)) {
      leaderUuid = selfUuid;
    } else {
      // Loud, not silent: an author who asked for "self" and got the best roller
      // instead has a Check that reads correctly in the log and plays wrong. The
      // usual cause is a participant pool that excludes the performer
      // (`exclude_self: true`, or a category that filters them out).
      warn(`group_check: gc_leader "self" could not be resolved to a participant `
        + `(${selfUuid || "no actor on ctx"}) — check the target_ref pool includes the performer. Auto-picking.`);
      leaderUuid = "";
    }
  }
  if (!leaderUuid || !actorByUuid.has(leaderUuid)) {
    if (leaderUuid) warn(`group_check: gc_leader "${leaderUuid}" is not among the participants — auto-picking`);
    let best = participants[0], bestScore = -1;
    for (const a of participants) {
      const score = dieSize(a, attrA) + dieSize(a, attrB);
      if (score > bestScore) { best = a; bestScore = score; }
    }
    leaderUuid = best.uuid;
  }
  const helperActorUuids = participants.map((a) => a.uuid).filter((u) => u !== leaderUuid);

  const GC = globalThis.ONI?.GroupCheck;
  if (!GC?.request) {
    warn(`group_check: ONI.GroupCheck unavailable — recording ${varName || "(no var)"} = ${onError}`);
    setVar(onError);
    return { ok: true, kind: "group_check", leaderPass: !!onError, reason: "no-groupcheck-api" };
  }

  const label = ctx.skill?.name ?? row.effect_label ?? "Group Check";
  // A free action's check bonus belongs to the creature taking that action, so it
  // reaches the Check that creature leads and no helper's (High Speed into Run Away).
  const freeGrant = ctx.actionResult?.freeActionGrant ?? null;
  const grantBonus = leaderUuid === ctx.reactorActor?.uuid ? (Number(freeGrant?.checkBonus) || 0) : 0;
  const leaderModifiers = grantBonus !== 0 ? [{ label: freeGrant.sourceLabel || "Free Action", value: grantBonus }] : [];
  let result = null;
  try {
    result = await GC.request({
      leaderUuid,
      participantMode:  openLobby ? "open" : "designated",
      helperActorUuids,
      allActorUuids:    participants.map((a) => a.uuid),
      helperDl:         dl,
      leaderDl:         dl,
      helperBonus,
      leaderModifiers,
      attrA, attrB,
      singleDie:        false,
      label,
      allowInvokes:     true,
      postChat:         true,
      // Without a timeout a disconnected player's panel stalls the whole turn.
      // Blank leaves CR's default (null = wait indefinitely), which is only
      // correct for an out-of-combat beat the GM is watching.
      ...(String(row.gc_timeout ?? "").trim() ? { timeout: Number(row.gc_timeout) || undefined } : {}),
    });
  } catch (e) {
    warn(`group_check: ONI.GroupCheck.request threw — recording ${varName || "(no var)"} = ${onError}`, e);
    setVar(onError);
    return { ok: true, kind: "group_check", leaderPass: !!onError, reason: "groupcheck-threw" };
  }

  const leaderPass = !!result?.leaderPass;
  setVar(leaderPass ? 1 : 0);
  // Also expose on ctx for a host that wants it without a chain var.
  ctx.groupCheckPassed = leaderPass;
  ctx.groupCheckBonus  = Number(result?.bonus ?? 0) || 0;

  const leaderName = actorByUuid.get(leaderUuid)?.name ?? leaderUuid;
  log(`group_check: DL ${dl} ${attrA}+${attrB} — leader ${leaderName} (+${ctx.groupCheckBonus} from ${helperActorUuids.length} helper(s)) -> ${leaderPass ? "PASS" : "FAIL"}${varName ? ` [VAR_${varName.toUpperCase()} = ${leaderPass ? 1 : 0}]` : ""}`);
  return { ok: true, kind: "group_check", leaderPass, bonus: ctx.groupCheckBonus, leader: leaderUuid };
}

// ── remove_tagged_ae ────────────────────────────────────────────────────
//
// Per-target dynamic picker that removes Active Effects matching a
// `system.tags` filter (e.g. "debuff", "buff"). The list of options is
// computed at runtime from each target's current AE set, so authors
// don't enumerate status templates statically — anything tagged correctly
// becomes a valid removal target.
//
// Author shape:
//
//   {
//     effect_label:  "cleanse_pick",
//     effect_kind:   "remove_tagged_ae",
//     target_ref:    "action_targets",
//     filter_tag:    "debuff",          // looks in ae.system.tags
//     count:         1,                  // 1 (picker), N (loop), or "all"
//     menu_title:    "Cleanse: choose a debuff to remove",
//     menu_subtitle: "Removes 1 debuff from each target"
//   }
//
// Per-target loop: each target gets its own picker prompt. If a target
// has zero matching AEs, that target is skipped (no prompt). If count
// is "all" or exceeds the matching count, every match is removed without
// prompting. Passive ctx auto-picks the first match per target.
//
// Cancel on a target's picker skips that target only — other targets in
// the same effect still get prompted (does NOT abort the whole chain).

// Append captured removal pick(s) (AE names) for a remove_tagged_ae row into the
// shared pre_activate capture bag, keyed by the row's effect_label — so RESOLVE
// reads them back via ctx.capturedMenuPicksByLabel and removes those exact AEs.
function recordCapturedRemovals(ctx, label, names) {
  if (!ctx.payload) ctx.payload = {};
  if (!ctx.payload._capturedMenuPicks) ctx.payload._capturedMenuPicks = {};
  const cur = Array.isArray(ctx.payload._capturedMenuPicks[label]) ? ctx.payload._capturedMenuPicks[label] : [];
  ctx.payload._capturedMenuPicks[label] = [...cur, ...names];
}

// ── transfer_ae ──────────────────────────────────────────────────────────
// MOVE an existing AE from a source creature to a destination, PRESERVING its
// remaining charges + directorAppliedBy stamp. Unlike apply_ae
// (which clones a fresh template and resets the charge to the template default),
// transfer_ae carries the live instance over — so a 2-charge mark stays a
// 2-charge mark on its new bearer. A target_ref resolving to MULTIPLE tokens
// fans each matched AE out to every destination (Lingering Scorn: the dying
// Dark Soul inflicts its debuffs on all creatures); a MOVE deletes the source
// instance once, after at least one copy landed.
//
// Two selection modes:
//   • `ae_template_ref: "<Name>"` — move the one AE with that name.
//   • `filter_tag: "<tag>"`       — move EVERY AE matching the tag (system.tags
//                                   OR chargeKey), e.g. Symptom Shift "draw all
//                                   the sickness away and pass it onto the enemy"
//                                   (filter_tag "debuff"). persistent_counter
//                                   clocks are never moved (same guard as
//                                   remove_tagged_ae).
//
// Rows:
//   { effect_kind: "transfer_ae",
//     ae_template_ref: "Searing Brand",   // OR filter_tag: "debuff"
//     from_ref: "self",                   // source target_ref (default "self" = the reactor/bearer)
//     target_ref: "sb_pick" }             // destination target_ref (a targeting row)
//
// First consumer: Searing Brand — at the marked creature's turn-start they MAY
// hand the mark to an ally; the mark keeps its remaining charge.
async function applyTransferAeEffect(row, ctx) {
  if (ctx?.mode === "preview") {
    return { ok: true, kind: "transfer_ae", applied: [], reason: "preview" };
  }
  // `ae_template_ref: "TRIGGER_STATUS"` = the status whose application fired this
  // reaction (a creature_status_applied payload's `status`). With keep_source it
  // reads "inflict the same debuff on another creature" (Dark Ring).
  const rawAeName = String(row.ae_template_ref ?? "").trim();
  const aeName = rawAeName.toUpperCase() === "TRIGGER_STATUS"
    ? String(ctx?.payload?.status ?? "").trim()
    : rawAeName;
  if (rawAeName && !aeName) {
    log(`skill-effects.transfer_ae: "${row.effect_label}" wants the trigger's status but the payload has none; skipping`);
    return { ok: true, kind: "transfer_ae", applied: [], reason: "no-trigger-status" };
  }
  // Filter mode: `filter_tag` accepts one tag, a comma-list of tags (match ANY),
  // or `*`/`all` (every AE). Matches system.tags OR chargeKey. persistent_counter
  // clocks are never moved (same guard as remove_tagged_ae).
  const filterRaw = String(row.filter_tag ?? "").trim().toLowerCase();
  const filterAll = filterRaw === "*" || filterRaw === "all";
  const filterTags = filterAll ? [] : filterRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const useFilter = filterAll || filterTags.length > 0;
  if (!aeName && !useFilter) {
    warn(`skill-effects.transfer_ae: needs ae_template_ref or filter_tag on "${row.effect_label}"`);
    return { ok: false, kind: "transfer_ae", reason: "no-ae-ref" };
  }
  // Same selector remove_ae uses — "which AEs on this actor" is ONE question and
  // must not have two answers. transfer_ae keeps persistent_counter immunity
  // (moving somebody's clock is never intended) by not opting in.
  const matchesFilter = (eff) => selectAEsOnActor(
    { effects: [eff] },
    { filterTag: filterAll ? "*" : filterTags.join(","), includePersistent: false, where: "transfer_ae" },
  ).length > 0;
  // keep_source: COPY instead of MOVE — the matched AEs stay on the source and
  // are ALSO applied to the destination. Turns transfer_ae into a copy/share
  // primitive (Geist's Souleater "share the debuffs between you and the target":
  // two keep_source copies, self→target and target→self, so both end with the
  // union). Charges/reactionConfig still ride along on the copy.
  const keepSource = row.keep_source === true || String(row.keep_source ?? "").trim().toLowerCase() === "true";
  // auto_select: MANDATORY transfer — take every match (up to `count`) without
  // the interactive picker, even on an active cast. For rows where the move is
  // a rule, not a choice (Living Shadow: any debuff on Geist at summon time is
  // moved to the shadow). Passive/auto contexts already skip the picker.
  const autoSelect = row.auto_select === true || String(row.auto_select ?? "").trim().toLowerCase() === "true";

  // How many to move: ""/all = every match; N = up to N (multi-select picker).
  const countRaw = String(row.count ?? "").trim().toLowerCase();
  const takeAll = countRaw === "" || countRaw === "all";
  const maxCount = takeAll ? Infinity : Math.max(1, Number(row.count) || 1);

  // Source bearer(s) — default "self" (the reactor whose turn started).
  const fromRef = String(row.from_ref ?? "self").trim() || "self";
  const fromResult = await resolveTargetRef(fromRef, ctx);
  if (!fromResult.ok || !fromResult.tokens.length) {
    return { ok: false, kind: "transfer_ae", reason: fromResult.reason ?? "no-source" };
  }

  // Destination(s) — honors a cancel from the picker (the player declined the
  // optional transfer) as a clean no-op. A target_ref that resolves to MULTIPLE
  // tokens applies each matched AE to EVERY destination (Lingering Scorn: the
  // dying Dark Soul spreads its debuffs to all creatures on the field); a MOVE
  // (keep_source absent) deletes from the source once, after the copies land.
  const destResult = await resolveTargetRef(row.target_ref, ctx);
  if (destResult?.cancelled) {
    return { ok: true, kind: "transfer_ae", applied: [], reason: "cancelled", cancelled: true };
  }
  if (!destResult?.ok) {
    return { ok: false, kind: "transfer_ae", reason: destResult?.reason ?? "no-dest" };
  }
  // An ok-but-EMPTY dest (an allow_empty targeting row that matched nobody —
  // e.g. Lingering Scorn's "every other combatant" when none remain) is a clean
  // no-op, NOT an abort: later chain steps (the soul still dies) must run.
  if (!destResult.tokens.length) {
    return { ok: true, kind: "transfer_ae", applied: [], reason: "no-dest-empty" };
  }
  const destActors = [];
  const seenDest = new Set();
  for (const t of destResult.tokens) {
    const a = t?.actor;
    if (!a || seenDest.has(a.uuid)) continue;
    seenDest.add(a.uuid);
    destActors.push(a);
  }
  if (!destActors.length) return { ok: false, kind: "transfer_ae", reason: "no-dest-actor" };
  const dest = destActors[0]; // single-dest fast path keeps its name for the picker subtitle

  const moved = [];
  for (const token of fromResult.tokens) {
    const src = token.actor;
    if (!src?.effects) continue;
    // Destinations for THIS source — a creature never transfers to itself. With
    // a single dest that IS the source, the whole source is a no-op (unchanged
    // single-dest behavior); multi-dest just drops self from the fan-out.
    const dests = destActors.filter((d) => d.uuid !== src.uuid);
    if (!dests.length) {
      log(`skill-effects.transfer_ae: source == destination (${src.name}); skipping`);
      continue;
    }
    // Name mode → the one named AE (unchanged); filter mode → matching set.
    const matches = useFilter
      ? Array.from(src.effects).filter(matchesFilter)
      : Array.from(src.effects).filter((e) => e.name === aeName);
    if (!matches.length) {
      log(`skill-effects.transfer_ae: ${src.name} has no ${useFilter ? "matching" : `"${aeName}"`} AE to move; skipping`);
      continue;
    }
    // Selection. Name mode moves the match directly (no picker — unchanged).
    // Filter mode: interactive → multi-select picker (cap = maxCount; opens
    // PRE-SELECTED when the cap covers every match, so the player just confirms);
    // passive/auto → take all, or the first maxCount.
    let effs = matches;
    if (useFilter && !ctx.isPassive && !autoSelect) {
      const picked = await promptMenuList({
        title: String(row.menu_title ?? "Transfer effects"),
        subtitle: row.menu_subtitle ? String(row.menu_subtitle) : `${src.name} → ${dest.name}`,
        options: matches.map((e) => ({ primary: e.name, value: e.id, imageUrl: e.img || null })),
        multiSelect: true,
        maxSelect: takeAll ? 0 : maxCount,
        preselectAll: maxCount >= matches.length,
        confirmLabel: "Confirm",
      }, ctx, row);
      if (picked == null) {
        log(`skill-effects.transfer_ae: ${src.name} picker cancelled; skipping`);
        continue;
      }
      const pickSet = new Set(picked);
      effs = matches.filter((e) => pickSet.has(e.id));
    } else if (Number.isFinite(maxCount)) {
      effs = matches.slice(0, maxCount);
    }
    for (const eff of effs) {
      // Snapshot the LIVE instance (charges, directorAppliedBy,
      // reactionConfig all ride along). Drop _id so it can re-key on the dest.
      const data = eff.toObject();
      delete data._id;
      // Apply to EVERY destination. If a dest already bears this AE, refresh it
      // in place with the moved (preserved-charge) data; else create.
      let appliedCount = 0;
      for (const destActor of dests) {
        try {
          if (await (await campBuffs()).trainingBlocksInChain(destActor, data, ctx)) {
            log(`skill-effects.transfer_ae: ${destActor.name} blocked "${eff.name}" with Training`);
            continue;
          }
        } catch (e) { warn("skill-effects.transfer_ae: Training threw", e); }
        const existing = Array.from(destActor.effects ?? []).find((e) => e.name === eff.name);
        try {
          if (existing) {
            // stackMode "add" — declared on the AE (flags.<NS>.stackMode, e.g.
            // the Burn charge-as-stack model): a transferred duplicate MERGES by
            // ADDING charges to the bearer's own stack (Burn 5 + moved Burn 3 =
            // Burn 8, capped at chargesMax when set) instead of the incoming
            // copy overwriting it. Non-stack AEs keep the refresh-in-place
            // behavior. Per-dest CLONE — `data` is shared across the fan-out,
            // and each dest's merged total differs.
            const stackAdd = String(
              data.flags?.[FLAG_NS]?.stackMode ?? existing.flags?.[FLAG_NS]?.stackMode ?? ""
            ).trim().toLowerCase() === "add";
            let payload = data;
            if (stackAdd) {
              payload = foundry.utils.deepClone(data);
              const cur = Number(existing.flags?.[FLAG_NS]?.charges ?? 0) || 0;
              const inc = Number(data.flags?.[FLAG_NS]?.charges ?? 0) || 0;
              const cap = Number(data.flags?.[FLAG_NS]?.chargesMax ?? existing.flags?.[FLAG_NS]?.chargesMax);
              let merged = cur + inc;
              if (Number.isFinite(cap) && cap > 0) merged = Math.min(merged, cap);
              payload.flags = payload.flags ?? {};
              payload.flags[FLAG_NS] = payload.flags[FLAG_NS] ?? {};
              payload.flags[FLAG_NS].charges = merged;
              // Keep the visible statuscounter badge in sync (same opt-in rule
              // as adjust_charges: only when the author set visible === true).
              if (payload.flags?.statuscounter?.visible === true) payload.flags.statuscounter.value = merged;
            }
            await existing.update(payload);
            moved.push({
              from: src.uuid, to: destActor.uuid, name: eff.name, copied: keepSource,
              charges: payload.flags?.[FLAG_NS]?.charges ?? null, stacked: stackAdd || undefined,
            });
          } else {
            await destActor.createEmbeddedDocuments("ActiveEffect", [data]);
            moved.push({
              from: src.uuid, to: destActor.uuid, name: eff.name, copied: keepSource,
              charges: data.flags?.[FLAG_NS]?.charges ?? null,
            });
          }
          appliedCount++;
        } catch (e) {
          warn(`skill-effects.transfer_ae: apply to ${destActor.name} failed`, e);
        }
      }
      // MOVE = remove from the source once the copies have landed (COPY leaves
      // it in place). If every apply failed, keep the source instance — a MOVE
      // must never destroy the only remaining copy.
      if (!keepSource && appliedCount) {
        try {
          await src.deleteEmbeddedDocuments("ActiveEffect", [eff.id]);
        } catch (e) {
          warn(`skill-effects.transfer_ae: delete from ${src.name} failed`, e);
        }
      }
    }
  }
  if (moved.length) {
    const destNames = [...new Set(moved.map((m) => m.to))].length;
    log(`skill-effects.transfer_ae: ${keepSource ? "copied" : "moved"} ${moved.length} AE application(s) across ${destNames} destination(s)`);
  }
  return { ok: true, kind: "transfer_ae", applied: moved };
}

// ── summon ───────────────────────────────────────────────────────────────
// Spawn one or more actors as FULL own-turn combatants on the CASTER's side
// (Fafnir's Summon Elemental Drake → Flame + Lightning Drake). Reuses the live
// add-combatant path (spawnLiveDirectorTokens + dc.addCombatant), so each summon
// reads its own activation stat and takes real turns — unlike phantasm.markSummon,
// which pins activations to 0 (acts only on the summoner's turn).
//
// Rows:
//   { effect_kind: "summon",
//     summon_actor: "Flame Drake,Lightning Drake", // uuid / bare id / NAME, comma-list
//     summon_count: "1",                           // copies of EACH ref (default 1)
//     summon_act_this_round: false,                // true = acts THIS round; false = next round
//     summon_hidden: false,                        // true = spawn invisible; the chain's play_animation on
//                                                  // these tokens shows them when it ends (Deva's Missile Fist:
//                                                  // the cinematic flies them in, they must not pop in first)
//     summon_max: "3",                             // optional hard cap on this kind on the
//                                                  // field at once (phantasm rows count own
//                                                  // isPhantasm tokens; 0/absent = unlimited)
//     summon_at: "formation" }                     // optional. DEFAULT = in front of the
//                                                  // caster (toward screen centre);
//                                                  // "formation" = old top-quarter slot.
//
// Side/disposition mirror the caster (summons are its allies). Spawned tokens are
// tagged summonedBy/isSummon for the battle-end summon sweep.
async function applySummonEffect(row, ctx) {
  if (ctx?.mode === "preview") {
    return { ok: true, kind: "summon", applied: [], reason: "preview" };
  }
  const refsRaw = String(row.summon_actor ?? "").trim();
  const wantsClone = row.summon_clone_target === true
    || String(row.summon_clone_target ?? "").trim().toLowerCase() === "true";
  // Per-character binding (Party Menu → Ability → Summon): the caster's own copy
  // of the skill may name the actor this row spawns, overriding `summon_actor`
  // for that character only. A ClassTemplate skill names ONE actor for every
  // learner — Create Phantasm: Numen summoned Crysta for any Illusionist. The
  // binding replaces the whole authored list; a dangling one falls back to it
  // in the spawn-plan build below. See shared/summon-bindings.js.
  const boundRef = wantsClone ? "" : boundSummonRef(ctx?.skill, row.effect_label);
  if (!refsRaw && !wantsClone && !boundRef) {
    warn(`skill-effects.summon: missing summon_actor on "${row.effect_label}"`);
    return { ok: false, kind: "summon", reason: "no-actor" };
  }
  const refs = refsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const count = Math.max(1, Number(row.summon_count ?? 1) || 1);
  const actThisRound = row.summon_act_this_round === true
    || String(row.summon_act_this_round ?? "").trim().toLowerCase() === "true";
  // summon_type — generic kind tag. "phantasm" = Illusionist summon that NEVER
  // takes its own turn (acts on the summoner's turn per FU rules); the token is
  // stamped isPhantasm so director-combat pins it to 0 turns/round (reload-safe)
  // and own_summons targeting can find it. "numen" = a Numen summon: it stamps an
  // isNumen token flag so OWN_NUMEN_COUNT / own_numen targeting recognise it
  // regardless of the base actor's CSB template (no isNumen prop column required —
  // the flag travels with the spawned token). The Numen still keeps whatever
  // activation its actor grants (typically 0: it acts only via take_turn_next,
  // "right after the owner"). Empty / any other value = a plain full own-turn
  // combatant (Fafnir drakes).
  const summonType = String(row.summon_type ?? "").trim().toLowerCase();
  const asPhantasm = summonType === "phantasm";
  const asNumen = summonType === "numen";
  // summon_max — optional hard cap on how many of THIS kind the caster may have
  // on the field at once. Empty/0/absent = unlimited. Each kind counts only its
  // own: phantasm rows count own isPhantasm tokens, Numen rows own isNumen, and a
  // plain row counts own summons that are NEITHER — one kind can never eat
  // another's slot (see countOwnSummons). This is the authoritative
  // backstop for the Create Phantasm 3-Phantasm cap; the menu also dims the
  // "Create a new Phantasm" option via OWN_PHANTASM_COUNT so MP isn't wasted.
  const summonMax = Math.max(0, Number(row.summon_max ?? 0) || 0);
  // summon_at — placement mode. DEFAULT (empty / "caster_front") spawns just in
  // front of the caster: one cell toward the centre of the scene, the way it
  // faces. Opt out with "formation" to use the old top-quarter battle slot.
  const placeAtCasterFront = String(row.summon_at ?? "").trim().toLowerCase() !== "formation";
  // summon_turns_per_round — pin the spawn's ACTIVATION count instead of reading
  // it off the actor (`activation` + `bonus_activation`). Blank = untouched.
  // `0` is the interesting value: a summon whose whole activation is a granted
  // free action ("at the end of your turn, your Numen performs a free action")
  // must NOT also hold its own turn, or it acts twice per round. Distinct from
  // `summon_act_this_round`, which only suppresses the FIRST round and refills
  // on the next round wrap — this pin is permanent for the spawn's lifetime.
  //
  // Stamped as a TOKEN FLAG as well as set on the combatant, because
  // `_resetRoundCounters` recomputes turnsPerRound from `_effectiveActivation`
  // every round: a value only written here would be silently restored to the
  // actor's own activation at the first round wrap (and again after a reload).
  // Same persistence reasoning as the isPhantasm pin next to it.
  const tprRaw = String(row.summon_turns_per_round ?? "").trim();
  const tprNum = Number(tprRaw);
  const turnsPerRoundPin = (tprRaw !== "" && Number.isFinite(tprNum))
    ? Math.max(0, Math.floor(tprNum))
    : null;
  if (tprRaw !== "" && turnsPerRoundPin === null) {
    warn(`skill-effects.summon: summon_turns_per_round "${tprRaw}" on "${row.effect_label}" is not a number — ignoring`);
  }

  // ── Clone-a-target summon (general "turn a creature into your ally") ────────
  // summon_clone_target: spawn a CLONE of each actor resolved by this row's
  // target_ref (e.g. trigger_subject) instead of the fixed summon_actor. General
  // enough for reanimation / capture / permanent-charm / doppelganger. When set:
  //   summon_persist  — keep the cloned Actor after the summon is destroyed
  //                     (archive in folder). Default: the clone is DELETED on
  //                     despawn (see destroy_summon), so nothing accumulates.
  //   summon_folder   — Actor folder for the clone (created if missing).
  //                     Empty → the caster's own folder.
  //   summon_strip_types — CSV of item_type values to DROP on the clone
  //                     (e.g. "weapon,armor,shield,accessory") → keep stats+skills.
  //   summon_overrides — evaluated against the CLONE (its own props), and values
  //                     may be LITERALS (species:"undead", npc_rank:"soldier",
  //                     affinity_4:"IM") or FORMULAS prefixed with "=" (max_hp:
  //                     "=floor(MAX_HP - (1-RANK_IS_SOLDIER)*MAX_HP*0.5)").
  const cloneTarget = row.summon_clone_target === true
    || String(row.summon_clone_target ?? "").trim().toLowerCase() === "true";
  const persistClone = row.summon_persist === true
    || String(row.summon_persist ?? "").trim().toLowerCase() === "true";
  const summonFolderName = String(row.summon_folder ?? "").trim();
  // summon_kind — the KIND of persistent summon this row creates ("minion",
  // "captured", "doppelganger"…). Scopes the cap, the counts and the target refs
  // so two persistent-summon skills owned by the SAME character do not fight over
  // one slot. Without it every non-phantasm/non-Numen spawn shares one bucket,
  // which is precisely how a phantasm once filled Birth of the Cruel's
  // `summon_max: 1` for four weeks (report 2026-07-28-botc-summon-max) — one
  // layer up, and waiting for the second persistent summon.
  // Blank = the legacy unnamed bucket, so existing rows are unaffected.
  const summonKind = String(row.summon_kind ?? "").trim().toLowerCase();
  // summon_clone_suffix — what to call the clone. Was hard-coded "(Reanimated)",
  // which is Birth of the Cruel's word for it; a captured monster or a
  // doppelganger needs its own. Blank keeps the historical default so BotC's
  // existing actors keep their names.
  const cloneSuffix = String(row.summon_clone_suffix ?? "").trim() || "(Reanimated)";
  const stripTypes = String(row.summon_strip_types ?? "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

  // summon_overrides — general per-spawn stat override: a map (object or JSON
  // string) of system.props keys → FORMULA strings, evaluated ONCE against the
  // CASTER's resolver at summon time and written onto each spawned copy's
  // synthetic actor (unlinked token → actor delta; the master actor is never
  // touched). One field covers any prop (hp, level, def_mod, …) instead of a
  // per-stat field zoo. First user: Living Shadow spawns with HP equal to the
  // 25% Current HP its summoner is about to spend —
  //   summon_overrides: { current_hp: "floor(CUR_HP * 0.25)", max_hp: "floor(CUR_HP * 0.25)" }
  // (order the summon row BEFORE the cost row so CUR_HP is the pre-cost value).
  // `ovMap` is the raw override map (kept for the clone path, which evaluates it
  // per-clone). `overrides` is the caster-pre-evaluated map used by the legacy
  // (non-clone) path — behavior unchanged there.
  let overrides = null;
  let ovMap = null;
  const ovRaw = row.summon_overrides;
  if (ovRaw != null && ovRaw !== "") {
    ovMap = ovRaw;
    if (typeof ovRaw === "string") {
      try { ovMap = JSON.parse(ovRaw); } catch {
        warn(`skill-effects.summon: summon_overrides on "${row.effect_label}" is not valid JSON — ignoring`);
        ovMap = null;
      }
    }
    if (!(ovMap && typeof ovMap === "object" && !Array.isArray(ovMap))) ovMap = null;
    if (ovMap && !cloneTarget) {
      const casterActor = ctx.reactorActor ?? null;
      const resolver = ctx.resolver ?? (casterActor
        ? buildSkillResolver({ actor: casterActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? ctx.director?.dCombat?.round ?? 0 })
        : null);
      overrides = {};
      for (const [k, v] of Object.entries(ovMap)) {
        const key = String(k).trim().replace(/[^\w]/g, ""); // bare props keys only — no path escapes
        if (!key) continue;
        overrides[key] = resolver != null ? evaluateFormula(String(v), resolver, 0) : 0;
      }
      if (!Object.keys(overrides).length) overrides = null;
    }
  }

  const director = ctx.director
    ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()
    ?? null;
  const dc = director?.dCombat;
  const scene = dc?.scene ?? null;
  // A persist-clone summon (Birth of the Cruel reanimating the LAST enemy — killing
  // it ends the battle SYNCHRONOUSLY via the side-wipe watcher's updateActor hook,
  // before this creature_defeated reaction's chain runs) tolerates an ended battle:
  // it still creates the standing clone Actor, which re-joins the owner's NEXT battle
  // via reAddPersistentSummons — it just can't spawn a live token into a battle that
  // is already over. Every OTHER summon needs a live battle + scene.
  const battleActive = !!(dc?.started && !dc.ended && scene);
  const persistCloneMode = cloneTarget && persistClone && !!dc;
  if (!battleActive && !persistCloneMode) {
    warn(`skill-effects.summon: no active battle — cannot summon (row "${row.effect_label}")`);
    return { ok: false, kind: "summon", reason: "no-combat" };
  }

  // Side/disposition inherited from the caster — summons are its allies.
  const casterTok = ctx.reactorToken
    ?? ctx.reactorActor?.getActiveTokens?.()?.[0]?.document
    ?? canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === ctx.reactorActor?.uuid)?.document
    ?? null;
  // summon_side "enemy" (Reaper's Keeper of the Dead: Lost Souls rise on the ENEMY side): the summon joins the
  // other side whoever calls it. Default "" = the caster's own side.
  const sideOverride = String(row.summon_side ?? "").trim().toLowerCase();
  const disposition = sideOverride === "enemy" ? -1 : sideOverride === "party" ? 1 : (Number(casterTok?.disposition ?? -1) === 1 ? 1 : -1);
  const side = disposition === -1 ? "enemy" : "party";
  const summonerUuid = ctx.reactorActor?.uuid ?? null;

  // One companion per character (house rule, shared/companion-rule.js). A row
  // that summons a COMPANION (summon_kind "companion": the Mantle's Spirit Hawk)
  // does nothing when its owner already has one linked or on the field — the
  // existing companion wins (Blanche keeps King Gorger). Any other kind is an
  // ordinary summon and is never gated here.
  if (isCompanionKind(summonKind) && summonerUuid) {
    const held = companionOf(summonerUuid);
    if (held) {
      await announceCompanionRefused({
        ownerName: ctx.reactorActor?.name, held, casterToken: casterTok,
        icon: ctx.carrierImg ?? ctx.skill?.img ?? null,
      });
      return { ok: false, kind: "summon", reason: "companion-limit", held: held.name, applied: [] };
    }
  }

  // Caster-front anchor: a token-CENTER point one cell "in front" of the caster,
  // i.e. one grid-step from the caster toward the centre of the scene (the way it
  // faces). spawnLiveDirectorTokens fans from here and skips occupied cells, so a
  // multi-summon spreads out next to it. Null unless summon_at: "caster_front".
  let spawnAnchor = null;
  if (placeAtCasterFront && casterTok && scene) {
    const grid = scene.grid?.size ?? 100;
    const cw = (casterTok.width ?? 1) * grid;
    const ch = (casterTok.height ?? 1) * grid;
    const casterCx = casterTok.x + cw / 2;
    const casterCy = casterTok.y + ch / 2;
    // Face the STAGE centre, not the canvas centre: on a v2 conflict scene the
    // canvas is wider than the play area, so its midpoint sits off the stage.
    const stage = stageOf(scene);
    const towardCenter = (stage.x + stage.w / 2) >= casterCx ? 1 : -1;
    // Clear the caster's RENDERED sprite, not just its grid box: a boss drawn
    // at 825 px on a 1.5-cell token would otherwise get its summons created
    // under its own art (Fafnir's drakes vanished behind her). Ordinary tokens
    // are unchanged — their sprite half-width plus the margin stays under the
    // 1.15-cell step.
    const meshW = Number(casterTok?.object?.mesh?.width) || cw;
    const clear = Math.max(grid * 1.15, meshW / 2 + grid * 0.65);
    spawnAnchor = { x: casterCx + towardCenter * clear, y: casterCy };
  }

  // Robust ref resolver — full uuid, bare actor id, or NAME. spawnLiveDirectorTokens'
  // own resolveActor only handles uuid("Actor.x")/name and SILENTLY no-ops on a bare
  // id, so we resolve to a concrete actor (→ actor.uuid) up front.
  const resolveRef = async (ref) => {
    if (ref.includes(".")) {
      const d = await fromUuid(ref).catch(() => null);
      if (d?.documentName === "Actor") return d;
    }
    const byId = await fromUuid(`Actor.${ref}`).catch(() => null);
    if (byId?.documentName === "Actor") return byId;
    return game.actors?.get?.(ref) ?? game.actors?.getName?.(ref) ?? null;
  };

  // Canonical import (no cache-bust) — director-init isn't the unit under edit.
  const { spawnLiveDirectorTokens } = await import("./director-init.js");

  // summon_max cap — count how many of THIS KIND the caster already has out, so
  // the spawn loop can stop at the limit.
  //
  // Kind-scoped in all three directions, which is the whole point of the cap:
  // every spawned token carries `isSummon`, and a phantasm or a Numen carries its
  // own identity flag ON TOP of it. So "count own summons generally" — what this
  // did for a non-phantasm row — let a DIFFERENT kind occupy the slot. Keren
  // reliably has a Fox fire phantasm out from Create Phantasm, and it filled
  // Birth of the Cruel's single `summon_max: 1`, so BotC could never spawn its
  // minion (report 2026-07-28-botc-summon-max). Her Numen did the same thing.
  //
  // ⚠ NOT the same function as `ownSummonCount` in skill-formulas.js, which this
  // used to say it mirrored. That one powers the authored identifier
  // OWN_SUMMON_COUNT and is deliberately "live summons INCL. phantasms" — a
  // total, with OWN_PHANTASM_COUNT / OWN_NUMEN_COUNT as its narrowed siblings.
  // A per-row cap and a corpus-wide total are different questions; leave it be.
  const countOwnSummons = () => {
    if (!summonerUuid) return 0;
    let n = 0;
    for (const t of (globalThis.canvas?.tokens?.placeables ?? [])) {
      const td = t?.document;
      if (!td?.actor) continue;
      const f = td.flags?.[FLAG_NS] ?? {};
      if (String(f.summonedBy ?? "") !== summonerUuid) continue;
      if (asPhantasm) { if (f.isPhantasm) n++; continue; }
      if (asNumen)    { if (f.isNumen)    n++; continue; }
      // A row that names its KIND counts only that kind. This is the same
      // argument as the phantasm/Numen branches above, generalized: a slot is
      // per-kind or it is not a slot.
      // Unstamped legacy clones count toward ANY named kind — same rule as the
      // identifier and the target refs. Strict here would leave `summon_max: 1`
      // open for a creature the refs can still see. It has to be a CLONE, though:
      // a phantasm or a Numen has no kind stamp either, and counting those let
      // Keren's Fox fire fill Birth of the Cruel's slot.
      if (summonKind) {
        const k = String(f.persistentSummonKind ?? "");
        if (k === summonKind || (!k && f.cloneActorUuid)) n++;
        continue;
      }
      if (f.isSummon && !f.isPhantasm && !f.isNumen) n++;
    }
    return n;
  };
  let liveCount = summonMax ? countOwnSummons() : 0;
  let cappedOut = false;

  // ── Build the spawn plan ────────────────────────────────────────────────
  // Each entry: { actor, cloneOverrides, cloneUuid, deleteOnDespawn }. For the
  // fixed path this is the resolved summon_actor refs; for the clone path it's a
  // freshly-created persistent clone per target_ref-resolved source actor.
  const spawnPlan = [];
  // A cap that is ALREADY full has to be detected before the plan is built, not
  // inside the spawn loop below it. The clone path `Actor.create()`s a persisted
  // "<name> (Reanimated)" world actor while building the plan; the loop's cap
  // check runs after, so a capped-out clone summon left that actor behind
  // forever — unspawned, unreferenced, and carrying none of `summon_overrides`
  // because execution broke before the override write. That junk actor is the
  // symptom reported in 2026-07-28-botc-summon-max.
  //
  // Building nothing also skips the ref resolution on the fixed path, which is
  // pure waste at a full cap. `cappedOut` still routes to the same limit notice
  // and the same `{ ok:false, reason:"summon_max" }` the loop would have given.
  const capAlreadyFull = !!summonMax && liveCount >= summonMax;
  if (capAlreadyFull) {
    cappedOut = true;
  } else if (cloneTarget) {
    // Resolve the actors to clone from this row's target_ref (e.g. trigger_subject).
    let srcTokens = [];
    try { srcTokens = (await resolveTargetRef(row.target_ref, ctx))?.tokens ?? []; }
    catch (e) { warn(`skill-effects.summon: clone_target resolveTargetRef threw`, e); }
    const srcActors = [];
    const seenSrc = new Set();
    for (const t of srcTokens) {
      const a = t?.actor ?? null;
      if (a && !seenSrc.has(a.uuid)) { seenSrc.add(a.uuid); srcActors.push(a); }
    }
    if (!srcActors.length) {
      warn(`skill-effects.summon: summon_clone_target resolved no source actor (target_ref "${row.target_ref}")`);
      return { ok: false, kind: "summon", reason: "no-clone-source" };
    }
    // Resolve the destination folder (explicit name, else the caster's folder).
    let folderId = null;
    const fname = summonFolderName || ctx.reactorActor?.folder?.name || "";
    if (fname) {
      let folder = game.folders?.find?.((f) => f.type === "Actor" && f.name === fname) ?? null;
      if (!folder) { try { folder = await Folder.create({ name: fname, type: "Actor" }); } catch (e) { warn(`skill-effects.summon: folder create failed`, e); } }
      folderId = folder?.id ?? null;
    }
    for (const src of srcActors) {
      const data = src.toObject();
      delete data._id;
      data.name = `${src.name} ${cloneSuffix}`;
      if (folderId) data.folder = folderId;
      if (stripTypes.length && Array.isArray(data.items)) {
        data.items = data.items.filter((it) => !stripTypes.includes(String(it.system?.props?.item_type ?? "").toLowerCase()));
      }
      // summon_clone_statuses — statuses the clone wears permanently (Birth of the
      // Cruel: Zombie, so the raised Minion shows the Zombie cue; user 2026-11-28).
      // Baked into the ACTOR's effects, so they persist with a standing clone.
      if (String(row.summon_clone_statuses ?? "").trim()) {
        const { add, missing } = bakedStatusesFor(row.summon_clone_statuses, data.effects ?? []);
        if (add.length) data.effects = [...(data.effects ?? []), ...add];
        if (missing.length) warn(`skill-effects.summon: summon_clone_statuses on "${row.effect_label}" — no status template for ${missing.join(", ")}`);
      }
      // A PERSISTED clone is a standing ally of its summoner across battles:
      // tag the clone ACTOR (tokens are transient — gone between battles) with
      // the owner link so reAddPersistentSummons can re-instate it when the owner
      // next fights. (Reanimated minion, captured monster, permanent doppelganger.)
      if (persistClone) {
        data.flags = data.flags ?? {};
        data.flags[FLAG_NS] = {
          ...(data.flags[FLAG_NS] ?? {}),
          isPersistentSummon: true,
          summonOwnerActorUuid: summonerUuid,
          // 🩸 The activation pin has to live on the ACTOR for a PERSISTED summon.
          // `combatantPinnedTurns` reads a TOKEN flag, and a persistent summon's
          // token is destroyed at battle end and rebuilt by reAddPersistentSummons
          // next conflict — which re-stamped isSummon/summonedBy/cloneActorUuid/
          // deleteCloneOnDeath but NOT turnsPerRound. So the pin silently expired
          // after battle 1: `_effectiveActivation` fell through to
          // `readActivations(cloneActor)` = 1 and the Minion took a turn of its own
          // AND still got Birth of the Cruel's turn_end free action — acting twice
          // per round, the exact opposite of what the pin is for. The Numen never
          // hit this because it is re-summoned (and so re-pinned) every cast.
          // Same reason the pin cannot simply be re-derived: the summoning ROW is
          // long gone by the time the next battle starts.
          ...(turnsPerRoundPin !== null ? { summonTurnsPerRound: turnsPerRoundPin } : {}),
          // The kind travels on the ACTOR, not just the token — the token is
          // rebuilt every battle, and the per-owner/per-kind counts have to answer
          // out of conflict too (where there is no token at all).
          ...(summonKind ? { persistentSummonKind: summonKind } : {}),
        };
      }
      let clone = null;
      try { clone = await Actor.create(data); } catch (e) { warn(`skill-effects.summon: clone create failed for ${src.name}`, e); }
      if (!clone) continue;
      // Evaluate overrides against the CLONE (original props): "=" prefix → formula,
      // else literal (numeric or string). Order-safe: read pre-mutation props.
      let cloneOv = null;
      if (ovMap) {
        const resolver = buildSkillResolver({ actor: clone, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? ctx.director?.dCombat?.round ?? 0 });
        cloneOv = {};
        for (const [k, raw] of Object.entries(ovMap)) {
          const key = String(k).trim().replace(/[^\w]/g, "");
          if (!key) continue;
          const s = String(raw).trim();
          cloneOv[key] = s.startsWith("=") ? String(evaluateFormula(s.slice(1), resolver, 0)) : s;
        }
        if (!Object.keys(cloneOv).length) cloneOv = null;
      }
      // deleteOnDespawn: non-persist clones vanish on ANY despawn (within-battle).
      // deleteOnDeath: persist clones survive a plain despawn (battle end) but are
      // deleted when the creature is actually DESTROYED (0-HP defeat / destroy_summon),
      // so a persistent ally is reclaimed on death yet re-joins across battles.
      spawnPlan.push({ actor: clone, cloneOverrides: cloneOv, cloneUuid: clone.uuid, deleteOnDespawn: !persistClone, deleteOnDeath: persistClone });
    }
  } else {
    let fixedRefs = refs;
    if (boundRef) {
      let bound = await resolveRef(boundRef);
      // Backstop for a binding written around the Party Menu's own checks: never
      // spawn the caster itself, the Field, a guest, or another standing summon
      // (whose linked actor would be dragged into this fight).
      const bf = bound?.flags?.[FLAG_NS] ?? {};
      if (bound && (bound.id === ctx.reactorActor?.id || bound.type === "_template"
          || bf.isField || bf.bdGuest || bf.isPersistentSummon)) {
        warn(`skill-effects.summon: bound summon ${bound.name} on "${row.effect_label}" is not summonable — using the authored summon_actor`);
        bound = null;
      }
      if (bound) {
        spawnPlan.push({ actor: bound, cloneOverrides: null, cloneUuid: null, deleteOnDespawn: false, deleteOnDeath: false });
        fixedRefs = [];
        log(`skill-effects.summon: "${row.effect_label}" uses ${ctx.reactorActor?.name ?? "caster"}'s bound summon ${bound.name}`);
      } else {
        warn(`skill-effects.summon: bound summon "${boundRef}" on "${row.effect_label}" not found — using the authored summon_actor`);
      }
    }
    for (const ref of fixedRefs) {
      const actor = await resolveRef(ref);
      if (!actor) { warn(`skill-effects.summon: actor "${ref}" not found`); continue; }
      spawnPlan.push({ actor, cloneOverrides: null, cloneUuid: null, deleteOnDespawn: false, deleteOnDeath: false });
    }
  }

  const applied = [];
  const spawnedDocs = [];
  for (const unit of spawnPlan) {
    const actor = unit.actor;
    for (let i = 0; i < count; i++) {
      if (summonMax && liveCount >= summonMax) {
        cappedOut = true;
        log(`skill-effects.summon: at summon_max=${summonMax} for "${row.effect_label}" — skipping spawn of ${actor.name}`);
        break;
      }
      // Clone overrides are applied to the clone ACTOR before spawn so the token
      // (linked or unlinked) inherits the mutated data.
      if (unit.cloneOverrides) {
        const upd = {};
        for (const [k, v] of Object.entries(unit.cloneOverrides)) upd[`system.props.${k}`] = String(v);
        try { await actor.update(upd); } catch (e) { warn(`skill-effects.summon: clone override apply failed for ${actor.name}`, e); }
      }
      // Battle already over (persistCloneMode): the standing clone Actor is built +
      // tagged + stat-overridden above; there's no live combat to spawn a token into,
      // so record it as persisted-only and let reAddPersistentSummons instate it next
      // battle. (Reanimating the LAST enemy lands here — the kill ended the battle.)
      if (!battleActive) {
        applied.push({ actor: actor.name, tokenUuid: null, combatantId: null, side, persistedOnly: true, ...(unit.cloneUuid ? { clone: true } : {}) });
        // Mark it placed, or the surplus sweep below deletes the clone it just made.
        unit._spawned = true;
        liveCount++;
        continue;
      }
      let tokenDoc = null;
      try {
        const hiddenSpawn = row.summon_hidden === true || String(row.summon_hidden ?? "").trim().toLowerCase() === "true";
        const out = await spawnLiveDirectorTokens({ scene, actorUuids: [actor.uuid], disposition, anchor: spawnAnchor, casterTokenId: casterTok?.id ?? null,
          tokenData: hiddenSpawn ? { alpha: 0, flags: { [FLAG_NS]: { [REVEAL_AFTER_ANIM]: true } } } : null });
        if (hiddenSpawn && out?.[0]) scheduleRevealFallback(out[0].uuid);
        tokenDoc = out?.[0] ?? null;
      } catch (e) { warn(`skill-effects.summon: spawn threw for ${actor.name}`, e); }
      // No orphan cleanup here on purpose. The post-loop sweep below already
      // deletes an unspawned clone, guarded on `unit._spawned` — and that guard is
      // load-bearing: with `summon_count > 1`, copy 1 can spawn and copy 2 fail, so
      // an unguarded delete here would destroy a clone whose token is already live.
      // Persistent summons now spawn LINKED, which makes that worse than a leak —
      // deleting the Actor takes the live token with it.
      if (!tokenDoc) { warn(`skill-effects.summon: spawn produced no token for ${actor.name}`); continue; }
      let c = null;
      try {
        c = dc.addCombatant({ tokenDoc, actorDoc: tokenDoc.actor ?? actor, side, disposition });
        // Phantasm: never takes its own turn (acts on the summoner's turn). Pin
        // 0 turns/round now; director-combat._effectiveActivation also returns 0
        // for isPhantasm tokens so it stays 0 across round resets + reload.
        if (asPhantasm && c) { c.turnsPerRound = 0; c.turnsRemaining = 0; }
        // Authored activation pin (summon_turns_per_round). Applied here so the
        // spawn is correct on the round it appears; the token flag stamped below
        // is what keeps it correct across round wraps and reloads.
        else if (turnsPerRoundPin !== null && c) {
          c.turnsPerRound = turnsPerRoundPin;
          c.turnsRemaining = actThisRound ? turnsPerRoundPin : 0;
        }
        // act-this-round gate: false → ineligible until the next round wrap, which
        // refills turnsRemaining = turnsPerRound via _resetRoundCounters.
        else if (!actThisRound && c) c.turnsRemaining = 0;
      } catch (e) { warn(`skill-effects.summon: addCombatant threw for ${actor.name}`, e); }
      // Tag the spawned token so the battle-end summon sweep reaps it (+ isPhantasm
      // so _effectiveActivation pins it to 0 turns and own_summons can find it).
      // Clone tokens also carry the clone-actor uuid + a delete-on-despawn flag so
      // destroy_summon can clean the persisted Actor.
      try {
        await tokenDoc.update({
          [`flags.${FLAG_NS}.summonedBy`]: summonerUuid,
          [`flags.${FLAG_NS}.isSummon`]: true,
          ...(asPhantasm ? { [`flags.${FLAG_NS}.isPhantasm`]: true } : {}),
          ...(asNumen ? { [`flags.${FLAG_NS}.isNumen`]: true } : {}),
          ...(turnsPerRoundPin !== null ? { [`flags.${FLAG_NS}.turnsPerRound`]: turnsPerRoundPin } : {}),
          ...(summonKind ? { [`flags.${FLAG_NS}.persistentSummonKind`]: summonKind } : {}),
          ...(unit.cloneUuid ? {
            [`flags.${FLAG_NS}.cloneActorUuid`]: unit.cloneUuid,
            [`flags.${FLAG_NS}.deleteCloneOnDespawn`]: unit.deleteOnDespawn,
            [`flags.${FLAG_NS}.deleteCloneOnDeath`]: !!unit.deleteOnDeath,
          } : {}),
        });
      } catch (e) { warn(`skill-effects.summon: tag write failed for ${actor.name}`, e); }
      // Legacy (non-clone) summon_overrides → the spawned copy's props (values
      // pre-evaluated against the caster; clone overrides were already applied).
      if (!unit.cloneOverrides && overrides && tokenDoc.actor) {
        const upd = {};
        for (const [k, v] of Object.entries(overrides)) upd[`system.props.${k}`] = String(v);
        try { await tokenDoc.actor.update(upd); }
        catch (e) { warn(`skill-effects.summon: summon_overrides write failed for ${actor.name}`, e); }
      }
      applied.push({ actor: actor.name, tokenUuid: tokenDoc.uuid, combatantId: c?.id ?? null, side, actThisRound, asPhantasm, ...(unit.cloneUuid ? { clone: true } : {}) });
      spawnedDocs.push(tokenDoc);
      unit._spawned = true;
      liveCount++;
    }
    if (cappedOut) break;
  }

  // The guard above catches a cap that was ALREADY full; this catches one that
  // fills PART-WAY through the plan — several clone sources, or summon_count > 1
  // with fewer slots than that. Those surplus clones are persisted world actors
  // that nothing spawned and nothing references, so they are junk of exactly the
  // same kind. Deleted by the ids THIS call created (`unit.cloneUuid`) and never
  // by name or predicate — a name match would reap a legitimate standing ally
  // from an earlier battle.
  for (const unit of spawnPlan) {
    if (!unit.cloneUuid || unit._spawned) continue;
    try {
      const doc = await fromUuid(unit.cloneUuid).catch(() => null);
      if (doc?.documentName !== "Actor") continue;
      await doc.delete();
      log(`skill-effects.summon: deleted unspawned clone "${doc.name}" — the cap filled before it could spawn`);
    } catch (e) { warn(`skill-effects.summon: unspawned-clone cleanup failed for ${unit.cloneUuid}`, e); }
  }

  // Surface the cap to the player when nothing spawned because the limit was
  // already reached (the menu normally dims the option first, but a direct/forced
  // invocation can still land here). Headless (passive/no-DOM) just logs.
  if (cappedOut && !applied.length) {
    const noun = asPhantasm ? "Phantasm" : "summon";
    const msg = `${noun} limit reached (max ${summonMax}).`;
    if (!ctx.isPassive && typeof ui !== "undefined" && ui?.notifications) {
      try { ui.notifications.warn(msg); } catch { /* non-fatal */ }
    } else {
      log(`skill-effects.summon: ${msg}`);
    }
    return { ok: false, kind: "summon", reason: "summon_max", applied: [] };
  }

  // Refresh the turn tracker so the new combatant(s) appear immediately. Only when
  // the battle is live — a persist-clone built into an ended battle has no roster to
  // refresh (it re-joins next battle via reAddPersistentSummons).
  if (applied.length && battleActive) {
    try {
      const { refreshTurnActions } = await import("./director-round-banner.js");
      refreshTurnActions?.(dc);
    } catch (e) { warn("skill-effects.summon: banner refresh threw", e); }
    try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "add" }); } catch (_e) {}
    log(`skill-effects.summon: row "${row.effect_label}" summoned ${applied.length} (${applied.map((a) => a.actor).join(", ")}; actThisRound=${actThisRound})`);
  } else if (applied.length && !battleActive) {
    log(`skill-effects.summon: row "${row.effect_label}" created ${applied.length} PERSISTED clone(s) into an ended battle (${applied.map((a) => a.actor).join(", ")}) — will re-join next battle`);
  }
  // Register the spawned tokens under THIS row's effect_label — exactly like a
  // targeting row — so a later chain row can `target_ref: "<this label>"` to act
  // on the just-summoned creature (take_turn_next → Living Shadow acts immediately).
  // resolveTargetRef checks the resolvedTargets memo first, so the label resolves
  // to these tokens without trying to re-run the summon row as a targeting row.
  if (!ctx.resolvedTargets) ctx.resolvedTargets = new Map();
  ctx.resolvedTargets.set(row.effect_label, { ok: spawnedDocs.length > 0, tokens: spawnedDocs });
  // Also expose the most-recent summon for the `last_summoned` candidate_source.
  ctx.lastSummonedTokenUuids = applied.map((a) => a.tokenUuid).filter(Boolean);
  // A clone that could not be created or a token that could not be placed arrives
  // here with nothing applied. The chain has to stop, or the rows after it run for a
  // creature that does not exist (Birth of the Cruel would charge its cost and toll).
  if (!applied.length) return { ok: false, kind: "summon", reason: "nothing-spawned", applied };
  return { ok: true, kind: "summon", applied };
}

// ── Retained summons that fell: "they flee and rejoin you … with HP equal to
// their Crisis score" (Faithful Companion). A summon stamped
// `persistentSummonRetainOnDefeat` keeps its world Actor through a 0-HP defeat
// (the defeat reactor removes only the token); this puts it back on its feet.
// Called from the battle-end sweep (so the sheet reads Crisis, not 0, between
// fights) and again from reAddPersistentSummons as a safety net for an actor
// that reached 0 outside a director battle. No-op above 0 HP.
export async function restoreRetainedSummonAtCrisis(actor) {
  if (actor?.flags?.[FLAG_NS]?.persistentSummonRetainOnDefeat !== true) return false;
  const hp = Number(actor.system?.props?.current_hp ?? 0) || 0;
  if (hp > 0) return false;
  const { crisisThreshold } = await import("./crisis-reactor.js");
  const crisis = Math.max(1, Number(crisisThreshold(actor)) || 1);
  await actor.update({ "system.props.current_hp": String(crisis) });
  // The KO marker is normally lifted by the defeat reactor on the next HP
  // ledger event; a direct restore never raises one, so lift it here.
  const ko = Array.from(actor.effects ?? []).filter((e) => e?.flags?.[FLAG_NS]?.bdDefeated === true).map((e) => e.id);
  if (ko.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ko);
  log(`retained summon ${actor.name} fled at 0 HP → restored to Crisis (${crisis} HP)`);
  return true;
}

// Battle-end pass over every retained persistent summon (world actors only —
// a linked companion's HP lives there). Returns how many were restored.
export async function sweepRetainedSummonsAtSceneEnd() {
  let restored = 0;
  for (const a of (game.actors?.contents ?? [])) {
    const f = a.flags?.[FLAG_NS] ?? {};
    if (!f.isPersistentSummon || f.persistentSummonRetainOnDefeat !== true) continue;
    try { if (await restoreRetainedSummonAtCrisis(a)) restored++; }
    catch (e) { warn(`sweepRetainedSummonsAtSceneEnd: ${a.name} threw`, e); }
  }
  return restored;
}

// ── reAddPersistentSummons — battle-start re-instatement of standing allies ──
// A persist:true clone summon (Birth of the Cruel's reanimated minion; also a
// captured monster / permanent doppelganger) survives between battles as a world
// Actor tagged `isPersistentSummon` + `summonOwnerActorUuid`. When its owner next
// enters a conflict, re-add it to the combat on the owner's side: spawn a fresh
// token + combatant (the prior battle's token is gone) and re-stamp the summon
// lifecycle flags (isSummon / summonedBy / cloneActorUuid / deleteCloneOnDeath) so
// its death cleanup + one-at-a-time gating keep working. Dedup is by the
// cloneActorUuid token flag (robust to linked/unlinked spawns) so a reload/re-entry
// never double-adds. Called at conflict_start (after sweepDefeat).
export async function reAddPersistentSummons(director) {
  const dc = director?.dCombat;
  if (!dc?.started || dc.ended || !dc.scene) return { ok: true, added: 0 };
  if (!game.user?.isGM) return { ok: true, added: 0 };
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  if (typeof bd?.addCombatant !== "function") return { ok: true, added: 0 };

  // Party-side owners present + clone uuids already in this combat (dedup key).
  const partyOwners = new Set();
  const presentCloneUuids = new Set();
  for (const c of dc.combatants ?? []) {
    if (c.side === "party" && c.actorDoc?.uuid) partyOwners.add(c.actorDoc.uuid);
    const cf = c.tokenDoc?.flags?.[FLAG_NS] ?? {};
    if (cf.cloneActorUuid) presentCloneUuids.add(cf.cloneActorUuid);
    // A LINKED persistent summon already in the roster by any other route (a
    // hand-placed companion token, a roster pick) carries no cloneActorUuid on
    // its token — dedup on the actor itself too, or it would be spawned twice.
    if (c.actorDoc?.flags?.[FLAG_NS]?.isPersistentSummon && c.actorDoc?.uuid) presentCloneUuids.add(c.actorDoc.uuid);
  }
  if (!partyOwners.size) return { ok: true, added: 0 };

  const toAdd = [];
  for (const a of (game.actors?.contents ?? [])) {
    const f = a.flags?.[FLAG_NS] ?? {};
    if (!f.isPersistentSummon) continue;
    const owner = String(f.summonOwnerActorUuid ?? "");
    if (!partyOwners.has(owner)) continue;      // owner not fighting this battle
    if (presentCloneUuids.has(a.uuid)) continue; // already in combat
    toAdd.push({ actor: a, owner });
  }

  let added = 0;
  // One companion per character (shared/companion-rule.js): a second standing
  // companion linked to the same owner (legacy data — the Party Menu bind
  // already replaces rather than adds) is not fielded; the first one wins. A
  // linked companion always outranks a gear-granted one, which the summon gate
  // refuses while this one is linked, so nothing here yields to a token.
  const companionOwners = new Map();
  for (const { actor, owner } of toAdd) {
    if (isCompanionKind(actor.flags?.[FLAG_NS]?.persistentSummonKind)) {
      if (companionOwners.has(owner)) {
        log(`reAddPersistentSummons: ${actor.name} not fielded — owner ${owner} already has a companion (${companionOwners.get(owner)})`);
        continue;
      }
      companionOwners.set(owner, actor.name);
    }
    try {
      // A summon that is meant to SURVIVE its own defeat (Faithful Companion:
      // "if your companion falls to 0 HP, they flee and rejoin you at the start
      // of the next scene, with HP equal to their Crisis score") is stamped
      // `persistentSummonRetainOnDefeat` on the ACTOR. Its 0-HP defeat then
      // only removes the token (see the deleteCloneOnDeath stamp below). The
      // battle-end sweep normally restores it to Crisis right away; this is the
      // safety net for one that reached 0 outside a director battle — it must
      // be above 0 BEFORE the spawn, or the defeat sweep drops it on landing.
      const retain = actor.flags?.[FLAG_NS]?.persistentSummonRetainOnDefeat === true;
      if (retain) await restoreRetainedSummonAtCrisis(actor);
      const res = await bd.addCombatant({ actorUuid: actor.uuid, side: "party" });
      if (!res?.ok || !res.tokenUuid) { warn(`reAddPersistentSummons: addCombatant failed for ${actor.name}: ${res?.error}`); continue; }
      const td = await fromUuid(res.tokenUuid).catch(() => null);
      const tdoc = td?.document ?? td ?? null;
      if (tdoc) {
        // Re-stamp the activation pin from the ACTOR. Without this the rebuilt
        // token carries no `turnsPerRound` flag, combatantPinnedTurns returns null,
        // and a Minion pinned to 0 turns at summon time silently regains a full turn
        // from its second battle onward — while still receiving its owner's turn_end
        // free action. See the stamp in applySummonEffect for the full trail.
        const pin = actor.flags?.[FLAG_NS]?.summonTurnsPerRound;
        // A clone created BEFORE this stamp existed carries no pin, so the re-stamp
        // below is skipped and `_effectiveActivation` falls back to the actor's own
        // activation — the double-acting bug, for exactly the summons that predate
        // the fix. We cannot infer the intended pin here (the summoning row is long
        // gone), and defaulting it to 0 would be wrong for a persistent summon that
        // is MEANT to take its own turn. So make it loud instead of silent: this
        // world has no such actor (measured), but another store may.
        if (pin === undefined || pin === null || pin === "") {
          warn(`reAddPersistentSummons: "${actor.name}" has no summonTurnsPerRound flag `
            + `(clone predates the activation-pin stamp) — its turns/round will be read off the `
            + `actor. If it is meant to hold none, set flags.${FLAG_NS}.summonTurnsPerRound = 0 on it.`);
        }
        await tdoc.update({
          [`flags.${FLAG_NS}.isSummon`]: true,
          [`flags.${FLAG_NS}.summonedBy`]: owner,
          [`flags.${FLAG_NS}.cloneActorUuid`]: actor.uuid,
          // A retained summon keeps its world Actor through a 0-HP defeat (the
          // defeat reactor then removes only the token); everything else is
          // reclaimed on death exactly as before.
          [`flags.${FLAG_NS}.deleteCloneOnDeath`]: !retain,
          ...(actor.flags?.[FLAG_NS]?.persistentSummonKind
            ? { [`flags.${FLAG_NS}.persistentSummonKind`]: actor.flags[FLAG_NS].persistentSummonKind } : {}),
          ...(pin !== undefined && pin !== null && pin !== ""
            ? { [`flags.${FLAG_NS}.turnsPerRound`]: pin } : {}),
        });
        // The combatant was built by addCombatant BEFORE the flag landed, so its
        // turnsPerRound/turnsRemaining were read off the actor. Correct them now
        // rather than waiting for the next round wrap to recompute.
        if (pin !== undefined && pin !== null && pin !== "") {
          const n = Math.max(0, Math.floor(Number(pin) || 0));
          const c = (dc.combatants ?? []).find((x) => x.tokenDoc?.uuid === tdoc.uuid);
          if (c) { c.turnsPerRound = n; c.turnsRemaining = Math.min(c.turnsRemaining ?? 0, n); }
        }
      }
      added++;
      log(`reAddPersistentSummons: re-added ${actor.name} (owner ${owner})`);
    } catch (e) { warn(`reAddPersistentSummons: threw for ${actor.name}`, e); }
  }
  return { ok: true, added };
}

import { takeTurnNextRefusal } from "./take-turn-next-rules.js";
export { takeTurnNextRefusal };

// ── take_turn_next — a creature acts IMMEDIATELY after the current turn ──────
// General turn-manipulation primitive: resolve target_ref → refuse a creature
// that already took its turn this round or is acting now (takeTurnNextRefusal) →
// grant the creature a turn if it has none (turnsRemaining = 1, so it's eligible
// this round) → mark it forced-next on the dCombat (consumed by nextTurn,
// overriding side alternation). Users: Living Shadow (Geist: `lsh_act` on the
// fresh summon, `lsh_next` after each of Geist's turns), Ouroboros Dance,
// Trailblaze Strike, Stolen Time, Crushing Chariot. (Create Phantasm: Numen does
// NOT use it: its summon acts through a turn_end free_action row.)
// target_ref defaults to last_summoned.
export async function applyTakeTurnNextEffect(row, ctx) {
  if (ctx?.mode === "preview") return { ok: true, kind: "take_turn_next", applied: [], reason: "preview" };
  const director = ctx.director
    ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()
    ?? null;
  const dc = director?.dCombat ?? ctx.dCombat ?? null;
  if (!dc?.started || dc.ended) return { ok: false, kind: "take_turn_next", reason: "no-combat" };
  // A boss rule closed the round (user rule 2026-12-13): no pin, no forced-next,
  // and no turn granted (the grant below would override the cut's zero). Checked
  // before the target resolves, so nothing is touched. takeTurnNextRefusal stays
  // as it is (it also feeds ACTED_THIS_ROUND).
  if (extraActivationsClosed(director ?? { dCombat: dc })) {
    log("take_turn_next: refused — the round is closed to extra activations");
    return { ok: false, kind: "take_turn_next", applied: [], reason: "round-closed" };
  }
  const tr = await resolveTargetRef(row.target_ref || "last_summoned", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "take_turn_next", reason: tr.reason ?? "no-targets" };
  const applied = [];
  const refused = [];
  const alreadyNext = [];
  // Are we BETWEEN turns? A turn_end reaction resolves AFTER TURN_END already
  // called nextTurn() (which cleared currentCombatantId and consumed any
  // forced-next slot). A deferred forceNextTurn() here would sit unconsumed
  // until the NEXT turn transition — one turn too late — so "acts immediately
  // after you" never lands (e.g. Ouroboros Dance danced at turn_END, vs
  // turn_START which sets the slot before that nextTurn() runs). When
  // mid-transition we PIN the combatant directly, the same override nextTurn()
  // applies at its step 1b; TURN_START honors a non-null currentCombatantId
  // without re-picking (state-handlers TurnStart).
  const betweenTurns = dc.currentCombatantId == null;
  for (const token of tr.tokens) {
    const c = dc.combatants?.find?.((x) => x.tokenId === token.id || x.tokenDoc?.uuid === token.uuid);
    if (!c) { warn(`skill-effects.take_turn_next: ${token.name ?? token.uuid} is not a combatant`); continue; }
    // Only a creature that still has a turn to take this round may be moved up.
    // Never hand a turn BACK to one that already spent it, or to the one acting now.
    const why = takeTurnNextRefusal(dc, c);
    if (why === "already-next") {
      // Pinned to act next, turn not started (turn_end window after a forced /
      // follow-up pin). Nothing to move; succeed without touching the counters.
      alreadyNext.push(c.id);
      log(`take_turn_next: ${c.name} already acts next — no-op`);
      continue;
    }
    if (why) {
      refused.push({ id: c.id, name: c.name, reason: why });
      log(`take_turn_next: refused ${c.name} (${why})`);
      continue;
    }
    // Ensure it has a turn to take this round (a fresh summon has 0).
    if (!(c.turnsRemaining > 0)) c.turnsRemaining = Math.max(1, c.turnsPerRound || 1);
    if (betweenTurns) {
      dc.currentSide = c.side;
      dc.currentCombatantId = c.id;      // PIN — TURN_START honors it (no re-pick)
      dc.pinnedAheadId = c.id;           // pinned, turn not started (lockPhase clears)
      dc.forcedNextCombatantId = null;
    } else {
      dc.forceNextTurn(c.id);
    }
    applied.push(c.id);
  }
  if (applied.length) { try { dc._notifyTurnActions?.(); } catch {} }
  const extra = { ...(refused.length ? { refused } : {}), ...(alreadyNext.length ? { alreadyNext } : {}) };
  if (!applied.length && !alreadyNext.length && refused.length) {
    const WHY = { "acting-now": "is taking their turn right now", "already-acted": "has already taken their turn this round" };
    const msg = `Take turn next: ${refused.map((r) => `${r.name ?? "That creature"} ${WHY[r.reason] ?? "cannot take the next turn"}`).join("; ")}.`;
    // Same gate as the summon-cap toast: a player-facing toast only for a live,
    // non-passive use; passive / headless contexts just log.
    if (!ctx.isPassive && typeof ui !== "undefined" && ui?.notifications) {
      try { ui.notifications.info(msg); } catch { /* non-fatal */ }
    } else {
      log(`skill-effects.take_turn_next: ${msg}`);
    }
    return { ok: false, kind: "take_turn_next", applied, ...extra, reason: refused[0].reason };
  }
  return { ok: !!(applied.length || alreadyNext.length), kind: "take_turn_next", applied, ...extra };
}

// ── modify_turns ──────────────────────────────────────────────────────────
//
// Adjust a target combatant's available turns (FU action economy: one "turn" =
// one action; turnsPerRound from system.props.activation). The reusable knob
// behind "the target performs N fewer/more actions on their next turn"
// (Entropist's Stop = -1, min 0 — a ONE-TIME loss of one activation). Resolves
// the live DirectorCombat, finds each target's combatant, evaluates `turns_delta`
// (signed formula, default -1) and:
//   - absorbs the change into this round's `turnsRemaining` first (their next
//     action this round), clamped to `turns_floor` (default 0);
//   - any reduction that can't land this round (target already out of turns) is
//     carried as a ONE-TIME debt (combatant.flags.pendingTurnDebt), consumed at
//     the next round-reset (DirectorCombat._resetRoundCounters) so it lands on
//     their genuine NEXT turn — and only once (RAW: "one fewer action on their
//     next turn").
// Positive deltas (grant an extra action) never floor, so they apply in full
// this round and leave no debt. No combat / non-combatant target → no-op (warn).
// A reload mid-combat drops an un-consumed debt (combatants rebuild from
// persistent state) — acceptable for a next-turn-scoped effect.
export async function applyModifyTurnsEffect(row, ctx) {
  if (ctx?.mode === "preview") return { ok: true, kind: "modify_turns", applied: [], reason: "preview" };
  const director = ctx.director
    ?? globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.()
    ?? null;
  const dc = director?.dCombat ?? ctx.dCombat ?? null;
  if (!dc?.started || dc.ended) return { ok: false, kind: "modify_turns", reason: "no-combat" };

  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "modify_turns", reason: tr.reason ?? "no-targets" };

  const floor = Math.max(0, Math.floor(Number(row.turns_floor ?? 0)) || 0);
  const applied = [];
  for (const token of tr.tokens) {
    const c = dc.combatants?.find?.((x) => x.tokenId === token.id || x.tokenDoc?.uuid === token.uuid);
    if (!c) { warn(`skill-effects.modify_turns: ${token.name ?? token.uuid} is not a combatant`); continue; }
    const resolver = buildSkillResolver({
      actor: c.actorDoc ?? token.actor, payload: ctx.payload, skill: ctx.skill, round: dc.round ?? 0,
    });
    const delta = Math.round(Number(evaluateFormula(String(row.turns_delta ?? "-1"), resolver, -1)));
    if (!Number.isFinite(delta) || delta === 0) {
      applied.push({ id: c.id, delta: 0, turnsRemaining: c.turnsRemaining }); continue;
    }
    // Turn-loss immunity (actor flag immuneTurnLoss, e.g. Iron Colossus): a
    // one-turn monster hit by Stop would lose its whole round. Gains still land.
    const tActor = c.actorDoc ?? token.actor;
    if (delta < 0 && tActor?.flags?.["fabula-ultima-companion"]?.immuneTurnLoss === true) {
      log(`modify_turns: ${c.name} is immune to losing turns (${delta} ignored)`);
      fireStatusImmuneVfx({ tokenUuid: token.document?.uuid ?? token.uuid, statusName: (ctx.skill ? shortSkillName(ctx.skill) : "") || "Stop" });
      applied.push({ id: c.id, delta: 0, immune: true, turnsRemaining: c.turnsRemaining }); continue;
    }
    // A boss rule closed the round (user rule 2026-12-13): a GAIN is refused
    // (losses still land: they carry as debt like any other).
    if (delta > 0 && extraActivationsClosed(director ?? { dCombat: dc })) {
      log(`modify_turns: ${c.name} +${delta} refused — the round is closed to extra activations`);
      applied.push({ id: c.id, delta: 0, refused: "round-closed", turnsRemaining: c.turnsRemaining }); continue;
    }
    const cur = Number(c.turnsRemaining ?? 0);
    const newRem = Math.max(floor, cur + delta);
    const absorbed = newRem - cur;       // signed amount that landed this round
    c.turnsRemaining = newRem;
    const leftover = delta - absorbed;   // reduction not absorbable this round → next turn = next round
    if (leftover < 0) c.flags.pendingTurnDebt = Math.min(0, Number(c.flags.pendingTurnDebt ?? 0) + leftover);
    log(`modify_turns: ${c.name} ${delta >= 0 ? "+" : ""}${delta} turn(s) → ${c.turnsRemaining}/${c.turnsPerRound}${leftover < 0 ? ` (carry ${leftover} to next round)` : ""}`);
    applied.push({ id: c.id, delta, turnsRemaining: c.turnsRemaining, carried: leftover < 0 ? leftover : 0 });
  }
  if (applied.length) { try { dc._notifyTurnActions?.(); } catch {} }
  return { ok: !!applied.length, kind: "modify_turns", applied };
}

// ── create_bond ────────────────────────────────────────────────────────────
//
// Form a Fabula Ultima Bond on the CASTER (reactorActor) toward each resolved
// target. NON-DESTRUCTIVE: never overwrites the player's real `bond_<N>` props —
// it applies an AE TO SELF carrying `flags.fabula-ultima-companion.bondAE =
// { bond_name, emotions:[…] }`. The bond reader getBondSlots() (skill-formulas.js)
// folds these AEs in, so every BOND_* identifier (BOND_STRENGTH / BOND_COUNT /
// BOND_WITH_ANY_TARGET …) counts them like a real bond slot.
//
// The AE itself is CONFIGURED data, not hardcoded: `ae_template_ref` resolves an
// embedded "Bond of Hatred"-style AE (icon, name, description, statuses, and its
// `flags.…bondAE.emotions` + any lifetime opt-in). create_bond clones it and
// injects ONLY the dynamic `bond_name` (the picked creature) before applying to
// self — because that "apply to ME, referencing a DIFFERENT creature" shape is
// what plain apply_ae can't express. Falls back to a minimal inline AE when no
// template is given (`bond_emotion`, default "hatred").
//
// Duration: stamps `directorAppliedBy` with NO `charges` counter → no 3-turn
// tick; the scene-end sweep clears it UNLESS the template opts into
// `directorPermanent`/`crossScene` (so duration stays author-configurable). RAW
// guard: skips a target already bonded (real prop OR existing bondAE), by name.
const FU_BOND_PROP_SLOTS = ["1", "2", "3", "4", "5", "6", "temp"];
function collectBondedNames(actor) {
  const taken = new Set();
  const p = actor?.system?.props ?? {};
  for (const n of FU_BOND_PROP_SLOTS) {
    const nm = String(p[`bond_${n}`] ?? "").trim();
    if (nm) taken.add(nm.toLowerCase());
  }
  for (const eff of (actor?.appliedEffects ?? actor?.effects ?? [])) {
    const bn = eff?.flags?.[FLAG_NS]?.bondAE?.bond_name;
    if (bn) taken.add(String(bn).trim().toLowerCase());
  }
  return taken;
}

// nameLower → Set(emotionsLower) of the actor's CURRENT bonds, mirroring
// getBondSlots' AE-override (an AE bondAE replaces a same-name prop bond's
// emotions). Lets create_bond skip only when the target already carries the
// emotion it would apply — while still applying (and runtime-overriding) over
// a DIFFERENT existing Bond.
function collectBondEmotions(actor) {
  const map = new Map();
  const p = actor?.system?.props ?? {};
  const toSet = (arr) => new Set(arr.map((e) => String(e ?? "").trim().toLowerCase()).filter(Boolean));
  for (const n of FU_BOND_PROP_SLOTS) {
    const nm = String(p[`bond_${n}`] ?? "").trim();
    if (!nm) continue;
    map.set(nm.toLowerCase(), toSet([p[`emotion_${n}_1`], p[`emotion_${n}_2`], p[`emotion_${n}_3`]]));
  }
  for (const eff of (actor?.appliedEffects ?? actor?.effects ?? [])) {
    const b = eff?.flags?.[FLAG_NS]?.bondAE;
    if (!b) continue;
    const nm = String(b.bond_name ?? b.name ?? "").trim();
    if (!nm) continue;
    const emo = Array.isArray(b.emotions) ? b.emotions : [b.emotion_1, b.emotion_2, b.emotion_3];
    map.set(nm.toLowerCase(), toSet(emo));   // AE overrides prop emotions
  }
  return map;
}
async function applyCreateBondEffect(row, ctx) {
  const caster = ctx.reactorActor;
  if (!caster) { warn(`skill-effects.create_bond: no reactorActor`); return { ok: false, kind: "create_bond", reason: "no-reactor" }; }
  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  if (!tr.ok || !tr.tokens.length) return { ok: false, kind: "create_bond", reason: tr.reason ?? "no-targets" };

  const sourceLabel = ctx.skill?.name ?? "Bond";
  const fallbackEmotion = String(row.bond_emotion ?? "hatred").trim().toLowerCase();

  // Resolve the configured AE template once (icon/name/description/statuses +
  // flags.bondAE.emotions + any lifetime opt-in). null → inline fallback below.
  const aeRef = String(row.ae_template_ref ?? "").trim();
  const template = aeRef ? await resolveAeTemplate(aeRef, ctx) : null;
  if (aeRef && !template) warn(`skill-effects.create_bond: ae_template_ref "${aeRef}" not found — using inline fallback`);

  // The emotion(s) this effect applies (template's bondAE.emotions, else the
  // row's bond_emotion). Skip a target only when it ALREADY carries ALL of
  // these — applying over a DIFFERENT existing Bond is allowed; the AE bond
  // runtime-overrides it (getBondSlots), non-destructively, reverting on removal.
  const appliedEmotions = (() => {
    const tplEmo = template?.flags?.[FLAG_NS]?.bondAE?.emotions;
    const arr = Array.isArray(tplEmo) && tplEmo.length ? tplEmo : [fallbackEmotion];
    return arr.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  })();
  const bondEmo = collectBondEmotions(caster);

  const toCreate = [];
  const applied = [];
  for (const token of tr.tokens) {
    const name = String(token.actor?.name ?? token.name ?? "").trim();
    if (!name) continue;
    const existing = bondEmo.get(name.toLowerCase());
    if (existing && appliedEmotions.every((e) => existing.has(e))) {
      log(`create_bond: ${caster.name} already has a ${appliedEmotions.join("/")} Bond toward ${name}; skipping`);
      continue;
    }
    // Record so a 2nd same-name target in this call is also caught.
    bondEmo.set(name.toLowerCase(), new Set([...(existing ?? []), ...appliedEmotions]));

    const emoSlug = (fallbackEmotion || "bond").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const data = template
      ? foundry.utils.duplicate(template)
      : {
          name: `${sourceLabel}: Bond toward ${name}`,
          img: "icons/magic/death/skull-energy-light-purple.webp",
          description: `<p><em>${sourceLabel}:</em> a temporary Bond (${fallbackEmotion}) toward ${name}.</p>`,
          statuses: [`fud-bond-${emoSlug}`],
          changes: [],
        };
    delete data._id;
    data.transfer = false;
    data.disabled = false;
    // Personalize a generic template name with the bonded creature.
    if (template && data.name && !/\btoward\b/i.test(data.name)) data.name = `${data.name} (${name})`;

    const fu = ((data.flags ??= {})[FLAG_NS] = { ...(data.flags[FLAG_NS] ?? {}) });
    const baseBond = fu.bondAE ?? {};
    const emotions = Array.isArray(baseBond.emotions) && baseBond.emotions.length
      ? baseBond.emotions.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
      : [fallbackEmotion];
    fu.bondAE = { ...baseBond, bond_name: name, emotions };   // inject the dynamic bonded creature
    fu.directorAppliedBy = {
      skillUuid: ctx.skill?.uuid ?? null,
      reactorActorUuid: caster.uuid ?? null,
      effectLabel: row.effect_label ?? null,
      appliedAtRound: ctx.dCombat?.round ?? 0,
      // No `charges` is stamped → no counter → no turn tick; the scene-end
      // sweep clears it (unless the template opts into directorPermanent).
    };
    toCreate.push(data);
    applied.push({ name, emotions });
    log(`create_bond: ${caster.name} forms a Bond toward ${name} [AE: ${data.name}]`);
  }
  if (toCreate.length) await caster.createEmbeddedDocuments("ActiveEffect", toCreate);
  return { ok: applied.length > 0, kind: "create_bond", applied };
}

// ── AE selection — the ONE matcher behind remove_ae / remove_tagged_ae ────
//
// "Pick some Active Effects on a target" was spelled two different ways in this
// file: transfer_ae could name an AE (`ae_template_ref`) OR filter by tag, with
// comma-lists and `*`; remove_tagged_ae could only take a single tag and had no
// way to name one at all. Same operation, different capability — so an author
// who could move an AE by name could not remove it by name, and reached for
// `adjust_charges set 0` instead. One selector now.
//
// `include_persistent` is the ONLY intentional context-split here, and it is
// opt-in rather than baked in: clocks / point-pools must stay immune to
// Dispel and Cleanse (a resource tracker is not a debuff), but a skill that
// applied its OWN counter must be able to clear it by name. Default false =
// today's behaviour for every existing row.
export function aeTagsOf(eff) {
  const sys = Array.isArray(eff?.system?.tags) ? eff.system.tags : [];
  return sys.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
}

// 🪤 The canonical tag store is `system.tags`. An AE carrying tags ONLY under
// `flags[NS].tags` is invisible to every tag filter in the engine — measured
// 2026-08-09: 25 such AEs in the world, including Bond of Hatred, four Dance
// variants and Ring of Regeneration. We deliberately do NOT read the flag
// spelling as a fallback: Bond of Hatred is a BOND mis-tagged "debuff", and
// honouring it would let Cleanse strip a Bond and Souleater transfer one. So
// the fix for the mis-spelling is to make it LOUD, not to obey it.
function warnIfTagsMisfiled(eff, where) {
  const flagTags = eff?.flags?.[FLAG_NS]?.tags;
  if (!Array.isArray(flagTags) || !flagTags.length) return;
  if (aeTagsOf(eff).length) return;                      // has the real store too
  warn(`skill-effects.${where}: AE "${eff.name}" carries tags ONLY under flags.${FLAG_NS}.tags `
     + `(${JSON.stringify(flagTags)}) — the canonical store is system.tags, so NO tag filter can see it. `
     + `Move them, or select this AE by name.`);
}

// Select AEs on an actor by NAME and/or TAG.
//   aeName            exact (case-insensitive) name match; comma-list = any
//                     (authored as `ae_template_ref` — the same column apply_ae
//                      and transfer_ae use to name an AE)
//   filterTag         tag or chargeKey; comma-list = any; "*"/"all" = every AE
//   includePersistent allow lifetimeMode "persistent_counter" matches
// A row may supply either, both (union), or — with includePersistent for a
// by-name sweep — just the name.
export function selectAEsOnActor(actor, { aeName = "", filterTag = "", includePersistent = false, where = "remove_ae" } = {}) {
  const names = String(aeName ?? "").trim().toLowerCase()
    .split(",").map((s) => s.trim()).filter(Boolean);
  const rawTag = String(filterTag ?? "").trim().toLowerCase();
  const tagAll = rawTag === "*" || rawTag === "all";
  const tags = tagAll ? [] : rawTag.split(",").map((s) => s.trim()).filter(Boolean);
  if (!names.length && !tags.length && !tagAll) return [];
  return Array.from(actor?.effects ?? []).filter((eff) => {
    const isCounter = String(eff?.flags?.[FLAG_NS]?.lifetimeMode ?? "").trim().toLowerCase() === "persistent_counter";
    if (isCounter && !includePersistent) return false;
    if (names.length && names.includes(String(eff?.name ?? "").trim().toLowerCase())) return true;
    // The tag path is ae-cleanse-rules.js's tagSweepTakes (the formula vars
    // CLEANSABLE_DEBUFF_COUNT / ANY_ALLY_HAS_CLEANSABLE_DEBUFF read the same rule):
    // `uncleansable` (Virus) only goes to a row that NAMES it (its cure, Vaccine),
    // never a tag, chargeKey or "*" sweep; a charge-based status also matches by
    // its chargeKey (templates tag inconsistently, e.g. Burn).
    if (!tagAll && tags.length && eff?.flags?.[FLAG_NS]?.uncleansable !== true) warnIfTagsMisfiled(eff, where);
    return tagSweepTakes(eff, tags, { all: tagAll, includePersistent });
  });
}

// `remove_ae` — delete matching Active Effects from the target(s).
// `remove_tagged_ae` is the same handler under its original name (61 authored
// rows still use it); it simply supplies no `ae_name`.
//
// Fields: ae_template_ref / filter_tag (at least one), include_persistent, count,
//         target_ref.
// remove_scene_spells — end every effect a SPELL with a "Scene" duration left on the target (Clean Slate). A symbol is not a spell.
async function applyRemoveSceneSpellsEffect(row, ctx) {
  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  if (!tr.ok) return { ok: false, kind: "remove_scene_spells", reason: tr.reason ?? "no-targets", cancelled: !!tr.cancelled };
  const applied = [];
  for (const token of tr.tokens ?? []) {
    const actor = token.actor, ids = [];
    for (const ae of actor?.effects ?? []) {
      const uuid = ae.flags?.[FLAG_NS]?.directorAppliedBy?.skillUuid;
      const skill = uuid ? await fromUuid(uuid).catch(() => null) : null, p = skill?.system?.props ?? {};
      if (String(p.skill_type ?? "").trim().toLowerCase() === "spell" && /scene/i.test(String(p.duration ?? ""))) ids.push(ae.id);
    }
    if (!ids.length || ctx?.captureMode) continue;
    await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    applied.push({ actorUuid: actor.uuid, count: ids.length });
    log(`skill-effects.remove_scene_spells: ${ids.length} effect(s) ended on ${actor.name}`);
  }
  return { ok: true, kind: "remove_scene_spells", applied };
}

async function applyRemoveTaggedAeEffect(row, ctx) {
  const filterTag = String(row.filter_tag ?? "").trim().toLowerCase();
  const aeName = String(row.ae_template_ref ?? "").trim();
  const includePersistent = row.include_persistent === true
    || String(row.include_persistent ?? "").trim().toLowerCase() === "true";
  if (!filterTag && !aeName) {
    warn(`skill-effects.remove_ae: needs ae_template_ref or filter_tag on "${row.effect_label}"`);
    return { ok: false, kind: "remove_tagged_ae", reason: "no-filter-tag" };
  }
  const _what = aeName ? `"${aeName}"` : `"${filterTag}"`;
  // count semantics: ABSENT/empty OR "all" → remove ALL matches. A number N →
  // remove N: auto-remove when N ≥ matches (nothing to choose), else show the
  // list-picker so the player chooses which N (passive ctx auto-picks). Default
  // is ALL (a bare "remove these tagged AEs" clears the whole category — Cleanse
  // = filter_tag "cleansable", Dispel = "dispellable"); set count to gate it.
  const rawCount = row.count;
  const rawCountStr = String(rawCount ?? "").trim().toLowerCase();
  const removeAll = rawCountStr === "" || rawCountStr === "all";
  const count = removeAll ? Infinity : Math.max(1, Number(rawCount) || 1);

  const targetResult = await resolveTargetRef(row.target_ref, ctx);
  if (!targetResult.ok) return { ok: false, kind: "remove_tagged_ae", reason: targetResult.reason ?? "no-targets", cancelled: !!targetResult.cancelled };
  const tokens = targetResult.tokens;
  // An `allow_empty` targeting row resolves ok with no tokens — its documented
  // contract is that dependent rows no-op and the chain CONTINUES. (Magitech
  // Override releases "your previous construct" when there may be none.)
  if (!tokens.length) return targetResult.ok
    ? { ok: true, kind: "remove_tagged_ae", applied: [], reason: "no-targets" }
    : { ok: false, kind: "remove_tagged_ae", reason: "no-targets" };

  // Pre-card capture / RESOLVE replay. When this row is wired as a
  // `pre_activate_effect_ref`, the player picks WHICH status to remove BEFORE the
  // card is built; the pick is recorded (by AE name) under the shared
  // `_capturedMenuPicks` bag (keyed by this row's label) and replayed at RESOLVE
  // via `ctx.capturedMenuPicksByLabel`, so the removal applies during the
  // animation with no further input. Name-matching is scoped to the tag/chargeKey
  // filter, so a stale name (status already gone) is a safe no-op. Reuses the
  // open_action_menu capture plumbing — no new persistence field.
  const label = String(row.effect_label ?? "");
  const capturedNames = ctx?.captureMode ? null : (ctx?.capturedMenuPicksByLabel?.[label] ?? null);
  const replayNames = ctx?.captureMode ? null
    : (capturedNames ?? (Array.isArray(ctx?.menuPicks) ? ctx.menuPicks : null));
  // `ctx.menuPicks` is the card pill's picks for the WHOLE chain — usually
  // open_action_menu option labels, not AE names. When none of them names an AE
  // on this target they were never meant for this row, so fall through to the
  // normal removal instead of silently removing nothing (Queen's Gambit's
  // qg_disarm ahead of qg_menu, accepted with a pick, used to leave its marker).
  const replayIsGeneric = !capturedNames;

  const removed = [];
  for (const token of tokens) {
    const actor = token.actor;
    if (!actor) continue;

    const matches = selectAEsOnActor(actor, {
      aeName, filterTag, includePersistent, where: "remove_ae",
    });

    if (!matches.length) {
      log(`skill-effects.remove_ae: ${actor.name} has no ${_what} AE; skipping target`);
      continue;
    }

    // ── Capture mode (pre_activate): prompt now, RECORD the pick, don't remove.
    if (ctx?.captureMode) {
      if (count >= matches.length) {
        // No choice (clear-all) — record every current name.
        recordCapturedRemovals(ctx, label, matches.map((m) => m.name));
        continue;
      }
      let remaining = matches.slice();
      for (let i = 0; i < count && remaining.length; i += 1) {
        let idx = 0;
        if (!ctx.isPassive) {
          const options = remaining.map((eff) => ({
            label: String(eff.name ?? "(unnamed)"),
            description: eff.description ? String(eff.description) : null,
          }));
          const title = String(row.menu_title ?? `Choose a ${filterTag} to remove`);
          const subtitle = `${actor.name}${row.menu_subtitle ? ` · ${row.menu_subtitle}` : ""}`;
          idx = await promptMenuList({ title, subtitle, options: menuOptionsToRows(options) }, ctx, row);
        }
        if (idx == null) {
          // Cancel → abort (pre_activate wizard back-nav / drop to Action Menu).
          return { ok: true, kind: "remove_tagged_ae", applied: [], reason: "cancelled", abort: true };
        }
        recordCapturedRemovals(ctx, label, [remaining[idx].name]);
        remaining = remaining.filter((_, j) => j !== idx);
      }
      continue;
    }

    // ── RESOLVE replay: remove the pre-card pick(s) by name, no prompt.
    const want = new Set((replayNames ?? []).map((n) => String(n)));
    const pick = matches.filter((m) => want.has(String(m.name)));
    if (replayNames && replayNames.length && !(replayIsGeneric && !pick.length)) {
      const slice = (count === Infinity) ? pick : pick.slice(0, count);
      if (slice.length) {
        try {
          await actor.deleteEmbeddedDocuments("ActiveEffect", slice.map((e) => e.id).filter(Boolean));
          for (const m of slice) removed.push(_removedAeSnap(actor, m));
          log(`skill-effects.remove_tagged_ae: replay removed ${slice.map((m) => m.name).join(", ")} from ${actor.name}`);
        } catch (e) { warn(`skill-effects.remove_tagged_ae: replay remove failed on ${actor.name}`, e); }
      }
      continue;
    }

    // Bulk-remove path: count="all" or count exceeds matches.
    if (count >= matches.length) {
      try {
        const ids = matches.map((e) => e.id).filter(Boolean);
        await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
        for (const m of matches) removed.push(_removedAeSnap(actor, m));
        log(`skill-effects.remove_tagged_ae: removed ${matches.length} ${filterTag} from ${actor.name}`);
      } catch (e) {
        warn(`skill-effects.remove_tagged_ae: bulk remove failed on ${actor.name}`, e);
      }
      continue;
    }

    // Picker loop — `count` removals from this target. Each pass narrows
    // the candidate list. Passive ctx auto-picks the first remaining match.
    let remainingMatches = matches.slice();
    for (let i = 0; i < count && remainingMatches.length; i += 1) {
      let chosenIdx = null;
      if (ctx.isPassive) {
        chosenIdx = 0;
      } else {
        const options = remainingMatches.map((eff) => ({
          label: String(eff.name ?? "(unnamed)"),
          description: eff.description ? String(eff.description) : null,
        }));
        const title = String(row.menu_title ?? `Choose a ${filterTag} to remove`);
        const subtitle = `${actor.name}${row.menu_subtitle ? ` · ${row.menu_subtitle}` : ""}`;
        chosenIdx = await promptMenuList({ title, subtitle, options: menuOptionsToRows(options) }, ctx, row);
      }
      if (chosenIdx == null) {
        log(`skill-effects.remove_tagged_ae: ${actor.name} picker cancelled; skipping rest of this target`);
        break;
      }
      const picked = remainingMatches[chosenIdx];
      try {
        await picked.delete();
        removed.push(_removedAeSnap(actor, picked));
        log(`skill-effects.remove_tagged_ae: removed "${picked.name}" from ${actor.name}`);
      } catch (e) {
        warn(`skill-effects.remove_tagged_ae: delete failed on ${actor.name} / ${picked.name}`, e);
      }
      remainingMatches = remainingMatches.filter((e) => e !== picked);
    }
  }

  _queueStatusRemovedEvents(removed, ctx);
  return { ok: true, kind: "remove_tagged_ae", applied: removed };
}

// Snapshot what a status-loss event needs from an AE being removed. Read from
// the in-memory doc (its data survives deleteEmbeddedDocuments) — `statuses`
// gates the emit, `tags` feeds STATUS_HAS_TAG_<X>.
function _removedAeSnap(actor, eff) {
  return {
    actorUuid: actor.uuid, aeName: eff?.name,
    _statuses: Array.from(eff?.statuses ?? []),
    _tags: aeTagsOf(eff),
  };
}

// Emit `creature_loses_status` for every removed STATUS condition (non-empty
// `statuses`), mirroring apply_ae's creature_status_applied block (same payload
// shape, same Crisis skip — crisis-reactor emits Crisis itself). Cause = the
// row's reactor (the creature whose skill removed it): a reactor that wants
// "when I WILLINGLY dismiss" gates on CAUSE_IS_SELF == 1, because this handler is
// generic — an enemy's "strip a buff" row removes a merge AE through the same
// code. Invariant for the Arcanist: EVERY `arcanum_role: dismiss` child must
// unmerge through a remove_ae/remove_tagged_ae row filter_tag "arcanum-merge";
// a bare mergeAe.delete() elsewhere emits nothing (Arcane Regeneration (variant)
// and Arcane Circle listen here).
function _queueStatusRemovedEvents(removed, ctx) {
  if (!Array.isArray(removed) || !removed.length) return;
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  const director = ctx?.director ?? bd?.getActiveDirector?.() ?? null;
  if (!director?.ctx) return;
  if (!Array.isArray(director.ctx._postResolveTriggers)) director.ctx._postResolveTriggers = [];
  const causeActorUuid = ctx?.reactorActor?.uuid ?? null;
  const causeTokenUuid = ctx?.reactorToken?.uuid ?? null;
  for (const r of removed) {
    if (!r?.actorUuid || !r._statuses?.length) continue;
    const statusName = String(r.aeName ?? "Effect");
    if (statusName === "Crisis") continue;
    const subjActor = _resolveActorByUuidSyncSE(r.actorUuid);
    if (!subjActor) continue;
    const subjTok = subjActor.getActiveTokens?.()?.[0]?.document ?? null;
    director.ctx._postResolveTriggers.push({
      casterActor: subjActor,
      trigger: "creature_loses_status",
      payload: {
        status: statusName, statusTags: r._tags ?? [], direction: "removed",
        sourceActorUuid: r.actorUuid, sourceTokenUuid: subjTok?.uuid ?? null,
        subjectActorUuid: r.actorUuid, subjectTokenUuid: subjTok?.uuid ?? null,
        causeActorUuid, causeTokenUuid,
        originLabel: statusName,
        sourceSkillName: ctx?.skill?.name ?? null,
      },
    });
  }
}
function _resolveActorByUuidSyncSE(uuid) {
  try { const d = fromUuidSync(String(uuid)); return d?.actor ?? d ?? null; } catch { return null; }
}

// ── roll_loot_table ────────────────────────────────────────────────────
//
// Rolls a percentile loot table per target and transfers won items to
// the caster's inventory. Backbone for Soul Steal's item-steal branch.
//
// Per-target data on the target actor's `system.props`:
//   stealable_loot          — map keyed by embedded-item id; each entry:
//                             { name, id, uuid, loot_description, roll? }
//   steal_percentage_table  — map of dynamicTable rows:
//                             { loot_id (name string), loot_percentage (0-100), $deleted? }
//                             Includes an "(Empty)" loot_id meaning "no
//                             steal this attempt"; rows roll independently.
//
// State tracking (rewind-safe): one hidden AE per (target, caster) pair
// named "Soul Stolen by <CasterName>" carrying:
//   flags.fabula-ultima-companion.soulStolenBy   — caster actorUuid
//   flags.fabula-ultima-companion.stolenLootKeys — array of lootKeys won
//   flags.fabula-ultima-companion.directorPermanent: true   (no tick)
//   transfer: false, statuses: [] (hidden, no token icon)
//
// The gate this AE enforces (steal lock, 2026-11-24): ANY soulStolenBy AE on
// the target, whoever stamped it, = "nothing to steal" for the whole party.
// Only a WON item stamps it, so a miss or an "(Empty)" roll can be retried.
// The picker hides stolen creatures first (steal-lock.js); this is the
// backstop. (Before 2026-11-24 the lock was per caster and a second party
// member could still roll the creature's unclaimed items.)
//
// Rewind: AEs ride the [[director-rewind-tool-plan]] actor snapshot, so
// rewinding past a Soul Steal removes the AE and the gates clear.
//
// Row fields (effect_table):
//   target_ref     — which targets to roll for (typically hit_action_targets)
//   loot_prop      — actor prop holding the stealable map (default "stealable_loot")
//   chance_prop    — actor prop holding the percentile table (default "steal_percentage_table")
//
// Output: surfaces a Dialog (GM client) summarising per-target outcomes
// in equipment-card style (hover = description + stats).
//
// Rare-steal bonus: a live `steal_rare_bonus` rule on the CASTER (Andvaranaut,
// value = percentage points, summed) moves up to that many points out of the
// target's "(Empty)" bucket into its RARE bucket(s) — the equipment rows
// (weapon/armor/shield/accessory), else the lowest-odds row(s) — split evenly.
// Only Empty shrinks, so material/consumable odds are untouched.
const RARE_STEAL_TYPES = new Set(["weapon", "armor", "shield", "accessory"]);
function casterStealRareBonus(caster) {
  return actorLiveRuleValues(caster, "steal_rare_bonus").reduce((n, v) => n + (Number(v) || 0), 0);
}
function shiftStealOddsToRare(rows, lootMap, target, bonus) {
  const pctOf = (r) => Number(r.loot_percentage) || 0;
  const isEmpty = (r) => String(r.loot_id ?? "").trim() === "(Empty)";
  const emptyRows = rows.filter((r) => isEmpty(r) && pctOf(r) > 0);
  const emptyPct = emptyRows.reduce((n, r) => n + pctOf(r), 0);
  const take = Math.min(Math.floor(bonus), emptyPct);
  if (take <= 0) return rows;
  const loot = rows.filter((r) => !isEmpty(r) && pctOf(r) > 0);
  const typeOf = (r) => {
    const entry = Object.entries(lootMap).find(([, e]) => String(e?.name ?? "").trim() === String(r.loot_id ?? "").trim());
    const item = entry ? target.items?.get?.(entry[0]) : null;
    return String(item?.system?.props?.item_type ?? "").toLowerCase();
  };
  let rare = loot.filter((r) => RARE_STEAL_TYPES.has(typeOf(r)));
  if (!rare.length && loot.length) {
    const min = Math.min(...loot.map(pctOf));
    rare = loot.filter((r) => pctOf(r) === min);
  }
  if (!rare.length) return rows;
  const out = rows.map((r) => ({ ...r }));
  const at = (r) => out[rows.indexOf(r)];
  // Grow the rare rows: an even share each, the remainder to the first ones.
  const each = Math.floor(take / rare.length);
  rare.forEach((r, i) => { at(r).loot_percentage = String(pctOf(r) + each + (i < take % rare.length ? 1 : 0)); });
  // Shrink the Empty rows by the same total.
  let left = take;
  for (const r of emptyRows) {
    const cut = Math.min(left, pctOf(r));
    at(r).loot_percentage = String(pctOf(r) - cut);
    left -= cut;
  }
  return out;
}
async function applyRollLootTableEffect(row, ctx) {
  const targetRef = row.target_ref || "hit_action_targets";
  // Hit set — only these proceed to the roll-and-transfer path.
  const hitResult = await resolveTargetRef(targetRef, ctx);
  const hitTokens = (hitResult.ok ? (hitResult.tokens ?? []) : []);
  const hitUuidSet = new Set(hitTokens.map((t) => t.uuid));
  // Full action-target set — used so the dialog can show a "Missed"
  // line for every creature that was attacked but failed the Check.
  // Otherwise misses would be silent and the player can't tell whether
  // their Soul Steal didn't drop loot (rolled, nothing won) vs didn't
  // connect (Check missed). Resolved separately so authors don't have
  // to change target_ref on the row.
  const actionResult = await resolveTargetRef("action_targets", ctx);
  const actionTokens = (actionResult.ok ? (actionResult.tokens ?? []) : []);
  // Iterate the action targets when available (so misses surface).
  // Fall back to hit targets when action_targets resolves empty —
  // e.g. some chain paths build ctx without an action-target uuid list.
  const iterTokens = actionTokens.length ? actionTokens : hitTokens;
  if (!iterTokens.length) {
    return { ok: true, kind: "roll_loot_table", applied: [], reason: "no-targets" };
  }
  const lootProp   = String(row.loot_prop ?? "stealable_loot").trim();
  const chanceProp = String(row.chance_prop ?? "steal_percentage_table").trim();

  const caster = ctx.reactorActor;
  if (!caster) {
    warn("skill-effects.roll_loot_table: no caster (ctx.reactorActor missing)");
    return { ok: false, kind: "roll_loot_table", reason: "no-caster" };
  }

  // Helper: aggregate the soulStolen tracking state on a target.
  // Returns { alreadyStolen, claimedKeys: Set }.
  // Steal lock (to-do #16, 2026-11-24): ONE successful steal per creature for
  // the WHOLE party — any soulStolenBy AE, whoever stamped it, locks it. It used
  // to lock only the caster who stole, so a second party member could still
  // roll the creature's other items. The picker already greys stolen creatures
  // out (steal-lock.js); this is the backstop for a pick that got past it.
  function readStolenState(target) {
    const claimedKeys = new Set();
    let alreadyStolen = false;
    for (const ae of (target.effects?.contents ?? [])) {
      const fns = ae.flags?.[FLAG_NS];
      if (!fns?.soulStolenBy) continue;
      alreadyStolen = true;
      for (const k of (fns.stolenLootKeys ?? [])) claimedKeys.add(k);
    }
    return { alreadyStolen, claimedKeys };
  }

  const results = [];
  for (const token of iterTokens) {
    const target = token.actor;
    if (!target) continue;

    // Check-missed branch — target was attacked but the Check didn't
    // land. No roll, no AE stamp; just surface "missed" so the player
    // can plan a retry.
    if (actionTokens.length && !hitUuidSet.has(token.uuid)) {
      results.push({ targetName: target.name, missed: true, won: [] });
      continue;
    }

    const { alreadyStolen, claimedKeys } = readStolenState(target);
    if (alreadyStolen) {
      results.push({ targetName: target.name, alreadyStolen: true, won: [] });
      continue;
    }

    const lootMap   = target.system?.props?.[lootProp] ?? {};
    const chanceTbl = target.system?.props?.[chanceProp] ?? {};
    let rows = Object.values(chanceTbl).filter((r) => r && !r.$deleted);
    if (!rows.length) {
      results.push({ targetName: target.name, noTable: true, won: [] });
      continue;
    }
    const rareBonus = casterStealRareBonus(caster);
    if (rareBonus > 0) {
      rows = shiftStealOddsToRare(rows, lootMap, target, rareBonus);
      log(`roll_loot_table: rare-steal bonus ${rareBonus} → ${target.name} odds ${rows.map((r) => `${r.loot_id} ${r.loot_percentage}`).join(" / ")}`);
    }

    // SINGLE weighted d100 roll per enemy. The steal table's loot_percentage
    // values partition 1..100 (e.g. 15 Zombie Potion / 30 Rotten Nail /
    // 25 Bloodied Coin / 30 "(Empty)" = 100), so ONE roll lands in exactly one
    // bucket and each enemy yields AT MOST one item (or nothing). Rows are
    // walked in table order, accumulating their percentages; the first bucket
    // the roll falls into wins. A roll past the defined buckets (table sums to
    // < 100) — or landing on an "(Empty)"/zero-pct bucket — steals nothing.
    // (Was previously an independent d100 PER row, which let one enemy drop
    // several items — not the intended single-pick-per-enemy loot model.)
    const won = [];
    const wonKeys = [];
    const roll = Math.floor(Math.random() * 100) + 1;  // 1..100
    let cumulative = 0;
    let chosenRow = null;
    for (const rRow of rows) {
      const pct = Number(rRow.loot_percentage) || 0;
      if (pct <= 0) continue;          // zero-pct buckets occupy no range
      cumulative += pct;
      if (roll <= cumulative) { chosenRow = rRow; break; }
    }
    const chosenName = String(chosenRow?.loot_id ?? "").trim();
    if (chosenRow && chosenName && chosenName !== "(Empty)") {
      const chosenPct = Number(chosenRow.loot_percentage) || 0;
      const entry = Object.entries(lootMap).find(
        ([, e]) => String(e?.name ?? "").trim() === chosenName
      );
      if (!entry) {
        log(`roll_loot_table: ${target.name}.${chanceProp} references "${chosenName}" but ${lootProp} has no entry`);
      } else {
        const [lootKey, lootEntry] = entry;
        if (claimedKeys.has(lootKey)) {
          // Rolled an item a prior caster already took — nothing stolen this
          // roll (the bucket is "spent"; no re-roll). Matches the steal model.
          log(`roll_loot_table: rolled "${chosenName}" but already claimed on ${target.name} — nothing stolen`);
        } else {
          // Resolve the source item — prefer world Item via
          // system.uniqueId / compendiumSource (matches legacy Study macro's
          // `resolveStealItemOpenUuid`). Falls back to the embedded item.
          const sourceItem = await resolveStealSourceItem(lootEntry);
          if (!sourceItem) {
            log(`roll_loot_table: no source resolvable for ${chosenName}; nothing stolen`);
          } else {
            // Stack consumables/materials; create fresh embedded copy for
            // equipment. The stacking key is `system.uniqueId` — same-uniqueId
            // items already on the caster are treated as the same stack and
            // their item_quantity is incremented.
            const transferred = await transferLootToCaster(caster, sourceItem);
            if (transferred) {
              wonKeys.push(lootKey);
              won.push({
                name: chosenName,
                img: sourceItem.img ?? null,
                desc: String(lootEntry.loot_description ?? ""),
                sourceItem,
                stacked: transferred.stacked,
                rolled: roll,
                chance: chosenPct,
              });
            }
          }
        }
      }
    }

    // Stamp the hidden tracker AE if anything stuck. The AE marks both
    // "this caster has used Soul Steal on this target" AND "these
    // specific items were claimed" so future rolls (including the
    // SAME caster's failed-rolls retry, if any) skip claimed items.
    // No statuses → no token icon. No changes → no game effect.
    if (won.length) {
      try {
        await target.createEmbeddedDocuments("ActiveEffect", [{
          name: `Soul Stolen by ${caster.name}`,
          icon: caster.img ?? null,
          transfer: false,
          changes: [],
          statuses: [],
          duration: {},
          flags: {
            [FLAG_NS]: {
              directorPermanent: true,
              soulStolenBy: caster.uuid,
              stolenLootKeys: wonKeys,
              appliedAtRound: ctx.dCombat?.round ?? 0,
            },
          },
        }]);
      } catch (e) {
        warn(`roll_loot_table: failed to stamp soulStolenBy AE on ${target.name}`, e);
      }
    }

    results.push({ targetName: target.name, won, rolled: true });
  }

  // Surface the summary panel. Blocking — RESOLVE awaits the close so the
  // action card doesn't dismiss until it's been read. The panel is shown to
  // EVERY client; only the GM or the action owner can close it.
  try {
    await showLootTableDialog({ caster, results, ctx });
  } catch (e) {
    warn(`roll_loot_table: dialog threw`, e);
  }

  return { ok: true, kind: "roll_loot_table", applied: results };
}

// A back-reference is only trustworthy if it lands on the SAME item, not merely
// on one carrying the same id.
//
// `system.uniqueId` and `_stats.compendiumSource` are both copied verbatim by
// `toObject()`, so an item authored by cloning another keeps whatever id its
// source had — forever, and silently. Measured 2026-08-06: five unrelated gear
// skills (Muscly Arm, The Tormentor, Dragontrap Bow, Morrigan, Windpiercer) all
// carry "Scouter (Passive)"'s uniqueId. Following such an id hands back a
// completely different item, so stealing one thing would award another.
//
// Name + CSB template is the cheap check that catches it. A deliberately
// renamed instance ("+4 Shield of Rejuvenation" vs the base shield) also fails
// this — correctly: the upgraded instance IS what should be stolen, so falling
// back to the embedded item is the right answer there too.
//
// The template clause only disqualifies when BOTH template pointers still
// resolve to live documents. Measured across the world: 221 actor items point
// at RETIRED template ids while their world master sits on the current
// `_Item Template` — a migration artifact, not a different item, and treating
// it as a mismatch would reject the very masters worth resolving to. What the
// clause is really for is the same-name shell-vs-skill pair (a "Decoy Doll"
// consumable and the "Decoy Doll" `_skill` inside it), where both templates are
// live and the two are genuinely different things.
function isSameItemIdentity(candidate, embedded) {
  if (!candidate || !embedded) return false;
  if (candidate.documentName !== "Item") return false;
  if (candidate.name !== embedded.name) return false;
  const ct = candidate.system?.template ?? null;
  const et = embedded.system?.template ?? null;
  if (ct && et && ct !== et && game.items?.get(ct) && game.items?.get(et)) return false;
  return true;
}

// Resolve a stealable_loot entry to its "source" Item document. Walks:
//   (a) embedded item's compendiumSource if it points at a world Item
//   (b) embedded item's system.uniqueId → game.items lookup
//   (c) the embedded item itself (last resort)
// Each back-reference is identity-checked before it is trusted; a mismatch
// falls through rather than awarding an unrelated item.
// Returns null if everything fails.
async function resolveStealSourceItem(lootEntry) {
  const uuid = String(lootEntry?.uuid ?? "").trim();
  if (!uuid) return null;
  try {
    const embedded = await fromUuid(uuid);
    if (!embedded || embedded.documentName !== "Item") return null;
    const compendiumSource = String(embedded?._stats?.compendiumSource ?? "").trim();
    if (compendiumSource.startsWith("Item.")) {
      const fromCs = await fromUuid(compendiumSource).catch(() => null);
      if (fromCs) {
        if (isSameItemIdentity(fromCs, embedded)) return fromCs;
        warn(`resolveStealSourceItem: compendiumSource on "${embedded.name}" points at "${fromCs.name}" — stale clone reference, ignoring`);
      }
    }
    const uniqueId = String(embedded?.system?.uniqueId ?? "").trim();
    if (uniqueId) {
      const fromUid = game.items?.get(uniqueId) ?? null;
      if (fromUid) {
        if (isSameItemIdentity(fromUid, embedded)) return fromUid;
        warn(`resolveStealSourceItem: uniqueId on "${embedded.name}" resolves to "${fromUid.name}" — stale clone reference, ignoring`);
      }
    }
    return embedded;
  } catch (e) {
    warn("resolveStealSourceItem threw", e);
    return null;
  }
}

// Hand the CSB sub-item tree off to ItemTransferCore's shared primitive.
// Best-effort: loot that landed must not be un-landed because the copy of a
// child failed, so this never throws — it warns and the parent still stands.
async function copyLootSubItems(caster, sourceItem, createdItem, { onlyIfEmpty = false } = {}) {
  const core = window["oni.ItemTransferCore"];
  if (typeof core?.copySubItemTree !== "function") return;
  try {
    await core.copySubItemTree({
      sourceItem, receiverActor: caster, receiverParent: createdItem, onlyIfEmpty,
    });
  } catch (e) {
    warn(`transferLootToCaster: sub-item copy failed on ${caster.name} for "${sourceItem.name}"`, e);
  }
}

// Transfer one source-item's contents onto the caster. Consumables and
// materials stack on `system.uniqueId`; if the caster already has a
// matching item, its `item_quantity` is incremented. Equipment always
// creates a fresh embedded doc (each weapon/armor/accessory instance is
// distinct).
//
// Returns `{ item, stacked: boolean }` ONLY when the operation
// genuinely succeeded — i.e. the embedded doc exists. A preCreateItem
// hook returning `false` causes Foundry's `createEmbeddedDocuments` to
// resolve with an empty array (NO exception, no warning); we must
// detect that and return null so the caller skips the AE stamp + the
// dialog won't lie about a transfer that didn't happen.
async function transferLootToCaster(caster, sourceItem) {
  const itemType = String(sourceItem.system?.props?.item_type ?? "").toLowerCase();
  const isStackable = (itemType === "consumable" || itemType === "material");
  const sourceUniqueId = String(sourceItem.system?.uniqueId ?? "").trim();

  if (isStackable && sourceUniqueId) {
    const existing = caster.items?.contents?.find?.((i) =>
      String(i.system?.uniqueId ?? "").trim() === sourceUniqueId
    );
    if (existing) {
      const curQty = Number(existing.system?.props?.item_quantity ?? 0) || 0;
      try {
        await existing.update({ "system.props.item_quantity": curQty + 1 });
        // Repair a stack that has no children at all (one minted before
        // sub-items were carried). Gated on empty, so it can't duplicate.
        await copyLootSubItems(caster, sourceItem, existing, { onlyIfEmpty: true });
        return { item: existing, stacked: true };
      } catch (e) {
        warn(`transferLootToCaster: increment failed on ${caster.name}.${existing.name}`, e);
        return null;
      }
    }
  }

  try {
    // Clear system.container. `resolveStealSourceItem` can hand us a CONTAINED
    // item — its `game.items.get(uniqueId)` branch is unreliable because a
    // toObject clone inherits the source's uniqueId, so a re-authored skill
    // keeps the id of whatever it was cloned from. Copying such a source
    // verbatim lands an item on the caster bound to a world item: invisible,
    // and skipped by CustomItem#_preDelete's cascade forever after.
    const core = window["oni.ItemTransferCore"];
    const data = core?.prepareItemCopyData
      ? core.prepareItemCopyData(sourceItem)
      : (() => { const d = sourceItem.toObject(); delete d._id; delete d.items;
                 d.system = d.system ?? {}; d.system.container = null; return d; })();
    // Make sure quantity starts at 1 for stackables (in case source has 0).
    if (isStackable) {
      const ip = data.system?.props ?? {};
      if (!Number(ip.item_quantity)) {
        foundry.utils.setProperty(data, "system.props.item_quantity", 1);
      }
    }
    const created = await caster.createEmbeddedDocuments("Item", [data]);
    // Silent-rejection guard — Foundry returns `[]` (not throw) when a
    // preCreateItem hook returns false. Treat that as a transfer
    // failure: the caller should NOT push to `won`, should NOT stamp
    // the soulStolenBy AE, and the dialog should NOT pretend an item
    // landed.
    if (!Array.isArray(created) || !created.length || !created[0]) {
      warn(`transferLootToCaster: createEmbeddedDocuments returned empty on ${caster.name} for "${sourceItem.name}" — likely a preCreateItem hook rejection`);
      return null;
    }
    // A bare embedded create yields a CHILDLESS parent — CSB only walks
    // `data.items` in its own static create — so a looted gear shell would
    // arrive without its linked `_skill`. Same primitive the shop/trade
    // transfers use.
    await copyLootSubItems(caster, sourceItem, created[0]);
    return { item: created[0], stacked: false };
  } catch (e) {
    warn(`transferLootToCaster: createEmbeddedDocuments threw on ${caster.name}`, e);
    return null;
  }
}

// Render the loot-roll summary dialog. Each item is presented in the
// same visual language as the Equipment action card's option list —
// black-bordered icon, bold name, meta line. Hovering an item surfaces
// the shared desc-tooltip with the item's description body + a stats
// strip (acc/dmg/def + traits) for equipment.
async function showLootTableDialog({ caster, results, ctx }) {
  if (!Array.isArray(results) || !results.length) return;
  const casterName = caster?.name ?? "";

  // The panel is presentational, but it BLOCKS: RESOLVE waits on the GM's OK
  // racing the owner's close intent, and a sim has neither — Soul Steal would
  // park the run. The loot is already applied by this point (this only shows
  // WHAT was won), so skipping the panel costs the sim nothing but the render.
  // Report the haul to the transcript instead, which is the part a playtest
  // actually wants to read back.
  // A WATCHED sim shows the panel and closes it itself after a short hold
  // (the race below), so nobody has to click OK.
  if (SimMode.active) {
    for (const r of results) {
      const won = (r?.won ?? []).map((w) => w.name).filter(Boolean);
      const what = r?.missed ? "missed"
        : r?.alreadyStolen ? "already stolen"
        : r?.noTable ? "nothing to steal"
        : (won.length ? won.join(", ") : "nothing");
      SimMode.note("loot", `${casterName} → ${r?.targetName ?? "?"}: ${what}`);
    }
    if (SimMode.stripsPresentation) return;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

  // Build the per-item stats strip — equipment-style chips (ACC/DMG/DEF +
  // traits like weapon type, range, hand slots, rarity). Returns "" for
  // non-equipment items so consumables don't surface chips they don't have.
  function buildStatsStrip(sourceItem) {
    if (!sourceItem) return "";
    const p = sourceItem.system?.props ?? {};
    const type = String(p.item_type ?? "").toLowerCase();
    const bits = [];
    const checkBonus = Number(p.check_bonus);
    if (type === "weapon" && Number.isFinite(checkBonus) && checkBonus !== 0) {
      const sign = checkBonus >= 0 ? "+" : "";
      bits.push(`<span class="fud-bf-desc-tip-stat-acc">ACC ${sign}${checkBonus}</span>`);
    }
    const dmgBonus = Number(p.damage_bonus);
    if (type === "weapon" && Number.isFinite(dmgBonus) && dmgBonus !== 0) {
      const sign = dmgBonus >= 0 ? "+" : "";
      bits.push(`<span class="fud-bf-desc-tip-stat-dmg">DMG ${sign}${dmgBonus}</span>`);
    }
    const defBonus = Number(p.item_def_bonus);
    const mdefBonus = Number(p.item_mdef_bonus);
    if (type === "armor" || type === "accessory") {
      const baseDef = Number(p.item_baseDef);
      const baseMdef = Number(p.item_baseMdef);
      const defParts = [];
      if (Number.isFinite(baseDef) && baseDef !== 0) defParts.push(`DEF ${baseDef >= 0 ? "+" : ""}${baseDef}`);
      else if (Number.isFinite(defBonus) && defBonus !== 0) defParts.push(`DEF ${defBonus >= 0 ? "+" : ""}${defBonus}`);
      if (Number.isFinite(baseMdef) && baseMdef !== 0) defParts.push(`MDEF ${baseMdef >= 0 ? "+" : ""}${baseMdef}`);
      else if (Number.isFinite(mdefBonus) && mdefBonus !== 0) defParts.push(`MDEF ${mdefBonus >= 0 ? "+" : ""}${mdefBonus}`);
      if (defParts.length) bits.push(`<span class="fud-bf-desc-tip-stat-def">${esc(defParts.join(" / "))}</span>`);
    }
    const trait = (t) => `<span class="fud-bf-desc-tip-stat-trait">${esc(t)}</span>`;
    if (type === "weapon") {
      const damageType = String(p.type_damage ?? "").trim();
      if (damageType) bits.push(trait(damageType));
      const range = String(p.weapon_range ?? "").trim();
      if (range) bits.push(trait(range));
      const hands = String(p.hand_slots ?? "").trim();
      if (hands) bits.push(trait(hands));
      if (p.isMartial) bits.push(`<span class="fud-bf-desc-tip-stat-trait is-flag">${esc("Martial")}</span>`);
    } else if (type === "armor" || type === "accessory") {
      bits.push(trait(type === "armor" ? "Armor" : "Accessory"));
      if (p.isMartial) bits.push(`<span class="fud-bf-desc-tip-stat-trait is-flag">${esc("Martial")}</span>`);
    } else if (type === "consumable") {
      bits.push(trait("Consumable"));
    } else if (type === "material") {
      bits.push(trait("Material"));
    }
    const rarity = String(p.item_rarity ?? "").trim();
    if (rarity && rarity !== "Common") {
      bits.push(`<span class="fud-bf-desc-tip-stat-trait is-flag">${esc(rarity)}</span>`);
    }
    return bits.join("");
  }

  // Build the SERIALIZABLE view-model: precompute each won item's stats-strip
  // HTML (buildStatsStrip needs the live source item, so it MUST run here on
  // the GM) and drop every live doc ref, so the panel can be broadcast to
  // player clients as plain data.
  const viewResults = results.map((r) => ({
    targetName: r.targetName,
    missed: !!r.missed,
    alreadyStolen: !!r.alreadyStolen,
    noTable: !!r.noTable,
    won: (r.won ?? []).map((w) => ({
      name: w.name,
      img: w.img ?? null,
      desc: String(w.desc ?? ""),
      stacked: !!w.stacked,
      statsHtml: buildStatsStrip(w.sourceItem),
    })),
  }));

  const { showSoulStealResultOverlay, SoulStealResult, ownerUserIdForActor } =
    await import("./soul-steal-result.js");
  const combatId = ctx?.dCombat?.combatId ?? ctx?.dCombat?.combat?.id ?? "default";

  // Broadcast to EVERY other active client so the whole table sees the result.
  // Each client decides locally — from menuSpec.ownerUserId — whether it can
  // close (the action owner) or is read-only (a spectator).
  //
  // Recipients are "active and not me", NOT "active non-GM": a SECOND GM is a
  // spectator like anyone else, and filtering them out left them the only seat
  // at the table with no panel. This matches the action-card mirror and every
  // other card-side broadcast; the primary GM is excluded because it renders
  // its own local copy below.
  const channel = getIntentChannel();
  const ownerUserId = game.user?.isGM ? ownerUserIdForActor(caster) : null;
  const broadcastedIds = [];
  if (game.user?.isGM && channel) {
    broadcastedIds.push(...(game.users?.contents ?? [])
      .filter((u) => u.active && u.id !== game.user?.id)
      .map((u) => u.id));
    if (broadcastedIds.length) {
      try {
        // One emit for the table — viewResults carries pre-rendered per-item
        // statsHtml, so a per-user loop shipped it once per recipient.
        channel.broadcastMenuOpen({
          targetUserIds: broadcastedIds,
          menuSpec: { kind: "soul-steal-result", combatId, casterName, viewResults, ownerUserId },
        });
      } catch (e) {
        warn("soul-steal: broadcast threw", e);
        broadcastedIds.length = 0;
      }
    }
  }

  // GM-local panel (blocking) raced against the owner's SOUL_STEAL_CLOSED.
  // Whichever fires first — the GM's OK or the owner's close — unblocks
  // RESOLVE; then tear the panel down on every client.
  const localPromise = showSoulStealResultOverlay({ combatId, casterName, viewResults, canClose: true });
  const ownerAwait = (game.user?.isGM && channel && ownerUserId)
    ? channel.awaitIntent(INTENTS.SOUL_STEAL_CLOSED, { fromUserId: ownerUserId, timeoutMs: 30 * 60 * 1000 })
    : null;
  // Only a results panel: an owner who goes missing has nothing left to decide.
  let stopAwayWatch = () => {};
  const ownerGone = new Promise((res) => { stopAwayWatch = watchGone(ownerUserId, res); });
  try {
    await Promise.race([
      localPromise,
      ownerAwait ? ownerAwait.then(() => {}) : new Promise(() => {}),
      ownerGone,
      // A watched sim: the panel is shown, then the sim continues for the GM.
      ...(SimMode.presents ? [new Promise((res) => setTimeout(res, SimMode.panelHoldMs()))] : []),
    ]);
  } finally {
    stopAwayWatch();
    try { ownerAwait?.abort?.("closed"); } catch {}
    try { SoulStealResult.despawn({ combatId }); } catch {}
    if (broadcastedIds.length) {
      try { channel?.broadcastMenuClose({ targetUserIds: broadcastedIds, kind: "soul-steal-result", reason: "closed" }); } catch {}
    }
  }
}

// ── chance ─────────────────────────────────────────────────────────────
// Probabilistic gate. Rolls 0..100; if the roll lands UNDER `chance_percent`
// (a number or formula, clamped 0..100) it dispatches `chance_then_ref`,
// otherwise the optional `chance_else_ref`. Both refs are effect_table labels
// (resolved like a chain step / menu option). Lets any "X% chance to <do Y>"
// rider stay declarative — first user: Muleta's 50% Bleed-on-hit.
//   { effect_kind: "chance",
//     chance_percent: <number | formula>,   // e.g. "50" or "25 + SL * 5"
//     chance_then_ref: "<label>",            // run when the roll succeeds
//     chance_else_ref: "<label>" }           // optional: run when it fails
async function applyChanceEffect(row, ctx) {
  const resolver = buildSkillResolver({
    actor: ctx.reactorActor ?? ctx.casterActor ?? null,
    payload: ctx.payload,
    skill: ctx.skill,
    round: ctx.dCombat?.round ?? 0,
  });
  const pct = Math.max(0, Math.min(100, Number(evaluateFormula(String(row.chance_percent ?? "0"), resolver, 0)) || 0));
  const rolled = Math.random() * 100;
  const passed = rolled < pct;
  const refLabel = String((passed ? row.chance_then_ref : row.chance_else_ref) ?? "").trim();
  log(`skill-effects.chance: ${pct}% → rolled ${rolled.toFixed(1)} → ${passed ? "PASS" : "fail"}${refLabel ? ` → ${refLabel}` : " (no ref)"}`);
  if (!refLabel) return { ok: true, kind: "chance", passed, applied: [] };
  const r = await applyEffectByLabel(refLabel, ctx);
  return { ok: r?.ok !== false, kind: "chance", passed, child: r };
}

// ── chain ──────────────────────────────────────────────────────────────

// Walk a chain's steps (nested chains too, depth-capped) for a `free_action` row with a
// `target_ref` whose target the reactor may not target. Returns that row's label, or null.
async function findUntargetableLockedFreeAction(steps, ctx, depth = 0, seen = new Set(), scratch = null) {
  const performer = ctx.reactorActor;
  if (!performer || depth > 4) return null;
  // Q2: resolve on a SCRATCH ctx (own memo map) so nothing is cached onto the real ctx.resolvedTargets
  // or prompts early; only payload-derived refs, and never a step that has a condition_formula.
  scratch = scratch ?? { ...ctx, resolvedTargets: new Map() };
  for (const label of steps) {
    if (seen.has(label)) continue;
    seen.add(label);
    const r = findEffectRow(ctx, label);
    const kind = String(r?.effect_kind ?? "").trim().toLowerCase();
    if (String(r?.condition_formula ?? "").trim()) continue;   // decides at run time
    if (kind === "chain") {
      const inner = await findUntargetableLockedFreeAction(parseEffectRefList(r.chain_steps), ctx, depth + 1, seen, scratch);
      if (inner) return inner;
    } else if (kind === "free_action" && isPayloadTargetRef(r.target_ref) && !String(r.performer_ref ?? "").trim()) {
      try {
        const tr = await resolveTargetRef(r.target_ref, scratch);
        const verdict = lockedGrantVerdict(tr, performer, { dCombat: ctx.dCombat ?? null });
        if (verdict.refuse) return { label, verdict };
      } catch { /* resolve trouble: let the step itself decide */ }
    }
  }
  return null;
}

// A menu OPTION the user picked (Trailblaze "Blaze a trail") whose targeting
// step found nobody: tell them, instead of the chain stopping silently. Scope is
// deliberately narrow. Only a chain dispatched as an open_action_menu option
// (`_menuOptionOf`), only a targeting step without allow_empty, and not an
// OUTCOME pool (contest / save / hit / last summoned): auto-run chains use an
// empty targeting step as a silent condition (Pathogenesis species branches,
// Provoke's "if enraged", Predictable!'s STUDY gate), so warning there is noise.
const OUTCOME_TARGET_SOURCES = new Set([...RESOLVE_TIME_TARGET_SOURCES, "hit_action_targets"]);
async function notifyMenuOptionNoTarget(chainRow, stepRow, ctx) {
  if (!chainRow?._menuOptionOf || !stepRow || stepRow.allow_empty) return;
  if (String(stepRow.effect_kind ?? "").trim().toLowerCase() !== "targeting") return;
  const src = String(stepRow.candidate_source ?? "").trim().toLowerCase();
  if (OUTCOME_TARGET_SOURCES.has(src) || src.startsWith("save_tier_")) return;
  const synth = String(chainRow.effect_label ?? "");
  const option = synth.includes(":") ? synth.slice(synth.indexOf(":") + 1).trim() : "";
  const skillName = ctx?.skill?.name ?? "";
  const msg = `${skillName ? `${skillName}: ` : ""}no eligible target for "${option || chainRow._menuOptionOf}", so it had no effect.`;
  log(`skill-effects.chain: menu option "${option || chainRow._menuOptionOf}" found no eligible target - notifying: ${msg}`);
  // RESOLVE runs on the GM: GM-local toast, plus a whisper to the acting player's
  // user (no cross-client toast helper exists; same route as notifyGrantRefused).
  try { if (typeof ui !== "undefined" && ui?.notifications?.warn) ui.notifications.warn(msg); } catch (_) { /* non-fatal */ }
  if (refusalUnattended()) return;
  try {
    const uid = game?.user?.isGM ? ownerUserIdForActor(ctx?.reactorActor) : null;
    if (uid && typeof ChatMessage?.create === "function") {
      const safe = msg.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
      await ChatMessage.create({ content: `<p>${safe}</p>`, whisper: [uid], speaker: { alias: skillName || "Skill" } });
    }
  } catch (_) { /* non-fatal */ }
}

async function applyChainEffect(row, ctx) {
  // Shared parser with `open_action_menu.menu_option_refs` — same
  // "comma- or newline-separated list of effect_table labels" grammar.
  const steps = parseEffectRefList(row.chain_steps);
  if (!steps.length) return { ok: false, kind: "chain", reason: "no-steps" };

  // `chain_repeat` — run the whole step list N times (N may be a formula, e.g.
  // "3" or "SL"). Between passes the targeting memo (ctx.resolvedTargets) is
  // cleared so any `mode:random` targeting row inside RE-ROLLS a fresh pick each
  // pass (repeats allowed) — the engine model for "roulette, repeat N times"
  // (Starfall: 3 comets, each a random enemy, each HR+15). A single accuracy
  // check (HR) is shared across passes. Captured player picks survive (they live
  // on ctx.payload._capturedTargets, a separate store), so a repeated chain that
  // references a captured pick reuses it rather than re-prompting. Default 1.
  let repeatCount = 1;
  const repeatRaw = String(row.chain_repeat ?? "").trim();
  if (repeatRaw) {
    const { buildSkillResolver, evaluateFormula } = await getSkillFormulas();
    const resolver = buildSkillResolver({ actor: ctx.reactorActor, payload: ctx.payload, skill: ctx.skill, round: ctx.dCombat?.round ?? 0 });
    const n = Math.floor(Number(evaluateFormula(repeatRaw, resolver, 1)));
    repeatCount = Number.isFinite(n) && n > 0 ? n : 1;
  }

  // Lever B — open an AE-create batch for this chain. Consecutive apply_ae
  // CREATES queue onto ctx._aeBatch and flush as ONE createEmbeddedDocuments
  // per actor (see makeAeBatch / flushAeBatch). Nested chains REUSE the outer
  // batch; only the owner flushes + clears it at the end. We flush before any
  // non-apply_ae step so its reads see committed state, and in `finally` so an
  // abort / step-failure / throw still commits whatever queued first.
  // Pre-flight FIRST (B2): an early return after the batch is created would leak ctx._aeBatch.
  const lockedStep = await findUntargetableLockedFreeAction(steps, ctx);
  if (lockedStep) {
    log(`skill-effects.chain: skipped - step "${lockedStep.label}" locks a target ${ctx.reactorActor?.name ?? "the reactor"} cannot target (${lockedStep.verdict.why}); nothing spent`);
    await notifyGrantRefused(ctx.reactorActor, refusalMessage(lockedStep.verdict, grantDisplayName(row, ctx), ctx.reactorActor), { sim: refusalUnattended() });
    return { ok: true, kind: "chain", applied: [], skipped: "locked-target-untargetable" };
  }

  const ownsBatch = !ctx._aeBatch;
  if (ownsBatch) ctx._aeBatch = makeAeBatch();
  const batch = ctx._aeBatch;

  const aggregated = [];
  try {
    for (let pass = 0; pass < repeatCount; pass++) {
      // Re-roll random targeting on every pass after the first: clear the
      // per-chain targeting memo so a `mode:random` row resolves a fresh pick.
      // Captured picks (ctx.payload._capturedTargets) are a separate store and
      // survive, so non-random refs stay stable across passes.
      if (pass > 0 && ctx.resolvedTargets instanceof Map) ctx.resolvedTargets.clear();
      for (const label of steps) {
        // Commit queued creates before a non-apply_ae step (any chain level) so
        // formulas / grants / damage / dup checks in that step see committed AEs.
        const stepRow = findEffectRow(ctx, label);
        if (String(stepRow?.effect_kind ?? "").trim().toLowerCase() !== "apply_ae") {
          await flushAeBatch(batch);
        }
        const r = await applyEffectByLabel(label, ctx);
        aggregated.push({ label, result: r });
        if (!r.ok) {
          log(`skill-effects.chain: step "${label}" returned ok=false (${r.reason ?? "?"}); stopping chain`);
          if (String(r.reason ?? "") === "no-candidates" && !r.cancelled) await notifyMenuOptionNoTarget(row, stepRow, ctx);
          // Forward a user-cancellation signal (target picker / option menu
          // dismissed) so the reaction dispatcher can re-offer the reaction
          // (back to the menu) instead of treating it as a hard failure.
          const cancelled = !!r.cancelled || String(r.reason ?? "") === "cancelled";
          // Carry the CHILD's reason, not just which step died. Without it a rig
          // precondition ("no summon in the pool", "no action card to add a target
          // to") is indistinguishable from a real content bug — both print
          // `step-failed:<label>` and party-verify scores both STEP_FAILED, which
          // deliberately OUTRANKS a pass. Measured 2026-08-23: `Barrage #0` and
          // `Follow my lead #0` both failed on an `add_target` step purely because
          // a trigger probe has no in-flight action card, and there was no way to
          // tell that from the verdict. The reason is already in hand one line up
          // (it is logged); dropping it was the whole problem.
          const stepReason = String(r.reason ?? "").trim();
          return { ok: false, kind: "chain", applied: aggregated,
                   reason: stepReason ? `step-failed:${label}:${stepReason}` : `step-failed:${label}`,
                   stepLabel: label, stepKind: String(stepRow?.effect_kind ?? "") || null, stepReason: stepReason || null,
                   abort: r.abort, cancelled };
        }
        if (r.abort) {
          log(`skill-effects.chain: step "${label}" set abort:true; stopping chain`);
          // Picker/menu/confirm cancels abort with ok:true + reason "cancelled"
          // (open_action_menu, prompt_element, confirm). Forward the signal so
          // the reaction dispatcher re-offers the reaction instead of marking it
          // fired. A plain abort (no cancel reason) stays a normal early-stop.
          const cancelled = !!r.cancelled || String(r.reason ?? "") === "cancelled";
          return { ok: true, kind: "chain", applied: aggregated, abort: true, cancelled };
        }
        if (r.skipBody) {
          // `redirect_target` returns skipBody:true (B.2). We surface it
          // upward but DON'T stop the chain — schema doc rationale: cost
          // steps AFTER the redirect should still run.
          // For B.1 redirect_target isn't implemented; this path is dead
          // until B.2.
        }
      }
    }
    return { ok: true, kind: "chain", applied: aggregated };
  } finally {
    if (ownsBatch) {
      await flushAeBatch(batch);
      if (ctx._aeBatch === batch) delete ctx._aeBatch;
    }
  }
}
