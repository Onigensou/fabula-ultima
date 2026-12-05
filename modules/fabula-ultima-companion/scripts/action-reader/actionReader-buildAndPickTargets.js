/* ========================================================================== *
 * ActionReader Build And Pick Targets
 * -------------------------------------------------------------------------- *
 * Module-compatible target builder and picker for the ActionReader pipeline.
 *
 * Suggested file path:
 *   scripts/action-reader/actionReader-buildAndPickTargets.js
 *
 * Purpose:
 *   1. Build legal target candidates from the current scene.
 *   2. Apply dynamic relation logic based on the performer's disposition.
 *   3. Use enmity-weighted randomization when a subset must be chosen.
 *   4. Store chosen targets in context.chosenTargets.
 *
 * Notes:
 *   - "Creature" is treated as opposing-side targets for this GM enemy AI flow.
 *   - "Exact X" requires at least X legal targets.
 *   - "Up to X" will choose the maximum legal count up to X — but never more
 *     targets than the performer can PAY for when the cost scales per target
 *     ("30 x T MP"). See affordableTargetCap.
 *
 * Usage:
 *   import {
 *     buildAndPickActionReaderTargets,
 *     registerActionReaderBuildAndPickTargets
 *   } from "./actionReader-buildAndPickTargets.js";
 * ========================================================================== */

import { getMaxActionTargets } from "../battle-director/snapshot.js";
import { cleansableDebuffCount } from "../battle-director/ae-cleanse-rules.js";
import { ActionReaderCore as AR } from "./actionReader-core.js";
import { ActionReaderDebug as ARD } from "./actionReader-debug.js";

export const ACTION_READER_BUILD_AND_PICK_TARGETS_VERSION = "1.0.0";
export const ACTION_READER_BUILD_AND_PICK_TARGETS_STAGE = "BuildAndPickTargets";

/* A target_eligibility naming one of these is an action written to reach a
   battlefield object, so its pool may hold one (see the survey block below). */
const OBJECT_OPT_IN = /\b(?:TARGET_COUNTDOWN|TARGET_IS_CONFLICT_OBJECT_\w+)\b/;

/**
 * Every target-focus mode this picker understands, as dropdown options
 * ({ key, value }). The NPC sheet's `action_pattern_target_focus` select must
 * offer each, or CSB re-stamps an authored row to its first option the first
 * time the sheet is saved; csb-extensions/csb-pattern-condition-options.js widens
 * that select to this list at render (no document is written).
 */
// Node-test seam (shared/target-block-drift.test.mjs): the pool builder, not part of the runtime API.
export const _poolTestSeam = { getCandidatePool: (...a) => getCandidatePool(...a), normalizeSceneToken: (...a) => normalizeSceneToken(...a) };

/**
 * `highest_current_hp` — a STRICT pick of the candidate with the most CURRENT HP (not the
 * weighted `highest_hp` bias). Ties go to the highest Max HP, then the pool's existing
 * order, so the result is one candidate. A 0-HP candidate never wins; if every candidate is
 * at 0 the pool is returned untouched (fail-open, nothing to rank). Empty stays empty.
 * Pure: exported for node tests.
 */
export function narrowToHighestCurrentHp(candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  let best = null;
  for (const c of list) {
    const cur = AR.toNumber(c?.hpCurrent, 0);
    if (cur <= 0) continue;
    const max = AR.toNumber(c?.hpMax, 0);
    if (!best || cur > best.cur || (cur === best.cur && max > best.max)) best = { c, cur, max };
  }
  return best ? [best.c] : list;
}

/**
 * `most_cleansable_debuffs` — a STRICT pick of the candidate holding the most debuffs a cleanse can take
 * (ae-cleanse-rules: Virus and persistent clocks do not count). Candidates with none are dropped, so an
 * ally with nothing to cleanse is never the pick; if nobody has one the pool comes back EMPTY and the
 * action finds no legal target (the feasibility fallback re-picks another action). Ties keep pool order.
 * The Fairy's Purifying Glow (user 2026-12-05). Pure: exported for node tests; `countOf` reads a candidate.
 */
export function narrowToMostCleansable(candidates, countOf) {
  const list = Array.isArray(candidates) ? candidates : [];
  let best = null;
  for (const c of list) {
    const n = Number(countOf?.(c)) || 0;
    if (n <= 0) continue;
    if (!best || n > best.n) best = { c, n };
  }
  return best ? [best.c] : [];
}

export function patternTargetFocusOptions() {
  return [
    { key: "auto", value: "Auto" },
    { key: "by_affinity", value: "By Affinity" },
    { key: "lowest_hp", value: "Lowest HP" },
    { key: "highest_hp", value: "Highest HP" },
    { key: "highest_max_hp", value: "Highest Max HP" },
    { key: "highest_current_hp", value: "Highest Current HP" },
    { key: "lowest_hp_pct", value: "Lowest HP % (always)" },
    { key: "most_cleansable_debuffs", value: "Most cleansable debuffs (always)" },
    { key: "squishy", value: "Squishy" },
    { key: "burn_spread", value: "Burn Spread" },
    { key: "burn_focus", value: "Burn Focus" },
    { key: "status_focus", value: "Status Focus — aim at holders of Focus Status" },
    { key: "status_avoid", value: "Status Avoid — aim at NON-holders of Focus Status" },
    { key: "affinity_buff_focus", value: "Affinity Buff Focus" },
  ];
}

