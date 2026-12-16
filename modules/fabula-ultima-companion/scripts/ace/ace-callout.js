/**
 * Ace of Cards — deck results everyone sees, ON the Card Hand table (user 12-16).
 * ---------------------------------------------------------------------------
 * "If gameplay is happening the user needs to see it", and the table is the place for it: no window of its own in the
 * middle of the play area ("the HUD already looks like a card table; think of it like a poker table").
 * The client that resolves a deck mechanic (the GM's, in the battle chain) sends the result to EVERY client; each opens
 * the Card Hand read-only in a result view (ace-hand.js showResult) that plays it out and closes by itself:
 *   trap   Trap Card: the bottom card flies from the deck to the middle of the felt, flips over a dimmed table, the
 *          banner says declared suit / card / result, then it goes to the discard pile.
 *   mull   Mulligan: the sent-back cards slide to the discard, the new ones deal in (Book1, NEW tag).
 *   drew   Magic Cards: the played cards' replacements deal in the same way, after the play's effects land.
 * Placement is the class HUD host's: the Ace's player above their plate, other players / the Spectator above the Ace's
 * party card, the GM in the desk Console.
 */
const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_ACE_CALLOUT";
const TAG = "[FU Ace]";

async function showHere(msg = {}) {
  const actor = msg.actorUuid ? fromUuidSync(msg.actorUuid) : null;
  if (!actor) return;
  const [{ handSpec }, { showResult }] = await Promise.all([import("./ace-play.js"), import("./ace-hand.js")]);
  const kind = msg.kind === "mull" ? "redrew" : msg.kind === "drew" ? "drew" : "trapflip";
  const spec = { ...handSpec(actor, kind), hand: msg.hand ?? [], deck: msg.deck ?? [], discard: msg.discard ?? [], vanguard: msg.vanguard ?? [],
    returned: msg.returned ?? [], drawn: msg.drawn ?? [],
    trap: kind === "trapflip" ? { cardId: msg.cardId, sprung: !!msg.sprung, cap: msg.cap } : null };
  if (msg.suit) spec.trapSuit = msg.suit;
  const own = !game.user?.isGM && actor.isOwner;
  await showResult({ spec, kind, watch: !own });
}
function receive(msg) { showHere(msg).catch((e) => console.warn(TAG, "deck result failed", e)); }

let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { try { receive(msg); } catch (e) { console.warn(TAG, "deck result failed", e); } });
  } catch (e) { console.warn(TAG, "deck result socket failed", e); _socket = null; }
  return _socket;
}
function send(msg) {
  const s = ensureSocket();
  try { if (s) return void s.executeForEveryone(ACTION, msg); } catch (e) { console.warn(TAG, "deck result send failed", e); }
  receive(msg);
}
const piles = (actor, st) => ({ actorUuid: actor?.uuid ?? null, hand: st?.hand ?? [], deck: (st?.deck ?? []).slice().sort(), discard: st?.discard ?? [], vanguard: st?.vanguard ?? [] });

/** Trap Card flipped. st = the deck AFTER the flip. */
export function showTrapResult({ actor, st, suit, cardId, sprung, cap } = {}) {
  send({ kind: "trap", ...piles(actor, st), suit, cardId, sprung: !!sprung, cap });
}
/** Mulligan redrew. st = the deck AFTER the redraw. */
export function showMullResult({ actor, st, returned, drawn } = {}) {
  send({ kind: "mull", ...piles(actor, st), returned, drawn });
}
/** Magic Cards' replacement draw (after the play's effects). st = the deck now. */
export function showDrawResult({ actor, st, returned, drawn } = {}) {
  send({ kind: "drew", ...piles(actor, st), returned, drawn });
}

Hooks.once("ready", () => { ensureSocket(); });
