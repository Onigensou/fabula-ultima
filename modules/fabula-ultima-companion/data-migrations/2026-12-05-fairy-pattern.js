/**
 * Migration: 2026-12-05-fairy-pattern  (user, 2026-12-05 manual playtest)
 * ---------------------------------------------------------------------------
 * The Fey Wanderer Fairy acts ONCE per summoner turn, picked by its own Action Pattern like a guest/summon AI,
 * not by two separate triggers that could both fire:
 *   - One turn-end trigger (King Gorger's Faithful Companion pattern): at the summoner's turn end, when an ally
 *     is hurt or holds a cleansable debuff, the Fairy gets a free "Skill" action; the summon autopilot picks it
 *     from the Action Pattern (enemy-autopilot tryPatternedGrantPick) and auto-confirms after the veto window.
 *     Lives on Fey Light (its old trigger row, re-pointed). Purifying Glow's own trigger is removed.
 *   - Action Pattern = exactly two rows:
 *       Fey Light       priority 5, formula ANY_ALLY_HURT == 1,                  focus lowest_hp_pct
 *       Purifying Glow  priority 6, formula ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1, focus most_cleansable_debuffs
 *     Priority weights (gap 0 = 3, gap 1 = 2): when both qualify Glow wins ~60/40, "slightly, not certain".
 *     The leftover Sylph rows (Dive Strike, Talon Rake; the Fairy owns neither skill) are replaced.
 *   - Both skills aim at "One Ally" (an AI "One Creature" means the other side), and declare who they may reach:
 *       Fey Light       IS_SOURCE == 0 && HEAL_REVERSED == 0 && CUR_HP < MAX_HP   (never a full-HP ally)
 *       Purifying Glow  IS_SOURCE == 0 && CLEANSABLE_DEBUFF_COUNT > 0
 *   - The old pick/cast chain rows (fl_heal_do, fl_pick, fl_cast, pg_do, pg_pick, pg_cast) are marked deleted.
 *   - Text: one line on each, "The Fairy uses one of its skills per turn."
 * Every copy: world items + every actor holding the skills (world actors, unlinked token copies). The pattern goes
 * on every actor that holds Fey Light. Idempotent. Save slot 1 holds no Fairy actor and no copy of either skill
 * (the robe there only names the summon), so there is no slot patch.
 */
export const key = "2026-12-05-fairy-pattern";
export const description = "Fey Wanderer Fairy: one action per summoner turn, chosen by its Action Pattern (Purifying Glow +1 priority over Fey Light).";

const FL = { id: "FeyWndFeyLight01", name: "Fey Light" };
const PG = { id: "FeyWndPurGlow001", name: "Purifying Glow" };
const ACT_LABEL = "fairy_act";
const TRIGGER_COND = "SUBJECT_IS_MY_SUMMONER == 1 && (ANY_ALLY_HURT == 1 || ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1)";
const DEAD_ROWS = { [FL.id]: ["fl_heal_do", "fl_pick", "fl_cast"], [PG.id]: ["pg_do", "pg_pick", "pg_cast"] };
const ELIG = {
  [FL.id]: "IS_SOURCE == 0 && HEAL_REVERSED == 0 && CUR_HP < MAX_HP",
  [PG.id]: "IS_SOURCE == 0 && CLEANSABLE_DEBUFF_COUNT > 0",
};
const ONE_LINE = "<li><p>The Fairy uses one of its skills per turn.</p></li>";
const PATTERN_ROW = (name, priority, formula, focus) => ({
  $deleted: false, action_pattern_name: name, action_pattern_priority: String(priority),
  action_pattern_condition: "formula", action_pattern_string: formula, action_pattern_target_focus: focus,
  action_pattern_focus_status: "", action_pattern_cooldown: "0", action_pattern_hp_ceiling: "0",
  action_pattern_hp_reserve: "0", action_pattern_value_1: "0", action_pattern_value_2: "0",
});
export const PATTERN = [
  PATTERN_ROW(FL.name, 5, "ANY_ALLY_HURT == 1", "lowest_hp_pct"),
  PATTERN_ROW(PG.name, 6, "ANY_ALLY_HAS_CLEANSABLE_DEBUFF == 1", "most_cleansable_debuffs"),
];

const live = (tbl) => Object.entries(tbl ?? {}).filter(([, r]) => r && r.$deleted !== true);
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const which = (item) => {
  const id = item?._id ?? item?.id;
  if (id === FL.id || item?.name === FL.name) return FL.id;
  if (id === PG.id || item?.name === PG.name) return PG.id;
  return null;
};

