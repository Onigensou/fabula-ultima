/**
 * Migration: 2026-12-12-fafnir-castle-anims  (the Fafnir Castle roster's action animations)
 * ---------------------------------------------------------------------------
 * The approved mockup (artifact QZK5sQBJr56PspaDjhH4Cg, round r2, all 17 moves approved 2026-12-12) runs in the game
 * through tools/move-engine: the SAME move files the page runs (moves/fafnir-castle/{head,moves}.js), built by
 * tools/move-engine/build/fafnir-castle-anims.js into _fafnir-castle-anims.js.
 *
 * On every copy of these monsters (the world actor and unlinked token copies, by actor name), by item name, the item gets
 * its animation script (timing default). Rules are not touched.
 *   Iron Colossus      Siege Fist, Seismic Stomp, Grinding Quake
 *   Iron Scrap Pile    Reassemble (plays before transform_into swaps the token), Lie Dormant
 *   Dire Orc           Skull Splitter, Cleaver, War Howl
 *   Dragon Guard       Saber, Halberd Sweep, Flame Breath
 *   Flame Drake        Dragon Claw, Immolate
 *   Lightning Drake    Dragon Claw, Arc Volt
 *   Roo                Empty Stare
 *   ⭐️ Fafnir          Spellbreaker Roar
 * A script field is only written when empty or an older build of these. Idempotent.
 */
import * as S from "./_fafnir-castle-anims.js";

export const key = "2026-12-12-fafnir-castle-anims";
export const description = "Fafnir Castle roster: the 17 approved mockup animations (Iron Colossus, Iron Scrap Pile, Dire Orc, Dragon Guard, Flame / Lightning Drake, Roo, Fafnir).";

const M = "fabula-ultima-companion";
const ROSTER = {
  "Iron Colossus": { "Siege Fist": S.SIEGE_SCRIPT, "Seismic Stomp": S.STOMP_SCRIPT, "Grinding Quake": S.QUAKE_SCRIPT },
  "Iron Scrap Pile": { "Reassemble": S.REASSEMBLE_SCRIPT, "Lie Dormant": S.DORMANT_SCRIPT },
  "Dire Orc": { "Skull Splitter": S.SKULL_SCRIPT, "Cleaver": S.CLEAVER_SCRIPT, "War Howl": S.HOWL_SCRIPT },
  "Dragon Guard": { "Saber": S.SABER_SCRIPT, "Halberd Sweep": S.SWEEP_SCRIPT, "Flame Breath": S.FBREATH_SCRIPT },
  "Flame Drake": { "Dragon Claw": S.FCLAW_SCRIPT, "Immolate": S.IMMOLATE_SCRIPT },
  "Lightning Drake": { "Dragon Claw": S.VCLAW_SCRIPT, "Arc Volt": S.ARCVOLT_SCRIPT },
  "Roo": { "Empty Stare": S.STARE_SCRIPT },
  "⭐️ Fafnir": { "Spellbreaker Roar": S.ROAR_SCRIPT },
};
const KEYS = "siege|stomp|quake|reassemble|dormant|skull|cleaver|howl|saber|sweep|fbreath|fclaw|immolate|vclaw|arcvolt|stare|roar";
// empty, or an older build of these
const replaceable = (s) => { const t = String(s ?? "").replace(/<[^>]*>/g, "").trim();
  return !t || new RegExp(`move-engine "(${KEYS})"`).test(t); };

function copies() {
  const out = [];
  for (const a of game.actors) if (a.type !== "_template" && ROSTER[a.name]) out.push(a);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && ROSTER[t.actor.name]) out.push(t.actor);
  return out;
}

async function patch(actor, out) {
  const who = `${actor.name}${actor.isToken ? ` (token ${actor.token?.id})` : ` (${actor.id})`}`;
  const want = ROSTER[actor.name];
  for (const [name, script] of Object.entries(want)) {
    const items = actor.items.filter((i) => i.name === name);
    if (!items.length) { out.push(`! ${who}: no ${name}`); continue; }
    for (const it of items) {
      const props = it.system?.props ?? {};
      const upd = {};
      if (!(props.animation_script === script && it.getFlag(M, "moveEngine") === S.ENGINE_VERSION)) {
        if (replaceable(props.animation_script)) { upd["system.props.animation_script"] = script; upd[`flags.${M}.moveEngine`] = S.ENGINE_VERSION; }
        else out.push(`= ${who} / ${name}: has its own script, left`);
      }
      if ((props.animation_damage_timing_options ?? "default") !== "default") upd["system.props.animation_damage_timing_options"] = "default";
      if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${who} / ${name}`); }
    }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of copies()) await patch(a, out);
  if (!out.length) out.push("= Fafnir Castle roster animations already set (or not in this world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
