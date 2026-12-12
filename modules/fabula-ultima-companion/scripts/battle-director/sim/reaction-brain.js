// Reaction Brain — decides the party's REACTIONS, not just its turns.
//
// Most of what makes a real party survive is not what it does on its turn. It is
// Blanche stepping in front of a hit aimed at someone squishier, Hina soaking a
// multi-target spell she happens to be immune to, Keren stacking a damage rider
// onto a blow that is about to land. All of those are REACTIONS: they fire as
// ask-mode pills on the action card, in the reaction window, on somebody ELSE's
// turn.
//
// Before this file the sim answered every reaction with a single blanket boolean,
// and any pill left undecided defaulted to "skip". So Blanche never protected
// anyone — not because her AI chose badly, but because she was never asked. Every
// balance number produced before this landed came from a party that did not
// defend itself.
//
// The decision is fed straight into `recordPillDecision`, the SAME function a
// human click calls, so the mutation pipeline (redirect-subject resolution,
// cost payment, card re-render) runs exactly as it does in play. We choose the
// answer; the engine still does the work.
//
// Policies are keyed by the reaction's carrier name. Anything without a policy
// falls back to the run's `reactions` setting, so the old blanket behaviour is
// still what happens for reactions nobody has written up yet.

import { log, warn } from "../logger.js";
import { SimMode } from "./sim-mode.js";
import { Journal } from "./sim-journal.js";
import { TUNING, ELEMENTS } from "./profiles.js";
import { ActionReaderCore as AR } from "../../action-reader/actionReader-core.js";
import { resolvesVsMagicDefense } from "../snapshot.js";
import { isNoxServant } from "../nox-servant.js";
import { isOutOfPlay } from "../out-of-play.js";
import { isInconsequential, mostSlotsWasted } from "./support-value.js";
import { hpHealOf, potionRainVerdict, isHealHarmedDc } from "./undead-heal-brain.js";

// Local copy — importing it from player-brain would close a cycle (player-brain already
// imports protectExhausted from here).
function isSummon(actorDoc) {
  const v = actorDoc?.system?.props?.isSummon;
  return v === true || v === "true" || v === 1 || v === "1";
}

// Nobody spends a reaction on a Nox Servant (untargetable by the boss, HP floored
// at 1) or an out-of-play ally. Never throws.
function cannotBenefit(actor) {
  try { if (isNoxServant(actor)) return true; } catch { /* not a servant */ }
  try { if (isOutOfPlay(actor)) return true; } catch { /* in play */ }
  return false;
}

const norm = (s) => String(s ?? "").trim().toLowerCase();
const numOr = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

// ── Reading the incoming action ──────────────────────────────────────────────
// `ar` is the frozen action result the card is showing. perTargetResults carries
// the per-target outcome the player can see on that card — hit/miss, projected
// damage, the target's affinity to the element. That is exactly the information a
// human weighs when deciding whether to Protect, so the brain reads the same rows
// rather than re-deriving anything.
function actionElement(ar) {
  return norm(ar?.element ?? ar?.weapon?.damageType ?? "");
}

function rowsOf(ar) {
  return Array.isArray(ar?.perTargetResults) ? ar.perTargetResults : [];
}

function rowFor(ar, actorUuid) {
  if (!actorUuid) return null;
  return rowsOf(ar).find((r) => r?.actorUuid === actorUuid) ?? null;
}

// Resolve the ACTOR behind a per-target row.
//
// Target rows carry a token-scoped uuid ("Scene.x.Token.y.Actor.z"), and leaning on
// fromUuidSync for that is fragile — one null and every element-swap policy silently
// decided it "can't resolve the targets" and skipped, which is why Zarg was spending
// no IP at all. The director already holds live actor docs for every combatant, so
// ask IT first and keep fromUuidSync only as a fallback.
function actorOf(uuidOrDoc, director = null) {
  if (!uuidOrDoc) return null;
  if (typeof uuidOrDoc !== "string") return uuidOrDoc;

  const dc = (director?.dCombat?.combatants ?? []).find(
    (c) => c.actorUuid === uuidOrDoc || c.tokenUuid === uuidOrDoc
  );
  if (dc?.actorDoc) return dc.actorDoc;

  try { return fromUuidSync?.(uuidOrDoc) ?? null; } catch { return null; }
}

// The actor a per-target row refers to, matched on either uuid the row carries.
function rowActor(row, director) {
  const byToken = (director?.dCombat?.combatants ?? []).find((c) => c.tokenUuid === row?.tokenUuid);
  if (byToken?.actorDoc) return byToken.actorDoc;
  return actorOf(row?.actorUuid, director);
}

const maxHpOf = (actor) => numOr(actor?.system?.props?.max_hp, 0);
const curHpOf = (actor) => numOr(actor?.system?.props?.current_hp, 0);

