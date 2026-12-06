// Grapple Brain — the sim party's answer to Grappled (Nidhogg's Tail Stab, Luchador holds).
//
// ── The rule being modelled (status hub XVOWOq9oUmEECGrU) ───────────────────
//   Grappled (AE QM91tXm46BFaTR9W, persistent_counter): "Held in the grappler's space:
//   effects from anyone else that target the grappler also target you ... At the start of
//   your turn you may break free with a DL 10 check that uses at least one DEX or MIG die,
//   or retry later with the Objective action."
//   Grappling (AE iaHAi8n76EbyQW8x, on the grappler): a FORCE reaction on
//   creature_targeted_by_action, intent "harmful" -> add_target grappled_by_self. Every
//   HARMFUL action aimed at the grappler by someone OTHER than the victim also hits the
//   victim, with the attacker's locked roll recomputed against the victim's own defence
//   and affinities (card-mutations.js applyAddTargetMutation). A Nox Servant victim is
//   never splashed (dropNoxServantsFromDirectRef).
//
// Who can end it: ONLY the victim. The free turn-start check is automatic in a sim
// (state-handlers maybeRunBreakFree; the sim's attribute picker always says yes, MIG+DEX),
// so the brain's one real choice is the Break Free OBJECTIVE (item MV3cvmYEtB1N6TmA,
// DEX+MIG vs GRAPPLE_ESCAPE_DL, costs the turn's action). Allies have no lever: Cleanse /
// Super Tonic / Turbo Tonic match the "debuff" tag but skip persistent_counter AEs unless
// the row sets include_persistent (skill-effects selectAEsOnActor), and none does. Besides
// that, a grapple ends when the victim or the grappler goes down, or the battle ends.
//
// ── What the party does about it ────────────────────────────────────────────
//   1. The VICTIM spends its action on Break Free when it is legal and worth it
//      (breakFreeBundle).
//   2. Everyone ELSE holds fire on the grappler when the splash would endanger the victim
//      (splashRisk): the planners skip that target (damage-estimate planOn `avoid`), and
//      any bundle that would still hit it is refused (refusal) so the brain falls through
//      to its next option: another target, a heal, a buff, or Guard.
//   3. The tracker logs grapples started / freed / ended by a fall / splash hits, and the
//      brain logs every decision changed by a held ally — the counters the balance run reads.
//
// Pure except the tracker: callers pass the estimator options, so tests use fake rosters.

import { SimMode } from "./sim-mode.js";
import { isGrappled, grapplerOf } from "../grappled.js";
import { estimateOn, isDamaging, checkOdds } from "./damage-estimate.js";
import { TUNING } from "./profiles.js";
import { isHealHarmHit, noteHarmed } from "./undead-heal-brain.js";

const NS = "fabula-ultima-companion";
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const props = (d) => d?.system?.props ?? {};
const tokUuid = (dc) => dc?.tokenUuid ?? dc?.tokenDoc?.uuid ?? null;
const sameDc = (a, b) => !!a && !!b && (a === b || (!!tokUuid(a) && tokUuid(a) === tokUuid(b)));

export const BREAK_FREE_OBJECTIVE = "break_free";
export const BREAK_FREE_NAME = "Break Free";

// ── Who is held by whom ─────────────────────────────────────────────────────
// `side` = my whole side (alliesAll, defeated already filtered), `foes` = in-play foes.
// A grappler that is not in `foes` (out of play: nobody can aim at it) holds nothing that
// matters to the party's choices. Servants are skipped: the splash never reaches them.
export function heldAllies(side, foes, { isServant = () => false } = {}) {
  const out = [];
  for (const victim of side ?? []) {
    const a = victim?.actorDoc;
    if (!a || !isGrappled(a) || isServant(victim)) continue;
    const by = grapplerOf(a);
    if (!by) continue;
    const grappler = (foes ?? []).find((f) => (by.tokenUuid && tokUuid(f) === by.tokenUuid)
      || (by.actorUuid && f?.actorDoc?.uuid === by.actorUuid)) ?? null;
    if (grappler) out.push({ victim, grappler });
  }
  return out;
}

