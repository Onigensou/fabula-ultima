/**
 * [ONI] Event System — Set Ambience
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-ambience.js
 *
 * What this does:
 * - Registers the "Set Ambience" event action: this map's candle glows
 *   (map-ambience.js `candles`) dim, brighten, or turn violet, on every screen,
 *   over a few seconds. First use: the Fafnir Encounter, where the hoard's
 *   candles gutter as she stirs and come back violet when she wakes.
 * - The result is kept on the scene (flags.<module>.ambienceState.candles), so
 *   the map stays that way after the event and after a reload.
 *
 * How it fits together:
 * - Every client tweens its own candles (Client.run); the GM's client writes
 *   the kept state once the tween is done. A map without candles skips it.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, map-ambience.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsAmbience]";
  const MODULE_ID = "fabula-ultima-companion";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsAmbience?.installed) {
    console.debug(INSTALL_TAG, "Already installed, skipping.");
    return;
  }

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Client = window.oni.EventSystem.Client;
  if (!Logic || !EventRegistry || !Client) {
    console.error(INSTALL_TAG, "Missing event-logic, event-eventRegistry or event-client; Set Ambience is not installed.");
    return;
  }

  const KIND_CANDLES = "ambience.candles";
  const COLOURS = [["keep", "Keep their colour"], ["violet", "Turn violet"], ["warm", "Turn warm again"]];
  const violetOf = (colour) => (colour === "violet" ? 1 : colour === "warm" ? 0 : undefined);
  // Old rows (the mockup's first draft) said violet: true.
  const colourOf = (row) => (COLOURS.some(([k]) => k === row?.colour) ? row.colour : row?.violet === true ? "violet" : "keep");
  const levelOf = (row) => Math.max(0, Math.min(3, Logic.toNumber(row?.level, 1)));
  const secondsOf = (row) => Math.max(0, Logic.toNumber(row?.seconds, 0.7));

  Client.register(KIND_CANDLES, (data) => {
    const amb = window.oni?.MapAmbience;
    if (!canvas?.ready || !amb?.candles?.()) return;
    amb.setCandles({ level: data?.level, violet: data?.violet, seconds: data?.seconds });
  });

  EventRegistry.register({
    type: "setAmbience",
    label: "Set Ambience",
    category: "Screen",
    defaultData: { type: "setAmbience", glows: "candles", level: 1, colour: "keep", seconds: 0.7, wait: false },
    summary: (row) => {
      const c = colourOf(row);
      return `candles ${Math.round(levelOf(row) * 100)}%${c === "keep" ? "" : c === "violet" ? ", violet" : ", warm"}`;
    },
    execute: async (row, context) => {
      const level = levelOf(row), violet = violetOf(colourOf(row)), seconds = secondsOf(row);
      Client.run(context?.tileId, KIND_CANDLES, { level, violet, seconds });

      // Keep the result on the scene, once the tween is over (one write, by the GM running the event).
      const scene = canvas?.scene;
      const keep = async () => {
        if (!scene || !game.user?.isGM) return;
        const was = scene.getFlag(MODULE_ID, "ambienceState")?.candles ?? {};
        const next = { level, violet: violet ?? (Number.isFinite(+was.violet) ? +was.violet : 0) };
        await scene.setFlag(MODULE_ID, "ambienceState", { candles: next });
      };
      const done = new Promise((r) => setTimeout(r, seconds * 1000)).then(keep)
        .catch((e) => console.warn(INSTALL_TAG, "Could not keep the candle state on the scene.", e));
      if (row?.wait === true) await done;
      return { ok: true, type: "setAmbience" };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Candles",
        kit.numberInput("oni-event-row-amb-level", levelOf(row), { min: 0, max: 3, step: 0.05 }),
        "How bright this map's candle glows burn: 1 = as painted, 0.25 = guttering, 0 = out."
      ),
      kit.field("Colour", `<select class="oni-event-row-amb-colour">${kit.options(COLOURS, colourOf(row))}</select>`),
      kit.field("Over (seconds)", kit.numberInput("oni-event-row-amb-seconds", secondsOf(row), { min: 0, step: 0.1 }),
        "The map keeps the result after the event."),
      kit.waitField(row, false)
    ),
    collectFields: (rowEl, kit) => ({
      glows: "candles",
      level: Math.max(0, Math.min(3, kit.readNumber(rowEl, ".oni-event-row-amb-level", 1))),
      colour: kit.readText(rowEl, ".oni-event-row-amb-colour", "keep"),
      seconds: Math.max(0, kit.readNumber(rowEl, ".oni-event-row-amb-seconds", 0.7)),
      wait: kit.readWait(rowEl, false)
    })
  });

  window.oni.EventSystem.RowsAmbience = { installed: true, KIND_CANDLES };
  console.debug(INSTALL_TAG, "Installed.");
})();
