// ============================================================================
// Title Screen — Main UI
//
// Transparent HUD layer that floats over the normal Foundry scene background.
// No dark overlay, no blur — the scene art shows through completely.
//
//   "pressany" → (any key / click) → "menu"
//   "menu"     → Load Game         → TitleScreen.LoadUI.open()
//   "menu"     → New Game          → TitleScreen.NewGame.choose() (the party lobby / an opening cutscene; else a stub)
//   "menu"     → Options           → TitleScreen.OptionsUI.open() (title-options-ui.js)
//   "menu"     → Quit              → TitleScreen.QuitUI.open()
//   "menu"     → ESC               → "pressany"
//
// Open via: TitleScreen.UI.open()  (called by title-bootstrap.js)
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][UI]";

  // ── Sounds ───────────────────────────────────────────────────────────────────
  const SFX = {
    anyKey:  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/check_start.wav",
    navigate:"https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/BattleCursor_4.wav",
    select:  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/file_selector_screen.wav",
    cancel:  "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/bond_cleared.wav",
  };
  function sfx(key) {
    try { AudioHelper?.play({ src: SFX[key], volume: 0.45, loop: false }); } catch {}
  }

  // ── Stylesheet ───────────────────────────────────────────────────────────────
  const CSS = `
    /* Transparent full-screen container — scene shows through entirely.
       pointer-events: none so scene canvas remains interactive underneath;
       child elements opt back in with pointer-events: auto. */
    #ts-overlay {
      position: fixed; inset: 0; z-index: 60;
      background: transparent;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      font-family: 'Lucida Console', 'Courier New', monospace;
      user-select: none;
      pointer-events: none;
    }

    /* === press any key === */
    .ts-pressany {
      pointer-events: auto;
      display: flex; flex-direction: column; align-items: center; gap: 0;
      cursor: pointer;
      margin-top: 30vh;
      animation: ts-fade-in 0.40s ease-out both;
    }
    .ts-pressany-prompt {
      font-size: 20px; letter-spacing: 8px; color: #e8dfc0;
      text-transform: uppercase;
      text-shadow:
        0 0 28px rgba(220,180,80,0.80),
        0 1px 6px rgba(0,0,0,0.95);
      animation: ts-pulse 1.8s ease-in-out infinite;
    }

    /* === menu === */
    .ts-menu {
      pointer-events: auto;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      animation: ts-fade-in 0.22s ease-out both;
    }
    .ts-menu-btn {
      min-width: 220px;
      padding: 12px 32px;
      font-family: inherit; font-size: 13px; letter-spacing: 5px;
      text-transform: uppercase; text-align: center;
      color: #d4c080;
      background: rgba(0,0,0,0.45);
      border: 1px solid rgba(180,150,60,0.35);
      border-radius: 2px;
      cursor: pointer;
      transition: color .12s, border-color .12s, background .12s, box-shadow .12s;
      text-shadow: 0 1px 3px rgba(0,0,0,0.80);
    }
    .ts-menu-btn:hover, .ts-menu-btn.is-focus {
      color: #f8eeaa;
      border-color: rgba(220,180,80,0.75);
      background: rgba(0,0,0,0.62);
      box-shadow: 0 0 18px rgba(220,180,80,0.22);
    }
    .ts-menu-btn.is-stub {
      opacity: 0.35; cursor: default; pointer-events: none;
    }

    /* === animations === */
    @keyframes ts-fade-in { from{opacity:0} to{opacity:1} }
    @keyframes ts-pulse {
      0%,100% { opacity: 0.30; }
      50%      { opacity: 1;   }
    }
  `;

  // ── Menu items ───────────────────────────────────────────────────────────────
  //
  // "New Game" is NOT the character creator (that is its own entry). It is live
  // only where the title stage names an opening cutscene, and only for the
  // primary GM (title-newgame.js); everywhere else it stays a greyed stub.
  const MENU_ITEMS = [
    { id: "new-game",         label: "New Game",         stub: true  },
    { id: "load-game",        label: "Load Game",        stub: false },
    { id: "create-character", label: "Create Character", stub: false },
    { id: "options",          label: "Options",          stub: false },
    { id: "quit",             label: "Quit",             stub: false },
  ];
  const menuItems = () => MENU_ITEMS.map((m) => (m.id === "new-game" ? { ...m, stub: !TS.NewGame?.available?.() } : m));

  // ── UI class ─────────────────────────────────────────────────────────────────

  class TitleUI {
    constructor() {
      this._el     = null;
      this._screen = "pressany";
      this._focus  = 0;
      this._keyFn  = this._onKey.bind(this);
    }

    // ── Lifecycle ───────────────────────────────────────────────────────────────

    open() {
      if (this._el) return;
      this._injectCSS();

      this._screen = "pressany";
      this._focus  = 0;

      this._el = document.createElement("div");
      this._el.id = "ts-overlay";
      // A game profile's title stage (title-stage.js) hosts the menu inside its
      // 16:9 layer; with no stage (Dragonslayer) it goes on the body as before.
      (TS.Stage?.uiHost?.() || document.body).appendChild(this._el);
      document.addEventListener("keydown", this._keyFn, { capture: true });

      this._render();
    }

    close(_skipAnim = false) {
      if (!this._el) return;
      // Simple immediate removal — no fade needed since scene is already visible
      this._el.remove();
      this._el     = null;
      this._screen = "pressany";
      this._focus  = 0;
      document.removeEventListener("keydown", this._keyFn, { capture: true });
    }

    _injectCSS() {
      if (document.getElementById("ts-overlay-css")) return;
      const s = document.createElement("style");
      s.id = "ts-overlay-css";
      s.textContent = CSS;
      document.head.appendChild(s);
    }

    // ── Rendering ───────────────────────────────────────────────────────────────

    _render() {
      if (!this._el) return;
      this._el.innerHTML = this._screen === "menu"
        ? this._htmlMenu()
        : this._htmlPressAny();
      this._bind();
      TS.Stage?.onScreen?.(this._screen);   // no-op without a title stage
    }

    _htmlPressAny() {
      return `<div class="ts-pressany" data-act="any">
        <div class="ts-pressany-prompt">— Press Any Key —</div>
      </div>`;
    }

    _htmlMenu() {
      const btns = menuItems().map((item, i) => {
        const focus = i === this._focus ? "is-focus" : "";
        const stub  = item.stub ? "is-stub" : "";
        return `<button class="ts-menu-btn ${focus} ${stub}" data-act="menu" data-id="${item.id}">${item.label}</button>`;
      }).join("");
      return `<div class="ts-menu">${btns}</div>`;
    }

    // ── Event binding ───────────────────────────────────────────────────────────

    _bind() {
      if (!this._el) return;

      this._el.querySelector("[data-act='any']")
        ?.addEventListener("click", () => this._advanceToMenu());

      this._el.querySelectorAll("[data-act='menu']").forEach((el, i) => {
        el.addEventListener("click", () => {
          if (el.classList.contains("is-stub")) return;
          this._focus = i;
          this._onSelect(el.dataset.id);
        });
        el.addEventListener("mouseenter", () => {
          if (el.classList.contains("is-stub")) return;
          sfx("navigate");
          this._focus = i;
          this._el.querySelectorAll("[data-act='menu']").forEach((b, j) =>
            b.classList.toggle("is-focus", j === i));
        });
      });
    }

    // ── Key handling ────────────────────────────────────────────────────────────

    _onKey(e) {
      if (!this._el) return;
      // Boot logos still up: their own handler reads the key (title-splash.js).
      if (TS.Splash?.active) return;
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return;

      if (TS.QuitUI?._el) return;
      if (TS.OptionsUI?.isOpen) return;   // the Options screen reads its own keys (title-options-ui.js)
      if (TS.LobbyUI?.isOpen) return;   // the New Game lobby reads its own keys (title-lobby-ui.js)
      // Other windows over the title, and anything being typed: Z and X are letters there.
      if (TS.ConfirmUI?._el || globalThis.SaveSystem?.UI?._el || TS.LoadUI?._waitEl) return;
      if (globalThis.FUCompanion?.api?.characterCreation?.isOpen) return;
      if (e.target?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      const k = TS.menuKey(e);

      if (this._screen === "pressany") {
        if (TS.LoadUI?._el) return;
        e.stopImmediatePropagation();
        this._advanceToMenu();
        return;
      }

      if (k === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        sfx("cancel");
        this._screen = "pressany";
        this._focus  = 0;
        this._render();
        return;
      }
      if (e.key === "ArrowDown") { e.preventDefault(); this._moveFocus(1);  return; }
      if (e.key === "ArrowUp")   { e.preventDefault(); this._moveFocus(-1); return; }
      if (k === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        const item = menuItems()[this._focus];
        if (item && !item.stub) this._onSelect(item.id);
      }
    }

    _moveFocus(dir) {
      const selectable = menuItems().reduce((acc, m, i) => { if (!m.stub) acc.push(i); return acc; }, []);
      const cur  = selectable.indexOf(this._focus);
      const next = selectable[Math.max(0, Math.min(selectable.length - 1, cur + dir))];
      if (next !== this._focus) {
        this._focus = next;
        sfx("navigate");
        this._el.querySelectorAll("[data-act='menu']").forEach((b, j) =>
          b.classList.toggle("is-focus", j === this._focus));
      }
    }

    // ── Actions ─────────────────────────────────────────────────────────────────

    /** Redraw the menu in place, keeping the focused entry. New Game's greyed state depends on who is
    *  connected (a GM must be there to run it), so a GM joining or leaving after the menu drew must
    *  update it (Oni 12-27: a player tab opened before the GM's stayed greyed). */
    refreshMenu() {
      if (!this._el || this._screen !== "menu") return;
      const items = menuItems();
      const id = MENU_ITEMS[this._focus]?.id;
      let i = items.findIndex((m) => m.id === id && !m.stub);
      if (i < 0) i = items.findIndex((m) => !m.stub);
      this._focus = Math.max(0, i);
      this._render();
    }

    _advanceToMenu() {
      sfx("anyKey");
      this._screen = "menu";
      this._focus  = menuItems().findIndex(m => !m.stub);
      this._render();
    }

    _onSelect(id) {
      sfx("select");
      switch (id) {
        case "load-game": TS.LoadUI.open();                               break;
        case "new-game":  (TS.NewGame?.choose ?? TS.NewGame?.start)?.();   break;
        case "options":   TS.OptionsUI?.open?.();                          break;
        case "quit":      TS.QuitUI.open();                                break;
        // Reached through the global API rather than an import: this file is a
        // plain script and loads before the module's esmodules. By click time
        // the API is registered; if it somehow is not, say so instead of
        // throwing into the console.
        case "create-character": {
          const cc = globalThis.FUCompanion?.api?.characterCreation ?? null;
          if (!cc) {
            console.warn(TAG, "Character Creation API unavailable.");
            ui.notifications?.error("Character creation is unavailable — the module did not finish loading.");
            break;
          }
          cc.open();
          break;
        }
      }
    }
  }

  TS.UI = new TitleUI();

  // Who is connected decides New Game's greyed state: redraw when a user comes or goes. The short delay
  // lets Foundry finish updating user.active first.
  Hooks.on("userConnected", () => setTimeout(() => TS.UI?.refreshMenu?.(), 300));

  console.debug(TAG, "UI loaded.");
})();
