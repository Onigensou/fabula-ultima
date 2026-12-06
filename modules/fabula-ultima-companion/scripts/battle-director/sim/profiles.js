// Player Profiles — how each PC plays, for the automated playtest.
//
// A profile has two layers, because one alone can't express a real turn:
//
//   rows[]   — a rotation table, in the EXACT shape an NPC's `action_pattern_table`
//              uses. The brain injects these into ActionReader, so the party gets
//              the same engine the monsters do: cost feasibility, affinity-aware
//              targeting, anti-repeat, and debuff gating, all for free.
//
//   policy() — a code hook that runs FIRST and can pre-empt the rotation. The
//              table's conditions are all self-referential (own hp/mp/round/…);
//              there is no "an ally is hurt" condition, so healing — the single
//              most important thing a real party does — cannot be expressed as a
//              row at all. That lives here.
//
// STATUS (v1). Tuned against live runs until the sim closed the same encounter in the
// same number of rounds as the real table. The party plays its whole kit: focus fire,
// multi-target weapons, element-swapping augments, the IP/MP item economy, Phoenix
// Feather revives, Zero Power, Fabula Point invokes (Bond before Trait, and Bond again
// after a reroll), and crit Opportunities.
//
// Known simplifications, all of which make the party read WEAKER than it is — so a
// fight the sim finds HARD is genuinely hard:
//   - Opportunities always take Advantage; the cleverer options are never chosen
//   - a skill's own option menus take the first entry unless a brain hints otherwise
//   - no equipment swaps mid-fight
//   - custom-resource costs the engine can't price (Adoration) are treated as
//     unaffordable rather than guessed at, so Blanche's rotation stays thin

import { SimMode } from "./sim-mode.js";
import { rodDisplacementTarget, noteDisplacement, soulFragmentTarget } from "./hazard-brain.js";
import { elementChoices, AFF_MULT } from "./damage-estimate.js";

