// Display control — what the Options screen's Display tab does to this browser:
// full screen, Foundry's own graphics quality, and the frame rate.
//
// Quality and frame rate are Foundry's core settings (performanceMode, maxFPS),
// so its own Configure Settings window and our Options always agree. They are
// saved straight to this browser's storage, the way Foundry saves the quality
// it picks by itself: game.settings.set would redraw the whole map each time
// (and close the title screen the Options are open on). The frame rate is then
// put on the running tickers; the quality needs a reload, as Foundry says too.

const LEVELS = ["low", "medium", "high", "max"];   // CONST.CANVAS_PERFORMANCE_MODES 0..3

const core = (key) => { try { return game.settings.get("core", key); } catch { return null; } };
const save = (key, value) => game.settings.storage.get("client").setItem(`core.${key}`, JSON.stringify(value));

export const readQuality = () => LEVELS[core("performanceMode")] ?? "high";
export function writeQuality(level) { const n = LEVELS.indexOf(level); if (n < 0) return false; save("performanceMode", n); return true; }
/** The saved quality is not the one this page was drawn with. */
export const qualityNeedsReload = () => {
  const now = globalThis.canvas?.performance?.mode;
  return Number.isFinite(now) && LEVELS[now] !== readQuality();
};

/** Foundry allows 10-60; the menu offers 60 and 30. */
export const readFrameRate = () => (Number(core("maxFPS") ?? 60) > 30 ? "60" : "30");
export function writeFrameRate(value) {
  const fps = Number(value) === 30 ? 30 : 60;
  save("maxFPS", fps);
  try {
    // Foundry's own rule: Max quality at 60 = no limit.
    const limit = canvas.performance?.mode === 3 && fps === 60 ? 0 : fps;
    for (const t of [canvas.app?.ticker, PIXI.Ticker.shared, PIXI.Ticker.system]) if (t) t.maxFPS = limit;
    if (canvas.performance) canvas.performance.fps = limit;
  } catch (e) { console.warn("[FU Display] frame rate saved, not applied to the running map", e); }
  return true;
}

// ── full screen ──────────────────────────────────────────────────────────────
// The browser's own. It must start from a key press or a click, and every reload
// ends it, so a player who chose it gets it back at their first press.
let leaving = false;
let onLeft = () => {};

export const isFullScreen = () => !!document.fullscreenElement;

export async function enterFullScreen() {
  if (isFullScreen()) return true;
  leaving = false;
  try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); }
  catch (e) { console.warn("[FU Display] this browser did not allow full screen", e); return false; }
  // Keeps Esc as the game's Back button, where the browser can (Chrome and Edge, over https).
  try { await navigator.keyboard?.lock?.(["Escape"]); } catch { /* Esc then leaves full screen */ }
  return true;
}

export async function leaveFullScreen() {
  if (!isFullScreen()) return;
  leaving = true;
  try { navigator.keyboard?.unlock?.(); } catch { /* */ }
  try { await document.exitFullscreen(); } catch { /* already out */ }
}

/** `wanted()`: the player chose full screen. `left()`: they left it with Esc or the browser. */
export function watchFullScreen({ wanted, left }) {
  onLeft = left;
  document.addEventListener("fullscreenchange", () => {
    if (isFullScreen()) return;
    if (!leaving && !document.hidden) onLeft();
    leaving = false;
  });
  // A reload ends full screen too; that is not the player leaving it.
  for (const n of ["beforeunload", "pagehide"]) window.addEventListener(n, () => { leaving = true; });
  if (!wanted()) return;
  const events = ["pointerup", "keydown"];
  const first = (ev) => {
    if (ev.key === "Escape") return;   // not a press the browser accepts
    for (const n of events) window.removeEventListener(n, first, true);
    if (wanted()) enterFullScreen();
  };
  for (const n of events) window.addEventListener(n, first, true);
}
