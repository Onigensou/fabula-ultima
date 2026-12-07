/**
 * Migration: 2026-12-07-fafnir-spellbreaker  (user, 2026-12-07)
 * ---------------------------------------------------------------------------
 * Both Fafnirs (Valley ⭐️ Fafnir and ⭐️ Hilde-Fafnir; never Bandit Fafnir) learn Spellbreaker Roar: a spell that
 * removes every dispellable effect from all enemies (Mercy, Barrier, Elemental Shroud, Acceleration…), no damage.
 * Players were spreading Mercy across the whole party; this answers a buff-stacking strategy and nothing else.
 *
 * The AI only uses it when the party carries 5+ dispellable buffs (ENEMY_DISPELLABLE_BUFF_COUNT, skill-formulas.js:
 * every copy counts, so Mercy on four allies = 4). Why 5 (user, 12-07; first 4): a support's 3-turn spells (Barrier, Shrouds) hold at about
 * 3 at once, so normal support play never triggers it; scene-long Mercy piles up, so spreading it does.
 * Cooldown 1 round (Fafnir acts 4 times a round: at most one roar per round). Priority sits a step above her usual
 * picks so it wins about 60% of her turns once the trigger is met, not every time:
 *   Valley Fafnir  8 (Ruinous Breath 7, the rest 5; recovery-phase Storm Calm 9 / Summon 10 stay on top)
 *   Hilde-Fafnir   7 (Wyrmbreath / Disenchant 5, Impalement 4; Lance of Ruin 12 and Reinslaughter 20 stay on top)
 * Hilde keeps her single-target Disenchant (fires on a Fire / Bolt ward).
 *
 * Built from Hilde's Disenchant (same CSB template, the same remove_ae row), so it reads and resolves like it.
 * Every copy: both world actors and every unlinked token copy of them on any scene. Idempotent.
 */
export const key = "2026-12-07-fafnir-spellbreaker";
export const description = "Both Fafnirs learn Spellbreaker Roar (dispel all enemies) and use it when the party holds 5+ dispellable buffs.";

export const FAFNIR_ID = "P1uCkpNnxLRBNqZr";
export const HILDE_ID = "2SFrEMqLBfqzc7Nj";
export const SKILL_ID = "FafSpellbreakr01";
export const SKILL_NAME = "Spellbreaker Roar";
export const THRESHOLD = 5;
export const FORMULA = `ENEMY_DISPELLABLE_BUFF_COUNT >= ${THRESHOLD}`;
const PRIORITY = { [FAFNIR_ID]: 8, [HILDE_ID]: 7 };
const DESCRIPTION = "<p>Lets out a roar that tears magic apart. Removes all magical buffs from every enemy.</p>";

export const STRIP_ROW = {
  $deleted: false, count: "all", effect_kind: "remove_ae", effect_label: "sbr_strip",
  filter_tag: "dispellable", target_ref: "action_targets",
};

/** The props that make it Spellbreaker Roar, laid over a copy of Disenchant. */
export const PROPS = {
  name: SKILL_NAME,
  cost: "30 MP",
  skill_type: "Spell",
  skill_target: "All Enemies",
  skill_range: "Range",
  duration: "Instantaneous",
  description: DESCRIPTION,
  effect_table: { 0: STRIP_ROW },
  on_activate_effect_ref: "sbr_strip",
};

export const patternRow = (actorId) => ({
  $deleted: false, action_pattern_name: SKILL_NAME, action_pattern_priority: String(PRIORITY[actorId]),
  action_pattern_condition: "formula", action_pattern_string: FORMULA, action_pattern_target_focus: "auto",
  action_pattern_focus_status: "", action_pattern_cooldown: "1", action_pattern_hp_ceiling: "0",
  action_pattern_hp_reserve: "0", action_pattern_value_1: "", action_pattern_value_2: "", action_pattern_weight: "",
});

