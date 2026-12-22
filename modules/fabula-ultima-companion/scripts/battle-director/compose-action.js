// composeAction — client-local pick-chain runner.
//
// Runs the entire "compose" phase of a turn (Octopath → per-command
// pickers) on whichever client invokes it. Returns a Promise that
// resolves with either { cancelled: true } or { cancelled: false, bundle }
// where `bundle` is the action's commit payload.
//
// Used by:
//   - GM client: state-handlers' DECLARE.onEnter spawns this as the local
//     fallback compose chain.
//   - Player client: the MENU_OPEN("compose-action") handler in
//     director-boot.js spawns this when the GM broadcasts that it's
//     this player's PC's turn.
//
// The first side to complete its compose chain "wins". GM's FSM applies
// the winning bundle and proceeds to COMPUTE → CONFIRM. The losing side
// gets a cancellation signal via `externalCancel` and tears down its UI.
//
// Bundle shape (minimum viable — Attack only for v1):
//   {
//     command:    "Attack" | "Guard" | "Skill" | ... ,
//     // Attack-specific:
//     attackMode: "main" | "off" | "two-weapon" | "two-weapon-off-first",
//     targetUuids: string[],
//   }
//
// Commands without compose support (everything except Attack for v1)
// return a "passthrough" bundle that just carries the command name. The
// GM's FSM then runs the per-command pickers locally on GM's side as
// today. Player clicking these unsupported commands gets the same
// fallback behavior as if they hadn't acted at all.
//
// See [[director-player-driven-input]] for the design.

import { bearsSymbol, inBattle } from "./symbols.js";
import { log, warn } from "./logger.js";
import { SimMode } from "./sim/sim-mode.js";
import { decidesFor as seatDecidesFor } from "./sim/seat-autopilot.js";
import { INTENTS } from "./intents.js";
import { TurnUI } from "./turn-ui.js";
import { holdPlateDrawer, notePlateAnswered } from "./director-player-hud.js";
import { tabAlert, tabAlertClear } from "./tab-alert.js";
import { requestTargeting } from "./target-picker.js";
import { pickWeaponMode, pickSwingRanges, applySwingRanges } from "./weapon-mode-picker.js";
import { unarmedHintFor } from "../shared/unarmed.js";
import { pickSkill, gatherSkillsForActor, filterBySkillTypes } from "./skill-picker.js";
import { pickItem } from "./item-picker.js";
import { getLinkedSkillUuid, gatherConsumables, gatherCreatables, readActorIp } from "./item-resource.js";
import { classifyActionIntent } from "./skill-intent.js";
import { buildSkillResolver, evaluateFormula } from "./skill-formulas.js";
import { resolveTargetPlan, restoresHp } from "./target-survey.js";
import { applyNoxMassiveGate } from "./massive-keyword.js";
import { applyStealLockExclusion } from "./steal-lock.js";
import { withoutTalkShielded, warnTalkPick } from "../tamer/tamer-talk-guard.js";
import { isNoxServant } from "./nox-servant.js";
import { freeActions } from "./free-actions.js";
import { weightedModeBlock, weightedAttackCommandBlock, weaponsForMode, attackPassTargetText } from "./weighted-rules.js";
import { getNpcAttackItems } from "./actor-shape.js";
import { buildUltimaMenuSpec } from "./domination.js";
import { buildObjectiveMenuSpec } from "./objectives.js";
import { pickFromList } from "./list-picker.js";
import { potionTargetText } from "../polymorph/polymorph-potions.js";
import { provokePinKind } from "./provoke-bypass.js";
import { applyAttackRangeGate, applySkillRangeGate, applyStudyGuardExclusion, collectForcedIncludeTargets, pinActionKindForSkill, snapshotEligibleTargetsFromDCombat,
         attackRangeBlockedBy, applyMultiOffensiveGate, applySingleTargetGate, applyAreaGate, targetsKnockedOut,
         targetsKnockedOutAlly, mergeUndeadRevivePool } from "./snapshot.js";

// Race-cancellation token. Returns { promise, cancel }. The promise
// resolves with the cancellation reason when cancel() is called.
// composeAction reads the promise to abort mid-chain.
export function makeCancelToken() {
  let resolveFn;
  const promise = new Promise((res) => { resolveFn = res; });
  return {
    promise,
    cancel: (reason = "cancelled") => { try { resolveFn?.(reason); } catch {} },
    isCancelled: false,
  };
}

// Cancel-aware wait. If cancelSentinel fires first, returns null;
// otherwise returns the awaited Promise's value.
async function raceCancel(promise, cancelSentinel) {
  const wrapped = Promise.resolve(promise).then((v) => ({ kind: "value", v }));
  const cancel = cancelSentinel.then((reason) => ({ kind: "cancel", reason }));
  const r = await Promise.race([wrapped, cancel]);
  return r.kind === "value" ? r.v : null;
}

// Entry point.
//
// Required args:
//   - snap:          the acting actor's snapshot (turnSnapshot shape).
//                    Fields used: name, tokenId, tokenUuid, actorUuid,
//                    weapon, offWeapon, canTwoWeaponFight.
//   - token:         the canvas Token object for the acting combatant.
//   - cancelSentinel: a Promise that, when resolved, signals "stop now".
//                    Use makeCancelToken() to construct.
//   - combatId:      string used to key TurnUI / picker instances.
//
// Optional args:
//   - director:      passed through to pickers for director.hooks. null
//                    on player client (pickers fall back to global Hooks).
//   - actorUuid:     used by TurnUI's default Passive button handler.
//   - eligible:      pre-baked eligible-target lists. Required on PLAYER
//                    client (no dCombat). Optional on GM (we compute from
//                    dCombat directly). Shape: { enemies: TargetSnap[],
//                    allies: TargetSnap[] } where TargetSnap has at least
//                    { tokenUuid, tokenId, name, img, conditions }.
export async function composeAction(args = {}) {
  // Players: the drawer stays open for the whole chain (command → its list →
  // targets), each step drawn into it; it slides shut when the chain ends.
  const a = args ?? {};
  const actorId = a.snap?.actorId ?? (a.actorUuid ? String(a.actorUuid).split(".").pop() : null);
  const release = SimMode.active ? () => {} : holdPlateDrawer(actorId);
  try { return await composeActionChain(a); } finally { release(); }
}

// A cancelled target pick goes back ONE step — to the list it came from, with
// the cursor on what was picked — instead of all the way to the command menu.
// The composer reports the picked value as `picked` on a "target-cancelled".
async function withStepBack(run, cancelSentinel) {
  let ext = false;
  cancelSentinel?.then?.(() => { ext = true; });
  let focusValue = null;
  for (;;) {
    const r = await run(focusValue);
    if (!r?.cancelled || ext || r.reason !== "target-cancelled" || r.picked == null) return r;
    focusValue = r.picked;
  }
}

