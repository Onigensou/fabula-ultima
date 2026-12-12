/**
 * depth-index.js
 * Fabula Ultima Companion - Exploration Depth Index (pseudo-3D sprite scaling)
 * Foundry VTT v12
 *
 * Purpose:
 * - PS1-JRPG "pre-rendered background" depth on an Exploration scene: a token
 *   drawn near the top of the map (far from the camera) is rendered smaller,
 *   and grows back to its true size as it walks toward the bottom (near the
 *   camera). Optionally also y-sorts tokens so a nearer one draws in front.
 *
 * Scope:
 * - Scales only when the scene's sceneMode is "exploration" AND depthEnabled
 *   is set. Any other exploration scene is still y-sorted by the feet (no
 *   scaling), since characters are solid only at their feet and the party
 *   can stand behind an NPC. Every other mode is untouched.
 * - Exception: a battle scene whose backdrop has a 3D stage preset
 *   (battle-director/battle-stage-3d.js) supplies its own curve, from the
 *   painted camera's horizon, and is scaled + sorted the same way.
 *
 * WHY THIS IS PURELY VISUAL (read before changing anything here):
 * - We NEVER write to the token document. An earlier attempt (the world macro
 *   "[DEMO] Pseudo Depth of Field") wrote texture.scaleX/scaleY through
 *   token.document.update(). That persists the depth factor, costs a socket
 *   round-trip per step, and is re-stamped as the token's TRUE scale by
 *   movementControl-api.js (which preserves texture.scaleX/Y when it swaps the
 *   controller sprite) and by the "[DEVTOOL] Token Scale Mirror" macro. Depth
 *   must stay in the PIXI layer or it corrupts real token data.
 *
 * WHY refreshToken IS THE RIGHT HOOK (verified against the v12 client):
 * - Token#animate -> #animateFrame merges the INTERPOLATED position into
 *   this.document each frame, then sets renderFlags {refreshPosition: true}.
 *   PlaceableObject#applyRenderFlags calls Hooks.callAll("refreshToken") right
 *   after _applyRenderFlags. So refreshToken fires once per animation frame and
 *   token.document.y holds the live animated y. Reading doc.y in an
 *   updateToken hook instead would snap the scale at frame 1 of the walk.
 *
 * WHY WE CALL mesh.resize() INSTEAD OF TOUCHING mesh.scale:
 * - Token.RENDER_FLAGS: refreshPosition does NOT propagate to refreshMesh. So
 *   mesh.scale is NOT recomputed on a movement frame, and a multiply-in-place
 *   (mesh.scale.y *= f) would compound every frame - the same runaway that
 *   idle-animation-logic.js documents for its bounce ticker.
 *   Re-running Foundry's own _refreshMesh math with the factor folded into
 *   scaleX/scaleY is idempotent: it is always derived from the document, never
 *   from the current mesh state. resize() also maintains mesh._width/_height,
 *   which a raw scale.set() silently desynchronises.
 *
 * Storage (scene flags, under flags.<module>.oniFabula.general):
 *   depthEnabled    boolean  master switch
 *   depthFarY       number   scene y of the "horizon" line (smallest)
 *   depthNearY      number   scene y of the "near" line (full size)
 *   depthFarScale   number   multiplier at the horizon
 *   depthNearScale  number   multiplier at the near line
 *   depthCurve      number   ramp power (>1 = shrink faster toward the top)
 *   depthSort       boolean  also y-sort tokens (nearer draws in front)
 *   depthHorizonY   number   optional: scene y where the painting's floor lines
 *                            meet. Set, the size follows the painted camera
 *                            instead of the far/near ramp (see factorForY)
 *   depthStrength   number   perspective softening, 0..1 (1 = true perspective)
 *   depthSpeed      number   how far the walk speed follows the depth factor,
 *                            0..1 (0 = same screen speed everywhere)
 *
 * Per-token opt-out:
 *   flags.<module>.depthExempt = true
 *
 * Globals:
 *   globalThis.__ONI_DEPTH_INDEX__
 *
 * API:
 *   FUCompanion.api.DepthIndex
 */

