// ============================================================================
// GM Event Button — a GM-only scene-controls button that runs one event
//
// A scene that carries this flag gets one more button in the Token layer
// toolbar (beside Reload My Client / Save-Load), for a GM viewing that scene:
//
//   flags["fabula-ultima-companion"].gmEventButton = {
//     tileId:         "<event tile id>",      required: the event to run
//     eventSceneId:   "<scene id>",           optional: where that tile is
//                                             (default: this scene)
//     label:          "Awaken Nidhogg",       tooltip (default "Run Event")
//     icon:           "fas fa-dragon",        Font Awesome class (default "fas fa-play")
//     confirmTitle:   "The Great Seal",       dialog title (default: label)
//     confirmText:    "Break the seal ...?",  dialog text, HTML allowed (GM-authored)
//     hideWhenSwitch: "Nidhogg Battle Done"   or { scope: "story", name }: no
//                                             button while that story switch is ON
//   }
//
// Pressing it asks the GM to confirm, then runs the event once through
// oni.EventSystem.Core.runPreset (GM-only runner: no party-token, range,
// hidden or availability gate; the event is not marked as run). Cancel does
// nothing. Refused with a notice while a battle is running, while this
// button's event is still running, or when the scene is not the active one
// (the party has to be on it).
//
// The button follows the viewed scene, the flag and the switch without a reload.
// No flag, no button: other scenes are untouched.
// ============================================================================
(() => {
  const MOD  = "fabula-ultima-companion";
  const FLAG = "gmEventButton";
  const TOOL = "oniGmEventButton";
  const TAG  = "[FUCompanion][GmEventButton]";

  // ── Plain logic (tested in gm-event-button.test.mjs) ─────────────────────
  const str = (v) => (typeof v === "string" ? v.trim() : "");

  /** "Name" or { scope: "story", name } -> { name, error } */
  function switchRef(ref) {
    if (ref == null || ref === "") return { name: "", error: null };
    if (typeof ref === "string") return { name: ref.trim(), error: null };
    if (typeof ref !== "object") return { name: "", error: "hideWhenSwitch must be a name or { scope, name }" };
    const scope = String(ref.scope ?? "story").trim().toLowerCase();
    if (scope && scope !== "story") return { name: "", error: `hideWhenSwitch scope "${ref.scope}" is not supported (story only)` };
    return { name: str(ref.name), error: null };
  }

  /**
   * The scene flag -> a usable config, or null with the reasons.
   * @returns {{ config: object|null, errors: string[] }}
   */
  function parseConfig(raw) {
    const errors = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { config: null, errors: raw == null ? [] : ["flag is not an object"] };
    const tileId = str(raw.tileId);
    if (!tileId) errors.push("tileId is missing");
    const hide = switchRef(raw.hideWhenSwitch);
    if (hide.error) errors.push(hide.error);
    if (!tileId) return { config: null, errors };
    const label = str(raw.label) || "Run Event";
    return {
      config: {
        tileId,
        eventSceneId: str(raw.eventSceneId).replace(/^Scene\./, ""),
        label,
        icon: str(raw.icon) || "fas fa-play",
        confirmTitle: str(raw.confirmTitle) || label,
        confirmText: str(raw.confirmText) || `Run <b>${label}</b> now?`,
        // A bad switch reference is reported and treated as no hide rule: the
        // GM keeps the button rather than losing it to a typo.
        hideWhen: hide.name
      },
      errors
    };
  }

  const readConfig = (scene) => parseConfig(scene?.flags?.[MOD]?.[FLAG]).config;

  /** Should this client show the button for the scene it is viewing? */
  function shouldShow({ isGM, scene, isOn }) {
    if (!isGM || !scene) return false;
    const config = readConfig(scene);
    if (!config) return false;
    // The run needs the party on this scene (the active one): no button where it would only refuse.
    if (scene.active === false) return false;
    if (config.hideWhen && typeof isOn === "function" && isOn(config.hideWhen) === true) return false;
    return true;
  }

  /** One run at a time: a second press while one is in flight is refused. */
  function makeRunGuard() {
    let busy = false;
    return {
      busy: () => busy,
      async run(fn) {
        if (busy) return { ok: false, reason: "busy" };
        busy = true;
        try { return await fn(); }
        finally { busy = false; }
      }
    };
  }

  const api = { FLAG, TOOL, switchRef, parseConfig, readConfig, shouldShow, makeRunGuard };
  globalThis.oni ??= {};
  globalThis.oni.GmEventButton = api;

  // Outside Foundry (the tests) stop here.
  if (typeof Hooks === "undefined" || typeof game === "undefined") return;

  // ── Game side ─────────────────────────────────────────────────────────────
  const guard = makeRunGuard();
  const isOn = (name) => {
    try { return globalThis.oni?.GameState?.getSwitch?.(name) === true; } catch { return false; }
  };

  function battleActive() {
    const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
    try { return !!(bd?.isRunning?.() || bd?.host?.()?.hostUserId); } catch { return false; }
  }

  function confirmBox(config) {
    return new Promise((resolve) => {
      new Dialog({
        title: config.confirmTitle,
        content: `<p>${config.confirmText}</p>`,
        buttons: {
          ok: {
            icon:     `<i class="${config.icon}"></i>`,
            label:    "Confirm",
            callback: () => resolve(true),
          },
          cancel: {
            icon:     '<i class="fas fa-times"></i>',
            label:    "Cancel",
            callback: () => resolve(false),
          },
        },
        default: "cancel",
        close:   () => resolve(false),
      }).render(true);
    });
  }

  const REASONS = {
    sceneNotFound: "the event's scene was not found",
    tileNotFound: "the event tile was not found",
    notEventTile: "that tile is not an Event Tile",
    noEventRows: "the event has no rows",
    alreadyExecuting: "that event is already running",
    directorBusy: "a battle is already running",
    noEnemies: "no enemy actor was found",
    noBattleMap: "the battle map was not found",
    noParty: "no party members were found",
    noBattleDirector: "the Battle Director is not loaded"
  };

  async function press() {
    if (!game.user?.isGM) return;
    const scene = canvas?.scene;
    const config = readConfig(scene);
    if (!config) return;
    if (guard.busy()) { ui.notifications?.info?.(`${config.label}: already running.`); return; }

    await guard.run(async () => {
      if (battleActive()) { ui.notifications?.warn?.(`${config.label}: a battle is already running.`); return; }
      if (!scene.active) { ui.notifications?.warn?.(`${config.label}: activate this scene first (the party has to be on it).`); return; }
      const core = globalThis.oni?.EventSystem?.Core;
      if (typeof core?.runPreset !== "function") { ui.notifications?.error?.(`${config.label}: the Event System is not ready.`); return; }

      if (!(await confirmBox(config))) return;
      // The world may have moved on while the box was open.
      if (battleActive()) { ui.notifications?.warn?.(`${config.label}: a battle is already running.`); return; }

      let rowFail = null;
      const res = await core.runPreset({
        sceneId: config.eventSceneId || scene.id,
        tileId: config.tileId,
        // A refused Start Battle is passed over by the event (the run still
        // says ok): catch it here so the GM hears why nothing happened.
        onRowResult: (row, result) => { if (row?.type === "startBattle" && result?.ok === false && !rowFail) rowFail = result.reason; }
      });
      const reason = !res?.ok ? (res?.result?.reason ?? res?.reason) : rowFail;
      if (reason) {
        console.warn(TAG, "Run refused or failed.", { reason, res });
        ui.notifications?.warn?.(`${config.label}: ${REASONS[reason] ?? reason}.`);
      }
    });
  }

  Hooks.on("getSceneControlButtons", (controls) => {
    if (!shouldShow({ isGM: !!game.user?.isGM, scene: canvas?.scene, isOn })) return;
    const config = readConfig(canvas.scene);
    const tool = { name: TOOL, title: config.label, icon: config.icon, button: true, onClick: () => { press(); } };
    // v12: an array of control sets. (v13 keys them by name, tools too.)
    const tokenLayer = Array.isArray(controls) ? controls.find(c => c.name === "token") : controls?.tokens;
    if (!tokenLayer) return;
    if (Array.isArray(tokenLayer.tools)) tokenLayer.tools.push(tool);
    else if (tokenLayer.tools) tokenLayer.tools[TOOL] = { ...tool, order: Object.keys(tokenLayer.tools).length };
  });

  // Rebuild the toolbar only when what it should show has changed.
  let shownKey = null;
  function refresh() {
    if (!game.user?.isGM) return;
    const scene = canvas?.scene;
    const show = shouldShow({ isGM: true, scene, isOn });
    const key = show ? `${scene.id}|${scene.active}|${JSON.stringify(scene.flags?.[MOD]?.[FLAG] ?? null)}` : "";
    if (key === shownKey) return;
    shownKey = key;
    try { ui.controls?.initialize?.(); } catch (e) { console.warn(TAG, "toolbar refresh failed", e); }
  }

  Hooks.on("canvasReady", refresh);
  Hooks.on("oniGameStateChanged", refresh);
  Hooks.on("updateScene", (scene, changes) => {
    // Another scene became (or stopped being) the active one: the viewed scene's button follows.
    if (changes && "active" in changes) { refresh(); return; }
    if (scene?.id !== canvas?.scene?.id) return;
    const f = changes?.flags?.[MOD];
    if (f && (FLAG in f || `-=${FLAG}` in f)) refresh();
    else if (changes?.flags?.[`-=${MOD}`] !== undefined) refresh();
  });

  // A bad flag is reported once per scene to the GM's console (not to players).
  const reported = new Set();
  Hooks.on("canvasReady", () => {
    if (!game.user?.isGM) return;
    const scene = canvas?.scene;
    const raw = scene?.flags?.[MOD]?.[FLAG];
    if (raw == null || reported.has(scene.id)) return;
    const { errors } = parseConfig(raw);
    if (errors.length) { reported.add(scene.id); console.warn(TAG, `${scene.name}: ${errors.join("; ")}`); }
  });

  console.debug(TAG, "Loaded.");
})();
