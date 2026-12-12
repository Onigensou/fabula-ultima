// Particle flame, 3D: the field for moving balls seen through a general camera. Ported from the flame particle lab's
// renderer (tools/handoffs/flame-particle-lab/flame-render.js splat3d :93-159, the 3D embers :193-203), writing into the
// same FlameField buffers as the 2D flame (finish / paint are inherited: the compression, the smoothed band copy, the halo).
//
// Every live flame particle (and each ball's hot disc) is projected through the camera and splatted NEAR -> FAR into one
// field. A pixel's front surface is the depth at which its summed field first reaches the opacity level (knob `occlude`);
// matter more than `depthGap` behind that surface is hidden (soft: x exp(-excess / (gap / 2))). Pure: no DOM, Worker-safe.
//
// Dash knobs (all OFF by default, so with the lab camera and the lab knobs this is the lab's field):
//   nearFade [a, b]  a particle whose camera depth is below (a + b) x its owner's depth thins out (smoothstep), gone at a x
//   endOn k          a ball's particles' heat x (1 - k smooth(0.6, 0.95, |cos|)), cos = the angle between the ball's travel and
//                    the line of sight (end-on: the line-of-sight pile-up divided back out). The ball's disc is never scaled.
//   splatMaxPx r     no particle splat has a radius above r buffer px
// Age-shape knobs (OFF by default; WP3b of oath-dash-flame): the splat as a function of the particle's age, so the band cut
// tapers a fast tail (hot and wide behind its head, thin and broken toward its end):
//   youngK, youngT   radius x (1 + youngK exp(-age / youngT)): fresh gas fills the ball's cross-section behind it
//   youngHeat        heat x (1 + youngHeat exp(-age / youngT))
//   sizeAge k        radius x max(0, 1 - k u)          (u = age / life)
//   heatAge e        heat x (1 - u)^e
// splat3d(src, cam, P, balls, { owner }) splats only the particles (and embers) of that owner (default -1 = all): a caller
// can keep one field per ball and composite them far -> near (each with its own outline).
import { FlameField } from "./flame-field.js";
import { FlameSim3D } from "./flame-sim3d.js";

const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };

export class FlameField3D extends FlameField {
  /** box { x0: 0, y0: 0, w: W, h: H }: the screen buffer. */
  constructor(box) {
    super(box);
    this.DF = new Float32Array(this.W * this.H).fill(Infinity);   // per pixel: depth of the visible front surface
    this.keys = new Float64Array(4096); this.idx = new Uint32Array(4096);
    this.emN = 0; this._emCap = 0; this.cam = null; this.splatCapped = 0;
    this._growEmbers(256);
  }
  _growEmbers(c) {
    this._emCap = c; this.emX = new Int32Array(c); this.emY = new Int32Array(c); this.emZ = new Float32Array(c);
    this.emU = new Float32Array(c); this.emBig = new Float32Array(c);
  }
  clear() {
    const { DF, W } = this;
    if (this.bx1 >= this.bx0) for (let y = this.by0; y <= this.by1; y++) DF.fill(Infinity, y * W + this.bx0, y * W + this.bx1 + 1);
    return super.clear();
  }

