/**
 * Hunter (Low Fantasy Atlas) — boot: the animation API (hunter-anim.js), the state store (stored trap, prey), the
 * Lock-On check counter (fu-director-trigger observer), the HUD chip + card (hunter-hud.js), the Party Menu page
 * (hunter-classpage.js), the API. The battle rows live in hunter-rows.js (skill-effects effect kind `hunter`).
 * API: FUCompanion.api.hunter
 */
import * as R from "./hunter-rules.js";
import "./hunter-anim.js";
import * as Store from "./hunter-store.js";
import { memory, setPending, stateOf } from "./hunter-rows.js";
import { installHud, openCard, closeCard, cardState } from "./hunter-hud.js";
import { openClassPage } from "./hunter-classpage.js";

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.hunter = { rules: R, store: Store, memory, setPending, stateOf, openClassPage, hud: { openCard, closeCard, cardState } };
}
Hooks.once("init", () => { registerApi(); installHud(); });
// the Lock-On hit / miss count rides the "Locked On" AE's own creature_finishes_action row (hunter op "count")
