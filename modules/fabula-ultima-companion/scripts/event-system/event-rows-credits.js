/**
 * [ONI] Event System — Play Credits
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-credits.js
 *
 * What this does:
 * - Registers the "Play Credits" event action: starts the ending credits
 *   (scripts/credits/credits-roll.js) for everyone.
 * - "Wait for completion" holds the event until the credits are over (or the
 *   GM skips them), so rows after it run once the screen is back.
 * - No story entry point uses it yet (2026-12-15): it is here so the ending
 *   cutscene can end on it.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-flow.js, credits-roll.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsCredits]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsCredits?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const EventRegistry = window.oni.EventSystem.EventRegistry;
  if (!EventRegistry) {
    console.error(INSTALL_TAG, "Missing EventRegistry. Check load order.");
    return;
  }

  const TYPE = "playCredits";
  // QA1 12-27: the row's label follows the game profile. Mystery of Mistilteinn already rolls its own credits data
  // (GameProfile asset creditsData), but the GM-facing summary still said Dragonslayer.
  const gameName = () => globalThis.FU?.GameProfile?.get?.()?.name ?? "The Legend of Dragonslayer";
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // Resolves when the credits end (finished or skipped), or after `capMs`.
  function waitForEnd(capMs) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        Hooks.off("oniCreditsEnded", hookId);
        clearTimeout(timer);
        resolve();
      };
      const hookId = Hooks.on("oniCreditsEnded", finish);
      const timer = setTimeout(finish, capMs);
    });
  }

  EventRegistry.register({
    type: TYPE,
    label: "Play Credits",
    category: "Screen",
    defaultData: { type: TYPE, wait: true },
    prepare: (row) => { row.wait = row.wait !== false; },
    summary: () => `Ending credits (${gameName()})`,
    execute: async (row) => {
      const Credits = window.oni.Credits;
      if (!Credits?.play) return { ok: false, type: TYPE, error: "Credits player not loaded." };

      let totalMs = 6 * 60 * 1000;
      try { totalMs = Math.ceil((await Credits.totalSeconds()) * 1000); } catch {}

      const ended = row?.wait !== false ? waitForEnd(totalMs + 15000) : null;
      const started = await Credits.play();
      if (!started) return { ok: false, type: TYPE, error: "Credits did not start." };
      if (ended) await ended;
      return { ok: true, type: TYPE };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Credits",
        `<span>${esc(gameName())} ending credits, about 4 min 40 s. The GM can hold Esc to skip them for everyone.</span>`
      ),
      kit.waitField(row, true, "On: the next event waits until the credits are over. Off: it starts straight away, under the credits.")
    ),
    collectFields: (rowEl, kit) => ({ wait: kit.readWait(rowEl, true) })
  });

  window.oni.EventSystem.RowsCredits = { installed: true };
  console.debug(INSTALL_TAG, "Installed.");
})();
