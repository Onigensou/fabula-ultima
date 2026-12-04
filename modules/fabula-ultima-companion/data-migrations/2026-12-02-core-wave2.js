/**
 * Migration: 2026-12-02-core-wave2  (core book skills, wave 2: seven text-only skills)
 * ---------------------------------------------------------------------------
 * Approved by the user 2026-12-02 (plan + mockup 4/4, rounds rmx5t7zdw / rmx5uuux0). Decisions: Heartbreaker outranks
 * Tempest Strike in the strike slot; a soldier talked away by Disarming Rhetoric counts as defeated.
 *  - Heartbreaker (Darkblade Heroic): on a hit, one creature, your turn, a Bond toward it, once per turn: pay half your
 *    current HP, +10 × Bond strength damage. Strike takeover (rank 25).
 *  - Fleeting Moment (Weaponmaster Heroic): a Counterattack made with a sword adds the High Roll to its damage. Takes
 *    Counterattack's place in the takeover (its own stopped-instant strike).
 *  - Withstand (Fury): after Guard without cover, recover SL × your strongest Bond in HP, then Might or Willpower is one
 *    die size higher (one round; Encourage's convention).
 *  - Disarming Rhetoric (Orator Heroic): a Shaken or in-Crisis soldier leaves the battle, counted as defeated; costs
 *    20 + half its level in MP. leave_combat "Counts as Defeated" (skill-effects.js).
 *  - Repetition (Orator Heroic): once per turn, after Condemn or Encourage, perform it again as a free action (MP paid).
 *  - Emergency Arcanum: already priced into Bind and Summon's summon cost; the variant (Arcanist Variant) gets it too.
 *  - Monkey Grip (Fury Heroic): two-handed flail / heavy / spear / sword weapons fit in one hand (one_hand_categories AE,
 *    shared/hand-slots.js, like Book and Blade).
 * Animations: module file attack-takeover-anims.js (moves/core-heroic), never item scripts.
 * Every copy (world, class sheets, actors, unlinked tokens), by name. Only the fields named here are written. Updates and
 * creates only, no deletes. Idempotent.
 */
export const key = "2026-12-02-core-wave2";
export const description = "Core book skills wave 2: Heartbreaker, Fleeting Moment, Withstand, Disarming Rhetoric, Repetition, Emergency Arcanum (variant summon), Monkey Grip.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// AE changes as stored (Foundry reorders the keys and may type the numbers): compared field by field
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const TURN_MARKER = { lifetimeMode: "target_turn_end" };

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

// one row table of an item: rows keyed by `keyField`; a missing row is added, a present one gets the named fields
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

