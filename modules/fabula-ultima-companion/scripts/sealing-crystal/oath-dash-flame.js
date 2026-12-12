// Oath dash flame: the shared 3D particle flame (shared/particle-flame, FlameSim3D + FlameField3D) on the four orbs of the
// approved oath orb dash (oath-orb-scene.js). WP3 of tools/handoffs/oath-dash-flame-plan.md.
//
// The flame runs in the flame lab's units (ball radius 6 = R_ORB), so every lab knob keeps its meaning:
// K_SIM = 6 / R_ORB sim units per metre. Ball positions come from scene.orbAt(i, t) (which applies the hit-stop warp,
// grow and the absorb fade itself), the camera from scene.camAt(t) (positions x K, focal length in buffer px).
// The flame clock is the REAL dash time on the 1/60 grid; a step that starts inside the hit-stop is frozen.
//
//   const fl = makeDashFlame({ role: "both" | "sim" | "draw", scene, seed, strength, preset, W, H });
//   createDashPainter({ ..., flame: fl })        // fl.draw(front32, light32, cam, camPrev, t) is the painter's flame slot
//   sim role:  fl.advanceTo(t); fl.snapshot(buf)  -> ArrayBuffer (hand it to a draw role as src)
//   draw role: fl.draw(front32, light32, cam, camPrev, t, src)
//   fl.seek(t) (deterministic, hit-stop included), fl.reset(), fl.stats(), fl.dispose()
// Pure: no DOM, no Foundry. Usable in a Worker and in Node.
import { makeBallFlame3D, FlameField3D, FlameSim3D, FLAME3D_KNOBS, STRENGTH, SOUL_RAMP, DT } from "../shared/particle-flame/index.js";
import { R_ORB, T_FRZ, FRZ, warp } from "./oath-orb-scene.js";

export const K_SIM = 6 / R_ORB;   // sim units per metre (17.143)

const clock = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());
const abgr = (v) => ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0;

/**
 * The plan's DASH preset (section 3), = WP3 knob round 1: the lab's air (FLAME3D_KNOBS = LAB_KNOBS + the dash knobs) with
 *   life 0.40, perPx 1.5, dashMass 1.2   (fast balls: same heat per unit of path at a quarter of the particles)
 *   occlude 0.86, endOn 0.6, nearFade [0.25, 0.3], splatMaxPx 16   (end-on views, the near lens, the lens cost)
 * and the crystal core's look keys (bands, FH6 outline, emberBig, glow colour).
 */
export const DASH_PRESET_PLAN = Object.freeze({
  ...FLAME3D_KNOBS,
  life: 0.40, perPx: 1.5, dashMass: 1.2,
  depthGap: 14, occlude: 0.86, endOn: 0.6, nearFade: Object.freeze([0.25, 0.3]), splatMaxPx: 16,
  bands: Object.freeze([0, 1, 2, 3, 5]), outline: 6, emberBig: 0.35, glowColor: abgr(0x2bd96b), glow: 0.32, discK: 1,
});
/**
 * The DASH preset after WP3 knob round 2 (tools/handoffs/oath-dash-flame-WP3.md). Round 1 drew the four tails as one pale
 * merged slab and the moving heads without a white heart:
 *   pulse 0.8 (0.55), turbScale 20 (12), riseAge 1.0 (0.6)   the plan's tube answers, all three
 *   perPx 0.4 (1.5), dashMass 0.3 (1.2)   at 583 u/s the speed term was half the tail's heat and it does not pulse, so the
 *                                         pulse could not neck the tail off; now ~7 % of it (the lab's own 0.3 mass)
 *   discK 2 (1)                           the head disc twice: a moving head keeps a white heart (see makeDashFlame)
 */
export const DASH_PRESET_WP3 = Object.freeze({
  ...DASH_PRESET_PLAN,
  pulse: 0.8, turbScale: 20, riseAge: 1.0, perPx: 0.4, dashMass: 0.3, discK: 2,
});
/**
 * The DASH preset after WP3b (tools/handoffs/oath-dash-flame-WP3b.md). WP3 drew the four tails in the lead / swing as one
 * mottled slab, with no heat gradient along a tail and bare white discs for heads:
 *   perOrb, despeckle   one field per orb, each cut with its own outline, painted far -> near: four trails, an edge between them
 *   youngK 1.8, youngT 0.04   fresh gas fills the ball's cross-section: flame wraps the back of the head (head + tail = one thing)
 *   sizeAge 0.7, heatAge 1.0  older gas thins and cools: hot and solid behind the head, breaking into licks toward the end
 *   shapeSpeed [100, 400]     ... only for gas shed in flight (the owner's speed at birth): standing flames keep their crown
 *   life 0.30 (0.40)          shorter tails overlap less on screen, and ~25 % fewer particles
 */
