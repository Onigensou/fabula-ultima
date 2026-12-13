// ============================================================================
// Gauges: a bar a creature fills without spending turns, that sets off one named
// action when it is ready (a boss's Overdrive, a limit break). Rules and the
// fill / release options: gauge-rules.js. The bar: cast-bar.js (kind "gauge").
//
//   Start    an effect row (effect_kind "start_gauge") puts the gauge on the
//            bearer. No turn is spent; the bearer keeps acting normally.
//   Fill     the Cast X round clock (cast-x.js calls in here from its tick and
//            its round-end payout), the bearer's own turns, damage it takes.
//   Release  queued as a free action limited to the gauge's skill, resolved by
//            the AI (enemy-autopilot decideFreeActionBundle) with the gauge's
//            target focus, or by its owner's menu for a player. A free action is
//            no activation, so nothing that strips turns (Stop) can skip it.
//   Lock     a locked gauge is unbreakable: only KO and the battle's end clear it,
//            and a recovery status (Stunned, Sleep) does not hold its release.
//
// The gauge is one Active Effect on the bearer (flags.<ns>.gauge), separate from
// a Cast ("Casting", flags.<ns>.cast): a creature can hold both, and nothing that
// reads Casts (poses, AI, costs) sees a gauge.
// ============================================================================

import { log, warn } from "./logger.js";
import { freeActionQueue } from "./free-action-queue.js";
import { getStack } from "./continuation-stack.js";
import { getBlockedActionLabels } from "./snapshot.js";
import { SimMode } from "./sim/sim-mode.js";
import { FLAG_NS, castCheck, castCheckDL, damageOfInstance, rollDie } from "./cast-x-rules.js";
import {
  GAUGE_KEY, addTo, breaksOn, carriedPoints, fillLabel, hitPoints, isFull, lateStartScale, normalizeSpec, shouldRelease, timePoints,
} from "./gauge-rules.js";

export { normalizeSpec as normalizeGaugeSpec } from "./gauge-rules.js";

/** The bar's slide and finish (cast-bar.js); the action starts at FINISH_LEAD of the finish. */
const SLIDE_MS = 1350, FINISH_MS = 1150, FINISH_LEAD = 0.72;
const _movedAt = new Map();

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const propsOf = (actor) => actor?.system?.props ?? {};
const actorOfCombatant = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;
const norm = (s) => String(s ?? "").trim().toLowerCase();

// ── Reading ─────────────────────────────────────────────────────────────────

export function isGaugeEffect(effect) {
  return !!effect?.flags?.[FLAG_NS]?.[GAUGE_KEY];
}

/** Every gauge effect on the actor. */
export function gaugeEffectsOf(actor) {
  try { return actor?.effects?.filter?.((e) => isGaugeEffect(e) && !e.disabled) ?? []; }
  catch { return []; }
}

/** The actor's gauge data (the first, or the one with this id), or null. */
export function gaugeOf(actor, id = null) {
  const list = gaugeEffectsOf(actor).map((e) => e.flags[FLAG_NS][GAUGE_KEY]);
  return (id ? list.find((g) => g?.id === id) : list[0]) ?? null;
}

function* bearers(director) {
  for (const c of director?.dCombat?.combatants ?? []) {
    const actor = actorOfCombatant(c);
    for (const ae of gaugeEffectsOf(actor)) yield { c, actor, ae, g: ae.flags[FLAG_NS][GAUGE_KEY] };
  }
}

const commandOf = (item) => {
  const st = norm(item?.system?.props?.skill_type);
  if (st === "attack") return "Attack";
  if (st === "spell") return "Spell";
  return "Skill";
};

function findSkill(actor, ref) {
  const want = norm(ref);
  if (!want) return null;
  const items = actor?.items ? Array.from(actor.items) : [];
  return items.find((i) => norm(i.uuid) === want || norm(i.id) === want)
    ?? items.find((i) => norm(i.name) === want) ?? null;
}