// ── Tuning ──────────────────────────────────────────────────────────────────
// The judgement calls, in one place, so they can be moved from what the fights
// actually look like rather than from what anyone guessed up front. These are the
// numbers most likely to be wrong on the first pass — change them here.
export const TUNING = {
  // What counts as a hit worth spending a defensive reaction on: this fraction of
  // the target's MAX hp, or lethal.
  strongHitFraction: 0.30,
  // …and once it's down to the LAST enemy, the fight is won on action economy and
  // the only way to lose it is to drop somebody. So Blanche stops saving Protect for
  // a big hit that may never come and starts eating anything worth eating.
  strongHitFractionEndgame: 0.12,
  // What counts as "she can take it": at most this fraction of HER max hp.
  safeDamageFraction: 0.10,
  // Protect, per round PER PROTECTOR (Blanche and Hina both own it).
  protectPerRound: 1,
  // Protect covers an ally the hit would DROP, or leave at/below this much max HP…
  protectLowHpFraction: 0.30,
  // …as long as the protector keeps at least this much of HER max HP (any HP at all
  // when it saves a KO).
  protectorFloorFraction: 0.15,
  // Cataclysm on a normal (non-Bimagus) cast: worst-case overcharge, and the MP she
  // must keep after paying it (a 40+ MP Bimagus next turn).
  overchargeMaxMp: 30,
  overchargeMpReserve: 40,
  // Hina only bothers redirecting an action onto herself if it hits this many.
  propheticMinTargets: 2,

  // Hina's heal is a LAST RESORT (user's spec): she stays on the offensive unless
  // an ally is genuinely about to die AND the party's defensive answer (Blanche's
  // Protect) is already spent this round.
  healKoRiskFraction: 0.30,   // an ally at/below this much max hp could be KO'd
  healWorthItFraction: 0.60,  // "hurt enough to be worth a heal slot"
  healMinTargets: 2,          // wait for this many hurt allies — Heal covers 3
  healEmergencyFraction: 0.15, // …unless someone is THIS low, then go now
  healMaxTargets: 3,          // Heal's own cap ("Up to three creatures")

  // Hina's ice. Iceberg is the bigger single hit; Glacies covers up to three.
  // We can't project Iceberg's damage before COMPUTE, so "can it finish them?" is
  // an HP threshold — the honest version of the question, and a knob rather than a
  // guess hidden in the logic. Raise it if she keeps failing to close kills.
  icebergKoHp: 60,
  glaciesMinWeak: 2,      // this many ice-VULNERABLE enemies makes Glacies pay
  glaciesMaxTargets: 3,   // Glacies' own cap

  // Acceleration grants an ally an extra action. Gated on the AE not already being
  // on the field rather than on a round cadence — re-casting it on someone who is
  // still accelerated is a wasted turn, and Hina's time is better spent on damage.
  // 2026-11-29: the target is now chosen by the EV of the free follow-up it buys
  // (api.followUpEv: weapon attack vs best spell <= accelerationSpellCap MP), self
  // included. This list only breaks near-ties (within accelerationTieFraction).
  accelerationPriority: ["Hina", "Zarg", "Keren"],
  accelerationAe: /accelerat/i,
  accelerationSpellCap: 10,        // Acceleration's free spell: MP cost <= 10
  accelerationTieFraction: 0.10,
  // 2026-11-29 (user ruling): "Acceleration on Hina is a more defensive use case since
  // she can cast supportive spells." So the target depends on the SITUATION. Under
  // pressure -> the caster herself (her free follow-up becomes a cheap support spell,
  // see freeSupport); otherwise -> the expected-damage pick above (normally Zarg).
  // "Under pressure" (partyPressure) = someone at/below lowHpFraction OR hurtCount+
  // allies below hurtFraction. Same numbers as the heal gate (healKoRiskFraction /
  // healWorthItFraction / healMinTargets), kept here as data so they can move apart.
  accelerationPressure: { lowHpFraction: 0.30, hurtFraction: 0.60, hurtCount: 2 },
  // Do not cast it when the foes' total HP is already this low: two follow-ups cannot matter.
  accelerationMinFoeHp: 120,
  // After a cast in round R, no new cast until round R + this (so it does not crowd out
  // Bimagus every turn). The AE-already-running gate still applies on top.
  accelerationCooldownRounds: 3,
  // The free follow-up when the caster holds Acceleration herself and the party is under
  // pressure: a SUPPORT spell within the grant's MP cap instead of damage. Heal is
  // "10 x T MP", so a 10 MP cap buys ONE target. (Barrier / Cleanse / Elemental Shroud /
  // Dispel / Symptom Shift / Divination also fit but need a situational target; not auto-picked.)
  freeSupport: { source: /accelerat/i, spell: "Heal", mpPerTarget: 10, maxTargets: 3 },

  // Bimagus (two free spells for one action, budget 20 + spend, spend 20-50 MP): her
  // default damage turn once she can fund a real pair.
  bimagusMinMp: 40,

  // SAFE ROUND (no foe can act this round: Nidhogg's Crystal Round, where the Sealing Crystal
  // takes no turns and is weak to every type): everything goes into damage. The only support
  // allowed is ONE heal, by the party's best healer, for an ally at or below healAtOrBelow.
  // No Acceleration (its payoff comes after the round), no MP / HP items, no Protect-style
  // spend. healerOrder = who heals (first that can pay); healSpells = spell -> MP per cast.
  safeRound: {
    healAtOrBelow: 0.30,
    healerOrder: ["Blanche", "Hina", "Keren"],
    healSpells: { "Heal": 10, "Life Transference": 20 },
    healsPerRound: 1,
  },

  // Lion Dance (cure ONE status): worth a free action only for a status that matters this turn.
  // cureScore ranks it above an ordinary free dance (1). tickDropFraction: a damage-tick debuff
  // counts as mattering only when his HP is at/below this fraction.
  lionDance: { cureScore: 3, tickDropFraction: 0.35 },

  // Companion Protect: a body that deals no damage (King Gorger) is covered only when the hit
  // would drop it AND covering costs her at most this fraction of her max HP, and never ahead
  // of a PC (those are always considered first).
  companionProtect: { maxCostFraction: 0.05 },

  // Potion Rain splashes the whole party: skip it when MORE than this fraction of the slots
  // would be wasted (Servants, full HP and MP, out of play).
  potionRainWasteFraction: 0.5,

  // Team healing (user 2026-11-29: "player can top up the team quickly in one
  // turn"). One multi-target heal per round, unless somebody is critical.
  teamHealsPerRound: 1,

  // Keren holds her Zero Power while her Numen still has MP for a Crescent Cut:
  // the Zero Power shatters the Numen.
  numenHoldMp: 25,
  // Stop strips an enemy activation. Only worth the turn when it removes a
  // meaningful share of the enemy's economy — i.e. when there is exactly one enemy
  // left. With two or more there is always somebody else to act anyway.
  stopMaxEnemies: 1,

  // IP is contested between potions and damage augments. A character whose shots are
  // augmented with IP keeps this much back for them — otherwise the party medic spends
  // himself down to 0 and stops infusing his own arrows. Enough for two Gadgets.
  itemIpReserve: 4,

  // Zarg's Gadgets: augments a normal attack (buff + element swap) for IP.
  gadgetIpCost: 2,
  gadgetReserveIp: 0,   // keep this much IP back for emergencies
  // Warning Shot is an opener — after round 1 he is better off just shooting.
  warningShotRounds: [1],

  // ── MP economy ────────────────────────────────────────────────────────────
  // The fight visibly slowed down late as the casters ran dry. A real party fixes
  // that with consumables, so the sim should too.
  mpItemThreshold: 0.30,   // an ally under this much MP wants a top-up
  mpItemMinTargets: 1,     // how many must be dry before somebody spends a turn
  mpItemsPerRound: 1,      // at most one party member plays potion-caddy per round
  hpItemsPerRound: 1,      // …and at most one emergency IP-bought heal
  // Who takes potion duty first. Zarg leads because Potion Rain makes his
  // consumables hit the whole party — one turn, everyone refilled.
  potionPriority: ["Zarg"],

  // Revival. The count the party carries is set per RUN (the sim panel), because
  // it's a scenario variable, not a character trait.
  phoenixFeather: /phoenix\s*feather/i,

  // ── Zero Power ────────────────────────────────────────────────────────────
  zeroPowerCost: 6,             // the standard price of a limit break
  zeroPowerHealFraction: 0.55,  // Blanche fires hers when someone is this hurt

  // ── Focus fire ────────────────────────────────────────────────────────────
  // A wounded enemy is a magnet: below this fraction of max HP the party drops
  // whatever it was doing and finishes them.
  focusLowHpFraction: 0.70,
  // Deviating from the called target is allowed only when the focus is a genuinely
  // terrible target for THIS character (they'd feed an absorb). Otherwise everyone
  // hits the same thing, because concentrated damage is what actually kills.
  focusRespectAffinity: true,

  // ── Grappled (grapple-brain.js) ───────────────────────────────────────────
  // Attacks on a grappler also hit whoever it holds. Party members hold fire on the
  // grappler when the splash (damage IF it lands) would defeat the held ally, push them
  // from above crisisFraction into Crisis, or, already in Crisis, leave them at/below
  // reserveFraction of max HP. A smaller splash is accepted.
  grapple: {
    crisisFraction: 0.5,
    reserveFraction: 0.25,
    unknownSplashDamage: 30,     // an attack the estimator cannot price
    // The victim spends its action on the Break Free Objective only at this chance or
    // better (DEX+MIG vs the DL; d6+d8 vs 10 is ~0.31). The free turn-start try always runs.
    breakFreeMinChance: 0.25,
    // While holding fire, heal the held ally if they are below this fraction of max HP.
    supportHealBelow: 0.9,
    supportHeals: ["Heal", "Life Transference"],
  },
};

// Build one pattern row in the raw shape readPatternTable expects
// ({ rowKey, rowIndex, data }), keyed by the action_pattern_* props.
export function row(i, { name, cond = "always", v1 = 0, v2 = 0, str = "", prio = 10, focus = "", cd = 0 }) {
  return {
    rowKey: `sim-${i}`,
    rowIndex: i,
    data: {
      action_pattern_name: name,
      action_pattern_condition: cond,
      action_pattern_value_1: v1,
      action_pattern_value_2: v2,
      action_pattern_string: str,
      action_pattern_priority: prio,
      action_pattern_target_focus: focus,
      action_pattern_cooldown: cd,
      $deleted: false,
    },
  };
}

// ── Policy helpers ──────────────────────────────────────────────────────────
export const pct = (cur, max) => {
  const c = Number(cur), m = Number(max);
  if (!Number.isFinite(c) || !Number.isFinite(m) || m <= 0) return 1;
  return c / m;
};

const propNum = (actor, key) => Number(actor?.system?.props?.[key]);

// Allies a HEAL may target / that count as "needing healing": not harmed by healing
// (Undead / Zombie, undead-heal-brain). Fakes without the list fall back to allies().
export const healTargets = (api) => (api.healAllies ? api.healAllies() : api.allies());

// The most-hurt living ally (including self), as { dc, frac } — or null.
function weakestAlly(api) {
  const allies = healTargets(api);
  if (!allies.length) return null;
  const scored = allies.map((dc) => ({
    dc,
    frac: pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")),
  }));
  scored.sort((a, b) => a.frac - b.frac);
  return scored[0];
}

