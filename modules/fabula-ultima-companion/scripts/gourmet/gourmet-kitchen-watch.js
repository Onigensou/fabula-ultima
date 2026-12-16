/**
 * Gourmet — the other players watch the Kitchen.
 * ---------------------------------------------------------------------------
 * The Kitchen is the Gourmet's own window, not a Battle Director drawer, so Ally
 * Watch (battle-director/ally-watch.js) cannot see it: the table only saw
 * "cooking in the Kitchen" on the plates. The copy the cook plays in
 * (openKitchen mirror:true) now sends
 *   { op: "open",  id, spec }            the Kitchen opened
 *   { op: "state", id, state }           every change (counter, pairs, mode, the d12 of a new pair)
 *   { op: "close", id, cooked, name }    Cook ("Cooking X!") or Cancel
 * to the other players, who see the same window read-only (watchKitchen).
 * GMs never get it: the GM has the racing copy or the Battle Desk.
 * A player who reloads mid-cook sees it again from the next Kitchen on.
 */
import { gmRoute, watchAudience } from "../shared/class-hud-host.js";
const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_GOURMET_KITCHEN_WATCH";
const TAG = "[FU Gourmet]";

let _socket = null;
const _views = new Map();   // id → { ready: Promise<handle|null>, last: state|null }

function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { receive(msg).catch((e) => console.warn(TAG, "kitchen watch failed", e)); });
  } catch (e) { console.warn(TAG, "kitchen watch socket failed", e); _socket = null; }
  return _socket;
}

/** The cook's copy → every other active player. */
export function sendKitchenWatch(msg) {
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); }
  catch (e) { console.warn(TAG, "kitchen watch send failed", e); }
}

async function receive(msg, { force = false } = {}) {
  if (!msg?.id) return;
  // GM: a playable Kitchen docked on the desk follows the cook (Watch); otherwise the watch copy docks there.
  if (!force && gmRoute("gourmet", msg)) return;
  if (msg.op === "open") {
    const old = [..._views.values()];
    _views.clear();
    const view = { ready: null, last: null };
    _views.set(msg.id, view);
    view.ready = (async () => {
      for (const v of old) { try { (await v.ready)?.close({}); } catch { /* gone */ } }
      return (await import("./gourmet-kitchen.js")).watchKitchen({ spec: msg.spec ?? {} });
    })();
    const h = await view.ready;
    // A state that arrived while the window was still loading.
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
    (await view.ready)?.close({ cooked: !!msg.cooked, name: msg.name ?? "" });
  }
}

Hooks.once("ready", () => {
  ensureSocket();
  // Test seam (runner checks have one client, the GM): feed a message as if it came over the socket.
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.gourmetKitchenWatch = Object.freeze({ receive: (msg) => receive(msg, { force: true }), views: () => _views.size });
});
