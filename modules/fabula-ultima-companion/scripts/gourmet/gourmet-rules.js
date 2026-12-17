/**
 * Gourmet — the rules, as pure functions (no Foundry). Book: Natural Fantasy Atlas p.149-153 (Cooking, Knife and Fork,
 * Made with Love, Salt and Pepper, Traveling Cook), p.161 (All You Can Eat), p.167-168 (Specialty of the House).
 * Approved on the Gourmet tuning page r1-r2 (2026-12-13): https://claude.ai/artifact/KiUswckd5S1Z7wLcCH1Jct
 * ---------------------------------------------------------------------------
 * The page's Kitchen sandbox ran these same tables (class-design/gourmet/kitchen.js); keep the two in step.
 *
 * State, on the actor: flags["fabula-ultima-companion"].gourmet = {
 *   v: 1,
 *   pantry: { bitter, salty, sour, sweet, umami, pick },        // counts; pick = a 6 on the taste die, waiting for a taste
 *   book:   { "bitter+sweet": { roll: 1-12, pick: "Dazed" | "fire" | "Might" | "" } },   // the Cookbook, 15 pairs
 *   dishes: [ { id, tastes: [...], name, icon, side } ],        // saved dishes (r2: name + food icon; r4: side = the battle menu tab, "serve" | "strike")
 *   house:  { tastes: [3], effects: [3 ids], type: "light" | "dark" } | null,   // Specialty of the House
 *   started: true,                                              // the first-learn 10 ingredients were given
 *   ayce:   { scene: "<combat or scene id>" } | null            // All You Can Eat used in this scene
 * }
 * Decisions (page r2): ingredients live in the Pantry as taste counts, bag items can be put in (one way); a 6 waits as
 * a Pick; 10 random on the first learn at any level; Strike = the normal attack card at damage 0.
 */

export const MODULE_ID = "fabula-ultima-companion";
export const FLAG = "gourmet";

export const TASTES = Object.freeze(["bitter", "salty", "sour", "sweet", "umami"]);
export const TNAME = Object.freeze({ bitter: "Bitter", salty: "Salty", sour: "Sour", sweet: "Sweet", umami: "Umami" });
/** Damage types a delicacy can name (book: air, bolt, earth, fire, ice, poison). */
export const TYPES = Object.freeze(["air", "bolt", "earth", "fire", "ice", "poison"]);
/** Attribute picks for effect 11, as the book names them; ATTR_KEY = the sheet's short key. */
export const ATTRS = Object.freeze(["Dexterity", "Insight", "Might", "Willpower"]);
export const ATTR_KEY = Object.freeze({ Dexterity: "dex", Insight: "ins", Might: "mig", Willpower: "wlp" });
export const CURABLE = Object.freeze(["Dazed", "Enraged", "Poisoned", "Shaken", "Slow", "Weak"]);
export const INFLICTABLE = Object.freeze(["Dazed", "Shaken", "Slow", "Weak"]);

/**
 * The d12 table. choice = the list the player picks from when the pair is found (null = no choice).
 * conflict = only applies in a conflict. one = at most one effect of this kind per delicacy.
 */
export const D12 = Object.freeze({
  1: { name: "Cure", choice: CURABLE, conflict: false },
  2: { name: "Inflict", choice: INFLICTABLE, conflict: false },
  3: { name: "Restore HP", choice: null, conflict: false },
  4: { name: "Restore MP", choice: null, conflict: false },
  5: { name: "Damage", choice: TYPES, conflict: true, one: true },
  6: { name: "Marinate", choice: TYPES, conflict: true },
  7: { name: "No Guard", choice: null, conflict: true },
  8: { name: "No Spell", choice: null, conflict: true },
  9: { name: "No Skill", choice: null, conflict: true },
  10: { name: "Resist", choice: TYPES, conflict: true },
  11: { name: "Attribute up", choice: ATTRS, conflict: true },
  12: { name: "Season", choice: TYPES, conflict: true, one: true },
});