// Would this land hard enough to be worth spending a defensive reaction on?
// "Strong" = it takes a serious bite out of the target, or it outright kills them.
function isStrongHit(row, targetActor, bar = TUNING.strongHitFraction) {
  if (!row || row.hit === false) return false;
  const dmg = numOr(row.damage, 0);
  if (dmg <= 0) return false;
  if (dmg >= curHpOf(targetActor)) return true;                     // lethal
  const max = maxHpOf(targetActor);
  return max > 0 && dmg / max >= bar;
}

// Would this attack even LAND on her? An action rolls one accuracy total against
// each target's defence, so if that total is under her defence it cannot hit her —
// which is what "it's lower than her defensive stats" means. Returns null when we
// can't tell (no roll, no defence), and null must never be read as "safe".
function wouldMiss(ar, reactorActor) {
  const total = Number(ar?.roll?.total);
  if (!Number.isFinite(total)) return null;
  if (ar?.canMiss === false) return false;   // an action that can't miss, won't

  const vsMagic = resolvesVsMagicDefense({
    defenseTargetType: ar?.defenseTargetType,
    isSpell: String(ar?.skillType ?? "").toLowerCase() === "spell",
  });
  const p = reactorActor?.system?.props ?? {};
  const def = Number(vsMagic ? (p.magic_defense ?? p.current_mdef) : (p.defense ?? p.current_def));
  if (!Number.isFinite(def)) return null;

  return total < def;
}

// What does the card actually KNOW about the damage aimed at her? Absence of a row
// is not evidence of harmlessness — she is usually NOT among the targets of the
// action she is thinking about intercepting.
//
// This distinction is the whole bug that produced the Centaur loop: the first
// version defaulted an unknown damage figure to 0, so "we have no idea" read as
// "it's harmless", and Hina cheerfully pulled a PHYSICAL sweep she takes full
// damage from onto herself, survived on the fire rider she absorbs, and kept the
// enemy's "repeat if all targets hit" firing forever. Unknown now fails CLOSED.
function projectedDamage(ar, reactorActor) {
  const row = rowFor(ar, reactorActor?.uuid);
  if (!row) return { known: false };
  if (row.hit === false) return { known: true, missed: true, dmg: 0 };
  const d = Number(row.damage);
  return Number.isFinite(d) ? { known: true, missed: false, dmg: d } : { known: false };
}

function affinityTo(reactorActor, element) {
  if (!element) return null;
  try { return String(AR.getAffinityForType(reactorActor, element) ?? "NA").toUpperCase(); }
  catch { return null; }
}

// Hina's bar (her spec): she only soaks what genuinely cannot hurt her — she
// ABSORBS or is IMMUNE to it, or its accuracy is under her defence so it would
// miss her anyway. Resistance is NOT enough: resisted damage is still damage.
function takesNothingFrom(ar, reactorActor) {
  const proj = projectedDamage(ar, reactorActor);
  if (proj.known && proj.missed) return { safe: true, why: "it already missed her" };

  const aff = affinityTo(reactorActor, actionElement(ar));
  if (aff === "IM" || aff === "AB") return { safe: true, why: `she is ${aff} to ${actionElement(ar)}` };

  const miss = wouldMiss(ar, reactorActor);
  if (miss === true) return { safe: true, why: "its accuracy is under her defence — it can't hit her" };

  if (proj.known && proj.dmg === 0) return { safe: true, why: "it does nothing to her" };

  return { safe: false, why: null };   // unknown → NOT safe
}

// Blanche's bar (her spec) is lower — she is the tank, and she may step in front of
// something she merely RESISTS, or that has already missed her, or that would barely
// scratch her. Still requires positive evidence.
function canTankIt(ar, reactorActor) {
  const strict = takesNothingFrom(ar, reactorActor);
  if (strict.safe) return strict;

  const aff = affinityTo(reactorActor, actionElement(ar));
  if (aff === "RS") return { safe: true, why: `she resists ${actionElement(ar)}` };

  const proj = projectedDamage(ar, reactorActor);
  const max = maxHpOf(reactorActor);
  if (proj.known && max > 0 && proj.dmg / max <= TUNING.safeDamageFraction) {
    return { safe: true, why: `it would only cost her ${proj.dmg}` };
  }

  return { safe: false, why: null };   // unknown → NOT safe
}

// ── The policies ─────────────────────────────────────────────────────────────
// Each returns { decision: "apply"|"skip", why, hint? }. `hint` pre-answers the
// picker the reaction is about to open (WHICH ally to cover), so the sim doesn't
// fall back to blindly taking the first option.

