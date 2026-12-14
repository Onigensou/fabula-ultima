/**
 * Migration: 2026-12-14-ilt-anims  (Illusionist · Orator · Tinkerer action animations, class tracker "Anims owed")
 * ---------------------------------------------------------------------------
 * Approved mockup https://claude.ai/artifact/MUgQxhUohYXFopARvSvJvx (rounds r1-r2, all 17 moves approved 2026-12-14; the user:
 * "all approved, go ahead and implement, yes update the in-game phantasm too, but only the main illusionist class action,
 * never and none of the Keren action"). Animation only, no rule change.
 *  1. The moves are module-borne (scripts/ilt/ilt-anims.js): flags.animSolo { family: "ilt", move, turn } on
 *     Dread, Mockery, Numen, Mirage Blitz, Spectral Light, Vital / Essence Sacrifice, Phantasmal Recovery, Placebo Energy,
 *     Condemn, Encourage, Unexpected Ally and Gadgets (every branch: Alchemy, Magicannon, Magicsphere, Magitech Override).
 *     Gadgets' old vial toss (anim-studio "zarg-gadgets") is cleared: the Alchemy take builds on it and replaces it.
 *  2. play_animation steps for the parts that play later in the action:
 *     Condemn  cdm_anim "Condemn#condemn_won" on contest_lost_targets, between the Opposed Check and the MP loss
 *     Gadgets  inf_anim_<infusion> "Gadgets#inf_<infusion>" on hit_action_targets, right after inf_pay (each Infusion)
 *              mt_ov_anim "Gadgets#override_end" on mt_ov_pick, last in mt_override (reads whether the takeover held)
 *  3. The class phantasm (mirage) Multi Shatter and Illusory Shield lose their Break sound (the new phantasm moves have none):
 *     the one Break cue in each stored script becomes null (the anim-studio sources say the same now).
 * Copies: the world items, the class sheets and any other copy, NEVER Keren's (actor gdJZ1L1kv5mjTTMr, or a token of her).
 * A copy with an animation script of its own is left alone (Fafnir's Condemn, Keren's Crysta Numen), except Gadgets' generated
 * vial toss. Updates only, idempotent.
 */
export const key = "2026-12-14-ilt-anims";
export const description = "Illusionist / Orator / Tinkerer action animations (module-borne moves, play_animation steps), no Break on the class phantasm.";

const M = "fabula-ultima-companion";
const KEREN = "gdJZ1L1kv5mjTTMr";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const MOVES = {
  "Create Phantasm: Dread": "dread", "Create Phantasm: Mockery": "mockery", "Create Phantasm: Numen": "numen", "Mirage Blitz": "blitz",
  "Spectral Light": "spectral", "Vital Sacrifice": "vital", "Essence Sacrifice": "essence", "Phantasmal Recovery": "precover",
  "Placebo Energy": "placebo", "Condemn": "condemn", "Encourage": "encourage", "Unexpected Ally": "ally", "Gadgets": "gadgets",
};
const INF = { inf_cryo: "cryo", inf_pyro: "pyro", inf_volt: "volt", inf_cyclone: "cyclone", inf_exorcism: "exorcism", inf_seismic: "seismic", inf_shadow: "shadow", inf_venom: "venom", inf_vampire: "vampire" };

function copies(names) {
  const want = new Set(names), out = [];
  for (const i of game.items) if (want.has(i.name)) out.push(i);
  for (const a of game.actors) { if (a.id === KEREN) continue; out.push(...a.items.filter((i) => want.has(i.name))); }
  for (const s of game.scenes) for (const t of s.tokens) {
    if (t.actorLink || !t.actor || t.actorId === KEREN) continue;
    out.push(...t.actor.items.filter((i) => want.has(i.name)));
  }
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();
const rowsOf = (it) => { const t = it.system?.props?.effect_table ?? {}; return Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]); };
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
const rowBy = (it, label) => rowsOf(it).find(([, r]) => String(r.effect_label ?? "").trim() === label) ?? null;