// ── Is this splash dangerous? ───────────────────────────────────────────────
// Danger = the hit (if it lands) defeats the victim, pushes them from above Crisis into it,
// or, already in Crisis, leaves them at/below reserveFraction of max HP.
export function splashDangerous(victimDoc, dmg) {
  const T = TUNING.grapple;
  const hp = num(props(victimDoc).current_hp), max = num(props(victimDoc).max_hp);
  if (!(dmg > 0) || !(max > 0)) return false;
  const after = hp - dmg;
  if (after <= 0) return true;
  const crisis = max * T.crisisFraction;
  if (hp > crisis) return after <= crisis;
  return after <= max * T.reserveFraction;
}

// Damage `item` does to `victimDc` IF it lands (the splash shares the attacker's roll, so
// "if it lands" is the honest read; P(hit) is not discounted). Unknown item -> the
// TUNING fallback, so an attack we cannot price is treated as a real hit.
export function splashDamage(selfDoc, item, victimDc, opts = {}) {
  if (!item) return TUNING.grapple.unknownSplashDamage;
  if (!isDamaging(item)) return 0;
  const est = estimateOn(selfDoc, item, victimDc, opts);
  return est.pHit > 0 ? est.ev / est.pHit : 0;
}

// The splash risk of `item` aimed at foe `dc`, for the actor `selfDc`. Null = `dc` holds
// nobody but me (my own attack never splashes onto myself) or holds nobody at all.
// -> { dangerous, victim, grappler, dmg, hp, hpAfter }
export function splashRisk({ selfDc, held, item, dc, opts = {} }) {
  let worst = null;
  for (const h of held ?? []) {
    if (!sameDc(h.grappler, dc) || sameDc(h.victim, selfDc)) continue;
    const dmg = Math.round(splashDamage(selfDc?.actorDoc, item, h.victim, opts));
    const hp = num(props(h.victim.actorDoc).current_hp);
    const r = { dangerous: splashDangerous(h.victim.actorDoc, dmg), victim: h.victim, grappler: h.grappler, dmg, hp, hpAfter: hp - dmg };
    if (!worst || (r.dangerous && !worst.dangerous) || (r.dangerous === worst.dangerous && r.hpAfter < worst.hpAfter)) worst = r;
  }
  return worst;
}

// A per-decision helper bound to one actor: avoid(item, dc) for the planners and
// refusal(item, targetDcs) for finished bundles. Memoised per (item, target) and records
// every refused option, which is what the "redirected" log reads.
export function makeGrappleGuard({ selfDc, held, opts = {} }) {
  const memo = new Map();
  const refused = new Map();   // key -> risk
  const keyOf = (item, dc) => `${item?.uuid ?? item?.name ?? "?"}|${tokUuid(dc) ?? "?"}`;
  const risk = (item, dc) => {
    const k = keyOf(item, dc);
    if (!memo.has(k)) memo.set(k, splashRisk({ selfDc, held, item, dc, opts }));
    const r = memo.get(k);
    if (r?.dangerous) refused.set(k, { ...r, item: item?.name ?? "attack" });
    return r;
  };
  return {
    held,
    active: (held ?? []).some((h) => !sameDc(h.victim, selfDc)),
    avoid(item, dc) { return !!(this.active && risk(item, dc)?.dangerous); },
    refusal(item, targetDcs) {
      if (!this.active) return null;
      for (const dc of targetDcs ?? []) { const r = risk(item, dc); if (r?.dangerous) return r; }
      return null;
    },
    refused: () => [...refused.values()],
  };
}

