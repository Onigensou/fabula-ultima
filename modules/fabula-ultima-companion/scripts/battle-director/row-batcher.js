// Frame-sized batched painter for the GM Desk roster (perf A2). Rows queue by id; each slice paints rows
// until `budgetMs` is spent, then the rest continue on the next frame. A per-row generation counter makes a
// later enqueue of the same row win: an older queued entry for it is skipped, never painted over a newer one.
// `paint(id)` reads the CURRENT data, so the order of painting never shows stale state.
export function createRowBatcher({ paint, wrap = (fn) => fn(), raf, now = () => performance.now(), budgetMs = 6 }) {
  const gen = new Map();      // id -> latest generation
  let queue = [];             // [{ id, g }]
  let scheduled = false;
  const schedule = raf ?? ((fn) => {
    let done = false;
    const run = () => { if (!done) { done = true; fn(); } };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    setTimeout(run, 250);   // a hidden tab never fires rAF
  });

  function slice() {
    const t0 = now();
    let n = 0;
    wrap(() => {
      while (queue.length) {
        const { id, g } = queue.shift();
        if (gen.get(id) !== g) continue;      // superseded by a later enqueue
        gen.delete(id);
        paint(id);
        n++;
        if (now() - t0 >= budgetMs) break;
      }
    });
    return n;
  }
  function tick() {
    scheduled = false;
    slice();
    if (queue.length) arm();
  }
  function arm() { if (!scheduled) { scheduled = true; schedule(tick); } }

  return {
    /** Queue rows. `front` puts them before already queued rows. `sync` paints the first slice now. */
    enqueue(ids, { front = false, sync = false } = {}) {
      const fresh = [];
      for (const id of ids) { const g = (gen.get(id) ?? 0) + 1; gen.set(id, g); fresh.push({ id, g }); }
      queue = front ? [...fresh, ...queue] : [...queue, ...fresh];
      if (sync) slice();
      if (queue.length) arm();
    },
    get pending() { return queue.filter((e) => gen.get(e.id) === e.g).length; },
    clear() { queue = []; gen.clear(); },
  };
}
