/**
 * Migration: 2026-12-14-hfa-classes  (High Fantasy Atlas: Commander + Dancer complete)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-14 (user: automate Commander / Dancer / Chanter, plan page r1 approved on every recommended pick:
 * https://claude.ai/artifact/1dWGE3TV1qxq1CRroXEcSf). Book text is untouched; only rows, AEs, flags, names and
 * implementation_note are written. Every copy (world, class sheets, actors, unlinked tokens), by name.
 *  - Ceaseless Battlefield: Bishop's Edict, Charging Cavalry and King's Castle cost half MP. adjust_cost "multiply" 0.5
 *    (new op): a factor applied AFTER every add, so with Tithe active (10 + 10) × 0.5 = 10, in either order.
 *  - Tabula Rasa: after Bishop's Edict or King's Castle (a free one through Queen's Gambit too) while in Crisis you're
 *    asked; yes = every enemy LOSES 10 / 20 (lv 20) / 30 (lv 40) HP: a negative grant, so no affinity, no Guard, no
 *    damage reactions, and a Siege on them doesn't stop it.
 *  - Paso Doble: Follow my lead's extra 10 MP is 0 while you are in Crisis (the row lives on Follow my lead).
 *  - Showstopper: at the start of your turn (no martial armor, 1 FP, not under Curtain Call) you're asked. Yes = 1 FP,
 *    Curtain Call (no dancing in any way until the end of your NEXT turn), then up to 3 DIFFERENT known dances in your
 *    order, each at no dance MP (Spotlight counter; Dance's bd_cost reads 0 while it's up). Each dance's perform
 *    chain offers the next one (a free action after it; skipping ends it). Curtain Call ticks at turn START (2 → gone at
 *    the start of the turn after next), so Dance's end-of-turn offer on the next turn is still locked. After-dance skills still
 *    trigger per dance and Follow my lead still costs its 10 MP (approved r1 dn-chain "each").
 *    Dance's free-dance offers (turn start / end) and Moonlight Dancer Robe's Encore are gated on Curtain Call.
 *  - Data fix: "Meanad Dance" → "Maenad Dance" (book spelling).
 * Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-14-hfa-classes";
export const description = "Commander + Dancer complete: Ceaseless Battlefield (cost ×0.5), Tabula Rasa, Paso Doble, Showstopper (+ Curtain Call lock on Dance / Moonlight Dancer Robe), Maenad Dance renamed.";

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
const liveRows = (item, field) => Object.entries(item.system?.props?.[field] ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);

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
// Patch EVERY live row matching `match` (Dance has two rows with reaction_effect_ref "dance_free").
function patchRows(item, field, match, fields, upd) {
  for (const [k, r] of liveRows(item, field)) {
    if (!match(r)) continue;
    for (const [f, v] of Object.entries(fields)) if (!same(r[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}

async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    if (ae.img && have.img !== ae.img) u.img = ae.img;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

// ── Shared pieces ───────────────────────────────────────────────────────────
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const FFX = `${FORGE}Skill%20Icon/FFXIVIcons%20Battle(PvE)/`;
const CURTAIN_ICON = `${FFX}DNC/Last_Dance.png`;
const NO_CURTAIN = "AE_COUNT_CURTAIN_CALL == 0";
const DANCE_COST = "10 - 5 * (AE_COUNT_DANCING > 0) * (AE_FLAG('Dancing', 'rememberedAction') != PERFORMED_SKILL)";
const SHOW_DANCE_COST = `(${DANCE_COST}) * (AE_COUNT_SPOTLIGHT == 0)`;
const PASO_COST = "10 * (1 - HAS_STATUS_CRISIS * HAS_SKILL_PASO_DOBLE)";
const TURN_MARK = { lifetimeMode: "persistent_counter", directorPermanent: true, conflictScoped: true, hidden: true, uncleansable: true, category: "marker" };

export const SPEC = {
  "Ceaseless Battlefield": {
    props: { isReaction: true, implementation_note: "Automated: Bishop's Edict, Charging Cavalry and King's Castle cost half their MP. With Tithe also active the doubling is counted first, so they cost their printed amount." },
    reactions: [{ reaction_effect_ref: "cb_half", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
      reaction_source_skill: "Bishop's Edict, Charging Cavalry, King's Castle", condition_formula: "ACTION_COST_MP > 0" }],
    effects: [{ effect_label: "cb_half", effect_kind: "adjust_cost", cost_resource: "mp", cost_operation: "multiply", cost_amount: "0.5" }],
  },

  "Tabula Rasa": {
    props: { isReaction: true, implementation_note: "Automated: after Bishop's Edict or King's Castle (a free one from Queen's Gambit too) while you are in Crisis, you're asked. Yes: every enemy loses 10 HP (20 at level 20, 30 at level 40). It is HP loss, not damage." },
    reactions: [{ reaction_effect_ref: "tr_do", reaction_trigger: "creature_performs_action", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_source_skill: "Bishop's Edict, King's Castle", condition_formula: "HAS_STATUS_CRISIS == 1" }],
    effects: [
      { effect_label: "tr_do", effect_kind: "chain", chain_steps: "tr_foes, tr_loss", menu_label: "Tabula Rasa",
        menu_description: "Every enemy loses HP (not damage)." },
      { effect_label: "tr_foes", effect_kind: "targeting", candidate_source: "combat", category: "enemy", mode: "all", auto_target: "skip", allow_empty: true,
        target_filter: "CUR_HP > 0" },
      { effect_label: "tr_loss", effect_kind: "grant", grant_resource: "hp", grant_amount: "-(10 + 10 * (CHAR_LEVEL >= 20) + 10 * (CHAR_LEVEL >= 40))", target_ref: "tr_foes" },
    ],
  },

  "Paso Doble": {
    props: { implementation_note: "Automated: while you are in Crisis, Follow my lead costs no MP (the discount is on Follow my lead's own cost row)." },
  },
  "Follow my lead": {
    effects: [{ effect_label: "fml_cost", cost_amount: PASO_COST, consume_amount: PASO_COST }],
  },

  "Showstopper": {
    props: { isReaction: true, implementation_note: "Automated: at the start of your turn (no martial armor, 1 Fabula Point) you're asked. Yes: spend 1 FP and gain Curtain Call, then perform up to 3 different dances you know, one after another in your order, at no dance MP cost. After-dance skills still trigger, and Follow my lead still costs its MP. Curtain Call: no dancing in any way until the end of your next turn." },
    reactions: [
      { reaction_effect_ref: "ss_go", reaction_trigger: "turn_start", reaction_passive_mode: "ask", reaction_source: "self",
        condition_formula: `CUR_FP >= 1 && HAS_MARTIAL_ARMOR == 0 && ${NO_CURTAIN}` },
      { reaction_effect_ref: "ss_step", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
        condition_formula: "SKILL_HAS_TAG_DANCE == 1 && SKILL_HAS_TAG_MANAGED == 1 && AE_CHARGES_SPOTLIGHT > 0" },
      { reaction_effect_ref: "ss_end", reaction_trigger: "turn_end", reaction_passive_mode: "force", reaction_source: "self",
        condition_formula: "AE_COUNT_SPOTLIGHT > 0" },
    ],
    effects: [
      { effect_label: "ss_go", effect_kind: "chain", chain_steps: "ss_fp, ss_lock, ss_arm, ss_first" },
      { effect_label: "ss_fp", effect_kind: "consume_resource", consume_resource: "fp", consume_amount: "1", on_empty: "abort", target_ref: "self" },
      { effect_label: "ss_lock", effect_kind: "apply_ae", ae_template_ref: "Curtain Call", ae_duplicate_mode: "replace", ae_duration_rounds: "2",
        ae_lifetime_mode: "target_turn_start", target_ref: "self" },
      { effect_label: "ss_arm", effect_kind: "apply_ae", ae_template_ref: "Spotlight", ae_duplicate_mode: "replace", ae_initial_charges: "3", ae_initial_charges_max: "3", target_ref: "self" },
      { effect_label: "ss_first", effect_kind: "free_action", action_ref: "Skill", allowed_skill_refs: "tag:dance",
        menu_label: "Showstopper", menu_description: "Showstopper: perform a dance (no MP). 3 left." },
      // Each Showstopper dance: remember it (so the next pick must differ), count it, and offer the next one (it plays
      // after this dance; skipping it ends the Showstopper).
      { effect_label: "ss_step", effect_kind: "chain", chain_steps: "ss_m1, ss_m2, ss_dec, ss_next" },
      { effect_label: "ss_m1", effect_kind: "apply_ae", ae_template_ref: "Spotlight I", ae_duplicate_mode: "replace", ae_remember_action: true, target_ref: "self",
        condition_formula: "AE_CHARGES_SPOTLIGHT == 3", on_condition_fail: "skip" },
      { effect_label: "ss_m2", effect_kind: "apply_ae", ae_template_ref: "Spotlight II", ae_duplicate_mode: "replace", ae_remember_action: true, target_ref: "self",
        condition_formula: "AE_CHARGES_SPOTLIGHT == 2", on_condition_fail: "skip" },
      { effect_label: "ss_dec", effect_kind: "adjust_charges", charge_ae_name: "Spotlight", charge_operation: "subtract", charge_amount: "1", charge_max: "3", target_ref: "self" },
      { effect_label: "ss_next", effect_kind: "free_action", action_ref: "Skill", allowed_skill_refs: "tag:dance",
        exclude_skill_refs: "remembered:Spotlight I, remembered:Spotlight II", condition_formula: "AE_CHARGES_SPOTLIGHT > 0", on_condition_fail: "skip",
        menu_label: "Showstopper", menu_description: "Showstopper: perform a different dance (no MP)." },
      { effect_label: "ss_end", effect_kind: "remove_ae", ae_template_ref: "Spotlight, Spotlight I, Spotlight II", count: "all", include_persistent: true, target_ref: "self" },
    ],
    aes: [
      { name: "Curtain Call", img: CURTAIN_ICON, changes: [], transfer: false,
        flags: { [M]: { category: "debuff", lifetimeMode: "target_turn_start", charges: 2, uncleansable: true } } },
      { name: "Spotlight", img: null, changes: [], transfer: false,
        flags: { [M]: { ...TURN_MARK, chargeKey: "spotlight", charges: 3, chargesMax: 3 } } },
      { name: "Spotlight I", img: null, changes: [], transfer: false, flags: { [M]: { ...TURN_MARK } } },
      { name: "Spotlight II", img: null, changes: [], transfer: false, flags: { [M]: { ...TURN_MARK } } },
    ],
  },

  // Dance: no free-dance offer under Curtain Call; the per-dance MP reads 0 during a Showstopper.
  "Dance": {
    patch: (it, upd) => {
      patchRows(it, "reaction_config_table", (r) => r.reaction_effect_ref === "dance_free",
        { condition_formula: `AE_COUNT_DANCE > 0 && HAS_MARTIAL_ARMOR == 0 && ${NO_CURTAIN}` }, upd);
      patchRows(it, "effect_table", (r) => r.effect_label === "bd_cost", { cost_amount: SHOW_DANCE_COST, consume_amount: SHOW_DANCE_COST }, upd);
    },
  },
  "Moonlight Dancer Robe (Passive)": {
    patch: (it, upd) => patchRows(it, "reaction_config_table", (r) => r.reaction_effect_ref === "rb_offer",
      { condition_formula: `SKILL_HAS_TAG_DANCE == 1 && AE_COUNT_DANCE == 0 && AE_COUNT_ENCORE == 0 && HAS_MARTIAL_ARMOR == 0 && ${NO_CURTAIN}` }, upd),
  },
};

// ── Keyword journal (same text as keyword-registry DESC) ────────────────────
export const KW = {
  curtain: { id: "HfaCurtainKwd001", page: "HfaCurtainPage01", name: "Curtain Call", icon: CURTAIN_ICON,
    body: "<ul><li><p>You can't perform dances in any way.</p></li><li><p>Ends at the end of your next turn.</p></li></ul>" },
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

// ── Rename: Meanad Dance → Maenad Dance (every copy; the AEs it grants keep their own names unless they carry it) ──
async function renameMaenad(out) {
  for (const it of copies("Meanad Dance")) {
    try {
      const upd = { name: "Maenad Dance" };
      if (it.system?.props?.name === "Meanad Dance") upd["system.props.name"] = "Maenad Dance";
      await it.update(upd);
      for (const e of it.effects) if (/Meanad/.test(e.name)) await e.update({ name: e.name.replace(/Meanad/g, "Maenad") });
      out.push(`~ ${where(it)}: renamed`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await renameMaenad(out);
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
      // Follow my lead: patch its existing cost row only (never add one to a copy that lacks it).
      if (s.effects && name === "Follow my lead") patchRows(it, "effect_table", (r) => r.effect_label === "fml_cost", s.effects[0], upd);
      else if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      if (s.patch) s.patch(it, upd);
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
