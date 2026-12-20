/**
 * Ace of Cards — the other players watch the Card Hand table.
 * ---------------------------------------------------------------------------
 * The table is the Ace's own window, not a Battle Director drawer, so Ally Watch cannot see it. The copy the Ace plays
 * in (openHand mirror:true) sends
 *   { op: "open",  id, spec }     the table opened (the spec: hand, piles, mode; the hand is open to the party)
 *   { op: "state", id, state }    every change (picks, drops, joker faces, the set chosen, the odds panel)
 *   { op: "close", id, played }   Play / Redraw / Set / Reveal, or a cancel
 *   { op: "closeAll" }            the battle stopped (the host GM sends it): every watch copy closes, whatever was
 *                                 open. A battle stopped mid-prompt never sent the Ace's own close, so "X is
 *                                 choosing..." stayed up on the spectator and the players (bug 12-19).
 * to every other client, who see the same table read-only (watchHand). A GM's docked racing copy takes it as a live mirror
 * while the desk is on Watch (class-hud-host.js gmRoute).
 * Gourmet's kitchen-watch pattern, its own socketlib action.
 */
import { gmRoute, watchAudience } from "../shared/class-hud-host.js";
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
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); }
  catch (e) { console.warn(TAG, "hand watch send failed", e); }
}

/** Close every watch copy this client holds. */
async function closeAllViews() {
  const views = [..._views.values()];
  _views.clear();
  for (const v of views) { try { (await v.ready)?.close({}); } catch { /* gone */ } }
  return views.length;
}

async function receive(msg, { force = false } = {}) {
  if (msg?.op === "closeAll") { await closeAllViews(); return; }
  if (!msg?.id) return;
  // GM: a playable copy docked on the desk follows the player's live picks (Watch); otherwise the watch copy docks there.
  if (!force && gmRoute("ace", msg)) return;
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
  // The battle stopped (fires on the host GM): close every watch copy everywhere, and this client's own.
  Hooks.on("fu-director-stopped", () => {
    sendHandWatch({ op: "closeAll" });
    closeAllViews().catch((e) => console.warn(TAG, "hand watch close failed", e));
  });
  // Test seam (runner checks have one client, the GM): feed a message as if it came over the socket.
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.aceHandWatch = Object.freeze({ receive: (msg) => receive(msg, { force: true }), views: () => _views.size });
});