// SAFE ROUND heal (api.safeRound()): at most ONE healer heals, only allies at or below
// TUNING.safeRound.healAtOrBelow; every other brain attacks instead. `spellName` / `mpPerTarget`
// = this caller's own heal. Returns a bundle, or null (caller then attacks).
export function safeRoundHeal(api, spellName, mpPerTarget) {
  const sr = TUNING.safeRound;
  if (!api.isSafeHealer?.()) return null;
  if (api.budgetSpent(api.round, "safe-heal") >= sr.healsPerRound) return null;
  const item = api.findItem(spellName);
  if (!item) return null;
  const hurt = healTargets(api)
    .map((dc) => ({ dc, frac: pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) }))
    .filter((a) => a.frac <= sr.healAtOrBelow)
    .sort((a, b) => a.frac - b.frac);
  if (!hurt.length) return null;
  const n = Math.min(TUNING.healMaxTargets, Math.floor(propNum(api.self, "current_mp") / mpPerTarget), hurt.length);
  if (n < 1) return null;
  const bundle = api.castOn(item, hurt.slice(0, n).map((a) => a.dc));
  if (bundle) {
    api.spendBudget(api.round, "safe-heal");
    SimMode.note("safe-round", `${api.selfDc?.()?.name ?? "healer"} is the one healer: ${item.name} on ${hurt.slice(0, n).map((a) => `${a.dc.name} ${Math.round(a.frac * 100)}%`).join(", ")}`);
  }
  return bundle;
}

// A simple heal: worst-off ally below `threshold`, pay, cast. Used by anyone whose
// heal is a straightforward "top someone up" (Blanche, Keren).
function healPolicy({ spellName, threshold = 0.45, mpCost = 10 }) {
  return (api) => {
    if (api.safeRound?.()) return safeRoundHeal(api, spellName, mpCost);
    const worst = weakestAlly(api);
    if (!worst || worst.frac > threshold) return null;
    if (propNum(api.self, "current_mp") < mpCost) return null;
    const item = api.findItem(spellName);
    if (!item) return null;
    return api.castOn(item, [worst.dc]);
  };
}

// TEAM heal: one cast that tops up several hurt allies (Heal: "Up to three
// creatures", "10 x T MP"). Run 6: Blanche cast Heal 32 times, always on ONE target,
// on 57 % of her turns, 6 of them on Nox Servants. Rules:
//   - only allies who can benefit (api.allies(): no summons, Servants, out-of-play),
//     below healWorthItFraction;
//   - cast when somebody is at KO risk, or when at least healMinTargets are hurt (a
//     real top-up), never for one scratched ally;
//   - bring every hurt ally the spell and the MP cover, worst first;
//   - one team heal per round for the whole party unless somebody is at KO risk.
export function teamHealPolicy({ spellName = "Heal", mpPerTarget = 10, perTarget = true } = {}) {
  return (api) => {
    if (api.safeRound?.()) return safeRoundHeal(api, spellName, mpPerTarget);
    const item = api.findItem(spellName);
    if (!item) return null;
    const hurt = healTargets(api)
      .map((dc) => ({ dc, frac: pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) }))
      .filter((a) => a.frac < TUNING.healWorthItFraction)
      .sort((a, b) => a.frac - b.frac);
    if (!hurt.length) return null;
    const atRisk = hurt.some((a) => a.frac <= TUNING.healKoRiskFraction);
    if (!atRisk && hurt.length < TUNING.healMinTargets) return null;
    if (!atRisk && api.budgetSpent(api.round, "team-heal") >= TUNING.teamHealsPerRound) return null;

    const mp = propNum(api.self, "current_mp");
    const payable = perTarget ? Math.floor(mp / mpPerTarget) : (mp >= mpPerTarget ? Infinity : 0);
    const n = Math.min(TUNING.healMaxTargets, payable, hurt.length);
    if (n < 1) return null;
    const bundle = api.castOn(item, hurt.slice(0, n).map((a) => a.dc));
    if (bundle) api.spendBudget(api.round, "team-heal");
    return bundle;
  };
}

// Hina's heal, which is a different animal (user's spec): a LAST RESORT, not a
// reflex. She stays on the offensive while the party still has a defensive answer,
// and when she does heal she tries to make the action pay for itself — Heal covers
// up to three creatures, so topping up one target is a wasted turn.
//
// The gate, in order:
//   1. Is anyone actually at risk of dying?            (else stay on offense)
//   2. Has Blanche already spent her Protect?          (else SHE handles it)
//   3. Is it worth the action yet — enough hurt allies to fill the cast —
//      unless somebody is critical, in which case go now and don't be clever.
function hinaHealPolicy(api) {
  if (api.safeRound?.()) return safeRoundHeal(api, "Heal", 10);
  const round = api.round;
  const allies = healTargets(api);
  if (!allies.length) return null;

  const hurt = allies
    .map((dc) => ({ dc, frac: pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) }))
    .filter((a) => a.frac < TUNING.healWorthItFraction)
    .sort((a, b) => a.frac - b.frac);

  if (!hurt.length) return null;

  const atRisk = hurt.filter((a) => a.frac <= TUNING.healKoRiskFraction);
  const critical = hurt.some((a) => a.frac <= TUNING.healEmergencyFraction);

  // ENDGAME. One enemy left means four actions against one — the fight is already
  // won on economy, and all that remains is closing it out without losing anybody.
  // So the pressure to keep pushing damage comes off: top the party up now rather
  // than waiting for someone to nearly die. Racing a fight you have already won is
  // how a clean victory turns into a casualty.
  if (api.isEndgame()) return api.castOn(api.findItem("Heal"), hurt.slice(0, TUNING.healMaxTargets).map((a) => a.dc));

  // 1. Nobody is close to dying → keep casting Ice.
  if (!atRisk.length && !critical) return null;

  // 2. Blanche can still Protect → that is the party's answer to this, not a heal.
  //    Skipped when it is already an emergency: at that point nobody is being cute.
  if (!critical && !api.protectExhausted(round)) return null;

  // 3. Action economy: hold until the cast is worth its slot — unless critical.
  if (!critical && hurt.length < TUNING.healMinTargets) return null;
  // …and someone already spent the party's team heal this round.
  if (!critical && api.budgetSpent(round, "team-heal") >= TUNING.teamHealsPerRound) return null;

  const item = api.findItem("Heal");
  if (!item) return null;

  // "10 x T MP" — per target. Only bring as many targets as she can pay for.
  const mp = propNum(api.self, "current_mp");
  const affordable = Math.max(1, Math.floor(mp / 10));
  const targets = hurt.slice(0, Math.min(TUNING.healMaxTargets, affordable)).map((a) => a.dc);
  if (!targets.length || mp < 10) return null;

  const bundle = api.castOn(item, targets);
  if (bundle) api.spendBudget(round, "team-heal");
  return bundle;
}