// Condemn: the won ending between the Opposed Check and the MP loss
function condemnRows(it, upd) {
  const root = rowBy(it, "cdm_root");
  if (!root || !rowBy(it, "cdm_contest")) return false;
  const s = steps(root[1].chain_steps);
  const next = ["cdm_contest", "cdm_anim", ...s.filter((x) => x !== "cdm_contest" && x !== "cdm_anim")];
  upsertRows(it, [
    { effect_label: "cdm_anim", effect_kind: "play_animation", action_ref: "Condemn#condemn_won", target_ref: "contest_lost_targets" },
    { effect_label: "cdm_root", chain_steps: next.join(", ") },
  ], upd);
  return true;
}
// Gadgets: an animation step in each Infusion chain, the Override ending, and the old vial toss cleared
function gadgetsRows(it, upd) {
  if (!rowBy(it, "gadget_active_root")) return false;
  const rows = [];
  for (const [label, name] of Object.entries(INF)) {
    const ch = rowBy(it, label); if (!ch) continue;
    const anim = `inf_anim_${name}`, s = steps(ch[1].chain_steps).filter((x) => x !== anim);
    const at = s.indexOf("inf_pay"); s.splice(at >= 0 ? at + 1 : 0, 0, anim);
    rows.push({ effect_label: anim, effect_kind: "play_animation", action_ref: `Gadgets#inf_${name}`, target_ref: "hit_action_targets" });
    rows.push({ effect_label: label, chain_steps: s.join(",") });
  }
  const ov = rowBy(it, "mt_override");
  if (ov) {
    rows.push({ effect_label: "mt_ov_anim", effect_kind: "play_animation", action_ref: "Gadgets#override_end", target_ref: "mt_ov_pick" });
    rows.push({ effect_label: "mt_override", chain_steps: [...steps(ov[1].chain_steps).filter((x) => x !== "mt_ov_anim"), "mt_ov_anim"].join(", ") });
  }
  upsertRows(it, rows, upd);
  const p = it.system?.props ?? {};
  if (/oni\.dungeon\.party\.zarg-gadgets/.test(String(p.animation_script ?? ""))) { upd["system.props.animation_script"] = ""; upd["system.props.animation_preload_urls"] = ""; }
  return true;
}

// the class phantasm's Break: Multi Shatter's hitSfx, Illusory Shield's brk (+ its shot line made null-safe)
const BRK = {
  "Multi Shatter": { key: /oni\.dungeon\.party\.keren-multi-shatter-mirage/, cue: /(&quot;|")hitSfx\1:\{\1url\1:\1[^"&]*?Break\.ogg\1,\1v\1:[0-9.]+\}/, to: "$1hitSfx$1:null", line: null },
  "Illusory Shield": { key: /oni\.dungeon\.party\.keren-illusory-shield-mirage/, cue: /(&quot;|")brk\1:\{\1url\1:\1[^"&]*?Break\.ogg\1,\1v\1:[0-9.]+\}/, to: "$1brk$1:null",
    line: ["{ at: brk, url: cfg.s.brk.url, v: cfg.s.brk.v }", "...(cfg.s.brk ? [{ at: brk, url: cfg.s.brk.url, v: cfg.s.brk.v }] : [])"] },
};

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(Object.keys(MOVES))) {
    const upd = {}, p = it.system?.props ?? {}, move = MOVES[it.name];
    const own = plain(p.animation_script);
    if (own && !(move === "gadgets" && /zarg-gadgets/.test(String(p.animation_script)))) { out.push(`- ${where(it)}: has its own animation, left alone`); continue; }
    if (move === "condemn" && !condemnRows(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    if (move === "gadgets" && !gadgetsRows(it, upd)) { out.push(`- ${where(it)}: not the class skill's rows, left alone`); continue; }
    const solo = { family: "ilt", move, turn: move };
    if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const it of copies(Object.keys(BRK))) {
    const b = BRK[it.name], s = String(it.system?.props?.animation_script ?? "");
    if (!b.key.test(s)) continue;   // Keren's foxfire copies and any other script: not the class phantasm
    let next = s.replace(b.cue, b.to);
    if (b.line && next.includes(b.line[0]) && !next.includes(b.line[1])) next = next.replace(b.line[0], b.line[1]);
    if (next === s) continue;
    try { await it.update({ "system.props.animation_script": next }); out.push(`~ ${where(it)}: Break removed`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
