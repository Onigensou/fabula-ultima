// Battle Director — ES module entry point.
//
// Registered in module.json's `esmodules` array. Loads the director, exposes
// the public API on `FUCompanion.api.experimental.battleDirector`, and does
// NOT fire on `combatStart` (legacy continues to do that).
//
// To start the director on a combat:
//   await FUCompanion.api.experimental.battleDirector.start(game.combat.id)
//
// To stop it:
//   await FUCompanion.api.experimental.battleDirector.stop()
//
// See modules/fabula-ultima-companion/scripts/battle-director/README.md for
// the full v1 scope + caveats.

import { castReactor, endAllCasts } from "./cast-x.js";
import { initCastBar } from "./cast-bar.js";
import { log, warn } from "./logger.js";
import { clearBattleRecord } from "./director-battle-log.js";
import { gradeTallyReactor, clearTally } from "./battle-grade/grade-tally.js";
import { BattleDirector } from "./director.js";
import { STATE_HANDLERS, installGuardHpWatcher, installApplierReaperWatcher, installSideWipeWatcher, checkSideWipe } from "./state-handlers.js";
import { installGrappledCoverWatcher } from "./grappled.js";
import { installGrappleHold, releaseAllGrapples } from "./grapple-hold.js";
import { installGrappleGripFx } from "./grapple-grip-fx.js";
import { installConditionAdoptionWatcher } from "./condition-adoption.js";
import { STATES } from "./states.js";
import { forceSkipRefusal } from "./force-skip-guard.js";
import { INTENTS } from "./intents.js";
import { showBattleEndPrompt, closeBattleEndPrompts } from "./battle-end/battle-end-prompt.js";
import { createBattleDiscard, DISCARD_REASON } from "./battle-discard.js";
import { resolveReturnTo } from "./battle-end/battle-end-orchestrator.js";
import { stopTrackFromAnyPlaylist } from "./battle-end/battle-end-transition.js";
import {
  setFollowupActive,
  isFollowupActive,
  listActiveFollowups,
  listFollowupRules,
  getFollowupPity,
} from "./battle-end/battle-followup.js";
import { registerWanderingFlameAmbush } from "./battle-end/followups/wandering-flame-ambush.js";
import { initWanderingFlameEntrance } from "./battle-end/followups/wandering-flame-entrance.js";
import { getPendingClaim, clearPendingClaim, listUndyingRules, isForceCinematic, setForceCinematic } from "./battle-end/undying/undying.js";
import { registerBlackestNight, blackestNightReactor } from "./battle-end/undying/geist-blackest-night.js";
import { initBlackestNightCinematic } from "./battle-end/undying/blackest-night-cinematic.js";
import { conflictEventReactor } from "../conflict-event/conflict-event-runtime.js";
import { getIntentChannel, attachDirector, detachDirector } from "./intent-channel.js";
import { installPlayerPresence, presenceOf, isReady as presenceIsReady, isGone as presenceIsGone, presenceList, trackWait, listWaits, GRACE_MS } from "./player-presence.js";
import { installDirectorHost, claimHost, abandonClaim, announceHost, releaseHost, hostUser, hostInfo, mountingLocally, mainGM, onHostLost, hostUserId } from "./director-host.js";
import { installLateJoinResync, runLateJoinResync, resyncAfterReconnect } from "./late-join-resync.js";
import { installSocketNoiseGate } from "./socket-noise-gate.js";

// Quiet the pre-ready "No socket handler" storm on our module socket. Installs at
// socketlib's init; opens from its OWN ready hook, registered right here (before
// this file's big ready hook), one tick after every ready hook ran. See socket-noise-gate.js.
installSocketNoiseGate("fabula-ultima-companion");
import { TurnUI } from "./turn-ui.js";
import { registerPlayerComposeActionHandler } from "./compose-action.js";
import { registerPlayerActionCardHandler } from "./action-card.js";
import { TurnPicker, registerPlayerTurnPickerHandler } from "./turn-picker.js";
import { registerPlayerReactionMenuHandler } from "./reaction-menu-player.js";
import { registerPlayerDieSwapHandler } from "./check-die-swap-picker.js";
import { registerPlayerMimicHandler } from "../chimerist/mimic-battle.js";
import { registerPlayerSoulStealHandler } from "./soul-steal-result.js";
import { registerRemotePickResponder } from "./remote-pick.js";
import { WeaponModePicker } from "./weapon-mode-picker.js";
import { AttributePairPicker, initAttributePairMirror } from "./attribute-pair-picker.js";
import { initHinderFx } from "./hinder-fx.js";
import { DieSwapPicker } from "./check-die-swap-picker.js";
import { ListPicker } from "./list-picker.js";
import { BattlefieldActionCard } from "./action-card.js";
import * as LegacySuppressor from "./legacy-suppressor.js";
import { runDirectorInit, cleanupDirectorSpawnedTokens, initDirectorEntrance, spawnLiveDirectorTokens } from "./director-init.js";
import { initDirectorCutin } from "./director-cutin.js";
import { initDirectorRoundBanner, hideRoundBanner, refreshTurnActions as bannerRefreshTurnActions, showRoundBannerForResume, showRoundBannerForResumeFromState } from "./director-round-banner.js";
import { initDirectorBattleLoader } from "./director-battle-loader.js";
import { initIconFocusTuner } from "./icon-focus-tuner.js";
import { initTurnStartCue, previewTurnBanner, returnSteppedTokens } from "./turn-start-cue.js";
import { stopBattleBgm, preloadDirectorSfx, playResourceLossVfx, playMissVfx } from "./director-vfx.js";
import { initDirectorSfx, collapseSidebarLocal } from "./director-sfx.js";
import { initShatterBroadcast } from "../battle-transition/shatter-broadcast.js";
import { initSfxAudition } from "./sfx-audition.js";
import { initDamageNumbers, emitDamageNumber, renderDamageNumberLocal } from "./damage-numbers/director-damage-numbers.js";
import { initHitCounter } from "./hit-counter.js";
import { initImpactFx } from "./damage-numbers/director-impact-fx.js";
import { initHurtReaction, emitHurtReaction, playHurtReactionLocal } from "./damage-numbers/director-hurt-reaction.js";
import { initBossLineEffects } from "./boss-line.js";
import { initBattlerPose, emitBattlerPose, playBattlerPoseLocal, describeToken as describeBattlerPose } from "./battler-pose.js";
import { initShowHurt } from "./show-hurt.js";
import { initNpcHpBar, emitNpcHpBar, emitNpcHpBarUnchecked, renderNpcHpBarLocal } from "./damage-numbers/director-hp-bar.js";
import { initNpcStatusStrip } from "./npc-status-strip.js";
import { initStatusPop } from "./status-pop.js";
import { initDominationFx } from "./domination.js";
import { initLeaveExitFx } from "./leave-exit-fx.js";
import { initDominationCrest } from "./domination-crest.js";
import { initEntranceConfig } from "./boss-entrance-config.js";
import { initDefeatFx } from "./defeat-fx.js";
import { initAspectAura } from "./aspect-aura.js";
import { initTfaLayers } from "../tfa/tfa-layers.js";
import { initNecroPulseCue } from "../necro/necro-pulse-cue.js";
import { initTokenTint } from "./token-tint.js";
import { initStatusCues } from "./status-cues.js";
import { initSpellFencerGlow } from "./spell-fencer-glow.js";
import { initEssenceTell } from "./essence-tell.js";
import { initBrandMark } from "./brand-mark.js";
import { initSymbols } from "./symbols.js";
import { initSymbolMark } from "./symbol-mark.js";
import { initCameraAuthority } from "./camera-authority.js";
import { initBattleStage3d } from "./battle-stage-3d.js";
import { initBattleStageAmbient } from "./battle-stage-ambient.js";
import { initLightningRodCursor } from "../conflict-event/lightning-rod-cursor.js";
import { initLightningCrystalCountdown } from "../conflict-event/lightning-crystal-countdown.js";
import { initConflictFieldPulse } from "../conflict-event/conflict-field-pulse.js";
import { initSoulFragmentBadge } from "../conflict-event/soul-fragment-badge.js";
import { initSoulFx } from "../conflict-event/soul-fx/soul-fx-runtime.js";
import { initSealingCrystal } from "../sealing-crystal/crystal-runtime.js";
import { initHudCurtain } from "../shared/hud-curtain.js";
import { initNidhoggFall } from "../sealing-crystal/nidhogg-fall-show.js";
import { initNidhoggReturn } from "../sealing-crystal/nidhogg-return-show.js";
import { initNidhoggOath } from "../sealing-crystal/nidhogg-oath-show.js";
import { initNidhoggAscension } from "../sealing-crystal/nidhogg-ascension-show.js";
import { initZeroTick } from "../sealing-crystal/zero-tick-show.js";
import { initServantLook } from "../sealing-crystal/servant-look.js";
// Battle openings (a boss that owns the battle start): the runtime + Nidhogg's style (registers itself on import).
import { initBattleOpening } from "./battle-opening.js";
import { initNidhoggAwakening } from "../sealing-crystal/nidhogg-awakening-show.js";
import { initOutOfPlayRender } from "./out-of-play-render.js";
// Boss rules register themselves on import (boss-rules/boss-rules.js reads them at its seams).
import { initBossCycle } from "./boss-rules/boss-cycle.js";
import { initLightningCrystalFx } from "../conflict-event/lightning-crystal-fx.js";
import { initLightningStormFx } from "../conflict-event/lightning-storm-strike-fx.js";
import { initConflictEventPanel, registerConflictEventPanelSettings } from "../conflict-event/conflict-event-panel.js";
// Damage-number audition (look-only) tool is intentionally not registered as a
// dev-tool button — consolidated into the live-path tool below to save space.
import { initDamageNumberLivetest } from "./damage-numbers/damage-number-livetest.js";
import { initBattleStateTool } from "./battle-state-tool.js";
import { initTestBattleTool } from "./test-battle-tool.js";
import { run as simRun, abort as simAbort, testSkill as simTestSkill } from "./sim/sim-run.js";
import { SimMode } from "./sim/sim-mode.js";
import { Journal as SimJournal } from "./sim/sim-journal.js";
import { attach as simAttach, detach as simDetach } from "./sim/sim-attach.js";
import { seat as seatSeat, unseat as seatUnseat, listSeats } from "./sim/seat-autopilot.js";
import { initSimPanel } from "./sim/sim-panel.js";
import { registerBuiltinReactor, clearBuiltinReactors } from "./instance-settle.js";
import { crisisReactor } from "./crisis-reactor.js";
import { defeatReactor, playDefeatOutsideBattle } from "./defeat-reactor.js";
import { derivedStatusReactor } from "./derived-status-reactor.js";
import { initDirectorUiSfx } from "./director-ui-sfx.js";
import { initKeywordSuggest } from "./keyword-suggest.js";
import { initDevToolsMenu, registerDevTool } from "./dev-tools-menu.js";
import { registerAutopilotSetting, registerAutopilotDevTool } from "./enemy-autopilot.js";
import { tryRegisterTwoWeaponDamageSetting } from "./two-weapon-damage-setting.js";
import { tryRegisterPlaytestProbeSetting, installPlaytestProbe } from "./playtest-probe.js";
import { installPendingChoices } from "./pending-choices.js";
import { registerSummonAutopilotSetting, registerSummonAutopilotDevTool } from "./summon-autopilot.js";
import { isRewardRecipient } from "./battle-end/battle-end-rewards.js";
import { initDirectorSurfaces, getActiveSurfaces, hasSurface, countSurfaces, clearAllSurfaces } from "./director-surfaces.js";
import { sweepTransientAEsAtSceneEnd, sweepRetainedSummonsAtSceneEnd, clearQuickSummonLocks, firePassiveTriggers, installRiderAeLinkage, installOnRemoveFollowup, fireResourceChangeTrigger, reapApplierTiedAEs, unhideItems } from "./skill-effects.js";

// A combatant left the battle (leave_combat / destroy_summon / banish / defeat
// removal / token deleted): drop the AEs whose lifetime ticks on ITS turn. That
// turn never comes, so they would strand until the conflict-end sweep.
async function reapRemovedApplier(c, tokenDoc) {
  try {
    const actorUuid = tokenDoc?.actor?.uuid ?? c?.actorDoc?.uuid ?? null;
    const tokenUuid = tokenDoc?.uuid ?? c?.tokenUuid ?? null;
    if (!actorUuid && !tokenUuid) return;
    await reapApplierTiedAEs(actorUuid, { applierTokenUuid: tokenUuid });
  } catch (e) { warn("reapRemovedApplier threw", e); }
}
import { installMaxPoolClamp } from "../shared/max-pool-clamp.js";
import { LEGACY_BRIDGED_TRIGGERS } from "./director-triggers.js";
import { PassiveManager } from "./passive-manager.js";
import { initPassiveCardUi, passiveCardQueue } from "./passive-card-ui/director-passive-card-ui.js";
import { clearAllStandaloneMenus } from "./standalone-reactions.js";
import { freezeActionResult, snapshotDirectorCombatant, snapshotEligibleTargetsFromDCombat } from "./snapshot.js";
import {
  findSavedDirectorState,
  reconstructDirectorCombat,
  clearDirectorStateFlag,
  clearAllDirectorStateFlags,
  installItemDeletionTracker,
  getHistory,
  findHistorySnapshot,
  rewindToHistorySnapshot,
  hydrateContinuationState,
  saveDirectorState,
} from "./persistence.js";
import { peekTop, topIsFreeAction, topIsSrwDetour, stackDepth } from "./continuation-stack.js";
// Anim Studio preview — lets the Preview Bench run a skill/scratch animation
// through the real BD execution core (payload shape, selection bridging, damage
// gate) with NO director/combat/damage. See director-animation.js.
import { previewAnimation, previewChainAnimation, resolveAnimationSpec } from "./director-animation.js";
import { parseChainKeyword, fallbackBeatMs } from "./chain-strikes.js";
// Test harness — side-effect import (registers
// FUCompanion.api.test.runDirectorSkillCompute on the "ready" hook).
// Doesn't add behavior to the live director; lets the test bridge
// drive skill COMPUTE for autonomous regression checks.
import "./_test-harness-director.js";
// Player resource HUD — side-effect import registers socket actions and the
// reload-gate canvasReady hook on every client (not just the GM).
import "./director-player-hud.js";
import { destroyDirectorHud } from "./director-player-hud.js";
import { hotUrl } from "./hot-reload.js";
import { inferOutcomeFromCombatants } from "./battle-end/outcome-inference.js";
// Reaction hand — the "Card" Reaction UI (Party Menu › Config). Side-effect
// import: watches the action card mirror on player clients.
import "./reaction-hand.js";
import { battleEndForms } from "./mutant-forms.js";

// Module-level singleton — at most one director runs per client.
let _instance = null;

// Pre-flight cleanup: handle leftover state from a prior aborted/wedged run
// before starting fresh.
//
// Cases this catches:
//   - Rate-limited self-stop: FSM hit STOPPED internally but boot's _instance
//     never cleared, so a follow-up start() would refuse with "already running".
//   - Partial PREP failure that didn't fully unwind.
//   - Director-spawned tokens left on any scene from a prior run that crashed
//     mid-cleanup.
//   - Legacy-suppressor still active from a prior run that bypassed stop().
//   - Lingering Octopath / picker DOM from a UI-only leak.
const isWedged = (d) => !!d && (d._stopped || d.state === STATES.STOPPED);

async function preflightCleanup() {
  // 1. If _instance is set but the FSM has wedged itself (STOPPED state or
  //    _stopped flag), silently route through stop() to clean + clear the ref.
  if (_instance) {
    const state = _instance.state;
    const wedged = isWedged(_instance);
    if (wedged) {
      log(`pre-flight: detected wedged director (state=${state}); auto-recovering before start`);
      try { await stop({ reason: "preflight-stale-cleanup" }); }
      catch (e) { warn("pre-flight stop threw", e); }
    }
  }

  // 2. Defensive DOM scrub. All despawnAll calls are idempotent; safe to
  //    invoke even if no instance ever ran on this page.
  try { TurnUI.despawnAll(); } catch {}
  try { TurnPicker.despawnAll(); } catch {}
  try { WeaponModePicker.despawnAll(); } catch {}
  try { AttributePairPicker.despawnAll(); } catch {}
  try { DieSwapPicker.despawnAll(); } catch {}
  try { BattlefieldActionCard.despawnAll(); } catch {}
  // ListPicker backs the weapon-mode / skill / item / Ultima / Objective menus.
  // It is torn down at STOPPED, but was missing from this scrub, so a picker
  // orphaned by a crash rather than a clean stop survived into the next boot.
  try { ListPicker.despawnAll(); } catch {}
  try { PassiveManager.despawn(); } catch {}

  // 3. If the legacy suppressor is still active without a live instance, that
  //    means a prior run got suppress()'d but never restore()'d. Restore now;
  //    boot will re-suppress in a moment with a clean slate.
  try {
    if (!_instance && LegacySuppressor.isActive?.()) {
      const n = LegacySuppressor.restore?.() ?? 0;
      log(`pre-flight: restored ${n} orphaned legacy hooks from prior run`);
    }
  } catch (e) { warn("pre-flight suppressor restore threw", e); }

  // 4. Sweep every scene for director-spawned tokens left behind. Most runs
  //    will have zero; only fires on real leftovers.
  let swept = 0;
  for (const scene of (game.scenes?.contents ?? [])) {
    try {
      const n = await cleanupDirectorSpawnedTokens(scene);
      if (n) swept += n;
    } catch (e) { warn("pre-flight token sweep threw on", scene?.name, e); }
  }
  if (swept) log(`pre-flight: cleaned ${swept} orphan director-spawned tokens`);
}

