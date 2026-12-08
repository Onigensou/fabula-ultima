/**
 * Migration: 2026-12-07-valkyries-descent  (Valkyrie's Descent gacha set + banner)
 * ---------------------------------------------------------------------------
 * Review page https://claude.ai/artifact/3WmkWVoGKCnM4ko1y5q9cd (gw-r8, all approved 12-07). Spec:
 * reports/2026-12-07-gacha-gws-spec.md. All pieces Rare. Pike L20 18.5 accepted by the user (12-07).
 *   Valkyrie Pike   Spear 2H melee martial, DEX+MIG +1, HR+12. Grants Jump.
 *   Jump            10 MP. Flying (the library status, replaces any Flying) + "Jumping" marker. At the start
 *                   of your next turn, if still Flying: stop Flying, gain "Landed" (no Jump this turn) and
 *                   perform Jump Landing as a free action. Flying gone before then → no landing.
 *   Jump Landing    menu-hidden carrier attack (carrier-attack.js) with the Pike: Pierce, ×1.25.
 *   Valkyrie Plate  martial DEF 11 / M.DEF +1. Einherjar's Vow (ask, once per round): while Flying, when an
 *                   ally in Crisis is targeted by an attack, stop Flying, take the attack (Protect redirect),
 *                   then a free 【Attack】 against the attacker.
 *   Valkyrie Circlet  pierce_miss_pct 75 (action-profile.js) + check_mod_weapon_spear +1.
 *   2pc Lance Mastery  weapon_keywords_spear "pierce" (every spear attack gains Pierce).
 *   3pc Valkyrie's Choice  Jump Landing damage → one ally in Crisis recovers that much HP.
 * Banner "Valkyrie's Descent" — "Feathers and Falling Stars" (+ Last Hope filler; authored separately).
 *
 * SEED-ONLY: fixed ids, flag valkyriesDescent. Gear skills: copy level "0" + "<Skill> SL+1" item effect.
 */

export const key = "2026-12-07-valkyries-descent";
export const description = "Valkyrie's Descent gacha set (Valkyrie Pike + Jump, Valkyrie Plate + Einherjar's Vow, Valkyrie Circlet, Lance Mastery 2pc, Valkyrie's Choice 3pc) + banner.";

const M = "fabula-ultima-companion";
const FLAG = "valkyriesDescent";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SK = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;
const SET_NAME = "Valkyrie's Descent";

const ID = {
  folder: "VkdFolder0000001", setParent: "5KFkUixjqI5c6PpK",
  pike: "VkdPike000000001", jump: "VkdJump000000001", land: "VkdJumpLand00001", pikePsv: "VkdPikePsv000001",
  aeJumping: "VkdJumpingAE0001", aeLanded: "VkdLandedAE00001", slJump: "VkdSLJump0000001", slLand: "VkdSLJumpLand001", slPikePsv: "VkdSLPikePsv0001",
  plate: "VkdPlate00000001", platePsv: "VkdPlatePsv00001", slPlate: "VkdSLPlatePsv001", plateDef: "VkdPlateDefAE001", plateMdef: "VkdPlateMdefAE01",
  circ: "VkdCirclet000001", aeCirc: "VkdCircletAE0001",
  set: "VkdSetDef0000001", t2: "VkdLanceMast0001", aeT2: "VkdLanceMastAE01", t3: "VkdValkChoice001",
  bannerFolder: "QGWhvmRAHt4ibvnG", bannerDonor: "HkC4WardenBanner", banner: "GachaBnrValkyri1",
};
const DONOR = { weapon: "2qhIJG9OTmyPYMFB", armor: "P8L1KkGNgdqvydZT", acc: "NHQNneNjKb1Je06v", setDoc: "CQ6Pq61KaMixQAjw", passive: "r5YlGxjwTfvpt5yM", carrier: "f3QKcoZ4HwrR607a", active: "f3QKcoZ4HwrR607a" };
const FILLER = { sword: "2NJdGZQYdJMBeGGV", suit: "tB1aPVmJEHhFU0ok", legs: "tSjnChD08DRG7Ox5" };
const IMG = {
  pike: `${FORGE}Item%20Icon/Valkyrie%20Connect/Valkyrie_Spear_%2528Sp.%2529_icon.webp`,
  plate: `${FORGE}Item%20Icon/Armor/FF%20Brave%20Exvius/Icon-Kain%2527s_Armor_%2528FFIV%2529.webp`,
  circ: `${FORGE}Item%20Icon/Fantasy%20Life%20I/Armor/Valkyrie_Helm.webp`,
  jump: `${SK}08_DRG/jump.png`, land: `${SK}08_DRG/stardiver.png`, vow: `${SK}01_PLD/intervention.png`, choice: `${SK}08_DRG/dragon_sight.png`, set: "icons/svg/item-bag.svg",
};
const T = { jumpMp: 10, landMult: 1.25, pierceMissPct: 75, spearAcc: 1 };

