/**
 * Migration: 2026-12-16-dl-hunter  (Low Fantasy Atlas: Hunter, automated)
 * ---------------------------------------------------------------------------
 * Plan page WPgviRWzzYxhiWC2wKH3uh (Dark/Low classes), r1-r5, every skill + decision approved. Book text untouched; the
 * logic is code (scripts/hunter/*): these rows only call it. Every copy is patched: the world master, the Hunter class
 * sheet (kJZlpeknuISvPB9w; Level Up grants those) and Zarg's Level Up stash (Set Trap, Tripwire, Siren, Vital Strike,
 * Wild Reflexes; decision dl-zarg-stash "patch").
 *  - All 15 traps: tagged "trap" (+ "trap2".."trap5" for Master Trapper), hidden from the battle Skills menu, available
 *    from their tier (Set Trap SL), "N IP + 5 x T MP", up to three enemies, the approved icon (dl-trapicons), the tier
 *    for the Level Up picker (flags.facetTier: a new Set Trap level teaches two of that tier's three, hn-facet).
 *    Chain: pre (Pursuit / Throw mode) → contest (DEX + INS vs DEX + INS + SL, skipped with no check) → the approved
 *    take (set beat with the Ragnarok Online trap + the trap's trigger on the caught, escape on the rest) → the effect
 *    on the caught. Tripwire / Siren lose their old item scripts (hn-anim-legacy b).
 *  - Lock-On: an action, 10 MP (Unerring Focus: 20 MP for +4): "Locked On" until the Hunter's next turn start (hn-lock),
 *    + to Accuracy / Magic Checks of attacks and offensive spells (hn-lockon-scope acc); every check hit → Weak; the
 *    marked creature falls → mark another for free.
 *  - Track: a Party Menu field action (class page); in a conflict the prey is "Tracked": first Accuracy Check +SL, on a
 *    hit + HR + 15 (the approved trail take after the hit); ends when the Hunter attacks it or falls, or a new prey.
 *    Relentless Pursuit: at the conflict start, free Lock-On on the prey or a trap with no check (IP only, hn-pursuit).
 *  - Vital Strike keeps the world version; Fatal Precision adds 5 when it fires (hn-fatal) + Pierce on Attacks against
 *    a target in Crisis (world text). Predator's Reflexes: Wild Reflexes DEF SL + 1, the counter keeps its HR.
 *  - Master Trapper: −1 IP on tier 2+ traps; a stored trap (camp, class page) thrown with the new "Throw Trap" action
 *    (created: world master + Hunter class-sheet copy, granted with Master Trapper through companion_skills).
 * Updates + two creates (Throw Trap), no deletes. Idempotent.
 */
export const key = "2026-12-16-dl-hunter";
export const description = "Hunter automated: 15 traps (tags, tiers, icons, contest + approved takes + effects), Lock-On + Unerring Focus, Track + Relentless Pursuit, Vital Strike / Fatal Precision, Predator's Reflexes, Master Trapper + Throw Trap.";

const NS = "fabula-ultima-companion";
const HUNTER_CLASS = "kJZlpeknuISvPB9w";
const ZARG = "Z4CFy505cD3nzl1W";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const icon = (rel) => FORGE + rel.split("/").map(encodeURIComponent).join("/");
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const live = (t) => Object.keys(t ?? {}).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);

function copies(name) {
  const isHunter = (i) => i.name === name && String(i.system?.props?.class ?? "").trim().toLowerCase() === "hunter";
  const out = [...game.items].filter((i) => isHunter(i) && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter(isHunter));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter(isHunter));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

