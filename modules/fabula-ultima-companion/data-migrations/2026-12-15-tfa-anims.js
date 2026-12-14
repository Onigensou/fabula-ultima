/**
 * Migration: 2026-12-15-tfa-anims  (Techno Fantasy Atlas: Esper · Mutant · Pilot animations)
 * ---------------------------------------------------------------------------
 * Approved mockups: plan page 7fc82b03 anims-esper / anims-mutant / anims-pilot.html r1-r6, all 24 takes approved
 * 2026-12-15. Animation only, no rule change. Runs AFTER 2026-12-15-tfa-esper / -mutant / -pilot (their rows).
 *  1. flags.animSolo { family: "tfa", move, turn } (scripts/tfa/tfa-anim.js routes it) on:
 *     - the skills in MOVES (world items, class sheets, actors, unlinked tokens, by name); turn = the take the action's
 *       own ANIMATION plays, "none" = the take plays from a row (HOOKS, the Esper rows) or from the Pilot's code (playTfaTake)
 *     - the Pilot's Objective options (core actions, by flag coreAction): Board, Leave Vehicle, Call Vehicle
 *     - the weapons whose attack is a take (WEAPONS): the Unarmed Strike (the Mutant's form strike; no form = the
 *       game's own attack) and the Pilot's weapon modules (world "Module: X" + the Pilots' copies)
 *  2. HOOKS: the Mutant reactions' play_animation steps, stepped into their chains. The Esper rows already carry their
 *     anim steps (2026-12-15-tfa-esper: pg_anim_<el>, ps_anim, pb_anim, cv_anim, rp_anim): none added here.
 * A copy with an animation script of its own is left alone. Updates only, idempotent.
 */
export const key = "2026-12-15-tfa-anims";
export const description = "Esper / Mutant / Pilot animations (module-borne moves on the skills, the Pilot's Objective options and weapon modules, the Unarmed Strike; play_animation steps in the Mutant reactions).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// skill name → [move, turn]
const MOVES = {
  // Esper: every take plays from its own row (tfa-esper)
  "Atmokinesis": ["es_atmo", "none"], "Gravitokinesis": ["es_gravito", "none"], "Photokinesis": ["es_photo", "none"], "Thermokinesis": ["es_thermo", "none"],
  "Clairvoyance": ["es_clair", "none"], "Psychic Backlash": ["es_backlash", "none"], "Psychic Shield": ["es_shield", "none"], "Reassuring Presence": ["es_reassure", "none"],
  // Mutant: Theriomorphosis is the action's own take (the forms come from its tf_menu pick); the rest are HOOKS rows
  "Theriomorphosis": ["mu_therio", "mu_therio"], "Genoclepsis": ["mu_geno", "none"], "Ecdysis": ["mu_ecdysis", "none"], "Biophagy": ["mu_biophagy", "none"],
  // Pilot: the panel effects (pilot_heart / pilot_flex / pilot_overload / pilot_witch / pilot_sync) play their take
  // through playTfaTake once the pick is known
  "Heart in the Engine": ["pi_heart", "none"], "Flexible Configuration": ["pi_config", "none"], "Overload Burst": ["pi_overload", "none"],
  "Steel Witch": ["pi_witch", "none"], "Dynamic Synchronization": ["pi_sync", "none"],
};
// the Pilot's Objective options (core-action items, flags coreAction) → [move, turn]
const OBJECTIVES = { "objective:pilot_board": ["pi_board", "pi_board"], "objective:pilot_leave": ["pi_board", "pi_board:1"], "objective:pilot_call": ["pi_summon", "pi_summon"] };
// weapons (and the Counterstrike support module) by name → [move, turn]
const WEAPONS = {
  "Unarmed Strike": ["mu_strike", "mu_strike"],
  "Module: Machine Gun": ["pi_atk_mg", "pi_atk_mg"], "Module: Cannon": ["pi_atk_cannon", "pi_atk_cannon"],
  "Module: Claymore": ["pi_atk_blade", "pi_atk_blade"], "Module: Axe": ["pi_atk_blade", "pi_atk_blade"], "Module: Blade": ["pi_atk_blade", "pi_atk_blade"],
  "Module: Scythe": ["pi_atk_blade", "pi_atk_blade"], "Module: Counterstrike": ["pi_counter", "none"],
};
const UNARMED_ID = "bwqZvS4NXw7bCrmV";

