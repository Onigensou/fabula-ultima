// Player Brain — decides a turn for a combatant with no Action Pattern (the PCs).
//
// Enemies think with ActionReader because they carry an `action_pattern_table`
// prop. PCs don't have one, so their ActionReader run yields nothing and the
// autopilot would hand back to the manual menu — which, with nobody at the
// keyboard, is a hang. This is what answers instead.
//
// The design: rather than write a bespoke AI, we feed the SAME ActionReader
// pipeline a rotation table injected from a profile ([[profiles.js]]). The
// injection point is `actorData.actionPatternRowsRaw` — the exact field
// readPatternTable reads — so the party inherits cost feasibility, affinity
// targeting, anti-repeat and debuff gating with ZERO changes to the action-reader.
//
// Decision order, each step falling through to the next:
//   1. profile.policy()  — pre-emptive code decisions (heal a dying ally). The
//                          rotation table cannot express these: every condition
//                          the engine supports is self-referential, so "an ally is
//                          hurt" is unsayable as a row.
//   2. rotation          — the profile's rows, through ActionReader.
//   3. basic attack      — affinity-aware: never swing an element the target
//                          ABSORBS, prefer one it is VULNERABLE to.
//   4. null              — caller (enemy-autopilot) terminally falls back to Guard.
//
// See [[project_action_pattern_ai]] and [[project_enemy_autopilot]].

import { log, warn } from "../logger.js";
import { profileFor, GENERIC_PROFILE, mpItemPolicy, hpItemPolicy, revivePolicy, refreshFocus, freeSupportSpell, TUNING } from "./profiles.js";
import { isPolymorphed, polymorphItemInPlay } from "../../polymorph/polymorph-gates.js";
import { SimMode } from "./sim-mode.js";
import { filterByTargetEligibility } from "../target-survey.js";
import { Journal } from "./sim-journal.js";
import { isOutOfPlay } from "../out-of-play.js";
import { canAffordItem, parseCost } from "./cost.js";
import { getLinkedSkillUuid } from "../item-resource.js";
import { isOutOfBattleOnlyItem } from "../field-only-items.js";
import { protectExhausted } from "./reaction-brain.js";
import { resolveAttackerWeapon, resolveUnarmedStrike, resolveVirtualAttacks, resolvePrimaryAttackWeapon, getTargetSideBlocks, escapeDlFacing } from "../snapshot.js";
import { heldAllies, makeGrappleGuard, breakFreeChoice, holdFireSupport, noteBreakFreeDeclared, noteRedirect, installGrappleTracker, BREAK_FREE_NAME } from "./grapple-brain.js";
import { isHealHarmedDc, guardHeal, noteAvoided } from "./undead-heal-brain.js";
import { bridgeChoice, readBridge, CROSS_OBJECTIVE } from "./bridge-brain.js";
import { isLockedUuidBlockedInCombat, targetableRows } from "../free-action-lock-gate.js";
import { isNoxServant } from "../nox-servant.js";
import { evaluateSkillAvailability } from "../skill-formulas.js";
import { bestPlan, planOn, planDoubleCast, isDamaging, aimsAtFoes, attackAsItem } from "./damage-estimate.js";
import { safeRound, isInconsequential, debuffValue } from "./support-value.js";

import { ActionReaderCore as AR } from "../../action-reader/actionReader-core.js";
import { resolveActionReaderPerformer } from "../../action-reader/actionReader-resolvePerformer.js";
import { buildActionReaderContext } from "../../action-reader/actionReader-buildContext.js";
import { readActionReaderPatternTable } from "../../action-reader/actionReader-readPatternTable.js";
import { evaluateActionReaderConditions } from "../../action-reader/actionReader-evaluateConditions.js";
import { matchAndPickActionReaderAction } from "../../action-reader/actionReader-matchAndPickAction.js";
import { parseActionReaderTargetRule } from "../../action-reader/actionReader-parseTargetRule.js";
import { buildAndPickActionReaderTargets } from "../../action-reader/actionReader-buildAndPickTargets.js";

// ── Board access ────────────────────────────────────────────────────────────
function selfCombatant(director, snap) {
  return director?.dCombat?.combatants?.find?.((c) => c.tokenId === snap?.tokenId) ?? null;
}

// A summoned unit — a phantasm, a construct, a temporary body. Disposable by
// design: it exists to soak a hit or add an attack and then go away. Healing it,
// buffing it or stepping in front of it is a wasted turn, so it is excluded from
// every SUPPORT decision (heal / revive / Acceleration / Protect) while still
// counting as a combatant that fights and can be looked at.
export function isSummon(actorDoc) {
  const v = actorDoc?.system?.props?.isSummon;
  return v === true || v === "true" || v === 1 || v === "1";
}

// A Nox Servant (a downed PC Nidhogg converted: untargetable by the boss, HP floored
// at 1) gains nothing from a heal, a buff or a Protect. Run 6 spent half its heals on
// them. Never throws: an unreadable actor is treated as NOT a servant.
export function isServant(actorDoc) {
  try { return isNoxServant(actorDoc); } catch { return false; }
}

// Who may receive SUPPORT (heal / buff / Protect / revive): a real party member who
// is in play and not a Nox Servant.
export function isSupportable(dc) {
  const a = dc?.actorDoc;
  return !!a && !isSummon(a) && !isServant(a) && !isOutOfPlay(a);
}