// Is the party under pressure? Same notions as the heal gate: somebody at/below the
// low-HP fraction, or two+ allies below the hurt fraction. `allies` = api.allies()
// (real, in-play, non-Servant party members).
export function partyPressure(api, allies = healTargets(api)) {
  const c = TUNING.accelerationPressure;
  const rows = allies
    .map((dc) => ({ dc, frac: pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) }))
    .sort((a, b) => a.frac - b.frac);
  const low = rows.filter((a) => a.frac <= c.lowHpFraction);
  if (low.length) return { under: true, why: `${low[0].dc.name} at ${Math.round(low[0].frac * 100)}% HP`, rows };
  const hurt = rows.filter((a) => a.frac < c.hurtFraction);
  if (hurt.length >= c.hurtCount) return { under: true, why: `${hurt.length} allies below ${Math.round(c.hurtFraction * 100)}% HP`, rows };
  return { under: false, why: "", rows };
}

// The free follow-up of Acceleration when the party is under pressure: a supportive
// spell inside the grant's MP cap, on the neediest valid allies. Null = take damage.
export function freeSupportSpell(api, { maxMp = Infinity, sourceLabel = "", freeOfCost = false, isBlocked = null } = {}) {
  const c = TUNING.freeSupport;
  if (freeOfCost || !c.source.test(String(sourceLabel ?? ""))) return null;
  const item = api.findItem(c.spell);
  if (!item || (isBlocked && isBlocked(item.name))) return null;
  const pr = partyPressure(api);
  if (!pr.under) return null;
  const mp = propNum(api.self, "current_mp");
  const n = Math.min(c.maxTargets, Math.floor(Math.min(maxMp, mp) / c.mpPerTarget));
  if (n < 1) return null;
  const needy = pr.rows.filter((a) => a.frac < TUNING.healWorthItFraction).slice(0, n).map((a) => a.dc);
  if (!needy.length) return null;
  const bundle = api.castOn(item, needy);
  if (bundle) SimMode.note("free-action", `${api.selfDc?.()?.name ?? "caster"} support follow-up: ${item.name} on ${needy.map((d) => d.name).join(", ")} `
    + `(party under pressure: ${pr.why}; cap ${maxMp} MP)`);
  return bundle;
}

