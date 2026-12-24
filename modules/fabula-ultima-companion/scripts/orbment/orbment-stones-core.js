// scripts/orbment/orbment-stones-core.js
//
// ORBMENT STONES — the pure rules (no Foundry calls; node-tested in
// orbment-stones.test.mjs, measured by tools/mindscape/bin/orbment-roll-sim.js).
//
// An Orbment Stone is a monster drop that fixes WHICH Orbment an Attune makes
// (a Hunter Stone always makes Hunter). Its choice (species, element, status…)
// and its value are still rolled. Design (user, 2026-12-24):
//   • monster drops only: never sold, no Zenit fee at the Alchemist;
//   • a soldier ALWAYS keeps a chance of dropping nothing; elite rank and above
//     ALWAYS drop a stone;
//   • Jackpot-tier stones come from bosses (champions) only;
//   • the value rolls on the Polished Stone odds; the ceiling stays the rulebook value;
//   • the choice skips the ones the item already carries;
//   • a drop goes to a random party member; no pity counter.
//
// Every number here is a dev knob. Change it here and the game + simulator move.

import { STONES, pickWeighted } from "./orbment-roll-tables.js";

export const STONE_FLAG = "orbStone";        // item flag:  { id: "<orbment id>" }
export const DROP_FLAG = "orbStoneDrop";     // actor flag: false = drops no stones · ["hunter", …] = only these
export const RATE_FLAG = "orbStoneRate";     // actor flag: multiplies a SOLDIER's drop chance (elite+ always drop)

export const STONE_DROP = Object.freeze({
  // Chance per fallen enemy, by its npc_rank. Elite and champion are fixed at 1.
  soldierChance: 0.06,
  soldierMax: 0.95,          // a soldier never reaches a sure drop, whatever its rate flag says
  // Which tier the stone comes from (Common / Uncommon / Rare / Jackpot), by rank.
  // A 0 is a hard "never": a themed list can't sneak a Jackpot stone out of a soldier.
  tiers: Object.freeze({
    soldier: Object.freeze([70, 25, 5, 0]),
    elite: Object.freeze([35, 45, 20, 0]),
    champion: Object.freeze([0, 30, 55, 15]),
  }),
});

// Value odds for a stone roll, keyed by how many value steps the Orbment has.
export const STONE_VALS = STONES.polished.vals;

const RANKS = ["soldier", "elite", "champion"];
export const normRank = (r) => {
  // Some sheets hold a short value ("sol", "cha"): match on the first 3 letters.
  const k = String(r ?? "").toLowerCase().trim().slice(0, 3);
  return (k && RANKS.find((x) => x.startsWith(k))) || "soldier";
};

/** Chance a fallen enemy of `rank` drops a stone (`rate` = its RATE_FLAG, soldiers only). */
export function dropChance(rank, rate = 1) {
  if (normRank(rank) !== "soldier") return 1;
  const m = Number(rate);
  const c = STONE_DROP.soldierChance * (Number.isFinite(m) && m >= 0 ? m : 1);
  return Math.min(STONE_DROP.soldierMax, Math.max(0, c));
}

/**
 * Which stone drops. `pool` = rollable Orbment definitions ({ id, tier }), one
 * per id. `only` = a monster's themed list (ids), or null for the whole pool.
 * Tier first (by rank), then an id uniformly within it. Null when nothing fits.
 */
export function pickStone(rank, pool, { only = null, rng = Math.random } = {}) {
  const r = normRank(rank);
  const allow = Array.isArray(only) && only.length ? new Set(only) : null;
  const cands = (pool ?? []).filter((a) => Number.isInteger(a?.tier) && (!allow || allow.has(a.id)));
  const w = STONE_DROP.tiers[r].map((x, t) => (cands.some((a) => a.tier === t) ? x : 0));
  if (!w.some((x) => x > 0)) return null;
  const tier = pickWeighted(w, rng);
  const inTier = cands.filter((a) => a.tier === tier);
  return inTier[Math.floor(rng() * inTier.length)]?.id ?? null;
}