(() => {
  const GLOBAL_KEY = "__ONI_DEPTH_INDEX__";
  if (globalThis[GLOBAL_KEY]?.installed) return;

  const MODULE_ID = "fabula-ultima-companion";

  // Scene flag paths — these MUST match dungeon-configuration-ui.js.
  const FABULA_ROOT_KEY = "oniFabula";
  const GENERAL_KEY     = "general";
  const SCENE_MODE_KEY  = "sceneMode";

  const DEPTH_ENABLED_KEY    = "depthEnabled";
  const DEPTH_FAR_Y_KEY      = "depthFarY";
  const DEPTH_NEAR_Y_KEY     = "depthNearY";
  const DEPTH_FAR_SCALE_KEY  = "depthFarScale";
  const DEPTH_NEAR_SCALE_KEY = "depthNearScale";
  const DEPTH_CURVE_KEY      = "depthCurve";
  const DEPTH_SORT_KEY       = "depthSort";
  const DEPTH_HORIZON_Y_KEY  = "depthHorizonY";
  const DEPTH_STRENGTH_KEY   = "depthStrength";
  const DEPTH_SPEED_KEY      = "depthSpeed";

  const TOKEN_EXEMPT_FLAG = "depthExempt";

  // Defaults used when a flag is unset or unusable.
  const DEFAULT_FAR_SCALE  = 0.55;
  const DEFAULT_NEAR_SCALE = 1.00;
  const DEFAULT_CURVE      = 1.60;
  const DEFAULT_SORT       = true;
  const DEFAULT_STRENGTH   = 0.60;
  // A character drawn at half size crossing the screen at full speed reads as
  // skating (measured on Valley Entrance: 3.3 body lengths a second at the
  // bottom of the path, 5.1 at the top). Fully proportional feels sluggish up
  // the path, so the speed follows most of the way, not all of it.
  const DEFAULT_SPEED      = 0.70;

  // Hard clamps. A corrupt flag should degrade to "slightly wrong", never to an
  // invisible or screen-filling sprite.
  const HARD_MIN_FACTOR = 0.10;
  const HARD_MAX_FACTOR = 4.00;

  const DEBUG_KEY = "ONI_DEPTH_INDEX_DEBUG";
  if (globalThis[DEBUG_KEY] === undefined) globalThis[DEBUG_KEY] = false;
  const TAG = "[ONI][DepthIndex]";
  const dbg  = (...a) => { if (globalThis[DEBUG_KEY]) console.log(TAG, ...a); };
  const warn = (...a) => console.warn(TAG, ...a);

  // --------------------------------------------------------------------------
  // Small helpers
  // --------------------------------------------------------------------------
  function safeGet(obj, path, fallback = undefined) {
    try {
      const out = foundry.utils.getProperty(obj, path);
      return out === undefined ? fallback : out;
    } catch {
      return fallback;
    }
  }

  function num(value, fallback) {
    // An unset flag reads null (and a blank form field ""), and Number() of
    // either is 0, which would pass as a real value: a blank Falloff Curve
    // became 0.05 instead of the default.
    if (value === null || value === undefined || value === "") return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function bool(value, fallback = false) {
    if (value === true || value === false) return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return fallback;
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // --------------------------------------------------------------------------
  // Scene config cache
  //
  // refreshToken is a hot path (every token, every animation frame). Resolving
  // flags per call would mean a getProperty walk per token per frame, so the
  // resolved config is cached per scene id and invalidated on canvasReady /
  // updateScene. When depth is off the handler costs one property read and a
  // return.
  // --------------------------------------------------------------------------
  const state = {
    installed: false,
    sceneId: null,
    config: null   // null = depth off for the active scene
  };

  function readSceneConfig(scene) {
    if (!scene) return null;

    // A battle backdrop with a 3D stage preset sizes battlers by its painted
    // camera instead of an exploration band (battle-director/battle-stage-3d.js).
    try {
      const stage3d = globalThis.__ONI_BATTLE_STAGE_3D__?.tokenDepthConfig?.(scene) ?? null;
      if (stage3d) return stage3d;
    } catch (e) {
      warn("battle-stage-3d config failed; using the scene's own depth settings.", e);
    }

    const fab = scene.getFlag?.(MODULE_ID, FABULA_ROOT_KEY) ?? null;
    if (!fab) return null;

    const mode = safeGet(fab, `${GENERAL_KEY}.${SCENE_MODE_KEY}`, null);
    // A camp: every member walks, so they are drawn by their feet too. A camp
    // with depthEnabled (Sealed Cavern Camp, 12-12) also scales them, exactly
    // as a walk map does.
    if (mode === "camp" && !bool(safeGet(fab, `${GENERAL_KEY}.${DEPTH_ENABLED_KEY}`, false), false)) return { sortOnly: true, sort: true };
    if (mode !== "exploration" && mode !== "camp") return null;

    // Without depth scaling, an exploration map still draws tokens by their
    // feet (nearer in front). Characters are solid only at their feet, so the
    // party can stand right behind an NPC; Foundry's own order would then draw
    // whichever token was placed last on top, behind or not.
    if (!bool(safeGet(fab, `${GENERAL_KEY}.${DEPTH_ENABLED_KEY}`, false), false)) return { sortOnly: true, sort: true };

    // Default band = the whole scene rectangle: far at the top edge, near at
    // the bottom edge. sceneRect excludes the padding, which is what we want —
    // the padding is off-image and nothing walks there.
    const rect = canvas?.dimensions?.sceneRect ?? null;
    const defFarY  = rect ? rect.y : 0;
    const defNearY = rect ? rect.y + rect.height : 1000;

    const farY  = num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_FAR_Y_KEY}`,  null), defFarY);
    const nearY = num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_NEAR_Y_KEY}`, null), defNearY);

    // A zero-height band would divide by zero. Treat it as misconfigured.
    if (!Number.isFinite(farY) || !Number.isFinite(nearY) || farY === nearY) {
      warn("Depth band is degenerate (farY === nearY); depth disabled for this scene.", { farY, nearY });
      return null;
    }

    const farScale  = clamp(num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_FAR_SCALE_KEY}`,  null), DEFAULT_FAR_SCALE),  HARD_MIN_FACTOR, HARD_MAX_FACTOR);
    const nearScale = clamp(num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_NEAR_SCALE_KEY}`, null), DEFAULT_NEAR_SCALE), HARD_MIN_FACTOR, HARD_MAX_FACTOR);
    const curve     = clamp(num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_CURVE_KEY}`,      null), DEFAULT_CURVE), 0.05, 8);
    const sort      = bool(safeGet(fab, `${GENERAL_KEY}.${DEPTH_SORT_KEY}`, DEFAULT_SORT), DEFAULT_SORT);
    const speed     = clamp(num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_SPEED_KEY}`, null), DEFAULT_SPEED), 0, 1);

    // A vanishing line only means something above the near line.
    const horizonRaw = safeGet(fab, `${GENERAL_KEY}.${DEPTH_HORIZON_Y_KEY}`, null);
    const horizonY = (horizonRaw === null || horizonRaw === "") ? null : num(horizonRaw, null);
    const horizon = (horizonY !== null && horizonY < nearY) ? horizonY : null;
    const strength = clamp(num(safeGet(fab, `${GENERAL_KEY}.${DEPTH_STRENGTH_KEY}`, null), DEFAULT_STRENGTH), 0, 1);

    return { farY, nearY, farScale, nearScale, curve, sort, speed, horizonY: horizon, strength };
  }

  function invalidateConfig(reason = "unknown") {
    state.sceneId = null;
    state.config = null;
    dbg("Config invalidated", { reason });
  }

  function getConfig() {
    const scene = canvas?.scene ?? null;
    if (!scene) return null;
    if (state.sceneId === scene.id) return state.config;

    state.sceneId = scene.id;
    state.config = readSceneConfig(scene);
    dbg("Config resolved for scene", { sceneId: scene.id, sceneName: scene.name, config: state.config });
    return state.config;
  }

  // --------------------------------------------------------------------------
  // The depth ramp
  // --------------------------------------------------------------------------
  /**
   * Depth multiplier for a scene y coordinate.
   * t = 0 at the far (horizon) line, 1 at the near line, clamped outside the
   * band so tokens above the horizon or below the near line hold the endpoint
   * scale instead of inverting.
   */
  function factorForY(y, cfg) {
    if (cfg.factorAt) return clamp(num(cfg.factorAt(y), 1), HARD_MIN_FACTOR, HARD_MAX_FACTOR);

    // Painted camera: a pinhole draws something standing on the floor at a
    // size proportional to how far its feet are below the horizon, so the
    // size at the near line times (y - horizon) / (nearY - horizon), softened
    // by `strength`. The same model as the battle stage's tokenScaleAt
    // (battle-director/battle-stage-3d-rules.js). Far Scale is the floor, so a
    // token walking up into the vanishing point never shrinks to a speck.
    if (cfg.horizonY !== null && cfg.horizonY !== undefined) {
      const den = cfg.nearY - cfg.horizonY;
      const ratio = Math.max(y - cfg.horizonY, den * 0.05) / den;
      const f = cfg.nearScale * Math.pow(ratio, cfg.strength);
      return clamp(Math.max(f, cfg.farScale), HARD_MIN_FACTOR, HARD_MAX_FACTOR);
    }

    const span = cfg.nearY - cfg.farY;
    const t = clamp((y - cfg.farY) / span, 0, 1);
    const eased = Math.pow(t, cfg.curve);
    const f = cfg.farScale + (cfg.nearScale - cfg.farScale) * eased;
    return clamp(f, HARD_MIN_FACTOR, HARD_MAX_FACTOR);
  }

  // --------------------------------------------------------------------------
  // Bounce coordination (idle-animation-logic.js)
  //
  // The bounce ticker writes token.mesh.scale.y from a cached baseScaleY, and
  // its refreshBounceToken() re-captures that base whenever the live scale.y
  // differs from the value the ticker last wrote. Our resize() is exactly such
  // a difference, so without this the bounce base would absorb the depth factor
  // and compound frame over frame.
  //
  // Handing the bounce entry the freshly depth-scaled values keeps it
  // oscillating around the correct base (its phase is time-derived, not
  // accumulated from scale) and keeps its re-capture heuristic quiet.
  // --------------------------------------------------------------------------
  const IDLE_ANIM_API_KEY = "__ONI_IDLE_ANIM_API__";

  function getBounceEntry(tokenId) {
    try {
      const api = globalThis[IDLE_ANIM_API_KEY];
      if (api?.getBounceEntry) return api.getBounceEntry(tokenId) ?? null;
      // Fallback for an idle-animation build predating the coordination seam.
      return globalThis.__ONI_IDLE_BOUNCE__?.active?.get?.(tokenId) ?? null;
    } catch {
      return null;
    }
  }

  function syncBounceBase(token) {
    const mesh = token.mesh;
    try {
      const api = globalThis[IDLE_ANIM_API_KEY];
      if (api?.setBounceBaseScale) {
        api.setBounceBaseScale(token.id, mesh.scale.x, mesh.scale.y);
        return;
      }
      const b = globalThis.__ONI_IDLE_BOUNCE__?.active?.get?.(token.id);
      if (!b) return;
      b.baseScaleY = mesh.scale.y;
      b.lastAppliedY = mesh.scale.y;
      if (b.original) {
        b.original.scaleX = mesh.scale.x;
        b.original.scaleY = mesh.scale.y;
      }
    } catch (e) {
      warn("syncBounceBase failed", { tokenId: token?.id, error: e?.message ?? e });
    }
  }

  // --------------------------------------------------------------------------
  // Apply
  // --------------------------------------------------------------------------
  /**
   * Re-run Token#_refreshMesh's own maths with the depth factor folded into the
   * texture scale, then plant the sprite's feet and set the depth sort key.
   *
   * Idempotent by construction: every input is read from the document or from
   * canvas dimensions, never from the mesh's current transform.
   */
  // The ground shadow (sprite-shadow) is placed from the mesh, and its own refreshToken hook runs BEFORE ours (it is
  // registered at import, ours at ready): on a refresh that reset the mesh (refreshPosition) it read the mesh at the
  // token centre, before the plant below, and on one that did not (refreshState: hover, target, a show's hand-back)
  // it read the planted mesh. The shadow then sat in two places, the planted offset apart (59 px on a giant standing
  // far back). Place it again once the mesh is final.
  function syncShadow(token) {
    try { globalThis.FUCompanion?.api?.spriteShadow?.sync?.(token); } catch (_) { /* no shadow module */ }
  }

  function applyDepthToToken(token, cfg) {
    const mesh = token?.mesh;
    if (!mesh || !token.document) return false;

    if (token.document.getFlag?.(MODULE_ID, TOKEN_EXEMPT_FLAG) === true) return false;

    const doc = token.document;

    // Sort only (depth scaling off): the same key as below, from the feet.
    if (cfg.sortOnly) {
      const height = token.h || (doc.height * canvas.grid.size);
      const key = Math.round(doc.y + height);
      if (mesh.sort !== key) mesh.sort = key;
      syncShadow(token);
      return true;
    }
    const { anchorX, anchorY, fit, scaleX, scaleY } = doc.texture ?? {};

    const size = token.getSize?.() ?? {
      width:  doc.width  * canvas.grid.size,
      height: doc.height * canvas.grid.size
    };

    // Depth is sampled at the token's FEET — the bottom edge of its footprint —
    // not its centre. The feet are where the token actually stands on the
    // ground plane, so a large token and a small one standing on the same spot
    // get the same depth, and a line picked on the artwork means "where a token
    // standing here is this big".
    //
    // document.x/y is the LIVE INTERPOLATED position during an animated move
    // (Token#animate merges each frame into the document), so this ramps
    // smoothly across the walk rather than snapping on the first frame.
    const footY = doc.y + size.height;
    const f = factorForY(footY, cfg);

    let sx = num(scaleX, 1) * f;
    let sy = num(scaleY, 1) * f;

    // Mirror _refreshMesh's dynamic-ring adjustment so a ringed token keeps its
    // subject fitted inside the ring.
    if (token.hasDynamicRing && CONFIG.Token.ring.isGridFitMode) {
      sx *= token.ring.subjectScaleAdjustment;
      sy *= token.ring.subjectScaleAdjustment;
    }

    // Keep the mirror the mesh already shows. resize() lays the document's own
    // sign (texture.scaleX < 0 = flipped), but on a walk map sprite-facing.js
    // owns the facing, absolute on screen; re-laying the document's sign on
    // every movement frame drew a walker facing the wrong way for the first
    // frames of a walk (measured 3 of 34 on-screen frames, 0 with depth off).
    // Where Foundry has just re-fitted the mesh, the sign it holds IS the
    // document's, so a flipped NPC keeps its flip.
    const keepSign = Math.sign(mesh.scale.x) || 1;
    mesh.resize(size.width, size.height, { fit: fit ?? "fill", scaleX: sx, scaleY: sy });
    if (Math.sign(mesh.scale.x) !== keepSign) mesh.scale.x = -mesh.scale.x;

    // Keep the feet planted. Scaling about the mesh anchor lifts the sprite off
    // the path as it shrinks; shifting it back down by the height just lost
    // puts the bottom edge where it was.
    //
    // The displayed height is read back off the mesh rather than computed as
    // size.height * scaleY: resize() derives its own ratio from the texture,
    // and the two only agree for fit "fill". SpriteMesh#height is
    // |scale.y| * texture.orig.height, i.e. the real drawn height under every
    // fit mode. f is clamped well above zero, so the divide is safe.
    const scaledHeight = Math.abs(mesh.height);
    const baseHeight = scaledHeight / f;

    // The anchor is read live rather than from the document because the bounce
    // system forces anchor.y = 1.0 on the tokens it animates.
    const bounce = getBounceEntry(token.id);
    const effAnchorY = bounce ? 1.0 : num(anchorY, 0.5);
    if (bounce) mesh.anchor.set(num(anchorX, 0.5), 1.0);

    // _refreshPosition has already reset mesh.position to the token's centre
    // this frame, so this offset is applied to a clean base every time. Read
    // the 2D centre explicitly: under the battle 3D camera token.center reports
    // where the body is DRAWN, and the camera displaces the mesh itself.
    const base = token.getCenterPoint();
    mesh.position.set(base.x, base.y + (1 - effAnchorY) * baseHeight * (1 - f));

    if (bounce) syncBounceBase(token);

    // A battle pose whose art is a different size re-fits itself on top of the
    // new base scale (battle-director/battler-pose.js); resize() just wiped it.
    try { globalThis.__ONI_BATTLER_POSE__?.afterBaseResize?.(token); }
    catch (e) { warn("battler-pose afterBaseResize failed", { tokenId: token?.id, error: e?.message ?? e }); }

    // Depth ordering: within the TOKENS sort layer, PrimaryCanvasGroup breaks
    // elevation ties on mesh.sort, so a larger foot y draws in front. The
    // setter flags the parent sortDirty by itself.
    if (cfg.sort) {
      const key = Math.round(footY);
      if (mesh.sort !== key) mesh.sort = key;
    }

    syncShadow(token);
    return true;
  }

  /** Restore one token to Foundry's own mesh layout. */
  function clearDepthOnToken(token) {
    try {
      token?.renderFlags?.set?.({ refreshMesh: true, refreshPosition: true, refreshState: true });
    } catch (e) {
      warn("Failed to clear depth on token", { tokenId: token?.id, error: e?.message ?? e });
    }
  }

  /** Re-apply (or clear) depth across every token on the active scene. */
  function refreshAllTokens(reason = "manual") {
    const tokens = canvas?.tokens?.placeables ?? [];
    const cfg = getConfig();
    dbg("Refreshing all tokens", { reason, count: tokens.length, enabled: !!cfg });

    for (const token of tokens) {
      if (cfg) {
        try { applyDepthToToken(token, cfg); }
        catch (e) { warn("applyDepthToToken failed", { tokenId: token?.id, error: e?.message ?? e }); }
      } else {
        clearDepthOnToken(token);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Hooks
  // --------------------------------------------------------------------------
  function installHooks() {
    // The hot path. `flags` tells us which of Foundry's refresh steps ran; we
    // only need to re-assert after one that moved, resized, re-meshed or
    // re-stated the token (refreshState rewrites mesh.sort from document.sort).
    Hooks.on("refreshToken", (token, flags) => {
      const cfg = getConfig();
      if (!cfg) return;

      if (flags && !(flags.refreshPosition || flags.refreshMesh || flags.refreshSize || flags.refreshState || flags.refreshShape)) {
        return;
      }

      try { applyDepthToToken(token, cfg); }
      catch (e) { warn("refreshToken handler failed", { tokenId: token?.id, error: e?.message ?? e }); }
    });

    // drawToken fires before the first refresh on spawn; applying here avoids a
    // single full-size frame as the token pops in.
    Hooks.on("drawToken", (token) => {
      const cfg = getConfig();
      if (!cfg) return;
      try { applyDepthToToken(token, cfg); }
      catch (e) { warn("drawToken handler failed", { tokenId: token?.id, error: e?.message ?? e }); }
    });

    Hooks.on("canvasReady", () => {
      invalidateConfig("canvasReady");
      getConfig();
    });

    Hooks.on("canvasTearDown", () => invalidateConfig("canvasTearDown"));

    // Saving Scene Config changes the band live, with no reload.
    Hooks.on("updateScene", (scene) => {
      if (!canvas?.scene || scene.id !== canvas.scene.id) return;
      invalidateConfig("updateScene");
      refreshAllTokens("updateScene");
    });

    dbg("Hooks installed: refreshToken, drawToken, canvasReady, canvasTearDown, updateScene");
  }

  // --------------------------------------------------------------------------
  // API
  // --------------------------------------------------------------------------
  const api = {
    installed: true,
    MODULE_ID,

    // flag keys, so the config UI and any tooling stay in step with this file
    KEYS: {
      FABULA_ROOT_KEY,
      GENERAL_KEY,
      DEPTH_ENABLED_KEY,
      DEPTH_FAR_Y_KEY,
      DEPTH_NEAR_Y_KEY,
      DEPTH_FAR_SCALE_KEY,
      DEPTH_NEAR_SCALE_KEY,
      DEPTH_CURVE_KEY,
      DEPTH_SORT_KEY,
      DEPTH_HORIZON_Y_KEY,
      DEPTH_STRENGTH_KEY,
      DEPTH_SPEED_KEY,
      TOKEN_EXEMPT_FLAG
    },
    DEFAULTS: {
      farScale: DEFAULT_FAR_SCALE,
      nearScale: DEFAULT_NEAR_SCALE,
      curve: DEFAULT_CURVE,
      sort: DEFAULT_SORT,
      strength: DEFAULT_STRENGTH,
      speed: DEFAULT_SPEED
    },

    readSceneConfig,
    getConfig,
    invalidateConfig,
    factorForY,
    applyDepthToToken,
    refreshAllTokens,

    /** Re-apply depth to one token after something re-fitted its mesh directly. */
    reapply(token) {
      const cfg = getConfig();
      if (!cfg || cfg.sortOnly || !token) return false;
      return applyDepthToToken(token, cfg);
    },

    /**
     * Walk speed multiplier for one straight leg of a token, its centre going
     * from `from` to `to`: the depth factor at the feet (averaged over the
     * leg's two ends), raised to the scene's depthSpeed. 1 off a depth map.
     * movementControl-cameraRuntime.js scales each leg's speed by it, and the
     * walk art's playback rate with it, so the feet keep pace.
     */
    walkSpeedFactor(token, from, to) {
      const cfg = getConfig();
      if (!cfg || cfg.sortOnly || cfg.factorAt || !token || !from || !to) return 1;
      if (!(cfg.speed > 0)) return 1;
      if (token.document?.getFlag?.(MODULE_ID, TOKEN_EXEMPT_FLAG) === true) return 1;
      const half = (token.h || (token.document?.height ?? 1) * canvas.grid.size) / 2;
      const f = (factorForY(from.y + half, cfg) + factorForY(to.y + half, cfg)) / 2;
      return Math.pow(f, cfg.speed);
    },

    /**
     * Depth factor for feet at map y on this scene (1 off a depth map). Jump To
     * (event-rows-jump.js) grows or shrinks its sprite copy by the ratio of the
     * two ends of a hop, so it lands at the size the token is drawn at there.
     */
    factorAtY(y) {
      const cfg = getConfig();
      if (!cfg || cfg.sortOnly) return 1;
      return factorForY(Number(y) || 0, cfg);
    },

    /** Depth factor a token would be drawn at right now (debug aid). */
    factorForToken(token) {
      const cfg = getConfig();
      if (!cfg || !token) return null;
      if (cfg.sortOnly) return 1;
      const size = token.getSize?.() ?? { width: 0, height: 0 };
      return factorForY((token.document?.y ?? 0) + size.height, cfg);
    }
  };

  globalThis[GLOBAL_KEY] = api;

  Hooks.once("ready", () => {
    try {
      globalThis.FUCompanion ??= {};
      globalThis.FUCompanion.api ??= {};
      globalThis.FUCompanion.api.DepthIndex = api;
    } catch (err) {
      warn("Failed to attach API to FUCompanion.api", err);
    }

    installHooks();
    state.installed = true;
    invalidateConfig("ready");

    dbg("depth-index.js ready", { userId: game.user?.id ?? null, isGM: !!game.user?.isGM });
  });
})();
