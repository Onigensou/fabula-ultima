// ============================================================================
// Dungeon Pathing — Tile Event: Story / Final Story
//
// The story itself is GM-narrated; this handler only marks the beat as played.
// On landing (or on "Use" for a usable tile), or when its "Expire when switch
// is ON" switch turns on if it names one, the tile goes EXPIRED: it swaps to
// the desaturated Expired_Story_Tile texture but keeps its story/final type.
//
// Does NOT clear the tile after triggering — like a JRPG, a played story spot
// stays on the map. A teleporter on the tile still fires on every visit: the
// Teleporter System hooks dungeonPathing.turnEnd, which runs after this handler
// and never looks at the tile's type or texture.
//
// Persistence: the expired marker lives in the scene tileStates entry and on the
// tile document (flag + texture), both captured by the save system's
// dungeonTileData / sceneTileVisibility extractors.
// ============================================================================
(() => {
  const DP  = globalThis.DungeonPathing;
  const TAG = "[DungeonPathing][TileEvent][story]";

  if (!DP?.TileEventRegistry) {
    console.warn(TAG, "TileEventRegistry not ready.");
    return;
  }

  // "Expire when switch is ON" (tile config): a tile that names a switch greys
  // when that switch turns on, not on landing. A boss tile stays lit while the
  // party can still step back from the fight.
  const expireSwitch = (tileDoc) => String(tileDoc?.flags?.[DP.MODULE_ID]?.[DP.PATHING_ROOT_KEY]?.expireSwitch ?? "").trim();
  const switchOn = (name) => { try { return globalThis.oni?.GameState?.getSwitch?.(name) === true; } catch { return false; } };

  async function expire(tileDoc, tokenDoc, scene) {
    if (!tileDoc || !scene) return;
    const sw = expireSwitch(tileDoc);
    if (sw && !switchOn(sw)) return;
    await DP.Socket.expireTile(scene, tileDoc.id);
  }

  // The switch usually turns on from another map (the boss arena), so the
  // primary GM sweeps every scene. Only ever greys a tile: a switch going off
  // (an older save loaded) is undone by the save's own tile states.
  async function sweep() {
    if (!game.user?.isGM || (DP.isPrimaryGM && !DP.isPrimaryGM())) return;
    for (const scene of game.scenes ?? []) {
      for (const td of scene.tiles) {
        const sw = expireSwitch(td);
        if (!sw || !switchOn(sw) || DP.TileState?.isExpired?.(scene, td.id)) continue;
        const type = DP.TileState?.getCurrentType?.(scene, td.id);
        if (type !== DP.TILE_TYPES.STORY && type !== DP.TILE_TYPES.FINAL) continue;
        await DP.Socket.expireTile(scene, td.id);
        console.log(TAG, `"${scene.name}": story tile ${td.id} expired (switch "${sw}" ON).`);
      }
    }
  }
  // Debounced: a save load writes switches and tiles close together.
  let _sweepTimer = null;
  const sweepSoon = () => {
    clearTimeout(_sweepTimer);
    _sweepTimer = setTimeout(() => sweep().catch(e => console.warn(TAG, "expire sweep failed", e)), 1500);
  };
  Hooks.on("oniGameStateChanged", sweepSoon);
  Hooks.on("canvasReady", sweepSoon);   // also after a load: tiles restore after switches

  DP.TileEventRegistry.register(DP.TILE_TYPES.STORY, {
    label:             "Story",
    clearAfterTrigger: false,
    handler:           expire,
  });

  DP.TileEventRegistry.register(DP.TILE_TYPES.FINAL, {
    label:             "Final Story",
    clearAfterTrigger: false,
    handler:           expire,
  });

  // Event = side content that can be visited again (the Deva junction teleports
  // into its map on every landing): nothing happens to the tile itself, it never
  // greys out; its teleporter still fires from turnEnd.
  DP.TileEventRegistry.register(DP.TILE_TYPES.EVENT, {
    label:             "Event",
    clearAfterTrigger: false,
    handler:           async () => {},
  });
})();
