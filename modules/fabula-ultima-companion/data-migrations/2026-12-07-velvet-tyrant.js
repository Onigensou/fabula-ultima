/**
 * Migration: 2026-12-07-velvet-tyrant  (Velvet Tyrant gacha set + banner, Midnight Mistress → Rare)
 * ---------------------------------------------------------------------------
 * Review page https://claude.ai/artifact/3WmkWVoGKCnM4ko1y5q9cd (gw-r8, all approved 12-07). Spec:
 * reports/2026-12-07-gacha-gws-spec.md. All pieces Rare.
 *   Discipline      Flail 1H melee, DEX+WLP +0, HR+8. Can attack allies (compose-action attacksAllies) and
 *                   hits on allies land automatically (action-profile autoHitAllies). An ally it damages
 *                   recovers 50% (not if the hit dropped them to 0 HP). Once per round an ally it hits may
 *                   perform a free Attack (free_action performer_ref trigger_subject).
 *   Velvet Corset   non-martial DEF +1 / M.DEF +1. Flail hit on an ally → Energized + Clarity (their next turn end).
 *   Velvet Choker   Flail vs ally: Benign (can't drop below 1 HP), 0 damage to an ally in Crisis; +5 MP per ally hit.
 *   2pc Shared Pain  the ally's next hit this round deals extra damage = the HP the whip took from them, net
 *                   of Discipline's heal-back (USED_WEAPON_FLAG_ALLYHEALPCT). Carried by an AE on the ally.
 *   3pc Queen's Command  once per scene: carrier attack with an equipped Flail on every ally, auto-hit,
 *                   50% heal-back, then each may perform a free Attack (rows on Discipline's passive).
 * Banner "Velvet Tyrant" — "Pain Is the Lesson" (+ Midnight Mistress filler → Rare; Dominatrix Whip gains
 * attacksAllies so the filler set's "hit an ally with a Flail" lines can happen at all).
 *
 * Every "hit an ally" row is attacker-side creature_deals_damage + SUBJECT_IS_ALLY: it fires for every hit,
 * 0-damage hits included (creature_hit_by_action only reaches the victim's own passives).
 * SEED-ONLY: fixed ids, flag velvetTyrant. Gear skills: copy level "0" + "<Skill> SL+1" item effect.
 */

export const key = "2026-12-07-velvet-tyrant";
export const description = "Velvet Tyrant gacha set (Discipline, Velvet Corset, Velvet Choker, Shared Pain 2pc, Queen's Command 3pc) + banner; Midnight Mistress pieces → Rare.";

const M = "fabula-ultima-companion";
const FLAG = "velvetTyrant";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SK = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;
const SET_NAME = "Velvet Tyrant";

const ID = {
  folder: "VltFolder0000001", setParent: "5KFkUixjqI5c6PpK",
  whip: "VltDiscipline001", whipPsv: "VltDiscPsv000001", slWhipPsv: "VltSLDiscPsv0001", aeSpent: "VltCmdSpentAE001",
  corset: "VltCorset0000001", corsetPsv: "VltCorsetPsv0001", slCorset: "VltSLCorset00001", corsetDef: "VltCorsetDefAE01", corsetMdef: "VltCorsetMdefAE1",
  choker: "VltChoker0000001", chokerPsv: "VltChokerPsv0001", slChoker: "VltSLChoker00001",
  set: "VltSetDef0000001", t2: "VltSharedPain001", aeShared: "VltSharedPainAE1", t3: "VltQueenCmd00001",
  bannerFolder: "QGWhvmRAHt4ibvnG", bannerDonor: "HkC4WardenBanner", banner: "GachaBnrVelvet01",
};
// Dominatrix Whip is the weapon donor (same Flail shape); Magus Robe keeps the Armor DEF/MDEF effects.
const DONOR = { weapon: "2sLJqsT2XTEZtewC", armor: "P8L1KkGNgdqvydZT", acc: "NHQNneNjKb1Je06v", setDoc: "CQ6Pq61KaMixQAjw", passive: "r5YlGxjwTfvpt5yM", carrier: "f3QKcoZ4HwrR607a" };
const FILLER = { whip: "2sLJqsT2XTEZtewC", garment: "E3pWg5IWc9mGcGOx", mask: "o6OrL1676fHvOffJ" };
const IMG = {
  whip: `${FORGE}Item%20Icon/Weapon/FF%20Brave%20Exvius%20Weapon/Whip/Icon-Serpentbone_Whip_of_the_Crimson_Lily.webp`,
  corset: `${FORGE}Item%20Icon/Armor/FF%20Brave%20Exvius/Icon-Black_Leather.webp`,
  choker: `${FORGE}Item%20Icon/Valkyrie%20Connect/Kitty_Collar_%2528Sp.%2529_icon.webp`,
  shared: `${SK}03_DRK/blackblood.png`, queen: `${SK}DNC/technical_finish.png`, set: "icons/svg/item-bag.svg",
};
const T = { healPct: 50, chokerMp: 5 };

