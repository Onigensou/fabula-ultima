/**
 * Migration: 2026-12-07-gearwright  (Gearwright gacha set + Gearwright banner; Arm of the Law filler → Rare)
 * ---------------------------------------------------------------------------
 * Review page https://claude.ai/artifact/3WmkWVoGKCnM4ko1y5q9cd (gw-r8, all approved 12-07) +
 * balance-pass calls 12-07 (Heat Blast 135 %, Coat Reload 【5 + ¼ level】). Spec:
 * reports/2026-12-07-gacha-gws-spec.md. All pieces Rare.
 *   Arquebus Mk. II  Firearm 2H ranged martial, DEX+INS +1, HR+10. Hit with it → 1 Heat (max 3; none
 *                    while Overheated; none from Heat Blast itself). Grants Heat Blast.
 *   Heat Blast       carrier attack (carrier-attack.js) ×1.35; 1 Heat; not while Overheated. After it
 *                    resolves (hit or miss) → Overheated until the end of the next round.
 *   Overheated       status: extra_damage_mod_firearm +5. round_end lifetime + roundEndsLeft 2
 *                    (shared/round-end-sweep.js). Rules live in keyword-registry DESC + its journal.
 *   Gunsmith's Coat  DEF+1 / M.DEF+1. After an Item action → "Reloaded" (until the end of your next
 *                    turn): check_mod_weapon_firearm +3; the first firearm hit takes 【5 + ¼ level】;
 *                    the first firearm attack (hit or miss) ends it.
 *   Calibration Goggles  Conquer 5 (HIT_MARGIN ≥ 5) → reveal_affinities; once per turn +5 vs a
 *                    creature Vulnerable to the hit (TRIGGER_DAMAGE_IS_<EL> && TARGET_AFFINITY_<EL> == -1).
 *   2pc Primed       conflict start → 1 Heat; firearm Critical Success → +1 Heat (not while Overheated).
 *   3pc Overdrive    while Overheated, firearm hits deal 10 more (Overheated's 5 → 15).
 * Banner "Gearwright" — "The Barrel Never Cools" (+ Arm of the Law filler, raised to Rare).
 *
 * SEED-ONLY: fixed ids, flag gearwright. Gear skills follow the 12-06 gear-SL rule (copy level "0"
 * + one "<Skill> SL+1" effect on the item).
 */

export const key = "2026-12-07-gearwright";
export const description = "Gearwright gacha set (Arquebus Mk. II + Heat Blast, Gunsmith's Coat, Calibration Goggles, Primed 2pc, Overdrive 3pc) + Overheated/Heat keywords + Gearwright banner; Arm of the Law → Rare.";

const M = "fabula-ultima-companion";
const FLAG = "gearwright";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SK = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;
const SET_NAME = "Gearwright";