// ── Text ────────────────────────────────────────────────────────────────────
const B = (s) => `<strong>${s}</strong>`;
const ul = (...li) => `<ul>${li.map((t) => `<li><p>${t}</p></li>`).join("")}</ul>`;
const em = (t) => `<p><em>${t}</em></p>`;
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const FLYING = J("q6keqwDWUsEgSWDw", "Flying");
const PIERCE = J("2hNU23YLpCcZCCmf", "Pierce");
const CRISIS = J("GJevbCPM8cffm1QM", "Crisis");
const grantLine = (id, name) => `You may perform the skill 【💥<strong>@UUID[Item.${id}]{${name}}</strong>】`;
const TEXT = {
  pike: [grantLine(ID.jump, "Jump")],
  jump: [`You leap and gain ${FLYING} until the start of your next turn. Then you land: you stop ${FLYING} and perform a free <strong>【Attack】</strong> with this weapon against one creature. It gains ${PIERCE} and deals ${B("125%")} damage.`,
    `If you were already ${FLYING}, this ${FLYING} replaces it. If your ${FLYING} ends before then, you don't land this way.`, "You can't Jump on the turn you land."],
  land: [`Perform an attack with this weapon. It gains ${PIERCE} and deals ${B("125%")} damage.`],
  plate: [`Once per round, while you are ${FLYING}, when an ally in ${CRISIS} is targeted by an attack, you may stop ${FLYING} to become the target instead. Then perform a free <strong>【Attack】</strong> against the attacker.`],
  circ: [`Your attacks with ${PIERCE} deal ${B("75%")} damage on a miss instead of ${B("50%")}.`, `Your spear attacks gain ${B("+1")} Accuracy.`],
  t2: [`All your spear attacks gain ${PIERCE}.`],
  t3: [`When you land from Jump, one ally in ${CRISIS} recovers HP equal to the damage you dealt.`],
};
const SET_DESC = `<p><strong>【Set Bonus】</strong></p><p><strong>2 Piece</strong></p>${ul(...TEXT.t2)}<p><strong>3 Piece</strong></p>${ul(...TEXT.t3)}`;
const FLAVOR = {
  pike: em("Point it at the sky, and the sky remembers you."),
  plate: em("Silver wings that never learned to fold."),
  circ: em("The wings are for show. The fall is not."),
};

// ── Rows ────────────────────────────────────────────────────────────────────
const rc = (trigger, ref, extra = {}) => ({
  reaction_trigger: trigger, reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: ref,
  condition_formula: "", reaction_resource_filter: "", reaction_cause_filter: "", reaction_max_per_round: "", reaction_requires_weapon_used: false, ...extra,
});
const removeAe = (label, name, target = "self") => ({ effect_label: label, effect_kind: "remove_ae", ae_template_ref: name, include_persistent: true, target_ref: target, on_empty: "skip" });
const ref = (itemId, aeId) => `Item.${itemId}.ActiveEffect.${aeId}`;
const NO_DURATION = { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null };
const marker = (id, name, img, desc, flags) => ({
  _id: id, name, img, transfer: false, disabled: false, statuses: [], type: "base", system: { tags: [] }, sort: 0, tint: "#ffffff",
  changes: [], description: `<p>${desc}</p>`, origin: null, duration: NO_DURATION, flags: { [M]: { category: "Other", uncleansable: true, [FLAG]: name, ...flags } },
});

