// Symbolist: the skill data (wave 1 = the first four symbols, wave 2 = the rest) (pure, no Foundry globals at import), used by 2026-11-29-symbolist-wave1 and by tests.
// Symbolism asks everything before the card (symbol, its choice, who bears it), then places it: place_symbol (skill-effects.js)
// finds the symbol's effect by code and runs the limit, the replacement and the animation.
// Codes: symbol number × 100 + choice (1..n; 0 = the symbol has no choice).
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
export const GLYPH = (key) => FORGE + "Skill%20Icon/Symbolist/sym_" + key + ".png";
export const FX_ID = "SymbolistFx00001";       // moves on the live board
export const FX_CAM_ID = "SymbolistFx00002";   // moves that drive the camera

// the eight choosable damage types, and the sheet's affinity slots
const ELEMENT_OPTS = [["Air", "🌪️"], ["Bolt", "⚡"], ["Dark", "🌑"], ["Earth", "⛰️"], ["Fire", "🔥"], ["Ice", "❄️"], ["Light", "✨"], ["Poison", "☠️"]];
const AFF = { Air: 2, Bolt: 3, Dark: 4, Earth: 5, Fire: 6, Ice: 7, Light: 8, Poison: 9 };
// number, item id, name, choice list [label, chip, extra]
export const SYMBOLS = [
  { n: 1, key: "truth", id: "QyNjHX9cSR3Jsx3Q", name: "Symbol of Truth", aeId: "SymAeTruth0000" },
  { n: 2, key: "forbiddance", id: "0Doec27Z57up2Qad", name: "Symbol of Forbiddance", aeId: "SymAeForbid000", pick: { title: "Choose the forbidden action", label: "sy_forb_pick",
    opts: [["Attack", "⚔️"], ["Guard", "🛡️"], ["Objective", "❗"], ["Spell", "📕"], ["Skill", "💥"]] } },
  { n: 3, key: "metamorphosis", id: "luor6LcKMyoRc8pS", name: "Symbol of Metamorphosis", aeId: "SymAeMeta00000", npcOnly: true, pick: { title: "Choose a Species", label: "sy_meta_pick",
    opts: [["Beast", "🐾"], ["Construct", "⚙️"], ["Demon", "😈"], ["Elemental", "🌀"], ["Monster", "🦴"], ["Plant", "🌿"], ["Undead", "💀"]] } },
  { n: 4, key: "rebirth", id: "MDVJf5qFlYOd5XWv", name: "Symbol of Rebirth", aeId: "SymAeRebirth00" },
  { n: 5, key: "binding", id: "sM4C2JPpD2FO6OJi", name: "Symbol of Binding", aeId: "SymAeBinding00" },
  { n: 6, key: "creation", id: "535F8PhK2Wqtfh4u", name: "Symbol of Creation", aeId: "SymAeCreation0" },
  { n: 7, key: "despair", id: "ILpuVF9brHO6V42s", name: "Symbol of Despair", aeId: "SymAeDespair00" },
  { n: 8, key: "destiny", id: "mM2aqYpIfOeIJ9ne", name: "Symbol of Destiny", aeId: "SymAeDestiny00" },
  { n: 9, key: "elements", id: "rG9MBAp43DKThEs6", name: "Symbol of Elements", aeId: "SymAeElements0", pick: { title: "Choose a damage type", label: "sy_el_pick", opts: ELEMENT_OPTS } },
  { n: 10, key: "enmity", id: "2mTstptu58Hn1b9f", name: "Symbol of Enmity", aeId: "SymAeEnmity000" },
  { n: 11, key: "flux", id: "FDlP2u6SiLix3zzP", name: "Symbol of Flux", aeId: "SymAeFlux00000", pick: { title: "Choose a status effect", label: "sy_fx_pick",
    opts: [["Dazed: immune", "🌀"], ["Shaken: immune", "😨"], ["Slow: immune", "🐌"], ["Weak: immune", "💢"], ["Dazed: not immune", "🌀"], ["Shaken: not immune", "😨"], ["Slow: not immune", "🐌"], ["Weak: not immune", "💢"]] } },
  { n: 12, key: "growth", id: "3mKQ5HXus6N0wAU8", name: "Symbol of Growth", aeId: "SymAeGrowth000" },
  { n: 13, key: "prosperity", id: "O0eepEPleJLUVdi7", name: "Symbol of Prosperity", aeId: "SymAeProsper00" },
  { n: 14, key: "protection", id: "6nF1uj5XvM1Hfh9k", name: "Symbol of Protection", aeId: "SymAeProtect00", pick: { title: "Choose a damage type", label: "sy_pr_pick", opts: ELEMENT_OPTS } },
  { n: 15, key: "rebellion", id: "G2rLrPo3SDld0Z38", name: "Symbol of Rebellion", aeId: "SymAeRebel0000" },
  { n: 16, key: "revenge", id: "nNie5LwpQjurSjRm", name: "Symbol of Revenge", aeId: "SymAeRevenge00" },
  { n: 17, key: "sacrifice", id: "SqrPvfWhxjd3jE1z", name: "Symbol of Sacrifice", aeId: "SymAeSacrific0" },
  { n: 18, key: "sorcery", id: "6tNyJhauK6AiN2aF", name: "Symbol of Sorcery", aeId: "SymAeSorcery00" },
  { n: 19, key: "weakness", id: "gmS3NysUqducnuTe", name: "Symbol of Weakness", aeId: "SymAeWeakness0", pick: { title: "Choose a damage type", label: "sy_wk_pick", opts: ELEMENT_OPTS } },
];
export const WAVE1 = SYMBOLS.slice(0, 4);
const pad2 = (n) => String(n).padStart(2, "0");
export const codeOf = (s, choice = 0) => s.n * 100 + choice;

