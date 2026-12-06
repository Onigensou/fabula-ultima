// Undead heal brain — the sim party does not heal an ally that healing would HARM.
//
// The rule is the engine's: skill-formulas.js `shouldReverseHeal(actor, { resource: "hp", amount })`
// (Undead species unless flagged healReversalExempt, the Zombie status, or False Idol's
// heal_reversed_all) turns a positive HP restore into damage (skill-effects.js
// applyReversedHealDamage). This file asks that SAME function; there is no name test.
//
// What the brain does with it:
//   - healTargets(): the ally list every HEAL decision reads, minus heal-harmed allies.
//   - guardHeal():   the backstop on every bundle the api builds (castOn / useItem /
//                    createItem). Single-target on him: refused. "Up to N": he is dropped.
//                    A true all-allies heal (cannot be aimed): scored as
//                    (HP it restores on the others) - (harm to him), skipped when it would
//                    defeat him or the net is not positive.
//   - Potion Rain:   potionRainVerdict() decides apply / skip the same way (the spread has
//                    no per-target switch, so it is all or nothing).
//   - Log:           SimMode note kind "undead-heal", prefix `avoided:` (steered away or
//                    skipped) or `harmed:` (it happened anyway, who and how much).
//
// Pure except the tracker and the notes.

import { SimMode } from "./sim-mode.js";
import { shouldReverseHeal } from "../skill-formulas.js";

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const props = (d) => d?.system?.props ?? {};

// Amount assumed when a heal's size cannot be read (a formula this file cannot evaluate).
export const UNDEAD_HEAL = { unknownAmount: 50 };

// ── The engine's test ───────────────────────────────────────────────────────
export function isHealHarmed(actorDoc, amount = 1) {
  try { return !!actorDoc && shouldReverseHeal(actorDoc, { resource: "hp", amount: Math.max(1, num(amount, 1)) }); }
  catch { return false; }
}
export const isHealHarmedDc = (dc, amount = 1) => isHealHarmed(dc?.actorDoc, amount);

// ── Does this item restore HP, and how much? ────────────────────────────────
const rowsOf = (t) => (Array.isArray(t) ? t : Object.values(t ?? {})).filter((r) => r && !r.$deleted);

function evalAmount(raw, level) {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n;
  const s = String(raw).replace(/CHAR_LEVEL/g, String(num(level)));
  if (!/^[0-9+\-*/().,\s]*(?:(?:floor|min|max|ceil|round)\b[0-9+\-*/().,\s]*)*$/.test(s)) {
    const first = /\d+/.exec(s);
    return first ? Number(first[0]) : null;
  }
  try { const v = Function(`"use strict";const {floor,min,max,ceil,round}=Math;return (${s});`)(); return Number.isFinite(v) ? v : null; }
  catch { return null; }
}

// { heals: bool, amount: number } — what the item does to HP, read by behaviour
// (a grant row on hp, or type_damage naming healing), never by name.
export function hpHealOf(item, { level = 0 } = {}) {
  const p = item?.system?.props ?? {};
  let amount = 0, heals = false;
  for (const r of rowsOf(p.effect_table)) {
    if (String(r.effect_kind ?? "").toLowerCase() !== "grant" || String(r.grant_resource ?? "").toLowerCase() !== "hp") continue;
    heals = true;
    amount = Math.max(amount, evalAmount(r.grant_amount, level) ?? UNDEAD_HEAL.unknownAmount);
  }
  if (!heals) {
    const td = String(p.type_damage ?? "").trim().toLowerCase();
    if (td === "hp" || td === "healing" || td === "heal") {
      heals = true;
      amount = num(p.damage_bonus) || UNDEAD_HEAL.unknownAmount;
    }
  }
  return { heals, amount };
}

// "Up to three creatures" / "any number": the caster may leave someone out.
export function isOptionalTarget(item) {
  return /\bup to\b|\bany number\b|\bone or more\b|\bchoose\b/i.test(String(item?.system?.props?.skill_target ?? ""));
}