async function composeActionChain({
  director = null,
  snap,
  token,
  cancelSentinel,
  combatId,
  actorUuid = null,
  eligible = null,
  // Explicit grant override — used by the player-side MENU_OPEN
  // handler which receives the grant in the menuSpec (GM's freeActions
  // singleton is not visible on the player's client). GM-side falls
  // through to the local registry.
  freeActionGrant = null,
  // Objective options for this creature, pre-computed by DECLARE. Travels in
  // the menuSpec for the same reason `eligible` does: the list needs world
  // Items + the battle plan, and the player's client has no dCombat. Null on a
  // path that didn't compute it — the blade then greys with a reason rather
  // than opening an empty picker. See [[objectives.js]].
  objectives = null,
}) {
  if (!snap) return { cancelled: true, reason: "no snap" };
  if (!token) return { cancelled: true, reason: "no token" };

  // ── Sim harness: the Octopath menu must NEVER open ─────────────────────────
  // Reaching composeAction during a sim means the brain declined to pre-compose this
  // action — almost always a FREE ACTION it had nothing legal to spend on. Rendering
  // the menu there parks the FSM on a click that nobody is going to make, and that is
  // exactly the "I still have to press buttons" this harness exists to eliminate.
  //
  // A cancel is the honest answer: the free action is declined and the FSM moves on.
  // On a normal turn this is unreachable — the brain always produces at least a Guard —
  // so a cancel here can only ever forfeit something we had no legal use for anyway.
  if (SimMode.active) {
    log(`[SIM] composeAction reached for ${snap.name} — no legal pre-composed action, declining rather than prompting`);
    SimMode.note("compose", `${snap.name}: nothing legal to declare — declining (no menu)`);
    return { cancelled: true, reason: "sim: declined" };
  }
  // A SEATED character (sim/seat-autopilot.js) the same way, for a FREE ACTION
  // only: the brain found nothing legal to spend it on (Quick-change's
  // Equipment-only action), so it is declined instead of parking on a menu
  // nobody will click. A normal turn the brain declined still opens the menu.
  if (seatDecidesFor(snap) && freeActions.get?.(snap?.actorId ?? null)?.enabledLabels?.length) {
    log(`[SEAT] composeAction reached for ${snap.name}'s free action — nothing legal to spend it on, declining`);
    return { cancelled: true, reason: "seat: declined" };
  }

  if (!cancelSentinel) {
    // Defensive: callers should always pass one, but supply a stub.
    cancelSentinel = new Promise(() => {});
  }

  // Track external cancel via a flag so we can distinguish it from
  // user-initiated picker cancellation (Esc / Cancel button). User
  // cancel loops back to the Octopath; external cancel breaks out.
  let externallyCancelled = false;
  cancelSentinel.then(() => { externallyCancelled = true; });

  // Outer loop: each iteration is one full Octopath → per-command chain.
  // Sub-picker cancellation (target / weapon mode / Esc) returns to the
  // Octopath so the player can pick a different command. External cancel
  // (race lost, MENU_CLOSE from GM) exits the loop entirely.
  while (!externallyCancelled) {
    // Free-action grant filter — when this actor has a pending grant
    // (e.g. from High Speed's conflict_start chain), the Octopath shows
    // only `enabledLabels` and the budget reads "<Skill> Free Action".
    // Explicit grant (from MENU_OPEN spec, player-side) wins over the
    // local registry. GM-side reads the registry directly since the
    // singleton lives on this client. State-handlers' COMPUTE reads
    // the singleton on the GM to apply checkBonus/damageBonus.
    const actorIdForGrant = snap?.actorId ?? (actorUuid ? String(actorUuid).split(".").pop() : null);
    const grant = freeActionGrant
      ?? (actorIdForGrant ? freeActions.get(actorIdForGrant) : null);
    // Boss-only "Ultima" blade on the System tab — opens the Ultima action
    // picker (Domination / Escape / Recovery). Hidden inside a free-action
    // window (the filtered one-page menu) — Ultima actions are declared on the
    // boss's own turn proper. With no Ultima Point at all the blade itself is
    // greyed + red-stamped like an action-gating debuff; per-action shortfalls
    // (e.g. no Dominance Point) dim individual picker rows instead.
    const ultimaSpec = grant ? null : buildUltimaMenuSpec(snap);
    const ultimaDisabled = ultimaSpec?.buttonDisabledReason
      ? [{ label: "Ultima", reason: ultimaSpec.buttonDisabledReason }]
      : [];
    // Objective blade. Unlike Ultima the blade is always rendered; an empty or
    // fully-unusable list greys it with a reason. Inside a free-action window the
    // list is still offered (the grant's own enabledLabels decides whether the
    // blade is clickable at all), so no grant-gate here.
    const objectiveSpec = buildObjectiveMenuSpec(objectives ?? []);
    const objectiveDisabled = objectiveSpec.buttonDisabledReason
      ? [{ label: "Objective", reason: objectiveSpec.buttonDisabledReason }]
      : [];
    // Weighted keyword: when every weapon option is out (its one attack this
    // turn is spent, or this free attack drops HR), grey the Attack blade with
    // the reason instead of opening a picker of struck rows. PCs only — an NPC
    // snapshot carries no weapons (its attack items are gated per row).
    let weightedDisabled = [];
    try {
      const wReason = snap?.actorKind === "npc" ? null : weightedAttackCommandBlock({
        mainWeapon: snap?.weapon ?? null, offWeapon: snap?.offWeapon ?? null,
        virtualAttacks: snap?.virtualAttacks ?? [], grant, usedKeys: snap?.weightedUsed ?? [],
      });
      if (wReason) weightedDisabled = [{ label: "Attack", reason: wReason }];
    } catch (e) { warn("composeAction: Weighted command gate threw", e); }
    // Commands with nothing to spend them on are greyed with the reason, so
    // the player doesn't find out only after the picker opens. Skipped inside a
    // free action (its grant can make a cast free or narrow the list).
    const unavailableLabels = grant ? [] : await unavailableCommands(snap, actorUuid);
    if (externallyCancelled) break;
    const command = await waitForOctopathClick({
      director, token, combatId, actorUuid, cancelSentinel,
      unavailableLabels, snap, refreshUnavailable: !grant,
      enabledLabels: grant?.enabledLabels ?? null,
      budgetText: grant ? `${grant.sourceLabel ?? "Free"} Free Action` : null,
      // Action-gating debuffs (Frightened/Silence/…) — frozen Array<{label,
      // reason}> captured at snapshot time; the menu greys + red-stamps these.
      // A label with a per-skill exemption (skill tag ignore_gating_<ae>, e.g.
      // Rumble! under Berserk) stays OPEN; composeSkill narrows its picker to the
      // exempt skills and the GM DECLARE backstop admits only those.
      disabledLabels: [
        ...(snap?.blockedActions ?? []).filter((b) => !(snap?.gatingExemptions ?? []).some((e) => e?.label === b?.label)),
        ...ultimaDisabled, ...objectiveDisabled, ...weightedDisabled,
      ],
      showUltima: !!ultimaSpec,
    });
    if (externallyCancelled) break;
    // The player's own Cancel (free-action menu). Distinct from an external
    // cancel: the host is still waiting, so the caller has to tell it.
    if (command === null) return { cancelled: true, reason: "menu-cancelled" };

    log(`composeAction: command picked = ${command}`);

    // GM-side live recompute of the eligible pool. The `eligible` arg is
    // baked ONCE at DECLARE (turn start); a creature spawned mid-turn (dev
    // tools addCombatant, summons, etc.) is absent from that frozen list, so
    // the target picker can't see it until an F5 re-bakes DECLARE. The GM
    // client has full dCombat access, so we recompute here — AFTER the
    // interactive Octopath click, i.e. the latest point before any picker
    // opens — to pick up roster changes made while the menu was up. Players
    // (director === null) keep the broadcast bake; they don't add combatants.
    // Honors the documented contract: `eligible` is "Optional on GM (we
    // compute from dCombat directly)".
    if (director?.dCombat?.combatants?.length) {
      try {
        eligible = {
          enemies: snapshotEligibleTargetsFromDCombat(director.dCombat, snap, { category: "enemy" }),
          allies:  snapshotEligibleTargetsFromDCombat(director.dCombat, snap, { category: "ally"  }),
          // The downed, for a KO target text (see resolveTargetsForSource).
          downedEnemies: snapshotEligibleTargetsFromDCombat(director.dCombat, snap, { category: "enemy", defeated: "only" }),
          downedAllies:  snapshotEligibleTargetsFromDCombat(director.dCombat, snap, { category: "ally",  defeated: "only" }),
          // Study guard (RAW p.74) — recompute live from dCombat too, else the
          // rebuild would drop the baked value and the GM-side Study picker
          // wouldn't grey out tokens this actor already studied this fight.
          studiedTokenUuids: director.dCombat?.studiedTokensFor?.(snap.actorId) ?? [],
        };
      } catch (e) {
        warn("composeAction: GM live-eligible recompute threw — using baked list", e);
      }
    }

    let result;
    switch (command) {
      case "Attack":
        result = await withStepBack((focusValue) => composeAttack({ director, snap, token, eligible, cancelSentinel, combatId, grant, focusValue }), cancelSentinel);
        break;
      case "Guard":
        result = await composeGuard({ director, snap, eligible, cancelSentinel });
        break;
      case "Study":
        result = await composeStudy({ director, snap, eligible, cancelSentinel });
        break;
      case "Hinder":
        result = await composeHinder({ director, snap, eligible, cancelSentinel });
        break;
      case "Equipment":
        // No picks — Equipment is a free-form sheet swap; the card
        // prompts the player to drag items between slots on confirm.
        result = { cancelled: false, bundle: { command: "Equipment" } };
        break;
      case "Skill":
      case "Spell":
        result = await withStepBack((focusValue) => composeSkill({
          director, snap, eligible, cancelSentinel, focusValue,
          isSpell: command === "Spell",
          // Thread the resolved grant (already prefers the broadcast
          // freeActionGrant over the GM-only local registry) so the Spell/Skill
          // sub-picker applies the free-action cap + allow-list on the PLAYER's
          // compose chain too — the local registry is empty on a player client.
          freeActionGrant: grant,
        }), cancelSentinel);
        break;
      case "Item":
        // Item = source selection (pickItem) then the SHARED targeting, exactly
        // like Skill. After this the consumable flows through the one pipeline
        // (TARGET→COMPUTE→CONFIRM→resolveAction) with no Item-specific path.
        result = await withStepBack((focusValue) => composeItem({ director, snap, eligible, cancelSentinel, focusValue }), cancelSentinel);
        break;
      case "Objective":
        // ONE command; the picked option travels as `objectiveId` on the bundle
        // (the Item pattern), so TARGET/COMPUTE/CONFIRM/RESOLVE stay shared and
        // content can extend the list without touching the FSM.
        result = await composeObjective({ director, snap, eligible, objectiveSpec, cancelSentinel, freeActionGrant });
        break;
      case "Ultima":
        // Boss Ultima menu — ListPicker over the three Ultima actions. The
        // picked command travels as the bundle's concrete command name
        // (Domination/Escape/Recovery), so TARGET/RESOLVE/cards are shared.
        // Cancel loops back to the Octopath like any sub-picker. The GM-side
        // DECLARE backstop re-validates boss status + point affordability.
        result = await composeUltima({ director, snap, ultimaSpec, cancelSentinel });
        break;
      default:
        return { cancelled: true, reason: `unknown command: ${command}` };
    }

    if (externallyCancelled) break;

    if (result.cancelled) {
      // User cancelled a sub-picker (target / weapon mode). Loop back
      // to the Octopath so they can pick a different command. Mirrors
      // GM-side TARGET_BACK → DECLARE behavior.
      log(`composeAction: ${command} sub-picker cancelled (${result.reason ?? "?"}) — returning to Octopath`);
      continue;
    }

    return result;
  }

  return { cancelled: true, reason: "external-cancel" };
}

// Which of Skill / Spell / Item have nothing to spend them on right now —
// Array<{label, reason, tag}> for the turn menu (`tag` = the short word on the
// greyed command, `reason` = its help line). Built from the SAME lists the
// pickers open on (pickSkill / pickItem), so the menu can't disagree with
// them: no entries at all is what makes those pickers bail with a warning,
// and none affordable is a picker whose every row is disabled.
// FAILS OPEN: anything it can't read leaves the command available.
async function unavailableCommands(snap, actorUuid) {
  const out = [];
  let actor = null;
  try { actor = await fromUuid(snap?.actorUuid ?? actorUuid); } catch {}
  if (!actor) return out;
  try {
    const all = (await gatherSkillsForActor(actor)).filter((c) => !c.isReactionOnly && !c.menuHidden);
    for (const [label, type, noun] of [["Skill", "active", "skill"], ["Spell", "spell", "spell"]]) {
      const list = filterBySkillTypes(all, [type]);
      if (!list.length) out.push({ label, reason: `You have no ${noun}s to use.`, tag: "None" });
      else if (!list.some((c) => c.affordable)) {
        const short = [...new Set(list.flatMap((c) => (c.missingResources ?? []).map((m) => m.label)))];
        out.push({ label, reason: `You can't pay for any ${noun} right now${short.length ? ` (not enough ${short.join(" / ")})` : ""}.`, tag: short.length ? `Low ${short.join("/")}` : "Can't pay" });
      }
    }
  } catch (e) { warn("composeAction: skill availability check threw — leaving Skill/Spell open", e); }
  try {
    const [allUse, allCreate] = await Promise.all([gatherConsumables(actor), gatherCreatables(actor)]);
    // "Out of battle only" rows are shown greyed in the picker but never count
    // as something to do (to-do #13).
    const use = allUse.filter((c) => !c.outOfBattleOnly);
    const create = allCreate.filter((c) => !c.outOfBattleOnly);
    const ip = bearsSymbol(actor, "creation") && inBattle() ? Infinity : Number(readActorIp(actor)?.current ?? 0) || 0;   // Symbol of Creation can pay
    if (!use.length && !create.length && (allUse.length || allCreate.length)) {
      out.push({ label: "Item", reason: "Your items can only be used out of battle.", tag: "Field only" });
    } else if (!use.length && !create.length) out.push({ label: "Item", reason: "No items to use and no recipes to craft.", tag: "None" });
    else if (!use.length && !create.some((c) => Number(c.ipCost) <= ip)) {
      out.push({ label: "Item", reason: `No items to use, and not enough IP to craft (IP ${ip}).`, tag: "Low IP" });
    }
  } catch (e) { warn("composeAction: item availability check threw — leaving Item open", e); }
  return out;
}

// The open command menu on this client, so a class panel button (Pilot's
// Board / Call Vehicle) can pick an Objective option without the player going
// through Objective → list. Same bundle as the list pick; the GM re-validates
// the id at DECLARE exactly as for a list pick.
let _openMenu = null;      // { actorId, enabledLabels, finish }
let _presetObjective = null; // { actorId, id }
export function pickObjectiveFromPanel(actorId, objectiveId) {
  const m = _openMenu;
  if (!m || m.actorId !== actorId) return false;
  if (Array.isArray(m.enabledLabels) && !m.enabledLabels.includes("Objective")) return false;
  _presetObjective = { actorId, id: String(objectiveId) };
  m.finish("Objective");
  return true;
}