// ── Text ────────────────────────────────────────────────────────────────────
const B = (s) => `<strong>${s}</strong>`;
const ul = (...li) => `<ul>${li.map((t) => `<li><p>${t}</p></li>`).join("")}</ul>`;
const em = (t) => `<p><em>${t}</em></p>`;
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const I = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item">${label}</a>`;
const CRISIS = J("GJevbCPM8cffm1QM", "Crisis");
const ENERGIZED = I("VKDyQXm0Tsxtt3t2", "Energized");
const CLARITY = I("s3nsO9JLyxAorium", "Clarity");
const FLAIL = B("Flail");
const ATTACK = B("【Attack】");
const TEXT = {
  whip: ["Attacks with this weapon against an ally hit automatically.",
    `After an ally takes damage from this weapon, they recover HP equal to ${B("50%")} of it. An ally the hit reduced to 0 HP doesn't recover.`,
    `Once per round, when you hit an ally with this weapon, they may immediately perform a free ${ATTACK} with a weapon they have equipped.`],
  corset: [`When you hit an ally with a ${FLAIL}, they gain ${ENERGIZED} and ${CLARITY} until the end of their next turn.`],
  choker: [`Your ${FLAIL} attacks can't reduce an ally below ${B("1")} HP and deal no damage to an ally in ${CRISIS}.`,
    `When you hit an ally with a ${FLAIL}, recover ${B("5")} MP.`],
  t2: [`When an ally you hit with a ${FLAIL} this round hits a creature, that creature takes extra damage equal to the HP your whip took from that ally, after any HP they recovered from it (once per round).`],
  t3: [`Once per scene, you may perform the skill 【💥${B("Queen's Command")}】: attack every ally with a ${FLAIL} (automatic hit). Each ally hit recovers HP equal to ${B("50%")} of the damage, then may immediately perform a free ${ATTACK}.`],
  queen: [`Attack every ally with a ${FLAIL} you have equipped. These attacks hit automatically.`,
    `Each ally hit recovers HP equal to ${B("50%")} of the damage, then may immediately perform a free ${ATTACK}.`, "Once per scene."],
};
const SET_DESC = `<p><strong>【Set Bonus】</strong></p><p><strong>2 Piece</strong></p>${ul(...TEXT.t2)}<p><strong>3 Piece</strong></p>${ul(...TEXT.t3)}`;
const FLAVOR = {
  whip: em("She only hurts the ones she believes in."),
  corset: em("Tight-laced, iron-boned, and not for your comfort."),
  choker: em("Say the word and it stops. Nobody has ever said the word."),
};

// ── Rows ────────────────────────────────────────────────────────────────────
const rc = (trigger, ref, extra = {}) => ({
  reaction_trigger: trigger, reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: ref,
  condition_formula: "", reaction_resource_filter: "", reaction_cause_filter: "", reaction_max_per_round: "", reaction_requires_weapon_used: false, ...extra,
});
const removeAe = (label, name, target = "self") => ({ effect_label: label, effect_kind: "remove_ae", ae_template_ref: name, include_persistent: true, target_ref: target, on_empty: "skip" });
const ref = (itemId, aeId) => `Item.${itemId}.ActiveEffect.${aeId}`;
const NO_DURATION = { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null };
const QC = `"Queen's Command"`;
const ALLY_FLAIL = "USED_WEAPON_CATEGORY_IS_FLAIL == 1 && SUBJECT_IS_ALLY == 1";
const HEAL_BACK = `floor(DAMAGE_DEALT * ${T.healPct} / 100)`;
const freeAttack = (label, src) => ({ effect_label: label, effect_kind: "free_action", performer_ref: "trigger_subject", action_ref: "Attack", source_label: src });

