// Particle flame: the shared piece (P1 of tools/handoffs/particle-flame-port-plan.md, 2026-12-11).
// A 2D particle flame ported from the flame particle lab, for the crystal core (P2/P4) and the soul fragments (P3/P5).
// Pure: no DOM, no Foundry. Usable on the main thread and inside a module Worker.
//
//   const fl = makeParticleFlame({ source: orbSource({ r: 19 }), preset, seed, strength, ramp, box, caps });
//   fl.step(dt)                    fixed 1/60 s sub-steps inside; catch-up capped; a long gap is not replayed
//   fl.paint(frame, ox, oy, opts)  colour + light into a pixelfx frame, (ox, oy) = where the source origin lands
//   fl.setStrength(s) / setSourceOffset(dx, dy) / setWind(w) / pause(on) / reset() / dispose() / stats()
import { DT, FlameSim, LAB_KNOBS, DIAL, scaleParams, clockMs } from "./flame-sim.js";
import { FlameField } from "./flame-field.js";
import { FlameSim3D, FLAME3D_KNOBS } from "./flame-sim3d.js";
import { FlameField3D } from "./flame-field3d.js";

export { DT, FlameSim, LAB_KNOBS, DIAL, scaleParams, mulberry32, makePerlin } from "./flame-sim.js";
export { FlameField } from "./flame-field.js";
export { FlameSim3D, FLAME3D_KNOBS, makePerlin3 } from "./flame-sim3d.js";
export { FlameField3D } from "./flame-field3d.js";
export { orbSource, silhouetteSource, arcSource } from "./flame-sources.js";
export { CRYSTAL_CORE_PRESET, CRYSTAL_CORE_SOURCE, CRYSTAL_CORE_BOX, crystalOrbSource, crystalCoreSource, crystalCoreStrength, crystalCoreOptions, crystalCoreGlows, CRYSTAL_CORE_LOOK } from "./preset-crystal.js";
// P3: the soul fragment's standing flame + the seamless baked loop
export { FRAGMENT_PRESET, FRAGMENT_STRENGTH, FRAGMENT_SOURCE_OPTS, fragmentSource, fragmentBox } from "./preset-fragment.js";
export { bakeFlameLoop, bakeFlameSteps, bakeFragmentLoop, bakeFragmentSteps, despeckle, maxParticleLife, seedFromId } from "./bake.js";

const abgr = (h) => { const v = typeof h === "number" ? h : parseInt(String(h).replace("#", ""), 16); return ((255 << 24) | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)) >>> 0; };

/**
 * The soul fire ramp, hot first (FH[0] white .. FH[8] darkest teal), packed like pixelfx colours (0xAABBGGRR).
 * The same nine colours as sealing-crystal/soul-ball-fire.js FH and soul-fx-lib.js FH (checked by the unit test).
 */
export const SOUL_RAMP = Object.freeze(["#ffffff", "#dcffd2", "#a6ff9c", "#5dff6e", "#3cd66c", "#22a86c", "#178066", "#11524a", "#0c2c28"].map(abgr));

/**
 * The strength dial's marks. MEDIUM is a preset's tuned look (strength 1 = the preset's knobs exactly). The default
 * sits between LOW and MEDIUM (the user, 2026-12-11: "Try to keep it low-medium for most case").
 */
export const STRENGTH = Object.freeze({ LOW: 0.6, MEDIUM: 1.0, HIGH: 1.4, DEFAULT: 0.8, MIN: 0.2, MAX: 2 });

/**
 * The lab's look, as a preset: the lab's knobs + the port's look extras (all off, so it draws like the lab).
 *   lean      px/s of a slow (0.67 Hz) wind noise: the whole flame sways together (0 = the lab: none)
 *   bands     ramp index per band (th0..th4)
 *   outline   ramp index of a one-pixel outline round the cut (an edge pixel with an empty 4-neighbour), -1 = none
 *   glowColor the halo colour (the lab's soul green glow)
 *   airCell   px between air-grid nodes (grid mode)
 */
export const LAB_PRESET = Object.freeze({ ...LAB_KNOBS, lean: 0, bands: Object.freeze([0, 1, 2, 3, 4]), outline: -1, glowColor: abgr(0x2bd96b), airCell: 3, dial: DIAL });

const clampS = (s) => Math.max(STRENGTH.MIN, Math.min(STRENGTH.MAX, Number.isFinite(+s) ? +s : STRENGTH.DEFAULT));

