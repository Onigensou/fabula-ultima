/**
 * Ace of Cards — the Foundry side of the deck state (rules: ace-rules.js). Gourmet's store pattern.
 * ---------------------------------------------------------------------------
 * State lives on the actor: flags.<module>.aceDeck = { pairing, trapSuit, back, askTrap, deck, hand, discard, vanguard,
 * active, trapUsedRound, log }. Reads are safe on any client (the hand is open to the party, decision hand-vis "all").
 * Every write goes through ONE GM-side handler (advancement-net's relay): request(op, { actorUuid, args }) → the acting GM
 * re-reads the actor, checks the requester owns it, applies the op to the CURRENT state and writes the flag once.
 * Ops on one actor run one after another. The deck only exists in a conflict: "start" on battle start, "end" on battle end
 * (vanguards shuffle back; the book's "only available during conflict scenes").
 * API: FUCompanion.api.ace
 */
import * as R from "./ace-rules.js";
import { registerHandler, request, installNet, isActingGM } from "../advancement/advancement-net.js";
import { skillLevelOf } from "../shared/skill-level.js";

export const MOD = "fabula-ultima-companion";
export const FLAG = "aceDeck";
const TAG = "[FU Ace]";
const MSG_REQ = "ace.op.req";
const MSG_RES = "ace.op.res";

/** Skill names as the world spells them (Forbidden Rite: renamed from "Forbidden Monarch" by the 12-16 migration). */
export const SKILL_NAMES = Object.freeze({
  magic: ["Magic Cards"], don: ["Double or Nothing"], hol: ["High or Low"], mull: ["Mulligan"], trap: ["Trap Card"],
  bw: ["Black & White", "Black and White"], vanguard: ["Card Vanguard"], duel: ["Duel Master"], rite: ["Forbidden Rite", "Forbidden Monarch"],
});
export const idKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const KEY_OF = {}; for (const [k, ns] of Object.entries(SKILL_NAMES)) for (const n of ns) KEY_OF[idKey(n)] = k;
export const skillKeyOf = (name) => KEY_OF[idKey(name)] ?? null;

const itemsOf = (actor) => actor?.items?.contents ?? [...(actor?.items ?? [])];
export function skillItem(actor, key) {
  const want = new Set((SKILL_NAMES[key] ?? []).map(idKey));
  return itemsOf(actor).find((i) => want.has(idKey(i.name)) && !String(i.system?.props?.container ?? "").trim()) ?? null;
}
/** { magic, don, hol, mull, trap, bw, vanguard, duel, rite } skill levels (0 = not learned; Heroics read 1). */
export function skillsOf(actor) {
  const out = {};
  for (const key of Object.keys(SKILL_NAMES)) {
    const it = skillItem(actor, key);
    out[key] = it ? Math.max(1, Math.trunc(skillLevelOf(actor, it, { blankAs: 1 })) || 1) : 0;
  }
  return out;
}
export const isAce = (actor) => !!skillItem(actor, "magic");
export const levelOf = (actor) => Number(actor?.system?.props?.level ?? 0) || 0;
export function stateOf(actor) {
  const raw = actor?.flags?.[MOD]?.[FLAG];
  const b = R.blank(raw || {});
  if (!raw) return b;
  const arr = (x) => (Array.isArray(x) ? x.filter((id) => R.card(id)) : []);
  return { ...b, deck: arr(raw.deck), hand: arr(raw.hand), discard: arr(raw.discard), vanguard: arr(raw.vanguard), active: !!raw.active, trapUsedRound: raw.trapUsedRound ?? null, combatId: raw.combatId ?? null, donArmed: !!raw.donArmed };
}
/** what the set effects need from the actor + state */
export function effectCtx(actor, st = stateOf(actor)) {
  const sk = skillsOf(actor);
  return { level: levelOf(actor), pairing: st.pairing, bw: sk.bw > 0, rite: sk.rite > 0, duel: sk.duel > 0, discardJoker: R.discardHasJoker(st) };
}
// The Battle Director runs no Foundry Combat: its live combat comes first (game.combat only as a fallback), so the
// once-per-round limits (Trap Card) hold in our battles.
export const combatKey = () => {
  try {
    const d = globalThis.__fudActiveDCombat;
    if (d?.id && d.started !== false && !d.ended) return `${d.id}:${d.round ?? 0}`;
    const c = game.combat; return c ? `${c.id}:${c.round ?? 0}` : null;
  } catch { return null; }
};
const logPush = (st, entry) => ({ ...st, log: (st.log || []).concat([{ t: Date.now(), ...entry }]).slice(-20) });

