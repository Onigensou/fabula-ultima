// Oath orb lab: the ONE 3D scene everything is drawn from. Pure math, no drawing API (portable to the PIXI show).
//
// World: metres, y up. Four soul-fire orbs fly on 3D paths (dragon mouth -> long straight flight -> curve to four
// hero chests, braking to a stop). One perspective camera on a scripted path. Flame puffs, licks, embers and smoke
// are shed into the WORLD and left there. Speed specks are static points in the same world. Every screen position,
// size and direction comes from projecting through the one camera, so tails and streaks agree by construction.
//
// Usage: const S = createScene({ seed }); S.reset(); S.advance(dt); S.camAt(t, W, H, cam); S.project(cam, x, y, z, out)
//
// Options (every default = the lab as approved):
//   seed, cam5            as before
//   layout  { hang[4], chests[4], heroes[4], sizeK, cards }   replaces the lab's HANG column and buildLayout() (any key may be left out)
//           WP4 keys: exit[4] (each orb's off-frame-right point after launch), narrowFocal (camAt's narrow-screen focal rule)
//   t0      pre-roll: reset() starts the scene clock at t0 (e.g. -0.8); an orb is at its hang spot for tau < its launch
//   grow    (i, t) => k   multiplied into orbs[i].scale (the orb grows during a collapse)
//   sizeK   (i, t) => k   multiplies R_ORB in the emission (puff / lick sizes, spawn radius); also layout.sizeK
//   particles  false: skip the puff / lick / ember pool entirely (the hit-stop rule and the clock still run)
// Exposed: S.shakePx(t), S.sizeK(i, t), S.t0, S.hang

export const RAMP = [0xf6fff0, 0xe2ffc8, 0xb8ff9a, 0x7ef08a, 0x3fdc78, 0x24b866, 0x198f55, 0x126645, 0x0b4030]; // hot first
export const R_ORB = 0.35;               // orb radius, m
export const V_CRUISE = 34;              // m/s
export const T_END = 4.0;              // lab run length (show time 3.8 -> 7.8)
export const WAKE = 0.3;                 // share of the orb's velocity a fresh puff keeps (the wake)
export const WAKE_K = 5;                 // wake drag, 1/s (time constant 0.2 s)
export const BUOY = 5;                   // puff buoyancy, m/s^2
export const PUFF_RATE = [70, 220];      // puffs/s per orb [standing, at cruise]
export const DT = 1 / 120;               // fixed sim step

const CAP = 6000;                        // particle pool capacity
export const K_PUFF = 0, K_SMOKE = 1, K_LICK = 2, K_EMBER = 3;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// ---------- timeline (CAMERA PASS 5: eased start, smooth re-entry; pass 4: the catch-up follows the tails) ----------
// Lab time t = show time - T0 (in-game beat 3a "orbs hang" starts at 3.8 s). Beats in LAB time:
//   1 HOLD 0-T_GO: the launch view holds; the orbs shoot (0.5 + 0.06 i) and leave frame right.
//   2a CATCH-UP T_GO-T_A: the camera eases in after them the way they left: it pans right along their tails (the tail
//     puffs stay in frame while the heads are out) and trucks along the travel; the heads come back in from the
//     RIGHT and slide smoothly left (the camera gaining) on one arc, turning once into the lead. Yaw and pitch are
//     monotone quintics (no pan reversal), not aimed at the orbs (see CAM5).
//   2b LEAD T_A-T_SW: flies level with them a little ahead, looking back across; they drift slowly right.
//   3 SWING T_SW-end: the camera slows, the orbs pass it, and it swings round BEHIND them (yaw turns right, but
//     never faster than the orbs' own bearing sweeps), never crossing their line; the party comes in ahead; hits.
// Direction rule (2b + 3a, T_A -> T_BEHIND): every on-screen orb's screen-x velocity is >= 0 (yaw-table guard).
export const T0 = 3.8;
export const LAUNCH = 0.5, SHOOT_GAP = 0.06;
export const T_GO = 0.685, T_LEAD0 = 1.5, T_SW = 2.15, T_BEHIND = 2.8, T_CAM_END = 3.45;
export const T_A = 1.62;   // lane start and the start of the lead (2b); the direction guard starts here
export const PHASE = { hold: [0, T_GO], catch: [T_GO, T_A], lead: [T_A, T_SW], swing: [T_SW, T_BEHIND], arrive: [T_BEHIND, 4.0] };
export const TURN = [T_SW, T_BEHIND];    // measure window kept for the page's TURN label
export const T_FRZ = 3.2, FRZ = 0.06;    // hit-stop on the first hit only
export const HIT_W = [3.2, 3.29, 3.38, 3.47];           // hit times in scene (warped) time
export const HIT_T = HIT_W.map((h, i) => (i ? h + FRZ : h)); // ... in real time: 3.2, 3.35, 3.44, 3.53
export const HIT_FLASH = 1 / 30;         // hit frame length: 2 frames at 60 fps
export const warp = (t) => (t < T_FRZ ? t : t < T_FRZ + FRZ ? T_FRZ : t - FRZ);