/** Specialty of the House: 10 options, 3 chosen when the Heroic is learned. sType = the House's Light or Dark. */
export const SPECIALTY = Object.freeze([
  { id: "sdmg", text: (o) => `Deals ${o.lv >= 30 ? 30 : 20} ${o.sType} damage` },
  { id: "sseason", text: (o) => `Next turn, all damage they deal becomes ${o.sType}` },
  { id: "sdispel", text: () => "Ends their spells with a Scene duration" },
  { id: "staunt", text: () => "Their next attack or offensive spell must include you" },
  { id: "senrage", text: () => "Inflicts Enraged" },
  { id: "spoison", text: () => "Inflicts Poisoned" },
  { id: "sheal", text: (o) => { const n = o.lv >= 30 ? 40 : 30; return `Restores ${n} HP and ${n} MP`; } },
  { id: "scure1", text: () => "Cures one status of their choice" },
  { id: "scure3", text: () => "Cures Dazed, Enraged and Shaken" },
  { id: "scure3b", text: () => "Cures Poisoned, Slow and Weak" },
]);
export const SPECIALTY_IDS = Object.freeze(SPECIALTY.map((s) => s.id));

// ── State ───────────────────────────────────────────────────────────────────
export function emptyState() {
  return { v: 1, pantry: { bitter: 0, salty: 0, sour: 0, sweet: 0, umami: 0, pick: 0 }, book: {}, dishes: [], house: null, started: false, ayce: null, last: null };
}
const nat = (n) => { const x = Math.floor(Number(n)); return Number.isFinite(x) && x > 0 ? x : 0; };
const isTaste = (t) => TASTES.includes(t);

/** A clean copy of whatever is stored (missing / damaged fields fall back to empty). Never mutates the input. */
export function normalize(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== "object") return st;
  for (const k of [...TASTES, "pick"]) st.pantry[k] = nat(raw.pantry?.[k]);
  for (const [k, e] of Object.entries(raw.book ?? {})) {
    const parts = String(k).split("+");
    const roll = Math.floor(Number(e?.roll));
    if (parts.length !== 2 || !parts.every(isTaste) || !(roll >= 1 && roll <= 12)) continue;
    const d = D12[roll];
    const pick = d.choice ? String(e?.pick ?? "") : "";
    if (d.choice && !d.choice.includes(pick)) continue;
    st.book[pairKey(parts[0], parts[1])] = { roll, pick };
  }
  st.dishes = (Array.isArray(raw.dishes) ? raw.dishes : [])
    .filter((d) => d && Array.isArray(d.tastes) && d.tastes.length >= 2 && d.tastes.length <= 4 && d.tastes.every(isTaste))
    .map((d) => ({ id: String(d.id || ""), tastes: sortTastes(d.tastes), name: String(d.name ?? "").slice(0, 40) || autoName(d.tastes), icon: String(d.icon ?? ""), side: d.side === "strike" ? "strike" : d.side === "serve" ? "serve" : "" }))
    .filter((d) => d.id);
  const h = raw.house;
  if (h && Array.isArray(h.tastes) && Array.isArray(h.effects)) {
    const tastes = [...new Set(h.tastes.filter(isTaste))];
    const effects = [...new Set(h.effects.filter((x) => SPECIALTY_IDS.includes(x)))];
    if (tastes.length === 3 && effects.length === 3) st.house = { tastes: sortTastes(tastes), effects, type: h.type === "dark" ? "dark" : "light" };
  }
  st.started = !!raw.started;
  st.ayce = raw.ayce && raw.ayce.scene ? { scene: String(raw.ayce.scene) } : null;
  // The last unsaved cook (the Class page offers Save as dish on it).
  const lt = Array.isArray(raw.last?.tastes) ? raw.last.tastes.filter(isTaste) : [];
  st.last = lt.length >= 2 && lt.length <= 4 ? { tastes: sortTastes(lt) } : null;
  return st;
}

/** Book: you can carry up to 10 + (SL × 5) ingredients. */
export const capOf = (sl) => 10 + 5 * nat(sl);
/** Everything held: the five jars and the Picks. */
export const heldOf = (st) => TASTES.reduce((n, t) => n + nat(st.pantry[t]), 0) + nat(st.pantry.pick);

