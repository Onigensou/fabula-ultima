/**
 * Migration: 2026-12-02-attack-takeovers  (Weaponmaster + Sharpshooter, wave 1 of the core book pass)
 * ---------------------------------------------------------------------------
 * Approved by the user 2026-12-02 (mockup 11/11, rules page, takeover rule).
 *  - flags.attackTakeover on nine skills: the move replaces the attack's animation (battle-director/attack-takeover.js).
 *    The animations live in the module, not in the items; Barrage's and Warning Shot's old scripts are cleared.
 *  - Tempest Strike automated (v1.1 text, numbers from the Jan 2025 playtest).
 *  - Crossfire costs 5 + the Result (v1.1). Bladestorm: house rule "one additional creature", no Multi 3 cap.
 *  - Hawkeye: take aim plays its show; the free attack is limited to the bow or firearm its text names.
 *  - Bone Crusher and Bladestorm are not offered on a Breach attack (one creature, no damage).
 *  - class sheets: Warning Shot / Barrage get the rows their world items already have.
 * Every copy (world, class sheets, actors, unlinked tokens), by name. Only the fields named here are written. Idempotent.
 */
export const key = "2026-12-02-attack-takeovers";
export const description = "Attack takeovers: one attack, one run-up (Counterattack, Bladestorm, Bone Crusher, Breach, Tempest Strike, Barrage, Warning Shot, Crossfire, Hawkeye).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const MULTI = '<a class="content-link" data-uuid="JournalEntry.Gm3upxgpUVoLSK5u" data-id="Gm3upxgpUVoLSK5u" data-type="JournalEntry">Multi</a>';

export const TAKEOVERS = {
  "Counterattack":  { slot: "windup", move: "counter", rank: 10, range: "melee" },
  "Hawkeye":        { slot: "windup", move: "hawkeye", rank: 10, range: "ranged" },
  "Bladestorm":     { slot: "windup", move: "bladestorm", rank: 20, range: "melee" },
  "Barrage":        { slot: "windup", move: "barrage", rank: 20, range: "ranged" },
  "Breach":         { slot: "strike", move: "breach", rank: 10, range: "melee", takes: ["shield", "armor", "expose"], refs: ["br_shield", "br_armor", "br_expose"], fallback: "expose", needsHit: true, needsTake: true },
  "Bone Crusher":   { slot: "strike", move: "bone", rank: 20, range: "melee", takes: ["dazed", "weak", "mp"], refs: ["bc_dazed", "bc_weak", "bc_mp"], needsHit: true },
  "Warning Shot":   { slot: "strike", move: "warning", rank: 20, range: "ranged", takes: ["shaken", "slow", "mp"], refs: ["ws_shaken", "ws_slow", "ws_mp"], needsHit: true },
  "Tempest Strike": { slot: "strike", move: "tempest", rank: 30, range: "melee", single: true },
  "Crossfire":      { slot: "interrupt", move: "crossfire", rank: 10 },
};

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  // skills only (a weapon of the same name is not one)
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

// row tools over one table of an item: collect the writes
function table(item, field, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  return {
    find: (f) => live.find((k) => f(t[k])) ?? null,
    get: (k) => t[k],
    set(k, vals) { for (const [f, v] of Object.entries(vals)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v; },
    add(row) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; },
  };
}
const label = (l) => (r) => String(r.effect_label ?? "").trim() === l;

