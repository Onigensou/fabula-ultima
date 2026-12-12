// Particle flame: sources. A source says WHERE flame matter is born (and, for the orb, adds its own hot body to the
// field). The air does the rest (flame-sim.js). Positions are relative to the source origin; the sim adds the source
// offset (setSourceOffset). Pure: no DOM.
//
//   orbSource      a burning ball: emits from its body and rim, weighted to the upper arc by default; its inside is
//                  the hottest matter in the field, so the white orb and its flame are one body. With `path` it moves
//                  along x (the lab's case 3: the dash, the brake, the stop); a general moving ball is later work.
//   silhouetteSource  the edge of a body mask (a fragment's token art): rim pixels, outward normals, weighted by height
//                  and facing (up-facing strong, sides weaker, undersides faint, the lowest 30 % none).
//   arcSource      a small burning lump's upper arc (the lab's case 1/2), fuel strongest in the middle.

const TAU = Math.PI * 2;

/**
 * o: { r (radius px), x, y (centre, default 0), weight "up" | "uniform", hot (heat of the orb's own disc, the lab's 9),
 *      smear (heat of the travel smear, the lab's 2.5), path { xAt(t), vAt(t) } (optional: a horizontal path; enables the wake and the per-px dash emission), salt }
 * weight "up" keeps a rim point with probability 0.22 + 0.78 up^1.6 (up = -sin(angle), the current soul fire's
 * tongue envelope); "uniform" is the lab's orb exactly.
 */
export function orbSource(o = {}) {
  const r = o.r ?? 6, cx = o.x ?? 0, cy = o.y ?? 0, up = (o.weight ?? "up") === "up", hot = o.hot ?? 9, smear = o.smear ?? 2.5, path = o.path ?? null;
  const xAt = path ? path.xAt : () => cx, vAt = path ? path.vAt : () => 0;
  const src = {
    kind: "orb", r, salt: o.salt ?? 0,
    surface: () => TAU * r,
    speed: (t) => vAt(t),
    sample(tau, rng, s) {
      // from the orb's body, not only its rim (a rim-only source leaves the tail's centre line hollow behind a dash)
      const th = rng() * TAU, c = Math.cos(th), sn = Math.sin(th);
      if (up) { const u = sn < 0 ? -sn : 0; if (rng() > 0.22 + 0.78 * Math.pow(u, 1.6)) return false; }
      const rr = (r + 0.3) * (0.35 + 0.65 * Math.sqrt(rng()));
      s.x = xAt(tau) + rr * c; s.y = cy + rr * sn; s.nx = c; s.ny = sn; s.vx = vAt(tau); s.vy = 0;
      return true;
    },
    bounds(t0, t1) {
      const a = xAt(t0), b = xAt(t1);
      return { x0: Math.min(a, b) - r - 1, x1: Math.max(a, b) + r + 1, y0: cy - r - 1, y1: cy + r + 1 };
    },
    // the orb itself is the hottest matter: part of the same field, so it merges with its flame (+ a smear over this
    // frame's travel when it moves right fast, the lab's case 3)
    heat(t, put, offX, offY, backOff) {
      if (hot <= 0) return;
      const ox = offX + xAt(t), oy = offY + cy, rr = r + 1, back = (path ? xAt(t) - xAt(t - 1 / 60) : 0) + (backOff ? backOff.x : 0);
      for (let yy = Math.floor(oy - rr); yy <= oy + rr; yy++) for (let xx = Math.floor(ox - back - rr); xx <= ox + rr; xx++) {
        const ax = xx + 0.5 - ox, ay = yy + 0.5 - oy, d = Math.hypot(ax, ay) / rr;
        if (d < 1) put(xx, yy, hot * (1 - d * d));
        else if (back > 0.5 && ax < 0 && ax > -back && Math.abs(ay) < rr * 0.8) put(xx, yy, smear * (1 + ax / back) * (1 - (ay / (rr * 0.8)) ** 2));
      }
    },
  };
  if (path) src.wakeAt = (t, h) => { h.x = xAt(t); h.y = cy; h.vx = vAt(t); h.vy = 0; h.rw = r * 1.8; };
  return src;
}

/**
 * o: { rx, ry (half axes px), x, y (centre), surface (px of arc; default the half-ellipse perimeter), salt }
 */
