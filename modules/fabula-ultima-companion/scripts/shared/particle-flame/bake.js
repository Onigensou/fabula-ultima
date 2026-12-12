// Particle flame: a SEAMLESS baked loop (P3 of tools/handoffs/particle-flame-port-plan.md, 2026-12-11).
//
// How the loop closes (births modulo the loop, no pixel or field crossfade, no alpha):
//   One sim runs from a warm start Ts to Ts + L + X (L = the loop, X = the longest particle life). Every particle born
//   in [Ts, Ts + L) is a loop particle, shown ONCE per loop for its whole real life. Frame t (0 <= t < L) is
//       { particles of the state at Ts + t      with age <= t }   (born in [Ts, Ts + t])
//     U { particles of the state at Ts + t + L  with age >  t }   (born in [Ts + t, Ts + L))
//   For t >= X the second set is empty, so the frame is simply the real state at Ts + t. Frame 0 is the real state at
//   Ts + L, so the wrap (frame N-1 -> 0) is the real step Ts + L - dt -> Ts + L: no seam at the wrap at all.
//   Every particle moves continuously from frame to frame. The one compromise is in frames 0 .. X: the young part of
//   the flame (age <= t) and the old part (age > t) come from two moments of the air that never met, so the eddies
//   change at that age band while it climbs the flame (measured and shown by tune-fragment.mjs; see the P3 handoff).
//
// Pure: no DOM, no Foundry. Runs on the main thread, in a module Worker (flame-bake-worker.js) and in Node.
import { DT, FlameSim } from "./flame-sim.js";
import { FlameField } from "./flame-field.js";
import { FRAGMENT_PRESET, FRAGMENT_STRENGTH, FRAGMENT_FRONT_SHARE, FRAGMENT_FRONT_RIM, FRAGMENT_RING, fragmentSource, fragmentBox } from "./preset-fragment.js";

const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());
const SOUL_RAMP_HEX = ["#ffffff", "#dcffd2", "#a6ff9c", "#5dff6e", "#3cd66c", "#22a86c", "#178066", "#11524a", "#0c2c28"];
const abgr = (h) => { const v = parseInt(h.slice(1), 16); return ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0; };
const RAMP = Object.freeze(SOUL_RAMP_HEX.map(abgr));
const FIELDS = ["x", "y", "vx", "vy", "age", "life", "mass", "size", "kind"];

/** The longest a particle of these knobs can live (s): flame life + 30 %, embers 1.7 s when there are any. */
export function maxParticleLife(P) { return Math.max(P.life * 1.3, P.embers > 0 ? 1.7 : 0); }

/** A copy of the particles of `sim` whose age passes keep(age) (a particle set the field can splat). */
function takeParticles(sim, keep) {
  let m = 0;
  for (let k = 0; k < sim.n; k++) if (keep(sim.age[k])) m++;
  const o = { n: m };
  for (const f of FIELDS) o[f] = new (f === "kind" ? Uint8Array : Float32Array)(m);
  let j = 0;
  for (let k = 0; k < sim.n; k++) {
    if (!keep(sim.age[k])) continue;
    for (const f of FIELDS) o[f][j] = sim[f][k];
    j++;
  }
  return o;
}
/** A copy of the particles k of `sim` (n, arrays) whose pred(k) holds. */
function takeWhere(sim, pred, src) {
  let m = 0;
  for (let k = 0; k < sim.n; k++) if (pred(k)) m++;
  const o = { n: m, src, t: 0, offX: 0, offY: 0, stepOffX: 0, stepOffY: 0 };
  for (const f of FIELDS) o[f] = new (f === "kind" ? Uint8Array : Float32Array)(m);
  let j = 0;
  for (let k = 0; k < sim.n; k++) {
    if (!pred(k)) continue;
    for (const f of FIELDS) o[f][j] = sim[f][k];
    j++;
  }
  return o;
}
/**
 * The front layer's share is decided ONCE per particle, at birth: `size` is a per-particle random drawn from the seeded
 * rng when the flame particle is born and never changes, so a hash of it is a stable, deterministic coin (a particle
 * never swaps layers mid-life, and the loop stays seamless in each layer). Embers always stay in the back layer.
 */
