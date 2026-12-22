// Watched sim — the balance sim's DECISIONS on a REAL battle someone is watching.
//
// sim-run.run() builds its own battle: it clones the party, starts a LEAN director
// (no cinematics, no Battle End screen), polls it and caps it by round. A watched
// run needs none of that. The battle is started the real way (the scene's GM
// button → the director on the host GM) and plays every show; only the choices are
// the sim's: the player brain for the party, the AI for everyone, the reaction /
// invoke / opportunity brains on every card, defaults on every prompt.
//
// So attach() is SimMode.begin() with the watched config and nothing else that
// sim-run does, plus the one guarantee sim-run's `finally` gave: the sim ENDS when
// the battle does (the director's `fu-director-stopped` hook), so a leaked flag can
// never answer the next real battle's cards for its GM. Everything decision-relevant
// lives in begin() (shims, harness flag, damage decider) and in the per-run state
// the brains write themselves (focus, budgets, declarations, hints) — the run loop's
// watchdog and caps are about ending a headless run, not about choosing.
//
// Call it on the HOST GM's page (the client that runs the FSM), either just before
// pressing the battle's start button (safe: conflict_start passives and free
// actions are then already the sim's) or on a running battle. Console:
//   await FUCompanion.api.experimental.sim.attach()      // run-23 policy, watched
//   await FUCompanion.api.experimental.sim.detach()      // manual stop

import { log, warn } from "../logger.js";
import { SimMode, forceEndSim } from "./sim-mode.js";
import { Journal } from "./sim-journal.js";

// The balance-run policy (run 23: sim-run defaults + SC.startBattle's), watched.
// Round caps are null: a watched battle ends the real way (the round budget is a
// sim-run verdict, gated off in state-handlers for a watched run anyway).
export const WATCHED_DEFAULTS = Object.freeze({
  pace: "watch",
  present: true,
  reactions: "apply",
  opportunities: "advantage",
  forceReactions: null,
  enemyZp: null,
  expectedRounds: null,
  maxRounds: null,
});

// Pure: the config attach() begins with. `present` is not negotiable here — an
// unwatched run is sim-run's job.
export function watchedConfig(overrides = {}) {
  const o = overrides && typeof overrides === "object" ? overrides : {};
  return { ...WATCHED_DEFAULTS, ...o, present: true };
}

// How long an armed attach waits for a director before it gives up (and ends the
// sim) — a start that never happens must not leave the flag set.
export const ARM_TIMEOUT_MS = 5 * 60_000;

const bd = () => globalThis.FUCompanion?.api?.experimental?.battleDirector ?? null;
let _att = null;   // { stopHook, startHook, armTimer, reason }

/**
 * Begin a watched sim on this (host) client. Returns the resolved config, or null
 * when refused. `armTimeoutMs`: with no battle running yet, end the sim if none
 * starts within this long.
 */
export async function attach(overrides = {}, { armTimeoutMs = ARM_TIMEOUT_MS } = {}) {
  if (!game.user?.isGM) { warn("[SIM] attach: GM only"); return null; }
  // attach({ only: ["Zarg", "Keren"] }) — the sim decides for THOSE characters
  // only and everything else stays real play: that is the seat autopilot
  // (seat-autopilot.js), not a sim run. `force` seats a logged-in player's PC.
  if (overrides && typeof overrides === "object" && overrides.only != null) {
    const { seat } = await import("./seat-autopilot.js");
    return await seat(overrides.only, { force: overrides.force === true, armTimeoutMs });
  }
  if (SimMode.active || _att) { warn("[SIM] attach: a sim is already active — detach() first"); return null; }
  const api = bd();
  const running = !!api?.isRunning?.();
  // The FSM runs on ONE client; the sim's branches only fire there. A running
  // battle names its host; before one starts, the start goes to the main GM.
  if (running) {
    const host = api?.host?.();
    if (host && host.amHost === false) {
      warn(`[SIM] attach: this client does not host the battle (${host.hostName ?? "?"} does) — call attach() there`);
      return null;
    }
  } else {
    let main = null;
    try { main = (await import("../director-host.js")).mainGM?.() ?? null; } catch { main = game.users?.activeGM ?? null; }
    if (main && main.id !== game.user.id) {
      warn(`[SIM] attach: the battle will be hosted by ${main.name} (main GM) — call attach() there`);
      return null;
    }
  }

  const config = SimMode.begin(watchedConfig(overrides));
  try { Journal.begin(foundry.utils.randomID(), { ...config, watched: true, attachedTo: running ? "running battle" : "next battle" }); } catch {}
  SimMode.note("start", `watched sim attached to ${running ? "the running battle" : "the next battle"} — decisions: sim, presentation: real play`);

  _att = { stopHook: null, startHook: null, armTimer: null };
  _att.stopHook = Hooks.on("fu-director-stopped", ({ reason } = {}) => { detach(`director stopped${reason ? ` (${reason})` : ""}`); });
  if (!running) {
    _att.startHook = Hooks.once("fu-director-started", () => {
      if (_att?.armTimer) { clearTimeout(_att.armTimer); _att.armTimer = null; }
      SimMode.note("start", "battle started under the watched sim");
    });
    _att.armTimer = setTimeout(() => {
      if (!bd()?.isRunning?.()) detach(`no battle started within ${Math.round(armTimeoutMs / 1000)} s`);
    }, Math.max(1000, Number(armTimeoutMs) || ARM_TIMEOUT_MS));
  }
  log(`[SIM] watched attach — ${running ? "running battle" : "armed for the next battle"}`);
  return config;
}

/** End the watched sim (idempotent). Ends sim mode FIRST, then writes the journal. */
export async function detach(reason = "manual") {
  const att = _att;
  if (!att) {
    // No watched sim — clear any seats instead, so detach() always means "stop".
    try {
      const S = await import("./seat-autopilot.js");
      if (S.anySeated()) { S.unseat(null, reason); return { reason, seats: "cleared" }; }
    } catch {}
    return null;
  }   // never ends a sim it did not start (a sim-run balance run)
  _att = null;
  try { Hooks.off("fu-director-stopped", att.stopHook); } catch {}
  if (att.startHook != null) { try { Hooks.off("fu-director-started", att.startHook); } catch {} }
  if (att.armTimer) clearTimeout(att.armTimer);
  SimMode.note("end", `watched sim detached: ${reason}`);
  forceEndSim(`watched: ${reason}`);
  let journalPath = null;
  try { journalPath = await Journal.flush({ watched: true, reason }); } catch (e) { warn("[SIM] watched journal flush threw", e); }
  return { reason, journalPath };
}

export function isAttached() { return !!_att; }