/* ── the effects a bearer carries ── */
const rc = (name, rows, reactions) => ({ name, effect_table: Object.fromEntries(rows.map((r, i) => [String(i), r])), reaction_config_table: Object.fromEntries(reactions.map((r, i) => [String(i), r])) });
const LOSS = "5 + 5 * (CHAR_LEVEL >= 20) + 10 * (CHAR_LEVEL >= 40)";   // the symbolist's level, baked when the symbol lands
// Spells and Skills are both action kind "Skill" in the engine; an Inventory skill (Symbolism) is not the Skill action.
const FORBIDDEN = {
  Attack: { reaction_action_kind: "Attack" }, Guard: { reaction_action_kind: "Guard" }, Objective: { reaction_action_kind: "Objective" },
  Spell: { condition_formula: "ACTION_IS_SPELL == 1" }, Skill: { condition_formula: "ACTION_IS_SKILL == 1 && SKILL_HAS_TAG_INVENTORY == 0" },
};
function reactionOf(s, label) {
  if (s.key === "truth") return rc("Symbol of Truth",
    [{ effect_kind: "adjust_accuracy", effect_label: "sy_truth_acc", accuracy_operation: "add", accuracy_amount: "2" }],
    [{ reaction_trigger: "creature_targeted_by_action", reaction_source: "self", reaction_passive_mode: "force", condition_formula: "ACTION_IS_ATTACK + ACTION_IS_OFFENSIVE_SPELL >= 1", reaction_effect_ref: "sy_truth_acc" }]);
  if (s.key === "forbiddance") return rc("Symbol of Forbiddance", [
    { effect_kind: "chain", effect_label: "sy_fb", chain_steps: "sy_fb_fx, sy_fb_hp, sy_fb_mp" },
    { effect_kind: "play_animation", effect_label: "sy_fb_fx", action_ref: `Item.${FX_ID}#forbiddance`, target_ref: "self" },
    { effect_kind: "consume_resource", effect_label: "sy_fb_hp", consume_resource: "hp", consume_amount: LOSS, on_empty: "drain", target_ref: "self" },
    { effect_kind: "consume_resource", effect_label: "sy_fb_mp", consume_resource: "mp", consume_amount: LOSS, on_empty: "drain", target_ref: "self" },
  ], [{ reaction_trigger: "creature_performs_action", reaction_source: "self", reaction_passive_mode: "force", ...FORBIDDEN[label], reaction_effect_ref: "sy_fb" }]);
  if (s.key === "rebirth") return rc("Symbol of Rebirth", [
    { effect_kind: "chain", effect_label: "sy_rb", chain_steps: "sy_rb_cap, sy_rb_card, sy_rb_wait, sy_rb_fx" },
    { effect_kind: "adjust_damage", effect_label: "sy_rb_cap", damage_stage: "incoming", damage_operation: "cap", damage_amount: "CUR_HP - 1", consume_self: true },
    { effect_kind: "notify", effect_label: "sy_rb_card", notify_type: "card", notify_message: "Symbol of Rebirth", notify_abort: false },
    { effect_kind: "delay", effect_label: "sy_rb_wait", delay_ms: "200" },
    { effect_kind: "play_animation", effect_label: "sy_rb_fx", action_ref: `Item.${FX_CAM_ID}#rebirth`, target_ref: "self" },
  ], [{ reaction_trigger: "creature_takes_damage", reaction_source: "self", reaction_passive_mode: "ask", reaction_damage_outcome: "would_reduce_to_zero", reaction_effect_ref: "sy_rb" }]);
  if (s.key === "elements") return rc("Symbol of Elements", [
    { effect_kind: "chain", effect_label: "sy_el", chain_steps: "sy_el_mp, sy_el_fx, sy_el_turn" },
    { effect_kind: "consume_resource", effect_label: "sy_el_mp", consume_resource: "mp", consume_amount: "floor(ACTION_TOTAL_DAMAGE / 3)", on_empty: "abort", target_ref: "self" },
    { effect_kind: "play_animation", effect_label: "sy_el_fx", action_ref: `Item.${FX_ID}#elements:${label.toLowerCase()}`, target_ref: "trigger_actor" },
    { effect_kind: "change_damage_element", effect_label: "sy_el_turn", change_element: label.toLowerCase() },
  ], [{ reaction_trigger: "creature_will_deal_damage", reaction_source: "self", reaction_passive_mode: "ask", reaction_effect_ref: "sy_el", reaction_when_text: "Before the bearer deals damage", reaction_cost_text: "MP: one third of the damage" }]);
  return null;   // the others are plain changes, or rules the engine reads off the symbol itself (symbols.js, snapshot.js, target-survey.js)
}
// what the bearer's sheet changes
function changesOf(s, label) {
  const ch = (key, value, mode = 5, priority = 30) => ({ key, mode, priority, value });
  if (s.key === "metamorphosis") return [ch("flags.fabula-ultima-companion.species_override", label.toUpperCase())];
  if (s.key === "protection") return [ch("affinity_" + AFF[label], 'aeAffinityFloor("RS")', 5, 20)];
  if (s.key === "weakness") return [ch("damage_receiving_mod_" + label.toLowerCase(), "-5", 2, 20)];   // a reduction of -5
  if (s.key === "despair") return [ch("heal_receiving_mod_all", "-0.5", 2, 20), ch("mp_receiving_mod_all", "-0.5", 2, 20)];
  if (s.key === "binding") return ["dex", "ins", "mig", "wlp"].map((a) => ch(a + "_current", `aeAttrCap("${a}_base")`, 5, 900));
  if (s.key === "flux") { const [st, way] = label.split(": "); return [way === "immune" ? ch("condition_" + st.toLowerCase(), 'aeAffinityFloor("IM")', 5, 20) : ch("condition_" + st.toLowerCase(), 'aeAffinityCap("NA")', 5, 900)]; }
  return [];
}
const TEXT = {
  truth: () => "<p>Attacks and offensive spells that target the bearer gain <strong>+2</strong> to their Check. Each bearer targeted adds its own bonus.</p><p>Checks to Study or locate the bearer gain <strong>+2</strong>.</p>",
  forbiddance: (l) => `<p>When the bearer takes the <strong>${l}</strong> action, they first lose HP and MP.</p>`,
  metamorphosis: (l) => `<p>Skills and effects treat the bearer as <strong>${l}</strong>.</p>`,
  binding: () => "<p>The bearer's Attribute dice can't be higher than their base size.</p>",
  creation: () => "<p>When the bearer needs to spend Inventory Points in a conflict, they may destroy this symbol to spend <strong>none</strong>.</p>",
  despair: () => "<p>The bearer recovers half as much HP and MP in conflicts.</p>",
  destiny: () => "<p>After the bearer makes a Check, the Symbolist may spend <strong>1 Fabula Point</strong> to make them reroll both dice. Once per Check. Not on a critical success or fumble.</p>",
  elements: (l) => `<p>When the bearer deals damage, the Symbolist may spend MP equal to one third of the total damage. All of that damage becomes <strong>${l}</strong>.</p>`,
  enmity: () => "<p>While the bearer is in Crisis, enemies' attacks and offensive spells must include them among the targets, if possible.</p>",
  flux: (l) => { const [st, way] = l.split(": "); return way === "immune" ? `<p>The bearer is immune to <strong>${st}</strong>.</p>` : `<p>The bearer loses immunity to <strong>${st}</strong> and can't gain it.</p>`; },
  growth: () => "<p>The bearer's spells with a target of \"Up to three creatures\" can target up to <strong>four</strong>. The fourth target's MP is paid as usual.</p>",
  prosperity: () => "<p>When the bearer spends 1 Fabula Point to invoke a Trait or Bond, they receive <strong>100 zenit</strong>.</p>",
  protection: (l) => `<p>The bearer has Resistance to <strong>${l}</strong> damage.</p>`,
  rebellion: () => "<p>If a Villain is present, the bearer's Opposed Checks are a critical success when both dice show the same number (unless it is a fumble).</p>",
  revenge: () => "<p>When a creature in Crisis hits the bearer with an attack or offensive spell, that creature recovers <strong>5 HP</strong> and <strong>5 MP</strong>.</p>",
  sacrifice: () => "<p>When the bearer suffers damage, the Symbolist may destroy this symbol to suffer the same amount of damage instead of them.</p>",
  sorcery: () => "<p>Spells that target the bearer cost <strong>5 MP</strong> less in total (minimum 5 MP). Each bearer targeted counts.</p>",
  weakness: (l) => `<p>The bearer suffers <strong>5</strong> extra damage from sources of <strong>${l}</strong> damage.</p>`,
  rebirth: () => "<p>When damage would reduce the bearer to 0 HP, they may destroy this symbol to stay at <strong>1 HP</strong>.</p>",
};
// Destiny sits on the Symbolist's own copy of the symbol: they spend the point, on any bearer's Check.
export function ownerRows(s) {
  if (s.key !== "destiny") return null;
  return {
    effects: [
      { $deleted: false, effect_label: "sy_ds", effect_kind: "chain", chain_steps: "sy_ds_fp, sy_ds_fx, sy_ds_roll" },
      { $deleted: false, effect_label: "sy_ds_fp", effect_kind: "consume_resource", consume_resource: "fp", consume_amount: "1", on_empty: "abort", target_ref: "self" },
      { $deleted: false, effect_label: "sy_ds_fx", effect_kind: "play_animation", action_ref: `Item.${FX_ID}#destiny`, target_ref: "trigger_subject" },
      { $deleted: false, effect_label: "sy_ds_roll", effect_kind: "check_reroll" },
    ],
    reactions: [{ $deleted: false, reaction_trigger: "creature_performs_action", reaction_source: "all", reaction_passive_mode: "ask", reaction_effect_ref: "sy_ds",
      condition_formula: "ACTION_ROLLS_ACCURACY == 1 && ATTACK_IS_CRIT == 0 && ATTACK_IS_FUMBLE == 0 && SUBJECT_BEARS_MY_SYMBOL_DESTINY == 1 && CUR_FP >= 1" }],
  };
}
// the picker's text: the effect's own, with the choice still open
const plain = (html) => html.replace(/<\/p><p>/g, " ").replace(/<[^>]+>/g, "").trim();
const OPEN = {
  forbiddance: "Choose an action type. When the bearer takes that action, they first lose HP and MP: 5 each, 10 from level 20, 20 from level 40.",
  metamorphosis: "Choose a Species. Skills and effects treat the bearer as that Species. Not for player characters.",
  elements: "Choose a damage type. When the bearer deals damage, you may spend MP equal to one third of the total damage. All of that damage becomes the chosen type.",
  flux: "Choose Dazed, Shaken, Slow or Weak. The bearer is immune to it, or loses immunity to it and can't gain it.",
  protection: "Choose a damage type. The bearer has Resistance to it.",
  weakness: "Choose a damage type. The bearer suffers 5 extra damage from sources of that type.",
};
export const symbolBlurb = (s) => OPEN[s.key] ?? plain(TEXT[s.key](null));
export function symbolEffects(s) {
  const opts = s.pick?.opts ?? [[null, null]];
  return opts.map(([label, chip], i) => {
    const choice = s.pick ? i + 1 : 0, name = label ? `${s.name} (${label})` : s.name;
    const fu = {
      category: "marker", aeFamily: "symbol", familyEvictsOtherCasters: true, crossScene: true, directorPermanent: true,
      symbol: { key: s.key, code: codeOf(s, choice), ...(label ? { choice: label, chip } : {}), ...(s.npcOnly ? { npcOnly: true } : {}) },
    };
    if (s.key === "truth") fu.checksAgainst = { study: 2, locate: 2 };
    const r = reactionOf(s, label);
    if (r) fu.reactionConfig = { ...r, name };
    return {
      _id: s.aeId + pad2(choice), name, img: GLYPH(s.key), transfer: false, disabled: false, duration: {}, statuses: ["fud-symbol-" + s.key],
      changes: changesOf(s, label),
      description: TEXT[s.key](label) + "<p>Lasts until destroyed. One symbol per creature.</p>", system: { tags: [] }, flags: { "fabula-ultima-companion": fu },
    };
  });
}

