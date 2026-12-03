/**
 * Spell Mimic — the rules, as pure functions (no Foundry). Approved on the Chimerist mockup v1-v3 (2026-12-03).
 * ---------------------------------------------------------------------------
 * A Chimerist learns a spell it sees a creature cast. Our monsters' spells are tuned well above the core book's
 * (level 40+: about 1.6x), so a learned spell is never a straight copy: it is RE-PRICED as a player spell by the
 * Mimic Tiers below (Rule 1). It keeps the spell's name, element, targets, animation and ONE status rider; damage,
 * MP and the Check come from the table. Status-only spells become a Curse (10 MP). Spells with neither need a
 * hand-made profile (Rule 6) before they can be learned.
 *
 * What can be learned is decided per monster action by the Learnable flag (Rule 2):
 *   flags["fabula-ultima-companion"].mimic = { mode: "auto" | "learnable" | "not", profile?: {...} }
 *   auto (default, also when the flag is absent): a Spell is learnable; a Skill or Attack is not.
 *   learnable: opt a Skill in (Volt Stinger). not: never (boss gimmicks, story mechanics).
 *   profile: { tier, cost, damage, status, text, keep?, legacy?, support?, slots?, spare? } overrides the converter (hand-made copies,
 *   approved per spell on the wave 4 review page): keep = the monster's effect labels the copy keeps (their chain steps,
 *   pools and reactions come along); legacy = keep the item's own on-hit effect table and effects (Sleep, Float);
 *   support = an ally spell (no Check, no ⚡ offensive mark); slots = memory slots when not the tier's (Death Gaze 2);
 *   spare = NPC ranks the kept damage rows skip (Gravis Alta ["champion"]).
 * Riders are capped on the copy (user 12-03, review page C): 50% on a damage spell; 25% for hard control or any rider on an
 * every-enemy spell; a Curse on one target keeps its own chance (the status is the whole spell).
 *
 * Learning rolls 【INS + WLP】 against a DL set by the creature's level against the learner's (Rule 3).
 * Memory: up to SL + 2 spells, +2 per Chimeric Mastery; an Ultimate (every-enemy) spell takes 2 slots (Rule 5).
 */

export const MODULE_ID = "fabula-ultima-companion";
export const FLAG = "mimic";

// ── Species ────────────────────────────────────────────────────────────────
/** Learnable with Spell Mimic alone (core book). */
export const BASE_SPECIES = Object.freeze(["beast", "monster", "plant"]);
/** Unlocked two at a time by Chimeric Mastery. */
export const MASTERY_SPECIES = Object.freeze(["construct", "demon", "elemental", "undead"]);
export const speciesKey = (s) => String(s ?? "").trim().toLowerCase();

/** "base" | "mastery" | "never" for a creature's species text. */
export function speciesGroup(species) {
  const k = speciesKey(species);
  if (BASE_SPECIES.includes(k)) return "base";
  if (MASTERY_SPECIES.includes(k)) return "mastery";
  return "never";
}

/** May a learner with these unlocked Mastery species learn from this species? */
export function speciesAllowed(species, masterySpecies = []) {
  const k = speciesKey(species);
  if (BASE_SPECIES.includes(k)) return true;
  return MASTERY_SPECIES.includes(k) && masterySpecies.map(speciesKey).includes(k);
}

// ── Memory ─────────────────────────────────────────────────────────────────
export const TIER = Object.freeze({ LESSER: "Lesser", STANDARD: "Standard", GREATER: "Greater", ULTIMATE: "Ultimate", CURSE: "Curse" });
export const slotsOf = (tier) => (tier === TIER.ULTIMATE ? 2 : 1);
/** The memory limit: SL + 2, +2 per Chimeric Mastery taken; 0 without Spell Mimic. */
export const capFor = (spellMimicLevel, masteryCount = 0) =>
  (Number(spellMimicLevel) > 0 ? Number(spellMimicLevel) + 2 + 2 * Math.max(0, Number(masteryCount) || 0) : 0);

// ── The learning check ─────────────────────────────────────────────────────
/** DL by the creature's level against the learner's: same or lower 10, 1-9 higher 13, 10-19 higher 16, 20+ higher 19. */
export function dlFor(creatureLevel, learnerLevel) {
  const gap = (Number(creatureLevel) || 0) - (Number(learnerLevel) || 0);
  return gap <= 0 ? 10 : gap < 10 ? 13 : gap < 20 ? 16 : 19;
}
/** Chance (0-100) that dA + dB reaches the DL; doubles of 6+ always pass (a critical). */
export function passOdds(dieA, dieB, dl) {
  let n = 0;
  for (let a = 1; a <= dieA; a++) for (let b = 1; b <= dieB; b++) if (a + b >= dl || (a === b && a >= 6)) n++;
  return Math.round((n / (dieA * dieB)) * 100);
}

