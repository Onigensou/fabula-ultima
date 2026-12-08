// ============================================================================
// Story Gate — a barrier that opens when an Event System switch turns ON
// ----------------------------------------------------------------------------
// One switch name, set on whatever makes up the barrier:
//
//   Path line       flags.<mod>.dungeonPathing.requiresSwitch (dp-worldmap.js)
//                   Not walkable and invisible to players until ON.
//   Teleporter tile flags.<mod>.teleporter.requiresSwitch (tp-bootstrap.js)
//                   Does nothing until ON.
//   Barrier tile    flags.<mod>.storyGate.openedBy (this file)
//                   Shown until ON, then hidden.
//   Barrier wall    flags.<mod>.storyGate.openedBy (this file)
//                   Blocks movement until ON, then lets tokens through.
//   NPC token       flags.<mod>.storyGate.shownWhen / hiddenWhen (this file)
//                   Shown only while shownWhen is ON (the Opening Ceremony
//                   crowd), hidden once hiddenWhen is ON (a festival guest
//                   after the city burns). Both set: needs both.
//   Story tile      the same shownWhen / hiddenWhen on a tile (Geist's letter
//                   in Ruhig: shown once Geist Rescued, gone once it's read).
//                   A tile with openedBy uses that instead.
//   Closed door     flags.<mod>.teleporter.disabledWhen (tp-bootstrap.js reads it
//                   through teleporterDisabled below): the teleporter does nothing
//                   once the switch is ON (the Great Seal's arch after Nidhogg).
//   Scene rules     flags.<mod>.storyGate.tiles = { <tileId>: { shownWhen,
//                   hiddenWhen, disabledWhen } } on the SCENE: the same three
//                   rules for a tile, kept on the scene. Scene flags are not in a
//                   save file, while tiles of dungeon/exploration/camp scenes are
//                   saved and restored whole, so a rule kept here survives loading
//                   a save made before the rule was written. A rule on the tile
//                   itself wins when both are set.
//
// A switch is named by a plain string, or { scope: "story", name } (only story
// switches gate scene things; any other scope is no gate).
//
// Tiles, walls and tokens are scene data, so one client has to write them: the primary
// GM reconciles every gated document against the switches, whichever scene it
// is viewing. Reconciling (not toggling) means a loaded save or a re-created
// tile ends up right without anyone remembering what state it was in.
// ============================================================================
(() => {
  const MOD = "fabula-ultima-companion";
  const TAG = "[StoryGate]";
  const KEY = "storyGate";

  const MOVE_BLOCKED = 20;   // CONST.WALL_MOVEMENT_TYPES.NORMAL
  const MOVE_OPEN    = 0;    // CONST.WALL_MOVEMENT_TYPES.NONE

  /** "Name" or { scope: "story", name } -> the switch name; "" = no gate. */
  function switchName(ref) {
    if (typeof ref === "string") return ref.trim();
    if (!ref || typeof ref !== "object") return "";
    const scope = String(ref.scope ?? "story").trim().toLowerCase();
    if (scope && scope !== "story") return "";
    return String(ref.name ?? "").trim();
  }

  const openedBy = (doc) => switchName(doc?.flags?.[MOD]?.[KEY]?.openedBy);

  /** The scene's own rule for one of its tiles (flags.<mod>.storyGate.tiles). */
  function sceneTileRule(scene, tileId) {
    const map = scene?.flags?.[MOD]?.[KEY]?.tiles;
    const rule = (map && typeof map === "object" && tileId) ? map[tileId] : null;
    return rule && typeof rule === "object" ? rule : null;
  }

  /**
   * The show / hide / disable rules for a tile: its own flags first, else the
   * scene's rule for it. `scene` defaults to the tile's parent.
   */
  function tileRules(tile, scene = tile?.parent) {
    const own = tile?.flags?.[MOD] ?? {};
    const sr = sceneTileRule(scene, tile?.id ?? tile?._id) ?? {};
    return {
      shownWhen:    switchName(own[KEY]?.shownWhen)  || switchName(sr.shownWhen),
      hiddenWhen:   switchName(own[KEY]?.hiddenWhen) || switchName(sr.hiddenWhen),
      disabledWhen: switchName(own.teleporter?.disabledWhen) || switchName(sr.disabledWhen)
    };
  }

  /** A teleporter tile switched off by its disabledWhen switch (ON = disabled). */
  function teleporterDisabled(tile, isOn = switchOn, scene = tile?.parent) {
    const name = tileRules(tile, scene).disabledWhen;
    return !!name && isOn(name) === true;
  }

  const switchOn = (name) => {
    try { return globalThis.oni?.GameState?.getSwitch?.(name) === true; } catch { return false; }
  };

  /** A blank name is no gate. Without the game state a gate stays shut. */
  const isClosed = (name) => {
    const label = String(name ?? "").trim();
    return !!label && !switchOn(label);
  };

  /**
   * The writes needed to bring one scene in line with the switches.
   * Plain calculation: documents and the switch reader are passed in.
   */
  function planScene(scene, isOn = switchOn) {
    const tiles = [], walls = [];
    for (const tile of scene?.tiles ?? []) {
      const name = openedBy(tile);
      const hidden = name ? isOn(name) === true : gateHidden(tileRules(tile, scene), isOn);
      if (hidden === null) continue;
      if (!!tile.hidden !== hidden) tiles.push({ _id: tile.id ?? tile._id, hidden });
    }
    for (const wall of scene?.walls ?? []) {
      const name = openedBy(wall);
      if (!name) continue;
      const move = isOn(name) === true ? MOVE_OPEN : MOVE_BLOCKED;
      if (wall.move !== move) walls.push({ _id: wall.id ?? wall._id, move });
    }
    const tokens = [];
    for (const token of scene?.tokens ?? []) {
      const hidden = tokenHidden(token, isOn);
      if (hidden === null) continue;
      if (!!token.hidden !== hidden) tokens.push({ _id: token.id ?? token._id, hidden });
    }
    return { tiles, walls, tokens };
  }

  const shownWhen  = (doc) => switchName(doc?.flags?.[MOD]?.[KEY]?.shownWhen);
  const hiddenWhen = (doc) => switchName(doc?.flags?.[MOD]?.[KEY]?.hiddenWhen);

  /** Should this token be hidden? null = not gated, leave it to the GM. */
  function tokenHidden(token, isOn = switchOn) {
    return gateHidden({ shownWhen: shownWhen(token), hiddenWhen: hiddenWhen(token) }, isOn);
  }

  /** { shownWhen, hiddenWhen } -> hidden? null = not gated. */
  function gateHidden({ shownWhen: show = "", hiddenWhen: hide = "" } = {}, isOn = switchOn) {
    if (!show && !hide) return null;
    if (show && isOn(show) !== true) return true;
    if (hide && isOn(hide) === true) return true;
    return false;
  }

  // Several triggers land together (a save being loaded): one pass at a time,
  // and one more afterwards if anything asked during it.
  let _running = false, _again = false;

  async function reconcile() {
    if (!game.ready || !globalThis.FUCompanion?.isPrimaryGM?.()) return;
    if (_running) { _again = true; return; }
    _running = true;
    try {
      do {
        _again = false;
        for (const scene of game.scenes ?? []) {
          const { tiles, walls, tokens } = planScene(scene);
          if (tiles.length) await scene.updateEmbeddedDocuments("Tile", tiles);
          if (walls.length) await scene.updateEmbeddedDocuments("Wall", walls);
          if (tokens.length) await scene.updateEmbeddedDocuments("Token", tokens);
        }
      } while (_again);
    } catch (e) {
      console.warn(TAG, "reconcile failed", e);
    } finally {
      _running = false;
    }
  }

  Hooks.once("ready", () => { reconcile(); });
  Hooks.on("oniGameStateChanged", () => { reconcile(); });
  // Load activates its scene last, after the tiles have been re-created.
  Hooks.on("canvasReady", () => { reconcile(); });
  // A scene's own tile rules (storyGate.tiles) written or changed.
  Hooks.on("updateScene", (_scene, changes) => {
    if (changes?.flags?.[MOD]?.[KEY] !== undefined || changes?.flags?.[MOD]?.[`-=${KEY}`] !== undefined) reconcile();
  });

  // ── Config fields ──────────────────────────────────────────────────────────
  function injectField(app, html, { host, placeholder, notes }) {
    if (!game.user?.isGM) return;
    const root = html?.[0] ?? html;
    const doc  = app.document ?? app.object;
    if (!root || !doc || root.querySelector(".oni-story-gate")) return;
    const parent = host(root);
    if (!parent) return;
    const wrap = document.createElement("div");
    wrap.className = "form-group oni-story-gate";
    wrap.innerHTML = `
      <label>Opened by switch</label>
      <div class="form-fields"><input type="text" placeholder="${placeholder}"
           name="flags.${MOD}.${KEY}.openedBy" /></div>
      <p class="notes">${notes}</p>`;
    wrap.querySelector("input").value = openedBy(doc);
    parent.appendChild(wrap);
    app.setPosition?.({ height: "auto" });
  }

  Hooks.on("renderTileConfig", (app, html) => {
    try {
      injectField(app, html, {
        host: (root) => root.querySelector('.tab[data-tab="basic"]') ?? root.querySelector("form"),
        placeholder: "e.g. Great Seal Open",
        notes: "Story Gate: this tile is shown until the Event System switch turns ON, then hidden. Blank = no gate."
      });
    } catch (e) { console.warn(TAG, "tile config inject failed", e); }
  });

  Hooks.on("renderWallConfig", (app, html) => {
    try {
      injectField(app, html, {
        host: (root) => root.querySelector("form"),
        placeholder: "e.g. Great Seal Open",
        notes: "Story Gate: this wall blocks movement until the Event System switch turns ON. Blank = no gate."
      });
    } catch (e) { console.warn(TAG, "wall config inject failed", e); }
  });

  // Token Config: two fields in the Identity tab.
  Hooks.on("renderTokenConfig", (app, html) => {
    try {
      if (!game.user?.isGM) return;
      const root = html?.[0] ?? html;
      const doc  = app.document ?? app.object;
      if (!root || !doc || root.querySelector(".oni-story-gate-token")) return;
      const parent = root.querySelector('.tab[data-tab="character"]') ?? root.querySelector("form");
      if (!parent) return;
      const wrap = document.createElement("div");
      wrap.className = "oni-story-gate-token";
      wrap.innerHTML = `
        <div class="form-group">
          <label>Shown while switch ON</label>
          <div class="form-fields"><input type="text" name="flags.${MOD}.${KEY}.shownWhen" placeholder="e.g. Opening Ceremony" /></div>
        </div>
        <div class="form-group">
          <label>Hidden once switch ON</label>
          <div class="form-fields"><input type="text" name="flags.${MOD}.${KEY}.hiddenWhen" placeholder="e.g. Eisendrache Destroyed" /></div>
          <p class="notes">Story Gate: the primary GM shows / hides this token from the Event System switches. Both blank = you show and hide it by hand.</p>
        </div>`;
      wrap.querySelector(`[name$=".shownWhen"]`).value  = shownWhen(doc);
      wrap.querySelector(`[name$=".hiddenWhen"]`).value = hiddenWhen(doc);
      parent.appendChild(wrap);
      app.setPosition?.({ height: "auto" });
    } catch (e) { console.warn(TAG, "token config inject failed", e); }
  });

  globalThis.oni ??= {};
  globalThis.oni.StoryGate = { isClosed, isOn: switchOn, planScene, reconcile, openedBy, tokenHidden, switchName, tileRules, teleporterDisabled };
})();