/* ── Symbolism's rows ── */
const row = (effect_label, effect_kind, extra) => ({ $deleted: false, effect_label, effect_kind, ...extra });
const set = (label, v, n, extra = {}) => row(label, "prompt_number", { prompt_var: v, prompt_min: String(n), prompt_max: String(n), ...extra });
export function symbolismRows(symbols = SYMBOLS) {
  const rows = [];
  const opt = (s) => "sy_" + s.key;
  const own = (s) => "HAS_SKILL_" + s.name.toUpperCase().replace(/ /g, "_") + " == 1";
  rows.push(row("sy_go", "chain", { chain_steps: "sy_root, sy_ally_t, sy_self, sy_ally, sy_load, sy_pay, sy_free" }));
  rows.push(row("sy_root", "open_action_menu", { menu_title: "Symbolism", menu_subtitle: "Choose a symbol to create.", menu_pick_count: "1", menu_hide_disabled: true,
    menu_option_labels: symbols.map((s) => s.name).join("|"), menu_option_refs: symbols.map(opt).join(", "), menu_option_icons: symbols.map((s) => GLYPH(s.key)).join("|"), menu_option_descriptions: symbols.map(symbolBlurb).join("|") }));
  for (const s of symbols) {
    rows.push(row(opt(s), "chain", { menu_label: s.name, condition_formula: own(s), chain_steps: s.pick ? `${s.pick.label}, sy_how` : `sy_set_${s.n}00, sy_how` }));
    if (!s.pick) { rows.push(set(`sy_set_${s.n}00`, "sy", codeOf(s))); continue; }
    rows.push(row(s.pick.label, "open_action_menu", { menu_title: s.pick.title, menu_pick_count: "1", menu_option_labels: s.pick.opts.map((o) => o[0]).join("|"), menu_option_refs: s.pick.opts.map((_, i) => `sy_set_${codeOf(s, i + 1)}`).join(", "), menu_option_descriptions: s.pick.opts.map((o) => plain(TEXT[s.key](o[0]))).join("|") }));
    s.pick.opts.forEach((o, i) => rows.push(set(`sy_set_${codeOf(s, i + 1)}`, "sy", codeOf(s, i + 1), { menu_label: o[0] })));
  }
  const npc = symbols.filter((s) => s.npcOnly).map((s) => `floor(VAR_SY / 100) != ${s.n}`).join(" && ") || "1";
  rows.push(row("sy_how", "open_action_menu", { menu_title: "Apply to", menu_subtitle: "A creature bears one symbol.", menu_pick_count: "1", menu_option_labels: "Yourself|An ally|Free attack", menu_option_refs: "sy_how_self, sy_how_ally, sy_how_atk",
    menu_option_descriptions: "You bear it.|One ally you can see.|No damage. A copy on each enemy hit." }));
  const dim = { condition_formula: npc, disable_ui_type: "dim", disabled_reason: "Not for player characters" };
  rows.push(set("sy_how_self", "sy_how", 1, { menu_label: "Yourself", ...dim }), set("sy_how_ally", "sy_how", 2, { menu_label: "An ally", ...dim }), set("sy_how_atk", "sy_how", 3, { menu_label: "Free attack" }));
  rows.push(row("sy_ally_t", "targeting", { condition_formula: "VAR_SY_HOW == 2", candidate_source: "combat", category: "ally", exclude_self: true, count: "1", mode: "exact", auto_confirm_when_obvious: false, target_prompt: "Choose an ally", on_condition_fail: "skip" }));
  rows.push(row("sy_self", "place_symbol", { creation_pays_ip: "2", condition_formula: "VAR_SY_HOW == 1", symbol_code: "VAR_SY", symbol_fx: "inscribe", target_ref: "self", on_condition_fail: "skip" }));
  rows.push(row("sy_ally", "place_symbol", { creation_pays_ip: "2", condition_formula: "VAR_SY_HOW == 2", symbol_code: "VAR_SY", symbol_fx: "inscribe", target_ref: "sy_ally_t", on_condition_fail: "skip" }));
  rows.push(row("sy_load", "place_symbol", { creation_pays_ip: "2", condition_formula: "VAR_SY_HOW == 3", symbol_code: "VAR_SY", symbol_fx: "load", target_ref: "self", on_condition_fail: "skip" }));
  rows.push(row("sy_pay", "consume_resource", { condition_formula: "VAR_SY_PAID == 0", on_condition_fail: "skip", consume_resource: "ip", consume_amount: "2", on_empty: "abort", target_ref: "self" }));
  rows.push(row("sy_free", "free_action", { condition_formula: "VAR_SY_HOW == 3", action_ref: "Attack", free_no_damage: true, on_hit_effect_refs: "sy_hit", on_condition_fail: "skip" }));
  rows.push(row("sy_hit", "place_symbol", { symbol_code: "VAR_SY", symbol_fx: "stamp", target_ref: "hit_action_targets" }));
  return rows;
}
export const SYMBOLISM_PROPS = {
  skill_type: "Active", skill_tags: "inventory", cost: "-", skill_target: "Self", skill_range: "-", isReaction: false,
  on_activate_effect_ref: "sy_go", pre_activate_effect_ref: "sy_go", animation_damage_timing_options: "resolve",
  availability_formula: "CUR_IP + HAS_SKILL_DEEP_POCKETS + 2 * BEARS_SYMBOL_CREATION >= 2", availability_reason: "Need 2 IP",
  implementation_note: "Counts as the Inventory action. Symbols are effects on their bearers (battle-director/symbols.js). Limit SL + 1; the free attack deals no damage. Battle only: symbols cannot be created outside a conflict yet.",
};
export const SYMBOLISM_ID = "imDsng4lIXvSkhx4";