// ─── The main GM hosts ──────────────────────────────────────────────────────
// Forwarding a start, and taking a battle over when its host disconnects.
const START_ACTION = "bd.startOnMainGM";
const DISCARD_ACTION = "bd.discardForLoad";
const LIVE_ACTION = "bd.battleIsLive";
const FORWARD_TIMEOUT_MS = 30_000;
const TAKEOVER_GRACE_MS = 15_000;   // a host that is only reloading reconnects within this
let _hostSocket = null;
let _askingToResume = false;         // this page found a stored battle and is still asking whether to host it (about 2 s)
let _takeoverTimer = null;

/**
 * Send this start to the main GM when that is someone else. Returns undefined
 * when the start should run HERE (no other main GM, or it could not be reached
 * at all); otherwise what start() returns to its callers: a marker object on
 * success (callers read "a new truthy value" as launched), null on refusal.
 */
async function forwardStartToMainGM(arg) {
  const main = mainGM();
  if (!main || main.id === game.user?.id || !_hostSocket) return undefined;
  const wireArg = typeof arg === "string" ? { combatId: arg } : (arg ?? {});
  let res;
  try {
    res = await Promise.race([
      _hostSocket.executeAsUser(START_ACTION, main.id, JSON.parse(JSON.stringify(wireArg))),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), FORWARD_TIMEOUT_MS)),
    ]);
  } catch (e) {
    if (String(e?.message) === "timeout") {
      // It may still be starting there: starting here too could make two directors.
      warn(`start: ${main.name} did not answer the forwarded start in ${FORWARD_TIMEOUT_MS / 1000} s`);
      ui.notifications?.error(`Battle Director: ${main.name} (main GM) did not answer. Check their screen before starting again.`);
      return null;
    }
    // Not reachable at all (still loading, no handler yet): this client hosts, as before.
    warn(`start: could not reach ${main.name} (main GM), starting here instead`, e);
    return undefined;
  }
  if (!res?.ok) {
    ui.notifications?.warn(`Battle Director: ${main.name} (main GM) did not start the battle${res?.reason ? ` (${res.reason})` : ""}.`);
    return null;
  }
  log(`start: forwarded to ${main.name} (main GM), who now hosts`);
  ui.notifications?.info(`Battle Director: the battle runs on ${main.name}'s client (main GM).`);
  return { forwarded: true, hostUserId: main.id, hostName: main.name };
}

/** On the main GM: run a start an assistant GM forwarded. */
async function onForwardedStart(arg) {
  const before = _instance;
  const d = await start({ ...(arg ?? {}), local: true });
  if (!d) return { ok: false, reason: "refused" };
  if (d === before) return { ok: false, reason: "a battle is already running" };
  return { ok: true };
}

/**
 * The hosting GM disconnected. If it does not come back within the grace
 * period, the highest-ranked GM still online claims the saved battle in place,
 * so the battle never waits on a reload.
 */
function scheduleTakeover(lostUser) {
  if (!game.user?.isGM) return;
  clearTimeout(_takeoverTimer);
  _takeoverTimer = setTimeout(async () => {
    _takeoverTimer = null;
    try {
      if (_instance || hostUserId()) return;                    // someone hosts again
      if (game.users?.get(lostUser.id)?.active) return;         // it came back
      if (mainGM()?.id !== game.user.id) return;                // a higher GM will do it
      const found = findSavedDirectorState();
      if (!found) return;
      if (!(await claimHost())) return;
      log(`takeover: ${lostUser.name} left mid-battle, resuming it here`);
      ui.notifications?.info(`Battle Director: ${lostUser.name} disconnected, the battle continues on your client.`);
      const d = await resumeFromSavedState(found).catch((e) => { warn("takeover: resume threw", e); return null; });
      if (!d) abandonClaim();
    } catch (e) { warn("takeover threw", e); }
  }, TAKEOVER_GRACE_MS);
}

function installMainGMHosting() {
  try {
    if (typeof socketlib !== "undefined" && game.modules.get("socketlib")?.active) {
      _hostSocket = socketlib.registerModule("fabula-ultima-companion");
      _hostSocket?.register(START_ACTION, onForwardedStart);
      _hostSocket?.register(LIVE_ACTION, () => !!battleDiscard.live()?.here);
      _hostSocket?.register(DISCARD_ACTION, () => (game.user?.isGM ? battleDiscard.end().then((r) => ({ ok: true, forced: r.forced })) : { ok: false }));
    }
  } catch (e) { warn("main-GM start forwarding unavailable", e); }
  // A host that is only reloading reconnects within the grace period; the
  // timer re-checks that, and the reloaded host then resumes on its own ready.
  onHostLost((user) => scheduleTakeover(user));
}

// start() now accepts either:
//   - a combat id string  → manual fallback (attaches to an existing combat,
//                            FSM goes IDLE → ROUND_START, skipping PREP)
//   - a { payload }       → full director-owned init (FSM goes IDLE → PREP
//                            → ROUND_START, where PREP creates the combat)
//   - a { combatId }      → same as the string form
//   - undefined           → attaches to game.combat (manual fallback)
async function start(arg) {
  if (!game.user?.isGM) {
    ui.notifications?.warn("Battle Director v1 is GM-only.");
    return null;
  }

  // A LIVE director on this client: refuse BEFORE preflight. Preflight sweeps
  // every director-spawned token, so running it first wiped the live battle
  // (0 combatants → STOPPED) whenever a macro/tool called start() mid-battle,
  // and only then reached the "already running" refusal. A wedged instance
  // still goes through preflight, which clears it.
  if (_instance && !isWedged(_instance)) {
    ui.notifications?.warn("Battle Director already running. Call .stop() first.");
    return _instance;
  }

  // Another GM already drives a battle — a second director here would race it
  // (and preflight below would sweep its tokens). See director-host.js.
  if (!_instance) {
    // This client's own auto-resume is mounting the saved battle (claim won,
    // `_instance` not set yet). A start now would run preflight + PREP
    // concurrently with resumeFromSavedState and both end STOPPED with no
    // combatants — no battle at all.
    if (mountingLocally()) {
      ui.notifications?.warn("Battle Director: resuming the saved battle — wait a moment.");
      return null;
    }
    const other = hostUser();
    if (other && other.id !== game.user.id) {
      ui.notifications?.warn(`Battle Director: ${other.name} is hosting the battle already.`);
      return null;
    }
  }

  // The MAIN GM hosts. An assistant GM's start goes to the main GM's client
  // when it is online, and nothing mounts here (report
  // 2026-11-01-bd-host-should-be-main-gm). `{ local: true }` opts out (the sim
  // runner drives the director it starts, so it must run here).
  if (!_instance && !(arg && typeof arg === "object" && arg.local)) {
    const forwarded = await forwardStartToMainGM(arg);
    if (forwarded !== undefined) return forwarded;
  }

  // Playtest Console (Mistilteinn GM only: window.oni.Playtest exists nowhere else) takes its
  // restore point before a battle starts. Absent console: one property check, no await.
  const playtest = window.oni?.Playtest;
  if (playtest?.before) {
    try { await playtest.before("battle", { arg }); } catch (_) {}
  }

  // Pre-flight: scrub any leftover state from a prior wedged/aborted run so a
  // fresh start always begins on a clean slate. Auto-recovers from cases like
  // the rate-limiter self-stop where `_instance` lingered without a live FSM.
  await preflightCleanup();

  // After pre-flight, if `_instance` is still set, a LIVE director is running
  // (state != STOPPED, _stopped not set) — refuse to clobber it.
  if (_instance) {
    ui.notifications?.warn("Battle Director already running. Call .stop() first.");
    return _instance;
  }

  // A battle that never reached a clean stop left its Quick Summoning lock behind.
  try { await clearQuickSummonLocks(); }
  catch (e) { warn("start: clearQuickSummonLocks threw", e); }

  // Normalize the argument
  let payload = null;
  let combat = null;
  if (typeof arg === "string") {
    combat = game.combats?.get(arg) ?? null;
  } else if (arg && typeof arg === "object") {
    payload = arg.payload ?? null;
    if (arg.combatId && !combat) combat = game.combats?.get(arg.combatId) ?? null;
  } else {
    combat = game.combat ?? null;
  }
  if (!payload && !combat) {
    ui.notifications?.error("Battle Director: no payload and no combat found. Start an encounter first.");
    return null;
  }

  log(`Director.start: ${payload ? "payload-driven (PREP)" : `combat=${combat?.id} round=${combat?.round}`}`);

  // Neutralize legacy battle-system hook handlers (turn-ui-manager,
  // reaction-manager, turn-emitter, etc.) so they don't fight the director
  // for control over the same combat. Restored in stop().
  try {
    const n = LegacySuppressor.suppress();
    log(`Legacy listeners suppressed (${n} hooks)`);
  } catch (e) {
    warn("LegacySuppressor.suppress threw", e);
  }

  const director = new BattleDirector({
    combat,
    payload,
    stateHandlers: STATE_HANDLERS,
    // FSM-driven natural stop (e.g. combat ended, PREP aborted). Routes
    // through the same stop() path as a manual call so cleanup is uniform.
    onNaturalStop: ({ reason }) => stop({ reason }),
  });
  // Attach the per-client IntentChannel singleton (installed on `ready`
  // for every user). On GM, this wires the director ref so socket-arrived
  // INTENT envelopes can fall back to director.dispatch when nothing's
  // awaiting them.
  const channel = attachDirector(director);
  director.intentChannel = channel;

  // No Foundry Combat doc exists in director mode, so the legacy auto-stop
  // hooks (deleteCombat/combatEnd/updateCombat) are no-ops. The only entry to
  // stop is the End-Battle button (custom UI at the bottom-right of the
  // screen) → [BattleEnd: Manager] → [BattleEnd: Director Manager] → api.stop.

  // Register engine-mandatory transaction-settle reactors (run inside
  // settleInstance during every instance settle). Clear first so a restart
  // doesn't stack duplicates. The crisis reactor reconciles each creature's
  // Crisis AE by stored crisis_hp on every hp ledger event — the BD-native
  // replacement for the retired auto-crisis-detection hook. The defeat reactor
  // runs the removal pipeline (animation → drop combatant → delete token) for
  // eligible enemies at HP 0 — the BD-native replacement for auto-defeat.js,
  // which is suppressed while the director is active.
  clearBuiltinReactors();
  registerBuiltinReactor(crisisReactor);
  registerBuiltinReactor(defeatReactor);
  registerBuiltinReactor(derivedStatusReactor);
  // Geist's Blackest Night undying trigger — after defeatReactor so the
  // creature_defeated emit + KO status land first. See [[undying]].
  registerBuiltinReactor(blackestNightReactor);
  // Conflict event (scene-selected additional rule). Last, so the engine's own
  // reconcilers have settled Crisis / defeat / derived statuses before an
  // event's rule reads the battlefield. No-ops unless the conflict scene
  // selects an event. See [[conflict-event]].
  registerBuiltinReactor(conflictEventReactor);
  // Battle Grade v2 tally: read-only, counts hits / damage / heals / Guard for
  // the Victory screen's grade. Last, so it sees the settled event.
  // Cast X: damage / blocking statuses / KO break a Cast (cast-x.js).
  registerBuiltinReactor(castReactor);
  registerBuiltinReactor(gradeTallyReactor);

  // A fresh battle starts its own record (rank + totals read it at the end). A
  // battle stopped without reaching battle end would otherwise leave its rows
  // for this one. Resume never comes through here, so a resumed battle keeps its.
  try { await clearBattleRecord(); } catch (e) { warn("start: clearBattleRecord threw", e); }
  try { await clearTally(); } catch (e) { warn("start: clearTally threw", e); }

  _instance = director;
  announceHost();
  try {
    await director.start();
  } catch (e) {
    warn("director.start threw", e);
  }
  // Notify UI surfaces (e.g. the combat button installer) that the director
  // is now running. Without a Foundry Combat doc they have no `createCombat`
  // hook to listen to, so we emit a custom one.
  try { Hooks.callAll("fu-director-started", director); } catch (e) { warn("fu-director-started hook threw", e); }
  return director;
}

// `clearFlags` controls whether stop() also wipes the scene flags. Default
// true — the normal End-Battle / wedge-recovery path nukes both
// directorState + directorHistory because the combat is over. The rewind
// tool passes `clearFlags: false` so the orchestrator can write the
// rewound state back to directorState (and truncate, not erase, history)
// AFTER stop tears down the live instance.
//
// `cleanupTokens` controls the director-spawned-token sweep. Default true
// for the same reasons — End Battle should remove the tokens it created.
// The rewind tool passes `cleanupTokens: false` because the rewound
// snapshot still references those tokens by UUID; deleting them here
// would force `reconstructDirectorCombat` to drop every combatant as
// "stale" on the next mount.
// One teardown at a time. The FSM's natural stop (STOPPED → onNaturalStop) and
// an outside caller (the sim's round budget poll) can ask in the same beat; the
// second joins the first instead of sweeping and deleting a second time.
let _stopping = null;
let _stoppingSince = null;
function stop(opts = {}) {
  if (_stopping) return _stopping;
  _stoppingSince = Date.now();
  const mine = stopNow(opts).finally(() => { if (_stopping === mine) _stopping = null; });
  _stopping = mine;
  return mine;
}

// ─── A save is about to be loaded ───────────────────────────────────────────
// The save system ends the battle through this first (battle-discard.js): the
// way out of a cancelled battle, with a time limit and a forced end behind it.

// The event whose Start Battle row waits for this battle: end its run. A run on
// another GM's client is told over the socket and not waited for.
async function endBattleEvent(d) {
  const meta = d?.ctx?.payload?.meta ?? d?.payload?.meta ?? null;
  const flow = globalThis.oni?.EventSystem?.Flow;
  if (meta?.source !== "event-start-battle" || !meta.eventId || !flow?.abort) return;
  if (!flow.abort(meta.eventId, { reason: "load" })) return;
  for (let i = 0; i < 100 && flow.state?.running?.has?.(String(meta.eventId)); i += 1) await new Promise((r) => setTimeout(r, 100));
}

// Everything the battle keeps between page loads: the scene flags a reload
// resumes from, the rewind points, and the world settings the battle end reads.
async function clearStoredBattle() {
  await clearAllDirectorStateFlags();
  for (const key of ["bdCarriedRewards", "bdRewardSnapshot", "bdPreBattleViewport", "bdBattleSceneViewport"]) {
    try { if (game.settings.get("fabula-ultima-companion", key) != null) await game.settings.set("fabula-ultima-companion", key, null); }
    catch (e) { warn(`clearStoredBattle: ${key} failed`, e); }
  }
  try { if (getPendingClaim()) await clearPendingClaim(); } catch (e) { warn("clearStoredBattle: undying claim failed", e); }
  try { await clearBattleRecord(); } catch (e) { warn("clearStoredBattle: battle record failed", e); }
  try { await clearTally(); } catch (e) { warn("clearStoredBattle: grade tally failed", e); }
}

// The battle would not stop: let go of it. What still runs of it finds itself
// superseded (stopNow) or discarded (the battle-end sequence) and writes nothing.
async function forceDropBattle(d) {
  d._stopped = true;
  try { d.hooks?.disposeAll?.(); } catch {}
  try { d.timers?.disposeAll?.(); } catch {}
  if (_instance === d) { _instance = null; releaseHost(); }
  _stopping = null;
  try { detachDirector(); } catch {}
  try { hideRoundBanner(); } catch {}
  try { stopBattleBgm(d.ctx?.payload?.battleConfig?.bgm); } catch {}
  try { if (globalThis.__fudActiveDCombat) globalThis.__fudActiveDCombat = null; } catch { /* sandbox */ }
  try { Hooks.callAll("fu-director-stopped", { reason: DISCARD_REASON }); } catch (e) { warn("fu-director-stopped hook threw", e); }
  try { await globalThis.FUCompanion?.api?.animationCache?.dropCurtain?.({ broadcast: true }); } catch {}
  try { await destroyDirectorHud(d.dCombat?.scene ?? canvas?.scene ?? null); } catch (e) { warn("forceDropBattle: HUD threw", e); }
  // The open windows, the suppressed legacy hooks and the battle's own tokens.
  await preflightCleanup();
}

// What the normal battle end puts back and the stop does not. The load restores worn
// gear and slots itself, but an item's flags are not part of a save: a hidden item
// would stay out of the bag until the next battle.
async function tidyDroppedBattle(d) {
  const heroes = new Set((d?.dCombat?.combatants ?? []).map((c) => c?.actorDoc).filter((a) => a && !a.isToken));
  await Promise.all([...heroes].map((a) => unhideItems(a).catch((e) => warn(`discard: hidden items of ${a.name}`, e))));
  if (d?._victoryTrack) await stopTrackFromAnyPlaylist(d._victoryTrack);
}

const battleDiscard = createBattleDiscard({
  instance: () => _instance,
  isStopping: () => !!_stopping,
  stoppingSince: () => _stoppingSince,
  isMounting: () => _askingToResume || mountingLocally(),
  otherHost: () => { const u = hostUser(); return u && u.id !== game.user?.id ? u : null; },
  askHost: () => _hostSocket?.executeAsUser(DISCARD_ACTION, hostUserId()) ?? Promise.resolve(null),
  askHostLive: () => _hostSocket?.executeAsUser(LIVE_ACTION, hostUserId()) ?? Promise.resolve(null),
  closePrompts: () => closeBattleEndPrompts(),
  endEvent: endBattleEvent,
  stop,
  teardownEvent: async (d) => {
    const { teardownConflictEvent } = await import("../conflict-event/conflict-event-runtime.js");
    await teardownConflictEvent(d);
  },
  force: forceDropBattle,
  tidy: tidyDroppedBattle,
  hasStored: () => !!findSavedDirectorState(),
  clearStored: clearStoredBattle,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  log, warn,
});

