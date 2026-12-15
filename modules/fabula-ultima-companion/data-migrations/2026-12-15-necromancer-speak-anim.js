/**
 * Migration: 2026-12-15-necromancer-speak-anim  (Speak with the Dead animation)
 * ---------------------------------------------------------------------------
 * Approved mockup: plan page 748dce6d anims.html r4, nc_speak approved 2026-12-15. Animation only, no rule change.
 * "Children of the Grave: Speak with the Dead" plays nc_speak as the action's own animation:
 * flags.animSolo { family: "necro", move: "nc_speak", turn: "nc_speak" } (director-animation.js resolves `turn`
 * through scripts/necro/necro-anim.js). The question box (effect row cg_speak) opens on the take's ◆ gate.
 * World items, class sheets, actors, unlinked tokens, by name. A copy with its own animation script is left alone.
 * Updates only, idempotent.
 */
export const key = "2026-12-15-necromancer-speak-anim";
export const description = "Speak with the Dead animation (module-borne move nc_speak on Children of the Grave: Speak with the Dead).";

const M = "fabula-ultima-companion";
const NAME = "Children of the Grave: Speak with the Dead";
const SOLO = { family: "necro", move: "nc_speak", turn: "nc_speak" };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, "").trim();

export async function migrate(game, log = () => {}) {
  const out = [], list = [];
  for (const i of game.items) if (i.name === NAME) list.push(i);
  for (const a of game.actors) list.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) list.push(...t.actor.items.filter((i) => i.name === NAME));
  for (const it of list) {
    const where = `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
    if (plain(it.system?.props?.animation_script) || it.flags?.[M]?.animationScript) { out.push(`- ${where}: has its own animation, left alone`); continue; }
    if (same(it.flags?.[M]?.animSolo, SOLO)) continue;
    try { await it.update({ [`flags.${M}.animSolo`]: SOLO }); out.push(`~ ${where}: animSolo nc_speak`); }
    catch (e) { out.push(`! ${where}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
