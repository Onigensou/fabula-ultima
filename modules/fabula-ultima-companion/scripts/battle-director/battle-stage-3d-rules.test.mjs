// ============================================================================
// Battle stage 3D — pure-maths regression harness.
//
//     node scripts/battle-director/battle-stage-3d-rules.test.mjs
//
// The assertions that matter: the battle band never moves (feet do not slide),
// far scenery follows the camera and near scenery opposes it, the round trip
// floor -> world -> canvas is exact, and a backdrop with no preset is left alone.
// ============================================================================

import {
  PRESETS, backdropKey, resolvePreset, buildCamera, physicalRatio, tokenScaleAt, battlerScaleAt,
  floorDisparityAt, floorToWorld, worldToCanvas, parallaxUniforms, shiftUV,
  buildProjector, restPxPerMetre, rigCamera, liveBattler, projectNearFoot, stageModeFor,
  reliefDepth, reliefPoint, floorDepth, projectLive, paintedLive, paintedParallax, floorPoint3, placedCamera,
  battlerDrawScale, orbitPath, mirrorUnit, edgeFold, EDGE_FOLD, RELIEF_EXTENT, reliefGrid, screenRayCanvas,
} from "./battle-stage-3d-rules.js";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "  ok  " : "FAIL  "}${label}${cond ? "" : `  ${extra}`}`);
};
const near = (label, got, want, tol = 1e-6) => ok(label, Math.abs(got - want) <= tol, `got ${got} want ${want}`);

const V2_STAGE = { x: 439, y: 241, w: 1682, h: 788 };
const LEGACY_STAGE = { x: 0, y: 0, w: 1682, h: 788 };
const FORGE = "https://assets.forge-vtt.com/x/Campaign/The%20Legend%20of%20Dragonslayer/Image/Battlemap/";

// ── Preset lookup ──────────────────────────────────────────────────────────
ok("key strips dir, ext and query", backdropKey(FORGE + "Valley_Battlemap001.webp?v=2") === "Valley_Battlemap001");
ok("key decodes %20", backdropKey("a/My%20Map.png") === "My Map");
ok("no preset -> null (scene untouched)", resolvePreset(FORGE + "Hideout_Battlemap001.png") === null);
ok("empty src -> null", resolvePreset("") === null && resolvePreset(undefined) === null);
const tg = resolvePreset(FORGE + "Eisendrache_Battlemap001_v2.webp");
ok("Training Ground resolves", tg && tg.horizon === PRESETS.Eisendrache_Battlemap001_v2.horizon);
ok("depth map path is module-local", tg.depthMap === "modules/fabula-ultima-companion/assets/battle-depth/Eisendrache_Battlemap001_v2.webp");
ok("override wins", resolvePreset(FORGE + "Valley_Battlemap001.webp", { strength: 0 }).strength === 0);
ok("all three scenes have presets", ["Eisendrache_Battlemap001_v2", "Eisendrache_Battlemap002", "Valley_Battlemap001"].every((k) => PRESETS[k]));

// ── Token scale ────────────────────────────────────────────────────────────
for (const [key, stage] of [["Eisendrache_Battlemap001_v2", V2_STAGE], ["Eisendrache_Battlemap002", LEGACY_STAGE], ["Valley_Battlemap001", V2_STAGE]]) {
  const cfg = resolvePreset(key + ".webp");
  const cam = buildCamera(cfg, stage, 100);
  const back = tokenScaleAt(stage.y + 217, cam);   // party top slot feet
  const front = tokenScaleAt(stage.y + 547, cam);  // party bottom slot feet
  near(`${key}: 1.0 at the reference row`, tokenScaleAt(cam.refY, cam), 1);
  ok(`${key}: back row smaller (${back.toFixed(3)})`, back > 0.66 && back < 0.78);
  ok(`${key}: front row only a little larger (${front.toFixed(3)})`, front > 1 && front <= cfg.maxScale);
  ok(`${key}: monotonic`, tokenScaleAt(stage.y + 300, cam) < tokenScaleAt(stage.y + 400, cam));
}
{
  const cam = buildCamera(tg, V2_STAGE, 100);
  ok("above the horizon clamps, never NaN/negative", tokenScaleAt(V2_STAGE.y, cam) === cam.minScale);
  ok("NaN foot -> 1", tokenScaleAt(NaN, cam) === 1);
  ok("strength 0 -> scale 1 everywhere", tokenScaleAt(V2_STAGE.y + 217, { ...cam, strength: 0 }) === 1);
  ok("physical ratio stays positive above the horizon", physicalRatio(0, cam) > 0);
}

// ── Metres ─────────────────────────────────────────────────────────────────
{
  const cam = buildCamera(tg, V2_STAGE, 100);
  for (const p of [{ x: 600, y: 700 }, { x: 1800, y: 1000 }, { x: 1300, y: cam.refY }]) {
    const w = floorToWorld(p, cam);
    const back = worldToCanvas({ X: w.X, Y: 0, Z: w.Z }, cam);
    near(`floor->world->canvas x (${p.x},${p.y})`, back.x, p.x, 1e-6);
    near(`floor->world->canvas y (${p.x},${p.y})`, back.y, p.y, 1e-6);
  }
  const atRef = floorToWorld({ x: cam.cx, y: cam.refY }, cam);
  near("person at refRow is grid px tall", worldToCanvas({ X: 0, Y: 0, Z: atRef.Z }, cam).y - worldToCanvas({ X: 0, Y: 1.7, Z: atRef.Z }, cam).y, 100, 1e-6);
  ok("further rows are further away", floorToWorld({ x: cam.cx, y: cam.refY - 100 }, cam).Z > atRef.Z);
  near("floor disparity: 1 at the stage bottom", floorDisparityAt(V2_STAGE.y + V2_STAGE.h, cam), 1);
  near("floor disparity: 0 at the horizon", floorDisparityAt(cam.hz, cam), 0);
}

// ── Parallax ───────────────────────────────────────────────────────────────
{
  const cam = buildCamera(tg, V2_STAGE, 100);
  const rect = { x: 0, y: 0, w: 2560, h: 1270 };
  const rest = { x: 1280, y: 635, scale: 1 };
  const at = (view, t = 0, orbit = false) => parallaxUniforms({ view, rest, t, cfg: tg, cam, sceneRect: rect, orbit });

  const still = at({ ...rest });
  ok("camera at rest, no drift -> no shift anywhere", [0, 0.1, 0.5, 1.2, 2].every((D) => shiftUV([0.5, 0.5], D, still, tg).every((s) => s === 0)));

  const panned = at({ x: 1280 - 120, y: 635, scale: 1 });
  const [dBack, dFront] = panned.band;
  const mid = (dBack + dFront) / 2;
  ok("band: back < front", dBack < dFront);
  ok("battle band is rigid under a pan", shiftUV([0.4, 0.5], mid, panned, tg).every((s) => s === 0));
  ok("band edges are rigid too", shiftUV([0.4, 0.5], dBack, panned, tg)[0] === 0 && shiftUV([0.4, 0.5], dFront, panned, tg)[0] === 0);
  const sky = shiftUV([0.4, 0.5], 0, panned, tg)[0];
  const fore = shiftUV([0.4, 0.5], 1.8, panned, tg)[0];
  ok("far scenery follows the pan (camera left -> shift left)", sky < 0);
  ok("near scenery opposes it", fore > 0);
  near("sky keeps `pan` of the camera offset", sky * rect.w, -120 * tg.pan, 1e-9);
  ok("halfway back moves less than the sky", Math.abs(shiftUV([0.4, 0.5], dBack / 2, panned, tg)[0]) < Math.abs(sky));

  const zoomed = at({ ...rest, scale: 1.5 });
  ok("zoom-in = dolly: far scenery pulls toward the pivot", shiftUV([0.9, 0.5], 0, zoomed, tg)[0] < 0 && shiftUV([0.1, 0.5], 0, zoomed, tg)[0] > 0);
  ok("zoom-in = dolly: band still rigid", shiftUV([0.9, 0.5], mid, zoomed, tg)[0] === 0);

  const drift = at({ ...rest }, tg.orbitPeriodX / 4, true);
  ok("idle drift moves far scenery", shiftUV([0.5, 0.5], 0, drift, tg)[0] > 0);
  ok("idle drift held when orbit=false", shiftUV([0.5, 0.5], 0, at({ ...rest }, tg.orbitPeriodX / 4, false), tg)[0] === 0);

  const wild = at({ x: 1280 - 5000, y: 635, scale: 1 });
  near("camera offset is clamped to maxShift", shiftUV([0.5, 0.5], 0, wild, tg)[0] * rect.w, -tg.maxShift * tg.pan, 1e-9);
}

// ── 3D camera ──────────────────────────────────────────────────────────────
{
  const cfg = resolvePreset("Eisendrache_Battlemap001_v2.webp");
  const cam = buildCamera(cfg, V2_STAGE, 110);
  const P = buildProjector(cfg, cam, V2_STAGE);
  ok("projector only where a stage3d model exists", P && buildProjector(resolvePreset("Hideout_Battlemap001.png"), cam, V2_STAGE) === null
    && buildProjector({ ...resolvePreset("Valley_Battlemap001.webp"), stage3d: undefined }, cam, V2_STAGE) === null);
  ok("Training Ground keeps its floor + wall model", P.relief === false && P.wallY > V2_STAGE.y);
  ok("compressed horizon sits above the painted one", P.hz < cam.hz);
  const ratio = restPxPerMetre(V2_STAGE.y + 222, P) / restPxPerMetre(V2_STAGE.y + 547, P);
  near("back/front size ratio = painted ratio ^ strength", ratio,
    Math.pow((V2_STAGE.y + 222 - cam.hz) / (V2_STAGE.y + 547 - cam.hz), cfg.strength), 1e-9);
  near("reference row keeps the authored px per metre", restPxPerMetre(cam.refY, P), cam.ppmRef, 1e-9);

  const rest = { x: 1280, y: 635, scale: 0.9 };
  const still = rigCamera({ view: rest, rest, sway: false }, P, cfg);
  const feet = [{ x: 700, y: 470 }, { x: 1600, y: 700 }, { x: 1280, y: 980 }];
  ok("rest camera reproduces the painting (feet do not move, scale 1)", feet.every((f) => {
    const b = liveBattler(f, P, still);
    return Math.abs(b.x - f.x) < 1e-6 && Math.abs(b.y - f.y) < 1e-6 && Math.abs(b.scale - 1) < 1e-9;
  }));

  const panned = rigCamera({ view: { ...rest, x: rest.x + 300 }, rest, sway: false }, P, cfg);
  const pv = liveBattler({ x: rest.x + 300, y: rest.y }, P, panned);
  ok("pan: the floor under the view centre stays put", Math.abs(pv.x - (rest.x + 300)) < 1e-6 && Math.abs(pv.y - rest.y) < 1e-6);
  const backRow = liveBattler({ x: rest.x + 300, y: 470 }, P, panned), frontRow = liveBattler({ x: rest.x + 300, y: 980 }, P, panned);
  ok("pan: back row follows the camera, front row opposes it", backRow.x > rest.x + 300 && frontRow.x < rest.x + 300, `back ${backRow.x} front ${frontRow.x}`);
  ok("pan swings the camera", panned.yaw > 0);

  const zoomed = rigCamera({ view: { ...rest, scale: rest.scale * 1.6 }, rest, sway: false }, P, cfg);
  const zc = liveBattler({ x: rest.x, y: rest.y }, P, zoomed);
  near("zoom: framing of the view centre is kept", zc.scale, 1, 1e-6);
  ok("zoom = dolly: front grows, back shrinks", liveBattler({ x: rest.x, y: 980 }, P, zoomed).scale > 1 && liveBattler({ x: rest.x, y: 470 }, P, zoomed).scale < 1);

  const turned = rigCamera({ view: rest, rest, shot: { yaw: 20 }, sway: false }, P, cfg);
  const L = liveBattler({ x: 900, y: 640 }, P, turned), Rr = liveBattler({ x: 1660, y: 640 }, P, turned);
  ok("yaw: battlers on one side come nearer than the other", Math.abs(L.scale - Rr.scale) > 0.02, `${L.scale} ${Rr.scale}`);
  const pushed = rigCamera({ view: rest, rest, shot: { push: 0.6 }, sway: false }, P, cfg);
  ok("push: really moves in (view centre grows)", liveBattler({ x: rest.x, y: rest.y }, P, pushed).scale > 1.3);
  ok("sway moves the camera when on", rigCamera({ view: rest, rest, t: cfg.swayPeriod / 4, sway: true }, P, cfg).yaw !== 0);

  // Neutral: everything folded out = the painted camera, whatever the 2D
  // camera, the scripted shot and the clock are doing.
  const busy = { view: { x: rest.x + 300, y: rest.y - 40, scale: rest.scale * 1.6 }, rest, shot: { yaw: 18, tilt: 3, push: 0.7 }, t: cfg.swayPeriod / 4, sway: true };
  const allFeet = [...feet, { x: rest.x + 300, y: rest.y - 40 }, { x: 2000, y: 560 }];
  const held = rigCamera({ ...busy, neutral: 1 }, P, cfg);
  ok("neutral 1 = exact 2D (feet do not move, scale 1) under pan + zoom + shot + sway", allFeet.every((f) => {
    const b = liveBattler(f, P, held);
    return Math.abs(b.x - f.x) < 1e-6 && Math.abs(b.y - f.y) < 1e-6 && Math.abs(b.scale - 1) < 1e-9;
  }));
  ok("neutral 1 = no swing", held.yaw === 0 && held.tilt === 0 && held.k === 1);
  const free = rigCamera(busy, P, cfg), free0 = rigCamera({ ...busy, neutral: 0 }, P, cfg);
  ok("neutral 0 = the free camera, unchanged", free0.C.every((v, i) => v === free.C[i]) && free0.yaw === free.yaw && free0.f === free.f);
  const half = rigCamera({ ...busy, neutral: 0.5 }, P, cfg);
  const off = (r) => { const b = liveBattler({ x: 1280, y: 980 }, P, r); return Math.hypot(b.x - 1280, b.y - 980); };
  ok("neutral 0.5 sits between free and neutral", off(half) > 1e-3 && off(half) < off(free) && Math.abs(half.yaw) < Math.abs(free.yaw), `${off(half)} vs ${off(free)}`);
  ok("neutral is clamped", rigCamera({ ...busy, neutral: 3 }, P, cfg).yaw === 0 && rigCamera({ ...busy, neutral: -1 }, P, cfg).yaw === free.yaw);

  // Placed shot: the camera stands in the arena and looks at a point
  const standFoot = { x: 1600, y: 700 }, lookFoot = { x: 800, y: 640 };
  const place = { standX: standFoot.x, standY: standFoot.y, eye: 2.2, lookX: lookFoot.x, lookY: lookFoot.y, lookH: 3, lens: 0.5 };
  const placed = rigCamera({ view: rest, rest, shot: { ...place, stand: 1 }, sway: false }, P, cfg);
  const sp3 = floorPoint3(standFoot, P), lp3 = floorPoint3(lookFoot, P);
  ok("placed: the camera stands on its floor point at eye height", Math.abs(placed.C[0] - sp3.X) < 1e-9 && Math.abs(placed.C[1] - 2.2) < 1e-9 && Math.abs(placed.C[2] - sp3.Z) < 1e-9);
  const lookAt = projectLive({ X: lp3.X, Y: 3, Z: lp3.Z }, placed);
  ok("placed: the look point is drawn at the view centre", Math.abs(lookAt.x - rest.x) < 1e-6 && Math.abs(lookAt.y - rest.y) < 1e-6, `${lookAt.x},${lookAt.y}`);
  near("placed: lens scales the painted focal length", placed.f, P.f * 0.5, 1e-9);
  ok("placed: looking from the right toward the left swings yaw positive", placed.yaw > 30 && placed.yaw < 150, `${placed.yaw}`);
  ok("placed: the camera stands level (upright things stay upright)", placed.tilt === 0, `${placed.tilt}`);
  const plain = rigCamera({ view: rest, rest, sway: false }, P, cfg), off0 = rigCamera({ view: rest, rest, shot: { ...place, stand: 0 }, sway: false }, P, cfg);
  ok("placed: stand 0 = the camera it would be without it", off0.C.every((v, i) => v === plain.C[i]) && off0.yaw === plain.yaw && off0.f === plain.f && off0.c0.x === plain.c0.x);
  const halfway = rigCamera({ view: rest, rest, shot: { ...place, stand: 0.5 }, sway: false }, P, cfg);
  ok("placed: stand 0.5 is between the two cameras", halfway.C[1] < plain.C[1] && halfway.C[1] > placed.C[1] && halfway.yaw > plain.yaw && halfway.yaw < placed.yaw);
  // On the way in: a real camera on a straight line, level, its subject crossing the screen in a straight line
  const L3 = { X: lp3.X, Y: 3, Z: lp3.Z }, startS = projectLive(L3, plain);
  const along = [0.1, 0.25, 0.5, 0.75, 0.9].map((u) => ({ u, r: rigCamera({ view: rest, rest, shot: { ...place, stand: u }, sway: false }, P, cfg) }));
  ok("placed: on the way the camera only ever comes down (never rises first)", along.every((a, i) => a.r.C[1] < (i ? along[i - 1].r.C[1] : plain.C[1])), along.map((a) => a.r.C[1].toFixed(1)).join(" "));
  ok("placed: on the way the camera never tips (no up-and-down swing)", along.every((a) => Math.abs(a.r.tilt) < 1e-9));
  ok("placed: the look point crosses the screen in a straight line from where it was to the view centre", along.every(({ u, r }) => {
    const q = projectLive(L3, r);
    return Math.abs(q.x - (startS.x + (rest.x - startS.x) * u)) < 1e-6 && Math.abs(q.y - (startS.y + (rest.y - startS.y) * u)) < 1e-6;
  }));
  {
    // ONE movement (the user, 11o: a straight line read as a dive, then a swing): the camera travels round the look
    // point, its bearing, height angle and distance (geometric) all in step with stand
    const Lw = { X: lp3.X, Y: 3, Z: lp3.Z };
    const polar = (C) => { const dx = C[0] - Lw.X, dy = C[1] - Lw.Y, dz = C[2] - Lw.Z, h = Math.hypot(dx, dz); return { az: Math.atan2(dx, dz), el: Math.atan2(dy, h), r: Math.hypot(h, dy) }; };
    const a = polar(plain.C), b = polar(placed.C);
    ok("placed: the camera travels round the look point, angle, height angle and distance in step", along.every(({ u, r }) => {
      const p = polar(r.C);
      return Math.abs(p.az - (a.az + (b.az - a.az) * u)) < 1e-9 && Math.abs(p.el - (a.el + (b.el - a.el) * u)) < 1e-9 && Math.abs(Math.log(p.r) - (Math.log(a.r) + (Math.log(b.r) - Math.log(a.r)) * u)) < 1e-9;
    }));
    const mid = along.find((x) => x.u === 0.5).r, turn = (mid.yaw - plain.yaw) / (placed.yaw - plain.yaw);
    ok("placed: half way, about half the turn is done (not all saved for the end)", turn > 0.3 && turn < 0.7, `${turn}`);
    ok("placed: orbitPath ends exactly at both cameras", orbitPath(plain.C, placed.C, Lw, 0).every((v, i) => v === plain.C[i]) && orbitPath(plain.C, placed.C, Lw, 1).every((v, i) => v === placed.C[i]));
  }
  ok("placed: neutral 1 still folds everything out (exact 2D)", feet.every((f) => {
    const b = liveBattler(f, P, rigCamera({ view: rest, rest, shot: { ...place, stand: 1 }, sway: false, neutral: 1 }, P, cfg));
    return Math.abs(b.x - f.x) < 1e-6 && Math.abs(b.y - f.y) < 1e-6 && Math.abs(b.scale - 1) < 1e-9;
  }));
  ok("placed: needs both points (half a shot is ignored)", rigCamera({ view: rest, rest, shot: { stand: 1, standX: 1600, standY: 700 }, sway: false }, P, cfg).C.every((v, i) => v === plain.C[i]));
  const nearLook = liveBattler({ x: 1300, y: 680 }, P, placed), farLook = liveBattler({ x: 900, y: 650 }, P, placed);
  ok("placed: nearer the camera is drawn larger", nearLook.scale > farLook.scale && farLook.depth > nearLook.depth, `${nearLook.scale} ${farLook.scale}`);
  // A face point: the heading squared to it, the look point still centred (shift lens)
  const faceFoot = { x: 900, y: 760 };
  const faced = rigCamera({ view: rest, rest, shot: { ...place, faceX: faceFoot.x, faceY: faceFoot.y, stand: 1 }, sway: false }, P, cfg);
  const fp3 = floorPoint3(faceFoot, P), wantFace = (Math.atan2(-(fp3.X - sp3.X), -(fp3.Z - sp3.Z)) * 180) / Math.PI;
  near("face: the camera heads at the face point", faced.yaw, wantFace, 1e-9);
  ok("face: it differs from facing the look point", Math.abs(faced.yaw - placed.yaw) > 3, `${faced.yaw} vs ${placed.yaw}`);
  const lookF = projectLive({ X: lp3.X, Y: 3, Z: lp3.Z }, faced);
  ok("face: the look point is still drawn at the view centre", Math.abs(lookF.x - rest.x) < 1e-6 && Math.abs(lookF.y - rest.y) < 1e-6, `${lookF.x},${lookF.y}`);
  ok("face: still level", faced.tilt === 0);
  {
    // a row of battlers squared to the heading (same depth along it) lands on one straight level line
    const hy = (faced.yaw * Math.PI) / 180, fwd = [-Math.sin(hy), -Math.cos(hy)], side = [Math.cos(hy), -Math.sin(hy)];
    const row = [-2, -0.7, 0.6, 1.9].map((a) => projectLive({ X: sp3.X + fwd[0] * 6 + side[0] * a, Y: 0, Z: sp3.Z + fwd[1] * 6 + side[1] * a }, faced));
    ok("face: a row squared to the heading is drawn on one level line", row.every((p) => Math.abs(p.y - row[0].y) < 1e-6) && row[3].x > row[0].x, row.map((p) => p.y.toFixed(3)).join(" "));
  }
  const facedHalf = rigCamera({ view: rest, rest, shot: { ...place, faceX: faceFoot.x, faceY: faceFoot.y, stand: 0.5 }, sway: false }, P, cfg);
  const lookH5 = projectLive({ X: lp3.X, Y: 3, Z: lp3.Z }, facedHalf), lookP5 = projectLive({ X: lp3.X, Y: 3, Z: lp3.Z }, halfway);
  ok("face: on the way the look point follows the same screen path as without it", Math.abs(lookH5.x - lookP5.x) < 1e-6 && Math.abs(lookH5.y - lookP5.y) < 1e-6);
  {
    // the subject's size on screen (f / its depth) changes steadily: no swell-and-dip on the way (the user, 11l)
    const Lp = { X: lp3.X, Y: 3, Z: lp3.Z }, size = (r) => r.f / projectLive(Lp, r).depth;
    for (const [tag, extra] of [["placed", {}], ["face", { faceX: faceFoot.x, faceY: faceFoot.y }]]) {
      const r0 = plain, r1 = rigCamera({ view: rest, rest, shot: { ...place, ...extra, stand: 1 }, sway: false }, P, cfg);
      const errs = [0.1, 0.3, 0.5, 0.7, 0.9].map((u) => {
        const r = rigCamera({ view: rest, rest, shot: { ...place, ...extra, stand: u }, sway: false }, P, cfg);
        return Math.abs(size(r) - (size(r0) + (size(r1) - size(r0)) * u));
      });
      ok(`${tag}: the subject's size on screen changes steadily from start to end`, errs.every((e) => e < 1e-9), errs.join(" "));
    }
  }
  ok("face: a face point AT the look point changes nothing", rigCamera({ view: rest, rest, shot: { ...place, faceX: lookFoot.x, faceY: lookFoot.y, stand: 1 }, sway: false }, P, cfg).yaw === placed.yaw);
  ok("draw scale: the orbit camera holds a battler to 0.2..4", battlerDrawScale(9, plain) === 4 && battlerDrawScale(0.05, plain) === 0.2 && battlerDrawScale(2, plain) === 2);
  ok("draw scale: a placed camera draws one it walks past at its real size", battlerDrawScale(9, placed) === 9 && battlerDrawScale(0.05, placed) === 0.2);
  ok("draw scale: no rig = the orbit cap", battlerDrawScale(9, null) === 4 && battlerDrawScale(NaN, null) === 1);

  // Arena points near a battler (entrance paths)
  const f0 = { x: 1500, y: 700 }, ppm0 = restPxPerMetre(f0.y, P);
  const n0 = projectNearFoot(f0, { x: 0, h: 0, z: 0 }, P, still), lb = liveBattler(f0, P, still);
  ok("near: zero offset = the battler's own drawn feet", Math.abs(n0.x - lb.x) < 1e-6 && Math.abs(n0.y - lb.y) < 1e-6 && Math.abs(n0.s - 1) < 1e-9 && n0.fx === n0.x);
  const nx = projectNearFoot(f0, { x: 100 }, P, still), nh = projectNearFoot(f0, { h: 100 }, P, still);
  near("near: at rest an offset along X is drawn 1:1 on the battler's row", nx.x - f0.x, 100, 1e-6);
  near("near: at rest a height is drawn 1:1 straight up", f0.y - nh.y, 100, 1e-6);
  ok("near: at rest a height does not drift sideways", Math.abs(nh.x - f0.x) < 1e-6);
  const nz = projectNearFoot(f0, { z: 100 }, P, still), nb = projectNearFoot(f0, { z: -100 }, P, still);
  ok("near: toward the camera = lower and larger, away = higher and smaller", nz.y > f0.y && nz.s > 1 && nb.y < f0.y && nb.s < 1, `${nz.y} ${nz.s} ${nb.y} ${nb.s}`);
  ok("near: z on the floor lands where a battler standing there is drawn", (() => {
    const b = liveBattler(floorPointNearer(f0, 100, P, ppm0), P, still);
    return Math.abs(b.x - nz.x) < 1e-6 && Math.abs(b.y - nz.y) < 1e-6;
  })());
  const swung = rigCamera({ view: rest, rest, shot: { yaw: -57 }, sway: false }, P, cfg);
  const sx = projectNearFoot(f0, { x: 100 }, P, swung), sz = projectNearFoot(f0, { z: 100 }, P, swung);
  ok("near: swung camera foreshortens X and turns depth sideways", Math.abs(sx.x - sx.fx) < 90 && Math.abs(sz.x - sz.fx) > 40, `${sx.x - sx.fx} ${sz.x - sz.fx}`);
  ok("near: size factor is clamped", projectNearFoot(f0, { z: 1e6 }, P, still).s <= 4);
}