function blockReason(actor, g) {
  const ko = num(propsOf(actor).current_hp, 1) <= 0;
  let blockedBy = null;
  if (!ko && !g?.lock) {
    try { blockedBy = getBlockedActionLabels(actor).get(g?.command ?? "Skill") ?? null; }
    catch (e) { warn("gauge: blocked-action read threw", e); }
  }
  return breaksOn(g, { ko, blockedBy });
}

function describe(g) {
  const when = g.atRoundEnd === "always" ? "at the end of the round"
    : g.release === "on_full" ? "as soon as it is full" : "at the end of the round it fills in";
  const lock = g.lock ? " Nothing can interrupt it." : " Damage and some statuses can break it.";
  return `<p>Gathering power for <strong>${g.skillName}</strong>, unleashed ${when}.${lock}</p>`;
}

// ── Starting ────────────────────────────────────────────────────────────────

/**
 * Put a gauge on `actor` (replacing one with the same id). `spec` is a raw or
 * normalised spec (gauge-rules.js normalizeSpec). Returns the gauge data, or null.
 */
export async function startGauge(actor, spec, { tokenUuid = null, round = null, clock = null, fires = 0 } = {}) {
  if (!actor) return null;
  // after it has gone off: the repeat size range, if it has one
  const again = Number(fires) > 0 && spec?.repeatXMin != null && spec?.repeatXMax != null;
  const s = normalizeSpec(again ? { ...spec, xMin: spec.repeatXMin, xMax: spec.repeatXMax } : spec);
  const item = findSkill(actor, s.skill);
  if (!item) { warn(`gauge: ${actor.name} has no skill "${s.skill}" for gauge ${s.id}; nothing started`); return null; }
  const g = {
    ...s,
    // `fires`: how many times this repeating gauge has gone off so far (AI pacing reads it, e.g. the Dragon's Gate Turn).
    points: 0, round, firing: false, endured: 0, fires: Math.max(0, Number(fires) || 0),
    skillUuid: item.uuid, skillName: item.name, skillImg: item.img ?? null, command: commandOf(item),
    tokenUuid: tokenUuid ?? actor.getActiveTokens?.(true)?.[0]?.document?.uuid ?? null,
  };
  const oldAes = gaugeEffectsOf(actor).filter((e) => e.flags[FLAG_NS][GAUGE_KEY]?.id === s.id);
  const old = oldAes.map((e) => e.id);
  // a same-round restart (Deva's Enlightenment swapping her finisher) keeps the fill: the bar changes move, not level
  g.points = carriedPoints(oldAes[0]?.flags?.[FLAG_NS]?.[GAUGE_KEY] ?? null, s.x, round);
  const carried = g.points > 0;
  // Started mid-round (Deva's Celestial Discipline on her first Offense turn): fill faster so it is still full at
  // round end. `clock` = { full, left } of the round clock; only round-end gauges; a restart that kept its fill keeps its scale.
  if (carried) {
    const oldScale = num(oldAes[0]?.flags?.[FLAG_NS]?.[GAUGE_KEY]?.fillScale, 1);
    if (oldScale > 1) g.fillScale = oldScale;
  } else if (clock && s.release === "round_end") {
    const scale = lateStartScale(clock.full, clock.left);
    if (scale == null) g.points = s.x;
    else if (scale > 1) g.fillScale = scale;
  }
  if (old.length) {
    try { await actor.deleteEmbeddedDocuments("ActiveEffect", old, { fuGauge: "quiet" }); }
    catch (e) { warn("gauge: replacing the old gauge threw", e); }
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: s.name,
    img: item.img ?? "icons/svg/lightning.svg",
    description: describe(g),
    // Not tagged buff or debuff: a cleanse or dispel must not end a gauge.
    system: { tags: [] },
    changes: [], disabled: false, transfer: false, duration: {},
    flags: { [FLAG_NS]: { [GAUGE_KEY]: g } },
  }], carried ? { fuRestore: true } : {});
  log(`gauge: ${actor.name} starts ${s.name} → ${item.name} (x ${s.x}, fill ${fillLabel(s.fill)}, ${s.lock ? "locked" : "breakable"})`);
  return g;
}

