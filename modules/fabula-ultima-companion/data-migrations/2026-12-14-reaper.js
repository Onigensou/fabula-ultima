/**
 * Migration: 2026-12-14-reaper  (Reaper custom class: every skill + both Heroics automated)
 * ---------------------------------------------------------------------------
 * Class page R4 (https://claude.ai/artifact/XJGifmD8Y3xE9i9Zdg7354) + animations a1a16b00 v4, all approved; build approved
 * by the user 2026-12-14 ("go ahead and implement and push").
 *   Soulkeeper's Rite   Collected Soul clock (6, kept between conflicts): every creature you reduce to 0 HP fills 1.
 *   Tempered Soul       each SL: one pick (Arcane/Heavy attacks · Offensive Spells · Skills) deals your Souls as extra damage.
 *   Cross Reaping       a kill → a free attack (no Multi from any source, HR 0), up to SL times per turn.
 *   Soul Eater          a kill → SL × 5 MP.   Trail of Death: Spiritism (ritual-const), text only here.
 *   Beyond Death (H)    at 0 HP, spend 6 Souls: stand at 1 HP, +1 turn, no healing; a non-undead kill → Crisis HP;
 *                       after your next turn you fall (ask on KO).
 *   Keeper of the Dead (H)  1 Lost Soul on the enemy side at conflict start (ask); action, 30 MP: Keeper's SL Lost Souls (max 3).
 *   Dirges (skill_tags "dirge", cost = consume_charge collected_soul):
 *     Gallow 2 (free attack, Execute, Dark) · Scythe 3 (Doom, or countdown −1) · Cleaver 3 (free attack, Multi 3, Dark, +13)
 *     Harvest Moon 1 (HR+15/20/30 Dark; a non-undead kill fills 2 more) · Soul Strike 1 (HR+5/10/15 Dark, magic; then a free Dirge)
 *     Rest in Peace 3 (HR+40/55/75 Dark, Benign) · Death's Shadow 6 (HR+100/140/190 Dark; a kill → the others Frightened)
 *     Corpse Explosion 1 (only right after you reduce an enemy to 0 HP, once per turn: 15/25/35 Dark to every enemy)
 *     Soul Conversion 3 (Shield 40/60/90) · Twilight Requiem 6 (KO'd allies back at full HP, Zombie for the scene)
 *   Animations: module-borne (scripts/reaper/reaper-anims.js) via flags.animSolo { family: "reaper", move, turn }.
 *   Lost Soul actor (Dark Soul's look, 1 HP, undead, no turns, flag noSideWipe), the 4 keyword journals,
 *   Doom IM on every Elite / Champion / boss monster (the round 1 monster rule), the data fixes from the page's audit.
 * Applies to the world masters, the Reaper class sheet's copies and any other copy (Zarg's Cross Reaping): every item
 * named like a Reaper skill whose uniqueId is a master or whose class reads Reaper. SEED-ONLY: a copy already carrying
 * the rpr_ rows is left alone. The level of a copy is never touched (Keeper's max_level becomes 3).
 */
export const key = "2026-12-14-reaper";
export const description = "Reaper class: Collected Soul clock, all skills + Heroics automated (Dirges, Cross Reaping, Beyond Death, Keeper of the Dead), Lost Soul summon, keywords, Doom IM on elites/champions/bosses.";