/** Flat { path: value } update for one Fey Light / Purifying Glow item (plain object). {} when done. */
export function itemPatch(item) {
  const w = which(item);
  if (!w) return {};
  const P = item?.system?.props ?? {};
  const out = {};
  const set = (path, v) => { if (P[path] !== v) out[`system.props.${path}`] = v; };
  set("skill_target", "One Ally");
  set("target_eligibility", ELIG[w]);
  const T = P.effect_table ?? {};
  for (const [k, r] of live(T)) if (DEAD_ROWS[w].includes(r.effect_label)) out[`system.props.effect_table.${k}.$deleted`] = true;
  const R = P.reaction_config_table ?? {};
  if (w === FL.id) {
    if (!live(T).some(([, r]) => r.effect_label === ACT_LABEL)) {
      out[`system.props.effect_table.${nextKey(T)}`] = { $deleted: false, effect_kind: "free_action", effect_label: ACT_LABEL, action_ref: "Skill" };
    }
    const trig = live(R).find(([, r]) => r.reaction_effect_ref === "fl_heal_do" || r.reaction_effect_ref === ACT_LABEL);
    if (trig) {
      const [k, r] = trig;
      if (r.reaction_effect_ref !== ACT_LABEL) out[`system.props.reaction_config_table.${k}.reaction_effect_ref`] = ACT_LABEL;
      if (r.condition_formula !== TRIGGER_COND) out[`system.props.reaction_config_table.${k}.condition_formula`] = TRIGGER_COND;
    } else {
      out[`system.props.reaction_config_table.${nextKey(R)}`] = {
        $deleted: false, condition_formula: TRIGGER_COND, reaction_effect_ref: ACT_LABEL, reaction_passive_mode: "force",
        reaction_source: "ally", reaction_trigger: "turn_end",
      };
    }
  } else {
    for (const [k, r] of Object.entries(R)) if (r && r.reaction_effect_ref === "pg_do") out[`system.props.reaction_config_table.-=${k}`] = null;
  }
  const d = String(P.description ?? "");
  if (d && !d.includes(ONE_LINE) && d.includes("</ul>")) out["system.props.description"] = d.replace(/<\/ul>\s*$/, `${ONE_LINE}</ul>`);
  return out;
}

/** Flat update for an actor holding Fey Light: its Action Pattern becomes exactly the two rows. {} when done. */
export function actorPatch(actor) {
  const items = actor?.items ?? [];
  const list = Array.isArray(items) ? items : [...items];
  if (!list.some((i) => which(i) === FL.id)) return {};
  const tbl = actor?.system?.props?.action_pattern_table ?? {};
  const rows = live(tbl).map(([, r]) => r);
  const same = rows.length === PATTERN.length && PATTERN.every((want, i) => Object.entries(want).every(([k, v]) => rows[i]?.[k] === v));
  if (same) return {};
  const out = {};
  for (const k of Object.keys(tbl)) out[`system.props.action_pattern_table.-=${k}`] = null;
  const base = nextKey(tbl);
  PATTERN.forEach((row, i) => { out[`system.props.action_pattern_table.${base + i}`] = { ...row }; });
  return out;
}

function allActors() {
  const out = [...game.actors];
  for (const sc of game.scenes) for (const t of sc.tokens) if (!t.actorLink && t.actor) out.push(t.actor);
  return out;
}

export async function migrate(game, log = () => {}) {
  const lines = [];
  const actors = allActors();
  for (const it of [...game.items, ...actors.flatMap((a) => [...a.items])]) {
    const up = itemPatch(it.toObject());
    const keys = Object.keys(up);
    if (!keys.length) continue;
    await it.update(up);
    const owner = it.parent ? `${it.parent.name}${it.parent.isToken ? " (token)" : ""} / ` : "";
    lines.push(`~ ${owner}${it.name}: ${keys.length} field(s)`);
  }
  for (const a of actors) {
    const up = actorPatch(a.toObject());
    if (!Object.keys(up).length) continue;
    // "-=" keys and the re-add in one update: Foundry deletes first, then merges the new rows.
    await a.update(up);
    lines.push(`~ ${a.name}${a.isToken ? " (token)" : ""}: Action Pattern = Fey Light (5) + Purifying Glow (6)`);
  }
  for (const l of lines) log(l);
  log(`Fairy pattern: ${lines.length} change(s)`);
  return { applied: true, summary: `${lines.length} change(s)`, lines };
}
