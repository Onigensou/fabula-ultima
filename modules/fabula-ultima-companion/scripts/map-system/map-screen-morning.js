// ============================================================================
// Storm morning: the CS001 opening mockup's "morning" look on a walk map (a
// warm tint and falling autumn leaves), from the scene flag
// flags.fabula-ultima-companion.ambience.screenMorning (Oni
// 2026-12-24: "stick to the mockup exactly"; r13: the leaves live in the scene,
// they do not ride along with the camera). Ported as is from opening.js
// (r17 approved):
//
//   - tint: a warm diagonal wash over the whole view, top left
//     rgba(255,226,160,.16) to bottom right clear (screen space)
//
//   - leaves exist in MAP space: when the camera pans, they stay put
//   - as many as 26 per 1920 x 1080 map px in view (at least 5); a new one has
//     a 1-in-10 chance each frame while there is room
//   - each spawns somewhere in or just up-left of the view, drifts right at
//     40-100 px/s (+ a 30 px/s sway) and falls at 55-115 px/s, spinning
//     -2..2 rad/s, fading in to .85; gone once well outside the view
//   - an ellipse 6-10 px by 45% of that, one of four autumn colours
//
// Drawn on a screen canvas right after #board (over the map and its tokens,
// under every event and UI layer), following the canvas camera each frame.
// Each client draws its own; nothing is synced. A hidden tab draws nothing.
//
// On a painted street (flags paintedLook, painted-look.js) the tint is the CUTSCENE's: it shows while an event
// has the game HUD hidden and fades out (2 s) when the HUD returns, as the street's own grade fades back in
// (Oni 12-24: the town arrival looks like the mockup, free walk like the street). The leaves stay.
//
//   screenMorning: true                 the mockup's morning as is
//   screenMorning: { tint, leaves }     false turns that part off
// ============================================================================

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[ONI][ScreenMorning]";
const CANVAS_ID = "oni-screen-morning";
const STAGE = { w: 1920, h: 1080 };
const COLOURS = ["#e0a23a", "#c7642c", "#e9c45a", "#b4482a"];

const rnd = (a, b) => a + Math.random() * (b - a);

/** The parts to draw, from the scene flag; null when the scene has none. Plain, for tests. */
export function readScreenMorning(raw) {
  if (!raw) return null;
  const o = raw === true ? {} : (typeof raw === "object" ? raw : null);
  if (!o) return null;
  return { tint: o.tint !== false, leaves: o.leaves !== false };
}

/** How many leaves fit the view (map px), as the mockup counts them. Plain, for tests. */
export function leafCap(vw, vh) {
  return Math.max(5, Math.round(26 * vw * vh / (1920 * 1080)));
}

const HUD_OFF_CLASS = "oni-event-hud-off";       // event-rows-media.js HUD.bodyClass
const TINT_FADE_S = 2;

/** Whether the tint shows: always on a plain map; on a painted street only while the HUD is hidden. Plain, for tests. */
export function tintWanted(hudOff, scene) {
  return !!hudOff || !scene?.flags?.[MODULE_ID]?.paintedLook;
}

const state = { cfg: null, el: null, ctx: null, raf: 0, last: 0, leaves: [], tintA: null };

function frame(t) {
  state.raf = requestAnimationFrame(frame);
  const { el, ctx, cfg } = state;
  if (!el || !cfg) return;
  const dt = Math.min(0.05, Math.max(0, (t - (state.last || t)) / 1000)); state.last = t;
  if (document.visibilityState === "hidden") return;
  const W = window.innerWidth, H = window.innerHeight;
  if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  const want = tintWanted(document.body?.classList.contains(HUD_OFF_CLASS), canvas?.scene) ? 1 : 0;
  if (state.tintA === null) state.tintA = want;
  else state.tintA = want > state.tintA ? Math.min(want, state.tintA + dt / TINT_FADE_S) : Math.max(want, state.tintA - dt / TINT_FADE_S);
  if (cfg.tint && state.tintA > 0) {
    ctx.globalAlpha = state.tintA;
    // the mockup's 1920 x 1080 stage, covering the window
    const k = Math.max(W / STAGE.w, H / STAGE.h), sw = W / k, sh = H / k;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const gr = ctx.createLinearGradient(0, 0, STAGE.w, STAGE.h);
    gr.addColorStop(0, "rgba(255,226,160,.16)"); gr.addColorStop(1, "rgba(255,200,140,0)");
    ctx.fillStyle = gr; ctx.fillRect(0, 0, sw, sh);
    ctx.globalAlpha = 1;
  }
  if (!cfg.leaves) return;
  const stage = canvas?.stage;
  if (!stage) return;
  // the camera: screen = (map - pivot) * z + centre of the window
  const z = stage.scale.x || 1, vx = stage.pivot.x, vy = stage.pivot.y;
  const vw = W / z, vh = H / z, x0 = vx - vw / 2, y0 = vy - vh / 2;
  const L = state.leaves;
  if (L.length < leafCap(vw, vh) && Math.random() < 0.1) {
    L.push({ x: rnd(x0 - 120, x0 + vw), y: rnd(y0 - 40, y0 + vh * 0.85), a: 0, vx: rnd(40, 100), vy: rnd(55, 115), r: rnd(0, 6), vr: rnd(-2, 2), s: rnd(6, 10), c: COLOURS[Math.floor(rnd(0, 4))] });
  }
  ctx.setTransform(z, 0, 0, z, W / 2 - vx * z, H / 2 - vy * z);
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i];
    p.x += (p.vx + Math.sin(t / 600 + i) * 30) * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.a = Math.min(0.85, p.a + dt * 1.4);
    if (p.y > y0 + vh + 60 || p.x > x0 + vw + 300 || p.x < x0 - 400 || p.y < y0 - 400) { L.splice(i, 1); continue; }
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.globalAlpha = p.a;
    ctx.beginPath(); ctx.ellipse(0, 0, p.s, p.s * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function teardown() {
  if (state.raf) cancelAnimationFrame(state.raf);
  state.el?.remove();
  Object.assign(state, { cfg: null, el: null, ctx: null, raf: 0, last: 0, leaves: [], tintA: null });
}

function build() {
  teardown();
  const fu = canvas?.scene?.flags?.[MODULE_ID];
  if (fu?.oniFabula?.general?.surfaceFxEnabled === false) return;
  const cfg = readScreenMorning(fu?.ambience?.screenMorning);
  if (!cfg) return;
  const board = document.getElementById("board");
  const el = document.createElement("canvas");
  el.id = CANVAS_ID;
  Object.assign(el.style, { position: "fixed", left: "0", top: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "0" });
  if (board?.parentNode) board.insertAdjacentElement("afterend", el); else document.body.prepend(el);
  state.cfg = cfg; state.el = el; state.ctx = el.getContext("2d");
  state.raf = requestAnimationFrame(frame);
}

Hooks.on("canvasReady", () => { try { build(); } catch (e) { console.warn(TAG, "build failed", e); } });
Hooks.on("canvasTearDown", () => teardown());
Hooks.on("updateScene", (scene, change) => {
  if (scene?.id !== canvas?.scene?.id) return;
  if (foundry.utils.hasProperty(change, `flags.${MODULE_ID}.ambience`) || foundry.utils.hasProperty(change, `flags.${MODULE_ID}.oniFabula`)) build();
});
