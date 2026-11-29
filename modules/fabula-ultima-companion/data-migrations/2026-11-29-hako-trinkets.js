/**
 * Migration: 2026-11-29-hako-trinkets  (Hako can sell a Magic Mirror / Life Charm)
 * ---------------------------------------------------------------------------
 * User 2026-11-29: at each Rest restock Hako has a 50% chance, each rolled on
 * its own, to bring in one Magic Mirror and one Life Charm (1,000 z), next to
 * the Skeletal Key (2026-11-29-hako-skeletal-key, which runs first).
 *
 * ADD-ONLY: an entry already on her `stocked` list is left as it is.
 */

export const key = "2026-11-29-hako-trinkets";
export const description = "Hako: 50% per Rest each to stock one Magic Mirror / Life Charm (1,000 z).";

const M = "fabula-ultima-companion";
const HAKO = "srAH3OHOoK0tvFih";
const ADD = [
  { id: "1bAmygPgkEEVuGph", price: 1000, qty: 1, chance: 50 },   // Magic Mirror
  { id: "SccgW4PlHy8m6ph5", price: 1000, qty: 1, chance: 50 },   // Life Charm
];

export async function migrate(game, log = () => {}) {
  const hako = game.actors.get(HAKO);
  const state = hako?.flags?.[M]?.shopRoster;
  if (!state) { log("Hako has no roster, skipped"); return { applied: false, summary: "no roster" }; }
  const stocked = Array.isArray(state.stocked) ? foundry.utils.deepClone(state.stocked) : [];
  const add = ADD.filter((e) => !stocked.some((s) => s?.id === e.id));
  const gone = add.filter((e) => !game.items.get(e.id));
  if (gone.length) { log(`world item missing: ${gone.map((e) => e.id).join(", ")}`); return { applied: false, summary: "world item missing" }; }
  if (!add.length) { log("already listed"); return { applied: true, summary: "already listed" }; }
  await hako.update({ [`flags.${M}.shopRoster.stocked`]: [...stocked, ...add] });
  log("Hako may stock a Magic Mirror and a Life Charm");
  return { applied: true, summary: `added ${add.map((e) => game.items.get(e.id).name).join(", ")}` };
}
