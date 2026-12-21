/**
 * Pilot — boot: API, the docked Vehicle panel, the Garage page, the Vehicle chip on the battle HUD.
 * Vehicle chip (shared/class-gauges.js, user 12-21): the frame art + Driving / Parked / Stowed. Click = peek (the
 * Vehicle panel opens as a look; × / Escape / click again closes). An ally's card chip peeks read only.
 * API: FUCompanion.api.pilot
 *   rules, read(actor), layer(actor) (vehicle layer data for the battle animations), board / leave / call / stow / ride,
 *   setLoadout, openGarage(actor), openPanelPick(spec)
 * Hooks fired: "fuPilotVehicle" { op: board | leave | stow | ride | loadout | overload, actorId, passengerId? } on the GM.
 */
import * as R from "./pilot-rules.js";
import { onSkillChange } from "../levelup-system/levelup-hooks.js";
import { registerClassGauge, peekReadOnly } from "../shared/class-gauges.js";

const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ART = { exo: "modules/fabula-ultima-companion/assets/pilot/exo_front.png", mecha: "modules/fabula-ultima-companion/assets/pilot/mecha.png", steed: "modules/fabula-ultima-companion/assets/pilot/steed.png" };
const stateOf = (v) => (v.aboard ? ["on", "Driving"] : v.present ? ["park", "Parked"] : ["stow", "Stowed"]);
const artUrl = (actor, v) => v.look?.[v.frame]?.img || ART[v.frame] || "";
function plate(actor) {
  const v = R.readVehicle(actor);
  if (!v.frame) return `<span class="dhud-ritem pv-gauge none" data-pilot-gauge role="button" data-tooltip="No vehicle frame yet"><span class="pv-gart"></span><span class="pv-gtx"><b>Vehicle · none</b><small>Choose the frame in Level Up</small></span></span>`;
  const [k, l] = stateOf(v), F = R.FRAMES[v.frame], n = R.slotsOf(v.en), c = R.capOf(R.ctxOf(actor).pvSL);
  return `<span class="dhud-ritem pv-gauge ${k}" data-pilot-gauge role="button" data-tooltip="${esc(v.name || F.n)} · ${l} (click to look)"><span class="pv-gart"><img src="${esc(artUrl(actor, v))}" alt=""></span>
    <span class="pv-gtx"><b>${esc(F.n)} · ${l}</b><small>${n}/${c} modules on${v.heart ? " · Heart running" : ""}</small></span></span>`;
}
function card(actor) {
  const v = R.readVehicle(actor);
  if (!v.frame) return "";
  const [k, l] = stateOf(v);
  return `<span class="pv-cchip ${k}" data-pilot-gauge data-tooltip="${esc(R.FRAMES[v.frame].n)} · ${l}"><img src="${esc(artUrl(actor, v))}" alt=""><i></i></span>`;
}
const CSS = `
.pv-gauge { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; padding: 0 8px 0 0; border-radius: 22px; pointer-events: auto; max-width: 360px; }
.pv-gauge:hover { background: rgba(255,255,255,.35); }
.pv-gauge:active { transform: scale(1.04, .94); transition: transform .07s; }
.pv-gart { position: relative; width: 44px; height: 44px; flex: none; border-radius: 50%; background: radial-gradient(#2a4a6a, #14263a); box-shadow: 0 0 0 3px #5fb8ff; overflow: hidden; }
.pv-gauge.park .pv-gart { box-shadow: 0 0 0 3px #9aa6b4; }
.pv-gauge.stow .pv-gart, .pv-gauge.none .pv-gart { box-shadow: 0 0 0 3px rgba(255,255,255,.25); }
.pv-gart img, .pv-cchip img { position: absolute; inset: 3px; width: calc(100% - 6px); height: calc(100% - 6px); object-fit: contain; border: 0 !important; outline: 0 !important; box-shadow: none !important; background: transparent !important; image-rendering: pixelated; }
.pv-gauge.stow img, .pv-cchip.stow img { filter: grayscale(1); opacity: .5; }
.pv-gtx { display: flex; flex-direction: column; line-height: 1.15; min-width: 0; }
.pv-gtx b { font: 800 13px var(--dhud-ui, Inter, sans-serif); white-space: nowrap; color: var(--dhud-ink, #3a3228); }
.pv-gtx small { font: 600 11px var(--dhud-ui, Inter, sans-serif); color: #4a5a6c; white-space: nowrap; }
.pv-gauge.on .pv-gtx b { color: #1f6fb0; }
.pv-cchip { position: relative; display: inline-block; width: 30px; height: 30px; border-radius: 50%; background: radial-gradient(#2a4a6a, #14263a); box-shadow: 0 0 0 2px #9aa6b4; pointer-events: auto; cursor: pointer; }
.pv-cchip.on { box-shadow: 0 0 0 2px #5fb8ff; }
.pv-cchip i { position: absolute; right: -1px; bottom: -1px; width: 9px; height: 9px; border-radius: 50%; background: #9aa6b4; box-shadow: 0 0 0 1.5px #fff; }
.pv-cchip.on i { background: #5fb8ff; }
.pv-cchip.stow i { background: #6b6b6b; }
`;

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
    peek: async (actor, o) => (await import("./pilot-hud.js")).peek(actor, o),
    openGarage: (actor) => globalThis.FUCompanion?.api?.partyMenu?.open?.({ view: "class", actorId: actor?.id }) ?? null,
  };
}
Hooks.once("init", () => {
  registerApi();
  registerClassGauge({
    id: "pilot",
    applies: (actor) => R.isPilot(actor),
    sig: (actor) => { const v = R.readVehicle(actor); return [v.frame, v.aboard, v.present, v.en.length, v.heart ?? null, R.ctxOf(actor).pvSL]; },
    plate, card, css: CSS,
    touches: (diff) => !!diff?.flags?.[R.NS] && (R.FLAG in diff.flags[R.NS]),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-pilot-gauge]").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); import("./pilot-hud.js").then((m) => m.peek(actor, { readOnly: peekReadOnly(actor, kind) })).catch((err) => console.warn(TAG, "peek", err)); }));
    },
  });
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
