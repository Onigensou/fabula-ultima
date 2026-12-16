/**
 * Slayer (Dark Fantasy Atlas) — boot: the animation API (slayer-anim.js), Wildlife Expert's camp hook, the API.
 * The battle rows live in slayer-rows.js (skill-effects effect kinds), the Exploit Villain prompt in slayer-confirm.js
 * (state-handlers CONFIRM), the Weak Point mark cue in battle-director/slayer-fx.js (aeCue weakNotch).
 * API: FUCompanion.api.slayer
 */
import * as R from "./slayer-rules.js";
import "./slayer-anim.js";
import { installWildlife, run as wildlifeRun, areaNames, slayersOf } from "./slayer-wildlife.js";

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.slayer = { rules: R, wildlife: { run: wildlifeRun, areaNames, slayersOf } };
}
Hooks.once("init", () => { registerApi(); installWildlife(); });
