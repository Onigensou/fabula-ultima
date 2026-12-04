/**
 * Migration: 2026-12-05-deva-guard-stacks  (user, 2026-12-05 manual playtest, option A)
 * ---------------------------------------------------------------------------
 * Deva gains Strike / Magic stacks only in Guard rounds. Before this, every attack aimed at her added one in any
 * round, so Offense-round attacks carried into the next form pick and the essence shift played in Offense rounds.
 * The two creature_targeted_by_action rows on Celestial Discipline now also need AE_COUNT_GUARD_ROUND > 0 (the
 * Guard Round marker is laid at conflict start / every odd round and cleared when the Offense round starts).
 * The stack line in her passive text says so. Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-guard-stacks";
export const description = "Deva: Strike/Magic stacks only build in Guard rounds (Offense-round attacks no longer push her next form).";

const DEVA = "amxILxU7mqQ0jKhZ";
const DISC = "DvDisciplineP001";
const RULES = [
  ["SUBJECT_IS_SELF == 1 && ATTACK_VS_DEF == 1", "SUBJECT_IS_SELF == 1 && ATTACK_VS_DEF == 1 && AE_COUNT_GUARD_ROUND > 0"],
  ["SUBJECT_IS_SELF == 1 && ATTACK_VS_MDEF == 1", "SUBJECT_IS_SELF == 1 && ATTACK_VS_MDEF == 1 && AE_COUNT_GUARD_ROUND > 0"],
];
const OLD_LINE = "<p>Every attack aimed at her, hit or miss, adds";
const NEW_LINE = "<p>In a Guard round, every attack aimed at her, hit or miss, adds";

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const disc = a.items.get(DISC) ?? a.items.find((i) => i.name === "Celestial Discipline");
    if (!disc) { out.push(`= ${tag(a)}: no Celestial Discipline`); continue; }
    const P = disc.system?.props ?? {}, upd = {};
    for (const [rk, r] of Object.entries(P.reaction_config_table ?? {})) {
      if (!r || r.$deleted || r.reaction_trigger !== "creature_targeted_by_action") continue;
      const hit = RULES.find(([from]) => r.condition_formula === from);
      if (hit) upd[`system.props.reaction_config_table.${rk}.condition_formula`] = hit[1];
      else if (!RULES.some(([, to]) => r.condition_formula === to)) out.push(`= ${tag(a)}: stack row ${rk} has an unexpected formula "${r.condition_formula}" — left`);
    }
    const d = String(P.description ?? "");
    if (d.includes(OLD_LINE)) upd["system.props.description"] = d.replace(OLD_LINE, NEW_LINE);
    if (Object.keys(upd).length) { await disc.update(upd); out.push(`~ ${tag(a)} / Celestial Discipline: ${Object.keys(upd).length} field(s)`); }
    const pe = a.system?.props?.skill_passive_list?.[disc.id];
    if (pe && String(pe.passive_description ?? "").includes(OLD_LINE)) {
      await a.update({ [`system.props.skill_passive_list.${disc.id}.passive_description`]: String(pe.passive_description).replace(OLD_LINE, NEW_LINE) });
      out.push(`~ ${tag(a)}: sheet entry Celestial Discipline text`);
    }
  }
  for (const l of out) log(l);
  return out;
}
