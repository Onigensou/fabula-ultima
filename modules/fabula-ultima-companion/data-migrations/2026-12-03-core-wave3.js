/**
 * Migration: 2026-12-03-core-wave3  (core book skills, wave 3)
 * ---------------------------------------------------------------------------
 * Approved by the user 2026-12-02 ("go ahead and start", no split) + mockup 7/7 (rounds rmx606lin … rmx6hbhgz, 2026-12-03).
 * Decisions: Volcano's and Comet's many-target option hits every enemy; Magic Guard answers enemy spells only; Predictable!
 * and Iron Forest are an MP tax on the chosen action type (also on the normally free Attack and Guard); Predictable! can
 * pick only creatures whose Traits the Monster Encyclopedia shows, and a system message lists them.
 *  - Volcano (Elementalist Heroic spell, 40 MP): one creature 50 Fire, or every enemy 30 Fire; ignores Resistances and
 *    Immunities (Vulnerable still counts); +5 at level 20, +10 at level 40. No check.
 *  - Comet (Entropist Heroic spell, 50 MP): one creature 60, or every enemy 40; no damage type (no Affinity applies),
 *    ignores Resistances and Immunities; same level bonus. No check.
 *    Both: skill_target Self (the chain picks the victims after the menu), on_activate = a chain root holding the menu
 *    (a menu as the root would lift its damage onto the action, whose target is the caster). Animation: module moves
 *    (attack-takeover-anims.js, moves/core-wave3), "<spell>#0" one creature / "#1" every enemy.
 *  - Universal Heroics (any character who mastered a class): Ambidextrous, Extra HP, Extra IP, Extra MP, Extra Spells.
 *    New master items in 💥 Skill / Heroic Skill + copies on a pseudo-class actor "Universal" in Classes/Universal Heroics
 *    (levelup-system: buildRegistry().universal, kept out of the class list). Extra Spells' spell pick is the level-up
 *    window's (LEVELUP.HEROIC_SPELL_GRANTS).
 * Every copy (world, class sheets, actors, unlinked tokens), by name. Only the fields named here are written. Updates and
 * creates only, no deletes. Idempotent.
 */
export const key = "2026-12-03-core-wave3";
export const description = "Core book skills wave 3: Volcano, Comet, Magic Guard, Predictable!, Iron Forest, Mathemagic, Triple Slash, and the five universal Heroics.";

const M = "fabula-ultima-companion";
const SKILL_TEMPLATE_ID = "j0F5Msw5RZ8aIB3j";
const CLASS_TEMPLATE_ID = "hoxC3HFCtMYGScIo";
const HEROIC_FOLDER_ID = "2OplVa9fwLYbzD8b";   // 💥 Skill / Heroic Skill
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const LV = "5 * floor(min(CASTER_LEVEL, 40) / 20)";

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

function upsertRows(item, field, keyField, rows, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => String(t[x]?.[keyField] ?? "").trim() === row[keyField]);
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}

