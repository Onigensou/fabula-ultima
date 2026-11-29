// Symbolist wave 1: the skill data (pure, no Foundry globals at import), used by 2026-11-29-symbolist-wave1 and by tests.
// Symbolism asks everything before the card (symbol, its choice, who bears it), then places it: place_symbol (skill-effects.js)
// finds the symbol's effect by code and runs the limit, the replacement and the animation.
// Codes: symbol number × 100 + choice (1..n; 0 = the symbol has no choice).
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
export const GLYPH = (key) => FORGE + "Skill%20Icon/Symbolist/sym_" + key + ".png";
export const FX_ID = "SymbolistFx00001";       // moves on the live board
export const FX_CAM_ID = "SymbolistFx00002";   // moves that drive the camera

// number, item id, name, choice list [label, chip, extra]
export const SYMBOLS = [
  { n: 1, key: "truth", id: "QyNjHX9cSR3Jsx3Q", name: "Symbol of Truth", aeId: "SymAeTruth0000" },
  { n: 2, key: "forbiddance", id: "0Doec27Z57up2Qad", name: "Symbol of Forbiddance", aeId: "SymAeForbid000", pick: { title: "Choose the forbidden action", label: "sy_forb_pick",
    opts: [["Attack", "⚔️"], ["Guard", "🛡️"], ["Objective", "❗"], ["Spell", "📕"], ["Skill", "💥"]] } },
  { n: 3, key: "metamorphosis", id: "luor6LcKMyoRc8pS", name: "Symbol of Metamorphosis", aeId: "SymAeMeta00000", npcOnly: true, pick: { title: "Choose a Species", label: "sy_meta_pick",
    opts: [["Beast", "🐾"], ["Construct", "⚙️"], ["Demon", "😈"], ["Elemental", "🌀"], ["Monster", "🦴"], ["Plant", "🌿"], ["Undead", "💀"]] } },
  { n: 4, key: "rebirth", id: "MDVJf5qFlYOd5XWv", name: "Symbol of Rebirth", aeId: "SymAeRebirth00" },
];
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
  return null;   // Metamorphosis is a plain species override
}
const TEXT = {
  truth: () => "<p>Attacks and offensive spells that target the bearer gain <strong>+2</strong> to their Check. Each bearer targeted adds its own bonus.</p><p>Checks to Study or locate the bearer gain <strong>+2</strong>.</p>",
  forbiddance: (l) => `<p>When the bearer takes the <strong>${l}</strong> action, they first lose HP and MP.</p>`,
  metamorphosis: (l) => `<p>Skills and effects treat the bearer as <strong>${l}</strong>.</p>`,
  rebirth: () => "<p>When damage would reduce the bearer to 0 HP, they may destroy this symbol to stay at <strong>1 HP</strong>.</p>",
};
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
      changes: s.key === "metamorphosis" ? [{ key: "flags.fabula-ultima-companion.species_override", mode: 5, priority: 30, value: label.toUpperCase() }] : [],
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
    menu_option_labels: symbols.map((s) => s.name).join("|"), menu_option_refs: symbols.map(opt).join(", "), menu_option_icons: symbols.map((s) => GLYPH(s.key)).join("|") }));
  for (const s of symbols) {
    rows.push(row(opt(s), "chain", { menu_label: s.name, condition_formula: own(s), chain_steps: s.pick ? `${s.pick.label}, sy_how` : `sy_set_${s.n}00, sy_how` }));
    if (!s.pick) { rows.push(set(`sy_set_${s.n}00`, "sy", codeOf(s))); continue; }
    rows.push(row(s.pick.label, "open_action_menu", { menu_title: s.pick.title, menu_pick_count: "1", menu_option_labels: s.pick.opts.map((o) => o[0]).join("|"), menu_option_refs: s.pick.opts.map((_, i) => `sy_set_${codeOf(s, i + 1)}`).join(", ") }));
    s.pick.opts.forEach((o, i) => rows.push(set(`sy_set_${codeOf(s, i + 1)}`, "sy", codeOf(s, i + 1), { menu_label: o[0] })));
  }
  const npc = symbols.filter((s) => s.npcOnly).map((s) => `floor(VAR_SY / 100) != ${s.n}`).join(" && ") || "1";
  rows.push(row("sy_how", "open_action_menu", { menu_title: "Apply to", menu_subtitle: "A creature bears one symbol.", menu_pick_count: "1", menu_option_labels: "Yourself|An ally|Free attack", menu_option_refs: "sy_how_self, sy_how_ally, sy_how_atk",
    menu_option_descriptions: "You bear it.|One ally you can see.|No damage. A copy on each enemy hit." }));
  const dim = { condition_formula: npc, disable_ui_type: "dim", disabled_reason: "Not for player characters" };
  rows.push(set("sy_how_self", "sy_how", 1, { menu_label: "Yourself", ...dim }), set("sy_how_ally", "sy_how", 2, { menu_label: "An ally", ...dim }), set("sy_how_atk", "sy_how", 3, { menu_label: "Free attack" }));
  rows.push(row("sy_ally_t", "targeting", { condition_formula: "VAR_SY_HOW == 2", candidate_source: "combat", category: "ally", exclude_self: true, count: "1", mode: "exact", auto_confirm_when_obvious: false, target_prompt: "Choose an ally", on_condition_fail: "skip" }));
  rows.push(row("sy_self", "place_symbol", { condition_formula: "VAR_SY_HOW == 1", symbol_code: "VAR_SY", symbol_fx: "inscribe", target_ref: "self", on_condition_fail: "skip" }));
  rows.push(row("sy_ally", "place_symbol", { condition_formula: "VAR_SY_HOW == 2", symbol_code: "VAR_SY", symbol_fx: "inscribe", target_ref: "sy_ally_t", on_condition_fail: "skip" }));
  rows.push(row("sy_load", "place_symbol", { condition_formula: "VAR_SY_HOW == 3", symbol_code: "VAR_SY", symbol_fx: "load", target_ref: "self", on_condition_fail: "skip" }));
  rows.push(row("sy_pay", "consume_resource", { consume_resource: "ip", consume_amount: "2", on_empty: "abort", target_ref: "self" }));
  rows.push(row("sy_free", "free_action", { condition_formula: "VAR_SY_HOW == 3", action_ref: "Attack", free_no_damage: true, on_hit_effect_refs: "sy_hit", on_condition_fail: "skip" }));
  rows.push(row("sy_hit", "place_symbol", { symbol_code: "VAR_SY", symbol_fx: "stamp", target_ref: "hit_action_targets" }));
  return rows;
}
export const SYMBOLISM_PROPS = {
  skill_type: "Active", skill_tags: "inventory", cost: "-", skill_target: "Self", skill_range: "-", isReaction: false,
  on_activate_effect_ref: "sy_go", pre_activate_effect_ref: "sy_go", animation_damage_timing_options: "resolve",
  availability_formula: "CUR_IP + HAS_SKILL_DEEP_POCKETS >= 2", availability_reason: "Need 2 IP",
  implementation_note: "Counts as the Inventory action. Symbols are effects on their bearers (battle-director/symbols.js). Limit SL + 1; the free attack deals no damage. Battle only: symbols cannot be created outside a conflict yet.",
};
export const SYMBOLISM_ID = "imDsng4lIXvSkhx4";