// Spawn TurnUI, return a Promise that resolves with the command label
// or null if cancelled. Cleans up the Octopath in either path.
function waitForOctopathClick({ director, token, combatId, actorUuid, cancelSentinel, enabledLabels = null, budgetText = null, disabledLabels = null, unavailableLabels = null, showUltima = false, snap = null, refreshUnavailable = false }) {
  return new Promise((resolve) => {
    let resolved = false;
    let hookId = null, refreshTimer = null;
    const finish = (value) => {
      if (resolved) return;
      resolved = true;
      if (hookId != null) { try { Hooks.off("updateActor", hookId); } catch {} hookId = null; }
      if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
      if (_openMenu?.finish === finish) _openMenu = null;
      try { TurnUI.despawn({ director, combatId }); } catch {}
      resolve(value);
    };
    cancelSentinel.then(() => finish(null));
    _openMenu = { actorId: actorUuid ? String(actorUuid).split(".").pop() : null, enabledLabels, finish };
    const rec = TurnUI.spawn({
      director, token, combatId, actorUuid,
      onPick: (command) => finish(command),
      enabledLabels,
      budgetText,
      disabledLabels,
      unavailableLabels,
      showUltima,
      // Passive button intentionally uses TurnUI's default — opens
      // PassiveManager locally without entering the compose chain. The
      // Octopath stays open (TurnUI.spawn doesn't auto-close on Passive
      // click) so the player can pick a real command after toggling.
    });
    // To-do #18: the Low HP / Low MP / Low IP greying was computed once when
    // the menu opened, so healing mid-turn left Skill greyed until the player
    // backed out of a command. Recompute on the acting actor's updates
    // (debounced) and repaint in place. Not inside a free action (no greying).
    const watchId = snap?.actorId ?? (actorUuid ? String(actorUuid).split(".").pop() : null);
    if (refreshUnavailable && watchId && typeof rec?.setUnavailable === "function") {
      hookId = Hooks.on("updateActor", (actor) => {
        if (resolved || actor?.id !== watchId) return;
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(async () => {
          refreshTimer = null;
          if (resolved) return;
          try {
            const list = await unavailableCommands(snap, actorUuid);
            if (!resolved) rec.setUnavailable(list);
          } catch (e) { warn("composeAction: live Low HP/MP refresh threw", e); }
        }, 150);
      });
    }
  });
}

// Player-side handler: wire IntentChannel events so that when the GM
// broadcasts MENU_OPEN { kind: "compose-action" } at this user, we run
// composeAction locally and emit ACTION_COMPOSED back when done. Also
// listens for MENU_CLOSE to cancel the in-flight chain (e.g. GM won
// the race or End-Battled).
//
// Returns an unregister function (clean up on session end if desired).
export function registerPlayerComposeActionHandler(channel, isActiveDirector = () => false) {
  // Track the current chain's cancel token + a "session id" so that a
  // MENU_OPEN arriving while a prior chain is still running can cancel
  // and replace it cleanly.
  let active = null; // { token, sessionId }

  const offOpen = channel.onMenuOpen(async (menuSpec) => {
    if (!menuSpec || menuSpec.kind !== "compose-action") return;
    // Primary GM runs the compose chain locally in state-handlers; skip here
    // to avoid spawning a duplicate Octopath on top of the local one.
    if (isActiveDirector()) return;
    if (!menuSpec.tokenUuid || !menuSpec.snap) {
      warn("compose-action MENU_OPEN: missing tokenUuid or snap");
      return;
    }

    // Cancel any in-flight chain from a previous (likely stale) MENU_OPEN.
    if (active) {
      try { active.token.cancel("superseded"); } catch {}
      active = null;
    }

    try {
      const tokenDoc = await fromUuid(menuSpec.tokenUuid);
      if (!tokenDoc) {
        warn(`compose-action MENU_OPEN: tokenDoc not found ${menuSpec.tokenUuid}`);
        return;
      }
      // Switch to the battle scene if we're not there (scene.view() is
      // player-safe — it only changes this user's viewport, not others').
      const tokenScene = tokenDoc.parent;
      if (tokenScene && tokenScene.id !== canvas?.scene?.id) {
        log(`compose-action MENU_OPEN: switching player view to ${tokenScene.name}`);
        try { await tokenScene.view(); } catch (e) { warn("scene.view threw", e); }
      }
      const token = tokenDoc.object ?? canvas?.tokens?.get(tokenDoc.id);
      if (!token) {
        warn(`compose-action MENU_OPEN: token not on canvas ${menuSpec.tokenUuid}`);
        return;
      }

      const cancelToken = makeCancelToken();
      const sessionId = foundry.utils?.randomID?.() ?? `compose-${Date.now()}`;
      active = { token: cancelToken, sessionId };

      log(`compose-action MENU_OPEN: starting local chain for ${menuSpec.snap?.name}`);
      if (!game.user?.isGM) tabAlert("compose-action", "★ Your turn");
      const result = await composeAction({
        director: null,
        snap: menuSpec.snap,
        token,
        eligible: menuSpec.eligible ?? { enemies: [], allies: [] },
        cancelSentinel: cancelToken.promise,
        combatId: menuSpec.combatId,
        actorUuid: menuSpec.actorUuid,
        // GM stamps the active free-action grant on the menuSpec —
        // the player's local freeActions singleton is empty (lives on
        // GM client), so we pass it through explicitly. Drives the
        // Octopath filter + budget label.
        freeActionGrant: menuSpec.freeActionGrant ?? null,
        // Same reasoning as `eligible`: the Objective pool is derived from world
        // Items + the battle plan, neither of which this client can see, so the
        // GM ships the resolved rows. The pick is re-validated GM-side anyway.
        objectives: menuSpec.objectives ?? null,
      });

      tabAlertClear("compose-action");
      // If the active session changed while we were composing, drop this
      // result silently — a newer MENU_OPEN superseded us.
      if (active?.sessionId !== sessionId) {
        log(`compose-action: result discarded (session ${sessionId} superseded)`);
        return;
      }
      active = null;

      if (result.cancelled) {
        log(`compose-action: cancelled (${result.reason ?? "unknown"})`);
        // The player pressed Cancel: the host's DECLARE is still awaiting this
        // user, and reads an ACTION_COMPOSED with no bundle as the cancel (a
        // free action forfeits, back to FREE_ACTION_WINDOW). Dropping it here
        // left the battle parked forever. Other reasons came FROM the host
        // (MENU_CLOSE / superseded) and need no answer.
        if (result.reason === "menu-cancelled") {
          channel.emit({ type: INTENTS.ACTION_COMPOSED, body: { bundle: null }, combatId: menuSpec.combatId });
          log("compose-action: emitted ACTION_COMPOSED (cancel)");
        }
        return;
      }

      // Emit the bundle to the GM. Falls through GM's _onIntent →
      // awaitIntent in DECLARE.onEnter (where the race resolves).
      channel.emit({
        type: INTENTS.ACTION_COMPOSED,
        body: { bundle: result.bundle },
        combatId: menuSpec.combatId,
      });
      log(`compose-action: emitted ACTION_COMPOSED (${result.bundle?.command})`);
    } catch (e) {
      warn("compose-action MENU_OPEN handler threw", e);
      if (active?.sessionId) active = null;
    }
  });

  const offClose = channel.onMenuClose((payload) => {
    if (payload?.kind && payload.kind !== "compose-action") return;
    if (active) {
      log(`compose-action MENU_CLOSE: cancelling local chain (${payload?.reason ?? "?"})`);
      try { active.token.cancel(payload?.reason ?? "menu-close"); } catch {}
      active = null;
      tabAlertClear("compose-action");
      // A GM took this turn while the player was still choosing.
      if (payload?.data?.answeredBy) notePlateAnswered({ byUserId: payload.data.answeredBy, text: "chose your action" });
    }
  });

  return () => { try { offOpen?.(); } catch {} try { offClose?.(); } catch {} };
}

// ─── Attack ──────────────────────────────────────────────────────────
//
// Pick weapon mode (when dual-equipped) → pick a single target (first
// pass; subsequent passes for two-weapon are handled by the GM FSM
// re-entering TARGET, since multi-pass logic is intertwined with
// COMPUTE/CLEANUP).
// Nox Servant: never a target of a Massive action (mirror of target-survey's gate, which a
// pre-composed pick bypasses: resolveActionTargets trusts it). `weapon` may be a snapshot
// weapon ({actionKeywords}) or an item; fail CLOSED when an entry's actor cannot be read.
function noxMassiveGate(list, { director, action = null, weapon = null } = {}) {
  const w = weapon ? { action_keywords: weapon.actionKeywords ?? weapon.action_keywords ?? weapon.system?.props?.action_keywords ?? "" } : null;
  return applyNoxMassiveGate(list, {
    action, weapon: w, isNoxServant,
    actorOf: (e) => {
      const c = (director?.dCombat?.combatants ?? []).find((x) => x.id === e?.combatantId || (e?.tokenUuid && x.tokenDoc?.uuid === e.tokenUuid));
      if (c?.actorDoc) return c.actorDoc;
      let tok = null;
      try { tok = e?.tokenUuid ? globalThis.fromUuidSync?.(e.tokenUuid) : null; } catch (_) { tok = null; }
      if (!tok?.actor) throw new Error("nox gate: actor unresolved");
      return tok.actor;
    },
  });
}

