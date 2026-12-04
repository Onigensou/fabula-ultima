/**
 * Migration: 2026-12-01-fey-wanderer-tuning  (follow-up to 2026-11-30-fey-wanderer-update, user 2026-12-01)
 * ---------------------------------------------------------------------------
 *   Fairy      HP 【40 + ½ level】 → 【20 + ½ level】 (keeps the 50% from multi-target attacks, which does the work).
 *   Fey Light  the automatic pick skips allies that healing hurts (Undead / Zombie). Players may still
 *              aim their own heals at them; every AI-chosen action already skips them (target-survey).
 *
 * Every copy: world items and each actor's items. Pure transform, shared with the save-slot patch. Idempotent.
 */

export const key = "2026-12-01-fey-wanderer-tuning";
export const description = "Fey Wanderer tuning: Fairy HP 20 + half level, Fey Light never picks an ally that healing hurts.";

const HP = "20 + floor(CHAR_LEVEL / 2)";
const TEXT = ["【40 + ½ your level】", "【20 + ½ your level】"];

// Flat { path: value } for one item's props.
export function itemPatch(item) {
  const p = item?.system?.props ?? {};
  const out = {};
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (typeof v === "string") { if (v.includes("Fairy") && v.includes(TEXT[0])) out[`${path}.${k}`] = v.split(TEXT[0]).join(TEXT[1]); }
      else if (v && typeof v === "object") walk(v, `${path}.${k}`);
    }
  };
  walk(p, "system.props");
  for (const [k, r] of Object.entries(p.effect_table ?? {})) {
    if (!r || r.$deleted) continue;
    const E = `system.props.effect_table.${k}`;
    const want = JSON.stringify({ max_hp: HP, current_hp: HP });
    if (r.effect_label === "gr_call" && r.summon_overrides !== want) out[`${E}.summon_overrides`] = want;
    if (r.effect_label === "fl_pick") {
      if (r.target_filter !== "HEAL_REVERSED == 0") out[`${E}.target_filter`] = "HEAL_REVERSED == 0";
      if (r.allow_empty !== true) out[`${E}.allow_empty`] = true;
    }
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  let items = 0;
  for (const it of [...game.items, ...[...game.actors].flatMap((a) => [...a.items])]) {
    const src = it.toObject();
    if (!/FeyWnd|Fairy|Fey Light|Glimmerwing/.test(JSON.stringify(src))) continue;
    const up = itemPatch(src);
    if (Object.keys(up).length) { await it.update(up); items++; }
  }
  log(`Fey Wanderer tuning: ${items} item(s)`);
  return { applied: true, summary: `${items} item(s)` };
}
