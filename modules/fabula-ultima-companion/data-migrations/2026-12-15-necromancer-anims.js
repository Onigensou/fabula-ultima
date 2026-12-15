/**
 * Migration: 2026-12-15-necromancer-anims  (Necromancer animations)
 * ---------------------------------------------------------------------------
 * Approved mockup: plan page 748dce6d anims.html r3, all 6 takes approved 2026-12-15. Animation only, no rule change.
 *  1. flags.animSolo { family: "necro", move, turn: "none" } (scripts/necro/necro-anim.js routes it) on the skills in
 *     MOVES: world items, class sheets, actors, unlinked tokens, by name. Every take plays from a row (HOOKS) or, for
 *     Pulse of the Maggots, from the Grave Points cue (scripts/necro/necro-pulse-cue.js).
 *  2. HOOKS: play_animation steps stepped into the skills' chains. A chain is found by its label, or else by the step it
 *     must sit next to (so a reworded Bell Tolls / Fear chain still gets its take).
 *  3. Beyond the Realms of Death:
 *     - the death save (nc_save) sits in the "Beyond the Realms of Death" AE's own effect_table (bortd_death), on the
 *       item's template AE and on every actor's live copy of that AE
 *     - the Grave Point gain (nc_gain): new chain bortd_gain_go = bortd_gain_anim, bortd_gain; the reaction rows that
 *       pointed at bortd_gain point at it
 *  4. Rondo of Nightmare: the wave (nc_rondo) plays once the expanded spell is done: a creature_completes_action row
 *     (rondo_wave) on a one-creature offensive spell that ended with more than one target.
 * A copy with an animation script of its own is left alone. Updates only, idempotent.
 */
export const key = "2026-12-15-necromancer-anims";
export const description = "Necromancer animations (module-borne moves on the Necromancer skills; play_animation steps in Birth of the Cruel, Beyond the Realms of Death, Fear Is the Key, For Whom the Bell Tolls, Rondo of Nightmare).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const BEYOND = "Beyond the Realms of Death";
// skill name → move (turn is always "none": the takes play from rows / the Pulse cue)
const MOVES = {
  "Birth of the Cruel": "nc_raise", [BEYOND]: "nc_save", "Fear Is the Key": "nc_gain",
  "Rondo of Nightmare": "nc_rondo", "For Whom the Bell Tolls": "nc_bell", "Pulse of the Maggots": "nc_pulse",
};

// ═══════════════════════ HOOKS: the chained takes ═══════════════════════
// skill → [{ chain, step, take, target, after?, before? }]  (neither = first; `anchor` finds the chain when the label moved)
const HOOKS = {
  // the raise on the fallen creature, before the clone stands up
  "Birth of the Cruel": [{ chain: "botc_chain", step: "botc_anim", take: "nc_raise", target: "trigger_subject" }],
  // the Grave Point wisp from the Shaken / Weak creature the action hit, before the gain
  "Fear Is the Key": [{ chain: "fk_do", step: "fk_anim", take: "nc_gain:fear", target: "hit_action_targets", before: "fk_gp" }],
  // the toll on the target, after the Grave Point is paid; opt 0 = extra damage, 1 = Shaken
  "For Whom the Bell Tolls": [
    { chain: "fwtbt_dmg_opt", step: "fwtbt_anim_dmg", take: "nc_bell:0", target: "trigger_subject", before: "fwtbt_dmg" },
    { chain: "fwtbt_shaken_opt", step: "fwtbt_anim_shaken", take: "nc_bell:1", target: "trigger_subject", before: "fwtbt_shaken" },
  ],
};

function copies(names) {
  const want = new Set(names), out = [];
  for (const i of game.items) if (want.has(i.name)) out.push(i);
  for (const a of game.actors) out.push(...a.items.filter((i) => want.has(i.name)));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => want.has(i.name)));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();
const liveRows = (t) => Object.keys(t ?? {}).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]);
const steps = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const isChain = (r) => String(r?.effect_kind ?? "") === "chain";
const label = (r) => String(r?.effect_label ?? "").trim();

