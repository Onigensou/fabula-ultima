/**
 * Migration: 2026-12-14-hfa-heroics  (Core class sheets: the last text-only Heroics)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-14 (user: "complete the automation of all core classes ... build action for those that doesn't have any
 * automation", plan pre-approved). The Core Rulebook class sheets were held back only by shared text-only Heroics that come
 * from the High Fantasy Atlas (Pulverizing Strike, Rising Tide, Spider's Web) and the Dark Fantasy Atlas (Harvester, Weak
 * Point). Book text is untouched; only rows, AEs, flags and implementation_note are written.
 *  - Harvester (Loremaster / Slayer / Wayfarer): after an attack whose Accuracy Check is a critical success, you or an ally
 *    of your choice (one missing IP) regains 1 IP. Hook: creature_completes_attack (once per check; its payload now carries
 *    isCrit). Book: "an Accuracy Check" — non-attack accuracy checks are not covered.
 *  - Pulverizing Strike (Darkblade / Fury / Weaponmaster): Breach with a melee heavy weapon deals High Roll + every extra
 *    damage instead of nothing: Breach's nullify row is skipped for that attack (Breach copies get the skip condition),
 *    and this row subtracts the weapon's own damage (USED_WEAPON_DAMAGE_BONUS). Book "may": always on (it can only help).
 *  - Rising Tide (Fury / Weaponmaster): a melee brawling attack (or an unarmed strike) with no martial armor and no shield
 *    gains 1 Bravery Point (hit or miss); brawling melee attacks deal extra damage equal to your Bravery Points; at the end
 *    of your turn with 5 or more, or at the end of the conflict, all are spent: recover 10 HP and 10 MP. Bravery Point =
 *    a charge AE on the HUD (Reaper's Collected Soul pattern), reset to 0 when a conflict starts.
 *  - Spider's Web (Weaponmaster): an AE flag (flailTwinAttack) the attack-mode picker reads: one melee flail and no other
 *    weapon → "Spider's Web" mode, two attacks (two-weapon rules: HR 0, no multi). Engine side: weapon-mode code.
 *  - Weak Point (Sharpshooter / Slayer): on a ranged hit you may spend 10 MP: the target is marked (Weak Point, until the
 *    conflict ends) and your allies (you included) get a hidden Weak Point Spotter carrying the cash-in reaction: when they
 *    hit a marked creature they may spend 10 MP for 15 extra damage (25 if the Sharpshooter is level 40+) and Dazed,
 *    Shaken, Slow or Weak of their choice; the mark is then gone. Deviation: a hit that doesn't cash it in leaves the mark.
 * Every copy (world, class sheets, actors incl. Zarg's Weak Point, unlinked tokens), by name. Updates and creates only, no
 * deletes. Idempotent.
 */
export const key = "2026-12-14-hfa-heroics";
export const description = "Core class sheets: Harvester, Pulverizing Strike, Rising Tide, Spider's Web and Weak Point automated; Breach skips its nullify under Pulverizing Strike; Bravery Point + Weak Point keyword journals.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);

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
// an AE's own reactionConfig: plain index-keyed tables
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), { $deleted: false, ...r }]));

// ── Shared pieces ───────────────────────────────────────────────────────────
const BRAWL = "(USED_WEAPON_CATEGORY_IS_BRAWLING + USED_WEAPON_IS_UNARMED) >= 1";
const PULVERIZE = "(HAS_SKILL_PULVERIZING_STRIKE * ATTACK_IS_MELEE * USED_WEAPON_CATEGORY_IS_HEAVY)";
const LASTS_CONFLICT = { lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true };