// Protect (Blanche, and Hina owns it too): take an ally's place.
//
// BEFORE (to 2026-11-28): she only stepped in when she had POSITIVE evidence the hit
// could not hurt HER (she is IM/AB/RS to it, it missed her, its accuracy is under her
// DEF, or her own row was <= 10 % of her max HP). She is almost never a target of the
// action she is looking at, so "her damage" was unknown -> "she'd take the hit badly
// herself" -> skip. Run 6: Blanche offered 73 / used 18, Hina offered 98 / used 2,
// and 7 of 13 Soul Strike / Soulflare KOs had a Protect on offer that was declined.
//
// NOW: cover the ally who would DROP to 0, or be left at/below protectLowHpFraction,
// or take a strong hit — provided the protector SURVIVES it. Her damage is estimated
// from the victim's own row: the row is post-affinity for the victim, so it is undone
// (/ victim multiplier) and redone with hers (x her multiplier); if she is already a
// target too, the hit lands on her twice (the skill's own rule). Unknown affinity
// (victim IM: raw damage unknowable) -> she does not guess.
const AFF_X = { VU: 2, NA: 1, NE: 1, RS: 0.5, IM: 0, AB: -1 };

export function protectorCost(ar, victimRow, reactorActor) {
  const strict = takesNothingFrom(ar, reactorActor);
  if (strict.safe) return { dmg: 0, why: strict.why };
  const vAff = String(victimRow?.affinity ?? "NA").toUpperCase();
  const vx = AFF_X[vAff] ?? 1;
  if (vx <= 0) return null;                          // can't recover the raw damage
  const raw = numOr(victimRow?.damage, 0) / vx;
  const mine = affinityTo(reactorActor, actionElement(ar)) ?? "NA";
  const mx = AFF_X[mine] ?? 1;
  const own = projectedDamage(ar, reactorActor);     // already a target? -> twice
  const extra = Math.max(0, Math.ceil(raw * Math.max(0, mx)));
  return { dmg: extra + (own.known && !own.missed ? own.dmg : 0), why: `she'd take ~${extra}${own.known && own.dmg ? ` (+${own.dmg} already aimed at her)` : ""}` };
}

function protectPolicy({ ar, reactorActor, director }) {
  const round = director?.dCombat?.round ?? 0;
  const myKey = `protect:${reactorActor?.uuid ?? "?"}`;

  if (SimMode.spent(round, myKey) >= TUNING.protectPerRound) {
    return { decision: "skip", why: "already protected this round" };
  }
  if (cannotBenefit(reactorActor)) return { decision: "skip", why: "a Nox Servant / out-of-play body can't cover anyone" };

  const lastOne = (director?.dCombat?.combatants ?? [])
    .filter((c) => c.side === "enemy" && !c.isDefeatedLive?.()).length <= 1;
  const bar = lastOne ? TUNING.strongHitFractionEndgame : TUNING.strongHitFraction;

  const myHp = curHpOf(reactorActor), myMax = maxHpOf(reactorActor);
  const victims = rowsOf(ar)
    .filter((r) => r?.actorUuid && r.actorUuid !== reactorActor?.uuid && r.hit !== false && numOr(r.damage, 0) > 0)
    .map((r) => ({ row: r, actor: rowActor(r, director) }))
    // Never a summon (built to be spent), a Nox Servant or an out-of-play ally.
    .filter((v) => v.actor && !isSummon(v.actor) && !cannotBenefit(v.actor))
    .map((v) => {
      const after = curHpOf(v.actor) - numOr(v.row.damage, 0);
      const max = maxHpOf(v.actor);
      const vdc = (director?.dCombat?.combatants ?? []).find((c) => c.tokenUuid === v.row?.tokenUuid) ?? { actorDoc: v.actor };
      return { ...v, after, inconsequential: isInconsequential(vdc), drops: after <= 0, low: max > 0 && after / max <= TUNING.protectLowHpFraction, strong: isStrongHit(v.row, v.actor, bar) };
    })
    .filter((v) => v.drops || v.low || v.strong);

  if (!victims.length) return { decision: "skip", why: "nothing worth stepping in front of" };

  // Worst first: a KO, then whoever is left lowest.
  // A PC always ranks ahead of a companion that deals no damage (King Gorger): a body whose
  // loss costs nothing is covered only as a last, nearly free, favour (see below).
  victims.sort((a, b) => (Number(a.inconsequential) - Number(b.inconsequential)) || (Number(b.drops) - Number(a.drops)) || (a.after / Math.max(1, maxHpOf(a.actor))) - (b.after / Math.max(1, maxHpOf(b.actor))));

  for (const pick of victims) {
    const cost = protectorCost(ar, pick.row, reactorActor);
    if (!cost) continue;
    if (pick.inconsequential) {
      // no PC needed it (they sort first), and it must be a KO that costs her next to nothing
      if (!pick.drops || cost.dmg > myMax * TUNING.companionProtect.maxCostFraction) continue;
    }
    const left = myHp - cost.dmg;
    // She must survive it: above 0 and above the floor fraction, unless it saves a KO
    // and she still stands (a body on the field either way beats a body on the floor).
    const floor = pick.drops ? 1 : Math.max(1, Math.ceil(myMax * TUNING.protectorFloorFraction));
    if (left < floor) continue;
    SimMode.spend(round, myKey);
    SimMode.spend(round, "blanche-protect");   // the party flag Hina's heal gate reads
    return {
      decision: "apply",
      why: `covering ${pick.actor.name}${pick.inconsequential ? " (no-damage companion, nearly free)" : ""} (${numOr(pick.row.damage, 0)} incoming${pick.drops ? ", would drop" : pick.low ? ", would be left low" : ""}) — ${cost.why}, she keeps ${left}`,
      hint: { actorUuid: pick.actor.uuid, tokenUuid: pick.row.tokenUuid ?? null, label: pick.actor.name },
    };
  }
  return { decision: "skip", why: "she would not survive covering anyone worth covering" };
}

