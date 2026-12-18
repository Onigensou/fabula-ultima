/**
 * Tamer (Dark Fantasy Atlas p.64-72) — pure rules. No Foundry access: the store, the battle kinds and the HUD read these.
 * Plan page WPgviRWzzYxhiWC2wKH3uh (r1-r5, every skill + decision approved 2026-12-16: "all approved, go ahead and build").
 *
 * Decisions baked in (pick = the approved option):
 *   tm-attitude  per-monster flag → trait keywords → seeded roll per token
 *   tm-mit       the Angry check reads MIG + WLP (book/world "MIT" is a typo)
 *   tm-price     creature attacks at the book NPC baseline: HR + 5, +10 at Tamer Lv 20+, +15 at 40+, own Attributes
 *   tm-hpcost    Pay is refused when an HP cost would drop the Tamer to 0 HP
 *   tm-spent     a creature spent by Interceptor does not count for All-Out Attack
 *   tm-unleash-lv  Unleash level cap = your level − 20 + SL × 5 (never below the book's SL × 5)
 *   tm-fuse-count  one fusion per rest
 */

export const ATTITUDES = Object.freeze(["eager", "angry", "sneaky", "scared"]);
export const ATT_LABEL = Object.freeze({ eager: "Eager", angry: "Angry", sneaky: "Sneaky", scared: "Scared" });
/** the HUD's attitude colours (approved HUD r2) */
export const ATT_COLOR = Object.freeze({ eager: "#e8a43a", angry: "#e0574c", sneaky: "#a77ae6", scared: "#5fb2e0" });
/** the negotiation check pair per attitude (tm-mit: Angry = MIG + WLP) */
export const PAIR = Object.freeze({ eager: ["DEX", "INS"], angry: ["MIG", "WLP"], sneaky: ["INS", "WLP"], scared: ["DEX", "WLP"] });
/** the price per attitude: 1d6 × mult of res (× 2 for an elite) */
export const COST = Object.freeze({ eager: { res: "mp", mult: 5, label: "Mind Points" }, angry: { res: "hp", mult: 5, label: "Hit Points" },
  sneaky: { res: "zenit", mult: 50, label: "zenit" }, scared: { res: "ip", mult: 1, label: "Inventory Points" } });

// trait keyword → attitude (book: "Playful, excitable, fast" / "Tough, destructive, hungry" / "Clever, curious, silent" / "Wary, cold, defensive")
export const KEYWORDS = Object.freeze({
  eager: ["playful", "excitable", "fast", "cheerful", "hyper", "energetic", "loud", "eager", "bubbly", "restless", "mischievous", "friendly", "reckless", "impulsive", "swift", "quick", "joyful", "curious-but-loud"],
  angry: ["tough", "destructive", "hungry", "aggressive", "brutal", "proud", "savage", "furious", "wrathful", "violent", "territorial", "ferocious", "bloodthirsty", "angry", "hot-headed", "relentless", "cruel", "vicious", "rage"],
  sneaky: ["clever", "curious", "silent", "cunning", "patient", "vain", "sly", "deceitful", "greedy", "sneaky", "scheming", "manipulative", "devious", "collects", "trickster", "secretive", "calculating", "smug"],
  scared: ["wary", "cold", "defensive", "timid", "lonely", "cautious", "shy", "fearful", "nervous", "skittish", "cowardly", "scared", "reclusive", "aloof", "hesitant", "anxious", "guarded"],
});

export const BASE_SPECIES = Object.freeze(["demon", "elemental", "monster", "undead"]);
export const EXTRA_SPECIES = Object.freeze(["beast", "construct", "plant"]);
export const ELEMENTS = Object.freeze(["physical", "air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"]);
/** element → the CSB affinity slot (affinity_1..9) */
export const AFF_SLOT = Object.freeze({ physical: 1, air: 2, bolt: 3, dark: 4, earth: 5, fire: 6, ice: 7, light: 8, poison: 9 });
export const EL_LABEL = Object.freeze({ physical: "Physical", air: "Air", bolt: "Bolt", dark: "Dark", earth: "Earth", fire: "Fire", ice: "Ice", light: "Light", poison: "Poison" });

