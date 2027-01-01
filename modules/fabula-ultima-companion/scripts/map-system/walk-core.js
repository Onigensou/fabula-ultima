/**
 * walk-core.js
 * Fabula Ultima Companion - how a walking character moves past walls (no Foundry calls)
 *
 * One small step at a time: given where the character stands, the way it
 * wants to go and the walls near it, where does it end up? Used every frame
 * by local-walk.js and tested in node (walk-core.test.mjs).
 *
 * The walker is a small circle. It may not come nearer to a wall than its
 * radius, so at a wall the step that is left over runs along the wall and the
 * character slides. Pressed nearly head-on (more than slideMaxDeg off the
 * wanted way) it stands still instead: creeping sideways along a wall drawn a
 * few degrees off straight reads as "the game moved me".
 *
 * A character that already stands closer than the radius (an old save, a
 * placement by hand) is never pushed away: for that wall, the distance it has
 * now is the limit.
 *
 * Wall: { ax, ay, bx, by, r?, side? }. r: its own radius (a solid character's
 * footprint needs less). side: a one-way wall, 1 or 2 as in Foundry
 * (CONST.WALL_DIRECTIONS): it stops only a walker on the other side.
 *
 * Globals:
 *   globalThis.__ONI_WALK_CORE__
 */
(() => {
  const EPS = 1e-6;
  const DEFAULTS = { radius: 4, slideMaxDeg: 70 };

  function closest(px, py, w) {
    const dx = w.bx - w.ax, dy = w.by - w.ay, len2 = (dx * dx) + (dy * dy);
    const t = len2 ? Math.min(1, Math.max(0, (((px - w.ax) * dx) + ((py - w.ay) * dy)) / len2)) : 0;
    const x = w.ax + (t * dx), y = w.ay + (t * dy);
    return { x, y, d: Math.hypot(px - x, py - y) };
  }

  const turn = (ax, ay, bx, by, px, py) => ((bx - ax) * (py - ay)) - ((by - ay) * (px - ax));

  function crosses(px, py, qx, qy, w) {
    const d3 = turn(w.ax, w.ay, w.bx, w.by, px, py);
    if (Math.abs(d3) < EPS) return false;   // standing on the wall's own line: may step off it
    const d4 = turn(w.ax, w.ay, w.bx, w.by, qx, qy);
    if (d3 * d4 > 0) return false;
    const d1 = turn(px, py, qx, qy, w.ax, w.ay), d2 = turn(px, py, qx, qy, w.bx, w.by);
    return d1 * d2 <= 0 && !(d1 === 0 && d2 === 0);
  }

  // Foundry's Edge#orientPoint: 1 left, 2 right, 0 on the line.
  function sideOf(px, py, w) {
    const o = ((w.ay - py) * (w.bx - px)) - ((w.ax - px) * (w.by - py));
    return Math.abs(o) < EPS ? 0 : o < 0 ? 1 : 2;
  }

  /** The walls that can matter within `reach` of p, each with its limit there. */
  function near(p, reach, walls, radius) {
    const out = [];
    for (const w of walls) {
      const r = w.r ?? radius, far = reach + r;
      if (Math.min(w.ax, w.bx) > p.x + far || Math.max(w.ax, w.bx) < p.x - far
        || Math.min(w.ay, w.by) > p.y + far || Math.max(w.ay, w.by) < p.y - far) continue;
      if (w.side && sideOf(p.x, p.y, w) === w.side) continue;
      const c = closest(p.x, p.y, w);
      if (c.d > far) continue;
      out.push({ w, limit: Math.min(r, c.d) });
    }
    return out;
  }

  function fits(p, q, list) {
    for (const { w, limit } of list) {
      if (closest(q.x, q.y, w).d < limit - 1e-3) return false;
      if (crosses(p.x, p.y, q.x, q.y, w)) return false;
    }
    return true;
  }

  const clampTo = (q, b) => (b ? { x: Math.min(Math.max(q.x, b.x0), b.x1), y: Math.min(Math.max(q.y, b.y0), b.y1) } : q);

  /**
   * One step of `dist` px from p along the unit vector u.
   * bounds: { x0, y0, x1, y1 }, where the walker's point may be at all.
   * Returns { x, y, moved, touched }: touched = a wall had a say.
   */
  function step(p, u, dist, walls, { radius = DEFAULTS.radius, slideMaxDeg = DEFAULTS.slideMaxDeg, bounds = null } = {}) {
    const start = p;
    let touched = false;
    // Already past the edge (placed there by hand): it may walk back, and is never pulled.
    if (bounds) bounds = { x0: Math.min(bounds.x0, p.x), y0: Math.min(bounds.y0, p.y), x1: Math.max(bounds.x1, p.x), y1: Math.max(bounds.y1, p.y) };
    if (!(dist > 0)) return { x: p.x, y: p.y, moved: 0, touched };
    const list = near(p, dist + 1, walls, radius);
    // Short enough that a wall can never be jumped, even by a walker with no room left.
    const parts = list.length ? Math.ceil(dist / Math.max(0.5, radius / 2)) : 1;
    const s = dist / parts, minCos = Math.cos(slideMaxDeg * Math.PI / 180);

    for (let i = 0; i < parts; i++) {
      let q = clampTo({ x: p.x + (u.x * s), y: p.y + (u.y * s) }, bounds);
      let hit = false;
      for (let round = 0; round < 6; round++) {
        let worst = null, deep = 1e-4;
        for (const e of list) {
          const c = closest(q.x, q.y, e.w), over = crosses(p.x, p.y, q.x, q.y, e.w);
          const depth = over ? e.limit + c.d : e.limit - c.d;
          if (depth > deep || (over && !worst)) { deep = Math.max(depth, deep); worst = { e, c, over }; }
        }
        if (!worst) break;
        hit = true;
        const { e, c, over } = worst;
        // Away from the wall: from the wall to q, or to where we came from when q is already past it.
        let nx = q.x - c.x, ny = q.y - c.y;
        if (over || Math.hypot(nx, ny) < EPS) { const o = closest(p.x, p.y, e.w); nx = p.x - o.x; ny = p.y - o.y; }
        const n = Math.hypot(nx, ny);
        if (n < EPS) { q = p; break; }
        q = clampTo({ x: c.x + (nx / n * (e.limit + 1e-3)), y: c.y + (ny / n * (e.limit + 1e-3)) }, bounds);
      }
      if (hit) {
        touched = true;
        const mx = q.x - p.x, my = q.y - p.y, m = Math.hypot(mx, my);
        if (m < 1e-4 || ((mx * u.x) + (my * u.y)) / m < minCos || !fits(p, q, list)) break;
      }
      p = q;
    }
    return { x: p.x, y: p.y, moved: Math.hypot(p.x - start.x, p.y - start.y), touched };
  }

  /**
   * Caught on a corner by a few pixels: the sideways way (unit vector) round
   * it, or null. Only for a real corner: from beside it the way ahead is open.
   * offsets: how far aside to look, in px, smallest first. ahead: how much
   * open way there must be, in px.
   */
  function roundCorner(p, u, walls, { offsets, ahead, ...options }) {
    for (const off of offsets) {
      for (const sign of [1, -1]) {
        const v = { x: -u.y * sign, y: u.x * sign };
        const beside = step(p, v, off, walls, options);
        if (beside.moved < off * 0.9) continue;
        const on = step(beside, u, ahead, walls, options);
        if ((((on.x - beside.x) * u.x) + ((on.y - beside.y) * u.y)) >= ahead * 0.9) return v;
      }
    }
    return null;
  }

  /** The whole-pixel point next to q (documents store whole pixels) that no wall minds. */
  function settle(q, walls, { radius = DEFAULTS.radius, offset = { x: 0, y: 0 } } = {}) {
    // offset: from the walker's point to the corner that gets stored.
    const list = near(q, 2, walls, radius), cx = q.x + offset.x, cy = q.y + offset.y;
    const spots = [];
    for (const x of [Math.floor(cx), Math.ceil(cx)]) for (const y of [Math.floor(cy), Math.ceil(cy)]) spots.push({ x: x - offset.x, y: y - offset.y });
    spots.sort((a, b) => Math.hypot(a.x - q.x, a.y - q.y) - Math.hypot(b.x - q.x, b.y - q.y));
    // Half a pixel nearer than the limit is fine; the far side of a wall never is.
    return spots.find((s) => list.every(({ w, limit }) => !crosses(q.x, q.y, s.x, s.y, w) && closest(s.x, s.y, w).d >= Math.min(limit, 1.5) - 1e-3))
      ?? spots.find((s) => list.every(({ w }) => !crosses(q.x, q.y, s.x, s.y, w))) ?? spots[0];
  }

  globalThis.__ONI_WALK_CORE__ = { installed: true, DEFAULTS, step, roundCorner, settle, closest, crosses, sideOf };
})();
