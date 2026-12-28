/**
 * [ONI] Game Profile — one engine, several games (Foundry VTT v12)
 * ---------------------------------------------------------------------------
 * Each world runs the same module; the world's GAME PROFILE picks the per-game
 * presentation (theme tokens, a few asset paths, feature flags). See the
 * Mistilteinn binder, tech/ENGINE_PROFILE.md.
 *
 * Contract that keeps The Legend of Dragonslayer byte-for-byte unchanged:
 *  - The default profile is "dragonslayer" and it overrides NOTHING: no assets,
 *    no tokens, today's feature behaviour. `asset(key, fallback)` returns the
 *    caller's own original value unless the active profile names a replacement.
 *  - `<body data-fu-game>` is only set for a non-default profile, and
 *    styles/theme-tokens.css only matches `body[data-fu-game="…"]`, so no rule
 *    applies in a Dragonslayer world.
 *  - The `gameProfile` world setting is hidden (config:false): no new UI anywhere.
 *
 * Resolution order: world setting `gameProfile` → WORLD_PROFILE[world id] → default.
 * The world-id table makes the profile correct even before settings are ready
 * (the loading screen runs that early).
 *
 * API: globalThis.FU.GameProfile  (also window.oni.GameProfile)
 *   .id()                    -> "dragonslayer" | "mistilteinn" | …
 *   .get()                   -> the active profile object (frozen)
 *   .is(id)                  -> boolean
 *   .asset(key, fallback)    -> profile asset path, else fallback
 *   .feature(key, fallback)  -> profile feature flag, else fallback
 *   .config(key, fallback)   -> one system's settings block (plain object,
 *                               e.g. "questLog"), else fallback
 */
