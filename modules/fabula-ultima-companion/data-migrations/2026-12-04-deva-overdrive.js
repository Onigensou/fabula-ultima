/**
 * Migration: 2026-12-04-deva-overdrive  (Deva's finisher becomes an Overdrive gauge, user design 2026-12-04)
 * ---------------------------------------------------------------------------
 * The form finishers (Fists of Fury / Fists of Focus) used to be a pattern turn, so Hina's Stop on her last
 * activation could skip them. Now each Offense round starts a locked Overdrive gauge (gauge.js, effect_kind
 * "start_gauge") that fills over the round and always goes off at round end, as a free action outside the turn
 * order: nothing can skip or break it. Time only (user 2026-12-04).
 *
 * 1. Celestial Discipline: rows o_od_fury / o_od_focus (start_gauge) appended to the to_strike / to_magic
 *    Offense chains. Fury aims at the lowest HP % (gauge_target_focus lowest_hp_pct), Focus hits all enemies.
 *    Text line before "<p>She cannot be " (item + sheet entry).
 * 2. The finisher turns are gone: Ground Slam no longer grants "Strike Fists", Rahu's Eclipse no longer grants
 *    "Magic Fists" (rows deleted, out of their chains), and the "Fists of Fury" / "Fists of Focus" pattern rows
 *    are deleted. Her Offense round keeps every activation for her normal moves.
 * Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-04-deva-overdrive";
export const description = "Deva: form finishers become a locked Overdrive gauge (starts each Offense round, goes off at round end, cannot be skipped); Fists pattern turns removed.";

const DEVA = "amxILxU7mqQ0jKhZ";
const DISC = "DvDisciplineP001", SLAM = "DvGroundSlam0001", RAHU = "DvRahuEclipse001";

const gaugeRow = (label, skill, focus) => ({
  $deleted: false, effect_kind: "start_gauge", effect_label: label, action_ref: skill, target_ref: "self",
  gauge_id: "overdrive", gauge_name: "Overdrive", gauge_x: "10", gauge_fill_time: "1", gauge_fill_turn: "0",
  gauge_fill_hit: "0", gauge_fill_damage: "0", gauge_release: "round_end", gauge_at_round_end: "always",
  gauge_lock: true, gauge_repeat: false, gauge_target_focus: focus,
});
const ROWS = [
  { chain: "to_strike", row: gaugeRow("o_od_fury", "Fists of Fury", "lowest_hp_pct") },
  { chain: "to_magic", row: gaugeRow("o_od_focus", "Fists of Focus", "") },
];
const OD_LINE = "<p>In an Offense round her <strong>Overdrive</strong> fills as the round goes on. At round end it unleashes her form's finisher, and nothing can stop it.</p>";
const PROV = "<p>She cannot be ";

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return { applied: true, summary: out.join(" | ") };
}
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const byLabel = (tbl, label) => Object.entries(tbl ?? {}).find(([, r]) => r && r.$deleted !== true && r.effect_label === label);
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;
const dropStep = (steps, step) => String(steps ?? "").split(",").map((s) => s.trim()).filter((s) => s && s !== step).join(",");

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const itemOf = (id, name) => a.items.get(id) ?? a.items.find((i) => i.name === name);

    // 1. Celestial Discipline: Overdrive rows in the Offense chains + text
    const disc = itemOf(DISC, "Celestial Discipline");
    if (disc) {
      const P = disc.system?.props ?? {}, upd = {};
      let k = nextKey(P.effect_table);
      for (const { chain, row } of ROWS) {
        if (!byLabel(P.effect_table, row.effect_label)) upd[`system.props.effect_table.${k++}`] = row;
        const c = byLabel(P.effect_table, chain);
        const steps = String(c?.[1]?.chain_steps ?? "");
        if (c && !steps.split(",").map((s) => s.trim()).includes(row.effect_label)) {
          upd[`system.props.effect_table.${c[0]}.chain_steps`] = `${steps},${row.effect_label}`;
        }
      }
      const d = String(P.description ?? "");
      if (!d.includes(OD_LINE) && d.includes(PROV)) upd["system.props.description"] = d.replace(PROV, OD_LINE + PROV);
      if (Object.keys(upd).length) { await disc.update(upd); out.push(`~ ${tag(a)} / Celestial Discipline: ${Object.keys(upd).length} field(s)`); }
      const pe = a.system?.props?.skill_passive_list?.[disc.id];
      if (pe && !String(pe.passive_description ?? "").includes(OD_LINE) && String(pe.passive_description ?? "").includes(PROV)) {
        await a.update({ [`system.props.skill_passive_list.${disc.id}.passive_description`]: String(pe.passive_description).replace(PROV, OD_LINE + PROV) });
        out.push(`~ ${tag(a)}: sheet entry Celestial Discipline text`);
      }
    } else out.push(`! ${tag(a)}: no Celestial Discipline`);

    // 2. Openers stop granting the Fists markers
    for (const [id, name, chain, step] of [[SLAM, "Ground Slam", "gs_next", "gs_fists"], [RAHU, "Rahu's Eclipse", "re_chain", "re_fists"]]) {
      const it = itemOf(id, name); if (!it) continue;
      const P = it.system?.props ?? {}, upd = {};
      const row = byLabel(P.effect_table, step);
      if (row) upd[`system.props.effect_table.${row[0]}.$deleted`] = true;
      const c = byLabel(P.effect_table, chain);
      if (c && String(c[1].chain_steps ?? "").split(",").map((s) => s.trim()).includes(step)) {
        upd[`system.props.effect_table.${c[0]}.chain_steps`] = dropStep(c[1].chain_steps, step);
      }
      if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${tag(a)} / ${name}: no longer grants its Fists marker`); }
    }

    // 2b. The finisher pattern turns
    const pt = a.system?.props?.action_pattern_table ?? {}, pupd = {};
    for (const [rk, r] of Object.entries(pt)) {
      if (!r || r.$deleted) continue;
      if (r.action_pattern_name === "Fists of Fury" || r.action_pattern_name === "Fists of Focus") pupd[`system.props.action_pattern_table.${rk}.$deleted`] = true;
    }
    if (Object.keys(pupd).length) { await a.update(pupd); out.push(`~ ${tag(a)}: ${Object.keys(pupd).length} Fists pattern row(s) deleted`); }
  }
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
