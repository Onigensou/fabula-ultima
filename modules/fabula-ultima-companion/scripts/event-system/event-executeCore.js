/**
 * [ONI] Event System — Execute Core
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-executeCore.js
 *
 * What this does:
 * - Auto-installs after Foundry is ready
 * - Reads Tile and Token flags from flags.oni-event-system.*
 *   (a Token carrying the flags is an NPC you can talk to)
 * - Scans for nearby Event Tiles / Event Tokens
 * - Uses nearest valid Event Tile as the current candidate
 * - Sends execution requests to GM through fabula-ultima-companion socket
 * - Executes event rows in strict sequence, waiting for each row to finish
 *   (a row may own child lists: the branches of a choice or a condition)
 * - Offers an event only while it is available: not erased, not already run
 *   when it is "once only", and its "available when" condition holds
 *
 * Refactor notes:
 * - UI/UX for the "!" icon is now handled by:
 *   scripts/event-system/event-runtimeUI.js
 * - This core still owns the event startup logic.
 *
 * Requires:
 * - event-constants.js
 * - event-debug.js
 * - event-eventRegistry.js
 * - event-runtimeUI.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][ExecuteCore]";

  // ------------------------------------------------------------
  // Global namespace + guard
  // ------------------------------------------------------------
  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.Core?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const C = window.oni.EventSystem.Constants;
  const D = window.oni.EventSystem.Debug;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const EventRuntimeUI = window.oni.EventSystem.RuntimeUI;
  const Logic = window.oni.EventSystem.Logic;

  if (!C) {
    console.error(INSTALL_TAG, "Missing Constants. Load event-constants.js first.");
    return;
  }

  if (!EventRegistry) {
    console.error(INSTALL_TAG, "Missing EventRegistry. Load event-eventRegistry.js first.");
    return;
  }

  if (!EventRuntimeUI) {
    console.error(INSTALL_TAG, "Missing RuntimeUI. Load event-runtimeUI.js before event-executeCore.js");
    return;
  }

  const DEBUG_SCOPE = "ExecuteCore";
  const CHANNELS = Array.isArray(C.SOCKET_CHANNELS)
    ? C.SOCKET_CHANNELS
    : ["module.fabula-ultima-companion"];

  const STEP_IN_LOAD_WAIT_MS = 8000;

  const MSG_EXECUTE_REQ = C.MSG_EVENT_EXECUTE_REQ || "ONI_EVENT_EXECUTE_REQ_V1";
  const MSG_EXECUTE_START = "ONI_EVENT_EXECUTE_START_V1";
  const MSG_EXECUTE_DONE = C.MSG_EVENT_EXECUTE_DONE || "ONI_EVENT_EXECUTE_DONE_V1";
  const MSG_EXECUTE_ERROR = C.MSG_EVENT_EXECUTE_ERROR || "ONI_EVENT_EXECUTE_ERROR_V1";
  // GM -> every client: an event cut off by a GM reload may start again
  // (event-recovery.js): forget that the party stands in it.
  const MSG_REARM = "ONI_EVENT_REARM_V1";
  // A request no GM answers (the GM is reloading) stops counting as running
  // after this long, so the event can be asked for again.
  const REQUEST_ANSWER_MS = 20000;
  // A step-in start that did not happen is tried again this often, this much later each time.
  const STEP_IN_RETRIES = 3;
  const STEP_IN_RETRY_MS = 2000;
  const unanswered = new Map();   // tileId -> timer

  function answered(tileId) {
    const id = String(tileId || "");
    const timer = unanswered.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    unanswered.delete(id);
  }

  const FALLBACK_DEBUG = {
    log: (...args) => console.log(`[ONI][EventSystem][${DEBUG_SCOPE}]`, ...args),
    verboseLog: (...args) => console.log(`[ONI][EventSystem][${DEBUG_SCOPE}]`, ...args),
    warn: (...args) => console.warn(`[ONI][EventSystem][${DEBUG_SCOPE}]`, ...args),
    error: (...args) => console.error(`[ONI][EventSystem][${DEBUG_SCOPE}]`, ...args),
    group: (...args) => {
      console.groupCollapsed(`[ONI][EventSystem][${DEBUG_SCOPE}]`, ...args);
      return true;
    },
    groupEnd: () => console.groupEnd()
  };

  const DBG = D || FALLBACK_DEBUG;

  // ------------------------------------------------------------
  // Runtime execution state
  // ------------------------------------------------------------
  const gmActiveExecutions = new Set();
  // GM: the runtime context of each event it runs, so a travelling event can
  // point it at the new scene (Core.reannounce).
  const runtimeContexts = new Map();
  const clientRunningTiles = new Set();

  // ------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------
  function stringOrEmpty(value) {
    return String(value ?? "").trim();
  }

  function isTokenSource(sourceLike) {
    const d = sourceLike?.document ?? sourceLike;
    return d?.documentName === "Token";
  }

  function getSourceGridSize(sourceLike) {
    const d = sourceLike?.document ?? sourceLike;
    return Number(d?.parent?.grid?.size ?? canvas?.grid?.size ?? 100) || 100;
  }

  function getTileRect(tileLike) {
    const d = tileLike?.document ?? tileLike;
    // A token's width/height are in grid units, a tile's are in pixels.
    const unit = isTokenSource(d) ? getSourceGridSize(d) : 1;
    const width = Number(d?.width ?? 0) * unit;
    const height = Number(d?.height ?? 0) * unit;
    return {
      left: Number(d?.x ?? 0),
      top: Number(d?.y ?? 0),
      width,
      height,
      right: Number(d?.x ?? 0) + width,
      bottom: Number(d?.y ?? 0) + height
    };
  }

  function getAuthoritativeTokenCenterPx(token, overrideXY = null) {
    const doc = token?.document;
    // token.x/y is the drawn position. The document follows it during a walk
    // but snaps to the destination for an instant whenever Foundry prepares
    // the next move, which would flick anything placed from it.
    const baseX = overrideXY?.x ?? token?.x ?? doc?.x ?? 0;
    const baseY = overrideXY?.y ?? token?.y ?? doc?.y ?? 0;
    const w = token?.w ?? 0;
    const h = token?.h ?? 0;
    return { x: baseX + (w / 2), y: baseY + (h / 2) };
  }

  function pointToRectDistance(point, rect) {
    const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
    const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
    return Math.hypot(dx, dy);
  }

  function normalizeBoolean(raw, fallback = false) {
    if (raw === true || raw === false) return raw;
    if (raw === 1 || raw === 0) return !!raw;

    if (typeof raw === "string") {
      const s = raw.trim().toLowerCase();
      if (["true", "1", "yes", "y", "on"].includes(s)) return true;
      if (["false", "0", "no", "n", "off"].includes(s)) return false;
    }

    return fallback;
  }

  function normalizeProximityPx(raw, fallback = C.DEFAULT_PROXIMITY_PX ?? 0) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(C.MIN_PROXIMITY_PX ?? 0, Math.round(n));
  }

  function findEventConfigObject(tileDoc) {
    const flags = tileDoc?.flags ?? {};

    for (const [scope, scopeObj] of Object.entries(flags)) {
      if (!scopeObj || typeof scopeObj !== "object") continue;

      for (const [, val] of Object.entries(scopeObj)) {
        if (val && typeof val === "object" && ("isEventTile" in val)) {
          return { scope, data: val };
        }
      }

      if ("isEventTile" in scopeObj) {
        return { scope, data: scopeObj };
      }
    }

    return { scope: null, data: null };
  }

  function normalizeEventRows(rawRows) {
    return EventRegistry.normalizeRows(rawRows);
  }

  // Is this event offered right now? Read from the party's switches,
  // variables and this event's own memory; with no game state loaded, it is.
  function isEventAvailable(sourceLike, data) {
    const state = window.oni.EventSystem.GameState;
    if (!state?.readerFor || !Logic) return true;

    const doc = sourceLike?.document ?? sourceLike;
    const sceneId = doc?.parent?.id ?? canvas?.scene?.id ?? null;

    try {
      return Logic.eventAvailable(
        { onceOnly: data.onceOnly, availableWhen: data.availableWhen },
        state.readerFor(sceneId, doc?.id)
      );
    } catch (e) {
      DBG.warn(DEBUG_SCOPE, "Availability check failed; treating the event as available.", e);
      return true;
    }
  }

  function readEventData(tileLike) {
    const doc = tileLike?.document ?? tileLike;
    const found = findEventConfigObject(doc);
    const data = found?.data ?? {};

    return {
      isEventTile: normalizeBoolean(data?.isEventTile, false),
      isHidden: !!doc?.hidden,
      // An NPC with no range set is talkable from one grid away.
      proximityPx: normalizeProximityPx(
        data?.proximityPx,
        isTokenSource(doc) ? getSourceGridSize(doc) : (C.DEFAULT_PROXIMITY_PX ?? 0)
      ),
      eventRows: normalizeEventRows(data?.eventRows ?? []),
      onceOnly: normalizeBoolean(data?.onceOnly, false),
      availableWhen: data?.availableWhen ?? null,
      startMode: Logic ? Logic.normalizeStartMode(data?.startMode) : "button",
      stepInEager: normalizeBoolean(data?.stepInEager, false),
      _scope: found?.scope ?? null,
      _raw: data
    };
  }

  // ------------------------------------------------------------
  // Hold the party the moment this client asks for an event
  // ------------------------------------------------------------
  // The event's own movement lock only lands when the GM has started it, a
  // socket round trip later; a held walk key kept the party walking that
  // long, so a step-in cutscene seemed to start late (Oni 12-25 town walk).
  // This client stops the party at once and hands over to the event's lock
  // when the start arrives (or lets go on done / error / after 4 s).
  const PENDING_LOCK_MS = 4000;
  const pendingHolds = new Map();

  function walkRuntime() {
    return globalThis.FUCompanion?.api?.MovementControlCameraRuntime ?? null;
  }

  function holdForStart(tileId, placeable) {
    const id = String(tileId || "");
    if (!id || pendingHolds.has(id)) return;
    const raw = readEventData(placeable)?._raw ?? {};
    if (raw.lockMovement === false || raw.lockMovement === "false" || raw.lockMovement === 0) return;
    try { walkRuntime()?.lockMovement?.(`event-pending:${id}`); } catch { /* */ }
    pendingHolds.set(id, setTimeout(() => releaseHold(id), PENDING_LOCK_MS));
  }

  function releaseHold(tileId) {
    const id = String(tileId || "");
    const timer = pendingHolds.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    pendingHolds.delete(id);
    try { walkRuntime()?.unlockMovement?.(`event-pending:${id}`); } catch { /* */ }
  }

  function markTileRunning(tileId) {
    const safeTileId = String(tileId || "");
    if (!safeTileId) return;
    clientRunningTiles.add(safeTileId);
  }

  function unmarkTileRunning(tileId) {
    const safeTileId = String(tileId || "");
    if (!safeTileId) return;
    clientRunningTiles.delete(safeTileId);
  }

  function isTileRunningAnywhere(tileId) {
    const safeTileId = String(tileId || "");
    if (!safeTileId) return false;
    return gmActiveExecutions.has(safeTileId) || clientRunningTiles.has(safeTileId);
  }

  async function resolveCurrentDbContext() {
    try {
      const api = window.FUCompanion?.api;
      if (!api?.getCurrentGameDb) {
        DBG.verboseLog(DEBUG_SCOPE, "FUCompanion DB resolver not available.");
        return { db: null, source: null };
      }

      const cache = await api.getCurrentGameDb();
      return {
        db: cache?.db ?? null,
        source: cache?.source ?? null
      };
    } catch (e) {
      DBG.warn(DEBUG_SCOPE, "Failed resolving current DB context:", e);
      return { db: null, source: null };
    }
  }

  async function resolvePartyToken() {
    if (!canvas?.ready) return null;

    const controlled = canvas.tokens?.controlled?.[0] ?? null;

    // A player controls the party token, so their selection IS the party.
    // A GM selects whatever they are working on: an NPC being placed while
    // the players play must not be taken for the party (it put the party
    // "out of range" and the GM refused the players' event; seen live,
    // 2026-10-13). So a GM looks the party token up first and falls back to
    // the selection only on a map that has no party token (GM testing).
    if (controlled && !game.user?.isGM) {
      DBG.verboseLog(DEBUG_SCOPE, "Party token resolved from controlled token.", {
        tokenId: controlled.id,
        tokenName: controlled.name
      });
      return controlled;
    }

    // The GM's fallback takes only a party token: the party (database) actor's
    // or one of its members'. An NPC the GM selects is never the party: on an
    // inn floor with no party token, selecting Mary started the inn welcome
    // with her as the party and spread four hero copies around her
    // (2026-12-25). No party token on the map = no step-in, no talk button.
    const { db, source } = await resolveCurrentDbContext();
    const gmPick = controlled && isPartyLikeToken(controlled, db, source) ? controlled : null;
    if (!db) return gmPick;

    const tokens = canvas.tokens?.placeables ?? [];
    const dbToken =
      tokens.find(t => t?.actor?.id === db.id) ||
      (source ? tokens.find(t => t?.actor?.id === source.id) : null) ||
      tokens.find(t => String(t?.name || "").trim() === String(db?.name || "").trim()) ||
      tokens.find(t => String(t?.actor?.name || "").trim() === String(db?.name || "").trim()) ||
      null;

    if (dbToken) {
      DBG.verboseLog(DEBUG_SCOPE, "Party token resolved from FUCompanion DB fallback.", {
        tokenId: dbToken.id,
        tokenName: dbToken.name
      });
    }

    return dbToken ?? gmPick;
  }

  /** True for the party (database) actor's token and its members' tokens (spread copies, camp, a GM testing with a hero). */
  function isPartyLikeToken(token, db, source) {
    const id = token?.actor?.id ?? token?.document?.actorId ?? null;
    if (!id) return false;
    if (id === db?.id || id === source?.id) return true;
    const gs = window.oni?.EventSystem?.GameState;
    try {
      if (id === gs?.partyActor?.()?.id) return true;
      if ((gs?.partyMembers?.() ?? []).some(a => a?.id === id)) return true;
    } catch { /* GameState not ready: fall through */ }
    const ids = globalThis.FUCompanion?.api?.Spectator?.partyActorIds?.() ?? [];
    return ids.includes(id);
  }

  async function checkProximityForTile(tileLike, partyToken, overrideXY = null) {
    const data = readEventData(tileLike);
    const point = getAuthoritativeTokenCenterPx(partyToken, overrideXY);
    const rect = getTileRect(tileLike);
    const d = pointToRectDistance(point, rect);

    // An NPC offers its talk button by the shared feet-to-feet rule (see
    // scan); accept that too, so the GM never refuses a button it showed.
    const npcRule = isTokenSource(tileLike) ? window.oni.Interact?.npcInRange : null;
    const npcOk = !!npcRule && npcRule(partyToken, point, rect, tileLike);

    return {
      ok: npcOk || d <= data.proximityPx,
      distance: d,
      proximityPx: data.proximityPx
    };
  }

  // user.viewedScene arrives by socket when a client finishes drawing a scene,
  // with no hook to wait on, so it is polled. Bounded: one stuck client does not
  // hold the party.
  async function waitForPlayersOnScene(sceneId) {
    const deadline = Date.now() + STEP_IN_LOAD_WAIT_MS;
    const waitingOn = () => (game.users?.players ?? []).filter(u => u.active && u.viewedScene !== sceneId);
    while (waitingOn().length && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }

  function buildRuntimeContext({ tileDoc, requesterId, partyToken }) {
    return {
      sceneId: canvas?.scene?.id ?? tileDoc?.parent?.id ?? null,
      tileId: tileDoc?.id ?? null,
      requesterId: requesterId ?? game?.user?.id ?? null,
      userId: requesterId ?? game?.user?.id ?? null,
      tokenId: partyToken?.id ?? null,
      actorId: partyToken?.actor?.id ?? null,
      partyToken,
      partyActor: partyToken?.actor ?? null,
      sourceTokenId: isTokenSource(tileDoc) ? (tileDoc?.id ?? null) : null
    };
  }

  function emitSocketMessage(type, payload) {
    for (const ch of CHANNELS) {
      try {
        game.socket.emit(ch, { type, payload });
        DBG.verboseLog(DEBUG_SCOPE, "Socket emit ok.", { channel: ch, type, payload });
        return true;
      } catch (e) {
        DBG.warn(DEBUG_SCOPE, "Socket emit failed on channel.", { channel: ch, type, error: e });
      }
    }
    return false;
  }

  // ------------------------------------------------------------
  // GM execution
  // ------------------------------------------------------------
  // `opts` is for callers inside this client only (never a socket payload):
  //   preset       run a stored event on demand — the Skill Check tile's preset
  //                slates (hidden tiles on a theatre scene). Skips the hidden,
  //                availability, party-token and range gates; does not mark the
  //                event as run (presets replay; the tile keeps its own log).
  //   onRowResult  (row, result) after every row, nested rows included.
  //   playSceneId  (presets only) the scene the table is on while the rows play,
  //                when it is not the slate's own scene: a preset played on the
  //                dungeon map, on an Event map, or a library slate played in a
  //                dungeon's theatre. The tile is still read from its own scene;
  //                the start / done messages and the flow carry this scene, so
  //                clients viewing it accept them. Rows already stamp the scene
  //                the GM is viewing.
  // The asking player's own character token on the scene the GM is viewing
  // (their linked character first, else a party member they own). Null when
  // the GM is looking at another scene: then there is nothing to measure.
  function requesterTokenOn(sceneId, requesterId) {
    if (!requesterId || canvas?.scene?.id !== sceneId) return null;
    const user = game.users?.get(requesterId);
    if (!user || user.isGM) return null;
    const tokens = canvas.tokens?.placeables ?? [];
    const linked = user.character ? tokens.find(t => t?.actor?.id === user.character.id) : null;
    if (linked) return linked;
    const party = globalThis.FUCompanion?.api?.Spectator?.partyActorIds?.() ?? [];
    return tokens.find(t => t?.actor && party.includes(t.actor.id) && t.actor.testUserPermission?.(user, "OWNER")) ?? null;
  }

  //   resume       { rows, stageId, carry } (event-recovery.js "Continue from the
  //                GM pause"): run these rows, the rest of a run a GM reload cut
  //                off, on the scene it had reached. Skips the hidden,
  //                availability and range gates (the event was already under
  //                way); its end counts as the event's end.
  async function gmExecuteEventTile({ sceneId, tileId, requesterId }, opts = {}) {
    const preset = opts?.preset === true;
    const resume = !preset && Array.isArray(opts?.resume?.rows) ? opts.resume : null;
    const onRowResult = typeof opts?.onRowResult === "function" ? opts.onRowResult : null;
    const safeTileId = String(tileId || "");
    const safeSceneId = String(sceneId || "");
    const playSceneId = (preset && opts?.playSceneId) ? String(opts.playSceneId)
      : (resume?.stageId ? String(resume.stageId) : safeSceneId);
    const Recovery = preset ? null : (window.oni.EventSystem.Recovery ?? null);

    const grouped = !!DBG.group?.(DEBUG_SCOPE, `GM Execute Tile [${safeTileId}]`, true);
    // Only a run this call started may be cleaned up on the way out. A refusal
    // ("alreadyExecuting" from a second press) must not end the run in progress.
    let started = false;
    DBG.log(DEBUG_SCOPE, "Execution request received.", {
      sceneId: safeSceneId,
      tileId: safeTileId,
      requesterId
    });

    try {
      const scene = game.scenes?.get(safeSceneId);
      if (!scene) {
        DBG.warn(DEBUG_SCOPE, "Scene not found.", { sceneId: safeSceneId });
        return { ok: false, reason: "sceneNotFound", tileId: safeTileId };
      }

      const tileDoc = scene.tiles?.get(safeTileId) ?? scene.tokens?.get(safeTileId);
      if (!tileDoc) {
        DBG.warn(DEBUG_SCOPE, "Tile not found.", { tileId: safeTileId, sceneId: safeSceneId });
        return { ok: false, reason: "tileNotFound", tileId: safeTileId };
      }

      if (tileDoc.hidden && !preset && !resume) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because tile is hidden.", { tileId: safeTileId });
        return { ok: false, reason: "tileHidden", tileId: safeTileId };
      }

      let data = readEventData(tileDoc);

      if (!data.isEventTile) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because tile is not an Event Tile.", { tileId: safeTileId });
        return { ok: false, reason: "notEventTile", tileId: safeTileId };
      }

      if (!Array.isArray(data.eventRows) || !data.eventRows.length) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because tile has no event rows.", { tileId: safeTileId });
        return { ok: false, reason: "noEventRows", tileId: safeTileId };
      }

      if (!preset && !resume && !isEventAvailable(tileDoc, data)) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because the event is not available.", { tileId: safeTileId });
        return { ok: false, reason: "notAvailable", tileId: safeTileId };
      }

      // Cut off by a GM reload and waiting for the GM's answer (event-recovery.js).
      if (!resume && Recovery?.blocks?.(safeTileId)) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked: the GM has not answered for this event's interrupted run.", { tileId: safeTileId });
        return { ok: false, reason: "recoveryPending", tileId: safeTileId };
      }

      if (gmActiveExecutions.has(safeTileId)) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because tile is already running.", { tileId: safeTileId });
        return { ok: false, reason: "alreadyExecuting", tileId: safeTileId };
      }

      // A preset plays on a theatre scene, where the party has no token.
      // A camp has none either: each member walks their own token there, so a
      // player talking to an NPC in camp is judged by their own character's
      // token (without this every camp Talk was refused as "noPartyToken").
      const partyToken = (await resolvePartyToken().catch(() => null)) ?? requesterTokenOn(safeSceneId, requesterId);
      if (!partyToken && !preset) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because no party token could be resolved.", { tileId: safeTileId });
        return { ok: false, reason: "noPartyToken", tileId: safeTileId };
      }

      if (partyToken && String(partyToken.id) === safeTileId) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked because the event token is the party token.", { tileId: safeTileId });
        return { ok: false, reason: "sourceIsPartyToken", tileId: safeTileId };
      }

      // A step-in event was judged on the client walking the party. Here the
      // walk is still catching up over the network, and a moving token could
      // be refused for a tile it has already reached.
      const stepIn = data.startMode === Logic?.START_MODES?.STEP_IN;
      // GM-button events: a player can never start one (their client never
      // offers it, and this refuses a forged request).
      if (!preset && data.startMode === Logic?.START_MODES?.GM && requesterId
          && !game.users?.get(requesterId)?.isGM) {
        DBG.warn(DEBUG_SCOPE, "Execution blocked: GM-only event requested by a player.", { tileId: safeTileId, requesterId });
        return { ok: false, reason: "gmOnly", tileId: safeTileId };
      }
      if (!stepIn && !preset && !resume) {
        const proximity = await checkProximityForTile(tileDoc, partyToken, null);
        if (!proximity.ok) {
          DBG.warn(DEBUG_SCOPE, "Execution blocked by proximity check.", {
            tileId: safeTileId,
            distance: Math.round(proximity.distance),
            proximityPx: proximity.proximityPx
          });
          return { ok: false, reason: "outOfRange", tileId: safeTileId, proximity };
        }
      }

      // A door or street exit to a place that is not open yet (story-gate/way-gate.js, off unless the game's
      // profile asks for it): somebody says so instead, the party stays here, and the event has not run.
      const shut = (!preset && !resume) ? globalThis.FU?.WayGate?.insteadOf?.(scene, data.eventRows) : null;
      if (shut) {
        DBG.log(DEBUG_SCOPE, "The way is not open yet.", { tileId: safeTileId, to: shut.to, way: shut.way });
        if (!shut.rows.length) return { ok: false, reason: "wayShut", tileId: safeTileId };
        data = { ...data, eventRows: shut.rows, onceOnly: false };
      }

      gmActiveExecutions.add(safeTileId);
      started = true;
      // Playtest Console (Mistilteinn GM only: window.oni.Playtest exists nowhere else) takes its
      // restore point before a story event starts. Absent console: one property check, no await.
      const playtest = window.oni?.Playtest;
      if (playtest?.before) {
        // It may cancel (=== false, nothing else): a start asked for during a console load whose
        // map the load left (PT-QA). The asking client gets the usual refusal and frees its hold.
        let cancel = false;
        try { cancel = (await playtest.before("event", { sceneId: playSceneId, sourceId: safeTileId, doc: tileDoc, data, preset })) === false; } catch (_) {}
        if (cancel) return { ok: false, reason: "playtestStale", tileId: safeTileId };
      }
      // A small note of what the event can change, kept in this GM's browser
      // until it ends (event-recovery.js): a GM reload halfway can be undone.
      Recovery?.begin?.({ sceneId: safeSceneId, playSceneId, sourceId: safeTileId, doc: tileDoc, data, carry: resume?.carry ?? null });
      markTileRunning(safeTileId);
      // Sockets do not echo, so the GM running it never gets its own "start":
      // take this event's "!" off this GM's screen here, as other clients do.
      window.oni.EventSystem.Core?.hideRunningCandidate?.(safeTileId);
      // Stepped in on arrival: the other players may still be drawing the map.
      if (stepIn || resume) await waitForPlayersOnScene(playSceneId);
      window.oni.EventSystem.Flow?.begin(safeTileId, playSceneId, tileDoc);

      emitSocketMessage(MSG_EXECUTE_START, {
        sceneId: playSceneId,
        tileId: safeTileId,
        requesterId,
        gmUserId: game.user?.id ?? null
      });
      announceExecution("start", playSceneId, safeTileId, game.user?.id ?? null);

      const context = buildRuntimeContext({
        tileDoc,
        requesterId,
        partyToken
      });
      context.sourceDoc = tileDoc;
      runtimeContexts.set(safeTileId, context);

      window.oni.EventSystem.WorldFx?.preloadEvent?.(safeTileId, data.eventRows);

      DBG.log(DEBUG_SCOPE, "Beginning event sequence.", {
        tileId: safeTileId,
        rowCount: data.eventRows.length,
        proximityPx: data.proximityPx
      });
      DBG.verboseLog(DEBUG_SCOPE, "Execution context:", context);
      DBG.verboseLog(DEBUG_SCOPE, "Event rows:", data.eventRows);

      const flow = window.oni.EventSystem.Flow;

      // The lists being run, top to bottom, and the row each is on: at a GM
      // pause, what is still to come is a place to carry on from after a GM
      // reload (event-recovery.js). Child lists run awaited, so a stack holds.
      const frames = [];

      // One list of rows, top to bottom. A row that owns child lists (a
      // choice, a condition) runs the one it picks through context.runRows.
      const runList = async (rows) => {
        const frame = { rows, index: -1 };
        frames.push(frame);
        try { return await runFrame(rows, frame); } finally { frames.pop(); }
      };
      const runFrame = (rows, frame) => Logic.runRows(rows, {
        aborted: () => !!flow?.isAborted?.(safeTileId),
        isCritical: (row) => EventRegistry.peek(row?.type)?.critical === true,

        onSkip: (row, result) => {
          DBG.warn(DEBUG_SCOPE, "Row passed over; the event carries on.", {
            tileId: safeTileId,
            rowId: row?.id ?? null,
            type: row?.type ?? null,
            result
          });
        },

        execute: async (row, index, total, next) => {
          const def = EventRegistry.peek(row?.type);
          frame.index = index;

          // Rows act on the GM's canvas: with the GM viewing another scene,
          // the event waits here for them (rows marked offStage need no canvas).
          if (def?.offStage !== true && flow?.whenOnStage && !(await flow.whenOnStage(safeTileId))) {
            return { ok: true, stop: true, aborted: true };
          }

          DBG.log(DEBUG_SCOPE, "Executing row.", {
            tileId: safeTileId,
            rowIndex: index,
            rowNumber: index + 1,
            rowId: row?.id ?? null,
            type: row?.type ?? null
          });

          flow?.setProgress?.(safeTileId, {
            index,
            total,
            label: def?.label ?? String(row?.type ?? ""),
            summary: String(def?.summary?.(row) ?? "")
          });

          // Playtest Console fast-forward (Mistilteinn GM only; absent anywhere
          // else): true at once unless it holds the event before a battle or
          // scene change; false = the event was ended meanwhile.
          if (Recovery?.isRestartRow?.(row)) {
            try {
              Recovery.restartPoint(safeTileId, Recovery.continuationOf(frames), flow?.stageOf?.(safeTileId) ?? playSceneId, def?.label ?? "");
            } catch (e) { DBG.warn(DEBUG_SCOPE, "Could not note the restart point.", e); }
          }

          const ptGate = window.oni?.PlaytestHooks?.beforeRow?.(safeTileId, row, def);
          if (ptGate !== undefined && ptGate !== true && !(await ptGate)) {
            return { ok: true, stop: true, aborted: true };
          }

          const result = await EventRegistry.executeRow(row, {
            ...context,
            rowIndex: index,
            rowNumber: index + 1,
            totalRows: total,
            // What follows in this list (Floating Text keeps a passage on
            // screen while more of it is coming).
            nextRowType: next?.type ?? null,
            runRows: runList
          });

          DBG.verboseLog(DEBUG_SCOPE, "Row result:", result);
          if (onRowResult) { try { onRowResult(row, result); } catch (e) { DBG.warn(DEBUG_SCOPE, "onRowResult threw.", e); } }
          return result;
        }
      });

      const outcome = await runList(resume ? normalizeEventRows(resume.rows) : data.eventRows);
      // Read before the run is cleared below: End (the GM) or a time limit.
      const endReason = outcome?.aborted ? (flow?.abortReason?.(safeTileId) ?? "end") : null;
      // Ended by the GM while Spread Party had the party out: the copies go and the party token is back. (A time
      // limit is offered for "Continue": event-recovery.js tidies if the GM keeps it as it is.)
      if (outcome?.aborted && endReason !== "timeout") {
        try { await window.oni.EventSystem.RowsToken?.tidyParty?.(game.scenes?.get(flow?.stageOf?.(safeTileId) ?? playSceneId)); }
        catch (e) { DBG.warn(DEBUG_SCOPE, "Could not gather the party after the event was ended.", e); }
      }

      if (!outcome?.ok) {
        Recovery?.finish?.(safeTileId, { outcome: "done" });
        DBG.warn(DEBUG_SCOPE, "Sequence stopped because a row failed.", {
          tileId: safeTileId,
          outcome
        });

        emitSocketMessage(MSG_EXECUTE_ERROR, {
          sceneId: playSceneId,
          tileId: safeTileId,
          requesterId,
          rowIndex: outcome?.rowIndex ?? null,
          rowId: outcome?.rowId ?? null
        });
        announceExecution("done", playSceneId, safeTileId);

        return {
          ok: false,
          reason: "rowFailed",
          tileId: safeTileId,
          rowIndex: outcome?.rowIndex ?? null,
          rowId: outcome?.rowId ?? null,
          result: outcome?.result ?? null
        };
      }

      // An event ended early by the GM has not run: it stays available.
      const state = window.oni.EventSystem.GameState;
      if (!preset && !outcome.aborted && state?.markRun
        && Logic.usesRunMemory(data.eventRows, data, (type) => EventRegistry.peek(type))) {
        await state.markRun(safeSceneId, safeTileId);
      }
      Recovery?.finish?.(safeTileId, outcome.aborted ? { outcome: "ended", reason: endReason } : { outcome: "done" });

      DBG.log(DEBUG_SCOPE, "Event sequence finished.", {
        tileId: safeTileId,
        rowCount: data.eventRows.length,
        endedEarly: !!outcome.aborted
      });

      emitSocketMessage(MSG_EXECUTE_DONE, {
        sceneId: playSceneId,
        tileId: safeTileId,
        requesterId
      });
      announceExecution("done", playSceneId, safeTileId);

      return {
        ok: true,
        tileId: safeTileId,
        sceneId: playSceneId,
        endedEarly: !!outcome.aborted
      };
    } catch (e) {
      DBG.error(DEBUG_SCOPE, "GM execution failed.", e);
      if (started) Recovery?.finish?.(safeTileId, { outcome: "done" });

      emitSocketMessage(MSG_EXECUTE_ERROR, {
        sceneId: playSceneId,
        tileId: safeTileId,
        requesterId,
        error: String(e?.message || e)
      });
      announceExecution("done", playSceneId, safeTileId);

      return {
        ok: false,
        reason: "exception",
        tileId: safeTileId,
        error: e
      };
    } finally {
      if (started) {
        gmActiveExecutions.delete(safeTileId);
        runtimeContexts.delete(safeTileId);
        unmarkTileRunning(safeTileId);
        window.oni.EventSystem.Flow?.end(safeTileId);
      }
      if (grouped) DBG.groupEnd?.();
    }
  }

  // Tell the rest of the module, on this client, that an event began or ended.
  // Sockets do not echo to their sender, so the executing GM calls this
  // directly and every other client calls it when the broadcast arrives.
  function announceExecution(phase, sceneId, sourceId, gmUserId = null) {
    try {
      Hooks.callAll(phase === "start" ? "oniEventExecuteStart" : "oniEventExecuteDone", {
        sceneId: String(sceneId || ""),
        sourceId: String(sourceId || ""),
        gmUserId: gmUserId ? String(gmUserId) : null
      });
    } catch (e) {
      DBG.warn(DEBUG_SCOPE, "announceExecution failed.", e);
    }
  }

  // ------------------------------------------------------------
  // Core
  // ------------------------------------------------------------
  const core = {
    installed: true,
    running: false,

    // A travelling event (Flow.travel / Flow.arrive) is now on another scene:
    // once the players there have drawn the map, tell them it is in progress
    // here, as at its start, so they get its lock and its presses.
    // opts.local false: tell the other clients only (the GM coming back to an
    // event's scene; this client's own start hooks already ran).
    async reannounce(sourceId, sceneId, { local = true } = {}) {
      const id = String(sourceId || "");
      const scene = String(sceneId || canvas?.scene?.id || "");
      if (!id || !scene) return;
      const ctx = runtimeContexts.get(id);
      if (ctx) {
        const party = await resolvePartyToken().catch(() => null);
        ctx.sceneId = scene;
        ctx.partyToken = party ?? null;
        ctx.tokenId = party?.id ?? null;
        ctx.actorId = party?.actor?.id ?? null;
        ctx.partyActor = party?.actor ?? null;
      }
      await waitForPlayersOnScene(scene);
      emitSocketMessage(MSG_EXECUTE_START, { sceneId: scene, tileId: id, requesterId: null, gmUserId: game.user?.id ?? null });
      if (local) announceExecution("start", scene, id, game.user?.id ?? null);
    },

    ui: null,
    _hooks: [],
    _socketFn: null,
    _posOverrides: new Map(),
    _scanQueued: false,
    _scanSeq: 0,
    // Step-in events the party is standing in, so each fires once per step.
    _steppedIn: new Set(),
    // True until the first scan that finds the party after this page loaded:
    // that scan only records which step-in tiles the party already stands in.
    // A world/page load with the saved party on a trigger is not a step
    // (it replayed the inn welcome on every GM load, spreading the party).
    // Scene changes after that (doors, event travel) still count as arrivals.
    _seedInside: false,
    // Step-ins whose start did not happen (refused, unanswered, not this client's to start):
    // sourceId -> tries. The step is given back a few times so a later scan can start it.
    _stepInRetry: new Map(),
    _activeCandidate: null,
    _activeTalkCandidate: null,
    _moveWatchTimer: null,

    getActiveCandidate() {
      return this._activeCandidate ? foundry.utils.deepClone(this._activeCandidate) : null;
    },

    // The buttons on offer right now, for keyboard play (window.oni.Interact).
    // Anchors are where the thing itself is: the NPC for a talk, the middle
    // of the tile for an examine point (its "!" rides on the party).
    listInteractions() {
      if (!this.running) return [];
      const allowed = window.oni.EventSystem.Flow?.isLocalUserInteractor?.() ?? true;
      const out = [];

      const talk = this._activeTalkCandidate;
      const talkToken = talk ? (canvas.tokens?.get(talk.tileId) ?? null) : null;
      if (talkToken) {
        out.push({
          target: `token:${talk.tileId}`,
          label: "Talk",
          icon: "fas fa-comment-dots",
          order: 0,
          anchor: { x: talkToken.x + (talkToken.w / 2), y: talkToken.y + (talkToken.h / 2) },
          el: this.ui?.talk?.el ?? null,
          allowed,
          run: () => this.requestExecute(talk.tileId)
        });
      }

      const examine = this._activeCandidate;
      const tile = examine ? (canvas.tiles?.get(examine.tileId) ?? null) : null;
      if (tile) {
        const rect = getTileRect(tile);
        out.push({
          target: `tile:${examine.tileId}`,
          label: "Examine",
          icon: "fas fa-magnifying-glass",
          order: 0,
          anchor: { x: rect.left + (rect.width / 2), y: rect.top + (rect.height / 2) },
          el: this.ui?.examine?.el ?? null,
          allowed,
          run: () => this.requestExecute(examine.tileId)
        });
      }

      return out;
    },

    _setOverride(tokenId, x, y) {
      this._posOverrides.set(String(tokenId), {
        x: Number(x),
        y: Number(y),
        ts: Date.now()
      });
    },

    _getOverride(tokenId) {
      const key = String(tokenId || "");
      const o = this._posOverrides.get(key);
      if (!o) return null;

      const ttl = Number(C.POS_OVERRIDE_TTL_MS ?? 800);
      if ((Date.now() - o.ts) > ttl) {
        this._posOverrides.delete(key);
        return null;
      }

      return o;
    },

    _cleanupOverrides() {
      const ttl = Number(C.POS_OVERRIDE_TTL_MS ?? 800);
      const now = Date.now();

      for (const [tokenId, o] of this._posOverrides.entries()) {
        if ((now - o.ts) > ttl) this._posOverrides.delete(tokenId);
      }
    },

    _stopMoveWatch() {
      if (this._moveWatchTimer) clearInterval(this._moveWatchTimer);
      this._moveWatchTimer = null;
    },

    // Re-scan while the party token is walking, so a button appears as the
    // token comes into range and goes as it leaves, then once more on arrival.
    _startMoveWatch(tokenId) {
      this._stopMoveWatch();

      const startedAt = Date.now();
      const maxMs = Number(C.MOVE_WATCH_MAX_MS ?? 20000);

      this._moveWatchTimer = setInterval(() => {
        const token = canvas?.tokens?.get?.(tokenId) ?? null;
        const src = token?.document?._source ?? null;

        const walking = !!token && !!src
          && (Math.abs(token.x - src.x) > 0.5 || Math.abs(token.y - src.y) > 0.5);

        if (!walking || !this.running || (Date.now() - startedAt) > maxMs) {
          this._stopMoveWatch();
          this._queueScan("moveWatch:arrived");
          return;
        }

        this._queueScan("moveWatch");
      }, Number(C.MOVE_WATCH_INTERVAL_MS ?? 100));
    },

    _queueScan(reason = "unknown") {
      if (this._scanQueued) return;
      this._scanQueued = true;

      requestAnimationFrame(() => {
        requestAnimationFrame(async () => {
          this._scanQueued = false;
          await this.scan(reason);
        });
      });
    },

    async scan(reason = "scan") {
      try {
        if (!canvas?.ready) return;
        if (!this.running) return;

        this._cleanupOverrides();

        // Scans overlap while the party walks; one that resolves after a newer
        // one has started would put back a button that is already out of range.
        const seq = ++this._scanSeq;
        const partyToken = await resolvePartyToken();
        if (seq !== this._scanSeq || !this.running) return;
        if (!partyToken) {
          this._activeCandidate = null;
          this._activeTalkCandidate = null;
          this.ui?.hideAll();
          DBG.verboseLog(DEBUG_SCOPE, "Scan aborted: no party token.", { reason });
          return;
        }

        const ov = this._getOverride(partyToken.id);
        const partyCenter = getAuthoritativeTokenCenterPx(
          partyToken,
          ov ? { x: ov.x, y: ov.y } : null
        );

        const tiles = [
          ...(canvas.tiles?.placeables ?? []),
          ...(canvas.tokens?.placeables ?? []).filter(t => t.id !== partyToken.id)
        ];
        // Examine points (tiles) and talking NPCs (tokens) are offered side by
        // side, so the nearest of each kind is tracked separately.
        let best = null;
        let bestTalk = null;
        let stepInStart = null;

        const flow = window.oni.EventSystem.Flow;

        for (const tile of tiles) {
          const data = readEventData(tile);
          if (!data.isEventTile) continue;
          if (data.isHidden) continue;
          if (!Array.isArray(data.eventRows) || !data.eventRows.length) continue;

          // Starts by itself and never offers a button.
          if (data.startMode === Logic?.START_MODES?.STEP_IN) {
            const proximity = await checkProximityForTile(tile, partyToken, ov ? { x: ov.x, y: ov.y } : null);
            if (seq !== this._scanSeq || !this.running) return;
            if (this._seedInside) {
              // An eager tile the party stands in that is not available yet is
              // not seeded: it starts once it becomes available (Logic.stepInSeed).
              const seeded = Logic?.stepInSeed
                ? Logic.stepInSeed({ inRange: proximity.ok, available: !data.stepInEager || isEventAvailable(tile, data), eager: data.stepInEager })
                : proximity.ok;
              if (seeded) this._steppedIn.add(tile.id);
              else this._steppedIn.delete(tile.id);
              continue;
            }
            const step = Logic.stepInStep({
              inRange: proximity.ok,
              wasInside: this._steppedIn.has(tile.id),
              busy: !!stepInStart || isTileRunningAnywhere(tile.id) || (flow?.state?.active?.size ?? 0) > 0 || !!flow?.arrivalPending?.(),
              available: isEventAvailable(tile, data),
              eager: data.stepInEager,
              held: isTileRunningAnywhere(tile.id)
            });
            if (step.inside) this._steppedIn.add(tile.id);
            else this._steppedIn.delete(tile.id);
            if (step.start) stepInStart = tile.id;
            continue;
          }

          // GM-button events exist on GM screens only.
          const gmOnly = data.startMode === Logic?.START_MODES?.GM;
          if (Logic && !Logic.canSeeStartButton(data.startMode, !!game.user?.isGM)) continue;

          if (isTileRunningAnywhere(tile.id)) continue;
          if (!isEventAvailable(tile, data)) continue;

          const rect = getTileRect(tile);
          const d = pointToRectDistance(partyCenter, rect);

          // An NPC talks when the party stands at its feet (the rule Shop and
          // Refine share, in window.oni.Interact). Examine points keep the
          // range set on them.
          const npcRule = isTokenSource(tile) ? window.oni.Interact?.npcInRange : null;
          if (npcRule ? !npcRule(partyToken, partyCenter, rect, tile) : d > data.proximityPx) continue;

          const candidate = {
            tileId: tile.id,
            tileName: tile.document?.name || tile.name || "Event Tile",
            distance: d,
            proximityPx: data.proximityPx,
            gmOnly
          };

          if (isTokenSource(tile)) {
            if (!bestTalk || d < bestTalk.distance) bestTalk = candidate;
          } else if (!best || d < best.distance) {
            best = candidate;
          }
        }

        this._seedInside = false; // seeded: from now on a step onto a tile counts
        // Every client tracks the step; only one starts the event.
        if (stepInStart && await (flow?.isAutoStarter?.() ?? true)) this.requestExecute(stepInStart);
        if (seq !== this._scanSeq || !this.running) return;

        // A cutscene that holds the party (a locked event) owns the screen: no "!" or talk button for
        // OTHER points nearby until it ends (Oni 12-27: the "!" stayed over the party through the Town
        // Hall's first-visit scene). Free (unlocked) events keep them. A scan runs again when it ends.
        const holding = [...(flow?.state?.active?.values?.() ?? [])].some((e) => e?.locked);
        if (holding) { best = null; bestTalk = null; }

        this._activeCandidate = best;
        this._activeTalkCandidate = bestTalk;
        this.ui?.setInteractive?.(window.oni.EventSystem.Flow?.isLocalUserInteractor?.() ?? true);

        if (best) {
          this.ui?.showForCandidate(
            best,
            partyToken,
            ov ? { x: ov.x, y: ov.y } : null
          );
        } else {
          this.ui?.hide();
        }

        const talkToken = bestTalk ? (canvas.tokens?.get(bestTalk.tileId) ?? null) : null;
        if (talkToken) {
          this.ui?.showTalkForCandidate(bestTalk, talkToken);
        } else {
          this.ui?.hideTalk();
        }

        DBG.verboseLog(DEBUG_SCOPE, "Scan result.", {
          reason,
          partyTokenId: partyToken.id,
          override: ov ?? null,
          activeCandidate: best,
          activeTalkCandidate: bestTalk
        });
      } catch (e) {
        DBG.error(DEBUG_SCOPE, "scan failed:", e);
      }
    },

    // End an event on this client without word from the GM running it (its
    // time limit ran out, or that GM dropped out).
    // An event just began (here or elsewhere): take its "!" / talk button off
    // this screen now and rescan, so nobody can press it a second time.
    hideRunningCandidate(tileId) {
      const id = String(tileId || "");
      if (!id) return;
      if (this._activeCandidate?.tileId === id) {
        this._activeCandidate = null;
        this.ui?.hide();
      }
      if (this._activeTalkCandidate?.tileId === id) {
        this._activeTalkCandidate = null;
        this.ui?.hideTalk();
      }
      this._queueScan("after-execute-start");
    },

    forceEndLocal(sourceId) {
      const id = String(sourceId || "");
      if (!id) return;

      unmarkTileRunning(id);
      announceExecution("done", canvas?.scene?.id ?? null, id);
      this._queueScan("forceEndLocal");
    },

    // An event cut off by a GM reload may start again here: the party no
    // longer counts as standing in it, nothing counts it as running. Only for
    // the event event-recovery.js names (never a blanket reset).
    // keepStep: it only stops counting as running (a save was loaded, or the GM kept its changes);
    // a party that stands in it stays in it, so nothing starts under its feet.
    rearmLocal(sourceId, { keepStep = false } = {}) {
      const id = String(sourceId || "");
      if (!id) return;
      if (!keepStep) this._steppedIn.delete(id);
      answered(id);
      releaseHold(id);
      if (!gmActiveExecutions.has(id)) unmarkTileRunning(id);
      this._queueScan("rearm");
    },

    // GM: re-arm it on every client, this one included.
    rearm(sourceId, sceneId = null, { keepStep = false } = {}) {
      const id = String(sourceId || "");
      if (!id || !game.user?.isGM) return;
      this.rearmLocal(id, { keepStep });
      emitSocketMessage(MSG_REARM, { sourceId: id, sceneId: sceneId ? String(sceneId) : null, userId: game.user.id, keepStep });
    },

    // GM: carry an interrupted event on from its GM pause (event-recovery.js).
    async resume({ sceneId, tileId, rows, stageId = null, carry = null } = {}) {
      if (!game.user?.isGM) return { ok: false, reason: "notGM" };
      const id = String(tileId || "");
      const result = await gmExecuteEventTile({ sceneId, tileId: id, requesterId: game.user.id }, { resume: { rows, stageId, carry } });
      this._queueScan("after-resume");
      return result;
    },

    // A step-in start that did not lead to a run gives its step back, so it is not lost while the
    // party stands on the tile (Oni 12-27). A few tries, further apart each time; leaving the map clears it.
    retryStepIn(tileId) {
      const id = String(tileId || "");
      if (!id || !this._steppedIn.has(id)) return;
      const tries = (this._stepInRetry.get(id) ?? 0) + 1;
      if (tries > STEP_IN_RETRIES) return;
      this._stepInRetry.set(id, tries);
      const sceneId = canvas?.scene?.id ?? null;
      setTimeout(() => {
        if ((canvas?.scene?.id ?? null) !== sceneId || isTileRunningAnywhere(id)) return;
        this._steppedIn.delete(id);
        this._queueScan("stepIn-retry");
      }, STEP_IN_RETRY_MS * tries);
    },

    async requestExecute(tileId) {
      const safeTileId = String(tileId || "");

      try {
        const sceneId = canvas?.scene?.id;
        if (!sceneId || !safeTileId) return;

        if (window.oni.EventSystem.Flow && !window.oni.EventSystem.Flow.isLocalUserInteractor()) {
          DBG.verboseLog(DEBUG_SCOPE, "requestExecute ignored: this user is not the main controller.", {
            tileId: safeTileId
          });
          this.retryStepIn(safeTileId);
          return;
        }

        DBG.log(DEBUG_SCOPE, "requestExecute called.", {
          sceneId,
          tileId: safeTileId,
          userId: game?.user?.id ?? null,
          isGM: !!game?.user?.isGM
        });

        markTileRunning(safeTileId);
        holdForStart(safeTileId, canvas.tiles?.get(safeTileId) ?? canvas.tokens?.get(safeTileId) ?? null);
        if (this._activeCandidate?.tileId === safeTileId) {
          this._activeCandidate = null;
          this.ui?.hide();
        }
        if (this._activeTalkCandidate?.tileId === safeTileId) {
          this._activeTalkCandidate = null;
          this.ui?.hideTalk();
        }

        if (game?.user?.isGM) {
          const result = await gmExecuteEventTile({
            sceneId,
            tileId: safeTileId,
            requesterId: game.user.id
          });
          if (result && !result.ok && !["alreadyExecuting", "rowFailed", "exception"].includes(result.reason)) this.retryStepIn(safeTileId);
          releaseHold(safeTileId);
          this._queueScan("after-gm-execute");
          return;
        }

        const emitted = emitSocketMessage(MSG_EXECUTE_REQ, {
          sceneId,
          tileId: safeTileId,
          requesterId: game?.user?.id ?? null
        });

        if (!emitted) {
          releaseHold(safeTileId);
          unmarkTileRunning(safeTileId);
          this.retryStepIn(safeTileId);
          this._queueScan("requestExecuteEmitFailed");
          return;
        }

        // No GM answers while the GM page reloads: without this the event
        // counted as running here until this page reloaded too (QS-8).
        answered(safeTileId);
        unanswered.set(safeTileId, setTimeout(() => {
          unanswered.delete(safeTileId);
          releaseHold(safeTileId);
          unmarkTileRunning(safeTileId);
          this.retryStepIn(safeTileId);
          this._queueScan("request-unanswered");
        }, REQUEST_ANSWER_MS));
      } catch (e) {
        releaseHold(safeTileId);
        unmarkTileRunning(safeTileId);
        DBG.error(DEBUG_SCOPE, "requestExecute failed:", e);
      }
    },

    async start() {
      if (this.running) return;

      if (!canvas?.ready) {
        DBG.warn(DEBUG_SCOPE, "start() called before canvas is ready.");
        return;
      }
      this._seedInside = true;

      this.ui = new EventRuntimeUI({
        constants: C,
        debug: DBG,
        getOverride: (tokenId) => this._getOverride(tokenId),
        onInteract: async (tileId) => this.requestExecute(tileId)
      });
      this.ui.start();

      this._socketFn = async (msg) => {
        try {
          if (!msg?.type) return;

          if (msg.type === MSG_EXECUTE_REQ) {
            DBG.verboseLog(DEBUG_SCOPE, "Socket RX execute request.", msg);
            if (!game?.user?.isGM) return;

            // The request reaches every GM client; one of them runs it.
            const isPrimaryGM = globalThis.FUCompanion?.isPrimaryGM;
            if (typeof isPrimaryGM === "function" && !isPrimaryGM()) return;

            // A request that never starts must still be answered: the asking
            // client marked the event as running when it sent the request, and
            // only a reply takes that mark off again.
            const refuse = (reason) => emitSocketMessage(MSG_EXECUTE_ERROR, {
              sceneId: msg?.payload?.sceneId ?? null,
              tileId: msg?.payload?.tileId ?? null,
              requesterId: msg?.payload?.requesterId ?? null,
              refused: reason
            });

            const flow = window.oni.EventSystem.Flow;
            if (flow && !(await flow.isUserInteractor(msg?.payload?.requesterId))) {
              DBG.warn(DEBUG_SCOPE, "Execute request refused: sender is not the main controller.", msg?.payload);
              refuse("notMainController");
              return;
            }

            const result = await gmExecuteEventTile(msg.payload);
            // "alreadyExecuting": the run in progress sends its own end.
            // "rowFailed" / "exception": the run started and has reported itself.
            if (result && !result.ok && !["alreadyExecuting", "rowFailed", "exception"].includes(result.reason)) {
              refuse(result.reason);
            }
            this._queueScan("after-socket-execute");
            return;
          }

          if (msg.type === MSG_EXECUTE_START) {
            DBG.verboseLog(DEBUG_SCOPE, "Socket RX execute start.", msg);

            const runningTileId = String(msg?.payload?.tileId || "");
            if (runningTileId) {
              this._stepInRetry.delete(runningTileId);
              answered(runningTileId);
              markTileRunning(runningTileId);
              releaseHold(runningTileId);   // the event's own lock holds from here
              announceExecution("start", msg?.payload?.sceneId, runningTileId, msg?.payload?.gmUserId ?? null);
              this.hideRunningCandidate(runningTileId);
              return;
            }

            this._queueScan("after-execute-start");
            return;
          }

          if (msg.type === MSG_EXECUTE_DONE) {
            DBG.verboseLog(DEBUG_SCOPE, "Socket RX execute done.", msg);

            const finishedTileId = String(msg?.payload?.tileId || "");
            if (finishedTileId) {
              answered(finishedTileId);
              releaseHold(finishedTileId);
              unmarkTileRunning(finishedTileId);
              announceExecution("done", msg?.payload?.sceneId, finishedTileId);
            }

            this._queueScan("after-execute-done");
            return;
          }

          if (msg.type === MSG_EXECUTE_ERROR) {
            DBG.warn(DEBUG_SCOPE, "Socket RX execute error.", msg);

            const erroredTileId = String(msg?.payload?.tileId || "");
            if (erroredTileId) {
              answered(erroredTileId);
              releaseHold(erroredTileId);
              unmarkTileRunning(erroredTileId);
              if (msg?.payload?.requesterId === game.user?.id) this.retryStepIn(erroredTileId);
              announceExecution("done", msg?.payload?.sceneId, erroredTileId);
            }

            this._queueScan("after-execute-error");
            return;
          }

          if (msg.type === MSG_REARM) {
            const sender = game.users?.get(msg?.payload?.userId ?? "");
            if (!sender?.isGM) return;
            this.rearmLocal(msg?.payload?.sourceId, { keepStep: msg?.payload?.keepStep === true });
            return;
          }
        } catch (e) {
          DBG.error(DEBUG_SCOPE, "Socket handler error:", e);
        }
      };

      for (const ch of CHANNELS) {
        try {
          game.socket.on(ch, this._socketFn);
          DBG.verboseLog(DEBUG_SCOPE, "Socket listener installed.", { channel: ch });
        } catch (e) {
          DBG.warn(DEBUG_SCOPE, "Failed installing socket listener.", { channel: ch, error: e });
        }
      }

      const onUpdateToken = async (tokenDoc, changes) => {
        const moved = ("x" in changes) || ("y" in changes);

        const partyToken = await resolvePartyToken();
        if (!partyToken || String(tokenDoc.id) !== String(partyToken.id)) {
          // An event token moved, was hidden/revealed, or had its event edited.
          if (moved || ("hidden" in changes) || ("flags" in changes)) {
            this._queueScan("updateToken(other)");
          }
          return;
        }
        if (!moved) return;

        // No position override here: while a token walks, document.x/y is its
        // animated position, so the buttons ride on the token and range is
        // judged from where it is, not from where it was told to go.
        this._queueScan("updateToken(move)");
        this._startMoveWatch(tokenDoc.id);
      };

      const onCreateToken = () => this._queueScan("createToken");
      const onDeleteToken = () => this._queueScan("deleteToken");
      const onCreateTile = () => this._queueScan("createTile");
      const onDeleteTile = () => this._queueScan("deleteTile");
      const onUpdateTile = () => this._queueScan("updateTile");
      const onControlToken = () => this._queueScan("controlToken");
      const onCanvasPan = async () => {
        const partyToken = await resolvePartyToken();
        if (!partyToken) return;
        const ov = this._getOverride(partyToken.id);
        this.ui?.placeForToken(partyToken, ov ? { x: ov.x, y: ov.y } : null);
      };
      const onCanvasReady = () => {
        this._steppedIn.clear();
        this._stepInRetry.clear();
        this._queueScan("canvasReady");
      };
      // A switch flipped, a variable changed, a save was loaded.
      const onGameStateChanged = () => this._queueScan("gameStateChanged");
      const onResize = async () => {
        const partyToken = await resolvePartyToken();
        if (!partyToken) return;
        const ov = this._getOverride(partyToken.id);
        this.ui?.placeForToken(partyToken, ov ? { x: ov.x, y: ov.y } : null);
      };

      Hooks.on("updateToken", onUpdateToken);
      Hooks.on("createToken", onCreateToken);
      Hooks.on("deleteToken", onDeleteToken);
      Hooks.on("createTile", onCreateTile);
      Hooks.on("deleteTile", onDeleteTile);
      Hooks.on("updateTile", onUpdateTile);
      Hooks.on("controlToken", onControlToken);
      Hooks.on("canvasPan", onCanvasPan);
      Hooks.on("canvasReady", onCanvasReady);
      Hooks.on("oniGameStateChanged", onGameStateChanged);
      window.addEventListener("resize", onResize);

      this._hooks.push(["updateToken", onUpdateToken]);
      this._hooks.push(["createToken", onCreateToken]);
      this._hooks.push(["deleteToken", onDeleteToken]);
      this._hooks.push(["createTile", onCreateTile]);
      this._hooks.push(["deleteTile", onDeleteTile]);
      this._hooks.push(["updateTile", onUpdateTile]);
      this._hooks.push(["controlToken", onControlToken]);
      this._hooks.push(["canvasPan", onCanvasPan]);
      this._hooks.push(["canvasReady", onCanvasReady]);
      this._hooks.push(["oniGameStateChanged", onGameStateChanged]);
      this._hooks.push(["resize", onResize]);

      this.running = true;
      window.oni.Interact?.register?.("event", () => this.listInteractions());

      await this.scan("start");

      DBG.log(DEBUG_SCOPE, "Event System started.", {
        channels: CHANNELS,
        buttonText: C.INTERACT_BUTTON_TEXT || "!",
        defaultProximityPx: C.DEFAULT_PROXIMITY_PX ?? 0
      });
    },

    async stop() {
      if (!this.running) return;

      for (const ch of CHANNELS) {
        try {
          game.socket.off(ch, this._socketFn);
        } catch (_) {}
      }

      for (const [evt, fn] of this._hooks) {
        try {
          if (evt === "resize") window.removeEventListener("resize", fn);
          else Hooks.off(evt, fn);
        } catch (_) {}
      }

      this._hooks = [];
      this._posOverrides.clear();
      this._scanQueued = false;
      this._activeCandidate = null;
      this._activeTalkCandidate = null;
      this._stopMoveWatch();
      clientRunningTiles.clear();

      this.ui?.stop();
      this.ui = null;

      window.oni.Interact?.unregister?.("event");
      this.running = false;

      DBG.log(DEBUG_SCOPE, "Event System stopped.");
    }
  };

  // ------------------------------------------------------------
  // Publish API
  // ------------------------------------------------------------
  core.readEventData = readEventData;
  // GM only: play a stored event on demand (Skill Check presets). See the
  // `opts` note on gmExecuteEventTile.
  core.runPreset = ({ sceneId, tileId, requesterId = null, onRowResult = null, playSceneId = null } = {}) => {
    if (!game.user?.isGM) return Promise.resolve({ ok: false, reason: "notGM" });
    return gmExecuteEventTile({ sceneId, tileId, requesterId: requesterId ?? game.user.id }, { preset: true, onRowResult, playSceneId });
  };
  window.oni.EventSystem.Core = core;

  // ------------------------------------------------------------
  // Auto boot
  // ------------------------------------------------------------
  function boot() {
    if (canvas?.ready) {
      core.start();
    } else {
      Hooks.once("canvasReady", () => core.start());
    }
  }

  Hooks.once("ready", () => {
    DBG.verboseLog(DEBUG_SCOPE, "Boot on ready.");
    boot();
  });

  console.debug(INSTALL_TAG, "Installed. API: window.oni.EventSystem.Core");
})();
