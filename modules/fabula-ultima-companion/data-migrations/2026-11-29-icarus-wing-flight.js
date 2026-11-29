/**
 * Migration: 2026-11-29-icarus-wing-flight  (Icarus Wing flies until Fire, Grounded in Crisis)
 * ---------------------------------------------------------------------------
 * User 2026-11-29: Icarus Wing's Flying lasts until you take Fire damage (it
 * carried the default 3-turn counter), plus the usual Crisis rule of the Flying
 * passives (King Gorger, Spirit Hawk: Grounded while in Crisis).
 *
 * The wing now carries a derived-status rule, as those two do: worn, not in
 * Crisis and not Icarus Grounded = Flying. No counter, works outside battle,
 * and comes back when Crisis ends. Fire damage still lands Icarus Grounded,
 * which lasts for the rest of the scene. The old grant / drop rows retire.
 *
 * Every copy: the world item, and each actor's (party, stash). Idempotent.
 */

export const key = "2026-11-29-icarus-wing-flight";
export const description = "Icarus Wing: Flying until Fire damage, Grounded while in Crisis (derived-status rule).";

const M = "fabula-ultima-companion";
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry">${label}</a>`;
const I = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item">${label}</a>`;
export const LINE = `Gain ${J("q6keqwDWUsEgSWDw", "Flying")}. You lose this ${J("q6keqwDWUsEgSWDw", "Flying")} for the rest of the scene when you take ${I("0sFCVCoM6FRrQP2f", "Fire")} damage. While in ${J("GJevbCPM8cffm1QM", "Crisis")}, you are <strong>Grounded</strong>.`;
export const RULE = { grant: "Flying", requireEquipped: true, ruleKey: "icarus-wing-flight", when: "AE_COUNT_CRISIS == 0 && AE_COUNT_ICARUS_GROUNDED == 0" };
const RETIRED_TRIGGERS = new Set(["conflict_start", "creature_equips_item", "creature_unequips_item"]);
const RETIRED_ROWS = new Set(["gs_grant", "gs_drop"]);

const isWing = (i) => String(i?.system?.props?.item_type ?? "").toLowerCase() === "accessory" && /(^|\s)Icarus Wing$/i.test(String(i?.name ?? "").trim());
const isSkill = (i) => /Icarus Wing \(gear skill\)$/i.test(String(i?.name ?? "").trim());

// The props writes for one gear skill: pure, so the slot patch can share it.
export function skillPatch(skill) {
  const p = skill?.system?.props ?? {};
  const out = { "system.props.description": `<p>${LINE}</p>` };
  if (p.skill_description) out["system.props.skill_description"] = `<p>${LINE}</p>`;
  for (const [k, r] of Object.entries(p.reaction_config_table ?? {})) {
    if (RETIRED_TRIGGERS.has(r?.reaction_trigger) && !r.$deleted) out[`system.props.reaction_config_table.${k}.$deleted`] = true;
  }
  const own = [...(skill?.effects ?? [])].find((e) => e?.name === "Icarus Grounded");
  const ref = own && skill?.uuid ? `${skill.uuid}.ActiveEffect.${own.id ?? own._id}` : null;
  for (const [k, r] of Object.entries(p.effect_table ?? {})) {
    if (RETIRED_ROWS.has(r?.effect_label) && !r.$deleted) out[`system.props.effect_table.${k}.$deleted`] = true;
    if (r?.effect_label === "gs_spend") out[`system.props.effect_table.${k}.chain_steps`] = "gs_mark";
    if (r?.effect_label === "gs_mark" && ref) out[`system.props.effect_table.${k}.ae_template_ref`] = ref;
  }
  return out;
}

export function wingPatch(wing) {
  const p = wing?.system?.props ?? {};
  const out = { "system.props.description": `<ul><li><p>${LINE}</p></li></ul>` };
  for (const [tbl, field] of [["item_skill_passive", "skill_description"], ["related_item_list", "related_item_description"]]) {
    for (const [k, r] of Object.entries(p[tbl] ?? {})) if (r?.[field]) out[`system.props.${tbl}.${k}.${field}`] = `<p>${LINE}</p>`;
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  let wings = 0, skills = 0, cleared = 0;
  const docs = [...game.items, ...[...game.actors].flatMap((a) => [...a.items])];
  // Skills first: no row may grant the old counted Flying once the rule is live.
  for (const s of docs.filter(isSkill)) { await s.update(skillPatch(s)); skills++; }
  for (const a of game.actors) {
    const ids = [...a.effects].filter((e) => (e.system?.tags ?? []).includes("icarus-flying")).map((e) => e.id);
    if (ids.length) { await a.deleteEmbeddedDocuments("ActiveEffect", ids); cleared += ids.length; }
  }
  for (const w of docs.filter(isWing)) {
    const ae = [...w.effects].find((e) => e.name === "Icarus Wing") ?? null;
    if (!ae) { log(`${w.uuid}: no Icarus Wing effect to carry the rule, skipped`); continue; }
    await w.update(wingPatch(w));
    await ae.update({ [`flags.${M}.deriveStatus`]: RULE });
    wings++;
  }
  if (!wings) return { applied: false, summary: "no Icarus Wing found" };
  log(`Icarus Wing: ${wings} wing(s), ${skills} gear skill(s), ${cleared} counted Flying cleared`);
  return { applied: true, summary: `${wings} wing(s), ${skills} gear skill(s)` };
}
