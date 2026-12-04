/**
 * Migration: 2026-12-05-deva-enlightenment-gauge  (user, 2026-12-05 manual playtest bug)
 * ---------------------------------------------------------------------------
 * Enlightenment swaps Deva's form mid Offense round (rounds 4, 8, 12), but the round-start Overdrive gauge kept
 * the old finisher: she fired Fists of Fury in Focus form. Enlightenment's chain now restarts the gauge for the
 * form it swapped to (en_od_focus / en_od_fury), copied from Celestial Discipline's o_od_focus / o_od_fury rows
 * (same gauge id "overdrive", so it replaces the running one; gauge.js keeps the fill on a same-round restart).
 * Every copy (world actor, unlinked tokens). Idempotent.
 */
export const key = "2026-12-05-deva-enlightenment-gauge";
export const description = "Deva: Enlightenment's form swap also swaps the Overdrive gauge to the new form's finisher.";

const DEVA = "amxILxU7mqQ0jKhZ";
const PAIRS = [["en_od_focus", "o_od_focus", "AE_COUNT_SWAP_TO_MAGIC > 0"], ["en_od_fury", "o_od_fury", "AE_COUNT_SWAP_TO_STRIKE > 0"]];

function actorsNamed(re, id) {
  const out = []; for (const a of game.actors) if (a.id === id || re.test(a.name ?? "")) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && re.test(t.actor.name ?? "")) out.push(t.actor);
  return out;
}
const nextKey = (tbl) => Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0);
const byLabel = (tbl, label) => Object.entries(tbl ?? {}).find(([, r]) => r && r.$deleted !== true && r.effect_label === label);
const tag = (a) => `${a.name}${a.isToken ? " (token)" : ""}`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of actorsNamed(/^deva$/i, DEVA)) {
    const disc = a.items.find((i) => i.name === "Celestial Discipline");
    const enl = a.items.find((i) => i.name === "Enlightenment");
    if (!disc || !enl) { out.push(`= ${tag(a)}: missing ${disc ? "Enlightenment" : "Celestial Discipline"}`); continue; }
    const D = disc.system?.props?.effect_table ?? {}, P = enl.system?.props ?? {}, upd = {};
    let k = nextKey(P.effect_table);
    for (const [label, src, cond] of PAIRS) {
      if (byLabel(P.effect_table, label)) continue;
      const s = byLabel(D, src);
      if (!s) { out.push(`= ${tag(a)}: Celestial Discipline has no ${src} — ${label} not added`); continue; }
      const row = foundry.utils.deepClone(s[1]);
      row.effect_label = label; row.condition_formula = cond; row.on_condition_fail = "skip"; row.$deleted = false;
      upd[`system.props.effect_table.${k++}`] = row;
    }
    const ch = byLabel(P.effect_table, "en_chain");
    if (ch) {
      const steps = String(ch[1].chain_steps ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const want = ["en_od_focus", "en_od_fury"].filter((x) => !steps.includes(x));
      if (want.length) {
        const at = steps.indexOf("en_done");
        steps.splice(at < 0 ? steps.length : at, 0, ...want);
        upd[`system.props.effect_table.${ch[0]}.chain_steps`] = steps.join(",");
      }
    } else out.push(`= ${tag(a)} / Enlightenment: no en_chain — steps not linked`);
    const n = Object.keys(upd).length;
    if (n) { await enl.update(upd); out.push(`~ ${tag(a)} / Enlightenment: ${n} field(s)`); }
  }
  for (const l of out) log(l);
  return out;
}