// Discipline passive — heal-back, the once-per-round free Attack, and Queen's Command's riders
// (a carrier attack's on_activate never runs, so its side effects live here, scoped by source skill).
const WHIP_RC = [
  rc("creature_deals_damage", "dc_heal", { reaction_requires_weapon_used: true,
    condition_formula: `SUBJECT_IS_ALLY == 1 && DAMAGE_IS_HP == 1 && DAMAGE_DEALT > 0 && TARGET_CURRENT_HP > 0 && PERFORMED_SKILL != ${QC}` }),
  rc("creature_deals_damage", "dc_spur", { reaction_requires_weapon_used: true, reaction_max_per_round: "1",
    condition_formula: `SUBJECT_IS_ALLY == 1 && TARGET_CURRENT_HP > 0 && PERFORMED_SKILL != ${QC}` }),
  rc("creature_performs_action", "qc_spend", { reaction_source_skill: "Queen's Command" }),
  rc("creature_deals_damage", "dc_heal", { reaction_source_skill: "Queen's Command",
    condition_formula: "SUBJECT_IS_ALLY == 1 && DAMAGE_IS_HP == 1 && DAMAGE_DEALT > 0 && TARGET_CURRENT_HP > 0" }),
  rc("creature_deals_damage", "qc_spur", { reaction_source_skill: "Queen's Command", condition_formula: "SUBJECT_IS_ALLY == 1 && TARGET_CURRENT_HP > 0" }),
  rc("conflict_end", "qc_clear", { reaction_source: "" }),
];
const WHIP_EFF = [
  { effect_label: "dc_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: HEAL_BACK, target_ref: "trigger_subject" },
  freeAttack("dc_spur", "Discipline"),
  { effect_label: "qc_spend", effect_kind: "apply_ae", ae_template_ref: ref(ID.whipPsv, ID.aeSpent), ae_duplicate_mode: "replace", target_ref: "self" },
  freeAttack("qc_spur", "Queen's Command"),
  removeAe("qc_clear", "Command Spent"),
];
const spentAe = () => ({
  _id: ID.aeSpent, name: "Command Spent", img: IMG.queen, transfer: false, disabled: false, statuses: [], type: "base", system: { tags: [] }, sort: 0, tint: "#ffffff",
  changes: [], description: "<p>Queen's Command was used this scene.</p>", origin: null, duration: NO_DURATION,
  flags: { [M]: { category: "Other", uncleansable: true, directorPermanent: true, [FLAG]: "spent" } },
});

// Corset passive — Energized + Clarity on the ally hit (until the end of their next turn).
const statusOnAlly = (label, name) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: name, ae_duplicate_mode: "replace_same_status",
  ae_initial_charges: "1", ae_initial_charges_max: "1", ae_lifetime_mode: "target_turn_end", target_ref: "trigger_subject" });
const CORSET_RC = [rc("creature_deals_damage", "vc_root", { condition_formula: ALLY_FLAIL })];
const CORSET_EFF = [
  { effect_label: "vc_root", effect_kind: "chain", chain_steps: "vc_en, vc_cl" },
  statusOnAlly("vc_en", "Energized"),
  statusOnAlly("vc_cl", "Clarity"),
];

