/**
 * Migration: 2026-12-05-deva-form-anim  (Form Change v26, approved on the mockup page 2026-12-05)
 * ---------------------------------------------------------------------------
 * Celestial Discipline's animation script gets the reworked Form Change take (#form_fury / #form_focus): the camera closes
 * in and the field dims, she rises in a stack of glowing afterimages while a pixelfx flame aura in the form's colour builds
 * behind her, the halo flashes, the arms swell with a camera punch, a light/particle burst and copies of her new form flying
 * outward, then she lands trailing afterimages and the field comes back (about 5 s). The two form takes drive the camera
 * (move-engine 1.4.1 cfg.cameraVariants); the Stance Change and Essence shift takes in the same script still play over the
 * live board, unchanged. No table rows change: the form-action chain already plays #form_fury / #form_focus.
 *
 * Every copy (world item, actor items, unlinked-token copies). Only writes over an empty field or an older Deva
 * move-engine build (2026-11-28-deva-anims' rule). Idempotent.
 */
import * as S from "./_deva-anims.js";
import { replaceable } from "./2026-11-28-deva-anims.js";

export const key = "2026-12-05-deva-form-anim";
export const description = "Deva: Celestial Discipline's Form Change animation v26 (camera, flame aura, glowing afterimage trail, new-form burst).";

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
    log(`~ ${where}: Form Change v26`);
    await it.update({ "system.props.animation_script": S.DISC_SCRIPT, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION });
    out.push(`~ ${where}: Form Change v26`);
  }
  if (!out.length) out.push("= Celestial Discipline already carries Form Change v26 (or no Deva in the world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
