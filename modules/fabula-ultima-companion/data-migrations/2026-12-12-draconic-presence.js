/**
 * Data migration — Draconic Presence (user 2026-12-12).
 * ---------------------------------------------------------------------------
 *  Every Fafnir Castle battle map gets the "draconic-presence" Conflict Event,
 *  except the Dragon's Gate bridge (FafnirCastle_Battlemap003), which keeps its own.
 *  Only fills a scene whose event is blank / none; never overrides another event.
 *  Idempotent. Foundry V12.
 */

export const key = "2026-12-12-draconic-presence";
export const description = "Fafnir Castle battle maps (not the Gate bridge) run the Draconic Presence conflict event.";

const M = "fabula-ultima-companion";
const EVENT = "draconic-presence";

export async function migrate(game, log) {
  const out = [];
  for (const scene of game.scenes) {
    if (!/^FafnirCastle_Battlemap\d+/.test(scene.name ?? "")) continue;
    const general = scene.flags?.[M]?.oniFabula?.general ?? {};
    if (general.sceneMode !== "conflict") continue;
    const cur = String(general.conflictEvent ?? "").trim();
    if (cur === EVENT) { out.push(`${scene.name}: already set`); continue; }
    if (cur && cur !== "none") { out.push(`${scene.name}: keeps ${cur}`); continue; }
    await scene.update({ [`flags.${M}.oniFabula.general.conflictEvent`]: EVENT });
    out.push(`${scene.name}: ${EVENT}`);
  }
  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