// Hina: Prophetic Defender. Pull a MULTI-target action onto herself — but only
// when it can't hurt her. Soaking a 3-target spell she is immune to is one of the
// biggest tempo swings the party has.
function propheticPolicy({ ar, reactorActor }) {
  const targets = rowsOf(ar).length || (ar?.targets ?? []).length;
  if (targets < TUNING.propheticMinTargets) {
    return { decision: "skip", why: `only ${targets} target(s) — not worth the redirect` };
  }

  const safe = takesNothingFrom(ar, reactorActor);
  if (safe.safe) return { decision: "apply", why: `soaking a ${targets}-target action — ${safe.why}` };

  // It hurts her, but it can never knock her out (Gravis Alta: a share of CURRENT
  // HP, floored). Taking it for two or more allies is the play a real player makes
  // (user 2026-11-20): she ends low but standing, everyone else is untouched.
  // A no-damage-prop spell (Gravis Alta) has no per-target damage rows; its
  // targets are only on ar.targets.
  const pool = rowsOf(ar).length ? rowsOf(ar) : (ar?.targets ?? []);
  const allies = pool.filter((r) => r?.actorUuid && r.actorUuid !== reactorActor?.uuid).length;
  if (allies >= 2 && cannotKnockOut(ar)) {
    return { decision: "apply", why: `taking a ${allies}-ally hit that can't knock her out` };
  }
  return { decision: "skip", why: "she would actually take damage" };
}

// True when every damage row of the acting skill is a fraction of the target's
// CURRENT HP (floor(CUR_HP * 0.5) …) and the skill has no ordinary damage: such a
// hit can never reach 0 HP. Unknown / anything else → false (not safe).
const CUR_HP_SHARE = /^\s*floor\(\s*CUR_HP\s*\*\s*0?\.\d+\s*\)\s*$/i;
export function cannotKnockOut(ar) {
  let skill = null;
  try { skill = ar?.skillUuid ? globalThis.fromUuidSync?.(ar.skillUuid) : null; } catch { skill = null; }
  const p = skill?.system?.props;
  if (!p) return false;
  const typed = String(p.type_damage ?? "").trim().toLowerCase();
  if (typed && !["none", "n/a", "-", "no"].includes(typed)) return false;
  const rows = Object.values(p.effect_table ?? {}).filter((r) => r && !r.$deleted && r.effect_kind === "deal_damage");
  return rows.length > 0 && rows.every((r) => CUR_HP_SHARE.test(String(r.damage_amount ?? "")));
}

// Keren: Thermokinesis / For Whom the Bell Tolls. Damage riders on HER action.
// Only worth spending when the damage will actually land — pointless against a
// target that resists or ignores the element.
function damageRiderPolicy({ ar, carrierName }) {
  const rows = rowsOf(ar);
  const landing = rows.filter((r) => r?.hit !== false);
  if (!landing.length) return { decision: "skip", why: "nothing is landing" };

  const wasted = landing.every((r) => {
    const aff = String(r?.affinity ?? "NA").toUpperCase();
    return aff === "IM" || aff === "AB" || aff === "RS";
  });
  if (wasted) return { decision: "skip", why: "every target resists or ignores it" };

  return { decision: "apply", why: `${carrierName} — the damage will land` };
}

// ── Element swaps (Gadgets, Thermokinesis) ───────────────────────────────────
// Several augments do the same thing: they let the caster CHOOSE the damage type
// of the action they're riding. That choice is made in a menu that opens after the
// pill is applied — and the sim answers menus with the first option unless a brain
// leaves a hint. So an element-swap augment applied WITHOUT a hint is worse than
// useless: Keren fired Thermokinesis into an Inferex and the menu's first entry was
// Fire, which Inferex ABSORBS. She was healing it.
//
// So: never apply one of these without saying which element, and only apply when
// the swap is a genuine improvement on what the action already does.
const AFF_SCORE = { VU: 3, NA: 1, RS: 0.4, IM: 0, AB: -5 };

