/**
 * Migration: 2026-12-11-aegis-field-anim  (Aegis Field's animation)
 * ---------------------------------------------------------------------------
 * The approved mockup (artifact W3tKHsMoAdnVp15bh8orMK, round r2, approved 2026-12-11) runs in the game through
 * tools/move-engine: the SAME move file the page runs (moves/aegis-field/moves.js, on core-martial head + takeover).
 * A sigil of light draws itself over the field, feathers fall, a shield guardian descends, and a ward lands on every
 * creature. Art: assets/aegis-field/ (sigil, guardian); clips on Forge Animation/pixelfx/pxfx_aeg_*.
 * Rules unchanged (user 12-11: keep the current logic).
 *
 * Every item named "Aegis Field": world items, actor items (party, class sheets), unlinked tokens' own copies.
 * A script field is only written when empty or an older build of this one. Idempotent.
 */
import * as S from "./_aegis-field-anim.js";

export const key = "2026-12-11-aegis-field-anim";
export const description = "Aegis Field: the approved mockup animation (sigil of light, falling feathers, the shield guardian, a ward on every creature).";

const M = "fabula-ultima-companion";
const NAME = "Aegis Field";
const replaceable = (s, it) => { const t = String(s ?? "").replace(/<[^>]*>/g, "").trim();
  return !t || (/move-engine "aegis"/.test(t) && !!it.getFlag?.(M, "moveEngine")); };

function aegisItems() {
  const out = [];
  for (const it of game.items) if (it.name === NAME) out.push([`world item ${it.id}`, it]);
  for (const a of game.actors) for (const it of a.items) if (it.name === NAME) out.push([`${a.name} (${a.id})`, it]);
  // unlinked tokens: only an item the token's own delta holds (a base actor's item is patched above)
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) {
    const own = new Set((t.delta?.items ?? []).map((d) => d.id ?? d._id));
    for (const it of t.actor.items) if (it.name === NAME && own.has(it.id)) out.push([`${t.actor.name} (token ${t.id})`, it]);
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [who, it] of aegisItems()) {
    const props = it.system?.props ?? {};
    if (props.animation_script === S.AEGIS_SCRIPT && it.getFlag(M, "moveEngine") === S.ENGINE_VERSION) continue;
    if (!replaceable(props.animation_script, it)) { out.push(`= ${who}: has its own script, left`); continue; }
    const upd = { "system.props.animation_script": S.AEGIS_SCRIPT, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION };
    if ((props.animation_damage_timing_options ?? "default") !== "default") upd["system.props.animation_damage_timing_options"] = "default";
    await it.update(upd);
    out.push(`~ ${who}: animation`);
  }
  if (!out.length) out.push("= Aegis Field already set (or not in this world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
