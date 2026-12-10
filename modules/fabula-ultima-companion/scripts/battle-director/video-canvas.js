// Video portraits drawn into a <canvas> (2026-12-09).
//
// Why: a <video> element on the page gives the compositor a video surface. The turn bar's battler
// webms present only ~6-9 frames per second, and while any of them was on screen Chromium ran the
// WHOLE page at 30 Hz (rAF 33.33 ms; tools/handoffs/hud-fade-frame-fix.md, turn-bar-video-60hz.md).
// Pausing or hiding those videos gave 60 Hz again. So the video now plays DETACHED (never in the
// DOM, so no video surface) and each new frame is copied into a plain 2D canvas, which the page
// composites like any other content.
//
// The canvas keeps the look of the <video> it replaces: its backing store is the video's intrinsic
// size (exactly the pixels the <video> showed), and it takes the same class, so object-fit /
// object-position / transform / filter rules apply unchanged (a canvas is a replaced element).
// drawImage keeps alpha (the 2D context is alpha:true and is cleared before each frame).
//
// One hidden video per distinct file feeds every canvas showing it (the spotlight and a lineup icon
// can show the same actor). A source whose last canvas is released lingers LINGER_MS before it is
// torn down, so a rebuild of the bar (round start, a turn change) picks the running video up again
// and draws its current frame at once: no blank frame, no restart.
//
// Lifecycle: releaseVideoCanvas / releaseVideoCanvasesIn at the owner's teardown points, plus a
// sweep (every SWEEP_MS while any source lives) that releases canvases found detached on two
// sweeps in a row (an icon removed after its exit animation, a layer dropped on scene change).

const LINGER_MS = 2000;
const SWEEP_MS = 1000;
const FALLBACK_MS = 83;   // ~12 fps when requestVideoFrameCallback is missing

const SOURCES = new Map();   // src -> source
let _sweepTimer = 0;

// Debug / cost counters (read by the frame-rate probes; cheap).
export const videoCanvasStats = { draws: 0, drawMs: 0, sourcesMade: 0, sourcesFreed: 0 };

// The backing size a canvas needs to show a video frame 1:1, or null when the frame size is unknown.
// Pure: unit-tested.
export function canvasSizeFor(videoWidth, videoHeight) {
  const w = Math.floor(Number(videoWidth)), h = Math.floor(Number(videoHeight));
  if (!(w > 0) || !(h > 0)) return null;
  return { width: w, height: h };
}

export function isVideoCanvas(el) {
  return !!el && el.tagName === "CANVAS" && !!el.__fuVideoSrc;
}

/** Live sources (debug / leak probes). */
export function videoCanvasSources() {
  return [...SOURCES.values()].map((s) => ({ src: s.src, canvases: s.canvases.size, paused: s.video.paused,
    readyState: s.video.readyState, w: s.video.videoWidth, h: s.video.videoHeight, mode: s.rvfc ? "rvfc" : "timer", lingering: !!s.lingerTimer }));
}

function drawInto(canvas, v, size) {
  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width; canvas.height = size.height;   // resizing also clears
  }
  const ctx = canvas.__fuCtx ?? (canvas.__fuCtx = canvas.getContext("2d", { alpha: true }));
  if (!ctx) return;
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.drawImage(v, 0, 0, size.width, size.height);
}

function paint(s, only = null) {
  const v = s.video;
  if (s.disposed || v.readyState < 2) return;   // HAVE_CURRENT_DATA: a frame to copy
  const size = canvasSizeFor(v.videoWidth, v.videoHeight);
  if (!size) return;
  const t0 = performance.now();
  try {
    if (only) drawInto(only, v, size);
    else for (const c of s.canvases) drawInto(c, v, size);
  } catch { /* a decode hiccup: the next frame repaints */ }
  videoCanvasStats.draws++;
  videoCanvasStats.drawMs += performance.now() - t0;
}

function makeSource(src) {
  const v = document.createElement("video");
  v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true;
  v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
  v.preload = "auto";
  const s = { src, video: v, canvases: new Set(), rvfc: typeof v.requestVideoFrameCallback === "function", rvfcId: 0, timer: 0,
    lingerTimer: 0, disposed: false };
  if (s.rvfc) {
    const onFrame = () => { s.rvfcId = 0; if (s.disposed) return; paint(s); s.rvfcId = v.requestVideoFrameCallback(onFrame); };
    s.rvfcId = v.requestVideoFrameCallback(onFrame);
  } else {
    s.timer = setInterval(() => paint(s), FALLBACK_MS);
  }
  // The first frame as soon as it exists (and again after a seek), whatever the frame callback does.
  s.onData = () => paint(s);
  v.addEventListener("loadeddata", s.onData);
  v.addEventListener("seeked", s.onData);
  v.src = src;
  v.play()?.catch?.(() => { /* autoplay refused: the first frame still paints on loadeddata */ });
  SOURCES.set(src, s);
  videoCanvasStats.sourcesMade++;
  ensureSweep();
  return s;
}

