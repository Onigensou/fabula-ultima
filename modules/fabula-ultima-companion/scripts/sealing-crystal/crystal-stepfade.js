// ============================================================================
// The first fall's stepped fade (2026-12-08; a trial until the user approved `luma`, now the DEFAULT first fall;
// nidhogg-fall.js firstFallTrial, { style: "off" } = the old smooth fade-in): the crystal comes out of the black in
// NES-style steps, 12 since v4 (the user: "in steps, similar to how fading is done in NES" and "pixel that define shape
// is faded in faster than the filling color"). A post-pass on the finished crystal frame (crystal-painter.js draw(),
// after crystal-render, like return-close.js closeIn), in the Worker, over the drawn box only. Pure: no DOM.
//
// sf = { step (1..STEP_FADE.steps), pop (0 | 1: the step's first 2 frames, one step brighter), style ("luma" | "edges") }
//   Brightness is re-derived from each pixel's own RGB (the crystal's pixels are lerp blends, not palette indices):
//   s = sqrt(luma * alpha), 8 levels of LEVEL each; a pixel k levels darker is s - k * LEVEL, and one pushed below
//   CUT is not drawn. Steps 1-8 lean toward the void's blue-violet (TINT_RGB, easing out), 9-12 are true colour.
//   luma  — the palette fade: step n draws the pixels at least LUMA_CUT[n] bright, dimmed by LUMA_SHIFT[n] (step 1
//           ~20% at its brightest in the stills). Glints and lit facets come first as dim versions of themselves,
//           the darkest fill (and the dark rim) last. The light buffer the same, no tint.
//   edges — (rejected; kept working) shape first, in six phases spread over the steps: the silhouette line, + the
//           facet edge lines (both in a dim but visible colour, not their final near-black, from crystal-render's
//           edge mask), + the brightest pixels (glints, highlights), the fill at two levels, the full picture.
// The last step without its pop is the frame as painted (identity): the painter skips the pass.
// ============================================================================

export const STEP_FADE = Object.freeze({
  steps: 12,        // = COMBO.firstLong.steps.length (void-birth.js)
  LEVEL: 0.13,      // one brightness level, in sqrt-luma (0..1): K(7) -> K(6) -> ... roughly one ramp entry per level
  CUT: 0.04,        // below this (sqrt-luma) a pixel is not drawn
  TINT_RGB: Object.freeze([61, 42, 140]),             // #3d2a8c, deep blue-violet (the void itself is black)
  // by step (1..12): steps 1-8 lean violet, easing out (the v3 six-step curve 0.55 / 0.45 / 0.32 / 0.15 / 0 spread over twelve)
  TINT: Object.freeze([0, 0.55, 0.5, 0.45, 0.385, 0.32, 0.235, 0.15, 0.075, 0, 0, 0, 0]),
  // edges style: the silhouette line's sqrt-luma by phase (1..5; 0 = interpolation anchor), and the floor under the facet edge lines (2..5)
  OUTLINE: Object.freeze([0.36, 0.42, 0.44, 0.46, 0.48, 0.44]),
  EDGE_FLOOR: Object.freeze([0, 0, 0.32, 0.36, 0.40, 0.40]),
  HIGHLIGHT: 0.85,  // edges style, step 3: only pixels at least this bright (sqrt-luma) come in
  // luma style, by step + pop (index 1..steps, steps + 1 = the last step's pop): how far each pixel is dimmed
  // (sqrt-luma) and the darkest source pixel still drawn (sqrt-luma; 0 = all). v3 (2026-12-08, the user: "make step 1
  // brighter"): 6 steps, step 1's brightest pixels near 40%. v4 (the user: "the jump from nothing to first step is too
  // far ... each step faster ... probably twice as much"): 12 steps, step 1 gentler (~20% at its brightest in the
  // stills; the game reads ~1.3x brighter), then an even climb to full: SHIFT = 1 - sqrt(peak / 255) for peaks ~18.6
  // apart in 8-bit luma (49 / 68 / ... / 255 over the glints; p99 39 -> 233 in steps of 16-19), and CUT lets in about one
  // more of the crystal's source brightness levels (sqrt-luma 0.96 / 0.82 / 0.67 / 0.55 / 0.46 / 0.42-0.37 / 0.29 /
  // 0.27 / 0.22 / 0.18 / 0.15) per step. The brightest facets still come first and the dark fill last. The last
  // index = one level (0.13) brighter than full, as before.
  LUMA_SHIFT: Object.freeze([0, 0.557, 0.48, 0.416, 0.355, 0.30, 0.251, 0.203, 0.16, 0.117, 0.075, 0.038, 0, -0.13]),
  LUMA_CUT: Object.freeze([0, 0.75, 0.62, 0.51, 0.44, 0.35, 0.28, 0.25, 0.20, 0.165, 0, 0, 0, 0]),
  // edges style (rejected, kept working): its six phases (OUTLINE / EDGE_FLOOR by phase 1..6) spread over the steps;
  // OUTLINE[0] is only the anchor a half phase below phase 1 interpolates from.
  EDGE_PHASES: 6,
});

const S = STEP_FADE, TV = S.TINT_RGB, TY = (77 * TV[0] + 150 * TV[1] + 29 * TV[2]) >> 8;
const _cache = new Map();