const live = (tbl) => Object.entries(tbl ?? {}).filter(([, r]) => r && r.$deleted !== true);
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const baseIdOf = (actor) => actor?.isToken ? (actor.token?.actorId ?? actor._id ?? actor.id) : (actor?._id ?? actor?.id);
export const isFafnir = (actor) => [FAFNIR_ID, HILDE_ID].includes(baseIdOf(actor));

/** Item data for Spellbreaker Roar, from a Disenchant toObject(). */
export function buildSkill(disenchant) {
  const data = foundry.utils.deepClone(disenchant);
  data._id = SKILL_ID;
  data.name = SKILL_NAME;
  for (const [k, v] of Object.entries(PROPS)) data.system.props[k] = foundry.utils.deepClone(v);
  data.system.props.uuid = "";
  data.effects = [];
  return data;
}

/** Flat update for a Fafnir's own Spellbreaker Roar when it drifted from PROPS. {} when it matches. */
export function skillPatch(item) {
  const P = item?.system?.props ?? {};
  const out = {};
  for (const k of ["cost", "skill_type", "skill_target", "skill_range", "duration", "description", "on_activate_effect_ref"]) {
    if (P[k] !== PROPS[k]) out[`system.props.${k}`] = PROPS[k];
  }
  const rows = live(P.effect_table);
  const same = rows.length === 1 && Object.entries(STRIP_ROW).every(([k, v]) => rows[0][1][k] === v);
  if (!same) {
    for (const k of Object.keys(P.effect_table ?? {})) out[`system.props.effect_table.-=${k}`] = null;
    out[`system.props.effect_table.${nextKey(P.effect_table)}`] = { ...STRIP_ROW };
  }
  return out;
}

/** Flat update adding (or correcting) the Spellbreaker Roar pattern row. {} when it is right. */
export function patternPatch(actor) {
  const id = baseIdOf(actor);
  if (!PRIORITY[id]) return {};
  const tbl = actor?.system?.props?.action_pattern_table ?? {};
  const want = patternRow(id);
  const hit = live(tbl).find(([, r]) => r.action_pattern_name === SKILL_NAME);
  if (!hit) return { [`system.props.action_pattern_table.${nextKey(tbl)}`]: want };
  const [k, r] = hit;
  const out = {};
  for (const [f, v] of Object.entries(want)) if (r[f] !== v) out[`system.props.action_pattern_table.${k}.${f}`] = v;
  return out;
}

function allActors() {
  const out = [...game.actors];
  for (const sc of game.scenes) for (const t of sc.tokens) if (!t.actorLink && t.actor) out.push(t.actor);
  return out;
}

export async function migrate(game, log = () => {}) {
  const hilde = game.actors.get(HILDE_ID);
  const disenchant = hilde?.items.find((i) => i.name === "Disenchant");
  if (!disenchant) throw new Error("Hilde-Fafnir's Disenchant not found: it is the template for Spellbreaker Roar");
  const lines = [];
  for (const a of allActors().filter(isFafnir)) {
    const where = `${a.name}${a.isToken ? ` (token on ${a.token?.parent?.name})` : ""}`;
    const own = a.items.find((i) => i.name === SKILL_NAME);
    if (!own) {
      await a.createEmbeddedDocuments("Item", [buildSkill(disenchant.toObject())], { keepId: true });
      lines.push(`+ ${where}: ${SKILL_NAME}`);
    } else {
      const up = skillPatch(own.toObject());
      if (Object.keys(up).length) { await own.update(up); lines.push(`~ ${where}: ${SKILL_NAME} ${Object.keys(up).length} field(s)`); }
    }
    const pp = patternPatch(a.toObject ? { ...a.toObject(), isToken: a.isToken, token: a.token } : a);
    if (Object.keys(pp).length) { await a.update(pp); lines.push(`~ ${where}: Action Pattern row ${SKILL_NAME} (${FORMULA})`); }
  }
  for (const l of lines) log(l);
  log(`Fafnir Spellbreaker Roar: ${lines.length} change(s)`);
  return { applied: true, summary: `${lines.length} change(s)`, lines };
}