function disposeSource(s) {
  if (s.disposed) return;
  s.disposed = true;
  clearTimeout(s.lingerTimer); s.lingerTimer = 0;
  const v = s.video;
  try { if (s.rvfcId) v.cancelVideoFrameCallback(s.rvfcId); } catch { /* */ }
  s.rvfcId = 0;
  clearInterval(s.timer); s.timer = 0;
  v.removeEventListener("loadeddata", s.onData);
  v.removeEventListener("seeked", s.onData);
  try { v.pause(); v.removeAttribute("src"); v.load(); } catch { /* */ }   // frees the decoder + media
  if (SOURCES.get(s.src) === s) SOURCES.delete(s.src);
  videoCanvasStats.sourcesFreed++;
  if (!SOURCES.size) stopSweep();
}

/**
 * A canvas that shows the looping, muted video at `src`. Give it the same class / inline style the
 * <video> had. Release it with releaseVideoCanvas (or let the detached-canvas sweep do it).
 */
export function createVideoCanvas(src) {
  const canvas = document.createElement("canvas");
  // Transparent until the first frame (as an unloaded <video>), and no 300x150 default backing.
  canvas.width = 0; canvas.height = 0;
  let s = SOURCES.get(src);
  if (s) { clearTimeout(s.lingerTimer); s.lingerTimer = 0; }
  else s = makeSource(src);
  s.canvases.add(canvas);
  canvas.__fuVideoSrc = s;
  canvas.dataset.videoSrc = src;
  paint(s, canvas);   // a running source: its current frame now, no blank frame
  return canvas;
}

export function releaseVideoCanvas(canvas) {
  const s = canvas?.__fuVideoSrc;
  if (!s) return;
  canvas.__fuVideoSrc = null;
  canvas.__fuCtx = null;
  s.canvases.delete(canvas);
  try { canvas.width = 0; canvas.height = 0; } catch { /* */ }   // drop the backing store
  if (!s.canvases.size && !s.disposed && !s.lingerTimer) {
    s.lingerTimer = setTimeout(() => { s.lingerTimer = 0; if (!s.canvases.size) disposeSource(s); }, LINGER_MS);
  }
}

/** Release every video canvas inside `root` (and `root` itself). */
export function releaseVideoCanvasesIn(root) {
  if (!root) return;
  if (isVideoCanvas(root)) releaseVideoCanvas(root);
  for (const c of root.querySelectorAll?.("canvas") ?? []) if (c.__fuVideoSrc) releaseVideoCanvas(c);
}

/** Tear everything down now (battle end with no bar left, tests). */
export function releaseAllVideoCanvases() {
  for (const s of [...SOURCES.values()]) {
    for (const c of [...s.canvases]) releaseVideoCanvas(c);
    disposeSource(s);
  }
}

function sweep() {
  for (const s of [...SOURCES.values()]) {
    for (const c of [...s.canvases]) {
      if (c.isConnected) { c.__fuDetached = 0; continue; }
      c.__fuDetached = (c.__fuDetached ?? 0) + 1;
      if (c.__fuDetached >= 2) releaseVideoCanvas(c);
    }
  }
}
function ensureSweep() { if (!_sweepTimer) _sweepTimer = setInterval(sweep, SWEEP_MS); }
function stopSweep() { clearInterval(_sweepTimer); _sweepTimer = 0; }

/** Debug: pause every source at time `t` (s) and repaint, for same-moment look screenshots. */
export async function freezeVideoCanvasesAt(t) {
  await Promise.all([...SOURCES.values()].map((s) => new Promise((res) => {
    const v = s.video; v.pause();
    const done = () => { paint(s); res(); };
    if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return done();
    v.addEventListener("seeked", done, { once: true }); v.currentTime = t;
    setTimeout(done, 2000);
  })));
}
export function resumeVideoCanvases() { for (const s of SOURCES.values()) s.video.play()?.catch?.(() => {}); }

/**
 * For HTML built as a string and put in the DOM: swap each <video> matching `selector` inside `root`
 * for a video canvas of the same src, keeping class, inline style, title, id and aria/data attributes.
 * Returns the number swapped. Release with releaseVideoCanvasesIn(root) (or the detached sweep).
 */
export function hydrateVideoCanvases(root, selector = "video") {
  let n = 0;
  for (const v of [...(root?.querySelectorAll?.(selector) ?? [])]) {
    if (v.tagName !== "VIDEO") continue;
    const src = v.getAttribute("src") || v.currentSrc;
    if (!src) continue;
    const c = createVideoCanvas(src);
    if (v.className) c.className = v.className;
    const st = v.getAttribute("style"); if (st) c.setAttribute("style", st);
    for (const a of v.attributes) {
      if (a.name === "title" || a.name === "id" || a.name === "role" || a.name.startsWith("aria-") || a.name.startsWith("data-")) c.setAttribute(a.name, a.value);
    }
    c.dataset.videoSrc = src;
    v.replaceWith(c);
    n++;
  }
  return n;
}
