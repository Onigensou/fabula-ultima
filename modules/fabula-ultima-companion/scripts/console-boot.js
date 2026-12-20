/**
 * [ONI] Console Boot — entering the game should feel like booting a console game.
 * ---------------------------------------------------------------------------
 * 1. Notification gate. Toasts from Foundry core and third-party modules never
 *    show; each one becomes a console line:
 *      [ONI][Notify] <source> <level>: <message>
 *    Our own toasts (this module, world macros) go to the console during the
 *    boot window and show normally after it.
 * 2. Boot dialogs. Known third-party "news" dialogs opened during boot are
 *    skipped (answered as if dismissed) and logged to the console.
 *    Monk's Player Settings "Data Sync" (a V1 Dialog.wait at ready) is
 *    answered "Ignore": the user's ignore-id is moved up to their save-id,
 *    exactly what its Ignore button does, so it stays quiet until a newer save.
 * 3. Start unpaused. Foundry pauses every world at launch; the main GM's client
 *    unpauses for everyone on its first entry in this tab.
 * 4. Chat sidebar collapsed on every client at ready (chat = ledger only).
 *
 * World setting "consoleBoot" (Configure Settings) turns all of it off for dev
 * sessions; it needs a reload.
 *
 * Load order: registered right after _console-tap.js. It patches
 * Notifications.prototype.notify at script load, BEFORE client-health.js wraps
 * the ui.notifications instance at ready. The chain is then:
 *   client-health (records warn/error) → this gate → Foundry core
 * so the health log still sees every warning and error.
 *
 * API: FUCompanion.api.consoleBoot = { log(), enabled(), booting() }
 */