export const ELEMENTS = ["air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];

// ── Focus fire ──────────────────────────────────────────────────────────────
// Four characters each picking their own favourite target spreads damage across the
// whole enemy line, and spread damage kills nothing. Nothing dying means nobody
// stops acting — which is a large part of why the AI needs 9 rounds where the table
// needs 3. Real players just say "everyone on the big one", so the party gets to do
// the same: ONE called target, shared by all four brains, held until it dies.
//
// Two rules, both of them things a table does without thinking:
//   1. A wounded enemy is a magnet. Anything under focusLowHpFraction gets finished,
//      overriding the standing call — a corpse stops taking turns.
//   2. Otherwise, stick with the call. Switching targets mid-fight is how you end up
//      with three enemies on half health instead of one dead one.
//
// The fresh call goes to whoever dies soonest (lowest current HP), because removing
// a body is worth more than damaging two.
//
// Yes, this "knows" enemy HP the players wouldn't. That's the user's explicit call
// and it is the right one: at a real table the GM's descriptions, the damage numbers
// and simple counting give players a good enough read, and modelling the fog would
// mostly add noise to a balance signal.
export function refreshFocus(api) {
  const foes = api.foes();
  if (!foes.length) { api.setFocus(null); return null; }

  const exploitableF = (f) => ELEMENTS.some((el) => api.affinityOf(f, el) === "VU");

  const hurt = foes
    .filter((f) => pct(propNum(f.actorDoc, "current_hp"), propNum(f.actorDoc, "max_hp")) <= TUNING.focusLowHpFraction)
    // Among the wounded, finish the one the party can actually hurt fastest. Sorting
    // purely by HP had the party chasing the Centaur (immune to nothing, weak to
    // nothing) while an ice-vulnerable Inferex sat beside it taking half damage from
    // everyone. A weakness is close to a damage multiplier; it outranks a few HP.
    .sort((a, b) =>
      (exploitableF(b) ? 1 : 0) - (exploitableF(a) ? 1 : 0)
      || propNum(a.actorDoc, "current_hp") - propNum(b.actorDoc, "current_hp")
    );

  if (hurt.length) {
    const kill = hurt[0];
    if (api.focusUuid() !== kill.tokenUuid) {
      SimMode.note("focus", `party switches to ${kill.name} — they're nearly down`);
    }
    api.setFocus(kill.tokenUuid);
    return kill;
  }

  // ── Hazard: get the Lightning Rod off the party ───────────────────────────
  // Ranked ABOVE the standing call and below the finisher, and that order is the
  // whole ruling. Killing something still wins — a corpse takes no turns, and the
  // damage that kills it moves the Rod there anyway. But a standing call is just
  // focus-fire inertia, and holding the Rod costs ~30 Bolt every single round;
  // letting inertia win is precisely how a sim run ate six rounds of free damage
  // and reported a TPK that no table would ever have played into.
  // Hazard: Soul Tithe. Same rank as the Rod, for the same reason: an ignored
  // fragment doubles every round, so focus-fire inertia is how a party loses.
  const fragment = soulFragmentTarget(api);
  if (fragment) {
    if (api.focusUuid() !== fragment.tokenUuid) SimMode.note("focus", `party goes for ${fragment.name} — it steals its current HP at round's end`);
    api.setFocus(fragment.tokenUuid);
    return fragment;
  }

  const shift = rodDisplacementTarget(api);
  if (shift) {
    if (api.focusUuid() !== shift.target.tokenUuid) noteDisplacement(shift);
    api.setFocus(shift.target.tokenUuid);
    return shift.target;
  }

  // Standing call still alive? Keep it.
  const current = foes.find((f) => f.tokenUuid === api.focusUuid());
  if (current) return current;

  // A fresh call. Prefer an enemy with a weakness the party can actually exploit —
  // between Hina's ice and the element-swapping augments, a VULNERABILITY is close to
  // a damage multiplier, and the party knows what it's fighting. Only when nobody
  // stands out (all weak, or none weak) does it fall back to "whoever dies soonest".
  const exploitable = foes.filter((f) => ELEMENTS.some((el) => api.affinityOf(f, el) === "VU"));
  const pool = (exploitable.length && exploitable.length < foes.length) ? exploitable : foes;

  const call = pool
    .slice()
    .sort((a, b) => propNum(a.actorDoc, "current_hp") - propNum(b.actorDoc, "current_hp"))[0];
  api.setFocus(call.tokenUuid);

  const weak = ELEMENTS.filter((el) => api.affinityOf(call, el) === "VU");
  SimMode.note(
    "focus",
    `party calls the target: ${call.name}${weak.length ? ` — weak to ${weak.join("/")}` : ""}`
  );
  return call;
}

// The called target, IF it's a sane thing for this character to hit. A character
// whose element the focus absorbs would be healing it — they peel off rather than
// blindly obey the call, which is also what a real player does.
export function focusFor(api, element = null) {
  const foes = api.foes();
  const focus = foes.find((f) => f.tokenUuid === api.focusUuid());
  if (!focus) return null;
  if (!TUNING.focusRespectAffinity || !element) return focus;

  const aff = api.affinityOf(focus, element);
  if (aff === "AB" || aff === "IM") return null;   // don't feed it — pick your own

  // Don't throw away a weakness to obey the call. Hina was casting Iceberg at the
  // Centaur (ice: NA) while an ice-VULNERABLE Inferex stood right there — because the
  // party had called the Centaur and she followed it. Focus fire is about not
  // SPREADING damage; it is not a reason to hit for half. If somebody else is
  // vulnerable to what she is throwing, she throws it at THEM.
  if (aff !== "VU" && foes.some((f) => api.affinityOf(f, element) === "VU")) return null;

  return focus;
}

// ── Zero Power ──────────────────────────────────────────────────────────────
// A limit break the party was building and never spending. Each one is a normal
// Active skill priced in Zero Power, so the cost machinery already handles it (see
// cost.js — the current pool is `zero_power_value`, NOT `current_zp`); all that was
// missing was anyone deciding to press the button.
//
// The rules are the user's, and they are per-character because the powers are:
//   Blanche — a party heal. Only when somebody actually needs it.
//   Hina    — a gimmick (re-roll opportunities). Never worth an AI's turn.
//   Keren   — needs a phantasm on the field to be worth anything.
//   Zarg    — Meteor Shower (poison, all enemies). Fire it unless something is
//             immune to poison, in which case the volley is partly wasted.
function zeroPowerFor(name) {
  return (api) => {
    const zp = propNum(api.self, "zero_power_value");
    if (!(zp >= TUNING.zeroPowerCost)) return null;

    const skill = api.findZeroPower();
    if (!skill) return null;

    switch (name) {
      case "Blanche": {
        const worst = weakestAlly(api);
        if (!worst || worst.frac > TUNING.zeroPowerHealFraction) return null;
        // safe round: only for the one healer, and only for a really hurt ally
        if (api.safeRound?.() && !(api.isSafeHealer?.() && worst.frac <= TUNING.safeRound.healAtOrBelow)) return null;
        return api.castOn(skill, api.allies());
      }
      case "Keren": {
        // Her summons, counted the way the engine counts them (the old NAME test never
        // matched her phantasm "Fox fire", so this never fired).
        const own = ownSummonsFor(api);
        if (!own.all.length) return null;
        // It shatters the Numen: hold it while the Numen can still Crescent Cut.
        if (own.numen.some((dc) => propNum(dc.actorDoc, "current_mp") >= TUNING.numenHoldMp)) return null;
        return castAllFoes(api, skill);
      }
      case "Zarg": {
        // Meteor Shower is VAR_ELEMENT: he PICKS the element. The old gate tested
        // Poison only, the dragon is Poison IM, so it never fired (ZP 6/6 all fight).
        return castAllFoes(api, skill);
      }
      default:
        return null;   // Hina: never. It's a gimmick, not a nuke.
    }
  };
}

// Cast an all-enemies skill with the best element it can carry: one that feeds NO foe
// (IM/AB), highest summed multiplier. A VAR_ELEMENT pick is pre-answered for the
// element menu (api.hintPick).
function castAllFoes(api, skill) {
  const foes = api.foes();
  if (!foes.length) return null;
  const el = bestElementVs(api, skill, foes);
  if (!el) return null;
  if (/^var_/i.test(String(skill?.system?.props?.type_damage ?? ""))) api.hintPick({ label: el.element });
  return api.castOn(skill, foes);
}

export function bestElementVs(api, item, foes) {
  let best = null;
  for (const el of elementChoices(item)) {
    if (!el || el === "null") { if (!best) best = { element: el, score: foes.length }; continue; }
    const affs = foes.map((f) => api.affinityOf(f, el));
    if (affs.some((a) => a === "IM" || a === "AB")) continue;
    const score = affs.reduce((t, a) => t + (AFF_MULT[a] ?? 1), 0);
    if (!best || score > best.score) best = { element: el, score };
  }
  return best;
}

const ownSummonsFor = (api) => api.ownSummons?.() ?? { phantasms: [], numen: [], all: [] };

// ── Revival (party-wide, runs before everything) ────────────────────────────
// A downed ally is a death spiral: the party loses a quarter of its output, takes
// the same incoming damage, and falls further behind — which is exactly how the run
// where Keren went down early ended in a wipe.
//
// The ordering is the user's, and it is the right one: stabilise the LIVING first.
// Reviving somebody at half HP while another ally is one hit from joining them just
// trades one corpse for another. So a feather is only spent when nobody still
// standing is in danger — otherwise this abstains and the heal policies take the
// turn instead.
export function revivePolicy(api) {
  const down = api.koAllies();
  if (!down.length) return null;

  const threatened = healTargets(api).some(
    (dc) => pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) <= TUNING.healKoRiskFraction
  );
  if (threatened) return null;   // heal first — a revive now just makes two casualties

  // A revive is USE-only: it is a carried consumable with finite stock, and unlike
  // an Elixir there is no IP recipe for one. This is exactly the distinction the
  // sim now draws — you cannot conjure your way out of a death.
  const feather = api.findItemByName(TUNING.phoenixFeather);
  if (!feather) return null;

  // Bring back whoever will survive the longest on a crisis-score revive (the item
  // restores to ~50%), so the party gets a body that can actually hold a line.
  const target = down
    .slice()
    .sort((a, b) => propNum(b.actorDoc, "max_hp") - propNum(a.actorDoc, "max_hp"))[0];

  return api.useItem(feather, [target]);
}