/** A box round a source: 40 px each side, 150 px above, 16 below (the current fragment flame's extent). */
export function defaultBox(source) {
  const b = source.bounds(0, 0);
  const x0 = Math.floor(b.x0 - 40), x1 = Math.ceil(b.x1 + 40), y0 = Math.floor(b.y0 - 150), y1 = Math.ceil(b.y1 + 16);
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

/** The box cut to an area cap: the TOP is cut (the source sits low in the box). Returns { box, clamped }. */
export function clampBox(box, area) {
  let { x0, y0, w, h } = box;
  x0 = Math.floor(x0); y0 = Math.floor(y0); w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (!(area > 0) || w * h <= area) return { box: { x0, y0, w, h }, clamped: false };
  if (w > area) w = Math.floor(area);
  const h2 = Math.max(1, Math.floor(area / w));
  return { box: { x0, y0: y0 + (h - h2), w, h: h2 }, clamped: true };
}

/**
 * o: { source (required; see flame-sources.js), preset (LAB_PRESET), seed (7), strength (STRENGTH.DEFAULT), ramp
 *      (SOUL_RAMP), box ({ x0, y0, w, h } in px round the source origin; default defaultBox), caps { particles (2500),
 *      area (65536 px), msBudget (ms per step() call, Infinity = off) }, air ("analytic" | "exact" | "grid", see flame-sim.js), wind (px/s or f(t)),
 *      prewarm (s, 0.7), maxCatchUp (sim steps per step() call, 6), maxGap (s, 0.5) }
 * Deterministic: the same options and the same step(dt) calls give the same pixels (with msBudget off).
 */
export function makeParticleFlame(o = {}) {
  const source = o.source; if (!source) throw new Error("makeParticleFlame: a source is required");
  const preset = o.preset ?? LAB_PRESET, ramp = o.ramp ?? SOUL_RAMP, seed = (o.seed ?? 7) | 0;
  const caps = { particles: 2500, area: 65536, msBudget: Infinity, ...(o.caps ?? {}) };
  const prewarmS = o.prewarm ?? 0.7, maxCatchUp = Math.max(1, o.maxCatchUp ?? 6), maxGap = o.maxGap ?? 0.5;
  const { box, clamped } = clampBox(o.box ?? defaultBox(source), caps.area);
  let strength = clampS(o.strength ?? STRENGTH.DEFAULT);
  let sim = new FlameSim({ source, params: preset, seed, box, cap: caps.particles, air: o.air ?? "analytic", airCell: o.airCell ?? preset.airCell ?? 3, wind: o.wind ?? 0, strength });
  let field = new FlameField(box);
  let paused = false, disposed = false, acc = 0, fieldT = -1, fieldKey = null;
  let simMs = 0, fieldMs = 0, paintMs = 0, steps = 0, overBudget = 0, rebased = 0;

  function run(n) {
    sim.beginSpan(sim.t, sim.t + n * DT);
    const t0 = clockMs();
    let done = 0;
    for (; done < n; done++) {
      sim.step();
      if (clockMs() - t0 > caps.msBudget && done + 1 < n) { overBudget++; acc = 0; done++; break; }
    }
    sim.endSpan();
    simMs = clockMs() - t0; steps += done;
    return done;
  }
  function prewarm() { const n = Math.round(prewarmS / DT); if (n > 0) run(n); }
  prewarm();

  const api = {
    get sim() { return sim; },
    get field() { return field; },
    get box() { return box; },
    get params() { return sim?.P; },
    get strength() { return strength; },
    /** Advance by dt seconds of wall time: whole 1/60 s steps, the remainder carried. Returns the steps taken. */
    step(dt) {
      if (disposed || paused || !(dt > 0)) return 0;
      let n;
      if (dt > maxGap) { acc = 0; n = 1; rebased++; }   // hidden, out of play, tab away: carry on, don't replay wall time
      else {
        acc += dt; n = Math.floor(acc / DT + 1e-9); acc -= n * DT; if (acc < 0) acc = 0;
        if (n > maxCatchUp) { n = maxCatchUp; acc = 0; }
      }
      return n > 0 ? run(n) : 0;
    },
    /** Colour + light into a pixelfx frame; (ox, oy) = the source origin in the frame's screen space. */
    paint(frame, ox, oy, po = {}) {
      if (disposed) return api;
      const t0 = clockMs();
      const key = strength;
      if (fieldT !== sim.t || fieldKey !== key) { field.splat(sim, sim.P); field.finish(sim.P); fieldT = sim.t; fieldKey = key; }
      const t1 = clockMs();
      field.paint(frame, ox, oy, sim.P, {
        ramp, bands: preset.bands, outline: preset.outline ?? -1, glowColor: po.glowColor ?? preset.glowColor,
        glowK: po.glowK ?? 1, flame: po.flame, light: po.light, embers: po.embers, emberBig: po.emberBig ?? preset.emberBig ?? 0,
        emberGlow: po.emberGlow ?? preset.emberGlow ?? 0, emberGlowR: po.emberGlowR ?? preset.emberGlowR ?? 3.5, emberOutside: po.emberOutside ?? preset.emberOutside ?? false, sim,
      });
      fieldMs = t1 - t0; paintMs = clockMs() - t1;
      return api;
    },
    setStrength(s) { if (disposed) return api; strength = clampS(s); sim.setStrength(strength); return api; },
    /** Move the source within the air (a hit shake, a drift): what is already in the air stays where it was let go. */
    setSourceOffset(dx, dy) { if (!disposed) sim.setOffset(+dx || 0, +dy || 0); return api; },
    setWind(w) { if (!disposed) sim.setWind(w); return api; },
    pause(on = true) { paused = !!on; if (paused) acc = 0; return api; },
    reset() { if (disposed) return api; sim.reset(); acc = 0; fieldT = -1; prewarm(); return api; },
    dispose() { if (disposed) return; disposed = true; sim.dispose(); field.dispose(); sim = null; field = null; },
    stats() {
      return {
        particles: sim ? sim.n : 0, cap: caps.particles, t: sim ? sim.t : 0, strength, paused, disposed,
        simMs, fieldMs, paintMs, steps, overBudget, rebased, dropped: sim ? sim.dropped : 0, airMiss: sim ? sim.airMiss : 0,
        box: { ...box }, areaClamped: clamped,
      };
    },
  };
  return api;
}

/**
 * The moving-ball flame (WP1b of tools/handoffs/oath-dash-flame-plan.md): one or more 3D balls, seen through a general camera.
 * o: { role: "both" | "sim" | "draw" ("both"), balls [{ r(t), pos(t, o), vel?, sizeK? }], preset (FLAME3D_KNOBS, + optional bands /
 *      outline / glowColor), seed (7), strength (STRENGTH.DEFAULT), ramp (SOUL_RAMP), W, H (the buffer, draw role),
 *      cap, air, grid, t0 (sim role) }
 *   sim role:  advanceTo(t, frozenAt), snapshot(buf), seek(t), reset(), setStrength(s)
 *   draw role: draw(frame, cam, t, { src, glowK, flame, light, embers }) -> { rectC, rectL }; src = a snapshot (buffer or unpacked)
 *              or a FlameSim3D (default: this wrapper's own sim)
 * A "draw" role has no sim: pass the snapshot as src. Colour pixels are written opaque into frame.color, light into frame.light.
 */
export function makeBallFlame3D(o = {}) {
  const role = o.role ?? "both", simOn = role !== "draw", drawOn = role !== "sim";
  const balls = o.balls ?? []; if (!balls.length) throw new Error("makeBallFlame3D: balls are required");
  const preset = o.preset ?? FLAME3D_KNOBS, ramp = o.ramp ?? SOUL_RAMP;
  let strength = clampS(o.strength ?? STRENGTH.DEFAULT);
  const sim = simOn ? new FlameSim3D({ balls, params: preset, seed: (o.seed ?? 7) | 0, cap: o.cap ?? 12000, air: o.air ?? "analytic", grid: o.grid, strength, t0: o.t0 ?? 0 }) : null;
  const field = drawOn ? new FlameField3D({ x0: 0, y0: 0, w: o.W, h: o.H }) : null;
  const P0 = {}, P1 = {}, dballs = balls.map(() => ({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, r: 0 }));
  let P = scaleParams(preset, strength, preset.dial ?? DIAL), disposed = false;
  const st = { simMs: 0, splatMs: 0, finishMs: 0, paintMs: 0 };
  const api = {
    get sim() { return sim; },
    get field() { return field; },
    get params() { return sim ? sim.P : P; },
    get strength() { return strength; },
    advanceTo(t, frozenAt, maxCatchUp) { if (!sim || disposed) return api; const t0 = clockMs(); sim.advanceTo(t, frozenAt, maxCatchUp); st.simMs = clockMs() - t0; return api; },
    snapshot(buf) { return sim ? sim.snapshot(buf) : null; },
    draw(frame, cam, t, d = {}) {
      if (!field || disposed) return null;
      const src = d.src ?? sim; if (!src) throw new Error("makeBallFlame3D.draw: a src (snapshot) is required in the draw role");
      const tt = t ?? src.t, pp = sim ? sim.P : P, t0 = clockMs();
      for (let i = 0; i < balls.length; i++) {
        const b = balls[i], D = dballs[i];
        b.pos(tt, P1); b.pos(Math.max(0, tt - DT), P0);
        D.x = P1.x; D.y = P1.y; D.z = P1.z; D.px = P0.x; D.py = P0.y; D.pz = P0.z; D.r = b.r(tt);
      }
      field.splat3d(src, cam, pp, dballs);
      const t1 = clockMs(); field.finish(pp); const t2 = clockMs();
      field.paint(frame, pp, {
        ramp, bands: preset.bands, outline: preset.outline ?? -1, glowColor: d.glowColor ?? preset.glowColor ?? abgr(0x2bd96b),
        glowK: d.glowK ?? 1, flame: d.flame, light: d.light, embers: d.embers, emberBig: d.emberBig ?? preset.emberBig ?? 0,
      });
      st.splatMs = t1 - t0; st.finishMs = t2 - t1; st.paintMs = clockMs() - t2;
      return { rectC: field.rectC, rectL: field.rectL };
    },
    setStrength(s) { strength = clampS(s); P = scaleParams(preset, strength, preset.dial ?? DIAL); if (sim) sim.setStrength(strength); return api; },
    seek(t) { if (sim) sim.seek(t); return api; },
    reset() { if (sim) sim.reset(); return api; },
    dispose() { if (disposed) return; disposed = true; sim?.dispose(); field?.dispose(); },
    stats() { return { particles: sim ? sim.n : 0, ...st, jumps: sim ? sim.jumps : 0, strength, role, disposed }; },
  };
  return api;
}