// ── Reading a monster action ───────────────────────────────────────────────
/** "30 MP" → { mp: 30, perT: false }; "10 x T MP" → { mp: 10, perT: true }; no MP → { mp: 0 }. */
export function parseCost(cost) {
  const s = String(cost ?? "");
  const m = s.match(/(\d+)\s*(x\s*T\s*)?MP/i);
  return { mp: m ? Number(m[1]) : 0, perT: !!(m && m[2]) };
}
/** "one" | "multi" | "all" | "self" from the skill_target text. */
export function shapeOf(target) {
  const t = String(target ?? "").toLowerCase();
  if (/\ball\b|every|any number/.test(t)) return "all";
  if (/up to|three|\b3\b|two|\b2\b/.test(t)) return "multi";
  if (/self/.test(t)) return "self";
  return "one";
}
const live = (table) => Object.entries(table ?? {}).filter(([, r]) => r && !r.$deleted);
/** The status riders: effect_table rows that apply an AE, in row order. */
export function statusRows(props) {
  return live(props?.effect_table)
    .filter(([, r]) => r.effect_kind === "apply_ae" && String(r.ae_template_ref ?? "").trim())
    .map(([key, r]) => ({ key, label: String(r.effect_label ?? ""), status: String(r.ae_template_ref).trim() }));
}
const dmgText = (props) => String(props?.damage_bonus ?? "").trim();
export const dealsDamage = (props) => { const d = dmgText(props); return d !== "" && d !== "0" && !!String(props?.type_damage ?? "").trim(); };

/** The Learnable flag on an item (live document or data); absent = auto. */
export function mimicFlagOf(item) {
  const f = item?.flags?.[MODULE_ID]?.[FLAG] ?? {};
  const mode = ["auto", "learnable", "not"].includes(f.mode) ? f.mode : "auto";
  return { mode, profile: f.profile && typeof f.profile === "object" ? f.profile : null };
}

// ── The Mimic Tiers (Rule 1) ───────────────────────────────────────────────
// By the monster spell's MP and targets. PC references: book Breath (Lesser), Fulgur (Standard), Hina's Iceberg
// (Greater, one), Glacies (Standard, up to three), Glacies Finis (Greater, up to three); Ultimate sits under Volcano.
const TABLE = Object.freeze({
  one:   [{ tier: TIER.LESSER, cost: "5 MP", hr: 10 }, { tier: TIER.STANDARD, cost: "10 MP", hr: 15 }, { tier: TIER.GREATER, cost: "20 MP", hr: 25 }],
  multi: [{ tier: TIER.STANDARD, cost: "10 x T MP", hr: 15 }, { tier: TIER.STANDARD, cost: "10 x T MP", hr: 15 }, { tier: TIER.GREATER, cost: "30 x T MP", hr: 35 }],
  all:   [{ tier: TIER.ULTIMATE, cost: "40 MP", hr: 20 }, { tier: TIER.ULTIMATE, cost: "40 MP", hr: 20 }, { tier: TIER.ULTIMATE, cost: "40 MP", hr: 20 }],
});
const band = (mp) => (mp <= 5 ? 0 : mp <= 15 ? 1 : 2);

/**
 * Can this monster action be learned, and as what?
 * @param {object} item     the monster's action item (live or data): props + flags
 * @param {string} species  the creature's species
 * @returns {{ learnable: boolean, reason?: string, kind?: "damage"|"status"|"profile", tier?, cost?, hr?, status?, slots?, group }}
 *   reason when not: "flag_not" | "humanoid" | "not_a_spell" | "self_only" | "needs_profile" | "no_effect"
 */
