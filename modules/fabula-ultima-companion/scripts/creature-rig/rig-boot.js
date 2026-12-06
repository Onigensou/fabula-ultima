// ============================================================================
// creature-rig/rig-boot.js — boot wiring for the creature rig (docs/creature-rig.md)
//
// init: the host (setting, hooks, built-in defs), then the public API (FUCompanion.api.creatureRig). The API
// is imported dynamically so a broken rig-api.js costs only the trigger API, never the host or the module.
// Then the soul-fx intake hold driver (rig-intake-hold.js), also dynamic.
// ============================================================================

import { initCreatureRigs } from "./rig-host.js";

Hooks.once("init", () => {
  try { initCreatureRigs(); } catch (e) { console.warn("[fu creature-rig] host failed to boot", e); return; }
  import("./rig-api.js")
    .then((m) => m.initCreatureRigApi?.())
    .then(bootIntakeHold)
    .catch((e) => console.warn("[fu creature-rig] rig-api.js did not load (no trigger API)", e));
});

// The held pose behind a soul-fx intake loop ("Soul Inhaled": Nidhogg holds his jaw cracked while a fragment is drawn
// into his mouth). Every client: the loop is local drawing, so is the pose. Same module instance as soul-fx-runtime's
// static import (same URL). A failure costs the pose only.
function bootIntakeHold() {
  Promise.all([import("./rig-intake-hold.js"), import("../conflict-event/soul-fx/soul-fx-intake.js")])
    .then(([hold, intake]) => {
      const d = hold.createIntakeHoldDriver({ rig: () => globalThis.FUCompanion?.api?.creatureRig ?? null });
      intake.setIntakeHoldDriver({ start: d.start, stop: d.stop });
      Hooks.on("oni:animationStart", (p) => { try { d.onAnimationStart(p); } catch (e) { console.warn("[fu creature-rig] inhale hold release failed", e); } });
      globalThis.__ONI_INTAKE_HOLD__ = d;   // debug: __ONI_INTAKE_HOLD__.live()
    })
    .catch((e) => console.warn("[fu creature-rig] intake hold driver did not load (no held pose)", e));
}