// ── Volcano / Comet: menu → targeting → animation → damage ──────────────────
function bigSpell(p, { name, move, one, all, element, keywords, ignoreAffinity, oneText, allText }) {
  const dmg = (n) => ({ damage_amount: `${n} + ${LV}`, damage_cause: "damage", damage_element: element, damage_keywords: keywords, ...(ignoreAffinity ? { damage_ignore_affinity: true } : {}) });
  return {
    flags: { animSolo: { move, take: 0 } },
    props: { skill_target: "Self", isCheck: false, isOffensiveSpell: false, pre_activate_effect_ref: `${p}_root`, on_activate_effect_ref: `${p}_root`,
      implementation_note: `Automated: choose one creature (${one} damage) or every enemy (${all} damage each); no check. ${element === "fire" ? "Fire damage that" : "Typeless damage (no Affinity applies) that"} ignores Resistances and Immunities. +5 damage at level 20, +10 at level 40.` },
    effects: [
      { effect_label: `${p}_root`, effect_kind: "chain", chain_steps: `${p}_menu` },
      { effect_label: `${p}_menu`, effect_kind: "open_action_menu", menu_title: name, menu_pick_count: "1", menu_option_refs: `${p}_one, ${p}_all`,
        menu_option_labels: "One creature|Every enemy", menu_option_descriptions: `${oneText}|${allText}` },
      { effect_label: `${p}_one`, effect_kind: "chain", chain_steps: `${p}_one_pick, ${p}_anim_one, ${p}_dmg_one` },
      { effect_label: `${p}_one_pick`, effect_kind: "targeting", candidate_source: "combat", mode: "exact", count: "1", exclude: "self", target_filter: "CUR_HP >= 1" },
      { effect_label: `${p}_anim_one`, effect_kind: "play_animation", action_ref: `${name}#0`, target_ref: `${p}_one_pick` },
      { effect_label: `${p}_dmg_one`, effect_kind: "deal_damage", ...dmg(one), target_ref: `${p}_one_pick` },
      { effect_label: `${p}_all`, effect_kind: "chain", chain_steps: `${p}_all_pick, ${p}_anim_all, ${p}_dmg_all` },
      { effect_label: `${p}_all_pick`, effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all", auto_target: "skip", target_filter: "CUR_HP >= 1" },
      { effect_label: `${p}_anim_all`, effect_kind: "play_animation", action_ref: `${name}#1`, target_ref: `${p}_all_pick` },
      { effect_label: `${p}_dmg_all`, effect_kind: "deal_damage", ...dmg(all), target_ref: `${p}_all_pick` },
    ],
  };
}

// The action tax (Predictable!, Iron Forest): an AE on the victim with change action_mp_surcharge "<Type> <MP>"
// (snapshot.js actionMpSurcharges: billed at the RESOLVE debit, and the type is blocked when the bearer can't pay).
const TAX_TYPES = [["atk", "Attack"], ["grd", "Guard"], ["obj", "Objective"], ["spl", "Spell"], ["skl", "Skill"]];
const taxAe = (name, label, mp) => ({ name, changes: [{ key: "action_mp_surcharge", mode: 0, value: `${label} ${mp}`, priority: 20 }], transfer: false, flags: { [M]: { category: "debuff" } } });

export const SPEC = {
  "Volcano": bigSpell("vol", { name: "Volcano", move: "volcano", one: 50, all: 30, element: "fire", keywords: "ignore_immunity",
    oneText: "One creature suffers 50 Fire damage.", allText: "Every enemy suffers 30 Fire damage." }),
  "Comet": bigSpell("com", { name: "Comet", move: "comet", one: 60, all: 40, element: "elementless", keywords: "ignore_immunity", ignoreAffinity: true,
    oneText: "One creature suffers 60 damage with no type.", allText: "Every enemy suffers 40 damage with no type." }),

  // Wave 2 fix: the once-per-turn markers had no duration, so they took the 3-charge default and blocked the next two
  // turns too. One charge (Encore's convention): gone at the bearer's own turn end.
  "Heartbreaker": { effects: [{ effect_label: "hb_mark", effect_kind: "apply_ae", ae_template_ref: "Heartbreaker", ae_duplicate_mode: "replace", ae_duration_rounds: "1", target_ref: "self" }] },
  "Repetition": { effects: [{ effect_label: "rp_mark", effect_kind: "apply_ae", ae_template_ref: "Repetition", ae_duplicate_mode: "replace", ae_duration_rounds: "1", target_ref: "self" }] },

  // Magic Guard: Guard without cover → a marker until your next turn starts; while it holds, an ENEMY's spell (any spell,
  // rolled or not) offers a pill: pay 10 + that spell's MP and it is negated (the caster still pays and used the action).
  "Magic Guard": {
    flags: { animSolo: { move: "magicguard", take: 0 } },
    props: { isReaction: true, implementation_note: "Automated: after Guard without covering anyone, until the start of your next turn, when an enemy casts a spell you may spend 10 + that spell's MP cost to stop it: the spell is not cast, and the caster still spent the MP and the action." },
    reactions: [
      { reaction_effect_ref: "mg_mark", reaction_trigger: "creature_guards", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "DID_COVER_ALLY == 0" },
      { reaction_effect_ref: "mg_stop", reaction_trigger: "creature_performs_action", reaction_passive_mode: "ask", reaction_source: "enemy",
        condition_formula: "AE_COUNT_MAGIC_GUARD > 0 && ACTION_IS_SPELL == 1 && CUR_MP >= 10 + ACTION_COST_MP" },
    ],
    effects: [
      { effect_label: "mg_mark", effect_kind: "apply_ae", ae_template_ref: "Magic Guard", ae_duplicate_mode: "replace", ae_lifetime_mode: "target_turn_start", ae_duration_rounds: "1", target_ref: "self" },
      { effect_label: "mg_stop", effect_kind: "chain", chain_steps: "mg_pay, mg_anim, mg_negate" },
      { effect_label: "mg_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "10 + ACTION_COST_MP", on_empty: "abort", target_ref: "self" },
      { effect_label: "mg_anim", effect_kind: "play_animation", action_ref: "Magic Guard", target_ref: "trigger_actor" },
      { effect_label: "mg_negate", effect_kind: "negate_action" },
    ],
    aes: [{ name: "Magic Guard", changes: [], transfer: false, flags: { [M]: { category: "buff" } } }],
  },

  // Predictable!: only a creature the party studied to Identity (Encyclopedia 7+: its Traits are known); a system message
  // lists its Traits, then the Loremaster picks the action type: +20 MP on it until the start of the caster's next turn.
  "Predictable!": {
    flags: { animSolo: { move: "predictable", take: 0 } },
    props: { target_eligibility: "STUDY_BEST >= 7", on_activate_effect_ref: "pr_root",
      implementation_note: "Automated: only a creature the party has studied to Identity (Monster Encyclopedia: its Traits are known) can be chosen; the system message shows its Traits. Choose Attack, Guard, Objective, Spell or Skill: until the start of your next turn, that creature pays 20 more MP to perform it (Attack and Guard included); if it can't, it must choose another action." },
    effects: [
      { effect_label: "pr_root", effect_kind: "chain", chain_steps: "pr_ok, pr_show, pr_pick" },
      // the picker already offers only studied creatures; this keeps a path that skips the picker honest too
      { effect_label: "pr_ok", effect_kind: "targeting", candidate_source: "action_targets", mode: "all", auto_target: "skip", target_filter: "STUDY_BEST >= 7" },
      { effect_label: "pr_show", effect_kind: "show_traits", target_ref: "pr_ok" },
      { effect_label: "pr_pick", effect_kind: "open_action_menu", menu_title: "Predictable!", menu_subtitle: "Which action will it have to pay 20 MP more for?", menu_pick_count: "1",
        menu_option_labels: "Attack|Guard|Objective|Spell|Skill", menu_option_refs: "pr_atk, pr_grd, pr_obj, pr_spl, pr_skl" },
      ...TAX_TYPES.flatMap(([k, label], i) => [
        { effect_label: `pr_${k}`, effect_kind: "chain", chain_steps: `pr_${k}_anim, pr_${k}_ae` },
        { effect_label: `pr_${k}_anim`, effect_kind: "play_animation", action_ref: `Predictable!#${i}`, target_ref: "pr_ok" },
        { effect_label: `pr_${k}_ae`, effect_kind: "apply_ae", ae_template_ref: `Predictable ${label}`, ae_duplicate_mode: "replace_per_caster", ae_duration_rounds: "1", target_ref: "pr_ok" },
      ]),
    ],
    aes: TAX_TYPES.map(([, label]) => taxAe(`Predictable ${label}`, label, 20)),
  },

  // Iron Forest: a melee spear hit, no other weapon equipped: pay 20 MP, the attack deals half damage, and one hit creature
  // pays +10 MP on the chosen action type until the start of your next turn (or until you use it again).
  "Iron Forest": {
    flags: { attackTakeover: { slot: "strike", move: "ironforest", rank: 22, range: "melee", takes: ["attack", "guard", "objective", "spell", "skill"], refs: ["if_atk", "if_grd", "if_obj", "if_spl", "if_skl"], needsHit: true } },
    props: { isReaction: true, implementation_note: "Automated: after a melee hit with a spear while no other weapon is equipped, you may spend 20 MP: the attack deals half damage, and you choose one creature it hit and an action type; until the start of your next turn (or until you use Iron Forest again), that creature pays 10 more MP to perform it." },
    reactions: [{ reaction_effect_ref: "if_do", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: "HIT_COUNT >= 1 && ATTACK_IS_MELEE == 1 && USED_WEAPON_CATEGORY_IS_SPEAR == 1 && USED_WEAPON_IS_EQUIPPED == 1 && EQUIPPED_WEAPON_COUNT == 1 && CUR_MP >= 20" }],
    effects: [
      { effect_label: "if_do", effect_kind: "chain", chain_steps: "if_pay, if_half, if_old, if_clear_atk, if_clear_grd, if_clear_obj, if_clear_spl, if_clear_skl, if_one, if_menu" },
      { effect_label: "if_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "20", on_empty: "abort", target_ref: "self" },
      { effect_label: "if_half", effect_kind: "adjust_damage", damage_operation: "multiply", damage_amount: "0.5", damage_stage: "outgoing", damage_round: "down", target_ref: "hit_action_targets" },
      { effect_label: "if_old", effect_kind: "targeting", candidate_source: "combat", mode: "all", auto_target: "skip", allow_empty: true,
        target_filter: TAX_TYPES.map(([, label]) => `MY_AE_COUNT_IRON_FOREST_${label.toUpperCase()}`).join(" + ") + " > 0" },
      ...TAX_TYPES.map(([k, label]) => ({ effect_label: `if_clear_${k}`, effect_kind: "remove_ae", ae_template_ref: `Iron Forest ${label}`, count: "all", target_ref: "if_old" })),
      { effect_label: "if_one", effect_kind: "targeting", candidate_source: "hit_action_targets", mode: "exact", count: "1" },
      { effect_label: "if_menu", effect_kind: "open_action_menu", menu_title: "Iron Forest", menu_subtitle: "Which action will it have to pay 10 MP more for?", menu_pick_count: "1",
        menu_option_labels: "Attack|Guard|Objective|Spell|Skill", menu_option_refs: "if_atk, if_grd, if_obj, if_spl, if_skl" },
      ...TAX_TYPES.map(([k, label]) => ({ effect_label: `if_${k}`, effect_kind: "apply_ae", ae_template_ref: `Iron Forest ${label}`, ae_duplicate_mode: "replace_per_caster", ae_duration_rounds: "1", target_ref: "if_one" })),
    ],
    aes: TAX_TYPES.map(([, label]) => taxAe(`Iron Forest ${label}`, label, 10)),
  },

  // Triple Slash: with a one-handed melee dagger/sword in each hand, the armor slot holds a third (changed out of battle,
  // like armor); the Attack menu then offers three attacks, one per blade (two-weapon rules: HR 0, no multi).
  "Triple Slash": {
    props: { implementation_note: "Automated: with a one-handed melee dagger or sword in each hand, your armor slot can hold a third one (equip it outside battle). With all three equipped, Attack offers Triple Slash: one attack with each weapon, each with its own check; High Roll counts as 0 for damage and none of them can be multi." },
    aes: [{ name: "Triple Slash", changes: [{ key: "armor_slot_weapon_categories", mode: 0, value: "dagger sword", priority: 20 }], transfer: true, flags: {} }],
  },

  // Mathemagic: an "ask" pill on a spell whose printed target is "One creature"; Apply = pick an Attribute and a die size,
  // the spell's targets become every creature (friend, foe, you) whose current die matches (add_target_replace), and its MP
  // cost doubles (adjust_cost + its own MP, Barrage's pattern). The hologram plays at Apply, before the spell's own show.
  "Mathemagic": {
    flags: { animSolo: { move: "mathemagic", take: 0 } },
    props: { isReaction: true, implementation_note: "Automated: when you cast a spell with a target of One creature, an Apply button doubles its MP cost; choose an Attribute and a die size, and the spell targets every creature on the scene (you, allies and foes) whose current die in it matches. An offensive spell keeps one Magic Check against each target's Magic Defense." },
    reactions: [{ reaction_effect_ref: "mm_do", reaction_trigger: "creature_performs_action", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: "ACTION_IS_SPELL == 1 && ACTION_TARGET_TEXT_IS_ONE_CREATURE == 1 && ACTION_TARGET_COUNT == 1" }],
    effects: [
      { effect_label: "mm_do", effect_kind: "chain", chain_steps: "mm_attr, mm_die, mm_add, mm_anim, mm_cost" },
      { effect_label: "mm_attr", effect_kind: "open_action_menu", menu_title: "Mathemagic", menu_subtitle: "Choose an Attribute.", menu_option_labels: "Dexterity|Insight|Might|Willpower", menu_option_refs: "mm_a1, mm_a2, mm_a3, mm_a4", menu_pick_count: "1" },
      ...[1, 2, 3, 4].map((n) => ({ effect_label: `mm_a${n}`, effect_kind: "prompt_number", prompt_var: "mm_attr", prompt_min: String(n), prompt_max: String(n) })),
      { effect_label: "mm_die", effect_kind: "open_action_menu", menu_title: "Mathemagic", menu_subtitle: "Choose a die size.", menu_option_labels: "d6|d8|d10|d12", menu_option_refs: "mm_d6, mm_d8, mm_d10, mm_d12", menu_pick_count: "1" },
      ...[6, 8, 10, 12].map((d) => ({ effect_label: `mm_d${d}`, effect_kind: "prompt_number", prompt_var: "mm_die", prompt_min: String(d), prompt_max: String(d) })),
      { effect_label: "mm_pool", effect_kind: "targeting", candidate_source: "combat", mode: "all", auto_target: "skip",
        target_filter: "(CUR_HP >= 1) * ((VAR_MM_ATTR == 1) * (DEX_CURRENT_DIE == VAR_MM_DIE) + (VAR_MM_ATTR == 2) * (INS_CURRENT_DIE == VAR_MM_DIE) + (VAR_MM_ATTR == 3) * (MIG_CURRENT_DIE == VAR_MM_DIE) + (VAR_MM_ATTR == 4) * (WLP_CURRENT_DIE == VAR_MM_DIE))" },
      { effect_label: "mm_add", effect_kind: "add_target", target_ref: "mm_pool", add_target_replace: true },
      { effect_label: "mm_anim", effect_kind: "play_animation", action_ref: "Mathemagic", target_ref: "mm_pool" },
      { effect_label: "mm_cost", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add", cost_amount: "ACTION_COST_MP", target_ref: "self" },
    ],
  },
};

// ── The universal Heroics: masters, a pseudo-class actor holding copies ─────
const UNIVERSAL = [
  { name: "Ambidextrous", img: FORGE + "Skill%20Icon/FFXIVIcons%20Battle(PvE)/15_RDM/scorch.png",
    description: "<p>When you fight with two weapons, they no longer need to belong to the same <strong>Category</strong>: you may even wield <strong>one melee and one ranged weapon</strong>.</p>",
    note: "Automated: two-weapon fighting accepts weapons of different Categories, a melee and a ranged one included.",
    aes: [{ name: "Ambidextrous", changes: [], transfer: true, flags: { [M]: { twoWeaponGrant: { mixed: true } } } }] },
  { name: "Extra HP", img: FORGE + "Skill%20Icon/CLOSERS/J/J1-4.webp",
    description: "<p>Your maximum <strong>Hit Points</strong> increase by <strong>10</strong>.</p><p>If you are <strong>level 40</strong> or higher, they increase by <strong>20</strong> instead.</p>",
    note: "Automated: +10 max HP (+20 at level 40).",
    aes: [{ name: "Extra HP", changes: [{ key: "max_hp", mode: 2, value: 'propAtLeast("level", 40, 20, 10)', priority: 20 }], transfer: true, flags: { [M]: { category: "buff" } } }] },
  { name: "Extra IP", img: FORGE + "Skill%20Icon/FFXIVIcons%20Gatherer-Crafter/12_BTN/nophica%27s_counsel.png",
    description: "<p>Your maximum <strong>Inventory Points</strong> increase by <strong>4</strong>.</p>",
    note: "Automated: +4 max IP.",
    aes: [{ name: "Extra IP", changes: [{ key: "max_ip", mode: 2, value: "4", priority: 20 }], transfer: true, flags: { [M]: { category: "buff" } } }] },
  { name: "Extra MP", img: FORGE + "Skill%20Icon/FFXIVIcons%20Battle(PvE)/SGE/krasis.png",
    description: "<p>Your maximum <strong>Mind Points</strong> increase by <strong>10</strong>.</p><p>If you are <strong>level 40</strong> or higher, they increase by <strong>20</strong> instead.</p>",
    note: "Automated: +10 max MP (+20 at level 40).",
    aes: [{ name: "Extra MP", changes: [{ key: "max_mp", mode: 2, value: 'propAtLeast("level", 40, 20, 10)', priority: 20 }], transfer: true, flags: { [M]: { category: "buff" } } }] },
  { name: "Extra Spells", img: FORGE + "Skill%20Icon/FFXIVIcons%20Battle(PvE)/13_BLM/scathe.png",
    description: "<p>Choose <strong>two spells</strong> from the list of the <strong>Elementalist</strong>, <strong>Entropist</strong> or <strong>Spiritist</strong> Class; both must come from the <strong>same list</strong>. You learn those spells.</p>",
    note: "Automated in the level-up window: picking this Heroic asks for the two spells (one list). Unlearning it takes them along.",
    aes: [] },
];
const UNIVERSAL_PROPS = (u) => ({ name: u.name, skill_type: "Passive", isHeroic: true, max_level: "1", level: "1", class: "Universal",
  heroic_requirement: "", description: u.description, implementation_note: u.note });

async function ensureFolder(type, name, parentId) {
  let f = game.folders.find((x) => x.type === type && x.name === name && (x.folder?.id ?? null) === (parentId ?? null));
  if (!f) f = await Folder.create({ type, name, folder: parentId ?? null, sorting: "a" });
  return f;
}
async function universalHeroics(out) {
  const masters = [];
  for (const u of UNIVERSAL) {
    let it = game.items.find((i) => i.name === u.name && i.type === "equippableItem" && i.system?.props?.isHeroic === true);
    const props = UNIVERSAL_PROPS(u);
    if (!it) {
      it = await Item.implementation.create({ name: u.name, img: u.img, type: "equippableItem", folder: game.folders.get(HEROIC_FOLDER_ID) ? HEROIC_FOLDER_ID : null,
        system: { template: SKILL_TEMPLATE_ID, unique: true, props }, ownership: { default: 0 } });
      out.push(`+ master ${u.name} (${it.id})`);
    } else {
      const upd = {};
      for (const [k, v] of Object.entries(props)) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (Object.keys(upd).length) { await it.update(upd); out.push(`~ master ${u.name}: ${Object.keys(upd).length} prop(s)`); }
    }
    await syncAes(it, u.aes, out);
    masters.push(it);
  }
  // the pseudo-class actor: Classes/Universal Heroics/Universal
  const root = game.folders.find((f) => f.type === "Actor" && f.name === "Classes" && !f.folder);
  if (!root) { out.push("! no Actor folder Classes: universal Heroics not offered at level-up"); return; }
  const folder = await ensureFolder("Actor", "Universal Heroics", root.id);
  let actor = game.actors.find((a) => a.folder?.id === folder.id && a.name === "Universal");
  if (!actor) {
    actor = await Actor.implementation.create({ name: "Universal", type: "character", folder: folder.id, img: "icons/svg/aura.svg",
      system: { template: CLASS_TEMPLATE_ID, props: {} }, ownership: { default: 2 } });
    out.push(`+ class actor Universal (${actor.id})`);
  }
  const create = [];
  for (const m of masters) {
    const have = actor.items.find((i) => i.name === m.name);
    if (have) continue;
    const data = m.toObject(); delete data._id; delete data.folder;
    create.push(data);
  }
  if (create.length) { await actor.createEmbeddedDocuments("Item", create); out.push(`+ Universal: ${create.map((d) => d.name).join(", ")}`); }
}

async function syncAes(it, aes, out) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.flags ?? {})) if (!same(it.flags?.[M]?.[k], v)) upd[`flags.${M}.${k}`] = v;
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
      if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        n += await syncAes(it, s.aes, out);
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await universalHeroics(out); } catch (e) { out.push(`! universal Heroics: ${e.message}`); }
  for (const l of out) log(l);
  return out;
}
