/**
 * Migration: 2026-12-17-gourmet-made-with-love  (Made with Love as a card reaction, like Barrage / Linked Invocation)
 * ---------------------------------------------------------------------------
 * User 12-17: Made with Love works like the other "pay MP: add a target" reactions instead of a control baked into
 * the Kitchen / Cooking menu. Book: "When you use the Cooking Skill and choose to apply the effects of the delicacy to
 * yourself or an ally you can see, you may spend up to【SL × 10】MP. For every 10 MP you spend this way, apply the
 * delicacy's effects to an additional ally you can see."
 *   1. Made with Love, every copy: a creature_performs_action reaction (ask), only on a Serve cook (VAR_CK_MODE == 1,
 *      the Cooking chain's var, visible to performer-side reaction gates). Rows = Linked Invocation's pattern:
 *      add_target (up to SL allies, never the cook nor the ally already eating) + adjust_cost 10 MP × added.
 *   2. Cooking, every copy: ck_more (the allies the card gained, = action targets but the cook) joins ck_tgt as the
 *      dish's target for ck_anim and ck_serve. ck_go runs ck_more right after ck_tgt.
 * Rows are matched by label, so the anims migration's rows and any co-dev row stay as they are. Idempotent.
 */
export const key = "2026-12-17-gourmet-made-with-love";
export const description = "Gourmet: Made with Love becomes a card reaction (add up to SL allies to a Serve cook, 10 MP each); Cooking serves the added allies.";

const MWL_ID = "ptthimAjvjpNdtEP";
const COOKING_ID = "0Vih9E0FXoykGEf7";

export const MWL_REACTION = {
  reaction_trigger: "creature_performs_action", reaction_source: "self", reaction_passive_mode: "ask",
  reaction_action_kind: "Skill", reaction_effect_ref: "mwl_do", condition_formula: "VAR_CK_MODE == 1",
};
export const MWL_ROWS = [
  { effect_label: "mwl_do", effect_kind: "chain", chain_steps: "mwl_add, mwl_cost" },
  { effect_label: "mwl_add", effect_kind: "add_target", target_ref: "mwl_pick", menu_label: "Made with Love",
    menu_description: "Spend 10 MP per extra ally (up to SL): they eat the dish too." },
  { effect_label: "mwl_cost", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "add", cost_amount: "10 * ADDED_TARGET_COUNT",
    on_empty: "abort", target_ref: "self" },
  { effect_label: "mwl_pick", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "up_to", count: "SL",
    exclude_self: true, exclude_action_targets: true, exclude: "ck_tgt", target_prompt: "Made with Love: who else eats?",
    auto_target: "confirm", auto_confirm_when_obvious: false, skip_when_passive: false },
];
export const MWL_NOTE = "Automated: on a Serve cook (Cooking), a Made with Love button appears on the action card. Tap it to pick up to SL more allies, 10 MP each; they eat the dish too.";

const CK_MORE = { effect_label: "ck_more", effect_kind: "targeting", candidate_source: "action_targets", category: "ally", exclude_self: true,
  mode: "all", auto_target: "skip", allow_empty: true, condition_formula: "VAR_CK_MODE == 1", on_condition_fail: "skip" };

function copiesOf(id, name) {
  const out = [], w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items) => { for (const it of items) if (it.name === name && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it); };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const table = (it) => (it.system?.props?.effect_table && typeof it.system.props.effect_table === "object" ? it.system.props.effect_table : {});

export async function migrate(game, log = () => {}) {
  const out = [];
  // 1. Made with Love
  for (const it of copiesOf(MWL_ID, "Made with Love")) {
    const p = it.system?.props ?? {};
    if (Object.values(table(it)).some((r) => r?.effect_label === "mwl_do")) continue;
    const upd = { "system.props.isReaction": true, "system.props.implementation_note": MWL_NOTE, "system.props.reaction_config_table": { 0: MWL_REACTION } };
    for (const k of Object.keys(table(it))) upd[`system.props.effect_table.-=${k}`] = null;
    await it.update(upd);
    const rows = {}; MWL_ROWS.forEach((r, i) => { rows[i] = r; });
    await it.update({ "system.props.effect_table": rows });
    out.push(`~ ${where(it)}: card reaction`);
    void p;
  }
  // 2. Cooking: serve the allies the card gained
  for (const it of copiesOf(COOKING_ID, "Cooking")) {
    const t = table(it), entries = Object.entries(t);
    if (!entries.some(([, r]) => r?.effect_label === "ck_go")) continue;          // not on the Kitchen chain yet: wave 1 seeds it
    if (entries.some(([, r]) => r?.effect_label === "ck_more")) continue;
    const upd = {};
    for (const [k, r] of entries) {
      if (r?.effect_label === "ck_go") upd[`system.props.effect_table.${k}.chain_steps`] = String(r.chain_steps).replace(/\bck_tgt\b/, "ck_tgt, ck_more");
      if (r?.effect_label === "ck_anim" || r?.effect_label === "ck_serve") upd[`system.props.effect_table.${k}.target_ref`] = "ck_tgt,ck_more";
    }
    const next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
    upd[`system.props.effect_table.${next}`] = CK_MORE;
    await it.update(upd);
    out.push(`~ ${where(it)}: serves Made with Love's allies`);
  }
  if (!out.length) out.push("= Made with Love reaction already in place");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
