/**
 * Migration: 2026-12-15-cc-anims  (core rulebook classes: Elementalist · Entropist · Spiritist · Arcanist · Darkblade)
 * ---------------------------------------------------------------------------
 * Approved mockups: artifact a0b90cbf "Core classes · animations" (class-design/core-classes/anim), review r1 rmxoe1ry6
 * 2026-12-15 (25 takes), plus Soaring Strike (r3 rmxoikj88), Mercy (r2) and Umbra, approved by the user 2026-12-15. Animation only, no rule change.
 *  1. flags.animSolo { family: "cc", move, turn } (scripts/core-classes/cc-anim.js routes it) on the skills in MOVES.
 *     turn = the take the action's own ANIMATION plays; "none" = the take plays from a row (ROWS).
 *  2. ROWS (the takes that need what RESOLVE decides):
 *     - Shadow Strike: its free attack plays the take (free_anim_ref on ss_freeattack / ss_freeattack_p)
 *     - Soaring Strike: its free attack plays the take (free_anim_ref on sst_free)
 *     - Dark Weapon: cast on her own weapon, the free attack plays imbue + strike (free_anim_ref on dw_free)
 *     - Gamble: the kept die's branch plays the take with that roll (g_k1 / g_k23 / g_k46 wrap g_b1 / g_b23 / g_b46 with
 *       their own condition; g_b78 / g_b9 get the step after their targeting, g_b9 after the element roll)
 *     - Stolen Time: each option plays the take on its pick, after the MP is paid
 * Copies: the world items, the class sheets and the player characters (player-owned actors: Classes/ sheets and PCs; every actor here is of
 * type character, monsters too, so the owner decides); NPC / monster copies (Pyro Gorger, Roselie, Geist (Overworld)…)
 * keep their own look. A copy with an animation script of its own (Geist's Shadow Strike, Hina's Bind and Summon
 * (variant) is another name) is left alone. Updates only, idempotent.
 */
export const key = "2026-12-15-cc-anims";
export const description = "Core-class animations (Elementalist, Entropist, Spiritist, Arcanist Bind and Summon, Darkblade Shadow Strike): module-borne moves on the skills; Gamble / Stolen Time / Shadow Strike / Soaring Strike / Dark Weapon play theirs from their rows.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// skill name → [move, turn]
const MOVES = {
  "Bind and Summon": ["ar_bind", "ar_bind"], "Shadow Strike": ["dk_shadow", "none"],
  "Flare": ["el_flare", "el_flare"], "Ignis": ["el_ignis", "el_ignis"], "Rift": ["el_rift", "el_rift"], "Thunderbolt": ["el_thunder", "el_thunder"],
  "Terra": ["el_terra", "el_terra"], "Ventus": ["el_ventus", "el_ventus"], "Vortex": ["el_vortex", "el_vortex"], "Wind Wall": ["el_windwall", "el_windwall"], "Soaring Strike": ["el_soar", "none"],
  "Drain Vigor": ["en_drain", "en_drain"], "Anomaly": ["en_anomaly", "en_anomaly"], "Mirror": ["en_mirror", "en_mirror"], "Dark Weapon": ["en_darkweapon", "en_darkweapon"],
  "Gamble": ["en_gamble", "none"], "Stolen Time": ["en_stolen", "none"], "Umbra": ["en_umbra", "en_umbra"],
  "Aura": ["sp_aura", "sp_aura"], "Barrier": ["sp_barrier", "sp_barrier"], "Reinforce": ["sp_reinforce", "sp_reinforce"], "Awaken": ["sp_awaken", "sp_awaken"],
  "Soul Weapon": ["sp_soulweapon", "sp_soulweapon"], "Lux": ["sp_lux", "sp_lux"], "Torpor": ["sp_torpor", "sp_torpor"], "Hallucination": ["sp_hallucination", "sp_hallucination"],
  "Enrage": ["sp_enrage", "sp_enrage"], "Mercy": ["sp_mercy", "sp_mercy"],
};

const rowsOf = (it) => { const t = it.system?.props?.effect_table ?? {}; return Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]); };
const rowBy = (it, label) => rowsOf(it).find(([, r]) => String(r.effect_label ?? "").trim() === label) ?? null;
const steps = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
function stepIn(list, add, after) { const s = list.filter((x) => x !== add); const at = after ? s.indexOf(after) : -1; s.splice(at >= 0 ? at + 1 : 0, 0, add); return s; }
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
const anim = (it, label, take, target) => ({ effect_label: label, effect_kind: "play_animation", action_ref: `${it.name}#${take}`, target_ref: target });