function getModuleApiContainer(moduleId) {
  const module = game.modules.get(moduleId);
  if (!module) return null;

  module.api ??= {};
  module.api.ActionReader ??= {};
  return module.api.ActionReader;
}

/* -------------------------------------------------------------------------- */
/* Internal helpers                                                           */
/* -------------------------------------------------------------------------- */

function getPerformerTokenDocument(context) {
  return context?.performer?.tokenDocument ?? AR.getTokenDocument(context?.performer?.token) ?? null;
}

function getPerformerActor(context) {
  return context?.performer?.actor ?? context?.actorData?.actor ?? null;
}

function getPerformerDisposition(context) {
  return context?.performer?.disposition ?? AR.getTokenDisposition(getPerformerTokenDocument(context));
}

function getTargetRule(context) {
  return context?.targetRule ?? null;
}

function getParticipantTokens(context = null) {
  // The shared participant pool, NOT every placeable: the candidate list and the
  // pattern's counts must be the same set, or a rule chooses an action against a
  // roster the targeting then does not honour. See AR.participantTokens().
  return AR.participantTokens(context);
}

function normalizeSceneToken(tokenLike, performerTokenId = null, { allowObject = false, aiEnemyObjects = false, performerActor = null, performerTokenDoc = null } = {}) {
  const token = tokenLike?.object ?? tokenLike ?? null;
  const tokenDocument = AR.getTokenDocument(token);
  const actor = AR.getTokenActor(token);

  if (!tokenDocument || !actor) return null;
  // A Guest is never anybody ELSE'S target. Dropping it at normalization keeps it
  // out of every downstream path at once — relation filtering, focus weighting,
  // the Burn-spread override — instead of one filter per exit. The performer is
  // exempt: a guest must still be able to see itself, or a Self-targeted skill
  // would be dropped as infeasible with a plausible-looking reason.
  const isPerformer = performerTokenId && tokenDocument.id === performerTokenId;
  // `aiEnemyObjects`: an "All enemies" pool, where an opted-in battlefield object
  // (AR.isAiEnemyObject: a Soul Fragment) is an ordinary candidate; the relation
  // filter / survey still decides its side.
  if (!isPerformer && !allowObject && AR.isUntargetableActor(actor, { asAiEnemy: aiEnemyObjects })) return null;
  // `cannot_be_targeted_by: "opponent"` (Nox Servant): dropped for a performer that is an
  // opponent of the holder (natural side or Charm override). FAIL CLOSED: an unresolved
  // performer reads as "unknown", and the mirror refuses a holder of the block for it.
  if (!isPerformer && AR.isOpponentBlockedFor(actor, tokenDocument, performerActor ?? null, performerTokenDoc)) return null;

  const disposition = AR.getTokenDisposition(tokenDocument);
  const hp = AR.getResourcePair(actor, AR.keys.hpCurrent, AR.keys.hpMax);
  const defenses = AR.getActorDefenses(actor);

  return {
    token: token ?? tokenDocument?.object ?? null,
    tokenDocument,
    actor,
    tokenId: tokenDocument.id ?? null,
    actorId: actor.id ?? null,
    tokenName: AR.getTokenName(token ?? tokenDocument),
    actorName: AR.getActorName(actor),
    disposition,
    side: AR.getDispositionSide(disposition),
    enmity: AR.getActorEnmity(actor, 100),
    // Targeting-intelligence fields (used by focus weighting)
    hpPercent: AR.toInteger(hp?.percent, 100),
    hpCurrent: AR.toInteger(hp?.current, 0),
    hpMax: AR.toInteger(hp?.max, 0),
    def: AR.toNumber(defenses?.def, 0),
    mdef: AR.toNumber(defenses?.mdef, 0),
    statusNames: AR.getEffectNames(actor).map(n => AR.normalizeText(n)).filter(Boolean),
    affinityMap: AR.getActorAffinityMap(actor),
    uuid: tokenDocument.uuid ?? actor.uuid ?? null
  };
}

function getCandidatePool(context, options = {}) {
  const explicitTokens = Array.isArray(options?.sceneTokens) ? options.sceneTokens : null;
  const rawTokens = explicitTokens ?? getParticipantTokens(context);
  const performerTokenDoc = getPerformerTokenDocument(context);
  const performerTokenId = performerTokenDoc?.id ?? null;
  const performerActor = getPerformerActor(context);

  const normalized = rawTokens
    .map((t) => normalizeSceneToken(t, performerTokenId, { performerActor, performerTokenDoc, aiEnemyObjects: options?.aiEnemyObjects === true }))
    .filter(Boolean);

  const seen = new Set();
  const deduped = [];

  for (const entry of normalized) {
    const key = entry.tokenId || entry.actorId || entry.uuid;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(entry);
  }

  return deduped;
}

function resolveRelationToPerformer(candidateDisposition, performerDisposition) {
  if (AR.isSameSide(candidateDisposition, performerDisposition)) return "ally";
  if (AR.isOpposingSide(candidateDisposition, performerDisposition)) return "enemy";

  const side = AR.getDispositionSide(candidateDisposition);
  if (side === AR.sideKeys.NEUTRAL) return "neutral";
  if (side === AR.sideKeys.SECRET) return "secret";

  return "other";
}