const ID = {
  folder: "GwrFolder0000001", setParent: "5KFkUixjqI5c6PpK",
  gun: "GwrArquebus00001", blast: "GwrHeatBlast0001", gunPsv: "GwrArqPsv0000001", aeHeat: "GwrHeatAE0000001", aeOver: "GwrOvrhtAE000001",
  slBlast: "GwrSLHeatBlst001", slGunPsv: "GwrSLArqPsv00001",
  coat: "GwrCoat000000001", coatPsv: "GwrCoatPsv000001", aeReload: "GwrReloadAE00001", slCoat: "GwrSLCoatPsv0001", coatDef: "GwrCoatDefAE0001", coatMdef: "GwrCoatMdefAE001",
  gog: "GwrGoggles000001", gogPsv: "GwrGoglPsv000001", slGog: "GwrSLGoglPsv0001",
  set: "GwrSetDef0000001", t2: "GwrPrimed0000001", aeHeatT2: "GwrHeatT2AE00001", t3: "GwrOverdrive0001",
  jOver: "OverheatedKwd001", jOverPage: "OverheatedPage01", jHeat: "HeatGaugeKwd0001", jHeatPage: "HeatGaugePage001",
  bannerFolder: "QGWhvmRAHt4ibvnG", bannerDonor: "HkC4WardenBanner", banner: "GachaBnrGearwrt1",
};
const DONOR = { weapon: "2qhIJG9OTmyPYMFB", armor: "P8L1KkGNgdqvydZT", acc: "NHQNneNjKb1Je06v", setDoc: "CQ6Pq61KaMixQAjw", passive: "r5YlGxjwTfvpt5yM", carrier: "f3QKcoZ4HwrR607a" };
const FILLER = { gunblade: "mODVDmjIfozcfERi", uniform: "2MAkZpclKVJH9Hvx", hat: "GN7J22oyhK3BevNR" };
const IMG = {
  gun: `${FORGE}Item%20Icon/Weapon/FF%20Brave%20Exvius%20Weapon/Gun/Icon-Romandan_Pistol.webp`,
  coat: `${FORGE}Item%20Icon/Armor/FF%20Brave%20Exvius/Icon-Laguna%2527s_Jacket_%2528FFVIII%2529.webp`,
  gog: `${FORGE}Item%20Icon/Armor/FF%20Brave%20Exvius/Icon-Sniper_Goggles.webp`,
  blast: `${SK}12_MCH/heat_blast.png`, over: `${SK}12_MCH/hypercharge.png`, reload: `${SK}12_MCH/reload.png`, set: "icons/svg/item-bag.svg",
};
const T = { heatMax: 3, blastMult: 1.35, overFlat: 5, overdriveExtra: 10, reloadAcc: 3, gogConquer: 5, gogFlat: 5 };
const ELEMENTS = ["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];

// ── Text (Genshin style; statuses/keywords only LINKED — rules live in their hover) ──────────
const B = (s) => `<strong>${s}</strong>`;
const ul = (...li) => `<ul>${li.map((t) => `<li><p>${t}</p></li>`).join("")}</ul>`;
const em = (t) => `<p><em>${t}</em></p>`;
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const HEAT = J(ID.jHeat, "Heat");
const OVER = J(ID.jOver, "Overheated");
const CONQUER = J("Cz6U0ps98sYN8jMH", "Conquer");
const grantLine = (id, name) => `You may perform the skill 【💥<strong>@UUID[Item.${id}]{${name}}</strong>】`;
const TEXT = {
  gun: [`When you hit with an attack using this weapon, gain 1 ${HEAT}. Max ${B(T.heatMax)}. You can't gain ${HEAT} while ${OVER}.`, grantLine(ID.blast, "Heat Blast")],
  gunPsv: [`When you hit with an attack using this weapon, gain 1 ${HEAT}. Max ${B(T.heatMax)}. You can't gain ${HEAT} while ${OVER}.`],
  blast: [`Perform an attack with this weapon. It deals ${B("135%")} damage.`, `Then you are ${OVER} until the end of the next round.`],
  coat: [`After you perform the <strong>【⚗️Inventory】</strong> action, your first firearm attack before the end of your next turn gains ${B("+3")} Accuracy, and the first creature it hits takes ${B("【5 + ¼ level】")} extra damage.`],
  gog: [`Your attacks gain ${CONQUER} ${B(T.gogConquer)}: learn the target's Affinities.`, `Once per turn, when you hit a creature Vulnerable to the hit, it takes ${B(T.gogFlat)} extra damage.`],
  t2: [`Start each conflict with 1 ${HEAT}.`, `Critical successes with a firearm give 1 extra ${HEAT}.`],
  t3: [`Your ${OVER} status gives ${B("15")} extra damage instead of ${B("5")}.`],
};
const SET_DESC = `<p><strong>【Set Bonus】</strong></p><p><strong>2 Piece</strong></p>${ul(...TEXT.t2)}<p><strong>3 Piece</strong></p>${ul(...TEXT.t3)}`;
const FLAVOR = {
  gun: em("Every screw hand-turned. Every shot a little hotter than the last."),
  coat: em("Pockets for bolts, pockets for powder, and one pocket nobody is allowed to open."),
  gog: em("The left lens reads wind. The right lens reads regret."),
};
const OVER_DESC = ul(`Your attacks with firearms deal ${B(T.overFlat)} extra damage.`, `You can't gain ${B("Heat")} or perform ${B("Heat Blast")}.`, "Lasts until the end of the next round.");
const HEAT_DESC = ul(`Gain 1 when you hit with the ${B("Arquebus Mk. II")}. Max ${B(T.heatMax)}.`, `Spent by ${B("Heat Blast")}. Lost at the end of the conflict.`);
const RELOAD_DESC = ul(`Your next firearm attack gains ${B("+3")} Accuracy, and the first creature it hits takes ${B("【5 + ¼ level】")} extra damage.`);

// ── Rows ────────────────────────────────────────────────────────────────────
const rc = (trigger, ref, extra = {}) => ({
  reaction_trigger: trigger, reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: ref,
  condition_formula: "", reaction_resource_filter: "", reaction_cause_filter: "", reaction_max_per_round: "", reaction_requires_weapon_used: false, ...extra,
});
const NO_HEAT_SKILL = `PERFORMED_SKILL != "Heat Blast"`;
const heatRows = (prefix, tplRef) => [
  { effect_label: `${prefix}_heat`, effect_kind: "chain", chain_steps: `${prefix}_heat_add, ${prefix}_heat_new` },
  // add first: consecutive apply_ae rows batch, so the create comes last (Lionheart / Rewinder note)
  { effect_label: `${prefix}_heat_add`, effect_kind: "adjust_charges", condition_formula: "AE_COUNT_HEAT > 0", charge_ae_name: "Heat",
    charge_operation: "add", charge_amount: "1", charge_max: String(T.heatMax), target_ref: "self" },
  { effect_label: `${prefix}_heat_new`, effect_kind: "apply_ae", condition_formula: "AE_COUNT_HEAT == 0", ae_template_ref: tplRef,
    ae_duplicate_mode: "replace", ae_initial_charges: "1", ae_initial_charges_max: String(T.heatMax), target_ref: "self" },
];
const removeAe = (label, name) => ({ effect_label: label, effect_kind: "remove_ae", ae_template_ref: name, include_persistent: true, target_ref: "self" });

// Arquebus passive — Heat on hit, Heat Blast pays 1 Heat at declare, Overheated after it resolves.
const GUN_RC = [
  rc("creature_deals_damage", "gw_heat", { reaction_requires_weapon_used: true, condition_formula: `AE_COUNT_OVERHEATED == 0 && DAMAGE_IS_HP == 1 && ${NO_HEAT_SKILL}` }),
  rc("creature_performs_action", "gw_pay", { reaction_source_skill: "Heat Blast" }),
  rc("creature_deals_damage", "gw_over", { reaction_source_skill: "Heat Blast", reaction_max_per_round: "1", reaction_max_scope: "turn" }),
  rc("creature_miss_action", "gw_over", { reaction_source_skill: "Heat Blast", reaction_max_per_round: "1", reaction_max_scope: "turn" }),
  rc("conflict_end", "gw_clear", { reaction_source: "" }),
];
const heatTplRef = (itemId, aeId) => `Item.${itemId}.ActiveEffect.${aeId}`;
const GUN_EFF = [
  ...heatRows("gw", heatTplRef(ID.gunPsv, ID.aeHeat)),
  { effect_label: "gw_pay", effect_kind: "consume_charge", charge_key: "heat", count: "1", on_empty: "abort", target_ref: "self" },
  { effect_label: "gw_over", effect_kind: "apply_ae", ae_template_ref: heatTplRef(ID.gunPsv, ID.aeOver), ae_duplicate_mode: "skip", target_ref: "self" },
  removeAe("gw_clear", "Heat"),
];
const heatAe = (id) => ({
  _id: id, name: "Heat", img: IMG.blast, transfer: false, disabled: false, changes: [], statuses: [], type: "base", system: { tags: [] }, sort: 0, tint: "#ffffff",
  description: HEAT_DESC, origin: null,
  duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
  flags: {
    [M]: { chargeKey: "heat", charges: 0, chargesMax: T.heatMax, lifetimeMode: "persistent_counter", conflictScoped: true, crossScene: false,
      directorPermanent: true, uncleansable: true, category: "buff", hudResourceColor: "#e0602a", [FLAG]: "heat" },
    statuscounter: { config: { multiplyEffect: true, type: "default" }, value: 0, visible: true },
  },
});
const overheatedAe = () => ({
  _id: ID.aeOver, name: "Overheated", img: IMG.over, transfer: false, disabled: false, statuses: [], type: "base", system: { tags: ["buff"] }, sort: 0, tint: "#ffffff",
  changes: [{ key: "extra_damage_mod_firearm", mode: 2, priority: 20, value: String(T.overFlat) }],
  description: OVER_DESC, origin: null,
  duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
  // round_end + roundEndsLeft 2 = "until the end of the NEXT round" (round-end-sweep.js).
  flags: { [M]: { lifetimeMode: "round_end", roundEndsLeft: 2, uncleansable: true, category: "buff", [FLAG]: "overheated" } },
});

// Coat passive — Reloaded after an Item action; +【5 + ¼ level】 on the first firearm hit; the first firearm attack ends it.
const FIREARM = "USED_WEAPON_CATEGORY_IS_FIREARM == 1";
const COAT_RC = [
  rc("creature_performs_action", "gc_reload", { reaction_action_kind: "Item" }),
  rc("creature_will_deal_damage", "gc_dmg", { reaction_passive_mode: "on", reaction_max_per_round: "1",
    condition_formula: `AE_COUNT_RELOADED > 0 && ${FIREARM} && DAMAGE_IS_HP == 1` }),
  rc("creature_deals_damage", "gc_spend", { condition_formula: `AE_COUNT_RELOADED > 0 && ${FIREARM}` }),
  rc("creature_miss_action", "gc_spend", { condition_formula: `AE_COUNT_RELOADED > 0 && ${FIREARM}` }),
];
const COAT_EFF = [
  { effect_label: "gc_reload", effect_kind: "apply_ae", ae_template_ref: heatTplRef(ID.coatPsv, ID.aeReload), ae_duplicate_mode: "replace", target_ref: "self" },
  { effect_label: "gc_dmg", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: "5 + floor(CHAR_LEVEL / 4)" },
  removeAe("gc_spend", "Reloaded"),
];
const reloadedAe = () => ({
  _id: ID.aeReload, name: "Reloaded", img: IMG.reload, transfer: false, disabled: false, statuses: [], type: "base", system: { tags: ["buff"] }, sort: 0, tint: "#ffffff",
  changes: [{ key: "check_mod_weapon_firearm", mode: 2, priority: 20, value: String(T.reloadAcc) }],
  description: RELOAD_DESC, origin: null,
  duration: { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null },
  // applied on your turn: ticks at the end of this turn (2 → 1) and of the next (→ gone)
  flags: { [M]: { charges: 2, chargesMax: 2, lifetimeMode: "applier_turn_end", category: "buff", [FLAG]: "reloaded" } },
});

// Goggles passive — Conquer 5 reveal (any attack); once per turn +5 vs a creature Vulnerable to the hit.
const VU_GATE = "(" + ELEMENTS.map((e) => `(TRIGGER_DAMAGE_IS_${e.toUpperCase()} == 1 && TARGET_AFFINITY_${e.toUpperCase()} == -1)`).join(" || ") + ")";
const GOG_RC = [
  rc("creature_deals_damage", "gg_reveal", { reaction_passive_mode: "on", reaction_action_kind: "Attack", condition_formula: `HIT_MARGIN >= ${T.gogConquer}` }),
  rc("creature_will_deal_damage", "gg_vu", { reaction_passive_mode: "on", reaction_max_per_round: "1", reaction_max_scope: "turn",
    condition_formula: `DAMAGE_IS_HP == 1 && ${VU_GATE}` }),
];
const GOG_EFF = [
  { effect_label: "gg_reveal", effect_kind: "reveal_affinities", target_ref: "trigger_subject" },
  { effect_label: "gg_vu", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: String(T.gogFlat) },
];

// 2pc Primed — 1 Heat at conflict start; a firearm Critical Success gives 1 extra Heat.
const T2_RC = [
  rc("conflict_start", "pr_start", { reaction_source: "" }),
  rc("creature_deals_damage", "pr_heat", { reaction_max_per_round: "1", reaction_max_scope: "turn",
    condition_formula: `ATTACK_IS_CRIT == 1 && ${FIREARM} && AE_COUNT_OVERHEATED == 0 && DAMAGE_IS_HP == 1` }),
];
const T2_EFF = [
  { effect_label: "pr_start", effect_kind: "apply_ae", ae_template_ref: heatTplRef(ID.t2, ID.aeHeatT2), ae_duplicate_mode: "replace", ae_initial_charges: "1", ae_initial_charges_max: String(T.heatMax), target_ref: "self" },
  ...heatRows("pr", heatTplRef(ID.t2, ID.aeHeatT2)),
];
// 3pc Overdrive — Overheated's +5 becomes +15 (10 more on firearm hits while Overheated).
const T3_RC = [rc("creature_will_deal_damage", "od_dmg", { reaction_passive_mode: "on", condition_formula: `AE_COUNT_OVERHEATED > 0 && ${FIREARM} && DAMAGE_IS_HP == 1` })];
const T3_EFF = [{ effect_label: "od_dmg", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: String(T.overdriveExtra) }];

// ── Helpers ─────────────────────────────────────────────────────────────────
const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const NO_DURATION = { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null };
// The 12-06 gear-SL rule: the item's "+N" effect is the only amount (copy level "0").
const slAe = (id, skillName, img) => ({
  _id: id, name: `${skillName} SL+1`, img, type: "base", system: {}, transfer: true, disabled: false, statuses: [], sort: 0, tint: "#ffffff",
  changes: [{ key: `flags.${M}.skill_level_bonus_${slugOf(skillName)}`, mode: 2, value: "${isEquipped ? 1 : 0}$", priority: null }],
  duration: NO_DURATION, description: "", origin: null, flags: { [M]: { hidden: true, gearSkillGrant: true } },
});
// The donor's "Armor DEF" / "Armor MDEF" effects (fresh ids) — the props alone set no defense.
function armorAes(donorId, ids) {
  const donor = game.items.get(donorId);
  const out = [];
  for (const [name, id] of [["Armor DEF", ids.def], ["Armor MDEF", ids.mdef]]) {
    const e = donor?.effects?.find((x) => x.name === name);
    if (!e) continue;
    const d = e.toObject(); d._id = id; delete d._stats; out.push(d);
  }
  return out;
}
function cloneItem(srcId, { id, name, container = null, folder = ID.folder, img = null, props = {}, effects = [], flags = {} }) {
  const donor = game.items.get(srcId);
  if (!donor) throw new Error(`donor ${srcId} missing`);
  const d = donor.toObject();
  d._id = id; d.name = name; d.img = img ?? d.img; d.folder = game.folders.get(folder) ? folder : null; d.effects = effects;
  d.system.container = container; d.system.uniqueId = id;
  d.system.props = { ...d.system.props, ...props, name, id, uuid: `Item.${id}` };
  const ns = { ...(d.flags?.[M] ?? {}) };
  delete ns.carrierAttack; delete ns.draftAutomation; delete ns.weaponForms; delete ns.activeForm;
  d.flags = { ...(d.flags ?? {}), [M]: { ...ns, ...flags, [FLAG]: "created" } };
  delete d._stats; delete d.sort; delete d.ownership;
  return d;
}
async function createIfMissing(data, out, label) {
  if (game.items.get(data._id)) { out.push(`= ${label}`); return game.items.get(data._id); }
  const [doc] = await Item.createDocuments([data], { keepId: true });
  out.push(`+ ${label}`);
  return doc;
}
const passiveProps = (rcRows, effRows, text) => ({ effect_table: table(effRows), reaction_config_table: table(rcRows), description: ul(...text), skill_description: ul(...text),
  isReaction: true, skill_type: "Passive", skill_target: "Self", level: "0", max_level: 1 });
const GEAR = { item_rarity: "Rare", isSet: true, set_name: SET_NAME, set_description: SET_DESC, item_activeEffect: "" };

async function ensureFolder(out) {
  if (game.folders.get(ID.folder)) return;
  await Folder.create({ _id: ID.folder, name: SET_NAME, type: "Item", folder: game.folders.get(ID.setParent) ? ID.setParent : null, sorting: "a" }, { keepId: true });
  out.push("+ folder Gearwright");
}

async function createPieces(out) {
  const blastText = ul(...TEXT.blast);
  await createIfMissing(cloneItem(DONOR.weapon, { id: ID.gun, name: "Arquebus Mk. II", img: IMG.gun,
    effects: [slAe(ID.slBlast, "Heat Blast", IMG.blast), slAe(ID.slGunPsv, "Arquebus Mk. II (Passive)", IMG.gun)],
    props: {
      ...GEAR, item_type: "weapon", category: "Firearm", rolled_atr1: "DEX", rolled_atr2: "INS", check_bonus: "1", damage_bonus: "10", type_damage: "Physical",
      hand_slots: "Two-handed", weapon_range: "Ranged", isMartial: true, skill_target: "One Enemy", action_keywords: "", item_cost: "3200",
      description: ul(...TEXT.gun), flavor_text: FLAVOR.gun,
      item_skill_active: { [ID.blast]: { id: "${item.id}", name: "Heat Blast", skill_cost: "1 Heat", skill_description: blastText, skill_maxLevel: 1, uuid: `Item.${ID.blast}` } },
      related_item_list: { [ID.blast]: { id: "${item.id}", name: "Heat Blast", related_item_description: blastText, uuid: `Item.${ID.blast}` } },
    } }), out, "Arquebus Mk. II");
  await createIfMissing(cloneItem(DONOR.carrier, { id: ID.blast, name: "Heat Blast", container: ID.gun, img: IMG.blast,
    flags: { carrierAttack: { damageMult: T.blastMult } },
    props: {
      skill_type: "Active", action_command: "skill", cost: "", skill_target: "", duration: "Instantaneous", skill_range: "",
      isCheck: true, rolled_atr1: "DEX", rolled_atr2: "INS", check_bonus: "0", damage_bonus: "", type_damage: "", defense_target_type: "def",
      action_keywords: "", attack_with_carrier: true, level: "0", max_level: 1,
      availability_formula: "AE_CHARGES_HEAT >= 1 && AE_COUNT_OVERHEATED == 0", availability_reason: "Needs 1 Heat, and not while Overheated",
      on_activate_effect_ref: "", effect_table: {}, reaction_config_table: {},
      animation_script: "", skill_animation_mode: "default",
      description: blastText,
      skill_description: `<p><strong>Cost:</strong> 1 Heat</p><p><strong>Target:</strong> One creature</p><p><strong>Duration:</strong> Instantaneous</p>${blastText}`,
    } }), out, "Heat Blast");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.gunPsv, name: "Arquebus Mk. II (Passive)", container: ID.gun, img: IMG.gun,
    effects: [heatAe(ID.aeHeat), overheatedAe()], props: passiveProps(GUN_RC, GUN_EFF, TEXT.gunPsv) }), out, "Arquebus Mk. II (Passive)");

  await createIfMissing(cloneItem(DONOR.armor, { id: ID.coat, name: "Gunsmith's Coat", img: IMG.coat,
    effects: [...armorAes(DONOR.armor, { def: ID.coatDef, mdef: ID.coatMdef }), slAe(ID.slCoat, "Gunsmith's Coat (Passive)", IMG.coat)],
    props: { ...GEAR, item_type: "armor", isMartial: false, item_baseDef: "0", item_baseMdef: "0", item_def_bonus: "1", item_mdef_bonus: "1", item_cost: "2600",
      description: ul(...TEXT.coat), flavor_text: FLAVOR.coat } }), out, "Gunsmith's Coat");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.coatPsv, name: "Gunsmith's Coat (Passive)", container: ID.coat, img: IMG.coat,
    effects: [reloadedAe()], props: passiveProps(COAT_RC, COAT_EFF, TEXT.coat) }), out, "Gunsmith's Coat (Passive)");

  await createIfMissing(cloneItem(DONOR.acc, { id: ID.gog, name: "Calibration Goggles", img: IMG.gog,
    effects: [slAe(ID.slGog, "Calibration Goggles (Passive)", IMG.gog)],
    props: { ...GEAR, item_type: "accessory", item_cost: "1800", description: ul(...TEXT.gog), flavor_text: FLAVOR.gog } }), out, "Calibration Goggles");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.gogPsv, name: "Calibration Goggles (Passive)", container: ID.gog, img: IMG.gog,
    props: passiveProps(GOG_RC, GOG_EFF, TEXT.gog) }), out, "Calibration Goggles (Passive)");
}