// ── The decision ────────────────────────────────────────────────────────────
// Returns { targets, harmed:[{dc,dmg,defeats}], verdict } where verdict is
//   "ok"       nothing is harmed (targets is the input),
//   "steered"  he was dropped from an optional list (targets is what is left),
//   "refused"  do not cast it (single target on him, or a forced all-allies heal that
//              defeats him / nets nothing).
//   "accepted" a forced heal that is still worth it: harm is small next to the good done.
export function guardHeal({ item, targetDcs, level = 0 }) {
  const list = targetDcs ?? [];
  const h = hpHealOf(item, { level });
  if (!h.heals) return { targets: list, harmed: [], verdict: "ok", heal: h };
  const harmed = list.filter((dc) => isHealHarmedDc(dc, h.amount))
    .map((dc) => { const hp = num(props(dc.actorDoc).current_hp); return { dc, dmg: Math.min(h.amount, hp), defeats: h.amount >= hp }; });
  if (!harmed.length) return { targets: list, harmed: [], verdict: "ok", heal: h };
  const rest = list.filter((dc) => !harmed.some((x) => x.dc === dc));
  const forced = /\ball\b/i.test(String(item?.system?.props?.skill_target ?? "")) && !isOptionalTarget(item);
  if (!forced) {
    // Single target, or an optional list: he is simply not chosen.
    if (!rest.length) return { targets: [], harmed, verdict: "refused", heal: h };
    return { targets: rest, harmed, verdict: "steered", heal: h };
  }
  const good = rest.reduce((t, dc) => {
    const p = props(dc.actorDoc);
    return t + Math.max(0, Math.min(h.amount, num(p.max_hp) - num(p.current_hp)));
  }, 0);
  const harm = harmed.reduce((t, x) => t + x.dmg, 0);
  if (harmed.some((x) => x.defeats) || good - harm <= 0) return { targets: [], harmed, verdict: "refused", heal: h, good, harm };
  return { targets: list, harmed, verdict: "accepted", heal: h, good, harm };
}

export function noteAvoided(who, item, g) {
  const names = g.harmed.map((x) => `${x.dc?.name} (${num(props(x.dc?.actorDoc).current_hp)} HP, would take ${x.dmg}${x.defeats ? ", defeated" : ""})`).join(", ");
  const how = g.verdict === "steered" ? "leaves him out" : "skips it";
  SimMode.note("undead-heal", `avoided: ${who} ${how}: ${item?.name ?? "heal"} would hurt ${names}`,
    { event: "avoided", who, item: item?.name ?? null, verdict: g.verdict, victims: g.harmed.map((x) => x.dc?.name ?? null) });
}

// Potion Rain (a spread over the whole party side, no per-target switch): apply or skip.
// `party` = party-side combatants in play, `amount` = the restore of the item being used
// (null = unknown). Returns { decision, why } or null when nobody is harmed.
export function potionRainVerdict({ party, amount, isBeneficiary = () => true }) {
  const amt = amount > 0 ? amount : UNDEAD_HEAL.unknownAmount;
  const harmed = (party ?? []).filter((dc) => isHealHarmedDc(dc, amt))
    .map((dc) => { const hp = num(props(dc.actorDoc).current_hp); return { dc, dmg: Math.min(amt, hp), defeats: amt >= hp }; });
  if (!harmed.length) return null;
  const good = (party ?? []).filter((dc) => !harmed.some((x) => x.dc === dc) && isBeneficiary(dc)).reduce((t, dc) => {
    const p = props(dc.actorDoc);
    return t + Math.max(0, Math.min(amt, num(p.max_hp) - num(p.current_hp)));
  }, 0);
  const harm = harmed.reduce((t, x) => t + x.dmg, 0);
  if (harmed.some((x) => x.defeats) || good - harm <= 0) {
    const names = harmed.map((x) => `${x.dc?.name} (${num(props(x.dc?.actorDoc).current_hp)} HP, would take ${x.dmg}${x.defeats ? ", defeated" : ""})`).join(", ");
    return { decision: "skip", why: `the spread would hurt ${names} (good ~${good}, harm ~${harm})`, harmed };
  }
  return { decision: "apply", why: `spread hurts ${harmed.map((x) => x.dc?.name).join(", ")} for ~${harm} but heals ~${good}`, harmed };
}

// ── Tracker: the heal harm that happened anyway ─────────────────────────────
// HP loss on a heal-harmed ally, inside an action of another member of its own side whose
// target list includes it, and that is NOT a Grappling splash (the grappler is also a
// target / the row carries addedVia). Pure.
export function isHealHarmHit({ victimDoc, victimSide, victimTok, victimActorUuid, performerSide, performerTok, ar = null, splash = false, loss = 0 }) {
  if (!(loss > 0) || splash) return false;
  if (!victimSide || victimSide !== performerSide) return false;
  if (!performerTok || performerTok === victimTok) return false;
  if (!isHealHarmed(victimDoc)) return false;
  const rows = [...(ar?.perTargetResults ?? []), ...(ar?.targets ?? [])];
  return rows.some((r) => (victimTok && r?.tokenUuid === victimTok) || (victimActorUuid && r?.actorUuid === victimActorUuid));
}

export function noteHarmed(victimName, healerName, skill, loss, round) {
  SimMode.note("undead-heal", `harmed: ${victimName} takes ${loss} from ${healerName}'s ${skill ?? "heal"} (R${round})`,
    { event: "harmed", who: victimName, from: healerName, hp: loss, skill: skill ?? null, round });
}