  /**
   * src: a FlameSim3D, an unpacked snapshot ({ n, x, y, z, vx, vy, vz, age, life, size, mass, kind, owner }) or a snapshot buffer.
   * cam: { pos[3], R[3], U[3], F[3], f, cx, cy, near } (sim units, buffer px; near default 8).
   * P: the sim's scaled params (gain, splat, stretch, depthGap, occlude, nearFade, endOn, splatMaxPx).
   * balls: [{ x, y, z, px, py, pz (1/60 s earlier), r, endK? }] by owner index: the hot discs + travel smear, and the owner of
   *        each particle (for nearFade / endOn). r <= 0: no disc. endK overrides the computed end-on factor.
   */
  splat3d(src, cam, P, balls = [], opt = null) {
    if (src instanceof ArrayBuffer) src = FlameSim3D.unpack(src);
    const only = opt && opt.owner >= 0 ? opt.owner : -1;
    const youngK = P.youngK || 0, youngH = P.youngHeat || 0, youngT = P.youngT || 0.05, sizeAge = P.sizeAge || 0, heatAge = P.heatAge || 0;
    const ageShape = youngK > 0 || youngH > 0 || sizeAge > 0 || heatAge > 0;
    // opt.shapeW (Float32Array, owner-major, shapeNA entries of shapeDT s each): a 0..1 weight on the age-shape knobs by the
    // particle's owner and age (e.g. the owner's speed when the particle was born). Absent: weight 1.
    const shW = opt && opt.shapeW ? opt.shapeW : null, shNA = shW ? opt.shapeNA : 0, shDT = shW ? opt.shapeDT : 1;
    this.clear(); this.cam = cam; this.emN = 0; this.splatCapped = 0;
    const F = this.F, DF = this.DF, W = this.W, H = this.H, n = src.n, nb = balls.length;
    const SX = src.x, SY = src.y, SZ = src.z, SVX = src.vx, SVY = src.vy, SVZ = src.vz, AGE = src.age, LIFE = src.life, MASS = src.mass, SIZE = src.size, KIND = src.kind, OWN = src.owner;
    const gap = P.depthGap ?? 14, lam = Math.max(0.5, gap * 0.5), Vop = -Math.log(1 - Math.min(0.999, Math.max(0.01, P.occlude ?? 0.44))) / P.gain;
    const near = cam.near ?? 8, f = cam.f, cx = cam.cx, cy = cam.cy;
    const [ox0, oy0, oz0] = cam.pos, [Rx, Ry, Rz] = cam.R, [Ux, Uy, Uz] = cam.U, [Fx, Fy, Fz] = cam.F;
    const maxPx = P.splatMaxPx ?? Infinity, nf = P.nearFade, nfA = nf ? nf[0] : 0, nfB = nf ? nf[1] : 1, endOn = P.endOn || 0;
    // per owner: camera depth (nearFade), heat factor (endOn)
    const ownZ = new Float64Array(nb), ownK = new Float64Array(nb);
    for (let j = 0; j < nb; j++) {
      const b = balls[j], dx = b.x - ox0, dy = b.y - oy0, dz = b.z - oz0;
      ownZ[j] = dx * Fx + dy * Fy + dz * Fz; ownK[j] = 1;
      if (b.endK !== undefined) ownK[j] = b.endK;
      else if (endOn > 0) {
        const vx = b.x - b.px, vy = b.y - b.py, vz = b.z - b.pz, vm = Math.hypot(vx, vy, vz), dm = Math.hypot(dx, dy, dz);
        if (vm > 1e-9 && dm > 1e-9) ownK[j] = 1 - endOn * smooth(0.6, 0.95, Math.abs((vx * dx + vy * dy + vz * dz) / (vm * dm)));
      }
    }
    if (this.keys.length < n + nb + 1) { this.keys = new Float64Array(2 * (n + nb) + 2); this.idx = new Uint32Array(2 * (n + nb) + 2); }
    const keys = this.keys, idx = this.idx;
    let m = 0;
    for (let k = 0; k < n; k++) {
      if (only >= 0 && OWN && OWN[k] !== only) continue;
      const dx = SX[k] - ox0, dy = SY[k] - oy0, dz = SZ[k] - oz0, zc = dx * Fx + dy * Fy + dz * Fz; if (zc < near) continue;
      if (KIND[k] === 1) {   // an ember: one projected pixel, hidden behind a nearer visible flame surface (decided at paint)
        const u = AGE[k] / LIFE[k]; if (u >= 1) continue;
        if (u > 0.72 && Math.sin(k * 3.1 + AGE[k] * 38) < 0) continue;
        const s = f / zc, ex = Math.floor(cx + (dx * Rx + dy * Ry + dz * Rz) * s), ey = Math.floor(cy - (dx * Ux + dy * Uy + dz * Uz) * s);
        if (ex < 0 || ey < 0 || ex >= W || ey >= H) continue;
        if (this.emN === this._emCap) { const o = [this.emX, this.emY, this.emZ, this.emU, this.emBig], c0 = this._emCap; this._growEmbers(c0 * 2); [this.emX, this.emY, this.emZ, this.emU, this.emBig].forEach((a, i) => a.set(o[i])); }
        const e = this.emN++; this.emX[e] = ex; this.emY[e] = ey; this.emZ[e] = zc; this.emU[e] = u; this.emBig[e] = (LIFE[k] * 13.37) % 1;
        continue;
      }
      keys[k] = zc; idx[m++] = k;
    }
    // the balls: the hottest matter, part of the same field, keyed at the near half of its body
    const bcz = new Float64Array(nb);
    for (let j = 0; j < nb; j++) {
      const b = balls[j]; if (!(b.r > 0)) continue;
      const zc = (b.x - ox0) * Fx + (b.y - oy0) * Fy + (b.z - oz0) * Fz; bcz[j] = zc; if (zc <= 0) continue;
      keys[n + j] = zc - b.r * 0.5; idx[m++] = n + j;
    }
    const order = idx.subarray(0, m).sort((a, b) => keys[a] - keys[b]);
    let bx0 = this.bx0, by0 = this.by0, bx1 = this.bx1, by1 = this.by1;
    for (let q = 0; q < m; q++) {
      const k = order[q], zd = keys[k];
      if (k >= n) {   // a ball
        const b = balls[k - n], zc = bcz[k - n], s = f / zc;
        const dx = b.x - ox0, dy = b.y - oy0, ddz = b.z - oz0;
        const ox = cx + (dx * Rx + dy * Ry + ddz * Rz) * s, oy = cy - (dx * Ux + dy * Uy + ddz * Uz) * s, rr = (b.r + 1) * s;
        const pdx = b.px - ox0, pdy = b.py - oy0, pdz = b.pz - oz0, zp = pdx * Fx + pdy * Fy + pdz * Fz, sp = f / zp;
        const px0 = cx + (pdx * Rx + pdy * Ry + pdz * Rz) * sp, py0 = cy - (pdx * Ux + pdy * Uy + pdz * Uz) * sp;   // + a smear over this frame's travel
        const sx = px0 - ox, sy = py0 - oy, bl = Math.hypot(sx, sy), ux = bl > 1e-3 ? sx / bl : 0, uy = bl > 1e-3 ? sy / bl : 0;
        const x0 = Math.max(0, Math.floor(Math.min(ox, px0) - rr)), x1 = Math.min(W - 1, Math.ceil(Math.max(ox, px0) + rr));
        const y0 = Math.max(0, Math.floor(Math.min(oy, py0) - rr)), y1 = Math.min(H - 1, Math.ceil(Math.max(oy, py0) + rr));
        if (x1 < x0 || y1 < y0) continue;
        if (x0 < bx0) bx0 = x0; if (x1 > bx1) bx1 = x1; if (y0 < by0) by0 = y0; if (y1 > by1) by1 = y1;
        for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
          const ax = xx + 0.5 - ox, ay = yy + 0.5 - oy, d = Math.hypot(ax, ay) / rr;
          let cv;
          if (d < 1) cv = 9 * (1 - d * d);
          else {
            if (bl <= 0.5) continue;
            const along = ax * ux + ay * uy, perp = Math.abs(ax * uy - ay * ux), pw = rr * 0.8;
            if (along > 0 && along < bl && perp < pw) cv = 2.5 * (1 - along / bl) * (1 - (perp / pw) ** 2); else continue;
          }
          const i = yy * W + xx, df = DF[i];
          if (zd > df + gap) { cv *= Math.exp(-(zd - df - gap) / lam); if (cv < 1e-3) continue; }
          const nv = F[i] + cv; F[i] = nv; if (df === Infinity && nv >= Vop) DF[i] = zd;
        }
        continue;
      }
      const age = AGE[k], u = age / LIFE[k]; if (u >= 1) continue;
      let heat = Math.pow(1 - Math.pow(u, 1.6), 1.6) * MASS[k];
      const own = OWN ? OWN[k] : 0;
      if (own < nb) {
        if (nf) { const nr = (zd / ownZ[own] - nfA) / nfB, w = nr <= 0 ? 0 : nr >= 1 ? 1 : nr * nr * (3 - 2 * nr); if (w <= 0.02) continue; heat *= w; }
        heat *= ownK[own];
      }
      const swell = 0.6 + 0.4 * Math.min(1, age / 0.05);
      const dx = SX[k] - ox0, dy = SY[k] - oy0, dz = SZ[k] - oz0, X = dx * Rx + dy * Ry + dz * Rz, Y = dx * Ux + dy * Uy + dz * Uz, s = f / zd;
      let r = P.splat * SIZE[k] * swell * (1 + 0.35 * u) * s;
      if (ageShape) {
        let sw = 1;
        if (shW) { const ai = Math.floor(age / shDT); sw = own < nb ? shW[own * shNA + (ai < shNA ? ai : shNA - 1)] : 0; }
        if (sw > 0) {
          const yk = Math.exp(-age / youngT);
          if (youngK > 0) r *= 1 + youngK * sw * yk;
          if (sizeAge > 0) r *= Math.max(0, 1 - sizeAge * sw * u);
          if (youngH > 0) heat *= 1 + youngH * sw * yk;
          if (heatAge > 0) heat *= Math.pow(1 - u, heatAge * sw);
        }
      }
      if (r < 0.45) continue;
      if (r > maxPx) { r = maxPx; this.splatCapped++; }
      const x = cx + X * s, y = cy - Y * s;
      // the PROJECTED velocity (d screen / dt): motion toward the camera foreshortens, motion across stays long
      const wx = SVX[k], wy = SVY[k], wz = SVZ[k], VX = wx * Rx + wy * Ry + wz * Rz, VY = wx * Ux + wy * Uy + wz * Uz, VZ = wx * Fx + wy * Fy + wz * Fz;
      const vx = s * (VX - X * VZ / zd), vy = -s * (VY - Y * VZ / zd), spd = Math.hypot(vx, vy);
      let L = spd * P.stretch; if (L > 14 * s) L = 14 * s;
      const ux = spd > 1e-3 ? vx / spd : 0, uy = spd > 1e-3 ? vy / spd : -1;
      const bx = x - ux * L * 0.6, by = y - uy * L * 0.6, fx = x + ux * (L * 0.4 + r * 0.9), fy = y + uy * (L * 0.4 + r * 0.9);
      const sx = fx - bx, sy = fy - by, L2 = sx * sx + sy * sy;
      const x0 = Math.max(0, Math.floor(Math.min(bx, fx) - r)), x1 = Math.min(W - 1, Math.ceil(Math.max(bx, fx) + r));
      const y0 = Math.max(0, Math.floor(Math.min(by, fy) - r)), y1 = Math.min(H - 1, Math.ceil(Math.max(by, fy) + r));
      if (x1 < x0 || y1 < y0) continue;
      if (x0 < bx0) bx0 = x0; if (x1 > bx1) bx1 = x1; if (y0 < by0) by0 = y0; if (y1 > by1) by1 = y1;
      for (let yy = y0; yy <= y1; yy++) {
        const dyy = yy + 0.5 - by, row = yy * W;
        for (let xx = x0; xx <= x1; xx++) {
          const dxx = xx + 0.5 - bx;
          let tt = L2 > 1e-6 ? (dxx * sx + dyy * sy) / L2 : 0; tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          const ex = dxx - sx * tt, ey = dyy - sy * tt, d2 = ex * ex + ey * ey, rr = r * (1 - 0.8 * tt * tt), r2 = rr * rr;
          if (d2 >= r2) continue;
          const v = 1 - d2 / r2; let cv = heat * v * v;
          const i = row + xx, df = DF[i];
          if (zd > df + gap) { cv *= Math.exp(-(zd - df - gap) / lam); if (cv < 1e-3) continue; }
          const nv = F[i] + cv; F[i] = nv; if (df === Infinity && nv >= Vop) DF[i] = zd;
        }
      }
    }
    this.bx0 = bx0; this.by0 = by0; this.bx1 = bx1; this.by1 = by1;
    return this;
  }

  /**
   * The cut + outline + halo from the base class (no embers), then the projected, depth-tested embers.
   * look: as FlameField.paint (ramp, bands, outline, glowColor, glowK, flame, light), + embers (false = none), emberBig (0..1).
   * After the call this.rectC / this.rectL hold the rectangles written (frame px, inclusive; x0 > x1 = nothing).
   */
  paint(frame, P, look) {
    if (look.despeckle && this.finished && this.bx1 >= this.bx0) this._despeckle(P.th4);
    super.paint(frame, 0, 0, P, { ...look, embers: false, sim: null });
    if (look.embers === false || !this.emN) return this;
    const { F, W, DF } = this, C = frame.color, fw = frame.w, fh = frame.h, ramp = look.ramp, bands = look.bands ?? [0, 1, 2, 3, 4];
    const Hb = bands.map((i) => ramp[i]), th4 = P.th4, gap = P.depthGap ?? 14, offX = -(frame.ox | 0), offY = -(frame.oy | 0), rc = this.rectC;
    const grow = (x0, y0, x1, y1) => { if (x0 < rc.x0) rc.x0 = x0; if (y0 < rc.y0) rc.y0 = y0; if (x1 > rc.x1) rc.x1 = x1; if (y1 > rc.y1) rc.y1 = y1; };
    const big = look.emberBig ?? 0;
    for (let e = 0; e < this.emN; e++) {
      const x = this.emX[e], y = this.emY[e], i = y * W + x;
      if (F[i] > th4 && this.emZ[e] > DF[i] + gap) continue;
      const fx = x + offX, fy = y + offY; if (fx < 0 || fy < 0 || fx >= fw || fy >= fh) continue;
      const u = this.emU[e];
      C[fy * fw + fx] = Hb[u < 0.3 ? 0 : u < 0.55 ? 1 : u < 0.8 ? 2 : 3]; grow(fx, fy, fx, fy);
      if (big > 0 && u < 0.6 && this.emBig[e] < big) {   // a small "+" spark while young; the arms go on empty pixels only
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const gx = fx + dx, gy = fy + dy;
          if (gx >= 0 && gy >= 0 && gx < fw && gy < fh && !C[gy * fw + gx]) { C[gy * fw + gx] = Hb[u < 0.3 ? 2 : 3]; grow(gx, gy, gx, gy); }
        }
      }
    }
    return this;
  }
  /**
   * look.despeckle (default off; WP3b): drop the cut pixels that have no INTERIOR pixel (all 4 neighbours cut) in their 3 x 3.
   * Such a crumb (<= 2 px thick) would be drawn as outline only: over another field's flame (one field per ball, painted far
   * -> near) it reads as a dark speck in the hot body. Run after finish(); the halo is untouched.
   */
  _despeckle(th4) {
    const { F, W, H } = this, x0 = this.bx0, y0 = this.by0, x1 = this.bx1, y1 = this.by1;
    if (!this._dm || this._dm.length < W * H) this._dm = new Uint8Array(W * H);
    const M = this._dm, cut = (x, y) => x >= 0 && y >= 0 && x < W && y < H && F[y * W + x] > th4;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      M[i] = F[i] > th4 ? (cut(x - 1, y) && cut(x + 1, y) && cut(x, y - 1) && cut(x, y + 1) ? 2 : 1) : 0;
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (M[i] !== 1) continue;
      let keep = false;
      for (let dy = -1; dy <= 1 && !keep; dy++) { const yy = y + dy; if (yy < y0 || yy > y1) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= x0 && xx <= x1 && M[yy * W + xx] === 2) { keep = true; break; } } }
      if (!keep) M[i] = 3;
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (M[i] === 3) F[i] = 0; }
  }
  dispose() { super.dispose(); this.DF = null; this.keys = this.idx = null; this._dm = null; }
}
