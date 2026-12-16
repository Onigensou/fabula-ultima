/**
 * Swirling Swarm (Heroic: Dancer / Fury / Sharpshooter) carries a "Momentum
 * Points" ActiveEffect that adds ${momentum_point}$ to extra_damage_mod_thrown
 * and defense. No character has a momentum_point prop, so CSB logs
 * "Uncomputable token momentum_point" wherever the skill sits (class sheets,
 * Chiyo) and the effect never added anything. Switch that effect off on every
 * copy until Momentum Points are actually built. The skill stays text-only.
 * Idempotent: an already-disabled effect is left alone.
 */
export const key = "2026-12-16-swirling-swarm-ae-off";
export const description = "Swirling Swarm: switch off the broken Momentum Points effect (momentum_point token does not exist) on every copy.";

const NAME = "Swirling Swarm";
const isBroken = (e) => !e.disabled && (e.changes ?? []).some((c) => String(c.value ?? "").includes("momentum_point"));

export async function migrate(game, log = () => {}) {
  const items = [...game.items].filter((i) => i.name === NAME);
  for (const a of game.actors) items.push(...a.items.filter((i) => i.name === NAME));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) items.push(...t.actor.items.filter((i) => i.name === NAME));
  let n = 0;
  for (const it of items) {
    const ids = it.effects.filter(isBroken).map((e) => ({ _id: e.id, disabled: true }));
    if (!ids.length) continue;
    await it.updateEmbeddedDocuments("ActiveEffect", ids);
    log(`  ${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id}): ${ids.length} effect(s) off`);
    n += ids.length;
  }
  return { applied: true, summary: `${n} effect(s) switched off` };
}