export const DASH_PRESET = Object.freeze({
  ...DASH_PRESET_WP3,
  life: 0.30, perOrb: true, despeckle: true,
  youngK: 1.8, youngT: 0.04, sizeAge: 0.7, heatAge: 1.0, shapeSpeed: Object.freeze([100, 400]),
});
export const DASH_STRENGTH = STRENGTH.DEFAULT;   // 0.8, constant for the whole dash ("low-medium for most case")

/** The orb-scene hit-stop rule (oath-orb-scene.js step(): a step starting in [T_FRZ, T_FRZ + FRZ) moves nothing). */
export const frozenAt = (t0) => t0 >= T_FRZ - 1e-9 && t0 < T_FRZ + FRZ - 1e-9;

/** The four orbs as flame balls: r(t) = 6 sizeK scale (0 once gone), pos x K. orbAt is a pure function of t. */
export function dashBalls(scene, K = K_SIM) {
  return [0, 1, 2, 3].map((i) => {
    const o = {};
    return {
      r: (t) => { scene.orbAt(i, t, o); return o.gone ? 0 : 6 * scene.sizeK(i, t) * o.scale; },
      pos: (t, out) => { scene.orbAt(i, t, o); out.x = o.x * K; out.y = o.y * K; out.z = o.z * K; return out; },
      // vel: the sim's default (central difference of pos), so the hang's bob and wind-up and the warp are seen as they move
      sizeK: (t) => scene.sizeK(i, t),
      salt: i,
    };
  });
}

/** orb-scene camera (camAt) -> flame camera ({ pos, R, U, F } in sim units, f / cx / cy in buffer px). */
export function flameCam(c, K = K_SIM, out = { pos: [0, 0, 0], R: [0, 0, 0], U: [0, 0, 0], F: [0, 0, 0] }) {
  out.pos[0] = c.x * K; out.pos[1] = c.y * K; out.pos[2] = c.z * K;
  out.R[0] = c.rx; out.R[1] = c.ry; out.R[2] = c.rz;
  out.U[0] = c.ux; out.U[1] = c.uy; out.U[2] = c.uz;
  out.F[0] = c.fx_; out.F[1] = c.fy_; out.F[2] = c.fz_;
  out.f = c.f; out.cx = c.W / 2; out.cy = c.H / 2; out.near = 0.25 * K;
  return out;
}

// the field's inclusive { x0, y0, x1, y1 } -> the painter's [x0, y0, x1, y1) or null
const toRect = (r, W, H) => (!r || !(r.x1 >= r.x0) || !(r.y1 >= r.y0) ? null
  : [Math.max(0, r.x0), Math.max(0, r.y0), Math.min(W, r.x1 + 1), Math.min(H, r.y1 + 1)]);

/**
 * o: { role ("both"), scene (an oath-orb-scene; required), seed (7), strength (DASH_STRENGTH), preset (DASH_PRESET),
 *      W, H (the buffer; draw roles), cap (12000), air ("analytic"), maxCatchUp (3), reseekGap (0.5 s: "both" role only,
 *      a forward jump longer than this re-seeks instead of dropping matter) }
 */
