/**
 * Migration: 2026-12-16-dl-hexer  (Dark Fantasy Atlas class: Hexer, automated)
 * ---------------------------------------------------------------------------
 * Plan page WPgviRWzzYxhiWC2wKH3uh (class-design/dark-low-classes), r1 + r2 approved 2026-12-16.
 * Book text untouched. Patches the world masters AND the Hexer class sheet's copies (level-up grants those), by id.
 *  - Class sheet free benefit: +5 MP (benefit_dropdown mp_benefit). Ritualism = RITUALISM.classes (code).
 *  - Encroaching Hex: fill plays hx_hexfill; the burst records each instance, then one take (hx_hexburst) and the damage
 *    (code kinds hexer_hex_rec / hexer_hex_burst, scripts/hexer/hexer-play.js). SL × 2 kept (decision hx-hexdmg).
 *  - Acid Splash: up to 2 other creatures take 5 poison, hit or miss (pre_activate pick).
 *  - Aura of Decay: 10 / 15 / 20 by the Hexer's level (APPLIER_LEVEL, decision hx-aura).
 *  - Symptom Shift: passes ONE chosen status, the target recovers from the rest (decision hx-symptom).
 *  - Venomous Weapon: the free attack plays hx_venom:atk.
 *  - Abyss: Rift of Disease / Rift of Dread (enemies only, decision hx-abyss-ally), ignores Resistance / Immunity and
 *    condition immunity; Dread binds the victims for the round (AE "Bound by the Abyss", cannot_target_uuids).
 *  - Contagion: once per action, a debuff your action inflicts → one more creature of your choice.
 *  - Lethal Dosage: your poison / dark damage drops a creature to 0 → 10 / 15 / 20 poison to every other enemy (chains).
 *  - Deteriorate: the keep-one hook is code (hexer-play.js); Where Evil Treads is code (travel-roll-api.js).
 *  - animSolo flags: the 15 approved takes (scripts/hexer/hexer-anim.js ANIM_SOLO).
 * Updates + one embedded AE create per Abyss copy. No deletes. Idempotent.
 */
import { ANIM_SOLO } from "../scripts/hexer/hexer-anim.js";

export const key = "2026-12-16-dl-hexer";
export const description = "Hexer automated: class MP benefit, Encroaching Hex burst/fill takes, Acid Splash splash, Aura of Decay scaling, Symptom Shift pass-one, Abyss, Contagion, Lethal Dosage, notes + animSolo.";

