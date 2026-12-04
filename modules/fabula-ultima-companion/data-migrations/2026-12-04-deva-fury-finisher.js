/**
 * Migration: 2026-12-04-deva-fury-finisher  (Fists of Fury Overdrive finisher, approved on mockup r7 2026-12-04)
 * ---------------------------------------------------------------------------
 * Fists of Fury's animation script becomes the approved finisher (tools/move-engine/moves/deva/fury-finisher.js
 * "fury_od", built by tools/move-engine/build/deva-anims.js with the opt-in game/cinema.js part): black dim, everyone
 * but Deva and her target fades, the surge, the Fists of Focus teleport, the narrow cone barrage over a blurred field +
 * parallax strip + dash smoke (Chain 12 cued, the last strike on the giant fist), King Gorger's launch off the far edge,
 * then the target tumbles back in from the other edge in its KO sprite (sprite_ko), bounces, skids home. Fists of
 * Focus and every other Deva script are unchanged. No table rows change.
 *
 * Every copy (world item, actor items, unlinked-token copies). Only writes over an empty field or an older Deva
 * move-engine build (2026-11-28-deva-anims' rule). Idempotent.
 */
import * as S from "./_deva-anims.js";
import { replaceable } from "./2026-11-28-deva-anims.js";

export const key = "2026-12-04-deva-fury-finisher";
export const description = "Deva: Fists of Fury's animation script becomes the approved Overdrive finisher (mockup r7).";

const M = "fabula-ultima-companion";
const FURY = "DvFistsOfFury001";

function furyCopies(game) {
  const items = [...game.items];
  for (const a of game.actors) items.push(...a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) items.push(...t.actor.items);
  return items.filter((it) => it.id === FURY || (it.name === "Fists of Fury" && /^deva$/i.test(it.parent?.name ?? "")));
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of furyCopies(game)) {
    const where = `${it.parent ? `${it.parent.name}${it.parent.isToken ? " (token)" : ""} / ` : ""}${it.name} (${it.id})`;
    const cur = it.system?.props?.animation_script;
    if (cur === S.FURY_SCRIPT && it.getFlag?.(M, "moveEngine") === S.ENGINE_VERSION) continue;
    if (!replaceable(cur)) { out.push(`= ${where} has its own script — left`); continue; }
    await it.update({ "system.props.animation_script": S.FURY_SCRIPT, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION });
    out.push(`~ ${where}: the Overdrive finisher`);
  }
  if (!out.length) out.push("= Fists of Fury already carries the finisher (or no Deva in the world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