function decorateCandidate(entry, context) {
  const performerTokenDocument = getPerformerTokenDocument(context);
  const performerDisposition = getPerformerDisposition(context);

  const isSelf = Boolean(
    performerTokenDocument &&
    entry?.tokenId &&
    performerTokenDocument.id === entry.tokenId
  );

  const relationToPerformer = resolveRelationToPerformer(entry.disposition, performerDisposition);

  return {
    ...entry,
    isSelf,
    relationToPerformer,
    performerDisposition,
    performerSide: AR.getDispositionSide(performerDisposition)
  };
}

/*
 * Field objects (actor flag `fieldObject`, Deva's Missile Fists, user rule 2026-11-28): a thing on the field
 * that still acts and can be broken, but is not a creature. An AI action that deals damage may pick it (an
 * ally's attack can break a fist); an action that deals none (King Gorger's Element Gorge, a heal, a buff,
 * a status) never wastes itself on it. Unlike `bdObject` (battlefield-object.js: no turns, never an AI
 * target at all), so the two flags are separate. Same zero-imports reading: the flag is the contract.
 */
export function isFieldObjectActor(actor) {
  return actor?.flags?.["fabula-ultima-companion"]?.fieldObject === true;
}
export function actionDealsDamage(props) {
  if (!props) return false;
  if (AR.normalizeText(props.skill_type) === "attack") return true;
  if (props.isOffensiveSpell === true || String(props.isOffensiveSpell).toLowerCase() === "true") return true;
  const rows = Object.values(props.effect_table ?? {});
  return rows.some((r) => r && r.$deleted !== true && AR.normalizeText(r.effect_kind) === "deal_damage");
}
function buildDecoratedCandidates(context, options = {}) {
  const all = getCandidatePool(context, options).map(entry => decorateCandidate(entry, context));
  const chosen = context?.chosenAction ?? null;
  if (!chosen) return all;
  const props = chosen?.itemSnapshot?.props ?? chosen?.item?.system?.props ?? null;
  if (actionDealsDamage(props)) return all;
  return all.filter((c) => c.isSelf || !isFieldObjectActor(c.actor));
}

function filterCandidatesByRule(context, candidates, targetRule, options = {}) {
  const relation = AR.toString(targetRule?.relation, "creature");
  const includeSelfInAlly = options?.includeSelfInAlly !== false;

  switch (relation) {
    case "self":
      return candidates.filter(candidate => candidate.isSelf);

    case "ally":
      return candidates.filter(candidate => {
        if (candidate.relationToPerformer !== "ally") return false;
        if (!includeSelfInAlly && candidate.isSelf) return false;
        return true;
      });

    case "enemy":
      return candidates.filter(candidate => candidate.relationToPerformer === "enemy");

    case "neutral":
      return candidates.filter(candidate => candidate.relationToPerformer === "neutral");

    case "secret":
      return candidates.filter(candidate => candidate.relationToPerformer === "secret");

    case "creature":
    default:
      // Per project rule: for this AI flow, "Creature" should fetch opposing-side targets.
      return candidates.filter(candidate => candidate.relationToPerformer === "enemy");
  }
}

/* -------------------------------------------------------------------------- */
/* Target focus (#2): affinity / HP / defense-aware weighting                 */
/* -------------------------------------------------------------------------- */

/*
 * Build the focus context from the chosen action:
 *   - damageType    ("fire", "ice", ...) from the item's type_damage
 *   - defenseTarget ("def" | "mdef")
 *   - focus mode    from the optional action_pattern_target_focus column on
 *                   the chosen pattern row ("" => "auto")
 */
function getFocusContext(context) {
  const chosen = context?.chosenAction ?? null;
  const props = chosen?.itemSnapshot?.props ?? chosen?.item?.system?.props ?? {};
  const focusRaw = AR.normalizeText(chosen?.row?.raw?.[AR.keys.actionPatternTargetFocusKey] ?? "");
  const focusStatus = AR.toString(chosen?.row?.raw?.[AR.keys.actionPatternFocusStatusKey] ?? "", "").trim();

  return {
    damageType: AR.normalizeDamageType(props?.[AR.keys.typeDamage]),
    defenseTarget: AR.getItemDefenseTarget(props),
    focus: focusRaw || "auto",
    focusStatus
  };
}

/*
 * Which status a status_focus / status_avoid row is about. Two accepted shapes:
 *
 *   focus = "status_focus"          + focusStatus = "Grappled"   ← author this
 *   focus = "status_focus:Grappled"                              ← inline form
 *
 * The paired form is the one to author. Target Focus is a CSB *select*, and an
 * inline colon value is not one of its options, so opening the sheet reverts it
 * to the fallback — the exact regression that silently un-did Dryad's
 * burn_spread twice. The inline form is still parsed so a script-authored row
 * (and the shape this started life in) keeps working.
 *
 * The status name is matched case-insensitively downstream by getEffectStackCount.
 */
function parsePrefixedFocus(focusCtx, prefix) {
  const raw = AR.toString(focusCtx?.focus, "").trim();
  const head = raw.includes(":") ? raw.slice(0, raw.indexOf(":")).trim() : raw;
  if (head.toLowerCase() !== prefix) return null;
  const inline = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1).trim() : "";
  return inline || AR.toString(focusCtx?.focusStatus, "").trim() || null;
}