/* ── wave 3: class and Heroic Skills ── */
const tbl = (rows) => rows.map((r) => ({ $deleted: false, ...r }));
export const SKILLS3 = [
  { id: "IhVYx6OZYAUtd9s7", name: "Arcane Mark", props: { isReaction: true },
    effects: tbl([
      { effect_label: "am", effect_kind: "chain", chain_steps: "am_dmg, am_pick, am_fx, am_mark" },
      { effect_label: "am_dmg", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: "5" },
      { effect_label: "am_pick", effect_kind: "targeting", candidate_source: "hit_action_targets", count: "1", mode: "exact", auto_confirm_when_obvious: true, auto_target: "skip", skip_when_passive: false, target_prompt: "Arcane Mark: choose a creature" },
      { effect_label: "am_fx", effect_kind: "play_animation", action_ref: `Item.${FX_ID}#arcane`, target_ref: "am_pick" },
      { effect_label: "am_mark", effect_kind: "apply_ae", ae_template_ref: "Arcane Mark", ae_duplicate_mode: "replace_per_caster", ae_duration_rounds: "scene", target_ref: "am_pick" },
    ]),
    reactions: tbl([{ reaction_trigger: "creature_will_deal_damage", reaction_source: "self", reaction_passive_mode: "on", reaction_action_kind: "Attack", condition_formula: "ATTACK_IS_ARCANE == 1 && DAMAGE_IS_HP == 1", reaction_effect_ref: "am" }]),
    ae: { _id: "SymAeArcaneMark0", name: "Arcane Mark", transfer: false, disabled: false, duration: {}, statuses: ["fud-arcane-mark"], changes: [], system: { tags: [] },
      description: "<p>If the next offensive spell of the one who marked the bearer targets only them, its Magic Check is a <strong>critical success</strong> when both dice show the same number (unless it is a fumble).</p>",
      flags: { "fabula-ultima-companion": { category: "marker", arcaneMark: true } } } },
  { id: "zNDftXNAZ5IkXC4g", name: "Clean Slate", props: { skill_type: "Active", cost: "5 x T MP", skill_target: "Up to six creatures", isCheck: false, on_activate_effect_ref: "cs", animation_damage_timing_options: "resolve" },
    effects: tbl([
      { effect_label: "cs", effect_kind: "chain", chain_steps: "cs_fx, cs_status, cs_spells" },
      { effect_label: "cs_fx", effect_kind: "play_animation", action_ref: `Item.${FX_ID}#clean`, target_ref: "action_targets" },
      { effect_label: "cs_status", effect_kind: "remove_tagged_ae", filter_tag: "debuff", count: "all", target_ref: "action_targets" },
      { effect_label: "cs_spells", effect_kind: "remove_scene_spells", target_ref: "action_targets" },
    ]) },
];
