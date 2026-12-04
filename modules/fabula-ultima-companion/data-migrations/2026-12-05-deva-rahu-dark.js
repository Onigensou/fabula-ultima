/**
 * Migration: 2026-12-05-deva-rahu-dark  (user, 2026-12-05 manual playtest)
 * ---------------------------------------------------------------------------
 * Rahu's Eclipse: the Dark damage is 50% of the MP lost (was 40%), matching the 50% MP loss. Formula row
 * re_hp + item text + the sheet entry. Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-rahu-dark";
export const description = "Deva: Rahu's Eclipse deals Dark damage equal to 50% of the MP lost (was 40%).";

const DEVA = "amxILxU7mqQ0jKhZ";
const RAHU = "DvRahuEclipse001";
const F_OLD = "floor(floor(CUR_MP * 0.5) * 0.4)", F_NEW = "floor(floor(CUR_MP * 0.5) * 0.5)";
const T_OLD = "damage equal to 40% of the MP it lost", T_NEW = "damage equal to 50% of the MP it lost";

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const it = a.items.get(RAHU) ?? a.items.find((i) => i.name === "Rahu's Eclipse");
    if (!it) { out.push(`= ${tag(a)}: no Rahu's Eclipse`); continue; }
    const P = it.system?.props ?? {}, upd = {};
    for (const [k, r] of Object.entries(P.effect_table ?? {})) {
      if (!r || r.$deleted || r.effect_label !== "re_hp") continue;
      if (r.damage_amount === F_OLD) upd[`system.props.effect_table.${k}.damage_amount`] = F_NEW;
      else if (r.damage_amount !== F_NEW) out.push(`= ${tag(a)} / Rahu's Eclipse: re_hp "${r.damage_amount}" is not the expected formula — left`);
    }
    if (String(P.description ?? "").includes(T_OLD)) upd["system.props.description"] = String(P.description).replace(T_OLD, T_NEW);
    const n = Object.keys(upd).length;
    if (n) { await it.update(upd); out.push(`~ ${tag(a)} / Rahu's Eclipse: ${n} field(s)`); }
    const se = a.system?.props?.skill_active_list?.[it.id];
    if (se && String(se.active_description ?? "").includes(T_OLD)) {
      await a.update({ [`system.props.skill_active_list.${it.id}.active_description`]: String(se.active_description).replace(T_OLD, T_NEW) });
      out.push(`~ ${tag(a)}: sheet entry Rahu's Eclipse text`);
    }
  }
  for (const l of out) log(l);
  return out;
}
