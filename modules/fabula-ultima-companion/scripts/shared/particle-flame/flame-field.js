// Particle flame: the field and the threshold. Ported from the flame particle lab's renderer
// (tools/handoffs/flame-particle-lab/flame-render.js splatAll / finishField / panel, 2026-12-11), writing into a
// pixelfx frame ({ w, h, ox, oy, color: Uint32Array, light: Uint32Array }, colours packed 0xAABBGGRR) instead of a
// canvas. Pure: no DOM, so it runs in a Worker and in Node.
//
// Each particle is splatted (heat x mass) as a TEARDROP along its velocity (round at the back, pointed at the front)
// into one field over the box. The field is compressed, F' = 1 - exp(-gain F), and cut into stepped bands of the bright
// half of the ramp. The band colour reads a 3x3-smoothed copy (bands follow the whole shape, no speckle); the cut and the
// optional outline read the raw field. The halo is additive light from a blurred quarter-res copy, held to 35 % on
// flame pixels. Only the touched rectangle is processed (same pixels as the lab's whole-panel pass).
//
// For a baked loop (P3) the pieces are separate: splat() fills the RAW sum (F), mixRaw() crossfades two raw fields,
// finish() compresses and builds the band and halo copies, paint() cuts and writes.

export class FlameField {
  /** box { x0, y0, w, h }: integers, in sim space (the same box as the FlameSim's). */
  constructor(box) {
    this.box = box; const W = (this.W = box.w), H = (this.H = box.h);
    this.F = new Float32Array(W * H); this.FS = new Float32Array(W * H);
    this.GW = Math.ceil(W / 4); this.GH = Math.ceil(H / 4);
    this.G = new Float32Array(this.GW * this.GH); this.G2 = new Float32Array(this.GW * this.GH);
    this.bx0 = W; this.by0 = H; this.bx1 = -1; this.by1 = -1;   // touched rectangle, field px (inclusive)
    this.finished = false;
  }
  /** Empty the field (only the rectangle the last frame touched). */
  clear() {
    const { F, FS, W } = this;
    if (this.bx1 >= this.bx0) for (let y = this.by0; y <= this.by1; y++) { F.fill(0, y * W + this.bx0, y * W + this.bx1 + 1); FS.fill(0, y * W + this.bx0, y * W + this.bx1 + 1); }
    this.bx0 = this.W; this.by0 = this.H; this.bx1 = -1; this.by1 = -1; this.finished = false;
  }
  touch(x0, y0, x1, y1) {
    if (x0 < this.bx0) this.bx0 = x0; if (y0 < this.by0) this.by0 = y0; if (x1 > this.bx1) this.bx1 = x1; if (y1 > this.by1) this.by1 = y1;
  }
  /** Add raw heat at a sim-space pixel (integer coords). Used by a source's own hot matter. */
  put(xx, yy, v) {
    const x = xx - this.box.x0, y = yy - this.box.y0;
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    this.F[y * this.W + x] += v; this.touch(x, y, x, y);
  }