// ---------- layout ----------
export const DRAGON_MOUTH = [0.35, 4.8, 0.5];        // the renderer's dragon faces +Z; head disc (0.15, 4.95, 0.05)
// launch view: beside the dragon on its +X side looking -X, so the dragon faces screen right (unchanged from pass 2)
const CAM_L = { pos: [8.0, 6.0, -2.1], yaw: -Math.PI / 2, pitch: 0, fov: 50 };
// final party view (pass 2's, fitted to the sketch's party): PF, fov 57, pitched 15 deg down
const PF = [14.8, 3.1, 81.6];
const CAM_F = { yaw: -15.2 * Math.PI / 180, pitch: -15 * Math.PI / 180, fov: 57 };
// heroes in the final camera's ground frame (x right, z forward, metres), fitted to sketch P[] feet + heights
const HERO_F = [[-5.24, 6.83], [-1.55, 5.42], [1.19, 4.26], [2.82, 3.38]];
// hang column beside the head (sketch screen 911,203 / 957,316 / 1004,429 / 1050,543 at 7.72 m)
const HANG = [[0.3, 7.57, 0.61], [0.3, 6.44, 1.07], [0.3, 5.31, 1.54], [0.3, 4.17, 2.0]];
// ORB PATHS: launch -> off frame right (E) -> straight on to lane start A at T_A (no dive) -> one STRAIGHT line
// A -> chest at a cruise speed, braking to V_ARR at the hit. Lane x sets the depth seen from the side camera (orb 3,
// owner on the right, flies nearest); lane y spreads them on screen.
const LANE_X = [3.0, 3.8, 4.6, 5.4], LANE_Y = [3.7, 3.0, 2.3, 1.6], T_S = 2.5, V_ARR = 16;
// LEAD camera, relative to the lane frame: SIDE metres off orb 3's lane toward +X, AHEAD metres ahead of the lane
// centroid, at height CAM_Y; it flies at V_CAM (slower than the orbs, so they drift right in frame).
const SIDE = 6.4, AHEAD = 2.0, CAM_Y = 4.6, V_CAM = 0.85, PITCH_LEAD = -9 * Math.PI / 180, FOV_LEAD = 58;
// CATCH-UP (2a, pass 5): the camera eases in from rest at T_GO (just after orb 3's launch at 0.68, so every head still
// leaves the frame right; acceleration starts at 0) and reaches pass 4's lead-track point at T_A (lead velocity, no
// acceleration) on two C2 quintic segments joined at a mid key (CAM5.tP): the plain quintic's own state there, moved
// dP metres / dV m/s / dAc m/s^2 along the travel. This gains earlier and brakes longer than one quintic, so the heads
// decelerate softly into the turn. From T_A on the camera path is pass 4's exactly (the lead track Pj -> Pl1 at T_SW).
// Yaw and pitch in the catch-up are NOT aimed at the orbs: each is a monotone quintic from the launch aim (rate and
// acceleration 0) to the lead table's aim, rate and acceleration at T_A; yaw goes through a mid key (yM degrees right
// of the launch yaw at tM, rate yMr deg/s). So the background pan never reverses and the heads' screen path comes only
// from smooth curves. Lead pitch = look pitch clamped to [pMin, 0] deg (pass 4: -9, which left the heads low at 61-65%
// of the frame height), handed back to pass 4's clamp over hb0 -> T_BEHIND, so the aim from T_BEHIND on is pass 4's (from 1.9, not T_SW: a pitch-up
// crammed into the swing pulls the streaks off the tails, swing p95 vs streaks 15.6 deg; from 1.9 it is 13.0).
// yA0 (deg): the yaw at T_A relative to the look. The guard holds whatever offset the yaw has at T_A through the lead
// and the swing (it only ever turns as fast as the bearings sweep), so this sets the aim from T_A to T_BEHIND. Pass 4's
// guard fade-in left the yaw 0.922 deg short of the look at T_A (fitted: aim identical to pass 4 from T_A on).
export const CAM5 = { tP: 0.93, dP: 0.5, dV: 6.5, dAc: -20, tM: 1.11, yM: 7, yMr: 18, pMin: -16, hb0: 1.9, yA0: -0.922 };
// the camera's look: it aims at the orbs' centroid minus LAG radians (so they sit a little left and drift right)
const SHAKE = [0.9, 1.8];
// swing key: the camera is still K3_BACK metres short of PF at T_K3, moving K3_V m/s, so the orbs are well ahead
// before orb 3's lane crosses the camera's line (z ~ 79): they cross IN FRONT of the lens, never beside it
const T_K3 = 3.0, K3_BACK = 9, K3_V = 16;   // px rumble: lead -> first hit (pass 2: 0.8 -> 3.2 at 54-113 rad/s)
const LAG0 = 0.3, LAG1 = 0.12, YAW_SAFE = 0.7, LANE_DZ = [-2.4, -0.8, 0.8, 2.4];

