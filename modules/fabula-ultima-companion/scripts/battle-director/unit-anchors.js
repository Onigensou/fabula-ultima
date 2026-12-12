// unit-anchors.js — where a battle unit's head, waist and feet are ON SCREEN.
//
// One answer for every overlay that docks to a unit (NPC status strip and
// name label, status pop text, passive card, NPC HP bar; later the token
// cues). Anchors off token.mesh.getBounds(), the RENDERED sprite rect, like
// brand-mark / aspect-aura / domination-crest already do: the token's grid box
// is wrong on any monster with a non-1.0 token scale, which is most of them
// (measured 2026-10-27: Bandit x1.33 sprite overhangs its box by 23 px top and
// bottom; Gigas x2.45 by ~100 px).
//
// Screen (client) px, re-measured on every call, so pan / zoom / token scale /
// anchor / mirroring / pose swaps track for free. Falls back to the grid box
// when the mesh has no usable bounds.
//
// The canvas element's own page offset comes from viewOrigin() (cached), not
// from view.getBoundingClientRect() per call: these anchors run on every frame
// from several tickers that each WRITE styles (status pops, NPC strip, Soul
// Fragment badge, Dominance Crest), so every read after another ticker's write
// forced a full style + layout pass. Measured on the Oath start in a real fight
// (final-e2e run2 profile, 2.4 s): 296 ms of getBoundingClientRect, ~20 % of
// the main thread (oath-perf-b2.md).

let _origin = null;            // { left, top } of the view in client px, or null = measure on next use
let _originView = null;        // the element the cache belongs to
let _originRO = null;
let _originWinHooked = false;
let _originRefresh = 0;
const ORIGIN_REFRESH_MS = 2000;

function dropOrigin() { _origin = null; }

function watchOrigin(view) {
  try { _originRO?.disconnect(); } catch { /* gone */ }
  _originRO = null; _originView = view; _origin = null;
  try { if (typeof ResizeObserver === "function") { _originRO = new ResizeObserver(dropOrigin); _originRO.observe(view); } } catch { /* no observer: the idle refresh still runs */ }
  if (!_originWinHooked && typeof window !== "undefined") {
    _originWinHooked = true;
    window.addEventListener("resize", dropOrigin, { passive: true });
    window.addEventListener("scroll", dropOrigin, { passive: true });
  }
  // Belt and braces for a move that changes no size (none known: #board is fixed at 0,0): every 2 s re-read it in an
  // idle moment, after the frame's own layout, where the read forces nothing.
  if (!_originRefresh && typeof setInterval === "function") {
    _originRefresh = setInterval(() => {
      const v = _originView;
      if (!v || !_origin) return;
      const read = () => { try { if (v === _originView && _origin) { const r = v.getBoundingClientRect(); _origin = { left: r.left, top: r.top }; } } catch { /* gone */ } };
      if (typeof requestIdleCallback === "function") requestIdleCallback(read, { timeout: 1000 }); else read();
    }, ORIGIN_REFRESH_MS);
  }
}

/**
 * The canvas view's top-left in client px ({ left, top }), cached; re-measured after a resize (of the view or the
 * window) or a scroll, and refreshed in idle time. Use it instead of view.getBoundingClientRect() in per-frame code.
 */
export function viewOrigin(view = globalThis.canvas?.app?.view) {
  if (!view) return null;
  if (view !== _originView) watchOrigin(view);
  if (!_origin) { const r = view.getBoundingClientRect(); _origin = { left: r.left, top: r.top }; }
  return _origin;
}

/** Rendered sprite rect in client px, or null. */
export function spriteRect(token) {
  const view = globalThis.canvas?.app?.view;
  if (!view || !token || token.destroyed) return null;
  const rect = viewOrigin(view);
  let b = null;
  try {
    const m = token.mesh;
    // Under the battle 3D camera the body is drawn away from its 2D spot:
    // drawnMeshBounds moves the rect there (plain getBounds() everywhere else).
    const drawn = globalThis.__ONI_BATTLE_STAGE_3D__?.drawnMeshBounds;
    if (m && !m.destroyed) b = drawn ? drawn(token) : m.getBounds();
  } catch { b = null; }
  if (!b || !(b.width > 0) || !(b.height > 0)) {
    try {
      const tl = token.toGlobal(new PIXI.Point(0, 0));
      const br = token.toGlobal(new PIXI.Point(token.w, token.h));
      b = { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y };
    } catch { return null; }
  }
  const left = rect.left + b.x, top = rect.top + b.y;
  return { left, top, width: b.width, height: b.height, cx: left + b.width / 2, bottom: top + b.height };
}

/** Top-centre of the sprite (above the head). */
export function headPoint(token) {
  const r = spriteRect(token);
  return r ? { x: r.cx, y: r.top } : null;
}

/** Across the body, `f` of the way down from the top (0.58 = waist). */
export function waistPoint(token, f = 0.58) {
  const r = spriteRect(token);
  return r ? { x: r.cx, y: r.top + r.height * f } : null;
}

/** Bottom-centre of the sprite (the feet / painted ground shadow). */
export function feetPoint(token) {
  const r = spriteRect(token);
  return r ? { x: r.cx, y: r.bottom } : null;
}
