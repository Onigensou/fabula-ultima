// ============================================================================
// Playtest Console PT-D — entry: event Fast-forward / Skip / Emergency End,
// battle shortcuts. Mistilteinn GM only (through "oniPlaytestReady").
// ----------------------------------------------------------------------------
// window.oni.PlaytestHooks is the one object the shared engine reads (see
// CONTRACT.md §8). It exists only after the console is ready on a Mistilteinn
// GM client; anywhere else it is missing and every engine hook is skipped.
// ============================================================================
import { installEvents } from "./pt-d-events.js";
import { installBattle } from "./pt-d-battle.js";

const TAG = "[ONI][Playtest][PT-D]";

function installPtD(PT) {
  if (window.oni?.PlaytestHooks?.ptD) return;   // hot reload: once
  const hooks = { ptD: true };
  try {
    const events = installEvents(PT, hooks);
    const battle = installBattle(PT, hooks);
    window.oni.PlaytestHooks = Object.freeze(hooks);
    // Developer / test handle (GM console only): window.oni.PlaytestPtD
    window.oni.PlaytestPtD = Object.freeze({ events, battle });
    console.info(TAG, "Fast-forward and battle shortcuts ready.");
  } catch (e) {
    console.error(TAG, "install failed", e);
  }
}

if (window.oni?.Playtest) installPtD(window.oni.Playtest);
else Hooks.once("oniPlaytestReady", installPtD);
