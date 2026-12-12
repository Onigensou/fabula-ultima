// Oath dash painter: the dark field and the speed streaks of the approved orb lab, drawn from oath-orb-scene.js's one
// camera, with NO DOM (runs in a Worker or in Node). It does not draw any flame: that is a `flame` slot a later step fills.
//
//   createDashPainter({ W, H, scene, mode: "overlay" | "lab", cardPlane: (t) => plane | null,
//                       flame: null | { draw(front, light, cam, camPrev, t) -> { rectC, rectL } } })
//     .draw(t) -> { back, front, light, rects: { back, front, light }, ms, msBy: { streaks, flame } }
//
// back / front / light are premultiplied RGBA Uint8Arrays (W * H * 4), reused between frames (copy them to keep them).
// rects are [x0, y0, x1, y1] (x0, y0 inclusive; x1, y1 exclusive, buffer px) or null when the layer is empty.
// The flame slot gets Uint32Array views (one RGBA pixel per element) of `front` and `light`; it returns the rects it
// touched. `light` comes ONLY from the flame slot.
//
//   overlay: back = field + the specks behind the card plane, only while backOn(t) (T_GO .. camera rest);
//            front = the other specks (alpha, ramped in over 1-4 px of streak), then the flame slot;
//            light = the flame slot's. No dragon / hero stand-ins, no hit-frame dim or burst. The hit frame's light
//            hold-down (x0.35) is applied to `light` after the slot.
//   lab:     the approved lab composite in ONE opaque image in `front`: field always on, specks, the hit frame, the
//            dragon / hero stand-ins in depth order, the flame slot, then `light` added. back and light stay empty.
//
// A card plane is { p: [x, y, z], n: [x, y, z] } with n pointing to the viewer's side: a speck is "behind" it when
// (speck - p) . n < 0.
import { T_GO, T_CAM_END, FRZ } from "./oath-orb-scene.js";

export const STREAK_T = 1 / 30;          // a speck streak spans the last 1/30 s of camera motion
const WHITE_GREEN = 0xe8ffe8;
const AIR_SPECK = 0xa8e8bc, GND_SPECK = 0x3d7a52, INK = 0x020a05;
const DRAGON_DISCS = [[-1.6, 2.6, -2.6, 2.3], [-0.6, 3.4, -1.2, 1.4], [-0.25, 4.3, -0.45, 0.8], [0.15, 4.95, 0.05, 0.75], [0.35, 4.8, 0.5, 0.45], [-3.2, 1.6, -4.6, 1.3], [-4.6, 1.0, -6.4, 0.8]];
const DRAGON_TRIS = [[[-1.6, 3.8, -2.6], [-7, 8.5, -1], [-4.5, 3, -6]], [[-1.2, 3.8, -2.2], [3.5, 8.8, -4.5], [1, 3.4, -5]]];
const BACK_T0 = T_GO, BACK_T1 = T_CAM_END + FRZ;   // back layer on from the camera start to the camera rest (real time)

