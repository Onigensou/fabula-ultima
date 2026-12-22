// Seat autopilot — the sim's DECISIONS for CHOSEN characters only, in real play.
//
// sim-attach hands EVERY choice of a battle to the sim, the party included. A
// playtest usually wants something narrower: the user plays one character and
// the characters nobody is logged in as (Zarg, Keren) should stop parking the
// battle on the GM desk. Their prompts are routine — "take High Speed?", "react
// with Protect?", "which element?" — and every one of them waited on a human (or
// on Claude spotting it in the DOM, reading it and clicking).
//
// So this is a SEPARATE layer, not a mode of SimMode: SimMode.active stays false,
// every balance sim keeps reading exactly the switches it read before, and the
// seat checks are an extra "or this character is seated" at the decision sites
// that concern ONE character:
//   • its turn and free actions          enemy-autopilot / state-handlers DECLARE
//   • picking it from the party's pool   state-handlers TURN_START (only when the
//                                        whole pool is seated — order stays human
//                                        while a human still has to act)
//   • its standalone reactions/passives  standalone-reactions (take / pass)
//   • its pills on any action card       action-card (reaction brain, own rows)
//   • its own action card's confirm      action-card (+ invoke brain)
//   • its incoming-damage asks           skill-effects (Mercy, Unbreakable…)
//   • its check panels / Opportunities   ONI.CheckRequester / OpportunitySystem
//   • menus that open DURING its action  list / target / attribute pickers and
//                                        die swaps (see actingNow below)
// Enemies keep the enemy autopilot (its own GM toggle); unseated party members
// keep every prompt.
//
// Console, on the HOST GM's page:
//   FUCompanion.api.experimental.sim.seat(["Zarg", "Keren"])
//   FUCompanion.api.experimental.sim.seat({ Zarg: { passives: { "High Speed": false } }, Keren: {} })
//   FUCompanion.api.experimental.sim.unseat()        // everyone; or unseat("Zarg")
//   FUCompanion.api.experimental.sim.seats()          // who is seated, with what policy
// or sim.attach({ only: ["Zarg", "Keren"] }) — the watched-sim spelling of the same.
//
// Safety: GM host only; off by default; a character whose owner is LOGGED IN is
// refused unless `force: true` (the player would watch their own prompts answer
// themselves); every seat ends when the battle does (fu-director-stopped) and
// after ARM_TIMEOUT_MS when no battle starts. No dice are touched.

import { log, warn } from "../logger.js";
import { SimMode } from "./sim-mode.js";

export const SEAT_ARM_TIMEOUT_MS = 5 * 60_000;
const OWNER = 3;   // CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER

// actorId → { actorId, name, passives: { [carrierName]: boolean }, reactions: "apply"|"skip" }
const _seats = new Map();
let _hooks = null;      // { stop, start, armTimer }
let _skipStops = 0;     // stops of an already-ending battle to ignore — see seat()
let _acting = null;     // actorId of the creature whose DECLARE is the latest — see actingNow
const _ctx = [];        // seated actorIds whose chain is running — see withSeatContext

// ── Pure helpers (exported for the unit test) ───────────────────────────────

/** The actor id behind anything a decision site holds: Actor, token doc, combatant, snapshot, uuid. */
export function actorIdOf(x) {
  if (!x) return null;
  if (typeof x === "string") {
    const m = /(?:^|\.)Actor\.([A-Za-z0-9]{16})/.exec(x);
    return m ? m[1] : (/^[A-Za-z0-9]{16}$/.test(x) ? x : null);
  }
  // A DirectorCombatant carries actorDoc; a token doc carries actorId; a snapshot
  // carries actorId / actorUuid. An Actor (incl. a linked token's actor) has id.
  if (x.actorDoc) return actorIdOf(x.actorDoc);
  if (x.documentName === "Actor") {
    // An unlinked token's synthetic actor shares its base id only through the token.
    return x.isToken ? (x.token?.actorId ?? x.id ?? null) : (x.id ?? null);
  }
  if (x.actorId) return String(x.actorId);
  if (x.actorUuid) return actorIdOf(x.actorUuid);
  if (x.actor) return actorIdOf(x.actor);
  if (x.id && /^[A-Za-z0-9]{16}$/.test(String(x.id))) return String(x.id);
  return null;
}

