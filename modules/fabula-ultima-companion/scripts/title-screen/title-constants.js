// ============================================================================
// Title Screen — Constants
// ============================================================================
(() => {
  const TS = globalThis.TitleScreen ??= {};

  TS.MODULE_ID  = "fabula-ultima-companion";
  TS.SOCKET_CH  = `module.${TS.MODULE_ID}`;
  TS.SCENE_MODE = "title";

  // FALLBACK ONLY. The real quorum is derived at runtime by title-socket.js —
  // the primary GM plus every active user who owns a party-member actor. This
  // number is used only when that roster cannot be resolved (no party actor),
  // where a wrong count beats a lobby that can never reach quorum.
  TS.REQUIRED_PLAYERS = 5;

  TS.MSG = Object.freeze({
    LOAD_VOTE:         "TITLE_LOAD_VOTE",         // any user → socket (GM receives)
    LOAD_CANCEL:       "TITLE_LOAD_CANCEL",        // any user → socket (removes vote)
    LOAD_VOTES_UPDATE: "TITLE_LOAD_VOTES_UPDATE",  // GM       → all    (progress update)
    LOAD_LOADING:      "TITLE_LOAD_LOADING",       // GM       → all    (load started, show bar)
    LOAD_PROCEED:      "TITLE_LOAD_PROCEED",       // GM       → all    (load complete)
    LOAD_CONFLICT:     "TITLE_LOAD_CONFLICT",      // GM       → all    (disagreement)
    NEW_GAME_GO:       "TITLE_NEW_GAME_GO",        // GM       → all    (New Game: zoom, then curtain)
    NEW_GAME_ABORT:    "TITLE_NEW_GAME_ABORT",     // GM       → all    (New Game failed: back to the menu)
    NEW_GAME_CURTAIN_DOWN: "TITLE_NEW_GAME_CURTAIN_DOWN", // GM → all (the opening stopped: lift the curtain)
    NEW_GAME_REQUEST:  "TITLE_NEW_GAME_REQUEST",   // player   → socket (primary GM starts New Game; no-lobby path)
    LOBBY_REQ:         "TITLE_LOBBY_REQ",          // any user → primary GM (party lobby: open/pick/ready/force…)
    LOBBY_STATE:       "TITLE_LOBBY_STATE",        // GM       → all    (the lobby as it stands)
    LOBBY_DENY:        "TITLE_LOBBY_DENY",         // GM       → one user (a request refused, and why)
  });

  console.debug("[TitleScreen] Constants loaded.");

  /** The game's Confirm / Cancel on every title window: Z / X (event-input.js), by physical key,
   *  with Enter / Escape as the other way. Returns "Enter", "Escape" or the key itself. */
  TS.menuKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return e.key;
    return e.code === "KeyZ" || e.key === "Enter" ? "Enter" : e.code === "KeyX" ? "Escape" : e.key;
  };

})();
