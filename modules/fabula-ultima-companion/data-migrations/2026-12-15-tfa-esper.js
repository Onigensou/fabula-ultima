/**
 * Migration: 2026-12-15-tfa-esper  (Techno Fantasy Atlas: Esper complete)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-15 (user: build the approved TFA plan end to end, plan page r1-r6:
 * https://claude.ai/artifact/GnBjtmzuCSVT1QLV65DRqA). Book text is untouched; only rows, AEs, flags and
 * implementation_note are written. Every copy (world, class sheets, actors, unlinked tokens), by name.
 *  - One gift per event: the four "when you deal damage" gifts (Thermo / Atmo / Gravito / Photokinesis) are ONE offer on
 *    Psychic Gifts (pg_kin_offer), listing only the elements of the gifts you own. Each pick pays max(5, 5 × sections)
 *    MP, changes the element, adds 2 + sections damage, then fills 1 section. Gravitokinesis also grounds every flying
 *    creature it hit (Grounded). Thermokinesis's own offer row is retired (no second pill); the always-on AEs of
 *    Atmo / Gravito / Photokinesis are switched off (disabled, not deleted).
 *  - Psychic Field: the same offer on an ALLY's damage (a second pg_kin_offer row, reaction_source ally; engine: the
 *    will_deal_damage observer scan). Psychic Shield then covers you and every allied target of the check.
 *  - Psychic Shield: an offer when an enemy's Accuracy / Magic Check against you would hit but would miss against
 *    WLP die + 2 × sections ("you may still use your normal score if better" = raise_to). Always-on AE switched off.
 *  - Clairvoyance: the question box (whispered to the GM, answer whispered back), once per NPC
 *    (SUBJECT_MARKED_CLAIRVOYANCE); the Bond event runs from esper/esper-clairvoyance.js.
 *  - Psychic Backlash: also after an enemy wins an Opposed Check against you (creature_loses_opposed_check).
 *  - Life Transference: gift cost + clock fill + level 20 / 40 bonus; only after enemies lose HP.
 *  - Hypercognition: verses too (Magichant chain gains mc_hc, effect kind chanter_hypercog).
 *  - PC fix: an actor that owns a gift but not Psychic Gifts (Fjord) gets Psychic Gifts at SL = gifts owned, since the
 *    gifts now run from it.
 * Updates and creates only (a retired row is marked $deleted, an old AE disabled). Idempotent.
 */
export const key = "2026-12-15-tfa-esper";
export const description = "Esper complete: one kinesis offer on Psychic Gifts (+ Psychic Field on allies), Psychic Shield offer, Clairvoyance question box + once per NPC, Psychic Backlash on Opposed Checks, Life Transference cost/clock, Hypercognition on verses.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const liveRows = (item, field) => Object.entries(item.system?.props?.[field] ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);

