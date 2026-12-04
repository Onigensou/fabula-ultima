/**
 * Migration: 2026-12-02-class-anim-sync  (to-do 34)
 * ---------------------------------------------------------------------------
 * Approved by the user 2026-12-02. Level-up and character creation grant the CLASS SHEET's copy of a skill
 * (levelup-api skillDataFor), but most animations were authored on the main world item only, so new learners got
 * no animation (42 skills) or a pre-port one (Muleta, Descabello, Acceleration, Divination, Stop).
 *
 *  - Class sheets (Classes / Classic Classes + Custom Classes), plus the named copies in EXTRA_COPIES (user's call,
 *    12-02: Gardner's and Cherry's Protect). Party copies are left alone: their animations can be deliberate
 *    (Keren's phantasms, Hina's Bind and Summon).
 *  - ANIMATION ONLY: when the main item has an animation script and the class copy's differs, the animation fields
 *    below are copied from the main item. Rules, costs, rows and text are never touched...
 *  - ...except the play_animation wiring of four skills whose animation only plays through an effect row
 *    (Protect, Verónica, Illusory Shield, Life Transference): the row is added and the chain / reaction that runs
 *    it is pointed at it, exactly as on the main item.
 * Matched by exact name to ONE main world skill (several = skipped and reported). Idempotent; updates only.
 * Going forward this is a workflow rule: animating a main skill = patch its class-sheet copies in the same change.
 */
export const key = "2026-12-02-class-anim-sync";
export const description = "Class-sheet skills get the main item's animation (to-do 34): level-up and character creation hand out the class copy.";

const PLAYABLE_FOLDERS = ["Classic Classes", "Custom Classes"];
/** Non-class actors whose named skills also take the main animation (linked actors: their tokens follow). */
export const EXTRA_COPIES = { "Gardner": ["Protect"], "Cherry": ["Protect"] };
export const ANIM_FIELDS = [
  "animation_script", "animation_preload_urls", "animation_damage_timing_options",
  "animation_damage_timing_offset", "skill_animation_mode", "skill_animation_default",
];

/** Rows to bring over for skills whose animation is a play_animation effect row. */
export const ANIM_ROWS = {
  "Protect":           { rows: ["protect_anim"], chains: ["protect_react"] },
  "Verónica":          { rows: ["ver_anim"], chains: ["ver_do"] },
  "Illusory Shield":   { rows: ["is_anim"], chains: ["is_react"] },
  "Life Transference": { rows: ["lt_anim", "lt_react"], chains: ["lt_react"], reactions: [{ trigger: "creature_completes_action", from: "lt_heal", to: "lt_react" }] },
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isSkill = (i) => i?.system?.props?.skill_type != null && !String(i.system?.container ?? "").trim();
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const liveRows = (t) => Object.entries(t ?? {}).filter(([, r]) => r && typeof r === "object" && r.$deleted !== true);
const byLabel = (t, l) => liveRows(t).find(([, r]) => String(r.effect_label ?? "").trim() === l) ?? null;

export function classActors(game) {
  return [...game.actors].filter((a) => {
    const f = a.folder;
    return f && PLAYABLE_FOLDERS.includes(f.name) && f.folder?.name === "Classes";
  });
}

/** The writes that bring one class copy in line with its main item (animation only). */
export function planCopy(copy, main) {
  const upd = {}, notes = [];
  const p = copy.system?.props ?? {}, mp = main.system?.props ?? {};
  const mainScript = String(mp.animation_script ?? "").trim();
  if (mainScript && String(p.animation_script ?? "").trim() !== mainScript) {
    for (const f of ANIM_FIELDS) if (f in mp && !same(p[f], mp[f])) upd[`system.props.${f}`] = mp[f];
  }
  const spec = ANIM_ROWS[copy.name];
  if (spec) {
    const E = p.effect_table ?? {}, ME = mp.effect_table ?? {};
    let next = Math.max(-1, ...Object.keys(E).map(Number).filter(Number.isFinite)) + 1;
    for (const l of spec.rows) {
      if (byLabel(E, l)) continue;
      const m = byLabel(ME, l);
      if (!m) { notes.push(`main has no ${l} row`); continue; }
      upd[`system.props.effect_table.${next++}`] = { $deleted: false, ...foundry.utils.deepClone(m[1]) };
    }
    for (const l of spec.chains) {
      const c = byLabel(E, l), m = byLabel(ME, l);
      if (!m) continue;
      if (c && !same(c[1].chain_steps, m[1].chain_steps)) upd[`system.props.effect_table.${c[0]}.chain_steps`] = m[1].chain_steps;
    }
    for (const r of spec.reactions ?? []) {
      const hit = liveRows(p.reaction_config_table).find(([, x]) => x.reaction_trigger === r.trigger && x.reaction_effect_ref === r.from);
      if (hit) upd[`system.props.reaction_config_table.${hit[0]}.reaction_effect_ref`] = r.to;
    }
  }
  return { upd, notes };
}

export async function migrate(game, log = () => {}) {
  const out = [];
  const mains = new Map();
  for (const i of game.items) if (isSkill(i)) { if (!mains.has(i.name)) mains.set(i.name, []); mains.get(i.name).push(i); }
  const targets = [...classActors(game).map((a) => [a, null])];
  for (const [actor, skills] of Object.entries(EXTRA_COPIES)) {
    const a = game.actors.find((x) => x.name === actor);
    if (a) targets.push([a, skills]); else out.push(`! ${actor}: not in the world`);
  }
  for (const [a, only] of targets) {
    for (const it of a.items.filter((i) => isSkill(i) && (!only || only.includes(i.name)))) {
      const ms = mains.get(it.name) ?? [];
      if (ms.length !== 1) { if (ms.length > 1) out.push(`! ${where(it)}: ${ms.length} main items share the name, skipped`); continue; }
      const { upd, notes } = planCopy(it, ms[0]);
      for (const n of notes) out.push(`! ${where(it)}: ${n}`);
      if (!Object.keys(upd).length) continue;
      try { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} field(s)`); }
      catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}
