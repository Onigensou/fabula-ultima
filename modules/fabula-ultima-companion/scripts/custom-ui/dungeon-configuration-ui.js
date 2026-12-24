// ============================================================================
// FabulaUltimaCompanion — Fabula Configuration UI (Scene Config Tab) [Module]
// ----------------------------------------------------------------------------
// File: scripts/custom-ui/dungeon-configuration-ui.js
//
// What it does:
// - Adds a "Fabula Configuration" tab into Scene Configuration (Foundry v12)
// - Inside that tab, adds 3 SUB-TABS:
//     1) General                (NEW: general map settings)
//     2) Dungeon Configuration  (your existing UI, unchanged)
//     3) Scene Network          (dynamic Name/ID table)
//
// Stores data into Scene flags under THIS MODULE scope:
// - Dungeon data (unchanged):
//     flags.fabula-ultima-companion.oniDungeon.*
//
// - Scene Network (new):
//     flags.fabula-ultima-companion.oniFabula.sceneNetwork
//   Stored as a JSON string for reliability with Foundry form serialization.
//   (Your future scripts can parse it into an array.)
//
// Backward compatibility (Dungeon):
// - Prefill reads from (in order):
//   1) flags.fabula-ultima-companion.oniDungeon (new)
//   2) flags.world.oniDungeon (from your macro v2/v3)
//   3) flags.oniDungeon (legacy v1)
// - When GM presses "Save Changes", values are saved into module scope.
//
// Notes:
// - "Scene Network" table rows are NOT saved until you press "Save Changes",
//   same as everything else in Scene Config.
// ============================================================================