async function stopNow({ reason = "manual", clearFlags = true, cleanupTokens = true, afterHalt = null } = {}) {
  if (!_instance) {
    log("Director.stop: no instance running");
    return;
  }
  // A stop that hung was given up on (forceDropBattle): when it wakes up, the
  // battle it was ending is gone and another one may be running.
  const inst = _instance;
  const superseded = () => _instance !== inst;

  // Freeze the FSM and let its current step finish BEFORE anything below
  // tears the battle down. Without this the AE sweep raced whatever the FSM
  // was still doing (see Director.halt).
  try { TurnPicker.despawn({ director: _instance }); } catch {}   // a pick no human will make now
  try { await _instance.halt(); } catch (e) { warn("stop: halt threw", e); }
  // A battle dropped for a save load has no battle end that tears its conflict event down: here, while
  // the combatants still have their tokens (battle-discard.js; it brings its own time limit).
  try { await afterHalt?.(); } catch (e) { warn("stop: afterHalt threw", e); }
  // Mutant therioforms: keep them into the next battle for 10 MP, or they fade (mutant-forms.js). Before any sweep.
  try { await battleEndForms({ reason }); } catch (e) { warn("stop: therioform battle end threw", e); }
  if (superseded()) return;
  // Resolve the battle scene from dCombat (the authoritative ref), falling
  // back to canvas.scene. Used for cleanupDirectorSpawnedTokens.
  const battleScene = _instance.dCombat?.scene ?? _instance.combat?.scene ?? canvas?.scene ?? null;

  // A creature still on its turn spot (turn-start-cue.js short step) goes home.
  try { await returnSteppedTokens(battleScene, { animate: false }); }
  catch (e) { warn("stop: step home threw", e); }
  // A unit still held by a grappler (grapple-hold.js) goes home too.
  try { await releaseAllGrapples(battleScene, { animate: false }); }
  catch (e) { warn("stop: grapple release threw", e); }

  // Detach the director from the per-client IntentChannel singleton, but
  // KEEP it installed — players still need it to receive future MENU_OPEN
  // events from the next start, and the GM uses it to log unmatched
  // intents. (Old behavior was to uninstall + recreate per start; now the
  // channel is session-lifetime.)
  try { detachDirector(); } catch {}

  // Release any still-active Guard / Covered AEs before tearing down
  // dCombat. Once the director stops, TURN_START won't fire again to
  // release them — they'd live as zombies on actors until manually
  // removed. RAW: "until the start of your next turn" is moot once the
  // conflict ends, so combat-end auto-releases.
  //
  // Batching strategy: group every effect-id by its owning actor, then
  // issue ONE `deleteEmbeddedDocuments` call per actor (combines Guard +
  // Covered when the same actor happens to hold both), and run those calls
  // for different actors in PARALLEL. Sequential per-AE awaits used to
  // stack a 2-actor cleanup into 4+ round-trips and visibly stuttered the
  // End-Battle button; this collapses it to two parallel calls.
  const liveGuards = Array.isArray(_instance.dCombat?.activeGuards) ? _instance.dCombat.activeGuards : [];
  if (liveGuards.length) {
    const deletesByActor = new Map(); // actorUuid → Set<effectId>
    for (const g of liveGuards) {
      if (g.guarderActorUuid && g.guarderEffectId) {
        let set = deletesByActor.get(g.guarderActorUuid);
        if (!set) { set = new Set(); deletesByActor.set(g.guarderActorUuid, set); }
        set.add(g.guarderEffectId);
      }
      if (g.coveredActorUuid && g.coveredEffectId) {
        let set = deletesByActor.get(g.coveredActorUuid);
        if (!set) { set = new Set(); deletesByActor.set(g.coveredActorUuid, set); }
        set.add(g.coveredEffectId);
      }
    }
    await Promise.all(Array.from(deletesByActor.entries()).map(async ([actorUuid, ids]) => {
      try {
        const actor = await fromUuid(actorUuid);
        if (!actor) return;
        // Filter to AEs that still exist — drop any the GM hand-deleted
        // before End Battle (no-op deletes throw in Foundry V12).
        const existing = Array.from(ids).filter((id) => !!actor.effects?.get?.(id));
        if (!existing.length) return;
        await actor.deleteEmbeddedDocuments("ActiveEffect", existing);
      } catch (e) {
        warn(`stop: AE cleanup failed for ${actorUuid}`, e);
      }
    }));
    log(`Cleared ${liveGuards.length} active Guard entr${liveGuards.length === 1 ? "y" : "ies"} on stop (${deletesByActor.size} actor${deletesByActor.size === 1 ? "" : "s"})`);
  }
  if (superseded()) return;
  if (_instance.dCombat) _instance.dCombat.activeGuards = [];

  // Sweep every TRANSIENT AE on every actor — director-applied (Aura,
  // Barrier, Reinforce, ...), duration-bearing (Slow, Dazed, Buff, ...),
  // or opt-in buff/debuff-tagged. Passive AEs (equipment-derived, class
  // traits, no-duration unmarked) are preserved. AEs with the
  // `crossScene` or `directorPermanent` flag opt out of the sweep.
  // Skipped on the rewind path so the rewound state survives the
  // stop→reconstruct cycle.
  // Cast X: an unfinished Cast ends with the battle and gives its cost back.
  if (cleanupTokens) {
    try { await endAllCasts(_instance, { settleCostDelta: (await import("./skill-cost.js")).settleCostDelta }); }
    catch (e) { warn("stop: endAllCasts threw", e); }
  }
  if (cleanupTokens) {
    try {
      await sweepTransientAEsAtSceneEnd();
    } catch (e) { warn("stop: sweepTransientAEsAtSceneEnd threw", e); }
    try { await clearQuickSummonLocks(); }
    catch (e) { warn("stop: clearQuickSummonLocks threw", e); }
    // A retained persistent summon that fell this battle (Faithful Companion:
    // "they flee and rejoin you … with HP equal to their Crisis score") stands
    // back up now, so its sheet reads Crisis between fights instead of 0.
    try {
      const n = await sweepRetainedSummonsAtSceneEnd();
      if (n) log(`stop: restored ${n} retained summon(s) to Crisis HP`);
    } catch (e) { warn("stop: sweepRetainedSummonsAtSceneEnd threw", e); }
  }

  if (superseded()) return;
  try { await _instance.stop({ reason }); } catch (e) { warn("stop threw", e); }
  if (superseded()) return;

  // An Opportunity the battle opened and nobody picked yet (End Battle or a
  // rewind during the wheel): close it on every client — the owner's picker and
  // every spectator mirror — since no battle is left to resolve it. Called after
  // the instance stopped, so the waiting OPPORTUNITY_WINDOW cannot advance a
  // stopped FSM. Offers from outside battle (exploration checks) are untouched.
  try { globalThis.ONI?.OpportunitySystem?.withdrawBattleOffers?.({ reason: `battle stopped (${reason})` }); }
  catch (e) { warn("stop: withdrawing battle opportunities threw", e); }

  // Drop any free-action request that was granted but never drained. The queue
  // is a module singleton, so without this it OUTLIVES the battle: a round-end
  // grant (Late Actor) that the fight ended on top of would still be sitting
  // there when the next battle starts, and the next creature to reach a
  // free-action window would spend it. Measured 2026-08-15 — a fresh battle
  // opened with queue size 1 left over from the previous one.
  try {
    const { freeActionQueue } = await import("./free-action-queue.js");
    if (!freeActionQueue.isEmpty()) freeActionQueue.clear();
  } catch (e) { warn("stop: free-action queue clear threw", e); }
  // ...and the GRANTS registry, for the same reason. A grant whose frame was
  // never popped (Zarg's Dance, King Gorger's, 2026-10-23) outlived the battle;
  // DECLARE drops such orphans in play, but out of battle the skill harness
  // read it and refused every non-Dance skill of Zarg's ("this free action
  // allows only dance") — five false drifts in the regression check. A resume
  // or rewind re-hydrates the registry from the save (hydrateContinuationState).
  try {
    const { freeActions } = await import("./free-actions.js");
    freeActions.clearAll();
  } catch (e) { warn("stop: free-action registry clear threw", e); }

  try { TurnUI.despawnAll(); } catch {}
  try { TurnPicker.despawnAll(); } catch {}
  try { WeaponModePicker.despawnAll(); } catch {}
  try { AttributePairPicker.despawnAll(); } catch {}
  try { DieSwapPicker.despawnAll(); } catch {}
  try { BattlefieldActionCard.despawnAll(); } catch {}
  // ListPicker backs the weapon-mode / skill / item / Ultima / Objective menus.
  // It is torn down at STOPPED, but was missing from this scrub, so a picker
  // orphaned by a crash rather than a clean stop survived into the next boot.
  try { ListPicker.despawnAll(); } catch {}
  try { PassiveManager.despawn(); } catch {}
  // Surface registry — the despawnAll calls above remove DOM (the observer
  // unregisters each), but wipe the registry too so any explicitly-registered
  // overlay (banner / cut-in) doesn't linger as a stale entry.
  try { clearAllSurfaces(); } catch {}
  // Defensive standalone-menu cleanup. STOPPED.onEnter already calls
  // clearAllStandaloneMenus, but on the rewind path the FSM transition
  // may be mid-await (dispatchStandaloneTrigger blocked on a player's
  // pending pick) and the onEnter chain doesn't reach the menu cleanup
  // before this point. Running it here too is idempotent — the menu's
  // _instances map dedupes — and guarantees no stranded menu DOM across
  // rewind / End Battle.
  try { await clearAllStandaloneMenus(); } catch (e) { warn("stop: clearAllStandaloneMenus threw", e); }
  try { passiveCardQueue.clear(); } catch {}
  // Defensive player-HUD teardown, for the same reason as the menu cleanup above.
  // destroyDirectorHud normally runs from STOPPED.onEnter — but only a battle that
  // ENDS reaches STOPPED (BATTLE_ENDING → STOPPED → here). A stop() called
  // directly on a live battle (the sim harness aborting, a dev calling
  // api.stop(), any external teardown) skips those states entirely, and the HUD
  // was left stranded on every client with no way to dismiss it. Idempotent:
  // destroyLocally on an already-cleared key is a no-op and the unsetFlags swallow
  // their own errors, so the normal End-Battle path double-calling this is free.
  if (cleanupTokens) {
    try { await destroyDirectorHud(battleScene); }
    catch (e) { warn("stop: destroyDirectorHud threw", e); }
  }
  // The next two are TRUE-teardown cleanups (End Battle), NOT re-mount
  // cleanups (rewind / reload). The rewind path stops the live instance only
  // to reconstruct it a beat later via resumeFromSavedState — the conflict is
  // still going, so the BGM must keep playing and the round indicator must
  // stay. `cleanupTokens` is the real-end signal (true for End Battle, false
  // for rewind — same gate the transient-AE sweep above uses). Without this,
  // every rewind silenced the battle BGM (nothing restarts it on re-mount,
  // since the synced playlist is normally just left alone across F5).
  if (cleanupTokens) {
    // Clear the persistent start-of-round banner (fades out + broadcasts) so it
    // never lingers on screen after the battle ends.
    try { hideRoundBanner(); } catch {}
    // Stop the battle BGM the director started (mirrors legacy battle-end). The
    // payload's bgm name is passed as a fallback for the F5-mid-battle case.
    try { stopBattleBgm(_instance?.payload?.battleConfig?.bgm); } catch {}
  }

  // Broadcast MENU_CLOSE to every online non-primary client (players AND
  // secondary GMs) so any mirror overlays (action-card, Octopath, pickers)
  // tear down too. The per-state onExit/onAbort that normally sends these
  // doesn't run on End-Battle-mid-CONFIRM, so without this sweep those
  // overlays would linger forever on all non-primary clients.
  // Passing no `kind` matches all registered close handlers.
  try {
    const channel = getIntentChannel();
    const onlineNonPrimary = (game.users?.contents ?? []).filter((u) => u.active && u.id !== game.user?.id);
    if (onlineNonPrimary.length) {
      try {
        channel.broadcastMenuClose({
          targetUserIds: onlineNonPrimary.map((u) => u.id),
          reason: `director-stop:${reason}`,
        });
      } catch (e) { warn("stop: broadcastMenuClose sweep threw", e); }
    }
    const aborted = channel.abortBattleAwaits(`director-stop`);
    if (aborted) log(`stop: dropped ${aborted} wait(s) for player input`);
  } catch (e) { warn("stop: mirror MENU_CLOSE sweep threw", e); }

  // Remove tokens we spawned during runDirectorInit. Only tokens flagged
  // with fabula-ultima-companion.directorSpawned are touched — manually
  // placed tokens stay. Skipped on the rewind path (caller passes
  // `cleanupTokens: false`) since the snapshot's combatants reference
  // these tokens by UUID — sweeping them would force the reconstruct
  // step to drop every combatant.
  if (battleScene && cleanupTokens) {
    try {
      const n = await cleanupDirectorSpawnedTokens(battleScene);
      if (n) log(`Cleaned up ${n} director-spawned tokens`);
    } catch (e) {
      warn("cleanupDirectorSpawnedTokens threw", e);
    }
  }

  // Re-enable the legacy listeners we suppressed in start(). This restores
  // the legacy turn-ui-manager, reaction-manager, etc. to their normal
  // behavior for the next combat (legacy or director, doesn't matter — they
  // were no-ops while we were running anyway).
  try {
    const n = LegacySuppressor.restore();
    log(`Legacy listeners restored (${n} hooks)`);
  } catch (e) {
    warn("LegacySuppressor.restore threw", e);
  }
  if (superseded()) return;
  _instance = null;
  releaseHost();
  // Drop the ambient active-dCombat global (MP_SPENT_THIS_TURN reads it) — the
  // combat is over, so any later formula eval correctly sees 0 spent.
  try { if (globalThis.__fudActiveDCombat) globalThis.__fudActiveDCombat = null; } catch { /* sandbox */ }
  // Clear any persisted director-state flag — the combat is over, no
  // resume is possible. Defensive `clearAll` (not scoped to the battle
  // scene) so that any orphaned flag from an earlier crash is also
  // swept on next stop. BattleEnd Cleanup macro does the same as
  // defense-in-depth in case a stop() path is bypassed.
  // Skipped when called from the rewind orchestrator (it just rewrote
  // the flags to the rewound state and will mount a fresh director
  // from them).
  if (clearFlags) {
    clearAllDirectorStateFlags().catch((e) => warn("stop: clearAll flags failed", e));
  }
  // Notify UI surfaces that the director has stopped so they can refresh state.
  try { Hooks.callAll("fu-director-stopped", { reason }); } catch (e) { warn("fu-director-stopped hook threw", e); }
}