// ── Relief model (open scenery) ───────────────────────────────────────────
for (const [file, stage] of [["Eisendrache_Battlemap002.png", LEGACY_STAGE], ["Valley_Battlemap001.webp", V2_STAGE]]) {
  const cfg = resolvePreset(file);
  const cam = buildCamera(cfg, stage, 100);
  const P = buildProjector(cfg, cam, stage);
  const tag = cfg.key;
  const row = (r) => stage.y + r * (stage.h / 788);
  const Dfloor = (y) => floorDisparityAt(y, cam);
  ok(`${tag}: relief model`, P.relief === true && P.wallY === null);
  ok(`${tag}: horizon is a finite distance once compressed`, Number.isFinite(P.farZ) && P.farZ > floorDepth(row(222), P));
  const rows = [row(120), row(170), row(300), row(500), row(700), row(780)].filter((y) => y > cam.hz + 2);
  ok(`${tag}: plain floor stays the floor`, rows.every((y) => Math.abs(reliefDepth(y, Dfloor(y), P) - floorDepth(y, P)) < 1e-6 * floorDepth(y, P)));
  const band = [row(200), row(400), row(590)];
  ok(`${tag}: battle band is rigid floor whatever the depth map says`, band.every((y) => [0, 0.2, 2].every((D) => Math.abs(reliefDepth(y, D, P) - floorDepth(y, P)) < 1e-9)));
  const yb = row(110);
  const stand = reliefDepth(yb, Dfloor(row(260)), P);
  ok(`${tag}: something standing above the band comes forward of the floor`, stand < Math.min(floorDepth(yb, P), P.farZ) && reliefPoint({ x: 800, y: yb }, stand, P).Y > 0);
  ok(`${tag}: never sinks below the ground`, Math.abs(reliefDepth(row(700), 0, P) - floorDepth(row(700), P)) < 1e-9);
  ok(`${tag}: sky sits at the horizon distance, above the ground`, Math.abs(reliefDepth(stage.y + 5, 0, P) - P.farZ) < 1e-9 && reliefPoint({ x: 800, y: stage.y + 5 }, P.farZ, P).Y > 0);
  const zs = []; for (let y = row(120); y <= row(200); y += 2) zs.push(reliefDepth(y, 0, P));
  ok(`${tag}: no step into the band (eased)`, zs.every((z, i) => i === 0 || Math.abs(z - zs[i - 1]) < 0.08 * P.farZ), JSON.stringify(zs.slice(0, 5)));
  const rest = { x: stage.x + stage.w / 2, y: row(420), scale: 1 };
  const still = rigCamera({ view: rest, rest, sway: false }, P, cfg);
  const pts = [{ x: stage.x + 100, y: stage.y + 10 }, { x: stage.x + 900, y: row(130) }, { x: stage.x + 1500, y: row(700) }];
  ok(`${tag}: at rest the relief reproduces the painting`, pts.every((p) => {
    const q = projectLive(reliefPoint(p, reliefDepth(p.y, 0.3, P), P), still);
    return Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6;
  }));
}