export function makeDashFlame(o = {}) {
  const scene = o.scene; if (!scene) throw new Error("makeDashFlame: a scene is required");
  const role = o.role ?? "both", W = o.W, H = o.H, preset = o.preset ?? DASH_PRESET, maxCatchUp = o.maxCatchUp ?? 3;
  const reseekGap = o.reseekGap ?? 0.5, t0 = scene.t0 ?? 0;
  const fl = makeBallFlame3D({ role, balls: dashBalls(scene), preset, seed: o.seed ?? 7, strength: o.strength ?? DASH_STRENGTH,
    W, H, cap: o.cap ?? 12000, air: o.air ?? "analytic", t0 });
  const fcam = flameCam({ x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx_: 0, fy_: 0, fz_: 1, f: 1, W: 2, H: 2 });
  // head disc weight: the field's ball disc is 9 (1 - d^2) raw heat, which compresses to F' 0.93 at gain 0.3, under the
  // white cut (th0 0.97): alone it is never white. discK copies of each disc are splatted (same depth), so a moving head
  // keeps a white heart without any tail matter on it (discK 2: white inside ~0.6 of the disc radius).
  const discK = Math.max(1, Math.round(preset.discK ?? 1)), balls = dashBalls(scene), nb = balls.length;
  const dballs = Array.from({ length: nb * discK }, () => ({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, r: 0 }));
  const look = { ramp: SOUL_RAMP, bands: preset.bands, outline: preset.outline ?? -1, glowColor: preset.glowColor, glowK: 1, emberBig: preset.emberBig ?? 0, despeckle: !!preset.despeckle };
  const q0 = {}, q1 = {}, st = { splatMs: 0, finishMs: 0, paintMs: 0 };
  // perOrb (WP3b): one field per orb, each cut with its own outline and painted far -> near (head camera depth), so four tails
  // that overlap on screen stay four trails. The orb's own disc goes only into its own field.
  const perOrb = !!preset.perOrb && role !== "sim";
  const fields = perOrb ? [null, ...Array.from({ length: nb - 1 }, () => new FlameField3D({ x0: 0, y0: 0, w: W, h: H }))] : null;
  const oballs = perOrb ? Array.from({ length: nb }, () => Array.from({ length: nb * discK }, () => ({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, r: 0 }))) : null;
  const ord = [0, 1, 2, 3].slice(0, nb), depth = new Float64Array(nb), U = { x0: 0, y0: 0, x1: 0, y1: 0 }, UL = { x0: 0, y0: 0, x1: 0, y1: 0 };
  // shapeSpeed [lo, hi] (WP3b): the field's age-shape knobs (youngK, sizeAge, heatAge ...) weighted by the owner's speed when the
  // particle was born (smooth lo..hi, sim units/s), so gas shed in flight tapers into a trail while a standing flame keeps its
  // crown. The table is rebuilt per draw from orbAt (pure), on the 1/60 grid of ages.
  const shapeSpeed = role !== "sim" ? preset.shapeSpeed : null, shOpt = { owner: -1, shapeW: null, shapeNA: 0, shapeDT: DT };
  const sm = (a, b, x) => { const u = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return u * u * (3 - 2 * u); };
  const fillShape = (t, P) => {
    const NA = Math.ceil((P.life * 1.3) / DT) + 2;
    if (!shOpt.shapeW || shOpt.shapeNA !== NA) { shOpt.shapeW = new Float32Array(nb * NA); shOpt.shapeNA = NA; }
    // ages stand still in the hit-stop and the orbs' clock is warp(t): a particle of age a was born at orb clock warp(t) - a,
    // read back through the inverse warp (orbAt warps its argument itself)
    const Wt = shOpt.shapeW, tw = warp(t), unwarp = (x) => (x < T_FRZ ? x : x + FRZ);
    for (let i = 0; i < nb; i++) {
      const b = balls[i]; b.pos(unwarp(tw), q1);
      for (let a = 0; a < NA; a++) {
        b.pos(unwarp(tw - (a + 1) * DT), q0);
        Wt[i * NA + a] = sm(shapeSpeed[0], shapeSpeed[1], Math.hypot(q1.x - q0.x, q1.y - q0.y, q1.z - q0.z) / DT);
        q1.x = q0.x; q1.y = q0.y; q1.z = q0.z;
      }
    }
  };
  const uni = (A, r) => { if (!(r.x1 >= r.x0)) return; if (!(A.x1 >= A.x0)) { A.x0 = r.x0; A.y0 = r.y0; A.x1 = r.x1; A.y1 = r.y1; return; }
    if (r.x0 < A.x0) A.x0 = r.x0; if (r.y0 < A.y0) A.y0 = r.y0; if (r.x1 > A.x1) A.x1 = r.x1; if (r.y1 > A.y1) A.y1 = r.y1; };
  let frame = null;
  const api = {
    get flame() { return fl; },
    role,
    /** sim: whole 1/60 steps up to t, frozen in the hit-stop; a jump back (or a long one forward in "both") re-seeks. */
    advanceTo(t) {
      const sim = fl.sim; if (!sim) return api;
      if (t < sim.t - 1e-9 || (role === "both" && t - sim.t > reseekGap)) return api.seek(t);
      fl.advanceTo(t, frozenAt, maxCatchUp); return api;
    },
    /** reset and step from the scene's t0 to t with the hit-stop rule (the shared seek() knows no hit-stop). */
    seek(t) { const sim = fl.sim; if (!sim) return api; fl.reset(); sim.advanceTo(t, frozenAt, Infinity); return api; },
    snapshot(buf) { return fl.snapshot(buf); },
    reset() { fl.reset(); return api; },
    /** The painter's flame slot. front32 / light32: Uint32Array views (W x H). src: a snapshot (draw role) or omitted. */
    draw(front32, light32, cam, camPrev, t, src) {
      if (role === "sim") return null;
      if (role === "both" && !src) api.advanceTo(t);
      if (!frame || frame.color !== front32 || frame.light !== light32) frame = { w: W, h: H, ox: 0, oy: 0, color: front32, light: light32 };
      flameCam(cam, K_SIM, fcam);
      // makeBallFlame3D.draw, with the disc copies: the balls at t and 1/60 s earlier (the smear and the end-on direction)
      const field = fl.field, P = fl.params, s = src ?? fl.sim, a = clock();
      for (let i = 0; i < nb; i++) {
        const b = balls[i]; b.pos(t, q1); b.pos(t - DT, q0); const r = b.r(t);
        for (let c = 0; c < discK; c++) { const D = dballs[i + c * nb]; D.x = q1.x; D.y = q1.y; D.z = q1.z; D.px = q0.x; D.py = q0.y; D.pz = q0.z; D.r = r; }
      }
      if (shapeSpeed) fillShape(t, P);
      if (perOrb) {
        fields[0] = field;
        const unp = s instanceof ArrayBuffer ? FlameSim3D.unpack(s) : s;
        const cp = fcam.pos, cf = fcam.F;
        for (let i = 0; i < nb; i++) {
          const D = dballs[i]; depth[i] = (D.x - cp[0]) * cf[0] + (D.y - cp[1]) * cf[1] + (D.z - cp[2]) * cf[2];
          const ob = oballs[i];
          for (let j = 0; j < dballs.length; j++) { const A = dballs[j], B = ob[j]; B.x = A.x; B.y = A.y; B.z = A.z; B.px = A.px; B.py = A.py; B.pz = A.pz; B.r = j % nb === i ? A.r : 0; }
        }
        ord.sort((x, y) => depth[y] - depth[x]);   // far first
        let tS = 0, tF = 0, tP = 0;
        U.x0 = U.y0 = UL.x0 = UL.y0 = 0; U.x1 = U.y1 = UL.x1 = UL.y1 = -1;
        for (const i of ord) {
          const f0 = fields[i], c0 = clock();
          shOpt.owner = i; f0.splat3d(unp, fcam, P, oballs[i], shOpt);
          const c1 = clock(); f0.finish(P); const c2 = clock();
          f0.paint(frame, P, look); const c3 = clock();
          tS += c1 - c0; tF += c2 - c1; tP += c3 - c2;
          uni(U, f0.rectC); uni(UL, f0.rectL);
        }
        st.splatMs = tS; st.finishMs = tF; st.paintMs = tP;
        return { rectC: toRect(U, W, H), rectL: toRect(UL, W, H) };
      }
      shOpt.owner = -1; field.splat3d(s, fcam, P, dballs, shapeSpeed ? shOpt : null);
      const b1 = clock(); field.finish(P); const b2 = clock();
      field.paint(frame, P, look);
      st.splatMs = b1 - a; st.finishMs = b2 - b1; st.paintMs = clock() - b2;
      return { rectC: toRect(field.rectC, W, H), rectL: toRect(field.rectL, W, H) };
    },
    stats() { const s = fl.stats(); return { ...s, ...st, splatCapped: fl.field ? fl.field.splatCapped : 0 }; },
    dispose() { fl.dispose(); if (fields) for (let i = 1; i < fields.length; i++) fields[i].dispose(); },
  };
  return api;
}

export { DT };
