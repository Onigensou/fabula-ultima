/**
 * Monk — boot: the bead store's socket (on import), the API, the plate chip, the Party Menu page, the passives' hooks
 * (battle start / end, the Clarity / Resonant Clarity / Crystal Clear effects, Beaded Weapon), and the Bead panel watcher
 * for spectators, and the Soul Bead orbit round each Monk on the battle board (monk-orbit.js, every client).
 * API: FUCompanion.api.monk
 */
import * as R from "./monk-rules.js";
import * as Store from "./monk-store.js";
import { installGauge } from "./monk-gauge.js";
import { openClassPage } from "./monk-classpage.js";
import { installMonkPassives, battleStart, battleEnd, syncMonk, clearBeaded, desiredFor } from "./monk-passives.js";
import { installMonkOrbit } from "./monk-orbit.js";
import "./monk-panel-watch.js";   // the other players watch the Bead panel (socket on ready)

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.monk = {
    rules: R,
    stateOf: Store.stateOf, viewOf: Store.viewOf, skillsOf: Store.skillsOf, isMonk: Store.isMonk, limitOf: Store.limitOf, op: Store.op,
    openClassPage, battleStart, battleEnd, syncMonk, clearBeaded, desiredFor,
    /** open the Bead panel's Clarity page for a look (GM tool / tests) */
    peek: async (actor) => (await import("./monk-panel.js")).peekPanel(actor),
  };
}
Hooks.once("init", () => { registerApi(); installGauge(); installMonkPassives(); });
Hooks.once("ready", () => { try { installMonkOrbit(); } catch (e) { console.warn("[FU Monk] orbit install threw", e); } });