// Jump (on activate): Flying (library status, replace; safety lifetime ends at the end of your NEXT turn)
// + the Jumping marker. The landing removes both at your next turn start.
const JUMP_EFF = [
  { effect_label: "jp_root", effect_kind: "chain", chain_steps: "jp_fly, jp_mark" },
  { effect_label: "jp_fly", effect_kind: "apply_ae", ae_template_ref: "Flying", ae_duplicate_mode: "replace", ae_initial_charges: "2", ae_initial_charges_max: "2", ae_lifetime_mode: "target_turn_end", target_ref: "self" },
  { effect_label: "jp_mark", effect_kind: "apply_ae", ae_template_ref: ref(ID.jump, ID.aeJumping), ae_duplicate_mode: "replace", target_ref: "self" },
];
// Pike passive: the landing (turn start), the fizzle (Flying already gone), conflict-end cleanup.
const PIKE_RC = [
  rc("turn_start", "pk_land", { condition_formula: "AE_COUNT_JUMPING > 0 && AE_COUNT_FLYING > 0" }),
  rc("turn_start", "pk_fizzle", { condition_formula: "AE_COUNT_JUMPING > 0 && AE_COUNT_FLYING == 0" }),
  rc("conflict_end", "pk_clear", { reaction_source: "" }),
];
const PIKE_EFF = [
  { effect_label: "pk_land", effect_kind: "chain", chain_steps: "pk_unmark, pk_unfly, pk_landed, pk_strike" },
  removeAe("pk_unmark", "Jumping"),
  removeAe("pk_unfly", "Flying"),
  { effect_label: "pk_landed", effect_kind: "apply_ae", ae_template_ref: ref(ID.pikePsv, ID.aeLanded), ae_duplicate_mode: "replace",
    ae_initial_charges: "1", ae_initial_charges_max: "1", ae_lifetime_mode: "target_turn_end", target_ref: "self" },
  { effect_label: "pk_strike", effect_kind: "free_action", action_ref: "Jump Landing", source_label: "Jump" },
  removeAe("pk_fizzle", "Jumping"),
  { effect_label: "pk_clear", effect_kind: "chain", chain_steps: "pk_c1, pk_c2" },
  removeAe("pk_c1", "Jumping"),
  removeAe("pk_c2", "Landed"),
];

// Plate passive — Einherjar's Vow (Protect shape): redirect onto me, stop Flying, then a free Attack on the attacker.
const PLATE_RC = [rc("creature_targeted_by_action", "ev_root", {
  reaction_source: "ally", reaction_passive_mode: "ask", reaction_action_intent: "harmful", reaction_action_kind: "Attack",
  reaction_max_per_round: "1", condition_formula: "AE_COUNT_FLYING > 0 && TARGET_AE_COUNT_CRISIS > 0" })];
const PLATE_EFF = [
  { effect_label: "ev_root", effect_kind: "chain", chain_steps: "ev_redirect, ev_unfly, ev_unmark, ev_strike",
    menu_label: "Einherjar's Vow", menu_description: "Stop Flying and take the attack for your ally, then strike back." },
  { effect_label: "ev_redirect", effect_kind: "redirect_target", target_ref: "ev_incoming", destination_ref: "ev_self", rebuild_card: true, on_empty: "abort" },
  { effect_label: "ev_self", effect_kind: "targeting", candidate_source: "self", count: "1", mode: "exact", auto_confirm_when_obvious: true, skip_when_passive: true, iteration_mode: "together" },
  { effect_label: "ev_incoming", effect_kind: "targeting", candidate_source: "action_targets", count: "1", mode: "exact", exclude_self: true, auto_confirm_when_obvious: true, skip_when_passive: true, iteration_mode: "together" },
  removeAe("ev_unfly", "Flying"),
  removeAe("ev_unmark", "Jumping"),
  { effect_label: "ev_strike", effect_kind: "free_action", action_ref: "Attack", target_ref: "cause_actor", source_label: "Einherjar's Vow" },
];

// 3pc Valkyrie's Choice — Jump Landing damage → one ally in Crisis recovers that much HP.
const T3_RC = [rc("creature_deals_damage", "vc_root", { reaction_source_skill: "Jump Landing", reaction_max_per_round: "1", reaction_max_scope: "turn",
  condition_formula: "DAMAGE_IS_HP == 1 && DAMAGE_DEALT > 0" })];