export function arcSource(o = {}) {
  const rx = o.rx ?? 6, ry = o.ry ?? 2.2, cx = o.x ?? 0, cy = o.y ?? 0;
  const surf = o.surface ?? Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
  return {
    kind: "arc", salt: o.salt ?? 0,
    surface: () => surf,
    speed: () => 0,
    sample(tau, rng, s) {
      // fuel strongest in the middle: x is triangular across the arc
      const c = Math.max(-0.98, Math.min(0.98, rng() + rng() - 1)), sn = -Math.sqrt(1 - c * c);
      s.x = cx + rx * c; s.y = cy + ry * sn;
      let nx = c / rx, ny = sn / ry; const l = Math.hypot(nx, ny); s.nx = nx / l; s.ny = ny / l; s.vx = 0; s.vy = 0;
      return true;
    },
    bounds: () => ({ x0: cx - rx - 1, x1: cx + rx + 1, y0: cy - ry - 1, y1: cy + ry + 1 }),
  };
}

/**
 * sil: { x, y (its top-left, relative to the source origin: a fragment's feet are the origin, so x = -w/2, y = -h),
 *        w, h, and in(X, Y) (local px) or mask (Uint8Array w x h, non-zero = body); bodyTop, bodyH optional }.
 *        soul-fx-lib's makeSil/placeSil objects fit as they are.
 * o: { cut (0.7: rows below this share of the body height emit nothing), side (0.55), under (0.12), shell (heat added
 *      on the rim pixels x their weight, default 0 = none), salt }
 */
export function silhouetteSource(sil, o = {}) {
  const w = sil.w, h = sil.h;
  const inside = sil.in ? (X, Y) => !!sil.in(X, Y) : (X, Y) => X >= 0 && Y >= 0 && X < w && Y < h && sil.mask[Y * w + X] !== 0;
  let top = sil.bodyTop, bh = sil.bodyH;
  if (top == null || bh == null) {
    let t = h, b = -1;
    for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) if (inside(X, Y)) { if (Y < t) t = Y; if (Y > b) b = Y; }
    if (b < 0) { t = 0; b = h - 1; }
    top = t; bh = b - t + 1;
  }
  const cut = o.cut ?? 0.7, sideK = o.side ?? 0.55, underK = o.under ?? 0.12, shell = o.shell ?? 0;
  const RX = [], RY = [], NX = [], NY = [], WT = [];
  for (let Y = -1; Y <= h; Y++) for (let X = -1; X <= w; X++) {
    if (inside(X, Y)) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = (dx || dy) && inside(X + dx, Y + dy);
    if (!near) continue;   // chessboard distance 1 outside the body: the rim
    const v = (Y - top) / bh; if (v > cut) continue;
    // outward normal: away from the body pixels in a 5 x 5 window
    let sx = 0, sy = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if ((dx || dy) && inside(X + dx, Y + dy)) { sx -= dx; sy -= dy; }
    const l = Math.hypot(sx, sy), nx = l > 1e-6 ? sx / l : 0, ny = l > 1e-6 ? sy / l : -1;
    let below = false, side = false;
    for (let k = 1; k <= 4 && !below; k++) below = inside(X, Y + k);
    for (let k = 1; k <= 3 && !side; k++) side = inside(X - k, Y) || inside(X + k, Y);
    const face = below ? 1 : side ? sideK : underK, hk = 0.25 + 0.75 * Math.pow(Math.max(0, 1 - Math.max(0, v)), 1.5);
    RX.push(X); RY.push(Y); NX.push(nx); NY.push(ny); WT.push(face * hk);
  }
  const N = RX.length, rx = Int16Array.from(RX), ry = Int16Array.from(RY), nxA = Float32Array.from(NX), nyA = Float32Array.from(NY), wt = Float32Array.from(WT);
  const ox = sil.x ?? 0, oy = sil.y ?? 0;
  return {
    kind: "silhouette", salt: o.salt ?? 0, rim: N,
    surface: () => N,
    speed: () => 0,
    sample(tau, rng, s) {
      if (!N) return false;
      const i = Math.min(N - 1, Math.floor(rng() * N));
      if (rng() > wt[i]) return false;
      s.x = ox + rx[i] + rng(); s.y = oy + ry[i] + rng(); s.nx = nxA[i]; s.ny = nyA[i]; s.vx = 0; s.vy = 0;
      return true;
    },
    bounds: () => ({ x0: ox - 2, y0: oy - 2, x1: ox + w + 2, y1: oy + h + 2 }),
    heat: shell > 0 ? (t, put, offX, offY) => {
      const bx = Math.round(offX), by = Math.round(offY);
      for (let i = 0; i < N; i++) put(ox + rx[i] + bx, oy + ry[i] + by, shell * wt[i]);
    } : undefined,
  };
}