// ── The victim's move: Break Free (the Objective action) ────────────────────
// Taken when ALL hold: I am held by an in-play foe; somebody else on my side could hit
// that foe (otherwise nobody splashes me); the Objective is legal for me right now
// (`available`); and my DEX+MIG check has at least breakFreeMinChance to beat the DL.
// -> { bundle, chance, grappler } | null
// `why` (optional object) receives `.reason`, the text of the condition that said no.
export function breakFreeChoice({ selfDc, held, side = [], available = false, dl = 10, isServant = () => false, why = null }) {
  const no = (reason) => { if (why) why.reason = reason; return null; };
  const mine = (held ?? []).find((h) => sameDc(h.victim, selfDc));
  if (!mine) return no("not held by a foe in play");
  if (!available) return no("Objective not available");
  const others = (side ?? []).filter((a) => !sameDc(a, selfDc) && !isServant(a));
  if (!others.length) return no("nobody else could hit the grappler");
  const p = props(selfDc.actorDoc);
  const dex = num(p.dex_current, 6), mig = num(p.mig_current, 6), mod = num(p.check_mod_all);
  const chance = checkOdds(dex, mig, mod, num(dl, 10)).pHit;
  if (chance < TUNING.grapple.breakFreeMinChance) {
    return no(`chance too low: ${Math.round(chance * 100)}% (d${dex}+d${mig}${mod ? (mod > 0 ? `+${mod}` : mod) : ""} vs DL ${num(dl, 10)}), needs ${Math.round(TUNING.grapple.breakFreeMinChance * 100)}%`);
  }
  return {
    bundle: { command: "Objective", objectiveId: BREAK_FREE_OBJECTIVE, _name: BREAK_FREE_NAME },
    chance, grappler: mine.grappler,
  };
}

// ── While holding fire: help the held ally instead ──────────────────────────
// The first support heal I own and can pay for, on the most endangered held ally below
// supportHealBelow of max HP. Raising their HP is what makes attacking the grappler safe
// again. `castOn(item, dcs)` is the policy api's (affordability-checked) builder.
export function holdFireSupport({ held, selfDc, findItem, castOn }) {
  const T = TUNING.grapple;
  const victims = (held ?? []).map((h) => h.victim).filter((v) => !sameDc(v, selfDc))
    .filter((v) => num(props(v.actorDoc).current_hp) < num(props(v.actorDoc).max_hp) * T.supportHealBelow)
    .sort((a, b) => num(props(a.actorDoc).current_hp) / Math.max(1, num(props(a.actorDoc).max_hp))
      - num(props(b.actorDoc).current_hp) / Math.max(1, num(props(b.actorDoc).max_hp)));
  if (!victims.length) return null;
  for (const name of T.supportHeals) {
    const item = findItem(name);
    if (!item) continue;
    const bundle = castOn(item, [victims[0]]);
    if (bundle) return { bundle, victim: victims[0] };
  }
  return null;
}

// ── Logging: the counters the next balance run reads ────────────────────────
// Every event is a SimMode note of kind "grapple" whose text starts with the event name:
//   start | freed-action | freed-check | fell | ended-other | splash | redirect | break-free
// (the sim transcript and journal keep them). grappleStats() returns the running counts.
const stats = { combatId: null, start: 0, freedAction: 0, freedCheck: 0, fell: 0, endedOther: 0, splash: 0, splashHp: 0, redirect: 0, breakFreeDeclared: 0, events: [] };
const pending = new Map();   // victim actor uuid -> round its Break Free was declared

export function grappleStats() { return JSON.parse(JSON.stringify(stats)); }
export function resetGrappleStats(combatId = null) {
  Object.assign(stats, { combatId, start: 0, freedAction: 0, freedCheck: 0, fell: 0, endedOther: 0, splash: 0, splashHp: 0, redirect: 0, breakFreeDeclared: 0, events: [] });
  pending.clear();
}

function record(kind, key, text, data = {}) {
  stats[key] = (stats[key] ?? 0) + 1;
  if (stats.events.length < 500) stats.events.push({ kind, ...data });
  SimMode.note("grapple", `${kind}: ${text}`, { event: kind, ...data });
}

export function noteBreakFreeDeclared(victimDc, grapplerDc, round, chance) {
  pending.set(String(victimDc?.actorDoc?.uuid ?? ""), round);
  record("break-free", "breakFreeDeclared", `${victimDc?.name} spends the action on Break Free (held by ${grapplerDc?.name}, R${round}, ${Math.round(chance * 100)}% to beat the DL)`,
    { who: victimDc?.name ?? null, by: grapplerDc?.name ?? null, round, chance });
}