// ── Battler size follows the 3D model's projector ─────────────────────────
{
  const cfg = resolvePreset("Eisendrache_Battlemap001_v2.webp");
  const cam = buildCamera(cfg, V2_STAGE, 110), P = buildProjector(cfg, cam, V2_STAGE);
  const rows = [V2_STAGE.y + 217, V2_STAGE.y + 327, V2_STAGE.y + 437, V2_STAGE.y + 547];
  // drawn height / the projector's px-per-metre = a battler's height in metres: equal for all rows
  const hM = rows.map((y) => battlerScaleAt(y, cam, P) / restPxPerMetre(y, P));
  ok("battler scale = projector ratio (same height in metres on every row, inside the clamps)",
    hM.slice(0, 3).every((h) => Math.abs(h / hM[1] - 1) < 1e-9), JSON.stringify(hM));
  near("battler scale is 1 at the reference row", battlerScaleAt(cam.refY, cam, P), 1);
  ok("battler scale keeps the clamps", battlerScaleAt(V2_STAGE.y, cam, P) === cam.minScale);
  ok("no model = tokenScaleAt", battlerScaleAt(rows[0], cam, null) === tokenScaleAt(rows[0], cam));
  ok("NaN foot -> 1", battlerScaleAt(NaN, cam, P) === 1);
}

