// ============================================================================
// Time System — runtime (Mystery of Mistilteinn, M2).
//
// Owns the live clock: day, period, weather overrides and switch-on days,
// stored on the party (DB) actor at flags.fabula-ultima-companion.timeState so
// the save system snapshots it with the party (save-extractors partyActorData).
//
// Only the acting GM writes. Everyone else asks through advancement-net.
//   FU.Time.request("watch", { target })   Main Controller's Pocket Watch
//   FU.Time.request("sleep")                 inn sleep → next morning
//   FU.Time.request("advanceBy", { periods, reason })   event cost (GM side)
//   FU.Time.request("setTo" | "setWeather" | "setPaused", …)   GM only
//
// Hooks (every client):  fuTimeChanged { from, to, reason, steps? }
//   (steps only on the acting GM: every period passed, for schedules/respawns)
// Veto hook (acting GM):  Hooks.call("fuTimeCanAdvance", info) → false blocks;
//   set info.reason to say why (events running, a monster chase, …).
//
// Only active when FU.GameProfile.feature("timeSystem"). Dragonslayer: inert.
// Content (calendar, weather, routines) is world data:
//   worlds/<world>/content/time.json  → { calendar, routines }
// Spec: binder design/M2_SYSTEMS.md §1, §1.5.
// ============================================================================

import * as Core from "./time-core.js";
import { replaceFlagData, makeSerial } from "./flag-write.js";
import { registerHandler, request as netRequest, installNet, isActingGM } from "../advancement/advancement-net.js";

const MOD = "fabula-ultima-companion";
const FLAG = "timeState";
const TAG = "[ONI][Time]";
const REQ = "FU_TIME_REQ";
const RES = "FU_TIME_RES";

const log = (...a) => console.log(TAG, ...a);
const warn = (...a) => console.warn(TAG, ...a);

const S = {
  enabled: false,
  content: { calendar: {}, routines: [] },
  lastStamp: null,
  lastSwitches: null,
  controllerId: null,
};

const enabled = () => !!globalThis.FU?.GameProfile?.feature?.("timeSystem");
const GS = () => globalThis.window?.oni?.GameState ?? null;
const partyActor = () => GS()?.partyActor?.() ?? null;
const readState = () => Core.normalize(partyActor()?.flags?.[MOD]?.[FLAG]);

/** Switch names → booleans (the story flags conditions read). */
function switchMap() {
  const out = {};
  const tbl = partyActor()?.system?.props?.global_switch_table ?? {};
  for (const row of Object.values(tbl)) {
    const n = String(row?.global_switch_name ?? "").trim();
    if (n) out[n] = row?.global_switch_boolean === "on";
  }
  return out;
}

function context() {
  const st = readState();
  return Core.context({ ...st, flags: { ...switchMap(), ...st.flags } }, S.content.calendar);
}

/** The Main Controller's user id (MovementControl's lookup is async). */
async function controllerUserId() {
  try { return (await FUCompanion.api.MovementControl.getCurrentControllerUser())?.userId ?? null; }
  catch { return null; }
}

/** Who may use the Pocket Watch: the Main Controller (or any GM). Authoritative, acting GM side. */
async function isMainController(userId) {
  if (game.users.get(userId)?.isGM) return true;
  return (await controllerUserId()) === userId;
}

/** Cached copy for the HUD (sync); refreshed whenever actors or users change. */
async function refreshController() {
  const id = await controllerUserId();
  if (id === S.controllerId) return;
  S.controllerId = id;
  Hooks.callAll("fuTimeControllerChanged", { userId: id });
}

function sceneMode(scene = canvas?.scene) {
  try { return window.oni?.FabulaConfig?.readGeneral?.(scene)?.sceneMode ?? "none"; }
  catch { return "none"; }
}

/** Can time be skipped right now? Returns null or a reason. Acting GM side. */
function watchBlock(userId) {
  if (readState().paused) return "The clock is paused.";
  const scene = game.scenes.active ?? canvas?.scene;
  const mode = sceneMode(scene);
  const allow = scene?.flags?.[MOD]?.oniFabula?.general?.allowWatch;
  if (mode !== "exploration" && !allow) return "You can't do that here.";
  const info = { userId, reason: null };
  if (Hooks.call("fuTimeCanAdvance", info) === false) return info.reason || "Not now.";
  return null;
}

