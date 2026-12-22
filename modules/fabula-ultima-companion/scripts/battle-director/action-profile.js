// ActionProfile — the COMPUTE-side single source for the Action Card.
//
// This is the twin of the RESOLVE-side `resolveAction` pipeline. ONE preparation
// pass produces everything the card shows; the card is a pure renderer of its
// output. The pass is Target → Check → Effects, driven by DATA attributes
// (`view.check_mode`, the effect_table) — never by a kind switch beyond gathering
// the primary descriptor from wherever it lives today (weapon snapshot for
// Attack, item props for Skill/Spell).
//
// Design doc + contract: docs/battle-director-action-profile-contract.md.
//
// PHASE 0 STATUS: additive. No FSM caller invokes this yet. It is built to be
// parity-faithful with the COMPUTE handlers in state-handlers.js (it reuses the
// exact same skill-formulas / snapshot helpers) so it can be diffed against the
// live `actionResult` before any caller is switched (Phase 1+).

import { log, warn } from "./logger.js";
import { speciesKnown } from "./heal-warning.js";
import {
  evaluateFormula, buildSkillResolver, buildDamageBonusParts,
  resolveAccuracyParts, resolveOutgoingDamageParts, resolveOutgoingPct, resolveRestoreParts, sumRestoreParts, applyGrantAdjust,
  applyCritDamage, resolveIncomingReduction, applyHealReceiving, applyMpReceiving, normalizeDamageType, applyAdjustOp, isNullifyOp, effectiveDamageOps,
  shouldReverseHeal, healReversalReason,
} from "./skill-formulas.js";
import { applyAffinityToDamage, attrDieSize, readWeaponEfficiency, snapshotTargetForToken, resolvesVsMagicDefense,
         attackerHitRuleInverted } from "./snapshot.js";
import { applyClassAffinityAndMult, applyKeywordAffinity, scopeKeywords, hasCrush, hasExpose,
  aeOutgoingActionKeywords } from "./damage-ruleset.js";
import { resolveResourceDef } from "./resources.js";
import { deriveCheck, decideHit, buildCheckDistribution, checkHitChance } from "./check.js";
import { applyGmDamageInput, gmDamageInput, applyGmPrimaryOverrides } from "./gm-card-override.js";
import { volleyShotContext, volleyPrimary, volleyShareOps, volleyFinalShare } from "./chain-strikes.js";
import { previewEffectRow, resolveDamageElementOverride,
  computeSenderDamageBonuses, applyDamageOp, describeGrant, grantReadsRecipient,
  getConditionAffinityFor, previewEffectDamage } from "./skill-effects.js";
import { MASSIVE_KEYWORD, massiveShare, massiveDefenseBonus } from "./massive-keyword.js";
import { carrierDamageMults } from "./carrier-attack.js";
import { arcaneMarkApplies } from "./symbols.js";
import { applyTwoWeaponDamagePct, modeTakesTwoWeaponDamagePct } from "./weighted-rules.js";
import { getTwoWeaponDamagePct } from "./two-weapon-damage-setting.js";

