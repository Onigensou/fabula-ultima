/**
 * Migration: 2026-12-21-floralist-reactions  (Floralist skills move into the reaction hand)
 * ---------------------------------------------------------------------------
 * Review r2 approved (https://claude.ai/artifact/1Dz3KgeL2qqjVQfDSMd5V6). Rule for players: the Garden panel is the
 * garden (seed effects, Clock, Green Thumb, Uproot); the reaction hand is your skills ("when X happens, you may").
 *  - Tree of Life + Greater Chloromancy: ask rows on the new `magiseed_leaves_garden` trigger, which
 *    floralist-garden.seedLeaves raises on the Floralist right after the leave animation (no extra panel).
 *    Tree of Life = the standard target pick (a creature in Crisis) + the heal. Greater Chloromancy = 20 MP, then the
 *    Garden panel's row pick (that choice is about the seed); its gate flag is set by the garden code.
 *  - Battle Gardening: two ask rows (Attack / Spell) on creature_finishes_action, source skill Chloromancy.
 *  - Brambleheart: its fill row turns from force to ask (a reaction card after HP loss), gated on Crisis and an
 *    unfilled Clock.
 * Updates only, no deletes. Idempotent.
 */
export const key = "2026-12-21-floralist-reactions";
export const description = "Floralist: Tree of Life, Greater Chloromancy, Battle Gardening and Brambleheart become reaction cards (new magiseed_leaves_garden trigger).";

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function upsertRows(item, field, rows, upd, keyOf) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => keyOf(t[x]) === keyOf(row));
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRefTrigger = (r) => `${r?.reaction_effect_ref ?? ""}|${r?.reaction_trigger ?? ""}`;
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.reactions) upsertRows(it, "reaction_config_table", s.reactions, upd, byRefTrigger);
    if (s.effects) upsertRows(it, "effect_table", s.effects, upd, byLabel);
    try {
      const n = Object.keys(upd).length;
      if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

const LEAVES = "magiseed_leaves_garden";
const TREE = {
  props: { isReaction: true, implementation_note: "Automated: when a magiseed leaves your garden (full Clock, Graft, Wrathful Carnation's uproot), Tree of Life is a reaction card in your hand while a creature is in Crisis. Play it, then pick the creature: it recovers 5 + SL × 5 HP. Pass skips it." },
  reactions: [{ reaction_effect_ref: "tl_root", reaction_trigger: LEAVES, reaction_passive_mode: "ask", reaction_source: "self",
    condition_formula: "ANY_ALLY_IN_CRISIS + ANY_ENEMY_IN_CRISIS + AE_COUNT_CRISIS > 0" }],
  effects: [
    { effect_label: "tl_root", effect_kind: "chain", chain_steps: "tl_pick, tl_heal, tl_anim" },
    { effect_label: "tl_pick", effect_kind: "targeting", candidate_source: "combat", exclude_defeated: true, target_filter: "AE_COUNT_CRISIS > 0",
      mode: "exact", count: "1", skip_when_passive: false, auto_confirm_when_obvious: true, iteration_mode: "together", target_prompt: "Tree of Life: a creature in Crisis recovers HP" },
    { effect_label: "tl_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: "5 + SL * 5", target_ref: "tl_pick", on_empty: "skip" },
    { effect_label: "tl_anim", effect_kind: "floralist_anim", anim_take: "fl_heal", anim_variant: "{\"seed\":\"s-lily\",\"t\":2}", target_ref: "tl_pick" },
  ],
};
const GREATER = {
  props: { isReaction: true, implementation_note: "Automated: once per turn, when a magiseed with \"at the end of your turn\" rows leaves your garden and you have 20 MP, Greater Chloromancy is a reaction card in your hand. Play it: the Garden panel lists the seed's rows; pick one, pay 20 MP, and it fires now (any section). Closing the panel gives the card back. The plant-control part is story (ask the GM)." },
  reactions: [{ reaction_effect_ref: "gc_go", reaction_trigger: LEAVES, reaction_passive_mode: "ask", reaction_source: "self", condition_formula: "FLAG_GARDEN_GREATER_OK == 1", reaction_cost_text: "20 MP" }],
  effects: [{ effect_label: "gc_go", effect_kind: "floralist_greater" }],
};
const BG = {
  props: { isReaction: true, implementation_note: "Automated: right after Chloromancy plants a seed (not after Graft), two reaction cards: Battle Gardening: Attack (a free attack with an equipped weapon) and Battle Gardening: Spell (a free spell up to 5 + SL × 5 MP; you pay its MP). High Roll counts as 0. Playing one closes both (one free action per plant); Pass skips them." },
  reactions: [
    { reaction_effect_ref: "bg_atk", reaction_trigger: "creature_finishes_action", reaction_passive_mode: "ask", reaction_source: "self", reaction_source_skill: "Chloromancy",
      reaction_offer_label: "Battle Gardening: Attack", condition_formula: "FLAG_GARDEN_BG == 0" },
    { reaction_effect_ref: "bg_spl", reaction_trigger: "creature_finishes_action", reaction_passive_mode: "ask", reaction_source: "self", reaction_source_skill: "Chloromancy",
      reaction_offer_label: "Battle Gardening: Spell", reaction_cost_text: "The spell's MP", condition_formula: "FLAG_GARDEN_BG == 0" },
  ],
  effects: [
    { effect_label: "bg_atk", effect_kind: "chain", chain_steps: "bg_used, bg_atk_go" },
    { effect_label: "bg_spl", effect_kind: "chain", chain_steps: "bg_used, bg_spl_go" },
    { effect_label: "bg_used", effect_kind: "floralist_bg" },
    { effect_label: "bg_atk_go", effect_kind: "free_action", action_ref: "Attack", free_hr_as_zero: true, source_label: "Battle Gardening",
      menu_label: "Battle Gardening", menu_description: "Battle Gardening: a free attack (High Roll counts as 0)." },
    { effect_label: "bg_spl_go", effect_kind: "free_action", action_ref: "Spell", free_hr_as_zero: true, max_mp_cost: "5 + SL * 5", source_label: "Battle Gardening",
      menu_label: "Battle Gardening", menu_description: "Battle Gardening: a free spell up to 5 + SL × 5 MP (High Roll counts as 0)." },
  ],
};
const BRAMBLE = {
  props: { implementation_note: "Automated: Resistant to light and poison. After you lose HP while in Crisis with a seed planted (Clock not full), Brambleheart is a reaction card: play it to fill 1 section. Shadow Strike asks Dark or Poison; Poison adds 2 × your filled sections." },
  reactions: [{ reaction_effect_ref: "bh_fill", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "ask", reaction_source: "self", reaction_resource_filter: "hp",
    condition_formula: "FLAG_GARDEN_SEEDED == 1 && FLAG_GARDEN_T < 4 && AE_COUNT_CRISIS > 0" }],
};

export async function migrate(game, log = () => {}) {
  const out = [];
  const flo = (n) => copies(n).filter((i) => String(i.system?.props?.class ?? "") === "Floralist");
  await applyTo(flo("Tree of Life"), TREE, out);
  await applyTo(flo("Greater Chloromancy"), GREATER, out);
  await applyTo(flo("Battle Gardening"), BG, out);
  await applyTo(copies("Brambleheart"), BRAMBLE, out);
  for (const l of out) log(l);
  return out;
}
