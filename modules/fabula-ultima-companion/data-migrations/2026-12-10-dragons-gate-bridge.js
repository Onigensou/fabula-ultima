/**
 * Data migration — Dragon's Gate: the bridge, not the hall (user 12-10).
 * ---------------------------------------------------------------------------
 * The battle scene kept the mockup's placeholder hall art after Version C
 * widened it to 4000 x 1333. This puts the wide bridge painting on it and
 * renames the Objective "Cross the Hall" to "Cross the Bridge".
 *
 *  1. Battle scene (flag dragonsGate = "battle"): background -> DragonsGate_Bridge.webp.
 *     The painting keeps the hall's floor line (34.5% down), so the stage,
 *     formation, Gate spots and arrows are unchanged.
 *  2. Objective (coreAction objective:cross_hall): name + description.
 *
 * Idempotent. Foundry V12.
 */

import { ensureCoreActionSkill, MODULE_ID } from "./_action-skill-author.js";
import { HALL_ART, CROSS_HALL } from "./2026-12-09-dragons-gate.js";

export const key = "2026-12-10-dragons-gate-bridge";
export const description = "Dragon's Gate: bridge battle background (was the hall placeholder), Objective renamed Cross the Bridge.";

const FLAG = "dragonsGate";

export async function migrate(game, log) {
  const out = [];

  const scene = game.scenes.find((s) => s.flags?.[MODULE_ID]?.[FLAG] === "battle");
  if (!scene) out.push("battle scene: not found (skipped)");
  else if (scene.background?.src === HALL_ART) out.push(`battle scene: already the bridge (${scene.id})`);
  else {
    const was = scene.background?.src ?? "";
    await scene.update({ "background.src": HALL_ART });
    out.push(`battle scene ${scene.name} (${scene.id}): background ${was.split("/").pop()} -> ${HALL_ART.split("/").pop()}`);
  }

  const { item } = await ensureCoreActionSkill(game, CROSS_HALL, log);
  if (item) {
    const patch = {};
    if (item.name !== CROSS_HALL.name) patch.name = CROSS_HALL.name;
    if (item.system?.props?.name !== undefined && item.system.props.name !== CROSS_HALL.name) patch["system.props.name"] = CROSS_HALL.name;
    if (Object.keys(patch).length) { await item.update(patch); out.push(`Objective renamed: ${CROSS_HALL.name} (${item.id})`); }
    else out.push(`Objective: already ${CROSS_HALL.name} (${item.id})`);
  } else out.push("Objective: not found");

  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") };
}