// Resume an in-progress combat from a persisted scene flag. Returns the
// new director instance, or null on failure.
//
// Bypasses PREP entirely — the tokens are already on the battle scene,
// the dCombat is rebuilt from the saved snapshot, and we transition
// straight to TURN_START. The picker re-prompts on the saved currentSide
// (we deliberately cleared currentCombatantId during reconstruction so
// the GM gets one re-pick — handy if the reload was triggered because
// they made a wrong declaration).
async function resumeFromSavedState({ scene, state, animateBanner = true }) {
  log(`Director resume: found saved state on scene "${scene.name}" (round ${state.dCombat?.round ?? "?"})`);

  // Refuse to clobber a live director (shouldn't happen at `ready`-time
  // since we just loaded, but guard anyway).
  if (_instance) {
    warn("resume: a director is already running — skipping");
    return null;
  }

  // Reconstruct dCombat from the saved snapshot. Token UUIDs are
  // re-resolved; missing combatants are dropped with a warning toast.
  const dCombat = await reconstructDirectorCombat(state, scene);
  // Mirror the reconstructed combat into the ambient active-dCombat global so
  // MP_SPENT_THIS_TURN (Bimagus) resolves after a reload-resume too. The
  // per-turn tally itself is not serialized (resets on reload — documented),
  // but new spends this session must read the live instance.
  if (dCombat) { try { globalThis.__fudActiveDCombat = dCombat; } catch { /* sandbox */ } }
  if (!dCombat) {
    warn("resume: reconstruction failed (no combatants survived)");
    await clearDirectorStateFlag(scene);
    return null;
  }

  // Suppress legacy hooks (same as fresh start path).
  try {
    const n = LegacySuppressor.suppress();
    log(`Legacy listeners suppressed for resume (${n} hooks)`);
  } catch (e) {
    warn("LegacySuppressor.suppress threw on resume", e);
  }

  // Activate + view the battle scene so the GM sees the right canvas.
  try {
    if (canvas?.scene?.id !== scene.id) {
      await scene.activate();
    }
    scene.view?.();
  } catch (e) {
    warn("resume: scene.activate/view threw", e);
  }

  // Build the director. No combat, no payload — we'll install dCombat
  // directly and skip START_COMBAT routing by going straight to TURN_START.
  const director = new BattleDirector({
    stateHandlers: STATE_HANDLERS,
    onNaturalStop: ({ reason }) => stop({ reason }),
  });
  director._setDirectorCombat(dCombat);
  // Make `ctx.payload` accessible for diagnostics (the snapshot has it).
  director.ctx.payload = state.payload ?? null;
  // Stash payload on the director itself too, mirroring the fresh-start path.
  director.payload = state.payload ?? null;

  const channel = attachDirector(director);
  director.intentChannel = channel;

  // Re-install the guard-HP watcher (PrepState.onEnter does this on the
  // fresh path; on resume we install it here since we bypass PREP).
  installGuardHpWatcher(director);
  // Same reasoning: re-install the applier-tied-AE reaper on resume.
  installApplierReaperWatcher(director);
  // Same reasoning: re-install side-wipe detection on resume.
  installSideWipeWatcher(director);
  // Rewind tool: same reasoning — re-install the item-deletion tracker
  // on the resume path so the rewind history's deletedItemsLog keeps
  // getting populated post-reload.
  installItemDeletionTracker(director);

  // Same reasoning: re-register the engine-mandatory transaction-settle reactors
  // (crisis etc.). A hard reload rebuilds the instance-settle module with an EMPTY
  // BUILTIN_REACTORS; the fresh-start path registers them in start() (above), but
  // resume bypasses start(). Without this the crisis reactor never fires after a
  // mid-combat reload, so creatures dropping below crisis_hp get no Crisis AE.
  clearBuiltinReactors();
  registerBuiltinReactor(crisisReactor);
  registerBuiltinReactor(defeatReactor);
  registerBuiltinReactor(derivedStatusReactor);
  // Geist's Blackest Night undying trigger — must survive resume too, or a
  // mid-boss-fight F5 silently disables the revive. See [[undying]].
  registerBuiltinReactor(blackestNightReactor);
  // Conflict event — same reasoning: without this a mid-conflict F5 silently
  // switches the scene's hazard off for the rest of the fight.
  registerBuiltinReactor(conflictEventReactor);
  // Battle Grade v2 tally: read-only, counts hits / damage / heals / Guard for
  // the Victory screen's grade. Last, so it sees the settled event.
  // Cast X: damage / blocking statuses / KO break a Cast (cast-x.js).
  registerBuiltinReactor(castReactor);
  registerBuiltinReactor(gradeTallyReactor);

  _instance = director;
  announceHost();

  // Notify UI surfaces (rewind button, combat-button-installer, etc.) that
  // the director is now running. Fired BEFORE the resume's blocking
  // transitionTo(...) below: if pendingAction is set, the transition awaits
  // the spawned Action Card's promise — gating the started event behind
  // the user's click would leave the rewind button hidden for the whole
  // duration of that card. Listeners are idempotent (just call refresh
  // functions reading isRunning()), so the later fire at the bottom of
  // resumeFromSavedState is a harmless safety re-tick.
  try { Hooks.callAll("fu-director-started", director); } catch (e) { warn("fu-director-started hook threw on resume (early)", e); }

  // History-push dedup lives in pushToHistory now — no per-resume flag
  // needed. Same-fingerprint entries (rewind to "Hina · Turn Start" →
  // TURN_START re-saves same) collapse to one in the rewind list.

  // Resume routing — stack-driven.
  //
  // Hydrate the runtime continuation state first (freeActions registry,
  // freeActionQueue, continuationStack, standalone* fields). All
  // routing decisions below read from those structures.
  //
  // Branch priority (first match wins):
  //   1. pendingAction set → CONFIRM (F5 mid-action-card; one-shot
  //      orthogonal to the stack — survives any combination of frames)
  //   2. round=0 → STANDALONE_REACTION_WINDOW for conflict_start
  //      (pre-combat phase; defensively clears a stale
  //      currentTurnResolved=true that would otherwise misroute to
  //      TURN_END and flip currentSide before anyone's turn)
  //   3. currentTurnResolved (and no in-flight stack) → TURN_END (turn
  //      committed pre-reload, just advance)
  //   4. Stack non-empty → top.resumeAt (suspended sub-flow:
  //      freeAction → FAW for teardown / drain; srwDetour → SRW for
  //      pop + re-dispatch loop; future interrupt frames likewise)
  //   5. Default → TURN_START (auto-picks the saved combatant)
  const facSummary = hydrateContinuationState(director, state);
  if (facSummary.restored) {
    log(`resume: continuation state restored — queue=${facSummary.queueSize}, stack=${facSummary.stackDepth ?? 0}, top="${facSummary.topReason ?? "(none)"}"`);
  }

  let resumeAt;
  let resumedFromCard = false;
  if (state.pendingAction?.actionResult) {
    try {
      director.ctx.actionResult = freezeActionResult(state.pendingAction.actionResult);
      // Restore the ctx subset Confirm.onEnter persisted. Each field is
      // copied individually rather than via Object.assign so an
      // unexpectedly-shaped ctx blob can't clobber unrelated ctx state.
      const savedCtx = state.pendingAction.ctx ?? {};
      if (savedCtx.passIndex != null) director.ctx.passIndex = savedCtx.passIndex;
      if (savedCtx.totalPasses != null) director.ctx.totalPasses = savedCtx.totalPasses;
      if (savedCtx.attackMode !== undefined) director.ctx.attackMode = savedCtx.attackMode;
      if (savedCtx.pendingPasses !== undefined) director.ctx.pendingPasses = savedCtx.pendingPasses;
      if (savedCtx.pickedTargetUuids !== undefined) director.ctx.pickedTargetUuids = savedCtx.pickedTargetUuids;
      if (savedCtx.currentWeapon !== undefined) director.ctx.currentWeapon = savedCtx.currentWeapon;
      if (savedCtx.hinderCheckConfig !== undefined) director.ctx.hinderCheckConfig = savedCtx.hinderCheckConfig;
      if (savedCtx.multiAttackKeepHr !== undefined) director.ctx.multiAttackKeepHr = savedCtx.multiAttackKeepHr;
      if (savedCtx.declaredCommand !== undefined) director.ctx.declaredCommand = savedCtx.declaredCommand;
      // turnSnapshot isn't persisted — re-derive from the saved
      // currentCombatant so handlers that read ctx.turnSnapshot stay
      // happy. Falls back to the actionResult.attacker as a last resort
      // (e.g. token UUID no longer resolves after a reload).
      if (dCombat.current) {
        try {
          director.ctx.turnSnapshot = snapshotDirectorCombatant(dCombat.current);
        } catch (e) {
          warn("resume: snapshotDirectorCombatant threw", e);
        }
      }
      if (!director.ctx.turnSnapshot) {
        director.ctx.turnSnapshot = director.ctx.actionResult.attacker ?? null;
      }
      // One-shot flag — Confirm.onEnter reads this to skip the
      // pendingAction save (the survival flag already holds the same
      // payload from the pre-reload Confirm save; re-saving would
      // duplicate the rewind history entry).
      director.ctx._resumedFromPendingAction = true;
      resumeAt = STATES.CONFIRM;
      resumedFromCard = true;
    } catch (e) {
      warn("resume: failed to restore pendingAction — falling back to TURN_START", e);
      resumeAt = STATES.TURN_START;
    }
  } else if ((dCombat.round ?? 0) === 0 && !dCombat.freeRound) {
    // (A Free Round is round 0 too, but a round is running: it falls through
    // to the turn routing below like any other round.)
    // "Battle Start" rewind / cold resume — conflict_start hasn't
    // completed yet. dCombat.start() leaves round=0 as the pre-combat
    // phase marker; ROUND_START.onEnter bumps to 1 only when entering
    // Round 1 for real. So any saved state with round=0 is, by
    // construction, pre-conflict_start.
    //
    // This branch fires BEFORE the currentTurnResolved-based routing to
    // catch a corrupted edge case: if currentTurnResolved persists as
    // true at round=0 (which is impossible in normal flow — RESOLVE
    // only runs during a turn, and turns only exist at round>0), the
    // old order would route to TURN_END → nextTurn() flips currentSide
    // → "Round 0 · Enemies Pick Next Turn" surfaces with no real turn
    // having taken place. Clearing the flag here + routing via SRW is
    // the authoritative repair.
    if (dCombat.currentTurnResolved) {
      warn("resume: corrupted state — currentTurnResolved=true at round=0; clearing + routing via conflict_start SRW");
      dCombat.currentTurnResolved = false;
    }
    // Re-enter the same handoff so conflict_start reactions (High
    // Speed pill, future Sentinel, etc.) re-fire — the standaloneFired
    // flag was cleared by the rewind pipeline so dispatchStandaloneTrigger
    // sees fresh candidates. For F5 mid-conflict_start the flag was
    // NOT cleared so only un-decided reactors re-spawn menus.
    director.ctx.standaloneTrigger = "conflict_start";
    director.ctx.standaloneAfter   = STATES.ROUND_START;
    director.ctx.standalonePayload = null;
    resumeAt = STATES.STANDALONE_REACTION_WINDOW;
  } else if (dCombat.currentTurnResolved && stackDepth(director.ctx) === 0) {
    // Normal turn fully resolved pre-reload AND no suspended sub-flows.
    // currentTurnResolved is only set when we're back at the top-level
    // turn (the gate in RESOLVE.onEnter skips the flip for free-action
    // pipelines), so we can route directly to TURN_END to advance.
    resumeAt = STATES.TURN_END;
  } else if (stackDepth(director.ctx) > 0) {
    // Suspended sub-flow — route to the top frame's resume state. The
    // handler at that state inspects the stack and pops as needed
    // (FAW pops `freeAction:*` for teardown; SRW pops `srwDetour:*`
    // and resumes its dispatch loop).
    const top = peekTop(director.ctx);
    resumeAt = top?.resumeAt ?? STATES.TURN_START;
    log(`resume: routing into ${resumeAt} per top frame "${top?.reason}"`);
  } else if (dCombat.pendingRoundWrap) {
    // Saved inside the round-end phase with the wrap still deferred: every
    // counter is 0, so a picker would have nobody to offer. ROUND_START
    // applies the wrap (round++, refill, firstSide) and carries on.
    resumeAt = STATES.ROUND_START;
    log(`resume: round ${dCombat.round} has a deferred wrap — routing into ROUND_START`);
  } else {
    resumeAt = STATES.TURN_START;
  }

  // Restore the persistent Round X banner + turn-action icons (client DOM,
  // wiped on F5; the resume path never re-enters ROUND_START which normally
  // draws them). On F5 (animateBanner=true) replay the full cinematic before
  // transitioning into the resumed state; on rewind snap straight to docked.
  try { await showRoundBannerForResume(director.dCombat, { animate: animateBanner }); }
  catch (e) { warn("resume: showRoundBannerForResume threw", e); }

  try {
    await director.transitionTo(resumeAt);
  } catch (e) {
    warn(`resume: transitionTo(${resumeAt}) threw`, e);
  }

  try { Hooks.callAll("fu-director-started", director); } catch (e) { warn("fu-director-started hook threw on resume", e); }
  return director;
}

// Public read of "is the director running on this client?" — used by the
// combat-button installer (no Foundry Combat doc means no createCombat hook
// to detect the running state).
function isRunning() {
  return !!_instance;
}

// Live director accessor for code paths with no `director` in scope — notably
// the effect-damage path (`applyToActor` via deal_damage) that needs to push
// onto the running instance's resource-ledger (`ctx._postResolveTriggers`).
// Returns the running director or null (out of combat → callers no-op).
function getActiveDirector() {
  return _instance;
}

function getSourceSceneId() {
  return _instance?.dCombat?.sourceSceneId ?? null;
}

function status() {
  if (!_instance) return { running: false };
  const dc = _instance.dCombat;
  return {
    running: true,
    state: _instance.state,
    combatId: _instance.combatId,
    // Director-owned authoritative state
    dCombat: dc ? {
      round: dc.round,
      firstSide: dc.firstSide,
      currentSide: dc.currentSide,
      currentCombatantId: dc.currentCombatantId,
      started: dc.started,
      ended: dc.ended,
      current: dc.current?.name ?? null,
      size: dc.size,
      sideCounts: {
        party: dc.combatants.filter((c) => c.side === "party").length,
        enemy: dc.combatants.filter((c) => c.side === "enemy").length,
      },
      eligible: {
        party: dc.eligibleOnSide("party").map((c) => c.name),
        enemy: dc.eligibleOnSide("enemy").map((c) => c.name),
      },
    } : null,
    // Foundry shadow (mostly for tracker UI / End button)
    foundryCombat: _instance.combat ? {
      round: _instance.combat.round,
      turn: _instance.combat.turn,
      combatant: _instance.combat.combatant?.name ?? null,
    } : null,
    hookCount: _instance.hooks.snapshot().length,
    timerCount: _instance.timers.snapshot().length,
  };
}

// ─── Rewind tool API ───────────────────────────────────────────────────
//
// Two entry points used by the rewind-button UI:
//   - `history()`     → slim metadata list (newest first) for the panel.
//   - `rewindTo(id)`  → reverse to a saved snapshot. Stops the live
//                       director, restores actors, mounts a fresh director.

// Return the metadata for each history entry on the running director's
// battle scene, newest first. Full snapshot data stays in the save-point documents — the
// panel only needs labels / description / timing to render. Returns []
// if no director is running or no history exists.
function history() {
  if (!game.user?.isGM) return [];
  if (!_instance) return [];
  const scene = _instance.dCombat?.scene;
  if (!scene) return [];
  const list = getHistory(scene);
  if (!list.length) return [];
  // Newest first — convert to slim metadata so the panel doesn't have
  // to walk through full actor snapshots on render. Ordinal is "1 = most
  // recent" for human-friendly display.
  return list.slice().reverse().map((entry, i) => ({
    id: entry.id,
    label: entry.label ?? "",
    description: entry.description ?? "",
    savedAt: entry.savedAt ?? 0,
    round: entry.dCombat?.round ?? 0,
    currentSide: entry.dCombat?.currentSide ?? null,
    currentTurnResolved: !!entry.dCombat?.currentTurnResolved,
    ordinal: i + 1,
    isLatest: i === 0,
  }));
}

// Rewind to a saved snapshot. Steps:
//   1. Validate GM + snapshot exists.
//   2. Stop the running director WITHOUT clearing flags (the orchestrator
//      writes the rewound state back into them).
//   3. Run rewindToHistorySnapshot — reconstructs dCombat, restores
//      actors, truncates history at the target, rewrites directorState.
//   4. Mount a fresh director via resumeFromSavedState (same path used
//      for reload survival).
//
// Returns `{ ok: true, snapshot }` on success or `{ ok: false, error }`.
// Failure does NOT auto-restart the prior director — the user can pick
// a different snapshot or manually restart combat.
async function rewindTo(snapshotId) {
  if (!game.user?.isGM) {
    ui.notifications?.warn("Battle Director rewind is GM-only.");
    return { ok: false, error: "GM only" };
  }
  if (!snapshotId) {
    return { ok: false, error: "missing snapshotId" };
  }

  // Look up FIRST so we fail fast without tearing down a running director.
  const found = findHistorySnapshot(snapshotId);
  if (!found) {
    ui.notifications?.warn("Rewind target not found in history.");
    return { ok: false, error: "snapshot not found" };
  }

  // Tear down the live director, keeping the flags AND the spawned
  // tokens intact. The rewound snapshot points at the same token UUIDs
  // we'd otherwise sweep here, so cleanupTokens:false is mandatory for
  // reconstruct to find them again.
  if (_instance) {
    try {
      await stop({ reason: "rewind", clearFlags: false, cleanupTokens: false });
    } catch (e) {
      warn("rewindTo: stop threw", e);
    }
  }

  // Apply the snapshot — reconstructs dCombat, restores actor state,
  // truncates history past the target, rewrites the directorState flag.
  const result = await rewindToHistorySnapshot(snapshotId);
  if (!result.ok) {
    ui.notifications?.error(`Rewind failed: ${result.error}`);
    return result;
  }

  // Mount a fresh director from the rewound state. The snapshot is a
  // superset of the directorState shape so resumeFromSavedState accepts
  // it as-is (it reads dCombat / sourceSceneId / payload from `state`,
  // ignoring the extra `actors` / `label` / `description` / `id`).
  //
  // History-push dedup (in persistence.pushToHistory) handles the
  // "rewinding to a snapshot duplicates itself" case via fingerprint
  // match against the latest existing entry — replaces the prior
  // suppressNextHistoryPush flag which was over-aggressive (it ate
  // any first-save-after-rewind, including legitimate ones like a
  // fresh "Hina · Turn Start" entry after rewinding to "Battle Start").
  const mountResult = await resumeFromSavedState({
    scene: result.scene,
    state: result.snapshot,
    // Rewind happens often during play/testing — snap the banner straight to
    // docked instead of replaying the full ~2.5s cinematic each time. (F5
    // resume keeps the full animation.)
    animateBanner: false,
  });
  if (!mountResult) {
    ui.notifications?.error("Rewind: director mount failed after restore.");
    return { ok: false, error: "mount failed" };
  }

  return { ok: true, snapshot: result.snapshot };
}

