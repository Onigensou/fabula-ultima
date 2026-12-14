/**
 * Migration: 2026-12-15-tfa-anims  (Techno Fantasy Atlas: Esper · Mutant · Pilot animations)
 * ---------------------------------------------------------------------------
 * Approved mockups: plan page 7fc82b03 anims-esper / anims-mutant / anims-pilot.html r1-r6, all 24 takes approved
 * 2026-12-15. Animation only, no rule change.
 *  1. The moves are module-borne (scripts/tfa/tfa-anims.js): flags.animSolo { family: "tfa", move, turn } on every skill
 *     in MOVES. `turn` = the take the action's own ANIMATION state plays; "none" = the take plays from a row (HOOKS).
 *  2. HOOKS: the skills whose take plays later in a chain (a reaction, an offer, a menu option) get a play_animation row
 *     "<skill>#<take>[:<el>]" stepped into the named chains. ┌──────────────────────────────────────────────────────┐
 *     The table is the routing contract with the logic builders (Esper / Mutant / Pilot): rows marked TODO are left
 *     alone until the builder names the chain.                                └──────────────────────────────────────┘
 * Copies: the world items, the class sheets, every actor and unlinked token, by name. A copy with an animation script of
 * its own is left alone; equipment is skipped. Updates only, idempotent.
 */
export const key = "2026-12-15-tfa-anims";
export const description = "Esper / Mutant / Pilot animations (module-borne moves; play_animation steps in the kinesis offers and the other chained takes).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// skill name → [move, turn]
const MOVES = {
  // Esper
  "Atmokinesis": ["es_atmo", "none"], "Gravitokinesis": ["es_gravito", "none"], "Photokinesis": ["es_photo", "none"], "Thermokinesis": ["es_thermo", "none"],
  "Clairvoyance": ["es_clair", "es_clair"], "Psychic Backlash": ["es_backlash", "none"], "Psychic Shield": ["es_shield", "none"], "Reassuring Presence": ["es_reassure", "none"],
  // Mutant
  "Theriomorphosis": ["mu_therio", "mu_therio"], "Genoclepsis": ["mu_geno", "none"], "Ecdysis": ["mu_ecdysis", "none"], "Biophagy": ["mu_biophagy", "none"],
  // Pilot
  "Compression Tech": ["pi_summon", "pi_summon"], "Personal Vehicle": ["pi_board", "pi_board"], "Heart in the Engine": ["pi_heart", "none"],
  "Flexible Configuration": ["pi_config", "none"], "Overload Burst": ["pi_overload", "none"], "Steel Witch": ["pi_witch", "none"], "Dynamic Synchronization": ["pi_sync", "none"],
};