/** rows by key field; a row with `$remove: true` tombstones a live row of that key (and is never created). */
function rowUpdates(table, rows, keyOf, prefix) {
  const t = table ?? {};
  const L = live(t);
  const upd = {};
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = L.find((x) => keyOf(t[x]) === keyOf(row));
    if (row.$remove) { if (k != null) upd[`${prefix}.${k}.$deleted`] = true; continue; }
    if (k == null) { upd[`${prefix}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`${prefix}.${k}.${f}`] = v;
  }
  return upd;
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRef = (r) => String(r?.reaction_effect_ref ?? "").trim();

/** the item updates of a spec (props, reaction rows, effect rows, flags, AE change values); `base` = "" for an item doc. */
function specUpdates(data, s, base = "") {
  const P = `${base}system.props`;
  const props = data.system?.props ?? {};
  const upd = {};
  for (const [k, v] of Object.entries(s.props ?? {})) if (!same(props[k], v)) upd[`${P}.${k}`] = v;
  if (s.reactions) Object.assign(upd, rowUpdates(props.reaction_config_table, s.reactions, byRef, `${P}.reaction_config_table`));
  if (s.effects) Object.assign(upd, rowUpdates(props.effect_table, s.effects, byLabel, `${P}.effect_table`));
  for (const [k, v] of Object.entries(s.flags ?? {})) if (!same(data.flags?.[NS]?.[k], v)) upd[`${base}flags.${NS}.${k}`] = v;
  if (s.img && data.img !== s.img) upd[`${base}img`] = s.img;
  return upd;
}
function aeChanges(effects, s) {
  const out = [];
  for (const ae of effects ?? []) {
    const want = s.aeChanges?.[ae.name];
    if (!want) continue;
    const changes = (ae.changes ?? []).map((c) => (want[c.key] != null ? { ...c, value: want[c.key] } : c));
    if (!same(changes, ae.changes)) out.push({ _id: ae._id ?? ae.id, changes });
  }
  return out;
}
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = specUpdates(it, s);
    try { const n = Object.keys(upd).length; if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); } }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    const ch = aeChanges(it.effects?.contents ?? [...(it.effects ?? [])], s);
    if (ch.length) {
      try { await it.updateEmbeddedDocuments("ActiveEffect", ch); out.push(`~ ${where(it)}: ${ch.length} AE change(s)`); }
      catch (e) { out.push(`! ${where(it)} AE: ${e.message}`); }
    }
  }
}

const solo = (move, extra = {}) => ({ animSolo: { family: "hun", move, turn: "none" }, ...extra });

// ── the 15 traps ────────────────────────────────────────────────────────────
const TRAP_ICON = {
  tripwire: "Skill Icon/Tree of Savior/Archer/icon_arch_punjistake.png", siren: "Skill Icon/FFXIVIcons Battle(PvE)/BLU/whistle.png",
  smoke: "Skill Icon/Tree of Savior/Archer/icon_arch_smokegrenade.png", snare: "Skill Icon/Tree of Savior/Swordsman/icon_warri_throwingfishingnet.png",
  blind: "Skill Icon/Tree of Savior/Swordsman/icon_warri_dustdevil.png", mocking: "Skill Icon/Elsword/Elesis/Provoke.png",
  dart: "Skill Icon/FFXIVIcons Battle(PvE)/BLU/1000_Needles.png", snap: "Skill Icon/CLOSERS/Tina/Thunderbolt.webp",
  sting: "Skill Icon/CLOSERS/Violet/Stinger.webp", bear: "Skill Icon/FFXIVIcons Battle(PvE)/08_DRG/fang_and_claw.png",
  moth: "Skill Icon/Tree of Savior/Swordsman/icon_warri_butterfly.png", fly: "Skill Icon/Elsword/Ara/ChainField.png",
  explosive: "Skill Icon/Elsword/Rena/Explosiontrap.png", venom: "Skill Icon/FFXIVIcons Battle(PvE)/05_SCH/miasma.png",
  mirror: "Skill Icon/Elsword/Ara/Reflect.png",
};
const LOST = "contest_lost_targets";
const dmg = (label, amount, element, target = LOST) => ({ effect_label: label, effect_kind: "deal_damage", damage_amount: amount, damage_element: element, damage_resource: "hp", damage_cause: "damage", target_ref: target });
const status = (label, name) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: name, ae_duplicate_mode: "replace", target_ref: LOST });
const hun = (label, op, extra = {}) => ({ effect_label: label, effect_kind: "hunter", hunter_op: op, ...extra });
const NOTE_TAIL = " Set Trap deploys it at the start of a conflict; Master Trapper can also store it at camp and throw it in battle.";
const TRAPS = [
  { key: "tripwire", name: "Tripwire Trap", tier: 1, steps: ["tw_dmg"], rows: [], drop: ["tw_anim"], note: "Caught creatures take 【HR + 10】 physical damage. Out of a conflict it is an alarm (narrated)." },
  { key: "siren", name: "Siren Trap", tier: 1, steps: ["si_daze"], rows: [], drop: ["si_anim"], note: "Caught creatures are Dazed. Out of a conflict the GM runs the timer and the lure (narrated)." },
  { key: "smoke", name: "Smoke bomb Trap", tier: 1, steps: ["sm_ae"], rows: [hun("sm_ae", "ae", { hunter_ae: "smoked", target_ref: LOST })],
    note: "Caught creatures are Smoked: −2 to Accuracy Checks until the end of their next turn." },
  { key: "snare", name: "Snare Net Trap", tier: 2, steps: ["sn_split", "sn_turn", "sn_ground", "sn_dmg"],
    rows: [hun("sn_split", "split"), hun("sn_turn", "lose_action", { target_ref: LOST }), hun("sn_ground", "ae", { hunter_ae: "grounded1", target_ref: "hn_caught_flying" }),
      dmg("sn_dmg", "VAR_CONTEST_HR + 10", "physical", "hn_caught_flying")],
    note: "Caught creatures lose one action on their next turn (escaping the net). A flying one falls: Grounded for a round and 【HR + 10】 physical damage." },
  { key: "blind", name: "Blinding Powder Trap", tier: 2, steps: ["bl_daze", "bl_slow"], rows: [status("bl_daze", "Dazed"), status("bl_slow", "Slow")],
    note: "Caught creatures are Dazed and Slow." },
  { key: "mocking", name: "Mocking Trap", tier: 2, steps: ["mk_rage"], rows: [status("mk_rage", "Enraged")], note: "Caught creatures are Enraged." },
  { key: "dart", name: "Poison Dart Trap", tier: 3, steps: ["dt_dmg", "dt_poison"], rows: [dmg("dt_dmg", "VAR_CONTEST_HR + 10", "poison"), status("dt_poison", "Poisoned")],
    note: "Caught creatures take 【HR + 10】 poison damage and are Poisoned." },
  { key: "snap", name: "Snap Out Trap", tier: 3, steps: ["sp_dmg", "sp_ae"], rows: [dmg("sp_dmg", "VAR_CONTEST_HR + 10", "bolt"), hun("sp_ae", "ae", { hunter_ae: "jolted", target_ref: LOST })],
    note: "Caught creatures take 【HR + 10】 bolt damage and are Jolted: −2 to Accuracy Checks until the end of their next turn." },
  { key: "sting", name: "Sting Thing Trap", tier: 3, first: ["st_el"], steps: ["st_dmg"],
    rows: [{ effect_label: "st_el", effect_kind: "prompt_element", element_options: "physical|bolt|poison", prompt_var: "element", prompt_label: "Sting Thing: which spikes?", menu_title: "Sting Thing Trap" },
      dmg("st_dmg", "VAR_CONTEST_HR + 15", "VAR_ELEMENT")],
    note: "Choose physical, bolt or poison when you set it. Caught creatures take 【HR + 15】 damage of that type." },
  { key: "bear", name: "Bear Trap", tier: 4, steps: ["br_dmg", "br_slow"], rows: [dmg("br_dmg", "VAR_CONTEST_HR + 20", "physical"), status("br_slow", "Slow")],
    note: "Caught creatures take 【HR + 20】 physical damage and are Slow." },
  { key: "moth", name: "Moth Trap", tier: 4, steps: ["mt_dmg", "mt_ae"], rows: [dmg("mt_dmg", "VAR_CONTEST_HR + 15", "light"), hun("mt_ae", "ae", { hunter_ae: "moth", target_ref: LOST })],
    note: "Caught creatures take 【HR + 15】 light damage and suffer −(Set Trap SL) to Accuracy Checks until the end of their next turn." },
  { key: "fly", name: "Fly Trap", tier: 4, steps: ["fl_split", "fl_turn", "fl_slow", "fl_ground", "fl_dmg"],
    rows: [hun("fl_split", "split"), hun("fl_turn", "lose_action", { target_ref: LOST }), status("fl_slow", "Slow"),
      hun("fl_ground", "ae", { hunter_ae: "grounded2", target_ref: "hn_caught_flying" }), dmg("fl_dmg", "VAR_CONTEST_HR + 10", "physical", "hn_caught_flying")],
    note: "Caught creatures lose one action on their next turn and are Slow. A flying one falls: Grounded for two rounds and 【HR + 10】 physical damage." },
  { key: "explosive", name: "Explosive Trap", tier: 5, steps: ["ex_dmg"], rows: [dmg("ex_dmg", "VAR_CONTEST_HR + 25", "fire")], note: "Caught creatures take 【HR + 25】 fire damage." },
  { key: "venom", name: "Venomous Cloud Trap", tier: 5, steps: ["vn_dmg", "vn_poison"], rows: [dmg("vn_dmg", "VAR_CONTEST_HR + 20", "poison"), status("vn_poison", "Poisoned")],
    note: "Caught creatures take 【HR + 20】 poison damage and are Poisoned." },
  { key: "mirror", name: "Soul Mirror Trap", tier: 5, steps: ["mr_ae"], rows: [hun("mr_ae", "ae", { hunter_ae: "mirror", target_ref: LOST })],
    note: "Caught creatures carry a Soul Mirror: their next offensive spell is turned back on themselves (once, whatever it targeted)." },
];
function trapSpec(t) {
  const steps = [...(t.first ?? []), "tr_pre", "tr_contest", "tr_anim", ...t.steps].join(", ");
  return {
    img: icon(TRAP_ICON[t.key]),
    props: {
      skill_tags: t.tier > 1 ? `trap, trap${t.tier}` : "trap", menu_hidden: true, isFacet: true,
      availability_formula: `SL_SET_TRAP >= ${t.tier}`, availability_reason: `Requires Set Trap SL ${t.tier}`,
      cost: `${t.tier} IP + 5 x T MP`, skill_target: "Up to three enemies", skill_range: "Any", action_intent: "harmful", duration: "Instantaneous",
      skill_type: "Active", on_activate_effect_ref: "tr_root", skill_animation_mode: "custom",
      ...(t.key === "tripwire" || t.key === "siren" ? { animation_script: "", animation_preload_urls: "" } : {}),
      implementation_note: `Automated. ${t.note}${NOTE_TAIL}`,
    },
    effects: [
      { effect_label: "tr_root", effect_kind: "chain", chain_steps: steps },
      hun("tr_pre", "pre"),
      { effect_label: "tr_contest", effect_kind: "contest_check", contest_attr1: "dex", contest_attr2: "ins", contest_bonus: "SL_SET_TRAP", contest_max_rerolls: "5",
        save_attr1: "dex", save_attr2: "ins", save_mode: "interactive", target_ref: "action_targets", condition_formula: "VAR_HUNTER_NOCHECK == 0" },
      hun("tr_anim", "anim", { target_ref: "action_targets" }),
      ...t.rows,
      ...(t.drop ?? []).map((l) => ({ effect_label: l, $remove: true })),
    ],
    flags: { ...solo(`hn_${t.key}`), facetTier: t.tier },
  };
}

// ── Set Trap ────────────────────────────────────────────────────────────────
const SET_TRAP = { props: { implementation_note: "Automated: at the start of a conflict you are asked \"Set Trap?\". Pick one trap you know (your Set Trap SL opens its tier) and up to three enemies, and pay its IP and 5 MP per creature. Every target makes an Opposed DEX + INS Check against your DEX + INS + SL; the losers are caught. Each new level of this skill teaches two of the three traps of that tier (Level Up asks which)." } };
// ── Lock-On (+ Unerring Focus) ──────────────────────────────────────────────
const LOCK = {
  props: { cost: "10 MP", duration: "Until your next turn", on_activate_effect_ref: "lo_root", skill_animation_mode: "custom",
    implementation_note: "Automated: an action, 10 MP. The target is Locked On until the start of your next turn: attacks and offensive spells against it get +2 to their Check. If at least one was made and none missed, it suffers Weak when the mark ends. If it falls to 0 HP while marked, you may mark another creature for free. With Unerring Focus you choose 10 MP (+2) or 20 MP (+4)." },
  effects: [
    { effect_label: "lo_root", effect_kind: "chain", chain_steps: "lo_focus, lo_anim, lo_mark" },
    { effect_label: "lo_focus", effect_kind: "open_action_menu", condition_formula: "HAS_SKILL_UNERRING_FOCUS == 1", menu_option_refs: "lo_f2, lo_f4", menu_pick_count: "1",
      menu_option_labels: "10 MP · +2|20 MP · +4", menu_option_descriptions: "The usual lock.|Spend 10 more MP: the bonus becomes +4.",
      menu_title: "Unerring Focus", menu_subtitle: "How hard do you focus?" },
    hun("lo_f2", "lock_bonus", { hunter_value: "2" }),
    hun("lo_f4", "lock_bonus", { hunter_value: "4", hunter_pay_mp: "10" }),
    hun("lo_anim", "anim", { action_ref: "hn_lockon", target_ref: "action_targets" }),
    hun("lo_mark", "lock", { target_ref: "action_targets" }),
    hun("lo_end", "lock_end"),
    { effect_label: "lo_re", effect_kind: "chain", chain_steps: "lo_re_pick, lo_re_do", menu_label: "Lock-On", menu_description: "Your mark fell: lock onto another creature for free." },
    { effect_label: "lo_re_pick", effect_kind: "targeting", candidate_source: "combat", category: "enemy", count: "1", mode: "exact", target_filter: "CUR_HP >= 1",
      allow_empty: true, skip_when_passive: false, target_prompt: "Lock-On: mark another creature" },
    hun("lo_re_do", "relock", { target_ref: "lo_re_pick" }),
  ],
  reactions: [
    { reaction_effect_ref: "lo_end", reaction_trigger: "turn_start", reaction_passive_mode: "force", reaction_source: "self" },
    { reaction_effect_ref: "lo_re", reaction_trigger: "creature_defeated", reaction_passive_mode: "ask", reaction_source: "all", condition_formula: "SUBJECT_MARKED_LOCKON == 1 && SUBJECT_IS_SELF == 0" },
  ],
  flags: solo("hn_lockon"),
};
const UNERRING = { props: { implementation_note: "Automated: when you use Lock-On, a menu asks 10 MP (+2) or 20 MP (+4)." } };
// ── Track (+ Relentless Pursuit) ────────────────────────────────────────────
const TRACK = {
  props: { menu_hidden: true, skill_animation_mode: "custom",
    implementation_note: "Automated: out of a conflict, open the Party Menu → Class → Hunter → Track. Pick a creature you have met (Bestiary) or ask the GM to name one, pay 10 MP; the GM confirms the trail, then an Opposed Check: your INS + WLP + SL against its WLP + INS. On a success it is your prey. In a conflict with it, your first Accuracy Check against it gets +SL and, on a hit, deals 【HR + 15】 extra damage. Tracking ends when you attack it, fall to 0 HP or track another creature (or the GM says so)." },
  effects: [
    { effect_label: "tk_start", effect_kind: "chain", chain_steps: "tk_mark, tk_menu" },
    hun("tk_mark", "track_start"),
    { effect_label: "tk_menu", effect_kind: "open_action_menu", condition_formula: "HAS_SKILL_RELENTLESS_PURSUIT == 1 && VAR_PREY_HERE >= 1", menu_option_refs: "tk_p_lock, tk_p_trap, tk_p_none",
      menu_pick_count: "1", menu_option_labels: "Lock-On (free)|Spring a trap (no check)|Not now",
      menu_option_descriptions: "Your prey is Locked On right away.|Pick a trap you know: it springs on your prey with no Opposed Check. You pay its IP only.|Keep it for later.",
      menu_title: "Relentless Pursuit", menu_subtitle: "Your prey is here." },
    hun("tk_p_lock", "pursuit_lock"), hun("tk_p_trap", "pursuit_trap"), hun("tk_p_none", "noop"),
    { effect_label: "tk_acc", effect_kind: "adjust_accuracy", accuracy_amount: "SL", accuracy_operation: "add" },
    { effect_label: "tk_dmg", effect_kind: "adjust_damage", damage_amount: "HR + 15", damage_operation: "add", damage_stage: "outgoing" },
    hun("tk_end", "track_end", { hunter_value: "attacked" }),
    hun("tk_fall", "track_end", { hunter_value: "fell" }),
  ],
  reactions: [
    { reaction_effect_ref: "tk_start", reaction_trigger: "conflict_start", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "FLAG_HUNTER_TRACKING == 1" },
    { reaction_effect_ref: "tk_acc", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ANY_TARGET_HAS_MY_TRACKED == 1 && ACTION_ROLLS_ACCURACY == 1" },
    { reaction_effect_ref: "tk_dmg", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "on", reaction_passive_target: "self", reaction_source: "self", condition_formula: "TARGET_HAS_MY_TRACKED == 1 && ACTION_ROLLS_ACCURACY == 1" },
    { reaction_effect_ref: "tk_end", reaction_trigger: "creature_finishes_action", reaction_passive_mode: "force", reaction_source: "self", condition_formula: "ANY_TARGET_HAS_MY_TRACKED == 1 && ACTION_ROLLS_ACCURACY == 1" },
    { reaction_effect_ref: "tk_fall", reaction_trigger: "creature_defeated", reaction_passive_mode: "force", reaction_source: "self", reaction_works_while_ko: true, condition_formula: "SUBJECT_IS_SELF == 1 && FLAG_HUNTER_TRACKING == 1" },
  ],
  flags: solo("hn_track", { riderCosmetic: { variant: "hn_track" } }),
};
const PURSUIT = { props: { implementation_note: "Automated: your Track bonus is SL + 2. At the start of a conflict where your prey is, choose: it is Locked On for free, or a trap you know springs on it with no Opposed Check (you pay the trap's IP, no MP)." } };
// ── Vital Strike / Fatal Precision ──────────────────────────────────────────
const VITAL = {
  props: { implementation_note: "Automated (table version): when your Attack hits a creature above Crisis and the damage would put it in Crisis, it takes extra damage equal to your Dexterity die size (Fatal Precision: + 5)." },
  effects: [{ effect_label: "vs_add", damage_amount: "(DEX_CURRENT_DIE + 5 * HAS_SKILL_FATAL_PRECISION) * (TARGET_CURRENT_HP > TARGET_CRISIS_HP) * (TARGET_CURRENT_HP + TARGET_CUR_SHIELD - PREDICTED_DAMAGE <= TARGET_CRISIS_HP)" }],
};
const FATAL = { props: { implementation_note: "Automated: Vital Strike adds 5 more damage when it fires. Your Attacks against a creature in Crisis have Pierce (a miss still deals half damage)." },
  flags: { attackKeywordsVsCrisis: "pierce" } };
// ── Wild Reflexes / Predator's Reflexes ─────────────────────────────────────
const WR_COND = "ACTION_IS_ATTACK == 1 && AE_COUNT_WILD_REFLEXES >= 1 && AE_CHARGES_COUNTER_PASS == 0 && HAS_STATUS_OLETAUNT == 0 && (HAS_SKILL_COUNTERATTACK == 0 || ATTACK_IS_MELEE == 0 || ATTACK_CHECK_RESULT % 2 == 1)";
const WILD = {
  effects: [{ effect_label: "wr_counter_full", effect_kind: "free_action", action_ref: "Attack", target_ref: "trigger_attacker" }],
  reactions: [
    { reaction_effect_ref: "wr_counter", condition_formula: `${WR_COND} && HAS_SKILL_PREDATORS_REFLEXES == 0` },
    { reaction_effect_ref: "wr_counter_full", reaction_trigger: "creature_miss_action", reaction_passive_mode: "ask", reaction_source: "enemy", reaction_passive_target: "self",
      reaction_action_intent: "harmful", condition_formula: `${WR_COND} && HAS_SKILL_PREDATORS_REFLEXES == 1` },
  ],
  aeChanges: { "Wild Reflexes": { bonus_defense: "SL + HAS_SKILL_PREDATORS_REFLEXES" } },
};
const PRED = { props: { implementation_note: "Automated: Wild Reflexes gives Defense SL + 1, and its counterattack uses your High Roll as normal." } };
// ── Master Trapper + Throw Trap ─────────────────────────────────────────────
const MASTER = {
  props: { companion_skills: "Throw Trap",
    implementation_note: "Automated: traps of tier 2 or higher cost 1 IP less. At camp, the Party Menu's Hunter page (Trap kit) lets you prepare and store one trap (its IP and MP paid there); it stays until you throw it, even across sessions. In battle, the Throw Trap action throws it: pick up to its size in creatures, they make the Opposed Check as usual, no cost." },
  effects: [{ effect_label: "mt_cost", effect_kind: "adjust_cost", cost_resource: "ip", cost_operation: "add", cost_amount: "-1" }],
  reactions: [{ reaction_effect_ref: "mt_cost", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
    condition_formula: "SKILL_HAS_TAG_TRAP2 + SKILL_HAS_TAG_TRAP3 + SKILL_HAS_TAG_TRAP4 + SKILL_HAS_TAG_TRAP5 >= 1" }],
};
const THROW = {
  img: icon("Skill Icon/Tree of Savior/Sapper/icon_arch_detonatetraps.png"),
  props: { skill_type: "Active", isHeroic: false, heroic_requirement: "", isReaction: false, companion_skills: "", level: "1", max_level: "1",
    cost: "-", duration: "Instantaneous", skill_target: "Special", skill_range: "Any", action_intent: "harmful", menu_hidden: false,
    availability_formula: "FLAG_HUNTER_STORED_SIZE >= 1", availability_reason: "No trap stored (prepare one at camp)",
    on_activate_effect_ref: "tt_root", skill_animation_mode: "custom",
    description: "<p>Throw the trap you stored at camp at up to as many creatures as its size. They perform the Opposed DEX + INS Check against you as usual. No IP or MP: you paid when you made it.</p>",
    implementation_note: "Automated (Master Trapper): shows while a trap is stored. Pick the targets; the trap then runs as a free action at no cost, and the store is empty." },
  effects: [
    { effect_label: "tt_root", effect_kind: "chain", chain_steps: "tt_pick, tt_go" },
    { effect_label: "tt_pick", effect_kind: "targeting", candidate_source: "combat", category: "enemy", count: "FLAG_HUNTER_STORED_SIZE", mode: "up_to",
      target_filter: "CUR_HP >= 1", skip_when_passive: false, target_prompt: "Throw Trap: who?" },
    hun("tt_go", "throw", { target_ref: "tt_pick" }),
  ],
  flags: solo("hn_set"),
};

async function ensureThrowTrap(out) {
  const master = game.items.find((i) => i.name === "Master Trapper" && i.type === "equippableItem" && String(i.system?.props?.class ?? "") === "Hunter") ?? null;
  const cls = game.actors.get(HUNTER_CLASS) ?? null;
  const build = (src) => {
    const d = src.toObject(); delete d._id; delete d._stats;
    d.name = "Throw Trap"; d.img = THROW.img; d.effects = [];
    d.flags = { [NS]: { ...THROW.flags } };
    for (const [k, v] of Object.entries(THROW.props)) d.system.props[k] = v;
    d.system.props.name = "Throw Trap";
    d.system.props.effect_table = {}; d.system.props.reaction_config_table = {};
    THROW.effects.forEach((r, i) => { d.system.props.effect_table[i] = { $deleted: false, ...r }; });
    return d;
  };
  if (master && !game.items.some((i) => i.name === "Throw Trap" && String(i.system?.props?.class ?? "") === "Hunter")) {
    try { const [made] = await Item.create([build(master)], { keepId: false }); out.push(`+ Throw Trap (${made?.id ?? "?"}): world master`); }
    catch (e) { out.push(`! Throw Trap world master: ${e.message}`); }
  }
  const copy = cls?.items?.find((i) => i.name === "Master Trapper") ?? master;
  if (cls && copy && !cls.items.some((i) => i.name === "Throw Trap")) {
    try { const [made] = await cls.createEmbeddedDocuments("Item", [build(copy)]); out.push(`+ ${cls.name} / Throw Trap (${made?.id ?? "?"}): class-sheet copy`); }
    catch (e) { out.push(`! ${cls?.name} / Throw Trap: ${e.message}`); }
  }
}

/** Zarg's Level Up stash: the same spec on the stored item data (whole entry rewritten when it differs). */
async function patchStashes(specs, out) {
  for (const a of game.actors) {
    const st = a.flags?.[NS]?.levelupStash;
    if (!st || typeof st !== "object") continue;
    const upd = {};
    for (const [k, v] of Object.entries(st)) {
      const s = v && typeof v === "object" ? specs[v.name] : null;
      if (!s || String(v.system?.props?.class ?? "Hunter") !== "Hunter") continue;
      const next = foundry.utils.deepClone(v);
      for (const [path, val] of Object.entries(specUpdates(v, s))) {
        if (path.endsWith(".$deleted") && val === true) { foundry.utils.setProperty(next, path, true); continue; }
        foundry.utils.setProperty(next, path, val);
      }
      for (const c of aeChanges(next.effects ?? [], s)) { const e = (next.effects ?? []).find((x) => x._id === c._id); if (e) e.changes = c.changes; }
      if (!same(next, v)) upd[`flags.${NS}.levelupStash.${k}`] = next;
    }
    if (Object.keys(upd).length) { try { await a.update(upd); out.push(`~ ${a.name} stash: ${Object.keys(upd).length} skill(s)`); } catch (e) { out.push(`! ${a.name} stash: ${e.message}`); } }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  const specs = {
    "Set Trap": SET_TRAP, "Lock-On": LOCK, "Unerring Focus": UNERRING, "Track": TRACK, "Relentless Pursuit": PURSUIT,
    "Vital Strike": VITAL, "Fatal Precision": FATAL, "Wild Reflexes": WILD, "Predator’s Reflexes": PRED, "Master Trapper": MASTER,
  };
  for (const t of TRAPS) specs[t.name] = trapSpec(t);
  for (const [name, s] of Object.entries(specs)) await applyTo(copies(name), s, out);
  await ensureThrowTrap(out);
  await applyTo(copies("Throw Trap"), THROW, out);
  await patchStashes(specs, out);
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change line(s)` };
}