// Resolve an open_action_menu (+ nested chains) down to the concrete leaf rows for
// the player's CHOSEN option(s), matched by display label. Mirrors card-mutations'
// expandEffectChainWithPicks (duplicated to avoid an import cycle). Used to build a
// PREVIEW-ONLY effect_table so a menu skill's card preview reflects the picked option
// (e.g. a Blast shows no heal) instead of a blind first-row walk. Used by both the
// preview filter here and state-handlers' COMPUTE damage-lift.
export function resolveChosenChainRows(effectTable, startLabel, picks) {
  const byLabel = new Map();
  for (const r of Object.values(effectTable ?? {})) {
    if (!r || r.$deleted) continue;
    const lbl = String(r.effect_label ?? "").trim();
    if (lbl) byLabel.set(lbl, r);
  }
  const pickSet = (Array.isArray(picks) ? picks : []).map((p) => String(p).trim().toLowerCase());
  const splitRefs = (raw) => String(raw ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  (function walk(label) {
    if (!label || seen.has(label)) return;
    seen.add(label);
    const row = byLabel.get(label);
    if (!row) return;
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    if (kind === "chain") { for (const s of splitRefs(row.chain_steps)) walk(s); return; }
    if (kind === "open_action_menu" && pickSet.length && String(row.menu_dynamic_source ?? "").trim()) {
      // A DYNAMIC menu (Bind and Summon's arcanum source) has no authored option
      // rows to walk — its options are synthesised at runtime. Keep the menu row
      // itself, handing it the picks, so its preview can price the chosen option
      // (Quick Summoning's cost option) instead of the card losing the chip.
      out.push({ ...row, _dynamicPicks: Array.isArray(picks) ? [...picks] : [] });
      return;
    }
    if (kind === "open_action_menu" && pickSet.length) {
      const optRefs = splitRefs(row.menu_option_refs);
      const labelToRef = new Map();
      for (const oref of optRefs) {
        const orow = byLabel.get(oref);
        const lbl = String(orow?.menu_label ?? orow?.effect_label ?? oref);
        labelToRef.set(lbl.trim().toLowerCase(), oref);
      }
      for (const pk of pickSet) { const oref = labelToRef.get(pk); if (oref) walk(oref); }
      return;
    }
    out.push(row);
  })(startLabel);
  return out;
}

const TIER_IDENTITY = 7;

// Resource-recovery / non-elemental damage-type strings that are NOT routed
// through the elemental damage path.
const NON_ELEMENTAL_DT = new Set(["", "none", "healing", "heal", "hp", "recovery"]);

// ── Studied-mask gate ────────────────────────────────────────────────────────
// A player attacker shouldn't see an enemy's DEF/MDEF/outcome/affinity until the
// party has Studied them to Identity tier. Mirrors COMPUTE's checkStudied.
// The rule lives in heal-warning.js (speciesKnown) so the target picker's "Heal hurts"
// chip reads the same gate (Identity also reveals Species). Behaviour unchanged.
export function makeStudiedGate(attacker) {
  const encApi = globalThis.FUCompanion?.api?.encyclopedia;
  return (target) => speciesKnown({
    casterDisposition: attacker?.disposition, targetDisposition: target.disposition,
    uuids: [target.worldActorUuid, target.actorUuid], enc: encApi,
  });
}

// ── Primary-effect descriptor ────────────────────────────────────────────────
// The "primary" damage/heal lives in STAT FIELDS today (weapon snapshot for
// Attack; item props mirrored onto `ar` for Skill/Spell), not in an effect_kind
// row. This normalizes both into one descriptor so the per-target loop can
// synthesize a `damage`/`heal` EffectPreview uniformly.
//
// Returns { mode:"damage"|"heal"|"none", element, resource, damageBonus(number),
//           isMpDamage, outgoingParts, outgoingTotal }.
// Inherent action keywords (pierce, …) declared on the action's own item via
// the `action_keywords` prop (comma/newline list). These are ALWAYS-on game
// keywords — distinct from reaction-granted keywords (apply_action_keyword),
// which are collected per-subject in computeSenderDamageBonuses. Both feed the
// same damage-calc effects. (Stale until 2026-08-04: this used to say
// "pierce → Resistance treated as neutral". Pierce has been miss-for-half ONLY
// since the 2026-08-02 keyword split; resistance-bypass is `ignore_resistance`
// / `crush` / `expose` — see applyKeywordAffinity in damage-ruleset.js.)
// True when the attack MODE zeroes the High Roll: every two-weapon style pass does,
// except a multi-attack grant that keeps it (a weapon Chain — ctx.multiAttackKeepHr,
// stamped at TARGET from the grant).
// A Skill/Spell with `ignore_hr` deals its formula flat — no High Roll added
// (Keter Rod's Ain Soph Aur: 【50 + your level】). The _Skill Template always had
// the prop; the Battle Director never read it. Weapons don't carry it.
function skillIgnoresHr(view) {
  const v = view?.source?.system?.props?.ignore_hr;
  return v === true || String(v ?? "").toLowerCase() === "true";
}

function modeForcesHrZero(ctx) {
  const mode = String(ctx?.attackMode ?? "");
  if (!mode.startsWith("two-weapon")) return false;
  return !(mode === "two-weapon-multi" && ctx?.multiAttackKeepHr);
}

function parseActionKeywords(view) {
  const raw = view?.source?.system?.props?.action_keywords ?? "";
  return String(raw).split(/[,\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

// Every inherent action keyword that applies to THIS action, from both places one
// can live: the action's own item props and — for an Attack, whose `view.source`
// is null — the weapon snapshot. describePrimary already unions these, but only
// on the damage path: it returns early for a restore / status / pure-Check action
// without a `keywords` array at all. Keywords that speak to the CHECK rather than
// to damage (Fickle) must be readable there too, so the union lives here.
function collectActionKeywords({ view, weapon, kind, primary = null }) {
  const set = new Set(Array.isArray(primary?.keywords) ? primary.keywords : []);
  for (const k of parseActionKeywords(view)) set.add(k);
  if (kind === "Attack") {
    for (const k of String(weapon?.actionKeywords ?? "")
      .split(/[,\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)) set.add(k);
  }
  return [...set];
}

// ── Execute / Cripple — keyword-driven, judged per target ───────────────────
// The rule lives in the KEYWORD, not in the action's name. Any action whose
// keyword set carries `execute` deals double damage to a target already in
// Crisis; `cripple` doubles against a target that is NOT in Crisis. Both read
// from the same `action_keywords` union every other inherent keyword uses
// (item prop, weapon prop, reaction-granted), so authoring one is just typing
// the keyword — no per-skill reaction row, and no name coupling.
//
// Before this, the ×2 was authored per item as a `creature_will_deal_damage`
// rider scoped by `reaction_source_skill` — i.e. "this fires because the skill
// is CALLED Dragoon Lance", which broke silently on rename and left the keyword
// itself inert (tooltip only). Rows that predate this were migrated out in
// `_migrate-execute-cripple-keyword.js`; a row left behind would stack with
// this and deal ×4.
//
// Judged on the TARGET SNAPSHOT, taken before this hit lands, so an attack that
// pushes a creature INTO Crisis does not retroactively earn Execute — matching
// the riders this replaces. Emitted as ordinary damage ops so they fold, and
// are itemized on the card, exactly like a reaction's.
// Crisis is read from the target entry's condition list when it has one — but
// the ATTACK path's entries arrive without it (only the Skill path's snapshots
// carry `conditions`), so fall back to the live actor's own effects. Measured:
// an NPC attack saw `conditions: []` against a target the snapshot reported as
// Crisis, which silently made every Execute inert on exactly the actions most
// likely to carry one. Sync resolve — this runs inside the per-target loop and
// on the pre-roll preview path, where there is no live actor fetched yet.
function targetIsInCrisis(target) {
  const named = (n) => String(n ?? "").trim().toLowerCase() === "crisis";
  for (const c of target?.conditions ?? []) if (named(c)) return true;
  if (Array.isArray(target?.conditions) && target.conditions.length) return false;
  try {
    const resolve = foundry?.utils?.fromUuidSync ?? globalThis.fromUuidSync;
    const doc = resolve?.(target?.actorUuid ?? target?.tokenUuid ?? "");
    const actor = doc?.actor ?? doc ?? null;
    for (const eff of actor?.effects ?? []) {
      if (!eff?.disabled && named(eff?.name ?? eff?.label)) return true;
    }
  } catch (_e) { /* unresolvable target — treat as not in Crisis */ }
  return false;
}

// Fatal Precision (Hunter): flags.<ns>.attackKeywordsVsCrisis on any item the attacker holds ("pierce").
function attackerPiercesCrisis(actor) {
  try {
    for (const i of actor?.items ?? []) {
      if (/\bpierce\b/i.test(String(i?.flags?.["fabula-ultima-companion"]?.attackKeywordsVsCrisis ?? ""))) return true;
    }
  } catch (_e) { /* no items */ }
  return false;
}

export function crisisKeywordOps(keywords, inCrisis) {
  const list = Array.isArray(keywords) ? keywords : [];
  const ops = [];
  if (list.includes("execute") && inCrisis) ops.push({ op: "multiply", amount: 2, source: "Execute" });
  if (list.includes("cripple") && !inCrisis) ops.push({ op: "multiply", amount: 2, source: "Cripple" });
  return ops;
}

// Mana Burn keyword (journal NI69hHt2XDbzuxGV: "does damage to MP instead of
// HP"). Keeps the element, so affinity still applies — user ruling 2026-11-26
// (a Dark Mana Burn hit is resisted / doubled / absorbed like any Dark hit).
// Accepts "mana burn" / "mana_burn" / "manaburn".
export function resourceForKeywords(keywords) {
  const list = Array.isArray(keywords) ? keywords : [];
  return list.some((k) => /^mana[\s_]?burn$/i.test(String(k).trim())) ? "mp" : "hp";
}

function describePrimary({ view, ar, weapon, liveAttacker, resolver, grant = null, chainVars = null }) {
  const kind = view?.kind ?? ar?.kind ?? "Skill";
  const props = liveAttacker?.system?.props ?? null;
  // Inherent keywords + any the ATTACKER's AEs grant to all its damage
  // (outgoing_action_keywords — Phantom Strength's ignore_affinity).
  const _aeKw = aeOutgoingActionKeywords(liveAttacker);
  const _inherentKw = parseActionKeywords(view);
  const keywords = _aeKw.length ? [...new Set([..._inherentKw, ..._aeKw])] : _inherentKw;

  if (kind === "Attack") {
    // An Attack's `view.source` is null (buildActionViewFromAr), so inherent
    // action keywords are declared on the WEAPON's own `action_keywords` prop and
    // surfaced on the weapon snapshot. Fold them into the keyword set so a
    // weapon-borne keyword like Pierce is read at the PRIMARY stage — where
    // pierceMiss (50%-on-miss) and the RS→NE downgrade are decided — exactly like
    // a skill's inherent keyword. (Benign works as a reaction keyword because it's
    // a hit-time cap; Pierce cannot, so it MUST be inherent here.)
    // + the attacker's `weapon_keywords_<category>` flag: keywords every attack with a
    // weapon of that category gains (Valkyrie's Descent 2-Piece "All your spear attacks
    // gain Pierce", 2026-12-07 — an AE writing flags.<ns>.weapon_keywords_spear = "pierce").
    const _famKw = (() => {
      const fam = String(weapon?.weaponType ?? "").trim().toLowerCase();
      return fam ? String(liveAttacker?.flags?.["fabula-ultima-companion"]?.[`weapon_keywords_${fam}`] ?? "") : "";
    })();
    // + a free-action grant's own keywords (free_action_keywords: Executioner's Gallow's Execute).
    const weaponKeywords = [String(weapon?.actionKeywords ?? ""), _famKw, String(grant?.actionKeywords ?? "")].join(",")
      .split(/[,\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const attackKeywords = weaponKeywords.length
      ? [...new Set([...keywords, ...weaponKeywords])]
      : keywords;
    const native = weapon?.damageType ?? "Physical";
    const overridden = resolveDamageElementOverride({ actor: liveAttacker, scope: "attack", native });
    // Free-action grant element override (Ripples: the free attack's damage becomes
    // the ally's element). Wins over the actor-scoped override + native — a
    // grant-scoped, one-shot retype threaded via ctx.grant. Empty = untouched.
    const grantElement = String(grant?.elementOverride ?? "").trim().toLowerCase();
    const element = grantElement || String(overridden ?? native ?? "Physical").toLowerCase();
    const rangeKind = /melee/i.test(weapon?.range ?? "") ? "melee"
      : /rang/i.test(weapon?.range ?? "") ? "ranged" : null;
    const weaponKey = String(weapon?.weaponType ?? "").toLowerCase() || null;
    const outgoingParts = resolveOutgoingDamageParts({
      actor: liveAttacker, props, kind: rangeKind, elementType: element, weaponKey,
    });
    // Free-action grant damage (High Speed +SL etc.) folds into the base, like
    // COMPUTE Attack (`damageBonus += grantDb`). The grant's tooltip line comes
    // via buildDamageBonusParts(attackGrant) in baseParts.
    const grantDb = Number(grant?.damageBonus ?? 0) || 0;
    return {
      // Mana Burn (weapon keyword, e.g. Shadow Grimoire): the hit is a normal
      // elemental hit in every respect (DR, crit, efficiency, affinity) whose
      // RESOURCE is MP. Not `isMpDamage` — that is the element-less "mp" damage
      // type, which skips the incoming layer. See resourceForKeywords.
      mode: "damage", element, resource: resourceForKeywords(attackKeywords), isMpDamage: false,
      damageBonus: (Number(weapon?.damageBonus ?? 0) || 0) + grantDb,
      // The grant's part of damageBonus on its own: a volley Chain shares it
      // across its shots like the outgoing parts (applyVolleyToPrimary).
      grantDamageBonus: grantDb,
      outgoingParts, outgoingTotal: outgoingParts.reduce((s, p) => s + p.amount, 0),
      // Damage % (damage_outgoing_percentage_*), added together; folded into atkDmgMult.
      outgoingPct: resolveOutgoingPct({ actor: liveAttacker, props, kind: rangeKind, elementType: element }),
      // overriddenElement drives the HEADLINE damage element (projectProfileToActionResult's
      // ladder reads it before nativeElement) — so a grant element override (Ripples: the
      // free attack "becomes the ally's element") must surface here too, else the per-target
      // damage retypes correctly but the card/ar.damageType still shows the weapon's native.
      rangeKind, weaponKey, nativeElement: native, overriddenElement: grantElement || overridden,
      // Pierce is a property of the action (a `pierce` action keyword — inherent on
      // the weapon or, for a spell like Iceberg, on the skill), not of being an
      // Attack. `weapon?.hasPierce` stays for the NPC pseudo-weapon path.
      pierce: !!weapon?.hasPierce || attackKeywords.includes("pierce"),
      keywords: attackKeywords,
      // Ally whip: an attack with this weapon hits an ally automatically (buildPerTarget).
      autoHitAllies: weapon?.autoHitAllies === true,
    };
  }

  // Skill / Spell — read damage descriptor from the TARGET-built `ar`.
  // A `VAR_<NAME>` damage type (e.g. Elemental Shard's "VAR_ELEMENT") resolves
  // to the element the player chose in a pre_activate prompt_element, stashed on
  // ctx.chainVars — so the MAIN damage block (not just an effect chip) shows the
  // chosen element + affinity. Falls back to the literal if no pick was made.
  let nativeDt = String(ar?.damageType ?? "").toLowerCase();
  if (nativeDt.startsWith("var_")) {
    const k = nativeDt.slice(4);
    const picked = chainVars?.[k];
    nativeDt = String(picked ?? "").toLowerCase() || nativeDt;
  }
  // Collapse "no-damage" placeholders ("", "-", "none", "healing", "hp", …) to ""
  // so a restore / status skill is never mis-read as a 0-damage hit. Real elements
  // and "mp" (MP-damage) pass through. Single guard for the type_damage footgun.
  nativeDt = normalizeDamageType(nativeDt);
  const damageBonus = evaluateFormula(ar?.damageBonus, resolver, 0);
  if (!nativeDt) {
    // No damage element → not a damage action; restore/status is built downstream
    // (buildHealPerTarget for a grant; effect chips otherwise). Skip the element
    // override too, so an active spell-element buff can't turn a restore into damage.
    return { mode: "none", element: null, resource: "hp", isMpDamage: false,
      damageBonus, outgoingParts: [], outgoingTotal: 0 };
  }
  const isMpDamage = nativeDt === "mp";
  const isSpell = String(ar?.skillType ?? "").toLowerCase() === "spell";
  const element = isMpDamage
    ? nativeDt
    : ar?.elementLocked ? nativeDt   // Rondo of Nightmare: "its type cannot change"
    : String(resolveDamageElementOverride({ actor: liveAttacker, scope: "spell", native: nativeDt }) ?? nativeDt).toLowerCase();
  const isElemental = !!element && !NON_ELEMENTAL_DT.has(element) && !isMpDamage;
  const hasDamage = isMpDamage || isElemental;

  if (!hasDamage) {
    return { mode: "none", element: null, resource: "hp", isMpDamage: false,
      damageBonus, outgoingParts: [], outgoingTotal: 0 };
  }
  // Item-use actions get the `item` damage family so the actor's
  // `extra_damage_mod_item` modifier (Secret Formula's passive AE) applies to
  // created items (e.g. Elemental Shard) but NOT to normal attacks/spells.
  const isItem = String(ar?.kind ?? "").toLowerCase() === "item";
  const dmgKind = isItem ? "item" : (isSpell ? "spell" : null);
  // Spell = Arcane weapon type by default. Routes spells through the SAME weaponKey
  // machinery as a weapon strike: the caster's `extra_damage_mod_arcane` adds here
  // (offensive), and buildPerTarget's efficiency block reduces by the target's arcane
  // weapon efficiency (defensive). MP damage and non-spell skills carry no weapon type.
  // rangeKind stays null: "Arcane" is the weapon TYPE, not a range — a spell is neither
  // melee nor ranged, so range-keyed incoming DR (resolveIncomingReduction) won't apply.
  // A skill that declares a weapon family (action_weapon_category, stamped on the
  // ar as actionWeaponCategory: Kalina's dives = Spear) uses it the same way, and
  // it wins over a spell's default Arcane.
  const declaredFamily = String(ar?.actionWeaponCategory ?? "").trim().toLowerCase() || null;
  const weaponKey = isMpDamage ? null : (declaredFamily ?? (isSpell ? "arcane" : null));
  // Lifted flat-damage (menu-picked invocation): the amount in damageBonus is the
  // EXACT value (RAW flat + level scaling), so it must NOT pick up the caster's
  // extra_damage_mod_* outgoing bonuses — those would inflate a "20 damage" invocation.
  // Target affinity (VU/RS/IM) still applies downstream; only the outgoing add is skipped.
  const outgoingParts = (isMpDamage || ar?._damageViaProfile) ? [] : resolveOutgoingDamageParts({
    actor: liveAttacker, props, kind: dmgKind, elementType: element, weaponKey,
  });
  return {
    mode: "damage", element, resource: isMpDamage ? "mp" : resourceForKeywords(keywords), isMpDamage,
    damageBonus,
    outgoingParts, outgoingTotal: outgoingParts.reduce((s, p) => s + p.amount, 0),
    // Damage % — same skip rule as the flat outgoing parts (MP damage / lifted flat damage).
    outgoingPct: (isMpDamage || ar?._damageViaProfile) ? 0
      : resolveOutgoingPct({ actor: liveAttacker, props, kind: dmgKind, elementType: element }),
    rangeKind: null, weaponKey,
    pierce: keywords.includes("pierce"),
    keywords,
  };
}

// ── Check stage ──────────────────────────────────────────────────────────────
// Resolves the accuracy/check block from dice inputs (null dice = pre-roll). The
// mode comes from the data (`view.check_mode` + kind), never a hard kind switch.
function computeCheck({ view, ar, attacker, weapon, primary, liveAttacker, dice, ctx, targets = null }) {
  const kind = view?.kind ?? ar?.kind ?? "Skill";
  const props = liveAttacker?.system?.props ?? null;
  const fumbleThr = Math.max(1, attacker?.fumbleThreshold ?? 1);

  // Mode + attribute pair + base bonus + accuracy family differ by where the
  // data lives; resolve them, then the dice math is identical for all modes.
  let mode, A1, A2, required = true, baseBonus = 0, accKind = null, dl = null, thresholds = null;
  const bonusParts = [];

  if (kind === "Attack") {
    mode = "vs_defense";
    A1 = weapon?.A1 ?? "DEX"; A2 = weapon?.A2 ?? "INS";
    baseBonus = Number(weapon?.checkBonus ?? 0) || 0;
    if (baseBonus !== 0) bonusParts.push({ source: weapon?.name || "Weapon", amount: baseBonus });
    accKind = primary.rangeKind;   // melee | ranged | null
  } else if (kind === "Hinder") {
    mode = "threshold";
    const cfg = ctx?.hinderCheckConfig ?? {};
    A1 = cfg.A1 ?? "DEX"; A2 = cfg.A2 ?? "INS";
    dl = Math.max(1, Number(cfg.dl) || 10);
  } else if (kind === "Study") {
    mode = "open";
    A1 = "INS"; A2 = "INS";
  } else {
    // Skill / Spell. check_mode "none" => auto-hit (no roll).
    required = String(view?.check_mode ?? (ar?.isCheck ? "opposed" : "none")) !== "none" && (ar?.isCheck ?? false);
    mode = required ? (String(ar?.skillType).toLowerCase() === "spell" ? "vs_defense" : "vs_defense") : "open";
    A1 = ar?.rolledA1 || "INS"; A2 = ar?.rolledA2 || "INS";
    baseBonus = ar?.checkBonus | 0;
    if (baseBonus !== 0) bonusParts.push({ source: ar?.skillName || "Skill", amount: baseBonus });
    accKind = (String(ar?.skillType).toLowerCase() === "spell" || ar?.magicCheck) ? "magic" : null;
    // Extra flat parts the action's own rules add (Tamer Negotiation: the creature's question, In tune +2 / Clash −2).
    for (const p of Array.isArray(ar?.extraCheckParts) ? ar.extraCheckParts : []) {
      const n = Number(p?.amount) || 0;
      if (n !== 0) { bonusParts.push({ source: String(p.source ?? "Bonus"), amount: n }); baseBonus += n; }
    }
  }

  const dA = attacker?.attributes?.[A1] ?? 8;
  const dB = attacker?.attributes?.[A2] ?? 8;

  // Free-action grant (Attack/Hinder/Objective read it; peeked here non-destructively —
  // the caller / COMPUTE owns the real consume). Adds check bonus.
  const grant = ctx?.grant ?? null;
  let grantHrAsZero = false;
  if (grant && (kind === "Attack" || kind === "Hinder" || ar?.kind === "Objective")) {
    const gcb = Number(grant.checkBonus) || 0;
    grantHrAsZero = grant.hrAsZero === true;
    if (gcb !== 0) bonusParts.push({ source: grant.sourceLabel || "Free Action", amount: gcb });
    baseBonus += gcb;
  }

  // Actor-status accuracy family (RWM etc.) — Attack + Skill/Spell. Hinder/Study
  // don't fold these today (parity).
  // A plain Check that the rules do not call an Accuracy Check (Tamer Negotiation, Dark Fantasy Atlas p.66) takes no
  // accuracy bonuses at all: ar.noAccuracyParts.
  if (!ar?.noAccuracyParts && (kind === "Attack" || kind === "Skill" || kind === "Spell" || (kind !== "Hinder" && kind !== "Study" && required))) {
    if (kind === "Attack" || accKind != null || required) {
      const accWeaponKey = kind === "Attack" ? (String(weapon?.weaponType ?? "").toLowerCase() || null) : null;
      // A ritual's Magic Check (ar.magicCheck) is not an attack: Check (All) + Check (Magic) + attribute dice, no Accuracy.
      const accParts = resolveAccuracyParts({ actor: liveAttacker, props, kind: accKind, attrs: [A1, A2], weaponKey: accWeaponKey, magicCheckOnly: ar?.magicCheck === true });
      for (const p of accParts) { baseBonus += p.amount; bonusParts.push(p); }
    }
  }

  // Invoke Bond — a flat accuracy bonus the player spent an Invoke Point on, stored
  // on the actionResult (`ar.invokeCheckBonus`). Fold it into the computed total the
  // same way the free-action grant above does, so EVERY recompute re-applies it by
  // construction: the CONFIRM reaction reconciliation (which rebuilds the total from
  // dice + bonusParts and IGNORES `roll.checkBonus`) would otherwise drop it, making
  // an invoked Bond "update the number but not the result". 0 at COMPUTE (no invoke
  // yet) and on the Attack path where `ar` is null.
  const invokeBonus = Number(ar?.invokeCheckBonus) || 0;
  if (invokeBonus !== 0) { bonusParts.push({ source: "Invoke: Bond", amount: invokeBonus }); baseBonus += invokeBonus; }

  const check = {
    required, mode, attrs: { A1, A2, dA, dB }, bonusParts,
    rA: null, rB: null, hr: null, total: null, isCrit: false, isFumble: false,
    thresholds, dl, blocked: false, blockedBy: null,
    grantHrAsZero,
  };

  // `Trick` (Keyword Repository 1v5xrozP0fHlnjQj) — reverse the success condition
  // for this action. Stamped on the CHECK (not passed to decideHit) so it reaches
  // every hit decision, including the recompute mirrors, via the roll they already
  // hold. Set before the early returns so a pre-roll card reads it too.
  try {
    check.invertHit = attackerHitRuleInverted(liveAttacker, weapon?.uuid ?? null);
  } catch (e) {
    warn("computeCheck: attackerHitRuleInverted threw", e);
    check.invertHit = false;
  }

  // `Fickle` — CONCEAL this action's accuracy. The dice read "?", the total reads
  // as the range it could have been, and each target row shows a chance to hit
  // instead of HIT/MISS. Display-only: nothing here touches the verdict.
  //
  // Stamped on the CHECK for the same reason `invertHit` above is — every
  // recompute mirror (reaction accuracy/defense overrides, the invoke reroll, the
  // card-mutation DOM patchers) reads the action's roll, so a flag carried there
  // survives a reaction rewriting the card by construction. A flag passed as an
  // argument would have to be remembered at each of those sites, and forgetting
  // one un-hides the roll mid-action — exactly the failure Fickle exists to
  // prevent.
  check.fickle = collectActionKeywords({ view, weapon, kind, primary }).includes("fickle");
  if (check.fickle) {
    check.fickleDist = buildCheckDistribution({
      dA, dB, props, fumbleThreshold: fumbleThr, checkBonus: baseBonus,
    });
    check.fickleRange = { min: check.fickleDist.min, max: check.fickleDist.max };
  }

  if (!required && kind !== "Hinder" && kind !== "Study") {
    // Auto-hit skill — no roll. Leave dice null.
    return check;
  }
  if (dice == null) {
    // Pre-roll: dice not yet known. Caller renders ranges from attrs + bonus.
    return check;
  }

  // Single check derivation (prop-aware crit + fumble_threshold) — same rule as
  // every other check site. The former open-check special-case (hardcoded
  // rA>=6 for Hinder/Study) is gone; deriveCheck honors crit-modifier props for
  // all kinds.
  // Power Chord (Chanter Heroic, 2026-12-14): "your Accuracy Checks trigger a critical success when both dice show the
  // same number" while the bearer has the verse's AE (flag doublesCritAccuracy). Accuracy = a weapon attack's check
  // (melee / ranged), not a Magic Check.
  const powerChord = (accKind === "melee" || accKind === "ranged")
    && (liveAttacker?.effects?.contents ?? []).some((e) => !e.disabled && e.flags?.["fabula-ultima-companion"]?.doublesCritAccuracy === true);
  const anyDoubles = ar?.roll?.anyDoubles === true || powerChord || arcaneMarkApplies({ caster: liveAttacker, offensiveSpell: accKind === "magic", targets: targets ?? ar?.targets });
  const d = deriveCheck({ rA: dice.rA ?? 0, rB: dice.rB ?? 0, props, fumbleThreshold: fumbleThr, checkBonus: baseBonus, anyDoubles });
  if (anyDoubles) check.anyDoubles = true;
  Object.assign(check, { rA: d.rA, rB: d.rB, hr: d.hr, total: d.total, isCrit: d.isCrit, isFumble: d.isFumble, checkBonus: baseBonus });

  if (kind === "Hinder") {
    check.outcomeSuccess = isCrit ? true : isFumble ? false : (total >= dl);
  } else if (kind === "Study") {
    // Graded ladder → encyclopedia tiers.
    let name = "None", threshold = 0;
    if (total >= 13) { name = "Details"; threshold = 13; }
    else if (total >= 8) { name = "Stats"; threshold = 8; }
    else if (total >= 7) { name = "Identity"; threshold = 7; }
    check.thresholds = { name, threshold, fumbled: isFumble };
  }
  return check;
}

// ── Per-target hit determination (shared) ────────────────────────────────────
// Pure. Given a target's defense stat and the (optional) check context, returns
// the hit / pierceMiss flags plus the `outcome` object: auto-hit when no roll,
// crit/fumble overrides, Attack pierce-on-miss. Extracted from the per-target
// builder so the hit rule lives in one place and every effect kind shares it.
// `hitOverride` (true/false/null) — a MANUAL GM verdict for this target, set on
// the open action card (gm-card-override.js). It is applied HERE, inside the
// shared decision, rather than by patching rows afterwards, because the caller
// derives damage from `hit` in the same pass: a miss→hit flip applied after the
// fact leaves damage stuck at 0 (the same failure mode the accuracyOverride
// fold-in above exists to avoid). A crit still reports as a crit only when the
// dice actually crit AND the target ends up hit. `pierceMiss` is evaluated
// against the FINAL verdict, so a GM-forced miss on a pierce action still deals
// its half damage — the GM overruled the hit, not the keyword.
function resolveTargetOutcome({ check, kind, primary, defStat, rolled, isPreRoll, hitOverride = null }) {
  // Fickle: the odds this row shows INSTEAD of its verdict, derived here in the
  // shared hit decision so it can never disagree with the `hit` beside it about
  // which total and which defence were compared. Null when the action is not
  // Fickle, when no Check was rolled, or when the roll CRIT (which reveals).
  const _hitChance = (check.fickle && rolled)
    ? checkHitChance(check, check.total, defStat)
    : null;
  let hit = !rolled;            // auto-hit when no roll required
  let pierceMiss = false;
  if (rolled) {
    // Shared hit rule: crit hits, fumble misses, else total ≥ defense (`check`
    // is the roll here, so the auto-hit branch never engages inside `if rolled`).
    hit = decideHit(check, check.total, defStat);
  }
  // GM override wins over BOTH the derived verdict and the auto-hit default —
  // it is the table's final word, so it also applies to checkless actions.
  const gmForced = hitOverride === true || hitOverride === false;
  if (gmForced) hit = hitOverride;
  if (rolled && !hit && primary.pierce) pierceMiss = true;
  const outcome = {
    // A GM-forced verdict reports as a real hit/miss, never as "auto" — the
    // table decided it, so the card should not present it as a rules default.
    kind: isPreRoll ? "pending" : ((!rolled && !gmForced) ? "auto" : (hit ? "hit" : "miss")),
    // Read `hit` directly: it already carries the auto-hit default for a
    // checkless action AND any GM override, so the old `rolled ? hit : true`
    // (which hard-coded the auto-hit) would have discarded a forced miss.
    hit: isPreRoll ? null : hit,
    crit: !!check.isCrit && hit, pierceMiss,
    margin: rolled ? (check.total - defStat) : null,
    gmForced,
    tier: null, source: null,
    // checkHitChance returns null for a revealed Critical, so the key is simply
    // absent there and the row falls through to its normal HIT/damage verb.
    ...(_hitChance == null ? {} : { hitChance: _hitChance }),
  };
  return { hit, pierceMiss, outcome };
}

// ── Per-target outcome + primary EffectPreview ───────────────────────────────
// The divisor for a Massive action: REAL target slots only. A phantasm that an Illusory
// Shield (shield_redirect) added carries `shieldedVia`; it cannot opt in to a Massive
// attack, so it is no share slot. It soaks the defended creature's share instead
// (applyShieldSplit) and never dilutes anyone else's.
export function massiveSlotCount(targets) {
  const list = Array.isArray(targets) ? targets : [];
  return Math.max(1, list.filter((t) => !t?.shieldedVia).length);
}

async function buildPerTarget({ view, ar, attacker, primary, check, targets, liveAttacker, ctx, studiedGate, opsMap, weapon, gmHitOverrides = null, gmDamage = null, defenseOverrides = null }) {
  const kind = view?.kind ?? ar?.kind ?? "Skill";
  const out = [];
  // Pre-roll = a Check is required but dice aren't known yet (ranges, not finals).
  const isPreRoll = check.required && (check.total == null);
  const maxHR = Math.max(Number(check.attrs?.dA) || 0, Number(check.attrs?.dB) || 0);
  const foldOps = (d, ops) => {
    if (!ops?.length) return d;
    let v = d;
    for (const { op, amount, finalFormula } of effectiveDamageOps(ops)) { if (!finalFormula) v = applyDamageOp(v, op, amount); }
    return v;
  };

  // Defense stat selector — DEF vs MDEF. An explicit per-item `defense_target_type`
  // wins (weapon Attack OR skill); else the kind default (Spell → MDEF, everything
  // else → DEF). `ar` is null on the Attack path, so read the weapon's own tag.
  const isSpell = String(ar?.skillType ?? "").toLowerCase() === "spell";
  const vsMDef = resolvesVsMagicDefense({
    defenseTargetType: ar?.defenseTargetType ?? weapon?.defenseTargetType,
    isSpell,
  });
  // Exploit keyword: "this action's Accuracy Check targets whichever is lower
  // between DEF or MDEF" — decided per target. `exploits` is assigned just below,
  // once the action's keyword set is known (pickDef is only CALLED after that).
  let exploits = false;
  // Greater Akromorphosis (shared/unarmed.js): DEF counts as the target's current INS die.
  const defOf = (e) => {
    if (!weapon?.targetsInsight) return e.defense ?? 0;
    let a = null;
    try { a = globalThis.fromUuidSync?.(e.tokenUuid ?? "")?.actor ?? globalThis.fromUuidSync?.(e.actorUuid ?? "") ?? null; } catch (_) { a = null; }
    const ins = a ? Number(attrDieSize(a, "INS")) : 0;
    return ins > 0 ? ins : (e.defense ?? 0);
  };
  // Per-target DEF/MDEF (ar.defenseByTarget { tokenUuid: "def"|"mdef" }, a pre_activate pick: Spirit Shot's
  // beads aimed at HP go vs Defense, at MP vs Magic Defense). Unset = the action's one selector.
  const defByTarget = (ar?.defenseByTarget && typeof ar.defenseByTarget === "object") ? ar.defenseByTarget : null;
  const pickDef = (e) => exploits
    ? Math.min(defOf(e), e.magicDefense ?? 0)
    : (defByTarget?.[e.tokenUuid] === "mdef" ? (e.magicDefense ?? 0)
      : defByTarget?.[e.tokenUuid] === "def" ? defOf(e)
      : (vsMDef ? (e.magicDefense ?? 0) : defOf(e)));

  // Inherent action keywords for THIS action (item prop + weapon prop + the
  // primary's own set) — action-level, so resolved once; Execute / Cripple then
  // apply per target inside the loop.
  const actionKeywordSet = collectActionKeywords({ view, weapon, kind, primary });
  exploits = actionKeywordSet.includes("exploit");
  // Massive (massive-keyword.js): the action's own damage is divided equally among
  // every target on it (rounded down) — a joiner added mid-card re-derives every
  // row through here, so the share follows the live target count.
  const isMassive = actionKeywordSet.includes(MASSIVE_KEYWORD);
  // Real slots only: a shield's phantasm (`shieldedVia`) cannot opt in to a Massive action.
  const massiveCount = isMassive ? massiveSlotCount(targets) : 1;

  const rolled = check.required && check.total != null;
  const effectiveHr = check.grantHrAsZero || modeForcesHrZero(ctx) || skillIgnoresHr(view)
    ? 0
    : (check.isFumble ? 0 : (check.hr ?? 0));

  // Attacker-side outgoing-damage multiplier, scoped by action kind via a flag
  // FAMILY (data-driven — NO literal kind check): the universal
  // `damage_dealt_mult_all` × the per-kind `damage_dealt_mult_<kind>` (e.g.
  // _attack / _spell / _skill). Each defaults to 1 and is seeded in
  // seedAeAccumulators so MULTIPLY-mode AEs compose (and don't NaN over undefined).
  // First user: the Bane status writes `damage_dealt_mult_attack ×0.5` → halves
  // ONLY the bearer's Attack damage (the scope lives in the flag NAME, not here).
  // A future "scale spell / skill / all damage" status is data-only — write the
  // matching flag, no engine change. Attributed to the setting AE in the breakdown.
  const _fns = liveAttacker?.flags?.["fabula-ultima-companion"] ?? {};
  const _dealtKey = `damage_dealt_mult_${String(kind).toLowerCase()}`;
  // A carrier attack's own "deals ×M damage" (carrier-attack.js, Sonic Blow ×2):
  // on a Volley Chain the attack's damage is shared over its shots, so each
  // shot's HR + weapon bonus is ×M/N (the shared flats are ×M in volleyPrimary).
  const _carrier = kind === "Attack" ? carrierDamageMults(weapon, primary.volley) : { shotMult: 1 };
  // Damage % (shared/stat-rules.js rule 2): the attacker's damage_outgoing_percentage_*
  // family, already summed by the primary builder — ×(1 + pct/100), never below 0.
  const _outPct = Number(primary.outgoingPct) || 0;
  const _outPctMult = Math.max(0, 1 + _outPct / 100);
  const atkDmgMult = (Number(_fns.damage_dealt_mult_all) || 1) * (Number(_fns[_dealtKey]) || 1) * _carrier.shotMult * _outPctMult;
  const atkMultSource = () => {
    if (_carrier.shotMult !== 1) return `${weapon?.name ?? "Attack"} ×${weapon?.damageMult}${primary.volley ? ` ÷ ${primary.volley.shots} shots` : ""}`;
    if (_outPct !== 0 && (Number(_fns.damage_dealt_mult_all) || 1) === 1 && (Number(_fns[_dealtKey]) || 1) === 1) {
      return `Damage ${_outPct > 0 ? "+" : ""}${_outPct}%`;
    }
    const aes = liveAttacker?.appliedEffects ?? liveAttacker?.effects?.contents ?? [];
    for (const ae of aes) {
      if (ae?.disabled) continue;
      if ((ae.changes ?? []).some((c) =>
        c.key === `flags.fabula-ultima-companion.${_dealtKey}` ||
        c.key === "flags.fabula-ultima-companion.damage_dealt_mult_all")) return ae.name;
    }
    return "Damage dealt";
  };

  // Volley Chain (chain-strikes.js volleyShotContext): this shot's share of the
  // attacker's flat bonuses, counted once for the action (applyVolleyToPrimary).
  // Null on every other action, which keeps the arithmetic below unchanged.
  const volley = primary.volley ?? null;
  const flatBase = volley ? volley.ownBonus : (primary.damageBonus + primary.outgoingTotal);

  for (const e of targets) {
    // An accepted adjust_defense for THIS slot (Verónica +2, Terror Gaze's "a
    // Frightened creature's M.DEF is 0") replaces the defence BEFORE hit and damage
    // are derived. Applying it after the fact (recomputeActionProfile's re-apply
    // loop) could only ever zero a hit: a miss→hit flip kept the 0 damage the miss
    // was built with — the same bug the accuracyOverride fold fixed.
    const defOv = Array.isArray(defenseOverrides)
      ? defenseOverrides.find((o) => (o.tokenUuid && o.tokenUuid === e.tokenUuid) || (o.actorUuid && o.actorUuid === e.actorUuid))
      : null;
    const defStat = (defOv && Number.isFinite(Number(defOv.to)))
      ? Number(defOv.to)
      : pickDef(e) + (isMassive ? massiveDefenseBonus(e, targets) : 0);
    // Manual GM verdict for THIS slot, keyed by token (not actor) so two linked
    // tokens sharing one world actor stay independently editable.
    let hitOverride = (gmHitOverrides && e?.tokenUuid && e.tokenUuid in gmHitOverrides)
      ? gmHitOverrides[e.tokenUuid] : null;
    // Ally whip (Discipline): "attacks with this weapon against an ally hit automatically".
    // The GM's own verdict still wins (only fills an empty override).
    if (hitOverride == null && primary?.autoHitAllies && attacker?.disposition != null && e?.disposition != null
      && Number(e.disposition) === Number(attacker.disposition) && e?.tokenUuid !== attacker?.tokenUuid) hitOverride = true;
    // Double or Nothing (Ace of Cards, declared before the roll): any success that isn't a critical success is a failure.
    if (hitOverride == null && ctx?.doubleOrNothing && !check.isCrit && !isPreRoll) hitOverride = false;
    // Crisis-only attack keyword (Fatal Precision, Hunter): an item on the attacker flagged
    // attackKeywordsVsCrisis "pierce" gives its Attacks Pierce against a target in Crisis, decided per target.
    const _primaryT = (kind === "Attack" && !primary.pierce && attackerPiercesCrisis(liveAttacker) && targetIsInCrisis(e))
      ? { ...primary, pierce: true } : primary;
    const { hit, pierceMiss, outcome } = resolveTargetOutcome({ check, kind, primary: _primaryT, defStat, rolled, isPreRoll, hitOverride });

    const effects = [];
    let damageVal = 0, rawDamage = 0, affinityCode = "NE", damageRange = null;
    const damageModParts = [];
    // In-flight reaction damage ops attributed to their carrier, so the card
    // breakdown can itemize them (e.g. Bite's grappled +50%) rather than hiding
    // the delta inside the per-target total.
    const reactionParts = [];
    // Reaction element override + applied action-keywords + the numeric-op
    // breakdown — surfaced onto the flat row (parity with the retired
    // recomputePerTargetDamages overlay) so the card / RESOLVE read them.
    let reactionElement = null, reactionKeywords = null, reactionBreakdown = null;
    // Per-subject reaction ops, keyed by tokenUuid first (unique per token) then
    // actorUuid (back-compat / single-token actors). The tokenUuid key
    // disambiguates two LINKED tokens that share one world actor — both would
    // collide on actorUuid. computeSenderDamageBonuses emits both keys.
    const reactionOps = opsMap?.get?.(e.tokenUuid) ?? opsMap?.get?.(e.actorUuid) ?? [];
    // Inherent Execute / Cripple fold in as ordinary ops, AFTER the reaction
    // ops — so the ×2 multiplies the post-bonus figure, which is where the
    // per-skill riders this replaces sat.
    const keywordOps = crisisKeywordOps(actionKeywordSet, targetIsInCrisis(e));
    const targetOpsAll = keywordOps.length ? [...reactionOps, ...keywordOps] : reactionOps;
    // Volley: a flat add/subtract reaction op on this creature (a +6 per hit) is
    // counted once for it and shared over the shots aimed at it. Multiply ops,
    // element / keyword ops stay per shot; a final-stage (formula) bonus is sized per
    // shot and then shared (volleyFinalShare, in the final-stage fold below).
    const targetOpsShared = volley ? volleyShareOps(targetOpsAll, volley, e.tokenUuid) : targetOpsAll;
    // A free attack that "deals no damage" (Symbolism): the grant's own ×0, folded as any other op.
    const targetOps = kind === "Attack" && ctx?.grant?.noDamage ? [...targetOpsShared, { op: "multiply", amount: 0, source: ctx.grant.sourceLabel || "No damage" }] : targetOpsShared;
    // "Deal no damage" (isNullifyOp): every later bonus on this hit is skipped.
    const noDamage = targetOps.some(isNullifyOp);

    // Affinity helper (MP damage / status-only → NE). Forced-VU is ATTACK-only
    // in COMPUTE today; gate to kind==="Attack". Guard's "RS to all" is NO LONGER
    // special-cased here — the Guard AE overrides the affinity props directly
    // (see 2026-06-09-guard-affinity-rs migration), so `e.affinities` already
    // reflects it. Single source of truth = the actor's affinity data.
    // `withKeywords` false = the raw target affinity (the hit branch applies the
    // keyword pass itself, once, AFTER a reaction element override).
    const computeAffinity = (withKeywords = true) => {
      if (primary.isMpDamage) return "NE";
      // Status vulnerability (Wet, Oil, …) is part of the sheet affinity now: each
      // status AE grants VU and the affinity ladder folds it per core p.92.
      const aff = e.affinities?.[primary.element] ?? "NE";
      // NOTE: `pierce` does NOT touch affinity. Canon Pierce (Keyword
      // Repository) is ONLY "deals 50% damage if the Accuracy check is lower
      // than the target's defense" — the pierce-MISS rule, carried separately by
      // `primary.pierce` (see applyOutcomeOverrides). Until 2026-08-02 this line
      // also downgraded RS→NE, so every canon-Pierce action (Iceberg, Rail
      // Stream, Create Phantasm: Strike) silently ignored Resistance too — a buff
      // nobody authored. Resistance-bypass now belongs to `crush` alone.
      // Crush (RS/IM/AB → NE) → Expose (one rung down, NE → VU) → "ignores
      // Resistances" clamps (Iceberg). Same helper the effect ruleset uses, so
      // the previewed number and the dealt number cannot drift.
      return withKeywords ? applyKeywordAffinity(aff, scopeKeywords(primary.keywords, primary.element)) : aff;
    };

    if (primary.mode === "damage" && isPreRoll) {
      // Pre-roll: a pre-affinity damage RANGE over the HR span (1…maxHR, or
      // 0…0 when HR is forced to 0). Reaction ops (Hawkeye take-aim etc.) fold
      // into both ends so the preview anticipates them. Per-target reduction /
      // affinity are NOT applied to the pre-roll range (matches the legacy
      // pre-roll card's generic "potential damage" range).
      const ignoreHR = check.grantHrAsZero || modeForcesHrZero(ctx);
      const rawAt = (h) => {
        const d = foldOps(massiveShare(Math.floor((h + flatBase) * atkDmgMult) + (volley ? volley.flatShare : 0), massiveCount), targetOps);
        // Two-weapon damage % (house rule) — the preview shows the share each attack will deal.
        const twd = kind === "Attack" ? applyTwoWeaponDamagePct(Math.max(0, Math.floor(d)), ctx?.attackMode, getTwoWeaponDamagePct()) : d;
        return Math.max(0, Math.floor(twd));
      };
      const lo = ignoreHR ? 0 : (maxHR > 0 ? 1 : 0);
      const hi = ignoreHR ? 0 : maxHR;
      damageRange = { min: rawAt(lo), max: rawAt(hi), maxHR: hi, base: rawAt(0) };
      affinityCode = computeAffinity();
      effects.push({
        id: `primary-damage:${e.tokenUuid}`,
        type: "resource_delta", valence: "harmful", actionKind: kind, source: primary.weaponKey ?? (kind === "Attack" ? "weapon" : "spell"),
        targetRef: e.tokenUuid,
        element: primary.element, resource: primary.resource, damageClass: "primary",
        breakdown: [], preAffinity: null, affinity: affinityCode, range: damageRange,
      });
    } else if (primary.mode === "damage" && (hit || pierceMiss)) {
      // Manual GM damage composition (base / include-HR / bonus). Applied HERE,
      // at the single point where base damage is assembled, so the GM's figure
      // still runs the whole downstream pipeline — damage reduction, crit,
      // weapon efficiency, reaction ops and affinity. Setting the row's damage
      // afterwards would bypass all of that and make a resisted hit read the
      // same as an unresisted one. Null leaves the engine's arithmetic exactly
      // as it was.
      const _gmDmg = applyGmDamageInput(gmDamage, flatBase, effectiveHr);
      const preMult = _gmDmg.hr + _gmDmg.flat;
      const famBase = Math.floor(preMult * atkDmgMult);
      if (atkDmgMult !== 1 && famBase !== preMult) {
        damageModParts.push({ source: atkMultSource(), amount: famBase - preMult });
      }
      // Reaction-carried Damage % for THIS target (adjust_damage op "percent",
      // outgoing — Dullahan Armor): it joins the attacker's Damage % family, so
      // it ADDS to the sheet's % instead of compounding on top of it (rule 2).
      const pctOps = hit ? targetOps.filter((o) => o.op === "percent" && !o.finalFormula) : [];
      const pctExtra = pctOps.reduce((s, o) => s + (Number(o.amount) || 0), 0);
      let multBase = famBase;
      if (pctExtra) {
        const famMult = (atkDmgMult / _outPctMult) * Math.max(0, 1 + (_outPct + pctExtra) / 100);
        multBase = Math.floor(preMult * famMult);
        if (multBase !== famBase) {
          damageModParts.push({ source: `${[...new Set(pctOps.map((o) => o.source ?? "Reaction"))].join(", ")} ${pctExtra > 0 ? "+" : ""}${pctExtra}%`, amount: multBase - famBase });
        }
      }
      // Volley: the shared flat bonuses join AFTER the attacker multiplier (they
      // are already counted once), and before DR / crit / efficiency / affinity.
      const outBase = multBase + (volley ? volley.flatShare : 0);
      if (volley && volley.flatShare !== volley.flatTotal) {
        damageModParts.push({ source: volleyShareLabel(volley), amount: volley.flatShare - volley.flatTotal });
      }
      // Massive: this target's share of the action's damage, before its own
      // reduction / efficiency / affinity take their turn on it.
      const shareBase = massiveShare(outBase, massiveCount);
      if (shareBase !== outBase) damageModParts.push({ source: `Massive (÷${massiveCount})`, amount: shareBase - outBase });
      const outgoingPartCount = damageModParts.length;   // the parts after this are the target's own
      // Pierce on a miss deals 50 %; the attacker's `pierce_miss_pct` flag raises it
      // (Valkyrie Circlet "75% instead of 50%", 2026-12-07 — UPGRADE mode, highest wins).
      const _piercePct = Math.min(100, Math.max(50, Number(_fns.pierce_miss_pct) || 50));
      rawDamage = pierceMiss ? Math.ceil(shareBase * _piercePct / 100) : shareBase;

      // Target actor for the incoming layer (DR + weapon efficiency), fetched
      // once and reused (null for MP damage, which skips the incoming layer).
      const liveTarget = (!primary.isMpDamage) ? await fromUuid(e.actorUuid).catch(() => null) : null;

      // Every keyword riding THIS hit: inherent / AE-granted (primary.keywords)
      // plus reaction-granted (apply_action_keyword ops, folded on a hit only —
      // same gate as the op fold below). Known up front, so a reaction-granted
      // Crush skips DR + a reducing efficiency exactly like an inherent one.
      const hitKeywords = [
        ...(primary.keywords ?? []),
        ...(hit ? targetOps.filter((o) => o.op === "keyword").map((o) => o.keyword) : []),
      ];
      const crushHit = hasCrush(hitKeywords);
      const exposeHit = hasExpose(hitKeywords);

      if (!primary.isMpDamage) {
        // Crush skips damage reduction entirely ("bypasses damage reduction effects").
        // The defender's reaction-carried reduction % for THIS hit (adjust_damage op
        // "percent", incoming — Dullahan Armor) joins its damage-reduction % family
        // before the curve; the override re-apply below skips it (counted here).
        const _ovIn = ctx?.damageOverrides?.find?.((v) =>
          (v.tokenUuid && v.tokenUuid === e.tokenUuid) || (v.actorUuid && v.actorUuid === e.actorUuid));
        const pctIn = (Array.isArray(_ovIn?.ops) ? _ovIn.ops : [])
          .filter((o) => String(o?.op) === "percent")
          .reduce((s, o) => s - (Number(o.amount) || 0), 0);
        // A reaction-carried flat cut BEFORE affinities (adjust op "reduce", Spiritual Fortress) joins the flat
        // damage-reduction family here; the override re-applies below skip it (counted here).
        const reduceOps = (Array.isArray(_ovIn?.ops) ? _ovIn.ops : []).filter((o) => String(o?.op) === "reduce");
        const flatIn = reduceOps.reduce((s, o) => s + (Number(o.amount) || 0), 0);
        const red = crushHit
          ? { value: rawDamage, parts: [] }
          : resolveIncomingReduction({
              actor: liveTarget, elementType: primary.element, range: primary.rangeKind ?? null, raw: rawDamage,
              extraPct: pctIn, extraFlat: flatIn, extraFlatLabel: reduceOps[0]?.via ?? null,
            });
        rawDamage = red.value;
        damageModParts.push(...red.parts);
        if (check.isCrit) {
          const cd = applyCritDamage({ raw: rawDamage, actor: liveAttacker });
          rawDamage = cd.value;
          damageModParts.push(...cd.parts);
          // The attack's own critical multiplier (carrier-attack.js: Sonic Blow's
          // "a Critical Success hit deals 50% more"). Per hit, so every strike of a
          // Chain that crits gets it on its own damage.
          const cm = kind === "Attack" ? Number(weapon?.critDamageMult) : NaN;
          if (Number.isFinite(cm) && cm > 0 && cm !== 1) {
            const before = rawDamage;
            rawDamage = Math.floor(rawDamage * cm);
            damageModParts.push({ source: `${weapon?.name ?? "Attack"}: Critical ×${cm}`, amount: rawDamage - before });
          }
          // Double or Nothing (Ace of Cards): a critical success doubles the damage. Last step on the hit itself.
          if (ctx?.doubleOrNothing) {
            const before = rawDamage;
            rawDamage = rawDamage * 2;
            damageModParts.push({ source: "Double or Nothing ×2", amount: rawDamage - before });
          }
        }
      }

      // Weapon efficiency — the target's per-weapon-type incoming multiplier (the
      // INCOMING twin of element affinity). Applied BEFORE the reaction ops +
      // affinity so the fold order matches the post-decision recompute (which
      // folds reaction ops over the stored rawDamage that already includes
      // efficiency): DR → crit → efficiency → reaction ops → affinity. Applies to
      // any weapon-typed action — weapon attacks AND spells (weaponKey "arcane" by
      // default); null only for non-spell skills / MP damage, which skip it.
      // Shares the readWeaponEfficiency resolver with the effect ruleset — one
      // source of truth for the weapon-affinity axis.
      if (primary.weaponKey && liveTarget) {
        const effPct = readWeaponEfficiency(liveTarget, primary.weaponKey);
        // Crush ignores an efficiency that would REDUCE; a >100% one still applies.
        if (effPct !== 100 && !(crushHit && effPct < 100)) {
          const before = rawDamage;
          rawDamage = Math.ceil(rawDamage * (effPct / 100));
          if (rawDamage !== before) damageModParts.push({ source: `${primary.weaponKey} efficiency ${effPct}%`, amount: rawDamage - before });
        }
      }

      // Fold accepted-reaction ops (numeric add/multiply + element override +
      // action-keyword tags) on a hit only, as the LAST step before affinity.
      // This is the SINGLE op-folding path — shared by COMPUTE (auto-fired on/
      // force reactions) AND the post-decision recompute (was the separate
      // skill-effects.recomputePerTargetDamages overlay). Numeric ops capture
      // their integer contribution + source for the card breakdown; the element
      // op overrides the affinity element below; pierce downgrades RS→NE.
      if (hit && targetOps.length) {
        // "percent" ops already joined the Damage % family above (pctExtra).
        const numericOps = effectiveDamageOps(targetOps.filter((o) => o.op !== "keyword" && o.op !== "element" && o.op !== "percent" && !o.finalFormula));
        const kwSet = new Set(targetOps.filter((o) => o.op === "keyword").map((o) => o.keyword));
        const elementOp = [...targetOps].reverse().find((o) => o.op === "element" && o.element);
        const fromRaw = rawDamage;
        let d = rawDamage;
        for (const o of numericOps) {
          const next = applyDamageOp(d, o.op, o.amount);
          const delta = Math.floor(next) - Math.floor(d);
          if (delta !== 0) reactionParts.push({ source: o.source ?? "Reaction", amount: delta });
          d = next;
        }
        rawDamage = Math.max(0, Math.floor(d));
        // Rondo of Nightmare locks the element ("its type cannot change"): later retypes are skipped.
        if (elementOp && !ar?.elementLocked) reactionElement = elementOp.element;
        if (kwSet.size) reactionKeywords = [...kwSet];
        reactionBreakdown = {
          ops: numericOps, from: fromRaw, to: rawDamage, baseBonus: rawDamage - fromRaw,
          keywords: [...kwSet], ...(elementOp ? { element: elementOp.element, affinity: elementOp.affinity } : {}),
          ...(noDamage ? { noDamage: true } : {}),
        };
      }

      // Menacing (Chanter tone, 2026-12-14): "the first time each target suffers damage before the start of your
      // next turn, that damage becomes <key type>". The verse's AE sets the flag menacing_element on the bearer; it
      // wins over a reaction's element change (the bearer's own rule applies to whatever hits it). The AE consumes
      // itself on the bearer's first creature_takes_damage (its own reactionConfig).
      if (hit && !noDamage && liveTarget) {
        const men = String(liveTarget?.flags?.["fabula-ultima-companion"]?.menacing_element ?? "").trim().toLowerCase();
        if (men) {
          reactionElement = men;
          reactionBreakdown = { ...(reactionBreakdown ?? { ops: [], from: rawDamage, to: rawDamage, baseBonus: 0, keywords: [] }), element: men };
        }
      }

      // Additive per-element damage bump (Invoker "Hex" etc.) — the attack-path twin
      // of the effect ruleset's step 1c. Added BEFORE affinity so VU/RS + class + mult
      // scale it (RAW: the +N is part of the elemental damage). Keyed off the EFFECTIVE
      // element actually being dealt (a reaction element override wins over the native
      // element, mirroring the affinity resolution just below). The flag is already
      // summed across all AEs by seedAeAccumulators + ADD-mode changes. Non-MP damage
      // only (MP damage skips the incoming elemental layer). This is what makes an
      // ally's weapon hit on a hexed enemy pick up the bonus (Ripples depends on it).
      if (!primary.isMpDamage && liveTarget) {
        const hexElement = reactionElement || primary.element;
        const inc = Number(liveTarget?.flags?.["fabula-ultima-companion"]?.[`damage_taken_increased_${hexElement}`]) || 0;
        if (inc > 0 && !noDamage) {
          rawDamage += inc;
          damageModParts.push({ source: `Vulnerable +${inc} (${hexElement})`, amount: inc });
        }
      }

      // Two-weapon damage % (house rule 2026-12-21, world setting twoWeaponDamagePct, default
      // 100 = off). Each attack of a two-weapon action (two-weapon fighting, Double Arrow, Triple
      // Slash, Spider's Web; NOT combo weapons) deals this share of its damage. Last step before
      // affinity, so every flat bonus, efficiency and reaction op on the hit is scaled alike; the
      // affinity / class steps then scale the result as usual. Rounded up, like efficiency.
      if (kind === "Attack" && !noDamage && modeTakesTwoWeaponDamagePct(ctx?.attackMode)) {
        const twPct = getTwoWeaponDamagePct();
        const before = rawDamage;
        rawDamage = applyTwoWeaponDamagePct(rawDamage, ctx?.attackMode, twPct);
        if (rawDamage !== before) damageModParts.push({ source: `Two-weapon fighting ${twPct}%`, amount: rawDamage - before });
      }

      // Affinity — a reaction element override wins (use its per-subject-resolved
      // affinity, falling back to the target snapshot's affinity for that element);
      // else the native element's affinity. A reaction-granted `pierce` no longer
      // touches affinity (see the inherent path above): affinity-bypass is
      // `crush`, pierce is the miss-for-half rule only.
      affinityCode = computeAffinity(false);
      if (reactionElement) {
        const eop = [...targetOps].reverse().find((o) => o.op === "element" && o.element === reactionElement);
        affinityCode = (eop && eop.affinity != null) ? String(eop.affinity) : String(e.affinities?.[reactionElement] ?? "NE");
        // "Converted damage can't be Absorbed" (element_no_absorb): an Absorb to
        // the new element lands as normal damage. RS / IM are untouched.
        if (eop?.noAbsorb && affinityCode === "AB") affinityCode = "NE";
      }
      // ONE keyword pass (Crush → Expose → clamps) over inherent/AE-granted +
      // reaction-granted keywords, AFTER a reaction element override so it
      // covers the replaced element too. MP damage stays NE.
      if (!primary.isMpDamage) affinityCode = applyKeywordAffinity(affinityCode, scopeKeywords(hitKeywords, reactionElement || primary.element));
      damageVal = applyAffinityToDamage(rawDamage, affinityCode);

      // Damage-class affinity (strike/magic) + universal damage_taken_mult — the
      // SAME incoming axes the effect ruleset applies, via the shared helper. An
      // actor with affinity_class_strike:"IM" / damage_taken_mult≠1 (e.g. Ghostly
      // Sheet: immune to Strike, 200% from all else) has them honored here.
      //
      // The class follows the ACCURACY CHECK, not the action kind:
      //   • a check resolving vs DEF   → "strike"
      //   • a check resolving vs MDEF  → "magic"
      //   • no accuracy check at all (auto-hit skill / effect) → null (both axes
      //     inert).
      // `vsMDef` is the SAME DEF/MDEF resolution the hit test + card labels use
      // (resolvesVsMagicDefense: explicit per-item defense_target_type wins, else
      // Spell→MDEF). So a weapon Attack tagged `mdef` (Arc Wand) reads as "magic",
      // a non-Spell skill that checks vs DEF reads as "strike", and an auto-hit
      // spell reads as null. MP damage skips the whole incoming layer.
      if (!primary.isMpDamage) {
        const dmgClass = check.required ? (vsMDef ? "magic" : "strike") : null;
        const cm = applyClassAffinityAndMult(liveTarget, damageVal, {
          damageClass: dmgClass,
          elementAbsorbed: affinityCode === "AB",
          noReduction: crushHit, expose: exposeHit, attackerActor: liveAttacker,
        });
        damageVal = cm.value;
        if (cm.absorbed && affinityCode !== "AB") affinityCode = "AB";
      }

      // "final" stage bonuses (Vital Strike). Sized here because only now is the
      // hit's real size known, with every other bonus, element change and affinity
      // in it. A bonus goes through the same affinity steps as the rest of the hit.
      const finalOps = hit && !noDamage ? targetOps.filter((o) => o.finalFormula) : [];
      for (const o of finalOps) {
        // An HP hit only: absorbed or MP damage takes nothing off HP.
        let predictedDamage = (primary.isMpDamage || primary.resource === "mp" || affinityCode === "AB") ? 0 : damageVal;
        // The target's accepted reductions land after this fold (see recompute's
        // damageOverrides re-apply) but are part of what the hit will really do.
        const soak = ctx?.damageOverrides?.find?.((v) =>
          (v.tokenUuid && v.tokenUuid === e.tokenUuid) || (v.actorUuid && v.actorUuid === e.actorUuid));
        if (soak) {
          const soakOps = Array.isArray(soak.ops) && soak.ops.length ? soak.ops : [{ op: soak.op ?? "set", amount: soak.amount ?? 0 }];
          for (const s of soakOps) { if (String(s.op) === "percent" || String(s.op) === "reduce") continue; predictedDamage = applyAdjustOp(predictedDamage, String(s.op ?? "set"), Number(s.amount) || 0); }
          predictedDamage = Math.max(0, Math.floor(predictedDamage));
        }
        const finalResolver = buildSkillResolver({
          actor: liveAttacker,
          payload: { ...o.finalContext?.payload, subjectActorUuid: e.actorUuid, subjectTokenUuid: e.tokenUuid, predictedDamage },
          skill: o.finalContext?.skill ?? null,
          round: ctx?.round ?? 0,
        });
        const fullAmount = Math.floor(Number(evaluateFormula(o.finalFormula, finalResolver, 0)) || 0);
        // Volley: the bonus is still sized per shot (its condition reads THIS
        // shot's predicted damage), but a flat add / subtract is counted once for
        // the creature: this shot takes only its share (volleyFinalShare).
        const finalAmount = volley ? volleyFinalShare(o.op, fullAmount, volley, e.tokenUuid) : fullAmount;
        if (finalAmount === 0) continue;
        const nextRaw = Math.max(0, Math.floor(applyDamageOp(rawDamage, o.op, finalAmount)));
        if (nextRaw === rawDamage) continue;
        reactionParts.push({ source: o.source ?? "Reaction", amount: nextRaw - rawDamage });
        rawDamage = nextRaw;
        damageVal = applyAffinityToDamage(rawDamage, affinityCode);
        if (!primary.isMpDamage) {
          damageVal = applyClassAffinityAndMult(liveTarget, damageVal, {
            damageClass: check.required ? (vsMDef ? "magic" : "strike") : null,
            elementAbsorbed: affinityCode === "AB",
            noReduction: crushHit, expose: exposeHit, attackerActor: liveAttacker,
          }).value;
        }
        if (reactionBreakdown) {
          reactionBreakdown.ops = [...reactionBreakdown.ops, { op: o.op, amount: finalAmount, source: o.source, finalStage: true, ...(finalAmount !== fullAmount ? { volleyTotal: fullAmount } : {}) }];
          reactionBreakdown.to = rawDamage;
          reactionBreakdown.baseBonus = rawDamage - reactionBreakdown.from;
        }
      }

      // Benign keyword — "if this attack would reduce a creature to 0 HP, they
      // hold on at 1 HP instead." Applied LAST, AFTER affinity + class-affinity +
      // damage_taken_mult, so the cap binds on the truly-final damage and is robust
      // even against a target Vulnerable to the element (an outgoing/pre-affinity
      // cap would let the ×2 push it lethal again). The keyword reaches here either
      // inherently on the action (primary.keywords) or via an apply_action_keyword
      // "benign" effect on a reaction (reactionKeywords). Only binds when lethal.
      const isBenign = primary.keywords?.includes("benign") || reactionKeywords?.includes("benign");
      // HP cap only: a Mana Burn hit takes MP, so it can never be lethal.
      if (isBenign && liveTarget && damageVal > 0 && primary.resource !== "mp") {
        const tgtHp = Number(liveTarget?.system?.props?.current_hp ?? 0) || 0;
        if (tgtHp > 0 && damageVal > tgtHp - 1) {
          const capped = Math.max(0, tgtHp - 1);
          reactionParts.push({ source: "Benign (no kill)", amount: capped - damageVal });
          damageVal = capped;
        }
      }

      effects.push({
        id: `primary-damage:${e.tokenUuid}`,
        type: "resource_delta", valence: "harmful", actionKind: kind, source: primary.weaponKey ?? (kind === "Attack" ? "weapon" : "spell"),
        targetRef: e.tokenUuid,
        element: reactionElement ?? primary.element, resource: primary.resource, damageClass: "primary",
        breakdown: damageModParts, preAffinity: rawDamage, affinity: affinityCode,
        value: damageVal,
        // The hit before the target (HR + base, the attacker's multipliers, volley
        // share, Massive split): what the random-target Chain card's Damage box
        // shows as a range (chain-preview.js). Internal; flattenRow does not copy it.
        outgoing: shareBase,
        incomingBreakdown: damageModParts.slice(outgoingPartCount),
        // Reaction-fold artifacts (was on _parity) so flattenRow + the headline
        // breakdown can rebuild from effects alone. overrideElement is null unless
        // a reaction overrode the element — flatten emits `element` only when set,
        // matching the legacy mirror exactly. reactionParts feeds the headline's
        // representative in-flight bonus (projectProfileToActionResult).
        overrideElement: reactionElement ?? null,
        reactionParts,
        ...(reactionKeywords ? { keywords: reactionKeywords } : {}),
        ...(reactionBreakdown ? { bonusBreakdown: reactionBreakdown } : {}),
      });
    }

    out.push({
      target: {
        actorUuid: e.actorUuid, tokenUuid: e.tokenUuid, name: e.name, img: e.tokenImg,
        disposition: e.disposition, studied: studiedGate(e), defenseShown: defStat,
      },
      outcome,
      effects,
    });
  }
  return out;
}

// ── Heal effects (no-damage skills with a grant) ─────────────────────────────
// Finds the first grant row (recipe / on_activate) and attaches a per-target heal
// effect to each roster row, creating rows (auto-hit) for targets that have none
// yet (pure heal). Heal shares the roster's hit determination instead of producing
// a separate row set. Mutates `rows`; returns { healingObj }.
const SELF_SIDE_GRANT_REFS = new Set(["self", "own_summons", "own_phantasms", "own_persistent_summons", "own_minions", "own_numen", "last_summoned", "field"]);
async function attachHealEffects({ rows, view, ar, targets, resolver, liveAttacker = null, check, kind, primary, chainVars = null, studiedGate = null }) {
  const rolled = !!(check?.required && check?.total != null);
  const isPreRoll = !!(check?.required && check?.total == null);
  const fireLabel = String(view?.fire_points?.on_activate_effect_ref ?? "").trim();
  const tbl = view?.effect_table ?? {};
  // Only a grant the ACTIVATION can reach is this action's heal. With an
  // on_activate ref, walk its chain_steps / menu_option_refs; a grant that only a
  // REACTION row fires (Queen's Gambit's post-attack heal, Avatar of Vengeance's
  // Burn regen) is not previewed on the activation card. No on_activate ref =
  // the legacy first-grant fallback, unchanged.
  let reachable = null;
  if (fireLabel) {
    const byLabel = new Map();
    for (const r of Object.values(tbl)) {
      if (r && !r.$deleted && r.effect_label) byLabel.set(String(r.effect_label).trim(), r);
    }
    reachable = new Set();
    const walk = (lbl) => {
      if (!lbl || reachable.has(lbl)) return;
      reachable.add(lbl);
      const r = byLabel.get(lbl);
      if (!r) return;
      for (const f of ["chain_steps", "menu_option_refs"]) {
        for (const s of String(r[f] ?? "").split(/[,\n]+/).map((x) => x.trim()).filter(Boolean)) walk(s);
      }
    };
    walk(fireLabel);
  }
  let grantRow = null;
  for (const k of Object.keys(tbl)) {
    const row = tbl[k];
    if (!row || row.$deleted || row.effect_kind !== "grant") continue;
    if (reachable && !reachable.has(String(row.effect_label ?? "").trim())) continue;
    if (fireLabel && row.effect_label === fireLabel) { grantRow = row; break; }
    if (!grantRow) grantRow = row;
  }
  if (!grantRow) return { healingObj: null };
  // A grant aimed at the CASTER'S side (`self`, own summons, the Field) never
  // lands on creatures other than the caster, so it may only be previewed on
  // the caster's OWN row (a Self-targeted Storm Calm / Shadow Wall). On an
  // enemy-targeted action it has no row at all: previewing it there printed
  // "RESTORED 20 MP" / "FULL · NO EFFECT" on the ENEMY's row and replaced its
  // SUCCESS/FAILED cell — for a self-rider that RESOLVE correctly writes to
  // the caster (Element Gorge: "on hit, gain 20 MP").
  if (SELF_SIDE_GRANT_REFS.has(String(grantRow.target_ref ?? "").trim().toLowerCase())) {
    targets = (targets ?? []).filter((e) => e.actorUuid === ar?.attackerActorRef);
    if (!targets.length) return { healingObj: null };
  }

  // Precondition guard (#7): the primary grant amount must be a pure function of
  // pre-card inputs. A VAR_<NAME> captured MID-CHAIN (a prompt in the RESOLVE
  // effect_table, not at pre_activate_effect_ref) is absent at COMPUTE → it would
  // silently resolve to 0 here (and, once heals apply from this profile, apply 0).
  // Fail loud so the author moves the prompt pre-card. Pre-card captures live in
  // chainVars (preActivateVars), so a VAR present there is fine.
  const amtStr = String(grantRow.grant_amount ?? "");
  const varRefs = [...amtStr.matchAll(/VAR_(\w+)/g)].map((m) => m[1].toLowerCase());
  if (varRefs.length) {
    const provided = chainVars ?? {};
    const missing = varRefs.filter((v) => !(v in provided));
    if (missing.length) {
      throw new Error(
        `[action-profile] grant "${grantRow.effect_label}" reads mid-chain ` +
        `${missing.map((m) => "VAR_" + m.toUpperCase()).join(", ")} with no pre-card provider — ` +
        `capture the choice at pre_activate_effect_ref so the grant amount is frozen before the card.`
      );
    }
  }

  // Caster-side restore amount + itemized restore parts come from the SHARED
  // describeGrant — the SAME derivation grantApply runs at RESOLVE — so the
  // previewed heal headline and the applied heal CANNOT drift. The PARTS
  // (attributed to each AE source, e.g. "Secret Formula") feed the Healing
  // tooltip's itemized breakdown, mirroring the damage side. Per-recipient
  // scaling (incoming-heal mult, Vismagus suppress) stays in the loop below.
  const grantCtx = {
    resolver, liveAttacker,
    actionResult: { kind: ar?.kind, grantAdjust: ar?.grantAdjust },
  };
  const grant = describeGrant(grantRow, grantCtx);
  const grantResource = grant.resource;
  // Recipient-relative amount (TARGET_* in the formula): one per target, the same
  // call grantApply makes. The headline carries the highest, plus the spread as
  // `amountRange` when the targets differ, so it never prints one target's figure
  // as if it were everyone's.
  const perRecipient = grantReadsRecipient(grantRow)
    ? (targets ?? []).map((e) => describeGrant(grantRow, grantCtx, e)) : null;
  const amounts = perRecipient ? perRecipient.map((g) => g.amount) : [grant.amount];
  const headlineAmount = amounts.length ? Math.max(...amounts) : 0;
  const amountRange = amounts.some((v) => v !== headlineAmount)
    ? { min: Math.min(...amounts), max: headlineAmount } : null;
  const restoreParts = perRecipient ? (perRecipient[amounts.indexOf(headlineAmount)]?.restoreParts ?? []) : grant.restoreParts;
  // Any RESTORABLE resource (hp/mp/ip/shield/zero_power/…) gets a restore preview —
  // resolved from the shared registry, so adding a resource there makes it render
  // here automatically. Non-restorable / unknown resources → no preview headline.
  const resDef = resolveResourceDef(grantResource);
  if (!(headlineAmount > 0) || !resDef?.restorable) return { healingObj: null };
  const canonRes = resDef.key;

  for (const [i, e] of targets.entries()) {
    const grantAmount = perRecipient ? amounts[i] : grant.amount;
    const tActor = await fromUuid(e.actorUuid).catch(() => null);
    const cur = Number(tActor?.system?.props?.[resDef.prop] ?? 0) || 0;
    // null max for uncapped resources → the card's "FULL · NO EFFECT" check
    // (gated on resourceMax != null) correctly skips them.
    const max = resDef.max ? (Number(tActor?.system?.props?.[resDef.max] ?? 0) || 0) : null;
    const isCasterSelf = e.actorUuid === ar?.attackerActorRef;
    const vismagusSuppress = !!ar?.vismagusHpPaid && isCasterSelf && canonRes === "hp";
    // Incoming-restore adjustment (recipient side: Bleed -50% on HP, Wither -50%
    // on MP, Vitality Up +5): mirror applyGrantEffect so the previewed number
    // matches the applied one. Both helpers do fractional-then-flat, clamped at 0.
    // Undead / Zombie (A1): the heal lands as damage of the caster-side amount
    // (heal_receiving_* skipped) — grantApply reads this same per-target figure.
    const healReversed = !vismagusSuppress && shouldReverseHeal(tActor, { resource: canonRes, amount: grantAmount, row: grantRow });
    const recipBase = vismagusSuppress ? 0
      : healReversed ? grantAmount
      : canonRes === "hp" ? applyHealReceiving(tActor, grantAmount)
      : canonRes === "mp" ? applyMpReceiving(tActor, grantAmount)
      : grantAmount;
    // Performer-side per-target heal boosts (Cognitive Focus "+SL×2 to my focus")
    // are NO LONGER a standing prop read here — they ride the adjust_grant
    // card-mutation (a reaction), folded into this amount post-recompute via
    // grantOverride in recomputeActionProfile. Uniform with adjust_accuracy.
    const amount = recipBase;
    // Card / picker wording for a reversed heal (2026-11-28): WHY it hurts, and whether the
    // party may be told. A Zombie status (on the token) or an effect field is always shown;
    // an Undead SPECIES only once the party knows it: Studied to Identity, the tier that
    // reveals Species (the same gate that masks DEF / affinity). Unknown -> the row previews
    // a normal heal (masked amount = what a normal heal would show); the heal still reverses
    // when it lands: `amount` (what grantApply reads) is untouched.
    const revReason = healReversed ? (healReversalReason(tActor, { row: grantRow }) ?? "undead") : null;
    const revHidden = revReason === "undead" && typeof studiedGate === "function" && !studiedGate(e);
    const healEffect = {
      id: `primary-heal:${e.tokenUuid}`, type: "resource_delta", valence: "beneficial", actionKind: kind,
      source: "skill", targetRef: e.tokenUuid, resource: canonRes, value: amount,
      // Recipient resource snapshot + Vismagus marker so flattenRow can rebuild
      // the flat grant row from effects alone.
      resourceCur: cur, resourceMax: max,
      ...(vismagusSuppress ? { vismagusSuppressed: true } : {}),
      ...(healReversed ? { healReversed: true, healReversedReason: revReason } : {}),
      ...(revHidden ? { healWarnHidden: true, healMaskAmount: applyHealReceiving(tActor, grantAmount) } : {}),
    };
    // Attach to the target's existing roster row (shares its hit determination);
    // create an auto-hit row only when none exists yet (pure heal — no damage/check).
    const existing = rows.find((r) => r.target?.actorUuid === e.actorUuid);
    if (existing) {
      existing.effects.push(healEffect);
    } else {
      const { outcome } = resolveTargetOutcome({ check, kind, primary, defStat: 0, rolled, isPreRoll });
      rows.push({
        target: { actorUuid: e.actorUuid, tokenUuid: e.tokenUuid, name: e.name, img: e.tokenImg,
          disposition: e.disposition, studied: true, defenseShown: 0 },
        outcome,
        effects: [healEffect],
      });
    }
  }
  const healingObj = {
    base: headlineAmount, element: canonRes, resource: canonRes,
    resourceLabel: resDef.label, resourceColour: resDef.colour,
    // Primary grant row label — lets RESOLVE's grantApply match THIS grant and
    // apply the precomputed per-target amount from the profile (single source).
    sourceLabel: grantRow.effect_label,
    ignoreHR: true, finalIfHit: headlineAmount, declaresHealing: canonRes === "hp", isHealing: true,
    ...(amountRange ? { amountRange } : {}),
    // Itemized restore-modifier sources (e.g. "Secret Formula: +20") — the
    // Healing tooltip renders these under "Base bonus", same as damage baseParts.
    baseParts: restoreParts,
  };
  return { healingObj };
}

// ── Effects gather (effect_table → self/applied previews) ─────────────────────
// Surfaces non-primary effect rows (apply_ae, costs, cleanses, grants…) as
// EffectPreviews. Pure preview — no writes. Self vs target routing is by
// target_ref ("self" → selfEffects). Phase 0: a flat list per row; per-target
// fan-out happens in the profile builder once target resolution is wired.
function gatherEffectPreviews({ view, resolver, targetResolver = null, chainVars = null, casterActor = null, targets = null }) {
  const selfEffects = [];
  const targetedEffects = [];
  const tbl = view?.effect_table ?? {};
  for (const k of Object.keys(tbl)) {
    const row = tbl[k];
    if (!row || row.$deleted) continue;
    const ref = String(row.target_ref ?? "").trim().toLowerCase();
    const isSelf = ref === "self" || ref === "";
    const kind = String(row.effect_kind ?? "").trim().toLowerCase();
    // Preview each row's amount against the SAME actor the APPLY path uses for
    // that kind, or the card lies. `deal_damage` resolves PER-VICTIM
    // (dealDamageApply builds the resolver from each token.actor), so a
    // target-aimed deal_damage with a victim-relative formula (MAX_HP / CUR_HP)
    // must preview against the target — without this Flame Claw's Burn DoT
    // (ceil(MAX_HP*0.1)) previewed 10% of the Wandering Flame's 220 HP (22) not
    // the hit target's (11). OTHER kinds (grant/cost/…) resolve their base amount
    // ONCE against the CASTER at apply (grantApply computes `amount` from
    // ctx.resolver), so they KEEP the caster resolver — swapping them would
    // introduce the opposite preview/apply mismatch. Self rows = caster (the
    // bearer). No formula semantics change: this only aligns preview to apply.
    // A grant whose amount names TARGET_* is the exception: it is resolved per
    // recipient, so the action's targets go along when the row is aimed at them.
    const rowResolver = (!isSelf && targetResolver && kind === "deal_damage") ? targetResolver : resolver;
    const pv = previewEffectRow(row, { resolver: rowResolver, targetRef: row.target_ref ?? null, chainVars, casterActor,
      recipients: ref === "action_targets" || ref === "hit_action_targets" ? targets : null });
    if (!pv) continue;
    if (isSelf || pv.type === "cost" || pv.type === "equip") selfEffects.push(pv);
    else targetedEffects.push(pv);
  }
  return { selfEffects, targetedEffects };
}

// ── Volley Chain: flat bonuses counted once ──────────────────────────────────
// "N shots that each roll to hit, but bonuses are counted once and shared across
// the shots" (user, 2026-11-21). A volley shot's base is its own HR + the
// weapon's / skill's own damage bonus, times the attacker's damage_dealt_mult;
// the attacker's FLAT bonuses — the outgoing damage parts (Powerful Shot +10,
// extra_damage_mod_*) and a free-action grant's damage — are totalled once and
// this shot gets its share (splitVolleyFlat: floor, remainder to the earliest
// shots). The share is not multiplied again. Per-target flat reaction ops are
// shared in buildPerTarget. Mutates `primary` (adds `primary.volley`).
function applyVolleyToPrimary(primary, volley, weapon = null) {
  if (!volley || primary?.mode !== "damage") return;
  // A carrier attack's ×M also scales the shared flat bonuses (counted once, ×M,
  // then shared) — carrier-attack.js carrierDamageMults.
  const { flatMult } = carrierDamageMults(weapon, volley);
  const p = flatMult !== 1
    ? { ...primary, outgoingTotal: (Number(primary.outgoingTotal) || 0) * flatMult,
        grantDamageBonus: (Number(primary.grantDamageBonus) || 0) * flatMult,
        damageBonus: (Number(primary.damageBonus) || 0) + (Number(primary.grantDamageBonus) || 0) * (flatMult - 1) }
    : primary;
  primary.volley = volleyPrimary(p, volley);
}
function volleyShareLabel(v) {
  return `Volley: bonuses shared (shot ${(v?.shot ?? 0) + 1}/${v?.shots ?? 1})`;
}

// ── Public: computeActionProfile ─────────────────────────────────────────────
// Build the full ActionProfile. `dice` null = pre-roll (ranges); `{rA,rB}` =
// post-roll (finals). Reuses the exact COMPUTE helpers for parity.
export async function computeActionProfile(input) {
  const {
    view: _viewIn, ar = null, attacker, weapon = null, targets = [], dice = null, ctx: _ctxIn = {},
    acceptedReactions = null, accuracyOverride = null,
    // Manual GM overrides from the card's editor (see gm-card-override.js).
    // Both null on every non-edited action, which keeps the engine on its
    // untouched default path.
    gmHitOverrides = null, gmDamage = null,
    // Per-slot adjust_defense results from card-mutations (recompute only).
    defenseOverrides = null,
  } = input;
  // Card-time inputs that COMPUTE hands over in ctx but every RECOMPUTE (reaction
  // decisions at Confirm, chain plan, redirect, add-target, invoke) has to recover
  // from the frozen actionResult. A caller that passes one explicitly — even as
  // null — wins; an absent one falls back to what the card stored. Without this
  // each recompute quietly reverted them to defaults:
  //   chainVars         — the pre_activate picks (a VAR_ELEMENT spell lost its
  //                       element, so affinity was skipped)
  //   grant             — the free-action grant (HR-as-0 Counterattack got its HR back)
  //   multiAttackKeepHr — a keep-HR multi-attack had its HR zeroed
  const ctx = {
    ..._ctxIn,
    chainVars: _ctxIn?.chainVars ?? ar?.preActivateVars ?? null,
    grant: _ctxIn?.grant !== undefined ? _ctxIn.grant : (ar?.freeActionGrant ?? null),
    attackMode: _ctxIn?.attackMode ?? ar?.attackMode ?? null,
    multiAttackKeepHr: _ctxIn?.multiAttackKeepHr ?? !!ar?.multiAttackKeepHr,
    // Volley Chain shot context: explicit (COMPUTE, before the chain is on the ar),
    // else the strike's own (chain-plan strikeArFor), else strike 1 of the card's chain.
    volley: _ctxIn?.volley !== undefined ? _ctxIn.volley : (ar?._volley ?? volleyShotContext(ar?.chain ?? null, 1)),
  };
  let view = _viewIn;
  const kind = view?.kind ?? ar?.kind ?? "Skill";

  const liveAttacker = input.liveAttacker
    ?? (attacker?.actorUuid ? await fromUuid(attacker.actorUuid).catch(() => null) : null);
  const skill = (ar?.skillUuid && await fromUuid(ar.skillUuid).catch(() => null)) || view?.source || null;

  // Menu-driven skills: once the player has pre-picked an open_action_menu option,
  // scope the PREVIEW effect_table to just that option's chain so the card reflects
  // the pick (a Blast shows no heal; a Heal shows its heal) instead of the blind
  // first-grant walk in attachHealEffects. DISPLAY-ONLY — RESOLVE replays the full
  // menu via on_activate, and this never sets hasDamage / never adds perTargetResults
  // damage, so nothing extra is applied. Inert for every non-menu skill (no picks).
  const _menuRef = String(view?.fire_points?.on_activate_effect_ref
    ?? skill?.system?.props?.on_activate_effect_ref ?? "").trim();
  const _menuPicks = _menuRef
    ? (ctx?.menuPicks?.[_menuRef] ?? ar?.preActivateMenuPicks?.[_menuRef])
    : null;
  if (_menuRef && Array.isArray(_menuPicks) && _menuPicks.length && view?.effect_table) {
    const menuRow = Object.values(view.effect_table).find((r) => r?.effect_label === _menuRef);
    if (menuRow && String(menuRow.effect_kind ?? "").toLowerCase() === "open_action_menu") {
      let chosen = resolveChosenChainRows(view.effect_table, _menuRef, _menuPicks);
      // When the picked invocation's flat damage was LIFTED into the primary at
      // COMPUTE (ar._damageViaProfile — state-handlers sets ar.damageType/damageBonus),
      // drop the deal_damage rows from the preview so the damage isn't shown twice
      // (once as the primary headline, once as an effect chip). Status/heal rows stay.
      if (ar?._damageViaProfile) {
        chosen = chosen.filter((r) => String(r.effect_kind ?? "").toLowerCase() !== "deal_damage");
      }
      const filtered = {};
      chosen.forEach((r, i) => { filtered[String(i)] = r; });
      view = { ...view, effect_table: filtered };
    }
  }
  // Thread the action's targets onto the resolver payload so damage/heal
  // formulas can read ACTION_TARGET_COUNT at compute time — e.g. an AoE that
  // splits a fixed pool across its targets (Ruinous Breath: "300 / ACTION_TARGET_COUNT").
  // CASTER_LEVEL for preview formulas (heal/drain scaling) — the preview twin of the
  // apply-side injection in skill-effects. Display-only; keeps the previewed heal
  // amount in step with what the chain will grant.
  const _casterLvl = Number(liveAttacker?.system?.props?.level ?? 0) || 0;
  const chainVars = ctx.chainVars;   // pre_activate picks — see the ctx fallback at the top
  const resolver = buildSkillResolver({
    actor: liveAttacker, payload: { targets, _chainVars: chainVars }, skill, round: ctx?.round ?? 0,
    vars: { CASTER_LEVEL: _casterLvl },
  });

  const studiedGate = makeStudiedGate(attacker);
  const primary = describePrimary({ view, ar, weapon, liveAttacker, resolver, grant: ctx?.grant ?? null, chainVars });
  // Manual GM element / weapon-category choice, applied to the primary
  // descriptor BEFORE any per-target derivation — so affinity, element-scoped
  // damage reduction and weapon efficiency are all computed against what the GM
  // chose rather than being relabelled afterwards.
  applyGmPrimaryOverrides(primary, gmDamage);
  applyVolleyToPrimary(primary, ctx.volley, kind === "Attack" ? weapon : null);
  // Attack damage tooltip breakdown (per-AE/weapon/grant source list) — the
  // Skill path's baseParts are just the outgoing-mod parts; Attack appends the
  // buildDamageBonusParts breakdown ahead of them (mirrors COMPUTE Attack).
  if (kind === "Attack" && primary.mode === "damage") {
    try {
      const hand = weapon?.hand ?? (String(ctx?.attackMode ?? "") === "off" ? "off" : "main");
      const dbp = buildDamageBonusParts({ actor: liveAttacker, weapon, hand, attackGrant: ctx?.grant ?? null });
      primary.baseParts = [...dbp, ...(primary.outgoingParts ?? [])];
    } catch (e) {
      warn("computeActionProfile: buildDamageBonusParts threw", e);
      primary.baseParts = [...(primary.outgoingParts ?? [])];
    }
  }
  const check = computeCheck({ view, ar, attacker, weapon, primary, liveAttacker, dice, ctx, targets });

  // Accuracy override from an accepted adjust_accuracy reaction (Magical Artillery,
  // Cognitive Focus). Fold the effective to-hit total INTO check.total BEFORE the
  // per-target pass so hit/miss AND damage are derived together: buildPerTarget
  // computes damage only for hit targets, so a miss→hit flip applied AFTER the fact
  // (the post-hoc re-apply loop in recomputeActionProfile) left damage stuck at 0 —
  // the "accuracy boosts the UI but the hit deals no damage" bug. Only the to-hit
  // total moves; check.hr (which drives damage AMOUNT) is untouched, so a flipped
  // hit deals its normal damage. A `blocked` override (Crossfire "deal no damage")
  // must NOT raise the total here — it's enforced as all-miss by the post-hoc loop.
  if (accuracyOverride && !accuracyOverride.blocked && check.required && check.total != null
      && Number.isFinite(Number(accuracyOverride.to))) {
    check.total = Number(accuracyOverride.to);
  }

  // Accepted-reaction outgoing damage ops (Hawkeye take-aim, Cheap Shot…). At
  // pre-roll the caller passes the auto-fired on/force candidates so the preview
  // anticipates them; post-roll the accepted set folds the same way.
  let opsMap = null;
  if (Array.isArray(acceptedReactions) && acceptedReactions.length) {
    try {
      opsMap = await computeSenderDamageBonuses({
        casterActor: liveAttacker, acceptedCardReactions: acceptedReactions,
        dCombat: { round: ctx?.round ?? 0 },
      });
    } catch (e) { warn("computeActionProfile: computeSenderDamageBonuses threw", e); }
  }

  // Per-target rows: damage/check path, else heal path.
  let perTarget = [];
  let healingObj = null;
  if (primary.mode === "damage" || check.required) {
    perTarget = await buildPerTarget({ view, ar, attacker, primary, check, targets, liveAttacker, ctx, studiedGate, opsMap, weapon, gmHitOverrides, gmDamage, defenseOverrides });
  }
  if (primary.mode !== "damage") {
    const heal = await attachHealEffects({ rows: perTarget, view, ar, targets, resolver, liveAttacker, check, kind, primary, chainVars, studiedGate });
    healingObj = heal.healingObj;
  }

  // Target-relative resolver for effect-row previews: a target-aimed deal_damage
  // whose amount is victim-relative (MAX_HP / CUR_HP) must preview against the
  // TARGET, not the caster — mirrors the per-target apply path. Uses the first
  // action target (representative for AoE); null pre-target → caster fallback.
  const firstTargetUuid = targets?.[0]?.actorUuid ?? null;
  const firstTargetActor = firstTargetUuid ? await fromUuid(firstTargetUuid).catch(() => null) : null;
  const targetResolver = firstTargetActor
    ? buildSkillResolver({ actor: firstTargetActor, payload: { targets, _chainVars: chainVars }, skill, round: ctx?.round ?? 0 })
    : null;
  const { selfEffects, targetedEffects } = gatherEffectPreviews({ view, resolver, targetResolver, chainVars, casterActor: liveAttacker, targets });

  // Effect-damage Result (user 2026-12-05): an action with NO Check whose damage comes from deal_damage rows aimed at
  // its targets (Rahu's Eclipse) gets a per-target forecast — each row read against that target, through the same
  // ruling the hit commits (skill-effects previewEffectDamage). Display only: never sets hasDamage, never adds
  // perTargetResults, so RESOLVE is untouched. Skipped for menu skills (their pick is scoped/lifted above) and for
  // anything with a Check or a primary damage (those already show a Result).
  let effectDamage = null;
  if (kind !== "Attack" && !check.required && primary.mode !== "damage" && !(Array.isArray(_menuPicks) && _menuPicks.length)
      && Array.isArray(targets) && targets.length) {
    const startRef = String(view?.fire_points?.on_activate_effect_ref ?? skill?.system?.props?.on_activate_effect_ref ?? "").trim();
    if (startRef && view?.effect_table) {
      try {
        effectDamage = await previewEffectDamage({
          effectTable: view.effect_table, startRef, targets, casterActor: liveAttacker, skill,
          round: ctx?.round ?? 0, chainVars, countsAsItem: !!ar?.countsAsItem,
        });
        // A player caster sees an un-Studied enemy's numbers as "???" (they would give its affinities away).
        if (effectDamage) {
          for (const row of effectDamage) {
            const t = targets.find((x) => x?.tokenUuid && x.tokenUuid === row.tokenUuid) ?? targets.find((x) => x?.actorUuid === row.actorUuid);
            row.studied = t ? studiedGate(t) !== false : true;
          }
        }
      } catch (e) { warn("computeActionProfile: effect-damage preview threw", e); effectDamage = null; }
    }
  }

  // Per-target status fan-out (additive): surface each targeted status AE on the
  // roster rows it applies to, tagged with a per-target `immune` flag — the status
  // analogue of damage affinity. `appliedEffects` is kept (the card still reads it);
  // this adds the unified per-target view, and flattenRow ignores status effects so
  // flat parity holds. Only fans onto EXISTING rows (damage/check/heal targets);
  // pure-status no-roster skills keep status in appliedEffects until row creation is
  // wired (would change perTarget.count, so deferred).
  for (const eff of targetedEffects) {
    if (eff?.type !== "status") continue;
    const ref = String(eff.targetRef ?? "").trim().toLowerCase();
    if (!ref.endsWith("action_targets")) continue;   // only the action-target family maps to the roster
    const hitOnly = ref.startsWith("hit_");
    for (const row of perTarget) {
      if (hitOnly && !row.outcome?.hit) continue;
      const tActor = await fromUuid(row.target.actorUuid).catch(() => null);
      // Full affinity code alongside the boolean: "IM" (won't land — mirrors
      // the apply_ae skip), "RS" (lands clamped to 1 charge / 1 turn), null.
      const statusAffinity = tActor ? getConditionAffinityFor(tActor, { statuses: [eff.status] }) : null;
      row.effects.push({
        type: "status", status: eff.status, valence: eff.valence,
        source: eff.source, targetRef: eff.targetRef,
        immune: statusAffinity === "IM", statusAffinity,
      });
    }
  }

  const profile = {
    action: {
      kind,
      name: weapon?.name ?? ar?.skillName ?? ar?.weapon?.name ?? attacker?.name ?? "Action",
      icon: weapon?.imageUrl ?? null,
      descriptor: null,
      actor: {
        actorUuid: attacker?.actorUuid ?? null, tokenUuid: attacker?.tokenUuid ?? null,
        name: attacker?.name ?? null, img: attacker?.tokenImg ?? null,
        disposition: attacker?.disposition ?? null,
      },
    },
    check,
    perTarget,
    selfEffects,
    appliedEffects: targetedEffects,   // non-primary, non-self effect rows
    effectDamage,                      // no-Check effect-damage forecast per target (or null)
    // Display-only damage / restore forecast a pre_activate pick settled before the card (Monk Spirit Shot / Soul Renewal:
    // the beads per target). Chain var card_damage_preview (JSON). Never sets hasDamage or perTargetResults, so RESOLVE
    // is untouched: the skill's own rows still deal what they deal.
    cardDamagePreview: (() => { try { const s = chainVars?.card_damage_preview; return s ? (typeof s === "string" ? JSON.parse(s) : s) : null; } catch { return null; } })(),
    decisions: [],
    reactions: { pending: false, candidates: [] },
    gate: { canRoll: true, canConfirm: true, reason: null },
    // Carry the synthesized headline objects so a parity test / renderer can
    // read the same `damage`/`healing` summary the COMPUTE ar exposes.
    _summary: {
      hasDamage: primary.mode === "damage",
      hasHealing: !!healingObj,
      damageResource: primary.resource,
      // Attack-only HR-as-0 (two-weapon OR a free-action grant with hrAsZero).
      ignoreHR: (kind === "Attack" && (check.grantHrAsZero || modeForcesHrZero(ctx))) || (kind !== "Attack" && skillIgnoresHr(view)),
      // Human-readable WHY HR is 0 — two-weapon vs the actual grant source
      // (Hawkeye take-aim / Soaring Strike), so the card stops blaming
      // Two-Weapon Fighting for every HR-as-0.
      hrZeroReason: kind !== "Attack" ? (skillIgnoresHr(view) ? "Fixed damage — no High Roll" : null)
        : modeForcesHrZero(ctx) ? (ctx?.attackMode === "two-weapon-multi" ? "Multi-attack forces HR=0" : "Two-Weapon Fighting forces HR=0")
        : check.grantHrAsZero ? `${ctx?.grant?.sourceLabel || "Free action"} treats HR as 0`
        : null,
      primary, healingObj,
      // Headline check bonus (weapon/skill base + actor-status accuracy mods +
      // grant + accuracy reactions) — pre-roll card reads this so RWM etc. show.
      checkBonusTotal: (check.bonusParts ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0),
      // Representative pre-roll damage range (first damaged target). The legacy
      // pre-roll card renders ONE range; per-target ops are in perTarget[].
      headlineRange: (() => {
        for (const r of perTarget) {
          const dmg = (r.effects ?? []).find((x) => x.type === "resource_delta" && x.valence === "harmful" && x.range);
          if (dmg) return dmg.range;
        }
        return null;
      })(),
    },
  };
  return profile;
}

// ── Projection: ActionProfile → legacy actionResult (post-roll dedup) ────────
// Maps a computed profile back into the COMPUTE-added fields of the legacy
// `actionResult` so a COMPUTE handler can `{...baseAr, ...delta}` instead of
// hand-building them. Returns ONLY the COMPUTE-added fields (roll, damage,
// perTargetResults, …); pass-through TARGET fields stay on baseAr. Phase 2/3
// gate: the full-field diff test must be zero-diff before any caller switches.
//
// flattenRow rebuilds the flat perTargetResults entry from the structured row
// (target = WHO, effects = WHAT, outcome = roll result), kind-aware (Attack
// carries pierceMiss; heal rows differ).
function flattenRow(r, kind) {
  const t = r.target ?? {};
  const o = r.outcome ?? {};
  // Heal/grant rows — WHO from target/outcome, WHAT from the beneficial resource
  // effect. effects[] is the source of truth. A beneficial resource_delta is
  // emitted for every restorable resource (hp/mp/ip/shield/…), so its presence is
  // the grant marker. Heal/restore has no element affinity → always "NE".
  const heal = (r.effects ?? []).find((x) => x.type === "resource_delta" && x.valence === "beneficial");
  if (heal) {
    return {
      tokenUuid: t.tokenUuid, actorUuid: t.actorUuid, name: t.name, tokenImg: t.img,
      disposition: t.disposition, defense: t.defenseShown ?? 0,
      hit: !!o.hit, crit: !!o.crit, affinity: "NE", studied: t.studied ?? true,
      grantAmount: heal.value, grantResource: heal.resource,
      resourceCur: heal.resourceCur, resourceMax: heal.resourceMax,
      ...(typeof o.hitChance === "number" ? { hitChance: o.hitChance } : {}),
      ...(heal.vismagusSuppressed ? { vismagusSuppressed: true } : {}),
      ...(heal.healReversed ? { healReversed: true, healReversedReason: heal.healReversedReason ?? null } : {}),
      ...(heal.healWarnHidden ? { healWarnHidden: true, healMaskAmount: heal.healMaskAmount } : {}),
    };
  }
  // Damage row — WHO from target/outcome, WHAT from the primary damage effect.
  // effects[] is now the source of truth (was _parity). Attack rows carry
  // pierceMiss but NOT resource; Skill/Spell rows carry resource (hp/mp) but not
  // pierceMiss — match COMPUTE exactly.
  const dmg = (r.effects ?? []).find((x) => x.type === "resource_delta" && x.valence === "harmful" && x.damageClass === "primary") ?? {};
  const baseFields = {
    tokenUuid: t.tokenUuid, actorUuid: t.actorUuid, name: t.name, tokenImg: t.img,
    disposition: t.disposition, defense: t.defenseShown ?? 0,
    hit: !!o.hit, crit: !!o.crit, affinity: dmg.affinity ?? "NE", studied: t.studied ?? true,
    // Only present on a Fickle action, so a normal row keeps its exact shape.
    ...(typeof o.hitChance === "number" ? { hitChance: o.hitChance } : {}),
  };
  const out = {
    damageModParts: dmg.breakdown ?? [],
    ...baseFields,
    rawDamage: dmg.preAffinity ?? 0, damage: dmg.value ?? 0,
  };
  if (kind === "Attack") out.pierceMiss = !!o.pierceMiss;
  else {
    out.resource = dmg.resource ?? "hp";
    // A Pierce spell/skill (Icicle Lance) that misses still lands half: RESOLVE reads
    // r.pierceMiss for ANY action, so carry it here too. Only set when true, so every
    // other Skill/Spell row keeps its exact shape.
    if (o.pierceMiss) out.pierceMiss = true;
  }
  // Reaction-fold artifacts (element override / applied keywords / numeric-op
  // breakdown) — only present when an accepted reaction touched this row, so the
  // no-reaction COMPUTE row stays byte-identical to before.
  if (dmg.overrideElement) out.element = dmg.overrideElement;
  if (Array.isArray(dmg.keywords) && dmg.keywords.length) out.keywords = dmg.keywords;
  if (dmg.bonusBreakdown) out.bonusBreakdown = dmg.bonusBreakdown;
  return out;
}

export function projectProfileToActionResult(profile, baseAr = {}, targets = null) {
  const kind = profile.action?.kind ?? baseAr.kind ?? "Skill";
  const allTargets = targets ?? baseAr.targets ?? [];
  const check = profile.check ?? {};
  const prim = profile._summary?.primary ?? {};
  const healingObj = profile._summary?.healingObj ?? null;
  const hasDamage = !!profile._summary?.hasDamage;

  let roll = null;
  if (check.required && check.total != null) {
    roll = {
      A1: check.attrs.A1, A2: check.attrs.A2, dA: check.attrs.dA, dB: check.attrs.dB,
      rA: check.rA, rB: check.rB,
      checkBonus: check.checkBonus ?? (check.bonusParts ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0),
      checkBonusParts: check.bonusParts ?? [],
      total: check.total, hr: check.hr, isCrit: check.isCrit, isFumble: check.isFumble,
      opportunities: check.isCrit && !check.isFumble,
      // Trick: this projection ENUMERATES roll fields rather than spreading the
      // check, so the inverted-hit flag has to be carried explicitly or every
      // recompute mirror (which reads ar.roll) would silently fall back to the
      // normal rule and flip a Trick hit into a miss.
      ...(check.invertHit ? { invertHit: true } : {}),
      ...(check.anyDoubles ? { anyDoubles: true } : {}),   // Arcane Mark: a reroll keeps it
      // Fickle rides the roll for the same reason, and carries the distribution
      // with it: every recompute mirror needs to re-derive the odds, and they all
      // already hold the roll. The baseline the odds are measured against is
      // DERIVED from rA + rB + checkBonus in checkHitChance, never carried — see
      // the note there on why a stored copy goes stale on a reroll.
      ...(check.fickle ? {
        fickle: true,
        fickleDist: check.fickleDist ?? null,
        fickleRange: check.fickleRange ?? null,
      } : {}),
    };
  }

  const perTargetResults = (profile.perTarget ?? []).map((r) => flattenRow(r, kind));
  // HR-as-0: Attack honors two-weapon / hrAsZero grant (profile._summary.ignoreHR);
  // Skill/Spell damage carries ignoreHR = "no roll happened". effectiveHr zeroes
  // on the same condition (or a fumble).
  const attackIgnoreHR = !!profile._summary?.ignoreHR;
  // A Skill/Spell's summary ignoreHR is set only by ignore_hr (fixed damage).
  const effectiveHr = (attackIgnoreHR || check.isFumble) ? 0 : (check.hr ?? 0);
  // Representative in-flight reaction bonus for the headline breakdown — the
  // first hit target's per-target ops (e.g. Bite's grappled +50%). Folded into
  // base / baseParts / finalIfHit so the Damage Preview tooltip itemizes the
  // bonus and its "Final on hit" matches the actual per-target total instead of
  // omitting it. Per-target rows still carry their own exact numbers.
  // Fickle: take the FIRST row, hit or not. The headline is a preview of what the
  // action would do, and gating it on `hit` makes the printed range and element
  // change depending on whether anything landed — a hit/miss tell that survives
  // every display gate downstream, because it is baked into the number itself.
  const _fickleRep = !!check.fickle;
  const repReactionParts = (() => {
    for (const r of (profile.perTarget ?? [])) {
      if (!_fickleRep && !r.outcome?.hit) continue;
      const dmg = (r.effects ?? []).find((x) => x.type === "resource_delta" && x.valence === "harmful" && x.damageClass === "primary");
      if (dmg && Array.isArray(dmg.reactionParts) && dmg.reactionParts.length) return dmg.reactionParts;
    }
    return [];
  })();
  const reactionDelta = repReactionParts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  // Representative reaction ELEMENT override for the headline — a creature_will_deal_
  // damage reaction (Thermokinesis Fire/Ice, Tinkerer Infusions) can change the
  // in-flight element per-target. buildPerTarget stamps it on each hit row's primary
  // damage effect as `overrideElement`; the per-target rows + affinity already honor
  // it, but the headline `damage.element` was reading only the base/native element, so
  // the card + battle log still showed the base (e.g. "Elementaless"). Fold the first
  // hit target's override into the headline (uniform across hit targets, same as the
  // numeric repReactionParts fold above).
  const repOverrideElement = (() => {
    for (const r of (profile.perTarget ?? [])) {
      if (!_fickleRep && !r.outcome?.hit) continue;   // Fickle — see _fickleRep above
      const dmg = (r.effects ?? []).find((x) => x.type === "resource_delta" && x.valence === "harmful" && x.damageClass === "primary");
      if (dmg && dmg.overrideElement) return dmg.overrideElement;
    }
    return null;
  })();
  // Headline damage — run the SAME GM composition helper the per-target builder
  // uses, so the number on the Damage panel and the numbers on the target rows
  // can never disagree about what the GM set. `reactionDelta` stays outside the
  // override: it is what accepted reactions contributed, not part of the base
  // the GM is editing.
  // Read the GM damage inputs off the ar rather than taking a parameter: this
  // projection is called from several places (COMPUTE, the recompute) and the
  // actionResult always carries the override, so sourcing it here keeps the
  // headline in step with the per-target rows without threading an argument
  // through every caller.
  const _hlGmIn = gmDamageInput(baseAr?.gmOverride ?? null);
  const _hlVolley = prim.volley ?? null;
  const _hlGm = applyGmDamageInput(_hlGmIn, _hlVolley ? _hlVolley.ownBonus : (prim.damageBonus + prim.outgoingTotal), effectiveHr);
  if (_hlVolley) _hlGm.flat += _hlVolley.flatShare;
  const _hlVolleyParts = (_hlVolley && _hlVolley.flatShare !== _hlVolley.flatTotal)
    ? [{ source: volleyShareLabel(_hlVolley), amount: _hlVolley.flatShare - _hlVolley.flatTotal }] : [];
  const _hlBase = _hlGm.flat + reactionDelta;
  const _hlFinal = _hlGm.hr + _hlGm.flat + reactionDelta;
  const _gmIgnoreHr = _hlGmIn && _hlGmIn.useHR === false;
  const damageObj = hasDamage ? (kind === "Attack" ? {
    base: _hlBase,
    baseParts: [...(prim.baseParts ?? prim.outgoingParts ?? []), ..._hlVolleyParts, ...repReactionParts],
    // A GM-chosen element outranks a reaction's override, which otherwise sits
    // at the front of this ladder.
    element: _hlGmIn?.element ?? repOverrideElement ?? prim.overriddenElement ?? prim.nativeElement ?? prim.element,
    ignoreHR: attackIgnoreHR || _gmIgnoreHr,
    ...(profile._summary?.hrZeroReason ? { hrZeroReason: profile._summary.hrZeroReason } : {}),
    finalIfHit: _hlFinal,
  } : {
    base: _hlBase,
    baseParts: [...(prim.outgoingParts ?? []), ..._hlVolleyParts, ...repReactionParts],
    // Same element-read ladder as the Attack arm (overridden/native are undefined for
    // a spell → falls through to prim.element); aligned so the two arms can't drift.
    element: _hlGmIn?.element ?? repOverrideElement ?? prim.overriddenElement ?? prim.nativeElement ?? prim.element,
    resource: prim.resource,
    ignoreHR: !roll || _gmIgnoreHr,
    finalIfHit: _hlFinal,
  }) : null;

  // hitTokenUuids — for a Check, the hit rows; with NO Check, ALL action
  // targets (matches COMPUTE: no-Check skills auto-hit every target, even
  // pure-buff skills that produce zero per-target rows).
  // `outcome.hit` is null in pre-roll (kind "pending") where the legacy
  // `_parity.hit` was true (hit = !rolled); reconstruct that so pre-roll
  // hitTokenUuids stays identical.
  const rowHit = (r) => r.outcome?.hit ?? (r.outcome?.kind === "pending");
  const hitTokenUuids = check.required
    ? (profile.perTarget ?? []).filter(rowHit).map((r) => r.target.tokenUuid)
    : allTargets.map((t) => t.tokenUuid);

  return {
    roll,
    damageComputed: prim.damageBonus ?? 0,
    damage: damageObj ?? healingObj,
    hasDamage,
    hasHealing: !!healingObj,
    damageResource: prim.resource ?? "hp",
    perTargetResults,
    hitTokenUuids,
    // timed_strikes preview (Renzokuken): per-strike TRIGGER / otherwise values
    // and the fumble→perfect total, for the skill card's damage panel.
    timedStrikes: (profile.appliedEffects ?? []).find((e) => e?.type === "timed_strikes") ?? null,
    // No-Check effect-damage forecast (Rahu's Eclipse) — the skill card's Result section.
    effectDamagePreview: profile.effectDamage ?? null,
    cardDamagePreview: profile.cardDamagePreview ?? null,
  };
}

// ── Parity helper ────────────────────────────────────────────────────────────
// Compare a computed profile against a live COMPUTE `actionResult`. Returns
// { ok, diffs:[...] } focusing on the numbers that matter (check total, per-
// target hit/damage/affinity). Used by the verify-* harness, not the runtime.
export function diffProfileAgainstActionResult(profile, ar) {
  const diffs = [];
  const push = (path, a, b) => { if (a !== b) diffs.push({ path, profile: a, actionResult: b }); };

  if (ar?.roll && profile.check?.required) {
    push("check.total", profile.check.total, ar.roll.total);
    push("check.hr", profile.check.hr, ar.roll.hr);
    push("check.isCrit", !!profile.check.isCrit, !!ar.roll.isCrit);
    push("check.isFumble", !!profile.check.isFumble, !!ar.roll.isFumble);
  }

  // Flatten the profile through the SAME flattenRow the runtime uses, then compare
  // to the live ar rows. Profile + ar are independent computations, so this still
  // catches compute/projection drift; flatten-logic correctness is covered by the
  // dedicated synthetic regression test (_parity-flattenrow).
  const kind = profile.action?.kind ?? ar?.kind ?? "Skill";
  const arRows = ar?.perTargetResults ?? [];
  const byUuid = new Map();
  for (const r of profile.perTarget ?? []) byUuid.set(r.target.actorUuid, flattenRow(r, kind));
  push("perTarget.count", (profile.perTarget ?? []).length, arRows.length);
  for (const r of arRows) {
    const p = byUuid.get(r.actorUuid);
    if (!p) { diffs.push({ path: `perTarget[${r.name}]`, profile: "MISSING", actionResult: "present" }); continue; }
    push(`perTarget[${r.name}].hit`, !!p.hit, !!r.hit);
    if (typeof r.damage === "number") push(`perTarget[${r.name}].damage`, p.damage, r.damage);
    if (typeof r.rawDamage === "number") push(`perTarget[${r.name}].rawDamage`, p.rawDamage, r.rawDamage);
    if (r.affinity) push(`perTarget[${r.name}].affinity`, p.affinity, r.affinity);
    if (typeof r.grantAmount === "number") push(`perTarget[${r.name}].grantAmount`, p.grantAmount, r.grantAmount);
  }
  return { ok: diffs.length === 0, diffs };
}

// ── Action view from a live actionResult ─────────────────────────────────────
// Reconstruct the runtime `view` (kind + effect_table + fire_points + source)
// from an `ar` so a re-derivation (recomputeActionProfile, card-mutations'
// per-target redirect re-derive) can run through buildPerTarget. Attack has no
// item view (its primary comes from the weapon snapshot on the ar); Skill/Spell
// rebuild from the skill item. Single source for this logic (was duplicated in
// card-mutations.rederiveTargetRow).
export async function buildActionViewFromAr(ar) {
  const isAttack = String(ar?.kind ?? "").toLowerCase() === "attack";
  if (isAttack) {
    return { kind: "Attack", check_mode: "opposed", effect_table: {}, fire_points: {}, source: null };
  }
  const skill = ar?.skillUuid ? await fromUuid(ar.skillUuid).catch(() => null) : null;
  if (ar?.skillUuid && !skill) console.warn(`action-profile: skill ${ar.skillUuid} did not resolve — action keywords (Massive etc.) read as none`);
  if (skill) {
    const sr = await import("./skill-recipes.js");
    return sr.getRuntimeActionView(skill);
  }
  return { kind: ar?.kind ?? "Skill", effect_table: {}, fire_points: {}, source: null };
}

// The action's inherent keyword set, from the SAME sources buildPerTarget folds
// (collectActionKeywords over the action view, the weapon snapshot for an Attack,
// and the attacker's AE-granted outgoing keywords — what describePrimary unions).
// For callers outside the per-target loop that must agree with it: CONFIRM deals
// the Massive join card from this, so a Massive weapon or an AE-granted Massive
// deals cards exactly when the damage divides.
export async function actionKeywordsForActionResult(ar) {
  if (!ar) return [];
  const view = await buildActionViewFromAr(ar);
  const kind = view?.kind ?? ar?.kind ?? "Skill";
  let liveAttacker = null;
  const attackerRef = ar.attackerActorRef ?? ar.attacker?.actorUuid ?? null;
  try { liveAttacker = attackerRef ? await fromUuid(attackerRef) : null; } catch (_) { liveAttacker = null; }
  const primaryKeywords = [...new Set([...parseActionKeywords(view), ...aeOutgoingActionKeywords(liveAttacker)])];
  return collectActionKeywords({ view, weapon: ar.weapon ?? null, kind, primary: { keywords: primaryKeywords } });
}

// ── Public: recomputeActionProfile ───────────────────────────────────────────
// The SINGLE post-decision recompute entrypoint. Re-derives the per-target rows
// (+ headline damage / hitTokenUuids) for a (possibly mutated) target set with
// the accepted reactions folded in — all through buildPerTarget, so there is no
// separate overlay math. Used by BOTH the action-card preview recompute AND the
// CONFIRM recompute, replacing the computeSenderDamageBonuses +
// recomputePerTargetDamages two-step.
//
// `targets` = the post-mutation target list (redirect / add_target applied);
// defaults to ar.targets. Each is re-snapshotted from its live token so
// buildPerTarget sees full affinity/condition/defense data even if the ar entry
// was slim; the `redirectedFrom` swap marker is preserved across the re-snapshot
// and re-attached to the flat output rows. `acceptedReactions` are the accepted
// card-reaction candidates (their appliesToTargetUuids should already be refreshed
// via skill-effects.refreshReactionSubjects). Returns the projected delta
// (perTargetResults, damage, hitTokenUuids, …) or null on hard failure.
export async function recomputeActionProfile({ ar, targets = null, acceptedReactions = null, round = 0, attackMode = null, accuracyOverride = null, grantOverride = null, defenseOverrides = null, damageOverrides = null, gmHitOverrides = null, gmDamage = null, withProfile = false } = {}) {
  if (!ar) return null;
  try {
    // A GM-forced verdict is decided inside buildPerTarget (so damage derives
    // with it). The post-hoc re-apply loops below rewrite `hit` for every row
    // they touch, which would silently undo that — so they consult this and
    // leave forced slots' verdict/damage alone.
    const gmForcedHit = (row) => !!(gmHitOverrides && row?.tokenUuid && row.tokenUuid in gmHitOverrides);
    const srcTargets = Array.isArray(targets) ? targets : (Array.isArray(ar.targets) ? ar.targets : []);
    const snaps = [];
    for (const t of srcTargets) {
      let snap = null;
      try {
        const tok = t?.tokenUuid ? await fromUuid(t.tokenUuid).catch(() => null) : null;
        snap = tok ? snapshotTargetForToken(tok) : null;
      } catch { snap = null; }
      if (!snap) snap = t;
      // addedVia rides along too: the Massive +1 DEF tells an ORIGINAL target from a joiner by it.
      // shieldedVia rides along as well: Massive does not count a shield's phantasm as a share slot.
      snaps.push((t?.redirectedFrom || t?.addedVia || t?.shieldedVia)
        ? { ...snap, ...(t.redirectedFrom ? { redirectedFrom: t.redirectedFrom } : {}), ...(t.addedVia ? { addedVia: t.addedVia } : {}), ...(t.shieldedVia ? { shieldedVia: t.shieldedVia } : {}) }
        : snap);
    }
    const view = await buildActionViewFromAr(ar);
    const dice = (ar.roll && typeof ar.roll.rA === "number") ? { rA: ar.roll.rA, rB: ar.roll.rB } : null;
    const profile = await computeActionProfile({
      view, ar, attacker: ar.attacker, weapon: ar.weapon ?? null,
      targets: snaps, dice,
      // Re-thread the free-action grant (High Speed +SL, Blazing Sweep's -50%
      // repeat, …) so the rebuilt per-target rows fold its check + damage bonus
      // exactly as COMPUTE did. Without it the recompute reverts each target's
      // damage to the un-granted base (header keeps the COMPUTE value, so only
      // the per-target rows drift) and its hit/miss to the un-granted total.
      // Re-derives from the same dice, so the grant folds once — no double-count.
      ctx: { damageOverrides, round: ar.round ?? round ?? 0, attackMode: attackMode ?? ar.attackMode ?? null, grant: ar.freeActionGrant ?? null, doubleOrNothing: !!ar.doubleOrNothing },
      acceptedReactions, accuracyOverride, gmHitOverrides, gmDamage, defenseOverrides,
    });
    const delta = projectProfileToActionResult(profile, ar, snaps);
    // The random-target Chain preview (chain-preview.js) reads each row's primary
    // damage effect (`outgoing` / `preAffinity` / `value` / `breakdown`), which the
    // flat rows do not carry. Off by default; the card's wire projection drops `_profile`.
    if (withProfile && delta) delta._profile = profile;
    if (Array.isArray(delta?.perTargetResults)) {
      for (let i = 0; i < delta.perTargetResults.length; i++) {
        const rf = snaps[i]?.redirectedFrom;
        if (rf) delta.perTargetResults[i].redirectedFrom = rf;
      }
    }
    // Accuracy override (adjust_accuracy / Crossfire): card-mutations rewrote the
    // effective Accuracy total and recomputed hit/miss, but buildPerTarget rebuilds
    // hit/miss from the ORIGINAL roll. Re-apply the override on the rebuilt rows so
    // a "set 0 → all miss" survives the recompute (the old overlay preserved it by
    // skipping misses). Mirrors card-mutations.applyAdjustAccuracyMutation.
    // `ar.roll` gate: an accuracy override can only exist for an action that had a
    // check (its producers all bail on a null roll). Guard here too so a no-check
    // auto-hit action can never have its guaranteed hits recomputed against defense.
    if (ar.roll && accuracyOverride && Array.isArray(delta?.perTargetResults)) {
      const isCrit = !!ar.roll?.isCrit;
      const newTotal = Number(accuracyOverride.to ?? 0);
      const newHits = [];
      for (const row of delta.perTargetResults) {
        // GM-forced slot: the verdict is already final and its damage was
        // derived under that verdict. Keep both; only contribute to the hit list.
        if (gmForcedHit(row)) {
          if (row.hit && row.tokenUuid) newHits.push(row.tokenUuid);
          continue;
        }
        const def = Number(row.defense ?? 10);
        const newHit = decideHit(ar.roll, newTotal, def);   // shared hit rule
        row.hit = newHit;
        row.crit = isCrit && newHit;
        row.rawDamage = newHit ? row.rawDamage : 0;
        row.damage = newHit ? row.damage : 0;
        row.accuracyBlocked = !newHit;
        // Fickle: the shown odds move with the boosted total, or the row would
        // keep advertising the pre-reaction chance.
        const newChance = checkHitChance(ar.roll, newTotal, def);
        if (newChance == null) delete row.hitChance; else row.hitChance = newChance;
        if (newHit && row.tokenUuid) newHits.push(row.tokenUuid);
      }
      delta.hitTokenUuids = newHits;
    }
    // Defense override (adjust_defense reaction, e.g. Verónica "+2 DEF when targeted"):
    // card-mutations bumped a target's OWN defense, but buildPerTarget rebuilt hit/miss
    // from the target's NATIVE defense. Re-apply each overridden target's defense and
    // re-evaluate ITS hit against the effective total (the accuracyOverride total when
    // one is also in play, else the roll total). PER-TARGET, so it runs AFTER the
    // action-wide accuracy loop and only touches the overridden slots. Mirrors the
    // accuracyOverride re-apply above. defenseOverrides: [{ tokenUuid, actorUuid, from, to, via }].
    if (ar.roll && Array.isArray(defenseOverrides) && defenseOverrides.length && Array.isArray(delta?.perTargetResults)) {
      const isCrit = !!ar.roll?.isCrit;
      const effTotal = Number(accuracyOverride?.to ?? ar.roll?.total ?? 0);
      let flipped = false;
      for (const row of delta.perTargetResults) {
        const ov = defenseOverrides.find((o) =>
          (o.tokenUuid && o.tokenUuid === row.tokenUuid) || (o.actorUuid && o.actorUuid === row.actorUuid));
        if (!ov) continue;
        const newDef = Number(ov.to);
        row.defense = newDef;
        row.defenseOverride = { from: ov.from, to: ov.to, via: ov.via, reactorName: ov.reactorName ?? null };
        flipped = true;
        // GM-forced slot: adopt the new DEF for display, but the verdict stays
        // the GM's — a hand-set defense must not re-derive away a forced hit.
        if (gmForcedHit(row)) continue;
        const newHit = decideHit(ar.roll, effTotal, newDef);   // shared hit rule
        row.hit = newHit;
        row.crit = isCrit && newHit;
        row.rawDamage = newHit ? row.rawDamage : 0;
        row.damage = newHit ? row.damage : 0;
        // Fickle: re-derive against the RAISED defence (see the accuracy twin).
        const newChance = checkHitChance(ar.roll, effTotal, newDef);
        if (newChance == null) delete row.hitChance; else row.hitChance = newChance;
      }
      // Rebuild the hit list from the final per-target state (covers a +DEF miss).
      if (flipped) delta.hitTokenUuids = delta.perTargetResults.filter((r) => r.hit && r.tokenUuid).map((r) => r.tokenUuid);
    }
    // Incoming-damage override (adjust_damage reaction, e.g. Ninja Log "reduce to
    // 0"): card-mutations soaked a target's OWN incoming damage, but buildPerTarget
    // rebuilt the damage from the roll/profile. Re-apply each overridden slot's op(s)
    // on the rebuilt damage so the soak survives the recompute. PER-TARGET; runs
    // AFTER the defense re-apply (which finalizes hit/miss). Mirrors defenseOverrides.
    // damageOverrides: [{ tokenUuid, actorUuid, from, to, op, amount, ops, via, reactorName }].
    if (Array.isArray(damageOverrides) && damageOverrides.length && Array.isArray(delta?.perTargetResults)) {
      for (const row of delta.perTargetResults) {
        const ov = damageOverrides.find((o) =>
          (o.tokenUuid && o.tokenUuid === row.tokenUuid) || (o.actorUuid && o.actorUuid === row.actorUuid));
        if (!ov) continue;
        const oldDmg = Math.max(0, Number(row.damage ?? 0) || 0);
        // Apply EVERY accepted incoming-damage op IN ORDER — two reductions on one
        // target must BOTH survive the rebuild (a single op dropped every earlier
        // source). Fall back to the legacy single op/amount when `ops` is absent.
        const ops = Array.isArray(ov.ops) && ov.ops.length
          ? ov.ops
          : [{ op: ov.op ?? "set", amount: ov.amount ?? 0 }];
        let d = oldDmg;
        // "percent" already joined the damage-reduction % family in buildPerTarget.
        for (const o of ops) { if (String(o.op) === "percent" || String(o.op) === "reduce") continue; d = applyAdjustOp(d, String(o.op ?? "set"), Number(o.amount) || 0); }
        const newDmg = Math.max(0, Math.floor(d));
        let newRaw = Math.max(0, Number(row.rawDamage ?? 0) || 0);
        if (newDmg <= 0) newRaw = 0;
        else if (oldDmg > 0) newRaw = Math.max(0, Math.floor(newRaw * (newDmg / oldDmg)));
        row.damage = newDmg;
        row.rawDamage = newRaw;
        row.damageOverride = { from: oldDmg, to: newDmg, ops, via: ov.via, reactorName: ov.reactorName ?? null };
      }
    }
    // Grant override (adjust_grant reaction, e.g. Cognitive Focus "+SL×2 healing to
    // my focus"): card-mutations boosted the matching targets' grant amount, but
    // buildHealPerTarget rebuilt it from the BASE formula (no longer carries a
    // standing per-target bonus). Re-apply each token's op on the rebuilt amount so
    // the boost survives the recompute. Mirrors the accuracyOverride re-apply above.
    if (grantOverride?.perToken && Array.isArray(delta?.perTargetResults)) {
      for (const row of delta.perTargetResults) {
        if (typeof row.grantAmount !== "number") continue;
        const ov = grantOverride.perToken[row.tokenUuid];
        if (!ov) continue;
        // Re-run EVERY boost IN ORDER (two adjust_grant on one target both survive);
        // fall back to the legacy single op/value when `ops` is absent.
        const ops = Array.isArray(ov.ops) && ov.ops.length
          ? ov.ops
          : [{ op: ov.op, value: ov.value, round: ov.round }];
        let g = row.grantAmount;
        for (const o of ops) g = applyGrantAdjust(g, { op: o.op, value: o.value, round: o.round });
        row.grantAmount = Math.max(0, g);
      }
    }
    return delta;
  } catch (e) {
    warn("recomputeActionProfile threw", e);
    return null;
  }
}
