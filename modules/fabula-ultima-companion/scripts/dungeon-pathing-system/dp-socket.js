// ============================================================================
// Dungeon Pathing System — Socket Handlers
// Registers GM-side socket operations so player clients can request:
//   - Tile state mutations (clear, mutate)
//   - Dungeon reset
// All socket calls are handled by the GM since scene flag writes require GM.
// ============================================================================
(() => {
  const DP  = globalThis.DungeonPathing ??= {};
  const TAG = "[DungeonPathing][Socket]";

  // Socket handler names (socketlib — used where timing allows)
  const HANDLERS = {
    CLEAR_TILE:             "dungeonPathing.clearTile",
    MUTATE_TILE:            "dungeonPathing.mutateTile",
    RESET_DUNGEON:          "dungeonPathing.resetDungeon",
    TRIGGER_TREASURE:       "dungeonPathing.triggerTreasure",
    RANDOM_BATTLE:          "dungeonPathing.randomBattle",
    SKILL_CHECK:            "dungeonPathing.skillCheck",
    TRAVEL:                 "dungeonPathing.travel",
    MARK_VISITED:           "dungeonPathing.markVisited",
    UNMARK_VISITED:         "dungeonPathing.unmarkVisited",
    FAST_TRAVEL_TELEPORT:   "dungeonPathing.fastTravelTeleport",
    TURN_STEP:              "dungeonPathing.turnStep",
  };

  // Raw game.socket channel — added while the socketlib handlers below were never
  // registered (installHooks() waited on a socketlib.ready hook that had already
  // fired). dp-bootstrap now registers them directly at ready, but these raw
  // operations still broadcast to every GM, hence the primary-GM gate.
  const RAW_CH    = `module.${DP.MODULE_ID ?? "fabula-ultima-companion"}`;
  const MSG_MV    = "DP_MARK_VISITED";
  const MSG_AS    = "DP_ACTIVATE_SCENE";
  const MSG_TAE   = "DP_TICK_PARTY_AES";
  const MSG_FOG   = "DP_FOG_REVEALED";
  const MSG_EXP   = "DP_EXPIRE_STORY_TILE";
  const MSG_VTG_A = "DP_VERTIGO_APPLY";
  const MSG_VTG_T = "DP_VERTIGO_TICK";
  const MSG_VTG_C = "DP_VERTIGO_CLEAR";
  const MV_GUARD  = "__ONI_DP_MV_SOCKET__";

  DP.Socket = {
    _socket: null,

    /**
     * Install a raw game.socket listener for markVisited requests from player clients.
     * Called on Hooks.once("ready") — game.socket is guaranteed available by then.
     */
    setupRawListener() {
      if (window[MV_GUARD]) return;
      window[MV_GUARD] = true;

      game.socket.on(RAW_CH, async (msg) => {
        if (!game.user?.isGM) return;
        // Multi-GM dedupe: this raw channel broadcasts to BOTH GM clients (unlike
        // the socketlib executeAsGM handlers below, which auto-route to one GM).
        // Gate to the primary GM so tickPartyAEs / markVisited / activateScene /
        // markFogRevealed each run exactly once (double AE ticks otherwise).
        if (DP.isPrimaryGM && !DP.isPrimaryGM()) return;

        if (msg?.type === MSG_MV) {
          const { sceneId, tileId } = msg.payload ?? {};
          const scene = game.scenes.get(sceneId);
          if (!scene || !tileId) { console.warn(TAG, "raw markVisited: bad payload", msg.payload); return; }
          await DP.TileState.markVisited(scene, tileId)
            .catch(e => console.warn(TAG, "raw markVisited failed:", e));
          return;
        }

        if (msg?.type === MSG_AS) {
          const { sceneUuid } = msg.payload ?? {};
          if (!sceneUuid) { console.warn(TAG, "raw activateScene: missing sceneUuid"); return; }
          const campScene = await fromUuid(sceneUuid).catch(() => null);
          if (!campScene || !(campScene instanceof Scene)) {
            console.warn(TAG, "raw activateScene: scene not found for UUID", sceneUuid);
            return;
          }
          await campScene.activate()
            .catch(e => console.warn(TAG, "raw activateScene failed:", e));
          return;
        }

        if (msg?.type === MSG_TAE) {
          // Player client finished a dungeon turn — tick party AEs as GM.
          // Same chain as the tile effect apply — the tick must not overtake an
          // apply emitted earlier in the same turn (see DP.gmSerialize).
          await (DP.gmSerialize ?? (fn => fn()))(() =>
            DP.AELifecycle?.tickPartyAEs?.()
              ?.catch?.(e => console.warn(TAG, "raw tickPartyAEs failed:", e))
          );
          return;
        }

        if (msg?.type === MSG_FOG) {
          const { sceneId, tileId } = msg.payload ?? {};
          const scene = game.scenes.get(sceneId);
          if (!scene || !tileId) { console.warn(TAG, "raw markFogRevealed: bad payload", msg.payload); return; }
          await DP.TileState.markFogRevealed(scene, tileId)
            .catch(e => console.warn(TAG, "raw markFogRevealed failed:", e));
          return;
        }

        if (msg?.type === MSG_EXP) {
          const { sceneId, tileId } = msg.payload ?? {};
          const scene = game.scenes.get(sceneId);
          if (!scene || !tileId) { console.warn(TAG, "raw expireTile: bad payload", msg.payload); return; }
          await (DP.gmSerialize ?? (fn => fn()))(() =>
            DP.TileState.expireTile(scene, tileId)
              .catch(e => console.warn(TAG, "raw expireTile failed:", e))
          );
          return;
        }

        // ── Vertigo ──────────────────────────────────────────────────────────
        // The scene flag is the single source of truth and only a GM may write
        // it. Player clients emit here; the primary-GM gate above keeps the
        // write from happening twice on a dual-GM table.
        if (msg?.type === MSG_VTG_A) {
          await DP.Vertigo?.applyAsGM?.(msg.payload ?? {})
            ?.catch?.(e => console.warn(TAG, "raw vertigoApply failed:", e));
          return;
        }

        if (msg?.type === MSG_VTG_T) {
          await DP.Vertigo?.tickAsGM?.(msg.payload ?? {})
            ?.catch?.(e => console.warn(TAG, "raw vertigoTick failed:", e));
          return;
        }

        if (msg?.type === MSG_VTG_C) {
          await DP.Vertigo?.clearAsGM?.(msg.payload ?? {})
            ?.catch?.(e => console.warn(TAG, "raw vertigoClear failed:", e));
          return;
        }
      });

      console.debug(TAG, "Raw socket listener installed (markVisited, activateScene, tickPartyAEs, expireTile, vertigo).");
    },

    /** Called from dp-bootstrap once socketlib is ready. */
    register(socket) {
      this._socket = socket;

      socket.register(HANDLERS.CLEAR_TILE, async ({ sceneId, tileId, updateTexture = true }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        try {
          await DP.TileState.clearTile(scene, tileId, { updateTexture });
          return { ok: true };
        } catch (e) {
          console.error(TAG, "clearTile socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.MUTATE_TILE, async ({ sceneId, tileId, newType, newTexture }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        try {
          await DP.TileState.mutateTile(scene, tileId, newType, newTexture ?? null);
          return { ok: true };
        } catch (e) {
          console.error(TAG, "mutateTile socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.RESET_DUNGEON, async ({ sceneId }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        try {
          await DP.TileState.resetDungeon(scene);
          return { ok: true };
        } catch (e) {
          console.error(TAG, "resetDungeon socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.TRIGGER_TREASURE, async ({ sceneId, tileId, tokenId, tileType }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        const tileDoc  = scene.tiles.get(tileId);
        const tokenDoc = scene.tokens.get(tokenId);
        if (!tileDoc)  return { ok: false, error: "Tile not found" };
        if (!tokenDoc) return { ok: false, error: "Token not found" };
        const FE = window["oni.TreasureRoulette.TileFrontEnd"];
        if (!FE?.onDbEnterTile) return { ok: false, error: "TileFrontEnd not loaded" };
        try {
          await FE.onDbEnterTile({ tileDocument: tileDoc, tokenDocument: tokenDoc, tileType, fromDungeonPathing: true });
          return { ok: true };
        } catch (e) {
          console.error(TAG, "triggerTreasure socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      // Resolve + launch a random battle. executeAsGM routes to exactly ONE GM,
      // so no primary-GM gate is needed (unlike the raw channel above, which
      // broadcasts to every GM). The reply tells the requesting client whether a
      // battle actually launched so it can skip its closing graph rebuild.
      socket.register(HANDLERS.RANDOM_BATTLE, async ({ sceneId, tileId, tokenId, forced = false, verdict = "auto" }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        if (!DP.RandomBattle?.run) return { ok: false, error: "RandomBattle not loaded" };
        try {
          return await DP.RandomBattle.run({ sceneId, tileId, tokenId, forced, verdict });
        } catch (e) {
          console.error(TAG, "randomBattle socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      // Run a Skill Check tile (dp-skill-check.js). Same one-GM routing as the
      // random battle above; the reply comes when the party leaves for the
      // theatre scene, or when an in-place / skipped check is over.
      socket.register(HANDLERS.SKILL_CHECK, async (args) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        if (!DP.SkillCheck?.run) return { ok: false, error: "SkillCheck not loaded" };
        try {
          return await DP.SkillCheck.run(args);
        } catch (e) {
          console.error(TAG, "skillCheck socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      // Resolve a world-map Travel tile's outcome (day counter, danger /
      // discovery with the GM's choice). Single GM via executeAsGM, as above.
      socket.register(HANDLERS.TRAVEL, async (args) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        if (!DP.Travel?.resolve) return { ok: false, error: "Travel not loaded" };
        try {
          return await DP.Travel.resolve(args);
        } catch (e) {
          console.error(TAG, "travel socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      // One confirmed dungeon step → the party's turn count (dp-turn-start.js).
      // executeAsGM routes to ONE GM, and the write is a world setting whose
      // onChange is the turn-start cue on every client.
      socket.register(HANDLERS.TURN_STEP, async ({ battle = false } = {}) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        if (!DP.TurnStart?.gmStep) return { ok: false, error: "TurnStart not loaded" };
        try {
          await DP.TurnStart.gmStep({ battle: !!battle });
          return { ok: true };
        } catch (e) {
          console.error(TAG, "turnStep socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.MARK_VISITED, async ({ sceneId, tileId }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        try {
          await DP.TileState.markVisited(scene, tileId);
          return { ok: true };
        } catch (e) {
          console.error(TAG, "markVisited socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.UNMARK_VISITED, async ({ sceneId, tileId }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        try {
          await DP.TileState.unmarkVisited(scene, tileId);
          return { ok: true };
        } catch (e) {
          console.error(TAG, "unmarkVisited socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      socket.register(HANDLERS.FAST_TRAVEL_TELEPORT, async ({ sceneId, tokenId, x, y }) => {
        if (!game.user?.isGM) return { ok: false, error: "Not GM" };
        const scene = game.scenes.get(sceneId);
        if (!scene) return { ok: false, error: "Scene not found" };
        const tokenDoc = scene.tokens.get(tokenId);
        if (!tokenDoc) return { ok: false, error: "Token not found" };
        try {
          await tokenDoc.update({ x, y }, { dungeonPathing: true, animate: false });
          return { ok: true };
        } catch (e) {
          console.error(TAG, "fastTravelTeleport socket handler failed", e);
          return { ok: false, error: e?.message };
        }
      });

      console.debug(TAG, "Socketlib handlers registered.");
    },

    // ----- Client-side helpers (non-GM clients call these) -------------------

    async clearTile(scene, tileId, { updateTexture = true } = {}) {
      if (game.user?.isGM) {
        return DP.TileState.clearTile(scene, tileId, { updateTexture });
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for clearTile"); return; }
      return socket.executeAsGM(HANDLERS.CLEAR_TILE, { sceneId: scene.id, tileId, updateTexture });
    },

    // Raw channel, not socketlib — written while the socketlib handlers were
    // never registered (see RAW_CH above).
    async expireTile(scene, tileId) {
      if (game.user?.isGM) {
        return (DP.gmSerialize ?? (fn => fn()))(() => DP.TileState.expireTile(scene, tileId));
      }
      game.socket.emit(RAW_CH, { type: MSG_EXP, payload: { sceneId: scene.id, tileId } });
    },

    async mutateTile(scene, tileId, newType, newTexture = null) {
      if (game.user?.isGM) {
        return DP.TileState.mutateTile(scene, tileId, newType, newTexture);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for mutateTile"); return; }
      return socket.executeAsGM(HANDLERS.MUTATE_TILE, { sceneId: scene.id, tileId, newType, newTexture });
    },

    async resetDungeon(scene) {
      if (game.user?.isGM) {
        return DP.TileState.resetDungeon(scene);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for resetDungeon"); return; }
      return socket.executeAsGM(HANDLERS.RESET_DUNGEON, { sceneId: scene.id });
    },

    async markVisited(scene, tileId) {
      if (game.user?.isGM) {
        return DP.TileState.markVisited(scene, tileId);
      }
      // Bypass socketlib — emit directly on game.socket so the GM's raw listener handles it.
      game.socket.emit(RAW_CH, { type: MSG_MV, payload: { sceneId: scene.id, tileId } });
    },

    async markFogRevealed(scene, tileId) {
      if (game.user?.isGM) {
        return DP.TileState.markFogRevealed(scene, tileId);
      }
      game.socket.emit(RAW_CH, { type: MSG_FOG, payload: { sceneId: scene.id, tileId } });
    },

    async unmarkVisited(scene, tileId) {
      if (game.user?.isGM) {
        return DP.TileState.unmarkVisited(scene, tileId);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for unmarkVisited"); return; }
      return socket.executeAsGM(HANDLERS.UNMARK_VISITED, { sceneId: scene.id, tileId });
    },

    async fastTravelTeleport(scene, tokenId, x, y) {
      if (game.user?.isGM) {
        const tokenDoc = scene.tokens.get(tokenId);
        if (!tokenDoc) return { ok: false, error: "Token not found" };
        await tokenDoc.update({ x, y }, { dungeonPathing: true, animate: false });
        return { ok: true };
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for fastTravelTeleport"); return; }
      return socket.executeAsGM(HANDLERS.FAST_TRAVEL_TELEPORT, { sceneId: scene.id, tokenId, x, y });
    },

    async activateScene(sceneUuid) {
      if (game.user?.isGM) {
        const campScene = await fromUuid(sceneUuid).catch(() => null);
        if (!campScene || !(campScene instanceof Scene)) return { ok: false, error: "Scene not found" };
        try {
          await campScene.activate();
          return { ok: true };
        } catch (e) {
          console.error(TAG, "activateScene (GM direct) failed", e);
          return { ok: false, error: e?.message };
        }
      }
      // Bypass socketlib — emit directly on game.socket so the GM's raw listener
      // handles it.  This avoids the socketlib.ready timing race (same fix as markVisited).
      game.socket.emit(RAW_CH, { type: MSG_AS, payload: { sceneUuid } });
      return { ok: true };
    },

    /**
     * Tick party AEs for a completed dungeon turn.
     * GM calls directly; player emits raw socket so the GM's listener handles it.
     * Same pattern as markVisited — bypasses socketlib to avoid the ready-hook race.
     */
    async tickPartyAEs() {
      if (game.user?.isGM) {
        return DP.AELifecycle?.tickPartyAEs?.();
      }
      game.socket.emit(RAW_CH, { type: MSG_TAE, payload: {} });
    },

    /**
     * Vertigo — afflict / count down / lift.
     * GM calls straight through; players emit on the raw channel, matching the
     * markVisited + tickPartyAEs pattern (bypasses the socketlib.ready race).
     */
    async vertigoApply(scene, tileId, moves) {
      const sceneId = scene?.id ?? canvas?.scene?.id ?? null;
      if (game.user?.isGM) return DP.Vertigo?.applyAsGM?.({ sceneId, tileId, moves });
      game.socket.emit(RAW_CH, { type: MSG_VTG_A, payload: { sceneId, tileId, moves } });
    },

    async vertigoTick(scene) {
      const sceneId = (scene ?? canvas?.scene)?.id ?? null;
      if (game.user?.isGM) return DP.Vertigo?.tickAsGM?.({ sceneId });
      game.socket.emit(RAW_CH, { type: MSG_VTG_T, payload: { sceneId } });
    },

    async vertigoClear(scene) {
      const sceneId = (scene ?? canvas?.scene)?.id ?? null;
      if (game.user?.isGM) return DP.Vertigo?.clearAsGM?.({ sceneId });
      game.socket.emit(RAW_CH, { type: MSG_VTG_C, payload: { sceneId } });
    },

    async triggerTreasure(scene, tileId, tokenId, tileType) {
      if (game.user?.isGM) {
        const FE = window["oni.TreasureRoulette.TileFrontEnd"];
        if (!FE?.onDbEnterTile) { console.warn(TAG, "TileFrontEnd not loaded"); return { ok: false, error: "TileFrontEnd not loaded" }; }
        const tileDoc  = scene.tiles.get(tileId);
        const tokenDoc = scene.tokens.get(tokenId);
        try {
          await FE.onDbEnterTile({ tileDocument: tileDoc, tokenDocument: tokenDoc, tileType, fromDungeonPathing: true });
          return { ok: true };
        } catch (e) {
          console.error(TAG, "triggerTreasure failed", e);
          return { ok: false, error: e?.message };
        }
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for triggerTreasure"); return { ok: false, error: "Socket not ready" }; }
      return socket.executeAsGM(HANDLERS.TRIGGER_TREASURE, { sceneId: scene.id, tileId, tokenId, tileType });
    },

    /**
     * Ask the GM to resolve a Random Battle tile landing.
     * Resolves { ok, appear?, launched?, error? } — see DP.RandomBattle.run().
     */
    /** Count one confirmed dungeon step (dp-turn-start.js). Non-GM only. */
    async requestTurnStep({ battle = false } = {}) {
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) return { ok: false, error: "Socket not ready" };
      return socket.executeAsGM(HANDLERS.TURN_STEP, { battle: !!battle });
    },

    // opts: { forced, verdict } — a story battle tile (see DP.RandomBattle.run).
    async requestRandomBattle(scene, tileId, tokenId, opts = {}) {
      const args = { sceneId: scene.id, tileId, tokenId, forced: !!opts.forced, verdict: opts.verdict ?? "auto" };
      if (game.user?.isGM) {
        if (!DP.RandomBattle?.run) { console.warn(TAG, "RandomBattle not loaded"); return { ok: false, error: "RandomBattle not loaded" }; }
        return DP.RandomBattle.run(args);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for randomBattle"); return { ok: false, error: "Socket not ready" }; }
      return socket.executeAsGM(HANDLERS.RANDOM_BATTLE, args);
    },

    /** Skill Check tile → the main GM's picker and trip. Resolves { ok, travelling?, skipped?, error? }. */
    async requestSkillCheck(scene, tileId, tokenId) {
      const args = { sceneId: scene.id, tileId, tokenId, userId: game.user?.id ?? null };
      if (game.user?.isGM) {
        if (!DP.SkillCheck?.run) { console.warn(TAG, "SkillCheck not loaded"); return { ok: false, error: "SkillCheck not loaded" }; }
        return DP.SkillCheck.run(args);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for skillCheck"); return { ok: false, error: "Socket not ready" }; }
      return socket.executeAsGM(HANDLERS.SKILL_CHECK, args);
    },

    /**
     * Ask the GM to resolve a Travel tile after this client rolled.
     * Resolves { ok, day?, resolved?, launched?, error? } — see DP.Travel.resolve().
     */
    async requestTravel(scene, tileId, tokenId, { outcome, level, alsoDiscovery = false } = {}) {
      const args = { sceneId: scene.id, tileId, tokenId, userId: game.user?.id ?? null, outcome, level, alsoDiscovery };
      if (game.user?.isGM) {
        if (!DP.Travel?.resolve) { console.warn(TAG, "Travel not loaded"); return { ok: false, error: "Travel not loaded" }; }
        return DP.Travel.resolve(args);
      }
      const socket = this._socket ?? window.FUCompanionSocket;
      if (!socket) { console.warn(TAG, "Socket not ready for travel"); return { ok: false, error: "Socket not ready" }; }
      return socket.executeAsGM(HANDLERS.TRAVEL, args);
    }
  };

  // Install the raw socket listener as soon as game.socket is available.
  Hooks.once("ready", () => {
    DP.Socket.setupRawListener();
  });
})();
