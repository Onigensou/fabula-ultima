/**
 * Ace of Cards — boot: the deck store's socket (on import), the API, the plate chip, the Party Menu page, the passives'
 * hooks (battle start / end, Forbidden Rite's live Resistance), and the Card Hand watcher for spectators.
 * API: FUCompanion.api.ace
 */
import * as R from "./ace-rules.js";
import * as Store from "./ace-store.js";
import { installGauge } from "./ace-gauge.js";
import { openClassPage } from "./ace-classpage.js";
import { installAcePassives, battleStart, battleEnd, syncRite } from "./ace-passives.js";
import "./ace-hand-watch.js";   // the other players watch the Card Hand (socket on ready)
import "./ace-callout.js";      // the Trap Card result callout on every client (socket on ready)

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.ace = {
    rules: R,
    stateOf: Store.stateOf, skillsOf: Store.skillsOf, isAce: Store.isAce, op: Store.op,
    openClassPage, battleStart, battleEnd, syncRite,
    /** Double or Nothing before a clock roll (clock-interaction): has the skill / ask (or spend the ×2 arm) */
    canDeclareDon: (actor) => Store.skillsOf(actor).don > 0,
    askDon: async (actor) => (await import("./ace-don-prompt.js")).askDon(actor),
    /** open the Card Hand read-only-ish for a look (GM tool / tests) */
    openHand: async (actor, mode = "play") => (await import("./ace-hand.js")).openHand({ spec: (await import("./ace-play.js")).handSpec(actor, mode) }),
  };
}
Hooks.once("init", () => { registerApi(); installGauge(); installAcePassives(); });
