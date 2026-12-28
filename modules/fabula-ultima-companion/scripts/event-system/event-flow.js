/**
 * [ONI] Event System — Flow (movement lock + text advance)
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-flow.js
 *
 * What this does:
 * - Holds the party in place while an event runs, unless the event says not to
 * - Lets the main controller (and the GM) advance the text:
 *     press while a line is typing  -> the line completes
 *     press when the line is complete -> on to the next line
 *   and keeps every client on the same line while they do
 * - Adds the "Set Movement" event action (Locked / Free), for an event that
 *   wants to change the lock partway through
 * - Lets the running GM end an event early (abort), wait a while (wait), and
 *   stop the safety timers while the table is choosing or roleplaying (hold)
 * - Carries requests from other clients to the GM running the event (request)
 * - Ends an event on every client if the GM running it drops out
 * - Keeps an event going when the GM running it views another scene: what is
 *   waiting can be answered from anywhere, and the next row waits for the GM
 *   to come back (whenOnStage)
 *
 * How it fits together:
 * - The GM client that runs an event is the authority. A press on any other
 *   client is sent to it; it completes or closes the bubble for everyone
 *   through FU.DialogUI.control().
 * - Every client locks its own walk input when an event starts and frees it
 *   when the event ends. Only the main controller can walk the party, so that
 *   is the client the lock matters on; the GM is never locked.
 * - Movement is always freed when an event ends, fails or times out and when
 *   the scene changes, whatever its rows did.
 *
 * An event with no lockMovement setting counts as locked.
 *   Locked: each line waits for a press (and gives up after a safety timeout).
 *   Free:   each line closes on its own timer, as it always did.
 *
 * Exposes API to:
 *   window.oni.EventSystem.Flow
 *
 * Requires:
 * - event-constants.js, event-eventRegistry.js, event-input.js
 * - scripts/dialog-system/dialog-ui.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][Flow]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.Flow?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const C = window.oni.EventSystem.Constants;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  if (!C || !EventRegistry) {
    console.error(INSTALL_TAG, "Missing Constants or EventRegistry. Check load order.");
    return;
  }

  const MODULE_ID = "fabula-ultima-companion";
  const SOCKET_CHANNEL = `module.${MODULE_ID}`;
  const MSG_FLOW = "ONI_EVENT_FLOW_V1";

  const LOCK_FLAG = "lockMovement";
  const ROW_TYPE_MOVEMENT = C.EVENT_TYPES?.SET_MOVEMENT || "setMovement";

  // A line that waits for a press moves on by itself after this long.
  const LINE_MAX_WAIT_MS = 30000;

  // However an event ends, or fails to, its lock does not outlive this.
  const LOCK_MAX_MS = 5 * 60 * 1000;

  // How long a client waits, after its map changed under a running event, for the GM to hand that
  // event over on the new map (Core.reannounce waits up to 8 s for every player to draw it).
  const CARRY_WAIT_MS = 12000;

  // Presses closer together than this count as one (a held key, a double click).
  const PRESS_GAP_MS = 120;

  const state = {
    // GM, events this client is running:
    //   sourceId -> { sceneId, locked, bubbleId, aborted, aborters, held, progress }
    running: new Map(),
    // Every client, events in progress on this scene:
    //   sourceId -> { locked, timer, gmUserId, held }
    active: new Map(),
    // Every client, events in progress when this client's map changed: sourceId -> when.
    // A travelling event (Change Scene, the opening's scene moves) comes back as active once the
    // GM hands it over on the new map; until then this client is still inside it (arrivalPending).
    carried: new Map(),
    // Every client, the locks of travelling events kept on while the map changes: sourceId -> timer.
    carriedLocks: new Map(),
    // Every client, events the GM has just announced as travelling with their screen kept (Client.KIND_TRAVEL).
    travelNoted: new Set(),

    // GM, what other clients may ask of the event this client runs: name -> fn
    requestHandlers: new Map(),

    stopInput: null,
    pointerHandler: null,
    lastPressAt: 0
  };

  function walkRuntime() {
    return globalThis.__ONI_MOVEMENT_CONTROL_CAMERA_RUNTIME__ ?? null;
  }

  function lockId(sourceId) {
    return `event:${sourceId}`;
  }

  // ------------------------------------------------------------
  // Who may start and advance events
  // ------------------------------------------------------------
  // The main controller is the player holding the controller: whoever
  // currently walks the party. Where the game has no controller at all,
  // nobody is shut out, except a spectator, who only ever watches.
  function isLocalUserInteractor() {
    if (game.user?.isGM) return true;
    if (globalThis.FUCompanion?.api?.Spectator?.isSpectator?.()) return false;

    const rt = walkRuntime()?.state;
    if (!rt) return true;
    if (!rt.cachedCurrentControllerUserId) return true;
    return !!rt.cachedIsMainController;
  }

  // An event nobody pressed for must be started by exactly one client: the one
  // walking the party, or the main GM when nobody holds the controller or its
  // holder has dropped out. Asked of the API, not the walk runtime's cache: a GM
  // client does not follow the party, so its cache never names the controller.
  async function isAutoStarter() {
    const controller = await globalThis.FUCompanion?.api?.MovementControl?.getCurrentControllerUser?.();
    const controllerId = controller?.userId ?? null;
    if (controllerId && game.users?.get(controllerId)?.active) return controllerId === game.user?.id;
    return game.users?.activeGM?.id === game.user?.id;
  }

  async function isUserInteractor(userId) {
    const user = game.users?.get(userId);
    if (!user) return false;
    if (user.isGM) return true;
    if (globalThis.FUCompanion?.api?.Spectator?.isSpectator?.(user)) return false;

    try {
      const controller = await globalThis.FUCompanion?.api?.MovementControl?.getCurrentControllerUser?.();
      if (!controller?.userId) return true;
      return controller.userId === userId;
    } catch {
      return true;
    }
  }

  // ------------------------------------------------------------
  // Reading the event's own setting
  // ------------------------------------------------------------
  function findSource(sourceId) {
    const scene = canvas?.scene;
    if (!scene || !sourceId) return null;
    return scene.tokens?.get(sourceId) ?? scene.tiles?.get(sourceId) ?? null;
  }

  function eventStartsLocked(sourceDoc) {
    // The core knows where on the document the event data sits.
    const read = window.oni.EventSystem.Core?.readEventData?.(sourceDoc)?._raw;
    const scope = C.FLAG_SCOPE || "oni-event-system";
    const value = (read ?? sourceDoc?.flags?.[scope])?.[LOCK_FLAG];
    return !(value === false || value === "false" || value === 0);
  }

  // ------------------------------------------------------------
  // Movement lock (every client)
  // ------------------------------------------------------------
  function applyLock(sourceId, locked) {
    const rt = walkRuntime();
    if (!rt) return;

    if (locked) rt.lockMovement?.(lockId(sourceId));
    else rt.unlockMovement?.(lockId(sourceId));
  }

  // A timeout that stops counting while the game is paused, so a break does
  // not run an event on (scripts/pause-screen/pause-clock.js).
  function pausableTimeout(fn, ms) {
    const clock = window.oni?.Pause;
    if (clock) return clock.timeout(fn, ms);
    const handle = setTimeout(fn, ms);
    return { clear: () => clearTimeout(handle) };
  }

  // The lock's own time limit. It does not run while the event is held: a
  // choice menu or a roleplay scene may take as long as the table likes.
  function armTimer(sourceId, entry) {
    entry.timer?.clear();
    entry.timer = entry.held ? null : pausableTimeout(() => forceEnd(sourceId), LOCK_MAX_MS);
  }

  // A cutscene that changes map (Change Scene) keeps the party still, and with it the game HUD hidden, until it is
  // handed over on the new map. The lock used to drop with the old map, and the HUD came back for ~2 s (12-28). If
  // nothing hands it over, the lock goes after CARRY_WAIT_MS, so a lost GM never leaves a player stuck.
  function carryLock(sourceId) {
    clearTimeout(state.carriedLocks.get(sourceId));
    state.carriedLocks.set(sourceId, setTimeout(() => dropCarriedLock(sourceId), CARRY_WAIT_MS));
  }
  function dropCarriedLock(sourceId, { unlock = true } = {}) {
    if (!state.carriedLocks.has(sourceId)) return;
    clearTimeout(state.carriedLocks.get(sourceId));
    state.carriedLocks.delete(sourceId);
    if (unlock && !state.active.has(sourceId)) applyLock(sourceId, false);
  }

  function setActive(sourceId, locked, gmUserId = null) {
    state.carried.delete(sourceId);
    dropCarriedLock(sourceId, { unlock: false });   // applyLock below sets it as the event wants it
    let entry = state.active.get(sourceId);
    if (!entry) {
      entry = { locked: false, timer: null, gmUserId: null, held: false };
      state.active.set(sourceId, entry);
      armTimer(sourceId, entry);
    }

    if (gmUserId) entry.gmUserId = String(gmUserId);
    entry.locked = !!locked;
    applyLock(sourceId, entry.locked);
    syncInput();
  }

  function setHeld(sourceId, held) {
    const entry = state.active.get(sourceId);
    if (!entry) return;
    entry.held = !!held;
    armTimer(sourceId, entry);
  }

  // End an event on this client without word from the GM running it: its
  // time limit ran out, or that GM dropped out. The core clears its own state
  // and announces the end, which frees movement and undoes screen effects.
  // reason: why this GM's own run is cut ("timeout": the lock's time limit,
  // nobody chose it; event-recovery.js offers it like an interruption).
  function forceEnd(sourceId, reason = "timeout") {
    const id = String(sourceId || "");
    if (state.running.has(id)) abort(id, { reason });

    const core = window.oni.EventSystem.Core;
    if (typeof core?.forceEndLocal === "function") core.forceEndLocal(id);
    else endActive(id);
  }

  function endActive(sourceId, { keepLock = false } = {}) {
    const entry = state.active.get(sourceId);
    if (!entry) return;

    entry.timer?.clear();
    state.active.delete(sourceId);
    if (keepLock && entry.locked) carryLock(sourceId);
    else applyLock(sourceId, false);
    syncInput();
  }

  function onExecuteStart({ sceneId, sourceId, gmUserId = null } = {}) {
    if (!sourceId || !canvas?.scene || sceneId !== canvas.scene.id) return;

    const locked = eventStartsLocked(findSource(sourceId));

    // Stop a walk still in progress before the lock goes on, so the party is
    // standing where it was when the event began.
    if (locked) walkRuntime()?.haltWalk?.();

    setActive(sourceId, locked, gmUserId);
  }

  function onExecuteDone({ sourceId } = {}) {
    state.carried.delete(sourceId);
    state.travelNoted.delete(sourceId);
    dropCarriedLock(sourceId);
    endActive(sourceId);
  }

  // Is an event still on its way to this map? True on a player whose map changed under a running
  // event until the GM hands it over (or it ends, or CARRY_WAIT_MS passes), and on the GM while one
  // of its own events is travelling. A step-in tile the party lands on is not a step until then
  // (Oni 12-27: on arrival the scan saw no event, so the R-SOUTH Main Quest tile and the inn welcome
  // started mid-cutscene, found their gates still shut, and counted the step as used).
  function arrivalPending() {
    const now = Date.now();
    for (const [id, at] of state.carried) if (now - at > CARRY_WAIT_MS) state.carried.delete(id);
    if (state.carried.size) return true;
    for (const run of state.running.values()) if (run.travelling) return true;
    return false;
  }

  // ------------------------------------------------------------
  // Advancing the text
  // ------------------------------------------------------------
  // GM: act on the line this client is showing for an event it runs.
  function advanceRunning(sourceId = null) {
    const ui = globalThis.FU?.DialogUI;
    if (!ui?.control) return false;

    let used = false;
    for (const [id, run] of state.running) {
      if (sourceId && id !== sourceId) continue;
      if (!run.bubbleId || !ui.isShowing?.(run.bubbleId)) continue;

      ui.control(run.bubbleId, ui.isDone(run.bubbleId) ? "close" : "complete");
      used = true;
    }
    return used;
  }

  function press() {
    if (!state.active.size) return false;
    if (game.paused) return false; // nothing advances during a pause
    if (!isLocalUserInteractor()) return false;

    const now = performance.now();
    if ((now - state.lastPressAt) < PRESS_GAP_MS) return true;
    state.lastPressAt = now;

    // The GM running the event acts directly; anyone else asks that GM.
    if (state.running.size) {
      advanceRunning();
      return true;
    }

    try {
      game.socket.emit(SOCKET_CHANNEL, {
        type: MSG_FLOW,
        payload: {
          action: "advance",
          sceneId: canvas?.scene?.id ?? null,
          sourceIds: [...state.active.keys()],
          userId: game.user?.id ?? null
        }
      });
    } catch (e) {
      console.warn(INSTALL_TAG, "Failed to send an advance request.", e);
    }
    return true;
  }

  // Listen for presses only while an event is in progress here.
  function syncInput() {
    const want = state.active.size > 0;

    if (want && !state.stopInput) {
      // Confirm and Cancel only: the arrows belong to the walk, which a free
      // event leaves running, and to any menu opened over the dialogue.
      state.stopInput = window.oni.Input?.listen?.(({ action }) =>
        (action === "confirm" || action === "cancel") ? press() : false
      ) ?? (() => {});

      // A left-click on the map advances too. Not for the GM, who clicks the
      // map for other reasons; the GM uses the keys or clicks the bubble.
      if (!game.user?.isGM) {
        state.pointerHandler = (ev) => {
          if (ev.button !== 0) return;
          if (ev.target !== canvas?.app?.view) return;
          press();
        };
        window.addEventListener("pointerdown", state.pointerHandler, true);
      }
    } else if (!want && state.stopInput) {
      state.stopInput();
      state.stopInput = null;

      if (state.pointerHandler) {
        window.removeEventListener("pointerdown", state.pointerHandler, true);
        state.pointerHandler = null;
      }
    }
  }

  // ------------------------------------------------------------
  // GM side: the events this client is running
  // ------------------------------------------------------------
  // stageId: the scene the event plays on, the GM's canvas when it began (and
  // after a travel, the scene it arrived on). Its rows act on the GM's canvas,
  // so they only start while the GM is there (whenOnStage), and everything it
  // sends to the players is addressed to that scene, wherever the GM looks.
  function begin(sourceId, sceneId, sourceDoc) {
    state.running.set(String(sourceId), {
      sceneId: String(sceneId || ""),
      stageId: String(canvas?.scene?.id || sceneId || ""),
      locked: eventStartsLocked(sourceDoc),
      bubbleId: null,
      aborted: false,
      aborters: new Set(),
      held: 0,
      progress: null,
      travelling: false,
      startedAt: Date.now()
    });
  }

  // The scene an event this client runs plays on; null for any other event.
  function stageOf(sourceId) {
    return state.running.get(String(sourceId || ""))?.stageId || null;
  }

  // A client with the canvas switched off (core "noCanvas", headless logic
  // runs) never draws a scene: it has no stage to wait for.
  function canvasOff() {
    if (typeof canvas === "undefined" || !canvas) return true;
    try { return game.settings.get("core", "noCanvas") === true; } catch (_) { return false; }
  }

  function isOnStage(sourceId) {
    const run = state.running.get(String(sourceId || ""));
    if (!run) return false;
    return !!canvas?.ready && !!run.stageId && canvas.scene?.id === run.stageId;
  }

  // ------------------------------------------------------------
  // The GM away from the event's scene
  // ------------------------------------------------------------
  // A GM scene change does not end an event (it did until 12-27: the GM's
  // pause / choice panels follow the GM off-scene since v1.0.885, and ending
  // the event under them lost the table's answer). What is waiting keeps
  // waiting and can be answered from any map. The next row waits here for the
  // GM to come back, as rows act on the GM's canvas (token lookups, the party
  // token, scene sounds). Rows marked offStage (switches, variables, flow
  // control) never touch the canvas and run meanwhile.
  function awayPanel(sourceId, sceneName) {
    const wrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "oni-chip-panel-title";
    title.textContent = `Paused: you left ${sceneName || "this event's scene"}. It goes on when you come back.`;
    const buttons = document.createElement("div");
    buttons.className = "oni-chip-panel-buttons";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "oni-chip-btn";
    back.textContent = "Go back";
    back.addEventListener("click", () => {
      const scene = game.scenes?.get(stageOf(sourceId));
      try { scene?.view?.(); } catch (e) { console.warn(INSTALL_TAG, "Could not view the event's scene.", e); }
    });
    buttons.appendChild(back);
    wrap.append(title, buttons);
    return wrap;
  }

  // GM running the event: resolves true once its canvas shows the event's
  // scene (at once when it already does, or the event is travelling), false if
  // the event is ended meanwhile.
  async function whenOnStage(sourceId) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (!run) return true;
    if (run.aborted) return false;
    if (run.travelling || isOnStage(id) || !run.stageId || canvasOff()) return true;

    const chip = window.oni.EventSystem.GmChip;
    const sceneName = game.scenes?.get(run.stageId)?.name ?? "";
    hold(id);
    setProgress(id, { ...(run.progress ?? {}), label: "Waiting for the GM", summary: `back on ${sceneName || "the event's scene"}` });
    try { chip?.setPanel?.(id, awayPanel(id, sceneName)); } catch (_) {}

    const back = await new Promise((resolve) => {
      let off = null;
      const onReady = () => { if (isOnStage(id)) finish(true); };
      function finish(value) {
        Hooks.off("canvasReady", onReady);
        off?.();
        resolve(value);
      }
      Hooks.on("canvasReady", onReady);
      off = onAbort(id, () => finish(false));
    });

    try { chip?.setPanel?.(id, null); } catch (_) {}
    release(id);
    if (!back) return false;

    // Players who left the scene meanwhile dropped the event: tell them again
    // (the start message only, so the GM's own start hooks do not run twice),
    // then put the lock back as the event last set it.
    try { await window.oni.EventSystem.Core?.reannounce?.(id, run.stageId, { local: false }); } catch (e) {
      console.warn(INSTALL_TAG, "Could not re-announce the event after the GM came back.", e);
    }
    setMovement(id, run.locked);
    if (run.held > 0) broadcastHeld(id, true);
    return !run.aborted;
  }

  // ------------------------------------------------------------
  // An event that changes scene (Start Battle, Change Scene)
  // ------------------------------------------------------------
  // Normally the GM leaving the scene ends its events (below). A row that moves
  // the party on purpose marks its event as travelling first; it survives the
  // teardown, and once the GM's canvas is on the new scene, arrive() makes it
  // an event of that scene: players there get its lock and its presses again.
  // opts.keepScreen (Change Scene): every client keeps this event's fade, tint and
  // letterbox through the teardown, so a whiteout still covers the new map as it loads.
  function travel(sourceId, opts = {}) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (run) run.travelling = true;
    if (opts.keepScreen === true) {
      const Client = window.oni.EventSystem.Client;
      Client?.run?.(id, Client.KIND_TRAVEL ?? "event.travel", {});
    }
  }

  async function arrive(sourceId) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (!run) return false;
    run.travelling = false;
    run.sceneId = String(canvas?.scene?.id || "");
    run.stageId = run.sceneId;
    run.bubbleId = null;
    await window.oni.EventSystem.Core?.reannounce?.(id, run.sceneId);
    // The lock as it stood before the move.
    setMovement(id, run.locked);
    if (run.held > 0) broadcastHeld(id, true);
    return true;
  }

  function end(sourceId) {
    state.running.delete(String(sourceId));
  }

  function isRunningHere(sourceId) {
    return state.running.has(String(sourceId || ""));
  }

  // ------------------------------------------------------------
  // Ending an event early
  // ------------------------------------------------------------
  // On the GM running the event: stop it where it stands. Whatever is waiting
  // (a line, a wait, a menu) is told through onAbort. On any other GM: ask the
  // GM running it.
  // opts.reason: "end" (default: the GM's End, the console's Emergency End) or
  // "timeout" (forceEnd). Read back with abortReason() until the run ends.
  function abort(sourceId, opts = {}) {
    const id = String(sourceId || "");
    const run = state.running.get(id);

    if (!run) {
      if (!game.user?.isGM) return false;
      emitFlow({ action: "abort", sourceId: id });
      return false;
    }

    if (run.aborted) return true;
    run.aborted = true;
    run.abortReason = String(opts?.reason || "end");

    for (const fn of [...run.aborters]) {
      try { fn(); } catch (e) { console.warn(INSTALL_TAG, "An abort handler threw.", e); }
    }
    run.aborters.clear();

    if (run.bubbleId) {
      try { globalThis.FU?.DialogUI?.control?.(run.bubbleId, "close"); } catch (_) {}
    }
    return true;
  }

  function isAborted(sourceId) {
    return state.running.get(String(sourceId || ""))?.aborted === true;
  }

  function abortReason(sourceId) {
    const run = state.running.get(String(sourceId || ""));
    return run?.aborted ? (run.abortReason ?? "end") : null;
  }

  // fn runs once if the event is ended early. Returns a function that takes
  // the handler off again.
  function onAbort(sourceId, fn) {
    const run = state.running.get(String(sourceId || ""));
    if (!run || typeof fn !== "function") return () => {};

    if (run.aborted) {
      try { fn(); } catch (_) {}
      return () => {};
    }

    run.aborters.add(fn);
    return () => run.aborters.delete(fn);
  }

  // Resolves true after ms, or false at once if the event is ended early.
  function wait(sourceId, ms) {
    // Playtest Console fast-forward (Mistilteinn GM only; absent anywhere else).
    const pt = window.oni?.PlaytestHooks;
    if (pt?.waitMs) ms = pt.waitMs(sourceId, ms);
    return new Promise((resolve) => {
      let off = null;
      const timer = pausableTimeout(() => {
        off?.();
        resolve(true);
      }, Math.max(0, Number(ms) || 0));

      off = onAbort(sourceId, () => {
        timer.clear();
        resolve(false);
      });
    });
  }

  // ------------------------------------------------------------
  // Holding the safety timers (choice menu, roleplay)
  // ------------------------------------------------------------
  function broadcastHeld(sourceId, held) {
    setHeld(sourceId, held);
    emitFlow({ action: "held", sourceId, held: !!held });
  }

  function hold(sourceId) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (!run) return;
    run.held += 1;
    if (run.held === 1) broadcastHeld(id, true);
  }

  function release(sourceId) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (!run || run.held <= 0) return;
    run.held -= 1;
    if (run.held === 0) broadcastHeld(id, false);
  }

  // ------------------------------------------------------------
  // Requests to the GM running the event
  // ------------------------------------------------------------
  // handler(data, userId) runs on the GM that runs the event, whoever asked.
  function onRequest(name, handler) {
    if (typeof handler === "function") state.requestHandlers.set(String(name), handler);
  }

  async function handleRequest(name, data, userId) {
    const handler = state.requestHandlers.get(String(name));
    if (!handler) return;
    try {
      await handler(data ?? {}, userId);
    } catch (e) {
      console.warn(INSTALL_TAG, `Request handler "${name}" threw.`, e);
    }
  }

  function request(name, data = {}) {
    if (state.running.size) {
      handleRequest(name, data, game.user?.id ?? null);
      return;
    }
    emitFlow({ action: "request", name: String(name), data });
  }

  // What the event is doing now, for the GM status chip.
  function setProgress(sourceId, progress) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (run) run.progress = progress ? { ...progress, at: Date.now() } : null;
    try { Hooks.callAll("oniEventProgress", { sourceId: id, ...(progress ?? {}) }); } catch (_) {}
  }

  // ------------------------------------------------------------
  // Developer diagnostic: what a stuck event is waiting on
  // ------------------------------------------------------------
  // Console (GM): oni.EventSystem.Flow.diagnose()  (or diagnose({ log: true }) for a table).
  // Read-only. For each event this client runs: its source, the row it is on
  // (nested rows report the innermost one), how long it has sat there, and the
  // flags that keep it waiting (held by a menu/battle, locked, travelling, aborted).
  // Plus what every client sees as active here, whether anything listens for
  // Confirm, and the Battle Director's state when a battle is up.
  function describeSource(sourceId, sceneId) {
    const scene = game.scenes?.get?.(sceneId) ?? null;
    const doc = scene?.tiles?.get?.(sourceId) ?? scene?.tokens?.get?.(sourceId) ?? null;
    const f = doc?.flags?.[MODULE_ID] ?? {};
    return { name: doc?.name || f.townName || f.m2name || f.eventsName || null, kind: doc?.documentName ?? null, scene: scene?.name ?? null };
  }

  function diagnose({ log = false } = {}) {
    const now = Date.now();
    const running = [...state.running].map(([id, run]) => {
      const pr = run.progress ?? null;
      return {
        sourceId: id,
        ...describeSource(id, run.sceneId),
        row: pr ? `${Number(pr.index) + 1}/${pr.total} ${pr.label ?? ""}`.trim() : null,
        summary: pr?.summary || null,
        onRowForMs: pr?.at ? now - pr.at : null,
        runningForMs: run.startedAt ? now - run.startedAt : null,
        held: run.held ?? 0,
        locked: !!run.locked,
        travelling: !!run.travelling,
        stage: game.scenes?.get?.(run.stageId)?.name ?? run.stageId ?? null,
        gmOnStage: isOnStage(id),
        aborted: !!run.aborted,
        waitersOnAbort: run.aborters?.size ?? 0
      };
    });
    const active = [...state.active].map(([id, a]) => ({ sourceId: id, locked: !!a.locked, held: a.held ?? 0, gmUserId: a.gmUserId ?? null }));
    let battle = null;
    try {
      const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.() ?? null;
      if (d) battle = { state: d.state ?? null, started: !!d.dCombat?.started, ended: !!d.dCombat?.ended, endOfCombat: !!d.ctx?.endOfCombat };
    } catch (_) {}
    let confirmListeners = null;
    try { confirmListeners = window.oni?.Input?.hasListeners?.() ?? null; } catch (_) {}
    const out = { at: new Date(now).toISOString(), user: game.user?.name ?? null, isGM: !!game.user?.isGM, running, active, confirmListeners, battle };
    if (log) {
      console.log("[ONI][EventSystem] diagnose", out);
      if (running.length) console.table(running);
      else console.log("[ONI][EventSystem] no event runs on this client" + (active.length ? ` (${active.length} active here, run by another GM)` : ""));
    }
    return out;
  }

  // An event this client runs speaks to its own scene, even with the GM away.
  function emitFlow(payload) {
    try {
      game.socket.emit(SOCKET_CHANNEL, {
        type: MSG_FLOW,
        payload: {
          sceneId: stageOf(payload?.sourceId) ?? canvas?.scene?.id ?? null,
          userId: game.user?.id ?? null,
          ...payload
        }
      });
    } catch (e) {
      console.warn(INSTALL_TAG, "Failed to send a flow message.", e);
    }
  }

  function shouldWaitForInput(sourceId) {
    return state.running.get(String(sourceId))?.locked === true;
  }

  function setActiveBubble(sourceId, bubbleId) {
    const run = state.running.get(String(sourceId));
    if (run) run.bubbleId = bubbleId || null;
    // Playtest Console fast-forward drives the line (Mistilteinn GM only).
    if (run && bubbleId) window.oni?.PlaytestHooks?.onLine?.(String(sourceId), bubbleId);
  }

  // The "Set Movement" action: change the lock for the rest of the event.
  function setMovement(sourceId, locked) {
    const id = String(sourceId || "");
    const run = state.running.get(id);
    if (run) run.locked = !!locked;

    setActive(id, !!locked);

    try {
      game.socket.emit(SOCKET_CHANNEL, {
        type: MSG_FLOW,
        payload: {
          action: "movement",
          sceneId: stageOf(id) ?? canvas?.scene?.id ?? null,
          sourceId: id,
          locked: !!locked
        }
      });
    } catch (e) {
      console.warn(INSTALL_TAG, "Failed to broadcast a movement change.", e);
    }
  }

  async function onSocket(data) {
    try {
      if (!data || data.type !== MSG_FLOW) return;

      const payload = data.payload ?? {};
      const here = !!canvas?.scene && payload.sceneId === canvas.scene.id;
      // What players send to the GM running an event (a press, a pick, an
      // End) comes from the event's scene; that GM may be looking elsewhere.
      const toMyEvent = !!payload.sceneId && [...state.running.values()].some((run) => run.stageId === payload.sceneId);
      const forGM = payload.action === "abort" || payload.action === "request" || payload.action === "advance";
      if (!here && !(forGM && toMyEvent)) return;

      if (payload.action === "movement") {
        if (state.active.has(payload.sourceId)) setActive(payload.sourceId, !!payload.locked);
        return;
      }

      if (payload.action === "held") {
        setHeld(String(payload.sourceId || ""), !!payload.held);
        return;
      }

      if (payload.action === "abort") {
        if (!game.user?.isGM || !game.users?.get(payload.userId)?.isGM) return;
        if (isRunningHere(payload.sourceId)) abort(payload.sourceId);
        return;
      }

      if (payload.action === "request") {
        if (!game.user?.isGM || !state.running.size) return;
        await handleRequest(payload.name, payload.data, payload.userId);
        return;
      }

      if (payload.action === "advance") {
        if (!game.user?.isGM || !state.running.size) return;
        if (!(await isUserInteractor(payload.userId))) return;

        for (const sourceId of payload.sourceIds ?? []) advanceRunning(String(sourceId));
      }
    } catch (e) {
      console.warn(INSTALL_TAG, "Socket handler error.", e);
    }
  }

  // ------------------------------------------------------------
  // The "Set Movement" event action
  // ------------------------------------------------------------
  EventRegistry.register({
    type: ROW_TYPE_MOVEMENT,
    label: "Set Movement",
    category: "Flow",
    supportsSequentialWait: false,
    defaultData: {
      type: ROW_TYPE_MOVEMENT,
      state: "locked"
    },
    execute: async (row, context) => {
      const locked = String(row?.state ?? "locked") !== "free";
      setMovement(context?.tileId, locked);
      return { ok: true, type: ROW_TYPE_MOVEMENT, locked };
    },
    summary: (row) => (String(row?.state ?? "locked") === "free" ? "Free" : "Locked"),
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Movement",
        `<select class="oni-event-row-movement">${kit.options(
          [["locked", "Locked"], ["free", "Free"]],
          String(row.state ?? "locked") === "free" ? "free" : "locked"
        )}</select>`,
        "Changes the lock for the rest of this event. Movement is always freed when the event ends."
      )
    ),
    collectFields: (rowEl, kit) => ({
      state: kit.readText(rowEl, ".oni-event-row-movement", "locked") === "free" ? "free" : "locked"
    })
  });

  window.oni.EventSystem.Flow = {
    installed: true,
    state,
    LOCK_FLAG,
    ROW_TYPE_MOVEMENT,
    LINE_MAX_WAIT_MS,

    isLocalUserInteractor,
    isAutoStarter,
    isUserInteractor,
    arrivalPending,
    eventStartsLocked,

    begin,
    end,
    travel,
    arrive,
    stageOf,
    isOnStage,
    whenOnStage,
    isRunningHere,
    shouldWaitForInput,
    setActiveBubble,
    setMovement,
    press,

    abort,
    isAborted,
    abortReason,
    onAbort,
    wait,
    hold,
    release,
    onRequest,
    request,
    setProgress,
    diagnose
  };

  Hooks.on("oniEventExecuteStart", onExecuteStart);
  Hooks.on("oniEventExecuteDone", onExecuteDone);
  Hooks.on("oniEventTravel", ({ sourceId } = {}) => { if (sourceId) state.travelNoted.add(String(sourceId)); });
  Hooks.on("fuDialogBubblePress", () => { press(); });
  // Foundry also tears the canvas down to redraw the SAME scene when certain
  // fields change on the viewed scene, the weather among them (the time
  // system's sky turns the fog on or off when an event moves the clock or
  // shuts the fog down). That is not the party leaving: the event keeps going.
  // Scene#_onUpdate decides the redraw synchronously and the updateScene hook
  // runs right after it, before the teardown, so the mark is set in time. It
  // only counts for a teardown that follows within a moment.
  const REDRAW_KEYS = ["foreground", "fog.overlay", "width", "height", "padding",
    "grid.type", "grid.size", "grid.distance", "grid.units",
    "drawings", "lights", "sounds", "templates", "tiles", "tokens", "walls", "weather", "background"];
  const REDRAW_MARK_MS = 5000;
  let redrawMark = null;   // { sceneId, at }
  Hooks.on("updateScene", (scene, changed) => {
    try {
      if (!scene || canvas?.scene?.id !== scene.id) return;
      const keys = Object.keys(foundry.utils.flattenObject(changed ?? {}));
      if (!REDRAW_KEYS.some((k) => keys.some((c) => c === k || c.startsWith(k + ".")))) return;
      redrawMark = { sceneId: scene.id, at: Date.now() };
    } catch (_) { /* never block a scene update */ }
  });
  function isSameSceneRedraw() {
    const mark = redrawMark;
    redrawMark = null;
    return !!mark && mark.sceneId === canvas?.scene?.id && Date.now() - mark.at < REDRAW_MARK_MS;
  }

  // Leaving a scene: this client drops the events of the scene it leaves (their
  // locks and its Confirm / Cancel presses belong there).
  // The GM running an event keeps the event itself (it used to end it, and with
  // it a choice or GM panel the table was still answering). Its line of text
  // closes, on every screen: the GM's copy goes with the canvas, so the line is
  // over. The event then waits before its next row until the GM is back
  // (whenOnStage).
  Hooks.on("canvasTearDown", () => {
    if (isSameSceneRedraw()) return;
    const now = Date.now();
    for (const sourceId of state.active.keys()) state.carried.set(sourceId, now);
    // Nothing hands it over (it ended meanwhile, or it was not travelling): look again once the wait is over.
    if (state.active.size) setTimeout(() => window.oni.EventSystem.Core?._queueScan?.("arrival-wait-over"), CARRY_WAIT_MS + 50);
    for (const sourceId of [...state.active.keys()]) endActive(sourceId, { keepLock: state.travelNoted.has(sourceId) });
    state.travelNoted.clear();
    for (const run of state.running.values()) {
      if (run.travelling || !run.bubbleId) continue;
      try { globalThis.FU?.DialogUI?.control?.(run.bubbleId, "close"); } catch (_) {}
    }
  });

  // The GM back on the scene of an event it runs (mid-menu, say): its presses
  // and the event's state on this client come back. A travelling event is
  // handed over by arrive().
  Hooks.on("canvasReady", () => {
    for (const [sourceId, run] of state.running) {
      if (run.travelling || state.active.has(sourceId) || !isOnStage(sourceId)) continue;
      setActive(sourceId, run.locked, game.user?.id ?? null);
      setHeld(sourceId, run.held > 0);
    }
  });

  // The GM running an event has dropped out (closed, reloaded, lost the
  // connection): nothing will end that event now, so end it here.
  Hooks.on("userConnected", (user, connected) => {
    if (connected || !user?.id) return;
    for (const [sourceId, entry] of [...state.active]) {
      if (entry.gmUserId && entry.gmUserId === user.id) forceEnd(sourceId, "gmLeft");
    }
  });

  Hooks.once("ready", () => {
    try {
      game.socket.on(SOCKET_CHANNEL, onSocket);
    } catch (e) {
      console.error(INSTALL_TAG, "Failed to install the socket listener.", e);
    }
  });

  console.debug(INSTALL_TAG, "Installed. API: window.oni.EventSystem.Flow");
})();