// Choker passive — Benign vs allies, 0 damage to an ally in Crisis, +5 MP per ally hit.
const CHOKER_RC = [
  rc("creature_will_deal_damage", "ck_benign", { reaction_passive_mode: "on", condition_formula: ALLY_FLAIL }),
  rc("creature_will_deal_damage", "ck_zero", { reaction_passive_mode: "on", condition_formula: `${ALLY_FLAIL} && TARGET_CURRENT_HP <= TARGET_CRISIS_HP` }),
  rc("creature_deals_damage", "ck_mp", { condition_formula: ALLY_FLAIL }),
];
const CHOKER_EFF = [
  { effect_label: "ck_benign", effect_kind: "apply_action_keyword", action_keyword: "benign" },
  { effect_label: "ck_zero", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "set", damage_amount: "0" },
  { effect_label: "ck_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: String(T.chokerMp), target_ref: "self" },
];

// 2pc Shared Pain — the ally gets an AE (charges = the HP the whip took, net of Discipline's heal-back) that
// carries its own reaction: their next hit deals that much extra, then the AE ends. Gone at round end.
const NET_LOSS = `DAMAGE_DEALT - floor(DAMAGE_DEALT * USED_WEAPON_FLAG_ALLYHEALPCT / 100) * (TARGET_CURRENT_HP > 0)`;
const T2_RC = [rc("creature_deals_damage", "sp_mark", { condition_formula: `${ALLY_FLAIL} && DAMAGE_IS_HP == 1 && DAMAGE_DEALT > 0` })];
const T2_EFF = [{ effect_label: "sp_mark", effect_kind: "apply_ae", ae_template_ref: ref(ID.t2, ID.aeShared), ae_duplicate_mode: "replace",
  ae_initial_charges: NET_LOSS, ae_initial_charges_max: "9999", target_ref: "trigger_subject" }];
const sharedAe = () => ({
  _id: ID.aeShared, name: "Shared Pain", img: IMG.shared, transfer: false, disabled: false, statuses: [], type: "base", system: { tags: ["buff"] }, sort: 0, tint: "#ffffff",
  changes: [], description: "<p>Your next hit this round deals extra damage equal to this effect's charges.</p>", origin: null, duration: NO_DURATION,
  flags: { [M]: {
    charges: 1, chargesMax: 9999, lifetimeMode: "round_end", category: "buff", [FLAG]: "sharedPain",
    reactionConfig: {
      name: "Shared Pain",
      reaction_config_table: table([
        rc("creature_will_deal_damage", "sp_dmg", { reaction_passive_mode: "on", reaction_max_per_round: "1",
          condition_formula: "DAMAGE_IS_HP == 1 && AE_CHARGES_SHARED_PAIN > 0 && SUBJECT_IS_SELF == 0" }),
        rc("creature_deals_damage", "sp_end", { condition_formula: "DAMAGE_IS_HP == 1 && SUBJECT_IS_SELF == 0" }),
      ]),
      effect_table: table([
        { effect_label: "sp_dmg", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: "AE_CHARGES_SHARED_PAIN" },
        removeAe("sp_end", "Shared Pain"),
      ]),
    },
  } },
});

// ── Helpers ─────────────────────────────────────────────────────────────────
const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const slAe = (id, skillName, img) => ({
  _id: id, name: `${skillName} SL+1`, img, type: "base", system: {}, transfer: true, disabled: false, statuses: [], sort: 0, tint: "#ffffff",
  changes: [{ key: `flags.${M}.skill_level_bonus_${slugOf(skillName)}`, mode: 2, value: "${isEquipped ? 1 : 0}$", priority: null }],
  duration: NO_DURATION, description: "", origin: null, flags: { [M]: { hidden: true, gearSkillGrant: true } },
});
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
  delete d.flags.fucompanion;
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
const BLANK_SKILL = { availability_formula: "", availability_reason: "", animation_script: "", skill_animation_mode: "default", reaction_config_table: {}, check_bonus: "0", damage_bonus: "", type_damage: "" };

async function ensureFolder(out) {
  if (game.folders.get(ID.folder)) return;
  await Folder.create({ _id: ID.folder, name: SET_NAME, type: "Item", folder: game.folders.get(ID.setParent) ? ID.setParent : null, sorting: "a" }, { keepId: true });
  out.push("+ folder Velvet Tyrant");
}

async function createPieces(out) {
  await createIfMissing(cloneItem(DONOR.weapon, { id: ID.whip, name: "Discipline", img: IMG.whip,
    effects: [slAe(ID.slWhipPsv, "Discipline (Passive)", IMG.whip)],
    flags: { attacksAllies: true, autoHitAllies: true, allyHealPct: T.healPct },
    props: {
      ...GEAR, item_type: "weapon", category: "Flail", rolled_atr1: "DEX", rolled_atr2: "WLP", check_bonus: "0", damage_bonus: "8", type_damage: "Physical",
      hand_slots: "One-handed", weapon_range: "Melee", isMartial: false, skill_target: "One Creature", item_cost: "3000",
      description: ul(...TEXT.whip), flavor_text: FLAVOR.whip,
    } }), out, "Discipline");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.whipPsv, name: "Discipline (Passive)", container: ID.whip, img: IMG.whip,
    effects: [spentAe()], props: passiveProps(WHIP_RC, WHIP_EFF, TEXT.whip) }), out, "Discipline (Passive)");

  await createIfMissing(cloneItem(DONOR.armor, { id: ID.corset, name: "Velvet Corset", img: IMG.corset,
    effects: [...armorAes(DONOR.armor, { def: ID.corsetDef, mdef: ID.corsetMdef }), slAe(ID.slCorset, "Velvet Corset (Passive)", IMG.corset)],
    props: { ...GEAR, item_type: "armor", isMartial: false, item_baseDef: "0", item_baseMdef: "0", item_def_bonus: "1", item_mdef_bonus: "1", item_cost: "2600",
      description: ul(...TEXT.corset), flavor_text: FLAVOR.corset } }), out, "Velvet Corset");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.corsetPsv, name: "Velvet Corset (Passive)", container: ID.corset, img: IMG.corset,
    props: passiveProps(CORSET_RC, CORSET_EFF, TEXT.corset) }), out, "Velvet Corset (Passive)");

  await createIfMissing(cloneItem(DONOR.acc, { id: ID.choker, name: "Velvet Choker", img: IMG.choker,
    effects: [slAe(ID.slChoker, "Velvet Choker (Passive)", IMG.choker)],
    props: { ...GEAR, item_type: "accessory", item_cost: "2000", description: ul(...TEXT.choker), flavor_text: FLAVOR.choker } }), out, "Velvet Choker");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.chokerPsv, name: "Velvet Choker (Passive)", container: ID.choker, img: IMG.choker,
    props: passiveProps(CHOKER_RC, CHOKER_EFF, TEXT.choker) }), out, "Velvet Choker (Passive)");
}