const M = "fabula-ultima-companion";
const FLAG = "reaper";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const RPR = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/RPR/`;
const ICON = { soul: `${RPR}arcane_circle.png`, beyond: `${RPR}enshroud.png`, dirge: `${RPR}enshroud.png`, lost: `${RPR}whorl_of_death.png`, temper: `${RPR}tempered_soul.png` };

const ID = {
  lostSoul: "RprLostSoulAct01", donorSoul: "RSJgsnKyUcVICLpn",
  aeSoul: "RprCollSoulAE001", aeBeyond: "RprBeyondDthAE01", aeTW: "RprTemperWpnAE01", aeTS: "RprTemperSplAE01", aeTK: "RprTemperSklAE01",
  jSoul: "RprCollSoulKwd01", jSoulP: "RprCollSoulPage1", jDirge: "RprDirgeKwd00001", jDirgeP: "RprDirgePage0001",
  jBeyond: "RprBeyondDthKw01", jBeyondP: "RprBeyondDthPg01", jLost: "RprLostSoulKwd01", jLostP: "RprLostSoulPage1",
};
// world masters (ids from the 12-14 audit); Soul Eater has two
const MASTER = {
  rite: ["uVzENlp8IxhPNE75"], temper: ["ueXM3rkOpzD5hBKq"], cross: ["wrPDxj4nxYTw0qvc"], eater: ["1qZYQN596w9F4YtT", "nr044GpCO2k5ioOs"],
  trail: ["8jDDFcIUcR6q41Ow"], beyond: ["5SjSymHIxL2Ry6tM"], keeper: ["ToGH9jvk799CBOiG"],
  gallow: ["RWlKlX7OxbhvhKra"], scythe: ["4Zej9Ip5Sjjp3zUu"], cleaver: ["TC9KKOXUiy2ZNs9x"], harvest: ["EEoOIG5jz2C5nvrU"], strike: ["f5oj8XMGXDUBboFP"],
  rip: ["moGoIJrb4sZYgvJi"], shadow: ["AbKdrta42H98h5ES"], corpse: ["6pz9dnHgIYwPvJxW"], convert: ["fRGcZSraJ5IznPgU"], requiem: ["MPC3YFZXWrQKthVr"],
};
const NAMES = {
  rite: "Soulkeeper's Rite", temper: "Tempered Soul", cross: "Cross Reaping", eater: "Soul Eater", trail: "Trail of Death", beyond: "Beyond Death",
  keeper: "Keeper of the Dead", gallow: "Executioner's Gallow", scythe: "Reaper's Scythe", cleaver: "Spirit Cleaver", harvest: "Harvest Moon",
  strike: "Soul Strike", rip: "Rest in Peace", shadow: "Death's Shadow", corpse: "Corpse Explosion", convert: "Soul Conversion", requiem: "Twilight Requiem",
};
const T = { cap: 6, tierLv: [30, 40] };

// ── Text (Genshin style; keywords/statuses LINKED, their rules live in the hover) ─────────
const B = (s) => `<strong>${s}</strong>`;
const ul = (...li) => `<ul>${li.map((t) => `<li><p>${t}</p></li>`).join("")}</ul>`;
const table = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const DARK = `<a class="content-link" data-uuid="Item.vKU8UYT6DBhgOjtE" data-id="vKU8UYT6DBhgOjtE" data-type="Item">Dark</a>`;
const SOUL = J(ID.jSoul, "Collected Soul"), SOULS = J(ID.jSoul, "Collected Souls"), DIRGE = J(ID.jDirge, "Reaper's Dirge");
const BEYOND = J(ID.jBeyond, "Beyond Death"), LOST = J(ID.jLost, "Lost Soul"), LOSTS = J(ID.jLost, "Lost Souls");
const DOOM = J("Do0VLf6wW9uCSLwD", "Doom"), ZOMBIE = J("RZIAnKw95vY6yh2W", "Zombie"), FRIGHT = J("TOF8epes1eGHwx5J", "Frightened");
const EXECUTE = J("KHCaZjNmClkp7yfM", "Execute"), BENIGN = J("N1c190b6J1kKS6Vf", "Benign"), SHIELD = J("wrw2ENSwzCBjztvt", "Shield");
const enh = (what, b, c, pre = "") => [`Skill Enhancement Lv. 30 ― ${what} becomes ${B(`【${pre}${b}】`)}.`, `Skill Enhancement Lv. 40 ― ${what} becomes ${B(`【${pre}${c}】`)}.`];
const TEXT = {
  rite: [`Gain a ${B(T.cap)}-section ${SOUL} clock.`, "When you reduce a creature to 0 HP, fill 1 section.", `Each SL: learn one ${DIRGE}.`],
  temper: ["Each SL: choose one. Each can be chosen once.", `Attacks with Arcane or Heavy weapons deal ${B("【your Collected Souls】")} extra damage.`,
    `Offensive Spells deal ${B("【your Collected Souls】")} extra damage.`, `Skills deal ${B("【your Collected Souls】")} extra damage.`],
  cross: ["When you reduce a creature to 0 HP, perform a free attack. It cannot gain Multi, and its High Roll counts as 0.", `Up to ${B("【SL】")} times per turn.`],
  eater: [`When you reduce a creature to 0 HP, recover ${B("【SL × 5】")} MP.`],
  trail: ["You can perform Spiritism Rituals, including Speak with the Dead. A hostile spirit may refuse to appear.", `${B("+【SL】")} to checks that gather information from dead bodies.`],
  beyond: [`When you fall to 0 HP, you may spend ${B("6")} ${SOULS} to gain ${BEYOND}.`],
  keeper: [`At the start of each conflict, you may summon ${B("1")} ${LOST} on the enemy side.`, `As an action, you may spend ${B("【30】")} MP to summon ${LOSTS} equal to this skill's SL (up to ${B("3")}) on the enemy side.`],
  gallow: [`Perform a free attack. It gains ${EXECUTE} and deals ${DARK} damage.`],
  scythe: [`Inflicts ${DOOM}. If the target already has ${DOOM}, its countdown drops by 1 instead.`],
  cleaver: [`Perform a free attack with Multi ${B("3")}. It deals ${DARK} damage and ${B("【13】")} extra damage.`],
  harvest: [`Deals ${B("【HR + 15】")} ${DARK} damage.`, "If this reduces a non-undead creature to 0 HP, fill 2 more sections.", ...enh("Damage", 20, 30, "HR + ")],
  strike: [`Fires a departed soul. Deals ${B("【HR + 5】")} ${DARK} damage.`, `Then perform another ${DIRGE} as a free action. It can't be Soul Strike.`, ...enh("Damage", 10, 15, "HR + ")],
  rip: [`Deals ${B("【HR + 40】")} ${DARK} damage. ${BENIGN}.`, ...enh("Damage", 55, 75, "HR + ")],
  shadow: [`Unleashes death itself. Deals ${B("【HR + 100】")} ${DARK} damage.`, `If this reduces the target to 0 HP, all other enemies become ${FRIGHT}.`, ...enh("Damage", 140, 190, "HR + ")],
  corpse: [`When you reduce an enemy to 0 HP, you may perform this as a free action. Deals ${B("【15】")} ${DARK} damage to all enemies.`, "Once per turn.", ...enh("Damage", 25, 35)],
  convert: [`Gain ${B("【40】")} ${SHIELD}.`, ...enh("Shield", 60, 90)],
  requiem: [`Revives all KO'd allies at full HP. They become ${ZOMBIE} until the end of the scene.`],
};
const KW = {
  soul: ul(`Fill 1 section when you reduce a creature to 0 HP. Max ${B(T.cap)}.`, `Spent by ${B("Reaper's Dirges")}. Kept between conflicts.`),
  dirge: ul(`The Reaper's Soul techniques. Each one costs ${B("Collected Souls")}.`, `Learn one each time you gain a level of ${B("Soulkeeper's Rite")}.`),
  beyond: ul(`You stand at ${B("1")} HP and gain ${B("1")} extra turn.`, "You can't recover HP.", "When you reduce a non-undead creature to 0 HP, your HP becomes your Crisis score and this ends.", "Ends after your next turn, and you fall to 0 HP."),
  lost: ul(`An undead spirit on the enemy side. ${B("1")} HP. Takes no turns.`, "When it falls, it counts as a creature you reduced to 0 HP."),
};