export function noteRedirect(actorName, bundle, refused, round) {
  if (!refused?.length) return;
  const r = refused.slice().sort((a, b) => a.hpAfter - b.hpAfter)[0];
  const what = bundle ? `${bundle.command}${bundle._name ? ` "${bundle._name}"` : ""}` : "Guard";
  record("redirect", "redirect", `${actorName} holds fire on ${r.grappler?.name} (${r.item} would splash ${r.victim?.name} for ~${r.dmg}: ${r.hp} -> ${r.hpAfter} HP) and takes ${what} (R${round})`,
    { who: actorName, by: r.grappler?.name ?? null, victim: r.victim?.name ?? null, item: r.item, dmg: r.dmg, chosen: what, round, refusedOptions: refused.length });
}

// How a Grappled AE ended. Pure, so it can be tested.
//   fell         the victim is at 0 HP / defeated (the release follows the fall)
//   freed-action the victim declared Break Free this round and is the one acting
//   freed-check  the victim is acting and declared nothing (the free turn-start check)
//   ended-other  the grappler fell, the battle ended, something else removed it
export function classifyGrappleEnd({ victimHp, victimDefeated = false, isCurrent = false, pendingRound = null, round = null }) {
  if (victimDefeated || num(victimHp, 1) <= 0) return "fell";
  if (isCurrent && pendingRound != null && pendingRound === round) return "freed-action";
  if (isCurrent) return "freed-check";
  return "ended-other";
}

// A party actor's HP loss is a SPLASH hit only when it came through the Grappling splash:
// the action belongs to another member of its own side and it was ADDED to that action
// because the grappler was targeted (card-mutations add_target stamps `addedVia` on the
// added row and appends it to ar.targets, but the added row is not always in
// perTargetResults, so every target list is read). A victim that is merely a target of
// the action (a heal that Undead reverses into damage) is NOT a splash: the grappler must
// be a target too, or the row must carry addedVia.
//   grappler = { tokenUuid, actorUuid } of whoever holds the victim (grapplerOf).
export function isSplashHit({ victimSide, victimTok, victimActorUuid, performerSide, performerTok, grappler = null, ar = null }) {
  if (!victimSide || victimSide !== performerSide) return false;
  if (!performerTok || performerTok === victimTok) return false;
  const rows = [...(ar?.targets ?? []), ...(ar?.perTargetResults ?? []), ...(ar?.perTargets ?? [])];
  const isVictim = (r) => (!!victimTok && r?.tokenUuid === victimTok) || (!!victimActorUuid && r?.actorUuid === victimActorUuid);
  const isGrappler = (r) => !!grappler && ((!!grappler.tokenUuid && r?.tokenUuid === grappler.tokenUuid) || (!!grappler.actorUuid && r?.actorUuid === grappler.actorUuid));
  const mine = rows.filter(isVictim);
  if (!mine.length) return false;
  if (mine.some((r) => r?.addedVia)) return true;
  return rows.some(isGrappler);
}

const GRAPPLED_RE = /^grappled$/i;
const defaultDirector = () => { try { return globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null; } catch { return null; } };

