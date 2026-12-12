/**
 * Data migration — Dragon's Gate, playtest round 2 (user 2026-12-12).
 * ---------------------------------------------------------------------------
 *  1. Front bonus: a new "Exposed Face" passive + AE (front_bonus 1.2: creatures in Front deal 20% more,
 *     damage-ruleset sidePlatingMult). HP stays 850: at 1000 the runner fights ran r7-8 with losses (the busier
 *     Gate - Rubble Spit on empty sides - ate the bonus); 800 gave a median of 5 rounds.
 *  2. Back Plating AE: a description (players read it on Study).
 *  3. Petrifying Breath costs 30 MP. Gate Crash text: each one gives 30 MP back (dragons-gate.js refills it).
 *  4. Bridge map (FafnirCastle_Map014): the Gate token faces left for the rush event (scaleX negative);
 *     no music, only its storm ambience (playlist cleared, scene flag silentBgm: map-ambience.js fades
 *     out what the last map was playing).
 *
 * World actor + every unlinked token copy on any scene. Idempotent. Foundry V12.
 */

export const key = "2026-12-12-dragons-gate-round2";
export const description = "Dragon's Gate playtest round 2: Exposed Face (+20% from Front), HP 850, Back Plating text, Breath 30 MP + Gate Crash refill text, bridge Gate faces left, silent bridge map.";

const M = "fabula-ultima-companion";
const FLAG = "dragonsGate";
const GATE_ID = "3BUD2GgVPKPPOSQ2";

export const PROPS = Object.freeze({ max_hp: "850", current_hp: "850" });   // 1000 ran long (runner 12-12, r7-8 + losses); 800 = median 5; 850 between
export const BREATH_COST = "30 MP";

const P = (t) => `<p>${t}</p>`;
export const BACK_PLATING_TEXT = P("Takes 50% less damage from creatures Behind it.");
export const EXPOSED_FACE_TEXT = P("Takes 20% more damage from creatures in Front of it.");
const CRASH_OLD = "cannot be broken, and refills after use.";
const CRASH_NEW = "cannot be broken, and refills after use. Each time it goes off, the Gate recovers 30 MP.";

export const EXPOSED_FACE_AE = Object.freeze({
  name: "Exposed Face", img: "icons/svg/target.svg", disabled: false, transfer: false,
  description: EXPOSED_FACE_TEXT,
  flags: { [M]: { [FLAG]: "exposed" } },
  changes: [{ key: "front_bonus", mode: 0, value: "1.2", priority: 20 }],
});

function isGateActor(a) {
  return a?.id === GATE_ID || a?.flags?.[M]?.[FLAG] === "actor";
}

async function patchActor(actor, label, out) {
  const p = actor?.system?.props ?? {};
  const upd = {};
  for (const [k, v] of Object.entries(PROPS)) if (String(p[k] ?? "") !== v) upd[`system.props.${k}`] = v;
  if (Object.keys(upd).length) { await actor.update(upd); out.push(`${label}: HP 850`); }

  // AEs: Back Plating text, Exposed Face added.
  const effs = Array.from(actor.effects ?? []);
  const plating = effs.find((e) => e.flags?.[M]?.[FLAG] === "plating" || e.name === "Back Plating");
  if (plating && plating.description !== BACK_PLATING_TEXT) { await plating.update({ description: BACK_PLATING_TEXT }); out.push(`${label}: Back Plating text`); }
  if (!effs.some((e) => e.flags?.[M]?.[FLAG] === "exposed" || e.name === "Exposed Face")) {
    await actor.createEmbeddedDocuments("ActiveEffect", [foundry.utils.deepClone(EXPOSED_FACE_AE)]);
    out.push(`${label}: Exposed Face AE`);
  }

  // Items: Breath cost, Gate Crash text, Exposed Face passive (a copy of Back Plating's, for Study).
  const items = Array.from(actor.items ?? []);
  const breath = items.find((i) => i.name === "Petrifying Breath");
  if (breath && String(breath.system?.props?.cost ?? "") !== BREATH_COST) { await breath.update({ "system.props.cost": BREATH_COST }); out.push(`${label}: Breath 30 MP`); }
  const crash = items.find((i) => i.name === "Gate Crash");
  const cd = String(crash?.system?.props?.description ?? "");
  if (crash && cd.includes(CRASH_OLD) && !cd.includes("recovers 30 MP")) {
    await crash.update({ "system.props.description": cd.replace(CRASH_OLD, CRASH_NEW) });
    out.push(`${label}: Gate Crash text`);
  }
  const bp = items.find((i) => i.name === "Back Plating");
  if (bp && !items.some((i) => i.name === "Exposed Face")) {
    const d = bp.toObject();
    delete d._id;
    d.name = "Exposed Face";
    d.system.props.name = "Exposed Face";
    d.system.props.description = EXPOSED_FACE_TEXT;
    d.flags = foundry.utils.mergeObject(d.flags ?? {}, { [M]: { [FLAG]: "Exposed Face" } });
    await actor.createEmbeddedDocuments("Item", [d]);
    out.push(`${label}: Exposed Face passive`);
  }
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

  // The bridge: the Gate faces left in the rush, the map is silent.
  const bridge = game.scenes.find((s) => s.flags?.[M]?.[FLAG] === "bridge");
  if (!bridge) out.push("bridge scene: not found");
  else {
    const tok = bridge.tokens.find((t) => t.flags?.[M]?.[FLAG] === "gate-token");
    const sx = Number(tok?.texture?.scaleX ?? 1);
    if (!tok) out.push("bridge Gate token: not found");
    else if (sx > 0) { await tok.update({ "texture.scaleX": -sx }); out.push(`bridge Gate token: faces left (scaleX ${sx} -> ${-sx})`); }
    else out.push("bridge Gate token: already faces left");

    const upd = {};
    if (bridge.playlist) upd.playlist = null;
    if (bridge.playlistSound) upd.playlistSound = null;
    if (bridge.flags?.[M]?.silentBgm !== true) upd[`flags.${M}.silentBgm`] = true;
    if (Object.keys(upd).length) { await bridge.update(upd); out.push(`bridge ${bridge.name}: silent (no BGM)`); }
    else out.push(`bridge ${bridge.name}: already silent`);
  }

  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