// ── Rows ────────────────────────────────────────────────────────────────────
const rc = (trigger, ref, extra = {}) => ({
  reaction_trigger: trigger, reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: ref,
  condition_formula: "", reaction_resource_filter: "", reaction_cause_filter: "", reaction_max_per_round: "", reaction_requires_weapon_used: false, ...extra,
});
const KILL = "CAUSE_IS_SELF == 1 && SUBJECT_IS_SELF == 0";
const SOUL_TPL = "Collected Soul";
const soulRows = (p, n) => [
  { effect_label: `${p}_souls`, effect_kind: "chain", chain_steps: `${p}_soul_add, ${p}_soul_new` },
  // add first: consecutive apply_ae rows batch, so the create comes last (Gearwright heatRows note)
  { effect_label: `${p}_soul_add`, effect_kind: "adjust_charges", condition_formula: "AE_COUNT_COLLECTED_SOUL > 0", charge_ae_name: SOUL_TPL,
    charge_operation: "add", charge_amount: String(n), charge_max: String(T.cap), target_ref: "self" },
  { effect_label: `${p}_soul_new`, effect_kind: "apply_ae", condition_formula: "AE_COUNT_COLLECTED_SOUL == 0", ae_template_ref: SOUL_TPL,
    ae_duplicate_mode: "replace", ae_initial_charges: String(n), ae_initial_charges_max: String(T.cap), target_ref: "self" },
];
const pay = (p, n) => ({ effect_label: `${p}_pay`, effect_kind: "consume_charge", charge_key: "collected_soul", count: String(n), on_empty: "abort", target_ref: "self" });
const anim = (p, skill, move, target = "") => ({ effect_label: `${p}_anim`, effect_kind: "play_animation", action_ref: `${skill}#${move}`, ...(target ? { target_ref: target } : {}) });
const enemiesAll = (label, { alive = true } = {}) => ({ effect_label: label, effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all",
  exclude_defeated: alive, ...(alive ? { target_filter: "CUR_HP > 0" } : {}), allow_empty: true, auto_confirm_when_obvious: true });
const tier = (a, b, c) => `${a} + (CHAR_LEVEL >= 30) * ${b - a} + (CHAR_LEVEL >= 40) * ${c - b}`;
const casterTier = (a, b, c) => `${a} + (CASTER_LEVEL >= 30) * ${b - a} + (CASTER_LEVEL >= 40) * ${c - b}`;

// Soulkeeper's Rite: every creature you reduce to 0 HP fills 1; the clock shows from the first conflict on.
const RITE = {
  rc: [rc("creature_defeated", "rt_gain", { reaction_source: "", condition_formula: KILL }),
    rc("conflict_start", "rt_seed", { reaction_source: "", condition_formula: "AE_COUNT_COLLECTED_SOUL == 0" })],
  eff: [{ effect_label: "rt_gain", effect_kind: "chain", chain_steps: "rt_souls, rt_anim" }, ...soulRows("rt", 1),
    anim("rt", NAMES.rite, "soulgain", "trigger_subject"),
    { effect_label: "rt_seed", effect_kind: "apply_ae", ae_template_ref: SOUL_TPL, ae_duplicate_mode: "skip", ae_initial_charges: "0", ae_initial_charges_max: String(T.cap), target_ref: "self" }],
};
// Tempered Soul: a pick per SL at the next conflict start (each once); the picks are hidden markers that stay.
const TW = "AE_COUNT_TEMPERED_WEAPONS", TS = "AE_COUNT_TEMPERED_SPELLS", TK = "AE_COUNT_TEMPERED_SKILLS", PICKS = `(${TW} + ${TS} + ${TK})`;
const tsApply = (label, name) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: name, ae_duplicate_mode: "skip", target_ref: "self" });
const tsMenu = (label, cond, opts) => ({ effect_label: label, effect_kind: "open_action_menu", condition_formula: `${cond} && ${PICKS} < SL`, on_condition_fail: "skip",
  menu_title: "Tempered Soul", menu_subtitle: "Choose what your Collected Souls empower. Each can be chosen once.",
  menu_option_labels: opts.map((o) => o[0]).join("|"), menu_option_refs: opts.map((o) => o[1]).join(", "), menu_pick_count: "1" });
