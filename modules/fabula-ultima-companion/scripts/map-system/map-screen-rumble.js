// ============================================================================
// Screen rumble: the CS001 opening mockup's moving-carriage sway on a scene,
// from the scene flag flags.fabula-ultima-companion.ambience.screenRumble
// (Oni 2026-12-24, port watch 2: the carriage interior had no idle shake).
// Ported as is from opening.js (r17 approved), "the floor rumbles":
//
//   x = sin(t / 130 ms) * 1.6,  y = |sin(t / 210 ms)| * 2.4   (1920 x 1080 stage px)
//
// The whole map view (#board) is nudged by that offset every frame, scaled to
// the window. It uses the CSS `translate` property, so a Screen Effect shake
// (which animates `transform`) adds on top of it, as in the mockup. Each client
// draws its own; nothing is synced. A hidden tab draws nothing.
//
//   screenRumble: true
// ============================================================================

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[ONI][ScreenRumble]";
const STAGE = { w: 1920, h: 1080 };

/** The offset at time t (ms), in stage px. Plain, for tests. */
export function rumbleOffset(t) {
  return { x: Math.sin(t / 130) * 1.6, y: Math.abs(Math.sin(t / 210)) * 2.4 };
}

const state = { on: false, raf: 0 };

function board() { return document.getElementById("board"); }

function frame(t) {
  state.raf = requestAnimationFrame(frame);
  if (document.visibilityState === "hidden") return;
  const b = board();
  if (!b) return;
  const k = Math.max(window.innerWidth / STAGE.w, window.innerHeight / STAGE.h);
  const o = rumbleOffset(t);
  b.style.translate = `${(o.x * k).toFixed(2)}px ${(o.y * k).toFixed(2)}px`;
  b.style.scale = "1.006";   // a hair bigger, so the sway never shows the window's edge
}

function teardown() {
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = 0;
  if (state.on) { const b = board(); if (b) { b.style.translate = ""; b.style.scale = ""; } }
  state.on = false;
}

function build() {
  teardown();
  const fu = canvas?.scene?.flags?.[MODULE_ID];
  if (fu?.oniFabula?.general?.surfaceFxEnabled === false) return;
  if (fu?.ambience?.screenRumble !== true) return;
  state.on = true;
  state.raf = requestAnimationFrame(frame);
}

Hooks.on("canvasReady", () => { try { build(); } catch (e) { console.warn(TAG, "build failed", e); } });
Hooks.on("canvasTearDown", () => teardown());
Hooks.on("updateScene", (scene, change) => {
  if (scene?.id !== canvas?.scene?.id) return;
  if (foundry.utils.hasProperty(change, `flags.${MODULE_ID}.ambience`) || foundry.utils.hasProperty(change, `flags.${MODULE_ID}.oniFabula`)) build();
});