const T3_EFF = [
  { effect_label: "vc_root", effect_kind: "chain", chain_steps: "vc_pick, vc_heal" },
  { effect_label: "vc_pick", effect_kind: "targeting", candidate_source: "combat", category: "ally", exclude_defeated: true, target_filter: "AE_COUNT_CRISIS > 0",
    mode: "exact", count: "1", skip_when_passive: false, auto_confirm_when_obvious: true, iteration_mode: "together", target_prompt: "Valkyrie's Choice: an ally in Crisis recovers HP" },
  { effect_label: "vc_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: "DAMAGE_DEALT", target_ref: "vc_pick", on_empty: "skip" },
];

// ── Helpers ─────────────────────────────────────────────────────────────────
const slugOf = (name) => String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const slAe = (id, skillName, img) => ({
  _id: id, name: `${skillName} SL+1`, img, type: "base", system: {}, transfer: true, disabled: false, statuses: [], sort: 0, tint: "#ffffff",
  changes: [{ key: `flags.${M}.skill_level_bonus_${slugOf(skillName)}`, mode: 2, value: "${isEquipped ? 1 : 0}$", priority: null }],
  duration: NO_DURATION, description: "", origin: null, flags: { [M]: { hidden: true, gearSkillGrant: true } },
});
const gearAe = (id, name, img, changes, desc) => ({
  _id: id, name, img, type: "base", system: {}, transfer: true, disabled: false, statuses: [], sort: 0, tint: "#ffffff",
  changes, duration: NO_DURATION, description: `<p>${desc}</p>`, origin: null, flags: { [M]: { [FLAG]: "gear" } },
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
  out.push("+ folder Valkyrie's Descent");
}

async function createPieces(out) {
  const jumpText = ul(...TEXT.jump);
  const landText = ul(...TEXT.land);
  await createIfMissing(cloneItem(DONOR.weapon, { id: ID.pike, name: "Valkyrie Pike", img: IMG.pike,
    effects: [slAe(ID.slJump, "Jump", IMG.jump), slAe(ID.slLand, "Jump Landing", IMG.land), slAe(ID.slPikePsv, "Valkyrie Pike (Passive)", IMG.pike)],
    props: {
      ...GEAR, item_type: "weapon", category: "Spear", rolled_atr1: "DEX", rolled_atr2: "MIG", check_bonus: "1", damage_bonus: "12", type_damage: "Physical",
      hand_slots: "Two-handed", weapon_range: "Melee", isMartial: true, skill_target: "One Enemy", action_keywords: "", item_cost: "3200",
      description: ul(...TEXT.pike), flavor_text: FLAVOR.pike,
      item_skill_active: { [ID.jump]: { id: "${item.id}", name: "Jump", skill_cost: `${T.jumpMp} MP`, skill_description: jumpText, skill_maxLevel: 1, uuid: `Item.${ID.jump}` } },
      related_item_list: { [ID.jump]: { id: "${item.id}", name: "Jump", related_item_description: jumpText, uuid: `Item.${ID.jump}` } },
    } }), out, "Valkyrie Pike");
  await createIfMissing(cloneItem(DONOR.active, { id: ID.jump, name: "Jump", container: ID.pike, img: IMG.jump,
    effects: [marker(ID.aeJumping, "Jumping", IMG.jump, "Airborne from Jump: you land at the start of your next turn.", {})],
    props: {
      ...BLANK_SKILL, skill_type: "Active", action_command: "skill", cost: `${T.jumpMp} MP`, skill_target: "Self", duration: "Until the start of your next turn", skill_range: "",
      isCheck: false, rolled_atr1: "-", rolled_atr2: "-", defense_target_type: "", action_keywords: "", attack_with_carrier: false, level: "0", max_level: 1,
      availability_formula: "AE_COUNT_LANDED == 0", availability_reason: "You can't Jump on the turn you land",
      on_activate_effect_ref: "jp_root", effect_table: table(JUMP_EFF),
      description: jumpText,
      skill_description: `<p><strong>Cost:</strong> ${T.jumpMp} MP</p><p><strong>Target:</strong> Self</p><p><strong>Duration:</strong> Until the start of your next turn</p>${jumpText}`,
    } }), out, "Jump");
  await createIfMissing(cloneItem(DONOR.carrier, { id: ID.land, name: "Jump Landing", container: ID.pike, img: IMG.land,
    flags: { carrierAttack: { damageMult: T.landMult } },
    props: {
      ...BLANK_SKILL, skill_type: "Active", action_command: "skill", cost: "", skill_target: "", duration: "Instantaneous", skill_range: "",
      isCheck: true, rolled_atr1: "DEX", rolled_atr2: "MIG", defense_target_type: "def", action_keywords: "pierce", attack_with_carrier: true,
      menu_hidden: true, level: "0", max_level: 1, on_activate_effect_ref: "", effect_table: {},
      description: landText, skill_description: landText,
    } }), out, "Jump Landing");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.pikePsv, name: "Valkyrie Pike (Passive)", container: ID.pike, img: IMG.pike,
    effects: [marker(ID.aeLanded, "Landed", IMG.land, "You landed from Jump this turn: you can't Jump again until your next turn.", {})],
    props: passiveProps(PIKE_RC, PIKE_EFF, ["At the start of your turn after Jump, you land and perform the landing attack."]) }), out, "Valkyrie Pike (Passive)");

  await createIfMissing(cloneItem(DONOR.armor, { id: ID.plate, name: "Valkyrie Plate", img: IMG.plate,
    effects: [...armorAes(DONOR.armor, { def: ID.plateDef, mdef: ID.plateMdef }), slAe(ID.slPlate, "Valkyrie Plate (Passive)", IMG.plate)],
    props: { ...GEAR, item_type: "armor", isMartial: true, item_baseDef: "11", item_baseMdef: "1", item_def_bonus: "0", item_mdef_bonus: "0", item_cost: "2800",
      description: ul(...TEXT.plate), flavor_text: FLAVOR.plate } }), out, "Valkyrie Plate");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.platePsv, name: "Valkyrie Plate (Passive)", container: ID.plate, img: IMG.vow,
    props: passiveProps(PLATE_RC, PLATE_EFF, TEXT.plate) }), out, "Valkyrie Plate (Passive)");

  await createIfMissing(cloneItem(DONOR.acc, { id: ID.circ, name: "Valkyrie Circlet", img: IMG.circ,
    effects: [gearAe(ID.aeCirc, "Valkyrie Circlet — Piercing Eye", IMG.circ, [
      { key: `flags.${M}.pierce_miss_pct`, mode: 5, priority: 20, value: String(T.pierceMissPct) },
      { key: "check_mod_weapon_spear", mode: 2, priority: 20, value: String(T.spearAcc) },
    ], "Pierce misses deal 75% damage; spear attacks +1 Accuracy.")],
    props: { ...GEAR, item_type: "accessory", item_cost: "2000", description: ul(...TEXT.circ), flavor_text: FLAVOR.circ } }), out, "Valkyrie Circlet");
}

