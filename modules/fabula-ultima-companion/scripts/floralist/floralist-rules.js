/**
 * Floralist (Natural Fantasy Atlas) — pure rules: the 20 magiseeds, the garden state, the rows each Growth Clock section runs.
 * ---------------------------------------------------------------------------
 * Plan page r8 (all approved): https://claude.ai/artifact/AH9w3VgMEHnmisSMK2QWL4. Book text (the seed rows' `text`) is
 * word for word; it is what the Garden panel shows.
 * State lives on the Floralist actor: flags[NS].garden = { seed, t, thumbSpent, pick: { <seedId>: element }, combatId }
 * plus two numbers formulas can read: FLAG_GARDEN_T (garden_t) and FLAG_GARDEN_SEEDED (garden_seeded).
 * Discovered seeds = the ENABLED "Magiseed: <name>" effects on Chloromancy (a Level Up per-level choice).
 */
export const NS = "fabula-ultima-companion";
export const CHLORO = "Chloromancy";
export const DISCOVER_PREFIX = "Magiseed: ";
export const AURA_PREFIX = "Garden: ";
export const RETYPE_PREFIX = "Garden Bloom: ";

const AFF = { physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 };
const resist = (...els) => els.map((e) => ({ key: `affinity_${AFF[e]}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }));
const immune = (...sts) => sts.map((s) => ({ key: `condition_${s}`, mode: 5, priority: 20, value: "IM" }));
const step = (...ats) => ats.map((a) => ({ key: `${a}_current`, mode: 2, priority: 1, value: "2" }));

// rows: { lo, hi, text (book), end: has an "at the end of your turn" effect }
const R = (lo, hi, text) => ({ lo, hi, text, end: /at the end of your turn/i.test(text) });
export const SEEDS = [
  { id: "s-narc", name: "Arctic Narcissus", col: "#9fd6ff", kind: "aura", els: ["earth", "ice"], line: "It stubbornly survives in frozen territories.",
    rows: [R(0, 1, "You are Resistant to earth and ice damage."), R(2, 3, "You and your allies present on the scene are Resistant to earth and ice damage.")] },
  { id: "s-chrys", name: "Blazing Chrysanthemum", col: "#ff8a3c", kind: "type", types: ["earth", "fire"], line: "Its thick petals resemble an erupting volcano.",
    rows: [R(1, 3, "At the end of your turn, choose earth or fire. Until you use this effect again or this magiseed is no longer in your garden, all damage dealt by you and every ally present on the scene becomes the chosen type, its type cannot change, and it ignores Resistances.")] },
  { id: "s-dahlia", name: "Desert Dahlia", col: "#ffb35c", kind: "aura", els: ["air", "fire"], line: "A tenacious plant, it doesn't fear the dryness of dunes.",
    rows: [R(0, 1, "You are Resistant to air and fire damage."), R(2, 3, "You and your allies present on the scene are Resistant to air and fire damage.")] },
  { id: "s-ginkgo", name: "Golden Ginkgo", col: "#ffd34a", kind: "heal", res: "mp", cure: ["Dazed", "Enraged", "Shaken"], line: "Its vibrantly colored leaves represent tenacity.",
    rows: [R(1, 1, "At the end of your turn, you and every ally you can see recover from dazed, enraged, and shaken."), R(2, 3, "At the end of your turn, you and every ally you can see recover an amount of Mind Points equal to 5 + your Skill Level in Chloromancy.")] },
  { id: "s-aspho", name: "Grave Asphodel", col: "#b48cff", kind: "status", status: "Shaken", el: "dark", line: "Solemn and elegant, it embodies death's ineluctability.",
    rows: [R(1, 1, "At the end of your turn, you may choose an enemy you can see. If you do, that enemy suffers shaken."), R(2, 2, "At the end of your turn, every enemy you can see suffers shaken."), R(3, 3, "At the end of your turn, you deal an amount of dark damage equal to 15 + your Skill Level in Chloromancy to each enemy you can see who is suffering from shaken.")] },
  { id: "s-iris", name: "Hermit Iris", col: "#8fa6ff", kind: "iris", line: "Its leaves carry whispers of ancient knowledge.",
    rows: [R(1, 1, "At the end of your turn, choose an enemy you can see. The Game Master reveals its Level, Rank, Species, maximum Hit Points, maximum Mind Points, Traits, Attributes, Defense, and Magic Defense."), R(2, 3, "At the end of your turn, choose an enemy you can see. The Game Master reveals its Level, Rank, Species, maximum Hit Points, maximum Mind Points, Traits, Attributes, Defense, Magic Defense, and Affinities.")] },
  { id: "s-hook", name: "Hookleaf Nightshade", col: "#a36bd6", kind: "hook", line: "Its purplish berries contain a deadly magical venom.",
    rows: [R(0, 1, "All damage you deal becomes poison, its type cannot change, and it ignores Immunities and Resistances."), R(2, 3, "All damage you deal becomes poison, its type cannot change, and it ignores Immunities and Resistances. Additionally, when you deal poison damage for the first time during your turn, you deal extra damage equal to your Skill Level in Chloromancy and each creature that lost Hit Points this way suffers poisoned.")] },
  { id: "s-haw", name: "Horned Hawthorn", col: "#d78ab6", kind: "aura", els: ["dark", "poison"], line: "Favored by witches and surgeons alike for its purifying properties.",
    rows: [R(0, 1, "You are Resistant to dark and poison damage."), R(2, 3, "You and your allies present on the scene are Resistant to dark and poison damage.")] },
  { id: "s-magn", name: "Lunar Magnolia", col: "#e6ecff", kind: "type", types: ["ice", "light"], line: "It blooms in the darkest hours of the night.",
    rows: [R(1, 3, "At the end of your turn, choose ice or light. Until you use this effect again or this magiseed is no longer in your garden, all damage dealt by you and every ally present on the scene becomes the chosen type, its type cannot change, and it ignores Resistances.")] },
  { id: "s-lotus", name: "Ocean Lotus", col: "#5fc9d6", kind: "dice", imm: ["dazed", "slow"], dice: ["dex", "ins"], line: "A graceful symbol of serenity and wisdom.",
    rows: [R(0, 1, "You are immune to dazed and slow."), R(2, 2, "You treat your Dexterity and Insight as being one die size higher (up to a maximum of d12)."), R(3, 3, "You and every ally you can see treat your Dexterity and Insight as being one die size higher (up to a maximum of d12).")] },
  { id: "s-gaz", name: "Pilgrim Gazalia", col: "#ff9ec6", kind: "gaz", line: "Its flamboyant corolla is synonymous with abundance.",
    rows: [R(1, 2, "At the end of your turn, choose yourself or another Player Character you can see. The chosen character regains 2 Inventory Points."), R(3, 3, "At the end of your turn, you and every other Player Character you can see regain 1 Inventory Point.")] },
  { id: "s-dand", name: "Prancing Dandelion", col: "#f4f06a", kind: "type", types: ["air", "bolt"], line: "A symbol of energy and vivacity, it spreads seeds through stormy winds.",
    rows: [R(1, 3, "At the end of your turn, choose air or bolt. Until you use this effect again or this magiseed is no longer in your garden, all damage dealt by you and every ally present on the scene becomes the chosen type, its type cannot change, and it ignores Resistances.")] },
  { id: "s-prot", name: "Regal Protea", col: "#ff6f6f", kind: "dice", imm: ["shaken", "weak"], dice: ["mig", "wlp"], line: "A colorful and tenacious flower, favored by an ancient dynasty.",
    rows: [R(0, 1, "You are immune to shaken and weak."), R(2, 2, "You treat your Might and Willpower as being one die size higher (up to a maximum of d12)."), R(3, 3, "You and every ally you can see treat your Might and Willpower as being one die size higher (up to a maximum of d12).")] },
  { id: "s-lily", name: "Remedy Lily", col: "#8fe39a", kind: "heal", res: "hp", cure: ["Poisoned", "Slow", "Weak"], line: "Its elegant flowers filter and purify spiritual energy.",
    rows: [R(1, 1, "At the end of your turn, you and every ally you can see recover from poisoned, slow, and weak."), R(2, 3, "At the end of your turn, you and every ally you can see recover an amount of Hit Points equal to 15 + your Skill Level in Chloromancy.")] },
  { id: "s-rose", name: "Serrated Rose", col: "#e0506a", kind: "status", status: "Slow", el: "physical", line: "Its thorns form a tangle equally breathtaking and dangerous.",
    rows: [R(1, 1, "At the end of your turn, you may choose an enemy you can see. If you do, that enemy suffers slow."), R(2, 2, "At the end of your turn, every enemy you can see suffers slow."), R(3, 3, "At the end of your turn, you deal an amount of physical damage equal to 15 + your Skill Level in Chloromancy to each enemy you can see who is suffering from slow.")] },
  { id: "s-strel", name: "Silver Strelitzia", col: "#d6dbe6", kind: "aura", els: ["bolt", "light"], line: "Its silvery blossoms are easily mistaken for jewels.",
    rows: [R(0, 1, "You are Resistant to bolt and light damage."), R(2, 3, "You and your allies present on the scene are Resistant to bolt and light damage.")] },
  { id: "s-peony", name: "Star Peony", col: "#ffe08a", kind: "status", status: "Dazed", el: "light", line: "It silently gazes into celestial depths.",
    rows: [R(1, 1, "At the end of your turn, you may choose an enemy you can see. If you do, that enemy suffers dazed."), R(2, 2, "At the end of your turn, every enemy you can see suffers dazed."), R(3, 3, "At the end of your turn, you deal an amount of light damage equal to 15 + your Skill Level in Chloromancy to each enemy you can see who is suffering from dazed.")] },
  { id: "s-orch", name: "Striped Orchid", col: "#c48bff", kind: "status", status: "Weak", el: "poison", line: "Each segment of this plant is covered in toxins.",
    rows: [R(1, 1, "At the end of your turn, you may choose an enemy you can see. If you do, that enemy suffers weak."), R(2, 2, "At the end of your turn, every enemy you can see suffers weak."), R(3, 3, "At the end of your turn, you deal an amount of poison damage equal to 15 + your Skill Level in Chloromancy to each enemy you can see who is suffering from weak.")] },
  { id: "s-ward", name: "Wardwattle", col: "#9db36a", kind: "ward", line: "A tangle of robust branches, whose thorns spread powerful poison.",
    rows: [R(0, 1, "You are Resistant to physical damage."), R(2, 2, "You are Resistant to physical damage. Additionally, after a creature hits you with a melee attack, you deal an amount of physical damage to that creature equal to 5 + your Skill Level in Chloromancy (after their attack was resolved)."),
      R(3, 3, "You are Resistant to physical damage. Additionally, after a creature hits you with a melee attack, you deal an amount of physical damage to that creature equal to 5 + your Skill Level in Chloromancy, and then deal an amount of poison damage to that creature equal to 5 + your Skill Level in Chloromancy (after their attack was resolved).")] },
  { id: "s-carn", name: "Wrathful Carnation", col: "#ffd23f", kind: "carn", line: "Despite their beauty, its yellow flowers emit an irritatingly pungent smell.",
    rows: [R(1, 4, "When this magiseed leaves your garden, choose up to one enemy you can see. Until the end of your next turn, when the chosen enemy performs an attack or casts an offensive spell, they must include you among the targets of that attack or spell (if able).")],
    extra: "At the end of your turn, you may remove this magiseed from your garden; if you do, erase all sections of your Growth Clock." },
];
export const SEED = Object.fromEntries(SEEDS.map((s) => [s.id, s]));
export const seedByName = (name) => SEEDS.find((s) => s.name.toLowerCase() === String(name ?? "").trim().toLowerCase()) ?? null;
export const rowAt = (seed, t) => seed?.rows?.find((r) => t >= r.lo && t <= r.hi) ?? null;
export const hasEndRows = (seed) => !!seed?.rows?.some((r) => r.end);
export const TYPE_LABEL = { earth: "Earth", fire: "Fire", ice: "Ice", light: "Light", air: "Air", bolt: "Bolt" };

// ── state ────────────────────────────────────────────────────────────────
export const EMPTY = Object.freeze({ seed: null, t: 0, thumbSpent: false, pick: {}, combatId: null, greaterTurn: null });
export function gardenOf(actor) {
  const g = actor?.flags?.[NS]?.garden;
  return g && typeof g === "object" ? { ...EMPTY, ...g, pick: { ...(g.pick ?? {}) } } : { ...EMPTY, pick: {} };
}
const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
const itemNamed = (actor, ...names) => itemsOf(actor).find((i) => names.includes(i.name)) ?? null;
export const chloroOf = (actor) => itemNamed(actor, CHLORO, "Chrolomancy");
export const isFloralist = (actor) => !!chloroOf(actor);
export const slOf = (actor, name) => { const i = itemNamed(actor, name); return i ? Math.max(1, Number(i.system?.props?.level) || 1) : 0; };
export const chloroSL = (actor) => { const i = chloroOf(actor); return i ? Math.max(1, Number(i.system?.props?.level) || 1) : 0; };
export const has = (actor, name) => !!itemNamed(actor, name);
export const levelOf = (actor) => Number(actor?.system?.props?.level) || 1;
/** Discovered seed ids: enabled "Magiseed: X" effects on Chloromancy. */
export function knownSeeds(actor) {
  const c = chloroOf(actor);
  if (!c) return [];
  const list = c.effects?.contents ?? [...(c.effects ?? [])];
  return list.filter((e) => !e.disabled && String(e.name ?? "").startsWith(DISCOVER_PREFIX))
    .map((e) => seedByName(String(e.name).slice(DISCOVER_PREFIX.length))?.id).filter(Boolean);
}

// ── numbers ──────────────────────────────────────────────────────────────
export const dmgBonus = (actor) => (levelOf(actor) >= 30 ? 5 : 0);
export const healBonus = (actor) => (levelOf(actor) >= 30 ? 10 : 0);
export const seedDamage = (actor, base) => base + chloroSL(actor) + dmgBonus(actor);

// ── the aura a seed holds at section t → [{ who: "self"|"party", name, changes, react? }] ──
export function auraFor(seed, t, actor) {
  if (!seed) return [];
  const name = `${AURA_PREFIX}${seed.name}`;
  if (seed.kind === "aura") return [{ who: t >= 2 ? "party" : "self", name, changes: resist(...seed.els) }];
  if (seed.kind === "dice") {
    if (t <= 1) return [{ who: "self", name, changes: immune(...seed.imm) }];
    return [{ who: t >= 3 ? "party" : "self", name, changes: step(...seed.dice) }];
  }
  if (seed.kind === "ward") {
    const out = { who: "self", name, changes: resist("physical") };
    if (t >= 2) out.react = wardReaction(actor, t);
    return [out];
  }
  if (seed.kind === "hook") return [{ who: "self", name, changes: [], react: hookReaction(actor, t) }];
  return [];
}

const ignoreKw = (actor) => (has(actor, "Green Thumb") ? "ignore_resistance" : "");
function wardReaction(actor, t) {
  const n = 5 + chloroSL(actor) + dmgBonus(actor), kw = ignoreKw(actor);
  return {
    reaction_config_table: { 0: { reaction_trigger: "creature_hit_by_action", reaction_passive_mode: "force", reaction_source: "self", reaction_damage_source: "enemy",
      reaction_effect_ref: "wd_go", condition_formula: "ACTION_IS_ATTACK == 1 && ATTACK_IS_RANGED == 0" } },
    effect_table: {
      0: { effect_kind: "chain", effect_label: "wd_go", chain_steps: t >= 3 ? "wd_phys, wd_poison, wd_anim" : "wd_phys, wd_anim" },
      1: { effect_kind: "targeting", effect_label: "wd_foe", candidate_source: "trigger_actor", mode: "exact", count: 1 },
      2: { effect_kind: "deal_damage", effect_label: "wd_phys", damage_amount: String(n), damage_element: "physical", damage_cause: "damage", damage_resource: "hp", damage_keywords: kw, target_ref: "wd_foe" },
      3: { effect_kind: "deal_damage", effect_label: "wd_poison", damage_amount: String(n), damage_element: "poison", damage_cause: "damage", damage_resource: "hp", damage_keywords: kw, target_ref: "wd_foe" },
      4: { effect_kind: "floralist_anim", effect_label: "wd_anim", anim_take: "fl_ward", anim_variant: JSON.stringify({ t }), target_ref: "wd_foe" },
    },
  };
}
function hookReaction(actor, t) {
  const rc = { 0: { reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self", reaction_effect_ref: "hk_retype",
    condition_formula: "DAMAGE_IS_MP == 0" } };
  const et = {
    0: { effect_kind: "chain", effect_label: "hk_retype", chain_steps: "hk_el, hk_im" },
    1: { effect_kind: "change_damage_element", effect_label: "hk_el", change_element: "poison" },
    2: { effect_kind: "apply_action_keyword", effect_label: "hk_im", action_keyword: "ignore_immunity" },
  };
  if (t >= 2) {
    const n = chloroSL(actor) + dmgBonus(actor);
    rc[1] = { reaction_trigger: "creature_deals_damage", reaction_passive_mode: "force", reaction_source: "self", reaction_effect_ref: "hk_bite",
      condition_formula: "TRIGGER_DAMAGE_IS_POISON == 1 && FLAG_GARDEN_BIT == 0 && IS_MY_TURN == 1" };
    Object.assign(et, {
      3: { effect_kind: "chain", effect_label: "hk_bite", chain_steps: "hk_mark, hk_dmg, hk_st, hk_anim" },
      4: { effect_kind: "targeting", effect_label: "hk_foe", candidate_source: "hit_action_targets", mode: "all", auto_target: "skip", allow_empty: true },
      5: { effect_kind: "floralist_mark", effect_label: "hk_mark" },
      6: { effect_kind: "deal_damage", effect_label: "hk_dmg", damage_amount: String(n), damage_element: "poison", damage_cause: "damage", damage_resource: "hp",
        damage_keywords: ["ignore_immunity", ignoreKw(actor)].filter(Boolean).join(", "), target_ref: "hk_foe" },
      7: { effect_kind: "apply_ae", effect_label: "hk_st", ae_template_ref: "Poisoned", ae_duplicate_mode: "replace", target_ref: "hk_foe" },
      8: { effect_kind: "floralist_anim", effect_label: "hk_anim", anim_take: "fl_hook", anim_variant: JSON.stringify({ t, first: 1 }), target_ref: "hk_foe" },
    });
  }
  return { reaction_config_table: rc, effect_table: et };
}

/** The party retype AE's reaction rows (Chrysanthemum / Magnolia / Dandelion). */
export function retypeReaction(el) {
  return {
    reaction_config_table: { 0: { reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force", reaction_source: "self", reaction_effect_ref: "gb_retype",
      condition_formula: "DAMAGE_IS_MP == 0" } },
    effect_table: {
      0: { effect_kind: "chain", effect_label: "gb_retype", chain_steps: "gb_el, gb_rs" },
      1: { effect_kind: "change_damage_element", effect_label: "gb_el", change_element: el },
      2: { effect_kind: "apply_action_keyword", effect_label: "gb_rs", action_keyword: "ignore_resistance" },
    },
  };
}

// ── turn-end rows (the code picks first; rows only apply) ────────────────
const tgt = (label, category, extra = {}) => ({ effect_kind: "targeting", effect_label: label, candidate_source: "combat", category, mode: "all", auto_target: "skip", allow_empty: true, ...extra });
const picked = (label) => ({ effect_kind: "targeting", effect_label: label, candidate_source: "action_targets", mode: "all", auto_target: "skip", allow_empty: true });
/**
 * What seed `seed` does at the end of the turn with exactly t sections filled.
 * → { rows, labels, need: null | "foe" | "pc" | "type", take, variant } ; rows = [] when nothing happens.
 */
export function endRowsFor(seed, t, actor) {
  const r = rowAt(seed, t);
  if (!seed || !r || !r.end) return { rows: [], labels: [], need: null };
  const kw = ignoreKw(actor);
  if (seed.kind === "type") return { rows: [], labels: [], need: "type", take: "fl_retype" };
  if (seed.kind === "heal") {
    if (t === 1) return { rows: [tgt("ge_party", "ally"), { effect_kind: "remove_ae", effect_label: "ge_cure", ae_template_ref: seed.cure.join(", "), count: "all", target_ref: "ge_party" }],
      labels: ["ge_cure"], take: "fl_heal", variant: { seed: seed.id, t } };
    const n = (seed.res === "hp" ? 15 : 5) + chloroSL(actor) + healBonus(actor);
    return { rows: [tgt("ge_party", "ally", { target_filter: "CUR_HP > 0" }), { effect_kind: "grant", effect_label: "ge_heal", grant_resource: seed.res, grant_amount: String(n), target_ref: "ge_party" }],
      labels: ["ge_heal"], take: "fl_heal", variant: { seed: seed.id, t } };
  }
  if (seed.kind === "status") {
    if (t === 1) return { rows: [picked("gs_one"), { effect_kind: "apply_ae", effect_label: "gs_st", ae_template_ref: seed.status, ae_duplicate_mode: "replace", target_ref: "gs_one" }],
      labels: ["gs_st"], need: "foe", take: "fl_status", variant: { seed: seed.id, t } };
    if (t === 2) return { rows: [tgt("gs_foes", "enemy", { target_filter: "CUR_HP > 0" }), { effect_kind: "apply_ae", effect_label: "gs_st", ae_template_ref: seed.status, ae_duplicate_mode: "replace", target_ref: "gs_foes" }],
      labels: ["gs_st"], take: "fl_status", variant: { seed: seed.id, t } };
    const st = seed.status.toUpperCase();
    return { rows: [tgt("gs_hurt", "enemy", { target_filter: `CUR_HP > 0 && HAS_STATUS_${st} == 1` }),
      { effect_kind: "deal_damage", effect_label: "gs_dmg", damage_amount: String(seedDamage(actor, 15)), damage_element: seed.el, damage_cause: "damage", damage_resource: "hp", damage_keywords: kw, target_ref: "gs_hurt" }],
      labels: ["gs_dmg"], take: "fl_bloom", variant: { seed: seed.id }, targetFilter: `HAS_STATUS_${st}` };
  }
  if (seed.kind === "iris") return { rows: [], labels: [], need: "foe", take: "fl_iris", variant: { t }, iris: t >= 2 ? 13 : 10 };
  if (seed.kind === "gaz") {
    if (t <= 2) return { rows: [picked("gz_one"), { effect_kind: "grant", effect_label: "gz_ip", grant_resource: "ip", grant_amount: "2", target_ref: "gz_one" }],
      labels: ["gz_ip"], need: "pc", take: "fl_gaz", variant: { t } };
    return { rows: [tgt("gz_pcs", "ally", { target_filter: "IS_PLAYER_CHARACTER == 1" }), { effect_kind: "grant", effect_label: "gz_ip", grant_resource: "ip", grant_amount: "1", target_ref: "gz_pcs" }],
      labels: ["gz_ip"], take: "fl_gaz", variant: { t } };
  }
  return { rows: [], labels: [], need: null };
}

/** Plain-JSON seed list for the Garden panel (img = the seed item's icon, from Chloromancy's Magiseed effects). */
export function seedSpecs(actor, imgOf = () => "") {
  return SEEDS.map((s) => ({ id: s.id, n: s.name, col: s.col, line: s.line, icon: imgOf(s) || "", extra: s.extra ?? "",
    rows: s.rows.map((r) => ({ lo: r.lo, hi: r.hi, text: r.text, end: r.end })), types: s.types ?? null }));
}
