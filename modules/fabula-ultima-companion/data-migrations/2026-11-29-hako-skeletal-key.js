/**
 * Migration: 2026-11-29-hako-skeletal-key  (Hako can sell a Skeletal Key)
 * ---------------------------------------------------------------------------
 * User 2026-11-29 (11-28 session to-do 25). At each Rest restock Hako has a 50%
 * chance to bring in one Skeletal Key for 1,500 z, if she has none on sale. An
 * unsold key stays. The rule lives on her roster flag (shop-roster-service.js,
 * `stocked`); her next restock rolls it.
 *
 * SEED-ONLY: an existing `stocked` list (even an empty one) is left alone.
 */

export const key = "2026-11-29-hako-skeletal-key";
export const description = "Hako: 50% per Rest to stock one Skeletal Key (1,500 z).";

const M = "fabula-ultima-companion";
const HAKO = "srAH3OHOoK0tvFih";
const KEY_ITEM = "ivWUbFevDoyWAgAl";

export async function migrate(game, log = () => {}) {
  const hako = game.actors.get(HAKO);
  const state = hako?.flags?.[M]?.shopRoster;
  if (!state) { log("Hako has no roster, skipped"); return { applied: false, summary: "no roster" }; }
  if (Array.isArray(state.stocked)) { log("already seeded"); return { applied: true, summary: "already seeded" }; }
  if (!game.items.get(KEY_ITEM)) { log("Skeletal Key world item missing, skipped"); return { applied: false, summary: "no Skeletal Key" }; }
  await hako.update({ [`flags.${M}.shopRoster.stocked`]: [{ id: KEY_ITEM, price: 1500, qty: 1, chance: 50 }] });
  log("Hako may stock a Skeletal Key");
  return { applied: true, summary: "Skeletal Key: 50% per Rest, 1,500 z" };
}