async function createSet(out) {
  await createIfMissing(cloneItem(DONOR.setDoc, { id: ID.set, name: `${SET_NAME} — Equipment Set`, img: IMG.set,
    effects: [gearAe(ID.aeT2, "Valkyrie's Descent: Lance Mastery", IMG.pike, [{ key: `flags.${M}.weapon_keywords_spear`, mode: 5, priority: 20, value: "pierce" }], "All your spear attacks gain Pierce.")],
    props: {
      isSet: false, set_name: SET_NAME, set_bonus_table: table([
        { pieces: "2", bonus_label: "All your spear attacks gain Pierce", bonus_ae_ref: "Valkyrie's Descent: Lance Mastery", bonus_skill_ref: "" },
        { pieces: "3", bonus_label: "Jump landing heals an ally in Crisis", bonus_ae_ref: "", bonus_skill_ref: "Valkyrie's Choice" },
      ]) } }), out, "Valkyrie's Descent — Equipment Set");
  await createIfMissing(cloneItem(DONOR.passive, { id: ID.t3, name: "Valkyrie's Choice", container: ID.set, img: IMG.choice,
    props: passiveProps(T3_RC, T3_EFF, TEXT.t3) }), out, "3-Piece Valkyrie's Choice");
}

// Last Hope (filler) → Rare. Its text-only lines are NOT authored here (user decision pending, 12-07 report).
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
  await fillerRare(out);
  await createBanner(out, { id: ID.banner, name: SET_NAME, epithet: "Feathers and Falling Stars", mainSet: SET_NAME,
    pieceIds: [ID.pike, ID.plate, ID.circ, FILLER.sword, FILLER.suit, FILLER.legs] });
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
