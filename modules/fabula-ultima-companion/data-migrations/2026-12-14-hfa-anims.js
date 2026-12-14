/**
 * Migration: 2026-12-14-hfa-anims  (High Fantasy Atlas: Commander · Dancer · Chanter action animations)
 * ---------------------------------------------------------------------------
 * Approved mockup https://claude.ai/artifact/1dWGE3TV1qxq1CRroXEcSf (anims.html v1-v4, all 25 moves approved 2026-12-14;
 * the user: "approved on everything, proceed with the build"). Animation only, no rule change.
 *  1. The moves are module-borne (scripts/hfa/hfa-anims.js): flags.animSolo { family: "hfa", move, turn } on Bishop's Edict,
 *     King's Castle, Charging Cavalry, Queen's Gambit, Tabula Rasa, Showstopper, Magichant and the nine new dances
 *     (Banshee, Hydra, Kraken, Maenad, Nightmare, Peacock, Phoenix, Satyr, Yeti). The eight dances the game already
 *     animates keep their own scripts.
 *  2. Bishop's Edict and King's Castle ask their branch BEFORE the card (pre_activate_effect_ref = the menu, the pattern the
 *     dances use): the animation shows Tithe / Zeal, Siege / Supply. RESOLVE replays the pick, no second prompt.
 *  3. play_animation steps for the parts that play later:
 *     Queen's Gambit  qg_heal_anim "Queen's Gambit#gambit_heal" on qg_pick, before the heal;
 *                     the command option becomes qg_cmd = chain [qg_cmd_anim "Queen's Gambit#gambit_cmd", qg_skill]
 *                     (its menu text, condition and dimming copied from qg_skill)
 *     Tabula Rasa     tr_anim "Tabula Rasa#tabula" on tr_foes, before the HP loss
 *     Showstopper     ss_open_anim "Showstopper#show_open" before the first dance; the turn-end reaction runs
 *                     ss_close = chain [ss_close_anim "Showstopper#show_close", ss_end] (the curtain)
 * Copies: the world items, the class sheets, every actor and unlinked token, by name. A copy with an animation script of its own
 * is left alone. Updates only, idempotent.
 */
export const key = "2026-12-14-hfa-anims";
export const description = "Commander / Dancer / Chanter action animations (module-borne moves; Edict and Castle ask their branch before the card; Gambit / Tabula Rasa / Showstopper play_animation steps).";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const MOVES = {
  "Bishop's Edict": ["bishop", "bishop"], "King's Castle": ["castle", "castle"], "Charging Cavalry": ["cavalry", "cavalry"],
  "Queen's Gambit": ["gambit", "gambit"], "Tabula Rasa": ["tabula", "none"], "Showstopper": ["show", "none"], "Magichant": ["verse", "verse"],
  "Banshee Dance": ["banshee", "banshee"], "Hydra Dance": ["hydra", "hydra"], "Kraken Dance": ["kraken", "kraken"], "Maenad Dance": ["maenad", "maenad"],
  "Nightmare Dance": ["nightmare", "nightmare"], "Peacock Dance": ["peacock", "peacock"], "Phoenix Dance": ["phoenix", "phoenix"],
  "Satyr Dance": ["satyr", "satyr"], "Yeti Dance": ["yeti", "yeti"],
};
const PRE = { "Bishop's Edict": "edict_menu", "King's Castle": "castle_menu" };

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
// put `add` into a chain right after `after` (or first), once
function stepIn(list, add, after) { const s = list.filter((x) => x !== add); const at = after ? s.indexOf(after) : -1; s.splice(at >= 0 ? at + 1 : 0, 0, add); return s; }

function gambitRows(it, upd) {
  const heal = rowBy(it, "qg_heal"), menu = rowBy(it, "qg_menu"), skill = rowBy(it, "qg_skill");
  if (!heal || !menu || !skill) return false;
  const rows = [
    { effect_label: "qg_heal_anim", effect_kind: "play_animation", action_ref: "Queen's Gambit#gambit_heal", target_ref: "qg_pick" },
    { effect_label: "qg_heal", chain_steps: stepIn(steps(heal[1].chain_steps), "qg_heal_anim", "qg_pick").join(", ") },
    { effect_label: "qg_cmd_anim", effect_kind: "play_animation", action_ref: "Queen's Gambit#gambit_cmd", target_ref: "self" },
  ];
  // the command option: a chain (glint, then the free command) carrying qg_skill's menu text, condition and dimming
  const s = skill[1], cmd = { effect_label: "qg_cmd", effect_kind: "chain", chain_steps: "qg_cmd_anim, qg_skill" };
  for (const f of ["menu_label", "menu_description", "condition_formula", "disable_ui_type", "disabled_reason"]) if (s[f] != null && s[f] !== "") cmd[f] = s[f];
  rows.push(cmd);
  rows.push({ effect_label: "qg_menu", menu_option_refs: steps(menu[1].menu_option_refs).map((x) => (x === "qg_skill" ? "qg_cmd" : x)).join(", ") });
  upsertRows(it, rows, upd);
  return true;
}
function tabulaRows(it, upd) {
  const go = rowBy(it, "tr_do");
  if (!go || !rowBy(it, "tr_loss")) return false;
  upsertRows(it, [
    { effect_label: "tr_anim", effect_kind: "play_animation", action_ref: "Tabula Rasa#tabula", target_ref: "tr_foes" },
    { effect_label: "tr_do", chain_steps: stepIn(steps(go[1].chain_steps), "tr_anim", "tr_foes").join(", ") },
  ], upd);
  return true;
}
function showRows(it, upd) {
  const go = rowBy(it, "ss_go");
  if (!go || !rowBy(it, "ss_end")) return false;
  upsertRows(it, [
    { effect_label: "ss_open_anim", effect_kind: "play_animation", action_ref: "Showstopper#show_open", target_ref: "self" },
    { effect_label: "ss_go", chain_steps: stepIn(steps(go[1].chain_steps), "ss_open_anim", "ss_arm").join(", ") },
    { effect_label: "ss_close_anim", effect_kind: "play_animation", action_ref: "Showstopper#show_close", target_ref: "self" },
    { effect_label: "ss_close", effect_kind: "chain", chain_steps: "ss_close_anim, ss_end" },
  ], upd);
  // the turn-end reaction runs the curtain, then clears the Spotlight
  for (const [k, r] of rowsOf(it, "reaction_config_table"))
    if (String(r.reaction_effect_ref ?? "").trim() === "ss_end" && String(r.reaction_trigger ?? "") === "turn_end") upd[`system.props.reaction_config_table.${k}.reaction_effect_ref`] = "ss_close";
  return true;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) {
    const upd = {}, p = it.system?.props ?? {}, [move, turn] = MOVES[it.name];
    if (plain(p.animation_script)) { out.push(`- ${where(it)}: has its own animation, left alone`); continue; }
    if (move === "gambit" && !gambitRows(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    if (move === "tabula" && !tabulaRows(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    if (move === "show" && !showRows(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    if (PRE[it.name]) {
      if (!rowBy(it, PRE[it.name])) { out.push(`- ${where(it)}: no ${PRE[it.name]} row, left alone`); continue; }
      if (p.pre_activate_effect_ref !== PRE[it.name]) upd["system.props.pre_activate_effect_ref"] = PRE[it.name];
    }
    const solo = { family: "hfa", move, turn };
    if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