/** Normalise seat input: ["Zarg", …] | "Zarg" | { Zarg: { passives, reactions }, … } → [{ key, policy }]. */
export function normaliseSeatInput(input) {
  if (input == null) return [];
  if (typeof input === "string") return [{ key: input, policy: {} }];
  if (Array.isArray(input)) return input.filter((k) => k != null && k !== "").map((k) => ({ key: k, policy: {} }));
  if (typeof input === "object") return Object.entries(input).map(([key, policy]) => ({ key, policy: policy && typeof policy === "object" ? policy : {} }));
  return [];
}

/** A standalone candidate's verdict under a seat policy: true (take) / false (pass). */
export function passiveVerdict(seat, candidate) {
  const name = String(candidate?.carrierName ?? "");
  const map = seat?.passives ?? {};
  for (const [k, v] of Object.entries(map)) {
    if (name.includes(k) || (k && k.includes(name) && name)) return !!v;
  }
  // Default = the sim's standalone policy: take it (sim-mode installShims sets the
  // harness flag to `true` for every run). A seat can say reactions: "skip".
  return seat?.reactions !== "skip";
}

/** The logged-in non-GM users who own this actor (they would see their own prompts auto-answered). */
export function activeOwners(actor, users = globalThis.game?.users) {
  const out = [];
  const own = actor?.ownership ?? {};
  for (const u of users ?? []) {
    if (!u?.active || u.isGM) continue;
    const lvl = own[u.id] ?? own.default ?? 0;
    if (lvl >= OWNER) out.push(u);
  }
  return out;
}

// ── Queries the engine asks ──────────────────────────────────────────────────

/** Is anyone seated? Cheap gate for the hot paths. */
export function anySeated() { return _seats.size > 0; }

/** Does the seat autopilot decide for this creature? (Never while a full sim runs — it decides for everyone.) */
export function decidesFor(x) {
  if (!_seats.size || SimMode.active) return false;
  const id = actorIdOf(x);
  return !!id && _seats.has(id);
}

export function seatOf(x) {
  const id = actorIdOf(x);
  return id ? (_seats.get(id) ?? null) : null;
}

/** Standalone reaction verdict for a seated reactor; null when the reactor is not seated. */
export function standaloneChoice(reactor, candidate) {
  if (!decidesFor(reactor)) return null;
  const seat = seatOf(reactor);
  const v = passiveVerdict(seat, candidate);
  log(`[SEAT] ${seat.name}: ${v ? "takes" : "passes"} "${candidate?.carrierName ?? "?"}"`);
  return v;
}

// The creature whose action is being declared/resolved right now. DECLARE stamps
// it for EVERY declarer (seated or not), so it moves on with the battle by itself.
// Menus that open mid-action (an element pick, Barrage's extra target, a die swap)
// carry no "who is this for" — but a human player's menus travel to THEIR client
// through remotePick and never reach a local GM picker. So a local GM-side picker
// that opens while a seated creature is acting is that creature's: auto-pick it.
let _actingName = null; // display name of that declarer (pending-choices names the command menu with it)
export function noteDeclarer(x) { _acting = actorIdOf(x); _actingName = x?.name ?? x?.actorDoc?.name ?? x?.actor?.name ?? null; }
/** A user by id from game.users (a Collection; tests mock it as an array). */
export function userById(id) {
  const users = globalThis.game?.users;
  if (!id || !users) return null;
  if (typeof users.get === "function") return users.get(id) ?? null;
  return Array.from(users).find((u) => u?.id === id) ?? null;
}
/** The latest declarer's name, seated or not (null before the first DECLARE). */
export function lastDeclarerName() { return _actingName; }
export function actingNow() {
  if (!_seats.size || SimMode.active) return false;
  // A seated reactor's own chain (a conflict-start passive that asks something,
  // on nobody's turn) outranks the declarer for the time it runs.
  if (_ctx.length) return _seats.has(_ctx[_ctx.length - 1]);
  return !!_acting && _seats.has(_acting);
}