// ── Filling ─────────────────────────────────────────────────────────────────

async function addPointsTo(entry, add) {
  const { ae, g } = entry;
  if (!(add > 0) || isFull(g.points, g.x)) return g;
  const points = addTo(g.points, g.x, add);
  if (points === g.points) return g;
  _movedAt.set(ae.id, performance.now());
  const before = g.points;
  await ae.update({ [`flags.${FLAG_NS}.${GAUGE_KEY}.points`]: points });
  if (Number(g.regenPct) > 0) {
    try { await regenWithFill(entry, before, points); } catch (e) { warn("gauge: fill heal threw", e); }
  }
  return ae.flags[FLAG_NS][GAUGE_KEY];
}

/**
 * The heal a regenPct gauge gives as it fills: the slice of (regenPct% of max HP) this fill step covers.
 * Cumulative rounding (share at the new fill minus share at the old), so the slices add up to the whole amount.
 * Not when the bearer is down: a defeated pile stays defeated.
 */
async function regenWithFill(entry, before, after) {
  const { actor, g } = entry;
  const props = actor?.system?.props ?? {};
  const maxHp = Number(props.max_hp) || 0;
  if (!(maxHp > 0) || !((Number(props.current_hp) || 0) > 0)) return;
  const total = maxHp * (Number(g.regenPct) || 0) / 100;
  const x = Math.max(1, Number(g.x) || 1);
  const share = (p) => Math.round(total * Math.min(Number(p) || 0, x) / x);
  const amount = share(after) - share(before);
  if (!(amount > 0)) return;
  const { gaugeFillHeal } = await import("./skill-effects.js");
  await gaugeFillHeal(entry.c?.tokenUuid ?? g.tokenUuid, amount, g.skillName || g.name);
}

const onStack = (ctx, aeId) => (getStack(ctx) ?? []).some((f) => f?.extra?.request?.gaugeRelease?.aeId === aeId);
const inQueue = (aeId) => freeActionQueue.snapshot().some((r) => r?.gaugeRelease?.aeId === aeId);

function queueRelease(director, { c, actor, ae, g }) {
  if (inQueue(ae.id) || onStack(director.ctx, ae.id)) return;
  freeActionQueue.enqueue({
    reactorActorId: actor.id,
    reactorActorUuid: c?.actorUuid ?? actor.uuid,
    reactorTokenUuid: c?.tokenUuid ?? g.tokenUuid,
    enabledLabels: [g.command],
    allowedSkillRefs: [g.skillName],
    checkBonus: 0, damageBonus: 0, maxMpCost: null, lockedTargetTokenUuid: null,
    freeOfCost: true,
    sourceLabel: g.skillName,
    sourceItemUuid: g.skillUuid,
    targetFocus: g.targetFocus || null,
    gaugeRelease: { aeId: ae.id, actorUuid: actor.uuid, id: g.id, lock: !!g.lock },
  });
  log(`gauge: ${actor.name}'s ${g.name} goes off → ${g.skillName}`);
}