// ── MP economy (party-wide, runs before every profile) ──────────────────────
// The fight slowed to a crawl late on because the casters ran out of MP and fell
// back to poking with sticks. A real party fixes that with a consumable, so this
// runs for EVERY character, ahead of their own policy.
//
// MP-restorers are found by EFFECT, not by name: a consumable whose effect_table
// grants `mp` (Elixir, Grape Juice, whatever gets added next). No name list to
// maintain and nothing to forget.
//
// Zarg gets first refusal because Potion Rain (creature_performs_action) turns his
// consumable into an area effect — one turn, the whole party refilled. Everybody
// else defers to him while he is alive and holding one; if he isn't, whoever has a
// potion picks up the duty rather than letting the party grind to a halt.
export function mpItemPolicy(api) {
  if (api.safeRound?.()) return null;   // a safe round is for damage; MP pays off later
  const round = api.round;
  if (api.budgetSpent(round, "mp-item") >= TUNING.mpItemsPerRound) return null;

  const dry = api.allies().filter(
    (dc) => pct(propNum(dc.actorDoc, "current_mp"), propNum(dc.actorDoc, "max_mp")) < TUNING.mpItemThreshold
  );
  if (dry.length < TUNING.mpItemMinTargets) return null;

  // CREATE beats USE. Paying IP for an Elixir is something ANYONE can do and costs
  // no stock, whereas a carried consumable is finite and only whoever holds it can
  // spend it. So reach for the IP first and keep the pack for what IP can't buy.
  const recipe = api.findCreatableRestoring("mp");
  const carried = recipe ? null : api.findConsumableRestoring("mp");
  if (!recipe && !carried) return null;

  // Zarg still gets first refusal — Potion Rain turns his item into an area effect,
  // so one turn from him refills everybody. Defer to him only while he can actually
  // do it (has the IP or the item); otherwise whoever can, does.
  const preferred = TUNING.potionPriority.find((name) =>
    api.allies().some((dc) => new RegExp(name, "i").test(dc.name ?? "") && api.allyCanRestore(dc, "mp"))
  );
  const iAmPreferred = preferred && new RegExp(preferred, "i").test(api.self?.name ?? "");
  if (preferred && !iAmPreferred) return null;

  api.spendBudget(round, "mp-item");

  const target = dry.sort(
    (a, b) => pct(propNum(a.actorDoc, "current_mp"), propNum(a.actorDoc, "max_mp"))
            - pct(propNum(b.actorDoc, "current_mp"), propNum(b.actorDoc, "max_mp"))
  )[0];

  return recipe ? api.createItem(recipe, [target]) : api.useItem(carried, [target]);
}

// Emergency HP, paid in IP. "Anyone can pay IP to restore HP or MP" — so a
// character with no heal spell (or no MP left to cast one) is not helpless when an
// ally is about to die: they can conjure an Apple Juice. Only fires when somebody is
// genuinely at KO risk, so it never competes with putting damage out.
export function hpItemPolicy(api) {
  if (api.safeRound?.() && (api.safeHealer?.() ?? null)) return null;   // the one healer handles it
  const round = api.round;
  if (api.budgetSpent(round, "hp-item") >= TUNING.hpItemsPerRound) return null;

  const dying = healTargets(api).filter(
    (dc) => pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) <= TUNING.healKoRiskFraction
  );
  if (!dying.length) return null;

  // If I can cast a real heal, do that instead — it heals more and up to three.
  const heal = api.findItem("Heal");
  if (heal && propNum(api.self, "current_mp") >= 10) return null;

  const recipe = api.findCreatableRestoring("hp");
  const carried = recipe ? null : api.findConsumableRestoring("hp");
  if (!recipe && !carried) return null;

  api.spendBudget(round, "hp-item");

  const target = dying.sort(
    (a, b) => pct(propNum(a.actorDoc, "current_hp"), propNum(a.actorDoc, "max_hp"))
            - pct(propNum(b.actorDoc, "current_hp"), propNum(b.actorDoc, "max_hp"))
  )[0];

  return recipe ? api.createItem(recipe, [target]) : api.useItem(carried, [target]);
}

// ── Hina's turn ─────────────────────────────────────────────────────────────
// Her whole turn is a judgement call, so none of it can live in a pattern row.
//
//   1. Heal        — last resort only (see hinaHealPolicy).
//   2. Acceleration— on a cadence, and only when nobody needs healing.
//   3. Stop        — shave an activation off a small enemy field.
//   4. Ice         — Glacies vs Iceberg, chosen properly (below).
//
// GLACIES vs ICEBERG is the interesting one. Iceberg is the bigger single-target
// hit; Glacies covers up to three. So: if Iceberg can finish someone, finish them.
// Otherwise, if two or more enemies are weak to ice, Glacies pays for itself.
// Otherwise Iceberg.
//
// We cannot cheaply predict Iceberg's damage before COMPUTE runs, so "can it KO?"
// is a tunable HP threshold rather than a real projection. It is the honest
// version of the question and it is a knob (TUNING.icebergKoHp), not a guess
// buried in the logic.
function hinaOffense(api) {
  // 2026-11-29: by EXPECTED DAMAGE over all her damaging spells (damage-estimate.js),
  // not "ice, always". Run 6: 26 Icebergs (Ice NE) and 0 Lux into a Light-VU dragon.
  // The estimator already weighs Glacies/Lux "up to three" against Iceberg's bigger
  // single hit, and keeps the called target unless another is worth 1.5x.
  if (!api.foes().length) return null;
  const plan = api.bestDamaging?.({ types: ["spell"] });
  if (!plan) return null;
  if (/^var_/i.test(String(plan.item?.system?.props?.type_damage ?? ""))) api.hintPick({ label: plan.element });
  return api.castOn(plan.item, plan.targets);
}

// Bimagus: one action, two free spells from a budget of 20 + spend (the sim's prompt
// takes the max spend, min(50, MP)). Her best damage turn by far (dps-hina S3: two
// Light spells per action), and run 6 never once declared it — no policy named it.
// The two spells themselves are chosen in the free-action frames that follow
// (player-brain.bestDamagingSpell, DOUBLE_CAST).
function hinaDoubleCast(api) {
  const item = api.findItem("Bimagus");
  if (!item || !api.foes().length) return null;
  if (propNum(api.self, "current_mp") < TUNING.bimagusMinMp) return null;
  if (api.isAvailable && !api.isAvailable(item)) return null;   // needs an arcane weapon
  const me = api.selfDc?.();
  if (!me) return null;
  // Only if a damaging pair actually exists for the budget she can fund.
  const budget = 20 + Math.min(50, propNum(api.self, "current_mp"));
  const plan = api.planDouble?.(budget, api.findItem("Cataclysm") ? { maxMp: 30, dmgPer10: 5 } : null);
  // Two DIFFERENT spells or nothing: a lone first spell wastes the cast (the Encore refuses a repeat).
  if (api.planDouble && !(plan?.first && plan?.second)) return null;
  return api.castOn(item, [me]);
}

