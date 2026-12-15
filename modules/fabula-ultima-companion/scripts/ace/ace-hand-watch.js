/**
 * Ace of Cards — the other players watch the Card Hand table.
 * ---------------------------------------------------------------------------
 * The table is the Ace's own window, not a Battle Director drawer, so Ally Watch cannot see it. The copy the Ace plays
 * in (openHand mirror:true) sends
 *   { op: "open",  id, spec }     the table opened (the spec: hand, piles, mode; the hand is open to the party)
 *   { op: "state", id, state }    every change (picks, drops, joker faces, the set chosen, the odds panel)
 *   { op: "close", id, played }   Play / Redraw / Set / Reveal, or a cancel
 * to the other players, who see the same table read-only (watchHand). GMs never get it: the GM has the racing copy.
 * Gourmet's kitchen-watch pattern, its own socketlib action.
 */
const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_ACE_HAND_WATCH";
const TAG = "[FU Ace]";

let _socket = null;
const _views = new Map();   // id → { ready: Promise<handle|null>, last: state|null }

function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { receive(msg).catch((e) => console.warn(TAG, "hand watch failed", e)); });
  } catch (e) { console.warn(TAG, "hand watch socket failed", e); _socket = null; }
  return _socket;
}

/** The Ace's copy → every other active player. */
export function sendHandWatch(msg) {
  const to = (game.users?.contents ?? []).filter((u) => u.active && !u.isGM && u.id !== game.user?.id).map((u) => u.id);
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); }
  catch (e) { console.warn(TAG, "hand watch send failed", e); }
}

async function receive(msg, { force = false } = {}) {
  if (!msg?.id || (game.user?.isGM && !force)) return;
  if (msg.op === "open") {
    const old = [..._views.values()];
    _views.clear();
    const view = { ready: null, last: null };
    _views.set(msg.id, view);
    view.ready = (async () => {
      for (const v of old) { try { (await v.ready)?.close({}); } catch { /* gone */ } }
      return (await import("./ace-hand.js")).watchHand({ spec: msg.spec ?? {} });
    })();
    const h = await view.ready;
    if (_views.get(msg.id) === view && view.last) h?.apply(view.last);
    return;
  }
  const view = _views.get(msg.id);
  if (!view) return;
  if (msg.op === "state") {
    view.last = msg.state ?? null;
    const h = await view.ready;
    if (_views.get(msg.id) === view) h?.apply(view.last ?? {});
    return;
  }
  if (msg.op === "close") {
    _views.delete(msg.id);
    (await view.ready)?.close({ played: !!msg.played });
  }
}

Hooks.once("ready", () => {
  ensureSocket();
  // Test seam (runner checks have one client, the GM): feed a message as if it came over the socket.
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.aceHandWatch = Object.freeze({ receive: (msg) => receive(msg, { force: true }), views: () => _views.size });
});
