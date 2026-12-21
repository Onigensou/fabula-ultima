/**
 * Pilot — boot: API, the docked Vehicle panel, the Garage page.
 * API: FUCompanion.api.pilot
 *   rules, read(actor), layer(actor) (vehicle layer data for the battle animations), board / leave / call / stow / ride,
 *   setLoadout, openGarage(actor), openPanelPick(spec)
 * Hooks fired: "fuPilotVehicle" { op: board | leave | stow | ride | loadout | overload, actorId, passengerId? } on the GM.
 */
import * as R from "./pilot-rules.js";
import { onSkillChange } from "../levelup-system/levelup-hooks.js";

const TAG = "[FU Pilot]";
const V = () => import("./pilot-vehicle.js");

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.pilot = {
    rules: R, read: (actor) => R.readVehicle(actor),
    layer: async (actor) => (await V()).vehicleLayer(actor),
    board: async (actor) => (await V()).board(actor), leave: async (actor) => (await V()).leave(actor),
    call: async (actor, o) => (await V()).call(actor, o), stow: async (actor) => (await V()).stow(actor),
    ride: async (p, pilot) => (await V()).ride(p, pilot), setLoadout: async (actor, next) => (await V()).setLoadout(actor, next),
    // GM / test tool: also sets the frame and module picks (Personal Vehicle's level-up effects) to v.frame / v.owned
    save: async (actor, v) => { const m = await V(); await m.writePicks(actor, v); return m.saveVehicle(actor, v); },
    openPanelPick: async (spec) => (await import("./pilot-hud.js")).openPanelPick({ spec, mirror: false }),
    showTurnPanel: async (actorId) => (await import("./pilot-hud.js")).showTurnPanel(actorId),
    openGarage: (actor) => globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id }) ?? null,
  };
}
Hooks.once("init", () => {
  registerApi();
  import("./pilot-hud.js").then((m) => m.installHud()).catch((e) => console.warn(TAG, "hud", e));
});
Hooks.once("ready", () => {
  import("./pilot-classpage.js").catch((e) => console.warn(TAG, "garage page", e));
});
// Level Up changed Personal Vehicle's frame / module picks (GM side, awaited): bring the vehicle in line.
onSkillChange(async ({ actor, key, level }) => {
  if (key !== "personalvehicle") return;
  try { await (await V()).syncPicks(actor, { level }); } catch (e) { console.warn(TAG, "level-up sync", e); }
});
// Conflict over: Heart picks and the sync end with the scene (the vehicle stays boarded or parked).
Hooks.on("deleteCombat", () => {
  if (!game.user?.isGM || (game.users?.activeGM?.id ?? game.user.id) !== game.user.id) return;
  for (const a of game.actors?.contents ?? []) if (R.isPilot(a)) V().then((m) => m.sceneReset(a)).catch((e) => console.warn(TAG, "scene reset", e));
});
