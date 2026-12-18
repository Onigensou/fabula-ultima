// ============================================================================
// Attack takeovers — runtime. Rules: attack-takeover-rules.js; animations:
// attack-takeover-anims.js (generated, loaded on first use).
//
// director-animation.resolveAnimationSpec asks here before the weapon's own
// animation. play_animation asks here so a move whose animation already played
// as the attack never plays a second time.
// ============================================================================

import { log, warn } from "./logger.js";
import { readTakeover, planTakeover, takeNames, weaponLook, multiFromText } from "./attack-takeover-rules.js";
import { pickAttack, normalizeCategory, normalizeElement, summarizeOutcome } from "./action-anim-rules.js";

const NS = "fabula-ultima-companion";
export const takeoverOf = (item) => readTakeover(item?.flags?.[NS]?.attackTakeover);

// the clips each move draws, so an attack loads its own and no more (the weapon's clip is added per attack)
const PX = (k, layers = ["front", "light"]) => layers.map((l) => `px_${k}_${l}`);
const GUN = ["gg_burst_anim02", "gg_spark_anim01"];
const MOVE_CLIPS = {
  counter: PX("bb_parry"), bladestorm: PX("bb_spin", ["back", "front", "light"]), bone: [...PX("bb_blunt"), "054_powerdown_1"],
  breach: [...PX("bb_shield", ["back", "front", "light"]), "054_powerdown_1"], tempest: PX("bb_xslash"), barrage: GUN,
  warning: [...PX("bb_spark"), ...GUN, "054_powerdown_1"], crossfire: [...PX("bb_parry"), ...GUN], hawkeye: ["051_powerup_1", ...GUN],
  // wave 2 (core-heroic)
  heartbreaker: [...PX("dark_burst", ["back", "front", "light"]), ...PX("dark_crescent")], fleeting: PX("bb_parry"),
  disarm: PX("sym_bloom_gold", ["back", "front", "light"]), withstand: [...PX("pool_amber"), ...PX("spot_green"), "051_powerup_1"],
  // wave 3 (core-wave3)
  volcano: PX("fire_pillar", ["back", "front", "light"]), comet: PX("astral_smite", ["back", "front", "light"]), magicguard: PX("sym_break_forbiddance"),
  predictable: PX("sym_bind_indigo"), ironforest: [...PX("sym_bind_indigo"), "054_powerdown_1"], mathemagic: [], tripleslash: PX("bb_xslash"),
};

let _anims = null;
const anims = () => (_anims ??= import("./attack-takeover-anims.js"));

async function scriptFor(moves, weaponClip) {
  const A = await anims();
  const want = new Set([...moves.flatMap((m) => MOVE_CLIPS[m] ?? []), weaponClip].filter(Boolean));
  const clips = Object.fromEntries([...want].sort().filter((k) => A.CLIPS[k]).map((k) => [k, A.CLIPS[k]]));
  return A.ATTACK_PLAN_SCRIPT.replace('"__ASSETS__"', () => JSON.stringify({ clips, sfx: A.SFX }));
}

// The carriers on this attack: what was accepted on the card, the target-adding moves (kept off that list), and the
// skill that granted the attack when it is a free one.
async function carriersOf(ar) {
  const out = [];
  const add = async (uuid, o = {}) => {
    if (!uuid) return;
    let doc = null; try { doc = await fromUuid(uuid); } catch { doc = null; }
    const item = doc?.documentName === "ActiveEffect" ? null : doc;
    const takeover = takeoverOf(item);
    if (takeover) out.push({ id: item.uuid, takeover, names: takeNames(takeover, item.system?.props?.effect_table, o.picks), ...o });
  };
  for (const c of ar.acceptedCardReactions ?? []) {
    if (c?.carrierKind && c.carrierKind !== "item") continue;
    await add(c.carrierUuid, { picks: c.chosenMenuPicks ?? null, asked: c.mode !== "force" && c.mode !== "on", reactorTokenUuid: c.reactorTokenUuid ?? null, reactorActorUuid: c.reactorActorUuid ?? null,
      hits: Array.isArray(c.appliesToTargetUuids) ? c.appliesToTargetUuids.length : null });
  }
  for (const c of ar.acceptedAddTargets ?? []) await add(c.carrierUuid, {});
  await add(ar.freeActionGrant?.sourceItemUuid, { granted: true });
  for (const c of out) if (!c.reactorTokenUuid && c.reactorActorUuid) {
    c.reactorTokenUuid = (canvas?.tokens?.placeables ?? []).find((t) => t.actor?.uuid === c.reactorActorUuid)?.document?.uuid ?? null;
  }
  return out;
}