const O_W = ["Arcane and Heavy weapon attacks", "ts_w"], O_S = ["Offensive Spells", "ts_s"], O_K = ["Skills", "ts_k"];
const TEMPER = {
  rc: [rc("conflict_start", "ts_go", { reaction_source: "", condition_formula: `${PICKS} < SL` }),
    rc("creature_will_deal_damage", "ts_dmg", { reaction_passive_mode: "on", condition_formula: `${TW} > 0 && ACTION_IS_ATTACK == 1 && (USED_WEAPON_CATEGORY_IS_ARCANE == 1 || USED_WEAPON_CATEGORY_IS_HEAVY == 1) && DAMAGE_IS_HP == 1 && AE_CHARGES_COLLECTED_SOUL > 0` }),
    rc("creature_will_deal_damage", "ts_dmg", { reaction_passive_mode: "on", condition_formula: `${TS} > 0 && ACTION_IS_OFFENSIVE_SPELL == 1 && DAMAGE_IS_HP == 1 && AE_CHARGES_COLLECTED_SOUL > 0` }),
    rc("creature_will_deal_damage", "ts_dmg", { reaction_passive_mode: "on", condition_formula: `${TK} > 0 && ACTION_IS_SKILL == 1 && ACTION_IS_OFFENSIVE_SPELL == 0 && DAMAGE_IS_HP == 1 && AE_CHARGES_COLLECTED_SOUL > 0` })],
  eff: [
    { effect_label: "ts_go", effect_kind: "chain", chain_steps: "ts_m3, ts_mSK, ts_mWK, ts_mWS, ts_lW, ts_lS, ts_lK" },
    tsMenu("ts_m3", `${PICKS} == 0`, [O_W, O_S, O_K]),
    tsMenu("ts_mSK", `${TW} == 1 && ${TS} == 0 && ${TK} == 0`, [O_S, O_K]),
    tsMenu("ts_mWK", `${TS} == 1 && ${TW} == 0 && ${TK} == 0`, [O_W, O_K]),
    tsMenu("ts_mWS", `${TK} == 1 && ${TW} == 0 && ${TS} == 0`, [O_W, O_S]),
    { ...tsApply("ts_lW", "Tempered Weapons"), condition_formula: `${TW} == 0 && ${PICKS} == 2 && ${PICKS} < SL`, on_condition_fail: "skip" },
    { ...tsApply("ts_lS", "Tempered Spells"), condition_formula: `${TS} == 0 && ${PICKS} == 2 && ${PICKS} < SL`, on_condition_fail: "skip" },
    { ...tsApply("ts_lK", "Tempered Skills"), condition_formula: `${TK} == 0 && ${PICKS} == 2 && ${PICKS} < SL`, on_condition_fail: "skip" },
    tsApply("ts_w", "Tempered Weapons"), tsApply("ts_s", "Tempered Spells"), tsApply("ts_k", "Tempered Skills"),
    { effect_label: "ts_dmg", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "add", damage_amount: "AE_CHARGES_COLLECTED_SOUL" },
  ],
};
// Cross Reaping: a kill → a free attack, no Multi, HR 0; up to SL per turn ("SL" = the copy's own level).
const CROSS = {
  rc: [rc("creature_defeated", "cr_go", { reaction_source: "", reaction_passive_mode: "ask", condition_formula: KILL, reaction_max_per_round: "SL", reaction_max_scope: "turn" })],
  eff: [{ effect_label: "cr_go", effect_kind: "chain", chain_steps: "cr_anim, cr_atk" }, anim("cr", NAMES.cross, "crossreap"),
    { effect_label: "cr_atk", effect_kind: "free_action", action_ref: "Attack", free_hr_as_zero: true, free_no_multi: true }],
};
const EATER = {
  rc: [rc("creature_defeated", "se_mp", { reaction_source: "", condition_formula: KILL })],
  eff: [{ effect_label: "se_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: "SL * 5", target_ref: "self" }],
};
// Beyond Death: ask on KO; stand at 1 HP (hp_floor), no healing, +1 turn; 2 of your turns, then you fall; a non-undead kill → Crisis HP.
const BEYOND_RC = [
  rc("creature_knocked_out", "bd_go", { reaction_passive_mode: "ask", condition_formula: "AE_CHARGES_COLLECTED_SOUL >= 6 && AE_COUNT_BEYOND_DEATH == 0" }),
  rc("turn_end", "bd_tick", { condition_formula: "AE_COUNT_BEYOND_DEATH > 0" }),
  rc("creature_defeated", "bd_save", { reaction_source: "", condition_formula: `${KILL} && AE_COUNT_BEYOND_DEATH > 0 && TARGET_SPECIES_IS_UNDEAD == 0` }),
];
const BEYOND_EFF = [
  { effect_label: "bd_go", effect_kind: "chain", chain_steps: "bd_pay, bd_anim, bd_up, bd_state, bd_turn" }, pay("bd", 6), anim("bd", NAMES.beyond, "beyond"),
  { effect_label: "bd_up", effect_kind: "set_resource", grant_resource: "hp", grant_amount: "1", target_ref: "self" },
  { effect_label: "bd_state", effect_kind: "apply_ae", ae_template_ref: "Beyond Death", ae_duplicate_mode: "replace", ae_initial_charges: "2", ae_initial_charges_max: "2", target_ref: "self" },
  { effect_label: "bd_turn", effect_kind: "modify_turns", turns_delta: "1", turns_floor: "0", target_ref: "self" },
  { effect_label: "bd_tick", effect_kind: "chain", chain_steps: "bd_dec, bd_off, bd_fall" },
  { effect_label: "bd_dec", effect_kind: "adjust_charges", charge_ae_name: "Beyond Death", charge_operation: "subtract", charge_amount: "1", target_ref: "self" },
  { effect_label: "bd_off", effect_kind: "remove_ae", ae_template_ref: "Beyond Death", include_persistent: true, target_ref: "self", condition_formula: "AE_CHARGES_BEYOND_DEATH <= 0", on_condition_fail: "skip" },
  { effect_label: "bd_fall", effect_kind: "deal_damage", damage_element: "physical", damage_amount: "CUR_HP + 9999", damage_ignore_affinity: true, damage_cause: "damage", attacker_name: "Beyond Death",
    target_ref: "self", condition_formula: "AE_COUNT_BEYOND_DEATH == 0", on_condition_fail: "skip" },
  { effect_label: "bd_save", effect_kind: "chain", chain_steps: "bd_off2, bd_crisis" },
  { effect_label: "bd_off2", effect_kind: "remove_ae", ae_template_ref: "Beyond Death", include_persistent: true, target_ref: "self" },
  { effect_label: "bd_crisis", effect_kind: "set_resource", grant_resource: "hp", grant_amount: "floor(MAX_HP / 2)", target_ref: "self" },
];
// Keeper of the Dead: conflict start (ask) 1 Lost Soul; action (30 MP, the item's cost) = Keeper's SL of them (max 3).
const lostRow = (label, n, cond = "") => ({ effect_label: label, effect_kind: "summon", summon_actor: `Actor.${ID.lostSoul}`, summon_count: String(n), summon_side: "enemy",
  summon_at: "formation", summon_turns_per_round: "0", summon_act_this_round: "false", summon_overrides: JSON.stringify({ max_hp: "1", current_hp: "1" }),
  ...(cond ? { condition_formula: cond, on_condition_fail: "skip" } : {}) });
const KEEPER = {
  rc: [rc("conflict_start", "kp_start", { reaction_source: "", reaction_passive_mode: "ask" })],
  eff: [
    { effect_label: "kp_start", effect_kind: "chain", chain_steps: "kp_s0, kp_a0" }, lostRow("kp_s0", 1), { ...anim("kp", NAMES.keeper, "keeper_start", "kp_foes"), effect_label: "kp_a0" },
    { effect_label: "kp_go", effect_kind: "chain", chain_steps: "kp_s1, kp_s2, kp_s3, kp_a1" },
    lostRow("kp_s1", 1, "SL <= 1"), lostRow("kp_s2", 2, "SL == 2"), lostRow("kp_s3", 3, "SL >= 3"),
    { ...anim("kp", NAMES.keeper, "keeper", "kp_foes"), effect_label: "kp_a1" }, enemiesAll("kp_foes"),
  ],
};

// ── Dirges ──────────────────────────────────────────────────────────────────
const NOT_STRIKE = NAMES.strike;
const DIRGES = {
  gallow: { cost: 2, props: { skill_target: "Self", isCheck: false }, turn: "none", move: "gallow",
    eff: [{ effect_label: "ga_go", effect_kind: "chain", chain_steps: "ga_pay, ga_atk" }, pay("ga", 2),
      { effect_label: "ga_atk", effect_kind: "free_action", action_ref: "Attack", element_override: "dark", free_action_keywords: "execute", free_anim_ref: "self#gallow" }], on: "ga_go" },
  cleaver: { cost: 3, props: { skill_target: "Self", isCheck: false }, turn: "none", move: "cleaver",
    eff: [{ effect_label: "cl_go", effect_kind: "chain", chain_steps: "cl_pay, cl_atk" }, pay("cl", 3),
      { effect_label: "cl_atk", effect_kind: "free_action", action_ref: "Attack", element_override: "dark", free_multi: "3", damage_bonus_formula: "13", free_anim_ref: "self#cleaver" }], on: "cl_go" },
  scythe: { cost: 3, props: { skill_target: "One creature", isCheck: false }, turn: "scythe", move: "scythe",
    eff: [{ effect_label: "sc_go", effect_kind: "chain", chain_steps: "sc_pay, sc_shorten, sc_floor, sc_doom" }, pay("sc", 3),
      { effect_label: "sc_doomed", effect_kind: "targeting", candidate_source: "action_targets", mode: "all", target_filter: "AE_COUNT_DOOMED > 0", allow_empty: true, auto_confirm_when_obvious: true },
      { effect_label: "sc_fresh", effect_kind: "targeting", candidate_source: "action_targets", mode: "all", target_filter: "AE_COUNT_DOOMED == 0", allow_empty: true, auto_confirm_when_obvious: true },
      { effect_label: "sc_shorten", effect_kind: "adjust_charges", charge_ae_name: "Doomed", charge_operation: "subtract", charge_amount: "1", target_ref: "sc_doomed", on_empty: "skip" },
      { effect_label: "sc_floor", effect_kind: "adjust_charges", charge_ae_name: "Doomed", charge_operation: "floor", charge_amount: "1", target_ref: "sc_doomed", on_empty: "skip" },
      { effect_label: "sc_doom", effect_kind: "apply_ae", ae_template_ref: "Doomed", ae_duplicate_mode: "replace_same_status", target_ref: "sc_fresh", on_empty: "skip" }], on: "sc_go" },
  harvest: { cost: 1, props: { skill_target: "One creature", isCheck: true, check_bonus: "0", damage_bonus: tier(15, 20, 30), type_damage: "Dark", rolled_atr1: "MIG", rolled_atr2: "WLP" }, turn: "harvest", move: "harvest",
    rc: [rc("creature_deals_damage", "hv_souls", { reaction_source_skill: NAMES.harvest, condition_formula: "TARGET_CURRENT_HP <= 0 && DAMAGE_IS_HP == 1 && TARGET_SPECIES_IS_UNDEAD == 0" })],
    eff: [pay("hv", 1), ...soulRows("hv", 2)], on: "hv_pay" },
  strike: { cost: 1, props: { skill_target: "One creature", isCheck: true, check_bonus: "0", damage_bonus: tier(5, 10, 15), type_damage: "Dark", rolled_atr1: "INS", rolled_atr2: "WLP", defense_target_type: "mdef" }, turn: "strike", move: "strike",
    // the free Dirge is queued behind the strike (free_action grants wait for the current action), as Gallow's attack
    eff: [{ effect_label: "st_go", effect_kind: "chain", chain_steps: "st_pay, st_free" }, pay("st", 1), { effect_label: "st_free", effect_kind: "free_action", action_ref: "Skill", allowed_skill_refs: "tag:dirge", exclude_skill_refs: `${NOT_STRIKE}, ${NAMES.corpse}` }], on: "st_go" },
  rip: { cost: 3, props: { skill_target: "One creature", isCheck: true, check_bonus: "0", damage_bonus: tier(40, 55, 75), type_damage: "Dark", rolled_atr1: "INS", rolled_atr2: "WLP", action_keywords: "benign" }, turn: "rip", move: "rip",
    eff: [pay("rp", 3)], on: "rp_pay" },
  shadow: { cost: 6, props: { skill_target: "One creature", isCheck: true, check_bonus: "0", damage_bonus: tier(100, 140, 190), type_damage: "Dark", rolled_atr1: "MIG", rolled_atr2: "WLP" }, turn: "shadow", move: "shadow",
    rc: [rc("creature_deals_damage", "sh_fear", { reaction_source_skill: NAMES.shadow, condition_formula: "TARGET_CURRENT_HP <= 0 && DAMAGE_IS_HP == 1", reaction_max_per_round: "1", reaction_max_scope: "action" })],
    eff: [pay("sh", 6), { effect_label: "sh_fear", effect_kind: "apply_ae", ae_template_ref: "Frightened", ae_duplicate_mode: "skip", target_ref: "sh_others", on_empty: "skip" }, enemiesAll("sh_others")], on: "sh_pay" },
  corpse: { cost: 1, props: { skill_target: "All enemies", isCheck: false, availability_formula: "0", availability_reason: "Only right after you reduce an enemy to 0 HP" }, turn: "none", move: "corpse",
    rc: [rc("creature_defeated", "ce_go", { reaction_source: "", reaction_passive_mode: "ask", reaction_max_per_round: "1", reaction_max_scope: "turn",
      condition_formula: `${KILL} && SUBJECT_IS_ENEMY == 1 && AE_CHARGES_COLLECTED_SOUL >= 1` })],
    eff: [{ effect_label: "ce_go", effect_kind: "chain", chain_steps: "ce_pay, ce_anim, ce_dmg" }, pay("ce", 1), anim("ce", NAMES.corpse, "corpse", "ce_field"),
      { effect_label: "ce_field", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all", exclude_defeated: false, allow_empty: true, auto_confirm_when_obvious: true },
      { effect_label: "ce_dmg", effect_kind: "deal_damage", damage_element: "dark", damage_amount: casterTier(15, 25, 35), damage_cause: "damage", attacker_name: NAMES.corpse, target_ref: "ce_all" },
      enemiesAll("ce_all")], on: "" },
  convert: { cost: 3, props: { skill_target: "Self", isCheck: false }, turn: "convert", move: "convert",
    eff: [{ effect_label: "cv_go", effect_kind: "chain", chain_steps: "cv_pay, cv_shield" }, pay("cv", 3),
      { effect_label: "cv_shield", effect_kind: "set_resource", grant_resource: "shield", grant_amount: casterTier(40, 60, 90), target_ref: "self" }], on: "cv_go" },
  requiem: { cost: 6, props: { skill_target: "Self", isCheck: false }, turn: "none", move: "requiem",
    eff: [{ effect_label: "rq_go", effect_kind: "chain", chain_steps: "rq_pay, rq_anim, rq_up, rq_z" }, pay("rq", 6), anim("rq", NAMES.requiem, "requiem", "rq_ko"),
      { effect_label: "rq_ko", effect_kind: "targeting", candidate_source: "combat", category: "ally", mode: "all", exclude_defeated: false, exclude_self: true, target_filter: "CUR_HP <= 0", allow_empty: true, auto_confirm_when_obvious: true },
      { effect_label: "rq_up", effect_kind: "set_resource", grant_resource: "hp", grant_amount: "MAX_HP", target_ref: "rq_ko" },
      { effect_label: "rq_z", effect_kind: "apply_ae", ae_template_ref: "Zombie", ae_duplicate_mode: "replace", ae_duration_rounds: "scene", target_ref: "rq_ko" }], on: "rq_go" },
};

// ── AE templates on the items ─────────────────────────────────────────────────
const NO_DURATION = { startTime: null, seconds: null, combat: null, rounds: null, turns: null, startRound: null, startTurn: null };
const ae = (id, name, img, { changes = [], tags = [], description = "", flags = {} } = {}) => ({
  _id: id, name, img, transfer: false, disabled: false, changes, statuses: [], type: "base", system: { tags }, sort: 0, tint: "#ffffff",
  description, origin: null, duration: NO_DURATION, flags: { [M]: { ...flags, [FLAG]: "template" } },
});
const soulAe = () => ae(ID.aeSoul, "Collected Soul", ICON.soul, { tags: ["resource"], description: KW.soul, flags: {
  chargeKey: "collected_soul", charges: 0, chargesMax: T.cap, lifetimeMode: "persistent_counter", conflictScoped: false, crossScene: true,
  directorPermanent: true, uncleansable: true, category: "buff", hudResourceColor: "#b45cff" } });
const beyondAe = () => ({ ...ae(ID.aeBeyond, "Beyond Death", ICON.beyond, { tags: ["buff"], description: KW.beyond,
  changes: [{ key: "hp_floor", mode: 5, priority: 20, value: "1" }, { key: "heal_receiving_mod_all", mode: 2, priority: 20, value: "-1" }],
  flags: { chargeKey: "beyond_death", charges: 2, chargesMax: 2, lifetimeMode: "persistent_counter", directorPermanent: true, uncleansable: true, category: "buff" } }),
  flags: { [M]: { chargeKey: "beyond_death", charges: 2, chargesMax: 2, lifetimeMode: "persistent_counter", directorPermanent: true, uncleansable: true, category: "buff", [FLAG]: "template" },
    statuscounter: { config: { multiplyEffect: true, type: "default" }, value: 2, visible: true } } });
const markAe = (id, name) => ae(id, name, ICON.temper, { flags: { lifetimeMode: "persistent_counter", crossScene: true, conflictScoped: false, directorPermanent: true, uncleansable: true, hidden: true } });

// ── What each skill gets ────────────────────────────────────────────────────
function plan(k) {
  const animFlag = (move, turn) => ({ animSolo: { family: "reaper", move, ...(turn ? { turn } : {}) } });
  if (k === "rite") return { props: { skill_type: "Other", isReaction: true }, rc: RITE.rc, eff: RITE.eff, effects: [soulAe()], flags: animFlag("soulgain") };
  if (k === "temper") return { props: { isReaction: true }, rc: TEMPER.rc, eff: TEMPER.eff, effects: [markAe(ID.aeTW, "Tempered Weapons"), markAe(ID.aeTS, "Tempered Spells"), markAe(ID.aeTK, "Tempered Skills")] };
  if (k === "cross") return { props: { isReaction: true, heroic_requirement: "" }, rc: CROSS.rc, eff: CROSS.eff, flags: animFlag("crossreap") };
  if (k === "eater") return { props: { isReaction: true }, rc: EATER.rc, eff: EATER.eff };
  if (k === "trail") return { props: {}, rc: [], eff: [] };
  if (k === "beyond") return { props: { isReaction: true, class: "Reaper", skill_target: "Self" }, rc: BEYOND_RC, eff: BEYOND_EFF, effects: [beyondAe()], flags: animFlag("beyond") };
  if (k === "keeper") return { props: { isReaction: true, max_level: 3, isOffensiveSpell: false, skill_target: "Self", cost: "30 MP", on_activate_effect_ref: "kp_go" }, rc: KEEPER.rc, eff: KEEPER.eff, flags: animFlag("keeper", "none") };
  const d = DIRGES[k];
  // the cost parser keys the charge off the text ("2 Collected Soul" → collected_soul), so it stays singular
  const soulsTxt = `${d.cost} Collected Soul`;
  return { props: { ...d.props, cost: soulsTxt, skill_tags: "dirge", isReaction: !!d.rc?.length, heroic_requirement: "", on_activate_effect_ref: d.on,
    ...(d.props.availability_formula === undefined ? { availability_formula: `AE_CHARGES_COLLECTED_SOUL >= ${d.cost}`, availability_reason: `Needs ${d.cost} Collected Soul${d.cost === 1 ? "" : "s"}` } : {}) },
    rc: d.rc ?? [], eff: d.eff, flags: animFlag(d.move, d.turn) };
}

// ── Finding the copies ──────────────────────────────────────────────────────
const norm = (s) => String(s ?? "").replace(/[’‘]/g, "'").trim().toLowerCase();
const KEY_BY_NAME = Object.fromEntries(Object.entries(NAMES).map(([k, n]) => [norm(n), k]));
const MASTER_TO_KEY = Object.fromEntries(Object.entries(MASTER).flatMap(([k, ids]) => ids.map((id) => [id, k])));
function keyOf(it) {
  const k = KEY_BY_NAME[norm(it.name)];
  if (!k) return null;
  if (!it.parent) return MASTER_TO_KEY[it.id] === k ? k : null;
  const uid = it.system?.uniqueId;
  if (uid && MASTER_TO_KEY[uid] === k) return k;
  return /reaper|repaer/i.test(String(it.system?.props?.class ?? "")) ? k : null;
}
function allCopies() {
  const out = [];
  for (const it of game.items) { const k = keyOf(it); if (k) out.push([k, it]); }
  const scan = (items) => { for (const it of items) { const k = keyOf(it); if (k) out.push([k, it]); } };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name}`;
const done = (it) => Object.values(it.system?.props?.effect_table ?? {}).some((r) => /^(rt|ts|cr|se|bd|kp|ga|cl|sc|hv|st|rp|sh|ce|cv|rq)_/.test(String(r?.effect_label ?? "")))
  || (it.getFlag?.(M, FLAG) === "authored");

async function patch(k, it, out) {
  if (done(it)) return;
  const P = plan(k), p = it.system?.props ?? {}, upd = {};
  const desc = ul(...TEXT[k]);
  const props = { ...P.props, description: desc };
  // the page's audit: check bonuses that leaked onto damage skills, the class typo
  if (["harvest", "rip", "shadow"].includes(k)) props.check_bonus = "0";
  for (const [kk, v] of Object.entries(props)) if (p[kk] !== v) upd[`system.props.${kk}`] = v;
  const oldE = p.effect_table && typeof p.effect_table === "object" ? p.effect_table : {};
  for (const kk of Object.keys(oldE)) if (Number(kk) >= P.eff.length) upd[`system.props.effect_table.-=${kk}`] = null;
  P.eff.forEach((r, i) => { upd[`system.props.effect_table.${i}`] = r; });
  const oldR = p.reaction_config_table && typeof p.reaction_config_table === "object" ? p.reaction_config_table : {};
  for (const kk of Object.keys(oldR)) if (Number(kk) >= P.rc.length) upd[`system.props.reaction_config_table.-=${kk}`] = null;
  P.rc.forEach((r, i) => { upd[`system.props.reaction_config_table.${i}`] = r; });
  for (const [fk, fv] of Object.entries(P.flags ?? {})) upd[`flags.${M}.${fk}`] = fv;
  upd[`flags.${M}.${FLAG}`] = "authored";
  await it.update(upd);
  // AE templates (fixed ids on the masters; copies get their own fresh ids)
  for (const e of P.effects ?? []) {
    if (it.effects.find((x) => x.name === e.name)) continue;
    const data = foundry.utils.deepClone(e);
    const keep = !it.parent && !it.effects.get(data._id);
    if (!keep) delete data._id;
    await it.createEmbeddedDocuments("ActiveEffect", [data], keep ? { keepId: true } : {});
  }
  out.push(`~ ${where(it)}`);
}

// ── Lost Soul (Dark Soul's look; 1 HP, undead, no turns, never keeps its side alive) ─────────
async function lostSoul(out) {
  if (game.actors.get(ID.lostSoul)) return;
  const donor = game.actors.get(ID.donorSoul);
  if (!donor) { out.push("! Dark Soul donor missing: no Lost Soul actor"); return; }
  const d = donor.toObject();
  d._id = ID.lostSoul; d.name = "Lost Soul"; d.items = []; d.effects = [];
  d.system.props = { ...d.system.props, name: "Lost Soul", species: "UNDEAD", npc_rank: "soldier", isBoss: false, max_hp: "1", current_hp: "1", bonus_hp: 0,
    description: KW.lost };
  d.prototypeToken = { ...(d.prototypeToken ?? {}), name: "Lost Soul", disposition: -1, actorLink: false };
  d.flags = { ...(d.flags ?? {}), [M]: { ...(d.flags?.[M] ?? {}), noSideWipe: true, [FLAG]: "lost-soul" } };
  delete d._stats; delete d.sort;
  await Actor.createDocuments([d], { keepId: true });
  out.push("+ actor Lost Soul");
}

// ── Journals (same text as keyword-registry DESC; the items only link them) ───────────────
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
    }
  };
  await mk(ID.jSoul, ID.jSoulP, "Collected Soul", ICON.soul, KW.soul);
  await mk(ID.jDirge, ID.jDirgeP, "Reaper's Dirge", ICON.dirge, KW.dirge);
  await mk(ID.jBeyond, ID.jBeyondP, "Beyond Death", ICON.beyond, KW.beyond);
  await mk(ID.jLost, ID.jLostP, "Lost Soul", ICON.lost, KW.lost);
}

// ── Doom IM on every Elite / Champion / boss monster (round 1 monster rule; also covers Death Scythe, Longinus) ──
async function doomImmunity(out) {
  const names = [];
  for (const a of game.actors) {
    const p = a.system?.props;
    if (!p || a.hasPlayerOwner) continue;
    const rank = String(p.npc_rank ?? "").trim().toLowerCase();
    const boss = p.isBoss === true || String(p.isBoss).toLowerCase() === "true";
    if (!(boss || rank.startsWith("elite") || rank.startsWith("champion"))) continue;
    if (String(p.condition_doom ?? "").toUpperCase() === "IM") continue;
    if (!("condition_doom" in p)) continue;
    await a.update({ "system.props.condition_doom": "IM" });
    names.push(a.name);
  }
  if (names.length) out.push(`~ Doom IM on ${names.length}: ${names.join(", ")}`);
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await journals(out);
  await lostSoul(out);
  for (const [k, it] of allCopies()) {
    try { await patch(k, it, out); } catch (e) { out.push(`! ${where(it)}: ${e?.message ?? e}`); }
  }
  await doomImmunity(out);
  if (!out.length) out.push("= Reaper already in place");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
