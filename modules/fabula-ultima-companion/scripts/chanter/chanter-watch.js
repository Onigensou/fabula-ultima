/**
 * Chanter — the other players watch the Verse composer (class HUD = battle spectator rule).
 * ---------------------------------------------------------------------------
 * The composer is the Chanter's own window, not a Battle Director drawer, so Ally Watch can't see it. The singer's copy
 * (openComposer mirror:true) sends
 *   { op: "open",  id, spec }          the composer opened
 *   { op: "state", id, state }         every pick (volume, key, tone, Power Chord)
 *   { op: "close", id, sung, plan }    Sing or Cancel
 * to every other active user (watchAudience), who see the same panel read-only (watchComposer). A GM gets it too: it
 * feeds the GM's docked copy on the Battle Desk (gmRoute) or opens a read-only copy docked there (class-hud-host.js).
 * Also: the "now playing" card on every client when a theme song starts.
 */
import { NS, THEME_AE } from "./chanter-rules.js";
import { gmRoute, watchAudience } from "../shared/class-hud-host.js";
import { showNowPlaying, themeColour } from "./chanter-ui.js";

const ACTION = "FU_CHANTER_COMPOSER_WATCH";
const TAG = "[FU Chanter]";
let _socket = null;
const _views = new Map();   // id → { ready: Promise<handle|null>, last }

function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(NS);
    _socket.register(ACTION, (msg) => { receive(msg).catch((e) => console.warn(TAG, "composer watch failed", e)); });
  } catch (e) { console.warn(TAG, "composer watch socket failed", e); _socket = null; }
  return _socket;
}

/** The singer's copy → every other active player. */
export function sendWatch(msg) {
  const to = watchAudience();
  if (!to.length) return;
  try { ensureSocket()?.executeForUsers(ACTION, to, msg); } catch (e) { console.warn(TAG, "composer watch send failed", e); }
}

async function receive(msg) {
  if (!msg?.id) return;
  // GM: a playable composer docked on the desk follows the singer (Watch); otherwise the watch copy docks there.
  if (gmRoute("chanter", msg)) return;
  if (msg.op === "open") {
    const old = [..._views.values()];
    _views.clear();
    const view = { ready: null, last: null };
    _views.set(msg.id, view);
    view.ready = (async () => {
      for (const v of old) { try { (await v.ready)?.close({}); } catch { /* gone */ } }
      return (await import("./chanter-composer.js")).watchComposer({ spec: msg.spec ?? {} });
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
    (await view.ready)?.close({ sung: !!msg.sung });
  }
}

export function installWatch() {
  Hooks.once("ready", () => { ensureSocket(); });
  // the theme song's AE is created on the singer → every client shows the card
  Hooks.on("createActiveEffect", (effect) => {
    if (effect?.name !== THEME_AE || !(effect.parent instanceof Actor)) return;
    const f = effect.flags?.[NS] ?? {};
    try {
      showNowPlaying({ singer: effect.parent.name, name: f.chanterThemeName ?? "", track: f.chanterThemeTrack ?? "", col: themeColour(effect.parent, f.chanterThemeKey) });
    } catch (e) { console.warn(TAG, "now playing card", e); }
  });
}