/**
 * The takeover for this action result, or null.
 * → { mode: "impact", carriers } or { mode: "takeover"|"interrupt", script, variant, moves, casterTokenUuid?, targetTokenUuids? }
 * ownCinematic: the weapon has an animation script of its own.
 */
export async function resolveAttackTakeover(ar, { ownCinematic = false } = {}) {
  if (!ar || ar.kind !== "Attack" || ar.negated) return null;
  // Tamer: the All-Out Attack accepted on this attack takes the whole shot over (tm_allout, camera carrier)
  if ((ar.acceptedCardReactions ?? []).length) { const ao = await (await import("../tamer/tamer-anim.js")).allOutTakeover(ar); if (ao) return ao; }
  let carriers = [];
  try { carriers = await carriersOf(ar); } catch (e) { warn("[Takeover] reading the carriers threw", e); return null; }
  if (!carriers.length) return null;
  const rows = ar.perTargetResults ?? [];
  const plan = planTakeover(carriers, {
    targetCount: (ar.targets ?? []).length, range: ar.weapon?.range ?? null,
    anyHit: rows.length ? rows.some((r) => r?.hit) : true,
    chain: !!(ar.chainPlan && !ar.chainPlan.single) || !!(ar.chain && !ar.chainPlan), ownCinematic,
  });
  if (!plan) return null;
  if (plan.mode === "impact") return plan;
  const outcome = summarizeOutcome(rows);
  const w = ar.weapon ?? {};
  // animWeaponType: an NPC action's family label never changes its look (action-weapon-category.js)
  let cat = ("animWeaponType" in w ? w.animWeaponType : w.weaponType), el = w.damageType, wUuid = w.uuid;
  if (plan.mode === "interrupt") {
    // the shot is the interrupter's: its own ranged weapon
    const rt = plan.reactorTokenUuid ? await fromUuid(plan.reactorTokenUuid).catch(() => null) : null;
    const rw = (rt?.actor?.items?.contents ?? []).find((i) => i.system?.props?.isEquipped && /ranged/i.test(String(i.system.props.weapon_range ?? i.system.props.range ?? "")));
    if (!rt) return null;
    cat = rw?.system?.props?.category ?? rw?.system?.props?.weapon_type ?? "Firearm"; el = "Physical"; wUuid = null;
  }
  const pick = pickAttack({ category: normalizeCategory(cat), element: normalizeElement(ar.damageType ?? el), outcome: outcome === "miss" ? "hit" : outcome });
  const wpn = weaponLook(pick);
  if (plan.mode === "interrupt") {
    const v = { interrupt: plan.move, wpn };
    return { mode: "interrupt", moves: [plan.move], variant: JSON.stringify(v), script: await scriptFor([plan.move], wpn.clip),
      casterTokenUuid: plan.reactorTokenUuid,
      targetTokenUuids: [ar.attacker?.tokenUuid, ...(ar.targets ?? []).map((t) => t.tokenUuid)].filter(Boolean) };
  }
  const moves = [plan.windup, plan.windup2, plan.strike, ...plan.losers].filter(Boolean);
  const v = { windup: plan.windup, windup2: plan.windup2, strike: plan.strike, losers: plan.losers, takes: plan.takes, wpn,
    multi: Math.max(1, await weaponMulti(wUuid, w.skillTarget)), enemyMissed: ar.freeActionGrant?.sourceTrigger === "creature_miss_action" };
  return { mode: "takeover", moves, variant: JSON.stringify(v), script: await scriptFor(moves, wpn.clip) };
}

async function weaponMulti(uuid, text) {
  let t = text ?? null;
  if (!t && uuid) { try { t = (await fromUuid(uuid))?.system?.props?.skill_target ?? null; } catch { t = null; } }
  return multiFromText(t);
}

// ── play_animation's question ───────────────────────────────────────────────
// For an item that takes attacks over: "skip" (its animation already was the attack, or the card is still up) or
// "impact" (the weapon kept its own animation: show the effect only).
export function playAnimationVerdict(item, ctx, director) {
  const t = takeoverOf(item);
  if (!t || item?.flags?.[NS]?.animSolo) return null;   // a move with a solo show (Hawkeye: take aim) plays it
  if (ctx?.payload?._preRoll) return "skip";
  const played = director?.ctx?.attackTakeover ?? null;
  if (played && played.actionId === (director?.ctx?.actionResult?._instanceId ?? null)) return played.mode === "impact" ? "impact" : "skip";
  return "skip";
}

/** The effect-only play of one move (Chain weapons, weapons with their own cinematic). */
export async function impactSpec(item, picks) {
  const t = takeoverOf(item);
  if (!t) return null;
  const names = takeNames(t, item.system?.props?.effect_table, picks);
  if (!["bone", "warning", "breach"].includes(t.move)) return null;
  return { script: await scriptFor([t.move], null), variant: JSON.stringify({ impact: [t.move], takes: { [t.move]: names.length ? names : t.takes.slice(0, 1) } }) };
}

