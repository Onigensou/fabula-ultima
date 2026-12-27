// ============================================================================
// Playtest Console · Feedback (lane PT-C) — screenshots
// ----------------------------------------------------------------------------
// A picture of this client's game map (the PIXI canvas), scaled to at most
// ~1280 px wide and encoded as WebP. Only the map is captured: windows, chat,
// dialogue boxes and HUDs are HTML on top of it and are not in the picture
// (the feedback item carries the dialogue lines as text instead).
//
// Used by the GM console (its own view) and, with the opt-in setting ON, by
// the GM's own test player client (playtest-feedback.js), which sends back
// nothing but this image.
// ============================================================================

export const MAX_WIDTH = 1280;
export const QUALITY = 0.8;

const clampWidth = (w) => Math.max(320, Math.min(1920, Number(w) || MAX_WIDTH));

function toBlob(cv, type, quality) {
  return new Promise((resolve, reject) => {
    try { cv.toBlob((b) => (b ? resolve(b) : reject(new Error("the browser could not encode the picture"))), type, quality); }
    catch (e) { reject(e); }
  });
}

function scaled(srcW, srcH, maxWidth) {
  const s = Math.min(1, clampWidth(maxWidth) / Math.max(1, srcW));
  return { w: Math.max(1, Math.round(srcW * s)), h: Math.max(1, Math.round(srcH * s)) };
}

/**
 * The map as this client sees it right now → { blob, width, height }.
 * Renders one frame and copies it in the same task (the WebGL buffer is
 * still filled then), so it works without preserveDrawingBuffer.
 */
export async function captureCanvasBlob({ maxWidth = MAX_WIDTH, quality = QUALITY } = {}) {
  const cvs = globalThis.canvas;
  const app = cvs?.app;
  if (!cvs?.ready || !app?.renderer) throw new Error("the map is not drawn on this client");
  const renderer = app.renderer;
  const view = renderer.view ?? app.view;
  if (!view?.width || !view?.height) throw new Error("the map has no size");
  const { w, h } = scaled(view.width, view.height, maxWidth);
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  const g = out.getContext("2d");
  renderer.render(app.stage);
  g.drawImage(view, 0, 0, w, h);
  const blob = await toBlob(out, "image/webp", quality);
  return { blob, width: w, height: h };
}

/** An image file the GM picked (when capture failed) → a WebP of at most ~1280 px. */
export async function imageFileToBlob(file, { maxWidth = MAX_WIDTH, quality = QUALITY } = {}) {
  if (!file || !/^image\//.test(file.type || "")) throw new Error("not an image file");
  const bmp = await createImageBitmap(file);
  const { w, h } = scaled(bmp.width, bmp.height, maxWidth);
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  out.getContext("2d").drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await toBlob(out, "image/webp", quality);
  return { blob, width: w, height: h };
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(blob);
  });
}

/** Only an image data URL is accepted (what an opted-in client sends back). */
export async function dataUrlToBlob(dataUrl) {
  const s = String(dataUrl ?? "");
  if (!/^data:image\/(webp|png|jpeg);base64,/.test(s)) throw new Error("not an image");
  const resp = await fetch(s);
  return resp.blob();
}