export function sides(director, snap) {
  const dc = director?.dCombat;
  const mine = selfCombatant(director, snap)?.side ?? "party";
  const all = (dc?.combatants ?? []).filter((c) => !c.isDefeatedLive?.());
  const allies = all.filter((c) => c.side === mine);
  return {
    // `allies` is the SUPPORT-eligible list — real party members. Summons are
    // deliberately absent: the party does not spend its healing on something that is
    // meant to be spent. Nox Servants and out-of-play allies likewise (isSupportable).
    // A companion / summon that deals no damage (King Gorger) is never a support target
    // either: nothing is lost if it falls (support-value.isInconsequential).
    allies: allies.filter((c) => isSupportable(c) && !isInconsequential(c)),
    // …and the subset a HEAL may be aimed at: an ally that healing would harm (Undead,
    // Zombie: skill-formulas shouldReverseHeal) is supportable for a buff or a Protect,
    // but a heal on him is damage, so every heal decision reads this list instead.
    healAllies: allies.filter((c) => isSupportable(c) && !isInconsequential(c) && !isHealHarmedDc(c)),
    // …but some decisions need the whole side (Keren checking whether her phantasm is
    // on the field, for one — it's a summon, and that's the point).
    alliesAll: allies,
    // A foe that is OUT OF PLAY (Nidhogg's Sealing Crystal while the dragon stands:
    // cannot_be_targeted_by any) is not a target. Left in, it is vulnerable to everything
    // and becomes the party's called focus; every attack at it bounces at DECLARE.
    foes: all.filter((c) => c.side !== mine && !isOutOfPlay(c.actorDoc)),
  };
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const hpOf = (dc) => num(dc?.actorDoc?.system?.props?.current_hp) ?? Infinity;
const tokenUuidOf = (dc) => dc?.tokenUuid ?? dc?.tokenDoc?.uuid ?? null;

// ── How does this character actually SWING? ─────────────────────────────────
// Not everyone attacks with a weapon in their main hand.
//
// Blanche has Dual Shieldbearer: two shields, no weapon, and the engine grants her a
// VIRTUAL attack ("Twin Shields", Brawling) instead. The skill itself has no
// automation — it is pure descriptive text — so nothing about her sheet says "main
// hand" is unusable. `main_hand` reads "+4 Titanic Shield", which is a perfectly
// non-empty string, so the old check happily emitted attackMode "main"... and TARGET
// then found no weapon behind it and aborted the action with "no weapon detected".
// She was throwing away her turn every time she tried to attack.
//
// So ask the ENGINE what she can swing with, using the same resolvers TARGET uses,
// rather than guessing from a prop:
//     main weapon      → "main"
//     off-hand only    → "off"
//     virtual attack   → "virtual:N"   (Blanche's Twin Shields)
//     nothing at all   → null → Guard
export function resolveAttackMode(actorDoc) {
  // Polymorph: the form attacks with its own Attack items (bestNpcAttack), never
  // the bearer's equipped weapon — same as actor-shape.getActorKind → "npc".
  if (isPolymorphed(actorDoc)) return null;
  try {
    if (resolveAttackerWeapon(actorDoc, { which: "main" })) return "main";
    if (resolveAttackerWeapon(actorDoc, { which: "off" })) return "off";
    const virtual = resolveVirtualAttacks(actorDoc);
    if (virtual?.length) return "virtual:0";
    // Empty hands: the unarmed strike.
    if (resolveUnarmedStrike(actorDoc, "main")) return "main";
    if (resolveUnarmedStrike(actorDoc, "off")) return "off";
  } catch (e) {
    warn(`[SIM] resolveAttackMode threw for ${actorDoc?.name}`, e);
  }
  return null;
}

// The element the swing will actually carry — read off the resolved weapon (virtual
// included), not the weapon1_damagetype prop, which is meaningless for a virtual attack.
function attackElement(actorDoc) {
  try {
    const w = resolvePrimaryAttackWeapon(actorDoc);
    const el = w?.damageType ?? actorDoc?.system?.props?.weapon1_damagetype;
    return String(el ?? "").trim().toLowerCase();
  } catch { return ""; }
}

// ── Is this an AUGMENT rather than an action? ────────────────────────────────
// Three times now a profile has tried to "cast" something that is not castable.
// Zarg's Barrage, Warning Shot and High Speed, and his Gadgets, are all AUGMENTS:
// they carry a reaction trigger and fire ON another action (or at conflict start),
// buffing it. Declaring one as a turn action burns the turn and does nothing — the
// exact symptom of "Zarg keeps casting Barrage and never attacks".
//
// The tell is structural, not a name list: a trigger-driven skill with NO target
// has nothing to be cast AT. A real castable skill always names a target ("Self",
// "One Enemy", "Up to three creatures"). So encode the rule once, here, and the
// next augment somebody adds can't fool a rotation either.
function isAugment(item) {
  const p = item?.system?.props ?? {};
  const target = String(p.skill_target ?? "").trim();
  if (target && target !== "-") return false;   // it has something to aim at → castable

  const rc = p.reaction_config_table;
  const rows = Array.isArray(rc) ? rc : Object.values(rc ?? {});
  return rows.some((r) => String(r?.reaction_trigger ?? "").trim() !== "");
}

// ── Does this item restore <resource>? ───────────────────────────────────────
// Identified by what it DOES, not what it's called — and the world uses TWO
// authoring styles for the same idea, so both are checked:
//
//   A) an effect_table grant row   — Apple Juice: { grant_resource:"hp", amount:30 }
//   B) type_damage names the pool  — Elixir: { type_damage:"MP", damage_bonus:50 }
//
// Matching on behaviour means Elixir, Grape Juice, Apple Juice and anything added
// later are all found automatically, with no name list to fall out of date.
//
// HOW MUCH does it restore? 0 = it doesn't. Used to pick the BIGGEST heal rather
// than the cheapest one — Zarg was reaching for a 30 HP Apple Juice when a 50 HP
// Elixir was one IP away, which wastes the turn as surely as not healing at all.
function itemRestoreAmount(item, resource) {
  const p = item?.system?.props ?? {};
  const want = String(resource).toLowerCase();

  const et = p.effect_table;
  const rows = Array.isArray(et) ? et : Object.values(et ?? {});
  const granted = rows
    .filter((r) =>
      String(r?.effect_kind ?? "").toLowerCase() === "grant"
      && String(r?.grant_resource ?? "").toLowerCase() === want
    )
    .reduce((max, r) => Math.max(max, Number(r?.grant_amount ?? 0) || 0), 0);
  if (granted > 0) return granted;

  // The other authoring style: type_damage names the pool, damage_bonus is the size.
  const td = String(p.type_damage ?? "").trim().toLowerCase();
  const matches = want === "mp" ? td === "mp" : (td === "hp" || td === "healing" || td === "heal");
  if (!matches) return 0;
  return Number(p.damage_bonus ?? 0) || 0;
}

const itemRestores = (item, resource) => itemRestoreAmount(item, resource) > 0;

// ── IP reserve ───────────────────────────────────────────────────────────────
// How much IP must this character keep in hand for their own attacks?
//
// IP is contested: it buys potions (Elixir 2 IP, Apple Juice 1 IP) AND it pays for
// damage augments (Zarg's Gadgets, 2 IP a shot). Zarg is the party's potion caddy, so
// he spent himself down to 0 IP buying Elixirs and then — silently — never infused
// another arrow for the rest of the fight. His own damage was being starved by his
// medic duties, and the transcript said so in as many words:
//     "Gadgets: holds Gadgets — only 0 IP left"
//
// So anyone who owns an IP-priced AUGMENT keeps a working reserve. Nobody else hoards:
// a character with no IP augment has nothing to save it for.
function reservedIpFor(actorDoc) {
  const hasIpAugment = (actorDoc?.items ?? []).some((item) => {
    if (!isAugment(item)) return false;
    return /\bip\b/i.test(String(item?.system?.props?.cost ?? ""));
  });
  return hasIpAugment ? TUNING.itemIpReserve : 0;
}

// Can this character CREATE a restorer for `resource` with the IP they are willing to
// spend? Must match findCreatableRestoring's own sum (IP minus reservedIpFor): the
// party defers to its potion caddy (Zarg) only while he can do the job, and the old
// "IP >= 2" read had everyone waiting on a Zarg holding 2-5 IP that his 4-IP Gadget
// reserve would never let him spend (run 9, 2026-12-13): nobody refilled MP then.
// `creatables` = the party-wide recipe list ({ doc, ipCost }); none priced -> 2 IP.
export function canPayForRestore(actorDoc, resource, creatables = []) {
  const ip = Number(actorDoc?.system?.props?.current_ip ?? 0) || 0;
  const spendable = ip - reservedIpFor(actorDoc);
  const costs = (creatables ?? []).filter((c) => itemRestores(c.doc, resource)).map((c) => Number(c.ipCost) || 0);
  const cheapest = costs.length ? Math.min(...costs) : 2;
  return spendable >= cheapest;
}

// The BIGGEST-healing consumable the actor is carrying (stock-limited; using it
// spends one). Distinct from a CREATABLE, which anyone can conjure by paying IP.
function findConsumableRestoring(actorDoc, resource) {
  let best = null;
  let bestAmt = 0;
  for (const item of actorDoc?.items ?? []) {
    const p = item?.system?.props ?? {};
    if (String(p.item_type ?? "").toLowerCase() !== "consumable") continue;
    if (Number(p.item_quantity ?? p.quantity ?? 0) <= 0) continue;
    if (isOutOfBattleOnlyItem(item)) continue;   // field use only (to-do #13)
    const amt = itemRestoreAmount(item, resource);
    if (amt > bestAmt) { best = item; bestAmt = amt; }
  }
  return best;
}

// ── How many creatures can this weapon hit? ──────────────────────────────────
// Zarg's bow reads "Up to two creatures" — so every turn he spent shooting ONE
// enemy, he was throwing away half his output. A weapon's reach is authored on the
// item's skill_target, so read it instead of assuming everything is single-target.
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

function weaponTargetCap(actorDoc) {
  const p = actorDoc?.system?.props ?? {};
  const hand = String(p.main_hand ?? "").trim().toLowerCase();
  if (!hand) return 1;

  const weapon = (actorDoc?.items ?? []).find(
    (i) => String(i.name ?? "").trim().toLowerCase() === hand
  );
  const text = String(weapon?.system?.props?.skill_target ?? "").trim().toLowerCase();
  if (!text) return 1;

  const m = text.match(/(?:up to\s+)?(\d+|one|two|three|four|five|six)\b/);
  if (!m) return 1;
  const n = NUM_WORDS[m[1]] ?? Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// ── Affinity-aware target choice for the BASIC ATTACK ────────────────────────
// The first live run had the party plinking a boss with no regard for what it was
// immune to. A basic attack carries the weapon's damage type, so score every
// living foe by how that element lands, and break ties by who is closest to dying.
const AFFINITY_SCORE = { VU: 3, NA: 1, RS: 0.4, IM: 0, AB: -5 };

// Returns up to `cap` targets, best first. The party's called target leads (unless
// swinging at it would feed an absorb — then peel off), and any remaining swings go
// to the next best foes rather than being wasted.
function bestAttackTargets(actorDoc, foes, focusUuid = null, cap = 1) {
  const element = attackElement(actorDoc);

  const scored = foes.map((dc) => {
    // getAffinityForType takes the ACTOR (it resolves the map itself) and
    // normalizes the damage type for us.
    let aff = "NA";
    try {
      if (element) aff = AR.getAffinityForType(dc.actorDoc, element) ?? "NA";
    } catch { /* unknown element → treat as neutral */ }
    const affScore = AFFINITY_SCORE[String(aff).toUpperCase()] ?? 1;
    return { dc, aff: String(aff).toUpperCase(), affScore, hp: hpOf(dc) };
  });

  // Prefer anything we don't actively feed. Only if EVERY foe absorbs/ignores our
  // element do we accept the least-bad one — swinging is still better than idling.
  const viable = scored.filter((s) => s.affScore > 0);
  const pool = (viable.length ? viable : scored).slice();
  pool.sort((a, b) => (b.affScore - a.affScore) || (a.hp - b.hp));

  const out = [];
  const called = focusUuid ? pool.find((s) => s.dc.tokenUuid === focusUuid) : null;
  if (called) out.push(called);   // the call leads; it's already filtered for absorbs
  for (const s of pool) {
    if (out.length >= cap) break;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

// ── NPC basic attack ─────────────────────────────────────────────────────────
// A monster has no equipped hand — its swings are `skill_type: "attack"` ITEMS
// (Geist: Torcleaver / Souleater / Dark Bane). resolveAttackMode returns null for
// these, so without this an NPC that is handed a free "Attack" (Shadow Strike,
// Shadowbringers) — or that simply has no rotation left — could never swing, and
// the sim would silently forfeit the whole boss combo. Pick the attack whose
// element lands best on the called target, exactly like bestAttackTargets does.
function bestNpcAttack(actorDoc, allFoes, focusUuid = null, avoid = null) {
  const attacks = (actorDoc?.items ?? []).filter(
    (i) => String(i?.system?.props?.skill_type ?? "").trim().toLowerCase() === "attack"
      // Containered strikes (launcher pattern) are performed via their
      // container's preset, never as a basic-attack pick — mirrors
      // actor-shape.getNpcAttackItems.
      && !String(i?.system?.container ?? "").trim()
      // Polymorph: only the form's attacks while transformed.
      && polymorphItemInPlay(i, actorDoc)
  );
  if (!attacks.length) return null;

  let best = null;
  for (const item of attacks) {
    const p = item?.system?.props ?? {};
    const el = String(p.type_damage ?? p.weapon1_damagetype ?? "").trim().toLowerCase();
    // Grappled: skip a grappler this swing would splash a held ally from into danger.
    const foes = avoid ? allFoes.filter((dc) => !avoid(item, dc)) : allFoes;
    const scored = foes.map((dc) => {
      let aff = "NA";
      try { if (el) aff = AR.getAffinityForType(dc.actorDoc, el) ?? "NA"; } catch { /* neutral */ }
      return { dc, aff: String(aff).toUpperCase(), affScore: AFFINITY_SCORE[String(aff).toUpperCase()] ?? 1, hp: hpOf(dc) };
    });
    const viable = scored.filter((s) => s.affScore > 0);
    const pool = (viable.length ? viable : scored).slice().sort((a, b) => (b.affScore - a.affScore) || (a.hp - b.hp));
    const called = focusUuid ? pool.find((s) => s.dc.tokenUuid === focusUuid) : null;
    const target = called ?? pool[0];
    if (!target) continue;
    if (!best || target.affScore > best.target.affScore) best = { item, target };
  }
  return best;
}

// ── Bundle builders (PC shapes) ──────────────────────────────────────────────
// A PC weapon attack is `attackMode: "main"` with NO item uuid — TARGET derives
// the weapon from the equipped hand. (An NPC attack is the other shape entirely:
// attackMode "npc" + npcAttackItemUuid. Don't cross the two.)
const attackBundle = (targetUuids, attackMode = "main") => ({ command: "Attack", attackMode, targetUuids });
const npcAttackBundle = (targetUuids, npcAttackItemUuid, name) =>
  ({ command: "Attack", attackMode: "npc", npcAttackItemUuid, targetUuids, _name: name });

function castBundle(item, targetUuids) {
  const st = String(item?.system?.props?.skill_type ?? "").trim().toLowerCase();
  const command = st === "spell" ? "Spell" : "Skill";
  // `_name` is carried for the re-declare guard + transcript. applyComposedBundle
  // ignores unknown keys, so it costs nothing downstream.
  return { command, skillUuid: item.uuid, sourceItemUuid: item.uuid, targetUuids, _name: item.name };
}

// ── Creatable items (the IP economy) ─────────────────────────────────────────
// The other half of "using an item", and the half that matters most: EVERYONE can
// spend IP to conjure Elixir / Remedy / Tonic / Apple Juice / Elemental Shard on
// the spot. Unlike a consumable there is no stock to run out of — the limit is IP —
// so this is the party's real answer to running dry, and it does not depend on who
// happens to be carrying what.
//
// gatherCreatables is async and the policies are sync, so the list is fetched once
// per turn and handed to them already resolved.
export async function fetchCreatables(actorDoc) {
  try {
    const { gatherCreatables } = await import("../item-resource.js");
    const list = await gatherCreatables(actorDoc);
    const out = [];
    for (const c of list ?? []) {
      if (!c?.itemUuid) continue;
      const doc = await fromUuid(c.itemUuid).catch(() => null);
      if (!doc) continue;
      if (c.outOfBattleOnly || isOutOfBattleOnlyItem(doc)) continue;   // field use only (to-do #13)
      out.push({
        key: c.key,
        name: c.name,
        ipCost: Number(c.ipCost ?? 0) || 0,
        itemUuid: c.itemUuid,
        doc,
        // The consumable is just a carrier; its linked activation skill holds the
        // real targeting/effect (composeItem resolves the same field) — as a UUID
        // string, which is what DECLARE's fromUuid() needs.
        linkedSkillUuid: getLinkedSkillUuid(doc),
      });
    }
    return out;
  } catch (e) {
    warn("[SIM] fetchCreatables threw", e);
    return [];
  }
}

// ── The policy API handed to profile.policy() ────────────────────────────────
export function makePolicyApi(director, snap, self, creatables = []) {
  const { allies, healAllies, alliesAll, foes } = sides(director, snap);
  // Grappled (grapple-brain.js): who on my side is held, and the splash guard for MY
  // actions. Built on first use so the estimator reads the api's (possibly overridden)
  // affinity / defence readers.
  let guard = null;
  const grappleGuard = (api) => {
    if (!guard) {
      const held = heldAllies(alliesAll, foes, { isServant: (dc) => isServant(dc?.actorDoc) });
      guard = makeGrappleGuard({ selfDc: self, held, opts: {
        affinityOf: (dc, el) => api.affinityOf(dc, el),
        defOf: (dc) => defOfDc(dc),
      } });
    }
    return guard;
  };
  return {
    self: self?.actorDoc ?? null,
    round: director?.dCombat?.round ?? 0,
    allies: () => allies,            // support-eligible: summons excluded
    healAllies: () => healAllies,    // …and not harmed by healing (Undead / Zombie)
    alliesAll: () => alliesAll,      // the whole side, summons included
    foes: () => foes,

    // SAFE ROUND: no foe on the field can act this round (the Crystal Round). From the
    // roster's activation counts, never from a name.
    safeRound: () => safeRound(foes),
    // In a safe round ONE healer heals: the first of TUNING.safeRound.healerOrder that can
    // pay a heal. Null = nobody can.
    safeHealer() {
      const sr = TUNING.safeRound;
      const can = (dc) => Object.entries(sr.healSpells).some(([n, mp]) =>
        (dc?.actorDoc?.items ?? []).some((i) => String(i.name).trim().toLowerCase() === n.toLowerCase())
        && (num(dc?.actorDoc?.system?.props?.current_mp) ?? 0) >= mp);
      const rank = (dc) => { const i = sr.healerOrder.findIndex((n) => new RegExp(n, "i").test(dc?.name ?? "")); return i < 0 ? 99 : i; };
      return allies.filter(can).sort((a, b) => rank(a) - rank(b))[0] ?? null;
    },
    isSafeHealer() { const h = this.safeHealer(); return !!h && tokenUuidOf(h) === tokenUuidOf(self); },

    findItem(name) {
      const want = String(name).trim().toLowerCase();
      return self?.actorDoc?.items?.find?.((i) => String(i.name).trim().toLowerCase() === want) ?? null;
    },

    // This character's Zero Power. Identified by the item's own isZeroPower flag
    // (with a name fallback), so it works for anyone without a per-character list.
    findZeroPower() {
      return self?.actorDoc?.items?.find?.((i) => {
        const p = i?.system?.props ?? {};
        return p.isZeroPower === true || /^zero power\b/i.test(String(i.name ?? ""));
      }) ?? null;
    },

    // An HP heal never lands on an ally that healing would harm (undead-heal-brain). Returns
    // the targets to use (he may be dropped), or null = do not cast.
    healGuard(item, targetDcs) {
      if (!item) return targetDcs;
      const g = guardHeal({ item, targetDcs, level: Number(self?.actorDoc?.system?.props?.level) || 0 });
      if (g.verdict === "ok" || g.verdict === "accepted") return targetDcs;
      noteAvoided(self?.name ?? "?", item, g);
      return g.verdict === "steered" ? g.targets : null;
    },

    castOn(item, targetDcs) {
      if (item && targetDcs?.length) { targetDcs = this.healGuard(item, targetDcs); if (!targetDcs) return null; }
      const uuids = (targetDcs ?? []).map(tokenUuidOf).filter(Boolean);
      if (!item || !uuids.length) return null;
      // An augment fires ON an action; it cannot BE one. Same guard as the
      // rotation, so a hand-written policy can't make this mistake either.
      if (isAugment(item)) {
        warn(`[SIM] policy tried to cast the augment "${item.name}" — that is a reaction, not a turn action`);
        return null;
      }
      // Only offer an action we can actually pay for — feasibility upstream can't
      // price custom resources (see cost.js).
      if (!canAffordItem(self?.actorDoc, item).ok) return null;
      // Grappled: a cast that would splash a held ally into danger is refused here, the
      // one place every policy's bundle passes, so the caller falls through to its next
      // option. (The planners already skip that target; this catches the rest: an
      // all-foes Zero Power, a fixed-target policy.)
      const r = this.grappleRefusal?.(item, targetDcs);
      if (r) {
        SimMode.note("grapple-guard", `${self?.name ?? "?"}: not ${item.name} on ${r.grappler?.name} - splash ~${r.dmg} would leave ${r.victim?.name} at ${r.hpAfter} HP`);
        return null;
      }
      return castBundle(item, uuids);
    },

    // ── Grappled (grapple-brain.js) ────────────────────────────────────────
    // Allies held by an in-play foe: [{ victim, grappler }] (my own hold included).
    held() { return grappleGuard(this).held; },
    // Would `item` aimed at foe `dc` splash a held ally (not me) into danger?
    grappleAvoid(item, dc) { return grappleGuard(this).avoid(item, dc); },
    // The danger record if `item` on these targets would, else null.
    grappleRefusal(item, targetDcs) { return grappleGuard(this).refusal(item, targetDcs); },
    // Every option refused this decision for splash danger (the redirect log).
    grappleRefused() { return guard ? guard.refused() : []; },

    // A combatant's affinity to an element ("VU"/"RS"/"IM"/"AB"/"NA").
    affinityOf(dc, element) {
      try { return String(AR.getAffinityForType(dc?.actorDoc, element) ?? "NA").toUpperCase(); }
      catch { return "NA"; }
    },

    // Does this combatant currently carry an Active Effect matching `re`?
    hasAe(dc, re) {
      const effects = dc?.actorDoc?.effects ?? [];
      for (const e of effects) {
        if (e?.disabled) continue;
        if (re.test(String(e?.name ?? ""))) return true;
      }
      return false;
    },

    // ── The two ways to use an item ────────────────────────────────────────
    // CREATE: pay IP, conjure it now. Universal — everyone can do this, and there
    // is no stock to exhaust. This is the party's real economy.
    findCreatableRestoring(resource) {
      const ip = Number(self?.actorDoc?.system?.props?.current_ip ?? 0) || 0;
      // Don't spend the last of the IP on potions if this character's DAMAGE rides on
      // it. Zarg is the party's potion caddy AND his shots are augmented by Gadgets
      // (2 IP each) — so he was buying Elixirs until he hit 0 IP and then quietly
      // never infused another arrow. A real player keeps enough back to keep swinging.
      const spendable = ip - reservedIpFor(self?.actorDoc);
      return creatables
        .filter((c) => c.ipCost <= spendable && itemRestores(c.doc, resource))
        // BIGGEST heal first, not cheapest. A turn spent restoring 30 HP when 50 was
        // affordable is a turn half-wasted; IP is only a tiebreak.
        .sort((a, b) =>
          itemRestoreAmount(b.doc, resource) - itemRestoreAmount(a.doc, resource)
          || a.ipCost - b.ipCost
        )[0] ?? null;
    },

    // USE: spend one from the pack. Stock-limited, classic JRPG style.
    findConsumableRestoring(resource) { return findConsumableRestoring(self?.actorDoc, resource); },
    allyCanRestore(dc, resource) {
      // "Could they do this job?" — the recipe set is party-wide, so OUR creatables
      // list prices it; their IP minus their own reserve is the real gate (the same
      // sum findCreatableRestoring applies when THEY decide).
      return canPayForRestore(dc?.actorDoc, resource, creatables)
        || !!findConsumableRestoring(dc?.actorDoc, resource);
    },

    // A consumable I hold, by name, with stock left. (Phoenix Feather — unlike an
    // MP potion there is no effect signature to match on, since "revive" is the
    // item's own logic, so this one is by name.)
    findItemByName(re) {
      for (const item of self?.actorDoc?.items ?? []) {
        const p = item?.system?.props ?? {};
        if (String(p.item_type ?? "").toLowerCase() !== "consumable") continue;
        if (Number(p.item_quantity ?? p.quantity ?? 0) <= 0) continue;
        if (re.test(item.name ?? "")) return item;
      }
      return null;
    },

    // Downed allies. sides() filters the defeated out (they can't act), but a KO'd
    // PC stays ON the field — defeat-reactor only removes enemies — so they remain
    // targetable, which is what makes a revive possible at all.
    koAllies() {
      const dc = director?.dCombat;
      const mine = selfCombatant(director, snap)?.side ?? "party";
      return (dc?.combatants ?? []).filter((c) => c.side === mine && c.isDefeatedLive?.() && !isSummon(c.actorDoc));
    },

    // USE a consumable from the pack — it is spent. Mirrors the item-picker's "use"
    // row: key = the item's id, cost 0.
    useItem(item, targetDcs) {
      if (item && targetDcs?.length) { targetDcs = this.healGuard(item, targetDcs); if (!targetDcs) return null; }
      const uuids = targetDcs.map(tokenUuidOf).filter(Boolean);
      if (!item || !uuids.length) return null;
      if (isOutOfBattleOnlyItem(item)) return null;   // field use only (to-do #13)
      return {
        command: "Item",
        skillUuid: item.uuid,
        sourceItemUuid: item.uuid,
        // A UUID STRING, as composeItem passes it. The raw `item_skill_active`
        // object used to ride here; DECLARE's fromUuid() rejected it, fell back to
        // the carrier as the activation, and every sim consumable silently did
        // nothing (found 2026-10-27 via Invisibility Potion).
        linkedSkillUuid: getLinkedSkillUuid(item),
        itemMode: "use",
        itemKey: item.id,
        itemCost: 0,
        targetUuids: uuids,
        _name: item.name,
      };
    },

    // CREATE it on the spot, paying IP. Mirrors the item-picker's "create" row:
    // key = the recipe key, cost = its IP price (state-handlers charges it).
    createItem(candidate, targetDcs) {
      if (candidate?.doc && targetDcs?.length) { targetDcs = this.healGuard(candidate.doc, targetDcs); if (!targetDcs) return null; }
      const uuids = targetDcs.map(tokenUuidOf).filter(Boolean);
      if (!candidate || !uuids.length) return null;
      return {
        command: "Item",
        skillUuid: candidate.itemUuid,
        sourceItemUuid: candidate.itemUuid,
        linkedSkillUuid: candidate.linkedSkillUuid,
        itemMode: "create",
        itemKey: candidate.key,
        itemCost: candidate.ipCost,
        targetUuids: uuids,
        _name: candidate.name,
      };
    },

    budgetSpent(round, key) { return SimMode.spent(round, key); },
    spendBudget(round, key) { SimMode.spend(round, key); },

    // The party's called target — shared across all four brains.
    focusUuid() { return SimMode.focus(); },
    setFocus(uuid) { SimMode.setFocus(uuid); },

    // Down to the last enemy? Then the action-economy war is already won: four
    // actions against one. The fight is about closing it out safely, not racing.
    isEndgame() { return foes.length <= 1; },

    // Pre-answer the menu this action is about to open (Zarg's Gadgets element).
    // Consumed once, by the next picker.
    hintPick(hint) { SimMode.setPickHint(hint); },

    // Has the party's defensive answer already been spent this round? Hina's heal
    // is explicitly gated on this.
    protectExhausted(round) { return protectExhausted(round); },

    // ── Offence by expected damage (damage-estimate.js) ────────────────────
    // My own combatant row (a Self-target cast needs it; may be a servant).
    selfDc() { return self ?? null; },
    isServant(dc) { return isServant(dc?.actorDoc); },

    // The item's own board gate (Bimagus: HAS_ARCANE_WEAPON; Numen: OWN_NUMEN_COUNT
    // == 0) — the same reading the player's skill picker makes. Fails OPEN.
    isAvailable(item) {
      try { return evaluateSkillAvailability({ actor: self?.actorDoc, skill: item }).available !== false; }
      catch { return true; }
    },

    // MY summons on the field, read the way the engine counts them (token flag
    // summonedBy = my actor uuid; isPhantasm / isNumen). The old /phantasm|numen/
    // NAME test never matched Keren's phantasm, which is called "Fox fire" — so
    // she never Detonated and never fired her Zero Power.
    ownSummons() { return ownSummonsOf(self?.actorDoc, alliesAll); },

    // The best damaging plan among my items (see damage-estimate.bestPlan).
    //   { maxMp, freeOfCost, types: ["spell"], isBlocked }
    bestDamaging(opts = {}) {
      const actorDoc = self?.actorDoc;
      return bestPlan(actorDoc, damagingItems(actorDoc, opts), foes, estimateOpts(this, opts));
    },
    // What a free "Attack or Spell (<= spellCap MP)" is worth in the hands of `dc`
    // (Acceleration's grant): the better of their weapon attack and their best cheap
    // spell. Decides WHO gets accelerated by the follow-up it buys, not by name.
    followUpEv(dc, spellCap = 10) {
      const a = dc?.actorDoc;
      if (!a) return { ev: 0, how: "none" };
      // The grapple guard is MY splash read; it says nothing about `dc`'s follow-up.
      const o = { ...estimateOpts(this, {}), avoid: null };
      let atk = 0;
      try {
        const w = isPolymorphed(a) ? null : resolvePrimaryAttackWeapon(a);
        const pseudo = attackAsItem(a, w);
        // a weapon reaching two creatures is worth two only with two foes to hit
        if (pseudo) { pseudo.system.props.skill_target = `up to ${weaponTargetCap(a)} creatures`; atk = planOn(a, pseudo, foes, o)?.ev ?? 0; }
      } catch { atk = 0; }
      const sp = bestPlan(a, damagingItems(a, { types: ["spell"] }), foes, { ...o, maxMp: spellCap })?.ev ?? 0;
      return sp > atk ? { ev: sp, how: "spell" } : { ev: atk, how: "attack" };
    },
    // Two free spells from one budget (Bimagus). overcharge = { maxMp, dmgPer10 } | null.
    planDouble(budget, overcharge = null, opts = {}) {
      const actorDoc = self?.actorDoc;
      const spells = damagingItems(actorDoc, { ...opts, types: ["spell"], freeOfCost: true });
      return planDoubleCast(actorDoc, spells, foes, budget, estimateOpts(this, opts), overcharge);
    },
  };
}

const propsOf = (d) => d?.system?.props ?? {};

// What the estimator needs from the board: affinities and defences, as the brain
// already reads them (see refreshFocus: the user's explicit call), plus the focus.
function defOfDc(dc) {
  try { return AR.getActorDefenses(dc?.actorDoc); }
  catch { return { def: Number(propsOf(dc?.actorDoc).defense) || 10, mdef: Number(propsOf(dc?.actorDoc).magic_defense) || 10 }; }
}

function estimateOpts(api, opts = {}) {
  return {
    affinityOf: (dc, el) => api.affinityOf(dc, el),
    defOf: (dc) => defOfDc(dc),
    focusUuid: api.focusUuid(),
    maxMp: opts.maxMp ?? undefined,
    // The item's own board gate, plus any caller filter (Keren: Detonate needs a phantasm).
    accept: (item) => api.isAvailable(item) && (!opts.accept || opts.accept(item)),
    // Grappled: never aim at a grappler whose held ally the splash would endanger.
    avoid: (item, dc) => !!api.grappleAvoid?.(item, dc),
  };
}

// My damaging, declarable items of the given types, that I can pay for (unless the
// action is free of cost) and that have not bounced this turn.
export function damagingItems(actorDoc, { types = ["spell", "skill", "active"], freeOfCost = false, isBlocked = null } = {}) {
  const want = new Set(types.map((t) => String(t).toLowerCase()));
  return (actorDoc?.items ?? []).filter((item) => {
    const p = propsOf(item);
    if (!want.has(String(p.skill_type ?? "").trim().toLowerCase())) return false;
    if (p.isZeroPower === true || /^zero power/i.test(String(item.name ?? ""))) return false;
    if (!isDamaging(item) || !aimsAtFoes(item) || isAugment(item)) return false;
    if (isBlocked && isBlocked(item.name)) return false;
    if (!freeOfCost && !canAffordItem(actorDoc, item).ok) return false;
    return true;
  });
}

const NS = "fabula-ultima-companion";
export function ownSummonsOf(actorDoc, side = []) {
  const me = String(actorDoc?.uuid ?? "");
  const out = { phantasms: [], numen: [], all: [] };
  if (!me) return out;
  for (const dc of side ?? []) {
    const td = dc?.tokenDoc;
    const f = td?.flags?.[NS] ?? {};
    const by = String(f.summonedBy ?? propsOf(dc?.actorDoc).summonedBy ?? "");
    if (by !== me) continue;
    out.all.push(dc);
    if (f.isNumen || propsOf(dc?.actorDoc).isNumen) out.numen.push(dc);
    else if (f.isPhantasm) out.phantasms.push(dc);
  }
  return out;
}

// ── Spending a FREE ACTION (Acceleration's charges) ─────────────────────────
// Acceleration hands its holder an AE with 2 charges and a `turn_end` reaction that
// grants a free action — "Attack,Spell", with the spell capped at max_mp_cost 10.
//
// The brain used to run its whole normal policy chain here, which is wrong twice: it
// would happily pick a heal or a utility spell (wasting a free damage action), and it
// had no idea about the MP CAP, so it would offer Iceberg (20 MP) into a 10 MP window,
// have the declaration bounce, and eventually Guard away the free turn entirely.
//
// A free action is a gift. Spend it on damage: the best damaging spell that fits under
// the cap, and failing that, a swing. (User's rule.)
//
// 2026-11-29: chosen by EXPECTED DAMAGE (damage-estimate.js), so a Light-weak target
// gets Lux, not Iceberg. A free-of-cost grant (Bimagus) is not priced against current
// MP; a double-cast grant picks its FIRST spell so that a second one still fits
// (profiles.js DOUBLE_CAST). `isBlocked` = names that bounced this turn: the next best
// spell is tried instead of giving up.
export function bestDamagingSpell(api, actorDoc, foes, maxMpCost, { freeOfCost = false, sourceLabel = "", isBlocked = null } = {}) {
  const cap = Number.isFinite(Number(maxMpCost)) && maxMpCost !== null ? Number(maxMpCost) : Infinity;
  const mp = Number(actorDoc?.system?.props?.current_mp) || 0;
  const budget = freeOfCost ? cap : Math.min(cap, mp);

  let plan = null;
  const dbl = DOUBLE_CAST.find((d) => d.source.test(String(sourceLabel ?? "")));
  // Only the FIRST cast of the pair is planned; the Encore grant that follows is a
  // plain capped free cast (its own label carries no second follow-up).
  const hasEncore = (actorDoc?.effects ?? []).some?.((e) => !e?.disabled && dbl?.encoreAe?.test(String(e?.name ?? "")));
  if (dbl && freeOfCost && Number.isFinite(budget) && !hasEncore) {
    const oc = dbl.overcharge && api.findItem?.(dbl.overcharge.item) ? dbl.overcharge : null;
    const pair = api.planDouble?.(budget, oc, { isBlocked }) ?? null;
    if (pair?.first) {
      plan = pair.first;
      doubleFirst.set(String(actorDoc?.uuid ?? ""), plan.item.name);
      SimMode.note("free-action", `${actorDoc?.name}: ${sourceLabel} plan ${pair.first.item.name}`
        + (pair.overcharge ? ` (+${pair.overcharge} overcharge)` : "")
        + ` then ${pair.second?.item?.name ?? "nothing"} - EV ${Math.round(pair.total)}`);
    }
  }
  // The Encore grant refuses a repeat of the first spell: the second is never the same one.
  const first = hasEncore ? doubleFirst.get(String(actorDoc?.uuid ?? "")) : null;
  const blockedOrFirst = first ? (n) => String(n ?? "") === first || !!isBlocked?.(n) : isBlocked;
  if (!plan) plan = api.bestDamaging?.({ types: ["spell"], freeOfCost, maxMp: budget, isBlocked: blockedOrFirst }) ?? null;
  if (!plan) return null;
  if (first) SimMode.note("free-action", `${actorDoc?.name}: Bimagus second spell ${plan.item.name} (differs from ${first}; cap ${budget} MP)`);
  if (plan.element && /^var_/i.test(String(plan.item?.system?.props?.type_damage ?? ""))) api.hintPick?.({ label: plan.element });
  if (freeOfCost) {
    // castOn's affordability check would refuse a free spell she could not pay for.
    // (Its grapple guard still applies: planOn already skipped a dangerous grappler.)
    if (api.grappleRefusal?.(plan.item, plan.targets)) return null;
    const uuids = plan.targets.map(tokenUuidOf).filter(Boolean);
    return uuids.length ? castBundle(plan.item, uuids) : null;
  }
  return api.castOn(plan.item, plan.targets);
}

// Two free spells from one action. `source` matches the grant's sourceLabel;
// `encoreAe` marks the second grant (already the follow-up); `overcharge` is the rider
// that raises the first spell's cost and so the second's cap. Data, not logic.
const doubleFirst = new Map();   // actor uuid -> name of the first spell of the current double cast
export const DOUBLE_CAST = [
  { source: /bimagus/i, encoreAe: /bimagus encore/i, overcharge: { item: "Cataclysm", maxMp: 30, dmgPer10: 5 } },
];

// A free action that grants a SKILL (Blanche's Counter Pass, Zarg's Dance) rather than
// a Spell or an Attack. The brain used to have no answer for these, so it returned
// nothing, the FSM fell back to the manual Octopath menu, and a human had to click —
// which is exactly the "I still have to press buttons" the sim exists to remove.
//
// The grant may restrict WHICH skills are legal (`allowedSkillRefs`, matched by name or
// uuid — Counter Pass only permits Passes), and may lock the target (the enemy that
// triggered it). Both are honoured.
export function bestFreeSkill(api, actorDoc, allFoes, { allowedSkillRefs = null, lockedTargetTokenUuid = null, dCombat = null } = {}) {
  // A lock on a creature this actor may not target (party vs a permanent Soul Fragment) is
  // unanswerable: decline, never fall back to a different foe (the grant locks the target).
  if (lockedTargetTokenUuid && isLockedUuidBlockedInCombat(lockedTargetTokenUuid, actorDoc, dCombat)) return null;
  // Same pool rule as the normal pick (hazard-brain): never aim at an untargetable foe.
  const foes = targetableRows(allFoes, actorDoc, dCombat);
  // The allow-list matches by NAME, by UUID, or by TAG ("tag:dance"). Zarg's Dance grant
  // uses the tag form exclusively, and a name/uuid-only matcher found nothing — so he
  // reported "nothing left that works", fell back to Guard, and Guard is not legal under
  // a Skill-only grant, which is what put the menu on screen.
  const refs = (Array.isArray(allowedSkillRefs) ? allowedSkillRefs : [])
    .map((r) => String(r).trim().toLowerCase())
    .filter(Boolean);

  const wantTags = refs.filter((r) => r.startsWith("tag:")).map((r) => r.slice(4).trim());
  const wantNames = new Set(refs.filter((r) => !r.startsWith("tag:")));
  const hasAllowList = refs.length > 0;

  const itemTags = (item) =>
    String(item?.system?.props?.skill_tags ?? "")
      .split(/[,\n]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

  const permitted = (item) => {
    if (!hasAllowList) return true;
    if (wantNames.has(String(item.name ?? "").trim().toLowerCase())) return true;
    if (wantNames.has(String(item.uuid ?? "").trim().toLowerCase())) return true;
    if (wantTags.length) {
      const tags = itemTags(item);
      if (wantTags.some((t) => tags.includes(t))) return true;
    }
    return false;
  };

  const locked = lockedTargetTokenUuid
    ? foes.find((f) => f.tokenUuid === lockedTargetTokenUuid) ?? null
    : null;

  const candidates = [];
  for (const item of actorDoc?.items ?? []) {
    const p = item?.system?.props ?? {};
    const type = String(p.skill_type ?? "").trim().toLowerCase();
    if (!["active", "skill", "spell"].includes(type)) continue;
    if (isAugment(item)) continue;              // can't be declared — it rides an action
    if (!permitted(item)) continue;
    if (!canAffordItem(actorDoc, item).ok) continue;

    const targetText = String(p.skill_target ?? "").trim().toLowerCase();
    const el = String(p.type_damage ?? "").trim().toLowerCase();
    const hurts = !!el && !["healing", "heal", "hp", "mp"].includes(el);
    // A skill whose only job is to cure MY OWN statuses (Lion Dance) is worth nothing
    // with no status to cure — run 6: 56 free Lion Dances, 10 MP each, curing nothing.
    // 2026-11-29: it competes by VALUE. A debuff that matters this turn (lowers the attribute
    // dice his next attack rolls, or ticks damage that could drop him) is worth the free
    // action; one that does not (Bleed: -50% healing received) is declined, so another dance
    // with a real effect, or nothing, takes the grant instead.
    const cure = selfCleanseOnly(item);
    let cureVal = null;
    if (cure) {
      cureVal = debuffValue(actorDoc, cure, { attackAttrs: attackAttrsOf(actorDoc), hpFraction: pctOf(actorDoc, "current_hp", "max_hp"), tickBelow: TUNING.lionDance.tickDropFraction });
      if (!cureVal.matters) {
        SimMode.note("free-action", `${actorDoc?.name}: declines ${item.name} - ${cureVal.why}`);
        continue;
      }
    }

    let target = null;
    if (/self/.test(targetText)) {
      target = api.alliesAll().find((a) => a.actorDoc?.uuid === actorDoc.uuid) ?? null;
    } else if (/ally|allies/.test(targetText)) {
      // Only creatures the skill's own `target_eligibility` accepts (Ouroboros Dance: not the
      // dancer, and an activation still to come). The engine drops a pick outside that set and
      // forfeits the whole free action, so an empty pool means this skill is not on offer.
      const pool = filterByTargetEligibility(api.allies(), { action: item, performerActor: actorDoc, round: dCombat?.round ?? 0 });
      if (!pool.length) {
        SimMode.note("free-action", `${actorDoc?.name}: skips ${item.name} - no eligible target`);
        continue;
      }
      target = pool
        .slice()
        .sort((a, b) =>
          pctOf(a.actorDoc, "current_hp", "max_hp") - pctOf(b.actorDoc, "current_hp", "max_hp"))[0] ?? null;
    } else {
      // Aim it at the enemy that triggered the grant if one is locked, else the
      // vulnerable one, else the party's called target.
      target = locked
        ?? (el ? foes.find((f) => api.affinityOf(f, el) === "VU") : null)
        ?? foes.find((f) => f.tokenUuid === api.focusUuid())
        ?? foes[0] ?? null;
    }
    if (!target) continue;

    candidates.push({ item, target, cureVal, score: hurts ? 2 : cure ? TUNING.lionDance.cureScore : 1, power: parseCost(p.cost).amount || 0 });
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.score - a.score) || (b.power - a.power));
  const best = candidates[0];
  if (best.cureVal?.best) {
    SimMode.note("free-action", `${actorDoc?.name}: ${best.item.name} cures ${best.cureVal.best.name} (${best.cureVal.why})`);
    api.hintPick?.({ label: best.cureVal.best.name });   // the dance's menu: recover from ONE status of his choice
  }
  return api.castOn(best.item, [best.target]);
}

// The attribute dice his next weapon attack rolls (["dex","ins"]); null = unknown.
function attackAttrsOf(actorDoc) {
  try {
    const w = isPolymorphed(actorDoc) ? null : resolvePrimaryAttackWeapon(actorDoc);
    const a = [w?.A1, w?.A2].map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean);
    return a.length ? a : null;
  } catch { return null; }
}

// The debuff tag a skill cures, when curing a status on its own caster is ALL it does
// (every live effect row is remove_tagged_ae on self). null otherwise.
export function selfCleanseOnly(item) {
  // targeting / chain rows are structure, not effects (Lion Dance: targeting + chain + the cure).
  const rows = Object.values(item?.system?.props?.effect_table ?? {}).filter((r) => r && !r.$deleted && r.effect_kind && !["targeting", "chain"].includes(r.effect_kind));
  const cures = rows.filter((r) => r.effect_kind === "remove_tagged_ae" && String(r.target_ref ?? "self").trim().toLowerCase() === "self");
  if (!cures.length || cures.length !== rows.length) return null;
  const tag = String(cures[0].filter_tag ?? "").trim().toLowerCase();
  return tag || null;
}

// Does the actor carry a live AE tagged `tag`? Same field remove_tagged_ae filters on
// (AE `system.tags`, skill-effects.js isBuffOrDebuffAE); resource clocks excluded.
export function hasTaggedAe(actorDoc, tag) {
  const want = String(tag ?? "").toLowerCase();
  for (const e of actorDoc?.effects ?? []) {
    if (!e || e.disabled) continue;
    if (String(e.flags?.[NS]?.lifetimeMode ?? "").toLowerCase() === "persistent_counter") continue;
    const tags = e.system?.tags;
    const list = Array.isArray(tags) ? tags : (tags instanceof Set ? [...tags] : []);
    if (list.map((t) => String(t).toLowerCase()).includes(want)) return true;
  }
  return false;
}

const pctOf = (actor, cur, max) => {
  const c = Number(actor?.system?.props?.[cur]);
  const m = Number(actor?.system?.props?.[max]);
  return (!Number.isFinite(c) || !Number.isFinite(m) || m <= 0) ? 1 : c / m;
};

// ── The rotation: profile rows through the real ActionReader ─────────────────
async function runRotation({ token, combat, combatant, actorDoc, rows, blocked }) {
  const rowName = (r) => String(r?.data?.action_pattern_name ?? "").trim();

  // Drop anything that already bounced this turn, and anything the actor cannot
  // PAY for. The affordability pass is ours because ActionReader's feasibility
  // check only prices mp/ip/zenit — see cost.js. Both filters run BEFORE the
  // engine sees the rows, so the priority window and weighted pick only ever
  // consider actions that can actually happen.
  const filteredRows = rows.filter((r) => {
    const name = rowName(r);
    if (blocked?.has(name.toLowerCase())) return false;

    const item = actorDoc?.items?.find?.((i) => String(i.name).trim().toLowerCase() === name.toLowerCase());
    if (!item) return true;   // not an item we own → let the engine drop it

    // An augment can't be declared as a turn action — it fires on one.
    if (isAugment(item)) {
      SimMode.note("rotation", `${actorDoc.name}: "${name}" is an augment, not an action — the reaction brain owns it`);
      return false;
    }

    const afford = canAffordItem(actorDoc, item);
    if (!afford.ok) {
      SimMode.note("cost", `${actorDoc.name} can't afford ${name} (${afford.have ?? 0}/${afford.need} ${afford.res})`);
      return false;
    }
    return true;
  });
  if (!filteredRows.length) return null;
  try {
    const ctx = AR.createBaseContext();
    // No injection needed: the ambient battle provider supplies the roster and
    // the per-action survey, so a simulated PC decides and targets against the
    // same population a real one does. A sim that disagrees with play is worse
    // than no sim, and this is how that stays true without anyone remembering.

    await resolveActionReaderPerformer(ctx, { token, combat, combatant });
    if (!ctx.performer?.actor) return null;

    await buildActionReaderContext(ctx);
    if (!ctx.actorData) return null;

    // THE INJECTION. readPatternTable reads exactly this field; a PC has no
    // action_pattern_table prop, so we hand it the profile's rows instead. No
    // action-reader edit, and every downstream stage behaves as it does for a
    // monster.
    ctx.actorData.actionPatternRowsRaw = filteredRows;

    await readActionReaderPatternTable(ctx);
    await evaluateActionReaderConditions(ctx);
    await matchAndPickActionReaderAction(ctx);
    if (!ctx.chosenAction) return null;

    await parseActionReaderTargetRule(ctx);
    await buildAndPickActionReaderTargets(ctx);
    if (!ctx.chosenTargets?.length) return null;

    const item = ctx.chosenAction.item
      ?? (ctx.chosenAction.itemSnapshot?.uuid ? await fromUuid(ctx.chosenAction.itemSnapshot.uuid) : null);
    if (!item?.uuid) return null;

    const uuids = ctx.chosenTargets.map((t) => t?.tokenDocument?.uuid ?? t?.uuid).filter(Boolean);
    if (!uuids.length) return null;

    return { bundle: castBundle(item, uuids), name: item.name, item, uuids };
  } catch (e) {
    warn("[SIM] player-brain: rotation threw", e);
    return null;
  }
}

// ── Public ───────────────────────────────────────────────────────────────────
// Returns a compose bundle, or null to let the caller fall back to Guard.
// `blocked` = action names that already bounced this turn (SimMode's re-declare
// guard) — skip them at every layer, or we just re-offer the thing that failed.
export async function decidePlayerAction(director, snap, blocked = new Set(), grant = null) {
  // Grappled counters for the balance run (grapple-brain.js). Idempotent; sim-only hooks.
  try { installGrappleTracker(); } catch (e) { warn("[SIM] grapple tracker install threw", e); }
  const out = { api: null };
  const bundle = await decideTurn(director, snap, blocked, grant, out);
  // A decision in which an option was refused because it would splash a held ally into
  // danger is a REDIRECT: log it once per (round, actor, choice).
  try {
    const refused = out.api?.grappleRefused?.() ?? [];
    if (refused.length) {
      const key = `${out.api.round}|${snap?.name}|${bundle?.command ?? "Guard"}|${bundle?._name ?? ""}|${grant?.sourceLabel ?? ""}`;
      if (!redirectLogged.has(key)) { redirectLogged.add(key); noteRedirect(snap?.name ?? "?", bundle, refused, out.api.round); }
    }
  } catch (e) { warn("[SIM] grapple redirect log threw", e); }
  return bundle;
}
const redirectLogged = new Set();

async function decideTurn(director, snap, blocked, grant, out) {
  const allowedLabels = grant?.enabledLabels ?? null;
  const maxMpCost = grant?.maxMpCost ?? null;
  const self = selfCombatant(director, snap);
  const actorDoc = self?.actorDoc ?? null;
  if (!actorDoc) return null;

  // A transformed PC is not playing its own class: its name-keyed rotation would
  // name skills the form doesn't have (DECLARE refuses them). Generic profile →
  // the form's own attacks.
  const profile = isPolymorphed(actorDoc) ? GENERIC_PROFILE : profileFor(actorDoc.name);
  const { foes } = sides(director, snap);
  const isBlocked = (name) => blocked.has(String(name ?? "").trim().toLowerCase());

  // A FREE ACTION grant restricts what may be declared (Zarg's Barrage grants a
  // free ATTACK; Counter Pass grants only Passes). The Octopath menu greys the
  // rest out, so the brain must honour the same allow-list — otherwise it offers
  // a Skill the free action can't be spent on, the declaration bounces, and the
  // granted attack is silently lost. Which is exactly what happened: Zarg cast
  // Barrage every turn and never once fired the shot it paid for.
  const allow = Array.isArray(allowedLabels) && allowedLabels.length
    ? new Set(allowedLabels.map((l) => String(l).trim().toLowerCase()))
    : null;
  const permits = (cmd) => !allow || allow.has(String(cmd).trim().toLowerCase());

  // The IP economy — what this character could CREATE right now. Fetched once per
  // turn because the API is async and the policies are not.
  const creatables = await fetchCreatables(actorDoc);
  const policyApi = makePolicyApi(director, snap, self, creatables);
  out.api = policyApi;

  // Grappled, while holding fire: heal the held ally rather than Guard (grapple-brain).
  // Only after an option was actually refused for splash danger.
  const holdFire = () => {
    if (!policyApi.grappleRefused().length) return null;
    const s = holdFireSupport({ held: policyApi.held(), selfDc: self, findItem: (n) => policyApi.findItem(n), castOn: (i, d) => policyApi.castOn(i, d) });
    if (!s || isBlocked(s.bundle._name) || !permits(s.bundle.command)) return null;
    SimMode.note("grapple-guard", `${snap?.name}: heals the held ${s.victim.name} with ${s.bundle._name} instead of attacking`);
    return s.bundle;
  };

  // Agree on a target before anyone swings. Re-checked every turn so a wounded
  // enemy pulls the whole party onto them mid-round, exactly as a table would.
  refreshFocus(policyApi);

  // A FREE ACTION (Acceleration) is a gift, and it is not the moment to heal or buff —
  // it is an extra chance to hurt something. Prefer the best damaging spell that fits
  // under the grant's MP cap; failing that, swing. This short-circuits the whole normal
  // chain, which would otherwise spend the free turn on a utility cast, or offer a
  // 20 MP Iceberg into a 10 MP window and bounce it away to nothing.
  if (allow) {
    if (permits("Spell")) {
      // Acceleration's follow-up while the party is under pressure: a cheap SUPPORT
      // spell (Heal, one target at a 10 MP cap) beats damage. Null -> damage below.
      const support = freeSupportSpell(policyApi, {
        maxMp: Number.isFinite(Number(maxMpCost)) && maxMpCost !== null ? Number(maxMpCost) : Infinity,
        sourceLabel: grant?.sourceLabel ?? "", freeOfCost: grant?.freeOfCost === true, isBlocked,
      });
      if (support && !isBlocked(support._name)) {
        SimMode.note("free-action", `${snap?.name} spends it on ${support._name} (support)`);
        return support;
      }
      const spell = bestDamagingSpell(policyApi, actorDoc, foes, maxMpCost, {
        freeOfCost: grant?.freeOfCost === true, sourceLabel: grant?.sourceLabel ?? "", isBlocked,
      });
      if (spell && !isBlocked(spell._name)) {
        SimMode.note("free-action", `${snap?.name} spends it on ${spell._name}`);
        return spell;
      }
    }
    // A SKILL grant (Counter Pass, Dance) — the case the brain had no answer for, which
    // is why the manual menu kept appearing and a human had to click.
    if (permits("Skill")) {
      const skill = bestFreeSkill(policyApi, actorDoc, foes, {
        allowedSkillRefs: grant?.allowedSkillRefs ?? null,
        lockedTargetTokenUuid: grant?.lockedTargetTokenUuid ?? null,
        dCombat: director?.dCombat ?? null,
      });
      if (skill && !isBlocked(skill._name)) {
        SimMode.note("free-action", `${snap?.name} spends it on ${skill._name}`);
        return skill;
      }
    }
    // …otherwise fall through to the basic attack below (if the grant permits one).
  }

  // The party's item economy, ahead of everybody's own plan. Each of these abstains
  // on its own when it isn't the right call, so ordering them first doesn't make
  // anyone reckless — it just means a party that is bleeding out, dry, or a member
  // down deals with that before it thinks about damage.
  const partyFirst = [
    ["revive", revivePolicy],    // a downed ally is a death spiral
    ["hp",     hpItemPolicy],    // somebody is about to join them
    ["mp",     mpItemPolicy],    // the casters have run dry
  ];

  for (const [kind, policy] of partyFirst) {
    try {
      const bundle = policy(policyApi);
      if (bundle && !isBlocked(bundle._name) && permits(bundle.command)) {
        const how = bundle.itemMode === "create" ? `created for ${bundle.itemCost} IP` : "from the pack";
        SimMode.note(kind, `${snap?.name} → ${bundle._name} (${how})`);
        return bundle;
      }
    } catch (e) {
      warn(`[SIM] player-brain: ${kind} policy threw`, e);
    }
  }

  // Grappled: the HELD unit is the only one who can end it (Break Free, an Objective
  // action: DEX+MIG vs the grappler's escape DL). It goes ahead of the profile's own plan,
  // after the party-wide rescues above. See grapple-brain.breakFreeChoice for the gate.
  if (permits("Objective") && !isBlocked(BREAK_FREE_NAME)) {
    try {
      const held = policyApi.held();
      if (held.some((h) => h.victim === self || tokenUuidOf(h.victim) === tokenUuidOf(self))) {
        let row = null;
        const gated = (snap?.blockedActions ?? []).some((b) => b?.label === "Objective");   // Dazed
        if (!gated) {
          const { validateObjectivePick } = await import("../objectives.js");
          row = validateObjectivePick({ actor: actorDoc, director, id: "break_free" }) ?? null;
        }
        const available = !!row;
        let dl = 10;
        try { dl = Number(escapeDlFacing(actorDoc)) || 10; } catch { dl = 10; }
        const why = {};
        const choice = breakFreeChoice({ selfDc: self, held, side: policyApi.alliesAll(), available, dl, isServant: (dc) => isServant(dc?.actorDoc), why });
        if (choice) {
          // TARGET's Objective branch reads the VALIDATED row from ctx.objectiveRow. Only
          // DECLARE's compose-race backstop stamps it (state-handlers "Objective backstop");
          // a machine-declared bundle returns before that backstop, so without this stamp
          // TARGET finds no row and bounces the action straight back to DECLARE (balance
          // run 11). The row is the same live re-derivation the backstop would make.
          if (director?.ctx) director.ctx.objectiveRow = row;
          noteBreakFreeDeclared(self, choice.grappler, policyApi.round, choice.chance);
          return choice.bundle;
        }
        SimMode.note("grapple-guard", `${snap?.name}: held, no Break Free (${!available ? (gated ? "Objective gated" : "Objective not available") : (why.reason ?? "chance too low or nobody else to hit the grappler")})`);
      }
    } catch (e) {
      warn(`[SIM] player-brain: Break Free check threw`, e);
    }
  }

  // Dragon's Gate: Cross the Bridge (bridge-brain.js). Front for full damage, Behind on the last turn before
  // Gate Crash. An Objective like Break Free, so it stamps the validated row the same way.
  if (permits("Objective") && !(snap?.blockedActions ?? []).some((b) => b?.label === "Objective")) {
    try {
      const board = readBridge(actorDoc);
      if (board && bridgeChoice(board) === "cross") {
        const { validateObjectivePick } = await import("../objectives.js");
        const row = validateObjectivePick({ actor: actorDoc, director, id: CROSS_OBJECTIVE }) ?? null;
        if (row && !isBlocked(row.name ?? "Cross the Bridge")) {
          if (director?.ctx) director.ctx.objectiveRow = row;
          SimMode.note("bridge", `${snap?.name}: crosses (${board.side === board.front ? "Front -> Behind, Gate Crash next" : "Behind -> Front"}, bar ${board.points}/${board.x})`);
          return { command: "Objective", objectiveId: CROSS_OBJECTIVE, _name: row.name ?? "Cross the Bridge" };
        }
      }
    } catch (e) {
      warn(`[SIM] player-brain: Cross the Bridge check threw`, e);
    }
  }

  // 1. Policy — the things a rotation table cannot say (heal a dying ally).
  if (typeof profile.policy === "function") {
    try {
      const bundle = profile.policy(policyApi);
      if (bundle && !isBlocked(bundle._name) && permits(bundle.command)) return bundle;
    } catch (e) {
      warn(`[SIM] player-brain: ${actorDoc.name} policy threw — falling through`, e);
    }
  }

  // 2. Rotation — the profile's rows, through the monsters' own AI engine.
  const token = canvas?.tokens?.get(snap?.tokenId) ?? null;
  const combat = director?.combat ?? game.combat ?? null;
  const combatant = combat?.combatants?.find?.((c) => c.tokenId === snap?.tokenId) ?? null;

  // Under a free-action grant that doesn't permit Skill/Spell (the common case:
  // "Attack"), skip the rotation entirely and go spend the granted attack.
  const rotationAllowed = permits("Skill") || permits("Spell");

  if (token && rotationAllowed) {
    // ActionReader picks the rotation's targets itself, so its pick is checked against
    // the grapple guard; a dangerous pick drops that row and the rotation runs again.
    let rotBlocked = blocked;
    for (let i = 0; i <= profile.rows.length; i++) {
      const picked = await runRotation({ token, combat, combatant, actorDoc, rows: profile.rows, blocked: rotBlocked });
      if (!picked) break;
      const r = policyApi.grappleRefusal(picked.item, foes.filter((f) => picked.uuids.includes(tokenUuidOf(f))));
      if (r) {
        SimMode.note("grapple-guard", `${snap?.name}: rotation's ${picked.name} on ${r.grappler?.name} refused - splash ~${r.dmg} would leave ${r.victim?.name} at ${r.hpAfter} HP`);
        rotBlocked = new Set([...rotBlocked, String(picked.name).trim().toLowerCase()]);
        continue;
      }
      if (permits(picked.bundle.command)) return picked.bundle;
      break;
    }
  }

  // 3. Basic attack, aimed with its head up. Also the landing spot for a granted
  // free Attack.
  if (!permits("Attack")) return holdFire();
  if (!foes.length) return holdFire();
  const avoid = (item, dc) => policyApi.grappleAvoid(item, dc);

  const mode = resolveAttackMode(actorDoc);
  if (!mode) {
    // No PC weapon — but a monster attacks with its `skill_type: "attack"` items.
    // This is the landing spot for an NPC's granted free Attack (Shadow Strike,
    // Shadowbringers): compose the best-landing one instead of forfeiting it.
    const npc = bestNpcAttack(actorDoc, foes, SimMode.focus(), avoid);
    if (npc) {
      const uuid = tokenUuidOf(npc.target.dc);
      if (!uuid) return null;
      SimMode.note("attack", `${snap?.name} attacks with ${npc.item.name} → ${npc.target.dc.name} [${npc.target.aff}] (npc attack)`);
      return npcAttackBundle([uuid], npc.item.uuid, npc.item.name);
    }
    const support = holdFire();
    if (support) return support;
    log(`[SIM] player-brain: ${snap?.name} has nothing to attack with`);
    return null;
  }

  // A weapon that reaches two creatures should HIT two creatures. Anything less is
  // throwing away half the swing. (Only a real main weapon carries a reach — a virtual
  // attack is single-target.)
  const cap = mode === "main" ? weaponTargetCap(actorDoc) : 1;
  // A swing declared multi-target can't pick a `cannot_be_targeted_by: "area"` bearer
  // (Fulgimite's Evasion), the same as the player's picker. Nobody left = no swing.
  const inReach = cap > 1 ? foes.filter((dc) => !getTargetSideBlocks(dc.actorDoc).some((b) => b?.ranges?.has?.("area"))) : foes;
  // Grappled: no swing at a grappler whose held ally the splash would endanger. The
  // weapon is priced as an item (attackAsItem); unpriceable -> grapple-brain's fallback.
  let weaponItem = null;
  try { weaponItem = attackAsItem(actorDoc, resolvePrimaryAttackWeapon(actorDoc)); } catch { weaponItem = null; }
  const reachable = inReach.filter((dc) => !avoid(weaponItem, dc));
  if (!reachable.length) return holdFire();
  const picks = bestAttackTargets(actorDoc, reachable, SimMode.focus(), cap);
  const uuids = picks.map((p) => tokenUuidOf(p.dc)).filter(Boolean);
  if (!uuids.length) return null;

  SimMode.note(
    "attack",
    `${snap?.name} swings at ${picks.map((p) => `${p.dc.name} [${p.aff}]`).join(" + ")}`
    + (mode.startsWith("virtual") ? " (virtual attack)" : "")
    + (cap > 1 ? ` (weapon reaches ${cap})` : "")
  );
  return attackBundle(uuids, mode);
}
