/**
 * Migration: 2026-12-05-deva-hurt-pose  (user playtest 2026-12-05)
 * ---------------------------------------------------------------------------
 * Deva's animation scripts rebuilt on move-engine 1.4.2: whoever she hits shows its hurt sprite (the sheet's sprite_hurt)
 * during the move, as on the approved mockup pages. The game runtime had hitReact / holdHurt as no-ops, so a target stood
 * in its idle pose through the whole Fists of Fury barrage. Each hit now holds the hurt loop for 900 ms after the last
 * hit; the barrages hold it from the first punch to the closing impact. A creature with no hurt sprite looks as before.
 * Nothing else in the scripts changes.
 *
 * Every copy (world item, actor items, unlinked-token copies) of the 14 Deva / Missile Fist scripts. Only writes over an
 * empty field or an older Deva move-engine build (2026-11-28-deva-anims' rule). Idempotent.
 */
import * as S from "./_deva-anims.js";
import { replaceable } from "./2026-11-28-deva-anims.js";

export const key = "2026-12-05-deva-hurt-pose";
export const description = "Deva: her animations show the target's hurt sprite on each hit and through the barrages (move-engine 1.4.2).";

const M = "fabula-ultima-companion";

// item id → [name, script]; matched by id, or by name on a Deva / Missile Fist copy (2026-11-28-deva-anims' ITEMS)
const ITEMS = {
  DvVajraFist00001: ["Vajra Fist", S.VAJRA_SCRIPT],
  DvMudraLance0001: ["Mudra Lance", S.LANCE_SCRIPT],
  DvDoubleSlap0001: ["Double Slap", S.SLAP_SCRIPT],
  DvGroundSlam0001: ["Ground Slam", S.SLAM_SCRIPT],
  DvSuryaPalm00001: ["Surya Palm", S.SURYA_SCRIPT],
  DvRahuEclipse001: ["Rahu's Eclipse", S.RAHU_SCRIPT],
  DvKalaStrike0001: ["Kala Strike", S.KALA_SCRIPT],
  DvFistsOfFury001: ["Fists of Fury", S.FURY_SCRIPT],
  DvFistsOfFocus01: ["Fists of Focus", S.FOCUS_SCRIPT],
  DvEnlighten00001: ["Enlightenment", S.ENL_SCRIPT],
  DvMissileFist001: ["Missile Fist", S.MFIST_SCRIPT],
  DvDisciplineP001: ["Celestial Discipline", S.DISC_SCRIPT],
  MsFistDetonate01: ["Detonate", S.F_BOOM_SCRIPT],
  MsFistFuseClock1: ["Fuse", S.F_BREAK_SCRIPT],
};

function copies(game) {
  const items = [...game.items];
  for (const a of game.actors) items.push(...a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) items.push(...t.actor.items);
  const out = [];
  for (const it of items) {
    let id = ITEMS[it.id] ? it.id : null;
    if (!id) {
      const owner = String(it.parent?.name ?? "");
      const pool = /^deva$/i.test(owner) ? "Dv" : /missile fist/i.test(owner) ? "Ms" : null;
      if (pool) id = Object.keys(ITEMS).find((k) => k.startsWith(pool) && ITEMS[k][0] === it.name) ?? null;
    }
    if (id) out.push([it, ITEMS[id][1]]);
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [it, script] of copies(game)) {
    const where = `${it.parent ? `${it.parent.name}${it.parent.isToken ? " (token)" : ""} / ` : ""}${it.name} (${it.id})`;
    const cur = it.system?.props?.animation_script;
    if (cur === script && it.getFlag?.(M, "moveEngine") === S.ENGINE_VERSION) continue;
    if (!replaceable(cur)) { out.push(`= ${where} has its own script — left`); continue; }
    await it.update({ "system.props.animation_script": script, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION });
    out.push(`~ ${where}: hurt pose (engine ${S.ENGINE_VERSION})`);
  }
  if (!out.length) out.push("= Deva's scripts already carry engine " + S.ENGINE_VERSION + " (or no Deva in the world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