// Run fn() as a SEATED creature's chain: pickers inside it auto-pick. Only for
// chains that run in sequence on the host (standalone auto-fires).
export async function withSeatContext(x, fn) {
  const id = actorIdOf(x);
  if (!id || !decidesFor(id)) return await fn();
  _ctx.push(id);
  try { return await fn(); }
  finally { const i = _ctx.lastIndexOf(id); if (i >= 0) _ctx.splice(i, 1); }
}

// A remote pick routed to a LOGGED-IN human also opens a racing copy on the GM's
// screen (remote-pick.js). That copy is the human's choice, never a seat's, so
// while one is open no local picker auto-picks for a seat.
let _humanPicks = 0;
export function humanPickOpened() { _humanPicks++; }
export function humanPickClosed() { _humanPicks = Math.max(0, _humanPicks - 1); }

/** Should a GM-local picker opening RIGHT NOW answer itself for a seat? */
export function seatAutoPick() { return _humanPicks === 0 && actingNow(); }

// ── Seat / unseat ────────────────────────────────────────────────────────────

function findActor(key) {
  const actors = globalThis.game?.actors;
  if (!actors) return null;
  if (typeof key === "object" && key?.documentName === "Actor") return key;
  const s = String(key ?? "").trim();
  if (!s) return null;
  const byId = actors.get?.(s) ?? (actorIdOf(s) ? actors.get?.(actorIdOf(s)) : null);
  if (byId) return byId;
  const lc = s.toLowerCase();
  const list = actors.contents ?? [...actors];
  // Exact name first, then a party member whose name starts with it ("Zarg" → "Zarg the Archer").
  return list.find((a) => a.name?.toLowerCase() === lc)
    ?? list.find((a) => a.hasPlayerOwner && a.name?.toLowerCase().startsWith(lc))
    ?? null;
}

const bd = () => globalThis.FUCompanion?.api?.experimental?.battleDirector ?? null;

/**
 * Seat characters. Returns { seated: [names], refused: [{ key, why }] }.
 * opts.force: seat even a character whose owner is logged in.
 */
export async function seat(input, { force = false, armTimeoutMs = SEAT_ARM_TIMEOUT_MS } = {}) {
  const game = globalThis.game;
  const out = { seated: [], refused: [] };
  if (!game?.user?.isGM) { warn("[SEAT] GM only"); out.refused.push({ key: "*", why: "GM only" }); return out; }
  if (SimMode.active) { warn("[SEAT] a full sim is running — it already decides for everyone"); out.refused.push({ key: "*", why: "sim active" }); return out; }

  // The FSM — and so every decision site — runs on ONE client.
  const api = bd();
  // A battle that is already ENDING is not the one being seated for: its stop must
  // not clear these seats (staging test 2026-12-22 — seat() right after a Battle End
  // Confirm lost both seats to the old battle's fu-director-stopped).
  const endingState = (() => { try { return String(api?.getActiveDirector?.()?.state ?? ""); } catch { return ""; } })();
  const ending = !!api?.isRunning?.() && /END|STOP/i.test(endingState);
  const running = !!api?.isRunning?.() && !ending;
  if (running) {
    const host = api?.host?.();
    if (host && host.amHost === false) {
      const why = `this client does not host the battle (${host.hostName ?? "?"} does)`;
      warn(`[SEAT] ${why}`); out.refused.push({ key: "*", why }); return out;
    }
  } else {
    let main = null;
    try { main = (await import("../director-host.js")).mainGM?.() ?? null; } catch { main = game.users?.activeGM ?? null; }
    if (main && main.id !== game.user.id) {
      const why = `the battle will be hosted by ${main.name} (main GM)`;
      warn(`[SEAT] ${why}`); out.refused.push({ key: "*", why }); return out;
    }
  }

  for (const { key, policy } of normaliseSeatInput(input)) {
    const actor = findActor(key);
    if (!actor) { out.refused.push({ key: String(key), why: "no such actor" }); continue; }
    const owners = activeOwners(actor, game.users);
    if (owners.length && !force) {
      out.refused.push({ key: actor.name, why: `${owners.map((u) => u.name).join(", ")} is logged in as this character (pass force: true to seat anyway)` });
      continue;
    }
    _seats.set(actor.id, {
      actorId: actor.id,
      name: actor.name,
      passives: { ...(policy.passives ?? {}) },
      reactions: policy.reactions === "skip" ? "skip" : "apply",
    });
    out.seated.push(actor.name);
  }
  for (const r of out.refused) warn(`[SEAT] refused ${r.key}: ${r.why}`);
  if (_seats.size) {
    if (ending && !_hooks) _skipStops = 1;
    armLifecycle(running, armTimeoutMs);
    installShims();
  }
  log(`[SEAT] seated: ${[..._seats.values()].map((s) => s.name).join(", ") || "nobody"}`);
  return out;
}