// ---- pixel surface: planar Uint8ClampedArrays (the lab's own storage, so rounding is the lab's); ca = alpha or null ----
// Premultiplied "over" is the lab's blend: c += (col - c) * a, and the alpha channel A += (255 - A) * a.
export function makeSurface(W, H, withAlpha = false) {
  const N = W * H;
  return { W, H, cr: new Uint8ClampedArray(N), cg: new Uint8ClampedArray(N), cb: new Uint8ClampedArray(N), ca: withAlpha ? new Uint8ClampedArray(N) : null };
}
export function clearSurface(s) { s.cr.fill(0); s.cg.fill(0); s.cb.fill(0); if (s.ca) s.ca.fill(0); }
export function put(s, x, y, c) {
  x |= 0; y |= 0; if (x < 0 || y < 0 || x >= s.W || y >= s.H) return;
  const k = y * s.W + x; s.cr[k] = c >> 16; s.cg[k] = (c >> 8) & 255; s.cb[k] = c & 255; if (s.ca) s.ca[k] = 255;
}
export function blend(s, x, y, c, a) {
  x |= 0; y |= 0; if (x < 0 || y < 0 || x >= s.W || y >= s.H || a <= 0) return;
  const k = y * s.W + x, { cr, cg, cb, ca } = s;
  cr[k] += ((c >> 16) - cr[k]) * a; cg[k] += (((c >> 8) & 255) - cg[k]) * a; cb[k] += ((c & 255) - cb[k]) * a;
  if (ca) ca[k] += (255 - ca[k]) * a;
}
export function line(s, x0, y0, x1, y1, c, a0, a1) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) { const u = i / n; blend(s, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, c, a0 + (a1 - a0) * u); }
}
function disc(s, cx, cy, r, c) {
  if (r < 0.6) return put(s, cx, cy, c);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    const dy = y + 0.5 - cy, s2 = r * r - dy * dy; if (s2 < 0) continue; const q = Math.sqrt(s2);
    for (let x = Math.ceil(cx - q - 0.5); x <= Math.floor(cx + q - 0.5); x++) put(s, x, y, c);
  }
}
function fillTri(s, q, c) {
  const [ax, ay, bx, by, cx2, cy2] = q, y0 = Math.max(0, Math.floor(Math.min(ay, by, cy2))), y1 = Math.min(s.H - 1, Math.ceil(Math.max(ay, by, cy2)));
  for (let y = y0; y <= y1; y++) {
    let lo = 1e9, hi = -1e9; const yy = y + 0.5;
    for (const [x0, y0_, x1, y1_] of [[ax, ay, bx, by], [bx, by, cx2, cy2], [cx2, cy2, ax, ay]]) {
      if ((yy - y0_) * (yy - y1_) > 0 || y0_ === y1_) continue;
      const x = x0 + (x1 - x0) * (yy - y0_) / (y1_ - y0_); lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    for (let x = Math.max(0, Math.ceil(lo)); x <= Math.min(s.W - 1, hi); x++) put(s, x, y, c);
  }
}

// ---- the field: void sky above the horizon, dark green ground below (orb-render.js, moved here once) ----
// The sky (8,24,14) -> ground (12,40,24) step at the horizon is smoothstep-blended over HORIZON_BAND buffer rows (~13 screen
// px at the 1/3-res dash buffer), so it no longer reads as a hard seam.
const HORIZON_BAND = 4.5;
export function paintField(s, cam) {
  const { W, H, cr, cg, cb, ca } = s;
  const hy = H / 2 + cam.f * Math.tan(cam.pitch);
  for (let y = 0; y < H; y++) {
    const us = Math.max(0, Math.min(1, 1 - (hy - y) / 160)), ug = Math.max(0, Math.min(1, (y - hy) / 140));
    const sky = [2 + 6 * us, 8 + 16 * us, 5 + 9 * us], gnd = [12 - 7 * ug, 40 - 20 * ug, 24 - 12 * ug];
    const v = Math.max(0, Math.min(1, (y + 0.5 - (hy - HORIZON_BAND / 2)) / HORIZON_BAND)), w = v * v * (3 - 2 * v);
    const c = [sky[0] + (gnd[0] - sky[0]) * w, sky[1] + (gnd[1] - sky[1]) * w, sky[2] + (gnd[2] - sky[2]) * w];
    for (let x = 0, k = y * W; x < W; x++, k++) { cr[k] = c[0]; cg[k] = c[1]; cb[k] = c[2]; if (ca) ca[k] = 255; }
  }
}

// ---- speed streaks: static world specks, each drawn from where the camera saw it 1/30 s ago to now ----
// surfFor(x, y, z) -> the surface to draw this speck on, or null to skip it. ramp: fade a streak in over 1-4 px of length
// and skip it under 1 px (overlay: no dots while the camera is still); off = the lab's exact streaks.
// Returns the bounding box [x0, y0, x1, y1] (exclusive end) of what was drawn, or null.
const pa = {}, pb = {};
export function paintStreaks(scene, cam, camP, surfFor, ramp = false) {
  const W = cam.W, Hh = cam.H, S3 = scene.specks;
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (let k = 0; k < scene.NS; k++) {
    const x = S3[k * 3], y = S3[k * 3 + 1], z = S3[k * 3 + 2];
    if (!scene.project(cam, x, y, z, pa) || pa.d < 0.8 || pa.d > 90) continue;
    if (pa.x < -40 || pa.y < -40 || pa.x > W + 40 || pa.y > Hh + 40) continue;
    if (!scene.project(camP, x, y, z, pb)) continue;
    const gnd = k >= scene.NS_AIR, near = Math.min(1, 6 / pa.d);
    let a = (gnd ? 0.55 : 0.75) * (0.25 + 0.75 * near);
    let ex = pb.x, ey = pb.y; const L = Math.hypot(ex - pa.x, ey - pa.y);
    if (ramp) { if (L < 1) continue; a *= Math.min(1, (L - 1) / 3); }
    if (L > 70) { ex = pa.x + (ex - pa.x) * 70 / L; ey = pa.y + (ey - pa.y) * 70 / L; }
    const s = surfFor(x, y, z); if (!s) continue;
    line(s, ex, ey, pa.x, pa.y, gnd ? GND_SPECK : AIR_SPECK, 0, a);
    if (ramp) { bx0 = Math.min(bx0, ex, pa.x); by0 = Math.min(by0, ey, pa.y); bx1 = Math.max(bx1, ex, pa.x); by1 = Math.max(by1, ey, pa.y); }
  }
  if (bx1 < bx0) return null;
  return [Math.max(0, Math.floor(bx0) - 1), Math.max(0, Math.floor(by0) - 1), Math.min(W, Math.ceil(bx1) + 2), Math.min(Hh, Math.ceil(by1) + 2)];
}

// surface (planar, premultiplied) -> interleaved RGBA bytes
function pack(s, out, opaque) {
  const { cr, cg, cb, ca } = s, N = s.W * s.H;
  for (let k = 0, j = 0; k < N; k++, j += 4) { out[j] = cr[k]; out[j + 1] = cg[k]; out[j + 2] = cb[k]; out[j + 3] = opaque ? 255 : ca[k]; }
}
const unionRect = (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

export function createDashPainter({ W, H, scene, mode = "overlay", cardPlane = null, flame = null }) {
  if (mode !== "overlay" && mode !== "lab") throw new Error("createDashPainter: mode must be 'overlay' or 'lab'");
  const overlay = mode === "overlay", N = W * H;
  const back = new Uint8Array(N * 4), front = new Uint8Array(N * 4), light = new Uint8Array(N * 4);
  const front32 = new Uint32Array(front.buffer), light32 = new Uint32Array(light.buffer);
  const sBack = overlay ? makeSurface(W, H, true) : null, sFront = makeSurface(W, H, overlay);
  const cam = {}, camP = {}, p = {}, q = {}, items = [];
  let backDirty = false;

  function seek(t) { if (t < scene.t - 1e-6 || t - scene.t > 0.6) scene.seek(t); else if (t > scene.t) scene.advance(t - scene.t); }

  function draw(t) {
    const tStart = performance.now();
    seek(t);
    const T = scene.t;
    scene.camAt(T, W, H, cam); scene.camAt(T - STREAK_T, W, H, camP);
    clearSurface(sFront);
    let rBack = null, rFront = null, rLight = null;
    const hf = scene.hitFrame ? scene.hitFrame(T) : null;
    const t1 = performance.now();

    if (overlay) {
      const backOn = T >= BACK_T0 && T < BACK_T1, plane = backOn && cardPlane ? cardPlane(T) : null;
      if (backOn) { paintField(sBack, cam); } else if (backDirty) { clearSurface(sBack); }
      const behind = plane ? (x, y, z) => ((x - plane.p[0]) * plane.n[0] + (y - plane.p[1]) * plane.n[1] + (z - plane.p[2]) * plane.n[2] < 0) : null;
      const bb = paintStreaks(scene, cam, camP, (x, y, z) => (backOn && behind && behind(x, y, z) ? sBack : sFront), true);
      if (backOn) { pack(sBack, back, false); rBack = [0, 0, W, H]; backDirty = true; }
      else if (backDirty) { back.fill(0); backDirty = false; }
      pack(sFront, front, false);
      rFront = bb;
    } else {
      paintField(sFront, cam);
      paintStreaks(scene, cam, camP, () => sFront, false);
      if (hf) hitFrame(sFront, hf);
      // stand-ins in depth order (far first)
      items.length = 0;
      DRAGON_DISCS.forEach((d, i) => { if (scene.project(cam, d[0], d[1], d[2], p)) items.push([p.d, -10 - i]); });
      DRAGON_TRIS.forEach((d, i) => { if (scene.project(cam, d[0][0], d[0][1], d[0][2], p)) items.push([p.d + 1.5, -30 - i]); });
      scene.layout.heroes.forEach((h, i) => { if (scene.project(cam, h[0], 1, h[2], p)) items.push([p.d, -50 - i]); });
      items.sort((a, b) => b[0] - a[0]);
      for (const [, code] of items) drawStandIn(sFront, code);
      pack(sFront, front, true); rFront = [0, 0, W, H];
    }
    light.fill(0);
    const t2 = performance.now();

    let fr = null;
    if (flame) fr = flame.draw(front32, light32, cam, camP, T) || null;
    const t3 = performance.now();
    if (fr) { rFront = overlay ? unionRect(rFront, fr.rectC) : [0, 0, W, H]; rLight = fr.rectL || null; }
    if (rLight) {
      const [x0, y0, x1, y1] = rLight;
      if (hf) for (let y = y0; y < y1; y++) for (let x = x0, j = (y * W + x0) * 4; x < x1; x++, j += 4) { light[j] *= 0.35; light[j + 1] *= 0.35; light[j + 2] *= 0.35; light[j + 3] *= 0.35; }
      if (!overlay) {   // lab: light added onto the opaque image
        for (let y = y0; y < y1; y++) for (let x = x0, j = (y * W + x0) * 4; x < x1; x++, j += 4) {
          front[j] = Math.min(255, front[j] + light[j]); front[j + 1] = Math.min(255, front[j + 1] + light[j + 1]); front[j + 2] = Math.min(255, front[j + 2] + light[j + 2]);
        }
      }
    }
    return { back, front, light, rects: { back: rBack, front: rFront, light: overlay ? rLight : null }, ms: performance.now() - tStart, msBy: { streaks: t2 - t1, flame: t3 - t2 } };
  }

  // lab only: dim the frame, a white-green burst with spikes at the owner's chest (orb-render.js hit frame)
  function hitFrame(s, hf) {
    const hh = scene.layout.heroes[hf.i]; scene.project(cam, hh[0], 1.3, hh[2], p);
    const cx = p.x, cy = p.y, ht = 2.75 * p.s, Rb = ht * (0.9 + 0.35 * hf.k), { cr, cg, cb } = s;
    for (let k = 0; k < N; k++) { cr[k] *= 0.55; cg[k] *= 0.55; cb[k] *= 0.55; }
    const x0 = Math.max(0, Math.floor(cx - Rb)), x1 = Math.min(W - 1, Math.ceil(cx + Rb)), y0 = Math.max(0, Math.floor(cy - Rb)), y1 = Math.min(H - 1, Math.ceil(cy + Rb));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy) / Rb; if (d >= 1) continue;
      const a = Math.pow(1 - d, 1.4) * (1 - 0.3 * hf.k), w = Math.max(0, 1 - d / 0.45), k = y * W + x;
      cr[k] = Math.min(255, cr[k] + a * (60 + 195 * w)); cg[k] = Math.min(255, cg[k] + a * 255); cb[k] = Math.min(255, cb[k] + a * (110 + 135 * w));
    }
    for (let n = 0; n < 12; n++) {
      const an = n * 0.5236 + hf.i * 0.7 + 0.3 * Math.sin(n * 7.1), Ls = ht * (0.7 + 0.8 * (0.5 + 0.5 * Math.sin(n * 3.7 + hf.i))) * (0.8 + 0.4 * hf.k);
      line(s, cx, cy, cx + Math.cos(an) * Ls, cy + Math.sin(an) * Ls, WHITE_GREEN, 0, 0.9 - 0.4 * hf.k);
    }
  }

  function drawStandIn(s, code) {
    if (code <= -50) {   // hero stand-in: a chibi body (big head); the chest (1.3 m) sits under the head
      const h = scene.layout.heroes[-50 - code];
      scene.project(cam, h[0], 0, h[2], p); const sc = p.s, fy = p.y, fx = p.x, top = fy - 1.62 * sc;
      for (let y = Math.floor(top); y <= fy; y++) {
        const u = (y - top) / Math.max(1, fy - top);
        const hw = sc * (u < 0.62 ? 0.24 + 0.14 * Math.sin(Math.min(1, u / 0.5) * Math.PI * 0.5) : 0.3 - 0.1 * (u - 0.62) / 0.38);
        for (let x = Math.floor(fx - hw); x <= fx + hw; x++) put(s, x, y, INK);
      }
      disc(s, fx, fy - 2.08 * sc, 0.5 * sc, INK);
      for (const sd of [-1, 1]) { const ex = fx + sd * 0.3 * sc; for (let y = Math.floor(fy - 2.75 * sc); y <= fy - 2.35 * sc; y++) { const u = (y - (fy - 2.75 * sc)) / (0.4 * sc); for (let x = Math.floor(ex - 0.07 * sc * (0.4 + u)); x <= ex + 0.07 * sc * (0.4 + u); x++) put(s, x, y, INK); } }
    } else if (code <= -30) {
      const tri = DRAGON_TRIS[-30 - code], qq = [];
      for (const v of tri) { if (!scene.project(cam, v[0], v[1], v[2], q)) { qq.length = 0; break; } qq.push(q.x, q.y); }
      if (qq.length === 6) fillTri(s, qq, INK);
    } else {
      const dd = DRAGON_DISCS[-10 - code]; scene.project(cam, dd[0], dd[1], dd[2], p);
      disc(s, p.x, p.y, dd[3] * p.s, INK);
    }
  }

  return { draw, W, H, mode, setFlame(f) { flame = f; }, setCardPlane(f) { cardPlane = f; } };
}