const spotter = (name, extra) => ({
  name, changes: [], transfer: false,
  flags: { [M]: { ...LASTS_CONFLICT, category: "marker", hidden: true, uncleansable: true,
    reactionConfig: {
      reaction_config_table: table([
        { reaction_effect_ref: "wpx_do", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "ask",
          reaction_source: "self", condition_formula: "TARGET_AE_COUNT_WEAK_POINT > 0 && CUR_MP >= 10" },
      ]),
      effect_table: table([
        { effect_label: "wpx_do", effect_kind: "chain", chain_steps: "wpx_pay, wpx_dmg, wpx_menu, wpx_clear" },
        { effect_label: "wpx_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "10", on_empty: "abort", target_ref: "self" },
        { effect_label: "wpx_dmg", effect_kind: "adjust_damage", damage_operation: "add", damage_amount: String(extra), damage_stage: "outgoing" },
        { effect_label: "wpx_menu", effect_kind: "open_action_menu", menu_title: "Weak Point", menu_subtitle: `${extra} extra damage. Choose a status.`, menu_pick_count: "1",
          menu_option_refs: "wpx_dazed, wpx_shaken, wpx_slow, wpx_weak", menu_option_labels: "Dazed|Shaken|Slow|Weak" },
        ...["Dazed", "Shaken", "Slow", "Weak"].map((s) => ({ effect_label: `wpx_${s.toLowerCase()}`, effect_kind: "apply_ae", ae_template_ref: s, ae_duplicate_mode: "replace", target_ref: "trigger_subject" })),
        { effect_label: "wpx_clear", effect_kind: "remove_ae", ae_template_ref: "Weak Point", count: "all", include_persistent: true, target_ref: "trigger_subject" },
      ]),
    } } },
});

export const SPEC = {
  "Harvester": {
    props: { isReaction: true, implementation_note: "Automated: after an attack whose Accuracy Check is a critical success, choose yourself or an ally missing IP: they recover 1 IP." },
    reactions: [{ reaction_effect_ref: "hv_do", reaction_trigger: "creature_completes_attack", reaction_passive_mode: "on", reaction_source: "self", condition_formula: "ATTACK_IS_CRIT == 1" }],
    effects: [
      { effect_label: "hv_do", effect_kind: "chain", chain_steps: "hv_pick, hv_ip" },
      { effect_label: "hv_pick", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_self: false, mode: "exact", count: "1", allow_empty: true,
        target_filter: "MAX_IP >= 1 && CUR_IP < MAX_IP" },
      { effect_label: "hv_ip", effect_kind: "grant", grant_resource: "ip", grant_amount: "1", target_ref: "hv_pick" },
    ],
  },

  "Pulverizing Strike": {
    props: { isReaction: true, implementation_note: "Automated: Breach with a melee heavy weapon deals your High Roll plus every extra damage (Breach's third option included) instead of no damage; the weapon's own damage is ignored." },
    reactions: [{ reaction_effect_ref: "pz_dmg", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "force", reaction_source: "self",
      condition_formula: "AE_COUNT_BREACH_ARMED > 0 && ATTACK_IS_MELEE == 1 && USED_WEAPON_CATEGORY_IS_HEAVY == 1" }],
    effects: [{ effect_label: "pz_dmg", effect_kind: "adjust_damage", damage_operation: "subtract", damage_amount: "USED_WEAPON_DAMAGE_BONUS", damage_stage: "outgoing" }],
  },
  // Breach: its nullify stands down when Pulverizing Strike applies (heavy melee + the Heroic known). Only the condition.
  "Breach": {
    reactions: [{ reaction_effect_ref: "br_nullify", condition_formula: `AE_COUNT_BREACH_ARMED > 0 && ${PULVERIZE} == 0` }],
  },

  "Rising Tide": {
    props: { isReaction: true, implementation_note: "Automated: a melee attack with a brawling weapon (or unarmed) while you wear no martial armor and no shield gains 1 Bravery Point, hit or miss. Brawling melee attacks deal extra damage equal to your Bravery Points. With 5 or more at the end of your turn, or at the end of the conflict, they are all spent: recover 10 HP and 10 MP." },
    reactions: [
      { reaction_effect_ref: "rt_seed", reaction_trigger: "conflict_start", reaction_passive_mode: "force" },
      { reaction_effect_ref: "rt_gain", reaction_trigger: "creature_completes_attack", reaction_passive_mode: "force", reaction_source: "self",
        condition_formula: `ATTACK_IS_MELEE == 1 && ${BRAWL} && HAS_MARTIAL_ARMOR == 0 && HAS_SHIELD == 0` },
      { reaction_effect_ref: "rt_dmg", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "on", reaction_source: "self",
        condition_formula: `ATTACK_IS_MELEE == 1 && ${BRAWL} && AE_CHARGES_BRAVERY_POINT > 0` },
      { reaction_effect_ref: "rt_spend", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "AE_CHARGES_BRAVERY_POINT >= 5" },
      { reaction_effect_ref: "rt_spend_end", reaction_trigger: "conflict_end", reaction_passive_mode: "force", condition_formula: "AE_CHARGES_BRAVERY_POINT >= 1" },
    ],
    effects: [
      { effect_label: "rt_seed", effect_kind: "chain", chain_steps: "rt_new0, rt_zero" },
      { effect_label: "rt_new0", effect_kind: "apply_ae", ae_template_ref: "Bravery Point", ae_duplicate_mode: "skip", ae_initial_charges: "0", ae_initial_charges_max: "9", target_ref: "self" },
      { effect_label: "rt_zero", effect_kind: "adjust_charges", charge_ae_name: "Bravery Point", charge_operation: "set", charge_amount: "0", charge_max: "9", target_ref: "self" },
      { effect_label: "rt_gain", effect_kind: "chain", chain_steps: "rt_add, rt_new1" },
      { effect_label: "rt_add", effect_kind: "adjust_charges", charge_ae_name: "Bravery Point", charge_operation: "add", charge_amount: "1", charge_max: "9",
        condition_formula: "AE_COUNT_BRAVERY_POINT > 0", on_condition_fail: "skip", target_ref: "self" },
      { effect_label: "rt_new1", effect_kind: "apply_ae", ae_template_ref: "Bravery Point", ae_duplicate_mode: "replace", ae_initial_charges: "1", ae_initial_charges_max: "9",
        condition_formula: "AE_COUNT_BRAVERY_POINT == 0", on_condition_fail: "skip", target_ref: "self" },
      { effect_label: "rt_dmg", effect_kind: "adjust_damage", damage_operation: "add", damage_amount: "AE_CHARGES_BRAVERY_POINT", damage_stage: "outgoing" },
      { effect_label: "rt_spend", effect_kind: "chain", chain_steps: "rt_hp, rt_mp, rt_clear" },
      { effect_label: "rt_spend_end", effect_kind: "chain", chain_steps: "rt_hp, rt_mp, rt_clear" },
      { effect_label: "rt_hp", effect_kind: "grant", grant_resource: "hp", grant_amount: "10", target_ref: "self" },
      { effect_label: "rt_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: "10", target_ref: "self" },
      { effect_label: "rt_clear", effect_kind: "adjust_charges", charge_ae_name: "Bravery Point", charge_operation: "set", charge_amount: "0", charge_max: "9", target_ref: "self" },
    ],
    aes: [{ name: "Bravery Point", changes: [], transfer: false,
      flags: { [M]: { category: "buff", chargeKey: "bravery_point", charges: 0, chargesMax: 9, hudResourceColor: "#e8a33d",
        lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: false, crossScene: true, uncleansable: true } } }],
  },

  "Spider's Web": {
    props: { implementation_note: "Automated: with one melee flail and no other weapon equipped, Attack offers Spider's Web: two attacks (same or different targets), each with its own check; High Roll counts as 0 for damage and neither can be multi." },
    aes: [{ name: "Spider's Web", changes: [], transfer: true, flags: { [M]: { flailTwinAttack: true } } }],
  },

  "Weak Point": {
    props: { isReaction: true, implementation_note: "Automated: on a ranged hit you may spend 10 MP to mark the target until the conflict ends. The next ally (you included) who hits it may spend 10 MP: 15 extra damage (25 if you are level 40+) and Dazed, Shaken, Slow or Weak, their choice. The mark is then gone." },
    reactions: [{ reaction_effect_ref: "wp_do", reaction_trigger: "creature_will_deal_damage", reaction_action_kind: "Attack", reaction_passive_mode: "ask", reaction_source: "self",
      condition_formula: "ATTACK_IS_RANGED == 1 && CUR_MP >= 10 && TARGET_AE_COUNT_WEAK_POINT == 0" }],
    effects: [
      { effect_label: "wp_do", effect_kind: "chain", chain_steps: "wp_pay, wp_mark, wp_team, wp_spot, wp_spot40" },
      { effect_label: "wp_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "10", on_empty: "abort", target_ref: "self" },
      { effect_label: "wp_mark", effect_kind: "apply_ae", ae_template_ref: "Weak Point", ae_duplicate_mode: "replace", target_ref: "trigger_subject" },
      { effect_label: "wp_team", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_self: false, mode: "all", auto_target: "skip", allow_empty: true, target_filter: "CUR_HP >= 1" },
      { effect_label: "wp_spot", effect_kind: "apply_ae", ae_template_ref: "Weak Point Spotter", ae_duplicate_mode: "skip", target_ref: "wp_team",
        condition_formula: "CASTER_LEVEL < 40", on_condition_fail: "skip" },
      { effect_label: "wp_spot40", effect_kind: "apply_ae", ae_template_ref: "Weak Point Spotter (Lv 40)", ae_duplicate_mode: "skip", target_ref: "wp_team",
        condition_formula: "CASTER_LEVEL >= 40", on_condition_fail: "skip" },
    ],
    aes: [
      { name: "Weak Point", changes: [], transfer: false, flags: { [M]: { ...LASTS_CONFLICT, category: "debuff" } } },
      spotter("Weak Point Spotter", 15),
      spotter("Weak Point Spotter (Lv 40)", 25),
    ],
  },
};

// ── Keyword journals (same text as keyword-registry DESC) ───────────────────
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const FFX = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;
export const KW = {
  bravery: { id: "HfaBraveryKwd001", page: "HfaBraveryPage01", name: "Bravery Point", icon: `${FFX}07_MNK/meditation.png`,
    body: "<ul><li><p>Gain 1 when you make a melee attack with a <strong>brawling</strong> weapon while wearing no martial armor and no shield.</p></li><li><p>Your brawling melee attacks deal extra damage equal to your Bravery Points.</p></li><li><p>With <strong>5</strong> or more at the end of your turn, or at the end of the conflict, spend them all: recover <strong>10</strong> HP and MP.</p></li></ul>" },
  weak: { id: "HfaWeakPtKwd0001", page: "HfaWeakPtPage001", name: "Weak Point", icon: `${FFX}11_BRD/foe_requiem.png`,
    body: "<ul><li><p>The next ally who hits this creature may spend <strong>10</strong> MP: <strong>15</strong> extra damage (<strong>25</strong> at level 40) and Dazed, Shaken, Slow or Weak, their choice.</p></li><li><p>Lasts until the end of the conflict.</p></li></ul>" },
};
async function journals(out) {
  const sib = game.journal.get("StunnedKeyword01") ?? game.journal.get("rXZqaRSx0ctgqepa");
  for (const k of Object.values(KW)) {
    if (game.journal.get(k.id)) continue;
    const content = `<p><img style="display:block;margin-left:auto;margin-right:auto" src="${k.icon}" alt="" width="21" height="21" /></p>\n${k.body}\n`;
    await JournalEntry.implementation.create({ _id: k.id, name: k.name, folder: sib?.folder?.id ?? null,
      ownership: foundry.utils.deepClone(sib?.ownership ?? { default: 2 }),
      pages: [{ _id: k.page, name: "Description", type: "text", text: { format: 1, content } }] }, { keepId: true });
    out.push(`+ journal ${k.name}`);
  }
}

async function syncAes(it, aes) {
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
      // Breach: only patch copies that already carry the nullify row (never add one).
      if (name === "Breach") {
        const t = it.system?.props?.reaction_config_table ?? {};
        if (!Object.values(t).some((r) => r && r.$deleted !== true && r.reaction_effect_ref === "br_nullify")) continue;
      }
      if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
      if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        n += await syncAes(it, s.aes);
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await journals(out); } catch (e) { out.push(`! journals: ${e.message}`); }
  for (const l of out) log(l);
  return out;
}
