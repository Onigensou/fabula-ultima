/**
 * Monk — the other players watch the Bead panel (house rule: a class HUD in battle needs a read-only live mirror).
 * ---------------------------------------------------------------------------
 * The panel is the Monk's own window, not a Battle Director drawer, so Ally Watch cannot see it. The copy the Monk uses
 * (openBeadPanel mirror:true) sends
 *   { op: "open",  id, spec }     the panel opened (renewal / shot / fortress / beaded / clarity)
 *   { op: "state", id, state }    every change (beads placed, HP / MP switches, the weapon, the Clarity rows, live bead counts)
 *   { op: "close", id, played }   Release / Imbue / Done, or a cancel
 * to the other active players, who see the same panel read-only (watchPanel). GMs never get it: the GM has the racing copy.
 * The ace-hand-watch.js pattern, its own socketlib action. Test seam: FUCompanion.api.monkPanelWatch = { receive(msg), views() }.
 */
import { gmRoute, watchAudience } from "../shared/class-hud-host.js";
const MODULE_ID = "fabula-ultima-companion";
const ACTION = "FU_MONK_PANEL_WATCH";
const TAG = "[FU Monk]";

let _socket = null;
const _views = new Map();   // id → { ready: Promise<handle|null>, last: state|null }

function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MODULE_ID);
    _socket.register(ACTION, (msg) => { receive(msg).catch((e) => console.warn(TAG, "panel watch failed", e)); });
  } catch (e) { console.warn(TAG, "panel watch socket failed", e); _socket = null; }
  return _socket;
}

/** The Monk's copy → every other active player. */
export function sendPanelWatch(msg) {
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); }
  catch (e) { console.warn(TAG, "panel watch send failed", e); }
}

async function receive(msg, { force = false } = {}) {
  if (!msg?.id) return;
  // GM: a playable panel docked on the desk follows the Monk (Watch); otherwise the watch copy docks there.
  if (!force && gmRoute("monk", msg)) return;
  if (msg.op === "open") {
    const old = [..._views.values()];
    _views.clear();
    const view = { ready: null, last: null };
    _views.set(msg.id, view);
    view.ready = (async () => {
      for (const v of old) { try { (await v.ready)?.close(); } catch { /* gone */ } }
      return (await import("./monk-panel.js")).watchPanel({ spec: msg.spec ?? {} });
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
    (await view.ready)?.close();
  }
}

Hooks.once("ready", () => {
  ensureSocket();
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.monkPanelWatch = Object.freeze({ receive: (msg) => receive(msg, { force: true }), views: () => _views.size });
});
