// Oath dash: the orb dash's two painter ROLES (oath-dash-flame-plan.md WP5), DOM-free, for a Worker lane or the main thread.
//   sim   the 3D particle flame's simulation only (oath-dash-flame.js role "sim"): advance to t, reply with a snapshot
//   draw  the overlay painter (oath-dash-painter.js: field, streaks, the flame slot) drawing the flame from a snapshot
// Both build the same scene from the same geo (oath-dash-fit.js fitDash: pure, so every lane fits identically).
//
// Worker protocol (crystal-worker.js init switch, painter "orbdash"; crystal-host-lib.js Channel):
//   init { painter: "orbdash", W, H, orbDash: { role, geo, seed?, warm? } }   (W x H = the dash buffer; warm: JIT warm-up
//        before "ready": a throwaway run from scene t0 to 3.5, sim every frame / draw every 4th)
//   draw sim:  { t, snap? (spare ArrayBuffer), st?: { geo } }  -> layers { snap }, rects {}, msBy { t (the snapshot's), n }
//   draw draw: { t, src (snapshot ArrayBuffer), back?, front?, light? (spare buffers), st?: { geo } }
//              -> layers { back, front, light, src }, rects { back, front, light } ([x0, y0, x1, y1) or null), msBy { t, ... }
//   st.geo (any draw) re-fits the role to a new geo first (the show's real fragments at 3.0), keeping the Worker's JIT.
// Scene time t: show time - SHOW_T0 (show 3.0 = scene -0.8 = the scene's t0).
import { fitDash } from "./oath-dash-fit.js";
import { createScene } from "./oath-orb-scene.js";
import { createDashPainter } from "./oath-dash-painter.js";
import { makeDashFlame } from "./oath-dash-flame.js";

export const DASH_SEED = 7;
export const SHOW_T0 = 3.8;          // show time = scene time + SHOW_T0
export const DASH_PX = 3;            // screen px per dash buffer px (the lab's)
const FDT = 1 / 60;
const WARM_END = 3.5;
const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

/** The card plane the streaks are split on at scene time t: the dragon card through the catch-up, then the party card. */
export function cardPlaneOf(fit, t) { return t < 1.6 ? fit.layout.cards.dragon : fit.layout.cards.party; }

/** An empty snapshot (n 0) at time t: what a draw role draws before the first real one arrives. */
function emptySnap(t) { const b = new ArrayBuffer(16); const dv = new DataView(b); dv.setUint32(0, 0, true); dv.setFloat64(8, t, true); return b; }
const snapN = (b) => (b && b.byteLength >= 16 ? new DataView(b).getUint32(0, true) : 0);
const snapT = (b) => (b && b.byteLength >= 16 ? new DataView(b).getFloat64(8, true) : NaN);
export { snapN, snapT };

/**
 * One role. o: { role: "sim" | "draw", W, H (draw), geo, seed, exact (true: never drop matter, main-thread rigs), warm }
 * Returns { draw(m), role, W, H, fit, scene, warmMs, live() }.
 */
// (oath-lag-fix) the Worker sim catches up this many 1/60 steps (0.5 s) before it drops its matter (was 3 = 50 ms): it is deterministic
// and off the main thread, so a late request costs Worker time only; the jump stays for a hidden tab
const SIM_CATCH_UP = 30;
export function makeOathDashRole(o) {
  const role = o.role === "draw" ? "draw" : "sim", W = o.W | 0, H = o.H | 0, seed = o.seed ?? DASH_SEED, exact = !!o.exact;
  let fit = null, scene = null, flame = null, painter = null, src = null, n = 0, catchUpSteps = 0;
  const slot = { draw: (front32, light32, cam, camP, T) => flame.draw(front32, light32, cam, camP, T, src) };
  function build(geo) {
    try { flame?.dispose(); } catch { /* gone */ }
    fit = fitDash(geo);
    scene = createScene({ ...fit.sceneOpts, seed, particles: false });
    flame = makeDashFlame({ role, scene, W, H, seed, maxCatchUp: exact ? Infinity : SIM_CATCH_UP });
    painter = role === "draw" ? createDashPainter({ W, H, scene, mode: "overlay", cardPlane: (t) => cardPlaneOf(fit, t), flame: slot }) : null;
  }
  build(o.geo);

  // the JIT warm-up: a throwaway run through the dash (sim: every frame; draw: every 4th, from snapshots of its own
  // throwaway sim), then everything reset (the draw role's painter keeps nothing between frames)
  let warmMs = 0;
  if (o.warm) {
    const a = now(), t0 = scene.t0;
    if (role === "sim") {
      for (let k = 0; t0 + k * FDT <= WARM_END + 1e-9; k++) flame.advanceTo(t0 + k * FDT);
      flame.snapshot(null); flame.reset();
    } else {
      const s = makeDashFlame({ role: "sim", scene, seed, maxCatchUp: Infinity });
      let buf = null;
      for (let k = 0; t0 + k * FDT <= WARM_END + 1e-9; k++) {
        const t = t0 + k * FDT; s.advanceTo(t);
        if (k % 4) continue;
        buf = s.snapshot(buf); src = buf; scene.t = t; painter.draw(t);
      }
      s.dispose(); src = null;
    }
    warmMs = now() - a;
  }

  const sized = (b, bytes) => (b instanceof ArrayBuffer && b.byteLength === bytes ? b : new ArrayBuffer(bytes));
  function draw(m) {
    const a = now();
    if (m.st?.geo) build(m.st.geo);
    const t = Number(m.t);
    if (role === "sim") {
      const s0 = flame.flame.sim, behind = s0 ? Math.floor((t - s0.t) * 60 + 1e-6) : 0;
      if (behind > 3) catchUpSteps += Math.min(behind, SIM_CATCH_UP);   // steps simulated beyond the old 3 (a jump skips the rest)
      flame.advanceTo(t);
      const sim = flame.flame.sim; n = sim.n;
      const snap = flame.snapshot(m.snap instanceof ArrayBuffer ? m.snap : null);
      return { layers: { snap }, rects: {}, ms: now() - a, msBy: { t: sim.t, n, jumps: sim.jumps | 0, catchUpSteps } };
    }
    src = m.src instanceof ArrayBuffer && m.src.byteLength >= 16 ? m.src : emptySnap(t);
    n = snapN(src);
    // the scene is particle-free (oath-dash-flame owns the matter): its clock is only the painter's T, set exactly here
    scene.t = t;
    const out = painter.draw(t), bytes = W * H * 4;
    const back = sized(m.back, bytes), front = sized(m.front, bytes), light = sized(m.light, bytes);
    new Uint8Array(back).set(out.back); new Uint8Array(front).set(out.front); new Uint8Array(light).set(out.light);
    const st = flame.stats();
    const layers = { back, front, light, src };
    src = null;
    return { layers, rects: { back: out.rects.back, front: out.rects.front, light: out.rects.light }, ms: now() - a,
      msBy: { t, n, streaks: +out.msBy.streaks.toFixed(2), flame: +out.msBy.flame.toFixed(2), splat: +(st.splatMs ?? 0).toFixed(2), paint: +(st.paintMs ?? 0).toFixed(2) } };
  }
  return { draw, role, W, H, warmMs, get fit() { return fit; }, get scene() { return scene; }, live: () => n,
    dispose() { try { flame?.dispose(); } catch { /* gone */ } } };
}
