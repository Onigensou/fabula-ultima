/**
 * Migration: 2026-12-03-chimerist-w4  (Chimerist wave 4: content)
 * ---------------------------------------------------------------------------
 * Wave 4 of the approved Chimerist plan ("proceed, go now", 2026-12-03). Updates and seeds only, idempotent.
 *  - Expanded Party (Tamer Heroic): the book says "may be acquired up to twice" (user 12-03: make it repeatable,
 *    REPEATABLE_HEROICS). Each take picks one Species: three choice markers "Expanded Party: Beast / Construct / Plant"
 *    (levelup-choices.js "expandedparty"). Markers start disabled.
 *  - Pathogenesis: the four Chimeric Mastery Species (construct, demon, elemental, undead) get the same rows as the
 *    three base ones (reaction → pool → spores → Poisoned).
 * Every copy (world item, class sheets, actors, unlinked tokens), by name.
 */
export const key = "2026-12-03-chimerist-w4";
export const description = "Chimerist wave 4: Expanded Party taken twice with Species markers; Pathogenesis on all 7 Species.";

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

export async function migrate(game, log = () => {}) {
  const out = [];
  await expandedParty(out);
  await pathogenesis(out);
  for (const l of out) log(l);
  return { applied: !out.some((l) => l.startsWith("!")), summary: `${out.length} line(s)`, lines: out };
}
