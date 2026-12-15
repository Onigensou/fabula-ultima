/**
 * Ace of Cards (Fabula Ultima bonus class, April Fool's Special 2023): the pure rules. No Foundry calls, so the panel,
 * the GM resolver, the simulator and the tests share one copy. Plan page 0e108db6 (r1-r10 approved 2026-12-15/16).
 *
 * Cards: "J1" / "J2" jokers, "<suit><value>" otherwise (suits D C H S, values 1-7). The deck is 30 cards.
 * Suit → damage type is per Ace (book default ♦ Air, ♣ Earth, ♥ Fire, ♠ Ice), stored on the deck state.
 * The set detector matches the book's requirements EXACTLY; a joker takes any of the 28 faces (brute force), the best
 * total wins unless the player pinned a face. Forbidden Monarch is only listed with Forbidden Rite.
 */
export const SUITS = ["D", "C", "H", "S"];
export const GLYPH = { D: "♦", C: "♣", H: "♥", S: "♠" };
export const DEFAULT_PAIRING = { D: "air", C: "earth", H: "fire", S: "ice" };
export const ELEMENTS = ["air", "earth", "fire", "ice"];
export const EL_LABEL = { air: "Air", earth: "Earth", fire: "Fire", ice: "Ice", light: "Light", dark: "Dark", bolt: "Bolt", poison: "Poison", physical: "Physical" };
export const ORDER = ["monarch", "jackpot", "mflush", "bflush", "full", "triple", "trouble", "pair"];
export const NAME = { monarch: "Forbidden Monarch", jackpot: "Jackpot", mflush: "Magic Flush", bflush: "Blinding Flush", full: "Full Status", triple: "Triple Support", trouble: "Double Trouble", pair: "Magic Pair" };
/** set chime tier (r9): how rare a 5-card hand holds the set. 1 = over 20%, 2 = 1-5%, 3 = under 0.2%. */
export const SET_TIER = { pair: 1, trouble: 1, bflush: 1, triple: 1, full: 2, mflush: 2, jackpot: 3, monarch: 3 };
/** set icons (r5): Forge "Skill Icon/" assets, never drawn glyphs. */
export const SET_ICON = {
  pair: "Skill Icon/Epic 7/show - 2025-07-20T213315.495.png",
  triple: "Skill Icon/FFXIVIcons Battle(PvE)/06_AST/astrodyne.png",
  trouble: "Skill Icon/Elsword/Lithia/MischiefMaster4.png",
  bflush: "Skill Icon/FFXIVIcons Battle(PvE)/06_AST/divination.png",
  mflush: "Skill Icon/Elsword/Lithia/CynicalSneerPassive5.png",
  full: "Skill Icon/Elsword/Lithia/TrickFinderSkill1.png",
  jackpot: "Skill Icon/Elsword/Lithia/FortuneFinderSkill7.png",
  monarch: "Skill Icon/FFXIVIcons Battle(PvE)/06_AST/lord_of_crowns.png"
};
export const STATUS_PICK = ["dazed", "shaken", "slow", "weak"];
/** Forbidden Monarch vs a Boss (decision fm-cap, approved): at most this share of the boss's max HP. */
export const MONARCH_BOSS_CAP = 0.25;
export const MONARCH_DAMAGE = 777;
export const JACKPOT_AMOUNT = 777;

