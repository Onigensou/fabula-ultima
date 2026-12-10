// ============================================================================
// Dungeon Pathing System — Fast Travel Mode
//
// Lets the Main Controller teleport the party token to any previously-visited
// landmark tile: Camp, Event, Story, Final Story, and any door / exit / warp
// (enabled teleporter). Per-tile override: fastTravelMode auto|always|never.
// Landing on a door offers that door's own "Enter <place>?" prompt.
//
// Flow:
//   1. Controller clicks 🦅  → enter() checks controller status + visited nodes
//   2. Hand-cursor sprites appear on eligible tiles; left/right nav arrows appear
//   3. All client viewports follow the controller's navigation via game.socket
//   4. Controller clicks a tile → "Travel here?" Dialog.confirm
//   5. On confirm → token teleports (via GM socket), FT mode exits, graph rebuilds
//
// Exiting (ESC / button click / deactivate) snaps all viewports back to token.
// Reset Dungeon also clears visited state, removing FT eligibility.
// ============================================================================
(() => {
  const DP        = globalThis.DungeonPathing ??= {};
  const MODULE_ID = "fabula-ultima-companion";
  const TAG       = "[DungeonPathing][FastTravel]";

  // Default eligible tile types — used only when the per-tile
  // eligibleForFastTravel flag has not been explicitly set.
  const FT_TYPES = new Set(["camp", "event", "story", "final"]);

  // ── Socket broadcast ─────────────────────────────────────────────────────────
  const SOCKET_CH    = `module.${MODULE_ID}`;
  const MSG_ENTER    = "DP_FT_ENTER";
  const MSG_PAN      = "DP_FT_PAN";
  const MSG_EXIT     = "DP_FT_EXIT";
  const MSG_FT_ANIM  = "DP_FT_ANIM";

  const GRYPHON_URL    = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Beastiary/Gryphon/Gryphon_Standard.webm";
  const ANIM_SWOOP_MS  = 800;
  const ANIM_FLYOUT_MS = 700;

  const SOCKET_GUARD = "__ONI_DP_FT_SOCKET__";

  function setupSocketListener() {
    if (window[SOCKET_GUARD]) return;
    window[SOCKET_GUARD] = true;

    game.socket.on(SOCKET_CH, (msg) => {
      if (msg?.type !== MSG_ENTER && msg?.type !== MSG_PAN && msg?.type !== MSG_EXIT && msg?.type !== MSG_FT_ANIM) return;
      // Ignore our own broadcasts (we are the controller driving these)
      if (_active && _isController) return;

      if (msg.type === MSG_ENTER) {
        // Non-controller: free the camera so animatePan works without ticker fighting
        DP.ScanMode?.detachTicker?.();
        // …and watch: the same landmark cursors + who is choosing.
        showWatcherView(msg.payload?.fromUserId ?? null).catch(() => {});
        return;
      }
      if (msg.type === MSG_PAN) {
        const { x, y } = msg.payload ?? {};
        if (canvas?.ready && x != null && y != null) canvas.animatePan({ x, y, duration: 500 });
        return;
      }
      if (msg.type === MSG_EXIT) {
        hideWatcherView();
        // Non-controller: re-engage camera lock and snap back to party token
        DP.ScanMode?.attachTicker?.();
        DP.ScanMode?.snapCameraToToken?.();
        return;
      }
      if (msg.type === MSG_FT_ANIM) {
        const dpState = globalThis.__ONI_DUNGEON_PATHING__?.state ?? null;
        const tkn = dpState?.partyToken ?? null;
        if (tkn) {
          (DP.Sound?.playFastTravelEagle?.() ?? Promise.resolve())
            .catch(() => {})
            .then(() => runGryphonAnimation(tkn, { waitForUpdate: true }))
            .catch(() => { showMesh(tkn); });
        }
        return;
      }
    });

    console.debug(TAG, "Socket listener installed.");
  }

  function broadcastEnter() {
    game.socket.emit(SOCKET_CH, { type: MSG_ENTER, payload: { fromUserId: game.user?.id ?? null } });
  }

  // ── Watcher view (everyone but the controller) ───────────────────────────────
  // Visited landmarks are scene data, so every client resolves the same list
  // and draws the same golden cursors; a banner names who is choosing.
  let _watchBanner = null;

  async function showWatcherView(operatorUserId) {
    if (_active) return;
    await showSprites(resolveEligibleNodes());
    ensureStyles();
    _watchBanner?.remove();
    const name = globalThis.FUCompanion?.api?.MirrorPrompt?.displayName?.(operatorUserId)
      ?? game.users?.get(operatorUserId)?.name ?? "The leader";
    const el = document.createElement("div");
    el.className = "oni-dp-ft-watch";
    el.textContent = `${name} is choosing a destination…`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("ft-visible"));
    _watchBanner = el;
  }

  function hideWatcherView() {
    if (_active) return;
    hideSprites();
    const el = _watchBanner;
    _watchBanner = null;
    if (!el) return;
    el.classList.remove("ft-visible");
    setTimeout(() => el.remove(), 280);
  }
  function broadcastPan(x, y) {
    game.socket.emit(SOCKET_CH, { type: MSG_PAN, payload: { x, y } });
  }
  function broadcastExit() {
    game.socket.emit(SOCKET_CH, { type: MSG_EXIT, payload: {} });
  }

  // ── State ────────────────────────────────────────────────────────────────────
  let _active       = false;
  let _isController = false;
  let _traveling    = false;   // true while a teleport sequence is in progress
  let _eligible     = [];   // node-like objects { nodeId, name, tileType, center, bounds }
  let _focusedIdx   = 0;
  let _container    = null; // PIXI container with cursor sprites
  let _leftBtn      = null; // DOM ◀ button
  let _rightBtn     = null; // DOM ▶ button
  let _escHandler    = null;
  let _clickHandler  = null;
  let _wheelHandler  = null;

  // Gryphon texture cache — loaded once, shared across FT triggers
  let _gryphonTex  = null;
  let _gryphonNatW = 0;
  let _gryphonNatH = 0;
  // The Gryphon webm is decoded once at boot but kept PAUSED: a looping video
  // makes PIXI re-upload the texture every frame on every client, all session,
  // for an animation seen a few times a night. Each fly-in/out plays it while
  // its sprite is on stage; the count covers overlapping flights.
  let _gryphonVideo = null;
  let _gryphonUsers = 0;
  function gryphonPlay() {
    _gryphonUsers++;
    try { _gryphonVideo?.play()?.catch?.(() => {}); } catch {}
  }
  function gryphonRelease() {
    _gryphonUsers = Math.max(0, _gryphonUsers - 1);
    if (_gryphonUsers === 0) { try { _gryphonVideo?.pause(); } catch {} }
  }

  // ── Animation helpers ────────────────────────────────────────────────────────
  function easeInOut(t) {
    return t < 0.5 ? 2*t*t : -1 + (4 - 2*t)*t;
  }

  function tween(fromX, toX, fromY, toY, durationMs, onFrame) {
    return new Promise(resolve => {
      const start = performance.now();
      let done = false;

      // Safety net: if rAF is throttled (minimised window, background tab),
      // snap to the final frame and resolve so the animation chain never stalls.
      const safetyTimer = setTimeout(() => {
        if (done) return;
        done = true;
        onFrame(toX, toY);
        resolve();
      }, durationMs + 300);

      function tick() {
        if (done) return;
        const elapsed = Math.min(performance.now() - start, durationMs);
        const t = easeInOut(elapsed / durationMs);
        onFrame(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
        if (elapsed < durationMs) {
          requestAnimationFrame(tick);
        } else {
          done = true;
          clearTimeout(safetyTimer);
          resolve();
        }
      }
      requestAnimationFrame(tick);
    });
  }

  async function ensureGryphonTexture() {
    if (_gryphonTex) return _gryphonTex;

    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.src = GRYPHON_URL;
      video.loop = true;
      video.muted = true;
      video.crossOrigin = "anonymous";
      video.style.cssText = "position:absolute;width:0;height:0;opacity:0;pointer-events:none;";
      document.body.appendChild(video);

      let resolved = false;
      function onReady() {
        if (resolved) return; resolved = true;
        _gryphonVideo = video;
        _gryphonNatW = video.videoWidth  || 0;
        _gryphonNatH = video.videoHeight || 0;
        _gryphonTex  = PIXI.Texture.from(video);
        // PIXI's VideoResource may autoplay; keep it parked unless a flight is on.
        if (_gryphonUsers === 0) { try { video.pause(); } catch {} }
        resolve(_gryphonTex);
      }

      if (video.readyState >= 2) { onReady(); return; }
      video.addEventListener("loadeddata", onReady, { once: true });
      video.load();
      setTimeout(onReady, 2000);
    });
  }

  // Hide/show token visually via mesh.alpha (PrimaryCanvasGroup) + container.alpha (nameplates etc.)
  function hideMesh(token) {
    if (!token) return;
    if (token.mesh) token.mesh.alpha = 0;
    token.alpha = 0;
  }

  function showMesh(token) {
    if (!token) return;
    if (token.mesh) token.mesh.alpha = 1;
    token.alpha = 1;
  }

  // Gryphon size follows the party sprite as DRAWN, so it respects perspective
  // depth: exploration maps scale the party by depth (Nether Bridge: 288 px on
  // a 110 px grid), which a fixed 2-grid gryphon could not match. Never
  // smaller than the old 2-grid size, so dungeon maps look as before.
  const GRYPHON_TO_PARTY = 1.6;
  function gryphonHeight(token, gSize) {
    const meshH = Number(token?.mesh?.height) || 0;
    return Math.max(gSize * 2, meshH * GRYPHON_TO_PARTY);
  }

  // Vertical centre of the drawn party sprite (a depth sprite stands on its
  // feet, so its centre sits above the token square). World coordinates.
  function spriteCenterY(token, fallbackY) {
    try {
      const b = token?.mesh?.getBounds?.();
      if (!b || !b.height) return fallbackY;
      const p = canvas.stage.worldTransform.applyInverse(new PIXI.Point(b.x + b.width / 2, b.y + b.height / 2));
      return Number.isFinite(p.y) ? p.y : fallbackY;
    } catch { return fallbackY; }
  }

  async function runDropOffAnimation(token, { refreshGuardId = null } = {}) {
    if (!canvas?.stage || !token) return;

    // Token must be invisible before the gryphon arrives
    hideMesh(token);

    const gSize   = Number(canvas?.grid?.size ?? 100) || 100;
    const docX    = Number(token.document?.x ?? 0);
    const docY    = Number(token.document?.y ?? 0);
    const docW    = Number(token.document?.width  ?? 1) * gSize;
    const docH    = Number(token.document?.height ?? 1) * gSize;
    const tokenCX = docX + docW / 2;
    const tokenCY = spriteCenterY(token, docY + docH / 2);

    const pivot  = canvas.stage.pivot;
    const scaleX = canvas.stage.scale.x || 1;
    const halfW  = canvas.app.renderer.width / scaleX / 2;

    const tex = await ensureGryphonTexture().catch(() => null);
    if (!tex) {
      if (refreshGuardId != null) Hooks.off("refreshToken", refreshGuardId);
      showMesh(token); return;
    }

    const natW    = _gryphonNatW || 480;
    const natH    = _gryphonNatH || 270;
    const spriteH = gryphonHeight(token, gSize);
    const spriteW = spriteH * (natW / natH);

    const arrivedX = tokenCX - spriteW / 2;
    const arrivedY = tokenCY - spriteH / 2;
    const startX   = pivot.x - halfW - spriteW;
    const exitX    = pivot.x + halfW + spriteW;

    gryphonPlay();
    const sprite = new PIXI.Sprite(tex);
    sprite.width   = spriteW;
    sprite.height  = spriteH;
    sprite.scale.x *= -1; // flip horizontally (preserves scale magnitude from width setter)
    sprite.x       = startX + spriteW;
    sprite.y       = arrivedY;
    sprite.zIndex  = 999998;
    canvas.stage.sortableChildren = true;
    canvas.stage.addChild(sprite);

    DP.Sound?.playFastTravelWind?.();

    await tween(startX + spriteW, arrivedX + spriteW, arrivedY, arrivedY, ANIM_SWOOP_MS,
      (x, y) => { sprite.x = x; sprite.y = y; });

    await new Promise(r => setTimeout(r, 200));

    // Release the refreshToken guard, then reveal the token
    if (refreshGuardId != null) Hooks.off("refreshToken", refreshGuardId);
    showMesh(token);
    DP.Sound?.playFastTravelLand?.();
    await new Promise(r => setTimeout(r, 150));

    await tween(arrivedX + spriteW, exitX + spriteW, arrivedY, arrivedY, ANIM_FLYOUT_MS,
      (x, y) => { sprite.x = x; sprite.y = y; });

    try { canvas.stage.removeChild(sprite); } catch {}
    try { sprite.destroy({ texture: false }); } catch {}
    gryphonRelease();
  }

  async function runGryphonAnimation(token, { waitForUpdate = false } = {}) {
    if (!canvas?.stage || !token) return null;

    const gSize   = Number(canvas?.grid?.size ?? 100) || 100;
    const docX    = Number(token.document?.x ?? 0);
    const docY    = Number(token.document?.y ?? 0);
    const docW    = Number(token.document?.width  ?? 1) * gSize;
    const docH    = Number(token.document?.height ?? 1) * gSize;
    const tokenCX = docX + docW / 2;
    const tokenCY = spriteCenterY(token, docY + docH / 2);

    const pivot  = canvas.stage.pivot;
    const scaleX = canvas.stage.scale.x || 1;
    const halfW  = canvas.app.renderer.width / scaleX / 2;

    const tex = await ensureGryphonTexture().catch(() => null);
    if (!tex) return null;

    // Derive sprite size from natural video dimensions — no squash/stretch
    const natW    = _gryphonNatW || 480;
    const natH    = _gryphonNatH || 270;
    const spriteH = gryphonHeight(token, gSize);
    const spriteW = spriteH * (natW / natH);

    const arrivedX = tokenCX - spriteW / 2;
    const arrivedY = tokenCY - spriteH / 2;
    const startX   = pivot.x - halfW - spriteW;
    const exitX    = pivot.x + halfW + spriteW;

    gryphonPlay();
    const sprite = new PIXI.Sprite(tex);
    sprite.width   = spriteW;
    sprite.height  = spriteH;
    sprite.scale.x *= -1; // flip horizontally (preserves scale magnitude from width setter)
    sprite.x       = startX + spriteW;
    sprite.y       = arrivedY;
    sprite.zIndex  = 999998;
    canvas.stage.sortableChildren = true;
    canvas.stage.addChild(sprite);

    DP.Sound?.playFastTravelWind?.();

    await tween(startX + spriteW, arrivedX + spriteW, arrivedY, arrivedY, ANIM_SWOOP_MS,
      (x, y) => { sprite.x = x; sprite.y = y; });

    await new Promise(r => setTimeout(r, 150));

    // Install refreshToken guard THEN hide — guard fires after _refreshAlpha() on every render
    // cycle and re-applies mesh.alpha=0, so Foundry's refresh pipeline can never undo our hide.
    const pickupGuardId = Hooks.on("refreshToken", (tp) => {
      if (tp !== token && tp.document?.actorId !== token.document?.actorId) return;
      if (tp.mesh) tp.mesh.alpha = 0;
    });
    hideMesh(token);

    await tween(arrivedX + spriteW, exitX + spriteW, arrivedY, arrivedY, ANIM_FLYOUT_MS,
      (x, y) => { sprite.x = x; sprite.y = y; });

    try { canvas.stage.removeChild(sprite); } catch {}
    try { sprite.destroy({ texture: false }); } catch {} // preserve shared texture
    gryphonRelease();

    if (waitForUpdate) {
      // Non-controller: hold token invisible until the position broadcast arrives,
      // so it appears at the new location rather than flashing at the old one.
      await new Promise(resolve => {
        let resolved = false;
        const timeout = setTimeout(() => {
          if (!resolved) { resolved = true; Hooks.off("updateToken", hId); resolve(); }
        }, 3000);
        const hId = Hooks.on("updateToken", (doc) => {
          if (doc.id !== token.document?.id) return;
          if (resolved) return;
          resolved = true;
          clearTimeout(timeout);
          Hooks.off("updateToken", hId);
          resolve();
        });
      });
      Hooks.off("refreshToken", pickupGuardId);
      showMesh(token);
      return null;
    }

    // Controller path: return token + guard so caller releases the guard after teleport
    return { token, pickupGuardId };
  }

  // A tile with a working teleporter: a door / exit / warp that leads somewhere.
  function isLocationNode(tileDoc) {
    const f = tileDoc?.getFlag?.(MODULE_ID, "teleporter");
    if (!((f?.enabled === true || f?.enabled === "true") && !!f?.destination)) return false;
    // A door Story Gate has switched off (disabledWhen on the tile or in the
    // scene's storyGate rule) leads nowhere, so it is no landmark either.
    // A door still locked by requiresSwitch stays a place you can stand at.
    try { if (globalThis.oni?.StoryGate?.teleporterDisabled?.(tileDoc) === true) return false; } catch { /* old behaviour */ }
    return true;
  }

  // ── Landmark rules (shared with Tile Config) ─────────────────────────────────
  // Per-tile setting `fastTravelMode`: "auto" (default) | "always" | "never".
  // Legacy boolean `eligibleForFastTravel`: true still means Always, but false
  // is IGNORED — the tile presets stamped false on every tile they placed, so it
  // never recorded a GM's choice (it hid every camp of preset-built dungeons).
  const FT_MODES = new Set(["auto", "always", "never"]);

  function fastTravelMode(tileDoc) {
    const key  = DP.PATHING_ROOT_KEY ?? "dungeonPathing";
    const mode = tileDoc?.getFlag?.(MODULE_ID, `${key}.fastTravelMode`);
    if (FT_MODES.has(mode)) return mode;
    const legacy = tileDoc?.getFlag?.(MODULE_ID, `${key}.eligibleForFastTravel`);
    return (legacy === true || legacy === "true") ? "always" : "auto";
  }

  // The tile's type as built (a looted Camp is still a Camp).
  function landmarkType(scene, tileDoc) {
    // A Camp placed with a Terrarium is a Camp landmark while it stands (user, 2026-11-12).
    if (DP.TileState?.terrariumOf?.(tileDoc)?.kind === "camp"
        && DP.TileState?.getCurrentType?.(scene, tileDoc.id) === "camp") return "camp";
    let t = DP.TileState?.getInitialType?.(scene, tileDoc.id) ?? "";
    if (!t || t === "unknown") {
      t = DP.TileState?.resolveType?.(tileDoc) ?? "";
    }
    return t || "";
  }

  // Auto rule: Camp, Event, Story, Final Story, and any tile that leads
  // somewhere (door, exit, warp — an enabled teleporter).
  function isAutoLandmark(scene, tileDoc) {
    return FT_TYPES.has(landmarkType(scene, tileDoc)) || isLocationNode(tileDoc);
  }

  /** Is this tile a Fast Travel point (ignoring visited)? */
  function isLandmark(scene, tileDoc) {
    const mode = fastTravelMode(tileDoc);
    if (mode === "never")  return false;
    if (mode === "always") return true;
    // A tile whose door Story Gate has switched off is no auto landmark, whatever
    // its type (an Event tile that is also a closed door led into a closed area).
    try { if (globalThis.oni?.StoryGate?.teleporterDisabled?.(tileDoc) === true) return false; } catch { /* old behaviour */ }
    return isAutoLandmark(scene, tileDoc);
  }

  const TYPE_LABEL = { camp: "Camp", event: "Event", story: "Story", final: "Final Story", door: "Door" };

  // Name players see: where a door leads (its prompt name / destination map),
  // else the tile's type ("Camp").
  function landmarkLabel(scene, tileDoc) {
    if (isLocationNode(tileDoc)) {
      const destId = tileDoc.getFlag(MODULE_ID, "teleporter")?.destination?.sceneId;
      const sameMap = !destId || destId === scene?.id;
      const custom  = tileDoc.getFlag(MODULE_ID, "teleporter")?.promptName?.trim?.();
      if (custom) return custom;
      if (!sameMap) {
        // "Valley of the Dragon - Lower Trail" inside the Valley → "Lower Trail"
        const name   = DP.locationName?.(tileDoc) || "Exit";
        const region = String(scene?.folder?.name ?? "").trim();
        return (region && name.toLowerCase().startsWith(region.toLowerCase() + " - "))
          ? name.slice(region.length + 3).trim() || name
          : name;
      }
      return "Warp Door";
    }
    const t = landmarkType(scene, tileDoc);
    return TYPE_LABEL[t] || t || "Landmark";
  }

  // ── Arrival = visited ────────────────────────────────────────────────────────
  // Walking onto a tile marks it visited (dp-bootstrap); arriving by teleport
  // or travel did not, so the door the party came in by never unlocked. Mark
  // the landing tile of a dungeon map. An unplayed Story / Final Story tile is
  // left alone: landing there is not playing the beat.
  function tileAtPoint(scene, x, y) {
    if (x == null || y == null) return null;
    return (scene?.tiles?.contents ?? []).find(t =>
      x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height) ?? null;
  }

  async function markArrival(sceneOrId, tileId = null, x = null, y = null) {
    const scene = typeof sceneOrId === "string" ? game.scenes?.get(sceneOrId) : sceneOrId;
    if (!scene) return;
    const mode = scene.flags?.[MODULE_ID]?.[DP.FABULA_ROOT_KEY ?? "oniFabula"]?.[DP.GENERAL_KEY ?? "general"]?.sceneMode;
    if (mode !== "dungeon") return;
    const tileDoc = (tileId && scene.tiles?.get?.(tileId)) || tileAtPoint(scene, x, y);
    if (!tileDoc) return;
    if (DP.TileState?.isVisited?.(scene, tileDoc.id)) return;
    const t = landmarkType(scene, tileDoc);
    if ((t === "story" || t === "final") && !DP.TileState?.isExpired?.(scene, tileDoc.id)) return;
    await DP.Socket?.markVisited?.(scene, tileDoc.id);
  }

  // ── Build eligible node list ─────────────────────────────────────────────────
  // Every visited landmark on this map except the tile the party stands on.
  // With { explain: true } also returns why each candidate was skipped (GM log).
  function resolveEligibleNodes({ explain = false } = {}) {
    const scene = canvas?.scene;
    if (!scene) return explain ? { nodes: [], skipped: [] } : [];

    const tileDocs = scene.tiles?.contents ?? [];
    const result   = [];
    const skipped  = [];
    const hereId   = globalThis.__ONI_DUNGEON_PATHING__?.state?.currentNode?.nodeId ?? null;

    for (const tileDoc of tileDocs) {
      const tileId = tileDoc.id;
      if (!isLandmark(scene, tileDoc)) continue;

      const label = landmarkLabel(scene, tileDoc);
      if (!(DP.TileState?.isVisited(scene, tileId) ?? false)) {
        if (explain) skipped.push({ tileId, label, reason: "not visited yet" });
        continue;
      }
      if (tileId === hereId) {
        if (explain) skipped.push({ tileId, label, reason: "party is standing here" });
        continue;
      }

      const x = Number(tileDoc.x ?? 0);
      const y = Number(tileDoc.y ?? 0);
      const w = Number(tileDoc.width  ?? canvas?.grid?.size ?? 100);
      const h = Number(tileDoc.height ?? canvas?.grid?.size ?? 100);

      result.push({
        nodeId:   tileId,
        name:     label,
        tileType: landmarkType(scene, tileDoc),
        isDoor:   isLocationNode(tileDoc),
        center:   { x: x + w / 2, y: y + h / 2 },
        bounds:   { left: x, right: x + w, top: y, bottom: y + h },
      });
    }

    return explain ? { nodes: result, skipped } : result;
  }

  // ── PIXI sprites on eligible tiles ───────────────────────────────────────────
  let _texture = null;

  async function ensureTexture() {
    if (_texture) return _texture;
    try { _texture = await loadTexture(DP.HAND_CURSOR_URL); } catch { _texture = null; }
    return _texture;
  }

  async function showSprites(nodes) {
    hideSprites();
    if (!nodes?.length || !canvas?.stage) return;

    const tex  = await ensureTexture();
    const cfg  = DP.UI?.CURSOR ?? { SIZE: 36, EDGE_INSET: 0.35 };
    const root = new PIXI.Container();
    root.name   = "ONI DungeonPathing FastTravel";
    root.zIndex = 999997;

    for (const node of nodes) {
      const sprite = tex ? new PIXI.Sprite(tex) : buildFallback();
      if (tex) {
        sprite.width  = cfg.SIZE * 1.2;
        sprite.height = cfg.SIZE * 1.2;
        sprite.anchor.set(0, 0.5);  // left-centre, same as helper mode
        sprite.tint   = 0xffd966;  // golden tint distinguishes from helper mode
      }
      // Same edge-inset positioning formula as helper mode
      sprite.x = node.bounds.right - cfg.SIZE * cfg.EDGE_INSET;
      sprite.y = node.center.y;
      root.addChild(sprite);
    }

    try {
      canvas.stage.sortableChildren = true;
      canvas.stage.addChild(root);
    } catch {}
    _container = root;
  }

  function buildFallback() {
    const g = new PIXI.Graphics();
    g.beginFill(0xffd966, 0.85);
    g.drawCircle(0, 0, 14);
    g.endFill();
    return g;
  }

  function hideSprites() {
    try { _container?.destroy({ children: true }); } catch {}
    _container = null;
  }

  // ── Navigation arrow buttons ─────────────────────────────────────────────────
  const STYLE_ID = "oni-dp-ft-styles";

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
.oni-dp-ft-nav {
  position: fixed;
  z-index: 99999;
  top: 50%;
  transform: translateY(-50%);
  width: 48px;
  height: 80px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  pointer-events: auto;
  font-size: 28px;
  color: #e8c870;
  background: radial-gradient(circle at 40% 35%,
    rgba(90,65,30,0.92) 0%,
    rgba(45,32,14,0.96) 100%);
  border: 2px solid rgba(200,160,80,0.65);
  box-shadow: 0 0 14px rgba(0,0,0,0.55);
  text-shadow: 0 0 8px rgba(0,0,0,0.9);
  opacity: 0;
  transition: opacity 250ms ease, filter 180ms ease;
}
.oni-dp-ft-nav.ft-visible { opacity: 1; }
.oni-dp-ft-nav:hover  { filter: brightness(1.2); }
.oni-dp-ft-nav:active { filter: brightness(0.9); }
.oni-dp-ft-nav-left  { left: 10px; }
.oni-dp-ft-nav-right { right: 10px; }
.oni-dp-ft-watch {
  position: fixed; z-index: 99999; top: 14%; left: 50%; transform: translateX(-50%);
  padding: 8px 22px; border-radius: 8px; pointer-events: none;
  font-family: "Signika", sans-serif; font-size: 18px; font-style: italic; color: #e8c870;
  background: radial-gradient(circle at 40% 35%, rgba(90,65,30,0.92) 0%, rgba(45,32,14,0.96) 100%);
  border: 2px solid rgba(200,160,80,0.65); box-shadow: 0 0 14px rgba(0,0,0,0.55);
  text-shadow: 0 0 8px rgba(0,0,0,0.9);
  opacity: 0; transition: opacity 250ms ease;
}
.oni-dp-ft-watch.ft-visible { opacity: 1; }
    `;
    document.head.appendChild(s);
  }

  function showNavButtons() {
    ensureStyles();
    if (_leftBtn || _rightBtn) return;

    _leftBtn = document.createElement("div");
    _leftBtn.className = "oni-dp-ft-nav oni-dp-ft-nav-left";
    _leftBtn.title = "Previous landmark";
    _leftBtn.innerHTML = "&#9664;"; // ◀
    _leftBtn.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      navigate(-1);
    });

    _rightBtn = document.createElement("div");
    _rightBtn.className = "oni-dp-ft-nav oni-dp-ft-nav-right";
    _rightBtn.title = "Next landmark";
    _rightBtn.innerHTML = "&#9654;"; // ▶
    _rightBtn.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      navigate(1);
    });

    document.body.appendChild(_leftBtn);
    document.body.appendChild(_rightBtn);
    requestAnimationFrame(() => {
      _leftBtn?.classList.add("ft-visible");
      _rightBtn?.classList.add("ft-visible");
    });
  }

  function hideNavButtons() {
    for (const btn of [_leftBtn, _rightBtn]) {
      if (!btn) continue;
      btn.classList.remove("ft-visible");
      setTimeout(() => btn.remove(), 280);
    }
    _leftBtn = _rightBtn = null;
  }

  // ── Navigation logic ─────────────────────────────────────────────────────────
  function navigate(delta) {
    if (!_eligible.length) return;
    _focusedIdx = ((_focusedIdx + delta) % _eligible.length + _eligible.length) % _eligible.length;
    DP.Sound?.playFastTravelCycle?.();
    panToFocused();
  }

  function panToFocused() {
    const node = _eligible[_focusedIdx];
    if (!node) return;
    const { x, y } = node.center;
    canvas?.animatePan?.({ x, y, duration: 500 });
    broadcastPan(x, y);
  }

  // ── Canvas click handler ─────────────────────────────────────────────────────
  function getCanvasView() {
    return canvas?.app?.view ?? canvas?.app?.renderer?.view
      ?? document.querySelector("#board canvas") ?? document.querySelector("canvas");
  }

  function installClickListener() {
    if (_clickHandler) return;
    const view = getCanvasView();
    if (!view) return;

    _clickHandler = (ev) => {
      if (!_active || _traveling || ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();

      const worldPt = DP.Graph?.clientToWorld?.(ev.clientX, ev.clientY);
      if (!worldPt) return;

      let clicked = null;
      for (const node of _eligible) {
        const b = node.bounds;
        if (worldPt.x >= b.left && worldPt.x <= b.right &&
            worldPt.y >= b.top  && worldPt.y <= b.bottom) {
          clicked = node;
          break;
        }
      }
      if (!clicked) return;

      promptTravel(clicked).catch(e => console.error(TAG, "promptTravel failed:", e));
    };

    view.addEventListener("pointerdown", _clickHandler, true);
  }

  function removeClickListener() {
    try {
      const view = getCanvasView();
      if (view && _clickHandler) view.removeEventListener("pointerdown", _clickHandler, true);
    } catch {}
    _clickHandler = null;
  }

  // ── Scroll-wheel navigation ───────────────────────────────────────────────────
  function installWheelListener() {
    if (_wheelHandler) return;
    const view = getCanvasView();
    if (!view) return;

    _wheelHandler = (ev) => {
      if (!_active) return;
      ev.preventDefault();
      ev.stopPropagation();
      navigate(ev.deltaY > 0 ? 1 : -1);
    };

    view.addEventListener("wheel", _wheelHandler, { passive: false, capture: true });
  }

  function removeWheelListener() {
    try {
      const view = getCanvasView();
      if (view && _wheelHandler) view.removeEventListener("wheel", _wheelHandler, true);
    } catch {}
    _wheelHandler = null;
  }

  // ── Travel confirmation + teleport ────────────────────────────────────────────
  async function promptTravel(node) {
    const label = node.name || node.tileType || "this location";
    // Parchment Yes / No that every other client watches (teleporter prompt).
    const ask = globalThis.TeleporterSystem?.askYesNo;
    const confirmed = ask
      ? await ask(["Travel to ", label, "?"])
      : await Dialog.confirm({
          title: "Fast Travel",
          content: `<p style="text-align:center;padding:8px;">Travel to <b>${label}</b>?</p>`,
        });
    if (!confirmed) return;
    await teleportTo(node);
  }

  async function teleportTo(node) {
    const dpState = globalThis.__ONI_DUNGEON_PATHING__?.state ?? null;
    const token   = dpState?.partyToken ?? null;
    if (!token) { console.warn(TAG, "No party token for teleport."); return; }
    if (_traveling) return;

    _traveling = true;
    try {
      const gSize = Number(canvas?.grid?.size ?? 100) || 100;
      const offX  = Number(DP.UI?.TOKEN_OFFSET?.x ?? 0);
      const offY  = Number(DP.UI?.TOKEN_OFFSET?.y ?? 0);
      const tw    = Number(token.document?.width  ?? 1) * gSize;
      const th    = Number(token.document?.height ?? 1) * gSize;

      const targetX = Math.round(node.center.x - tw / 2 + offX);
      const targetY = Math.round(node.center.y - th / 2 + offY);

      // Pan all viewports back to the party token before the animation plays
      const tokenCX = Number(token.document.x) + tw / 2;
      const tokenCY = Number(token.document.y) + th / 2;
      broadcastPan(tokenCX, tokenCY);
      canvas?.animatePan?.({ x: tokenCX, y: tokenCY, duration: 400 });
      await new Promise(r => setTimeout(r, 450));

      // Broadcast to non-controller clients; everyone plays eagle sound then gryphon together
      game.socket.emit(SOCKET_CH, { type: MSG_FT_ANIM, payload: {} });
      await DP.Sound?.playFastTravelEagle?.(450).catch(() => {});
      const meshInfo = await runGryphonAnimation(token).catch(e => {
        console.warn(TAG, "gryphon anim:", e);
        return null;
      });

      // Token is still hidden — update position, play land sound, then reveal at destination
      await token.document.update(
        { x: targetX, y: targetY },
        { animate: false, dungeonPathing: true }
      );
      DP.Sound?.playFastTravelLand?.();
      if (meshInfo?.token) {
        if (meshInfo.pickupGuardId != null) Hooks.off("refreshToken", meshInfo.pickupGuardId);
        showMesh(meshInfo.token);
      }

    } catch (e) {
      console.error(TAG, "teleportTo error:", e);
    } finally {
      // Safety net: never leave the token invisible if something threw
      try { if (!token.destroyed) showMesh(token); } catch {}
      _traveling = false;
      exit({ silent: true }); // land sound already played; suppress the close sfx
      setTimeout(async () => {
        await globalThis.__ONI_DUNGEON_PATHING__?.rebuild?.().catch(() => {});
        // Landed on a door / exit: offer its own "Enter <place>?" prompt, so
        // travelling to an exit is one step from going through it.
        if (node.isDoor) offerDoorAfterLanding(node).catch(e => console.warn(TAG, "door offer:", e));
      }, 250);
    }
  }

  async function offerDoorAfterLanding(node) {
    const scene   = canvas?.scene;
    const tileDoc = scene?.tiles?.get?.(node.nodeId);
    const tokenDoc = globalThis.__ONI_DUNGEON_PATHING__?.state?.partyToken?.document ?? null;
    if (!tileDoc || !tokenDoc) return;
    await globalThis.TeleporterSystem?.offerTeleport?.(tileDoc, tokenDoc);
  }

  // ── ESC key ───────────────────────────────────────────────────────────────────
  function installEsc() {
    if (_escHandler) return;
    _escHandler = (ev) => {
      if (!_active || ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      exit();
    };
    window.addEventListener("keydown", _escHandler, true);
  }

  function removeEsc() {
    if (_escHandler) window.removeEventListener("keydown", _escHandler, true);
    _escHandler = null;
  }

  // ── Enter / Exit ──────────────────────────────────────────────────────────────
  async function enter() {
    if (_active) return;

    // Only the Main Controller can use Fast Travel
    const api = globalThis.__ONI_MOVEMENT_CONTROL_API__;
    console.debug(TAG, "enter(): checking controller status. api=", !!api);
    if (!api?.isCurrentUserMainController) {
      ui.notifications?.warn?.("Movement Control system not ready.");
      return;
    }
    // Main Controller; a GM may drive while no online player holds control
    // (same rule as doors — TeleporterSystem.canOperate).
    const canOperate = globalThis.TeleporterSystem?.canOperate;
    const isController = canOperate
      ? await canOperate().catch(() => false)
      : await api.isCurrentUserMainController();
    console.debug(TAG, "enter(): may operate=", isController);
    if (!isController) {
      ui.notifications?.warn?.("Fast Travel is only available to the Main Controller.");
      return;
    }

    // Check if Fast Travel is enabled for this scene (default: true)
    const ftEnabledRaw = canvas.scene?.getFlag?.(MODULE_ID,
      `${DP.FABULA_ROOT_KEY ?? "oniFabula"}.${DP.GENERAL_KEY ?? "general"}.fastTravelEnabled`);
    if (ftEnabledRaw === false || ftEnabledRaw === "false" || ftEnabledRaw === 0) {
      ui.notifications?.warn?.("Fast Travel is disabled for this scene.");
      return;
    }

    const { nodes, skipped } = resolveEligibleNodes({ explain: true });
    _eligible = nodes;
    console.debug(TAG, "enter(): eligible nodes=", _eligible.length, _eligible.map(n => n.name));
    if (!_eligible.length) {
      // Other maps are reached from the Travel button (dp-scene-travel.js).
      const others = DP.SceneTravel?.getRegionMaps?.() ?? [];
      ui.notifications?.info?.(others.length
        ? "No fast travel points on this map yet. Use the Travel button to go to another map!"
        : "No fast travel points yet. Visit a Camp or a map exit first!");
      if (game.user?.isGM) console.info(TAG, "No eligible landmarks on this map. Skipped:", skipped);
      return;
    }

    _active       = true;
    _isController = true;
    _focusedIdx   = 0;

    DP.Sound?.playConfirm?.();
    broadcastEnter();

    // Free our own camera from the scan ticker so we can pan freely
    DP.ScanMode?.detachTicker?.();
    // Also exit scan mode if it was on (clamp would fight FT panning)
    if (DP.ScanMode?.active) DP.ScanMode?.exitScan?.();

    await showSprites(_eligible);
    showNavButtons();
    installClickListener();
    installWheelListener();
    installEsc();

    // Pan immediately to first eligible tile and sync all viewports
    panToFocused();

    DP.ScanMode?.syncFtBtn?.();
    console.debug(TAG, `Fast Travel active — ${_eligible.length} eligible landmark(s).`);
  }

  function exit({ silent = false } = {}) {
    if (!_active) return;
    _active       = false;
    _isController = false;
    _traveling    = false;

    if (!silent) DP.Sound?.playFastTravelClose?.();

    hideSprites();
    hideNavButtons();
    removeClickListener();
    removeWheelListener();
    removeEsc();

    broadcastExit();

    // Re-engage camera lock and snap back to party token
    DP.ScanMode?.attachTicker?.();
    DP.ScanMode?.snapCameraToToken?.();

    DP.ScanMode?.syncFtBtn?.();
    console.debug(TAG, "Fast Travel exited.");
  }

  function toggle() {
    if (_active) exit();
    else         enter().catch(e => console.error(TAG, "enter failed:", e));
  }

  // ── Public API ────────────────────────────────────────────────────────────────
  DP.FastTravel = {
    get active() { return _active; },
    /** Landmark rules — shared with Tile Config and multi-map travel. */
    fastTravelMode,
    isLandmark,
    isAutoLandmark,
    landmarkLabel,
    landmarkType,
    isLocationNode,
    resolveEligibleNodes,
    markArrival,
    tileAtPoint,
    enter,
    exit,
    toggle,
    /** Exposed for reuse by SceneTravel — plays the gryphon pick-up animation. */
    runGryphonAnimation,
    /** Exposed for reuse by SceneTravel — plays the gryphon drop-off animation. */
    runDropOffAnimation,
    hideMesh,
    showMesh,
  };

  Hooks.once("ready", () => {
    setupSocketListener();
    // Pre-warm gryphon texture so the first animation starts without a load stall
    setTimeout(() => ensureGryphonTexture().catch(() => {}), 2500);
    console.debug(TAG, "Fast Travel System loaded.");
  });
})();