// ── writes (acting GM only) ─────────────────────────────────────────────────
// Every read-modify-write of the clock runs one at a time (serial), and the write itself is ONE update that replaces
// the state wholesale (flag-write.js). Before 12-26 it was delete-then-set: a second write that read the state in the
// gap (trackSwitchDays on two switches set back to back) saw no state and wrote Day 1 morning back.
const serial = makeSerial();
async function write(next, reason, steps = []) {
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no_party_actor" };
  const from = readState();
  await pa.update(replaceFlagData(pa, MOD, FLAG, Core.normalize(next)), { fuTimeReason: reason });
  if (steps.length) Hooks.callAll("fuTimeAdvanced", { from, to: Core.normalize(next), steps, reason });
  return { ok: true, state: Core.normalize(next) };
}

function handle(payload = {}) { return serial(() => handleNow(payload)); }
async function handleNow(payload = {}) {
  const { op, requesterUserId } = payload;
  const userId = requesterUserId ?? game.user.id;
  const isGM = !!game.users.get(userId)?.isGM;
  const st = readState();
  // The story holds the clock (story-gate/way-gate.js, world content/ways.json): for everybody, the GM and events too.
  const held = globalThis.FU?.WayGate?.timeHeld?.(op, payload, st, isGM);
  if (held) return { ok: false, reason: held };
  switch (op) {
    case "watch": {
      if (!(await isMainController(userId))) return { ok: false, reason: "Only the party leader can use the Pocket Watch." };
      const why = watchBlock(userId);
      if (why && !isGM) return { ok: false, reason: why };
      const t = payload.target;
      const legal = Core.watchTargets(st, S.content.calendar, 4, switchMap()).some((w) => w.day === t?.day && w.period === t?.period);
      if (!legal && !isGM) return { ok: false, reason: "That time is out of reach." };
      const { state, steps } = Core.advanceTo(st, t);
      return write(state, "watch", steps);
    }
    case "sleep": {
      if (!(await isMainController(userId))) return { ok: false, reason: "Only the party leader can decide to sleep." };
      const { state, steps } = Core.advanceTo(st, Core.sleepTarget(st, S.content.calendar, switchMap()));
      return write(state, "sleep", steps);
    }
    case "advanceBy": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      const { state, steps } = Core.advanceBy(st, payload.periods ?? 1);
      return write(state, payload.reason ?? "event", steps);
    }
    case "advanceTo": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      const { state, steps } = Core.advanceTo(st, payload.target);
      return write(state, payload.reason ?? "gm", steps);
    }
    case "setTo": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      return write(Core.setTo(st, payload.target), "gm-set");
    }
    case "setWeather": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      const key = `${payload.day ?? st.day}:${payload.period ?? st.period}`;
      const wo = { ...st.weatherOverrides };
      if (payload.weather == null) delete wo[key]; else wo[key] = payload.weather;
      return write({ ...st, weatherOverrides: wo }, "gm-weather");
    }
    case "setPaused": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      return write({ ...st, paused: !!payload.paused }, "gm-pause");
    }
    case "reset": {
      if (!isGM) return { ok: false, reason: "gm_only" };
      return write(Core.initialState(), "gm-reset");
    }
    default:
      return { ok: false, reason: `unknown op ${op}` };
  }
}

/** Remember the day each switch turned on (days-since conditions); a switch turned off forgets it. Acting GM. */
function trackSwitchDays() { return serial(trackSwitchDaysNow); }
async function trackSwitchDaysNow() {
  if (!isActingGM()) return;
  const now = switchMap();
  const prev = S.lastSwitches;
  S.lastSwitches = now;
  if (!prev) return;
  const st = readState();
  const newly = Object.keys(now).filter((k) => now[k] && !prev[k] && st.flagDays[k] == null);
  const cleared = Object.keys(st.flagDays ?? {}).filter((k) => prev[k] && !now[k]); // only switches seen turning off (time-state flags share this map)
  if (!newly.length && !cleared.length) return;
  const flagDays = { ...st.flagDays };
  for (const k of cleared) delete flagDays[k];
  for (const k of newly) flagDays[k] = st.day;
  await write({ ...st, flagDays }, "flag-days");
}