function parseStatusFocus(focusCtx) { return parsePrefixedFocus(focusCtx, "status_focus"); }
function parseStatusAvoid(focusCtx) { return parsePrefixedFocus(focusCtx, "status_avoid"); }
/* `affinity_buff_focus:<elements>` — the targeting twin of the
   `enemy_has_affinity_buff` condition, so a single-target strip spell lands on
   the creature that actually warded itself rather than a random victim. */
function parseAffinityBuffFocus(focusCtx) { return parsePrefixedFocus(focusCtx, "affinity_buff_focus"); }

function affinityMultiplier(candidate, damageType) {
  if (!damageType) return 1;
  const code = AR.toString(candidate?.affinityMap?.[damageType], "NA").toUpperCase();
  switch (code) {
    case "VU": return 2.0;   // vulnerable -> strongly prefer
    case "RS": return 0.5;   // resistant -> avoid
    case "IM": return 0.05;  // immune -> almost never
    case "AB": return 0.02;  // absorb (heals them) -> effectively never
    default: return 1.0;     // normal
  }
}

function hpBias(candidate, kind) {
  const pct = AR.clamp(AR.toNumber(candidate?.hpPercent, 100), 0, 100) / 100;
  switch (kind) {
    case "low": return 0.2 + (1 - pct) * 1.8;   // 0.2 .. 2.0, favor wounded
    case "high": return 0.2 + pct * 1.8;        // favor healthy
    case "mildLow": return 0.8 + (1 - pct) * 0.6; // 0.8 .. 1.4, gentle finish bias
    default: return 1;
  }
}

function squishyBias(candidate, defenseTarget) {
  const value = defenseTarget === "mdef"
    ? AR.toNumber(candidate?.mdef, 10)
    : AR.toNumber(candidate?.def, 10);
  // Lower defense -> higher weight. Clamped to a sane band.
  return AR.clamp(20 / (value + 5), 0.3, 2.5);
}

/* Combined per-candidate selection weight, blended onto the enmity base. */
function focusWeightFor(candidate, focusCtx) {
  const mode = focusCtx?.focus || "auto";
  let weight = Math.max(0.01, AR.toNumber(candidate?.enmity, 1));

  const useAffinity = mode === "auto" || mode === "by_affinity";
  if (useAffinity && focusCtx?.damageType) {
    let mult = affinityMultiplier(candidate, focusCtx.damageType);
    if (mode === "by_affinity") mult = Math.pow(mult, 1.5); // sharper emphasis
    weight *= mult;
  }

  if (mode === "lowest_hp") weight *= hpBias(candidate, "low");
  else if (mode === "highest_hp") weight *= hpBias(candidate, "high");
  else if (mode === "auto") weight *= hpBias(candidate, "mildLow");

  if (mode === "squishy") weight *= squishyBias(candidate, focusCtx?.defenseTarget);

  return Math.max(0.001, weight);
}

/*
 * Creature-wide, Burn-aware target selection (overrides relation filtering).
 *   - "burn_spread": pick at random among creatures (excl. self) that have Burn.
 *   - "burn_focus":  pick the creature(s) (excl. self) with the most Burn stacks
 *                    (random tiebreak among the top).
 * Pool is ALL dispositions except the performer (ally + enemy + neutral).
 */
function selectBurnFocusTargets(allCandidates, mode, targetRule) {
  const pool = (Array.isArray(allCandidates) ? allCandidates : []).filter(c => !c.isSelf);
  if (!pool.length) {
    return { ok: false, chosenTargets: [], reason: "No creature (other than self) to target." };
  }

  const count = Math.max(1, AR.toInteger(targetRule?.count, 1));
  const withStacks = pool.map(c => ({ c, stacks: AR.getEffectStackCount(c.actor, "Burn") }));

  if (mode === "burn_spread") {
    const holders = withStacks.filter(x => x.stacks >= 1).map(x => x.c);
    if (!holders.length) {
      return { ok: false, chosenTargets: [], reason: "No creature has Burn for burn_spread." };
    }
    const chosen = AR.weightedPickMany(holders, Math.min(count, holders.length), () => 1);
    return { ok: chosen.length > 0, chosenTargets: chosen,
      reason: `burn_spread selected ${chosen.length} Burn-holder(s) of ${holders.length}.` };
  }

  // burn_focus
  const maxStacks = Math.max(...withStacks.map(x => x.stacks));
  const top = withStacks.filter(x => x.stacks === maxStacks).map(x => x.c);
  const chosen = AR.weightedPickMany(top, Math.min(count, top.length), () => 1);
  return { ok: chosen.length > 0, chosenTargets: chosen,
    reason: `burn_focus picked among ${top.length} creature(s) with ${maxStacks} Burn.` };
}

/*
 * How many targets can the performer actually PAY for?
 *
 * "Up to X" took the maximum legal count unconditionally, which is right for a
 * flat cost and wrong for a per-target one. Lightning Prism's Fulgur Finis
 * ("Up to three creatures", "30 x T MP") picked three targets while holding
 * 30 MP; the GM-side cost gate then priced the cast at 90, refused it, and the
 * autopilot re-declared the same action every time — a live sim sat in the loop
 * until the stall watchdog killed the run. The BD survey DOES compute this cap
 * (skill-cost.affordableTargetCount) and even toasts it, but a pre-composed AI
 * pick is trusted verbatim downstream (state-handlers' usingPreComposed branch),
 * so the count has to already be right when it leaves here.
 *
 * Returns Infinity whenever the cost does not scale per target, is free, or sits
 * in a resource we cannot read: an unknown cost must never narrow targeting.
 * Never returns 0 — "cannot afford even one" belongs to the feasibility stage
 * (assessCandidateFeasibility already withholds those actions), and the floor of
 * 1 mirrors affordableTargetCount so the two answers cannot disagree.
 */
