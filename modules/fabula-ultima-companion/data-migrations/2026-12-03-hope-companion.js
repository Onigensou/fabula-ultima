/**
 * Migration: 2026-12-03-hope-companion
 * ---------------------------------------------------------------------------
 * Approved by the user 2026-12-03 ("Yes automated all copies"; Heroic Companion "skip the reminder").
 *  - Hope (Spiritist Heroic spell, 40 MP): a defeated party member gets up with HP equal to their Crisis score (half max
 *    HP), through the shared revive (Phoenix Feather's: the revive cinematic, then set_resource). Every copy becomes a
 *    Spell: Hina's and the Spiritist sheet's copies were typed Active, so they never reached the Spell menu.
 *  - Heroic spells are ONE item (isHeroic + skill_type Spell): the level-up Heroic pick grants it, and unlearning or a
 *    rollback removes it, spell and Heroic together. Comet's Entropist copy was typed Active too; Volcano's is fixed the
 *    same way for safety. Every copy: skill_type Spell + action_command spell.
 *  - Heroic Companion (Wayfarer Heroic): at the start of every conflict the owner's linked companion (IS_MY_COMPANION:
 *    the persistent "companion" summon, King Gorger) gets +10 max HP and the Attribute the player chose one die size
 *    higher (max d12), for the scene. The choice is a level-up choice (levelup-choices.js "heroiccompanion"): four
 *    disabled marker effects "Heroic Companion: <Attribute>" on the skill; the picked one sets
 *    FLAG_HEROIC_COMPANION_<DEX|INS|MIG|WLP>. The extra Skill stays a table conversation (user's call).
 * Every copy (world, class sheets, actors, unlinked tokens), by name. Only the fields named here are written; a marker
 * effect's on/off (the player's pick) is never touched. Updates and creates only, no deletes. Idempotent.
 */
export const key = "2026-12-03-hope-companion";
export const description = "Hope (revive at the Crisis score, every copy a Spell), heroic spells typed Spell on every copy, Heroic Companion (+10 HP and a die size for the Wayfarer's companion).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const SPELL = { skill_type: "Spell", action_command: "spell" };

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

const ATTRS = [["dex", "Dexterity"], ["ins", "Insight"], ["mig", "Might"], ["wlp", "Willpower"]];

export const SPEC = {
  "Hope": {
    props: { ...SPELL, skill_target: "One KO Ally", isCheck: false, isOffensiveSpell: false, target_eligibility: "IS_SUMMON == 0", on_activate_effect_ref: "hope_use",
      implementation_note: "Automated: choose a defeated ally on the battlefield (not a summon); they get back up with HP equal to their Crisis score (half their maximum HP)." },
    effects: [
      { effect_label: "hope_use", effect_kind: "chain", chain_steps: "hope_fx, hope_revive" },
      { effect_label: "hope_fx", effect_kind: "play_animation", action_ref: "Item.FxShared0Revive1", target_ref: "action_targets" },
      { effect_label: "hope_revive", effect_kind: "set_resource", grant_resource: "hp", grant_amount: "floor(MAX_HP / 2)", target_ref: "action_targets" },
    ],
  },
  "Comet": { props: SPELL },
  "Volcano": { props: SPELL },
  "Heroic Companion": {
    props: { isReaction: true, implementation_note: "Automated: at the start of every conflict your companion (from Faithful Companion) gains 10 maximum HP, and the Attribute you chose when you learned this Skill is one die size higher (up to d12). The extra Skills are chosen with the GM." },
    reactions: [{ reaction_effect_ref: "hc_do", reaction_trigger: "conflict_start", reaction_passive_mode: "force", reaction_source: "" }],
    effects: [
      { effect_label: "hc_do", effect_kind: "chain", chain_steps: "hc_pick, " + ATTRS.map(([k]) => `hc_${k}`).join(", ") + ", hc_hp" },
      { effect_label: "hc_pick", effect_kind: "targeting", candidate_source: "combat", mode: "all", auto_target: "skip", allow_empty: true, target_filter: "IS_MY_COMPANION == 1" },
      { effect_label: "hc_hp", effect_kind: "apply_ae", ae_template_ref: "Heroic Companion Bond", ae_duplicate_mode: "replace", ae_duration_rounds: "scene", target_ref: "hc_pick" },
      ...ATTRS.map(([k, n]) => ({ effect_label: `hc_${k}`, effect_kind: "apply_ae", ae_template_ref: `Heroic Companion Bond (${n})`, ae_duplicate_mode: "replace", ae_duration_rounds: "scene",
        condition_formula: `FLAG_HEROIC_COMPANION_${k.toUpperCase()} == 1`, target_ref: "hc_pick" })),
    ],
    aes: [
      // what the companion gets (templates the rows apply; never on the owner; bakeOnTarget: the formulas read the COMPANION). OVERRIDES, not adds: a companion's props are
      // stored as text, so an ADD glues "64" + "10" into "6410". HP = Faithful Companion's own formula + 10 (baked on the
      // companion, after the die rows so a raised Might die counts); a die = its base + one size, max d12.
      { name: "Heroic Companion Bond", changes: [{ key: "max_hp", mode: 5, value: "max(1, SUMMONER_SKILL_LEVEL_FAITHFUL_COMPANION) * MIG_BASE_DIE + floor(SUMMONER_LEVEL / 2) + 10", priority: 30 }], transfer: false, disabled: false, flags: { [M]: { category: "buff", bakeOnTarget: true } } },
      ...ATTRS.map(([k, n]) => ({ name: `Heroic Companion Bond (${n})`, changes: [{ key: `${k}_base`, mode: 5, value: `min(12, ${k.toUpperCase()}_BASE_DIE + 2)`, priority: 30 }], transfer: false, disabled: false, flags: { [M]: { category: "buff", bakeOnTarget: true } } })),
      // the level-up choice: one marker per Attribute, off until picked
      ...ATTRS.map(([k, n]) => ({ name: `Heroic Companion: ${n}`, changes: [{ key: `flags.${M}.heroic_companion_${k}`, mode: 5, value: "1", priority: 20 }], transfer: true, disabled: true, choice: true, flags: {} })),
    ],
  },
};

async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: ae.disabled === true, flags: ae.flags }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    if (!ae.choice && have.disabled !== (ae.disabled === true)) u.disabled = ae.disabled === true;   // a choice marker's on/off is the player's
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
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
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
  for (const l of out) log(l);
  return out;
}
