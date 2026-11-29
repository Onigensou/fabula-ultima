// ============================================================================
// Camp System — Sleep Sequence UI
//
// Fades screen to black, calls RestAPI.perform() (GM only), then fades back.
// All clients get the visual; data changes are GM-driven via RestAPI.
// ============================================================================
(() => {
  const CAMP       = globalThis.CampSystem ??= {};
  const TAG        = "[CampSystem][SleepUI]";
  const SCREEN_ID  = "oni-camp-sleep-screen";

  const SLOW_MS    = 15000;   // a rest still black after this shows "Resting…"
  const MORNING_MS = 10000;   // putting members to bed may not hold the ceremony

  let _resting = false;   // a canvas redraw re-enters run(); the rest runs once

  CAMP.SleepUI = {
    async run() {
      _ensureScreen();
      await _fadeToBlack();
      _armSlowNote();

      // PRIMARY GM only. run() executes on every client via the phase hook, so
      // an `isGM` gate lets BOTH GM clients perform the rest: two jingle
      // broadcasts, two AE sweeps, and campRestCharges decremented twice (food
      // buffs silently expiring a rest early). See shared/primary-gm.js.
      if (globalThis.FUCompanion?.isPrimaryGM?.() && !_resting) {
        _resting = true;
        try {
          await CAMP.RestAPI.perform();
        } catch (e) {
          console.error("[CampSystem][SleepUI]", "RestAPI.perform() failed:", e);
        }
        await new Promise(r => setTimeout(r, 500));
        // Morning, unseen: every member into their own bed (camp-walk.js).
        // Before the save ceremony, so a save taken there wakes them in bed.
        try {
          const done = await Promise.race([
            Promise.resolve(CAMP.Walk?.morning?.()).then(() => true),
            new Promise(r => setTimeout(() => r(false), MORNING_MS)),
          ]);
          if (!done) console.warn(TAG, `Putting members to bed took over ${MORNING_MS / 1000} s; moving on.`);
        } catch (e) {
          console.error("[CampSystem][SleepUI]", "Putting members to bed failed:", e);
        }
        _resting = false;
        // The screen STAYS black: the save ceremony plays out on top of it and
        // hands off to SET_OUT_LOBBY (or the title screen) when it resolves.
        await CAMP.State.setPhase(CAMP.PHASE.REST_SAVE_PROMPT);
      }
      // Non-GM clients wait for the updateSetting hook to change the phase,
      // which triggers camp-bootstrap to draw the save panel over the black.
    },

    fadeIn() {
      _clearSlowNote();
      _fadeFromBlack();
    },

    /** The same black curtain, without the rest. Resolves once fully black. */
    async fadeOut() {
      _ensureScreen();
      await _fadeToBlack();
    },

    cleanup() {
      _clearSlowNote();
      const el = document.getElementById(SCREEN_ID);
      if (el) { el.classList.remove("dark"); }
    },
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function _ensureScreen() {
    if (document.getElementById(SCREEN_ID)) return;
    const el = document.createElement("div");
    el.id = SCREEN_ID;
    document.body.appendChild(el);
  }

  // A long rest (a big shop restock, a slow host) says so instead of looking
  // frozen. Any phase change takes the note off again.
  let _slowTimer = null;
  function _armSlowNote() {
    _clearSlowNote();
    if (CAMP.State?.getPhase?.() !== CAMP.PHASE.SLEEPING) return;
    _slowTimer = setTimeout(() => {
      const el = document.getElementById(SCREEN_ID);
      if (!el?.classList.contains("dark") || CAMP.State?.getPhase?.() !== CAMP.PHASE.SLEEPING) return;
      const note = document.createElement("div");
      note.className = "oni-camp-sleep-note";
      note.textContent = "Resting…";
      el.appendChild(note);
      requestAnimationFrame(() => requestAnimationFrame(() => note.classList.add("show")));
    }, SLOW_MS);
  }
  function _clearSlowNote() {
    clearTimeout(_slowTimer);
    _slowTimer = null;
    document.querySelectorAll(`#${SCREEN_ID} .oni-camp-sleep-note`).forEach(n => n.remove());
  }

  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === `${CAMP.MODULE_ID}.${CAMP.SETTING.PHASE}`
      && CAMP.State?.getPhase?.() !== CAMP.PHASE.SLEEPING) _clearSlowNote();
  });

  function _fadeToBlack() {
    return new Promise(resolve => {
      const el = document.getElementById(SCREEN_ID);
      if (!el) return resolve();
      // Double-rAF: let the browser paint opacity:0 before adding .dark,
      // otherwise the element goes from "not rendered" → opacity:1 with no transition.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        el.classList.add("dark");
        setTimeout(resolve, 1300); // matches CSS transition duration
      }));
    });
  }

  function _fadeFromBlack() {
    return new Promise(resolve => {
      const el = document.getElementById(SCREEN_ID);
      if (!el) return resolve();
      el.classList.remove("dark");
      setTimeout(resolve, 1300);
    });
  }

  console.debug(TAG, "Sleep UI loaded.");
})();