// ───────── cards
export const card = (id) => {
  const s = String(id ?? "");
  if (/^J[12]$/.test(s)) return { id: s, v: 0, s: "J" };
  const m = /^([DCHS])([1-7])$/.exec(s);
  return m ? { id: s, v: Number(m[2]), s: m[1] } : null;
};
export const isJoker = (id) => /^J[12]$/.test(String(id));
export const ALL_IDS = (() => { const a = ["J1", "J2"]; for (const s of SUITS) for (let v = 1; v <= 7; v++) a.push(s + v); return a; })();
export const label = (id) => { const c = card(id); return !c ? "?" : c.v ? c.v + GLYPH[c.s] : "Joker"; };
export function shuffle(a, rnd = Math.random) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ───────── the set detector (the mockup's, unchanged)
const FACES = []; for (const s of SUITS) for (let v = 1; v <= 7; v++) FACES.push({ v, s });
const counts = (cs) => { const m = {}; cs.forEach((c) => (m[c.v] = (m[c.v] || 0) + 1)); return Object.values(m).sort((a, b) => b - a); };
const isRun = (cs) => { const v = cs.map((c) => c.v).sort((a, b) => a - b); return v.every((x, i) => !i || x === v[i - 1] + 1); };
function fits(id, cs, nj) {
  const n = cs.length, k = counts(cs);
  switch (id) {
    case "pair": return n === 2 && k[0] === 2;
    case "triple": return n === 3 && k[0] === 3;
    case "trouble": return n === 4 && ((k[0] === 2 && k[1] === 2) || k[0] === 4);
    case "bflush": return n === 4 && isRun(cs);
    case "mflush": return n === 4 && isRun(cs) && new Set(cs.map((c) => c.s)).size === 1;
    case "full": return n === 5 && k[0] === 3 && k[1] === 2;
    case "jackpot": return n === 4 && nj === 0 && k[0] === 4;
  }
  return false;
}
/**
 * detect(ids, { rite, over }) → [{ id, faces: { J1: {v,s} }, cs: [{id,v,s,joker?}] }], best per set, in ORDER.
 * over: pinned joker faces { J1: { v, s } }.
 */
export function detect(ids, { rite = false, over = {} } = {}) {
  const cards = (ids || []).map(card).filter(Boolean);
  const n = cards.length, jk = cards.filter((c) => !c.v), nat = cards.filter((c) => c.v), out = [];
  if (rite && n === 5 && jk.length === 1 && counts(nat)[0] === 4) out.push({ id: "monarch", faces: {}, cs: cards });
  for (const id of ORDER) {
    if (id === "monarch") continue;
    let best = null;
    const tryF = (faces) => {
      const cs = cards.map((c) => (c.v ? c : { ...faces[c.id], id: c.id, joker: true }));
      if (!fits(id, cs, jk.length)) return;
      const sc = cs.reduce((a, c) => a + c.v, 0);
      if (!best || sc > best.sc) best = { id, faces: { ...faces }, cs, sc };
    };
    const opts = jk.map((j) => (over[j.id] ? [over[j.id]] : FACES));
    if (!jk.length) tryF({});
    else if (jk.length === 1) opts[0].forEach((f) => tryF({ [jk[0].id]: f }));
    else opts[0].forEach((f) => opts[1].forEach((g) => tryF({ [jk[0].id]: f, [jk[1].id]: g })));
    if (best) out.push(best);
  }
  return out;
}

// ───────── costs
/** Magic Cards SL → most cards one play resolves (SL 1: 3, SL 2: 4, SL 3: 5). */
export const maxCards = (sl) => Math.min(5, 2 + Math.max(1, Number(sl) || 1));
/** MP for n cards: 5 each, at least 10 (book: spend up to 10 + SL×5, 1 card per 5 MP). */
export const mpCost = (n) => Math.max(10, Math.max(1, n) * 5);
/** Blinding Flush, Double Trouble and Magic Flush: +10 from level 20, +20 from level 40 (approved, plan "game" line). */
export const levelBonus = (lv) => (lv >= 40 ? 20 : lv >= 20 ? 10 : 0);

/**
 * What a matched set does, as a plan the GM resolver runs. ctx: { level, pairing, bw (Black & White), rite, duel
 * (Duel Master), discardJoker (a joker in the discard pile) }.
 *  kind: "damage"  → { amount, elements: [choices], targets: "all" | "two", ignoreAffinity, monarch? }
 *        "recover" → { hp, mp, revive }
 *        "status"  → { mode: "inflict" | "cleanse", pick: 2 }
 *        "attack"  → { elements: [choices], duel: { dmg, mp } | null }
 */
export function effectOf(m, ctx = {}) {
  const pair = { ...DEFAULT_PAIRING, ...(ctx.pairing || {}) };
  const cs = m.cs, sum = cs.reduce((a, c) => a + c.v, 0), hi = Math.max(...cs.map((c) => c.v)), b = levelBonus(Number(ctx.level) || 0);
  const suitEls = [...new Set(cs.filter((c) => c.s && c.s !== "J").map((c) => pair[c.s]))];
  const bwIgnore = !!(ctx.bw && ctx.discardJoker);
  switch (m.id) {
    case "monarch": { const v = cs.find((c) => c.v).v;
      return { id: m.id, kind: "damage", amount: MONARCH_DAMAGE, elements: [v % 2 ? "dark" : "light"], targets: "all", ignoreAffinity: !!ctx.discardJoker, monarch: true, num: MONARCH_DAMAGE }; }
    case "jackpot": return { id: m.id, kind: "recover", hp: JACKPOT_AMOUNT, mp: JACKPOT_AMOUNT, revive: true, num: JACKPOT_AMOUNT };
    case "mflush": return { id: m.id, kind: "damage", amount: 25 + sum + b, elements: [suitEls[0]], targets: "all", ignoreAffinity: bwIgnore, parts: [25, sum, b], num: 25 + sum + b };
    case "bflush": return { id: m.id, kind: "damage", amount: 15 + sum + b, elements: [hi % 2 ? "dark" : "light"], targets: "all", ignoreAffinity: bwIgnore, parts: [15, sum, b], num: 15 + sum + b };
    case "full": return { id: m.id, kind: "status", mode: hi % 2 ? "inflict" : "cleanse", pick: 2, num: 0 };
    case "triple": return { id: m.id, kind: "recover", hp: sum * 3, mp: sum * 3, revive: false, num: sum * 3 };
    case "trouble": return { id: m.id, kind: "damage", amount: 10 + hi + b, elements: ctx.bw ? suitEls.concat(["light", "dark"]) : suitEls, targets: "two", ignoreAffinity: bwIgnore, parts: [10, hi, b], num: 10 + hi + b };
    case "pair": { const v = cs[0].v; return { id: m.id, kind: "attack", elements: suitEls, duel: ctx.duel ? { dmg: v, mp: v * 2 } : null, value: v, num: 0 }; }
  }
  return null;
}

// ───────── bosses (decision boss-def "wide", approved): champion, villain, the boss flag, or 2+ turns a round
export function isBossLike({ rank = "", villain = false, bossFlag = false, turns = 1 } = {}) {
  const r = String(rank || "").toLowerCase();
  return r === "champion" || !!villain || !!bossFlag || (Number(turns) || 1) >= 2;
}
/** Forbidden Monarch's damage to one creature: 777, or at most 25% of a Boss's max HP (rounded up). */
export const monarchDamageFor = (boss, maxHp) => (boss && Number(maxHp) > 0 ? Math.min(MONARCH_DAMAGE, Math.ceil(Number(maxHp) * MONARCH_BOSS_CAP)) : MONARCH_DAMAGE);

// ───────── the deck state (pure transforms; the store persists them GM-side)
/** A fresh battle: shuffle 30, draw 5. Keeps the pairing, the armed Trap suit and settings. */
export function freshBattle(prev = {}, rnd = Math.random) {
  const deck = shuffle(ALL_IDS.slice(), rnd);
  const st = { ...blank(prev), deck, hand: [], discard: [], vanguard: [], active: true, round: null, trapUsedRound: null };
  return draw(st, 5, rnd).state;
}
export function blank(prev = {}) {
  return { pairing: { ...DEFAULT_PAIRING, ...(prev.pairing || {}) }, trapSuit: SUITS.includes(prev.trapSuit) ? prev.trapSuit : "H", back: prev.back || "navy",
    deck: [], hand: [], discard: [], vanguard: [], active: false, log: Array.isArray(prev.log) ? prev.log.slice(-20) : [], trapUsedRound: null, askTrap: !!prev.askTrap, donArmed: false };
}
/** Book: draw from the deck; if it runs out, shuffle the discard pile into it and keep drawing. → { state, drawn } */
export function draw(st, n, rnd = Math.random) {
  const s = { ...st, deck: st.deck.slice(), hand: st.hand.slice(), discard: st.discard.slice() }, drawn = [];
  for (let i = 0; i < n; i++) {
    if (!s.deck.length) { if (!s.discard.length) break; s.deck = shuffle(s.discard, rnd); s.discard = []; }
    const c = s.deck.shift(); s.hand.push(c); drawn.push(c);
  }
  return { state: s, drawn };
}
/** Discard these hand cards (in order: the last one ends on top), then draw that many. → { state, drawn } */
export function discardDraw(st, ids, rnd = Math.random) {
  const take = (ids || []).filter((id) => st.hand.includes(id));
  const s = { ...st, hand: st.hand.filter((id) => !take.includes(id)), discard: st.discard.concat(take) };
  return draw(s, take.length, rnd);
}
export const discardTop = (st) => (st?.discard?.length ? st.discard[st.discard.length - 1] : null);
export const discardHasJoker = (st) => (st?.discard || []).some(isJoker);
/** Forbidden Rite: Resistance from the discard top. → [] | ["fire"] | all four (joker). */
export function riteResistances(st) {
  const top = discardTop(st); if (!top) return [];
  if (isJoker(top)) return ELEMENTS.slice();
  const c = card(top), pair = { ...DEFAULT_PAIRING, ...(st.pairing || {}) };
  return c ? [pair[c.s]] : [];
}
/** Card Vanguard: does this card block damage of this type? (a joker, or the card's suit type matches) */
export function vanguardBlocks(st, id, element) {
  if (isJoker(id)) return true;
  const c = card(id), pair = { ...DEFAULT_PAIRING, ...(st.pairing || {}) };
  return !!c && pair[c.s] === String(element || "").toLowerCase();
}
/** Trap Card: the bottom card of the deck goes face up to the discard; springs on a joker or the armed suit. */
export function trapFlip(st, rnd = Math.random) {
  let s = { ...st, deck: st.deck.slice(), discard: st.discard.slice() };
  if (!s.deck.length) { if (!s.discard.length) return { state: s, cardId: null, sprung: false }; s.deck = shuffle(s.discard, rnd); s.discard = []; }
  const id = s.deck.pop(); s.discard.push(id);
  const c = card(id);
  return { state: s, cardId: id, sprung: isJoker(id) || c?.s === s.trapSuit };
}
/** every set the hand can make (best per set), for the set list. */
export function handSets(hand, opts = {}, ectx = {}) {
  const best = {};
  for (let mask = 3; mask < 1 << hand.length; mask++) {
    const sub = hand.filter((_, i) => mask & (1 << i)); if (sub.length < 2) continue;
    for (const m of detect(sub, opts)) { const e = effectOf(m, ectx); if (!best[m.id] || e.num > best[m.id].e.num) best[m.id] = { m, e, ids: sub }; }
  }
  return ORDER.filter((k) => best[k]).map((k) => best[k]);
}