(() => {
  const MOD = "fabula-ultima-companion";
  const TAG = "[ONI][Notify]";
  const SETTING = "consoleBoot";
  const BOOT_WINDOW_MS = 20000;      // after ready, our own toasts still go to the console
  const LOG_MAX = 200;
  // Our own wrappers around ui.notifications: skipped when finding the sender.
  //   client-health.js        → instance notify (health "notice" log)
  //   csb-derivation-perf.js  → instance warn (dedupes CSB "Item template has been deleted")
  const SELF_FILES = /\/(client-health|console-boot|csb-derivation-perf)\.js/;

  // Modules whose dialogs are skipped while booting (answered as dismissed).
  const BOOT_DIALOG_BLOCK = new Set(["theripper-premium-hub"]);
  // V1 Dialog.wait at boot, by module → what to do instead of showing it.
  // Monk's Player Settings "Data Sync": every user already had ignore-id set
  // (12-19), but its save-id moves up on every client-settings save, so a stale
  // ignore-id brought the dialog back. Answer it the way its Ignore button does.
  const MPS = "monks-player-settings";
  const BOOT_DIALOG_V1 = new Map([[MPS, (title) => {
    if (title !== "Data Sync") return false;
    try {
      const saveId = game.user?.flags?.[MPS]?.["save-id"] || 0;
      game.user?.update?.({ [`flags.${MPS}.ignore-id`]: saveId })?.catch?.(() => {});
    } catch (_) {}
    return true;
  }]]);

  const log = [];
  let readyAt = null;

  function enabled() {
    try { return game.settings.get(MOD, SETTING) !== false; }
    catch (_) { return true; }       // not registered / not loaded yet: default on
  }
  const booting = () => readyAt === null || Date.now() - readyAt < BOOT_WINDOW_MS;

  // Who raised it: the first module frame that isn't a wrapper of ours.
  // No module frame but an eval'd frame = a world macro = ours.
  function sourceOf(stack) {
    const frames = String(stack ?? "").split("\n").slice(1);
    let evalFrame = false;
    for (const f of frames) {
      if (SELF_FILES.test(f)) continue;
      const m = f.match(/\/(modules|systems)\/([^/]+)\//);
      if (m) return m[2];
      if (/\beval\b|<anonymous>|AsyncFunction/.test(f)) evalFrame = true;
    }
    return evalFrame ? "macro" : "core";
  }
  const isOurs = (src) => src === MOD || src === "macro";

  function record(entry) {
    log.push(entry);
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  }

  // ── 1. Notification gate ────────────────────────────────────────────────
  // A top-level class in foundry.js: a global binding, not a globalThis property.
  const N = typeof Notifications !== "undefined" ? Notifications : globalThis.Notifications;
  if (N?.prototype?.notify && !N.prototype.notify.__fucConsoleBoot) {
    const orig = N.prototype.notify;
    let fakeId = 1e9;
    const gate = function (message, type = "info", options = {}) {
      try {
        if (enabled()) {
          const src = sourceOf(new Error().stack);
          if (!isOurs(src) || booting()) {
            let msg = message;
            if (options?.localize) { try { msg = game.i18n.localize(message); } catch (_) {} }
            msg = String(msg ?? "");
            const level = ["info", "warning", "error"].includes(type) ? type : "info";
            record({ t: Date.now(), source: src, level, message: msg.slice(0, 500), boot: booting() });
            const fn = level === "error" ? console.error : level === "warning" ? console.warn : console.info;
            fn(`${TAG} ${src} ${level}: ${msg}`);
            return fakeId++;
          }
        }
      } catch (_) { /* the gate never breaks a toast */ }
      return orig.call(this, message, type, options);
    };
    gate.__fucConsoleBoot = true;
    N.prototype.notify = gate;
  }

  // ── 2. Boot dialogs ─────────────────────────────────────────────────────
  function blockBootDialogs() {
    const D2 = foundry.applications?.api?.DialogV2;
    if (!D2 || D2.__fucConsoleBoot) return;
    const wrap = (name) => {
      const orig = D2[name];
      if (typeof orig !== "function") return;
      D2[name] = function (options = {}) {
        try {
          if (enabled() && booting()) {
            const src = sourceOf(new Error().stack);
            if (BOOT_DIALOG_BLOCK.has(src)) {
              const title = String(options?.window?.title ?? "");
              const doc = new DOMParser().parseFromString(String(options?.content ?? ""), "text/html");
              const text = (doc.body?.textContent || "").replace(/\s+/g, " ").trim();
              record({ t: Date.now(), source: src, level: "dialog", message: `${title} — ${text}`.slice(0, 500), boot: true });
              console.info(`[ONI][ConsoleBoot] skipped boot dialog from ${src}: ${title} — ${text.slice(0, 400)}`);
              return Promise.resolve(null);
            }
          }
        } catch (_) {}
        return orig.apply(this, arguments);
      };
    };
    wrap("prompt"); wrap("confirm"); wrap("wait");
    D2.__fucConsoleBoot = true;
  }

  // V1 Dialog.wait (Monk's modules still use it). A top-level class in
  // foundry.js: a global binding, not a globalThis property.
  function blockBootDialogsV1() {
    const D1 = typeof Dialog !== "undefined" ? Dialog : globalThis.Dialog;
    if (!D1 || typeof D1.wait !== "function" || D1.wait.__fucConsoleBoot) return;
    const orig = D1.wait;
    const wait = function (data = {}, options = {}) {
      try {
        if (enabled() && booting()) {
          const src = sourceOf(new Error().stack);
          const handle = BOOT_DIALOG_V1.get(src);
          const title = String(data?.title ?? "");
          if (handle && handle(title)) {
            record({ t: Date.now(), source: src, level: "dialog", message: `${title} (answered Ignore)`, boot: true });
            console.info(`[ONI][ConsoleBoot] skipped boot dialog from ${src}: ${title} (answered Ignore)`);
            return Promise.resolve(null);
          }
        }
      } catch (_) {}
      return orig.apply(this, arguments);
    };
    wait.__fucConsoleBoot = true;
    D1.wait = wait;
  }

  // ── Setting + API ───────────────────────────────────────────────────────
  Hooks.once("init", () => {
    game.settings.register(MOD, SETTING, {
      name: "Console-style boot",
      hint: "Entering the game shows no Foundry or module notifications (they go to the console), skips module news dialogs, starts unpaused and collapses the chat sidebar. Turn off for dev sessions.",
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      requiresReload: true,
    });
    blockBootDialogs();
    blockBootDialogsV1();
  });

  // ── 3 + 4. Unpause + collapse sidebar ───────────────────────────────────
  Hooks.once("ready", () => {
    readyAt = Date.now();
    globalThis.FUCompanion     = globalThis.FUCompanion || {};
    globalThis.FUCompanion.api = globalThis.FUCompanion.api || {};
    globalThis.FUCompanion.api.consoleBoot = { log: () => log.slice(), enabled, booting };
    if (!enabled()) return;

    try { if (ui.sidebar && !ui.sidebar._collapsed) ui.sidebar.collapse(); }
    catch (e) { console.warn("[ONI][ConsoleBoot] sidebar collapse failed", e); }

    // Only the main GM, and only on its first entry in this tab: a reload
    // after the GM paused on purpose must not undo that pause.
    try {
      const key = `fu.consoleBoot.unpaused.${game.world.id}`;
      const mainGM = game.users.activeGM;
      if (game.user.isGM && mainGM?.id === game.user.id && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, String(Date.now()));
        if (game.paused) {
          game.togglePause(false, true);
          console.info("[ONI][ConsoleBoot] unpaused the world for everyone (first GM entry).");
        }
      }
    } catch (e) { console.warn("[ONI][ConsoleBoot] unpause failed", e); }
  });
})();