// ═══════════════════════ HOOKS: the chained takes ═══════════════════════
// skill → [{ chain, step (the new play_animation row), take "<move>[:<el>]", target (target_ref), after (null = first) }]
const ECD = ["air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];
const HOOKS = {
  // Yes (gc_yes): after the stolen forms are on and Pterotheria flies, before the Geno marks clear
  "Genoclepsis": [{ chain: "gc_yes", step: "gc_anim", take: "mu_geno", target: "trigger_subject", after: "gc_fly" }],
  // the shed: after the new Resistance is on, before Greater Ecdysis' prompt
  "Ecdysis": ECD.map((e) => ({ chain: `ec_to_${e}`, step: `ec_anim_${e}`, take: `mu_ecdysis:${e}`, target: "self", after: `ec_${e}` })),
  // the drain from the creature the attack hurt, before the HP / MP come back
  "Biophagy": [{ chain: "bio_go", step: "bio_anim", take: "mu_biophagy", target: "trigger_subject", after: null }],
};

function copies(names, { gear = false } = {}) {
  const want = new Set(names), out = [];
  for (const i of game.items) if (want.has(i.name)) out.push(i);
  for (const a of game.actors) out.push(...a.items.filter((i) => want.has(i.name)));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => want.has(i.name)));
  return gear ? out : out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();
const rowsOf = (it, field = "effect_table") => { const t = it.system?.props?.[field] ?? {}; return Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]); };
const rowBy = (it, label) => rowsOf(it).find(([, r]) => String(r.effect_label ?? "").trim() === label) ?? null;
const steps = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
function upsertRows(item, rows, upd) {
  const t = item.system?.props?.effect_table ?? {};
  const live = rowsOf(item);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const hit = live.find(([, r]) => String(r.effect_label ?? "").trim() === row.effect_label);
    if (!hit) { upd[`system.props.effect_table.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(hit[1]?.[f], v)) upd[`system.props.effect_table.${hit[0]}.${f}`] = v;
  }
}
function stepIn(list, add, after) { const s = list.filter((x) => x !== add); const at = after ? s.indexOf(after) : -1; s.splice(at >= 0 ? at + 1 : 0, 0, add); return s; }

// the HOOKS rows of one copy; returns the notes (a missing chain = the copy is not the class skill's rows)
function hookRows(it, upd) {
  const notes = [], rows = [];
  for (const h of HOOKS[it.name] ?? []) {
    const ch = rowBy(it, h.chain);
    if (!ch || String(ch[1].effect_kind ?? "") !== "chain") { notes.push(`${h.step}: no ${h.chain} chain`); continue; }
    rows.push({ effect_label: h.step, effect_kind: "play_animation", action_ref: `${it.name}#${h.take}`, target_ref: h.target });
    rows.push({ effect_label: h.chain, chain_steps: stepIn(steps(ch[1].chain_steps), h.step, h.after).join(", ") });
  }
  if (rows.length) upsertRows(it, rows, upd);
  return notes;
}

async function flagOne(it, move, turn, out, { hooks = false } = {}) {
  const upd = {};
  if (plain(it.system?.props?.animation_script) || it.flags?.[M]?.animationScript) { out.push(`- ${where(it)}: has its own animation, left alone`); return; }
  const notes = hooks ? hookRows(it, upd) : [];
  const solo = { family: "tfa", move, turn };
  if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
  if (notes.length) out.push(`- ${where(it)}: ${notes.join("; ")}`);
  const n = Object.keys(upd).length;
  if (!n) return;
  try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
  catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) { const [move, turn] = MOVES[it.name]; await flagOne(it, move, turn, out, { hooks: true }); }
  for (const it of game.items) { const ca = it.flags?.[M]?.coreAction; if (OBJECTIVES[ca]) await flagOne(it, ...OBJECTIVES[ca], out); }
  // the Unarmed Strike is the world item (never embedded); the modules: the world item and every Pilot's copy
  for (const it of copies(Object.keys(WEAPONS), { gear: true })) {
    if (it.name === "Unarmed Strike" && (it.parent || it.id !== UNARMED_ID)) continue;
    await flagOne(it, ...WEAPONS[it.name], out);
  }
  for (const l of out) log(l);
  return out;
}
