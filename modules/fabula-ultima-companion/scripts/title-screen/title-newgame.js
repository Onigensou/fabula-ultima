// ============================================================================
// Title Screen — New Game (a game profile's opening cutscene)
//
// A title stage (title-stage.js) may name its opening: { scene, event }. Then
// "New Game" on the title menu plays it. The primary GM runs it; a player's New
// Game (confirmed on their own screen) asks the primary GM to run it (greyed when
// no GM is connected):
//   1. every client: the title zooms into town and fades to white (Stage.enter,
//      the same zoom a loaded save gets);
//   2. at full white every client puts up a white curtain, so the scene change
//      underneath never shows the map before the cutscene's own first fade;
//   3. the primary GM activates the opening scene, waits for its own canvas,
//      and starts the event tile the cutscene port tagged with that event id
//      (flags["fabula-ultima-companion"].cutscenePort);
//   4. each client's curtain dissolves once the event's screen fade is fully up
//      (the mockup: "the title's white fade hands over to black"), or after
//      CURTAIN_MAX_MS whatever happens.
// Anything missing (scene, tile) is found BEFORE the zoom: the GM is told and
// the title stays as it was. A failure after the zoom backs every client out.
//
// Only Mystery of Mistilteinn names an opening. In Dragonslayer available() is
// false and New Game stays the old stub.
//
// Clean start (clean-start.js): when the world has a baked clean-start file,
// New Game first asks (the title's parchment panel), then, under the white
// curtain, resets the story state from that file before the opening plays.
// Without the file the opening plays on the world as it stands. Save slots are
// never touched.
//
// Party lobby (title-lobby.js, 12-27): where the lobby runs, New Game opens it
// on every client instead (anyone may press it while a GM is connected); when
// every seated player is Ready (or the GM forces) the host calls
// start({ party }) and the seats are written into the party database under the
// curtain. Without the lobby the older paths stay: the primary GM starts, or a
// lone player asks the primary GM (NEW_GAME_REQUEST).
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][NewGame]";
  const CURTAIN_ID = "ts-newgame-curtain";
  const CURTAIN_MAX_MS = 25000;   // never leave a client on white
  const CURTAIN_FADE_MS = 700;
  const isPrimaryGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? false;

  /** The opening a stage names, or null. Plain, for the tests. */
  function openingOf(stageSpec) {
    const o = stageSpec?.newGame;
    return o && typeof o.scene === "string" && o.scene && typeof o.event === "string" && o.event ? { scene: o.scene, event: o.event } : null;
  }

  /** Whether this client runs New Game itself (the primary GM). Plain, for the tests. */
  function mayStart(opening, primaryGM) {
    return !!opening && primaryGM === true;
  }

  /** Whether a player may press New Game: it asks the primary GM to run it (Oni 12-27: a menu a
   *  player must operate works on THEIR client). Needs a connected GM, and for now ONLY a lone player
   *  (the solo test case): with other players connected one player must not reset everyone's story;
   *  the party vote / character-pick lobby replaces this. Plain, for the tests. */
  function mayRequest(opening, isGM, gmConnected, otherPlayers = 0) {
    return !!opening && isGM !== true && gmConnected === true && otherPlayers === 0;
  }
  const gmConnected = () => (globalThis.game?.users?.some?.((u) => u.isGM && u.active) ?? false);
  const otherPlayers = () => (globalThis.game?.users?.filter?.((u) => !u.isGM && u.active && u.id !== globalThis.game?.user?.id)?.length ?? 0);
  /** With the party lobby (title-lobby.js): anyone may open it, GM or player, while a GM is connected. Plain, for the tests. */
  function mayOpenLobby(opening, lobby, gmConnected) {
    return !!opening && lobby === true && gmConnected === true;
  }
  const lobbyOn = () => TS.Lobby?.enabled?.() === true;
  const canPress = () => lobbyOn()
    ? mayOpenLobby(opening(), true, gmConnected())
    : (mayStart(opening(), isPrimaryGM()) || mayRequest(opening(), globalThis.game?.user?.isGM, gmConnected(), otherPlayers()));

  /** The event tile for an opening on its scene: the cutscene port's tag. Plain, for the tests. */
  function findEventTile(scene, eventId) {
    for (const t of scene?.tiles ?? []) if (t?.flags?.["fabula-ultima-companion"]?.cutscenePort === eventId) return t;
    return null;
  }

  const opening = () => openingOf(TS.Stage?.spec?.());

  // ── Curtain (every client) ─────────────────────────────────────────────────
  let curtainTimer = null;
  function showCurtain() {
    let el = document.getElementById(CURTAIN_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = CURTAIN_ID;
      el.style.cssText = `position:fixed;inset:0;background:#fff;z-index:99990;pointer-events:none;opacity:1;transition:opacity ${CURTAIN_FADE_MS}ms ease`;
      document.body.appendChild(el);
    }
    const t0 = performance.now();
    clearInterval(curtainTimer);
    curtainTimer = setInterval(() => {
      const fill = [...document.querySelectorAll(".oni-event-screen-fill")].some((f) => (parseFloat(getComputedStyle(f).opacity) || 0) >= 0.99);
      if (fill || performance.now() - t0 > CURTAIN_MAX_MS) dropCurtain(fill ? "event fade up" : "timeout");
    }, 100);
  }
  function dropCurtain(why = "") {
    clearInterval(curtainTimer); curtainTimer = null;
    const el = document.getElementById(CURTAIN_ID);
    if (!el) return;
    console.log(TAG, "curtain down:", why);
    el.style.opacity = "0";
    setTimeout(() => el.remove(), CURTAIN_FADE_MS + 50);
  }

  // ── Every client: the zoom, then the curtain at full white ──────────────────
  async function onGo() {
    const zoomed = TS.Stage?.enter?.() ?? false;
    const hold = zoomed ? (TS.Stage?.holdMs?.() ?? 0) : 0;
    await new Promise((r) => setTimeout(r, hold));
    showCurtain();
  }
  function onAbort() {
    dropCurtain("aborted");
    TS.Stage?.cancelEnter?.();   // back to the menu, as a failed load does
  }

  function broadcast(type) {
    try { game.socket.emit(TS.SOCKET_CH, { type, payload: {} }); } catch (e) { console.warn(TAG, "socket emit failed", e); }
  }

  async function waitForCanvas(sceneId, ms = 30000) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (canvas?.ready && canvas.scene?.id === sceneId && !canvas.loading) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  // ── Primary GM: press New Game ──────────────────────────────────────────────
  let running = false;
  /** Title menu: ask first when New Game will reset the world (a clean-start file exists). */
  async function choose() {
    // The party lobby (Mistilteinn): New Game opens it on every client; Ready there is the consent.
    if (lobbyOn()) return TS.Lobby.openFromMenu();
    // A player: confirm on this client, then the primary GM runs it (no second question there).
    if (!mayStart(opening(), isPrimaryGM()) && mayRequest(opening(), globalThis.game?.user?.isGM, gmConnected(), otherPlayers())) {
      const send = () => { broadcast(TS.MSG.NEW_GAME_REQUEST); return { ok: true, requested: true }; };
      if (!TS.ConfirmUI) return send();
      TS.ConfirmUI.open({ title: "NEW GAME", sub: "STORY PROGRESS IN THIS WORLD STARTS OVER.<br>SAVE SLOTS ARE KEPT.", onConfirm: () => send() });
      return { ok: true, asked: true };
    }
    if (!mayStart(opening(), isPrimaryGM()) || running) return start();
    const has = await globalThis.FU?.CleanStart?.has?.().catch(() => false);
    if (!has || !TS.ConfirmUI) return start();
    TS.ConfirmUI.open({ title: "NEW GAME", sub: "STORY PROGRESS IN THIS WORLD STARTS OVER.<br>SAVE SLOTS ARE KEPT.", onConfirm: () => start() });
    return { ok: true, asked: true };
  }

  async function start({ clean = true, party = null } = {}) {
    const o = opening();
    if (!mayStart(o, isPrimaryGM()) || running) return { ok: false, reason: running ? "running" : "notAvailable" };
    const scene = game.scenes.getName(o.scene) ?? game.scenes.get(o.scene);
    const tile = scene ? findEventTile(scene, o.event) : null;
    if (!scene || !tile) {
      const what = !scene ? `the scene "${o.scene}"` : `the "${o.event}" event tile on ${scene.name}`;
      ui.notifications?.error(`New Game: ${what} is missing in this world. Build the opening first.`);
      console.warn(TAG, "not started:", what);
      return { ok: false, reason: !scene ? "noScene" : "noTile" };
    }
    running = true;
    try {
      broadcast(TS.MSG.NEW_GAME_GO);
      await onGo();
      // A battle still running (a session closed mid-fight is resumed on load) would
      // pull the party back to its battle map when it ends: stop it first. The same
      // way out as before a save is loaded: no question to anybody, a time limit.
      const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
      if (bd?.discard || bd?.getActiveDirector?.()) {
        if (bd.getActiveDirector?.()) console.log(TAG, "stopping the battle still running");
        try { await (bd.discard ? bd.discard.end() : bd.stop({ reason: "new game" })); } catch (e) { console.warn(TAG, "battle stop failed", e); }
      }
      // Under the white curtain: the lobby's seats become the party (title-lobby.js).
      if (party) await TS.Lobby.applyParty(party);
      // Under the white curtain: the story starts over from the baked file.
      let cleanStart = null;
      if (clean && globalThis.FU?.CleanStart) {
        cleanStart = await FU.CleanStart.apply();
        if (!cleanStart.ok && cleanStart.reason !== "noFile") throw new Error(`clean start failed: ${cleanStart.reason}`);
        if (cleanStart.stale) console.warn(TAG, "clean-start file is out of date (bake it again):", cleanStart.missing);
      }
      // The scene's own sound can throw (a browser that has not unlocked audio yet):
      // that is not a failed scene change, so go on whenever the scene did switch.
      // Same retry the teleporter uses (tp-api.js): a second activate gets through.
      try { await scene.activate(); }
      catch (e) { console.warn(TAG, "scene activate attempt 1:", e?.message ?? e); }
      if (!(await waitForCanvas(scene.id, 2000))) {
        try { await scene.activate(); } catch (e) { console.warn(TAG, "scene activate attempt 2:", e?.message ?? e); }
      }
      if (canvas?.scene?.id !== scene.id && game.scenes.active?.id === scene.id) await scene.view();
      if (!(await waitForCanvas(scene.id))) throw new Error(`${scene.name} did not finish loading`);
      const core = window.oni?.EventSystem?.Core;
      if (!core?.runPreset) throw new Error("the event system is not loaded");
      console.log(TAG, `opening "${o.event}" on ${scene.name}`);
      // The GM is not "presented" an event's screen effects (it keeps the working
      // view), so no fade will come up here: lift this client's curtain once the
      // first rows have run. Players' curtains wait for the fade (showCurtain).
      setTimeout(() => dropCurtain("GM: opening started"), 600);
      core.runPreset({ sceneId: scene.id, tileId: tile.id }).then((r) => {
        if (r?.ok === false) { console.warn(TAG, "opening event stopped:", r); dropCurtain("event stopped"); broadcast(TS.MSG.NEW_GAME_CURTAIN_DOWN); }
      });
      return { ok: true, sceneId: scene.id, tileId: tile.id, cleanStart };
    } catch (e) {
      console.error(TAG, "New Game failed:", e);
      ui.notifications?.error(`New Game failed: ${e.message}`);
      broadcast(TS.MSG.NEW_GAME_ABORT);
      onAbort();
      return { ok: false, reason: "error", error: e.message };
    } finally {
      running = false;
    }
  }

  TS.NewGame = {
    available: () => canPress(),
    opening: () => opening(),
    start,
    choose,
    // listener (all clients); the primary GM runs its own side in start()
    setup() {
      if (window.__ONI_TITLE_NEWGAME__) return;
      window.__ONI_TITLE_NEWGAME__ = true;
      game.socket.on(TS.SOCKET_CH, (msg) => {
        const type = msg?.type;
        if (type === TS.MSG.NEW_GAME_GO) onGo();
        else if (type === TS.MSG.NEW_GAME_ABORT) onAbort();
        else if (type === TS.MSG.NEW_GAME_CURTAIN_DOWN) dropCurtain("event stopped");
        else if (type === TS.MSG.NEW_GAME_REQUEST && isPrimaryGM()) {
          // the player already confirmed on their own client
          console.log(TAG, "New Game requested by a player");
          start();
        }
      });
    },
    _test: { openingOf, mayStart, mayRequest, mayOpenLobby, findEventTile },
  };

  Hooks.once("ready", () => TS.NewGame.setup());

  console.debug(TAG, "New Game loaded.");
})();