export function isFrontParticle(size, share) { const h = Math.sin(size * 12345.678) * 43758.5453; return h - Math.floor(h) < share; }
/** Two particle sets as one sim-like object for FlameField.splat / paint (no source heat). */
function joinParticles(a, b, src) {
  const n = a.n + b.n, o = { n, src, t: 0, offX: 0, offY: 0, stepOffX: 0, stepOffY: 0 };
  for (const f of FIELDS) { const T = f === "kind" ? Uint8Array : Float32Array, v = new T(n); v.set(a[f], 0); v.set(b[f], a.n); o[f] = v; }
  return o;
}

/**
 * Clear every 4-connected blob of non-zero colour pixels smaller than minPx inside rect (frame px, inclusive; default
 * the whole frame). A lone puff that crosses the cut alone reads as a bead; overlapping puffs (real flame) are bigger.
 */
export function despeckle(color, w, h, minPx, rect) {
  const x0 = Math.max(0, rect?.x0 ?? 0), y0 = Math.max(0, rect?.y0 ?? 0), x1 = Math.min(w - 1, rect?.x1 ?? w - 1), y1 = Math.min(h - 1, rect?.y1 ?? h - 1);
  if (!(x1 >= x0 && y1 >= y0)) return 0;
  const seen = despeckle.seen && despeckle.seen.length >= w * h ? despeckle.seen : (despeckle.seen = new Uint8Array(w * h));
  for (let y = y0; y <= y1; y++) seen.fill(0, y * w + x0, y * w + x1 + 1);
  const st = despeckle.st || (despeckle.st = []), blob = despeckle.blob || (despeckle.blob = []);
  let cleared = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x; if (!color[i] || seen[i]) continue;
    st.length = 0; blob.length = 0; st.push(i); seen[i] = 1;
    while (st.length) {
      const j = st.pop(); blob.push(j);
      const jx = j % w, jy = (j - jx) / w;
      if (jx > x0 && color[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; st.push(j - 1); }
      if (jx < x1 && color[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; st.push(j + 1); }
      if (jy > y0 && color[j - w] && !seen[j - w]) { seen[j - w] = 1; st.push(j - w); }
      if (jy < y1 && color[j + w] && !seen[j + w]) { seen[j + w] = 1; st.push(j + w); }
    }
    if (blob.length < minPx) { for (const j of blob) color[j] = 0; cleared += blob.length; }
  }
  return cleared;
}

/** Run-length pack of a Uint32 buffer (zeros / literals), the same format as soul-fx-runtime.js rlePack. */
export function rlePack(src) {
  const n = src.length, out = new Uint32Array(n + 2 * Math.ceil(n / 2) + 2);
  let o = 0, i = 0;
  while (i < n) {
    let z = 0;
    while (i < n && src[i] === 0) { z++; i++; }
    const s = i;
    while (i < n && src[i] !== 0) i++;
    out[o++] = z; out[o++] = i - s;
    out.set(src.subarray(s, i), o); o += i - s;
  }
  return out.slice(0, o);
}
/** The inverse of rlePack into dst (cleared first). */
export function rleUnpack(rle, dst) {
  dst.fill(0);
  let o = 0, i = 0;
  while (o < rle.length) { i += rle[o++]; const l = rle[o++]; dst.set(rle.subarray(o, o + l), i); i += l; o += l; }
  return dst;
}

/**
 * Bake a seamless loop of a particle flame.
 * o: { source (required), preset, seed (7), strength (1), box ({ x0, y0, w, h } round the source origin; required),
 *      hz (30), loop (s, 2), warm (s of sim before the loop starts; default 1.2 + the longest life), cap (2500),
 *      air ("analytic"), ramp (soul ramp, hot first, ABGR),
 *      frame: { w, h, ox, oy } the output frame (pixelfx geometry; default = the box), at: [sx, sy] where the source
 *      origin lands in the frame's screen space (default [0, 0]),
 *      look: { embers, light, glowK } (paint options), pack (true: each slot { color, light } is RLE-packed),
 *      minBlob (px; default preset.minBlob or 0: flame blobs smaller than this are cleared, see despeckle; embers are
 *      painted after and kept),
 *      postPaint(frame) (optional: edits each frame before it is packed),
 *      frontShare (0..1, default 0): that share of the flame particles (a stable coin at birth, isFrontParticle) is drawn
 *        into a FRONT layer, banded and outlined on its own field (slot.fcolor / slot.flight); the rest, and the embers,
 *        stay in the back layer. postPaintFront(frame) edits the front frame (e.g. clears the body's deep interior),
 *      onFrame(i, frame) (optional: called with the unpacked frame of each slot, in slot order) }
 * Returns { slots: [{ color, light }] (N = round(loop * hz)), N, hz, loop, frame, stats: { ms, simMs, paintMs,
 *          steps, particles: { avg, max }, bytes, dropped, window } }.
 * Deterministic: the same options give the same slots.
 */
export function bakeFlameLoop(o = {}) {
  const it = bakeFlameSteps(o);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * The same bake, one piece of work per next(): a sim step or a frame render (each well under 2 ms for a fragment in
 * Node). For a main-thread fallback under a frame budget: call next() until the budget is spent, carry on next frame;
 * { done: true, value } holds bakeFlameLoop's result. stats.workMs counts only the work (stats.ms includes the waits).
 */
export function* bakeFlameSteps(o = {}) {
  const t0 = now();
  const source = o.source; if (!source) throw new Error("bakeFlameLoop: a source is required");
  const box = o.box; if (!box) throw new Error("bakeFlameLoop: a box is required");
  const preset = o.preset ?? FRAGMENT_PRESET, hz = o.hz ?? 30, L = o.loop ?? 2, N = Math.round(L * hz);
  const stepsPer = Math.round(1 / (hz * DT));
  if (Math.abs(stepsPer * hz * DT - 1) > 1e-9) throw new Error("bakeFlameLoop: hz must divide 60");
  const sim = new FlameSim({ source, params: preset, seed: o.seed ?? 7, box, cap: o.cap ?? 2500, air: o.air ?? "analytic", strength: o.strength ?? 1, wind: o.wind ?? 0 });
  const P = sim.P, X = Math.min(L, maxParticleLife(P)), XN = Math.min(N, Math.ceil(X * hz - 1e-9));   // frames 0 .. XN-1 carry the join
  const warm = o.warm ?? 1.2 + X, warmSteps = Math.round(warm / DT);
  const frame = { w: o.frame?.w ?? box.w, h: o.frame?.h ?? box.h, ox: o.frame?.ox ?? box.x0, oy: o.frame?.oy ?? box.y0 };
  frame.color = new Uint32Array(frame.w * frame.h); frame.light = new Uint32Array(frame.w * frame.h);
  const [sx, sy] = o.at ?? [0, 0], look = o.look ?? {}, pack = o.pack !== false, ramp = o.ramp ?? RAMP, minBlob = o.minBlob ?? preset.minBlob ?? 0;
  const frontShare = o.frontShare ?? 0, FRONT = frontShare > 0;
  let ffr = null;
  if (FRONT) { ffr = { w: frame.w, h: frame.h, ox: frame.ox, oy: frame.oy, color: new Uint32Array(frame.w * frame.h), light: new Uint32Array(frame.w * frame.h) }; }
  const field = new FlameField(box), slots = new Array(N), young = new Array(XN);
  let simMs = 0, paintMs = 0, pSum = 0, pMax = 0, pN = 0, bytes = 0;
  const lookOf = (ps) => ({ ramp, bands: preset.bands ?? [0, 1, 2, 3, 4], outline: preset.outline ?? -1, glowColor: preset.glowColor, glowK: look.glowK ?? 1, light: look.light, embers: look.embers, sim: ps });
  const render = (i, ps) => {
    const a = now();
    frame.color.fill(0); frame.light.fill(0);
    let back = ps, fps = null;
    if (FRONT) {
      const isF = (k) => ps.kind[k] === 0 && isFrontParticle(ps.size[k], frontShare);
      back = takeWhere(ps, (k) => !isF(k), ps.src); fps = takeWhere(ps, isF, {});
    }
    field.splat(back, P); field.finish(P);
    const lk = lookOf(back);
    field.paint(frame, sx, sy, P, { ...lk, embers: false });
    if (minBlob > 1) despeckle(frame.color, frame.w, frame.h, minBlob, field.rectC);
    if (lk.embers !== false) field.paint(frame, sx, sy, P, { ...lk, flame: false, light: false });
    if (o.postPaint) o.postPaint(frame);
    if (FRONT) {   // the front layer: its own field, so its bands and outline are its own
      ffr.color.fill(0); ffr.light.fill(0);
      field.splat(fps, P); field.finish(P);
      const fl = lookOf(fps);
      field.paint(ffr, sx, sy, P, { ...fl, embers: false });
      if (minBlob > 1) despeckle(ffr.color, ffr.w, ffr.h, minBlob, field.rectC);
      if (o.postPaintFront) o.postPaintFront(ffr);
    }
    if (o.onFrame) o.onFrame(i, frame, ffr);
    const s = pack ? { color: rlePack(frame.color), light: rlePack(frame.light) } : { color: frame.color.slice(), light: frame.light.slice() };
    if (FRONT) { s.fcolor = pack ? rlePack(ffr.color) : ffr.color.slice(); s.flight = pack ? rlePack(ffr.light) : ffr.light.slice(); bytes += s.fcolor.byteLength + s.flight.byteLength; }
    bytes += s.color.byteLength + s.light.byteLength;
    slots[i] = s; paintMs += now() - a;
    pSum += ps.n; pN++; if (ps.n > pMax) pMax = ps.n;
  };
  let takeMs = 0, youngBytes = 0, youngPeak = 0;
  const take = (keep) => { const a = now(), q = takeParticles(sim, keep); takeMs += now() - a; return q; };
  const pBytes = (q) => q.n * (FIELDS.length - 1) * 4 + q.n;
  for (let k = 0; k < warmSteps; k++) { const a = now(); sim.step(); simMs += now() - a; yield 0; }
  const Ts = sim.t, eps = 1e-5;
  // [Ts, Ts + L): the young halves of the join frames, then the plain frames
  for (let i = 0; i < N; i++) {
    if (i) for (let k = 0; k < stepsPer; k++) { const a = now(); sim.step(); simMs += now() - a; yield 0; }
    const t = i / hz;
    if (i < XN) { young[i] = take((age) => age <= t + eps); youngBytes += pBytes(young[i]); if (youngBytes > youngPeak) youngPeak = youngBytes; }
    else { render(i, sim); yield 1; }
  }
  // [Ts + L, Ts + L + X): the old halves, joined to the young halves
  for (let i = 0; i < XN; i++) {
    for (let k = 0; k < stepsPer; k++) { const a = now(); sim.step(); simMs += now() - a; yield 0; }
    const t = i / hz, old = take((age) => age > t + eps);
    render(i, joinParticles(young[i], old, sim.src));
    youngBytes -= pBytes(young[i]); young[i] = null;
    yield 1;
  }
  const out = {
    slots, N, hz, loop: L, frame: { w: frame.w, h: frame.h, ox: frame.ox, oy: frame.oy },
    stats: {
      ms: now() - t0, workMs: simMs + paintMs + takeMs, simMs, paintMs, takeMs, steps: Math.round(sim.t / DT),
      // transient memory while baking (bytes): particle arrays + field + work frame + the young halves held for the join
      transientBytes: sim.CAP * (10 * 4 + 1) + box.w * box.h * 8 + (field.GW * field.GH * 8) + frame.w * frame.h * 8 + youngPeak, warmS: warm, window: { s: X, frames: XN, flameFrames: Math.min(N, Math.ceil(P.life * 1.3 * hz - 1e-9)) },
      particles: { avg: Math.round(pSum / Math.max(1, pN)), max: pMax }, bytes, dropped: sim.dropped, startT: Ts,
    },
  };
  sim.dispose(); field.dispose();
  return out;
}

/**
 * The fragment's idle loop, in FragmentFire's frame geometry: sil = the PLACED silhouette (feet at the origin:
 * placeSil(sil, -round(w / 2), -h)). The frame is makeSoulFlame's extent (x -40..w+40, y -(2 LIFT + 150)..h+16
 * round the silhouette's top-left), so slot i drops into FragmentFire's back frame as it is (one frame; the body
 * mesh in front hides what falls on it). o: { seed, strength (FRAGMENT_STRENGTH), hz, loop, preset, sourceOpts, look, pack, onFrame,
 * clearBody (true: colour and light on the body's own pixels are cleared, so nothing shows through if the mesh is ever
 * hidden or faded, and the slots pack smaller) }
 */
export function bakeFragmentLoop(sil, o = {}) { return bakeFlameLoop(fragmentBakeOpts(sil, o)); }
/** bakeFragmentLoop one piece at a time (see bakeFlameSteps), for a budgeted main-thread fallback. */
export function bakeFragmentSteps(sil, o = {}) { return bakeFlameSteps(fragmentBakeOpts(sil, o)); }
function fragmentBakeOpts(sil, o) {
  const box = fragmentBox(sil);
  const inside = sil.in ? (X, Y) => !!sil.in(X, Y) : (X, Y) => X >= 0 && Y >= 0 && X < sil.w && Y < sil.h && sil.mask[Y * sil.w + X] !== 0;
  // the body's pixels in frame px, once: frame (0, 0) is (box.x0, box.y0) round the feet, the silhouette's top-left is (sil.x, sil.y)
  let body = null;
  if (o.clearBody !== false) {
    const list = [];
    for (let Y = 0; Y < sil.h; Y++) for (let X = 0; X < sil.w; X++) if (inside(X, Y)) {
      const fx = sil.x + X - box.x0, fy = sil.y + Y - box.y0;
      if (fx >= 0 && fy >= 0 && fx < box.w && fy < box.h) list.push(fy * box.w + fx);
    }
    body = Int32Array.from(list);
  }
  const postPaint = body ? (f) => { for (let k = 0; k < body.length; k++) { f.color[body[k]] = 0; f.light[body[k]] = 0; } } : undefined;
  // the front layer keeps a thin rim of the body (FRONT_RIM px in from its edge): licks over the body's edge, never a slab over the sprite
  const share = o.frontShare ?? FRAGMENT_FRONT_SHARE;
  let deep = null;
  if (share > 0) {
    const rim = o.frontRim ?? FRAGMENT_FRONT_RIM, list = [];
    for (let Y = 0; Y < sil.h; Y++) for (let X = 0; X < sil.w; X++) {
      if (!inside(X, Y)) continue;
      let edge = false;
      for (let dy = -rim; dy <= rim && !edge; dy++) for (let dx = -rim; dx <= rim && !edge; dx++) if (!inside(X + dx, Y + dy)) edge = true;
      const fx = sil.x + X - box.x0, fy = sil.y + Y - box.y0;
      if (!edge && fx >= 0 && fy >= 0 && fx < box.w && fy < box.h) list.push(fy * box.w + fx);
    }
    deep = Int32Array.from(list);
  }
  const postPaintFront = deep ? (f) => { for (let k = 0; k < deep.length; k++) { f.color[deep[k]] = 0; f.light[deep[k]] = 0; } } : undefined;
  return ({
    source: fragmentSource(sil, o.sourceOpts), preset: o.preset ?? FRAGMENT_PRESET, seed: o.seed ?? 4,
    strength: o.strength ?? FRAGMENT_STRENGTH, box, hz: o.hz ?? 30, loop: o.loop ?? 2, cap: o.cap ?? 4000,
    frame: { w: box.w, h: box.h, ox: box.x0, oy: box.y0 }, at: [0, 0],
    look: o.look, pack: o.pack, onFrame: o.onFrame, warm: o.warm, minBlob: o.minBlob, postPaint, frontShare: share, postPaintFront,
  });
}

/**
 * Merge the current flame's front draw into a particle slot's front layer, low on the body only (see FRAGMENT_RING).
 * sil = the PLACED silhouette (x, y, bodyTop, bodyH as makeSil gives them); frame = { w, h, ox, oy }; ring = the colour
 * buffer the current flame's FRONT draw wrote (frame geometry); front = the slot's unpacked front colour buffer, edited
 * in place (a pixel the particle front already has is kept). Returns how many ring pixels were added.
 */
export function ringIntoFront(sil, frame, ring, front, o = {}) {
  const from = o.from ?? FRAGMENT_RING.from, to = o.to ?? FRAGMENT_RING.to, top = sil.y + (sil.bodyTop ?? 0), bh = Math.max(1, sil.bodyH ?? sil.h);
  const { w, h, oy } = frame; let n = 0;
  for (let y = 0; y < h; y++) {
    const rel = (oy + y - top) / bh;
    if (rel <= from) continue;
    const p = rel >= to ? 2 : (rel - from) / (to - from);
    for (let x = 0, i = y * w; x < w; x++, i++) {
      const c = ring[i];
      if (!c || front[i]) continue;
      if (p < 1) { const hh = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0; if (hh / 4294967296 >= p) continue; }
      front[i] = c; n++;
    }
  }
  return n;
}

/** A token id -> a seed (FNV-1a), so each fragment's loop differs. */
export function seedFromId(id) {
  let h = 0x811c9dc5;
  for (const ch of String(id ?? "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % 100000;
}