  // ---- 1. the raw field ----
  /** Clear, then splat every flame particle of sim, then the source's own heat (sim.src.heat). */
  splat(sim, P) {
    this.clear();
    const F = this.F, W = this.W, H = this.H, n = sim.n, X0 = this.box.x0, Y0 = this.box.y0;
    const SX = sim.x, SY = sim.y, VX = sim.vx, VY = sim.vy, AGE = sim.age, LIFE = sim.life, MASS = sim.mass, SIZE = sim.size, KIND = sim.kind;
    let bx0 = this.bx0, by0 = this.by0, bx1 = this.bx1, by1 = this.by1;
    for (let k = 0; k < n; k++) {
      if (KIND[k] !== 0) continue;
      const age = AGE[k], u = age / LIFE[k]; if (u >= 1) continue;
      // a puff: swells as it rises while its heat falls, so its banded footprint shrinks smoothly to nothing;
      // cools slowly while young, then fast: (1 - u^1.6)^1.6
      const heat = Math.pow(1 - Math.pow(u, 1.6), 1.6) * MASS[k], swell = 0.6 + 0.4 * Math.min(1, age / 0.05);
      const r = P.splat * SIZE[k] * swell * (1 + 0.35 * u); if (r < 0.45) continue;
      // a teardrop along the motion: round at the back, pointed at the front (the way the gas is going)
      const x = SX[k] - X0, y = SY[k] - Y0, vx = VX[k], vy = VY[k], sp = Math.hypot(vx, vy);
      let L = sp * P.stretch; if (L > 14) L = 14;
      const ux = sp > 1e-3 ? vx / sp : 0, uy = sp > 1e-3 ? vy / sp : -1;
      const bx = x - ux * L * 0.6, by = y - uy * L * 0.6, fx = x + ux * (L * 0.4 + r * 0.9), fy = y + uy * (L * 0.4 + r * 0.9);
      const sx = fx - bx, sy = fy - by, L2 = sx * sx + sy * sy;
      const x0 = Math.max(0, Math.floor(Math.min(bx, fx) - r)), x1 = Math.min(W - 1, Math.ceil(Math.max(bx, fx) + r));
      const y0 = Math.max(0, Math.floor(Math.min(by, fy) - r)), y1 = Math.min(H - 1, Math.ceil(Math.max(by, fy) + r));
      if (x1 < x0 || y1 < y0) continue;
      if (x0 < bx0) bx0 = x0; if (x1 > bx1) bx1 = x1; if (y0 < by0) by0 = y0; if (y1 > by1) by1 = y1;
      for (let yy = y0; yy <= y1; yy++) {
        const dy = yy + 0.5 - by, row = yy * W;
        for (let xx = x0; xx <= x1; xx++) {
          const dx = xx + 0.5 - bx;
          let tt = L2 > 1e-6 ? (dx * sx + dy * sy) / L2 : 0; tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          const ex = dx - sx * tt, ey = dy - sy * tt, d2 = ex * ex + ey * ey, rr = r * (1 - 0.8 * tt * tt), r2 = rr * rr;
          if (d2 >= r2) continue;
          const v = 1 - d2 / r2; F[row + xx] += heat * v * v;
        }
      }
    }
    this.bx0 = bx0; this.by0 = by0; this.bx1 = bx1; this.by1 = by1;
    // the source's own hot matter (the orb: the hottest part of the same field, so it merges with its flame)
    if (sim.src.heat) {
      const back = { x: sim.offX - sim.stepOffX, y: sim.offY - sim.stepOffY };
      sim.src.heat(sim.t, this._put || (this._put = (x, y, v) => this.put(x, y, v)), sim.offX, sim.offY, back);
    }
    return this;
  }
  /** Crossfade two RAW fields (same box) into this one: this = a (1 - t) + b t. For a seamless baked loop. */
  mixRaw(a, b, t) {
    const x0 = Math.min(a.bx0, b.bx0), y0 = Math.min(a.by0, b.by0), x1 = Math.max(a.bx1, b.bx1), y1 = Math.max(a.by1, b.by1);
    this.clear();
    if (x1 < x0) return this;
    const W = this.W, F = this.F, A = a.F, Bf = b.F;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; F[i] = A[i] * (1 - t) + Bf[i] * t; }
    this.touch(x0, y0, x1, y1);
    return this;
  }

  // ---- 2. compression, the smoothed copy for band colour, and the halo source ----
  finish(P) {
    const { F, FS, W, H, G, G2, GW, GH } = this, g = P.gain;
    G.fill(0);
    if (this.bx1 < this.bx0) { this.finished = true; return this; }
    const x0 = this.bx0, y0 = this.by0, x1 = this.bx1, y1 = this.by1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; F[i] = F[i] > 0 ? 1 - Math.exp(-g * F[i]) : 0; }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (F[i] <= 0) { FS[i] = 0; continue; }
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; s += F[yy * W + xx] * (dx || dy ? 1 : 2); n += dx || dy ? 1 : 2; } }
      FS[i] = s / n;
    }
    // halo source: block means at 1/4 res, blurred twice (5-tap box), over the touched cells +- 4
    const cx0 = x0 >> 2, cy0 = y0 >> 2, cx1 = x1 >> 2, cy1 = y1 >> 2;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) G[(y >> 2) * GW + (x >> 2)] += F[y * W + x] / 16;
    const gx0 = Math.max(0, cx0 - 4), gx1 = Math.min(GW - 1, cx1 + 4), gy0 = Math.max(0, cy0 - 4), gy1 = Math.min(GH - 1, cy1 + 4);
    G2.fill(0);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { let s = 0; for (let d = -2; d <= 2; d++) { const xx = x + d; if (xx >= 0 && xx < GW) s += G[y * GW + xx]; } G2[y * GW + x] = s / 5; }
      for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { let s = 0; for (let d = -2; d <= 2; d++) { const yy = y + d; if (yy >= 0 && yy < GH) s += G2[yy * GW + x]; } G[y * GW + x] = s / 5; }
    }
    this.gx0 = gx0; this.gx1 = gx1; this.gy0 = gy0; this.gy1 = gy1;
    this.finished = true;
    return this;
  }
  gAt(x, y) {
    const { G, GW, GH } = this;
    const fx = Math.max(0, Math.min(GW - 1.001, (x + 0.5) / 4 - 0.5)), fy = Math.max(0, Math.min(GH - 1.001, (y + 0.5) / 4 - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy, i = iy * GW + ix;
    const ix1 = Math.min(GW - 1, ix + 1), iy1 = Math.min(GH - 1, iy + 1);
    return (G[i] * (1 - ax) + G[iy * GW + ix1] * ax) * (1 - ay) + (G[iy1 * GW + ix] * (1 - ax) + G[iy1 * GW + ix1] * ax) * ay;
  }

  // ---- 3. the cut, into a pixelfx frame ----
  /**
   * frame: pixelfx frame. (sx, sy): where the sim origin lands, in the frame's screen space (rounded to a pixel).
   * look: { ramp (hot-first, packed ABGR, >= 7 entries), bands [5 ramp indices for th0..th4], outline (ramp index or
   *         -1), glowColor (ABGR), glowK (x the halo), flame, light, embers (booleans), sim (for the embers) }
   * After the call, this.rectC / this.rectL hold the rectangles it may have written (frame px, inclusive).
   */
  paint(frame, sx, sy, P, look) {
    if (!this.finished) this.finish(P);
    const { F, FS, W, H } = this, B = this.box;
    const C = frame.color, Lb = frame.light, fw = frame.w, fh = frame.h;
    const offX = Math.floor(sx + 0.5) + B.x0 - (frame.ox | 0), offY = Math.floor(sy + 0.5) + B.y0 - (frame.oy | 0);
    const ramp = look.ramp, bands = look.bands ?? [0, 1, 2, 3, 4], Hb = bands.map((i) => ramp[i]);
    const oi = look.outline ?? -1, OC = oi >= 0 ? ramp[oi] : 0;
    const th0 = P.th0, th1 = P.th1, th2 = P.th2, th3 = P.th3, th4 = P.th4;
    // what this call wrote, in FRAME px (inclusive; x0 > x1 = nothing): for a box-tracking painter (BoxPainter.markC/markL)
    const rc = (this.rectC = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }), rl = (this.rectL = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const grow = (r, x0, y0, x1, y1) => { if (x0 < r.x0) r.x0 = x0; if (y0 < r.y0) r.y0 = y0; if (x1 > r.x1) r.x1 = x1; if (y1 > r.y1) r.y1 = y1; };
    const clipGrow = (r, x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(fw - 1, x1); y1 = Math.min(fh - 1, y1); if (x1 >= x0 && y1 >= y0) grow(r, x0, y0, x1, y1); };
    if (look.flame !== false && this.bx1 >= this.bx0) {
      clipGrow(rc, this.bx0 + offX, this.by0 + offY, this.bx1 + offX, this.by1 + offY);
      for (let y = this.by0; y <= this.by1; y++) {
        const fy = y + offY; if (fy < 0 || fy >= fh) continue;
        for (let x = this.bx0; x <= this.bx1; x++) {
          const i = y * W + x; if (F[i] <= th4) continue;
          const fx = x + offX; if (fx < 0 || fx >= fw) continue;
          let col;
          if (OC && (x === 0 || y === 0 || x === W - 1 || y === H - 1 || F[i - 1] <= th4 || F[i + 1] <= th4 || F[i - W] <= th4 || F[i + W] <= th4)) col = OC;
          else {
            const v = Math.max(th4 + 1e-4, FS[i]);
            col = Hb[v > th0 ? 0 : v > th1 ? 1 : v > th2 ? 2 : v > th3 ? 3 : 4];
          }
          C[fy * fw + fx] = col;
        }
      }
    }
    // embers ride the same air: one pixel each, flickering out in their last quarter
    const sim = look.sim;
    if (look.embers !== false && sim) {
      for (let k = 0; k < sim.n; k++) {
        if (sim.kind[k] !== 1) continue;
        const u = sim.age[k] / sim.life[k]; if (u >= 1) continue;
        if (u > 0.72 && Math.sin(k * 3.1 + sim.age[k] * 38) < 0) continue;
        const x = (sim.x[k] - B.x0) | 0, y = (sim.y[k] - B.y0) | 0;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        // look.emberOutside (default false): an ember is drawn only once it has left the flame body (its pixel is not on a cut flame pixel)
        if (look.emberOutside && F[y * W + x] > th4) continue;
        const fx = x + offX, fy = y + offY; if (fx < 0 || fy < 0 || fx >= fw || fy >= fh) continue;
        const ec = Hb[u < 0.3 ? 0 : u < 0.55 ? 1 : u < 0.8 ? 2 : 3];
        C[fy * fw + fx] = ec; grow(rc, fx, fy, fx, fy);
        // look.emberGlow (default 0 = none): a small point of light per ember, fading with its life (pixelfx ember()
        // gives each spark a glow of radius 3-8); behind coloured glass this light is what makes a spark read
        if (look.emberGlow > 0 && Lb) {
          const kk = look.emberGlow * (1 - u), er = look.emberGlowR ?? 3.5, eri = Math.ceil(er), gc = look.glowColor;
          const gr = gc & 255, gg = (gc >>> 8) & 255, gb = (gc >>> 16) & 255;
          const ex0 = Math.max(0, fx - eri), ex1 = Math.min(fw - 1, fx + eri), ey0 = Math.max(0, fy - eri), ey1 = Math.min(fh - 1, fy + eri);
          for (let gy = ey0; gy <= ey1; gy++) for (let gx = ex0; gx <= ex1; gx++) {
            const d2 = ((gx - fx) ** 2 + (gy - fy) ** 2) / (er * er); if (d2 >= 1) continue;
            const k = kk * (1 - d2) * (1 - d2), j = gy * fw + gx, d = Lb[j];
            Lb[j] = ((255 << 24) | (Math.min(255, ((d >>> 16) & 255) + gb * k) << 16) | (Math.min(255, ((d >>> 8) & 255) + gg * k) << 8) | Math.min(255, (d & 255) + gr * k)) >>> 0;
          }
          grow(rl, ex0, ey0, ex1, ey1);
        }
        // look.emberBig (0..1, default 0 = all one pixel): that share of the embers is a small "+" spark while young
        if (look.emberBig > 0 && u < 0.6 && ((sim.life[k] * 13.37) % 1) < look.emberBig) {   // life: a stable per-ember random
          // the arms go on empty pixels only: no speckle inside the flame
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const gx = fx + dx, gy = fy + dy;
            if (gx >= 0 && gy >= 0 && gx < fw && gy < fh && !C[gy * fw + gx]) { C[gy * fw + gx] = Hb[u < 0.3 ? 2 : 3]; grow(rc, gx, gy, gx, gy); }
          }
        }
      }
    }
    // halo: additive light from the blurred field, held to 35 % on flame pixels (bloom kept off the body)
    const gk = P.glow * 2.2 * (look.glowK ?? 1);
    if (look.light !== false && gk > 0 && this.bx1 >= this.bx0) {
      const gc = look.glowColor, gr = gc & 255, gg = (gc >>> 8) & 255, gb = (gc >>> 16) & 255;
      const px0 = Math.max(0, this.gx0 * 4 - 2), px1 = Math.min(W - 1, this.gx1 * 4 + 5), py0 = Math.max(0, this.gy0 * 4 - 2), py1 = Math.min(H - 1, this.gy1 * 4 + 5);
      clipGrow(rl, px0 + offX, py0 + offY, px1 + offX, py1 + offY);
      for (let y = py0; y <= py1; y++) {
        const fy = y + offY; if (fy < 0 || fy >= fh) continue;
        for (let x = px0; x <= px1; x++) {
          const fx = x + offX; if (fx < 0 || fx >= fw) continue;
          const k = this.gAt(x, y) * gk * (F[y * W + x] > th4 ? 0.35 : 1); if (k * 255 < 0.5) continue;
          const j = fy * fw + fx, d = Lb[j];
          const r = Math.min(255, (d & 255) + gr * k) | 0, g = Math.min(255, ((d >>> 8) & 255) + gg * k) | 0, b = Math.min(255, ((d >>> 16) & 255) + gb * k) | 0;
          Lb[j] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
    }
    return this;
  }
  dispose() { this.F = this.FS = this.G = this.G2 = null; }
}