async function createSet(out) {
  await createIfMissing(cloneItem(DONOR.setDoc, { id: ID.set, name: `${SET_NAME} — Equipment Set`, img: IMG.set,
    props: {
      isSet: false, set_name: SET_NAME, set_bonus_table: table([
        { pieces: "2", bonus_label: "Shared Pain: the ally you whipped hits back harder", bonus_ae_ref: "", bonus_skill_ref: "Shared Pain" },
        { pieces: "3", bonus_label: "Queen's Command: whip every ally, then they strike", bonus_ae_ref: "", bonus_skill_ref: "Queen's Command" },
      ]) } }), out, "Velvet Tyrant — Equipment Set");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.t2, name: "Shared Pain", container: ID.set, img: IMG.shared,
    effects: [sharedAe()], props: passiveProps(T2_RC, T2_EFF, TEXT.t2) }), out, "2-Piece Shared Pain");
  const queenText = ul(...TEXT.queen);
  await createIfMissing(cloneItem(DONOR.carrier, { id: ID.t3, name: "Queen's Command", container: ID.set, img: IMG.queen,
    flags: { carrierAttack: { damageMult: 1, carrierCategory: "flail", autoHitAllies: true } },
    props: {
      ...BLANK_SKILL, skill_type: "Active", action_command: "skill", cost: "", skill_target: "All Ally", duration: "Instantaneous", skill_range: "",
      isCheck: true, rolled_atr1: "DEX", rolled_atr2: "WLP", defense_target_type: "def", action_keywords: "", attack_with_carrier: true,
      level: "0", max_level: 1, on_activate_effect_ref: "", effect_table: {},
      availability_formula: "AE_COUNT_COMMAND_SPENT == 0", availability_reason: "Once per scene",
      description: queenText,
      skill_description: `<p><strong>Target:</strong> All allies</p><p><strong>Duration:</strong> Instantaneous</p>${queenText}`,
    } }), out, "3-Piece Queen's Command");
}

// Midnight Mistress (filler) → Rare. Its rows are authored; Dominatrix Whip gains attacksAllies so its set's
// "hit an ally with a Flail" lines can trigger (no auto-hit: that stays Discipline's).
async function fillerRare(out) {
  for (const id of Object.values(FILLER)) {
    const it = game.items.get(id);
    if (!it) { out.push(`! filler ${id} missing`); continue; }
    const upd = {};
    if (it.system?.props?.item_rarity !== "Rare") upd["system.props.item_rarity"] = "Rare";
    if (id === FILLER.whip && it.flags?.[M]?.attacksAllies !== true) {
      upd[`flags.${M}.attacksAllies`] = true;
      if (String(it.system?.props?.skill_target ?? "").trim().toLowerCase() === "one enemy") upd["system.props.skill_target"] = "One Creature";
    }
    if (!Object.keys(upd).length) continue;
    upd[`flags.${M}.${FLAG}`] = "filler";
    await it.update(upd);
    out.push(`~ ${it.name} (${Object.keys(upd).filter((k) => !k.endsWith(FLAG)).join(", ")})`);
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
  await fillerRare(out);
  await createBanner(out, { id: ID.banner, name: SET_NAME, epithet: "Pain Is the Lesson", mainSet: SET_NAME,
    pieceIds: [ID.whip, ID.corset, ID.choker, FILLER.whip, FILLER.garment, FILLER.mask] });
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
