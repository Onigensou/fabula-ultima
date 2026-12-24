/**
 * Mystery of Mistilteinn, CS001: the Writhing Appendage's storm shroud is baked into its
 * battle art (v2, Oni port watch 2026-12-24: the token tint was lost when it attacked).
 * Re-runs the idempotent ravenfall-battle migration, which re-stamps the actor's look
 * (art ?v=2 everywhere, token tint white). Campaign "mistilteinn" only.
 */
import { migrate as ravenfall } from "./2026-12-24-cs001-ravenfall-battle.js";

export const key = "2026-12-24-cs001-appendage-shroud";
export const description = "Mistilteinn CS001: the Writhing Appendage's battle art carries its storm shroud (v2); token tint cleared.";

export async function migrate(game, log) {
  return ravenfall(game, log);
}