/** Cast X's TURN_START tick: this turn's clock share, and the acting creature's turn bonus. */
export async function tickGaugesAtTurnStart(director, share, acting) {
  const round = director?.dCombat?.round ?? null;
  for (const entry of [...bearers(director)]) {
    try {
      const why = blockReason(entry.actor, entry.g);
      if (why) { await breakGauge(entry.actor, entry.g.id, { reason: why }); continue; }
      const own = !!acting && entry.c === acting;
      const wasFull = isFull(entry.g.points, entry.g.x);
      const g = await addPointsTo(entry, timePoints(entry.g.fill, share, own, entry.g.fillScale ?? 1));
      // A round-end gauge that was full and lost its release (an F5 ate the queue) goes now.
      const overdue = g.release === "round_end" && isFull(g.points, g.x) && g.round != null && round != null && g.round < round;
      // A bar that fills as SOMEONE ELSE's turn begins waits for that turn (user 12-12: Gate Crash cut into
      // Keren's turn as it started). It stays full, so the next turn start (or the round-end payout, after a
      // round's last turn) sends it, in turn order. Filling on the bearer's own turn still goes at once.
      const waitTurn = !overdue && !wasFull && !!acting && !own;
      if (waitTurn && shouldRelease(g, "tick")) log(`gauge: ${entry.actor?.name}'s ${g.name} is full; goes off after this turn`);
      else if (shouldRelease(g, "tick") || overdue) queueRelease(director, { ...entry, g });
    } catch (e) { warn(`gauge: tick threw for ${entry.actor?.name}`, e); }
  }
}

/** Cast X's ROUND_END payout: what the round still owes, then every round-end release. */
export async function payGaugesAtRoundEnd(director, rest) {
  for (const entry of [...bearers(director)]) {
    try {
      const why = blockReason(entry.actor, entry.g);
      if (why) { await breakGauge(entry.actor, entry.g.id, { reason: why }); continue; }
      const g = await addPointsTo(entry, timePoints(entry.g.fill, rest, false, entry.g.fillScale ?? 1));
      if (shouldRelease(g, "round_end") || shouldRelease(g, "tick")) queueRelease(director, { ...entry, g });
    } catch (e) { warn(`gauge: round-end payout threw for ${entry.actor?.name}`, e); }
  }
}

// ── Ending ──────────────────────────────────────────────────────────────────

async function removeGauge(actor, aeId, how, extra = {}) {
  if (!actor?.effects?.get?.(aeId)) return false;
  try { await actor.deleteEmbeddedDocuments("ActiveEffect", [aeId], { fuGauge: how, ...extra }); }
  catch (e) { warn(`gauge: removing ${actor?.name}'s gauge threw`, e); return false; }
  return true;
}

export async function breakGauge(actor, id, { reason = "" } = {}) {
  const ae = gaugeEffectsOf(actor).find((e) => e.flags[FLAG_NS][GAUGE_KEY]?.id === id);
  if (!ae) return false;
  log(`gauge: ${actor.name}'s ${ae.name} breaks (${reason || "damage"})`);
  return removeGauge(actor, ae.id, "broken", { fuCastReason: reason });
}

const releaseEffect = async (release) => {
  const actor = release?.actorUuid ? await fromUuid(release.actorUuid).catch(() => null) : null;
  const ae = actor?.effects?.get?.(release?.aeId) ?? null;
  return { actor, ae: ae && isGaugeEffect(ae) ? ae : null };
};

/** FREE_ACTION_WINDOW, before it starts: may this release still go off? */
export async function gaugeReleaseAllowed(release) {
  const { actor, ae } = await releaseEffect(release);
  if (!actor || !ae) return false;
  const g = ae.flags[FLAG_NS][GAUGE_KEY];
  const why = blockReason(actor, g);
  if (why) { await breakGauge(actor, g.id, { reason: why }); return false; }
  return true;
}

/** ANIMATION of the released action: the bar flares as the action starts. */
export async function gaugeGoesOff(release) {
  const { ae } = await releaseEffect(release);
  if (!ae) return;
  const slide = Math.max(0, SLIDE_MS + 80 - (performance.now() - (_movedAt.get(ae.id) ?? -1e9)));
  _movedAt.delete(ae.id);
  try { await ae.update({ [`flags.${FLAG_NS}.${GAUGE_KEY}.firing`]: true }); }
  catch (e) { warn("gauge: going-off mark threw", e); return; }
  if (!SimMode.stripsPresentation) await new Promise((r) => setTimeout(r, slide + FINISH_MS * FINISH_LEAD));
}

/**
 * The release frame closed. Fired (it reached ANIMATION) → gone, or back to 0 for
 * a repeating gauge. Not fired (no legal target) → it fizzles; a locked gauge keeps
 * its charge and tries again at the next release point.
 */
