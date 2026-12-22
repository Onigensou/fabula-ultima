/**
 * Migration: 2026-12-18-tailor  (custom class: Tailor automated)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-18 (user: Tailor tuning page r1–r5 all approved, "go ahead and start":
 * https://claude.ai/artifact/J5ZxgznZPwmWjYsydipLtS). Custom class (not book text): the approved "now" lines replace
 * the old wording on every copy (world masters, the Tailor class sheet's copies + its class_skill / class_facet tables,
 * actors, unlinked tokens). Runtime: scripts/tailor/ (tailor-rules.js tokens, tailor-battle.js effect kinds) and the
 * Life Thread card mutation (card-mutations.js).
 *  - Taking Measurement: on_activate tailor_model (the Model link: "Model" AE on the ally, "Tailor" AE on you).
 *  - Shared Attribution: Protect-style ask on creature_targeted_by_action → 1 IP → life_thread (−SL, then split).
 *  - Our Bond Is Unbreakable: ask after the Model's item (creature_completes_item) → how many IP → tailor_bond_pay.
 *  - Looking Fabulous!: max SL 3, check_buff TAILOR_FAB on style checks (persuade / intimidation / dancing / appearance).
 *  - Dance of the Marionette: 2–6 IP → summon "Marionette" (kind marionette, one at a time); destroyed if you fall.
 *  - Down to Size: menu of Attributes (20 MP each, up to 2), d6 floor, "debuff" tag (Recovery clears it).
 *  - Extra Spindle: free action, menu of your Spell effects → copies on your Model (10 MP each, up to 2).
 *  - Keywords: Model, Measured, Style (journals).  Template actor: Marionette (cloned look from the Training Dummy).
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-18-tailor";
export const description = "Tailor automated: Model link + Measured mark + rider, Life Thread (Shared Attribution), Our Bond IP, Looking Fabulous! Style (max SL 3), Marionette summon, Down to Size, Extra Spindle; approved text; Model / Measured / Style keywords.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];
const CLASS_ID = "xFvYvNVewhgbS1I2";
export const ID = {
  marionette: "TlrMarionette001", donor: "UJl7NDpLj6L3AE13",
  jModel: "TailorModelKw001", jModelP: "TailorModelKwP01",
  jMeasured: "TailorMeasureK01", jMeasuredP: "TailorMeasureP01",
  jStyle: "TailorStyleKw001", jStyleP: "TailorStyleKwP01",
};

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && !i.flags?.[M]?.coreAction);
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

const P = (s) => `<p>${s}</p>`;
const B = (s) => `<strong>${s}</strong>`;
export const TEXT = {
  "Taking Measurement": P(`As an ${B("【🥋 Equipment】")} action, spend 20 Mind Points to choose another Player Character as your ${B("Model")}. Outside of conflicts this takes no action. Your ${B("Model")} stays until you choose another, they leave the party, or you rest.`)
    + P(`The last enemy that dealt damage to you or your ${B("Model")} is ${B("Measured")}. You and your ${B("Model")} deal ${B("【SL + your Bond strength toward your Model】")} extra damage to it with Attacks and Spells.`)
    + P(`${B("Skill Enhancement")} Lv. 20 ― +2 extra damage · Lv. 30 ― +3 · Lv. 40 ― +4 · Lv. 50 ― +5.`),
  "Looking Fabulous!": P(`Each item you have equipped gives ${B("Style")} by its rarity: Uncommon 1, Rare 2, Legendary 3. You and your ${B("Model")} gain +1 for every 3 ${B("Style")} (at most ${B("【SL】")}) on ${B("【❗ Objective】")} actions and Opposed Checks related to your demeanor, appearance, or equipment.`),
  "Tailor-Made": P(`Once per rest scene, you may destroy an item with a quality to add that quality to an item of the same type that doesn't have a quality. Rare Items created this way are worth ${B("【80 × your Tailor level】")} extra zenit.`),
};
// Marionette / Extra Spindle / Down to Size keep their text and gain the approved line(s) at the end.
export const ADD = {
  "Dance of the Marionette": P(`${B("Changed:")} Level equal to half your level (minimum 10). Its attributes are all d8. Maximum HP ${B("【8 × Inventory Points spent + your level】")}. It also falls apart when you rest.`),
  "Extra Spindle": P(`${B("X = 20")} (up to two Spell effects each turn).`),
  "Down to Size": P(`Champion-rank NPCs count as Villains for this effect.`),
};

const LINKED = "TAILOR_LINKED_SUBJECT == 1";
export const SPEC = {
  "Taking Measurement": {
    animSolo: { family: "tlr", move: "tl_measure", turn: "tl_measure" },
    props: { on_activate_effect_ref: "tm_go", skill_target: "One Ally", cost: "20 MP",
      implementation_note: "Automated: Skills → Taking Measurement → pick another Player Character, not a summon, companion or guest (your action this turn, 20 MP). Outside battle: Party Menu → Class → Tailor → Model (free, 20 MP). The ally gets the Model status, you get the Tailor status. The last enemy that damages either of you becomes Measured; your and your Model's Attacks and Spells deal it the extra damage (shown on the Measured status). The link ends when you pick another Model or rest." },
    effects: [{ effect_label: "tm_go", effect_kind: "tailor_model", target_ref: "action_targets" }],
  },
  "Shared Attribution": {
    animSolo: { family: "tlr", move: "tl_thread", turn: "none" },
    props: { isReaction: true,
      implementation_note: "Automated: when an enemy's damaging action targets you or your Model (not both), you're asked to sew a Life Thread (1 IP: yours, or your Model's if you have none). The other one joins the hit: damage −SL before Affinities, then the HP loss is split evenly (an odd point stays on the target). Not on Massive actions." },
    reactions: [{ reaction_effect_ref: "sa_go", reaction_trigger: "creature_targeted_by_action", reaction_passive_mode: "ask", reaction_source: "all",
      reaction_action_intent: "harmful", condition_formula: `${LINKED} && TAILOR_PAIR_TARGETED == 0 && INCOMING_DAMAGE > 0 && (CUR_IP >= 1 || TAILOR_MODEL_IP >= 1)` }],
    effects: [
      { effect_label: "sa_go", effect_kind: "chain", chain_steps: "sa_pay, sa_thread" },
      { effect_label: "sa_pay", effect_kind: "tailor_thread_pay" },
      { effect_label: "sa_thread", effect_kind: "life_thread" },
    ],
  },
  "Our Bond Is Unbreakable": {
    animSolo: { family: "tlr", move: "tl_bondpay", turn: "none" },
    props: { isReaction: true,
      implementation_note: "Automated: your Bond toward your Model counts +SL for Taking Measurement. After your Model uses an item that cost Inventory Points, you're asked how many of them to pay instead (up to SL + 1): they go back to your Model and come out of yours." },
    reactions: [{ reaction_effect_ref: "ob_go", reaction_trigger: "creature_completes_item", reaction_passive_mode: "ask", reaction_source: "ally",
      condition_formula: "TAILOR_SUBJECT_IS_MODEL == 1 && ACTION_EFFECTIVE_COST_IP > 0 && ACTION_IS_ITEM_CREATE == 0 && CUR_IP > 0" }],
    effects: [
      { effect_label: "ob_go", effect_kind: "chain", chain_steps: "ob_n, ob_pay" },
      { effect_label: "ob_n", effect_kind: "prompt_number", prompt_var: "tl_bond", prompt_min: "1", prompt_max: "min(SL + 1, ACTION_EFFECTIVE_COST_IP, CUR_IP)",
        prompt_default: "min(SL + 1, ACTION_EFFECTIVE_COST_IP, CUR_IP)", prompt_label: "Inventory Points you pay for your Model" },
      { effect_label: "ob_pay", effect_kind: "tailor_bond_pay" },
    ],
  },
  "Looking Fabulous!": {
    props: { max_level: "3",
      implementation_note: "Automated: your Style (equipped items: Uncommon 1, Rare 2, Legendary 3) gives you and your Model +1 per 3 Style, at most SL, on checks tagged persuade, intimidation, dancing or appearance. Not yet on battle Objectives (no social Objectives exist)." },
    effects: [{ effect_label: "lf_buff", effect_kind: "check_buff", check_buff_action: "persuade,intimidation,dancing,appearance", check_buff_amount: "TAILOR_FAB" }],
  },
  "Tailor-Made": {
    props: { implementation_note: "Automated: camp → Sewing Table (or Party Menu → Class → Tailor → Sewing Table), once per rest. Pick a donor with a quality and a receiver of the same type without one." },
  },
  "Dance of the Marionette": {
    animSolo: { family: "tlr", move: "tl_marionette", turn: "none" },
    props: { on_activate_effect_ref: "dm_go", cost: "2–6 IP", skill_target: "Self",
      implementation_note: "Automated: Skills → Dance of the Marionette → how many IP (2–6). Your Marionette joins at the end of the round (one at a time; a new one replaces the old). Level half yours (min 10), all d8, HP 8 × IP + your level. It acts by itself (AI, a basic Attack) at the end of your turn. It is destroyed if you fall. Its look and name: summon bindings (Party Menu), like a Numen." },
    reactions: [{ reaction_effect_ref: "dm_ko", reaction_trigger: "creature_knocked_out", reaction_passive_mode: "force", reaction_source: "self" }],
    effects: [
      { effect_label: "dm_go", effect_kind: "chain", chain_steps: "dm_ip, dm_old, dm_sum, dm_pay, dm_anim, dm_vuln" },
      { effect_label: "dm_vuln", effect_kind: "tailor_marionette_vuln" },
      { effect_label: "dm_anim", effect_kind: "tailor_marionette_anim" },
      { effect_label: "dm_ip", effect_kind: "prompt_number", prompt_var: "tl_mar", prompt_min: "2", prompt_max: "min(6, CUR_IP)", prompt_default: "min(6, CUR_IP)",
        prompt_label: "Inventory Points for your Marionette" },
      { effect_label: "dm_old", effect_kind: "destroy_summon", target_ref: "own_summon_tokens_marionette", suppress_defeat: true },
      { effect_label: "dm_sum", effect_kind: "summon", summon_actor: `Actor.${ID.marionette}`, summon_kind: "marionette", summon_max: "1", summon_count: "1",
        summon_at: "formation", summon_act_this_round: "false", summon_turns_per_round: "0",
        summon_overrides: JSON.stringify({ level: "max(10, floor(CHAR_LEVEL / 2))", max_hp: "8 * VAR_TL_MAR + CHAR_LEVEL", current_hp: "8 * VAR_TL_MAR + CHAR_LEVEL" }) },
      { effect_label: "dm_pay", effect_kind: "consume_resource", consume_resource: "ip", consume_amount: "VAR_TL_MAR", target_ref: "self" },
      { effect_label: "dm_ko", effect_kind: "destroy_summon", target_ref: "own_summon_tokens_marionette", suppress_defeat: true },
    ],
  },
  "Down to Size": {
    animSolo: { family: "tlr", move: "tl_downsize", turn: "none" },
    props: { on_activate_effect_ref: "ds_go", skill_target: "One Creature", cost: "20–40 MP",
      implementation_note: "Automated: Skills → Down to Size → pick a creature → pick 1 or 2 Attributes (20 MP each). Each die drops one size, not below d6; stacks with Slow / Dazed / Weak / Shaken. Shown as a Down to Size status (debuff) for the scene." },
    effects: [{ effect_label: "ds_go", effect_kind: "tailor_downsize", target_ref: "action_targets" }],
  },
  "Extra Spindle": {
    animSolo: { family: "tlr", move: "tl_spindle", turn: "none" },
    props: { on_activate_effect_ref: "es_go", skill_free_action: true, skill_target: "Self", cost: "10–20 MP",
      implementation_note: "Automated: a free action in Skills, before or after your action. Pick up to two Spell effects on you (10 MP each); your Model gets a copy that ends together with yours." },
    effects: [{ effect_label: "es_go", effect_kind: "tailor_spindle", target_ref: "self" }],
  },
};

async function patchItem(name, it, out) {
  const s = SPEC[name]; const upd = {};
  for (const [k, v] of Object.entries(s?.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
  const d = String(it.system?.props?.description ?? "");
  if (TEXT[name] && d !== TEXT[name]) upd["system.props.description"] = TEXT[name];
  if (ADD[name] && !d.includes(ADD[name])) upd["system.props.description"] = d + ADD[name];
  if (s?.animSolo && !same(it.flags?.[M]?.animSolo, s.animSolo)) upd[`flags.${M}.animSolo`] = s.animSolo;
  if (s?.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
  if (s?.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
  if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} change(s)`); }
  return upd["system.props.description"] ?? d;
}

async function classTables(descs, out) {
  const cls = game.actors.get(CLASS_ID);
  if (!cls) { out.push("! Tailor class sheet missing"); return; }
  const upd = {};
  for (const field of ["class_skill", "class_facet"]) {
    const t = cls.system?.props?.[field] ?? {};
    for (const [k, r] of Object.entries(t)) {
      if (!r || r.$deleted) continue;
      const nd = descs[r.name]; if (!nd) continue;
      const dk = field === "class_skill" ? "skill_description" : "facet_description";
      if (r[dk] !== nd) upd[`system.props.${field}.${k}.${dk}`] = nd;
      if (field === "class_skill" && r.name === "Looking Fabulous!" && Number(r.skill_maxLevel) !== 3) upd[`system.props.${field}.${k}.skill_maxLevel`] = 3;
    }
  }
  if (Object.keys(upd).length) { await cls.update(upd); out.push(`~ Tailor class sheet tables: ${Object.keys(upd).length} change(s)`); }
}

async function marionette(out) {
  if (game.actors.get(ID.marionette)) return;
  const donor = game.actors.get(ID.donor);
  if (!donor) { out.push("! Training Dummy donor missing: no Marionette template"); return; }
  const d = donor.toObject();
  d._id = ID.marionette; d.name = "Marionette"; d.effects = [];
  d.items = (d.items ?? []).filter((i) => String(i.system?.props?.skill_type ?? "").toLowerCase() === "attack");
  for (const i of d.items) { i.name = "Strike"; if (i.system?.props) i.system.props.name = "Strike"; }
  d.system.props = { ...d.system.props, name: "Marionette", species: "CONSTRUCT", npc_rank: "soldier", isBoss: false, isVillain: false, level: 10,
    dex_base: 8, ins_base: 8, mig_base: 8, wlp_base: 8, max_mp: 0, current_mp: 0,
    affinity_5: "RS", affinity_9: "IM", condition_poisoned: "IM", condition_shaken: "IM", condition_confused: "IM",
    description: P("A Tailor's Marionette: a stitched construct that fights as their ally. Mindless (immune to Shaken and Confused). Its MP costs come out of its Tailor's MP.") };
  d.prototypeToken = { ...(d.prototypeToken ?? {}), name: "Marionette", disposition: 1, actorLink: false };
  d.flags = { ...(d.flags ?? {}), [M]: { ...(d.flags?.[M] ?? {}), tailorMarionette: true } };
  delete d._stats; delete d.sort;
  await Actor.createDocuments([d], { keepId: true });
  out.push("+ actor Marionette (template)");
}

export const KW = {
  Model: "<p>The ally a Tailor chose with Taking Measurement. The Model shares the Tailor's extra damage on the Measured foe, Life Threads and Our Bond's Inventory Points. One Model per Tailor; it stays until the Tailor chooses another, the Model leaves the party, or the Tailor rests.</p>",
  Measured: "<p>The last enemy that dealt damage to a Tailor or their Model. The Tailor and the Model deal it extra damage with Attacks and Spells (SL + Bond + the level bonus). The mark moves to the next enemy that damages either of them.</p>",
  Style: "<p>A Tailor's Style is the total rarity of their equipped gear: Common 0, Uncommon 1, Rare 2, Legendary 3 per item. Through Looking Fabulous!, every 3 Style gives the Tailor and their Model +1 (up to SL) on Objective actions and Opposed Checks about demeanor, appearance or equipment.</p>",
};
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Granblue%20Fantasy/50px-Ability_Croquis_d%27Ete.png";
async function journals(out) {
  const sib = game.journal.get("StunnedKeyword01") ?? game.journal.get("rXZqaRSx0ctgqepa");
  const mk = async (id, pageId, name, body) => {
    if (game.journal.get(id)) return;
    const content = `<p><img style="display:block;margin-left:auto;margin-right:auto" src="${ICON}" alt="" width="21" height="21" /></p>\n${body}\n`;
    await JournalEntry.implementation.create({ _id: id, name, folder: sib?.folder?.id ?? null,
      ownership: foundry.utils.deepClone(sib?.ownership ?? { default: 2 }),
      pages: [{ _id: pageId, name: "Description", type: "text", text: { format: 1, content } }] }, { keepId: true });
    out.push(`+ journal ${name}`);
  };
  await mk(ID.jModel, ID.jModelP, "Model", KW.Model);
  await mk(ID.jMeasured, ID.jMeasuredP, "Measured", KW.Measured);
  await mk(ID.jStyle, ID.jStyleP, "Style", KW.Style);
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await journals(out);
  await marionette(out);
  const descs = {};
  for (const name of Object.keys(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      try { const d = await patchItem(name, it, out); if (it.parent?.id === CLASS_ID || !descs[name]) descs[name] = d; }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  try { await classTables(descs, out); } catch (e) { out.push(`! class tables: ${e.message}`); }
  for (const l of out) log(l);
  return out;
}