async function composeAttack({ director, snap, token, eligible, cancelSentinel, combatId, grant = null, focusValue = null }) {
  // NPC branch — actor has no equipped-weapon concept; the basic attack
  // is chosen from `snap.npcAttackItems` (items with skill_type "Attack").
  // The "weapon-mode" picker doesn't apply: NPCs don't dual-wield in BD.
  if (snap.actorKind === "npc") {
    return composeAttackNpc({ director, snap, eligible, cancelSentinel, grant, focusValue });
  }

  // A free-action grant may restrict the Attack to a weapon RANGE CLASS
  // (Counterattack: "this attack must be a melee attack"). Narrow the pool
  // BEFORE the picker opens so an illegal weapon is never offered — the same
  // reasoning as the Snared/Obscure rangeBlock below, which shows a weapon as
  // disabled rather than refusing the action after the pick. Blank = any.
  const grantLockedUuid = grant?.lockedTargetTokenUuid ?? null;
  const grantRange = String(grant?.weaponRange ?? "").trim().toLowerCase();
  const rangeOf = (w) => String(w?.range ?? "").trim().toLowerCase();
  // "melee" / "ranged", or weapon categories (Hawkeye: "bow,firearm")
  const grantCats = grantRange && !/^(melee|ranged)$/.test(grantRange) ? grantRange.split(/[\s,;]+/).filter(Boolean) : null;
  const matchesGrantRange = (w) => !grantRange || (grantCats ? !!w && grantCats.includes(String(w.weaponType ?? "").trim().toLowerCase())
    : rangeOf(w) === grantRange || !!w?.rangeChoice);

  const grantMain = matchesGrantRange(snap.weapon) ? snap.weapon : null;
  const grantOff  = matchesGrantRange(snap.offWeapon) ? snap.offWeapon : null;
  // Triple Slash: the armor-slot weapon (snapshot buildWeaponBundle).
  const grantThird = matchesGrantRange(snap.thirdWeapon) ? (snap.thirdWeapon ?? null) : null;
  // Spider's Web: the lone melee flail that may attack twice (snapshot buildWeaponBundle).
  const grantFlail = matchesGrantRange(snap.flailTwinWeapon) ? (snap.flailTwinWeapon ?? null) : null;
  const grantVirtual = (Array.isArray(snap.virtualAttacks) ? snap.virtualAttacks : [])
    .filter(matchesGrantRange);

  const hasMain = !!grantMain;
  const hasOff = !!grantOff;
  const virtualAttacks = grantVirtual;
  const hasVirtual = virtualAttacks.length > 0;
  if (grantRange && !hasMain && !hasOff && !hasVirtual) {
    ui.notifications?.warn(`${snap.name} has no ${grantCats ? grantCats.join(" or ") : grantRange} weapon for this free attack.`);
    return { cancelled: true, reason: "grant-range-no-weapon" };
  }
  if (!hasMain && !hasOff && !hasVirtual) {
    ui.notifications?.warn(`${snap.name} has no usable weapon.`);
    return { cancelled: true, reason: "no weapon" };
  }

  // Weapon mode. ALWAYS show the picker — even with a single option — so the
  // player can see/track which weapon they're attacking with (and gets a free
  // cancel). pickWeaponMode renders a one-row list fine; no auto-pick.
  const picked = await raceCancel(
    pickWeaponMode({
      director,
      mainWeapon: grantMain,
      offWeapon: grantOff,
      // A locked target forbids multi-pass: pass 2 re-enters TARGET and
      // re-prompts over every eligible enemy, which would let the second swing
      // leave the forced target. RAW: "that enemy as its ONLY target".
      // Core p.69: "You cannot use two-weapon fighting when performing a free
      // attack." Chain strikes are not free attacks and keep their passes.
      allowTwoWeapon: !!snap.canTwoWeaponFight && !grantLockedUuid && !(grant?.freeAttack && !grant?.chain),
      twoWeaponSolo: !!snap.twoWeaponSolo,
      // Triple Slash (three daggers / swords, one swing each): multi-pass, same lock-outs.
      thirdWeapon: grantThird,
      allowTriple: !!snap.canTripleAttack && !!grantThird && !grantLockedUuid && !(grant?.freeAttack && !grant?.chain),
      // Spider's Web (lone flail, two attacks under the two-weapon rules): same lock-outs.
      flailWeapon: grantFlail,
      allowFlailTwin: !!snap.canFlailTwinAttack && !!grantFlail && !grantLockedUuid && !(grant?.freeAttack && !grant?.chain),
      // A multi-attack grant is a multi-pass attack too — same lock-outs as above.
      multiAttack: (!grantLockedUuid && !(grant?.freeAttack && !grant?.chain)) ? (snap.multiAttack ?? null) : null,
      virtualAttacks,
      // Range-class lockouts (Snared / Obscure). Passed in so the picker can
      // OPEN with those weapons visible-but-disabled and red-tagged, instead of
      // the action being refused after the pick — the player needs to see WHICH
      // weapon is locked and by what, the same way Stagger/Panic stamp a blade.
      rangeBlock: {
        melee: attackRangeBlockedBy(token?.actor ?? null, "Melee"),
        ranged: attackRangeBlockedBy(token?.actor ?? null, "Ranged"),
      },
      // Weighted keyword — a row whose swing breaks "one attack per turn" or
      // "no attacks without HR" is shown disabled + stamped (GM TARGET enforces).
      modeBlock: (value) => weightedModeBlock(value, {
        mainWeapon: grantMain, offWeapon: grantOff, thirdWeapon: grantThird, flailWeapon: grantFlail, multiAttack: snap.multiAttack ?? null,
        virtualAttacks, grant, usedKeys: snap.weightedUsed ?? [],
      }),
      // Forward the cancel sentinel so the picker overlay tears
      // itself down if the race resolves against us.
      externalCancel: cancelSentinel,
      focusValue,
      // Hands full while Akromorphosis / therioforms boost unarmed strikes: a greyed row says why.
      unarmedHint: (() => { try { return unarmedHintFor(token?.actor ?? null); } catch { return null; } })(),
    }),
    cancelSentinel,
  );
  if (!picked) return { cancelled: true, reason: "weapon-mode-cancelled" };
  let attackMode = picked;
  // The picker emits a POSITIONAL index into whatever array it was handed, but
  // the GM resolves `virtual:N` against the UNFILTERED snapshot list. Handing
  // it a range-filtered array therefore re-indexes, and the GM would swing a
  // weapon the filter excluded — silently, with the card naming the wrong one.
  // Translate back to the canonical `virtualIndex` the snapshot stamps.
  let localVirtualIdx = null;
  if (attackMode.startsWith("virtual:")) {
    localVirtualIdx = Number(attackMode.slice("virtual:".length)) | 0;
    const canonical = virtualAttacks[localVirtualIdx]?.virtualIndex;
    if (Number.isInteger(canonical) && canonical >= 0) attackMode = `virtual:${canonical}`;
  }

  // Target pick.
  const enemies = eligible?.enemies ?? [];
  if (!enemies.length) {
    ui.notifications?.warn("No eligible enemy targets on this scene.");
    return { cancelled: true, reason: "no targets" };
  }

  // Melee or Ranged, per swing, for a weapon that can do both (Rocket Punch). Every swing
  // is answered here, so the second pass needs no prompt of its own on the GM.
  const swings = weaponsForMode(picked, { mainWeapon: grantMain, offWeapon: grantOff, thirdWeapon: grantThird, flailWeapon: grantFlail, multiAttack: snap.multiAttack ?? null, virtualAttacks });
  let swingRanges = null;
  if (swings.some((w) => w?.rangeChoice)) {
    swingRanges = await raceCancel(pickSwingRanges({
      director, weapons: swings, force: grantRange, externalCancel: cancelSentinel,
      rangeBlock: { melee: attackRangeBlockedBy(token?.actor ?? null, "Melee"), ranged: attackRangeBlockedBy(token?.actor ?? null, "Ranged") },
    }), cancelSentinel);
    if (!swingRanges) return { cancelled: true, reason: "weapon-range-cancelled", picked };
  }

  // Apply Covered range gate via the unified helper — preserves the
  // `.excluded` side-channel (Vanish overlay etc.). RAW Core p.70.
  // Reads the FILTERED arrays by the LOCAL index, so the range gate below and
  // the card describe the same weapon the GM will resolve.
  const chosenWeapon = localVirtualIdx != null
    ? virtualAttacks[localVirtualIdx]
    : (attackMode === "off" || attackMode === "two-weapon-off-first")
      ? grantOff
      : (attackMode === "two-weapon-flail")
        ? grantFlail   // Spider's Web: the flail may sit in either hand
        : grantMain;
  const currentWeapon = applySwingRanges([chosenWeapon], swingRanges)[0];
  // Range-class lockout (Snared blocks melee, Obscure blocks ranged) is now shown
  // INSIDE the weapon picker as a disabled, red-tagged row (see the rangeBlock
  // argument above) rather than refusing the action after the pick. A blocked row
  // can't be chosen, so reaching here means the pick was legal — this is only the
  // belt-and-braces guard for a mode that bypassed the picker (single-option
  // auto-select paths).
  {
    let blockedBy = null;
    try { blockedBy = attackRangeBlockedBy(token?.actor ?? null, currentWeapon?.range); } catch (_) {}
    if (blockedBy) {
      ui.notifications?.warn(`${blockedBy} prevents ${String(currentWeapon?.range ?? "").toLowerCase() === "melee" ? "melee" : "ranged"} attacks.`);
      return { cancelled: true, reason: "attack-range-blocked" };
    }
  }
  // 3rd arg = the attacker: a Flying attacker keeps its melee reach against
  // Flying targets (RAW), and a live `can_target_flying_with` grant is honoured
  // even when the weapon snapshot predates it.
  // Shadow Mask: a multi-target attack cannot select a `multi_offensive` bearer.
  // Hidden: a single-target attack cannot select a `single_target` bearer.
  // A two-weapon pass has lost Multi, so it is judged as the single-target attack it is (same text as the GM side).
  const attackShape = {
    isAttack: true,
    skillTargetText: String(attackMode).startsWith("two-weapon")
      ? attackPassTargetText(attackMode, currentWeapon)
      : String(currentWeapon?.skillTarget ?? ""),
  };
  // A weapon flagged `attacksAllies` (Velvet Tyrant's Discipline) may also swing at an ally (never at
  // the attacker itself). Every other weapon keeps the enemies-only pool.
  const selfUuid = token?.document?.uuid ?? token?.uuid ?? null;
  const attackPool = currentWeapon?.attacksAllies
    ? [...enemies, ...(eligible?.allies ?? []).filter((a) => a?.tokenUuid && a.tokenUuid !== selfUuid)]
    : enemies;
  const filtered = noxMassiveGate(applyAreaGate(applySingleTargetGate(applyMultiOffensiveGate(
    applyAttackRangeGate(attackPool, currentWeapon, token?.actor ?? null),
    attackShape), attackShape), attackShape), { director, weapon: currentWeapon });
  if (!filtered.length) {
    const isMelee = String(currentWeapon?.range ?? "").trim().toLowerCase() === "melee";
    ui.notifications?.warn(isMelee
      ? "All eligible enemies are Covered — pick a different action."
      : "No eligible enemy targets.");
    return { cancelled: true, reason: "no eligible targets" };
  }

  // "Must include X" taunt (must_be_targeted_by): any candidate that pins itself for
  // this weapon's range becomes a mandatory pick, while spare multi-target slots stay
  // free (distinct from "can only target"/Provoked, which restricts the whole pool).
  let attackerActorDoc = null;
  try { attackerActorDoc = await fromUuid(snap.actorUuid); } catch {}
  const mandatoryTokenUuids = collectForcedIncludeTargets(filtered, currentWeapon?.range, attackerActorDoc, provokePinKind("attack", currentWeapon))
    .map((e) => e.tokenUuid);

  // Multi-pass (two-weapon) deliberately picks only ONE target for the FIRST
  // pass — pass 2 re-enters TARGET on the GM (FSM-driven; per-pick lag for the
  // second pass — an acceptable cost since two-weapon is uncommon). A
  // single-pass attack instead honors the equipped weapon's own `skill_target`
  // (e.g. Zarg's Bow "Up to two creatures" → Multi(2)), resolved through the
  // same plan resolver the NPC-attack composer and GM-side resolveActionTargets
  // use, so the player pre-picks up to N here and the GM trusts that pre-compose.
  const isMultiPass = String(attackMode).startsWith("two-weapon");   // two-weapon, -off-first, -multi, -triple

  // Forced target from the grant (Counterattack / Counter Pass: "must have
  // that enemy as its ONLY target"). Until now lockedTargetTokenUuid was
  // honoured ONLY by the AI autopilot and the sim brain — a PLAYER composing
  // the same granted attack got the ordinary picker over the whole enemy pool,
  // so the constraint silently did not exist for the carriers that matter
  // most (Counterattack ships on the Weaponmaster class template).
  //
  // Validated against `filtered`, not taken on faith: if the locked target is
  // gone / Covered / otherwise ineligible we fall through to the normal picker
  // rather than composing an illegal action.
  const lockedUuid = grantLockedUuid;
  const lockedOk = !!lockedUuid && filtered.some((e) => e.tokenUuid === lockedUuid);
  if (lockedUuid && !lockedOk) {
    // The forced target is gone / Covered / otherwise ineligible. The grant is
    // FORFEIT, not redirected: redirecting composes an action the skill does not
    // permit and silently upgrades "attack THAT enemy" into "attack anyone".
    ui.notifications?.warn("The target of that free attack is no longer available.");
    return { cancelled: true, reason: "locked-target-unavailable" };
  }

  let targetUuids;
  if (lockedOk) {
    // No picker: the grant already decided. Falls through to the shared return
    // below so the bundle shape stays defined in exactly one place.
    targetUuids = [lockedUuid];
  } else if (isMultiPass) {
    const result = await raceCancel(
      requestTargeting({
        director, eligible: filtered, mode: "exact", count: 1,
        mandatoryTokenUuids,
        titleText: `Pick a target for ${snap.name}'s Attack`,
        // Tear down the canvas rings + banner if our race resolves
        // against us (e.g. GM committed locally while we were picking).
        externalCancel: cancelSentinel,
      }),
      cancelSentinel,
    );
    if (!result || !result.ok) {
      return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed", picked };
    }
    targetUuids = [...result.tokenUuids];
  } else {
    // Resolve the actor so the plan can evaluate any formula count (CHAR_LEVEL,
    // SL=1 without a skill, …). The weapon drives targeting — no backing skill.
    let actorDoc = null;
    try { actorDoc = await fromUuid(snap.actorUuid); } catch {}
    // A free attack's Multi rule (free_no_multi / free_multi on the grant: Cross Reaping, Spirit Cleaver) wins over the weapon's.
    const skillTargetText = grant?.noMulti ? "One creature"
      : grant?.multiTargets ? `Up to ${grant.multiTargets} creatures`
      : String(currentWeapon?.skillTarget ?? "").trim();
    const plan = resolveTargetPlan({
      actor: actorDoc, skill: null, skillTargetText,
      eligibleCount: filtered.length, round: director?.dCombat?.round ?? 0,
    });
    if (plan.mode === "random") {
      // GM-side roulette resolves the actual target; pre-compose none.
      targetUuids = [];
    } else if (plan.mode === "all") {
      targetUuids = withoutTalkShielded(filtered, actorDoc).map((e) => e.tokenUuid);
    } else {
      if (plan.capNote) ui.notifications?.info(plan.capNote);
      const result = await raceCancel(
        requestTargeting({
          director, eligible: filtered, mode: plan.mode, count: plan.count,
          mandatoryTokenUuids,
          titleText: plan.count > 1
            ? `Pick up to ${plan.count} targets for ${snap.name}'s Attack`
            : `Pick a target for ${snap.name}'s Attack`,
          externalCancel: cancelSentinel,
        }),
        cancelSentinel,
      );
      if (!result || !result.ok) {
        return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed", picked };
      }
      targetUuids = [...result.tokenUuids];
      warnTalkPick(targetUuids, actorDoc);
    }
  }

  return {
    cancelled: false,
    bundle: {
      command: "Attack",
      attackMode,
      targetUuids,
      ...(swingRanges ? { swingRanges } : {}),
    },
  };
}

