/**
 * Data migration — Dragon's Gate, playtest round 3 (user 2026-12-12).
 * ---------------------------------------------------------------------------
 *  User after the third playtest: pacing good; HP into the 900-1000 band (Exposed Face added),
 *  DEF 16 and MDEF 14. Sheet DEF = DEX (8) + def_mod, MDEF = INS (6) + mdef_mod, so the mods go
 *  +5 -> +8 and +6 -> +8. HP 900 (the low end of the band) because the defence raise also slows
 *  the fight; checked with runner fights before shipping.
 *
 * World actor + every unlinked token copy on any scene. Idempotent. Foundry V12.
 */

export const key = "2026-12-12-dragons-gate-round3";
export const description = "Dragon's Gate playtest round 3: HP 900, DEF 16 (def_mod +8), MDEF 14 (mdef_mod +8).";

const M = "fabula-ultima-companion";
const FLAG = "dragonsGate";
const GATE_ID = "3BUD2GgVPKPPOSQ2";

export const PROPS = Object.freeze({
  max_hp: "900", current_hp: "900",
  def_mod: "+8", mdef_mod: "+8",
  defense: 16, magic_defense: 14,
});

function isGateActor(a) {
  return a?.id === GATE_ID || a?.flags?.[M]?.[FLAG] === "actor";
}

async function patchActor(actor, label, out) {
  const p = actor?.system?.props ?? {};
  const upd = {};
  for (const [k, v] of Object.entries(PROPS)) if (String(p[k] ?? "") !== String(v)) upd[`system.props.${k}`] = v;
  if (Object.keys(upd).length) { await actor.update(upd); out.push(`${label}: HP 900, DEF 16, MDEF 14`); }
}

export async function migrate(game, log) {
  const out = [];
  const world = game.actors.get(GATE_ID) ?? game.actors.find(isGateActor);
  if (!world) out.push("Gate actor: not found");
  else await patchActor(world, `actor ${world.name}`, out);

  for (const scene of game.scenes) {
    for (const tok of scene.tokens) {
      if (tok.actorLink || !world || tok.actorId !== world.id) continue;
      const a = tok.actor;
      if (a && a !== world) await patchActor(a, `${scene.name} token ${tok.name}`, out);
    }
  }

  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