// ── the GM-side ops ────────────────────────────────────────────────────────
const OPS = {
  /** battle start: shuffle 30, draw 5 (vanguards and the old hand fold back in) */
  start: (actor, st, { combatId = null } = {}) => {
    if (st.active && combatId && st.combatId === combatId) return { state: st, result: { resumed: true } };   // fu-director-started also fires on resume
    return { state: logPush({ ...R.freshBattle(st), log: [], combatId }, { op: "start" }), result: { resumed: false } };
  },
  /** battle end: everything shuffles back (book); the deck is put away */
  end: (actor, st) => ({ state: { ...R.blank(st), log: st.log, combatId: null }, result: {} }),
  /** Magic Cards: discard the played cards (set or not), draw that many. args { ids, set, faces } */
  play: (actor, st, { ids = [], set = null } = {}) => {
    if (!st.active) return { error: "no-deck" };
    if (!ids.length || ids.some((id) => !st.hand.includes(id))) return { error: "not-in-hand" };
    const r = R.discardDraw(st, ids);
    return { state: logPush(r.state, { op: "play", set, ids }), result: { drawn: r.drawn } };
  },
  /** Mulligan: discard up to SL cards, draw that many. args { ids } */
  mulligan: (actor, st, { ids = [] } = {}) => {
    if (!st.active) return { error: "no-deck" };
    const sl = skillsOf(actor).mull; const take = ids.filter((id) => st.hand.includes(id)).slice(0, sl);
    if (!take.length) return { state: st, result: { drawn: [] } };
    const r = R.discardDraw(st, take);
    return { state: logPush(r.state, { op: "mulligan", ids: take }), result: { drawn: r.drawn } };
  },
  /** High or Low, step 1: draw 1 */
  holDraw: (actor, st) => {
    if (!st.active) return { error: "no-deck" };
    const r = R.draw(st, 1);
    return { state: r.state, result: { drawn: r.drawn } };
  },
  /** High or Low, step 2: discard 1 (no draw) */
  holDrop: (actor, st, { id } = {}) => {
    if (!st.hand.includes(id)) return { error: "not-in-hand" };
    return { state: logPush({ ...st, hand: st.hand.filter((x) => x !== id), discard: st.discard.concat([id]) }, { op: "highlow", ids: [id] }), result: {} };
  },
  /** Card Vanguard: a hand card face down as a vanguard (2 or fewer in play), draw 1 */
  vanguardSet: (actor, st, { id } = {}) => {
    if (!st.active) return { error: "no-deck" };
    if (!st.hand.includes(id)) return { error: "not-in-hand" };
    if (st.vanguard.length > 2) return { error: "full" };
    const s = { ...st, hand: st.hand.filter((x) => x !== id), vanguard: st.vanguard.concat([id]) };
    const r = R.draw(s, 1);
    return { state: logPush(r.state, { op: "vanguard", ids: [id] }), result: { drawn: r.drawn } };
  },
  /** Card Vanguard reveal: to the top of the discard pile; blocks on a joker or the damage's type. args { id, element } */
  vanguardReveal: (actor, st, { id, element } = {}) => {
    if (!st.vanguard.includes(id)) return { error: "no-vanguard" };
    const blocks = R.vanguardBlocks(st, id, element);
    return { state: logPush({ ...st, vanguard: st.vanguard.filter((x) => x !== id), discard: st.discard.concat([id]) }, { op: "reveal", ids: [id], blocks }), result: { blocks } };
  },
  /** Trap Card: flip the deck's bottom card to the discard (once per round, decision trap "round"). args { roundKey } */
  trap: (actor, st, { roundKey = combatKey() } = {}) => {
    if (!st.active) return { error: "no-deck" };
    if (roundKey && st.trapUsedRound === roundKey) return { error: "used" };
    const r = R.trapFlip(st);
    if (!r.cardId) return { error: "empty" };
    return { state: logPush({ ...r.state, trapUsedRound: roundKey }, { op: "trap", ids: [r.cardId], sprung: r.sprung }), result: { cardId: r.cardId, sprung: r.sprung } };
  },
  /** Double or Nothing: armed on the plate chip, spent by the next Attack / offensive spell / Clock check roll */
  setDon: (actor, st, { on } = {}) => (st.active && skillsOf(actor).don ? { state: { ...st, donArmed: !!on }, result: { on: !!on } } : { error: "no-don" }),
  setTrapSuit: (actor, st, { suit } = {}) => (R.SUITS.includes(suit) ? { state: { ...st, trapSuit: suit }, result: {} } : { error: "bad-suit" }),
  /** Deck tab: suit pairing (out of battle only), card back, Trap ask mode */
  setPairing: (actor, st, { pairing } = {}) => {
    if (st.active) return { error: "in-battle" };
    const p = { ...st.pairing, ...(pairing || {}) };
    if (new Set(R.SUITS.map((s) => p[s])).size !== 4 || R.SUITS.some((s) => !R.ELEMENTS.includes(p[s]))) return { error: "bad-pairing" };
    return { state: { ...st, pairing: p }, result: {} };
  },
  setPrefs: (actor, st, { back, askTrap } = {}) => ({ state: { ...st, ...(back ? { back: String(back) } : {}), ...(askTrap !== undefined ? { askTrap: !!askTrap } : {}) }, result: {} }),
};

const chains = new Map();
async function handle(payload) {
  const { op, actorUuid, args = {}, requesterUserId } = payload ?? {};
  const fn = OPS[op];
  if (!fn) return { ok: false, reason: "unknown-op" };
  const actor = await fromUuid(actorUuid);
  if (!actor) return { ok: false, reason: "no-actor" };
  const user = requesterUserId ? game.users.get(requesterUserId) : game.user;
  if (!user?.isGM && !actor.testUserPermission(user, "OWNER")) return { ok: false, reason: "not-owner" };
  const run = async () => {
    const out = await fn(actor, stateOf(actor), args, { user });
    if (out?.error) return { ok: false, reason: out.error };
    if (out?.state && out.state !== undefined) await actor.update({ [`flags.${MOD}.${FLAG}`]: out.state }, { fuAce: op });
    return { ok: true, ...(out?.result ?? {}) };
  };
  const prev = chains.get(actor.id) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(actor.id, next.catch(() => {}));
  try { return await next; }
  catch (e) { console.error(TAG, op, e); return { ok: false, reason: "error" }; }
}

/** Run a state op as the acting GM (directly on the GM, over the socket for a player). */
export function op(actor, name, args = {}) {
  const actorUuid = typeof actor === "string" ? actor : actor?.uuid;
  return request(MSG_REQ, { op: name, actorUuid, args }, { timeoutMs: 15000 });
}
export { isActingGM };

registerHandler(MSG_REQ, MSG_RES, handle);
Hooks.once("ready", () => installNet());

export const touchesState = (diff) => foundry.utils.hasProperty(diff ?? {}, `flags.${MOD}.${FLAG}`);