function affordableTargetCap(context) {
  const props = context?.chosenAction?.itemSnapshot?.props
    ?? context?.chosenAction?.item?.system?.props
    ?? null;
  if (!props) return Infinity;

  const cost = AR.parseActionCost(props[AR.keys.cost]);
  if (cost.free || !cost.perTarget || cost.amount <= 0) return Infinity;
  if (cost.resource !== "mp" && cost.resource !== "ip") return Infinity;

  const pool = cost.resource === "mp"
    ? context?.actorData?.resources?.mp
    : context?.actorData?.resources?.ip;
  const current = AR.toNumber(pool?.current, NaN);
  if (!Number.isFinite(current)) return Infinity;

  return Math.max(1, Math.floor(current / cost.amount));
}

function chooseTargetsFromCandidates(candidates, targetRule, focusCtx = null, affordableCap = Infinity) {
  if (!Array.isArray(candidates) || !candidates.length) {
    return {
      ok: false,
      chosenTargets: [],
      reason: "No legal targets were found."
    };
  }

  if (targetRule?.isSelf) {
    const chosen = candidates.filter(candidate => candidate.isSelf);
    return {
      ok: chosen.length > 0,
      chosenTargets: chosen,
      reason: chosen.length > 0
        ? "Self target selected."
        : "Self target rule found no performer token in candidate pool."
    };
  }

  if (targetRule?.isAll) {
    return {
      ok: true,
      chosenTargets: [...candidates],
      reason: `All-target rule selected ${candidates.length} target(s).`
    };
  }

  const exactCount = Math.max(1, AR.toInteger(targetRule?.count, 1));
  const maxCount = Math.max(1, AR.toInteger(targetRule?.maxCount, exactCount));

  if (targetRule?.isUpTo) {
    const legalWanted = Math.min(maxCount, candidates.length);
    const wanted = Math.min(legalWanted, affordableCap);
    const chosen = AR.weightedPickMany(candidates, wanted, candidate => focusWeightFor(candidate, focusCtx));
    const costCapped = wanted < legalWanted;

    return {
      ok: chosen.length > 0,
      chosenTargets: chosen,
      reason: chosen.length > 0
        ? `Up-to rule selected ${chosen.length} target(s) out of ${candidates.length}${costCapped ? ` (cost caps it at ${affordableCap}).` : "."}`
        : "Up-to rule could not select any target."
    };
  }

  if (candidates.length < exactCount) {
    return {
      ok: false,
      chosenTargets: [],
      reason: `Exact target rule requires ${exactCount} target(s), but only ${candidates.length} legal target(s) exist.`
    };
  }

  const chosen = AR.weightedPickMany(candidates, exactCount, candidate => focusWeightFor(candidate, focusCtx));
  const ok = chosen.length === exactCount;

  return {
    ok,
    chosenTargets: chosen,
    reason: ok
      ? `Exact rule selected ${chosen.length} target(s).`
      : `Exact rule failed to select the required ${exactCount} target(s).`
  };
}

function summarizeCandidates(candidates, focusCtx = null) {
  return candidates.map(candidate => ({
    tokenName: candidate.tokenName,
    actorName: candidate.actorName,
    tokenId: candidate.tokenId,
    disposition: candidate.disposition,
    side: candidate.side,
    relationToPerformer: candidate.relationToPerformer,
    enmity: candidate.enmity,
    hpPercent: candidate.hpPercent,
    affinity: focusCtx?.damageType ? candidate.affinityMap?.[focusCtx.damageType] : null,
    focusWeight: focusCtx ? Number(focusWeightFor(candidate, focusCtx).toFixed(2)) : null,
    isSelf: candidate.isSelf
  }));
}

function summarizeChosenTargets(targets, focusCtx = null) {
  return targets.map(target => ({
    tokenName: target.tokenName,
    actorName: target.actorName,
    tokenId: target.tokenId,
    relationToPerformer: target.relationToPerformer,
    enmity: target.enmity,
    hpPercent: target.hpPercent,
    affinity: focusCtx?.damageType ? target.affinityMap?.[focusCtx.damageType] : null,
    isSelf: target.isSelf
  }));
}

/*
 * The target survey for the chosen action: the one the feasibility check already
 * took (matchAndPick stamps it on the candidate), else a fresh one — the
 * free-action frame builds its chosenAction by hand and never ran feasibility.
 * Same resolution order as matchAndPick's safeSurvey: a per-run override on the
 * context, then the ambient battle provider. Foreign code — a throw is "no answer".
 */