/** A multiplier table by effective luma (0..255): 0 = not drawn, else 256 x (new luma / luma). f(s) -> new s or -1. */
function mulTable(f) {
  const m = new Uint16Array(256);
  for (let y = 0; y < 256; y++) {
    const s = Math.sqrt(y / 255), s2 = f(s);
    if (s2 < 0) { m[y] = 0; continue; }
    if (y === 0) { m[y] = 256; continue; }   // a black pixel that is kept stays black
    m[y] = Math.max(1, Math.min(65535, Math.round((256 * 255 * Math.min(1, s2) * Math.min(1, s2)) / y)));
  }
  return m;
}
/** The luma rule: k levels darker (k < 0 brighter), erased under CUT. */
const shiftF = (k) => (s) => { const s2 = s - k * S.LEVEL; return k > 0 && s2 < S.CUT ? -1 : s2; };

/** The tables for one (style, step, pop): { c: [mulOther, mulEdge, mulOutline], l: mulLight | null (all light off), keep, tr, tg, tb } */
export function stepTables(style, step, pop) {
  const key = style + ":" + step + ":" + pop;
  let T = _cache.get(key);
  if (T) return T;
  const t = S.TINT[step] ?? 0;
  // edges: the phase (1..6, fractional f) a step stands for, and k = how many levels down it is (a pop = one step up)
  const N = S.EDGE_PHASES, f = (step * N) / S.steps, e = Math.ceil(f - 1e-9), k = ((S.steps - step - pop) * N) / S.steps;
  let c, l;
  if (style === "edges") {
    const lerp = (A, x) => { const i = Math.min(A.length - 1, Math.floor(x)), j = Math.min(A.length - 1, i + 1); return A[i] + (A[j] - A[i]) * (x - i); };
    const fill = e <= 2 ? () => -1
      : e === 3 ? (s) => (s < S.HIGHLIGHT ? -1 : shiftF(k)(s))
      : shiftF(k);
    const edge = e <= 1 ? () => -1 : e >= N ? shiftF(k) : (s) => Math.max(s - k * S.LEVEL, lerp(S.EDGE_FLOOR, f) + pop * S.LEVEL);
    const outline = e >= N ? shiftF(k) : () => lerp(S.OUTLINE, f) + pop * S.LEVEL;
    const mf = mulTable(fill);
    c = [mf, mulTable(edge), mulTable(outline)];
    l = e <= 3 ? null : mulTable(shiftF(k));
  } else {
    const idx = Math.min(S.steps + 1, step + pop), sh = S.LUMA_SHIFT[idx], cut = S.LUMA_CUT[idx];
    const m = mulTable((s) => (cut > 0 && s < cut ? -1 : s - sh));
    c = [m, m, m];
    l = m;
  }
  const tr = new Uint8Array(256), tg = new Uint8Array(256), tb = new Uint8Array(256);
  for (let y = 0; y < 256; y++) {
    tr[y] = Math.min(255, Math.round((t * TV[0] * y) / TY)); tg[y] = Math.min(255, Math.round((t * TV[1] * y) / TY)); tb[y] = Math.min(255, Math.round((t * TV[2] * y) / TY));
  }
  T = { c, l, keep: Math.round(256 * (1 - t)), tinted: t > 0, tr, tg, tb, k };
  _cache.set(key, T);
  return T;
}

/** Is the pass needed for sf (false: the frame is shown as painted)? */
export const stepFadeOn = (sf) => !!sf && Number.isFinite(Number(sf.step)) && !(Number(sf.step) >= S.steps && !sf.pop);

/**
 * stepFade(C, L, W, H, box, sf, mask): in place over box ([x0, y0, x1, y1] | "full" | null) of the colour buffer C
 * (straight RGBA, a<<24|b<<16|g<<8|r) and the additive light buffer L. mask: the edge mask (edges style; 1 silhouette,
 * 2 facet edge, else 0), or null.
 */
export function stepFade(C, L, W, H, box, sf, mask = null) {
  if (!stepFadeOn(sf) || !box) return;
  const step = Math.max(1, Math.min(S.steps, Math.floor(Number(sf.step)))), pop = sf.pop ? 1 : 0;
  const style = sf.style === "edges" ? "edges" : "luma";
  const T = stepTables(style, step, pop), [m0, m1, m2] = T.c, mL = T.l, keep = T.keep, tinted = T.tinted, tr = T.tr, tg = T.tg, tb = T.tb;
  const useMask = style === "edges" && mask;
  const [x0, y0, x1, y1] = box === "full" ? [0, 0, W - 1, H - 1] : box;
  for (let y = y0; y <= y1; y++) {
    let i = y * W + x0;
    for (let x = x0; x <= x1; x++, i++) {
      const v = C[i];
      if (v !== 0) {
        const a = v >>> 24;
        if (a === 0) C[i] = 0;
        else {
          let r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
          const Y = (77 * r + 150 * g + 29 * b) >> 8, Ye = a === 255 ? Y : ((Y * a + 127) / 255) | 0;
          const cls = useMask ? mask[i] : 0, m = (cls === 1 ? m2 : cls === 2 ? m1 : m0)[Ye];
          if (m === 0) C[i] = 0;
          else {
            r = (r * m) >> 8; g = (g * m) >> 8; b = (b * m) >> 8;
            if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
            if (tinted) {
              let ys = (Y * m) >> 8; if (ys > 255) ys = 255;
              r = ((r * keep) >> 8) + tr[ys]; g = ((g * keep) >> 8) + tg[ys]; b = ((b * keep) >> 8) + tb[ys];
              if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
            }
            C[i] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
          }
        }
      }
      const w = L[i];
      if (w !== 0) {
        if (!mL) { L[i] = 0; continue; }
        let r = w & 255, g = (w >>> 8) & 255, b = (w >>> 16) & 255;
        const m = mL[(77 * r + 150 * g + 29 * b) >> 8];
        if (m === 0) { L[i] = 0; continue; }
        r = (r * m) >> 8; g = (g * m) >> 8; b = (b * m) >> 8;
        if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
        L[i] = ((w & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
  }
}
