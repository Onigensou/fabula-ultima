// Oath dash fit: the show's REAL geometry -> the orb scene's layout (oath-orb-scene.js createScene options).
// WP4 of tools/handoffs/oath-dash-flame-plan.md (= the old plan's WP3, "Fitting, in short"). Pure math: no DOM, no Foundry.
//
// All fitting happens in LAB screen space (the scene's camera, W x H screen px). When geo.dir === -1 (party left of the
// dragon) every input x is mirrored (x -> W - x) and the dash is drawn mirrored (the host flips its layers and maps back
// with fromLab). Inputs (geo = the show's this.geo, screen px):
//   { W, H, dir, dragon: rect, heroes: [{ rect, chest, mirror }] (the PARTY SHOT), frags: [{ rect, real }] (at 3.0 s) }
// The heroes must be where the party shot draws them (the card fills the screen at camera rest), the frags where they
// stand when the collapse starts (3.0 s). The caller merges the two moments into one geo.
//
// What is fitted to what:
//   launch camera  CAM_L kept (8, 6, -2.1; yaw -90, pitch 0, fov 50); only f is fitted to the screen (narrow rule below)
//   hang i         the CAM_L ray through the real orb's screen spot (fragment rect bottom-centre - 0.55 fragH), at depth 7.7 m;
//                  drawn at the real orb radius 0.13 fragH: sizeK = R0 / (R_ORB f / 7.7)
//   exit i         the lab's (hang + (0.6 + 0.5 i, -0.4, .)) with z pushed out until it is off frame right on wide screens
//   dragon card    the plane perpendicular to CAM_L at depth 8.2 m that fills the launch frame
//   party card     the vertical plane through the total-least-squares line of the four hero feet, back-projected onto the
//                  lab ground (y 0) through the lab's FINAL camera (PF, CAM_F); its yaw clamped to +-30 deg of the final view
//   chest i        final-camera ray through the real chest (rect.y + 0.42 rect.h) meets the party plane
//   arrival size   radius = 1/8 of the owner's drawn height: sizeK = 0.125 rect.h / (R_ORB f / depth_i), eased from the hang
//                  value over [launch_i, T_S] (scene time)
//   grow           the show's own orb growth (oath-fx.js #fieldOrbsOverDragon: ease(clamp(prog(t, 3.0, 3.4) x 1.15)))
//   narrow screens f = H/2 / tan(fov/2) x min(1, (W/H) / (16/9)) (layout.narrowFocal; the scene's camAt applies it too)
//
// Usage:
//   const fit = fitDash(geo);
//   const scene = createScene({ ...fit.sceneOpts, seed, particles: false });   // = { layout, grow, t0: -0.8 }
//   fit.cardPoint("party", xReal, yReal) -> [x, y, z]            world point of a real-screen point on a card
//   fit.cardMap(cam, "party", xReal, yReal, out?) -> { x, y, d, s } | null   that point seen through a scene camera (real side,
//                                                                in the camera's own px: screen or dash buffer)
//   fit.toLab(x) / fit.fromLab(x)                                mirror helpers (x only; y is never mirrored)
import { R_ORB, LAUNCH, SHOOT_GAP, CAM_L, PF, CAM_F, HANG, T_S, camBasis, buildLayout, warp } from "./oath-orb-scene.js";

export const FIT = Object.freeze({
  hangDepth: 7.7,       // m, the lab's hang depth from CAM_L
  cardDepth: 8.2,       // m, the dragon card from CAM_L
  orbR: 0.13,           // real orb radius / fragment height (oath-fx.js R0)
  orbChest: 0.55,       // real orb centre above the fragment's feet / fragment height (oath-fx.js chest)
  heroChest: 0.42,      // hero chest below the rect top / rect height (nidhogg-oath-show.js #geo)
  arriveH: 0.125,       // arrival radius / owner's drawn height (the lab's 0.35 m on 2.75 m)
  // Cap on the arrival radius, as a fraction of the screen height: the largest arrival radius of the lab's own default scene
  // (orb 3: R_ORB 0.35 m at 3.495 m from the final camera = 66.4 px at H 720 = 0.0922 H). A big near token (Zarg, 1/8 of 566 px)
  // made a 71 px-radius pale orb and pushed the arrive-window draw cost to 19 ms p95. Hang size and the easing are untouched.
  arriveMaxH: 0.0922,
  yawClamp: 30,         // deg, the party plane's yaw from the final view
  exitMargin: 0.24,     // x H (scaled like f): how far right of the frame the exit point sits (the lab's orb 0 at 16:9: 0.244)
  t0: -0.8,             // scene pre-roll: show 3.0 s (the collapse) = scene -0.8
  aspect: 16 / 9,
});

