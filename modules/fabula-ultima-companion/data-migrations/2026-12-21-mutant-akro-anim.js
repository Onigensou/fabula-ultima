/**
 * Migration: 2026-12-21-mutant-akro-anim  (Mutant: the Akromorphosis arm morph)
 * ---------------------------------------------------------------------------
 * User 2026-12-21 (Mutant UX demo): "on reaction use it should have a visual effects animation to reflect the weapon
 * category change". Approved on plan page 7fc82b03 anims-mutant.html r7 (review rmxxc1gz9): take mu_akro, one pixelfx
 * clip per Category (pxfx_mu_akro_<cat>, fu/mu-armmorph).
 *  - flags.animSolo { family: "tfa", move: "mu_akro", turn: "none" } on every Akromorphosis copy (world items, class
 *    sheets, actors, unlinked tokens), so scripts/tfa/tfa-anim.js routes its play_animation rows.
 *  - in each Category chain (ak_<cat>: ak_drop, ak_<cat>_on[, ak_guard]) a play_animation step ak_anim_<cat>
 *    ("Akromorphosis#mu_akro:<cat>", target self) right after the new Category AE goes on.
 * Animation only, no rule change. A copy with an animation script of its own is left alone. Updates only, idempotent.
 */
export const key = "2026-12-21-mutant-akro-anim";
export const description = "Mutant: Akromorphosis plays the arm-morph animation for the chosen weapon Category (play_animation step in each ak_<cat> chain).";

const M = "fabula-ultima-companion";
const NAME = "Akromorphosis";
const CATS = ["arcane", "bow", "dagger", "firearm", "flail", "heavy", "spear", "sword", "thrown"];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copies() {
  const out = [...game.items].filter((i) => i.name === NAME);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === NAME));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();
const rowsOf = (it) => { const t = it.system?.props?.effect_table ?? {}; return Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true).map((k) => [k, t[k]]); };
const steps = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies()) {
    if (plain(it.system?.props?.animation_script) || it.flags?.[M]?.animationScript) { out.push(`- ${where(it)}: has its own animation, left alone`); continue; }
    const upd = {}, live = rowsOf(it), t = it.system?.props?.effect_table ?? {};
    let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
    const missing = [];
    for (const cat of CATS) {
      const chain = live.find(([, r]) => String(r.effect_label ?? "").trim() === `ak_${cat}` && String(r.effect_kind ?? "") === "chain");
      if (!chain) { missing.push(`ak_${cat}`); continue; }
      const step = `ak_anim_${cat}`, row = { effect_label: step, effect_kind: "play_animation", action_ref: `${NAME}#mu_akro:${cat}`, target_ref: "self" };
      const have = live.find(([, r]) => String(r.effect_label ?? "").trim() === step);
      if (!have) upd[`system.props.effect_table.${next++}`] = { $deleted: false, ...row };
      else for (const [f, v] of Object.entries(row)) if (!same(have[1]?.[f], v)) upd[`system.props.effect_table.${have[0]}.${f}`] = v;
      // after the new Category AE (ak_<cat>_on), before Greater Akromorphosis' Guard
      const list = steps(chain[1].chain_steps).filter((x) => x !== step), at = list.indexOf(`ak_${cat}_on`);
      list.splice(at >= 0 ? at + 1 : list.length, 0, step);
      const joined = list.join(", ");
      if (joined !== String(chain[1].chain_steps ?? "")) upd[`system.props.effect_table.${chain[0]}.chain_steps`] = joined;
    }
    const solo = { family: "tfa", move: "mu_akro", turn: "none" };
    if (!same(it.flags?.[M]?.animSolo, solo)) upd[`flags.${M}.animSolo`] = solo;
    if (missing.length) out.push(`- ${where(it)}: no chain ${missing.join(", ")}`);
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
