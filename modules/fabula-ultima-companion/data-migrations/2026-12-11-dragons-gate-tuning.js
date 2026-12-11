/**
 * Data migration — Dragon's Gate, playtest round 1 (user 2026-12-11).
 * ---------------------------------------------------------------------------
 *  1. Four activations (was two). The face/tail split stays the event's own AI
 *     (odd turns = face on the Front, even = tail Behind, dragons-gate.js), never shown.
 *  2. Affinities: Air VU removed (lore). Physical RS, Air RS, Earth VU, Ice VU.
 *     Poison IM and the rest unchanged.
 *  3. Weapon efficiency: bow + firearm resist (50), sword + flail weak (150).
 *     Heavy 150 and dagger 75 unchanged.
 *  4. Bridge map (FafnirCastle_Map014): the Gate token's sprite twice as big
 *     for the rush event (was too small next to the party).
 *  5. Gate Crash text: the bar fills over 2.5 to 3 rounds the first time (gauge 25-30), then 1.5 to 2 (15-20).
 *  6. HP 1000 -> 850 (720 = 5-6 rounds at 75% play efficiency in the runner; +18% for the players X factor).
 *
 * World actor + every token copy on any scene (unlinked deltas carry their own props).
 * Idempotent. Foundry V12.
 */

export const key = "2026-12-11-dragons-gate-tuning";
export const description = "Dragon's Gate playtest round 1: 4 activations, Physical/Air RS + Earth/Ice VU, bow/firearm 50 + sword/flail 150, bigger bridge sprite, Gate Crash 1.5-2 rounds.";

const M = "fabula-ultima-companion";
const FLAG = "dragonsGate";
const GATE_ID = "3BUD2GgVPKPPOSQ2";
const BRIDGE_SCALE = 2;

// affinity_1..9 = physical, air, bolt, dark, earth, fire, ice, light, poison (apply-damage-core.js)
export const PROPS = Object.freeze({
  activation: "4",
  affinity_1: "RS",   // physical
  max_hp: "850",      // was 1000: 720 = 5-6 rounds at 75% play efficiency (runner 12-11), +18% for the players X factor
  current_hp: "850",
  affinity_2: "RS",   // air (was VU)
  affinity_5: "VU",   // earth (was RS)
  affinity_7: "VU",   // ice
  bow_ef: "50",
  firearm_ef: "50",
  sword_ef: "150",
  flail_ef: "150",
});

const OLD_BAR = "The bar fills over 3 rounds";
const NEW_BAR = "The bar fills over 2.5 to 3 rounds the first time, then 1.5 to 2 rounds";

function isGateActor(a) {
  return a?.id === GATE_ID || a?.flags?.[M]?.[FLAG] === "actor";
}

async function patchActor(actor, label, out) {
  const p = actor?.system?.props ?? {};
  const upd = {};
  for (const [k, v] of Object.entries(PROPS)) if (String(p[k] ?? "") !== v) upd[`system.props.${k}`] = v;
  if (Object.keys(upd).length) { await actor.update(upd); out.push(`${label}: ${Object.keys(upd).length} props`); }
  const crash = actor.items?.find?.((i) => i.name === "Gate Crash");
  const desc = String(crash?.system?.props?.description ?? "");
  if (crash && desc.includes(OLD_BAR)) {
    await crash.update({ "system.props.description": desc.replace(OLD_BAR, NEW_BAR) });
    out.push(`${label}: Gate Crash text`);
  }
}

export async function migrate(game, log) {
  const out = [];

  const world = game.actors.get(GATE_ID) ?? game.actors.find(isGateActor);
  if (!world) out.push("Gate actor: not found");
  else await patchActor(world, `actor ${world.name}`, out);

  // Unlinked token copies keep their own props in the delta.
  for (const scene of game.scenes) {
    for (const tok of scene.tokens) {
      if (tok.actorLink || tok.actorId !== world?.id) continue;
      const a = tok.actor;
      if (a && a !== world) await patchActor(a, `${scene.name} token ${tok.name}`, out);
    }
  }

  // The bridge: bigger sprite for the rush event.
  const bridge = game.scenes.find((s) => s.flags?.[M]?.[FLAG] === "bridge");
  const tok = bridge?.tokens?.find?.((t) => t.flags?.[M]?.[FLAG] === "gate-token");
  if (!tok) out.push("bridge Gate token: not found");
  else {
    const sx = Number(tok.texture?.scaleX ?? 1), sy = Number(tok.texture?.scaleY ?? 1);
    if (Math.abs(Math.abs(sx) - BRIDGE_SCALE) > 1e-6 || Math.abs(Math.abs(sy) - BRIDGE_SCALE) > 1e-6) {
      await tok.update({ "texture.scaleX": Math.sign(sx || 1) * BRIDGE_SCALE, "texture.scaleY": Math.sign(sy || 1) * BRIDGE_SCALE });
      out.push(`bridge Gate token: scale ${sx} -> ${BRIDGE_SCALE}`);
    } else out.push("bridge Gate token: already scaled");
  }

  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