/** The taste die: 1 Bitter, 2 Salty, 3 Sour, 4 Sweet, 5 Umami, 6 = your choice (kept as a Pick). */
export function rollTaste(rng = Math.random) {
  const r = 1 + Math.floor(rng() * 6);
  return r === 6 ? "pick" : TASTES[r - 1];
}

/**
 * Gain n random ingredients, up to the cap (the rest are lost: the book says you can't carry more).
 * @returns {{ state, got: string[], lost: number }} got = tastes and "pick", in order.
 */
export function gain(state, n, cap, rng = Math.random) {
  const st = normalize(state);
  const got = []; let lost = 0;
  for (let i = 0; i < nat(n); i++) {
    if (heldOf(st) >= cap) { lost++; continue; }
    const t = rollTaste(rng);
    st.pantry[t]++; got.push(t);
  }
  return { state: st, got, lost };
}

/** Turn one Pick into a taste. */
export function setPick(state, taste) {
  const st = normalize(state);
  if (!isTaste(taste) || st.pantry.pick < 1) return { state: st, ok: false };
  st.pantry.pick--; st.pantry[taste]++;
  return { state: st, ok: true };
}

/** Put bag ingredients of one taste into the Pantry (one way). Returns how many fit under the cap. */
export function putFromBag(state, taste, n, cap) {
  const st = normalize(state);
  if (!isTaste(taste)) return { state: st, added: 0 };
  const room = Math.max(0, cap - heldOf(st));
  const added = Math.min(nat(n), room);
  st.pantry[taste] += added;
  return { state: st, added };
}

// ── Pairs and the Cookbook ──────────────────────────────────────────────────
export const sortTastes = (list) => [...list].sort((a, b) => TASTES.indexOf(a) - TASTES.indexOf(b));
export function pairKey(a, b) { return sortTastes([a, b]).join("+"); }
export function allPairs() { const o = []; for (let i = 0; i < 5; i++) for (let j = i; j < 5; j++) o.push(pairKey(TASTES[i], TASTES[j])); return o; }
/** Every pair of the chosen ingredients, counted once (2 = 1 pair, 3 = up to 3, 4 = up to 6). Same taste twice is a pair. */
export function pairsOf(list) {
  const seen = new Set(), out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const k = pairKey(list[i], list[j]); if (!seen.has(k)) { seen.add(k); out.push(k); }
  }
  return out;
}
export const sig = (e) => `${e.roll}:${e.pick || ""}`;
/** Choices still free for a roll: no two pairs may share an effect (book: reroll if impossible). */
export function freeChoices(book, roll) {
  const used = new Set(Object.values(book ?? {}).map(sig));
  const d = D12[roll];
  if (!d) return [];
  if (!d.choice) return used.has(`${roll}:`) ? [] : [""];
  return d.choice.filter((c) => !used.has(`${roll}:${c}`));
}
/** Roll the d12 for a new pair, rerolling while every option of the result is taken. */
export function rollNew(book, rng = Math.random) {
  for (let tries = 0; tries < 200; tries++) {
    const roll = 1 + Math.floor(rng() * 12), free = freeChoices(book, roll);
    if (free.length) return { roll, free, rerolls: tries };
  }
  return null;
}
/** Write a found pair into the Cookbook (validated: the pick must still be free). */
export function learnPair(state, key, roll, pick) {
  const st = normalize(state);
  const [a, b] = String(key).split("+");
  if (!isTaste(a) || !isTaste(b) || st.book[pairKey(a, b)]) return { state: st, ok: false, reason: "pair" };
  if (!freeChoices(st.book, roll).includes(D12[roll]?.choice ? pick : "")) return { state: st, ok: false, reason: "taken" };
  st.book[pairKey(a, b)] = { roll, pick: D12[roll].choice ? pick : "" };
  return { state: st, ok: true };
}

