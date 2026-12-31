// ============================================================================
// [BattleEnd: SummaryUI Listener] • Foundry VTT v12
// ----------------------------------------------------------------------------
// Run this ONCE per client per session (include in your Dev Bootstrap).
// Listens for socket messages and renders the BattleEnd "Victory Summary" UI.
//
// UI Layers (requested):
// Dim (lowest) >>> Panel >>> Title + Footer >>> Token Sprite >>> Level Up Text
//
// Footer Stats (NEW):
// - Total Damage (dummy, roll 0 -> value)
// - Total Healing (dummy, roll 0 -> value)
// - Total Zenit (REAL: sum of zenit gains in payload, roll 0 -> value)
// - Total Round (dummy for now; fades in with footer)
// - Rank (dummy; label fades first, letter scales in with anticipation delay)
//
// Animations:
// - Title wipe-in + dim fade-in
// - Cards slide/fade in with sprite lead
// - EXP animations (segments) -> Zenit animations (per actor)
// - Footer appears after panels, number rolls start
// - Hold, then outro (wipe out + fade out)
//
// NOTE:
// - Total Round is left as dummy until your payload stores combat.round snapshot.
// - Rank / Damage / Healing are left as dummy until you wire logic.
// ============================================================================

Hooks.once("ready", () => {
  const DEBUG = false;
  const tag = "[BattleEnd:SummaryUI:Listener]";
  const log = (...a) => DEBUG && console.log(tag, ...a);

  const MODULE_ID = "fabula-ultima-companion";
  const SOCKET_CHANNEL = `module.${MODULE_ID}`;
  const MSG_TYPE = "ONI_BATTLEEND_SUMMARY_UI";

  // Sprite videos -> video canvas (a visible <video> drops the page to 30 Hz). Classic script, so the
  // shared module is loaded lazily; until it arrives (or if it fails) the plain <video> keeps playing.
  let _vcMod = null;
  const _vcLoad = import(`/modules/${MODULE_ID}/scripts/battle-director/video-canvas.js`).then((m) => (_vcMod = m)).catch(() => null);
  const hydrateVideos = (root, sel) => { if (_vcMod) _vcMod.hydrateVideoCanvases(root, sel); else _vcLoad.then((m) => { m?.hydrateVideoCanvases(root, sel); }); };
  const releaseVideos = (root) => { try { _vcMod?.releaseVideoCanvasesIn(root); } catch {} };

  // ---------------------------------------------------------------------------
  // CONFIG (match your SummaryUI_Designer / Tuner)
  // ---------------------------------------------------------------------------
  const LOCK_INTERACTIONS_DEFAULT = true;

  // scaling
  const PANEL_SCALE = 1.25;
  const TITLE_SCALE = 1.3;
  const LEVELUP_SCALE = 2;

  // NEW: nudge LEVEL UP! position (relative to each card)
  const LEVELUP_NUDGE_LEFT = 0; // px (+ = right, - = left)
  const LEVELUP_NUDGE_TOP  = 3; // px (+ = down,  - = up)

  // Dim overlay
  const DIM_OPACITY = 0.28;

  // Title animation (Victory)
  const TITLE_EASE_MS = 1500;
  const TITLE_OUT_MS = 360;
  const TITLE_AFTER_PAUSE_MS = 50;

  // Panel animation
  const INTRO_STAGGER_MS = 120;
  const INTRO_EASE_MS = 520;

  // Sprite animation
  const SPRITE_EASE_MS = 520;
  const SPRITE_LEAD_MS = 80;

  // Footer animation
  const FOOTER_EASE_MS = 420;
  const FOOTER_AFTER_PANELS_MS = 120;

  // Footer number roll timing
  const DAMAGE_ROLL_MS = 900;
  const HEALING_ROLL_MS = 900;
  const ZENIT_ROLL_MS = 900;

  // Rank anticipation
  const RANK_LETTER_DELAY_MS = 520;
  const RANK_SCALE_FROM = 1.75;

  // sprite positioning
  const SPRITE_SIZE = 135;
  const SPRITE_LEFT = -42;
  const SPRITE_TOP  = -54;

  // reserve space so sprite doesn't cover text/bars
  const SPRITE_RESERVE_TOP  = 10;
  const SPRITE_RESERVE_LEFT = 47;

  // underline toggle
  const TITLE_UNDERLINE_ENABLED = false;

  // Behavior guard
  const MIN_VISIBLE_AFTER_INTRO_MS = 5000;

  // ---------------------------------------------------------------------------
  // Dummy footer data (wire later)
  // ---------------------------------------------------------------------------
  const DUMMY_TOTAL_DAMAGE = 0;
  const DUMMY_TOTAL_HEALING = 0;
  const DUMMY_TOTAL_ROUNDS = "—";
  const DUMMY_RANK_LETTER = "S";

  // ---------------------------------------------------------------------------
  // Tick SFX (metronome while EXP + per-actor Zenit animates)
  // ---------------------------------------------------------------------------
  const TICK_SFX_SRC = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/System_Tick.mp3";

  function createTickPool({ poolSize = 4, volume = 0.55, playbackRate = 1.0 } = {}) {
    const pool = [];
    const vol = Math.max(0, Math.min(1, Number(volume)));
    const rate = Math.max(0.5, Math.min(4.0, Number(playbackRate)));

    for (let i = 0; i < poolSize; i++) {
      const a = new FUVolume.Audio(TICK_SFX_SRC);
      a.preload = "auto";
      a.loop = false;
      a.volume = vol;
      a.playbackRate = rate;
      pool.push(a);
    }
    return pool;
  }

  function startTickMetronome({
    intervalMs = 72,
  } = {}) {
    try {
      const ms = Math.max(30, Number(intervalMs) || 72);
      // Reuse the hoisted pool — elements are already preloaded from install time.
      const pool = __TICK_POOL__;

      const timerId = setInterval(() => {
        const a = pool[__TICK_POOL_IDX__];
        __TICK_POOL_IDX__ = (__TICK_POOL_IDX__ + 1) % pool.length;
        try {
          a.pause();
          a.currentTime = 0;
          a.play().catch(() => {});
        } catch {}
      }, ms);

      return { timerId, pool };
    } catch (err) {
      console.warn(`${tag} Tick metronome start failed:`, err);
      return null;
    }
  }

  function stopTickMetronome(metro) {
    try {
      if (!metro) return;
      if (metro.timerId) clearInterval(metro.timerId);

      const pool = Array.isArray(metro.pool) ? metro.pool : [];
      for (const a of pool) {
        try {
          a.pause();
          a.currentTime = 0;
          // NOTE: do NOT set a.src = "" — pool is the shared hoisted instance and
          // clearing src would release preloaded audio data, forcing a refetch next run.
        } catch {}
      }
    } catch (err) {
      console.warn(`${tag} Tick metronome stop failed:`, err);
    }
  }

  // ---------------------------------------------------------------------------
  // Level Up SFX (play exactly when LEVEL UP flash happens)
  // ---------------------------------------------------------------------------
  const LEVELUP_SFX_SRC = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/SE_SYS_Upgrade_New_success2.ogg";

  function createLevelUpPool({ poolSize = 6, volume = 0.5, playbackRate = 1.0 } = {}) {
    const pool = [];
    const vol = Math.max(0, Math.min(1, Number(volume)));
    const rate = Math.max(0.5, Math.min(4.0, Number(playbackRate)));

    for (let i = 0; i < poolSize; i++) {
      const a = new FUVolume.Audio(LEVELUP_SFX_SRC);
      a.preload = "auto";
      a.loop = false;
      a.volume = vol;
      a.playbackRate = rate;
      pool.push(a);
    }
    return pool;
  }

  const __LEVELUP_POOL__ = createLevelUpPool({ poolSize: 6, volume: 0.8, playbackRate: 1.0 });
  let __LEVELUP_POOL_IDX__ = 0;

  // Tick pool hoisted to install time (same pattern as level-up pool) so Audio elements
  // are preloaded before the first battle ends rather than allocated fresh each run.
  const __TICK_POOL__ = createTickPool({ poolSize: 4, volume: 0.55, playbackRate: 1.35 });
  let __TICK_POOL_IDX__ = 0;

  // Dedupe guard: only allow ONE level-up sound per animation frame
  let __LEVELUP_SFX_SCHEDULED__ = false;

  function playLevelUpSfx() {
    try {
      if (__LEVELUP_SFX_SCHEDULED__ === true) return;
      __LEVELUP_SFX_SCHEDULED__ = true;

      requestAnimationFrame(() => {
        __LEVELUP_SFX_SCHEDULED__ = false;

        const pool = __LEVELUP_POOL__;
        if (!Array.isArray(pool) || !pool.length) return;

        const a = pool[__LEVELUP_POOL_IDX__];
        __LEVELUP_POOL_IDX__ = (__LEVELUP_POOL_IDX__ + 1) % pool.length;

        a.pause();
        a.currentTime = 0;
        a.play().catch(() => {});
      });
    } catch (err) {
      __LEVELUP_SFX_SCHEDULED__ = false;
      console.warn(`${tag} LevelUp SFX play failed:`, err);
    }
  }

  // ---------------------------------------------------------------------------
  // Idempotent install guard
  // ---------------------------------------------------------------------------
  if (window.__ONI_BATTLEEND_SUMMARYUI_LISTENER_INSTALLED__ === true) {
    ui.notifications?.info?.("BattleEnd SummaryUI Listener: already installed on this client.");
    log("Already installed.");
    return;
  }
  window.__ONI_BATTLEEND_SUMMARYUI_LISTENER_INSTALLED__ = true;

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
    const sleep = (ms) => new Promise(r => setTimeout(r, Math.max(0, Number(ms) || 0)));

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  function safeInt(v, fallback = 0) {
    const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
    return Number.isFinite(n) ? Math.floor(n) : fallback;
  }

  function isVideoSrc(src) {
    const s = String(src || "").toLowerCase();
    return s.endsWith(".webm") || s.endsWith(".mp4");
  }

  // EXP -> percent:
  // in your system: expStart=1, levelUpAt=10, progress = (exp - 1) / 9
  function expToPct(exp, expStart, levelUpAt) {
    const start = Number(expStart);
    const cap = Number(levelUpAt);
    const denom = Math.max(1e-6, (cap - start));
    const t = (Number(exp) - start) / denom;
    return clamp(t * 100, 0, 100);
  }

  // ---------------------------------------------------------------------------
  // Safe RAF tween helper
  // - Uses requestAnimationFrame when available
  // - But also force-finishes after duration + buffer
  //   so background tabs cannot stall forever
  // ---------------------------------------------------------------------------
  function runSafeRafTween(durationMs, onUpdate, { onFinish = null, label = "rafTween" } = {}) {
    const d = Math.max(1, Number(durationMs) || 0);

    return new Promise((resolve) => {
      let finished = false;
      let rafId = null;
      let timeoutId = null;
      const start = performance.now();

      const finish = () => {
        if (finished) return;
        finished = true;

        try {
          if (rafId != null) cancelAnimationFrame(rafId);
        } catch (_) {}

        try {
          if (timeoutId != null) clearTimeout(timeoutId);
        } catch (_) {}

        try {
          onUpdate(1);
        } catch (_) {}

        try {
          if (typeof onFinish === "function") onFinish();
        } catch (_) {}

        resolve();
      };

      const tick = (now) => {
        if (finished) return;

        const u = clamp((now - start) / d, 0, 1);

        try {
          onUpdate(u);
        } catch (err) {
          console.warn(`${tag} ${label} frame failed:`, err);
          finish();
          return;
        }

        if (u >= 1) {
          finish();
          return;
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);

      // Background-tab safety:
      // if RAF gets throttled/stalled, finish anyway
      timeoutId = setTimeout(() => {
        console.warn(`${tag} ${label} fallback resolve`);
        finish();
      }, d + 1200);
    });
  }

  function animateNumber(el, to, { from = 0, duration = 800, formatter = (n) => String(n) } = {}) {
    if (!el) return Promise.resolve();

    const a = Number(from) || 0;
    const b = Number(to) || 0;

    return runSafeRafTween(duration, (u) => {
      if (!el.isConnected) return;
      const e = 1 - Math.pow(1 - u, 3); // easeOutCubic
      const v = a + (b - a) * e;
      el.textContent = formatter(Math.round(v));
    }, {
      label: "animateNumber",
      onFinish: () => {
        if (el.isConnected) {
          el.textContent = formatter(Math.round(b));
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // CSS injection (matches your Designer)
  // ---------------------------------------------------------------------------
  function ensureStyles() {
    const id = "oni-battleend-summaryui-style";
    const old = document.getElementById(id);
    // CSS is entirely static (all values are session-constants). Skip recreation after first install.
    if (old) return;

    const underlineDisplay = TITLE_UNDERLINE_ENABLED ? "block" : "none";

    // scaling compensation (TITLE_SCALE + LEVELUP_SCALE remain independent)
    const __panelScale = Math.max(0.01, Number(PANEL_SCALE) || 1);
    const __titleScaleEff   = (Number(TITLE_SCALE)   || 1) / __panelScale;
    const __levelupScaleEff = (Number(LEVELUP_SCALE) || 1) / __panelScale;

    const css = `
      :root {
        --oni-sum-bg: rgba(8, 10, 14, 0.62);
        --oni-sum-border: rgba(255,255,255,0.18);
        --oni-sum-text: rgba(255,255,255,0.92);
        --oni-sum-sub: rgba(255,255,255,0.72);
        --oni-sum-accent: rgba(255, 210, 120, 0.95);
        --oni-sum-bar-bg: rgba(255,255,255,0.14);
        --oni-sum-bar-fill: rgba(255, 210, 120, 0.95);
        --oni-sum-shadow: 0 10px 30px rgba(0,0,0,0.35);

        --oni-panel-scale: ${__panelScale};
        --oni-title-scale: ${__titleScaleEff};
        --oni-levelup-scale: ${__levelupScaleEff};

        --oni-levelup-nudge-x: ${LEVELUP_NUDGE_LEFT}px;
        --oni-levelup-nudge-y: ${LEVELUP_NUDGE_TOP}px;
      }

      .oni-sum-root {
        position: fixed;
        inset: 0;
        z-index: 100000;
        pointer-events: none;
        font-family: "Signika", "Segoe UI", sans-serif;
      }

      /* ==========================================================
         LAYER 0: DIM (LOWEST)
      ========================================================== */
      .oni-sum-dim {
        position: absolute;
        inset: 0;
        background: rgba(0,0,0,1);
        opacity: 0;
        transition: opacity ${TITLE_EASE_MS}ms ease-in-out;
        pointer-events: none;
        z-index: 0;
      }
      .oni-sum-dim.is-in { opacity: ${DIM_OPACITY}; }
      .oni-sum-dim.is-out {
        opacity: 0;
        transition: opacity ${TITLE_OUT_MS}ms ease-in-out;
      }

      /* blocks interactions if enabled */
      .oni-sum-lock {
        position: absolute;
        inset: 0;
        pointer-events: auto;
        background: rgba(0,0,0,0.0);
        z-index: 10;
      }

      /* scaled wrapper */
      .oni-sum-ui {
        position: absolute;
        inset: 0;
        transform: scale(var(--oni-panel-scale));
        transform-origin: top left;
        pointer-events: none;
        z-index: 1;
      }

      .oni-sum-grid {
        position: absolute;
        left: 28px;
        top: 180px;
        width: 520px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        grid-auto-rows: auto;
        gap: 12px;
      }

      /* ==========================================================
         LAYER 1: PANEL
      ========================================================== */
      .oni-sum-item { position: relative; }

      .oni-sum-card {
        background: var(--oni-sum-bg);
        border: 1px solid var(--oni-sum-border);
        border-radius: 12px;
        box-shadow: var(--oni-sum-shadow);
        padding: calc(12px + ${SPRITE_RESERVE_TOP}px) 14px 12px 14px;
        opacity: 0;
        transform: translateX(-42px);
        transition: opacity ${INTRO_EASE_MS}ms ease, transform ${INTRO_EASE_MS}ms ease;
        overflow: hidden;
        position: relative;
        z-index: 1;
      }

      .oni-sum-item .oni-sum-card {
        padding-left: calc(14px + ${SPRITE_RESERVE_LEFT}px);
      }

      .oni-sum-card.is-in { opacity: 1; transform: translateX(0px); }
      .oni-sum-card.is-out {
        opacity: 0;
        transform: translateX(-42px);
        transition: opacity 360ms ease-in-out, transform 360ms ease-in-out;
      }

      /* ==========================================================
         FOOTER STATS (same z as TITLE)
      ========================================================== */
      .oni-sum-footer {
        position: absolute;
        left: 28px;
        width: 520px;
        top: 0px;
        z-index: 2;
        pointer-events: none;

        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;

        opacity: 0;
        transform: translateY(8px);
        transition: opacity ${FOOTER_EASE_MS}ms ease, transform ${FOOTER_EASE_MS}ms ease;
      }
      .oni-sum-footer.is-in { opacity: 1; transform: translateY(0px); }
      .oni-sum-footer.is-out {
        opacity: 0;
        transform: translateY(8px);
        transition: opacity 280ms ease, transform 280ms ease;
      }

      .oni-sum-foot-row {
        width: 520px;
        display: flex;
        justify-content: flex-end;
        align-items: baseline;
        gap: 10px;
        text-align: right;
      }

      .oni-sum-foot-label {
        color: var(--oni-sum-sub);
        font-weight: 900;
        font-size: 12px;
        letter-spacing: 0.6px;
        text-transform: uppercase;
        opacity: 0.95;
        text-shadow:
          -1px  0px 0 rgba(0,0,0,0.85),
           1px  0px 0 rgba(0,0,0,0.85),
           0px -1px 0 rgba(0,0,0,0.85),
           0px  1px 0 rgba(0,0,0,0.85),
           0 2px 0 rgba(0,0,0,0.35);
      }

      .oni-sum-foot-value {
        color: var(--oni-sum-text);
        font-weight: 1000;
        font-size: 16px;
        font-variant-numeric: tabular-nums;
        min-width: 64px;
        text-shadow:
          -1px  0px 0 rgba(0,0,0,0.85),
           1px  0px 0 rgba(0,0,0,0.85),
           0px -1px 0 rgba(0,0,0,0.85),
           0px  1px 0 rgba(0,0,0,0.85),
           0 2px 0 rgba(0,0,0,0.35);
      }

      .oni-sum-rank-row {
        width: 520px;
        display: flex;
        justify-content: flex-end;
        align-items: baseline;
        gap: 12px;
        margin-top: 4px;
      }

      .oni-sum-rank-label {
        color: rgba(255,255,255,0.86);
        font-weight: 1000;
        font-size: 18px;
        letter-spacing: 1px;
        text-transform: uppercase;
        text-shadow:
          -1px  0px 0 rgba(0,0,0,0.85),
           1px  0px 0 rgba(0,0,0,0.85),
           0px -1px 0 rgba(0,0,0,0.85),
           0px  1px 0 rgba(0,0,0,0.85),
           0 2px 0 rgba(0,0,0,0.35);

        opacity: 0;
        transform: translateY(6px);
        transition: opacity 320ms ease, transform 320ms ease;
        transition-delay: 0ms;
      }

      .oni-sum-footer.is-in .oni-sum-rank-label {
        opacity: 1;
        transform: translateY(0px);
      }

      .oni-sum-rank-letter {
        color: rgba(255,255,255,0.98);
        font-weight: 1100;
        font-size: 54px;
        letter-spacing: 2px;
        line-height: 1;

        text-shadow:
          -2px  0px 0 rgba(0,0,0,0.80),
           2px  0px 0 rgba(0,0,0,0.80),
           0px -2px 0 rgba(0,0,0,0.80),
           0px  2px 0 rgba(0,0,0,0.80),
           0 6px 0 rgba(0,0,0,0.40),
           0 16px 34px rgba(0,0,0,0.35);

        opacity: 0;
        transform: scale(${RANK_SCALE_FROM});
        transform-origin: right bottom;

        transition:
          opacity 360ms ease,
          transform 520ms ease;

        transition-delay: ${RANK_LETTER_DELAY_MS}ms;
      }

      .oni-sum-footer.is-in .oni-sum-rank-letter {
        opacity: 1;
        transform: scale(1);
      }

      /* ==========================================================
         LAYER 2: TITLE
      ========================================================== */
      .oni-sum-title {
        position: absolute;
        left: 0;
        top: 80px;
        width: 100vw;
        padding-left: 28px;
        pointer-events: none;
        z-index: 2;

        clip-path: inset(0 100% 0 0);
        will-change: clip-path;
        transform: translateY(-6px);
        transition:
          clip-path ${TITLE_EASE_MS}ms ease-in-out,
          transform ${TITLE_EASE_MS}ms ease-in-out;
      }

      .oni-sum-title-inner {
        display: inline-block;
        transform: scale(var(--oni-title-scale));
        transform-origin: left top;

        font-weight: 1000;
        font-size: 42px;
        letter-spacing: 2px;
        color: rgba(255,255,255,0.98);

        text-shadow:
          -2px  0px 0 rgba(0,0,0,0.75),
           2px  0px 0 rgba(0,0,0,0.75),
           0px -2px 0 rgba(0,0,0,0.75),
           0px  2px 0 rgba(0,0,0,0.75),
          -2px -2px 0 rgba(0,0,0,0.65),
           2px -2px 0 rgba(0,0,0,0.65),
          -2px  2px 0 rgba(0,0,0,0.65),
           2px  2px 0 rgba(0,0,0,0.65),
           0 3px 0 rgba(0,0,0,0.55),
           0 12px 28px rgba(0,0,0,0.35);
      }

      .oni-sum-title::after {
        content: "";
        display: ${underlineDisplay};
        position: absolute;
        left: -80px;
        right: 0;
        top: calc(100% + 10px);
        height: 4px;
        pointer-events: none;
        background: linear-gradient(
          90deg,
          rgba(255,255,255,0.98) 0%,
          rgba(255,255,255,0.78) 28%,
          rgba(255,255,255,0.45) 52%,
          rgba(255,255,255,0.00) 100%
        );
        box-shadow:
          0 0 10px rgba(255,255,255,0.10),
          0 2px 0 rgba(0,0,0,0.22);
      }

      .oni-sum-title.is-in {
        clip-path: inset(0 0% 0 0);
        transform: translateY(0px);
      }

      .oni-sum-title.is-out {
        clip-path: inset(0 100% 0 0);
        transform: translateY(-4px);
        transition:
          clip-path ${TITLE_OUT_MS}ms ease-in-out,
          transform ${TITLE_OUT_MS}ms ease-in-out;
      }

      /* ==========================================================
         LAYER 3: TOKEN SPRITE
      ========================================================== */
      .oni-sum-sprite {
        position: absolute;
        left: ${SPRITE_LEFT}px;
        top: ${SPRITE_TOP}px;
        width: ${SPRITE_SIZE}px;
        height: ${SPRITE_SIZE}px;
        z-index: 3;
        pointer-events: none;
        background: transparent !important;
        border: none !important;
        outline: none !important;
        box-shadow: none !important;
        overflow: visible;

        opacity: 0;
        transform: translateX(-18px) translateY(-10px) scale(0.985);
        transition: opacity ${SPRITE_EASE_MS}ms ease, transform ${SPRITE_EASE_MS}ms ease;
      }
      .oni-sum-sprite.is-in { opacity: 1; transform: translateX(0px) translateY(0px) scale(1); }
      .oni-sum-sprite.is-out {
        opacity: 0;
        transform: translateX(-14px) translateY(-6px) scale(0.99);
        transition: opacity 360ms ease-in-out, transform 360ms ease-in-out;
      }

      .oni-sum-sprite img,
      .oni-sum-sprite video,
      .oni-sum-sprite canvas {
        width: 100%;
        height: 100%;
        display: block;
        object-fit: contain;
        background: transparent !important;
        border: none !important;
        outline: none !important;
        box-shadow: none !important;
        filter: none !important;
      }

      /* ==========================================================
         LAYER 4: LEVEL UP TEXT (HIGHEST)
      ========================================================== */
      .oni-sum-levelup-float {
        position: absolute;
        left: 0;
        right: 0;
        top: -18px;
        z-index: 4;
        pointer-events: none;

        padding: 0 12px;
        text-align: center;

        font-weight: 1000;
        font-size: 18px;
        letter-spacing: 1px;
        color: rgba(255,255,255,0.96);

        text-shadow:
          -1px  0px 0 rgba(0,0,0,0.85),
           1px  0px 0 rgba(0,0,0,0.85),
           0px -1px 0 rgba(0,0,0,0.85),
           0px  1px 0 rgba(0,0,0,0.85),
          -1px -1px 0 rgba(0,0,0,0.70),
           1px -1px 0 rgba(0,0,0,0.70),
          -1px  1px 0 rgba(0,0,0,0.70),
           1px  1px 0 rgba(0,0,0,0.70),
           0 2px 0 rgba(0,0,0,0.35);

        opacity: 0;
        transform:
          translate(var(--oni-levelup-nudge-x), var(--oni-levelup-nudge-y))
          scale(var(--oni-levelup-scale));
        transform-origin: center top;
      }

      .oni-sum-levelup-float.is-show {
        animation: oniSumLevelUpFloat 3600ms ease-in-out forwards;
      }

      @keyframes oniSumLevelUpFloat {
        0% {
          opacity: 0;
          transform:
            translate(var(--oni-levelup-nudge-x), calc(var(--oni-levelup-nudge-y) - 10px))
            scale(calc(var(--oni-levelup-scale) * 0.98));
        }
        8% {
          opacity: 1;
          transform:
            translate(var(--oni-levelup-nudge-x), var(--oni-levelup-nudge-y))
            scale(calc(var(--oni-levelup-scale) * 1.00));
        }
        92% {
          opacity: 1;
          transform:
            translate(var(--oni-levelup-nudge-x), var(--oni-levelup-nudge-y))
            scale(calc(var(--oni-levelup-scale) * 1.02));
        }
        100% {
          opacity: 0;
          transform:
            translate(var(--oni-levelup-nudge-x), calc(var(--oni-levelup-nudge-y) - 8px))
            scale(calc(var(--oni-levelup-scale) * 0.99));
        }
      }

      /* panel content */
      .oni-sum-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 10px;
      }

      .oni-sum-name {
        color: var(--oni-sum-text);
        font-weight: 800;
        font-size: 18px;
        letter-spacing: 0.2px;
        text-shadow: 0 1px 0 rgba(0,0,0,0.35);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 320px;
      }

      .oni-sum-lv {
        color: var(--oni-sum-sub);
        font-weight: 800;
        font-size: 13px;
        display: flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
      }
      .oni-sum-lv strong { color: var(--oni-sum-text); font-size: 16px; }

      .oni-sum-exp-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .oni-sum-exp-label {
        color: var(--oni-sum-sub);
        font-weight: 800;
        font-size: 12px;
        letter-spacing: 0.6px;
        text-transform: uppercase;
      }

      .oni-sum-exp-pct {
        color: var(--oni-sum-text);
        font-weight: 900;
        font-size: 14px;
        min-width: 56px;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .oni-sum-bar {
        margin-top: 6px;
        height: 10px;
        background: var(--oni-sum-bar-bg);
        border-radius: 999px;
        overflow: hidden;
        border: 1px solid rgba(255,255,255,0.14);
      }

      .oni-sum-bar-fill {
        height: 100%;
        width: 0%;
        background: var(--oni-sum-bar-fill);
        border-radius: 999px;
        box-shadow: 0 0 14px rgba(255, 210, 120, 0.28);
      }

      .oni-sum-zenit-row {
        margin-top: 10px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
      }

      .oni-sum-zenit-icon {
        width: 28px;
        height: 28px;
        object-fit: contain;
        background: transparent !important;
        border: none !important;
        outline: none !important;
        box-shadow: none !important;
        filter: none !important;
        display: block;
        opacity: 1;
      }

      .oni-sum-zenit-num {
        color: var(--oni-sum-text);
        font-weight: 1000;
        font-size: 16px;
        letter-spacing: 0.2px;
        font-variant-numeric: tabular-nums;
        text-shadow: 0 1px 0 rgba(0,0,0,0.35);
        min-width: 64px;
        text-align: right;
      }

      /* While the Victory screen is up, Foundry's chrome stays away, as Battle
         Focus kept it during the fight (the battle end tears the GM desk, and
         with it Battle Focus, down before this screen plays). Players already
         have these hidden by Hide Player UI. */
      body.oni-sum-focus #hotbar, body.oni-sum-focus #players,
      body.oni-sum-focus #controls, body.oni-sum-focus #logo,
      body.oni-sum-focus #navigation, body.oni-sum-focus #fud-devtools-btn,
      body.oni-sum-focus #fud-devtools-children { display: none !important; }

      /* ==========================================================
         BATTLE GRADE v2 (compact layout; all left of the token zone)
      ========================================================== */
      .oni-sum-trow { height: 20px; margin: -6px 0 6px; }
      .oni-sum-ttl {
        display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
        font-size: 11.5px; font-weight: 800; letter-spacing: .4px; color: var(--oni-sum-text);
        padding: 1px 8px 1px 6px; border-radius: 999px;
        background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.22);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        opacity: 0; transform: scale(.6); transform-origin: left center;
        transition: opacity 260ms ease, transform 260ms cubic-bezier(.3,1.6,.5,1);
      }
      .oni-sum-ttl.is-in { opacity: 1; transform: scale(1); }
      .oni-sum-ttl svg { width: 12px; height: 12px; }
      .oni-sum-card.is-mvp {
        border-color: rgba(255,210,120,0.85);
        box-shadow: 0 0 0 1px rgba(255,210,120,0.35), 0 0 24px rgba(255,210,120,0.28), var(--oni-sum-shadow);
      }
      .oni-sum-mvp {
        position: absolute; top: -10px; right: 10px; z-index: 4;
        font-weight: 900; font-size: 12px; letter-spacing: 1.6px; color: #2a1a00;
        background: linear-gradient(180deg, #ffe7a8, #e3ae4a); padding: 1px 9px; border-radius: 5px;
        box-shadow: 0 3px 8px rgba(0,0,0,0.55); opacity: 0; transform: translateY(-12px);
        transition: opacity 300ms ease, transform 420ms cubic-bezier(.3,1.5,.5,1);
      }
      .oni-sum-mvp.is-in { opacity: 1; transform: none; }
      .oni-sum-res { position: absolute; right: 64px; top: -12px; z-index: 4; display: flex; gap: 6px; }
      .oni-sum-pill {
        display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 900;
        padding: 2px 10px 2px 6px; border-radius: 999px; border: 1px solid;
        opacity: 0; transform: scale(.5); transition: opacity 240ms ease, transform 340ms cubic-bezier(.3,1.6,.5,1);
      }
      .oni-sum-pill.is-in { opacity: 1; transform: none; }
      .oni-sum-pill svg, .oni-sum-pill img { width: 16px; height: 16px; object-fit: contain; }
      .oni-sum-pill.fp { color: #bff5ee; background: #0d2b28; border-color: #14b8a6; }
      .oni-sum-pill.zp { color: #ffdcc0; background: #3a1606; border-color: #ff7a1a; box-shadow: 0 0 10px rgba(255,122,26,0.35); }
      .oni-sum-pill.cp { color: #ffe9c2; background: #3a2410; border-color: #f0a94a; }
      .oni-sum-pill.zn { color: #fff2c4; background: #33290c; border-color: #ffd700; }
      /* Drops page (page 2 of each panel): the panel's content fades out, a list of what it obtained comes in */
      .oni-sum-card > * { transition: opacity 320ms ease; }
      .oni-sum-card.is-page2 > *:not(.oni-sum-header):not(.oni-sum-p2) { opacity: 0; }
      .oni-sum-p2 { position: absolute; left: 61px; right: 14px; bottom: 10px; display: flex; flex-direction: column; gap: 4px; pointer-events: none; }
      .oni-sum-dr { display: flex; align-items: center; gap: 8px; height: 24px; opacity: 0; transform: translateX(-10px);
        transition: opacity 260ms ease, transform 300ms cubic-bezier(.3,1.4,.5,1); }
      .oni-sum-dr.is-in { opacity: 1; transform: none; }
      .oni-sum-dr .nm { flex: 1; min-width: 0; color: rgba(255,255,255,0.92); font-weight: 900; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .oni-sum-dr .q { color: rgba(255,255,255,0.92); font-weight: 900; font-size: 15px; font-variant-numeric: tabular-nums; }
      .oni-sum-dr .ic { width: 22px; height: 22px; flex: none; display: flex; align-items: center; justify-content: center; }
      .oni-sum-dr .ic > img { max-width: 100%; max-height: 100%; object-fit: contain; }
      .oni-sum-dr.none .nm, .oni-sum-dr.more .nm { color: rgba(255,255,255,0.72); font-weight: 600; font-size: 13px; }
      .oni-sum-dr.none .nm { font-style: italic; }
      .oni-sum-mcard { position: relative; width: 16px; height: 22px; flex: none; border-radius: 3px; border: 2px solid var(--elc, #4a4a4a);
        background: #fbf4dc; overflow: hidden; box-shadow: 0 0 0 1px #3a1e06; }
      .oni-sum-mcard img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; image-rendering: pixelated; }
      .oni-sum-sprite.is-hop { animation: oniSumHop 520ms ease; }
      @keyframes oniSumHop { 0%,100% { transform: none; } 35% { transform: translateY(-14px); } 60% { transform: translateY(0); } 78% { transform: translateY(-5px); } }

      .oni-sum-radar { position: absolute; left: -6px; top: -4px; width: 224px; height: 180px; opacity: 0; transition: opacity 420ms ease; }
      .oni-sum-footer.is-in .oni-sum-radar { opacity: 1; }
      .oni-sum-radar text { font-family: "Signika", sans-serif; font-weight: 900; font-size: 10.5px; fill: rgba(255,255,255,0.8); letter-spacing: .3px; paint-order: stroke; stroke: rgba(0,0,0,0.85); stroke-width: 2.5px; }
      .oni-sum-radar tspan.st { fill: #ffd278; opacity: 0; transition: opacity 220ms ease; }
      .oni-sum-radar tspan.x { fill: #ff8a8a; opacity: 0; transition: opacity 220ms ease; }
      .oni-sum-radar tspan.is-in { opacity: 1; }

      .oni-sum-strip {
        position: absolute; left: 28px; width: 520px; z-index: 2; pointer-events: none;
        display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: end;
        opacity: 0; transform: translateY(8px); transition: opacity 420ms ease, transform 420ms ease;
      }
      .oni-sum-strip.is-in { opacity: 1; transform: none; }
      .oni-sum-strip.is-out { opacity: 0; transition: opacity 280ms ease; }
      .oni-sum-board { background: var(--oni-sum-bg); border: 1px solid var(--oni-sum-border); border-radius: 10px; box-shadow: var(--oni-sum-shadow); padding: 7px 10px; }
      .oni-sum-board-top { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
      .oni-sum-gold { font-weight: 900; font-size: 12px; letter-spacing: 1.2px; color: #ffd278; text-transform: uppercase; }
      .oni-sum-delta { font-weight: 900; font-size: 12px; margin-left: 6px; }
      .oni-sum-delta.up { color: #9ff0c0; } .oni-sum-delta.dn { color: #ff9a9a; }
      .oni-sum-slots { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; }
      .oni-sum-slot { height: 16px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.22); background: rgba(255,255,255,0.05); }
      .oni-sum-slot.on { background: linear-gradient(180deg, #ffe3a1, #d79c35); border-color: #ffe3a1; }
      .oni-sum-slot.new { animation: oniSumSlotIn 420ms cubic-bezier(.3,1.6,.5,1); }
      .oni-sum-slot.lost { animation: oniSumSlotLost 600ms ease forwards; }
      @keyframes oniSumSlotIn { 0% { transform: scale(1.8); filter: brightness(2); } 100% { transform: none; } }
      @keyframes oniSumSlotLost { 0% { background: #ff7a7a; border-color: #ff7a7a; transform: scale(1.3); } 100% { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.22); transform: none; } }
      .oni-sum-perk { font-size: 11.5px; font-weight: 800; color: var(--oni-sum-sub); display: flex; justify-content: space-between; gap: 8px; margin-top: 5px; }
      .oni-sum-perk b { color: #ffd278; }
      .oni-sum-prize { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
      .oni-sum-reel { width: 178px; height: 40px; border-radius: 10px; background: var(--oni-sum-bg); border: 1px solid rgba(255,210,120,0.6); box-shadow: inset 0 0 12px rgba(0,0,0,0.6); overflow: hidden; position: relative; }
      .oni-sum-reel-strip { position: absolute; left: 0; right: 0; top: 0; }
      .oni-sum-reel-it { height: 40px; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-weight: 900; font-size: 13.5px; color: var(--oni-sum-text); white-space: nowrap; }
      .oni-sum-reel-it img, .oni-sum-reel-it svg { width: 22px; height: 22px; flex: none; object-fit: contain; }
      .oni-sum-reel.is-won { animation: oniSumReelWin 700ms ease; }
      @keyframes oniSumReelWin { 0% { box-shadow: 0 0 0 0 rgba(255,210,120,0.9); } 100% { box-shadow: 0 0 0 14px rgba(255,210,120,0); } }
    `;

    const style = document.createElement("style");
    style.id = id;
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // DOM builders
  // ---------------------------------------------------------------------------
  function buildRoot({ runId, lockInteractions }) {
    // clean older
    const old = document.querySelector(".oni-sum-root");
    if (old) { releaseVideos(old); old.remove(); }

    const root = document.createElement("div");
    root.className = "oni-sum-root";
    root.dataset.runId = String(runId ?? "");

    const dim = document.createElement("div");
    dim.className = "oni-sum-dim";
    root.appendChild(dim);

    if (lockInteractions) {
      const lock = document.createElement("div");
      lock.className = "oni-sum-lock";

      const stop = (ev) => {
        try { ev.preventDefault(); } catch {}
        try { ev.stopPropagation(); } catch {}
        try { ev.stopImmediatePropagation(); } catch {}
        return false;
      };

      lock.addEventListener("mousedown", stop, true);
      lock.addEventListener("mouseup", stop, true);
      lock.addEventListener("mousemove", stop, true);
      lock.addEventListener("click", stop, true);
      lock.addEventListener("dblclick", stop, true);
      lock.addEventListener("contextmenu", stop, true);
      lock.addEventListener("wheel", stop, { capture: true, passive: false });
      lock.addEventListener("touchstart", stop, { capture: true, passive: false });
      lock.addEventListener("touchmove", stop, { capture: true, passive: false });
      lock.addEventListener("touchend", stop, { capture: true, passive: false });

      root.appendChild(lock);
    }

    const uiWrap = document.createElement("div");
    uiWrap.className = "oni-sum-ui";
    root.appendChild(uiWrap);

    const title = document.createElement("div");
    title.className = "oni-sum-title";
    title.innerHTML = `<div class="oni-sum-title-inner">VICTORY!</div>`;
    uiWrap.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "oni-sum-grid";
    uiWrap.appendChild(grid);

    document.body.appendChild(root);
    return { root, dim, uiWrap, title, grid };
  }

  function buildSprite(src) {
    const wrap = document.createElement("div");
    wrap.className = "oni-sum-sprite";

    if (isVideoSrc(src)) {
      const v = document.createElement("video");
      v.src = src;
      v.autoplay = true;
      v.loop = true;
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.addEventListener("canplay", () => {
        const p = v.play();
        if (p?.catch) p.catch(() => {});
      });
      wrap.appendChild(v);
      hydrateVideos(wrap, "video");
    } else {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "Sprite";
      img.loading = "eager";
      wrap.appendChild(img);
    }

    return wrap;
  }

    function pickSpriteSrcForEntry(entry) {
    // 1) explicit from payload (future-proof)
    const fromPayload = String(entry?.spriteSrc ?? "").trim();
    if (fromPayload) return fromPayload;

    // 2) derive from Actor
    const actorId = String(entry?.actorId ?? "").trim();
    const actor = actorId ? game.actors?.get?.(actorId) : null;

    // NEW: prefer Standard sprite from your Actor sheet data
    // Path requested: _token.actor.system.props.sprite_standard
    // Here we have Actor directly, so: actor.system.props.sprite_standard
    const standardSprite = String(actor?.system?.props?.sprite_standard ?? "").trim();
    if (standardSprite) return standardSprite;

    // 3) fallback: token image (prototype token texture)
    const tokenSrc = String(actor?.prototypeToken?.texture?.src ?? "").trim();
    if (tokenSrc) return tokenSrc;

    // 4) fallback: actor portrait
    const img = String(actor?.img ?? "").trim();
    if (img) return img;

    // 5) fallback (empty)
    return "";
  }

  function buildCard(entry, zenitIconSrc, grade = null) {
    const item = document.createElement("div");
    item.className = "oni-sum-item";

    const spriteSrc = pickSpriteSrcForEntry(entry);
    const sprite = buildSprite(spriteSrc);
    item.appendChild(sprite);

    const levelUp = document.createElement("div");
    levelUp.className = "oni-sum-levelup-float";
    levelUp.textContent = "LEVEL UP!";
    item.appendChild(levelUp);

    const card = document.createElement("div");
    card.className = "oni-sum-card";
    card.dataset.actorId = String(entry.actorId ?? "");

    const header = document.createElement("div");
    header.className = "oni-sum-header";

    const name = document.createElement("div");
    name.className = "oni-sum-name";
    name.textContent = String(entry.actorName ?? "Unknown");

    const lv = document.createElement("div");
    lv.className = "oni-sum-lv";
    const lvNumEl = document.createElement("strong");
    lvNumEl.className = "oni-sum-lv-num";
    lvNumEl.textContent = String(Number(entry.level?.before ?? 1));
    lv.appendChild(document.createTextNode("Lv "));
    lv.appendChild(lvNumEl);

    header.appendChild(name);
    header.appendChild(lv);
    card.appendChild(header);

    // Battle Grade v2: a title row under the name (reserved, so nothing moves
    // when the title pops in). Ribbon + prize badge hang on the ITEM, because
    // the card clips its overflow.
    let ttlEl = null, mvpEl = null, resEl = null;
    if (grade) {
      const id = String(entry.actorId ?? "");
      const trow = document.createElement("div");
      trow.className = "oni-sum-trow";
      ttlEl = document.createElement("div");
      ttlEl.className = "oni-sum-ttl";
      const crown = id && id === grade.mvpActorId
        ? '<svg viewBox="0 0 24 24"><path fill="#ffd278" d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5z"/></svg>' : "";
      ttlEl.innerHTML = crown + escapeHtml(grade.titles?.[id] ?? "");
      trow.appendChild(ttlEl);
      card.appendChild(trow);
      mvpEl = document.createElement("div");
      mvpEl.className = "oni-sum-mvp";
      mvpEl.textContent = "MVP";
      item.appendChild(mvpEl);
      resEl = document.createElement("div");
      resEl.className = "oni-sum-res";
      item.appendChild(resEl);
    }

    const expRow = document.createElement("div");
    expRow.className = "oni-sum-exp-row";

    const expLabel = document.createElement("div");
    expLabel.className = "oni-sum-exp-label";
    expLabel.textContent = "EXP";

    const pct = document.createElement("div");
    pct.className = "oni-sum-exp-pct";
    pct.textContent = "0%";

    expRow.appendChild(expLabel);
    expRow.appendChild(pct);
    card.appendChild(expRow);

    const bar = document.createElement("div");
    bar.className = "oni-sum-bar";

    const fill = document.createElement("div");
    fill.className = "oni-sum-bar-fill";

    bar.appendChild(fill);
    card.appendChild(bar);

    const zRow = document.createElement("div");
    zRow.className = "oni-sum-zenit-row";

    const zIcon = document.createElement("img");
    zIcon.className = "oni-sum-zenit-icon";
    zIcon.alt = "Zenit";
    zIcon.src = String(zenitIconSrc ?? "");
    zRow.appendChild(zIcon);

    const zNum = document.createElement("div");
    zNum.className = "oni-sum-zenit-num";
    zNum.textContent = String(safeInt(entry?.zenitBefore ?? 0, 0));
    zRow.appendChild(zNum);

    card.appendChild(zRow);

    item.appendChild(card);
    // Return cached element refs so animation helpers avoid querySelector in the RAF hot path.
    return { item, card, sprite, levelUp, fillEl: fill, pctEl: pct, lvNumEl, zenitEl: zNum, ttlEl, mvpEl, resEl };
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------------------------------------------------------------------------
  // Battle Grade v2: radar (inside the footer, left of the totals) + the strip
  // under the footer (Bonus Board, MVP Prize reel)
  // ---------------------------------------------------------------------------
  const GRADE_KEYS = ["tempo", "exploit", "precision", "guard", "teamwork"];
  const GRADE_LABEL = { tempo: "TEMPO", exploit: "EXPLOIT", precision: "PRECISION", guard: "GUARD", teamwork: "TEAMWORK" };
  const RC = { cx: 112, cy: 94, r: 56 };
  const PRIZE_SFX = {
    fp: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Fabula_Point.ogg",
    zp: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Heal3.ogg",
    coupon: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/UI_SEWorldDollar.wav",
    zenit: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/UI_SEWorldDollar.wav",
  };
  const MVP_SFX = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Heal3.ogg";
  const ICON_STAR = '<svg viewBox="0 0 24 24"><path fill="#14b8a6" d="M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z"/></svg>';
  const ICON_BOLT = '<svg viewBox="0 0 24 24"><path fill="#ff7a1a" d="M13.5 2L4.5 13.5h6l-1.5 8.5 9.5-12h-6.2z"/></svg>';

  function playOnce(src, volume = 0.6) {
    try { const a = new FUVolume.Audio(src); a.volume = volume; a.play().catch(() => {}); } catch {}
  }

  // ---------------------------------------------------------------------------
  // Drops page: near the end, every panel turns to page 2 — the name/level stay,
  // the rest fades out, and a list of what that character obtained comes in,
  // row by row (icon · name · ×N). Shown only when something dropped.
  // payload.drops = [{ actorId, kind: "card" | "item", name, img, qty, el? }]
  // (Fabula Arcana monster cards today; item drops can fill the same list.)
  // ---------------------------------------------------------------------------
  const DROP_ROWS_MAX = 3;
  function dropRowsHtml(list) {
    let rows = list;
    if (list.length > DROP_ROWS_MAX) { rows = list.slice(0, DROP_ROWS_MAX - 1); rows.push({ more: list.length - (DROP_ROWS_MAX - 1) }); }
    if (!rows.length) return `<div class="oni-sum-dr none"><span class="nm">No drops</span></div>`;
    return rows.map((d) => {
      if (d.more) return `<div class="oni-sum-dr more"><span class="ic"></span><span class="nm">+${d.more} more</span><span class="q"></span></div>`;
      const ic = d.kind === "card"
        ? `<span class="oni-sum-mcard" style="--elc:${escapeHtml(d.el ?? "#4a4a4a")}"><img src="${escapeHtml(d.img ?? "")}" alt=""></span>`
        : `<img src="${escapeHtml(d.img ?? "")}" alt="">`;
      return `<div class="oni-sum-dr" data-kind="${escapeHtml(d.kind ?? "item")}"><span class="ic">${ic}</span><span class="nm">${escapeHtml(d.name ?? "")}</span><span class="q">×${Math.max(1, Number(d.qty) || 1)}</span></div>`;
    }).join("");
  }
  // same item for the same character → one row with the summed quantity
  function stackDrops(drops, actorId) {
    const out = [];
    for (const d of drops) {
      if (String(d?.actorId ?? "") !== actorId) continue;
      const key = `${d.kind}|${d.name}|${d.img}`;
      const hit = out.find((x) => x._k === key);
      if (hit) hit.qty += Math.max(1, Number(d.qty) || 1);
      else out.push({ ...d, qty: Math.max(1, Number(d.qty) || 1), _k: key });
    }
    return out;
  }
  async function playDropsPage(drops, cards) {
    const pages = [];
    for (const c of cards) {
      if (!c.card) continue;
      const p2 = document.createElement("div");
      p2.className = "oni-sum-p2";
      p2.innerHTML = dropRowsHtml(stackDrops(drops, String(c.entry?.actorId ?? "")));
      const head = c.card.querySelector(".oni-sum-header");
      p2.style.top = `${(head ? head.offsetTop + head.offsetHeight : 28) + 2}px`;
      try { const cs = getComputedStyle(c.card); p2.style.left = cs.paddingLeft; p2.style.right = cs.paddingRight; } catch {}
      c.card.appendChild(p2);
      c.card.classList.add("is-page2");
      pages.push(p2);
    }
    await sleep(420);
    // one soft tick per row, the same for every row ("No drops" included)
    for (const p of pages) {
      for (const r of p.querySelectorAll(".oni-sum-dr")) {
        r.classList.add("is-in");
        tickOnce();
        await sleep(160);
      }
    }
  }

  function radarPts(vals) {
    return vals.map((v, i) => {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / 5, rr = RC.r * v;
      return [RC.cx + rr * Math.cos(ang), RC.cy + rr * Math.sin(ang)];
    });
  }

  function buildRadar(grade) {
    const wrap = document.createElement("div");
    wrap.className = "oni-sum-radar";
    const ring = (f) => radarPts([f, f, f, f, f]).map((p) => p.join(",")).join(" ");
    const axes = radarPts([1, 1, 1, 1, 1]).map(([x, y]) => `<line x1="${RC.cx}" y1="${RC.cy}" x2="${x}" y2="${y}" stroke="rgba(255,255,255,.18)"/>`).join("");
    const labels = radarPts([1.3, 1.3, 1.3, 1.3, 1.3]).map(([x, y], i) =>
      `<text x="${x}" y="${y + 4}" text-anchor="middle"><tspan class="st">✦</tspan><tspan class="x">✗</tspan> ${GRADE_LABEL[GRADE_KEYS[i]]}</text>`).join("");
    wrap.innerHTML = `<svg viewBox="0 0 224 180" width="224" height="180">
      <polygon points="${ring(1)}" fill="rgba(8,10,14,.55)" stroke="rgba(255,255,255,.35)"/>
      <polygon points="${ring(0.5)}" fill="none" stroke="rgba(255,255,255,.14)"/>${axes}
      <polygon class="shape" points="${ring(0)}" fill="rgba(255,210,120,.42)" stroke="#ffd278" stroke-width="2"/>${labels}</svg>`;
    const shape = wrap.querySelector(".shape");
    const fracs = GRADE_KEYS.map((k) => Math.max(0, Math.min(1, Number(grade.gauges?.[k] ?? 0) / Number(grade.max?.[k] || 1))));
    const fill = (u) => shape.setAttribute("points", radarPts(fracs.map((f) => f * u)).map((p) => p.join(",")).join(" "));
    const texts = Array.from(wrap.querySelectorAll("text"));
    return {
      wrap, fill,
      stars: texts.map((t) => t.querySelector("tspan.st")),
      crosses: texts.map((t) => t.querySelector("tspan.x")),
    };
  }

  function prizeItemHtml(kind, couponImg, zenitIconSrc) {
    if (kind === "fp") return `${ICON_STAR}<span>Fabula +1</span>`;
    if (kind === "zp") return `${ICON_BOLT}<span>Zero Power +1</span>`;
    if (kind === "coupon") return `${couponImg ? `<img src="${couponImg}" alt="">` : ""}<span>Hako Coupon</span>`;
    return `<img src="${zenitIconSrc}" alt=""><span>Zenit bonus</span>`;
  }

  function prizePillHtml(prize, couponImg, zenitIconSrc) {
    if (prize.kind === "fp") return ["fp", `${ICON_STAR}+1 Fabula`];
    if (prize.kind === "zp") return ["zp", `${ICON_BOLT}+1 Zero Power`];
    if (prize.kind === "coupon") return ["cp", `${couponImg ? `<img src="${couponImg}" alt="">` : ""}Hako Coupon ×1`];
    return ["zn", `<img src="${zenitIconSrc}" alt="">+${Number(prize.amount || 0).toLocaleString()} Zenit`];
  }

  function buildStrip(grade, zenitIconSrc) {
    const strip = document.createElement("div");
    strip.className = "oni-sum-strip";
    const b = grade.board ?? { before: 0, after: 0, delta: 0 };
    const slots = Array.from({ length: 10 }, (_, i) => `<span class="oni-sum-slot${i < b.before ? " on" : ""}"></span>`).join("");
    const isS = grade.letter === "S" && grade.prize;
    strip.innerHTML = `
      <div class="oni-sum-board">
        <div class="oni-sum-board-top"><span class="oni-sum-gold">Bonus Board</span><span class="oni-sum-foot-label" data-k="bc">${b.before}/10</span></div>
        <div class="oni-sum-slots">${slots}</div>
        <div class="oni-sum-perk" data-k="perk"></div>
      </div>
      <div class="oni-sum-prize" style="visibility:${isS ? "visible" : "hidden"}">
        <span class="oni-sum-gold">MVP Prize</span>
        <div class="oni-sum-reel"><div class="oni-sum-reel-strip"></div></div>
      </div>`;
    return {
      strip,
      slots: Array.from(strip.querySelectorAll(".oni-sum-slot")),
      bc: strip.querySelector('[data-k="bc"]'),
      perk: strip.querySelector('[data-k="perk"]'),
      reel: strip.querySelector(".oni-sum-reel"),
      reelStrip: strip.querySelector(".oni-sum-reel-strip"),
    };
  }

  const PERK_STEPS = [[3, 5], [6, 10], [10, 15]];
  function setBoardText(sb, n, delta = null) {
    let pct = 0; for (const [min, p] of PERK_STEPS) if (n >= min) pct = p;
    const nx = PERK_STEPS.find(([min]) => n < min);
    const d = delta == null ? "" : `<span class="oni-sum-delta ${delta >= 0 ? "up" : "dn"}">${delta > 0 ? "+" + delta : delta === 0 ? "±0" : delta}</span>`;
    sb.bc.innerHTML = `${n}/10${d}`;
    sb.perk.innerHTML = `<span>${pct ? `Active: <b>EXP +${pct}%</b>` : "No perk yet"}</span><span>${nx ? `Next at ${nx[0]}: EXP +${nx[1]}%` : "Board full"}</span>`;
  }

  function buildFooter({ totalDamage, totalHealing, totalZenit, totalRounds, rankLetter }) {
    const footer = document.createElement("div");
    footer.className = "oni-sum-footer";

    const mkRow = (labelText, valueClass, initialText) => {
      const row = document.createElement("div");
      row.className = "oni-sum-foot-row";

      const label = document.createElement("div");
      label.className = "oni-sum-foot-label";
      label.textContent = String(labelText);

      const value = document.createElement("div");
      value.className = `oni-sum-foot-value ${valueClass || ""}`.trim();
      value.textContent = String(initialText);

      row.appendChild(label);
      row.appendChild(value);
      return { row, value };
    };

    const dmg = mkRow("Total Damage", "oni-sum-foot-dmg", "0");
    const heal = mkRow("Total Healing", "oni-sum-foot-heal", "0");
    const zen = mkRow("Total Zenit", "oni-sum-foot-zenit", "0");

    const roundsRow = document.createElement("div");
    roundsRow.className = "oni-sum-foot-row";

    const roundsLabel = document.createElement("div");
    roundsLabel.className = "oni-sum-foot-label";
    roundsLabel.textContent = "Total Round";

    const roundsValue = document.createElement("div");
    roundsValue.className = "oni-sum-foot-value";
    roundsValue.textContent = String(totalRounds ?? "—");

    roundsRow.appendChild(roundsLabel);
    roundsRow.appendChild(roundsValue);

    const rankRow = document.createElement("div");
    rankRow.className = "oni-sum-rank-row";

    const rankLabel = document.createElement("div");
    rankLabel.className = "oni-sum-rank-label";
    rankLabel.textContent = "Rank";

    const rankValue = document.createElement("div");
    rankValue.className = "oni-sum-rank-letter";
    rankValue.textContent = String(rankLetter ?? "S");

    rankRow.appendChild(rankLabel);
    rankRow.appendChild(rankValue);

    footer.appendChild(dmg.row);
    footer.appendChild(heal.row);
    footer.appendChild(zen.row);
    footer.appendChild(roundsRow);
    footer.appendChild(rankRow);

    return { footer, dmgValueEl: dmg.value, healValueEl: heal.value, zenitValueEl: zen.value };
  }

  function positionFooterUnderGrid(gridEl, footerEl, gapPx = 16) {
    if (!gridEl || !footerEl) return;
    const top = (gridEl.offsetTop || 0) + (gridEl.offsetHeight || 0) + gapPx;
    footerEl.style.top = `${top}px`;
    footerEl.style.left = `${gridEl.offsetLeft || 28}px`;
    footerEl.style.width = `${gridEl.offsetWidth || 520}px`;
  }

  // ---------------------------------------------------------------------------
  // Animation helpers (bar / level / zenit)
  // ---------------------------------------------------------------------------
  function setBar(fillEl, pctEl, pct) {
    const p = clamp(Number(pct), 0, 100);
    if (fillEl) fillEl.style.width = `${p.toFixed(2)}%`;
    if (pctEl) pctEl.textContent = `${Math.round(p)}%`;
  }

  function setLevel(lvNumEl, levelNumber) {
    if (lvNumEl) lvNumEl.textContent = String(Math.floor(Number(levelNumber)));
  }

  function flashLevelUp(levelUpEl) {
    if (!levelUpEl) return;
    levelUpEl.classList.remove("is-show");
    void levelUpEl.offsetWidth;
    levelUpEl.classList.add("is-show");
  }

  function setZenit(zenitEl, value) {
    if (zenitEl) zenitEl.textContent = String(Math.floor(Number(value) || 0));
  }

  async function animateSegment(fillEl, pctEl, pctFrom, pctTo, durationMs) {
    const a = Number(pctFrom);
    const b = Number(pctTo);
    const d = Math.max(60, Number(durationMs));

    return runSafeRafTween(d, (u) => {
      const eased = u < 0.5
        ? 2 * u * u
        : 1 - Math.pow(-2 * u + 2, 2) / 2; // easeInOutQuad

      const v = a + (b - a) * eased;
      setBar(fillEl, pctEl, v);
    }, {
      label: "animateSegment",
      onFinish: () => setBar(fillEl, pctEl, b)
    });
  }

  async function animateCountUp(zenitEl, fromVal, toVal, durationMs) {
    const a = Math.floor(Number(fromVal) || 0);
    const b = Math.floor(Number(toVal) || 0);
    const d = Math.max(120, Number(durationMs) || 600);

    setZenit(zenitEl, a);

    return runSafeRafTween(d, (u) => {
      const eased = 1 - Math.pow(1 - u, 3); // easeOutCubic
      const v = Math.round(a + (b - a) * eased);
      setZenit(zenitEl, v);
    }, {
      label: "animateCountUp",
      onFinish: () => setZenit(zenitEl, b)
    });
  }

  // At the level cap (exp-core level.max) the bar rests full and reads MAX.
  function showMaxLevel(fillEl, pctEl) {
    setBar(fillEl, pctEl, 100);
    if (pctEl) pctEl.textContent = "MAX";
  }

  async function playCardExpAnimation(els, entry, rule, opts = {}) {
    // Already at the cap before this award: no bar run at all.
    if (entry?.level?.max === true && !(Number(entry?.level?.gained) > 0)) {
      setLevel(els.lvNumEl, Number(entry?.level?.before ?? 1));
      showMaxLevel(els.fillEl, els.pctEl);
      return;
    }
    await playCardExpRun(els, entry, rule, opts);
    // Reached the cap during this award: end on MAX instead of an empty bar.
    if (entry?.level?.max === true) showMaxLevel(els.fillEl, els.pctEl);
  }

  async function playCardExpRun({ fillEl, pctEl, lvNumEl, levelUpEl }, entry, rule, { quiet = false } = {}) {
    const expStart = Number(rule?.expStart ?? 1);
    const levelUpAt = Number(rule?.levelUpAt ?? 10);

    const beforeExp = Number(entry?.exp?.before ?? expStart);
    const beforePct = expToPct(beforeExp, expStart, levelUpAt);
    setBar(fillEl, pctEl, beforePct);

    const baseLevel = Number(entry?.level?.before ?? 1);
    setLevel(lvNumEl, baseLevel);

    const segments = Array.isArray(entry?.segments) ? entry.segments : [];
    if (!segments.length) return;

    const msPerPercent = 12;
    const minSegMs = 180;

    let currentLevel = baseLevel;

    for (const seg of segments) {
      const fromExp = Number(seg?.from ?? expStart);
      const toExp = Number(seg?.to ?? expStart);

      const fromPct = expToPct(fromExp, expStart, levelUpAt);
      const toPct = expToPct(toExp, expStart, levelUpAt);

      const delta = Math.abs(toPct - fromPct);
      const dur = Math.max(minSegMs, delta * msPerPercent);

      await animateSegment(fillEl, pctEl, fromPct, toPct, dur);

      if (seg?.levelUp === true) {
        // the quiet ending keeps the LEVEL UP flash but not its sound
        if (!quiet) playLevelUpSfx();
        flashLevelUp(levelUpEl);

        currentLevel += 1;
        setLevel(lvNumEl, currentLevel);

        await sleep(120);
        setBar(fillEl, pctEl, 0);
        await sleep(140);
      }
    }
  }

  async function playCardZenitAnimation({ zenitEl }, entry) {
    const before = safeInt(entry?.zenitBefore, safeInt(entry?.zenitAfter, 0));
    const after  = safeInt(entry?.zenitAfter, before);

    setZenit(zenitEl, before);
    if (after <= before) return;

    const delta = after - before;
    const dur = clamp(650 + delta * 6, 700, 1800);
    await animateCountUp(zenitEl, before, after, dur);
  }

  // ---------------------------------------------------------------------------
  // Battle Grade v2 beats (after EXP + Zenit, before the hold)
  // ---------------------------------------------------------------------------
  function tickOnce() {
    try {
      const a = __TICK_POOL__[__TICK_POOL_IDX__];
      __TICK_POOL_IDX__ = (__TICK_POOL_IDX__ + 1) % __TICK_POOL__.length;
      a.pause(); a.currentTime = 0; a.play().catch(() => {});
    } catch {}
  }

  async function playGradeBeats({ grade, cards, radar, sb, footerBuilt, footerData, zenitIconSrc }) {
    // Titles, one by one
    await sleep(250);
    for (const c of cards) {
      if (!c.ttlEl || !c.ttlEl.textContent) continue;
      c.ttlEl.classList.add("is-in"); tickOnce();
      await sleep(150);
    }

    // MVP: gold edge + ribbon + chime (no bounce here; the bounce belongs to the prize)
    await sleep(350);
    const mvp = cards.find((c) => String(c.entry?.actorId ?? "") === String(grade.mvpActorId ?? ""));
    if (mvp) { mvp.card.classList.add("is-mvp"); mvp.mvpEl?.classList.add("is-in"); playOnce(MVP_SFX, 0.6); }
    await sleep(600);

    // ✦ / ✗ on the radar
    if (radar) {
      for (let i = 0; i < GRADE_KEYS.length; i++) {
        const k = GRADE_KEYS[i];
        if (grade.stars?.[k]) radar.stars[i]?.classList.add("is-in");
        else if (grade.crosses?.[k]) radar.crosses[i]?.classList.add("is-in");
        else continue;
        tickOnce();
        await sleep(200);
      }
    }

    // Board: light or drain slot by slot to the new total
    if (sb && grade.board) {
      await sleep(200);
      const target = Math.max(0, Math.min(10, Number(grade.board.after) || 0));
      let n = Math.max(0, Math.min(10, Number(grade.board.before) || 0));
      while (n < target) { sb.slots[n].classList.add("on", "new"); n++; setBoardText(sb, n); tickOnce(); await sleep(220); }
      while (n > target) {
        n--; const s = sb.slots[n];
        s.classList.remove("on", "new"); void s.offsetWidth; s.classList.add("lost");
        setBoardText(sb, n); tickOnce(); await sleep(260);
      }
      setBoardText(sb, target, Number(grade.board.delta) || 0);
    }

    // MVP Prize (S only): reel, then the badge lands on the MVP's card + bounce
    if (grade.letter === "S" && grade.prize && sb) {
      await sleep(300);
      const keys = ["fp", "zp", "coupon", "zenit"], seq = [];
      for (let i = 0; i < 15; i++) seq.push(keys[i % 4]);
      seq.push(grade.prize.kind);
      sb.reelStrip.innerHTML = seq.map((k) => `<div class="oni-sum-reel-it">${prizeItemHtml(k, grade.couponImg, zenitIconSrc)}</div>`).join("");
      const total = (seq.length - 1) * 40;
      let last = -1;
      await runSafeRafTween(1900, (u) => {
        const y = total * (1 - Math.pow(1 - u, 3));
        sb.reelStrip.style.transform = `translateY(${-y}px)`;
        const idx = Math.floor(y / 40);
        if (idx !== last) { last = idx; tickOnce(); }
      }, { label: "gradeReel" });
      sb.reel.classList.add("is-won");
      await sleep(300);
      if (mvp?.resEl) {
        const [cls, html] = prizePillHtml(grade.prize, grade.couponImg, zenitIconSrc);
        const pill = document.createElement("span");
        pill.className = `oni-sum-pill ${cls}`;
        pill.innerHTML = html;
        mvp.resEl.appendChild(pill);
        requestAnimationFrame(() => pill.classList.add("is-in"));
        mvp.sprite?.classList.remove("is-hop"); void mvp.sprite?.offsetWidth; mvp.sprite?.classList.add("is-hop");
        playOnce(PRIZE_SFX[grade.prize.kind] ?? MVP_SFX, 0.7);
        if (grade.prize.kind === "zenit") {
          const add = Number(grade.prize.amount) || 0;
          const z0 = safeInt(mvp.entry?.zenitAfter, 0);
          animateCountUp(mvp.zenitEl, z0, z0 + add, 700);
          animateNumber(footerBuilt.zenitValueEl, footerData.totalZenit + add, { from: footerData.totalZenit, duration: 700, formatter: (n) => Number(n).toLocaleString() });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Outro teardown
  // ---------------------------------------------------------------------------
  async function teardownAnimated(root) {
    if (!root) return;

    const dim = root.querySelector(".oni-sum-dim");
    const title = root.querySelector(".oni-sum-title");
    const cards = Array.from(root.querySelectorAll(".oni-sum-card"));
    const sprites = Array.from(root.querySelectorAll(".oni-sum-sprite"));
    const levelUps = Array.from(root.querySelectorAll(".oni-sum-levelup-float"));
    const footer = root.querySelector(".oni-sum-footer");

    if (title) title.classList.add("is-out");
    if (dim) dim.classList.add("is-out");
    if (footer) footer.classList.add("is-out");

    for (const s of sprites) s.classList.add("is-out");
    for (const c of cards) c.classList.add("is-out");
    for (const lu of levelUps) lu.style.opacity = "0";
    for (const g of root.querySelectorAll(".oni-sum-mvp, .oni-sum-res")) { g.style.transition = "opacity 300ms ease"; g.style.opacity = "0"; }
    root.querySelector(".oni-sum-strip")?.classList.add("is-out");

    await sleep(Math.max(TITLE_OUT_MS, 360));
    releaseVideos(root);
    try { root.remove(); } catch {}
    document.body.classList.remove("oni-sum-focus");
  }

  // ---------------------------------------------------------------------------
  // Main runner
  // ---------------------------------------------------------------------------
  async function runSummaryUI(data) {
    ensureStyles();

    const runId = String(data?.runId ?? `sum_${Date.now()}`);
    const lockInteractions = ("lockInteractions" in (data ?? {}))
      ? !!data.lockInteractions
      : LOCK_INTERACTIONS_DEFAULT;

    const entries = Array.isArray(data?.entries) ? data.entries.slice() : [];
    const rule = data?.rule ?? { expStart: 1, levelUpAt: 10 };

    const zenitIconSrc =
      String(data?.zenitIconSrc ?? "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/GP.png");

    if (!entries.length) {
      ui.notifications?.warn?.("BattleEnd SummaryUI: No entries to show.");
      return;
    }

    // -----------------------------------------------------------------------
    // NEW: Footer totals (Damage/Healing/Round/Rank dummy; Zenit is real)
    // -----------------------------------------------------------------------
    const totalZenit = entries.reduce((acc, e) => {
      const gain = ("zenitGain" in (e ?? {}))
        ? safeInt(e.zenitGain, 0)
        : Math.max(0, safeInt(e?.zenitAfter, 0) - safeInt(e?.zenitBefore, 0));
      return acc + Math.max(0, gain);
    }, 0);

    
    // NEW: Total Round (real) if provided by broadcaster payload
    const roundsRaw = ("totalRounds" in (data ?? {})) ? data.totalRounds : null;
    const roundsN = (typeof roundsRaw === "number") ? roundsRaw : parseFloat(String(roundsRaw ?? ""));
    const totalRoundsText =
      (Number.isFinite(roundsN) && roundsN > 0) ? String(Math.floor(roundsN)) : DUMMY_TOTAL_ROUNDS;

const footerData = {
      totalDamage: (Number.isFinite(safeInt(data?.totalDamage, NaN)) ? safeInt(data?.totalDamage, DUMMY_TOTAL_DAMAGE) : DUMMY_TOTAL_DAMAGE),
      totalHealing: (Number.isFinite(safeInt(data?.totalHealing, NaN)) ? safeInt(data?.totalHealing, DUMMY_TOTAL_HEALING) : DUMMY_TOTAL_HEALING),
      totalZenit: totalZenit,
      totalRounds: totalRoundsText,
      rankLetter: String(data?.rank?.letter ?? data?.rankLetter ?? DUMMY_RANK_LETTER)
    };

    const { root, dim, uiWrap, title, grid } = buildRoot({ runId, lockInteractions });
    document.body.classList.add("oni-sum-focus");
    // Safety: if this run dies half-way, never leave the chrome hidden.
    setTimeout(() => { if (!document.querySelector(".oni-sum-root")) document.body.classList.remove("oni-sum-focus"); }, 90000);

    // Build cards (max 4, 2x2)
    const shown = entries.slice(0, 4);
    const cards = [];

    const grade = (data?.grade && typeof data.grade === "object") ? data.grade : null;

    for (const e of shown) {
      const built = buildCard(e, zenitIconSrc, grade);
      grid.appendChild(built.item);
      cards.push({ ...built, entry: e });
    }

    // Build + attach footer
    const footerBuilt = buildFooter(footerData);
    uiWrap.appendChild(footerBuilt.footer);

    // Battle Grade v2: radar inside the footer, board + prize strip under it.
    let radar = null, sb = null;
    if (grade) {
      try {
        radar = buildRadar(grade);
        footerBuilt.footer.appendChild(radar.wrap);
        sb = buildStrip(grade, zenitIconSrc);
        uiWrap.appendChild(sb.strip);
        setBoardText(sb, Number(grade.board?.before ?? 0));
      } catch (err) { console.warn(`${tag} grade UI build failed`, err); radar = null; sb = null; }
    }
    const positionStrip = () => {
      if (!sb) return;
      const f = footerBuilt.footer;
      sb.strip.style.top = `${(parseFloat(f.style.top) || 0) + (f.offsetHeight || 170) + 12}px`;
      // The strip is the lowest thing on screen. On a short window (under ~1000 px)
      // shrink the whole overlay just enough to keep it in view; at 1080p this is
      // a no-op and the shipped scale stays.
      const bottom = (parseFloat(sb.strip.style.top) || 0) + (sb.strip.offsetHeight || 70) + 12;
      const room = window.innerHeight / PANEL_SCALE;
      uiWrap.style.transform = bottom > room ? `scale(${(PANEL_SCALE * room / bottom).toFixed(4)})` : "";
    };

    // Position footer once layout exists
    await sleep(0);
    positionFooterUnderGrid(grid, footerBuilt.footer, 16);
    positionStrip();

    // Autoplay unlock attempt for videos (webm) on first user input
    const unlock = () => {
      document.removeEventListener("pointerdown", unlock, true);
      for (const v of document.querySelectorAll(".oni-sum-root video")) {
        try {
          const p = v.play();
          if (p?.catch) p.catch(() => {});
        } catch {}
      }
    };
    document.addEventListener("pointerdown", unlock, true);

    // Title + Dim in
    await sleep(0);
    dim.classList.add("is-in");
    title.classList.add("is-in");

    await sleep(TITLE_EASE_MS);
    await sleep(TITLE_AFTER_PAUSE_MS);

    // Intro: sprite lead + panel stagger
    for (let i = 0; i < cards.length; i++) {
      await sleep(INTRO_STAGGER_MS);
      cards[i].sprite?.classList.add("is-in");
      await sleep(SPRITE_LEAD_MS);
      cards[i].card?.classList.add("is-in");
    }

    await sleep(INTRO_EASE_MS);

    // Re-position footer (grid height might change slightly after assets load)
    positionFooterUnderGrid(grid, footerBuilt.footer, 16);
    positionStrip();

    // Footer ease in (after panels)
    await sleep(FOOTER_AFTER_PANELS_MS);
    footerBuilt.footer.classList.add("is-in");
    if (radar) setTimeout(() => { runSafeRafTween(1400, (u) => radar.fill(1 - Math.pow(1 - u, 3)), { label: "gradeRadar" }); }, 300);
    if (sb) setTimeout(() => sb.strip.classList.add("is-in"), 400);

    // Footer number rolls (Damage/Healing are dummy, Zenit is real)
    await sleep(40);
    animateNumber(footerBuilt.dmgValueEl, footerData.totalDamage, {
      from: 0,
      duration: DAMAGE_ROLL_MS,
      formatter: (n) => Number(n).toLocaleString(),
    });

    await sleep(60);
    animateNumber(footerBuilt.healValueEl, footerData.totalHealing, {
      from: 0,
      duration: HEALING_ROLL_MS,
      formatter: (n) => Number(n).toLocaleString(),
    });

    await sleep(60);
    animateNumber(footerBuilt.zenitValueEl, footerData.totalZenit, {
      from: 0,
      duration: ZENIT_ROLL_MS,
      formatter: (n) => Number(n).toLocaleString(),
    });

    // Mark intro done time (for minimum visible guarantee)
    const introDoneAtMs = Date.now();

    // ----------------------------------------------------------------------
    // Tick SFX: ONLY while EXP + per-actor Zenit are actively animating
    // ----------------------------------------------------------------------
    let tickMetro = null;

    try {
      const expMsPerPercent = 12;
      const tickIntervalMs = Math.max(35, Math.min(90, expMsPerPercent * 6));

      tickMetro = startTickMetronome({
        intervalMs: tickIntervalMs,
        volume: 0.55,
        playbackRate: 1.35,
        poolSize: 4
      });

      // 1) EXP animations (parallel) — pass cached element refs, no querySelector in hot path
      await Promise.all(cards.map(({ fillEl, pctEl, lvNumEl, levelUp, entry }) =>
        playCardExpAnimation({ fillEl, pctEl, lvNumEl, levelUpEl: levelUp }, entry, rule, { quiet: data?.quiet === true })));

      // 2) Per-actor Zenit animations (parallel) — AFTER EXP finishes
      await Promise.all(cards.map(({ zenitEl, entry }) => playCardZenitAnimation({ zenitEl }, entry)));

    } finally {
      stopTickMetronome(tickMetro);
      tickMetro = null;
    }

    // 2b) Battle Grade v2 beats: titles → MVP → ✦/✗ → board → MVP Prize (S)
    if (grade) {
      try { await playGradeBeats({ grade, cards, radar, sb, footerBuilt, footerData, zenitIconSrc }); }
      catch (err) { console.warn(`${tag} grade beats failed`, err); }
    }

    // 2c) Drops page (page 2 of every panel): the last beat, only when something dropped
    const drops = Array.isArray(data?.drops) ? data.drops.filter((d) => d && d.actorId) : [];
    if (drops.length) {
      try { await sleep(grade?.letter === "S" && grade?.prize ? 900 : 500); await playDropsPage(drops, cards); }
      catch (err) { console.warn(`${tag} drops page failed`, err); }
    }

    // 3) Hold AFTER animations (silent)
    const holdMs = Number(data?.holdMs ?? 1400);
    await sleep(holdMs);

    // Ensure visible at least N ms after it fully eased in
    const elapsedSinceIntroMs = Date.now() - introDoneAtMs;
    if (elapsedSinceIntroMs < MIN_VISIBLE_AFTER_INTRO_MS) {
      await sleep(MIN_VISIBLE_AFTER_INTRO_MS - elapsedSinceIntroMs);
    }

    // Outro + cleanup
    await teardownAnimated(root);
  }

  // --------------------------------------------------------------------------
  // Expose a local runner so the GM can render immediately (socket may not echo)
  // --------------------------------------------------------------------------
  window.ONI_BattleEnd_SummaryUI = window.ONI_BattleEnd_SummaryUI ?? {};
  window.ONI_BattleEnd_SummaryUI.run = runSummaryUI;
  log("Local API ready: window.ONI_BattleEnd_SummaryUI.run(payload) ✅");

  // --------------------------------------------------------------------------
  // Socket listener
  // --------------------------------------------------------------------------
  game.socket.on(SOCKET_CHANNEL, async (msg) => {
    try {
      if (!msg || msg.type !== MSG_TYPE) return;

      const intendedSceneId = String(msg?.sceneId ?? "");
      if (intendedSceneId && canvas?.scene?.id && intendedSceneId !== canvas.scene.id) {
        log("SummaryUI message for different scene; ignored.", { intendedSceneId, current: canvas.scene.id });
        return;
      }

      log("Received SummaryUI ✅", msg);
      await runSummaryUI(msg.payload);
    } catch (err) {
      console.error(`${tag} handler error:`, err);
    }
  });
  
  log("Installed. Listening on:", SOCKET_CHANNEL);
});