async function createSet(out) {
  await createIfMissing(cloneItem(DONOR.setDoc, { id: ID.set, name: `${SET_NAME} — Equipment Set`, img: IMG.set, props: {
    isSet: false, set_name: SET_NAME, set_bonus_table: table([
      { pieces: "2", bonus_label: "Start each conflict with 1 Heat; firearm crits give 1 extra Heat", bonus_ae_ref: "", bonus_skill_ref: "Primed" },
      { pieces: "3", bonus_label: "Overheated gives 15 extra damage instead of 5", bonus_ae_ref: "", bonus_skill_ref: "Overdrive" },
    ]) } }), out, "Gearwright — Equipment Set");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.t2, name: "Primed", container: ID.set, img: IMG.blast, effects: [heatAe(ID.aeHeatT2)],
    props: passiveProps(T2_RC, T2_EFF, TEXT.t2) }), out, "2-Piece Primed");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.t3, name: "Overdrive", container: ID.set, img: IMG.over,
    props: passiveProps(T3_RC, T3_EFF, TEXT.t3) }), out, "3-Piece Overdrive");
}

// Journals — Overheated + Heat. Same text as keyword-registry DESC (the hover); the item only links them.
async function journals(out) {
  const sib = game.journal.get("StunnedKeyword01") ?? game.journal.get("rXZqaRSx0ctgqepa");
  const mk = async (id, pageId, name, icon, body) => {
    const content = `<p><img style="display:block;margin-left:auto;margin-right:auto" src="${icon}" alt="" width="21" height="21" /></p>\n${body}\n`;
    const j = game.journal.get(id);
    if (!j) {
      await JournalEntry.implementation.create({ _id: id, name, folder: sib?.folder?.id ?? null,
        ownership: foundry.utils.deepClone(sib?.ownership ?? { default: 2 }),
        pages: [{ _id: pageId, name: "Description", type: "text", text: { format: 1, content } }] }, { keepId: true });
      out.push(`+ journal ${name}`);
    } else {
      const p = j.pages.find((x) => x.type === "text");
      if (p && p.text?.content !== content) { await p.update({ "text.content": content }); out.push(`~ journal ${name}`); }
    }
  };
  await mk(ID.jOver, ID.jOverPage, "Overheated", IMG.over, OVER_DESC);
  await mk(ID.jHeat, ID.jHeatPage, "Heat", IMG.blast, HEAT_DESC);
}