const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addk = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The narrow-screen focal rule (the same arithmetic as oath-orb-scene camAt with layout.narrowFocal). fov in degrees. */
export function dashFocal(W, H, fovDeg) {
  const fov = fovDeg * Math.PI / 180;
  return (H / 2) / Math.tan(fov / 2) * Math.min(1, (W / H) / FIT.aspect);
}

/** A fixed camera { pos, F, R, U, f, W, H }: ray(x, y) through a lab-screen point, project(p). */
export function fixedCam(pos, yaw, pitch, fovDeg, W, H) {
  const B = camBasis(yaw, pitch), f = dashFocal(W, H, fovDeg);
  return {
    pos: [pos[0], pos[1], pos[2]], F: B.F, R: B.R, U: B.U, f, W, H,
    ray(x, y) { const a = (x - W / 2) / f, b = (H / 2 - y) / f; return [B.F[0] + B.R[0] * a + B.U[0] * b, B.F[1] + B.R[1] * a + B.U[1] * b, B.F[2] + B.R[2] * a + B.U[2] * b]; },
    project(p) { const d = sub(p, this.pos), z = dot(d, B.F); return { x: W / 2 + dot(d, B.R) * f / z, y: H / 2 - dot(d, B.U) * f / z, d: z, s: f / z }; },
  };
}

/** Ray from cam through (x, y) meets the plane { p, n }: the world point (null when parallel or behind). */
function hitPlane(cam, x, y, pl) {
  const r = cam.ray(x, y), den = dot(r, pl.n);
  if (Math.abs(den) < 1e-9) return null;
  const k = dot(sub(pl.p, cam.pos), pl.n) / den;
  return k > 0 ? addk(cam.pos, r, k) : null;
}

/**
 * geo -> the fit. opts: { yawClamp (deg), t0 } overrides.
 * Returns {
 *   layout:   { hang[4], chests[4], heroes[4], exit[4], arr[4], sizeK(i, t), cards: { dragon, party }, narrowFocal: true },
 *   grow(i, t), sizeK(i, t), sceneOpts: { layout, grow, t0 },
 *   W, H, mirror, toLab(x), fromLab(x), cardPoint(card, xReal, yReal), cardMap(cam, card, xReal, yReal, out),
 *   launchCam, finalCam (fixedCam objects, lab screen), info: { ... numbers for the handoff / rig } }
 * A card is { p, n (toward its camera), quad: [TL, TR, BR, BL] world points of the REAL screen corners, cam: "launch" | "final" }.
 */
