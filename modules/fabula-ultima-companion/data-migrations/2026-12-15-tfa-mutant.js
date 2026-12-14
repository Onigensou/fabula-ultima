/**
 * Migration: 2026-12-15-tfa-mutant  (Techno Fantasy Atlas: the Mutant, logic)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-14 (user: automate Esper / Mutant / Pilot; plan page r6 approved on every recommended pick:
 * https://claude.ai/artifact/GnBjtmzuCSVT1QLV65DRqA). Book text is untouched; only rows, AEs, flags, the forms'
 * card type and implementation_note are written. Every copy (world, the Mutant class sheet, actors, unlinked tokens).
 *  - The 12 therioforms are learned facets (Level Up already asks which one per Theriomorphosis level): they become
 *    Passive cards with no cost, so they never show as actions.
 *  - Theriomorphosis: the action ends your old forms, pays a third of your current HP, and opens a "choose up to 2"
 *    menu of your learned forms (3 on your turn with Greater Theriomorphosis, then one extra action that can't be
 *    Theriomorphosis). Each form is a buff AE named after it, flagged tfaForm:<id> (the lasting looks read it).
 *    Forms end on Guard, KO, a new transformation (Genoclepsis too), and at battle end unless you pay 10 MP to keep
 *    them into the next battle (prompt). All form rules ride Theriomorphosis's rows, so forms manifested through
 *    Genoclepsis work even when you never learned them.
 *  - Form effects: die steps (Arpaktida INS, Dynamotheria MIG, Tachytheria DEX), Placophora's Defense floor,
 *    Polypoda's multi (3) on unarmed strikes (unarmed_multi), Pterotheria = Flying (+ Grounded until your next turn
 *    after air / bolt / ice damage), Arpaktida's +5 on the first hit each turn when a target is in Crisis, Amphibia's
 *    +5 on HP recovery and one status cleanse, Dynamotheria / Tachytheria's +1 Clock section (clockBonusAttr flag,
 *    clock-store), the four element forms' retype ("on" passive: shown on the card, switched in the Passive Manager,
 *    remembered) and their 20+ HP unarmed status procs. Neurophagodia rides Biophagy.
 *  - Biophagy: after your attack / offensive spell makes a creature lose HP while you're in Crisis, you're asked;
 *    yes = SL x 5 HP (+ 4 + Theriomorphosis SL MP with Neurophagodia).
 *  - Ecdysis: after non-physical damage (above 10 HP) you're asked; yes = 10 HP, Resistance to that type until the
 *    next shed. Greater Ecdysis adds a "choose up to 2": recover from all status effects / end every Scene spell on you.
 *  - Genoclepsis: when your damage lands on an NPC (once per creature per battle) its Species is revealed, the GM
 *    picks SL forms (the book's suggestions for that Species first and highlighted), then you're asked "Manifest now?"
 *    (a third of your current HP, no action; your old forms end).
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-15-tfa-mutant";
export const description = "Mutant: Theriomorphosis form engine (12 therioforms as buff AEs, end rules, 10 MP carry-over), Biophagy (+Neurophagodia), Ecdysis + Greater Ecdysis, Genoclepsis (Species reveal, GM picker, Manifest now?), Greater Theriomorphosis.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()))
    .filter((i) => String(i.system?.props?.class ?? "Mutant") === "Mutant");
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

async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) {
      create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes, transfer: false, disabled: false, flags: ae.flags,
        description: ae.description ?? "", statuses: ae.statuses ?? [], ...(ae.tags ? { system: { tags: ae.tags } } : {}) });
      continue;
    }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== false) u.transfer = false;
    if (ae.img && have.img !== ae.img) u.img = ae.img;
    // Foundry cleans stored HTML, so a stored description never compares equal to the source: fill it only when empty.
    if (ae.description && !have.description) u.description = ae.description;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

// ── The forms ───────────────────────────────────────────────────────────────
// id, name, the card's one-line game text (house text), and the AE changes / extra flags each form carries.
const DIE = (k, D) => ({ key: `${k}_base`, mode: 5, priority: 30, value: `min(12, ${D}_BASE_DIE + 2)` });
export const FORMS = [
  { id: "amphibia", name: "Amphibia", line: "Heals give you 5 more HP, then you may shake off one status.", changes: [] },
  { id: "arpaktida", name: "Arpaktida", line: "Insight one die up. Your first hit each turn deals 5 more if a target is in Crisis.", changes: [DIE("ins", "INS")] },
  { id: "dynamotheria", name: "Dynamotheria", line: "Might one die up. Might Checks that move a Clock move it 1 more.", changes: [DIE("mig", "MIG")], flags: { clockBonusAttr: "MIG" } },
  { id: "electrophora", name: "Electrophora", line: "Your attacks and spells may deal bolt. Unarmed hits of 20+ inflict slow.", changes: [] },
  { id: "neurophagodia", name: "Neurophagodia", line: "Biophagy also restores MP.", changes: [] },
  { id: "placophora", name: "Placophora", line: "Your Defense is at least 13 + half your Theriomorphosis level.", changes: [{ key: "defense", mode: 4, priority: 30, value: "13 + floor(SL_THERIOMORPHOSIS / 2)" }] },
  { id: "pneumophora", name: "Pneumophora", line: "Your attacks and spells may deal air. Unarmed hits of 20+ inflict weak.", changes: [] },
  { id: "polypoda", name: "Polypoda", line: "Your unarmed strikes can hit up to 3 creatures.", changes: [{ key: "unarmed_multi", mode: 5, priority: 20, value: "3" }] },
  { id: "pterotheria", name: "Pterotheria", line: "You fly. Air, bolt or ice damage grounds you until your next turn.", changes: [] },
  { id: "pyrophora", name: "Pyrophora", line: "Your attacks and spells may deal fire. Unarmed hits of 20+ inflict dazed.", changes: [] },
  { id: "tachytheria", name: "Tachytheria", line: "Dexterity one die up. Dexterity Checks that move a Clock move it 1 more.", changes: [DIE("dex", "DEX")], flags: { clockBonusAttr: "DEX" } },
  { id: "toxicophora", name: "Toxicophora", line: "Your attacks and spells may deal poison. Unarmed hits of 20+ inflict poisoned.", changes: [] },
];
const U = (s) => s.toUpperCase().replace(/ /g, "_");
const FORM_SUM = `(${FORMS.map((f) => `AE_COUNT_${U(f.name)}`).join(" + ")})`;
const FORM_NAMES = FORMS.map((f) => f.name).join(", ");
const MARK = { lifetimeMode: "persistent_counter", directorPermanent: true, crossScene: true, hidden: true, uncleansable: true, category: "marker" };
const formAes = (img, desc) => FORMS.map((f) => ({ name: f.name, img: img[f.name] ?? null, description: desc[f.name] ?? "", changes: f.changes,
  flags: { [M]: { tfaForm: f.id, category: "buff", lifetimeMode: "persistent_counter", directorPermanent: true, crossScene: true, ...(f.flags ?? {}) } } }));

// Remove every manifested form (Flying first, while Pterotheria still says it was ours).
const dropRows = (p) => [
  { effect_label: `${p}_unfly`, effect_kind: "remove_ae", ae_template_ref: "Flying", count: "all", on_empty: "skip", target_ref: "self",
    condition_formula: "AE_COUNT_PTEROTHERIA > 0", on_condition_fail: "skip" },
  { effect_label: `${p}_drop`, effect_kind: "remove_ae", ae_template_ref: `${FORM_NAMES}, Forms Kept, Grounded`, count: "all", on_empty: "skip", include_persistent: true,
    target_ref: "self", condition_formula: `${FORM_SUM} + AE_COUNT_FORMS_KEPT > 0`, on_condition_fail: "skip" },
];
const PAY = (p) => ({ effect_label: `${p}_pay`, effect_kind: "consume_resource", consume_resource: "hp", consume_amount: "floor(CUR_HP / 3)", target_ref: "self",
  condition_formula: "floor(CUR_HP / 3) > 0", on_condition_fail: "skip" });
const applyForm = (label, f, cond) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: f.name, ae_duplicate_mode: "replace",
  ae_duration_rounds: "scene", target_ref: "self", ...(cond ? { condition_formula: cond, on_condition_fail: "skip" } : {}) });
const FLY = (label, cond) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: "Flying", ae_duplicate_mode: "replace", ae_duration_rounds: "scene",
  target_ref: "self", ...(cond ? { condition_formula: cond, on_condition_fail: "skip" } : {}) });

const ELEMENT_FORMS = [
  { f: "Electrophora", el: "bolt", status: "Slow" },
  { f: "Pneumophora", el: "air", status: "Weak" },
  { f: "Pyrophora", el: "fire", status: "Dazed" },
  { f: "Toxicophora", el: "poison", status: "Poisoned" },
];
const STATUSES = "Dazed, Shaken, Slow, Weak, Enraged, Poisoned";

// ── Theriomorphosis ─────────────────────────────────────────────────────────
function theriomorphosis(icons) {
  const effects = [
    // pre_activate captures the menu pick before the card; RESOLVE replays it after the old forms end and the HP is paid.
    { effect_label: "tf_go", effect_kind: "chain", chain_steps: "tf_unfly, tf_drop, tf_pay, tf_menu, tf_extra" },
    ...dropRows("tf"),
    PAY("tf"),
    { effect_label: "tf_menu", effect_kind: "open_action_menu", menu_title: "Theriomorphosis", menu_label: "Theriomorphosis",
      menu_subtitle: "Costs ${floor(CUR_HP / 3)} HP. Your old forms end.",
      menu_pick_count: "2 + HAS_SKILL_GREATER_THERIOMORPHOSIS * ON_MY_TURN", menu_hide_disabled: true,
      menu_option_refs: FORMS.map((f) => `tf_o_${f.id}`).join(","),
      menu_option_labels: FORMS.map((f) => f.name).join("|"),
      menu_option_descriptions: FORMS.map((f) => f.line).join("|"),
      menu_option_icons: FORMS.map((f) => icons[f.name] ?? "").join("|") },
    ...FORMS.map((f) => ({ effect_label: `tf_o_${f.id}`, effect_kind: "chain", condition_formula: `HAS_SKILL_${U(f.name)} == 1`,
      chain_steps: f.id === "pterotheria" ? `tf_a_${f.id}, tf_fly` : `tf_a_${f.id}` })),
    ...FORMS.map((f) => applyForm(`tf_a_${f.id}`, f)),
    FLY("tf_fly"),
    // Greater Theriomorphosis: on your turn, one more action right away (not Theriomorphosis again).
    { effect_label: "tf_extra", effect_kind: "free_action", action_ref: "Attack,Skill,Spell,Guard,Hinder,Study,Equipment,Item,Objective",
      exclude_skill_refs: "Theriomorphosis", condition_formula: "HAS_SKILL_GREATER_THERIOMORPHOSIS == 1 && ON_MY_TURN == 1", on_condition_fail: "skip",
      menu_label: "Greater Theriomorphosis", menu_description: "Greater Theriomorphosis: one more action (not Theriomorphosis)." },
    // End rules: Guard, KO.
    { effect_label: "tf_end", effect_kind: "chain", chain_steps: "tf_unfly, tf_drop" },
    // Battle end: keep them into the next battle for 10 MP, or let them fade.
    { effect_label: "tf_carry", effect_kind: "confirm", confirm_title: "Theriomorphosis", confirm_button_refs: "tf_keep, tf_fade",
      confirm_message: "Keep your forms into the next battle for 10 MP?" },
    { effect_label: "tf_keep", effect_kind: "chain", chain_steps: "tf_keep_pay, tf_keep_mark", menu_label: "Keep them (10 MP)",
      condition_formula: "CUR_MP >= 10" },
    { effect_label: "tf_keep_pay", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "10", on_empty: "abort", target_ref: "self" },
    { effect_label: "tf_keep_mark", effect_kind: "apply_ae", ae_template_ref: "Forms Kept", ae_duplicate_mode: "replace", ae_duration_rounds: "scene", target_ref: "self" },
    { effect_label: "tf_fade", effect_kind: "chain", chain_steps: "tf_unfly, tf_drop", menu_label: "Let them fade" },
    // Next battle start: forms nobody paid for (prompt closed, too little MP) end; paid ones stay and the receipt goes.
    { effect_label: "tf_start", effect_kind: "chain", chain_steps: "tf_unkept, tf_kept" },
    { effect_label: "tf_unkept", effect_kind: "chain", chain_steps: "tf_unfly, tf_drop", condition_formula: "AE_COUNT_FORMS_KEPT == 0", on_condition_fail: "skip" },
    { effect_label: "tf_kept", effect_kind: "remove_ae", ae_template_ref: "Forms Kept", count: "all", on_empty: "skip", include_persistent: true, target_ref: "self" },
    // Element forms: retype (an "on" passive: the player switches it in the Passive Manager; it remembers).
    ...ELEMENT_FORMS.map(({ f, el }) => ({ effect_label: `tf_el_${el}`, effect_kind: "change_damage_element", change_element: el })),
    ...ELEMENT_FORMS.map(({ f, status }) => ({ effect_label: `tf_proc_${f.toLowerCase()}`, effect_kind: "apply_ae", ae_template_ref: status, target_ref: "trigger_subject" })),
    // Pterotheria: grounded until the start of your next turn.
    { effect_label: "tf_ground", effect_kind: "apply_ae", ae_template_ref: "Grounded", ae_duplicate_mode: "replace", ae_duration_rounds: "1",
      ae_lifetime_mode: "target_turn_start", target_ref: "self" },
    // Arpaktida: +5 on the first hit of your turn if a target is in Crisis; the marker spends it until your next turn.
    { effect_label: "tf_arp_dmg", effect_kind: "adjust_damage", damage_amount: "5", damage_operation: "add", damage_stage: "outgoing" },
    { effect_label: "tf_arp_spent", effect_kind: "apply_ae", ae_template_ref: "Arpaktida Spent", ae_duplicate_mode: "replace", ae_duration_rounds: "1",
      ae_lifetime_mode: "target_turn_start", target_ref: "self" },
    // Amphibia: +5 on HP recovery; then one status of your choice.
    { effect_label: "tf_amph_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: "5", target_ref: "self" },
    { effect_label: "tf_amph_cure", effect_kind: "remove_ae", ae_template_ref: STATUSES, count: "1", target_ref: "self",
      menu_title: "Amphibia", menu_subtitle: "Recover from one status effect." },
  ];
  const R = (o) => ({ reaction_source: "self", ...o });
  const reactions = [
    R({ reaction_effect_ref: "tf_end", reaction_trigger: "creature_guards", reaction_passive_mode: "force", condition_formula: `${FORM_SUM} > 0` }),
    R({ reaction_effect_ref: "tf_end", reaction_trigger: "creature_knocked_out", reaction_passive_mode: "force", condition_formula: `${FORM_SUM} > 0`, _key: "ko" }),
    { reaction_effect_ref: "tf_carry", reaction_trigger: "conflict_end", reaction_passive_mode: "force", reaction_passive_target: "self", condition_formula: `${FORM_SUM} > 0` },
    { reaction_effect_ref: "tf_start", reaction_trigger: "conflict_start", reaction_passive_mode: "force", reaction_passive_target: "self", condition_formula: `${FORM_SUM} + AE_COUNT_FORMS_KEPT > 0` },
    ...ELEMENT_FORMS.map(({ f, el }) => R({ reaction_effect_ref: `tf_el_${el}`, reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "on",
      condition_formula: `AE_COUNT_${U(f)} > 0 && (ACTION_IS_ATTACK == 1 || ACTION_IS_SPELL == 1) && DAMAGE_IS_HP == 1 && TRIGGER_DAMAGE_IS_${U(el)} == 0` })),
    ...ELEMENT_FORMS.map(({ f, el }) => R({ reaction_effect_ref: `tf_proc_${f.toLowerCase()}`, reaction_trigger: "creature_deals_damage", reaction_passive_mode: "force",
      condition_formula: `AE_COUNT_${U(f)} > 0 && USED_WEAPON_IS_UNARMED == 1 && TRIGGER_DAMAGE_IS_${U(el)} == 1 && HP_LOST >= 20` })),
    R({ reaction_effect_ref: "tf_ground", reaction_trigger: "creature_lose_resource", reaction_passive_mode: "force", reaction_cause_filter: "damage", reaction_resource_filter: "hp",
      condition_formula: "AE_COUNT_PTEROTHERIA > 0 && (TRIGGER_DAMAGE_IS_AIR + TRIGGER_DAMAGE_IS_BOLT + TRIGGER_DAMAGE_IS_ICE) >= 1" }),
    R({ reaction_effect_ref: "tf_arp_dmg", reaction_trigger: "creature_will_deal_damage", reaction_passive_mode: "force",
      condition_formula: "AE_COUNT_ARPAKTIDA > 0 && AE_COUNT_ARPAKTIDA_SPENT == 0 && ON_MY_TURN == 1 && DAMAGE_IS_HP == 1 && ANY_TARGET_HAS_CRISIS == 1" }),
    R({ reaction_effect_ref: "tf_arp_spent", reaction_trigger: "creature_deals_damage", reaction_passive_mode: "force",
      condition_formula: "AE_COUNT_ARPAKTIDA > 0 && AE_COUNT_ARPAKTIDA_SPENT == 0 && ON_MY_TURN == 1" }),
    R({ reaction_effect_ref: "tf_amph_heal", reaction_trigger: "creature_gain_resource", reaction_passive_mode: "force", reaction_resource_filter: "hp",
      reaction_max_per_round: "1", reaction_max_scope: "action", condition_formula: "AE_COUNT_AMPHIBIA > 0" }),
    R({ reaction_effect_ref: "tf_amph_cure", reaction_trigger: "creature_gain_resource", reaction_passive_mode: "ask", reaction_resource_filter: "hp",
      reaction_max_per_round: "1", reaction_max_scope: "action", condition_formula: "AE_COUNT_AMPHIBIA > 0 && STATUS_COUNT > 0" }),
  ];
  return { effects, reactions };
}

// ── Genoclepsis ─────────────────────────────────────────────────────────────
function genoclepsis() {
  const effects = [
    { effect_label: "gc_go", effect_kind: "chain", chain_steps: "gc_reveal, gc_pick, gc_ask" },
    { effect_label: "gc_reveal", effect_kind: "show_species", target_ref: "trigger_subject" },
    // The GM's pick (menu_responder "enemy": no player owns the NPC, so the GM answers), Species suggestions first.
    { effect_label: "gc_pick", effect_kind: "open_action_menu", menu_title: "Genoclepsis", menu_label: "Genoclepsis",
      menu_subtitle: "GM: choose the forms this creature lends the Mutant.", menu_pick_count: "SL", menu_responder: "enemy",
      menu_dynamic_source: "therioforms", menu_option_refs: FORMS.map((f) => `gc_o_${f.id}`).join(","),
      condition_formula: "HAS_SKILL_THERIOMORPHOSIS == 1", on_condition_fail: "skip" },
    ...FORMS.map((f) => ({ effect_label: `gc_o_${f.id}`, effect_kind: "chain", chain_steps: `gc_m_${f.id}, gc_n_${f.id}` })),
    ...FORMS.map((f) => ({ effect_label: `gc_m_${f.id}`, effect_kind: "apply_ae", ae_template_ref: `Geno ${f.name}`, ae_duplicate_mode: "replace",
      ae_duration_rounds: "scene", target_ref: "self" })),
    ...FORMS.map((f) => ({ effect_label: `gc_n_${f.id}`, effect_kind: "notify", notify_type: "card", notify_abort: false, notify_message: `Genoclepsis: ${f.name}` })),
    { effect_label: "gc_ask", effect_kind: "confirm", confirm_title: "Genoclepsis", confirm_button_refs: "gc_yes, gc_no",
      confirm_message: "Manifest these forms now? It costs a third of your current HP, and your current forms end.", confirm_cancel_label: "Not now",
      condition_formula: `${FORMS.map((f) => `AE_COUNT_GENO_${U(f.name)}`).join(" + ")} > 0`, on_condition_fail: "skip" },
    { effect_label: "gc_yes", effect_kind: "chain", menu_label: "Manifest now",
      chain_steps: ["gc_unfly", "gc_drop", "gc_pay", ...FORMS.map((f) => `gc_a_${f.id}`), "gc_fly", "gc_unmark"].join(", ") },
    { effect_label: "gc_no", effect_kind: "chain", chain_steps: "gc_unmark", menu_label: "Not now" },
    ...dropRows("gc"),
    PAY("gc"),
    ...FORMS.map((f) => applyForm(`gc_a_${f.id}`, f, `AE_COUNT_GENO_${U(f.name)} > 0`)),
    FLY("gc_fly", "AE_COUNT_GENO_PTEROTHERIA > 0"),
    { effect_label: "gc_unmark", effect_kind: "remove_ae", ae_template_ref: FORMS.map((f) => `Geno ${f.name}`).join(", "), count: "all", on_empty: "skip",
      include_persistent: true, target_ref: "self" },
  ];
  const reactions = [
    { reaction_effect_ref: "gc_go", reaction_trigger: "creature_deals_damage", reaction_passive_mode: "force", reaction_source: "self",
      reaction_max_per_round: "1", reaction_max_scope: "target", condition_formula: "SUBJECT_IS_NPC == 1 && DAMAGE_IS_HP == 1" },
  ];
  return { effects, reactions };
}

// ── Ecdysis ─────────────────────────────────────────────────────────────────
const SHED = [["air", 2], ["bolt", 3], ["dark", 4], ["earth", 5], ["fire", 6], ["ice", 7], ["light", 8], ["poison", 9]];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const SHED_NAMES = SHED.map(([e]) => `Ecdysis ${cap(e)}`).join(", ");
function ecdysis() {
  const effects = [
    { effect_label: "ec_pay", effect_kind: "consume_resource", consume_resource: "hp", consume_amount: "10", on_empty: "abort", target_ref: "self" },
    { effect_label: "ec_clear", effect_kind: "remove_ae", ae_template_ref: SHED_NAMES, count: "all", on_empty: "skip", include_persistent: true, target_ref: "self" },
    ...SHED.map(([e]) => ({ effect_label: `ec_to_${e}`, effect_kind: "chain", chain_steps: `ec_pay, ec_clear, ec_${e}, ec_greater` })),
    ...SHED.map(([e]) => ({ effect_label: `ec_${e}`, effect_kind: "apply_ae", ae_template_ref: `Ecdysis ${cap(e)}`, ae_duplicate_mode: "replace", target_ref: "self" })),
    // Greater Ecdysis: either or both, picked on the same prompt.
    { effect_label: "ec_greater", effect_kind: "open_action_menu", menu_title: "Greater Ecdysis", menu_subtitle: "Shed more with your skin.", menu_pick_count: "2",
      menu_option_refs: "ec_g_status,ec_g_spells", menu_option_labels: "Statuses|Scene spells",
      menu_option_descriptions: "Recover from all status effects.|End every spell with a Scene duration on you.",
      condition_formula: "HAS_SKILL_GREATER_ECDYSIS == 1", on_condition_fail: "skip" },
    { effect_label: "ec_g_status", effect_kind: "remove_ae", ae_template_ref: STATUSES, count: "all", on_empty: "skip", target_ref: "self" },
    { effect_label: "ec_g_spells", effect_kind: "remove_scene_spells", target_ref: "self" },
  ];
  const reactions = SHED.map(([e]) => ({ reaction_effect_ref: `ec_to_${e}`, reaction_trigger: "creature_lose_resource", reaction_passive_mode: "ask", reaction_source: "self",
    reaction_cause_filter: "damage", reaction_resource_filter: "hp", condition_formula: `CUR_HP > 10 && TRIGGER_DAMAGE_IS_${U(e)} == 1 && AE_COUNT_ECDYSIS_${U(e)} == 0` }));
  const aes = SHED.map(([e, n]) => ({ name: `Ecdysis ${cap(e)}`, changes: [{ key: `affinity_${n}`, mode: 5, priority: 20, value: "aeAffinityFloor(\"RS\")" }],
    flags: { [M]: { category: "buff", lifetimeMode: "persistent_counter", directorPermanent: true, crossScene: true } } }));
  return { effects, reactions, aes };
}

// ── Biophagy ────────────────────────────────────────────────────────────────
const BIOPHAGY = {
  effects: [
    { effect_label: "bio_go", effect_kind: "chain", chain_steps: "bio_hp, bio_mp" },
    { effect_label: "bio_hp", effect_kind: "grant", grant_resource: "hp", grant_amount: "SL * 5", target_ref: "self" },
    { effect_label: "bio_mp", effect_kind: "grant", grant_resource: "mp", grant_amount: "4 + SL_THERIOMORPHOSIS", target_ref: "self",
      condition_formula: "AE_COUNT_NEUROPHAGODIA > 0", on_condition_fail: "skip" },
  ],
  reactions: [
    { reaction_effect_ref: "bio_go", reaction_trigger: "creature_deals_damage", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_max_per_round: "1", reaction_max_scope: "action",
      condition_formula: "HAS_STATUS_CRISIS == 1 && HP_LOST > 0 && (ACTION_IS_ATTACK == 1 || ACTION_IS_OFFENSIVE_SPELL == 1)" },
  ],
};

const NOTE = {
  "Theriomorphosis": "Automated: the action ends your old forms, pays a third of your current HP and lets you pick up to 2 learned forms (3 on your turn with Greater Theriomorphosis). Forms end on Guard, KO, a new transformation, and at battle end unless you pay 10 MP to keep them into the next battle. Element forms retype your damage automatically: switch that off in the Passive Manager. Ending your forms whenever you like is not automated (ask the GM to remove them).",
  "Greater Theriomorphosis": "Automated: on your turn, Theriomorphosis picks up to 3 forms, then you get one more action right away (not Theriomorphosis).",
  "Genoclepsis": "Automated: the first time your damage lands on each NPC in a battle, its Species is revealed and the GM picks SL forms (the book's suggestions for that Species come first). You then choose whether to manifest them now for a third of your current HP, with no action.",
  "Biophagy": "Automated: after your attack or offensive spell makes a creature lose HP while you are in Crisis, you're asked. Yes: recover SL x 5 HP (and MP with Neurophagodia).",
  "Ecdysis": "Automated: after non-physical damage, if you have more than 10 HP, you're asked. Yes: pay 10 HP and gain Resistance to that damage type until you shed again.",
  "Greater Ecdysis": "Automated: when you shed with Ecdysis, you also choose to recover from all status effects and/or end every Scene-long spell on you.",
};

export async function migrate(game, log = () => {}) {
  const out = [];
  // Form art + book text come from the world's own form items (the AE tooltip shows the book's form text verbatim).
  const icons = {}, desc = {};
  for (const f of FORMS) {
    const w = game.items.find((i) => i.name === f.name && i.type === "equippableItem" && i.system?.props?.class === "Mutant");
    if (!w) { out.push(`! ${f.name}: not in the world`); continue; }
    icons[f.name] = w.img ?? null;
    desc[f.name] = String(w.system?.props?.description ?? "");
  }
  const T = theriomorphosis(icons), G = genoclepsis(), E = ecdysis();
  const forms = formAes(icons, desc);
  const SPEC = {
    // Cost text: display only, the chain pays the HP (one cost source). "⅓" has no digit, so no parser bills it.
    "Theriomorphosis": { props: { isReaction: true, cost: "⅓ current HP", on_activate_effect_ref: "tf_go", pre_activate_effect_ref: "tf_go", implementation_note: NOTE.Theriomorphosis },
      effects: T.effects, reactions: T.reactions,
      aes: [...forms,
        { name: "Forms Kept", img: null, changes: [], flags: { [M]: { ...MARK } } },
        { name: "Arpaktida Spent", img: null, changes: [], flags: { [M]: { hidden: true, uncleansable: true, category: "marker" } } }] },
    "Genoclepsis": { props: { isReaction: true, implementation_note: NOTE.Genoclepsis }, effects: G.effects, reactions: G.reactions,
      aes: [...forms, ...FORMS.map((f) => ({ name: `Geno ${f.name}`, img: null, changes: [], flags: { [M]: { ...MARK } } }))] },
    "Ecdysis": { props: { isReaction: true, implementation_note: NOTE.Ecdysis }, effects: E.effects, reactions: E.reactions, aes: E.aes },
    "Greater Ecdysis": { props: { implementation_note: NOTE["Greater Ecdysis"] } },
    "Biophagy": { props: { isReaction: true, implementation_note: NOTE.Biophagy }, effects: BIOPHAGY.effects, reactions: BIOPHAGY.reactions },
    "Greater Theriomorphosis": { props: { implementation_note: NOTE["Greater Theriomorphosis"] } },
  };
  // The forms: learned passive cards (no cost, never an action).
  for (const f of FORMS) SPEC[f.name] = { props: { skill_type: "Passive", cost: "", isFacet: true, implementation_note: `Learned form: Theriomorphosis manifests it. ${f.line}` } };

  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      if (s.reactions) upsertReactions(it, s.reactions, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        n += await syncAes(it, s.aes);
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}

// Reaction rows are keyed by effect ref + trigger (Theriomorphosis's tf_end answers both Guard and KO).
function upsertReactions(item, rows, upd) {
  const field = "reaction_config_table";
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const raw of rows) {
    const { _key, ...row } = raw;
    const k = live.find((x) => String(t[x]?.reaction_effect_ref ?? "").trim() === row.reaction_effect_ref && String(t[x]?.reaction_trigger ?? "") === row.reaction_trigger);
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