export function classify(item, species) {
  const p = item?.system?.props ?? item?.props ?? {};
  const { mode, profile } = mimicFlagOf(item);
  const group = speciesGroup(species);
  const no = (reason) => ({ learnable: false, reason, group });
  if (mode === "not") return no("flag_not");
  if (group === "never") return no("humanoid");
  if (mode === "auto" && String(p.skill_type ?? "") !== "Spell") return no("not_a_spell");
  if (profile) {
    const tier = profile.tier || TIER.CURSE;
    const slots = Number(profile.slots) > 0 ? Number(profile.slots) : slotsOf(tier);
    return { learnable: true, kind: "profile", tier, cost: profile.cost || "10 MP", hr: profile.damage ?? null, status: profile.status ?? "", slots, group, profile };
  }
  const shape = shapeOf(p.skill_target);
  if (shape === "self") return no("self_only");
  const riders = statusRows(p);
  if (dealsDamage(p)) {
    const t = TABLE[shape][band(parseCost(p.cost).mp)];
    return { learnable: true, kind: "damage", tier: t.tier, cost: t.cost, hr: t.hr, status: riders[0]?.status ?? "", slots: slotsOf(t.tier), group };
  }
  if (riders.length) {
    // Curse XL-style spells naming two statuses keep both (Rule 4); everything else keeps one.
    const two = riders.length > 1 && /\bXL\b/.test(String(item?.name ?? ""));
    return { learnable: true, kind: "status", tier: TIER.CURSE, cost: shape === "one" ? "10 MP" : "10 x T MP", hr: null,
      status: riders.slice(0, two ? 2 : 1).map((r) => r.status).join(" + "), slots: 1, group };
  }
  return no("needs_profile");
}

/** A stable key for "this spell from this creature kind": the source item name, normalised. */
export const spellKey = (name) => String(name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "");

// ── Building the learned copy (props only; the caller creates the Item) ────
/**
 * The props of the Chimerist's copy. Starts from the monster's props (name, element, targets, animation, range,
 * duration stay) and re-prices: tier MP, tier damage, Check = the learner's Spell Mimic pair with no bonus, against
 * MDEF. Keeps the status rider row(s) the verdict names and the reaction rows that fire them; drops every other
 * effect, reaction, keyword and on-activate hook (extra damage, drains, summons, formulas that read the caster).
 * @param {object} sourceProps  the monster item's system.props
 * @param {object} verdict      classify()'s result (learnable)
 * @param {{ attr1: string, attr2: string, description: string }} opts
 */
const RIDER_TARGETS = new Set(["hit_action_targets", "action_targets"]);

// ── Rider caps (user 12-03) ────────────────────────────────────────────────
export const HARD_CONTROL = Object.freeze(["Petrify", "Paralyzed", "Charmed", "Sleep", "Zombie", "Turbulence"]);
/**
 * The most a learned copy's status may land, in %; null = no cap (a one-target Curse, an ally spell).
 * @param {{ tier: string, shape: string, status: string, support?: boolean }} a
 */
export function riderCap({ tier, shape, status, support = false }) {
  if (support) return null;
  const hard = HARD_CONTROL.includes(String(status ?? "").trim());
  if (tier === TIER.CURSE && shape === "one") return null;
  if (hard || shape === "all") return 25;
  return 50;
}
/** The capped chance field: blank (= 100) becomes the cap, a number is min'ed, a formula is wrapped. */
export function capChance(chance, cap) {
  if (cap == null) return chance;
  const c = String(chance ?? "").trim();
  if (c === "") return String(cap);
  if (/^\d+(\.\d+)?$/.test(c)) return String(Math.min(Number(c), cap));
  return `min(${cap}, ${c})`;
}

/** The legacy on-hit table with its percent capped (Turbulence Wind 25%). */
function legacyCapped(table, cap) {
  const out = JSON.parse(JSON.stringify(table ?? {}));
  if (cap == null) return out;
  for (const r of Object.values(out)) if (r && typeof r === "object" && r.$deleted !== true) {
    const p = Number(r.active_effect_percent);
    r.active_effect_percent = String(Number.isFinite(p) && String(r.active_effect_percent ?? "").trim() !== "" ? Math.min(p, cap) : cap);
  }
  return out;
}

/** A hand profile's kept labels plus everything they reach: chain steps and labels used as a target pool. */
export function keptClosure(effectTable, keep = []) {
  const rows = live(effectTable);
  const byLabel = new Map(rows.map(([, r]) => [String(r.effect_label ?? "").trim(), r]));
  const out = new Set();
  const todo = [...keep].map((l) => String(l).trim()).filter(Boolean);
  while (todo.length) {
    const l = todo.pop();
    if (out.has(l) || !byLabel.has(l)) continue;
    out.add(l);
    const r = byLabel.get(l);
    for (const step of String(r.chain_steps ?? "").split(",").map((x) => x.trim()).filter(Boolean)) todo.push(step);
    for (const f of ["target_ref", "pool_ref", "source_ref"]) { const v = String(r[f] ?? "").trim(); if (byLabel.has(v)) todo.push(v); }
  }
  return out;
}