// upsert rows (matched by `match(row)` → existing row) into the table at `path`; writes into upd
function upsert(table, path, rows, upd, match = (row) => ([, r]) => label(r) === row.effect_label) {
  const live = liveRows(table);
  let next = Math.max(-1, ...Object.keys(table ?? {}).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const hit = live.find(match(row));
    if (!hit) { upd[`${path}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(hit[1]?.[f], v)) upd[`${path}.${hit[0]}.${f}`] = v;
  }
}
function stepIn(list, add, { after, before } = {}) {
  const s = list.filter((x) => x !== add);
  let at = 0;
  if (before && s.includes(before)) at = s.indexOf(before);
  else if (after && s.includes(after)) at = s.indexOf(after) + 1;
  s.splice(at, 0, add);
  return s;
}
// the chain row for a hook: by label, else the one chain that holds the anchor step
function chainFor(table, h) {
  const rows = liveRows(table).filter(([, r]) => isChain(r));
  const anchor = h.before ?? h.after;
  return rows.find(([, r]) => label(r) === h.chain) ?? (anchor ? rows.find(([, r]) => steps(r.chain_steps).includes(anchor)) : null) ?? null;
}

// effect_table HOOKS of one copy (writes into upd); returns notes
function hookRows(it, table, path, upd) {
  const notes = [], rows = [];
  for (const h of HOOKS[it.name] ?? []) {
    const ch = chainFor(table, h);
    if (!ch) { notes.push(`${h.step}: no ${h.chain} chain`); continue; }
    rows.push({ effect_label: h.step, effect_kind: "play_animation", action_ref: `${it.name}#${h.take}`, target_ref: h.target });
    rows.push({ effect_label: label(ch[1]), chain_steps: stepIn(steps(ch[1].chain_steps), h.step, h).join(", ") });
  }
  if (rows.length) upsert(table, path, rows, upd);
  return notes;
}

// Beyond: the gain wisp (item rows) — bortd_gain_go chain + reaction rows repointed
function beyondGain(it, upd) {
  const et = it.system?.props?.effect_table ?? {};
  if (!liveRows(et).some(([, r]) => label(r) === "bortd_gain")) return ["no bortd_gain row"];
  upsert(et, "system.props.effect_table", [
    { effect_label: "bortd_gain_anim", effect_kind: "play_animation", action_ref: `${BEYOND}#nc_gain`, target_ref: "trigger_subject" },
    { effect_label: "bortd_gain_go", effect_kind: "chain", chain_steps: "bortd_gain_anim, bortd_gain" },
  ], upd);
  const rct = it.system?.props?.reaction_config_table ?? {};
  for (const [k, r] of liveRows(rct)) if (String(r.reaction_effect_ref ?? "").trim() === "bortd_gain") upd[`system.props.reaction_config_table.${k}.reaction_effect_ref`] = "bortd_gain_go";
  return [];
}
// Beyond: the death save in an AE's reactionConfig.effect_table (template AE on the item, or an actor's live copy)
async function beyondSave(eff, out) {
  const rc = eff.flags?.[M]?.reactionConfig;
  const et = rc?.effect_table;
  if (!et) return;
  const ch = liveRows(et).find(([, r]) => isChain(r) && label(r) === "bortd_death");
  const name = `${eff.parent?.parent ? `${eff.parent.parent.name} / ` : ""}${eff.parent?.name ?? "?"} / AE ${eff.name} (${eff.id})`;
  if (!ch) { out.push(`- ${name}: no bortd_death chain`); return; }
  const upd = {};
  upsert(et, `flags.${M}.reactionConfig.effect_table`, [
    { effect_label: "bortd_anim", effect_kind: "play_animation", action_ref: `${BEYOND}#nc_save`, target_ref: "self" },
    { effect_label: "bortd_death", chain_steps: stepIn(steps(ch[1].chain_steps), "bortd_anim", { after: "bortd_cap" }).join(", ") },
  ], upd);
  const n = Object.keys(upd).length;
  if (!n) return;
  try { await eff.update(upd); out.push(`~ ${name}: ${n} change(s)`); }
  catch (e) { out.push(`! ${name}: ${e.message}`); }
}
// Rondo: the wave after the expanded spell
function rondoWave(it, upd) {
  const et = it.system?.props?.effect_table ?? {};
  if (!liveRows(et).some(([, r]) => label(r) === "rondo_do")) return ["no rondo_do chain (not the class skill's rows)"];
  upsert(et, "system.props.effect_table", [
    { effect_label: "rondo_wave_anim", effect_kind: "play_animation", action_ref: "Rondo of Nightmare#nc_rondo", target_ref: "hit_action_targets" },
    { effect_label: "rondo_wave", effect_kind: "chain", chain_steps: "rondo_wave_anim" },
  ], upd);
  const rct = it.system?.props?.reaction_config_table ?? {};
  upsert(rct, "system.props.reaction_config_table", [{
    reaction_trigger: "creature_completes_action", reaction_source: "self", reaction_passive_mode: "force", reaction_passive_target: "self",
    condition_formula: "ACTION_IS_OFFENSIVE_SPELL == 1 && ACTION_TARGET_TEXT_IS_ONE == 1 && ACTION_TARGET_COUNT > 1",
    reaction_effect_ref: "rondo_wave",
  }], upd, () => ([, r]) => String(r.reaction_effect_ref ?? "").trim() === "rondo_wave");
  return [];
}

async function flagOne(it, out) {
  if (plain(it.system?.props?.animation_script) || it.flags?.[M]?.animationScript) { out.push(`- ${where(it)}: has its own animation, left alone`); return; }
  const upd = {};
  const notes = hookRows(it, it.system?.props?.effect_table ?? {}, "system.props.effect_table", upd);
  if (it.name === BEYOND) notes.push(...beyondGain(it, upd));
  if (it.name === "Rondo of Nightmare") notes.push(...rondoWave(it, upd));
  const solo = { family: "necro", move: MOVES[it.name], turn: "none" };
  if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
  if (notes.length) out.push(`- ${where(it)}: ${notes.join("; ")}`);
  const n = Object.keys(upd).length;
  if (n) {
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  if (it.name === BEYOND) for (const eff of it.effects ?? []) if (eff.name === BEYOND) await beyondSave(eff, out);
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) await flagOne(it, out);
  // the live copies of the death-save AE on actors (seeded at conflict start)
  const actors = [...game.actors];
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) actors.push(t.actor);
  for (const a of actors) for (const eff of a.effects ?? []) if (eff.name === BEYOND) await beyondSave(eff, out);
  for (const l of out) log(l);
  return out;
}