export const SPEC = {
  "Heartbreaker": {
    flags: { attackTakeover: { slot: "strike", move: "heartbreaker", rank: 25, range: "melee", single: true, needsHit: true } },
    props: { isReaction: true, implementation_note: "Automated: on an attack that hits one creature on your turn while you have a Bond toward it (once per turn), you may pay half your current HP; the attack deals 10 × that Bond's strength extra damage. Replaces the attack's animation (strike slot, after Breach / Bone Crusher / Warning Shot, before Tempest Strike)." },
    reactions: [{ reaction_effect_ref: "hb_do", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: "ACTION_TARGET_COUNT == 1 && ON_MY_TURN == 1 && BOND_WITH_ANY_TARGET >= 1 && AE_COUNT_HEARTBREAKER == 0" }],
    effects: [
      { effect_label: "hb_do", effect_kind: "chain", chain_steps: "hb_cost, hb_mark, hb_dmg, hb_anim" },
      { effect_label: "hb_cost", effect_kind: "consume_resource", consume_resource: "hp", consume_amount: "floor(CUR_HP / 2)", on_empty: "skip", target_ref: "self" },
      { effect_label: "hb_mark", effect_kind: "apply_ae", ae_template_ref: "Heartbreaker", ae_duplicate_mode: "replace", target_ref: "self" },
      { effect_label: "hb_dmg", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: "10 * BOND_WITH_ANY_TARGET", target_ref: "hit_action_targets" },
      { effect_label: "hb_anim", effect_kind: "play_animation", action_ref: "Heartbreaker", target_ref: "hit_action_targets" },
    ],
    aes: [{ name: "Heartbreaker", changes: [], transfer: false, flags: { [M]: TURN_MARKER } }],
  },
  "Fleeting Moment": {
    flags: { attackTakeover: { slot: "windup", move: "fleeting", rank: 5, range: "melee", replaces: ["counter"], needsHit: true } },
    props: { isReaction: true, implementation_note: "Automated: a Counterattack made with a sword adds your High Roll to its damage. Its animation takes Counterattack's place." },
    reactions: [{ reaction_effect_ref: "fm_dmg", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "on", reaction_source: "self", reaction_passive_target: "self",
      condition_formula: "GRANTED_BY == \"Counterattack\" && USED_WEAPON_CATEGORY_IS_SWORD == 1" }],
    effects: [{ effect_label: "fm_dmg", effect_kind: "adjust_damage", damage_operation: "add", damage_stage: "outgoing", damage_amount: "HR", target_ref: "hit_action_targets" }],
  },
  "Withstand": {
    flags: { animSolo: { move: "withstand", take: 0 } },
    props: { isReaction: true, implementation_note: "Automated: after the Guard action without covering anyone, recover SL × your strongest Bond in HP, then choose Might or Willpower: one die size higher for one round." },
    reactions: [{ reaction_effect_ref: "wst_root", reaction_trigger: "creature_guards", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "DID_COVER_ALLY == 0" }],
    effects: [
      { effect_label: "wst_root", effect_kind: "chain", chain_steps: "wst_anim, wst_heal, wst_pick" },
      { effect_label: "wst_anim", effect_kind: "play_animation", action_ref: "Withstand", target_ref: "self" },
      { effect_label: "wst_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: "SL * BOND_STRENGTH_MAX", target_ref: "self" },
      { effect_label: "wst_pick", effect_kind: "open_action_menu", menu_title: "Withstand", menu_subtitle: "Choose the Attribute you treat as one die size higher (max d12).", menu_option_labels: "Might|Willpower", menu_option_refs: "wst_mig, wst_wlp", menu_pick_count: "1" },
      { effect_label: "wst_mig", effect_kind: "apply_ae", ae_template_ref: "Withstand (Might)", ae_duplicate_mode: "replace", ae_duration_rounds: "1", target_ref: "self" },
      { effect_label: "wst_wlp", effect_kind: "apply_ae", ae_template_ref: "Withstand (Willpower)", ae_duplicate_mode: "replace", ae_duration_rounds: "1", target_ref: "self" },
    ],
    aes: [
      { name: "Withstand (Might)", changes: [{ key: "mig_current", mode: 2, value: "2", priority: 1 }], transfer: false, flags: { [M]: { category: "buff" } } },
      { name: "Withstand (Willpower)", changes: [{ key: "wlp_current", mode: 2, value: "2", priority: 1 }], transfer: false, flags: { [M]: { category: "buff" } } },
    ],
  },
  "Disarming Rhetoric": {
    flags: { animSolo: { move: "disarm", take: 0 } },
    props: { on_activate_effect_ref: "dr_root", implementation_note: "Automated: target a soldier who is Shaken or in Crisis (anyone else: nothing happens). Pay 20 + half its level in MP; it leaves the battle and counts as defeated. Whether it can hear and understand you is up to the GM." },
    effects: [
      { effect_label: "dr_root", effect_kind: "chain", chain_steps: "dr_ok, dr_pay, dr_anim, dr_leave" },
      { effect_label: "dr_ok", effect_kind: "targeting", candidate_source: "action_targets", mode: "all", auto_target: "skip", target_filter: "RANK_IS_SOLDIER * ((HAS_STATUS_SHAKEN + HAS_STATUS_CRISIS) > 0)" },
      { effect_label: "dr_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "20 + floor(ACTION_TARGET_LEVEL / 2)", on_empty: "abort", target_ref: "self" },
      { effect_label: "dr_anim", effect_kind: "play_animation", action_ref: "Disarming Rhetoric", target_ref: "dr_ok" },
      { effect_label: "dr_leave", effect_kind: "leave_combat", leave_exit: "none", leave_counts_defeated: true, target_ref: "dr_ok" },
    ],
  },
  "Repetition": {
    props: { isReaction: true, implementation_note: "Automated: once per turn, after you use Condemn or Encourage, you may use it again at once as a free action (you still pay its MP)." },
    reactions: ["Condemn", "Encourage"].map((s) => ({ reaction_effect_ref: "rp_" + s.toLowerCase(), reaction_trigger: "creature_performs_action", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: `ON_MY_TURN == 1 && AE_COUNT_REPETITION == 0 && PERFORMED_SKILL == "${s}"` })),
    effects: [
      { effect_label: "rp_mark", effect_kind: "apply_ae", ae_template_ref: "Repetition", ae_duplicate_mode: "replace", target_ref: "self" },
      ...["Condemn", "Encourage"].flatMap((s) => [
        { effect_label: "rp_" + s.toLowerCase(), effect_kind: "chain", chain_steps: `rp_mark, rp_free_${s.toLowerCase()}` },
        { effect_label: "rp_free_" + s.toLowerCase(), effect_kind: "free_action", action_ref: s, menu_label: `Repetition: ${s} again`, menu_description: `Use ${s} again (same target or another); you still pay its MP.` }]),
    ],
    aes: [{ name: "Repetition", changes: [], transfer: false, flags: { [M]: TURN_MARKER } }],
  },
  "Emergency Arcanum": {
    props: { implementation_note: "Automated in Bind and Summon (and its variant): while you are in Crisis, summoning an Arcanum costs SL × 5 less MP." },
  },
  "Bind and Summon (variant)": {
    rowFields: [{ field: "effect_table", label: "arcanum_control", set: { summon_cost_formula: "30 - HAS_STATUS_CRISIS * SL_EMERGENCY_ARCANUM * 5" } }],
  },
  "Monkey Grip": {
    props: { implementation_note: "Automated: two-handed flail, heavy, spear and sword weapons fit in one hand slot." },
    aes: [{ name: "Monkey Grip", changes: [{ key: "one_hand_categories", mode: 0, value: "flail heavy spear sword", priority: 20 }], transfer: true, flags: {} }],
  },
};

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
      for (const rf of s.rowFields ?? []) {
        const t = it.system?.props?.[rf.field] ?? {}, k = Object.keys(t).find((x) => t[x] && t[x].$deleted !== true && String(t[x].effect_label ?? "").trim() === rf.label);
        if (k == null) { out.push(`! ${where(it)}: no ${rf.label} row, left alone`); continue; }
        for (const [f, v] of Object.entries(rf.set)) if (!same(t[k]?.[f], v)) upd[`system.props.${rf.field}.${k}.${f}`] = v;
      }
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        // the AE templates the rows name (create when missing, else keep their changes / flags in step)
        const create = [];
        for (const ae of s.aes ?? []) {
          const have = it.effects.find((e) => e.name === ae.name);
          if (!have) { create.push({ name: ae.name, img: it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags }); continue; }
          const u = {};
          if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
          if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
          for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
          if (Object.keys(u).length) { await have.update(u); n++; }
        }
        if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}
