/**
 * Merchant (Natural Fantasy Atlas) — the pure rules. No Foundry here (merchant-store.js is the Foundry side).
 *   Trade Points (TP): cap SL(Winds of Trade) + 3; a new Merchant starts with 2.
 *   Prosperity (For a Better Future): per settlement, starts at 0, no upper limit.
 */
export const MODULE_ID = "fabula-ultima-companion";
export const FLAG = "merchant";

/** The state on the actor flag, always in this shape. */
export function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const towns = {};
  for (const [k, v] of Object.entries(r.towns ?? {})) {
    const key = townKey(k);
    if (!key) continue;
    towns[key] = { name: String(v?.name ?? k), prosperity: Math.max(0, Math.trunc(Number(v?.prosperity) || 0)) };
  }
  return {
    tp: Math.max(0, Math.trunc(Number(r.tp) || 0)),
    started: r.started === true,
    treasureUsed: r.treasureUsed === true,   // Real Treasure: reset when a new session starts
    towns,
    log: Array.isArray(r.log) ? r.log.slice(-12) : [],
  };
}

export const capOf = (windsSl) => (windsSl > 0 ? windsSl + 3 : 0);

/** Gain n TP under the cap. → { state, got, lost } */
export function gain(st, n, cap) {
  const s = normalize(st);
  const want = Math.max(0, Math.trunc(Number(n) || 0));
  const room = Math.max(0, cap - s.tp);
  const got = Math.min(want, room);
  s.tp += got;
  return { state: s, got, lost: want - got };
}

/** Spend n TP. → { ok, state } */
export function spend(st, n) {
  const s = normalize(st);
  const k = Math.max(0, Math.trunc(Number(n) || 0));
  if (s.tp < k) return { ok: false, state: s };
  s.tp -= k;
  return { ok: true, state: s };
}

/** "Fort Hollow" → "forthollow" (the settlement key). */
export function townKey(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function donate(st, name, amount) {
  const s = normalize(st);
  const key = townKey(name);
  if (!key) return { ok: false, state: s };
  const t = s.towns[key] ?? { name: String(name).trim(), prosperity: 0 };
  t.prosperity += Math.max(0, Math.trunc(Number(amount) || 0));
  s.towns[key] = t;
  return { ok: true, state: s, town: t };
}

/** What a settlement's prosperity unlocks (For a Better Future). */
export function perks(prosperity) {
  const p = Number(prosperity) || 0;
  return { half: p >= 10, freeRest: p >= 15, travelD8: p >= 15, villainUp: p >= 20 };
}
export const PERK_TEXT = [
  [10, "Costs in zenit are halved."],
  [15, "Rest for free. Travel rolls here never use a die bigger than d8."],
  [20, "A Villain here spends twice the Ultima Points."],
];

/** Expiration Date: half your level + SL × 10; halved when it hits 2 or more creatures. */
export function expiredDamage(level, sl, targets) {
  const base = Math.floor((Number(level) || 0) / 2) + (Number(sl) || 0) * 10;
  return (Number(targets) || 1) >= 2 ? Math.floor(base / 2) : base;
}

/** Power Nap: HP and MP recovered = 20 + half your level. */
export const napRecovery = (level) => 20 + Math.floor((Number(level) || 0) / 2);

/** I've Heard of It!: + SL × 2. */
export const heardBonus = (sl) => (Number(sl) || 0) * 2;

/** Private Stock covers an IP spend of SL + 2 or less. */
export const stockCovers = (sl, ip) => sl > 0 && ip > 0 && ip <= sl + 2;

/** Find an item: worth level × 30 zenit or less. */
export const findBudget = (level) => (Number(level) || 0) * 30;