// Two follow-ups only matter if the fight outlasts them, and not twice in a row.
function accelerationWorthIt(api) {
  const foes = api.foes();
  const hp = foes.reduce((n, f) => n + (propNum(f.actorDoc, "current_hp") || 0), 0);
  if (foes.length && hp <= TUNING.accelerationMinFoeHp) return false;
  for (let r = api.round - TUNING.accelerationCooldownRounds + 1; r < api.round; r++) {
    if (api.budgetSpent?.(r, "acceleration") > 0) return false;
  }
  return true;
}

function hinaPolicy(api) {
  // NOTE: no Zero Power. Hers is a gimmick (re-roll opportunities), not a nuke, and
  // spending a turn on it is worse than casting a spell. User's explicit call.

  // 1. Heal — last resort, fully gated (team heal: up to three).
  const heal = hinaHealPolicy(api);
  if (heal) return heal;

  // SAFE ROUND (nobody on the other side can act): damage only. Bimagus is her default,
  // then her best single spell; Acceleration (its payoff comes after the round) and Stop
  // are only a fallback when she has no damage at all.
  if (api.safeRound?.()) {
    const d = hinaDoubleCast(api) ?? hinaOffense(api);
    if (d) {
      SimMode.note("safe-round", `Hina: no foe can act - ${d._name} for damage (no Acceleration)`);
      return d;
    }
  }

  const allies = api.allies();
  const anyoneHurt = healTargets(api).some(
    (dc) => pct(propNum(dc.actorDoc, "current_hp"), propNum(dc.actorDoc, "max_hp")) < TUNING.healWorthItFraction
  );

  // 2. Acceleration — an extra action is the strongest thing she can do with a quiet
  //    turn, and she casts it EARLY (user: "Hina utilizes her Bimagus + Acceleration").
  //    ORDER vs Bimagus: Acceleration goes first only when nobody carries it, the
  //    cooldown has passed and the fight will last (accelerationWorthIt); otherwise
  //    Bimagus is her turn. WHO: party under pressure -> herself (defensive: her free
  //    follow-up is a support spell, freeSupportSpell); healthy -> the free action with
  //    the best expected damage (pickAccelerationTarget, normally Zarg).
  const pressure = partyPressure(api);
  if ((!anyoneHurt || pressure.under) && !allies.some((dc) => api.hasAe(dc, TUNING.accelerationAe))) {
    const acc = api.findItem("Acceleration");
    if (acc && propNum(api.self, "current_mp") >= 20 && accelerationWorthIt(api)) {
      const pool = allies.filter((dc) => !api.hasAe(dc, TUNING.accelerationAe));
      const me = api.selfDc?.();
      let target = null;
      if (pressure.under && me && pool.some((dc) => dc.tokenUuid === me.tokenUuid)) {
        target = me;
        SimMode.note("acceleration", `Acceleration → ${me.name} (party under pressure: ${pressure.why}; defensive use, free action goes to support)`);
      } else {
        target = pickAccelerationTarget(api, pool);
      }
      const bundle = target ? api.castOn(acc, [target]) : null;
      if (bundle) { api.spendBudget?.(api.round, "acceleration"); return bundle; }
    }
  }

  // 3. Stop — strips an activation, only when one enemy is left.
  if (api.foes().length <= TUNING.stopMaxEnemies) {
    const stop = api.findItem("Stop");
    const victim = api.foes()
      .filter((f) => (f.turnsRemaining ?? 0) >= 1)
      .sort((a, b) => (b.turnsRemaining ?? 0) - (a.turnsRemaining ?? 0))[0];
    // Bimagus outranks it when she can fund the pair: two spells beat one lost action.
    if (stop && victim && propNum(api.self, "current_mp") < TUNING.bimagusMinMp) return api.castOn(stop, [victim]);
  }

  // 4. Bimagus — the default damage turn.
  const dbl = hinaDoubleCast(api);
  if (dbl) return dbl;

  // 5. One spell, the best by expected damage.
  return hinaOffense(api);
}

// Whoever turns the free "Attack or Spell (<= 10 MP)" into the most damage: their
// weapon attack vs their best cheap spell, priced by api.followUpEv against the live
// foes. Against the Light-weak dragon Zarg's Light bow (~64 EV) beats Hina's Lux
// (~33 EV), so this normally picks Zarg; TUNING.accelerationPriority only breaks a
// near-tie. Without followUpEv (old api) the priority list decides alone.
function pickAccelerationTarget(api, allies) {
  const rank = (dc) => {
    const i = TUNING.accelerationPriority.findIndex((n) => new RegExp(n, "i").test(dc.name ?? ""));
    return i < 0 ? 99 : i;
  };
  const pool = allies.slice();
  if (typeof api.followUpEv !== "function") return pool.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  const scored = pool.map((dc) => ({ dc, ...api.followUpEv(dc, TUNING.accelerationSpellCap) }));
  const top = Math.max(0, ...scored.map((x) => x.ev));
  if (top <= 0) return pool.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  const near = scored.filter((x) => x.ev >= top * (1 - TUNING.accelerationTieFraction));
  near.sort((a, b) => rank(a.dc) - rank(b.dc));
  const pick = near[0];
  SimMode.note("acceleration", `Acceleration → ${pick.dc.name} (free ${pick.how} EV ${Math.round(pick.ev)}; `
    + scored.map((x) => `${x.dc.name} ${Math.round(x.ev)}`).join(", ") + "; party not under pressure)");
  return pick.dc;
}