/** Unseat one character (name/id) or, with no argument, everyone. */
export function unseat(key = null, reason = "manual") {
  if (key != null) {
    const a = findActor(key);
    const id = a?.id ?? actorIdOf(key);
    if (id) _seats.delete(id);
  } else {
    _seats.clear();
  }
  if (!_seats.size) teardown(reason);
  return listSeats();
}

export function listSeats() {
  return [..._seats.values()].map((s) => ({ name: s.name, actorId: s.actorId, reactions: s.reactions, passives: { ...s.passives } }));
}

function armLifecycle(running, armTimeoutMs) {
  if (_hooks) return;
  const H = globalThis.Hooks;
  _hooks = { stop: null, start: null, armTimer: null };
  if (H) _hooks.stop = H.on("fu-director-stopped", ({ reason } = {}) => {
    if (_skipStops > 0) { _skipStops--; log("[SEAT] the previous battle stopped — seats kept for the next one"); return; }
    unseat(null, `director stopped${reason ? ` (${reason})` : ""}`);
  });
  if (!running) {
    if (H) _hooks.start = H.once("fu-director-started", () => {
      if (_hooks?.armTimer) { clearTimeout(_hooks.armTimer); _hooks.armTimer = null; }
      log("[SEAT] battle started with seats");
    });
    _hooks.armTimer = setTimeout(() => {
      if (!bd()?.isRunning?.()) unseat(null, `no battle started within ${Math.round(armTimeoutMs / 1000)} s`);
    }, Math.max(1000, Number(armTimeoutMs) || SEAT_ARM_TIMEOUT_MS));
  }
}

function teardown(reason) {
  const H = globalThis.Hooks;
  if (_hooks) {
    try { if (_hooks.stop != null) H?.off("fu-director-stopped", _hooks.stop); } catch {}
    try { if (_hooks.start != null) H?.off("fu-director-started", _hooks.start); } catch {}
    if (_hooks.armTimer) clearTimeout(_hooks.armTimer);
    _hooks = null;
  }
  _skipStops = 0;
  restoreShims();
  _acting = null;
  _ctx.length = 0;
  log(`[SEAT] all seats cleared: ${reason}`);
}

// ── ONI shims: check panels + Opportunities, seated actors only ─────────────
// Same two systems sim-mode shims, but per actor: a request that is ALL seated
// actors takes the silent path (same roll, no panel); anything else is untouched.
// Wrapped around whatever is installed, and only restored if still ours.
let _shim = null;   // { cr, opp, crWrap, oppWrap }

function anyOfSeated(actors) {
  const list = Array.isArray(actors) ? actors : [actors];
  return list.some((a) => decidesFor(a));
}

