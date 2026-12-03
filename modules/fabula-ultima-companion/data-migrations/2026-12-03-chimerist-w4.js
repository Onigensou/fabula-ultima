/**
 * Migration: 2026-12-03-chimerist-w4  (Chimerist wave 4: content)
 * ---------------------------------------------------------------------------
 * Wave 4 of the approved Chimerist plan ("proceed, go now", 2026-12-03). Updates and seeds only, idempotent.
 *  - Expanded Party (Tamer Heroic): the book says "may be acquired up to twice" (user 12-03: make it repeatable,
 *    REPEATABLE_HEROICS). Each take picks one Species: three choice markers "Expanded Party: Beast / Construct / Plant"
 *    (levelup-choices.js "expandedparty"). Markers start disabled.
 *  - Pathogenesis: the four Chimeric Mastery Species (construct, demon, elemental, undead) get the same rows as the
 *    three base ones (reaction → pool → spores → Poisoned).
 *  - Review page answers (user 12-03): hand-made copies and Not learnable flags on monster actions; the Spell Mimic text
 *    rewritten as the updated base text (the book text is kept in flags.<module>.bookText).
 * Every copy (world item, class sheets, actors, unlinked tokens), by name.
 */
export const key = "2026-12-03-chimerist-w4";
export const description = "Chimerist wave 4: Expanded Party taken twice with Species markers; Pathogenesis on all 7 Species; Spell Mimic review flags and text.";

const M = "fabula-ultima-companion";

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const marker = (name, flag) => ({ name, changes: [{ key: `flags.${M}.${flag}`, mode: 5, value: "1", priority: 20 }], transfer: true, disabled: true });