(() => {
  const MODULE_ID = "fabula-ultima-companion";

  // Existing dungeon storage (UNCHANGED)
  const DUNGEON_ROOT_KEY  = "oniDungeon"; // flags.<MODULE_ID>.oniDungeon

  // New Fabula root for extra config (Scene Network)
  const FABULA_ROOT_KEY   = "oniFabula";  // flags.<MODULE_ID>.oniFabula
  const SCENE_NET_KEY     = "sceneNetwork"; // stored inside oniFabula as JSON string

  // General settings stored inside oniFabula.general
  const GENERAL_KEY        = "general";
  const CAMERA_FOLLOW_KEY  = "cameraFollowToken"; // legacy — kept for backward-compat read
  const SCENE_MODE_KEY     = "sceneMode";          // new: "none" | "exploration" | "dungeon"
  const SCAN_RADIUS_KEY    = "scanRadius";          // world-unit clamp radius for scan mode
  // Dungeon zoom overrides (tile steps) — read by battle-director/dungeon-zoom.js SCENE_KEYS
  const ZOOM_TILES_KEY     = "dungeonZoomTiles";
  const SCAN_TILES_KEY     = "dungeonScanTiles";
  const SCAN_PAN_TILES_KEY = "dungeonScanPanTiles";
  const FT_ENABLED_KEY     = "fastTravelEnabled";   // boolean: allow fast travel in dungeon mode
  const SCX_LIBRARY_TAGS_KEY = "skillCheckLibraryTags"; // "castle, ruins": Event Library presets this map offers (dp-skill-check.js)
  const IS_OVERWORLD_KEY   = "isOverworld";         // boolean: scene is an overworld map
  const IS_TOWN_KEY        = "isTown";              // boolean: scene is a town map
  const IS_DUNGEON_KEY     = "isDungeon";           // boolean: scene is a dungeon map
  const NO_TRAVEL_KEY      = "noTravelDestination"; // boolean: never listed in the Travel dialog
  const SCENE_VISITED_KEY       = "sceneVisited";         // boolean: set true when scene activated once
  const SPAWN_POINT_KEY         = "spawnPoint";           // { x, y } — manual spawn for scene travel
  const NAV_NAME_KEY            = "navigationName";       // string: display name in Travel dialog
  const DISABLE_TRANSITION_KEY  = "disableTransition";    // boolean: skip screen-fade when entering this scene
  // Area Name Panel — the plaque that slides in from the top-left when this
  // scene is ACTIVATED. Blank name = no panel, whatever the checkboxes say.
  // These keys MUST match scripts/area-panel/area-panel-core.js — keep the
  // two in step.
  const AREA_NAME_KEY           = "areaName";             // string: label on the panel
  const AREA_PANEL_ENABLED_KEY  = "areaPanelEnabled";     // boolean: per-scene gate (UNSET => on)
  const AREA_PANEL_ALWAYS_KEY   = "areaPanelAlwaysShow";  // boolean: bypass repeat suppression
  // Conflict Event — the additional rule layered onto conflicts fought on this
  // scene. Only meaningful when sceneMode === "conflict"; one event per scene,
  // default "none". Choices come from the runtime registry via
  // FUCompanion.api.conflictEvents (this file is a classic IIFE and cannot
  // import). Mirrors FLAG_KEY in scripts/conflict-event/conflict-event-binding.js
  // — keep the two in step.
  const CONFLICT_EVENT_KEY      = "conflictEvent";         // string: registered conflict-event id
  // Depth Index — pseudo-3D sprite scaling for Exploration scenes. A token near
  // the top of a pre-rendered background is far from the camera and is drawn
  // smaller; it grows back to full size toward the bottom. Only meaningful when
  // sceneMode === "exploration". These keys MUST match
  // scripts/map-system/depth-index.js — keep the two in step.
  const DEPTH_ENABLED_KEY    = "depthEnabled";     // boolean: master switch
  const DEPTH_FAR_Y_KEY      = "depthFarY";        // number: scene y of the horizon line
  const DEPTH_NEAR_Y_KEY     = "depthNearY";       // number: scene y of the near line
  const DEPTH_FAR_SCALE_KEY  = "depthFarScale";    // number: sprite multiplier at the horizon
  const DEPTH_NEAR_SCALE_KEY = "depthNearScale";   // number: sprite multiplier at the near line
  const DEPTH_CURVE_KEY      = "depthCurve";       // number: ramp power (>1 shrinks faster near the top)
  const DEPTH_SORT_KEY       = "depthSort";        // boolean: y-sort tokens (nearer draws in front)
  const DEPTH_HORIZON_Y_KEY  = "depthHorizonY";    // number: scene y where the floor lines meet (perspective mode)
  const DEPTH_STRENGTH_KEY   = "depthStrength";    // number: perspective softening, 0..1
  const DEPTH_SPEED_KEY      = "depthSpeed";       // number: walk speed follows depth, 0..1
  // Keys for scripts/map-system/exploration-parallax.js — keep the two in step.
  const PARALLAX_ENABLED_KEY = "parallaxEnabled";  // boolean: shift the painting with the camera
  const PARALLAX_FAR_KEY     = "parallaxFar";      // number: how much slower far scenery scrolls
  const PARALLAX_NEAR_KEY    = "parallaxNear";     // number: how much faster near rocks scroll
  const PARALLAX_DOF_KEY     = "parallaxDof";      // number: blur toward the far plane, 0..1
  const PARALLAX_MIST_KEY    = "parallaxMist";     // boolean: open sky is churning mist (needs <bg>.mist.webp)
  const MIST_CHURN_KEY       = "mistChurn";        // number: how far the mist flows, map px
  const MIST_SPEED_KEY       = "mistSpeed";        // number: flow cycles per second
  // Key for scripts/map-system/map-surface-fx.js (+ map-ambience.js) — keep in step.
  const SURFACE_FX_KEY       = "surfaceFxEnabled"; // boolean: Ambient FX (gas/water surface FX); false also stops map ambience
  const OCCLUDERS_ENABLED_KEY = "occludersEnabled"; // boolean: foreground occluders (foreground-occluder.js)
  const OCCLUDER_SILHOUETTE_KEY = "occluderSilhouette"; // boolean: party silhouette behind objects
  // Invoker wellsprings present on this scene. Per-element boolean under general
  // (`wellspring_<elem>`). The five RAW ones: UNSET/true → available, false →
  // absent. Moon (dark) / Sun (light) are heroic-only: UNSET/false → absent.
  // Seeded onto the hidden Field actor (scripts/field-system) as "<X> Wellspring"
  // AEs whenever this scene is active; WELLSPRING_<ELEM>_AVAILABLE reads the
  // Field. Keep in step with field-core.WELLSPRINGS.
  const WELLSPRING_CHIPS = [
    { el: "air",   label: "Air",       color: "#5fd3c6", icon: "fa-wind",      defaultOn: true },
    { el: "earth", label: "Earth",     color: "#c19a6b", icon: "fa-mountain",  defaultOn: true },
    { el: "fire",  label: "Fire",      color: "#e8603c", icon: "fa-fire",      defaultOn: true },
    { el: "bolt",  label: "Lightning", color: "#e8c93c", icon: "fa-bolt",      defaultOn: true },
    { el: "ice",   label: "Water",     color: "#6fb7e8", icon: "fa-snowflake", defaultOn: true },
    { el: "dark",  label: "Moon",      color: "#8f7bd8", icon: "fa-moon",      defaultOn: false },
    { el: "light", label: "Sun",       color: "#f2d16b", icon: "fa-sun",       defaultOn: false },
  ];
  const WELLSPRING_ELEMS = WELLSPRING_CHIPS.map((c) => c.el);
  // Field effects the scene seeds onto the Field actor — a comma/newline list
  // of AE template names (the "Field Effects" library, or any status-library
  // AE). Mirrors SCENE_FIELD_EFFECTS_KEY in scripts/field-system/field-core.js.
  const FIELD_EFFECTS_KEY = "fieldEffects";

  // Main (parent) tab in Scene Config
  const FABULA_TAB_ID     = "oni-fabula-config";

  // Subtabs inside the Fabula Configuration tab
  const SUBTAB_GENERAL_ID = "subtab-general";
  const SUBTAB_DUNGEON_ID = "subtab-dungeon";
  const SUBTAB_NETWORK_ID = "subtab-network";

  const STYLE_ID = "oni-fabula-config-style";
  const MARKER_ATTR = "data-oni-fabula-config";
  const SAVE_MOVED_ATTR = "data-oni-save-moved";

  const DEBUG = false;
  const log  = (...a) => DEBUG && console.log("[FabulaConfigUI]", ...a);
  const warn = (...a) => DEBUG && console.warn("[FabulaConfigUI]", ...a);

  // -----------------------------
  // CSS
  // -----------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      a.item[${MARKER_ATTR}] i { margin-right: 6px; }

      .oni-fabula-wrap { padding: 10px 8px; }
      .oni-fabula-wrap h3 { margin: 10px 0 6px; }
      .oni-fabula-wrap h3:first-child { margin-top: 0; }

      .oni-fabula-subtle {
        opacity: .85;
        font-size: 12px;
        margin: 6px 0 10px;
      }

      /* ---------------------------
         Subtabs (inside our tab)
         --------------------------- */
      .oni-fabula-subtabs {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        border-bottom: 1px solid var(--color-border-light-primary, #9993);
        padding-bottom: 6px;
        margin-bottom: 10px;
      }

      .oni-fabula-subtab {
        cursor: pointer;
        padding: 6px 10px;
        border-radius: 6px;
        border: 1px solid var(--color-border-light-primary, #9993);
        user-select: none;
        opacity: .9;
      }

      .oni-fabula-subtab.active {
        opacity: 1;
        font-weight: 600;
        border-color: var(--color-border-highlight, #d9d7cb);
        box-shadow: 0 0 0 1px var(--color-border-highlight, #d9d7cb) inset;
      }

      .oni-fabula-subpanel { display: none; }
      .oni-fabula-subpanel.active { display: block; }

      /* Inputs full width inside our tab */
      .oni-fabula-wrap .form-group .form-fields input[type="text"] { width: 100%; }

      .oni-fabula-actions {
        display:flex;
        gap:8px;
        flex-wrap:wrap;
        margin-top: 10px;
      }

      .oni-save-footer {
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid var(--color-border-light-primary, #9993);
      }

      /* ---------------------------
         Scene Network table
         --------------------------- */
      .oni-net-header-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        margin: 8px 0 6px;
      }

      .oni-net-table {
        width: 100%;
        border: 1px solid var(--color-border-light-primary, #9993);
        border-radius: 8px;
        overflow: hidden;
      }

      .oni-net-row {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 8px;
        padding: 8px;
        border-top: 1px solid var(--color-border-light-primary, #9993);
        align-items: center;
        background: rgba(0,0,0,0.02);
      }

      .oni-net-row:first-child { border-top: 0; }

      .oni-net-row input[type="text"] {
        width: 100%;
      }

      .oni-net-row .oni-net-remove {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        border-radius: 6px;
        border: 1px solid var(--color-border-light-primary, #9993);
        cursor: pointer;
      }

      .oni-net-row .oni-net-remove:hover {
        filter: brightness(1.05);
      }

      .oni-net-add {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      /* Invoker wellspring toggle chips */
      .oni-wellspring-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        width: 100%;
        justify-content: flex-start;
      }
      /* Deselected = readable colored OUTLINE on a dark fill (full contrast, no
         whole-chip opacity). Selected = SOLID element-color fill + dark text + glow. */
      .oni-wellspring-chip {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 6px 14px 6px 11px;
        border-radius: 999px;
        cursor: pointer;
        font-weight: 600;
        font-size: 12px;
        letter-spacing: .02em;
        line-height: 1;
        color: var(--ec, #ccc);
        border: 1.5px solid var(--ec, #ccc);
        background: rgba(0,0,0,0.35);
        transition: background .12s ease, color .12s ease, box-shadow .12s ease;
        user-select: none;
      }
      .oni-wellspring-chip input { display: none; }
      .oni-wellspring-chip i { font-size: 12px; width: 13px; text-align: center; opacity: .9; }
      .oni-wellspring-chip:hover { filter: brightness(1.12); }
      .oni-wellspring-chip:has(input:checked) {
        color: #14110c;
        background: var(--ec, #ccc);
        border-color: var(--ec, #ccc);
        box-shadow: 0 0 9px -1px var(--ec, #ccc);
      }
      .oni-wellspring-chip:has(input:checked) i { opacity: 1; }
    `;
    document.head.appendChild(style);
  }

  // -----------------------------
  // Utility
  // -----------------------------
  function getRoot(html, app) {
    if (html instanceof HTMLElement) return html;
    if (html?.[0] instanceof HTMLElement) return html[0];
    if (app?.element?.[0] instanceof HTMLElement) return app.element[0];
    if (app?.element instanceof HTMLElement) return app.element;
    return null;
  }

  function bindTabs(app, root) {
    try {
      const tabs = app?._tabs;
      if (!tabs) return { ok: false, reason: "no app._tabs" };
      if (Array.isArray(tabs)) tabs.forEach(t => t?.bind?.(root));
      else Object.values(tabs).forEach(t => t?.bind?.(root));
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e?.message ?? String(e) };
    }
  }

  function safeGet(obj, path, fallback = "") {
    try {
      const parts = path.split(".");
      let cur = obj;
      for (const p of parts) cur = cur?.[p];
      return (cur === undefined || cur === null) ? fallback : cur;
    } catch {
      return fallback;
    }
  }

  // Escape a string for interpolation into innerHTML. Used by the Conflict
  // Event dropdown, whose labels come from the runtime registry.
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function normalizeBoolean(raw, fallback = false) {
    if (raw === true || raw === false) return raw;
    if (raw === 1 || raw === 0) return !!raw;
    if (typeof raw === "string") {
      const s = raw.trim().toLowerCase();
      if (s === "true" || s === "1" || s === "yes" || s === "y" || s === "on") return true;
      if (s === "false" || s === "0" || s === "no" || s === "n" || s === "off") return false;
    }
    return fallback;
  }

  // -----------------------------
  // Dungeon (existing) data read
  // -----------------------------
  function readDungeonData(scene) {
    const mod = scene?.flags?.[MODULE_ID]?.[DUNGEON_ROOT_KEY];
    if (mod && Object.keys(mod).length) return mod;

    const world = scene?.flags?.world?.[DUNGEON_ROOT_KEY];
    if (world && Object.keys(world).length) return world;

    const legacy = scene?.flags?.[DUNGEON_ROOT_KEY];
    if (legacy && Object.keys(legacy).length) return legacy;

    return {};
  }

    function fillDungeonFromFlags(scene, dungeonPanel) {
    const data = readDungeonData(scene);

    // Battle
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.encounterTable"]`).value = safeGet(data, "encounterTable", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.enemiesTable"]`).value   = safeGet(data, "enemiesTable", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.battleMap"]`).value      = safeGet(data, "battleMap", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.battleBGM"]`).value      = safeGet(data, "battleBGM", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.bossBGM"]`).value        = safeGet(data, "bossBGM", "");

    // Blank is meaningful here: DP.RandomBattle reads an unset value as the
    // default bias of 1, so don't substitute a number the GM never chose.
    const noveltyInput = dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.encounterNoveltyBias"]`);
    if (noveltyInput) noveltyInput.value = safeGet(data, "encounterNoveltyBias", "");

    // Event
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.event.skillCheckEvent"]`).value = safeGet(data, "event.skillCheckEvent", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.event.clockEvent"]`).value      = safeGet(data, "event.clockEvent", "");

    // Loot
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.weapon"]`).value     = safeGet(data, "loot.weapon", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.armor"]`).value      = safeGet(data, "loot.armor", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.accessory"]`).value  = safeGet(data, "loot.accessory", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.consumable"]`).value = safeGet(data, "loot.consumable", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.item"]`).value       = safeGet(data, "loot.item", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.zenit"]`).value      = safeGet(data, "loot.zenit", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.treasure"]`).value   = safeGet(data, "loot.treasure", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.material"]`).value    = safeGet(data, "loot.material", "");
    dungeonPanel.querySelector(`input[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.fish"]`).value        = safeGet(data, "loot.fish", "");

    // Threat level prefill
    const threatSelect = dungeonPanel.querySelector(`select[name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.threatLevel"]`);
    if (threatSelect) threatSelect.value = safeGet(data, "threatLevel", "medium");
  }

  // -----------------------------
  // Fabula data (Scene Network)
  // -----------------------------
  function readFabulaData(scene) {
    const mod = scene?.flags?.[MODULE_ID]?.[FABULA_ROOT_KEY];
    if (mod && Object.keys(mod).length) return mod;
    return {};
  }

  function normalizeSceneNetwork(raw) {
    // Accept: array, json string, object keyed by numbers
    if (!raw) return [];

    if (Array.isArray(raw)) {
      return raw
        .map(r => ({ name: String(r?.name ?? ""), id: String(r?.id ?? "") }))
        .filter(r => (r.name || r.id));
    }

    if (typeof raw === "string") {
      const s = raw.trim();
      if (!s) return [];
      try {
        const parsed = JSON.parse(s);
        return normalizeSceneNetwork(parsed);
      } catch {
        // If it isn't valid JSON, treat it as empty
        return [];
      }
    }

    if (typeof raw === "object") {
      // If stored as {0:{name,id},1:{...}}
      const entries = Object.entries(raw)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([, v]) => ({ name: String(v?.name ?? ""), id: String(v?.id ?? "") }))
        .filter(r => (r.name || r.id));
      return entries;
    }

    return [];
  }

  function toSceneNetworkJSON(rows) {
    const clean = (rows || [])
      .map(r => ({ name: String(r?.name ?? "").trim(), id: String(r?.id ?? "").trim() }))
      .filter(r => (r.name || r.id));
    return JSON.stringify(clean);
  }

  // -----------------------------
  // Move "Save Changes" (submit) to bottom of the window
  // -----------------------------
  function moveSaveToBottom(root) {
    try {
      const form = root.querySelector("form");
      if (!form) return { ok: false, reason: "no form" };

      if (form.querySelector(`[${SAVE_MOVED_ATTR}="1"]`)) return { ok: true, reason: "already moved" };

      const submitBtn = root.querySelector(`button[type="submit"]`);
      if (!submitBtn) return { ok: false, reason: "no submit button found" };

      let wrapper =
        submitBtn.closest(".form-group") ||
        submitBtn.closest(".form-fields") ||
        submitBtn.closest("header") ||
        submitBtn.closest("section") ||
        submitBtn.closest("div") ||
        submitBtn;

      wrapper.setAttribute(SAVE_MOVED_ATTR, "1");
      wrapper.classList?.add?.("oni-save-footer");
      form.appendChild(wrapper);

      return { ok: true, reason: "moved" };
    } catch (e) {
      return { ok: false, reason: e?.message ?? String(e) };
    }
  }

  // -----------------------------
  // Subtab controller
  // -----------------------------
  function setActiveSubtab(tabPanel, subtabId) {
    const btns = tabPanel.querySelectorAll(".oni-fabula-subtab");
    const panels = tabPanel.querySelectorAll(".oni-fabula-subpanel");

    btns.forEach(b => {
      const isActive = b.dataset.subtab === subtabId;
      b.classList.toggle("active", isActive);
    });

    panels.forEach(p => {
      const isActive = p.dataset.subtab === subtabId;
      p.classList.toggle("active", isActive);
    });
  }

  // -----------------------------
  // Scene Network table rendering
  // -----------------------------
  function renderSceneNetwork(networkPanel, rows) {
    const table = networkPanel.querySelector(".oni-net-table");
    if (!table) return;

    table.innerHTML = "";

    const safeRows = (rows && Array.isArray(rows)) ? rows : [];
    const finalRows = safeRows.length ? safeRows : [{ name: "", id: "" }];

    finalRows.forEach((row, idx) => {
      const r = document.createElement("div");
      r.className = "oni-net-row";
      r.dataset.index = String(idx);

      r.innerHTML = `
        <input type="text" class="oni-net-name" placeholder="Name" value="${String(row?.name ?? "").replaceAll('"', "&quot;")}" />
        <input type="text" class="oni-net-id" placeholder="ID" value="${String(row?.id ?? "").replaceAll('"', "&quot;")}" />
        <button type="button" class="oni-net-remove" title="Remove row">
          <i class="fas fa-trash"></i>
        </button>
      `;

      table.appendChild(r);
    });
  }

  function collectSceneNetworkRows(networkPanel) {
    const rows = [];
    const rowEls = networkPanel.querySelectorAll(".oni-net-row");
    rowEls.forEach(el => {
      const name = el.querySelector(".oni-net-name")?.value ?? "";
      const id   = el.querySelector(".oni-net-id")?.value ?? "";
      rows.push({ name, id });
    });
    return rows;
  }

  function syncSceneNetworkHidden(networkPanel) {
    const hidden = networkPanel.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${SCENE_NET_KEY}"]`);
    if (!hidden) return;

    const rows = collectSceneNetworkRows(networkPanel);
    hidden.value = toSceneNetworkJSON(rows);
  }

  // -----------------------------
  // Spawnpoint helpers
  // -----------------------------
  function clientToWorld(clientX, clientY) {
    if (!canvas?.stage) return { x: clientX, y: clientY };
    const canvasEl = canvas.app?.view ?? document.querySelector("#board canvas");
    if (!canvasEl) return { x: clientX, y: clientY };
    const rect   = canvasEl.getBoundingClientRect();
    const pivot  = canvas.stage.pivot;
    const scale  = canvas.stage.scale.x || 1;
    return {
      x: pivot.x + (clientX - rect.left  - rect.width  / 2) / scale,
      y: pivot.y + (clientY - rect.top   - rect.height / 2) / scale,
    };
  }

  function updateSpawnpointStatus(generalPanel, scene) {
    const statusEl = generalPanel?.querySelector?.(".oni-spawnpoint-status");
    if (!statusEl) return;
    const sp = scene?.flags?.[MODULE_ID]?.[FABULA_ROOT_KEY]?.[GENERAL_KEY]?.[SPAWN_POINT_KEY];
    if (sp && typeof sp.x === "number" && typeof sp.y === "number") {
      statusEl.textContent = `✓ Manual spawn set at (${Math.round(sp.x)}, ${Math.round(sp.y)})`;
      statusEl.style.color = "#5aaa5a";
    } else {
      statusEl.textContent = "Using auto-generated spawn (scene center)";
      statusEl.style.color = "";
    }
  }

  // -----------------------------
  // Inject UI
  // -----------------------------
  function inject(app, html) {
    const root = getRoot(html, app);
    if (!root) return { ok: false, reason: "no root" };

    // Dedupe per-window
    if (root.querySelector(`a.item[${MARKER_ATTR}]`) || root.querySelector(`.tab[${MARKER_ATTR}]`)) {
      const saveRes = moveSaveToBottom(root);
      return { ok: true, reason: "already injected", saveRes };
    }

    const nav =
      root.querySelector(`nav.sheet-tabs.tabs[data-group="main"]`) ||
      root.querySelector(`nav.sheet-tabs.tabs`) ||
      root.querySelector(`nav.sheet-tabs`);
    if (!nav) return { ok: false, reason: "no nav" };

    const existingTab =
      root.querySelector(`.tab[data-group="main"][data-tab]`) ||
      root.querySelector(`.tab[data-tab]`);

    let tabParent = existingTab?.parentElement ?? null;
    if (!tabParent) tabParent = root.querySelector(`section.sheet-body`) || root.querySelector(`.sheet-body`) || root.querySelector(`form`);
    if (!tabParent) return { ok: false, reason: "no tab parent" };

    ensureStyle();

    const groupName = nav.dataset.group || "main";

    // Add MAIN tab button: "Fabula Configuration"
    const tabBtn = document.createElement("a");
    tabBtn.className = "item";
    tabBtn.dataset.tab = FABULA_TAB_ID;
    tabBtn.setAttribute(MARKER_ATTR, "1");
    tabBtn.innerHTML = `<i class="fas fa-cogs"></i> Fabula Configuration`;
    nav.appendChild(tabBtn);

    // Create MAIN tab panel
    const tabPanel = document.createElement("div");
    tabPanel.className = "tab";
    tabPanel.dataset.tab = FABULA_TAB_ID;
    tabPanel.dataset.group = groupName;
    tabPanel.setAttribute(MARKER_ATTR, "1");

    tabPanel.innerHTML = `
      <div class="oni-fabula-wrap">

        <div class="oni-fabula-subtle">
          Saved into <b>Scene Flags</b>:
          <code>flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}</code> (Dungeon) and
          <code>flags.${MODULE_ID}.${FABULA_ROOT_KEY}</code> (Fabula extras)
          <br>
          <span style="opacity:.8">
            Dungeon reads legacy too: <code>flags.world.${DUNGEON_ROOT_KEY}</code> / <code>flags.${DUNGEON_ROOT_KEY}</code>
            (saving will migrate into module flags)
          </span>
        </div>

        <!-- SUBTABS -->
        <div class="oni-fabula-subtabs">
          <div class="oni-fabula-subtab active" data-subtab="${SUBTAB_GENERAL_ID}">
            <i class="fas fa-sliders-h"></i> General
          </div>
          <div class="oni-fabula-subtab" data-subtab="${SUBTAB_DUNGEON_ID}">
            <i class="fas fa-dungeon"></i> Dungeon Configuration
          </div>
          <div class="oni-fabula-subtab" data-subtab="${SUBTAB_NETWORK_ID}">
            <i class="fas fa-project-diagram"></i> Scene Network
          </div>
        </div>

        <!-- SUBTAB: GENERAL (NEW) -->
        <div class="oni-fabula-subpanel active" data-subtab="${SUBTAB_GENERAL_ID}">
          <h3>General</h3>

          <div class="form-group">
            <label>Scene Mode</label>
            <div class="form-fields">
              <select name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCENE_MODE_KEY}">
                <option value="none">None (Normal Foundry movement)</option>
                <option value="exploration">Exploration (Camera Follow Token)</option>
                <option value="dungeon">Dungeon (Tile-Based Movement)</option>
                <option value="camp">Camp (Camp Activity System)</option>
                <option value="title">Title (Video Game Title Screen)</option>
                <option value="theatre">Theatre (Visual-Novel Roleplaying)</option>
                <option value="gacha">Gacha (Wondrous Gachapon)</option>
                <option value="stealth">Stealth (Infiltration Turns)</option>
                <option value="minigame">Multiplayer (Minigame)</option>
                <option value="conflict">Conflict (WIP)</option>
              </select>
            </div>
            <p class="notes">
              <b>None</b> — standard Foundry V12 token movement.<br>
              <b>Exploration</b> — camera locks and follows the party token; right-click to walk.<br>
              <b>Dungeon</b> — tile-based movement: click highlighted tiles to move the party token along the laid-out path.<br>
              <b>Title</b> — full-screen title screen shown to all players at session start; provides Press Any Key → New Game / Load Game / Options / Quit.<br>
              <b>Theatre</b> — visual-novel style scene for roleplaying: background only, no pathing. Presentation is not yet implemented; the mode currently hosts the Ritual button.<br>
              <b>Gacha</b> — the Wondrous Gachapon. Opens the banner overlay for everyone on the scene; party members can wish, buy coupons and run the Gift Exchange.<br>
              <b>Multiplayer</b> — a minigame scene: the party token stays put and nobody walks the map; a "Start Minigame" event row opens the game for everyone, each player running their own character.
            </p>
          </div>

          ${globalThis.FU?.GameProfile?.feature?.("minimap") ? `
          <div class="form-group oni-minimap-group">
            <label>Minimap</label>
            <div class="form-fields">
              <select name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.minimap">
                <option value="auto">Auto (on for Exploration / Dungeon / Stealth, map known)</option>
                <option value="known">On: the whole map is known (towns)</option>
                <option value="explore">On: revealed as the party walks (dungeons, saved)</option>
                <option value="off">Off</option>
              </select>
            </div>
            <p class="notes">The corner minimap and the M area map, built from this scene's painting, walls and door/exit event tiles. A tile can override its icon or label with the flag <code>fabula-ultima-companion.minimap</code>.</p>
          </div>` : ""}
          <div class="form-group oni-conflict-event-group">
            <label>Conflict Event</label>
            <div class="form-fields">
              <select name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${CONFLICT_EVENT_KEY}">
                <option value="none">None</option>
              </select>
            </div>
            <p class="notes oni-conflict-event-desc">
              An additional rule layered on top of the normal battle for conflicts fought on this
              scene — a dungeon hazard, an arena gimmick. Battle Director still runs the fight;
              the event only automates one extra rule inside it.
              <br>
              One event per conflict scene. A dungeon with several arenas picks an event for each
              one separately.
            </p>
          </div>

          <div class="form-group">
            <label>Scan Mode Radius</label>
            <div class="form-fields">
              <input type="number" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCAN_RADIUS_KEY}"
                     placeholder="600" min="100" max="10000" step="50" />
            </div>
            <p class="notes">
              How far (in world units) the player can pan the camera from the party token while Scan Mode is active.
              Only applies to <b>Dungeon</b> scene mode. Leave blank to use <b>Scan Pan Tiles</b> below instead
              (recommended); a number here overrides it.
            </p>
          </div>

          <div class="form-group">
            <label>Dungeon Zoom (tiles)</label>
            <div class="form-fields">
              <input type="number" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${ZOOM_TILES_KEY}"
                     placeholder="1.5" min="1" max="12" step="0.5" />
            </div>
            <p class="notes">
              Dungeon mode: how many tile steps the players see above and below the party. The zoom is fixed
              at this (the mouse wheel does nothing outside Scan Mode). One step = the typical distance between
              linked tiles on this map. Never closer than 2.5×; a small map is also capped so no more than
              about a third of it shows. Blank = 1.5.
            </p>
          </div>

          <div class="form-group">
            <label>Scan Zoom-out (tiles)</label>
            <div class="form-fields">
              <input type="number" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCAN_TILES_KEY}"
                     placeholder="6" min="1" max="24" step="0.5" />
            </div>
            <p class="notes">
              In Scan Mode the mouse wheel can zoom out until this many tile steps show, but never far enough
              to see more than about 60% of the map. Blank = 6.
            </p>
          </div>

          <div class="form-group">
            <label>Scan Pan Tiles</label>
            <div class="form-fields">
              <input type="number" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCAN_PAN_TILES_KEY}"
                     placeholder="5" min="1" max="30" step="0.5" />
            </div>
            <p class="notes">How far, in tile steps, Scan Mode lets the camera move from the party. Blank = 5.</p>
          </div>

          <div class="form-group">
            <label>Fast Travel Enabled</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${FT_ENABLED_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">Allow the Main Controller to use Fast Travel and Scene Travel. Applies in Dungeon and Exploration modes.</p>
          </div>

          <div class="form-group">
            <label>Event Library tags</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCX_LIBRARY_TAGS_KEY}" data-dtype="String" placeholder="e.g. castle" />
            </div>
            <p class="notes">Dungeon maps: which shared Skill Check presets (Event Library) this map's Skill Check tiles can draw from, on top of its theatre's own. Blank = none.</p>
          </div>

          <div class="form-group">
            <label>Disable Transition</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DISABLE_TRANSITION_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">Skip the screen-fade animation when entering this scene. Useful for scenes that load instantly or where the effect is unwanted.</p>
          </div>

          <div class="oni-depth-group">
            <h3 style="margin:12px 0 6px;"><i class="fas fa-mountain-sun"></i> Depth Index</h3>
            <p class="notes" style="margin:0 0 8px;">
              Pseudo-3D depth over a pre-rendered background, PS1-JRPG style. A token walking
              toward the <b>top</b> of the map is far from the camera and is drawn smaller; it
              grows back to its true size as it comes down toward the <b>bottom</b>.
              Purely visual — the token's real scale is never modified.
            </p>

            <div class="form-group">
              <label>Enable Depth</label>
              <div class="form-fields">
                <input type="checkbox" class="oni-depth-enabled"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_ENABLED_KEY}" data-dtype="Boolean" />
              </div>
              <p class="notes">Scale token sprites by how far up the map they stand.</p>
            </div>

            <div class="oni-depth-fields">
              <div class="form-group" style="align-items:flex-start;">
                <label>Far Line</label>
                <div class="form-fields" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <input type="number" class="oni-depth-far-y" step="1"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_FAR_Y_KEY}"
                         placeholder="scene top" style="flex:0 0 120px;" />
                  <button type="button" class="oni-pick-depth-y" data-depth-target="far" style="flex:0 0 auto;white-space:nowrap;">
                    <i class="fas fa-crosshairs"></i> Pick on map
                  </button>
                </div>
                <p class="notes">
                  Scene Y where sprites are at their <b>smallest</b> — the far end of the path.
                  Leave blank for the top edge of the scene.
                </p>
              </div>

              <div class="form-group" style="align-items:flex-start;">
                <label>Near Line</label>
                <div class="form-fields" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <input type="number" class="oni-depth-near-y" step="1"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_NEAR_Y_KEY}"
                         placeholder="scene bottom" style="flex:0 0 120px;" />
                  <button type="button" class="oni-pick-depth-y" data-depth-target="near" style="flex:0 0 auto;white-space:nowrap;">
                    <i class="fas fa-crosshairs"></i> Pick on map
                  </button>
                </div>
                <p class="notes">
                  Scene Y where sprites are at their <b>full</b> size — closest to the camera.
                  Leave blank for the bottom edge of the scene.
                </p>
              </div>

              <div class="form-group">
                <label>Far / Near Scale</label>
                <div class="form-fields" style="display:flex;align-items:center;gap:8px;">
                  <input type="number" class="oni-depth-far-scale" step="0.05" min="0.1" max="4"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_FAR_SCALE_KEY}"
                         placeholder="0.55" style="flex:1 1 0;" />
                  <input type="number" class="oni-depth-near-scale" step="0.05" min="0.1" max="4"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_NEAR_SCALE_KEY}"
                         placeholder="1.00" style="flex:1 1 0;" />
                </div>
                <p class="notes">
                  Sprite multiplier at the far line and at the near line.
                  Defaults <b>0.55</b> / <b>1.00</b> — smallest is a bit over half size, nearest is the token's true size.
                  Above 1.00 near the bottom makes the closest spots feel close to the camera.
                </p>
              </div>

              <div class="form-group" style="align-items:flex-start;">
                <label>Vanishing Line</label>
                <div class="form-fields" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <input type="number" class="oni-depth-horizon-y" step="1"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_HORIZON_Y_KEY}"
                         placeholder="off" style="flex:0 0 120px;" />
                  <button type="button" class="oni-pick-depth-y" data-depth-target="horizon" style="flex:0 0 auto;white-space:nowrap;">
                    <i class="fas fa-crosshairs"></i> Pick on map
                  </button>
                </div>
                <p class="notes">
                  Optional. Scene Y where the painting's path edges would meet if extended. Set, sprites
                  shrink the way the painted camera sees them (size follows the distance below this line,
                  as in battle backdrops); Far Line and Falloff Curve are then unused and Far Scale is the
                  smallest a sprite gets. Blank keeps the far / near ramp.
                </p>
              </div>

              <div class="form-group">
                <label>Perspective Strength</label>
                <div class="form-fields">
                  <input type="number" class="oni-depth-strength" step="0.05" min="0" max="1"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_STRENGTH_KEY}"
                         placeholder="0.6" />
                </div>
                <p class="notes">
                  With a vanishing line: <b>1</b> is true perspective (sprites shrink as fast as the painting),
                  lower softens it so far sprites stay readable. Default <b>0.6</b>.
                </p>
              </div>

              <div class="form-group">
                <label>Walk Speed Depth</label>
                <div class="form-fields">
                  <input type="number" class="oni-depth-speed" step="0.05" min="0" max="1"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_SPEED_KEY}"
                         placeholder="0.7" />
                </div>
                <p class="notes">
                  How much a smaller (farther) sprite also walks slower, so it does not skate.
                  <b>0</b> = the same screen speed everywhere, <b>1</b> = slower in full proportion to its size.
                  Default <b>0.7</b>.
                </p>
              </div>

              <div class="form-group">
                <label>Falloff Curve</label>
                <div class="form-fields">
                  <input type="number" class="oni-depth-curve" step="0.1" min="0.1" max="8"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_CURVE_KEY}"
                         placeholder="1.6" />
                </div>
                <p class="notes">
                  How the scale ramps between the two lines. <b>1.0</b> is linear;
                  higher values keep the sprite small for longer and then grow it quickly near the
                  bottom, which reads better on a path that recedes sharply. Default <b>1.6</b>.
                </p>
              </div>

              <div class="form-group">
                <label>Depth Sorting</label>
                <div class="form-fields">
                  <input type="checkbox" class="oni-depth-sort"
                         name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DEPTH_SORT_KEY}" data-dtype="Boolean" />
                </div>
                <p class="notes">
                  Draw tokens that stand lower on the map in front of ones standing higher, so
                  they overlap the way depth would demand. On by default.
                </p>
              </div>

              <p class="notes oni-depth-preview-note" style="font-style:italic;margin:0;"></p>
            </div>

            <div class="form-group">
              <label>Walk Parallax</label>
              <div class="form-fields">
                <input type="checkbox" class="oni-parallax-enabled"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${PARALLAX_ENABLED_KEY}" data-dtype="Boolean" />
              </div>
              <p class="notes">
                The painting shifts with the camera: far scenery scrolls slower, near rocks faster,
                the walkable ground never moves. Needs a weight map for this background in
                <code>assets/walk-depth/</code> (see its README). Off on maps with foreground occluders.
                Each player can turn it off in Config → Graphic.
              </p>
            </div>

            <div class="form-group">
              <label>Parallax Far / Near / Blur</label>
              <div class="form-fields" style="display:flex;align-items:center;gap:8px;">
                <input type="number" class="oni-parallax-far" step="0.02" min="0" max="0.6"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${PARALLAX_FAR_KEY}"
                       placeholder="0.30" style="flex:1 1 0;" />
                <input type="number" class="oni-parallax-near" step="0.02" min="0" max="0.6"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${PARALLAX_NEAR_KEY}"
                       placeholder="0.18" style="flex:1 1 0;" />
                <input type="number" class="oni-parallax-dof" step="0.05" min="0" max="1"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${PARALLAX_DOF_KEY}"
                       placeholder="0.35" style="flex:1 1 0;" />
              </div>
              <p class="notes">
                How much slower far scenery scrolls, how much faster near rocks scroll (share of the
                camera's speed), and how much the far plane blurs. Defaults <b>0.30</b> / <b>0.18</b> / <b>0.35</b>.
              </p>
            </div>

            <div class="form-group">
              <label>Churning Mist</label>
              <div class="form-fields" style="display:flex;align-items:center;gap:8px;">
                <input type="checkbox" class="oni-parallax-mist"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${PARALLAX_MIST_KEY}" data-dtype="Boolean" />
                <input type="number" class="oni-mist-churn" step="1" min="0" max="120"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${MIST_CHURN_KEY}"
                       placeholder="46" style="flex:1 1 0;" />
                <input type="number" class="oni-mist-speed" step="0.01" min="0" max="1"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${MIST_SPEED_KEY}"
                       placeholder="0.14" style="flex:1 1 0;" />
              </div>
              <p class="notes">
                With Walk Parallax on: the open sky drifts and churns behind the islands. Needs the weight map's
                mist channel and a clean plate <code>&lt;background&gt;.mist.webp</code> beside it. Strength (map px)
                and speed (cycles per second); defaults <b>46</b> / <b>0.14</b>.
              </p>
            </div>

            <div class="form-group">
              <label>Ambient FX</label>
              <div class="form-fields">
                <input type="checkbox" class="oni-surface-fx"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SURFACE_FX_KEY}" data-dtype="Boolean" />
              </div>
              <p class="notes">
                Living details on maps that have them set up: rising gas, rippling water, crystal glows,
                spores and drips (Nether Bridge, Ancient Mural). Needs a mask in
                <code>assets/surface-fx/</code>. Unticking it also stops this map's ambience particles.
                Not with Walk Parallax.
              </p>
            </div>
          </div>

          <div class="oni-occluder-group">
            <h3 style="margin:12px 0 6px;"><i class="fas fa-house-chimney"></i> Foreground Occluders</h3>
            <div class="form-group">
              <label>Walk Behind Objects</label>
              <div class="form-fields">
                <input type="checkbox" class="oni-occluders-enabled"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${OCCLUDERS_ENABLED_KEY}" data-dtype="Boolean" />
              </div>
              <p class="notes">
                Characters walking behind houses, wells, fences and trees are covered by them.
                Needs occluder data made for this map by the Map Occluder tool.
              </p>
              <p class="notes oni-occluder-status" style="font-style:italic;margin:0;"></p>
            </div>
            <div class="form-group">
              <label>Party Silhouette</label>
              <div class="form-fields">
                <input type="checkbox" class="oni-occluder-silhouette"
                       name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${OCCLUDER_SILHOUETTE_KEY}" data-dtype="Boolean" />
              </div>
              <p class="notes">
                When the party walks behind an object, the hidden part of the party sprite is
                drawn as a pale-blue silhouette so players never lose their character.
              </p>
            </div>
          </div>

          <h3 style="margin:12px 0 6px;"><i class="fas fa-tag"></i> Scene Type</h3>
          <p class="notes" style="margin:0 0 8px;">Tag this scene for the Travel system. Used to categorise destinations in the Travel dialog.</p>

          <div class="form-group">
            <label>Overworld</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_OVERWORLD_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">With Scene Mode <b>Dungeon</b>, this makes the scene a <b>World Map</b>: the party walks the node graph, location tiles (teleporters) lead into towns and dungeons, and every visited location is a Fast Travel stop.</p>
          </div>

          <div class="form-group">
            <label>Town</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_TOWN_KEY}" data-dtype="Boolean" />
            </div>
          </div>

          <div class="form-group">
            <label>Dungeon</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_DUNGEON_KEY}" data-dtype="Boolean" />
            </div>
          </div>

          <div class="form-group">
            <label>Not a Travel Destination</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${NO_TRAVEL_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">Never listed in the Travel dialog, even once visited (joke, secret or one-off maps).</p>
          </div>

          <div class="form-group">
            <label>Navigation Name</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${NAV_NAME_KEY}"
                     placeholder="Display name in Travel dialog (defaults to Scene Name)" />
            </div>
            <p class="notes">Custom name shown in the Travel dialog. Leave blank to use the scene name.</p>
          </div>

          <div class="oni-area-panel-group">
          <h3 style="margin:12px 0 6px;"><i class="fas fa-map-signs"></i> Area Name Panel</h3>
          <p class="notes" style="margin:0 0 8px;">
            A plaque that slides in from the top-left when this scene is <b>activated</b>,
            reading <b>&#9672; Area Name</b>, and withdraws after a few seconds.
            Area names need not be unique &mdash; several maps can share one.
          </p>

          <div class="form-group">
            <label>Area Name</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${AREA_NAME_KEY}"
                     placeholder="e.g. Fafnir Castle — blank for no panel" />
            </div>
            <p class="notes">Leave blank and no panel is shown, whatever the switches below say.</p>
          </div>

          <div class="form-group">
            <label>Show Area Panel</label>
            <div class="form-fields">
              <input type="checkbox" class="oni-area-enabled" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${AREA_PANEL_ENABLED_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">On by default. Untick to silence this scene while keeping its area name.</p>
          </div>

          <div class="form-group">
            <label>Always Show</label>
            <div class="form-fields">
              <input type="checkbox" class="oni-area-always" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${AREA_PANEL_ALWAYS_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">Off by default. Normally an area announces itself <b>once</b>: moving between maps that share an area name stays silent until the party has been somewhere else. Tick this to announce on every activation regardless.</p>
          </div>

          <div class="oni-fabula-actions">
            <button type="button" class="oni-area-tune">
              <i class="fas fa-sliders-h"></i> Tune Appearance
            </button>
          </div>
          <p class="notes">Opens the live tuner: size, position, outline and timing, applied as you drag. Those values are shared by every scene, not stored here.</p>
          </div>

          <div class="form-group">
            <label>Visited</label>
            <div class="form-fields">
              <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCENE_VISITED_KEY}" data-dtype="Boolean" />
            </div>
            <p class="notes">Auto-set when the scene is first activated. Toggle to manually include or exclude this scene from Travel destinations.</p>
          </div>

          <h3 style="margin:12px 0 6px;"><i class="fas fa-water"></i> Invoker Wellsprings</h3>
          <p class="notes" style="margin:0 0 8px;">Which elemental wellsprings are present on this scene. An Invoker can only draw the invocations of wellsprings available here. The five natural ones are available by default — deselect the ones that are absent (RAW: usually two per scene). Moon and Sun are heroic-only and absent unless selected.</p>
          <div class="oni-wellspring-row">
            ${WELLSPRING_CHIPS.map(({ el, label, color, icon }) => `
              <label class="oni-wellspring-chip" style="--ec:${color};" title="${el} damage">
                <input type="checkbox" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.wellspring_${el}" data-dtype="Boolean" />
                <i class="fas ${icon}"></i>${label}
              </label>`).join("")}
          </div>

          <h3 style="margin:12px 0 6px;"><i class="fas fa-cloud-sun"></i> Field Effects</h3>
          <p class="notes" style="margin:0 0 8px;">Scene-wide effects held by the battle itself (weather, terrain, hazards, arena auras). While this scene is active — and at the start of any conflict fought here — they are seeded onto the hidden <b>Field</b> actor, where gate formulas (<code>FIELD_HAS_…</code>) and reaction rows read them. Pick from the <b>Field Effects</b> library, or type other status-library effect names.</p>
          <div class="oni-wellspring-row oni-field-effect-chips"><span class="notes">Library unavailable — is the module loaded?</span></div>
          <div class="form-group" style="margin-top:6px;">
            <label>Other effects</label>
            <div class="form-fields">
              <input type="text" class="oni-field-effect-extra" placeholder="Effect names, comma-separated" />
            </div>
          </div>
          <input type="hidden" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${FIELD_EFFECTS_KEY}" data-dtype="String" />

          <div class="oni-dp-reset-section" style="display:none; margin-top:12px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.15);">
            <h3 style="margin:0 0 6px;">Dungeon Management</h3>
            <div class="form-group" style="align-items:center;">
              <label>Reset Dungeon</label>
              <div class="form-fields" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <button type="button" class="oni-reset-dungeon-btn" style="color:#e05252;flex-shrink:0;">
                  <i class="fas fa-redo"></i> Reset Dungeon
                </button>
                <span class="notes" style="margin:0;color:#e05252;">Opens reset options. Cannot be undone.</span>
              </div>
            </div>

            <div class="form-group" style="align-items:flex-start;margin-top:8px;">
              <label>Spawn Point</label>
              <div class="form-fields" style="flex-direction:column;gap:6px;align-items:flex-start;">
                <button type="button" class="oni-set-spawnpoint-btn">
                  <i class="fas fa-crosshairs"></i> Set Spawnpoint
                </button>
                <span class="oni-spawnpoint-status notes" style="margin:0;font-style:italic;"></span>
              </div>
              <p class="notes">
                Click to arm spawn-point mode — then click anywhere on the map.
                Used as the landing position when players Travel to this scene.
                If unset, the scene center is used.
              </p>
            </div>
          </div>

          <p class="notes">Remember: data is saved only when you press <b>Save Changes</b>.</p>
        </div>

        <!-- SUBTAB: DUNGEON (your existing UI) -->
        <div class="oni-fabula-subpanel" data-subtab="${SUBTAB_DUNGEON_ID}">
          <h3>Travel</h3>

          <div class="form-group">
            <label>Threat Level</label>
            <div class="form-fields">
              <select name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.threatLevel">
                <option value="minimal">Minimal — d6</option>
                <option value="low">Low — d8</option>
                <option value="medium">Medium — d10</option>
                <option value="high">High — d12</option>
                <option value="very_high">Very High — d20</option>
              </select>
            </div>
            <p class="notes">Die rolled when the party makes a Travel Roll through this area. Default: Medium (d10).</p>
          </div>

          <h3>Battle</h3>

          <div class="form-group">
            <label>Encounter Table</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.encounterTable" placeholder="RollTable UUID (encounter groups)" />
            </div>
            <p class="notes">Table of encounter “groups” (may contain randomized enemies inside).</p>
          </div>

          <div class="form-group">
            <label>Enemies Table</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.enemiesTable" placeholder="RollTable UUID (individual enemies)" />
            </div>
            <p class="notes">Table of “possible enemies on this map” (individual monsters).</p>
          </div>

          <div class="form-group">
            <label>Novelty Bias</label>
            <div class="form-fields">
              <input type="number" step="0.5" min="0" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.encounterNoveltyBias" placeholder="1" />
            </div>
            <p class="notes">How hard random encounters lean toward monsters the party has never fought. Each unmet monster in a row multiplies its odds by this much (default 1 → a row with two new monsters is 3× as likely). 0 disables the bias.</p>
          </div>

          <div class="form-group">
            <label>Battle Map</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.battleMap" placeholder="Scene UUID (battle scene)" />
            </div>
            <p class="notes">JRPG style: exploration scene links to a separate battle scene.</p>
          </div>

          <div class="form-group">
            <label>Battle BGM</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.battleBGM" placeholder="Playlist Sound name (string for now)" />
            </div>
          </div>

          <div class="form-group">
            <label>Boss BGM</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.bossBGM" placeholder="Playlist Sound name (string for now)" />
            </div>
          </div>

          <h3>Event</h3>

          <div class="form-group">
            <label>Skill Check Event</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.event.skillCheckEvent" placeholder="RollTable UUID" />
            </div>
          </div>

          <div class="form-group">
            <label>Clock Event</label>
            <div class="form-fields">
              <input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.event.clockEvent" placeholder="RollTable UUID" />
            </div>
          </div>

                    <h3>Loot</h3>

          <div class="form-group"><label>Weapon</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.weapon" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Armor</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.armor" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Accessory</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.accessory" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Consumable</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.consumable" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Item</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.item" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Zenit</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.zenit" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Treasure</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.treasure" placeholder="RollTable UUID" /></div></div>
          <div class="form-group"><label>Material</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.material" placeholder="RollTable UUID" /></div><p class="notes" style="margin:0;">Materials the party can gather on <b>Gathering</b> tiles in this scene.</p></div>
          <div class="form-group"><label>Fish</label><div class="form-fields"><input type="text" name="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}.loot.fish" placeholder="RollTable UUID" /></div><p class="notes" style="margin:0;">Every fish that can be caught in this scene (<b>Fishing</b> tiles and camp fishing). Tier = item rarity; row weight = odds within that tier. Blank uses <b>Generic - Fish</b>.</p></div>

          <div class="oni-fabula-actions">
            <button type="button" class="oni-dungeon-log">
              <i class="fas fa-terminal"></i> Log Current Scene Dungeon Data
            </button>

            <button type="button" class="oni-dungeon-clear">
              <i class="fas fa-eraser"></i> Clear Fields (this window)
            </button>
          </div>

          <p class="notes">Remember: data is saved only when you press <b>Save Changes</b>.</p>
        </div>

        <!-- SUBTAB: SCENE NETWORK (NEW) -->
        <div class="oni-fabula-subpanel" data-subtab="${SUBTAB_NETWORK_ID}">
          <h3>Scene Network</h3>

          <p class="notes">
            Use this table to link this scene to other scenes by ID.
            In the future, your scripts can read this list to let players jump between scenes easily.
          </p>

          <!-- Hidden field that actually gets saved by Foundry -->
          <input type="hidden" name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${SCENE_NET_KEY}" value="[]" />

          <div class="oni-net-header-row">
            <div style="opacity:.85;font-size:12px;">
              Each row is a link: <b>Name</b> (display) + <b>ID</b> (your key)
            </div>

            <button type="button" class="oni-net-add">
              <i class="fas fa-plus"></i> Add Link
            </button>
          </div>

          <div class="oni-net-table"></div>

          <div class="oni-fabula-actions">
            <button type="button" class="oni-net-log">
              <i class="fas fa-terminal"></i> Log Current Scene Network
            </button>
          </div>

          <p class="notes">Remember: data is saved only when you press <b>Save Changes</b>.</p>
        </div>
      </div>
    `;

    tabParent.appendChild(tabPanel);

    // -----------------------------
    // Prefill: Dungeon + Scene Network
    // -----------------------------
    const scene = app?.object;
    const fabulaData = readFabulaData(scene);

    // Prefill General fields
    try {
      const generalPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_GENERAL_ID}"]`);
      const sel = generalPanel?.querySelector(`select[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCENE_MODE_KEY}"]`);
      if (sel) {
        // Read new sceneMode value, or migrate from legacy cameraFollowToken boolean
        let mode = safeGet(fabulaData, `${GENERAL_KEY}.${SCENE_MODE_KEY}`, null);
        if (!mode || !["none", "exploration", "dungeon", "camp", "title", "conflict", "theatre", "gacha", "stealth", "minigame"].includes(mode)) {
          const legacy = safeGet(fabulaData, `${GENERAL_KEY}.${CAMERA_FOLLOW_KEY}`, false);
          mode = normalizeBoolean(legacy, false) ? "exploration" : "none";
        }
        sel.value = mode;
      }
      const mmSel = generalPanel?.querySelector(`select[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.minimap"]`);
      if (mmSel) { const v = safeGet(fabulaData, `${GENERAL_KEY}.minimap`, "auto"); mmSel.value = ["auto", "known", "explore", "off"].includes(v) ? v : "auto"; }

      // Conflict Event prefill — options come from the runtime registry.
      //
      // The stored id is ALWAYS given an option, even when the registry does
      // not know it. A <select> silently drops a value with no matching
      // option, so without this a scene opened while the registry was empty
      // (module still booting, an event sub-script that failed to load, an
      // event since renamed) would save back as "none" and quietly disarm the
      // hazard. Showing it as unavailable keeps the flag intact and makes the
      // problem visible instead.
      const eventSel = generalPanel?.querySelector(`select[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${CONFLICT_EVENT_KEY}"]`);
      if (eventSel) {
        const stored = String(safeGet(fabulaData, `${GENERAL_KEY}.${CONFLICT_EVENT_KEY}`, "") ?? "").trim() || "none";
        let choices = [];
        try { choices = globalThis.FUCompanion?.api?.conflictEvents?.list?.() ?? []; }
        catch (e) { warn("conflict-event list failed", e); }
        if (!choices.length) choices = [{ id: "none", label: "None", description: "" }];
        if (!choices.some((c) => c.id === stored)) {
          choices = [...choices, { id: stored, label: `${stored} (unavailable)`, description: "" }];
        }

        eventSel.innerHTML = choices
          .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`)
          .join("");
        eventSel.value = stored;

        // Show the selected event's own description under the dropdown.
        const descEl = generalPanel?.querySelector(".oni-conflict-event-desc");
        const baseDesc = descEl?.innerHTML ?? "";
        const syncEventDesc = () => {
          if (!descEl) return;
          const chosen = choices.find((c) => c.id === eventSel.value);
          descEl.innerHTML = chosen?.description
            ? `${baseDesc}<br><b>${escapeHtml(chosen.label)}</b> — ${escapeHtml(chosen.description)}`
            : baseDesc;
        };
        syncEventDesc();
        eventSel.addEventListener("change", syncEventDesc);
      }

      // Scan radius prefill
      const radiusInput = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCAN_RADIUS_KEY}"]`);
      if (radiusInput) {
        const raw = safeGet(fabulaData, `${GENERAL_KEY}.${SCAN_RADIUS_KEY}`, "");
        const n = Number(raw);
        radiusInput.value = (Number.isFinite(n) && n > 0) ? String(n) : "";
      }

      // Dungeon zoom tile prefills (blank = default)
      for (const key of [ZOOM_TILES_KEY, SCAN_TILES_KEY, SCAN_PAN_TILES_KEY]) {
        const input = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${key}"]`);
        if (!input) continue;
        const raw = safeGet(fabulaData, `${GENERAL_KEY}.${key}`, "");
        const v = Number(raw);
        input.value = (raw !== null && raw !== "" && Number.isFinite(v) && v > 0) ? String(v) : "";
      }

      // Fast Travel enabled prefill (default: true when not yet set)
      const ftCheckbox = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${FT_ENABLED_KEY}"]`);
      if (ftCheckbox) {
        const ftRaw = safeGet(fabulaData, `${GENERAL_KEY}.${FT_ENABLED_KEY}`, null);
        ftCheckbox.checked = (ftRaw === null) ? true : normalizeBoolean(ftRaw, true);
      }

      // Event Library tags prefill
      const scxTags = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCX_LIBRARY_TAGS_KEY}"]`);
      if (scxTags) scxTags.value = String(safeGet(fabulaData, `${GENERAL_KEY}.${SCX_LIBRARY_TAGS_KEY}`, "") ?? "");

      // Disable Transition prefill
      const disableTransCb = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${DISABLE_TRANSITION_KEY}"]`);
      if (disableTransCb) {
        disableTransCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${DISABLE_TRANSITION_KEY}`, false), false);
      }

      // Depth Index prefill.
      //
      // Every numeric field is left BLANK when unset rather than pre-filled
      // with its default. A blank field means "use the default", so the runtime
      // keeps deciding it; writing the default into the flag would freeze
      // today's value into every scene ever opened in this dialog.
      const depthNumField = (cls, key) => {
        const el = generalPanel?.querySelector(`input.${cls}`);
        if (!el) return;
        const raw = safeGet(fabulaData, `${GENERAL_KEY}.${key}`, null);
        const n = Number(raw);
        el.value = (raw === null || raw === "" || !Number.isFinite(n)) ? "" : String(n);
      };

      const depthEnabledCb = generalPanel?.querySelector("input.oni-depth-enabled");
      if (depthEnabledCb) {
        depthEnabledCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${DEPTH_ENABLED_KEY}`, false), false);
      }

      depthNumField("oni-depth-far-y",       DEPTH_FAR_Y_KEY);
      depthNumField("oni-depth-near-y",      DEPTH_NEAR_Y_KEY);
      depthNumField("oni-depth-far-scale",   DEPTH_FAR_SCALE_KEY);
      depthNumField("oni-depth-near-scale",  DEPTH_NEAR_SCALE_KEY);
      depthNumField("oni-depth-curve",       DEPTH_CURVE_KEY);
      depthNumField("oni-depth-horizon-y",   DEPTH_HORIZON_Y_KEY);
      depthNumField("oni-depth-strength",    DEPTH_STRENGTH_KEY);
      depthNumField("oni-depth-speed",       DEPTH_SPEED_KEY);
      depthNumField("oni-parallax-far",      PARALLAX_FAR_KEY);
      depthNumField("oni-parallax-near",     PARALLAX_NEAR_KEY);
      depthNumField("oni-parallax-dof",      PARALLAX_DOF_KEY);
      depthNumField("oni-mist-churn",        MIST_CHURN_KEY);
      depthNumField("oni-mist-speed",        MIST_SPEED_KEY);
      const mistCb = generalPanel?.querySelector("input.oni-parallax-mist");
      if (mistCb) {
        mistCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${PARALLAX_MIST_KEY}`, false), false);
      }
      const surfaceFxCb = generalPanel?.querySelector("input.oni-surface-fx");
      if (surfaceFxCb) {
        surfaceFxCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${SURFACE_FX_KEY}`, false), false);
      }
      const parallaxCb = generalPanel?.querySelector("input.oni-parallax-enabled");
      if (parallaxCb) {
        parallaxCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${PARALLAX_ENABLED_KEY}`, false), false);
      }

      // Depth sorting defaults ON when the flag has never been written.
      const depthSortCb = generalPanel?.querySelector("input.oni-depth-sort");
      if (depthSortCb) {
        const raw = safeGet(fabulaData, `${GENERAL_KEY}.${DEPTH_SORT_KEY}`, null);
        depthSortCb.checked = (raw === null) ? true : normalizeBoolean(raw, true);
      }

      // Foreground occluders: checkbox + what data this scene carries
      const occCb = generalPanel?.querySelector("input.oni-occluders-enabled");
      if (occCb) occCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${OCCLUDERS_ENABLED_KEY}`, false), false);
      const silCb = generalPanel?.querySelector("input.oni-occluder-silhouette");
      if (silCb) silCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${OCCLUDER_SILHOUETTE_KEY}`, false), false);
      const occStatus = generalPanel?.querySelector(".oni-occluder-status");
      if (occStatus) {
        const occData = scene?.getFlag?.(MODULE_ID, "occluders");
        const cleanSrc = (v) => String(v ?? "").split("?")[0];
        if (!occData?.objects?.length) occStatus.textContent = "No occluder data on this scene yet.";
        else if (cleanSrc(occData.src) !== cleanSrc(scene?.background?.src)) occStatus.textContent = `Data for ${occData.objects.length} objects, but the map image has changed since: re-run the tool.`;
        else occStatus.textContent = `Data for ${occData.objects.length} objects (${String(occData.src).split("/").pop()}).`;
      }

      // Scene type checkboxes prefill
      const overworldCb = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_OVERWORLD_KEY}"]`);
      const townCb      = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_TOWN_KEY}"]`);
      const dungeonCb   = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${IS_DUNGEON_KEY}"]`);
      if (overworldCb) overworldCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${IS_OVERWORLD_KEY}`, false), false);
      if (townCb)      townCb.checked      = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${IS_TOWN_KEY}`,      false), false);
      if (dungeonCb)   dungeonCb.checked   = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${IS_DUNGEON_KEY}`,   false), false);
      const noTravelCb  = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${NO_TRAVEL_KEY}"]`);
      if (noTravelCb)  noTravelCb.checked  = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${NO_TRAVEL_KEY}`, false), false);

      // Navigation Name prefill
      const navNameInput = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${NAV_NAME_KEY}"]`);
      if (navNameInput) {
        navNameInput.value = safeGet(fabulaData, `${GENERAL_KEY}.${NAV_NAME_KEY}`, "");
      }

      // Area Name Panel prefill.
      //
      // "Show Area Panel" defaults to TRUE when the flag has never been set, so
      // typing a name is enough to light the panel up. Safe for every legacy
      // scene: they carry no area name, and the name is the harder gate.
      // "Always Show" defaults to FALSE — repeat suppression is the norm.
      const areaNameInput = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${AREA_NAME_KEY}"]`);
      if (areaNameInput) {
        areaNameInput.value = safeGet(fabulaData, `${GENERAL_KEY}.${AREA_NAME_KEY}`, "");
      }

      const areaEnabledCb = generalPanel?.querySelector("input.oni-area-enabled");
      if (areaEnabledCb) {
        const raw = safeGet(fabulaData, `${GENERAL_KEY}.${AREA_PANEL_ENABLED_KEY}`, null);
        areaEnabledCb.checked = (raw === null) ? true : normalizeBoolean(raw, true);
      }

      const areaAlwaysCb = generalPanel?.querySelector("input.oni-area-always");
      if (areaAlwaysCb) {
        areaAlwaysCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${AREA_PANEL_ALWAYS_KEY}`, false), false);
      }

      // Live tuner. Its values are global (a world setting), not scene flags,
      // so it neither reads from nor writes to this form.
      const areaTuneBtn = generalPanel?.querySelector("button.oni-area-tune");
      areaTuneBtn?.addEventListener("click", () => {
        const tuner = globalThis.FUCompanion?.api?.areaPanel?.tuner;
        if (typeof tuner !== "function") {
          ui.notifications?.warn?.("Area panel tuner unavailable — reload the module.");
          return;
        }
        tuner();
      });

      // Scene Visited prefill
      const visitedCb = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCENE_VISITED_KEY}"]`);
      if (visitedCb) {
        visitedCb.checked = normalizeBoolean(safeGet(fabulaData, `${GENERAL_KEY}.${SCENE_VISITED_KEY}`, false), false);
      }

      // Invoker wellsprings prefill — UNSET falls to the element's default
      // (natural five: available; Moon/Sun: absent); an explicit value wins.
      for (const { el, defaultOn } of WELLSPRING_CHIPS) {
        const cb = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.wellspring_${el}"]`);
        if (cb) {
          const raw = safeGet(fabulaData, `${GENERAL_KEY}.wellspring_${el}`, null);
          cb.checked = (raw === null || raw === "") ? defaultOn : normalizeBoolean(raw, defaultOn);
        }
      }

      // Field effects prefill — library chips + free-text extras, both folded
      // into ONE hidden string field the form submits (comma-separated names).
      try {
        const hidden = generalPanel?.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${FIELD_EFFECTS_KEY}"]`);
        const chipRow = generalPanel?.querySelector(".oni-field-effect-chips");
        const extra = generalPanel?.querySelector(".oni-field-effect-extra");
        if (hidden && chipRow && extra) {
          const fieldApi = globalThis.FUCompanion?.api?.field;
          const stored = (fieldApi?.parseFieldEffectList
            ? fieldApi.parseFieldEffectList(safeGet(fabulaData, `${GENERAL_KEY}.${FIELD_EFFECTS_KEY}`, ""))
            : String(safeGet(fabulaData, `${GENERAL_KEY}.${FIELD_EFFECTS_KEY}`, "") ?? "").split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean));
          const norm = (s) => String(s ?? "").trim().toLowerCase();
          let lib = [];
          try { lib = (fieldApi?.library?.() ?? []).filter((e) => !(e.tags ?? []).includes("wellspring")); }
          catch (e) { warn("field library read failed", e); }
          const libNames = new Set(lib.map((e) => norm(e.name)));
          const storedSet = new Set(stored.map(norm));
          if (lib.length) {
            chipRow.innerHTML = lib.map((e) => `
              <label class="oni-wellspring-chip" style="--ec:#9ccc65;" title="${escapeHtml(String(e.description ?? "").replace(/<[^>]+>/g, "").trim())}">
                <input type="checkbox" data-field-effect="${escapeHtml(e.name)}" ${storedSet.has(norm(e.name)) ? "checked" : ""} />
                <i class="fas fa-cloud"></i>${escapeHtml(e.name)}
              </label>`).join("");
          } else {
            chipRow.innerHTML = `<span class="notes">The Field Effects library is empty or not yet created (it is created on the GM's first boot).</span>`;
          }
          extra.value = stored.filter((n) => !libNames.has(norm(n))).join(", ");
          const sync = () => {
            const picked = Array.from(chipRow.querySelectorAll("input[data-field-effect]:checked")).map((i) => i.dataset.fieldEffect);
            const extras = extra.value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
            hidden.value = [...picked, ...extras].join(", ");
          };
          chipRow.addEventListener("change", sync);
          extra.addEventListener("input", sync);
          sync();
        }
      } catch (e) { warn("field-effects prefill failed", e); }

      // Spawnpoint status display
      updateSpawnpointStatus(generalPanel, scene);
    } catch (e) {
      warn("General prefill failed:", e);
    }

    // Prefill dungeon fields
    try {
      const dungeonPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_DUNGEON_ID}"]`);
      fillDungeonFromFlags(scene, dungeonPanel);
    } catch (e) {
      warn("fillDungeonFromFlags failed:", e);
    }

    // Prefill scene network
    try {
      const raw = fabulaData?.[SCENE_NET_KEY];
      const rows = normalizeSceneNetwork(raw);

      const networkPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_NETWORK_ID}"]`);
      const hidden = networkPanel.querySelector(`input[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${SCENE_NET_KEY}"]`);

      hidden.value = toSceneNetworkJSON(rows);
      renderSceneNetwork(networkPanel, rows);
      // Ensure hidden matches rendered rows (also handles the "default empty row" case)
      syncSceneNetworkHidden(networkPanel);
    } catch (e) {
      warn("Scene Network prefill failed:", e);
    }

    // -----------------------------
    // Subtab clicks
    // -----------------------------
    tabPanel.querySelectorAll(".oni-fabula-subtab").forEach(btn => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const subtabId = btn.dataset.subtab;
        setActiveSubtab(tabPanel, subtabId);
      });
    });

    // -----------------------------
    // Dungeon buttons (existing behavior)
    // -----------------------------
    tabPanel.querySelector(".oni-dungeon-log")?.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const data = readDungeonData(scene);
      log("Scene:", scene?.name, "Dungeon Data =", foundry?.utils?.duplicate ? foundry.utils.duplicate(data) : data);

      try {
        const gf = scene?.getFlag?.(MODULE_ID, DUNGEON_ROOT_KEY);
        log(`getFlag('${MODULE_ID}','${DUNGEON_ROOT_KEY}') =`, gf);
      } catch (e) {
        warn("getFlag test failed:", e);
      }

      ui.notifications?.info?.("Logged to console: Dungeon Data");
    });

    tabPanel.querySelector(".oni-dungeon-clear")?.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const dungeonPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_DUNGEON_ID}"]`);
      dungeonPanel.querySelectorAll(`input[name^="flags.${MODULE_ID}.${DUNGEON_ROOT_KEY}."]`).forEach(i => i.value = "");
      ui.notifications?.warn?.("Cleared fields (not saved yet). Click Save Changes to commit.");
    });

    // -----------------------------
    // Scene Network interactions
    // -----------------------------
    const networkPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_NETWORK_ID}"]`);

    // Add row
    networkPanel.querySelector(".oni-net-add")?.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();

      // Get current rows, add one, re-render
      const rows = collectSceneNetworkRows(networkPanel);
      rows.push({ name: "", id: "" });

      renderSceneNetwork(networkPanel, rows);
      syncSceneNetworkHidden(networkPanel);
    });

    // Delegate: remove row + input changes
    networkPanel.addEventListener("click", (ev) => {
      const btn = ev.target?.closest?.(".oni-net-remove");
      if (!btn) return;

      ev.preventDefault(); ev.stopPropagation();

      const rowEl = btn.closest(".oni-net-row");
      if (!rowEl) return;

      rowEl.remove();

      // If table becomes empty, keep one blank row so the UI doesn't vanish
      const remaining = networkPanel.querySelectorAll(".oni-net-row");
      if (!remaining.length) {
        renderSceneNetwork(networkPanel, [{ name: "", id: "" }]);
      }

      syncSceneNetworkHidden(networkPanel);
    });

    // Any typing updates the hidden JSON
    networkPanel.addEventListener("input", (ev) => {
      const isName = ev.target?.classList?.contains?.("oni-net-name");
      const isId   = ev.target?.classList?.contains?.("oni-net-id");
      if (!isName && !isId) return;
      syncSceneNetworkHidden(networkPanel);
    });

    // Log network
    networkPanel.querySelector(".oni-net-log")?.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const fabulaData = readFabulaData(scene);
      const rows = normalizeSceneNetwork(fabulaData?.[SCENE_NET_KEY]);

      log("Scene:", scene?.name, "Scene Network =", rows);
      ui.notifications?.info?.("Logged to console: Scene Network");
    });

    // -----------------------------
    // Reset Dungeon button (GM only, dungeon mode only)
    // -----------------------------
    if (game.user?.isGM) {
      const resetSection = tabPanel.querySelector(".oni-dp-reset-section");
      const modeSel      = tabPanel.querySelector(`select[name="flags.${MODULE_ID}.${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SCENE_MODE_KEY}"]`);
      const generalPanel = tabPanel.querySelector(`.oni-fabula-subpanel[data-subtab="${SUBTAB_GENERAL_ID}"]`);

      function syncResetVisibility() {
        const mode = modeSel?.value ?? "";
        resetSection.style.display = (mode === "dungeon" || mode === "exploration") ? "" : "none";

      }

      // Conflict Event only means anything on a conflict scene, so the
      // dropdown is hidden elsewhere. Hidden, NOT removed — the field stays in
      // the form so its stored value round-trips through a save made while
      // the scene is in another mode.
      const conflictEventGroup = generalPanel?.querySelector(".oni-conflict-event-group");
      function syncConflictEventVisibility() {
        if (!conflictEventGroup) return;
        conflictEventGroup.style.display = (modeSel?.value ?? "") === "conflict" ? "" : "none";
      }

      // Depth Index only means anything on an exploration scene, and its
      // parameters only mean anything once it is switched on. Hidden, NOT
      // removed — same reasoning as Conflict Event above: the fields stay in
      // the form so stored values round-trip through a save made while the
      // scene is in another mode.
      const depthGroup     = generalPanel?.querySelector(".oni-depth-group");
      const depthFields    = generalPanel?.querySelector(".oni-depth-fields");
      const depthEnabledEl = generalPanel?.querySelector("input.oni-depth-enabled");
      function syncDepthVisibility() {
        if (depthGroup) depthGroup.style.display = (modeSel?.value ?? "") === "exploration" ? "" : "none";
        if (depthFields) depthFields.style.display = depthEnabledEl?.checked ? "" : "none";
        updateDepthPreviewNote();
        drawDepthGuides();
      }

      // Conflict and Gacha scenes never announce an area — they are a fight and
      // a pull screen, not a place the party walks into — so the whole block is
      // hidden there. Hidden, NOT removed, for the same round-trip reason as
      // above; the runtime gate (area-panel-core.js) refuses those modes too, so
      // a scene switched to Conflict after the fact goes quiet on its own.
      const areaPanelGroup = generalPanel?.querySelector(".oni-area-panel-group");
      function syncAreaPanelVisibility() {
        if (!areaPanelGroup) return;
        const mode = modeSel?.value ?? "";
        areaPanelGroup.style.display = (mode === "conflict" || mode === "gacha") ? "none" : "";
      }

      syncResetVisibility();
      syncConflictEventVisibility();
      syncAreaPanelVisibility();
      modeSel?.addEventListener("change", syncResetVisibility);
      modeSel?.addEventListener("change", syncConflictEventVisibility);
      modeSel?.addEventListener("change", syncAreaPanelVisibility);
      modeSel?.addEventListener("change", syncDepthVisibility);
      depthEnabledEl?.addEventListener("change", syncDepthVisibility);
      // NOTE: the first syncDepthVisibility() call is deliberately deferred to
      // the end of the depth block below — it reaches drawDepthGuides(), which
      // closes over consts declared further down.

      // -----------------------------
      // Depth Index — live guide lines + on-map pickers
      // -----------------------------

      /** Current band as the runtime would read it, resolving blanks to scene edges. */
      function readDepthBandFromForm() {
        const rect = canvas?.dimensions?.sceneRect ?? null;
        const readNum = (cls, fallback) => {
          const raw = generalPanel?.querySelector(`input.${cls}`)?.value ?? "";
          const n = Number(raw);
          return (raw === "" || !Number.isFinite(n)) ? fallback : n;
        };
        return {
          farY:  readNum("oni-depth-far-y",  rect ? rect.y : 0),
          nearY: readNum("oni-depth-near-y", rect ? rect.y + rect.height : 0),
          farScale:  readNum("oni-depth-far-scale",  0.55),
          nearScale: readNum("oni-depth-near-scale", 1.00),
          horizonY:  readNum("oni-depth-horizon-y", null)
        };
      }

      function updateDepthPreviewNote() {
        const noteEl = generalPanel?.querySelector(".oni-depth-preview-note");
        if (!noteEl) return;
        if (!isConfiguringActiveScene()) {
          noteEl.textContent = "Guide lines and picking are available only while this scene is the active one.";
          return;
        }
        const b = readDepthBandFromForm();
        noteEl.textContent = (b.horizonY !== null && b.horizonY < b.nearY)
          ? `Perspective: vanishing line y ${Math.round(b.horizonY)} → near y ${Math.round(b.nearY)} (×${b.nearScale.toFixed(2)}), never below ×${b.farScale.toFixed(2)}.`
          : `Band: y ${Math.round(b.farY)} (×${b.farScale.toFixed(2)}) → y ${Math.round(b.nearY)} (×${b.nearScale.toFixed(2)}).`;
      }

      function isConfiguringActiveScene() {
        return !!canvas?.ready && !!canvas?.scene && scene?.id === canvas.scene.id;
      }

      // The guide overlay lives on canvas.controls so it sits above tiles and
      // tokens and is torn down with the layer. It is created lazily and always
      // destroyed in closeSceneConfig — an orphaned PIXI container survives a
      // scene change and leaks.
      const DEPTH_GUIDE_KEY = "__oniDepthGuides";

      function destroyDepthGuides() {
        try {
          const g = canvas?.controls?.[DEPTH_GUIDE_KEY];
          if (!g) return;
          g.parent?.removeChild(g);
          g.destroy({ children: true });
          delete canvas.controls[DEPTH_GUIDE_KEY];
        } catch (e) {
          console.warn("[FabulaConfigUI] destroyDepthGuides failed:", e);
        }
      }

      function drawDepthGuides() {
        try {
          if (!isConfiguringActiveScene()) return destroyDepthGuides();

          const show = (modeSel?.value ?? "") === "exploration" && !!depthEnabledEl?.checked;
          if (!show) return destroyDepthGuides();

          let g = canvas.controls[DEPTH_GUIDE_KEY];
          if (!g) {
            g = new PIXI.Graphics();
            g.eventMode = "none";
            canvas.controls.addChild(g);
            canvas.controls[DEPTH_GUIDE_KEY] = g;
          }

          const rect = canvas.dimensions.sceneRect;
          const b = readDepthBandFromForm();

          g.clear();
          // Horizon (far, smallest) in cold blue; near line in warm amber.
          g.lineStyle({ width: 4, color: 0x66aaff, alpha: 0.9 });
          g.moveTo(rect.x, b.farY).lineTo(rect.x + rect.width, b.farY);
          g.lineStyle({ width: 4, color: 0xffb347, alpha: 0.9 });
          g.moveTo(rect.x, b.nearY).lineTo(rect.x + rect.width, b.nearY);
          // Vanishing line (perspective mode) in violet.
          if (b.horizonY !== null) {
            g.lineStyle({ width: 4, color: 0xc77dff, alpha: 0.9 });
            g.moveTo(rect.x, b.horizonY).lineTo(rect.x + rect.width, b.horizonY);
          }
        } catch (e) {
          console.warn("[FabulaConfigUI] drawDepthGuides failed:", e);
        }
      }

      // Redraw as the numbers are typed, so the band can be dialled in against
      // the artwork without closing the dialog.
      for (const cls of ["oni-depth-far-y", "oni-depth-near-y", "oni-depth-far-scale", "oni-depth-near-scale", "oni-depth-horizon-y"]) {
        generalPanel?.querySelector(`input.${cls}`)?.addEventListener("input", () => {
          updateDepthPreviewNote();
          drawDepthGuides();
        });
      }

      // Pick a line by clicking the map. Mirrors the spawn-point flow, except
      // it writes the form input rather than the flag: the depth fields are
      // ordinary form fields, so an immediate setFlag would be overwritten by
      // the stale input value on the next Save Changes.
      tabPanel.querySelectorAll(".oni-pick-depth-y").forEach((pickBtn) => {
        pickBtn.addEventListener("click", (ev) => {
          ev.preventDefault(); ev.stopPropagation();

          if (!isConfiguringActiveScene()) {
            ui.notifications?.warn?.("Activate this scene first — picking needs it on the canvas.");
            return;
          }

          const which = ["near", "horizon"].includes(pickBtn.dataset.depthTarget) ? pickBtn.dataset.depthTarget : "far";
          const inputEl = generalPanel?.querySelector(
            which === "near" ? "input.oni-depth-near-y" : which === "horizon" ? "input.oni-depth-horizon-y" : "input.oni-depth-far-y"
          );
          if (!inputEl) return;

          app.minimize();
          ui.notifications?.info?.(
            which === "near"
              ? "Click the point on the map where sprites should be FULL size. Escape to cancel."
              : which === "horizon"
                ? "Click where the path's edges would meet if extended (the vanishing point). Escape to cancel."
                : "Click the point on the map where sprites should be SMALLEST. Escape to cancel."
          );

          const view = canvas?.app?.view ?? document.querySelector("#board canvas");
          if (!view) { app.maximize(); return; }

          let cleaned = false;
          const cleanUp = () => {
            if (cleaned) return; cleaned = true;
            view.removeEventListener("pointerdown", clickHandler, true);
            window.removeEventListener("keydown", escHandler, true);
          };

          const escHandler = (keyEv) => {
            if (keyEv.key !== "Escape") return;
            keyEv.preventDefault(); keyEv.stopPropagation();
            cleanUp();
            app.maximize();
            ui.notifications?.info?.("Depth line picking cancelled.");
          };

          const clickHandler = (pointerEv) => {
            if (pointerEv.button !== 0) return;
            pointerEv.preventDefault(); pointerEv.stopPropagation();
            cleanUp();

            const worldPt = globalThis.DungeonPathing?.Graph?.clientToWorld?.(pointerEv.clientX, pointerEv.clientY)
                         ?? clientToWorld(pointerEv.clientX, pointerEv.clientY);

            inputEl.value = String(Math.round(worldPt.y));
            updateDepthPreviewNote();
            drawDepthGuides();
            ui.notifications?.info?.(`${which === "near" ? "Near" : which === "horizon" ? "Vanishing" : "Far"} line set to y ${Math.round(worldPt.y)}. Press Save Changes to keep it.`);
            app.maximize();
          };

          window.addEventListener("keydown", escHandler, true);
          view.addEventListener("pointerdown", clickHandler, true);
        });
      });

      // The guides are a dialog-scoped preview, never leave them behind.
      Hooks.once("closeSceneConfig", (closedApp) => {
        if (closedApp?.appId === app?.appId) destroyDepthGuides();
      });

      // Everything the depth block closes over now exists — safe to run the
      // first pass.
      syncDepthVisibility();

      // Spawnpoint arm mode
      tabPanel.querySelector(".oni-set-spawnpoint-btn")?.addEventListener("click", async (ev) => {
        ev.preventDefault(); ev.stopPropagation();

        app.minimize();
        ui.notifications?.info?.("Click anywhere on the map to set the spawn point. Press Escape to cancel.");

        const view = canvas?.app?.view ?? document.querySelector("#board canvas");
        if (!view) { app.maximize(); return; }

        let cleaned = false;
        const cleanUp = () => {
          if (cleaned) return; cleaned = true;
          view.removeEventListener("pointerdown", clickHandler, true);
          window.removeEventListener("keydown",   escHandler,   true);
        };

        const escHandler = (keyEv) => {
          if (keyEv.key !== "Escape") return;
          keyEv.preventDefault(); keyEv.stopPropagation();
          cleanUp();
          app.maximize();
          ui.notifications?.info?.("Spawn point setting cancelled.");
        };

        const clickHandler = async (pointerEv) => {
          if (pointerEv.button !== 0) return;
          pointerEv.preventDefault(); pointerEv.stopPropagation();
          cleanUp();

          const worldPt = globalThis.DungeonPathing?.Graph?.clientToWorld?.(pointerEv.clientX, pointerEv.clientY)
                       ?? clientToWorld(pointerEv.clientX, pointerEv.clientY);

          try {
            await scene.setFlag(MODULE_ID, `${FABULA_ROOT_KEY}.${GENERAL_KEY}.${SPAWN_POINT_KEY}`, {
              x: Math.round(worldPt.x),
              y: Math.round(worldPt.y),
            });
            updateSpawnpointStatus(generalPanel, scene);
            ui.notifications?.info?.(`Spawn point set to (${Math.round(worldPt.x)}, ${Math.round(worldPt.y)}).`);
          } catch (e) {
            console.error("[FabulaConfigUI] setSpawnpoint failed:", e);
            ui.notifications?.error?.("Failed to save spawn point — see console.");
          }
          app.maximize();
        };

        window.addEventListener("keydown",   escHandler,   true);
        view.addEventListener("pointerdown", clickHandler, true);
      });

      tabPanel.querySelector(".oni-reset-dungeon-btn")?.addEventListener("click", async (ev) => {
        ev.preventDefault(); ev.stopPropagation();

        const result = await new Promise(resolve => {
          new Dialog({
            title: "Reset Dungeon",
            content: `
              <p>Choose what to reset in <b>${scene?.name ?? "this scene"}</b>:</p>
              <div style="margin:10px 0;display:flex;flex-direction:column;gap:8px;">
                <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;">
                  <input type="checkbox" id="oni-reset-filter-tiles" checked style="margin-top:2px;" />
                  <span><b>Tiles</b> — restore all tile states and textures, clear visited flags</span>
                </label>
                <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;">
                  <input type="checkbox" id="oni-reset-filter-shroud" checked style="margin-top:2px;" />
                  <span><b>Shroud</b> — clear all permanent shroud reveals</span>
                </label>
              </div>
              <p style="color:#e05252;font-size:11px;margin:0;">This cannot be undone.</p>
            `,
            buttons: {
              reset: {
                label: '<i class="fas fa-redo"></i> Reset',
                callback: (html) => resolve({
                  tiles:  html[0].querySelector("#oni-reset-filter-tiles")?.checked ?? true,
                  shroud: html[0].querySelector("#oni-reset-filter-shroud")?.checked ?? true,
                }),
              },
              cancel: { label: "Cancel", callback: () => resolve(null) },
            },
            default: "cancel",
            close: () => resolve(null),
          }).render(true);
        });

        if (!result) return;
        const { tiles: filterTiles, shroud: filterShroud } = result;

        if (!filterTiles && !filterShroud) {
          ui.notifications?.warn?.("Nothing selected — reset cancelled.");
          return;
        }

        const DP = globalThis.DungeonPathing;

        try {
          if (filterTiles && filterShroud) {
            await DP?.TileState?.resetDungeon?.(scene);
          } else if (filterTiles) {
            await DP?.TileState?.resetTiles?.(scene);
          } else {
            await DP?.TileState?.resetAllFogRevealed?.(scene);
            DP?.Fog?.destroyAll?.();
            ui.notifications?.info?.("Shroud reveals cleared.");
          }
        } catch (e) {
          console.error("[FabulaConfigUI] reset failed:", e);
          ui.notifications?.error?.("Reset failed — see console.");
        }
      });
    }

    // -----------------------------
    // Bind tabs + move Save button
    // -----------------------------
    const bindRes = bindTabs(app, root);
    const saveRes = moveSaveToBottom(root);

    // Open our MAIN tab
    try { app?.activateTab?.(FABULA_TAB_ID); } catch {}

    const ok = !!root.querySelector(`a.item[data-tab="${FABULA_TAB_ID}"]`) && !!root.querySelector(`.tab[data-tab="${FABULA_TAB_ID}"]`);
    log("Injected.", { ok, scene: scene?.name, bindRes, saveRes });

    return { ok, bindRes, saveRes };
  }

  // -----------------------------
  // Hook
  // -----------------------------
  Hooks.once("ready", () => {
    log("READY: Fabula Configuration UI loaded.");
    Hooks.on("renderSceneConfig", (app, html) => {
      const res = inject(app, html);
      if (DEBUG) log("renderSceneConfig ->", res);
    });

    // Optional tiny API (handy later)
    window.oni = window.oni || {};
    window.oni.FabulaConfig = {
      MODULE_ID,
      DUNGEON_ROOT_KEY,
      FABULA_ROOT_KEY,
      GENERAL_KEY,
      CAMERA_FOLLOW_KEY,
      // `where` = { tile } or { point }: a Fabula Area (painted Region) at that
      // spot overrides the scene's fields — see dp-regions.js. Without it this
      // is the plain scene config, exactly as before.
      readDungeon(scene = canvas.scene, where = null) {
        const data = readDungeonData(scene);
        return where ? (globalThis.DungeonPathing?.Areas?.overlay?.(scene, data, where) ?? data) : data;
      },
      readGeneral(scene = canvas.scene) {
        const fabula = readFabulaData(scene);
        let mode = safeGet(fabula, `${GENERAL_KEY}.${SCENE_MODE_KEY}`, null);
        if (!mode || !["none", "exploration", "dungeon", "camp", "title", "conflict", "theatre", "gacha", "stealth", "minigame"].includes(mode)) {
          const legacy = safeGet(fabula, `${GENERAL_KEY}.${CAMERA_FOLLOW_KEY}`, false);
          mode = normalizeBoolean(legacy, false) ? "exploration" : "none";
        }
        return {
          sceneMode: mode,
          // backward-compat alias
          [CAMERA_FOLLOW_KEY]: (mode === "exploration")
        };
      },
      readSceneNetwork(scene = canvas.scene) {
        const fabula = readFabulaData(scene);
        return normalizeSceneNetwork(fabula?.[SCENE_NET_KEY]);
      }
    };
  });
})();