// Idempotent. Hooks act only while a sim runs. `hooks` / `getDirector` are injectable for tests.
export function installGrappleTracker({ hooks = globalThis.Hooks, getDirector = defaultDirector, force = false } = {}) {
  const FLAG = "__FU_SIM_GRAPPLE_TRACKER__";
  if (!force && globalThis[FLAG]) return false;
  if (!hooks?.on) return false;
  globalThis[FLAG] = true;
  const ctxOf = (actor) => {
    const d = getDirector();
    const dc = d?.dCombat ?? null;
    if (!dc) return null;
    if (stats.combatId !== (d.combatId ?? null)) resetGrappleStats(d.combatId ?? null);
    const row = (dc.combatants ?? []).find((c) => c?.actorDoc === actor || c?.tokenDoc?.actor === actor
      || (actor?.uuid && c?.actorDoc?.uuid === actor.uuid)) ?? null;
    return { d, dc, row, round: dc.round ?? null, current: dc.current ?? null };
  };
  const nameOfBy = (ae) => {
    const by = ae?.flags?.[NS]?.directorAppliedBy ?? null;
    try { const t = by?.reactorTokenUuid ? globalThis.fromUuidSync?.(by.reactorTokenUuid) : null; return t?.name ?? t?.actor?.name ?? by?.reactorName ?? "?"; } catch { return "?"; }
  };
  hooks.on("createActiveEffect", (ae) => {
    try {
      if (!SimMode.active || !GRAPPLED_RE.test(String(ae?.name ?? "").trim())) return;
      const actor = ae?.parent; const c = ctxOf(actor); if (!c) return;
      record("start", "start", `${c.row?.name ?? actor?.name} held by ${nameOfBy(ae)} (R${c.round})`, { who: c.row?.name ?? actor?.name ?? null, by: nameOfBy(ae), round: c.round });
    } catch { /* logging only */ }
  });
  hooks.on("deleteActiveEffect", (ae) => {
    try {
      if (!SimMode.active || !GRAPPLED_RE.test(String(ae?.name ?? "").trim())) return;
      const actor = ae?.parent; const c = ctxOf(actor); if (!c) return;
      const key = String(actor?.uuid ?? "");
      const isCurrent = !!c.current && !!c.row && (c.current === c.row || (c.current.tokenId && c.current.tokenId === c.row.tokenId));
      const kind = classifyGrappleEnd({ victimHp: props(actor).current_hp, victimDefeated: !!c.row?.isDefeatedLive?.(), isCurrent, pendingRound: pending.get(key) ?? null, round: c.round });
      pending.delete(key);
      const keyMap = { fell: "fell", "freed-action": "freedAction", "freed-check": "freedCheck", "ended-other": "endedOther" };
      record(kind, keyMap[kind], `${c.row?.name ?? actor?.name} (R${c.round})`, { who: c.row?.name ?? actor?.name ?? null, round: c.round });
    } catch { /* logging only */ }
  });
  hooks.on("preUpdateActor", (actor, change) => {
    try {
      if (!SimMode.active || !isGrappled(actor)) return;
      const p = change?.system?.props ?? {};
      const nv = "current_hp" in p ? p.current_hp : change?.["system.props.current_hp"];
      if (nv === undefined) return;
      const loss = num(props(actor).current_hp) - num(nv);
      if (!(loss > 0)) return;
      const c = ctxOf(actor); if (!c?.row || !c.current) return;
      const ar = c.d?.ctx?.actionResult ?? null;
      if (!isSplashHit({ victimSide: c.row.side, victimTok: tokUuid(c.row), victimActorUuid: actor?.uuid, performerSide: c.current.side, performerTok: tokUuid(c.current), grappler: grapplerOf(actor), ar })) return;
      stats.splashHp += loss;
      record("splash", "splash", `${c.row.name} takes ${loss} from ${c.current.name}'s ${ar?.skillName ?? ar?.weapon?.name ?? "action"} (R${c.round})`,
        { who: c.row.name, from: c.current.name, hp: loss, skill: ar?.skillName ?? ar?.weapon?.name ?? null, round: c.round });
    } catch { /* logging only */ }
  });
  // Undead / Zombie ally: a friendly heal that landed as damage (kind "undead-heal",
  // prefix "harmed:"). Not a splash, and not gated on Grappled.
  hooks.on("preUpdateActor", (actor, change) => {
    try {
      if (!SimMode.active) return;
      const p = change?.system?.props ?? {};
      const nv = "current_hp" in p ? p.current_hp : change?.["system.props.current_hp"];
      if (nv === undefined) return;
      const loss = num(props(actor).current_hp) - num(nv);
      if (!(loss > 0)) return;
      const c = ctxOf(actor); if (!c?.row || !c.current) return;
      const ar = c.d?.ctx?.actionResult ?? null;
      const base = { victimSide: c.row.side, victimTok: tokUuid(c.row), victimActorUuid: actor?.uuid, performerSide: c.current.side, performerTok: tokUuid(c.current), ar };
      const splash = isGrappled(actor) && isSplashHit({ ...base, grappler: grapplerOf(actor) });
      if (!isHealHarmHit({ ...base, victimDoc: actor, splash, loss })) return;
      noteHarmed(c.row.name, c.current.name, ar?.skillName ?? ar?.weapon?.name ?? null, loss, c.round);
    } catch { /* logging only */ }
  });
  return true;
}