export async function gaugeReleaseDone(release) {
  const { actor, ae } = await releaseEffect(release);
  if (!actor || !ae) return;
  const g = ae.flags[FLAG_NS][GAUGE_KEY];
  if (g.firing) {
    if (g.repeat) {
      await removeGauge(actor, ae.id, "fired");
      await startGauge(actor, g, { tokenUuid: g.tokenUuid, round: g.round, fires: (Number(g.fires) || 0) + 1 });
    } else await removeGauge(actor, ae.id, "fired");
    return;
  }
  if (g.emptyFire) {
    // No legal target, and it goes off anyway (Gate Crash on an empty bridge): the move plays at nobody, then it
    // counts as fired. Cosmetic only; capped so a stuck animation never holds the battle.
    log(`gauge: ${actor.name}'s ${g.name} goes off at nobody`);
    if (!SimMode.stripsPresentation && g.skillUuid) {
      try {
        const { playSkillAnimation } = await import("./director-animation.js");
        const r = await playSkillAnimation({ skillUuid: g.skillUuid, casterTokenUuid: g.tokenUuid, targetTokenUuids: [] });
        if (r?.endPromise) await Promise.race([r.endPromise, new Promise((res) => setTimeout(res, 20000))]);
      } catch (e) { warn(`gauge: ${g.name} empty animation threw`, e); }
    }
    await removeGauge(actor, ae.id, "fired");
    if (g.repeat) await startGauge(actor, g, { tokenUuid: g.tokenUuid, round: g.round, fires: (Number(g.fires) || 0) + 1 });
    return;
  }
  if (g.lock) { log(`gauge: ${actor.name}'s ${g.name} found no target; it holds`); return; }
  ui.notifications?.info?.(`${actor.name}: ${g.name} fizzles.`);
  await removeGauge(actor, ae.id, "fizzled");
}

/** Battle over, or a new conflict on the same field: every gauge ends. */
export async function endAllGauges(director) {
  for (const { actor, ae } of [...bearers(director)]) await removeGauge(actor, ae.id, "ended");
}

// ── Hits: fill, and the break check of an unlocked gauge (from castReactor) ─

export async function gaugeReactor(director, cfg, extra) {
  const actor = cfg?.casterActor;
  const list = gaugeEffectsOf(actor);
  if (!list.length) return;
  const p = cfg.payload ?? {};
  if (p.subjectActorUuid && p.subjectActorUuid !== actor.uuid) return;
  for (const ae of list) {
    const g = ae.flags[FLAG_NS][GAUGE_KEY];
    const why = blockReason(actor, g);
    if (why) { await breakGauge(actor, g.id, { reason: why }); continue; }
    if (cfg.trigger !== "creature_lose_resource" || !p.isDamage || p.resource !== "hp") continue;
    const key = `gauge:${ae.id}:${p.damageInstance}`;
    if (extra?.firedKeys?.has?.(key)) continue;
    extra?.firedKeys?.add?.(key);
    const damage = damageOfInstance(extra?.batch ?? [cfg], actor.uuid, p.damageInstance);
    if (!(damage > 0)) continue;
    if (!g.lock && !isFull(g.points, g.x)) {
      const props = propsOf(actor);
      const r = castCheck({ a: rollDie(props.mig_current ?? props.mig_base), b: rollDie(props.wlp_current ?? props.wlp_base), dl: castCheckDL(damage, props.level) });
      if (!r.endured) { await breakGauge(actor, g.id, { reason: "damage" }); continue; }
    }
    const add = hitPoints(g.fill, damage);
    if (add > 0) {
      const now = await addPointsTo({ ae, g }, add);
      if (shouldRelease(now, "tick")) {
        const c = director?.dCombat?.combatants?.find?.((x) => actorOfCombatant(x) === actor) ?? null;
        queueRelease(director, { c, actor, ae, g: now });
      }
    }
  }
}