function affScore(aff) {
  return AFF_SCORE[String(aff ?? "NA").toUpperCase()] ?? 1;
}

function affinityOfActor(actor, element) {
  try { return String(AR.getAffinityForType(actor, element) ?? "NA").toUpperCase(); }
  catch { return "NA"; }
}

// Best element to switch to against this target, with its affinity.
function bestElementAgainst(target) {
  let best = null;
  for (const el of ELEMENTS) {
    const aff = affinityOfActor(target, el);
    const score = affScore(aff);
    if (!best || score > best.score) best = { element: el, aff, score };
  }
  return best;
}

// Best element across EVERY target the action is about to hit.
//
// This is the whole point of the fix: Zarg's bow reaches two creatures, and the old
// code judged the element against only the FIRST of them. So it never noticed that
// the other one was Ice-weak — and, worse, it could happily switch to an element the
// second target absorbed, healing them with the same volley.
//
// The user's rule, and it's the right one: a weakness on ONE target is worth
// switching for, but ONLY if no other target resists / is immune to / absorbs the new
// element. A shot that melts one enemy and heals the other is not an upgrade.
//
//   - Absorb / Immune on ANY target  → disqualified outright. Never feed an enemy.
//   - Resist on any target           → disqualified while a clean element exists;
//                                      accepted only as a last resort.
//   - Otherwise rank by how many targets are VULNERABLE.
function bestElementAcross(targets) {
  const rank = (el) => {
    const affs = targets.map((t) => affinityOfActor(t, el));
    return {
      element: el,
      affs,
      feeds: affs.some((a) => a === "AB" || a === "IM"),
      resisted: affs.some((a) => a === "RS"),
      vu: affs.filter((a) => a === "VU").length,
      score: affs.reduce((s, a) => s + affScore(a), 0),
    };
  };

  const candidates = ELEMENTS.map(rank).filter((c) => !c.feeds);
  if (!candidates.length) return null;   // every element feeds somebody

  const clean = candidates.filter((c) => !c.resisted);
  const pool = clean.length ? clean : candidates;

  pool.sort((a, b) => (b.vu - a.vu) || (b.score - a.score));
  return pool[0];
}

// These augments do TWO things: buff the damage AND re-point the element. So the
// old "only spend it if the element improves" test was wrong twice over — it hoarded
// the resource, and it ignored the damage buff, which is worth having even when the
// element can't be bettered.
//
// There is no prize for finishing a fight with MP and IP in the bank. If it is
// payable, it fires — and it always names the best available element, because an
// unhinted swap takes option one and can land on something the target ABSORBS.
function elementSwapPolicy({ ar, carrierName, director }) {
  const landing = rowsOf(ar).filter((r) => r?.hit !== false);
  if (!landing.length) return { decision: "skip", why: "nothing is landing" };

  const targets = landing.map((r) => rowActor(r, director)).filter(Boolean);
  if (!targets.length) return { decision: "skip", why: "can't resolve the targets" };

  const best = bestElementAcross(targets);
  if (!best) {
    // Every element on the list would heal or bounce off somebody in the volley.
    return { decision: "skip", why: "no element works on all targets without feeding one" };
  }

  // What the shot already does, summed across the same targets — the bar to beat.
  const current = landing.reduce((s, r) => s + affScore(r.affinity), 0);

  const names = targets.map((t, i) => `${t.name}:${best.affs[i]}`).join(", ");
  const better = best.score > current;

  return {
    decision: "apply",
    why: best.vu
      ? `${carrierName} → ${best.element} (${names})`
      : better
        ? `${carrierName} → ${best.element} (${names})`
        : `${carrierName} → ${best.element}; no weakness to hit, but the damage buff still lands (${names})`,
    hint: { label: best.element },
  };
}

// Gadgets is an element swap paid in IP. The reserve knob stays (set to 0) so a
// future "keep some IP for emergencies" policy has somewhere to live, but by default
// nothing is held back.
function gadgetPolicy(ctx) {
  const ip = numOr(ctx.reactorActor?.system?.props?.current_ip, 0);
  if (ip - TUNING.gadgetIpCost < TUNING.gadgetReserveIp) {
    return { decision: "skip", why: `only ${ip} IP left` };
  }
  return elementSwapPolicy(ctx);
}

// Zarg's other two augments. Barrage (10 MP, creature_performs_action) and Warning
// Shot (free, creature_will_deal_damage) both ride ON his attack — they are not
// things he "casts", which is what he was wrongly doing with his whole turn. The
// pill only appears on his own card when it's eligible, and `available` already
// encodes whether he can pay, so the judgement left to us is simply: is this shot
// worth augmenting? Same test as the other riders — will the damage actually land.
// Warning Shot is an OPENER (user's call): worth it on the first round, after which
// Zarg is better off just putting damage out.
function warningShotPolicy(ctx) {
  const round = ctx.director?.dCombat?.round ?? 0;
  if (!TUNING.warningShotRounds.includes(round)) {
    return { decision: "skip", why: `round ${round} — it's an opener` };
  }
  return damageRiderPolicy(ctx);
}