// NPC Attack — NPCs have no equipped weapon. They pick from Items with
// skill_type === "Attack" (the actor's `attack_list` itemContainer).
// Bundle shape: { command: "Attack", attackMode: "npc",
//                 npcAttackItemUuid, targetUuids }
// TARGET phase builds a pseudo-weapon from the picked Item so the rest
// of the Attack pipeline (COMPUTE / CONFIRM / RESOLVE) is unchanged.
async function composeAttackNpc({ director, snap, eligible, cancelSentinel, grant = null, focusValue = null }) {
  let pickedValue = null;   // the attack picked, for a step back from targeting
  const attackItems = snap.npcAttackItems ?? [];
  if (!attackItems.length) {
    ui.notifications?.warn(`${snap.name} has no basic Attack available.`);
    return { cancelled: true, reason: "no npc attack" };
  }

  // Resolve actor doc — pickSkill needs it for cost / item-grant lookup.
  // For NPCs the cost is typically "-" but the picker still wants the
  // actor to derive resource pools.
  let actor = null;
  try { actor = await fromUuid(snap.actorUuid); } catch {}
  if (!actor) {
    ui.notifications?.warn(`Couldn't read ${snap.name}'s attacks.`);
    return { cancelled: true, reason: "no actor" };
  }

  // One attack → skip the picker, auto-select.
  // Multiple attacks (Bandit Wolf Fang+Claw, Berserker Heavy Axe+Grappled)
  // → spawn the skill-picker filtered to "attack" type.
  let pickedItemUuid = null;
  if (attackItems.length === 1) {
    pickedItemUuid = attackItems[0].uuid;
  } else {
    const pick = await raceCancel(
      pickSkill({
        director,
        actor,
        allowedSkillTypes: ["attack"],
        titleText: `Choose ${snap.name}'s Attack`,
        emptyMessage: `${snap.name} has no attack items.`,
        externalCancel: cancelSentinel,
        focusValue,
        // Show a Snared/Obscured attack disabled + rubber-stamped INSIDE the
        // menu instead of letting it be picked and then refused. The post-pick
        // gate below stays as the enforcement point — this is the explanation.
        rangeBlock: {
          melee: attackRangeBlockedBy(actor, "Melee"),
          ranged: attackRangeBlockedBy(actor, "Ranged"),
        },
      }),
      cancelSentinel,
    );
    if (!pick) return { cancelled: true, reason: "npc-attack-cancelled" };
    pickedItemUuid = pick.skillUuid;
    pickedValue = pick;
  }

  // Resolve the attack item to read its targeting + range.
  let attackItem = null;
  try { attackItem = await fromUuid(pickedItemUuid); } catch {}
  if (!attackItem) {
    ui.notifications?.error("Picked attack could not be resolved.");
    return { cancelled: true, reason: "attack-uuid-fail" };
  }

  // Range gate (Melee can't hit Covered targets, RAW Core p.70). The
  // unified helper preserves `.excluded` so AE-driven exclusions
  // (Vanish etc.) keep rendering their overlay.
  const range = String(attackItem.system?.props?.skill_range ?? "Melee");
  // Range-class gate (Snared / Obscure) — same check as the PC path above, before
  // the Covered filter so the refusal names the real reason.
  {
    let blockedBy = null;
    try { blockedBy = attackRangeBlockedBy(actor, range); } catch (_) {}
    if (blockedBy) {
      ui.notifications?.warn(`${blockedBy} prevents ${range.trim().toLowerCase() === "melee" ? "melee" : "ranged"} attacks.`);
      return { cancelled: true, reason: "attack-range-blocked" };
    }
  }
  const enemies = eligible?.enemies ?? [];
  // Attacker passed so this bare `{ range }` shape still honours the Flying
  // exceptions the PC path reads off the weapon snapshot (attacker airborne, or
  // a `can_target_flying_with` grant) — it carries no `canMeleeFlying` of its own.
  // Shadow Mask (multi_offensive) and Hidden (single_target) read the same shape.
  const npcAttackShape = { isAttack: true, skill: attackItem, skillTargetText: String(attackItem.system?.props?.skill_target ?? "") };
  const filtered = noxMassiveGate(applyAreaGate(applySingleTargetGate(
    applyMultiOffensiveGate(applyAttackRangeGate(enemies, { range }, actor), npcAttackShape),
    npcAttackShape), npcAttackShape), { director, action: attackItem });
  if (!filtered.length) {
    const isMelee = range.trim().toLowerCase() === "melee";
    ui.notifications?.warn(isMelee
      ? "All eligible enemies are Covered — pick a different action."
      : "No eligible enemy targets.");
    return { cancelled: true, reason: "no eligible targets" };
  }

  // Forced target from the grant ("with you as its single target": Ole!,
  // Berserker Showdown, Counterattack). The PC path has honoured this since the
  // Counterattack fix; a GM-driven NPC did not — it got the ordinary picker, and
  // an "All" attack item hit every enemy. Same rule as the PC path: a present
  // lock skips the plan and the picker; a lock on a target that is gone forfeits
  // the grant rather than redirecting it to anyone.
  const lockedUuid = grant?.lockedTargetTokenUuid ?? null;
  if (lockedUuid) {
    if (!filtered.some((e) => e.tokenUuid === lockedUuid)) {
      ui.notifications?.warn("The target of that free attack is no longer available.");
      return { cancelled: true, reason: "locked-target-unavailable" };
    }
    return {
      cancelled: false,
      bundle: { command: "Attack", attackMode: "npc", npcAttackItemUuid: pickedItemUuid, targetUuids: [lockedUuid] },
    };
  }

  // "Must include X" taunt (must_be_targeted_by) — pin any candidate that forces
  // inclusion for this attack's range (Apple o' Archer). Spare slots stay free.
  const mandatoryTokenUuids = collectForcedIncludeTargets(filtered, range, actor, provokePinKind("attack", attackItem))
    .map((e) => e.tokenUuid);

  // Target count. NPC attacks read the same `skill_target` text as skills
  // ("One Creature", "Up to two creatures", "All Enemy", "One Random Creature", etc.).
  const skillTargetText = String(attackItem.system?.props?.skill_target ?? "").trim();
  // Single-source target plan (mode + count + ×T affordability cap). Random is
  // resolved GM-side via the roulette picker, so we pre-compose no target.
  const plan = resolveTargetPlan({
    actor, skill: attackItem, skillTargetText,
    eligibleCount: filtered.length, round: director?.dCombat?.round ?? 0,
  });
  let targetUuids;
  if (plan.mode === "random") {
    targetUuids = [];
  } else if (plan.mode === "all") {
    targetUuids = withoutTalkShielded(filtered, actor).map((e) => e.tokenUuid);
  } else {
    if (plan.capNote) ui.notifications?.info(plan.capNote);
    const result = await raceCancel(
      requestTargeting({
        director,
        eligible: filtered,
        mode: plan.mode,
        count: plan.count,
        mandatoryTokenUuids,
        titleText: `Pick ${plan.count > 1 ? `up to ${plan.count} targets` : "a target"} for ${snap.name}'s ${attackItem.name}`,
        externalCancel: cancelSentinel,
      }),
      cancelSentinel,
    );
    if (!result || !result.ok) {
      return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed", picked: pickedValue };
    }
    targetUuids = [...result.tokenUuids];
  }

  return {
    cancelled: false,
    bundle: {
      command: "Attack",
      attackMode: "npc",
      npcAttackItemUuid: pickedItemUuid,
      targetUuids,
    },
  };
}

