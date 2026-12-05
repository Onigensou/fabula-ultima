/**
 * [ONI] Event System — Location Title
 * Foundry VTT v12
 *
 * File:
 * scripts/event-system/event-rows-title.js
 *
 * What this does:
 * - Registers the "Location Title" event action: a place's name drawn large
 *   over the middle of every screen, JRPG style (the FFIX "Evil Forest" card).
 *   White bold text with a soft black halo, no box, no movement: it fades in,
 *   holds, and fades out.
 * - First used on the first arrival at Fafnir Castle - Entrance, where it comes
 *   up while the camera climbs to the gate (approved mockup, 2026-12-05).
 *
 * How it fits together:
 * - Every client draws the title itself (Client.run). The GM sees it too: it is
 *   a title, not a screen fade.
 * - It sits just above the letterbox bars (z 27; bars 26, screen fades 25) and
 *   below floating text, dialogue and the GM chip, so it reads over a letterboxed
 *   shot. Note it is above screen fades: fade out after it, not over it.
 * - Sizes are measured on a 1027 px tall window and scale with the window's
 *   height, like the Boss Banner.
 * - "Wait for completion" holds the event until the title is gone. Timed on
 *   the GM, not by any one screen. The clock takes the title down, not the
 *   frames, so a hidden window still ends on time.
 * - Ending the event mid-title takes it down at once; so does leaving the scene.
 * - No motion to drop for reduced motion: the fades stay.
 *
 * Requires:
 * - event-logic.js, event-eventRegistry.js, event-client.js, event-flow.js
 */