// Arm of the Law (filler) → Rare. Its effects are already authored (legacy-gear 11-25, Gunblade 11-21).
async function fillerRare(out) {
  for (const id of Object.values(FILLER)) {
    const it = game.items.get(id);
    if (!it) { out.push(`! filler ${id} missing`); continue; }
    if (it.system?.props?.item_rarity === "Rare") continue;
    await it.update({ "system.props.item_rarity": "Rare", [`flags.${M}.${FLAG}`]: "rare" });
    out.push(`~ ${it.name} → Rare`);
  }
}

async function createBanner(out, { id, name, epithet, mainSet, pieceIds }) {
  if (game.tables.get(id)) { out.push(`= banner ${name}`); return; }
  const donor = game.tables.get(ID.bannerDonor);
  if (!donor) { out.push("! Warden banner donor missing"); return; }
  const items = pieceIds.map((i) => game.items.get(i)).filter(Boolean);
  if (items.length !== pieceIds.length) { out.push(`! banner ${name}: ${pieceIds.length - items.length} piece(s) missing`); return; }
  const d = donor.toObject();
  d._id = id; d.name = name; d.description = `<p>${epithet}</p>`; d.img = items[0].img; d.folder = ID.bannerFolder;
  d.formula = `1d${items.length}`;
  d.results = items.map((it, i) => ({ type: "document", text: it.name, documentCollection: "Item", documentId: it.id, img: it.img, weight: 1, range: [i + 1, i + 1], drawn: false, flags: {} }));
  d.flags = { [M]: { gacha: { mainSet }, [FLAG]: "banner" } };
  delete d._stats; delete d.sort;
  await RollTable.createDocuments([d], { keepId: true });
  out.push(`+ banner ${name}`);
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await ensureFolder(out);
  await createPieces(out);
  await createSet(out);
  await journals(out);
  await fillerRare(out);
  await createBanner(out, { id: ID.banner, name: "Gearwright", epithet: "The Barrel Never Cools", mainSet: SET_NAME,
    pieceIds: [ID.gun, ID.coat, ID.gog, FILLER.gunblade, FILLER.uniform, FILLER.hat] });
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