export function effectText(e, lv) {
  const hi = lv >= 30;
  switch (e?.roll) {
    case 1: return `Cures ${e.pick}`;
    case 2: return `Inflicts ${e.pick}`;
    case 3: return `Restores ${hi ? 50 : 40} HP`;
    case 4: return `Restores ${hi ? 50 : 40} MP`;
    case 5: return `Deals ${hi ? 30 : 20} ${e.pick} damage`;
    case 6: return `Takes +5 damage from ${e.pick} until the end of your next turn`;
    case 7: return "Can't Guard on their next turn";
    case 8: return "Can't cast Spells on their next turn";
    case 9: return "Can't use Skills on their next turn";
    case 10: return `Resists ${e.pick} until the end of your next turn`;
    case 11: return `${e.pick} +1 die size until the end of your next turn`;
    case 12: return `Next turn, all damage they deal becomes ${e.pick}`;
  }
  return "";
}

/**
 * An effect as data for the engine (gourmet-effects.js runs it). lv = the Gourmet's level (the 30+ step).
 * Kinds: cure, inflict, hp, mp, damage, marinate, noGuard, noSpell, noSkill, resist, attr, season.
 */
export function effectSpec(e, lv) {
  const hi = lv >= 30;
  switch (e?.roll) {
    case 1: return { kind: "cure", statuses: [e.pick] };
    case 2: return { kind: "inflict", status: e.pick };
    case 3: return { kind: "hp", amount: hi ? 50 : 40 };
    case 4: return { kind: "mp", amount: hi ? 50 : 40 };
    case 5: return { kind: "damage", type: e.pick, amount: hi ? 30 : 20 };
    case 6: return { kind: "marinate", type: e.pick, amount: 5 };
    case 7: return { kind: "noGuard" };
    case 8: return { kind: "noSpell" };
    case 9: return { kind: "noSkill" };
    case 10: return { kind: "resist", type: e.pick };
    case 11: return { kind: "attr", attr: ATTR_KEY[e.pick] };
    case 12: return { kind: "season", type: e.pick };
  }
  return null;
}
/** A House effect as engine data. type = the House's "light" | "dark". */
export function specialtySpec(id, lv, type) {
  const hi = lv >= 30;
  switch (id) {
    case "sdmg": return { kind: "damage", type, amount: hi ? 30 : 20 };
    case "sseason": return { kind: "season", type };
    case "sdispel": return { kind: "dispelScene" };
    case "staunt": return { kind: "taunt" };
    case "senrage": return { kind: "inflict", status: "Enraged" };
    case "spoison": return { kind: "inflict", status: "Poisoned" };
    case "sheal": return { kind: "hpmp", amount: hi ? 40 : 30 };
    case "scure1": return { kind: "cureOne", statuses: [...CURABLE] };
    case "scure3": return { kind: "cure", statuses: ["Dazed", "Enraged", "Shaken"] };
    case "scure3b": return { kind: "cure", statuses: ["Poisoned", "Slow", "Weak"] };
  }
  return null;
}
export const specialtyText = (id, lv, type) => SPECIALTY.find((s) => s.id === id)?.text({ lv, sType: type === "dark" ? "Dark" : "Light" }) ?? "";

// ── A cook ──────────────────────────────────────────────────────────────────
/**
 * What a cook would do, and whether it is allowed. Pure: nothing changes.
 * @param {object} o
 *   state       the Gourmet's state
 *   counter     tastes put on the counter, as taken from the jars (2-3, or 4 with All You Can Eat)
 *   src         per counter slot: null = a Pantry taste, { id } = a bag material (gourmet-mats.js; the GM checks the items)
 *   season      { i, to } | null — Salt and Pepper: counter[i] counts as `to` (2 IP)
 *   order       pair keys in the player's order (missing ones go last)
 *   off         { [pairKey]: true } effects left out (the book: forgo, the same way for all targets)
 *   spec        true = use Specialty of the House instead of the pair effects
 *   specOn      { [id]: false } House effects left out
 *   skills      { cooking, knife, love, salt, ayce, specialty } — levels (0 = not learned)
 *   lv          the Gourmet's level
 *   conflict    in a conflict (effects 5-12 and the Specialty need one)
 *   mode        "serve" | "strike"
 *   knife       Strike deals normal damage (Knife and Fork, 2 ingredients or fewer)
 *   extra       Made with Love: extra allies (10 MP each)
 *   ip, mp      what the Gourmet has (for the cost check)
 *   sceneKey    the current scene/combat id (All You Can Eat once per scene)
 * @returns {{ ok, errors: string[], tastes, pairs, unknown, active, house, cost: { ingredients, ip, mp }, ayce: boolean }}
 */