const norm = (s) => String(s ?? "").trim().toLowerCase();
export const normSpecies = (s) => norm(s).replace(/s$/, "");
export const normRank = (r) => { const s = norm(r); return /elite/.test(s) ? "elite" : /champion/.test(s) ? "champion" : s || "soldier"; };
export const normElement = (e) => { const s = norm(e).replace(/lightning|thunder|electric/, "bolt").replace(/wind/, "air");
  return ELEMENTS.includes(s) ? s : null; };

/** a small stable hash → [0, 1) (seeded attitude per token, so two of the same monster can differ) */
export function seeded(str) {
  let h = 2166136261 >>> 0; const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** traits → attitude by keyword votes (null = no keyword hit). Ties go to the first trait that hit. */
export function attitudeFromTraits(traits) {
  const words = String(traits ?? "").toLowerCase().split(/[^a-z-]+/).filter(Boolean);
  const votes = { eager: 0, angry: 0, sneaky: 0, scared: 0 }; let first = null;
  for (const w of words) for (const a of ATTITUDES) if (KEYWORDS[a].some((k) => w === k || (k.length > 4 && w.startsWith(k)))) { votes[a]++; first ??= a; }
  const best = Math.max(...Object.values(votes));
  if (!best) return null;
  const top = ATTITUDES.filter((a) => votes[a] === best);
  return top.length === 1 ? top[0] : (top.includes(first) ? first : top[0]);
}
/** tm-attitude: flag → traits → seeded roll. → { attitude, why: "flag"|"traits"|"roll" } */
export function attitudeOf({ flag = null, traits = "", seed = "" } = {}) {
  const f = norm(flag);
  if (ATTITUDES.includes(f)) return { attitude: f, why: "flag" };
  const t = attitudeFromTraits(traits);
  if (t) return { attitude: t, why: "traits" };
  return { attitude: ATTITUDES[Math.min(3, Math.floor(seeded(seed) * 4))], why: "roll" };
}
/** the negotiation DL: 10 + creature level − your level, min 7 */
export const negotiationDL = (creatureLevel, tamerLevel) => Math.max(7, 10 + (Number(creatureLevel) || 0) - (Number(tamerLevel) || 0));

/**
 * Can the Tamer negotiate with this creature?
 * c: { species, rank, level, never, unleashed, summon, isBoss, isVillain, defeated, side }
 * t: { elite (Elite Recruitment), extra: ["beast"...] (Expanded Party picks), negotiate (SL) }
 * → { ok, reason }
 */
export function canNegotiate(c = {}, t = {}) {
  if (!t.negotiate) return { ok: false, reason: "You don't know Negotiate." };
  if (c.defeated) return { ok: false, reason: "It is out of the fight." };
  if (c.never) return { ok: false, reason: "This one will never listen." };
  if (c.unleashed) return { ok: false, reason: "It answered your Unleash this scene: it's already doing you a favor." };
  if (c.summon) return { ok: false, reason: "A summoned creature can't be recruited." };
  if (c.isVillain) return { ok: false, reason: "Villains don't negotiate." };
  const rank = normRank(c.rank);
  if (rank === "champion" || c.isBoss) return { ok: false, reason: "Champions can't be recruited." };
  if (rank === "elite" && !t.elite) return { ok: false, reason: "Elite creatures need Elite Recruitment." };
  if (rank !== "soldier" && rank !== "elite") return { ok: false, reason: "Only soldier-rank creatures can be recruited." };
  const sp = normSpecies(c.species);
  const allowed = [...BASE_SPECIES, ...(t.extra ?? []).map(normSpecies)];
  if (!allowed.includes(sp)) return { ok: false, reason: `You can't negotiate with the ${sp || "unknown"} Species.` };
  return { ok: true, reason: null };
}

/** Negotiation Clock sections for one check (clock rule: 1, +1 at margin 3+, +2 at margin 6+; a crit spends its opportunity for +2) */
export function talkSections({ total, dl, crit = false, fumble = false } = {}) {
  if (fumble) return 0;
  const t = Number(total) || 0, d = Number(dl) || 0;
  if (!crit && t < d) return 0;
  const m = Math.abs(t - d);
  return 1 + (m >= 6 ? 2 : m >= 3 ? 1 : 0) + (crit ? 2 : 0);
}
export const TALK_SECTIONS = 4;
// Negotiate r3: which answer to each attitude's 2 questions is in tune (+2); the other clashes (−2). Mirrors TN_LINES[att].q[i].fit
// (class-design/dark-low-classes/anim/tamer-talk.js = moves/dl/tamer-talk.js); test/tamer-dry.js checks they agree.
export const TALK_FIT = Object.freeze({ eager: [0, 0], angry: [0, 1], sneaky: [1, 0], scared: [1, 0] });

/** the price: 1d6 × mult (× 2 elite). → { res, amount, die, label } */
export function priceOf(attitude, die, { elite = false } = {}) {
  const c = COST[attitude] ?? COST.eager, d = Math.max(1, Math.min(6, Number(die) || 1));
  return { res: c.res, amount: d * c.mult * (elite ? 2 : 1), die: d, label: c.label, elite: !!elite };
}
/** can the Tamer pay? have: { hp, mp, ip, zenit } → { ok, reason } (tm-hpcost: never into 0 HP) */
export function canPay(price, have = {}) {
  const v = Number(have[price.res] ?? 0) || 0;
  if (price.res === "hp") return v > price.amount ? { ok: true } : { ok: false, reason: `Paying ${price.amount} HP would drop you to 0.` };
  return v >= price.amount ? { ok: true } : { ok: false, reason: `You have ${v} ${price.label}; it wants ${price.amount}.` };
}

// ── the stock ────────────────────────────────────────────────────────────
export const slotsOf = (c) => (normRank(c?.rank) === "elite" ? 2 : 1);
export const usedSlots = (creatures) => (creatures ?? []).reduce((n, c) => n + slotsOf(c), 0);
/** cap = Negotiate SL + Expanded Party takes */
export const capOf = ({ negotiate = 0, expanded = 0 } = {}) => Math.max(0, (Number(negotiate) || 0) + (Number(expanded) || 0));
/** room for c after releasing `release` keys */
export function roomFor(creatures, c, cap, release = []) {
  const keep = (creatures ?? []).filter((x) => !release.includes(x.key));
  return usedSlots(keep) + slotsOf(c) <= cap;
}
export const isSpent = (c, sceneKey = null) => !!(c?.spent && (!sceneKey || c.spent === sceneKey));
/** All-Out Attack: creatures that still count (tm-spent: spent ones don't; an elite counts once) */
export const countable = (creatures, sceneKey = null) => (creatures ?? []).filter((c) => !isSpent(c, sceneKey));
export const attitudesCount = (creatures, sceneKey = null) => new Set(countable(creatures, sceneKey).map((c) => c.attitude).filter(Boolean)).size;
export function attitudeMax(creatures, sceneKey = null) {
  const n = {}; for (const c of countable(creatures, sceneKey)) if (c.attitude) n[c.attitude] = (n[c.attitude] ?? 0) + 1;
  return Math.max(0, ...Object.values(n));
}
export const allOutAccuracy = (creatures, sceneKey) => attitudesCount(creatures, sceneKey);
export const allOutDamage = (creatures, sceneKey) => 2 * attitudeMax(creatures, sceneKey);

/** affinities → the element lists a recruit may keep (never IM / AB) */
export function affinityChoices(aff = {}) {
  const rs = [], vu = [];
  for (const e of ELEMENTS) { const v = String(aff[e] ?? "").toUpperCase(); if (v === "RS") rs.push(e); else if (v === "VU") vu.push(e); }
  return { rs, vu };
}
/** a creature's affinities from CSB props affinity_1..9 */
export function affinitiesFromProps(p = {}) { const out = {}; for (const e of ELEMENTS) out[e] = String(p[`affinity_${AFF_SLOT[e]}`] ?? "NA").toUpperCase(); return out; }

/** tm-price: the creature attack's damage bonus (book NPC baseline by the Tamer's level) */
export const creatureDamageBonus = (tamerLevel) => 5 + ((Number(tamerLevel) || 0) >= 20 ? 5 : 0) + ((Number(tamerLevel) || 0) >= 40 ? 5 : 0);
export const CREATURE_ATTACK_MP = 10;

/** Interceptor: SL × 4, doubled when the creature resists the incoming element */
export const interceptAmount = (sl, creature, element) => (Number(sl) || 0) * 4 * (creature?.rs && normElement(element) === creature.rs ? 2 : 1);

/** a fresh key for a stock entry */
export const newKey = (rand = Math.random) => "c" + Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0");

/**
 * Hybridization: one new creature from two. opts: { parent: 0|1 (attitude + RS/VU), attacks: [[i, j] pairs: parent index, attack index],
 * name, eliteRecruitment, key }. Max 2 attacks (3 when Elite Recruitment and an elite parent: the result is elite too).
 * → { ok, creature, reason }
 */
export function fuse(a, b, { parent = 0, attacks = [], name = "", eliteRecruitment = false, key = null } = {}) {
  if (!a || !b || a.key === b.key) return { ok: false, reason: "Pick two different creatures." };
  const P = parent === 1 ? b : a;
  const elite = !!eliteRecruitment && (slotsOf(a) === 2 || slotsOf(b) === 2);
  const max = elite ? 3 : 2;
  const pool = [a, b];
  const picked = [];
  for (const [pi, ai] of attacks) { const at = pool[pi]?.attacks?.[ai]; if (at && !picked.includes(at)) picked.push(at); }
  if (!picked.length) return { ok: false, reason: "Pick at least one attack." };
  if (picked.length > max) return { ok: false, reason: `Up to ${max} attacks.` };
  const nm = String(name ?? "").trim() || defaultFuseName(a, b);
  return { ok: true, creature: {
    key: key ?? newKey(), name: nm.slice(0, 40), species: P.species, rank: elite ? "elite" : "soldier", level: Math.max(Number(a.level) || 0, Number(b.level) || 0),
    attitude: P.attitude, rs: P.rs ?? null, vu: P.vu ?? null, attacks: picked.map((x) => ({ ...x })), img: P.img ?? null, battler: P.battler ?? null,
    sourceUuid: P.sourceUuid ?? null, spent: null, from: [a.name, b.name], source: "fusion",
  } };
}
/** default fused name: the first half of one + the second half of the other (tm-name: pre-filled, the player edits it) */
export function defaultFuseName(a, b) {
  const x = String(a?.name ?? "").split(/\s+/)[0] || "Chim", y = String(b?.name ?? "").split(/\s+/).pop() || "era";
  const h1 = x.slice(0, Math.max(2, Math.ceil(x.length / 2))), h2 = y.slice(Math.floor(y.length / 2));
  const s = (h1 + h2.toLowerCase()).replace(/[^A-Za-z' -]/g, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Unleash: the level cap (tm-unleash-lv) */
export const unleashCap = (tamerLevel, sl) => Math.max((Number(sl) || 0) * 5, (Number(tamerLevel) || 0) - 20 + (Number(sl) || 0) * 5);
/** Unleash: eligible bestiary entry? e: { species, rank, level, never, isBoss, isVillain } */
export function unleashEligible(e, cap) {
  if (!e || e.never || e.isBoss || e.isVillain) return false;
  if (normRank(e.rank) !== "soldier") return false;
  if (!BASE_SPECIES.includes(normSpecies(e.species))) return false;
  const lv = Number(e.level) || 0;
  return lv > 0 && lv <= cap;
}
/** Unleash ritual: fixed Medium potency, Individual area (tm-unleash-cost) */
export const UNLEASH_RITUAL = Object.freeze({ potency: "medium", area: "individual", mp: 30, dl: 10 });

/** the creature's lines (anim TM_LINES, editable): the HUD log shows them too */
export const OUTCOMES = Object.freeze({ PASS: "recruit", FAIL: "refuse", FUMBLE: "angry" });
export const verdictOf = ({ sections, fumble }) => (fumble ? "angry" : sections > 0 ? "recruit" : "refuse");