/**
 * This battle's stone drops.
 * @param {{rank:string, off?:boolean, only?:string[]|null, rate?:number}[]} enemies  one entry per fallen enemy
 * @param {string[]} recipients  party actor ids
 * @param {{id:string, tier:number}[]} pool
 * @returns {{actorId:string, id:string}[]}
 * RNG order per enemy: chance, then tier, then id, then recipient.
 */
export function decideStoneDrops(enemies, recipients, pool, rng = Math.random) {
  const out = [];
  const who = (recipients ?? []).filter(Boolean);
  if (!who.length) return out;
  for (const e of enemies ?? []) {
    if (!e || e.off) continue;
    if (!(rng() < dropChance(e.rank, e.rate ?? 1))) continue;
    const id = pickStone(e.rank, pool, { only: e.only ?? null, rng });
    if (!id) continue;
    out.push({ actorId: who[Math.floor(rng() * who.length)], id });
  }
  return out;
}

/** Fold drops into one line per character and stone: [{ actorId, id, qty }]. */
export function foldDrops(drops) {
  const m = new Map();
  for (const d of drops ?? []) {
    const k = `${d.actorId}|${d.id}`;
    const cur = m.get(k);
    if (cur) cur.qty += 1; else m.set(k, { actorId: d.actorId, id: d.id, qty: 1 });
  }
  return [...m.values()];
}

// ── The stone roll ───────────────────────────────────────────────────────────
// `def` = the Orbment's registry definition. Its results, as "id|param" keys,
// in option order (a "choose two" joins two options with "+", the same shape
// rollAugment and canonicalizeParam use).
export function stoneResults(def) {
  if (!def) return [];
  const opts = (def.param?.options ?? []).map((o) => o.value);
  if (!opts.length) return [`${def.id}|`];
  const pick = Math.max(1, Number(def.param.pick ?? 1) || 1);
  if (pick === 1) return opts.map((v) => `${def.id}|${v}`);
  const out = [];
  const walk = (start, chosen) => {
    if (chosen.length === pick) { out.push(`${def.id}|${chosen.join("+")}`); return; }
    for (let i = start; i < opts.length; i++) walk(i + 1, [...chosen, opts[i]]);
  };
  walk(0, []);
  return out;
}

/** The results this stone can still land on an item, given what it keeps (`taken`). */
export function freeResults(def, taken = []) {
  const t = new Set(taken);
  return stoneResults(def).filter((k) => !t.has(k));
}

/**
 * Can this stone go on a socket? It must be a rollable Orbment for the item's
 * kind, and have a result left after what the item keeps and `others` more
 * copies of the same stone on other sockets of this batch.
 */
export function stoneFits(def, itemKind, taken = [], others = 0) {
  if (!def || !Number.isInteger(def.tier) || def.pending || def.rollable === false) return false;
  if (!(def.appliesTo ?? []).includes(itemKind)) return false;
  return freeResults(def, taken).length > others;
}

/**
 * Roll one socket with a stone: the Orbment is fixed, the choice is drawn among
 * the free results, the value on STONE_VALS. Same return shape as rollAugment,
 * or null when nothing is left.
 */
export function rollWithStone(def, { taken = [], rng = Math.random } = {}) {
  const free = freeResults(def, taken);
  if (!free.length) return null;
  const key = free[Math.floor(rng() * free.length)];
  const param = key.slice(key.indexOf("|") + 1) || null;
  const steps = Array.isArray(def.vals) ? def.vals : null;
  const stepIndex = steps ? pickWeighted(STONE_VALS[steps.length] ?? steps.map(() => 1), rng) : 0;
  return { id: def.id, param, value: steps ? steps[stepIndex] : null, tier: def.tier, stepIndex, stepCount: steps ? steps.length : 1 };
}