const NS = "fabula-ultima-companion";
const CLASS_ACTOR = "UwEys8l4AuitEI8z";
// skill name → [world master id, Hexer class sheet copy id]
const IDS = {
  "Encroaching Hex": ["DO5WAMWcUFtLTxfi", "EpsMR8kxHTnGrhr4"], "Fell Resonance": ["iQwhZxs3JmvrWwym", "jc2NIfZCr9CkpUCH"],
  "Where Evil Treads": ["wNayI5VpmV0Y3gyS", "gVulkgOEeIZ2ZEBR"], "Acid Splash": ["7rushbzFKnrjFFdZ", "mimLjGFHa2fyz1RA"],
  "Aura of Decay": ["ZWUn6A7lzpZaXLbB", "Vj3ji4eeqJKkLD57"], "Blind": ["ugffxiCSwymr95bP", "K48xrrkgcaiPyJ8X"],
  "Deteriorate": ["gQNqXMnOYBQrQfoB", "n7UPLAmM7xUg84VO"], "Muddle": ["6pjBWpijmao9yHng", "R3HZru9blcQR8Dom"],
  "Plague": ["sGrWBZ1E4yDlVgSy", "GFGrFZDZWQgOJRmO"], "Pressure": ["oLmE2d9UVATweFC0", "RMwJkRa0tBXyidxN"],
  "Seething Blight": ["Gixyg4DKrK3zSZt4", "QQWpIwzQXINAMYLi"], "Shadow Mask": ["88RMlBlB3uXxvzOn", "ThqoPn31dMV417hZ"],
  "Symptom Shift": ["LsQkDSEbvQ7S0b3L", "hCYJndmNfWTRyfMI"], "Transfer Life": ["WiCs6a65AnrGEY8Q", "gvDNgf4cEh37TXdV"],
  "Venomous Weapon": ["vnAEcFSRA2xUhF58", "RO0wqOc8usgjfZaz"], "Abyss": ["LLmPfmG5yRVzmD2x", "rMUwmkAhyM2Q8NIf"],
  "Contagion": ["x75KjOuq1UE1KGFM", "lAMXGu4NZdZg8cz9"], "Lethal Dosage": ["kPMIUSuEpQ8Az5HK", "W4JISjt6ITq7HETP"],
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function copiesOf(name, game) {
  const [m, c] = IDS[name] ?? [];
  const out = [];
  const master = m ? game.items.get(m) : null;
  if (master) out.push(master);
  const copy = c ? game.actors.get(CLASS_ACTOR)?.items?.get(c) : null;
  if (copy) out.push(copy);
  return out;
}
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
const lv = (base) => `${base} + 5 * (CASTER_LEVEL >= 20) + 5 * (CASTER_LEVEL >= 40)`;

// ── Encroaching Hex ─────────────────────────────────────────────────────────
const HEX = {
  props: { implementation_note: "Automated: the Hex Clock (4 sections) starts empty each battle. After your arcane-weapon attack or offensive spell, the game asks to pay 10 HP to fill a section (not at 10 HP or less). At the start of your turn it asks how much MP to spend (5 per filled section at most); for every 5 MP pick a creature and Dark or Poison, then the hex erupts under each pick and deals SL × 2 per instance. The clock does not empty after a burst." },
  effects: [
    { effect_label: "hex_fill", effect_kind: "chain", chain_steps: "hex_fill_cost,hex_fill_add,hex_fill_anim" },
    { effect_label: "hex_fill_anim", effect_kind: "play_animation", action_ref: "self#hx_hexfill", target_ref: "self" },
    { effect_label: "hex_burst", effect_kind: "chain", chain_steps: "hex_mp,hex_mp_pay,hex_loop,hex_go" },
    { effect_label: "hex_el_menu", effect_kind: "open_action_menu", menu_option_refs: "hex_rec_dark,hex_rec_poison" },
    { effect_label: "hex_rec_dark", effect_kind: "hexer_hex_rec", target_ref: "hex_pick", damage_element: "dark" },
    { effect_label: "hex_rec_poison", effect_kind: "hexer_hex_rec", target_ref: "hex_pick", damage_element: "poison" },
    { effect_label: "hex_go", effect_kind: "hexer_hex_burst" },
    { effect_label: "hex_anim", effect_kind: "play_animation", action_ref: "self#{hex_variant}", target_ref: "hex_all" },
    { effect_label: "hex_dmg_dark", effect_kind: "deal_damage", target_ref: "hex_cur" },
    { effect_label: "hex_dmg_poison", effect_kind: "deal_damage", target_ref: "hex_cur" },
  ],
};
// ── Acid Splash ─────────────────────────────────────────────────────────────
const ACID = {
  props: { pre_activate_effect_ref: "acid_splash", on_activate_effect_ref: "acid_dmg",
    implementation_note: "Automated: before the card, pick up to 2 other creatures (or none). Hit or miss, each of them takes 5 poison damage." },
  effects: [
    { effect_label: "acid_splash", effect_kind: "targeting", candidate_source: "combat", mode: "up_to", count: "2",
      exclude: "action_targets,self", allow_empty: true, target_filter: "CUR_HP >= 1", target_prompt: "Acid Splash: up to 2 other creatures" },
    { effect_label: "acid_dmg", effect_kind: "deal_damage", damage_amount: "5", damage_element: "poison", damage_resource: "hp",
      damage_cause: "damage", target_ref: "acid_splash" },
  ],
};
// ── Symptom Shift ───────────────────────────────────────────────────────────
const SYMPTOM = {
  props: { on_activate_effect_ref: "ss_root",
    implementation_note: "Automated: pick the creature that takes the sickness before the card. On cast, choose ONE status on the target: it passes to that creature, and the target recovers from all its other statuses." },
  effects: [
    { effect_label: "ss_dest", effect_kind: "targeting", exclude: "action_targets", target_filter: "CUR_HP >= 1" },
    { effect_label: "ss_root", effect_kind: "chain", chain_steps: "ss_move,ss_cure" },
    { effect_label: "ss_move", effect_kind: "transfer_ae", count: "1", filter_tag: "debuff", from_ref: "action_targets", target_ref: "ss_dest",
      menu_title: "Symptom Shift: pass which status?", menu_subtitle: "It moves to the creature you chose. The target recovers from the rest." },
    { effect_label: "ss_cure", effect_kind: "remove_ae", filter_tag: "debuff", count: "all", target_ref: "action_targets" },
  ],
};
// ── Venomous Weapon ─────────────────────────────────────────────────────────
const VENOM = { effects: [{ effect_label: "vw_free", effect_kind: "free_action", free_anim_ref: "self#hx_venom:atk" }] };
// ── Abyss ───────────────────────────────────────────────────────────────────
const BOUND_AE = {
  name: "Bound by the Abyss",
  img: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Aisha/Encroaching_Well_Stage3.png",
  changes: [{ key: "cannot_target_uuids", mode: 2, priority: 10, value: "${otherTargetActorUuids}$" }],
  disabled: false, transfer: false, statuses: [], system: { tags: [] },
  duration: { rounds: null, turns: null, seconds: null },
  flags: { [NS]: { lifetimeMode: "round_end" } },
  description: "<p>Cannot target the other creatures the Abyss bound with it until the end of the round.</p>",
};
const ABYSS = {
  props: { skill_target: "Self", pre_activate_effect_ref: "aby_go", on_activate_effect_ref: "aby_go",
    implementation_note: "Automated: choose the rift before the card. Rift of Disease: one creature takes 50 poison damage and becomes poisoned. Rift of Dread: any number of enemies take 30 dark damage and cannot target each other until the end of the round. +5 at level 20, +10 at level 40. Ignores Resistances, Immunities and condition immunities." },
  effects: [
    { effect_label: "aby_go", effect_kind: "chain", chain_steps: "aby_menu" },
    { effect_label: "aby_menu", effect_kind: "open_action_menu", menu_title: "Abyss", menu_subtitle: "Choose the rift.",
      menu_option_labels: "Rift of Disease|Rift of Dread", menu_option_refs: "aby_dis,aby_dread", menu_pick_count: "1" },
    { effect_label: "aby_dis", effect_kind: "chain", chain_steps: "aby_dis_pick,aby_dis_anim,aby_dis_dmg,aby_dis_psn" },
    { effect_label: "aby_dis_pick", effect_kind: "targeting", candidate_source: "combat", mode: "exact", count: "1",
      target_filter: "CUR_HP >= 1", target_prompt: "Rift of Disease: one creature" },
    { effect_label: "aby_dis_anim", effect_kind: "play_animation", action_ref: "self#hx_abyss:dis", target_ref: "aby_dis_pick" },
    { effect_label: "aby_dis_dmg", effect_kind: "deal_damage", damage_amount: lv(50), damage_element: "poison", damage_resource: "hp",
      damage_cause: "damage", damage_keywords: "ignore_immunity", target_ref: "aby_dis_pick" },
    { effect_label: "aby_dis_psn", effect_kind: "apply_ae", ae_template_ref: "Poisoned", ignore_condition_immunity: true, target_ref: "aby_dis_pick" },
    { effect_label: "aby_dread", effect_kind: "chain", chain_steps: "aby_dread_pick,aby_dread_anim,aby_dread_dmg,aby_dread_bind" },
    { effect_label: "aby_dread_pick", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "up_to", count: "12",
      target_filter: "CUR_HP >= 1", target_prompt: "Rift of Dread: any number of enemies" },
    { effect_label: "aby_dread_anim", effect_kind: "play_animation", action_ref: "self#hx_abyss:dread", target_ref: "aby_dread_pick" },
    { effect_label: "aby_dread_dmg", effect_kind: "deal_damage", damage_amount: lv(30), damage_element: "dark", damage_resource: "hp",
      damage_cause: "damage", damage_keywords: "ignore_immunity", target_ref: "aby_dread_pick" },
    { effect_label: "aby_dread_bind", effect_kind: "apply_ae", ae_template_ref: "Bound by the Abyss", ae_duplicate_mode: "replace",
      ignore_condition_immunity: true, target_ref: "aby_dread_pick" },
  ],
};
// ── Contagion ───────────────────────────────────────────────────────────────
const CONTAGION = {
  props: { isReaction: true, implementation_note: "Automated: once per action, when your action gives a creature a status, the game asks to pass the same status to one more creature of your choice." },
  reactions: [{ reaction_effect_ref: "cg_root", reaction_trigger: "creature_status_applied", reaction_passive_mode: "ask", reaction_source: "all",
    condition_formula: "CAUSE_IS_SELF == 1 && STATUS_HAS_TAG_DEBUFF == 1 && PERFORMED_SKILL != \"Contagion\"",
    reaction_max_per_round: "1", reaction_max_scope: "action" }],
  effects: [
    { effect_label: "cg_root", effect_kind: "chain", chain_steps: "cg_pick,cg_anim,cg_copy" },
    { effect_label: "cg_pick", effect_kind: "targeting", candidate_source: "combat", mode: "exact", count: "1", exclude: "trigger_subject",
      target_filter: "CUR_HP >= 1", target_prompt: "Contagion: who else suffers it?", skip_when_passive: false },
    { effect_label: "cg_anim", effect_kind: "play_animation", action_ref: "self#hx_contagion", target_ref: "trigger_subject,cg_pick" },
    { effect_label: "cg_copy", effect_kind: "apply_ae", ae_template_ref: "TRIGGER_STATUS", ae_duplicate_mode: "replace_same_status", target_ref: "cg_pick" },
  ],
};
// ── Lethal Dosage ───────────────────────────────────────────────────────────
const LETHAL = {
  props: { isReaction: true, implementation_note: "Automated: when your poison or dark damage drops a creature to 0 HP, every other enemy takes 10 poison damage (15 at level 20, 20 at level 40). A creature this drops to 0 sets it off again." },
  reactions: [{ reaction_effect_ref: "ld_root", reaction_trigger: "creature_defeated", reaction_passive_mode: "force", reaction_source: "all",
    condition_formula: "CAUSE_IS_SELF == 1 && (TRIGGER_DAMAGE_IS_POISON == 1 || TRIGGER_DAMAGE_IS_DARK == 1)" }],
  effects: [
    { effect_label: "ld_root", effect_kind: "chain", chain_steps: "ld_others,ld_anim,ld_dmg" },
    { effect_label: "ld_others", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all", exclude: "trigger_subject",
      target_filter: "CUR_HP >= 1", allow_empty: true, auto_target: "skip" },
    { effect_label: "ld_anim", effect_kind: "play_animation", action_ref: "self#hx_lethal", target_ref: "trigger_subject,ld_others" },
    { effect_label: "ld_dmg", effect_kind: "deal_damage", damage_amount: lv(10), damage_element: "poison", damage_resource: "hp",
      damage_cause: "damage", target_ref: "ld_others" },
  ],
};
const NOTES = {
  "Deteriorate": "Automated: pick Slow, Dazed, Weak or Shaken before the card. While the spell lasts, when the target would recover from statuses (a cure, a transfer, Plague / Seething Blight, or the turn countdown running out), you choose one it keeps; then the spell ends.",
  "Where Evil Treads": "Automated: when a party member has this skill and the travel die rolls its highest face, the roll is a danger AND a discovery (the discovery first, then the danger).",
  "Aura of Decay": "Automated: while the aura lasts, a creature that targets its bearer with a melee attack takes 10 poison damage, hit or miss (15 if the Hexer who cast it is level 20+, 20 at level 40+).",
};
const AURA_DMG = "10 + 5 * (APPLIER_LEVEL >= 20) + 5 * (APPLIER_LEVEL >= 40)";

export async function migrate(game, log = () => {}) {
  const out = [];
  // class sheet free benefit
  const cls = game.actors.get(CLASS_ACTOR);
  if (cls && cls.system?.props?.benefit_dropdown !== "mp_benefit") {
    try { await cls.update({ "system.props.benefit_dropdown": "mp_benefit" }); out.push(`~ ${cls.name} class sheet: benefit +5 MP`); } catch (e) { out.push(`! ${cls.name}: ${e.message}`); }
  }
  await applyTo(copiesOf("Encroaching Hex", game), HEX, out);
  await applyTo(copiesOf("Acid Splash", game), ACID, out);
  await applyTo(copiesOf("Symptom Shift", game), SYMPTOM, out);
  await applyTo(copiesOf("Venomous Weapon", game), VENOM, out);
  await applyTo(copiesOf("Abyss", game), ABYSS, out);
  await applyTo(copiesOf("Contagion", game), CONTAGION, out);
  await applyTo(copiesOf("Lethal Dosage", game), LETHAL, out);
  for (const [n, note] of Object.entries(NOTES)) await applyTo(copiesOf(n, game), { props: { implementation_note: note } }, out);
  // Abyss: the Dread bind template, embedded on the spell
  for (const it of copiesOf("Abyss", game)) {
    const ex = (it.effects?.contents ?? []).find((e) => e.name === BOUND_AE.name);
    try {
      if (!ex) { await it.createEmbeddedDocuments("ActiveEffect", [BOUND_AE]); out.push(`+ ${where(it)}: AE ${BOUND_AE.name}`); }
      else {
        const upd = {};
        const norm = (cs) => (cs ?? []).map((c) => [c.key, String(c.value), Number(c.mode), Number(c.priority)]);
        if (!same(norm(ex.changes), norm(BOUND_AE.changes))) upd.changes = BOUND_AE.changes;
        if (ex.flags?.[NS]?.lifetimeMode !== "round_end") upd[`flags.${NS}.lifetimeMode`] = "round_end";
        if (Object.keys(upd).length) { await ex.update(upd); out.push(`~ ${where(it)}: AE ${BOUND_AE.name}`); }
      }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  // Aura of Decay: the bite scales with the caster's level
  for (const it of copiesOf("Aura of Decay", game)) {
    for (const ae of it.effects?.contents ?? []) {
      const t = ae.flags?.[NS]?.reactionConfig?.effect_table ?? {};
      const k = Object.keys(t).find((x) => t[x]?.effect_label === "aod_bite");
      if (k == null || t[k].damage_amount === AURA_DMG) continue;
      try { await ae.update({ [`flags.${NS}.reactionConfig.effect_table.${k}.damage_amount`]: AURA_DMG }); out.push(`~ ${where(it)}: aura bite scales`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  // Muddle is a status (cleansable, Contagion / Symptom Shift see it)
  for (const it of copiesOf("Muddle", game)) {
    for (const ae of it.effects?.contents ?? []) {
      if (ae.name !== "Muddle") continue;
      const tags = Array.isArray(ae.system?.tags) ? ae.system.tags : [];
      if (tags.includes("debuff")) continue;
      try { await ae.update({ "system.tags": [...tags, "debuff"] }); out.push(`~ ${where(it)}: Muddle tagged debuff`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  // the approved takes (scripts/hexer/hexer-anim.js, family "hexer")
  for (const [n, [move, turn]] of Object.entries(ANIM_SOLO)) for (const it of copiesOf(n, game)) {
    const want = { family: "hexer", move, turn };
    if (same(it.flags?.[NS]?.animSolo, want)) continue;
    try { await it.update({ [`flags.${NS}.animSolo`]: want }); out.push(`~ ${where(it)}: animSolo ${move}`); } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change line(s)` };
}