// ── Expanded Party ─────────────────────────────────────────────────────────
async function expandedParty(out) {
  const aes = ["Beast", "Construct", "Plant"].map((s) => marker(`Expanded Party: ${s}`, `expanded_party_${s.toLowerCase()}`));
  const list = copies("Expanded Party");
  if (!list.length) { out.push("? Expanded Party: not in the world"); return; }
  for (const it of list) {
    try {
      let n = 0;
      if ((Number(it.system?.props?.max_level) || 1) < 2) { await it.update({ "system.props.max_level": 2 }); n++; }
      const create = aes.filter((ae) => !it.effects.some((e) => e.name === ae.name)).map((ae) => ({ ...ae, img: it.img ?? null, flags: {} }));
      if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
      if (n) out.push(`+ ${where(it)}: ${n} change(s)`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

// ── Pathogenesis on all 7 Species ──────────────────────────────────────────
// The skill had chains for the three base Species (beast, monster, plant). Chimeric Mastery opens construct, demon,
// elemental and undead, and a spell learned from them is tagged "chimerist <species>" (mimic-grimoire), so each gets the
// same four rows: reaction → chain (pool → spores → Poisoned). Only copies carrying the class skill's rows are touched.
const PATHO_NEW = ["construct", "demon", "elemental", "undead"];
const live = (t) => Object.entries(t ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);
const nextKey = (t) => Math.max(-1, ...Object.keys(t ?? {}).map(Number).filter(Number.isFinite)) + 1;

async function pathogenesis(out) {
  const list = copies("Pathogenesis");
  if (!list.length) { out.push("? Pathogenesis: not in the world"); return; }
  for (const it of list) {
    const p = it.system?.props ?? {};
    const eff = live(p.effect_table), rx = live(p.reaction_config_table);
    if (!eff.some(([, r]) => r.effect_label === "patho_beast" && r.effect_kind === "chain")) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    const upd = {};
    let ek = nextKey(p.effect_table), rk = nextKey(p.reaction_config_table);
    for (const sp of PATHO_NEW) {
      const U = sp.toUpperCase(), chain = `patho_${sp}`, pool = `patho_pool_${sp}`, anim = `patho_anim_${sp}`, apply = `patho_apply_${sp}`;
      const rows = [
        { effect_label: chain, effect_kind: "chain", chain_steps: `${pool},${anim},${apply}` },
        { effect_label: pool, effect_kind: "targeting", auto_target: "skip", candidate_source: "hit_action_targets", mode: "all", target_filter: `SPECIES_IS_${U} == 1` },
        { effect_label: apply, effect_kind: "apply_ae", ae_template_ref: "Poisoned", ae_duplicate_mode: "replace_same_status", target_ref: pool },
        { effect_label: anim, effect_kind: "play_animation", action_ref: "Pathogenesis", target_ref: pool },
      ];
      for (const row of rows) if (!eff.some(([, r]) => r.effect_label === row.effect_label)) upd[`system.props.effect_table.${ek++}`] = { $deleted: false, ...row };
      if (!rx.some(([, r]) => r.reaction_effect_ref === chain)) upd[`system.props.reaction_config_table.${rk++}`] = {
        $deleted: false, reaction_trigger: "creature_completes_action", reaction_source: "self", reaction_passive_mode: "force",
        condition_formula: `ACTION_IS_SPELL == 1 && SKILL_HAS_TAG_CHIMERIST == 1 && SKILL_HAS_TAG_${U} == 1`, reaction_effect_ref: chain,
      };
    }
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`+ ${where(it)}: ${n} row(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

// ── Review page answers (user 12-03, https://claude.ai/artifact/BCoAUBTCkyhvSjqT9AZgyB) ──
// Hand-made copies (profile), and the spells that stay out (not). An action already flagged keeps the GM's call.
const S = (s) => `<strong>${s}</strong>`;
const REVIEW = [
  ["Disenchant", "Hilde-Fafnir", "not"],
  ["Tailwind", "Sylph", "not"],
  ["Blazing Tether", "Marigold", "not"],
  ["Wailing Breath", "Nidhogg, Dragon King", "not"],
  ["Stinky Breath", "Carlbero", "learnable", { tier: "Ultimate", cost: "40 MP", keep: ["cb_breath"],
    text: `Every target rolls ${S("【INS + WLP】")} against DL 16 and takes 20 Poison damage. The lower the roll, the more random statuses it suffers: Slow, Dazed, Weak, Shaken, Poisoned, Enraged.` }],
  ["Death Gaze", "Death Gazer", "learnable", { tier: "Greater", cost: "40 MP", keep: ["dg_gaze"], slots: 2, spare: ["champion"],
    text: `The target rolls ${S("【INS + WLP】")} against DL 13. On a failure, it drops to 0 HP. Champions are immune.` }],
  ["Sleep", "Bandit Shroom", "learnable", { tier: "Curse", cost: "10 MP", status: "Sleep", legacy: true, text: "Inflicts Sleep." }],
  ["Float", "Sylph", "learnable", { tier: "Curse", cost: "10 MP", status: "Flying", legacy: true, support: true, text: "Target ally gains Flying." }],
  ["Invisibility", "Sylph", "learnable", { tier: "Curse", cost: "10 MP", status: "Hidden", legacy: true, support: true, text: "Target ally gains Hidden." }],
  ["Mind Blast", "Tempered Looker", "learnable", { tier: "Greater", cost: "20 MP", keep: ["mb_chain"],
    text: "The target loses 50 MP and takes damage equal to half the MP lost. If it had less than 50 MP, it takes 50 extra damage. Ignores Affinities." }],
  ["Gravis Alta", "Nox Priest", "learnable", { tier: "Ultimate", cost: "40 MP", keep: ["gv_dmg"], spare: ["champion"],
    text: "Every enemy hit loses 50% of its current HP. Never reduces HP to 0. Champions are immune." }],
  ["Resurrection", "Nox Priest", "learnable", { tier: "Greater", cost: "20 MP", keep: ["rv_kill"], spare: ["champion"],
    text: "An Undead or Zombie target is defeated at once. No effect on other creatures. Champions are immune." }],
  ["Dispel", "Dryad", "learnable", { tier: "Standard", cost: "10 MP", keep: ["dispel_cleanse"], support: true, text: "Removes one dispellable effect from the target." }],
  ["Enkindle", "Dryad", "learnable", { tier: "Standard", cost: "10 MP", damage: 0, keep: ["enkindle_chain", "enkindle_fire_bonus"],
    text: `Doubles the target's Burn stacks, then deals ${S("【HR + 10 × Burn stacks】")} Fire damage.` }],
  ["Turbulence Wind", "Gryphon", "learnable", { tier: "Curse", cost: "10 x T MP", status: "Turbulence", legacy: true, text: "25% chance to inflict Turbulence on each enemy hit." }],
];
const ownerOf = (it) => String(it.parent?.name ?? "").replace(/^\W+/u, "").trim();

async function review(out) {
  for (const [action, owner, mode, profile] of REVIEW) {
    const list = copies(action).filter((it) => it.parent && ownerOf(it) === owner);
    if (!list.length) { out.push(`? ${action} (${owner}): not found`); continue; }
    for (const it of list) {
      if (it.flags?.[M]?.mimic?.mode || it.flags?.[M]?.mimic?.profile) continue;   // already flagged: the GM's call stands
      try { await it.update({ [`flags.${M}.mimic`]: { mode, ...(profile ? { profile } : {}) } }); out.push(`+ ${where(it)}: ${mode}${profile ? ` (${profile.tier})` : ""}`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
}

// ── Spell Mimic text (user 12-03: the updated base text, Genshin wording, a bullet per facet with related effects as one paragraph, no "house rules" label) ──
const SPELL_MIMIC_TEXT = [
  `When you see a ${S("Beast")}, ${S("Monster")} or ${S("Plant")} cast a spell, you may roll ${S("【INS + WLP】")} to learn it as a Chimerist spell: DL 10, or 13 / 16 / 19 if the creature is 1 / 10 / 20+ levels above you. On a failure, or if you skip it, the spell is Seen; try again at your next rest, or the next time you see it cast.`,
  `When you first gain this Skill, choose ${S("【INS + WLP】")} or ${S("【MIG + WLP】")}. Your offensive (⚡) Chimerist spells use it for the Magic Check.`,
  `A learned spell keeps its name, element, targets and one status, but its MP and damage follow its tier. ${S("Lesser")}: 5 MP, ${S("【HR + 10】")}. ${S("Standard")}: 10 MP, ${S("【HR + 15】")}, or 10 × T MP for up to three. ${S("Greater")}: 20 MP, ${S("【HR + 25】")}, or 30 × T MP and ${S("【HR + 35】")} for up to three. ${S("Ultimate")}: 40 MP, every enemy, ${S("【HR + 20】")}. ${S("Curse")}: 10 MP, the status only. Statuses on damage spells land at most 50% of the time; Petrify, Paralyzed, Charmed, Sleep, Zombie, Turbulence and statuses on every-enemy spells, at most 25%.`,
  `You may memorize up to ${S("【SL + 2】")} Chimerist spells, and an Ultimate spell takes 2 slots. When full, forget one to learn a new one. If you lose a level of this Skill, choose which spells to put aside; they return when you have room.`,
];
// one bullet per facet of the skill (learning, the attribute pair, the learned spell, memory); related effects stay one paragraph
const SPELL_MIMIC_HTML = `<ul>${SPELL_MIMIC_TEXT.map((l) => `<li><p>${l}</p></li>`).join("")}</ul>`;

async function spellMimicText(out) {
  const list = copies("Spell Mimic");
  if (!list.length) { out.push("? Spell Mimic: not in the world"); return; }
  for (const it of list) {
    const cur = String(it.system?.props?.description ?? "");
    if (cur === SPELL_MIMIC_HTML) continue;
    try {
      // the book text it replaces is kept on the item, so the change can be undone
      const upd = { "system.props.description": SPELL_MIMIC_HTML };
      if (!it.flags?.[M]?.bookText) upd[`flags.${M}.bookText`] = cur;
      await it.update(upd);
      out.push(`+ ${where(it)}: text updated`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await expandedParty(out);
  await pathogenesis(out);
  await review(out);
  await spellMimicText(out);
  for (const l of out) log(l);
  return { applied: !out.some((l) => l.startsWith("!")), summary: `${out.length} line(s)`, lines: out };
}
