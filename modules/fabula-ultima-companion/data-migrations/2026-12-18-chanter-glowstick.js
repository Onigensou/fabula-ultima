/**
 * Migration: 2026-12-18-chanter-glowstick  (Glowstick's free Magichant / Dance, user 2026-12-18)
 * ---------------------------------------------------------------------------
 * Glowstick (Passive): "choose an ally other than yourself who has the Chanter or Dancer class; that ally immediately
 * performs a Magichant or Dance as a free action." Its free_action row allows `tag:dance, tag:chant`, but no skill
 * carried the `chant` tag, so a Chanter's free action had nothing to pick; and the ally pick took any ally.
 *   1. Magichant, every copy: skill_tags gains `chant` (as every dance carries `dance`). Other tags are kept.
 *   2. Glowstick (Passive), every copy: the ally pick (glowstick_ally) only offers allies who own Magichant or Dance.
 * Rows are matched by label; idempotent.
 */
export const key = "2026-12-18-chanter-glowstick";
export const description = "Magichant gets the chant tag (Glowstick's free Magichant can pick it); Glowstick's ally pick only offers Chanters / Dancers.";

const MAGICHANT_ID = "334Ga6H8jZlUfVWZ";
const GLOWSTICK_P_ID = "Ymvl5y6DJMEUTzv1";
export const ALLY_FILTER = "HAS_SKILL_MAGICHANT == 1 || HAS_SKILL_DANCE == 1";

function copiesOf(id, name) {
  const out = [], w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items) => { for (const it of items) if (it.name === name && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it); };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export async function migrate(game, log = () => {}) {
  const out = [];
  // 1. Magichant: + chant tag
  for (const it of copiesOf(MAGICHANT_ID, "Magichant")) {
    const tags = String(it.system?.props?.skill_tags ?? "").split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
    if (tags.some((t) => t.toLowerCase().split("@")[0] === "chant")) continue;
    await it.update({ "system.props.skill_tags": [...tags, "chant"].join(", ") });
    out.push(`tag chant: ${where(it)}`);
  }
  // 2. Glowstick (Passive): ally pick = Chanters / Dancers only
  for (const it of copiesOf(GLOWSTICK_P_ID, "Glowstick (Passive)")) {
    const t = it.system?.props?.effect_table ?? {};
    const k = Object.keys(t).find((x) => t[x]?.effect_label === "glowstick_ally" && t[x]?.$deleted !== true);
    if (k == null || t[k].target_filter === ALLY_FILTER) continue;
    await it.update({ [`system.props.effect_table.${k}.target_filter`]: ALLY_FILTER,
      [`system.props.effect_table.${k}.target_prompt`]: "Glowstick: which Chanter or Dancer?" });
    out.push(`ally filter: ${where(it)}`);
  }
  if (!out.length) out.push("= chant tag and Glowstick ally filter already in place");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
