/**
 * Migration: 2026-12-04-deva-essence  (Deva's Essence shift tell, approved on mockup v23 2026-12-04)
 * ---------------------------------------------------------------------------
 * Celestial Discipline's animation script gains the Essence shift take (#essence_light / #essence_dark: the pixelfx
 * fu/essence-shift clip on her body + its sound). It is played by scripts/battle-director/essence-tell.js after the
 * attack that added a Strike / Magic Stack, never awaited, with the System Message line broadcast there; the same module
 * draws the lasting lean glow (orange = Fury, blue = Focus) on her token from the stack charges. No table rows change.
 * The Stance Change / Form Change takes in the same script are unchanged.
 *
 * Every copy (world item, actor items, unlinked-token copies). Only writes over an empty field or an older Deva
 * move-engine build (2026-11-28-deva-anims' rule). Idempotent.
 */
import * as S from "./_deva-anims.js";
import { replaceable } from "./2026-11-28-deva-anims.js";

export const key = "2026-12-04-deva-essence";
export const description = "Deva: Celestial Discipline's animation script gains the approved Essence shift tell (played by essence-tell.js after the attack, no hold).";

const M = "fabula-ultima-companion";
const DISC = "DvDisciplineP001";

function discCopies(game) {
  const items = [...game.items];
  for (const a of game.actors) items.push(...a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) items.push(...t.actor.items);
  return items.filter((it) => it.id === DISC || (it.name === "Celestial Discipline" && /^deva$/i.test(it.parent?.name ?? "")));
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of discCopies(game)) {
    const where = `${it.parent ? `${it.parent.name}${it.parent.isToken ? " (token)" : ""} / ` : ""}${it.name} (${it.id})`;
    const cur = it.system?.props?.animation_script;
    if (cur === S.DISC_SCRIPT && it.getFlag?.(M, "moveEngine") === S.ENGINE_VERSION) continue;
    if (!replaceable(cur)) { out.push(`= ${where} has its own script — left`); continue; }
    await it.update({ "system.props.animation_script": S.DISC_SCRIPT, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION });
    out.push(`~ ${where}: script with the Essence shift take`);
  }
  if (!out.length) out.push("= Celestial Discipline already carries the Essence shift (or no Deva in the world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