// A check that mixes seated and unseated characters keeps its one shared panel
// (one session, one result), so the seated characters' slots are played on it:
// roll their dice, then confirm, exactly the buttons a person would press. Slot
// ids are "<actorUuid>#<n>" (check-requester/cr-api.js). Runs until the request settles.
export function slotActorOf(slotId) { return String(slotId ?? "").split("#")[0] || null; }
function playSeatedSlots(promise) {
  const doc = globalThis.document;
  if (!doc) return promise;
  const tick = () => {
    const root = doc.getElementById("oni-cr-backdrop");
    if (!root) return;
    for (const b of root.querySelectorAll(".oni-cr-roll-btn:not(:disabled):not(.is-done)")) {
      if (decidesFor(slotActorOf(b.dataset?.slot))) { try { b.click(); } catch {} }
    }
    for (const b of root.querySelectorAll(".oni-cr-confirm-btn:not(:disabled)")) {
      if (b.style?.display === "none" || !b.getClientRects?.().length) continue;
      if (decidesFor(slotActorOf(b.dataset?.slot))) { try { b.click(); } catch {} }
    }
  };
  const timer = setInterval(tick, 350);
  const done = () => clearInterval(timer);
  Promise.resolve(promise).then(done, done);
  return promise;
}

function allSeated(actors) {
  const list = Array.isArray(actors) ? actors : [actors];
  return list.length > 0 && list.every((a) => decidesFor(a));
}

function installShims() {
  if (_shim) return;
  const ONI = globalThis.ONI;
  if (!ONI) return;
  const cr = ONI.CheckRequester ?? null;
  const opp = ONI.OpportunitySystem ?? null;
  _shim = { cr, opp, crWrap: null, oppWrap: null };
  if (cr?.request) {
    _shim.crWrap = {
      ...cr,
      request: (actors, options = {}) => {
        if (allSeated(actors)) return cr.request(actors, { ...options, mode: "silent" });
        if (anyOfSeated(actors) && options?.mode !== "silent") return playSeatedSlots(cr.request(actors, options));
        return cr.request(actors, options);
      },
      requestOne: (actor, options = {}) => cr.requestOne(actor, decidesFor(actor) ? { ...options, mode: "silent" } : options),
      // A cost roll (roll_dice "interactive": Stubborn Scion's Bodyguard Fatigue)
      // waits for its owner's click. A seated owner never clicks: show the same
      // overlay but let it close itself (rollCost's timeout rolls the die), as a
      // watched sim does.
      ...(typeof cr.rollCost === "function" ? {
        rollCost: (args = {}) => decidesFor(args?.actorUuid ?? args?.actorId)
          ? cr.rollCost({ ...args, timeoutMs: 3000 })
          : cr.rollCost(args),
      } : {}),
    };
    ONI.CheckRequester = _shim.crWrap;
  }
  if (opp?.offer) {
    _shim.oppWrap = {
      ...opp,
      offer: async (args = {}) => {
        if (!decidesFor(args?.actorUuid ?? args?.actorId)) return opp.offer(args);
        const { simOpportunity } = await import("./opportunity-brain.js");
        return simOpportunity(args);
      },
    };
    ONI.OpportunitySystem = _shim.oppWrap;
  }
}

function restoreShims() {
  const ONI = globalThis.ONI;
  if (!_shim || !ONI) { _shim = null; return; }
  if (_shim.crWrap && ONI.CheckRequester === _shim.crWrap) ONI.CheckRequester = _shim.cr;
  if (_shim.oppWrap && ONI.OpportunitySystem === _shim.oppWrap) ONI.OpportunitySystem = _shim.opp;
  _shim = null;
}

// For the unit test only.
export function _resetForTest() { _seats.clear(); _acting = null; _ctx.length = 0; _humanPicks = 0; _hooks = null; _shim = null; }
export function _seatForTest(actorId, name, policy = {}) {
  _seats.set(actorId, { actorId, name, passives: { ...(policy.passives ?? {}) }, reactions: policy.reactions === "skip" ? "skip" : "apply" });
}

export const Seats = {
  seat, unseat, list: listSeats, any: anySeated, decidesFor, seatOf,
  standaloneChoice, noteDeclarer, actingNow, withSeatContext, seatAutoPick,
};
