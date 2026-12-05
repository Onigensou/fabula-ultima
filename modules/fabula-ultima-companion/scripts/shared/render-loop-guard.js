/**
 * render-loop-guard — one broken sprite must never black out the board.
 *
 * Playtest 2026-12-05: Blanche's battle sprite texture was destroyed while her token mesh still drew it. PIXI then
 * threw "Cannot read properties of null (reading 'width')" inside the frame, and PIXI's ticker only asks for the next
 * animation frame AFTER a clean update, so one throw stopped the board for good: black canvas, frozen board, while
 * the battle (DOM, sockets) kept running.
 *
 * Two nets:
 *   1. Before each frame, a token mesh holding a destroyed / empty-bodied texture is put back on the token's own image
 *      (or PIXI.Texture.EMPTY) and the token is asked to refresh. Logged once per token with what was there, so the
 *      cause can be traced ("[FU][render-guard]").
 *   2. A watchdog: while the page is visible and the ticker claims to run, if no frame has drawn for STALL_MS it
 *      restarts the ticker (stop + start re-arms its animation frame) and logs it.
 */

const TAG = "[FU][render-guard]";
const STALL_MS = 3000;
const WATCH_MS = 1000;

// ── pure rules (tested in render-loop-guard.test.mjs) ───────────────────────

/** A texture PIXI cannot draw: missing, destroyed, or with no size frame left. */
export function isDeadTexture(tex) {
  if (!tex) return true;
  if (tex.destroyed === true) return true;
  if (!tex.orig || !tex._frame && !tex.frame) return true;
  const bt = tex.baseTexture;
  if (!bt || bt.destroyed === true) return true;
  return false;
}

/** The texture to put back: the token's own image when it can draw, else the empty texture. */
export function replacementFor(ownTexture, emptyTexture) {
  return ownTexture && !isDeadTexture(ownTexture) ? ownTexture : emptyTexture;
}

/** The ticker looks stalled: it says it runs, the page is visible, and nothing drew for longer than stallMs. */
export function isStalled({ started, hidden, lastFrameAt, now, stallMs = STALL_MS }) {
  return !!started && !hidden && Number.isFinite(lastFrameAt) && now - lastFrameAt > stallMs;
}

// ── install ─────────────────────────────────────────────────────────────────

const _reported = new Set();
let _lastFrameAt = NaN;
let _watch = null;
let _onPost = null;
let _repair = null;

function repairTokens() {
  const tokens = globalThis.canvas?.tokens?.placeables;
  if (!tokens) return;
  for (const t of tokens) {
    const mesh = t?.mesh;
    if (!mesh || mesh.destroyed || t.destroyed) continue;
    if (!isDeadTexture(mesh.texture)) continue;
    const next = replacementFor(t.texture, PIXI.Texture.EMPTY);
    if (!_reported.has(t.id)) {
      _reported.add(t.id);
      console.warn(`${TAG} ${t.name} (${t.id}) had a destroyed sprite texture; put back ${next === PIXI.Texture.EMPTY ? "an empty texture" : "its own image"}`, {
        src: t.document?.texture?.src, baseCacheIds: mesh.texture?.baseTexture?.textureCacheIds ?? null,
      });
    }
    try { mesh.texture = next; } catch { /* */ }
    try { t.renderFlags?.set?.({ refreshMesh: true, refreshSize: true }); } catch { /* */ }
    // Its own image was the dead one too: redraw the token, which loads its art fresh (what fixed Blanche by hand).
    if (next === PIXI.Texture.EMPTY && !t.__fuRedrawing) {
      t.__fuRedrawing = true;
      Promise.resolve().then(() => t.draw()).catch(() => {}).finally(() => { try { t.__fuRedrawing = false; } catch { /* */ } });
    }
  }
}

// Tripwire: who destroys a texture a token is still drawing? Logs the call stack once per base texture, then lets the
// destroy go ahead (the per-frame net above puts the token back on a drawable image).
function tokenUsing(bt) {
  const live = globalThis.canvas?.scene?.tokens;
  for (const t of globalThis.canvas?.tokens?.placeables ?? []) {
    // A token being deleted frees its own textures: Foundry's _onDelete runs after the document left the scene.
    if (live?.has && !live.has(t.id)) continue;
    if (t?.mesh?.texture?.baseTexture === bt || t?.texture?.baseTexture === bt) return t;
  }
  return null;
}
function installTripwire() {
  const BT = globalThis.PIXI?.BaseTexture?.prototype;
  if (!BT || BT.__fuRenderGuard) return;
  const orig = BT.destroy;
  BT.destroy = function (...args) {
    try {
      if (!this.destroyed && !this.__fuReported) {
        const t = tokenUsing(this);
        if (t) {
          this.__fuReported = true;
          console.warn(`${TAG} a texture ${t.name} (${t.id}) is drawing is being destroyed`, { cacheIds: this.textureCacheIds, stack: new Error().stack });
        }
      }
    } catch { /* */ }
    return orig.apply(this, args);
  };
  Object.defineProperty(BT, "__fuRenderGuard", { value: true });
}

function install() {
  try { installTripwire(); } catch { /* */ }
  const app = globalThis.canvas?.app;
  if (!app?.ticker || !app.renderer) return;
  uninstall();
  _lastFrameAt = performance.now();
  _onPost = () => { _lastFrameAt = performance.now(); };
  app.renderer.on("postrender", _onPost);
  // Runs before the render listener (render is LOW priority), so a dead texture is fixed before PIXI reads it.
  _repair = () => { try { repairTokens(); } catch { /* never let the net itself throw */ } };
  app.ticker.add(_repair, null, PIXI.UPDATE_PRIORITY.HIGH);
  _watch = setInterval(() => {
    try {
      const tk = globalThis.canvas?.app?.ticker;
      if (!tk) return;
      const now = performance.now();
      if (!isStalled({ started: tk.started, hidden: document.hidden, lastFrameAt: _lastFrameAt, now })) return;
      console.warn(`${TAG} the board drew no frame for ${Math.round(now - _lastFrameAt)} ms; restarting its frame loop`);
      try { repairTokens(); } catch { /* */ }
      tk.stop(); tk.start();
      _lastFrameAt = now;   // give it a full window before the next check
    } catch { /* */ }
  }, WATCH_MS);
}

function uninstall() {
  try { if (_watch) clearInterval(_watch); } catch { /* */ }
  _watch = null;
  try { if (_onPost) globalThis.canvas?.app?.renderer?.off?.("postrender", _onPost); } catch { /* */ }
  try { if (_repair) globalThis.canvas?.app?.ticker?.remove?.(_repair); } catch { /* */ }
  _onPost = null; _repair = null;
}

if (globalThis.Hooks?.on) {
  Hooks.on("canvasReady", () => { try { _reported.clear(); install(); } catch (e) { console.warn(`${TAG} install failed`, e); } });
  Hooks.on("canvasTearDown", () => { try { uninstall(); } catch { /* */ } });
}

export const __test = { repairTokens };