// Barrage buys the attack a MULTI-TARGET property, and there is no prize for
// finishing a fight with MP in the bank. So: if he can pay, he pays. No hoarding.
//
// Deliberately NOT the damage-rider test — that declines when the target resists,
// which is the wrong question here. Barrage's value is that the shot hits MORE
// PEOPLE, and spreading the volley shortens the fight even against a resistant
// target. The pill only appears when it's affordable and legal in the first place.
function barragePolicy() {
  return { decision: "apply", why: "spends MP to make the shot multi-target — no reason to hoard" };
}

// Potion Rain turns Zarg's consumable into an area effect — one turn, the whole
// party topped up. Free, and it only ever fires on an item he was already using, so
// there is nothing to weigh: take it.
function potionRainPolicy({ director, ar, reactorActor }) {
  // 2026-11-29: not when MOST of the slots would land on Nox Servants, full-HP/MP allies or
  // out-of-play bodies (run 7: 12 splashes reached Servants). Slots = the party side.
  const party = (director?.dCombat?.combatants ?? []).filter((c) => c.side !== "enemy" && !c.isDefeatedLive?.());
  // 2026-11-30: the spread has no per-target switch, so an Undead / Zombie ally on the side
  // (healing him is damage: skill-formulas shouldReverseHeal) makes it all-or-nothing:
  // skip when the potion would defeat him or hurt him more than it heals the others.
  // Those slots also stop counting as "useful" for an HP potion below.
  const item = ar?.item ?? ar?.skill ?? (ar?.skillUuid ? (() => { try { return globalThis.fromUuidSync?.(ar.skillUuid) ?? null; } catch { return null; } })() : null);
  const heal = item ? hpHealOf(item, { level: Number(reactorActor?.system?.props?.level) || 0 }) : { heals: true, amount: 0 };
  const harmedSlot = heal.heals ? party.filter((c) => isHealHarmedDc(c, heal.amount || 1)) : [];
  if (harmedSlot.length) {
    const v = potionRainVerdict({ party, amount: heal.amount, isBeneficiary: (c) => !!c?.actorDoc && !isSummon(c.actorDoc) && !cannotBenefit(c.actorDoc) });
    if (v?.decision === "skip") {
      SimMode.note("undead-heal", `avoided: Potion Rain skipped: ${v.why}`, { event: "avoided", item: "Potion Rain", verdict: "refused", victims: harmedSlot.map((c) => c.name ?? null) });
      return { decision: "skip", why: v.why };
    }
  }
  const isSup = (c) => !!c?.actorDoc && !isSummon(c.actorDoc) && !cannotBenefit(c.actorDoc) && !(heal.heals && isHealHarmedDc(c, heal.amount || 1));
  const m = mostSlotsWasted(party, isSup, { wasteFraction: TUNING.potionRainWasteFraction });
  if (m.wasted) return { decision: "skip", why: `only ${m.useful} of ${m.slots} slots would help (Servants / full HP and MP)` };
  return { decision: "apply", why: `spreads the potion: ${m.useful} of ${m.slots} slots help` };
}

// Hina: Fugitive Experiment. An OPTIONAL cost waiver paid in a self-harm counter
// (Instability; 10 of it drops her to 0 HP). A player is asked and declines while the
// normal price is payable; the sim's blanket default `apply` burned it on every spell
// and killed her by round 3. GENERAL rule (see isSelfHarmWaiver): any ask-mode carrier
// whose own effect_table both waives a cost (adjust_cost subtract) and ADDS charges to
// self (adjust_charges add, target self). Fugitive Experiment is also named in POLICIES
// so it still works if its effect rows are ever renamed.
export function isSelfHarmWaiver(carrierDoc) {
  const rows = Object.values(carrierDoc?.system?.props?.effect_table ?? {}).filter((r) => r && !r.$deleted);
  const waives = rows.some((r) => r.effect_kind === "adjust_cost" && norm(r.cost_operation) === "subtract");
  const harms = rows.some((r) => r.effect_kind === "adjust_charges" && norm(r.charge_operation) === "add"
    && (!r.target_ref || norm(r.target_ref) === "self"));
  return waives && harms;
}

