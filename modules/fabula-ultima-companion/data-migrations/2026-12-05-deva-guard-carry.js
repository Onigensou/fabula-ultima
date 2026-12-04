/**
 * Migration: 2026-12-05-deva-guard-carry  (user, 2026-12-05: "players choose which attack type will be hard to hit her
 * with during the Offense round", option A)
 * ---------------------------------------------------------------------------
 * Her Guard-round +1 DEF / MDEF tiers (Strike Guard 1..4, Magic Guard 1..4) now last through the following Offense
 * round and clear when it ends (at the next Guard round start). Her stance (Vajra / Maya) still ends with the Guard
 * round. Done by moving the 8 tier AEs from tag deva_guard (cleared by o_clear at the Offense start) to their own tag
 * deva_guard_tier, cleared by a new g_clear_tier step in the Guard chains (guard, guard_nf). Tiers still only build in
 * Guard rounds (their rows need AE_COUNT_GUARD_ROUND > 0). Passive text updated. Every copy (world actor, unlinked
 * tokens, live tier AEs on the actor). Idempotent.
 */
export const key = "2026-12-05-deva-guard-carry";
export const description = "Deva: her Guard-round DEF/MDEF bonuses carry through the next Offense round, then reset.";

const DEVA = "amxILxU7mqQ0jKhZ";
const TIER = /^(Strike|Magic) Guard [1-4]$/;
const OLD_TAG = "deva_guard", NEW_TAG = "deva_guard_tier";
const CLEAR_ROW = { $deleted: false, effect_kind: "remove_ae", effect_label: "g_clear_tier", filter_tag: NEW_TAG, target_ref: "self", include_persistent: "true", count: "all" };
const T_OLD = "raises the defense it checked by 1 until the round ends. Max +4 each.";
const T_NEW = "raises the defense it checked by 1 until her next Offense round ends. Max +4 each.";

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const byLabel = (tbl, label) => Object.entries(tbl ?? {}).find(([, r]) => r && r.$deleted !== true && r.effect_label === label);
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;
const retag = (tags) => (tags ?? []).map((t) => (t === OLD_TAG ? NEW_TAG : t));

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const disc = a.items.find((i) => i.name === "Celestial Discipline");
    if (!disc) { out.push(`= ${tag(a)}: no Celestial Discipline`); continue; }
    // 1. tier AE templates on the item, and any live tier AEs on the actor
    const tierUpd = disc.effects.filter((e) => TIER.test(e.name) && (e.system?.tags ?? []).includes(OLD_TAG)).map((e) => ({ _id: e.id, "system.tags": retag(e.system.tags) }));
    if (tierUpd.length) { await disc.updateEmbeddedDocuments("ActiveEffect", tierUpd); out.push(`~ ${tag(a)} / Celestial Discipline: ${tierUpd.length} tier AE(s) retagged`); }
    const liveUpd = a.effects.filter((e) => TIER.test(e.name) && (e.system?.tags ?? []).includes(OLD_TAG)).map((e) => ({ _id: e.id, "system.tags": retag(e.system.tags) }));
    if (liveUpd.length) { await a.updateEmbeddedDocuments("ActiveEffect", liveUpd); out.push(`~ ${tag(a)}: ${liveUpd.length} live tier AE(s) retagged`); }
    // 2. the clear step + its place in both Guard chains (right after g_clear_st)
    const P = disc.system?.props ?? {}, upd = {};
    if (!byLabel(P.effect_table, "g_clear_tier")) upd[`system.props.effect_table.${nextKey(P.effect_table)}`] = CLEAR_ROW;
    for (const chain of ["guard", "guard_nf"]) {
      const ch = byLabel(P.effect_table, chain);
      if (!ch) { out.push(`= ${tag(a)}: no ${chain} chain`); continue; }
      const steps = String(ch[1].chain_steps ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (steps.includes("g_clear_tier")) continue;
      const at = steps.indexOf("g_clear_st");
      steps.splice(at < 0 ? 0 : at + 1, 0, "g_clear_tier");
      upd[`system.props.effect_table.${ch[0]}.chain_steps`] = steps.join(",");
    }
    if (String(P.description ?? "").includes(T_OLD)) upd["system.props.description"] = String(P.description).replace(T_OLD, T_NEW);
    const n = Object.keys(upd).length;
    if (n) { await disc.update(upd); out.push(`~ ${tag(a)} / Celestial Discipline: ${n} field(s)`); }
    const pe = a.system?.props?.skill_passive_list?.[disc.id];
    if (pe && String(pe.passive_description ?? "").includes(T_OLD)) {
      await a.update({ [`system.props.skill_passive_list.${disc.id}.passive_description`]: String(pe.passive_description).replace(T_OLD, T_NEW) });
      out.push(`~ ${tag(a)}: sheet entry Celestial Discipline text`);
    }
  }
  for (const l of out) log(l);
  return out;
}