// ── Fallback ladder: 3D -> parallax -> 2D ─────────────────────────────────
{
  const tgCfg = resolvePreset("Eisendrache_Battlemap001_v2.webp");
  const valley = resolvePreset("Valley_Battlemap001.webp");
  const plain = resolvePreset("Hideout_Battlemap001.png");
  ok("3D camera where the backdrop has a 3D model", stageModeFor("camera", tgCfg) === "camera");
  ok("3D camera falls back to parallax without a 3D model", stageModeFor("camera", { ...valley, stage3d: undefined }) === "full");
  ok("Valley + Overworld battles get the 3D camera", stageModeFor("camera", valley) === "camera" && stageModeFor("camera", resolvePreset("Eisendrache_Battlemap002.png")) === "camera");
  ok("3D camera on a plain 2D backdrop = untouched 2D", stageModeFor("camera", plain) === "off");
  ok("parallax / scale on a plain backdrop = untouched 2D", stageModeFor("full", null) === "off" && stageModeFor("scale", null) === "off");
  ok("Off is off everywhere", stageModeFor("off", tgCfg) === "off");
  ok("parallax setting never starts the 3D camera", stageModeFor("full", tgCfg) === "full");
}

// ── Objects pinned to the painting (battle-stage-ambient) ────────────────────
{
  const cfg = resolvePreset(FORGE + "Valley_Battlemap002.webp?v=2");
  ok("Underground battle map has a relief and scene effects", !!cfg?.stage3d?.relief && cfg.ambient?.crystals?.length === 15 && cfg.ambient?.pools?.length === 2);
  const cam = buildCamera(cfg, V2_STAGE, 110), P = buildProjector(cfg, cam, V2_STAGE);
  const rest = { x: 1280, y: 635, scale: 1.1415 }, rect = { x: 0, y: 0, w: 2560, h: 1270 };
  const crystal = { x: 948, y: 225 }, D = 0.05;
  const rigAt = (shot = {}, view = rest) => rigCamera({ view, rest, shot, t: 0, sway: false, neutral: 0 }, P, cfg);
  const atRest = paintedLive(crystal, D, P, rigAt());
  near("a painted point sits on itself at rest (x)", atRest.x, crystal.x, 1e-6);
  near("a painted point sits on itself at rest (y)", atRest.y, crystal.y, 1e-6);
  near("... at its rest size", atRest.s, 1, 1e-6);
  const fold = paintedLive(crystal, D, P, rigCamera({ view: { ...rest, x: rest.x + 150 }, rest, shot: { yaw: 18, tilt: 3, push: 0.9 }, t: 0, sway: false, neutral: 1 }, P, cfg));
  near("neutral camera folds a painted point back to 2D (x)", fold.x, crystal.x, 1e-6);
  near("neutral camera folds a painted point back to 2D (y)", fold.y, crystal.y, 1e-6);
  // The same world point the relief mesh draws, so an object can't part from its paint.
  const Z = reliefDepth(crystal.y, D, P), swung = rigAt({ yaw: 18, tilt: 3, push: 0.9 });
  const mesh = projectLive(reliefPoint(crystal, Z, P), swung), pin = paintedLive(crystal, D, P, swung);
  ok("under a swing the pin moves with the relief", Math.abs(pin.x - crystal.x) > 50 && pin.x === mesh.x && pin.y === mesh.y);

  const u = parallaxUniforms({ view: { ...rest, x: rest.x + 100 }, rest, t: 0, cfg, cam, sceneRect: rect, orbit: false });
  const farP = paintedParallax(crystal, 0, u, cfg, rect);
  const uv = [crystal.x / rect.w, crystal.y / rect.h], s = shiftUV(uv, 0, u, cfg);
  near("parallax pin is the mesh's own shift", farP.x - crystal.x, s[0] * rect.w, 1e-9);
  ok("far scenery shifts under a pan", Math.abs(farP.x - crystal.x) > 1);
  const bandD = (u.band[0] + u.band[1]) / 2, floorP = paintedParallax({ x: 1280, y: 600 }, bandD, u, cfg, rect);
  ok("the battle band stays rigid", floorP.x === 1280 && floorP.y === 600);
}

