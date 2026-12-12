// ============================================================================
// Sealing Crystal — one crystal's painter: crystal-render.js plus the frame
// hand-off. Pure (no DOM, no Foundry): the Worker (crystal-worker.js), the
// main-thread fallback (crystal-runtime.js) and the Node test all use this.
// ============================================================================

import { makeCrystal, crystalMesh } from "./crystal-render.js";
import { closeTables, closeIn } from "./return-close.js";
import { DstTrack, clearBox } from "./box-frame.js";
import { stepFade, stepFadeOn } from "./crystal-stepfade.js";

/**
 * The effect frame every crystal is painted into, in effect px. The crystal's
 * feet (its floor point) sit at (CX, FLOOR). Sized from the measured extent of
 * the idle crystal over a full turn at every crack stage, beams included
 * (seed 68: x CX +-290, y FLOOR -390 .. +108), with room to spare: the light
 * must not be cut by the frame's edge (mockup 7c), least of all below the feet.
 */
export const FRAME = Object.freeze({ W: 608, H: 548, CX: 304, FLOOR: 424 });
/** The death's frame: wide enough for the shatter's burst (~6 crystal radii; mockup 11p's 1120² frame). */
export const DEATH_FRAME = Object.freeze({ W: 1120, H: 1120, CX: 560, FLOOR: 720 });

/** The look the user chose (mockup defaults, 2026-11-10): seed 68, glass 95 %, soul shows 40 %, rage 180 %, rays Strong, soul green, 12 s turn. */
export const LOOK = Object.freeze({ seed: 68, glass: 0.95, flameSee: 0.4, rage: 1.8, rays: 2, rayColor: "green", rayMotion: "still", glow: true, turn: 12 });

export function makeCrystalPainter({ W = FRAME.W, H = FRAME.H, CX = FRAME.CX, FLOOR = FRAME.FLOOR, seed = LOOK.seed, band = null } = {}) {
  // band [y0, y1): only those rows painted (crystal-render.js makeCrystal); the buffers are still the whole frame's,
  // their rects inside the band (the death painted by several painters at once: crystal-death-show.js)
  band = Array.isArray(band) ? [Math.max(0, band[0] | 0), Math.min(H, band[1] | 0)] : null;
  const cr = makeCrystal(W, H, band), mesh = crystalMesh(seed), n = W * H;
  let tab = null;   // Nidhogg's return: the close-in's per-pixel tables, built the first time it is asked for
  let edgeMask = null, edgeBox = null;   // the first fall's "edges" steps (rejected style, still reachable): crystal-render's edge mask, made when first asked for
  // (crystal death 60 fps pass, 2026-11-17, pixel-identical) premultiplied only over the box the frame was drawn in
  // (makeCrystal box()) and the handed-back buffer's last rect: box-frame.js DstTrack, as the fall's painters
  const out = { c: new DstTrack(W, H), l: new DstTrack(W, H) };
  return {
    W, H, mesh, band,
    /** The trial's particle flame instance, or null when this painter never took st.soulFlame (tests). */
    particleFlame: () => cr.particleFlame(),
    /**
     * Pre-warm the particle flame (first-fall D2, fix-batch-6b): build the flame (its 0.7 s sim pre-warm) and run one
     * throwaway paint through the whole particle path (splat, field, glows), so the JIT and the instance are ready
     * BEFORE the first real particle frame. The flame is the real one (kept; a later frame steps it from here and the
     * module rebases the gap), nothing is shown. No-op when the flame already exists. Returns the ms it cost (0 = no-op).
     */
    warmFlame() {
      if (cr.particleFlame()) return 0;
      const t0 = (globalThis.performance ?? Date).now();
      this.draw({ t: 0, st: { stage: 0, stageT: -1e9, hitT: null, hitSide: 1, deathT: null, floorClip: false, reveal: 1, opaque: 0, flameK: 1, soulFlame: "particle" } });
      return (globalThis.performance ?? Date).now() - t0;
    },
    /**
     * Paint the crystal at time t (s) with state st, into the handed-back
     * buffers when given (else new ones). Returns the two buffers + the cost.
     * st.close = { front } (Nidhogg's return, phase 1: return-close.js): the
     * dark closes in on what was painted, front in crystal heights from the heart.
     * st.stepFade = { step 1..STEP_FADE.steps (12), pop, style } (the first fall's stepped fade, crystal-stepfade.js):
     * the NES-style steps, a pass over what was painted; absent (or the last step without its pop) = the frame as painted.
     */
    draw({ t, st, color, light }) {
      const t0 = (globalThis.performance ?? Date).now();
      const sf = stepFadeOn(st?.stepFade) ? st.stepFade : null, edges = sf?.style === "edges";
      if (edges) { if (edgeMask) clearBox(edgeMask, W, edgeBox); else edgeMask = new Uint8Array(n); edgeBox = "full"; }
      const f = cr.draw(t, edges ? { cx: CX, floorY: FLOOR, ...LOOK, ...st, mesh, edgeMask } : { cx: CX, floorY: FLOOR, ...LOOK, ...st, mesh });
      const front = Number(st?.close?.front);
      const box = cr.box();
      if (edges) edgeBox = box;   // every mark lies in the drawn box
      if (Number.isFinite(front)) closeIn(f.color, f.light, (tab ??= closeTables({ W, H, CX, FLOOR, mesh })), front, box);
      if (sf) stepFade(f.color, f.light, W, H, box, sf, edges ? edgeMask : null);
      let c, l;
      try { c = out.c.out(color, f.color, box); l = out.l.out(light, f.light, box); }
      catch (e) { out.c.lost(); out.l.lost(); throw e; }
      return { color: c.u32.buffer, light: l.u32.buffer, cRect: c.rect, lRect: l.rect, ms: (globalThis.performance ?? Date).now() - t0 };
    },
  };
}

/**
 * Copy src -> dst PREMULTIPLIED (rgb x alpha), and return the box of non-empty pixels [x0, y0, x1, y1] (null when
 * empty). Premultiplying here lets the host upload the bytes as they are: asking WebGL to premultiply on upload
 * (UNPACK_PREMULTIPLY_ALPHA) makes Chrome convert every pixel on the MAIN thread (measured 2026-11-10: ~2.6 ms a
 * frame on an RTX 3060 Ti, ~11 ms with the CPU slowed 4x). The box lets it upload only the part that changed.
 * Rounding: the same (v * a + 127) / 255 a GPU unpack does, near enough that no pixel art step changes.
 */
export function premultiply(src, dst, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < H; y++) {
    let rowAny = false;
    for (let x = 0; x < W; x++, i++) {
      const v = src[i];
      if (v === 0) { dst[i] = 0; continue; }
      const a = v >>> 24;
      if (a === 255) dst[i] = v;
      else if (a === 0) { dst[i] = 0; continue; }
      else {
        const r = ((v & 255) * a + 127) / 255 | 0, g = (((v >>> 8) & 255) * a + 127) / 255 | 0, b = (((v >>> 16) & 255) * a + 127) / 255 | 0;
        dst[i] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
      }
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      rowAny = true;
    }
    if (rowAny) { if (y < y0) y0 = y; y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}
