// Support value — "is this worth spending a support action on?" (sim brain, 2026-11-29).
//
// Pure helpers, no Foundry imports (so the tests run them on fake rosters and every
// brain file can import them without a cycle). Three general notions:
//
//   safeRound(foes)        no foe on the field can act this round (Nidhogg's "Crystal
//                          Round": the dragon is down, the only foe is the Sealing
//                          Crystal, which takes no turns). Read from the roster's own
//                          activation counts, never from a boss name or id.
//   isInconsequential(dc)  a companion / summon / battlefield object that deals no
//                          damage: losing it costs the party nothing, so it never
//                          outranks a PC for a heal, an item or a Protect.
//   debuffValue(...)       which of a character's debuffs matters THIS turn (lowers the
//                          attribute dice he is about to roll, or ticks damage).

import { isDamaging, aimsAtFoes } from "./damage-estimate.js";

const NS = "fabula-ultima-companion";
const props = (d) => d?.system?.props ?? {};
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const truthy = (v) => v === true || v === "true" || v === 1 || v === "1";

// ── Safe round ──────────────────────────────────────────────────────────────
// A foe "can act" when it has activations per round or left this round. An unreadable
// roster row (no turnsPerRound at all) is assumed to act: the safe answer is "not safe".
export function foeCanAct(c) {
  const per = num(c?.turnsPerRound);
  if (per === null) return true;
  if (per > 0) return true;
  const rem = num(c?.turnsRemaining);
  return rem !== null && rem > 0;
}

export function safeRound(foes = []) {
  return foes.length > 0 && foes.every((f) => !foeCanAct(f));
}

// ── Inconsequential allies ──────────────────────────────────────────────────
// Companion / summon / battlefield-object markers, on the token or the actor. Read the
// way the engine stamps them (director-init isPersistentSummon, skill-effects summonedBy,
// hazard-brain conflictObject).
const COMPANION_FLAGS = ["isPersistentSummon", "isSummon", "isPhantasm", "isNumen", "summonedBy", "conflictObject", "soulFragmentOwner", "bdObject"];

export function isCompanionLike(dc) {
  const tf = dc?.tokenDoc?.flags?.[NS] ?? {};
  const af = dc?.actorDoc?.flags?.[NS] ?? {};
  if (truthy(props(dc?.actorDoc).isSummon)) return true;
  return COMPANION_FLAGS.some((k) => truthy(tf[k]) || truthy(af[k]) || (typeof tf[k] === "string" && tf[k]) || (typeof af[k] === "string" && af[k]));
}

// Any item that can hurt a foe (an attack, or a damaging active / spell / skill).
export function hasOffensiveAction(actorDoc) {
  for (const item of actorDoc?.items ?? []) {
    const st = String(props(item).skill_type ?? "").trim().toLowerCase();
    if (!["attack", "active", "skill", "spell"].includes(st)) continue;
    if (st === "attack") return true;
    if (isDamaging(item) && aimsAtFoes(item)) return true;
  }
  return false;
}

export function isInconsequential(dc) {
  return isCompanionLike(dc) && !hasOffensiveAction(dc?.actorDoc);
}

// ── Debuff value (Lion Dance) ───────────────────────────────────────────────
const ATTR_KEY = /^(?:system\.props\.)?(?:bonus_)?(dex|ins|mig|wlp)(?:_current|_bonus|_mod)?$/i;
const BONUS_KEY = /^(?:system\.props\.)?bonus_(dex|ins|mig|wlp)$/i;

// What one debuff AE does, read from its own data (changes + tick reaction row).
//   { attrs: ["mig"], ticks: bool, known: bool }
export function classifyDebuff(effect) {
  const attrs = [];
  for (const c of effect?.changes ?? []) {
    const m = String(c?.key ?? "").match(BONUS_KEY) ?? String(c?.key ?? "").match(ATTR_KEY);
    const v = num(c?.value);
    if (m && (v === null || v < 0)) attrs.push(m[1].toLowerCase());
  }
  const rows = Object.values(effect?.flags?.[NS]?.reactionConfig?.effect_table ?? {});
  const ticks = rows.some((r) => r && !r.$deleted && r.effect_kind === "deal_damage");
  const known = attrs.length > 0 || ticks || (effect?.changes ?? []).length > 0;
  return { attrs, ticks, known };
}

// Which of `actorDoc`'s debuffs (AEs carrying `tag`) matter this turn.
//   attackAttrs : the attribute dice his next attack rolls (null = unknown -> any attribute)
//   hpFraction  : his current HP / max HP (a tick matters only when it could drop him)
//   tickBelow   : below this HP fraction a damage tick "could drop him"
// -> { matters, best: effect|null, why, any: bool (carries at least one tagged debuff) }
export function debuffValue(actorDoc, tag, { attackAttrs = null, hpFraction = 1, tickBelow = 0.35 } = {}) {
  const want = String(tag ?? "").toLowerCase();
  const list = [];
  for (const e of actorDoc?.effects ?? []) {
    if (!e || e.disabled) continue;
    if (String(e.flags?.[NS]?.lifetimeMode ?? "").toLowerCase() === "persistent_counter") continue;
    const tags = e.system?.tags;
    const arr = Array.isArray(tags) ? tags : (tags instanceof Set ? [...tags] : []);
    if (!arr.map((t) => String(t).toLowerCase()).includes(want)) continue;
    list.push(e);
  }
  if (!list.length) return { matters: false, best: null, why: "no debuff to cure", any: false };
  const scored = list.map((e) => {
    const k = classifyDebuff(e);
    const hit = k.attrs.filter((a) => !attackAttrs || attackAttrs.includes(a));
    let score = 0, why = "";
    if (hit.length) { score = 2 + hit.length; why = `lowers ${hit.join("/").toUpperCase()}, which his next attack rolls`; }
    else if (k.ticks && hpFraction <= tickBelow) { score = 2; why = `ticks damage at ${Math.round(hpFraction * 100)}% HP`; }
    else if (!k.known) { score = 1; why = "effect unknown to the brain (kept as before)"; }
    return { e, score, why };
  }).sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (top.score > 0) return { matters: true, best: top.e, why: top.why, any: true };
  return { matters: false, best: null, why: `${list.map((e) => e.name).join(", ")}: no effect on his next attack`, any: true };
}

// ── Multi-slot items (Potion Rain) ──────────────────────────────────────────
// Slots = every party-side body the splash can reach; useful = a supportable member
// whose HP or MP is below max. True when MOST slots would be wasted (Servants, full
// HP / MP, out of play). `isSupportable(dc)` is passed in (player-brain owns it).
export function mostSlotsWasted(partyRows, isSupportable, { wasteFraction = 0.5 } = {}) {
  const slots = partyRows.length;
  if (!slots) return { wasted: false, slots: 0, useful: 0 };
  const hurt = (dc) => {
    const p = props(dc?.actorDoc);
    const hp = num(p.current_hp), mhp = num(p.max_hp), mp = num(p.current_mp), mmp = num(p.max_mp);
    return (hp !== null && mhp > 0 && hp < mhp) || (mp !== null && mmp > 0 && mp < mmp);
  };
  const useful = partyRows.filter((dc) => isSupportable(dc) && !isInconsequential(dc) && hurt(dc)).length;
  return { wasted: (slots - useful) / slots > wasteFraction, slots, useful };
}