export function buildCopyProps(sourceProps, verdict, { attr1 = "INS", attr2 = "WLP", description = "" } = {}) {
  const src = JSON.parse(JSON.stringify(sourceProps ?? {}));
  const keepStatus = new Set(String(verdict.status ?? "").split(" + ").map((s) => s.trim()).filter(Boolean));
  const prof = verdict.kind === "profile" ? (verdict.profile ?? {}) : {};
  const handKept = keptClosure(src.effect_table, Array.isArray(prof.keep) ? prof.keep : []);
  const effects = {};
  const keptLabels = new Set();
  const shape = shapeOf(src.skill_target);
  const capFor_ = (status) => riderCap({ tier: verdict.tier, shape, status, support: prof.support === true });
  const spare = (Array.isArray(prof.spare) ? prof.spare : []).map((r) => String(r).trim().toUpperCase().replace(/\s+/g, "_")).filter(Boolean);
  for (const [k, r] of live(src.effect_table)) {
    const lbl = String(r.effect_label ?? "").trim();
    const rider = r.effect_kind === "apply_ae" && keepStatus.has(String(r.ae_template_ref ?? "").trim());
    if (!(rider || handKept.has(lbl)) || keptLabels.has(r.effect_label)) continue;
    // A kept rider lands on what the learned spell hits: the copy rolls its own Check against MDEF and carries no save
    // row or pool row of the monster's, so "save_failed_targets" / a dropped pool would leave it with no one to hit
    // (wave 4 fix: Charm, Stone Gaze, Zombie Plague, Bile Spew, Terror Gaze, Blazing Tether). Hand-kept rows keep theirs.
    let row = rider && !handKept.has(lbl) && !RIDER_TARGETS.has(String(r.target_ref ?? "").trim()) ? { ...r, target_ref: "hit_action_targets" } : r;
    // Cap the rider (a critical-only rider, Lux Finis' Opportunity, keeps its own gate and chance).
    if (rider && !handKept.has(lbl) && !/\bCRIT\b/.test(String(r.condition_formula ?? ""))) {
      const cap = capFor_(String(r.ae_template_ref ?? "").trim());
      if (cap != null) row = { ...row, ae_chance_percent: capChance(r.ae_chance_percent, cap) };
    }
    // Spared ranks: a kept damage row is evaluated per target, and an amount of 0 skips that target.
    if (spare.length && handKept.has(lbl) && r.effect_kind === "deal_damage" && String(r.damage_amount ?? "").trim()) {
      row = { ...row, damage_amount: `(${r.damage_amount}) * (1 - ${spare.map((x) => `RANK_IS_${x}`).join(" - ")})` };
    }
    effects[k] = row;
    keptLabels.add(r.effect_label);
  }
  const reactions = {};
  for (const [k, r] of live(src.reaction_config_table)) {
    if (keptLabels.has(r.reaction_effect_ref)) reactions[k] = { ...r, reaction_source_skill: src.name ?? r.reaction_source_skill };
  }
  const damaging = verdict.hr != null && verdict.hr !== "";
  const support = prof.support === true;
  const out = {
    ...src,
    skill_type: "Spell",
    action_command: "spell",
    class: "Chimerist",
    cost: verdict.cost,
    damage_bonus: damaging ? String(verdict.hr) : "",
    type_damage: damaging ? src.type_damage : "",
    check_bonus: "0",
    rolled_atr1: attr1,
    rolled_atr2: attr2,
    defense_target_type: support ? "" : "mdef",
    isOffensiveSpell: !support,
    isCheck: !support,
    isHeroic: false,
    isReaction: Object.keys(reactions).length > 0,
    effect_table: effects,
    reaction_config_table: reactions,
    action_keywords: "",
    // CSB's legacy "copy the item's own effect onto the target" table: the rider above is the only effect a copy applies
    active_effect_config_table: prof.legacy === true ? legacyCapped(src.active_effect_config_table, capFor_(prof.status)) : {},
    on_activate_effect_ref: keptLabels.has(src.on_activate_effect_ref) ? src.on_activate_effect_ref : "",
    level: 1,
    max_level: 1,
    description,
  };
  delete out.uuid; delete out.id;
  return out;
}
