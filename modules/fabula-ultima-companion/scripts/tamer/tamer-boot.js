/**
 * Tamer — boot: the stock store's socket (on import), the API, the plate chip, the docked stock window + its spectator
 * mirror, the Party Menu page, the hold release for Negotiate's Pay / Refuse, the lend watcher and the battle-end sweep.
 * API: FUCompanion.api.tamer
 */
import * as R from "./tamer-rules.js";
import * as Store from "./tamer-store.js";
import { installGauge } from "./tamer-gauge.js";
import { openClassPage } from "./tamer-classpage.js";
import { installPanel, isOpen, openActor } from "./tamer-panel.js";
import { stageMsg } from "./tamer-msg.js";
import { onRelease, installLendWatch, installBattleEnd } from "./tamer-play.js";
import { installUnleash } from "./tamer-unleash.js";

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.tamer = {
    rules: R,
    stateOf: Store.stateOf, liveView: Store.liveView, skillsOf: Store.skillsOf, isTamer: Store.isTamer, op: Store.op,
    openClassPage,
    /** the move-engine's message window ops (moves/dl/tamer-game.js, every client at playback) */
    stageMsg,
    /** camp rest hook (rest-api.js "rest:tamer"): one fusion charge per rest */
    onRest: async (actors) => (await import("./tamer-play.js")).onRest(actors),
    /** the actor whose stock window is open on this client (the plate chip's "open" ring) */
    panelOpenFor: () => (isOpen() ? openActor() : null),
    openPanel: async (actor, view = "stock") => (await import("./tamer-panel.js")).open({ actorUuid: actor?.uuid ?? actor, view }),
    /** play a take from code (tests / GM tools): { actor, plan, casterTokenUuid, targets, gated } */
    playTake: async (o) => (await import("./tamer-anim.js")).playTake(o),
    /** Unleash: a random eligible creature for this Tamer (GM Desk reroll) */
    unleashPool: async (actor) => (await import("./tamer-unleash.js")).poolFor(actor),
  };
}
function registerSettings() {
  // the Creature Box: Seal <-> Box swaps open anywhere (demo / GM tools); off = only while resting at camp
  try { game.settings.register(Store.MOD, Store.BOX_SETTING, { scope: "world", config: false, type: Boolean, default: false }); } catch (e) { console.warn("[FU Tamer] setting", e); }
}
Hooks.once("init", () => { registerSettings(); registerApi(); installGauge(); installPanel(); installLendWatch(); installBattleEnd(); installUnleash(); });
Hooks.once("ready", () => {
  // Negotiate: the GM releases the held move on every client with the Tamer's answer
  try { game.socket?.on?.(`module.${Store.MOD}`, (m) => { if (m?.type === "FU_TAMER_RELEASE") onRelease(m); }); } catch (e) { console.warn("[FU Tamer] socket", e); }
});