// The canvas foot point `dzPx` rest px (at `f`'s row) nearer the camera along the floor.
function floorPointNearer(f, dzPx, P, ppm) {
  const Z0 = floorDepth(f.y, P), Z = Z0 - dzPx / ppm;
  return { x: P.cx + ((f.x - P.cx) * Z0) / Z, y: P.hz + (P.f * P.Hp) / Z };
}

// ── Retrofitted legacy arenas (2026-11-15) ────────────────────────────────
{
  const { existsSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const moduleRoot = fileURLToPath(new URL("../../", import.meta.url));
  const missing = Object.keys(PRESETS).filter((k) => !existsSync(moduleRoot + "assets/battle-depth/" + k + ".webp"));
  ok("every preset ships its depth map", missing.length === 0, missing.join(", "));
  const RETRO = ["Eisendrache_Battlemap002_v2", "Eisendrache_Battlemap004_v2", "Hideout_Battlemap001_v2", "Hideout_Battlemap002_v2", "Hideout_Battlemap003_v2",
    "Hideout_Battlemap004_v2", "Hideout_Battlemap005_v2", "Ruhig_Battlemap001_v2", "Ruhig_Battlemap002_v2", "Vastwind_Battlemap001_v2",
    "Vastwind_Battlemap002_v2", "Wyrmwood_Battlemap001_v2", "Wyrmwood_Battlemap002_v2", "FafnirCastle_Battlemap001", "FafnirCastle_Battlemap002",
    // Valley boss arenas (2026-11-20): Monastery (Asura), Feeding Pit (Rakshasa), Ruined Monument (Deva), Sealed Cavern poison cavern
    "Valley_Battlemap005", "Valley_Battlemap006", "Valley_Battlemap007", "Valley_Battlemap004"];
  for (const key of RETRO) {
    const cfg = resolvePreset(FORGE + key + ".webp");
    ok(`${key}: preset resolves with a relief camera`, cfg && cfg.stage3d?.relief === true);
    const cam = buildCamera(cfg, V2_STAGE, 100);
    const back = tokenScaleAt(V2_STAGE.y + 217, cam);
    ok(`${key}: back row drawn near 0.72`, Math.abs(back - 0.72) < 0.02, String(back));
  }
  ok("the old legacy Highroad key still resolves (save slots may restore the old URL)", !!resolvePreset(FORGE + "Eisendrache_Battlemap002.png"));
  // Scenery ambience (battle-stage-ambient-fx.js): every kind is drawable, the budget holds.
  const { AMBIENT_FX_KINDS } = await import("./battle-stage-ambient-fx.js");
  for (const [key, p] of Object.entries(PRESETS)) {
    const fx = p.ambient?.fx;
    if (!fx) continue;
    const bad = fx.filter((f) => !AMBIENT_FX_KINDS.includes(f.k) || !(f.n > 0));
    ok(`${key}: ambient fx kinds are all drawable`, bad.length === 0, JSON.stringify(bad));
    const sprites = fx.reduce((n, f) => n + f.n * (f.k === "smoke" || f.k === "fogbank" ? 3 : f.k === "gust" || f.k === "bark" || f.k === "shaft" ? 2 : 1), 0);
    ok(`${key}: ambient stays within the sprite budget (<= 70)`, sprites <= 70, String(sprites));
  }
  ok("Highroad stays vanilla (first battlemap)", !PRESETS.Eisendrache_Battlemap002_v2.ambient);
  {
    const fx = PRESETS.Valley_Battlemap004.ambient.fx;
    ok("Sealed Cavern: churning gas cloud sea first, slime drips gone (rev 2)", fx[0]?.k === "cloudsea" && !fx.some((f) => f.k === "slime"), JSON.stringify(fx.map((f) => f.k)));
  }
  {
    // Suspended Bridge (mockup r2): 4000 x 1333 painting, backdrop cloud mist first, glints dropped,
    // the five lanterns each with a floor pool; older maps carry no size (gust / cloudsea keep 2560 x 1270).
    const a = PRESETS.DragonsGate_Bridge.ambient, kinds = a.fx.map((f) => f.k);
    ok("Suspended Bridge: ambient knows the 4000 x 1333 painting", a.size?.[0] === 4000 && a.size?.[1] === 1333, JSON.stringify(a.size));
    ok("Suspended Bridge: cloud mist first, no glints", kinds[0] === "cloudsea" && !kinds.includes("glint"), JSON.stringify(kinds));
    const torch = a.fx.find((f) => f.k === "torch");
    ok("Suspended Bridge: 5 lanterns, each with its floor pool", torch?.at.length === 5 && torch.n === 10);
    ok("Suspended Bridge: every effect inside the painting's width", a.fx.every((f) => !f.at || f.at.every((p) => p[0] >= 0 && p[0] <= 4000)));
    ok("other maps keep the default size", Object.entries(PRESETS).every(([k, p]) => k === "DragonsGate_Bridge" || !p.ambient?.size));
  }
}

// ── Past the painting's edge (2026-11-19: the battle opening's 35-degree reveal saw streaks, a flat wedge, the void) ──
{
  near("mirrorUnit: inside unchanged", mirrorUnit(0.3), 0.3);
  near("mirrorUnit: folds back past 1", mirrorUnit(1.2), 0.8, 1e-9);
  near("mirrorUnit: folds back past 0", mirrorUnit(-0.3), 0.3, 1e-9);
  near("mirrorUnit: two widths out comes round again", mirrorUnit(2.4), 0.4, 1e-9);
  const [tl, th] = EDGE_FOLD.y;
  ok("edgeFold: continuous at both edges (no seam)", Math.abs(edgeFold(-1e-6, tl, th)) < 1e-5 && Math.abs(edgeFold(1 + 1e-6, tl, th) - 1) < 1e-5);
  ok("edgeFold: above the top it stays inside the top band (never the floor in the sky)", [-0.05, -0.3, -0.7, -1.2, -2.5].every((v) => { const f = edgeFold(v, tl, th); return f >= 0 && f <= tl + 1e-9; }));
  ok("edgeFold: below the bottom it stays inside the bottom band", [1.05, 1.3, 1.9].every((v) => { const f = edgeFold(v, tl, th); return f >= 1 - th - 1e-9 && f <= 1; }));
  ok("edgeFold: across, the whole painting mirrors", Math.abs(edgeFold(-0.6, ...EDGE_FOLD.x) - 0.6) < 1e-9 && Math.abs(edgeFold(1.6, ...EDGE_FOLD.x) - 0.4) < 1e-9);
  // the shader folds with the same numbers
  const camSrc = readFileSync(new URL("./battle-stage-3d-camera.js", import.meta.url), "utf8");
  ok("the shader's fold uses EDGE_FOLD's bands", camSrc.includes(`m.y = ${tl.toFixed(2)} * (1.0 - abs(mod(uv.y / ${tl.toFixed(2)}`) && camSrc.includes(`m.y = 1.0 - ${th.toFixed(2)} * (1.0 - abs(mod((uv.y - 1.0) / ${th.toFixed(2)}`));

  // The Great Seal, as measured in game (Staging World 2026-11-19): scene rect 2560 x 1270, rest view on a 1920 x 1080
  // window, and the battle opening's reveal (a placed shot, camera yaw 35 degrees on the boss's face side).
  const cfg = resolvePreset("https://x/Valley_Battlemap003.webp"), cam = buildCamera(cfg, V2_STAGE, 110), P = buildProjector(cfg, cam, V2_STAGE);
  const rect = { x: 0, y: 0, w: 2560, h: 1270 }, rest = { x: 1280, y: 635, scale: 1920 / 1682 };
  const win = { x: rest.x - 960 / rest.scale, y: rest.y - 540 / rest.scale, w: 1920 / rest.scale, h: 1080 / rest.scale };
  const shot = { stand: 1, standX: 2300.70, standY: 1840.11, eye: 3.727, lookX: 744.5, lookY: 669.0, lookH: 1.668, lens: 0.6879, faceX: 744.5, faceY: 669.0 };
  const rig = rigCamera({ view: rest, rest, shot, sway: false }, P, cfg);
  near("the reveal rig is the 35-degree camera", rig.yaw, 35, 0.05);
  const inside = (q, e) => !!q && q.x >= rect.x - rect.w * e.left && q.x <= rect.x + rect.w * (1 + e.right) && q.y >= rect.y - rect.h * e.top && q.y <= rect.y + rect.h * (1 + e.bottom);
  const pts = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) pts.push({ x: win.x + (i / 4) * win.w, y: win.y + (j / 4) * win.h });
  const hits = pts.map((q) => screenRayCanvas(rig, q, P));
  ok("every ray of the reveal's window meets the scenery shell", hits.every(Boolean));
  ok("the reveal looks past the painting (the case this is for)", hits.some((h) => !inside(h, { left: 0, right: 0, top: 0, bottom: 0 })));
  ok("the OLD relief extent did not cover it (the void / flat wedge the user saw)", !hits.every((h) => inside(h, { left: 0.8, right: 0.8, top: 0.3, bottom: 0.6 })));
  ok("RELIEF_EXTENT covers the whole window", hits.every((h) => inside(h, RELIEF_EXTENT)));
  // and the orbit camera's named swings at the rest view
  for (const [name, sh] of [["left", { yaw: 18, tilt: 3, push: 0.9 }], ["right", { yaw: -18, tilt: 3, push: 0.9 }]]) {
    const r2 = rigCamera({ view: rest, rest, shot: sh, sway: false }, P, cfg);
    ok(`orbit "${name}": window covered`, pts.every((q) => inside(screenRayCanvas(r2, q, P), RELIEF_EXTENT)));
  }
  // the grid reaches that far, and past the painting it continues the painting's own (folded) depth
  const depthAt = (u, v) => 0.2 + 0.5 * u + 0.3 * v * v;
  const G = reliefGrid(P, rect, depthAt);
  ok("reliefGrid spans RELIEF_EXTENT", Math.abs(G.xs[0] - (rect.x - rect.w * RELIEF_EXTENT.left)) < 1e-6 && Math.abs(G.xs.at(-1) - (rect.x + rect.w * (1 + RELIEF_EXTENT.right))) < 1e-6
    && Math.abs(G.ys[0] - (rect.y - rect.h * RELIEF_EXTENT.top)) < 1e-6 && Math.abs(G.ys.at(-1) - (rect.y + rect.h * (1 + RELIEF_EXTENT.bottom))) < 1e-6);
  ok("reliefGrid fits a 16-bit index (one draw)", G.nx * G.ny <= 65535 && G.pos.length === G.nx * G.ny * 3);
  const vert = (i, j) => { const k = (j * G.nx + i) * 3; return { X: G.pos[k], Y: G.pos[k + 1], Z: G.pos[k + 2] }; };
  const j0 = G.ys.findIndex((y) => y >= rect.y + rect.h * 0.1), iOut = G.xs.findIndex((x) => x >= rect.x - rect.w * 0.3);
  const yRow = G.ys[j0];
  const want = reliefPoint({ x: G.xs[iOut], y: yRow }, reliefDepth(yRow, depthAt(edgeFold((G.xs[iOut] - rect.x) / rect.w), (yRow - rect.y) / rect.h), P), P);
  const got = vert(iOut, j0);
  const uOut = (G.xs[iOut] - rect.x) / rect.w;
  ok("past the left edge the relief reads the mirrored depth (continues the scenery's shape)", Math.abs(got.Z - want.Z) < 1e-3 * Math.abs(want.Z) && Math.abs(got.X - want.X) < 1e-3 * Math.max(1, Math.abs(want.X)) && Math.abs(edgeFold(uOut) + uOut) < 1e-9 && uOut < 0, `got ${JSON.stringify(got)} want ${JSON.stringify(want)} u ${uOut}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