export function fitDash(geo, opts = {}) {
  const W = geo.W, H = geo.H, mirror = geo.dir === -1, t0 = opts.t0 ?? FIT.t0, clampDeg = opts.yawClamp ?? FIT.yawClamp;
  const toLab = (x) => (mirror ? W - x : x), fromLab = toLab;
  const camL = fixedCam(CAM_L.pos, CAM_L.yaw, CAM_L.pitch, CAM_L.fov, W, H);
  const camF = fixedCam(PF, CAM_F.yaw, CAM_F.pitch, CAM_F.fov, W, H);
  const lab = buildLayout(), info = { W, H, mirror, fL: camL.f, fF: camF.f, missing: [] };

  // ---- hang: the CAM_L ray through the real orb at depth 7.7 m; the real radius ----
  const hang = [], sizeHang = [], hangPx = [];
  for (let i = 0; i < 4; i++) {
    const R = geo.frags?.[i]?.rect;
    if (!R) {   // no fragment spot at all: the lab's own hang spot, lab size
      hang.push(HANG[i].slice()); sizeHang.push(1); const q = camL.project(HANG[i]);
      hangPx.push({ x: q.x, y: q.y, r: R_ORB * q.s, lab: true }); info.missing.push(`frag ${i}`); continue;
    }
    const fx = toLab(R.x + R.w / 2), fy = R.y + R.h, x = fx, y = fy - FIT.orbChest * R.h, r0 = FIT.orbR * R.h;
    hang.push(addk(camL.pos, camL.ray(x, y), FIT.hangDepth));
    sizeHang.push(r0 / (R_ORB * camL.f / FIT.hangDepth));
    hangPx.push({ x, y, r: r0 });
  }
  // ---- exit: the lab's point, pushed off frame right on wide screens (16:9 and narrower: z 5.4 as the lab) ----
  const kN = Math.min(1, (W / H) / FIT.aspect);
  const exit = hang.map((h, i) => {
    const e = [h[0] + 0.6 + 0.5 * i, h[1] - 0.4, 5.4], d = dot(sub(e, camL.pos), camL.F);
    const zOff = camL.pos[2] + d * (W / 2 + FIT.exitMargin * H * kN) / camL.f;
    e[2] = Math.max(5.4, zOff); return e;
  });

  // ---- party plane: feet back-projected onto the lab ground through the final camera, TLS line, yaw clamp ----
  const hs = [0, 1, 2, 3].map((i) => geo.heroes?.[i] ?? null), feet = [];
  for (const h of hs) {
    if (!h?.rect) { feet.push(null); continue; }
    const r = camF.ray(toLab(h.rect.x + h.rect.w / 2), h.rect.y + h.rect.h);
    feet.push(r[1] < -1e-6 ? addk(camF.pos, r, -camF.pos[1] / r[1]) : null);
  }
  const fv = feet.filter(Boolean);
  const Fh = [camF.F[0], 0, camF.F[2]], fl = Math.hypot(Fh[0], Fh[2]); Fh[0] /= fl; Fh[2] /= fl;
  let c, n;
  if (fv.length) c = [fv.reduce((s, p) => s + p[0], 0) / fv.length, 0, fv.reduce((s, p) => s + p[2], 0) / fv.length];
  else { c = [lab.heroes.reduce((s, p) => s + p[0], 0) / 4, 0, lab.heroes.reduce((s, p) => s + p[2], 0) / 4]; info.missing.push("all heroes"); }
  if (fv.length >= 2) {
    let sxx = 0, sxz = 0, szz = 0;
    for (const p of fv) { const dx = p[0] - c[0], dz = p[2] - c[2]; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
    const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), d = [Math.cos(th), 0, Math.sin(th)];   // principal direction
    n = [-d[2], 0, d[0]];
    let res = 0; for (const p of fv) res += dot(sub(p, c), n) ** 2; info.planeRms = Math.sqrt(res / fv.length);
  } else n = [-Fh[0], 0, -Fh[2]];
  if (dot(n, sub(camF.pos, c)) < 0) n = [-n[0], 0, -n[2]];
  // yaw of n from the final view's backward direction, clamped
  const bk = [-Fh[0], 0, -Fh[2]], yawN = Math.atan2(bk[2] * n[0] - bk[0] * n[2], dot(bk, n));
  const lim = clampDeg * Math.PI / 180, yawC = Math.max(-lim, Math.min(lim, yawN));
  if (yawC !== yawN) { const cs = Math.cos(yawC), sn = Math.sin(yawC); n = [bk[0] * cs + bk[2] * sn, 0, -bk[0] * sn + bk[2] * cs]; }
  info.planeYawDeg = yawN * 180 / Math.PI; info.planeYawClamped = yawC !== yawN;
  const party = { p: c, n, cam: "final" };

  // ---- chests on the party plane; hero feet on the plane (lab stand-ins); arrival sizes ----
  const chests = [], heroes = [], arr = [], sizeArr = [], chestPx = [], depthArr = [];
  for (let i = 0; i < 4; i++) {
    const h = hs[i];
    let cx, cy, hh;
    if (h?.rect) { cx = toLab(h.chest ? h.chest.x : h.rect.x + h.rect.w / 2); cy = h.chest ? h.chest.y : h.rect.y + FIT.heroChest * h.rect.h; hh = h.rect.h; }
    else { const q = camF.project(lab.chests[i]); cx = q.x; cy = q.y; hh = 2.75 * camF.f / q.d; info.missing.push(`hero ${i}`); }
    const C = hitPlane(camF, cx, cy, party) ?? lab.chests[i].slice();
    chests.push(C); chestPx.push({ x: cx, y: cy, h: hh });
    const ft = feet[i] ? addk(feet[i], n, -dot(sub(feet[i], c), n)) : addk(C, [0, 1, 0], -C[1]);
    heroes.push([ft[0], 0, ft[2]]);
    const ad = sub(C, PF), al = Math.hypot(ad[0], ad[1], ad[2]); arr.push([ad[0] / al, ad[1] / al, ad[2] / al]);
    const depth = dot(ad, camF.F); depthArr.push(depth);
    sizeArr.push(Math.min(FIT.arriveH * hh, FIT.arriveMaxH * H) / (R_ORB * camF.f / depth));
  }

  // ---- cards: quads at the real screen corners (TL, TR, BR, BL) ----
  const dragon = { p: addk(camL.pos, camL.F, FIT.cardDepth), n: [-camL.F[0], -camL.F[1], -camL.F[2]], cam: "launch" };
  const corners = [[0, 0], [W, 0], [W, H], [0, H]];
  dragon.quad = corners.map(([x, y]) => addk(camL.pos, camL.ray(toLab(x), y), FIT.cardDepth));
  party.quad = corners.map(([x, y]) => hitPlane(camF, toLab(x), y, party));

  // ---- size and growth over time (scene time t; warp applies the hit-stop) ----
  const sizeK = (i, t) => { const u = smooth(LAUNCH + SHOOT_GAP * i, T_S, warp(t)); return sizeHang[i] + (sizeArr[i] - sizeHang[i]) * u; };
  const grow = (i, t) => { const x = Math.min(1, Math.max(0, (t - t0) / 0.4 * 1.15)); return x * x * (3 - 2 * x); };

  const layout = { hang, chests, heroes, exit, arr, sizeK, cards: { dragon, party }, narrowFocal: true };
  function cardPoint(card, xReal, yReal) {
    const k = card === "dragon" ? dragon : party, cam = k === dragon ? camL : camF;
    return k === dragon ? addk(cam.pos, cam.ray(toLab(xReal), yReal), FIT.cardDepth) : hitPlane(cam, toLab(xReal), yReal, k);
  }
  /** A real-screen point (geo px) on a card, seen through a scene camera (camAt output, any W x H of the same aspect: screen
   *  or dash buffer); returns the REAL (mirrored back) point in that camera's px, null if behind the lens. */
  function cardMap(cam, card, xReal, yReal, out = {}) {
    const p = cardPoint(card, xReal, yReal); if (!p) return null;
    const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z, d = dx * cam.fx_ + dy * cam.fy_ + dz * cam.fz_;
    if (d < 0.25) return null;
    const s = cam.f / d;
    const lx = cam.W / 2 + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * s;
    out.x = mirror ? cam.W - lx : lx; out.y = cam.H / 2 - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * s; out.d = d; out.s = s;
    return out;
  }
  Object.assign(info, { sizeHang, sizeArrive: sizeArr, depthArrive: depthArr, hangPx, chestPx, feet: feet.map((p) => (p ? [p[0], p[2]] : null)) });
  return { layout, grow, sizeK, sceneOpts: { layout, grow, t0 }, W, H, mirror, toLab, fromLab, cardPoint, cardMap, launchCam: camL, finalCam: camF, info };
}

/** A geo seen on another screen size: uniform scale H'/H about the screen centre (an approximation of the show's centred fits). */
export function rescaleGeo(geo, W2, H2) {
  if (geo.W === W2 && geo.H === H2) return geo;
  const k = H2 / geo.H, X = (x) => W2 / 2 + (x - geo.W / 2) * k, Rr = (r) => (r ? { x: X(r.x), y: r.y * k, w: r.w * k, h: r.h * k } : r);
  return { ...geo, W: W2, H: H2, dragon: Rr(geo.dragon),
    heroes: (geo.heroes ?? []).map((h) => (h ? { ...h, rect: Rr(h.rect), chest: h.chest ? { x: X(h.chest.x), y: h.chest.y * k } : undefined } : h)),
    frags: (geo.frags ?? []).map((f) => (f ? { ...f, rect: Rr(f.rect) } : f)) };
}
