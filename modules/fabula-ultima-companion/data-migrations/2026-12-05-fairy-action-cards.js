/**
 * Migration: 2026-12-05-fairy-action-cards  (user, 2026-12-05 manual playtest)
 * ---------------------------------------------------------------------------
 * The Fey Wanderer Fairy's turn-end helpers play as REAL actions with an action card, like any
 * automated summon's action (the summon autopilot confirms the card after its veto window):
 *   Fey Light       heal 【10 + ½ summoner level】 the ally with the lowest HP % (skips allies healing hurts)
 *   Purifying Glow  remove 1 debuff from the ally with the most debuffs
 * Same triggers, same picks, same amounts. Each item turns from a Passive into an Active skill (cost "-",
 * One Creature, Instantaneous) that carries its own trigger: at the summoner's turn end the trigger
 * picks the ally, then grants the Fairy a free action re-casting the skill locked on that ally
 * (free_action action_ref "self", target_ref the pick, free of cost). The effect itself now runs on
 * the cast (on_activate_effect_ref) against the action's target. Text unchanged (it still reads true).
 *
 * Every copy: world items, every actor's items, unlinked token copies. Pure transform. Idempotent.
 * Save slot 1 holds no Fairy actor and no copy of either item (the robe there only names the
 * summon), so there is no slot patch.
 */
export const key = "2026-12-05-fairy-action-cards";
export const description = "Fey Wanderer Fairy: Fey Light and Purifying Glow play as real actions with an action card (same triggers, picks and amounts).";

const SKILLS = {
  FeyWndFeyLight01: { name: "Fey Light", trigger: "fl_heal_do", pick: "fl_pick", effect: "fl_heal", cast: "fl_cast" },
  FeyWndPurGlow001: { name: "Purifying Glow", trigger: "pg_do", pick: "pg_pick", effect: "pg_clean", cast: "pg_cast" },
};
const which = (item) => SKILLS[item?._id ?? item?.id] ?? Object.values(SKILLS).find((s) => s.name === item?.name) ?? null;

const live = (tbl) => Object.entries(tbl ?? {}).filter(([, r]) => r && r.$deleted !== true);
const byLabel = (tbl, label) => live(tbl).find(([, r]) => r.effect_label === label) ?? null;
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);

/** Flat { path: value } update for one Fey Light / Purifying Glow item (plain object). {} when done. */
export function itemPatch(item) {
  const s = which(item);
  if (!s) return {};
  const P = item?.system?.props ?? {};
  const out = {};
  const set = (path, v) => { if (P[path] !== v) out[`system.props.${path}`] = v; };
  set("skill_type", "Active");
  set("skill_target", "One Creature");
  set("cost", "-");
  set("duration", "Instantaneous");
  set("on_activate_effect_ref", s.effect);

  const T = P.effect_table ?? {};
  // the trigger chain: pick → cast (was pick → effect)
  const trig = byLabel(T, s.trigger);
  const steps = `${s.pick}, ${s.cast}`;
  if (trig && trig[1].chain_steps !== steps) out[`system.props.effect_table.${trig[0]}.chain_steps`] = steps;
  // the effect now lands on the cast's target
  const eff = byLabel(T, s.effect);
  if (eff && eff[1].target_ref !== "action_targets") out[`system.props.effect_table.${eff[0]}.target_ref`] = "action_targets";
  // the free action: the Fairy re-casts this skill, locked on the pick, free of cost
  if (!byLabel(T, s.cast)) {
    out[`system.props.effect_table.${nextKey(T)}`] = {
      $deleted: false, effect_kind: "free_action", effect_label: s.cast, action_ref: "self",
      target_ref: s.pick, free_of_cost: true, source_label: s.name,
    };
  }
  return out;
}

function actorsWithFairySkills() {
  const out = [];
  for (const a of game.actors) out.push(a);
  for (const sc of game.scenes) for (const t of sc.tokens) if (!t.actorLink && t.actor) out.push(t.actor);
  return out;
}

export async function migrate(game, log = () => {}) {
  const lines = [];
  const holders = [...game.items, ...actorsWithFairySkills().flatMap((a) => [...a.items])];
  for (const it of holders) {
    if (!which(it)) continue;
    const up = itemPatch(it.toObject());
    if (!Object.keys(up).length) continue;
    await it.update(up);
    const owner = it.parent ? `${it.parent.name}${it.parent.isToken ? " (token)" : ""} / ` : "";
    lines.push(`~ ${owner}${it.name}: ${Object.keys(up).length} field(s)`);
  }
  for (const l of lines) log(l);
  log(`Fairy action cards: ${lines.length} item(s)`);
  return { applied: true, summary: `${lines.length} item(s)`, lines };
}