/** A move that plays alone from an item (Hawkeye's aim): flags.animSolo = { move, take }. A play_animation row may pick the take:
 *  "<skill>#<n>" (Volcano#1 = every enemy, Predictable!#2 = the Objective seal); "snap" = Hawkeye's take 1. */
export async function soloSpec(item, variant = null, ar = null) {
  const f = item?.flags?.[NS]?.animSolo;
  if (!f?.move) return null;
  // another family's module-borne moves (Chimerist: Consume, Pathogenesis)
  if (f.family === "chimerist") return (await import("../chimerist/mimic-anim.js")).soloSpec(f);
  if (f.family === "reaper") return (await import("../reaper/reaper-anim.js")).soloSpec(f, variant);
  // Illusionist / Orator / Tinkerer: the action's own picks (ar: pre-activate menus, rolls, targets) choose the take
  if (f.family === "ilt") return (await import("../ilt/ilt-anim.js")).soloSpec(f, variant, ar, item);
  // Commander / Dancer / Chanter (High Fantasy Atlas): the action's picks and sides choose the take; rows name the later ones
  if (f.family === "hfa") return (await import("../hfa/hfa-anim.js")).soloSpec(f, variant, ar, item);
  // Floralist / Invoker / Merchant (Natural Fantasy Atlas): Invocation's picked option chooses the take; rows may name one
  if (f.family === "nfa") return (await import("../nfa/nfa-anim.js")).soloSpec(f, variant, ar, item);
  // Esper / Mutant / Pilot (Techno Fantasy Atlas): the chain's tfa_plan, the caster's vehicle / therioforms, the targets
  if (f.family === "tfa") return (await import("../tfa/tfa-anim.js")).soloSpec(f, variant, ar, item);
  // Necromancer (Bonus 01): the row names the take; the caster's Grave Points / the action's Shaken-or-Weak hit fill the plan
  if (f.family === "necro") return (await import("../necro/necro-anim.js")).soloSpec(f, variant, ar, item);
  // Hunter (Low Fantasy Atlas): the hunter_anim row's plan (targets, contest losers, flyers) or the Track rider (ar = the struck prey)
  if (f.family === "hun") return (await import("../hunter/hunter-anim.js")).soloSpec(f, variant, ar, item);
  // Ace of Cards (bonus class): the row's plan (JSON) or bare take picks the take; the cards, type and outcomes ride in it
  if (f.family === "ace") return (await import("../ace/ace-anim.js")).soloSpec(f, variant, ar, item);
  if (f.family === "monk") return (await import("../monk/monk-anim.js")).soloSpec(f, variant, ar, item);
  // Tamer (Dark Fantasy Atlas): a creature attack (tm_strike from the hidden attack item) or a code-played take (JSON plan)
  if (f.family === "tamer") return (await import("../tamer/tamer-anim.js")).soloSpec(f, variant, ar, item);
  // Begin / Channel / Complete Ritual: the discipline's colour and the roll's result come from the action and the ritual's clock
  if (f.family === "cc") return (await import("../core-classes/cc-anim.js")).soloSpec(f, variant, ar, item);
  // Hexer (Dark Fantasy Atlas): the action's picks / the row's token choose the take; Abyss plays on the camera carrier
  if (f.family === "hexer") return (await import("../hexer/hexer-anim.js")).soloSpec(f, variant, ar, item);
  if (f.family === "ritual") return (await import("../ritual-system/ritual-anim.js")).soloSpec(f, variant, ar, item);
  // Slayer (Dark Fantasy Atlas): the slayer_anim row's plan or the Weak Point rider (ar = the rider's foe / hitter / amount)
  if (f.family === "sly") return (await import("../slayer/slayer-anim.js")).soloSpec(f, variant, ar, item);
  // Tailor (custom class): the row's / turn's take or plan; code calls pass the Model, foes and puppet (tailor-anim.js)
  if (f.family === "tlr") return (await import("../tailor/tailor-anim.js")).soloSpec(f, variant, ar, item);
  return { script: await scriptFor([f.move], null), variant: JSON.stringify({ solo: f.move, take: variant === "snap" ? 1 : /^\d+$/.test(String(variant ?? "")) ? Number(variant) : Number(f.take ?? 0) }) };
}

export function noteTakeover(director, ar, t) {
  if (!director?.ctx) return;
  director.ctx.attackTakeover = t ? { actionId: ar?._instanceId ?? null, mode: t.mode, moves: t.moves ?? [] } : null;
  if (t) log(`ANIMATION: ${t.mode === "impact" ? "takeover moves keep the weapon's animation" : `takeover — ${t.moves.join(" + ")}`}`);
}