function selfHarmWaiverPolicy({ ar, reactorActor, carrierName }) {
  const c = ar?.costSerialized ?? {};
  const props = reactorActor?.system?.props ?? {};
  const price = [["hp", "current_hp"], ["mp", "current_mp"], ["ip", "current_ip"]]
    .map(([k, prop]) => ({ k, need: numOr(c[k], 0), have: numOr(props[prop], 0) }))
    .filter((x) => x.need > 0);
  if (!price.length) return { decision: "skip", why: "nothing to waive" };
  // HP must stay above 0 after paying; MP/IP just need to cover it.
  const short = price.find((x) => (x.k === "hp" ? x.have <= x.need : x.have < x.need));
  if (short) return { decision: "apply", why: `cannot pay ${short.need} ${short.k.toUpperCase()} (has ${short.have}) - ${carrierName} is the only way` };
  return { decision: "skip", why: `can pay ${price.map((x) => `${x.need} ${x.k.toUpperCase()}`).join(" + ")}; declines the self-harm waiver` };
}

// Cataclysm: an MP overcharge on her spell (+5 damage per 10 MP, the sim's prompt
// takes the max). Inside a Bimagus free cast it is paid from the Bimagus budget, not
// her MP, and it is what lets the SECOND spell exist (the Encore cap is half the first
// spell's cost, overcharge included) — so there it is always taken. On a normal cast
// it costs real MP: taken only if she keeps enough for her next Bimagus.
// Run 6: applied 22 times by the run default, always inside Iceberg.
function overchargePolicy({ ar, reactorActor, carrierName }) {
  const landing = rowsOf(ar).filter((r) => r?.hit !== false);
  if (rowsOf(ar).length && !landing.length) return { decision: "skip", why: "nothing is landing" };
  if (landing.length && landing.every((r) => ["IM", "AB"].includes(String(r?.affinity ?? "NA").toUpperCase()))) {
    return { decision: "skip", why: "every target ignores it" };
  }
  const budgetCast = ar?.actionIsFreeCast === true
    || (reactorActor?.effects ?? []).some?.((e) => !e?.disabled && /bimagus/i.test(String(e?.name ?? "")));
  if (budgetCast) return { decision: "apply", why: `${carrierName} inside a free double cast — paid from its budget` };
  const mp = numOr(reactorActor?.system?.props?.current_mp, 0);
  const cost = numOr(ar?.costSerialized?.mp, 0);
  const left = mp - cost - TUNING.overchargeMaxMp;
  if (left >= TUNING.overchargeMpReserve) return { decision: "apply", why: `${carrierName}: keeps ${left} MP` };
  return { decision: "skip", why: `${carrierName}: would leave ${left} MP (< ${TUNING.overchargeMpReserve})` };
}

const POLICIES = {
  // Defensive redirects.
  "protect": protectPolicy,
  "prophetic defender": propheticPolicy,

  // Element swaps — these CHOOSE the damage type, so they must never fire without
  // naming it (see elementSwapPolicy).
  "thermokinesis": elementSwapPolicy,
  "gadgets": gadgetPolicy,

  // Plain damage riders — no choice to make, just "is this worth spending on".
  "for whom the bell tolls": damageRiderPolicy,
  "warning shot": warningShotPolicy,

  // Spend-to-win: these buy REACH, not just damage, so they fire whenever payable.
  "barrage": barragePolicy,

  // Economy.
  "potion rain": potionRainPolicy,

  // MP overcharge riders.
  "cataclysm": overchargePolicy,

  // Optional cost waivers paid in self-harm.
  "fugitive experiment": selfHarmWaiverPolicy,
};

