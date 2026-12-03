/**
 * Migration: 2026-12-03-chimerist-anims  (Chimerist wave 3: Consume + Pathogenesis animations)
 * ---------------------------------------------------------------------------
 * Approved mockup (tools/move-engine/moves/chimerist, review rounds v2 + v3, 2026-12-03). Animation only, no rule change:
 *  - Consume: after the spell, mana threads from every creature it hit into the Chimerist's hand, then the MP grant.
 *    The reaction now runs a chain: cs_hit (the action's hit targets) → cs_anim (play_animation) → cs_do (the grant, as it was).
 *  - Pathogenesis: a spore cloud on each creature of the matching Species, then Poisoned. Each species chain gets its
 *    play_animation step between its pool and its apply_ae.
 * The moves are module-borne (scripts/chimerist/mimic-anims.js): flags.animSolo { family: "chimerist", move }.
 * Copies: the world items, the Chimerist class sheet, and the party's copies (Keren's Consume has no animation of its own,
 * nothing deliberate to keep). Only copies that carry the skill's own rows are touched. Updates only, idempotent.
 */
export const key = "2026-12-03-chimerist-anims";
export const description = "Chimerist wave 3: Consume and Pathogenesis animations (play_animation steps + the module moves).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const rowsOf = (it, field) => { const t = it.system?.props?.[field] ?? {}; return Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]); };

function upsertRows(item, rows, upd) {
  const t = item.system?.props?.effect_table ?? {};
  const live = rowsOf(item, "effect_table");
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const hit = live.find(([, r]) => String(r.effect_label ?? "").trim() === row.effect_label);
    if (!hit) { upd[`system.props.effect_table.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(hit[1]?.[f], v)) upd[`system.props.effect_table.${hit[0]}.${f}`] = v;
  }
}

// Consume: the reaction ran cs_do (the grant) directly; now cs_chain = hit targets → animation → the grant
function consume(it, upd) {
  const eff = rowsOf(it, "effect_table"), rx = rowsOf(it, "reaction_config_table");
  if (!eff.some(([, r]) => r.effect_label === "cs_do" && r.effect_kind === "grant")) return false;
  upsertRows(it, [
    { effect_label: "cs_hit", effect_kind: "targeting", auto_target: "skip", candidate_source: "hit_action_targets", mode: "all" },   // as Pathogenesis' pools
    { effect_label: "cs_anim", effect_kind: "play_animation", action_ref: "Consume", target_ref: "cs_hit" },
    { effect_label: "cs_chain", effect_kind: "chain", chain_steps: "cs_hit,cs_anim,cs_do" },
  ], upd);
  for (const [k, r] of rx) if (r.reaction_effect_ref === "cs_do") upd[`system.props.reaction_config_table.${k}.reaction_effect_ref`] = "cs_chain";
  return true;
}

// Pathogenesis: each species chain = its pool → the spores → Poisoned
function pathogenesis(it, upd) {
  const eff = rowsOf(it, "effect_table");
  const chains = eff.filter(([, r]) => r.effect_kind === "chain" && /^patho_[a-z]+$/.test(String(r.effect_label ?? "")));
  if (!chains.length) return false;
  const rows = [];
  for (const [, r] of chains) {
    const sp = r.effect_label.slice("patho_".length), pool = `patho_pool_${sp}`, apply = `patho_apply_${sp}`, anim = `patho_anim_${sp}`;
    if (!eff.some(([, x]) => x.effect_label === pool) || !eff.some(([, x]) => x.effect_label === apply)) continue;
    rows.push({ effect_label: anim, effect_kind: "play_animation", action_ref: "Pathogenesis", target_ref: pool });
    rows.push({ effect_label: r.effect_label, chain_steps: `${pool},${anim},${apply}` });
  }
  if (!rows.length) return false;
  upsertRows(it, rows, upd);
  return true;
}

const SPEC = { Consume: { move: "consume", fix: consume }, Pathogenesis: { move: "pathogenesis", fix: pathogenesis } };

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      if (!s.fix(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
      const solo = { family: "chimerist", move: s.move };
      if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
      const n = Object.keys(upd).length;
      if (!n) continue;
      try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}
