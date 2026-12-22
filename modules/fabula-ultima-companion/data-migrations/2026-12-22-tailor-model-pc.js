/**
 * Migration: 2026-12-22-tailor-model-pc  (Taking Measurement: Player Characters only)
 * ---------------------------------------------------------------------------
 * House rule 2026-12-22 (user, Tailor UX playtest: "approve to deviate from the book a bit here, make it allow only
 * targeting player ally"). The book says "choose an ally"; the kit (Bond rider, Our Bond's Inventory Points, Life
 * Thread splits) is built for another PC, and a summon Model would soak half of every hit. So the Model must be
 * another Player Character: no summons (Marionette included), companions, guests or objects.
 *  - target_eligibility "IS_PLAYER_CHARACTER == 1 && IS_SOURCE == 0" on every copy (the BD target picker).
 *  - Text: "choose an ally" -> "choose another Player Character"; implementation note to match.
 *  - The Tailor class sheet's class_skill row gets the same text.
 * Runtime twin: tailor-rules.js isModelPick (setModel refuses, the camp Model tab lists PCs only).
 * Updates only, idempotent.
 */
export const key = "2026-12-22-tailor-model-pc";
export const description = "Tailor: Taking Measurement can only pick another Player Character as the Model (no summons, companions, guests).";

const NAME = "Taking Measurement";
const CLASS_ID = "xFvYvNVewhgbS1I2";
export const ELIG = "IS_PLAYER_CHARACTER == 1 && IS_SOURCE == 0";
const OLD_T = "to choose an ally as your", NEW_T = "to choose another Player Character as your";
const OLD_N = "pick an ally (", NEW_N = "pick another Player Character, not a summon, companion or guest (";

function copies() {
  const out = [...game.items].filter((i) => i.name === NAME);
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === NAME));
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies()) {
    const p = it.system?.props ?? {}, upd = {};
    if (String(p.target_eligibility ?? "").trim() !== ELIG) upd["system.props.target_eligibility"] = ELIG;
    const d = String(p.description ?? ""); if (d.includes(OLD_T)) upd["system.props.description"] = d.replace(OLD_T, NEW_T);
    const n = String(p.implementation_note ?? ""); if (n.includes(OLD_N)) upd["system.props.implementation_note"] = n.replace(OLD_N, NEW_N);
    if (!Object.keys(upd).length) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${Object.keys(upd).length} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  const cls = game.actors.get(CLASS_ID);
  if (cls) {
    const upd = {};
    for (const [k, r] of Object.entries(cls.system?.props?.class_skill ?? {})) {
      if (!r || r.$deleted || r.name !== NAME) continue;
      const d = String(r.skill_description ?? ""); if (d.includes(OLD_T)) upd[`system.props.class_skill.${k}.skill_description`] = d.replace(OLD_T, NEW_T);
    }
    if (Object.keys(upd).length) { try { await cls.update(upd); out.push(`~ Tailor class sheet: ${Object.keys(upd).length} change(s)`); } catch (e) { out.push(`! Tailor class sheet: ${e.message}`); } }
  } else out.push("! Tailor class sheet missing");
  for (const l of out) log(l);
  return out;
}