(() => {
  const MODULE_ID = "fabula-ultima-companion";
  const SETTING = "gameProfile";
  const DEFAULT_ID = "dragonslayer";
  const MOD = `modules/${MODULE_ID}`;

  const deepFreeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") deepFreeze(v); return Object.freeze(o); };

  const PROFILES = deepFreeze({
    dragonslayer: {
      id: "dragonslayer",
      name: "The Legend of Dragonslayer",
      // Intentionally empty: every call site keeps its own original value.
      assets: {},
      features: {},
    },
    mistilteinn: {
      id: "mistilteinn",
      name: "Mystery of Mistilteinn",
      theme: "autumn-mystery",
      assets: {
        // The title-screen logo (title-stage.js logoSvg) as a picture; master in the binder, assets/ui/logo/.
        loadingLogo: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Campaign/Mystery%20of%20Mistilteinn/ui/logo/ui_mistilteinn-logo_01.webp",
        creditsData: `${MOD}/data/credits/mistilteinn-credits.json`,
      },
      features: {
        timeSystem: true,
        fogSystem: true,
        npcSchedules: true,
        evidenceJournal: true,
        symbolEncounters: true,
        questLog: true,
        minimap: true,
        // Scene music by place + time of day (scripts/scene-music, world content/music.json).
        sceneMusic: true,
        // The party names itself in play: its tokens follow the name, saves carry it, New Game puts the
        // default back (event-gameState.js renameParty).
        partyNaming: true,
        // A stretch where only some ways are open (scripts/story-gate/way-gate.js, world content/ways.json): the
        // opening, until the Mayor's welcome is over.
        wayGate: true,
      },
      // Per-system settings blocks, read with config(key).
      config: {
        // "Now Loading" screen (scripts/screen-transition/load-indicator.js): the logo is wide and
        // flat, so it shows wider than Dragonslayer's 220 px to keep "Mystery of" readable.
        loadingScreen: { logoWidth: 280 },
        // Battle end (battle-director/battle-end): the victory track, searched across all playlists.
        // Wins over the game DB's victory_bgm, which the fork (and every save slot) carries as Dragonslayer's
        // DRG_Victory. "Victory Fanfare" = the generic Fabula track (Generic Playlist): a PLACEHOLDER until
        // Mistilteinn has its own victory jingle (binder design/ASSET_REGISTER.md 4.1).
        battleEnd: { victoryBgm: "Victory Fanfare" },
        // Quest log (scripts/quest-system). Per kind: label, colour (c), dark
        // ink for the journal (d), bright tint for the field tracker (t), and
        // icon ("crest" = the guild crest, else a Font Awesome class).
        questLog: {
          kinds: {
            main: { label: "Main Quest", plural: "Main Quest", c: "#e6b450", d: "#8a5a00", t: "#ffd56e", icon: "crest" },
            side: { label: "Side Quest", plural: "Side Quests", c: "#8fc7d8", d: "#1f5a6e", t: "#b4e6f8", icon: "fa-hand-holding-heart" },
          },
          heard: true,
          tracker: { pins: 3 },
        },
        // Minimap (scripts/minimap, D58). Look = Oni's approved config (sepia painting, round, small, ribbon,
        // indoors shown); town = public districts (named from the start); graph = the area map's street diagram
        // (positions in the area map's right column; places outside town join once visited).
        minimap: {
          look: { look: "sepia", shape: "round", cap: true, indoor: "show", people: "met", monsters: "near" },
          title: "St. Mistilteinn",
          town: ["R-SOUTH", "T01", "T03-EXT", "T09", "T12"],
          graph: {
            title: "St. Mistilteinn",
            nodes: { "R05-A": [80, 300], T09: [80, 170], T01: [210, 170], T12: [340, 170], "T03-EXT": [210, 50], "R-SOUTH": [210, 290] },
            edges: [["T01", "T03-EXT"], ["T01", "T09"], ["T01", "T12"], ["T01", "R-SOUTH"], ["T03-EXT", "T09"], ["T03-EXT", "T12"], ["T12", "R-SOUTH"], ["T09", "R05-A"]],
          },
        },
      },
    },
  });

  // Worlds whose profile is known by id, so it resolves before settings load.
  const WORLD_PROFILE = Object.freeze({ "mystery-of-mistilteinn": "mistilteinn" });

  let registered = false;
  const worldId = () => globalThis.game?.world?.id ?? globalThis.game?.data?.world?.id ?? null;

  function id() {
    if (registered) {
      try {
        const v = game.settings.get(MODULE_ID, SETTING);
        if (v && PROFILES[v]) return v;
      } catch (_) { /* settings not ready yet */ }
    }
    const w = WORLD_PROFILE[worldId()];
    return w && PROFILES[w] ? w : DEFAULT_ID;
  }
  const get = () => PROFILES[id()];

  const api = Object.freeze({
    id,
    get,
    is: (pid) => id() === pid,
    asset(key, fallback) {
      const v = get().assets?.[key];
      return (typeof v === "string" && v) ? v : fallback;
    },
    feature(key, fallback = false) {
      const v = get().features?.[key];
      return typeof v === "boolean" ? v : fallback;
    },
    config(key, fallback = null) {
      const v = get().config?.[key];
      return (v && typeof v === "object") ? v : fallback;
    },
    profiles: PROFILES,
    DEFAULT_ID,
  });

  globalThis.FU = globalThis.FU ?? {};
  globalThis.FU.GameProfile = api;
  window.oni = window.oni ?? {};
  window.oni.GameProfile = api;

  function applyBodyTag() {
    const pid = id();
    const body = document.body;
    if (!body) return;
    if (pid === DEFAULT_ID) { if (body.dataset.fuGame) delete body.dataset.fuGame; return; }
    body.dataset.fuGame = pid;
  }

  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING, {
      name: "Game profile",
      hint: "Which game this world is (presentation + feature set). Set by the world fork tool.",
      scope: "world",
      config: false,
      type: String,
      default: DEFAULT_ID,
    });
    registered = true;
    applyBodyTag();
  });
  Hooks.once("setup", applyBodyTag);
  Hooks.once("ready", () => {
    applyBodyTag();
    if (id() !== DEFAULT_ID) console.info(`[ONI][GameProfile] ${get().name} (${id()})`);
  });
  // Early (pre-init) pages such as the loading screen: tag as soon as the body exists.
  if (document.body) applyBodyTag(); else document.addEventListener("DOMContentLoaded", applyBodyTag, { once: true });
})();
