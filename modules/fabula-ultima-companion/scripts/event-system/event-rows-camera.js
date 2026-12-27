/**
 * [ONI] Event System — Camera Pan
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-camera.js
 *
 * What this does:
 * - Registers the "Camera Pan" event action: glide every player's camera to
 *   a point (and zoom), hold it there, and bring it back to the party when
 *   the event ends or a later Camera Pan says "Back to the party".
 *
 * How it fits together:
 * - On an exploration map the follow camera re-centres on the party every
 *   frame, so a pan would be undone the frame after. This takes the camera
 *   from the follow (holdCamera), glides it, and hands it back.
 * - Each client works out its own target: the chat sidebar covers part of
 *   the window, by a different amount on each screen, and the same shift the
 *   follow uses keeps the target in the part the player can see.
 * - The player camera clamp still applies, so a pan past the edge of the map
 *   stops at the edge.
 * - A two-shot frames the party token and a named token together: between
 *   them across, and from the higher head to the lower feet up and down.
 * - The GM's camera is not moved (see event-client.js). The GM status chip
 *   shows "camera away" instead.
 * - "Zoom for a 1920 x 1080 frame" keeps the view on the map image; "The view may pass
 *   the map's edge" (pastEdge) lets that one pan centre something in a corner.
 * - "Keep following" (a named token): the camera rides with the token while it
 *   moves, eased as the CS001 mockup (1 - e^(-6 dt) of the way each frame),
 *   until the next Camera Pan, the event's end, or the token is gone. The row's
 *   duration is the zoom's glide in. The walk follow stays held meanwhile.
 * - A token name may be {var:Name} (a member stored by Pick Members).
 * - While Screen Effect "Freeze frame" holds the scene, a glide or a follow
 *   waits where it is and runs on after.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 * - scripts/map-system/movementControl-cameraRuntime.js
 * - scripts/battle-director/director-camera.js (FUCompanion.api.camera)
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsCamera]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsCamera?.installed) {
    console.debug(INSTALL_TAG, "Already installed; skipping.");
    return;
  }

  const Logic = window.oni.EventSystem.Logic;
  const EventRegistry = window.oni.EventSystem.EventRegistry;
  const Client = window.oni.EventSystem.Client;
  if (!Logic || !EventRegistry || !Client) {
    console.error(INSTALL_TAG, "Missing Logic, EventRegistry or Client. Check load order.");
    return;
  }

  const KIND_PAN = "camera.pan";
  const HOLD_ID = "event-camera";

  const DEFAULT_SECONDS = 1.2;
  const MAX_SECONDS = 20;
  // The glide back to the party when an event ends with the camera away.
  const RETURN_MS = 900;

  const TARGETS = [
    ["offset", "Offset from the current view"],
    ["source", "This event's tile / token"],
    ["token", "A named token"],
    ["point", "A point on the map"],
    ["twoShot", "Two-shot: the party and a named token (no name: the party alone, held)"],
    ["party", "Back to the party"]
  ];

  const MOTIONS = [
    ["smooth", "Smooth (eases in and out)"],
    ["pullBack", "Pull-back (like a camera moving back)"]
  ];

  // Keep following: how fast the camera catches the token (the mockup's
  // k = 1 - e^(-6 dt), dt in seconds and at most 0.05 a frame).
  const FOLLOW = { rate: 6, maxDtS: 0.05 };
  // A cutscene mockup's screen.
  const FRAME = { w: 1920, h: 1080 };

  const flow = () => window.oni.EventSystem.Flow;
  const gameState = () => window.oni.EventSystem.GameState ?? window.oni.GameState ?? null;
  // Screen Effect "Freeze frame" holds the scene (event-rows-media.js).
  const frozen = () => window.oni.EventSystem.RowsMedia?.isFrozen?.() === true;
  // The scene clock: stands still while frozen, so a glide caught by a freeze
  // (a player's frame loop stops) runs on after it instead of jumping ahead.
  const sceneNow = () => window.oni.EventSystem.RowsMedia?.sceneNow?.() ?? performance.now();
  const followRuntime = () => globalThis.__ONI_MOVEMENT_CONTROL_CAMERA_RUNTIME__ ?? null;

  // This client's camera while an event has it. One camera, so one of these.
  //   { home, target, ticker }
  let view = null;

  // ------------------------------------------------------------
  // Where things are
  // ------------------------------------------------------------
  function currentView() {
    return {
      x: canvas.stage.pivot.x,
      y: canvas.stage.pivot.y,
      scale: canvas.stage.scale.x
    };
  }

  // Half the chat sidebar, in world units: added to a point so that it lands
  // in the middle of what the player can see, not of the whole window.
  function visibleShift(scale) {
    try {
      const cam = globalThis.FUCompanion?.api?.camera;
      if (!cam?.viewportOf || !cam?.pivotShift) return { x: 0, y: 0 };
      return cam.pivotShift(cam.viewportOf().insets ?? null, scale || 1);
    } catch (_) {
      return { x: 0, y: 0 };
    }
  }

  // "Zoom for a 1920 x 1080 frame" (a cutscene mockup's numbers): the share of
  // that frame this player's visible area is (the chat sidebar left out), so a
  // smaller window shows the same picture, smaller, not a tighter crop.
  function visibleSize() {
    let w = window.innerWidth || 1920, h = window.innerHeight || 1080, i = null;
    try {
      const vp = globalThis.FUCompanion?.api?.camera?.viewportOf?.();
      if (vp) { w = vp.w; h = vp.h; i = vp.insets ?? null; }
    } catch (_) {}
    return { w: Math.max(1, w - (i?.left ?? 0) - (i?.right ?? 0)), h: Math.max(1, h - (i?.top ?? 0) - (i?.bottom ?? 0)) };
  }

  function frameShare(size = visibleSize()) {
    return Math.max(0.05, Math.min(size.w / FRAME.w, size.h / FRAME.h));
  }

  // The row's zoom on this client: as given, or scaled to this window.
  function zoomOf(data, fallback) {
    const z = Logic.toNumber(data?.zoom, 0);
    if (!(z > 0)) return fallback;
    return data?.zoomFrame === true ? z * frameShare() : z;
  }

  // Plain helper, also for tests: keep a view's visible area on the map image,
  // like the mockup's camera (an image smaller than the view is centred).
  // v: { x, y, scale } (visible centre, world px); size: visible px; d: the
  // scene's { sceneX, sceneY, sceneWidth, sceneHeight }.
  function clampToImage(v, size, d) {
    const hw = size.w / 2 / v.scale, hh = size.h / 2 / v.scale;
    const axis = (c, start, len, half) => (len <= half * 2 ? start + len / 2 : Math.min(Math.max(c, start + half), start + len - half));
    return { x: axis(v.x, d.sceneX, d.sceneWidth, hw), y: axis(v.y, d.sceneY, d.sceneHeight, hh), scale: v.scale };
  }

  function centerOfDocument(doc) {
    if (!doc) return null;
    // A token's width/height are in grid units, a tile's are in pixels.
    const unit = doc.documentName === "Token" ? (Number(doc.parent?.grid?.size ?? canvas?.grid?.size) || 100) : 1;
    return {
      x: Number(doc.x ?? 0) + ((Number(doc.width ?? 0) * unit) / 2),
      y: Number(doc.y ?? 0) + ((Number(doc.height ?? 0) * unit) / 2)
    };
  }

  function findTokenByName(name) {
    const wanted = String(name ?? "").trim().toLowerCase();
    if (!wanted) return null;
    return (window.oni.EventSystem.RowsToken?.partyLast?.(canvas.tokens?.placeables ?? []) ?? canvas.tokens?.placeables ?? []).find(t =>
      String(t.name ?? "").trim().toLowerCase() === wanted
      || String(t.actor?.name ?? "").trim().toLowerCase() === wanted
    ) ?? null;
  }

  // What a token takes up on the map, by its drawn sprite where there is one
  // (a sprite scaled past its grid box overhangs it): { x, top, bottom }, x
  // the token's centre. World px.
  function spanOf(token) {
    const x = token.center.x;
    try {
      const mesh = token.mesh;
      const wt = canvas.stage.worldTransform;
      const b = mesh && !mesh.destroyed ? mesh.getBounds() : null;
      if (b && b.height > 0 && wt?.d) {
        return { x, top: (b.y - wt.ty) / wt.d, bottom: (b.y + b.height - wt.ty) / wt.d };
      }
    } catch (_) { /* the grid box below */ }
    return { x, top: token.y, bottom: token.y + token.h };
  }

  // Plain helper, also for tests. a, b: { x, top, bottom } in world px.
  // Across: halfway between the two centres. Up and down: halfway between the
  // higher sprite top and the lower token's feet.
  function twoShotPoint(a, b) {
    return {
      x: (a.x + b.x) / 2,
      y: (Math.min(a.top, b.top) + Math.max(a.bottom, b.bottom)) / 2
    };
  }

  // {var:Name} in a token name, read on the GM when the row runs.
  function withVariables(text) {
    const raw = String(text ?? "");
    const state = gameState();
    if (!raw.includes("{") || !state?.getVariable || !Logic.substituteVars) return raw;
    return Logic.substituteVars(raw, (name) => (state.getVariableText ?? state.getVariable)(name));
  }

  // Plain helpers, also for tests.
  // Where the follow aims: the token's drawn centre (its box as drawn this
  // frame, so it moves with a walk), followDy px lower (negative = higher).
  // box: { x, y, w, h } world px.
  function followPoint0(box, followDy = 0) {
    return {
      x: Number(box.x) + (Number(box.w) / 2),
      y: Number(box.y) + (Number(box.h) / 2) + (Number(followDy) || 0)
    };
  }

  // One frame of the follow: the share of the way to the target this frame.
  function followShare(dtMs) {
    const dt = Math.min(FOLLOW.maxDtS, Math.max(0, Number(dtMs) || 0) / 1000);
    return 1 - Math.exp(-dt * FOLLOW.rate);
  }

  function followStep(at, target, dtMs) {
    const k = followShare(dtMs);
    return { x: at.x + ((target.x - at.x) * k), y: at.y + ((target.y - at.y) * k) };
  }

  // The party token, as Play Animation's "On the party" finds it (the token
  // the event was started for), else the one the follow camera is on.
  function partyToken(data) {
    return canvas.tokens?.get(data.partyTokenId) ?? followRuntime()?.getFollowToken?.() ?? null;
  }

  // The party view to go back to: live from the follow where there is one.
  function homeView() {
    return followRuntime()?.getFollowTarget?.() ?? view?.home ?? currentView();
  }

  function resolveTarget(data, sourceId) {
    // An offset is measured from where the camera is MEANT to be, not from
    // where it happens to be this frame: the party view for a first pan, the
    // last pan's target after that. A client whose camera is still catching
    // up (it just joined, its window was covered) would otherwise end up
    // somewhere else than everyone else (seen live, 2026-10-13).
    const from = view?.target ?? homeView();
    const scale = zoomOf(data, from.scale);

    if (data.mode === "party") return homeView();

    if (data.mode === "offset") {
      return {
        x: from.x + Logic.toNumber(data.dx, 0),
        y: from.y + Logic.toNumber(data.dy, 0),
        scale
      };
    }

    let point = null;
    if (data.mode === "point") {
      // Map pixels measured on the scene's own image (its top-left = 0, 0), the
      // same numbers a cutscene mockup uses: the scene's padding is added here.
      const d = canvas.dimensions;
      point = { x: (d?.sceneX ?? 0) + Logic.toNumber(data.x, 0), y: (d?.sceneY ?? 0) + Logic.toNumber(data.y, 0) };
    } else if (data.mode === "source") {
      point = centerOfDocument(canvas.scene?.tiles?.get(sourceId) ?? canvas.scene?.tokens?.get(sourceId));
    } else if (data.mode === "token") {
      const token = findTokenByName(data.name);
      point = token ? { x: token.center.x, y: token.center.y } : null;
    } else if (data.mode === "twoShot") {
      const party = partyToken(data);
      // No name: frame the party alone at this row's zoom and hold it there
      // ("Back to the party" instead hands the camera back to the walk follow).
      const other = String(data.name ?? "").trim() ? findTokenByName(data.name) : null;
      if (party && other) point = twoShotPoint(spanOf(party), spanOf(other));
      else if (other) point = { x: other.center.x, y: other.center.y };
      else if (party && !String(data.name ?? "").trim()) point = { x: party.center.x, y: party.center.y };
    }

    if (!point) {
      console.warn(INSTALL_TAG, "Camera Pan: target not found on this scene; the camera stays.", data);
      return { ...from, scale };
    }

    const shift = visibleShift(scale);
    return { x: point.x + shift.x, y: point.y + shift.y, scale };
  }

  // ------------------------------------------------------------
  // The glide
  // ------------------------------------------------------------
  function stopGlide() {
    if (view?.ticker) {
      try { canvas.app.ticker.remove(view.ticker); } catch (_) {}
      view.ticker = null;
      view.following = false;
    }
  }

  // A player's camera is also fenced in by the camera authority (every pan runs
  // through its clamp). A row that asked to go past the map's edge steps over
  // that fence for its own pans only, one pan at a time; and over Foundry's
  // zoom limit, so the close-up is as close as the row says.
  function applyView(v) {
    const loose = view?.loose === true;
    const fence = loose ? globalThis.FUCompanion?.api?.cameraAuthority : null;
    const open = typeof fence?.suspend === "function" && typeof fence?.resume === "function";
    const zoom = loose ? globalThis.CONFIG?.Canvas : null;
    const maxZoom = zoom?.maxZoom;
    if (open) fence.suspend();
    if (maxZoom < v.scale) zoom.maxZoom = v.scale;
    try { canvas.pan(framed(v)); } catch (_) {
    } finally {
      if (maxZoom < v.scale) zoom.maxZoom = maxZoom;
      if (open) fence.resume();
    }
  }

  // Past the map's edge (true) or held by it again (false). What shows beside
  // the map is black meanwhile, like the bars, not the scene's flat grey.
  function setLoose(on, { sceneGone = false } = {}) {
    if (!view || (view.loose === true) === on) return;
    view.loose = on;
    try {
      const back = canvas.app.renderer.background;
      if (on) {
        view.outside = { back: back.color, primary: canvas.primary._backgroundColor };
        back.color = 0x000000;
        canvas.primary._backgroundColor = [0, 0, 0];
      } else if (view.outside && !sceneGone) {
        // A new scene has set its own colours already.
        back.color = view.outside.back;
        canvas.primary._backgroundColor = view.outside.primary;
      }
    } catch (_) { /* no renderer: only the colour is lost */ }
  }

  // While a framed row has the camera, the view stays on the image.
  function framed(v) {
    if (!view?.framed || !canvas?.dimensions) return { x: v.x, y: v.y, scale: v.scale };
    const shift = visibleShift(v.scale);
    const c = clampToImage({ x: v.x - shift.x, y: v.y - shift.y, scale: v.scale }, visibleSize(), canvas.dimensions);
    return { x: c.x + shift.x, y: c.y + shift.y, scale: v.scale };
  }

  function glideTo(target, durationMs, onDone = null, motion = "smooth") {
    if (!view || !canvas?.ready) return;
    stopGlide();

    view.target = target;
    const from = currentView();
    const startedAt = sceneNow();

    // A hidden tab draws no frames: land on the target at once, so the camera
    // is where it should be when the player comes back.
    if (durationMs <= 0 || document.visibilityState === "hidden") {
      applyView(target);
      onDone?.();
      return;
    }

    view.ticker = () => {
      if (!canvas?.ready || !view) return;
      // Freeze frame: the glide waits where it is and runs on after.
      if (frozen()) return;
      const at = Logic.glideAt(from, target, startedAt, durationMs, sceneNow(), motion);
      applyView(at);

      if (at.done) {
        stopGlide();
        onDone?.();
      }
    };

    canvas.app.ticker.add(view.ticker);
  }

  // Keep following a token until the next Camera Pan (any glide stops it, as
  // does the event's end), or until the token is gone: the camera then stays
  // where it is. The zoom glides in over durationMs, eased in and out.
  function followToken(data, durationMs) {
    if (!view || !canvas?.ready) return;
    stopGlide();

    const token = findTokenByName(data.name);
    if (!token) {
      console.warn(INSTALL_TAG, "Camera Pan: token to follow not found on this scene; the camera stays.", data);
      return;
    }
    const tokenId = token.id;
    const followDy = Logic.toNumber(data.followDy, 0);
    const from = currentView();
    const toScale = zoomOf(data, from.scale);
    const startedAt = sceneNow();

    const live = () => {
      const t = canvas.tokens?.get(tokenId);
      return t && !t.destroyed ? t : null;
    };

    view.ticker = () => {
      if (!canvas?.ready || !view) return;
      const dtMs = Number(canvas.app.ticker?.deltaMS) || 0;
      if (frozen()) return;

      const t = live();
      if (!t) { stopGlide(); return; }

      const scale = durationMs > 0
        ? Logic.glideAt({ x: 0, y: 0, scale: from.scale }, { x: 0, y: 0, scale: toScale }, startedAt, durationMs, sceneNow()).scale
        : toScale;
      const aim = followPoint0({ x: t.x, y: t.y, w: t.w, h: t.h }, followDy);
      const shift = visibleShift(scale);
      const target = { x: aim.x + shift.x, y: aim.y + shift.y };

      // From where the camera really is: the map-edge clamp may have held it.
      const cur = currentView();
      const at = followStep({ x: cur.x, y: cur.y }, target, dtMs);
      applyView({ x: at.x, y: at.y, scale });
      // An offset pan after this one measures from the token's spot.
      view.target = { x: target.x, y: target.y, scale };
    };

    canvas.app.ticker.add(view.ticker);
    view.following = true;
  }

  function takeCamera(sourceId) {
    if (!view) {
      view = { home: currentView(), target: null, ticker: null };
      followRuntime()?.holdCamera?.(HOLD_ID);
    }

    // One undo however many pans the event makes.
    Client.addCleanup(sourceId, "camera", ({ sceneGone } = {}) => giveCameraBack({ sceneGone }));
  }

  function giveCameraBack({ sceneGone = false, durationMs = RETURN_MS } = {}) {
    if (!view) return;

    const finish = () => {
      stopGlide();
      setLoose(false, { sceneGone });
      view = null;
      followRuntime()?.releaseCamera?.(HOLD_ID);
    };

    if (sceneGone || !canvas?.ready) {
      finish();
      return;
    }

    glideTo(homeView(), durationMs, finish);
  }

  // ------------------------------------------------------------
  // On every client
  // ------------------------------------------------------------
  Client.register(KIND_PAN, (data, info) => {
    const away = data.mode !== "party";

    if (!info.presents) {
      // The GM keeps their own camera; the chip says where the players' is.
      Client.setMarker(info.sourceId, "camera", away ? "camera away" : null);
      return;
    }

    if (!canvas?.ready) return;
    const durationMs = Math.max(0, Logic.toNumber(data.durationMs, DEFAULT_SECONDS * 1000));

    if (!away) {
      // A zoom on "Back to the party" is the zoom the walk carries on at (the mockup's
      // closing glide in on the party, CS001): the glide home ends at it and the follow keeps it.
      const walkZoom = zoomOf(data, 0);
      if (walkZoom > 0) followRuntime()?.setWalkZoom?.(walkZoom);
      // The undo stays registered: if the event ends mid-glide it finishes
      // the return, and with the camera already home it does nothing.
      if (view) giveCameraBack({ durationMs });
      return;
    }

    takeCamera(info.sourceId);
    const pastEdge = data.zoomFrame === true && data.pastEdge === true;
    const back = view.loose === true;      // the camera is, or may still be, past the edge
    if (pastEdge) setLoose(true);
    view.framed = data.zoomFrame === true && !pastEdge;
    if (data.mode === "token" && data.follow === true) {
      if (!pastEdge) setLoose(false);
      followToken(data, durationMs);
      return;
    }
    let target = resolveTarget(data, info.sourceId);
    if (back && view.framed) {
      // Coming back from past the edge: glide to the framed spot, and hold the edge again once there
      // (held from the first frame, the picture would jump to the edge).
      target = framed(target);
      view.framed = false;
      glideTo(target, durationMs, () => { if (view) { view.framed = true; setLoose(false); } }, data.motion);
      return;
    }
    glideTo(target, durationMs, back && !pastEdge ? () => setLoose(false) : null, data.motion);
  });

  // ------------------------------------------------------------
  // The action
  // ------------------------------------------------------------
  function seconds(row) {
    return Math.min(MAX_SECONDS, Math.max(0, Logic.toNumber(row?.seconds, DEFAULT_SECONDS)));
  }

  const pickMotion = (value) => (MOTIONS.some(([key]) => key === value) ? value : "smooth");

  EventRegistry.register({
    type: "cameraPan",
    label: "Camera Pan",
    category: "Camera",
    defaultData: {
      type: "cameraPan",
      mode: "offset",
      dx: 0,
      dy: -200,
      name: "",
      x: 0,
      y: 0,
      zoom: 0,
      seconds: DEFAULT_SECONDS,
      motion: "smooth",
      follow: false,
      followDy: 0,
      zoomFrame: false,
      pastEdge: false,
      wait: true
    },
    summary: (row) => {
      const label = TARGETS.find(([value]) => value === row?.mode)?.[1] ?? "";
      if (row?.mode === "token" && row?.follow === true) return `Keep following "${String(row?.name ?? "").trim()}"`;
      if (row?.mode === "point") return `Map point (${Logic.toNumber(row?.x, 0)}, ${Logic.toNumber(row?.y, 0)})${Logic.toNumber(row?.zoom, 0) > 0 ? " at zoom " + row.zoom : ""}`;
      return row?.mode === "twoShot" ? (String(row?.name ?? "").trim() ? `Two-shot: the party and "${String(row.name).trim()}"` : "The party, held at this zoom") : label;
    },
    execute: async (row, context) => {
      const durationMs = seconds(row) * 1000;

      const mode = TARGETS.some(([value]) => value === row?.mode) ? row.mode : "offset";
      const follow = mode === "token" && row?.follow === true;

      Client.run(context?.tileId, KIND_PAN, {
        mode,
        dx: Logic.toNumber(row?.dx, 0),
        dy: Logic.toNumber(row?.dy, 0),
        name: withVariables(row?.name),
        ...(follow ? { follow: true, followDy: Logic.toNumber(row?.followDy, 0) } : {}),
        x: Logic.toNumber(row?.x, 0),
        y: Logic.toNumber(row?.y, 0),
        partyTokenId: context?.tokenId ?? null,
        zoom: Logic.toNumber(row?.zoom, 0),
        ...(row?.zoomFrame === true ? { zoomFrame: true } : {}),
        ...(row?.zoomFrame === true && row?.pastEdge === true ? { pastEdge: true } : {}),
        durationMs,
        motion: pickMotion(row?.motion)
      });

      // Timed here, not by any one screen: a hidden or slow client cannot
      // hold the event up.
      if (row?.wait !== false) await flow()?.wait?.(context?.tileId, durationMs);

      return { ok: true, type: "cameraPan" };
    },
    buildFields: (row, kit) => {
      const mode = TARGETS.some(([value]) => value === row.mode) ? row.mode : "offset";

      const body = kit.fields(
        kit.field(
          "Pan to",
          `<select class="oni-event-row-cam-mode">${kit.options(TARGETS, mode)}</select>`,
          "The camera always returns to the party when the event ends. The GM's camera is not moved."
        ),
        `<div class="oni-event-row-cam-offset">${kit.field(
          "Offset (px)",
          `<div class="oni-event-inline-row">
             <span>X</span>${kit.numberInput("oni-event-row-cam-dx", Logic.toNumber(row.dx, 0), { step: 10 })}
             <span>Y</span>${kit.numberInput("oni-event-row-cam-dy", Logic.toNumber(row.dy, 0), { step: 10 })}
           </div>`,
          "In map pixels. Negative Y is up, negative X is left."
        )}</div>`,
        `<div class="oni-event-row-cam-point">${kit.field(
          "Map point (px)",
          `<div class="oni-event-inline-row">
             <span>X</span>${kit.numberInput("oni-event-row-cam-x", Logic.toNumber(row.x, 0), { step: 10 })}
             <span>Y</span>${kit.numberInput("oni-event-row-cam-y", Logic.toNumber(row.y, 0), { step: 10 })}
           </div>`,
          "Measured on the map image itself: 0, 0 is its top-left corner (the scene's padding doesn't count). The camera centres here."
        )}</div>`,
        `<div class="oni-event-row-cam-token">${kit.field(
          "Token name",
          `<input type="text" class="oni-event-row-cam-name" value="${kit.escapeHTML(row.name ?? "")}" placeholder="Name of a token on this scene" />`,
          "{var:Name} uses a stored name."
        )}</div>`,
        `<div class="oni-event-row-cam-follow-wrap">${kit.field(
          "Keep following",
          `<label><input type="checkbox" class="oni-event-row-cam-follow" ${row.follow === true ? "checked" : ""} /> the camera rides with the token until the next Camera Pan</label>`,
          "It also stops when the event ends or the token is gone. Duration is the zoom's glide in."
        )}</div>`,
        `<div class="oni-event-row-cam-follow-dy">${kit.field(
          "Aim lower by (px)",
          kit.numberInput("oni-event-row-cam-followdy", Logic.toNumber(row.followDy, 0), { step: 10 }),
          "From the token's centre, in map pixels. Negative aims higher."
        )}</div>`,
        kit.field(
          "Zoom",
          kit.numberInput("oni-event-row-cam-zoom", Logic.toNumber(row.zoom, 0) > 0 ? row.zoom : "", { min: 0.1, max: 3, step: 0.05, placeholder: "keep" }),
          "Leave empty to keep the current zoom. 1 = actual size. Back to the party: the walk carries on at this zoom."
        ),
        kit.field(
          "Zoom for a 1920 x 1080 frame",
          `<label><input type="checkbox" class="oni-event-row-cam-frame" ${row.zoomFrame === true ? "checked" : ""} /> each player's window shows the same framing (a cutscene mockup's zoom)</label>`,
          "The zoom is scaled to each player's window, and the view stays on the map image like the mockup's camera."
        ),
        `<div class="oni-event-row-cam-edge-wrap">${kit.field(
          "Past the map's edge",
          `<label><input type="checkbox" class="oni-event-row-cam-edge" ${row.pastEdge === true ? "checked" : ""} /> the view may pass the map's edge</label>`,
          "For something in a corner that should stand in the middle of the screen: what is past the edge shows the scene's background."
        )}</div>`,
        kit.field(
          "Duration (s)",
          kit.numberInput("oni-event-row-cam-seconds", seconds(row), { min: 0, max: MAX_SECONDS, step: 0.1 })
        ),
        kit.field(
          "Motion",
          `<select class="oni-event-row-cam-motion">${kit.options(MOTIONS, pickMotion(row.motion))}</select>`,
          "Pull-back suits a fast zoom out: it starts gently, holds a steady rate and settles softly."
        ),
        kit.waitField(row, true)
      );

      const modeEl = body.querySelector(".oni-event-row-cam-mode");
      const followEl = body.querySelector(".oni-event-row-cam-follow");
      const frameEl = body.querySelector(".oni-event-row-cam-frame");
      const sync = () => {
        body.querySelector(".oni-event-row-cam-offset").hidden = modeEl.value !== "offset";
        body.querySelector(".oni-event-row-cam-point").hidden = modeEl.value !== "point";
        body.querySelector(".oni-event-row-cam-token").hidden = !(modeEl.value === "token" || modeEl.value === "twoShot");
        body.querySelector(".oni-event-row-cam-follow-wrap").hidden = modeEl.value !== "token";
        body.querySelector(".oni-event-row-cam-follow-dy").hidden = !(modeEl.value === "token" && followEl?.checked);
        body.querySelector(".oni-event-row-cam-edge-wrap").hidden = !frameEl?.checked;
      };
      modeEl.addEventListener("change", sync);
      followEl?.addEventListener("change", sync);
      frameEl?.addEventListener("change", sync);
      sync();

      return body;
    },
    collectFields: (rowEl, kit) => ({
      mode: kit.readText(rowEl, ".oni-event-row-cam-mode", "offset"),
      dx: kit.readNumber(rowEl, ".oni-event-row-cam-dx", 0),
      dy: kit.readNumber(rowEl, ".oni-event-row-cam-dy", 0),
      name: kit.readText(rowEl, ".oni-event-row-cam-name", "").trim(),
      x: kit.readNumber(rowEl, ".oni-event-row-cam-x", 0),
      y: kit.readNumber(rowEl, ".oni-event-row-cam-y", 0),
      zoom: kit.readNumber(rowEl, ".oni-event-row-cam-zoom", 0),
      seconds: Math.min(MAX_SECONDS, Math.max(0, kit.readNumber(rowEl, ".oni-event-row-cam-seconds", DEFAULT_SECONDS))),
      motion: pickMotion(kit.readText(rowEl, ".oni-event-row-cam-motion", "smooth")),
      follow: !!kit.own(rowEl, ".oni-event-row-cam-follow")?.checked,
      followDy: kit.readNumber(rowEl, ".oni-event-row-cam-followdy", 0),
      zoomFrame: !!kit.own(rowEl, ".oni-event-row-cam-frame")?.checked,
      pastEdge: !!kit.own(rowEl, ".oni-event-row-cam-edge")?.checked,
      wait: kit.readWait(rowEl, true)
    })
  });

  // The scene is going away: drop the camera at once. A hold left behind
  // would freeze the follow camera on the next map.
  Hooks.on("canvasTearDown", () => giveCameraBack({ sceneGone: true }));

  /**
   * Keep this client's camera on a moving point for ms (an effect's sprite, e.g. a
   * Jump To Levitate rising out of view). Only on screens that present the event
   * (the GM keeps their own camera, as with Camera Pan). The camera is taken like a
   * pan, so the event's end hands it back. getPoint() returns {x, y} or null to stop.
   */
  function followPoint(sourceId, getPoint, ms, { ease = 0.2 } = {}) {
    try {
      if (!Client.presents?.() || !canvas?.ready) return false;
      takeCamera(sourceId);
      stopGlide();
      const endAt = performance.now() + Math.max(0, Number(ms) || 0);
      view.ticker = () => {
        if (!canvas?.ready || !view) return;
        let p = null;
        try { p = getPoint(); } catch (_) { p = null; }
        if (!p || performance.now() > endAt) { stopGlide(); return; }
        const at = currentView();
        const shift = visibleShift(at.scale);
        const tx = p.x + shift.x, ty = p.y + shift.y;
        applyView({ x: at.x + (tx - at.x) * ease, y: at.y + (ty - at.y) * ease, scale: at.scale });
      };
      canvas.app.ticker.add(view.ticker);
      return true;
    } catch (e) {
      console.warn(INSTALL_TAG, "Camera follow failed.", e);
      return false;
    }
  }

  window.oni.EventSystem.RowsCamera = {
    installed: true,
    followPoint,
    // For checks from the console: is an event holding this client's camera?
    isHolding: () => !!view,
    // Is this client's camera riding with a token (Keep following)?
    isFollowing: () => !!view?.ticker && view.following === true,
    twoShotPoint,
    followPoint0,
    followShare,
    followStep,
    withVariables,
    frameShare,
    clampToImage
  };

  console.debug(INSTALL_TAG, "Installed.");
})();