// ── Public ───────────────────────────────────────────────────────────────────
// Decide every UNDECIDED (i.e. ask-mode) pill on this card. Auto-fire ("on"/
// "force") and "off" pills are already resolved by the card itself and are not
// ours to touch. Returns [{ rowKey, carrierUuid, decision, hint }].
export function decideReactions({ cardReactions, ar, director, decided }) {
  const out = [];
  const fallback = SimMode.config?.reactions === "apply" ? "apply" : "skip";

  for (const p of cardReactions ?? []) {
    const key = `${p.rowKey}:${p.carrierUuid}`;
    if (decided?.has(key)) continue;          // auto-fire / off — already settled

    // Dimmed = can't pay for it. Say so out loud: "Zarg never spends IP" could just
    // as easily have been this, and a silent `continue` gives you nothing to go on.
    if (p.available === false) {
      SimMode.note("reaction", `${p.reactorActorName ?? p.carrierName}: ${p.carrierName} unavailable (${p.unavailableReason ?? "?"})`);
      continue;
    }

    // WHO is reacting?
    //
    // `reactorActorUuid` is only populated for a THIRD-PARTY reaction — Protect on an
    // ally's card, where the reactor is not the one acting. For a SELF-carried
    // reaction (Gadgets, Thermokinesis, Barrage) it is null, because the reactor IS
    // the action-taker.
    //
    // The old fallback was `carrierUuid`, which is the ITEM the reaction lives on —
    // not an actor. So every self-carried reaction resolved its "reactor" to a skill
    // document, read `current_ip` off it, got 0, and concluded it couldn't afford
    // itself. That is why Zarg reported "only 0 IP left" no matter how much IP he had,
    // and why he never once infused an arrow. Thermokinesis was silently dead the same
    // way.
    const reactorActor =
      actorOf(p.reactorActorUuid, director)
      ?? actorOf(ar?.attackerActorRef, director)
      ?? actorOf(ar?.attacker?.actorUuid, director);

    if (!reactorActor) {
      SimMode.note("reaction", `${p.carrierName}: skipped — could not resolve who is reacting`);
      continue;
    }

    // A MONSTER's reaction (the Iron Colossus's Protect) is the monster's AI call,
    // made by monster-reaction-autopilot.js on the same card — never a party policy.
    if (p.reactorActorUuid && (director?.dCombat?.combatants ?? []).some((c) => c.side === "enemy" && (c.actorDoc?.uuid === p.reactorActorUuid || c.actorUuid === p.reactorActorUuid))) continue;

    const name = norm(p.carrierName);
    // A test can pin a reaction ON (sim.run forceReactions) when its subject sits
    // behind one: Paladin Armor needs Blanche to actually Protect.
    if ((SimMode.config?.forceReactions ?? []).some((n) => norm(n) === name)) {
      SimMode.note("reaction", `${reactorActor.name}: USES ${p.carrierName} — forced by the run`);
      out.push({ rowKey: p.rowKey, carrierUuid: p.carrierUuid, decision: "apply" });
      continue;
    }
    let policy = POLICIES[name];
    if (!policy) {
      let carrierDoc = null;
      try { carrierDoc = p.carrierUuid ? globalThis.fromUuidSync?.(p.carrierUuid) : null; } catch { carrierDoc = null; }
      if (isSelfHarmWaiver(carrierDoc)) policy = selfHarmWaiverPolicy;
    }

    if (!policy) {
      SimMode.note("reaction", `${reactorActor.name}: ${p.carrierName} → ${fallback} (no policy; run default)`);
      out.push({ rowKey: p.rowKey, carrierUuid: p.carrierUuid, decision: fallback });
      continue;
    }

    let verdict;
    try {
      verdict = policy({ ar, reactorActor, director, carrierName: p.carrierName });
    } catch (e) {
      warn(`[SIM] reaction-brain: ${p.carrierName} policy threw — skipping it`, e);
      verdict = { decision: "skip", why: "policy error" };
    }

    SimMode.note(
      "reaction",
      `${reactorActor.name}: ${verdict.decision === "apply" ? "USES" : "holds"} ${p.carrierName}` +
      (verdict.why ? ` — ${verdict.why}` : "")
    );

    // Journal the REJECTIONS too, with the state they were judged against. "He never
    // used Gadgets" and "he considered Gadgets and thought he had 0 IP" look identical
    // from outside and need completely different fixes.
    Journal.write("reaction", `${p.carrierName}: ${verdict.decision}`, {
      actor: reactorActor.name,
      carrier: p.carrierName,
      decision: verdict.decision,
      why: verdict.why ?? null,
      hint: verdict.hint?.label ?? null,
      // The resources the policy actually looked at — the thing that was wrong for
      // three rounds of debugging.
      reactorIp: numOr(reactorActor.system?.props?.current_ip, null),
      reactorMp: numOr(reactorActor.system?.props?.current_mp, null),
      targets: rowsOf(ar).map((r) => ({
        name: r.name, hit: r.hit, damage: r.damage, affinity: r.affinity,
      })),
    });

    out.push({ rowKey: p.rowKey, carrierUuid: p.carrierUuid, decision: verdict.decision, hint: verdict.hint ?? null });
  }

  return out;
}

// Has Blanche already spent her Protect this round? Hina's heal is explicitly
// gated on this — she stays on the offensive while the party still has its
// defensive answer available.
export function protectExhausted(round) {
  return SimMode.spent(round, "blanche-protect") >= TUNING.protectPerRound;
}

// SAFETY NET. The Thermokinesis bug was not really about Thermokinesis: ANY augment
// that opens an element menu will, without a hint, take the menu's first option —
// and if that happens to be Fire and the target absorbs Fire, we heal it. A policy
// per augment fixes the ones we know about; this covers the ones we don't.
//
// Returns the best element to use against the action's primary target, so a picker
// that finds itself looking at a list of elements with no explicit hint has
// something sane to fall back on instead of "whatever is at the top".
export function bestElementForCard(ar, director = null) {
  const landing = rowsOf(ar).filter((r) => r?.hit !== false);
  const targets = landing.map((r) => rowActor(r, director)).filter(Boolean);
  if (!targets.length) return null;
  // Across ALL targets, not just the first — a multi-target shot must not pick an
  // element that one enemy is weak to and another absorbs.
  return bestElementAcross(targets)?.element ?? bestElementAgainst(targets[0])?.element ?? null;
}