// Register persistent world settings used by the BD subsystems.
// Must run on "init" (before "ready") so get/set are available immediately.
Hooks.once("init", () => {
  game.settings.register("fabula-ultima-companion", "bdRewardSnapshot", {
    scope: "world", config: false, default: null, type: Object,
  });
  game.settings.register("fabula-ultima-companion", "bdPreBattleViewport", {
    scope: "world", config: false, default: null, type: Object,
  });
  game.settings.register("fabula-ultima-companion", "bdBattleSceneViewport", {
    scope: "world", config: false, default: null, type: Object,
  });
  // Battle-End follow-up registry state. bdActiveFollowups: { ruleId: bool }
  // (story gating); bdFollowupPity: { ruleId: int } (escalation counter).
  // See [[battle-followup]].
  game.settings.register("fabula-ultima-companion", "bdActiveFollowups", {
    scope: "world", config: false, default: {}, type: Object,
  });
  game.settings.register("fabula-ultima-companion", "bdFollowupPity", {
    scope: "world", config: false, default: {}, type: Object,
  });
  // Reward pool carried across an in-place follow-up chain so the final
  // Battle-End award includes the preceding battle(s). See [[battle-followup]].
  game.settings.register("fabula-ultima-companion", "bdCarriedRewards", {
    scope: "world", config: false, default: null, type: Object,
  });
  // Undying interception state: { pending: claim|null }. The claim bridges
  // the trigger (settle loop) to its pickup (BATTLE_ENDING), surviving an F5
  // in between. See [[undying]].
  game.settings.register("fabula-ultima-companion", "bdUndyingState", {
    scope: "world", config: false, default: {}, type: Object,
  });
  // Enemy Autopilot toggle (Director drives enemy turns via Action Patterns up
  // to the action card). Registered here so get/set are live before "ready".
  // See [[project_action_pattern_ai]].
  try { registerAutopilotSetting(); } catch (e) { warn("registerAutopilotSetting threw", e); }
  // Two-weapon damage % (house rule; 100 = off). See two-weapon-damage-setting.js.
  tryRegisterTwoWeaponDamageSetting();
  // Dev: playtest probe (off by default). See playtest-probe.js.
  tryRegisterPlaytestProbeSetting();
  // Summon Autopilot — the same treatment for SUMMONED creatures, on its own
  // switch so a GM who hand-drives monsters still gets self-driving summons.
  try { registerSummonAutopilotSetting(); } catch (e) { warn("registerSummonAutopilotSetting threw", e); }
  // Conflict Event panel: the GM's per-trip memory + the I key.
  try { registerConflictEventPanelSettings(); } catch (e) { warn("registerConflictEventPanelSettings threw", e); }
});