// ═══════════════════════ HOOKS: the chained takes (the routing contract) ═══════════════════════
// skill → list of { chain: the chain row the step goes into, step: the new play_animation row's label,
//                   take: "<move>[:<el|opt>]", target: its target_ref, after: the step it follows (null = first) }
// TODO rows (chain: null) are skipped; the logic builder fills the chain label (+ target) and reruns the migration.
const HOOKS = {
  // the offer (therm_offer) is a menu: each element is its own chain, paid first
  "Thermokinesis": [
    { chain: "therm_fire", step: "therm_anim_fire", take: "es_thermo:fire", target: "action_targets", after: "therm_pay" },
    { chain: "therm_ice", step: "therm_anim_ice", take: "es_thermo:ice", target: "action_targets", after: "therm_pay" },
  ],
  // TODO(Esper builder): the three kinesis rebuilt on the therm_offer pattern; fill each element chain + its pay step
  "Atmokinesis": [{ chain: null, step: "atmo_anim_air", take: "es_atmo:air", target: "action_targets", after: null },
                  { chain: null, step: "atmo_anim_bolt", take: "es_atmo:bolt", target: "action_targets", after: null }],
  "Gravitokinesis": [{ chain: null, step: "grav_anim_earth", take: "es_gravito:earth", target: "action_targets", after: null },
                     { chain: null, step: "grav_anim_phys", take: "es_gravito:physical", target: "action_targets", after: null }],
  "Photokinesis": [{ chain: null, step: "photo_anim_dark", take: "es_photo:dark", target: "action_targets", after: null },
                   { chain: null, step: "photo_anim_light", take: "es_photo:light", target: "action_targets", after: null }],
  "Psychic Backlash": [{ chain: null, step: "pb_anim", take: "es_backlash", target: "trigger_subject", after: null }],     // TODO(Esper)
  "Psychic Shield": [{ chain: null, step: "ps_anim", take: "es_shield", target: "self", after: null }],                      // TODO(Esper)
  "Reassuring Presence": [{ chain: null, step: "rp_anim", take: "es_reassure", target: "trigger_subject", after: null }],   // TODO(Esper)
  "Genoclepsis": [{ chain: null, step: "geno_anim", take: "mu_geno", target: "trigger_subject", after: null }],             // TODO(Mutant)
  "Ecdysis": [{ chain: null, step: "ecd_anim", take: "mu_ecdysis", target: "self", after: null }],                         // TODO(Mutant): el from the hit
  "Biophagy": [{ chain: null, step: "bio_anim", take: "mu_biophagy", target: "trigger_subject", after: null }],            // TODO(Mutant)
  "Heart in the Engine": [{ chain: null, step: "hite_anim", take: "pi_heart", target: "self", after: null }],              // TODO(Pilot): opt per branch
  "Flexible Configuration": [{ chain: null, step: "fc_anim", take: "pi_config", target: "self", after: null }],           // TODO(Pilot)
  "Overload Burst": [{ chain: null, step: "ob_anim", take: "pi_overload", target: "action_targets", after: null }],        // TODO(Pilot)
  "Steel Witch": [{ chain: null, step: "sw_anim", take: "pi_witch", target: "self", after: null }],                       // TODO(Pilot)
  "Dynamic Synchronization": [{ chain: null, step: "ds_anim", take: "pi_sync", target: "trigger_subject", after: null }], // TODO(Pilot)
};
// NOT wired here (need the logic side, see the report):
//  - mu_strike (therioform unarmed strike): the unarmed attack's takeover while a damaging form is manifested (plan.form)
//  - pi_counter / pi_atk_mg / pi_atk_cannon / pi_atk_blade: the vehicle module items (names from the Pilot builder)
//  - pi_board leave ("Personal Vehicle#pi_board:1"), pi_summon per frame: the vehicle flag must be set before the take

function copies(names) {
  const want = new Set(names), out = [];
  for (const i of game.items) if (want.has(i.name)) out.push(i);
  for (const a of game.actors) out.push(...a.items.filter((i) => want.has(i.name)));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => want.has(i.name)));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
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
    if (!h.chain) { notes.push(`${h.step}: TODO, no chain named yet`); continue; }
    const ch = rowBy(it, h.chain);
    if (!ch || String(ch[1].effect_kind ?? "") !== "chain") { notes.push(`${h.step}: no ${h.chain} chain`); continue; }
    rows.push({ effect_label: h.step, effect_kind: "play_animation", action_ref: `${it.name}#${h.take}`, target_ref: h.target });
    rows.push({ effect_label: h.chain, chain_steps: stepIn(steps(ch[1].chain_steps), h.step, h.after).join(", ") });
  }
  if (rows.length) upsertRows(it, rows, upd);
  return notes;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) {
    const upd = {}, p = it.system?.props ?? {}, [move, turn] = MOVES[it.name];
    if (plain(p.animation_script)) { out.push(`- ${where(it)}: has its own animation, left alone`); continue; }
    const notes = hookRows(it, upd);
    const solo = { family: "tfa", move, turn };
    if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
    const n = Object.keys(upd).length;
    if (notes.length) out.push(`- ${where(it)}: ${notes.join("; ")}`);
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