(() => {
  const INSTALL_TAG = "[ONI][EventSystem][RowsTitle]";

  window.oni = window.oni || {};
  window.oni.EventSystem = window.oni.EventSystem || {};

  if (window.oni.EventSystem.RowsTitle?.installed) {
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

  const TYPE = "locationTitle";
  const KIND = "title.show";
  const LAYER_ID = "oni-event-title-layer";
  const STYLE_ID = "oni-event-title-style";

  // The approved mockup's values (round 6).
  const DEFAULTS = Object.freeze({ font: "serif", size: 120, height: 42, fadeIn: 0.5, hold: 4.5, fadeOut: 0.5 });
  const LIMITS = Object.freeze({
    size: [40, 200],
    height: [10, 90],
    fadeIn: [0, 5],
    hold: [0, 20],
    fadeOut: [0, 5]
  });
  // Halo and outline as drawn at 78 px in the mockup; they scale with the size.
  const HALO_AT = 78;

  const FONTS = Object.freeze({
    serif: ["Bold serif", '"Times New Roman", Georgia, serif'],
    game: ["Game UI font (Signika)", 'Signika, "Noto Sans", "Segoe UI", sans-serif'],
    pixel: ["Pixelify Sans", '"Pixelify Sans", "Segoe UI", sans-serif']
  });

  const flow = () => window.oni.EventSystem.Flow;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const clampTo = (v, [lo, hi], fallback) => Math.min(hi, Math.max(lo, Logic.toNumber(v, fallback)));

  // ------------------------------------------------------------
  // Plain calculation (tested in check-text-banner.test.mjs)
  // ------------------------------------------------------------
  function prepare(row) {
    row.text = String(row.text ?? "");
    row.font = Object.hasOwn(FONTS, row.font) ? row.font : DEFAULTS.font;
    for (const key of ["size", "height", "fadeIn", "hold", "fadeOut"]) row[key] = clampTo(row[key], LIMITS[key], DEFAULTS[key]);
    row.wait = row.wait !== false;
  }

  // -> { inMs, holdMs, outMs, totalMs }
  function timing(row) {
    const inMs = Math.round(clampTo(row?.fadeIn, LIMITS.fadeIn, DEFAULTS.fadeIn) * 1000);
    const holdMs = Math.round(clampTo(row?.hold, LIMITS.hold, DEFAULTS.hold) * 1000);
    const outMs = Math.round(clampTo(row?.fadeOut, LIMITS.fadeOut, DEFAULTS.fadeOut) * 1000);
    return { inMs, holdMs, outMs, totalMs: inMs + holdMs + outMs };
  }

  // ms since the title started -> opacity 0..1 (linear fades, as the reference).
  function titleAlpha(ms, t) {
    const at = Number(ms) || 0;
    if (at < 0 || at >= t.totalMs) return 0;
    if (at < t.inMs) return clamp01(at / t.inMs);
    const outStart = t.inMs + t.holdMs;
    if (at < outStart) return 1;
    return t.outMs > 0 ? clamp01(1 - (at - outStart) / t.outMs) : 0;
  }

  // ------------------------------------------------------------
  // The title
  // ------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    // --u: one pixel of the 1027 px tall window the mockup was drawn on.
    style.textContent = `
#${LAYER_ID} { position: fixed; inset: 0; pointer-events: none; z-index: 27; overflow: hidden; --u: calc(100vh / 1027); }
#${LAYER_ID} .oni-title-text { position: absolute; left: 0; right: 0; text-align: center; white-space: nowrap;
  line-height: 1; transform: translateY(-50%); color: #fff; font-weight: 700; opacity: 0; will-change: opacity; }
`;
    document.head.appendChild(style);
  }

  function ensureLayer() {
    ensureStyle();
    let layer = document.getElementById(LAYER_ID);
    if (!layer) {
      layer = document.createElement("div");
      layer.id = LAYER_ID;
      document.body.appendChild(layer);
    }
    return layer;
  }

  // The mockup's canvas halo (black fill blurred 18 / 8 / 3 at 78 px, then a
  // 5 px round black outline) as text-shadows and a stroke, in --u units.
  function haloCss(sizePx) {
    const k = sizePx / HALO_AT;
    const u = (n) => `calc(var(--u) * ${(n * k).toFixed(2)})`;
    return {
      textShadow: [18, 8, 3].map(b => `0 0 ${u(b)} rgba(0, 0, 0, 0.95)`).join(", "),
      stroke: `${u(2.5)} rgba(0, 0, 0, 0.85)`
    };
  }

  // One title on screen at a time: a new one replaces the last.
  let shown = null;

  function removeTitle() {
    if (!shown) return;
    const gone = shown;
    shown = null;
    if (gone.frame) cancelAnimationFrame(gone.frame);
    if (gone.timer) clearTimeout(gone.timer);
    gone.el?.remove();
    const layer = document.getElementById(LAYER_ID);
    if (layer && !layer.children.length) layer.remove();
  }

  function showTitle(data, onGone) {
    removeTitle();

    const size = clampTo(data.size, LIMITS.size, DEFAULTS.size);
    const el = document.createElement("div");
    el.className = "oni-title-text";
    el.textContent = String(data.text ?? "");
    el.style.top = `${clampTo(data.height, LIMITS.height, DEFAULTS.height)}vh`;
    el.style.fontSize = `calc(var(--u) * ${size})`;
    el.style.fontFamily = (FONTS[data.font] ?? FONTS[DEFAULTS.font])[1];
    const halo = haloCss(size);
    el.style.textShadow = halo.textShadow;
    el.style.webkitTextStroke = halo.stroke;
    el.style.paintOrder = "stroke fill";
    ensureLayer().appendChild(el);

    const t = timing(data);
    const startedAt = performance.now();
    const mine = { el, frame: 0, timer: 0 };
    shown = mine;

    const draw = () => {
      if (shown !== mine) return;
      el.style.opacity = String(titleAlpha(performance.now() - startedAt, t));
      mine.frame = requestAnimationFrame(draw);
    };
    draw();

    mine.timer = setTimeout(() => {
      if (shown !== mine) return;
      removeTitle();
      onGone?.();
    }, Math.max(1, t.totalMs));
  }

  // ------------------------------------------------------------
  // On every client
  // ------------------------------------------------------------
  Client.register(KIND, (data, info) => {
    if (typeof document === "undefined") return;
    const sourceId = info.sourceId;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      Client.removeCleanup(sourceId, KIND);
      removeTitle();
    };
    // Ending the event mid-title: down at once.
    Client.addCleanup(sourceId, KIND, finish);
    showTitle(data, finish);
  });

  Hooks.on("canvasTearDown", () => removeTitle());

  // ------------------------------------------------------------
  // The action
  // ------------------------------------------------------------
  EventRegistry.register({
    type: TYPE,
    label: "Location Title",
    category: "Screen",
    defaultData: { type: TYPE, text: "", ...DEFAULTS, wait: true },
    prepare,
    summary: (row) => {
      const text = String(row?.text ?? "").trim() || "(no text)";
      const t = timing(row);
      return `“${text}” · ${(t.totalMs / 1000).toFixed(1)} s`.slice(0, 60);
    },
    execute: async (row, context) => {
      const text = String(row?.text ?? "").trim();
      if (!text) return { ok: true, type: TYPE, skipped: true };

      const t = timing(row);
      Client.run(context?.tileId, KIND, {
        text,
        font: Object.hasOwn(FONTS, row?.font) ? row.font : DEFAULTS.font,
        size: clampTo(row?.size, LIMITS.size, DEFAULTS.size),
        height: clampTo(row?.height, LIMITS.height, DEFAULTS.height),
        fadeIn: t.inMs / 1000,
        hold: t.holdMs / 1000,
        fadeOut: t.outMs / 1000
      });

      // Timed here, not by any one screen: a hidden or slow client cannot
      // hold the event up.
      if (row?.wait !== false) await flow()?.wait?.(context?.tileId, t.totalMs);

      return { ok: true, type: TYPE };
    },
    buildFields: (row, kit) => kit.fields(
      kit.field(
        "Text",
        `<input type="text" class="oni-title-text-input oni-grow" value="${kit.escapeHTML(row.text ?? "")}" placeholder="e.g. Fafnir Castle" />`,
        "The place's name, shown as typed."
      ),
      kit.field(
        "Font",
        `<select class="oni-title-font">${Object.entries(FONTS).map(([key, [label]]) =>
          `<option value="${key}"${(row.font ?? DEFAULTS.font) === key ? " selected" : ""}>${kit.escapeHTML(label)}</option>`).join("")}</select>`
      ),
      kit.field(
        "Size / height",
        `<div class="oni-event-inline-row">
           ${kit.numberInput("oni-title-size", Logic.toNumber(row.size, DEFAULTS.size), { min: LIMITS.size[0], max: LIMITS.size[1], step: 5 })}<span>px</span>
           <span>at</span>${kit.numberInput("oni-title-height", Logic.toNumber(row.height, DEFAULTS.height), { min: LIMITS.height[0], max: LIMITS.height[1], step: 1 })}<span>% down</span>
         </div>`,
        "Size as on a 1080p screen; it scales with the window. Height: where the middle of the text sits, from the top."
      ),
      kit.field(
        "Fade in / hold / out (s)",
        `<div class="oni-event-inline-row">
           ${kit.numberInput("oni-title-in", Logic.toNumber(row.fadeIn, DEFAULTS.fadeIn), { min: LIMITS.fadeIn[0], max: LIMITS.fadeIn[1], step: 0.1 })}
           ${kit.numberInput("oni-title-hold", Logic.toNumber(row.hold, DEFAULTS.hold), { min: LIMITS.hold[0], max: LIMITS.hold[1], step: 0.5 })}
           ${kit.numberInput("oni-title-out", Logic.toNumber(row.fadeOut, DEFAULTS.fadeOut), { min: LIMITS.fadeOut[0], max: LIMITS.fadeOut[1], step: 0.1 })}
         </div>`
      ),
      kit.waitField(row, true, "On: the next event waits until the title is gone. Off: it starts straight away (a camera pan can run under it).")
    ),
    collectFields: (rowEl, kit) => ({
      text: kit.readText(rowEl, ".oni-title-text-input", "").trim(),
      font: kit.readText(rowEl, ".oni-title-font", DEFAULTS.font),
      size: clampTo(kit.readNumber(rowEl, ".oni-title-size", DEFAULTS.size), LIMITS.size, DEFAULTS.size),
      height: clampTo(kit.readNumber(rowEl, ".oni-title-height", DEFAULTS.height), LIMITS.height, DEFAULTS.height),
      fadeIn: clampTo(kit.readNumber(rowEl, ".oni-title-in", DEFAULTS.fadeIn), LIMITS.fadeIn, DEFAULTS.fadeIn),
      hold: clampTo(kit.readNumber(rowEl, ".oni-title-hold", DEFAULTS.hold), LIMITS.hold, DEFAULTS.hold),
      fadeOut: clampTo(kit.readNumber(rowEl, ".oni-title-out", DEFAULTS.fadeOut), LIMITS.fadeOut, DEFAULTS.fadeOut),
      wait: kit.readWait(rowEl, true)
    })
  });

  window.oni.EventSystem.RowsTitle = {
    installed: true,
    // For tests and the console.
    DEFAULTS,
    prepare,
    timing,
    titleAlpha,
    haloCss,
    isShowing: () => !!shown
  };

  console.debug(INSTALL_TAG, "Installed.");
})();
