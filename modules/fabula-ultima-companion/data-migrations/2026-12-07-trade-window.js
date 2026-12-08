/**
 * Migration: 2026-12-07-trade-window  (the new trade window replaces the 2025 one)
 * ---------------------------------------------------------------------------
 *  - Players get the party menu's new Trade command (added to the GM's grant;
 *    nothing else in the grant changes).
 *  - The 2025 trade window kept every session in flags.world.oniTradeSessions
 *    on whatever scene was open, never deleted them, and every duplicated
 *    battle map copied them (34 sessions x 17 battle maps, ~22 KB each, plus a
 *    few on other scenes). The new host keeps sessions in memory: drop the flag.
 *  - Item Piles' own "Request Trade" (Players list button + context menu) is a
 *    second trade system; it is switched off so players have one way to trade.
 *
 * One-time, safe to re-run (each step checks first).
 */

export const key = "2026-12-07-trade-window";
export const description = "Trade window: Trade command granted to players; old scene-flag trade sessions removed; Item Piles trading off.";

const M = "fabula-ultima-companion";

export async function migrate(game, log) {
  const out = [];

  // 1. the Trade command
  try {
    const cur = game.settings.get(M, "partyMenuPlayerCommands");
    if (Array.isArray(cur) && !cur.includes("trade")) {
      const at = cur.indexOf("equip");
      const next = [...cur];
      next.splice(at >= 0 ? at + 1 : next.length, 0, "trade");
      await game.settings.set(M, "partyMenuPlayerCommands", next);
      out.push("Trade command granted");
    }
  } catch (e) { log?.(`trade grant: ${e?.message ?? e}`); }

  // 2. old sessions on scenes
  let scenes = 0;
  for (const sc of game.scenes ?? []) {
    if (sc.flags?.world?.oniTradeSessions === undefined) continue;
    await sc.update({ "flags.world.-=oniTradeSessions": null }, { render: false });
    scenes++;
  }
  if (scenes) out.push(`old trade sessions removed from ${scenes} scene(s)`);

  // 3. Item Piles trading off
  if (game.modules.get("item-piles")?.active) {
    for (const k of ["enableTrading", "showTradeButton"]) {
      try { if (game.settings.get("item-piles", k) !== false) { await game.settings.set("item-piles", k, false); out.push(`item-piles.${k} off`); } }
      catch (e) { log?.(`item-piles ${k}: ${e?.message ?? e}`); }
    }
  }

  return { applied: true, summary: out.join("; ") || "nothing to do" };
}