// ── The profiles ────────────────────────────────────────────────────────────
// Keyed by actor name (the clone's " [SIM]" suffix is stripped before lookup).
export const PROFILES = {
  // Ice mage / healer. The single biggest lesson of the first live run: she owns
  // Iceberg + Glacies and never cast them, while the Wandering Flame sat there
  // Ice-VULNERABLE. by_affinity targeting is the whole point of her rotation.
  // Ice caster. Almost her whole turn is judgement the rotation table cannot make,
  // so it all lives in the policy: pick the RIGHT ice spell, slot in utility on a
  // cadence, heal only as a last resort. Her big defensive contribution — Prophetic
  // Defender — is a REACTION and lives in reaction-brain.js.
  Hina: {
    label: "Hina — ice caster; utility on a cadence, heals last",
    policy: hinaPolicy,
    rows: [
      // Only the MP-starved fallback. Everything else is decided above.
      row(0, { name: "Drain Spirit", cond: "mp", v1: 0, v2: 19, prio: 8, focus: "auto" }),
    ],
  },

  // Archer — and his turn is simply to SHOOT. Nearly his whole kit is augments that
  // ride on that shot rather than replace it:
  //     Barrage      creature_performs_action     (10 MP)
  //     Warning Shot creature_will_deal_damage    (free)
  //     Gadgets      creature_will_deal_damage    (2 IP)  — buff + element swap
  //     High Speed   conflict_start               (fires itself; never "cast")
  // All four live in reaction-brain.js. An empty rotation is CORRECT here: the
  // brain falls through to an affinity-aimed basic attack, and the augments then
  // stack onto it. Declaring any of them as a turn action burns the turn and does
  // nothing — which is exactly what "Zarg keeps casting Barrage and never attacks"
  // was. (isAugment() in player-brain.js now blocks that structurally.)
  Zarg: {
    label: "Zarg — archer; his kit rides on the shot, so he just shoots",
    policy: zeroPowerFor("Zarg"),
    rows: [],
  },

  // Phantasm controller.
  //
  // Detonate Phantasm needs a PHANTASM ON THE FIELD — a precondition that exists
  // nowhere on the item, so neither ActionReader nor any row condition can see
  // it. Declared without one, the FSM bounces back to DECLARE and a deterministic
  // brain re-picks it forever; that is exactly what parked our first profiled
  // run. The re-declare guard now catches this class of thing generically, but
  // guessing wrong still burns a turn — so gate it properly here, in the policy
  // layer, which is the one place that can look at the actual board.
  //
  // Create Phantasm: Strike is free, so it is the floor.
  // She ALTERNATES: conjure a phantasm, then blow it up. Detonate needs one on the
  // field — a precondition that exists nowhere on the item, so only the policy
  // layer (which can see the board) can gate it. Her damage riders — Thermokinesis
  // and For Whom the Bell Tolls — are REACTIONS on her own action card and live in
  // reaction-brain.js; they fire when the target won't shrug the damage off.
  Keren: {
    label: "Keren — alternates Create ↔ Detonate Phantasm",
    policy: (api) => {
      const zero = zeroPowerFor("Keren")(api);
      if (zero) return zero;

      const heal = healPolicy({ spellName: "Life Transference", threshold: 0.3, mpCost: 20 })(api);
      if (heal) return heal;
      if (!api.foes().length) return null;

      const own = ownSummonsFor(api);
      const k = KEREN;

      // 1. Numen first (dps-keren S3 round 1): a Light attacker that acts at the end of
      //    her turn. Run 6: never summoned once.
      if (!own.numen.length) {
        const numen = api.findItem(k.numen);
        if (numen && propNum(api.self, "current_mp") >= k.numenMp && (!api.isAvailable || api.isAvailable(numen))) {
          const me = api.selfDc?.();
          if (me) { const b = api.castOn(numen, [me]); if (b) return b; }
        }
      }

      // 2. Otherwise her best damaging spell by expected damage. Detonate (VAR_ELEMENT:
      //    light|dark -> Light on the dragon) needs a phantasm of hers on the field, a
      //    precondition the item does not carry, so it is filtered here. Strike (EV ~6
      //    vs MDEF 18) is chosen only when nothing better is castable.
      const needs = new Set(k.needsPhantasm.map((n) => n.toLowerCase()));
      const plan = api.bestDamaging?.({
        types: ["spell"],
        accept: (item) => own.phantasms.length > 0 || !needs.has(String(item.name).trim().toLowerCase()),
      });
      if (!plan) return null;   // -> rotation (Strike) / basic attack
      if (/^var_/i.test(String(plan.item?.system?.props?.type_damage ?? ""))) api.hintPick({ label: plan.element });
      return api.castOn(plan.item, plan.targets);
    },
    rows: [
      row(0, { name: "Create Phantasm: Strike", cond: "always", prio: 14, focus: "lowest_hp" }),
    ],
  },

  // Tank / support. Her damage skills cost Adoration, which the feasibility check
  // cannot see (it only parses MP/IP), so the rotation stays thin on purpose and
  // she leans on Heal + her weapon. Guarding is handled by the terminal fallback.
  Blanche: {
    label: "Blanche — tank, team heals, Invocation damage",
    policy: (api) => zeroPowerFor("Blanche")(api)
      ?? teamHealPolicy({ spellName: "Heal", mpPerTarget: 10 })(api)
      ?? invocationPolicy(api, BLANCHE_INVOCATION),
    rows: [
      row(0, { name: "Muleta", cond: "always", prio: 12, focus: "lowest_hp" }),
    ],
  },
};

// Keren's kit facts the policy needs (data, not logic).
const KEREN = {
  numen: "Create Phantasm: Numen",
  numenMp: 50,
  needsPhantasm: ["Detonate Phantasm", "Multi Shatter"],
};

// Blanche's damage when nobody needs healing (dps-blanche S3): Invocation -> Electro
// Blast, 30 Bolt, auto-hit, 5 MP, from her own Inner Wellspring (Lightning). The
// option is picked in a menu, so the label is pre-answered. Twin Shields vs DEF 18
// is ~4.5 expected; Muleta needs Adoration she rarely has (run 6: "can't afford
// Muleta (0/1)").
const BLANCHE_INVOCATION = { item: "Invocation", option: "Electro Blast", element: "bolt", mp: 5 };

function invocationPolicy(api, inv) {
  const item = api.findItem(inv.item);
  if (!item || propNum(api.self, "current_mp") < inv.mp) return null;
  // A grappler whose held ally the splash would endanger is not a target (grapple-brain).
  const avoided = (f) => !!api.grappleAvoid?.(item, f);
  const foes = api.foes().filter((f) => !["IM", "AB"].includes(api.affinityOf(f, inv.element)) && !avoided(f));
  if (!foes.length) return null;
  const rank = (f) => AFF_MULT[api.affinityOf(f, inv.element)] ?? 1;
  const focus = focusFor(api, inv.element);
  const target = (focus && !avoided(focus) ? focus : null) ?? foes.slice().sort((a, b) => rank(b) - rank(a))[0];
  if (!target) return null;
  const bundle = api.castOn(item, [target]);
  if (bundle) api.hintPick({ label: inv.option });
  return bundle;
}

// Anything not named above: no rotation, no policy — the brain falls straight
// through to an affinity-aware basic attack. A sane floor for a guest or a PC
// nobody has written up yet.
export const GENERIC_PROFILE = { label: "generic — basic attacks only", policy: null, rows: [] };

export function profileFor(actorName) {
  const base = String(actorName ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim();
  return PROFILES[base] ?? GENERIC_PROFILE;
}