// the rows of one copy; returns the notes (a missing row = the copy is not the class skill's rows: no rows added)
function hookRows(it, upd) {
  const rows = [], notes = [];
  const need = (labels) => { const miss = labels.filter((l) => !rowBy(it, l)); if (miss.length) notes.push(`no ${miss.join(", ")}: rows left alone`); return !miss.length; };
  if (it.name === "Shadow Strike" && need(["ss_freeattack"])) {
    for (const l of ["ss_freeattack", "ss_freeattack_p"]) if (rowBy(it, l)) rows.push({ effect_label: l, free_anim_ref: "self#dk_shadow" });
  }
  if (it.name === "Soaring Strike" && need(["sst_free"])) rows.push({ effect_label: "sst_free", free_anim_ref: "self#el_soar" });
  if (it.name === "Dark Weapon" && need(["dw_free"])) rows.push({ effect_label: "dw_free", free_anim_ref: "self#en_darkweapon:atk" });
  if (it.name === "Gamble" && need(["g_menu", "g_b1", "g_b23", "g_b46", "g_b78", "g_b78_pick", "g_b9", "g_b9_el"])) {
    // 1 / 2-3 / 4-6: a wrapper chain (the take, then the branch) with the branch's own condition, so the menu still offers
    // only the rolled results
    for (const [b, r, target] of [["g_b1", "r1", "self"], ["g_b23", "r2", "all_combatants"], ["g_b46", "r4", "all_combatants"]]) {
      const k = b.replace("g_b", "g_k"), a = b.replace("g_b", "g_a");
      rows.push(anim(it, a, `en_gamble:${r}`, target));
      rows.push({ effect_label: k, effect_kind: "chain", chain_steps: `${a}, ${b}`, condition_formula: String(rowBy(it, b)[1].condition_formula ?? "") });
    }
    rows.push(anim(it, "g_a78", "en_gamble:r7", "g_b78_pick"));
    rows.push({ effect_label: "g_b78", chain_steps: stepIn(steps(rowBy(it, "g_b78")[1].chain_steps), "g_a78", "g_b78_pick").join(", ") });
    rows.push(anim(it, "g_a9", "en_gamble:r9:e{gelem}", "g_b9_pick"));
    rows.push({ effect_label: "g_b9", chain_steps: stepIn(steps(rowBy(it, "g_b9")[1].chain_steps), "g_a9", "g_b9_el").join(", ") });
    rows.push({ effect_label: "g_menu", menu_option_refs: steps(rowBy(it, "g_menu")[1].menu_option_refs).map((x) => ({ g_b1: "g_k1", g_b23: "g_k23", g_b46: "g_k46" })[x] ?? x).join(", ") });
  }
  if (it.name === "Stolen Time" && need(["st_slow", "st_unslow", "st_equip", "st_turn"])) {
    for (const [ch, opt, pay] of [["st_slow", "slow", "st_pay1"], ["st_unslow", "unslow", "st_pay2"], ["st_equip", "equip", "st_pay3"], ["st_turn", "next", "st_pay4"]]) {
      const a = `st_a_${opt}`, pick = `${ch}_pick`;
      rows.push(anim(it, a, `en_stolen:${opt}`, pick));
      rows.push({ effect_label: ch, chain_steps: stepIn(steps(rowBy(it, ch)[1].chain_steps), a, rowBy(it, pay) ? pay : pick).join(", ") });
    }
  }
  if (rows.length) upsertRows(it, rows, upd);
  return notes;
}

function copies(names) {
  const want = new Set(names), out = [];
  for (const i of game.items) if (want.has(i.name)) out.push(i);
  for (const a of game.actors) if (a.type === "character" && a.hasPlayerOwner) out.push(...a.items.filter((i) => want.has(i.name)));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) {
    const [move, turn] = MOVES[it.name];
    if (plain(it.system?.props?.animation_script) || it.flags?.[M]?.animationScript) { out.push(`- ${where(it)}: has its own animation, left alone`); continue; }
    const upd = {};
    const notes = hookRows(it, upd);
    const solo = { family: "cc", move, turn };
    if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
    if (notes.length) out.push(`- ${where(it)}: ${notes.join("; ")}`);
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
