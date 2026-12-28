// ============================================================================
// Ways that are not open yet (rules and content format: way-gate-core.js).
// Only for a game whose profile has the feature "wayGate"; anywhere else nothing
// is loaded and every question below answers "free".
//
// Who asks:
//   event-executeCore.js   an event is about to run (GM side)      -> insteadOf()
//   dp-scene-travel.js     the Travel button's list of places     -> shut()
//   time-runtime.js        somebody wants to move the clock        -> timeHeld()
//   innRest-core.js        the party asks for a room               -> restHeld()
//   time-hud.js            the GM's time panel                     -> early() / openEarly()
// ============================================================================
import * as Core from "./way-gate-core.js";

const TAG = "[WayGate]";
const S = { on: false, ways: [] };
const GS = () => window.oni?.EventSystem?.GameState ?? null;
const sw = (name) => !!GS()?.getSwitch?.(name);
/** Never let a mistake in here lock a door, the clock or a rest: on an error the answer is "free". */
const safe = (fn) => { if (!S.on || !S.ways.length || !GS()) return null; try { return fn(); } catch (e) { console.error(TAG, e); return null; } };

async function load() {
  const url = `worlds/${game.world.id}/content/ways.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    S.ways = (await r.json())?.ways ?? [];
  } catch (e) {
    S.ways = [];
    console.warn(TAG, `no ${url} (${e.message}): every way is open`);
  }
  return S.ways.length;
}

const API = {
  core: Core,
  reload: load,
  /** Rows to play instead of this event, or null. rows = the event's own. */
  insteadOf: (scene, rows) => safe(() => Core.insteadOf(S.ways, sw, scene?.name ?? "", rows)),
  /** Is this place shut now (the Travel button's list)? */
  shut: (scene) => !!safe(() => Core.liveWays(S.ways, sw).some((w) => !Core.isOpen(w, scene?.name ?? "", sw))),
  timeHeld: (op, payload, now, isGM) => safe(() => Core.timeHeld(S.ways, sw, op, payload, now, isGM)),
  restHeld: () => safe(() => Core.restHeld(S.ways, sw)),
  early: () => (game.user?.isGM ? safe(() => Core.earlyOffer(S.ways, sw)) : null),
  /** The GM opens the town (or whatever the stretch keeps shut) on purpose; asks first. */
  async openEarly({ ask = true } = {}) {
    const e = API.early();
    if (!e) return false;
    if (ask && !(await Dialog.confirm({ title: e.title ?? "Open early", content: `<p>${e.ask ?? "Open every way now?"}</p>`, defaultYes: false }))) return false;
    for (const name of e.on ?? []) await GS().setSwitch(name, true);
    console.log(TAG, "opened early by the GM:", e.on);
    return true;
  },
  status: () => ({ on: S.on, ways: S.ways.length, live: safe(() => Core.liveWays(S.ways, sw).map((w) => w.id)) ?? [] }),
};

Hooks.once("init", () => { globalThis.FU = globalThis.FU ?? {}; globalThis.FU.WayGate = API; });
Hooks.once("ready", async () => {
  S.on = !!globalThis.FU?.GameProfile?.feature?.("wayGate", false);
  if (S.on) await load();
});
