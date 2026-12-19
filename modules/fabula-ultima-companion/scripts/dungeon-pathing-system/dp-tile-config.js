// ============================================================================
// Dungeon Pathing System — Tile Configuration Tab
//
// ARCHITECTURE NOTE — hook registration order
// ============================================
// event-configUI.js (module.json line 180) is an IIFE that registers its
// renderTileConfig hook immediately at script-load time.
// If we used Hooks.once("ready", ...) here (line 128), our hook would be
// registered *after* event-configUI's, so event-configUI would fire first
// and never see the fabulaPanel.
//
// Solution: we are also an IIFE, and we load at line 128 — before line 180 —
// so our renderTileConfig hook is registered first and fires first.
//
// Tab visibility is managed manually — the panel does NOT use class="tab"
// so Foundry's Tabs system never touches it.  We register a click handler on
// the Fabula button BEFORE calling bindTabs() so stopImmediatePropagation()
// prevents Foundry from trying (and failing) to activate a non-.tab panel.
//
// SUB-TABS ARCHITECTURE
// =====================
// The Fabula panel contains a secondary nav (data-oni-fabula-sub-nav="1") and
// a content container (data-oni-fabula-sub-content="1").  Each system injects:
//   • one <a class="item" data-sub-tab="…"> button into the sub-nav
//   • one <div class="oni-fabula-sub-panel" data-sub-tab="…"> into sub-content
// The click delegation handler (set up here, on the sub-nav element) handles
// ALL sub-tab buttons, including those added later by event / treasure / journal.
//
// TRIGGERS BLANK BUG FIX
// ======================
// When the Fabula tab is clicked we must only strip .active from TOP-LEVEL
// tab panels (direct children of sheetBody), NOT from sub-tab panels inside
// the Triggers outer tab.  Using [...sheetBody.children].filter(…) instead of
// sheetBody.querySelectorAll(".tab") prevents that corruption.
//
// Per-tile flag stored at:
//   flags.fabula-ultima-companion.dungeonPathing.persistAfterTrigger
// ============================================================================
(() => {
  const GLOBAL_KEY  = "oni.DungeonTileConfig";
  if (window[GLOBAL_KEY]?.installed) return;
  window[GLOBAL_KEY] = { installed: true };

  const DP          = globalThis.DungeonPathing ??= {};
  const MODULE_ID   = "fabula-ultima-companion";
  const TAG         = "[DungeonPathing][TileConfig]";
  const STYLE_ID    = "oni-fabula-tile-config-style";
  const MARKER_ATTR = "data-oni-fabula-config";
  const TAB_ID      = "oni-fabula-config";

  // ── Debug flag ─────────────────────────────────────────────────
  const DEBUG = false;
  const dbg  = (...a) => DEBUG && console.log(TAG, ...a);
  const warn = (...a) => console.warn(TAG, ...a);
  // v12 has no foundry.utils.escapeHTML (v13+) — calling it threw and blanked
  // the whole Fabula tab. Keep typed values inert in markup.
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);


  // ── CSS ────────────────────────────────────────────────────────
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      /* Flex-wrap outer nav so tabs never overflow the window */
      [data-oni-fabula-config="1"] nav.sheet-tabs {
        display: flex;
        flex-wrap: wrap;
        row-gap: 4px;
        column-gap: 8px;
        align-items: center;
      }
      [data-oni-fabula-config="1"] nav.sheet-tabs .item {
        flex: 0 0 auto;
        white-space: nowrap;
      }

      /* ── Sub-nav (secondary tab bar inside Fabula panel) ── */
      .oni-fabula-sub-nav {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 4px;
        padding: 6px 8px 0;
        margin-bottom: 1px;
        border-bottom: 1px solid var(--color-border-light-primary, rgba(153,153,153,0.3));
        list-style: none;
      }
      .oni-fabula-sub-nav .item {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 12px 5px;
        font-size: 12px;
        font-weight: 600;
        border-radius: 4px 4px 0 0;
        border: 1px solid transparent;
        border-bottom: none;
        cursor: pointer;
        opacity: 0.65;
        color: inherit;
        text-decoration: none;
        white-space: nowrap;
        transition: opacity 0.1s;
        position: relative;
        bottom: -1px;
      }
      .oni-fabula-sub-nav .item:hover {
        opacity: 0.9;
      }
      .oni-fabula-sub-nav .item.active {
        opacity: 1;
        border-color: var(--color-border-light-primary, rgba(153,153,153,0.3));
        background: var(--color-bg, rgba(0,0,0,0.04));
      }

      /* ── Sub-panels ── */
      .oni-fabula-sub-content {
        padding: 0;
      }
      .oni-fabula-sub-panel {
        padding: 10px 8px;
      }

      /* ── Legacy section styles (kept for non-subTab fallback) ── */
      .oni-fabula-section { padding: 10px 8px; }
      .oni-fabula-section h3 { margin: 10px 0 6px; font-size: 1rem; }
      .oni-fabula-section h3:first-child { margin-top: 0; }
      .oni-fabula-section .form-group { margin-bottom: 10px; }
      .oni-fabula-section-divider { margin: 4px 8px 0; border-color: rgba(255,255,255,0.15); }
      .oni-fabula-section-header  { margin: 0 8px 6px; font-size: 1rem; }

      .oni-dp-tile-info {
        font-family: monospace;
        font-size: 12px;
        padding: 4px 6px;
        background: rgba(0,0,0,0.12);
        border-radius: 4px;
        border: 1px solid rgba(255,255,255,0.1);
        opacity: .85;
        width: 100%;
      }

      /* ── Fixed battle enemy chips ── */
      /* Core's "form .form-group > *" (flex: 3) outranks a bare class — match its specificity. */
      form .form-group > .oni-dp-fixed-enc-preview {
        flex: 0 0 100%;
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 4px 0 2px;
      }
      .oni-dp-fe-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 4px 2px 2px;
        font-size: 12px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(0,0,0,0.15);
      }
      .oni-dp-fe-icon {
        width: 20px;
        height: 20px;
        border: none;
        border-radius: 50%;
        object-fit: cover;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        background: rgba(0,0,0,0.25);
      }
      .oni-dp-fe-chip.is-random     { border-style: dashed; }
      .oni-dp-fe-chip.is-missing    { border-color: #c0392b; background: rgba(192,57,43,0.18); }
      .oni-dp-fe-chip.is-ambiguous  { border-color: #d68910; }
      .oni-dp-fe-remove { opacity: .55; padding: 0 2px; cursor: pointer; }
      .oni-dp-fe-remove:hover { opacity: 1; }
      .oni-dp-fe-dragover { outline: 2px dashed rgba(255,200,80,0.7); outline-offset: 2px; border-radius: 4px; }
    `;
    document.head.appendChild(s);
  }

  // ── Helpers ────────────────────────────────────────────────────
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
      if (!tabs) return;
      if (Array.isArray(tabs)) tabs.forEach(t => t?.bind?.(root));
      else Object.values(tabs).forEach(t => t?.bind?.(root));
    } catch {}
  }

  function resizeTileConfigForTabs(app) {
    // Only adjust HEIGHT — changing width triggers a full Foundry re-render
    // which fires renderTileConfig again with a fresh DOM (breaking markers).
    try {
      app.setPosition({ height: "auto" });
      dbg("resizeTileConfigForTabs — height:auto applied");
    } catch (e) {
      warn("resizeTileConfigForTabs failed:", e);
    }
  }

  // ── Main injection ─────────────────────────────────────────────
  Hooks.on("renderTileConfig", async (app, html) => {
    try {
      dbg("── renderTileConfig fired ──", {
        appId:  app?.appId,
        tileId: app?.document?.id ?? app?.object?.id,
      });

      ensureStyle();

      const root = getRoot(html, app);
      if (!root) { warn("No root found."); return; }

      dbg("root element", {
        tag:         root.tagName,
        id:          root.id,
        className:   root.className,
        alreadyDone: root.hasAttribute(MARKER_ATTR),
      });

      if (root.hasAttribute(MARKER_ATTR)) { dbg("Already injected; skipping."); return; }
      root.setAttribute(MARKER_ATTR, "1");

      const tileDoc   = app?.document ?? app?.object;
      const tabsNav   = root.querySelector("nav.sheet-tabs");
      // Locate where native tab panels actually live — some apps (e.g. Monks Active Tiles)
      // do not wrap panels in a .sheet-body div, so we walk up from the first .tab panel.
      const firstNativeTab = root.querySelector(".tab[data-tab]");
      const sheetBody = firstNativeTab?.parentElement
        ?? root.querySelector(".sheet-body")
        ?? root.querySelector(".window-content form");

      dbg("DOM query results", {
        tabsNavFound:   !!tabsNav,
        sheetBodyFound: !!sheetBody,
        sheetBodyTag:   sheetBody?.tagName,
        sheetBodyClass: sheetBody?.className,
        existingNavItems: tabsNav
          ? [...tabsNav.querySelectorAll(".item")].map(i => i.dataset.tab || i.textContent.trim()).join(" | ")
          : "(nav not found)",
        existingTabPanels: sheetBody
          ? [...sheetBody.querySelectorAll("[data-tab]")].map(p => p.dataset.tab).join(", ")
          : "(sheetBody not found)",
      });

      if (!tabsNav || !sheetBody) {
        warn("Missing tabsNav or sheetBody — aborting injection.");
        return;
      }

      // ── Outer tab button ────────────────────────────────────────
      const tabButton = document.createElement("a");
      tabButton.className = "item";
      tabButton.dataset.tab = TAB_ID;
      tabButton.innerHTML = `<i class="fas fa-book-open"></i> Fabula Configuration`;
      tabsNav.appendChild(tabButton);

      dbg("Tab button appended to nav", {
        navItemsAfter: [...tabsNav.querySelectorAll(".item")].map(i => i.dataset.tab || i.textContent.trim()).join(" | "),
      });

      // ── Outer tab panel ─────────────────────────────────────────
      // Does NOT have class="tab" — Foundry's Tabs system must not touch it.
      // data-oni-fabula-panel distinguishes the PANEL from the nav button;
      // both share data-tab="oni-fabula-config" but only the panel has this attr.
      // Other scripts (event/treasure/journal) query [data-oni-fabula-panel="1"]
      // instead of [data-tab="oni-fabula-config"] to avoid matching the nav button.
      const tabPanel = document.createElement("div");
      tabPanel.dataset.tab = TAB_ID;
      tabPanel.setAttribute("data-oni-fabula-panel", "1");
      tabPanel.style.display = "none";

      // ── Sub-nav (secondary tab bar) ─────────────────────────────
      // Other scripts append their own <a class="item" data-sub-tab="…"> here.
      // The click delegation handler (below) fires for all of them.
      const subNav = document.createElement("nav");
      subNav.className = "oni-fabula-sub-nav";
      subNav.setAttribute("data-oni-fabula-sub-nav", "1");

      const dungeonBtn = document.createElement("a");
      dungeonBtn.className = "item active";
      dungeonBtn.dataset.subTab = "dungeon";
      dungeonBtn.innerHTML = `<i class="fas fa-dungeon"></i> Dungeon`;
      subNav.appendChild(dungeonBtn);

      // ── Sub-content container ───────────────────────────────────
      // Other scripts append their own .oni-fabula-sub-panel here.
      const subContent = document.createElement("div");
      subContent.className = "oni-fabula-sub-content";
      subContent.setAttribute("data-oni-fabula-sub-content", "1");

      // ── Dungeon sub-panel ───────────────────────────────────────
      const dungeonSubPanel = document.createElement("div");
      dungeonSubPanel.className = "oni-fabula-sub-panel";
      dungeonSubPanel.dataset.subTab = "dungeon";
      // Dungeon is the first tab — shown by default

      const scene       = tileDoc?.parent ?? null;
      const tileId      = tileDoc?.id ?? null;
      const pathingKey  = DP.PATHING_ROOT_KEY ?? "dungeonPathing";
      const persistFlag       = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.persistAfterTrigger`) ?? false;
      const usableFlag        = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.usable`) ?? false;
      const rawFogMode        = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.fogMode`) ?? "";
      const legacyFogFlag     = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.fog`);
      const skipConfirmFlag   = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skipConfirm`) ?? false;
      const disableGoBackFlag = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.disableGoBack`) ?? false;
      const blockGoBackFlag   = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.blockGoBack`)   ?? false;
      const resetOnRestFlag   = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.resetOnRest`)   ?? false;
      const resetOnRest       = resetOnRestFlag === true || resetOnRestFlag === "true";
      const initialType     = (scene && tileId) ? (DP.TileState?.getInitialType(scene, tileId) ?? "") : "";
      const currentType     = (scene && tileId) ? (DP.TileState?.getCurrentType(scene, tileId) ?? "") : "";
      const visitedTile     = (scene && tileId) ? (DP.TileState?.isVisited(scene, tileId) ?? false) : false;
      const persists        = persistFlag       === true || persistFlag       === "true";
      const blankAfterUseFlag = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.blankAfterUse`) ?? false;
      const blankAfterUse   = blankAfterUseFlag === true || blankAfterUseFlag === "true";
      const usable          = usableFlag        === true || usableFlag        === "true";
      // fogMode with backward compat for old boolean fog flag (treated as shroud)
      const fogMode         = rawFogMode || ((legacyFogFlag === true || legacyFogFlag === "true") ? "shroud" : "");
      const isShroudRevealed = (fogMode === "shroud" && scene && tileId)
        ? !!(DP.TileState?.isFogRevealed?.(scene, tileId))
        : false;
      const skipConfirm     = skipConfirmFlag   === true || skipConfirmFlag   === "true";
      const disableGoBack   = disableGoBackFlag === true || disableGoBackFlag === "true";
      const blockGoBack     = blockGoBackFlag   === true || blockGoBackFlag   === "true";

      const forceMoveDir   = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.forceMoveDirection`) ?? "";
      const forceMoveSteps = Math.max(1, Number(tileDoc?.getFlag(MODULE_ID, `${pathingKey}.forceMoveSteps`) ?? 1));
      const vertigoMovesRaw = Number(tileDoc?.getFlag(MODULE_ID, `${pathingKey}.vertigoMoves`));
      const vertigoMoves    = (Number.isFinite(vertigoMovesRaw) && vertigoMovesRaw > 0)
        ? Math.floor(vertigoMovesRaw)
        : (DP.UI?.VERTIGO?.DEFAULT_MOVES ?? 5);

      // ── Check Gate config ───────────────────────────────────────────────────
      const cgKey         = `${pathingKey}.checkGate`;
      const cgEnabled     = (() => { const v = tileDoc?.getFlag(MODULE_ID, `${cgKey}.enabled`); return v === true || v === "true"; })();
      const cgMode        = tileDoc?.getFlag(MODULE_ID, `${cgKey}.mode`)        ?? "group";
      const cgLeaderMode  = tileDoc?.getFlag(MODULE_ID, `${cgKey}.leaderMode`)  ?? "players_choose";
      const cgAttrA       = tileDoc?.getFlag(MODULE_ID, `${cgKey}.attrA`)       ?? "DEX";
      const cgAttrB       = tileDoc?.getFlag(MODULE_ID, `${cgKey}.attrB`)       ?? "MIG";
      const cgDl          = Math.max(1, Number(tileDoc?.getFlag(MODULE_ID, `${cgKey}.dl`) ?? 10));
      const cgTriggerOn   = tileDoc?.getFlag(MODULE_ID, `${cgKey}.triggerOn`)   ?? "failure";
      const cgLabel       = tileDoc?.getFlag(MODULE_ID, `${cgKey}.label`)       ?? "";

      // Fast Travel: auto | always | never (rules live in dp-fast-travel.js)
      const ftMode    = DP.FastTravel?.fastTravelMode?.(tileDoc) ?? "auto";
      const ftAutoOn  = (scene && tileDoc) ? (DP.FastTravel?.isAutoLandmark?.(scene, tileDoc) ?? false) : false;
      const ftOpt = (v, label) => `<option value="${v}" ${ftMode === v ? "selected" : ""}>${label}</option>`;

      // Place badge: "" (off) | "on" | "afterVisit" (drawn by dp-place-badge.js)
      const pbMode = DP.PlaceBadge?.modeOf?.(tileDoc) ?? "";
      const pbOpt  = (v, label) => `<option value="${v}" ${pbMode === v ? "selected" : ""}>${label}</option>`;

      // World-map Travel tile threat — blank = the scene's Threat Level
      const travelThreat = tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.travelThreat`) ?? "";
      const clearedSwitch = tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.clearedSwitch`) ?? "";
      const expireSwitch = String(tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.expireSwitch`) ?? "");
      const storyBattleRaw = tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.storyBattle`);
      const storyBattle = storyBattleRaw === true || storyBattleRaw === "true";
      // Fixed battle: Encounter-row syntax ("Goblin, Goblin, Random"), read GM-side
      // by dp-random-battle.js readFixed().
      const fixedEncounter     = String(tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.fixedEncounter`) ?? "");
      const fixedEngagement    = String(tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.fixedEngagement`) ?? "");
      const fixedVictorySwitch = String(tileDoc?.getFlag?.(MODULE_ID, `${pathingKey}.fixedVictorySwitch`) ?? "");
      const engOpt = (v, label) =>
        `<option value="${v}" ${fixedEngagement === v ? "selected" : ""}>${label}</option>`;
      const threatOpt = (v, label) =>
        `<option value="${v}" ${travelThreat === v ? "selected" : ""}>${label}</option>`;

      dbg("Tile flags read", { persistFlag, skipConfirmFlag, initialType, currentType, visitedTile, ftMode, ftAutoOn, fogMode, isShroudRevealed });

      // Build shroud state section HTML separately to avoid deeply nested template literals
      const shroudStateHtml = (() => {
        if (fogMode !== "shroud") return "";
        const stateText = isShroudRevealed ? "✓ Revealed" : "○ Concealed";
        const stateNote = isShroudRevealed
          ? "The shroud has been lifted — this tile is permanently visible to the party."
          : "The shroud is intact — reveals permanently when the party stands adjacent.";
        const resetRow = (isShroudRevealed && game.user?.isGM)
          ? `<div class="form-group" data-oni-shroud-reset-group="1">
               <label></label>
               <div class="form-fields">
                 <button type="button" data-oni-reset-shroud-tile="1" style="cursor:pointer;">
                   <i class="fas fa-eye-slash"></i> Reset Shroud
                 </button>
               </div>
               <p class="notes">Restores the shroud on this tile. Use when preparing for a new group.</p>
             </div>`
          : "";
        return `
          <div class="form-group" data-oni-shroud-state-group="1">
            <label>Shroud State</label>
            <div class="form-fields">
              <input class="oni-dp-tile-info" type="text" readonly
                     value="${stateText}" data-oni-shroud-state-input="1" />
            </div>
            <p class="notes" data-oni-shroud-state-note="1">${stateNote}</p>
          </div>
          ${resetRow}`;
      })();

      dungeonSubPanel.innerHTML = `
        <h3 style="margin: 0 0 6px;"><i class="fas fa-cog"></i> Behavior</h3>

        <div class="form-group">
          <label>Reset on rest</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.resetOnRest"
                   data-dtype="Boolean"
                   ${resetOnRest ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, this tile is restored to its initial state (type +
            texture) whenever the party rests, so a consumed event can trigger
            again on the next expedition.
          </p>
        </div>

        <div class="form-group">
          <label>Persist after trigger</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.persistAfterTrigger"
                   data-dtype="Boolean"
                   ${persists ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, this tile stays active after its event fires and will not be blanked out.
            Use for persistent locations like camp sites or recurring encounters.
          </p>
        </div>

        <div class="form-group">
          <label>Blank after use</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.blankAfterUse"
                   data-dtype="Boolean"
                   ${blankAfterUse ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, this tile turns blank once its event has played, even if
            its type normally stays (like an Event tile). For one-time side events.
            A doorway on the tile still works afterwards. Persist after trigger wins
            if both are checked.
          </p>
        </div>

        <div class="form-group">
          <label>Skip Confirm</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.skipConfirm"
                   data-dtype="Boolean"
                   ${skipConfirm ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, landing on this tile skips the confirmation dialog and triggers the tile event immediately.
          </p>
        </div>

        <div class="form-group">
          <label>Usable</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.usable"
                   data-dtype="Boolean"
                   ${usable ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, landing on this tile shows an extra <b>Use</b> button in the confirmation
            panel. Pressing <b>Use</b> triggers the tile's event. Pressing <b>Confirm</b> lands
            without triggering it, letting the player choose when to act.
          </p>
        </div>

        <div class="form-group">
          <label>Concealment</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.fogMode" data-dtype="String">
              <option value=""          ${!fogMode                  ? "selected" : ""}>— None —</option>
              <option value="fog"       ${fogMode === "fog"         ? "selected" : ""}>Fog — lifts when adjacent, returns when party moves away</option>
              <option value="shroud"    ${fogMode === "shroud"      ? "selected" : ""}>Shroud — lifts once when adjacent, revealed forever</option>
              <option value="invisible" ${fogMode === "invisible"   ? "selected" : ""}>Invisible — tile and path hidden until adjacent, re-hides when party moves away</option>
            </select>
          </div>
          <p class="notes">
            <b>Fog</b>: The tile is veiled by drifting mist. Players see it clearly while
            the party stands adjacent — but the mist rolls back in the moment they move away.<br>
            <b>Shroud</b>: The tile is hidden beneath a permanent veil. Once the party steps
            adjacent, the shroud parts and the tile is revealed forever.<br>
            <b>Invisible</b>: The tile and the path lines leading to it vanish completely.
            They fade in when the party is adjacent and fade out again when the party moves away.
          </p>
        </div>

        ${shroudStateHtml}

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-undo"></i> Undo</h3>

        <div class="form-group">
          <label>Disable</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.disableGoBack"
                   data-dtype="Boolean"
                   ${disableGoBack ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, the <b>Go Back</b> button is hidden when the token lands on <b>this</b> tile.
          </p>
        </div>

        <div class="form-group">
          <label>Block</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${pathingKey}.blockGoBack"
                   data-dtype="Boolean"
                   ${blockGoBack ? "checked" : ""} />
          </div>
          <p class="notes">
            When checked, the <b>Go Back</b> button is hidden on whatever tile the token moves to
            <b>from</b> this tile — because going back would land on this tile.
            Use on Force Move tiles to prevent undoing the push.
          </p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-map-marked-alt"></i> Fast Travel</h3>

        <div class="form-group">
          <label>Destination</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.fastTravelMode">
              ${ftOpt("auto",   `Auto (${ftAutoOn ? "yes" : "no"} for this tile)`)}
              ${ftOpt("always", "Always")}
              ${ftOpt("never",  "Never")}
            </select>
          </div>
          <p class="notes">
            A visited destination appears in Fast Travel. <b>Auto</b>: Camp, Event, Story,
            Final Story, and any tile with a working teleporter (door / exit / warp).
          </p>
        </div>

        <div class="form-group">
          <label>Place badge</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.placeBadge" data-dtype="String">
              ${pbOpt("", "Off")}
              ${pbOpt("on", "On")}
              ${pbOpt("afterVisit", "After visit")}
            </select>
          </div>
          <p class="notes">
            Marks this tile as a <b>place</b> the party can come back to: a pin + LOCATION under the tile;
            in Helper / Scan the place name once visited (???? before). Needs a working teleporter to
            another scene. <b>After visit</b>: no badge until the party has gone through this tile (surprise doors).
            Event, Story, Final Story and Settlement presets come with <b>On</b>.
          </p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-seedling"></i> Terrarium</h3>
        ${(() => {
          const rule   = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.terrariumRule`) ?? "";
          const placed = DP.TileState?.terrariumOf?.(tileDoc) ?? null;
          const opt = (v, label) => `<option value="${v}" ${rule === v ? "selected" : ""}>${label}</option>`;
          const placedNote = placed
            ? `<p class="notes"><b>Now:</b> ${foundry.utils.escapeHTML?.(placed.by || "Someone") ?? placed.by} placed a
               ${DP.TerrariumRules?.typeLabel?.(placed.kind) ?? placed.kind} here. A dungeon reset (or a new day, if
               this tile resets on rest) puts the original back.</p>`
            : "";
          return `
        <div class="form-group">
          <label>Can be changed</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.terrariumRule" data-dtype="String">
              ${opt("", "Default")}
              ${opt("lock", "Always lock")}
              ${opt("allow", "Always allow")}
            </select>
          </div>
          <p class="notes">
            Whether a Terrarium may change this tile. <b>Default</b> locks Doors, teleporters,
            Story, Event, Travel, Camp, Fishing and Settlement tiles, and authored fights.
            Use <b>Always lock</b> for a puzzle tile.
          </p>
          ${placedNote}
        </div>`;
        })()}

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-route"></i> Travel</h3>

        <div class="form-group">
          <label>Threat</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.travelThreat" data-dtype="String">
              ${threatOpt("", "— Scene default —")}
              ${threatOpt("minimal", "Minimal — d6")}
              ${threatOpt("low", "Low — d8")}
              ${threatOpt("medium", "Medium — d10")}
              ${threatOpt("high", "High — d12")}
              ${threatOpt("very_high", "Very High — d20")}
            </select>
          </div>
          <p class="notes">
            Only used by <b>Travel</b> tiles: the die rolled for the travel day spent on this tile.
            6+ is a danger, 1 a discovery. Blank uses the Fabula Area painted under the tile,
            else the scene's Threat Level (Dungeon Configuration → Travel).
          </p>
        </div>

        <div class="form-group">
          <label>Cleared when switch</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.clearedSwitch"
                   value="${esc(clearedSwitch)}" placeholder="e.g. Wyrmwood Cleared" />
          </div>
          <p class="notes">
            World maps: once this Event System switch is ON, the tile shows a <b>✓ Cleared</b> stamp —
            e.g. on a dungeon entrance after its boss falls. Blank = never.
          </p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-skull-crossbones"></i> Battle</h3>
        <p class="notes" style="margin: 0 0 8px; font-style: italic;">
          Random Battle tiles only. Name the tile with "Battle" (e.g. "Event Battle Tile") so it
          reads as a battle tile whatever its graphic.
        </p>

        <div class="form-group">
          <label>Fixed enemies</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.fixedEncounter" data-oni-fixed-enc="1"
                   value="${esc(fixedEncounter)}" placeholder="Drop actors here, or type: Goblin, Goblin, Random" />
          </div>
          <div class="oni-dp-fixed-enc-preview" data-oni-fixed-enc-preview="1"></div>
          <p class="notes">
            When set, this tile is a <b>fixed battle</b>: it ALWAYS fights exactly this group — no encounter
            roll, no Encounter table, and the encounter rate is left alone. Same syntax as an Encounter
            table row: actor names separated by commas, one enemy each; <b>Random</b> draws from the
            Enemies table (Fabula Area, else the scene). Drag actors from the sidebar onto the field to add them.
          </p>
        </div>

        <div class="form-group">
          <label>Engagement</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.fixedEngagement" data-dtype="String">
              ${engOpt("", "— Roll as usual —")}
              ${engOpt("normal", "Normal")}
              ${engOpt("advantage", "Advantage — the party gets a Free Round")}
              ${engOpt("ambush", "Ambush — the enemies get a Free Round")}
            </select>
          </div>
          <p class="notes">Fixed battles only. Blank rolls the Current Game's ambush / advantage odds.</p>
        </div>

        <div class="form-group">
          <label>Victory turns ON</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.fixedVictorySwitch"
                   value="${esc(fixedVictorySwitch)}" placeholder="e.g. Bridge Guard Defeated" />
          </div>
          <p class="notes">
            Fixed battles only. Winning turns this Event System switch ON, and while it is ON the tile no
            longer fights — a one-time battle. Put the same name in <b>Cleared when switch</b> to stamp
            the tile ✓ Cleared. Blank = it fights on every landing.
          </p>
        </div>

        <div class="form-group">
          <label>Expire when switch is ON</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.expireSwitch"
                   value="${esc(expireSwitch)}" placeholder="e.g. Rakshasa Defeated" />
          </div>
          <p class="notes">
            Story / Final Story tiles only. The tile greys out when this Event System switch turns ON
            instead of on landing (e.g. a boss the party can still walk away from). Blank = on landing.
          </p>
        </div>

        <div class="form-group">
          <label>Story battle</label>
          <div class="form-fields">
            <input type="checkbox" name="flags.${MODULE_ID}.${pathingKey}.storyBattle"
                   data-dtype="Boolean" ${storyBattle ? "checked" : ""} />
          </div>
          <p class="notes">
            This fight ALWAYS happens (no encounter roll) and opens the <b>Battle Prompt</b> so the GM
            sets it up by hand — e.g. a story boss. Overrides Fixed enemies' auto-launch.
          </p>
        </div>

        ${(() => {
          // Skill Check (dp-skill-check.js). A dungeon tile can pin one preset;
          // a tile on a THEATRE scene can be a preset (a hidden event "slate").
          const SC = DP.SkillCheck;
          const isTheatre = scene?.flags?.[MODULE_ID]?.oniFabula?.general?.sceneMode === "theatre";
          if (isTheatre) {
            const slate = (v => v === true || v === "true")(tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skillCheckSlate`));
            const expRaw = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skillCheckExp`);
            const exp = Number.isFinite(Number(expRaw)) && expRaw !== "" && expRaw != null ? Number(expRaw) : 1;
            const passOnly = (v => v === true || v === "true")(tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skillCheckPassOnly`));
            const expPassRaw = tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skillCheckExpPass`);
            const expPass = Number.isFinite(Number(expPassRaw)) && expPassRaw !== "" && expPassRaw != null ? Number(expPassRaw) : "";
            return `
        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-dice"></i> Skill Check preset</h3>
        <div class="form-group">
          <label>Use as a preset</label>
          <div class="form-fields">
            <input type="checkbox" name="flags.${MODULE_ID}.${pathingKey}.skillCheckSlate" data-dtype="Boolean" ${slate ? "checked" : ""} />
          </div>
          <p class="notes">
            This tile's event (Events tab) becomes a Skill Check preset for every dungeon map that lists this
            theatre scene. Keep the tile <b>hidden</b>; its name (Monk's tab) is the preset's title. Build it as:
            text → <b>Run Check</b> → what happens under Success / Failure. The trip, the EXP and clearing the
            tile are added for you.
          </p>
        </div>
        <div class="form-group">
          <label>EXP</label>
          <div class="form-fields">
            <input type="number" name="flags.${MODULE_ID}.${pathingKey}.skillCheckExp" data-dtype="Number" min="0" max="9" value="${exp}" />
            <label style="flex:2"><input type="checkbox" name="flags.${MODULE_ID}.${pathingKey}.skillCheckPassOnly" data-dtype="Boolean" ${passOnly ? "checked" : ""} /> only on a pass</label>
            <label style="flex:2">on a pass <input type="number" name="flags.${MODULE_ID}.${pathingKey}.skillCheckExpPass" min="0" max="9" placeholder="same" value="${expPass}" style="width:4em" /></label>
          </div>
          <p class="notes">Given to the whole party when the event finishes. Default: 1, pass or fail. "On a pass" gives a different amount when the last check passed (leave it empty for the same).</p>
        </div>
        ${(() => {
          // Stage (where it plays) + Event map + Library tags (dp-skill-check.js header).
          const flag = (k) => tileDoc?.getFlag(MODULE_ID, `${pathingKey}.${k}`);
          const stage = ["board", "eventMap"].includes(flag("skillCheckStage")) ? flag("skillCheckStage") : "";
          const stageScene = String(flag("skillCheckStageScene") ?? "");
          const ex = flag("skillCheckEntryX"), ey = flag("skillCheckEntryY");
          const tags = String(flag("skillCheckLibraryTags") ?? "");
          const rows = window.oni?.EventSystem?.Core?.readEventData?.(tileDoc)?.eventRows ?? [];
          const kinds = (SC?.mapRowKinds?.(rows) ?? []).map(t => window.oni?.EventSystem?.EventRegistry?.peek?.(t)?.label ?? t);
          const mode = (s) => s.flags?.[MODULE_ID]?.oniFabula?.general?.sceneMode ?? "";
          const maps = (game.scenes?.contents ?? [])
            .filter(s => s.id !== scene?.id && !["theatre", "dungeon", "conflict", "title", "gacha"].includes(mode(s)))
            .sort((a, b) => (mode(b) === "exploration") - (mode(a) === "exploration") || a.name.localeCompare(b.name));
          const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${l}</option>`;
          const em = stage === "eventMap" ? "" : `style="display:none"`;
          return `
        <div class="form-group">
          <label>Stage</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.skillCheckStage" data-dtype="String" data-oni-scx-stage="1">
              ${opt("", "Theatre (default)", stage)}${opt("board", "On the board", stage)}${opt("eventMap", "Event map", stage)}
            </select>
          </div>
          <p class="notes">
            Where the event plays. <b>Theatre</b>: this theatre scene (the default when nothing is set).
            <b>On the board</b>: no trip, it plays over the dungeon map the party is on; only for events with no map rows.
            <b>Event map</b>: the table travels to the scene below and the party walks on it, the camera following; players
            only roll and choose. Nothing is added to the world: the party is put there for the event and taken away after.
          </p>
          <p class="notes" data-oni-scx-lint="1" style="color:#8a2416;${stage === "board" && kinds.length && !(v => v === true || v === "true")(flag("skillCheckPinnedOnly")) ? "" : "display:none"}">
            ⚠ This event uses <b>${esc(kinds.join(", "))}</b>, which needs a map. On the board it would have nowhere to
            point, so it plays in the theatre instead.
          </p>
        </div>
        <div class="form-group" data-oni-scx-em="1" ${em}>
          <label>Event map</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.skillCheckStageScene" data-dtype="String">
              ${opt("", "— pick a scene —", stageScene)}${maps.map(s => opt(s.id, esc(s.name) + (mode(s) === "exploration" ? "" : ` (${esc(mode(s) || "no mode")})`), stageScene)).join("")}
              ${stageScene && !maps.some(s => s.id === stageScene) ? opt(esc(stageScene), "(missing scene)", stageScene) : ""}
            </select>
          </div>
          <p class="notes">
            Any map art, set up as an <b>Exploration</b> scene (camera follow, walk art) with Fast Travel off and no tokens of
            its own. The rows' map positions (Camera Pan, Move Token, Jump To…) are read on this scene.
          </p>
        </div>
        <div class="form-group" data-oni-scx-em="1" ${em}>
          <label>Entry point</label>
          <div class="form-fields">
            <input type="number" name="flags.${MODULE_ID}.${pathingKey}.skillCheckEntryX" data-dtype="Number" step="1" placeholder="x" value="${ex ?? ""}" />
            <input type="number" name="flags.${MODULE_ID}.${pathingKey}.skillCheckEntryY" data-dtype="Number" step="1" placeholder="y" value="${ey ?? ""}" />
          </div>
          <p class="notes">Where the party stands when the scene fades in, in canvas pixels as Move Token uses them. Blank = the middle of the map.</p>
        </div>
        ${(() => {
          // Linked series (dp-skill-check.js header): Series + Part + Unlock, Pinned tiles only.
          const series = String(flag("skillCheckSeries") ?? "");
          const part = Math.min(9, Math.max(1, Math.round(Number(flag("skillCheckPart")) || 1)));
          const unlock = flag("skillCheckUnlock") === "pass" ? "pass" : "played";
          const pinnedOnly = (v => v === true || v === "true")(flag("skillCheckPinnedOnly"));
          let problems = [];
          try {
            const me = SC?.readSlate?.(tileDoc, scene);
            const all = SC?.presetsOn?.(scene) ?? [];
            if (me) problems = SC.seriesProblems(me, all);
            if (pinnedOnly && !(game.scenes?.contents ?? []).some(s => (s.tiles ?? []).some(t => t.getFlag?.(MODULE_ID, `${pathingKey}.skillCheckPreset`) === tileDoc?.id))) {
              problems.push("no dungeon tile is pinned to it yet, so it shows nowhere");
            }
          } catch (_) {}
          return `
        <div class="form-group">
          <label>Series</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.skillCheckSeries" data-dtype="String" value="${esc(series)}" placeholder="e.g. Hoard Coin (blank = a one-off)" style="flex:3" />
            <label style="flex:0 0 auto">part</label>
            <input type="number" name="flags.${MODULE_ID}.${pathingKey}.skillCheckPart" data-dtype="Number" min="1" max="9" step="1" value="${part}" style="flex:0 0 52px" />
          </div>
          <p class="notes">
            Presets with the same Series name are parts of one story. A part stays <b>locked</b> in the GM's list until the
            part before it has been played on this save; the next part then comes preselected, tagged <b>Continues</b>.
            Each save slot keeps its own progress.
          </p>
        </div>
        <div class="form-group">
          <label>Unlocks when part before</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.skillCheckUnlock" data-dtype="String">
              ${opt("played", "has played (pass or fail)", unlock)}${opt("pass", "has played with a Pass", unlock)}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>Pinned tiles only</label>
          <div class="form-fields">
            <input type="checkbox" name="flags.${MODULE_ID}.${pathingKey}.skillCheckPinnedOnly" data-dtype="Boolean" ${pinnedOnly ? "checked" : ""} />
          </div>
          <p class="notes">On: offered only on dungeon tiles whose <b>Skill Check preset</b> pins it, nowhere else. For events that move tokens to set points on one map.</p>
          ${problems.length ? `<p class="notes" style="color:#8a2416">⚠ ${problems.map(esc).join("; ")}.</p>` : ""}
        </div>`;
        })()}
        <div class="form-group">
          <label>Library tags</label>
          <div class="form-fields">
            <input type="text" name="flags.${MODULE_ID}.${pathingKey}.skillCheckLibraryTags" data-dtype="String" value="${esc(tags)}" placeholder="e.g. castle, ruins" />
          </div>
          <p class="notes">
            Fill in to share this preset through the <b>Event Library</b>: it shows in every dungeon whose Scene Config lists one
            of these tags (<b>any</b> = every dungeon). Blank = only for dungeons that use this theatre. A library preset set to
            Theatre plays in the visiting dungeon's own theatre, so keep its rows off the map.
          </p>
        </div>`;
        })()}`;
          }
          const pin = String(tileDoc?.getFlag(MODULE_ID, `${pathingKey}.skillCheckPreset`) ?? "");
          const theatre = SC?.theatreFor?.(scene) ?? null;
          const presets = [...(SC?.presetsOn?.(theatre) ?? []), ...(SC?.libraryPresetsFor?.(scene, theatre) ?? [])];
          const options = [`<option value="" ${!pin ? "selected" : ""}>— none: the GM picks from the list —</option>`]
            .concat(presets.map(p => `<option value="${p.id}" ${p.id === pin ? "selected" : ""}>${esc(p.title)} (${esc(p.summary)})${p.library ? " · Event Library" : ""}</option>`));
          if (pin && !presets.some(p => p.id === pin)) options.push(`<option value="${esc(pin)}" selected>(missing preset ${esc(pin)})</option>`);
          return `
        <div class="form-group">
          <label>Skill Check preset</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.skillCheckPreset" data-dtype="String">${options.join("")}</select>
          </div>
          <p class="notes">
            Skill Check tiles only. Pins one preset from ${theatre ? `<b>${esc(theatre.name)}</b>` : "this map's theatre scene (none found in its Scene Network)"}
            or the Event Library (by this map's tags) so it comes preselected when the party lands here; the GM can still pick another.
          </p>
        </div>`;
        })()}

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-arrows-alt"></i> Force Move Settings</h3>
        <p class="notes" style="margin: 0 0 8px; font-style: italic;">
          Set a direction to automatically push the token when it lands on this tile.
        </p>

        <div class="form-group">
          <label>Direction</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${pathingKey}.forceMoveDirection" data-dtype="String">
              <option value=""         ${!forceMoveDir                  ? "selected" : ""}>— not set —</option>
              <option value="N"        ${forceMoveDir === "N"           ? "selected" : ""}>↑ North</option>
              <option value="NE"       ${forceMoveDir === "NE"          ? "selected" : ""}>↗ North-East</option>
              <option value="E"        ${forceMoveDir === "E"           ? "selected" : ""}>→ East</option>
              <option value="SE"       ${forceMoveDir === "SE"          ? "selected" : ""}>↘ South-East</option>
              <option value="S"        ${forceMoveDir === "S"           ? "selected" : ""}>↓ South</option>
              <option value="SW"       ${forceMoveDir === "SW"          ? "selected" : ""}>↙ South-West</option>
              <option value="W"        ${forceMoveDir === "W"           ? "selected" : ""}>← West</option>
              <option value="NW"       ${forceMoveDir === "NW"          ? "selected" : ""}>↖ North-West</option>
              <option value="SLIPPERY"  ${forceMoveDir === "SLIPPERY"   ? "selected" : ""}>~ Slippery (continue entry direction)</option>
              <option value="PUSH_BACK" ${forceMoveDir === "PUSH_BACK" ? "selected" : ""}>↩ Push Back (reverse entry direction)</option>
              <option value="RANDOM"    ${forceMoveDir === "RANDOM"    ? "selected" : ""}>? Random (pick any eligible path)</option>
            </select>
          </div>
          <p class="notes">
            Direction to push the token.
            <b>Slippery</b> continues the token in whichever direction it entered from (random if paths branch).
            <b>Push Back</b> ejects the token in the exact opposite direction it entered from.
            <b>Random</b> picks any connected neighbor at random, ignoring direction.
          </p>
        </div>

        <div class="form-group">
          <label>Steps</label>
          <div class="form-fields">
            <input type="number"
                   name="flags.${MODULE_ID}.${pathingKey}.forceMoveSteps"
                   data-dtype="Number"
                   value="${forceMoveSteps}"
                   min="1" max="10" step="1" />
          </div>
          <p class="notes">Number of tiles to push the token in the chosen direction.</p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-eye-slash"></i> Vertigo</h3>

        <div class="form-group">
          <label>Duration (moves)</label>
          <div class="form-fields">
            <input type="number"
                   name="flags.${MODULE_ID}.${pathingKey}.vertigoMoves"
                   data-dtype="Number"
                   value="${vertigoMoves}"
                   min="1" max="20" step="1" />
          </div>
          <p class="notes">
            Only used by <b>Vertigo</b> tiles. How many confirmed moves the party stays blinded:
            vision drops to one tile, Scan Mode locks, and every step auto-confirms with no Go Back.
            Set the Blind effect's <b>turns</b> (Effect Logic → Apply Active Effect) to the same
            number so the debuff and the darkness expire together — a cleanse lifts both.
          </p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-dice"></i> Check Gate</h3>
        <p class="notes" style="margin: 0 0 8px; font-style: italic;">
          When enabled, a check runs when the party lands on this tile.
          The tile's event fires only on the configured outcome.
        </p>

        <div class="form-group">
          <label>Enable</label>
          <div class="form-fields">
            <input type="checkbox"
                   name="flags.${MODULE_ID}.${cgKey}.enabled"
                   data-dtype="Boolean"
                   ${cgEnabled ? "checked" : ""} />
          </div>
          <p class="notes">When ON, a check must be resolved before the tile event can trigger.</p>
        </div>

        <div class="form-group">
          <label>Check Mode</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${cgKey}.mode" data-dtype="String">
              <option value="group"      ${cgMode === "group"      ? "selected" : ""}>Group Check (with Leader)</option>
              <option value="individual" ${cgMode === "individual" ? "selected" : ""}>Individual (any actor)</option>
              <option value="all_party"  ${cgMode === "all_party"  ? "selected" : ""}>All Party (everyone must pass/fail)</option>
            </select>
          </div>
          <p class="notes">
            <b>Group:</b> helpers roll first, leader rolls last with a bonus for each helper success.<br>
            <b>Individual:</b> every actor rolls; the first pass or fail determines the outcome.<br>
            <b>All Party:</b> every actor rolls; all must pass (or fail) to trigger.
          </p>
        </div>

        <div class="form-group">
          <label>Leader Selection</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${cgKey}.leaderMode" data-dtype="String">
              <option value="players_choose" ${cgLeaderMode === "players_choose" ? "selected" : ""}>Players Choose</option>
              <option value="gm_designates"  ${cgLeaderMode === "gm_designates"  ? "selected" : ""}>GM Designates</option>
            </select>
          </div>
          <p class="notes">Only used in Group Check mode. <b>GM Designates</b> skips the lobby — the GM picks the leader before the check begins.</p>
        </div>

        <div class="form-group">
          <label>Attribute A</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${cgKey}.attrA" data-dtype="String">
              <option value="DEX" ${cgAttrA === "DEX" ? "selected" : ""}>DEX (Dexterity)</option>
              <option value="MIG" ${cgAttrA === "MIG" ? "selected" : ""}>MIG (Might)</option>
              <option value="INS" ${cgAttrA === "INS" ? "selected" : ""}>INS (Insight)</option>
              <option value="WLP" ${cgAttrA === "WLP" ? "selected" : ""}>WLP (Willpower)</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label>Attribute B</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${cgKey}.attrB" data-dtype="String">
              <option value="DEX" ${cgAttrB === "DEX" ? "selected" : ""}>DEX (Dexterity)</option>
              <option value="MIG" ${cgAttrB === "MIG" ? "selected" : ""}>MIG (Might)</option>
              <option value="INS" ${cgAttrB === "INS" ? "selected" : ""}>INS (Insight)</option>
              <option value="WLP" ${cgAttrB === "WLP" ? "selected" : ""}>WLP (Willpower)</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label>Difficulty (DL)</label>
          <div class="form-fields">
            <input type="number"
                   name="flags.${MODULE_ID}.${cgKey}.dl"
                   data-dtype="Number"
                   value="${cgDl}"
                   min="1" max="30" step="1" />
          </div>
        </div>

        <div class="form-group">
          <label>Trigger On</label>
          <div class="form-fields">
            <select name="flags.${MODULE_ID}.${cgKey}.triggerOn" data-dtype="String">
              <option value="failure" ${cgTriggerOn === "failure" ? "selected" : ""}>Failure — event fires on failure</option>
              <option value="success" ${cgTriggerOn === "success" ? "selected" : ""}>Success — event fires on success</option>
            </select>
          </div>
          <p class="notes">Controls which outcome activates the tile effect. Most hazard tiles trigger on <b>Failure</b>.</p>
        </div>

        <div class="form-group">
          <label>Check Label</label>
          <div class="form-fields">
            <input type="text"
                   name="flags.${MODULE_ID}.${cgKey}.label"
                   value="${cgLabel}"
                   placeholder="e.g. Resist the Wind" />
          </div>
          <p class="notes">Optional title shown in the Check UI. Leave blank to use the tile's name.</p>
        </div>

        <hr class="oni-fabula-section-divider" />
        <h3 style="margin: 10px 0 6px;"><i class="fas fa-info-circle"></i> Tracked State</h3>

        <div class="form-group">
          <label>Initial type</label>
          <div class="form-fields">
            <input class="oni-dp-tile-info" type="text" readonly
                   value="${initialType || "(not tracked yet)"}" />
          </div>
          <p class="notes">Set when the Dungeon Pathing graph is first built for this scene.</p>
        </div>

        <div class="form-group">
          <label>Current type</label>
          <div class="form-fields">
            <input class="oni-dp-tile-info" type="text" readonly
                   value="${currentType || "(not tracked yet)"}" />
          </div>
          <p class="notes">
            Reflects the tile's live state. Changes to <b>blank</b> after the event is consumed.
          </p>
        </div>

        <div class="form-group">
          <label>Visited</label>
          <div class="form-fields">
            <input type="checkbox" data-oni-visited-toggle="1" ${visitedTile ? "checked" : ""} ${!game.user?.isGM ? "disabled" : ""} />
          </div>
          <p class="notes">
            Set automatically when the party first steps on this tile.
            Cleared by <b>Reset Dungeon</b>. Eligible tiles with this checked become Fast Travel destinations.
            ${game.user?.isGM ? "GMs can manually toggle this." : ""}
          </p>
        </div>
      `;

      // Skill Check slate: the Event map fields show for that stage only; the
      // map-rows warning shows for On the board.
      const scxStage = dungeonSubPanel.querySelector("[data-oni-scx-stage]");
      if (scxStage) {
        const sync = () => {
          dungeonSubPanel.querySelectorAll("[data-oni-scx-em]").forEach(e => { e.style.display = scxStage.value === "eventMap" ? "" : "none"; });
          const lint = dungeonSubPanel.querySelector("[data-oni-scx-lint]");
          if (lint) lint.style.display = scxStage.value === "board" && lint.querySelector("b")?.textContent ? "" : "none";
        };
        scxStage.addEventListener("change", sync);
        sync();
      }

      // GM-only: wire visited toggle to TileState directly (not a Foundry tile flag)
      if (game.user?.isGM && scene && tileId) {
        const visitedCb = dungeonSubPanel.querySelector("[data-oni-visited-toggle]");
        if (visitedCb) {
          visitedCb.addEventListener("change", async () => {
            try {
              if (visitedCb.checked) {
                await DP.TileState.markVisited(scene, tileId);
              } else {
                await DP.TileState.unmarkVisited(scene, tileId);
              }
            } catch (e) {
              warn("visited toggle failed:", e);
              // Revert checkbox on failure
              visitedCb.checked = !visitedCb.checked;
            }
          });
        }
      }

      // Fixed battle: show what each slot resolves to, and accept actor drops.
      // The input stays the source of truth (it is what the form saves); the
      // chips are only a reading of it. Names resolve exactly as the GM will
      // resolve them at landing time — game.actors.getName — so a red chip here
      // is a slot that would be dropped from the fight.
      const fixedInput   = dungeonSubPanel.querySelector("[data-oni-fixed-enc]");
      const fixedPreview = dungeonSubPanel.querySelector("[data-oni-fixed-enc-preview]");
      if (fixedInput && fixedPreview) {
        const slotsOf = () => fixedInput.value.split(",").map(s => s.trim()).filter(Boolean);
        let shownCount = -1;

        const chipFor = (slot, index) => {
          const chip = document.createElement("span");
          chip.className = "oni-dp-fe-chip";
          const isRandom = slot.toLowerCase() === "random";
          const matches  = isRandom ? [] : (game.actors?.filter?.(a => a.name === slot) ?? []);
          const actor    = matches[0] ?? null;

          let icon;
          if (actor?.img) {
            icon = document.createElement("img");
            icon.src = actor.img;
          } else {
            icon = document.createElement("i");
            icon.className = isRandom ? "fas fa-dice" : "fas fa-question";
          }
          icon.classList.add("oni-dp-fe-icon");

          const label = document.createElement("span");
          label.textContent = slot;

          if (isRandom) {
            chip.classList.add("is-random");
            chip.title = "Drawn from the Enemies table when the battle starts";
          } else if (!actor) {
            chip.classList.add("is-missing");
            chip.title = "No actor has this name — this slot would be left out of the fight";
          } else if (matches.length > 1) {
            chip.classList.add("is-ambiguous");
            chip.title = `${matches.length} actors share this name — the first one is used`;
          } else {
            chip.title = actor.name;
          }

          const remove = document.createElement("a");
          remove.className = "oni-dp-fe-remove";
          remove.innerHTML = `<i class="fas fa-times"></i>`;
          remove.title = "Remove";
          remove.addEventListener("click", () => {
            const slots = slotsOf();
            slots.splice(index, 1);
            fixedInput.value = slots.join(", ");
            renderFixed();
          });

          chip.append(icon, label, remove);
          return chip;
        };

        const renderFixed = () => {
          const slots = slotsOf();
          fixedPreview.replaceChildren(...slots.map(chipFor));
          fixedPreview.style.display = slots.length ? "" : "none";
          if (slots.length !== shownCount) {
            shownCount = slots.length;
            try { app.setPosition({ height: "auto" }); } catch {}
          }
        };

        const onDrop = async (ev) => {
          const data = TextEditor.getDragEventData(ev);
          if (data?.type !== "Actor") return;
          ev.preventDefault();
          ev.stopPropagation();
          const actor = await fromUuid(data.uuid).catch(() => null);
          if (!actor) return;
          if (actor.pack || !game.actors?.getName?.(actor.name)) {
            ui.notifications?.warn?.(`"${actor.name}" is not a world actor — import it into the Actors sidebar first.`);
            return;
          }
          fixedInput.value = [...slotsOf(), actor.name].join(", ");
          renderFixed();
        };

        const dropZone = fixedInput.closest(".form-group") ?? fixedInput;
        dropZone.addEventListener("dragover", (ev) => { ev.preventDefault(); dropZone.classList.add("oni-dp-fe-dragover"); });
        dropZone.addEventListener("dragleave", (ev) => {
          if (!dropZone.contains(ev.relatedTarget)) dropZone.classList.remove("oni-dp-fe-dragover");
        });
        dropZone.addEventListener("drop", (ev) => { dropZone.classList.remove("oni-dp-fe-dragover"); onDrop(ev); });
        fixedInput.addEventListener("input", renderFixed);
        renderFixed();
      }

      // GM-only: wire per-tile Reset Shroud button (shown only in Shroud mode when revealed)
      if (game.user?.isGM && fogMode === "shroud" && isShroudRevealed && scene && tileId) {
        const resetBtn = dungeonSubPanel.querySelector("[data-oni-reset-shroud-tile]");
        if (resetBtn) {
          resetBtn.addEventListener("click", async () => {
            try {
              resetBtn.disabled = true;
              await DP.TileState.unmarkFogRevealed(scene, tileId);
              DP.Fog?.resetShroudLocally?.(tileId);
              // Update the open dialog without a full re-render
              const stateInput = dungeonSubPanel.querySelector("[data-oni-shroud-state-input]");
              if (stateInput) stateInput.value = "○ Concealed";
              const stateNote = dungeonSubPanel.querySelector("[data-oni-shroud-state-note]");
              if (stateNote) stateNote.textContent = "The shroud is intact — reveals permanently when the party stands adjacent.";
              const resetGroup = dungeonSubPanel.querySelector("[data-oni-shroud-reset-group]");
              if (resetGroup) resetGroup.style.display = "none";
              ui.notifications?.info?.("Shroud restored on tile.");
            } catch (e) {
              warn("reset shroud tile failed:", e);
              resetBtn.disabled = false;
            }
          });
        }
      }

      subContent.appendChild(dungeonSubPanel);

      tabPanel.appendChild(subNav);
      tabPanel.appendChild(subContent);

      // Insert BEFORE the footer so the panel sits alongside other tab panels,
      // not after the "Update Tile" submit button.
      const formFooter = sheetBody.querySelector("footer, .sheet-footer");
      if (formFooter) {
        sheetBody.insertBefore(tabPanel, formFooter);
      } else {
        sheetBody.appendChild(tabPanel);
      }

      dbg("Tab panel inserted into sheetBody", {
        tabPanelDisplay:  tabPanel.style.display,
        parentTag:        tabPanel.parentElement?.tagName,
        parentClass:      tabPanel.parentElement?.className,
        panelDataTab:     tabPanel.dataset.tab,
        insertedBefore:   formFooter?.tagName ?? "(appended — no footer found)",
      });

      // ── Sub-nav click delegation ────────────────────────────────
      // Registered on the sub-nav element so clicks on buttons added later
      // by event / treasure / journal scripts are handled automatically.
      subNav.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".item[data-sub-tab]");
        if (!btn) return;
        const subTabId = btn.dataset.subTab;
        dbg("Sub-tab clicked:", subTabId);

        subNav.querySelectorAll(".item[data-sub-tab]").forEach(i => i.classList.remove("active"));
        btn.classList.add("active");

        subContent.querySelectorAll(".oni-fabula-sub-panel").forEach(p => {
          p.style.display = (p.dataset.subTab === subTabId) ? "" : "none";
        });

        try { app.setPosition({ height: "auto" }); } catch {}
      });

      // ── Outer tab click handler ─────────────────────────────────
      // Registered BEFORE bindTabs() — our listener is first in queue so
      // stopImmediatePropagation() prevents Foundry from trying to activate
      // a panel that doesn't have class="tab".
      tabButton.addEventListener("click", (ev) => {
        ev.stopImmediatePropagation();
        dbg("Fabula tab button clicked — showing panel");

        tabsNav.querySelectorAll(".item[data-tab]").forEach(i => i.classList.remove("active"));
        tabButton.classList.add("active");

        // TRIGGERS BUG FIX: only deactivate DIRECT-CHILD .tab panels of sheetBody.
        // Using querySelectorAll(".tab") would also strip .active from sub-tab panels
        // inside the Triggers outer tab, corrupting Foundry's sub-tab state there.
        [...sheetBody.children]
          .filter(el => el.classList.contains("tab"))
          .forEach(p => p.classList.remove("active"));

        // Hide any other manually-managed panels (e.g. Teleporter tab).
        // stopImmediatePropagation() prevents the TP's tabsNav listener from firing,
        // so we must explicitly hide its panel here — mirroring what tp-tile-config.js
        // does for [data-oni-fabula-panel] when the Teleporter tab is clicked.
        sheetBody.querySelectorAll("[data-oni-tp-panel='1']").forEach(p => { p.style.display = "none"; });

        tabPanel.style.display = "";
        try { app.setPosition({ height: "auto" }); } catch {}
      });

      // When any native tab is clicked: hide our panel
      tabsNav.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".item[data-tab]");
        if (!btn || btn === tabButton) return;
        dbg("Native tab clicked — hiding Fabula panel", { clickedTab: btn.dataset.tab });
        tabPanel.style.display = "none";
      });

      bindTabs(app, root);
      dbg("bindTabs called", {
        tabsCount:     Array.isArray(app?._tabs) ? app._tabs.length : Object.keys(app?._tabs ?? {}).length,
        activeTabs:    Array.isArray(app?._tabs)
          ? app._tabs.map(t => t?.active).join(", ")
          : Object.values(app?._tabs ?? {}).map(t => t?.active).join(", "),
      });

      resizeTileConfigForTabs(app);
      dbg("── Fabula Configuration tab injection complete ──");
    } catch (e) {
      warn("inject failed:", e);
    }
  });

  dbg("renderTileConfig hook registered (IIFE, load-time).");
})();