// ─── Study ───────────────────────────────────────────────────────────
//
// Pick one enemy creature. Open Check is rolled later on GM (INS + INS
// default). RAW Core p.74.
async function composeStudy({ director, snap, eligible, cancelSentinel }) {
  // Study guard (RAW Core p.74): tokens this actor already Studied this fight
  // (plumbed in via eligible.studiedTokenUuids — GM-side memory) are MOVED into
  // the picker's `.excluded` side-channel, so they render greyed-out + labeled
  // "Already studied" rather than being selectable. Same overlay path as the
  // Provoked / Vanish exclusions; applyStudyGuardExclusion preserves `.excluded`.
  const enemies = applyStudyGuardExclusion(eligible?.enemies ?? [], eligible?.studiedTokenUuids ?? []);
  const selectableCount = enemies.length;
  const excludedCount = Array.isArray(enemies.excluded) ? enemies.excluded.length : 0;
  if (!selectableCount) {
    ui.notifications?.warn(excludedCount
      ? "No new creatures to Study — you've already studied everyone here this fight."
      : "No creatures to Study.");
    return { cancelled: true, reason: "no targets" };
  }
  const result = await raceCancel(
    requestTargeting({
      director,
      eligible: enemies,
      mode: "exact",
      count: 1,
      titleText: `${snap.name}: pick a creature to Study`,
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!result || !result.ok) {
    return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed" };
  }
  return {
    cancelled: false,
    bundle: {
      command: "Study",
      targetUuids: [...result.tokenUuids],
    },
  };
}

// ─── Hinder ──────────────────────────────────────────────────────────
//
// Pick one opponent. GM still picks the attribute pair + DL via
// pickAttributePair (RAW: "the Game Master will determine the relevant
// Attributes based on your description"). So composeHinder only commits
// the target — TARGET state's Hinder branch will skip the target picker
// when pre-populated and still spawn the attr-pair picker GM-side.
async function composeHinder({ director, snap, eligible, cancelSentinel }) {
  const enemies = eligible?.enemies ?? [];
  if (!enemies.length) {
    ui.notifications?.warn("No opponents to Hinder.");
    return { cancelled: true, reason: "no targets" };
  }
  const result = await raceCancel(
    requestTargeting({
      director,
      eligible: enemies,
      mode: "exact",
      count: 1,
      titleText: `${snap.name}: pick an opponent to Hinder`,
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!result || !result.ok) {
    return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed" };
  }
  return {
    cancelled: false,
    bundle: {
      command: "Hinder",
      targetUuids: [...result.tokenUuids],
    },
  };
}

// `target_eligibility` filter (see the comment at the call site): keep the candidates whose own actor
// satisfies the formula. A candidate carrying baked turn facts (GM snapshot) passes them as vars, because a
// player client has no dCombat for ACTED_THIS_ROUND / TURNS_REMAINING to read. `typeof`, not `!= null`:
// the vars seam does Number(v), and Number(null) = 0 would quietly pass a `== 0` gate.
export async function filterTargetEligibility(list, { source, actor, snap, director } = {}) {
  const targetFilter = String(source?.system?.props?.target_eligibility ?? "").trim();
  if (!targetFilter || !list?.length) return list;
  const kept = [];
  for (const cand of list) {
    let candActor = null;
    try { candActor = (await fromUuid(cand.tokenUuid))?.actor ?? null; } catch { /* unresolved → drop */ }
    // Inject the CASTER as the payload source so caster-relative per-candidate
    // predicates resolve (e.g. BONDED_TO_SOURCE — "this ally is Bonded to you").
    // Caster-agnostic checks (SPECIES_IS_*, RANK_IS_*) ignore payload, so this
    // is backward-compatible with the existing Love Potion filter.
    // The candidate is also the SUBJECT (TARGET_IS_FLYING etc.) — matches the survey.
    const vars = {};
    if (typeof cand.actedThisRound === "number") vars.ACTED_THIS_ROUND = cand.actedThisRound;
    if (typeof cand.turnsRemaining === "number") vars.TURNS_REMAINING = cand.turnsRemaining;
    const r = buildSkillResolver({ actor: candActor, payload: { sourceActorUuid: actor?.uuid ?? snap?.actorUuid ?? null, subjectActorUuid: candActor?.uuid ?? null }, skill: source, round: director?.dCombat?.round ?? 0, vars });
    if (Number(evaluateFormula(targetFilter, r, 0)) > 0) kept.push(cand);
  }
  return kept;
}

// ─── Skill / Spell ───────────────────────────────────────────────────
//
// 1) Pick a skill from the actor's roster (active or spell).
// 2) Read skill_target prop to decide self vs ally vs enemy + count.
// 3) Pick targets (or auto-fill for self / "all X").
//
// Bundle: { command: "Skill"|"Spell", skillUuid, sourceItemUuid, targetUuids }
//
// Authority steps that STAY on the GM side and run after the bundle
// arrives in TARGET:
//   - cost / affordability check (parseSkillCost + checkAffordable)
//   - Vismagus alt-cost prompt
//   - actionResult freeze
//
// If the player picks a skill they can't afford, the GM rejects with a
// toast and bounces to DECLARE — same behavior as a GM-only pick.
// Shared targeting resolver for skill-shaped action SOURCES (a skill Item OR a
// skill-shaped consumable). Reads `source.system.props.skill_target`, classifies
// the eligible pool, and runs the picker — the exact logic the Skill flow uses,
// so the Item action targets identically. Returns { cancelled, targetUuids,
// reason }. `actor` is the caster doc (for SL/HAS_SKILL formula identifiers in
// the target-count resolver). `eligible` = { allies, enemies }.
export async function resolveTargetsForSource({ director, snap, actor, eligible, source, cancelSentinel, maxMpCost = null, freeOfCost = false, lockedTargetTokenUuid = null }) {
  // target_sequence skills do their multi-step picking at the TARGET phase
  // (state-handlers resolveActionTargets), NOT here in the compose pre-target.
  // Defer with empty targets so TARGET doesn't see pre-composed uuids and runs
  // the real sequence (giver → receiver) with cancel-to-menu.
  if (String(source?.system?.props?.target_sequence ?? "").trim()) {
    return { cancelled: false, targetUuids: [] };
  }
  // Preserve original case — skill_target may contain formula identifiers like
  // `HAS_SKILL_PILLAGE` matched case-sensitively. Category regex below is /i.
  // Polymorph Potions author no target: "One Ally" (drink or give) — see potionTargetText.
  const skillTargetText = potionTargetText(source, source?.system?.props?.skill_target);
  const isSelf = !skillTargetText || /^self$/i.test(skillTargetText);
  // A locked target (free spell "targeting that creature") the chosen spell
  // cannot reach is refused as a STEP BACK ("target-cancelled"), so the player
  // lands on the spell list again and picks one that can.
  const lockedName = () => {
    const all = [...(eligible?.allies ?? []), ...(eligible?.enemies ?? [])];
    return all.find((e) => e.tokenUuid === lockedTargetTokenUuid)?.name ?? "that creature";
  };
  const refuseLocked = (why) => {
    ui.notifications?.warn(`${source.name} ${why}: this free spell must target ${lockedName()}.`);
    return { cancelled: true, reason: "target-cancelled" };
  };
  if (isSelf && lockedTargetTokenUuid && lockedTargetTokenUuid !== snap.tokenUuid) {
    return refuseLocked("can only target its caster");
  }
  if (isSelf) {
    // Obvious target (self) — still enter the picker with the caster locked so
    // the player gets a confirm/cancel pass (no-consequence back-out).
    const selfEligible = [{ tokenUuid: snap.tokenUuid, tokenId: snap.tokenId, name: snap.name }];
    const r = await raceCancel(
      requestTargeting({
        director, eligible: selfEligible, mode: "exact", count: 1, lockSelection: true, healWarn: restoresHp(source),
        titleText: `${snap.name}: ${source.name} (self)`, externalCancel: cancelSentinel,
      }),
      cancelSentinel,
    );
    if (!r || !r.ok) return { cancelled: true, reason: r?.cancelled ? "target-cancelled" : "target-failed" };
    return { cancelled: false, targetUuids: [...r.tokenUuids] };
  }

  // Target side: an EXPLICIT side in skill_target wins (creature = either side;
  // enemy; ally). The action-intent heuristic is only a TIEBREAKER for
  // side-agnostic text — it must NOT override an explicit "Enemy"/"Ally". Mirrors
  // resolveActionTargets (state-handlers) exactly.
  // A KO target text (Phoenix Feather's "One KO Ally", Raise Dead's "One KO
  // Creature") picks among the DOWNED. DECLARE bakes those next to the living
  // lists (eligible.downedAllies / downedEnemies, same pool rule as the TARGET
  // survey), so a player's client — which has no dCombat — gets them too.
  const knockedOut = targetsKnockedOut(skillTargetText);
  // Revive on Undead (A2): a KO-ally revive also offers LIVING Undead / Zombie'd
  // creatures on EITHER side (captured from the living lists before the swap).
  const undeadRevive = (knockedOut && targetsKnockedOutAlly(skillTargetText))
    ? mergeUndeadRevivePool([], eligible?.allies, eligible?.enemies) : [];
  if (knockedOut) {
    eligible = { allies: eligible?.downedAllies ?? [], enemies: eligible?.downedEnemies ?? [] };
  }
  const intent = classifyActionIntent(source);
  const wantsCreature = /creature|creatures/i.test(skillTargetText);
  const wantsEnemy    = /enem/i.test(skillTargetText);
  const wantsAllyText = /\ball(?:y|ies)\b/i.test(skillTargetText);
  const side = wantsCreature ? "any"
    : wantsEnemy    ? "enemy"
    : wantsAllyText ? "ally"
    : (intent === "aid" ? "ally" : "enemy");
  let targetList = side === "any"
    ? [...(eligible?.allies ?? []), ...(eligible?.enemies ?? [])]
    : (side === "ally" ? (eligible?.allies ?? []) : (eligible?.enemies ?? []));
  if (undeadRevive.length) targetList = mergeUndeadRevivePool(targetList, undeadRevive);
  const categoryLabel = (knockedOut ? "knocked-out " : "")
    + (side === "any" ? "creatures" : (side === "ally" ? "allies" : "enemies"));

  // Optional per-candidate eligibility filter (skill prop `target_eligibility`):
  // a formula evaluated against EACH candidate's own actor; keep only the truthy
  // ones. Restricts WHO the picker offers, so an ineligible creature can't be
  // selected at all (vs an effect-level guard that fizzles after the fact).
  // Same predicate language as the effect-level targeting `target_filter`
  // (skill-targeting.js) — named differently because that one is an effect_table
  // ROW column; this is a top-level _Skill Template column ("Eligibility Filter").
  // First user: Love Potion → Humanoid non-Champions only
  // ("SPECIES_IS_HUMANOID == 1 && RANK_IS_CHAMPION == 0").
  targetList = await filterTargetEligibility(targetList, { source, actor, snap, director });

  // Melee skill vs Flying / Cover: same gate as the survey (applySkillRangeGate).
  targetList = applySkillRangeGate(targetList, { skill: source, attacker: actor, intent });
  // Shadow Mask: a multi-target offensive spell cannot select a `multi_offensive` bearer.
  targetList = applyMultiOffensiveGate(targetList, { skill: source, skillTargetText });
  // Hidden: a single-target HARMFUL skill/spell cannot select a `single_target`
  // bearer. `intent` was classified above; aid actions pass through untouched.
  targetList = applySingleTargetGate(targetList, { skill: source, skillTargetText, intent });
  // Evasion: a multi-target HARMFUL skill/spell cannot select an `area` bearer.
  targetList = applyAreaGate(targetList, { skill: source, skillTargetText, intent });
  // Nox Servant: never a Massive target (the survey's gate, mirrored for a composed pick).
  targetList = noxMassiveGate(targetList, { director, action: source });
  // Steal lock (Soul Steal / Pillage): creatures already stolen from stay on
  // screen, greyed under "Nothing to Steal", and can't be picked. Last, so the
  // `.excluded` side-channel survives (the gates above rebuild the array).
  targetList = applyStealLockExclusion(targetList, { action: source });
  const stealLockedNoneLeft = !targetList.length && targetList.showWhenNoneLeft === true;

  if (lockedTargetTokenUuid && !targetList.some((e) => e.tokenUuid === lockedTargetTokenUuid)) {
    return refuseLocked(`can't target ${lockedName()}`);
  }
  if (!targetList.length && !stealLockedNoneLeft) {
    ui.notifications?.warn(`No eligible ${categoryLabel} for ${source.name}.`);
    return { cancelled: true, reason: "no targets" };
  }

  // "Must include X" taunt (must_be_targeted_by) for a SKILL/spell: pass the skill's
  // range so a range-scoped taunt (e.g. Apple o' Archer's "ranged") does NOT pin a
  // spell, while an "any"-scoped taunt still does. Defaults to "any" (non-weapon
  // action) so only universal taunts apply here.
  const sourceRange = String(source?.system?.props?.skill_range ?? "").trim().toLowerCase() || "any";
  const mandatoryTokenUuids = collectForcedIncludeTargets(targetList, sourceRange, actor, provokePinKind(pinActionKindForSkill(source), source))
    .map((e) => e.tokenUuid);
  // The locked target is pinned like a taunt: always in, spare slots stay free.
  if (lockedTargetTokenUuid && !mandatoryTokenUuids.includes(lockedTargetTokenUuid)) {
    mandatoryTokenUuids.unshift(lockedTargetTokenUuid);
  }

  // Single-source target plan (mode + count + ×T affordability cap), shared with
  // the GM-side resolveActionTargets. Random → GM-side roulette (player sends
  // empty). "All" → enter the picker with every eligible target locked, so the
  // player gets a confirm/cancel pass before committing.
  const plan = resolveTargetPlan({
    actor, skill: source, skillTargetText,
    eligibleCount: targetList.length, round: director?.dCombat?.round ?? 0,
    // Free-action MP cap (Bimagus / Acceleration) — clamps a free ×T spell's
    // up-to-N target count so its printed MP fits the cap. Null on a normal cast.
    maxMpCost,
    freeOfCost,
  });
  if (stealLockedNoneLeft) {
    // Every creature is already stolen from: open the same picker anyway, all
    // greyed with Confirm off, so Back returns to the menu (user flow 2026-11-24).
    const r = await raceCancel(
      requestTargeting({
        director, eligible: targetList, mode: plan.mode === "up_to" ? "up_to" : "exact", count: Math.max(1, plan.count || 1),
        titleText: `${snap.name}: pick target for ${source.name}`, externalCancel: cancelSentinel,
      }),
      cancelSentinel,
    );
    return { cancelled: true, reason: r?.cancelled ? "target-cancelled" : "target-failed" };
  }
  if (plan.mode === "random") return { cancelled: false, targetUuids: [] };
  if (plan.mode === "all") {
    // Tamer "in talks" (house rule 2026-12-18): an All move from the Tamer's side skips the creature she negotiates with.
    const allList = withoutTalkShielded(targetList, actor);
    const r = await raceCancel(
      requestTargeting({
        director, eligible: allList, mode: "exact", count: allList.length, lockSelection: true, healWarn: restoresHp(source),
        titleText: `${snap.name}: ${source.name} (all ${categoryLabel})`, externalCancel: cancelSentinel,
      }),
      cancelSentinel,
    );
    if (!r || !r.ok) return { cancelled: true, reason: r?.cancelled ? "target-cancelled" : "target-failed" };
    return { cancelled: false, targetUuids: [...r.tokenUuids] };
  }

  if (plan.capNote) ui.notifications?.info(plan.capNote);
  const result = await raceCancel(
    requestTargeting({
      director,
      eligible: targetList,
      mode: plan.mode,
      count: plan.count,
      mandatoryTokenUuids,
      // An HP heal: rows it would hurt (Zombie / known Undead) get a "Heal hurts" chip.
      healWarn: restoresHp(source),
      titleText: `${snap.name}: pick target${plan.count > 1 ? "s" : ""} for ${source.name}`,
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!result || !result.ok) {
    return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed" };
  }
  if (intent === "harmful") warnTalkPick(result.tokenUuids, actor);
  return { cancelled: false, targetUuids: [...result.tokenUuids] };
}

// ─── Item ────────────────────────────────────────────────────────────
//
// Item is a skill-shaped action: pick the source (a consumable to Use or a
// recipe to Create) via pickItem — Item's "pickSkill" — then run the SHARED
// targeting (resolveTargetsForSource) off the consumable's skill_target. The
// returned bundle carries the source + use/create cost + targets; the GM's
// TARGET branch shapes the standard actionResult and everything downstream is
// the one pipeline. No Item-specific path after selection.
async function composeItem({ director, snap, eligible, cancelSentinel, focusValue = null }) {
  let actor = null;
  try { actor = await fromUuid(snap.actorUuid); } catch {}
  if (!actor) {
    ui.notifications?.warn("Couldn't read your inventory.");
    return { cancelled: true, reason: "no actor" };
  }

  // Step 1: source picker (the item menu). A `disable_action_intent` filter on
  // the actor (Charm/Domination) DIMS + labels consumables with no allowed use
  // (shown, not hidden). Map intent→reason for the dimmed-row stamp.
  const excludeIntents = new Map((snap?.disabledActionIntents ?? []).map((d) => [d.intent, d.reason]));
  const pick = await raceCancel(
    pickItem({ director, actor, externalCancel: cancelSentinel, excludeIntents, focusValue }),
    cancelSentinel,
  );
  if (!pick) return { cancelled: true, reason: "item-cancelled" };

  // Step 2: resolve the source item to read its skill_target for targeting.
  let source = null;
  try { source = await fromUuid(pick.uuid); } catch {}
  if (!source) {
    ui.notifications?.error("Chosen item could not be resolved.");
    return { cancelled: true, reason: "item-uuid-fail" };
  }

  // Step 2b: resolve the consumable's LINKED activation skill (item_skill_active).
  // That skill carries the real skill_target / intent — the consumable is just
  // the carrier. Target off it. Fall back to the item itself for already-skill-
  // shaped consumables that authored their effect onto the item (no link).
  let targetingSource = source;
  let linkedSkillUuid = null;
  try {
    linkedSkillUuid = getLinkedSkillUuid(source);
    if (linkedSkillUuid) {
      const linked = await fromUuid(linkedSkillUuid).catch(() => null);
      if (linked) targetingSource = linked;
      else warn(`composeItem: linked skill ${linkedSkillUuid} not resolvable; targeting off item`);
    }
  } catch (e) { warn("composeItem: linked-skill resolve threw", e); }

  // Step 3: shared targeting — same code Skill uses, off the activation skill.
  const tr = await resolveTargetsForSource({ director, snap, actor, eligible, source: targetingSource, cancelSentinel });
  if (tr.cancelled) return { cancelled: true, reason: tr.reason ?? "target-cancelled", picked: pick };

  return {
    cancelled: false,
    bundle: {
      command: "Item",
      skillUuid: pick.uuid,          // the consumable IS the picked source
      sourceItemUuid: pick.uuid,
      linkedSkillUuid,               // the activation skill (null = item-shaped)
      itemMode: pick.mode,           // "use" | "create"
      itemKey: pick.key,
      itemCost: pick.cost,
      targetUuids: tr.targetUuids,
    },
  };
}

async function composeSkill({ director, snap, eligible, cancelSentinel, isSpell, freeActionGrant = null, focusValue = null }) {
  // Resolve actor doc. Player has read access to their own PC's data.
  let actor = null;
  try { actor = await fromUuid(snap.actorUuid); } catch {}
  if (!actor) {
    ui.notifications?.warn(`Couldn't read your ${isSpell ? "spells" : "skills"}.`);
    return { cancelled: true, reason: "no actor" };
  }

  // Step 1: skill picker. A `disable_action_intent` filter on the actor (e.g.
  // Charm/Domination) DIMS + labels aid/neutral entries (shown, not hidden).
  // Map intent→reason so the picker can stamp the source-AE name on dimmed rows.
  const excludeIntents = new Map((snap?.disabledActionIntents ?? []).map((d) => [d.intent, d.reason]));
  // Free-action skill allow-list (Counter Pass → only Passes): when this Skill
  // compose is running inside a free action whose grant carries allowedSkillRefs,
  // restrict the menu to those skills (matched by name OR uuid). Null on a normal
  // turn or an unrestricted free action.
  // Prefer the grant threaded down from composeAction — on a PLAYER's compose
  // chain the local `freeActions` registry is empty (GM-side singleton), so the
  // broadcast grant is the ONLY source of maxMpCost / allowedSkillRefs. Falling
  // back to freeActions.get keeps the GM-local path identical. Without this, a
  // player-cast free-action spell (Bimagus, Acceleration) lost its MP cap +
  // allow-list on the client — the picker showed every spell uncapped.
  const grant = freeActionGrant ?? freeActions.get(snap.actorId);
  let allowedRefs = grant?.allowedSkillRefs ?? null;
  // Gated label with per-skill exemptions (Berserk → only Attack, but Rumble! is
  // tagged ignore_gating_berserk): the blade was left open, so restrict the menu
  // to the exempt skills — intersected with any free-action allow-list.
  const gateLabel = isSpell ? "Spell" : "Skill";
  const gatingEx = (snap?.blockedActions ?? []).some((b) => b?.label === gateLabel)
    ? (snap?.gatingExemptions ?? []).find((e) => e?.label === gateLabel) ?? null
    : null;
  if (gatingEx) {
    const exRefs = [...(gatingEx.refs ?? [])];
    if (Array.isArray(allowedRefs) && allowedRefs.length) {
      const want = new Set(allowedRefs.map((r) => String(r ?? "").trim().toLowerCase()));
      allowedRefs = exRefs.filter((u, i) => want.has(String(u).toLowerCase()) || want.has(String(gatingEx.names?.[i] ?? "")));
    } else {
      allowedRefs = exRefs;
    }
    if (!allowedRefs.length) {
      ui.notifications?.warn(`${gatingEx.reason}: cannot use the ${gateLabel} action.`);
      return { cancelled: true, reason: "gated" };
    }
  }
  // Free-action MP cap (Acceleration → spells ≤ 10 MP). Spell-only: a Skill/Active
  // free action carries no spell-cost cap. Null on a normal turn or uncapped grant.
  const maxMpCost = isSpell ? (grant?.maxMpCost ?? null) : null;
  const pick = await raceCancel(
    pickSkill({
      director,
      actor,
      allowedSkillTypes: isSpell ? ["spell"] : ["active"],
      titleText: isSpell ? "Choose a Spell" : "Choose a Skill",
      emptyMessage: isSpell
        ? `${actor.name ?? "Combatant"} knows no spells.`
        : `${actor.name ?? "Combatant"} has no Active skills available.`,
      externalCancel: cancelSentinel,
      excludeIntents,
      allowedRefs,
      maxMpCost,
      // Bimagus grants its two spells free_of_cost. Without this the picker
      // gates a free cast on MP the caster never spends — at low MP it disabled
      // every spell, and with substitutions live it offered to burn HP for a
      // spell that was already free.
      freeOfCost: grant?.freeOfCost === true,
      focusValue,
    }),
    cancelSentinel,
  );
  if (!pick) {
    return { cancelled: true, reason: "skill-cancelled" };
  }

  // Step 2: resolve the skill doc — needed to read skill_target.
  let skill = null;
  try { skill = await fromUuid(pick.skillUuid); } catch {}
  if (!skill) {
    ui.notifications?.error("Picked skill could not be resolved.");
    return { cancelled: true, reason: "skill-uuid-fail" };
  }

  // Step 3: targeting — shared with the Item action via resolveTargetsForSource
  // (classify skill_target → eligible pool → picker). Identical behavior to the
  // prior inline block, now reused so Item targets exactly like Skill.
  // Pass the free-action MP cap (isSpell-gated, same as the picker) so a free ×T
  // spell auto-clamps its target count to fit the cap during targeting.
  // A free SPELL granted with a locked target must target that creature
  // (Paladin Armor: "a non-offensive spell targeting that creature"). Spell only:
  // the one Skill grant with a lock, Counter Pass, has a conditional rule ("if
  // the Pass targets an enemy …") this does not model, so Skills keep the
  // ordinary picker.
  const lockedTargetTokenUuid = isSpell ? (grant?.lockedTargetTokenUuid ?? null) : null;
  const tr = await resolveTargetsForSource({ director, snap, actor, eligible, source: skill, cancelSentinel, maxMpCost, freeOfCost: grant?.freeOfCost === true, lockedTargetTokenUuid });
  if (tr.cancelled) {
    return { cancelled: true, reason: tr.reason ?? "target-cancelled", picked: pick };
  }
  const targetUuids = tr.targetUuids;

  return {
    cancelled: false,
    bundle: {
      command: isSpell ? "Spell" : "Skill",
      skillUuid: pick.skillUuid,
      sourceItemUuid: pick.sourceItemUuid ?? null,
      targetUuids,
    },
  };
}

// ─── Guard ───────────────────────────────────────────────────────────
//
// Optional Cover ally pick — the guarder always gets Resistance +
// Opposed Check +2 to themselves (handled in COMPUTE); if they also
// pick an ally, that ally gets the Cover effect. RAW Core p.70.
//
// "Skip Cover" → bundle.coverTokenUuid = null (guard self only).
// Picked ally → bundle.coverTokenUuid = ally's tokenUuid.
async function composeGuard({ director, snap, eligible, cancelSentinel }) {
  const allAllies = eligible?.allies ?? [];
  const allies = allAllies.filter((a) => a.tokenUuid !== snap.tokenUuid);
  // When the guarder is the ONLY creature on their side, there's no ally to
  // Cover — but rather than silently auto-skipping the targeting step (the old
  // requestTargeting empty-eligible shortcut), still SHOW a targeting overlay
  // with the guarder ringed + locked, so the player gets a visible confirm pass
  // for the self-only Guard. A self pick can never be a Cover target → null.
  const selfOnly = allies.length === 0;
  const selfEntry = allAllies.find((a) => a.tokenUuid === snap.tokenUuid)
    ?? { tokenUuid: snap.tokenUuid, tokenId: snap.tokenId, name: snap.name };
  const result = await raceCancel(
    requestTargeting({
      director,
      eligible: selfOnly ? [selfEntry] : allies,
      mode: "exact",
      count: 1,
      lockSelection: selfOnly,
      titleText: selfOnly
        ? `${snap.name}: Guard (no ally to Cover)`
        : `${snap.name}: pick an ally to Cover (optional)`,
      cancelLabel: "Cancel Guard",
      secondaryAction: { label: "Skip Cover", value: "skip" },
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!result || !result.ok) {
    return { cancelled: true, reason: result?.cancelled ? "target-cancelled" : "target-failed" };
  }
  const picked = (result.skipped || result.tokenUuids.length === 0)
    ? null
    : result.tokenUuids[0];
  // Self is never a Cover target — a self/locked confirm means self-only Guard.
  const coverTokenUuid = (picked && picked !== snap.tokenUuid) ? picked : null;
  return {
    cancelled: false,
    bundle: {
      command: "Guard",
      coverTokenUuid,
    },
  };
}

// ─── Ultima (Boss/Villain) ───────────────────────────────────────────
//
// One picker over the three Ultima actions (Domination / Escape /
// Recovery) — the boss-side twin of the Skill picker. Rows come pre-baked
// from buildUltimaMenuSpec (costs + per-row shortfall reasons); a disabled
// row stays visible with its reason appended so the GM can see WHY (mirrors
// the dimmed-entry style of the intent-filtered skill picker).
// Objective picker. Deliberately unlike composeUltima in ONE respect: the picked
// row does NOT become the bundle's command. The command stays "Objective" and the
// choice rides `objectiveId`, so a runtime-granted option needs no FSM branch of
// its own. The GM re-derives and re-validates that id against the live actor at
// DECLARE before anything is spent — a player client's bundle is never trusted.
async function composeObjective({ director, snap, eligible = null, objectiveSpec, cancelSentinel, freeActionGrant = null }) {
  const rows = objectiveSpec?.rows ?? [];
  if (!rows.length) {
    ui.notifications?.info(`${snap?.name ?? "This creature"} has no Objective actions available.`);
    return { cancelled: true, reason: "no objectives" };
  }
  // A panel button already named the option (pickObjectiveFromPanel): take it
  // when it is open; a closed one says why and falls back to the list.
  const preset = _presetObjective; _presetObjective = null;
  if (preset) {
    const row = rows.find((r) => r.id === preset.id);
    if (row && !row.disabledReason) return await objectiveBundle({ director, snap, eligible, cancelSentinel, row });
    ui.notifications?.warn(row ? `${row.name}: ${row.disabledReason}` : "That option is not available now.");
  }
  // Inside a free action the option does not use the action, whatever its text opens with.
  const { stripUsesYourAction } = freeActionGrant ? await import("./skill-effects.js") : {};
  const descOf = (r) => (stripUsesYourAction ? stripUsesYourAction(r.desc) : r.desc);
  const picked = await raceCancel(
    pickFromList({
      director,
      title: "Objective Actions",
      crumb: "Objective",
      verb: "Choose",
      subtitle: `${snap.name} • ${freeActionGrant ? "free action" : "costs your action"}`,
      width: 460,
      options: rows.map((r) => ({
        value: r.id,
        primary: r.name,
        secondary: r.disabledReason
          ? `${stripHtml(descOf(r))} <span style="color:#c81010; font-weight:800;">— ${r.disabledReason}</span>`
          : stripHtml(descOf(r)),
        imageUrl: r.img,
        badge: r.cost || undefined,
        disabled: !!r.disabledReason,
        tooltip: descOf(r) || undefined,
      })),
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!picked) return { cancelled: true, reason: "objective-cancelled" };
  return await objectiveBundle({ director, snap, eligible, cancelSentinel, row: rows.find((r) => r.id === picked) ?? { id: picked } });
}

// An option that names a target ("One creature": Negotiate) is picked HERE, on the acting
// player's own client, like a Skill. Left to TARGET, the GM-side picker opened on the GM's
// screen and the player's turn hung (Tamer demo 2026-12-18). Self / all / untargeted options
// keep the old path (no targets travel; TARGET resolves them without a pick). The GM still
// re-validates the targets (resolveActionTargets usingPreComposed + the option's own check).
const OBJ_NO_PICK = /^(?:-|none|self|)$|\ball\b/i;
async function objectiveBundle({ director, snap, eligible, cancelSentinel, row }) {
  const bundle = { command: "Objective", objectiveId: row.id };
  let item = null;
  try { item = row.uuid ? (fromUuidSync(row.uuid) ?? await fromUuid(row.uuid)) : null; } catch { item = null; }
  const text = String(item?.system?.props?.skill_target ?? "").trim();
  if (!item || OBJ_NO_PICK.test(text) || !eligible) return { cancelled: false, bundle };
  let actor = null;
  try { actor = await fromUuid(snap.actorUuid); } catch { /* optional */ }
  const tr = await resolveTargetsForSource({ director, snap, actor, eligible, source: item, cancelSentinel });
  if (tr.cancelled) return { cancelled: true, reason: tr.reason ?? "target-cancelled" };
  // The option's own eligibility (Negotiate: species / rank / never-listens), said on
  // THIS client: refused at TARGET, the reason toasted on the GM's screen only.
  try {
    const { tamerCheckOverride } = await import("../tamer/tamer-check.js");
    const ck = tamerCheckOverride(row.id, actor, tr.targetUuids ?? []);
    if (ck?.error) { ui.notifications?.warn(ck.error); return { cancelled: true, reason: "target-cancelled" }; }
  } catch (e) { warn("objectiveBundle: eligibility check threw", e); }
  if (tr.targetUuids?.length) bundle.targetUuids = [...tr.targetUuids];
  return { cancelled: false, bundle };
}

// Option descriptions are authored as CSB rich text. The picker's `secondary`
// slot is a single line, so flatten the markup rather than letting a <p> or a
// <ul> break the row's layout. `tooltip` still gets the full HTML.
function stripHtml(html) {
  const s = String(html ?? "");
  if (!s) return "";
  return s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

async function composeUltima({ director, snap, ultimaSpec, cancelSentinel }) {
  const rows = ultimaSpec?.rows ?? [];
  if (!rows.length) return { cancelled: true, reason: "no ultima spec" };
  const picked = await raceCancel(
    pickFromList({
      director,
      title: "Ultima Actions",
      crumb: "Ultima",
      verb: "Choose",
      subtitle: `${snap.name} • Ultima Points: ${ultimaSpec.ultimaPoints} • Dominance: ${ultimaSpec.dominancePoints}`,
      width: 420,
      options: rows.map((r) => ({
        value: r.command,
        primary: r.command,
        secondary: r.disabledReason
          ? `${r.desc} <span style="color:#c81010; font-weight:800;">— ${r.disabledReason}</span>`
          : r.desc,
        imageUrl: r.icon,
        badge: r.cost,
        badgeTone: r.command === "Domination" ? "danger" : undefined,
        disabled: !!r.disabledReason,
      })),
      externalCancel: cancelSentinel,
    }),
    cancelSentinel,
  );
  if (!picked) return { cancelled: true, reason: "ultima-cancelled" };
  return { cancelled: false, bundle: { command: picked } };
}