// Upsert rows matched by keyFn (a row's identity); new rows go to the next free index.
function upsertRows(item, field, keyFn, rows, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => keyFn(t[x]) === keyFn(row));
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRef = (r) => String(r?.reaction_effect_ref ?? "").trim();
const byRefTrigger = (r) => `${byRef(r)}::${String(r?.reaction_trigger ?? "").trim()}`;
const byRefSource = (r) => `${byRef(r)}::${String(r?.reaction_source ?? "").trim() || "self"}`;
function patchRows(item, field, match, fields, upd) {
  for (const [k, r] of liveRows(item, field)) {
    if (!match(r)) continue;
    for (const [f, v] of Object.entries(fields)) if (!same(r[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}

// ── Shared pieces ───────────────────────────────────────────────────────────
const CLOCK = "AE_CHARGES_BRAINWAVE_CLOCK";
const GIFT_MP = `max(5, ${CLOCK} * 5)`;
const LV_BONUS = "(CHAR_LEVEL >= 20) * 10 + (CHAR_LEVEL >= 40) * 10";
const pay = (label) => ({ effect_label: label, effect_kind: "consume_resource", consume_resource: "mp", consume_amount: GIFT_MP, on_empty: "abort", target_ref: "self" });
const fill = (label, selfLabel) => ({ effect_label: label, effect_kind: "apply_ae", ae_template_ref: "Brainwave Clock", ae_duplicate_mode: "add_charges",
  ae_initial_charges: "1", ae_initial_charges_max: "4", target_ref: selfLabel });
const self = (label) => ({ effect_label: label, effect_kind: "targeting", candidate_source: "self" });

// The kinesis gifts: element pairs, the gift that grants them, the anim hook.
const KIN = [
  { gift: "Thermokinesis", els: ["fire", "ice"], take: "es_thermo" },
  { gift: "Atmokinesis", els: ["air", "bolt"], take: "es_atmo" },
  { gift: "Gravitokinesis", els: ["earth", "physical"], land: true, take: "es_gravito" },
  { gift: "Photokinesis", els: ["dark", "light"], take: "es_photo" },
];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const has = (gift) => `HAS_SKILL_${gift.toUpperCase()}`;
const OWNS_ANY_KINESIS = `${KIN.map((k) => has(k.gift)).join(" + ")} >= 1`;

function kinesisRows() {
  const rows = [
    { effect_label: "pg_kin_offer", effect_kind: "open_action_menu", menu_title: "Psychic Gifts", menu_pick_count: "1",
      menu_subtitle: "One gift: the damage changes type and deals 2 extra damage, +1 per filled Brainwave section",
      menu_option_labels: KIN.flatMap((k) => k.els.map(cap)).join("|"),
      menu_option_refs: KIN.flatMap((k) => k.els.map((e) => `pg_k_${e}`)).join(","),
      menu_option_descriptions: KIN.flatMap((k) => k.els.map((e) => `${k.gift}: becomes ${cap(e)}; +2 damage (+1 per filled section)${k.land ? "; flying creatures hit must land" : ""}`)).join("|") },
    pay("pg_pay"),
    { effect_label: "pg_bonus", effect_kind: "adjust_damage", damage_operation: "add", damage_amount: `2 + ${CLOCK}`, damage_stage: "outgoing" },
    fill("pg_fill", "pg_self"),
    // Gravitokinesis: every flying creature the damage hit is forced to land (Grounded, until the end of the round).
    { effect_label: "pg_flyers", effect_kind: "targeting", candidate_source: "hit_action_targets", mode: "all", auto_target: "skip", allow_empty: true,
      target_filter: "HAS_STATUS_FLYING == 1" },
    { effect_label: "pg_land", effect_kind: "apply_ae", ae_template_ref: "Grounded", ae_duplicate_mode: "replace", target_ref: "pg_flyers" },
  ];
  for (const k of KIN) for (const e of k.els) {
    rows.push({ effect_label: `pg_k_${e}`, effect_kind: "chain", menu_label: cap(e), condition_formula: `${has(k.gift)} >= 1`,
      chain_steps: ["pg_pay", `pg_el_${e}`, "pg_bonus", ...(k.land ? ["pg_land"] : []), `pg_anim_${e}`, "pg_fill"].join(", ") });
    rows.push({ effect_label: `pg_el_${e}`, effect_kind: "change_damage_element", change_element: e });
    // Anim hook: the gift's take in the TFA family (scripts/tfa/tfa-anim.js "<skill>#<take>:<element>"), on the creatures hit.
    rows.push({ effect_label: `pg_anim_${e}`, effect_kind: "play_animation", action_ref: `${k.gift}#${k.take}:${e}`, target_ref: "hit_action_targets" });
  }
  return rows;
}

const SHIELD_VALUE = `WLP_CURRENT_DIE + ${CLOCK} * 2`;
// Offered only when it matters: the check would hit the target's own score but miss the shield's.
const SHIELD_COND = "ATTACK_IS_CRIT == 0 && ATTACK_IS_FUMBLE == 0 && ATTACK_VS_DEF + ATTACK_VS_MDEF >= 1"
  + " && ATTACK_CHECK_RESULT >= ATTACK_VS_DEF * TARGET_DEF + ATTACK_VS_MDEF * TARGET_MDEF"
  + ` && ATTACK_CHECK_RESULT < ${SHIELD_VALUE}`;

export const SPEC = {
  "Psychic Gifts": {
    props: { isReaction: true, implementation_note: "Automated. The Brainwave Clock empties at the start of each conflict. When you deal damage you're asked once (one gift per event): pick an element from the damage gifts you own. You pay max(5, 5 × filled sections) MP, the damage changes type and deals 2 extra damage +1 per filled section, then 1 section fills. Gravitokinesis also grounds every flying creature it hits. With Psychic Field you're also asked when an ally deals damage." },
    reactions: [
      { reaction_effect_ref: "pg_kin_offer", reaction_trigger: "creature_will_deal_damage", reaction_source: "self", reaction_passive_mode: "ask",
        condition_formula: OWNS_ANY_KINESIS },
      // Psychic Field: "when an ally who is able to hear you deals damage" (every ally in the battle who isn't knocked out).
      { reaction_effect_ref: "pg_kin_offer", reaction_trigger: "creature_will_deal_damage", reaction_source: "ally", reaction_passive_mode: "ask",
        condition_formula: `HAS_SKILL_PSYCHIC_FIELD == 1 && (${OWNS_ANY_KINESIS})` },
    ],
    effects: [
      ...kinesisRows(),
      self("pg_self"),
    ],
    reactionKey: byRefSource,
  },

  "Thermokinesis": {
    props: { implementation_note: "Automated through Psychic Gifts: when you deal damage, pick Fire or Ice there (one gift per event)." },
    // Retire the old own offer: Psychic Gifts asks once for every damage gift.
    patch: (it, upd) => { for (const [k, r] of liveRows(it, "reaction_config_table")) if (r.reaction_effect_ref === "therm_offer") upd[`system.props.reaction_config_table.${k}.$deleted`] = true; },
    offAes: /^Thermokinesis \(/,
  },
  "Atmokinesis": { props: { implementation_note: "Automated through Psychic Gifts: when you deal damage, pick Air or Bolt there (one gift per event)." }, offAes: /^Atmokinesis \(/ },
  "Gravitokinesis": { props: { implementation_note: "Automated through Psychic Gifts: when you deal damage, pick Earth or Physical there (one gift per event). Every flying creature the damage hits is Grounded." }, offAes: /^Gravitokinesis \(/ },
  "Photokinesis": { props: { implementation_note: "Automated through Psychic Gifts: when you deal damage, pick Dark or Light there (one gift per event)." }, offAes: /^Photokinesis \(/ },

  "Psychic Shield": {
    props: { isReaction: true, implementation_note: "Automated: when an enemy's Accuracy or Magic Check would hit you but would miss a Defense / Magic Defense of your WLP die + 2 per filled section, you're asked. Yes: that score is used for the Check, you pay max(5, 5 × sections) MP and 1 section fills. With Psychic Field it covers you and every ally the Check targets." },
    reactions: [
      { reaction_effect_ref: "ps_go", reaction_trigger: "creature_targeted_by_action", reaction_source: "self", reaction_passive_mode: "ask",
        reaction_action_intent: "harmful", condition_formula: `HAS_SKILL_PSYCHIC_FIELD == 0 && ${SHIELD_COND}` },
      { reaction_effect_ref: "ps_go_field", reaction_trigger: "creature_targeted_by_action", reaction_source: "party", reaction_passive_mode: "ask",
        reaction_action_intent: "harmful", condition_formula: `HAS_SKILL_PSYCHIC_FIELD == 1 && ${SHIELD_COND}` },
    ],
    effects: [
      { effect_label: "ps_go", effect_kind: "chain", chain_steps: "ps_raise, ps_pay, ps_anim, ps_fill" },
      { effect_label: "ps_go_field", effect_kind: "chain", chain_steps: "ps_raise_all, ps_pay, ps_anim, ps_fill" },
      { effect_label: "ps_raise", effect_kind: "adjust_defense", defense_operation: "raise_to", defense_amount: SHIELD_VALUE },
      { effect_label: "ps_raise_all", effect_kind: "adjust_defense", defense_operation: "raise_to", defense_amount: SHIELD_VALUE, defense_slot: "ally_targets" },
      pay("ps_pay"),
      { effect_label: "ps_anim", effect_kind: "play_animation", action_ref: "Psychic Shield#es_shield", target_ref: "self" },
      fill("ps_fill", "ps_self"),
      self("ps_self"),
    ],
    reactionKey: byRef,
    offAes: /^Psychic Shield$/,
    clockAe: true,
  },

  "Psychic Field": {
    props: { implementation_note: "Automated: your damage gifts (Psychic Gifts' offer) are also offered when an ally deals damage, and Psychic Shield covers you and every ally the enemy's Check targets." },
  },

  "Clairvoyance": {
    props: { isReaction: true, implementation_note: "Automated. When an NPC becomes your focus (Cognitive Focus) or when you write a Bond towards an NPC on your sheet, you're asked. Yes: pay max(5, 5 × sections) MP, a question box opens in chat; your question is whispered to the GM and the answer comes back to you. Then 1 section fills. Once per NPC." },
    reactions: [
      { reaction_effect_ref: "cv_offer", reaction_trigger: "creature_status_applied",
        condition_formula: "CAUSE_IS_SELF == 1 && SUBJECT_IS_NPC == 1 && SUBJECT_MARKED_CLAIRVOYANCE == 0" },
    ],
    effects: [
      { effect_label: "cv_go", effect_kind: "chain", chain_steps: "cv_pay, cv_ask, cv_anim, cv_fill" },
      { effect_label: "cv_ask", effect_kind: "clairvoyance_ask" },
      { effect_label: "cv_anim", effect_kind: "play_animation", action_ref: "Clairvoyance#es_clair", target_ref: "trigger_subject" },
    ],
    reactionKey: byRef,
  },

  "Psychic Backlash": {
    props: { isReaction: true, implementation_note: "Automated: after an enemy makes you lose HP, or wins an Opposed Check against you, you're asked. Yes: pay max(5, 5 × sections) MP; that enemy loses 5 MP +5 per section (+10 at level 20, +20 at level 40) and suffers dazed or shaken (your pick). Then 1 section fills." },
    reactions: [
      { reaction_effect_ref: "pb_offer", reaction_trigger: "creature_loses_opposed_check", reaction_source: "self", reaction_passive_mode: "ask",
        reaction_damage_source: "enemy" },
    ],
    effects: [
      { effect_label: "pb_go_dazed", effect_kind: "chain", chain_steps: "pb_pay, pb_drain, pb_dazed, pb_anim, pb_fill" },
      { effect_label: "pb_go_shaken", effect_kind: "chain", chain_steps: "pb_pay, pb_drain, pb_shaken, pb_anim, pb_fill" },
      { effect_label: "pb_anim", effect_kind: "play_animation", action_ref: "Psychic Backlash#es_backlash", target_ref: "cause_actor" },
    ],
    reactionKey: byRefTrigger,
  },

  "Life Transference": {
    props: { isReaction: true, implementation_note: "Automated: after your action makes one or more enemies lose HP, if you or an ally who is your focus is in Crisis, you're asked. Yes: pay max(5, 5 × sections) MP; the chosen creature recovers 5 HP +5 per section (+10 at level 20, +20 at level 40). Then 1 section fills." },
    reactions: [
      { reaction_effect_ref: "lt_react", reaction_trigger: "creature_completes_action", reaction_action_target: "enemy" },
    ],
    effects: [
      { effect_label: "lt_react", effect_kind: "chain", chain_steps: "lt_pay, lt_anim, lt_heal, lt_fill" },
      pay("lt_pay"),
      { effect_label: "lt_heal", effect_kind: "grant", grant_resource: "hp", grant_amount: `5 + ${CLOCK} * 5 + ${LV_BONUS}`, target_ref: "lt_pick" },
      fill("lt_fill", "lt_self"),
      self("lt_self"),
    ],
    reactionKey: byRef,
    clockAe: true,
  },

  "Reassuring Presence": {
    effects: [
      { effect_label: "rp_go", effect_kind: "chain", chain_steps: "rp_pay, rp_anim, rp_mp, rp_cure, rp_fill" },
      { effect_label: "rp_anim", effect_kind: "play_animation", action_ref: "Reassuring Presence#es_reassure", target_ref: "action_targets" },
    ],
  },

  // Hypercognition on verses: mc_hc between the volume's targeting rows and the MP bill.
  "Magichant": {
    patch: (it, upd) => {
      const OLD = "mc_compose, mc_low, mc_med, mc_high, mc_mp, mc_fp, mc_sing";
      const NEW = "mc_compose, mc_low, mc_med, mc_high, mc_hc, mc_mp, mc_fp, mc_sing";
      if (!liveRows(it, "effect_table").some(([, r]) => r.effect_label === "mc_go")) return;
      patchRows(it, "effect_table", (r) => r.effect_label === "mc_go" && r.chain_steps === OLD, { chain_steps: NEW }, upd);
      upsertRows(it, "effect_table", byLabel, [{ effect_label: "mc_hc", effect_kind: "chanter_hypercog" }], upd);
    },
  },
  "Hypercognition": {
    props: { implementation_note: "Automated: spells (cost row) and Magichant verses that include your focus among their targets cost SL less MP, or SL × 2 less when your focus is the only target (minimum 0)." },
  },
};

// The world master's Brainwave Clock template (Psychic Gifts carries it), for items whose fill needs it on the carrier.
function clockTemplate() {
  const src = game.items.find((i) => i.name === "Psychic Gifts" && i.type === "equippableItem")
    ?? [...game.actors].flatMap((a) => [...a.items]).find((i) => i.name === "Psychic Gifts");
  const ae = src?.effects?.find?.((e) => e.name === "Brainwave Clock");
  return ae ? { name: ae.name, img: ae.img, changes: [], transfer: false, disabled: false, flags: { [M]: foundry.utils.deepClone(ae.flags?.[M] ?? {}) } } : null;
}

async function offAes(it, re) {
  let n = 0;
  for (const e of it.effects) {
    if (!re.test(e.name) || (e.disabled && !e.transfer)) continue;
    await e.update({ disabled: true, transfer: false });
    n++;
  }
  return n;
}

// PC fix: an actor with a gift but no Psychic Gifts gets Psychic Gifts (SL = gifts owned): the gifts run from it now.
const GIFTS = ["Atmokinesis", "Clairvoyance", "Gravitokinesis", "Life Transference", "Photokinesis", "Psychic Backlash", "Psychic Shield", "Reassuring Presence", "Thermokinesis"];
async function giveGifts(out) {
  const master = game.items.find((i) => i.name === "Psychic Gifts" && i.type === "equippableItem");
  if (!master) { out.push("! Psychic Gifts: no world master"); return; }
  for (const a of game.actors) {
    if (a.items.some((i) => i.name === "Psychic Gifts")) continue;
    const props = a.system?.props ?? {};
    if (String(props.npc_rank ?? "").trim() || String(props.species ?? "").trim()) continue;   // PCs only
    const n = a.items.filter((i) => GIFTS.includes(i.name)).length;
    if (!n) continue;
    const data = master.toObject();
    delete data._id;
    data.system.props.level = Math.min(5, n);
    try { await a.createEmbeddedDocuments("Item", [data]); out.push(`+ ${a.name}: Psychic Gifts SL ${Math.min(5, n)} (owned ${n} gift(s) without it)`); }
    catch (e) { out.push(`! ${a.name}: Psychic Gifts ${e.message}`); }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  const clock = clockTemplate();
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.reactions) upsertRows(it, "reaction_config_table", s.reactionKey ?? byRef, s.reactions, upd);
      if (s.effects) upsertRows(it, "effect_table", byLabel, s.effects, upd);
      if (s.patch) s.patch(it, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        if (s.offAes) n += await offAes(it, s.offAes);
        if (s.clockAe && clock && !it.effects.some((e) => e.name === "Brainwave Clock")) { await it.createEmbeddedDocuments("ActiveEffect", [clock]); n++; }
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await giveGifts(out); } catch (e) { out.push(`! giveGifts: ${e.message}`); }
  for (const l of out) log(l);
  return out;
}