// ── content ──────────────────────────────────────────────────────────────────
async function loadContent() {
  const url = `worlds/${game.world.id}/content/time.json`;
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    S.content = { calendar: j.calendar ?? {}, routines: j.routines ?? [] };
    log(`content loaded: ${S.content.routines.length} routines`);
  } catch (e) {
    warn(`no ${url} (${e.message}); using an empty calendar`);
    S.content = { calendar: {}, routines: [] };
  }
}

// ── public API ───────────────────────────────────────────────────────────────
const API = {
  core: Core,
  get enabled() { return S.enabled; },
  get calendar() { return S.content.calendar; },
  get routines() { return S.content.routines; },
  state: readState,
  context,
  label: () => Core.label({ ...readState() }, S.content.calendar),
  forecast: (n = 3) => Core.forecast(readState(), S.content.calendar, n),
  watchTargets: () => Core.watchTargets(readState(), S.content.calendar, 4, switchMap()),
  dateOf: (day) => Core.dateOf(day, S.content.calendar),
  weatherAt: (day, period) => Core.weatherAt(readState(), S.content.calendar, day, period),
  matches: (cond) => Core.matches(cond, context()),
  canUseWatch: (userId = game.user.id) => !!game.users.get(userId)?.isGM || (S.controllerId != null && S.controllerId === userId),
  controllerId: () => S.controllerId,
  request: (op, args = {}) => netRequest(REQ, { op, ...args }),
  reloadContent: loadContent,
  /** Camp rest (rest-api.js awaits this): next morning. Acting GM only; skipped where the clock is off. */
  onRest: async () => {
    if (!S.enabled || !isActingGM()) return { ok: false, reason: "off" };
    return handle({ op: "sleep", requesterUserId: game.user.id });
  },
};

Hooks.once("init", () => {
  globalThis.FU = globalThis.FU ?? {};
  globalThis.FU.Time = API;
});

Hooks.once("ready", async () => {
  S.enabled = enabled();
  if (!S.enabled) return;
  installNet();
  registerHandler(REQ, RES, handle);
  await loadContent();
  try { await GS()?.refresh?.(); } catch { /* */ }
  const st = readState();
  S.lastStamp = Core.stamp(st.day, st.period);
  S.lastSwitches = switchMap();
  await refreshController();
  if (isActingGM() && !partyActor()?.flags?.[MOD]?.[FLAG]) await serial(() => (partyActor()?.flags?.[MOD]?.[FLAG] ? null : write(Core.initialState(), "init")));
  log(`ready: ${API.label()}`);
  Hooks.callAll("fuTimeReady", { state: readState(), context: context() });
});

// Every client: notice clock changes on the party actor (also after a save load).
Hooks.on("updateActor", (actor, change, options) => {
  if (!S.enabled || actor?.id !== partyActor()?.id || options?.fuTimeInternal) return;
  const touchedTime = foundry.utils.hasProperty(change, `flags.${MOD}.${FLAG}`) || foundry.utils.hasProperty(change, `flags.${MOD}.-=${FLAG}`);
  if (foundry.utils.hasProperty(change, "system.props.global_switch_table")) trackSwitchDays();
  if (!touchedTime) return;
  const st = readState();
  const stamp = Core.stamp(st.day, st.period);
  const from = S.lastStamp == null ? null : Core.fromStamp(S.lastStamp);
  S.lastStamp = stamp;
  Hooks.callAll("fuTimeChanged", { from, to: { day: st.day, period: st.period }, reason: options?.fuTimeReason ?? "update", context: context() });
});

// The Main Controller lives on the Current Game actor's flags; no hook fires on a hand-over.
Hooks.on("updateActor", () => { if (S.enabled) refreshController(); });
Hooks.on("userConnected", () => { if (S.enabled) setTimeout(refreshController, 300); });