export function planCook(o) {
  const st = normalize(o.state);
  const sk = o.skills ?? {};
  const counter = Array.isArray(o.counter) ? o.counter.filter(isTaste) : [];
  const errors = [];
  const n = counter.length;
  const ayceReady = nat(sk.ayce) > 0 && !(st.ayce && st.ayce.scene && st.ayce.scene === o.sceneKey);
  const max = ayceReady ? 4 : 3;
  if (nat(sk.cooking) < 1) errors.push("Cooking is not learned.");
  if (n < 2) errors.push("Put 2 or 3 ingredients on the counter.");
  if (n > max) errors.push(n === 4 ? "All You Can Eat is used for this scene." : "Too many ingredients.");
  // the jars must hold what is on the counter
  const need = {};
  const src = Array.isArray(o.src) ? o.src : [];
  counter.forEach((t, i) => { if (!src[i]) need[t] = (need[t] || 0) + 1; });
  for (const t of Object.keys(need)) if (st.pantry[t] < need[t]) errors.push(`Not enough ${TNAME[t]}.`);
  // Salt and Pepper
  let season = null;
  if (o.season && Number.isInteger(o.season.i) && counter[o.season.i] && isTaste(o.season.to) && o.season.to !== counter[o.season.i]) {
    if (!sk.salt) errors.push("Salt and Pepper is not learned.");
    else season = { i: o.season.i, to: o.season.to };
  }
  const tastes = counter.map((t, i) => (season && season.i === i ? season.to : t));
  const ip = season ? 2 : 0;
  // modes
  const mode = o.mode === "strike" ? "strike" : "serve";
  const knife = mode === "strike" && !!o.knife;
  if (knife && !nat(sk.knife)) errors.push("Knife and Fork is not learned.");
  if (knife && n > 2) errors.push("Knife and Fork needs 2 ingredients or fewer.");
  const extra = mode === "serve" ? nat(o.extra) : 0;
  if (extra > nat(sk.love)) errors.push(`Made with Love allows ${nat(sk.love)} more.`);
  const mp = extra * 10;
  if (ip && nat(o.ip) < ip) errors.push("Not enough IP.");
  if (mp && nat(o.mp) < mp) errors.push("Not enough MP.");
  // pairs, in the player's order
  const found = pairsOf(tastes);
  const order = Array.isArray(o.order) ? o.order.filter((k) => found.includes(k)) : [];
  const pairs = [...order, ...found.filter((k) => !order.includes(k))];
  const unknown = pairs.filter((k) => !st.book[k]);
  // Specialty of the House: exactly the 3 House tastes, in a conflict
  const houseReady = !!st.house && nat(sk.specialty) > 0 && !!o.conflict && n === 3 && new Set(tastes).size === 3 && tastes.every((t) => st.house.tastes.includes(t));
  const useHouse = !!o.spec && houseReady;
  if (o.spec && !houseReady) errors.push("Specialty of the House needs its 3 tastes, in a conflict.");
  const active = [];
  if (!useHouse) {
    const seenOne = {};
    for (const k of pairs) {
      const e = st.book[k];
      if (!e) continue;
      const d = D12[e.roll];
      let why = "";
      if (o.off?.[k]) why = "left out";
      else if (!o.conflict && d.conflict) why = "only in a conflict";
      else if (d.one && seenOne[e.roll]) why = e.roll === 5 ? "only one damage effect" : "only one damage-type effect";
      if (!why && d.one) seenOne[e.roll] = 1;
      active.push({ k, e, why, text: effectText(e, o.lv), spec: effectSpec(e, o.lv) });
    }
  }
  const house = useHouse ? st.house.effects.filter((id) => o.specOn?.[id] !== false).map((id) => ({ id, text: specialtyText(id, o.lv, st.house.type), spec: specialtySpec(id, o.lv, st.house.type) })) : [];
  return { ok: errors.length === 0, errors, tastes, season, pairs, unknown, active, house, houseReady, useHouse, mode, knife, extra, cost: { ingredients: counter, ip, mp }, ayce: n === 4 };
}