// Register the public API on ready. The `FUCompanion.api` root is set up by
// the rest of the module's boot sequence; we attach an `experimental`
// namespace under it so the director never shadows production APIs.
Hooks.once("ready", () => {
  // Who hosts the director, known on every client — installed first so start()
  // and the auto-resume below can ask. See director-host.js.
  try { installDirectorHost({ isHosting: () => !!_instance }); }
  catch (e) { warn("installDirectorHost threw", e); }
  try { installMainGMHosting(); }
  catch (e) { warn("installMainGMHosting threw", e); }
  // Playtest probe: inert until a test or the dev setting arms it. See playtest-probe.js.
  try { installPlaytestProbe({ getActiveDirector }); }
  catch (e) { warn("installPlaytestProbe threw", e); }
  // Pending choices: api.test.pending() / answer() — inert until called. See pending-choices.js.
  try { installPendingChoices(); }
  catch (e) { warn("installPendingChoices threw", e); }

  // Grappled rule #2: ending a Guard-cover when its guarder becomes Grappled.
  // Session-global, idempotent — install once here (path-independent of
  // fresh-start vs resume). See [[project_grappled_advanced_debuff]].
  installGrappledCoverWatcher();
  // Grappled hold: the held token moves into its grappler's space (host GM),
  // and the grip (chain / tentacle skin) is drawn between them (every client).
  try { installGrappleHold({ getActiveDirector }); } catch (e) { warn("installGrappleHold threw", e); }
  try { installGrappleGripFx(); } catch (e) { warn("installGrappleGripFx threw", e); }
  // Condition immunity/resistance for conditions applied INSIDE a battle by a
  // non-BD path (AEM UI, token-HUD, macros): IM blocks, RS reshapes into a
  // charge/turn-clamped BD condition so it expires. Only touches AEs whose
  // bearer has an explicit RS/IM affinity for that condition. Idempotent.
  // See [[project_condition_affinity]] / condition-adoption.js.
  installConditionAdoptionWatcher({ getActiveDirector });
  // Generic rider-AE linkage: an AE flagged `riderOf: "<parent>"` is removed
  // when its parent AE leaves the bearer (first consumer: Draconic Domination
  // riding Charmed). Session-global, idempotent. See [[reference_rider_ae_linkage]].
  installRiderAeLinkage();
  // Generic on-remove follow-up: an AE flagged `onRemoveApply: "<ref>"` applies
  // that template to its bearer when it leaves in battle (Crystal High →
  // Crystal Withdraw). Session-global, idempotent.
  installOnRemoveFollowup();
  // Battle-End follow-up subsystem: register the entrance-animation socket on
  // every client, and register the ⭐ Wandering Flame ambush rule (GM evaluates
  // it). Idempotent. See [[battle-followup]].
  try { initWanderingFlameEntrance(); } catch (e) { warn("initWanderingFlameEntrance threw", e); }
  try { registerWanderingFlameAmbush(); } catch (e) { warn("registerWanderingFlameAmbush threw", e); }
  // Undying interception (Geist's Zero Power: The Blackest Night). The
  // builtin reactor is registered per-battle in start()/resume(); this
  // registers the BATTLE_ENDING rule + the cinematic's socket on every
  // client. See [[undying]].
  try { registerBlackestNight(); } catch (e) { warn("registerBlackestNight threw", e); }
  try { initBlackestNightCinematic(); } catch (e) { warn("initBlackestNightCinematic threw", e); }
  // Equipment Orbment system — dynamic import so it needs no module.json esmodules
  // entry (a hard reload picks it up; no Setup relaunch). Self-contained under
  // scripts/orbment/. See [[project_equipment_orbment]].
  import("../orbment/orbment-bootstrap.js")
    .then((m) => m.initOrbment())
    .catch((e) => warn("initOrbment failed to load", e));
  // Crafting System (Blueprints): Crafter NPCs, crafting-table Regions, the
  // GM Blueprint Editor and Camp Forge → Craft. Self-contained under
  // scripts/crafting-system/. See [[project_crafting_system]].
  import("../crafting-system/crafting-bootstrap.js")
    .then((m) => m.initCrafting())
    .catch((e) => warn("initCrafting failed to load", e));
  // Inner Wellspring (Invoker heroic): camp picker + first-pick window + the
  // rest-time self-AE. Self-contained under scripts/inner-wellspring/.
  import("../inner-wellspring/inner-wellspring-bootstrap.js")
    .then((m) => m.initInnerWellspring())
    .catch((e) => warn("initInnerWellspring failed to load", e));
  // Stubborn Scion (Quirk): the camp button for "Here is the information you
  // previously requested". Self-contained under scripts/stubborn-scion/.
  import("../stubborn-scion/stubborn-scion-bootstrap.js")
    .then((m) => m.initStubbornScion())
    .catch((e) => warn("initStubbornScion failed to load", e));
  const root = (globalThis.FUCompanion = globalThis.FUCompanion ?? {});
  const api = (root.api = root.api ?? {});
  // Anim Studio preview surface — the Preview Bench (classic script) calls these
  // to run a skill/scratch animation through the real BD core without combat.
  const studio = (api.animStudio = api.animStudio ?? {});
  studio.preview = previewAnimation;
  studio.resolveSpec = resolveAnimationSpec;
  // Chain rehearsal: a forged strike plan revealed on the script's oni.hit()
  // cues, as in battle. chainSpecOf reads an item's `chain N` keyword
  // ({ count, mode, beatMs } or null) — also used by the anim-studio CLI's push.
  studio.previewChain = previewChainAnimation;
  studio.chainSpecOf = async (itemUuid) => {
    try {
      const item = await fromUuid(itemUuid);
      let spec = parseChainKeyword(item?.system?.props?.action_keywords ?? "");
      // A `chain {FORMULA}` count is evaluated against the owning actor as it stands now.
      if (spec && spec.formula != null) {
        const sf = await import("./skill-formulas.js"); const cs = await import("./chain-strikes.js");
        spec = cs.resolveChainCount(spec, sf.evaluateFormula(spec.formula, sf.buildSkillResolver({ actor: item?.parent ?? null, payload: {}, skill: item }), 0));
      }
      return spec ? { ...spec, beatMs: fallbackBeatMs(spec.count) } : null;
    } catch { return null; }
  };
  // Damage-number preview — fires the REAL production feedback (number + impact
  // + sound) on a token so the bench can show how a hit "feels" landing at the
  // animation's impact moment. Same path applyDamageToTarget drives in battle;
  // does NOT touch HP/MP (cosmetic only).
  studio.previewDamageVfx = (payload) => { try { playResourceLossVfx(payload); } catch (e) { warn("previewDamageVfx threw", e); } };
  // The miss twin of the above — the same word RESOLVE floats on a dodged
  // attack, so the bench can rehearse a miss ending with the real feedback.
  studio.previewMissVfx = (payload) => { try { playMissVfx(payload); } catch (e) { warn("previewMissVfx threw", e); } };
  const exp = (api.experimental = api.experimental ?? {});
  // Automated playtest harness (GM-only, dev). Runs a real hands-free battle and
  // reports how it went — see sim/sim-run.js. `sim.abort()` is the panic valve if
  // a run ever wedges. Phase 0: console-driven, one fight at a time.
  // `testSkill` FORCES a chosen combatant to cast a chosen skill in a live hands-free
  // battle (with optional forced dice) — the skill-under-test tool. `run({ scripts })`
  // is the general form. See sim/scripted-action.js + sim/sim-run.js.
  // `attach` / `detach`: a WATCHED run — the sim's decisions on a real battle that
  // plays every show (sim/sim-attach.js). Call attach() on the host GM's page.
  // `seat` / `unseat` / `seats`: the sim's decisions for CHOSEN characters only, in
  // real play (sim/seat-autopilot.js) — e.g. seat(["Zarg", "Keren"]) so their
  // prompts stop parking a playtest on the GM desk. attach({ only: [...] }) is the
  // same thing.
  exp.sim = { run: simRun, testSkill: simTestSkill, abort: simAbort, attach: simAttach, detach: simDetach, mode: SimMode, journal: () => SimJournal.entries(),
    seat: seatSeat, unseat: seatUnseat, seats: listSeats };
  exp.battleDirector = {
    start,
    stop,
    status,
    isRunning,
    // Which GM client drives the FSM: { hostUserId, hostName, amHost, claiming }.
    host: hostInfo,
    getActiveDirector,
    // Before a save is loaded (save-core.js): the battle it would run over, its
    // end, and forgetting what is stored of it. See battle-discard.js.
    discard: { current: battleDiscard.current, live: battleDiscard.live, liveAnywhere: battleDiscard.liveAnywhere, end: battleDiscard.end, forget: battleDiscard.forget },
    getSourceSceneId,
    // Play a token's defeat outside a battle (auto-defeat.js); the caller removes it.
    playDefeat: playDefeatOutsideBattle,
    // Rewind tool (GM-only). See [[director-rewind-tool-plan]].
    history,
    rewindTo,
    // Director-owned battle init pipeline (replaces the legacy Manager flow
    // when battleSystem === "director"). Called by the new "Director Manager"
    // macro after the user confirms the Battle Prompt.
    runDirectorInit,
    // Battle-End follow-up control (GM-only story gating). Flip an event on for
    // a story segment and off after. e.g.
    //   followups.setActive("wandering-flame-ambush", true)
    // See [[battle-followup]].
    followups: {
      setActive: (id, on) => setFollowupActive(id, on),
      isActive:  (id) => isFollowupActive(id),
      listActive: () => listActiveFollowups(),
      listRules: () => listFollowupRules().map((r) => ({
        id: r.id, label: r.label ?? "", priority: r.priority ?? 0,
      })),
      pity: (id) => getFollowupPity(id),
    },
    // Undying interception (boss revives — Geist's Blackest Night). GM
    // inspection + recovery: a stale pending claim would hijack the NEXT
    // battle's end, so clearPending() is the escape hatch. See [[undying]].
    undying: {
      pending: () => getPendingClaim(),
      clearPending: () => clearPendingClaim(),
      listRules: () => listUndyingRules().map((r) => ({ id: r.id, label: r.label ?? "" })),
      triggers: () => _instance?.ctx?._undyingTriggers ?? 0,
      // Dev: lean test battles revive inline (no cinematic) — flip this on to
      // preview the full fake-out from the Test Battle tool.
      forceCinematic: (on) => setForceCinematic(on),
      isForceCinematic: () => isForceCinematic(),
    },
    // Manual recovery — removes any tokens still flagged as director-spawned
    // on the given scene (or canvas.scene by default). Normally fires
    // automatically via stop(); exposed in case the auto-cleanup is bypassed.
    cleanupDirectorSpawnedTokens: (scene) => cleanupDirectorSpawnedTokens(scene ?? canvas?.scene),
    // Diagnostic access to the suppressor — call .snapshot() to see what's
    // currently neutralized; .isActive() returns true while a director is
    // running. Should not need manual suppress/restore in normal use.
    legacySuppressor: LegacySuppressor,
    // Player-driven input scaffolding. The IntentChannel singleton is
    // installed on every client at `ready` (below). See
    // [[director-player-driven-input]] for the migration plan.
    intentChannel: {
      get: () => getIntentChannel(),
      // GM → player ping. Resolves with { rtt, fromUserId, payload } or
      // rejects on timeout. Used to validate the socket round-trip
      // before wiring real surfaces.
      ping: (targetUserIdOrName, payload = null, opts = {}) => {
        const ch = getIntentChannel();
        const user = game.users?.get(targetUserIdOrName)
          ?? game.users?.find?.((u) => u.name === targetUserIdOrName);
        if (!user) throw new Error(`pingPlayer: user not found "${targetUserIdOrName}"`);
        return ch.ping(user.id, payload, opts);
      },
      // List online non-GM users (handy for picking a target in the
      // bridge test runner without having to know UUIDs).
      onlinePlayers: () => {
        return (game.users?.contents ?? [])
          .filter((u) => u.active && !u.isGM)
          .map((u) => ({ id: u.id, name: u.name }));
      },
    },
    // Free-action grant registry — singleton, accessed by:
    //   - skill-effects' open_action_menu free_mode (writer)
    //   - composeAction (reader; filters Octopath; injects checkBonus on
    //     pick; clears grant after action commits)
    // See [[free-actions]] for the grant shape + lifecycle.
    freeActions: (() => {
      try {
        // Dynamic import — keeps the boot graph linear (no circular import
        // through state-handlers). Module is self-contained; one-time load.
        return require?.("./free-actions.js")?.freeActions ?? null;
      } catch { return null; }
    })(),
    // UI surface registry — a queryable model of which director UI components
    // are on screen on THIS client. `list()` returns every tracked surface +
    // animation; `has(kind)` / `count(kind)` are quick checks. Subscribe to the
    // `fu-director-surface-change` hook for push updates. See director-surfaces.js.
    // Who can answer right now (GM-side). The opportunity system is a classic
    // script, so it reaches this through the API. See player-presence.js.
    presence: { of: presenceOf, isReady: presenceIsReady, isGone: presenceIsGone, list: presenceList, trackWait, waits: listWaits, GRACE_MS },
    surfaces: {
      list: (filter) => getActiveSurfaces(filter),
      has: (kind) => hasSurface(kind),
      count: (kind) => countSurfaces(kind),
      clear: () => clearAllSurfaces(),
    },
    // Floating damage numbers (DOM screen-space subsystem). `emit` is the
    // GM-side entry — renders locally + broadcasts to all clients — and is the
    // drop-in replacement for the Sequencer scrollingText VFX (wired in Phase 1).
    // `renderLocal` renders on THIS client only (no broadcast) — used by the
    // audition tool. See damage-numbers/director-damage-numbers.js.
    damageNumbers: {
      emit: (payload) => emitDamageNumber(payload),
      renderLocal: (payload) => renderDamageNumberLocal(payload),
    },
    // Token hurt reaction (pseudo-animated flinch). `emit` = GM local + broadcast;
    // `renderLocal` = this client only. See damage-numbers/director-hurt-reaction.js.
    hurtReaction: {
      emit: (payload) => emitHurtReaction(payload),
      renderLocal: (payload) => playHurtReactionLocal(payload),
    },
    // Battler poses (per-state sprite art: hurt, KO, crisis, guard, attack,
    // cast). `play` = GM local + broadcast of a one-shot ({ tokenUuid, pose });
    // `playLocal` = this client only; `describe` = what a token shows and why.
    // See battler-pose.js.
    battlerPose: {
      play: (payload) => emitBattlerPose(payload),
      playLocal: (payload) => playBattlerPoseLocal(payload),
      describe: (tokenOrUuid) => describeBattlerPose(tokenOrUuid),
    },
    // Transient NPC HP bar. `emit` = production path (hostile + studied gates,
    // raw HP facts → fractions); `emitUnchecked` = gate-free fractions payload
    // (broadcasts — dev/preview); `renderLocal` = this client only. See
    // damage-numbers/director-hp-bar.js.
    npcHpBar: {
      emit: (payload) => emitNpcHpBar(payload),
      emitUnchecked: (payload) => emitNpcHpBarUnchecked(payload),
      renderLocal: (payload) => renderNpcHpBarLocal(payload),
    },
    // Play the turn banner on THIS client only (dev preview; same payload as
    // the live cue: { name, side, round, activation, art, focus }).
    previewTurnBanner: (opts) => previewTurnBanner(opts),
    // Re-broadcast the turn-action tracker from the live dCombat. Used by the
    // icon focal-point tuner to reflect a saved focus immediately mid-battle.
    refreshTurnActions: () => {
      const dc = _instance?.dCombat;
      if (dc) { try { bannerRefreshTurnActions(dc); } catch (e) { warn("refreshTurnActions API threw", e); } }
    },
    // ── Live roster (GM-only, dev) ───────────────────────────────────────
    // Add / remove / list combatants on a running battle without restarting.
    // Used by the Test Battle dev tool to switch the player/enemy or drop in
    // extra allies/enemies mid-fight. Spawned tokens carry the directorSpawned
    // flag, so the normal end-of-battle sweep removes them.
    listCombatants: () => {
      const dc = _instance?.dCombat;
      if (!dc?.started || dc.ended) return [];
      return (dc.combatants ?? []).map((c) => ({
        id: c.id, name: c.name, side: c.side, tokenUuid: c.tokenUuid,
        actorUuid: c.actorUuid, defeated: !!c.isDefeatedLive?.(),
        isCurrent: c.id === dc.currentCombatantId,
        hasToken: !!dc.scene?.tokens?.get(c.tokenId),
      }));
    },
    // Remove ghost combatants (token deleted out from under them). Returns the
    // count removed. Auto-runs on deleteToken too (see hook below).
    pruneGhostCombatants: () => {
      const dc = _instance?.dCombat;
      if (!dc?.started || dc.ended) return { ok: false, error: "no active battle" };
      const n = dc.pruneStaleCombatants();
      if (n) {
        try { bannerRefreshTurnActions(dc); } catch (_e) {}
        try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "prune" }); } catch (_e) {}
        saveDirectorState(_instance, { skipHistory: true }).catch((e) => warn("prune: saveDirectorState failed", e));
      }
      return { ok: true, removed: n };
    },
    addCombatant: async ({ actorUuid, side } = {}) => {
      if (!game.user?.isGM) return { ok: false, error: "GM only" };
      const d = _instance, dc = d?.dCombat;
      if (!dc?.started || dc.ended) return { ok: false, error: "no active battle" };
      const actor = actorUuid ? await fromUuid(actorUuid) : null;
      if (!actor || actor.documentName !== "Actor") return { ok: false, error: "actor not found" };
      const sd = side === "enemy" ? "enemy" : "party";
      const disposition = sd === "enemy" ? -1 : 1;
      try {
        const [tokenDoc] = await spawnLiveDirectorTokens({ scene: dc.scene, actorUuids: [actor.uuid], disposition });
        if (!tokenDoc) return { ok: false, error: "token spawn failed" };
        // Use the TOKEN's own actor, not the base world actor we resolved
        // above. Enemy tokens spawn UNLINKED (director-init: actorLink=false),
        // so their live state lives in the token delta (synthetic actor). The
        // base world actor is shared across every unlinked copy. Keying the
        // combatant off the base actor makes the rewind snapshot/restore mutate
        // that shared actor — corrupting every token derived from it. This
        // mirrors buildDirectorCombat, which omits actorDoc so the constructor
        // defaults to tokenDoc.actor. For linked PCs tokenDoc.actor === actor.
        const c = dc.addCombatant({ tokenDoc, actorDoc: tokenDoc.actor ?? actor, side: sd, disposition });
        try { bannerRefreshTurnActions(dc); } catch (_e) {}
        try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "add", combatantId: c.id }); } catch (_e) {}
        // Persist the roster change to the reload-survival flag immediately so the
        // new combatant isn't lost on F5 before the next FSM checkpoint save.
        // skipHistory: a mid-turn roster edit shouldn't push a rewind entry.
        saveDirectorState(d, { skipHistory: true }).catch((e) => warn("addCombatant: saveDirectorState failed", e));
        log(`live addCombatant: ${c.name} (${sd})`);
        return { ok: true, combatantId: c.id, tokenUuid: c.tokenUuid, name: c.name };
      } catch (e) {
        warn("addCombatant threw", e);
        return { ok: false, error: String(e?.message ?? e) };
      }
    },
    removeCombatant: async ({ combatantId, tokenUuid } = {}) => {
      if (!game.user?.isGM) return { ok: false, error: "GM only" };
      const d = _instance, dc = d?.dCombat;
      if (!dc?.started || dc.ended) return { ok: false, error: "no active battle" };
      const c = combatantId
        ? dc.findById(combatantId)
        : (dc.combatants ?? []).find((x) => x.tokenUuid === tokenUuid);
      if (!c) return { ok: false, error: "combatant not found" };
      try {
        const removed = dc.removeCombatantById(c.id);
        const td = removed?.tokenDoc;
        // The director keeps its own roster, so a removal never fires Foundry's
        // deleteCombatant (the reaper's removal hook). Reap applier-tied AEs here,
        // BEFORE the token goes, while its actor uuid still resolves.
        await reapRemovedApplier(c, td);
        if (td?.id && td.parent) {
          try { await td.parent.deleteEmbeddedDocuments("Token", [td.id]); } catch (e) { warn("removeCombatant: token delete threw", e); }
        }
        try { bannerRefreshTurnActions(dc); } catch (_e) {}
        try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "remove", combatantId: c.id }); } catch (_e) {}
        // A removal (leave_combat / destroy_summon / banish / defeat-removal) can
        // empty a side with no HP event to trip the wipe watcher — re-check here so
        // "last enemy fled" / "last enemy shattered" ends the battle (gap B).
        try { checkSideWipe(d); } catch (e) { warn("removeCombatant: checkSideWipe threw", e); }
        saveDirectorState(d, { skipHistory: true }).catch((e) => warn("removeCombatant: saveDirectorState failed", e));
        log(`live removeCombatant: ${c.name}`);
        return { ok: true, removedId: c.id, name: c.name };
      } catch (e) {
        warn("removeCombatant threw", e);
        return { ok: false, error: String(e?.message ?? e) };
      }
    },
    // ── Dev state controls (GM-only) ─────────────────────────────────────
    // Manual FSM nudges for testing — drive the battle forward without playing
    // out every turn. All operate on the live director instance; no-op (with a
    // reason) when no battle is running. Used by the Battle State dev tool.
    //
    // A compact read of the current state for a tool's status line.
    stateInfo: () => {
      const d = _instance, dc = d?.dCombat;
      if (!dc || !dc.started || dc.ended) return { running: false };
      return {
        running: true,
        round: dc.round ?? 0,
        currentSide: dc.currentSide === "enemy" ? "Enemies" : "Party",
        current: dc.current?.name ?? null,
        fsmState: d.state ?? null,
        combatants: (dc.combatants ?? []).map((c) => ({
          name: c.name, side: c.side, turnsRemaining: c.turnsRemaining,
          turnsPerRound: c.turnsPerRound, defeated: !!c.isDefeatedLive?.(),
        })),
      };
    },
    // Both force TURN_END without the dispatch lock (transitionTo). While
    // TURN_START is still inside onEnter — a side choosing who acts, holding
    // the lock — that ran alongside the open picker: the side flipped under
    // it, then the pick sent an old-side unit on, so the order ran one side
    // off. Refused there: pick first, then skip.
    // Skip the current turn — route straight through TURN_END (which advances
    // the turn / flips side, wrapping the round only if all turns are spent).
    forceNextTurn: async () => {
      if (!game.user?.isGM) return { ok: false, error: "GM only" };
      const d = _instance;
      if (!d?.dCombat?.started || d.dCombat.ended) return { ok: false, error: "no active battle" };
      const busy = forceSkipRefusal(d.state, { entryInFlight: (d._entriesInFlight ?? 0) > 0 });
      if (busy) return { ok: false, error: busy };
      try { await d.transitionTo(STATES.TURN_END); return { ok: true, round: d.dCombat.round }; }
      catch (e) { warn("forceNextTurn threw", e); return { ok: false, error: String(e?.message ?? e) }; }
    },
    // End the current round + advance to the next: zero everyone's remaining
    // turns so TURN_END's nextTurn() wraps the round (round++ → ROUND_START
    // banner → next-turn picker).
    forceNextRound: async () => {
      if (!game.user?.isGM) return { ok: false, error: "GM only" };
      const d = _instance;
      if (!d?.dCombat?.started || d.dCombat.ended) return { ok: false, error: "no active battle" };
      const busy = forceSkipRefusal(d.state, { entryInFlight: (d._entriesInFlight ?? 0) > 0 });
      if (busy) return { ok: false, error: busy };
      for (const c of d.dCombat.combatants) c.turnsRemaining = 0;
      try { await d.transitionTo(STATES.TURN_END); return { ok: true, round: d.dCombat.round }; }
      catch (e) { warn("forceNextRound threw", e); return { ok: false, error: String(e?.message ?? e) }; }
    },
    // Refill every un-defeated combatant's turns for the CURRENT round (re-run
    // a round without advancing). Updates the turn-action HUD.
    refillRoundTurns: () => {
      if (!game.user?.isGM) return { ok: false, error: "GM only" };
      const d = _instance;
      if (!d?.dCombat?.started || d.dCombat.ended) return { ok: false, error: "no active battle" };
      for (const c of d.dCombat.combatants) c.turnsRemaining = c.isDefeatedLive?.() ? 0 : c.turnsPerRound;
      try { bannerRefreshTurnActions(d.dCombat); } catch (e) { warn("refillRoundTurns refresh threw", e); }
      return { ok: true };
    },
    // ── Animation control ────────────────────────────────────────────────
    // Abort the currently playing animation so the FSM advances to RESOLVE
    // immediately. Safe to call when no animation is playing — dispatches
    // SKIP_ANIMATION which the table drops if the FSM is past ANIMATION.
    skipAnimation: () => {
      const d = _instance;
      if (!d) return { ok: false, error: "no battle running" };
      d.skipAnimation();
      return { ok: true };
    },
    // Returns { playing: true } while the ANIMATION state is gating.
    isAnimationPlaying: () => ({ playing: !!_instance?.isAnimationPlaying }),

    // Expose constructor + handlers for advanced debugging
    _BattleDirector: BattleDirector,
    _STATE_HANDLERS: STATE_HANDLERS,
    // Debug: compute the live eligible-enemy list for the current (or first
    // party) combatant, exposing why an enemy might be filtered out.
    _debugEligible: () => {
      const dc = _instance?.dCombat;
      if (!dc?.started || dc.ended) return { err: "no battle" };
      const cur = dc.current ?? dc.combatants.find((c) => c.side === "party") ?? null;
      if (!cur) return { err: "no attacker" };
      let snap = null;
      try { snap = snapshotDirectorCombatant(cur); } catch (e) { return { err: "snap threw: " + (e?.message ?? e) }; }
      let enemies = [];
      try { enemies = snapshotEligibleTargetsFromDCombat(dc, snap, { category: "enemy" }); } catch (e) { return { err: "eligible threw: " + (e?.message ?? e), attackerDisp: snap?.disposition }; }
      return {
        attacker: { name: snap?.name, disposition: snap?.disposition, combatantId: snap?.combatantId },
        currentSet: !!dc.current,
        combatants: dc.combatants.map((c) => ({ name: c.name, side: c.side, disp: c.disposition, hasActor: !!c.actorDoc, hasToken: !!c.tokenDoc })),
        enemyCount: enemies.length,
        enemyNames: enemies.map((e) => e.name),
      };
    },
  };

  // Wire battleEndManager on the module's top-level API so the sword-button in
  // combat-button-installer.js picks it up without falling back to the legacy macro.
  //
  // The prompt is shown HERE, outside the FSM, so gameplay is completely unaffected
  // until the GM confirms. Cancel → zero side effects, battle continues. Confirm →
  // store promptResult on ctx, set endOfCombat, enqueue ABORT; the FSM routes
  // ABORTED → BATTLE_ENDING where the sequence picks up the pre-filled result and
  // skips its own prompt step.
  const _mod = game.modules.get("fabula-ultima-companion");
  if (_mod) {
    _mod.api = _mod.api ?? {};
    _mod.api.battleEndManager = async () => {
      const d = _instance;
      if (d?.state === STATES.BATTLE_ENDING) {
        return { ok: false, error: "Battle end already in progress" };
      }
      if (!d?.dCombat?.started || d.state === STATES.STOPPED || d._stopped) {
        return { ok: false, error: "No active BD battle" };
      }
      if (d.dCombat.ended) {
        // A side is already wiped (checkSideWipe latched) but the FSM has not
        // reached BATTLE_ENDING: it is parked on someone's input (a player's
        // action menu, a reaction prompt). Answering "No active BD battle" left
        // the GM with no way out. Release the blocking UIs and route; the
        // BATTLE_ENDING sequence shows its own prompt (no pre-filled result).
        // If the FSM is already on its way (endOfCombat set by routeEndedCombat
        // or TURN_END), stay out: an ABORT landing in BATTLE_ENDING hard-stops
        // it and would skip the victory/defeat rows.
        if (d.ctx.endOfCombat || d.state === STATES.ABORTED) {
          return { ok: false, error: "Battle end already in progress" };
        }
        d.ctx.endOfCombat = true;
        TurnPicker.despawn({ director: d });
        d.ctx._composeCancelToken?.cancel?.("battle-end");
        d._signalBattleEnd();
        d.enqueue({ type: INTENTS.ABORT });
        return { ok: true, routed: true };
      }
      if (d.ctx.battleEndPromptOpen) {
        return { ok: false, error: "Battle end prompt already open" };
      }

      // Build the minimal endCtx the prompt needs from current live director state.
      const dc = d.dCombat;
      const combatants = dc?.combatants ?? [];
      const enemies = combatants.filter(c => c.side === "enemy");
      const party  = combatants.filter(c => c.side === "party");
      const detectedOutcome = inferOutcomeFromCombatants(combatants);

      const _bdSnap = (() => {
        try { return game.settings.get("fabula-ultima-companion", "bdRewardSnapshot") ?? {}; }
        catch { return {}; }
      })();

      const promptEndCtx = {
        outcome:      detectedOutcome,
        sourceSceneId: dc?.sourceSceneId ?? null,
        // Party's own characters only — no guest, no summon (see isRewardRecipient).
        partyActorIds: [...new Set(party.filter(isRewardRecipient).map(c => c.actorDoc?.id).filter(Boolean))],
        defaultRewards: {
          expByActorId:   _bdSnap.expByActorId   ?? {},
          zenitByActorId: _bdSnap.zenitByActorId ?? {},
        },
        // The battle's own return point (an event's Start Battle "Return to"):
        // without it this prompt defaulted to the source scene, and the
        // transition then skipped moving the party (its scene no longer matched).
        returnTo: (() => { try { return resolveReturnTo(d.ctx?.payload ?? d.payload); } catch { return null; } })(),
      };

      // Show the prompt — FSM keeps running normally while GM decides.
      d.ctx.battleEndPromptOpen = true;
      let promptResult;
      try {
        promptResult = await showBattleEndPrompt(promptEndCtx);
      } finally {
        d.ctx.battleEndPromptOpen = false;
      }

      if (!promptResult?.ok) {
        return { ok: false, cancelled: true };
      }

      // GM confirmed — now commit: actively interrupt all blocking UIs so
      // the FSM dispatch lock is freed before ABORT is processed.
      d.ctx.battleEndPromptResult = promptResult;
      d.ctx.endOfCombat = true;
      TurnPicker.despawn({ director: d });               // unblocks TURN_START (resolves show() promise → null)
      d.ctx._composeCancelToken?.cancel?.("battle-end"); // unblocks DECLARE (compose → { cancelled: true })
      d._signalBattleEnd();                              // unblocks SRW (resolves all dispatchReactionMenu closed promises)
      d.enqueue({ type: INTENTS.ABORT });
      return { ok: true };
    };
  }

  // Auto-prune ghost combatants: if a token is deleted while a director battle
  // is live, drop its combatant so it never lingers as a target with no token
  // on the canvas. Self-skips during the api.removeCombatant path (combatant
  // already gone) and at battle end (dCombat ended).
  Hooks.on("deleteToken", (tokenDoc) => {
    try {
      const dc = _instance?.dCombat;
      if (!dc?.started || dc.ended) return;
      if (tokenDoc?.parent?.id !== dc.scene?.id) return;
      const c = dc.combatants.find((x) => x.tokenId === tokenDoc.id);
      if (!c) return;
      dc.removeCombatantById(c.id);
      if (game.user?.isGM) reapRemovedApplier(c, tokenDoc).catch((e) => warn("deleteToken: applier reap threw", e));
      try { bannerRefreshTurnActions(dc); } catch (_e) {}
      try { Hooks.callAll("fu-director-roster-changed", { dCombat: dc, change: "token-deleted", combatantId: c.id }); } catch (_e) {}
      log(`deleteToken: pruned ghost combatant ${c.name}`);
    } catch (e) { warn("deleteToken prune threw", e); }
  });

  // Equip lifecycle → gear `_skill` reactions. When a gear shell's `isEquipped`
  // flips during a live battle, dispatch creature_equips_item / creature_unequips_item
  // to the wearer so a gear `_skill` can arm / clean up its own state declaratively
  // (Apple o' Archer: arm the ranged-taunt aura on equip, remove it on unequip).
  // Force-only (no menu). GM-only + in-combat — out of combat, battle-start arming +
  // the taunt reader's source-equipped safety-net cover it. The unequip trigger
  // reaches the just-removed item's `_skill` via the containerReactionInPlay bypass
  // (payload.unequippedItemUuid), since isEquipped is already false by now.
  Hooks.on("updateItem", async (item, changes) => {
    try {
      if (!game.user?.isGM) return;
      const eqChange = changes?.system?.props?.isEquipped;
      if (eqChange === undefined) return;
      const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
      if (!GEAR.has(String(item.system?.props?.item_type ?? "").toLowerCase())) return;
      const actor = item.parent;
      if (!actor || actor.documentName !== "Actor") return;
      const director = _instance;
      const dc = director?.dCombat;
      if (!dc?.started || dc.ended) return; // in-combat only
      const isCombatant = (dc.combatants ?? []).some(
        (c) => c?.actorDoc?.uuid === actor.uuid || c?.actorUuid === actor.uuid,
      );
      if (!isCombatant) return;
      const token = canvas?.tokens?.placeables?.find((t) => t.actor?.uuid === actor.uuid) ?? null;
      if (!token) return;
      const trigger = eqChange ? "creature_equips_item" : "creature_unequips_item";
      const { dispatchReactionMenu } = await import(hotUrl("./standalone-reactions.js"));
      await dispatchReactionMenu({
        director, reactor: actor, token, trigger,
        payload: {
          trigger, unequippedItemUuid: item.uuid, equippedItemUuid: item.uuid,
          sourceActorUuid: null, round: dc.round ?? null,
        },
        scope: null, scene: null, phase: "forced",
      });
    } catch (e) { warn("equip-lifecycle reaction dispatch threw", e); }
  });

  installMaxPoolClamp();

  // Fabula Point spend → resource ledger. Every FP spend in the game ends in a
  // raw `actor.update({"system.props.fabula_point": n - k})` — the Check
  // Requester invoke/reroll (cr-api), the check-roller invoke buttons, the BD
  // invoke worker, a "1 Fabula Point" skill cost (skill-cost.debitCost), a
  // consume_resource fp row — and several of those run on the PLAYER's client,
  // where the director (and its ledger queue) does not exist. So the seam is ONE
  // standing updateActor hook on the host GM, which sees every client's write:
  // a DECREASE of fabula_point queues `creature_lose_resource` {resource:"fp",
  // cause:"spend", amount} on the running instance — drained with the rest of the
  // ledger at the RESOLVE tail / lifecycle settle, observer-aware. Indomitable
  // Spirit ("when you spend one or more Fabula Points…") rides it with
  // reaction_resource_filter "fp" + reaction_cause_filter "spend".
  // In-combat only, like every ledger event (fireResourceChangeTrigger no-ops
  // without a director). The previous value comes from a per-actor cache seeded
  // here and on createActor — updateActor carries only the NEW value, and
  // preUpdateActor fires only on the client that made the change.
  // ⚠ A GM lowering FP by hand on the sheet during a battle counts as a spend.
  // ⚠ The event surfaces at the NEXT ledger settle: a spend inside an action
  //   (check invoke, cost) drains at that action's RESOLVE tail; a spend after it
  //   (an ask reaction that pays FP post-settle) waits for the next settle.
  const _fpSeen = new Map();
  const _fpOf = (a) => Number(a?.system?.props?.fabula_point);
  try { for (const a of game.actors?.contents ?? []) { const v = _fpOf(a); if (Number.isFinite(v)) _fpSeen.set(a.uuid, v); } } catch (_e) {}
  Hooks.on("createActor", (a) => { try { const v = _fpOf(a); if (Number.isFinite(v)) _fpSeen.set(a.uuid, v); } catch (_e) {} });
  Hooks.on("updateActor", (actor, changes) => {
    try {
      const raw = changes?.system?.props?.fabula_point;
      if (raw === undefined) return;
      const next = Number(raw);
      const prev = _fpSeen.get(actor.uuid);
      if (Number.isFinite(next)) _fpSeen.set(actor.uuid, next);
      if (!game.user?.isGM) return;
      if (!Number.isFinite(next) || !Number.isFinite(prev) || next >= prev) return;
      const director = _instance;
      const dc = director?.dCombat;
      if (!dc?.started || dc.ended) return;
      const c = (dc.combatants ?? []).find((x) => x?.actorDoc?.uuid === actor.uuid || x?.actorUuid === actor.uuid);
      if (!c) return;
      // Static import (no await before the push): a spend made DURING a settle pass
      // must land on the queue before that pass's loop re-checks it.
      fireResourceChangeTrigger({
        director, actor, tokenUuid: c.tokenDoc?.uuid ?? c.tokenUuid ?? null,
        resource: "fp", direction: "loss", amount: prev - next, cause: "spend",
        source: { actorUuid: actor.uuid, tokenUuid: c.tokenDoc?.uuid ?? null },
        originLabel: "Fabula Point",
      });
      log(`fp-spend: ${actor.name} spent ${prev - next} Fabula Point(s) (${prev} → ${next}) — queued creature_lose_resource`);
    } catch (e) { warn("fp-spend ledger hook threw", e); }
  });

  // Cost-spend ledger (2026-12-21). skill-cost.debitCost / settleCostDelta stamp
  // what a cost actually took on the update options ({ fuCostSpend: { spent,
  // label } }); here, on the GM, that becomes creature_lose_resource
  // {cause:"cost"} per resource. Options travel with the update to every
  // client, so a cost paid on a player's client is heard too. Before this no
  // skill/spell/item cost was ledgered: Storm Gathering never latched.
  Hooks.on("updateActor", (actor, _changes, options) => {
    try {
      const stamp = options?.fuCostSpend;
      if (!stamp?.spent || !game.user?.isGM) return;
      // MP / IP only (see skill-cost COST_SPEND_OPTION): HP is never ledgered here.
      const director = _instance;
      const dc = director?.dCombat;
      if (!dc?.started || dc.ended) return;
      const c = (dc.combatants ?? []).find((x) => x?.actorDoc?.uuid === actor.uuid || x?.actorUuid === actor.uuid);
      if (!c) return;
      const tokenUuid = c.tokenDoc?.uuid ?? c.tokenUuid ?? null;
      for (const [resource, amount] of Object.entries(stamp.spent)) {
        if (!(Number(amount) > 0) || (resource !== "mp" && resource !== "ip")) continue;
        fireResourceChangeTrigger({
          director, actor, tokenUuid,
          resource, direction: "loss", amount: Number(amount), cause: stamp.cause ?? "cost",
          source: { actorUuid: actor.uuid, tokenUuid },
          originLabel: stamp.label ?? null,
        });
      }
      log(`cost-spend: ${actor.name} paid ${JSON.stringify(stamp.spent)}${stamp.label ? ` for ${stamp.label}` : ""} — queued creature_lose_resource`);
    } catch (e) { warn("cost-spend ledger hook threw", e); }
  });

  // Async-load freeActions onto the api surface (require isn't available
  // in ESM; the eager-loaded value above is a stub fallback). The async
  // path is the real wire.
  import("./free-actions.js").then((m) => {
    exp.battleDirector.freeActions = m.freeActions;
  }).catch((e) => warn("director-boot: free-actions import failed", e));
  log("Battle Director API registered at FUCompanion.api.experimental.battleDirector");

  // Install the IntentChannel singleton on EVERY client (not just GM).
  // Players need it to receive MENU_OPEN broadcasts and to reply to PINGs;
  // GM uses it for INTENT receipt + MENU_OPEN broadcast. Idempotent —
  // calling install() twice is a no-op.
  try {
    getIntentChannel().install();

    // Wire up per-surface MENU_OPEN handlers on ALL clients (GM + players).
    // The host GM (the one that called start() / resumed and owns _instance) skips
    // each handler via the `isActiveDirector` guard — it spawns those surfaces
    // locally in state-handlers rather than via socket. Secondary GMs and
    // players both receive broadcasts and need these handlers.
    const _isActiveDirector = () => !!_instance;

    // Compose-action — run the full pick chain locally (Octopath → weapon
    // mode → target picker) and emit ACTION_COMPOSED with the bundle.
    // See [[director-player-driven-input]].
    registerPlayerComposeActionHandler(getIntentChannel(), _isActiveDirector);
    // Action-card mirror — render the GM's card on this client; owner
    // sees interactive buttons, observers see read-only.
    registerPlayerActionCardHandler(getIntentChannel(), _isActiveDirector);
    // Turn picker — show "Take Action" pills so the recipient can pick
    // which eligible combatant acts next on the current side.
    registerPlayerTurnPickerHandler(getIntentChannel(), _isActiveDirector);
    // Reaction menu — spawn the token-anchored menu for owned reactor +
    // emit REACTION_CHOICE back to the GM on click.
    // See [[reaction-menu-on-token]] §5 + [[reaction-architecture]] Rule 1.
    registerPlayerReactionMenuHandler(getIntentChannel(), _isActiveDirector);
    // Die-swap picker — spawn the pre-roll Attribute-die swap picker
    // (Psychokinesis et al.) for the acting owner + emit DIE_SWAP_PICKED back.
    registerPlayerDieSwapHandler(getIntentChannel(), _isActiveDirector);
    // Spell Mimic — the learning prompt in the Chimerist owner's drawer at the
    // end of RESOLVE; emits MIMIC_ANSWERED back (chimerist/mimic-battle.js).
    registerPlayerMimicHandler(getIntentChannel(), _isActiveDirector);
    // Soul Steal result — render the broadcast loot-result panel; the action
    // owner gets a working close, spectators see it read-only.
    registerPlayerSoulStealHandler(getIntentChannel(), _isActiveDirector);
    // Remote pick responder — render a reaction's secondary picker (Protect
    // target / add-target / option-menu) routed to THIS client + emit
    // REMOTE_PICK_RESULT back. See remote-pick.js + [[director-player-driven-input]].
    registerRemotePickResponder(getIntentChannel(), _isActiveDirector);

    // Catch-all observer for any other surface kinds we haven't wired
    // up yet (future kinds). Primary GM skips — it never receives its
    // own broadcasts.
    getIntentChannel().onMenuOpen((menuSpec) => {
      if (_isActiveDirector()) return;
      const wired = new Set(["compose-action", "action-card", "action-card-pill-update", "action-card-body-update", "action-card-target-mutation", "turn-picker", "reaction-menu", "reaction-indicator", "turn-action-indicator", "die-swap", "soul-steal-result", "mimic"]);
      if (!wired.has(menuSpec?.kind)) {
        log(`[non-primary] MENU_OPEN (unwired kind): ${menuSpec?.kind ?? "?"}`, menuSpec);
      }
    });
    getIntentChannel().onMenuClose((payload) => {
      if (_isActiveDirector()) return;
      log(`[non-primary] MENU_CLOSE: kind=${payload?.kind ?? "?"} reason=${payload?.reason ?? "?"}`);
    });

    // Announce ready to GM AFTER all handlers are attached — players AND support
    // GMs. A support GM is sent the same menus (compose, reactions) as a
    // player, so an F5 mid-decision left it at "between turns" with the menu
    // gone while the host waited on it. The host GM itself never announces
    // (announceReady skips a client with a director attached) — and at `ready`
    // no client hosts yet, so every client wires this. It used to be skipped
    // on the primary GM, which left a primary GM that was NOT hosting without
    // its menus after an F5.
    {
      try { getIntentChannel().announceReady(); }
      catch (e) { warn("announceReady threw", e); }
      try { installPlayerPresence(); }
      catch (e) { warn("player presence install threw", e); }

      // Late-join resync: core dropped every document change between this
      // client's world fetch and its ready, so a page that loaded during battle
      // setup can be missing statuses / tokens. Compare with the BD host and
      // repair in place (non-host clients only; a no-op with no battle).
      // See late-join-resync.js.
      try {
        installLateJoinResync({ getActiveDirector });
        runLateJoinResync().catch((e) => warn("late-join resync threw", e));
      } catch (e) { warn("late-join resync install threw", e); }

      // Re-announce on socket RECONNECT so the GM replays any MENU_OPEN we
      // missed while our socket was down. A transient socket.io reconnect
      // (network blip / laptop sleep-wake / Wi-Fi drop) auto-reconnects
      // WITHOUT reloading the page, so the one-shot Hooks.once("ready")
      // announceReady above never re-fires. Without this, a player whose
      // connection dropped while (or just before) a menu was broadcast for
      // them — e.g. their turn's compose-action or a pre_activate element
      // pick — reconnects to NO menu and is stuck (the spec sits unreplayed
      // in the GM's _recentBroadcasts cache). socket.io fires "connect" on
      // every reconnection; the initial connect already happened before this
      // listener is wired, so it only fires on genuine reconnects (no double
      // announce). Defer briefly so Foundry finishes its own session/world
      // resync first. Idempotent: same-requestId replays are de-duped on the
      // player side (see registerRemotePickResponder), so a still-open picker
      // is not duplicated when nothing was actually missed.
      try {
        game.socket?.on("connect", () => {
          setTimeout(() => {
            try {
              log("IntentChannel: socket reconnected — re-announcing ready for menu resync");
              getIntentChannel().announceReady();
            } catch (e) { warn("announceReady (reconnect) threw", e); }
            // Document broadcasts were dropped while the socket was down too:
            // compare with the BD host again and repair (late-join-resync.js).
            try { resyncAfterReconnect(); }
            catch (e) { warn("late-join resync (reconnect) threw", e); }
          }, 750);
        });
      } catch (e) { warn("reconnect re-announce wiring threw", e); }
    }
  } catch (e) {
    warn("IntentChannel install on ready threw", e);
  }

  // Director-native critical cut-in — register its socketlib handlers on
  // EVERY client (GM + players) so a broadcast crit cut-in renders for all.
  // Self-contained; no dependency on the legacy cut-in system.
  try { initDirectorCutin(); }
  catch (e) { warn("initDirectorCutin on ready threw", e); }

  // Director-native start-of-round banner — same all-clients registration.
  try { initDirectorRoundBanner(); }
  catch (e) { warn("initDirectorRoundBanner on ready threw", e); }

  // Turn-start cue (turn banner + sound) — same all-clients registration.
  try { initTurnStartCue(); }
  catch (e) { warn("initTurnStartCue on ready threw", e); }

  // Battle-init eye-catcher loader — registered on every client so the GM can
  // broadcast the "PREPARING BATTLE…" flourish that covers the scene-activate
  // + asset-preload pause behind the curtain.
  try { initDirectorBattleLoader(); }
  catch (e) { warn("initDirectorBattleLoader on ready threw", e); }

  // Director per-client broadcast channel (SFX + sidebar collapse) — registered
  // on every client so the GM-side director can fan cues / UI sync out to all.
  try { initDirectorSfx(); }
  catch (e) { warn("initDirectorSfx on ready threw", e); }

  // Battle shatter transition — every client plays its own glass when the GM
  // starts a battle (battle-transition/shatter-broadcast.js).
  try { initShatterBroadcast(); }
  catch (e) { warn("initShatterBroadcast on ready threw", e); }

  // Passive Card UI — registers socket handler on every client so all players
  // see the token-anchored passive trigger card when a passive auto-fires.
  try { initPassiveCardUi(); }
  catch (e) { warn("initPassiveCardUi on ready threw", e); }

  // Developer Tools launcher — single bottom-left button (above the Players
  // list) that bundles the dev tools below; each registers itself into it.
  try { initDevToolsMenu(); }
  catch (e) { warn("initDevToolsMenu on ready threw", e); }

  // Anim Studio — Preview Bench, registered into the Developer Tools launcher
  // (moved off the Foundry scene-controls toolbar). The bench itself links to
  // the SFX Browser + Brief Builder.
  try {
    registerDevTool({
      id: "anim-studio",
      icon: "🎞️",
      label: "Anim Studio — Preview Bench",
      onClick: () => globalThis.FUCompanion?.api?.animStudio?.openBench?.(),
    });
  } catch (e) { warn("registerDevTool(anim-studio) on ready threw", e); }

  // Enemy Autopilot toggle button (registers into the Developer Tools launcher).
  try { registerAutopilotDevTool(); }
  catch (e) { warn("registerAutopilotDevTool on ready threw", e); }

  // Summon Autopilot toggle button (sits beside the enemy one in the launcher).
  try { registerSummonAutopilotDevTool(); }
  catch (e) { warn("registerSummonAutopilotDevTool on ready threw", e); }

  // SFX audition tool — registers into the Developer Tools launcher.
  try { initSfxAudition(); }
  catch (e) { warn("initSfxAudition on ready threw", e); }

  // Floating damage-number subsystem — registers its socketlib handler on every
  // client so the GM-side director can broadcast a hit/heal/miss number that
  // renders on all screens. (Phase 0: engine + audition only; the skill-effects
  // call sites still fire the legacy Sequencer VFX until Phase 1 repoints them.)
  try { initDamageNumbers(); }
  catch (e) { warn("initDamageNumbers on ready threw", e); }
  // Live "N HIT / X DAMAGE" counter (Chain strikes + AoE) — counts the damage
  // numbers each client shows, inside the acting GM's action window.
  try { initHitCounter(); }
  catch (e) { warn("initHitCounter on ready threw", e); }

  // BD-native impact VFX (DOM <video> overlay) — registers its socketlib handler
  // on every client so the GM-side hit/heal/absorb impact bursts render on all
  // screens. Replaces Sequencer's .effect() webm bursts for combat feedback.
  try { initImpactFx(); }
  catch (e) { warn("initImpactFx on ready threw", e); }

  // BD-native token hurt reaction (pseudo-animated DOM clone flinch) — registers
  // its socketlib handler on every client. Phase 0: engine + audition only; the
  // live loss path doesn't call it yet.
  try { initHurtReaction(); }
  catch (e) { warn("initHurtReaction on ready threw", e); }

  // Battler poses — per-state sprite art on battle tokens, drawn locally on
  // every client from the actor's markers + one-shot broadcasts.
  try { initBattlerPose(); }
  catch (e) { warn("initBattlerPose on ready threw", e); }
  // Boss lines on effects (a boss speaks as a form lands: Deva's Fury / Focus).
  try { initBossLineEffects(); }
  catch (e) { warn("initBossLineEffects on ready threw", e); }
  // Hurt pose inside the animation shows: a PC hit by a show holds its hurt
  // art from the visible contact (show-hurt.js; local on every client).
  try { initShowHurt(); }
  catch (e) { warn("initShowHurt on ready threw", e); }

  // Painted-camera depth on the battle backdrops: battler depth scale (through
  // depth-index) + the parallax backdrop. Every client draws its own.
  try { initBattleStage3d(); }
  catch (e) { warn("initBattleStage3d on ready threw", e); }

  // Scene effects pinned to the painted backdrop (crystal glow, arcs, mist...).
  try { initBattleStageAmbient(); }
  catch (e) { warn("initBattleStageAmbient on ready threw", e); }

  // Transient NPC HP bar — registers its socketlib handler on every client so
  // the GM-side damage/heal seams can slide a condition bar under a studied
  // hostile NPC's token on all screens.
  try { initNpcHpBar(); }
  catch (e) { warn("initNpcHpBar on ready threw", e); }

  // NPC status strip (token status plan "G + E"): Format A tiles under the feet
  // of every actor without a HUD card, in battle, on every client.
  try { initNpcStatusStrip(); }
  catch (e) { warn("initNpcStatusStrip on ready threw", e); }
  // Status pop text in battle (icon + name, tinted by tier; markers skipped)
  // and the pip flash bus shared by the HUD and the strip.
  try { initStatusPop(); }
  catch (e) { warn("initStatusPop on ready threw", e); }
  // Hinder: players watch the GM choose the check (read-only picker copy) and
  // every client plays the Hinder hit (hand sigil, binding ring, held status pop).
  try { initAttributePairMirror(); }
  catch (e) { warn("initAttributePairMirror on ready threw", e); }
  try { initHinderFx(); }
  catch (e) { warn("initHinderFx on ready threw", e); }

  // HP Bar Tuner (damage-numbers/hp-bar-tuner.js) is intentionally NOT loaded
  // at startup — the GM-tuned values are baked into TUNING_DEFAULTS. To re-tune,
  // load it on demand from the console:
  //   (await import("/modules/fabula-ultima-companion/scripts/battle-director/damage-numbers/hp-bar-tuner.js")).initHpBarTuner()
  // then open Developer Tools → "HP bar tuner".

  // Boss Domination VFX — socketlib handlers (energy burst, Escape fade) +
  // the AE-driven red outline watcher, on every client.
  try { initDominationFx(); }
  catch (e) { warn("initDominationFx on ready threw", e); }
  try { initLeaveExitFx(); }
  catch (e) { warn("initLeaveExitFx on ready threw", e); }

  // Dominance Crest — floating boss emblem showing banked Dominance Point(s),
  // AE-replication-driven on every client.
  try { initDominationCrest(); }
  catch (e) { warn("initDominationCrest on ready threw", e); }

  // Elemental Aspect Aura — same AE-replication pattern as the crest above.
  try { initAspectAura(); }
  catch (e) { warn("initAspectAura on ready threw", e); }

  // Esper / Mutant / Pilot persistent battler layers (flags tfaVehicle / tfaForms) — same pattern.
  try { initTfaLayers(); }
  catch (e) { warn("initTfaLayers on ready threw", e); }
  // Mutant: the Party Menu class page (Therioform look) + FUCompanion.api.mutant
  import("../tfa/mutant-classpage.js").catch((e) => warn("mutant class page", e));

  // Necromancer: Pulse of the Maggots on / off cue when Grave Points cross 0 (one GM plays it).
  try { initNecroPulseCue(); }
  catch (e) { warn("initNecroPulseCue on ready threw", e); }

  // AE-driven token body tint (flags.<ns>.tokenTint) — same pattern again.
  try { initTokenTint(); }
  catch (e) { warn("initTokenTint on ready threw", e); }
  // Token status cues (G + E phase 6): flames, smoke, bubbles, drips, sparks,
  // bubble / vein / Zs on the sprite, washes through token-tint's provider.
  try { initStatusCues(); }
  catch (e) { warn("initStatusCues on ready threw", e); }
  // Spell Fencer aura outline glow (PIXI filter on the token; the turn glow wins on the acting token)
  try { initSpellFencerGlow(); }
  catch (e) { warn("initSpellFencerGlow on ready threw", e); }
  // Deva's Celestial Discipline tells: lean glow on her token (every client) + the Essence shift after the attack (host)
  try { initEssenceTell(); }
  catch (e) { warn("initEssenceTell on ready threw", e); }

  // Brand Mark badges — same AE-replication pattern again. Keyed off the mark
  // AE itself, so a mark that is passed to an ally takes its badge along.
  try { initBrandMark(); }
  catch (e) { warn("initBrandMark on ready threw", e); }
  // Symbolist: the symbols' API / socket and the glyph a bearer carries over its head.
  try { initSymbols(); initSymbolMark(); }
  catch (e) { warn("initSymbols on ready threw", e); }

  // Cast X: the bar, the magic circle and the sound of a Cast, from its effect's own replication.
  try { initCastBar(); }
  catch (e) { warn("initCastBar on ready threw", e); }

  // Camera Authority — our own bounding box + sidebar-aware framing. Installs
  // a single _constrainView wrapper; no-ops on scenes LockView still owns.
  try { initCameraAuthority(); }
  catch (e) { warn("initCameraAuthority on ready threw", e); }

  // Lightning Storm conflict-event UX — the Rod cursor is AE-replication-driven
  // (no socket) and self-scoping: it costs nothing in a fight with no Storm.
  // The strike cinematic registers its socketlib handler on every client.
  try { initLightningRodCursor(); }
  catch (e) { warn("initLightningRodCursor on ready threw", e); }
  try { initLightningCrystalCountdown(); }
  catch (e) { warn("initLightningCrystalCountdown on ready threw", e); }
  try { initConflictFieldPulse(); }
  catch (e) { warn("initConflictFieldPulse on ready threw", e); }
  try { initSoulFragmentBadge(); }
  catch (e) { warn("initSoulFragmentBadge on ready threw", e); }
  try { initSoulFx(); }
  catch (e) { warn("initSoulFx on ready threw", e); }
  // The HUD curtain: cutscenes hide the battle HUD through it (ref-counted, every client, safety release).
  try { initHudCurtain(); }
  catch (e) { warn("initHudCurtain on ready threw", e); }
  // The Sealing Crystal (Nidhogg): any token flagged sealingCrystal is drawn as the 3D pixel crystal.
  try { initSealingCrystal(); }
  catch (e) { warn("initSealingCrystal on ready threw", e); }
  // Nidhogg's fall -> his crystal (the show, every client) and the out-of-play drawing (any boss may use it).
  try { initNidhoggFall(); }
  catch (e) { warn("initNidhoggFall on ready threw", e); }
  try { initNidhoggReturn(); }
  catch (e) { warn("initNidhoggReturn on ready threw", e); }
  try { initNidhoggOath(); }
  catch (e) { warn("initNidhoggOath on ready threw", e); }
  try { initNidhoggAscension(); }
  catch (e) { warn("initNidhoggAscension on ready threw", e); }
  try { initZeroTick(); }
  catch (e) { warn("initZeroTick on ready threw", e); }
  try { initServantLook(); }
  catch (e) { warn("initServantLook on ready threw", e); }
  try { initBattleOpening(); initNidhoggAwakening(); }
  catch (e) { warn("initBattleOpening on ready threw", e); }
  try { initOutOfPlayRender(); }
  catch (e) { warn("initOutOfPlayRender on ready threw", e); }
  try { initBossCycle(); }
  catch (e) { warn("initBossCycle on ready threw", e); }
  try { initLightningCrystalFx(); }
  catch (e) { warn("initLightningCrystalFx on ready threw", e); }
  try { initLightningStormFx(); }
  catch (e) { warn("initLightningStormFx on ready threw", e); }
  // The Conflict Event panel — emblem by the dice, battle-start label, tutorial
  // screen. Every client reads its own view; nothing shows for an event with no
  // `ruling`, or with no event at all.
  try { initConflictEventPanel(); }
  catch (e) { warn("initConflictEventPanel on ready threw", e); }

  // Damage-number dev tool — consolidated to a SINGLE button (the robust
  // live-path version below). The look-only audition tool
  // (initDamageNumberAudition) is intentionally NOT registered as its own
  // button to save space; its renderer is still available via the API.
  //
  // Damage FX live-path tool — fires the REAL director-vfx functions (number +
  // impact + SFX + broadcast) on the selected token. This is the one button.
  try { initDamageNumberLivetest(); }
  catch (e) { warn("initDamageNumberLivetest on ready threw", e); }

  // Director UI sound layer — delegated hover/click cues on all interactive
  // director surfaces (Legacy parity: BattleCursor_4 hover + switch_mode click).
  try { initDirectorUiSfx(); }
  catch (e) { warn("initDirectorUiSfx on ready threw", e); }

  // Keyword smart-suggestion — GM-only ProseMirror autocomplete that suggests
  // registry keywords/statuses as you type in any rich-text editor and inserts
  // the content-link. Independent of the Active Effect key-suggestion script
  // (different hook + surface).
  try { initKeywordSuggest(); }
  catch (e) { warn("initKeywordSuggest on ready threw", e); }

  // Director UI surface registry — DOM observer that tracks which director UI
  // components are on screen, per client. Queryable via the surfaces API.
  try { initDirectorSurfaces(); }
  catch (e) { warn("initDirectorSurfaces on ready threw", e); }

  // Icon focal-point tuner — GM button to set a per-actor crop focus for the
  // turn-action tracker icons (frame the face, not the ears).
  try { initIconFocusTuner(); }
  catch (e) { warn("initIconFocusTuner on ready threw", e); }

  try { initBattleStateTool(); }
  catch (e) { warn("initBattleStateTool on ready threw", e); }

  // Test Battle tool — GM panel to launch a lean live battle with hand-picked
  // participants (real/class-test player, real/dummy enemy, ally, extra enemies).
  try { initTestBattleTool(); }
  catch (e) { warn("initTestBattleTool on ready threw", e); }

  // Auto-Playtest (sim) — GM panel to run a hands-free battle and read a verdict.
  try { initSimPanel(); }
  catch (e) { warn("initSimPanel on ready threw", e); }

  // Director entrance renderer — registered on every client so the GM can
  // broadcast the party run-in dash + enemy fade to all screens.
  try { initDirectorEntrance(); }
  catch (e) { warn("initDirectorEntrance on ready threw", e); }
  try { initEntranceConfig(); }
  catch (e) { warn("initEntranceConfig on ready threw", e); }
  try { initDefeatFx(); }
  catch (e) { warn("initDefeatFx on ready threw", e); }

  // Warm-decode the director's short SFX cues during idle after load. The
  // battle-start transition fires at the very top of PREP — before the
  // per-battle preload step — so without a boot-time warm the FIRST battle of
  // a session would still pay its fetch+decode. decodeAudioData works on a
  // suspended AudioContext (no user gesture needed yet), so this is safe at
  // boot. Deferred + fire-and-forget so it never delays `ready`.
  try {
    setTimeout(() => { preloadDirectorSfx().catch(() => {}); }, 4000);
  } catch (e) { warn("boot preloadDirectorSfx schedule threw", e); }

  // ── Director-native passive dispatcher for legacy reaction events ───
  //
  // The legacy reaction-window emits `oni:reactionPhase` events for many
  // triggers the director cares about (creature_performs_check,
  // creature_fumbles_check, creature_recovers_hp, etc.). Director-native
  // skills + AE-bound reactionConfig blobs both consume the same trigger
  // keys, so we bridge: GM-side, on every `oni:reactionPhase` whose
  // trigger key the director should respond to, call
  // `firePassiveTriggers` on the subject actor. Walks BOTH items and
  // AEs (see firePassiveTriggers in skill-effects.js).
  //
  // Triggers fired from Skill RESOLVE (`creature_completes_spell`) are
  // dispatched directly by state-handlers and don't pass through this
  // bridge — listing them here would double-fire. The canonical set
  // lives in `./director-triggers.js` (Gap 4 from canon hardening).
  Hooks.on("oni:reactionPhase", async (payload) => {
    try {
      if (!game.user?.isGM) return;
      // Secondary GM: director runs on another client — skip to prevent
      // double-firing passive triggers from two GM sockets.
      if (!_instance) return;
      const trigger = payload?.trigger;
      if (!trigger || !LEGACY_BRIDGED_TRIGGERS.has(trigger)) return;
      // Resolve subject actor. The legacy payload uses `actorUuid` (some
      // emit sites) or carries an `actor` directly; tolerate both.
      let actor = payload.actor ?? null;
      if (!actor && payload.actorUuid) {
        actor = await fromUuid(payload.actorUuid).catch(() => null);
      }
      if (!actor) return;
      await firePassiveTriggers({
        director: _instance ?? null,
        casterActor: actor,
        trigger,
        payload,
      });
      // Causer-aware dispatch: some bridged triggers (creature_check_adjusted)
      // carry a `causerActorUuid` distinct from the subject — e.g. an observer
      // who rerolled someone else's check. firePassiveTriggers above only scans
      // the SUBJECT, so a causer-keyed reaction (CHECK_ADJUSTED_BY_ME) on the
      // causer would be missed. Fire a second pass on the causer when it differs.
      const causerUuid = payload?.causerActorUuid;
      if (causerUuid && causerUuid !== actor.uuid) {
        const causerDoc = await fromUuid(causerUuid).catch(() => null);
        const causerActor = causerDoc?.actor ?? (causerDoc?.documentName === "Actor" ? causerDoc : null);
        if (causerActor) {
          await firePassiveTriggers({
            director: _instance ?? null,
            casterActor: causerActor,
            trigger,
            payload,
          });
        }
      }
    } catch (e) { warn(`oni:reactionPhase bridge (${payload?.trigger}) threw`, e); }
  });

  // Auto-resume mid-combat reloads. The director is GM-side authoritative and
  // MUST have exactly one host. The saved director state is a world-scope scene
  // flag every GM can read, so the decision cannot be "am I a GM" (both GM
  // clients mounted an FSM) nor "am I the primary GM" (a primary GM that loads
  // while a Co-DM is hosting — or that logs in after the Co-DM resumed alone —
  // mounted a second one). Instead every GM that finds a saved battle ASKS who
  // hosts and claims only when nobody answers (claimHost: probe → claim →
  // tie-break by core's activeGM order). A GM that loses, and every player,
  // falls through to the local banner-only self-restore (no mount, no
  // broadcast). Wrapped in setTimeout so the API registration completes first;
  // if resume throws, the rest of the module is still usable.
  const restoreBannerOnly = (found) => {
    if (!found?.state) return;
    showRoundBannerForResumeFromState(found.state, { animate: false })
      .catch((e) => warn("Banner self-restore threw", e));
  };
  if (game.user?.isGM) {
    setTimeout(async () => {
      try {
        const found = findSavedDirectorState();
        if (!found) return;
        _askingToResume = true;
        const mine = await claimHost().finally(() => { _askingToResume = false; });
        if (!mine) { restoreBannerOnly(found); return; }
        {
          // Reloading back INTO an active battle — collapse the Foundry sidebar
          // locally so the battlefield gets the full screen again, matching the
          // battle-start transition.
          //
          // Timing: collapse AFTER resumeFromSavedState settles the scene/canvas
          // (+ one frame). At ready+setTimeout(0) the sidebar is still being
          // rendered/expanded by Foundry's own init, so an early collapse() gets
          // clobbered — which is why it stuck at battle-start (post-click) but
          // not on reload. Local-only: this client reloaded; other clients are
          // untouched. Done here (not inside resumeFromSavedState) because that
          // path is shared with rewind, which shouldn't re-collapse mid-battle.
          // Collapse the Foundry sidebar locally now we're reloading into an
          // active battle. Event-driven via Foundry's own `renderSidebar` hook
          // (its real "the sidebar drew" signal) instead of polling on width:
          // on reload the sidebar isn't laid out when `ready` fires, and the
          // app re-renders a few times during startup — those re-draws are what
          // reverted an early one-shot collapse. So we collapse after each
          // render until it sticks, then unhook. One immediate attempt covers
          // the case where it already rendered before this ran. We read
          // collapsed-state from `ui.sidebar.expanded` when available (falling
          // back to width only if that property is absent). Local + GM-only;
          // ui.sidebar.collapse() is collapse-only so repeats are harmless.
          {
            const isCollapsed = () => {
              if (typeof ui.sidebar?.expanded === "boolean") return !ui.sidebar.expanded;
              const el = document.getElementById("sidebar");
              return !!el && el.offsetWidth > 0 && el.offsetWidth < 100;
            };
            const collapseUntilStuck = () => {
              if (isCollapsed()) { Hooks.off("renderSidebar", collapseUntilStuck); return; }
              try { collapseSidebarLocal(); }
              catch (e) { warn("Auto-resume: sidebar collapse threw", e); }
            };
            Hooks.on("renderSidebar", collapseUntilStuck);
            requestAnimationFrame(collapseUntilStuck); // already-rendered case
            // Safety: stop listening once startup has settled.
            setTimeout(() => Hooks.off("renderSidebar", collapseUntilStuck), 15000);
          }

          resumeFromSavedState(found)
            .then((d) => { if (!d) abandonClaim(); })
            .catch((e) => { abandonClaim(); warn("Auto-resume threw", e); });
        }
      } catch (e) {
        warn("Auto-resume detection threw", e);
      }
    }, 0);
  } else {
    // A player reload: the host won't re-broadcast just because someone else
    // reloaded, so the round HUD would stay blank. Self-restore it LOCALLY from
    // the persisted scene flag (no director mount, no broadcast).
    setTimeout(() => {
      try { restoreBannerOnly(findSavedDirectorState()); }
      catch (e) { warn("Player banner self-restore detection threw", e); }
    }, 0);
  }

});