const V3 = (a) => [a[0], a[1], a[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
// cubic Hermite: position and velocity at u in [0,1] over duration T
function herm(p0, v0, p1, v1, T, u, out, vo) {
  const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const d00 = (6 * u2 - 6 * u) / T, d10 = 3 * u2 - 4 * u + 1, d01 = (-6 * u2 + 6 * u) / T, d11 = 3 * u2 - 2 * u;
  for (let k = 0; k < 3; k++) {
    out[k] = h00 * p0[k] + h10 * T * v0[k] + h01 * p1[k] + h11 * T * v1[k];
    if (vo) vo[k] = d00 * p0[k] + d10 * v0[k] + d01 * p1[k] + d11 * v1[k];
  }
}
// Hermite through a key list [[t, p, v], ...]; clamps to the ends
function hermKeys(L, t, out, vo) {
  if (t <= L[0][0]) { for (let k = 0; k < 3; k++) { out[k] = L[0][1][k]; if (vo) vo[k] = 0; } return; }
  for (let j = 0; j < L.length - 1; j++) { const A = L[j], B = L[j + 1]; if (t < B[0]) { herm(A[1], A[2], B[1], B[2], B[0] - A[0], (t - A[0]) / (B[0] - A[0]), out, vo); return; } }
  const Z = L[L.length - 1]; for (let k = 0; k < 3; k++) { out[k] = Z[1][k]; if (vo) vo[k] = Z[2][k]; }
}
const camBasis = (yaw, pitch) => { const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const F = [cp * sy, sp, cp * cy], R = [cy, 0, -sy]; return { F, R, U: [F[1] * R[2] - F[2] * R[1], F[2] * R[0] - F[0] * R[2], F[0] * R[1] - F[1] * R[0]] }; };
const focal = (fovDeg) => 360 / Math.tan(fovDeg * Math.PI / 360);   // in a 720-px-high frame
const smoother = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * u * (u * (6 * u - 15) + 10); };
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function buildLayout() {
  const B = camBasis(CAM_F.yaw, 0), heroes = [], chests = [], arr = [];
  for (let i = 0; i < 4; i++) {
    const [x, z] = HERO_F[i], h = [PF[0] + B.R[0] * x + B.F[0] * z, 0, PF[2] + B.R[2] * x + B.F[2] * z];
    const ch = [h[0], 1.3, h[2]], ad = norm3(sub(ch, PF));
    heroes.push(h); arr.push(ad);
    chests.push([ch[0] - ad[0] * 0.3, ch[1] - ad[1] * 0.3, ch[2] - ad[2] * 0.3]);   // just in front of the chest
  }
  return { heroes, chests, arr, PF, yawF: CAM_F.yaw, pitchF: CAM_F.pitch };
}

export function createScene(opts = {}) {
  const seed = opts.seed ?? 7, C5 = { ...CAM5, ...(opts.cam5 || {}) }, TG = C5.tGo ?? T_GO;   // opts.cam5: tuning overrides (measure --cam5)
  const L = opts.layout ? { ...buildLayout(), ...opts.layout } : buildLayout();
  const HG = L.hang || HANG, T_START = opts.t0 ?? 0, USE_PARTS = opts.particles !== false;
  // WP4 (oath-dash-fit.js): layout.exit[i] = orb i's "just off frame right" point (default: the lab's formula below);
  // layout.narrowFocal = the narrow-screen focal rule in camAt (f x min(1, (W/H) / (16/9)); default off)
  const EXIT = L.exit || null, NARROW = !!L.narrowFocal;
  const growK = opts.grow || null, SZ = opts.sizeK || (opts.layout && opts.layout.sizeK) || null;
  const sizeK = (i, t) => (SZ ? SZ(i, t) : 1);
  // ---- orb keys (scene time): pure world paths, independent of the camera ----
  // one COMMON cruise speed for all four in the lead (so they hold formation and sweep past the camera together);
  // the hit order is absorbed by each orb's own arrival speed (straight-line Hermite T_S -> hit)
  const lines = [0, 1, 2, 3].map((i) => { const C = L.chests[i], A = [LANE_X[i], LANE_Y[i], 5.4 + V_CRUISE * (T_A - LAUNCH - 0.2) + LANE_DZ[i]]; return { A, C, dist: len3(sub(C, A)) }; });
  const VC_ALL = (lines.reduce((s, l) => s + l.dist, 0) - HIT_W.reduce((s, h) => s + V_ARR / 2 * (h - T_S), 0)) / (4 * (T_S - T_A) + HIT_W.reduce((s, h) => s + (h - T_S) / 2, 0));
  const keys = [0, 1, 2, 3].map((i) => {
    const tL = LAUNCH + SHOOT_GAP * i, H0 = add(V3(HG[i]), [0, 0, -0.36]);
    const E = EXIT ? V3(EXIT[i]) : [HG[i][0] + 0.6 + 0.5 * i, HG[i][1] - 0.4, 5.4], tE = tL + 0.2;      // just off frame right
    const C = L.chests[i];
    // lane start A: on the straight line to the chest, z where a 34 m/s flight from E gets by T_A
    const A = lines[i].A, D = norm3(sub(C, A)), dist = lines[i].dist, Vc = VC_ALL;
    const Va = 2 * (dist - Vc * (T_S - T_A)) / (HIT_W[i] - T_S) - Vc;   // this orb's arrival speed
    const S = add(A, D, Vc * (T_S - T_A));
    // E -> A: straight on toward the lane start (pass 4: no dive under the camera)
    const vE = norm3(sub(A, E)).map((d) => d * V_CRUISE);
    return { tL, H0, C, D, Vc, list: [[tL, H0, [0, 0, 0]], [tE, E, vE], [T_A, A, D.map((d) => d * Vc)], [T_S, S, D.map((d) => d * Vc)], [HIT_W[i], V3(C), D.map((d) => d * Va)]], Va };
  });
  const paths = keys.map((k, i) => ({ tArrive: HIT_T[i], tHitW: HIT_W[i] }));
  const tmpP = [0, 0, 0], tmpV = [0, 0, 0];
  function orbTau(i, tau, out, vo) { hermKeys(keys[i].list, tau, out, vo); }

  // orb state at real time t
  function orbAt(i, t, o) {
    const tau = warp(t), K = keys[i];
    const g = growK ? growK(i, t) : 1;
    o.scale = g; o.gone = false;
    if (tau < K.tL) {
      const w = smooth(0, K.tL, tau);
      o.x = HG[i][0]; o.y = HG[i][1] + 0.05 * Math.sin(t * 9 + i * 1.7); o.z = HG[i][2] - 0.36 * w;
      o.vx = 0; o.vy = 0; o.vz = 0;
    } else if (tau >= HIT_W[i]) {
      const C = K.C; o.x = C[0]; o.y = C[1]; o.z = C[2]; o.vx = o.vy = o.vz = 0;
      o.scale = g * Math.max(0, 1 - (tau - HIT_W[i]) / 0.3); o.gone = o.scale <= 0;    // absorbed into the owner
    } else {
      orbTau(i, tau, tmpP, tmpV);
      o.x = tmpP[0]; o.y = tmpP[1]; o.z = tmpP[2]; o.vx = tmpV[0]; o.vy = tmpV[1]; o.vz = tmpV[2];
    }
    o.speed = Math.hypot(o.vx, o.vy, o.vz);
    o.arrived = tau >= HIT_W[i];
    return o;
  }
  const orbs = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, arrived: false, scale: 1, gone: false }));
  const orbPrev = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, arrived: false, scale: 1, gone: false }));

  // ---- camera path (scene time): built from the orb lanes ----
  // lane frame: mean lane direction (xz), centroid of the four lanes at T_LEAD0
  const cen = (tau) => { const c = [0, 0, 0], q = [0, 0, 0]; for (let i = 0; i < 4; i++) { orbTau(i, tau, q); c[0] += q[0] / 4; c[1] += q[1] / 4; c[2] += q[2] / 4; } return c; };
  const Dm = norm3([keys.reduce((s, k) => s + k.D[0], 0), 0, keys.reduce((s, k) => s + k.D[2], 0)]);
  const Nm = [Dm[2], 0, -Dm[0]];                         // +X-side normal of the travel
  const Vm = keys.reduce((s, k) => s + k.Vc, 0) / 4, Vcam = Vm * V_CAM;
  const c0 = cen(T_LEAD0), q3 = [0, 0, 0]; orbTau(3, T_LEAD0, q3);
  const side0 = (q3[0] - c0[0]) * Nm[0] + (q3[2] - c0[2]) * Nm[2];   // orb 3's lateral offset from the centroid
  const Pl0 = add(add([c0[0], CAM_Y, c0[2]], Nm, side0 + SIDE), Dm, AHEAD), Vl = Dm.map((d) => d * Vcam);
  const Pl1 = add(Pl0, Vl, T_SW - T_LEAD0);
  // pass 5: catch-up from the launch spot at rest onto pass 4's lead track (Pj, Vl) at T_A; from T_A on, pass 4's path
  const Pc0 = V3(CAM_L.pos), Pj = add(Pl0, Vl, T_A - T_LEAD0), Vj = Vl, Z3 = [0, 0, 0];
  function quintSeg(t0, t1, P0, V0, P1, V1, tau, p, v, A0 = Z3, A1 = Z3, ao) {   // quintic Hermite (end accelerations A0, A1)
    const T = t1 - t0, u = (tau - t0) / T, u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u, TT = T * T;
    const h5 = 10 * u3 - 15 * u4 + 6 * u5, h1 = u - 6 * u3 + 8 * u4 - 3 * u5, h4 = -4 * u3 + 7 * u4 - 3 * u5, h2 = 0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5, h3 = 0.5 * u3 - u4 + 0.5 * u5;
    const d5 = (30 * u2 - 60 * u3 + 30 * u4) / T, d1 = 1 - 18 * u2 + 32 * u3 - 15 * u4, d4 = -12 * u2 + 28 * u3 - 15 * u4, d2 = (u - 4.5 * u2 + 6 * u3 - 2.5 * u4) * T, d3 = (1.5 * u2 - 4 * u3 + 2.5 * u4) * T;
    const e5 = (60 * u - 180 * u2 + 120 * u3) / TT, e1 = (-36 * u + 96 * u2 - 60 * u3) / T, e4 = (-24 * u + 84 * u2 - 60 * u3) / T, e2 = 1 - 9 * u + 18 * u2 - 10 * u3, e3 = 3 * u - 12 * u2 + 10 * u3;
    for (let k = 0; k < 3; k++) {
      p[k] = P0[k] + (P1[k] - P0[k]) * h5 + V0[k] * T * h1 + V1[k] * T * h4 + A0[k] * TT * h2 + A1[k] * TT * h3;
      v[k] = (P1[k] - P0[k]) * d5 + V0[k] * d1 + V1[k] * d4 + A0[k] * d2 + A1[k] * d3;
      if (ao) ao[k] = (P1[k] - P0[k]) * e5 + V0[k] * e1 + V1[k] * e4 + A0[k] * e2 + A1[k] * e3;
    }
  }
  // optional mid key on the catch-up (CAM5.tP): the plain quintic's own state there, shifted dP metres and dV m/s
  // along the travel (lets the truck gain earlier and brake longer, for a lower peak speed and a softer brake)
  const midP = C5.tP > TG && C5.tP < T_A, PM = [0, 0, 0], VM = [0, 0, 0], AM = [0, 0, 0];
  if (midP) { quintSeg(TG, T_A, Pc0, Z3, Pj, Vj, C5.tP, PM, VM, Z3, Z3, AM); for (let k = 0; k < 3; k++) { PM[k] += Dm[k] * C5.dP; VM[k] += Dm[k] * C5.dV; AM[k] += Dm[k] * C5.dAc; } }
  const dF = norm3(sub(PF, Pl1)), P3 = add(PF, dF, -K3_BACK), V3k = dF.map((d) => d * K3_V);
  const camKeys = [[T_A, Pj, Vl], [T_SW, Pl1, Vl], [T_K3, P3, V3k], [T_CAM_END, V3(PF), [0, 0, 0]]];   // pass 4's
  function camPos(tau, p, v) {
    if (tau <= TG) { for (let k = 0; k < 3; k++) { p[k] = Pc0[k]; v[k] = 0; } return; }
    if (tau < T_A) { if (!midP) quintSeg(TG, T_A, Pc0, Z3, Pj, Vj, tau, p, v); else if (tau < C5.tP) quintSeg(TG, C5.tP, Pc0, Z3, PM, VM, tau, p, v, Z3, AM); else quintSeg(C5.tP, T_A, PM, VM, Pj, Vj, tau, p, v, AM, Z3); return; }
    hermKeys(camKeys, tau, p, v); if (tau >= T_CAM_END) { v[0] = v[1] = v[2] = 0; }
  }
  // Yaw is a TABLE built once (scene is seekable, so the camera stays a pure function of time). Wanted yaw: look at
  // the orbs' centroid, LAG radians AHEAD of it (they sit left of centre, room ahead on the right). In the catch-up
  // (before T_A) the table IS the wanted yaw. From T_A to T_BEHIND the table never turns right faster than any
  // on-screen orb's own bearing sweeps, so no orb is seen moving left. After T_BEHIND it eases into the party view.
  const cp_ = [0, 0, 0], cv_ = [0, 0, 0], q_ = [0, 0, 0];
  function lookAt(tau) {
    camPos(tau, cp_, cv_); const c = cen(Math.min(tau, HIT_W[0] - 0.02));
    const dx = c[0] - cp_[0], dy = c[1] - cp_[1], dz = c[2] - cp_[2];
    return [Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz))];
  }
  // the lead aim (used from T_A on; the catch-up aim is the monotone quintic built in the table below)
  function wantAim(tau) {
    if (tau < TG) return [CAM_L.yaw, CAM_L.pitch, CAM_L.fov];
    const [ly, lp] = lookAt(tau), lag = lerp(LAG0, LAG1, smoother(T_LEAD0, T_BEHIND, tau));   // pass 4's lead lag
    const wl = smoother(TG, T_LEAD0, tau), hb = smoother(C5.hb0, T_BEHIND, tau);   // hb: hand back to pass 4's pitch
    const p5 = Math.max(C5.pMin * Math.PI / 180, Math.min(0, lp)), p4 = Math.max(PITCH_LEAD, Math.min(0, lp));
    return [ly + lag, lerp(p5, p4, hb) * wl, lerp(CAM_L.fov, FOV_LEAD, wl)];
  }
  // scalar quintic Hermite with end acceleration (position, rate, acceleration at both ends)
  function q5(p0, v0, a0, p1, v1, a1, T, u) {
    const u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u;
    return p0 * (1 - 10 * u3 + 15 * u4 - 6 * u5) + v0 * T * (u - 6 * u3 + 8 * u4 - 3 * u5) + a0 * T * T * (0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5) +
      a1 * T * T * (0.5 * u3 - u4 + 0.5 * u5) + v1 * T * (-4 * u3 + 7 * u4 - 3 * u5) + p1 * (10 * u3 - 15 * u4 + 6 * u5);
  }
  const brg = (i, tau) => { orbTau(i, tau, q_); camPos(tau, cp_, cv_); return Math.atan2(q_[0] - cp_[0], q_[2] - cp_[2]); };
  const onScreen = (i, tau, yaw, pitch, fov) => {   // head (+ a flame margin) inside the frame?
    orbTau(i, tau, q_); camPos(tau, cp_, cv_);
    const B = camBasis(yaw, pitch), d = [q_[0] - cp_[0], q_[1] - cp_[1], q_[2] - cp_[2]];
    const z = d[0] * B.F[0] + d[1] * B.F[1] + d[2] * B.F[2]; if (z < 0.25) return false;
    const f = focal(fov), x = 640 + f * (d[0] * B.R[0] + d[2] * B.R[2]) / z, y = 360 - f * (d[0] * B.U[0] + d[1] * B.U[1] + d[2] * B.U[2]) / z, m = 3 * R_ORB * f / z + 40;
    return x > -m && x < 1280 + m && y > -m && y < 720 + m;
  };
  const YT_DT = 1 / 240, YT_N = Math.ceil((T_END + 0.1) / YT_DT) + 1, YT = new Float64Array(YT_N), PT = new Float64Array(YT_N), FT = new Float64Array(YT_N);
  {
    // lead + swing + arrive from T_A (the guard is full from T_A); the catch-up part is filled in afterwards
    const nA = Math.round(T_A / YT_DT), nG = Math.round(TG / YT_DT);
    let yaw = wantAim(T_A)[0] + C5.yA0 * Math.PI / 180, step = 0, stepB = null;
    for (let n = nA; n < YT_N; n++) {
      const tau = n * YT_DT, [wy, wp, wf] = wantAim(tau), y0 = yaw;
      if (n === nA) { /* start value set above */ }
      else if (tau < T_BEHIND) {
        let lim = Infinity;
        for (let i = 0; i < 4; i++) if (tau < HIT_W[i] && tau > keys[i].tL && onScreen(i, tau, yaw, wp, wf)) lim = Math.min(lim, wrapA(brg(i, tau) - brg(i, tau - YT_DT)) * YAW_SAFE);
        const want = wrapA(wy - yaw);
        yaw += want - Math.max(0, want - lim);
      } else {
        // keep easing toward the look; the guarded rate at T_BEHIND hands over to the ease over 0.15 s (no rate step)
        stepB ??= step;
        yaw += lerp(stepB, wrapA(wy - yaw) * Math.min(1, YT_DT * 2.5), smoother(T_BEHIND, T_BEHIND + 0.15, tau));
      }
      if (n > nA) step = yaw - y0;
      YT[n] = yaw; PT[n] = wp; FT[n] = wf;
    }
    // catch-up: yaw and pitch as monotone quintics from the launch aim (at rest) to the table's aim, rate and
    // acceleration at T_A (taken over 4-sample differences so the guard's step noise does not leak in)
    const h = 4 * YT_DT, rate = (A, n) => (A[n + 4] - A[n]) / h, accl = (A, n) => (A[n + 8] - 2 * A[n + 4] + A[n]) / (h * h);
    const yA = YT[nA], yAr = rate(YT, nA), yAa = accl(YT, nA), pA = PT[nA], pAr = rate(PT, nA), pAa = accl(PT, nA);
    const y0 = CAM_L.yaw, yM = y0 + C5.yM * Math.PI / 180, yMr = C5.yMr * Math.PI / 180, mid = C5.tM > TG && C5.tM < T_A;
    for (let n = 0; n < nA; n++) {
      const tau = n * YT_DT;
      FT[n] = wantAim(tau)[2];
      if (n <= nG) { YT[n] = y0; PT[n] = CAM_L.pitch; continue; }
      PT[n] = q5(CAM_L.pitch, 0, 0, pA, pAr, pAa, T_A - TG, (tau - TG) / (T_A - TG));
      YT[n] = !mid ? q5(y0, 0, 0, yA, yAr, yAa, T_A - TG, (tau - TG) / (T_A - TG))
        : tau < C5.tM ? q5(y0, 0, 0, yM, yMr, 0, C5.tM - TG, (tau - TG) / (C5.tM - TG))
        : q5(yM, yMr, 0, yA, yAr, yAa, T_A - C5.tM, (tau - C5.tM) / (T_A - C5.tM));
    }
  }
  function camAim(tau) {
    const x = Math.min(YT_N - 1.001, Math.max(0, tau / YT_DT)), n = Math.floor(x), u = x - n;
    let yaw = lerp(YT[n], YT[n + 1], u), pitch = lerp(PT[n], PT[n + 1], u), fov = lerp(FT[n], FT[n + 1], u);
    const wf = smoother(T_BEHIND, T_CAM_END, tau);   // into the party framing
    yaw = yaw + wrapA(CAM_F.yaw - yaw) * wf; pitch = lerp(pitch, CAM_F.pitch, wf); fov = lerp(fov, CAM_F.fov, wf);
    return [yaw, pitch, fov];
  }

  // ---------- camera ----------
  // shake (sketch): a 0.8 -> 3.2 px rumble from the speed field to the first hit, plus a 6 px kick per hit (decays in
  // ~0.14 s). Applied as a tiny rotation (px / focal), so streaks and tails see the same camera.
  function shakePx(t) {
    const amp = SHAKE[0] + (SHAKE[1] - SHAKE[0]) * smooth(T_LEAD0, T_FRZ, t) * (t >= T_LEAD0 - 0.1 && t < T_FRZ ? 1 : 0) * smooth(T_LEAD0 - 0.1, T_LEAD0 + 0.1, t);
    let sx = amp * (Math.sin(t * 23.1) + 0.5 * Math.sin(t * 37.3 + 1.3)) / 1.5, sy = amp * (Math.sin(t * 19.7 + 2) + 0.5 * Math.cos(t * 41.9)) / 1.5;   // pass 3: slow, slight
    for (let i = 0; i < 4; i++) { const a = t - HIT_T[i]; if (a >= 0 && a < 0.14) { const kk = 6 * Math.exp(-a * 30), an = i * 2.1 + 0.7; sx += Math.cos(an) * kk; sy += Math.sin(an) * kk; } }
    return [sx, sy];
  }
  // camera at real time t, for a W x H screen (in whatever pixel unit the caller draws in)
  function camAt(t, W, H, out = {}, shake = true) {   // shake false: the camera path alone (measure.mjs smoothness checks)
    const tau = warp(t); camPos(tau, cp_, cv_); let [yaw, pitch, fov] = camAim(tau);
    const f720 = focal(fov), [sx, sy] = shake ? shakePx(t) : [0, 0];
    yaw += Math.atan(sx / f720); pitch += Math.atan(sy / f720);
    out.x = cp_[0]; out.y = cp_[1]; out.z = cp_[2]; out.yaw = yaw; out.pitch = pitch; out.fov = fov * Math.PI / 180;
    const B = camBasis(yaw, pitch);
    out.fx_ = B.F[0]; out.fy_ = B.F[1]; out.fz_ = B.F[2];
    out.rx = B.R[0]; out.ry = 0; out.rz = B.R[2];
    out.ux = B.U[0]; out.uy = B.U[1]; out.uz = B.U[2];
    out.W = W; out.H = H; out.f = (H / 2) / Math.tan(out.fov / 2); out.t = t;
    if (NARROW) out.f *= Math.min(1, (W / H) / (16 / 9));   // narrow screens: never a narrower horizontal view than the lab's 16:9
    return out;
  }
  // hit frame: which orb's hit frame is showing at real time t (or -1), and its age
  function hitFrame(t) { for (let i = 0; i < 4; i++) { const a = t - HIT_T[i]; if (a >= 0 && a < HIT_FLASH) return { i, age: a, k: a / HIT_FLASH }; } return null; }
  // project a world point; returns false when behind the near plane. out: x, y (screen), d (depth), s (px per metre)
  function project(cam, x, y, z, out) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const d = dx * cam.fx_ + dy * cam.fy_ + dz * cam.fz_;
    out.d = d;
    if (d < 0.25) return false;
    const s = cam.f / d;
    out.x = cam.W / 2 + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * s;
    out.y = cam.H / 2 - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * s;
    out.s = s;
    return true;
  }

  // ---------- particles (SoA pool, fixed capacity) ----------
  const P = {
    x: new Float32Array(CAP), y: new Float32Array(CAP), z: new Float32Array(CAP),
    vx: new Float32Array(CAP), vy: new Float32Array(CAP), vz: new Float32Array(CAP),
    age: new Float32Array(CAP), life: new Float32Array(CAP), size: new Float32Array(CAP), frac: new Float32Array(CAP),
    sl: new Float32Array(CAP), ph: new Float32Array(CAP),
    kind: new Uint8Array(CAP), orb: new Uint8Array(CAP), smokes: new Uint8Array(CAP), alive: new Uint8Array(CAP),
    cap: CAP, hi: 0,
  };
  let free = new Int32Array(CAP), nFree = 0, R = mulberry(seed);
  const acc = new Float64Array(16);
  let hitDone = [false, false, false, false];
  function alloc() {
    if (nFree > 0) return free[--nFree];
    if (P.hi < CAP) return P.hi++;
    return -1;
  }
  function kill(k) { P.alive[k] = 0; free[nFree++] = k; }
  function spawn(kind, orb, x, y, z, vx, vy, vz, life, size) {
    const k = alloc(); if (k < 0) return -1;
    P.x[k] = x; P.y[k] = y; P.z[k] = z; P.vx[k] = vx; P.vy[k] = vy; P.vz[k] = vz;
    P.age[k] = 0; P.life[k] = life; P.size[k] = size; P.frac[k] = R(); P.ph[k] = R() * 6.28;
    P.kind[k] = kind; P.orb[k] = orb; P.smokes[k] = 0; P.sl[k] = 0; P.alive[k] = 1;
    return k;
  }
  const rs = () => R() * 2 - 1;

  // static speck field: a corridor of dust in the air + specks on the ground plane
  const NS_AIR = 5800, NS_GND = 3100, NS = NS_AIR + NS_GND;   // pass 2: field widened to the new route, same density
  const specks = new Float32Array(NS * 3);
  {
    const r2 = mulberry(seed + 99);
    for (let k = 0; k < NS; k++) {
      const gnd = k >= NS_AIR;
      specks[k * 3] = -25 + r2() * 70;
      specks[k * 3 + 1] = gnd ? 0 : 0.3 + r2() * r2() * 13;
      specks[k * 3 + 2] = -14 + r2() * 164;
    }
  }

  const S = {
    t: 0, paths, layout: L, orbs, particles: P, specks, NS, NS_AIR,
    camAt, project, orbAt, hitFrame, warp, shakePx, sizeK, t0: T_START, hang: HG,
    reset() {
      S.t = T_START; P.alive.fill(0); P.hi = 0; nFree = 0; R = mulberry(seed); acc.fill(0); hitDone = [false, false, false, false];
      for (let i = 0; i < 4; i++) orbAt(i, T_START, orbs[i]);
    },
    advance(dt) { let n = Math.max(1, Math.round(dt / DT)); while (n--) step(DT); },
    seek(t) { S.reset(); while (S.t < t - 1e-9) step(Math.min(DT, t - S.t)); },
    // relative air flow at orb i on screen (px/s): where the air at the head goes relative to the head. Plus the
    // ABSOLUTE screen flow of a static speck at the head's position (what the streaks show), over dt.
    flowAt(i, cam, camPrev, out, dt = 1 / 60) {
      const o = orbs[i], a = {}, b = {}, c = {};
      project(cam, o.x, o.y, o.z, a);
      project(cam, o.x - o.vx * 0.01, o.y - o.vy * 0.01, o.z - o.vz * 0.01, b);
      out.rx = (b.x - a.x) / 0.01; out.ry = (b.y - a.y) / 0.01;               // relative air flow
      project(camPrev, o.x, o.y, o.z, c);
      out.ax = (a.x - c.x) / dt; out.ay = (a.y - c.y) / dt;                   // static-speck flow (absolute)
      out.hx = a.x; out.hy = a.y; out.s = a.s; out.d = a.d;
      return out;
    },
  };

  function step(dt) {
    const t0 = S.t, t1 = t0 + dt;
    for (let i = 0; i < 4; i++) { orbAt(i, t0, orbPrev[i]); orbAt(i, t1, orbs[i]); }
    if (t0 >= T_FRZ - 1e-9 && t0 < T_FRZ + FRZ - 1e-9) { S.t = t1; return; }   // hit-stop: nothing moves
    if (!USE_PARTS) { S.t = t1; return; }
    // ---- emit ----
    for (let i = 0; i < 4; i++) {
      const o = orbs[i], q = orbPrev[i], spd = o.speed / V_CRUISE, RO = R_ORB * sizeK(i, t1);
      const rate = lerp(PUFF_RATE[0], PUFF_RATE[1], Math.min(1, spd)) * o.scale;   // absorbed orbs stop burning
      acc[i] += rate * dt;
      while (acc[i] >= 1) {
        acc[i] -= 1;
        const f = R(), x = lerp(q.x, o.x, f), y = lerp(q.y, o.y, f), z = lerp(q.z, o.z, f), r = RO * 0.4;
        const k = spawn(K_PUFF, i, x + rs() * r, y + rs() * r, z + rs() * r,
          o.vx * WAKE + rs() * 0.3, o.vy * WAKE + rs() * 0.3 + 0.3, o.vz * WAKE + rs() * 0.3,
          0.22 + R() * 0.33, RO * (0.2 + R() * 0.22) * (1 + 0.9 * Math.max(0, 1 - spd * 3)));   // a slow orb burns taller
        if (k >= 0) { P.age[k] = (1 - f) * dt; P.smokes[k] = R() < 0.5 ? 1 : 0; P.sl[k] = 0.4 + R() * 0.45; }
      }
      // licks peeling back off the head's skin
      acc[4 + i] += 34 * dt * o.scale;
      while (acc[4 + i] >= 1) {
        acc[4 + i] -= 1;
        let nx = rs(), ny = rs(), nz = rs(); const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        spawn(K_LICK, i, o.x + nx * RO * 0.85, o.y + ny * RO * 0.85, o.z + nz * RO * 0.85,
          o.vx * 0.72 + nx * 1.4, o.vy * 0.72 + ny * 1.4 + 0.6, o.vz * 0.72 + nz * 1.4, 0.07 + R() * 0.09, RO * (0.16 + R() * 0.12));
      }
      // embers
      acc[8 + i] += 16 * dt * o.scale;
      while (acc[8 + i] >= 1) {
        acc[8 + i] -= 1;
        spawn(K_EMBER, i, o.x + rs() * 0.15, o.y + rs() * 0.15, o.z + rs() * 0.15,
          o.vx * 0.4 + rs() * 2.2, o.vy * 0.4 + R() * 1.6, o.vz * 0.4 + rs() * 2.2, 0.4 + R() * 0.6, 1);
      }
      // the hit: a burst of puffs and embers where it stops
      if (!hitDone[i] && t1 >= paths[i].tArrive) {
        hitDone[i] = true;
        for (let n = 0; n < 22; n++) {
          let nx = rs(), ny = rs() * 0.7 + 0.25, nz = rs(); const nl = Math.hypot(nx, ny, nz) || 1;
          const sp = 1.6 + R() * 2.4;
          const k = spawn(K_PUFF, i, o.x, o.y, o.z, nx / nl * sp, ny / nl * sp, nz / nl * sp, 0.25 + R() * 0.3, RO * (0.3 + R() * 0.3));
          if (k >= 0) { P.smokes[k] = R() < 0.6 ? 1 : 0; P.sl[k] = 0.5 + R() * 0.5; P.frac[k] *= 0.4; }
        }
        for (let n = 0; n < 10; n++) spawn(K_EMBER, i, o.x, o.y, o.z, rs() * 4, R() * 4, rs() * 4, 0.5 + R() * 0.5, 1);
      }
    }
    // ---- integrate ----
    const wind = 0.25 * Math.sin(t1 * 0.7);
    for (let k = 0; k < P.hi; k++) {
      if (!P.alive[k]) continue;
      P.age[k] += dt;
      const kd = P.kind[k];
      if (kd === K_PUFF && P.age[k] > P.life[k]) {
        if (!P.smokes[k]) { kill(k); continue; }
        P.kind[k] = K_SMOKE; P.age[k] = 0; P.life[k] = P.sl[k];
      } else if (P.age[k] > P.life[k]) { kill(k); continue; }
      const kk = P.kind[k];
      // drag toward still air (+ slow wind), buoyancy up
      const [drag, buoy] = kk === K_PUFF ? [WAKE_K, BUOY] : kk === K_SMOKE ? [1.6, 1.2] : kk === K_LICK ? [9, 1.5] : [2.2, 0.6];
      const e = Math.exp(-drag * dt);
      P.vx[k] = wind + (P.vx[k] - wind) * e; P.vy[k] = P.vy[k] * e + buoy * dt; P.vz[k] *= e;
      P.x[k] += P.vx[k] * dt; P.y[k] += P.vy[k] * dt; P.z[k] += P.vz[k] * dt;
    }
    S.t = t1;
  }

  S.reset();
  return S;
}

// WP4: the fixed cameras and the lane timing, read by oath-dash-fit.js (exported only; nothing here changed)
export { CAM_L, PF, CAM_F, HANG, T_S, camBasis, buildLayout };