function getTargetSurvey(context, performerActor, performerTokenDocument) {
  const chosen = context?.chosenAction ?? null;
  const stamped = chosen?.candidate?.targetSurvey ?? chosen?.targetSurvey ?? null;
  if (stamped?.ok) return stamped;
  const item = chosen?.item ?? null;
  if (!item) return null;
  const survey = typeof context?.targetSurvey === "function"
    ? context.targetSurvey
    : AR.battleProvider()?.surveyTargets;
  if (typeof survey !== "function") return null;
  try {
    return survey(item, {
      skillTargetText: chosen?.skillTarget ?? null,
      performerActor,
      performerTokenDocument
    }) ?? null;
  } catch (_e) {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Exported stage function                                                    */
/* -------------------------------------------------------------------------- */

export async function buildAndPickActionReaderTargets(context, options = {}) {
  const stage = ACTION_READER_BUILD_AND_PICK_TARGETS_STAGE;
  ARD.beginStage(context, stage, {
    optionsSummary: {
      customSceneTokens: Array.isArray(options?.sceneTokens),
      includeSelfInAlly: options?.includeSelfInAlly !== false
    }
  });

  try {
    if (!context) {
      context = AR.createBaseContext();
    }

    const targetRule = getTargetRule(context);
    if (!targetRule) {
      ARD.addError(context, stage, "BuildAndPickTargets requires a parsed target rule first.", {
        hasTargetRule: false
      });
      ARD.endStage(context, stage, { ok: false });
      return context;
    }

    const performerActor = getPerformerActor(context);
    const performerTokenDocument = getPerformerTokenDocument(context);

    if (!performerActor || !performerTokenDocument) {
      ARD.addError(context, stage, "BuildAndPickTargets requires a resolved performer first.", {
        actorFound: Boolean(performerActor),
        tokenFound: Boolean(performerTokenDocument)
      });
      ARD.endStage(context, stage, { ok: false });
      return context;
    }

    const focusCtx = getFocusContext(context);
    const creatureWide = focusCtx.focus === "burn_spread" || focusCtx.focus === "burn_focus";
    // An "All enemies" action also sweeps the battlefield objects that opted in as
    // ordinary enemies (AR.isAiEnemyObject: Soul Fragments, user ruling 2026-11-29).
    // ALL only: a single-target pick weights candidates by enmity, so a field of
    // full-HP fragments would draw most single-target damage off the boss.
    const relationKey = AR.toString(targetRule?.relation, "creature");
    const aiEnemyObjects = Boolean(targetRule?.isAll) && !creatureWide
      && (relationKey === "enemy" || relationKey === "creature");
    const allCandidates = buildDecoratedCandidates(context, aiEnemyObjects ? { ...options, aiEnemyObjects } : options);

    // Creature-wide focus modes ignore relation filtering (ally+enemy, excl. self).
    let legalCandidates = creatureWide
      ? allCandidates.filter(c => !c.isSelf)
      : filterCandidatesByRule(context, allCandidates, targetRule, options);

    // Target AVAILABILITY — pick only from the list the action was judged
    // feasible on. The battle's target survey owns who this action can legally
    // reach (defeat, untargetable, Provoked, allegiance overrides,
    // target_eligibility, pool focus, and for an Attack the range gates: melee
    // cannot reach Flying / Covered / Vanished, Snared cannot attack in melee).
    // Picking outside it chose creatures TARGET then dropped — a wasted turn. The
    // survey is AUTHORITATIVE here, not intersected with the disposition filter
    // above: that filter reads raw disposition, so a creature that counts as an
    // enemy only through an allegiance override (Charmed) would survive the
    // survey and be cut by it, leaving a "feasible" action with nobody to hit.
    // No survey answer (out of combat, a standalone macro run) → unchanged.
    // Creature-wide Burn modes pool BOTH sides, which the AI-side survey
    // (creatureMeans "enemy") does not describe, so they are left alone.
    if (!creatureWide) {
      const survey = getTargetSurvey(context, performerActor, performerTokenDocument);
      if (survey?.ok && Array.isArray(survey.eligible)) {
        const reachable = new Set(survey.eligible.map(e => e?.tokenId).filter(Boolean));
        const before = legalCandidates.length;
        legalCandidates = allCandidates.filter(c => reachable.has(c.tokenId));
        // A monster never picks a battlefield object, except with an action written
        // to reach one (Resonance: target_eligibility "TARGET_COUNTDOWN > 0"; Soul
        // Devour: "TARGET_IS_CONFLICT_OBJECT_SOUL_FRAGMENT == 1"). Without this the
        // survey would say a Crystal is reachable and the pool would not hold it.
        // The identifier is the opt-in, so a party brain's "All Enemies" still
        // doesn't start hitting Crystals. (Objects that opt in with bdObjectAiEnemy,
        // the Soul Fragments, are already in an "All enemies" pool: see aiEnemyObjects.)
        const props = context?.chosenAction?.itemSnapshot?.props ?? context?.chosenAction?.item?.system?.props ?? {};
        if (OBJECT_OPT_IN.test(AR.toString(props.target_eligibility, ""))) {
          const have = new Set(legalCandidates.map(c => c.tokenId));
          for (const tokenLike of getParticipantTokens(context)) {
            const id = AR.getTokenDocument(tokenLike)?.id ?? null;
            if (!id || have.has(id) || !reachable.has(id)) continue;
            const entry = normalizeSceneToken(tokenLike, null, { allowObject: true, performerActor, performerTokenDoc: performerTokenDocument });
            if (entry) legalCandidates.push(decorateCandidate(entry, context));
          }
        }
        if (legalCandidates.length !== before) {
          ARD.addWarning(context, stage, `Target survey narrowed ${before} -> ${legalCandidates.length} reachable candidate(s).`);
        }
      }
    }

    // `status_focus:<Status>` — prefer candidates already carrying a named
    // status. The generic form of burn_focus, and unlike it this one RESPECTS
    // relation filtering: "hit the grappled one" must not reach a grappled ally.
    // Narrowing (rather than re-weighting) is deliberate — a follow-up whose
    // whole point is the setup (Carlbero's Mind Sap only drains a Grappled
    // victim) should never quietly pick someone else. When nobody carries it the
    // pool is left untouched, so the action still resolves against a legal target
    // instead of the AI stalling on an empty pick; gate the ROW on
    // enemy_has_status when it must not fire at all.
    const statusFocusName = parseStatusFocus(focusCtx);
    if (statusFocusName) {
      const holders = legalCandidates.filter(c => AR.getEffectStackCount(c.actor, statusFocusName) >= 1);
      if (holders.length) legalCandidates = holders;
    }

    // `status_avoid:<Status>` — the inverse: prefer candidates who do NOT yet
    // carry the status. What a "work through the group one at a time" move needs
    // (the Imp's Strip skills: take from someone who still has something), where
    // status_focus is what its follow-up needs. Same narrowing-not-reweighting
    // rule, and the same fail-open: if EVERYONE already has it the pool is left
    // untouched, so the action still resolves — gate the ROW on
    // enemy_lacks_status when it should not fire at all.
    // `affinity_buff_focus:<elements>` — narrow to the creatures carrying a
    // dispellable RS/IM/AB buff on those elements. Same narrowing-not-
    // reweighting rule as status_focus, and the same fail-open: if nobody
    // qualifies the pool is untouched, so the action still resolves. Gate the
    // ROW on `enemy_has_affinity_buff` when it must not fire at all — which is
    // exactly how a strip spell should be authored.
    const affinityBuffElements = parseAffinityBuffFocus(focusCtx);
    if (affinityBuffElements) {
      const warded = legalCandidates.filter(c => AR.actorHasAffinityBuff(c.actor, affinityBuffElements));
      if (warded.length) legalCandidates = warded;
    }

    const statusAvoidName = parseStatusAvoid(focusCtx);
    if (statusAvoidName) {
      const free = legalCandidates.filter(c => AR.getEffectStackCount(c.actor, statusAvoidName) < 1);
      if (free.length) legalCandidates = free;
    }

    // `highest_max_hp` — narrow to the candidate(s) with the largest MAX HP (ties
    // kept, so the weighted pick chooses among them). Not the same as `highest_hp`,
    // which weights by HP PERCENT. Soul Devour: "target the Soul Fragment with the
    // highest Max HP", since what it restores scales with it. Narrowing, like
    // status_focus, so the biggest one is always the pick.
    if (focusCtx.focus === "highest_max_hp" && legalCandidates.length > 1) {
      const top = Math.max(...legalCandidates.map(c => AR.toNumber(c.hpMax, 0)));
      legalCandidates = legalCandidates.filter(c => AR.toNumber(c.hpMax, 0) === top);
    }

    // `highest_current_hp` — strict pick of the most CURRENT HP (tie: highest Max HP).
    if (focusCtx.focus === "highest_current_hp" && legalCandidates.length > 1) {
      legalCandidates = narrowToHighestCurrentHp(legalCandidates);
    }

    // `lowest_hp_pct` — narrow to the candidate(s) with the lowest CURRENT/MAX HP
    // ratio (ties kept). Unlike `lowest_hp`, which only weights the die toward the
    // wounded, this ALWAYS picks the most-hurt one. Deva's Fists of Fury finisher
    // (user 2026-12-04): "only target the players with the lowest HP", by percent
    // so a small-pool PC is not the pick every time. Exact ratio, not the rounded
    // hpPercent, so near-ties resolve correctly.
    if (focusCtx.focus === "lowest_hp_pct" && legalCandidates.length > 1) {
      const ratio = (c) => {
        const max = AR.toNumber(c.hpMax, 0);
        return max > 0 ? AR.toNumber(c.hpCurrent, 0) / max : 1;
      };
      const low = Math.min(...legalCandidates.map(ratio));
      legalCandidates = legalCandidates.filter(c => ratio(c) === low);
    }

    // `most_cleansable_debuffs` — the ally with the most debuffs a cleanse can take, strictly; nobody = no target.
    if (focusCtx.focus === "most_cleansable_debuffs") {
      legalCandidates = narrowToMostCleansable(legalCandidates, (c) => cleansableDebuffCount(c.actor));
    }

    // A row that fired on `player_in_crisis` is ABOUT the player in Crisis, so
    // its single-target pick goes to one — the same players the condition
    // counted. `lowest_hp` alone is only a weighted die: a wounded summon (or a
    // full-HP player, at lower odds) took Kalina's Remedy while the player who
    // tripped it went unhealed. Same narrowing-not-reweighting and fail-open rule
    // as status_focus: a row that fires on crisis but targets someone else (an
    // enemy, self) finds no overlap and keeps its pool. An ALL-target row is left
    // whole — "heal everyone when someone is in Crisis" means everyone.
    // `ally_in_crisis` rows are untouched: their targeting is the focus mode's.
    // A Nox Servant is not "a player" (the condition skips it), so ally Servants are
    // dropped from the pool BEFORE the fail-open below: if the hurt player who tripped
    // the row is missing from the pool (the survey dropped a heal-reversed PC), the
    // fallback pool must still never hold a Servant. Enemy/self candidates stay. An
    // emptied pool is fine: "No legal targets" ends the stage with nobody chosen and
    // resolveTargetsWithRetry (feasibility-fallback.js) re-picks another action.
    if (context?.chosenAction?.row?.conditionKey === "player_in_crisis" && !targetRule?.isAll) {
      legalCandidates = legalCandidates.filter(c =>
        c.isSelf || c.relationToPerformer !== "ally" || !AR.isNoxServantActor(c.actor));
      const inCrisis = legalCandidates.filter(c =>
        !c.isSelf
        && c.relationToPerformer === "ally"
        && AR.isPlayerAlly(c.actor, c.tokenDocument)
        && AR.isActorInCrisis(c.actor));
      if (inCrisis.length) legalCandidates = inCrisis;
    }

    context.targetCandidatesAll = allCandidates;
    context.targetCandidates = legalCandidates;

    // Fatigue clamps a variable "Up to X" to its cap, as resolveTargetPlan does for
    // a player. Fixed multi-target actions never get here (matchAndPickAction bars them).
    const capActor = context?.performer?.actor ?? context?.actorData?.actor ?? null;
    const targetCap = capActor ? getMaxActionTargets(capActor).cap : Infinity;
    const affordableCap = Math.min(affordableTargetCap(context), targetCap);
    const pickResult = creatureWide
      ? selectBurnFocusTargets(legalCandidates, focusCtx.focus, targetRule)
      : chooseTargetsFromCandidates(legalCandidates, targetRule, focusCtx, affordableCap);
    context.chosenTargets = pickResult.chosenTargets ?? [];

    context.targetPickMeta = {
      parseMode: targetRule.parseMode,
      relation: targetRule.relation,
      isAll: Boolean(targetRule.isAll),
      isSelf: Boolean(targetRule.isSelf),
      isUpTo: Boolean(targetRule.isUpTo),
      candidatePoolCount: allCandidates.length,
      legalCandidateCount: legalCandidates.length,
      chosenCount: context.chosenTargets.length,
      // Infinity does not survive JSON, and this line is read out of the sim
      // journal — so report "no cap" as null rather than as a dropped key.
      affordableTargetCap: Number.isFinite(affordableCap) ? affordableCap : null,
      focusMode: focusCtx.focus,
      focusDamageType: focusCtx.damageType || null,
      focusDefenseTarget: focusCtx.defenseTarget || null,
      reason: pickResult.reason
    };

    ARD.recordStage(context, stage, context.targetPickMeta);

    if (ARD.isVerbose(context)) {
      ARD.table(stage, "All scene candidates", summarizeCandidates(allCandidates, focusCtx), context);
      ARD.table(stage, "Legal target candidates", summarizeCandidates(legalCandidates, focusCtx), context);
      ARD.table(stage, "Chosen targets", summarizeChosenTargets(context.chosenTargets, focusCtx), context);
    }

    if (!legalCandidates.length) {
      ARD.addError(context, stage, "No legal targets were found for the chosen target rule.", {
        targetRule: targetRule.description,
        performerName: context?.performer?.actorName ?? null
      });
      ARD.endStage(context, stage, {
        ok: false,
        legalCandidateCount: 0,
        chosenCount: 0
      });
      return context;
    }

    if (!pickResult.ok || !context.chosenTargets.length) {
      ARD.addError(context, stage, "Target selection failed.", {
        targetRule: targetRule.description,
        legalCandidateCount: legalCandidates.length,
        reason: pickResult.reason
      });
      ARD.endStage(context, stage, {
        ok: false,
        legalCandidateCount: legalCandidates.length,
        chosenCount: context.chosenTargets.length
      });
      return context;
    }

    ARD.endStage(context, stage, {
      ok: true,
      legalCandidateCount: legalCandidates.length,
      chosenCount: context.chosenTargets.length,
      chosenNames: context.chosenTargets.map(target => target.tokenName)
    });

    return context;
  } catch (error) {
    ARD.addError(context, stage, "Unexpected error while building and picking targets.", {
      error: error?.message ?? String(error)
    });
    console.error("[ActionReader][BuildAndPickTargets] Unexpected error:", error);
    ARD.endStage(context, stage, { ok: false, crashed: true });
    return context;
  }
}

/* -------------------------------------------------------------------------- */
/* Optional module API registration                                           */
/* -------------------------------------------------------------------------- */

export function registerActionReaderBuildAndPickTargets(moduleId) {
  if (!moduleId || typeof moduleId !== "string") {
    console.warn("[ActionReader] registerActionReaderBuildAndPickTargets called without a valid moduleId.");
    return;
  }

  const api = getModuleApiContainer(moduleId);
  if (!api) {
    console.warn(`[ActionReader] Could not find module "${moduleId}" while registering Build And Pick Targets.`);
    return;
  }

  api.BuildAndPickTargets = {
    buildAndPickActionReaderTargets
  };

  console.debug(`[ActionReader] Build And Pick Targets registered to module API for "${moduleId}".`);
}