const EDIT = {
  "Bone Crusher"(it, E, R) {
    const chain = E.find(label("bone_crusher"));
    if (chain == null) return "no bone_crusher chain";
    if (E.find(label("bc_anim")) == null) E.add({ effect_kind: "play_animation", effect_label: "bc_anim", action_ref: "Bone Crusher", target_ref: "hit_action_targets" });
    E.set(chain, { chain_steps: "bc_nullify,bc_anim,bc_menu" });
    const r = R.find((x) => x.reaction_trigger === "creature_will_deal_damage");
    if (r != null) R.set(r, { condition_formula: "ATTACK_IS_MELEE == 1 && AE_COUNT_BREACH_ARMED == 0" });
  },
  "Breach"(it, E, R) {
    if (E.find(label("br_menu")) == null) return "no br_menu row";
    if (E.find(label("br_anim")) == null) E.add({ effect_kind: "play_animation", effect_label: "br_anim", action_ref: "Breach", target_ref: "hit_action_targets" });
    if (E.find(label("br_show")) == null) E.add({ effect_kind: "chain", effect_label: "br_show", chain_steps: "br_anim,br_menu" });
    const r = R.find((x) => ["br_menu", "br_show"].includes(x.reaction_effect_ref));
    if (r != null) R.set(r, { reaction_effect_ref: "br_show" });
  },
  "Bladestorm"(it, E, R) {
    const r = R.find((x) => x.reaction_effect_ref === "bladestorm_do");
    if (r == null) return "no bladestorm row";
    R.set(r, { condition_formula: "ATTACK_IS_MELEE == 1 && AE_COUNT_BREACH_ARMED == 0" });
    const a = E.find(label("bladestorm_add")); if (a != null) E.set(a, { menu_description: "Spend 10 MP to target one additional creature." });
    return { description: "<p>When you perform a <strong>melee attack</strong>, you may spend <strong>10 Mind Points</strong> to have the attack target <strong>one additional creature</strong>.</p>" };
  },
  "Crossfire"(it, E, R) {
    const r = R.find((x) => x.reaction_effect_ref === "crossfire_do"), c = E.find(label("crossfire_cost"));
    if (r == null || c == null) return "no crossfire rows";
    R.set(r, { condition_formula: "ATTACK_IS_RANGED == 1 && HAS_RANGED_WEAPON && ATTACK_IS_CRIT == 0 && CUR_MP >= ATTACK_CHECK_RESULT + 5" });
    E.set(c, { consume_amount: "ATTACK_CHECK_RESULT + 5" });
    const b = E.find(label("crossfire_block")); if (b != null) E.set(b, { menu_description: "Spend MP equal to 5 + the attacker's Accuracy Result to make the attack fail against all targets." });
    return { description: "<p>After a creature you can see performs a <strong>ranged attack</strong>, you may spend an amount of <strong>Mind Points</strong> equal to <strong>5 + the Result</strong> of their Accuracy Check in order to have the attack <strong>fail automatically</strong> against all targets.</p><p>You can only use this Skill if you have a ranged weapon equipped, and it has no effect if the Accuracy Check was a critical success.</p>" };
  },
  "Hawkeye"(it, E) {
    const menu = E.find(label("hawkeye_choose")), aim = E.find(label("hawkeye_opt_aim")), atk = E.find(label("hawkeye_opt_attack"));
    if (menu == null || aim == null || atk == null) return "no hawkeye rows";
    const row = E.get(aim);
    if (E.find(label("hawkeye_aim_fx")) == null) E.add({ effect_kind: "play_animation", effect_label: "hawkeye_aim_fx", action_ref: "Hawkeye", target_ref: "self" });
    if (E.find(label("hawkeye_aim")) == null) E.add({ effect_kind: "chain", effect_label: "hawkeye_aim", chain_steps: "hawkeye_aim_fx,hawkeye_opt_aim", menu_label: row.menu_label ?? "", menu_description: row.menu_description ?? "" });
    E.set(menu, { menu_option_refs: "hawkeye_aim, hawkeye_opt_attack" });
    E.set(atk, { free_weapon_range: "bow,firearm" });
  },
  "Warning Shot"(it, E) {
    const chain = E.find(label("warning_shot"));
    if (chain == null) return "no warning_shot chain";
    if (E.find(label("ws_anim")) == null) E.add({ effect_kind: "play_animation", effect_label: "ws_anim", action_ref: "Warning Shot", target_ref: "hit_action_targets" });
    E.set(chain, { chain_steps: "ws_nullify, ws_anim, ws_menu" });
  },
  "Barrage"(it, E) {
    const chain = E.find(label("barrage_do"));
    if (chain == null) return "no barrage_do chain";
    if (E.find(label("barrage_anim")) == null) E.add({ effect_kind: "play_animation", effect_label: "barrage_anim", action_ref: "Barrage", target_ref: "action_targets" });
    E.set(chain, { chain_steps: "barrage_anim, barrage_add, barrage_cost" });
  },
  "Tempest Strike"(it, E, R) {
    const cond = "ATTACK_IS_MELEE == 1 && ATTACK_MULTI >= 2";
    const base = { reaction_passive_mode: "on", reaction_source: "self", reaction_action_kind: "Attack", reaction_passive_target: "self", condition_formula: cond };
    if (R.find((x) => x.reaction_effect_ref === "ts_acc") == null) R.add({ ...base, reaction_trigger: "creature_performs_action", reaction_effect_ref: "ts_acc" });
    if (R.find((x) => x.reaction_effect_ref === "ts_dmg") == null) R.add({ ...base, reaction_trigger: "creature_will_deal_damage", reaction_effect_ref: "ts_dmg" });
    if (E.find(label("ts_acc")) == null) E.add({ effect_kind: "adjust_accuracy", effect_label: "ts_acc", accuracy_operation: "add", accuracy_amount: "ATTACK_MULTI" });
    if (E.find(label("ts_dmg")) == null) E.add({ effect_kind: "adjust_damage", effect_label: "ts_dmg", damage_operation: "add", damage_stage: "outgoing", damage_amount: "5 + 5 * (ACTION_TARGET_COUNT == 1)" });
    return { isReaction: true, description: `<p>When you perform a melee attack with the ${MULTI} property, you gain a bonus to your <strong>Accuracy Check</strong> equal to the value of that ${MULTI} property, and the attack deals <strong>5</strong> extra damage. If the attack targets only <strong>one creature</strong>, it deals another <strong>5</strong> extra damage.</p>` };
  },
};

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, flag] of Object.entries(TAKEOVERS)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      if (!same(it.flags?.[M]?.attackTakeover, flag)) upd[`flags.${M}.attackTakeover`] = flag;
      if (name === "Hawkeye" && !same(it.flags?.[M]?.animSolo, { move: "hawkeye", take: 0 })) upd[`flags.${M}.animSolo`] = { move: "hawkeye", take: 0 };
      const E = table(it, "effect_table", upd), R = table(it, "reaction_config_table", upd);
      const r = EDIT[name]?.(it, E, R);
      if (typeof r === "string") { out.push(`! ${where(it)}: ${r}, rows left alone`); }
      else if (r) for (const [k, v] of Object.entries(r)) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (["Barrage", "Warning Shot"].includes(name) && String(it.system?.props?.animation_script ?? "").trim()) upd["system.props.animation_script"] = "";
      if (!Object.keys(upd).length) continue;
      try { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} field(s)`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}