/** Take the counter's ingredients out of the Pantry and mark All You Can Eat. Call after planCook said ok. */
export function consume(state, counter, { ayce = false, sceneKey = null, src = null } = {}) {
  const st = normalize(state);
  counter.forEach((t, i) => { if (!src?.[i] && isTaste(t) && st.pantry[t] > 0) st.pantry[t]--; });
  if (ayce) st.ayce = { scene: String(sceneKey ?? "scene") };
  return st;
}

// ── Dishes (r2) ─────────────────────────────────────────────────────────────
/** "Bitter-Sweet Stew": tastes once each, then Bite / Stew / Banquet by size. */
export function autoName(tastes) {
  const list = sortTastes(tastes.filter(isTaste));
  const n = list.length;
  return [...new Set(list)].map((t) => TNAME[t]).join("-") + " " + (n <= 2 ? "Bite" : n === 3 ? "Stew" : "Banquet");
}
export const sameTastes = (a, b) => a.length === b.length && sortTastes(a).join() === sortTastes(b).join();
export function dishFor(state, tastes) { return normalize(state).dishes.find((d) => sameTastes(d.tastes, tastes)) ?? null; }
/** Save (or replace) a dish for these tastes. */
/** Which battle-menu tab a dish belongs in when nobody chose: the side most of its known effects want (Serve on a tie). */
const SIDE_OF_ROLL = { 1: 1, 3: 1, 4: 1, 10: 1, 11: 1, 2: -1, 5: -1, 6: -1, 7: -1, 8: -1, 9: -1 };
export function guessSide(state, tastes) {
  const st = normalize(state);
  let n = 0;
  for (const k of pairsOf(tastes)) { const e = st.book[k]; if (e) n += SIDE_OF_ROLL[e.roll] ?? 0; }
  return n < 0 ? "strike" : "serve";
}
export const sideOfDish = (state, d) => (d?.side === "serve" || d?.side === "strike" ? d.side : guessSide(state, d?.tastes ?? []));
export function saveDish(state, { id, tastes, name, icon, side }) {
  const st = normalize(state);
  if (!Array.isArray(tastes) || tastes.length < 2 || tastes.length > 4 || !tastes.every(isTaste)) return { state: st, ok: false };
  const d = { id: String(id), tastes: sortTastes(tastes), name: String(name || autoName(tastes)).trim().slice(0, 40) || autoName(tastes), icon: String(icon || ""),
    side: side === "serve" || side === "strike" ? side : guessSide(st, tastes) };
  st.dishes = st.dishes.filter((x) => x.id !== d.id && !sameTastes(x.tastes, d.tastes));
  st.dishes.push(d);
  return { state: st, ok: true, dish: d };
}
export function editDish(state, id, { name, icon, side } = {}) {
  const st = normalize(state);
  const d = st.dishes.find((x) => x.id === id);
  if (!d) return { state: st, ok: false };
  if (name != null) { const v = String(name).trim().slice(0, 40); if (v) d.name = v; }
  if (icon != null) d.icon = String(icon);
  if (side === "serve" || side === "strike") d.side = side;
  return { state: st, ok: true, dish: d };
}
export function deleteDish(state, id) {
  const st = normalize(state);
  const n = st.dishes.length;
  st.dishes = st.dishes.filter((x) => x.id !== id);
  return { state: st, ok: st.dishes.length < n };
}

// ── Specialty of the House setup ────────────────────────────────────────────
export function setHouse(state, { tastes, effects, type }) {
  const st = normalize(state);
  const t = [...new Set((tastes ?? []).filter(isTaste))];
  const e = [...new Set((effects ?? []).filter((x) => SPECIALTY_IDS.includes(x)))];
  if (t.length !== 3 || e.length !== 3) return { state: st, ok: false };
  st.house = { tastes: sortTastes(t), effects: e, type: type === "dark" ? "dark" : "light" };
  return { state: st, ok: true };
}
